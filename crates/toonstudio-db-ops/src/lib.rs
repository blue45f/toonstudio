//! Node-less `rust-pg17-runtime` 컨테이너에서 VPC 내부 DB 점검·추가형 마이그레이션·관리자 읽기 전용 감사를
//! 수행하는 fail-closed `db-ops` CLI 모듈. HTTP 서버·런타임 경로에서는 절대 호출하지 않는다.

#![forbid(unsafe_code)]

pub mod additive_guard;
pub mod admin_audit;
pub mod admin_audit_catalog;
pub mod admin_audit_schema;
pub mod migrations;
mod migration_sequence;
pub mod sql_lexer;

use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tokio::runtime::{Builder as RuntimeBuilder, Runtime};
use tokio::task::JoinHandle;
use tokio_postgres::config::SslMode;
use tokio_postgres::{Client, Config as PgConfig, NoTls};
use tokio_postgres_rustls::MakeRustlsConnect;
use url::Url;

use toonstudio_crypto_tls::pg_tls::{
    build_tls_client_config, build_tls_client_config_with_observer, parse_cert_sha256_pin,
    parse_pg_dsn, redact_pg_error_text, ParsedPgDsn, PgConnectionMode, PgTlsMode,
    TlsPeerObservation,
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

pub fn build_connection_config(
    parsed: &ParsedPgDsn,
    app: &str,
    options: Option<String>,
) -> PgConfig {
    let mut cfg = PgConfig::new();
    cfg.host(&parsed.host);
    cfg.port(parsed.port);
    if let Some(user) = &parsed.user {
        cfg.user(user);
    }
    if let Some(password) = &parsed.password {
        cfg.password(password);
    }
    if let Some(dbname) = &parsed.dbname {
        cfg.dbname(dbname);
    }
    cfg.application_name(app);
    cfg.connect_timeout(CONNECT_TIMEOUT);
    if let Some(options) = options {
        cfg.options(&options);
    }
    cfg.ssl_mode(if parsed.tls_mode == PgTlsMode::Disable {
        SslMode::Disable
    } else {
        SslMode::Require
    });
    cfg
}

pub const EXPECTED_INTERNAL_DB_HOST: &str = "toonstudio-db.db.onpod.local";
pub const EXPECTED_INTERNAL_DB_PORT: u16 = 5432;
pub const MARKER_ID: &str = "__managed_history_through_0019__";
pub const LEDGER_BOOTSTRAP_ID: &str = "0023_production_migration_ledger";
pub const ONPOD_MIGRATION_RESULT_PREFIX: &str = "TOONSTUDIO_ONPOD_MIGRATION_JSON:";
pub const ONPOD_ADMIN_DB_AUDIT_PREFIX: &str = "TOONSTUDIO_ADMIN_DB_AUDIT_JSON:";
pub const MAX_STDIN_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_AUDIT_STDIN_BYTES: usize = 128 * 1024;
const FORBIDDEN_DSN_QUERY_KEYS: [&str; 11] = [
    "host",
    "hostaddr",
    "port",
    "service",
    "servicefile",
    "options",
    "passfile",
    "sslrootcert",
    "sslcert",
    "sslkey",
    "target_session_attrs",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DsnValidationError {
    Unavailable,
    HostMismatch,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StdinReadError {
    TooLarge,
    IoFailed,
    InvalidUtf8,
}

pub fn read_bounded_stdin<R: Read>(reader: R, max_bytes: usize) -> Result<String, StdinReadError> {
    let cap = (max_bytes as u64).saturating_add(1);
    let mut buf = Vec::new();
    reader
        .take(cap)
        .read_to_end(&mut buf)
        .map_err(|_| StdinReadError::IoFailed)?;
    if buf.len() > max_bytes {
        return Err(StdinReadError::TooLarge);
    }
    String::from_utf8(buf).map_err(|_| StdinReadError::InvalidUtf8)
}

pub fn validate_target_dsn(
    raw_dsn: Option<&str>,
    expected_host: &str,
) -> Result<ParsedPgDsn, DsnValidationError> {
    let trimmed = raw_dsn.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return Err(DsnValidationError::Unavailable);
    }
    let url = Url::parse(trimmed).map_err(|_| DsnValidationError::Unavailable)?;
    if !matches!(url.scheme(), "postgres" | "postgresql") || url.cannot_be_a_base() {
        return Err(DsnValidationError::HostMismatch);
    }
    for (k, _) in url.query_pairs() {
        if FORBIDDEN_DSN_QUERY_KEYS
            .iter()
            .any(|forbidden| k.eq_ignore_ascii_case(forbidden))
        {
            return Err(DsnValidationError::HostMismatch);
        }
    }
    let parsed = parse_pg_dsn(trimmed, PgConnectionMode::Direct)
        .map_err(|_| DsnValidationError::HostMismatch)?;
    if !parsed.host.eq_ignore_ascii_case(expected_host) || parsed.port != EXPECTED_INTERNAL_DB_PORT
    {
        return Err(DsnValidationError::HostMismatch);
    }
    Ok(parsed)
}

pub(crate) struct TlsEnvConfig {
    pub extra_ca_paths: Vec<String>,
    pub cert_sha256_pin: Option<[u8; 32]>,
}

pub(crate) fn load_tls_env_config() -> Result<TlsEnvConfig, String> {
    let cert_sha256_pin =
        parse_cert_sha256_pin(std::env::var("RUST_PG_TLS_CERT_SHA256").ok().as_deref())?;
    let extra_ca_paths = ["NODE_EXTRA_CA_CERTS", "PGSSLROOTCERT"]
        .into_iter()
        .filter_map(|key| {
            std::env::var(key)
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
        .collect();
    Ok(TlsEnvConfig {
        extra_ca_paths,
        cert_sha256_pin,
    })
}

pub(crate) fn build_cli_runtime() -> Result<Runtime, String> {
    RuntimeBuilder::new_multi_thread()
        .worker_threads(2)
        .thread_name("toonstudio-db-ops")
        .enable_io()
        .enable_time()
        .build()
        .map_err(|e| format!("failed to build db-ops tokio runtime: {e}"))
}

pub(crate) struct ConnectedPgClient {
    pub client: Client,
    pub conn_handle: JoinHandle<Result<(), tokio_postgres::Error>>,
    pub conn_fault: Arc<AtomicBool>,
    pub tls_observer: Option<Arc<Mutex<TlsPeerObservation>>>,
}

pub(crate) async fn connect_single_pg(
    parsed: &ParsedPgDsn,
    app_name: &str,
    connect_timeout: Duration,
    tls_env: &TlsEnvConfig,
    observe_tls: bool,
) -> Result<ConnectedPgClient, String> {
    let extra_refs: Vec<&str> = tls_env.extra_ca_paths.iter().map(String::as_str).collect();
    let (tls_cfg, tls_observer) = if observe_tls {
        let observer = Arc::new(Mutex::new(TlsPeerObservation::default()));
        let cfg = build_tls_client_config_with_observer(
            parsed.tls_mode,
            &extra_refs,
            tls_env.cert_sha256_pin,
            Arc::clone(&observer),
        )?;
        (cfg, Some(observer))
    } else {
        let cfg = build_tls_client_config(parsed.tls_mode, &extra_refs, tls_env.cert_sha256_pin)?;
        (cfg, None)
    };
    let mut pg_cfg = build_connection_config(parsed, app_name, None);
    pg_cfg.connect_timeout(connect_timeout);
    let conn_fault = Arc::new(AtomicBool::new(false));
    let conn_fault_task = Arc::clone(&conn_fault);
    let (client, conn_handle) = match tls_cfg {
        None => {
            let (client, conn) = tokio::time::timeout(connect_timeout, pg_cfg.connect(NoTls))
                .await
                .map_err(|_| "connect timeout".to_string())?
                .map_err(|e| format!("connect failed: {}", pg_error_code_or_msg(&e)))?;
            let handle = tokio::spawn(async move {
                let res = conn.await;
                if res.is_err() {
                    conn_fault_task.store(true, Ordering::Release);
                }
                res
            });
            (client, handle)
        }
        Some(cfg) => {
            let connector = MakeRustlsConnect::new(cfg);
            let (client, conn) = tokio::time::timeout(connect_timeout, pg_cfg.connect(connector))
                .await
                .map_err(|_| "connect timeout".to_string())?
                .map_err(|e| format!("connect failed: {}", pg_error_code_or_msg(&e)))?;
            let handle = tokio::spawn(async move {
                let res = conn.await;
                if res.is_err() {
                    conn_fault_task.store(true, Ordering::Release);
                }
                res
            });
            (client, handle)
        }
    };
    Ok(ConnectedPgClient {
        client,
        conn_handle,
        conn_fault,
        tls_observer,
    })
}

pub(crate) fn pg_error_code(err: &tokio_postgres::Error) -> Option<String> {
    err.as_db_error().map(|db| db.code().code().to_string())
}

fn pg_error_code_or_msg(err: &tokio_postgres::Error) -> String {
    pg_error_code(err).unwrap_or_else(|| err.to_string())
}

pub(crate) fn emit_prefixed_json<T: Serialize>(prefix: &str, payload: &T) {
    let serialized = serde_json::to_string(payload)
        .unwrap_or_else(|_| "{\"schemaVersion\":1,\"status\":\"error\",\"reason\":\"SERIALIZE_FAILED\"}".to_string());
    println!("{prefix}{serialized}");
}

pub(crate) fn log_redacted_stderr(context: &str, raw_error: &str, dsn: &str) {
    let safe = redact_pg_error_text(raw_error, dsn);
    eprintln!("[db-ops:{context}] {safe}");
}

pub(crate) fn log_redacted_stderr_with_secret(
    context: &str,
    raw_error: &str,
    dsn: &str,
    secret: &str,
) {
    let mut safe = redact_pg_error_text(raw_error, dsn);
    if !secret.is_empty() {
        safe = safe.replace(secret, "[REDACTED]");
    }
    eprintln!("[db-ops:{context}] {safe}");
}

pub(crate) fn configured_sslmode_label(parsed: &ParsedPgDsn) -> String {
    match parsed.sslmode.as_deref() {
        None => "default".to_string(),
        Some(mode)
            if matches!(
                mode,
                "disable" | "allow" | "prefer" | "require" | "verify-ca" | "verify-full" | "no-verify"
            ) =>
        {
            mode.to_string()
        }
        Some(_) => "unknown".to_string(),
    }
}

pub(crate) fn tls_enabled_for_mode(mode: PgTlsMode) -> bool {
    mode != PgTlsMode::Disable
}

pub(crate) fn is_lowercase_hex_len(value: &str, len: usize) -> bool {
    value.len() == len
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(crate) fn is_valid_migration_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    if bytes.len() < 6 || bytes.len() > 115 {
        return false;
    }
    if !bytes[0..4].iter().all(u8::is_ascii_digit) || bytes[4] != b'_' {
        return false;
    }
    bytes[5..]
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
}

pub(crate) fn parse_safe_count(raw: Option<&str>) -> Option<u64> {
    let text = raw?.trim();
    if text.is_empty() || text.len() > 15 || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let val: u64 = text.parse().ok()?;
    (val <= 9_007_199_254_740_991).then_some(val)
}

pub(crate) fn validate_audit_timestamp(raw: Option<&str>) -> Option<String> {
    let text = raw?;
    let bytes = text.as_bytes();
    if bytes.len() != 24
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
        || bytes[19] != b'.'
        || bytes[23] != b'Z'
    {
        return None;
    }
    let year: u32 = text.get(0..4)?.parse().ok()?;
    if !(2000..=2200).contains(&year) {
        return None;
    }
    let digit_ranges = [0..4, 5..7, 8..10, 11..13, 14..16, 17..19, 20..23];
    if digit_ranges
        .iter()
        .any(|range| !bytes[range.clone()].iter().all(u8::is_ascii_digit))
    {
        return None;
    }
    let month: u32 = text.get(5..7)?.parse().ok()?;
    let day: u32 = text.get(8..10)?.parse().ok()?;
    let hour: u32 = text.get(11..13)?.parse().ok()?;
    let min: u32 = text.get(14..16)?.parse().ok()?;
    let sec: u32 = text.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    Some(text.to_string())
}

pub fn run_cli(args: &[String]) -> i32 {
    if args.len() != 1 {
        eprintln!(
            "[db-ops] usage: toonstudio-core-api-server db-ops <inspect-ledger|apply-additive|admin-readonly-audit>"
        );
        return 2;
    }
    let subcommand = args[0].as_str();
    match subcommand {
        "inspect-ledger" => {
            let payload = match read_bounded_stdin(std::io::stdin().lock(), MAX_STDIN_BYTES) {
                Ok(text) => text,
                Err(_) => {
                    let report = migrations::InspectReport::error("STDIN_PAYLOAD_INVALID");
                    emit_prefixed_json(ONPOD_MIGRATION_RESULT_PREFIX, &report);
                    return 1;
                }
            };
            let report = migrations::run_inspect_cli(&payload);
            let ok = report.status == "ok";
            emit_prefixed_json(ONPOD_MIGRATION_RESULT_PREFIX, &report);
            if ok { 0 } else { 1 }
        }
        "apply-additive" => {
            let payload = match read_bounded_stdin(std::io::stdin().lock(), MAX_STDIN_BYTES) {
                Ok(text) => text,
                Err(_) => {
                    let report = migrations::ApplyReport::error("STDIN_PAYLOAD_INVALID");
                    emit_prefixed_json(ONPOD_MIGRATION_RESULT_PREFIX, &report);
                    return 1;
                }
            };
            let report = migrations::run_apply_cli(&payload);
            let ok = report.status == "ok";
            emit_prefixed_json(ONPOD_MIGRATION_RESULT_PREFIX, &report);
            if ok { 0 } else { 1 }
        }
        "admin-readonly-audit" => {
            let payload = match read_bounded_stdin(std::io::stdin().lock(), MAX_AUDIT_STDIN_BYTES) {
                Ok(text) => text,
                Err(_) => {
                    let report = admin_audit_schema::AuditReport::payload_failed();
                    emit_prefixed_json(ONPOD_ADMIN_DB_AUDIT_PREFIX, &report);
                    return 1;
                }
            };
            let report = admin_audit::run_admin_readonly_audit_cli(&payload);
            let ok = report.status == "ok";
            emit_prefixed_json(ONPOD_ADMIN_DB_AUDIT_PREFIX, &report);
            if ok { 0 } else { 1 }
        }
        _ => {
            eprintln!("[db-ops] unsupported subcommand");
            2
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_stdin_accepts_exact_cap_and_rejects_oversize() {
        let ok = read_bounded_stdin(&b"hello"[..], 5).unwrap();
        assert_eq!(ok, "hello");
        assert_eq!(
            read_bounded_stdin(&b"hello!"[..], 5),
            Err(StdinReadError::TooLarge)
        );
        assert_eq!(
            read_bounded_stdin(&[0xff, 0xfe][..], 8),
            Err(StdinReadError::InvalidUtf8)
        );
    }

    fn synthetic_pg_dsn(user_info: &str, authority_and_path: &str) -> String {
        format!("{0}://{user_info}@{authority_and_path}", "postgresql")
    }

    #[test]
    fn validate_target_dsn_enforces_scheme_host_port_and_forbids_overrides() {
        let ok_dsn = synthetic_pg_dsn(
            "user:s%40cret",
            &format!("{EXPECTED_INTERNAL_DB_HOST}:5432/toonstudio?sslmode=no-verify"),
        );
        let parsed = validate_target_dsn(Some(&ok_dsn), EXPECTED_INTERNAL_DB_HOST).unwrap();
        assert_eq!(parsed.host, EXPECTED_INTERNAL_DB_HOST);
        assert_eq!(parsed.port, 5432);
        assert_eq!(parsed.tls_mode, PgTlsMode::NoVerify);

        assert_eq!(
            validate_target_dsn(None, EXPECTED_INTERNAL_DB_HOST),
            Err(DsnValidationError::Unavailable)
        );
        assert_eq!(
            validate_target_dsn(Some("not-a-url"), EXPECTED_INTERNAL_DB_HOST),
            Err(DsnValidationError::Unavailable)
        );
        for bad in [
            "https://toonstudio-db.db.onpod.local:5432/toonstudio",
            "postgresql://u:p@other.internal:5432/toonstudio",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5433/toonstudio",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?host=evil.internal",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?HOSTADDR=127.0.0.1",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?port=5433",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?service=x",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?servicefile=/tmp/x",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?options=-c%20search_path%3De",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?passfile=/tmp/pw",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?sslrootcert=/tmp/ca",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?sslcert=/tmp/c",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?sslkey=/tmp/k",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?target_session_attrs=any",
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/toonstudio?sslmode=require&sslmode=disable",
        ] {
            assert_eq!(
                validate_target_dsn(Some(bad), EXPECTED_INTERNAL_DB_HOST),
                Err(DsnValidationError::HostMismatch),
                "{bad}"
            );
        }
    }

    #[test]
    fn validates_migration_id_counts_and_audit_timestamps() {
        assert!(is_valid_migration_id("0023_production_migration_ledger"));
        assert!(!is_valid_migration_id("0023_BadCase"));
        assert!(!is_valid_migration_id("0023_foo;DROP"));
        assert_eq!(parse_safe_count(Some("0")), Some(0));
        assert_eq!(parse_safe_count(Some("42")), Some(42));
        assert_eq!(parse_safe_count(Some("-1")), None);
        assert_eq!(parse_safe_count(Some("1234567890123456")), None);
        assert_eq!(
            validate_audit_timestamp(Some("2026-12-29T19:35:22.123Z")),
            Some("2026-12-29T19:35:22.123Z".to_string())
        );
        assert_eq!(validate_audit_timestamp(Some("1999-12-31T23:59:59.000Z")), None);
        assert_eq!(validate_audit_timestamp(Some("2026-12-29T19:35:22Z")), None);
    }

    #[test]
    fn redaction_strips_dsn_credentials_and_newlines() {
        let dsn = synthetic_pg_dsn(
            "dbadmin:Sup3r%40Secret",
            &format!("{EXPECTED_INTERNAL_DB_HOST}:5432/app"),
        );
        let raw = format!("error for {dsn} password Sup3r@Secret\nline2");
        let redacted = redact_pg_error_text(&raw, &dsn);
        assert!(!redacted.contains("Sup3r@Secret"));
        assert!(!redacted.contains("Sup3r%40Secret"));
        assert!(!redacted.contains("dbadmin"));
        assert!(!redacted.contains('\n'));
    }
}
