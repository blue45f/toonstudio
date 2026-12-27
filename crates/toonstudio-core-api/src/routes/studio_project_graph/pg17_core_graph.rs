#![forbid(unsafe_code)]
//! `studio-project-graph` 핵심 18개 라우트(`projects`, `works/:id/project`, `artifacts`, `blobs`,
//! `revisions`, `conflicts`, `conflict-copies`, `restore`, `reviews`, `decision`, `reviewers`,
//! `comments`, `review-comments/:id/resolve|reopen`) PG17 직접 R/W 핸들러.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, require_idempotency_key_no_store,
    require_pg17_actor, with_no_store_err,
};
use super::{canonical_sha256, err_code, is_read_method, is_sha256_hex, require_entity_id};
use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::access_and_core::{
    self as pg_core, CreateArtifactInput, CreateProjectInput, StudioBlobRef,
};
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::studio_project_graph::core_graph_reviews::{
    self as pg_core_reviews, CreateCommentCheckedInput, CreateReviewCheckedInput,
    PolicyExpectation, ResolveCommentInput,
};
use crate::pg_rw::studio_project_graph::core_graph_routes::{
    self as pg_core_routes, CommitRevisionCheckedInput, CreateConflictCopyInput,
    RegisterProjectBlobInput, RestoreRevisionInput,
};
use crate::pg_rw::studio_project_graph::reviews_and_policy as pg_reviews;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Post, ["projects"]) => create_project(pool, req, ctx).map(Some),
        (m, ["projects", _]) if is_read_method(m) => get_project(pool, ctx, sub_o[1]).map(Some),
        (m, ["works", _, "project"]) if is_read_method(m) => {
            get_project_by_work(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["projects", _, "artifacts"]) => {
            create_artifact(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["projects", _, "blobs"]) => {
            register_blob(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["artifacts", _, "revisions"]) if is_read_method(m) => {
            list_revisions(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "revisions"]) => {
            commit_revision(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["artifacts", _, "conflicts"]) if is_read_method(m) => {
            get_conflict(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "conflict-copies"]) => {
            create_conflict_copy(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "revisions", _, "restore"]) => {
            restore_revision(pool, req, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (m, ["artifacts", _, "reviews"]) if is_read_method(m) => {
            list_reviews(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "reviews"]) => {
            create_review(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["reviews", _]) if is_read_method(m) => get_review(pool, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["reviews", _, "decision"]) => {
            decide_review(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["reviews", _, "reviewers"]) => {
            assign_reviewers(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["reviews", _, "comments"]) => {
            create_comment(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["review-comments", _, "resolve"]) => {
            resolve_comment(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["review-comments", _, "reopen"]) => {
            reopen_comment(pool, ctx, sub_o[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn map_core_err(err: PgRwError) -> ApiError {
    if let PgRwError::Conflict {
        code: Some(ref code),
        ref message,
        ref details,
    } = err
    {
        let status = match code.as_str() {
            "studio_blob_not_ready" | "studio_compatibility_approval_required" => Some(412),
            "studio_review_policy_forbidden" => Some(403),
            "studio_invariant_violation"
            | "artifact_scope_invalid"
            | "scope_outside_artifact"
            | "head_parent_missing"
            | "approval_snapshot_stale"
            | "compatibility_report_scope_mismatch"
            | "restore_target_is_head"
            | "release_restore_requires_source_revision"
            | "review_revision_kind"
            | "reviewer_access_missing"
            | "review_anchor_mismatch"
            | "review_anchor_scope_mismatch"
            | "review_already_decided"
            | "review_source_anchor_mismatch"
            | "review_pen_strokes_mismatch"
            | "assignee_edit_access_missing"
            | "required_review_comments_open"
            | "review_resolution_source_mismatch"
            | "review_comment_already_resolved"
            | "review_resolution_revision_kind" => Some(422),
            _ => None,
        };
        if let Some(st) = status {
            let mut body = json!({
                "statusCode": st,
                "error": if st == 412 { "Precondition Failed" } else if st == 403 { "Forbidden" } else { "Unprocessable Entity" },
                "code": code,
                "message": message,
            });
            if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details.clone())
            {
                map.extend(extra);
            }
            return with_no_store_err(ApiError::new(st, body));
        }
    }
    map_pg_err(err)
}

fn parse_if_match_no_store(req: &HttpRequest) -> Result<String, ApiError> {
    let raw = req.single_header("if-match").map(str::trim).unwrap_or("");
    if raw.is_empty() {
        return Err(with_no_store_err(err_code(
            428,
            "studio_if_match_required",
            "If-Match 헤더에 현재 아티팩트 헤드 리비전이 필요해요.",
        )));
    }
    if raw == "*" || raw.starts_with("W/") || raw.contains(',') {
        return Err(with_no_store_err(err_code(
            400,
            "studio_if_match_invalid",
            "단일 강한 리비전 식별자만 허용해요.",
        )));
    }
    let quoted = raw.starts_with('"') || raw.ends_with('"');
    let unquoted = if quoted {
        if !(raw.starts_with('"') && raw.ends_with('"') && raw.len() >= 3) {
            return Err(with_no_store_err(err_code(
                400,
                "studio_if_match_invalid",
                "If-Match 따옴표가 맞지 않아요.",
            )));
        }
        &raw[1..raw.len() - 1]
    } else {
        raw
    };
    require_entity_id(unquoted, "If-Match")
        .map(str::to_string)
        .map_err(|_| {
            with_no_store_err(err_code(
                400,
                "studio_if_match_invalid",
                "If-Match 리비전 식별자가 올바르지 않아요.",
            ))
        })
}

fn req_id(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    let raw = obj.get(key).and_then(Value::as_str).unwrap_or("");
    require_entity_id(raw, key)
        .map(str::to_string)
        .map_err(with_no_store_err)
}

fn opt_id(obj: &Map<String, Value>, key: &str) -> Result<Option<String>, ApiError> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), key)
            .map(|s| Some(s.to_string()))
            .map_err(with_no_store_err),
    }
}

fn req_sha256(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .map(str::to_string)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{key} SHA-256 오류"))))
}

fn req_iso(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|s| parse_iso8601_ms(s).is_some())
        .map(str::to_string)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{key} ISO-8601 오류"))))
}

fn parse_blob_refs(val: Option<&Value>) -> Result<Vec<StudioBlobRef>, ApiError> {
    let Some(v) = val else { return Ok(Vec::new()) };
    let arr = v
        .as_array()
        .filter(|a| a.len() <= 256)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("blobRefs 배열 오류")))?;
    let mut seen = BTreeSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let o = item
            .as_object()
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("blobRefs 항목 오류")))?;
        let sha = req_sha256(o, "sha256")?;
        let role = o
            .get("role")
            .and_then(Value::as_str)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("blobRefs.role 오류")))?
            .to_string();
        let ord_u64 = o
            .get("ordinal")
            .and_then(Value::as_u64)
            .filter(|&n| n <= 1_000_000)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("blobRefs.ordinal 오류")))?;
        let ordinal = i32::try_from(ord_u64)
            .map_err(|_| with_no_store_err(ApiError::bad_request("blobRefs.ordinal 범위 오류")))?;
        if !seen.insert(format!("{role}:{ordinal}:{sha}")) {
            return Err(with_no_store_err(ApiError::bad_request("중복된 blobRefs 항목이에요.")));
        }
        out.push(StudioBlobRef { sha256: sha, role, ordinal });
    }
    Ok(out)
}

fn parse_id_vec(val: Option<&Value>, label: &str, min_len: usize, max_len: usize) -> Result<Vec<String>, ApiError> {
    let arr = val
        .and_then(Value::as_array)
        .filter(|a| a.len() >= min_len && a.len() <= max_len)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{label} 배열 오류"))))?;
    let mut seen = BTreeSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = require_entity_id(item.as_str().unwrap_or(""), label)
            .map_err(with_no_store_err)?
            .to_string();
        if !seen.insert(s.clone()) {
            return Err(with_no_store_err(ApiError::bad_request(&format!("{label} 중복"))));
        }
        out.push(s);
    }
    Ok(out)
}

fn create_project(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let project_id = req_id(&body, "projectId")?;
    let work_id = req_id(&body, "workId")?;
    let workspace_id = req_id(&body, "workspaceId")?;
    let art = body.get("artifact").and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("artifact 객체가 필요해요.")))?;
    let rev = body.get("initialRevision").and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("initialRevision 객체가 필요해요.")))?;
    let scope = art.get("scope").cloned().unwrap_or(Value::Null);
    if scope.get("projectId").and_then(Value::as_str) != Some(project_id.as_str()) {
        return Err(with_no_store_err(ApiError::bad_request("artifact.scope.projectId가 일치해야 해요.")));
    }
    let res = pg_core::create_project(pool, &actor.id, CreateProjectInput {
        project_id,
        work_id,
        artifact_id: req_id(art, "id")?,
        artifact_kind: art.get("kind").and_then(Value::as_str).unwrap_or("").to_string(),
        artifact_title: art.get("title").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        artifact_scope: scope,
        workspace_id,
        initial_revision_id: req_id(rev, "id")?,
        root_graph_hash: req_sha256(rev, "rootGraphHash")?,
        device_id: req_id(rev, "deviceId")?,
        created_at: req_iso(rev, "createdAt")?,
        message: rev.get("message").and_then(Value::as_str).map(|s| s.trim().to_string()),
        blob_refs: parse_blob_refs(rev.get("blobRefs"))?,
        idempotency_key_hash: sha256_hex(key.as_bytes()),
        request_hash: canonical_sha256(&Value::Object(body)),
    })
    .map_err(map_core_err)?;
    let mut out = res.response;
    if let Some(o) = out.as_object_mut() {
        o.insert("replayed".into(), json!(res.replayed));
    }
    Ok(no_store_json(201, &out))
}

fn get_project(pool: &PgRwPool, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let pid = require_entity_id(raw_pid, "projectId").map_err(with_no_store_err)?;
    let proj = pg_core::get_project(pool, &actor.id, pid).map_err(map_core_err)?;
    Ok(no_store_json(200, &serde_json::to_value(proj).unwrap_or(Value::Null)))
}

fn get_project_by_work(pool: &PgRwPool, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let proj = pg_core_routes::get_project_by_work(pool, &actor.id, wid).map_err(map_core_err)?;
    Ok(no_store_json(200, &serde_json::to_value(proj).unwrap_or(Value::Null)))
}

fn create_artifact(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let pid = require_entity_id(raw_pid, "projectId").map_err(with_no_store_err)?;
    let key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let art = body.get("artifact").and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("artifact 객체가 필요해요.")))?;
    let rev = body.get("initialRevision").and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("initialRevision 객체가 필요해요.")))?;
    let res = pg_core::create_artifact(pool, &actor.id, CreateArtifactInput {
        project_id: pid.to_string(),
        artifact_id: req_id(art, "id")?,
        artifact_kind: art.get("kind").and_then(Value::as_str).unwrap_or("").to_string(),
        artifact_title: art.get("title").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        artifact_scope: art.get("scope").cloned().unwrap_or(Value::Null),
        workspace_id: req_id(&body, "workspaceId")?,
        initial_revision_id: req_id(rev, "id")?,
        root_graph_hash: req_sha256(rev, "rootGraphHash")?,
        device_id: req_id(rev, "deviceId")?,
        created_at: req_iso(rev, "createdAt")?,
        message: rev.get("message").and_then(Value::as_str).map(|s| s.trim().to_string()),
        blob_refs: parse_blob_refs(rev.get("blobRefs"))?,
        idempotency_key_hash: sha256_hex(key.as_bytes()),
        request_hash: canonical_sha256(&json!({ "projectId": pid, "input": Value::Object(body) })),
    })
    .map_err(map_core_err)?;
    let mut out = res.response;
    if let Some(o) = out.as_object_mut() {
        o.insert("replayed".into(), json!(res.replayed));
    }
    Ok(no_store_json(201, &out))
}

fn register_blob(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let pid = require_entity_id(raw_pid, "projectId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let size = i64::try_from(
        body.get("size").and_then(Value::as_u64)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("size 오류")))?,
    ).map_err(|_| with_no_store_err(ApiError::bad_request("size 범위 오류")))?;
    let encryption_metadata = match body.get("encryptionMetadata") {
        None | Some(Value::Null) => None,
        Some(v @ Value::Object(_)) => Some(v.clone()),
        _ => return Err(with_no_store_err(ApiError::bad_request("encryptionMetadata 오류"))),
    };
    let out = pg_core_routes::register_blob_for_project(pool, &actor.id, RegisterProjectBlobInput {
        project_id: pid.to_string(),
        hash: req_sha256(&body, "hash")?,
        size,
        media_type: body.get("mediaType").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        object_key: body.get("objectKey").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        encryption_metadata,
    }).map_err(map_core_err)?;
    Ok(no_store_json(201, &json!({
        "hash": out.hash,
        "malwareStatus": out.malware_status,
        "formatStatus": out.format_status,
        "existing": out.existing,
    })))
}

fn list_revisions(pool: &PgRwPool, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let revs = pg_core::list_revisions(pool, &actor.id, aid, 200).map_err(map_core_err)?;
    Ok(no_store_json(200, &serde_json::to_value(revs).unwrap_or_else(|_| json!([]))))
}

fn parse_command_block(body: &Map<String, Value>, key_hash: &str, conflict_head: Option<&str>) -> Result<(String, String, Value, String, String, Value), ApiError> {
    let cmd = body.get("command").and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("command 객체가 필요해요.")))?;
    let cmd_id = req_id(cmd, "id")?;
    let cmd_type = cmd.get("type").and_then(Value::as_str).unwrap_or("").to_string();
    let scope = cmd.get("scope").cloned().filter(Value::is_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("command.scope 오류")))?;
    let payload_hash = req_sha256(cmd, "payloadHash")?;
    let issued_at = req_iso(cmd, "issuedAt")?;
    let mut rec = Map::new();
    rec.insert("commandId".into(), json!(cmd_id));
    rec.insert("type".into(), json!(cmd_type));
    rec.insert("idempotencyKeyHash".into(), json!(key_hash));
    if let Some(seed) = cmd.get("deterministicSeed") {
        rec.insert("deterministicSeed".into(), seed.clone());
    }
    rec.insert("payload".into(), cmd.get("payload").cloned().unwrap_or(Value::Null));
    rec.insert("patches".into(), cmd.get("patches").cloned().unwrap_or_else(|| json!([])));
    rec.insert("inversePatches".into(), cmd.get("inversePatches").cloned().unwrap_or_else(|| json!([])));
    rec.insert("invalidations".into(), cmd.get("invalidations").cloned().unwrap_or_else(|| json!([])));
    if let Some(ch) = conflict_head {
        rec.insert("conflictCopy".into(), json!(true));
        rec.insert("conflictedHeadRevisionId".into(), json!(ch));
    }
    Ok((cmd_id, cmd_type, scope, payload_hash, issued_at, Value::Object(rec)))
}

fn commit_revision(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let exp_head = parse_if_match_no_store(req)?;
    let key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let key_hash = sha256_hex(key.as_bytes());
    let req_hash = canonical_sha256(&json!({ "artifactId": aid, "expectedHeadRevisionId": exp_head, "input": Value::Object(body.clone()) }));
    let op_range = match body.get("operationRange") {
        None => None,
        Some(v) => {
            let o = v.as_object().ok_or_else(|| with_no_store_err(ApiError::bad_request("operationRange 오류")))?;
            let first = o.get("first").and_then(Value::as_i64).filter(|&n| n >= 1)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("operationRange.first 오류")))?;
            let last = o.get("last").and_then(Value::as_i64).filter(|&n| n >= first)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("operationRange.last 오류")))?;
            Some((first, last))
        }
    };
    let (cmd_id, cmd_type, cmd_scope, payload_hash, issued_at, op_rec) = parse_command_block(&body, &key_hash, None)?;
    let res = pg_core_routes::commit_revision_checked(pool, &actor.id, CommitRevisionCheckedInput {
        artifact_id: aid.to_string(),
        expected_head_revision_id: exp_head,
        revision_id: req_id(&body, "revisionId")?,
        revision_kind: body.get("kind").and_then(Value::as_str).unwrap_or("").to_string(),
        parent_ids: parse_id_vec(body.get("parentIds"), "parentIds", 0, 16)?,
        root_graph_hash: req_sha256(&body, "rootGraphHash")?,
        operation_range: op_range,
        blob_refs: parse_blob_refs(body.get("blobRefs"))?,
        device_id: req_id(&body, "deviceId")?,
        created_at: req_iso(&body, "createdAt")?,
        message: body.get("message").and_then(Value::as_str).map(|s| s.trim().to_string()),
        compatibility_report_id: opt_id(&body, "compatibilityReportId")?,
        provenance_manifest_id: opt_id(&body, "provenanceManifestId")?,
        command_id: cmd_id,
        command_type: cmd_type,
        command_scope: cmd_scope,
        payload_hash,
        issued_at,
        operation_record: op_rec,
        idempotency_key_hash: key_hash,
        request_hash: req_hash,
    }).map_err(map_core_err)?;
    let mut out = res.response;
    if let Some(o) = out.as_object_mut() { o.insert("replayed".into(), json!(res.replayed)); }
    Ok(no_store_json(201, &out))
}

fn get_conflict(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let base = require_entity_id(req.query_first("baseRevisionId").unwrap_or(""), "baseRevisionId").map_err(with_no_store_err)?;
    let cur = require_entity_id(req.query_first("currentRevisionId").unwrap_or(""), "currentRevisionId").map_err(with_no_store_err)?;
    let out = pg_core_routes::get_revision_conflict(pool, &actor.id, aid, base, cur).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}

fn create_conflict_copy(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let conflicted_head = req_id(&body, "conflictedHeadRevisionId")?;
    let key_hash = sha256_hex(key.as_bytes());
    let req_hash = canonical_sha256(&json!({ "artifactId": aid, "input": Value::Object(body.clone()) }));
    let (cmd_id, cmd_type, cmd_scope, payload_hash, issued_at, op_rec) = parse_command_block(&body, &key_hash, Some(&conflicted_head))?;
    let res = pg_core_routes::create_conflict_copy(pool, &actor.id, CreateConflictCopyInput {
        artifact_id: aid.to_string(),
        conflicted_head_revision_id: conflicted_head,
        revision_id: req_id(&body, "revisionId")?,
        revision_kind: body.get("kind").and_then(Value::as_str).unwrap_or("").to_string(),
        parent_ids: parse_id_vec(body.get("parentIds"), "parentIds", 0, 16)?,
        root_graph_hash: req_sha256(&body, "rootGraphHash")?,
        blob_refs: parse_blob_refs(body.get("blobRefs"))?,
        device_id: req_id(&body, "deviceId")?,
        created_at: req_iso(&body, "createdAt")?,
        message: body.get("message").and_then(Value::as_str).map(|s| s.trim().to_string()),
        compatibility_report_id: opt_id(&body, "compatibilityReportId")?,
        provenance_manifest_id: opt_id(&body, "provenanceManifestId")?,
        command_id: cmd_id,
        command_type: cmd_type,
        command_scope: cmd_scope,
        payload_hash,
        issued_at,
        operation_record: op_rec,
        idempotency_key_hash: key_hash,
        request_hash: req_hash,
    }).map_err(map_core_err)?;
    let mut out = res.response;
    if let Some(o) = out.as_object_mut() { o.insert("replayed".into(), json!(res.replayed)); }
    Ok(no_store_json(201, &out))
}

fn restore_revision(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_aid: &str, raw_tid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let tid = require_entity_id(raw_tid, "revisionId").map_err(with_no_store_err)?;
    let exp_head = parse_if_match_no_store(req)?;
    let key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let key_hash = sha256_hex(key.as_bytes());
    let req_hash = canonical_sha256(&json!({ "artifactId": aid, "targetRevisionId": tid, "expectedHeadRevisionId": exp_head, "input": Value::Object(body.clone()) }));
    let res = pg_core_routes::restore_revision(pool, &actor.id, RestoreRevisionInput {
        artifact_id: aid.to_string(),
        target_revision_id: tid.to_string(),
        expected_head_revision_id: exp_head,
        revision_id: req_id(&body, "revisionId")?,
        command_id: req_id(&body, "commandId")?,
        device_id: req_id(&body, "deviceId")?,
        created_at: req_iso(&body, "createdAt")?,
        message: body.get("message").and_then(Value::as_str).map(|s| s.trim().to_string()),
        payload_hash: canonical_sha256(&json!({ "targetRevisionId": tid })),
        idempotency_key_hash: key_hash,
        request_hash: req_hash,
    }).map_err(map_core_err)?;
    let mut out = res.response;
    if let Some(o) = out.as_object_mut() { o.insert("replayed".into(), json!(res.replayed)); }
    Ok(no_store_json(201, &out))
}

fn list_reviews(pool: &PgRwPool, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let rows = pg_reviews::list_reviews(pool, &actor.id, aid, 200).map_err(map_core_err)?;
    Ok(no_store_json(200, &serde_json::to_value(rows).unwrap_or_else(|_| json!([]))))
}

fn create_review(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_aid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let out = pg_core_reviews::create_review_checked(pool, &actor.id, CreateReviewCheckedInput {
        id: req_id(&body, "id")?,
        artifact_id: aid.to_string(),
        revision_id: req_id(&body, "revisionId")?,
        title: body.get("title").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        reviewer_ids: parse_id_vec(body.get("reviewerIds"), "reviewerIds", 1, 64)?,
    }).map_err(map_core_err)?;
    Ok(no_store_json(201, &out))
}

fn get_review(pool: &PgRwPool, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let out = pg_core_reviews::get_review_detail(pool, &actor.id, rid).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}

fn decide_review(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let status = body.get("status").and_then(Value::as_str)
        .filter(|s| matches!(*s, "changes-requested" | "approved" | "rejected" | "cancelled"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("status 값이 올바르지 않아요.")))?;
    let policy_expectation = match body.get("policyExpectation") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let o = v.as_object().ok_or_else(|| with_no_store_err(ApiError::bad_request("policyExpectation 오류")))?;
            let pv = o.get("policyVersion").and_then(Value::as_i64).and_then(|n| i32::try_from(n).ok()).filter(|&n| n >= 1)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("policyVersion 오류")))?;
            let sv = o.get("stateVersion").and_then(Value::as_i64).and_then(|n| i32::try_from(n).ok()).filter(|&n| n >= 1)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("stateVersion 오류")))?;
            Some(PolicyExpectation {
                review_id: req_id(o, "reviewId")?,
                artifact_id: req_id(o, "artifactId")?,
                revision_id: req_id(o, "revisionId")?,
                root_graph_hash: req_sha256(o, "rootGraphHash")?,
                policy_version: pv,
                state_version: sv,
            })
        }
    };
    let out = pg_core_reviews::decide_review_with_guards(pool, &actor.id, rid, status, policy_expectation).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}

fn assign_reviewers(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let reviewer_ids = parse_id_vec(body.get("reviewerIds"), "reviewerIds", 1, 64)?;
    let out = pg_core_reviews::assign_reviewers(pool, &actor.id, rid, reviewer_ids).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}

fn create_comment(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let anchor = body.get("anchor").cloned().filter(Value::is_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("anchor 객체가 필요해요.")))?;
    let strokes = body.get("strokes").cloned().unwrap_or_else(|| json!([]));
    let due_at = match body.get("dueAt") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let s = v.as_str().filter(|s| parse_iso8601_ms(s).is_some())
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("dueAt ISO-8601 오류")))?;
            Some(s.to_string())
        }
    };
    let assignee_ids = match body.get("assigneeIds") {
        None => Vec::new(),
        Some(v) => parse_id_vec(Some(v), "assigneeIds", 0, 64)?,
    };
    let out = pg_core_reviews::create_review_comment_checked(pool, &actor.id, CreateCommentCheckedInput {
        id: req_id(&body, "id")?,
        review_id: rid.to_string(),
        anchor,
        body: body.get("body").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        severity: body.get("severity").and_then(Value::as_str).unwrap_or("").to_string(),
        due_at,
        strokes,
        assignee_ids,
    }).map_err(map_core_err)?;
    Ok(no_store_json(201, &out))
}

fn parse_capture_pin(val: &Value) -> Result<CaptureSubjectPin, ApiError> {
    let o = val.as_object().ok_or_else(|| with_no_store_err(ApiError::bad_request("resolutionSourceRef 오류")))?;
    if o.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(with_no_store_err(ApiError::bad_request("resolutionSourceRef.schemaVersion 오류")));
    }
    Ok(CaptureSubjectPin {
        schema_version: 1,
        work_id: req_id(o, "workId")?,
        project_id: req_id(o, "projectId")?,
        artifact_id: req_id(o, "artifactId")?,
        review_id: req_id(o, "reviewId")?,
        revision_id: req_id(o, "revisionId")?,
        root_graph_hash: req_sha256(o, "rootGraphHash")?,
    })
}

fn resolve_comment(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, raw_cid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let cid = require_entity_id(raw_cid, "commentId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let status = body.get("status").and_then(Value::as_str).unwrap_or("resolved");
    if status != "resolved" && status != "dismissed" {
        return Err(with_no_store_err(ApiError::bad_request("status 값이 올바르지 않아요.")));
    }
    let src_ref = match body.get("resolutionSourceRef") {
        None | Some(Value::Null) => None,
        Some(v) => Some(parse_capture_pin(v)?),
    };
    let out = pg_core_reviews::resolve_review_comment_by_id(pool, &actor.id, ResolveCommentInput {
        comment_id: cid.to_string(),
        resolution_revision_id: req_id(&body, "resolutionRevisionId")?,
        status: status.to_string(),
        resolution_source_ref: src_ref,
    }).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}

fn reopen_comment(pool: &PgRwPool, ctx: &RequestContext, raw_cid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let cid = require_entity_id(raw_cid, "commentId").map_err(with_no_store_err)?;
    let out = pg_core_reviews::reopen_review_comment_by_id(pool, &actor.id, cid).map_err(map_core_err)?;
    Ok(no_store_json(200, &out))
}
