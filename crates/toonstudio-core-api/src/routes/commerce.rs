#![forbid(unsafe_code)]
//! 상거래(`/api/commerce/*`, `/api/admin/commerce/*`) 결제·주문·권한·웹훅·관리자 설정 핸들러.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::RwLock;

use crate::config::ServerConfig;
use crate::crypto::{constant_time_eq, format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommerceOrderRecord {
    pub id: String,
    pub user_id: String,
    pub title_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource_id: Option<String>,
    pub amount: u64,
    pub currency: String,
    pub provider: String,
    pub status: String,
    pub payment_key: Option<String>,
    pub idempotency_key: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// 마켓플레이스 릴리스 UUID(스타터 카탈로그 또는 공개 릴리스 식별자)를 정규화한다.
pub fn resolve_marketplace_release_uuid(title_id: &str) -> Option<String> {
    let trimmed = title_id.trim();
    if let Some(starter) =
        super::creator_marketplace::starter_catalog::find_starter_by_id(trimmed)
    {
        return Some(starter.id.clone());
    }
    super::me_validation::is_valid_uuid(trimmed).then(|| trimmed.to_ascii_lowercase())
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
struct CommerceInner {
    orders: HashMap<String, CommerceOrderRecord>,
    #[serde(with = "super::domain_store::pairs")]
    idempotency_orders: HashMap<(String, String), String>,
    #[serde(with = "super::domain_store::pairs")]
    entitlements: HashMap<(String, String), CommerceEntitlementRecord>,
    market_prices: HashMap<String, MarketPriceRule>,
}

#[derive(Default)]
pub struct CommerceState {
    inner: RwLock<CommerceInner>,
}

impl CommerceState {
    pub fn new() -> Self {
        Self::default()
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
                    && order.status == "DONE"
                    && order.provider == "toss"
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

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    _config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    match (&req.method, path) {
        (HttpMethod::Get, "/api/commerce/config") => Ok(Some(get_public_config(storage))),
        (HttpMethod::Get, "/api/commerce/orders") => list_my_orders(ctx, state).map(Some),
        (HttpMethod::Post, "/api/commerce/confirm") => confirm_payment(req, ctx, state).map(Some),
        (HttpMethod::Post, "/api/commerce/webhooks/toss") => {
            handle_toss_webhook(req, state).map(Some)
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
        _ => dispatch_dynamic(req, ctx, storage, state),
    }
}

fn dispatch_dynamic(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if let Some(rest) = path.strip_prefix("/api/commerce/market/") {
        if let Some(title_id) = rest.strip_suffix("/quote") {
            if req.method == HttpMethod::Get && !title_id.is_empty() && !title_id.contains('/') {
                return get_market_quote(title_id, ctx, storage, state).map(Some);
            }
        }
        if let Some(title_id) = rest.strip_suffix("/orders") {
            if req.method == HttpMethod::Post && !title_id.is_empty() && !title_id.contains('/') {
                return create_market_order(title_id, req, ctx, storage, state).map(Some);
            }
        }
        return Ok(None);
    }
    if let Some(rest) = path.strip_prefix("/api/admin/commerce/orders/") {
        if let Some(order_id) = rest.strip_suffix("/cancel") {
            if req.method == HttpMethod::Post && !order_id.is_empty() && !order_id.contains('/') {
                return admin_cancel_order(order_id, ctx, storage, state).map(Some);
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

fn get_public_config(storage: &dyn CoreStorage) -> HttpResponse {
    let app_cfg = storage.get_app_config();
    let toss_client_key = std::env::var("TOSS_CLIENT_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let payment_provider = if toss_client_key.is_some() {
        "toss"
    } else {
        "mock"
    };
    no_store_json(
        200,
        &json!({
            "monetizationEnabled": app_cfg.monetization_enabled,
            "billingMode": app_cfg.billing_mode,
            "paymentProvider": payment_provider,
            "tossClientKey": toss_client_key,
            "currency": "KRW",
        }),
    )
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
    title_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let uid = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let (purchasable, price_krw, owned, reason) =
        resolve_quote_locked(title_id, uid, storage, &guard);
    let mut payload = json!({
        "titleId": title_id,
        "purchasable": purchasable,
        "priceKrw": price_krw,
        "currency": "KRW",
        "owned": owned,
        "reason": reason,
    });
    if let (Some(rid), Some(map)) = (
        resolve_marketplace_release_uuid(title_id),
        payload.as_object_mut(),
    ) {
        map.insert("resourceId".into(), json!(rid));
    }
    Ok(no_store_json(200, &payload))
}

fn create_market_order(
    title_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user(ctx)?;
    let body = if req.body.is_empty() {
        json!({})
    } else {
        parse_json_body(req)?
    };
    let idem_key = req
        .single_header("idempotency-key")
        .or_else(|| body.get("idempotencyKey").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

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
                let mut replay = json!({
                    "orderId": existing.id,
                    "order": existing,
                    "idempotentReplay": true,
                });
                if let (Some(rid), Some(map)) = (&existing.resource_id, replay.as_object_mut()) {
                    map.insert("resourceId".into(), json!(rid));
                }
                return Ok(no_store_json(201, &replay));
            }
        }
    }
    let (purchasable, price_krw, owned, reason) =
        resolve_quote_locked(title_id, Some(uid), storage, &guard);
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
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order_id = format!("ord_{}", random_uuid_v4());
    let provider = if std::env::var("TOSS_CLIENT_KEY")
        .ok()
        .is_some_and(|s| !s.trim().is_empty())
    {
        "toss"
    } else {
        "mock"
    };
    let resource_id = resolve_marketplace_release_uuid(title_id);
    let order = CommerceOrderRecord {
        id: order_id.clone(),
        user_id: uid.to_string(),
        title_id: title_id.to_string(),
        resource_id: resource_id.clone(),
        amount: price_krw,
        currency: "KRW".to_string(),
        provider: provider.to_string(),
        status: "READY".to_string(),
        payment_key: None,
        idempotency_key: idem_key.clone(),
        created_at: now_iso.clone(),
        updated_at: now_iso,
    };
    guard.orders.insert(order_id.clone(), order.clone());
    if let Some(key) = idem_key {
        guard
            .idempotency_orders
            .insert((uid.to_string(), key), order_id.clone());
    }
    let mut created = json!({
        "orderId": order_id,
        "order": order,
        "amount": price_krw,
        "currency": "KRW",
    });
    if let (Some(rid), Some(map)) = (resource_id, created.as_object_mut()) {
        map.insert("resourceId".into(), json!(rid));
    }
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
    let entitlements: Vec<&CommerceEntitlementRecord> = guard
        .entitlements
        .iter()
        .filter(|((owner, _), _)| owner == uid)
        .map(|(_, rec)| rec)
        .collect();
    Ok(no_store_json(
        200,
        &json!({ "orders": orders, "entitlements": entitlements }),
    ))
}

fn confirm_payment(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user(ctx)?;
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
    if existing.status == "DONE" {
        let ent = guard
            .entitlements
            .get(&(uid.to_string(), existing.title_id.clone()))
            .cloned();
        let mut resp = json!({ "ok": true, "order": existing, "entitlement": ent, "idempotent": true });
        if let (Some(rid), Some(map)) = (&existing.resource_id, resp.as_object_mut()) {
            map.insert("resourceId".into(), json!(rid));
        }
        return Ok(no_store_json(200, &resp));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order_mut = guard
        .orders
        .get_mut(order_id)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    order_mut.status = "DONE".to_string();
    order_mut.payment_key = Some(payment_key.to_string());
    order_mut.updated_at = now_iso.clone();
    let updated_order = order_mut.clone();
    let ent = CommerceEntitlementRecord {
        user_id: uid.to_string(),
        title_id: updated_order.title_id.clone(),
        order_id: updated_order.id.clone(),
        granted_at: now_iso,
    };
    guard.entitlements.insert(
        (uid.to_string(), updated_order.title_id.clone()),
        ent.clone(),
    );
    let mut resp = json!({ "ok": true, "order": updated_order, "entitlement": ent });
    if let (Some(rid), Some(map)) = (&updated_order.resource_id, resp.as_object_mut()) {
        map.insert("resourceId".into(), json!(rid));
    }
    Ok(no_store_json(200, &resp))
}

fn handle_toss_webhook(req: &HttpRequest, state: &CommerceState) -> Result<HttpResponse, ApiError> {
    if let Ok(secret) = std::env::var("TOSS_WEBHOOK_SECRET") {
        let trimmed = secret.trim();
        if !trimmed.is_empty() {
            let provided = req.single_header("x-toss-signature").unwrap_or("").trim();
            if !constant_time_eq(provided.as_bytes(), trimmed.as_bytes()) {
                return Err(ApiError::unauthorized(
                    None,
                    "유효하지 않은 웹훅 서명이에요.",
                ));
            }
        }
    }
    let body = parse_json_body(req)?;
    let data = body.get("data").unwrap_or(&body);
    let order_id = data
        .get("orderId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let status = data
        .get("status")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if order_id.is_empty() {
        return Ok(no_store_json(200, &json!({ "ok": true, "ignored": true })));
    }
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let Some(existing) = guard.orders.get(order_id).cloned() else {
        return Ok(no_store_json(200, &json!({ "ok": true, "ignored": true })));
    };
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    if status == "DONE" {
        if let Some(order_mut) = guard.orders.get_mut(order_id) {
            order_mut.status = "DONE".to_string();
            order_mut.updated_at = now_iso.clone();
        }
        guard.entitlements.insert(
            (existing.user_id.clone(), existing.title_id.clone()),
            CommerceEntitlementRecord {
                user_id: existing.user_id,
                title_id: existing.title_id,
                order_id: existing.id,
                granted_at: now_iso,
            },
        );
    } else if status == "CANCELED" {
        cancel_order_and_reconcile_entitlement(&mut guard, order_id, &now_iso);
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn admin_get_settings(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let cfg = storage.get_app_config();
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let custom_prices: Vec<&MarketPriceRule> = guard.market_prices.values().collect();
    Ok(no_store_json(
        200,
        &json!({
            "monetizationEnabled": cfg.monetization_enabled,
            "billingMode": cfg.billing_mode,
            "customPrices": custom_prices,
        }),
    ))
}

fn admin_patch_settings(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let body = parse_json_body(req)?;
    let mut cfg = storage.get_app_config();
    if let Some(enabled) = body.get("monetizationEnabled").and_then(Value::as_bool) {
        cfg.monetization_enabled = enabled;
    }
    if let Some(mode) = body.get("billingMode").and_then(Value::as_str) {
        let trimmed = mode.trim();
        if !matches!(trimmed, "free" | "paid" | "hybrid") {
            return Err(ApiError::bad_request("지원하지 않는 billingMode 값이에요."));
        }
        cfg.billing_mode = trimmed.to_string();
    }
    storage
        .set_app_config(cfg.clone())
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    Ok(no_store_json(
        200,
        &json!({
            "ok": true,
            "monetizationEnabled": cfg.monetization_enabled,
            "billingMode": cfg.billing_mode,
        }),
    ))
}

fn admin_list_orders(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let status_filter = req.query_first("status").map(str::trim);
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let mut items: Vec<&CommerceOrderRecord> = guard
        .orders
        .values()
        .filter(|o| status_filter.is_none_or(|s| s.is_empty() || o.status == s))
        .collect();
    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(no_store_json(200, &json!({ "orders": items })))
}

fn admin_cancel_order(
    order_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let Some(updated) = cancel_order_and_reconcile_entitlement(&mut guard, order_id, &now_iso)
    else {
        return Err(ApiError::not_found("주문을 찾을 수 없어요."));
    };
    Ok(no_store_json(200, &json!({ "ok": true, "order": updated })))
}

fn admin_set_market_price(
    title_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let body = parse_json_body(req)?;
    let price_krw = body
        .get("priceKrw")
        .and_then(Value::as_u64)
        .ok_or_else(|| ApiError::bad_request("priceKrw 금액이 필요해요."))?;
    if price_krw > 10_000_000 {
        return Err(ApiError::bad_request(
            "가격은 1천만원 이하만 설정할 수 있어요.",
        ));
    }
    let purchasable = body
        .get("purchasable")
        .and_then(Value::as_bool)
        .unwrap_or(price_krw > 0);
    let rule = MarketPriceRule {
        title_id: title_id.to_string(),
        price_krw,
        purchasable,
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    guard
        .market_prices
        .insert(title_id.to_string(), rule.clone());
    Ok(no_store_json(200, &json!({ "ok": true, "rule": rule })))
}

fn cancel_order_and_reconcile_entitlement(
    guard: &mut CommerceInner,
    order_id: &str,
    now_iso: &str,
) -> Option<CommerceOrderRecord> {
    let order = guard.orders.get_mut(order_id)?;
    order.status = "CANCELED".to_string();
    order.updated_at = now_iso.to_string();
    let updated = order.clone();
    let has_other_done = guard.orders.values().any(|o| {
        o.id != order_id
            && o.user_id == updated.user_id
            && o.title_id == updated.title_id
            && o.status == "DONE"
    });
    if !has_other_done {
        guard
            .entitlements
            .remove(&(updated.user_id.clone(), updated.title_id.clone()));
    }
    Some(updated)
}

fn require_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|p| p.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn require_admin(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<String, ApiError> {
    let uid = require_user(ctx)?;
    let user = storage
        .find_user_by_id(uid)
        .ok_or_else(|| ApiError::unauthorized(None, "다시 로그인해 주세요."))?;
    if user.status != "active" {
        return Err(ApiError::forbidden("정지되었거나 비활성화된 계정이에요."));
    }
    if user.role != "admin" {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(user.id)
}

fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

fn no_store_json(status: u16, value: &Value) -> HttpResponse {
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
        let mut inner: CommerceInner = serde_json::from_value(value).map_err(|_| StoreError)?;
        for order in inner.orders.values_mut() {
            if order.resource_id.is_none() {
                order.resource_id = resolve_marketplace_release_uuid(&order.title_id);
            }
        }
        *self.inner.write().map_err(|_| StoreError)? = inner;
        Ok(())
    }
}
