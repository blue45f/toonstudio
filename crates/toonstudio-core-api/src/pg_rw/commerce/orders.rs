#![forbid(unsafe_code)]
//! `commerce` 주문·견적·승인·웹훅·취소 PostgreSQL 17 직접 읽기/쓰기 모듈.
//! - 외부 Toss HTTP 호출 동안 DB 트랜잭션을 절대 유지하지 않는다.
//! - 잠금 순서: `commerce_order(FOR UPDATE)` -> `commerce_entitlement` -> `commerce_payment_event`.

use super::admin::read_commerce_config_client;
use super::sql;
use super::{
    bad_req_code, bounded_chars, conflict_code, generate_mock_payment_key, generate_order_id,
    is_order_consumed_in_library, is_valid_order_id, is_valid_provider_mode_pair,
    is_valid_sha256_hex, is_valid_status, is_valid_uuid_str, log_admin_audit_utc_tx,
    map_commerce_pg_error, not_found_code, resolve_marketplace_product_client, split_product_id,
    ApplyPaymentOutcome, CancelPrep, CommerceConfig, CommerceOrderCreated,
    CommerceOrderPublicEntry, CommerceOrderReceipt, CommerceOrderRow, ConfirmPrep,
    CreateOrderInput, LibraryConsumptionRow, MarketplaceCommerceProduct,
    MarketplaceQuoteResolution, TossPaymentSnapshot, WebhookOrderLookup, COMMERCE_CURRENCY,
    LOGIN_REQUIRED_MSG, MARKET_PRODUCT_TYPE, MAX_MARKET_PRICE_KRW, MIN_ORDER_AMOUNT_KRW,
    ORDER_NOT_FOUND_MSG,
};
use serde_json::json;
use url::Url;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::membership_wallet::{decode_err, require_admin_mutation_tx, validate_actor_id};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

fn order_not_found() -> PgRwError {
    not_found_code("commerce_order_not_found", ORDER_NOT_FOUND_MSG)
}

fn build_cancel_prep(
    order: CommerceOrderRow,
    cancel_idempotency_key: String,
    cancel_reason: String,
    already_canceled: bool,
) -> CancelPrep {
    CancelPrep {
        row_id: order.id,
        order_id: order.order_id,
        product_id: order.product_id,
        amount: order.amount,
        provider: order.provider,
        provider_mode: order.provider_mode,
        status: order.provider_status,
        payment_key: order.payment_key,
        cancel_idempotency_key,
        cancel_reason,
        already_canceled,
    }
}

async fn has_entitlement_client(
    client: &PgRwClient<'_>,
    user_id: &str,
    product: &MarketplaceCommerceProduct,
) -> Result<bool, PgRwError> {
    if user_id == product.publisher_id {
        return Ok(true);
    }
    let has_legacy = client
        .query_opt(sql::SELECT_LEGACY_LIBRARY_ITEM_SQL, &[&user_id, &product.publisher_id, &product.package_id])
        .await
        .map_err(map_commerce_pg_error)?
        .is_some();
    if has_legacy {
        return Ok(true);
    }
    Ok(client
        .query_opt(sql::SELECT_COMMERCE_ENTITLEMENT_SQL, &[&user_id, &MARKET_PRODUCT_TYPE, &product.product_id])
        .await
        .map_err(map_commerce_pg_error)?
        .is_some())
}

async fn resolve_quote_with_client(
    client: &PgRwClient<'_>,
    resource_id: &str,
    viewer_id: Option<&str>,
) -> Result<(MarketplaceQuoteResolution, CommerceConfig), PgRwError> {
    let product = resolve_marketplace_product_client(client, resource_id).await?;
    let config = read_commerce_config_client(client).await?;
    if config.operation_mode != "paid" {
        let policy_notice = config.free_policy_notice.clone();
        let quote = MarketplaceQuoteResolution {
            product,
            operation_mode: "free".into(),
            price_krw: 0,
            amount: 0,
            already_entitled: false,
            checkout_required: false,
            policy_notice,
        };
        return Ok((quote, config));
    }
    let override_price: Option<i32> = client
        .query_opt(sql::SELECT_COMMERCE_PRICE_OVERRIDE_SQL, &[&product.product_id])
        .await
        .map_err(map_commerce_pg_error)?
        .map(|row| row.try_get(0).map_err(decode_err))
        .transpose()?;
    let price_krw = override_price
        .filter(|&v| (0..=MAX_MARKET_PRICE_KRW).contains(&v))
        .unwrap_or(config.default_market_price_krw);
    let already_entitled = match viewer_id.map(str::trim).filter(|s| !s.is_empty()) {
        Some(uid) if !uid.contains('\0') => has_entitlement_client(client, uid, &product).await?,
        _ => false,
    };
    let checkout_required = price_krw > 0 && !already_entitled;
    let policy_notice = config.paid_policy_notice.clone();
    let quote = MarketplaceQuoteResolution {
        product,
        operation_mode: "paid".into(),
        price_krw,
        amount: if checkout_required { price_krw } else { 0 },
        already_entitled,
        checkout_required,
        policy_notice,
    };
    Ok((quote, config))
}

/// 마켓 리소스 견적·권한 판정 (읽기 전용 `with_query_client`, 행 잠금 0건).
pub fn resolve_market_product_for_quote(
    pool: &PgRwPool,
    resource_id: &str,
    viewer_id: Option<&str>,
) -> Result<MarketplaceQuoteResolution, PgRwError> {
    let trimmed = resource_id.trim();
    if trimmed.is_empty() || trimmed.len() > 100 || resource_id.contains('\0') {
        return Err(bad_req_code("commerce_market_resource_invalid", "마켓 리소스 식별자가 올바르지 않아요."));
    }
    let resource_id = trimmed.to_string();
    let viewer_id = viewer_id.map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let (quote, _) = resolve_quote_with_client(&client, &resource_id, viewer_id.as_deref()).await?;
            Ok(quote)
        })
    })
}

fn validate_create_input(user_id: &str, input: &CreateOrderInput) -> Result<String, PgRwError> {
    let actor = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let resource_id = input.resource_id.trim();
    if resource_id.is_empty() || resource_id.len() > 100 || input.resource_id.contains('\0') {
        return Err(bad_req_code("commerce_market_resource_invalid", "마켓 리소스 식별자가 올바르지 않아요."));
    }
    if !is_valid_uuid_str(input.request_id.trim()) {
        return Err(bad_req_code("commerce_request_id_invalid", "결제 요청 식별자가 올바르지 않아요."));
    }
    if !input.accepted_terms {
        return Err(bad_req_code("commerce_terms_required", "결제 및 이용 정책 동의가 필요해요."));
    }
    if !is_valid_provider_mode_pair(input.provider.trim(), input.provider_mode.trim()) {
        return Err(bad_req_code("commerce_provider_invalid", "지원하지 않는 결제 공급자 또는 모드예요."));
    }
    Ok(actor)
}

fn check_idempotent_order_match(existing: &CommerceOrderRow, resource_id: &str) -> Result<(), PgRwError> {
    if existing.resource_id != resource_id {
        return Err(conflict_code(
            "commerce_idempotency_key_reused",
            "다른 리소스에 동일한 결제 요청 식별자를 사용할 수 없어요.",
            None,
        ));
    }
    Ok(())
}

/// 주문 생성 (`TSM_<base36>_<hex16>`, `mock_<hex32>`, `("userId", "createIdempotencyKey")` 멱등).
/// - 생성 시 `confirmIdempotencyKey`는 무작위 UUID로 저장하고 `cancelIdempotencyKey`는 `NULL`로 둔다.
/// - 공개 DTO에는 `paymentKey`·멱등 키를 절대 포함하지 않는다 (`mock` 주문만 `mockPaymentKey` 제공).
pub fn create_order(
    pool: &PgRwPool,
    user_id: &str,
    input: CreateOrderInput,
) -> Result<CommerceOrderCreated, PgRwError> {
    let actor = validate_create_input(user_id, &input)?;
    let resource_id = input.resource_id.trim().to_string();
    let request_id = input.request_id.trim().to_string();
    let provider = input.provider.trim().to_string();
    let provider_mode = input.provider_mode.trim().to_string();
    let terms_override = input.terms_version.clone();
    let now_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            if let Some(row) = tx
                .query_opt(sql::SELECT_ORDER_BY_CREATE_KEY_SQL, &[&actor, &request_id])
                .await
                .map_err(map_commerce_pg_error)?
            {
                let existing = CommerceOrderRow::from_row(&row)?;
                check_idempotent_order_match(&existing, &resource_id)?;
                return Ok(existing.to_created_response(true));
            }
            let (quote, config) = resolve_quote_with_client(&client, &resource_id, Some(&actor)).await?;
            if !quote.checkout_required {
                return Err(conflict_code("commerce_checkout_not_required", "현재 이 리소스는 결제 없이 이용할 수 있어요.", None));
            }
            if quote.amount < MIN_ORDER_AMOUNT_KRW || quote.amount > MAX_MARKET_PRICE_KRW {
                return Err(conflict_code("commerce_invalid_price", "유료 상품 가격이 올바르지 않아요.", None));
            }
            if config.provider != provider {
                return Err(conflict_code("commerce_provider_mismatch", "현재 설정된 결제 공급자와 요청 공급자가 일치하지 않아요.", None));
            }
            if quote.product.product_id.is_empty() || quote.product.product_id.len() > 300 {
                return Err(bad_req_code("commerce_invalid_product", "상품 식별자가 올바르지 않아요."));
            }
            let terms_version = terms_override
                .as_deref()
                .map(|s| bounded_chars(s, 100))
                .filter(|s| !s.is_empty())
                .unwrap_or(config.terms_version);
            let clamped_name = bounded_chars(&quote.product.product_name, 120);
            let product_name = if clamped_name.is_empty() { bounded_chars(&quote.product.resource_id, 120) } else { clamped_name };
            let (row_id, order_id, confirm_key) = (random_uuid_v4(), generate_order_id(now_ms), random_uuid_v4());
            let payment_key = (provider == "mock").then(generate_mock_payment_key);
            let inserted = tx
                .query_opt(
                    sql::INSERT_COMMERCE_ORDER_SQL,
                    &[
                        &row_id, &order_id, &actor, &MARKET_PRODUCT_TYPE, &quote.product.product_id,
                        &quote.product.resource_id, &product_name, &quote.amount, &provider,
                        &provider_mode, &payment_key, &terms_version, &request_id, &confirm_key,
                    ],
                )
                .await
                .map_err(map_commerce_pg_error)?;
            if let Some(row) = inserted {
                return Ok(CommerceOrderRow::from_row(&row)?.to_created_response(false));
            }
            let raced = tx
                .query_opt(sql::SELECT_ORDER_BY_CREATE_KEY_SQL, &[&actor, &request_id])
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("commerce_order_insert_failed".into()))?;
            let existing = CommerceOrderRow::from_row(&raced)?;
            check_idempotent_order_match(&existing, &resource_id)?;
            Ok(existing.to_created_response(true))
        })
    })
}

/// 내 주문 목록 조회 (읽기 전용 `with_query_client`, 최신 100건, `cancelable` 포함).
pub fn list_my_orders(pool: &PgRwPool, user_id: &str) -> Result<Vec<CommerceOrderPublicEntry>, PgRwError> {
    let actor = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let raw_rows = client.query(sql::LIST_USER_ORDERS_SQL, &[&actor]).await.map_err(map_commerce_pg_error)?;
            let mut orders = Vec::with_capacity(raw_rows.len());
            for row in &raw_rows {
                orders.push(CommerceOrderRow::from_row(row)?);
            }
            let library_items = if orders.iter().any(|o| o.provider_status == "DONE") {
                let lib_rows = client
                    .query(sql::SELECT_USER_LIBRARY_CONSUMPTION_SQL, &[&actor])
                    .await
                    .map_err(map_commerce_pg_error)?;
                let mut items = Vec::with_capacity(lib_rows.len());
                for row in &lib_rows {
                    items.push(LibraryConsumptionRow::from_row(row)?);
                }
                items
            } else {
                Vec::new()
            };
            Ok(orders
                .iter()
                .map(|o| {
                    let cancelable = o.provider_status == "DONE" && !is_order_consumed_in_library(o, &library_items);
                    o.to_public_entry(Some(cancelable))
                })
                .collect())
        })
    })
}

/// 주문 영수증 조회 (읽기 전용 `with_query_client`, 본인 또는 `is_staff`만 허용).
pub fn get_order_receipt(
    pool: &PgRwPool,
    user_id: &str,
    is_staff: bool,
    order_id: &str,
) -> Result<CommerceOrderReceipt, PgRwError> {
    let actor = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let oid = order_id.trim();
    if !is_valid_order_id(oid) {
        return Err(order_not_found());
    }
    let oid = oid.to_string();
    let issued_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(sql::SELECT_ORDER_BY_ID_SQL, &[&oid])
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(order_not_found)?;
            let order = CommerceOrderRow::from_row(&row)?;
            if order.user_id != actor && !is_staff {
                return Err(PgRwError::Forbidden("본인의 주문 영수증만 조회할 수 있어요.".into()));
            }
            Ok(order.to_receipt(issued_at))
        })
    })
}

pub(crate) fn evaluate_confirm_prep(
    order: &CommerceOrderRow,
    user_id: &str,
    payment_key: &str,
    amount: u64,
) -> Result<ConfirmPrep, PgRwError> {
    if order.user_id != user_id {
        return Err(order_not_found());
    }
    let order_amount = u64::try_from(order.amount).map_err(|_| {
        conflict_code("commerce_amount_mismatch", "서버 주문 금액과 결제 승인 금액이 일치하지 않아요.", None)
    })?;
    if amount != order_amount {
        return Err(conflict_code("commerce_amount_mismatch", "서버 주문 금액과 결제 승인 금액이 일치하지 않아요.", None));
    }
    if order.provider_status == "CANCELED" {
        return Err(conflict_code("commerce_order_canceled", "이미 취소된 주문이에요.", None));
    }
    if order.payment_key.as_deref().is_some_and(|existing| existing != payment_key) {
        return Err(conflict_code("commerce_payment_key_mismatch", "주문에 연결된 결제 식별자가 일치하지 않아요.", None));
    }
    Ok(ConfirmPrep {
        row_id: order.id.clone(),
        order_id: order.order_id.clone(),
        product_id: order.product_id.clone(),
        amount: order.amount,
        provider: order.provider.clone(),
        provider_mode: order.provider_mode.clone(),
        status: order.provider_status.clone(),
        payment_key: order.payment_key.clone(),
        confirm_idempotency_key: order.confirm_idempotency_key.clone(),
        already_done: matches!(order.provider_status.as_str(), "DONE" | "PARTIAL_CANCELED"),
    })
}

/// Toss 승인 HTTP 호출 전 주문 검증 (읽기 전용 `with_query_client`, DB 잠금 미유지).
pub fn prepare_confirm(
    pool: &PgRwPool,
    user_id: &str,
    order_id: &str,
    payment_key: &str,
    amount: u64,
) -> Result<ConfirmPrep, PgRwError> {
    let actor = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let (oid, pkey) = (order_id.trim(), payment_key.trim());
    if !is_valid_order_id(oid)
        || pkey.is_empty()
        || pkey.len() > 200
        || payment_key.contains('\0')
        || amount < MIN_ORDER_AMOUNT_KRW as u64
        || amount > MAX_MARKET_PRICE_KRW as u64
    {
        return Err(bad_req_code("commerce_confirm_invalid", "결제 승인 정보가 올바르지 않아요."));
    }
    let (oid, pkey) = (oid.to_string(), pkey.to_string());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(sql::SELECT_ORDER_BY_ID_SQL, &[&oid])
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(order_not_found)?;
            evaluate_confirm_prep(&CommerceOrderRow::from_row(&row)?, &actor, &pkey, amount)
        })
    })
}

pub(crate) fn verify_snapshot_and_regression(
    locked: &CommerceOrderRow,
    snapshot: &TossPaymentSnapshot,
) -> Result<(String, i32), PgRwError> {
    let order_amount = u64::try_from(locked.amount).map_err(|_| {
        conflict_code("commerce_provider_payload_mismatch", "결제 공급자 응답과 서버 주문이 일치하지 않아요.", None)
    })?;
    let pkey = snapshot.payment_key.trim();
    if snapshot.order_id != locked.order_id
        || snapshot.currency != COMMERCE_CURRENCY
        || snapshot.total_amount != order_amount
        || pkey.is_empty()
        || pkey.len() > 200
        || snapshot.payment_key.contains('\0')
        || locked.payment_key.as_deref().is_some_and(|existing| existing != pkey)
    {
        return Err(conflict_code("commerce_provider_payload_mismatch", "결제 공급자 응답과 서버 주문이 일치하지 않아요.", None));
    }
    let next_status = snapshot.status.as_str();
    if !is_valid_status(next_status) {
        return Err(conflict_code("commerce_provider_status_unknown", "지원하지 않는 결제 상태가 반환됐어요.", None));
    }
    let balance = snapshot
        .balance_amount
        .unwrap_or(if next_status == "CANCELED" { 0 } else { order_amount });
    if balance > order_amount
        || (next_status == "DONE" && balance != order_amount)
        || (next_status == "CANCELED" && balance != 0)
    {
        return Err(conflict_code("commerce_provider_payload_mismatch", "결제 공급자 응답과 서버 주문 잔액이 일치하지 않아요.", None));
    }
    let next_balance = balance as i32;
    let regresses = match locked.provider_status.as_str() {
        "CANCELED" => next_status != "CANCELED",
        "DONE" => !matches!(next_status, "DONE" | "PARTIAL_CANCELED" | "CANCELED"),
        "PARTIAL_CANCELED" => !matches!(next_status, "PARTIAL_CANCELED" | "CANCELED") || next_balance > locked.balance_amount,
        "ABORTED" | "EXPIRED" => next_status != locked.provider_status && next_status != "CANCELED",
        _ => false,
    };
    if regresses {
        return Err(conflict_code("commerce_order_state_regression", "이전 결제 상태는 현재 정산 상태를 되돌릴 수 없어요.", None));
    }
    Ok((next_status.to_string(), next_balance))
}

fn normalize_iso_opt(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains('\0'))
        .and_then(|s| parse_iso8601_ms(s).and_then(|ms| u64::try_from(ms).ok()))
        .map(format_iso8601_utc)
}

pub(crate) fn validate_event_audit(
    event_key: Option<&str>,
    event_type: &str,
    payload_hash: Option<&str>,
) -> Result<Option<(String, String, String)>, PgRwError> {
    let Some(raw_key) = event_key else { return Ok(None); };
    let key = raw_key.trim();
    if key.is_empty() || key.len() > 200 || raw_key.contains('\0') {
        return Err(bad_req_code("commerce_event_invalid", "결제 이벤트 식별자가 올바르지 않아요."));
    }
    let hash = payload_hash.map(str::trim).unwrap_or("");
    if !is_valid_sha256_hex(hash) {
        return Err(bad_req_code("commerce_event_invalid", "결제 이벤트 해시 형식이 올바르지 않아요."));
    }
    let bounded = bounded_chars(event_type, 80);
    let cleaned_type = if bounded.is_empty() || bounded.contains('\0') { "payment-sync".into() } else { bounded };
    Ok(Some((key.to_string(), cleaned_type, hash.to_string())))
}

pub(crate) fn safe_receipt_url(raw: Option<&str>) -> String {
    let Some(candidate) = raw.map(str::trim).filter(|s| !s.is_empty() && !s.contains('\0')) else {
        return String::new();
    };
    let Ok(url) = Url::parse(candidate) else {
        return String::new();
    };
    if url.scheme() != "https" || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return String::new();
    }
    let normalized = url.to_string();
    if normalized.encode_utf16().count() > 1_000 { String::new() } else { normalized }
}

pub(crate) fn should_write_admin_cancel_audit(
    prev_status: &str,
    next_status: &str,
    admin_id: Option<&str>,
) -> bool {
    admin_id.is_some_and(|id| !id.trim().is_empty())
        && prev_status != "CANCELED"
        && next_status == "CANCELED"
}

pub(crate) fn resolve_next_cancel_reason(
    prev_status: &str,
    prev_reason: &str,
    next_status: &str,
    incoming_reason: Option<&str>,
) -> String {
    if matches!(next_status, "CANCELED" | "PARTIAL_CANCELED")
        && !(prev_status == "CANCELED" && !prev_reason.is_empty())
    {
        return incoming_reason
            .map(|s| bounded_chars(s, 200))
            .filter(|s| !s.is_empty() && !s.contains('\0'))
            .unwrap_or_else(|| prev_reason.to_string());
    }
    prev_reason.to_string()
}

pub(crate) fn entitled_payment_status(status: &str, balance: i32) -> bool {
    status == "DONE" || (status == "PARTIAL_CANCELED" && balance > 0)
}

struct ApplyPaymentMeta {
    audit: Option<(String, String, String)>,
    is_webhook: bool,
    cancel_reason: Option<String>,
    admin_cancel_actor: Option<String>,
}

fn apply_verified_payment_with_meta(
    pool: &PgRwPool,
    order_id: &str,
    toss_snapshot: &TossPaymentSnapshot,
    meta: ApplyPaymentMeta,
) -> Result<ApplyPaymentOutcome, PgRwError> {
    let oid = order_id.trim();
    if !is_valid_order_id(oid) {
        return Err(order_not_found());
    }
    let (oid, snapshot) = (oid.to_string(), toss_snapshot.clone());
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_row = tx
                .query_opt(sql::LOCK_COMMERCE_ORDER_BY_ORDER_ID_SQL, &[&oid])
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(order_not_found)?;
            let locked = CommerceOrderRow::from_row(&locked_row)?;
            let (next_status, next_balance) = verify_snapshot_and_regression(&locked, &snapshot)?;
            let payment_key = snapshot.payment_key.trim().to_string();
            let method = snapshot.method.as_deref().map(|s| bounded_chars(s, 80)).filter(|s| !s.is_empty()).unwrap_or_else(|| locked.method.clone());
            let candidate_receipt = safe_receipt_url(snapshot.receipt_url.as_deref());
            let receipt_url = if candidate_receipt.is_empty() {
                safe_receipt_url(Some(&locked.receipt_url))
            } else {
                candidate_receipt
            };
            let approved_at = normalize_iso_opt(snapshot.approved_at.as_deref()).or_else(|| locked.approved_at.clone());
            let canceled_at = normalize_iso_opt(snapshot.canceled_at.as_deref()).or_else(|| {
                if next_status == "CANCELED" { locked.canceled_at.clone().or_else(|| Some(now_iso.clone())) } else { locked.canceled_at.clone() }
            });
            let webhook_verified_at = if meta.is_webhook { Some(now_iso.clone()) } else { locked.webhook_verified_at.clone() };
            let cancel_reason = resolve_next_cancel_reason(
                &locked.provider_status,
                &locked.cancel_reason,
                &next_status,
                meta.cancel_reason.as_deref(),
            );
            let state_unchanged = locked.provider_status == next_status
                && locked.balance_amount == next_balance
                && locked.payment_key.as_deref() == Some(payment_key.as_str());
            let updated_row = tx
                .query_opt(
                    sql::UPDATE_ORDER_PAYMENT_SQL,
                    &[&locked.id, &next_status, &payment_key, &next_balance, &method, &receipt_url, &approved_at, &canceled_at, &webhook_verified_at, &cancel_reason],
                )
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("commerce_order_update_failed".into()))?;
            let updated = CommerceOrderRow::from_row(&updated_row)?;
            let (mut entitlement_granted, mut entitlement_revoked) = (false, false);
            if entitled_payment_status(&next_status, next_balance) {
                let ent_id = random_uuid_v4();
                let new_grant = !entitled_payment_status(&locked.provider_status, locked.balance_amount);
                let affected = tx.execute(
                    sql::UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL,
                    &[&ent_id, &updated.user_id, &updated.product_type, &updated.product_id, &updated.id, &updated.approved_at, &new_grant],
                )
                .await
                .map_err(map_commerce_pg_error)?;
                entitlement_granted = affected > 0;
            } else if next_status == "CANCELED" || (next_status == "PARTIAL_CANCELED" && next_balance == 0) {
                let revoked = tx
                    .execute(
                        sql::REVOKE_COMMERCE_ENTITLEMENT_BY_ORDER_SQL,
                        &[&updated.user_id, &updated.product_type, &updated.product_id, &updated.id],
                    )
                    .await
                    .map_err(map_commerce_pg_error)?;
                entitlement_revoked = revoked > 0;
            }
            let event_inserted = if let Some((ev_key, ev_type, ev_hash)) = meta.audit {
                let ev_id = random_uuid_v4();
                tx.query_opt(
                    sql::INSERT_COMMERCE_PAYMENT_EVENT_SQL,
                    &[&ev_id, &updated.id, &updated.provider, &ev_key, &ev_type, &true, &ev_hash],
                )
                .await
                .map_err(map_commerce_pg_error)?
                .is_some()
            } else {
                false
            };
            if let Some(admin_id) = meta.admin_cancel_actor.as_deref().filter(|&id| {
                should_write_admin_cancel_audit(&locked.provider_status, &next_status, Some(id))
            }) {
                let details = json!({
                    "reason": cancel_reason,
                    "amount": updated.amount,
                    "provider": updated.provider,
                });
                log_admin_audit_utc_tx(
                    tx,
                    admin_id,
                    "COMMERCE_PAYMENT_CANCEL",
                    "commerce-order",
                    Some(&updated.order_id),
                    &details,
                )
                .await?;
            }
            Ok(ApplyPaymentOutcome {
                order: updated.to_public_entry(None),
                entitlement_granted,
                entitlement_revoked,
                event_inserted,
                idempotent_replay: state_unchanged && !event_inserted,
            })
        })
    })
}

/// Toss HTTP 검증 완료 결과를 `commerce_order -> commerce_entitlement -> commerce_payment_event` 순으로 반영한다.
pub fn apply_verified_payment(
    pool: &PgRwPool,
    order_id: &str,
    toss_snapshot: &TossPaymentSnapshot,
    event_key: Option<&str>,
    event_type: &str,
    payload_hash: Option<&str>,
    is_webhook: bool,
) -> Result<ApplyPaymentOutcome, PgRwError> {
    let audit = validate_event_audit(event_key, event_type, payload_hash)?;
    apply_verified_payment_with_meta(
        pool,
        order_id,
        toss_snapshot,
        ApplyPaymentMeta { audit, is_webhook, cancel_reason: None, admin_cancel_actor: None },
    )
}

/// 검증 완료된 취소 응답을 반영하고, 관리자 취소(`admin_id: Some`)가 `CANCELED`로 전이될 때만 `admin_audit_logs`에 기록한다.
pub fn apply_verified_cancel(
    pool: &PgRwPool,
    order_id: &str,
    toss_snapshot: &TossPaymentSnapshot,
    cancel_reason: &str,
    admin_id: Option<&str>,
) -> Result<ApplyPaymentOutcome, PgRwError> {
    let admin_cancel_actor = match admin_id {
        Some(id) => Some(validate_actor_id(id, LOGIN_REQUIRED_MSG)?),
        None => None,
    };
    apply_verified_payment_with_meta(
        pool,
        order_id,
        toss_snapshot,
        ApplyPaymentMeta {
            audit: None,
            is_webhook: false,
            cancel_reason: Some(cancel_reason.to_string()),
            admin_cancel_actor,
        },
    )
}

/// 취소 HTTP 호출 전 검증 및 `cancelIdempotencyKey` DB 선저장.
/// - 구매자(`is_admin = false`)는 라이브러리 소비 가드를 통과해야 하며, 관리자(`is_admin = true`)는 DB 역할을 검증한 뒤 우회한다.
pub fn prepare_cancel(
    pool: &PgRwPool,
    actor_id: &str,
    is_admin: bool,
    order_id: &str,
    reason: &str,
) -> Result<CancelPrep, PgRwError> {
    let actor = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    let oid = order_id.trim();
    if !is_valid_order_id(oid) {
        return Err(order_not_found());
    }
    let default_reason = if is_admin { "관리자 요청 환불" } else { "구매자 요청 취소" };
    let clamped = bounded_chars(reason, 200);
    let cleaned_reason = if clamped.is_empty() || clamped.contains('\0') { default_reason.to_string() } else { clamped };
    let oid = oid.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if is_admin {
                require_admin_mutation_tx(tx, &actor).await?;
            }
            let row = tx
                .query_opt(sql::LOCK_COMMERCE_ORDER_BY_ORDER_ID_SQL, &[&oid])
                .await
                .map_err(map_commerce_pg_error)?
                .ok_or_else(order_not_found)?;
            let order = CommerceOrderRow::from_row(&row)?;
            if !is_admin && order.user_id != actor {
                return Err(order_not_found());
            }
            if order.provider_status == "CANCELED" {
                let key = order.cancel_idempotency_key.clone().unwrap_or_default();
                let prev_reason = order.cancel_reason.clone();
                return Ok(build_cancel_prep(order, key, prev_reason, true));
            }
            let cancelable_status = if is_admin {
                matches!(order.provider_status.as_str(), "DONE" | "PARTIAL_CANCELED")
            } else {
                order.provider_status == "DONE"
            };
            if !cancelable_status {
                return Err(conflict_code("commerce_order_not_cancelable", "승인 완료된 결제만 취소할 수 있어요.", None));
            }
            if !is_admin {
                let (pub_id, pkg_id) = split_product_id(&order.product_id).unwrap_or(("", ""));
                let lib_rows = tx
                    .query(sql::SELECT_ORDER_CONSUMPTION_LIBRARY_SQL, &[&order.user_id, &pub_id, &pkg_id, &order.resource_id])
                    .await
                    .map_err(map_commerce_pg_error)?;
                let mut items = Vec::with_capacity(lib_rows.len());
                for lib_row in &lib_rows {
                    items.push(LibraryConsumptionRow::from_row(lib_row)?);
                }
                if is_order_consumed_in_library(&order, &items) {
                    return Err(conflict_code("commerce_order_already_consumed", "이미 내 라이브러리에 추가해 사용한 상품은 직접 취소할 수 없어요.", None));
                }
            }
            if order.provider == "toss" && order.payment_key.as_deref().is_none_or(|k| k.trim().is_empty()) {
                return Err(conflict_code("commerce_payment_key_missing", "결제 공급자 키가 없어요.", None));
            }
            let cancel_key = order.cancel_idempotency_key.clone().filter(|k| !k.trim().is_empty()).unwrap_or_else(random_uuid_v4);
            if tx.execute(sql::UPDATE_ORDER_CANCEL_PREP_SQL, &[&order.id, &cancel_key]).await.map_err(map_commerce_pg_error)? == 0 {
                return Err(order_not_found());
            }
            Ok(build_cancel_prep(order, cancel_key, cleaned_reason, false))
        })
    })
}

pub(crate) fn validate_webhook_identity(
    order_id: Option<&str>,
    payment_key: Option<&str>,
) -> Result<(String, String), PgRwError> {
    if order_id.is_some_and(|s| s.contains('\0')) || payment_key.is_some_and(|s| s.contains('\0')) {
        return Err(bad_req_code("commerce_webhook_invalid", "결제 웹훅 식별 정보가 올바르지 않아요."));
    }
    let oid = order_id.map(|s| bounded_chars(s, 64)).unwrap_or_default();
    let pkey = payment_key.map(|s| bounded_chars(s, 200)).unwrap_or_default();
    if (oid.is_empty() && pkey.is_empty()) || (!oid.is_empty() && !is_valid_order_id(&oid)) {
        return Err(bad_req_code("commerce_webhook_invalid", "결제 웹훅 식별 정보가 올바르지 않아요."));
    }
    Ok((oid, pkey))
}

/// Toss 웹훅 대상 주문 조회 (읽기 전용 `with_query_client`, 비-`toss`·미존재는 `404`).
pub fn find_webhook_order(
    pool: &PgRwPool,
    order_id: Option<&str>,
    payment_key: Option<&str>,
) -> Result<WebhookOrderLookup, PgRwError> {
    let (oid, pkey) = validate_webhook_identity(order_id, payment_key)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = if !oid.is_empty() && !pkey.is_empty() {
                let rows = client.query(sql::FIND_WEBHOOK_ORDER_BY_IDENTITY_SQL, &[&oid, &pkey]).await.map_err(map_commerce_pg_error)?;
                if rows.len() > 1 {
                    return Err(bad_req_code("commerce_webhook_invalid", "결제 웹훅 식별 정보가 서로 다른 주문과 충돌해요."));
                }
                rows.into_iter().next()
            } else if !oid.is_empty() {
                client.query_opt(sql::FIND_WEBHOOK_ORDER_BY_ORDER_ID_SQL, &[&oid]).await.map_err(map_commerce_pg_error)?
            } else {
                client.query_opt(sql::FIND_WEBHOOK_ORDER_BY_PAYMENT_KEY_SQL, &[&pkey]).await.map_err(map_commerce_pg_error)?
            };
            let row = row.ok_or_else(order_not_found)?;
            let lookup = WebhookOrderLookup {
                row_id: row.try_get(0).map_err(decode_err)?,
                order_id: row.try_get(1).map_err(decode_err)?,
                user_id: row.try_get(2).map_err(decode_err)?,
                amount: row.try_get(3).map_err(decode_err)?,
                provider: row.try_get(4).map_err(decode_err)?,
                provider_mode: row.try_get(5).map_err(decode_err)?,
                status: row.try_get(6).map_err(decode_err)?,
                payment_key: row.try_get(7).map_err(decode_err)?,
            };
            if lookup.provider != "toss" {
                return Err(order_not_found());
            }
            if (!oid.is_empty() && lookup.order_id != oid)
                || (!pkey.is_empty() && lookup.payment_key.as_deref().is_some_and(|existing| existing != pkey))
            {
                return Err(bad_req_code("commerce_webhook_invalid", "결제 웹훅 식별 정보가 주문 정보와 일치하지 않아요."));
            }
            Ok(lookup)
        })
    })
}
