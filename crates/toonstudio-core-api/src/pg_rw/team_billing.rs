#![forbid(unsafe_code)]
//! `team-subscription-billing` PostgreSQL 17 직접 읽기/쓰기 저장소 (`0136`/`0137`/`0109`, 자동 DDL 금지).
//! - 사업자 등록 전이라 실제 Toss 결제는 보류(parked) 상태이며 7개 라우트는 수동 장부(`method = 'ledger'`)만 다룬다.
//! - 외부 Toss 정기결제가 필요한 경로는 이 모듈에 없으며, 미연결 상태에서는 `503 Unavailable`로 fail-closed 해야 한다.
//! - `"billingKey"`는 어떤 `SELECT`·응답 JSON에도 노출하지 않고 쓰기 시 항상 `NULL`로 초기화한다.
//! - 요금 모드(`billingMode`)는 `public.app_setting` (`key = 'config'`)만 읽는다(`paid_operations_enabled` 미참조).
//! - 타임스탬프: `team_subscription*` 시각 컬럼은 모두 `timestamptz`(`AT TIME ZONE 'UTC'`).
//!   `app_setting.updatedAt`·`"user"."createdAt"`(naive `timestamp`)은 조회하지 않는다.
//! - `with_query_client` 경로는 `READ ONLY` 풀러 호환을 위해 `FOR SHARE`를 사용하지 않는다.

use deadpool_postgres::Transaction;
use serde::Serialize;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, next_month_ms, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::membership_wallet::{map_pg_sqlstate, sql as wallet_sql, validate_actor_id, DAY_MS};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const TEAM_LEDGER_ORDER_NAME: &str = "ToonStudio 팀 요금제 월 이용료(장부)";
const TEAM_LEDGER_ORDER_PREFIX: &str = "TS_TEAM_LEDGER_";
const MAX_DUNNING_ATTEMPTS: i32 = 3;
const DEFAULT_CHARGES_LIMIT: i64 = 50;
const MAX_CHARGES_LIMIT: i64 = 50;
const MAX_STUDIO_SEATS: i32 = 100;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요합니다.";
const INVALID_ORG_MSG: &str = "조직 ID를 확인해 주세요.";
const ORG_NOT_FOUND_MSG: &str = "접근 가능한 조직이 없습니다.";
const BILLING_ADMIN_REQUIRED_MSG: &str = "팀 구독 변경은 조직 소유자나 관리자만 할 수 있어요.";
const INVALID_TIER_MSG: &str = "요금제를 확인해 주세요.";
const INVALID_STATUS_MSG: &str = "정산 상태를 확인해 주세요.";
const SUB_NOT_FOUND_MSG: &str = "팀 구독이 없어요. 먼저 요금제를 선택해 주세요.";
const CANCEL_NOT_FOUND_MSG: &str = "팀 구독이 없어요.";
const CANCELLED_STATUS_ERR_MSG: &str = "해지된 구독은 상태를 바꿀 수 없어요.";
const FREE_MODE_CHARGE_ERR_MSG: &str = "무료 모드에서는 청구 기록을 만들지 않아요.";
const CANCELLED_CHARGE_ERR_MSG: &str = "해지된 구독은 청구 기록을 만들 수 없어요.";
const SUSPENDED_CHARGE_ERR_MSG: &str = "중단된 구독은 상태를 활성으로 바꾼 뒤 청구 기록을 만들어 주세요.";
const DB_REQUEST_ERR_MSG: &str = "데이터베이스 요청을 처리하지 못했어요.";
const DB_UNAVAILABLE_ERR_MSG: &str = "데이터베이스 연결을 사용할 수 없어요.";
const DB_DECODE_ERR_MSG: &str = "데이터베이스 응답 형식을 읽지 못했어요.";
const TOSS_UNWIRED_MSG: &str = "외부 정기결제 연동이 아직 연결되지 않았어요.";

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionTier {
    pub id: &'static str,
    pub name: &'static str,
    pub monthly_price_krw: i32,
    pub storage_gb: Option<u32>,
    pub seat_cap: Option<i32>,
}

pub const SUBSCRIPTION_TIERS: [SubscriptionTier; 4] = [
    SubscriptionTier { id: "personal", name: "개인 구독", monthly_price_krw: 9_900, storage_gb: Some(20), seat_cap: Some(1) },
    SubscriptionTier { id: "team5", name: "팀 5석", monthly_price_krw: 29_000, storage_gb: Some(80), seat_cap: Some(5) },
    SubscriptionTier { id: "team15", name: "팀 15석", monthly_price_krw: 79_000, storage_gb: Some(250), seat_cap: Some(15) },
    SubscriptionTier { id: "studio", name: "제작사", monthly_price_krw: 990_000, storage_gb: None, seat_cap: None },
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DoneTeamChargeRecord {
    pub organization_id: String,
    pub order_id: String,
    pub order_name: String,
    pub amount_krw: i64,
    pub method: String,
    pub approved_at_ms: Option<u64>,
}

#[derive(Debug, Clone)]
struct SubscriptionRow {
    status: String,
    tier_id: Option<String>,
    seat_count: i32,
    monthly_amount_krw: i32,
    failed_attempts: i32,
    next_billing_at: Option<String>,
    next_retry_at: Option<String>,
    last_charge_at: Option<String>,
    cancelled_at: Option<String>,
}

#[derive(Debug, Clone)]
struct ChargeRow {
    order_id: String,
    order_name: String,
    amount: i32,
    currency: String,
    status: String,
    payment_key: Option<String>,
    method: String,
    receipt_url: String,
    failure_code: String,
    approved_at: Option<String>,
    refunded_at: Option<String>,
    created_at: String,
}

// 읽기 전용 (`with_query_client`, `FOR SHARE` 미사용).
const SELECT_ORG_MEMBER_ROLE_RO_SQL: &str = r#"SELECT role::text FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text LIMIT 1"#;
// 쓰기 전용 잠금 순서: user(FOR SHARE) -> org_member(FOR SHARE) -> advisory_lock -> app_setting -> team_subscription(FOR UPDATE) -> charge(INSERT).
const CHECK_ACTIVE_USER_FOR_SHARE_SQL: &str = r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL: &str = r#"SELECT role::text FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text FOR SHARE"#;
const ADVISORY_LOCK_TEAM_SUB_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('team-subscription:' || $1::text, 0))"#;
const SELECT_SUBSCRIPTION_SQL: &str = r#"SELECT status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.team_subscription WHERE "organizationId" = $1::text LIMIT 1"#;
const LOCK_SUBSCRIPTION_SQL: &str = r#"SELECT status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.team_subscription WHERE "organizationId" = $1::text FOR UPDATE"#;
const UPSERT_SUBSCRIPTION_TIER_SQL: &str = r#"INSERT INTO public.team_subscription ("organizationId", "customerKey", "billingKey", status, "tierId", "seatCount", "monthlyAmountKrw", "failedAttempts", "nextBillingAt", "nextRetryAt", "cancelledAt", "createdAt", "updatedAt")
VALUES ($1::text, $1::text, NULL, 'active', $2::text, $3::int4, $4::int4, 0, $5::text::timestamptz, NULL, NULL, $6::text::timestamptz, $6::text::timestamptz)
ON CONFLICT ("organizationId") DO UPDATE SET "customerKey" = EXCLUDED."customerKey", "billingKey" = NULL, status = 'active', "tierId" = EXCLUDED."tierId", "seatCount" = EXCLUDED."seatCount", "monthlyAmountKrw" = EXCLUDED."monthlyAmountKrw", "failedAttempts" = 0, "nextBillingAt" = EXCLUDED."nextBillingAt", "nextRetryAt" = NULL, "cancelledAt" = NULL, "updatedAt" = EXCLUDED."updatedAt"
RETURNING status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_SUBSCRIPTION_AFTER_CHARGE_SQL: &str = r#"UPDATE public.team_subscription SET status = 'active', "failedAttempts" = 0, "nextBillingAt" = $2::text::timestamptz, "nextRetryAt" = NULL, "lastChargeAt" = $3::text::timestamptz, "updatedAt" = $3::text::timestamptz WHERE "organizationId" = $1::text
RETURNING status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_SUBSCRIPTION_STATUS_SQL: &str = r#"UPDATE public.team_subscription SET status = $2::text, "failedAttempts" = $3::int4, "nextRetryAt" = $4::text::timestamptz, "updatedAt" = $5::text::timestamptz WHERE "organizationId" = $1::text
RETURNING status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const CANCEL_SUBSCRIPTION_SQL: &str = r#"UPDATE public.team_subscription SET "billingKey" = NULL, status = 'cancelled', "nextBillingAt" = NULL, "nextRetryAt" = NULL, "cancelledAt" = $2::text::timestamptz, "updatedAt" = $2::text::timestamptz WHERE "organizationId" = $1::text
RETURNING status::text, "tierId"::text, "seatCount"::int4, "monthlyAmountKrw"::int4, "failedAttempts"::int4, to_char(("nextBillingAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("nextRetryAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastChargeAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_LEDGER_CHARGE_SQL: &str = r#"INSERT INTO public.team_subscription_charge (id, "organizationId", "orderId", "orderName", amount, currency, status, "paymentKey", method, "receiptUrl", "failureCode", "cancelReason", "cancelIdempotencyKey", "approvedAt", "refundedAt", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, 'KRW', 'DONE', NULL, 'ledger', '', '', '', NULL, $6::text::timestamptz, NULL, $6::text::timestamptz, $6::text::timestamptz)
RETURNING "orderId"::text, "orderName"::text, amount::int4, currency::text, status::text, "paymentKey"::text, method::text, "receiptUrl"::text, "failureCode"::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("refundedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_CHARGES_SQL: &str = r#"SELECT "orderId"::text, "orderName"::text, amount::int4, currency::text, status::text, "paymentKey"::text, method::text, "receiptUrl"::text, "failureCode"::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("refundedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.team_subscription_charge WHERE "organizationId" = $1::text ORDER BY "createdAt" DESC, id DESC LIMIT $2::bigint"#;
const LIST_DONE_CHARGES_IN_RANGE_SQL: &str = r#"SELECT "organizationId"::text, "orderId"::text, "orderName"::text, amount::int4, method::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.team_subscription_charge WHERE "organizationId" = $1::text AND status = 'DONE' AND "approvedAt" >= $2::text::timestamptz AND "approvedAt" < $3::text::timestamptz ORDER BY "approvedAt" ASC, id ASC"#;
const FIND_DONE_CHARGE_BY_ORDER_ID_SQL: &str = r#"SELECT "organizationId"::text, "orderId"::text, "orderName"::text, amount::int4, method::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.team_subscription_charge WHERE "orderId" = $1::text AND status = 'DONE' LIMIT 1"#;

/// SQLSTATE·DSN·내부 테이블명을 오류 응답에 노출하지 않는다.
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), DB_REQUEST_ERR_MSG.into());
    }
    PgRwError::Unavailable(DB_UNAVAILABLE_ERR_MSG.into())
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(DB_DECODE_ERR_MSG.into())
}

/// 외부 Toss 정기결제 프로바이더 미연결 시 fail-closed `503 Unavailable`.
pub fn external_toss_billing_unavailable() -> PgRwError {
    PgRwError::Unavailable(TOSS_UNWIRED_MSG.into())
}

fn find_tier(id: &str) -> Option<&'static SubscriptionTier> {
    SUBSCRIPTION_TIERS.iter().find(|t| t.id == id)
}

fn validate_org_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let valid = (1..=100).contains(&trimmed.len())
        && trimmed.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !valid {
        return Err(PgRwError::BadRequest(INVALID_ORG_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn parse_billing_mode(raw: Option<&Value>) -> &'static str {
    match raw.and_then(Value::as_object).and_then(|m| m.get("billingMode")).and_then(Value::as_str) {
        Some("paid") => "paid",
        _ => "free",
    }
}

fn parse_charges_limit(raw: Option<&str>) -> i64 {
    raw.map(str::trim)
        .and_then(|s| if s.is_empty() { Some(1.0) } else { s.parse::<f64>().ok() })
        .filter(|n| n.is_finite() && n.fract() == 0.0)
        .map_or(DEFAULT_CHARGES_LIMIT, |n| (n as i64).clamp(1, MAX_CHARGES_LIMIT))
}

fn validate_studio_seat_count(value: &Value) -> Option<i32> {
    if let Some(n) = value.as_i64() {
        return i32::try_from(n).ok().filter(|&s| (1..=MAX_STUDIO_SEATS).contains(&s));
    }
    value
        .as_f64()
        .filter(|n| n.is_finite() && n.fract() == 0.0 && (1.0..=MAX_STUDIO_SEATS as f64).contains(n))
        .map(|n| n as i32)
}

fn compute_status_transition(target: &str, current_failed: i32, now_ms: u64) -> Result<(&'static str, i32, Option<u64>), PgRwError> {
    match target {
        "active" => Ok(("active", 0, None)),
        "suspended" => Ok(("suspended", MAX_DUNNING_ATTEMPTS, None)),
        "past_due" => {
            let next_failed = current_failed.saturating_add(1);
            if next_failed >= MAX_DUNNING_ATTEMPTS {
                Ok(("suspended", MAX_DUNNING_ATTEMPTS, None))
            } else {
                let backoff_days = if next_failed == 1 { 1 } else { 3 };
                Ok(("past_due", next_failed, Some(now_ms.saturating_add(backoff_days * DAY_MS))))
            }
        }
        _ => Err(PgRwError::BadRequest(INVALID_STATUS_MSG.into())),
    }
}

fn decode_subscription_row(row: &tokio_postgres::Row) -> Result<SubscriptionRow, PgRwError> {
    Ok(SubscriptionRow {
        status: row.try_get(0).map_err(decode_err)?,
        tier_id: row.try_get(1).map_err(decode_err)?,
        seat_count: row.try_get(2).map_err(decode_err)?,
        monthly_amount_krw: row.try_get(3).map_err(decode_err)?,
        failed_attempts: row.try_get(4).map_err(decode_err)?,
        next_billing_at: row.try_get(5).map_err(decode_err)?,
        next_retry_at: row.try_get(6).map_err(decode_err)?,
        last_charge_at: row.try_get(7).map_err(decode_err)?,
        cancelled_at: row.try_get(8).map_err(decode_err)?,
    })
}

fn decode_charge_row(row: &tokio_postgres::Row) -> Result<ChargeRow, PgRwError> {
    Ok(ChargeRow {
        order_id: row.try_get(0).map_err(decode_err)?,
        order_name: row.try_get(1).map_err(decode_err)?,
        amount: row.try_get(2).map_err(decode_err)?,
        currency: row.try_get(3).map_err(decode_err)?,
        status: row.try_get(4).map_err(decode_err)?,
        payment_key: row.try_get(5).map_err(decode_err)?,
        method: row.try_get(6).map_err(decode_err)?,
        receipt_url: row.try_get(7).map_err(decode_err)?,
        failure_code: row.try_get(8).map_err(decode_err)?,
        approved_at: row.try_get(9).map_err(decode_err)?,
        refunded_at: row.try_get(10).map_err(decode_err)?,
        created_at: row.try_get(11).map_err(decode_err)?,
    })
}

fn decode_done_charge_row(row: &tokio_postgres::Row) -> Result<DoneTeamChargeRecord, PgRwError> {
    let approved_at: Option<String> = row.try_get(5).map_err(decode_err)?;
    Ok(DoneTeamChargeRecord {
        organization_id: row.try_get(0).map_err(decode_err)?,
        order_id: row.try_get(1).map_err(decode_err)?,
        order_name: row.try_get(2).map_err(decode_err)?,
        amount_krw: i64::from(row.try_get::<_, i32>(3).map_err(decode_err)?),
        method: row.try_get(4).map_err(decode_err)?,
        approved_at_ms: approved_at.as_deref().and_then(parse_iso8601_ms).and_then(|ms| u64::try_from(ms).ok()),
    })
}

fn subscription_view(org_id: &str, record: Option<&SubscriptionRow>, mode: &str) -> Value {
    let tier = record.and_then(|r| r.tier_id.as_deref()).and_then(find_tier);
    let paid = mode == "paid";
    json!({
        "organizationId": org_id,
        "status": record.map_or("none", |r| r.status.as_str()),
        "tierId": tier.map(|t| t.id),
        "tierName": tier.map(|t| t.name),
        "seatCount": record.map(|r| r.seat_count),
        "monthlyAmountKrw": record.map(|r| r.monthly_amount_krw),
        "storageGb": tier.and_then(|t| t.storage_gb),
        "seatCap": tier.and_then(|t| t.seat_cap),
        "billingMode": mode,
        "failedAttempts": record.map_or(0, |r| r.failed_attempts),
        "nextBillingAt": record.and_then(|r| r.next_billing_at.as_deref()),
        "nextRetryAt": record.and_then(|r| r.next_retry_at.as_deref()),
        "lastChargeAt": record.and_then(|r| r.last_charge_at.as_deref()),
        "cancelledAt": record.and_then(|r| r.cancelled_at.as_deref()),
        "recurringSupported": paid,
        "disabledReason": (!paid).then_some("free-mode"),
    })
}

fn charge_view(row: &ChargeRow) -> Value {
    json!({
        "orderId": row.order_id, "orderName": row.order_name, "amount": row.amount,
        "currency": row.currency, "status": row.status, "paymentKey": row.payment_key,
        "method": row.method, "receiptUrl": row.receipt_url, "failureCode": row.failure_code,
        "approvedAt": row.approved_at, "refundedAt": row.refunded_at, "createdAt": row.created_at,
    })
}

async fn require_member_ro(client: &PgRwClient<'_>, actor: &str, org_id: &str) -> Result<(), PgRwError> {
    if client.query_opt(wallet_sql::SELECT_ACTIVE_USER_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    if client.query_opt(SELECT_ORG_MEMBER_ROLE_RO_SQL, &[&org_id, &actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()));
    }
    Ok(())
}

fn check_billing_manager_role(role: Option<&str>) -> Result<(), PgRwError> {
    match role {
        Some("owner" | "admin") => Ok(()),
        Some(_) => Err(PgRwError::Forbidden(BILLING_ADMIN_REQUIRED_MSG.into())),
        None => Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into())),
    }
}

async fn require_billing_manager_ro(client: &PgRwClient<'_>, actor: &str, org_id: &str) -> Result<(), PgRwError> {
    if client.query_opt(wallet_sql::SELECT_ACTIVE_USER_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    let role: Option<String> = client
        .query_opt(SELECT_ORG_MEMBER_ROLE_RO_SQL, &[&org_id, &actor])
        .await
        .map_err(map_pg_error)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()?;
    check_billing_manager_role(role.as_deref())
}

async fn require_billing_manager_tx(tx: &Transaction<'_>, actor: &str, org_id: &str) -> Result<(), PgRwError> {
    if tx.query_opt(CHECK_ACTIVE_USER_FOR_SHARE_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    let role: Option<String> = tx
        .query_opt(SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL, &[&org_id, &actor])
        .await
        .map_err(map_pg_error)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()?;
    check_billing_manager_role(role.as_deref())?;
    tx.execute(ADVISORY_LOCK_TEAM_SUB_SQL, &[&org_id]).await.map_err(map_pg_error)?;
    Ok(())
}

/// 본문 파싱 전 비잠금(`with_query_client`)으로 조직 소유자·관리자 권한을 사전 확인한다.
pub fn require_billing_manager_read(pool: &PgRwPool, actor_id: &str, raw_org_id: &str) -> Result<(), PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    pool.with_query_client(move |client| {
        Box::pin(async move { require_billing_manager_ro(&client, &actor, &org).await })
    })
}

async fn read_billing_mode(client: &PgRwClient<'_>) -> Result<&'static str, PgRwError> {
    let key = "config";
    let row = client.query_opt(wallet_sql::SELECT_APP_SETTING_SQL, &[&key]).await.map_err(map_pg_error)?;
    let val: Option<Value> = match row {
        Some(r) => r.try_get(0).map_err(decode_err)?,
        None => None,
    };
    Ok(parse_billing_mode(val.as_ref()))
}

/// `GET /api/team-subscriptions/tiers`
pub fn list_tiers() -> Value {
    json!({ "tiers": SUBSCRIPTION_TIERS })
}

/// `GET /api/team-subscriptions/:organizationId`
pub fn get_status(pool: &PgRwPool, actor_id: &str, raw_org_id: &str) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_member_ro(&client, &actor, &org).await?;
            let sub = client.query_opt(SELECT_SUBSCRIPTION_SQL, &[&org]).await.map_err(map_pg_error)?.map(|r| decode_subscription_row(&r)).transpose()?;
            let mode = read_billing_mode(&client).await?;
            Ok(subscription_view(&org, sub.as_ref(), mode))
        })
    })
}

/// `GET /api/team-subscriptions/:organizationId/charges`
pub fn list_charges(pool: &PgRwPool, actor_id: &str, raw_org_id: &str, raw_limit: Option<&str>) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    let limit = parse_charges_limit(raw_limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_member_ro(&client, &actor, &org).await?;
            let rows = client.query(LIST_CHARGES_SQL, &[&org, &limit]).await.map_err(map_pg_error)?;
            let mut charges = Vec::with_capacity(rows.len());
            for row in rows {
                charges.push(charge_view(&decode_charge_row(&row)?));
            }
            Ok(json!({ "charges": charges }))
        })
    })
}

/// `POST /api/team-subscriptions/:organizationId/tier`
pub fn assign_tier(pool: &PgRwPool, actor_id: &str, raw_org_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    let raw_tier_id = body.get("tierId").and_then(Value::as_str).map(str::to_string);
    let requested_seats = body.get("seatCount").and_then(validate_studio_seat_count);
    let now_ms = unix_timestamp_ms();
    let (now_iso, next_billing_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(next_month_ms(now_ms)));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_billing_manager_tx(tx, &actor, &org).await?;
            let tier = raw_tier_id
                .as_deref()
                .and_then(find_tier)
                .ok_or_else(|| PgRwError::BadRequest(INVALID_TIER_MSG.into()))?;
            let seats = match tier.seat_cap {
                Some(cap) => cap,
                None => match requested_seats {
                    Some(s) => s,
                    None => tx
                        .query_opt(LOCK_SUBSCRIPTION_SQL, &[&org])
                        .await
                        .map_err(map_pg_error)?
                        .map(|r| decode_subscription_row(&r))
                        .transpose()?
                        .map_or(1, |r| r.seat_count.clamp(1, MAX_STUDIO_SEATS)),
                },
            };
            let updated = decode_subscription_row(
                &tx.query_one(UPSERT_SUBSCRIPTION_TIER_SQL, &[&org, &tier.id, &seats, &tier.monthly_price_krw, &next_billing_iso, &now_iso]).await.map_err(map_pg_error)?,
            )?;
            let mode = read_billing_mode(&PgRwClient::Tx(tx)).await?;
            Ok(subscription_view(&org, Some(&updated), mode))
        })
    })
}

/// `POST /api/team-subscriptions/:organizationId/ledger-charge`
pub fn record_ledger_charge(pool: &PgRwPool, actor_id: &str, raw_org_id: &str) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    let now_ms = unix_timestamp_ms();
    let (now_iso, next_billing_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(next_month_ms(now_ms)));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_billing_manager_tx(tx, &actor, &org).await?;
            let mode = read_billing_mode(&PgRwClient::Tx(tx)).await?;
            if mode != "paid" {
                return Err(PgRwError::BadRequest(FREE_MODE_CHARGE_ERR_MSG.into()));
            }
            let current = tx
                .query_opt(LOCK_SUBSCRIPTION_SQL, &[&org])
                .await
                .map_err(map_pg_error)?
                .map(|r| decode_subscription_row(&r))
                .transpose()?
                .ok_or_else(|| PgRwError::NotFound(SUB_NOT_FOUND_MSG.into()))?;
            match current.status.as_str() {
                "cancelled" => return Err(PgRwError::BadRequest(CANCELLED_CHARGE_ERR_MSG.into())),
                "suspended" => return Err(PgRwError::BadRequest(SUSPENDED_CHARGE_ERR_MSG.into())),
                _ => {}
            }
            let charge_id = random_uuid_v4();
            let order_id = format!("{TEAM_LEDGER_ORDER_PREFIX}{}", random_uuid_v4().replace('-', ""));
            let charge = decode_charge_row(
                &tx.query_one(INSERT_LEDGER_CHARGE_SQL, &[&charge_id, &org, &order_id, &TEAM_LEDGER_ORDER_NAME, &current.monthly_amount_krw, &now_iso]).await.map_err(map_pg_error)?,
            )?;
            let updated = decode_subscription_row(
                &tx.query_one(UPDATE_SUBSCRIPTION_AFTER_CHARGE_SQL, &[&org, &next_billing_iso, &now_iso]).await.map_err(map_pg_error)?,
            )?;
            Ok(json!({ "subscription": subscription_view(&org, Some(&updated), mode), "charge": charge_view(&charge) }))
        })
    })
}

/// `POST /api/team-subscriptions/:organizationId/status`
pub fn set_status(pool: &PgRwPool, actor_id: &str, raw_org_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    let raw_target = body.get("status").and_then(Value::as_str).map(str::to_string);
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_billing_manager_tx(tx, &actor, &org).await?;
            let target = raw_target
                .as_deref()
                .filter(|s| matches!(*s, "active" | "past_due" | "suspended"))
                .ok_or_else(|| PgRwError::BadRequest(INVALID_STATUS_MSG.into()))?;
            let current = tx
                .query_opt(LOCK_SUBSCRIPTION_SQL, &[&org])
                .await
                .map_err(map_pg_error)?
                .map(|r| decode_subscription_row(&r))
                .transpose()?
                .ok_or_else(|| PgRwError::NotFound(SUB_NOT_FOUND_MSG.into()))?;
            if current.status == "cancelled" {
                return Err(PgRwError::BadRequest(CANCELLED_STATUS_ERR_MSG.into()));
            }
            let (next_status, next_failed, next_retry_ms) = compute_status_transition(target, current.failed_attempts, now_ms)?;
            let next_retry_iso = next_retry_ms.map(format_iso8601_utc);
            let updated = decode_subscription_row(
                &tx.query_one(UPDATE_SUBSCRIPTION_STATUS_SQL, &[&org, &next_status, &next_failed, &next_retry_iso, &now_iso]).await.map_err(map_pg_error)?,
            )?;
            let mode = read_billing_mode(&PgRwClient::Tx(tx)).await?;
            Ok(subscription_view(&org, Some(&updated), mode))
        })
    })
}

/// `POST /api/team-subscriptions/:organizationId/cancel` (멱등)
pub fn cancel_subscription(pool: &PgRwPool, actor_id: &str, raw_org_id: &str) -> Result<Value, PgRwError> {
    let (actor, org) = (validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?, validate_org_id(raw_org_id)?);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_billing_manager_tx(tx, &actor, &org).await?;
            let current = tx
                .query_opt(LOCK_SUBSCRIPTION_SQL, &[&org])
                .await
                .map_err(map_pg_error)?
                .map(|r| decode_subscription_row(&r))
                .transpose()?
                .ok_or_else(|| PgRwError::NotFound(CANCEL_NOT_FOUND_MSG.into()))?;
            let final_sub = if current.status == "cancelled" {
                current
            } else {
                decode_subscription_row(&tx.query_one(CANCEL_SUBSCRIPTION_SQL, &[&org, &now_iso]).await.map_err(map_pg_error)?)?
            };
            let mode = read_billing_mode(&PgRwClient::Tx(tx)).await?;
            Ok(subscription_view(&org, Some(&final_sub), mode))
        })
    })
}

/// `corporate_b2b::billing` 연동용: 기간 내 `DONE` 청구 건 조회 (읽기 전용).
pub fn list_done_charges_in_range(pool: &PgRwPool, raw_org_id: &str, from_ms: u64, to_ms: u64) -> Result<Vec<DoneTeamChargeRecord>, PgRwError> {
    let org = validate_org_id(raw_org_id)?;
    let (from_iso, to_iso) = (format_iso8601_utc(from_ms), format_iso8601_utc(to_ms));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_DONE_CHARGES_IN_RANGE_SQL, &[&org, &from_iso, &to_iso]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(decode_done_charge_row(&row)?);
            }
            Ok(items)
        })
    })
}

/// `corporate_b2b::{billing,quotations}` 연동용: 주문번호 기준 `DONE` 청구 건 조회 (읽기 전용).
pub fn find_done_charge_by_order_id(pool: &PgRwPool, order_id: &str) -> Result<Option<DoneTeamChargeRecord>, PgRwError> {
    let trimmed = order_id.trim().to_string();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Ok(None);
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            client.query_opt(FIND_DONE_CHARGE_BY_ORDER_ID_SQL, &[&trimmed]).await.map_err(map_pg_error)?.map(|r| decode_done_charge_row(&r)).transpose()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 14] = [
        SELECT_ORG_MEMBER_ROLE_RO_SQL, CHECK_ACTIVE_USER_FOR_SHARE_SQL,
        SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL, ADVISORY_LOCK_TEAM_SUB_SQL,
        SELECT_SUBSCRIPTION_SQL, LOCK_SUBSCRIPTION_SQL, UPSERT_SUBSCRIPTION_TIER_SQL,
        UPDATE_SUBSCRIPTION_AFTER_CHARGE_SQL, UPDATE_SUBSCRIPTION_STATUS_SQL,
        CANCEL_SUBSCRIPTION_SQL, INSERT_LEDGER_CHARGE_SQL, LIST_CHARGES_SQL,
        LIST_DONE_CHARGES_IN_RANGE_SQL, FIND_DONE_CHARGE_BY_ORDER_ID_SQL,
    ];
    const RO_SQL: [&str; 5] = [
        SELECT_ORG_MEMBER_ROLE_RO_SQL, SELECT_SUBSCRIPTION_SQL, LIST_CHARGES_SQL,
        LIST_DONE_CHARGES_IN_RANGE_SQL, FIND_DONE_CHARGE_BY_ORDER_ID_SQL,
    ];

    #[test]
    fn enforces_zero_ddl_billing_key_secrecy_utc_iso_and_ro_no_for_share() {
        for stmt in ALL_SQL {
            let up = stmt.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE ", "SETVAL(", "NEXTVAL("] {
                assert!(!up.contains(forbidden), "forbidden token {forbidden:?} in:\n{stmt}");
            }
            let tc = stmt.matches("to_char(").count();
            assert_eq!(tc, stmt.matches("AT TIME ZONE 'UTC'").count(), "missing UTC:\n{stmt}");
            assert_eq!(tc, stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count(), "missing ISO fmt:\n{stmt}");
            if up.trim_start().starts_with("SELECT ") {
                assert!(!stmt.contains("billingKey"), "SELECT must never expose billingKey:\n{stmt}");
            }
        }
        for stmt in RO_SQL {
            let up = stmt.to_ascii_uppercase();
            assert!(!up.contains("FOR SHARE") && !up.contains("FOR UPDATE"), "READ ONLY must not lock:\n{stmt}");
        }
        assert!(UPSERT_SUBSCRIPTION_TIER_SQL.contains(r#""billingKey" = NULL"#));
        assert!(CANCEL_SUBSCRIPTION_SQL.contains(r#""billingKey" = NULL"#));
        assert!(INSERT_LEDGER_CHARGE_SQL.contains("'ledger'"));
    }

    #[test]
    fn verifies_tiers_dunning_mode_limits_and_fail_closed_toss() {
        assert_eq!(list_tiers()["tiers"].as_array().unwrap().len(), 4);
        assert_eq!((find_tier("personal").unwrap().monthly_price_krw, find_tier("team5").unwrap().seat_cap, find_tier("team15").unwrap().storage_gb, find_tier("studio").unwrap().seat_cap), (9_900, Some(5), Some(250), None));
        assert!(validate_org_id("org_team-1").is_ok() && validate_org_id("bad/org").is_err());
        assert_eq!((parse_billing_mode(None), parse_billing_mode(Some(&json!({ "billingMode": "paid" }))), parse_billing_mode(Some(&json!({ "billingMode": "beta" })))), ("free", "paid", "free"));
        assert_eq!((parse_charges_limit(None), parse_charges_limit(Some("")), parse_charges_limit(Some("12.5")), parse_charges_limit(Some("120"))), (50, 1, 50, 50));
        assert_eq!((validate_studio_seat_count(&json!(12)), validate_studio_seat_count(&json!(12.5)), validate_studio_seat_count(&json!(101))), (Some(12), None, None));
        let t0 = 1_000_000_u64;
        assert_eq!(compute_status_transition("past_due", 0, t0).unwrap(), ("past_due", 1, Some(t0 + DAY_MS)));
        assert_eq!(compute_status_transition("past_due", 1, t0).unwrap(), ("past_due", 2, Some(t0 + 3 * DAY_MS)));
        assert_eq!(compute_status_transition("past_due", 2, t0).unwrap(), ("suspended", 3, None));
        assert_eq!((compute_status_transition("active", 2, t0).unwrap(), compute_status_transition("suspended", 0, t0).unwrap()), (("active", 0, None), ("suspended", 3, None)));
        assert!(compute_status_transition("cancelled", 0, t0).is_err());
        assert!(matches!(external_toss_billing_unavailable(), PgRwError::Unavailable(_)));
        assert!(check_billing_manager_role(Some("owner")).is_ok());
        assert!(check_billing_manager_role(Some("admin")).is_ok());
        assert!(matches!(check_billing_manager_role(Some("member")), Err(PgRwError::Forbidden(_))));
        assert!(matches!(check_billing_manager_role(None), Err(PgRwError::NotFound(_))));
        let legacy = subscription_view("org-1", Some(&SubscriptionRow { status: "active".into(), tier_id: None, seat_count: 5, monthly_amount_krw: 29_000, failed_attempts: 0, next_billing_at: None, next_retry_at: None, last_charge_at: None, cancelled_at: None }), "free");
        assert_eq!((legacy["tierId"].is_null(), legacy["monthlyAmountKrw"].as_i64(), legacy["disabledReason"].as_str()), (true, Some(29_000), Some("free-mode")));
        assert!(!DB_REQUEST_ERR_MSG.contains("23505"));
    }
}
