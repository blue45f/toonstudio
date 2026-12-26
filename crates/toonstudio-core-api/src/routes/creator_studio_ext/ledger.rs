#![forbid(unsafe_code)]
//! `CreatorStudioExtLedger` 영속 원장 (제작 운영·외부 검수 링크·팀 검수 댓글·직무 워크스페이스·제한 편집·검수 완료 영수증).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

use super::super::domain_store::Ledger;

const MAX_LEDGER_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredProductionWorkspace {
    pub work_id: String,
    pub revision: i64,
    pub updated_at: String,
    pub document: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPersonalKit {
    pub user_id: String,
    pub revision: i64,
    pub updated_at: String,
    pub document: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReviewLink {
    pub id: String,
    pub work_id: String,
    /// SHA-256 hex digest only (64 lowercase hex chars). Plaintext token is NEVER stored.
    pub token_hash: String,
    pub role: String,
    pub page_ids: Vec<String>,
    pub watermark: bool,
    pub allow_download: bool,
    pub expires_at_ms: u64,
    pub expires_at: String,
    pub revoked_at: Option<String>,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReviewFeedback {
    pub id: String,
    pub review_link_id: String,
    pub kind: String,
    pub reviewer_name: String,
    pub reviewer_user_id: Option<String>,
    pub anchor: Option<Value>,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommentUserSnapshot {
    pub user_id: Option<String>,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTeamCommentMessage {
    pub id: String,
    pub author: CommentUserSnapshot,
    pub body: String,
    pub mentions: Vec<CommentUserSnapshot>,
    pub created_at: String,
    pub activity_sequence: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTeamCommentThread {
    pub id: String,
    pub work_id: String,
    pub anchor: Value,
    pub status: String,
    pub visibility: String,
    pub target: Option<Value>,
    pub created_by: CommentUserSnapshot,
    pub created_by_user_id: String,
    pub resolved_by: Option<CommentUserSnapshot>,
    pub resolved_at: Option<String>,
    pub created_at_ms: u64,
    pub created_at: String,
    pub updated_at: String,
    pub latest_activity_sequence: u64,
    pub messages: Vec<StoredTeamCommentMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTeamCommentRead {
    pub last_read_activity_sequence: u64,
    pub read_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTeamCommentMutation {
    pub operation: String,
    pub request_hash: String,
    pub response: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredRoleWorkspace {
    pub project_key: String,
    pub revision: i64,
    pub document: Value,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredScopedWritePolicy {
    pub policy_version: i64,
    pub targets: Vec<Value>,
    pub grants: Vec<Value>,
    pub ownership: BTreeMap<String, String>,
    pub role_pipeline: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredScopedWriteReceipt {
    pub actor_user_id: String,
    pub request_hash: String,
    pub policy_version: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReviewTaskReceipt {
    pub actor_user_id: String,
    pub request_hash: String,
    pub receipt: Value,
    pub created_at: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorStudioExtLedger {
    #[serde(default)]
    pub production_workspaces: BTreeMap<String, StoredProductionWorkspace>,
    #[serde(default)]
    pub personal_kits: BTreeMap<String, StoredPersonalKit>,
    #[serde(default)]
    pub review_links: BTreeMap<String, StoredReviewLink>,
    #[serde(default)]
    pub review_feedback: BTreeMap<String, Vec<StoredReviewFeedback>>,
    #[serde(default)]
    pub comment_seq: u64,
    /// workId -> threadId -> StoredTeamCommentThread
    #[serde(default)]
    pub comment_threads: BTreeMap<String, BTreeMap<String, StoredTeamCommentThread>>,
    /// workId -> threadId -> userId -> StoredTeamCommentRead
    #[serde(default)]
    pub comment_reads: BTreeMap<String, BTreeMap<String, BTreeMap<String, StoredTeamCommentRead>>>,
    /// "{workId}\x1f{actorId}\x1f{mutationId}" -> StoredTeamCommentMutation
    #[serde(default)]
    pub comment_mutations: BTreeMap<String, StoredTeamCommentMutation>,
    /// userId -> projectKey -> StoredRoleWorkspace
    #[serde(default)]
    pub role_workspaces: BTreeMap<String, BTreeMap<String, StoredRoleWorkspace>>,
    /// workId -> StoredScopedWritePolicy
    #[serde(default)]
    pub scoped_write_policies: BTreeMap<String, StoredScopedWritePolicy>,
    /// "{workId}\x1f{mutationId}" -> StoredScopedWriteReceipt
    #[serde(default)]
    pub scoped_write_receipts: BTreeMap<String, StoredScopedWriteReceipt>,
    /// "{workId}\x1f{taskId}" -> latest completion receipt JSON
    #[serde(default)]
    pub review_task_completions: BTreeMap<String, Value>,
    /// "{workId}\x1f{taskId}\x1f{actorId}\x1f{requestId}" -> StoredReviewTaskReceipt
    #[serde(default)]
    pub review_task_idempotency: BTreeMap<String, StoredReviewTaskReceipt>,
}

fn is_sha256_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

impl CreatorStudioExtLedger {
    pub fn valid(&self) -> bool {
        for (id, link) in &self.review_links {
            if link.id != *id
                || link.created_by.is_empty()
                || !is_sha256_hex(&link.token_hash)
                || !matches!(link.role.as_str(), "viewer" | "commenter")
            {
                return false;
            }
        }
        for (link_id, list) in &self.review_feedback {
            if list.iter().any(|fb| {
                fb.review_link_id != *link_id
                    || fb.reviewer_user_id.as_deref().is_some_and(str::is_empty)
            }) {
                return false;
            }
        }
        for (work_id, threads) in &self.comment_threads {
            for (tid, th) in threads {
                if th.work_id != *work_id
                    || th.id != *tid
                    || !matches!(th.status.as_str(), "open" | "resolved")
                    || !matches!(th.visibility.as_str(), "internal" | "external")
                    || th.messages.iter().any(|m| m.activity_sequence == 0)
                {
                    return false;
                }
            }
        }
        if self
            .comment_mutations
            .values()
            .any(|m| m.created_at.is_empty())
            || self
                .scoped_write_receipts
                .values()
                .any(|r| r.policy_version < 0 || r.created_at.is_empty())
            || self
                .review_task_idempotency
                .values()
                .any(|r| r.actor_user_id.is_empty() || r.created_at.is_empty())
        {
            return false;
        }
        for (work_id, ws) in &self.production_workspaces {
            if ws.work_id != *work_id || ws.revision <= 0 {
                return false;
            }
        }
        for (uid, kit) in &self.personal_kits {
            if kit.user_id != *uid || kit.revision <= 0 {
                return false;
            }
        }
        crate::routes::json_size_limit::json_within_byte_limit(self, MAX_LEDGER_BYTES)
    }

    pub(super) fn next_comment_seq(&mut self) -> u64 {
        self.comment_seq = self.comment_seq.saturating_add(1);
        self.comment_seq
    }
}

impl Ledger for CreatorStudioExtLedger {
    const NAME: &'static str = "creator_studio_ext";

    fn valid(&self) -> bool {
        CreatorStudioExtLedger::valid(self)
    }
}
