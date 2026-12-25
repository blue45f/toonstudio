#![forbid(unsafe_code)]
//! `@toonstudio/contracts/commerce` 호환 마켓 결제 설정·견적·주문·내역 투영 헬퍼.

use serde_json::{json, Value};

use super::commerce::{
    cancel_order_and_reconcile_entitlement, no_store_json, parse_json_body, require_user,
    CommerceEntitlementRecord, CommerceInner, CommerceOrderRecord, CommerceSettingsOverrides,
    CommerceState, MarketPriceRule,
};
use super::creator_marketplace::{
    resolve_marketplace_checkout_target, resolve_marketplace_order_metadata,
    MarketplaceCheckoutInfo, MarketplaceCheckoutTarget, DEFAULT_PAID_MARKET_PRICE_KRW_BRIDGE,
};
use super::native_dispatch::has_sensitive_auth_headers;
use super::CoreState;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

pub(super) const COMMERCE_PUBLIC_CACHE_CONTROL: &str =
    "public, max-age=300, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400";
pub(super) const COMMERCE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
pub(super) const COMMERCE_VARY_AUTH: &str = "Authorization, Cookie, X-User-Id";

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
    pub payment_methods: Vec<String>,
    pub free_policy_notice: String,
    pub paid_policy_notice: String,
    pub policy_notice: String,
    pub terms_version: String,
}

pub fn resolve_runtime_policy_with_overrides(
    storage: &dyn CoreStorage,
    config: &ServerConfig,
    overrides: Option<&CommerceSettingsOverrides>,
) -> CommerceRuntimePolicy {
    let app_cfg = storage.get_app_config();
    let settings = &config.commerce_payment;
    let provider = match overrides.and_then(|o| o.provider.as_deref()).map(str::trim) {
        Some("toss") => "toss",
        Some("mock") if !config.is_production() => "mock",
        _ => settings.provider(),
    };
    let provider_mode = if provider == "mock" {
        "mock"
    } else if settings.provider() == "toss" {
        settings.mode()
    } else {
        "test"
    };
    let provider_ready =
        settings.provider() == provider && settings.checkout_enabled(config.is_production());
    let client_key = if config.is_production() || provider != "toss" || settings.provider() != "toss" {
        None
    } else {
        settings.client_key(false)
    };
    let paid = app_cfg.monetization_enabled && app_cfg.billing_mode != "free";
    let operation_mode = if paid { "paid" } else { "free" };
    let base_default_price = if paid {
        DEFAULT_PAID_MARKET_PRICE_KRW_BRIDGE
    } else {
        0
    };
    let default_market_price_krw = overrides
        .and_then(|o| o.default_market_price_krw)
        .unwrap_or(base_default_price);
    let payment_methods: Vec<String> = overrides
        .and_then(|o| o.payment_methods.as_ref())
        .filter(|list| !list.is_empty())
        .cloned()
        .unwrap_or_else(|| {
            COMMERCE_PAYMENT_METHODS
                .iter()
                .map(|m| (*m).to_string())
                .collect()
        });
    let free_policy_notice = overrides
        .and_then(|o| o.free_policy_notice.as_deref())
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_COMMERCE_FREE_POLICY_NOTICE)
        .to_string();
    let paid_policy_notice = overrides
        .and_then(|o| o.paid_policy_notice.as_deref())
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_COMMERCE_PAID_POLICY_NOTICE)
        .to_string();
    let policy_notice = if paid {
        paid_policy_notice.clone()
    } else {
        free_policy_notice.clone()
    };
    let terms_version = overrides
        .and_then(|o| o.terms_version.as_deref())
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_COMMERCE_TERMS_VERSION)
        .to_string();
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
        payment_methods,
        free_policy_notice,
        paid_policy_notice,
        policy_notice,
        terms_version,
    }
}

pub fn public_config_response(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    config: &ServerConfig,
    state: &CommerceState,
) -> HttpResponse {
    let overrides = state.inner.read().ok().and_then(|g| g.settings.clone());
    let body = public_config_json_with_overrides(storage, config, overrides.as_ref());
    let mut res = HttpResponse::json(200, &body);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && ctx.auth_user.is_none()
    {
        res.set_header("Cache-Control", COMMERCE_PUBLIC_CACHE_CONTROL);
    } else {
        res.set_header("Cache-Control", COMMERCE_PRIVATE_NO_STORE);
    }
    res.set_header("Vary", COMMERCE_VARY_AUTH);
    res
}

fn public_config_json_with_overrides(
    storage: &dyn CoreStorage,
    config: &ServerConfig,
    overrides: Option<&CommerceSettingsOverrides>,
) -> Value {
    let pol = resolve_runtime_policy_with_overrides(storage, config, overrides);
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
        "paymentMethods": pol.payment_methods,
        "defaultMarketPriceKrw": pol.default_market_price_krw,
        "policyNotice": pol.policy_notice,
        "termsVersion": pol.terms_version,
    })
}

pub fn market_quote_json(
    title_id: &str,
    market_info: Option<&MarketplaceCheckoutInfo>,
    quote: (bool, u64, bool, Option<&'static str>),
    storage: &dyn CoreStorage,
    config: &ServerConfig,
    overrides: Option<&CommerceSettingsOverrides>,
) -> Value {
    let (purchasable, price_krw, owned, reason) = quote;
    let pol = resolve_runtime_policy_with_overrides(storage, config, overrides);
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
        "paymentMethods": pol.payment_methods,
        "policyNotice": pol.policy_notice,
    })
}

pub fn project_order_public_entry(order: &CommerceOrderRecord) -> Value {
    let provider_mode = order.provider_mode.as_deref().unwrap_or(match order.provider.as_str() {
        "mock" => "mock",
        "studio_credit" => "live",
        _ => "test",
    });
    let product_id = order.product_id.as_deref().unwrap_or(&order.title_id);
    let resource_id = order.resource_id.as_deref().unwrap_or(&order.title_id);
    let product_name = order.product_name.as_deref().unwrap_or(&order.title_id);
    let balance_amount = if order.status == "CANCELED" {
        0
    } else {
        order.balance_amount.unwrap_or(order.amount)
    };
    let method = order.method.as_deref().unwrap_or(match order.provider.as_str() {
        "mock" => "mock",
        "studio_credit" => "studio_credit",
        _ => "card",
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
        "createdAt": order.created_at,
        "approvedAt": order.approved_at,
        "paidAt": order.approved_at,
        "canceledAt": order.canceled_at,
    })
}

const FALLBACK_KRW_PER_CREDIT: u64 = 10;

pub(super) fn project_credit_orders(
    core: Option<&CoreState>,
    user_id: Option<&str>,
) -> Result<Vec<CommerceOrderRecord>, ApiError> {
    let Some(core) = core else { return Ok(Vec::new()) };
    let mut raw = Vec::new();
    let _ = super::domain_store::run_ledger(core, &core.membership_wallet, true, |d| {
        for r in &d.reservations {
            if r.status != "captured"
                || r.feature_key.as_deref() != Some("market.purchase")
                || user_id.is_some_and(|uid| r.user_id != uid)
                || r.metadata.get("purchaseKind").and_then(Value::as_str) == Some("studio-decoration")
            {
                continue;
            }
            let Some(rel_id) = r.metadata.get("releaseId").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let credits = if r.captured_amount > 0 { r.captured_amount } else { r.requested_amount };
            let krw = r
                .metadata
                .get("krwAmount")
                .and_then(Value::as_u64)
                .filter(|&v| v > 0)
                .unwrap_or_else(|| credits.saturating_mul(FALLBACK_KRW_PER_CREDIT));
            let fb = d.market_releases.get(rel_id).map(|m| (m.product_id.clone(), m.product_name.clone()));
            raw.push((r.id.clone(), r.user_id.clone(), rel_id.to_string(), krw, r.idempotency_key.clone(), r.created_at_ms, r.updated_at_ms, fb));
        }
        Ok(Value::Null)
    })?;
    if raw.is_empty() { return Ok(Vec::new()); }
    let rel_ids: Vec<String> = raw.iter().map(|e| e.2.clone()).collect();
    let meta = resolve_marketplace_order_metadata(core, &rel_ids)?;
    Ok(raw.into_iter().map(|(id, uid, rel_id, krw, idem, created_ms, updated_ms, fb)| {
        let (product_id, product_name) = meta.get(&rel_id).cloned().or(fb).unwrap_or_else(|| (rel_id.clone(), rel_id.clone()));
        let paid_at = format_iso8601_utc(updated_ms);
        CommerceOrderRecord {
            id, user_id: uid, title_id: rel_id.clone(), amount: krw, currency: "KRW".into(),
            provider: "studio_credit".into(), status: "DONE".into(), payment_key: None,
            idempotency_key: Some(idem), created_at: format_iso8601_utc(created_ms),
            updated_at: paid_at.clone(), product_id: Some(product_id), resource_id: Some(rel_id),
            product_name: Some(product_name), method: Some("studio_credit".into()),
            approved_at: Some(paid_at), canceled_at: None, provider_mode: Some("live".into()),
            balance_amount: Some(krw), provider_verified: false,
        }
    }).collect())
}

pub fn market_order_created_json(
    order: &CommerceOrderRecord,
    storage: &dyn CoreStorage,
    idempotent_replay: bool,
    config: &ServerConfig,
    overrides: Option<&CommerceSettingsOverrides>,
) -> Value {
    let pol = resolve_runtime_policy_with_overrides(storage, config, overrides);
    let mut entry = project_order_public_entry(order);
    let mock_key = (order.provider == "mock").then(|| format!("mock_pay_{}", order.id));
    if let Value::Object(ref mut map) = entry {
        map.insert("order".into(), json!(order));
        map.insert("clientKey".into(), json!(pol.client_key));
        map.insert("mockPaymentKey".into(), json!(mock_key));
        map.insert("paymentMethods".into(), json!(pol.payment_methods));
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

fn admin_settings_payload(
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    guard: &CommerceInner,
    include_ok: bool,
) -> Value {
    let pol = resolve_runtime_policy_with_overrides(storage, config, guard.settings.as_ref());
    let custom_prices: Vec<&MarketPriceRule> = guard.market_prices.values().collect();
    let mut payload = json!({
        "operationMode": pol.operation_mode,
        "provider": pol.provider,
        "defaultMarketPriceKrw": pol.default_market_price_krw,
        "paymentMethods": pol.payment_methods,
        "freePolicyNotice": pol.free_policy_notice,
        "paidPolicyNotice": pol.paid_policy_notice,
        "termsVersion": pol.terms_version,
        "providerMode": pol.provider_mode,
        "checkoutEnabled": pol.checkout_enabled,
        "disabledReason": pol.disabled_reason,
        "monetizationEnabled": pol.monetization_enabled,
        "billingMode": pol.billing_mode,
        "customPrices": custom_prices,
    });
    if include_ok {
        if let Value::Object(ref mut map) = payload {
            map.insert("ok".into(), json!(true));
        }
    }
    payload
}

pub(super) fn admin_get_settings(
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    Ok(no_store_json(
        200,
        &admin_settings_payload(config, storage, &guard, false),
    ))
}

pub(super) fn admin_patch_settings(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let body = parse_json_body(req)?;
    let mut cfg = storage.get_app_config();
    if let Some(op_mode) = body.get("operationMode").and_then(Value::as_str) {
        match op_mode.trim() {
            "paid" => {
                cfg.monetization_enabled = true;
                cfg.billing_mode = "paid".to_string();
            }
            "free" => {
                cfg.monetization_enabled = false;
                cfg.billing_mode = "free".to_string();
            }
            _ => return Err(ApiError::bad_request("지원하지 않는 operationMode 값이에요.")),
        }
    }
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
    let next_provider = match body.get("provider") {
        None | Some(Value::Null) => None,
        Some(Value::String(raw)) => {
            let trimmed = raw.trim();
            if !matches!(trimmed, "toss" | "mock") {
                return Err(ApiError::bad_request("지원하지 않는 결제 공급자예요."));
            }
            if trimmed == "mock" && config.is_production() {
                return Err(ApiError::bad_request(
                    "운영 환경에서는 mock 결제 공급자를 사용할 수 없어요.",
                ));
            }
            Some(trimmed.to_string())
        }
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 결제 공급자예요.")),
    };
    let next_default_price = match body.get("defaultMarketPriceKrw") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let price = v
                .as_u64()
                .ok_or_else(|| ApiError::bad_request("기본 가격은 0원 이상 정수여야 해요."))?;
            if price > 10_000_000 {
                return Err(ApiError::bad_request(
                    "가격은 1천만원 이하만 설정할 수 있어요.",
                ));
            }
            Some(price)
        }
    };
    let next_methods = match body.get("paymentMethods") {
        None | Some(Value::Null) => None,
        Some(Value::Array(arr)) => {
            if arr.is_empty() {
                return Err(ApiError::bad_request(
                    "결제 수단은 최소 1개 이상 선택해야 해요.",
                ));
            }
            let mut methods = Vec::with_capacity(arr.len());
            for entry in arr {
                let raw = entry
                    .as_str()
                    .map(str::trim)
                    .ok_or_else(|| ApiError::bad_request("지원하지 않는 결제 수단이에요."))?;
                if !COMMERCE_PAYMENT_METHODS.contains(&raw) {
                    return Err(ApiError::bad_request("지원하지 않는 결제 수단이에요."));
                }
                if !methods.iter().any(|m| m == raw) {
                    methods.push(raw.to_string());
                }
            }
            Some(methods)
        }
        Some(_) => return Err(ApiError::bad_request("결제 수단 형식이 올바르지 않아요.")),
    };
    let next_free_notice = body
        .get("freePolicyNotice")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(1_000).collect::<String>())
        .filter(|s| !s.is_empty());
    let next_paid_notice = body
        .get("paidPolicyNotice")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(1_000).collect::<String>())
        .filter(|s| !s.is_empty());
    let next_terms_version = body
        .get("termsVersion")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(100).collect::<String>())
        .filter(|s| !s.is_empty());

    storage
        .set_app_config(cfg)
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    let ov = guard
        .settings
        .get_or_insert_with(CommerceSettingsOverrides::default);
    if let Some(v) = next_provider {
        ov.provider = Some(v);
    }
    if let Some(v) = next_default_price {
        ov.default_market_price_krw = Some(v);
    }
    if let Some(v) = next_methods {
        ov.payment_methods = Some(v);
    }
    if let Some(v) = next_free_notice {
        ov.free_policy_notice = Some(v);
    }
    if let Some(v) = next_paid_notice {
        ov.paid_policy_notice = Some(v);
    }
    if let Some(v) = next_terms_version {
        ov.terms_version = Some(v);
    }

    Ok(no_store_json(
        200,
        &admin_settings_payload(config, storage, &guard, true),
    ))
}

pub(super) fn admin_list_orders(
    core: Option<&CoreState>,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let status_filter = req.query_first("status").map(str::trim);
    let mut raw: Vec<CommerceOrderRecord> = {
        let guard = state
            .inner
            .read()
            .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
        guard
            .orders
            .values()
            .filter(|o| status_filter.is_none_or(|s| s.is_empty() || o.status == s))
            .cloned()
            .collect()
    };
    if status_filter.is_none_or(|s| s.is_empty() || s == "DONE") {
        raw.extend(project_credit_orders(core, None)?);
    }
    raw.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.id.cmp(&a.id)));
    let items: Vec<Value> = raw.iter().map(project_order_public_entry).collect();
    Ok(no_store_json(
        200,
        &json!({ "items": items, "orders": raw }),
    ))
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
    core: Option<&CoreState>,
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
        .filter(|v| !v.is_null())
        .or_else(|| body.get("amount"))
        .and_then(Value::as_u64)
        .ok_or_else(|| ApiError::bad_request("priceKrw 또는 amount 금액이 필요해요."))?;
    if price_krw > 10_000_000 {
        return Err(ApiError::bad_request(
            "가격은 1천만원 이하만 설정할 수 있어요.",
        ));
    }
    let purchasable = body
        .get("purchasable")
        .and_then(Value::as_bool)
        .unwrap_or(price_krw > 0);
    let (resource_id, product_id) = match core
        .and_then(|c| resolve_marketplace_checkout_target(c, title_id, None).ok())
    {
        Some(MarketplaceCheckoutTarget::Available(info)) => (info.resource_id, info.product_id),
        _ => (title_id.to_string(), title_id.to_string()),
    };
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
    if product_id != title_id {
        guard.market_prices.insert(
            product_id.clone(),
            MarketPriceRule {
                title_id: product_id.clone(),
                price_krw,
                purchasable,
            },
        );
    }
    Ok(no_store_json(
        200,
        &json!({
            "ok": true,
            "resourceId": resource_id,
            "productId": product_id,
            "amount": price_krw,
            "currency": "KRW",
            "priceKrw": price_krw,
            "rule": rule,
        }),
    ))
}
