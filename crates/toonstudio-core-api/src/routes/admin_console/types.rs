#![forbid(unsafe_code)]
//! 관리자 콘솔(`/api/admin/*`) 영속 원장(`AdminConsoleLedger`) 및 Step 3 통합 브리지 모델.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::routes::domain_store::Ledger;
use crate::storage_types::UserRecord;

pub const MAX_AUDIT_LOGS: usize = 10_000;
pub const MAX_WORKBOARD_AUDIT_ENTRIES: usize = 200;
pub const MAX_AI_OPS_AUDIT_ENTRIES: usize = 500;
pub const MAX_WORKBOARD_RECEIPTS: usize = 1_000;
pub const MAX_AI_OPS_RECEIPTS: usize = 1_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanRecord {
    pub id: String,
    pub code: String,
    pub name: String,
    pub description: String,
    pub interval_days: u32,
    pub currency: String,
    pub price_cents: i64,
    #[serde(default)]
    pub perks: Vec<String>,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RevenueEventRecord {
    pub id: String,
    pub status: String,
    pub kind: String,
    pub amount_cents: i64,
    pub currency: String,
    #[serde(default)]
    pub plan_id: Option<String>,
    #[serde(default)]
    pub campaign_id: Option<String>,
    pub payer_id: String,
    pub recipient_id: String,
    #[serde(default)]
    pub reviewed_by: Option<String>,
    #[serde(default)]
    pub reviewed_at: Option<String>,
    #[serde(default)]
    pub review_note: Option<String>,
    #[serde(default)]
    pub settled_at: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub metadata: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CampaignRecord {
    pub id: String,
    pub creator_id: String,
    #[serde(default)]
    pub title_id: Option<String>,
    #[serde(default)]
    pub plan_id: Option<String>,
    pub title: String,
    pub description: String,
    pub target_amount_cents: i64,
    pub is_active: bool,
    #[serde(default)]
    pub starts_at: Option<String>,
    #[serde(default)]
    pub ends_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogRecord {
    pub id: String,
    pub admin_id: String,
    #[serde(default)]
    pub admin_email: Option<String>,
    pub action: String,
    pub target_type: String,
    #[serde(default)]
    pub target_id: Option<String>,
    #[serde(default)]
    pub details: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BannedWordRecord {
    pub id: String,
    pub word: String,
    pub category: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PromoRecord {
    pub id: String,
    pub code: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_uses: i64,
    pub used_count: i64,
    pub is_active: bool,
    #[serde(default)]
    pub expires_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AnnouncementRecord {
    pub id: String,
    pub title: String,
    pub content: String,
    pub level: String,
    pub placement: String,
    pub target_role: String,
    pub is_active: bool,
    #[serde(default)]
    pub starts_at: Option<String>,
    #[serde(default)]
    pub ends_at: Option<String>,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SecurityIpRuleRecord {
    pub id: String,
    pub ip_address: String,
    pub reason: String,
    pub action: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ContentReportRecord {
    pub id: String,
    pub reporter_id: String,
    pub target_type: String,
    pub target_id: String,
    pub reason: String,
    pub status: String,
    #[serde(default)]
    pub resolution_note: Option<String>,
    #[serde(default)]
    pub resolved_by: Option<String>,
    #[serde(default)]
    pub resolved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FanPostReportRecord {
    pub post_id: String,
    pub reporter_id: String,
    pub reason: String,
    pub status: String,
    #[serde(default)]
    pub resolution_note: Option<String>,
    #[serde(default)]
    pub resolved_by: Option<String>,
    #[serde(default)]
    pub resolved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MessageReportNoteRecord {
    pub report_id: String,
    pub status: String,
    #[serde(default)]
    pub resolution_note: Option<String>,
    pub reviewed_by: String,
    pub reviewed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommunityPostRecord {
    pub id: String,
    pub scope: String,
    pub target_id: String,
    pub target_label: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub images: Vec<String>,
    pub hidden: bool,
    pub user_id: String,
    #[serde(default)]
    pub reply_count: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModerationCommentRecord {
    pub id: String,
    pub post_id: String,
    pub user_id: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModerationReviewRecord {
    pub id: String,
    pub title_id: String,
    pub user_id: String,
    pub text: String,
    pub hidden: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UserAdminOverlay {
    pub user_id: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub is_test_account: Option<bool>,
    #[serde(default)]
    pub test_account_reason: Option<String>,
    #[serde(default)]
    pub test_account_updated_by: Option<String>,
    #[serde(default)]
    pub test_account_updated_at: Option<String>,
    #[serde(default)]
    pub suspended_at: Option<String>,
    #[serde(default)]
    pub suspension_reason: Option<String>,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default)]
    pub merged_into_user_id: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudWorkboardAuditEntry {
    pub revision: u64,
    pub mutation_id: String,
    pub occurred_at: String,
    pub before_digest: String,
    pub after_digest: String,
    pub task_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudWorkboardReceipt {
    pub request_digest: String,
    pub accepted_revision: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnerCloudWorkboardState {
    pub board: Value,
    pub revision: u64,
    #[serde(default)]
    pub stored_at: Option<String>,
    #[serde(default)]
    pub audits: Vec<CloudWorkboardAuditEntry>,
    #[serde(default)]
    pub receipts: BTreeMap<String, CloudWorkboardReceipt>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiOperationsAuditEntry {
    pub revision: u64,
    pub actor_user_id: String,
    pub at: String,
    pub before_digest: String,
    pub after_digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiOperationsReceipt {
    pub request_digest: String,
    pub accepted_revision: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AiOperationsSingletonState {
    #[serde(default)]
    pub snapshot: Option<Value>,
    pub revision: u64,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub audits: Vec<AiOperationsAuditEntry>,
    #[serde(default, with = "crate::routes::domain_store::pairs")]
    pub receipts: HashMap<(String, String), AiOperationsReceipt>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AdminConsoleLedger {
    #[serde(default)]
    pub plans: BTreeMap<String, PlanRecord>,
    #[serde(default)]
    pub revenue_ledger: BTreeMap<String, RevenueEventRecord>,
    #[serde(default)]
    pub campaigns: BTreeMap<String, CampaignRecord>,
    #[serde(default)]
    pub audit_logs: Vec<AuditLogRecord>,
    #[serde(default)]
    pub banned_words: BTreeMap<String, BannedWordRecord>,
    #[serde(default)]
    pub promos: BTreeMap<String, PromoRecord>,
    #[serde(default)]
    pub announcements: BTreeMap<String, AnnouncementRecord>,
    #[serde(default)]
    pub ip_rules: BTreeMap<String, SecurityIpRuleRecord>,
    #[serde(default)]
    pub content_reports: BTreeMap<String, ContentReportRecord>,
    #[serde(default)]
    pub fan_post_reports: BTreeMap<String, FanPostReportRecord>,
    #[serde(default)]
    pub message_report_notes: BTreeMap<String, MessageReportNoteRecord>,
    #[serde(default)]
    pub community_posts: BTreeMap<String, CommunityPostRecord>,
    #[serde(default)]
    pub moderation_comments: BTreeMap<String, ModerationCommentRecord>,
    #[serde(default)]
    pub moderation_reviews: BTreeMap<String, ModerationReviewRecord>,
    #[serde(default)]
    pub cloud_workboards: BTreeMap<String, OwnerCloudWorkboardState>,
    #[serde(default)]
    pub ai_operations: AiOperationsSingletonState,
    #[serde(default)]
    pub user_overlays: BTreeMap<String, UserAdminOverlay>,
    #[serde(default)]
    pub content_visibility_overrides: BTreeMap<String, bool>,
    #[serde(default)]
    pub system_session_epoch: u64,
}

impl Ledger for AdminConsoleLedger {
    const NAME: &'static str = "admin_console";

    fn valid(&self) -> bool {
        if self.audit_logs.len() > MAX_AUDIT_LOGS {
            return false;
        }
        if !self.plans.iter().all(|(k, p)| {
            !k.is_empty() && p.id == *k && !p.code.is_empty() && !p.name.is_empty() && p.price_cents >= 0
        }) {
            return false;
        }
        if !self.revenue_ledger.iter().all(|(k, e)| {
            !k.is_empty()
                && e.id == *k
                && matches!(
                    e.status.as_str(),
                    "pending" | "approved" | "paid" | "rejected" | "revoked"
                )
        }) {
            return false;
        }
        if !self.campaigns.iter().all(|(k, c)| {
            !k.is_empty() && c.id == *k && !c.creator_id.is_empty() && !c.title.is_empty()
        }) {
            return false;
        }
        if !self
            .banned_words
            .iter()
            .all(|(k, w)| !k.is_empty() && w.id == *k && !w.word.is_empty())
        {
            return false;
        }
        if !self.promos.iter().all(|(k, p)| {
            !k.is_empty()
                && p.id == *k
                && !p.code.is_empty()
                && matches!(p.discount_type.as_str(), "percent" | "fixed")
                && p.discount_value >= 1
                && (p.discount_type != "percent" || p.discount_value <= 100)
                && (p.discount_type != "fixed" || p.discount_value <= 10_000_000)
                && p.max_uses >= 1
        }) {
            return false;
        }
        if !self.announcements.iter().all(|(k, a)| {
            !k.is_empty()
                && a.id == *k
                && !a.title.is_empty()
                && matches!(a.level.as_str(), "info" | "warning" | "critical")
                && matches!(a.placement.as_str(), "top_banner" | "popup_modal" | "community_top")
                && matches!(a.target_role.as_str(), "all" | "user" | "creator" | "operator" | "admin")
        }) {
            return false;
        }
        if !self
            .ip_rules
            .iter()
            .all(|(k, r)| !k.is_empty() && r.id == *k && !r.ip_address.is_empty())
        {
            return false;
        }
        if !self.content_reports.iter().all(|(k, r)| {
            !k.is_empty()
                && r.id == *k
                && matches!(r.status.as_str(), "pending" | "resolved" | "dismissed")
        }) {
            return false;
        }
        if !self.fan_post_reports.iter().all(|(k, r)| {
            !k.is_empty()
                && !r.post_id.is_empty()
                && !r.reporter_id.is_empty()
                && matches!(r.status.as_str(), "pending" | "resolved" | "dismissed")
        }) {
            return false;
        }
        if !self.user_overlays.iter().all(|(k, u)| {
            !k.is_empty()
                && u.user_id == *k
                && u.role
                    .as_deref()
                    .is_none_or(|r| matches!(r, "user" | "creator" | "operator" | "admin"))
                && u.status
                    .as_deref()
                    .is_none_or(|s| matches!(s, "active" | "suspended" | "deleted" | "merged"))
        }) {
            return false;
        }
        if !self.cloud_workboards.iter().all(|(owner, wb)| {
            !owner.is_empty()
                && wb.audits.len() <= MAX_WORKBOARD_AUDIT_ENTRIES
                && wb.receipts.len() <= MAX_WORKBOARD_RECEIPTS
                && (wb.revision == 0 || wb.stored_at.is_some())
        }) {
            return false;
        }
        let ai = &self.ai_operations;
        let ai_ok = if ai.snapshot.is_none() {
            ai.revision == 0 && ai.updated_at.is_none() && ai.audits.is_empty()
        } else {
            ai.revision > 0 && ai.updated_at.is_some()
        };
        ai_ok && ai.audits.len() <= MAX_AI_OPS_AUDIT_ENTRIES && ai.receipts.len() <= MAX_AI_OPS_RECEIPTS
    }
}

/// Step 3 통합 훅: `CoreStorage` 사용자 레코드와 `AdminConsoleLedger.user_overlays`를 결합해
/// 최종 유효 `(role, status)`를 산출한다.
pub fn effective_user_role_and_status(
    ledger: &AdminConsoleLedger,
    user: &UserRecord,
) -> (String, String) {
    let overlay = ledger.user_overlays.get(&user.id);
    let role = overlay
        .and_then(|o| o.role.as_deref())
        .unwrap_or(user.role.as_str())
        .to_ascii_lowercase();
    let status = overlay
        .and_then(|o| o.status.as_deref())
        .unwrap_or(user.status.as_str())
        .to_ascii_lowercase();
    (role, status)
}

/// Step 3 통합 훅: `CoreStorage`에 생성·갱신된 사용자를 관리자 회원 목록 원장에 동기화한다.
pub fn sync_user_from_storage(ledger: &mut AdminConsoleLedger, user: &UserRecord) {
    let entry = ledger
        .user_overlays
        .entry(user.id.clone())
        .or_insert_with(|| UserAdminOverlay {
            user_id: user.id.clone(),
            ..Default::default()
        });
    entry.email = Some(user.email.clone());
    if entry.name.is_none() {
        entry.name.clone_from(&user.name);
    }
    if entry.bio.is_none() {
        entry.bio.clone_from(&user.bio);
    }
    if entry.created_at.is_none() {
        entry.created_at = Some(user.created_at.clone());
    }
    if entry.role.is_none() {
        entry.role = Some(user.role.clone());
    }
    if entry.status.is_none() {
        entry.status = Some(user.status.clone());
    }
    if entry.deleted_at.is_none() {
        entry.deleted_at.clone_from(&user.deleted_at);
    }
}

/// Step 3 통합 훅: 전역 세션 무효화 에포크와 사용자 오버레이 상태를 기준으로 세션 허용 여부를 판정한다.
pub fn is_session_valid_for_epoch(
    ledger: &AdminConsoleLedger,
    user_id: &str,
    session_version: u64,
) -> bool {
    if ledger.system_session_epoch > 0 && session_version <= ledger.system_session_epoch {
        return false;
    }
    !ledger
        .user_overlays
        .get(user_id)
        .and_then(|o| o.status.as_deref())
        .is_some_and(|s| s != "active")
}

/// Step 3 `community::admin_bridge` 연동 훅: 커뮤니티 게시글 미러를 등록/갱신한다.
pub fn record_community_post(ledger: &mut AdminConsoleLedger, post: CommunityPostRecord) {
    ledger.community_posts.insert(post.id.clone(), post);
}

/// Step 3 `community::admin_bridge` 연동 훅: 커뮤니티 게시글 신고를 등록한다.
pub fn record_fan_post_report(ledger: &mut AdminConsoleLedger, report: FanPostReportRecord) {
    let key = format!("{}:{}", report.post_id, report.reporter_id);
    ledger.fan_post_reports.insert(key, report);
}

/// Step 3 수익 원장 연동 훅: 수익 이벤트를 등록한다.
pub fn record_revenue_event(ledger: &mut AdminConsoleLedger, event: RevenueEventRecord) {
    ledger.revenue_ledger.insert(event.id.clone(), event);
}

/// Step 3 신고 연동 훅: 일반 콘텐츠 신고를 등록한다.
pub fn record_content_report(ledger: &mut AdminConsoleLedger, report: ContentReportRecord) {
    ledger.content_reports.insert(report.id.clone(), report);
}

/// Step 3 모더레이션 연동 훅: 댓글/리뷰를 관리자 검수 큐에 반영한다.
pub fn record_moderation_comment(
    ledger: &mut AdminConsoleLedger,
    comment: ModerationCommentRecord,
) {
    ledger.moderation_comments.insert(comment.id.clone(), comment);
}

pub fn record_moderation_review(
    ledger: &mut AdminConsoleLedger,
    review: ModerationReviewRecord,
) {
    ledger.moderation_reviews.insert(review.id.clone(), review);
}
