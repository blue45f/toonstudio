//! `RustDbStorage`용 O(1) 그래프 변경분 백업 · 롤백 · `ToonDb` 단일 트랜잭션 영속화 보조 모듈.

use serde::Serialize;
use serde_json::Value;
use std::sync::RwLock;
use toonstudio_rust_db::{DbValue, ToonDbError, TxnId};

use crate::crypto::sha256_hex;
use crate::rust_db_hydration::{DbHandle, StoredReceipt};
use crate::storage::{MutationReceiptRecord, StoreInner};
use crate::storage_types::{
    StudioArtifactRecord, StudioBlobRecord, StudioOperationRecord, StudioProjectGraphRecord,
    StudioReviewCommentRecord, StudioReviewRecord, StudioRevisionRecord,
};

#[derive(Default)]
pub(crate) struct GraphTouchedKeys {
    pub projects: Vec<String>,
    pub work_ids: Vec<String>,
    pub artifacts: Vec<String>,
    pub revisions: Vec<String>,
    pub ops_artifacts: Vec<String>,
    pub blobs: Vec<String>,
    pub reviews: Vec<String>,
    pub comments: Vec<String>,
    pub receipts: Vec<(String, String, String)>,
}

pub(crate) struct GraphBackup {
    projects: Vec<(String, Option<StudioProjectGraphRecord>)>,
    work_ids: Vec<(String, Option<String>)>,
    artifacts: Vec<(String, Option<StudioArtifactRecord>)>,
    revisions: Vec<(String, Option<StudioRevisionRecord>)>,
    ops: Vec<(String, Option<Vec<StudioOperationRecord>>)>,
    blobs: Vec<(String, Option<StudioBlobRecord>)>,
    reviews: Vec<(String, Option<StudioReviewRecord>)>,
    comments: Vec<(String, Option<StudioReviewCommentRecord>)>,
    receipts: Vec<((String, String, String), Option<MutationReceiptRecord>)>,
    artifacts_by_project_lens: Vec<(String, Option<usize>)>,
    revisions_by_artifact_lens: Vec<(String, Option<usize>)>,
    reviews_by_artifact_lens: Vec<(String, Option<usize>)>,
    comments_by_review_lens: Vec<(String, Option<usize>)>,
}

fn restore_slot<K: Eq + std::hash::Hash, V>(
    map: &mut std::collections::HashMap<K, V>,
    key: K,
    prev: Option<V>,
) {
    match prev {
        Some(v) => {
            map.insert(key, v);
        }
        None => {
            map.remove(&key);
        }
    }
}

fn restore_vec_lens(
    map: &mut std::collections::HashMap<String, Vec<String>>,
    lens: Vec<(String, Option<usize>)>,
) {
    for (k, prev_len) in lens {
        match prev_len {
            Some(len) => {
                if let Some(v) = map.get_mut(&k) {
                    v.truncate(len);
                }
            }
            None => {
                map.remove(&k);
            }
        }
    }
}

pub(crate) fn capture_graph_backup(
    lock: &RwLock<StoreInner>,
    keys: &GraphTouchedKeys,
) -> GraphBackup {
    let Ok(g) = lock.read() else {
        return GraphBackup {
            projects: Vec::new(),
            work_ids: Vec::new(),
            artifacts: Vec::new(),
            revisions: Vec::new(),
            ops: Vec::new(),
            blobs: Vec::new(),
            reviews: Vec::new(),
            comments: Vec::new(),
            receipts: Vec::new(),
            artifacts_by_project_lens: Vec::new(),
            revisions_by_artifact_lens: Vec::new(),
            reviews_by_artifact_lens: Vec::new(),
            comments_by_review_lens: Vec::new(),
        };
    };
    GraphBackup {
        projects: keys
            .projects
            .iter()
            .map(|k| (k.clone(), g.projects.get(k).cloned()))
            .collect(),
        work_ids: keys
            .work_ids
            .iter()
            .map(|k| (k.clone(), g.project_by_work.get(k).cloned()))
            .collect(),
        artifacts: keys
            .artifacts
            .iter()
            .map(|k| (k.clone(), g.artifacts.get(k).cloned()))
            .collect(),
        revisions: keys
            .revisions
            .iter()
            .map(|k| (k.clone(), g.revisions.get(k).cloned()))
            .collect(),
        ops: keys
            .ops_artifacts
            .iter()
            .map(|k| (k.clone(), g.operations_by_artifact.get(k).cloned()))
            .collect(),
        blobs: keys
            .blobs
            .iter()
            .map(|k| (k.clone(), g.blobs.get(k).cloned()))
            .collect(),
        reviews: keys
            .reviews
            .iter()
            .map(|k| (k.clone(), g.reviews.get(k).cloned()))
            .collect(),
        comments: keys
            .comments
            .iter()
            .map(|k| (k.clone(), g.review_comments.get(k).cloned()))
            .collect(),
        receipts: keys
            .receipts
            .iter()
            .map(|k| (k.clone(), g.mutation_receipts.get(k).cloned()))
            .collect(),
        artifacts_by_project_lens: keys
            .projects
            .iter()
            .map(|k| (k.clone(), g.artifacts_by_project.get(k).map(Vec::len)))
            .collect(),
        revisions_by_artifact_lens: keys
            .artifacts
            .iter()
            .map(|k| (k.clone(), g.revisions_by_artifact.get(k).map(Vec::len)))
            .collect(),
        reviews_by_artifact_lens: keys
            .artifacts
            .iter()
            .map(|k| (k.clone(), g.reviews_by_artifact.get(k).map(Vec::len)))
            .collect(),
        comments_by_review_lens: keys
            .reviews
            .iter()
            .map(|k| (k.clone(), g.comments_by_review.get(k).map(Vec::len)))
            .collect(),
    }
}

pub(crate) fn restore_graph_backup(lock: &RwLock<StoreInner>, backup: GraphBackup) {
    let Ok(mut g) = lock.write() else {
        return;
    };
    for (k, v) in backup.projects {
        restore_slot(&mut g.projects, k, v);
    }
    for (k, v) in backup.work_ids {
        restore_slot(&mut g.project_by_work, k, v);
    }
    for (k, v) in backup.artifacts {
        restore_slot(&mut g.artifacts, k, v);
    }
    for (k, v) in backup.revisions {
        restore_slot(&mut g.revisions, k, v);
    }
    for (k, v) in backup.ops {
        restore_slot(&mut g.operations_by_artifact, k, v);
    }
    for (k, v) in backup.blobs {
        restore_slot(&mut g.blobs, k, v);
    }
    for (k, v) in backup.reviews {
        restore_slot(&mut g.reviews, k, v);
    }
    for (k, v) in backup.comments {
        restore_slot(&mut g.review_comments, k, v);
    }
    for (k, v) in backup.receipts {
        restore_slot(&mut g.mutation_receipts, k, v);
    }
    restore_vec_lens(
        &mut g.artifacts_by_project,
        backup.artifacts_by_project_lens,
    );
    restore_vec_lens(
        &mut g.revisions_by_artifact,
        backup.revisions_by_artifact_lens,
    );
    restore_vec_lens(&mut g.reviews_by_artifact, backup.reviews_by_artifact_lens);
    restore_vec_lens(&mut g.comments_by_review, backup.comments_by_review_lens);
}

fn upsert_kv_txn<T: Serialize>(
    db: &mut DbHandle,
    txn: TxnId,
    ns: &str,
    key: &str,
    val: &T,
) -> Result<(), ToonDbError> {
    let json_str =
        serde_json::to_string(val).map_err(|e| ToonDbError::Serialization(e.to_string()))?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
        &[
            DbValue::Text(ns.into()),
            DbValue::Text(key.into()),
            DbValue::Text(json_str),
        ],
    )?;
    Ok(())
}

pub(crate) fn persist_graph_keys_in_txn(
    db: &mut DbHandle,
    txn: TxnId,
    lock: &RwLock<StoreInner>,
    keys: &GraphTouchedKeys,
) -> Result<(), ToonDbError> {
    let g = lock
        .read()
        .map_err(|_| ToonDbError::Io("cache lock poisoned".into()))?;
    for id in &keys.projects {
        if let Some(p) = g.projects.get(id) {
            upsert_kv_txn(db, txn, "graph_project", id, p)?;
        }
    }
    for id in &keys.artifacts {
        if let Some(a) = g.artifacts.get(id) {
            upsert_kv_txn(db, txn, "graph_artifact", id, a)?;
        }
    }
    for id in &keys.revisions {
        if let Some(r) = g.revisions.get(id) {
            upsert_kv_txn(db, txn, "graph_revision", id, r)?;
        }
    }
    for aid in &keys.ops_artifacts {
        if let Some(ops) = g.operations_by_artifact.get(aid) {
            upsert_kv_txn(db, txn, "graph_ops", aid, ops)?;
        }
    }
    for h in &keys.blobs {
        if let Some(b) = g.blobs.get(h) {
            upsert_kv_txn(db, txn, "graph_blob", h, b)?;
        }
    }
    for id in &keys.reviews {
        if let Some(r) = g.reviews.get(id) {
            upsert_kv_txn(db, txn, "graph_review", id, r)?;
        }
    }
    for id in &keys.comments {
        if let Some(c) = g.review_comments.get(id) {
            upsert_kv_txn(db, txn, "graph_comment", id, c)?;
        }
    }
    for (aid, actor, ih) in &keys.receipts {
        let key_tuple = (aid.clone(), actor.clone(), ih.clone());
        if let Some(rec) = g.mutation_receipts.get(&key_tuple) {
            let sr = StoredReceipt {
                artifact_id: aid.clone(),
                actor: actor.clone(),
                idem_hash: ih.clone(),
                receipt: rec.clone(),
            };
            upsert_kv_txn(
                db,
                txn,
                "graph_receipt",
                &format!("{aid}|{actor}|{ih}"),
                &sr,
            )?;
        }
    }
    Ok(())
}

fn json_str(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_string)
}

pub(crate) fn keys_for_create_project(
    actor: &str,
    idem_key: &str,
    input: &Value,
) -> GraphTouchedKeys {
    let mut keys = GraphTouchedKeys::default();
    if let Some(p) = json_str(input, "projectId") {
        keys.projects.push(p);
    }
    if let Some(w) = json_str(input, "workId") {
        keys.work_ids.push(w);
    }
    if let Some(a) = input.get("artifact").and_then(|o| json_str(o, "id")) {
        keys.receipts.push((
            a.clone(),
            actor.to_string(),
            sha256_hex(idem_key.as_bytes()),
        ));
        keys.artifacts.push(a);
    }
    if let Some(r) = input.get("initialRevision").and_then(|o| json_str(o, "id")) {
        keys.revisions.push(r);
    }
    keys
}

pub(crate) fn keys_for_create_artifact(
    actor: &str,
    project_id: &str,
    idem_key: &str,
    input: &Value,
) -> GraphTouchedKeys {
    let mut keys = GraphTouchedKeys::default();
    keys.projects.push(project_id.to_string());
    if let Some(a) = input.get("artifact").and_then(|o| json_str(o, "id")) {
        keys.receipts.push((
            a.clone(),
            actor.to_string(),
            sha256_hex(idem_key.as_bytes()),
        ));
        keys.artifacts.push(a);
    }
    if let Some(r) = input.get("initialRevision").and_then(|o| json_str(o, "id")) {
        keys.revisions.push(r);
    }
    keys
}

pub(crate) fn keys_for_artifact_rev(
    actor: &str,
    artifact_id: &str,
    idem_key: &str,
    input: &Value,
    with_ops: bool,
) -> GraphTouchedKeys {
    let mut keys = GraphTouchedKeys::default();
    keys.artifacts.push(artifact_id.to_string());
    if let Some(r) = json_str(input, "revisionId") {
        keys.revisions.push(r);
    }
    if with_ops {
        keys.ops_artifacts.push(artifact_id.to_string());
    }
    keys.receipts.push((
        artifact_id.to_string(),
        actor.to_string(),
        sha256_hex(idem_key.as_bytes()),
    ));
    keys
}

pub(crate) fn keys_for_review_or_comment(
    artifact_id: Option<&str>,
    review_id: Option<&str>,
    comment_id: Option<&str>,
    blob_hash: Option<&str>,
) -> GraphTouchedKeys {
    let mut keys = GraphTouchedKeys::default();
    if let Some(a) = artifact_id {
        keys.artifacts.push(a.to_string());
    }
    if let Some(r) = review_id {
        keys.reviews.push(r.to_string());
    }
    if let Some(c) = comment_id {
        keys.comments.push(c.to_string());
    }
    if let Some(b) = blob_hash {
        keys.blobs.push(b.to_string());
    }
    keys
}
