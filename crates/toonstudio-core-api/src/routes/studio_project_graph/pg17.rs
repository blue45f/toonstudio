#![forbid(unsafe_code)]
//! `studio-project-graph` 28개 라우트 PostgreSQL 17 직접 읽기/쓰기 진입점.
//!
//! - `state.pg_rw` 미연결 시 모든 매칭 경로를 `503 DATABASE_UNAVAILABLE`
//!   (`Cache-Control: private, no-store, max-age=0`)로 fail-closed 하며 인메모리 원장으로 폴백하지 않는다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고, ID·토큰은 원문 대소문자를 보존한다.
//! - 모든 인증·쿠키·멱등키 검증은 요청 본문 파싱보다 먼저 수행한다.

use std::net::IpAddr;

use serde_json::{json, Map, Value};

use super::{
    pg17_compat_policy, pg17_core_graph, pg17_version_shares, pg17_world_acoustic,
    CACHE_PRIVATE_NO_STORE,
};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, AuthSource, RequestContext};

pub(super) const DOMAIN: &str = "studio-project-graph";
const MAX_USER_ID_CHARS: usize = 160;
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";

#[derive(Debug, Clone)]
pub(super) struct Pg17Actor {
    pub id: String,
    pub session_version: u64,
    pub expires_at_ms: u64,
}

#[inline]
pub(super) fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

/// `//` 중복 슬래시를 병합하고 원문 대소문자를 보존한 경로 세그먼트 목록을 반환한다.
pub(super) fn collapsed_segments(path: &str) -> Vec<&str> {
    path.split('/').filter(|s| !s.is_empty()).collect()
}

pub(super) fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

pub(super) fn no_store_json(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(DOMAIN)))
}

pub(super) fn pg17_op_unavailable(code: &str, message: &str) -> ApiError {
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

fn has_control_chars(raw: &str) -> bool {
    raw.chars().any(|ch| {
        let cp = u32::from(ch);
        cp < 0x20 || (0x7f..=0x9f).contains(&cp)
    })
}

pub(super) fn require_pg17_actor(ctx: &RequestContext) -> Result<Pg17Actor, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    };
    let uid = session.user_id.trim();
    if session.user_id.contains('\0')
        || uid.is_empty()
        || uid.chars().count() > MAX_USER_ID_CHARS
        || has_control_chars(uid)
    {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    }
    Ok(Pg17Actor {
        id: uid.to_string(),
        session_version: session.session_version.max(1),
        expires_at_ms: session.expires_at_ms,
    })
}

pub(super) fn require_pg17_cookie_actor(ctx: &RequestContext) -> Result<Pg17Actor, ApiError> {
    if ctx.auth_source != Some(AuthSource::Cookie) {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    }
    let actor = require_pg17_actor(ctx)?;
    if actor.expires_at_ms <= unix_timestamp_ms() {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    }
    Ok(actor)
}

pub(super) fn map_pg_err(err: PgRwError) -> ApiError {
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
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(DOMAIN)
        }
    };
    with_no_store_err(mapped)
}

pub(super) fn parse_json_object_no_store(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    super::parse_json_object(req).map_err(with_no_store_err)
}

pub(super) fn require_idempotency_key_no_store(req: &HttpRequest) -> Result<String, ApiError> {
    super::require_idempotency_key(req).map_err(with_no_store_err)
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    if segs.len() < 3 || !kw(segs[0], "api") || !kw(segs[1], "studio-project-graph") {
        return Ok(None);
    }
    let pool = require_pg_pool(state)?;
    let sub_o = &segs[2..];
    let lower_owned: Vec<String> = sub_o.iter().map(|s| s.to_ascii_lowercase()).collect();
    let sub_l: Vec<&str> = lower_owned.iter().map(String::as_str).collect();

    if let Some(res) = pg17_compat_policy::dispatch(pool, req, ctx, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_version_shares::dispatch(state, pool, req, ctx, peer, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    pg17_world_acoustic::dispatch(state, pool, req, ctx, &sub_l, sub_o)
}

pub(super) fn handle_core(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    if segs.len() < 3 || !kw(segs[0], "api") || !kw(segs[1], "studio-project-graph") {
        return Ok(None);
    }
    let pool = require_pg_pool(state)?;
    let sub_o = &segs[2..];
    let lower_owned: Vec<String> = sub_o.iter().map(|s| s.to_ascii_lowercase()).collect();
    let sub_l: Vec<&str> = lower_owned.iter().map(String::as_str).collect();
    pg17_core_graph::dispatch(pool, req, ctx, &sub_l, sub_o)
}
