#![forbid(unsafe_code)]
//! 마켓 판매자 월별 정산 장부(14개 엔드포인트) PostgreSQL 17 직접 읽기/쓰기 저장소.
//! - 정본 스키마: `0043_admin_runtime_schema.sql`, `0142_marketplace_seller_settlement.sql` (자동 DDL 금지).
//! - `marketplace_seller_settlement*`·`commerce_order`는 `timestamptz`,
//!   `admin_audit_logs."createdAt"`만 naive UTC `timestamp without time zone` -> `timezone('UTC', now())`.
//! - `membership_wallet::log_admin_audit_tx`는 `now()`를 쓰므로 이 모듈은 UTC 보정 감사 INSERT를 쓴다.
//! - 크레딧 결제(`provider = 'studio_credit'`) 제외, `split_part("productId", '/', 1)`로 판매자 식별.
//! - 수수료(20%)는 합산 전 주문별 정수 내림(`(gross * 20) / 100`)으로 분리한다.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

pub use crate::pg_rw::corporate_b2b::validation::{
    kst_period_for_ms, kst_period_range_ms, parse_limit,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::corporate_b2b::validation::parse_period as parse_b2b_period;
use crate::pg_rw::membership_wallet::{decode_err, map_pg_error, require_admin_mutation_tx};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const CURRENCY: &str = "KRW";
pub const FEE_RATE_NUMERATOR: i64 = 20;
pub const FEE_RATE_DENOMINATOR: i64 = 100;
pub const DEFAULT_LIMIT: i64 = 100;
pub const MAX_LIMIT: i64 = 200;
const MAX_LIMIT_USIZE: usize = 200;
const AUDIT_TARGET_TYPE: &str = "marketplace-settlement";
pub const STATUSES: [&str; 5] = ["pending", "requested", "approved", "paid", "on_hold"];

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ADMIN_REQUIRED_MSG: &str = "관리자 권한이 필요해요.";
pub const NOT_FOUND_MSG: &str = "정산을 찾을 수 없어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "정산 상태가 바뀌었어요. 새로고침해 주세요.";
pub const PERIOD_INVALID_MSG: &str = "정산 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.";
pub const PERIOD_NOT_CLOSED_MSG: &str =
    "아직 끝나지 않은 달은 정산할 수 없어요. 지난 달 정산만 생성해요.";
pub const ZERO_AMOUNT_MSG: &str = "정산 금액이 0원 이하인 건은 요청할 수 없어요.";
pub const HOLD_REASON_REQUIRED_MSG: &str = "보류 사유를 입력해 주세요.";
pub const RELEASE_ONLY_HOLD_MSG: &str = "보류 상태인 정산만 해제할 수 있어요.";
pub const PAY_LEDGER_NOTE: &str =
    "실결제가 아니라 장부 지급 기록입니다. 실제 송금은 별도 절차로 진행해 주세요.";

// ── SQL 정본 (무-DDL, 조회 경로 FOR SHARE/FOR UPDATE 금지) ───────────────────

macro_rules! settlement_cols {
    () => {
        r#"id::text, "sellerId"::text, period::text, status::text, "previousStatus"::text, "grossAmountKrw"::int4, "platformFeeKrw"::int4, "netAmountKrw"::int4, "orderCount"::int4, "feeRateNumerator"::int4, "feeRateDenominator"::int4, currency::text, to_char(("requestedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("paidAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("heldAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "holdReason"::text, "payoutReference"::text, "adminNote"::text, "reviewedBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
    };
}

const SELECT_ACTIVE_USER_SQL: &str = r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
const SELECT_ACTIVE_USER_FOR_SHARE_SQL: &str = r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' FOR SHARE"#;
const SELECT_STAFF_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
const SELECT_AUDIT_ACTOR_SQL: &str = r#"SELECT "id"::text, "email"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
const INSERT_ADMIN_AUDIT_LOG_SQL: &str = r#"INSERT INTO public.admin_audit_logs (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, timezone('UTC', now()))"#;
const LIST_SETTLEMENTS_SQL: &str = concat!("SELECT ", settlement_cols!(), r#" FROM public.marketplace_seller_settlement WHERE ($1::text IS NULL OR "sellerId" = $1::text) AND ($2::text IS NULL OR status = $2::text) AND ($3::text IS NULL OR period = $3::text) ORDER BY "createdAt" DESC, id ASC LIMIT $4::bigint"#);
const SELECT_SETTLEMENT_BY_SELLER_PERIOD_SQL: &str = concat!("SELECT ", settlement_cols!(), r#" FROM public.marketplace_seller_settlement WHERE "sellerId" = $1::text AND period = $2::text LIMIT 1"#);
const SELECT_SETTLEMENT_ID_BY_SELLER_PERIOD_SQL: &str = r#"SELECT id::text FROM public.marketplace_seller_settlement WHERE "sellerId" = $1::text AND period = $2::text LIMIT 1"#;
const SELECT_SETTLEMENT_BY_ID_SQL: &str = concat!("SELECT ", settlement_cols!(), r#" FROM public.marketplace_seller_settlement WHERE id = $1::text LIMIT 1"#);
const SELECT_OWNED_SETTLEMENT_BY_ID_SQL: &str = concat!("SELECT ", settlement_cols!(), r#" FROM public.marketplace_seller_settlement WHERE id = $1::text AND "sellerId" = $2::text LIMIT 1"#);
const LOCK_SETTLEMENT_FOR_UPDATE_SQL: &str = r#"SELECT "sellerId"::text, period::text, status::text, "previousStatus"::text, "netAmountKrw"::int4 FROM public.marketplace_seller_settlement WHERE id = $1::text LIMIT 1 FOR UPDATE"#;
const LOCK_OWNED_SETTLEMENT_FOR_UPDATE_SQL: &str = r#"SELECT "sellerId"::text, period::text, status::text, "previousStatus"::text, "netAmountKrw"::int4 FROM public.marketplace_seller_settlement WHERE id = $1::text AND "sellerId" = $2::text LIMIT 1 FOR UPDATE"#;
const SELECT_SETTLEMENT_ITEMS_SQL: &str = r#"SELECT id::text, "orderId"::text, "orderPublicId"::text, "productId"::text, "productName"::text, "resourceId"::text, "buyerId"::text, "grossAmountKrw"::int4, "platformFeeKrw"::int4, "netAmountKrw"::int4, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.marketplace_seller_settlement_item WHERE "settlementId" = $1::text ORDER BY "approvedAt" ASC NULLS LAST, id ASC"#;
const SELECT_LIVE_SALES_BY_SELLER_SQL: &str = r#"SELECT id::text, "orderId"::text, "productId"::text, "productName"::text, "resourceId"::text, "userId"::text, "balanceAmount"::int4, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.commerce_order WHERE "productType" = 'market-resource' AND provider <> 'studio_credit' AND "providerStatus" IN ('DONE', 'PARTIAL_CANCELED') AND "balanceAmount" > 0 AND "approvedAt" IS NOT NULL AND "approvedAt" >= $2::text::timestamptz AND "approvedAt" < $3::text::timestamptz AND split_part("productId", '/', 1) = $1::text ORDER BY "approvedAt" ASC, id ASC"#;
const SELECT_LIVE_SALES_IN_PERIOD_SQL: &str = r#"SELECT split_part("productId", '/', 1)::text, id::text, "orderId"::text, "productId"::text, "productName"::text, "resourceId"::text, "userId"::text, "balanceAmount"::int4, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.commerce_order WHERE "productType" = 'market-resource' AND provider <> 'studio_credit' AND "providerStatus" IN ('DONE', 'PARTIAL_CANCELED') AND "balanceAmount" > 0 AND "approvedAt" IS NOT NULL AND "approvedAt" >= $1::text::timestamptz AND "approvedAt" < $2::text::timestamptz AND split_part("productId", '/', 1) <> '' ORDER BY 1 ASC, "approvedAt" ASC, id ASC"#;
const SELECT_SELLER_SALES_BY_MONTH_SQL: &str = r#"SELECT to_char("approvedAt" AT TIME ZONE 'Asia/Seoul', 'YYYY-MM')::text, COUNT(*)::bigint, COALESCE(SUM("balanceAmount"::bigint), 0)::bigint, COALESCE(SUM(("balanceAmount"::bigint * 20) / 100), 0)::bigint, COALESCE(SUM("balanceAmount"::bigint - ("balanceAmount"::bigint * 20) / 100), 0)::bigint FROM public.commerce_order WHERE "productType" = 'market-resource' AND provider <> 'studio_credit' AND "providerStatus" IN ('DONE', 'PARTIAL_CANCELED') AND "balanceAmount" > 0 AND "approvedAt" IS NOT NULL AND split_part("productId", '/', 1) = $1::text GROUP BY 1 ORDER BY 1 ASC"#;
const SELECT_ORDER_BALANCES_SQL: &str = r#"SELECT id::text, "balanceAmount"::int4 FROM public.commerce_order WHERE id = ANY($1::text[])"#;
const INSERT_SETTLEMENT_ON_CONFLICT_SQL: &str = concat!(r#"INSERT INTO public.marketplace_seller_settlement (id, "sellerId", period, status, "previousStatus", "grossAmountKrw", "platformFeeKrw", "netAmountKrw", "orderCount", "feeRateNumerator", "feeRateDenominator", currency, "requestedAt", "approvedAt", "paidAt", "heldAt", "holdReason", "payoutReference", "adminNote", "reviewedBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, 'pending', NULL, $4::int4, $5::int4, $6::int4, $7::int4, 20, 100, 'KRW', NULL, NULL, NULL, NULL, '', '', '', NULL, $8::text::timestamptz, $8::text::timestamptz) ON CONFLICT ("sellerId", period) DO NOTHING RETURNING "#, settlement_cols!());
const INSERT_SETTLEMENT_ITEMS_BATCH_SQL: &str = r#"INSERT INTO public.marketplace_seller_settlement_item (id, "settlementId", "orderId", "orderPublicId", "productId", "productName", "resourceId", "buyerId", "grossAmountKrw", "platformFeeKrw", "netAmountKrw", "approvedAt", "createdAt") SELECT u.id, $1::text, u.order_id, u.order_public_id, u.product_id, u.product_name, u.resource_id, u.buyer_id, u.gross, u.fee, u.net, CASE WHEN u.approved_at IS NULL THEN NULL ELSE u.approved_at::timestamptz END, $13::text::timestamptz FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::int4[], $10::int4[], $11::int4[], $12::text[]) AS u(id, order_id, order_public_id, product_id, product_name, resource_id, buyer_id, gross, fee, net, approved_at)"#;
const CAS_REQUEST_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'requested', "requestedAt" = $3::text::timestamptz, "updatedAt" = $3::text::timestamptz WHERE id = $1::text AND "sellerId" = $2::text AND status = $4::text RETURNING "#, settlement_cols!());
const CAS_CANCEL_REQUEST_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'pending', "requestedAt" = NULL, "updatedAt" = $3::text::timestamptz WHERE id = $1::text AND "sellerId" = $2::text AND status = $4::text RETURNING "#, settlement_cols!());
const CAS_APPROVE_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'approved', "approvedAt" = $2::text::timestamptz, "adminNote" = $3::text, "reviewedBy" = $4::text, "updatedAt" = $2::text::timestamptz WHERE id = $1::text AND status = $5::text RETURNING "#, settlement_cols!());
const CAS_RETURN_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'pending', "requestedAt" = NULL, "approvedAt" = NULL, "adminNote" = $3::text, "reviewedBy" = $4::text, "updatedAt" = $2::text::timestamptz WHERE id = $1::text AND status = $5::text RETURNING "#, settlement_cols!());
const CAS_PAY_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'paid', "paidAt" = $2::text::timestamptz, "payoutReference" = $3::text, "adminNote" = $4::text, "reviewedBy" = $5::text, "updatedAt" = $2::text::timestamptz WHERE id = $1::text AND status = $6::text RETURNING "#, settlement_cols!());
const CAS_HOLD_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = 'on_hold', "previousStatus" = $5::text, "heldAt" = $2::text::timestamptz, "holdReason" = $3::text, "reviewedBy" = $4::text, "updatedAt" = $2::text::timestamptz WHERE id = $1::text AND status = $5::text RETURNING "#, settlement_cols!());
const CAS_RELEASE_SETTLEMENT_SQL: &str = concat!(r#"UPDATE public.marketplace_seller_settlement SET status = $2::text, "previousStatus" = NULL, "heldAt" = NULL, "holdReason" = '', "reviewedBy" = $3::text, "updatedAt" = $4::text::timestamptz WHERE id = $1::text AND status = 'on_hold' RETURNING "#, settlement_cols!());

// ── 도메인 타입·순수 정책·검증 ───────────────────────────────────────────────

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AmountSplit {
    pub gross_amount_krw: i32,
    pub platform_fee_krw: i32,
    pub net_amount_krw: i32,
}
struct LockedHeader {
    seller_id: String,
    period: String,
    status: String,
    previous_status: Option<String>,
    net_amount_krw: i32,
}
struct SaleLine {
    order_id: String,
    order_public_id: String,
    product_id: String,
    product_name: String,
    resource_id: String,
    buyer_id: String,
    split: AmountSplit,
    approved_at: Option<String>,
}
struct ListQuery {
    actor_id: String,
    seller_id: Option<String>,
    status: Option<String>,
    period: Option<String>,
    limit: i64,
    admin_scope: bool,
}
enum AdminAction {
    Approve { note: String },
    Return { note: String },
    Pay { payout_ref: String, note: String },
    Hold { reason: String },
    Release,
}

pub fn status_label(status: &str) -> &'static str {
    match status {
        "pending" => "대기",
        "requested" => "정산 요청됨",
        "approved" => "승인됨",
        "paid" => "지급 완료",
        "on_hold" => "보류",
        _ => "",
    }
}

pub fn can_transition(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("pending", "requested" | "on_hold")
            | ("requested", "pending" | "approved" | "on_hold")
            | ("approved", "pending" | "paid" | "on_hold")
    )
}

/// NestJS `marketplace-settlement` 오류 코드 매핑 (`PgRwError::BadRequest` 원문은 순수 한글 유지).
pub fn bad_request_code(message: &str) -> Option<&'static str> {
    match message {
        PERIOD_INVALID_MSG => Some("marketplace_settlement_period_invalid"),
        PERIOD_NOT_CLOSED_MSG => Some("marketplace_settlement_period_not_closed"),
        ZERO_AMOUNT_MSG => Some("marketplace_settlement_zero_amount"),
        HOLD_REASON_REQUIRED_MSG => Some("marketplace_settlement_hold_reason_required"),
        RELEASE_ONLY_HOLD_MSG => Some("marketplace_settlement_invalid_transition"),
        m if m.contains(" 상태는 ") && m.ends_with("(으)로 바꿀 수 없어요.") => {
            Some("marketplace_settlement_invalid_transition")
        }
        _ => None,
    }
}

pub fn split_amount(gross_amount_krw: i32) -> Result<AmountSplit, PgRwError> {
    if gross_amount_krw <= 0 {
        return Ok(AmountSplit::default());
    }
    let gross = i64::from(gross_amount_krw);
    let fee = gross
        .checked_mul(FEE_RATE_NUMERATOR)
        .map(|v| v / FEE_RATE_DENOMINATOR)
        .ok_or_else(|| PgRwError::Unavailable("settlement fee overflow".into()))?;
    let net = gross.checked_sub(fee).ok_or_else(|| PgRwError::Unavailable("settlement net overflow".into()))?;
    Ok(AmountSplit {
        gross_amount_krw,
        platform_fee_krw: i32::try_from(fee).map_err(|_| PgRwError::Unavailable("settlement fee out of i32".into()))?,
        net_amount_krw: i32::try_from(net).map_err(|_| PgRwError::Unavailable("settlement net out of i32".into()))?,
    })
}

pub fn sum_splits(gross_amounts_krw: &[i32]) -> Result<AmountSplit, PgRwError> {
    let (mut gs, mut fs, mut ns) = (0_i64, 0_i64, 0_i64);
    for &gross in gross_amounts_krw {
        let s = split_amount(gross)?;
        gs = gs.checked_add(i64::from(s.gross_amount_krw)).ok_or_else(|| PgRwError::Unavailable("gross sum overflow".into()))?;
        fs = fs.checked_add(i64::from(s.platform_fee_krw)).ok_or_else(|| PgRwError::Unavailable("fee sum overflow".into()))?;
        ns = ns.checked_add(i64::from(s.net_amount_krw)).ok_or_else(|| PgRwError::Unavailable("net sum overflow".into()))?;
    }
    let to_i32 = |v: i64| i32::try_from(v).map_err(|_| PgRwError::Unavailable("settlement total exceeds i32".into()));
    Ok(AmountSplit { gross_amount_krw: to_i32(gs)?, platform_fee_krw: to_i32(fs)?, net_amount_krw: to_i32(ns)? })
}

pub fn parse_period(raw: &str) -> Result<String, PgRwError> {
    parse_b2b_period(raw).map_err(|_| PgRwError::BadRequest(PERIOD_INVALID_MSG.into()))
}

pub fn is_period_closed(period: &str, now_ms: u64) -> bool {
    kst_period_range_ms(period).is_some_and(|(_, to_ms)| to_ms <= now_ms)
}

pub fn clamp_limit(limit: usize) -> i64 {
    if limit == 0 { DEFAULT_LIMIT } else { i64::try_from(limit.min(MAX_LIMIT_USIZE)).unwrap_or(MAX_LIMIT) }
}

pub fn filter_status(raw: Option<&str>) -> Option<String> {
    raw.filter(|s| STATUSES.contains(s)).map(str::to_string)
}

fn bounded_utf16(raw: Option<&str>, max_units: usize) -> Result<String, PgRwError> {
    let Some(s) = raw else { return Ok(String::new()) };
    if s.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let mut used = 0;
    Ok(s.trim().chars().take_while(|c| { used += c.len_utf16(); used <= max_units }).collect())
}

fn require_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn require_lookup_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') || trimmed.len() > 200 {
        return Err(PgRwError::NotFound(NOT_FOUND_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn conflict() -> PgRwError {
    PgRwError::Conflict { code: None, message: CONFLICT_MSG.into(), details: None }
}

fn invalid_transition(from: &str, to: &str) -> PgRwError {
    PgRwError::BadRequest(format!("{} 상태는 {}(으)로 바꿀 수 없어요.", status_label(from), status_label(to)))
}

fn col_s(r: &Row, i: usize) -> Result<String, PgRwError> { r.try_get(i).map_err(decode_err) }
fn col_os(r: &Row, i: usize) -> Result<Option<String>, PgRwError> { r.try_get(i).map_err(decode_err) }
fn col_i32(r: &Row, i: usize) -> Result<i32, PgRwError> { r.try_get(i).map_err(decode_err) }
fn col_i64(r: &Row, i: usize) -> Result<i64, PgRwError> { r.try_get(i).map_err(decode_err) }

fn project_settlement_row(r: &Row) -> Result<Value, PgRwError> {
    let status = col_s(r, 3)?;
    Ok(json!({
        "id": col_s(r, 0)?, "sellerId": col_s(r, 1)?, "period": col_s(r, 2)?,
        "statusLabel": status_label(&status), "inProgress": matches!(status.as_str(), "requested" | "approved"),
        "status": status, "grossAmountKrw": col_i32(r, 5)?, "platformFeeKrw": col_i32(r, 6)?,
        "netAmountKrw": col_i32(r, 7)?, "orderCount": col_i32(r, 8)?,
        "feeRateNumerator": col_i32(r, 9)?, "feeRateDenominator": col_i32(r, 10)?,
        "currency": col_s(r, 11)?, "requestedAt": col_os(r, 12)?, "approvedAt": col_os(r, 13)?,
        "paidAt": col_os(r, 14)?, "heldAt": col_os(r, 15)?, "holdReason": col_s(r, 16)?,
        "payoutReference": col_s(r, 17)?, "adminNote": col_s(r, 18)?, "reviewedBy": col_os(r, 19)?,
        "createdAt": col_s(r, 20)?, "updatedAt": col_s(r, 21)?,
    }))
}

fn decode_sale_line(r: &Row, o: usize) -> Result<SaleLine, PgRwError> {
    Ok(SaleLine {
        order_id: col_s(r, o)?, order_public_id: col_s(r, o + 1)?, product_id: col_s(r, o + 2)?,
        product_name: col_s(r, o + 3)?, resource_id: col_s(r, o + 4)?, buyer_id: col_s(r, o + 5)?,
        split: split_amount(col_i32(r, o + 6)?)?, approved_at: col_os(r, o + 7)?,
    })
}

fn decode_item_row(r: &Row) -> Result<(Option<String>, i32, Value), PgRwError> {
    let (order_id, gross) = (col_os(r, 1)?, col_i32(r, 7)?);
    let view = json!({
        "id": col_s(r, 0)?, "orderId": order_id, "orderPublicId": col_s(r, 2)?,
        "productId": col_s(r, 3)?, "productName": col_s(r, 4)?, "resourceId": col_s(r, 5)?,
        "buyerId": col_s(r, 6)?, "grossAmountKrw": gross, "platformFeeKrw": col_i32(r, 8)?,
        "netAmountKrw": col_i32(r, 9)?, "approvedAt": col_os(r, 10)?,
    });
    Ok((order_id, gross, view))
}

// ── 권한·잠금·감사 헬퍼 ──────────────────────────────────────────────────────

async fn require_active_user_client(client: &PgRwClient<'_>, actor: &str) -> Result<(), PgRwError> {
    if client.query_opt(SELECT_ACTIVE_USER_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn require_active_user_tx(tx: &Transaction<'_>, actor: &str) -> Result<(), PgRwError> {
    if tx.query_opt(SELECT_ACTIVE_USER_FOR_SHARE_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn require_staff_read_client(client: &PgRwClient<'_>, actor: &str) -> Result<(), PgRwError> {
    let row = client.query_opt(SELECT_STAFF_SQL, &[&actor]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()))?;
    if matches!(col_os(&row, 0)?.as_deref(), Some("admin" | "operator")) {
        Ok(())
    } else {
        Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()))
    }
}

async fn lock_settlement_tx(tx: &Transaction<'_>, id: &str, seller: Option<&str>) -> Result<LockedHeader, PgRwError> {
    let row = match seller {
        Some(s) => tx.query_opt(LOCK_OWNED_SETTLEMENT_FOR_UPDATE_SQL, &[&id, &s]).await,
        None => tx.query_opt(LOCK_SETTLEMENT_FOR_UPDATE_SQL, &[&id]).await,
    }.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
    Ok(LockedHeader {
        seller_id: col_s(&row, 0)?, period: col_s(&row, 1)?, status: col_s(&row, 2)?,
        previous_status: col_os(&row, 3)?, net_amount_krw: col_i32(&row, 4)?,
    })
}

/// `admin_audit_logs."createdAt"`은 naive UTC `timestamp without time zone` -> `timezone('UTC', now())`.
async fn log_admin_audit_tx(tx: &Transaction<'_>, actor_id: &str, action: &str, target_id: &str, details: &Value) -> Result<bool, PgRwError> {
    let Some(row) = tx.query_opt(SELECT_AUDIT_ACTOR_SQL, &[&actor_id]).await.map_err(map_pg_error)? else {
        return Ok(false);
    };
    let (admin_id, admin_email, audit_id, target_opt) = (col_s(&row, 0)?, col_os(&row, 1)?, random_uuid_v4(), Some(target_id));
    tx.execute(INSERT_ADMIN_AUDIT_LOG_SQL, &[&audit_id, &admin_id, &admin_email, &action, &AUDIT_TARGET_TYPE, &target_opt, details])
        .await.map_err(map_pg_error)?;
    Ok(true)
}

async fn insert_items_tx(tx: &Transaction<'_>, sid: &str, sales: &[SaleLine], now_iso: &str) -> Result<(), PgRwError> {
    let n = sales.len();
    let (mut ids, mut oids, mut opids, mut pids) = (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
    let (mut pnames, mut rids, mut bids, mut ats) = (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
    let (mut gr, mut fe, mut nt) = (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
    for s in sales {
        ids.push(random_uuid_v4()); oids.push(s.order_id.clone()); opids.push(s.order_public_id.clone());
        pids.push(s.product_id.clone()); pnames.push(s.product_name.clone()); rids.push(s.resource_id.clone());
        bids.push(s.buyer_id.clone()); gr.push(s.split.gross_amount_krw); fe.push(s.split.platform_fee_krw);
        nt.push(s.split.net_amount_krw); ats.push(s.approved_at.clone());
    }
    tx.execute(INSERT_SETTLEMENT_ITEMS_BATCH_SQL, &[&sid, &ids, &oids, &opids, &pids, &pnames, &rids, &bids, &gr, &fe, &nt, &ats, &now_iso])
        .await.map_err(map_pg_error)?;
    Ok(())
}

// ── 판매자·관리자 조회 (strictly read-only, 0 row locks) ────────────────────

fn list_settlements_inner(pool: &PgRwPool, q: ListQuery) -> Result<Value, PgRwError> {
    pool.with_query_client(|client| Box::pin(async move {
        if q.admin_scope { require_staff_read_client(&client, &q.actor_id).await?; }
        else { require_active_user_client(&client, &q.actor_id).await?; }
        let rows = client.query(LIST_SETTLEMENTS_SQL, &[&q.seller_id, &q.status, &q.period, &q.limit])
            .await.map_err(map_pg_error)?;
        Ok(json!({ "items": rows.iter().map(project_settlement_row).collect::<Result<Vec<_>, _>>()? }))
    }))
}

pub fn list_my_settlements(pool: &PgRwPool, seller_id: &str, status: Option<&str>, period: Option<&str>, limit: usize) -> Result<Value, PgRwError> {
    let actor = require_actor_id(seller_id)?;
    list_settlements_inner(pool, ListQuery {
        seller_id: Some(actor.clone()), actor_id: actor, status: filter_status(status),
        period: period.map(parse_period).transpose()?, limit: clamp_limit(limit), admin_scope: false,
    })
}

pub fn list_admin_settlements(pool: &PgRwPool, admin_id: &str, status: Option<&str>, period: Option<&str>, seller_id: Option<&str>, limit: usize) -> Result<Value, PgRwError> {
    let actor = require_actor_id(admin_id)?;
    let seller = bounded_utf16(seller_id, 160)?;
    list_settlements_inner(pool, ListQuery {
        actor_id: actor, seller_id: (!seller.is_empty()).then_some(seller),
        status: filter_status(status), period: period.map(parse_period).transpose()?,
        limit: clamp_limit(limit), admin_scope: true,
    })
}

pub fn get_my_summary(pool: &PgRwPool, seller_id: &str, now_ms: u64) -> Result<Value, PgRwError> {
    let actor = require_actor_id(seller_id)?;
    let (current_period, generated_at) = (kst_period_for_ms(now_ms), format_iso8601_utc(now_ms));
    pool.with_query_client(|client| Box::pin(async move {
        require_active_user_client(&client, &actor).await?;
        let (seller_opt, none_f): (Option<String>, Option<String>) = (Some(actor.clone()), None);
        let settled_rows = client.query(LIST_SETTLEMENTS_SQL, &[&seller_opt, &none_f, &none_f, &MAX_LIMIT]).await.map_err(map_pg_error)?;
        let (mut counts, mut settled_periods) = (BTreeMap::<String, (usize, i64)>::new(), BTreeSet::<String>::new());
        for row in &settled_rows {
            settled_periods.insert(col_s(row, 2)?);
            let e = counts.entry(col_s(row, 3)?).or_insert((0, 0));
            e.0 += 1;
            e.1 = e.1.saturating_add(i64::from(col_i32(row, 7)?));
        }
        let totals_by_status: Vec<Value> = STATUSES.iter().map(|&st| {
            let (count, net) = counts.get(st).copied().unwrap_or((0, 0));
            json!({ "status": st, "statusLabel": status_label(st), "count": count, "netAmountKrw": net })
        }).collect();
        let month_rows = client.query(SELECT_SELLER_SALES_BY_MONTH_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut awaiting = Vec::new();
        let mut current_month = json!({ "period": current_period, "orderCount": 0, "grossAmountKrw": 0, "platformFeeKrw": 0, "netAmountKrw": 0 });
        for row in &month_rows {
            let p = col_s(row, 0)?;
            let summary = json!({ "period": p, "orderCount": col_i64(row, 1)?, "grossAmountKrw": col_i64(row, 2)?, "platformFeeKrw": col_i64(row, 3)?, "netAmountKrw": col_i64(row, 4)? });
            if p == current_period { current_month = summary; }
            else if p < current_period && !settled_periods.contains(&p) && is_period_closed(&p, now_ms) { awaiting.push(summary); }
        }
        Ok(json!({ "sellerId": actor, "currency": CURRENCY, "totalsByStatus": totals_by_status, "awaitingSettlement": awaiting, "currentMonth": current_month, "generatedAt": generated_at }))
    }))
}

pub fn get_my_sales(pool: &PgRwPool, seller_id: &str, raw_period: &str) -> Result<Value, PgRwError> {
    let (actor, period) = (require_actor_id(seller_id)?, parse_period(raw_period)?);
    let (from_ms, to_ms) = kst_period_range_ms(&period).ok_or_else(|| PgRwError::BadRequest(PERIOD_INVALID_MSG.into()))?;
    let (from_iso, to_iso) = (format_iso8601_utc(from_ms), format_iso8601_utc(to_ms));
    pool.with_query_client(|client| Box::pin(async move {
        require_active_user_client(&client, &actor).await?;
        let rows = client.query(SELECT_LIVE_SALES_BY_SELLER_SQL, &[&actor, &from_iso, &to_iso]).await.map_err(map_pg_error)?;
        let (mut grosses, mut items) = (Vec::with_capacity(rows.len()), Vec::with_capacity(rows.len()));
        for row in &rows {
            let l = decode_sale_line(row, 0)?;
            grosses.push(l.split.gross_amount_krw);
            items.push(json!({
                "orderId": l.order_id, "orderPublicId": l.order_public_id, "productId": l.product_id,
                "productName": l.product_name, "resourceId": l.resource_id, "buyerId": l.buyer_id,
                "grossAmountKrw": l.split.gross_amount_krw, "platformFeeKrw": l.split.platform_fee_krw,
                "netAmountKrw": l.split.net_amount_krw, "approvedAt": l.approved_at,
            }));
        }
        let totals = sum_splits(&grosses)?;
        let settlement = client.query_opt(SELECT_SETTLEMENT_BY_SELLER_PERIOD_SQL, &[&actor, &period])
            .await.map_err(map_pg_error)?.as_ref().map(project_settlement_row).transpose()?;
        Ok(json!({
            "sellerId": actor, "period": period, "settlement": settlement, "items": items,
            "totals": { "orderCount": items.len(), "grossAmountKrw": totals.gross_amount_krw, "platformFeeKrw": totals.platform_fee_krw, "netAmountKrw": totals.net_amount_krw },
        }))
    }))
}

pub fn get_my_settlement(pool: &PgRwPool, seller_id: &str, settlement_id: &str) -> Result<Value, PgRwError> {
    let (actor, id) = (require_actor_id(seller_id)?, require_lookup_id(settlement_id)?);
    pool.with_query_client(|client| Box::pin(async move {
        require_active_user_client(&client, &actor).await?;
        let row = client.query_opt(SELECT_OWNED_SETTLEMENT_BY_ID_SQL, &[&id, &actor])
            .await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
        let item_rows = client.query(SELECT_SETTLEMENT_ITEMS_SQL, &[&id]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(item_rows.len());
        for r in &item_rows { items.push(decode_item_row(r)?.2); }
        Ok(json!({ "settlement": project_settlement_row(&row)?, "items": items }))
    }))
}

pub fn get_admin_settlement(pool: &PgRwPool, admin_id: &str, settlement_id: &str) -> Result<Value, PgRwError> {
    let (actor, id) = (require_actor_id(admin_id)?, require_lookup_id(settlement_id)?);
    pool.with_query_client(|client| Box::pin(async move {
        require_staff_read_client(&client, &actor).await?;
        let row = client.query_opt(SELECT_SETTLEMENT_BY_ID_SQL, &[&id])
            .await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
        let item_rows = client.query(SELECT_SETTLEMENT_ITEMS_SQL, &[&id]).await.map_err(map_pg_error)?;
        let (mut decoded, mut order_ids) = (Vec::with_capacity(item_rows.len()), Vec::with_capacity(item_rows.len()));
        for r in &item_rows {
            let d = decode_item_row(r)?;
            if let Some(ref oid) = d.0 { order_ids.push(oid.clone()); }
            decoded.push(d);
        }
        let mut balances: BTreeMap<String, i32> = BTreeMap::new();
        if !order_ids.is_empty() {
            for r in client.query(SELECT_ORDER_BALANCES_SQL, &[&order_ids]).await.map_err(map_pg_error)? {
                balances.insert(col_s(&r, 0)?, col_i32(&r, 1)?);
            }
        }
        let mut any_refund = false;
        let items: Vec<Value> = decoded.into_iter().map(|(oid, gross, mut view)| {
            let current = oid.as_deref().and_then(|id| balances.get(id).copied());
            let detected = current.is_some_and(|bal| bal < gross);
            any_refund |= detected;
            view["refundDetected"] = json!(detected);
            view["currentBalanceAmountKrw"] = json!(current);
            view
        }).collect();
        Ok(json!({ "settlement": project_settlement_row(&row)?, "items": items, "refundDetected": any_refund }))
    }))
}

// ── 판매자·관리자 쓰기 (with_rw_tx 단일 트랜잭션·CAS) ────────────────────────

pub fn generate_settlements(pool: &PgRwPool, admin_id: &str, raw_period: &str, now_ms: u64) -> Result<Value, PgRwError> {
    let (actor, raw_owned, now_iso) = (require_actor_id(admin_id)?, raw_period.to_string(), format_iso8601_utc(now_ms));
    pool.with_rw_tx(|tx| Box::pin(async move {
        require_admin_mutation_tx(tx, &actor).await?;
        let period = parse_period(&raw_owned)?;
        if !is_period_closed(&period, now_ms) {
            return Err(PgRwError::BadRequest(PERIOD_NOT_CLOSED_MSG.into()));
        }
        let (from_ms, to_ms) = kst_period_range_ms(&period).ok_or_else(|| PgRwError::BadRequest(PERIOD_INVALID_MSG.into()))?;
        let (from_iso, to_iso) = (format_iso8601_utc(from_ms), format_iso8601_utc(to_ms));
        let sale_rows = tx.query(SELECT_LIVE_SALES_IN_PERIOD_SQL, &[&from_iso, &to_iso]).await.map_err(map_pg_error)?;
        let mut by_seller: BTreeMap<String, Vec<SaleLine>> = BTreeMap::new();
        for row in &sale_rows {
            by_seller.entry(col_s(row, 0)?).or_default().push(decode_sale_line(row, 1)?);
        }
        let (mut created, mut skipped) = (Vec::new(), Vec::new());
        for (seller_id, sales) in by_seller {
            if let Some(existing) = tx.query_opt(SELECT_SETTLEMENT_ID_BY_SELLER_PERIOD_SQL, &[&seller_id, &period]).await.map_err(map_pg_error)? {
                skipped.push(json!({ "sellerId": seller_id, "settlementId": col_s(&existing, 0)? }));
                continue;
            }
            let grosses: Vec<i32> = sales.iter().map(|s| s.split.gross_amount_krw).collect();
            let split = sum_splits(&grosses)?;
            let count = i32::try_from(sales.len()).map_err(|_| PgRwError::Unavailable("order count exceeds i32".into()))?;
            let sid = random_uuid_v4();
            let Some(header_row) = tx.query_opt(
                INSERT_SETTLEMENT_ON_CONFLICT_SQL,
                &[&sid, &seller_id, &period, &split.gross_amount_krw, &split.platform_fee_krw, &split.net_amount_krw, &count, &now_iso],
            ).await.map_err(map_pg_error)? else {
                let existing = tx.query_opt(SELECT_SETTLEMENT_ID_BY_SELLER_PERIOD_SQL, &[&seller_id, &period])
                    .await.map_err(map_pg_error)?.ok_or_else(conflict)?;
                skipped.push(json!({ "sellerId": seller_id, "settlementId": col_s(&existing, 0)? }));
                continue;
            };
            insert_items_tx(tx, &sid, &sales, &now_iso).await?;
            let details = json!({ "sellerId": seller_id, "period": period, "netAmountKrw": split.net_amount_krw, "orderCount": count });
            log_admin_audit_tx(tx, &actor, "MARKETPLACE_SETTLEMENT_GENERATE", &sid, &details).await?;
            created.push(project_settlement_row(&header_row)?);
        }
        Ok(json!({ "period": period, "created": created, "skipped": skipped, "generatedAt": now_iso }))
    }))
}

fn seller_transition(pool: &PgRwPool, seller_id: &str, settlement_id: &str, is_request: bool, now_ms: u64) -> Result<Value, PgRwError> {
    let (actor, id, now_iso) = (require_actor_id(seller_id)?, require_lookup_id(settlement_id)?, format_iso8601_utc(now_ms));
    let (target, sql) = if is_request { ("requested", CAS_REQUEST_SETTLEMENT_SQL) } else { ("pending", CAS_CANCEL_REQUEST_SQL) };
    pool.with_rw_tx(|tx| Box::pin(async move {
        require_active_user_tx(tx, &actor).await?;
        let cur = lock_settlement_tx(tx, &id, Some(&actor)).await?;
        if !can_transition(&cur.status, target) { return Err(invalid_transition(&cur.status, target)); }
        if is_request && cur.net_amount_krw <= 0 { return Err(PgRwError::BadRequest(ZERO_AMOUNT_MSG.into())); }
        let row = tx.query_opt(sql, &[&id, &actor, &now_iso, &cur.status]).await.map_err(map_pg_error)?.ok_or_else(conflict)?;
        Ok(json!({ "settlement": project_settlement_row(&row)? }))
    }))
}

fn admin_transition(pool: &PgRwPool, admin_id: &str, settlement_id: &str, action: AdminAction, now_ms: u64) -> Result<Value, PgRwError> {
    let (actor, id, now_iso) = (require_actor_id(admin_id)?, require_lookup_id(settlement_id)?, format_iso8601_utc(now_ms));
    pool.with_rw_tx(|tx| Box::pin(async move {
        require_admin_mutation_tx(tx, &actor).await?;
        let cur = lock_settlement_tx(tx, &id, None).await?;
        let mut is_pay = false;
        let (res, audit_action, details) = match action {
            AdminAction::Approve { note } => {
                if !can_transition(&cur.status, "approved") { return Err(invalid_transition(&cur.status, "approved")); }
                (tx.query_opt(CAS_APPROVE_SETTLEMENT_SQL, &[&id, &now_iso, &note, &actor, &cur.status]).await,
                 "MARKETPLACE_SETTLEMENT_APPROVE", json!({ "sellerId": cur.seller_id, "period": cur.period, "note": note }))
            }
            AdminAction::Return { note } => {
                if !can_transition(&cur.status, "pending") { return Err(invalid_transition(&cur.status, "pending")); }
                (tx.query_opt(CAS_RETURN_SETTLEMENT_SQL, &[&id, &now_iso, &note, &actor, &cur.status]).await,
                 "MARKETPLACE_SETTLEMENT_RETURN", json!({ "sellerId": cur.seller_id, "period": cur.period, "note": note }))
            }
            AdminAction::Pay { payout_ref, note } => {
                if !can_transition(&cur.status, "paid") { return Err(invalid_transition(&cur.status, "paid")); }
                is_pay = true;
                (tx.query_opt(CAS_PAY_SETTLEMENT_SQL, &[&id, &now_iso, &payout_ref, &note, &actor, &cur.status]).await,
                 "MARKETPLACE_SETTLEMENT_PAY", json!({ "sellerId": cur.seller_id, "period": cur.period, "netAmountKrw": cur.net_amount_krw, "payoutReference": payout_ref }))
            }
            AdminAction::Hold { reason } => {
                if !can_transition(&cur.status, "on_hold") { return Err(invalid_transition(&cur.status, "on_hold")); }
                if reason.is_empty() { return Err(PgRwError::BadRequest(HOLD_REASON_REQUIRED_MSG.into())); }
                (tx.query_opt(CAS_HOLD_SETTLEMENT_SQL, &[&id, &now_iso, &reason, &actor, &cur.status]).await,
                 "MARKETPLACE_SETTLEMENT_HOLD", json!({ "sellerId": cur.seller_id, "period": cur.period, "reason": reason }))
            }
            AdminAction::Release => {
                if cur.status != "on_hold" { return Err(PgRwError::BadRequest(RELEASE_ONLY_HOLD_MSG.into())); }
                let restore = cur.previous_status.as_deref().filter(|s| matches!(*s, "pending" | "requested" | "approved")).unwrap_or("pending");
                (tx.query_opt(CAS_RELEASE_SETTLEMENT_SQL, &[&id, &restore, &actor, &now_iso]).await,
                 "MARKETPLACE_SETTLEMENT_RELEASE", json!({ "sellerId": cur.seller_id, "period": cur.period, "restoredStatus": restore }))
            }
        };
        let row = res.map_err(map_pg_error)?.ok_or_else(conflict)?;
        log_admin_audit_tx(tx, &actor, audit_action, &id, &details).await?;
        let mut out = json!({ "settlement": project_settlement_row(&row)? });
        if is_pay { out["paymentNote"] = json!(PAY_LEDGER_NOTE); }
        Ok(out)
    }))
}

pub fn request_settlement(pool: &PgRwPool, seller_id: &str, id: &str, now_ms: u64) -> Result<Value, PgRwError> {
    seller_transition(pool, seller_id, id, true, now_ms)
}
pub fn cancel_request(pool: &PgRwPool, seller_id: &str, id: &str, now_ms: u64) -> Result<Value, PgRwError> {
    seller_transition(pool, seller_id, id, false, now_ms)
}
pub fn approve_settlement(pool: &PgRwPool, admin_id: &str, id: &str, body: &Value, now_ms: u64) -> Result<Value, PgRwError> {
    admin_transition(pool, admin_id, id, AdminAction::Approve { note: bounded_utf16(body.get("note").and_then(Value::as_str), 500)? }, now_ms)
}
pub fn return_settlement(pool: &PgRwPool, admin_id: &str, id: &str, body: &Value, now_ms: u64) -> Result<Value, PgRwError> {
    admin_transition(pool, admin_id, id, AdminAction::Return { note: bounded_utf16(body.get("note").and_then(Value::as_str), 500)? }, now_ms)
}
pub fn pay_settlement(pool: &PgRwPool, admin_id: &str, id: &str, body: &Value, now_ms: u64) -> Result<Value, PgRwError> {
    admin_transition(pool, admin_id, id, AdminAction::Pay {
        payout_ref: bounded_utf16(body.get("payoutReference").and_then(Value::as_str), 200)?,
        note: bounded_utf16(body.get("note").and_then(Value::as_str), 500)?,
    }, now_ms)
}
pub fn hold_settlement(pool: &PgRwPool, admin_id: &str, id: &str, body: &Value, now_ms: u64) -> Result<Value, PgRwError> {
    admin_transition(pool, admin_id, id, AdminAction::Hold { reason: bounded_utf16(body.get("reason").and_then(Value::as_str), 500)? }, now_ms)
}
pub fn release_settlement(pool: &PgRwPool, admin_id: &str, id: &str, now_ms: u64) -> Result<Value, PgRwError> {
    admin_transition(pool, admin_id, id, AdminAction::Release, now_ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::parse_iso8601_ms;

    const ALL_SQL: [&str; 26] = [
        SELECT_ACTIVE_USER_SQL, SELECT_ACTIVE_USER_FOR_SHARE_SQL, SELECT_STAFF_SQL,
        SELECT_AUDIT_ACTOR_SQL, INSERT_ADMIN_AUDIT_LOG_SQL, LIST_SETTLEMENTS_SQL,
        SELECT_SETTLEMENT_BY_SELLER_PERIOD_SQL, SELECT_SETTLEMENT_ID_BY_SELLER_PERIOD_SQL,
        SELECT_SETTLEMENT_BY_ID_SQL, SELECT_OWNED_SETTLEMENT_BY_ID_SQL,
        LOCK_SETTLEMENT_FOR_UPDATE_SQL, LOCK_OWNED_SETTLEMENT_FOR_UPDATE_SQL,
        SELECT_SETTLEMENT_ITEMS_SQL, SELECT_LIVE_SALES_BY_SELLER_SQL,
        SELECT_LIVE_SALES_IN_PERIOD_SQL, SELECT_SELLER_SALES_BY_MONTH_SQL,
        SELECT_ORDER_BALANCES_SQL, INSERT_SETTLEMENT_ON_CONFLICT_SQL,
        INSERT_SETTLEMENT_ITEMS_BATCH_SQL, CAS_REQUEST_SETTLEMENT_SQL, CAS_CANCEL_REQUEST_SQL,
        CAS_APPROVE_SETTLEMENT_SQL, CAS_RETURN_SETTLEMENT_SQL, CAS_PAY_SETTLEMENT_SQL,
        CAS_HOLD_SETTLEMENT_SQL, CAS_RELEASE_SETTLEMENT_SQL,
    ];
    const QUERY_CLIENT_SQL: [&str; 10] = [
        SELECT_ACTIVE_USER_SQL, SELECT_STAFF_SQL, LIST_SETTLEMENTS_SQL,
        SELECT_SETTLEMENT_BY_SELLER_PERIOD_SQL, SELECT_SETTLEMENT_BY_ID_SQL,
        SELECT_OWNED_SETTLEMENT_BY_ID_SQL, SELECT_SETTLEMENT_ITEMS_SQL,
        SELECT_LIVE_SALES_BY_SELLER_SQL, SELECT_SELLER_SALES_BY_MONTH_SQL,
        SELECT_ORDER_BALANCES_SQL,
    ];

    fn placeholders(stmt: &str) -> BTreeSet<u32> {
        let (bytes, mut found, mut i) = (stmt.as_bytes(), BTreeSet::new(), 0);
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > start { found.insert(stmt[start..end].parse().expect("placeholder index")); i = end; continue; }
            }
            i += 1;
        }
        found
    }

    #[test]
    fn sql_enforces_zero_ddl_sequential_params_utc_audit_and_ro_lock_freedom() {
        assert_eq!((FEE_RATE_NUMERATOR, FEE_RATE_DENOMINATOR), (20, 100));
        assert!(INSERT_SETTLEMENT_ON_CONFLICT_SQL.contains("20, 100, 'KRW'"));
        for stmt in ALL_SQL {
            let up = stmt.to_ascii_uppercase();
            for bad in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE ", "CREATOR_MARKETPLACE_RESOURCE", "PREVIOUS_REVIEWED_BY"] {
                assert!(!up.contains(bad), "forbidden token {bad:?} in:\n{stmt}");
            }
            let ph = placeholders(stmt);
            assert_eq!(ph, (1..=ph.len() as u32).collect::<BTreeSet<_>>(), "bad params:\n{stmt}");
            if stmt.contains("FROM public.commerce_order") && stmt != SELECT_ORDER_BALANCES_SQL {
                assert!(stmt.contains(r#""productType" = 'market-resource'"#));
                assert!(stmt.contains("provider <> 'studio_credit'"));
                assert!(stmt.contains(r#"split_part("productId", '/', 1)"#));
            }
            if stmt != SELECT_SELLER_SALES_BY_MONTH_SQL {
                let tc = stmt.matches("to_char(").count();
                assert_eq!(tc, stmt.matches("AT TIME ZONE 'UTC'").count());
                assert_eq!(tc, stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count());
            } else {
                assert!(stmt.contains("AT TIME ZONE 'Asia/Seoul'"));
            }
        }
        assert!(INSERT_ADMIN_AUDIT_LOG_SQL.contains("timezone('UTC', now())"));
        assert!(INSERT_SETTLEMENT_ON_CONFLICT_SQL.contains(r#"ON CONFLICT ("sellerId", period) DO NOTHING"#));
        for ro in QUERY_CLIENT_SQL {
            let up = ro.to_ascii_uppercase();
            assert!(!up.contains("FOR SHARE") && !up.contains("FOR UPDATE"), "row lock in RO SQL:\n{ro}");
        }
    }

    #[test]
    fn fee_math_splits_per_order_before_summing_and_guards_i32_overflow() {
        assert_eq!(split_amount(0).unwrap(), AmountSplit::default());
        assert_eq!(split_amount(-500).unwrap(), AmountSplit::default());
        assert_eq!(split_amount(10_000).unwrap(), AmountSplit { gross_amount_krw: 10_000, platform_fee_krw: 2_000, net_amount_krw: 8_000 });
        assert_eq!(split_amount(1_004).unwrap(), AmountSplit { gross_amount_krw: 1_004, platform_fee_krw: 200, net_amount_krw: 804 });
        assert_eq!(sum_splits(&[1, 1, 1, 1, 1]).unwrap(), AmountSplit { gross_amount_krw: 5, platform_fee_krw: 0, net_amount_krw: 5 });
        assert_eq!(sum_splits(&[3, 3, 3, 3, 3]).unwrap(), AmountSplit { gross_amount_krw: 15, platform_fee_krw: 0, net_amount_krw: 15 });
        let max_split = split_amount(i32::MAX).unwrap();
        assert_eq!((max_split.platform_fee_krw, max_split.net_amount_krw + max_split.platform_fee_krw), (429_496_729, i32::MAX));
        assert!(sum_splits(&[i32::MAX, 1]).is_err());
    }

    #[test]
    fn state_transitions_period_bounds_limits_and_error_codes_match_contract() {
        for (from, allowed) in [
            ("pending", &["requested", "on_hold"][..]),
            ("requested", &["pending", "approved", "on_hold"][..]),
            ("approved", &["pending", "paid", "on_hold"][..]),
            ("paid", &[][..]),
            ("on_hold", &[][..]),
        ] {
            for to in STATUSES { assert_eq!(can_transition(from, to), allowed.contains(&to), "{from} -> {to}"); }
        }
        assert_eq!(parse_period("2026-01").unwrap(), "2026-01");
        assert!(parse_period("2026-13").is_err() && parse_period("2026-00").is_err() && parse_period("2026-120").is_err());
        assert_eq!(bad_request_code(PERIOD_INVALID_MSG), Some("marketplace_settlement_period_invalid"));
        assert_eq!(bad_request_code(PERIOD_NOT_CLOSED_MSG), Some("marketplace_settlement_period_not_closed"));
        assert_eq!(bad_request_code(ZERO_AMOUNT_MSG), Some("marketplace_settlement_zero_amount"));
        assert_eq!(bad_request_code(HOLD_REASON_REQUIRED_MSG), Some("marketplace_settlement_hold_reason_required"));
        assert_eq!(bad_request_code(RELEASE_ONLY_HOLD_MSG), Some("marketplace_settlement_invalid_transition"));
        assert_eq!(bad_request_code("지급 완료 상태는 대기(으)로 바꿀 수 없어요."), Some("marketplace_settlement_invalid_transition"));
        let before = parse_iso8601_ms("2026-01-31T14:59:59.999Z").unwrap() as u64;
        let start = parse_iso8601_ms("2026-01-31T15:00:00.000Z").unwrap() as u64;
        assert!(!is_period_closed("2026-01", before) && is_period_closed("2026-01", start) && !is_period_closed("2026-02", start));
        assert_eq!(kst_period_for_ms(start), "2026-02");
        assert_eq!((clamp_limit(0), clamp_limit(25), clamp_limit(500)), (100, 25, 200));
        assert_eq!((parse_limit(None), parse_limit(Some("0")), parse_limit(Some("999"))), (100, 100, 200));
        assert_eq!((filter_status(Some("bogus")), filter_status(Some("on_hold")).as_deref()), (None, Some("on_hold")));
        assert_eq!(bounded_utf16(Some("  안녕  "), 1).unwrap(), "안");
        assert!(bounded_utf16(Some("bad\0text"), 20).is_err());
    }
}
