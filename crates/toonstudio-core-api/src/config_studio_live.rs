#![forbid(unsafe_code)]
//! `STUDIO_LIVE_CLUSTER_ADAPTER` 및 `STUDIO_LIVE_POSTGRES_*` 설정 파서 (`studio-postgres-io.adapter.ts` 패리티).

use std::collections::HashSet;
use std::fmt;
use std::net::IpAddr;

use url::{Host, Url};

use crate::config::ConfigError;
use crate::pg_tls::{
    load_root_cert_store, parse_cert_sha256_pin, parse_pg_dsn, redact_pg_error_text,
    PgConnectionMode, PgTlsMode,
};

pub const STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX: usize = 2;
pub const STUDIO_LIVE_POSTGRES_POOL_MIN_MAX: usize = 2;
pub const STUDIO_LIVE_POSTGRES_POOL_MAX_MAX: usize = 10;

#[derive(Clone, PartialEq, Eq)]
pub struct StudioLivePostgresConfig {
    pub dsn: String,
    pub pool_max: usize,
    pub inline_binary_payloads: bool,
    pub extra_ca_paths: Vec<String>,
    pub cert_sha256_pin: Option<[u8; 32]>,
}

impl fmt::Debug for StudioLivePostgresConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("StudioLivePostgresConfig")
            .field("dsn", &redact_pg_error_text(&self.dsn, &self.dsn))
            .field("pool_max", &self.pool_max)
            .field("inline_binary_payloads", &self.inline_binary_payloads)
            .field("extra_ca_paths", &self.extra_ca_paths)
            .field("has_cert_sha256_pin", &self.cert_sha256_pin.is_some())
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StudioLiveClusterAdapterConfig {
    Memory,
    Postgres(StudioLivePostgresConfig),
}

impl StudioLiveClusterAdapterConfig {
    pub const fn is_multi_instance(&self) -> bool {
        matches!(self, Self::Postgres(_))
    }

    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Memory => "memory",
            Self::Postgres(_) => "postgres",
        }
    }
}

pub(crate) fn resolve_studio_live_cluster_adapter<F>(
    get: &F,
    node_env: &str,
) -> Result<StudioLiveClusterAdapterConfig, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    let mode = get("STUDIO_LIVE_CLUSTER_ADAPTER")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "memory".to_string());
    if mode == "memory" {
        return Ok(StudioLiveClusterAdapterConfig::Memory);
    }
    if mode != "postgres" {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_CLUSTER_ADAPTER must be memory or postgres".into(),
        ));
    }

    let dsn = parse_direct_postgres_url(get("STUDIO_LIVE_POSTGRES_URL").as_deref(), node_env)?;
    let pool_max = parse_pool_max(get("STUDIO_LIVE_POSTGRES_POOL_MAX").as_deref())?;
    let inline_binary_payloads = parse_inline_binary_opt_in(
        get("STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED").as_deref(),
    )?;
    let cert_sha256_pin = parse_cert_sha256_pin(get("RUST_PG_TLS_CERT_SHA256").as_deref())
        .map_err(ConfigError::InvalidStudioLiveAdapter)?;
    let extra_ca_paths: Vec<String> = ["NODE_EXTRA_CA_CERTS", "PGSSLROOTCERT"]
        .into_iter()
        .filter_map(|k| {
            get(k)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
        .collect();
    let parsed = parse_pg_dsn(&dsn, PgConnectionMode::Direct)
        .map_err(|e| ConfigError::InvalidStudioLiveAdapter(redact_pg_error_text(&e, &dsn)))?;
    if parsed.tls_mode == PgTlsMode::VerifyFull {
        let refs: Vec<&str> = extra_ca_paths.iter().map(String::as_str).collect();
        load_root_cert_store(&refs).map_err(ConfigError::InvalidStudioLiveAdapter)?;
    }
    Ok(StudioLiveClusterAdapterConfig::Postgres(
        StudioLivePostgresConfig {
            dsn,
            pool_max,
            inline_binary_payloads,
            extra_ca_paths,
            cert_sha256_pin,
        },
    ))
}

fn parse_pool_max(raw: Option<&str>) -> Result<usize, ConfigError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX);
    };
    if !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_POOL_MAX must be an integer".into(),
        ));
    }
    let parsed = trimmed.parse::<usize>().map_err(|_| {
        ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_POOL_MAX must be an integer".into(),
        )
    })?;
    if !(STUDIO_LIVE_POSTGRES_POOL_MIN_MAX..=STUDIO_LIVE_POSTGRES_POOL_MAX_MAX).contains(&parsed) {
        return Err(ConfigError::InvalidStudioLiveAdapter(format!(
            "STUDIO_LIVE_POSTGRES_POOL_MAX must be between {STUDIO_LIVE_POSTGRES_POOL_MIN_MAX} and {STUDIO_LIVE_POSTGRES_POOL_MAX_MAX}"
        )));
    }
    Ok(parsed)
}

fn parse_inline_binary_opt_in(raw: Option<&str>) -> Result<bool, ConfigError> {
    match raw.map(str::trim).unwrap_or("") {
        "" | "false" => Ok(false),
        "true" => Ok(true),
        _ => Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED must be true or false".into(),
        )),
    }
}

fn is_loopback_host(host: &Host<&str>) -> bool {
    match host {
        Host::Domain(d) => {
            let trimmed = d.trim_end_matches('.');
            let unbracketed = trimmed
                .strip_prefix('[')
                .and_then(|s| s.strip_suffix(']'))
                .unwrap_or(trimmed);
            unbracketed.eq_ignore_ascii_case("localhost")
                || unbracketed
                    .parse::<IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
        }
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
    }
}

fn parse_direct_postgres_url(raw: Option<&str>, node_env: &str) -> Result<String, ConfigError> {
    let Some(connection_string) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_URL is required when STUDIO_LIVE_CLUSTER_ADAPTER=postgres".into(),
        ));
    };
    let url = Url::parse(connection_string).map_err(|e| {
        ConfigError::InvalidStudioLiveAdapter(redact_pg_error_text(
            &format!("STUDIO_LIVE_POSTGRES_URL must be a valid PostgreSQL URL: {e}"),
            connection_string,
        ))
    })?;
    let host_ref = url.host();
    let complete = matches!(url.scheme(), "postgres" | "postgresql")
        && !url.cannot_be_a_base()
        && host_ref.is_some()
        && !url.username().is_empty()
        && !url.path().is_empty()
        && url.path() != "/"
        && url.fragment().is_none();
    if !complete {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_URL must be a complete PostgreSQL URL".into(),
        ));
    }

    let mut seen_keys = HashSet::new();
    let mut sslmode: Option<String> = None;
    for (raw_key, raw_val) in url.query_pairs() {
        let lower_key = raw_key.to_ascii_lowercase();
        if !seen_keys.insert(lower_key.clone()) {
            return Err(ConfigError::InvalidStudioLiveAdapter(format!(
                "STUDIO_LIVE_POSTGRES_URL must not repeat the {lower_key} query parameter"
            )));
        }
        if raw_key != lower_key || !matches!(lower_key.as_str(), "sslmode" | "channel_binding") {
            return Err(ConfigError::InvalidStudioLiveAdapter(
                "STUDIO_LIVE_POSTGRES_URL query parameters are limited to lowercase sslmode and channel_binding".into(),
            ));
        }
        if lower_key == "channel_binding" {
            let binding = raw_val.trim().to_ascii_lowercase();
            if !matches!(binding.as_str(), "disable" | "prefer" | "require") {
                return Err(ConfigError::InvalidStudioLiveAdapter(
                    "STUDIO_LIVE_POSTGRES_URL channel_binding must be disable, prefer, or require"
                        .into(),
                ));
            }
        } else {
            let mode = raw_val.trim().to_ascii_lowercase();
            if !matches!(
                mode.as_str(),
                "disable" | "allow" | "prefer" | "require" | "verify-ca" | "verify-full" | "no-verify"
            ) {
                return Err(ConfigError::InvalidStudioLiveAdapter(
                    "STUDIO_LIVE_POSTGRES_URL sslmode is invalid".into(),
                ));
            }
            sslmode = Some(mode);
        }
    }

    let host_obj = host_ref.expect("checked host_ref.is_some()");
    let lower_host = match &host_obj {
        Host::Domain(d) => d.to_ascii_lowercase(),
        Host::Ipv4(ip) => ip.to_string(),
        Host::Ipv6(ip) => ip.to_string(),
    };
    if lower_host.contains("pooler") || lower_host.contains("pgbouncer") {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_URL must use a direct PostgreSQL endpoint because LISTEN is unavailable through a transaction pooler".into(),
        ));
    }

    let allows_local_plaintext = node_env != "production" && is_loopback_host(&host_obj);
    let secure_ssl = matches!(
        sslmode.as_deref(),
        Some("require" | "verify-ca" | "verify-full")
    );
    if !allows_local_plaintext && !secure_ssl {
        return Err(ConfigError::InvalidStudioLiveAdapter(
            "STUDIO_LIVE_POSTGRES_URL must use sslmode=require, verify-ca, or verify-full; plaintext is allowed only for loopback development".into(),
        ));
    }
    Ok(connection_string.to_string())
}
