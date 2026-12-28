#![forbid(unsafe_code)]
//! 검수 완료 영수증(`studio-review-task-completion-v1`) 정규 입력·해시·무효화 영수증
//! (`studio-review-task-completion-invalidated-v1`) 계산 및 DB 기록 헬퍼.
//!
//! - NestJS `studio-review-task-completion-invalidation.ts` 및
//!   `packages/studio-project-model/src/graph/review-task-completion.ts`와 1:1 동치다.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::pg_rw::studio_project_graph::capture_attestation::{
    canonical_sha256_pg, CaptureSubjectPin,
};
use crate::pg_rw::studio_project_graph::handoff_envelope_basis::{
    is_identity_id, is_sha256_hex_lower, parse_completion_receipt, review_task_completion_basis,
    utf16_len, COMPLETION_RECEIPT_CONTRACT,
};
use crate::pg_rw::studio_project_graph::{decode_err, map_graph_pg_error};
use crate::pg_rw::PgRwError;

pub const REVIEW_COMPLETION_CONTRACT: &str = COMPLETION_RECEIPT_CONTRACT;
pub const REVIEW_COMPLETION_INVALIDATED_CONTRACT: &str =
    "studio-review-task-completion-invalidated-v1";
pub const REVIEW_COMPLETION_ERR_PREFIX: &str = "studio_review_task_completion_";

pub(crate) const NOW_UTC_US_SQL: &str =
    r#"SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"#;
pub(crate) const MONOTONIC_WS_CLOCK_SQL: &str = r#"SELECT to_char(GREATEST(clock_timestamp(), "createdAt", "updatedAt") AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM public."creator_work_production_workspace" WHERE "workId" = $1::text AND "revision" = $2::int4"#;
pub(super) const SELECT_WORK_COMPLETIONS_FOR_TASKS_SQL: &str = r#"SELECT receipt.response FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-review-task-completion-v1' AND receipt.response->>'taskId' = ANY($2::text[])"#;
pub(super) const INSERT_INVALIDATION_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text::timestamptz) ON CONFLICT DO NOTHING"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewTaskCompletionInput {
    pub request_id: String,
    pub base_revision: i32,
    pub proof_digest: String,
    pub confirmed_criteria: Vec<String>,
}

impl ReviewTaskCompletionInput {
    pub fn to_canonical_value(&self) -> Value {
        json!({
            "requestId": self.request_id,
            "baseRevision": self.base_revision,
            "proofDigest": self.proof_digest,
            "confirmedCriteria": self.confirmed_criteria,
        })
    }
}

pub fn parse_completion_input(raw: &Value) -> Result<ReviewTaskCompletionInput, &'static str> {
    const KEYS: [&str; 4] = [
        "requestId",
        "baseRevision",
        "proofDigest",
        "confirmedCriteria",
    ];
    let obj = raw.as_object().ok_or("criteria")?;
    if obj.len() != KEYS.len() || KEYS.iter().any(|k| !obj.contains_key(*k)) {
        return Err("criteria");
    }
    let request_id = obj
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_identity_id(s))
        .ok_or("criteria")?
        .to_string();
    let base_revision = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .filter(|&v| v >= 0)
        .ok_or("criteria")?;
    let proof_digest = obj
        .get("proofDigest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex_lower(s))
        .ok_or("criteria")?
        .to_string();
    let raw_criteria = obj
        .get("confirmedCriteria")
        .and_then(Value::as_array)
        .filter(|arr| (1..=128).contains(&arr.len()))
        .ok_or("criteria")?;
    let mut confirmed_criteria = Vec::with_capacity(raw_criteria.len());
    for item in raw_criteria {
        let text = item
            .as_str()
            .filter(|s| (1..=600).contains(&utf16_len(s)))
            .ok_or("criteria")?;
        confirmed_criteria.push(text.to_string());
    }
    Ok(ReviewTaskCompletionInput {
        request_id,
        base_revision,
        proof_digest,
        confirmed_criteria,
    })
}

pub fn compute_completion_key(
    actor: &str,
    work_id: &str,
    task_id: &str,
    request_id: &str,
) -> String {
    canonical_sha256_pg(&json!({
        "contract": REVIEW_COMPLETION_CONTRACT,
        "actor": actor,
        "workId": work_id,
        "taskId": task_id,
        "requestId": request_id,
    }))
}

pub fn compute_completion_request_hash(input: &ReviewTaskCompletionInput) -> String {
    canonical_sha256_pg(&input.to_canonical_value())
}

pub fn compute_completion_proof_digest(
    task_id: &str,
    obligation: &Value,
    replacement: &CaptureSubjectPin,
    resolution: &Value,
) -> String {
    canonical_sha256_pg(&json!({
        "taskId": task_id,
        "obligation": obligation,
        "replacement": replacement,
        "resolution": resolution,
    }))
}

#[allow(clippy::too_many_arguments)]
pub fn build_completion_receipt(
    work_id: &str,
    task_id: &str,
    request_id: &str,
    reference: &Value,
    replacement: &CaptureSubjectPin,
    criteria: &[String],
    resolution: &Value,
    proof_digest: &str,
    workspace_revision: i32,
    completed_by: &str,
    completed_at: &str,
) -> Value {
    json!({
        "contract": REVIEW_COMPLETION_CONTRACT,
        "workId": work_id,
        "taskId": task_id,
        "requestId": request_id,
        "reference": reference,
        "replacement": replacement,
        "criteria": criteria,
        "resolution": resolution,
        "proofDigest": proof_digest,
        "workspaceRevision": workspace_revision,
        "completedBy": completed_by,
        "completedAt": completed_at,
    })
}

pub fn compute_invalidation_key(actor_user_id: &str, invalidation: &Value) -> String {
    canonical_sha256_pg(&json!({
        "contract": REVIEW_COMPLETION_INVALIDATED_CONTRACT,
        "actorUserId": actor_user_id,
        "invalidation": invalidation,
    }))
}

fn normalize_number_for_eq(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut sorted = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k.clone(), normalize_number_for_eq(v));
            }
            let mut out = serde_json::Map::new();
            for (k, v) in sorted {
                out.insert(k, v);
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(normalize_number_for_eq).collect()),
        Value::Number(n) => {
            if let Some(f) = n.as_f64() {
                if f.is_finite() && f.fract() == 0.0 && f >= i64::MIN as f64 && f <= i64::MAX as f64
                {
                    return json!(f as i64);
                }
            }
            val.clone()
        }
        other => other.clone(),
    }
}

pub fn review_task_completion_obligation(document: &Value, task_id: &str) -> Value {
    let Some(task) = document
        .get("tasks")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|item| item.get("id").and_then(Value::as_str) == Some(task_id))
        })
    else {
        return Value::Null;
    };
    json!({
        "basis": review_task_completion_basis(document, task_id).unwrap_or(Value::Null),
        "status": task.get("status").cloned().unwrap_or(Value::Null),
        "progress": task.get("progress").cloned().unwrap_or(Value::Null),
    })
}

fn obligation_matches(current: &Value, next: &Value, task_id: &str) -> bool {
    normalize_number_for_eq(&review_task_completion_obligation(current, task_id))
        == normalize_number_for_eq(&review_task_completion_obligation(next, task_id))
}

pub fn review_task_completion_changed_tasks(current: &Value, next: &Value) -> Vec<String> {
    let mut ids = BTreeSet::new();
    for doc in [current, next] {
        if let Some(tasks) = doc.get("tasks").and_then(Value::as_array) {
            for task in tasks {
                if task.get("reviewRef").is_some_and(|v| !v.is_null()) {
                    if let Some(id) = task.get("id").and_then(Value::as_str) {
                        ids.insert(id.to_string());
                    }
                }
            }
        }
    }
    ids.into_iter()
        .filter(|id| !obligation_matches(current, next, id))
        .collect()
}

pub fn review_task_completion_invalidations(
    work_id: &str,
    current: &Value,
    next: &Value,
    next_revision: i32,
    receipts: &[Value],
) -> Vec<Value> {
    let mut out = Vec::new();
    for raw in receipts {
        let Some(parsed) = parse_completion_receipt(raw) else {
            continue;
        };
        if parsed.work_id != work_id || obligation_matches(current, next, &parsed.task_id) {
            continue;
        }
        let Some(artifact_id) = raw
            .pointer("/reference/subject/artifactId")
            .and_then(Value::as_str)
        else {
            continue;
        };
        let Some(revision_id) = raw
            .pointer("/reference/subject/revisionId")
            .and_then(Value::as_str)
        else {
            continue;
        };
        out.push(json!({
            "contract": REVIEW_COMPLETION_INVALIDATED_CONTRACT,
            "workId": parsed.work_id,
            "taskId": parsed.task_id,
            "completionFingerprint": canonical_sha256_pg(raw),
            "workspaceRevision": next_revision,
            "artifactId": artifact_id,
            "revisionId": revision_id,
        }));
    }
    out
}

pub(crate) async fn record_completion_invalidations_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    work_id: &str,
    current_doc: &Value,
    next_doc: &Value,
    next_revision: i32,
    now_iso: &str,
) -> Result<usize, PgRwError> {
    let changed = review_task_completion_changed_tasks(current_doc, next_doc);
    if changed.is_empty() {
        return Ok(0);
    }
    let rows = tx
        .query(SELECT_WORK_COMPLETIONS_FOR_TASKS_SQL, &[&work_id, &changed])
        .await
        .map_err(map_graph_pg_error)?;
    let mut receipts = Vec::with_capacity(rows.len());
    for row in &rows {
        receipts.push(row.try_get::<_, Value>(0).map_err(decode_err)?);
    }
    let invalidations = review_task_completion_invalidations(
        work_id,
        current_doc,
        next_doc,
        next_revision,
        &receipts,
    );
    let count = invalidations.len();
    for inv in &invalidations {
        let key = compute_invalidation_key(actor_user_id, inv);
        let artifact_id = inv
            .get("artifactId")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                PgRwError::Unavailable("invalid completion invalidation artifactId".into())
            })?;
        let revision_id = inv
            .get("revisionId")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                PgRwError::Unavailable("invalid completion invalidation revisionId".into())
            })?;
        tx.execute(
            INSERT_INVALIDATION_RECEIPT_SQL,
            &[&artifact_id, &actor_user_id, &key, &key, &revision_id, inv, &now_iso],
        )
        .await
        .map_err(map_graph_pg_error)?;
    }
    Ok(count)
}
