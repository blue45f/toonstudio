#![forbid(unsafe_code)]
//! PostgreSQL TLS 클라이언트 및 DSN 시크릿 마스킹 (`pg-migrate` 피처 전용).

use crate::checksum_crypto::sha256;
use crate::storage_traits::ToonDbError;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, WebPkiSupportedAlgorithms};
use rustls::{
    CertificateError, ClientConfig, DigitallySignedStruct, Error as TlsError, RootCertStore,
    SignatureScheme,
};
use rustls_pki_types::pem::PemObject;
use rustls_pki_types::{CertificateDer, ServerName, UnixTime};
use std::fs::File;
use std::io::BufReader;
use std::sync::Arc;
use tokio_postgres::{Client, NoTls};
use tokio_postgres_rustls::MakeRustlsConnect;
use url::Url;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PgTlsMode {
    Disable,
    NoVerify,
    VerifyFull,
}

#[derive(Debug, Clone)]
pub struct PgConnectOptions {
    pub dsn: String,
    pub extra_ca_paths: Vec<String>,
    pub cert_sha256_pin: Option<[u8; 32]>,
}

pub fn parse_pg_tls_mode(dsn: &str) -> Result<PgTlsMode, ToonDbError> {
    let url = Url::parse(dsn.trim())
        .map_err(|e| ToonDbError::ConstraintViolation(format!("PostgreSQL DSN 형식 오류: {e}")))?;
    let mut sslmode = None;
    for (k, v) in url.query_pairs() {
        if k.eq_ignore_ascii_case("sslmode") {
            sslmode = Some(v.to_string());
        }
    }
    let host = url.host_str().unwrap_or("");
    let is_loopback =
        host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1";
    match sslmode.as_deref().map(str::to_ascii_lowercase).as_deref() {
        Some("disable") => Ok(PgTlsMode::Disable),
        Some("require") | Some("allow") | Some("prefer") => Ok(PgTlsMode::NoVerify),
        Some("verify-full") | Some("verify-ca") => Ok(PgTlsMode::VerifyFull),
        None => Ok(if is_loopback {
            PgTlsMode::Disable
        } else {
            PgTlsMode::VerifyFull
        }),
        Some(other) => Err(ToonDbError::ConstraintViolation(format!(
            "지원하지 않는 PostgreSQL sslmode: {other}"
        ))),
    }
}

pub fn parse_cert_sha256_pin(raw: Option<&str>) -> Result<Option<[u8; 32]>, ToonDbError> {
    let trimmed = raw.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return Ok(None);
    }
    let body = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed);
    let compact: String = body
        .chars()
        .filter(|c| *c != ':' && !c.is_ascii_whitespace())
        .collect();
    if compact.len() != 64 || !compact.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ToonDbError::ConstraintViolation(
            "PG TLS SHA-256 핀은 64자리 hex여야 합니다".into(),
        ));
    }
    let mut out = [0u8; 32];
    let bytes = compact.as_bytes();
    for i in 0..32 {
        let s = std::str::from_utf8(&bytes[i * 2..i * 2 + 2]).unwrap_or("00");
        out[i] = u8::from_str_radix(s, 16)
            .map_err(|_| ToonDbError::ConstraintViolation("잘못된 SHA-256 hex 핀".into()))?;
    }
    Ok(Some(out))
}

pub fn redact_pg_dsn_secret(raw: &str, dsn: &str) -> String {
    let mut out = raw.replace(dsn.trim(), "[REDACTED]");
    if let Ok(url) = Url::parse(dsn.trim()) {
        if let Some(pw) = url.password() {
            if !pw.is_empty() {
                out = out.replace(pw, "[REDACTED]");
            }
        }
    }
    out
}

pub async fn connect_pg_client(opts: &PgConnectOptions) -> Result<Client, ToonDbError> {
    let mode = parse_pg_tls_mode(&opts.dsn)?;
    let dsn = strip_sslmode_query(&opts.dsn);
    match mode {
        PgTlsMode::Disable => {
            let (client, conn) = tokio_postgres::connect(&dsn, NoTls)
                .await
                .map_err(|e| ToonDbError::Io(redact_pg_dsn_secret(&e.to_string(), &opts.dsn)))?;
            tokio::spawn(async move {
                let _ = conn.await;
            });
            Ok(client)
        }
        PgTlsMode::NoVerify | PgTlsMode::VerifyFull => {
            let tls_cfg = build_rustls_config(mode, &opts.extra_ca_paths, opts.cert_sha256_pin)?;
            let connector = MakeRustlsConnect::new(tls_cfg);
            let (client, conn) = tokio_postgres::connect(&dsn, connector)
                .await
                .map_err(|e| ToonDbError::Io(redact_pg_dsn_secret(&e.to_string(), &opts.dsn)))?;
            tokio::spawn(async move {
                let _ = conn.await;
            });
            Ok(client)
        }
    }
}

fn strip_sslmode_query(dsn: &str) -> String {
    let Ok(mut url) = Url::parse(dsn.trim()) else {
        return dsn.trim().to_string();
    };
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| !k.eq_ignore_ascii_case("sslmode"))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    if kept.is_empty() {
        url.set_query(None);
    } else {
        let mut ser = url.query_pairs_mut();
        ser.clear();
        for (k, v) in kept {
            ser.append_pair(&k, &v);
        }
    }
    url.into()
}

#[allow(deprecated)]
fn default_ring_provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

fn build_rustls_config(
    mode: PgTlsMode,
    extra_ca_paths: &[String],
    cert_sha256_pin: Option<[u8; 32]>,
) -> Result<ClientConfig, ToonDbError> {
    let provider = default_ring_provider();
    let builder = ClientConfig::builder_with_provider(Arc::clone(&provider))
        .with_safe_default_protocol_versions()
        .map_err(|e| ToonDbError::Io(format!("PG TLS 프로토콜 오류: {e}")))?;

    let verifier: Arc<dyn ServerCertVerifier> = match mode {
        PgTlsMode::Disable => unreachable!(),
        PgTlsMode::NoVerify => Arc::new(PinnedVerifier {
            inner: None,
            pin: cert_sha256_pin,
            algs: provider.signature_verification_algorithms,
        }),
        PgTlsMode::VerifyFull => {
            let mut roots = RootCertStore::empty();
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            for path in extra_ca_paths {
                let f = File::open(path)?;
                let mut reader = BufReader::new(f);
                for cert in CertificateDer::pem_reader_iter(&mut reader) {
                    let c = cert.map_err(|e| ToonDbError::Io(format!("CA PEM 오류: {e}")))?;
                    roots
                        .add(c)
                        .map_err(|e| ToonDbError::Io(format!("CA 추가 오류: {e}")))?;
                }
            }
            let webpki = rustls::client::WebPkiServerVerifier::builder_with_provider(
                Arc::new(roots),
                Arc::clone(&provider),
            )
            .build()
            .map_err(|e| ToonDbError::Io(format!("WebPKI 검증기 오류: {e}")))?;
            if cert_sha256_pin.is_some() {
                Arc::new(PinnedVerifier {
                    inner: Some(webpki),
                    pin: cert_sha256_pin,
                    algs: provider.signature_verification_algorithms,
                })
            } else {
                webpki
            }
        }
    };
    Ok(builder
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth())
}

#[derive(Debug)]
struct PinnedVerifier {
    inner: Option<Arc<dyn ServerCertVerifier>>,
    pin: Option<[u8; 32]>,
    algs: WebPkiSupportedAlgorithms,
}

impl ServerCertVerifier for PinnedVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        if let Some(ref webpki) = self.inner {
            webpki.verify_server_cert(
                end_entity,
                intermediates,
                server_name,
                ocsp_response,
                now,
            )?;
        }
        if let Some(expected_pin) = self.pin {
            let leaf_ok = sha256(end_entity.as_ref()) == expected_pin;
            let chain_ok = intermediates
                .iter()
                .any(|c| sha256(c.as_ref()) == expected_pin);
            if !leaf_ok && !chain_ok {
                return Err(TlsError::InvalidCertificate(CertificateError::BadSignature));
            }
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        verify_tls12_signature(message, cert, dss, &self.algs)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        verify_tls13_signature(message, cert, dss, &self.algs)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.algs.supported_schemes()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_extra_pem_ca_and_rejects_malformed_pem() {
        let ca_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../deploy/trust/supabase-prod-ca-2021.crt");
        let ca_str = ca_path.to_string_lossy().to_string();
        assert!(build_rustls_config(PgTlsMode::VerifyFull, &[ca_str], None).is_ok());

        let bad_path = std::env::temp_dir().join(format!(
            "toonstudio-rust-db-bad-pem-{}.pem",
            std::process::id()
        ));
        std::fs::write(
            &bad_path,
            b"-----BEGIN CERTIFICATE-----\n@@@invalid@@@\n-----END CERTIFICATE-----\n",
        )
        .unwrap();
        let err = build_rustls_config(
            PgTlsMode::VerifyFull,
            &[bad_path.to_string_lossy().to_string()],
            None,
        )
        .unwrap_err();
        let _ = std::fs::remove_file(&bad_path);
        assert!(err.to_string().contains("CA PEM 오류"));
    }
}
