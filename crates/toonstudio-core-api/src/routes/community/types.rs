#![forbid(unsafe_code)]
//! 커뮤니티 도메인 영속 원장(`CommunityLedger`), 첨부 바이너리 런타임(`CommunityAttachmentRuntime`),
//! 거버넌스 역할 규칙 및 공통 상수 정의.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::routes::domain_store::Ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

pub const COMMUNITY_CAFE_KINDS: [&str; 6] =
    ["creator", "work", "genre", "project", "study", "social"];
pub const COMMUNITY_CAFE_VISIBILITIES: [&str; 2] = ["public", "private"];
pub const COMMUNITY_CAFE_JOIN_POLICIES: [&str; 3] = ["open", "approval", "invite"];
pub const COMMUNITY_CAFE_POSTING_POLICIES: [&str; 2] = ["members", "staff"];
pub const COMMUNITY_CAFE_ROLES: [&str; 4] = ["owner", "admin", "moderator", "member"];
pub const POST_KINDS: [&str; 6] = ["talk", "theory", "fanart", "cosplay", "event", "cheer"];
pub const POST_SCOPES: [&str; 4] = ["title", "author", "pencafe", "cafe"];
pub const ATTACHMENT_CONTENT_TYPES: [&str; 5] = [
    "application/pdf",
    "text/plain",
    "text/markdown",
    "video/mp4",
    "video/webm",
];

pub const MAX_OWNED_COMMUNITIES: usize = 5;
pub const MAX_JOIN_MESSAGE: usize = 300;
pub const MAX_BAN_REASON: usize = 300;
pub const MAX_REPLY_DEPTH: usize = 4;
pub const MAX_REPLY_TEXT_LENGTH: usize = 700;
pub const MAX_POST_TEXT_LENGTH: usize = 1_200;
pub const MAX_POST_TITLE_LENGTH: usize = 80;
pub const ATTACHMENT_MAX_COUNT: usize = 3;
pub const ATTACHMENT_VIDEO_MAX_BYTES: usize = 16 * 1024 * 1024;
pub const ATTACHMENT_PDF_MAX_BYTES: usize = 4 * 1024 * 1024;
pub const ATTACHMENT_TEXT_MAX_BYTES: usize = 1024 * 1024;
pub const ATTACHMENT_RUNTIME_CACHE_MAX_BYTES: usize = 64 * 1024 * 1024;
pub const ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES: usize = 32 * 1024 * 1024;
pub const ATTACHMENT_MAX_CONCURRENT_UPLOADS: usize = 2;
pub const ATTACHMENT_TTL_MS: u64 = 24 * 60 * 60 * 1_000;
pub const ATTACHMENT_LEASE_MS: u64 = 2 * 60 * 1_000;
pub const ATTACHMENT_PENDING_LIMIT: usize = 6;
pub const ATTACHMENT_DAILY_LIMIT: usize = 20;
pub const MARKET_REVIEW_TITLE_PREFIX: &str = "toonspectrum:market-package:";

const RATE_LIMIT_MAX_BUCKETS: usize = 10_000;

pub fn role_rank(role: Option<&str>) -> u8 {
    match role {
        Some("owner") => 4,
        Some("admin") => 3,
        Some("moderator") => 2,
        Some("member") => 1,
        _ => 0,
    }
}

pub fn can_manage_cafe(role: Option<&str>) -> bool {
    role_rank(role) >= 3
}

pub fn can_moderate_cafe(role: Option<&str>) -> bool {
    role_rank(role) >= 2
}

pub fn can_publish_cafe_post(role: Option<&str>, posting_policy: &str) -> bool {
    match role {
        None => false,
        Some(_) if posting_policy == "members" => true,
        Some(_) => can_moderate_cafe(role),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeRuleRecord {
    pub id: String,
    pub title: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeRecord {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub genre: String,
    pub kind: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub visibility: String,
    pub join_policy: String,
    pub posting_policy: String,
    #[serde(default)]
    pub rules: Vec<CommunityCafeRuleRecord>,
    pub status: String,
    pub created_by: String,
    #[serde(default)]
    pub hidden: bool,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeMemberRecord {
    pub cafe_id: String,
    pub user_id: String,
    pub role: String,
    pub joined_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeJoinRequestRecord {
    pub id: String,
    pub cafe_id: String,
    pub user_id: String,
    pub message: String,
    pub status: String,
    #[serde(default)]
    pub reviewed_by: Option<String>,
    #[serde(default)]
    pub reviewed_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeInviteRecord {
    pub id: String,
    pub cafe_id: String,
    pub code_hash: String,
    #[serde(default)]
    pub created_by: Option<String>,
    pub max_uses: u32,
    pub use_count: u32,
    pub expires_at_ms: u64,
    #[serde(default)]
    pub revoked_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeBanRecord {
    pub cafe_id: String,
    pub user_id: String,
    pub reason: String,
    #[serde(default)]
    pub banned_by: Option<String>,
    #[serde(default)]
    pub expires_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCafeModerationLogRecord {
    pub id: String,
    pub cafe_id: String,
    #[serde(default)]
    pub actor_id: Option<String>,
    pub action: String,
    #[serde(default)]
    pub target_user_id: Option<String>,
    #[serde(default)]
    pub target_post_id: Option<String>,
    #[serde(default)]
    pub metadata: Value,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityPostRecord {
    pub id: String,
    pub user_id: String,
    pub scope: String,
    pub target_id: String,
    pub target_label: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub images: Vec<String>,
    #[serde(default)]
    pub hidden: bool,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityPostReplyRecord {
    pub id: String,
    pub post_id: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub user_id: String,
    pub text: String,
    #[serde(default)]
    pub deleted_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityPostLikeRecord {
    pub post_id: String,
    pub user_id: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityPostReportRecord {
    pub post_id: String,
    pub user_id: String,
    pub reason: String,
    pub status: String,
    #[serde(default)]
    pub resolved_by: Option<String>,
    #[serde(default)]
    pub resolved_at_ms: Option<u64>,
    #[serde(default)]
    pub resolution_note: Option<String>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityReviewRecord {
    pub id: String,
    pub user_id: String,
    pub title_id: String,
    pub rating_x10: i32,
    pub text: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub spoiler: bool,
    #[serde(default)]
    pub hidden: bool,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityReviewLikeRecord {
    pub review_id: String,
    pub user_id: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityReviewReplyRecord {
    pub id: String,
    pub review_id: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub user_id: String,
    pub text: String,
    #[serde(default)]
    pub spoiler: bool,
    #[serde(default)]
    pub deleted_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityAttachmentRecord {
    pub id: String,
    pub owner_id: String,
    pub operation_id: String,
    pub cafe_id: Option<String>,
    pub cafe_key: String,
    pub target_slug: String,
    #[serde(default)]
    pub post_id: Option<String>,
    #[serde(default)]
    pub post_key: Option<String>,
    #[serde(default)]
    pub position: Option<usize>,
    pub file_name: String,
    pub content_type: String,
    pub byte_length: usize,
    pub state: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub bucket: Option<String>,
    #[serde(default)]
    pub object_path: Option<String>,
    #[serde(default)]
    pub digest: Option<String>,
    #[serde(default)]
    pub lease_token: Option<String>,
    #[serde(default)]
    pub lease_expires_at_ms: Option<u64>,
    pub expires_at_ms: u64,
    pub cleanup_at_ms: u64,
    #[serde(default)]
    pub deleted_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityRewardEventRecord {
    pub id: String,
    pub direction: String,
    pub activity: String,
    pub user_id: String,
    pub source_ref: String,
    pub reason: String,
    #[serde(default)]
    pub metadata: Value,
    pub created_at_ms: u64,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityLedger {
    #[serde(default)]
    pub cafes: Vec<CommunityCafeRecord>,
    #[serde(default)]
    pub cafe_members: Vec<CommunityCafeMemberRecord>,
    #[serde(default)]
    pub cafe_join_requests: Vec<CommunityCafeJoinRequestRecord>,
    #[serde(default)]
    pub cafe_invites: Vec<CommunityCafeInviteRecord>,
    #[serde(default)]
    pub cafe_bans: Vec<CommunityCafeBanRecord>,
    #[serde(default)]
    pub cafe_moderation_logs: Vec<CommunityCafeModerationLogRecord>,
    #[serde(default)]
    pub posts: Vec<CommunityPostRecord>,
    #[serde(default)]
    pub post_replies: Vec<CommunityPostReplyRecord>,
    #[serde(default)]
    pub post_likes: Vec<CommunityPostLikeRecord>,
    #[serde(default)]
    pub post_reports: Vec<CommunityPostReportRecord>,
    #[serde(default)]
    pub reviews: Vec<CommunityReviewRecord>,
    #[serde(default)]
    pub review_likes: Vec<CommunityReviewLikeRecord>,
    #[serde(default)]
    pub review_replies: Vec<CommunityReviewReplyRecord>,
    #[serde(default)]
    pub attachments: Vec<CommunityAttachmentRecord>,
    #[serde(default)]
    pub reward_events: Vec<CommunityRewardEventRecord>,
}

fn is_lower_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

impl Ledger for CommunityLedger {
    const NAME: &'static str = "community";

    fn valid(&self) -> bool {
        let mut cafe_ids = HashSet::new();
        let mut cafe_slugs = HashSet::new();
        for c in &self.cafes {
            if c.id.is_empty()
                || c.slug.is_empty()
                || !cafe_ids.insert(c.id.as_str())
                || !cafe_slugs.insert(c.slug.as_str())
                || !COMMUNITY_CAFE_KINDS.contains(&c.kind.as_str())
                || !COMMUNITY_CAFE_VISIBILITIES.contains(&c.visibility.as_str())
                || !COMMUNITY_CAFE_JOIN_POLICIES.contains(&c.join_policy.as_str())
                || !COMMUNITY_CAFE_POSTING_POLICIES.contains(&c.posting_policy.as_str())
                || !matches!(c.status.as_str(), "active" | "archived")
            {
                return false;
            }
        }
        let mut member_keys = HashSet::new();
        for m in &self.cafe_members {
            if !cafe_ids.contains(m.cafe_id.as_str())
                || m.user_id.is_empty()
                || !COMMUNITY_CAFE_ROLES.contains(&m.role.as_str())
                || !member_keys.insert((m.cafe_id.as_str(), m.user_id.as_str()))
            {
                return false;
            }
        }
        let mut req_ids = HashSet::new();
        for r in &self.cafe_join_requests {
            if r.id.is_empty()
                || !req_ids.insert(r.id.as_str())
                || !cafe_ids.contains(r.cafe_id.as_str())
                || r.user_id.is_empty()
                || !matches!(
                    r.status.as_str(),
                    "pending" | "approved" | "rejected" | "cancelled"
                )
            {
                return false;
            }
        }
        let mut invite_ids = HashSet::new();
        for inv in &self.cafe_invites {
            if inv.id.is_empty()
                || !invite_ids.insert(inv.id.as_str())
                || !cafe_ids.contains(inv.cafe_id.as_str())
                || !is_lower_hex64(&inv.code_hash)
                || inv.max_uses == 0
                || inv.use_count > inv.max_uses
            {
                return false;
            }
        }
        let mut ban_keys = HashSet::new();
        for b in &self.cafe_bans {
            if !cafe_ids.contains(b.cafe_id.as_str())
                || b.user_id.is_empty()
                || !ban_keys.insert((b.cafe_id.as_str(), b.user_id.as_str()))
            {
                return false;
            }
        }
        let mut post_ids = HashSet::new();
        for p in &self.posts {
            if p.id.is_empty()
                || !post_ids.insert(p.id.as_str())
                || p.user_id.is_empty()
                || !POST_SCOPES.contains(&p.scope.as_str())
                || !POST_KINDS.contains(&p.kind.as_str())
            {
                return false;
            }
        }
        let mut post_reply_ids = HashSet::new();
        for r in &self.post_replies {
            if r.id.is_empty()
                || !post_reply_ids.insert(r.id.as_str())
                || !post_ids.contains(r.post_id.as_str())
                || r.user_id.is_empty()
            {
                return false;
            }
        }
        let mut like_keys = HashSet::new();
        for l in &self.post_likes {
            if !post_ids.contains(l.post_id.as_str())
                || l.user_id.is_empty()
                || !like_keys.insert((l.post_id.as_str(), l.user_id.as_str()))
            {
                return false;
            }
        }
        let mut report_keys = HashSet::new();
        for rep in &self.post_reports {
            if rep.post_id.is_empty()
                || rep.user_id.is_empty()
                || !matches!(rep.status.as_str(), "pending" | "resolved" | "dismissed")
                || !report_keys.insert((rep.post_id.as_str(), rep.user_id.as_str()))
            {
                return false;
            }
        }
        let mut review_ids = HashSet::new();
        for rv in &self.reviews {
            if rv.id.is_empty()
                || !review_ids.insert(rv.id.as_str())
                || rv.user_id.is_empty()
                || rv.title_id.is_empty()
                || !(5..=50).contains(&rv.rating_x10)
            {
                return false;
            }
        }
        let mut rv_like_keys = HashSet::new();
        for rl in &self.review_likes {
            if rl.review_id.is_empty()
                || rl.user_id.is_empty()
                || !rv_like_keys.insert((rl.review_id.as_str(), rl.user_id.as_str()))
            {
                return false;
            }
        }
        let mut rv_reply_ids = HashSet::new();
        for rr in &self.review_replies {
            if rr.id.is_empty()
                || !rv_reply_ids.insert(rr.id.as_str())
                || rr.review_id.is_empty()
                || rr.user_id.is_empty()
            {
                return false;
            }
        }
        let mut att_ids = HashSet::new();
        let mut att_ops = HashSet::new();
        for a in &self.attachments {
            if !is_valid_uuid(&a.id)
                || !att_ids.insert(a.id.as_str())
                || a.owner_id.is_empty()
                || !is_valid_uuid(&a.operation_id)
                || !att_ops.insert((a.owner_id.as_str(), a.operation_id.as_str()))
                || !ATTACHMENT_CONTENT_TYPES.contains(&a.content_type.as_str())
                || a.byte_length == 0
                || a.byte_length > ATTACHMENT_VIDEO_MAX_BYTES
                || !matches!(
                    a.state.as_str(),
                    "reserved" | "uploading" | "ready" | "deleting" | "deleted"
                )
            {
                return false;
            }
            if let Some(ref dig) = a.digest {
                if !is_lower_hex64(dig) {
                    return false;
                }
            }
        }
        true
    }
}

#[derive(Debug, Clone)]
struct StoredAttachmentPayload {
    bytes: Vec<u8>,
    expires_at_ms: Option<u64>,
    owner_user_id: String,
}

#[derive(Debug, Default)]
struct AttachmentPayloadStore {
    entries: HashMap<String, StoredAttachmentPayload>,
    total_bytes: usize,
    pending_bytes_by_user: HashMap<String, usize>,
}

impl AttachmentPayloadStore {
    fn dec_pending(&mut self, user_id: &str, bytes: usize) {
        let remove = match self.pending_bytes_by_user.get_mut(user_id) {
            Some(cur) if *cur > bytes => {
                *cur -= bytes;
                false
            }
            Some(_) => true,
            None => false,
        };
        if remove {
            self.pending_bytes_by_user.remove(user_id);
        }
    }

    fn remove_entry(&mut self, attachment_id: &str) {
        if let Some(old) = self.entries.remove(attachment_id) {
            let len = old.bytes.len();
            self.total_bytes = self.total_bytes.saturating_sub(len);
            if old.expires_at_ms.is_some() {
                self.dec_pending(&old.owner_user_id, len);
            }
        }
    }

    fn sweep_expired_locked(&mut self, now_ms: u64) -> usize {
        let expired: Vec<String> = self
            .entries
            .iter()
            .filter(|(_, entry)| entry.expires_at_ms.is_some_and(|exp| exp <= now_ms))
            .map(|(id, _)| id.clone())
            .collect();
        let removed = expired.len();
        for id in expired {
            self.remove_entry(&id);
        }
        removed
    }
}

/// 첨부 바이너리 페이로드(전체 64 MiB·사용자 미결합 32 MiB 상한), 동시 업로드 슬롯(최대 2), 커뮤니티 속도 제한 런타임.
/// 바이너리 바이트를 `CommunityLedger` WAL JSON과 분리해 직렬화 비대화를 차단한다.
#[derive(Debug, Default)]
pub struct CommunityAttachmentRuntime {
    payloads: Mutex<AttachmentPayloadStore>,
    active_uploads: AtomicUsize,
    rate_limits: Mutex<HashMap<String, Vec<u64>>>,
}

pub(super) struct UploadSlotGuard<'a> {
    counter: &'a AtomicUsize,
}

impl Drop for UploadSlotGuard<'_> {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::AcqRel);
    }
}

impl CommunityAttachmentRuntime {
    pub(super) fn try_acquire_upload_slot(&self) -> Option<UploadSlotGuard<'_>> {
        let mut current = self.active_uploads.load(Ordering::Acquire);
        loop {
            if current >= ATTACHMENT_MAX_CONCURRENT_UPLOADS {
                return None;
            }
            match self.active_uploads.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => {
                    return Some(UploadSlotGuard {
                        counter: &self.active_uploads,
                    });
                }
                Err(actual) => current = actual,
            }
        }
    }

    pub fn sweep_expired(&self, now_ms: u64) -> usize {
        self.payloads
            .lock()
            .map(|mut store| store.sweep_expired_locked(now_ms))
            .unwrap_or(0)
    }

    pub(super) fn user_pending_bytes(&self, user_id: &str) -> usize {
        self.payloads
            .lock()
            .ok()
            .and_then(|store| store.pending_bytes_by_user.get(user_id).copied())
            .unwrap_or(0)
    }

    #[cfg(test)]
    pub(super) fn total_bytes(&self) -> usize {
        self.payloads
            .lock()
            .map(|store| store.total_bytes)
            .unwrap_or(0)
    }

    pub(super) fn store_payload(
        &self,
        attachment_id: &str,
        owner_user_id: &str,
        expires_at_ms: Option<u64>,
        bytes: Vec<u8>,
        now_ms: u64,
    ) -> Result<(), ApiError> {
        let mut store = self.payloads.lock().map_err(|_| {
            ApiError::new(503, json!({ "code": "community_attachment_upload_unavailable" }))
        })?;
        store.sweep_expired_locked(now_ms);
        let existing_len = store.entries.get(attachment_id).map_or(0, |e| e.bytes.len());
        let existing_user_pending = store
            .entries
            .get(attachment_id)
            .filter(|e| e.owner_user_id == owner_user_id && e.expires_at_ms.is_some())
            .map_or(0, |e| e.bytes.len());
        let next_total = store.total_bytes.saturating_sub(existing_len).saturating_add(bytes.len());
        if next_total > ATTACHMENT_RUNTIME_CACHE_MAX_BYTES {
            return Err(ApiError::new(
                503,
                json!({ "code": "community_attachment_upload_unavailable" }),
            ));
        }
        if expires_at_ms.is_some() {
            let cur_pending = store.pending_bytes_by_user.get(owner_user_id).copied().unwrap_or(0);
            let next_pending = cur_pending.saturating_sub(existing_user_pending).saturating_add(bytes.len());
            if next_pending > ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES {
                return Err(ApiError::new(
                    429,
                    json!({
                        "statusCode": 429,
                        "error": "Too Many Requests",
                        "code": "community_attachment_quota_exceeded",
                    }),
                ));
            }
        }
        store.remove_entry(attachment_id);
        let len = bytes.len();
        store.total_bytes = store.total_bytes.saturating_add(len);
        if expires_at_ms.is_some() {
            *store.pending_bytes_by_user.entry(owner_user_id.to_string()).or_insert(0) += len;
        }
        store.entries.insert(
            attachment_id.to_string(),
            StoredAttachmentPayload { bytes, expires_at_ms, owner_user_id: owner_user_id.to_string() },
        );
        Ok(())
    }

    pub(super) fn mark_attached(&self, attachment_id: &str) {
        if let Ok(mut store) = self.payloads.lock() {
            let update = store.entries.get_mut(attachment_id).and_then(|entry| {
                if entry.expires_at_ms.take().is_some() {
                    Some((entry.owner_user_id.clone(), entry.bytes.len()))
                } else {
                    None
                }
            });
            if let Some((owner, len)) = update {
                store.dec_pending(&owner, len);
            }
        }
    }

    pub(super) fn read_payload(&self, attachment_id: &str) -> Option<Vec<u8>> {
        self.payloads
            .lock()
            .ok()?
            .entries
            .get(attachment_id)
            .map(|e| e.bytes.clone())
    }

    pub(super) fn remove_payload(&self, attachment_id: &str) {
        if let Ok(mut store) = self.payloads.lock() {
            store.remove_entry(attachment_id);
        }
    }

    pub(super) fn check_rate_limit(
        &self,
        key: &str,
        limit: usize,
        window_ms: u64,
        now_ms: u64,
    ) -> bool {
        let Ok(mut map) = self.rate_limits.lock() else {
            return false;
        };
        let entry = map.entry(key.to_string()).or_default();
        entry.retain(|&ts| now_ms.saturating_sub(ts) < window_ms);
        if entry.len() >= limit {
            return false;
        }
        entry.push(now_ms);
        if map.len() > RATE_LIMIT_MAX_BUCKETS {
            let stale: Vec<String> = map
                .iter()
                .filter(|(_, ts)| ts.iter().all(|&t| now_ms.saturating_sub(t) >= window_ms))
                .map(|(k, _)| k.clone())
                .take(100)
                .collect();
            for k in stale {
                map.remove(&k);
            }
            if map.len() > RATE_LIMIT_MAX_BUCKETS {
                let overflow: Vec<String> = map.keys().take(100).cloned().collect();
                for k in overflow {
                    map.remove(&k);
                }
            }
        }
        true
    }
}
