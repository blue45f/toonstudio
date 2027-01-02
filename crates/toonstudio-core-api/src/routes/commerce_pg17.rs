#![forbid(unsafe_code)]
//! `commerce` 13개 엔드포인트 PostgreSQL 17 직접 R/W 라우트 핸들러.
//! - 외부 Toss HTTP 호출 동안 DB 트랜잭션을 절대 유지하지 않는다.
//! - `provider: "mock"`은 운영 환경(`NODE_ENV=production`)에서 항상 차단한다.
//! - 모든 응답·오류에 `Cache-Control`을 부여하고 민감 키·DSN·SQLSTATE 노출을 차단한다.

use serde::Serialize;
use serde_json::{json, Value};
use url::Url;

use super::{paid_replay, parse_json_body, CoreState};
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{percent_decode_str, percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_rw::commerce::{
    self as pg_commerce, AdminOrderFilters, CancelPrep, CommerceConfig, CommerceOrderCreated,
    CommerceOrderPublicEntry, ConfirmPrep, CreateOrderInput, TossPaymentSnapshot,
};
use crate::pg_rw::membership_wallet::{require_admin_mutation_tx, require_staff_read_tx};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "commerce";
const PUBLIC_NO_STORE: &str = "no-store, max-age=0";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const VARY_AUTH: &str = "Authorization, Cookie, X-User-Id";
const DEFAULT_TOSS_API_BASE: &str = "https://api.tosspayments.com";
const DEFAULT_TOSS_TIMEOUT_MS: u64 = 15_000;
const MAX_TOSS_RESPONSE_BYTES: usize = 1_048_576;
const CONFIRM_INVALID_MSG: &str = "결제 승인 정보가 올바르지 않아요.";
const PRICE_RANGE_MSG: &str = "가격은 0원 이상 10,000,000원 이하 정수여야 해요.";
const MOCK_FORBIDDEN_MSG: &str = "운영 환경에서는 mock 결제 공급자를 사용할 수 없어요.";
const PROVIDER_UNAVAILABLE_MSG: &str =
    "결제 공급자 응답을 확인할 수 없어요. 결제 내역을 확인한 뒤 다시 시도해 주세요.";

#[derive(Debug, Clone, PartialEq, Eq)]
enum Route {
    GetConfig, GetMarketQuote(String), CreateMarketOrder(String), ListMyOrders,
    GetOrderReceipt(String), CancelMyOrder(String), ConfirmPayment, TossWebhook,
    AdminGetSettings, AdminUpdateSettings, AdminListOrders,
    AdminCancelOrder(String), AdminSetMarketPrice(String),
}

#[derive(Clone)]
struct TossRuntime {
    client: String,
    secret: String,
    mode: Option<&'static str>,
    requested: bool,
    server_ready: bool,
    disabled_reason: Option<&'static str>,
    api_base_url: String,
    timeout_ms: u64,
}

impl std::fmt::Debug for TossRuntime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TossRuntime")
            .field("mode", &self.mode)
            .field("requested", &self.requested)
            .field("server_ready", &self.server_ready)
            .field("disabled_reason", &self.disabled_reason)
            .finish_non_exhaustive()
    }
}

impl TossRuntime {
    fn from_process_env() -> Self { Self::from_env(|k| std::env::var(k).ok()) }
    fn from_env(get: impl Fn(&str) -> Option<String>) -> Self {
        let read = |k: &str| get(k).unwrap_or_default().trim().to_owned();
        let first = |a: &str, b: &str| { let v = read(a); if v.is_empty() { read(b) } else { v } };
        let client = first("TOSS_PAYMENTS_CLIENT_KEY", "TOSS_CLIENT_KEY");
        let secret = first("TOSS_PAYMENTS_SECRET_KEY", "TOSS_SECRET_KEY");
        let mode_of = |k: &str| {
            if k.starts_with("test_") { Some("test") } else if k.starts_with("live_") { Some("live") } else { None }
        };
        let mode = mode_of(&client).filter(|m| Some(*m) == mode_of(&secret));
        let live_ok = read("PRODUCTION_INTEGRATION_COST_POLICY") == "explicit-cost-enabled"
            && read("PRODUCTION_TOSS_ALLOW_LIVE") == "true";
        let server_ready = mode == Some("test") || (mode == Some("live") && live_ok);
        let requested = read("COMMERCE_PAYMENTS_ENABLED").eq_ignore_ascii_case("true");
        let disabled_reason = if !requested { Some("commerce-payments-disabled") }
            else if client.is_empty() || secret.is_empty() { Some("missing-keys") }
            else if mode_of(&client).is_none() || mode_of(&secret).is_none() { Some("invalid-keys") }
            else if mode.is_none() { Some("key-mode-mismatch") }
            else if !server_ready { Some("live-disabled") }
            else { None };
        let api_base_url = Url::parse(&read("TOSS_PAYMENTS_API_BASE_URL")).ok()
            .filter(|u| u.scheme() == "https" && u.host_str().is_some()
                && u.username().is_empty() && u.password().is_none() && u.query().is_none() && u.fragment().is_none())
            .map(|u| u.as_str().trim_end_matches('/').to_owned())
            .unwrap_or_else(|| DEFAULT_TOSS_API_BASE.to_owned());
        let timeout_ms = read("PRODUCTION_INTEGRATION_TIMEOUT_MS").parse::<f64>().ok()
            .filter(|n| n.is_finite()).map_or(DEFAULT_TOSS_TIMEOUT_MS, |n| n.clamp(1_000.0, 60_000.0) as u64);
        Self { client, secret, mode, requested, server_ready, disabled_reason, api_base_url, timeout_ms }
    }
    fn ready_for_order(&self, prod: bool, order_mode: &str, require_enabled: bool) -> bool {
        self.server_ready && (!require_enabled || self.requested)
            && (!prod || self.mode == Some("live")) && self.mode == Some(order_mode)
    }
    fn has_env_keys(&self) -> bool { !self.client.is_empty() || !self.secret.is_empty() }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ProviderRuntimeView {
    provider_mode: Option<&'static str>,
    checkout_enabled: bool,
    disabled_reason: Option<&'static str>,
    client_key: Option<String>,
}

fn resolve_provider_runtime(provider: &str, config: &ServerConfig) -> ProviderRuntimeView {
    let prod = config.is_production();
    if provider == "mock" {
        let ok = !prod && config.commerce_payment.provider() == "mock" && config.commerce_payment.checkout_enabled(false);
        return ProviderRuntimeView { provider_mode: ok.then_some("mock"), checkout_enabled: ok, disabled_reason: (!ok).then_some("mock-disabled"), client_key: None };
    }
    if provider != "toss" {
        return ProviderRuntimeView { provider_mode: None, checkout_enabled: false, disabled_reason: Some("provider-not-ready"), client_key: None };
    }
    let s = &config.commerce_payment;
    if s.provider() == "toss" && s.checkout_enabled(prod) {
        return ProviderRuntimeView { provider_mode: Some(s.mode()), checkout_enabled: true, disabled_reason: None, client_key: s.client_key(prod) };
    }
    let env_rt = TossRuntime::from_process_env();
    let provider_mode = env_rt.mode.or_else(|| (s.provider() == "toss" && !env_rt.has_env_keys()).then_some(s.mode()));
    let disabled_reason = if prod && provider_mode == Some("test") { Some("live-disabled") }
        else if s.provider() == "toss" && !env_rt.has_env_keys() { Some("commerce-payments-disabled") }
        else { env_rt.disabled_reason.or(Some("provider-not-ready")) };
    ProviderRuntimeView { provider_mode, checkout_enabled: false, disabled_reason, client_key: None }
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}
fn private_no_store_json(status: u16, value: &impl Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}
fn public_no_store_json(status: u16, value: &impl Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", PUBLIC_NO_STORE);
    res.set_header("Vary", VARY_AUTH);
    res
}
fn coded_error(status: u16, error: &str, code: &str, message: &str) -> ApiError {
    private_no_store_err(ApiError::new(status, json!({ "statusCode": status, "error": error, "code": code, "message": message })))
}
fn bad_request_code(code: &str, message: &str) -> ApiError { coded_error(400, "Bad Request", code, message) }
fn forbidden_code(code: &str, message: &str) -> ApiError { coded_error(403, "Forbidden", code, message) }
fn provider_unavailable() -> ApiError { coded_error(503, "Service Unavailable", "commerce_provider_unavailable", PROVIDER_UNAVAILABLE_MSG) }
pub(super) fn unavailable_503() -> ApiError { private_no_store_err(database_unavailable_503(DOMAIN)) }

fn log_pg_rw_error(kind: &str) {
    let category = if kind == "invalid_config" { "invalid_config" } else { "unavailable" };
    eprintln!("{}", json!({ "level": "error", "event": "pg17_commerce_error", "kind": category, "message": category }));
}
fn split_commerce_code(raw: &str) -> Option<(&str, &str)> {
    let (code, msg) = raw.split_once(": ")?;
    let valid = code.starts_with("commerce_") && code.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    (valid && !msg.trim().is_empty()).then_some((code, msg.trim()))
}
fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::BadRequest(m) => match split_commerce_code(&m) {
            Some((code, msg)) => return bad_request_code(code, msg),
            None => ApiError::bad_request(&m),
        },
        PgRwError::NotFound(m) => match split_commerce_code(&m) {
            Some((code, msg)) => return coded_error(404, "Not Found", code, msg),
            None => ApiError::not_found(&m),
        },
        PgRwError::Conflict { code, message, details } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({ "statusCode": 409, "error": "Conflict", "message": message });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) { map.extend(extra); }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::too_many_requests(m),
        PgRwError::Unavailable(_) => { log_pg_rw_error("unavailable"); database_unavailable_503(DOMAIN) }
        PgRwError::InvalidConfig(_) => { log_pg_rw_error("invalid_config"); database_unavailable_503(DOMAIN) }
    };
    private_no_store_err(mapped)
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|s| s.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(None, pg_commerce::LOGIN_REQUIRED_MSG)))
}
fn require_staff_read_pg17(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move { require_staff_read_tx(tx, &actor).await.map(|_| ()) })).map_err(map_pg_rw_error)
}
fn require_admin_pg17(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move { require_admin_mutation_tx(tx, &actor).await })).map_err(map_pg_rw_error)
}
fn check_is_staff_pg17(pool: &PgRwPool, actor_id: &str) -> Result<bool, ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        match require_staff_read_tx(tx, &actor).await { Ok(_) => Ok(true), Err(PgRwError::Forbidden(_)) => Ok(false), Err(e) => Err(e) }
    })).map_err(map_pg_rw_error)
}
fn decode_param(raw: &str) -> Result<String, ApiError> {
    let decoded = percent_decode_str(raw).ok_or_else(|| bad_request_code("commerce_invalid_input", pg_commerce::INVALID_INPUT_MSG))?;
    if decoded.is_empty() || decoded.contains('\0') {
        return Err(bad_request_code("commerce_invalid_input", pg_commerce::INVALID_INPUT_MSG));
    }
    Ok(decoded)
}

/// 연속 `/` 병합 및 고정 키워드 소문자 비교, `:id`·`:orderId` 대소문자와 `%2F` 경계 보존.
fn parse_commerce_route(req: &HttpRequest) -> Option<Result<Route, ApiError>> {
    let target = if req.raw_target.starts_with('/') { req.raw_target.as_str() } else { req.path.as_str() };
    let segs: Vec<&str> = target.split(['?', '#']).next().unwrap_or("").split('/').filter(|s| !s.is_empty()).collect();
    let kw = |s: &str, e: &str| s.eq_ignore_ascii_case(e);
    use HttpMethod::{Get, Head, Patch, Post};
    match (&req.method, segs.as_slice()) {
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "commerce") && kw(c, "config") => Some(Ok(Route::GetConfig)),
        (Get, [a, b, c]) if kw(a, "api") && kw(b, "commerce") && kw(c, "orders") => Some(Ok(Route::ListMyOrders)),
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "commerce") && kw(c, "confirm") => Some(Ok(Route::ConfirmPayment)),
        (Post, [a, b, c, d]) if kw(a, "api") && kw(b, "commerce") && kw(c, "webhooks") && kw(d, "toss") => Some(Ok(Route::TossWebhook)),
        (Get, [a, b, c, d]) if kw(a, "api") && kw(b, "admin") && kw(c, "commerce") && kw(d, "settings") => Some(Ok(Route::AdminGetSettings)),
        (Post | Patch, [a, b, c, d]) if kw(a, "api") && kw(b, "admin") && kw(c, "commerce") && kw(d, "settings") => Some(Ok(Route::AdminUpdateSettings)),
        (Get, [a, b, c, d]) if kw(a, "api") && kw(b, "admin") && kw(c, "commerce") && kw(d, "orders") => Some(Ok(Route::AdminListOrders)),
        (Get, [a, b, c, id, e]) if kw(a, "api") && kw(b, "commerce") && kw(c, "market") && kw(e, "quote") => Some(decode_param(id).map(Route::GetMarketQuote)),
        (Post, [a, b, c, id, e]) if kw(a, "api") && kw(b, "commerce") && kw(c, "market") && kw(e, "orders") => Some(decode_param(id).map(Route::CreateMarketOrder)),
        (Get | Head, [a, b, c, oid, e]) if kw(a, "api") && kw(b, "commerce") && kw(c, "orders") && kw(e, "receipt") => Some(decode_param(oid).map(Route::GetOrderReceipt)),
        (Post, [a, b, c, oid, e]) if kw(a, "api") && kw(b, "commerce") && kw(c, "orders") && kw(e, "cancel") => Some(decode_param(oid).map(Route::CancelMyOrder)),
        (Post, [a, b, c, d, oid, f]) if kw(a, "api") && kw(b, "admin") && kw(c, "commerce") && kw(d, "orders") && kw(f, "cancel") => Some(decode_param(oid).map(Route::AdminCancelOrder)),
        (Post | Patch, [a, b, c, d, id, f]) if kw(a, "api") && kw(b, "admin") && kw(c, "commerce") && kw(d, "market") && kw(f, "price") => Some(decode_param(id).map(Route::AdminSetMarketPrice)),
        _ => None,
    }
}

pub(super) fn handle_with_core(core: &CoreState, req: &HttpRequest, ctx: &RequestContext) -> Result<Option<HttpResponse>, ApiError> {
    let Some(parsed) = parse_commerce_route(req) else { return Ok(None); };
    let Some(pool) = core.pg_rw.as_deref() else { return Err(unavailable_503()); };
    let route = parsed.map_err(private_no_store_err)?;
    let write_status = if req.method == HttpMethod::Post { 201 } else { 200 };
    dispatch_route(core, pool, req, ctx, route, write_status).map(Some).map_err(private_no_store_err)
}

fn dispatch_route(core: &CoreState, pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, route: Route, admin_status: u16) -> Result<HttpResponse, ApiError> {
    match route {
        Route::GetConfig => {
            let cfg = pg_commerce::get_commerce_config_setting(pool).map_err(map_pg_rw_error)?;
            Ok(public_no_store_json(200, &public_config_json(&cfg, &core.config)))
        }
        Route::GetMarketQuote(id) => get_market_quote(core, pool, ctx, &id),
        Route::CreateMarketOrder(id) => create_market_order(core, pool, req, ctx, &id),
        Route::ListMyOrders => {
            let items = pg_commerce::list_my_orders(pool, require_uid(ctx)?).map_err(map_pg_rw_error)?;
            Ok(private_no_store_json(200, &json!({ "items": items })))
        }
        Route::GetOrderReceipt(oid) => get_order_receipt(pool, ctx, &oid),
        Route::CancelMyOrder(oid) => cancel_order(core, pool, req, ctx, &oid, false, 200),
        Route::ConfirmPayment => confirm_payment(core, pool, req, ctx),
        Route::TossWebhook => handle_toss_webhook(core, pool, req),
        Route::AdminGetSettings => {
            require_staff_read_pg17(pool, require_uid(ctx)?)?;
            let cfg = pg_commerce::get_commerce_config_setting(pool).map_err(map_pg_rw_error)?;
            Ok(private_no_store_json(200, &admin_settings_json(&cfg, &core.config)))
        }
        Route::AdminUpdateSettings => admin_update_settings(core, pool, req, ctx, admin_status),
        Route::AdminListOrders => admin_list_orders(pool, req, ctx),
        Route::AdminCancelOrder(oid) => cancel_order(core, pool, req, ctx, &oid, true, 201),
        Route::AdminSetMarketPrice(id) => admin_set_market_price(pool, req, ctx, &id, admin_status),
    }
}

fn public_config_json(cfg: &CommerceConfig, server_cfg: &ServerConfig) -> Value {
    let rt = resolve_provider_runtime(&cfg.provider, server_cfg);
    let free = cfg.operation_mode == "free";
    json!({
        "operationMode": cfg.operation_mode, "provider": cfg.provider, "providerMode": rt.provider_mode,
        "checkoutEnabled": !free && rt.checkout_enabled, "disabledReason": (!free).then_some(rt.disabled_reason).flatten(),
        "clientKey": rt.client_key, "currency": pg_commerce::COMMERCE_CURRENCY, "paymentMethods": cfg.payment_methods,
        "defaultMarketPriceKrw": cfg.default_market_price_krw, "termsVersion": cfg.terms_version,
        "policyNotice": if free { &cfg.free_policy_notice } else { &cfg.paid_policy_notice },
    })
}

fn admin_settings_json(cfg: &CommerceConfig, server_cfg: &ServerConfig) -> Value {
    let rt = resolve_provider_runtime(&cfg.provider, server_cfg);
    json!({
        "operationMode": cfg.operation_mode, "provider": cfg.provider,
        "defaultMarketPriceKrw": cfg.default_market_price_krw, "paymentMethods": cfg.payment_methods,
        "freePolicyNotice": cfg.free_policy_notice, "paidPolicyNotice": cfg.paid_policy_notice,
        "termsVersion": cfg.terms_version, "providerMode": rt.provider_mode,
        "checkoutEnabled": rt.checkout_enabled, "disabledReason": rt.disabled_reason,
    })
}

fn get_market_quote(core: &CoreState, pool: &PgRwPool, ctx: &RequestContext, resource_id: &str) -> Result<HttpResponse, ApiError> {
    let viewer = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let q = pg_commerce::resolve_market_product_for_quote(pool, resource_id, viewer).map_err(map_pg_rw_error)?;
    let cfg = pg_commerce::get_commerce_config_setting(pool).map_err(map_pg_rw_error)?;
    let rt = resolve_provider_runtime(&cfg.provider, &core.config);
    Ok(private_no_store_json(200, &json!({
        "resourceId": q.product.resource_id, "productId": q.product.product_id,
        "productType": pg_commerce::MARKET_PRODUCT_TYPE, "productName": q.product.product_name,
        "operationMode": q.operation_mode, "checkoutRequired": q.checkout_required,
        "alreadyEntitled": q.already_entitled, "amount": q.amount, "currency": pg_commerce::COMMERCE_CURRENCY,
        "provider": cfg.provider, "providerMode": rt.provider_mode,
        "checkoutEnabled": !q.checkout_required || rt.checkout_enabled,
        "disabledReason": q.checkout_required.then_some(rt.disabled_reason).flatten(),
        "paymentMethods": cfg.payment_methods, "policyNotice": q.policy_notice,
    })))
}

fn create_market_order(core: &CoreState, pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, resource_id: &str) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = if req.body.is_empty() { crate::http_types::json_empty_object() } else { parse_json_body(req)? };
    let request_id = body.get("requestId").and_then(Value::as_str)
        .or_else(|| req.single_header("idempotency-key"))
        .or_else(|| body.get("idempotencyKey").and_then(Value::as_str))
        .unwrap_or("").trim().to_string();
    let accepted_terms = body.get("acceptedTerms") == Some(&json!(true));
    let terms_version = body.get("termsVersion").and_then(Value::as_str).map(str::to_string);
    let cfg = pg_commerce::get_commerce_config_setting(pool).map_err(map_pg_rw_error)?;
    if cfg.provider == "mock" && core.config.is_production() {
        return Err(forbidden_code("commerce_mock_payment_forbidden", MOCK_FORBIDDEN_MSG));
    }
    let rt = resolve_provider_runtime(&cfg.provider, &core.config);
    let Some(provider_mode) = rt.provider_mode.filter(|_| rt.checkout_enabled) else {
        if request_id.is_empty() { return Err(bad_request_code("commerce_request_id_invalid", "결제 요청 식별자가 올바르지 않아요.")); }
        if !accepted_terms { return Err(bad_request_code("commerce_terms_required", "결제 및 이용 정책 동의가 필요해요.")); }
        let q = pg_commerce::resolve_market_product_for_quote(pool, resource_id, Some(uid)).map_err(map_pg_rw_error)?;
        if !q.checkout_required { return Err(ApiError::conflict("commerce_checkout_not_required", "현재 이 리소스는 결제 없이 이용할 수 있어요.", None)); }
        if q.amount < pg_commerce::MIN_ORDER_AMOUNT_KRW { return Err(ApiError::conflict("commerce_invalid_price", "유료 상품 가격이 올바르지 않아요.", None)); }
        return Err(ApiError::new(503, json!({
            "statusCode": 503, "error": "Service Unavailable", "code": "commerce_checkout_unavailable",
            "message": "결제 설정이 아직 준비되지 않았어요.", "reason": rt.disabled_reason,
        })));
    };
    let created = pg_commerce::create_order(pool, uid, CreateOrderInput {
        resource_id: resource_id.to_string(), request_id, accepted_terms,
        provider: cfg.provider.clone(), provider_mode: provider_mode.to_string(), terms_version,
    }).map_err(map_pg_rw_error)?;
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CreatedOrderResponse<'a> {
        #[serde(flatten)]
        created: &'a CommerceOrderCreated,
        client_key: Option<&'a str>,
        payment_methods: &'a [String],
        policy_notice: &'a str,
    }
    let client_key = (created.order.provider == "toss").then_some(rt.client_key.as_deref()).flatten();
    Ok(private_no_store_json(200, &CreatedOrderResponse {
        created: &created, client_key, payment_methods: &cfg.payment_methods, policy_notice: &cfg.paid_policy_notice,
    }))
}

fn get_order_receipt(pool: &PgRwPool, ctx: &RequestContext, order_id: &str) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let receipt = match pg_commerce::get_order_receipt(pool, uid, false, order_id) {
        Ok(r) => r,
        Err(PgRwError::Forbidden(_)) if check_is_staff_pg17(pool, uid)? => {
            pg_commerce::get_order_receipt(pool, uid, true, order_id).map_err(map_pg_rw_error)?
        }
        Err(err) => return Err(map_pg_rw_error(err)),
    };
    Ok(private_no_store_json(200, &receipt))
}

fn is_valid_toss_key(key: &str) -> bool { !key.is_empty() && key.len() <= 200 && !key.contains('\0') && !matches!(key, "." | "..") }

enum TossHttpError { Rejected4xx, RetryableOrUnavailable }

fn toss_request_json_raw(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, path: &str, post: Option<(&str, Value)>) -> Result<Value, TossHttpError> {
    let auth = base64_encode(format!("{}:", toss.secret).as_bytes());
    let mut headers = vec![("Authorization".into(), format!("Basic {auth}"))];
    let body = post.map(|(idem, data)| {
        headers.push(("Idempotency-Key".into(), idem.into()));
        headers.push(("Content-Type".into(), "application/json".into()));
        data.to_string().into()
    });
    let res = outbound.execute(&OutboundRequest {
        method: if body.is_some() { "POST" } else { "GET" }.into(),
        url: format!("{}/v1/payments/{path}", toss.api_base_url),
        headers, body, timeout_ms: toss.timeout_ms, max_response_bytes: MAX_TOSS_RESPONSE_BYTES,
    }).map_err(|_| TossHttpError::RetryableOrUnavailable)?;
    if (400..500).contains(&res.status) && res.status != 429 { return Err(TossHttpError::Rejected4xx); }
    if !(200..300).contains(&res.status) { return Err(TossHttpError::RetryableOrUnavailable); }
    serde_json::from_slice(&res.body).map_err(|_| TossHttpError::RetryableOrUnavailable)
}

fn toss_request_json(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, path: &str, post: Option<(&str, Value)>) -> Result<Value, ApiError> {
    toss_request_json_raw(toss, outbound, path, post).map_err(|_| provider_unavailable())
}

fn parse_toss_snapshot(val: &Value, order_id: &str, payment_key: &str, amount: u64) -> Result<TossPaymentSnapshot, ApiError> {
    let ok = val.get("orderId").and_then(Value::as_str) == Some(order_id)
        && val.get("paymentKey").and_then(Value::as_str) == Some(payment_key)
        && val.get("totalAmount").and_then(Value::as_u64) == Some(amount)
        && val.get("currency").and_then(Value::as_str) == Some(pg_commerce::COMMERCE_CURRENCY);
    if !ok {
        return Err(coded_error(502, "Bad Gateway", "commerce_provider_payload_mismatch", "결제 공급자 응답과 서버 주문이 일치하지 않아요."));
    }
    let status = val.get("status").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(provider_unavailable)?;
    Ok(TossPaymentSnapshot {
        payment_key: payment_key.to_string(), order_id: order_id.to_string(), status: status.to_string(),
        currency: pg_commerce::COMMERCE_CURRENCY.to_string(), total_amount: amount,
        balance_amount: val.get("balanceAmount").and_then(Value::as_u64),
        method: val.get("method").and_then(Value::as_str).map(str::to_string),
        receipt_url: val.get("receipt").and_then(|r| r.get("url")).and_then(Value::as_str).map(str::to_string),
        approved_at: val.get("approvedAt").and_then(Value::as_str).map(str::to_string),
        canceled_at: val.get("cancels").and_then(Value::as_array).and_then(|a| a.last())
            .and_then(|c| c.get("canceledAt")).and_then(Value::as_str).map(str::to_string),
    })
}

fn confirm_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, prep: &ConfirmPrep, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(bad_request_code("commerce_confirm_invalid", CONFIRM_INVALID_MSG)); }
    let encoded = percent_encode_component(key);
    let payload = json!({ "paymentKey": key, "orderId": prep.order_id, "amount": prep.amount });
    let val = toss_request_json(toss, outbound, "confirm", Some((&prep.confirm_idempotency_key, payload)))
        .or_else(|_| toss_request_json(toss, outbound, &encoded, None))?;
    parse_toss_snapshot(&val, &prep.order_id, key, prep.amount as u64)
}
fn query_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, order_id: &str, amount: u64, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(provider_unavailable()); }
    let val = toss_request_json(toss, outbound, &percent_encode_component(key), None)?;
    parse_toss_snapshot(&val, order_id, key, amount)
}
fn cancel_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, prep: &CancelPrep, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(provider_unavailable()); }
    let encoded = percent_encode_component(key);
    let val = match toss_request_json_raw(toss, outbound, &format!("{encoded}/cancel"), Some((&prep.cancel_idempotency_key, json!({ "cancelReason": prep.cancel_reason })))) {
        Ok(v) => v,
        Err(TossHttpError::Rejected4xx) => return Err(bad_request_code("commerce_cancel_rejected", "결제 공급자에서 취소 요청이 거부됐어요.")),
        Err(TossHttpError::RetryableOrUnavailable) => toss_request_json(toss, outbound, &encoded, None)?,
    };
    let snap = parse_toss_snapshot(&val, &prep.order_id, key, prep.amount as u64)?;
    if snap.status != "CANCELED" { return Err(provider_unavailable()); }
    Ok(snap)
}
fn mock_snapshot(order_id: &str, payment_key: &str, amount: u64, status: &str, balance: u64) -> TossPaymentSnapshot {
    let now = format_iso8601_utc(unix_timestamp_ms());
    TossPaymentSnapshot {
        payment_key: payment_key.into(), order_id: order_id.into(), status: status.into(),
        currency: pg_commerce::COMMERCE_CURRENCY.into(), total_amount: amount, balance_amount: Some(balance),
        method: Some("mock".into()), receipt_url: None,
        approved_at: (status == "DONE").then(|| now.clone()), canceled_at: (status == "CANCELED").then_some(now),
    }
}
fn check_mock_access(core: &CoreState, stored: Option<&str>, supplied: &str) -> Result<(), ApiError> {
    core.config.commerce_payment.require_mock(core.config.is_production())?;
    if stored != Some(supplied) { return Err(forbidden_code("commerce_mock_payment_forbidden", "개발용 모의 결제를 사용할 수 없어요.")); }
    Ok(())
}

fn confirm_payment(core: &CoreState, pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = parse_json_body(req)?;
    let order_id = body.get("orderId").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
        .ok_or_else(|| bad_request_code("commerce_confirm_invalid", CONFIRM_INVALID_MSG))?;
    let key = body.get("paymentKey").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
        .ok_or_else(|| bad_request_code("commerce_confirm_invalid", CONFIRM_INVALID_MSG))?;
    let amount = body.get("amount").and_then(Value::as_u64)
        .filter(|&n| n >= pg_commerce::MIN_ORDER_AMOUNT_KRW as u64 && n <= pg_commerce::MAX_MARKET_PRICE_KRW as u64)
        .ok_or_else(|| bad_request_code("commerce_confirm_invalid", CONFIRM_INVALID_MSG))?;
    let prep = pg_commerce::prepare_confirm(pool, uid, order_id, key, amount).map_err(map_pg_rw_error)?;
    if prep.provider == "mock" && core.config.is_production() {
        return Err(forbidden_code("commerce_mock_payment_forbidden", MOCK_FORBIDDEN_MSG));
    }
    let replay = paid_replay::classify(&prep.status, &prep.provider, prep.payment_key.as_deref(), key, true);
    if replay == paid_replay::PaidReplay::RejectUnboundMock { return Err(forbidden_code("commerce_mock_payment_forbidden", MOCK_FORBIDDEN_MSG)); }
    if replay == paid_replay::PaidReplay::Cached {
        if prep.provider == "mock" { check_mock_access(core, prep.payment_key.as_deref(), key)?; }
        if let Some(found) = pg_commerce::list_my_orders(pool, uid).map_err(map_pg_rw_error)?.into_iter().find(|o| o.order_id == prep.order_id) {
            return Ok(private_no_store_json(200, &found));
        }
    }
    if prep.provider == "mock" && replay != paid_replay::PaidReplay::NotPaid { return Err(provider_unavailable()); }
    let snap = match prep.provider.as_str() {
        "mock" => { check_mock_access(core, prep.payment_key.as_deref(), key)?; mock_snapshot(&prep.order_id, key, prep.amount as u64, "DONE", prep.amount as u64) }
        "toss" => {
            let toss = TossRuntime::from_process_env();
            if !toss.ready_for_order(core.config.is_production(), &prep.provider_mode, replay == paid_replay::PaidReplay::NotPaid) { return Err(provider_unavailable()); }
            if replay != paid_replay::PaidReplay::NotPaid { query_toss_payment(&toss, core.outbound.as_ref(), &prep.order_id, prep.amount as u64, key)? }
            else { confirm_toss_payment(&toss, core.outbound.as_ref(), &prep, key)? }
        }
        _ => return Err(provider_unavailable()),
    };
    let outcome = pg_commerce::apply_verified_payment(pool, &prep.order_id, &snap, None, "payment-confirm", None, false).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(200, &outcome.order))
}

#[derive(Serialize)]
#[serde(untagged)]
enum CanceledOrderResponse { Order(Box<CommerceOrderPublicEntry>), Fallback(Value) }

fn fetch_canceled_entry(pool: &PgRwPool, uid: &str, is_admin: bool, prep: &CancelPrep) -> Result<CanceledOrderResponse, ApiError> {
    let items = if is_admin {
        let filters = AdminOrderFilters { status: Some("CANCELED".into()), provider: Some(prep.provider.clone()), user_id: None, product_id: Some(prep.product_id.clone()), limit: Some(200) };
        pg_commerce::list_admin_orders(pool, uid, &filters).map_err(map_pg_rw_error)?
    } else {
        pg_commerce::list_my_orders(pool, uid).map_err(map_pg_rw_error)?
    };
    if let Some(mut entry) = items.into_iter().find(|o| o.order_id == prep.order_id) {
        if !is_admin { entry.cancelable = Some(false); }
        return Ok(CanceledOrderResponse::Order(Box::new(entry)));
    }
    let r = pg_commerce::get_order_receipt(pool, uid, is_admin, &prep.order_id).map_err(map_pg_rw_error)?;
    let mut fallback = json!({
        "orderId": r.order_id, "productType": r.product_type, "productId": r.product_id,
        "resourceId": r.resource_id.unwrap_or_default(), "productName": r.resource_title,
        "amount": r.total_amount, "balanceAmount": 0, "currency": r.currency,
        "provider": r.provider, "providerMode": r.provider_mode, "status": r.status,
        "method": r.method.unwrap_or_default(), "receiptUrl": r.provider_receipt_url.unwrap_or_default(),
        "createdAt": r.canceled_at.clone().unwrap_or(r.issued_at), "approvedAt": r.approved_at, "canceledAt": r.canceled_at,
    });
    if let (false, Value::Object(m)) = (is_admin, &mut fallback) { m.insert("cancelable".into(), json!(false)); }
    Ok(CanceledOrderResponse::Fallback(fallback))
}

fn cancel_order(core: &CoreState, pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, order_id: &str, is_admin: bool, status: u16) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    if is_admin { require_admin_pg17(pool, uid)?; }
    let default_reason = if is_admin { "관리자 요청 환불" } else { "구매자 요청 취소" };
    let reason = if req.body.is_empty() { default_reason.to_string() } else {
        parse_json_body(req)?.get("reason").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
            .map(|s| s.chars().take(200).collect::<String>()).unwrap_or_else(|| default_reason.to_string())
    };
    // `prepare_cancel`은 외부 Toss HTTP 호출 전에 `cancelIdempotencyKey`를 DB에 커밋한다.
    let prep = pg_commerce::prepare_cancel(pool, uid, is_admin, order_id, &reason).map_err(map_pg_rw_error)?;
    if prep.provider == "mock" && core.config.is_production() {
        return Err(forbidden_code("commerce_mock_payment_forbidden", MOCK_FORBIDDEN_MSG));
    }
    if prep.already_canceled { return Ok(private_no_store_json(status, &fetch_canceled_entry(pool, uid, is_admin, &prep)?)); }
    let snap = match prep.provider.as_str() {
        "mock" => {
            core.config.commerce_payment.require_mock(core.config.is_production())?;
            let pkey = prep.payment_key.as_deref().filter(|k| !k.trim().is_empty()).ok_or_else(provider_unavailable)?;
            mock_snapshot(&prep.order_id, pkey, prep.amount as u64, "CANCELED", 0)
        }
        "toss" => {
            let pkey = prep.payment_key.as_deref().filter(|k| !k.trim().is_empty())
                .ok_or_else(|| ApiError::conflict("commerce_payment_key_missing", "결제 공급자 키가 없어요.", None))?;
            let toss = TossRuntime::from_process_env();
            if !toss.ready_for_order(core.config.is_production(), &prep.provider_mode, false) { return Err(provider_unavailable()); }
            cancel_toss_payment(&toss, core.outbound.as_ref(), &prep, pkey)?
        }
        _ => return Err(provider_unavailable()),
    };
    let mut outcome = pg_commerce::orders::apply_verified_cancel(pool, &prep.order_id, &snap, &prep.cancel_reason, is_admin.then_some(uid)).map_err(map_pg_rw_error)?;
    if !is_admin { outcome.order.cancelable = Some(false); }
    Ok(private_no_store_json(status, &outcome.order))
}

fn parse_webhook_identity(body: &Value) -> (Option<&str>, Option<&str>) {
    let payload = body.get("data").filter(|v| v.is_object()).unwrap_or(body);
    (payload.get("orderId").and_then(Value::as_str), payload.get("paymentKey").and_then(Value::as_str))
}
fn parse_event_type(body: &Value) -> String {
    let raw = body.get("eventType").and_then(Value::as_str).filter(|s| !s.trim().is_empty())
        .or_else(|| body.get("type").and_then(Value::as_str));
    let bounded: String = raw.unwrap_or("").trim().chars().take(80).collect();
    if bounded.is_empty() { "payment-sync".into() } else { bounded }
}
fn handle_toss_webhook(core: &CoreState, pool: &PgRwPool, req: &HttpRequest) -> Result<HttpResponse, ApiError> {
    core.config.commerce_payment.verify_webhook_signature(req.single_header("x-toss-signature").unwrap_or("").trim())?;
    let body = parse_json_body(req)?;
    let (order_id, payment_key) = parse_webhook_identity(&body);
    let lookup = pg_commerce::find_webhook_order(pool, order_id, payment_key).map_err(map_pg_rw_error)?;
    let query_key = lookup.payment_key.as_deref().map(str::trim).filter(|k| !k.is_empty())
        .or_else(|| payment_key.map(str::trim).filter(|k| !k.is_empty())).ok_or_else(provider_unavailable)?;
    let toss = TossRuntime::from_process_env();
    if !toss.ready_for_order(core.config.is_production(), &lookup.provider_mode, false) { return Err(provider_unavailable()); }
    let snap = query_toss_payment(&toss, core.outbound.as_ref(), &lookup.order_id, lookup.amount as u64, query_key)?;
    let hash = sha256_hex(&serde_json::to_vec(&body).unwrap_or_default());
    pg_commerce::apply_verified_payment(pool, &lookup.order_id, &snap, Some(&hash), &parse_event_type(&body), Some(&hash), true).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(200, &crate::http_types::json_ok()))
}

fn admin_update_settings(core: &CoreState, pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, status: u16) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    require_admin_pg17(pool, uid)?;
    let body = parse_json_body(req)?;
    if core.config.is_production() && body.get("provider").and_then(Value::as_str).is_some_and(|p| p.trim().eq_ignore_ascii_case("mock")) {
        return Err(bad_request_code("commerce_mock_payment_forbidden", MOCK_FORBIDDEN_MSG));
    }
    let next = pg_commerce::set_commerce_config_setting(pool, uid, &body).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(status, &admin_settings_json(&next, &core.config)))
}

fn parse_admin_order_filters(req: &HttpRequest) -> Result<AdminOrderFilters, ApiError> {
    let limit = match req.query_first("limit").map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(raw.parse::<u32>().map_err(|_| bad_request_code("commerce_filter_invalid", "주문 조회 건수 필터가 올바르지 않아요."))?),
        None => None,
    };
    Ok(AdminOrderFilters {
        status: req.query_first("status").map(str::to_string), provider: req.query_first("provider").map(str::to_string),
        user_id: req.query_first("userId").map(str::to_string), product_id: req.query_first("productId").map(str::to_string), limit,
    })
}
fn admin_list_orders(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    require_staff_read_pg17(pool, uid)?;
    let items = pg_commerce::list_admin_orders(pool, uid, &parse_admin_order_filters(req)?).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(200, &json!({ "items": items })))
}
fn parse_price_body(body: &Value) -> Result<(i32, bool), ApiError> {
    let amount = body.get("amount").filter(|v| !v.is_null()).or_else(|| body.get("priceKrw").filter(|v| !v.is_null()))
        .and_then(Value::as_u64).filter(|&n| n <= pg_commerce::MAX_MARKET_PRICE_KRW as u64)
        .ok_or_else(|| bad_request_code("commerce_price_invalid", PRICE_RANGE_MSG))?;
    let active = match body.get("active").filter(|v| !v.is_null()) {
        Some(v) => v.as_bool().ok_or_else(|| bad_request_code("commerce_price_invalid", "active 값은 불리언이어야 해요."))?,
        None => match body.get("purchasable").filter(|v| !v.is_null()) {
            Some(v) => v.as_bool().ok_or_else(|| bad_request_code("commerce_price_invalid", "purchasable 값은 불리언이어야 해요."))?,
            None => true,
        },
    };
    Ok((amount as i32, active))
}
fn admin_set_market_price(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_id: &str, status: u16) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    require_admin_pg17(pool, uid)?;
    let (amount, active) = parse_price_body(&parse_json_body(req)?)?;
    let product_id = if raw_id.contains('/') { raw_id.to_string() }
        else { pg_commerce::resolve_market_product_for_quote(pool, raw_id, None).map_err(map_pg_rw_error)?.product.product_id };
    let u = pg_commerce::set_marketplace_price(pool, uid, &product_id, amount, active).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(status, &json!({
        "ok": u.ok, "resourceId": raw_id, "productId": u.product_id, "amount": u.amount, "active": u.active, "currency": u.currency,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::ResponseBody;
    use crate::outbound_http::{OutboundError, OutboundResponse};
    use crate::storage::InMemoryStorage;
    use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};

    fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
        let path_part = target.split(['?', '#']).next().unwrap_or(target);
        let raw_query = target.split_once('?').map_or("", |(_, q)| q);
        HttpRequest {
            method, raw_target: target.into(), path: path_part.into(), normalized_lower_path: path_part.to_ascii_lowercase(),
            raw_query: raw_query.into(), query: crate::http_types::parse_query_map(raw_query), headers: vec![], body: Default::default(),
        }
    }
    fn hdr<'a, K: AsRef<str>, V: AsRef<str>>(headers: &'a [(K, V)], name: &str) -> Option<&'a str> {
        headers.iter().find(|(k, _)| k.as_ref().eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }

    #[test]
    fn route_parser_collapses_slashes_lowercases_keywords_and_preserves_ids() {
        use HttpMethod::{Get, Head, Patch, Post};
        let cases = [
            (Get, "/API//Commerce///Config?v=1", Route::GetConfig),
            (Head, "/api/commerce/config", Route::GetConfig),
            (Get, "/api/commerce//market/RelCase_01/QUOTE", Route::GetMarketQuote("RelCase_01".into())),
            (Post, "/api/commerce/market/Rel%2FCase/orders", Route::CreateMarketOrder("Rel/Case".into())),
            (Get, "/api/commerce/orders", Route::ListMyOrders),
            (Get, "/api/commerce/orders/TSM_AbC_123/receipt", Route::GetOrderReceipt("TSM_AbC_123".into())),
            (Head, "/api/commerce/orders/TSM_AbC_123/receipt", Route::GetOrderReceipt("TSM_AbC_123".into())),
            (Post, "/api/commerce/orders/TSM_AbC_123/CANCEL", Route::CancelMyOrder("TSM_AbC_123".into())),
            (Post, "/api/commerce//confirm", Route::ConfirmPayment),
            (Post, "/api/commerce//webhooks//TOSS", Route::TossWebhook),
            (Get, "/api/admin/commerce/settings", Route::AdminGetSettings),
            (Post, "/API/Admin/Commerce/Settings", Route::AdminUpdateSettings),
            (Patch, "/api/admin/commerce/settings", Route::AdminUpdateSettings),
            (Get, "/api/admin/commerce/orders", Route::AdminListOrders),
            (Post, "/api/admin/commerce/orders/TSM_XyZ_999/cancel", Route::AdminCancelOrder("TSM_XyZ_999".into())),
            (Post, "/api/admin/commerce/market/PubA%2FPkgB/price", Route::AdminSetMarketPrice("PubA/PkgB".into())),
            (Patch, "/api/admin/commerce/market/PubA%2FPkgB/price", Route::AdminSetMarketPrice("PubA/PkgB".into())),
        ];
        for (m, t, expected) in cases { assert_eq!(parse_commerce_route(&make_req(m, t)).unwrap().unwrap(), expected, "{t}"); }
        assert!(parse_commerce_route(&make_req(Get, "/api/commerce/market//quote")).is_none());
        let bad = parse_commerce_route(&make_req(Get, "/api/commerce/orders/bad%ZZ/receipt")).unwrap().unwrap_err();
        assert_eq!((bad.status, hdr(&bad.headers, "cache-control")), (400, Some(PRIVATE_NO_STORE)));
    }

    #[test]
    fn missing_pg_rw_fails_closed_503_and_blocks_prod_mock() {
        let prod_cfg = ServerConfig::from_env_map(|k| match k {
            "NODE_ENV" => Some("production".into()),
            "AUTH_SESSION_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
            "COMMERCE_MOCK_PAYMENTS_ENABLED" => Some("true".into()), _ => None,
        }).unwrap();
        let dev_mock = ServerConfig::from_env_map(|k| (k == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())).unwrap();
        assert_eq!(resolve_provider_runtime("mock", &prod_cfg), ProviderRuntimeView {
            provider_mode: None, checkout_enabled: false, disabled_reason: Some("mock-disabled"), client_key: None,
        });
        assert!(resolve_provider_runtime("mock", &dev_mock).checkout_enabled);
        let core = CoreState::with_storage(prod_cfg, Arc::new(InMemoryStorage::new()), "test");
        let ctx = RequestContext { request_id: "r1".into(), auth_user: None, auth_source: None };
        for (m, t) in [(HttpMethod::Get, "/api/commerce/config"), (HttpMethod::Post, "/api/commerce/confirm"), (HttpMethod::Post, "/api/commerce/webhooks/toss"), (HttpMethod::Get, "/api/admin/commerce/settings")] {
            let Err(err) = handle_with_core(&core, &make_req(m, t), &ctx) else { panic!("expected 503 for {t}"); };
            assert_eq!((err.status, err.body["code"].as_str(), hdr(&err.headers, "cache-control")), (503, Some("DATABASE_UNAVAILABLE"), Some(PRIVATE_NO_STORE)));
        }
        let pub_res = public_no_store_json(200, &json!({ "ok": true }));
        assert_eq!((hdr(&pub_res.headers, "cache-control"), hdr(&pub_res.headers, "vary")), (Some(PUBLIC_NO_STORE), Some(VARY_AUTH)));
        let priv_res = private_no_store_json(200, &json!({ "ok": true }));
        assert_eq!(hdr(&priv_res.headers, "cache-control"), Some(PRIVATE_NO_STORE));
        assert!(matches!(priv_res.body, ResponseBody::Bytes(_)));
    }

    #[test]
    fn toss_confirm_cancel_query_back_redaction_and_parsers() {
        let toss = TossRuntime::from_env(|k| match k {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("test_ck_secret123".into()), "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_supersecret".into()),
            "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()), "TOSS_PAYMENTS_API_BASE_URL" => Some("http://insecure.local?x=1".into()), _ => None,
        });
        assert_eq!(toss.api_base_url, DEFAULT_TOSS_API_BASE);
        let dbg = format!("{toss:?}");
        assert!(!dbg.contains("supersecret") && !dbg.contains("secret123"));
        assert!(toss.ready_for_order(false, "test", true) && !toss.ready_for_order(true, "test", true));

        let calls = AtomicUsize::new(0);
        struct RetryClient<'a>(&'a AtomicUsize);
        impl OutboundHttpClient for RetryClient<'_> {
            fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
                let call = self.0.fetch_add(1, Ordering::SeqCst);
                if call == 0 {
                    assert_eq!((req.method.as_str(), hdr(&req.headers, "idempotency-key")), ("POST", Some("confirm-uuid-1")));
                    return Err(OutboundError::Timeout);
                }
                assert_eq!(req.method.as_str(), "GET");
                let (status, balance) = if call == 1 { ("DONE", 4900) } else { ("PARTIAL_CANCELED", 3000) };
                Ok(OutboundResponse { status: 200, headers: vec![], body: json!({
                    "orderId": "TSM_m5_abc123", "paymentKey": "pk_secret_val", "totalAmount": 4900, "balanceAmount": balance,
                    "currency": "KRW", "status": status, "method": "카드", "receipt": { "url": "https://dashboard.tosspayments.com/r/1" },
                }).to_string().into() })
            }
        }
        let prep = ConfirmPrep {
            row_id: "r1".into(), order_id: "TSM_m5_abc123".into(), product_id: "pub/pkg".into(), amount: 4_900,
            provider: "toss".into(), provider_mode: "test".into(), status: "READY".into(), payment_key: None,
            confirm_idempotency_key: "confirm-uuid-1".into(), already_done: false,
        };
        assert_eq!(confirm_toss_payment(&toss, &RetryClient(&calls), &prep, "pk_secret_val").unwrap().receipt_url.as_deref(), Some("https://dashboard.tosspayments.com/r/1"));
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        let partial = query_toss_payment(&toss, &RetryClient(&calls), &prep.order_id, 4900, "pk_secret_val").unwrap();
        assert_eq!((partial.status.as_str(), partial.balance_amount, calls.load(Ordering::SeqCst)), ("PARTIAL_CANCELED", Some(3000), 3));

        struct CancelClient;
        impl OutboundHttpClient for CancelClient {
            fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
                assert_eq!(hdr(&req.headers, "idempotency-key"), Some("cancel-uuid-9"));
                assert_eq!(serde_json::from_slice::<Value>(req.body.as_deref().unwrap()).unwrap()["cancelReason"], "환불 사유");
                Ok(OutboundResponse { status: 200, headers: vec![], body: json!({
                    "orderId": "TSM_m5_abc123", "paymentKey": "pk_secret_val", "totalAmount": 4900, "balanceAmount": 0,
                    "currency": "KRW", "status": "CANCELED", "cancels": [{ "canceledAt": "2026-12-27T10:05:00.000Z" }],
                }).to_string().into() })
            }
        }
        let cprep = CancelPrep {
            row_id: "r1".into(), order_id: "TSM_m5_abc123".into(), product_id: "pub/pkg".into(), amount: 4_900,
            provider: "toss".into(), provider_mode: "test".into(), status: "DONE".into(), payment_key: Some("pk_secret_val".into()),
            cancel_idempotency_key: "cancel-uuid-9".into(), cancel_reason: "환불 사유".into(), already_canceled: false,
        };
        assert_eq!(cancel_toss_payment(&toss, &CancelClient, &cprep, "pk_secret_val").unwrap().canceled_at.as_deref(), Some("2026-12-27T10:05:00.000Z"));
        struct StatusCancelClient<'a>(u16, &'a AtomicUsize);
        impl OutboundHttpClient for StatusCancelClient<'_> {
            fn execute(&self, _: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
                if self.1.fetch_add(1, Ordering::SeqCst) == 0 {
                    return Ok(OutboundResponse { status: self.0, headers: vec![], body: bytes::Bytes::from_static(br#"{"code":"REJECTED"}"#) });
                }
                Ok(OutboundResponse { status: 200, headers: vec![], body: json!({"orderId":"TSM_m5_abc123","paymentKey":"pk_secret_val","totalAmount":4900,"balanceAmount":0,"currency":"KRW","status":"CANCELED"}).to_string().into() })
            }
        }
        let c400 = AtomicUsize::new(0);
        let rej = cancel_toss_payment(&toss, &StatusCancelClient(400, &c400), &cprep, "pk_secret_val").unwrap_err();
        assert_eq!((rej.status, rej.body["code"].as_str(), c400.load(Ordering::SeqCst)), (400, Some("commerce_cancel_rejected"), 1));
        for st in [429, 500] {
            let cnt = AtomicUsize::new(0);
            assert_eq!(cancel_toss_payment(&toss, &StatusCancelClient(st, &cnt), &cprep, "pk_secret_val").unwrap().status, "CANCELED");
            assert_eq!(cnt.load(Ordering::SeqCst), 2);
        }
        let mismatch = parse_toss_snapshot(&json!({"orderId":"other","paymentKey":"pk_secret_val","totalAmount":4900,"currency":"KRW","status":"DONE"}), "TSM_m5_abc123", "pk_secret_val", 4900).unwrap_err();
        assert_eq!((mismatch.status, mismatch.body["code"].as_str()), (502, Some("commerce_provider_payload_mismatch")));
        assert!(!mismatch.body.to_string().contains("pk_secret_val"));
        let bad = map_pg_rw_error(PgRwError::BadRequest("commerce_terms_required: 동의 필요".into()));
        assert_eq!((bad.status, bad.body["code"].as_str(), hdr(&bad.headers, "cache-control")), (400, Some("commerce_terms_required"), Some(PRIVATE_NO_STORE)));
        let unavail = map_pg_rw_error(PgRwError::Unavailable("postgres://u:pw@db:5432/app SQLSTATE 42P01".into()));
        assert_eq!((unavail.status, hdr(&unavail.headers, "cache-control")), (503, Some(PRIVATE_NO_STORE)));
        assert!(!unavail.body.to_string().contains("pw") && !unavail.body.to_string().contains("42P01"));
        assert_eq!(parse_price_body(&json!({ "amount": 4900 })).unwrap(), (4_900, true));
        assert_eq!(parse_price_body(&json!({ "priceKrw": 0, "purchasable": false })).unwrap(), (0, false));
        assert!(parse_price_body(&json!({ "amount": 100.5 })).is_err());
        assert!(parse_admin_order_filters(&make_req(HttpMethod::Get, "/api/admin/commerce/orders?limit=bad")).is_err());
        assert_eq!(parse_event_type(&json!({ "eventType": "PAYMENT_STATUS_CHANGED" })), "PAYMENT_STATUS_CHANGED");
        assert_eq!(parse_webhook_identity(&json!({ "data": { "orderId": "TSM_123456" } })).0, Some("TSM_123456"));
    }
}
