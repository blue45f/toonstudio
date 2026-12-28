//! `operation-policy` 모듈 핸들러 (`/api/production/operation-policy`, `/api/admin/production/operation-policy*`).

use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::operation_policy_logic::{
    parse_apply_request, parse_preview_request, runtime_license_fingerprint,
};
use crate::pg_rw::operation_policy as pg_policy;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::OperationPolicyApplyInput;
use crate::storage_types::StorageError;

const CACHE_CONTROL_HEADER: &str = "Cache-Control";
const CACHE_CONTROL_VALUE: &str = "private, no-store";

fn normalize_policy_path(path: &str) -> &str {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() { "/" } else { trimmed }
}

pub fn matches_path(path: &str) -> bool {
    matches!(
        normalize_policy_path(path),
        "/api/production/operation-policy"
            | "/api/admin/production/operation-policy"
            | "/api/admin/production/operation-policy/preview"
            | "/api/admin/production/operation-policy/apply"
    )
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, normalize_policy_path(req.normalized_lower_path.as_str())) {
        (HttpMethod::Get | HttpMethod::Head, "/api/production/operation-policy") => {
            get_public_policy(ctx, storage).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/production/operation-policy") => {
            get_admin_policy(ctx, storage).map(Some)
        }
        (HttpMethod::Post, "/api/admin/production/operation-policy/preview") => {
            preview_policy(req, ctx, storage).map(Some)
        }
        (HttpMethod::Post, "/api/admin/production/operation-policy/apply") => {
            apply_policy(req, ctx, storage).map(Some)
        }
        _ => Ok(None),
    }
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = normalize_policy_path(req.normalized_lower_path.as_str());
    let matched = matches!(
        (&req.method, path),
        (HttpMethod::Get | HttpMethod::Head, "/api/production/operation-policy")
            | (HttpMethod::Get | HttpMethod::Head, "/api/admin/production/operation-policy")
            | (HttpMethod::Post, "/api/admin/production/operation-policy/preview")
            | (HttpMethod::Post, "/api/admin/production/operation-policy/apply")
    );
    if !matched {
        return Ok(None);
    }
    if !state.uses_pg17_direct("operation-policy") {
        if state.config.is_pg17_domain_enabled("operation-policy") {
            return Ok(Some(api_error_response(database_unavailable_503("operation-policy"))));
        }
        return match handle(req, ctx, state.storage.as_ref()) {
            Ok(Some(res)) => Ok(Some(with_private_no_store(res))),
            Ok(None) => Ok(None),
            Err(err) => Ok(Some(api_error_response(err))),
        };
    }
    let Some(pool) = state.pg_rw.clone() else {
        return Ok(Some(api_error_response(database_unavailable_503("operation-policy"))));
    };
    Ok(Some(dispatch_pg17(req, ctx, path, &pool)))
}

fn dispatch_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    path: &str,
    pool: &PgRwPool,
) -> HttpResponse {
    let actor = match require_actor(ctx) {
        Ok(id) => id,
        Err(err) => return api_error_response(err),
    };
    let fp = runtime_license_fingerprint();
    let now_ms = unix_timestamp_ms();
    match (&req.method, path) {
        (HttpMethod::Get | HttpMethod::Head, "/api/production/operation-policy") => {
            pg_result_to_response(200, pg_policy::get_public_policy(pool, actor, fp.as_deref(), now_ms))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/production/operation-policy") => {
            pg_result_to_response(200, pg_policy::get_admin_policy(pool, actor, fp.as_deref(), now_ms))
        }
        (HttpMethod::Post, "/api/admin/production/operation-policy/preview") => {
            let Ok(body) = serde_json::from_slice::<Value>(&req.body) else {
                return api_error_response(ApiError::bad_request(pg_policy::INVALID_POLICY_FORMAT_MESSAGE));
            };
            let (expected_revision, draft) = match parse_preview_request(&body) {
                Ok(parsed) => parsed,
                Err(msg) => return api_error_response(ApiError::bad_request(msg)),
            };
            pg_result_to_response(
                201,
                pg_policy::preview_policy(pool, actor, expected_revision, draft, fp.as_deref(), now_ms),
            )
        }
        (HttpMethod::Post, "/api/admin/production/operation-policy/apply") => {
            let Ok(body) = serde_json::from_slice::<Value>(&req.body) else {
                return api_error_response(ApiError::bad_request("미리보기와 변경 사유를 확인해주세요."));
            };
            let (expected_revision, draft, mutation_id, preview_digest, reason, request_digest) =
                match parse_apply_request(&body) {
                    Ok(parsed) => parsed,
                    Err(msg) => return api_error_response(ApiError::bad_request(msg)),
                };
            let input = OperationPolicyApplyInput {
                actor_user_id: actor.to_string(),
                expected_revision,
                draft,
                mutation_id,
                preview_digest,
                reason,
                request_digest,
            };
            pg_result_to_response(201, pg_policy::apply_policy(pool, input, fp.as_deref(), now_ms))
        }
        _ => api_error_response(ApiError::not_found("Not Found")),
    }
}

fn require_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden(pg_policy::LOGIN_REQUIRED_MESSAGE))
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict { code, message, details } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(m) => ApiError::new(503, json!({ "error": m })),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn with_private_no_store(mut res: HttpResponse) -> HttpResponse {
    res.set_header(CACHE_CONTROL_HEADER, CACHE_CONTROL_VALUE);
    res
}

fn private_no_store(status: u16, body: &Value) -> HttpResponse {
    with_private_no_store(HttpResponse::json(status, body))
}

fn api_error_response(err: ApiError) -> HttpResponse {
    let mut res = HttpResponse::json(err.status, &err.body);
    for (k, v) in err.headers {
        res.set_header(&k, &v);
    }
    with_private_no_store(res)
}

fn pg_result_to_response(ok_status: u16, result: Result<Value, PgRwError>) -> HttpResponse {
    match result {
        Ok(val) => private_no_store(ok_status, &val),
        Err(err) => map_pg_rw_error(err),
    }
}

fn map_pg_rw_error(err: PgRwError) -> HttpResponse {
    match err {
        PgRwError::Unauthorized(m) => api_error_response(ApiError::unauthorized(None, &m)),
        PgRwError::Forbidden(m) => api_error_response(ApiError::forbidden(&m)),
        PgRwError::NotFound(m) => api_error_response(ApiError::not_found(&m)),
        PgRwError::BadRequest(m) => api_error_response(ApiError::bad_request(&m)),
        PgRwError::Conflict { code, message, details } => api_error_response(ApiError::conflict(
            code.as_deref().unwrap_or("CONFLICT"),
            &message,
            details,
        )),
        PgRwError::RateLimited(m) => private_no_store(
            429,
            &json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": m }),
        ),
        PgRwError::Unavailable(ref msg) if msg == pg_policy::POLICY_NOT_READY_MESSAGE => private_no_store(
            503,
            &json!({ "statusCode": 503, "error": "Service Unavailable", "message": pg_policy::POLICY_NOT_READY_MESSAGE }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            api_error_response(database_unavailable_503("operation-policy"))
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            api_error_response(database_unavailable_503("operation-policy"))
        }
    }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_operation_policy_error", "kind": kind, "message": redacted }));
}

fn get_public_policy(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .get_operation_policy_public(actor, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &val))
}

fn get_admin_policy(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .get_operation_policy_admin(actor, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &val))
}

fn preview_policy(req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request(pg_policy::INVALID_POLICY_FORMAT_MESSAGE))?;
    let (expected_revision, draft) = parse_preview_request(&body).map_err(ApiError::bad_request)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .preview_operation_policy(actor, expected_revision, draft, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(201, &val))
}

fn apply_policy(req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("미리보기와 변경 사유를 확인해주세요."))?;
    let (expected_revision, draft, mutation_id, preview_digest, reason, request_digest) =
        parse_apply_request(&body).map_err(ApiError::bad_request)?;
    let fp = runtime_license_fingerprint();
    let input = OperationPolicyApplyInput {
        actor_user_id: actor.to_string(),
        expected_revision,
        draft,
        mutation_id,
        preview_digest,
        reason,
        request_digest,
    };
    let val = storage
        .apply_operation_policy(input, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(201, &val))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use crate::http_types::{parse_request_target, ResponseBody};
    use bytes::Bytes;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path,
            raw_query, query, headers: vec![], body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }

    fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }

    fn body_json(res: HttpResponse) -> Value {
        let ResponseBody::Bytes(b) = res.body else { panic!("expected bytes body"); };
        serde_json::from_slice(&b).unwrap()
    }

    #[test]
    fn matches_all_four_paths_with_trailing_slash_normalization() {
        for p in [
            "/api/production/operation-policy", "/api/production/operation-policy/",
            "/api/admin/production/operation-policy", "/api/admin/production/operation-policy/",
            "/api/admin/production/operation-policy/preview", "/api/admin/production/operation-policy/preview///",
            "/api/admin/production/operation-policy/apply", "/api/admin/production/operation-policy/apply/",
        ] {
            assert!(matches_path(p), "expected match for {p}");
        }
        for p in ["/", "/api/production/operation-policy/extra", "/api/admin/production/operation-policy/other", "/api/admin/business-inquiries"] {
            assert!(!matches_path(p), "expected no match for {p}");
        }
    }

    #[test]
    fn maps_policy_not_ready_conflicts_and_redacts_pg_errors() {
        let not_ready = map_pg_rw_error(PgRwError::Unavailable(pg_policy::POLICY_NOT_READY_MESSAGE.into()));
        assert_eq!(not_ready.status, 503);
        assert_eq!(header_val(&not_ready, CACHE_CONTROL_HEADER), Some(CACHE_CONTROL_VALUE));
        assert_eq!(body_json(not_ready)["message"], pg_policy::POLICY_NOT_READY_MESSAGE);

        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some("operation_policy_conflict".into()),
            message: pg_policy::REVISION_CONFLICT_MESSAGE.into(),
            details: Some(json!({ "currentRevision": 9 })),
        });
        assert_eq!(conflict.status, 409);
        assert_eq!(header_val(&conflict, CACHE_CONTROL_HEADER), Some(CACHE_CONTROL_VALUE));
        let cb = body_json(conflict);
        assert_eq!(cb["code"], "operation_policy_conflict");
        assert_eq!(cb["currentRevision"], 9);
        assert_eq!(cb["message"], pg_policy::REVISION_CONFLICT_MESSAGE);

        let pg_err = map_pg_rw_error(PgRwError::Unavailable(
            concat!("postgres", "://", "u:superSecret@db:5432/app SELECT * FROM production_operation_policy").into(),
        ));
        assert_eq!(pg_err.status, 503);
        assert_eq!(header_val(&pg_err, CACHE_CONTROL_HEADER), Some(CACHE_CONTROL_VALUE));
        let ser = body_json(pg_err);
        assert_eq!(ser["code"], "DATABASE_UNAVAILABLE");
        let text = ser.to_string();
        assert!(!text.contains("superSecret") && !text.contains("SELECT") && !text.contains("postgres://"));

        let cfg_err = map_pg_rw_error(PgRwError::InvalidConfig(concat!("postgres", "://", "admin:topSecret@127.0.0.1:5432/db").into()));
        assert_eq!(cfg_err.status, 503);
        assert!(!body_json(cfg_err).to_string().contains("topSecret"));
    }

    #[test]
    fn handle_with_state_dispatches_fallback_and_pg17_closed_port_sync() {
        let cfg = crate::config::ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(crate::storage::InMemoryStorage::new()), "in-memory-test");
        let anon_ctx = RequestContext { request_id: "req-anon".into(), auth_user: None, auth_source: None };
        let unmatched = make_req(HttpMethod::Delete, "/api/production/operation-policy", json!({}));
        assert!(handle_with_state(&unmatched, &anon_ctx, &state).unwrap().is_none());
        let req_pub = make_req(HttpMethod::Get, "/api/production/operation-policy/", json!({}));
        let res = handle_with_state(&req_pub, &anon_ctx, &state).unwrap().unwrap();
        assert_eq!(res.status, 403);
        assert_eq!(header_val(&res, CACHE_CONTROL_HEADER), Some(CACHE_CONTROL_VALUE));
        assert_eq!(body_json(res)["message"], pg_policy::LOGIN_REQUIRED_MESSAGE);

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
            dsn: format!("{}://op:s3cr3tPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: crate::pg_tls::PgConnectionMode::Direct,
            extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let admin_ctx = RequestContext {
            request_id: "req-admin".into(),
            auth_user: Some(crate::aes_gcm::VerifiedSession {
                user_id: "admin-1".into(), session_version: 1, expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        };
        let pg_res = dispatch_pg17(&req_pub, &admin_ctx, "/api/production/operation-policy", &pool);
        assert_eq!(pg_res.status, 503);
        assert_eq!(header_val(&pg_res, CACHE_CONTROL_HEADER), Some(CACHE_CONTROL_VALUE));
        let json = body_json(pg_res);
        assert_eq!(json["code"], "DATABASE_UNAVAILABLE");
        assert!(!json.to_string().contains("s3cr3tPw"));

        let mut pg_cfg = crate::config::ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("operation-policy".into());
        let no_pool_state = CoreState::with_storage(pg_cfg, Arc::new(crate::storage::InMemoryStorage::new()), "pg17-direct");
        let missing = handle_with_state(&req_pub, &admin_ctx, &no_pool_state).unwrap().unwrap();
        assert_eq!(missing.status, 503);
        assert_eq!(body_json(missing)["code"], "DATABASE_UNAVAILABLE");
    }
}
