//! `studio-project-library` 및 `studio-project-graph` 모듈 핸들러.

use serde::Deserialize;
use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::{StorageError, StudioProjectLibraryEntry};

const MAX_LIBRARY_ENTRIES: usize = 5_000;
const MAX_LIBRARY_SYNC_BYTES: usize = 8 * 1024 * 1024;

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.path == "/api/studio-project-library" {
        return match req.method {
            HttpMethod::Get => get_library(ctx, storage).map(Some),
            HttpMethod::Put => put_library(req, ctx, storage).map(Some),
            _ => Ok(None),
        };
    }
    if req.path.starts_with("/api/studio-project-graph/") {
        return handle_graph(req, ctx, storage);
    }
    Ok(None)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncLibraryBody {
    projects: Vec<StudioProjectLibraryEntry>,
    #[serde(default)]
    deleted_ids: Vec<String>,
}

fn require_library_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn library_dto(projects: Vec<StudioProjectLibraryEntry>) -> Value {
    let mut best_ms: Option<i64> = None;
    let mut best_iso: Option<String> = None;
    for entry in &projects {
        if let Some(ms) = parse_iso8601_ms(&entry.updated_at) {
            if best_ms.is_none_or(|cur| ms > cur) {
                best_ms = Some(ms);
                best_iso = Some(entry.updated_at.clone());
            }
        }
    }
    json!({
        "projects": projects,
        "updatedAt": best_iso,
    })
}

fn get_library(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_library_user(ctx)?;
    let list = storage.get_project_library(uid);
    Ok(HttpResponse::json(200, &library_dto(list)))
}

fn validate_library_entry(entry: &StudioProjectLibraryEntry) -> Result<(), ApiError> {
    let valid_kind = matches!(
        entry.kind.as_str(),
        "webtoon"
            | "illustration"
            | "image"
            | "design"
            | "slides"
            | "storyboard"
            | "three-d"
            | "animation"
    );
    let valid_status = matches!(entry.status.as_str(), "active" | "archived" | "trashed");
    if entry.id.is_empty()
        || entry.id.len() > 200
        || entry.title.is_empty()
        || entry.title.len() > 120
    {
        return Err(ApiError::bad_request(
            "작품 라이브러리 항목 식별자 또는 제목이 올바르지 않아요.",
        ));
    }
    if !valid_kind
        || !valid_status
        || entry.description.len() > 1_000
        || entry.primary_locale.len() < 2
    {
        return Err(ApiError::bad_request(
            "작품 라이브러리 항목 형식이 올바르지 않아요.",
        ));
    }
    if parse_iso8601_ms(&entry.created_at).is_none()
        || parse_iso8601_ms(&entry.updated_at).is_none()
        || parse_iso8601_ms(&entry.last_opened_at).is_none()
    {
        return Err(ApiError::bad_request(
            "작품 라이브러리 날짜 형식이 ISO-8601이 아니에요.",
        ));
    }
    Ok(())
}

fn put_library(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_library_user(ctx)?;
    if req.body.len() > MAX_LIBRARY_SYNC_BYTES {
        return Err(ApiError::new(
            413,
            json!({ "error": "Payload Too Large", "message": "동기화할 작품 목록이 너무 큽니다." }),
        ));
    }
    let body: SyncLibraryBody = serde_json::from_slice(&req.body).map_err(|_| {
        ApiError::bad_request("작품 라이브러리 동기화 요청 형식이 올바르지 않아요.")
    })?;
    if body.projects.len() > MAX_LIBRARY_ENTRIES || body.deleted_ids.len() > MAX_LIBRARY_ENTRIES {
        return Err(ApiError::bad_request(
            "작품 라이브러리 항목은 최대 5,000개까지 동기화할 수 있어요.",
        ));
    }
    for entry in &body.projects {
        validate_library_entry(entry)?;
    }
    for del in &body.deleted_ids {
        if del.is_empty() || del.len() > 200 {
            return Err(ApiError::bad_request(
                "삭제할 작품 식별자가 올바르지 않아요.",
            ));
        }
    }
    let merged = storage
        .sync_project_library(uid, body.projects, body.deleted_ids)
        .map_err(map_graph_err)?;
    Ok(HttpResponse::json(200, &library_dto(merged)))
}
fn require_graph_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn is_studio_entity_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > 160 || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
}

fn require_idempotency_key(req: &HttpRequest) -> Result<String, ApiError> {
    let key = req
        .single_header("idempotency-key")
        .map(str::trim)
        .unwrap_or("");
    if key.len() < 8 || key.len() > 240 {
        return Err(ApiError::new(
            400,
            json!({
                "code": "studio_idempotency_key_required",
                "message": "Idempotency-Key must contain 8 to 240 characters.",
            }),
        ));
    }
    Ok(key.to_string())
}

fn parse_if_match(req: &HttpRequest) -> Result<String, ApiError> {
    let raw = req.single_header("if-match").map(str::trim).unwrap_or("");
    if raw.is_empty() {
        return Err(ApiError::new(
            428,
            json!({
                "code": "studio_if_match_required",
                "message": "If-Match must identify the current artifact head revision.",
            }),
        ));
    }
    if raw == "*" || raw.starts_with("W/") || raw.contains(',') {
        return Err(ApiError::new(
            400,
            json!({
                "code": "studio_if_match_invalid",
                "message": "A single strong revision identifier is required.",
            }),
        ));
    }
    let has_quote = raw.starts_with('"') || raw.ends_with('"');
    let unquoted = if has_quote {
        if !(raw.starts_with('"') && raw.ends_with('"') && raw.len() >= 3) {
            return Err(ApiError::new(
                400,
                json!({
                    "code": "studio_if_match_invalid",
                    "message": "If-Match quotes must be balanced.",
                }),
            ));
        }
        &raw[1..raw.len() - 1]
    } else {
        raw
    };
    if !is_studio_entity_id(unquoted) {
        return Err(ApiError::new(
            400,
            json!({
                "code": "studio_if_match_invalid",
                "message": "If-Match is not a valid Studio revision identifier.",
            }),
        ));
    }
    Ok(unquoted.to_string())
}
fn map_graph_err(err: StorageError) -> ApiError {
    match err {
        StorageError::NotFound(target) => ApiError::new(
            404,
            json!({ "code": "studio_project_not_found", "target": target }),
        ),
        StorageError::Forbidden(code) => {
            ApiError::new(403, json!({ "code": code, "operation": "access" }))
        }
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::PreconditionFailed { code, message } => {
            ApiError::new(412, json!({ "code": code, "message": message }))
        }
        StorageError::Unprocessable { code, message } => {
            ApiError::new(422, json!({ "code": code, "causeCode": message }))
        }
        StorageError::BadRequest(msg) => ApiError::bad_request(&msg),
        StorageError::Unavailable(msg) => {
            ApiError::new(503, json!({ "code": "unavailable", "message": msg }))
        }
    }
}

fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("invalid JSON body"))
}

fn private_no_store(status: u16, val: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, val);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}
fn handle_graph(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let sub = req.path.trim_start_matches("/api/studio-project-graph");
    let segs: Vec<&str> = sub.split('/').filter(|s| !s.is_empty()).collect();
    let actor = require_graph_user(ctx)?;

    match (&req.method, segs.as_slice()) {
        (HttpMethod::Post, ["projects"]) => {
            let key = require_idempotency_key(req)?;
            let body = parse_json_body(req)?;
            let out = storage
                .create_project_graph(actor, &key, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Post, ["projects", project_id, "artifacts"]) => {
            let key = require_idempotency_key(req)?;
            let body = parse_json_body(req)?;
            let out = storage
                .create_artifact(actor, project_id, &key, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Get, ["projects", project_id]) => {
            let out = storage
                .get_project_graph(actor, project_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Get, ["works", work_id, "project"]) => {
            let out = storage
                .get_project_by_work(actor, work_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["projects", project_id, "blobs"]) => {
            let body = parse_json_body(req)?;
            let out = storage
                .register_blob(actor, project_id, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Get, ["artifacts", artifact_id, "revisions"]) => {
            let revs = storage
                .list_revisions(actor, artifact_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &json!(revs))))
        }
        (HttpMethod::Post, ["artifacts", artifact_id, "revisions"]) => {
            let expected_head = parse_if_match(req)?;
            let key = require_idempotency_key(req)?;
            let body = parse_json_body(req)?;
            let out = storage
                .commit_revision(actor, artifact_id, &expected_head, &key, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Get, ["artifacts", artifact_id, "conflicts"]) => {
            let base = req
                .query_first("baseRevisionId")
                .ok_or_else(|| ApiError::bad_request("baseRevisionId is required"))?;
            let current = req
                .query_first("currentRevisionId")
                .ok_or_else(|| ApiError::bad_request("currentRevisionId is required"))?;
            let out = storage
                .get_revision_conflict(actor, artifact_id, base, current)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["artifacts", artifact_id, "conflict-copies"]) => {
            let key = require_idempotency_key(req)?;
            let body = parse_json_body(req)?;
            let out = storage
                .create_conflict_copy(actor, artifact_id, &key, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Post, ["artifacts", artifact_id, "revisions", rev_id, "restore"]) => {
            let expected_head = parse_if_match(req)?;
            let key = require_idempotency_key(req)?;
            let body = parse_json_body(req)?;
            let out = storage
                .restore_revision(actor, artifact_id, rev_id, &expected_head, &key, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Get, ["artifacts", artifact_id, "reviews"]) => {
            let out = storage
                .list_reviews(actor, artifact_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &json!(out))))
        }
        (HttpMethod::Post, ["artifacts", artifact_id, "reviews"]) => {
            let body = parse_json_body(req)?;
            let out = storage
                .create_review(actor, artifact_id, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Get, ["reviews", review_id]) => {
            let out = storage
                .get_review(actor, review_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["reviews", review_id, "decision"]) => {
            let body = parse_json_body(req)?;
            let status = body
                .get("status")
                .and_then(Value::as_str)
                .filter(|s| {
                    matches!(
                        *s,
                        "changes-requested" | "approved" | "rejected" | "cancelled"
                    )
                })
                .ok_or_else(|| ApiError::bad_request("invalid review status"))?;
            let out = storage
                .decide_review(actor, review_id, status)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["reviews", review_id, "reviewers"]) => {
            let body = parse_json_body(req)?;
            let reviewers: Vec<String> = body
                .get("reviewerIds")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .filter(|v: &Vec<String>| !v.is_empty())
                .ok_or_else(|| ApiError::bad_request("reviewerIds is required"))?;
            let out = storage
                .assign_reviewers(actor, review_id, reviewers)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["reviews", review_id, "comments"]) => {
            let body = parse_json_body(req)?;
            let out = storage
                .create_review_comment(actor, review_id, &body)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(201, &out)))
        }
        (HttpMethod::Post, ["review-comments", comment_id, "resolve"]) => {
            let body = parse_json_body(req)?;
            let res_rev = body
                .get("resolutionRevisionId")
                .and_then(Value::as_str)
                .filter(|s| is_studio_entity_id(s))
                .ok_or_else(|| ApiError::bad_request("resolutionRevisionId is required"))?;
            let status = body
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("resolved");
            if !matches!(status, "resolved" | "dismissed") {
                return Err(ApiError::bad_request("invalid comment status"));
            }
            let out = storage
                .resolve_review_comment(actor, comment_id, res_rev, status)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        (HttpMethod::Post, ["review-comments", comment_id, "reopen"]) => {
            let out = storage
                .reopen_review_comment(actor, comment_id)
                .map_err(map_graph_err)?;
            Ok(Some(private_no_store(200, &out)))
        }
        _ => Ok(None),
    }
}
