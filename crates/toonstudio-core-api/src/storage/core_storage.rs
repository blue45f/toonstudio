use super::*;
pub trait CoreStorage: Send + Sync {
    /// Optional durable domain snapshots; memory-only test stores have no backing journal.
    fn domain_store(&self) -> Option<&dyn crate::routes::domain_store::DomainStore> {
        None
    }
    fn is_ready(&self) -> bool;
    fn get_app_config(&self) -> AppConfigRecord;
    fn set_app_config(&self, config: AppConfigRecord) -> Result<(), StorageError>;

    fn is_session_allowed(&self, user_id: &str, session_version: u64) -> bool;
    /// 운영 환경(`is_production == true`)에서는 `demo-*` DB 조회 생략 우회를 비활성화한다.
    fn is_session_allowed_for_env(
        &self,
        user_id: &str,
        session_version: u64,
        is_production: bool,
    ) -> bool {
        if is_production && user_id.starts_with("demo-") {
            return false;
        }
        self.is_session_allowed(user_id, session_version)
    }
    fn find_user_by_id(&self, user_id: &str) -> Option<UserRecord>;
    fn find_user_by_email(&self, email: &str) -> Option<UserRecord>;
    fn create_user(&self, user: UserRecord) -> Result<bool, StorageError>;
    fn rollback_provisional_user(&self, _user_id: &str) -> Result<bool, StorageError> {
        Ok(false)
    }
    fn verify_user_email(&self, user_id: &str, verified_at: &str) -> Result<bool, StorageError>;
    fn revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError>;
    fn revoke_all_user_sessions(&self, min_session_version: u64) -> Result<usize, StorageError>;
    fn admin_set_user_role(&self, user_id: &str, role: &str) -> Result<bool, StorageError>;
    fn admin_set_user_status(
        &self,
        user_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<bool, StorageError>;
    fn unlink_provider(&self, user_id: &str, provider: &str) -> Result<(bool, u64), StorageError>;
    fn force_unlink_provider(&self, user_id: &str, provider: &str) -> Result<bool, StorageError>;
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
        bytes: bytes::Bytes,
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
    fn purge_expired_upload_sessions(
        &self,
        now_ms: u64,
    ) -> Result<(Vec<String>, usize), StorageError>;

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
    fn with_traffic_events(&self, f: &mut dyn FnMut(&[TrafficEventRecord])) {
        let events = self.traffic_events_snapshot();
        f(&events);
    }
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
    fn list_me_reviews_for_title(
        &self,
        title_id: &str,
    ) -> Vec<(crate::storage_domain_types::MeReviewRecord, Vec<String>)>;
    fn list_public_me_review_ids(&self) -> Vec<String>;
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
    fn flush_durability(&self) {}
}
