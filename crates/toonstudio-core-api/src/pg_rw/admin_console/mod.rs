#![forbid(unsafe_code)]
//! 관리자 콘솔(`/api/admin/*`) PostgreSQL 17 직접 읽기/쓰기 공용 기반.
//!
//! - `0043` 관리자 테이블(`admin_audit_logs`, `admin_banned_words`, `admin_promos`,
//!   `admin_announcements`, `admin_security_policies`, `admin_content_reports`)과
//!   기본 테이블(`app_setting`, `monetization_plan`, `creator_campaign`, `revenue_ledger`,
//!   `"user"`, `account_merge`, `fan_post*`, `review*`, `rating`, `collection`)의 시각 컬럼은
//!   모두 naive UTC `timestamp without time zone`이다.
//!   쓰기는 `timezone('UTC', now())` / `(NULLIF($n::text, '')::timestamptz AT TIME ZONE 'UTC')`,
//!   읽기는 `AT TIME ZONE` 없는 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`만 사용한다.
//! - `0097`(`admin_member_test_accounts`), `0125`(`admin_cloud_workboard*`),
//!   `0126`(`admin_ai_operations_*`)는 `timestamptz`이므로 `now()` / `AT TIME ZONE 'UTC'`를 쓴다.
//! - `with_query_client` 경로는 비잠금(`FOR SHARE`/`FOR UPDATE` 0건), 변경 경로는 `with_rw_tx`에서
//!   `FOR SHARE`로 활성 권한을 재검증한다.
//! - 자동 DDL 금지. 비밀번호 해시·OAuth 토큰·세션 토큰·토큰 해시·DSN·SQLSTATE를 반환하지 않는다.

pub mod moderation_reports;
pub mod ops;
pub mod plans_revenue_campaigns;
pub mod promos_announcements_security;
pub mod sql;
pub mod traffic_boards;
pub mod users;

use deadpool_postgres::Transaction;
use serde_json::Value;
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::{PgRwClient, PgRwError};

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const AI_OPS_LOGIN_REQUIRED_MSG: &str = "관리자 로그인이 필요해요.";
pub const USER_VERIFY_FAILED_MSG: &str = "사용자 정보를 확인할 수 없어요.";
pub const INACTIVE_ACCOUNT_MSG: &str = "비활성 계정은 관리자 권한을 사용할 수 없어요.";
pub const STAFF_ONLY_MSG: &str = "관리자 전용 페이지예요.";
pub const ADMIN_MUTATION_ONLY_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
pub const MEMBER_MUTATION_ONLY_MSG: &str = "회원 권한과 계정 상태는 관리자만 변경할 수 있어요.";
pub const CLOUD_WORKBOARD_ADMIN_MSG: &str =
    "활성 관리자 계정만 개인 작업 보드를 사용할 수 있어요.";
pub const AI_OPS_READ_DENIED_MSG: &str = "관리자 권한을 확인할 수 없어요.";
pub const AI_OPS_WRITE_DENIED_MSG: &str = "운영 보드 수정은 관리자만 할 수 있어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "관리자 데이터 준비가 완료되지 않았어요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "관리자 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "admin row decode error";
pub const DEFAULT_CURRENCY: &str = "KRW";
pub const DAY_MS: u64 = 24 * 60 * 60 * 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdminAccessTier {
    Staff,
    AdminMutation,
    MemberMutationAdmin,
    CloudWorkboardAdmin,
    AiOpsRead,
    AiOpsWrite,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdminActor {
    pub id: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub role: String,
    pub session_version: i32,
}

pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(code: Option<&str>, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: code.map(str::to_string),
        message: message.to_string(),
        details: None,
    }
}

pub fn is_missing_table_error(err: &tokio_postgres::Error) -> bool {
    err.as_db_error()
        .is_some_and(|db_err| db_err.code().code() == "42P01")
}

pub fn map_admin_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => conflict_err(None, CONFLICT_MSG),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·SQLSTATE·원시 컬럼/제약 상세를 제거해 고정 문구로 변환한다.
pub fn map_admin_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_admin_sqlstate(db_err.code().code()),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn normalize_role(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" => "admin",
        "operator" => "operator",
        "creator" => "creator",
        _ => "user",
    }
}

pub fn parse_role_strict(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" => Some("admin"),
        "operator" => Some("operator"),
        "creator" => Some("creator"),
        "user" => Some("user"),
        _ => None,
    }
}

pub fn normalize_member_status(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "suspended" => "suspended",
        "deleted" => "deleted",
        "merged" => "merged",
        _ => "active",
    }
}

pub fn parse_member_status(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "active" => Some("active"),
        "suspended" => Some("suspended"),
        "deleted" => Some("deleted"),
        "merged" => Some("merged"),
        _ => None,
    }
}

pub fn parse_revenue_status(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "pending" => Some("pending"),
        "approved" => Some("approved"),
        "paid" => Some("paid"),
        "rejected" => Some("rejected"),
        "revoked" => Some("revoked"),
        _ => None,
    }
}

pub fn revenue_status_label(status: &str) -> &'static str {
    match status {
        "pending" => "대기",
        "approved" => "승인",
        "paid" => "지급",
        "rejected" => "거절",
        _ => "회수",
    }
}

pub fn can_transition_revenue_status(current: &str, next: &str) -> bool {
    if current == next {
        return true;
    }
    matches!(
        (current, next),
        ("pending", "approved" | "rejected")
            | ("approved", "paid" | "rejected" | "revoked")
            | ("paid", "revoked")
    )
}

fn anon_forbidden_msg(tier: AdminAccessTier) -> &'static str {
    match tier {
        AdminAccessTier::AiOpsRead | AdminAccessTier::AiOpsWrite => AI_OPS_LOGIN_REQUIRED_MSG,
        _ => LOGIN_REQUIRED_MSG,
    }
}

fn validate_actor_id(actor_id: &str, tier: AdminAccessTier) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if actor_id.contains('\0') || trimmed.is_empty() || trimmed.len() > 256 {
        return Err(PgRwError::Forbidden(anon_forbidden_msg(tier).to_string()));
    }
    Ok(trimmed.to_string())
}

fn evaluate_actor_row(row: Option<Row>, tier: AdminAccessTier) -> Result<AdminActor, PgRwError> {
    let Some(row) = row else {
        let msg = match tier {
            AdminAccessTier::CloudWorkboardAdmin => CLOUD_WORKBOARD_ADMIN_MSG,
            AdminAccessTier::AiOpsRead => AI_OPS_READ_DENIED_MSG,
            AdminAccessTier::AiOpsWrite => AI_OPS_WRITE_DENIED_MSG,
            _ => USER_VERIFY_FAILED_MSG,
        };
        return Err(PgRwError::Forbidden(msg.to_string()));
    };

    let id: String = row.try_get(0).map_err(decode_err)?;
    let name: Option<String> = row.try_get(1).map_err(decode_err)?;
    let email: Option<String> = row.try_get(2).map_err(decode_err)?;
    let raw_role: Option<String> = row.try_get(3).map_err(decode_err)?;
    let raw_status: Option<String> = row.try_get(4).map_err(decode_err)?;
    let merged_into: Option<String> = row.try_get(5).map_err(decode_err)?;
    let session_version: i32 = row.try_get::<_, Option<i32>>(6).map_err(decode_err)?.unwrap_or(1).max(1);

    let effective_status = if merged_into.is_some() {
        "merged"
    } else {
        normalize_member_status(raw_status.as_deref().unwrap_or("active"))
    };
    if effective_status != "active" {
        let msg = match tier {
            AdminAccessTier::CloudWorkboardAdmin => CLOUD_WORKBOARD_ADMIN_MSG,
            AdminAccessTier::AiOpsRead => AI_OPS_READ_DENIED_MSG,
            AdminAccessTier::AiOpsWrite => AI_OPS_WRITE_DENIED_MSG,
            _ => INACTIVE_ACCOUNT_MSG,
        };
        return Err(PgRwError::Forbidden(msg.to_string()));
    }

    let role = normalize_role(raw_role.as_deref().unwrap_or("user"));
    let is_staff = matches!(role, "admin" | "operator");
    let is_admin = role == "admin";

    match tier {
        AdminAccessTier::Staff if !is_staff => {
            return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.to_string()));
        }
        AdminAccessTier::AdminMutation => {
            if !is_staff {
                return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.to_string()));
            }
            if !is_admin {
                return Err(PgRwError::Forbidden(ADMIN_MUTATION_ONLY_MSG.to_string()));
            }
        }
        AdminAccessTier::MemberMutationAdmin => {
            if !is_staff {
                return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.to_string()));
            }
            if !is_admin {
                return Err(PgRwError::Forbidden(MEMBER_MUTATION_ONLY_MSG.to_string()));
            }
        }
        AdminAccessTier::CloudWorkboardAdmin if !is_admin => {
            return Err(PgRwError::Forbidden(CLOUD_WORKBOARD_ADMIN_MSG.to_string()));
        }
        AdminAccessTier::AiOpsRead if !is_staff => {
            return Err(PgRwError::Forbidden(AI_OPS_READ_DENIED_MSG.to_string()));
        }
        AdminAccessTier::AiOpsWrite if !is_admin => {
            return Err(PgRwError::Forbidden(AI_OPS_WRITE_DENIED_MSG.to_string()));
        }
        _ => {}
    }

    Ok(AdminActor {
        id,
        name,
        email: email.filter(|e| !e.is_empty()),
        role: role.to_string(),
        session_version,
    })
}

/// 읽기 전용 경로(`with_query_client`)에서 행 잠금 없이 활성 스태프(`admin`/`operator`)를 검증한다.
pub async fn require_staff_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<AdminActor, PgRwError> {
    require_actor_client_with_tier(client, actor_id, AdminAccessTier::Staff).await
}

/// 읽기 전용 경로(`with_query_client`)에서 행 잠금 없이 지정 권한 등급을 검증한다.
pub async fn require_actor_client_with_tier(
    client: &PgRwClient<'_>,
    actor_id: &str,
    tier: AdminAccessTier,
) -> Result<AdminActor, PgRwError> {
    let uid = validate_actor_id(actor_id, tier)?;
    let row = client
        .query_opt(sql::SELECT_ACTIVE_USER_AUTH_CLIENT_SQL, &[&uid])
        .await
        .map_err(map_admin_pg_error)?;
    evaluate_actor_row(row, tier)
}

/// 쓰기 트랜잭션 내부에서 활성 스태프(`admin`/`operator`)를 `FOR SHARE`로 재검증한다.
pub async fn require_staff_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<AdminActor, PgRwError> {
    require_admin_tx(tx, actor_id, AdminAccessTier::Staff).await
}

/// 쓰기 트랜잭션 내부에서 지정 관리자 권한 등급을 `FOR SHARE`로 재검증한다.
pub async fn require_admin_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    tier: AdminAccessTier,
) -> Result<AdminActor, PgRwError> {
    let uid = validate_actor_id(actor_id, tier)?;
    let row = tx
        .query_opt(sql::SELECT_ACTIVE_USER_AUTH_FOR_SHARE_SQL, &[&uid])
        .await
        .map_err(map_admin_pg_error)?;
    evaluate_actor_row(row, tier)
}

/// `public.admin_audit_logs`에 naive UTC(`timezone('UTC', now())`) 시각으로 감사 행을 기록한다.
pub async fn append_audit_utc_tx(
    tx: &Transaction<'_>,
    actor: &AdminActor,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: &Value,
) -> Result<String, PgRwError> {
    let id = random_uuid_v4();
    let email = actor.email.as_deref();
    tx.execute(
        sql::INSERT_ADMIN_AUDIT_LOG_UTC_SQL,
        &[&id, &actor.id, &email, &action, &target_type, &target_id, details],
    )
    .await
    .map_err(map_admin_pg_error)?;
    Ok(id)
}

/// 스프레드시트 수식 주입(`=`, `+`, `-`, `@`, 선행 제어문자)을 중화하고 RFC 4180 큰따옴표로 감싼다.
pub fn spreadsheet_safe_csv_cell(raw: &str) -> String {
    let starts_ctrl = raw.starts_with(['\t', '\r', '\n']);
    let first_non_ws = raw
        .chars()
        .find(|ch| !ch.is_whitespace() && *ch != '\u{FEFF}');
    let needs_prefix = starts_ctrl || matches!(first_non_ws, Some('=' | '+' | '-' | '@'));
    let escaped = raw.replace('"', "\"\"");
    if needs_prefix {
        format!("\"'{escaped}\"")
    } else {
        format!("\"{escaped}\"")
    }
}

pub fn escape_like_pattern(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn normalize_like_filter(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return None;
    }
    Some(format!("%{}%", escape_like_pattern(&trimmed.to_lowercase())))
}

pub fn parse_bounded_string(raw: Option<&str>, fallback: &str, max_chars: usize) -> String {
    let Some(s) = raw else {
        return fallback.to_string();
    };
    if s.contains('\0') {
        return fallback.to_string();
    }
    let trimmed = s.trim();
    if trimmed.chars().count() <= max_chars {
        trimmed.to_string()
    } else {
        trimmed.chars().take(max_chars).collect()
    }
}

pub fn parse_value_string_bounded(val: Option<&Value>, fallback: &str, max_chars: usize) -> String {
    parse_bounded_string(val.and_then(Value::as_str), fallback, max_chars)
}

pub fn parse_bool_lenient(val: Option<&Value>, fallback: bool) -> bool {
    match val {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1) || n.as_f64() == Some(1.0),
        Some(Value::String(s)) => matches!(
            s.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "on" | "yes" | "y"
        ),
        _ => fallback,
    }
}

pub fn parse_bool_opt_str(raw: Option<&str>) -> Option<bool> {
    match raw?.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "on" | "yes" | "y" => Some(true),
        "0" | "false" | "off" | "no" | "n" => Some(false),
        _ => None,
    }
}

pub fn parse_positive_i64(val: Option<&Value>, fallback: i64, min: i64, max: i64) -> i64 {
    let parsed = match val {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    };
    let Some(num) = parsed.filter(|n| n.is_finite()) else {
        return fallback;
    };
    let floored = num.floor() as i64;
    if (min..=max).contains(&floored) {
        floored
    } else {
        fallback
    }
}

pub fn parse_clamped_usize(raw: Option<&str>, fallback: usize, min: usize, max: usize) -> usize {
    let Some(s) = raw else {
        return fallback;
    };
    let Ok(parsed) = s.trim().parse::<f64>() else {
        return fallback;
    };
    if !parsed.is_finite() {
        return fallback;
    }
    let floored = parsed.floor();
    if floored < min as f64 || floored > max as f64 {
        fallback
    } else {
        floored as usize
    }
}

pub fn parse_optional_iso_utc(raw: Option<&str>, err_msg: &str) -> Result<Option<String>, PgRwError> {
    let Some(text) = raw else {
        return Ok(None);
    };
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let ms = parse_iso8601_ms(trimmed)
        .filter(|&v| v > 0)
        .ok_or_else(|| PgRwError::BadRequest(err_msg.to_string()))?;
    let u_ms = u64::try_from(ms).map_err(|_| PgRwError::BadRequest(err_msg.to_string()))?;
    Ok(Some(format_iso8601_utc(u_ms)))
}

pub fn parse_optional_timestamp_value_utc(
    val: Option<&Value>,
    err_msg: &str,
) -> Result<Option<(i64, String)>, PgRwError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => {
            let f = n
                .as_f64()
                .filter(|x| x.is_finite())
                .ok_or_else(|| PgRwError::BadRequest(err_msg.to_string()))?;
            let ms = f.floor() as i64;
            let u_ms = u64::try_from(ms).map_err(|_| PgRwError::BadRequest(err_msg.to_string()))?;
            Ok(Some((ms, format_iso8601_utc(u_ms))))
        }
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return Ok(None);
            }
            let ms = parse_iso8601_ms(trimmed)
                .ok_or_else(|| PgRwError::BadRequest(err_msg.to_string()))?;
            let u_ms = u64::try_from(ms).map_err(|_| PgRwError::BadRequest(err_msg.to_string()))?;
            Ok(Some((ms, format_iso8601_utc(u_ms))))
        }
        _ => Err(PgRwError::BadRequest(err_msg.to_string())),
    }
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(!upper.contains(kw), "unexpected DDL keyword {kw} in SQL: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "FOR SHARE",
        "FOR UPDATE",
        "FOR NO KEY UPDATE",
        "FOR KEY SHARE",
        "PG_ADVISORY_",
        "INSERT ",
        "UPDATE ",
        "DELETE ",
    ] {
        assert!(!upper.contains(kw), "unexpected lock/write keyword {kw} in RO SQL: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_naive_utc_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "CLOCK_TIMESTAMP(",
        "LOCALTIMESTAMP",
        "CURRENT_TIMESTAMP",
        "TIMESTAMP WITHOUT TIME ZONE",
    ] {
        assert!(!upper.contains(kw), "unexpected timestamp expr {kw} in naive UTC SQL: {sql_text}");
    }
    let bytes = upper.as_bytes();
    let mut pos = 0;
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
            !body.contains("AT TIME ZONE"),
            "double-shifted naive UTC read inside to_char(): {sql_text}"
        );
        pos = idx;
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("NOW()") {
        let abs = pos + offset;
        let prefix = upper[..abs].trim_end();
        assert!(
            prefix.ends_with("TIMEZONE('UTC',") || prefix.ends_with("TIMEZONE('UTC', "),
            "bare now() in naive UTC SQL (must use timezone('UTC', now())): {sql_text}"
        );
        pos = abs + "NOW()".len();
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("::TIMESTAMP") {
        let after = pos + offset + "::TIMESTAMP".len();
        assert_eq!(
            bytes.get(after..after + 2),
            Some(b"TZ".as_slice()),
            "unexpected non-tz ::timestamp cast in SQL: {sql_text}"
        );
        pos = after;
    }
}

#[cfg(test)]
pub fn assert_timestamptz_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    assert!(
        !upper.contains("TIMEZONE('UTC', NOW())"),
        "timestamptz SQL must use now(), not timezone('UTC', now()): {sql_text}"
    );
    let bytes = upper.as_bytes();
    let mut pos = 0;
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
            "timestamptz read inside to_char() must use AT TIME ZONE 'UTC': {sql_text}"
        );
        pos = idx;
    }
}

#[cfg(test)]
pub fn assert_no_secret_projection(sql_text: &str) {
    let lower = sql_text.to_ascii_lowercase();
    let forbidden = [
        "passwordhash",
        "password_hash",
        "refresh_token",
        "access_token",
        "id_token",
        "sessiontoken",
        "session_token",
        "session_state",
        "tokenhash",
        "token_hash",
        "postgres://",
        "sqlstate",
    ];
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
        for (idx, secret) in forbidden.iter().enumerate() {
            assert!(!proj.contains(secret), "forbidden column #{idx} leaked in SELECT");
        }
    }
    if let Some(idx) = lower.find(" returning ") {
        let proj = &lower[idx..];
        for (col_idx, secret) in forbidden.iter().enumerate() {
            assert!(!proj.contains(secret), "forbidden column #{col_idx} leaked in RETURNING");
        }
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
                found.insert(sql_text[start..end].parse::<usize>().expect("placeholder"));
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
    fn csv_neutralization_and_error_redaction_hold() {
        assert_eq!(spreadsheet_safe_csv_cell("=SUM(A1:A2)"), "\"'=SUM(A1:A2)\"");
        assert_eq!(spreadsheet_safe_csv_cell(" +cmd"), "\"' +cmd\"");
        assert_eq!(spreadsheet_safe_csv_cell("\u{FEFF}@evil"), "\"'\u{FEFF}@evil\"");
        assert_eq!(spreadsheet_safe_csv_cell("\t1+1"), "\"'\t1+1\"");
        assert_eq!(spreadsheet_safe_csv_cell("\r\n-1"), "\"'\r\n-1\"");
        assert_eq!(spreadsheet_safe_csv_cell("a\"b"), "\"a\"\"b\"");
        assert_eq!(spreadsheet_safe_csv_cell("hello"), "\"hello\"");

        assert_eq!(map_admin_sqlstate("23505"), conflict_err(None, CONFLICT_MSG));
        assert_eq!(
            map_admin_sqlstate("22P02"),
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        );
        assert_eq!(
            map_admin_sqlstate("42P01"),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string())
        );
        assert_eq!(
            map_admin_sqlstate("08006"),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
        for msg in [
            ROW_DECODE_ERR_MSG,
            SCHEMA_UNAVAILABLE_MSG,
            STORE_UNAVAILABLE_MSG,
            INVALID_INPUT_MSG,
            CONFLICT_MSG,
        ] {
            for leaked in ["postgres://", "SQLSTATE", "passwordHash", "sessionToken", "DETAIL"] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
    }

    #[test]
    fn parsers_and_transitions_validate_strictly() {
        assert_eq!(escape_like_pattern(r"a%b_c\d"), r"a\%b\_c\\d");
        assert_eq!(normalize_like_filter(Some("  ")), None);
        assert_eq!(normalize_like_filter(Some("ab\0c")), None);
        assert_eq!(normalize_like_filter(Some(" A_B ")), Some(r"%a\_b%".to_string()));
        assert_eq!(parse_role_strict("ADMIN"), Some("admin"));
        assert_eq!(parse_role_strict("owner"), None);
        assert_eq!(parse_member_status("suspended"), Some("suspended"));
        assert_eq!(parse_member_status("banned"), None);
        assert!(can_transition_revenue_status("pending", "approved"));
        assert!(can_transition_revenue_status("approved", "paid"));
        assert!(can_transition_revenue_status("paid", "revoked"));
        assert!(!can_transition_revenue_status("pending", "paid"));
        assert!(!can_transition_revenue_status("rejected", "paid"));
        assert!(parse_optional_iso_utc(Some("not-a-date"), "bad").is_err());
        assert_eq!(
            parse_optional_iso_utc(Some("2026-12-27T09:00:00+09:00"), "bad")
                .unwrap()
                .as_deref(),
            Some("2026-12-27T00:00:00.000Z")
        );
    }
}
