#![forbid(unsafe_code)]
//! 직무 워크스페이스·제한 편집 정책·검수 완료 영수증 PG17 직접 핸들러.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use super::ledger::StoredScopedWritePolicy;
use super::pg17_shared::{
    clean_json_resp, load_work_access_pg17, map_pg_rw_err, parse_json_no_store, require_actor_403,
    with_no_store_err,
};
use super::review_completion::completion_err;
use super::role_workspace::{
    default_role_workspace_doc, is_role_project_key, validate_role_workspace_doc,
};
use super::scoped_write::{apply_scoped_command, project_scoped_policy};
use super::{is_opaque_id, is_scoped_work_id};
use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator::production_and_workflow as pg_prod;
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn get_role_workspace(
    pool: &PgRwPool,
    project_key: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_role_project_key(project_key) {
        return Err(with_no_store_err(ApiError::bad_request(
            "지원하지 않는 프로젝트 범위예요.",
        )));
    }
    let existing =
        pg_prod::get_role_workspace_preference(pool, actor, project_key).map_err(map_pg_rw_err)?;
    let out = match existing {
        Some(row) => {
            let doc = row
                .get("document")
                .cloned()
                .unwrap_or_else(|| default_role_workspace_doc(None));
            json!({
                "projectKey": project_key,
                "revision": row.get("revision"),
                "document": doc,
                "updatedAt": row.get("updatedAt"),
            })
        }
        None => json!({
            "projectKey": project_key,
            "revision": 0,
            "document": default_role_workspace_doc(None),
            "updatedAt": Value::Null,
        }),
    };
    Ok(clean_json_resp(200, out))
}

pub(super) fn save_role_workspace(
    pool: &PgRwPool,
    project_key: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_role_project_key(project_key) {
        return Err(with_no_store_err(ApiError::bad_request(
            "지원하지 않는 프로젝트 범위예요.",
        )));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = body_obj_checked(
        &parsed,
        &["baseRevision", "document"],
        "직무 설정 저장 형식을 확인해 주세요.",
    )?;
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (0..=i32::MAX as i64).contains(&r))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("baseRevision을 확인해 주세요.")))?
        as i32;
    let doc = validate_role_workspace_doc(
        obj.get("document")
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("document가 필요해요.")))?,
    )
    .map_err(with_no_store_err)?;
    let saved = pg_prod::save_role_workspace_preference(pool, actor, project_key, base_rev, doc.clone())
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "projectKey": project_key,
            "revision": saved.get("revision"),
            "document": doc,
            "updatedAt": saved.get("updatedAt"),
        }),
    ))
}

fn body_obj_checked<'a>(
    parsed: &'a Value,
    allowed: &[&str],
    msg: &str,
) -> Result<&'a serde_json::Map<String, Value>, ApiError> {
    let obj = parsed
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(msg)))?;
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    Ok(obj)
}

fn decode_scoped_policy(row: Option<Value>) -> StoredScopedWritePolicy {
    let Some(val) = row else {
        return StoredScopedWritePolicy::default();
    };
    let ownership: BTreeMap<String, String> = val
        .get("ownership")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    StoredScopedWritePolicy {
        policy_version: val.get("policyVersion").and_then(Value::as_i64).unwrap_or(0),
        targets: val
            .get("targets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default(),
        grants: val
            .get("grants")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default(),
        ownership,
        role_pipeline: val.get("rolePipeline").filter(|v| !v.is_null()).cloned(),
    }
}

pub(super) fn read_scoped_write(
    pool: &PgRwPool,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_scoped_work_id(work_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "작품 식별자 형식이 올바르지 않아요.",
        )));
    }
    let work = load_work_access_pg17(pool, work_id, actor)?
        .filter(|w| w.access.view)
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("이 원고에 접근할 수 없어요.")))?;
    let row = pg_prod::get_scoped_write_policy(pool, actor, work_id).map_err(map_pg_rw_err)?;
    let policy = decode_scoped_policy(row);
    let projected =
        project_scoped_policy(work_id, actor, work.access, &policy, unix_timestamp_ms());
    Ok(clean_json_resp(200, projected))
}

pub(super) fn manage_scoped_write(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_scoped_work_id(work_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "작품 식별자 형식이 올바르지 않아요.",
        )));
    }
    let work = load_work_access_pg17(pool, work_id, actor)?
        .filter(|w| w.access.view)
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("이 원고에 접근할 수 없어요.")))?;
    let parsed = parse_json_no_store(req)?;
    let obj = body_obj_checked(
        &parsed,
        &["mutationId", "expectedPolicyVersion", "command"],
        "제한 편집 명령 형식이 올바르지 않아요.",
    )?;
    let mutation_id = obj
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| s.len() == 36 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("유효한 UUID mutationId가 필요해요.")))?;
    let expected_ver = obj
        .get("expectedPolicyVersion")
        .and_then(Value::as_i64)
        .filter(|&v| (0..=i32::MAX as i64).contains(&v))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request("expectedPolicyVersion을 확인해 주세요."))
        })?;
    let cmd = obj
        .get("command")
        .and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("command 객체가 필요해요.")))?;
    let cmd_type = cmd.get("type").and_then(Value::as_str).unwrap_or("");
    if !work.access.manage_members && cmd_type != "handoff-role-pipeline" {
        return Err(with_no_store_err(ApiError::forbidden(
            "제작 관리자만 편집 범위를 연결할 수 있어요.",
        )));
    }
    let row = pg_prod::get_scoped_write_policy(pool, actor, work_id).map_err(map_pg_rw_err)?;
    let mut policy = decode_scoped_policy(row);
    if policy.policy_version != expected_ver {
        return Err(with_no_store_err(ApiError::conflict(
            "studio_scoped_policy_changed",
            "편집 정책이 변경됐어요. 현재 범위를 확인한 뒤 다시 적용하세요.",
            Some(json!({ "policyVersion": policy.policy_version })),
        )));
    }
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);
    apply_scoped_command(
        &mut policy,
        cmd_type,
        cmd,
        work_id,
        actor,
        work.revision.max(1) as u64,
        &now_iso,
    )
    .map_err(with_no_store_err)?;
    let ownership_val = serde_json::to_value(&policy.ownership).unwrap_or_else(|_| json!({}));
    let saved = pg_prod::save_scoped_write_policy(
        pool,
        actor,
        pg_prod::ScopedWritePolicyInput {
            work_id: work_id.to_string(),
            expected_policy_version: expected_ver as i32,
            targets: Value::Array(policy.targets.clone()),
            grants: Value::Array(policy.grants.clone()),
            ownership: ownership_val,
            role_pipeline: policy.role_pipeline.clone(),
        },
    )
    .map_err(map_pg_rw_err)?;
    let next_ver = saved
        .get("policyVersion")
        .and_then(Value::as_i64)
        .unwrap_or(expected_ver + 1);
    policy.policy_version = next_ver;
    let out = project_scoped_policy(work_id, actor, work.access, &policy, now_ms);
    let req_hash = sha256_hex(parsed.to_string().as_bytes());
    let _ = pg_prod::record_scoped_write_receipt(
        pool,
        actor,
        pg_prod::ScopedWriteReceiptInput {
            work_id: work_id.to_string(),
            kind: "management".to_string(),
            mutation_id: mutation_id.to_string(),
            request_hash: req_hash,
            policy_version: next_ver as i32,
            target_ids: json!([]),
            response: Some(out.clone()),
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn inspect_pg17_review_task(
    ws: &Value,
    work_id: &str,
    task_id: &str,
) -> Result<(i32, Value, String), ApiError> {
    let rev = ws
        .get("revision")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let updated_at = ws.get("updatedAt").cloned().unwrap_or(Value::Null);
    let doc = ws
        .get("document")
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let task = doc
        .get("tasks")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|t| t.get("id").and_then(Value::as_str) == Some(task_id))
        })
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let review_ref = task
        .get("reviewRef")
        .filter(|v| v.pointer("/subject/workId").and_then(Value::as_str) == Some(work_id))
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let handoff_id = review_ref
        .get("handoffId")
        .and_then(Value::as_str)
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    let handoff = doc
        .get("handoffs")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|h| h.get("id").and_then(Value::as_str) == Some(handoff_id))
        })
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    let criteria = handoff
        .get("acceptanceCriteria")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    if handoff.get("hierarchyNodeId") != task.get("hierarchyNodeId") {
        return Err(with_no_store_err(completion_err(400, "criteria")));
    }
    let subject = review_ref
        .get("subject")
        .cloned()
        .ok_or_else(|| with_no_store_err(completion_err(400, "source")))?;
    let resolution = json!({
        "revisionId": subject.get("revisionId").cloned().unwrap_or_else(|| json!("rev-resolved")),
        "resolvedBy": "owner",
        "updatedAt": updated_at,
    });
    let proof_digest = sha256_hex(
        json!({
            "taskId": task_id,
            "reviewRef": review_ref,
            "criteria": criteria,
            "resolution": resolution,
        })
        .to_string()
        .as_bytes(),
    );
    Ok((
        rev,
        json!({
            "workId": work_id,
            "taskId": task_id,
            "taskTitle": task.get("title").cloned().unwrap_or_else(|| json!("")),
            "commentBody": task.get("title").cloned().unwrap_or_else(|| json!("")),
            "reference": review_ref,
            "replacement": subject,
            "criteria": criteria,
            "resolution": resolution,
            "baseRevision": rev,
            "proofDigest": proof_digest,
            "evidence": Value::Null,
        }),
        proof_digest,
    ))
}

pub(super) fn read_review_task_completion(
    pool: &PgRwPool,
    work_id: &str,
    task_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_opaque_id(work_id, 160) || !is_opaque_id(task_id, 160) {
        return Err(with_no_store_err(completion_err(400, "criteria")));
    }
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    if !work.access.edit {
        return Err(with_no_store_err(completion_err(403, "forbidden")));
    }
    let ws = pg_prod::get_production_workspace(pool, actor, work_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let (_, ctx_json, _) = inspect_pg17_review_task(&ws, work_id, task_id)?;
    Ok(clean_json_resp(200, ctx_json))
}

pub(super) fn complete_review_task(
    pool: &PgRwPool,
    work_id: &str,
    task_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_opaque_id(work_id, 160) || !is_opaque_id(task_id, 160) {
        return Err(with_no_store_err(completion_err(400, "criteria")));
    }
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    if !work.access.edit {
        return Err(with_no_store_err(completion_err(403, "forbidden")));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = body_obj_checked(
        &parsed,
        &["requestId", "baseRevision", "proofDigest", "confirmedCriteria"],
        "작업과 검수 근거를 다시 확인해 주세요.",
    )
    .map_err(|_| with_no_store_err(completion_err(400, "criteria")))?;
    let request_id = obj
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_opaque_id(s, 160))
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (1..=i32::MAX as i64).contains(&r))
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?
        as i32;
    let proof_digest_in = obj
        .get("proofDigest")
        .and_then(Value::as_str)
        .filter(|s| s.len() == 64)
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    let confirmed_criteria = obj
        .get("confirmedCriteria")
        .and_then(Value::as_array)
        .ok_or_else(|| with_no_store_err(completion_err(400, "criteria")))?;
    let ws = pg_prod::get_production_workspace(pool, actor, work_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| with_no_store_err(completion_err(404, "not-found")))?;
    let (cur_rev, mut ctx_json, proof_digest) = inspect_pg17_review_task(&ws, work_id, task_id)?;
    if cur_rev != base_rev || proof_digest != proof_digest_in {
        return Err(with_no_store_err(completion_err(409, "conflict")));
    }
    if ctx_json.get("criteria").and_then(Value::as_array) != Some(confirmed_criteria) {
        return Err(with_no_store_err(completion_err(400, "criteria")));
    }
    let completed_at = format_iso8601_utc(unix_timestamp_ms());
    let done = pg_prod::complete_review_task(pool, actor, work_id, base_rev, task_id, &completed_at)
        .map_err(map_pg_rw_err)?;
    let next_rev = done.get("revision").and_then(Value::as_i64).unwrap_or(i64::from(base_rev) + 1);
    let receipt = json!({
        "contract": "studio-review-task-completion-v1",
        "workId": work_id,
        "taskId": task_id,
        "requestId": request_id,
        "reference": ctx_json["reference"],
        "replacement": ctx_json["replacement"],
        "criteria": ctx_json["criteria"],
        "resolution": ctx_json["resolution"],
        "proofDigest": proof_digest,
        "workspaceRevision": next_rev,
        "completedBy": actor,
        "completedAt": completed_at,
    });
    if let Some(map) = ctx_json.as_object_mut() {
        map.insert("baseRevision".into(), json!(next_rev));
        map.insert(
            "evidence".into(),
            json!({ "receipt": receipt, "current": true }),
        );
    }
    Ok(clean_json_resp(200, ctx_json))
}
