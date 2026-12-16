//! Core API 저장소 추상화(`CoreStorage` 트레이트) 및 인메모리 구현.
//! `crates/toonstudio-rust-db`가 준비되면 동일 트레이트 어댑터로 무중단 연결할 수 있다.

use serde_json::Value;
use std::sync::RwLock;

use crate::storage_domain_types::{
    CanonSnapshotRecord, CollectionMutationCommand, ComicWorldSnapshotRecord, FeedbackListFilter,
    FeedbackProgressUpdateInput, MeMergeInput, NewBusinessInquiryInput, NewFeedbackPostInput,
    NewFeedbackReplyInput, OperationPolicyApplyInput, ParticipationRecord, UserProfilePatch,
};
pub(crate) use crate::storage_inner::{
    summarize_upload_chunks, MutationReceiptRecord, OneTimeTokenEntry, StoreInner,
};
use crate::storage_types::{
    AppConfigRecord, MonthlyCreditsSnapshot, StorageError, StudioProjectLibraryEntry,
    StudioRevisionRecord, TrafficEventRecord, UploadSessionRecord, UserRecord,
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
    fn traffic_events_snapshot(&self) -> Vec<TrafficEventRecord>;
    fn check_rate_limit(&self, key: &str, limit: usize, window_ms: u64, now_ms: u64) -> bool;

    fn get_me_snapshot(&self, uid: &str) -> Result<Value, StorageError>;
    fn update_user_profile(
        &self,
        uid: &str,
        patch: UserProfilePatch,
    ) -> Result<UserRecord, StorageError>;
    fn soft_delete_user(&self, uid: &str, now_iso: &str) -> Result<String, StorageError>;
    fn upsert_me_review(
        &self,
        uid: &str,
        input: crate::storage_domain_types::MeReviewInput,
    ) -> Result<(), StorageError>;
    fn delete_me_review(&self, uid: &str, title_id: &str) -> Result<(), StorageError>;
    fn toggle_me_review_like(&self, uid: &str, review_id: &str) -> Result<bool, StorageError>;
    fn upsert_me_rating(
        &self,
        uid: &str,
        title_id: &str,
        value_x10: Option<i32>,
        now_iso: &str,
    ) -> Result<(), StorageError>;
    fn upsert_me_read(
        &self,
        uid: &str,
        title_id: &str,
        state: Option<String>,
    ) -> Result<(), StorageError>;
    fn toggle_me_subscription(&self, uid: &str, title_id: &str) -> Result<bool, StorageError>;
    fn mutate_me_collection(
        &self,
        uid: &str,
        cmd: CollectionMutationCommand,
        now_iso: &str,
    ) -> Result<Value, StorageError>;
    fn merge_me_data(
        &self,
        uid: &str,
        input: MeMergeInput,
        now_iso: &str,
    ) -> Result<Value, StorageError>;
    fn get_canon_characters(&self, owner_id: &str) -> Result<CanonSnapshotRecord, StorageError>;
    fn save_canon_characters(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<CanonSnapshotRecord, StorageError>;
    fn get_comic_world(&self, owner_id: &str) -> Result<ComicWorldSnapshotRecord, StorageError>;
    fn save_comic_world(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<ComicWorldSnapshotRecord, StorageError>;

    fn list_feedback_posts(&self, filter: FeedbackListFilter) -> Result<Value, StorageError>;
    fn get_feedback_post(
        &self,
        post_id: &str,
        viewer_id: Option<&str>,
    ) -> Result<Value, StorageError>;
    fn create_feedback_post(
        &self,
        uid: &str,
        input: NewFeedbackPostInput,
        now_iso: &str,
    ) -> Result<Value, StorageError>;
    fn list_feedback_replies(&self, post_id: &str) -> Result<Vec<Value>, StorageError>;
    fn create_feedback_reply(
        &self,
        input: NewFeedbackReplyInput,
        now_iso: &str,
    ) -> Result<Value, StorageError>;
    fn set_feedback_vote(
        &self,
        post_id: &str,
        uid: &str,
        voted: bool,
    ) -> Result<(bool, usize), StorageError>;
    fn update_feedback_progress(
        &self,
        input: FeedbackProgressUpdateInput,
        now_iso: &str,
    ) -> Result<Value, StorageError>;

    fn accept_participation(&self, rec: ParticipationRecord) -> Result<bool, StorageError>;
    fn withdraw_participation(
        &self,
        submission_id: &str,
        withdrawal_hash: &str,
        now_ms: u64,
    ) -> Result<bool, StorageError>;
    fn summarize_participation(&self, now_ms: u64) -> Result<Value, StorageError>;
    fn list_participation_admin(
        &self,
        actor_id: &str,
        limit: usize,
        before: Option<&str>,
        now_ms: u64,
    ) -> Result<Vec<Value>, StorageError>;

    fn get_operation_policy_public(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError>;
    fn get_operation_policy_admin(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError>;
    fn preview_operation_policy(
        &self,
        actor_id: &str,
        expected_rev: i64,
        draft: Value,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError>;
    fn apply_operation_policy(
        &self,
        input: OperationPolicyApplyInput,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError>;

    fn create_business_inquiry(
        &self,
        input: NewBusinessInquiryInput,
        now_ms: u64,
        now_iso: &str,
    ) -> Result<(), StorageError>;
    fn list_business_inquiries_admin(
        &self,
        actor_id: &str,
        status: Option<&str>,
        limit: usize,
    ) -> Result<Value, StorageError>;
    fn set_business_inquiry_status(
        &self,
        actor_id: &str,
        inquiry_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<Value, StorageError>;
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
        crate::storage_inner::is_session_allowed(&self.inner, user_id, session_version)
    }
    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord> {
        self.inner.read().ok()?.users_by_id.get(user_id).cloned()
    }
    fn find_user_by_email(&self, email: &str) -> Option<UserRecord> {
        let g = self.inner.read().ok()?;
        g.users_by_id.get(g.user_id_by_email.get(email)?).cloned()
    }
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError> {
        crate::storage_inner::create_user(&self.inner, user)
    }
    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError> {
        crate::storage_inner::verify_user_email(&self.inner, user_id, verified_at)
    }
    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError> {
        crate::storage_inner::revoke_user_sessions(&self.inner, user_id)
    }
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError> {
        crate::storage_inner::unlink_provider(&self.inner, user_id, provider)
    }
    fn issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError> {
        crate::storage_inner::issue_one_time_token(
            &self.inner,
            purpose,
            user_id,
            token_hash,
            expires_at_ms,
        )
    }
    fn consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError> {
        crate::storage_inner::consume_one_time_token(&self.inner, purpose, token_hash, now_ms)
    }
    fn get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry> {
        crate::storage_inner::get_project_library(&self.inner, user_id)
    }
    fn sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
        crate::storage_inner::sync_project_library(&self.inner, user_id, incoming, deleted_ids)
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

    fn traffic_events_snapshot(&self) -> Vec<TrafficEventRecord> {
        self.inner
            .read()
            .map(|g| g.traffic_events.clone())
            .unwrap_or_default()
    }
    fn check_rate_limit(&self, key: &str, limit: usize, window_ms: u64, now_ms: u64) -> bool {
        crate::storage_community_ops::check_rate_limit(&self.inner, key, limit, window_ms, now_ms)
    }
    fn get_me_snapshot(&self, uid: &str) -> Result<Value, StorageError> {
        crate::storage_me::get_me_snapshot(&self.inner, uid)
    }
    fn update_user_profile(
        &self,
        uid: &str,
        patch: UserProfilePatch,
    ) -> Result<UserRecord, StorageError> {
        crate::storage_me::update_user_profile(&self.inner, uid, patch)
    }
    fn soft_delete_user(&self, uid: &str, now_iso: &str) -> Result<String, StorageError> {
        crate::storage_me::soft_delete_user_inner(&self.inner, uid, now_iso)
            .map(|(_, u)| u.deleted_at.unwrap_or_else(|| now_iso.to_string()))
    }
    fn upsert_me_review(
        &self,
        uid: &str,
        input: crate::storage_domain_types::MeReviewInput,
    ) -> Result<(), StorageError> {
        crate::storage_me::upsert_me_review(&self.inner, uid, input).map(|_| ())
    }
    fn delete_me_review(&self, uid: &str, title_id: &str) -> Result<(), StorageError> {
        crate::storage_me::delete_me_review(&self.inner, uid, title_id)
    }
    fn toggle_me_review_like(&self, uid: &str, review_id: &str) -> Result<bool, StorageError> {
        crate::storage_me::toggle_me_review_like(&self.inner, uid, review_id)
    }
    fn upsert_me_rating(
        &self,
        uid: &str,
        title_id: &str,
        value_x10: Option<i32>,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        crate::storage_me::upsert_me_rating(&self.inner, uid, title_id, value_x10, now_iso)
            .map(|_| ())
    }
    fn upsert_me_read(
        &self,
        uid: &str,
        title_id: &str,
        state: Option<String>,
    ) -> Result<(), StorageError> {
        crate::storage_me::upsert_me_read(&self.inner, uid, title_id, state).map(|_| ())
    }
    fn toggle_me_subscription(&self, uid: &str, title_id: &str) -> Result<bool, StorageError> {
        crate::storage_me::toggle_me_subscription(&self.inner, uid, title_id)
    }
    fn mutate_me_collection(
        &self,
        uid: &str,
        cmd: CollectionMutationCommand,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_me::mutate_me_collection(&self.inner, uid, cmd, now_iso).map(|(v, _, _)| v)
    }
    fn merge_me_data(
        &self,
        uid: &str,
        input: MeMergeInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_me::merge_me_data(&self.inner, uid, input, now_iso).map(|(v, _)| v)
    }
    fn get_canon_characters(&self, owner_id: &str) -> Result<CanonSnapshotRecord, StorageError> {
        crate::storage_me::get_canon_characters(&self.inner, owner_id)
    }
    fn save_canon_characters(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<CanonSnapshotRecord, StorageError> {
        crate::storage_me::save_canon_characters(&self.inner, owner_id, base_rev, doc, now_iso)
    }
    fn get_comic_world(&self, owner_id: &str) -> Result<ComicWorldSnapshotRecord, StorageError> {
        crate::storage_me::get_comic_world(&self.inner, owner_id)
    }
    fn save_comic_world(
        &self,
        owner_id: &str,
        base_rev: i64,
        doc: Value,
        now_iso: &str,
    ) -> Result<ComicWorldSnapshotRecord, StorageError> {
        crate::storage_me::save_comic_world(&self.inner, owner_id, base_rev, doc, now_iso)
    }
    fn list_feedback_posts(&self, filter: FeedbackListFilter) -> Result<Value, StorageError> {
        crate::storage_community_ops::list_feedback_posts(&self.inner, &filter)
    }
    fn get_feedback_post(
        &self,
        post_id: &str,
        viewer_id: Option<&str>,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::get_feedback_post(&self.inner, post_id, viewer_id)
    }
    fn create_feedback_post(
        &self,
        uid: &str,
        input: NewFeedbackPostInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::create_feedback_post(&self.inner, uid, input, now_iso)
            .map(|(_, v)| v)
    }
    fn list_feedback_replies(&self, post_id: &str) -> Result<Vec<Value>, StorageError> {
        crate::storage_community_ops::list_feedback_replies(&self.inner, post_id)
    }
    fn create_feedback_reply(
        &self,
        input: NewFeedbackReplyInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::create_feedback_reply(&self.inner, input, now_iso)
            .map(|(_, _, v)| v)
    }
    fn set_feedback_vote(
        &self,
        post_id: &str,
        uid: &str,
        voted: bool,
    ) -> Result<(bool, usize), StorageError> {
        crate::storage_community_ops::set_feedback_vote(&self.inner, post_id, uid, voted)
    }
    fn update_feedback_progress(
        &self,
        input: FeedbackProgressUpdateInput,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::update_feedback_progress(&self.inner, input, now_iso)
            .map(|(_, _, v)| v)
    }
    fn accept_participation(&self, rec: ParticipationRecord) -> Result<bool, StorageError> {
        crate::storage_community_ops::accept_participation(&self.inner, rec)
            .map(|(accepted, _)| accepted)
    }
    fn withdraw_participation(
        &self,
        submission_id: &str,
        withdrawal_hash: &str,
        now_ms: u64,
    ) -> Result<bool, StorageError> {
        crate::storage_community_ops::withdraw_participation(
            &self.inner,
            submission_id,
            withdrawal_hash,
            now_ms,
        )
    }
    fn summarize_participation(&self, now_ms: u64) -> Result<Value, StorageError> {
        crate::storage_community_ops::summarize_participation(&self.inner, now_ms)
    }
    fn list_participation_admin(
        &self,
        actor_id: &str,
        limit: usize,
        before: Option<&str>,
        now_ms: u64,
    ) -> Result<Vec<Value>, StorageError> {
        crate::storage_community_ops::list_participation_admin(
            &self.inner,
            actor_id,
            limit,
            before,
            now_ms,
        )
    }
    fn get_operation_policy_public(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::get_operation_policy_public(
            &self.inner,
            actor_id,
            fingerprint,
            now_ms,
        )
    }
    fn get_operation_policy_admin(
        &self,
        actor_id: &str,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::get_operation_policy_admin(
            &self.inner,
            actor_id,
            fingerprint,
            now_ms,
        )
    }
    fn preview_operation_policy(
        &self,
        actor_id: &str,
        expected_rev: i64,
        draft: Value,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::preview_operation_policy(
            &self.inner,
            actor_id,
            expected_rev,
            draft,
            fingerprint,
            now_ms,
        )
    }
    fn apply_operation_policy(
        &self,
        input: OperationPolicyApplyInput,
        fingerprint: Option<&str>,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::apply_operation_policy(
            &self.inner,
            input,
            fingerprint,
            now_ms,
        )
        .map(|(v, _)| v)
    }
    fn create_business_inquiry(
        &self,
        input: NewBusinessInquiryInput,
        now_ms: u64,
        now_iso: &str,
    ) -> Result<(), StorageError> {
        crate::storage_community_ops::create_business_inquiry(&self.inner, input, now_ms, now_iso)
            .map(|_| ())
    }
    fn list_business_inquiries_admin(
        &self,
        actor_id: &str,
        status: Option<&str>,
        limit: usize,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::list_business_inquiries_admin(
            &self.inner,
            actor_id,
            status,
            limit,
        )
    }
    fn set_business_inquiry_status(
        &self,
        actor_id: &str,
        inquiry_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<Value, StorageError> {
        crate::storage_community_ops::set_business_inquiry_status(
            &self.inner,
            actor_id,
            inquiry_id,
            status,
            now_iso,
        )
        .map(|(_, v)| v)
    }
}
