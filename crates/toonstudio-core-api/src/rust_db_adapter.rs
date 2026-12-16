//! `toonstudio-rust-db` ACID MVCC + WAL 스토리지 엔진과 `CoreStorage` 트레이트 통합 어댑터.

use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use toonstudio_rust_db::{CheckpointStats, DbValue, ExecuteOutput, ToonDb, ToonDbError, TxnId};

use crate::crypto::{parse_iso8601_ms, unix_timestamp_ms};
use crate::rust_db_graph_sync::{
    capture_graph_backup, keys_for_artifact_rev, keys_for_create_artifact, keys_for_create_project,
    keys_for_review_or_comment, persist_graph_keys_in_txn, restore_graph_backup, GraphTouchedKeys,
};
use crate::rust_db_hydration::{init_and_hydrate, DbHandle, StoredToken};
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
    db: Mutex<DbHandle>,
    cache: InMemoryStorage,
    backend_label: String,
    fail_next_writes: AtomicUsize,
}

impl RustDbStorage {
    pub fn open_in_memory() -> Result<Self, ToonDbError> {
        let mut handle = DbHandle::InMemory(ToonDb::open_in_memory()?);
        let cache = InMemoryStorage::new();
        init_and_hydrate(&mut handle, &cache)?;
        Ok(Self {
            db: Mutex::new(handle),
            cache,
            backend_label: "toonstudio-rust-db (in-memory-wal)".to_string(),
            fail_next_writes: AtomicUsize::new(0),
        })
    }

    pub fn open_file(path: impl AsRef<Path>) -> Result<Self, ToonDbError> {
        let mut handle = DbHandle::File(ToonDb::open(path)?);
        let cache = InMemoryStorage::new();
        init_and_hydrate(&mut handle, &cache)?;
        Ok(Self {
            db: Mutex::new(handle),
            cache,
            backend_label: "toonstudio-rust-db (file-wal)".to_string(),
            fail_next_writes: AtomicUsize::new(0),
        })
    }

    pub fn open_from_env() -> Result<Self, ToonDbError> {
        if let Ok(path) = std::env::var("TOONSTUDIO_RUST_DB_PATH") {
            let trimmed = path.trim();
            if !trimmed.is_empty() {
                return Self::open_file(trimmed);
            }
        }
        Self::open_in_memory()
    }

    pub fn backend_label(&self) -> &str {
        &self.backend_label
    }

    pub fn set_fail_next_writes(&self, count: usize) {
        self.fail_next_writes.store(count, Ordering::SeqCst);
    }

    pub fn execute_sql(&self, sql: &str, params: &[DbValue]) -> Result<ExecuteOutput, ToonDbError> {
        let mut db = self
            .db
            .lock()
            .map_err(|_| ToonDbError::Io("db lock poisoned".into()))?;
        db.execute(sql, params)
    }

    pub fn checkpoint(&self) -> Result<CheckpointStats, ToonDbError> {
        let mut db = self
            .db
            .lock()
            .map_err(|_| ToonDbError::Io("db lock poisoned".into()))?;
        db.checkpoint()
    }
}

pub(crate) fn upsert_kv_txn<T: Serialize>(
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

pub(crate) fn persist_user_txn(
    db: &mut DbHandle,
    txn: TxnId,
    u: &UserRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "user", &u.id, u)?;
    let verified_ts = u.email_verified_at.as_deref().and_then(parse_iso8601_ms);
    let created_ts = parse_iso8601_ms(&u.created_at).unwrap_or(0);
    let role_json = serde_json::to_string(
        u.creator_role_profile
            .as_ref()
            .unwrap_or(&Value::Object(Default::default())),
    )
    .unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO \"user\" (id, name, email, emailVerified, image, role, status, sessionVersion, passwordHash, creatorRoleProfile, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        &[
            DbValue::Text(u.id.clone()),
            u.name.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(u.email.clone()),
            verified_ts.map(DbValue::Int64).unwrap_or(DbValue::Null),
            u.image.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(u.role.clone()),
            DbValue::Text(u.status.clone()),
            DbValue::Int64(u.session_version as i64),
            u.password_hash.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(role_json),
            DbValue::Int64(created_ts),
        ],
    )?;
    Ok(())
}

impl RustDbStorage {
    fn lock_db(&self) -> Result<std::sync::MutexGuard<'_, DbHandle>, StorageError> {
        self.db
            .lock()
            .map_err(|_| StorageError::Unavailable("db lock poisoned".into()))
    }

    fn exec_graph_op<F>(&self, keys: GraphTouchedKeys, cache_op: F) -> Result<Value, StorageError>
    where
        F: FnOnce(&InMemoryStorage) -> Result<Value, StorageError>,
    {
        let mut db = self.lock_db()?;
        let backup = capture_graph_backup(&self.cache.inner, &keys);
        let out = cache_op(&self.cache)?;
        if out.get("replayed").and_then(Value::as_bool) == Some(true) {
            return Ok(out);
        }
        if let Err(err) = db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_graph_keys_in_txn(h, txn, &self.cache.inner, &keys)
        }) {
            restore_graph_backup(&self.cache.inner, backup);
            return Err(err);
        }
        Ok(out)
    }
}

impl CoreStorage for RustDbStorage {
    fn is_ready(&self) -> bool {
        self.db.lock().is_ok() && self.cache.is_ready()
    }
    fn get_app_config(&self) -> AppConfigRecord {
        self.cache.get_app_config()
    }
    fn set_app_config(&self, config: AppConfigRecord) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(h, txn, "app_config", "singleton", &config)
        })?;
        self.cache.set_app_config(config)
    }
    fn is_session_allowed(&self, user_id: &str, session_version: u64) -> bool {
        self.cache.is_session_allowed(user_id, session_version)
    }
    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord> {
        self.cache.find_user_by_id(user_id)
    }
    fn find_user_by_email(&self, email: &str) -> Option<UserRecord> {
        self.cache.find_user_by_email(email)
    }
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        if self.cache.find_user_by_email(&user.email).is_some() {
            return Ok(false);
        }
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &user)
        })?;
        self.cache.create_user(user)
    }
    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let Some(mut u) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        if u.status != "active" {
            return Ok(false);
        }
        u.email_verified_at = Some(verified_at.to_string());
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        self.cache.verify_user_email(user_id, verified_at)
    }
    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError> {
        if user_id.starts_with("demo-") {
            return Ok(1);
        }
        let mut db = self.lock_db()?;
        let mut u = self
            .cache
            .find_user_by_id(user_id)
            .ok_or_else(|| StorageError::NotFound("user_not_found".into()))?;
        u.session_version += 1;
        let next_ver = u.session_version;
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let _ = self.cache.revoke_user_sessions(user_id)?;
        Ok(next_ver)
    }
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError> {
        let mut db = self.lock_db()?;
        let mut u = self
            .cache
            .find_user_by_id(user_id)
            .ok_or_else(|| StorageError::Forbidden("다시 로그인해 주세요.".into()))?;
        if !u.linked_providers.contains(provider) {
            return Ok((false, u.session_version));
        }
        let method_count = u.linked_providers.len() + usize::from(u.password_hash.is_some());
        if method_count <= 1 {
            return Err(StorageError::Conflict {
                code: "LAST_LOGIN_METHOD".into(),
                message:
                    "마지막 로그인 수단은 해제할 수 없어요. 다른 로그인 수단을 먼저 연결해 주세요."
                        .into(),
                details: None,
            });
        }
        u.linked_providers.remove(provider);
        u.session_version += 1;
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        self.cache.unlink_provider(user_id, provider)
    }
    fn issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        let tok = StoredToken {
            purpose: purpose.to_string(),
            token_hash: token_hash.to_string(),
            entry: OneTimeTokenEntry {
                user_id: user_id.to_string(),
                expires_at_ms,
                consumed: false,
            },
        };
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(
                h,
                txn,
                "one_time_token",
                &format!("{purpose}:{token_hash}"),
                &tok,
            )
        })?;
        self.cache
            .issue_one_time_token(purpose, user_id, token_hash, expires_at_ms)
    }
    fn consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError> {
        let mut db = self.lock_db()?;
        let existing = self.cache.inner.read().ok().and_then(|g| {
            g.one_time_tokens
                .get(&(purpose.to_string(), token_hash.to_string()))
                .cloned()
        });
        let Some(mut entry) = existing else {
            return Ok(None);
        };
        if entry.consumed || entry.expires_at_ms <= now_ms {
            return Ok(None);
        }
        entry.consumed = true;
        let tok = StoredToken {
            purpose: purpose.to_string(),
            token_hash: token_hash.to_string(),
            entry: entry.clone(),
        };
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(
                h,
                txn,
                "one_time_token",
                &format!("{purpose}:{token_hash}"),
                &tok,
            )
        })?;
        self.cache
            .consume_one_time_token(purpose, token_hash, now_ms)
    }
    fn get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry> {
        self.cache.get_project_library(user_id)
    }
    fn sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
        let mut db = self.lock_db()?;
        let prev_map = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .project_libraries
            .get(user_id)
            .cloned();
        let merged = self
            .cache
            .sync_project_library(user_id, incoming, deleted_ids.clone())?;
        let now = unix_timestamp_ms() as i64;
        let res = db.with_txn(&self.fail_next_writes, |h, txn| {
            for del in &deleted_ids {
                h.execute_in_txn(
                    txn,
                    "DELETE FROM core_state_kv WHERE ns = 'project_library' AND k = $1",
                    &[DbValue::Text(format!("{user_id}:{del}"))],
                )?;
                h.execute_in_txn(
                    txn,
                    "DELETE FROM studio_project_library WHERE userId = $1 AND projectId = $2",
                    &[DbValue::Text(user_id.into()), DbValue::Text(del.clone())],
                )?;
            }
            for entry in &merged {
                upsert_kv_txn(h, txn, "project_library", &format!("{user_id}:{}", entry.id), entry)?;
                let j = serde_json::to_string(entry)
                    .map_err(|e| ToonDbError::Serialization(e.to_string()))?;
                let upd = parse_iso8601_ms(&entry.updated_at).unwrap_or(now);
                h.execute_in_txn(
                    txn,
                    "INSERT OR REPLACE INTO studio_project_library (userId, projectId, entryJson, entryUpdatedAt, syncedAt) VALUES ($1, $2, $3, $4, $5)",
                    &[DbValue::Text(user_id.into()), DbValue::Text(entry.id.clone()), DbValue::Text(j), DbValue::Int64(upd), DbValue::Int64(now)],
                )?;
            }
            Ok(())
        });
        if let Err(err) = res {
            if let Ok(mut g) = self.cache.inner.write() {
                match prev_map {
                    Some(m) => {
                        g.project_libraries.insert(user_id.to_string(), m);
                    }
                    None => {
                        g.project_libraries.remove(user_id);
                    }
                }
            }
            return Err(err);
        }
        Ok(merged)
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
        let mut db = self.lock_db()?;
        crate::rust_db_uploads::create_upload_session_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            session,
        )
    }
    fn get_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        self.cache.get_upload_session(owner, session_id, now_ms)
    }
    fn put_upload_chunk(
        &self,
        owner: &str,
        session_id: &str,
        chunk_index: u32,
        bytes: Vec<u8>,
        now_ms: u64,
        ttl_ms: u64,
    ) -> Result<(bool, usize, u32, String), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_uploads::put_upload_chunk_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            crate::rust_db_uploads::PutUploadChunkCmd {
                owner,
                session_id,
                chunk_index,
                bytes,
                now_ms,
                ttl_ms,
            },
        )
    }
    fn complete_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_uploads::complete_upload_session_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            owner,
            session_id,
            now_ms,
        )
    }
    fn abort_upload_session(
        &self,
        owner: &str,
        session_id: &str,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_uploads::abort_upload_session_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            owner,
            session_id,
        )
    }
    fn record_traffic_event(&self, event: TrafficEventRecord) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        let id = format!(
            "tr_{}_{}",
            unix_timestamp_ms(),
            self.cache.traffic_event_count() + 1
        );
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(h, txn, "traffic_event", &id, &event)?;
            h.execute_in_txn(
                txn,
                "INSERT OR REPLACE INTO traffic_analytics_event (id, occurredAt, visitorHash, sessionHash, path, source, medium, deviceType, isBot) VALUES ($1, $2, $3, $4, $5, 'web', 'direct', 'desktop', 0)",
                &[
                    DbValue::Text(id.clone()),
                    DbValue::Text(event.occurred_at.clone()),
                    DbValue::Text(event.visitor_hash.clone()),
                    DbValue::Text(event.session_hash.clone()),
                    DbValue::Text(event.path.clone()),
                ],
            )?;
            Ok(())
        })?;
        self.cache.record_traffic_event(event)
    }
    fn traffic_event_count(&self) -> usize {
        self.cache.traffic_event_count()
    }
    fn get_monthly_credits_snapshot(
        &self,
        user_id: Option<&str>,
        utc_month: &str,
        utc_day: &str,
    ) -> MonthlyCreditsSnapshot {
        let mut snap = self
            .cache
            .get_monthly_credits_snapshot(user_id, utc_month, utc_day);
        snap.source = "toonstudio-rust-db".into();
        snap
    }
    fn corrupt_upload_chunk_bytes(&self, session_id: &str, chunk_index: u32) -> bool {
        let Ok(mut db) = self.lock_db() else {
            return false;
        };
        if !self
            .cache
            .corrupt_upload_chunk_bytes(session_id, chunk_index)
        {
            return false;
        }
        let chunk_snap = self.cache.inner.read().ok().and_then(|g| {
            g.upload_chunks
                .get(&(session_id.to_string(), chunk_index))
                .cloned()
        });
        if let Some(chunk) = chunk_snap {
            return db
                .with_txn(&self.fail_next_writes, |h, txn| {
                    crate::rust_db_uploads::persist_upload_chunk_txn(
                        h,
                        txn,
                        session_id,
                        chunk_index,
                        &chunk.sha256,
                        &chunk.bytes,
                    )
                })
                .is_ok();
        }
        false
    }

    fn traffic_events_snapshot(&self) -> Vec<TrafficEventRecord> {
        self.cache.traffic_events_snapshot()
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
        let mut db = self.lock_db()?;
        crate::rust_db_domains::update_user_profile_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            patch,
        )
    }
    fn soft_delete_user(&self, uid: &str, now_iso: &str) -> Result<String, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::soft_delete_user_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            now_iso,
        )
    }
    fn upsert_me_review(&self, uid: &str, input: MeReviewInput) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::upsert_me_review_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            input,
        )
    }
    fn delete_me_review(&self, uid: &str, title_id: &str) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::delete_me_review_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            title_id,
        )
    }
    fn toggle_me_review_like(&self, uid: &str, review_id: &str) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::toggle_me_review_like_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            review_id,
        )
    }
    fn upsert_me_rating(
        &self,
        uid: &str,
        title_id: &str,
        value_x10: Option<i32>,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::upsert_me_rating_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            title_id,
            value_x10,
            now_iso,
        )
    }
    fn upsert_me_read(
        &self,
        uid: &str,
        title_id: &str,
        state: Option<String>,
    ) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::upsert_me_read_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            title_id,
            state,
        )
    }
    fn toggle_me_subscription(&self, uid: &str, title_id: &str) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::toggle_me_subscription_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            title_id,
        )
    }
    fn mutate_me_collection(
        &self,
        uid: &str,
        cmd: CollectionMutationCommand,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::mutate_me_collection_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            cmd,
            now_iso,
        )
    }
    fn merge_me_data(
        &self,
        uid: &str,
        input: MeMergeInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_domains::merge_me_data_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            input,
            now_iso,
        )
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
        let mut db = self.lock_db()?;
        crate::rust_db_domains::save_canon_characters_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            owner_id,
            base_rev,
            doc,
            now_iso,
        )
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
        let mut db = self.lock_db()?;
        crate::rust_db_domains::save_comic_world_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            owner_id,
            base_rev,
            doc,
            now_iso,
        )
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
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::create_feedback_post_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            uid,
            input,
            now_iso,
        )
    }
    fn list_feedback_replies(&self, post_id: &str) -> Result<Vec<Value>, StorageError> {
        self.cache.list_feedback_replies(post_id)
    }
    fn create_feedback_reply(
        &self,
        input: NewFeedbackReplyInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::create_feedback_reply_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            input,
            now_iso,
        )
    }
    fn set_feedback_vote(
        &self,
        post_id: &str,
        uid: &str,
        voted: bool,
    ) -> Result<(bool, usize), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::set_feedback_vote_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            post_id,
            uid,
            voted,
        )
    }
    fn update_feedback_progress(
        &self,
        input: FeedbackProgressUpdateInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::update_feedback_progress_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            input,
            now_iso,
        )
    }
    fn accept_participation(&self, rec: ParticipationRecord) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::accept_participation_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            rec,
        )
    }
    fn withdraw_participation(
        &self,
        submission_id: &str,
        withdrawal_hash: &str,
        now_ms: u64,
    ) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::withdraw_participation_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            submission_id,
            withdrawal_hash,
            now_ms,
        )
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
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::apply_operation_policy_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            input,
            fingerprint,
            now_ms,
        )
    }
    fn create_business_inquiry(
        &self,
        input: NewBusinessInquiryInput,
        now_ms: u64,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::create_business_inquiry_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            input,
            now_ms,
            now_iso,
        )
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
        let mut db = self.lock_db()?;
        crate::rust_db_community_ops::set_business_inquiry_status_db(
            &mut db,
            &self.fail_next_writes,
            &self.cache,
            actor_id,
            inquiry_id,
            status,
            now_iso,
        )
    }
}
