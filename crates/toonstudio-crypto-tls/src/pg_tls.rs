//! PostgreSQL TLS 정책·DSN 검증·자격증명 마스킹 (`pg-connection.ts` 패리티).

use std::fmt;
use url::{Host, Url};

#[path = "pg_tls_config.rs"]
mod config;
pub use config::*;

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
#[cfg(test)]
#[path = "pg_tls_tests.rs"]
mod tests;
