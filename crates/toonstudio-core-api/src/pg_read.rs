//! PostgreSQL 읽기 전용 연결 풀 (2-워커 Tokio 런타임 + deadpool-postgres + 6s/4.5s 제한).

use std::fmt;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use deadpool_postgres::{Manager, ManagerConfig, Pool, RecyclingMethod};
use tokio::runtime::{Builder as RuntimeBuilder, Runtime};
use tokio_postgres::config::SslMode;
use tokio_postgres::types::ToSql;
use tokio_postgres::{Config as PgConfig, NoTls, Row};
use tokio_postgres_rustls::MakeRustlsConnect;

use crate::pg_tls::{
    build_tls_client_config, parse_pg_dsn, redact_pg_error_text, ParsedPgDsn, PgConnectionMode,
    PgTlsMode,
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const WAIT_TIMEOUT: Duration = Duration::from_secs(3);
const RECYCLE_TIMEOUT: Duration = Duration::from_secs(5);
const QUERY_TIMEOUT: Duration = Duration::from_secs(6);
const APPLICATION_NAME: &str = "toonstudio-core-api-rust-read";
const READ_ONLY_STARTUP_OPTIONS: &str =
    "-c default_transaction_read_only=on -c statement_timeout=4500";
const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";
#[derive(Clone, PartialEq, Eq)]
pub struct PgReadSettings {
    pub dsn: String,
    pub max_size: usize,
    pub connection_mode: PgConnectionMode,
    pub extra_ca_paths: Vec<String>,
    pub cert_sha256_pin: Option<[u8; 32]>,
}

impl fmt::Debug for PgReadSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PgReadSettings")
            .field("dsn", &redact_pg_error_text(&self.dsn, &self.dsn))
            .field("max_size", &self.max_size)
            .field("connection_mode", &self.connection_mode)
            .field("extra_ca_paths", &self.extra_ca_paths)
            .field("has_cert_sha256_pin", &self.cert_sha256_pin.is_some())
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PgReadError {
    InvalidConfig(String),
    Unavailable(String),
}

impl fmt::Display for PgReadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidConfig(msg) => write!(f, "invalid postgres read config: {msg}"),
            Self::Unavailable(msg) => write!(f, "postgres unavailable: {msg}"),
        }
    }
}

pub struct PgReadPool {
    runtime: Arc<Runtime>,
    pool: Pool,
    redaction_dsn: String,
    parsed: ParsedPgDsn,
    max_size: usize,
}
impl fmt::Debug for PgReadPool {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PgReadPool")
            .field("parsed", &self.parsed)
            .field("max_size", &self.max_size)
            .finish()
    }
}

pub fn parse_pool_max(raw: Option<&str>) -> Result<usize, String> {
    let trimmed = raw.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return Ok(2);
    }
    let parsed: usize = trimmed
        .parse()
        .map_err(|_| format!("invalid RUST_PG_READ_POOL_MAX value: {trimmed}"))?;
    Ok(parsed.clamp(1, 10))
}

pub(crate) fn build_startup_options(parsed: &ParsedPgDsn) -> Option<String> {
    if parsed.uses_transaction_pooler {
        return parsed.extra_options.clone();
    }
    match parsed.extra_options.as_deref() {
        Some(extra) if !extra.is_empty() => Some(format!("{extra} {READ_ONLY_STARTUP_OPTIONS}")),
        _ => Some(READ_ONLY_STARTUP_OPTIONS.to_string()),
    }
}
pub(crate) fn build_tokio_pg_config(parsed: &ParsedPgDsn) -> PgConfig {
    build_connection_config(parsed, APPLICATION_NAME, build_startup_options(parsed))
}
pub(crate) fn build_connection_config(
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
pub(crate) fn build_shared_pg_runtime() -> Result<Arc<Runtime>, String> {
    RuntimeBuilder::new_multi_thread()
        .worker_threads(2)
        .thread_name("toonstudio-pg")
        .enable_io()
        .enable_time()
        .build()
        .map(Arc::new)
        .map_err(|e| format!("failed to build shared pg tokio runtime: {e}"))
}

impl PgReadPool {
    pub fn from_settings(settings: &PgReadSettings) -> Result<Self, PgReadError> {
        let runtime = build_shared_pg_runtime().map_err(PgReadError::InvalidConfig)?;
        Self::from_settings_with_runtime(settings, runtime)
    }

    pub(crate) fn from_settings_with_runtime(
        settings: &PgReadSettings,
        runtime: Arc<Runtime>,
    ) -> Result<Self, PgReadError> {
        let parsed = parse_pg_dsn(&settings.dsn, settings.connection_mode)
            .map_err(PgReadError::InvalidConfig)?;
        let extra_refs: Vec<&str> = settings.extra_ca_paths.iter().map(String::as_str).collect();
        let tls_cfg =
            build_tls_client_config(parsed.tls_mode, &extra_refs, settings.cert_sha256_pin)
                .map_err(PgReadError::InvalidConfig)?;
        let pg_cfg = build_tokio_pg_config(&parsed);
        let max_size = settings.max_size.clamp(1, 10);
        let pool = build_deadpool(pg_cfg, tls_cfg, max_size, &settings.dsn)?;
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
}
pub(crate) fn build_deadpool(
    pg_cfg: PgConfig,
    tls_cfg: Option<rustls::ClientConfig>,
    max_size: usize,
    redaction_dsn: &str,
) -> Result<Pool, PgReadError> {
    let mgr_cfg = ManagerConfig {
        recycling_method: RecyclingMethod::Fast,
    };
    let manager = match tls_cfg {
        None => Manager::from_config(pg_cfg, NoTls, mgr_cfg),
        Some(cfg) => Manager::from_config(pg_cfg, MakeRustlsConnect::new(cfg), mgr_cfg),
    };
    Pool::builder(manager)
        .max_size(max_size)
        .wait_timeout(Some(WAIT_TIMEOUT))
        .create_timeout(Some(CONNECT_TIMEOUT))
        .recycle_timeout(Some(RECYCLE_TIMEOUT))
        .runtime(deadpool_postgres::Runtime::Tokio1)
        .build()
        .map_err(|e| {
            PgReadError::InvalidConfig(redact_pg_error_text(
                &format!("failed to build postgres pool: {e}"),
                redaction_dsn,
            ))
        })
}
pub enum PgRoClient<'a> {
    Direct(&'a deadpool_postgres::Client),
    Tx(&'a deadpool_postgres::Transaction<'a>),
}

pub(crate) fn is_cached_plan_sqlstate(code: &str) -> bool {
    code == "0A000"
}

pub(crate) fn is_cached_plan_error(err: &tokio_postgres::Error) -> bool {
    err.as_db_error()
        .is_some_and(|db_err| is_cached_plan_sqlstate(db_err.code().code()))
}

pub(crate) fn should_cache_tx_statements(uses_transaction_pooler: bool) -> bool {
    !uses_transaction_pooler
}

tokio::task_local! {
    static RO_TX_STATEMENT_CACHE_ENABLED: bool;
}

fn can_cache_ro_tx_statements() -> bool {
    RO_TX_STATEMENT_CACHE_ENABLED
        .try_with(|&enabled| enabled)
        .unwrap_or(false)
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

impl PgRoClient<'_> {
    pub async fn query(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Vec<Row>, tokio_postgres::Error> {
        match self {
            Self::Direct(c) => query_cached(c, sql, params).await,
            Self::Tx(tx) if can_cache_ro_tx_statements() => query_tx_cached(tx, sql, params).await,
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
            Self::Tx(tx) if can_cache_ro_tx_statements() => {
                query_opt_tx_cached(tx, sql, params).await
            }
            Self::Tx(tx) => tx.query_opt(sql, params).await,
        }
    }
}

async fn start_ro_tx(
    client: &mut deadpool_postgres::Client,
) -> Result<deadpool_postgres::Transaction<'_>, tokio_postgres::Error> {
    let tx = client.build_transaction().read_only(true).start().await?;
    tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL).await?;
    Ok(tx)
}

impl PgReadPool {
    pub fn with_client<F, Fut, T>(&self, op: F) -> Result<T, PgReadError>
    where
        F: FnOnce(deadpool_postgres::Client) -> Fut,
        Fut: Future<Output = Result<T, tokio_postgres::Error>>,
    {
        let pool = &self.pool;
        let dsn = &self.redaction_dsn;
        let cache_tx_statements = should_cache_tx_statements(self.parsed.uses_transaction_pooler);
        let res = self.runtime.block_on(async move {
            RO_TX_STATEMENT_CACHE_ENABLED
                .scope(
                    cache_tx_statements,
                    tokio::time::timeout(QUERY_TIMEOUT, async move {
                        let wait = crate::http_metrics::stage("pg_read_wait");
                        let client = pool.get().await.map_err(|e| {
                            PgReadError::Unavailable(redact_pg_error_text(&e.to_string(), dsn))
                        })?;
                        drop(wait);
                        let _operation = crate::http_metrics::stage("pg_read_op");
                        op(client).await.map_err(|e| {
                            PgReadError::Unavailable(redact_pg_error_text(&e.to_string(), dsn))
                        })
                    }),
                )
                .await
        });
        match res {
            Ok(inner) => inner,
            Err(_) => Err(PgReadError::Unavailable(
                "postgres read query timed out".into(),
            )),
        }
    }

    pub fn with_read_transaction<F, T>(&self, op: F) -> Result<T, PgReadError>
    where
        F: for<'tx> FnOnce(
            &'tx deadpool_postgres::Transaction<'tx>,
        )
            -> Pin<Box<dyn Future<Output = Result<T, tokio_postgres::Error>> + 'tx>>,
    {
        self.with_client(|mut client| async move {
            let tx = start_ro_tx(&mut client).await?;
            let out = op(&tx).await?;
            tx.commit().await?;
            Ok(out)
        })
    }

    pub fn with_ro_client<F, T>(&self, op: F) -> Result<T, PgReadError>
    where
        F: for<'a> FnOnce(
            PgRoClient<'a>,
        )
            -> Pin<Box<dyn Future<Output = Result<T, tokio_postgres::Error>> + 'a>>,
    {
        if self.parsed.uses_transaction_pooler {
            self.with_read_transaction(|tx| op(PgRoClient::Tx(tx)))
        } else {
            self.with_client(|client| async move { op(PgRoClient::Direct(&client)).await })
        }
    }

    pub fn ping(&self) -> Result<(), PgReadError> {
        if self.parsed.uses_transaction_pooler {
            self.with_read_transaction(|tx| {
                Box::pin(async move { tx.batch_execute("SELECT 1").await })
            })
        } else {
            self.with_client(|client| async move {
                client.simple_query("SELECT 1").await?;
                Ok(())
            })
        }
    }

    pub fn query(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Vec<Row>, PgReadError> {
        let uses_tx_pooler = self.parsed.uses_transaction_pooler;
        self.with_client(|mut client| async move {
            if uses_tx_pooler {
                let tx = start_ro_tx(&mut client).await?;
                let rows = tx.query(sql, params).await?;
                tx.commit().await?;
                Ok(rows)
            } else {
                query_cached(&client, sql, params).await
            }
        })
    }

    pub fn query_opt(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Option<Row>, PgReadError> {
        let uses_tx_pooler = self.parsed.uses_transaction_pooler;
        self.with_client(|mut client| async move {
            if uses_tx_pooler {
                let tx = start_ro_tx(&mut client).await?;
                let row = tx.query_opt(sql, params).await?;
                tx.commit().await?;
                Ok(row)
            } else {
                query_opt_cached(&client, sql, params).await
            }
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn clamps_pool_max_and_configures_read_only_startup_options() {
        assert_eq!(parse_pool_max(None).unwrap(), 2);
        assert_eq!(parse_pool_max(Some("0")).unwrap(), 1);
        assert_eq!(parse_pool_max(Some("25")).unwrap(), 10);
        assert_eq!(parse_pool_max(Some("4")).unwrap(), 4);
        assert!(parse_pool_max(Some("invalid")).is_err());

        assert!(QUERY_TIMEOUT > Duration::from_millis(4500));
        assert_eq!(QUERY_TIMEOUT, Duration::from_secs(6));
        assert_eq!(
            STATEMENT_TIMEOUT_LOCAL_SQL,
            "SET LOCAL statement_timeout = 4500"
        );

        let direct = parse_pg_dsn(
            concat!(
                "postgres://u",
                ":pw",
                "@toonstudio-db.db.onpod.local:5432/app?sslmode=no-verify",
            ),
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(
            build_startup_options(&direct).as_deref(),
            Some("-c default_transaction_read_only=on -c statement_timeout=4500")
        );

        let neon_pooler = parse_pg_dsn(
            concat!(
                "postgres://u",
                ":pw",
                "@ep-pooler.ap-southeast-1.aws.neon.tech/neondb",
            ),
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(build_startup_options(&neon_pooler), None);
        assert!(neon_pooler.uses_transaction_pooler);

        let explicit_tx = parse_pg_dsn(
            concat!("postgres://u", ":pw", "@127.0.0.1:5432/app"),
            PgConnectionMode::Transaction,
        )
        .unwrap();
        assert_eq!(build_startup_options(&explicit_tx), None);
        assert!(explicit_tx.uses_transaction_pooler);
    }

    #[test]
    fn redacts_errors_when_closed_port_unreachable() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);

        let dsn = format!(
            concat!(
                "postgres://appuser",
                ":s3cr%40tPass",
                "@127.0.0.1:{}/toonstudio?sslmode=disable",
            ),
            closed_port,
        );
        let pool = PgReadPool::from_settings(&PgReadSettings {
            dsn: dsn.clone(),
            max_size: 99,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        assert_eq!(pool.max_size(), 10);
        let dbg = format!("{pool:?}");
        assert!(!dbg.contains("s3cr@tPass"));
        assert!(!dbg.contains("s3cr%40tPass"));
        let err = pool.ping().unwrap_err().to_string();
        assert!(!err.contains("s3cr@tPass"));
        assert!(!err.contains("s3cr%40tPass"));

        let tx_pool = PgReadPool::from_settings(&PgReadSettings {
            dsn,
            max_size: 2,
            connection_mode: PgConnectionMode::Transaction,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        assert!(tx_pool.parsed_dsn().uses_transaction_pooler);
        let tx_err = tx_pool.ping().unwrap_err().to_string();
        assert!(!tx_err.contains("s3cr@tPass"));
        assert!(!tx_err.contains("s3cr%40tPass"));
    }

    #[test]
    fn gates_ro_tx_statement_cache_and_cached_plan_sqlstate() {
        assert!(is_cached_plan_sqlstate("0A000"));
        for other in ["26000", "42P05", "25P02", "42P01", "08006"] {
            assert!(!is_cached_plan_sqlstate(other), "unexpected match for {other}");
        }
        assert!(should_cache_tx_statements(false));
        assert!(!should_cache_tx_statements(true));
        assert!(!can_cache_ro_tx_statements());

        let rt = RuntimeBuilder::new_multi_thread()
            .worker_threads(1)
            .enable_io()
            .enable_time()
            .build()
            .unwrap();
        rt.block_on(async {
            assert!(!can_cache_ro_tx_statements());
            let direct = RO_TX_STATEMENT_CACHE_ENABLED
                .scope(should_cache_tx_statements(false), async {
                    can_cache_ro_tx_statements()
                })
                .await;
            let pooled = RO_TX_STATEMENT_CACHE_ENABLED
                .scope(should_cache_tx_statements(true), async {
                    can_cache_ro_tx_statements()
                })
                .await;
            assert!(direct);
            assert!(!pooled);
            assert!(!can_cache_ro_tx_statements());
        });
    }
}
