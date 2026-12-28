#![forbid(unsafe_code)]
//! `supporter-payment`(13개 엔드포인트) PostgreSQL 17 직접 읽기/쓰기 라우트 디스패치.
//! - Toss 외부 HTTP 호출 전후로 DB 트랜잭션을 분리해 연결 점유를 막는다.
//! - `secretKey`·`confirmIdempotencyKey`·`cancelIdempotencyKey`·DSN·SQLSTATE를 절대 노출하지 않는다.

use std::net::IpAddr;

use serde::Serialize;
use serde_json::{json, Value};

use super::{
    provider::{Action, ReconcileParams, Settings, Toss},
    unavailable,
};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::membership_wallet::{
    require_admin_mutation_tx, require_staff_read_tx, ADMIN_REQUIRED_MSG,
};
use crate::pg_rw::supporter_payment::{
    self as pg_sp, AdminPaymentFilters, CreateOrderInput, CreateOrderOutcome,
    PrepareCancelOutcome, PrepareConfirmOutcome, SupporterPaymentPublicEntry,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::creator_studio_store::parse_json;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "supporter-payment";
const CACHE_CONTROL_PUBLIC: &str = "no-store, max-age=0";
const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";
const OPERATOR_REQUIRED_MSG: &str = "운영자 권한이 필요해요.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Route<'a> {
    PublicConfig,
    PublicFunding,
    PublicSupporters,
    PublicOrder(&'a str),
    PublicCreateOrder,
    PublicConfirm,
    PublicWebhookToss,
    AdminList,
    AdminGetSettings,
    AdminUpdateSettings,
    AdminVisibility(&'a str),
    AdminResync(&'a str),
    AdminCancel(&'a str),
    AdminNotFound,
    PublicNotFound { private: bool },
}

impl Route<'_> {
    fn is_admin(self) -> bool {
        matches!(
            self,
            Self::AdminList
                | Self::AdminGetSettings
                | Self::AdminUpdateSettings
                | Self::AdminVisibility(_)
                | Self::AdminResync(_)
                | Self::AdminCancel(_)
                | Self::AdminNotFound
        )
    }

    fn cache_control(self) -> &'static str {
        match self {
            Self::PublicConfig
            | Self::PublicFunding
            | Self::PublicSupporters
            | Self::PublicWebhookToss
            | Self::PublicNotFound { private: false } => CACHE_CONTROL_PUBLIC,
            _ => CACHE_CONTROL_PRIVATE,
        }
    }

    fn status_code(self) -> u16 {
        match self {
            Self::PublicCreateOrder
            | Self::PublicConfirm
            | Self::PublicWebhookToss
            | Self::AdminUpdateSettings
            | Self::AdminVisibility(_)
            | Self::AdminResync(_)
            | Self::AdminCancel(_) => 201,
            _ => 200,
        }
    }
}

fn with_cache_control_err(mut err: ApiError, header: &str) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), header.into()));
    err
}

fn private_no_store_err(err: ApiError) -> ApiError {
    with_cache_control_err(err, CACHE_CONTROL_PRIVATE)
}

fn json_with_cache(status: u16, value: &impl Serialize, header: &str) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", header);
    res
}

fn require_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503(DOMAIN)))
}

fn require_actor_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(OPERATOR_REQUIRED_MSG)))
}

fn log_pg_rw_unavailable(kind: &'static str) -> ApiError {
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_supporter_payment_unavailable",
            "domain": DOMAIN,
            "kind": kind,
        })
    );
    database_unavailable_503(DOMAIN)
}

fn map_pg_rw_error(err: PgRwError, cache_control: &str) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) if m == ADMIN_REQUIRED_MSG => {
            ApiError::new(403, json!({ "error": m }))
        }
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    map.extend(extra);
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) => log_pg_rw_unavailable("unavailable"),
        PgRwError::InvalidConfig(_) => log_pg_rw_unavailable("invalid_config"),
    };
    with_cache_control_err(mapped, cache_control)
}

fn parse_body(req: &HttpRequest, cache_control: &str) -> Result<Value, ApiError> {
    if req.body.is_empty() {
        Ok(Value::Null)
    } else {
        parse_json(req).map_err(|e| with_cache_control_err(e, cache_control))
    }
}

fn parse_i32_field(v: &Value) -> Option<i32> {
    if let Some(i) = v.as_i64() {
        return i32::try_from(i).ok();
    }
    if let Some(u) = v.as_u64() {
        return i32::try_from(u).ok();
    }
    let f = v
        .as_f64()
        .or_else(|| v.as_str()?.trim().parse::<f64>().ok())?;
    (f.is_finite() && f.fract() == 0.0 && f >= f64::from(i32::MIN) && f <= f64::from(i32::MAX))
        .then_some(f as i32)
}

fn parse_limit_i64(req: &HttpRequest) -> i64 {
    req.query_first("limit")
        .map(str::trim)
        .and_then(|s| if s.is_empty() { Some(1.0) } else { s.parse::<f64>().ok() })
        .filter(|x| x.is_finite())
        .map_or(100, |x| x.clamp(1.0, 500.0) as i64)
}

fn parse_route<'a>(method: &HttpMethod, path: &'a str, lower_buf: &mut Vec<String>) -> Route<'a> {
    use HttpMethod::{Get, Head, Post};
    let orig: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    lower_buf.clear();
    lower_buf.extend(orig.iter().map(|s| s.to_ascii_lowercase()));
    let lower: Vec<&str> = lower_buf.iter().map(String::as_str).collect();
    match (method, lower.as_slice()) {
        (Get | Head, ["api", "supporter-payments", "config"]) => Route::PublicConfig,
        (Get | Head, ["api", "supporter-payments", "funding"]) => Route::PublicFunding,
        (Get | Head, ["api", "supporter-payments", "supporters"]) => Route::PublicSupporters,
        (Get | Head, ["api", "supporter-payments", "orders", _]) => Route::PublicOrder(orig[3]),
        (Post, ["api", "supporter-payments", "orders"]) => Route::PublicCreateOrder,
        (Post, ["api", "supporter-payments", "confirm"]) => Route::PublicConfirm,
        (Post, ["api", "supporter-payments", "webhooks", "toss"]) => Route::PublicWebhookToss,
        (Get | Head, ["api", "admin", "supporter-payments"]) => Route::AdminList,
        (Get | Head, ["api", "admin", "supporter-payments", "settings"]) => Route::AdminGetSettings,
        (Post, ["api", "admin", "supporter-payments", "settings"]) => Route::AdminUpdateSettings,
        (Post, ["api", "admin", "supporter-payments", _, "public-visibility"]) => {
            Route::AdminVisibility(orig[3])
        }
        (Post, ["api", "admin", "supporter-payments", _, "resync"]) => Route::AdminResync(orig[3]),
        (Post, ["api", "admin", "supporter-payments", _, "cancel"]) => Route::AdminCancel(orig[3]),
        _ if lower.get(1) == Some(&"admin") => Route::AdminNotFound,
        _ => Route::PublicNotFound {
            private: matches!(lower.get(2), Some(&"orders" | &"confirm")),
        },
    }
}

fn preflight_staff(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _role = require_staff_read_tx(tx, &actor).await?;
            Ok(())
        })
    })
    .map_err(|e| map_pg_rw_error(e, CACHE_CONTROL_PRIVATE))
}

fn preflight_admin(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { require_admin_mutation_tx(tx, &actor).await })
    })
    .map_err(|e| map_pg_rw_error(e, CACHE_CONTROL_PRIVATE))
}

fn public_config_response(cfg: &Settings) -> HttpResponse {
    json_with_cache(200, &cfg.public(), CACHE_CONTROL_PUBLIC)
}

fn parse_create_order_input(body: &Value, mode: &str) -> Result<CreateOrderInput, ApiError> {
    if !body.is_object() {
        return Err(private_no_store_err(ApiError::bad_request(
            "후원 정보를 확인해 주세요.",
        )));
    }
    let str_f = |k: &str| body.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let bool_f = |k: &str| body.get(k).and_then(Value::as_bool).unwrap_or(false);
    // 허니팟(website) 검사가 금액 범위 검사보다 먼저 실행되도록 파싱 실패는 0으로 넘긴다.
    let amount = body.get("amount").and_then(parse_i32_field).unwrap_or(0);
    Ok(CreateOrderInput {
        amount,
        supporter_name: str_f("supporterName"),
        message: str_f("message"),
        visibility: str_f("visibility"),
        show_amount: bool_f("showAmount"),
        show_message: bool_f("showMessage"),
        accepted_terms: bool_f("acceptedTerms"),
        website: str_f("website"),
        mode: mode.to_string(),
    })
}

fn parse_confirm_fields(body: &Value) -> Result<(&str, &str, i32), ApiError> {
    if !body.is_object() {
        return Err(private_no_store_err(ApiError::bad_request(
            "결제 승인 정보를 확인해 주세요.",
        )));
    }
    let payment_key = body.get("paymentKey").and_then(Value::as_str).unwrap_or_default();
    let order_id = body.get("orderId").and_then(Value::as_str).unwrap_or_default();
    let amount = body
        .get("amount")
        .and_then(parse_i32_field)
        .filter(|&n| n > 0)
        .ok_or_else(|| private_no_store_err(ApiError::bad_request("결제 금액을 확인해 주세요.")))?;
    Ok((order_id, payment_key, amount))
}

fn parse_webhook_identity(body: &Value) -> (Option<&str>, Option<&str>) {
    let data = if body["data"].is_object() { &body["data"] } else { body };
    let clean_opt = |k: &str| data.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    (clean_opt("orderId"), clean_opt("paymentKey"))
}

fn lookup_admin_entry(
    status: u16,
    pool: &PgRwPool,
    actor_id: &str,
    id: &str,
    order_id: &str,
    mode: &str,
    fallback: &SupporterPaymentPublicEntry,
) -> Result<HttpResponse, ApiError> {
    let filters = AdminPaymentFilters {
        status: None,
        mode: Some(mode.to_string()),
        query: Some(order_id.to_string()),
        limit: Some(50),
    };
    let list = pg_sp::list_admin_payments(pool, actor_id, &filters)
        .map_err(|e| map_pg_rw_error(e, CACHE_CONTROL_PRIVATE))?;
    match list.items.into_iter().find(|item| item.id == id) {
        Some(entry) => Ok(json_with_cache(status, &entry, CACHE_CONTROL_PRIVATE)),
        None => Ok(json_with_cache(status, fallback, CACHE_CONTROL_PRIVATE)),
    }
}

fn dispatch_public(
    route: Route<'_>,
    req: &HttpRequest,
    state: &CoreState,
    pool: &PgRwPool,
    toss: &Toss<'_>,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let cfg = &state.config.supporter;
    let status = route.status_code();
    let cc = route.cache_control();
    let map_err = |e| map_pg_rw_error(e, cc);
    let wrap_err = |e| with_cache_control_err(e, cc);
    match route {
        Route::PublicFunding => Ok(json_with_cache(
            status,
            &pg_sp::get_funding_summary(pool, cfg.mode, unix_timestamp_ms()).map_err(map_err)?,
            cc,
        )),
        Route::PublicSupporters => Ok(json_with_cache(
            status,
            &pg_sp::list_public_supporters(pool, cfg.mode, Some(parse_limit_i64(req)))
                .map_err(map_err)?,
            cc,
        )),
        Route::PublicOrder(raw_id) => {
            let entry = pg_sp::get_order_by_order_id(pool, raw_id.trim())
                .map_err(map_err)?
                .ok_or_else(|| wrap_err(ApiError::not_found("후원 주문을 찾을 수 없어요.")))?;
            Ok(json_with_cache(status, &entry, cc))
        }
        Route::PublicCreateOrder => {
            state.order_limits.check(req, state, peer, 10, 600_000).map_err(wrap_err)?;
            let (mode, client_key) = cfg.checkout().ok_or_else(|| {
                wrap_err(unavailable("운영비 후원 결제가 현재 활성화되어 있지 않아요."))
            })?;
            let input = parse_create_order_input(&parse_body(req, cc)?, mode)?;
            match pg_sp::create_order(pool, &input).map_err(map_err)? {
                CreateOrderOutcome::SpamIgnored => Ok(json_with_cache(status, &json!({ "received": true }), cc)),
                CreateOrderOutcome::Created(created) => {
                    #[derive(Serialize)]
                    #[serde(rename_all = "camelCase")]
                    struct CreatedOrderWithKey<'a, T: Serialize> {
                        #[serde(flatten)]
                        created: &'a T,
                        client_key: &'a str,
                    }
                    Ok(json_with_cache(status, &CreatedOrderWithKey { created: &created, client_key }, cc))
                }
            }
        }
        Route::PublicConfirm => {
            let body = parse_body(req, cc)?;
            let (order_id, payment_key, amount) = parse_confirm_fields(&body)?;
            match pg_sp::prepare_confirm(pool, order_id, payment_key, amount).map_err(map_err)? {
                PrepareConfirmOutcome::AlreadySettled(entry) => Ok(json_with_cache(status, &entry, cc)),
                PrepareConfirmOutcome::Ready(target) => {
                    let snap = toss
                        .fetch_snapshot(ReconcileParams {
                            order_id: &target.order_id,
                            amount: i64::from(target.amount),
                            mode: &target.mode,
                            existing_key: Some(&target.payment_key),
                            confirm_id: &target.confirm_idempotency_key,
                            cancel_id: "",
                            key: &target.payment_key,
                            action: Action::Confirm,
                        })
                        .map_err(wrap_err)?;
                    let applied = pg_sp::apply_verified_payment(pool, &target.order_id, &target.payment_key, &snap, false)
                        .map_err(map_err)?;
                    Ok(json_with_cache(status, &applied, cc))
                }
            }
        }
        Route::PublicWebhookToss => {
            let body = parse_body(req, cc)?;
            let (raw_oid, raw_pkey) = parse_webhook_identity(&body);
            if let Some(found) = pg_sp::find_order_for_webhook(pool, raw_oid, raw_pkey).map_err(map_err)? {
                let key_opt = raw_pkey
                    .filter(|s| !s.contains('\0') && s.encode_utf16().count() <= 200)
                    .or(found.payment_key.as_deref())
                    .filter(|k| !k.is_empty());
                if let Some(key) = key_opt {
                    let snap = toss
                        .fetch_snapshot(ReconcileParams {
                            order_id: &found.order_id,
                            amount: i64::from(found.amount),
                            mode: &found.mode,
                            existing_key: found.payment_key.as_deref(),
                            confirm_id: "",
                            cancel_id: "",
                            key,
                            action: Action::Query,
                        })
                        .map_err(wrap_err)?;
                    let _updated = pg_sp::apply_verified_payment(pool, &found.order_id, key, &snap, true)
                        .map_err(map_err)?;
                }
            }
            Ok(json_with_cache(status, &json!({ "received": true }), cc))
        }
        _ => Err(wrap_err(ApiError::not_found("후원 경로를 찾을 수 없어요."))),
    }
}

fn dispatch_admin(
    route: Route<'_>,
    req: &HttpRequest,
    pool: &PgRwPool,
    toss: &Toss<'_>,
    actor_id: &str,
) -> Result<HttpResponse, ApiError> {
    let status = route.status_code();
    let cc = CACHE_CONTROL_PRIVATE;
    let map_err = |e| map_pg_rw_error(e, cc);
    let wrap_err = |e| with_cache_control_err(e, cc);
    match route {
        Route::AdminList => {
            let filters = AdminPaymentFilters {
                status: req.query_first("status").map(str::to_string),
                mode: req.query_first("mode").map(str::to_string),
                query: req.query_first("q").map(str::to_string),
                limit: Some(parse_limit_i64(req)),
            };
            let list = pg_sp::list_admin_payments(pool, actor_id, &filters).map_err(map_err)?;
            Ok(json_with_cache(status, &list, cc))
        }
        Route::AdminGetSettings => {
            let settings = pg_sp::get_admin_settings(pool, actor_id).map_err(map_err)?;
            Ok(json_with_cache(status, &settings, cc))
        }
        Route::AdminUpdateSettings => {
            preflight_admin(pool, actor_id)?;
            let body = parse_body(req, cc)?;
            if !body.is_object() {
                return Err(private_no_store_err(ApiError::bad_request("운영비 후원 설정을 확인해 주세요.")));
            }
            let invalid = || private_no_store_err(ApiError::bad_request("월 목표 금액 또는 공개 후원자 벽 설정을 확인해 주세요."));
            let goal = body.get("monthlyGoalAmount").and_then(parse_i32_field).ok_or_else(invalid)?;
            let wall = body.get("publicWallEnabled").and_then(Value::as_bool).ok_or_else(invalid)?;
            let updated = pg_sp::update_admin_settings(pool, actor_id, goal, wall).map_err(map_err)?;
            Ok(json_with_cache(status, &updated, cc))
        }
        Route::AdminVisibility(raw_id) => {
            preflight_staff(pool, actor_id)?;
            let hidden = parse_body(req, cc)?.get("hidden").and_then(Value::as_bool).ok_or_else(|| {
                private_no_store_err(ApiError::bad_request("공개 후원자 숨김 설정을 확인해 주세요."))
            })?;
            let updated = pg_sp::set_public_visibility(pool, actor_id, raw_id.trim(), hidden).map_err(map_err)?;
            Ok(json_with_cache(status, &updated, cc))
        }
        Route::AdminResync(raw_id) => {
            let target = pg_sp::get_admin_payment_for_resync(pool, actor_id, raw_id.trim()).map_err(map_err)?;
            let snap = toss
                .fetch_snapshot(ReconcileParams {
                    order_id: &target.order_id,
                    amount: i64::from(target.amount),
                    mode: &target.mode,
                    existing_key: Some(&target.payment_key),
                    confirm_id: "",
                    cancel_id: "",
                    key: &target.payment_key,
                    action: Action::Query,
                })
                .map_err(wrap_err)?;
            let public_entry = pg_sp::apply_verified_payment(pool, &target.order_id, &target.payment_key, &snap, true)
                .map_err(map_err)?;
            lookup_admin_entry(status, pool, actor_id, &target.id, &target.order_id, &target.mode, &public_entry)
        }
        Route::AdminCancel(raw_id) => {
            preflight_admin(pool, actor_id)?;
            let body = parse_body(req, cc)?;
            let reason = body.get("reason").and_then(Value::as_str).unwrap_or_default();
            match pg_sp::prepare_cancel(pool, raw_id.trim(), actor_id, reason).map_err(map_err)? {
                PrepareCancelOutcome::AlreadyCanceled(entry) => Ok(json_with_cache(status, &*entry, cc)),
                PrepareCancelOutcome::Ready(target) => {
                    let snap = toss
                        .fetch_snapshot(ReconcileParams {
                            order_id: &target.order_id,
                            amount: i64::from(target.amount),
                            mode: &target.mode,
                            existing_key: Some(&target.payment_key),
                            confirm_id: "",
                            cancel_id: &target.cancel_idempotency_key,
                            key: &target.payment_key,
                            action: Action::Cancel(&target.reason),
                        })
                        .map_err(wrap_err)?;
                    let public_entry = pg_sp::apply_verified_cancel(
                        pool,
                        &target.order_id,
                        &target.payment_key,
                        &snap,
                        &target.reason,
                    )
                    .map_err(map_err)?;
                    lookup_admin_entry(status, pool, actor_id, &target.id, &target.order_id, &target.mode, &public_entry)
                }
            }
        }
        _ => {
            preflight_staff(pool, actor_id)?;
            Err(wrap_err(ApiError::not_found("후원 경로를 찾을 수 없어요.")))
        }
    }
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let mut lower_buf = Vec::new();
    let route = parse_route(&req.method, &req.path, &mut lower_buf);
    let pool = require_pool(state)?;
    let cfg = &state.config.supporter;
    if matches!(route, Route::PublicConfig) {
        return Ok(public_config_response(cfg));
    }
    let toss = Toss {
        cfg,
        client: state.outbound.as_ref(),
    };
    if route.is_admin() {
        let actor_id = require_actor_id(ctx)?;
        dispatch_admin(route, req, pool, &toss, actor_id)
    } else {
        dispatch_public(route, req, state, pool, &toss, peer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::InMemoryStorage;
    use std::sync::Arc;

    fn cache_header<K: AsRef<str>, V: AsRef<str>>(headers: &[(K, V)]) -> Option<&str> {
        headers.iter().find(|(k, _)| k.as_ref().eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_ref())
    }

    fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: Vec::new(),
            body: bytes::Bytes::new(),
        }
    }

    fn anon_ctx() -> RequestContext {
        RequestContext {
            request_id: "req-sp-pg17-test".into(),
            auth_user: None,
            auth_source: None,
        }
    }

    #[test]
    fn route_matching_collapses_slashes_ignores_keyword_case_and_preserves_ids() {
        let mut buf = Vec::new();
        let pub_ord = parse_route(&HttpMethod::Get, "/API//Supporter-Payments//Orders//TS_SUPPORT_AbCd123", &mut buf);
        assert_eq!(pub_ord, Route::PublicOrder("TS_SUPPORT_AbCd123"));
        assert_eq!((pub_ord.cache_control(), pub_ord.status_code()), (CACHE_CONTROL_PRIVATE, 200));

        let adm_cancel = parse_route(&HttpMethod::Post, "/api//ADMIN//supporter-payments//PayId_XyZ//CANCEL", &mut buf);
        assert_eq!(adm_cancel, Route::AdminCancel("PayId_XyZ"));
        assert!(adm_cancel.is_admin());
        assert_eq!((adm_cancel.cache_control(), adm_cancel.status_code()), (CACHE_CONTROL_PRIVATE, 201));

        let webhook = parse_route(&HttpMethod::Post, "/api//supporter-payments//Webhooks//TOSS", &mut buf);
        assert_eq!((webhook, webhook.cache_control(), webhook.status_code()), (Route::PublicWebhookToss, CACHE_CONTROL_PUBLIC, 201));

        let cfg_route = parse_route(&HttpMethod::Get, "/api/SUPPORTER-PAYMENTS/CONFIG", &mut buf);
        assert_eq!((cfg_route, cfg_route.cache_control(), cfg_route.status_code()), (Route::PublicConfig, CACHE_CONTROL_PUBLIC, 200));
        assert_eq!(parse_route(&HttpMethod::Post, "/api/supporter-payments/orders", &mut buf).status_code(), 201);
        assert_eq!(parse_route(&HttpMethod::Post, "/api/supporter-payments/confirm", &mut buf).status_code(), 201);
    }

    #[test]
    fn maps_errors_with_no_store_and_redacts_internal_details() {
        let admin_err = map_pg_rw_error(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()), CACHE_CONTROL_PRIVATE);
        assert_eq!(admin_err.status, 403);
        assert_eq!(admin_err.body, json!({ "error": ADMIN_REQUIRED_MSG }));
        assert_eq!(cache_header(&admin_err.headers), Some(CACHE_CONTROL_PRIVATE));

        let unavail = map_pg_rw_error(
            PgRwError::Unavailable(concat!("postgres", "://", "user:secret_pw@db:5432/toon sqlstate=23505 confirmIdempotencyKey=k1").into()),
            CACHE_CONTROL_PUBLIC,
        );
        assert_eq!((unavail.status, unavail.body["code"].as_str(), unavail.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some(DOMAIN)));
        let rendered = unavail.body.to_string();
        assert!(!rendered.contains("secret_pw") && !rendered.contains("23505") && !rendered.contains("confirmIdempotencyKey"));
        assert_eq!(cache_header(&unavail.headers), Some(CACHE_CONTROL_PUBLIC));

        let rate = map_pg_rw_error(PgRwError::RateLimited("요청 초과".into()), CACHE_CONTROL_PRIVATE);
        assert_eq!(rate.status, 429);
        assert_eq!(cache_header(&rate.headers), Some(CACHE_CONTROL_PRIVATE));
    }

    #[test]
    fn fails_closed_with_503_when_pg_rw_pool_missing_and_config_reflects_disabled() {
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory-test");
        for (method, path) in [
            (HttpMethod::Get, "/api/supporter-payments/config"),
            (HttpMethod::Post, "/api/supporter-payments/orders"),
            (HttpMethod::Get, "/api/admin/supporter-payments"),
        ] {
            let err = handle(&make_req(method, path), &anon_ctx(), &state, None).err().expect("expected fail-closed 503");
            assert_eq!((err.status, err.body["capability"].as_str()), (503, Some(DOMAIN)));
            assert_eq!(cache_header(&err.headers), Some(CACHE_CONTROL_PRIVATE));
        }

        let disabled_cfg = Settings::from_env(|k| match k {
            "SUPPORTER_PAYMENTS_ENABLED" => Some("false".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_must_not_leak".into()),
            _ => None,
        });
        let res = public_config_response(&disabled_cfg);
        assert_eq!((res.status, cache_header(&res.headers)), (200, Some(CACHE_CONTROL_PUBLIC)));
        let ResponseBody::Bytes(bytes) = res.body else { panic!("expected bytes body") };
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!((body["enabled"].as_bool(), body["disabledReason"].as_str()), (Some(false), Some("disabled")));
        assert!(!body.to_string().contains("test_sk_must_not_leak"));
    }

    #[test]
    fn parses_integer_fields_limits_and_webhook_identity_safely() {
        assert_eq!((parse_i32_field(&json!(5000)), parse_i32_field(&json!("10000"))), (Some(5000), Some(10000)));
        assert_eq!((parse_i32_field(&json!(5000.5)), parse_i32_field(&json!(i64::MAX))), (None, None));
        assert_eq!(parse_limit_i64(&make_req(HttpMethod::Get, "/x?limit=999")), 500);
        assert_eq!((parse_limit_i64(&make_req(HttpMethod::Get, "/x?limit=")), parse_limit_i64(&make_req(HttpMethod::Get, "/x"))), (1, 100));
        assert_eq!(parse_webhook_identity(&json!({"data": {"orderId": " TS_1 ", "paymentKey": "pk_1"}})), (Some("TS_1"), Some("pk_1")));
        assert_eq!((parse_webhook_identity(&json!({"data": {}})), parse_webhook_identity(&json!({"orderId": "TS_2"}))), ((None, None), (Some("TS_2"), None)));
        let honeypot = parse_create_order_input(&json!({"website": "bot", "amount": "bad"}), "test").expect("honeypot input");
        assert_eq!((honeypot.amount, honeypot.website.as_str()), (0, "bot"));
    }
}
