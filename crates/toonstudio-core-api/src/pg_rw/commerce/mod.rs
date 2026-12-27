#![forbid(unsafe_code)]
//! `commerce` PostgreSQL 17 직접 읽기/쓰기 공통 기반 (`0073_commerce_payments.sql` · 자동 DDL 금지).
//! - 외부 Toss HTTP 호출 동안 DB 트랜잭션을 절대 유지하지 않는 분리 단계 API를 제공한다.
//! - 전역 락 순서(교착 방지 정본):
//!   `"user"(FOR SHARE)` -> `app-setting:<key>`(advisory) -> `commerce_order(FOR UPDATE)`
//!   -> `commerce_entitlement` -> `commerce_payment_event` -> `admin_audit_logs`.
//! - `public.app_setting."updatedAt"` / `public.admin_audit_logs."createdAt"`은 naive UTC
//!   `timestamp without time zone`이므로 반드시 `timezone('UTC', now())`를 사용한다.

pub mod admin;
pub mod orders;
pub mod sql;
#[cfg(test)]
mod tests;

pub use admin::{
    get_commerce_config_setting, list_admin_orders, set_commerce_config_setting,
    set_marketplace_price,
};
pub use orders::{
    apply_verified_payment, create_order, find_webhook_order, get_order_receipt, list_my_orders,
    prepare_cancel, prepare_confirm, resolve_market_product_for_quote,
};

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{hex_encode, parse_iso8601_ms, random_bytes, random_uuid_v4};
use crate::pg_rw::membership_wallet::{decode_err, map_pg_error};
use crate::pg_rw::{PgRwClient, PgRwError};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::creator_marketplace::starter_catalog::starter_records;

pub const COMMERCE_CONFIG_KEY: &str = "commerce_config";
pub const MARKET_PRODUCT_TYPE: &str = "market-resource";
pub const COMMERCE_CURRENCY: &str = "KRW";
pub const DEFAULT_MARKET_PRICE_KRW: i32 = 4_900;
pub const MAX_MARKET_PRICE_KRW: i32 = 10_000_000;
pub const MIN_ORDER_AMOUNT_KRW: i32 = 1;
pub const DEFAULT_COMMERCE_TERMS_VERSION: &str = "commerce-2026-09-18";
pub const DEFAULT_COMMERCE_FREE_POLICY_NOTICE: &str = "현재 사이트는 무료 운영 모드예요. 서비스 이용료는 받지 않으며, 마켓 리소스의 GPL·CC·ToonStudio 등 개별 라이선스 조건은 각 리소스 표기를 따라요.";
pub const DEFAULT_COMMERCE_PAID_POLICY_NOTICE: &str = "현재 사이트는 유료 운영 모드예요. 유료 마켓 리소스는 결제 후 계정 이용 권한이 부여되며, 결제 여부와 별개로 각 리소스의 라이선스·출처 조건은 계속 적용돼요.";

pub const COMMERCE_PAYMENT_METHODS: [&str; 9] = [
    "card",
    "apple_pay",
    "samsung_pay",
    "naver_pay",
    "kakao_pay",
    "toss_pay",
    "bank_transfer",
    "virtual_account",
    "mobile",
];

pub const COMMERCE_ORDER_STATUSES: [&str; 8] = [
    "READY",
    "IN_PROGRESS",
    "WAITING_FOR_DEPOSIT",
    "DONE",
    "CANCELED",
    "PARTIAL_CANCELED",
    "ABORTED",
    "EXPIRED",
];

pub const LOCK_ORDER: [&str; 4] = [
    "commerce_order",
    "commerce_entitlement",
    "commerce_payment_event",
    "admin_audit_logs",
];

pub const ORDER_NOT_FOUND_MSG: &str = "결제 주문을 찾을 수 없어요.";
pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const INVALID_INPUT_MSG: &str = "결제 요청 입력 내용을 확인해 주세요.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceConfig {
    pub operation_mode: String,
    pub provider: String,
    pub default_market_price_krw: i32,
    pub payment_methods: Vec<String>,
    pub free_policy_notice: String,
    pub paid_policy_notice: String,
    pub terms_version: String,
}

impl Default for CommerceConfig {
    fn default() -> Self {
        Self {
            operation_mode: "free".into(),
            provider: "toss".into(),
            default_market_price_krw: DEFAULT_MARKET_PRICE_KRW,
            payment_methods: COMMERCE_PAYMENT_METHODS
                .iter()
                .map(|m| (*m).to_string())
                .collect(),
            free_policy_notice: DEFAULT_COMMERCE_FREE_POLICY_NOTICE.into(),
            paid_policy_notice: DEFAULT_COMMERCE_PAID_POLICY_NOTICE.into(),
            terms_version: DEFAULT_COMMERCE_TERMS_VERSION.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceCommerceProduct {
    pub resource_id: String,
    pub publisher_id: String,
    pub package_id: String,
    pub product_id: String,
    pub product_name: String,
    pub is_starter: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceQuoteResolution {
    pub product: MarketplaceCommerceProduct,
    pub operation_mode: String,
    pub price_krw: i32,
    pub amount: i32,
    pub already_entitled: bool,
    pub checkout_required: bool,
    pub policy_notice: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceOrderPublicEntry {
    pub order_id: String,
    pub product_type: String,
    pub product_id: String,
    pub resource_id: String,
    pub product_name: String,
    pub amount: i32,
    pub balance_amount: i32,
    pub currency: String,
    pub provider: String,
    pub provider_mode: String,
    pub status: String,
    pub method: String,
    pub receipt_url: String,
    pub created_at: String,
    pub approved_at: Option<String>,
    pub canceled_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancelable: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceOrderCreated {
    #[serde(flatten)]
    pub order: CommerceOrderPublicEntry,
    pub mock_payment_key: Option<String>,
    pub terms_version: String,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceOrderReceipt {
    pub order_id: String,
    pub order_name: String,
    pub product_type: String,
    pub product_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource_id: Option<String>,
    pub resource_title: String,
    pub provider: String,
    pub provider_mode: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    pub currency: String,
    pub total_amount: i32,
    pub balance_amount: i32,
    pub approved_at: Option<String>,
    pub canceled_at: Option<String>,
    pub cancel_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_receipt_url: Option<String>,
    pub issued_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateOrderInput {
    pub resource_id: String,
    pub request_id: String,
    pub accepted_terms: bool,
    pub provider: String,
    pub provider_mode: String,
    pub terms_version: Option<String>,
}

/// 외부 PG 승인 호출용 내부 준비 결과 (`Serialize` 미구현으로 외부 직렬화 누출을 컴파일 타임 차단).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfirmPrep {
    pub row_id: String,
    pub order_id: String,
    pub product_id: String,
    pub amount: i32,
    pub provider: String,
    pub provider_mode: String,
    pub status: String,
    pub payment_key: Option<String>,
    pub confirm_idempotency_key: String,
    pub already_done: bool,
}

/// 외부 PG 취소 호출용 내부 준비 결과 (`cancel_idempotency_key`가 DB에 선저장된 상태).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CancelPrep {
    pub row_id: String,
    pub order_id: String,
    pub product_id: String,
    pub amount: i32,
    pub provider: String,
    pub provider_mode: String,
    pub status: String,
    pub payment_key: Option<String>,
    pub cancel_idempotency_key: String,
    pub cancel_reason: String,
    pub already_canceled: bool,
}

/// Toss 승인·조회·취소 응답 검증 스냅샷.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TossPaymentSnapshot {
    pub payment_key: String,
    pub order_id: String,
    pub status: String,
    pub currency: String,
    pub total_amount: u64,
    pub balance_amount: Option<u64>,
    pub method: Option<String>,
    pub receipt_url: Option<String>,
    pub approved_at: Option<String>,
    pub canceled_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPaymentOutcome {
    pub order: CommerceOrderPublicEntry,
    pub entitlement_granted: bool,
    pub entitlement_revoked: bool,
    pub event_inserted: bool,
    pub idempotent_replay: bool,
}

/// 웹훅 재조회용 내부 주문 식별 정보 (`Serialize` 미구현으로 외부 직렬화 누출 차단).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WebhookOrderLookup {
    pub row_id: String,
    pub order_id: String,
    pub user_id: String,
    pub amount: i32,
    pub provider: String,
    pub provider_mode: String,
    pub status: String,
    pub payment_key: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AdminOrderFilters {
    pub status: Option<String>,
    pub provider: Option<String>,
    pub user_id: Option<String>,
    pub product_id: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminPriceUpdateResult {
    pub ok: bool,
    pub product_id: String,
    pub amount: i32,
    pub active: bool,
    pub currency: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CommerceOrderRow {
    pub id: String,
    pub order_id: String,
    pub user_id: String,
    pub product_type: String,
    pub product_id: String,
    pub resource_id: String,
    pub product_name: String,
    pub amount: i32,
    pub balance_amount: i32,
    pub currency: String,
    pub provider: String,
    pub provider_mode: String,
    pub provider_status: String,
    pub payment_key: Option<String>,
    pub method: String,
    pub receipt_url: String,
    pub terms_version: String,
    pub create_idempotency_key: String,
    pub confirm_idempotency_key: String,
    pub cancel_idempotency_key: Option<String>,
    pub cancel_reason: String,
    pub approved_at: Option<String>,
    pub canceled_at: Option<String>,
    pub webhook_verified_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl CommerceOrderRow {
    pub(crate) fn from_row(row: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            id: row.try_get(0).map_err(decode_err)?,
            order_id: row.try_get(1).map_err(decode_err)?,
            user_id: row.try_get(2).map_err(decode_err)?,
            product_type: row.try_get(3).map_err(decode_err)?,
            product_id: row.try_get(4).map_err(decode_err)?,
            resource_id: row.try_get(5).map_err(decode_err)?,
            product_name: row.try_get(6).map_err(decode_err)?,
            amount: row.try_get(7).map_err(decode_err)?,
            balance_amount: row.try_get(8).map_err(decode_err)?,
            currency: row.try_get(9).map_err(decode_err)?,
            provider: row.try_get(10).map_err(decode_err)?,
            provider_mode: row.try_get(11).map_err(decode_err)?,
            provider_status: row.try_get(12).map_err(decode_err)?,
            payment_key: row.try_get(13).map_err(decode_err)?,
            method: row.try_get(14).map_err(decode_err)?,
            receipt_url: row.try_get(15).map_err(decode_err)?,
            terms_version: row.try_get(16).map_err(decode_err)?,
            create_idempotency_key: row.try_get(17).map_err(decode_err)?,
            confirm_idempotency_key: row.try_get(18).map_err(decode_err)?,
            cancel_idempotency_key: row.try_get(19).map_err(decode_err)?,
            cancel_reason: row.try_get(20).map_err(decode_err)?,
            approved_at: row.try_get(21).map_err(decode_err)?,
            canceled_at: row.try_get(22).map_err(decode_err)?,
            webhook_verified_at: row.try_get(23).map_err(decode_err)?,
            created_at: row.try_get(24).map_err(decode_err)?,
            updated_at: row.try_get(25).map_err(decode_err)?,
        })
    }

    pub(crate) fn to_public_entry(&self, cancelable: Option<bool>) -> CommerceOrderPublicEntry {
        CommerceOrderPublicEntry {
            order_id: self.order_id.clone(),
            product_type: self.product_type.clone(),
            product_id: self.product_id.clone(),
            resource_id: self.resource_id.clone(),
            product_name: self.product_name.clone(),
            amount: self.amount,
            balance_amount: self.balance_amount,
            currency: self.currency.clone(),
            provider: self.provider.clone(),
            provider_mode: self.provider_mode.clone(),
            status: self.provider_status.clone(),
            method: self.method.clone(),
            receipt_url: self.receipt_url.clone(),
            created_at: self.created_at.clone(),
            approved_at: self.approved_at.clone(),
            canceled_at: self.canceled_at.clone(),
            cancelable,
        }
    }

    pub(crate) fn to_created_response(&self, idempotent_replay: bool) -> CommerceOrderCreated {
        let mock_payment_key = (self.provider == "mock")
            .then(|| self.payment_key.clone())
            .flatten();
        CommerceOrderCreated {
            order: self.to_public_entry(None),
            mock_payment_key,
            terms_version: self.terms_version.clone(),
            idempotent_replay,
        }
    }

    pub(crate) fn to_receipt(&self, issued_at: String) -> CommerceOrderReceipt {
        let title = if self.product_name.is_empty() {
            self.order_id.clone()
        } else {
            self.product_name.clone()
        };
        let balance_amount = if self.provider_status == "CANCELED" {
            0
        } else {
            self.balance_amount
        };
        CommerceOrderReceipt {
            order_id: self.order_id.clone(),
            order_name: title.clone(),
            product_type: self.product_type.clone(),
            product_id: self.product_id.clone(),
            resource_id: (!self.resource_id.is_empty()).then(|| self.resource_id.clone()),
            resource_title: title,
            provider: self.provider.clone(),
            provider_mode: self.provider_mode.clone(),
            status: self.provider_status.clone(),
            method: (!self.method.is_empty()).then(|| self.method.clone()),
            currency: self.currency.clone(),
            total_amount: self.amount,
            balance_amount,
            approved_at: self.approved_at.clone(),
            canceled_at: self.canceled_at.clone(),
            cancel_reason: (!self.cancel_reason.is_empty()).then(|| self.cancel_reason.clone()),
            provider_receipt_url: (!self.receipt_url.is_empty()).then(|| self.receipt_url.clone()),
            issued_at,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LibraryConsumptionRow {
    pub publisher_id: Option<String>,
    pub package_id: String,
    pub added_from_release_id: Option<String>,
    pub last_confirmed_release_id: Option<String>,
    pub added_at: String,
    pub archived_at: Option<String>,
    pub last_confirmed_at: Option<String>,
    pub updated_at: String,
}

impl LibraryConsumptionRow {
    pub(crate) fn from_row(row: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            publisher_id: row.try_get(0).map_err(decode_err)?,
            package_id: row.try_get(1).map_err(decode_err)?,
            added_from_release_id: row.try_get(2).map_err(decode_err)?,
            last_confirmed_release_id: row.try_get(3).map_err(decode_err)?,
            added_at: row.try_get(4).map_err(decode_err)?,
            archived_at: row.try_get(5).map_err(decode_err)?,
            last_confirmed_at: row.try_get(6).map_err(decode_err)?,
            updated_at: row.try_get(7).map_err(decode_err)?,
        })
    }
}

pub(crate) fn bad_req_code(code: &str, msg: &str) -> PgRwError {
    PgRwError::BadRequest(format!("{code}: {msg}"))
}

pub(crate) fn not_found_code(code: &str, msg: &str) -> PgRwError {
    PgRwError::NotFound(format!("{code}: {msg}"))
}

pub(crate) fn conflict_code(code: &str, msg: &str, details: Option<Value>) -> PgRwError {
    PgRwError::Conflict {
        code: Some(code.into()),
        message: msg.into(),
        details,
    }
}

pub(crate) fn bounded_chars(raw: &str, max_chars: usize) -> String {
    raw.trim().chars().take(max_chars).collect()
}

pub(crate) fn is_valid_order_id(raw: &str) -> bool {
    let len = raw.len();
    (6..=64).contains(&len)
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn is_valid_uuid_str(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    bytes.iter().enumerate().all(|(idx, &b)| {
        if matches!(idx, 8 | 13 | 18 | 23) {
            b == b'-'
        } else {
            b.is_ascii_hexdigit()
        }
    })
}

pub(crate) fn is_valid_sha256_hex(raw: &str) -> bool {
    raw.len() == 64
        && raw
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(crate) fn is_valid_status(raw: &str) -> bool {
    COMMERCE_ORDER_STATUSES.contains(&raw)
}

pub(crate) fn is_valid_provider(raw: &str) -> bool {
    matches!(raw, "toss" | "mock")
}

pub(crate) fn is_valid_provider_mode_pair(provider: &str, mode: &str) -> bool {
    matches!(
        (provider, mode),
        ("toss", "test" | "live") | ("mock", "mock")
    )
}

pub(crate) fn split_product_id(product_id: &str) -> Option<(&str, &str)> {
    let (publisher_id, package_id) = product_id.split_once('/')?;
    if publisher_id.is_empty() || package_id.is_empty() {
        return None;
    }
    Some((publisher_id, package_id))
}

pub(crate) fn encode_base36(mut value: u64) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if value == 0 {
        return "0".into();
    }
    let mut buf = [0_u8; 13];
    let mut pos = buf.len();
    while value > 0 {
        pos -= 1;
        buf[pos] = DIGITS[(value % 36) as usize];
        value /= 36;
    }
    String::from_utf8(buf[pos..].to_vec()).unwrap_or_else(|_| "0".into())
}

pub(crate) fn generate_order_id(now_ms: u64) -> String {
    let hex16 = random_bytes(8)
        .map(|b| hex_encode(&b))
        .unwrap_or_else(|_| random_uuid_v4().replace('-', "")[..16].to_string());
    format!("TSM_{}_{hex16}", encode_base36(now_ms))
}

pub(crate) fn generate_mock_payment_key() -> String {
    let hex32 = random_bytes(16)
        .map(|b| hex_encode(&b))
        .unwrap_or_else(|_| random_uuid_v4().replace('-', ""));
    format!("mock_{hex32}")
}

pub(crate) fn map_commerce_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        let code = db_err.code().code();
        if code == "23505"
            && db_err
                .constraint()
                .is_some_and(|c| c.contains("paymentKey") || c.contains("payment_key"))
        {
            return conflict_code(
                "commerce_payment_key_reused",
                "다른 주문에 연결된 결제 식별자예요.",
                None,
            );
        }
        let redacted = redact_pg_error_text(&err.to_string(), "");
        if code == "23505" {
            return conflict_code("commerce_order_conflict", "결제 요청이 충돌했어요.", None);
        }
        if matches!(code, "23503" | "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514") {
            return bad_req_code("commerce_invalid_input", INVALID_INPUT_MSG);
        }
        return PgRwError::Unavailable(redacted);
    }
    map_pg_error(err)
}

fn parse_epoch_ms_or_zero(iso: &str) -> i64 {
    parse_iso8601_ms(iso).unwrap_or(0)
}

pub(crate) fn is_order_consumed_in_library(
    order: &CommerceOrderRow,
    items: &[LibraryConsumptionRow],
) -> bool {
    let split = split_product_id(&order.product_id);
    let purchased_at = parse_epoch_ms_or_zero(
        order
            .approved_at
            .as_deref()
            .unwrap_or(order.created_at.as_str()),
    );
    items.iter().any(|item| {
        let matches_pkg = split.is_some_and(|(pub_id, pkg_id)| {
            item.publisher_id.as_deref() == Some(pub_id) && item.package_id == pkg_id
        });
        let matches_rel = !order.resource_id.is_empty()
            && (item.added_from_release_id.as_deref() == Some(order.resource_id.as_str())
                || item.last_confirmed_release_id.as_deref() == Some(order.resource_id.as_str()));
        if !matches_pkg && !matches_rel {
            return false;
        }
        parse_epoch_ms_or_zero(&item.added_at) >= purchased_at
            || item
                .last_confirmed_at
                .as_deref()
                .is_some_and(|ts| parse_epoch_ms_or_zero(ts) >= purchased_at)
            || (item.archived_at.is_none() && parse_epoch_ms_or_zero(&item.updated_at) >= purchased_at)
    })
}

pub(crate) fn lookup_starter_product(resource_id: &str) -> Result<Option<MarketplaceCommerceProduct>, PgRwError> {
    let Some(starter) = starter_records().get(resource_id) else {
        return Ok(None);
    };
    if starter.delisted_at_ms.is_some() {
        return Err(not_found_code(
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
        ));
    }
    Ok(Some(MarketplaceCommerceProduct {
        resource_id: starter.id.clone(),
        publisher_id: starter.publisher_id.clone(),
        package_id: starter.package_id.clone(),
        product_id: format!("{}/{}", starter.publisher_id, starter.package_id),
        product_name: starter.name.clone(),
        is_starter: true,
    }))
}

pub(crate) async fn resolve_marketplace_product_client(
    client: &PgRwClient<'_>,
    resource_id: &str,
) -> Result<MarketplaceCommerceProduct, PgRwError> {
    if let Some(starter) = lookup_starter_product(resource_id)? {
        return Ok(starter);
    }
    let row = client
        .query_opt(sql::SELECT_MARKETPLACE_RELEASE_SQL, &[&resource_id])
        .await
        .map_err(map_commerce_pg_error)?
        .ok_or_else(|| {
            not_found_code(
                "commerce_market_resource_unavailable",
                "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            )
        })?;
    let id: String = row.try_get(0).map_err(decode_err)?;
    let publisher_id: String = row.try_get(1).map_err(decode_err)?;
    let package_id: String = row.try_get(2).map_err(decode_err)?;
    let name: String = row.try_get(3).map_err(decode_err)?;
    let hidden: bool = row.try_get(4).map_err(decode_err)?;
    let delisted: bool = row.try_get(5).map_err(decode_err)?;
    if hidden || delisted {
        return Err(not_found_code(
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
        ));
    }
    let head_id: Option<String> = client
        .query_opt(sql::SELECT_MARKETPLACE_HEAD_ID_SQL, &[&publisher_id, &package_id])
        .await
        .map_err(map_commerce_pg_error)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()?;
    if head_id.as_deref() != Some(id.as_str()) {
        return Err(conflict_code(
            "commerce_market_current_release_required",
            "현재 공개된 최신 버전에서 결제를 시작해 주세요.",
            Some(json!({ "currentReleaseId": head_id })),
        ));
    }
    Ok(MarketplaceCommerceProduct {
        resource_id: id,
        product_id: format!("{publisher_id}/{package_id}"),
        publisher_id,
        package_id,
        product_name: name,
        is_starter: false,
    })
}

pub(crate) async fn write_app_setting_utc_tx(
    tx: &Transaction<'_>,
    key: &str,
    value: &Value,
) -> Result<(), PgRwError> {
    tx.execute(sql::UPSERT_APP_SETTING_UTC_SQL, &[&key, value])
        .await
        .map_err(map_commerce_pg_error)?;
    Ok(())
}

/// `public.admin_audit_logs`에 naive UTC(`timezone('UTC', now())`) 시각으로 감사 행을 기록한다.
pub(crate) async fn log_admin_audit_utc_tx(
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
        .map_err(map_commerce_pg_error)?
    else {
        return Ok(false);
    };
    let admin_id: String = row.try_get(0).map_err(decode_err)?;
    let admin_email: Option<String> = row.try_get(1).map_err(decode_err)?;
    let audit_id = random_uuid_v4();
    tx.execute(
        sql::INSERT_ADMIN_AUDIT_LOG_UTC_SQL,
        &[&audit_id, &admin_id, &admin_email, &action, &target_type, &target_id, details],
    )
    .await
    .map_err(map_commerce_pg_error)?;
    Ok(true)
}
