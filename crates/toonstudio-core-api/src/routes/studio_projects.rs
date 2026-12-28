//! `studio-project-library` 및 `studio-project-graph` 모듈 핸들러.

use serde::Deserialize;
use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_library as pg_library;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::{StorageError, StudioProjectLibraryEntry};

const MAX_LIBRARY_ENTRIES: usize = pg_library::STUDIO_PROJECT_LIBRARY_MAX_ENTRIES;
const MAX_LIBRARY_SYNC_BYTES: usize = pg_library::MAX_SYNC_PAYLOAD_BYTES;

pub fn matches_library_path(req: &HttpRequest) -> bool {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Put) {
        return false;
    }
    req.normalized_lower_path.trim_end_matches('/') == "/api/studio-project-library"
}

pub fn handle_library_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_library_path(req) {
        return Ok(None);
    }
    if !state.uses_pg17_direct("studio-project-library") {
        if state.config.is_pg17_domain_enabled("studio-project-library") {
            return Err(database_unavailable_503("studio-project-library"));
        }
        return handle(req, ctx, state.storage.as_ref());
    }
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(database_unavailable_503("studio-project-library"));
    };
    match req.method {
        HttpMethod::Get => get_library_pg(ctx, pool).map(Some),
        HttpMethod::Put => put_library_pg(req, ctx, pool).map(Some),
        _ => Ok(None),
    }
}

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

fn require_library_user_pg(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|id| !id.is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn library_dto_pg(projects: Vec<StudioProjectLibraryEntry>) -> Value {
    let mut best_ms: Option<i64> = None;
    let mut best_iso: Option<String> = None;
    for entry in &projects {
        if let Some(ms) = pg_library::parse_iso8601_offset_ms(&entry.updated_at)
            .or_else(|| parse_iso8601_ms(&entry.updated_at))
        {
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

fn parse_put_body_pg(req: &HttpRequest) -> Result<SyncLibraryBody, ApiError> {
    if req.body.len() > MAX_LIBRARY_SYNC_BYTES {
        return Err(ApiError::new(
            413,
            json!({ "error": "Payload Too Large", "message": "동기화할 작품 목록이 너무 큽니다." }),
        ));
    }
    let body: SyncLibraryBody = serde_json::from_slice(&req.body).map_err(|_| {
        ApiError::bad_request("작품 라이브러리 동기화 요청 형식이 올바르지 않아요.")
    })?;
    pg_library::validate_sync_request(&body.projects, &body.deleted_ids).map_err(map_pg_rw_error)?;
    Ok(body)
}

fn get_library_pg(ctx: &RequestContext, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    let uid = require_library_user_pg(ctx)?;
    let list = pg_library::get_library(pool, uid).map_err(map_pg_rw_error)?;
    Ok(private_no_store(200, &library_dto_pg(list)))
}

fn put_library_pg(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let uid = require_library_user_pg(ctx)?;
    let body = parse_put_body_pg(req)?;
    let merged = pg_library::sync_library(pool, uid, body.projects, body.deleted_ids)
        .map_err(map_pg_rw_error)?;
    Ok(private_no_store(200, &library_dto_pg(merged)))
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(msg) => ApiError::unauthorized(None, &msg),
        PgRwError::Forbidden(msg) => ApiError::forbidden(&msg),
        PgRwError::NotFound(msg) => ApiError::not_found(&msg),
        PgRwError::BadRequest(msg) => ApiError::bad_request(&msg),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(msg) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "RATE_LIMITED",
                "message": msg,
            }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            database_unavailable_503("studio-project-library")
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            database_unavailable_503("studio-project-library")
        }
    }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_studio_project_library_error",
            "kind": kind,
            "message": redacted,
        })
    );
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ServerConfig;
    use crate::http_types::ResponseBody;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::aes_gcm::VerifiedSession;
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::collections::HashMap;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, path: &str, body: Bytes) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers: Vec::new(),
            body,
        }
    }

    fn make_ctx(user_id: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-lib-test".into(),
            auth_user: user_id.map(|uid| VerifiedSession {
                user_id: uid.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn json_of(res: HttpResponse) -> Value {
        let ResponseBody::Bytes(b) = res.body else {
            panic!("expected bytes");
        };
        serde_json::from_slice(&b).unwrap()
    }

    fn entry_payload(created_at: &str) -> Bytes {
        Bytes::from(
            json!({
                "projects": [{
                    "id": "lib-1", "title": "첫 화실", "kind": "webtoon", "status": "active",
                    "statusBeforeTrash": null, "templateId": null, "description": "",
                    "primaryLocale": "ko-KR", "createdAt": created_at,
                    "updatedAt": "2026-10-02T00:00:00.000Z", "lastOpenedAt": "2026-10-02T00:00:00.000Z",
                    "lastOpenedDocumentId": null, "thumbnailUrl": null
                }],
                "deletedIds": []
            })
            .to_string(),
        )
    }

    #[test]
    fn matches_only_get_and_put_library_routes_with_optional_trailing_slash() {
        assert!(matches_library_path(&make_req(HttpMethod::Get, "/api/studio-project-library", Bytes::new())));
        assert!(matches_library_path(&make_req(HttpMethod::Put, "/API/Studio-Project-Library/", Bytes::new())));
        assert!(!matches_library_path(&make_req(HttpMethod::Post, "/api/studio-project-library", Bytes::new())));
        assert!(!matches_library_path(&make_req(HttpMethod::Get, "/api/studio-project-library/extra", Bytes::new())));
        assert!(!matches_library_path(&make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1", Bytes::new())));
    }

    #[test]
    fn enforces_401_auth_413_size_400_validation_and_redacts_pg_errors() {
        assert_eq!(require_library_user_pg(&make_ctx(None)).unwrap_err().status, 401);
        let blank_err = require_library_user_pg(&make_ctx(Some("   "))).unwrap_err();
        assert_eq!(blank_err.status, 401);
        assert_eq!(blank_err.body["message"], "로그인이 필요해요.");

        let huge = Bytes::from(vec![b' '; MAX_LIBRARY_SYNC_BYTES + 1]);
        let too_large = parse_put_body_pg(&make_req(HttpMethod::Put, "/api/studio-project-library", huge))
            .err()
            .expect("payload > 8 MiB must fail");
        assert_eq!(too_large.status, 413);

        let bad_offset = entry_payload("2026-10-01T00:00:00");
        let bad_req = parse_put_body_pg(&make_req(HttpMethod::Put, "/api/studio-project-library", bad_offset))
            .err()
            .expect("missing offset must fail");
        assert_eq!(bad_req.status, 400);

        let unauth = map_pg_rw_error(PgRwError::Unauthorized("로그인이 필요해요.".into()));
        assert_eq!(unauth.status, 401);
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("connect postgres", "://", "u:topSecret@db:5432/app").into()));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(unavail.body["capability"], "studio-project-library");
        assert!(!unavail.body.to_string().contains("topSecret"));

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://u:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 2,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        let get_err = get_library_pg(&make_ctx(Some("user-1")), &pool)
            .err()
            .expect("closed PG port must return 503");
        assert_eq!(get_err.status, 503);
        assert!(!get_err.body.to_string().contains("hiddenPw"));
        let put_err = put_library_pg(
            &make_req(HttpMethod::Put, "/api/studio-project-library", entry_payload("2026-10-01T00:00:00.000Z")),
            &make_ctx(Some("user-1")),
            &pool,
        )
        .err()
        .expect("closed PG port must return 503");
        assert_eq!(put_err.status, 503);
        assert!(!put_err.body.to_string().contains("hiddenPw"));
    }

    #[test]
    fn delegates_to_existing_handle_when_pg17_direct_disabled() {
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:49999".into()),
            _ => None,
        })
        .unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        assert!(!state.uses_pg17_direct("studio-project-library"));

        let unauth = handle_library_with_state(
            &make_req(HttpMethod::Get, "/api/studio-project-library", Bytes::new()),
            &make_ctx(None),
            &state,
        )
        .err()
        .expect("anon request must return 401");
        assert_eq!(unauth.status, 401);

        let put = handle_library_with_state(
            &make_req(HttpMethod::Put, "/api/studio-project-library", entry_payload("2026-10-01T00:00:00.000Z")),
            &make_ctx(Some("user-1")),
            &state,
        )
        .ok()
        .flatten()
        .expect("put response");
        assert_eq!(put.status, 200);
        let got = handle_library_with_state(
            &make_req(HttpMethod::Get, "/api/studio-project-library", Bytes::new()),
            &make_ctx(Some("user-1")),
            &state,
        )
        .ok()
        .flatten()
        .expect("get response");
        assert_eq!(got.status, 200);
        let parsed = json_of(got);
        assert_eq!(parsed["projects"].as_array().map(Vec::len), Some(1));
        assert_eq!(parsed["updatedAt"], "2026-10-02T00:00:00.000Z");

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("studio-project-library".into());
        let no_pool_state = CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        let missing = handle_library_with_state(
            &make_req(HttpMethod::Get, "/api/studio-project-library", Bytes::new()),
            &make_ctx(Some("user-1")),
            &no_pool_state,
        )
        .err()
        .expect("must fail closed 503 when pg_rw absent");
        assert_eq!((missing.status, missing.body["code"].as_str(), missing.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("studio-project-library")));
    }
}
