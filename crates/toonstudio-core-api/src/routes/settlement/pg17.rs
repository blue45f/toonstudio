#![forbid(unsafe_code)]
//! `marketplace-settlement`(14개 엔드포인트) PostgreSQL 17 직접 읽기/쓰기 라우트 디스패치.
//! - 판매자 `POST /request`·`/cancel-request`는 HTTP `200`, 관리자 POST 6종은 HTTP `201`.
//! - 모든 응답과 오류에 `Cache-Control: private, no-store, max-age=0`을 강제한다.

use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::marketplace_settlement as pg_ms;
use crate::pg_rw::membership_wallet::{
    require_admin_mutation_tx, require_staff_read_tx, ADMIN_REQUIRED_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::creator_studio_store::parse_json;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "marketplace-settlement";
const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Route<'a> {
    MySummary,
    MyList,
    MySales,
    MyDetail(&'a str),
    Request(&'a str),
    CancelRequest(&'a str),
    AdminGenerate,
    AdminList,
    AdminDetail(&'a str),
    AdminApprove(&'a str),
    AdminReturn(&'a str),
    AdminPay(&'a str),
    AdminHold(&'a str),
    AdminRelease(&'a str),
    AdminNotFound,
    NotFound,
}

impl Route<'_> {
    fn status_code(self) -> u16 {
        match self {
            Self::AdminGenerate
            | Self::AdminApprove(_)
            | Self::AdminReturn(_)
            | Self::AdminPay(_)
            | Self::AdminHold(_)
            | Self::AdminRelease(_) => 201,
            _ => 200,
        }
    }
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE);
    res
}

fn missing() -> ApiError {
    private_no_store_err(ApiError::not_found(pg_ms::NOT_FOUND_MSG))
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
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(pg_ms::LOGIN_REQUIRED_MSG)))
}

fn log_pg_rw_error(kind: &str) {
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_marketplace_settlement_unavailable",
            "domain": DOMAIN,
            "kind": kind,
        })
    );
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) if m == ADMIN_REQUIRED_MSG => {
            ApiError::new(403, json!({ "error": m }))
        }
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => match pg_ms::bad_request_code(&m) {
            Some(code) => ApiError::new(400, json!({ "code": code, "message": m })),
            None => ApiError::bad_request(&m),
        },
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
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) => {
            log_pg_rw_error("unavailable");
            database_unavailable_503(DOMAIN)
        }
        PgRwError::InvalidConfig(_) => {
            log_pg_rw_error("invalid_config");
            database_unavailable_503(DOMAIN)
        }
    };
    private_no_store_err(mapped)
}

fn parse_body(req: &HttpRequest) -> Result<Value, ApiError> {
    if req.body.is_empty() {
        Ok(Value::Null)
    } else {
        parse_json(req).map_err(private_no_store_err)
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
    .map_err(map_pg_rw_error)
}

fn preflight_admin(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { require_admin_mutation_tx(tx, &actor).await })
    })
    .map_err(map_pg_rw_error)
}

fn parse_route<'a>(method: &HttpMethod, path: &'a str, lower_buf: &mut Vec<String>) -> Route<'a> {
    use HttpMethod::{Get, Head, Post};
    let orig: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    lower_buf.clear();
    lower_buf.extend(orig.iter().map(|s| s.to_ascii_lowercase()));
    let lower: Vec<&str> = lower_buf.iter().map(String::as_str).collect();
    match (method, lower.as_slice()) {
        (Get | Head, ["api", "marketplace", "settlements", "me", "summary"]) => Route::MySummary,
        (Get | Head, ["api", "marketplace", "settlements", "me", "sales"]) => Route::MySales,
        (Get | Head, ["api", "marketplace", "settlements", "me"]) => Route::MyList,
        (Get | Head, ["api", "marketplace", "settlements", "me", _]) => Route::MyDetail(orig[4]),
        (Post, ["api", "marketplace", "settlements", _, "request"]) => Route::Request(orig[3]),
        (Post, ["api", "marketplace", "settlements", _, "cancel-request"]) => {
            Route::CancelRequest(orig[3])
        }
        (Post, ["api", "admin", "marketplace", "settlements", "generate"]) => Route::AdminGenerate,
        (Get | Head, ["api", "admin", "marketplace", "settlements"]) => Route::AdminList,
        (Get | Head, ["api", "admin", "marketplace", "settlements", _]) => {
            Route::AdminDetail(orig[4])
        }
        (Post, ["api", "admin", "marketplace", "settlements", _, "approve"]) => {
            Route::AdminApprove(orig[4])
        }
        (Post, ["api", "admin", "marketplace", "settlements", _, "return"]) => {
            Route::AdminReturn(orig[4])
        }
        (Post, ["api", "admin", "marketplace", "settlements", _, "pay"]) => {
            Route::AdminPay(orig[4])
        }
        (Post, ["api", "admin", "marketplace", "settlements", _, "hold"]) => {
            Route::AdminHold(orig[4])
        }
        (Post, ["api", "admin", "marketplace", "settlements", _, "release"]) => {
            Route::AdminRelease(orig[4])
        }
        _ if lower.get(1) == Some(&"admin") => Route::AdminNotFound,
        _ => Route::NotFound,
    }
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let mut lower_buf = Vec::new();
    let route = parse_route(&req.method, &req.path, &mut lower_buf);
    let pool = require_pool(state)?;
    let actor = require_actor_id(ctx)?;
    let status = req.query_first("status");
    let period = req.query_first("period");
    let limit = pg_ms::parse_limit(req.query_first("limit"));
    let now_ms = unix_timestamp_ms();

    let payload = match route {
        Route::MySummary => pg_ms::get_my_summary(pool, actor, now_ms),
        Route::MyList => pg_ms::list_my_settlements(pool, actor, status, period, limit),
        Route::MySales => pg_ms::get_my_sales(pool, actor, period.unwrap_or_default()),
        Route::MyDetail(id) => pg_ms::get_my_settlement(pool, actor, id),
        Route::Request(id) => pg_ms::request_settlement(pool, actor, id, now_ms),
        Route::CancelRequest(id) => pg_ms::cancel_request(pool, actor, id, now_ms),
        Route::AdminList => {
            let seller_id = req.query_first("sellerId");
            pg_ms::list_admin_settlements(pool, actor, status, period, seller_id, limit)
        }
        Route::AdminDetail(id) => pg_ms::get_admin_settlement(pool, actor, id),
        Route::AdminGenerate => {
            preflight_admin(pool, actor)?;
            let body = parse_body(req)?;
            let period_raw = body.get("period").and_then(Value::as_str).unwrap_or_default();
            pg_ms::generate_settlements(pool, actor, period_raw, now_ms)
        }
        Route::AdminApprove(id) => {
            preflight_admin(pool, actor)?;
            let body = parse_body(req)?;
            pg_ms::approve_settlement(pool, actor, id, &body, now_ms)
        }
        Route::AdminReturn(id) => {
            preflight_admin(pool, actor)?;
            let body = parse_body(req)?;
            pg_ms::return_settlement(pool, actor, id, &body, now_ms)
        }
        Route::AdminPay(id) => {
            preflight_admin(pool, actor)?;
            let body = parse_body(req)?;
            pg_ms::pay_settlement(pool, actor, id, &body, now_ms)
        }
        Route::AdminHold(id) => {
            preflight_admin(pool, actor)?;
            let body = parse_body(req)?;
            pg_ms::hold_settlement(pool, actor, id, &body, now_ms)
        }
        Route::AdminRelease(id) => {
            preflight_admin(pool, actor)?;
            pg_ms::release_settlement(pool, actor, id, now_ms)
        }
        Route::AdminNotFound => {
            preflight_staff(pool, actor)?;
            return Err(missing());
        }
        Route::NotFound => return Err(missing()),
    }
    .map_err(map_pg_rw_error)?;

    Ok(private_no_store_json(route.status_code(), &payload))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::storage::InMemoryStorage;
    use std::sync::Arc;

    fn has_private_no_store(headers: &[(String, String)]) -> bool {
        headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == CACHE_CONTROL_PRIVATE)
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
            request_id: "req-ms-pg17-test".into(),
            auth_user: None,
            auth_source: None,
        }
    }

    #[test]
    fn route_matching_enforces_exact_statuses_collapses_slashes_and_preserves_ids() {
        let mut buf = Vec::new();
        let req_route = parse_route(
            &HttpMethod::Post,
            "/API//Marketplace//Settlements//SettleAbC//REQUEST",
            &mut buf,
        );
        assert_eq!(req_route, Route::Request("SettleAbC"));
        assert_eq!(req_route.status_code(), 200);

        let cancel_route = parse_route(
            &HttpMethod::Post,
            "/api//marketplace//settlements//SettleXyZ//Cancel-Request",
            &mut buf,
        );
        assert_eq!(cancel_route, Route::CancelRequest("SettleXyZ"));
        assert_eq!(cancel_route.status_code(), 200);

        let detail_route = parse_route(
            &HttpMethod::Get,
            "/api//marketplace//settlements//ME//MyId_01",
            &mut buf,
        );
        assert_eq!(detail_route, Route::MyDetail("MyId_01"));
        assert_eq!(detail_route.status_code(), 200);

        for (path, expected_id) in [
            ("/api//admin//marketplace//settlements//generate", None),
            ("/api//admin//marketplace//settlements//AdmId_1//APPROVE", Some("AdmId_1")),
            ("/api//admin//marketplace//settlements//AdmId_2//return", Some("AdmId_2")),
            ("/api//admin//marketplace//settlements//AdmId_3//pay", Some("AdmId_3")),
            ("/api//admin//marketplace//settlements//AdmId_4//hold", Some("AdmId_4")),
            ("/api//admin//marketplace//settlements//AdmId_5//release", Some("AdmId_5")),
        ] {
            let route = parse_route(&HttpMethod::Post, path, &mut buf);
            assert_eq!(route.status_code(), 201, "path {path}");
            match (route, expected_id) {
                (Route::AdminGenerate, None) => {}
                (Route::AdminApprove(id), Some(exp))
                | (Route::AdminReturn(id), Some(exp))
                | (Route::AdminPay(id), Some(exp))
                | (Route::AdminHold(id), Some(exp))
                | (Route::AdminRelease(id), Some(exp)) => assert_eq!(id, exp),
                _ => panic!("unexpected route match for {path}"),
            }
        }
    }

    #[test]
    fn maps_settlement_errors_with_codes_and_private_no_store() {
        let period_err = map_pg_rw_error(PgRwError::BadRequest(pg_ms::PERIOD_INVALID_MSG.into()));
        assert_eq!(period_err.status, 400);
        assert_eq!(
            period_err.body,
            json!({
                "code": "marketplace_settlement_period_invalid",
                "message": pg_ms::PERIOD_INVALID_MSG,
            })
        );
        assert!(has_private_no_store(&period_err.headers));

        let trans_err = map_pg_rw_error(PgRwError::BadRequest(
            "지급 완료 상태는 대기(으)로 바꿀 수 없어요.".into(),
        ));
        assert_eq!(trans_err.status, 400);
        assert_eq!(
            trans_err.body["code"],
            json!("marketplace_settlement_invalid_transition")
        );
        assert!(has_private_no_store(&trans_err.headers));

        let admin_err = map_pg_rw_error(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
        assert_eq!(admin_err.status, 403);
        assert_eq!(admin_err.body, json!({ "error": ADMIN_REQUIRED_MSG }));
        assert!(has_private_no_store(&admin_err.headers));

        let unavail = map_pg_rw_error(PgRwError::Unavailable(
            concat!("postgres", "://", "u:secret_pw@host/db sqlstate=40001").into(),
        ));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], json!("DATABASE_UNAVAILABLE"));
        assert_eq!(unavail.body["capability"], json!(DOMAIN));
        assert!(!unavail.body.to_string().contains("secret_pw"));
        assert!(!unavail.body.to_string().contains("40001"));
        assert!(has_private_no_store(&unavail.headers));

        let login_err = require_actor_id(&anon_ctx()).expect_err("expected 403");
        assert_eq!(login_err.status, 403);
        assert!(has_private_no_store(&login_err.headers));
    }

    #[test]
    fn fails_closed_with_503_when_pg_rw_pool_missing() {
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        for (method, path) in [
            (HttpMethod::Get, "/api/marketplace/settlements/me/summary"),
            (HttpMethod::Post, "/api/marketplace/settlements/s-1/request"),
            (HttpMethod::Post, "/api/admin/marketplace/settlements/generate"),
        ] {
            let err = handle(&make_req(method, path), &anon_ctx(), &state)
                .err()
                .expect("expected fail-closed 503");
            assert_eq!(err.status, 503);
            assert_eq!(err.body["capability"], json!(DOMAIN));
            assert!(has_private_no_store(&err.headers));
        }
    }
}
