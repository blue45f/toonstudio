#![forbid(unsafe_code)]
//! 제작 협업(`0053`, `0084`, `0085`, `0109`, `0112`, `0140`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - 자동 DDL 및 RLS 의존을 두지 않는다(`0053`·`0085`·`0109` 마이그레이션이 스키마 정본).
//! - 모든 시각 컬럼은 `timestamptz` 정본이므로 `now()`와 `AT TIME ZONE 'UTC'` 포맷을 사용한다.
//! - `with_query_client` 읽기 경로는 `FOR SHARE` / `FOR UPDATE` / 자문 잠금 없이 비잠금으로 유지한다.
//! - `token_hash`, `tokenHash`, `tokenDigest`, `token` 원문, DSN, 원시 SQLSTATE는 응답/영수증/오류에 노출하지 않는다.

pub mod commands_adapter;
pub mod division_os;
pub mod integrations_store;
pub mod organizations;
pub mod projects;
pub mod sql;
pub mod stage_gates;
pub mod voice_commentary;
pub mod workspaces;
pub mod worldviews;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::{base64url_encode, format_iso8601_utc, random_bytes};
use crate::operation_policy_logic::{
    resolve_operation_policy, runtime_license_fingerprint, validate_operation_policy_draft,
};
use crate::pg_rw::{PgRwClient, PgRwError};
use crate::routes::production_collaboration::ledger::{
    canonical_digest, is_valid_identity, stable_production_fingerprint,
};
use crate::security_middleware::ApiError;
use crate::storage_domain_types::OperationPolicyStateRecord;

/// `0085` 팀 워크스페이스 쓰기 직렬화 자문 잠금 키(NestJS `TeamWorkspaceRepository` 패리티).
pub const ADV_LOCK_TEAM_WORKSPACE: (i32, i32) = (173_205, 1101);
/// `0109` 조직 쓰기 직렬화 자문 잠금 키(NestJS `OrganizationRepository` 패리티).
pub const ADV_LOCK_ORG: (i32, i32) = (173_205, 1102);
/// `0140` 조직 세계관 쓰기 직렬화 자문 잠금 키(NestJS `OrgWorldviewRepository` 패리티).
pub const ADV_LOCK_ORG_WORLDVIEW: (i32, i32) = (173_205, 1103);
/// `0110` 단계 합의 게이트 쓰기 직렬화 자문 잠금 키(NestJS `StageGateRepository` 패리티).
pub const ADV_LOCK_STAGE_GATE: (i32, i32) = (173_205, 1110);

pub const INVITE_TTL_MS: u64 = 7 * 86_400_000;
pub const MAX_REVISION: i64 = 2_147_483_646;
pub const MAX_PROJECT_REVISION: i64 = 2_147_483_647;
pub const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const INVALID_USER_MSG: &str = "유효한 로그인이 필요해요.";
pub const INVALID_INPUT_MSG: &str = "요청 형식이 올바르지 않아요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 새로고침 후 다시 확인해주세요.";
pub const IDEMPOTENCY_CONFLICT_MSG: &str = "같은 요청 ID의 내용이 달라요.";
pub const QUOTA_EXCEEDED_MSG: &str =
    "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.";
pub const POLICY_NOT_READY_MSG: &str = "운영 정책이 준비되지 않았어요. 관리자에게 문의해주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "제작 협업 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const BUSY_MSG: &str =
    "다른 변경을 처리하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "제작 협업 저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "production collaboration row decode error";
pub const TEAM_OWNER_INVARIANT_MSG: &str =
    "작업방에는 대표 소유자가 한 명 유지되어야 해요.";
pub const ORG_OWNER_INVARIANT_MSG: &str =
    "조직에는 대표가 한 명 유지되어야 해요.";
pub const MEMBER_NAME_FALLBACK: &str = "구성원";

pub const TEAM_OWNER_TRIGGER_MARKER: &str =
    "workspace must retain its canonical owner membership";
pub const ORG_OWNER_TRIGGER_MARKER: &str =
    "organization must retain its canonical owner membership";

pub const FREE_OWNED_WORKSPACES: i64 = 2;
pub const FREE_PROJECTS_PER_WORKSPACE: i64 = 5;
pub const FREE_MEMBERS_PER_WORKSPACE: i64 = 10;
pub const FREE_DAILY_REALTIME_MINUTES: i64 = 180;
pub const FREE_DAILY_EXPORT_COUNT: i64 = 30;

/// 행 디코딩 실패에서 컬럼명·원시 값·DSN을 제거한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(code: Option<&str>, message: &str, details: Option<Value>) -> PgRwError {
    PgRwError::Conflict {
        code: code.map(ToOwned::to_owned),
        message: message.to_string(),
        details,
    }
}

pub fn quota_err(_resource: &str, _current: i64, _limit: i64) -> PgRwError {
    PgRwError::RateLimited(QUOTA_EXCEEDED_MSG.to_string())
}

/// 구조화된 429 한도 초과 본문을 만들 때 사용한다(라우트 레이어 연동용).
pub fn quota_error_payload(resource: &str, current: i64, limit: i64) -> Value {
    json!({
        "code": "usage_limit_reached",
        "resource": resource,
        "current": current,
        "limit": limit,
        "message": QUOTA_EXCEEDED_MSG,
    })
}

/// SQLSTATE 및 지연 제약 트리거 메시지를 원시 DB 정보 노출 없이 안전 오류로 변환한다.
pub fn map_prod_sqlstate(code: &str, message: Option<&str>) -> PgRwError {
    let msg = message.unwrap_or_default().to_ascii_lowercase();
    match code {
        "23514" if msg.contains(TEAM_OWNER_TRIGGER_MARKER) => {
            conflict_err(Some("workspace_owner_invariant"), TEAM_OWNER_INVARIANT_MSG, None)
        }
        "23514" if msg.contains(ORG_OWNER_TRIGGER_MARKER) => {
            conflict_err(Some("organization_owner_invariant"), ORG_OWNER_INVARIANT_MSG, None)
        }
        "23514" | "23503" | "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "23505" => conflict_err(None, CONFLICT_MSG, None),
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        "55P03" | "57014" => PgRwError::Unavailable(BUSY_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 드라이버 오류를 안전 오류(`PgRwError`)로 변환한다.
pub fn map_prod_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_prod_sqlstate(db_err.code().code(), Some(db_err.message())),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn map_api_error_to_pg_rw(err: ApiError) -> PgRwError {
    let message = err
        .body
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or(INVALID_INPUT_MSG)
        .to_string();
    let code = err
        .body
        .get("code")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    match err.status {
        400 => PgRwError::BadRequest(message),
        401 => PgRwError::Unauthorized(message),
        403 => PgRwError::Forbidden(message),
        404 => PgRwError::NotFound(message),
        409 => {
            let details = err
                .body
                .get("currentRevision")
                .map(|rev| json!({ "currentRevision": rev }));
            PgRwError::Conflict {
                code,
                message,
                details,
            }
        }
        429 => PgRwError::RateLimited(message),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn require_actor(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_identity(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if is_valid_identity(trimmed) {
        Ok(trimmed.to_string())
    } else {
        Err(PgRwError::BadRequest(msg.to_string()))
    }
}

pub fn trim_bounded(raw: &str, min: usize, max: usize, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if raw.contains('\0') || len < min || len > max {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

/// `0053` 영수증 체크 제약(`^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)과 일치한다.
pub fn is_valid_receipt_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        match idx {
            8 | 13 | 18 | 23 if b != b'-' => return false,
            14 if !matches!(b, b'1'..=b'8') => return false,
            19 if !matches!(b, b'8' | b'9' | b'a' | b'b') => return false,
            8 | 13 | 18 | 23 | 14 | 19 => {}
            _ if !matches!(b, b'0'..=b'9' | b'a'..=b'f') => return false,
            _ => {}
        }
    }
    true
}

pub fn require_receipt_uuid(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let normalized = raw.trim().to_ascii_lowercase();
    if is_valid_receipt_uuid(&normalized) {
        Ok(normalized)
    } else {
        Err(PgRwError::BadRequest(msg.to_string()))
    }
}

pub fn is_valid_fnv1a64_digest(raw: &str) -> bool {
    raw.strip_prefix("fnv1a64:")
        .is_some_and(|hex| hex.len() == 16 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}

pub fn is_valid_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn is_valid_invite_token(raw: &str) -> bool {
    raw.len() == 43
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

pub fn normalize_email(raw: &str) -> Result<String, PgRwError> {
    let email = raw.trim().to_ascii_lowercase();
    if email.len() < 3
        || email.len() > 320
        || email.bytes().any(|b| b <= 0x20 || b >= 0x7f)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut parts = email.split('@');
    let (Some(local), Some(domain), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    };
    if local.is_empty()
        || local.len() > 64
        || domain.len() < 3
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains("..")
        || !domain.contains('.')
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(email)
}

pub fn generate_invite_token() -> Result<String, PgRwError> {
    let bytes = random_bytes(32)
        .map_err(|_| PgRwError::Unavailable("초대 토큰을 생성하지 못했어요.".to_string()))?;
    Ok(base64url_encode(&bytes))
}

pub fn request_sha256_digest(value: &Value) -> String {
    canonical_digest(value)
}

pub fn request_fnv1a64_digest(value: &Value) -> String {
    stable_production_fingerprint(value)
}

/// 영수증·저장 응답에서 원문 토큰과 해시 비밀 필드를 제거한다.
pub fn strip_secret_fields(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (key, val) in map {
                if matches!(
                    key.as_str(),
                    "token" | "tokenHash" | "token_hash" | "tokenDigest" | "token_digest"
                ) {
                    continue;
                }
                out.insert(key.clone(), strip_secret_fields(val));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(strip_secret_fields).collect()),
        other => other.clone(),
    }
}

pub fn next_seoul_day_iso(now_ms: u64) -> String {
    const OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
    const DAY_MS: u64 = 86_400_000;
    let next_ms = ((now_ms.saturating_add(OFFSET_MS)) / DAY_MS + 1)
        .saturating_mul(DAY_MS)
        .saturating_sub(OFFSET_MS);
    format_iso8601_utc(next_ms)
}

pub async fn set_lock_timeout_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL)
        .await
        .map_err(map_prod_pg_error)
}

pub async fn acquire_advisory_xact_lock(
    tx: &Transaction<'_>,
    lock: (i32, i32),
) -> Result<(), PgRwError> {
    tx.query_one(sql::ADVISORY_XACT_LOCK_SQL, &[&lock.0, &lock.1])
        .await
        .map(|_| ())
        .map_err(map_prod_pg_error)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspacePolicyLimits {
    pub mode: String,
    pub revision: i64,
    pub team_workspace_enabled: bool,
    pub team_workspace_disabled_reason: Option<String>,
    pub owned_workspaces: i64,
    pub projects_per_workspace: i64,
    pub members_per_workspace: i64,
    pub daily_realtime_minutes: i64,
    pub daily_export_count: i64,
}

fn build_workspace_policy_limits(
    revision: i32,
    payload: Option<Value>,
    updated_at: String,
    now_ms: u64,
) -> Result<WorkspacePolicyLimits, PgRwError> {
    if revision < 0 {
        return Err(PgRwError::Unavailable(POLICY_NOT_READY_MSG.to_string()));
    }
    let Some(raw) = payload else {
        return Err(PgRwError::Unavailable(POLICY_NOT_READY_MSG.to_string()));
    };
    let draft = validate_operation_policy_draft(&raw)
        .map_err(|_| PgRwError::Unavailable(POLICY_NOT_READY_MSG.to_string()))?;
    let record = OperationPolicyStateRecord {
        revision: i64::from(revision),
        draft,
        updated_at,
    };
    let fp = runtime_license_fingerprint();
    let effective = resolve_operation_policy(&record, fp.as_deref(), now_ms);
    let feature = effective.pointer("/features/team-workspace");
    let enabled = feature
        .and_then(|v| v.get("enabled"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let reason = feature
        .and_then(|v| v.get("reason"))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let get_limit = |key: &str, fallback: i64| -> i64 {
        effective
            .pointer("/limits")
            .and_then(|v| v.get(key))
            .and_then(Value::as_i64)
            .unwrap_or(fallback)
    };
    Ok(WorkspacePolicyLimits {
        mode: effective
            .get("mode")
            .and_then(Value::as_str)
            .unwrap_or("free")
            .to_string(),
        revision: i64::from(revision),
        team_workspace_enabled: enabled,
        team_workspace_disabled_reason: reason,
        owned_workspaces: get_limit("ownedWorkspaces", FREE_OWNED_WORKSPACES),
        projects_per_workspace: get_limit("projectsPerWorkspace", FREE_PROJECTS_PER_WORKSPACE),
        members_per_workspace: get_limit("membersPerWorkspace", FREE_MEMBERS_PER_WORKSPACE),
        daily_realtime_minutes: get_limit("dailyRealtimeMinutes", FREE_DAILY_REALTIME_MINUTES),
        daily_export_count: get_limit("dailyExportCount", FREE_DAILY_EXPORT_COUNT),
    })
}

pub async fn load_workspace_policy_client(
    client: &PgRwClient<'_>,
    now_ms: u64,
) -> Result<WorkspacePolicyLimits, PgRwError> {
    let row = client
        .query_opt(sql::SELECT_OPERATION_POLICY_CLIENT_SQL, &[])
        .await
        .map_err(map_prod_pg_error)?
        .ok_or_else(|| PgRwError::Unavailable(POLICY_NOT_READY_MSG.to_string()))?;
    let revision: i32 = row.try_get(0).map_err(decode_err)?;
    let payload: Option<Value> = row.try_get(1).map_err(decode_err)?;
    let updated_at: String = row.try_get(2).map_err(decode_err)?;
    build_workspace_policy_limits(revision, payload, updated_at, now_ms)
}

pub async fn load_workspace_admission_policy_tx(
    tx: &Transaction<'_>,
    now_ms: u64,
) -> Result<WorkspacePolicyLimits, PgRwError> {
    let row = tx
        .query_opt(sql::SELECT_OPERATION_POLICY_FOR_SHARE_SQL, &[])
        .await
        .map_err(map_prod_pg_error)?
        .ok_or_else(|| PgRwError::Unavailable(POLICY_NOT_READY_MSG.to_string()))?;
    let revision: i32 = row.try_get(0).map_err(decode_err)?;
    let payload: Option<Value> = row.try_get(1).map_err(decode_err)?;
    let updated_at: String = row.try_get(2).map_err(decode_err)?;
    let limits = build_workspace_policy_limits(revision, payload, updated_at, now_ms)?;
    if !limits.team_workspace_enabled {
        return Err(PgRwError::Forbidden(
            limits
                .team_workspace_disabled_reason
                .unwrap_or_else(|| "운영 설정에서 비활성화되어 있어요.".to_string()),
        ));
    }
    Ok(limits)
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let normalized = sql_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase();
    for forbidden in [
        "CREATE TABLE",
        "CREATE INDEX",
        "CREATE UNIQUE INDEX",
        "CREATE TRIGGER",
        "CREATE CONSTRAINT TRIGGER",
        "CREATE OR REPLACE",
        "CREATE FUNCTION",
        "ALTER TABLE",
        "DROP TABLE",
        "DROP INDEX",
        "DROP TRIGGER",
        "DROP FUNCTION",
        "TRUNCATE ",
        "GRANT ",
        "REVOKE ",
        "ENABLE ROW LEVEL SECURITY",
        "DISABLE ROW LEVEL SECURITY",
        "FORCE ROW LEVEL SECURITY",
        "CREATE POLICY",
        "ALTER POLICY",
    ] {
        assert!(
            !normalized.contains(forbidden),
            "runtime DDL/RLS forbidden ({forbidden}): {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let normalized = sql_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase();
    for forbidden in [
        "FOR UPDATE",
        "FOR NO KEY UPDATE",
        "FOR SHARE",
        "FOR KEY SHARE",
        "PG_ADVISORY_XACT_LOCK",
        "PG_ADVISORY_LOCK",
        "LOCK TABLE",
    ] {
        assert!(
            !normalized.contains(forbidden),
            "read-path SQL must stay lock-free ({forbidden}): {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_no_token_hash_projection(sql_text: &str) {
    let lower = sql_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    if let Some(after_select) = lower.strip_prefix("select ") {
        let bytes = after_select.as_bytes();
        let mut depth = 0_usize;
        let mut from_idx = after_select.len();
        for i in 0..bytes.len() {
            match bytes[i] {
                b'(' => depth += 1,
                b')' => depth = depth.saturating_sub(1),
                _ if depth == 0 && after_select[i..].starts_with(" from ") => {
                    from_idx = i;
                    break;
                }
                _ => {}
            }
        }
        let proj = &after_select[..from_idx];
        for (col_idx, secret) in ["token_hash", "tokenhash", "tokendigest", "token_digest"].iter().enumerate() {
            assert!(
                !proj.contains(secret),
                "forbidden column #{col_idx} leaked in SELECT projection"
            );
        }
    }
    if let Some(idx) = lower.find(" returning ") {
        let ret = &lower[idx..];
        for (col_idx, secret) in ["token_hash", "tokenhash", "tokendigest", "token_digest"].iter().enumerate() {
            assert!(
                !ret.contains(secret),
                "forbidden column #{col_idx} leaked in RETURNING projection"
            );
        }
    }
}

#[cfg(test)]
pub fn assert_no_naive_timestamp_cast(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    assert!(
        !upper.contains("TIMEZONE('UTC', NOW())"),
        "naive UTC timezone('UTC', now()) forbidden on timestamptz tables: {sql_text}"
    );
    let bytes = upper.as_bytes();
    let mut pos = 0;
    while let Some(offset) = upper[pos..].find("::TIMESTAMP") {
        let after = pos + offset + "::TIMESTAMP".len();
        assert_eq!(
            bytes.get(after..after + 2),
            Some(b"TZ".as_slice()),
            "non-tz ::timestamp cast forbidden: {sql_text}"
        );
        pos = after;
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("TO_CHAR(") {
        let start = pos + offset + "TO_CHAR(".len();
        let mut depth = 1_usize;
        let mut idx = start;
        while idx < bytes.len() && depth > 0 {
            match bytes[idx] {
                b'(' => depth += 1,
                b')' => depth -= 1,
                _ => {}
            }
            idx += 1;
        }
        let body = &upper[start..idx.saturating_sub(1)];
        assert!(
            body.contains("AT TIME ZONE 'UTC'"),
            "to_char() on timestamptz must use AT TIME ZONE 'UTC': {sql_text}"
        );
        pos = idx;
    }
}

#[cfg(test)]
pub fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0);
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            if in_single && bytes.get(i + 1) == Some(&b'\'') {
                i += 2;
                continue;
            }
            in_single = !in_single;
            i += 1;
            continue;
        }
        if !in_single && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                found.insert(sql_text[start..end].parse::<usize>().unwrap());
                i = end;
                continue;
            }
        }
        i += 1;
    }
    let expected: std::collections::BTreeSet<usize> = (1..=expected_count).collect();
    assert_eq!(found, expected, "placeholder mismatch in SQL: {sql_text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn advisory_locks_and_error_mappings_match_migrations() {
        assert_eq!(ADV_LOCK_TEAM_WORKSPACE, (173_205, 1101));
        assert_eq!(ADV_LOCK_ORG, (173_205, 1102));
        assert_eq!(ADV_LOCK_ORG_WORLDVIEW, (173_205, 1103));
        assert_eq!(ADV_LOCK_STAGE_GATE, (173_205, 1110));

        assert_eq!(
            map_prod_sqlstate("23514", Some(TEAM_OWNER_TRIGGER_MARKER)),
            conflict_err(Some("workspace_owner_invariant"), TEAM_OWNER_INVARIANT_MSG, None)
        );
        assert_eq!(
            map_prod_sqlstate("23514", Some(ORG_OWNER_TRIGGER_MARKER)),
            conflict_err(Some("organization_owner_invariant"), ORG_OWNER_INVARIANT_MSG, None)
        );
        assert_eq!(
            map_prod_sqlstate("23514", Some("other check")),
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        );
        assert_eq!(
            map_prod_sqlstate("23505", None),
            conflict_err(None, CONFLICT_MSG, None)
        );
        assert_eq!(
            map_prod_sqlstate("42P01", None),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string())
        );
        assert_eq!(
            map_prod_sqlstate("55P03", None),
            PgRwError::Unavailable(BUSY_MSG.to_string())
        );
        assert_eq!(
            map_prod_sqlstate("08006", Some("postgres://secret")),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
        for msg in [
            ROW_DECODE_ERR_MSG,
            SCHEMA_UNAVAILABLE_MSG,
            BUSY_MSG,
            STORE_UNAVAILABLE_MSG,
            TEAM_OWNER_INVARIANT_MSG,
            ORG_OWNER_INVARIANT_MSG,
        ] {
            for leaked in ["postgres://", "SQLSTATE", "token_hash", "tokenHash", "DETAIL"] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
    }

    #[test]
    fn validators_and_secret_stripper_work() {
        assert_eq!(require_actor("  u-1  ").unwrap(), "u-1");
        assert!(matches!(require_actor(""), Err(PgRwError::Forbidden(_))));
        assert!(matches!(require_actor("u\0x"), Err(PgRwError::Forbidden(_))));
        assert!(is_valid_receipt_uuid("550e8400-e29b-41d4-a716-446655440000"));
        assert!(!is_valid_receipt_uuid("550e8400-e29b-91d4-a716-446655440000"));
        assert!(!is_valid_receipt_uuid("550e8400-e29b-41d4-c716-446655440000"));
        assert!(is_valid_fnv1a64_digest("fnv1a64:0123456789abcdef"));
        assert!(!is_valid_fnv1a64_digest("sha256:0123456789abcdef"));
        assert_eq!(normalize_email("  A@Example.COM ").unwrap(), "a@example.com");
        assert!(normalize_email("bad-email").is_err());
        assert_eq!(next_seoul_day_iso(0), "1970-01-01T15:00:00.000Z");

        let stripped = strip_secret_fields(&json!({
            "workspaceId": "ws-1",
            "token": "secret",
            "nested": { "tokenHash": "abc", "token_hash": "def", "tokenDigest": "ghi", "ok": 1 }
        }));
        assert_eq!(stripped, json!({ "workspaceId": "ws-1", "nested": { "ok": 1 } }));
    }

    #[test]
    fn sql_test_guards_catch_violations() {
        assert_no_runtime_ddl(LOCK_TIMEOUT_LOCAL_SQL);
        assert_lock_free_read_sql("SELECT id FROM public.production_project WHERE id = $1::text");
        assert_no_token_hash_projection(
            "SELECT id FROM public.production_team_invite WHERE token_hash = $1::text",
        );
        assert_no_naive_timestamp_cast(
            r#"SELECT to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM t"#,
        );
        assert_sequential_placeholders("SELECT $1::text, 'literal $99', $2::int4", 2);
    }
}
