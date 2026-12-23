#![forbid(unsafe_code)]
//! `@toonstudio/contracts/commerce` 호환 마켓 결제 설정·견적·주문·내역 투영 헬퍼.

use serde_json::{json, Value};

use super::commerce::{
    cancel_order_and_reconcile_entitlement, no_store_json, parse_json_body, require_user,
    CommerceEntitlementRecord, CommerceOrderRecord, CommerceState, MarketPriceRule,
};
use super::creator_marketplace::{
    resolve_marketplace_checkout_target, MarketplaceCheckoutInfo, MarketplaceCheckoutTarget,
    DEFAULT_PAID_MARKET_PRICE_KRW_BRIDGE,
};
use super::CoreState;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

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

pub const DEFAULT_COMMERCE_FREE_POLICY_NOTICE: &str = "현재 사이트는 무료 운영 모드예요. 서비스 이용료는 받지 않으며, 마켓 리소스의 GPL·CC·ToonStudio 등 개별 라이선스 조건은 각 리소스 표기를 따라요.";
pub const DEFAULT_COMMERCE_PAID_POLICY_NOTICE: &str = "현재 사이트는 유료 운영 모드예요. 유료 마켓 리소스는 결제 후 계정 이용 권한이 부여되며, 결제 여부와 별개로 각 리소스의 라이선스·출처 조건은 계속 적용돼요.";
pub const DEFAULT_COMMERCE_TERMS_VERSION: &str = "commerce-2026-09-18";

pub struct CommerceRuntimePolicy {
    pub monetization_enabled: bool,
    pub billing_mode: String,
    pub operation_mode: &'static str,
    pub provider: &'static str,
    pub provider_mode: &'static str,
    pub client_key: Option<String>,
    pub checkout_enabled: bool,
    pub disabled_reason: Option<&'static str>,
    pub default_market_price_krw: u64,
    pub policy_notice: &'static str,
}

pub fn resolve_runtime_policy(
    storage: &dyn CoreStorage,
    config: &ServerConfig,
) -> CommerceRuntimePolicy {
    let app_cfg = storage.get_app_config();
    let settings = &config.commerce_payment;
    let client_key = if config.is_production() {
        None
    } else {
        settings.client_key(false)
    };
    let provider = settings.provider();
    let provider_mode = settings.mode();
    let provider_ready = settings.checkout_enabled(config.is_production());
    let paid = app_cfg.monetization_enabled && app_cfg.billing_mode != "free";
    let operation_mode = if paid { "paid" } else { "free" };
    let default_market_price_krw = if paid {
        DEFAULT_PAID_MARKET_PRICE_KRW_BRIDGE
    } else {
        0
    };
    let policy_notice = if paid {
        DEFAULT_COMMERCE_PAID_POLICY_NOTICE
    } else {
        DEFAULT_COMMERCE_FREE_POLICY_NOTICE
    };
    CommerceRuntimePolicy {
        monetization_enabled: app_cfg.monetization_enabled,
        billing_mode: app_cfg.billing_mode,
        operation_mode,
        provider,
        provider_mode,
        client_key,
        checkout_enabled: paid && provider_ready && !config.is_production(),
        disabled_reason: if !paid {
            Some("현재 무료 운영 모드예요.")
        } else if config.is_production() {
            Some(super::commerce_payment_provider::NATIVE_PURCHASE_DISABLED_CODE)
        } else if !provider_ready {
            Some("결제 설정이 아직 준비되지 않았어요.")
        } else {
            None
        },
        default_market_price_krw,
        policy_notice,
    }
}

pub fn public_config_json(storage: &dyn CoreStorage, config: &ServerConfig) -> Value {
    let pol = resolve_runtime_policy(storage, config);
    json!({
        "monetizationEnabled": pol.monetization_enabled,
        "billingMode": pol.billing_mode,
        "paymentProvider": pol.provider,
        "tossClientKey": pol.client_key,
        "operationMode": pol.operation_mode,
        "provider": pol.provider,
        "providerMode": pol.provider_mode,
        "checkoutEnabled": pol.checkout_enabled,
        "disabledReason": pol.disabled_reason,
        "clientKey": pol.client_key,
        "currency": "KRW",
        "paymentMethods": COMMERCE_PAYMENT_METHODS,
        "defaultMarketPriceKrw": pol.default_market_price_krw,
        "policyNotice": pol.policy_notice,
        "termsVersion": DEFAULT_COMMERCE_TERMS_VERSION,
    })
}

pub fn market_quote_json(
    title_id: &str,
    market_info: Option<&MarketplaceCheckoutInfo>,
    purchasable: bool,
    price_krw: u64,
    owned: bool,
    reason: Option<&'static str>,
    storage: &dyn CoreStorage,
    config: &ServerConfig,
) -> Value {
    let pol = resolve_runtime_policy(storage, config);
    let resource_id = market_info
        .map(|m| m.resource_id.as_str())
        .unwrap_or(title_id);
    let product_id = market_info
        .map(|m| m.product_id.as_str())
        .unwrap_or(title_id);
    let product_name = market_info
        .map(|m| m.product_name.as_str())
        .unwrap_or(title_id);
    let already_entitled = market_info.map_or(owned, |m| m.already_entitled || owned);
    let checkout_required =
        pol.operation_mode == "paid" && purchasable && price_krw > 0 && !already_entitled;
    let contract_amount = if checkout_required { price_krw } else { 0 };
    json!({
        "titleId": title_id,
        "purchasable": purchasable,
        "priceKrw": price_krw,
        "owned": already_entitled,
        "reason": reason,
        "resourceId": resource_id,
        "productId": product_id,
        "productType": "market-resource",
        "productName": product_name,
        "operationMode": pol.operation_mode,
        "checkoutRequired": checkout_required,
        "alreadyEntitled": already_entitled,
        "amount": contract_amount,
        "currency": "KRW",
        "provider": pol.provider,
        "providerMode": pol.provider_mode,
        "checkoutEnabled": pol.checkout_enabled,
        "disabledReason": pol.disabled_reason,
        "paymentMethods": COMMERCE_PAYMENT_METHODS,
        "policyNotice": pol.policy_notice,
    })
}

pub fn project_order_public_entry(order: &CommerceOrderRecord) -> Value {
    let provider_mode = order
        .provider_mode
        .as_deref()
        .unwrap_or(if order.provider == "mock" {
            "mock"
        } else {
            "test"
        });
    let product_id = order.product_id.as_deref().unwrap_or(&order.title_id);
    let resource_id = order.resource_id.as_deref().unwrap_or(&order.title_id);
    let product_name = order.product_name.as_deref().unwrap_or(&order.title_id);
    let balance_amount = if order.status == "CANCELED" {
        0
    } else {
        order.balance_amount.unwrap_or(order.amount)
    };
    let method = order
        .method
        .as_deref()
        .unwrap_or(if order.provider == "mock" {
            "mock"
        } else {
            "card"
        });
    json!({
        "orderId": order.id,
        "productType": "market-resource",
        "productId": product_id,
        "resourceId": resource_id,
        "productName": product_name,
        "amount": order.amount,
        "balanceAmount": balance_amount,
        "currency": order.currency,
        "provider": order.provider,
        "providerMode": provider_mode,
        "status": order.status,
        "method": method,
        "receiptUrl": "",
        "approvedAt": order.approved_at,
        "canceledAt": order.canceled_at,
    })
}

pub fn market_order_created_json(
    order: &CommerceOrderRecord,
    storage: &dyn CoreStorage,
    idempotent_replay: bool,
    config: &ServerConfig,
) -> Value {
    let pol = resolve_runtime_policy(storage, config);
    let mut entry = project_order_public_entry(order);
    let mock_key = (order.provider == "mock").then(|| format!("mock_pay_{}", order.id));
    if let Value::Object(ref mut map) = entry {
        map.insert("order".into(), json!(order));
        map.insert("clientKey".into(), json!(pol.client_key));
        map.insert("mockPaymentKey".into(), json!(mock_key));
        map.insert("paymentMethods".into(), json!(COMMERCE_PAYMENT_METHODS));
        map.insert("policyNotice".into(), json!(pol.policy_notice));
        if idempotent_replay {
            map.insert("idempotentReplay".into(), json!(true));
        }
    }
    entry
}

pub fn confirm_payment_json(
    order: &CommerceOrderRecord,
    entitlement: Option<&CommerceEntitlementRecord>,
    idempotent: bool,
) -> Value {
    let mut entry = project_order_public_entry(order);
    if let Value::Object(ref mut map) = entry {
        map.insert("ok".into(), json!(true));
        map.insert("order".into(), json!(order));
        map.insert("entitlement".into(), json!(entitlement));
        if idempotent {
            map.insert("idempotent".into(), json!(true));
        }
    }
    entry
}

pub(super) fn resolve_optional_market_info(
    core: Option<&CoreState>,
    title_id: &str,
    user_id: Option<&str>,
    state: &CommerceState,
) -> Result<Option<MarketplaceCheckoutInfo>, ApiError> {
    let Some(core_state) = core else {
        return Ok(None);
    };
    match resolve_marketplace_checkout_target(core_state, title_id, user_id)? {
        MarketplaceCheckoutTarget::Available(info) => Ok(Some(info)),
        MarketplaceCheckoutTarget::NonHead { current_head_id } => Err(ApiError::conflict(
            "commerce_market_current_release_required",
            "현재 공개된 최신 버전에서 결제를 진행해 주세요.",
            Some(json!({ "currentReleaseId": current_head_id })),
        )),
        MarketplaceCheckoutTarget::Unavailable => Err(ApiError::new(
            404,
            json!({
                "statusCode": 404,
                "error": "Not Found",
                "code": "commerce_market_resource_unavailable",
                "message": "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            }),
        )),
        MarketplaceCheckoutTarget::NotFound => {
            if state.lookup_market_price(&[title_id]).is_none() {
                return Err(ApiError::new(
                    404,
                    json!({
                        "statusCode": 404,
                        "error": "Not Found",
                        "code": "commerce_market_resource_not_found",
                        "message": "결제할 마켓 리소스를 찾을 수 없어요.",
                    }),
                ));
            }
            Ok(None)
        }
    }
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

pub(super) fn admin_get_settings(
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

pub(super) fn admin_patch_settings(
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

pub(super) fn admin_list_orders(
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

pub(super) fn admin_cancel_order(
    core: Option<&CoreState>,
    config: &ServerConfig,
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
    let existing = guard
        .orders
        .get(order_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    if existing.status == "CANCELED" {
        return Ok(no_store_json(
            200,
            &json!({ "ok": true, "order": existing }),
        ));
    }
    if existing.provider == "mock" {
        config
            .commerce_payment
            .require_mock(config.is_production())?;
    } else if let Some(key) = existing.payment_key.as_deref() {
        let core = core.ok_or_else(super::commerce_payment_provider::unavailable)?;
        // 구 원장은 결제 환경이 기록되지 않았다. 현재 키로 주문을 인증 조회한 후에만 취소한다.
        let mut verified_order = existing.clone();
        if verified_order.provider_mode.is_none() {
            let verified = super::commerce_payment_provider::verify_payment(
                &config.commerce_payment,
                core.outbound.as_ref(),
                config.is_production(),
                &existing,
                key,
                super::commerce_payment_provider::Action::Query,
            )?;
            if verified.status == "CANCELED" {
                let updated =
                    super::commerce::apply_verified_payment(&mut guard, &existing, verified)?;
                return Ok(no_store_json(200, &json!({ "ok": true, "order": updated })));
            }
            verified_order.provider_mode = verified.provider_mode;
        }
        let payment = super::commerce_payment_provider::verify_payment(
            &config.commerce_payment,
            core.outbound.as_ref(),
            config.is_production(),
            &verified_order,
            key,
            super::commerce_payment_provider::Action::Cancel,
        )?;
        super::commerce::apply_verified_payment(&mut guard, &existing, payment)?;
    } else {
        // READY/no-key is not proof that money was never captured: provider approval
        // may have succeeded before the local ledger commit failed. Reconcile with
        // the provider payment key before attempting cancellation.
        return Err(super::commerce_payment_provider::unavailable());
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let updated = cancel_order_and_reconcile_entitlement(&mut guard, order_id, &now_iso)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    Ok(no_store_json(200, &json!({ "ok": true, "order": updated })))
}

pub(super) fn admin_set_market_price(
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
