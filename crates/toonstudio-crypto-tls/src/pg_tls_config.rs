//! PostgreSQL TLS 루트 인증서 로딩, `rustls::ClientConfig` 구성 및 핀닝 검증기.

use std::fs::File;
use std::io::BufReader;
use std::sync::{Arc, Mutex};

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::ring as rustls_ring;
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, WebPkiSupportedAlgorithms};
use rustls::{
    CertificateError, DigitallySignedStruct, Error as TlsError, RootCertStore, SignatureScheme,
};
use rustls_pki_types::pem::PemObject;
use rustls_pki_types::{CertificateDer, ServerName, UnixTime};

use crate::crypto::{constant_time_eq, hex_encode, sha256};
use super::{PgTlsMode, TlsPeerObservation};

pub fn load_root_cert_store(extra_ca_paths: &[&str]) -> Result<RootCertStore, String> {
    let mut roots = RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let mut seen: Vec<&str> = Vec::new();
    for &raw_path in extra_ca_paths {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() || seen.contains(&trimmed) {
            continue;
        }
        seen.push(trimmed);
        let file =
            File::open(trimmed).map_err(|e| format!("failed to open CA bundle {trimmed}: {e}"))?;
        let mut reader = BufReader::new(file);
        let mut added = 0_usize;
        for cert_res in CertificateDer::pem_reader_iter(&mut reader) {
            let cert = cert_res
                .map_err(|e| format!("failed to parse PEM certificate in {trimmed}: {e}"))?;
            roots
                .add(cert)
                .map_err(|e| format!("failed to add CA certificate from {trimmed}: {e}"))?;
            added += 1;
        }
        if added == 0 {
            return Err(format!(
                "CA certificate file contains no PEM certificates: {trimmed}"
            ));
        }
    }
    Ok(roots)
}
#[allow(deprecated)]
pub(super) fn ring_crypto_provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls_ring::default_provider())
}

pub fn build_tls_client_config(
    mode: PgTlsMode,
    extra_ca_paths: &[&str],
    cert_sha256_pin: Option<[u8; 32]>,
) -> Result<Option<rustls::ClientConfig>, String> {
    build_tls_client_config_inner(mode, extra_ca_paths, cert_sha256_pin, None)
}

pub fn build_tls_client_config_with_observer(
    mode: PgTlsMode,
    extra_ca_paths: &[&str],
    cert_sha256_pin: Option<[u8; 32]>,
    observer: Arc<Mutex<TlsPeerObservation>>,
) -> Result<Option<rustls::ClientConfig>, String> {
    if mode == PgTlsMode::Disable {
        if let Ok(mut guard) = observer.lock() {
            guard.cert_observation = Some("tls-disabled".to_string());
        }
    }
    build_tls_client_config_inner(mode, extra_ca_paths, cert_sha256_pin, Some(observer))
}

fn record_obs(
    observer: Option<&Arc<Mutex<TlsPeerObservation>>>,
    update: impl FnOnce(&mut TlsPeerObservation),
) {
    if let Some(obs) = observer {
        if let Ok(mut guard) = obs.lock() {
            update(&mut guard);
        }
    }
}

fn record_probe_result(
    observer: Option<&Arc<Mutex<TlsPeerObservation>>>,
    res: &Result<ServerCertVerified, TlsError>,
    ok_label: &str,
    err_label: &str,
) {
    record_obs(observer, |g| match res {
        Ok(_) => {
            g.authorized = Some(true);
            g.hostname_matches = Some(true);
            g.cert_observation = Some(ok_label.to_string());
        }
        Err(err) => {
            g.authorized = Some(false);
            g.hostname_matches = is_hostname_mismatch_error(err).then_some(false);
            g.cert_observation = Some(err_label.to_string());
        }
    });
}

fn build_webpki(
    extra_ca_paths: &[&str],
    provider: &Arc<rustls::crypto::CryptoProvider>,
) -> Result<Arc<dyn ServerCertVerifier>, String> {
    let roots = Arc::new(load_root_cert_store(extra_ca_paths)?);
    let verifier = rustls::client::WebPkiServerVerifier::builder_with_provider(roots, Arc::clone(provider))
        .build()
        .map_err(|e| format!("failed to build WebPKI verifier: {e}"))?;
    Ok(verifier as Arc<dyn ServerCertVerifier>)
}

fn build_tls_client_config_inner(
    mode: PgTlsMode,
    extra_ca_paths: &[&str],
    cert_sha256_pin: Option<[u8; 32]>,
    observer: Option<Arc<Mutex<TlsPeerObservation>>>,
) -> Result<Option<rustls::ClientConfig>, String> {
    if mode == PgTlsMode::Disable {
        if cert_sha256_pin.is_some() {
            return Err(
                "RUST_PG_TLS_CERT_SHA256 requires TLS to be enabled (cannot use sslmode=disable)"
                    .into(),
            );
        }
        return Ok(None);
    }
    let provider = ring_crypto_provider();
    let builder = rustls::ClientConfig::builder_with_provider(Arc::clone(&provider))
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("failed to configure TLS versions: {e}"))?;
    let algs = provider.signature_verification_algorithms;
    let verifier: Arc<dyn ServerCertVerifier> = match mode {
        PgTlsMode::Disable => return Ok(None),
        PgTlsMode::NoVerify => Arc::new(PinnedServerCertVerifier {
            inner: None,
            webpki_probe: observer
                .is_some()
                .then(|| build_webpki(extra_ca_paths, &provider))
                .transpose()?,
            observer,
            pin: cert_sha256_pin,
            algs,
        }),
        PgTlsMode::VerifyFull => {
            let webpki = build_webpki(extra_ca_paths, &provider)?;
            if cert_sha256_pin.is_some() || observer.is_some() {
                Arc::new(PinnedServerCertVerifier {
                    inner: Some(webpki),
                    webpki_probe: None,
                    observer,
                    pin: cert_sha256_pin,
                    algs,
                })
            } else {
                webpki
            }
        }
    };
    Ok(Some(
        builder
            .dangerous()
            .with_custom_certificate_verifier(verifier)
            .with_no_client_auth(),
    ))
}
#[derive(Debug)]
pub(super) struct PinnedServerCertVerifier {
    pub(super) inner: Option<Arc<dyn ServerCertVerifier>>,
    pub(super) webpki_probe: Option<Arc<dyn ServerCertVerifier>>,
    pub(super) observer: Option<Arc<Mutex<TlsPeerObservation>>>,
    pub(super) pin: Option<[u8; 32]>,
    pub(super) algs: WebPkiSupportedAlgorithms,
}

fn is_hostname_mismatch_error(err: &TlsError) -> bool {
    matches!(
        err,
        TlsError::InvalidCertificate(
            CertificateError::NotValidForName | CertificateError::NotValidForNameContext { .. }
        )
    )
}

impl ServerCertVerifier for PinnedServerCertVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        if end_entity.as_ref().is_empty() {
            return Err(TlsError::InvalidCertificate(CertificateError::BadEncoding));
        }
        let actual = (self.pin.is_some() || self.observer.is_some())
            .then(|| sha256(end_entity.as_ref()));
        if let Some(digest) = &actual {
            record_obs(self.observer.as_ref(), |g| {
                g.peer_fingerprint_sha256 = Some(hex_encode(digest));
                g.cert_observation = Some("rustls-verifier-hook".to_string());
            });
        }
        if let (Some(expected), Some(digest)) = (self.pin, actual) {
            if !constant_time_eq(&digest, &expected) {
                record_obs(self.observer.as_ref(), |g| {
                    g.authorized = Some(false);
                    g.cert_observation = Some("rustls-pin-mismatch".to_string());
                });
                return Err(TlsError::InvalidCertificate(
                    CertificateError::ApplicationVerificationFailure,
                ));
            }
        }
        match &self.inner {
            Some(inner) => {
                let res = inner.verify_server_cert(end_entity, intermediates, server_name, ocsp_response, now);
                record_probe_result(self.observer.as_ref(), &res, "rustls-verified", "rustls-verify-failed");
                res
            }
            None => {
                if let Some(probe) = &self.webpki_probe {
                    let res = probe.verify_server_cert(end_entity, intermediates, server_name, ocsp_response, now);
                    record_probe_result(self.observer.as_ref(), &res, "rustls-noverify-webpki-ok", "rustls-unverified-peer");
                }
                Ok(ServerCertVerified::assertion())
            }
        }
    }
    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        match &self.inner {
            Some(inner) => inner.verify_tls12_signature(message, cert, dss),
            None => verify_tls12_signature(message, cert, dss, &self.algs),
        }
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        match &self.inner {
            Some(inner) => inner.verify_tls13_signature(message, cert, dss),
            None => verify_tls13_signature(message, cert, dss, &self.algs),
        }
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        match &self.inner {
            Some(inner) => inner.supported_verify_schemes(),
            None => self.algs.supported_schemes(),
        }
    }
}
