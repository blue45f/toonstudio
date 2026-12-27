//! `operation-policy` 모듈 핸들러 (`/api/production/operation-policy`, `/api/admin/production/operation-policy*`).

use serde_json::Value;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::operation_policy_logic::{
    parse_apply_request, parse_preview_request, runtime_license_fingerprint,
};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::OperationPolicyApplyInput;
use crate::storage_types::StorageError;

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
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

fn require_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(m) => ApiError::new(503, serde_json::json!({ "error": m })),
        other => ApiError::new(500, serde_json::json!({ "error": other.to_string() })),
    }
}

fn private_no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store");
    res
}

fn get_public_policy(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .get_operation_policy_public(actor, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &val))
}

fn get_admin_policy(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .get_operation_policy_admin(actor, fp.as_deref(), unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &val))
}

fn preview_policy(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("운영 정책의 형식과 한도를 확인해주세요."))?;
    let (expected_revision, draft) = parse_preview_request(&body).map_err(ApiError::bad_request)?;
    let fp = runtime_license_fingerprint();
    let val = storage
        .preview_operation_policy(
            actor,
            expected_revision,
            draft,
            fp.as_deref(),
            unix_timestamp_ms(),
        )
        .map_err(map_storage_error)?;
    Ok(private_no_store(201, &val))
}

fn apply_policy(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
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
