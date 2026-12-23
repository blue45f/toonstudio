#![forbid(unsafe_code)]
//! 상거래(`/api/commerce/*`, `/api/admin/commerce/*`) 결제·주문·권한·웹훅·관리자 설정 핸들러.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, RwLock};

use super::CoreState;
use super::commerce_market_contract::{
    admin_cancel_order, admin_get_settings, admin_list_orders, admin_patch_settings,
    admin_set_market_price, confirm_payment_json, market_order_created_json, market_quote_json,
    project_order_public_entry, public_config_json, resolve_optional_market_info,
    resolve_runtime_policy,
};
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceOrderRecord {
    pub id: String,
    pub user_id: String,
    pub title_id: String,
    pub amount: u64,
    pub currency: String,
    pub provider: String,
    pub status: String,
    pub payment_key: Option<String>,
    pub idempotency_key: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub product_id: Option<String>,
    #[serde(default)]
    pub resource_id: Option<String>,
    #[serde(default)]
    pub product_name: Option<String>,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default)]
    pub approved_at: Option<String>,
    #[serde(default)]
    pub canceled_at: Option<String>,
    #[serde(default)]
    pub provider_mode: Option<String>,
    #[serde(default)]
    pub balance_amount: Option<u64>,
    #[serde(default)]
    pub provider_verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceEntitlementRecord {
    pub user_id: String,
    pub title_id: String,
    pub order_id: String,
    pub granted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketPriceRule {
    pub title_id: String,
    pub price_krw: u64,
    pub purchasable: bool,
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
pub(super) struct CommerceInner {
    pub(super) orders: HashMap<String, CommerceOrderRecord>,
    #[serde(with = "super::domain_store::pairs")]
    pub(super) idempotency_orders: HashMap<(String, String), String>,
    #[serde(with = "super::domain_store::pairs")]
    pub(super) entitlements: HashMap<(String, String), CommerceEntitlementRecord>,
    pub(super) market_prices: HashMap<String, MarketPriceRule>,
}

#[derive(Default)]
pub struct CommerceState {
    pub(super) inner: RwLock<CommerceInner>,
    checkout_gate: Mutex<()>,
}

impl CommerceState {
    pub fn new() -> Self {
        Self::default()
    }

    pub(super) fn lock_checkout(&self) -> Result<MutexGuard<'_, ()>, ApiError> {
        self.checkout_gate
            .lock()
            .map_err(|_| super::commerce_payment_provider::unavailable())
    }
    pub(super) fn has_pending_market_order(
        &self,
        user_id: &str,
        product_id: &str,
        release_id: &str,
    ) -> bool {
        let Ok(guard) = self.inner.read() else {
            return true;
        };
        guard.orders.values().any(|order| {
            order.user_id == user_id
                && matches!(
                    order.status.as_str(),
                    "READY" | "IN_PROGRESS" | "WAITING_FOR_DEPOSIT"
                )
                && (order.title_id == release_id || order.product_id.as_deref() == Some(product_id))
        })
    }

    pub fn lookup_market_price(&self, candidate_keys: &[&str]) -> Option<(bool, u64)> {
        let guard = self.inner.read().ok()?;
        for &key in candidate_keys {
            if let Some(rule) = guard.market_prices.get(key) {
                return Some((rule.purchasable, rule.price_krw));
            }
            let lower = key.to_ascii_lowercase();
            if lower != key {
                if let Some(rule) = guard.market_prices.get(&lower) {
                    return Some((rule.purchasable, rule.price_krw));
                }
            }
        }
        None
    }

    pub fn has_entitlement_any(&self, user_id: &str, candidate_keys: &[&str]) -> bool {
        let Ok(guard) = self.inner.read() else {
            return false;
        };
        for &key in candidate_keys {
            if guard
                .entitlements
                .contains_key(&(user_id.to_string(), key.to_string()))
            {
                return true;
            }
            let lower = key.to_ascii_lowercase();
            if lower != key
                && guard
                    .entitlements
                    .contains_key(&(user_id.to_string(), lower))
            {
                return true;
            }
        }
        false
    }

    pub fn has_canceled_order_any(&self, user_id: &str, candidate_keys: &[&str]) -> bool {
        let Ok(guard) = self.inner.read() else {
            return true;
        };
        guard.orders.values().any(|order| {
            order.user_id == user_id
                && order.status == "CANCELED"
                && candidate_keys.iter().any(|key| {
                    order.title_id.eq_ignore_ascii_case(key)
                        || order
                            .product_id
                            .as_deref()
                            .is_some_and(|product| product.eq_ignore_ascii_case(key))
                })
        })
    }

    pub fn filter_verified_purchasers(
        &self,
        candidate_keys: &[&str],
        reviewer_ids: &std::collections::HashSet<&str>,
    ) -> std::collections::HashSet<String> {
        let mut verified = std::collections::HashSet::new();
        if candidate_keys.is_empty() || reviewer_ids.is_empty() {
            return verified;
        }
        let Ok(guard) = self.inner.read() else {
            return verified;
        };
        let mut keys: Vec<String> = Vec::with_capacity(candidate_keys.len() * 2);
        for &raw in candidate_keys {
            if !raw.is_empty() && !keys.iter().any(|k| k == raw) {
                keys.push(raw.to_string());
            }
            let lower = raw.to_ascii_lowercase();
            if !lower.is_empty() && !keys.iter().any(|k| k == &lower) {
                keys.push(lower);
            }
        }
        for &uid in reviewer_ids {
            for key in &keys {
                let Some(ent) = guard.entitlements.get(&(uid.to_string(), key.clone())) else {
                    continue;
                };
                let Some(order) = guard.orders.get(&ent.order_id) else {
                    continue;
                };
                if order.user_id == uid
                    && (order.status == "DONE" || order.status == "PARTIAL_CANCELED")
                    && order.provider == "toss"
                    && order.provider_verified
                    && order.currency == "KRW"
                    && order.amount > 0
                    && order
                        .payment_key
                        .as_deref()
                        .is_some_and(|k| !k.trim().is_empty())
                {
                    verified.insert(uid.to_string());
                    break;
                }
            }
        }
        verified
    }
}

pub fn handle_with_core(
    core: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_internal(
        Some(core),
        req,
        ctx,
        &core.config,
        core.storage.as_ref(),
        core.commerce.as_ref(),
    )
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_internal(None, req, ctx, config, storage, state)
}

fn handle_internal(
    core: Option<&CoreState>,
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    match (&req.method, path) {
        (HttpMethod::Get, "/api/commerce/config") => Ok(Some(no_store_json(
            200,
            &public_config_json(storage, config),
        ))),
        (HttpMethod::Get, "/api/commerce/orders") => list_my_orders(ctx, state).map(Some),
        (HttpMethod::Post, "/api/commerce/confirm") => {
            confirm_payment(core, config, storage, req, ctx, state).map(Some)
        }
        (HttpMethod::Post, "/api/commerce/webhooks/toss") => {
            handle_toss_webhook(core, config, req, state).map(Some)
        }
        (HttpMethod::Get, "/api/admin/commerce/settings") => {
            admin_get_settings(ctx, storage, state).map(Some)
        }
        (HttpMethod::Patch, "/api/admin/commerce/settings") => {
            admin_patch_settings(req, ctx, storage).map(Some)
        }
        (HttpMethod::Get, "/api/admin/commerce/orders") => {
            admin_list_orders(req, ctx, storage, state).map(Some)
        }
        _ => dispatch_dynamic(core, config, req, ctx, storage, state),
    }
}

fn dispatch_dynamic(
    core: Option<&CoreState>,
    config: &ServerConfig,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if let Some(rest) = path.strip_prefix("/api/commerce/market/") {
        if let Some(title_id) = rest.strip_suffix("/quote") {
            if req.method == HttpMethod::Get && !title_id.is_empty() && !title_id.contains('/') {
                return get_market_quote(core, config, title_id, ctx, storage, state).map(Some);
            }
        }
        if let Some(title_id) = rest.strip_suffix("/orders") {
            if req.method == HttpMethod::Post && !title_id.is_empty() && !title_id.contains('/') {
                return create_market_order(core, config, title_id, req, ctx, storage, state)
                    .map(Some);
            }
        }
        return Ok(None);
    }
    if let Some(rest) = path.strip_prefix("/api/admin/commerce/orders/") {
        if let Some(order_id) = rest.strip_suffix("/cancel") {
            if req.method == HttpMethod::Post && !order_id.is_empty() && !order_id.contains('/') {
                return admin_cancel_order(core, config, order_id, ctx, storage, state).map(Some);
            }
        }
        return Ok(None);
    }
    if let Some(rest) = path.strip_prefix("/api/admin/commerce/market/") {
        if let Some(title_id) = rest.strip_suffix("/price") {
            if req.method == HttpMethod::Patch && !title_id.is_empty() && !title_id.contains('/') {
                return admin_set_market_price(title_id, req, ctx, storage, state).map(Some);
            }
        }
        return Ok(None);
    }
    Ok(None)
}

fn resolve_quote_locked(
    title_id: &str,
    user_id: Option<&str>,
    storage: &dyn CoreStorage,
    guard: &CommerceInner,
) -> (bool, u64, bool, Option<&'static str>) {
    let app_cfg = storage.get_app_config();
    let owned = user_id.is_some_and(|uid| {
        guard
            .entitlements
            .contains_key(&(uid.to_string(), title_id.to_string()))
    });
    if !app_cfg.monetization_enabled || app_cfg.billing_mode == "free" {
        return (false, 0, owned, Some("FREE_MODE"));
    }
    if let Some(rule) = guard.market_prices.get(title_id) {
        if !rule.purchasable || rule.price_krw == 0 {
            return (false, rule.price_krw, owned, Some("NOT_FOR_SALE"));
        }
        return (true, rule.price_krw, owned, None);
    }
    (true, 300, owned, None)
}

fn get_market_quote(
    core: Option<&CoreState>,
    config: &ServerConfig,
    title_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let market_info = resolve_optional_market_info(core, title_id, uid, state)?;
    let (purchasable, price_krw, owned, reason) = if let Some(ref info) = market_info {
        if info.operation_mode == "free" {
            (false, 0, info.already_entitled, Some("FREE_MODE"))
        } else if info.price_krw == 0 {
            (false, 0, info.already_entitled, Some("NOT_FOR_SALE"))
        } else {
            (true, info.price_krw, info.already_entitled, None)
        }
    } else {
        let guard = state
            .inner
            .read()
            .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
        resolve_quote_locked(title_id, uid, storage, &guard)
    };
    let payload = market_quote_json(
        title_id,
        market_info.as_ref(),
        purchasable,
        price_krw,
        owned,
        reason,
        storage,
        config,
    );
    Ok(no_store_json(200, &payload))
}

fn create_market_order(
    core: Option<&CoreState>,
    config: &ServerConfig,
    title_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_active_user(ctx, storage)?;
    let body = if req.body.is_empty() {
        json!({})
    } else {
        parse_json_body(req)?
    };
    let idem_key = req
        .single_header("idempotency-key")
        .or_else(|| body.get("idempotencyKey").and_then(Value::as_str))
        .or_else(|| body.get("requestId").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let _checkout = state.lock_checkout()?;
    let market_info = resolve_optional_market_info(core, title_id, Some(uid), state)?;
    if market_info.is_some() && body.get("acceptedTerms") != Some(&json!(true)) {
        return Err(ApiError::bad_request("결제 및 이용 정책 동의가 필요해요."));
    }

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    if let Some(key) = &idem_key {
        if let Some(existing_id) = guard
            .idempotency_orders
            .get(&(uid.to_string(), key.clone()))
        {
            if let Some(existing) = guard.orders.get(existing_id) {
                if existing.title_id != title_id {
                    return Err(ApiError::conflict(
                        "IDEMPOTENCY_KEY_REUSED",
                        "다른 작품에 동일한 멱등 키를 사용할 수 없어요.",
                        None,
                    ));
                }
                let replay = market_order_created_json(existing, storage, true, config);
                return Ok(no_store_json(201, &replay));
            }
        }
    }
    let (purchasable, price_krw, owned, reason) = if let Some(ref info) = market_info {
        if info.operation_mode == "free" {
            (false, 0, info.already_entitled, Some("FREE_MODE"))
        } else if info.price_krw == 0 {
            (false, 0, info.already_entitled, Some("NOT_FOR_SALE"))
        } else {
            (true, info.price_krw, info.already_entitled, None)
        }
    } else {
        resolve_quote_locked(title_id, Some(uid), storage, &guard)
    };
    if !purchasable || price_krw == 0 {
        return Err(ApiError::bad_request(
            reason.unwrap_or("현재 구매할 수 없는 작품이에요."),
        ));
    }
    if owned {
        return Err(ApiError::conflict(
            "ALREADY_OWNED",
            "이미 구매한 작품이에요.",
            None,
        ));
    }
    let key = market_info
        .as_ref()
        .map(|m| m.product_id.as_str())
        .unwrap_or(title_id);
    if let Some(order) = guard.orders.values().find(|order| {
        order.user_id == uid
            && (order.title_id == title_id || order.product_id.as_deref() == Some(key))
            && matches!(
                order.status.as_str(),
                "READY" | "IN_PROGRESS" | "WAITING_FOR_DEPOSIT"
            )
    }) {
        return Err(ApiError::conflict(
            "ORDER_ALREADY_PENDING",
            "결제 진행 중인 주문이 있어요. 기존 주문을 확인하거나 취소해 주세요.",
            Some(json!({ "orderId": order.id })),
        ));
    }
    super::commerce_payment_provider::require_new_native_purchase(config.is_production())?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order_id = format!("ord_{}", random_uuid_v4());
    let pol = resolve_runtime_policy(storage, config);
    if !pol.checkout_enabled {
        return Err(super::commerce_payment_provider::unavailable());
    }
    let order = CommerceOrderRecord {
        id: order_id.clone(),
        user_id: uid.to_string(),
        title_id: title_id.to_string(),
        amount: price_krw,
        currency: "KRW".to_string(),
        provider: pol.provider.to_string(),
        status: "READY".to_string(),
        payment_key: None,
        idempotency_key: idem_key.clone(),
        created_at: now_iso.clone(),
        updated_at: now_iso,
        product_id: market_info.as_ref().map(|m| m.product_id.clone()),
        resource_id: market_info.as_ref().map(|m| m.resource_id.clone()),
        product_name: market_info.as_ref().map(|m| m.product_name.clone()),
        method: None,
        approved_at: None,
        canceled_at: None,
        provider_mode: Some(pol.provider_mode.to_string()),
        balance_amount: Some(price_krw),
        provider_verified: false,
    };
    guard.orders.insert(order_id.clone(), order.clone());
    if let Some(key) = idem_key {
        guard
            .idempotency_orders
            .insert((uid.to_string(), key), order_id);
    }
    let created = market_order_created_json(&order, storage, false, config);
    Ok(no_store_json(201, &created))
}

fn list_my_orders(ctx: &RequestContext, state: &CommerceState) -> Result<HttpResponse, ApiError> {
    let uid = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let mut orders: Vec<&CommerceOrderRecord> =
        guard.orders.values().filter(|o| o.user_id == uid).collect();
    orders.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    let items: Vec<Value> = orders
        .iter()
        .map(|o| project_order_public_entry(o))
        .collect();
    let entitlements: Vec<&CommerceEntitlementRecord> = guard
        .entitlements
        .iter()
        .filter(|((owner, _), _)| owner == uid)
        .map(|(_, rec)| rec)
        .collect();
    Ok(no_store_json(
        200,
        &json!({ "items": items, "orders": orders, "entitlements": entitlements }),
    ))
}

fn confirm_payment(
    core: Option<&CoreState>,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_active_user(ctx, storage)?;
    let body = parse_json_body(req)?;
    let order_id = body
        .get("orderId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("orderId가 필요해요."))?;
    let payment_key = body
        .get("paymentKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("paymentKey가 필요해요."))?;
    let amount = body
        .get("amount")
        .and_then(Value::as_u64)
        .ok_or_else(|| ApiError::bad_request("결제 금액이 필요해요."))?;

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let existing = guard
        .orders
        .get(order_id)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?
        .clone();
    if existing.user_id != uid {
        return Err(ApiError::forbidden("본인의 주문만 결제 승인할 수 있어요."));
    }
    if existing.status == "CANCELED" {
        return Err(ApiError::conflict(
            "ORDER_CANCELED",
            "이미 취소된 주문이에요.",
            None,
        ));
    }
    if existing.amount != amount {
        return Err(ApiError::new(
            400,
            json!({
                "code": "AMOUNT_MISMATCH",
                "error": "결제 금액이 주문 금액과 일치하지 않아요.",
            }),
        ));
    }
    let ent_key = existing
        .product_id
        .clone()
        .unwrap_or_else(|| existing.title_id.clone());
    if existing
        .payment_key
        .as_deref()
        .is_some_and(|key| key != payment_key)
    {
        return Err(ApiError::bad_request(
            "주문의 결제 식별자가 일치하지 않아요.",
        ));
    }
    if existing.provider == "mock" {
        config
            .commerce_payment
            .require_mock(config.is_production())?;
        if payment_key != format!("mock_pay_{}", existing.id) {
            return Err(ApiError::forbidden(
                "개발용 모의 결제 식별자가 일치하지 않아요.",
            ));
        }
    }
    if matches!(existing.status.as_str(), "DONE" | "PARTIAL_CANCELED")
        && (existing.provider == "mock" || existing.provider_verified)
    {
        let ent = guard.entitlements.get(&(uid.to_string(), ent_key)).cloned();
        return Ok(no_store_json(
            200,
            &confirm_payment_json(&existing, ent.as_ref(), true),
        ));
    }
    let payment = if existing.provider == "mock" {
        super::commerce_payment_provider::VerifiedPayment {
            payment_key: payment_key.to_string(),
            status: "DONE".to_string(),
            balance: existing.amount,
            method: Some("mock".to_string()),
            approved_at: Some(format_iso8601_utc(unix_timestamp_ms())),
            provider_mode: Some("mock".to_string()),
        }
    } else {
        let core = core.ok_or_else(super::commerce_payment_provider::unavailable)?;
        let action = if existing.status == "DONE" || existing.provider_mode.is_none() {
            super::commerce_payment_provider::Action::Query
        } else {
            super::commerce_payment_provider::Action::Confirm
        };
        super::commerce_payment_provider::verify_payment(
            &config.commerce_payment,
            core.outbound.as_ref(),
            config.is_production(),
            &existing,
            payment_key,
            action,
        )?
    };
    let updated = apply_verified_payment(&mut guard, &existing, payment)?;
    let ent = guard.entitlements.get(&(uid.to_string(), ent_key)).cloned();
    Ok(no_store_json(
        200,
        &confirm_payment_json(&updated, ent.as_ref(), false),
    ))
}

pub(super) fn apply_verified_payment(
    guard: &mut CommerceInner,
    existing: &CommerceOrderRecord,
    payment: super::commerce_payment_provider::VerifiedPayment,
) -> Result<CommerceOrderRecord, ApiError> {
    if guard.orders.values().any(|order| {
        order.id != existing.id
            && order.payment_key.as_deref() == Some(payment.payment_key.as_str())
    }) {
        return Err(ApiError::conflict(
            "PAYMENT_KEY_REUSED",
            "다른 주문에 연결된 결제 식별자예요.",
            None,
        ));
    }
    if existing.status == "CANCELED" && payment.status != "CANCELED" {
        // 오래된 알림이 취소된 주문이나 권한을 되살릴 수 없다.
        return Err(ApiError::conflict(
            "ORDER_CANCELED",
            "이미 취소된 주문이에요.",
            None,
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order = guard
        .orders
        .get_mut(&existing.id)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    order.status = payment.status;
    order.payment_key = Some(payment.payment_key);
    order.method = payment.method;
    if payment.approved_at.is_some() {
        order.approved_at = payment.approved_at;
    }
    order.balance_amount = Some(payment.balance);
    order.provider_verified = order.provider == "toss";
    order.provider_mode = payment.provider_mode;
    order.updated_at = now_iso.clone();
    let updated = order.clone();
    let ent_key = updated
        .product_id
        .clone()
        .unwrap_or_else(|| updated.title_id.clone());
    if updated.status == "DONE" || (updated.status == "PARTIAL_CANCELED" && payment.balance > 0) {
        guard.entitlements.insert(
            (updated.user_id.clone(), ent_key.clone()),
            CommerceEntitlementRecord {
                user_id: updated.user_id.clone(),
                title_id: ent_key,
                order_id: updated.id.clone(),
                granted_at: now_iso,
            },
        );
    } else if updated.status == "CANCELED" {
        return cancel_order_and_reconcile_entitlement(guard, &updated.id, &now_iso)
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."));
    }
    Ok(updated)
}

fn handle_toss_webhook(
    core: Option<&CoreState>,
    config: &ServerConfig,
    req: &HttpRequest,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    config
        .commerce_payment
        .verify_webhook_signature(req.single_header("x-toss-signature").unwrap_or("").trim())?;
    let body = parse_json_body(req)?;
    let data = body.get("data").unwrap_or(&body);
    let order_id = data
        .get("orderId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let supplied_key = data
        .get("paymentKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|key| !key.is_empty());
    if order_id.is_empty() {
        return Err(ApiError::bad_request("웹훅 주문 식별자가 필요해요."));
    }
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let Some(existing) = guard.orders.get(order_id).cloned() else {
        return Ok(no_store_json(200, &json!({ "ok": true, "ignored": true })));
    };
    if existing.provider != "toss" {
        return Err(ApiError::bad_request("Toss 결제 주문만 확인할 수 있어요."));
    }
    let key = supplied_key
        .or(existing.payment_key.as_deref())
        .ok_or_else(|| ApiError::bad_request("웹훅 결제 식별자가 필요해요."))?;
    let core = core.ok_or_else(super::commerce_payment_provider::unavailable)?;
    let payment = super::commerce_payment_provider::verify_payment(
        &config.commerce_payment,
        core.outbound.as_ref(),
        config.is_production(),
        &existing,
        key,
        super::commerce_payment_provider::Action::Query,
    )?;
    apply_verified_payment(&mut guard, &existing, payment)?;
    Ok(no_store_json(200, &json!({ "ok": true })))
}

pub(super) fn cancel_order_and_reconcile_entitlement(
    guard: &mut CommerceInner,
    order_id: &str,
    now_iso: &str,
) -> Option<CommerceOrderRecord> {
    let order = guard.orders.get_mut(order_id)?;
    order.status = "CANCELED".to_string();
    order.balance_amount = Some(0);
    order.canceled_at = Some(now_iso.to_string());
    order.updated_at = now_iso.to_string();
    let updated = order.clone();
    let ent_key = updated
        .product_id
        .as_deref()
        .unwrap_or(updated.title_id.as_str());
    let other = guard
        .orders
        .values()
        .find(|o| {
            o.id != order_id
                && o.user_id == updated.user_id
                && (o.status == "DONE" || o.status == "PARTIAL_CANCELED")
                && (o.title_id == updated.title_id
                    || o.product_id.as_deref().unwrap_or(o.title_id.as_str()) == ent_key)
        })
        .cloned();
    guard.entitlements.retain(|(owner, key), rec| {
        !(owner == &updated.user_id
            && (rec.order_id == order_id || key == &updated.title_id || key == ent_key))
    });
    if let Some(other) = other {
        let key = other
            .product_id
            .clone()
            .unwrap_or_else(|| other.title_id.clone());
        guard.entitlements.insert(
            (other.user_id.clone(), key.clone()),
            CommerceEntitlementRecord {
                user_id: other.user_id,
                title_id: key,
                order_id: other.id,
                granted_at: other
                    .approved_at
                    .unwrap_or_else(|| other.updated_at.clone()),
            },
        );
    }
    Some(updated)
}

pub(super) fn require_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|p| p.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn require_active_user<'a>(
    ctx: &'a RequestContext,
    storage: &dyn CoreStorage,
) -> Result<&'a str, ApiError> {
    let uid = require_user(ctx)?;
    let user = storage
        .find_user_by_id(uid)
        .ok_or_else(|| ApiError::unauthorized(None, "다시 로그인해 주세요."))?;
    if user.status != "active" {
        return Err(ApiError::forbidden("정지되었거나 비활성화된 계정이에요."));
    }
    Ok(uid)
}

pub(super) fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

impl super::domain_store::DomainState for CommerceState {
    const NAME: &'static str = "commerce";
    fn snapshot(&self) -> Result<Value, super::domain_store::StoreError> {
        let inner =
            serde_json::to_value(&self.inner).map_err(|_| super::domain_store::StoreError)?;
        Ok(inner)
    }
    fn restore(&self, value: Value) -> Result<(), super::domain_store::StoreError> {
        use super::domain_store::StoreError;

        *self.inner.write().map_err(|_| StoreError)? =
            serde_json::from_value(value).map_err(|_| StoreError)?;
        Ok(())
    }
}
