//! `studio-project-graph` 그래프·리비전·충돌·검수·코멘트 영속 로직 (`CoreStorage` 인메모리 구현).

use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::RwLock;

use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::storage::{MutationReceiptRecord, StoreInner};
use crate::storage_types::{
    StorageError, StudioArtifactRecord, StudioBlobCommitRef, StudioBlobRecord,
    StudioOperationRecord, StudioProjectGraphRecord, StudioRevisionRecord,
};

pub(crate) fn canonicalize_json(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut sorted = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k.clone(), canonicalize_json(v));
            }
            let mut out = serde_json::Map::new();
            for (k, v) in sorted {
                out.insert(k, v);
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(canonicalize_json).collect()),
        other => other.clone(),
    }
}

fn write_canonical_json(out: &mut Vec<u8>, val: &Value) {
    match val {
        Value::Object(map) => {
            let mut entries: Vec<(&str, &Value)> =
                map.iter().map(|(k, v)| (k.as_str(), v)).collect();
            entries.sort_unstable_by(|a, b| a.0.cmp(b.0));
            out.push(b'{');
            for (idx, (k, v)) in entries.into_iter().enumerate() {
                if idx > 0 {
                    out.push(b',');
                }
                let _ = serde_json::to_writer(&mut *out, k);
                out.push(b':');
                write_canonical_json(out, v);
            }
            out.push(b'}');
        }
        Value::Array(arr) => {
            out.push(b'[');
            for (idx, item) in arr.iter().enumerate() {
                if idx > 0 {
                    out.push(b',');
                }
                write_canonical_json(out, item);
            }
            out.push(b']');
        }
        other => {
            let _ = serde_json::to_writer(out, other);
        }
    }
}

pub(crate) fn request_hash(val: &Value) -> String {
    let mut serialized = Vec::with_capacity(256);
    write_canonical_json(&mut serialized, val);
    sha256_hex(&serialized)
}

fn scope_contains(parent: &Value, child: &Value) -> bool {
    let Some(p_obj) = parent.as_object() else {
        return false;
    };
    let Some(c_obj) = child.as_object() else {
        return false;
    };
    for key in [
        "projectId",
        "seasonId",
        "episodeId",
        "sequenceId",
        "sceneId",
        "panelId",
        "elementId",
    ] {
        if let Some(expected) = p_obj.get(key).and_then(Value::as_str) {
            if c_obj.get(key).and_then(Value::as_str) != Some(expected) {
                return false;
            }
        }
    }
    true
}
pub(crate) fn check_receipt(
    inner: &StoreInner,
    artifact_id: &str,
    actor: &str,
    idem_hash: &str,
    req_hash: &str,
) -> Result<Option<Value>, StorageError> {
    let key = (
        artifact_id.to_string(),
        actor.to_string(),
        idem_hash.to_string(),
    );
    if let Some(rec) = inner.mutation_receipts.get(&key) {
        if rec.request_hash != req_hash {
            return Err(StorageError::Conflict {
                code: "studio_idempotency_conflict".into(),
                message: "studio_idempotency_conflict".into(),
                details: None,
            });
        }
        let mut resp = rec.response.clone();
        if let Some(obj) = resp.as_object_mut() {
            obj.insert("replayed".into(), Value::Bool(true));
        }
        return Ok(Some(resp));
    }
    Ok(None)
}

pub(crate) fn parse_blob_refs(raw: Option<&Value>) -> Vec<StudioBlobCommitRef> {
    use serde::Deserialize;
    raw.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| StudioBlobCommitRef::deserialize(item).ok())
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn str_field<'a>(
    obj: &'a serde_json::Map<String, Value>,
    key: &str,
) -> Result<&'a str, StorageError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| StorageError::BadRequest(format!("{key} is required")))
}
pub(crate) fn create_project_graph(
    lock: &RwLock<StoreInner>,
    actor: &str,
    idempotency_key: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let project_id = str_field(obj, "projectId")?.to_string();
    let work_id = str_field(obj, "workId")?.to_string();
    let workspace_id = str_field(obj, "workspaceId")?.to_string();
    let artifact_obj = obj
        .get("artifact")
        .and_then(Value::as_object)
        .ok_or_else(|| StorageError::BadRequest("artifact is required".into()))?;
    let artifact_id = str_field(artifact_obj, "id")?.to_string();
    let init_rev = obj
        .get("initialRevision")
        .and_then(Value::as_object)
        .ok_or_else(|| StorageError::BadRequest("initialRevision is required".into()))?;
    let revision_id = str_field(init_rev, "id")?.to_string();

    let idem_hash = sha256_hex(idempotency_key.as_bytes());
    let req_hash = request_hash(input);
    if let Some(replayed) = check_receipt(&g, &artifact_id, actor, &idem_hash, &req_hash)? {
        return Ok(replayed);
    }
    if g.projects.contains_key(&project_id)
        || g.project_by_work.contains_key(&work_id)
        || g.artifacts.contains_key(&artifact_id)
    {
        return Err(StorageError::Conflict {
            code: "studio_project_identity_conflict".into(),
            message: "studio_project_identity_conflict".into(),
            details: Some(json!({ "conflict": "project_or_artifact_exists" })),
        });
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    let proj = StudioProjectGraphRecord {
        id: project_id.clone(),
        work_id: work_id.clone(),
        schema_version: 3,
        authority_version: "project-graph-v3".into(),
        owner_user_id: actor.to_string(),
        workspace_id: workspace_id.clone(),
        created_at: now.clone(),
        updated_at: now.clone(),
    };
    let scope = artifact_obj
        .get("scope")
        .cloned()
        .unwrap_or_else(|| json!({ "projectId": project_id }));
    let artifact = StudioArtifactRecord {
        id: artifact_id.clone(),
        project_id: project_id.clone(),
        kind: str_field(artifact_obj, "kind")?.to_string(),
        title: str_field(artifact_obj, "title")?.to_string(),
        scope,
        head_revision_id: revision_id.clone(),
        approved_revision_id: None,
        owner_workspace_id: workspace_id,
        created_at: now.clone(),
        updated_at: now,
    };
    let rev = StudioRevisionRecord {
        id: revision_id.clone(),
        artifact_id: artifact_id.clone(),
        kind: "checkpoint".into(),
        parent_ids: Vec::new(),
        root_graph_hash: str_field(init_rev, "rootGraphHash")?.to_string(),
        operation_first: None,
        operation_last: None,
        created_by: Some(actor.to_string()),
        device_id: str_field(init_rev, "deviceId")?.to_string(),
        created_at: str_field(init_rev, "createdAt")?.to_string(),
        message: init_rev
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string),
        compatibility_report_id: None,
        provenance_manifest_id: None,
        blob_refs: parse_blob_refs(init_rev.get("blobRefs")),
    };
    g.projects.insert(project_id.clone(), proj);
    g.project_by_work.insert(work_id, project_id.clone());
    g.artifacts.insert(artifact_id.clone(), artifact);
    g.artifacts_by_project
        .entry(project_id.clone())
        .or_default()
        .push(artifact_id.clone());
    g.revisions.insert(revision_id.clone(), rev);
    g.revisions_by_artifact
        .entry(artifact_id.clone())
        .or_default()
        .push(revision_id.clone());

    let response = json!({
        "projectId": project_id,
        "artifactId": artifact_id,
        "revisionId": revision_id,
        "replayed": false,
    });
    g.mutation_receipts.insert(
        (artifact_id, actor.to_string(), idem_hash),
        MutationReceiptRecord {
            request_hash: req_hash,
            response: response.clone(),
        },
    );
    Ok(response)
}
pub(crate) fn create_artifact(
    lock: &RwLock<StoreInner>,
    actor: &str,
    project_id: &str,
    idempotency_key: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let proj = g
        .projects
        .get(project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let workspace_id = str_field(obj, "workspaceId")?.to_string();
    let artifact_obj = obj
        .get("artifact")
        .and_then(Value::as_object)
        .ok_or_else(|| StorageError::BadRequest("artifact is required".into()))?;
    let artifact_id = str_field(artifact_obj, "id")?.to_string();
    let init_rev = obj
        .get("initialRevision")
        .and_then(Value::as_object)
        .ok_or_else(|| StorageError::BadRequest("initialRevision is required".into()))?;
    let revision_id = str_field(init_rev, "id")?.to_string();

    let idem_hash = sha256_hex(idempotency_key.as_bytes());
    let req_hash = request_hash(&json!({ "projectId": project_id, "input": input }));
    if let Some(replayed) = check_receipt(&g, &artifact_id, actor, &idem_hash, &req_hash)? {
        return Ok(replayed);
    }
    if g.artifacts.contains_key(&artifact_id) {
        return Err(StorageError::Conflict {
            code: "studio_project_identity_conflict".into(),
            message: "studio_project_identity_conflict".into(),
            details: None,
        });
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    let scope = artifact_obj
        .get("scope")
        .cloned()
        .unwrap_or_else(|| json!({ "projectId": project_id }));
    let artifact = StudioArtifactRecord {
        id: artifact_id.clone(),
        project_id: project_id.to_string(),
        kind: str_field(artifact_obj, "kind")?.to_string(),
        title: str_field(artifact_obj, "title")?.to_string(),
        scope,
        head_revision_id: revision_id.clone(),
        approved_revision_id: None,
        owner_workspace_id: workspace_id,
        created_at: now.clone(),
        updated_at: now,
    };
    let rev = StudioRevisionRecord {
        id: revision_id.clone(),
        artifact_id: artifact_id.clone(),
        kind: "checkpoint".into(),
        parent_ids: Vec::new(),
        root_graph_hash: str_field(init_rev, "rootGraphHash")?.to_string(),
        operation_first: None,
        operation_last: None,
        created_by: Some(actor.to_string()),
        device_id: str_field(init_rev, "deviceId")?.to_string(),
        created_at: str_field(init_rev, "createdAt")?.to_string(),
        message: init_rev
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string),
        compatibility_report_id: None,
        provenance_manifest_id: None,
        blob_refs: parse_blob_refs(init_rev.get("blobRefs")),
    };
    g.artifacts.insert(artifact_id.clone(), artifact);
    g.artifacts_by_project
        .entry(project_id.to_string())
        .or_default()
        .push(artifact_id.clone());
    g.revisions.insert(revision_id.clone(), rev);
    g.revisions_by_artifact
        .entry(artifact_id.clone())
        .or_default()
        .push(revision_id.clone());
    let response = json!({
        "projectId": project_id,
        "artifactId": artifact_id,
        "revisionId": revision_id,
        "replayed": false,
    });
    g.mutation_receipts.insert(
        (artifact_id, actor.to_string(), idem_hash),
        MutationReceiptRecord {
            request_hash: req_hash,
            response: response.clone(),
        },
    );
    Ok(response)
}
fn build_project_payload(
    inner: &StoreInner,
    actor: &str,
    proj: &StudioProjectGraphRecord,
) -> Result<Value, StorageError> {
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let artifacts: Vec<StudioArtifactRecord> = inner
        .artifacts_by_project
        .get(&proj.id)
        .map(|ids| {
            ids.iter()
                .filter_map(|id| inner.artifacts.get(id).cloned())
                .collect()
        })
        .unwrap_or_default();
    Ok(json!({
        "id": proj.id,
        "workId": proj.work_id,
        "schemaVersion": proj.schema_version,
        "authorityVersion": proj.authority_version,
        "ownerUserId": proj.owner_user_id,
        "createdAt": proj.created_at,
        "updatedAt": proj.updated_at,
        "access": {
            "owner": true,
            "role": "owner",
            "canRead": true,
            "canEdit": true,
            "canComment": true,
            "canReview": true,
            "canApprove": true,
        },
        "artifacts": artifacts,
    }))
}

pub(crate) fn get_project_graph(
    lock: &RwLock<StoreInner>,
    actor: &str,
    project_id: &str,
) -> Result<Value, StorageError> {
    let g = lock
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let proj = g
        .projects
        .get(project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    build_project_payload(&g, actor, proj)
}

pub(crate) fn get_project_by_work(
    lock: &RwLock<StoreInner>,
    actor: &str,
    work_id: &str,
) -> Result<Value, StorageError> {
    let g = lock
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let project_id = g
        .project_by_work
        .get(work_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    let proj = g
        .projects
        .get(project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    build_project_payload(&g, actor, proj)
}
pub(crate) fn register_blob(
    lock: &RwLock<StoreInner>,
    actor: &str,
    project_id: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let proj = g
        .projects
        .get(project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let hash = str_field(obj, "hash")?.to_ascii_lowercase();
    let size = obj
        .get("size")
        .and_then(Value::as_u64)
        .ok_or_else(|| StorageError::BadRequest("size is required".into()))?;
    let media_type = str_field(obj, "mediaType")?.to_string();
    let object_key = str_field(obj, "objectKey")?.to_string();
    if let Some(existing) = g.blobs.get(&hash) {
        if existing.size != size
            || existing.media_type != media_type
            || existing.object_key != object_key
        {
            return Err(StorageError::Conflict {
                code: "studio_blob_metadata_conflict".into(),
                message: "studio_blob_metadata_conflict".into(),
                details: Some(json!({ "hash": hash })),
            });
        }
        return Ok(json!({
            "hash": existing.hash,
            "malwareStatus": existing.malware_status,
            "formatStatus": existing.format_status,
            "existing": true,
        }));
    }
    let rec = StudioBlobRecord {
        hash: hash.clone(),
        size,
        media_type,
        object_key,
        malware_status: "clean".into(),
        format_status: "verified".into(),
    };
    g.blobs.insert(hash.clone(), rec);
    Ok(json!({
        "hash": hash,
        "malwareStatus": "clean",
        "formatStatus": "verified",
        "existing": false,
    }))
}

pub(crate) fn list_revisions(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
) -> Result<Vec<StudioRevisionRecord>, StorageError> {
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
    Ok(g.revisions_by_artifact
        .get(artifact_id)
        .map(|ids| {
            ids.iter()
                .filter_map(|id| g.revisions.get(id).cloned())
                .collect()
        })
        .unwrap_or_default())
}
pub(crate) fn commit_revision(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
    expected_head: &str,
    idempotency_key: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact_head_rev = {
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
        artifact.head_revision_id.clone()
    };
    let idem_hash = sha256_hex(idempotency_key.as_bytes());
    let req_hash = request_hash(
        &json!({ "artifactId": artifact_id, "expectedHeadRevisionId": expected_head, "input": input }),
    );
    if let Some(replayed) = check_receipt(&g, artifact_id, actor, &idem_hash, &req_hash)? {
        return Ok(replayed);
    }
    if artifact_head_rev != expected_head {
        let cur = g.revisions.get(&artifact_head_rev);
        let current_obj = cur.map(|r| {
            json!({
                "revisionId": r.id,
                "kind": r.kind,
                "createdBy": r.created_by,
                "createdByName": "창작자",
                "createdAt": r.created_at,
                "message": r.message,
                "rootGraphHash": r.root_graph_hash,
            })
        });
        return Err(StorageError::Conflict {
            code: "studio_revision_conflict".into(),
            message: "studio_revision_conflict".into(),
            details: Some(json!({
                "currentRevisionId": artifact_head_rev,
                "current": current_obj,
            })),
        });
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let revision_id = str_field(obj, "revisionId")?.to_string();
    let kind = str_field(obj, "kind")?.to_string();
    let parent_ids: Vec<String> = obj
        .get("parentIds")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let cmd = obj
        .get("command")
        .and_then(Value::as_object)
        .ok_or_else(|| StorageError::BadRequest("command is required".into()))?;
    let cmd_scope_ref = cmd.get("scope").unwrap_or(&Value::Null);
    let scope_ok = g
        .artifacts
        .get(artifact_id)
        .is_some_and(|a| scope_contains(&a.scope, cmd_scope_ref));
    if !scope_ok {
        return Err(StorageError::Unprocessable {
            code: "studio_invariant_violation".into(),
            message: "scope_outside_artifact".into(),
        });
    }
    let cmd_scope = cmd_scope_ref.clone();
    if kind != "approved" && !parent_ids.iter().any(|p| p == expected_head) {
        return Err(StorageError::Unprocessable {
            code: "studio_invariant_violation".into(),
            message: "head_parent_missing".into(),
        });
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
        kind: kind.clone(),
        parent_ids,
        root_graph_hash: str_field(obj, "rootGraphHash")?.to_string(),
        operation_first: Some(sequence),
        operation_last: Some(sequence),
        created_by: Some(actor.to_string()),
        device_id: str_field(obj, "deviceId")?.to_string(),
        created_at: str_field(obj, "createdAt")?.to_string(),
        message: obj
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string),
        compatibility_report_id: obj
            .get("compatibilityReportId")
            .and_then(Value::as_str)
            .map(str::to_string),
        provenance_manifest_id: obj
            .get("provenanceManifestId")
            .and_then(Value::as_str)
            .map(str::to_string),
        blob_refs: parse_blob_refs(obj.get("blobRefs")),
    };
    g.revisions.insert(revision_id.clone(), rev);
    g.revisions_by_artifact
        .entry(artifact_id.to_string())
        .or_default()
        .push(revision_id.clone());
    g.operations_by_artifact
        .entry(artifact_id.to_string())
        .or_default()
        .push(StudioOperationRecord {
            artifact_id: artifact_id.to_string(),
            sequence,
            command_id: str_field(cmd, "id")?.to_string(),
            base_revision_id: expected_head.to_string(),
            result_revision_id: revision_id.clone(),
            actor_user_id: actor.to_string(),
            device_id: str_field(obj, "deviceId")?.to_string(),
            command_type: str_field(cmd, "type")?.to_string(),
            scope: cmd_scope,
            payload_hash: str_field(cmd, "payloadHash")?.to_string(),
            issued_at: str_field(cmd, "issuedAt")?.to_string(),
        });
    let advances_head = kind != "review-snapshot" && kind != "release";
    let next_head = if advances_head {
        revision_id.clone()
    } else {
        expected_head.to_string()
    };
    let next_approved = if let Some(a) = g.artifacts.get_mut(artifact_id) {
        a.head_revision_id.clone_from(&next_head);
        if kind == "approved" {
            a.approved_revision_id = Some(revision_id.clone());
        }
        a.updated_at = format_iso8601_utc(unix_timestamp_ms());
        a.approved_revision_id.clone()
    } else {
        None
    };
    let response = json!({
        "artifactId": artifact_id,
        "revisionId": revision_id,
        "headRevisionId": next_head,
        "approvedRevisionId": next_approved,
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
