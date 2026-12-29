//! PostgreSQL 17 직접 읽기/쓰기 연결 풀 (자동 DDL 금지, 2-워커 Tokio 런타임 + deadpool-postgres).

pub mod admin_console;
pub mod admin_nestjs_quality;
pub mod admin_production_changes;
pub mod admin_workspace;
pub mod auth;
pub mod business_inquiry;
pub mod business_plan;
pub mod collab_hiring;
pub mod commerce;
pub mod community;
pub mod community_participation;
pub mod corporate_b2b;
pub mod creator;
pub mod creator_analytics;
pub mod creator_ecosystem;
pub mod creator_intelligence;
pub mod creator_marketplace;
pub mod creator_support;
pub mod customer_support;
pub mod education;
pub mod feedback;
pub mod fortune_snapshot;
pub mod incidents;
pub mod integration_platform;
pub mod ip_governance;
pub mod marketplace_settlement;
pub mod me;
pub mod membership_operations;
pub mod membership_wallet;
pub mod messaging;
pub mod operation_policy;
pub mod personal_cloud;
pub mod production_collaboration;
pub mod promotion;
pub mod space_access;
pub mod space_booking;
pub mod space_decoration;
pub mod studio_ai;
pub mod studio_chunked_upload;
pub mod studio_ecosystem_byok;
pub mod studio_live;
pub mod studio_project_graph;
pub mod studio_project_library;
pub mod studio_project_persistence;
pub mod studio_realtime_ticket;
pub mod studio_team_trash;
pub mod submission_review;
pub mod supporter_payment;
pub mod team_billing;
pub mod traffic_analytics;

use std::fmt;
use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use deadpool_postgres::Pool;
use tokio::runtime::{Builder as RuntimeBuilder, Runtime};
use tokio_postgres::types::ToSql;
use tokio_postgres::{Config as PgConfig, Row};

use crate::pg_read::{
    build_connection_config, build_deadpool, is_cached_plan_error, should_cache_tx_statements,
    PgReadSettings,
};
use crate::pg_tls::{build_tls_client_config, parse_pg_dsn, redact_pg_error_text, ParsedPgDsn};

pub const DEFAULT_PG_RW_POOL_MAX: usize = 6;
pub const MAX_PG_RW_POOL_MAX: usize = 10;
const QUERY_TIMEOUT: Duration = Duration::from_secs(6);
const APPLICATION_NAME: &str = "toonstudio-core-api-rust-pg17-rw";
const RW_STARTUP_OPTIONS: &str = "-c statement_timeout=4500";
const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";

/// Single source of truth for domains ported to direct PostgreSQL 17 read/write queries.
pub const PG17_DIRECT_READY_DOMAINS: &[&str] = &[
    "admin",
    "admin-nestjs-quality",
    "admin-production-changes",
    "admin-workspace",
    "auth",
    "business-inquiry",
    "business-plan",
    "collaboration",
    "commerce",
    "community",
    "community-participation",
    "corporate-billing",
    "corporate-quotation",
    "creator",
    "creator-analytics",
    "creator-ecosystem",
    "creator-intelligence",
    "creator-marketplace",
    "creator-support",
    "customer-support",
    "education",
    "education-lti",
    "feedback",
    "fortune",
    "incident-alerts",
    "integration-platform",
    "ip-governance",
    "marketplace-settlement",
    "me",
    "meeting",
    "membership-operations",
    "membership-wallet",
    "messaging",
    "og",
    "operation-policy",
    "organization-sso",
    "personal-cloud",
    "production-collaboration",
    "promotion",
    "recruitment",
    "studio-ai",
    "studio-chunked-upload",
    "studio-ecosystem",
    "studio-live",
    "studio-project-graph",
    "studio-project-library",
    "studio-project-persistence",
    "studio-realtime-ticket",
    "studio-scenario-node",
    "studio-team-trash",
    "studio-virtual-space-access",
    "studio-virtual-space-booking",
    "studio-virtual-space-decoration",
    "submission-review",
    "supporter-payment",
    "team-subscription-billing",
    "traffic-analytics",
];

pub fn is_pg17_direct_ready(module: &str) -> bool {
    PG17_DIRECT_READY_DOMAINS.contains(&module)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PgRwError {
    InvalidConfig(String),
    Unavailable(String),
    BadRequest(String),
    Unauthorized(String),
    Forbidden(String),
    NotFound(String),
    Conflict {
        code: Option<String>,
        message: String,
        details: Option<serde_json::Value>,
    },
    RateLimited(String),
}

impl fmt::Display for PgRwError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidConfig(msg) => write!(f, "invalid postgres rw config: {msg}"),
            Self::Unavailable(msg) => write!(f, "postgres rw unavailable: {msg}"),
            Self::BadRequest(msg) => write!(f, "{msg}"),
            Self::Unauthorized(msg) => write!(f, "{msg}"),
            Self::Forbidden(msg) => write!(f, "{msg}"),
            Self::NotFound(msg) => write!(f, "{msg}"),
            Self::Conflict { message, .. } => write!(f, "{message}"),
            Self::RateLimited(msg) => write!(f, "{msg}"),
        }
    }
}

impl std::error::Error for PgRwError {}

impl PgRwError {
    pub(crate) fn redact_unavailable(self, dsn: &str) -> Self {
        match self {
            Self::Unavailable(msg) => Self::Unavailable(redact_pg_error_text(&msg, dsn)),
            Self::InvalidConfig(msg) => Self::InvalidConfig(redact_pg_error_text(&msg, dsn)),
            other => other,
        }
    }
}

pub struct PgRwPool {
    runtime: Runtime,
    pool: Pool,
    redaction_dsn: String,
    parsed: ParsedPgDsn,
    max_size: usize,
}

impl fmt::Debug for PgRwPool {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PgRwPool")
            .field("parsed", &self.parsed)
            .field("max_size", &self.max_size)
            .finish()
    }
}

pub(crate) fn build_rw_startup_options(parsed: &ParsedPgDsn) -> Option<String> {
    if parsed.uses_transaction_pooler {
        return parsed.extra_options.clone();
    }
    match parsed.extra_options.as_deref() {
        Some(extra) if !extra.is_empty() => Some(format!("{extra} {RW_STARTUP_OPTIONS}")),
        _ => Some(RW_STARTUP_OPTIONS.to_string()),
    }
}

pub(crate) fn build_tokio_pg_config(parsed: &ParsedPgDsn) -> PgConfig {
    build_connection_config(parsed, APPLICATION_NAME, build_rw_startup_options(parsed))
}

tokio::task_local! {
    static RW_TX_STATEMENT_CACHE_ENABLED: bool;
}

fn can_cache_rw_tx_statements() -> bool {
    RW_TX_STATEMENT_CACHE_ENABLED
        .try_with(|&enabled| enabled)
        .unwrap_or(false)
}

pub enum PgRwClient<'a> {
    Direct(&'a deadpool_postgres::Client),
    Tx(&'a deadpool_postgres::Transaction<'a>),
}

async fn query_cached(
    client: &deadpool_postgres::Client,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Vec<Row>, tokio_postgres::Error> {
    let stmt = client.prepare_cached(sql).await?;
    match client.query(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            client.statement_cache.clear();
            let stmt = client.prepare_cached(sql).await?;
            client.query(&stmt, params).await
        }
        other => other,
    }
}

async fn query_opt_cached(
    client: &deadpool_postgres::Client,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Option<Row>, tokio_postgres::Error> {
    let stmt = client.prepare_cached(sql).await?;
    match client.query_opt(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            client.statement_cache.clear();
            let stmt = client.prepare_cached(sql).await?;
            client.query_opt(&stmt, params).await
        }
        other => other,
    }
}

async fn execute_cached(
    client: &deadpool_postgres::Client,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<u64, tokio_postgres::Error> {
    let stmt = client.prepare_cached(sql).await?;
    match client.execute(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            client.statement_cache.clear();
            let stmt = client.prepare_cached(sql).await?;
            client.execute(&stmt, params).await
        }
        other => other,
    }
}

async fn query_tx_cached(
    tx: &deadpool_postgres::Transaction<'_>,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Vec<Row>, tokio_postgres::Error> {
    let stmt = match tx.prepare_cached(sql).await {
        Ok(stmt) => stmt,
        Err(err) => {
            if is_cached_plan_error(&err) {
                tx.statement_cache.clear();
            }
            return Err(err);
        }
    };
    match tx.query(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            // 트랜잭션 내부에서는 재시도하지 않고 캐시만 비워 다음 요청에서 재준비되게 한다.
            tx.statement_cache.clear();
            Err(err)
        }
        other => other,
    }
}

async fn query_opt_tx_cached(
    tx: &deadpool_postgres::Transaction<'_>,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Option<Row>, tokio_postgres::Error> {
    let stmt = match tx.prepare_cached(sql).await {
        Ok(stmt) => stmt,
        Err(err) => {
            if is_cached_plan_error(&err) {
                tx.statement_cache.clear();
            }
            return Err(err);
        }
    };
    match tx.query_opt(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            // 트랜잭션 내부에서는 재시도하지 않고 캐시만 비워 다음 요청에서 재준비되게 한다.
            tx.statement_cache.clear();
            Err(err)
        }
        other => other,
    }
}

async fn execute_tx_cached(
    tx: &deadpool_postgres::Transaction<'_>,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<u64, tokio_postgres::Error> {
    let stmt = match tx.prepare_cached(sql).await {
        Ok(stmt) => stmt,
        Err(err) => {
            if is_cached_plan_error(&err) {
                tx.statement_cache.clear();
            }
            return Err(err);
        }
    };
    match tx.execute(&stmt, params).await {
        Err(err) if is_cached_plan_error(&err) => {
            // 트랜잭션 내부에서는 재시도하지 않고 캐시만 비워 다음 요청에서 재준비되게 한다.
            tx.statement_cache.clear();
            Err(err)
        }
        other => other,
    }
}

impl PgRwClient<'_> {
    pub async fn query(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Vec<Row>, tokio_postgres::Error> {
        match self {
            Self::Direct(c) => query_cached(c, sql, params).await,
            Self::Tx(tx) if can_cache_rw_tx_statements() => query_tx_cached(tx, sql, params).await,
            Self::Tx(tx) => tx.query(sql, params).await,
        }
    }

    pub async fn query_opt(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Option<Row>, tokio_postgres::Error> {
        match self {
            Self::Direct(c) => query_opt_cached(c, sql, params).await,
            Self::Tx(tx) if can_cache_rw_tx_statements() => {
                query_opt_tx_cached(tx, sql, params).await
            }
            Self::Tx(tx) => tx.query_opt(sql, params).await,
        }
    }

    pub async fn execute(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<u64, tokio_postgres::Error> {
        match self {
            Self::Direct(c) => execute_cached(c, sql, params).await,
            Self::Tx(tx) if can_cache_rw_tx_statements() => {
                execute_tx_cached(tx, sql, params).await
            }
            Self::Tx(tx) => tx.execute(sql, params).await,
        }
    }
}

async fn start_tx(
    client: &mut deadpool_postgres::Client,
    read_only: bool,
    set_local_timeout: bool,
) -> Result<deadpool_postgres::Transaction<'_>, tokio_postgres::Error> {
    let tx = client
        .build_transaction()
        .read_only(read_only)
        .start()
        .await?;
    if set_local_timeout {
        tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL).await?;
    }
    Ok(tx)
}

impl PgRwPool {
    pub fn from_settings(settings: &PgReadSettings) -> Result<Self, PgRwError> {
        let parsed = parse_pg_dsn(&settings.dsn, settings.connection_mode)
            .map_err(PgRwError::InvalidConfig)?;
        let extra_refs: Vec<&str> = settings.extra_ca_paths.iter().map(String::as_str).collect();
        let tls_cfg =
            build_tls_client_config(parsed.tls_mode, &extra_refs, settings.cert_sha256_pin)
                .map_err(PgRwError::InvalidConfig)?;
        let pg_cfg = build_tokio_pg_config(&parsed);
        let max_size = settings.max_size.clamp(1, MAX_PG_RW_POOL_MAX);
        let pool = build_deadpool(pg_cfg, tls_cfg, max_size, &settings.dsn)
            .map_err(|e| PgRwError::InvalidConfig(e.to_string()))?;
        let runtime = RuntimeBuilder::new_multi_thread()
            .worker_threads(2)
            .thread_name("toonstudio-pg-rw")
            .enable_io()
            .enable_time()
            .build()
            .map_err(|e| {
                PgRwError::InvalidConfig(format!("failed to build tokio runtime: {e}"))
            })?;
        Ok(Self {
            runtime,
            pool,
            redaction_dsn: settings.dsn.clone(),
            parsed,
            max_size,
        })
    }

    pub fn parsed_dsn(&self) -> &ParsedPgDsn {
        &self.parsed
    }

    pub fn max_size(&self) -> usize {
        self.max_size
    }

    pub fn with_client<F, Fut, T>(&self, op: F) -> Result<T, PgRwError>
    where
        F: FnOnce(deadpool_postgres::Client) -> Fut,
        Fut: Future<Output = Result<T, PgRwError>>,
    {
        let pool = &self.pool;
        let dsn = &self.redaction_dsn;
        let cache_tx_statements = should_cache_tx_statements(self.parsed.uses_transaction_pooler);
        let res = self.runtime.block_on(async move {
            RW_TX_STATEMENT_CACHE_ENABLED
                .scope(
                    cache_tx_statements,
                    tokio::time::timeout(QUERY_TIMEOUT, async move {
                        let wait = crate::http_metrics::stage("pg_rw_wait");
                        let client = pool.get().await.map_err(|e| {
                            PgRwError::Unavailable(redact_pg_error_text(&e.to_string(), dsn))
                        })?;
                        drop(wait);
                        let _operation = crate::http_metrics::stage("pg_rw_op");
                        op(client).await.map_err(|e| e.redact_unavailable(dsn))
                    }),
                )
                .await
        });
        match res {
            Ok(inner) => inner,
            Err(_) => Err(PgRwError::Unavailable(
                "postgres rw query timed out".into(),
            )),
        }
    }

    pub fn with_rw_tx<F, T>(&self, op: F) -> Result<T, PgRwError>
    where
        F: for<'tx> FnOnce(
            &'tx deadpool_postgres::Transaction<'tx>,
        ) -> Pin<Box<dyn Future<Output = Result<T, PgRwError>> + 'tx>>,
    {
        let uses_tx_pooler = self.parsed.uses_transaction_pooler;
        self.with_client(|mut client| async move {
            let tx = start_tx(&mut client, false, uses_tx_pooler)
                .await
                .map_err(|e| PgRwError::Unavailable(e.to_string()))?;
            let out = op(&tx).await?;
            tx.commit()
                .await
                .map_err(|e| PgRwError::Unavailable(e.to_string()))?;
            Ok(out)
        })
    }

    pub fn with_query_client<F, T>(&self, op: F) -> Result<T, PgRwError>
    where
        F: for<'a> FnOnce(PgRwClient<'a>) -> Pin<Box<dyn Future<Output = Result<T, PgRwError>> + 'a>>,
    {
        if self.parsed.uses_transaction_pooler {
            self.with_client(|mut client| async move {
                let tx = start_tx(&mut client, true, true)
                    .await
                    .map_err(|e| PgRwError::Unavailable(e.to_string()))?;
                let out = op(PgRwClient::Tx(&tx)).await?;
                tx.commit()
                    .await
                    .map_err(|e| PgRwError::Unavailable(e.to_string()))?;
                Ok(out)
            })
        } else {
            self.with_client(|client| async move { op(PgRwClient::Direct(&client)).await })
        }
    }

    pub fn ping(&self) -> Result<(), PgRwError> {
        if self.parsed.uses_transaction_pooler {
            self.with_query_client(|client| {
                Box::pin(async move {
                    client
                        .query_opt("SELECT 1", &[])
                        .await
                        .map(|_| ())
                        .map_err(|e| PgRwError::Unavailable(e.to_string()))
                })
            })
        } else {
            self.with_client(|client| async move {
                client
                    .simple_query("SELECT 1")
                    .await
                    .map(|_| ())
                    .map_err(|e| PgRwError::Unavailable(e.to_string()))
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_tls::PgConnectionMode;
    use std::net::TcpListener;

    #[test]
    fn configures_rw_startup_options_without_read_only_and_redacts_errors() {
        let direct = parse_pg_dsn(
            "postgres://u:pw@toonstudio-db.db.onpod.local:5432/app?sslmode=no-verify",
            PgConnectionMode::Auto,
        )
        .unwrap();
        let direct_opts = build_rw_startup_options(&direct).unwrap();
        assert_eq!(direct_opts, "-c statement_timeout=4500");
        assert!(!direct_opts.contains("read_only"));

        let pooler = parse_pg_dsn(
            "postgres://u:pw@ep-pooler.ap-southeast-1.aws.neon.tech/neondb",
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(build_rw_startup_options(&pooler), None);
        assert!(pooler.uses_transaction_pooler);

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let dsn = format!(
            "{}://rwuser:rwS3cr%40tPass@127.0.0.1:{closed_port}/toonstudio?sslmode=disable",
            "postgres"
        );
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: dsn.clone(),
            max_size: 20,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        assert_eq!(pool.max_size(), MAX_PG_RW_POOL_MAX);
        assert_eq!(DEFAULT_PG_RW_POOL_MAX, 6);
        let dbg = format!("{pool:?}");
        assert!(!dbg.contains("rwS3cr@tPass"));
        assert!(!dbg.contains("rwS3cr%40tPass"));
        let err = pool.ping().unwrap_err().to_string();
        assert!(!err.contains("rwS3cr@tPass"));
        assert!(!err.contains("rwS3cr%40tPass"));

        let tx_pool = PgRwPool::from_settings(&PgReadSettings {
            dsn,
            max_size: 2,
            connection_mode: PgConnectionMode::Transaction,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        let tx_err = tx_pool.ping().unwrap_err().to_string();
        assert!(!tx_err.contains("rwS3cr@tPass"));
        assert!(!tx_err.contains("rwS3cr%40tPass"));
    }

    #[test]
    fn gates_rw_tx_statement_cache_by_pooler_mode_and_sqlstate() {
        use crate::pg_read::is_cached_plan_sqlstate;

        assert!(is_cached_plan_sqlstate("0A000"));
        for other in ["26000", "42P05", "25P02", "42P01", "08006"] {
            assert!(!is_cached_plan_sqlstate(other), "unexpected match for {other}");
        }
        assert!(should_cache_tx_statements(false));
        assert!(!should_cache_tx_statements(true));
        assert!(!can_cache_rw_tx_statements());

        let rt = RuntimeBuilder::new_multi_thread()
            .worker_threads(1)
            .enable_io()
            .enable_time()
            .build()
            .unwrap();
        rt.block_on(async {
            assert!(!can_cache_rw_tx_statements());
            let direct = RW_TX_STATEMENT_CACHE_ENABLED
                .scope(should_cache_tx_statements(false), async {
                    can_cache_rw_tx_statements()
                })
                .await;
            let pooled = RW_TX_STATEMENT_CACHE_ENABLED
                .scope(should_cache_tx_statements(true), async {
                    can_cache_rw_tx_statements()
                })
                .await;
            assert!(direct);
            assert!(!pooled);
            assert!(!can_cache_rw_tx_statements());
        });
    }
}
