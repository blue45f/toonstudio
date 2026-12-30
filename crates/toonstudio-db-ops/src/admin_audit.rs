//! 관리자 보드 운영 읽기 전용 감사 실행기 (`scripts/onpod-admin-db-audit-payload.mjs` 패리티).
//! `BEGIN READ ONLY` 트랜잭션 안에서 고정 SELECT만 실행하고, 완료/오류 시 항상 ROLLBACK 후 연결을 종료한다.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::Ordering;
use std::time::Duration;

use tokio_postgres::types::ToSql;
use tokio_postgres::{Client, Row};

use toonstudio_crypto_tls::crypto::sha256_hex;
use toonstudio_crypto_tls::pg_tls::ParsedPgDsn;

use super::admin_audit_catalog::{read_catalog, read_ownership};
use super::admin_audit_schema::{
    is_safe_audit_sql, parse_audit_input, AuditComparison, AuditInput, AuditLedgerEntry,
    AuditReport, AuditRole, AuditTls,
};
use super::{
    build_cli_runtime, configured_sslmode_label, connect_single_pg, is_lowercase_hex_len,
    load_tls_env_config, parse_safe_count, tls_enabled_for_mode, validate_audit_timestamp,
    validate_target_dsn, DsnValidationError, EXPECTED_INTERNAL_DB_HOST, LEDGER_BOOTSTRAP_ID,
    MARKER_ID,
};

const AUDIT_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const AUDIT_QUERY_TIMEOUT: Duration = Duration::from_secs(6);
const AUDIT_DEADLINE: Duration = Duration::from_secs(25);
const ROLLBACK_TIMEOUT: Duration = Duration::from_secs(3);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(2);
const RELEASE_SHA_PATH: &str = "/app/RELEASE_SHA";

pub fn run_admin_readonly_audit_cli(raw_payload: &str) -> AuditReport {
    let input = match parse_audit_input(raw_payload) {
        Ok(cfg) => cfg,
        Err(_) => return AuditReport::payload_failed(),
    };
    let mut report = AuditReport::initial(&input.expected_migrations);
    if let Ok(raw_sha) = std::fs::read_to_string(RELEASE_SHA_PATH) {
        let trimmed = raw_sha.trim();
        if is_lowercase_hex_len(trimmed, 40) {
            if let Some(rt) = report.runtime.as_mut() {
                rt.image_sha = Some(trimmed.to_string());
            }
        }
    }
    let raw_dsn = std::env::var("DATABASE_URL").unwrap_or_default();
    let parsed = match validate_target_dsn(Some(&raw_dsn), EXPECTED_INTERNAL_DB_HOST) {
        Ok(dsn) => dsn,
        Err(DsnValidationError::Unavailable) => {
            report.status = "error";
            report.reason = Some("DATABASE_URL_UNAVAILABLE");
            report.reset_unverified_migrations();
            return report;
        }
        Err(DsnValidationError::HostMismatch) => {
            report.status = "blocked";
            report.reason = Some("DATABASE_HOST_MISMATCH");
            report.reset_unverified_migrations();
            return report;
        }
    };
    if let Some(db) = report.database.as_mut() {
        db.host_matched = true;
    }
    let tls_env = match load_tls_env_config() {
        Ok(cfg) => cfg,
        Err(_) => {
            report.status = "error";
            report.reason = Some("DATABASE_QUERY_FAILED");
            report.reset_unverified_migrations();
            return report;
        }
    };
    let runtime = match build_cli_runtime() {
        Ok(rt) => rt,
        Err(_) => {
            report.status = "error";
            report.reason = Some("DATABASE_QUERY_FAILED");
            report.reset_unverified_migrations();
            return report;
        }
    };
    let role_mode = match std::env::var("DATABASE_RUNTIME_ROLE_MODE").ok().as_deref() {
        Some("single-owner") => "single-owner",
        Some("separated") => "separated",
        _ => "unknown",
    };
    runtime.block_on(execute_audit(&input, &parsed, &tls_env, role_mode, report))
}

async fn execute_audit(
    input: &AuditInput,
    parsed: &ParsedPgDsn,
    tls_env: &super::TlsEnvConfig,
    role_mode: &'static str,
    mut report: AuditReport,
) -> AuditReport {
    let deadline = tokio::time::Instant::now() + AUDIT_DEADLINE;
    let connected = match tokio::time::timeout_at(
        deadline,
        connect_single_pg(
            parsed,
            "toonstudio-admin-readonly-audit",
            AUDIT_CONNECT_TIMEOUT,
            tls_env,
            true,
        ),
    )
    .await
    {
        Ok(Ok(conn)) => conn,
        Ok(Err(_)) => {
            report.status = "error";
            report.reason = Some("DATABASE_QUERY_FAILED");
            report.reset_unverified_migrations();
            return report;
        }
        Err(_) => {
            report.status = "error";
            report.reason = Some("AUDIT_TIMEOUT");
            report.reset_unverified_migrations();
            return report;
        }
    };

    if let Some(db) = report.database.as_mut() {
        db.tls = Some(build_tls_metadata(parsed, connected.tls_observer.as_ref()));
    }

    let mut in_tx = false;
    let mut timed_out = false;
    let run_res = tokio::time::timeout_at(
        deadline,
        perform_audit_queries(
            &connected.client,
            &connected.conn_fault,
            input,
            role_mode,
            &mut report,
            &mut in_tx,
        ),
    )
    .await;

    match run_res {
        Ok(Ok(())) => {
            report.status = "ok";
            report.reason = None;
        }
        Ok(Err(reason)) => {
            report.reason = Some(reason);
            report.status = if matches!(
                reason,
                "DATABASE_HOST_MISMATCH"
                    | "DATABASE_HOST_UNVERIFIED"
                    | "READ_ONLY_TRANSACTION_UNVERIFIED"
            ) {
                "blocked"
            } else {
                "error"
            };
        }
        Err(_) => {
            timed_out = true;
            report.status = "error";
            report.reason = Some("AUDIT_TIMEOUT");
        }
    }

    if in_tx && !timed_out {
        let rb = tokio::time::timeout(
            ROLLBACK_TIMEOUT,
            run_simple(&connected.client, "ROLLBACK"),
        )
        .await;
        if matches!(rb, Ok(Ok(()))) {
            if let Some(db) = report.database.as_mut() {
                db.rolled_back = true;
            }
        } else {
            report.status = "error";
            report.reason = Some("ROLLBACK_UNCONFIRMED");
        }
    }

    drop(connected.client);
    let closed_ok = matches!(
        tokio::time::timeout(CLOSE_TIMEOUT, connected.conn_handle).await,
        Ok(Ok(Ok(())))
    );
    if closed_ok {
        if let Some(db) = report.database.as_mut() {
            db.connection_closed = true;
        }
    } else {
        report.status = "error";
        report.reason = Some("CONNECTION_CLOSE_UNCONFIRMED");
    }

    if report.status == "ok" && (timed_out || connected.conn_fault.load(Ordering::Acquire)) {
        report.status = "error";
        report.reason = Some(if timed_out {
            "AUDIT_TIMEOUT"
        } else {
            "DATABASE_QUERY_FAILED"
        });
    }
    if report.status != "ok" {
        report.reset_unverified_migrations();
    }
    report
}

fn build_tls_metadata(
    parsed: &ParsedPgDsn,
    observer: Option<&std::sync::Arc<std::sync::Mutex<toonstudio_crypto_tls::pg_tls::TlsPeerObservation>>>,
) -> AuditTls {
    let enabled = tls_enabled_for_mode(parsed.tls_mode);
    let obs = observer.and_then(|o| o.lock().ok().map(|g| g.clone()));
    let (authorized, peer_fp, hostname_matches, cert_observation) = match obs {
        Some(data) => (
            data.authorized,
            data.peer_fingerprint_sha256
                .filter(|fp| is_lowercase_hex_len(fp, 64)),
            data.hostname_matches,
            data.cert_observation
                .unwrap_or_else(|| if enabled { "unavailable" } else { "tls-disabled" }.to_string()),
        ),
        None => (
            None,
            None,
            None,
            if enabled { "unavailable" } else { "tls-disabled" }.to_string(),
        ),
    };
    AuditTls {
        enabled,
        authorized,
        protocol: None,
        peer_fingerprint_sha256: peer_fp,
        valid_from: None,
        valid_to: None,
        hostname_matches,
        configured_mode: configured_sslmode_label(parsed),
        channel_binding_enforced: false,
        migration_transport_verified: false,
        limitation: "EXISTING_RUNTIME_CONNECTION_ONLY_NOT_MIGRATION_TLS_PROOF",
        cert_observation,
    }
}

async fn run_simple(client: &Client, sql: &str) -> Result<(), &'static str> {
    if !is_safe_audit_sql(sql) {
        return Err("UNSAFE_QUERY_REJECTED");
    }
    tokio::time::timeout(AUDIT_QUERY_TIMEOUT, client.batch_execute(sql))
        .await
        .map_err(|_| "AUDIT_TIMEOUT")?
        .map_err(|_| "DATABASE_QUERY_FAILED")
}

pub(crate) async fn run_select(
    client: &Client,
    fault: &std::sync::atomic::AtomicBool,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Vec<Row>, &'static str> {
    if fault.load(Ordering::Acquire) {
        return Err("DATABASE_QUERY_FAILED");
    }
    if !is_safe_audit_sql(sql) {
        return Err("UNSAFE_QUERY_REJECTED");
    }
    tokio::time::timeout(AUDIT_QUERY_TIMEOUT, client.query(sql, params))
        .await
        .map_err(|_| "AUDIT_TIMEOUT")?
        .map_err(|_| "DATABASE_QUERY_FAILED")
}

async fn perform_audit_queries(
    client: &Client,
    fault: &std::sync::atomic::AtomicBool,
    input: &AuditInput,
    role_mode: &'static str,
    report: &mut AuditReport,
    in_tx: &mut bool,
) -> Result<(), &'static str> {
    run_simple(client, "BEGIN READ ONLY").await?;
    *in_tx = true;
    run_simple(client, "SET LOCAL statement_timeout = '5s'").await?;
    run_simple(client, "SET LOCAL lock_timeout = '2s'").await?;
    run_simple(client, "SET LOCAL idle_in_transaction_session_timeout = '8s'").await?;

    let state_rows = run_select(
        client,
        fault,
        "SELECT /*audit:session*/ current_setting('transaction_read_only')='on' AS read_only, r.rolsuper AS superuser, r.rolcreatedb AS create_database, r.rolcreaterole AS create_role, r.rolreplication AS replication, r.rolbypassrls AS bypass_rls, r.rolcanlogin AS can_login, d.datdba=r.oid AS owns_database, current_user=session_user AS session_matches, (SELECT count(*)::text FROM pg_auth_members m WHERE m.member=r.oid) AS memberships FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=current_user",
        &[],
    )
    .await?;
    let state = state_rows.first().ok_or("DATABASE_QUERY_FAILED")?;
    let read_only: Option<bool> = state.try_get("read_only").ok();
    if let Some(db) = report.database.as_mut() {
        db.read_only = read_only;
    }
    if read_only != Some(true) {
        return Err("READ_ONLY_TRANSACTION_UNVERIFIED");
    }
    let memberships: Option<String> = state.try_get("memberships").ok().flatten();
    if let Some(db) = report.database.as_mut() {
        db.role = Some(AuditRole {
            superuser: state.try_get("superuser").ok(),
            create_database: state.try_get("create_database").ok(),
            create_role: state.try_get("create_role").ok(),
            replication: state.try_get("replication").ok(),
            bypass_rls: state.try_get("bypass_rls").ok(),
            can_login: state.try_get("can_login").ok(),
            owns_database: state.try_get("owns_database").ok(),
            session_matches: state.try_get("session_matches").ok(),
            membership_count: parse_safe_count(memberships.as_deref()),
            configured_mode: role_mode,
        });
    }

    read_ledger(client, fault, input, report).await?;
    read_catalog(client, fault, input, report).await?;
    read_ownership(client, fault, report).await?;
    if fault.load(Ordering::Acquire) {
        return Err("DATABASE_QUERY_FAILED");
    }
    Ok(())
}

async fn read_ledger(
    client: &Client,
    fault: &std::sync::atomic::AtomicBool,
    input: &AuditInput,
    report: &mut AuditReport,
) -> Result<(), &'static str> {
    let found_rows = run_select(
        client,
        fault,
        "SELECT /*audit:ledger-presence*/ to_regclass('toonspectrum_ops.deployment_migration') IS NOT NULL AS ledger_exists, to_regclass('toonspectrum_ops.deployment_migration_lock') IS NOT NULL AS lock_exists",
        &[],
    )
    .await?;
    let found = found_rows.first().ok_or("DATABASE_QUERY_FAILED")?;
    let ledger_exists: Option<bool> = found.try_get("ledger_exists").ok();
    let lock_exists: Option<bool> = found.try_get("lock_exists").ok();
    if let Some(m) = report.migrations.as_mut() {
        m.ledger_exists = ledger_exists;
    }
    if lock_exists == Some(true) {
        let lock_rows = run_select(
            client,
            fault,
            "SELECT /*audit:lock-count*/ count(*)::text AS count FROM toonspectrum_ops.deployment_migration_lock",
            &[],
        )
        .await?;
        let cnt_str: Option<String> = lock_rows.first().and_then(|r| r.try_get("count").ok().flatten());
        report.durable_lock_count = parse_safe_count(cnt_str.as_deref());
    }
    if ledger_exists != Some(true) {
        return Ok(());
    }

    let mut known_ids: Vec<String> = input.expected_migrations.iter().map(|e| e.id.clone()).collect();
    known_ids.push(MARKER_ID.to_string());
    let known_set: HashSet<&str> = known_ids.iter().map(String::as_str).collect();

    let total_rows = run_select(
        client,
        fault,
        "SELECT /*audit:ledger-count*/ count(*)::text AS total, count(*) FILTER (WHERE NOT (id = ANY($1::text[])))::text AS unknown FROM toonspectrum_ops.deployment_migration",
        &[&known_ids],
    )
    .await?;
    let totals = total_rows.first().ok_or("DATABASE_QUERY_FAILED")?;
    let total = parse_safe_count(totals.try_get::<_, Option<String>>("total").ok().flatten().as_deref());
    let unknown = parse_safe_count(totals.try_get::<_, Option<String>>("unknown").ok().flatten().as_deref());
    let m = report.migrations.as_mut().ok_or("DATABASE_QUERY_FAILED")?;
    m.unknown_rows_count = unknown;
    if total.is_none() || unknown.is_none() || total.is_some_and(|t| t as usize > known_ids.len()) || unknown.is_some_and(|u| u > 0) {
        m.truncated = total.is_some_and(|t| t as usize > known_ids.len());
        m.integrity = "blocked";
    }

    let limit = (known_ids.len() + 1) as i64;
    let raw_rows = run_select(
        client,
        fault,
        r#"SELECT /*audit:ledger-rows*/ "id", "checksum", "state", "provenance", "releaseSha", to_char("startedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt", to_char("appliedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "appliedAt", to_char("updatedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt" FROM toonspectrum_ops.deployment_migration WHERE id = ANY($1::text[]) ORDER BY id LIMIT $2"#,
        &[&known_ids, &limit],
    )
    .await?;
    if raw_rows.len() > known_ids.len() {
        return Err("LEDGER_BOUNDS_EXCEEDED");
    }

    let mut entries_map: HashMap<String, AuditLedgerEntry> = HashMap::new();
    let mut malformed = false;
    for row in raw_rows {
        let id: String = row.try_get("id").map_err(|_| "DATABASE_QUERY_FAILED")?;
        if !known_set.contains(id.as_str()) || entries_map.contains_key(&id) {
            malformed = true;
            continue;
        }
        let get_opt = |col: &str| row.try_get::<_, Option<String>>(col).ok().flatten();
        let safe = AuditLedgerEntry {
            id: id.clone(),
            checksum: get_opt("checksum").filter(|c| is_lowercase_hex_len(c, 64)),
            state: match get_opt("state").as_deref() {
                Some("applied") => "applied",
                Some("applying") => "applying",
                Some("failed") => "failed",
                _ => "unknown",
            },
            provenance: match get_opt("provenance").as_deref() {
                Some("adopted") => "adopted",
                Some("bootstrap") => "bootstrap",
                Some("executed") => "executed",
                _ => "unknown",
            },
            release_sha: get_opt("releaseSha").filter(|s| is_lowercase_hex_len(s, 40)),
            started_at: validate_audit_timestamp(get_opt("startedAt").as_deref()),
            applied_at: validate_audit_timestamp(get_opt("appliedAt").as_deref()),
            updated_at: validate_audit_timestamp(get_opt("updatedAt").as_deref()),
        };
        entries_map.insert(id, safe);
    }
    let mut entries_list: Vec<AuditLedgerEntry> = entries_map.values().cloned().collect();
    entries_list.sort_by(|a, b| a.id.cmp(&b.id));
    m.entries = entries_list;

    let mut marker_body = String::new();
    for entry in &input.expected_migrations {
        if let Ok(seq) = entry.id[..4].parse::<usize>() {
            if seq <= 19 {
                marker_body.push_str(&entry.id);
                marker_body.push(':');
                marker_body.push_str(&entry.checksum);
                marker_body.push('\n');
            }
        }
    }
    let expected_marker = sha256_hex(marker_body.as_bytes());
    let marker_valid = entries_map.get(MARKER_ID).is_some_and(|marker| {
        marker.checksum.as_deref() == Some(expected_marker.as_str())
            && marker.state == "applied"
            && marker.provenance == "adopted"
            && marker.release_sha.is_some()
            && marker.applied_at.is_some()
    });
    let complete = !malformed
        && total.is_some_and(|t| t as usize == entries_map.len())
        && unknown == Some(0)
        && !m.truncated;

    let mut comparisons = Vec::with_capacity(input.expected_migrations.len());
    for entry in &input.expected_migrations {
        let seq: usize = entry.id[..4].parse().unwrap_or(0);
        let expected_prov = if seq <= 19 {
            "adopted"
        } else if entry.id == LEDGER_BOOTSTRAP_ID {
            "bootstrap"
        } else {
            "executed"
        };
        let status = match entries_map.get(&entry.id) {
            None => {
                if complete && marker_valid && seq > 19 && entry.id != LEDGER_BOOTSTRAP_ID {
                    "pending"
                } else {
                    "unknown"
                }
            }
            Some(row) if row.checksum.is_none() => "incomplete",
            Some(row) if row.checksum.as_deref() != Some(entry.checksum.as_str()) => "checksum-drift",
            Some(row)
                if row.state == "applied"
                    && row.provenance == expected_prov
                    && row.release_sha.is_some()
                    && row.applied_at.is_some() =>
            {
                "applied"
            }
            Some(_) => "incomplete",
        };
        comparisons.push(AuditComparison {
            id: entry.id.clone(),
            status,
        });
    }

    let order_valid = if complete && marker_valid {
        let mut saw_unapplied = false;
        let mut ok = true;
        for cmp in &comparisons {
            if cmp.id == LEDGER_BOOTSTRAP_ID && cmp.status == "applied" {
                continue;
            }
            if cmp.status != "applied" {
                saw_unapplied = true;
                continue;
            }
            if saw_unapplied {
                ok = false;
                break;
            }
        }
        Some(ok)
    } else {
        None
    };

    m.order_valid = order_valid;
    let all_applied_or_pending = comparisons
        .iter()
        .all(|c| c.status == "applied" || c.status == "pending");
    m.integrity = if complete && marker_valid && order_valid == Some(true) && all_applied_or_pending {
        "verified"
    } else {
        "blocked"
    };
    m.comparisons = comparisons;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use toonstudio_crypto_tls::pg_tls::{PgTlsMode, TlsPeerObservation};
    use std::sync::{Arc, Mutex};

    #[test]
    fn builds_tls_metadata_from_observer_and_resets_unverified_migrations() {
        let fp = "a".repeat(64);
        let obs = Arc::new(Mutex::new(TlsPeerObservation {
            peer_fingerprint_sha256: Some(fp.clone()),
            authorized: Some(false),
            hostname_matches: Some(false),
            cert_observation: Some("rustls-unverified-peer".to_string()),
        }));
        let parsed = toonstudio_crypto_tls::pg_tls::parse_pg_dsn(
            "postgresql://u:p@toonstudio-db.db.onpod.local:5432/db?sslmode=no-verify",
            toonstudio_crypto_tls::pg_tls::PgConnectionMode::Direct,
        )
        .unwrap();
        let tls = build_tls_metadata(&parsed, Some(&obs));
        assert!(tls.enabled);
        assert_eq!(tls.authorized, Some(false));
        assert_eq!(tls.hostname_matches, Some(false));
        assert_eq!(tls.peer_fingerprint_sha256.as_deref(), Some(fp.as_str()));
        assert_eq!(tls.configured_mode, "no-verify");
        assert_eq!(tls.protocol, None);
        assert_eq!(tls.valid_from, None);
        assert_eq!(tls.valid_to, None);
        assert!(!tls.channel_binding_enforced);
        assert!(!tls.migration_transport_verified);
        assert_eq!(tls.cert_observation, "rustls-unverified-peer");

        let disabled_parsed = toonstudio_crypto_tls::pg_tls::parse_pg_dsn(
            "postgresql://u:p@127.0.0.1:5432/db?sslmode=disable",
            toonstudio_crypto_tls::pg_tls::PgConnectionMode::Direct,
        )
        .unwrap();
        assert_eq!(disabled_parsed.tls_mode, PgTlsMode::Disable);
        let disabled_tls = build_tls_metadata(&disabled_parsed, None);
        assert!(!disabled_tls.enabled);
        assert_eq!(disabled_tls.cert_observation, "tls-disabled");
        assert_eq!(disabled_tls.configured_mode, "disable");

        let mut report = AuditReport::initial(&[super::super::admin_audit_schema::AuditMigrationEntry {
            id: "0001_init".to_string(),
            checksum: "b".repeat(64),
        }]);
        if let Some(m) = report.migrations.as_mut() {
            m.integrity = "verified";
            m.order_valid = Some(true);
            m.comparisons[0].status = "applied";
        }
        report.reset_unverified_migrations();
        let m = report.migrations.as_ref().unwrap();
        assert_eq!(m.integrity, "unknown");
        assert_eq!(m.order_valid, None);
        assert_eq!(m.comparisons[0].status, "unknown");
    }
}
