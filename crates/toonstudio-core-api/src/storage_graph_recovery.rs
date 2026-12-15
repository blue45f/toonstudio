//! `studio-project-graph` 충돌 비교·충돌 사본·리비전 복구 영속 로직.

use serde_json::{json, Value};
use std::sync::RwLock;

use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::storage::{MutationReceiptRecord, StoreInner};
use crate::storage_graph::{check_receipt, parse_blob_refs, request_hash, str_field};
use crate::storage_types::{StorageError, StudioRevisionRecord};

pub(crate) fn get_revision_conflict(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
    base_rev: &str,
    current_rev: &str,
) -> Result<Value, StorageError> {
    let g = lock
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact = g
        .artifacts
        .get(artifact_id)
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let base = g
        .revisions
        .get(base_rev)
        .filter(|r| r.artifact_id == artifact_id)
        .ok_or_else(|| StorageError::NotFound("revision".into()))?;
    let current = g
        .revisions
        .get(current_rev)
        .filter(|r| r.artifact_id == artifact_id)
        .ok_or_else(|| StorageError::NotFound("revision".into()))?;
    let ops: Vec<Value> = g
        .operations_by_artifact
        .get(artifact_id)
        .into_iter()
        .flatten()
        .filter(|op| {
            op.sequence > base.operation_last.unwrap_or(0)
                && op.sequence <= current.operation_last.unwrap_or(u64::MAX)
        })
        .map(|op| {
            json!({
                "commandType": op.command_type,
                "actorUserId": op.actor_user_id,
                "actorName": "창작자",
                "issuedAt": op.issued_at,
                "sequence": op.sequence,
            })
        })
        .collect();
    let fmt_rev = |r: &StudioRevisionRecord| {
        json!({
            "revisionId": r.id,
            "kind": r.kind,
            "createdBy": r.created_by,
            "createdByName": "창작자",
            "createdAt": r.created_at,
            "message": r.message,
            "rootGraphHash": r.root_graph_hash,
        })
    };
    Ok(json!({
        "artifactId": artifact_id,
        "headRevisionId": artifact.head_revision_id,
        "base": fmt_rev(base),
        "current": fmt_rev(current),
        "changesSinceBase": ops,
    }))
}
pub(crate) fn create_conflict_copy(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
    idempotency_key: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact = g
        .artifacts
        .get(artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let idem_hash = sha256_hex(idempotency_key.as_bytes());
    let req_hash = request_hash(&json!({ "artifactId": artifact_id, "input": input }));
    if let Some(replayed) = check_receipt(&g, artifact_id, actor, &idem_hash, &req_hash)? {
        return Ok(replayed);
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let revision_id = str_field(obj, "revisionId")?.to_string();
    let conflicted_head = str_field(obj, "conflictedHeadRevisionId")?.to_string();
    if !g
        .revisions
        .get(&conflicted_head)
        .is_some_and(|r| r.artifact_id == artifact_id)
    {
        return Err(StorageError::NotFound("revision".into()));
    }
    let sequence = (g
        .operations_by_artifact
        .get(artifact_id)
        .map(Vec::len)
        .unwrap_or(0)
        + 1) as u64;
    let rev = StudioRevisionRecord {
        id: revision_id.clone(),
        artifact_id: artifact_id.to_string(),
        kind: str_field(obj, "kind")?.to_string(),
        parent_ids: obj
            .get("parentIds")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        root_graph_hash: str_field(obj, "rootGraphHash")?.to_string(),
        operation_first: Some(sequence),
        operation_last: Some(sequence),
        created_by: Some(actor.to_string()),
        device_id: str_field(obj, "deviceId")?.to_string(),
        created_at: str_field(obj, "createdAt")?.to_string(),
        message: Some(format!("충돌 사본 (기준 헤드: {conflicted_head})")),
        compatibility_report_id: None,
        provenance_manifest_id: None,
        blob_refs: parse_blob_refs(obj.get("blobRefs")),
    };
    g.revisions.insert(revision_id.clone(), rev);
    g.revisions_by_artifact
        .entry(artifact_id.to_string())
        .or_default()
        .push(revision_id.clone());
    let response = json!({
        "artifactId": artifact_id,
        "revisionId": revision_id,
        "headRevisionId": artifact.head_revision_id,
        "conflictCopyId": revision_id,
        "replayed": false,
    });
    g.mutation_receipts.insert(
        (artifact_id.to_string(), actor.to_string(), idem_hash),
        MutationReceiptRecord {
            request_hash: req_hash,
            response: response.clone(),
        },
    );
    Ok(response)
}
pub(crate) fn restore_revision(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
    target_rev: &str,
    expected_head: &str,
    idempotency_key: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact = g
        .artifacts
        .get(artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let idem_hash = sha256_hex(idempotency_key.as_bytes());
    let req_hash = request_hash(
        &json!({ "artifactId": artifact_id, "targetRevisionId": target_rev, "expectedHeadRevisionId": expected_head, "input": input }),
    );
    if let Some(replayed) = check_receipt(&g, artifact_id, actor, &idem_hash, &req_hash)? {
        return Ok(replayed);
    }
    if artifact.head_revision_id != expected_head {
        return Err(StorageError::Conflict {
            code: "studio_revision_conflict".into(),
            message: "studio_revision_conflict".into(),
            details: Some(json!({ "currentRevisionId": artifact.head_revision_id })),
        });
    }
    let target = g
        .revisions
        .get(target_rev)
        .filter(|r| r.artifact_id == artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("revision".into()))?;
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let new_rev_id = str_field(obj, "revisionId")?.to_string();
    let sequence = (g
        .operations_by_artifact
        .get(artifact_id)
        .map(Vec::len)
        .unwrap_or(0)
        + 1) as u64;
    let rev = StudioRevisionRecord {
        id: new_rev_id.clone(),
        artifact_id: artifact_id.to_string(),
        kind: "checkpoint".into(),
        parent_ids: vec![expected_head.to_string()],
        root_graph_hash: target.root_graph_hash,
        operation_first: Some(sequence),
        operation_last: Some(sequence),
        created_by: Some(actor.to_string()),
        device_id: str_field(obj, "deviceId")?.to_string(),
        created_at: str_field(obj, "createdAt")?.to_string(),
        message: obj
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string),
        compatibility_report_id: None,
        provenance_manifest_id: None,
        blob_refs: target.blob_refs,
    };
    g.revisions.insert(new_rev_id.clone(), rev);
    g.revisions_by_artifact
        .entry(artifact_id.to_string())
        .or_default()
        .push(new_rev_id.clone());
    if let Some(a) = g.artifacts.get_mut(artifact_id) {
        a.head_revision_id = new_rev_id.clone();
        a.updated_at = format_iso8601_utc(unix_timestamp_ms());
    }
    let response = json!({
        "artifactId": artifact_id,
        "revisionId": new_rev_id,
        "headRevisionId": new_rev_id,
        "approvedRevisionId": artifact.approved_revision_id,
        "sequence": sequence,
        "replayed": false,
    });
    g.mutation_receipts.insert(
        (artifact_id.to_string(), actor.to_string(), idem_hash),
        MutationReceiptRecord {
            request_hash: req_hash,
            response: response.clone(),
        },
    );
    Ok(response)
}
