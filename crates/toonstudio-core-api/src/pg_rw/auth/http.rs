#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 인증·웹훅·조직 SSO HTTP 디스패치 브리지.
//!
//! - `routes/auth.rs`를 수정하지 않고(0 B diff) `pg_rw/auth/*` 저장소를 HTTP 라우트에 연결한다.
//! - `pg_rw`가 없으면 모든 인증·SSO·웹훅 요청을 503 fail-closed로 거부한다.

use std::net::IpAddr;

use serde_json::{json, Value};

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};

use super::http_credentials;
use super::http_oauth;
use super::http_sso;

pub(super) const NO_STORE: &str = "no-store, max-age=0";

pub fn handle_auth(
    req: &HttpRequest,
    ctx: &RequestContext,
    client_ip: Option<IpAddr>,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if let Some(res) = http_credentials::handle(req, ctx, client_ip, state, path)? {
        return Ok(Some(res));
    }
    http_oauth::handle(req, ctx, client_ip, state, path)
}

pub fn handle_webhooks(req: &HttpRequest, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    http_credentials::handle_webhook(req, state)
}

pub fn handle_org_sso(
    req: &HttpRequest,
    ctx: &RequestContext,
    client_ip: Option<IpAddr>,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    http_sso::handle(req, ctx, client_ip, state)
}

pub(super) fn pg_rw_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state.pg_rw.as_deref().ok_or_else(|| {
        no_store_error(
            503,
            json!({
                "error": "인증 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.",
                "code": "DATABASE_UNAVAILABLE",
            }),
        )
    })
}

pub(super) fn source_ip_string(client_ip: Option<IpAddr>) -> String {
    client_ip.map(|ip| ip.to_string()).unwrap_or_else(|| "unknown".to_string())
}

pub(super) fn no_store_json(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", NO_STORE);
    res.set_header("Pragma", "no-cache");
    res
}

pub(super) fn no_store_error(status: u16, body: Value) -> ApiError {
    let mut err = ApiError::new(status, body);
    err.headers.push(("Cache-Control".to_string(), NO_STORE.to_string()));
    err.headers.push(("Pragma".to_string(), "no-cache".to_string()));
    err
}

pub(super) fn apply_session_cookie_raw(
    res: &mut HttpResponse,
    user_id: &str,
    session_version: u64,
    config: &ServerConfig,
) -> Result<(), ApiError> {
    let now = unix_timestamp_ms();
    let jwt = sign_session_jwt(user_id, session_version.max(1), &config.auth_session_secret, now);
    let wrapped = encrypt_session_cookie_token(&jwt, &config.auth_session_secret).ok_or_else(|| {
        no_store_error(503, json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }))
    })?;
    res.set_cookie(
        session_cookie_name(config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        config.is_production(),
    );
    Ok(())
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body).map_err(|_| {
        no_store_error(400, json!({ "error": "요청 본문 JSON 형식이 올바르지 않아요." }))
    })
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::BadRequest(msg) => no_store_error(400, json!({ "error": msg })),
        PgRwError::Unauthorized(msg) => no_store_error(401, json!({ "error": msg })),
        PgRwError::Forbidden(msg) => no_store_error(403, json!({ "error": msg })),
        PgRwError::NotFound(msg) => no_store_error(404, json!({ "error": msg })),
        PgRwError::RateLimited(msg) => no_store_error(429, json!({ "error": msg })),
        PgRwError::Conflict { code, message, details } => {
            let mut body = json!({ "error": message });
            if let Some(obj) = body.as_object_mut() {
                if let Some(c) = code {
                    obj.insert("code".to_string(), Value::String(c));
                }
                if let Some(d) = details {
                    obj.insert("details".to_string(), d);
                }
            }
            no_store_error(409, body)
        }
        PgRwError::InvalidConfig(_) | PgRwError::Unavailable(_) => no_store_error(
            503,
            json!({ "error": "인증 서비스를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요." }),
        ),
    }
}

pub(super) fn grant_welcome_milestone_best_effort(pool: &PgRwPool, user_id: &str) {
    let source_ref = format!("auth-welcome:{user_id}");
    let _ = crate::pg_rw::membership_wallet::rewards::grant_reward_milestone(
        pool,
        user_id,
        "welcome",
        &source_ref,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, HttpMethod};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    fn req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, lower, raw_q, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.to_string(),
            path,
            normalized_lower_path: lower,
            raw_query: raw_q,
            query,
            headers: vec![],
            body: Bytes::new(),
        }
    }

    #[test]
    fn auth_pg17_http_fails_closed_503_when_pool_missing() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let ctx = RequestContext { request_id: "r1".into(), auth_user: None, auth_source: None };

        let Err(err) = handle_auth(&req(HttpMethod::Get, "/api/auth/providers"), &ctx, None, &state) else {
            panic!("missing pg_rw must return 503");
        };
        assert_eq!(err.status, 503);
        assert!(err.headers.iter().any(|(k, v)| k == "Cache-Control" && v.contains("no-store")));

        let Err(sso_err) = handle_org_sso(&req(HttpMethod::Get, "/api/auth/sso/discover?email=a@example.com"), &ctx, None, &state) else {
            panic!("missing pg_rw must return 503");
        };
        assert_eq!(sso_err.status, 503);
    }
}
