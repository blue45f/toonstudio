#![forbid(unsafe_code)]
//! Studio AI PG17 직접 읽기/쓰기 공통 어댑터 (fail-closed `503`, `private, no-store, max-age=0`).

use serde_json::{json, Value};

use super::super::CoreState;
use crate::http_types::HttpResponse;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError};

pub(in crate::routes) const STUDIO_AI_DOMAIN: &str = "studio-ai";
pub(in crate::routes) const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

pub(in crate::routes) fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

pub(in crate::routes) fn private_no_store_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

pub(in crate::routes) fn require_pg_pool<'a>(
    state: &'a CoreState,
    domain: &str,
) -> Result<&'a PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(domain)))
}

pub(in crate::routes) fn pg17_feature_unavailable(
    code: &str,
    message: &str,
) -> ApiError {
    with_no_store_err(ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": code,
            "message": message,
        }),
    ))
}

pub(in crate::routes) fn map_pg_rw_err(domain: &str, err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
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
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503(domain),
    };
    with_no_store_err(mapped)
}

/// PG17 `membership-wallet` 활성화 시에만 DB 과금 모드를 읽고, DB 오류는 `503`으로 fail-closed 전파한다.
pub(in crate::routes) fn read_billing_mode_pg17(
    state: &CoreState,
    pool: &PgRwPool,
) -> Result<&'static str, ApiError> {
    if !state.config.is_pg17_domain_enabled("membership-wallet") {
        return Ok("free");
    }
    let val = crate::pg_rw::membership_wallet::rewards::get_billing_mode(pool)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    if val.get("paidOperationsEnabled").and_then(Value::as_bool) == Some(true)
        || val.get("billingMode").and_then(Value::as_str) == Some("paid")
    {
        Ok("paid")
    } else {
        Ok("free")
    }
}

/// PG17 읽기 전용 비잠금 스태프(`admin`/`operator`) 권한 검증 (`public."user"`).
pub(in crate::routes) fn require_pg17_staff(
    pool: &PgRwPool,
    user_id: &str,
) -> Result<String, ApiError> {
    let uid = user_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move { crate::pg_rw::community::require_staff_client(&client, &uid).await })
    })
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))
}

/// JSON 값에서 비밀·내부 컬럼 키를 재귀적으로 제거해 응답 유출을 방지한다.
pub(in crate::routes) fn strip_forbidden_keys(value: &mut Value, forbidden: &[&str]) {
    match value {
        Value::Object(map) => {
            for key in forbidden {
                map.remove(*key);
            }
            for child in map.values_mut() {
                strip_forbidden_keys(child, forbidden);
            }
        }
        Value::Array(items) => {
            for item in items {
                strip_forbidden_keys(item, forbidden);
            }
        }
        _ => {}
    }
}
