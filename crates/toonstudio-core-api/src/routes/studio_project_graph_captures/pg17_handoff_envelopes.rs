#![forbid(unsafe_code)]
//! 작품 인수인계 봉투(`/api/creator/works/:id/handoff-envelopes*` 및
//! `/api/creator/works/:id/production-tasks/:taskId/handoff-envelope`, 7개 라우트) PG17 핸들러.
//!
//! - NestJS `StudioHandoffEnvelopeController` 계약 동치:
//!   - 미인증 요청은 `403 Forbidden` (`로그인이 필요해요.`), `Cache-Control: private, no-store, max-age=0`.
//!   - 모든 POST 응답은 HTTP `200`, 모든 성공·오류 응답은 `Cache-Control: private, no-store, max-age=0`.
//!   - 도메인 오류 본문은 `{ statusCode, error, code: "studio_handoff_envelope_${code}", message }`.
//!   - `state.pg_rw` 미연결 및 비-PG17 호출은 항상 `503 DATABASE_UNAVAILABLE`로 fail-closed 한다.

use serde_json::Value;

use super::pg17::{kw, map_pg_err, no_store_json, with_no_store_err};
use super::{err_code, CACHE_PRIVATE_NO_STORE};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::handoff_envelope_basis::{
    is_identity_id, is_opaque_task_id, parse_action_input, parse_create_input, EnvelopeActionPhase,
};
use crate::pg_rw::studio_project_graph::handoff_envelopes::{
    self as pg_handoff, HANDOFF_DOMAIN_ERR_PREFIX,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const HANDOFF_ERR_MSG: &str = "현재 권한과 인수인계 근거를 다시 확인해 주세요.";

pub(super) fn matches_sub(sub: &[&str]) -> bool {
    match sub {
        [k0, _, k2] | [k0, _, k2, _] => kw(k0, "works") && kw(k2, "handoff-envelopes"),
        [k0, _, k2, _, k4] => {
            kw(k0, "works")
                && ((kw(k2, "production-tasks") && kw(k4, "handoff-envelope"))
                    || (kw(k2, "handoff-envelopes")
                        && (kw(k4, "open") || kw(k4, "accept") || kw(k4, "cancel"))))
        }
        _ => false,
    }
}

pub(super) fn fail_closed_unavailable() -> ApiError {
    with_no_store_err(database_unavailable_503("studio-project-graph"))
}

fn require_handoff_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|uid| !uid.is_empty() && !uid.contains('\0') && uid.chars().count() <= 160)
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn handoff_err(code: &str) -> ApiError {
    let status = match code {
        "forbidden" => 403,
        "unavailable" | "not-found" => 404,
        "conflict" | "idempotency" | "changed" => 409,
        _ => 400,
    };
    with_no_store_err(err_code(
        status,
        &format!("studio_handoff_envelope_{code}"),
        HANDOFF_ERR_MSG,
    ))
}

fn map_handoff_err(err: PgRwError) -> ApiError {
    if let PgRwError::Conflict {
        code: Some(ref c), ..
    } = err
    {
        if let Some(short) = c.strip_prefix(HANDOFF_DOMAIN_ERR_PREFIX) {
            return handoff_err(short);
        }
    }
    map_pg_err(err)
}

fn parse_json_value(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| with_no_store_err(ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요.")))
}

fn require_identity<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    if !is_identity_id(raw) {
        return Err(with_no_store_err(ApiError::bad_request(&format!(
            "{label} 형식이 올바르지 않아요."
        ))));
    }
    Ok(raw)
}

fn require_task_id(raw: &str) -> Result<&str, ApiError> {
    if !is_opaque_task_id(raw) {
        return Err(with_no_store_err(ApiError::bad_request(
            "taskId 형식이 올바르지 않아요.",
        )));
    }
    Ok(raw)
}

fn parse_cursor_query(req: &HttpRequest) -> Result<Option<&str>, ApiError> {
    for key in req.query.keys() {
        if key != "cursor" {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 쿼리 파라미터예요.",
            )));
        }
    }
    let Some(vals) = req.query.get("cursor") else {
        return Ok(None);
    };
    if vals.len() != 1 || !is_identity_id(&vals[0]) {
        return Err(with_no_store_err(ApiError::bad_request(
            "cursor 형식이 올바르지 않아요.",
        )));
    }
    Ok(Some(vals[0].as_str()))
}

fn handoff_ok(body: &Value) -> HttpResponse {
    let mut res = no_store_json(200, body);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (
            HttpMethod::Get | HttpMethod::Head,
            ["works", _, "production-tasks", _, "handoff-envelope"],
        ) => {
            let actor = require_handoff_actor(ctx)?;
            let work_id = require_identity(sub_o[1], "id")?;
            let task_id = require_task_id(sub_o[3])?;
            let body = pg_handoff::prepare_handoff_envelope(pool, actor, work_id, task_id)
                .map_err(map_handoff_err)?;
            Ok(Some(handoff_ok(&body)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "handoff-envelopes"]) => {
            let actor = require_handoff_actor(ctx)?;
            let work_id = require_identity(sub_o[1], "id")?;
            let cursor = parse_cursor_query(req)?;
            let body = pg_handoff::list_handoff_envelopes(pool, actor, work_id, cursor)
                .map_err(map_handoff_err)?;
            Ok(Some(handoff_ok(&body)))
        }
        (HttpMethod::Post, ["works", _, "handoff-envelopes"]) => {
            let actor = require_handoff_actor(ctx)?;
            let work_id = require_identity(sub_o[1], "id")?;
            let raw = parse_json_value(req)?;
            let input = parse_create_input(&raw)
                .map_err(|_| with_no_store_err(ApiError::bad_request(HANDOFF_ERR_MSG)))?;
            let body = pg_handoff::create_handoff_envelope(pool, actor, work_id, input)
                .map_err(map_handoff_err)?;
            Ok(Some(handoff_ok(&body)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "handoff-envelopes", _]) => {
            let actor = require_handoff_actor(ctx)?;
            let work_id = require_identity(sub_o[1], "id")?;
            let envelope_id = require_identity(sub_o[3], "envelopeId")?;
            let body = pg_handoff::read_handoff_envelope(pool, actor, work_id, envelope_id)
                .map_err(map_handoff_err)?;
            Ok(Some(handoff_ok(&body)))
        }
        (HttpMethod::Post, ["works", _, "handoff-envelopes", _, "open"]) => {
            act_route(pool, req, ctx, sub_o[1], sub_o[3], EnvelopeActionPhase::Open)
        }
        (HttpMethod::Post, ["works", _, "handoff-envelopes", _, "accept"]) => {
            act_route(pool, req, ctx, sub_o[1], sub_o[3], EnvelopeActionPhase::Accept)
        }
        (HttpMethod::Post, ["works", _, "handoff-envelopes", _, "cancel"]) => {
            act_route(pool, req, ctx, sub_o[1], sub_o[3], EnvelopeActionPhase::Cancel)
        }
        _ => Ok(None),
    }
}

fn act_route(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_work_id: &str,
    raw_envelope_id: &str,
    phase: EnvelopeActionPhase,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_handoff_actor(ctx)?;
    let work_id = require_identity(raw_work_id, "id")?;
    let envelope_id = require_identity(raw_envelope_id, "envelopeId")?;
    let raw = parse_json_value(req)?;
    let input = parse_action_input(&raw, phase == EnvelopeActionPhase::Accept)
        .map_err(|_| with_no_store_err(ApiError::bad_request(HANDOFF_ERR_MSG)))?;
    let body = pg_handoff::act_handoff_envelope(pool, actor, work_id, envelope_id, phase, input)
        .map_err(map_handoff_err)?;
    Ok(Some(handoff_ok(&body)))
}

#[cfg(test)]
mod tests {
    use std::net::TcpListener;
    use std::sync::Arc;

    use bytes::Bytes;
    use serde_json::json;

    use super::super::{handle as captures_handle, matches_path};
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::{CoreRuntimeMode, ServerConfig};
    use crate::crypto::unix_timestamp_ms;
    use crate::http_types::parse_request_target;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::routes::CoreState;
    use crate::security_middleware::AuthSource;
    use crate::storage::InMemoryStorage;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        let bytes = if body.is_null() {
            Bytes::new()
        } else {
            Bytes::from(serde_json::to_vec(&body).expect("json"))
        };
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: Vec::new(),
            body: bytes,
        }
    }

    fn ctx_with(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-handoff-test".into(),
            auth_user: uid.map(|u| VerifiedSession {
                user_id: u.into(),
                session_version: 1,
                expires_at_ms: unix_timestamp_ms() + 3_600_000,
            }),
            auth_source: uid.map(|_| AuthSource::Header),
        }
    }

    fn unreachable_pool() -> Arc<PgRwPool> {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        let dsn = format!(
            "{}://handoff_u:S3cr3tHandoffPw@127.0.0.1:{port}/toonstudio?sslmode=disable",
            "postgres"
        );
        Arc::new(
            PgRwPool::from_settings(&PgReadSettings {
                dsn,
                max_size: 1,
                connection_mode: PgConnectionMode::Direct,
                extra_ca_paths: vec![],
                cert_sha256_pin: None,
            })
            .expect("pool"),
        )
    }

    fn assert_no_store_err(err: &ApiError) {
        assert!(
            err.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == CACHE_PRIVATE_NO_STORE),
            "missing private no-store header on status {}",
            err.status
        );
    }

    #[test]
    fn matches_all_seven_handoff_routes_and_rejects_unknown() {
        for p in [
            "/api/creator/works/WorkA/production-tasks/%EC%84%A0%ED%99%94%201/handoff-envelope",
            "//API//Creator//works/WorkA//handoff-envelopes/",
            "/api/creator/works/WorkA/handoff-envelopes?cursor=env-1",
            "/api/creator/works/WorkA/handoff-envelopes/EnvB",
            "/api/creator/works/WorkA/handoff-envelopes/EnvB/open",
            "/api/creator/works/WorkA/handoff-envelopes/EnvB/accept",
            "/api/creator/works/WorkA/handoff-envelopes/EnvB/cancel",
        ] {
            let req = make_req(HttpMethod::Get, p, Value::Null);
            assert!(matches_path(&req.path), "expected match for {}", req.path);
        }
        for p in [
            "/api/creator/works/WorkA/handoff-envelopes/EnvB/delete",
            "/api/creator/works/WorkA/handoff-envelopes/EnvB/extra/x",
            "/api/creator/works/WorkA/production-tasks/t1/other",
        ] {
            assert!(!matches_path(p), "must not match {p}");
        }
    }

    #[test]
    fn fails_closed_503_without_pg_rw_and_403_without_auth_before_body_parse() {
        let cfg = ServerConfig::from_env_map(|_| None).expect("cfg");
        let mut state_no_pool =
            CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "test");
        state_no_pool.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
        let ledger = std::sync::Mutex::new(super::super::StudioProjectGraphCapturesLedger::default());
        for (method, path) in [
            (HttpMethod::Get, "/api/creator/works/w1/production-tasks/t1/handoff-envelope"),
            (HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes"),
            (HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes/e1"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/open"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/accept"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/cancel"),
        ] {
            let req = make_req(method, path, json!({}));
            let err = match captures_handle(&state_no_pool, &ledger, &req, &ctx_with(Some("u1")), None) {
                Err(e) => e,
                Ok(_) => panic!("expected 503 for {path}"),
            };
            assert_eq!(err.status, 503);
            assert_no_store_err(&err);
        }

        let pool = unreachable_pool();
        for (method, path) in [
            (HttpMethod::Get, "/api/creator/works/w1/production-tasks/t1/handoff-envelope"),
            (HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes"),
            (HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes/e1"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/open"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/accept"),
            (HttpMethod::Post, "/api/creator/works/w1/handoff-envelopes/e1/cancel"),
        ] {
            let mut req = make_req(method, path, Value::Null);
            req.body = Bytes::from_static(b"{not-json");
            let sub_o: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).skip(2).collect();
            let sub_lo: Vec<String> = sub_o.iter().map(|s| s.to_ascii_lowercase()).collect();
            let sub_l: Vec<&str> = sub_lo.iter().map(String::as_str).collect();
            let err = match dispatch(&pool, &req, &ctx_with(None), &sub_l, &sub_o) {
                Err(e) => e,
                Ok(_) => panic!("expected 403 for anon {path}"),
            };
            assert_eq!(err.status, 403);
            assert_no_store_err(&err);
        }
    }

    #[test]
    fn maps_domain_error_codes_and_validates_cursor_and_accept_confirmation() {
        for (code, status) in [
            ("forbidden", 403),
            ("unavailable", 404),
            ("not-found", 404),
            ("conflict", 409),
            ("idempotency", 409),
            ("changed", 409),
            ("not-opened", 400),
            ("unresolved", 400),
            ("criteria", 400),
            ("source", 400),
        ] {
            let err = handoff_err(code);
            assert_eq!(err.status, status);
            assert_eq!(err.body.get("code").and_then(Value::as_str), Some(format!("studio_handoff_envelope_{code}").as_str()));
            assert_eq!(err.body.get("message").and_then(Value::as_str), Some(HANDOFF_ERR_MSG));
            assert_no_store_err(&err);
        }

        let r_ok = make_req(HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes?cursor=env-1", Value::Null);
        assert_eq!(parse_cursor_query(&r_ok).expect("valid cursor"), Some("env-1"));
        let r_empty = make_req(HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes?cursor=", Value::Null);
        assert!(parse_cursor_query(&r_empty).is_err());
        let r_extra = make_req(HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes?cursor=e1&extra=1", Value::Null);
        assert!(parse_cursor_query(&r_extra).is_err());
        let r_dup = make_req(HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes?cursor=e1&cursor=e2", Value::Null);
        assert!(parse_cursor_query(&r_dup).is_err());

        let pool = unreachable_pool();
        let req_unconfirmed = make_req(
            HttpMethod::Post,
            "/api/creator/works/w1/handoff-envelopes/e1/accept",
            json!({ "requestId": "req-1", "envelopeDigest": "a".repeat(64), "confirmed": false }),
        );
        let sub_o = ["works", "w1", "handoff-envelopes", "e1", "accept"];
        let err = match dispatch(&pool, &req_unconfirmed, &ctx_with(Some("u1")), &sub_o, &sub_o) {
            Err(e) => e,
            Ok(_) => panic!("expected 400 for confirmed:false"),
        };
        assert_eq!(err.status, 400);
        assert_no_store_err(&err);
    }

    #[test]
    fn non_pg17_mode_fails_closed_503_for_handoff_routes() {
        let cfg = ServerConfig::from_env_map(|_| None).expect("cfg");
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "mem");
        let ledger = std::sync::Mutex::new(super::super::StudioProjectGraphCapturesLedger::default());
        let req = make_req(HttpMethod::Get, "/api/creator/works/w1/handoff-envelopes", Value::Null);
        let err = match captures_handle(&state, &ledger, &req, &ctx_with(Some("u1")), None) {
            Err(e) => e,
            Ok(_) => panic!("expected 503"),
        };
        assert_eq!(err.status, 503);
        assert_no_store_err(&err);
    }
}
