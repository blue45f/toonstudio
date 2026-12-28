#![forbid(unsafe_code)]
//! 검수 완료 영수증(`studio-review-task-completion-v1`) 및 무효화 영수증
//! (`studio-review-task-completion-invalidated-v1`) PG17 영속 저장소.
//!
//! - 별도 테이블·DDL 없이 기존 `studio_mutation_receipt` 불변 테이블만 사용한다.
//! - 잠금 순서: `"user" FOR SHARE` -> `creator_work FOR UPDATE` ->
//!   `creator_work_collaborator FOR SHARE` -> `studio_review FOR SHARE OF review` ->
//!   `studio_review_comment FOR SHARE`.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

pub(crate) use super::review_task_completion_invalidation::{
    record_completion_invalidations_tx, MONOTONIC_WS_CLOCK_SQL, NOW_UTC_US_SQL,
};
pub use super::review_task_completion_invalidation::{
    build_completion_receipt, compute_completion_key, compute_completion_proof_digest,
    compute_completion_request_hash, compute_invalidation_key, parse_completion_input,
    review_task_completion_changed_tasks, review_task_completion_invalidations,
    review_task_completion_obligation, ReviewTaskCompletionInput, REVIEW_COMPLETION_CONTRACT,
    REVIEW_COMPLETION_ERR_PREFIX, REVIEW_COMPLETION_INVALIDATED_CONTRACT,
};
use crate::pg_rw::studio_project_graph::capture_attestation::{
    canonical_sha256_pg, load_resolution_captures_on_client, CaptureSubjectPin,
};
use crate::pg_rw::studio_project_graph::handoff_envelope_basis::{
    is_identity_id, is_opaque_task_id, is_sha256_hex_lower, parse_completion_receipt,
    review_task_completion_basis, utf16_len,
};
use crate::pg_rw::studio_project_graph::handoff_envelopes::{
    CHECK_COMPLETION_INVALIDATED_SQL, LOCK_REVIEW_COMMENT_FOR_SHARE_SQL, LOCK_REVIEW_FOR_SHARE_SQL,
    SELECT_LATEST_COMPLETION_SQL, SELECT_PRODUCTION_WS_SQL, SELECT_REPLACEMENT_REVIEWS_SQL,
};
use crate::pg_rw::studio_project_graph::world_and_sessions::{
    LOCK_COLLAB_FOR_SHARE_SQL, LOCK_USER_FOR_SHARE_SQL, LOCK_WORK_FOR_UPDATE_SQL,
};
use crate::pg_rw::studio_project_graph::{
    decode_err, map_graph_pg_error, resolve_collaboration_access,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const REVIEW_COMPLETION_ERR_MSG: &str = "작업과 검수 근거를 다시 확인해 주세요.";
const SELECT_COMPLETION_RECEIPT_BY_KEY_SQL: &str = r#"SELECT response, "requestHash"::text FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text"#;
const UPDATE_COMPLETION_WORKSPACE_SQL: &str = r#"UPDATE public."creator_work_production_workspace" SET "revision" = $3::int4, "document" = $4::jsonb, "updatedBy" = $5::text, "updatedAt" = $6::text::timestamptz WHERE "workId" = $1::text AND "revision" = $2::int4"#;
const INSERT_COMPLETION_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text::timestamptz)"#;

enum CompletionTxError {
    Domain(&'static str),
    Pg(PgRwError),
}

impl From<PgRwError> for CompletionTxError {
    fn from(err: PgRwError) -> Self {
        Self::Pg(err)
    }
}

fn domain_tx(code: &'static str) -> CompletionTxError {
    CompletionTxError::Domain(code)
}

fn into_pg_err(err: CompletionTxError) -> PgRwError {
    match err {
        CompletionTxError::Domain(code) => PgRwError::Conflict {
            code: Some(format!("{REVIEW_COMPLETION_ERR_PREFIX}{code}")),
            message: REVIEW_COMPLETION_ERR_MSG.to_string(),
            details: None,
        },
        CompletionTxError::Pg(pg_err) => pg_err,
    }
}

fn parse_pin_from_ref(reference: &Value) -> Option<(CaptureSubjectPin, String, String)> {
    let sub = reference.get("subject")?.as_object()?;
    let comment_id = reference
        .get("commentId")
        .and_then(Value::as_str)
        .filter(|s| is_identity_id(s))?
        .to_string();
    let handoff_id = reference
        .get("handoffId")
        .and_then(Value::as_str)
        .filter(|s| is_identity_id(s))?
        .to_string();
    let root_graph_hash = sub
        .get("rootGraphHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex_lower(s))?
        .to_string();
    let id = |k: &str| {
        sub.get(k)
            .and_then(Value::as_str)
            .filter(|s| is_identity_id(s))
            .map(str::to_string)
    };
    Some((
        CaptureSubjectPin {
            schema_version: sub
                .get("schemaVersion")
                .filter(|v| v.as_u64() == Some(1))?
                .as_u64()?,
            work_id: id("workId")?,
            project_id: id("projectId")?,
            artifact_id: id("artifactId")?,
            review_id: id("reviewId")?,
            revision_id: id("revisionId")?,
            root_graph_hash,
        },
        comment_id,
        handoff_id,
    ))
}

struct InspectedCompletion {
    document: Value,
    context: Value,
    base_revision: i32,
    proof_digest: String,
    reference: Value,
    replacement: CaptureSubjectPin,
    criteria: Vec<String>,
    resolution: Value,
    artifact_id: String,
    evidence_current: bool,
    evidence_receipt: Option<Value>,
}

async fn inspect_completion_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    task_id: &str,
) -> Result<InspectedCompletion, CompletionTxError> {
    let user_row = tx
        .query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| domain_tx("forbidden"))?;
    if user_row.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(domain_tx("forbidden"));
    }
    let work_row = tx
        .query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| domain_tx("not-found"))?;
    let owner_user_id: String = work_row.try_get(0).map_err(decode_err)?;
    let mem = tx
        .query_opt(LOCK_COLLAB_FOR_SHARE_SQL, &[&work_id, &actor])
        .await
        .map_err(map_graph_pg_error)?;
    let (role, status) = match mem {
        Some(r) => (
            Some(r.try_get::<_, String>(0).map_err(decode_err)?),
            Some(r.try_get::<_, String>(1).map_err(decode_err)?),
        ),
        None => (None, None),
    };
    let access =
        resolve_collaboration_access(actor, &owner_user_id, role.as_deref(), status.as_deref());
    if !access.edit {
        return Err(domain_tx("forbidden"));
    }
    let ws_row = tx
        .query_opt(SELECT_PRODUCTION_WS_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| domain_tx("not-found"))?;
    let raw_rev: i64 = ws_row.try_get(0).map_err(decode_err)?;
    let base_revision = i32::try_from(raw_rev)
        .ok()
        .filter(|&r| r >= 0)
        .ok_or_else(|| PgRwError::Unavailable("invalid production workspace revision".into()))?;
    let document: Value = ws_row.try_get(1).map_err(decode_err)?;
    let expected_scope = format!("work:{work_id}");
    if document.get("schemaVersion").and_then(Value::as_i64) != Some(3)
        || document.get("scopeKey").and_then(Value::as_str) != Some(expected_scope.as_str())
    {
        return Err(PgRwError::Unavailable("invalid production workspace document".into()).into());
    }
    let task = document
        .get("tasks")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|t| t.get("id").and_then(Value::as_str) == Some(task_id))
        })
        .ok_or_else(|| domain_tx("not-found"))?;
    let reference = task
        .get("reviewRef")
        .filter(|v| v.pointer("/subject/workId").and_then(Value::as_str) == Some(work_id))
        .cloned()
        .ok_or_else(|| domain_tx("not-found"))?;
    let Some((pin, comment_id, handoff_id)) = parse_pin_from_ref(&reference) else {
        return Err(domain_tx("criteria"));
    };
    let handoff = document
        .get("handoffs")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|h| h.get("id").and_then(Value::as_str) == Some(handoff_id.as_str()))
        })
        .ok_or_else(|| domain_tx("criteria"))?;
    let raw_criteria = handoff
        .get("acceptanceCriteria")
        .and_then(Value::as_array)
        .filter(|arr| (1..=128).contains(&arr.len()))
        .ok_or_else(|| domain_tx("criteria"))?;
    let mut criteria = Vec::with_capacity(raw_criteria.len());
    for item in raw_criteria {
        let text = item
            .as_str()
            .filter(|s| (1..=600).contains(&utf16_len(s)))
            .ok_or_else(|| domain_tx("criteria"))?;
        criteria.push(text.to_string());
    }
    if handoff.get("hierarchyNodeId") != task.get("hierarchyNodeId") {
        return Err(domain_tx("criteria"));
    }
    let rev_lock = tx
        .query_opt(
            LOCK_REVIEW_FOR_SHARE_SQL,
            &[
                &pin.review_id,
                &pin.artifact_id,
                &pin.revision_id,
                &pin.root_graph_hash,
                &pin.project_id,
                &work_id,
            ],
        )
        .await
        .map_err(map_graph_pg_error)?;
    if rev_lock.is_none() {
        return Err(domain_tx("source"));
    }
    let c_row = tx
        .query_opt(
            LOCK_REVIEW_COMMENT_FOR_SHARE_SQL,
            &[&comment_id, &pin.review_id, &pin.artifact_id, &pin.revision_id],
        )
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| domain_tx("unresolved"))?;
    let comment_body: String = c_row.try_get(0).map_err(decode_err)?;
    let c_status: String = c_row.try_get(1).map_err(decode_err)?;
    let resolution_rev_id: Option<String> = c_row.try_get(2).map_err(decode_err)?;
    let resolved_by: Option<String> = c_row.try_get(3).map_err(decode_err)?;
    let updated_at: String = c_row.try_get(4).map_err(decode_err)?;
    if c_status != "resolved" {
        return Err(domain_tx("unresolved"));
    }
    let (Some(resolution_rev_id), Some(resolved_by)) = (resolution_rev_id, resolved_by) else {
        return Err(domain_tx("unresolved"));
    };
    let repl_rows = tx
        .query(
            SELECT_REPLACEMENT_REVIEWS_SQL,
            &[&pin.artifact_id, &resolution_rev_id],
        )
        .await
        .map_err(map_graph_pg_error)?;
    if repl_rows.len() != 1 {
        return Err(domain_tx("source"));
    }
    let repl_review_id: String = repl_rows[0].try_get(0).map_err(decode_err)?;
    let tx_client = PgRwClient::Tx(tx);
    let captures = load_resolution_captures_on_client(
        &tx_client,
        &pin.artifact_id,
        &[pin.review_id.clone(), repl_review_id.clone()],
    )
    .await?;
    let original = captures.iter().find(|c| c.subject.review_id == pin.review_id);
    let replacement = captures
        .iter()
        .find(|c| c.subject.review_id == repl_review_id);
    let (Some(original), Some(replacement)) = (original, replacement) else {
        return Err(domain_tx("source"));
    };
    if captures.len() != 2
        || original.subject != pin
        || replacement.subject.work_id != work_id
        || replacement.subject.project_id != pin.project_id
        || replacement.submission_id != resolution_rev_id
        || replacement.source_server_revision <= original.source_server_revision
        || replacement.sequence <= original.sequence
    {
        return Err(domain_tx("source"));
    }
    let resolution = json!({
        "revisionId": resolution_rev_id,
        "resolvedBy": resolved_by,
        "updatedAt": updated_at,
    });
    let obligation = review_task_completion_basis(&document, task_id).unwrap_or(Value::Null);
    let proof_digest =
        compute_completion_proof_digest(task_id, &obligation, &replacement.subject, &resolution);
    let prev = tx
        .query_opt(
            SELECT_LATEST_COMPLETION_SQL,
            &[&pin.artifact_id, &work_id, &task_id],
        )
        .await
        .map_err(map_graph_pg_error)?;
    let mut evidence_current = false;
    let mut evidence_receipt = None;
    if let Some(prev_row) = prev {
        let receipt_val: Value = prev_row.try_get(0).map_err(decode_err)?;
        if parse_completion_receipt(&receipt_val).is_some() {
            let fingerprint = canonical_sha256_pg(&receipt_val);
            let invalidated = tx
                .query_opt(
                    CHECK_COMPLETION_INVALIDATED_SQL,
                    &[&pin.artifact_id, &fingerprint],
                )
                .await
                .map_err(map_graph_pg_error)?
                .is_some();
            let done = task.get("status").and_then(Value::as_str) == Some("done")
                && task.get("progress").and_then(Value::as_f64) == Some(100.0);
            evidence_current = receipt_val.get("proofDigest").and_then(Value::as_str)
                == Some(proof_digest.as_str())
                && !invalidated
                && done;
            evidence_receipt = Some(receipt_val);
        }
    }
    let evidence = evidence_receipt
        .as_ref()
        .map(|rcpt| json!({ "receipt": rcpt, "current": evidence_current }))
        .unwrap_or(Value::Null);
    let context = json!({
        "workId": work_id,
        "taskId": task_id,
        "taskTitle": task.get("title").cloned().unwrap_or_else(|| json!("")),
        "commentBody": comment_body,
        "reference": reference,
        "replacement": replacement.subject,
        "criteria": criteria,
        "resolution": resolution,
        "baseRevision": base_revision,
        "proofDigest": proof_digest,
        "evidence": evidence,
    });
    Ok(InspectedCompletion {
        document,
        context,
        base_revision,
        proof_digest,
        reference,
        replacement: replacement.subject.clone(),
        criteria,
        resolution,
        artifact_id: pin.artifact_id,
        evidence_current,
        evidence_receipt,
    })
}

pub fn read_review_task_completion(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    task_id: &str,
) -> Result<Value, PgRwError> {
    if !is_identity_id(work_id) || !is_opaque_task_id(task_id) {
        return Err(into_pg_err(domain_tx("criteria")));
    }
    let (actor, wid, tid) = (actor_id.to_string(), work_id.to_string(), task_id.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let inspected = inspect_completion_tx(tx, &actor, &wid, &tid)
                .await
                .map_err(into_pg_err)?;
            Ok(inspected.context)
        })
    })
}

pub fn complete_review_task(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    task_id: &str,
    input: ReviewTaskCompletionInput,
) -> Result<Value, PgRwError> {
    if !is_identity_id(work_id) || !is_opaque_task_id(task_id) {
        return Err(into_pg_err(domain_tx("criteria")));
    }
    let (actor, wid, tid) = (actor_id.to_string(), work_id.to_string(), task_id.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let inspected = inspect_completion_tx(tx, &actor, &wid, &tid)
                .await
                .map_err(into_pg_err)?;
            let key = compute_completion_key(&actor, &wid, &tid, &input.request_id);
            let request_hash = compute_completion_request_hash(&input);
            if let Some(existing) = tx
                .query_opt(
                    SELECT_COMPLETION_RECEIPT_BY_KEY_SQL,
                    &[&inspected.artifact_id, &actor, &key],
                )
                .await
                .map_err(map_graph_pg_error)?
            {
                let saved_response: Value = existing.try_get(0).map_err(decode_err)?;
                let saved_hash: String = existing.try_get(1).map_err(decode_err)?;
                if saved_hash != request_hash {
                    return Err(into_pg_err(domain_tx("idempotency")));
                }
                if parse_completion_receipt(&saved_response).is_none() {
                    return Err(PgRwError::Unavailable(
                        "invalid stored review task completion receipt".into(),
                    ));
                }
                let current = inspected.evidence_current
                    && inspected
                        .evidence_receipt
                        .as_ref()
                        .and_then(|r| r.get("requestId"))
                        .and_then(Value::as_str)
                        == Some(input.request_id.as_str())
                    && inspected
                        .evidence_receipt
                        .as_ref()
                        .and_then(|r| r.get("completedBy"))
                        .and_then(Value::as_str)
                        == Some(actor.as_str());
                let mut out = inspected.context;
                if let Some(map) = out.as_object_mut() {
                    map.insert(
                        "evidence".into(),
                        json!({ "receipt": saved_response, "current": current }),
                    );
                }
                return Ok(out);
            }
            if inspected.base_revision != input.base_revision
                || inspected.proof_digest != input.proof_digest
            {
                return Err(into_pg_err(domain_tx("conflict")));
            }
            if inspected.criteria != input.confirmed_criteria {
                return Err(into_pg_err(domain_tx("criteria")));
            }
            let clock_row = tx
                .query_opt(MONOTONIC_WS_CLOCK_SQL, &[&wid, &inspected.base_revision])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| into_pg_err(domain_tx("conflict")))?;
            let now: String = clock_row.try_get(0).map_err(decode_err)?;
            let next_revision = inspected
                .base_revision
                .checked_add(1)
                .ok_or_else(|| into_pg_err(domain_tx("conflict")))?;
            let mut next_doc = inspected.document;
            if let Some(doc_obj) = next_doc.as_object_mut() {
                doc_obj.insert("revision".into(), json!(next_revision));
                doc_obj.insert("updatedAt".into(), json!(now));
                if let Some(tasks) = doc_obj.get_mut("tasks").and_then(Value::as_array_mut) {
                    for task in tasks {
                        if task.get("id").and_then(Value::as_str) == Some(tid.as_str()) {
                            if let Some(task_obj) = task.as_object_mut() {
                                task_obj.insert("status".into(), json!("done"));
                                task_obj.insert("progress".into(), json!(100));
                            }
                        }
                    }
                }
            }
            let receipt = build_completion_receipt(
                &wid,
                &tid,
                &input.request_id,
                &inspected.reference,
                &inspected.replacement,
                &inspected.criteria,
                &inspected.resolution,
                &inspected.proof_digest,
                next_revision,
                &actor,
                &now,
            );
            if parse_completion_receipt(&receipt).is_none() {
                return Err(PgRwError::Unavailable(
                    "invalid generated review task completion receipt".into(),
                ));
            }
            let updated = tx
                .execute(
                    UPDATE_COMPLETION_WORKSPACE_SQL,
                    &[
                        &wid,
                        &inspected.base_revision,
                        &next_revision,
                        &next_doc,
                        &actor,
                        &now,
                    ],
                )
                .await
                .map_err(map_graph_pg_error)?;
            if updated != 1 {
                return Err(into_pg_err(domain_tx("conflict")));
            }
            tx.execute(
                INSERT_COMPLETION_RECEIPT_SQL,
                &[
                    &inspected.artifact_id,
                    &actor,
                    &key,
                    &request_hash,
                    &inspected
                        .reference
                        .pointer("/subject/revisionId")
                        .and_then(Value::as_str)
                        .ok_or_else(|| {
                            PgRwError::Unavailable("missing reference revisionId".into())
                        })?,
                    &receipt,
                    &now,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            let mut out = inspected.context;
            if let Some(map) = out.as_object_mut() {
                map.insert("baseRevision".into(), json!(next_revision));
                map.insert(
                    "evidence".into(),
                    json!({ "receipt": receipt, "current": true }),
                );
            }
            Ok(out)
        })
    })
}

#[cfg(test)]
#[path = "review_task_completion_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "review_task_completion_pg_tests.rs"]
mod pg_tests;
