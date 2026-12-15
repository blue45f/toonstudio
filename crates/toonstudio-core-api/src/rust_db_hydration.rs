//! `toonstudio-rust-db` 부트스트랩 스키마 · DB 핸들 · WAL 복구 수화(hydration) 보조 모듈.

use serde_json::Value;
use std::sync::atomic::{AtomicUsize, Ordering};
use toonstudio_rust_db::{
    CheckpointStats, DbValue, ExecuteOutput, FilePageDevice, InMemoryPageDevice, ToonDb,
    ToonDbError, TxnId, WalJournal,
};

use crate::storage::{InMemoryStorage, MutationReceiptRecord, OneTimeTokenEntry};
use crate::storage_types::{
    AppConfigRecord, StorageError, StudioArtifactRecord, StudioBlobRecord, StudioOperationRecord,
    StudioProjectGraphRecord, StudioProjectLibraryEntry, StudioReviewCommentRecord,
    StudioReviewRecord, StudioRevisionRecord, TrafficEventRecord, UploadChunkRecord,
    UploadSessionRecord, UserRecord,
};

const SUPPLEMENTAL_SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS core_state_kv (
    ns TEXT NOT NULL,
    k TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    PRIMARY KEY (ns, k)
);
CREATE TABLE IF NOT EXISTS core_state_chunks (
    session_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    byte_length INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    payload BLOB NOT NULL,
    PRIMARY KEY (session_id, chunk_index)
);
"#;

pub(crate) enum DbHandle {
    InMemory(ToonDb<InMemoryPageDevice, WalJournal>),
    File(ToonDb<FilePageDevice, WalJournal>),
}

impl DbHandle {
    pub(crate) fn execute(
        &mut self,
        sql: &str,
        params: &[DbValue],
    ) -> Result<ExecuteOutput, ToonDbError> {
        match self {
            Self::InMemory(db) => db.execute(sql, params),
            Self::File(db) => db.execute(sql, params),
        }
    }

    pub(crate) fn begin(&mut self) -> Result<TxnId, ToonDbError> {
        match self {
            Self::InMemory(db) => db.begin(),
            Self::File(db) => db.begin(),
        }
    }

    pub(crate) fn execute_in_txn(
        &mut self,
        txn_id: TxnId,
        sql: &str,
        params: &[DbValue],
    ) -> Result<ExecuteOutput, ToonDbError> {
        match self {
            Self::InMemory(db) => db.execute_in_txn(txn_id, sql, params),
            Self::File(db) => db.execute_in_txn(txn_id, sql, params),
        }
    }

    pub(crate) fn commit(&mut self, txn_id: TxnId) -> Result<u64, ToonDbError> {
        match self {
            Self::InMemory(db) => db.commit(txn_id),
            Self::File(db) => db.commit(txn_id),
        }
    }

    pub(crate) fn rollback(&mut self, txn_id: TxnId) -> Result<(), ToonDbError> {
        match self {
            Self::InMemory(db) => db.rollback(txn_id),
            Self::File(db) => db.rollback(txn_id),
        }
    }

    pub(crate) fn with_txn<F>(
        &mut self,
        fail_counter: &AtomicUsize,
        f: F,
    ) -> Result<(), StorageError>
    where
        F: FnOnce(&mut Self, TxnId) -> Result<(), ToonDbError>,
    {
        if fail_counter
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |v| {
                if v > 0 {
                    Some(v - 1)
                } else {
                    None
                }
            })
            .is_ok()
        {
            return Err(StorageError::Unavailable(
                "injected database write failure".to_string(),
            ));
        }
        let txn = self
            .begin()
            .map_err(|e| StorageError::Unavailable(e.to_string()))?;
        match f(self, txn) {
            Ok(()) => {
                if let Err(err) = self.commit(txn) {
                    let _ = self.rollback(txn);
                    return Err(StorageError::Unavailable(err.to_string()));
                }
                Ok(())
            }
            Err(err) => {
                let _ = self.rollback(txn);
                Err(StorageError::Unavailable(err.to_string()))
            }
        }
    }

    pub(crate) fn execute_batch(
        &mut self,
        script: &str,
    ) -> Result<Vec<ExecuteOutput>, ToonDbError> {
        match self {
            Self::InMemory(db) => db.execute_batch(script),
            Self::File(db) => db.execute_batch(script),
        }
    }

    pub(crate) fn checkpoint(&mut self) -> Result<CheckpointStats, ToonDbError> {
        match self {
            Self::InMemory(db) => db.checkpoint(),
            Self::File(db) => db.checkpoint(),
        }
    }
}

pub(crate) fn init_and_hydrate(
    handle: &mut DbHandle,
    cache: &InMemoryStorage,
) -> Result<(), ToonDbError> {
    let _ = handle.execute_batch(SUPPLEMENTAL_SCHEMA_SQL)?;
    let kv_rows = handle.execute("SELECT ns, k, payload_json FROM core_state_kv", &[])?;
    let chunk_rows = handle.execute(
        "SELECT session_id, chunk_index, byte_length, sha256, payload FROM core_state_chunks",
        &[],
    )?;
    let Ok(mut g) = cache.inner.write() else {
        return Ok(());
    };
    for row in &kv_rows.rows {
        let (Some(ns), Some(k), Some(json_str)) = (
            row.first().and_then(DbValue::as_str),
            row.get(1).and_then(DbValue::as_str),
            row.get(2).and_then(DbValue::as_str),
        ) else {
            continue;
        };
        hydrate_kv_row(&mut g, ns, k, json_str);
    }
    for row in &chunk_rows.rows {
        let (Some(sid), Some(idx), Some(len), Some(sha), Some(bytes)) = (
            row.first().and_then(DbValue::as_str),
            row.get(1).and_then(DbValue::as_i64),
            row.get(2).and_then(DbValue::as_i64),
            row.get(3).and_then(DbValue::as_str),
            row.get(4).and_then(DbValue::as_blob),
        ) else {
            continue;
        };
        let cidx = idx.max(0) as u32;
        g.upload_chunks.insert(
            (sid.to_string(), cidx),
            UploadChunkRecord {
                session_id: sid.to_string(),
                chunk_index: cidx,
                byte_length: len.max(0) as usize,
                sha256: sha.to_string(),
                bytes: bytes.to_vec(),
            },
        );
    }
    Ok(())
}

#[derive(serde::Serialize, serde::Deserialize)]
pub(crate) struct StoredReceipt {
    pub(crate) artifact_id: String,
    pub(crate) actor: String,
    pub(crate) idem_hash: String,
    pub(crate) receipt: MutationReceiptRecord,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub(crate) struct StoredToken {
    pub(crate) purpose: String,
    pub(crate) token_hash: String,
    pub(crate) entry: OneTimeTokenEntry,
}

fn push_unique(vec: &mut Vec<String>, item: String) {
    if !vec.contains(&item) {
        vec.push(item);
    }
}

fn hydrate_kv_row(g: &mut crate::storage::StoreInner, ns: &str, k: &str, json_str: &str) {
    match ns {
        "app_config" => {
            if let Ok(v) = serde_json::from_str::<AppConfigRecord>(json_str) {
                g.app_config = v;
            }
        }
        "user" => {
            if let Ok(u) = serde_json::from_str::<UserRecord>(json_str) {
                g.user_id_by_email.insert(u.email.clone(), u.id.clone());
                g.users_by_id.insert(u.id.clone(), u);
            }
        }
        "one_time_token" => {
            if let Ok(t) = serde_json::from_str::<StoredToken>(json_str) {
                g.one_time_tokens.insert((t.purpose, t.token_hash), t.entry);
            }
        }
        "project_library" => {
            if let Some((uid, eid)) = k.split_once(':') {
                if let Ok(e) = serde_json::from_str::<StudioProjectLibraryEntry>(json_str) {
                    g.project_libraries
                        .entry(uid.to_string())
                        .or_default()
                        .insert(eid.to_string(), e);
                }
            }
        }
        "graph_project" => {
            if let Ok(p) = serde_json::from_str::<StudioProjectGraphRecord>(json_str) {
                g.project_by_work.insert(p.work_id.clone(), p.id.clone());
                g.projects.insert(p.id.clone(), p);
            }
        }
        "graph_artifact" => {
            if let Ok(a) = serde_json::from_str::<StudioArtifactRecord>(json_str) {
                push_unique(
                    g.artifacts_by_project
                        .entry(a.project_id.clone())
                        .or_default(),
                    a.id.clone(),
                );
                g.artifacts.insert(a.id.clone(), a);
            }
        }
        "graph_revision" => {
            if let Ok(r) = serde_json::from_str::<StudioRevisionRecord>(json_str) {
                push_unique(
                    g.revisions_by_artifact
                        .entry(r.artifact_id.clone())
                        .or_default(),
                    r.id.clone(),
                );
                g.revisions.insert(r.id.clone(), r);
            }
        }
        "graph_ops" => {
            if let Ok(ops) = serde_json::from_str::<Vec<StudioOperationRecord>>(json_str) {
                g.operations_by_artifact.insert(k.to_string(), ops);
            }
        }
        "graph_blob" => {
            if let Ok(b) = serde_json::from_str::<StudioBlobRecord>(json_str) {
                g.blobs.insert(b.hash.clone(), b);
            }
        }
        "graph_review" => {
            if let Ok(r) = serde_json::from_str::<StudioReviewRecord>(json_str) {
                push_unique(
                    g.reviews_by_artifact
                        .entry(r.artifact_id.clone())
                        .or_default(),
                    r.id.clone(),
                );
                g.reviews.insert(r.id.clone(), r);
            }
        }
        "graph_comment" => {
            if let Ok(c) = serde_json::from_str::<StudioReviewCommentRecord>(json_str) {
                push_unique(
                    g.comments_by_review.entry(c.review_id.clone()).or_default(),
                    c.id.clone(),
                );
                g.review_comments.insert(c.id.clone(), c);
            }
        }
        "graph_receipt" => {
            if let Ok(r) = serde_json::from_str::<StoredReceipt>(json_str) {
                g.mutation_receipts
                    .insert((r.artifact_id, r.actor, r.idem_hash), r.receipt);
            }
        }
        "upload_session" => {
            if let Ok(s) = serde_json::from_str::<UploadSessionRecord>(json_str) {
                g.upload_sessions.insert(s.id.clone(), s);
            }
        }
        "source_object" => {
            if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                g.source_objects.insert(k.to_string(), v);
            }
        }
        "traffic_event" => {
            if let Ok(ev) = serde_json::from_str::<TrafficEventRecord>(json_str) {
                g.traffic_events.push(ev);
            }
        }
        _ => {}
    }
}
