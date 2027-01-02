//! 서버 환경변수 및 Fail-Closed 기동 설정 로더 (`apps/api/src/config/*` 계약 일치).

use std::collections::{BTreeSet, HashSet};
use std::fmt;
use std::net::IpAddr;
use std::sync::OnceLock;

use crate::aes_gcm::DerivedSessionCrypto;
use crate::crypto::{constant_time_eq, hex_encode, random_bytes};
use crate::pg_read::{parse_pool_max, PgReadSettings};
use crate::pg_tls::{
    load_root_cert_store, parse_cert_sha256_pin, parse_connection_mode, parse_pg_dsn,
    redact_pg_error_text, PgTlsMode,
};

pub const EDGE_ORIGIN_SECRET_MIN_BYTES: usize = 32;
pub const SESSION_SECRET_MIN_BYTES: usize = 32;
pub const DEFAULT_CANONICAL_HOST: &str = "www.toonstudio.cloud";

static EPHEMERAL_DEV_SESSION_SECRET: OnceLock<String> = OnceLock::new();

fn ephemeral_dev_session_secret() -> Result<&'static str, ConfigError> {
    if let Some(existing) = EPHEMERAL_DEV_SESSION_SECRET.get() {
        return Ok(existing.as_str());
    }
    let bytes = random_bytes(32).map_err(|_| {
        ConfigError::InvalidAuthSessionSecret(
            "failed to generate ephemeral development session secret from OS CSPRNG".to_string(),
        )
    })?;
    let candidate = format!("dev-ephemeral-{}", hex_encode(&bytes));
    Ok(EPHEMERAL_DEV_SESSION_SECRET
        .get_or_init(|| candidate)
        .as_str())
}

pub(crate) fn is_ephemeral_dev_session_secret(secret: &str) -> bool {
    EPHEMERAL_DEV_SESSION_SECRET
        .get()
        .is_some_and(|fallback| constant_time_eq(secret.as_bytes(), fallback.as_bytes()))
}

const RUST_DB_R2_ENV_VARS: [&str; 9] = [
    "TOONSTUDIO_RUST_DB_R2_ENDPOINT",
    "TOONSTUDIO_RUST_DB_R2_BUCKET",
    "TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID",
    "TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY",
    "TOONSTUDIO_RUST_DB_R2_PREFIX",
    "TOONSTUDIO_RUST_DB_R2_REGION",
    "TOONSTUDIO_RUST_DB_R2_WAL_INTERVAL_SECS",
    "TOONSTUDIO_RUST_DB_R2_SNAPSHOT_INTERVAL_SECS",
    "TOONSTUDIO_RUST_DB_R2_MAX_DIRTY_BYTES",
];

pub const PRODUCTION_CORS_ORIGINS: [&str; 2] =
    ["https://www.toonstudio.cloud", "https://toonstudio.cloud"];

pub const LOCAL_CORS_ORIGINS: [&str; 6] = [
    "http://localhost:5173",
    "http://localhost:5181",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5181",
    "http://localhost:4001",
    "http://127.0.0.1:4001",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApiRuntimeRole {
    Full,
    StudioLive,
    CapabilityWorker,
}
impl ApiRuntimeRole {
    pub fn parse(raw: Option<&str>) -> Result<Self, ConfigError> {
        let trimmed = raw.map(str::trim).filter(|s| !s.is_empty());
        match trimmed.unwrap_or("full") {
            "full" => Ok(Self::Full),
            "studio-live" => Ok(Self::StudioLive),
            "capability-worker" => Ok(Self::CapabilityWorker),
            _ => Err(ConfigError::InvalidRuntimeRole),
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::StudioLive => "studio-live",
            Self::CapabilityWorker => "capability-worker",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CoreRuntimeMode {
    Mixed,
    RustStandalone,
    RustPg17Runtime,
}

impl CoreRuntimeMode {
    pub fn parse(raw: Option<&str>) -> Result<Self, ConfigError> {
        let trimmed = raw.map(str::trim).filter(|s| !s.is_empty());
        match trimmed.unwrap_or("mixed") {
            "mixed" => Ok(Self::Mixed),
            "rust-standalone" => Ok(Self::RustStandalone),
            "rust-pg17-runtime" => Ok(Self::RustPg17Runtime),
            other => Err(ConfigError::InvalidCoreRuntimeMode(other.to_string())),
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Mixed => "mixed",
            Self::RustStandalone => "rust-standalone",
            Self::RustPg17Runtime => "rust-pg17-runtime",
        }
    }
}

#[path = "config_studio_live.rs"]
mod config_studio_live;
pub use config_studio_live::{
    StudioLiveClusterAdapterConfig, StudioLivePostgresConfig,
    STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX, STUDIO_LIVE_POSTGRES_POOL_MAX_MAX,
    STUDIO_LIVE_POSTGRES_POOL_MIN_MAX,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConfigError {
    InvalidEdgeOriginSecret,
    InvalidAuthSessionSecret(String),
    InvalidRuntimeRole,
    InvalidCoreRuntimeMode(String),
    InvalidPg17Domain(String),
    InvalidPort(String),
    InvalidLegacyUpstreamUrl(String),
    InvalidDatabaseUrl(String),
    InvalidStudioLiveAdapter(String),
}
impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidEdgeOriginSecret => write!(
                f,
                "CLOUDFLARE_EDGE_ORIGIN_SECRET must be unpadded and at least 32 UTF-8 bytes"
            ),
            Self::InvalidAuthSessionSecret(msg) => write!(f, "{msg}"),
            Self::InvalidRuntimeRole => write!(f, "API_RUNTIME_ROLE is invalid"),
            Self::InvalidCoreRuntimeMode(val) => {
                write!(f, "CORE_API_RUNTIME_MODE is invalid: {val}")
            }
            Self::InvalidPg17Domain(val) => write!(f, "RUST_PG17_DOMAINS entry is invalid: {val}"),
            Self::InvalidPort(val) => write!(f, "PORT/CORE_API_PORT is invalid: {val}"),
            Self::InvalidLegacyUpstreamUrl(val) => {
                write!(f, "LEGACY_API_UPSTREAM_URL is invalid: {val}")
            }
            Self::InvalidDatabaseUrl(msg) => write!(f, "{msg}"),
            Self::InvalidStudioLiveAdapter(msg) => write!(f, "{msg}"),
        }
    }
}

impl ConfigError {
    pub const fn code(&self) -> &'static str {
        match self {
            Self::InvalidEdgeOriginSecret => "INVALID_EDGE_ORIGIN_SECRET",
            Self::InvalidAuthSessionSecret(_) => "INVALID_AUTH_SESSION_SECRET",
            Self::InvalidRuntimeRole => "INVALID_RUNTIME_ROLE",
            Self::InvalidCoreRuntimeMode(_) => "INVALID_CORE_RUNTIME_MODE",
            Self::InvalidPg17Domain(_) => "INVALID_PG17_DOMAIN",
            Self::InvalidPort(_) => "INVALID_PORT",
            Self::InvalidLegacyUpstreamUrl(_) => "INVALID_LEGACY_UPSTREAM_URL",
            Self::InvalidDatabaseUrl(_) => "INVALID_DATABASE_URL",
            Self::InvalidStudioLiveAdapter(_) => "INVALID_STUDIO_LIVE_ADAPTER",
        }
    }
}

impl std::error::Error for ConfigError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrustedIpHeader {
    CfConnectingIp,
    XRealIp,
    XForwardedFor,
}

impl TrustedIpHeader {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::CfConnectingIp => "cf-connecting-ip",
            Self::XRealIp => "x-real-ip",
            Self::XForwardedFor => "x-forwarded-for",
        }
    }
}

/// 기동 시 1회 파싱해 매 요청 `std::env::var`(`ENV_LOCK`) 및 `HashSet` 재할당을 제거하는 속도 제한 신뢰 설정.
#[derive(Debug, Clone)]
pub struct RateLimitEnvConfig {
    pub edge_client_ip_enabled: bool,
    pub trusted_proxy_enabled: bool,
    pub trusted_proxy_ips: HashSet<IpAddr>,
    pub trusted_client_ip_header: Option<TrustedIpHeader>,
    pub trusted_proxy_max_hops: Option<usize>,
}

impl Default for RateLimitEnvConfig {
    fn default() -> Self {
        Self {
            edge_client_ip_enabled: false,
            trusted_proxy_enabled: false,
            trusted_proxy_ips: HashSet::new(),
            trusted_client_ip_header: None,
            trusted_proxy_max_hops: Some(8),
        }
    }
}

impl RateLimitEnvConfig {
    pub fn from_env_fn<F: Fn(&str) -> Option<String>>(get: &F) -> Self {
        let edge_client_ip_enabled = get("AUTH_EDGE_CLIENT_IP_ENABLED").as_deref() == Some("true");
        let trusted_proxy_enabled = get("AUTH_TRUSTED_PROXY_ENABLED").as_deref() == Some("true");
        let trusted_proxy_ips = if trusted_proxy_enabled {
            get("AUTH_TRUSTED_PROXY_IPS")
                .filter(|raw| !raw.trim().is_empty())
                .and_then(|raw| raw.split(',').map(parse_canonical_ip_addr).collect())
                .unwrap_or_default()
        } else {
            HashSet::new()
        };
        let trusted_client_ip_header = match get("AUTH_TRUSTED_CLIENT_IP_HEADER").as_deref() {
            Some("cf-connecting-ip") => Some(TrustedIpHeader::CfConnectingIp),
            Some("x-real-ip") => Some(TrustedIpHeader::XRealIp),
            Some("x-forwarded-for") => Some(TrustedIpHeader::XForwardedFor),
            _ => None,
        };
        let trusted_proxy_max_hops = match get("AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS") {
            Some(ref raw) if !raw.trim().is_empty() => raw
                .trim()
                .parse::<usize>()
                .ok()
                .filter(|n| (1..=32).contains(n)),
            _ => Some(8),
        };
        Self {
            edge_client_ip_enabled,
            trusted_proxy_enabled,
            trusted_proxy_ips,
            trusted_client_ip_header,
            trusted_proxy_max_hops,
        }
    }
}

fn parse_canonical_ip_addr(raw: &str) -> Option<IpAddr> {
    let trimmed = raw.trim();
    let unbracketed = trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(trimmed);
    unbracketed.parse::<IpAddr>().ok().map(|addr| addr.to_canonical())
}

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub furniture_storage: Option<crate::routes::space_decoration::Storage>,
    pub incidents: crate::routes::incidents::Config,
    pub supporter: crate::routes::supporter_payment::Settings,
    pub commerce_payment: crate::routes::commerce_payment_provider::Settings,
    pub host: String,
    pub port: u16,
    pub node_env: String,
    pub edge_origin_secret: Option<Vec<u8>>,
    /// 세션 서명·검증 비밀키.
    ///
    /// 불변식: `session_crypto`는 반드시 이 값에서 파생되어야 한다. 런타임/테스트에서
    /// 비밀키를 교체할 때는 두 필드가 어긋나지 않도록 [`Self::set_auth_session_secret`]을 사용한다.
    pub auth_session_secret: String,
    /// `auth_session_secret`에서 기동 시 1회 파생한 세션 쿠키 AES-256-GCM 컨텍스트.
    pub session_crypto: DerivedSessionCrypto,
    pub rate_limit_env: RateLimitEnvConfig,
    pub has_database_url: bool,
    pub runtime_role: ApiRuntimeRole,
    pub runtime_mode: CoreRuntimeMode,
    pub rust_pg17_domains: BTreeSet<String>,
    pub cors_allowed_origins: BTreeSet<String>,
    pub legacy_api_upstream_url: Option<String>,
    pub traffic_analytics_hash_secret: Option<String>,
    pub canonical_host: String,
    pub catalog_file: Option<String>,
    pub worker_threads: usize,
    pub allow_local_auto_verify_signup: bool,
    pub native_realtime_enabled: bool,
    /// `STUDIO_LIVE_CLUSTER_ADAPTER` 검증 결과 (`memory` 기본값 | `postgres`).
    pub studio_live_cluster_adapter: StudioLiveClusterAdapterConfig,
    /// `STUDIO_LIVE_CLUSTER_ADAPTER`가 `postgres`로 설정된 경우 `true`.
    pub studio_live_multi_instance: bool,
    pub studio_live_voice_enabled: bool,
    pub studio_raster_asset_admission: Option<String>,
    pub pg_read_settings: Option<PgReadSettings>,
    pub pg_rw_settings: Option<PgReadSettings>,
    pub pg_write_settings: Option<PgReadSettings>,
}
impl ServerConfig {
    pub fn is_production(&self) -> bool {
        self.node_env == "production"
    }

    pub fn is_pg17_domain_enabled(&self, module: &str) -> bool {
        if !crate::pg_rw::is_pg17_direct_ready(module) {
            return false;
        }
        if self.runtime_mode == CoreRuntimeMode::RustPg17Runtime && self.rust_pg17_domains.is_empty()
        {
            return true;
        }
        self.rust_pg17_domains.contains(module)
    }

    pub fn effective_pg17_domains(&self) -> Vec<&str> {
        if self.runtime_mode == CoreRuntimeMode::RustPg17Runtime && self.rust_pg17_domains.is_empty()
        {
            crate::pg_rw::PG17_DIRECT_READY_DOMAINS.to_vec()
        } else {
            self.rust_pg17_domains
                .iter()
                .map(String::as_str)
                .filter(|name| crate::pg_rw::is_pg17_direct_ready(name))
                .collect()
        }
    }

    pub fn set_auth_session_secret(&mut self, secret: impl Into<String>) {
        let next = secret.into();
        self.session_crypto = DerivedSessionCrypto::from_secret(&next);
        self.auth_session_secret = next;
    }

    pub fn use_native_realtime(&self) -> bool {
        self.native_realtime_enabled || self.legacy_api_upstream_url.is_none()
    }

    pub fn edge_origin_auth_status(&self) -> &'static str {
        if self.edge_origin_secret.is_some() {
            "enforced"
        } else {
            "disabled"
        }
    }

    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_env_map(|key| std::env::var(key).ok())
    }

    pub fn from_env_map<F>(get: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let node_env = get("NODE_ENV")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "development".to_string());
        let is_prod = node_env == "production";

        let host = first_non_empty(&get, &["CORE_API_HOST", "NEST_API_HOST"])
            .unwrap_or_else(|| "0.0.0.0".to_string());
        let port = parse_port(&get)?;
        let edge_origin_secret =
            resolve_edge_origin_secret(get("CLOUDFLARE_EDGE_ORIGIN_SECRET").as_deref())?;
        let auth_session_secret = resolve_auth_session_secret(&get, is_prod)?;
        let runtime_role = ApiRuntimeRole::parse(get("API_RUNTIME_ROLE").as_deref())?;
        let runtime_mode = CoreRuntimeMode::parse(get("CORE_API_RUNTIME_MODE").as_deref())?;
        let rust_pg17_domains = parse_rust_pg17_domains(get("RUST_PG17_DOMAINS").as_deref())?;
        let cors_allowed_origins =
            build_cors_origins(get("API_CORS_ALLOWED_ORIGINS").as_deref(), is_prod);
        let legacy_api_upstream_url =
            parse_legacy_upstream(get("LEGACY_API_UPSTREAM_URL").as_deref())?;
        let traffic_analytics_hash_secret =
            first_non_empty(&get, &["TRAFFIC_ANALYTICS_HASH_SECRET"]);
        let canonical_host = normalize_canonical_host(get("CANONICAL_HOST").as_deref());
        let catalog_file = first_non_empty(&get, &["WEBDEX_CATALOG_FILE", "WEBDEX_CATALOG_GZ"]);
        let worker_threads = parse_workers(get("CORE_API_WORKERS").as_deref());
        let allow_local_auto_verify_signup = !is_prod
            && !matches!(
                get("AUTH_EMAIL_PROVIDER").as_deref().map(str::trim),
                Some("resend")
            )
            && get("RESEND_API_KEY")
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .is_empty();
        let native_realtime_enabled = matches!(
            get("RUST_NATIVE_REALTIME")
                .as_deref()
                .map(str::trim)
                .map(str::to_ascii_lowercase)
                .as_deref(),
            Some("1" | "true" | "yes" | "on")
        );
        let studio_live_cluster_adapter =
            config_studio_live::resolve_studio_live_cluster_adapter(&get, &node_env)?;
        let studio_live_multi_instance = studio_live_cluster_adapter.is_multi_instance();
        // NestJS `resolveStudioLiveFeaturePolicy`와 동일하게 정확한 `"true"`일 때만 활성화한다.
        let studio_live_voice_enabled = get("STUDIO_LIVE_VOICE_ENABLED").as_deref() == Some("true");
        let studio_raster_asset_admission = get("STUDIO_RASTER_ASSET_ADMISSION");
        let pg_read_settings = resolve_pg_settings(&get, "DATABASE_URL")?;
        let needs_pg_rw =
            runtime_mode == CoreRuntimeMode::RustPg17Runtime || !rust_pg17_domains.is_empty();
        let pg_rw_settings = if needs_pg_rw {
            resolve_pg_settings_with_pool_env(&get, "DATABASE_URL", "RUST_PG_RW_POOL_MAX")?
        } else {
            None
        };
        let pg_write_settings = resolve_pg_settings(&get, "RUST_PG_WRITE_DSN")?;
        let has_rust_db_path = get("TOONSTUDIO_RUST_DB_PATH").is_some_and(|v| !v.trim().is_empty());
        let has_rust_db_r2 = RUST_DB_R2_ENV_VARS
            .iter()
            .any(|key| get(key).is_some_and(|v| !v.trim().is_empty()));
        if runtime_mode == CoreRuntimeMode::RustPg17Runtime {
            if legacy_api_upstream_url.is_some() {
                return Err(ConfigError::InvalidLegacyUpstreamUrl(
                    "LEGACY_API_UPSTREAM_URL must not be set in rust-pg17-runtime mode".into(),
                ));
            }
            if pg_rw_settings.is_none() {
                return Err(ConfigError::InvalidDatabaseUrl(
                    "DATABASE_URL is required in rust-pg17-runtime mode".into(),
                ));
            }
            if has_rust_db_path {
                return Err(ConfigError::InvalidDatabaseUrl(
                    "TOONSTUDIO_RUST_DB_PATH must not be set in rust-pg17-runtime mode".into(),
                ));
            }
            if has_rust_db_r2 {
                return Err(ConfigError::InvalidDatabaseUrl(
                    "TOONSTUDIO_RUST_DB_R2_* must not be set in rust-pg17-runtime mode".into(),
                ));
            }
            if pg_write_settings.is_some() {
                return Err(ConfigError::InvalidDatabaseUrl(
                    "RUST_PG_WRITE_DSN is forbidden in rust-pg17-runtime mode".into(),
                ));
            }
        } else if !rust_pg17_domains.is_empty() && pg_rw_settings.is_none() {
            return Err(ConfigError::InvalidDatabaseUrl(
                "DATABASE_URL is required when RUST_PG17_DOMAINS is set".into(),
            ));
        }
        if legacy_api_upstream_url.is_some() && pg_write_settings.is_some() {
            return Err(ConfigError::InvalidDatabaseUrl(
                "RUST_PG_WRITE_DSN requires standalone mode".into(),
            ));
        }

        let session_crypto = DerivedSessionCrypto::from_secret(&auth_session_secret);
        let rate_limit_env = RateLimitEnvConfig::from_env_fn(&get);
        let has_database_url = get("DATABASE_URL").is_some_and(|v| !v.trim().is_empty());

        Ok(Self {
            furniture_storage: crate::routes::space_decoration::Storage::from_env(&get),
            incidents: crate::routes::incidents::Config::from_env(&get),
            supporter: crate::routes::supporter_payment::Settings::from_env(&get),
            commerce_payment: crate::routes::commerce_payment_provider::Settings::from_env(&get),
            host,
            port,
            node_env,
            edge_origin_secret,
            auth_session_secret,
            session_crypto,
            rate_limit_env,
            has_database_url,
            runtime_role,
            runtime_mode,
            rust_pg17_domains,
            cors_allowed_origins,
            legacy_api_upstream_url,
            traffic_analytics_hash_secret,
            canonical_host,
            catalog_file,
            worker_threads,
            allow_local_auto_verify_signup,
            native_realtime_enabled,
            studio_live_cluster_adapter,
            studio_live_multi_instance,
            studio_live_voice_enabled,
            studio_raster_asset_admission,
            pg_read_settings,
            pg_rw_settings,
            pg_write_settings,
        })
    }
}

fn parse_rust_pg17_domains(raw: Option<&str>) -> Result<BTreeSet<String>, ConfigError> {
    let mut domains = BTreeSet::new();
    let mut has_wildcard = false;
    let Some(value) = raw else {
        return Ok(domains);
    };
    for part in value.split(',') {
        let token = part.trim().to_ascii_lowercase();
        if token.is_empty() {
            continue;
        }
        if token == "*" || token == "all" {
            has_wildcard = true;
            continue;
        }
        if crate::pg_rw::is_pg17_direct_ready(&token) {
            domains.insert(token);
        } else {
            return Err(ConfigError::InvalidPg17Domain(token));
        }
    }
    if has_wildcard {
        domains.extend(
            crate::pg_rw::PG17_DIRECT_READY_DOMAINS
                .iter()
                .map(|name| (*name).to_string()),
        );
    }
    Ok(domains)
}

fn resolve_pg_settings<F>(get: &F, name: &str) -> Result<Option<PgReadSettings>, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    resolve_pg_settings_with_pool_env(get, name, "RUST_PG_READ_POOL_MAX")
}

pub fn parse_rw_pool_max(raw: Option<&str>) -> Result<usize, String> {
    let trimmed = raw.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return Ok(crate::pg_rw::DEFAULT_PG_RW_POOL_MAX);
    }
    let parsed: usize = trimmed
        .parse()
        .map_err(|_| format!("invalid RUST_PG_RW_POOL_MAX value: {trimmed}"))?;
    Ok(parsed.clamp(1, crate::pg_rw::MAX_PG_RW_POOL_MAX))
}

fn resolve_pg_settings_with_pool_env<F>(
    get: &F,
    name: &str,
    pool_max_env: &str,
) -> Result<Option<PgReadSettings>, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    let Some(dsn) = first_non_empty(get, &[name]) else {
        return Ok(None);
    };
    let connection_mode = parse_connection_mode(get("WEBDEX_PG_CONNECTION_MODE").as_deref())
        .map_err(ConfigError::InvalidDatabaseUrl)?;
    let max_size = if pool_max_env == "RUST_PG_RW_POOL_MAX" {
        parse_rw_pool_max(get(pool_max_env).as_deref())
    } else {
        parse_pool_max(get(pool_max_env).as_deref())
            .map_err(|e| e.replace("RUST_PG_READ_POOL_MAX", pool_max_env))
    }
    .map_err(ConfigError::InvalidDatabaseUrl)?;
    let cert_sha256_pin = parse_cert_sha256_pin(get("RUST_PG_TLS_CERT_SHA256").as_deref())
        .map_err(ConfigError::InvalidDatabaseUrl)?;
    let extra_ca_paths: Vec<String> = ["NODE_EXTRA_CA_CERTS", "PGSSLROOTCERT"]
        .into_iter()
        .filter_map(|k| first_non_empty(get, &[k]))
        .collect();
    let parsed = parse_pg_dsn(&dsn, connection_mode)
        .map_err(|e| ConfigError::InvalidDatabaseUrl(redact_pg_error_text(&e, &dsn)))?;
    if parsed.tls_mode == PgTlsMode::VerifyFull {
        let refs: Vec<&str> = extra_ca_paths.iter().map(String::as_str).collect();
        load_root_cert_store(&refs).map_err(ConfigError::InvalidDatabaseUrl)?;
    }
    Ok(Some(PgReadSettings {
        dsn,
        max_size,
        connection_mode,
        extra_ca_paths,
        cert_sha256_pin,
    }))
}
fn first_non_empty<F>(get: &F, keys: &[&str]) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    keys.iter().find_map(|k| {
        get(k)
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    })
}

fn parse_port<F>(get: &F) -> Result<u16, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    let raw = first_non_empty(get, &["PORT", "CORE_API_PORT", "NEST_API_PORT"]);
    let Some(val) = raw else {
        return Ok(4001);
    };
    val.parse::<u16>()
        .map_err(|_| ConfigError::InvalidPort(val))
}

fn parse_workers(raw: Option<&str>) -> usize {
    let default_workers = std::thread::available_parallelism()
        .map(|n| (n.get() * 2).clamp(4, 32))
        .unwrap_or(8);
    raw.and_then(|s| s.trim().parse::<usize>().ok())
        .map(|n| n.clamp(2, 128))
        .unwrap_or(default_workers)
}
pub fn resolve_edge_origin_secret(raw: Option<&str>) -> Result<Option<Vec<u8>>, ConfigError> {
    let Some(raw_val) = raw else {
        return Ok(None);
    };
    if raw_val.is_empty() {
        return Ok(None);
    }
    let normalized = raw_val.trim();
    if raw_val != normalized || normalized.len() < EDGE_ORIGIN_SECRET_MIN_BYTES {
        return Err(ConfigError::InvalidEdgeOriginSecret);
    }
    Ok(Some(normalized.as_bytes().to_vec()))
}

fn resolve_auth_session_secret<F>(get: &F, is_prod: bool) -> Result<String, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    for key in ["AUTH_SESSION_SECRET", "AUTH_STATE_SECRET"] {
        if let Some(raw) = get(key) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                if is_prod && (raw != trimmed || trimmed.len() < SESSION_SECRET_MIN_BYTES) {
                    return Err(ConfigError::InvalidAuthSessionSecret(format!(
                        "{key} must be an unpadded secret of at least {SESSION_SECRET_MIN_BYTES} UTF-8 bytes in production"
                    )));
                }
                return Ok(trimmed.to_string());
            }
        }
    }
    if is_prod {
        return Err(ConfigError::InvalidAuthSessionSecret(
            "AUTH_SESSION_SECRET (or AUTH_STATE_SECRET) must be set in production".to_string(),
        ));
    }
    Ok(ephemeral_dev_session_secret()?.to_string())
}
pub fn normalize_origin(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let (scheme, rest) = if let Some(r) = trimmed.strip_prefix("https://") {
        ("https", r)
    } else {
        let r = trimmed.strip_prefix("http://")?;
        ("http", r)
    };
    let authority = rest.strip_suffix('/').unwrap_or(rest).to_ascii_lowercase();
    if !is_valid_authority(&authority) {
        return None;
    }
    Some(format!("{scheme}://{authority}"))
}

pub fn is_canonical_browser_origin(origin: &str, is_production: bool) -> bool {
    let (scheme, authority) = if let Some(r) = origin.strip_prefix("https://") {
        ("https", r)
    } else if let Some(r) = origin.strip_prefix("http://") {
        ("http", r)
    } else {
        return false;
    };
    if is_production && scheme != "https" {
        return false;
    }
    authority == authority.to_ascii_lowercase() && is_valid_authority(authority)
}

fn is_valid_authority(authority: &str) -> bool {
    if authority.is_empty()
        || authority.contains('/')
        || authority.contains('?')
        || authority.contains('#')
        || authority.contains('@')
        || authority.chars().any(char::is_whitespace)
    {
        return false;
    }
    if let Some(after_open) = authority.strip_prefix('[') {
        let Some((ipv6_host, tail)) = after_open.split_once(']') else {
            return false;
        };
        if ipv6_host.is_empty() || ipv6_host.contains('[') {
            return false;
        }
        return if tail.is_empty() {
            true
        } else if let Some(port) = tail.strip_prefix(':') {
            !port.is_empty()
                && port.bytes().all(|b| b.is_ascii_digit())
                && port.parse::<u16>().is_ok_and(|p| p > 0)
        } else {
            false
        };
    }
    if authority.contains('[') || authority.contains(']') {
        return false;
    }
    if let Some((host, port)) = authority.rsplit_once(':') {
        if host.is_empty()
            || host.contains(':')
            || port.is_empty()
            || !port.bytes().all(|b| b.is_ascii_digit())
        {
            return false;
        }
        return port.parse::<u16>().is_ok_and(|p| p > 0);
    }
    true
}
pub fn build_cors_origins(configured: Option<&str>, is_prod: bool) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    for origin in PRODUCTION_CORS_ORIGINS {
        out.insert(origin.to_string());
    }
    if !is_prod {
        for origin in LOCAL_CORS_ORIGINS {
            out.insert(origin.to_string());
        }
    }
    if let Some(raw) = configured {
        for part in raw.split(',') {
            if let Some(norm) = normalize_origin(part) {
                if !is_prod || norm.starts_with("https://") {
                    out.insert(norm);
                }
            }
        }
    }
    out
}

fn parse_legacy_upstream(raw: Option<&str>) -> Result<Option<String>, ConfigError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let Some(norm) = normalize_origin(val) else {
        return Err(ConfigError::InvalidLegacyUpstreamUrl(val.to_string()));
    };
    Ok(Some(norm))
}

fn normalize_canonical_host(raw: Option<&str>) -> String {
    let Some(candidate) = raw.map(|s| s.trim().to_ascii_lowercase()) else {
        return DEFAULT_CANONICAL_HOST.to_string();
    };
    if candidate.is_empty()
        || candidate.len() > 253
        || !candidate.contains('.')
        || !candidate
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return DEFAULT_CANONICAL_HOST.to_string();
    }
    candidate
}
#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
