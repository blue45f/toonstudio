#![forbid(unsafe_code)]
//! `public.supporter_payment` · `public.supporter_funding_setting` PostgreSQL 17 직접 읽기/쓰기 저장소.
//! - 정본 스키마: `0071_supporter_payments.sql` (모든 시각 컬럼 `timestamptz`, 자동 DDL 금지).
//! - Toss HTTP 호출 중 DB 트랜잭션을 열지 않는다(`prepare_*` 커밋 -> HTTP -> `apply_verified_*`).
//! - `confirmIdempotencyKey`·`cancelIdempotencyKey`는 DTO·Debug·오류 문구에 절대 노출하지 않는다.
//! - `with_query_client` 경로 SQL은 `FOR SHARE`/`FOR UPDATE` 없는 순수 읽기 전용으로 유지한다.
//! - 관리자 조회/변경은 `membership_wallet`의 활성 계정 검증(`status = 'active'`)을 재사용한다.

use std::fmt;

use serde::Serialize;
use tokio_postgres::Row;
use url::Url;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::corporate_b2b::validation::{kst_period_for_ms, kst_period_range_ms};
use crate::pg_rw::membership_wallet::{
    decode_err, map_pg_error, require_admin_mutation_tx, require_staff_read_tx,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const ORDER_NAME: &str = "ToonStudio 운영비 후원";
pub const SUPPORTER_TERMS_VERSION: &str = "supporter-operations-support-2026-09-18";
pub const SUPPORTER_PAYMENT_MIN_WON: i32 = 1_000;
pub const SUPPORTER_PAYMENT_MAX_WON: i32 = 1_000_000;
pub const SUPPORTER_DEFAULT_MONTHLY_GOAL_WON: i32 = 300_000;
pub const SUPPORTER_MAX_MONTHLY_GOAL_WON: i32 = 100_000_000;
pub const ORDER_WINDOW_MS: u64 = 10 * 60 * 1_000;
pub const MAX_ORDERS_PER_WINDOW: i64 = 300;
pub const PUBLIC_WALL_LIMIT: i64 = 24;
pub const DEFAULT_ADMIN_LIST_LIMIT: i64 = 100;
pub const MAX_ADMIN_LIST_LIMIT: i64 = 500;
pub const SUPPORTER_PAYMENT_STATUSES: [&str; 8] = [
    "READY", "IN_PROGRESS", "WAITING_FOR_DEPOSIT", "DONE",
    "CANCELED", "PARTIAL_CANCELED", "ABORTED", "EXPIRED",
];

const DB_UNAVAILABLE_MSG: &str = "후원 결제 저장소에 연결할 수 없어요.";
const INVALID_INPUT_MSG: &str = "후원 결제 입력 내용을 확인해 주세요.";
const CONFLICT_MSG: &str = "후원 결제 상태가 충돌했어요. 잠시 후 다시 확인해 주세요.";
const INVALID_ORDER_ID_MSG: &str = "주문번호를 확인해 주세요.";
const INVALID_PAYMENT_ID_MSG: &str = "결제 ID를 확인해 주세요.";
const ORDER_NOT_FOUND_MSG: &str = "후원 주문을 찾을 수 없어요.";
const PAYMENT_NOT_FOUND_MSG: &str = "후원 결제를 찾을 수 없어요.";
const RATE_LIMIT_MSG: &str = "결제 요청이 많아요. 잠시 후 다시 시도해 주세요.";
const VIRTUAL_ACCOUNT_CANCEL_MSG: &str = "입금 완료 가상계좌는 환불계좌 확인이 필요해 Toss 결제관리에서 처리해 주세요.";
const RESPONSE_VERIFY_MSG: &str = "결제 응답을 확인할 수 없어요.";

macro_rules! public_row_cols {
    () => {
        r#""orderId"::text, amount::int4, currency::text, "providerStatus"::text, mode::text, method::text, "receiptUrl"::text, ("paymentKey" IS NOT NULL), to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
    };
}

macro_rules! admin_row_cols {
    () => {
        r#"id::text, "orderId"::text, amount::int4, "balanceAmount"::int4, currency::text, "providerStatus"::text, mode::text, "supporterName"::text, visibility::text, "showAmount", "showMessage", "publicHidden", message::text, method::text, "receiptUrl"::text, "cancelReason"::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
    };
}

// 읽기 전용 (`with_query_client`, `FOR SHARE`/`FOR UPDATE` 미사용)
const SELECT_FUNDING_SETTINGS_SQL: &str = r#"SELECT id::text, "monthlyGoalAmount"::int4, "publicWallEnabled", to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.supporter_funding_setting WHERE id = 'default' LIMIT 1"#;
const AGG_FUNDING_SUMMARY_SQL: &str = r#"SELECT COALESCE(SUM("balanceAmount"), 0)::int8, COUNT(*)::int8 FROM public.supporter_payment WHERE mode = $1::text AND "providerStatus" IN ('DONE', 'PARTIAL_CANCELED') AND "approvedAt" IS NOT NULL AND "approvedAt" >= $2::text::timestamptz AND "approvedAt" < $3::text::timestamptz"#;
const LIST_PUBLIC_SUPPORTERS_SQL: &str = r#"SELECT "supporterName"::text, visibility::text, "balanceAmount"::int4, "showAmount", "showMessage", message::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.supporter_payment WHERE mode = $1::text AND visibility = 'name' AND "publicHidden" = false AND "providerStatus" IN ('DONE', 'PARTIAL_CANCELED') AND "approvedAt" IS NOT NULL ORDER BY "approvedAt" DESC, id ASC LIMIT $2::int8"#;
const SELECT_ORDER_BY_ORDER_ID_SQL: &str = concat!("SELECT ", public_row_cols!(), r#" FROM public.supporter_payment WHERE "orderId" = $1::text LIMIT 1"#);
const FIND_ORDER_FOR_WEBHOOK_SQL: &str = r#"SELECT id::text, "orderId"::text, amount::int4, mode::text, "paymentKey"::text FROM public.supporter_payment WHERE ($1::text IS NOT NULL AND "orderId" = $1::text) OR ($2::text IS NOT NULL AND "paymentKey" = $2::text) ORDER BY CASE WHEN $2::text IS NOT NULL AND "paymentKey" = $2::text THEN 0 ELSE 1 END, "createdAt" DESC LIMIT 1"#;

// 쓰기 / 잠금 / 스태프 검증 경로 (`with_rw_tx`)
const ADVISORY_LOCK_ORDER_RATE_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext('supporter-payment-order-rate'))"#;
const COUNT_RECENT_ORDERS_SQL: &str = r#"SELECT COUNT(*)::int8 FROM public.supporter_payment WHERE "createdAt" >= $1::text::timestamptz"#;
const INSERT_ORDER_SQL: &str = r#"INSERT INTO public.supporter_payment (id, "orderId", amount, "balanceAmount", currency, "orderName", "supporterName", message, visibility, "showAmount", "showMessage", "publicHidden", "termsVersion", mode, "providerStatus", "confirmIdempotencyKey", "cancelIdempotencyKey", method, "receiptUrl", "cancelReason", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::int4, $3::int4, 'KRW', $4::text, $5::text, $6::text, $7::text, $8::bool, $9::bool, false, $10::text, $11::text, 'READY', $12::text, NULL, '', '', '', now(), now())"#;
const CHECK_PAYMENT_KEY_CONFLICT_SQL: &str = r#"SELECT id::text FROM public.supporter_payment WHERE "paymentKey" = $1::text AND "orderId" <> $2::text LIMIT 1"#;
const LOCK_ORDER_FOR_CONFIRM_SQL: &str = concat!("SELECT ", public_row_cols!(), r#", id::text, "paymentKey"::text, "confirmIdempotencyKey"::text FROM public.supporter_payment WHERE "orderId" = $1::text FOR UPDATE"#);
const LOCK_ORDER_FOR_RECONCILE_SQL: &str = r#"SELECT id::text, "orderId"::text, amount::int4, "balanceAmount"::int4, "providerStatus"::text, "paymentKey"::text, method::text, "receiptUrl"::text, "cancelReason"::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.supporter_payment WHERE "orderId" = $1::text FOR UPDATE"#;
const UPDATE_RECONCILED_PAYMENT_SQL: &str = concat!(r#"UPDATE public.supporter_payment SET "paymentKey" = $2::text, "providerStatus" = $3::text, "balanceAmount" = $4::int4, method = $5::text, "receiptUrl" = $6::text, "approvedAt" = $7::text::timestamptz, "canceledAt" = $8::text::timestamptz, "webhookVerifiedAt" = $9::text::timestamptz, "cancelReason" = $10::text, "updatedAt" = now() WHERE id = $1::text RETURNING "#, public_row_cols!());
const LOCK_PAYMENT_FOR_CANCEL_SQL: &str = concat!("SELECT ", admin_row_cols!(), r#", "paymentKey"::text, "cancelIdempotencyKey"::text FROM public.supporter_payment WHERE id = $1::text FOR UPDATE"#);
const PERSIST_CANCEL_IDEMPOTENCY_KEY_SQL: &str = r#"UPDATE public.supporter_payment SET "cancelIdempotencyKey" = COALESCE("cancelIdempotencyKey", $2::text), "updatedAt" = now() WHERE id = $1::text RETURNING "cancelIdempotencyKey"::text"#;
const LIST_ADMIN_PAYMENTS_SQL: &str = concat!("SELECT ", admin_row_cols!(), r#" FROM public.supporter_payment WHERE ($1::text IS NULL OR "providerStatus" = $1::text) AND ($2::text IS NULL OR mode = $2::text) AND ($3::text IS NULL OR ("orderId" ILIKE $3::text ESCAPE '\' OR "supporterName" ILIKE $3::text ESCAPE '\' OR message ILIKE $3::text ESCAPE '\')) ORDER BY "createdAt" DESC, id ASC LIMIT $4::int8"#);
const COUNT_ADMIN_PAYMENTS_SQL: &str = r#"SELECT COUNT(*)::int8 FROM public.supporter_payment WHERE ($1::text IS NULL OR "providerStatus" = $1::text) AND ($2::text IS NULL OR mode = $2::text) AND ($3::text IS NULL OR ("orderId" ILIKE $3::text ESCAPE '\' OR "supporterName" ILIKE $3::text ESCAPE '\' OR message ILIKE $3::text ESCAPE '\'))"#;
const ADMIN_SUMMARY_STATS_SQL: &str = r#"SELECT COALESCE(SUM("balanceAmount") FILTER (WHERE "providerStatus" IN ('DONE', 'PARTIAL_CANCELED')), 0)::int8, COUNT(*) FILTER (WHERE "providerStatus" IN ('DONE', 'PARTIAL_CANCELED'))::int8, COUNT(*) FILTER (WHERE "providerStatus" = 'WAITING_FOR_DEPOSIT')::int8, COUNT(*) FILTER (WHERE "providerStatus" = 'CANCELED')::int8 FROM public.supporter_payment WHERE ($1::text IS NULL OR mode = $1::text)"#;
const UPSERT_FUNDING_SETTINGS_SQL: &str = r#"INSERT INTO public.supporter_funding_setting (id, "monthlyGoalAmount", "publicWallEnabled", "updatedAt") VALUES ('default', $1::int4, $2::bool, now()) ON CONFLICT (id) DO UPDATE SET "monthlyGoalAmount" = EXCLUDED."monthlyGoalAmount", "publicWallEnabled" = EXCLUDED."publicWallEnabled", "updatedAt" = now() RETURNING id::text, "monthlyGoalAmount"::int4, "publicWallEnabled", to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_PUBLIC_VISIBILITY_SQL: &str = concat!(r#"UPDATE public.supporter_payment SET "publicHidden" = $2::bool, "updatedAt" = now() WHERE id = $1::text RETURNING "#, admin_row_cols!());
const SELECT_ADMIN_PAYMENT_FOR_RESYNC_SQL: &str = r#"SELECT id::text, "orderId"::text, amount::int4, mode::text, "paymentKey"::text FROM public.supporter_payment WHERE id = $1::text LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupporterFundingSetting {
    pub id: String, pub monthly_goal_amount: i32, pub public_wall_enabled: bool, pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupporterFundingSummary {
    pub month: String, pub goal_amount: i32, pub supported_amount: i64, pub progress_percent: i32,
    pub supporter_count: i64, pub public_wall_enabled: bool, pub mode: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicSupporterWallEntry {
    pub display_name: String, pub amount: Option<i32>, pub message: String, pub supported_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupporterPaymentPublicEntry {
    pub order_id: String, pub amount: i32, pub currency: String, pub status: String, pub mode: String,
    pub method: String, pub receipt_url: String, pub can_resync: bool,
    pub approved_at: Option<String>, pub canceled_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupporterPaymentAdminEntry {
    pub id: String, pub order_id: String, pub amount: i32, pub balance_amount: i32, pub currency: String,
    pub status: String, pub mode: String, pub supporter_name: String, pub visibility: String,
    pub show_amount: bool, pub show_message: bool, pub public_hidden: bool, pub message: String,
    pub method: String, pub receipt_url: String, pub cancel_reason: String,
    pub approved_at: Option<String>, pub canceled_at: Option<String>,
    pub webhook_verified_at: Option<String>, pub created_at: String, pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminPaymentSummary {
    pub total_amount: i64, pub done_count: i64, pub waiting_count: i64, pub canceled_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminPaymentList {
    pub items: Vec<SupporterPaymentAdminEntry>, pub total: i64, pub summary: AdminPaymentSummary,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateOrderInput {
    pub amount: i32, pub supporter_name: String, pub message: String, pub visibility: String,
    pub show_amount: bool, pub show_message: bool, pub accepted_terms: bool, pub website: String, pub mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedOrder {
    pub order_id: String, pub order_name: &'static str, pub amount: i32, pub currency: &'static str, pub mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CreateOrderOutcome { SpamIgnored, Created(CreatedOrder) }

/// 서버 내부 Toss 승인 요청 전용 데이터 (`Serialize` 금지, `Debug`에서 멱등키 마스킹).
#[derive(Clone, PartialEq, Eq)]
pub struct ConfirmTarget {
    pub id: String, pub order_id: String, pub amount: i32, pub mode: String,
    pub payment_key: String, pub confirm_idempotency_key: String,
}
impl fmt::Debug for ConfirmTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ConfirmTarget").field("id", &self.id).field("order_id", &self.order_id)
            .field("amount", &self.amount).field("mode", &self.mode).field("confirm_idempotency_key", &"[redacted]").finish()
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrepareConfirmOutcome { AlreadySettled(SupporterPaymentPublicEntry), Ready(ConfirmTarget) }
/// 서버 내부 Toss 취소 요청 전용 데이터 (`Serialize` 금지, `Debug`에서 멱등키 마스킹).
#[derive(Clone, PartialEq, Eq)]
pub struct CancelTarget {
    pub id: String, pub order_id: String, pub amount: i32, pub mode: String,
    pub payment_key: String, pub reason: String, pub cancel_idempotency_key: String,
}
impl fmt::Debug for CancelTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CancelTarget").field("id", &self.id).field("order_id", &self.order_id)
            .field("amount", &self.amount).field("mode", &self.mode).field("cancel_idempotency_key", &"[redacted]").finish()
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrepareCancelOutcome { AlreadyCanceled(Box<SupporterPaymentAdminEntry>), Ready(CancelTarget) }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TossPaymentSnapshot {
    pub payment_key: String, pub order_id: String, pub status: String, pub currency: String,
    pub total_amount: i32, pub balance_amount: Option<i32>, pub method: Option<String>,
    pub receipt_url: Option<String>, pub approved_at_ms: Option<i64>, pub canceled_at_ms: Option<i64>,
}
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AdminPaymentFilters {
    pub status: Option<String>, pub mode: Option<String>, pub query: Option<String>, pub limit: Option<i64>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResyncTarget {
    pub id: String, pub order_id: String, pub amount: i32, pub mode: String, pub payment_key: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WebhookOrderLookup {
    pub id: String, pub order_id: String, pub amount: i32, pub mode: String, pub payment_key: Option<String>,
}

fn sanitized_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match map_pg_error(err) {
        PgRwError::Conflict { .. } => PgRwError::Conflict { code: None, message: CONFLICT_MSG.into(), details: None },
        PgRwError::BadRequest(_) => PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
        PgRwError::Unavailable(_) => PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()),
        other => other,
    }
}

fn sanitized_decode_err(err: tokio_postgres::Error) -> PgRwError {
    let _ = decode_err(err);
    PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into())
}

pub fn is_valid_order_id(raw: &str) -> bool {
    (6..=64).contains(&raw.len()) && raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
pub fn is_valid_status(status: &str) -> bool { SUPPORTER_PAYMENT_STATUSES.contains(&status) }
fn is_valid_mode(mode: &str) -> bool { matches!(mode, "test" | "live") }
fn validate_optional_mode(mode: Option<&str>) -> Result<Option<String>, PgRwError> {
    match mode.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(m) if is_valid_mode(m) => Ok(Some(m.to_string())),
        Some(_) => Err(PgRwError::BadRequest("결제 환경 필터를 확인해 주세요.".into())),
    }
}
fn validate_order_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || !is_valid_order_id(trimmed) { return Err(PgRwError::BadRequest(INVALID_ORDER_ID_MSG.into())); }
    Ok(trimmed.to_string())
}
fn validate_payment_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() || trimmed.encode_utf16().count() > 100 {
        return Err(PgRwError::BadRequest(INVALID_PAYMENT_ID_MSG.into()));
    }
    Ok(trimmed.to_string())
}
fn validate_payment_key(raw: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') { return Err(PgRwError::BadRequest("결제 키를 확인해 주세요.".into())); }
    let cleaned = clean_text(raw, 200);
    if matches!(cleaned.as_str(), "" | "." | "..") { return Err(PgRwError::BadRequest("결제 키를 확인해 주세요.".into())); }
    Ok(cleaned)
}
fn clean_text(raw: &str, max_utf16: usize) -> String {
    let mut len = 0_usize;
    raw.split_whitespace().collect::<Vec<_>>().join(" ").chars()
        .take_while(|c| { len += c.len_utf16(); len <= max_utf16 }).collect()
}
fn escape_like_pattern(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') { out.push('\\'); }
        out.push(ch);
    }
    out
}
fn safe_receipt_url(raw: Option<&str>) -> String {
    let Some(candidate) = raw.map(str::trim).filter(|s| !s.is_empty() && !s.contains('\0')) else { return String::new(); };
    let Ok(url) = Url::parse(candidate) else { return String::new(); };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() { return String::new(); }
    let normalized = url.to_string();
    if normalized.encode_utf16().count() > 1_000 { String::new() } else { normalized }
}
fn clamp_limit(limit: Option<i64>, max: i64) -> i64 {
    limit.filter(|&v| v >= 1).map_or(DEFAULT_ADMIN_LIST_LIMIT.min(max), |v| v.min(max))
}
fn calc_progress_percent(supported_amount: i64, goal_amount: i32) -> i32 {
    if goal_amount <= 0 || supported_amount <= 0 { return 0; }
    let goal = i128::from(goal_amount);
    ((i128::from(supported_amount) * 100 + goal / 2) / goal).min(999) as i32
}
fn is_regressing_status(current: &str, incoming: &str) -> bool {
    match current {
        "CANCELED" => incoming != "CANCELED",
        "PARTIAL_CANCELED" => !matches!(incoming, "PARTIAL_CANCELED" | "CANCELED"),
        "DONE" => !matches!(incoming, "DONE" | "PARTIAL_CANCELED" | "CANCELED"),
        "WAITING_FOR_DEPOSIT" => matches!(incoming, "READY" | "IN_PROGRESS"),
        _ => false,
    }
}
struct ExistingReconcileRow {
    id: String, amount: i32, balance_amount: i32, status: String, payment_key: Option<String>,
    method: String, receipt_url: String, cancel_reason: String,
    approved_at: Option<String>, canceled_at: Option<String>, webhook_verified_at: Option<String>,
}
struct ReconciledUpdate {
    status: String, balance_amount: i32, method: String, receipt_url: String,
    approved_at: Option<String>, canceled_at: Option<String>,
    webhook_verified_at: Option<String>, cancel_reason: String,
}
fn resolve_reconciled_update(
    existing: &ExistingReconcileRow, snapshot: &TossPaymentSnapshot,
    from_webhook: bool, cancel_reason: Option<&str>, now_iso: &str,
) -> ReconciledUpdate {
    let webhook_verified_at = if from_webhook { Some(now_iso.to_string()) } else { existing.webhook_verified_at.clone() };
    if is_regressing_status(&existing.status, &snapshot.status) {
        return ReconciledUpdate {
            status: existing.status.clone(), balance_amount: existing.balance_amount,
            method: existing.method.clone(), receipt_url: existing.receipt_url.clone(),
            approved_at: existing.approved_at.clone(), canceled_at: existing.canceled_at.clone(),
            webhook_verified_at, cancel_reason: existing.cancel_reason.clone(),
        };
    }
    let cancel_reason = if matches!(snapshot.status.as_str(), "CANCELED" | "PARTIAL_CANCELED") {
        cancel_reason.map(ToOwned::to_owned).unwrap_or_else(|| existing.cancel_reason.clone())
    } else {
        existing.cancel_reason.clone()
    };
    let incoming_bal = snapshot.balance_amount.unwrap_or(existing.amount).clamp(0, existing.amount);
    let balance_amount = if matches!(existing.status.as_str(), "CANCELED" | "PARTIAL_CANCELED" | "DONE") {
        incoming_bal.min(existing.balance_amount)
    } else { incoming_bal };
    let method = snapshot.method.as_deref().map(|s| s.replace('\0', "")).filter(|s| !s.is_empty()).unwrap_or_else(|| existing.method.clone());
    let cleaned_receipt = safe_receipt_url(snapshot.receipt_url.as_deref());
    let receipt_url = if cleaned_receipt.is_empty() { existing.receipt_url.clone() } else { cleaned_receipt };
    let approved_at = snapshot.approved_at_ms.and_then(|ms| u64::try_from(ms).ok()).map(format_iso8601_utc).or_else(|| existing.approved_at.clone());
    let canceled_at = snapshot.canceled_at_ms.and_then(|ms| u64::try_from(ms).ok()).map(format_iso8601_utc).or_else(|| existing.canceled_at.clone());
    ReconciledUpdate { status: snapshot.status.clone(), balance_amount, method, receipt_url, approved_at, canceled_at, webhook_verified_at, cancel_reason }
}
fn default_funding_setting() -> SupporterFundingSetting {
    SupporterFundingSetting { id: "default".into(), monthly_goal_amount: SUPPORTER_DEFAULT_MONTHLY_GOAL_WON, public_wall_enabled: true, updated_at: format_iso8601_utc(0) }
}
fn decode_funding_setting(row: &Row) -> Result<SupporterFundingSetting, PgRwError> {
    let d = sanitized_decode_err;
    Ok(SupporterFundingSetting { id: row.try_get(0).map_err(d)?, monthly_goal_amount: row.try_get(1).map_err(d)?, public_wall_enabled: row.try_get(2).map_err(d)?, updated_at: row.try_get(3).map_err(d)? })
}
fn decode_opt_setting(row: Option<Row>) -> Result<SupporterFundingSetting, PgRwError> {
    Ok(row.map(|r| decode_funding_setting(&r)).transpose()?.unwrap_or_else(default_funding_setting))
}
fn decode_public_entry(row: &Row) -> Result<SupporterPaymentPublicEntry, PgRwError> {
    let d = sanitized_decode_err;
    Ok(SupporterPaymentPublicEntry {
        order_id: row.try_get(0).map_err(d)?, amount: row.try_get(1).map_err(d)?, currency: row.try_get(2).map_err(d)?,
        status: row.try_get(3).map_err(d)?, mode: row.try_get(4).map_err(d)?, method: row.try_get(5).map_err(d)?,
        receipt_url: row.try_get(6).map_err(d)?, can_resync: row.try_get(7).map_err(d)?,
        approved_at: row.try_get(8).map_err(d)?, canceled_at: row.try_get(9).map_err(d)?,
    })
}
fn decode_admin_entry(row: &Row) -> Result<SupporterPaymentAdminEntry, PgRwError> {
    let d = sanitized_decode_err;
    let raw_name: String = row.try_get(7).map_err(d)?;
    let visibility: String = row.try_get(8).map_err(d)?;
    let supporter_name = if visibility == "name" { raw_name } else { String::new() };
    Ok(SupporterPaymentAdminEntry {
        id: row.try_get(0).map_err(d)?, order_id: row.try_get(1).map_err(d)?, amount: row.try_get(2).map_err(d)?,
        balance_amount: row.try_get(3).map_err(d)?, currency: row.try_get(4).map_err(d)?, status: row.try_get(5).map_err(d)?,
        mode: row.try_get(6).map_err(d)?, supporter_name, visibility,
        show_amount: row.try_get(9).map_err(d)?, show_message: row.try_get(10).map_err(d)?,
        public_hidden: row.try_get(11).map_err(d)?, message: row.try_get(12).map_err(d)?,
        method: row.try_get(13).map_err(d)?, receipt_url: row.try_get(14).map_err(d)?,
        cancel_reason: row.try_get(15).map_err(d)?, approved_at: row.try_get(16).map_err(d)?,
        canceled_at: row.try_get(17).map_err(d)?, webhook_verified_at: row.try_get(18).map_err(d)?,
        created_at: row.try_get(19).map_err(d)?, updated_at: row.try_get(20).map_err(d)?,
    })
}
fn to_public_wall_entry(
    raw_name: String, visibility: &str, balance_amount: i32,
    show_amount: bool, show_message: bool, message: String, supported_at: String,
) -> Option<PublicSupporterWallEntry> {
    if visibility != "name" || raw_name.trim().encode_utf16().count() < 2 { return None; }
    Some(PublicSupporterWallEntry {
        display_name: raw_name, amount: show_amount.then_some(balance_amount),
        message: if show_message { message } else { String::new() }, supported_at,
    })
}
struct ValidatedCreateOrder {
    amount: i32, supporter_name: String, message: String, visibility: String,
    show_amount: bool, show_message: bool, mode: String,
}
fn validate_create_order(input: &CreateOrderInput) -> Result<Option<ValidatedCreateOrder>, PgRwError> {
    if [input.supporter_name.as_str(), input.message.as_str(), input.visibility.as_str(), input.website.as_str(), input.mode.as_str()].iter().any(|s| s.contains('\0')) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    if !is_valid_mode(&input.mode) { return Err(PgRwError::Unavailable("운영비 후원 결제가 현재 활성화되어 있지 않아요.".into())); }
    if !clean_text(&input.website, 300).is_empty() { return Ok(None); }
    if !(SUPPORTER_PAYMENT_MIN_WON..=SUPPORTER_PAYMENT_MAX_WON).contains(&input.amount) { return Err(PgRwError::BadRequest("후원 금액 범위를 확인해 주세요.".into())); }
    let named = match input.visibility.as_str() {
        "name" => true, "anonymous" => false,
        _ => return Err(PgRwError::BadRequest("후원자 공개 설정을 확인해 주세요.".into())),
    };
    if !input.accepted_terms { return Err(PgRwError::BadRequest("운영비 후원 및 환불 안내에 동의해 주세요.".into())); }
    let supporter_name = if named { clean_text(&input.supporter_name, 80) } else { String::new() };
    if named && supporter_name.encode_utf16().count() < 2 { return Err(PgRwError::BadRequest("공개할 후원자 이름을 2자 이상 입력해 주세요.".into())); }
    Ok(Some(ValidatedCreateOrder {
        amount: input.amount, supporter_name, message: clean_text(&input.message, 500),
        visibility: input.visibility.clone(), show_amount: named && input.show_amount,
        show_message: named && input.show_message, mode: input.mode.clone(),
    }))
}
fn validate_cancel_reason(raw: &str) -> Result<String, PgRwError> {
    let reason = clean_text(raw, 200);
    if raw.contains('\0') || reason.encode_utf16().count() < 2 { return Err(PgRwError::BadRequest("환불 사유를 2자 이상 입력해 주세요.".into())); }
    Ok(reason)
}
type ValidatedAdminFilters = (Option<String>, Option<String>, Option<String>, i64);

fn validate_admin_filters(filters: &AdminPaymentFilters) -> Result<ValidatedAdminFilters, PgRwError> {
    let status = match filters.status.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => None,
        Some(s) if is_valid_status(s) => Some(s.to_string()),
        Some(_) => return Err(PgRwError::BadRequest("결제 상태 필터를 확인해 주세요.".into())),
    };
    let mode = validate_optional_mode(filters.mode.as_deref())?;
    let query = match filters.query.as_deref() {
        None => None,
        Some(raw) if raw.contains('\0') => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into())),
        Some(raw) => { let t = clean_text(raw, 80); (!t.is_empty()).then(|| format!("%{}%", escape_like_pattern(&t))) }
    };
    Ok((status, mode, query, clamp_limit(filters.limit, MAX_ADMIN_LIST_LIMIT)))
}

fn apply_reconcile_inner(
    pool: &PgRwPool, order_id: &str, payment_key: &str,
    snapshot: &TossPaymentSnapshot, from_webhook: bool, cancel_reason: Option<&str>,
) -> Result<SupporterPaymentPublicEntry, PgRwError> {
    let oid = validate_order_id(order_id)?;
    let pkey = validate_payment_key(payment_key)?;
    if snapshot.payment_key != pkey || snapshot.order_id != oid
        || snapshot.currency != "KRW" || !is_valid_status(&snapshot.status) {
        return Err(PgRwError::BadRequest(RESPONSE_VERIFY_MSG.into()));
    }
    let snap = snapshot.clone();
    let reason = cancel_reason.map(str::to_string);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let d = sanitized_decode_err;
            if tx.query_opt(CHECK_PAYMENT_KEY_CONFLICT_SQL, &[&pkey, &oid]).await.map_err(sanitized_pg_error)?.is_some() {
                return Err(PgRwError::Conflict { code: None, message: CONFLICT_MSG.into(), details: None });
            }
            let row = tx.query_opt(LOCK_ORDER_FOR_RECONCILE_SQL, &[&oid]).await.map_err(sanitized_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORDER_NOT_FOUND_MSG.into()))?;
            let existing = ExistingReconcileRow {
                id: row.try_get(0).map_err(d)?, amount: row.try_get(2).map_err(d)?,
                balance_amount: row.try_get(3).map_err(d)?, status: row.try_get(4).map_err(d)?,
                payment_key: row.try_get(5).map_err(d)?, method: row.try_get(6).map_err(d)?,
                receipt_url: row.try_get(7).map_err(d)?, cancel_reason: row.try_get(8).map_err(d)?,
                approved_at: row.try_get(9).map_err(d)?, canceled_at: row.try_get(10).map_err(d)?,
                webhook_verified_at: row.try_get(11).map_err(d)?,
            };
            if snap.total_amount != existing.amount || existing.payment_key.as_deref().is_some_and(|k| k != pkey) {
                return Err(PgRwError::BadRequest(RESPONSE_VERIFY_MSG.into()));
            }
            let next = resolve_reconciled_update(&existing, &snap, from_webhook, reason.as_deref(), &now_iso);
            let updated = tx.query_one(
                UPDATE_RECONCILED_PAYMENT_SQL,
                &[&existing.id, &pkey, &next.status, &next.balance_amount, &next.method,
                  &next.receipt_url, &next.approved_at, &next.canceled_at, &next.webhook_verified_at, &next.cancel_reason],
            ).await.map_err(sanitized_pg_error)?;
            decode_public_entry(&updated)
        })
    })
}

/// KST 월간 후원 요약 조회 (순수 읽기 전용, `mode`는 `test`/`live`/`None`).
pub fn get_funding_summary(pool: &PgRwPool, mode: Option<&str>, now_ms: u64) -> Result<SupporterFundingSummary, PgRwError> {
    let mode_opt = validate_optional_mode(mode)?;
    let month = kst_period_for_ms(now_ms);
    let bounds = kst_period_range_ms(&month);
    pool.with_query_client(move |client| Box::pin(async move {
        let s = decode_opt_setting(client.query_opt(SELECT_FUNDING_SETTINGS_SQL, &[]).await.map_err(sanitized_pg_error)?)?;
        let (Some(ref active_mode), Some((start_ms, end_ms))) = (mode_opt.as_ref(), bounds) else {
            return Ok(SupporterFundingSummary { month, goal_amount: s.monthly_goal_amount, supported_amount: 0, progress_percent: 0, supporter_count: 0, public_wall_enabled: s.public_wall_enabled, mode: mode_opt });
        };
        let (start_iso, end_iso) = (format_iso8601_utc(start_ms), format_iso8601_utc(end_ms));
        let row = client
            .query_opt(AGG_FUNDING_SUMMARY_SQL, &[active_mode, &start_iso, &end_iso])
            .await
            .map_err(sanitized_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?;
        let supported_amount: i64 = row.try_get(0).map_err(sanitized_decode_err)?;
        let supporter_count: i64 = row.try_get(1).map_err(sanitized_decode_err)?;
        Ok(SupporterFundingSummary { month, goal_amount: s.monthly_goal_amount, supported_amount, progress_percent: calc_progress_percent(supported_amount, s.monthly_goal_amount), supporter_count, public_wall_enabled: s.public_wall_enabled, mode: mode_opt })
    }))
}
/// 공개 후원자 벽 목록 조회 (순수 읽기 전용, 익명·숨김·미승인 제외).
pub fn list_public_supporters(pool: &PgRwPool, mode: Option<&str>, limit: Option<i64>) -> Result<Vec<PublicSupporterWallEntry>, PgRwError> {
    let Some(active_mode) = validate_optional_mode(mode)? else { return Ok(Vec::new()); };
    let clamped = clamp_limit(limit, PUBLIC_WALL_LIMIT);
    pool.with_query_client(move |client| Box::pin(async move {
        if !decode_opt_setting(client.query_opt(SELECT_FUNDING_SETTINGS_SQL, &[]).await.map_err(sanitized_pg_error)?)?.public_wall_enabled { return Ok(Vec::new()); }
        let rows = client.query(LIST_PUBLIC_SUPPORTERS_SQL, &[&active_mode, &clamped]).await.map_err(sanitized_pg_error)?;
        let d = sanitized_decode_err;
        let mut entries = Vec::with_capacity(rows.len());
        for row in rows {
            if let Some(entry) = to_public_wall_entry(
                row.try_get(0).map_err(d)?, &row.try_get::<_, String>(1).map_err(d)?, row.try_get(2).map_err(d)?,
                row.try_get(3).map_err(d)?, row.try_get(4).map_err(d)?, row.try_get(5).map_err(d)?, row.try_get(6).map_err(d)?,
            ) { entries.push(entry); }
        }
        Ok(entries)
    }))
}
/// 주문번호 공개 상태 조회 (순수 읽기 전용, 멱등키 미조회).
pub fn get_order_by_order_id(pool: &PgRwPool, order_id: &str) -> Result<Option<SupporterPaymentPublicEntry>, PgRwError> {
    let oid = validate_order_id(order_id)?;
    pool.with_query_client(move |client| Box::pin(async move {
        client.query_opt(SELECT_ORDER_BY_ORDER_ID_SQL, &[&oid]).await.map_err(sanitized_pg_error)?.map(|r| decode_public_entry(&r)).transpose()
    }))
}
/// 웹훅 대상 주문 탐색 (순수 읽기 전용, 멱등키 미조회).
pub fn find_order_for_webhook(pool: &PgRwPool, order_id: Option<&str>, payment_key: Option<&str>) -> Result<Option<WebhookOrderLookup>, PgRwError> {
    let raw_oid = order_id.map(str::trim).unwrap_or("");
    if !raw_oid.is_empty() && (raw_oid.contains('\0') || !is_valid_order_id(raw_oid)) { return Ok(None); }
    let oid = (!raw_oid.is_empty()).then(|| raw_oid.to_string());
    let pkey = payment_key.map(str::trim).filter(|s| !s.is_empty() && !s.contains('\0') && s.encode_utf16().count() <= 200).map(str::to_string);
    if oid.is_none() && pkey.is_none() { return Ok(None); }
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(row) = client.query_opt(FIND_ORDER_FOR_WEBHOOK_SQL, &[&oid, &pkey]).await.map_err(sanitized_pg_error)? else { return Ok(None); };
        let d = sanitized_decode_err;
        Ok(Some(WebhookOrderLookup { id: row.try_get(0).map_err(d)?, order_id: row.try_get(1).map_err(d)?, amount: row.try_get(2).map_err(d)?, mode: row.try_get(3).map_err(d)?, payment_key: row.try_get(4).map_err(d)? }))
    }))
}
/// 후원 주문 생성 (전역 10분 300건 제한, `confirmIdempotencyKey` 저장·`cancelIdempotencyKey` NULL).
pub fn create_order(pool: &PgRwPool, input: &CreateOrderInput) -> Result<CreateOrderOutcome, PgRwError> {
    let Some(valid) = validate_create_order(input)? else { return Ok(CreateOrderOutcome::SpamIgnored); };
    let cutoff_iso = format_iso8601_utc(unix_timestamp_ms().saturating_sub(ORDER_WINDOW_MS));
    let (id, confirm_key) = (random_uuid_v4(), random_uuid_v4());
    let order_id = format!("TS_SUPPORT_{}", random_uuid_v4().replace('-', ""));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        tx.execute(ADVISORY_LOCK_ORDER_RATE_SQL, &[]).await.map_err(sanitized_pg_error)?;
        let recent_count: i64 = tx.query_one(COUNT_RECENT_ORDERS_SQL, &[&cutoff_iso]).await.map_err(sanitized_pg_error)?.try_get(0).map_err(sanitized_decode_err)?;
        if recent_count >= MAX_ORDERS_PER_WINDOW { return Err(PgRwError::RateLimited(RATE_LIMIT_MSG.into())); }
        tx.execute(INSERT_ORDER_SQL, &[&id, &order_id, &valid.amount, &ORDER_NAME, &valid.supporter_name, &valid.message, &valid.visibility, &valid.show_amount, &valid.show_message, &SUPPORTER_TERMS_VERSION, &valid.mode, &confirm_key]).await.map_err(sanitized_pg_error)?;
        Ok(CreateOrderOutcome::Created(CreatedOrder { order_id, order_name: ORDER_NAME, amount: valid.amount, currency: "KRW", mode: valid.mode }))
    }))
}
/// Toss 승인 HTTP 호출 전 주문 검증·잠금 단계 (트랜잭션 종료 후 외부 HTTP 호출).
pub fn prepare_confirm(pool: &PgRwPool, order_id: &str, payment_key: &str, amount: i32) -> Result<PrepareConfirmOutcome, PgRwError> {
    let (oid, pkey) = (validate_order_id(order_id)?, validate_payment_key(payment_key)?);
    if amount < 1 { return Err(PgRwError::BadRequest("결제 금액을 확인해 주세요.".into())); }
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let d = sanitized_decode_err;
        let key_conflict = tx.query_opt(CHECK_PAYMENT_KEY_CONFLICT_SQL, &[&pkey, &oid]).await.map_err(sanitized_pg_error)?.is_some();
        let row = tx.query_opt(LOCK_ORDER_FOR_CONFIRM_SQL, &[&oid]).await.map_err(sanitized_pg_error)?.ok_or_else(|| PgRwError::NotFound(ORDER_NOT_FOUND_MSG.into()))?;
        let public_entry = decode_public_entry(&row)?;
        let (id, existing_key, confirm_key): (String, Option<String>, String) = (row.try_get(10).map_err(d)?, row.try_get(11).map_err(d)?, row.try_get(12).map_err(d)?);
        if public_entry.amount != amount { return Err(PgRwError::BadRequest("결제 금액이 주문 금액과 일치하지 않아요.".into())); }
        if key_conflict || existing_key.as_deref().is_some_and(|k| k != pkey) { return Err(PgRwError::BadRequest("주문의 결제 키가 일치하지 않아요.".into())); }
        if existing_key.as_deref() == Some(pkey.as_str()) && matches!(public_entry.status.as_str(), "DONE" | "WAITING_FOR_DEPOSIT" | "CANCELED" | "PARTIAL_CANCELED") {
            return Ok(PrepareConfirmOutcome::AlreadySettled(public_entry));
        }
        Ok(PrepareConfirmOutcome::Ready(ConfirmTarget { id, order_id: public_entry.order_id, amount: public_entry.amount, mode: public_entry.mode, payment_key: pkey, confirm_idempotency_key: confirm_key }))
    }))
}
/// Toss 승인·조회·웹훅 응답 검증 결과를 역행 가드와 함께 원장에 반영한다.
pub fn apply_verified_payment(pool: &PgRwPool, order_id: &str, payment_key: &str, toss_snapshot: &TossPaymentSnapshot, from_webhook: bool) -> Result<SupporterPaymentPublicEntry, PgRwError> {
    apply_reconcile_inner(pool, order_id, payment_key, toss_snapshot, from_webhook, None)
}
/// Toss 취소 응답과 환불 사유를 원장에 반영한다.
pub fn apply_verified_cancel(pool: &PgRwPool, order_id: &str, payment_key: &str, toss_snapshot: &TossPaymentSnapshot, cancel_reason: &str) -> Result<SupporterPaymentPublicEntry, PgRwError> {
    apply_reconcile_inner(pool, order_id, payment_key, toss_snapshot, false, Some(&validate_cancel_reason(cancel_reason)?))
}
/// Toss 취소 HTTP 호출 전 `admin` 권한 검증·가상계좌 차단·`cancelIdempotencyKey` 선행 저장.
pub fn prepare_cancel(pool: &PgRwPool, id: &str, admin_id: &str, reason: &str) -> Result<PrepareCancelOutcome, PgRwError> {
    let (payment_id, validated_reason, actor) = (validate_payment_id(id)?, validate_cancel_reason(reason)?, admin_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let d = sanitized_decode_err;
        require_admin_mutation_tx(tx, &actor).await?;
        let row = tx.query_opt(LOCK_PAYMENT_FOR_CANCEL_SQL, &[&payment_id]).await.map_err(sanitized_pg_error)?.ok_or_else(|| PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()))?;
        let admin_entry = decode_admin_entry(&row)?;
        let payment_key: Option<String> = row.try_get(21).map_err(d)?;
        let existing_cancel_key: Option<String> = row.try_get(22).map_err(d)?;
        let Some(pkey) = payment_key.filter(|k| !k.is_empty()) else { return Err(PgRwError::BadRequest("승인된 결제 키가 없어요.".into())); };
        if admin_entry.status == "CANCELED" { return Ok(PrepareCancelOutcome::AlreadyCanceled(Box::new(admin_entry))); }
        if !matches!(admin_entry.status.as_str(), "DONE" | "WAITING_FOR_DEPOSIT") { return Err(PgRwError::BadRequest("현재 상태에서는 전액 취소할 수 없어요.".into())); }
        if admin_entry.method == "가상계좌" && admin_entry.status == "DONE" { return Err(PgRwError::BadRequest(VIRTUAL_ACCOUNT_CANCEL_MSG.into())); }
        let cancel_idempotency_key = match existing_cancel_key.filter(|k| !k.is_empty()) {
            Some(existing) => existing,
            None => tx.query_one(PERSIST_CANCEL_IDEMPOTENCY_KEY_SQL, &[&payment_id, &random_uuid_v4()]).await.map_err(sanitized_pg_error)?.try_get(0).map_err(d)?,
        };
        Ok(PrepareCancelOutcome::Ready(CancelTarget { id: admin_entry.id, order_id: admin_entry.order_id, amount: admin_entry.amount, mode: admin_entry.mode, payment_key: pkey, reason: validated_reason, cancel_idempotency_key }))
    }))
}
/// 운영자·관리자 후원 결제 목록 조회 (파라미터 `ILIKE ... ESCAPE '\'`, 익명 이름 마스킹).
pub fn list_admin_payments(pool: &PgRwPool, actor_id: &str, filters: &AdminPaymentFilters) -> Result<AdminPaymentList, PgRwError> {
    let ((status, mode, query, limit), actor) = (validate_admin_filters(filters)?, actor_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let d = sanitized_decode_err;
        let _role = require_staff_read_tx(tx, &actor).await?;
        let rows = tx.query(LIST_ADMIN_PAYMENTS_SQL, &[&status, &mode, &query, &limit]).await.map_err(sanitized_pg_error)?;
        let items = rows.iter().map(decode_admin_entry).collect::<Result<Vec<_>, _>>()?;
        let total: i64 = tx.query_one(COUNT_ADMIN_PAYMENTS_SQL, &[&status, &mode, &query]).await.map_err(sanitized_pg_error)?.try_get(0).map_err(d)?;
        let stats = tx.query_one(ADMIN_SUMMARY_STATS_SQL, &[&mode]).await.map_err(sanitized_pg_error)?;
        Ok(AdminPaymentList { items, total, summary: AdminPaymentSummary { total_amount: stats.try_get(0).map_err(d)?, done_count: stats.try_get(1).map_err(d)?, waiting_count: stats.try_get(2).map_err(d)?, canceled_count: stats.try_get(3).map_err(d)? } })
    }))
}
/// 운영자·관리자 후원 설정 조회 (`'default'` 미존재 시 기본값 반환).
pub fn get_admin_settings(pool: &PgRwPool, actor_id: &str) -> Result<SupporterFundingSetting, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _role = require_staff_read_tx(tx, &actor).await?;
        decode_opt_setting(tx.query_opt(SELECT_FUNDING_SETTINGS_SQL, &[]).await.map_err(sanitized_pg_error)?)
    }))
}
/// 관리자 전용 후원 목표 금액·공개 벽 설정 upsert (`'default'`).
pub fn update_admin_settings(pool: &PgRwPool, actor_id: &str, monthly_goal_amount: i32, public_wall_enabled: bool) -> Result<SupporterFundingSetting, PgRwError> {
    if !(0..=SUPPORTER_MAX_MONTHLY_GOAL_WON).contains(&monthly_goal_amount) {
        return Err(PgRwError::BadRequest("월 목표 금액 또는 공개 후원자 벽 설정을 확인해 주세요.".into()));
    }
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_admin_mutation_tx(tx, &actor).await?;
        decode_funding_setting(&tx.query_one(UPSERT_FUNDING_SETTINGS_SQL, &[&monthly_goal_amount, &public_wall_enabled]).await.map_err(sanitized_pg_error)?)
    }))
}
/// 운영자·관리자 공개 후원자 숨김 여부 변경 (활성 계정 `require_staff_read_tx` 검증).
pub fn set_public_visibility(pool: &PgRwPool, actor_id: &str, id: &str, public_hidden: bool) -> Result<SupporterPaymentAdminEntry, PgRwError> {
    let (payment_id, actor) = (validate_payment_id(id)?, actor_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _role = require_staff_read_tx(tx, &actor).await?;
        let row = tx.query_opt(UPDATE_PUBLIC_VISIBILITY_SQL, &[&payment_id, &public_hidden]).await.map_err(sanitized_pg_error)?.ok_or_else(|| PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()))?;
        decode_admin_entry(&row)
    }))
}
/// 운영자·관리자 Toss 재동기화 대상 조회 (멱등키 미조회).
pub fn get_admin_payment_for_resync(pool: &PgRwPool, actor_id: &str, id: &str) -> Result<ResyncTarget, PgRwError> {
    let (payment_id, actor) = (validate_payment_id(id)?, actor_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let d = sanitized_decode_err;
        let _role = require_staff_read_tx(tx, &actor).await?;
        let row = tx.query_opt(SELECT_ADMIN_PAYMENT_FOR_RESYNC_SQL, &[&payment_id]).await.map_err(sanitized_pg_error)?.ok_or_else(|| PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()))?;
        let Some(payment_key) = row.try_get::<_, Option<String>>(4).map_err(d)?.filter(|k| !k.is_empty()) else {
            return Err(PgRwError::BadRequest("아직 결제 키가 없는 주문이에요.".into()));
        };
        Ok(ResyncTarget { id: row.try_get(0).map_err(d)?, order_id: row.try_get(1).map_err(d)?, amount: row.try_get(2).map_err(d)?, mode: row.try_get(3).map_err(d)?, payment_key })
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    const ALL_SQL: &[&str] = &[
        SELECT_FUNDING_SETTINGS_SQL, AGG_FUNDING_SUMMARY_SQL, LIST_PUBLIC_SUPPORTERS_SQL,
        SELECT_ORDER_BY_ORDER_ID_SQL, FIND_ORDER_FOR_WEBHOOK_SQL, ADVISORY_LOCK_ORDER_RATE_SQL,
        COUNT_RECENT_ORDERS_SQL, INSERT_ORDER_SQL, CHECK_PAYMENT_KEY_CONFLICT_SQL,
        LOCK_ORDER_FOR_CONFIRM_SQL, LOCK_ORDER_FOR_RECONCILE_SQL, UPDATE_RECONCILED_PAYMENT_SQL,
        LOCK_PAYMENT_FOR_CANCEL_SQL, PERSIST_CANCEL_IDEMPOTENCY_KEY_SQL, LIST_ADMIN_PAYMENTS_SQL,
        COUNT_ADMIN_PAYMENTS_SQL, ADMIN_SUMMARY_STATS_SQL, UPSERT_FUNDING_SETTINGS_SQL,
        UPDATE_PUBLIC_VISIBILITY_SQL, SELECT_ADMIN_PAYMENT_FOR_RESYNC_SQL,
    ];
    const RO_SQL: &[&str] = &[
        SELECT_FUNDING_SETTINGS_SQL, AGG_FUNDING_SUMMARY_SQL, LIST_PUBLIC_SUPPORTERS_SQL,
        SELECT_ORDER_BY_ORDER_ID_SQL, FIND_ORDER_FOR_WEBHOOK_SQL,
    ];

    fn placeholders(stmt: &str) -> BTreeSet<u32> {
        let mut found = BTreeSet::new();
        let bytes = stmt.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > i + 1 { found.insert(stmt[i + 1..end].parse().unwrap()); i = end; continue; }
            }
            i += 1;
        }
        found
    }

    #[test]
    fn sql_safety_locks_and_placeholders() {
        for &stmt in ALL_SQL {
            let up = stmt.to_ascii_uppercase();
            for ddl in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE "] {
                assert!(!up.contains(ddl), "forbidden SQL token {ddl} in {stmt}");
            }
            let p = placeholders(stmt);
            assert_eq!(p, (1..=p.len() as u32).collect::<BTreeSet<_>>(), "bad params in {stmt}");
            assert_eq!(stmt.matches("to_char(").count(), stmt.matches("AT TIME ZONE 'UTC'").count());
        }
        for &ro in RO_SQL {
            let up = ro.to_ascii_uppercase();
            assert!(!up.contains("FOR SHARE") && !up.contains("FOR UPDATE"), "lock in RO SQL: {ro}");
            assert!(!ro.contains("IdempotencyKey"), "idempotency key in RO SQL: {ro}");
        }
        assert!(LIST_ADMIN_PAYMENTS_SQL.contains(r#"ESCAPE '\'"#));
        assert!(COUNT_ADMIN_PAYMENTS_SQL.contains(r#"ESCAPE '\'"#));
        assert!(!LIST_ADMIN_PAYMENTS_SQL.contains("IdempotencyKey"));
        assert!(!UPDATE_PUBLIC_VISIBILITY_SQL.contains("IdempotencyKey"));
        assert!(!SELECT_ADMIN_PAYMENT_FOR_RESYNC_SQL.contains("IdempotencyKey"));
        assert!(INSERT_ORDER_SQL.contains("$12::text, NULL"));
    }

    #[test]
    fn dtos_never_leak_idempotency_keys_and_debug_redacts() {
        let confirm = ConfirmTarget {
            id: "id-1".into(), order_id: "TS_SUPPORT_123456".into(), amount: 5_000,
            mode: "test".into(), payment_key: "pk_1".into(), confirm_idempotency_key: "secret-confirm".into(),
        };
        let cancel = CancelTarget {
            id: "id-1".into(), order_id: "TS_SUPPORT_123456".into(), amount: 5_000,
            mode: "test".into(), payment_key: "pk_1".into(), reason: "단순 변심".into(),
            cancel_idempotency_key: "secret-cancel".into(),
        };
        assert!(!format!("{confirm:?}").contains("secret-confirm"));
        assert!(!format!("{cancel:?}").contains("secret-cancel"));
        let created = serde_json::to_string(&CreatedOrder {
            order_id: "TS_SUPPORT_123456".into(), order_name: ORDER_NAME,
            amount: 5_000, currency: "KRW", mode: "test".into(),
        }).unwrap();
        let admin = serde_json::to_string(&SupporterPaymentAdminEntry {
            id: "i1".into(), order_id: "TS_SUPPORT_123456".into(), amount: 5_000, balance_amount: 5_000,
            currency: "KRW".into(), status: "DONE".into(), mode: "test".into(), supporter_name: "".into(),
            visibility: "anonymous".into(), show_amount: false, show_message: false, public_hidden: false,
            message: "".into(), method: "카드".into(), receipt_url: "".into(), cancel_reason: "".into(),
            approved_at: None, canceled_at: None, webhook_verified_at: None,
            created_at: "2026-01-01T00:00:00.000Z".into(), updated_at: "2026-01-01T00:00:00.000Z".into(),
        }).unwrap();
        assert!(!created.contains("Idempotency") && !admin.contains("Idempotency"));
    }

    #[test]
    fn validation_like_escape_percentage_and_regression_guards() {
        assert_eq!(escape_like_pattern(r#"100%_a\b"#), r#"100\%\_a\\b"#);
        assert_eq!((calc_progress_percent(5_000, 0), calc_progress_percent(1, 200), calc_progress_percent(3_000_000, 100_000)), (0, 1, 999));
        assert!(is_valid_order_id("TS_SUPPORT_abc123") && !is_valid_order_id("bad id") && !is_valid_order_id("a_b"));
        assert!(safe_receipt_url(Some("https://example.com/r/1")).starts_with("https://"));
        assert!(safe_receipt_url(Some("http://example.com/r/1")).is_empty() && safe_receipt_url(Some("https://u:p@example.com/r")).is_empty());
        assert!(to_public_wall_entry("홍길동".into(), "anonymous", 5_000, true, true, "hi".into(), "2026-01-01T00:00:00.000Z".to_string()).is_none());
        let masked = to_public_wall_entry("홍길동".into(), "name", 5_000, false, false, "응원".into(), "2026-01-01T00:00:00.000Z".to_string()).unwrap();
        assert!(masked.amount.is_none() && masked.message.is_empty());
        let base = ExistingReconcileRow {
            id: "i1".into(), amount: 10_000, balance_amount: 4_000, status: "PARTIAL_CANCELED".into(),
            payment_key: Some("pk".into()), method: "카드".into(), receipt_url: "https://ok/r".into(),
            cancel_reason: "".into(), approved_at: Some("2026-01-01T00:00:00.000Z".into()), canceled_at: None, webhook_verified_at: None,
        };
        let revert = TossPaymentSnapshot {
            payment_key: "pk".into(), order_id: "TS_SUPPORT_123456".into(), status: "DONE".into(),
            currency: "KRW".into(), total_amount: 10_000, balance_amount: Some(10_000),
            method: Some("카드".into()), receipt_url: None, approved_at_ms: None, canceled_at_ms: None,
        };
        let g1 = resolve_reconciled_update(&base, &revert, true, None, "2026-01-02T00:00:00.000Z");
        assert_eq!((g1.status.as_str(), g1.balance_amount), ("PARTIAL_CANCELED", 4_000));
        let inflate = TossPaymentSnapshot { status: "PARTIAL_CANCELED".into(), balance_amount: Some(8_000), ..revert.clone() };
        assert_eq!(resolve_reconciled_update(&base, &inflate, false, None, "2026-01-02T00:00:00.000Z").balance_amount, 4_000);
        let canceled = ExistingReconcileRow { status: "CANCELED".into(), balance_amount: 0, ..base };
        let g2 = resolve_reconciled_update(&canceled, &revert, false, None, "2026-01-02T00:00:00.000Z");
        assert_eq!((g2.status.as_str(), g2.balance_amount), ("CANCELED", 0));
        let done = ExistingReconcileRow { status: "DONE".into(), balance_amount: 10_000, cancel_reason: "기존 사유".into(), ..canceled };
        let keep_reason = resolve_reconciled_update(&done, &revert, false, Some("미확정 취소"), "2026-01-02T00:00:00.000Z");
        assert_eq!((keep_reason.status.as_str(), keep_reason.cancel_reason.as_str()), ("DONE", "기존 사유"));
        let canceled_snap = TossPaymentSnapshot { status: "CANCELED".into(), balance_amount: Some(0), ..revert };
        let apply_reason = resolve_reconciled_update(&done, &canceled_snap, false, Some("관리자 환불"), "2026-01-02T00:00:00.000Z");
        assert_eq!((apply_reason.status.as_str(), apply_reason.cancel_reason.as_str()), ("CANCELED", "관리자 환불"));
        let mk_order = |name: &str, vis: &str| CreateOrderInput {
            amount: 5_000, supporter_name: name.into(), message: "".into(), visibility: vis.into(),
            show_amount: true, show_message: true, accepted_terms: true, website: "".into(), mode: "test".into(),
        };
        assert!(validate_create_order(&mk_order("가", "name")).is_err());
        assert!(validate_create_order(&mk_order("😊", "name")).is_ok());
        let anon = validate_create_order(&mk_order("홍길동", "anonymous")).unwrap().unwrap();
        assert!(anon.supporter_name.is_empty() && !anon.show_amount && !anon.show_message);
        assert!(matches!(validate_create_order(&CreateOrderInput { website: "spam".into(), ..mk_order("홍길동", "name") }), Ok(None)));
        assert!(matches!(validate_create_order(&CreateOrderInput { mode: "".into(), ..mk_order("홍길동", "name") }), Err(PgRwError::Unavailable(_))));
        assert!(validate_cancel_reason("a").is_err() && validate_cancel_reason("환불").is_ok());
    }
}
