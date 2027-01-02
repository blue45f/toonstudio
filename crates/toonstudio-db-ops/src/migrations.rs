//! 서울 onpod 단일 소유자 DB 원장 점검·추가형 마이그레이션 적용 (`scripts/onpod-additive-migrations.mjs` 패리티).

use std::collections::{HashMap, HashSet};
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio_postgres::Client;

use toonstudio_crypto_tls::crypto::{hex_encode, random_bytes, sha256_hex};

use super::additive_guard::{verify_additive_migration_sql, wrap_migration_transaction};
use super::{
    build_cli_runtime, connect_single_pg, is_lowercase_hex_len, is_valid_migration_id,
    load_tls_env_config, log_redacted_stderr, log_redacted_stderr_with_secret, parse_safe_count,
    pg_error_code, validate_target_dsn, DsnValidationError, EXPECTED_INTERNAL_DB_HOST,
    LEDGER_BOOTSTRAP_ID, MARKER_ID,
};

const INSPECT_CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
const INSPECT_QUERY_TIMEOUT: Duration = Duration::from_secs(15);
const APPLY_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const APPLY_QUERY_TIMEOUT: Duration = Duration::from_secs(95);
const MAX_MIGRATIONS: usize = 512;
enum DbOpError {
    Pg(tokio_postgres::Error),
    Timeout,
    LedgerUpdateFailed,
}

impl DbOpError {
    fn pg_code(&self) -> Option<String> {
        match self {
            Self::Pg(err) => pg_error_code(err),
            Self::Timeout => Some("TIMEOUT".to_string()),
            Self::LedgerUpdateFailed => Some("LEDGER_UPDATE_FAILED".to_string()),
        }
    }

    fn log_label(&self) -> String {
        match self {
            Self::Pg(err) => pg_error_code(err).unwrap_or_else(|| "PG_ERROR".to_string()),
            Self::Timeout => "TIMEOUT".to_string(),
            Self::LedgerUpdateFailed => "LEDGER_UPDATE_FAILED".to_string(),
        }
    }
}

impl From<tokio_postgres::Error> for DbOpError {
    fn from(err: tokio_postgres::Error) -> Self {
        Self::Pg(err)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectInput {
    pub expected_host: String,
    pub marker_id: String,
    pub ledger_bootstrap_id: String,
    pub expected_migrations: Vec<ExpectedMigration>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedMigration {
    pub id: String,
    pub checksum: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyInput {
    pub expected_host: String,
    pub release_sha: String,
    pub pending_migrations: Vec<PendingMigration>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingMigration {
    pub id: String,
    pub checksum: String,
    pub contents: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InspectReport {
    pub schema_version: u8,
    pub operation: &'static str,
    pub status: &'static str,
    pub reason: Option<String>,
    pub applied_count: usize,
    pub durable_lock_count: Option<u64>,
    pub pending_ids: Vec<String>,
    pub checksum_drift_ids: Vec<String>,
    pub incomplete_ids: Vec<String>,
    pub unknown_row_count: Option<u64>,
}

impl InspectReport {
    pub fn error(reason: impl Into<String>) -> Self {
        Self {
            schema_version: 1,
            operation: "inspect",
            status: "error",
            reason: Some(reason.into()),
            applied_count: 0,
            durable_lock_count: None,
            pending_ids: Vec::new(),
            checksum_drift_ids: Vec::new(),
            incomplete_ids: Vec::new(),
            unknown_row_count: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApplyReport {
    pub schema_version: u8,
    pub operation: &'static str,
    pub status: &'static str,
    pub reason: Option<String>,
    pub applied_ids: Vec<String>,
    pub skipped_ids: Vec<String>,
    pub failed_id: Option<String>,
    pub pg_code: Option<String>,
    pub lock_released: bool,
}

impl ApplyReport {
    pub fn error(reason: impl Into<String>) -> Self {
        Self {
            schema_version: 1,
            operation: "apply",
            status: "error",
            reason: Some(reason.into()),
            applied_ids: Vec::new(),
            skipped_ids: Vec::new(),
            failed_id: None,
            pg_code: None,
            lock_released: false,
        }
    }
}

pub fn parse_inspect_input(raw: &str) -> Result<InspectInput, &'static str> {
    let input: InspectInput = serde_json::from_str(raw).map_err(|_| "STDIN_PAYLOAD_INVALID")?;
    if input.expected_host != EXPECTED_INTERNAL_DB_HOST
        || input.marker_id != MARKER_ID
        || input.ledger_bootstrap_id != LEDGER_BOOTSTRAP_ID
    {
        return Err("PAYLOAD_CONFIG_INVALID");
    }
    if input.expected_migrations.is_empty() || input.expected_migrations.len() > MAX_MIGRATIONS {
        return Err("PAYLOAD_CONFIG_INVALID");
    }
    for entry in &input.expected_migrations {
        if !is_valid_migration_id(&entry.id) || !is_lowercase_hex_len(&entry.checksum, 64) {
            return Err("PAYLOAD_CONFIG_INVALID");
        }
    }
    let sequence: Vec<_> = input
        .expected_migrations
        .iter()
        .map(|entry| (entry.id.as_str(), entry.checksum.as_str()))
        .collect();
    if !super::migration_sequence::valid_expected_migration_sequence(&sequence) {
        return Err("PAYLOAD_CONFIG_INVALID");
    }
    Ok(input)
}

pub fn parse_apply_input(raw: &str) -> Result<ApplyInput, &'static str> {
    let input: ApplyInput = serde_json::from_str(raw).map_err(|_| "STDIN_PAYLOAD_INVALID")?;
    if input.expected_host != EXPECTED_INTERNAL_DB_HOST
        || !is_lowercase_hex_len(&input.release_sha, 40)
        || input.pending_migrations.len() > MAX_MIGRATIONS
    {
        return Err("PAYLOAD_CONFIG_INVALID");
    }
    let mut seen = HashSet::new();
    for entry in &input.pending_migrations {
        if !is_valid_migration_id(&entry.id)
            || !is_lowercase_hex_len(&entry.checksum, 64)
            || !seen.insert(entry.id.as_str())
        {
            return Err("PAYLOAD_CONFIG_INVALID");
        }
        let actual_checksum = sha256_hex(entry.contents.as_bytes());
        if actual_checksum != entry.checksum {
            return Err("MIGRATION_CHECKSUM_MISMATCH");
        }
        if verify_additive_migration_sql(&entry.id, &entry.contents).is_err() {
            return Err("NON_ADDITIVE_MIGRATION_REJECTED");
        }
    }
    Ok(input)
}

pub fn expected_marker_checksum(expected_migrations: &[ExpectedMigration]) -> String {
    let mut body = String::new();
    for entry in expected_migrations {
        if let Ok(seq) = entry.id[..4].parse::<usize>() {
            if seq <= 19 {
                body.push_str(&entry.id);
                body.push(':');
                body.push_str(&entry.checksum);
                body.push('\n');
            }
        }
    }
    sha256_hex(body.as_bytes())
}

pub fn run_inspect_cli(raw_payload: &str) -> InspectReport {
    let input = match parse_inspect_input(raw_payload) {
        Ok(cfg) => cfg,
        Err(reason) => return InspectReport::error(reason),
    };
    let raw_dsn = std::env::var("DATABASE_URL").unwrap_or_default();
    let parsed = match validate_target_dsn(Some(&raw_dsn), EXPECTED_INTERNAL_DB_HOST) {
        Ok(dsn) => dsn,
        Err(DsnValidationError::Unavailable) => {
            return InspectReport::error("DATABASE_URL_UNAVAILABLE")
        }
        Err(DsnValidationError::HostMismatch) => {
            return InspectReport::error("DATABASE_HOST_MISMATCH")
        }
    };
    let tls_env = match load_tls_env_config() {
        Ok(cfg) => cfg,
        Err(err) => {
            log_redacted_stderr("inspect", &err, &raw_dsn);
            return InspectReport::error("INSPECT_FAILED:TLS_CONFIG");
        }
    };
    let runtime = match build_cli_runtime() {
        Ok(rt) => rt,
        Err(err) => {
            log_redacted_stderr("inspect", &err, &raw_dsn);
            return InspectReport::error("INSPECT_FAILED:RUNTIME");
        }
    };
    runtime.block_on(execute_inspect(&input, &parsed, &tls_env, &raw_dsn))
}

async fn execute_inspect(
    input: &InspectInput,
    parsed: &toonstudio_crypto_tls::pg_tls::ParsedPgDsn,
    tls_env: &super::TlsEnvConfig,
    raw_dsn: &str,
) -> InspectReport {
    let mut report = InspectReport::error("INSPECT_FAILED:ERROR");
    report.reason = None;
    let connected = match connect_single_pg(
        parsed,
        "toonstudio-onpod-additive-inspect",
        INSPECT_CONNECT_TIMEOUT,
        tls_env,
        false,
    )
    .await
    {
        Ok(conn) => conn,
        Err(err) => {
            log_redacted_stderr("inspect", &err, raw_dsn);
            report.reason = Some("INSPECT_FAILED:ERROR".to_string());
            return report;
        }
    };
    let mut in_tx = false;
    let result = inspect_queries(&connected.client, input, &mut report, &mut in_tx).await;
    if let Err(err) = result {
        let code = err.pg_code();
        log_redacted_stderr("inspect", &err.log_label(), raw_dsn);
        report.status = "error";
        report.reason = Some(format!("INSPECT_FAILED:{}", code.as_deref().unwrap_or("ERROR")));
    }
    if in_tx {
        let _ = tokio::time::timeout(Duration::from_secs(3), connected.client.batch_execute("ROLLBACK")).await;
    }
    drop(connected.client);
    let _ = tokio::time::timeout(Duration::from_secs(2), connected.conn_handle).await;
    if report.status == "ok" && connected.conn_fault.load(Ordering::Acquire) {
        report.status = "error";
        report.reason = Some("INSPECT_FAILED:ERROR".to_string());
    }
    report
}

async fn inspect_queries(
    client: &Client,
    input: &InspectInput,
    report: &mut InspectReport,
    in_tx: &mut bool,
) -> Result<(), DbOpError> {
    exec_simple_timeout(client, "BEGIN READ ONLY", INSPECT_QUERY_TIMEOUT).await?;
    *in_tx = true;
    exec_simple_timeout(client, "SET LOCAL statement_timeout = '10s'", INSPECT_QUERY_TIMEOUT).await?;
    exec_simple_timeout(client, "SET LOCAL lock_timeout = '3s'", INSPECT_QUERY_TIMEOUT).await?;

    let presence = query_one_timeout(
        client,
        "SELECT to_regclass('toonspectrum_ops.deployment_migration') IS NOT NULL AS ledger_exists, to_regclass('toonspectrum_ops.deployment_migration_lock') IS NOT NULL AS lock_exists",
        &[],
        INSPECT_QUERY_TIMEOUT,
    )
    .await?;
    let ledger_exists: bool = presence.try_get("ledger_exists")?;
    let lock_exists: bool = presence.try_get("lock_exists")?;
    if !ledger_exists || !lock_exists {
        report.reason = Some("MIGRATION_LEDGER_MISSING".to_string());
        return Ok(());
    }

    let lock_row = query_one_timeout(
        client,
        "SELECT count(*)::text AS cnt FROM toonspectrum_ops.deployment_migration_lock",
        &[],
        INSPECT_QUERY_TIMEOUT,
    )
    .await?;
    let lock_cnt_str: Option<String> = lock_row.try_get("cnt")?;
    let lock_count = parse_safe_count(lock_cnt_str.as_deref());
    report.durable_lock_count = lock_count;
    if lock_count != Some(0) {
        report.reason = Some("MIGRATION_LOCK_ACTIVE".to_string());
        return Ok(());
    }

    let mut known_ids: Vec<String> = input.expected_migrations.iter().map(|m| m.id.clone()).collect();
    known_ids.push(input.marker_id.clone());
    let unknown_row = query_one_timeout(
        client,
        "SELECT count(*)::text AS cnt FROM toonspectrum_ops.deployment_migration WHERE NOT (id = ANY($1::text[]))",
        &[&known_ids],
        INSPECT_QUERY_TIMEOUT,
    )
    .await?;
    let unknown_str: Option<String> = unknown_row.try_get("cnt")?;
    let Some(unknown_count) = parse_safe_count(unknown_str.as_deref()) else {
        report.unknown_row_count = None;
        report.reason = Some("UNKNOWN_LEDGER_ROWS".to_string());
        return Ok(());
    };
    report.unknown_row_count = Some(unknown_count);
    if unknown_count > 0 {
        report.reason = Some("UNKNOWN_LEDGER_ROWS".to_string());
        return Ok(());
    }

    let rows = query_timeout(
        client,
        r#"SELECT "id", "checksum", "state", "provenance", "releaseSha", to_char("appliedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "appliedAt" FROM toonspectrum_ops.deployment_migration ORDER BY "id""#,
        &[],
        INSPECT_QUERY_TIMEOUT,
    )
    .await?;
    struct LedgerEntry {
        checksum: String,
        state: String,
        provenance: String,
        applied_at: Option<String>,
    }
    let mut by_id: HashMap<String, LedgerEntry> = HashMap::with_capacity(rows.len());
    for row in rows {
        let id: String = row.try_get("id")?;
        by_id.insert(
            id,
            LedgerEntry {
                checksum: row.try_get("checksum")?,
                state: row.try_get("state")?,
                provenance: row.try_get("provenance")?,
                applied_at: row.try_get("appliedAt")?,
            },
        );
    }

    let expected_marker = expected_marker_checksum(&input.expected_migrations);
    match by_id.get(&input.marker_id) {
        Some(marker)
            if marker.checksum == expected_marker
                && marker.state == "applied"
                && marker.provenance == "adopted"
                && marker.applied_at.is_some() => {}
        _ => {
            report.reason = Some("ADOPTION_MARKER_INVALID".to_string());
            return Ok(());
        }
    }

    let mut saw_pending = false;
    for entry in &input.expected_migrations {
        let seq: usize = entry.id[..4].parse().unwrap_or(0);
        let expected_provenance = if seq <= 19 {
            "adopted"
        } else if entry.id == input.ledger_bootstrap_id {
            "bootstrap"
        } else {
            "executed"
        };
        let Some(row) = by_id.get(&entry.id) else {
            if seq <= 19 || entry.id == input.ledger_bootstrap_id {
                report.incomplete_ids.push(entry.id.clone());
            } else {
                saw_pending = true;
                report.pending_ids.push(entry.id.clone());
            }
            continue;
        };
        if row.checksum != entry.checksum {
            report.checksum_drift_ids.push(entry.id.clone());
            continue;
        }
        if row.state != "applied"
            || row.provenance != expected_provenance
            || row.applied_at.is_none()
        {
            report.incomplete_ids.push(entry.id.clone());
            continue;
        }
        if saw_pending && entry.id != input.ledger_bootstrap_id {
            report.reason = Some("LEDGER_ORDER_GAP".to_string());
            return Ok(());
        }
        report.applied_count += 1;
    }

    if !report.checksum_drift_ids.is_empty() {
        report.reason = Some("LEDGER_CHECKSUM_DRIFT".to_string());
        return Ok(());
    }
    if !report.incomplete_ids.is_empty() {
        report.reason = Some("LEDGER_INCOMPLETE_ROWS".to_string());
        return Ok(());
    }
    report.status = "ok";
    report.reason = None;
    Ok(())
}

pub fn run_apply_cli(raw_payload: &str) -> ApplyReport {
    let input = match parse_apply_input(raw_payload) {
        Ok(cfg) => cfg,
        Err(reason) => return ApplyReport::error(reason),
    };
    let raw_dsn = std::env::var("DATABASE_URL").unwrap_or_default();
    let parsed = match validate_target_dsn(Some(&raw_dsn), EXPECTED_INTERNAL_DB_HOST) {
        Ok(dsn) => dsn,
        Err(DsnValidationError::Unavailable) => {
            return ApplyReport::error("DATABASE_URL_UNAVAILABLE")
        }
        Err(DsnValidationError::HostMismatch) => {
            return ApplyReport::error("DATABASE_HOST_MISMATCH")
        }
    };
    let tls_env = match load_tls_env_config() {
        Ok(cfg) => cfg,
        Err(err) => {
            log_redacted_stderr("apply", &err, &raw_dsn);
            return ApplyReport::error("APPLY_FAILED:TLS_CONFIG");
        }
    };
    let runtime = match build_cli_runtime() {
        Ok(rt) => rt,
        Err(err) => {
            log_redacted_stderr("apply", &err, &raw_dsn);
            return ApplyReport::error("APPLY_FAILED:RUNTIME");
        }
    };
    runtime.block_on(execute_apply(&input, &parsed, &tls_env, &raw_dsn))
}

async fn execute_apply(
    input: &ApplyInput,
    parsed: &toonstudio_crypto_tls::pg_tls::ParsedPgDsn,
    tls_env: &super::TlsEnvConfig,
    raw_dsn: &str,
) -> ApplyReport {
    let mut report = ApplyReport::error("APPLY_FAILED:ERROR");
    report.reason = None;
    let candidate_token = match random_bytes(32) {
        Ok(bytes) => hex_encode(&bytes),
        Err(err) => {
            log_redacted_stderr("apply", &err.to_string(), raw_dsn);
            report.reason = Some("APPLY_FAILED:ENTROPY".to_string());
            return report;
        }
    };
    let connected = match connect_single_pg(
        parsed,
        "toonstudio-onpod-additive-apply",
        APPLY_CONNECT_TIMEOUT,
        tls_env,
        false,
    )
    .await
    {
        Ok(conn) => conn,
        Err(err) => {
            log_redacted_stderr("apply", &err, raw_dsn);
            report.reason = Some("APPLY_FAILED:ERROR".to_string());
            return report;
        }
    };
    let mut owner_token: Option<String> = None;
    let result = apply_migrations_with_lock(
        &connected.client,
        input,
        &candidate_token,
        &mut owner_token,
        &mut report,
        raw_dsn,
    )
    .await;
    if let Err(err) = result {
        let code = err.pg_code();
        log_redacted_stderr_with_secret("apply", &err.log_label(), raw_dsn, &candidate_token);
        report.status = "error";
        report.pg_code = code.clone();
        report.reason = Some(format!("APPLY_FAILED:{}", code.as_deref().unwrap_or("ERROR")));
    }
    if let Some(token) = owner_token.as_deref() {
        let del = tokio::time::timeout(
            APPLY_QUERY_TIMEOUT,
            connected.client.execute(
                r#"DELETE FROM toonspectrum_ops.deployment_migration_lock WHERE "singleton" = true AND "ownerToken" = $1"#,
                &[&token],
            ),
        )
        .await;
        report.lock_released = matches!(del, Ok(Ok(1)));
        if !report.lock_released && report.status == "ok" {
            report.status = "error";
            report.reason = Some("MIGRATION_LOCK_RELEASE_FAILED".to_string());
        }
    }
    drop(connected.client);
    let _ = tokio::time::timeout(Duration::from_secs(2), connected.conn_handle).await;
    if report.status == "ok" && connected.conn_fault.load(Ordering::Acquire) {
        report.status = "error";
        report.reason = Some("APPLY_FAILED:ERROR".to_string());
    }
    report
}

async fn apply_migrations_with_lock(
    client: &Client,
    input: &ApplyInput,
    candidate_token: &str,
    owner_token: &mut Option<String>,
    report: &mut ApplyReport,
    raw_dsn: &str,
) -> Result<(), DbOpError> {
    let lock_row = query_opt_timeout(
        client,
        r#"INSERT INTO toonspectrum_ops.deployment_migration_lock ("singleton", "ownerToken", "releaseSha", "acquiredAt") VALUES (true, $1, $2, statement_timestamp()) ON CONFLICT ("singleton") DO NOTHING RETURNING "ownerToken""#,
        &[&candidate_token, &input.release_sha],
        APPLY_QUERY_TIMEOUT,
    )
    .await?;
    let claimed: Option<String> = match lock_row {
        Some(row) => row.try_get("ownerToken")?,
        None => None,
    };
    if claimed.as_deref() != Some(candidate_token) {
        report.reason = Some("MIGRATION_LOCK_ACTIVE".to_string());
        return Ok(());
    }
    *owner_token = Some(candidate_token.to_string());

    for migration in &input.pending_migrations {
        let existing = query_opt_timeout(
            client,
            r#"SELECT "checksum", "state" FROM toonspectrum_ops.deployment_migration WHERE "id" = $1"#,
            &[&migration.id],
            APPLY_QUERY_TIMEOUT,
        )
        .await?;
        if let Some(row) = existing {
            let ex_checksum: String = row.try_get("checksum")?;
            let ex_state: String = row.try_get("state")?;
            if ex_state == "applied" && ex_checksum == migration.checksum {
                report.skipped_ids.push(migration.id.clone());
                continue;
            }
            report.failed_id = Some(migration.id.clone());
            report.reason = Some("LEDGER_ROW_CONFLICT".to_string());
            return Ok(());
        }

        execute_timeout(
            client,
            r#"INSERT INTO toonspectrum_ops.deployment_migration ("id", "checksum", "state", "provenance", "releaseSha", "startedAt", "appliedAt", "updatedAt") VALUES ($1, $2, 'applying', 'executed', $3, statement_timestamp(), NULL, statement_timestamp())"#,
            &[&migration.id, &migration.checksum, &input.release_sha],
            APPLY_QUERY_TIMEOUT,
        )
        .await?;

        let inner_sql = match wrap_migration_transaction(&migration.contents) {
            Ok(sql) => sql,
            Err(_) => {
                let _ = mark_failed(client, &migration.id, &migration.checksum, &input.release_sha).await;
                report.failed_id = Some(migration.id.clone());
                report.reason = Some("NON_ADDITIVE_MIGRATION_REJECTED".to_string());
                return Ok(());
            }
        };
        match run_atomic_migration_tx(client, &inner_sql, migration, &input.release_sha).await {
            Ok(()) => report.applied_ids.push(migration.id.clone()),
            Err(err) => {
                let code = err.pg_code();
                log_redacted_stderr_with_secret("apply", &err.log_label(), raw_dsn, candidate_token);
                let _ = tokio::time::timeout(Duration::from_secs(5), client.batch_execute("ROLLBACK")).await;
                let _ = mark_failed(client, &migration.id, &migration.checksum, &input.release_sha).await;
                report.failed_id = Some(migration.id.clone());
                report.pg_code = code.clone();
                report.reason = Some(format!("MIGRATION_EXEC_FAILED:{}", code.as_deref().unwrap_or("ERROR")));
                return Ok(());
            }
        }
    }
    report.status = "ok";
    report.reason = None;
    Ok(())
}

async fn run_atomic_migration_tx(client: &Client, inner_sql: &str, m: &PendingMigration, sha: &str) -> Result<(), DbOpError> {
    exec_simple_timeout(client, "BEGIN", APPLY_QUERY_TIMEOUT).await?;
    exec_simple_timeout(client, "SET LOCAL statement_timeout = '90s'", APPLY_QUERY_TIMEOUT).await?;
    exec_simple_timeout(client, "SET LOCAL lock_timeout = '10s'", APPLY_QUERY_TIMEOUT).await?;
    exec_simple_timeout(client, inner_sql, APPLY_QUERY_TIMEOUT).await?;
    let row = query_opt_timeout(
        client,
        r#"UPDATE toonspectrum_ops.deployment_migration SET "state" = 'applied', "appliedAt" = statement_timestamp(), "updatedAt" = statement_timestamp() WHERE "id" = $1 AND "checksum" = $2 AND "releaseSha" = $3 AND "state" = 'applying' RETURNING "state""#,
        &[&m.id, &m.checksum, &sha],
        APPLY_QUERY_TIMEOUT,
    )
    .await?;
    let state: Option<String> = row.map(|r| r.try_get("state")).transpose()?;
    if state.as_deref() != Some("applied") {
        let _ = tokio::time::timeout(Duration::from_secs(5), client.batch_execute("ROLLBACK")).await;
        return Err(DbOpError::LedgerUpdateFailed);
    }
    exec_simple_timeout(client, "COMMIT", APPLY_QUERY_TIMEOUT).await
}

async fn mark_failed(client: &Client, id: &str, checksum: &str, sha: &str) -> Result<u64, DbOpError> {
    execute_timeout(
        client,
        r#"UPDATE toonspectrum_ops.deployment_migration SET "state" = 'failed', "updatedAt" = statement_timestamp() WHERE "id" = $1 AND "checksum" = $2 AND "releaseSha" = $3 AND "state" = 'applying'"#,
        &[&id, &checksum, &sha],
        Duration::from_secs(10),
    )
    .await
}

type PgParams<'a> = &'a [&'a (dyn tokio_postgres::types::ToSql + Sync)];

async fn with_timeout<T>(timeout: Duration, fut: impl std::future::Future<Output = Result<T, tokio_postgres::Error>>) -> Result<T, DbOpError> {
    tokio::time::timeout(timeout, fut).await.map_err(|_| DbOpError::Timeout)?.map_err(DbOpError::Pg)
}

async fn exec_simple_timeout(client: &Client, sql: &str, timeout: Duration) -> Result<(), DbOpError> {
    with_timeout(timeout, client.batch_execute(sql)).await
}
async fn query_timeout(client: &Client, sql: &str, params: PgParams<'_>, timeout: Duration) -> Result<Vec<tokio_postgres::Row>, DbOpError> {
    with_timeout(timeout, client.query(sql, params)).await
}
async fn query_one_timeout(client: &Client, sql: &str, params: PgParams<'_>, timeout: Duration) -> Result<tokio_postgres::Row, DbOpError> {
    with_timeout(timeout, client.query_one(sql, params)).await
}
async fn query_opt_timeout(client: &Client, sql: &str, params: PgParams<'_>, timeout: Duration) -> Result<Option<tokio_postgres::Row>, DbOpError> {
    with_timeout(timeout, client.query_opt(sql, params)).await
}
async fn execute_timeout(client: &Client, sql: &str, params: PgParams<'_>, timeout: Duration) -> Result<u64, DbOpError> {
    with_timeout(timeout, client.execute(sql, params)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_sha() -> String {
        "a".repeat(40)
    }

    #[test]
    fn validates_inspect_payload_and_marker_checksum() {
        let sql = "SELECT 1;";
        let csum = sha256_hex(sql.as_bytes());
        let raw = serde_json::json!({
            "expectedHost": EXPECTED_INTERNAL_DB_HOST,
            "markerId": MARKER_ID,
            "ledgerBootstrapId": LEDGER_BOOTSTRAP_ID,
            "expectedMigrations": [{ "id": "0001_init", "checksum": csum }]
        })
        .to_string();
        let parsed = parse_inspect_input(&raw).unwrap();
        assert_eq!(parsed.expected_migrations.len(), 1);
        assert_eq!(
            expected_marker_checksum(&parsed.expected_migrations),
            sha256_hex(format!("0001_init:{csum}\n").as_bytes())
        );

        let bad_host = raw.replace(EXPECTED_INTERNAL_DB_HOST, "evil.internal");
        assert_eq!(parse_inspect_input(&bad_host).unwrap_err(), "PAYLOAD_CONFIG_INVALID");

        let bad_seq = serde_json::json!({
            "expectedHost": EXPECTED_INTERNAL_DB_HOST,
            "markerId": MARKER_ID,
            "ledgerBootstrapId": LEDGER_BOOTSTRAP_ID,
            "expectedMigrations": [{ "id": "0002_skip", "checksum": csum }]
        })
        .to_string();
        assert_eq!(parse_inspect_input(&bad_seq).unwrap_err(), "PAYLOAD_CONFIG_INVALID");
    }

    #[test]
    fn validates_apply_payload_checksum_and_additive_guard() {
        let ok_sql = r#"BEGIN; CREATE TABLE IF NOT EXISTS "t_ok" ("id" text PRIMARY KEY); COMMIT;"#;
        let ok_raw = serde_json::json!({
            "expectedHost": EXPECTED_INTERNAL_DB_HOST,
            "releaseSha": sample_sha(),
            "pendingMigrations": [{
                "id": "0024_ok",
                "checksum": sha256_hex(ok_sql.as_bytes()),
                "contents": ok_sql
            }]
        })
        .to_string();
        assert!(parse_apply_input(&ok_raw).is_ok());

        let bad_checksum = serde_json::json!({
            "expectedHost": EXPECTED_INTERNAL_DB_HOST,
            "releaseSha": sample_sha(),
            "pendingMigrations": [{
                "id": "0024_ok",
                "checksum": "0".repeat(64),
                "contents": ok_sql
            }]
        })
        .to_string();
        assert_eq!(
            parse_apply_input(&bad_checksum).unwrap_err(),
            "MIGRATION_CHECKSUM_MISMATCH"
        );

        let drop_sql = r#"BEGIN; DROP TABLE IF EXISTS "user"; COMMIT;"#;
        let bad_sql = serde_json::json!({
            "expectedHost": EXPECTED_INTERNAL_DB_HOST,
            "releaseSha": sample_sha(),
            "pendingMigrations": [{
                "id": "0024_drop",
                "checksum": sha256_hex(drop_sql.as_bytes()),
                "contents": drop_sql
            }]
        })
        .to_string();
        assert_eq!(
            parse_apply_input(&bad_sql).unwrap_err(),
            "NON_ADDITIVE_MIGRATION_REJECTED"
        );
    }
}
