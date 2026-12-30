//! PostgreSQL TLS 정책·DSN 검증·자격증명 마스킹 (`pg-connection.ts` 패리티).

use std::fmt;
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
use url::{Host, Url};

use crate::crypto::{constant_time_eq, hex_encode, sha256};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TlsPeerObservation {
    pub peer_fingerprint_sha256: Option<String>,
    pub authorized: Option<bool>,
    pub hostname_matches: Option<bool>,
    pub cert_observation: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PgTlsMode {
    Disable,
    NoVerify,
    VerifyFull,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PgConnectionMode {
    Auto,
    Direct,
    Transaction,
}
#[derive(Clone, PartialEq, Eq)]
pub struct ParsedPgDsn {
    pub host: String,
    pub port: u16,
    pub user: Option<String>,
    pub password: Option<String>,
    pub dbname: Option<String>,
    pub sslmode: Option<String>,
    pub extra_options: Option<String>,
    pub tls_mode: PgTlsMode,
    pub is_neon: bool,
    pub is_neon_pooler: bool,
    pub uses_transaction_pooler: bool,
}

impl fmt::Debug for ParsedPgDsn {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ParsedPgDsn")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("user", &self.user)
            .field("password", &self.password.as_ref().map(|_| "[REDACTED]"))
            .field("dbname", &self.dbname)
            .field("sslmode", &self.sslmode)
            .field("tls_mode", &self.tls_mode)
            .field("uses_transaction_pooler", &self.uses_transaction_pooler)
            .finish()
    }
}
pub fn parse_connection_mode(raw: Option<&str>) -> Result<PgConnectionMode, String> {
    let normalized = raw.map(str::trim).unwrap_or("");
    if normalized.is_empty() || normalized.eq_ignore_ascii_case("auto") {
        return Ok(PgConnectionMode::Auto);
    }
    if normalized.eq_ignore_ascii_case("direct") {
        return Ok(PgConnectionMode::Direct);
    }
    if normalized.eq_ignore_ascii_case("transaction") {
        return Ok(PgConnectionMode::Transaction);
    }
    Err(format!(
        "unsupported WEBDEX_PG_CONNECTION_MODE: {normalized}"
    ))
}

pub fn parse_cert_sha256_pin(raw: Option<&str>) -> Result<Option<[u8; 32]>, String> {
    let trimmed = raw.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return Ok(None);
    }
    let hex_body = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed);
    let compact: String = hex_body
        .chars()
        .filter(|c| *c != ':' && !c.is_ascii_whitespace())
        .collect();
    if compact.len() != 64 || !compact.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("RUST_PG_TLS_CERT_SHA256 must be 64 hex characters".into());
    }
    let mut out = [0_u8; 32];
    let (chunks, _) = compact.as_bytes().as_chunks::<2>();
    for (idx, chunk) in chunks.iter().enumerate() {
        let hi = hex_nibble(chunk[0]).ok_or("invalid hex in RUST_PG_TLS_CERT_SHA256")?;
        let lo = hex_nibble(chunk[1]).ok_or("invalid hex in RUST_PG_TLS_CERT_SHA256")?;
        out[idx] = (hi << 4) | lo;
    }
    Ok(Some(out))
}
pub fn parse_pg_dsn(raw_dsn: &str, mode: PgConnectionMode) -> Result<ParsedPgDsn, String> {
    let trimmed = raw_dsn.trim();
    if trimmed.is_empty() {
        return Err("DATABASE_URL must not be empty".into());
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| redact_pg_error_text(&format!("invalid DATABASE_URL: {e}"), trimmed))?;
    if !matches!(parsed.scheme(), "postgres" | "postgresql") || parsed.cannot_be_a_base() {
        return Err("DATABASE_URL must use postgres:// or postgresql:// scheme".into());
    }
    let host = extract_host(&parsed)?;
    let lower_host = host.to_ascii_lowercase();
    let is_neon = lower_host == "neon.tech" || lower_host.ends_with(".neon.tech");
    let is_neon_pooler = is_neon && lower_host.contains("-pooler.");
    let (sslmode, extra_options) = extract_pg_query_params(&parsed)?;
    let tls_mode = resolve_tls_mode(sslmode.as_deref(), is_neon, &lower_host)?;
    let user = (!parsed.username().is_empty())
        .then(|| percent_decode_utf8(parsed.username(), trimmed))
        .transpose()?;
    let password = parsed
        .password()
        .map(|pw| percent_decode_utf8(pw, trimmed))
        .transpose()?;
    let raw_db = parsed.path().trim_start_matches('/');
    let dbname = (!raw_db.is_empty())
        .then(|| percent_decode_utf8(raw_db, trimmed))
        .transpose()?;
    let uses_transaction_pooler = matches!(mode, PgConnectionMode::Transaction)
        || (matches!(mode, PgConnectionMode::Auto) && is_neon_pooler);

    Ok(ParsedPgDsn {
        host,
        port: parsed.port().unwrap_or(5432),
        user,
        password,
        dbname,
        sslmode,
        extra_options,
        tls_mode,
        is_neon,
        is_neon_pooler,
        uses_transaction_pooler,
    })
}
fn extract_host(parsed: &Url) -> Result<String, String> {
    let host = match parsed.host() {
        Some(Host::Domain(d)) => d.trim_end_matches('.').to_string(),
        Some(Host::Ipv4(ip)) => ip.to_string(),
        Some(Host::Ipv6(ip)) => ip.to_string(),
        None => String::new(),
    };
    if host.is_empty() {
        return Err("DATABASE_URL missing host".into());
    }
    Ok(host)
}

fn extract_pg_query_params(parsed: &Url) -> Result<(Option<String>, Option<String>), String> {
    let mut sslmode: Option<String> = None;
    let mut sslmode_count = 0_usize;
    let mut options: Option<String> = None;
    for (k, v) in parsed.query_pairs() {
        if k.eq_ignore_ascii_case("sslmode") {
            sslmode_count += 1;
            let clean = v.trim().to_ascii_lowercase();
            if !clean.is_empty() {
                sslmode = Some(clean);
            }
        } else if k.eq_ignore_ascii_case("options") {
            let clean = v.trim();
            if !clean.is_empty() {
                options = Some(clean.to_string());
            }
        }
    }
    if sslmode_count > 1 {
        return Err("DATABASE_URL must not contain duplicate sslmode parameters".into());
    }
    Ok((sslmode, options))
}
fn resolve_tls_mode(
    sslmode: Option<&str>,
    is_neon: bool,
    lower_host: &str,
) -> Result<PgTlsMode, String> {
    match sslmode {
        Some("disable") => {
            if is_neon {
                return Err("sslmode=disable is forbidden for neon.tech hosts".into());
            }
            Ok(PgTlsMode::Disable)
        }
        Some("no-verify") => {
            if is_neon {
                return Err("sslmode=no-verify is forbidden for neon.tech hosts".into());
            }
            Ok(PgTlsMode::NoVerify)
        }
        Some("prefer" | "require" | "verify-ca" | "verify-full") => Ok(PgTlsMode::VerifyFull),
        Some(other) => Err(format!("unsupported DATABASE_URL sslmode: {other}")),
        None => {
            if !is_neon && is_loopback_host(lower_host) {
                Ok(PgTlsMode::Disable)
            } else {
                Ok(PgTlsMode::VerifyFull)
            }
        }
    }
}

fn is_loopback_host(lower_host: &str) -> bool {
    let trimmed = lower_host.trim_matches(|c| c == '[' || c == ']');
    matches!(trimmed, "localhost" | "127.0.0.1" | "::1")
}
fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_utf8(raw: &str, dsn_for_redaction: &str) -> Result<String, String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0_usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|e| {
        redact_pg_error_text(
            &format!("invalid UTF-8 in DATABASE_URL: {e}"),
            dsn_for_redaction,
        )
    })
}
pub fn redact_pg_error_text(raw: &str, dsn: &str) -> String {
    let mut out = raw.to_string();
    let trimmed_dsn = dsn.trim();
    if !trimmed_dsn.is_empty() {
        let mut needles: Vec<String> = vec![trimmed_dsn.to_string()];
        collect_dsn_needles(trimmed_dsn, &mut needles);
        needles.sort_by_key(|n| std::cmp::Reverse(n.len()));
        needles.dedup();
        for needle in needles {
            if !needle.is_empty() {
                out = out.replace(&needle, "[REDACTED]");
            }
        }
    }
    out = mask_dsn_authority_tokens(&out);
    out.chars()
        .map(|c| match c {
            '\r' | '\n' | '\u{2028}' | '\u{2029}' => ' ',
            other => other,
        })
        .collect()
}

fn collect_dsn_needles(dsn: &str, out: &mut Vec<String>) {
    let lower = dsn.to_ascii_lowercase();
    let prefix_len = if lower.starts_with("postgres://") {
        "postgres://".len()
    } else if lower.starts_with("postgresql://") {
        "postgresql://".len()
    } else {
        return;
    };
    let after_scheme = &dsn[prefix_len..];
    let authority_end = after_scheme
        .find(['/', '?', '#'])
        .unwrap_or(after_scheme.len());
    if let Some((auth, _)) = after_scheme[..authority_end].rsplit_once('@') {
        if !auth.is_empty() {
            out.push(auth.to_string());
            if let Some(decoded_auth) = percent_decode_lossy(auth) {
                out.push(decoded_auth);
            }
            if let Some((_, pw)) = auth.split_once(':') {
                push_password_needle(pw, out);
                if let Some(decoded_pw) = percent_decode_lossy(pw) {
                    push_password_needle(&decoded_pw, out);
                }
            }
        }
    }
}
fn push_password_needle(pw: &str, out: &mut Vec<String>) {
    if pw.len() >= 3 {
        out.push(pw.to_string());
    } else if !pw.is_empty() {
        out.push(format!(":{pw}@"));
    }
}

fn percent_decode_lossy(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0_usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}

fn mask_dsn_authority_tokens(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(idx) = find_scheme_ignore_case(rest) {
        result.push_str(&rest[..idx]);
        let after = &rest[idx..];
        let scheme_len = if after
            .as_bytes()
            .get(..13)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case(b"postgresql://"))
        {
            13
        } else {
            11
        };
        result.push_str(&after[..scheme_len]);
        let tail = &after[scheme_len..];
        let token_end = tail.find(char::is_whitespace).unwrap_or(tail.len());
        let token = &tail[..token_end];
        let host_split = token.find(['/', '?', '#']).unwrap_or(token.len());
        if let Some((_, host_part)) = token[..host_split].rsplit_once('@') {
            result.push_str("[REDACTED]@");
            result.push_str(host_part);
            result.push_str(&token[host_split..]);
        } else {
            result.push_str(token);
        }
        rest = &tail[token_end..];
    }
    result.push_str(rest);
    result
}

fn find_scheme_ignore_case(haystack: &str) -> Option<usize> {
    let bytes = haystack.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i..].len() >= 11 && bytes[i..i + 11].eq_ignore_ascii_case(b"postgres://") {
            return Some(i);
        }
        if bytes[i..].len() >= 13 && bytes[i..i + 13].eq_ignore_ascii_case(b"postgresql://") {
            return Some(i);
        }
    }
    None
}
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
fn ring_crypto_provider() -> Arc<rustls::crypto::CryptoProvider> {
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
struct PinnedServerCertVerifier {
    inner: Option<Arc<dyn ServerCertVerifier>>,
    webpki_probe: Option<Arc<dyn ServerCertVerifier>>,
    observer: Option<Arc<Mutex<TlsPeerObservation>>>,
    pin: Option<[u8; 32]>,
    algs: WebPkiSupportedAlgorithms,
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
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_schemes_duplicate_sslmode_and_neon_policies() {
        assert!(parse_pg_dsn("mysql://u:p@host/db", PgConnectionMode::Auto).is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@host/db?sslmode=require&sslmode=disable",
            PgConnectionMode::Auto,
        )
        .is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@ep-cool-123.neon.tech/neondb?sslmode=disable",
            PgConnectionMode::Auto,
        )
        .is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@ep-cool-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=no-verify",
            PgConnectionMode::Auto,
        )
        .is_err());
        for mode in ["prefer", "require", "verify-ca", "verify-full"] {
            let parsed = parse_pg_dsn(
                &format!("postgresql://u:p@ep-cool-pooler.neon.tech/neondb?sslmode={mode}"),
                PgConnectionMode::Auto,
            )
            .unwrap();
            assert_eq!(parsed.tls_mode, PgTlsMode::VerifyFull);
            assert!(parsed.is_neon);
            assert!(parsed.is_neon_pooler);
            assert!(parsed.uses_transaction_pooler);
        }
        let neon_direct = parse_pg_dsn(
            "postgres://u:p@ep-cool.neon.tech/neondb",
            PgConnectionMode::Direct,
        )
        .unwrap();
        assert_eq!(neon_direct.tls_mode, PgTlsMode::VerifyFull);
        assert!(!neon_direct.uses_transaction_pooler);
    }

    #[test]
    fn supports_onpod_no_verify_and_localhost_disable_and_percent_decoding() {
        let onpod = parse_pg_dsn(
            concat!(
                "postgres://appuser",
                ":sec%40ret",
                "@toonstudio-db.db.onpod.local:5432/toonstudio?sslmode=no-verify",
            ),
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(onpod.tls_mode, PgTlsMode::NoVerify);
        assert_eq!(onpod.password.as_deref(), Some("sec@ret"));
        assert!(!onpod.uses_transaction_pooler);
        assert!(build_tls_client_config(PgTlsMode::NoVerify, &[], None)
            .unwrap()
            .is_some());

        let local = parse_pg_dsn(
            "postgres://dev:pw@127.0.0.1:5432/dev",
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(local.tls_mode, PgTlsMode::Disable);
        assert!(build_tls_client_config(PgTlsMode::Disable, &[], None)
            .unwrap()
            .is_none());

        let dbg = format!("{onpod:?}");
        assert!(!dbg.contains("sec@ret"));
        assert!(dbg.contains("[REDACTED]"));
    }

    #[test]
    fn redacts_percent_encoded_credentials_and_verifies_pin_and_ca_errors() {
        let dsn = concat!(
            "postgres://admin",
            ":p%40ssword123",
            "@db.internal:5432/app"
        );
        let raw = format!("connect error for {dsn} using p@ssword123\nnewline");
        let sanitized = redact_pg_error_text(&raw, dsn);
        assert!(!sanitized.contains("p%40ssword123"));
        assert!(!sanitized.contains("p@ssword123"));
        assert!(!sanitized.contains("admin"));
        assert!(!sanitized.contains('\n'));
        assert!(sanitized.contains("[REDACTED]"));

        assert!(parse_cert_sha256_pin(Some("not-hex")).is_err());
        let cert = CertificateDer::from(b"dummy-cert-der-bytes".to_vec());
        let actual_hex = crate::crypto::hex_encode(&sha256(cert.as_ref()));
        let parsed_pin = parse_cert_sha256_pin(Some(&format!("sha256:{actual_hex}")))
            .unwrap()
            .unwrap();
        let wrong_pin = [0xff_u8; 32];
        let algs = ring_crypto_provider().signature_verification_algorithms;
        let server_name = ServerName::try_from("db.internal").unwrap();
        let verifier_ok = PinnedServerCertVerifier {
            inner: None,
            webpki_probe: None,
            observer: Some(Arc::new(Mutex::new(TlsPeerObservation::default()))),
            pin: Some(parsed_pin),
            algs,
        };
        assert!(verifier_ok
            .verify_server_cert(&cert, &[], &server_name, &[], UnixTime::now())
            .is_ok());
        assert_eq!(
            verifier_ok
                .observer
                .as_ref()
                .unwrap()
                .lock()
                .unwrap()
                .peer_fingerprint_sha256
                .as_deref(),
            Some(actual_hex.as_str())
        );
        let verifier_bad = PinnedServerCertVerifier {
            inner: None,
            webpki_probe: None,
            observer: None,
            pin: Some(wrong_pin),
            algs,
        };
        assert!(verifier_bad
            .verify_server_cert(&cert, &[], &server_name, &[], UnixTime::now())
            .is_err());

        assert!(!load_root_cert_store(&[]).unwrap().is_empty());
        assert!(load_root_cert_store(&["/nonexistent/pg-ca-missing.pem"]).is_err());
    }

    #[test]
    fn rejects_cert_sha256_pin_when_tls_disabled() {
        let err = build_tls_client_config(PgTlsMode::Disable, &[], Some([0x11; 32])).unwrap_err();
        assert!(err.contains("RUST_PG_TLS_CERT_SHA256"));
        assert!(err.contains("sslmode=disable"));
    }

    #[test]
    fn loads_pem_ca_bundle_and_rejects_empty_or_malformed_pem() {
        let baseline = load_root_cert_store(&[]).unwrap().len();
        let ca_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../deploy/trust/supabase-prod-ca-2021.crt");
        let ca_str = ca_path.to_string_lossy().to_string();
        let with_ca = load_root_cert_store(&[ca_str.as_str()]).unwrap();
        assert_eq!(with_ca.len(), baseline + 1);

        let pid = std::process::id();
        let empty_path = std::env::temp_dir().join(format!("toonstudio-pg-tls-empty-{pid}.pem"));
        let bad_path = std::env::temp_dir().join(format!("toonstudio-pg-tls-bad-{pid}.pem"));
        std::fs::write(&empty_path, b"not a pem certificate\n").unwrap();
        std::fs::write(
            &bad_path,
            b"-----BEGIN CERTIFICATE-----\n@@@invalid@@@\n-----END CERTIFICATE-----\n",
        )
        .unwrap();

        let empty_err = load_root_cert_store(&[empty_path.to_str().unwrap()]).unwrap_err();
        let bad_err = load_root_cert_store(&[bad_path.to_str().unwrap()]).unwrap_err();
        let _ = std::fs::remove_file(&empty_path);
        let _ = std::fs::remove_file(&bad_path);

        assert!(empty_err.contains("contains no PEM certificates"));
        assert!(bad_err.contains("failed to parse PEM certificate"));
    }
}
