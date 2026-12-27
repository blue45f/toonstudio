#![forbid(unsafe_code)]
//! `StudioReviewTaskCompletionController` 2개 엔드포인트 (`GET`/`POST /api/creator/works/:id/production-tasks/:taskId/review-completion`).

use serde_json::{json, Value};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{CreatorStudioExtLedger, StoredReviewTaskReceipt};
use super::{
    is_opaque_id, load_work_access, parse_json_body, private_no_store_json,
    require_auth_forbidden,
};
use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn completion_err(status: u16, code: &str) -> ApiError {
    let err_name = match status {
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        _ => "Bad Request",
    };
    ApiError::new(
        status,
        json!({
            "statusCode": status,
            "error": err_name,
            "code": format!("studio_review_task_completion_{code}"),
            "message": "작업과 검수 근거를 다시 확인해 주세요.",
        }),
    )
}

fn inspect_review_task(
    data: &CreatorStudioExtLedger,
    work_id: &str,
    task_id: &str,
    review_comment_override: Option<Value>,
) -> Result<(i64, Value, String), ApiError> {
    let ws = data
        .production_workspaces
        .get(work_id)
        .ok_or_else(|| completion_err(404, "not-found"))?;
    let task = ws
        .document
        .get("tasks")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|t| t.get("id").and_then(Value::as_str) == Some(task_id))
        })
        .ok_or_else(|| completion_err(404, "not-found"))?;
    let review_ref = task
        .get("reviewRef")
        .filter(|v| v.pointer("/subject/workId").and_then(Value::as_str) == Some(work_id))
        .ok_or_else(|| completion_err(404, "not-found"))?;
    let handoff_id = review_ref
        .get("handoffId")
        .and_then(Value::as_str)
        .ok_or_else(|| completion_err(400, "criteria"))?;
    let handoff = ws
        .document
        .get("handoffs")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|h| h.get("id").and_then(Value::as_str) == Some(handoff_id))
        })
        .ok_or_else(|| completion_err(400, "criteria"))?;
    let criteria = handoff
        .get("acceptanceCriteria")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| completion_err(400, "criteria"))?;
    if handoff.get("hierarchyNodeId") != task.get("hierarchyNodeId") {
        return Err(completion_err(400, "criteria"));
    }
    let subject = review_ref
        .get("subject")
        .cloned()
        .ok_or_else(|| completion_err(400, "source"))?;
    let (comment_body, resolution) = match review_comment_override {
        Some(c) => {
            if c.get("status").and_then(Value::as_str) != Some("resolved")
                || c.get("resolutionRevisionId")
                    .and_then(Value::as_str)
                    .is_none()
                || c.get("resolvedBy").and_then(Value::as_str).is_none()
            {
                return Err(completion_err(400, "unresolved"));
            }
            (
                c.get("body")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                json!({
                    "revisionId": c["resolutionRevisionId"],
                    "resolvedBy": c["resolvedBy"],
                    "updatedAt": c["updatedAt"],
                }),
            )
        }
        None => (
            task.get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            json!({
                "revisionId": subject.get("revisionId").cloned().unwrap_or_else(|| json!("rev-resolved")),
                "resolvedBy": "owner",
                "updatedAt": ws.updated_at,
            }),
        ),
    };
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
    let comp_key = format!("{work_id}\x1f{task_id}");
    let evidence = data.review_task_completions.get(&comp_key).map(|rcpt| {
        let is_current = rcpt.get("proofDigest").and_then(Value::as_str)
            == Some(proof_digest.as_str())
            && task.get("status").and_then(Value::as_str) == Some("done")
            && task.get("progress").and_then(Value::as_f64) == Some(100.0);
        json!({ "receipt": rcpt, "current": is_current })
    });
    let ctx_json = json!({
        "workId": work_id,
        "taskId": task_id,
        "taskTitle": task.get("title").cloned().unwrap_or_else(|| json!("")),
        "commentBody": comment_body,
        "reference": review_ref,
        "replacement": subject,
        "criteria": criteria,
        "resolution": resolution,
        "baseRevision": ws.revision,
        "proofDigest": proof_digest,
        "evidence": evidence,
    });
    Ok((ws.revision, ctx_json, proof_digest))
}

fn lookup_graph_review_comment(
    state: &CoreState,
    owner_id: &str,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    task_id: &str,
) -> Result<Option<Value>, ApiError> {
    let ref_info = run_ledger(state, ledger, true, |data| {
        let Some(ws) = data.production_workspaces.get(work_id) else {
            return Ok(Value::Null);
        };
        let task = ws
            .document
            .get("tasks")
            .and_then(Value::as_array)
            .and_then(|arr| {
                arr.iter()
                    .find(|t| t.get("id").and_then(Value::as_str) == Some(task_id))
            });
        Ok(task
            .and_then(|t| t.get("reviewRef"))
            .cloned()
            .unwrap_or(Value::Null))
    })?;
    let Some(review_id) = ref_info
        .pointer("/subject/reviewId")
        .and_then(Value::as_str)
    else {
        return Ok(None);
    };
    let Some(comment_id) = ref_info.get("commentId").and_then(Value::as_str) else {
        return Ok(None);
    };
    match state.storage.get_review(owner_id, review_id) {
        Ok(review) => {
            if let Some(c) = review
                .get("comments")
                .and_then(Value::as_array)
                .and_then(|arr| {
                    arr.iter()
                        .find(|c| c.get("id").and_then(Value::as_str) == Some(comment_id))
                })
            {
                return Ok(Some(c.clone()));
            }
            Ok(None)
        }
        Err(crate::storage_types::StorageError::NotFound(_)) => Ok(None),
        Err(_) => Err(completion_err(400, "source")),
    }
}

pub(super) fn read_review_task_completion(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    task_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    if !is_opaque_id(work_id, 160) || !is_opaque_id(task_id, 160) {
        return Err(completion_err(400, "criteria"));
    }
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| completion_err(404, "not-found"))?;
    if !work.access.edit {
        return Err(completion_err(403, "forbidden"));
    }
    let comment_opt = lookup_graph_review_comment(state, &work.owner_id, ledger, work_id, task_id)?;
    let val = run_ledger(state, ledger, true, |data| {
        let (_, ctx_json, _) = inspect_review_task(data, work_id, task_id, comment_opt)?;
        Ok(ctx_json)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn complete_review_task(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    task_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    if !is_opaque_id(work_id, 160) || !is_opaque_id(task_id, 160) {
        return Err(completion_err(400, "criteria"));
    }
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| completion_err(400, "criteria"))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "requestId" | "baseRevision" | "proofDigest" | "confirmedCriteria"
        )
    }) {
        return Err(completion_err(400, "criteria"));
    }
    let request_id = obj
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_opaque_id(s, 160))
        .ok_or_else(|| completion_err(400, "criteria"))?;
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| r >= 0)
        .ok_or_else(|| completion_err(400, "criteria"))?;
    let proof_digest_in = obj
        .get("proofDigest")
        .and_then(Value::as_str)
        .filter(|s| s.len() == 64)
        .ok_or_else(|| completion_err(400, "criteria"))?;
    let confirmed_criteria = obj
        .get("confirmedCriteria")
        .and_then(Value::as_array)
        .ok_or_else(|| completion_err(400, "criteria"))?;

    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| completion_err(404, "not-found"))?;
    if !work.access.edit {
        return Err(completion_err(403, "forbidden"));
    }
    let comment_opt = lookup_graph_review_comment(state, &work.owner_id, ledger, work_id, task_id)?;
    let req_hash = sha256_hex(parsed.to_string().as_bytes());
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let idem_key = format!("{work_id}\x1f{task_id}\x1f{actor}\x1f{request_id}");

    let val = run_ledger(state, ledger, false, |data| {
        let (cur_rev, mut ctx_json, proof_digest) =
            inspect_review_task(data, work_id, task_id, comment_opt)?;
        if let Some(existing) = data.review_task_idempotency.get(&idem_key) {
            if existing.request_hash != req_hash {
                return Err(completion_err(409, "idempotency"));
            }
            let is_cur = ctx_json
                .pointer("/evidence/current")
                .and_then(Value::as_bool)
                == Some(true)
                && ctx_json
                    .pointer("/evidence/receipt/requestId")
                    .and_then(Value::as_str)
                    == Some(request_id);
            if let Some(map) = ctx_json.as_object_mut() {
                map.insert(
                    "evidence".into(),
                    json!({ "receipt": existing.receipt, "current": is_cur }),
                );
            }
            return Ok(ctx_json);
        }
        if cur_rev != base_rev || proof_digest != proof_digest_in {
            return Err(completion_err(409, "conflict"));
        }
        if ctx_json.get("criteria").and_then(Value::as_array) != Some(confirmed_criteria) {
            return Err(completion_err(400, "criteria"));
        }
        let next_rev = cur_rev + 1;
        if let Some(ws) = data.production_workspaces.get_mut(work_id) {
            ws.revision = next_rev;
            ws.updated_at = now_iso.clone();
            if let Some(doc_obj) = ws.document.as_object_mut() {
                doc_obj.insert("revision".into(), json!(next_rev));
                doc_obj.insert("updatedAt".into(), json!(now_iso));
                if let Some(tasks) = doc_obj.get_mut("tasks").and_then(Value::as_array_mut) {
                    for t in tasks {
                        if t.get("id").and_then(Value::as_str) == Some(task_id) {
                            if let Some(to) = t.as_object_mut() {
                                to.insert("status".into(), json!("done"));
                                to.insert("progress".into(), json!(100));
                            }
                        }
                    }
                }
            }
        }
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
            "completedAt": now_iso,
        });
        data.review_task_completions
            .insert(format!("{work_id}\x1f{task_id}"), receipt.clone());
        data.review_task_idempotency.insert(
            idem_key,
            StoredReviewTaskReceipt {
                actor_user_id: actor.to_string(),
                request_hash: req_hash,
                receipt: receipt.clone(),
                created_at: now_iso,
            },
        );
        if let Some(map) = ctx_json.as_object_mut() {
            map.insert("baseRevision".into(), json!(next_rev));
            map.insert(
                "evidence".into(),
                json!({ "receipt": receipt, "current": true }),
            );
        }
        Ok(ctx_json)
    })?;
    Ok(private_no_store_json(200, &val))
}
