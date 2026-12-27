#![forbid(unsafe_code)]
//! `public.service_incident` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `IncidentAlertsStore` 패리티).
//! - 정본 스키마: `apps/api/src/platform/database/migrations/0141_service_incident.sql`
//! - 런타임 DDL 금지, 모든 시각은 UTC ISO-8601 밀리초 문자열, 공개 `PgRwPool` 함수는 모두 동기 인터페이스다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const ADMIN_REQUIRED_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
pub const INCIDENT_NOT_FOUND_MSG: &str = "장애 기록을 찾을 수 없어요.";
pub const INCIDENT_CREATE_FAILED_MSG: &str = "장애 기록 생성에 실패했어요.";
pub const INVALID_INCIDENT_ID_MSG: &str = "장애 기록 ID 형식을 확인해 주세요.";
pub const INVALID_INCIDENT_INPUT_MSG: &str = "장애 기록 입력 형식을 확인해 주세요.";
pub const INVALID_SEVERITY_MSG: &str = "장애 심각도를 확인해 주세요.";
pub const INVALID_ALERT_COUNT_MSG: &str = "알림 횟수를 확인해 주세요.";
pub const INCIDENT_CONFLICT_MSG: &str = "같은 ID의 장애 기록이 이미 있어요.";

pub const MIN_RECENT_LIMIT: i64 = 1;
pub const MAX_RECENT_LIMIT: i64 = 100;

macro_rules! incident_sql {
    ($prefix:literal, $suffix:literal) => {
        concat!(
            $prefix,
            "id, kind, severity, status, title, detail, failed_capabilities, ",
            r#"to_char((started_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "#,
            r#"CASE WHEN resolved_at IS NULL THEN NULL ELSE to_char((resolved_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "#,
            r#"CASE WHEN acknowledged_at IS NULL THEN NULL ELSE to_char((acknowledged_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "#,
            "acknowledged_by, ",
            r#"CASE WHEN last_alert_at IS NULL THEN NULL ELSE to_char((last_alert_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "#,
            "alert_count::int4, ",
            r#"to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "#,
            r#"to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
            $suffix,
        )
    };
}

pub const SELECT_COLS: &str = incident_sql!("", "");

const REQUIRE_ADMIN_SQL: &str =
    r#"SELECT "role"::text FROM "user" WHERE "id" = $1 AND "status" = 'active' FOR SHARE"#;
const FIND_BY_ID_SQL: &str =
    incident_sql!("SELECT ", " FROM public.service_incident WHERE id = $1::text LIMIT 1");
const FIND_UNRESOLVED_BY_KIND_SQL: &str = incident_sql!(
    "SELECT ",
    " FROM public.service_incident WHERE kind = $1::text AND status IN ('open', 'acknowledged') ORDER BY started_at DESC LIMIT 1"
);
const LIST_UNRESOLVED_SQL: &str = incident_sql!(
    "SELECT ",
    " FROM public.service_incident WHERE status IN ('open', 'acknowledged') ORDER BY started_at DESC"
);
const LIST_RECENT_SQL: &str = incident_sql!(
    "SELECT ",
    " FROM public.service_incident ORDER BY started_at DESC LIMIT $1::int8"
);
const SELECT_BY_ID_FOR_UPDATE_SQL: &str =
    incident_sql!("SELECT ", " FROM public.service_incident WHERE id = $1::text FOR UPDATE");
const CREATE_SQL: &str = incident_sql!(
    "INSERT INTO public.service_incident (id, kind, severity, status, title, detail, failed_capabilities, started_at, resolved_at, acknowledged_at, acknowledged_by, last_alert_at, alert_count, created_at, updated_at) VALUES ($1::text, $2::text, $3::text, 'open', $4::text, $5::text, $6::jsonb, $7::text::timestamptz, NULL, NULL, NULL, NULL, 0, now(), now()) RETURNING ",
    ""
);
const ESCALATE_OR_REFRESH_OPEN_SQL: &str = incident_sql!(
    "UPDATE public.service_incident SET severity = CASE WHEN (CASE severity WHEN 'critical' THEN 3 WHEN 'major' THEN 2 ELSE 1 END) >= (CASE $2::text WHEN 'critical' THEN 3 WHEN 'major' THEN 2 ELSE 1 END) THEN severity ELSE $2::text END, title = $3::text, detail = $4::text, failed_capabilities = $5::jsonb, updated_at = now() WHERE id = $1::text AND status IN ('open', 'acknowledged') RETURNING ",
    ""
);
const RESOLVE_SQL: &str = incident_sql!(
    "UPDATE public.service_incident SET status = 'resolved', resolved_at = $2::text::timestamptz, detail = COALESCE($3::text, detail), updated_at = now() WHERE id = $1::text AND status IN ('open', 'acknowledged') RETURNING ",
    ""
);
const ACKNOWLEDGE_SQL: &str = incident_sql!(
    "UPDATE public.service_incident SET status = 'acknowledged', acknowledged_at = now(), acknowledged_by = $2::text, updated_at = now() WHERE id = $1::text AND status IN ('open', 'acknowledged') RETURNING ",
    ""
);
const RECORD_ALERT_SENT_SQL: &str = incident_sql!(
    "UPDATE public.service_incident SET last_alert_at = $2::text::timestamptz, alert_count = $3::int4, updated_at = now() WHERE id = $1::text RETURNING ",
    ""
);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IncidentRow {
    pub id: String,
    pub kind: String,
    pub severity: String,
    pub status: String,
    pub title: String,
    pub detail: String,
    pub failed_capabilities: Vec<String>,
    pub started_at: String,
    pub resolved_at: Option<String>,
    pub acknowledged_at: Option<String>,
    pub acknowledged_by: Option<String>,
    pub last_alert_at: Option<String>,
    pub alert_count: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewIncidentRecord {
    pub kind: String,
    pub severity: String,
    pub title: String,
    pub detail: String,
    pub failed_capabilities: Vec<String>,
    pub started_at: String,
}

fn redact_pg_error(raw: &str) -> String {
    redact_pg_error_text(raw, "")
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error(&format!("row decode error: {err}")))
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error(&err.to_string());
    if let Some(db_err) = err.as_db_error() {
        match db_err.code().code() {
            "23514" | "22P02" | "22007" | "22021" => {
                return PgRwError::BadRequest(INVALID_INCIDENT_INPUT_MSG.into());
            }
            "23505" => {
                return PgRwError::Conflict {
                    code: Some("incident_conflict".into()),
                    message: INCIDENT_CONFLICT_MSG.into(),
                    details: None,
                };
            }
            _ => {}
        }
    }
    PgRwError::Unavailable(redacted)
}

fn reject_nul(value: &str, message: &'static str) -> Result<(), PgRwError> {
    if value.contains('\0') {
        Err(PgRwError::BadRequest(message.into()))
    } else {
        Ok(())
    }
}

fn validate_actor_id(actor_id: &str) -> Result<String, PgRwError> {
    if actor_id.trim().is_empty() || actor_id.contains('\0') {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    }
    Ok(actor_id.to_string())
}

fn validate_id_no_nul(id: &str) -> Result<String, PgRwError> {
    reject_nul(id, INVALID_INCIDENT_ID_MSG)?;
    Ok(id.to_string())
}

fn validate_kind(kind: &str) -> Result<String, PgRwError> {
    if kind.trim().is_empty() || kind.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INCIDENT_INPUT_MSG.into()));
    }
    Ok(kind.to_string())
}

fn validate_iso_timestamp(raw: &str) -> Result<String, PgRwError> {
    reject_nul(raw, INVALID_INCIDENT_INPUT_MSG)?;
    if parse_iso8601_offset_ms(raw).is_none() {
        return Err(PgRwError::BadRequest(INVALID_INCIDENT_INPUT_MSG.into()));
    }
    Ok(raw.to_string())
}

fn validate_failed_capabilities(items: &[String]) -> Result<Value, PgRwError> {
    let mut values = Vec::with_capacity(items.len());
    for item in items {
        reject_nul(item, INVALID_INCIDENT_INPUT_MSG)?;
        values.push(Value::String(item.clone()));
    }
    Ok(Value::Array(values))
}

fn severity_rank(value: &str) -> Option<(u8, &'static str)> {
    match value {
        "minor" => Some((1, "minor")),
        "major" => Some((2, "major")),
        "critical" => Some((3, "critical")),
        _ => None,
    }
}

pub fn parse_severity(value: &str) -> Result<&'static str, PgRwError> {
    severity_rank(value)
        .map(|(_, canonical)| canonical)
        .ok_or_else(|| PgRwError::BadRequest(INVALID_SEVERITY_MSG.into()))
}

pub fn max_severity(existing: &str, incoming: &str) -> Result<&'static str, PgRwError> {
    let (er, en) = severity_rank(existing).ok_or_else(|| PgRwError::BadRequest(INVALID_SEVERITY_MSG.into()))?;
    let (ir, iname) = severity_rank(incoming).ok_or_else(|| PgRwError::BadRequest(INVALID_SEVERITY_MSG.into()))?;
    Ok(if er >= ir { en } else { iname })
}

pub fn clamp_limit(limit: i64) -> i64 {
    limit.clamp(MIN_RECENT_LIMIT, MAX_RECENT_LIMIT)
}

fn decode_failed_capabilities(row: &Row, idx: usize) -> Result<Vec<String>, PgRwError> {
    match row.try_get::<_, Option<Value>>(idx).map_err(decode_err)? {
        Some(Value::Array(items)) => Ok(items
            .into_iter()
            .filter_map(|v| match v {
                Value::String(s) => Some(s),
                _ => None,
            })
            .collect()),
        _ => Ok(Vec::new()),
    }
}

fn row_to_incident(row: &Row) -> Result<IncidentRow, PgRwError> {
    Ok(IncidentRow {
        id: row.try_get(0).map_err(decode_err)?,
        kind: row.try_get(1).map_err(decode_err)?,
        severity: row.try_get(2).map_err(decode_err)?,
        status: row.try_get(3).map_err(decode_err)?,
        title: row.try_get(4).map_err(decode_err)?,
        detail: row.try_get(5).map_err(decode_err)?,
        failed_capabilities: decode_failed_capabilities(row, 6)?,
        started_at: row.try_get(7).map_err(decode_err)?,
        resolved_at: row.try_get(8).map_err(decode_err)?,
        acknowledged_at: row.try_get(9).map_err(decode_err)?,
        acknowledged_by: row.try_get(10).map_err(decode_err)?,
        last_alert_at: row.try_get(11).map_err(decode_err)?,
        alert_count: row.try_get(12).map_err(decode_err)?,
        created_at: row.try_get(13).map_err(decode_err)?,
        updated_at: row.try_get(14).map_err(decode_err)?,
    })
}

pub(crate) async fn require_admin_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    let actor = validate_actor_id(actor_id)?;
    let Some(row) = tx.query_opt(REQUIRE_ADMIN_SQL, &[&actor]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if role.as_deref() != Some("admin") {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

pub fn require_admin(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    let actor = validate_actor_id(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move { require_admin_tx(tx, &actor).await }))
}

pub fn find_by_id(pool: &PgRwPool, id: &str) -> Result<Option<IncidentRow>, PgRwError> {
    let id = validate_id_no_nul(id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(FIND_BY_ID_SQL, &[&id]).await.map_err(map_pg_error)?;
            row.as_ref().map(row_to_incident).transpose()
        })
    })
}

pub fn find_unresolved_by_kind(pool: &PgRwPool, kind: &str) -> Result<Option<IncidentRow>, PgRwError> {
    let kind = validate_kind(kind)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(FIND_UNRESOLVED_BY_KIND_SQL, &[&kind]).await.map_err(map_pg_error)?;
            row.as_ref().map(row_to_incident).transpose()
        })
    })
}

pub fn list_unresolved(pool: &PgRwPool) -> Result<Vec<IncidentRow>, PgRwError> {
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_UNRESOLVED_SQL, &[]).await.map_err(map_pg_error)?;
            rows.iter().map(row_to_incident).collect()
        })
    })
}

pub fn list_recent(pool: &PgRwPool, limit: i64) -> Result<Vec<IncidentRow>, PgRwError> {
    let bounded = clamp_limit(limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_RECENT_SQL, &[&bounded]).await.map_err(map_pg_error)?;
            rows.iter().map(row_to_incident).collect()
        })
    })
}

pub fn list_recent_for_admin(
    pool: &PgRwPool,
    actor_id: &str,
    limit: i64,
) -> Result<Vec<IncidentRow>, PgRwError> {
    let actor = validate_actor_id(actor_id)?;
    let bounded = clamp_limit(limit);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            let rows = tx.query(LIST_RECENT_SQL, &[&bounded]).await.map_err(map_pg_error)?;
            rows.iter().map(row_to_incident).collect()
        })
    })
}

pub fn create(pool: &PgRwPool, record: &NewIncidentRecord) -> Result<IncidentRow, PgRwError> {
    let kind = validate_kind(&record.kind)?;
    let severity = parse_severity(&record.severity)?;
    reject_nul(&record.title, INVALID_INCIDENT_INPUT_MSG)?;
    reject_nul(&record.detail, INVALID_INCIDENT_INPUT_MSG)?;
    let failed_json = validate_failed_capabilities(&record.failed_capabilities)?;
    let started_at = validate_iso_timestamp(&record.started_at)?;
    let id = random_uuid_v4();
    let (title, detail) = (record.title.clone(), record.detail.clone());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(CREATE_SQL, &[&id, &kind, &severity, &title, &detail, &failed_json, &started_at])
                .await
                .map_err(map_pg_error)?;
            let Some(row) = row else {
                return Err(PgRwError::Unavailable(INCIDENT_CREATE_FAILED_MSG.into()));
            };
            row_to_incident(&row)
        })
    })
}

pub fn escalate_or_refresh_open(
    pool: &PgRwPool,
    id: &str,
    severity: &str,
    title: &str,
    detail: &str,
    failed_capabilities: &[String],
) -> Result<Option<IncidentRow>, PgRwError> {
    let id = validate_id_no_nul(id)?;
    let severity = parse_severity(severity)?;
    reject_nul(title, INVALID_INCIDENT_INPUT_MSG)?;
    reject_nul(detail, INVALID_INCIDENT_INPUT_MSG)?;
    let failed_json = validate_failed_capabilities(failed_capabilities)?;
    let (title, detail) = (title.to_string(), detail.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(ESCALATE_OR_REFRESH_OPEN_SQL, &[&id, &severity, &title, &detail, &failed_json])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_incident).transpose()
        })
    })
}

/// 미해결(`open`/`acknowledged`) 장애만 원자적으로 해결 상태로 전환한다. `detail`이 `None`이면 기존 값을 유지한다.
pub fn resolve(
    pool: &PgRwPool,
    id: &str,
    resolved_at_iso: &str,
    detail: Option<&str>,
) -> Result<Option<IncidentRow>, PgRwError> {
    let id = validate_id_no_nul(id)?;
    let resolved_at = validate_iso_timestamp(resolved_at_iso)?;
    let detail = match detail {
        Some(text) => {
            reject_nul(text, INVALID_INCIDENT_INPUT_MSG)?;
            Some(text.to_string())
        }
        None => None,
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(RESOLVE_SQL, &[&id, &resolved_at, &detail])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_incident).transpose()
        })
    })
}

pub fn acknowledge_for_admin(
    pool: &PgRwPool,
    actor_id: &str,
    id: &str,
) -> Result<Option<IncidentRow>, PgRwError> {
    let actor = validate_actor_id(actor_id)?;
    let id = validate_id_no_nul(id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            let Some(existing_row) = tx
                .query_opt(SELECT_BY_ID_FOR_UPDATE_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
            else {
                return Ok(None);
            };
            let existing = row_to_incident(&existing_row)?;
            if existing.status == "resolved" {
                return Ok(Some(existing));
            }
            let updated = tx
                .query_opt(ACKNOWLEDGE_SQL, &[&id, &actor])
                .await
                .map_err(map_pg_error)?;
            updated.as_ref().map(row_to_incident).transpose()
        })
    })
}

pub fn record_alert_sent(
    pool: &PgRwPool,
    id: &str,
    sent_at_iso: &str,
    alert_count: i32,
) -> Result<Option<IncidentRow>, PgRwError> {
    let id = validate_id_no_nul(id)?;
    let sent_at = validate_iso_timestamp(sent_at_iso)?;
    if alert_count < 0 {
        return Err(PgRwError::BadRequest(INVALID_ALERT_COUNT_MSG.into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(RECORD_ALERT_SENT_SQL, &[&id, &sent_at, &alert_count])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_incident).transpose()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    const ALL_SQL: [&str; 11] = [
        REQUIRE_ADMIN_SQL, FIND_BY_ID_SQL, FIND_UNRESOLVED_BY_KIND_SQL, LIST_UNRESOLVED_SQL,
        LIST_RECENT_SQL, SELECT_BY_ID_FOR_UPDATE_SQL, CREATE_SQL, ESCALATE_OR_REFRESH_OPEN_SQL,
        RESOLVE_SQL, ACKNOWLEDGE_SQL, RECORD_ALERT_SENT_SQL,
    ];

    fn count_top_level_expressions(sql: &str) -> usize {
        let (mut depth, mut count) = (0_usize, 1_usize);
        for ch in sql.chars() {
            match ch {
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                ',' if depth == 0 => count += 1,
                _ => {}
            }
        }
        count
    }

    #[test]
    fn enforces_zero_runtime_ddl_and_least_privilege_sql() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            let tokens: Vec<&str> = upper
                .split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .filter(|t| !t.is_empty())
                .collect();
            for forbidden in ["CREATE", "ALTER", "DROP", "TRUNCATE", "DELETE", "GRANT", "REVOKE"] {
                assert!(!tokens.contains(&forbidden), "forbidden token {forbidden} in: {sql}");
            }
        }
        assert!(REQUIRE_ADMIN_SQL.contains(r#""role"::text"#));
        assert!(REQUIRE_ADMIN_SQL.contains(r#""status" = 'active'"#));
        assert!(REQUIRE_ADMIN_SQL.contains("FOR SHARE"));
        assert!(SELECT_BY_ID_FOR_UPDATE_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn verifies_select_cols_utc_formatting_casts_and_ordering() {
        assert_eq!(count_top_level_expressions(SELECT_COLS), 15);
        for col in [
            "id", "kind", "severity", "status", "title", "detail", "failed_capabilities",
            "started_at", "resolved_at", "acknowledged_at", "acknowledged_by",
            "last_alert_at", "alert_count::int4", "created_at", "updated_at",
        ] {
            assert!(SELECT_COLS.contains(col), "missing {col} in SELECT_COLS");
        }
        for ts_col in ["started_at", "resolved_at", "acknowledged_at", "last_alert_at", "created_at", "updated_at"] {
            let expected = format!(r#"to_char(({ts_col} AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#);
            assert!(SELECT_COLS.contains(&expected), "missing UTC format for {ts_col}");
        }
        assert!(FIND_UNRESOLVED_BY_KIND_SQL.contains("ORDER BY started_at DESC LIMIT 1"));
        assert!(LIST_UNRESOLVED_SQL.contains("ORDER BY started_at DESC"));
        assert!(LIST_RECENT_SQL.contains("ORDER BY started_at DESC LIMIT $1::int8"));
        assert!(CREATE_SQL.contains("$6::jsonb") && CREATE_SQL.contains("$7::text::timestamptz"));
        assert!(ESCALATE_OR_REFRESH_OPEN_SQL.contains("$5::jsonb"));
        assert!(ESCALATE_OR_REFRESH_OPEN_SQL.contains("status IN ('open', 'acknowledged')"));
        assert!(RESOLVE_SQL.contains("$2::text::timestamptz") && RESOLVE_SQL.contains("COALESCE($3::text, detail)"));
        assert!(RESOLVE_SQL.contains("status IN ('open', 'acknowledged')"));
        assert!(ACKNOWLEDGE_SQL.contains("status = 'acknowledged'") && ACKNOWLEDGE_SQL.contains("acknowledged_at = now()"));
        assert!(ACKNOWLEDGE_SQL.contains("acknowledged_by = $2::text") && ACKNOWLEDGE_SQL.contains("updated_at = now()"));
        assert!(RECORD_ALERT_SENT_SQL.contains("$2::text::timestamptz") && RECORD_ALERT_SENT_SQL.contains("$3::int4"));
        assert!(!RECORD_ALERT_SENT_SQL.contains("status IN"));
    }

    #[test]
    fn severity_escalation_and_limit_clamping_match_contract() {
        for (cur, inc, exp) in [
            ("minor", "minor", "minor"), ("minor", "major", "major"), ("minor", "critical", "critical"),
            ("major", "minor", "major"), ("major", "major", "major"), ("major", "critical", "critical"),
            ("critical", "minor", "critical"), ("critical", "major", "critical"), ("critical", "critical", "critical"),
        ] {
            assert_eq!(max_severity(cur, inc).unwrap(), exp);
        }
        assert_eq!(max_severity("minor", "urgent").unwrap_err(), PgRwError::BadRequest(INVALID_SEVERITY_MSG.into()));
        assert_eq!(parse_severity("info").unwrap_err(), PgRwError::BadRequest(INVALID_SEVERITY_MSG.into()));
        for (raw, exp) in [(i64::MIN, 1), (-5, 1), (0, 1), (1, 1), (20, 20), (100, 100), (500, 100), (i64::MAX, 100)] {
            assert_eq!(clamp_limit(raw), exp);
        }
    }

    #[test]
    fn rejects_nul_bytes_invalid_timestamps_and_redacts_dsn_secrets() {
        for bad_actor in ["", "   ", "admin\0id"] {
            assert_eq!(validate_actor_id(bad_actor).unwrap_err(), PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
        }
        assert_eq!(validate_id_no_nul("inc\x0001").unwrap_err(), PgRwError::BadRequest(INVALID_INCIDENT_ID_MSG.into()));
        assert_eq!(validate_id_no_nul("").unwrap(), "");
        assert!(validate_kind("readiness\0").is_err() && validate_kind("   ").is_err());
        assert!(validate_failed_capabilities(&["db\0".to_string()]).is_err());
        assert!(validate_iso_timestamp("2026-12-27T09:00:00.123Z").is_ok());
        assert!(validate_iso_timestamp("2026-12-27T18:00:00+09:00").is_ok());
        assert!(validate_iso_timestamp("not-a-timestamp").is_err());
        assert!(validate_iso_timestamp("2026-12-27T09:00:00").is_err());
        let redacted = redact_pg_error(concat!("connect postgres", "://", "u:s3cr3t@127.0.0.1:5432/app failed"));
        assert!(!redacted.contains("s3cr3t"));
    }

    #[test]
    fn incident_row_and_input_serialize_with_nestjs_camel_case_keys() {
        let row = IncidentRow {
            id: "inc-1".into(), kind: "readiness".into(), severity: "major".into(),
            status: "open".into(), title: "일부 기능이 멈췄어요.".into(), detail: "멈춘 기능: db".into(),
            failed_capabilities: vec!["db".into()], started_at: "2026-12-27T09:00:00.000Z".into(),
            resolved_at: None, acknowledged_at: None, acknowledged_by: None, last_alert_at: None,
            alert_count: 0, created_at: "2026-12-27T09:00:00.000Z".into(), updated_at: "2026-12-27T09:00:00.000Z".into(),
        };
        let encoded = serde_json::to_value(&row).unwrap();
        let keys: BTreeSet<&str> = encoded.as_object().unwrap().keys().map(String::as_str).collect();
        let expected: BTreeSet<&str> = [
            "id", "kind", "severity", "status", "title", "detail", "failedCapabilities",
            "startedAt", "resolvedAt", "acknowledgedAt", "acknowledgedBy",
            "lastAlertAt", "alertCount", "createdAt", "updatedAt",
        ].into_iter().collect();
        assert_eq!(keys, expected);

        let input = NewIncidentRecord {
            kind: "readiness".into(), severity: "critical".into(), title: "서비스가 준비되지 않았어요.".into(),
            detail: "db unavailable".into(), failed_capabilities: vec!["db".into()],
            started_at: "2026-12-27T09:00:00.000Z".into(),
        };
        let input_keys: BTreeSet<String> = serde_json::to_value(&input).unwrap().as_object().unwrap().keys().cloned().collect();
        let expected_input: BTreeSet<String> = ["kind", "severity", "title", "detail", "failedCapabilities", "startedAt"]
            .into_iter().map(String::from).collect();
        assert_eq!(input_keys, expected_input);
    }
}
