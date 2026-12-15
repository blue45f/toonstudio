//! Core API 저장소 추상화(`CoreStorage` 트레이트) 및 인메모리 구현.
//! `crates/toonstudio-rust-db`가 준비되면 동일 트레이트 어댑터로 무중단 연결할 수 있다.

use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use std::sync::RwLock;

use crate::crypto::parse_iso8601_ms;
use crate::storage_types::{
    AppConfigRecord, MonthlyCreditsSnapshot, StorageError, StudioArtifactRecord, StudioBlobRecord,
    StudioOperationRecord, StudioProjectGraphRecord, StudioProjectLibraryEntry,
    StudioReviewCommentRecord, StudioReviewRecord, StudioRevisionRecord, TrafficEventRecord,
    UploadChunkRecord, UploadSessionRecord, UserRecord,
};

pub trait CoreStorage: Send + Sync {
    fn is_ready(&self) -> bool;
    fn get_app_config(&self) -> AppConfigRecord;
    fn set_app_config(&self, config: AppConfigRecord) -> Result<(), StorageError>;

    fn is_session_allowed(&self, user_id: &str, session_version: u64) -> bool;
    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord>;
    fn find_user_by_email(&self, email: &str) -> Option<UserRecord>;
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError>;
    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError>;
    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError>;
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError>;
    fn issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError>;
    fn consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError>;
    fn get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry>;
    fn sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError>;

    fn create_project_graph(
        &self,
        actor: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn create_artifact(
        &self,
        actor: &str,
        project_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn get_project_graph(&self, actor: &str, project_id: &str) -> Result<Value, StorageError>;
    fn get_project_by_work(&self, actor: &str, work_id: &str) -> Result<Value, StorageError>;
    fn register_blob(
        &self,
        actor: &str,
        project_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn list_revisions(
        &self,
        actor: &str,
        artifact_id: &str,
    ) -> Result<Vec<StudioRevisionRecord>, StorageError>;
    fn commit_revision(
        &self,
        actor: &str,
        artifact_id: &str,
        expected_head: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn get_revision_conflict(
        &self,
        actor: &str,
        artifact_id: &str,
        base_rev: &str,
        current_rev: &str,
    ) -> Result<Value, StorageError>;
    fn create_conflict_copy(
        &self,
        actor: &str,
        artifact_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn restore_revision(
        &self,
        actor: &str,
        artifact_id: &str,
        target_rev: &str,
        expected_head: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn list_reviews(&self, actor: &str, artifact_id: &str) -> Result<Vec<Value>, StorageError>;
    fn get_review(&self, actor: &str, review_id: &str) -> Result<Value, StorageError>;
    fn create_review(
        &self,
        actor: &str,
        artifact_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn decide_review(
        &self,
        actor: &str,
        review_id: &str,
        status: &str,
    ) -> Result<Value, StorageError>;
    fn assign_reviewers(
        &self,
        actor: &str,
        review_id: &str,
        reviewer_ids: Vec<String>,
    ) -> Result<Value, StorageError>;
    fn create_review_comment(
        &self,
        actor: &str,
        review_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError>;
    fn resolve_review_comment(
        &self,
        actor: &str,
        comment_id: &str,
        resolution_revision_id: &str,
        status: &str,
    ) -> Result<Value, StorageError>;
    fn reopen_review_comment(&self, actor: &str, comment_id: &str) -> Result<Value, StorageError>;

    fn create_upload_session(
        &self,
        session: UploadSessionRecord,
    ) -> Result<UploadSessionRecord, StorageError>;
    fn get_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError>;
    fn put_upload_chunk(
        &self,
        owner: &str,
        session_id: &str,
        chunk_index: u32,
        bytes: Vec<u8>,
        now_ms: u64,
        ttl_ms: u64,
    ) -> Result<(bool, usize, u32, String), StorageError>;
    fn complete_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<Value, StorageError>;
    fn abort_upload_session(
        &self,
        owner: &str,
        session_id: &str,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError>;

    fn record_traffic_event(&self, event: TrafficEventRecord) -> Result<(), StorageError>;
    fn traffic_event_count(&self) -> usize;
    fn get_monthly_credits_snapshot(
        &self,
        user_id: Option<&str>,
        utc_month: &str,
        utc_day: &str,
    ) -> MonthlyCreditsSnapshot;
    fn corrupt_upload_chunk_bytes(&self, session_id: &str, chunk_index: u32) -> bool;
}
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct OneTimeTokenEntry {
    pub user_id: String,
    pub expires_at_ms: u64,
    pub consumed: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct MutationReceiptRecord {
    pub request_hash: String,
    pub response: Value,
}

#[derive(Debug, Default)]
pub(crate) struct StoreInner {
    pub app_config: AppConfigRecord,
    pub users_by_id: HashMap<String, UserRecord>,
    pub user_id_by_email: HashMap<String, String>,
    pub one_time_tokens: HashMap<(String, String), OneTimeTokenEntry>,
    pub project_libraries: HashMap<String, HashMap<String, StudioProjectLibraryEntry>>,

    pub projects: HashMap<String, StudioProjectGraphRecord>,
    pub project_by_work: HashMap<String, String>,
    pub artifacts: HashMap<String, StudioArtifactRecord>,
    pub artifacts_by_project: HashMap<String, Vec<String>>,
    pub revisions: HashMap<String, StudioRevisionRecord>,
    pub revisions_by_artifact: HashMap<String, Vec<String>>,
    pub operations_by_artifact: HashMap<String, Vec<StudioOperationRecord>>,
    pub blobs: HashMap<String, StudioBlobRecord>,
    pub reviews: HashMap<String, StudioReviewRecord>,
    pub reviews_by_artifact: HashMap<String, Vec<String>>,
    pub review_comments: HashMap<String, StudioReviewCommentRecord>,
    pub comments_by_review: HashMap<String, Vec<String>>,
    pub mutation_receipts: HashMap<(String, String, String), MutationReceiptRecord>,

    pub upload_sessions: HashMap<String, UploadSessionRecord>,
    pub upload_chunks: HashMap<(String, u32), UploadChunkRecord>,
    pub source_objects: HashMap<String, Value>,
    pub traffic_events: Vec<TrafficEventRecord>,
    pub user_credits_used: HashMap<(String, String), u64>,
    pub user_gpu_used: HashMap<(String, String), u64>,
    pub pool_gpu_used: HashMap<String, u64>,
}
#[derive(Debug, Default)]
pub struct InMemoryStorage {
    pub(crate) inner: RwLock<StoreInner>,
}

impl InMemoryStorage {
    pub fn new() -> Self {
        Self::default()
    }
}

pub(crate) fn sort_library_entries(entries: &mut [StudioProjectLibraryEntry]) {
    entries.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.last_opened_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.last_opened_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| a.id.cmp(&b.id))
    });
}

pub(crate) fn summarize_upload_chunks(
    inner: &StoreInner,
    session: &UploadSessionRecord,
) -> (Vec<u32>, u64) {
    let mut indexes = Vec::new();
    let mut bytes = 0_u64;
    for idx in 0..session.total_chunks {
        if let Some(chunk) = inner.upload_chunks.get(&(session.id.clone(), idx)) {
            indexes.push(idx);
            bytes += chunk.byte_length as u64;
        }
    }
    (indexes, bytes)
}
impl CoreStorage for InMemoryStorage {
    fn is_ready(&self) -> bool {
        self.inner.read().is_ok()
    }

    fn get_app_config(&self) -> AppConfigRecord {
        self.inner
            .read()
            .map(|g| g.app_config.clone())
            .unwrap_or_default()
    }

    fn set_app_config(&self, config: AppConfigRecord) -> Result<(), StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        g.app_config = config;
        Ok(())
    }

    fn is_session_allowed(&self, user_id: &str, session_version: u64) -> bool {
        if user_id.starts_with("demo-") && session_version == 1 {
            return true;
        }
        let Ok(g) = self.inner.read() else {
            return false;
        };
        let Some(user) = g.users_by_id.get(user_id) else {
            return false;
        };
        user.status == "active" && user.session_version.max(1) == session_version.max(1)
    }

    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord> {
        self.inner.read().ok()?.users_by_id.get(user_id).cloned()
    }

    fn find_user_by_email(&self, email: &str) -> Option<UserRecord> {
        let g = self.inner.read().ok()?;
        let id = g.user_id_by_email.get(email)?;
        g.users_by_id.get(id).cloned()
    }
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        if g.user_id_by_email.contains_key(&user.email) {
            return Ok(false);
        }
        g.user_id_by_email
            .insert(user.email.clone(), user.id.clone());
        g.users_by_id.insert(user.id.clone(), user);
        Ok(true)
    }

    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        let Some(u) = g.users_by_id.get_mut(user_id) else {
            return Ok(false);
        };
        if u.status != "active" {
            return Ok(false);
        }
        u.email_verified_at = Some(verified_at.to_string());
        Ok(true)
    }

    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError> {
        if user_id.starts_with("demo-") {
            return Ok(1);
        }
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        let Some(u) = g.users_by_id.get_mut(user_id) else {
            return Err(StorageError::NotFound("user_not_found".into()));
        };
        u.session_version += 1;
        Ok(u.session_version)
    }
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        let Some(u) = g.users_by_id.get_mut(user_id) else {
            return Err(StorageError::Forbidden("다시 로그인해 주세요.".into()));
        };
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
        Ok((true, u.session_version))
    }

    fn issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        g.one_time_tokens.insert(
            (purpose.to_string(), token_hash.to_string()),
            OneTimeTokenEntry {
                user_id: user_id.to_string(),
                expires_at_ms,
                consumed: false,
            },
        );
        Ok(())
    }

    fn consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        let Some(entry) = g
            .one_time_tokens
            .get_mut(&(purpose.to_string(), token_hash.to_string()))
        else {
            return Ok(None);
        };
        if entry.consumed || entry.expires_at_ms <= now_ms {
            return Ok(None);
        }
        entry.consumed = true;
        Ok(Some(entry.user_id.clone()))
    }
    fn get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry> {
        let Ok(g) = self.inner.read() else {
            return Vec::new();
        };
        let mut list: Vec<StudioProjectLibraryEntry> = g
            .project_libraries
            .get(user_id)
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default();
        sort_library_entries(&mut list);
        list
    }

    fn sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        let deleted: BTreeSet<String> = deleted_ids.into_iter().collect();
        let map = g.project_libraries.entry(user_id.to_string()).or_default();
        for del_id in &deleted {
            map.remove(del_id);
        }
        for entry in incoming {
            if deleted.contains(&entry.id) {
                continue;
            }
            let incoming_ms = parse_iso8601_ms(&entry.updated_at).unwrap_or(0);
            let should_take = match map.get(&entry.id) {
                None => true,
                Some(cur) => incoming_ms >= parse_iso8601_ms(&cur.updated_at).unwrap_or(0),
            };
            if should_take {
                map.insert(entry.id.clone(), entry);
            }
        }
        let mut merged: Vec<StudioProjectLibraryEntry> = map.values().cloned().collect();
        sort_library_entries(&mut merged);
        Ok(merged)
    }
    fn create_project_graph(
        &self,
        actor: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_graph::create_project_graph(&self.inner, actor, idempotency_key, input)
    }
    fn create_artifact(
        &self,
        actor: &str,
        project_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_graph::create_artifact(
            &self.inner,
            actor,
            project_id,
            idempotency_key,
            input,
        )
    }
    fn get_project_graph(&self, actor: &str, project_id: &str) -> Result<Value, StorageError> {
        crate::storage_graph::get_project_graph(&self.inner, actor, project_id)
    }
    fn get_project_by_work(&self, actor: &str, work_id: &str) -> Result<Value, StorageError> {
        crate::storage_graph::get_project_by_work(&self.inner, actor, work_id)
    }
    fn register_blob(
        &self,
        actor: &str,
        project_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_graph::register_blob(&self.inner, actor, project_id, input)
    }
    fn list_revisions(
        &self,
        actor: &str,
        artifact_id: &str,
    ) -> Result<Vec<StudioRevisionRecord>, StorageError> {
        crate::storage_graph::list_revisions(&self.inner, actor, artifact_id)
    }
    fn commit_revision(
        &self,
        actor: &str,
        artifact_id: &str,
        expected_head: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_graph::commit_revision(
            &self.inner,
            actor,
            artifact_id,
            expected_head,
            idempotency_key,
            input,
        )
    }
    fn get_revision_conflict(
        &self,
        actor: &str,
        artifact_id: &str,
        base_rev: &str,
        current_rev: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_graph_recovery::get_revision_conflict(
            &self.inner,
            actor,
            artifact_id,
            base_rev,
            current_rev,
        )
    }
    fn create_conflict_copy(
        &self,
        actor: &str,
        artifact_id: &str,
        idempotency_key: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_graph_recovery::create_conflict_copy(
            &self.inner,
            actor,
            artifact_id,
            idempotency_key,
            input,
        )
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
        crate::storage_graph_recovery::restore_revision(
            &self.inner,
            actor,
            artifact_id,
            target_rev,
            expected_head,
            idempotency_key,
            input,
        )
    }
    fn list_reviews(&self, actor: &str, artifact_id: &str) -> Result<Vec<Value>, StorageError> {
        crate::storage_reviews::list_reviews(&self.inner, actor, artifact_id)
    }
    fn get_review(&self, actor: &str, review_id: &str) -> Result<Value, StorageError> {
        crate::storage_reviews::get_review(&self.inner, actor, review_id)
    }
    fn create_review(
        &self,
        actor: &str,
        artifact_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_reviews::create_review(&self.inner, actor, artifact_id, input)
    }
    fn decide_review(
        &self,
        actor: &str,
        review_id: &str,
        status: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_reviews::decide_review(&self.inner, actor, review_id, status)
    }
    fn assign_reviewers(
        &self,
        actor: &str,
        review_id: &str,
        reviewer_ids: Vec<String>,
    ) -> Result<Value, StorageError> {
        crate::storage_reviews::assign_reviewers(&self.inner, actor, review_id, reviewer_ids)
    }
    fn create_review_comment(
        &self,
        actor: &str,
        review_id: &str,
        input: &Value,
    ) -> Result<Value, StorageError> {
        crate::storage_reviews::create_review_comment(&self.inner, actor, review_id, input)
    }
    fn resolve_review_comment(
        &self,
        actor: &str,
        comment_id: &str,
        resolution_revision_id: &str,
        status: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_reviews::resolve_review_comment(
            &self.inner,
            actor,
            comment_id,
            resolution_revision_id,
            status,
        )
    }
    fn reopen_review_comment(&self, actor: &str, comment_id: &str) -> Result<Value, StorageError> {
        crate::storage_reviews::reopen_review_comment(&self.inner, actor, comment_id)
    }
    fn create_upload_session(
        &self,
        session: UploadSessionRecord,
    ) -> Result<UploadSessionRecord, StorageError> {
        crate::storage_uploads::create_upload_session(&self.inner, session)
    }
    fn get_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        crate::storage_uploads::get_upload_session(&self.inner, owner, session_id, now_ms)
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
        crate::storage_uploads::put_upload_chunk(
            &self.inner,
            owner,
            session_id,
            chunk_index,
            bytes,
            now_ms,
            ttl_ms,
        )
    }
    fn complete_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        crate::storage_uploads::complete_upload_session(&self.inner, owner, session_id, now_ms)
    }
    fn abort_upload_session(
        &self,
        owner: &str,
        session_id: &str,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        crate::storage_uploads::abort_upload_session(&self.inner, owner, session_id)
    }

    fn record_traffic_event(&self, event: TrafficEventRecord) -> Result<(), StorageError> {
        let mut g = self
            .inner
            .write()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        if g.traffic_events.len() >= 50_000 {
            g.traffic_events.drain(..10_000);
        }
        g.traffic_events.push(event);
        Ok(())
    }

    fn traffic_event_count(&self) -> usize {
        self.inner
            .read()
            .map(|g| g.traffic_events.len())
            .unwrap_or(0)
    }

    fn get_monthly_credits_snapshot(
        &self,
        user_id: Option<&str>,
        utc_month: &str,
        _utc_day: &str,
    ) -> MonthlyCreditsSnapshot {
        let Ok(g) = self.inner.read() else {
            return MonthlyCreditsSnapshot {
                source: "in-memory".into(),
                plan_id: "free".into(),
                base_monthly_credits: 100,
                activity_earned_credits: 0,
                daily_activity_earned_credits: 0,
                used_credits: 0,
                gpu_pool_used_credits: 0,
                gpu_pool_total_used_credits: 0,
            };
        };
        let used = user_id
            .and_then(|u| {
                g.user_credits_used
                    .get(&(u.to_string(), utc_month.to_string()))
                    .copied()
            })
            .unwrap_or(0);
        let gpu_used = user_id
            .and_then(|u| {
                g.user_gpu_used
                    .get(&(u.to_string(), utc_month.to_string()))
                    .copied()
            })
            .unwrap_or(0);
        let pool_total = g.pool_gpu_used.get(utc_month).copied().unwrap_or(0);
        MonthlyCreditsSnapshot {
            source: "in-memory".into(),
            plan_id: "free".into(),
            base_monthly_credits: 100,
            activity_earned_credits: 0,
            daily_activity_earned_credits: 0,
            used_credits: used,
            gpu_pool_used_credits: gpu_used,
            gpu_pool_total_used_credits: pool_total,
        }
    }

    fn corrupt_upload_chunk_bytes(&self, session_id: &str, chunk_index: u32) -> bool {
        let Ok(mut g) = self.inner.write() else {
            return false;
        };
        if let Some(chunk) = g
            .upload_chunks
            .get_mut(&(session_id.to_string(), chunk_index))
        {
            if let Some(first) = chunk.bytes.first_mut() {
                *first ^= 0xff;
            }
            return true;
        }
        false
    }
}
