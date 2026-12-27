#![forbid(unsafe_code)]
//! `membership_wallet` PostgreSQL 17 직접 읽기/쓰기 공통 기반 (0075/0077 최소권한 ACL, 자동 DDL 금지).
//! 전역 락 순서(교착 방지 정본):
//! `activity-credit-pool` -> `app-setting` -> `membership-credit` -> `membership-activity`
//! -> `wallet-reservation:<uid>:<asset>` (2인 잠금은 `(uid, asset)` 오름차순)
//! -> `wallet_account` (2인 잠금은 `userId` 오름차순) -> `wallet_reservation` -> `wallet_lot` (`id` 오름차순).

pub mod admin;
pub mod checkout;
pub mod ledger;
pub mod rewards;
pub mod sql;

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, utc_day_key};
use crate::pg_rw::{PgRwClient, PgRwError};
use crate::pg_tls::redact_pg_error_text;

pub const MONTHLY_ACTIVITY_CREDIT_POOL_CAP: u64 = 50_000;
pub const RESERVATION_TTL_MS: u64 = 600_000;
pub const POINT_EXPIRY_DAYS: u64 = 365;
pub const ACTIVITY_CREDIT_EXPIRY_DAYS: u64 = 90;
pub const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
pub const DAY_MS: u64 = 86_400_000;
pub const WAITLIST_CAP: usize = 500;
pub const REFERRAL_CLAIM_CAP: usize = 1_000;
pub const TEAM_QUOTA_CAP: usize = 500;

pub const PAID_OPERATIONS_SETTING_KEY: &str = "paid_operations_enabled";
pub const WAITLIST_SETTING_KEY: &str = "credit_waitlist_summary";
pub const REFERRAL_CLAIMS_SETTING_KEY: &str = "credit_referral_claims";
pub const TEAM_QUOTAS_SETTING_KEY: &str = "team_credit_subwallet_allocations";

pub const ALLOWED_LEDGER_ENTRY_TYPES: [&str; 9] = [
    "grant", "purchase", "reserve", "capture", "release", "refund", "expire", "adjustment",
    "reversal",
];
pub const ALLOWED_RESERVATION_STATUSES: [&str; 4] =
    ["reserved", "captured", "released", "expired"];

pub const STAFF_REQUIRED_MSG: &str = "관리자 권한이 필요해요.";
pub const ADMIN_REQUIRED_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
pub const PAID_OPS_STORE_UNAVAILABLE_MSG: &str = "유료 운영 설정 저장소에 연결할 수 없어요.";
pub const INVALID_INPUT_MSG: &str = "지갑 요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 최신 잔액을 확인한 뒤 다시 시도해 주세요.";

/// 롯 차감 우선순위 (10/15/20/30/40/100/900).
pub fn source_priority(source: &str) -> i32 {
    match source {
        "promotion" | "event" | "compensation" => 10,
        "refund" => 15,
        s if s.starts_with("activity:") => 20,
        "membership" => 30,
        "admin" => 40,
        "purchase" => 900,
        _ => 100,
    }
}

/// KST(`UTC+9`) 기준 월 주기 키(`YYYY-MM`).
pub fn kst_cycle_key(now_ms: u64) -> String {
    format_iso8601_utc(now_ms.saturating_add(KST_OFFSET_MS))[..7].to_string()
}

/// KST(`UTC+9`) 일자 경계 `(day_key, start_ms, end_ms)` (UTC epoch ms).
pub fn kst_day_bounds(now_ms: u64) -> (String, u64, u64) {
    let shifted = now_ms.saturating_add(KST_OFFSET_MS);
    let start_ms = ((shifted / DAY_MS) * DAY_MS).saturating_sub(KST_OFFSET_MS);
    (utc_day_key(shifted), start_ms, start_ms.saturating_add(DAY_MS))
}

/// KST(`UTC+9`) 월 경계 `(cycle_key, start_ms, end_ms)` (UTC epoch ms).
pub fn kst_month_bounds(now_ms: u64) -> (String, u64, u64) {
    let iso = format_iso8601_utc(now_ms.saturating_add(KST_OFFSET_MS));
    let year: i64 = iso[0..4].parse().unwrap_or(2026);
    let month: u32 = iso[5..7].parse().unwrap_or(1);
    let (next_year, next_month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    let start_ms = parse_iso8601_ms(&format!("{year:04}-{month:02}-01T00:00:00.000+09:00"))
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or(0);
    let end_ms = parse_iso8601_ms(&format!("{next_year:04}-{next_month:02}-01T00:00:00.000+09:00"))
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or_else(|| start_ms.saturating_add(31 * DAY_MS));
    (format!("{year:04}-{month:02}"), start_ms, end_ms)
}

/// KST(`UTC+9`) 익월 1일 00:00+09:00 UTC ISO-8601 문자열.
pub fn kst_month_end_iso(now_ms: u64) -> String {
    format_iso8601_utc(kst_month_bounds(now_ms).2)
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletBalance {
    pub available: u64,
    pub reserved: u64,
    pub lifetime_granted: u64,
    pub lifetime_spent: u64,
    pub by_source: BTreeMap<String, u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletReservationRecord {
    pub id: String,
    pub account_id: String,
    pub user_id: String,
    pub feature_key: Option<String>,
    pub requested_amount: u64,
    pub captured_amount: u64,
    pub idempotency_key: String,
    pub status: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantOutcome {
    pub granted: bool,
    pub lot_id: Option<String>,
    pub account_id: String,
    pub amount: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaidOpsState {
    pub paid_operations_enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamQuotaAllocation {
    pub allocation_id: String,
    pub owner_user_id: String,
    pub workspace_id: String,
    pub assistant_user_id: String,
    pub assistant_nickname: String,
    pub role_ko: String,
    pub limit_credits: u64,
    pub used_credits: u64,
    pub remaining_credits: u64,
    pub status: String,
    pub created_at: String,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletOverview {
    pub membership: Value,
    pub economy: Value,
    pub points: WalletBalance,
    pub studio_credits: WalletBalance,
    pub credit_cycle: Value,
    pub levels: Value,
    pub creator_progress: Value,
    pub recent_ledger: Vec<Value>,
}

pub fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

pub fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23505" => PgRwError::Conflict {
            code: None,
            message: CONFLICT_MSG.into(),
            details: None,
        },
        "23503" | "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

pub fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), redacted);
    }
    PgRwError::Unavailable(redacted)
}

pub fn validate_actor_id(actor_id: &str, forbidden_message: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || actor_id.contains('\0') {
        return Err(PgRwError::Forbidden(forbidden_message.into()));
    }
    Ok(trimmed.to_string())
}

/// `admin` 또는 `operator` 활성 계정 권한 검증 (`FOR SHARE` 잠금).
pub async fn require_staff_read_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = validate_actor_id(actor_id, STAFF_REQUIRED_MSG)?;
    let row = tx
        .query_opt(sql::CHECK_STAFF_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(STAFF_REQUIRED_MSG.into()))?;
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match role.as_deref() {
        Some(r @ ("admin" | "operator")) => Ok(r.to_string()),
        _ => Err(PgRwError::Forbidden(STAFF_REQUIRED_MSG.into())),
    }
}

/// 고위험 변경 전용 `admin` 단독 활성 계정 권한 검증 (`FOR SHARE` 잠금).
pub async fn require_admin_mutation_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    let actor = validate_actor_id(actor_id, ADMIN_REQUIRED_MSG)?;
    let row = tx
        .query_opt(sql::CHECK_ADMIN_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()))?;
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if role.as_deref() != Some("admin") {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

/// `app_setting.paid_operations_enabled` JSON 값 파싱 (`true` 또는 `{ enabled: true }`만 활성).
pub fn parse_paid_operations_value(raw: Option<&Value>) -> bool {
    match raw {
        Some(Value::Bool(enabled)) => *enabled,
        Some(Value::Object(obj)) => obj.get("enabled").and_then(Value::as_bool).unwrap_or(false),
        _ => false,
    }
}

/// 유료 운영 마스터 스위치 조회 (`require_readable=true`면 저장소 장애를 503으로 전파, `false`면 OFF 폴백).
pub async fn read_paid_operations_enabled(
    client: &PgRwClient<'_>,
    require_readable: bool,
) -> Result<bool, PgRwError> {
    let key = PAID_OPERATIONS_SETTING_KEY;
    match client.query_opt(sql::SELECT_APP_SETTING_SQL, &[&key]).await {
        Ok(Some(row)) => {
            let val: Option<Value> = row
                .try_get(0)
                .map_err(|_| PgRwError::Unavailable(PAID_OPS_STORE_UNAVAILABLE_MSG.into()))?;
            Ok(parse_paid_operations_value(val.as_ref()))
        }
        Ok(None) => Ok(false),
        Err(_) if require_readable => {
            Err(PgRwError::Unavailable(PAID_OPS_STORE_UNAVAILABLE_MSG.into()))
        }
        Err(_) => Ok(false),
    }
}

/// TS `logAuditAction` 패리티: 활성 `admin`/`operator`면 `admin_audit_logs`에 기록, 아니면 조용히 건너뜀.
pub async fn log_admin_audit_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: &Value,
) -> Result<bool, PgRwError> {
    let actor = actor_id.trim();
    if actor.is_empty() || actor_id.contains('\0') {
        return Ok(false);
    }
    let Some(row) = tx
        .query_opt(sql::SELECT_AUDIT_ACTOR_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Ok(false);
    };
    let admin_id: String = row.try_get(0).map_err(decode_err)?;
    let admin_email: Option<String> = row.try_get(1).map_err(decode_err)?;
    let audit_id = random_uuid_v4();
    tx.execute(
        sql::INSERT_ADMIN_AUDIT_LOG_SQL,
        &[&audit_id, &admin_id, &admin_email, &action, &target_type, &target_id, details],
    )
    .await
    .map_err(map_pg_error)?;
    Ok(true)
}

pub async fn read_app_setting_json_tx(
    tx: &Transaction<'_>,
    key: &str,
) -> Result<Option<Value>, PgRwError> {
    let row = tx
        .query_opt(sql::SELECT_APP_SETTING_SQL, &[&key])
        .await
        .map_err(map_pg_error)?;
    match row {
        Some(r) => r.try_get(0).map_err(decode_err),
        None => Ok(None),
    }
}

pub async fn write_app_setting_json_tx(
    tx: &Transaction<'_>,
    key: &str,
    value: &Value,
) -> Result<(), PgRwError> {
    tx.execute(sql::UPSERT_APP_SETTING_SQL, &[&key, value])
        .await
        .map_err(map_pg_error)?;
    Ok(())
}

/// 두 사용자 advisory lock 키 `(user_id, asset)`를 사전순 오름차순으로 정렬해 교착 상태를 방지한다.
pub(crate) fn sorted_wallet_lock_pair<'a>(
    a: (&'a str, &'a str),
    b: (&'a str, &'a str),
) -> [(&'a str, &'a str); 2] {
    if a <= b { [a, b] } else { [b, a] }
}

/// 두 사용자 ID를 사전순 오름차순으로 정렬해 `wallet_account` 잠금 순서를 고정한다.
pub(crate) fn sorted_user_id_pair<'a>(a: &'a str, b: &'a str) -> [&'a str; 2] {
    if a <= b { [a, b] } else { [b, a] }
}

/// 두 `(user_id, asset)`의 `wallet-reservation` advisory lock을 오름차순으로 획득한다(중복 1회).
pub(crate) async fn lock_wallet_reservation_pair_tx(
    tx: &Transaction<'_>,
    a: (&str, &str),
    b: (&str, &str),
) -> Result<(), PgRwError> {
    let [first, second] = sorted_wallet_lock_pair(a, b);
    tx.execute(sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&first.0, &first.1])
        .await
        .map_err(map_pg_error)?;
    if second != first {
        tx.execute(sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&second.0, &second.1])
            .await
            .map_err(map_pg_error)?;
    }
    Ok(())
}

/// 트랜잭션 advisory lock(`app-setting:<key>`)으로 `app_setting` JSONB 읽기-수정-쓰기를 직렬화한다.
pub async fn update_app_setting_json_tx<F>(
    tx: &Transaction<'_>,
    key: &str,
    updater: F,
) -> Result<Value, PgRwError>
where
    F: FnOnce(Option<Value>) -> Result<Value, PgRwError>,
{
    tx.execute(sql::ADVISORY_LOCK_APP_SETTING_SQL, &[&key])
        .await
        .map_err(map_pg_error)?;
    let current = read_app_setting_json_tx(tx, key).await?;
    let next = updater(current)?;
    write_app_setting_json_tx(tx, key, &next).await?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn verifies_priorities_kst_bounds_paid_ops_and_error_redaction() {
        assert_eq!(source_priority("promotion"), 10);
        assert_eq!(source_priority("event"), 10);
        assert_eq!(source_priority("compensation"), 10);
        assert_eq!(source_priority("refund"), 15);
        assert_eq!(source_priority("activity:creator.work.published"), 20);
        assert_eq!(source_priority("membership"), 30);
        assert_eq!(source_priority("admin"), 40);
        assert_eq!(source_priority("other"), 100);
        assert_eq!(source_priority("purchase"), 900);

        let dec_kst_midnight = parse_iso8601_ms("2026-12-31T15:00:00.000Z").unwrap() as u64;
        assert_eq!(kst_cycle_key(dec_kst_midnight), "2027-01");
        assert_eq!(
            kst_day_bounds(dec_kst_midnight),
            ("2027-01-01".into(), dec_kst_midnight, dec_kst_midnight + DAY_MS)
        );
        assert_eq!(kst_month_end_iso(dec_kst_midnight), "2027-01-31T15:00:00.000Z");

        assert!(!parse_paid_operations_value(None));
        assert!(parse_paid_operations_value(Some(&json!(true))));
        assert!(parse_paid_operations_value(Some(&json!({ "enabled": true }))));
        assert!(!parse_paid_operations_value(Some(&json!({ "enabled": false }))));
        assert!(!parse_paid_operations_value(Some(&json!({ "enabled": "true" }))));

        assert!(matches!(map_pg_sqlstate("23505", "dup".into()), PgRwError::Conflict { .. }));
        assert!(matches!(map_pg_sqlstate("23514", "chk".into()), PgRwError::BadRequest(_)));
        let redacted = redact_pg_error_text(concat!("postgres", "://", "u:s3cr3t@127.0.0.1:5432/db"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3t")));
        assert!(!ALLOWED_LEDGER_ENTRY_TYPES.contains(&"debt_offset"));
        assert!(!ALLOWED_LEDGER_ENTRY_TYPES.contains(&"clawback"));
        assert_eq!(
            sorted_wallet_lock_pair(("u-z", "studio_credit"), ("u-a", "studio_credit")),
            [("u-a", "studio_credit"), ("u-z", "studio_credit")]
        );
        assert_eq!(
            sorted_wallet_lock_pair(("u-1", "studio_credit"), ("u-1", "reward_point")),
            [("u-1", "reward_point"), ("u-1", "studio_credit")]
        );
        assert_eq!(sorted_user_id_pair("seller-z", "buyer-a"), ["buyer-a", "seller-z"]);
        assert_eq!(sorted_user_id_pair("buyer-a", "seller-z"), ["buyer-a", "seller-z"]);
    }
}
