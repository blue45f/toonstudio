//! `toonstudio-rust-db` ACID MVCC + WAL 스토리지 엔진과 `CoreStorage` 트레이트 통합 어댑터.

use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use toonstudio_rust_db::{
    CheckpointStats, DbValue, ExecuteOutput, ToonDb, ToonDbConfig, ToonDbError, TxnId,
};

use crate::crypto::{parse_iso8601_ms, unix_timestamp_ms};
use crate::rust_db_graph_sync::{
    capture_graph_backup, keys_for_artifact_rev, keys_for_create_artifact, keys_for_create_project,
    keys_for_review_or_comment, persist_graph_keys_in_txn, restore_graph_backup, GraphTouchedKeys,
};
use crate::rust_db_hydration::{init_and_hydrate, DbHandle, StoredToken, WriteFaultInjector};
use crate::storage::{CoreStorage, InMemoryStorage, OneTimeTokenEntry};
use crate::storage_domain_types::{
    CanonSnapshotRecord, CollectionMutationCommand, ComicWorldSnapshotRecord, FeedbackListFilter,
    FeedbackProgressUpdateInput, MeMergeInput, MeReviewInput, NewBusinessInquiryInput,
    NewFeedbackPostInput, NewFeedbackReplyInput, OperationPolicyApplyInput, ParticipationRecord,
    UserProfilePatch,
};
use crate::storage_types::{
    AppConfigRecord, MonthlyCreditsSnapshot, StorageError, StudioProjectLibraryEntry,
    StudioRevisionRecord, TrafficEventRecord, UploadSessionRecord, UserRecord,
};

pub struct RustDbStorage {
    db: Arc<Mutex<DbHandle>>,
    cache: InMemoryStorage,
    backend_label: String,
    fail_next_writes: WriteFaultInjector,
    poisoned: AtomicBool,
    r2_durability: Option<r2_durability::R2DurabilityHandle>,
    domain_revisions: Mutex<std::collections::HashMap<String, i64>>,
}

impl RustDbStorage {
    pub fn open_in_memory() -> Result<Self, ToonDbError> {
        let mut handle = DbHandle::InMemory(ToonDb::open_in_memory()?);
        let cache = InMemoryStorage::new();
        init_and_hydrate(&mut handle, &cache)?;
        Self::hydrate_session_floor_from_db(&mut handle, &cache)?;
        Ok(Self {
            db: Arc::new(Mutex::new(handle)),
            cache,
            backend_label: "toonstudio-rust-db (in-memory-wal)".to_string(),
            fail_next_writes: WriteFaultInjector::new(),
            poisoned: AtomicBool::new(false),
            r2_durability: None,
            domain_revisions: Mutex::new(std::collections::HashMap::new()),
        })
    }

    pub fn open_file(path: impl AsRef<Path>) -> Result<Self, ToonDbError> {
        let cfg = ToonDbConfig {
            buffer_frames: r2_durability::cache_budget_pages_from_env(),
            ..ToonDbConfig::default()
        };
        let mut handle = DbHandle::File(ToonDb::open_with_config(path, cfg)?);
        let cache = InMemoryStorage::new();
        init_and_hydrate(&mut handle, &cache)?;
        Self::hydrate_session_floor_from_db(&mut handle, &cache)?;
        Ok(Self {
            db: Arc::new(Mutex::new(handle)),
            cache,
            backend_label: "toonstudio-rust-db (file-wal)".to_string(),
            fail_next_writes: WriteFaultInjector::new(),
            poisoned: AtomicBool::new(false),
            r2_durability: None,
            domain_revisions: Mutex::new(std::collections::HashMap::new()),
        })
    }

    pub fn open_from_env() -> Result<Self, ToonDbError> {
        let storage = Self::open_from_env_impl()?;
        {
            let mut db = storage.db.lock().map_err(|_| {
                storage.poisoned.store(true, Ordering::SeqCst);
                ToonDbError::Io("db lock poisoned".into())
            })?;
            Self::hydrate_session_floor_from_db(&mut db, &storage.cache)?;
        }
        Ok(storage)
    }

    pub fn flush_r2_durability(&self) -> Result<Option<r2_durability::R2FlushStats>, String> {
        self.r2_durability.as_ref().map(|h| h.flush_and_stop()).transpose()
    }

    pub(super) fn notify_r2_dirty(&self) {
        if let Some(h) = &self.r2_durability { h.notify_dirty(); }
    }

    pub fn backend_label(&self) -> &str {
        &self.backend_label
    }

    pub fn set_fail_next_writes(&self, count: usize) {
        self.fail_next_writes.set_fail_next(count);
    }

    pub fn set_fail_after_n_writes(&self, skip_ok: usize, fail_count: usize) {
        self.fail_next_writes.set_fail_after(skip_ok, fail_count);
    }

    pub fn execute_sql(&self, sql: &str, params: &[DbValue]) -> Result<ExecuteOutput, ToonDbError> {
        let mut db = self.db.lock().map_err(|_| {
            self.poisoned.store(true, Ordering::SeqCst);
            ToonDbError::Io("db lock poisoned".into())
        })?;
        db.execute(sql, params)
    }

    pub fn checkpoint(&self) -> Result<CheckpointStats, ToonDbError> {
        let mut db = self.db.lock().map_err(|_| {
            self.poisoned.store(true, Ordering::SeqCst);
            ToonDbError::Io("db lock poisoned".into())
        })?;
        db.checkpoint()
    }
}

mod accounts_and_library;
pub mod r2_durability;
mod snapshots;
mod transactions;
mod uploads_and_traffic;
pub(crate) use transactions::{persist_user_txn, upsert_kv_raw_txn, upsert_kv_txn};
impl CoreStorage for RustDbStorage {
    fn domain_store(&self) -> Option<&dyn crate::routes::domain_store::DomainStore> {
        Some(self)
    }
    fn flush_durability(&self) {
        let _ = self.flush_r2_durability();
    }
    fn is_ready(&self) -> bool {
        !self.poisoned.load(Ordering::Relaxed) && self.cache.is_ready()
    }
    fn get_app_config(&self) -> AppConfigRecord {
        self.cache.get_app_config()
    }
    fn set_app_config(&self, config: AppConfigRecord) -> Result<(), StorageError> {
        self.write_with_db(|db| {
            db.with_txn(&self.fail_next_writes, |h, txn| {
                upsert_kv_txn(h, txn, "app_config", "singleton", &config)
            })?;
            self.cache.set_app_config(config)
        })
    }
    fn is_session_allowed(&self, user_id: &str, session_version: u64) -> bool {
        self.cache.is_session_allowed(user_id, session_version)
    }
    fn is_session_allowed_for_env(
        &self,
        user_id: &str,
        session_version: u64,
        is_production: bool,
    ) -> bool {
        self.cache
            .is_session_allowed_for_env(user_id, session_version, is_production)
    }
    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord> {
        self.cache.find_user_by_id(user_id)
    }
    fn find_user_by_email(&self, email: &str) -> Option<UserRecord> {
        self.cache.find_user_by_email(email)
    }
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError> {
        self.db_create_user(user)
    }
    fn rollback_provisional_user(&self, user_id: &str) -> Result<bool, StorageError> {
        self.db_rollback_provisional_user(user_id)
    }
    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError> {
        self.db_verify_user_email(user_id, verified_at)
    }
    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError> {
        self.db_revoke_user_sessions(user_id)
    }
    fn revoke_all_user_sessions(&self, min_session_version: u64) -> Result<usize, StorageError> {
        self.db_revoke_all_user_sessions(min_session_version)
    }
    fn admin_set_user_role(&self, user_id: &str, role: &str) -> Result<bool, StorageError> {
        self.db_admin_set_user_role(user_id, role)
    }
    fn admin_set_user_status(
        &self,
        user_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<bool, StorageError> {
        self.db_admin_set_user_status(user_id, status, now_iso)
    }
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError> {
        self.db_unlink_provider(user_id, provider)
    }
    fn force_unlink_provider(&self, user_id: &str, provider: &str) -> Result<bool, StorageError> {
        self.db_force_unlink_provider(user_id, provider)
    }
    fn issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError> {
        self.db_issue_one_time_token(purpose, user_id, token_hash, expires_at_ms)
    }
    fn consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError> {
        self.db_consume_one_time_token(purpose, token_hash, now_ms)
    }
    fn get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry> {
        self.db_get_project_library(user_id)
    }
    fn sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
        self.db_sync_project_library(user_id, incoming, deleted_ids)
    }
    fn create_project_graph(
        &self,
        actor: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_create_project(actor, idempotency_key, input);
        self.exec_graph_op(keys, |c| {
            c.create_project_graph(actor, idempotency_key, input)
        })
    }
    fn create_artifact(
        &self,
        actor: &str,
        project_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_create_artifact(actor, project_id, idempotency_key, input);
        self.exec_graph_op(keys, |c| {
            c.create_artifact(actor, project_id, idempotency_key, input)
        })
    }
    fn get_project_graph(&self, actor: &str, project_id: &str) -> Result<Value, StorageError> {
        self.cache.get_project_graph(actor, project_id)
    }
    fn get_project_by_work(&self, actor: &str, work_id: &str) -> Result<Value, StorageError> {
        self.cache.get_project_by_work(actor, work_id)
    }
    fn register_blob(
        &self,
        actor: &str,
        project_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let hash = input.get("hash").and_then(Value::as_str);
        let keys = keys_for_review_or_comment(None, None, None, hash);
        self.exec_graph_op(keys, |c| c.register_blob(actor, project_id, input))
    }
    fn list_revisions(
        &self,
        actor: &str,
        artifact_id: &str,
    ) -> Result<Vec<StudioRevisionRecord>, StorageError> {
        self.cache.list_revisions(actor, artifact_id)
    }
    fn commit_revision(
        &self,
        actor: &str,
        artifact_id: &str,
        expected_head: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_artifact_rev(actor, artifact_id, idempotency_key, input, true);
        self.exec_graph_op(keys, |c| {
            c.commit_revision(actor, artifact_id, expected_head, idempotency_key, input)
        })
    }
    fn get_revision_conflict(
        &self,
        actor: &str,
        artifact_id: &str,
        base_rev: &str,
        current_rev: &str,
    ) -> Result<Value, StorageError> {
        self.cache
            .get_revision_conflict(actor, artifact_id, base_rev, current_rev)
    }
    fn create_conflict_copy(
        &self,
        actor: &str,
        artifact_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_artifact_rev(actor, artifact_id, idempotency_key, input, false);
        self.exec_graph_op(keys, |c| {
            c.create_conflict_copy(actor, artifact_id, idempotency_key, input)
        })
    }
    fn restore_revision(
        &self,
        actor: &str,
        artifact_id: &str,
        target_rev: &str,
        expected_head: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_artifact_rev(actor, artifact_id, idempotency_key, input, false);
        self.exec_graph_op(keys, |c| {
            c.restore_revision(
                actor,
                artifact_id,
                target_rev,
                expected_head,
                idempotency_key,
                input,
            )
        })
    }
    fn list_reviews(&self, actor: &str, artifact_id: &str) -> Result<Vec<Value>, StorageError> {
        self.cache.list_reviews(actor, artifact_id)
    }
    fn get_review(&self, actor: &str, review_id: &str) -> Result<Value, StorageError> {
        self.cache.get_review(actor, review_id)
    }
    fn create_review(
        &self,
        actor: &str,
        artifact_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let rid = input.get("id").and_then(Value::as_str);
        let keys = keys_for_review_or_comment(Some(artifact_id), rid, None, None);
        self.exec_graph_op(keys, |c| c.create_review(actor, artifact_id, input))
    }
    fn decide_review(
        &self,
        actor: &str,
        review_id: &str,
        status: &str,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_review_or_comment(None, Some(review_id), None, None);
        self.exec_graph_op(keys, |c| c.decide_review(actor, review_id, status))
    }
    fn assign_reviewers(
        &self,
        actor: &str,
        review_id: &str,
        reviewer_ids: Vec<String>,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_review_or_comment(None, Some(review_id), None, None);
        self.exec_graph_op(keys, |c| c.assign_reviewers(actor, review_id, reviewer_ids))
    }
    fn create_review_comment(
        &self,
        actor: &str,
        review_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        let cid = input.get("id").and_then(Value::as_str);
        let keys = keys_for_review_or_comment(None, Some(review_id), cid, None);
        self.exec_graph_op(keys, |c| c.create_review_comment(actor, review_id, input))
    }
    fn resolve_review_comment(
        &self,
        actor: &str,
        comment_id: &str,
        resolution_revision_id: &str,
        status: &str,
    ) -> Result<Value, StorageError> {
        let keys = keys_for_review_or_comment(None, None, Some(comment_id), None);
        self.exec_graph_op(keys, |c| {
            c.resolve_review_comment(actor, comment_id, resolution_revision_id, status)
        })
    }
    fn reopen_review_comment(&self, actor: &str, comment_id: &str) -> Result<Value, StorageError> {
        let keys = keys_for_review_or_comment(None, None, Some(comment_id), None);
        self.exec_graph_op(keys, |c| c.reopen_review_comment(actor, comment_id))
    }
    fn create_upload_session(
        &self,
        session: UploadSessionRecord,
    ) -> Result<UploadSessionRecord, StorageError> {
        self.db_create_upload_session(session)
    }
    fn get_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        self.db_get_upload_session(owner, session_id, now_ms)
    }
    fn put_upload_chunk(
        &self,
        owner: &str,
        session_id: &str,
        chunk_index: u32,
        bytes: bytes::Bytes,
        now_ms: u64,
        ttl_ms: u64,
    ) -> Result<(bool, usize, u32, String), StorageError> {
        self.db_put_upload_chunk(owner, session_id, chunk_index, bytes, now_ms, ttl_ms)
    }
    fn complete_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.db_complete_upload_session(owner, session_id, now_ms)
    }
    fn abort_upload_session(
        &self,
        owner: &str,
        session_id: &str,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        self.db_abort_upload_session(owner, session_id)
    }
    fn purge_expired_upload_sessions(
        &self,
        now_ms: u64,
    ) -> Result<(Vec<String>, usize), StorageError> {
        self.db_purge_expired_upload_sessions(now_ms)
    }
    fn record_traffic_event(&self, event: TrafficEventRecord) -> Result<(), StorageError> {
        self.db_record_traffic_event(event)
    }
    fn traffic_event_count(&self) -> usize {
        self.db_traffic_event_count()
    }
    fn get_monthly_credits_snapshot(
        &self,
        user_id: Option<&str>,
        utc_month: &str,
        utc_day: &str,
    ) -> MonthlyCreditsSnapshot {
        self.db_get_monthly_credits_snapshot(user_id, utc_month, utc_day)
    }
    fn corrupt_upload_chunk_bytes(&self, session_id: &str, chunk_index: u32) -> bool {
        self.db_corrupt_upload_chunk_bytes(session_id, chunk_index)
    }

    fn traffic_events_snapshot(&self) -> Vec<TrafficEventRecord> {
        self.cache.traffic_events_snapshot()
    }
    fn with_traffic_events(&self, f: &mut dyn FnMut(&[TrafficEventRecord])) {
        self.db_with_traffic_events(f);
    }
    fn check_rate_limit(&self, key: &str, limit: usize, window_ms: u64, now_ms: u64) -> bool {
        self.cache.check_rate_limit(key, limit, window_ms, now_ms)
    }
    fn get_me_snapshot(&self, uid: &str) -> Result<Value, StorageError> {
        self.cache.get_me_snapshot(uid)
    }
    fn update_user_profile(
        &self,
        uid: &str,
        patch: UserProfilePatch,
    ) -> Result<UserRecord, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::update_user_profile_db(db, f, c, uid, patch))
    }
    fn soft_delete_user(&self, uid: &str, now_iso: &str) -> Result<String, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::soft_delete_user_db(db, f, c, uid, now_iso))
    }
    fn upsert_me_review(&self, uid: &str, input: MeReviewInput) -> Result<(), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::upsert_me_review_db(db, f, c, uid, input))
    }
    fn delete_me_review(&self, uid: &str, title_id: &str) -> Result<(), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::delete_me_review_db(db, f, c, uid, title_id))
    }
    fn toggle_me_review_like(&self, uid: &str, review_id: &str) -> Result<bool, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::toggle_me_review_like_db(db, f, c, uid, review_id))
    }
    fn list_me_reviews_for_title(
        &self,
        title_id: &str,
    ) -> Vec<(crate::storage_domain_types::MeReviewRecord, Vec<String>)> {
        self.cache.list_me_reviews_for_title(title_id)
    }
    fn list_public_me_review_ids(&self) -> Vec<String> {
        self.cache.list_public_me_review_ids()
    }
    fn upsert_me_rating(
        &self,
        uid: &str,
        title_id: &str,
        value_x10: Option<i32>,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::upsert_me_rating_db(db, f, c, uid, title_id, value_x10, now_iso))
    }
    fn upsert_me_read(
        &self,
        uid: &str,
        title_id: &str,
        state: Option<String>,
    ) -> Result<(), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::upsert_me_read_db(db, f, c, uid, title_id, state))
    }
    fn toggle_me_subscription(&self, uid: &str, title_id: &str) -> Result<bool, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::toggle_me_subscription_db(db, f, c, uid, title_id))
    }
    fn mutate_me_collection(
        &self,
        uid: &str,
        cmd: CollectionMutationCommand,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::mutate_me_collection_db(db, f, c, uid, cmd, now_iso))
    }
    fn merge_me_data(
        &self,
        uid: &str,
        input: MeMergeInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::merge_me_data_db(db, f, c, uid, input, now_iso))
    }
    fn get_canon_characters(&self, owner_id: &str) -> Result<CanonSnapshotRecord, StorageError> {
        self.cache.get_canon_characters(owner_id)
    }
    fn save_canon_characters(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<CanonSnapshotRecord, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::save_canon_characters_db(db, f, c, owner_id, base_rev, doc, now_iso))
    }
    fn get_comic_world(&self, owner_id: &str) -> Result<ComicWorldSnapshotRecord, StorageError> {
        self.cache.get_comic_world(owner_id)
    }
    fn save_comic_world(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<ComicWorldSnapshotRecord, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_domains::save_comic_world_db(db, f, c, owner_id, base_rev, doc, now_iso))
    }
    fn list_feedback_posts(&self, filter: FeedbackListFilter) -> Result<Value, StorageError> {
        self.cache.list_feedback_posts(filter)
    }
    fn get_feedback_post(
        &self,
        post_id: &str,
        viewer_id: Option<&str>,
    ) -> Result<Value, StorageError> {
        self.cache.get_feedback_post(post_id, viewer_id)
    }
    fn create_feedback_post(
        &self,
        uid: &str,
        input: NewFeedbackPostInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::create_feedback_post_db(db, f, c, uid, input, now_iso))
    }
    fn list_feedback_replies(&self, post_id: &str) -> Result<Vec<Value>, StorageError> {
        self.cache.list_feedback_replies(post_id)
    }
    fn create_feedback_reply(
        &self,
        input: NewFeedbackReplyInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::create_feedback_reply_db(db, f, c, input, now_iso))
    }
    fn set_feedback_vote(
        &self,
        post_id: &str,
        uid: &str,
        voted: bool,
    ) -> Result<(bool, usize), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::set_feedback_vote_db(db, f, c, post_id, uid, voted))
    }
    fn update_feedback_progress(
        &self,
        input: FeedbackProgressUpdateInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::update_feedback_progress_db(db, f, c, input, now_iso))
    }
    fn accept_participation(&self, rec: ParticipationRecord) -> Result<bool, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::accept_participation_db(db, f, c, rec))
    }
    fn withdraw_participation(
        &self,
        submission_id: &str,
        withdrawal_hash: &str,
        now_ms: u64,
    ) -> Result<bool, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::withdraw_participation_db(db, f, c, submission_id, withdrawal_hash, now_ms))
    }
    fn summarize_participation(&self, now_ms: u64) -> Result<Value, StorageError> {
        self.cache.summarize_participation(now_ms)
    }
    fn list_participation_admin(
        &self,
        actor_id: &str,
        limit: usize,
        before: Option<&str>,
        now_ms: u64,
    ) -> Result<Vec<Value>, StorageError> {
        self.cache
            .list_participation_admin(actor_id, limit, before, now_ms)
    }
    fn get_operation_policy_public(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.cache
            .get_operation_policy_public(actor_id, fingerprint, now_ms)
    }
    fn get_operation_policy_admin(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.cache
            .get_operation_policy_admin(actor_id, fingerprint, now_ms)
    }
    fn preview_operation_policy(
        &self,
        actor_id: &str,
        expected_rev: i64,
        draft: Value,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.cache
            .preview_operation_policy(actor_id, expected_rev, draft, fingerprint, now_ms)
    }
    fn apply_operation_policy(
        &self,
        input: OperationPolicyApplyInput,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::apply_operation_policy_db(db, f, c, input, fingerprint, now_ms))
    }
    fn create_business_inquiry(
        &self,
        input: NewBusinessInquiryInput,
        now_ms: u64,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::create_business_inquiry_db(db, f, c, input, now_ms, now_iso))
    }
    fn list_business_inquiries_admin(
        &self,
        actor_id: &str,
        status: Option<&str>,
        limit: usize,
    ) -> Result<Value, StorageError> {
        self.cache
            .list_business_inquiries_admin(actor_id, status, limit)
    }
    fn set_business_inquiry_status(
        &self,
        actor_id: &str,
        inquiry_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_community_ops::set_business_inquiry_status_db(db, f, c, actor_id, inquiry_id, status, now_iso))
    }
}
