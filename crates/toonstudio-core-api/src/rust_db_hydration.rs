//! `toonstudio-rust-db` 부트스트랩 스키마 · DB 핸들 · WAL 복구 수화(hydration) 보조 모듈.

use serde_json::Value;
use std::sync::atomic::{AtomicUsize, Ordering};
use toonstudio_rust_db::{
    CheckpointStats, DbValue, ExecuteOutput, FilePageDevice, InMemoryPageDevice, ToonDb,
    ToonDbError, TxnId, WalJournal,
};

use crate::storage::{InMemoryStorage, MutationReceiptRecord, OneTimeTokenEntry};
use crate::storage_domain_types::{
    BusinessInquiryRecord, CanonSnapshotRecord, ComicWorldSnapshotRecord, FeedbackPostRecord,
    FeedbackReplyRecord, MeCollectionRecord, MeRatingRecord, MeReadRecord, MeReviewRecord,
    OperationPolicyAuditRecord, OperationPolicyReceiptRecord, OperationPolicyStateRecord,
    ParticipationRecord,
};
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
CREATE TABLE IF NOT EXISTS me_rating (
    userId TEXT NOT NULL,
    titleId TEXT NOT NULL,
    valueX10 INTEGER NOT NULL,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (userId, titleId)
);
CREATE TABLE IF NOT EXISTS me_read (
    userId TEXT NOT NULL,
    titleId TEXT NOT NULL,
    state TEXT NOT NULL,
    PRIMARY KEY (userId, titleId)
);
CREATE TABLE IF NOT EXISTS me_subscription (
    userId TEXT NOT NULL,
    titleId TEXT NOT NULL,
    PRIMARY KEY (userId, titleId)
);
CREATE TABLE IF NOT EXISTS me_review (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    titleId TEXT NOT NULL,
    ratingX10 INTEGER NOT NULL,
    text TEXT NOT NULL,
    tagsJson TEXT NOT NULL,
    spoiler INTEGER NOT NULL,
    hidden INTEGER NOT NULL,
    createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS me_review_like (
    userId TEXT NOT NULL,
    reviewId TEXT NOT NULL,
    PRIMARY KEY (userId, reviewId)
);
CREATE TABLE IF NOT EXISTS me_collection (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL,
    titleIdsJson TEXT NOT NULL,
    createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_character_canon (
    ownerId TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    documentJson TEXT NOT NULL,
    updatedAt TEXT
);
CREATE TABLE IF NOT EXISTS studio_comic_world (
    ownerId TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    documentJson TEXT NOT NULL,
    updatedAt TEXT
);
CREATE TABLE IF NOT EXISTS feedback_post (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    text TEXT NOT NULL,
    tagsJson TEXT NOT NULL,
    hidden INTEGER NOT NULL,
    progress TEXT NOT NULL,
    metadataJson TEXT NOT NULL,
    status TEXT NOT NULL,
    answeredAt TEXT,
    createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback_reply (
    id TEXT PRIMARY KEY,
    postId TEXT NOT NULL,
    parentId TEXT,
    userId TEXT NOT NULL,
    text TEXT NOT NULL,
    isOfficial INTEGER NOT NULL,
    createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback_vote (
    postId TEXT NOT NULL,
    userId TEXT NOT NULL,
    PRIMARY KEY (postId, userId)
);
CREATE TABLE IF NOT EXISTS community_participation_receipt (
    receiptId TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    ageGroup TEXT NOT NULL,
    requestHash TEXT NOT NULL,
    withdrawalHash TEXT NOT NULL,
    payloadJson TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS production_operation_policy (
    id INTEGER PRIMARY KEY,
    revision INTEGER NOT NULL,
    payloadJson TEXT NOT NULL,
    updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS production_operation_policy_audit (
    revision INTEGER PRIMARY KEY,
    actorUserId TEXT NOT NULL,
    reason TEXT NOT NULL,
    beforeDigest TEXT NOT NULL,
    afterDigest TEXT NOT NULL,
    occurredAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS production_operation_policy_receipt (
    actorUserId TEXT NOT NULL,
    mutationId TEXT NOT NULL,
    requestDigest TEXT NOT NULL,
    acceptedRevision INTEGER NOT NULL,
    PRIMARY KEY (actorUserId, mutationId)
);
CREATE TABLE IF NOT EXISTS business_inquiry (
    id TEXT PRIMARY KEY,
    inquiryType TEXT NOT NULL,
    organization TEXT NOT NULL,
    contactName TEXT NOT NULL,
    email TEXT NOT NULL,
    website TEXT NOT NULL,
    message TEXT NOT NULL,
    sourcePath TEXT NOT NULL,
    consentVersion TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
);
"#;

#[derive(Debug, Default)]
pub(crate) struct WriteFaultInjector {
    skip_ok: AtomicUsize,
    fail_count: AtomicUsize,
}

impl WriteFaultInjector {
    pub(crate) const fn new() -> Self {
        Self {
            skip_ok: AtomicUsize::new(0),
            fail_count: AtomicUsize::new(0),
        }
    }

    pub(crate) fn set_fail_next(&self, count: usize) {
        self.skip_ok.store(0, Ordering::SeqCst);
        self.fail_count.store(count, Ordering::SeqCst);
    }

    pub(crate) fn set_fail_after(&self, skip_ok: usize, fail_count: usize) {
        self.skip_ok.store(skip_ok, Ordering::SeqCst);
        self.fail_count.store(fail_count, Ordering::SeqCst);
    }

    pub(crate) fn should_fail(&self) -> bool {
        if self
            .skip_ok
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |v| {
                (v > 0).then(|| v - 1)
            })
            .is_ok()
        {
            return false;
        }
        self.fail_count
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |v| {
                (v > 0).then(|| v - 1)
            })
            .is_ok()
    }
}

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
        fault: &WriteFaultInjector,
        f: F,
    ) -> Result<(), StorageError>
    where
        F: FnOnce(&mut Self, TxnId) -> Result<(), ToonDbError>,
    {
        if fault.should_fail() {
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
    let mut hydrated_traffic_events = Vec::new();
    {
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
            if ns == "traffic_event" {
                if let Ok(ev) = serde_json::from_str::<TrafficEventRecord>(json_str) {
                    hydrated_traffic_events.push(ev);
                }
                continue;
            }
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
                    bytes: bytes::Bytes::copy_from_slice(bytes),
                },
            );
        }
    }
    if !hydrated_traffic_events.is_empty() {
        if let Ok(mut events) = cache.traffic_events.write() {
            events.extend(hydrated_traffic_events);
        }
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
        "traffic_event" => {}
        "me_rating" => {
            if let Ok(r) = serde_json::from_str::<MeRatingRecord>(json_str) {
                g.me_ratings
                    .insert((r.user_id.clone(), r.title_id.clone()), r);
            }
        }
        "me_read" => {
            if let Ok(r) = serde_json::from_str::<MeReadRecord>(json_str) {
                g.me_reads
                    .insert((r.user_id.clone(), r.title_id.clone()), r);
            }
        }
        "me_sub" => {
            if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                if let (Some(u), Some(t)) = (
                    v.get("userId").and_then(Value::as_str),
                    v.get("titleId").and_then(Value::as_str),
                ) {
                    g.me_subscriptions
                        .insert((u.to_string(), t.to_string()), "subscribed".into());
                }
            }
        }
        "me_review" => {
            if let Ok(rv) = serde_json::from_str::<MeReviewRecord>(json_str) {
                let key = (rv.user_id.clone(), rv.title_id.clone());
                g.me_review_id_index.insert(rv.id.clone(), key.clone());
                g.me_reviews.insert(key, rv);
            }
        }
        "me_review_like" => {
            if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                if let (Some(u), Some(rid)) = (
                    v.get("userId").and_then(Value::as_str),
                    v.get("reviewId").and_then(Value::as_str),
                ) {
                    g.me_review_likes
                        .insert((u.to_string(), rid.to_string()), "liked".into());
                }
            }
        }
        "me_collection" => {
            if let Ok(c) = serde_json::from_str::<MeCollectionRecord>(json_str) {
                g.me_collections.insert(c.id.clone(), c);
            }
        }
        "canon_characters" => {
            if let Ok(c) = serde_json::from_str::<CanonSnapshotRecord>(json_str) {
                g.canon_characters.insert(c.owner_id.clone(), c);
            }
        }
        "comic_world" => {
            if let Ok(c) = serde_json::from_str::<ComicWorldSnapshotRecord>(json_str) {
                g.comic_worlds.insert(c.owner_id.clone(), c);
            }
        }
        "feedback_post" => {
            if let Ok(p) = serde_json::from_str::<FeedbackPostRecord>(json_str) {
                g.feedback_posts.insert(p.id.clone(), p);
            }
        }
        "feedback_reply" => {
            if let Ok(r) = serde_json::from_str::<FeedbackReplyRecord>(json_str) {
                g.feedback_replies.insert(r.id.clone(), r);
            }
        }
        "feedback_vote" => {
            if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                if let (Some(pid), Some(uid)) = (
                    v.get("postId").and_then(Value::as_str),
                    v.get("userId").and_then(Value::as_str),
                ) {
                    g.feedback_votes
                        .insert((pid.to_string(), uid.to_string()), "1".into());
                }
            }
        }
        "participation" => {
            if let Ok(p) = serde_json::from_str::<ParticipationRecord>(json_str) {
                g.participation_records.insert(p.receipt_id.clone(), p);
            }
        }
        "op_policy_state" => {
            if let Ok(s) = serde_json::from_str::<OperationPolicyStateRecord>(json_str) {
                g.operation_policy = Some(s);
            }
        }
        "op_policy_audit" => {
            if let Ok(a) = serde_json::from_str::<OperationPolicyAuditRecord>(json_str) {
                g.operation_policy_audits.push(a);
            }
        }
        "op_policy_receipt" => {
            if let Ok(r) = serde_json::from_str::<OperationPolicyReceiptRecord>(json_str) {
                g.operation_policy_receipts
                    .insert((r.actor_user_id.clone(), r.mutation_id.clone()), r);
            }
        }
        "business_inquiry" => {
            if let Ok(b) = serde_json::from_str::<BusinessInquiryRecord>(json_str) {
                g.business_inquiries.insert(b.id.clone(), b);
            }
        }
        _ => {}
    }
}
