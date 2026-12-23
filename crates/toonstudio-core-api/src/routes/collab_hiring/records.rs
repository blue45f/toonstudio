#![forbid(unsafe_code)]
//! 협업 공고·지원·북마크·신고 및 창작자 채용(슬롯·가용성·제안·예약·아웃박스·캠페인·초대·자동화) 원장 레코드 모델.

use std::collections::{HashMap, VecDeque};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CollabPostDetails {
    pub description: String,
    pub deliverables: String,
    pub terms: String,
    pub compensation: String,
    pub budget_min: Option<u64>,
    pub budget_max: Option<u64>,
    pub budget_unit: String,
    pub deadline: String,
    pub location: String,
    pub genre: String,
    pub tools: Vec<String>,
    pub portfolio_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollabPostRecord {
    pub id: String,
    pub user_id: String,
    pub post_type: String,
    pub role: String,
    pub title: String,
    pub pay_type: String,
    pub work_mode: String,
    pub status: String,
    pub details: CollabPostDetails,
    pub deadline_at_ms: Option<u64>,
    pub version: u32,
    pub hidden: bool,
    pub deleted_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollabApplicationRecord {
    pub id: String,
    pub post_id: String,
    pub user_id: String,
    pub message: String,
    pub contact: String,
    pub portfolio_url: String,
    pub status: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollabReportRecord {
    pub post_id: String,
    pub user_id: String,
    pub reason: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringApplicationSnapshotRecord {
    pub id: String,
    pub application_id: String,
    pub resume_version_id: Option<String>,
    pub owner_id: String,
    pub resume_revision: u32,
    pub content: Option<Value>,
    pub consent_revision: String,
    pub submitted_at_ms: u64,
    pub redacted_at_ms: Option<u64>,
    pub redaction_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HiringSlotTerms {
    pub model: String,
    pub role: String,
    pub public_scope: String,
    pub quantity: u32,
    pub quantity_unit: String,
    pub starts_at: String,
    pub due_at: String,
    pub time_zone: String,
    pub compensation: String,
    pub currency: String,
    pub min_rate: u64,
    pub max_rate: u64,
    pub rate_unit: String,
    pub tools: Vec<String>,
    pub formats: Vec<String>,
    pub revision_rounds: u32,
    pub acceptance_criteria: String,
    pub nda_required: bool,
    pub credit_policy: String,
    pub portfolio_policy: String,
    pub ai_policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringSlotRecord {
    pub id: String,
    pub post_id: String,
    pub revision: u32,
    pub state: String,
    pub terms: HiringSlotTerms,
    pub starts_at_ms: u64,
    pub due_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringAvailabilityRecord {
    pub user_id: String,
    pub starts_at_ms: u64,
    pub ends_at_ms: u64,
    pub confirmed_at_ms: u64,
    pub expires_at_ms: u64,
    pub roles: Vec<String>,
    pub tools: Vec<String>,
    pub formats: Vec<String>,
    pub min_rate: u64,
    pub rate_unit: String,
    pub discoverable: bool,
    pub notification_opt_in: bool,
    pub revision: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringOfferRecord {
    pub id: String,
    pub slot_id: String,
    pub candidate_id: String,
    pub recruiter_id: String,
    pub terms_revision: u32,
    pub terms: HiringSlotTerms,
    pub terms_starts_at_ms: u64,
    pub terms_due_at_ms: u64,
    pub state: String,
    pub expires_at_ms: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringCommitmentRecord {
    pub id: String,
    pub slot_id: String,
    pub offer_id: String,
    pub candidate_id: String,
    pub state: String,
    pub starts_at_ms: u64,
    pub ends_at_ms: u64,
    pub hold_expires_at_ms: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringOutboxRecord {
    pub id: String,
    pub event_type: String,
    pub aggregate_id: String,
    pub payload: Value,
    pub state: String,
    pub attempts: u32,
    pub available_at_ms: u64,
    pub lease_until_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringCampaignRecord {
    pub slot_id: String,
    pub round: u32,
    pub state: String,
    pub next_dispatch_at_ms: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringInvitationRecord {
    pub id: String,
    pub slot_id: String,
    pub candidate_id: String,
    pub recruiter_id: String,
    pub state: String,
    pub expires_at_ms: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringCampaignJobRecord {
    pub id: String,
    pub slot_id: String,
    pub post_id: String,
    pub recruiter_id: String,
    pub requested_mode: String,
    pub generation: u32,
    pub terms_revision: u32,
    pub post_version: u32,
    pub next_round: u32,
    pub status: String,
    pub next_execution_at_ms: u64,
    pub attempts: u32,
    pub lease_until_ms: Option<u64>,
    pub claim_token: Option<String>,
    pub terminal_reason: Option<String>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Default)]
pub struct WriteRateGate {
    buckets: HashMap<String, Vec<u64>>,
    order: VecDeque<String>,
}

impl WriteRateGate {
    const WINDOW_MS: u64 = 600_000;
    pub(super) const MAX_KEYS: usize = 10_000;

    pub fn check_and_record(
        &mut self,
        user_id: &str,
        action: &str,
        limit: usize,
        now_ms: u64,
    ) -> bool {
        if limit == 0 {
            return false;
        }
        let key = format!("{action}:{user_id}");
        let is_new = !self.buckets.contains_key(&key);
        if is_new {
            while self.buckets.len() >= Self::MAX_KEYS {
                let Some(oldest) = self.order.pop_front() else {
                    break;
                };
                self.buckets.remove(&oldest);
            }
            self.order.push_back(key.clone());
        }
        let recent = self.buckets.entry(key).or_default();
        recent.retain(|&t| now_ms.saturating_sub(t) < Self::WINDOW_MS);
        if recent.len() >= limit {
            return false;
        }
        recent.push(now_ms);
        true
    }

    #[cfg(test)]
    pub(super) fn debug_lens(&self) -> (usize, usize) {
        (self.buckets.len(), self.order.len())
    }
}

pub fn post_user_key(post_id: &str, user_id: &str) -> String {
    format!("{post_id}:{user_id}")
}

pub fn is_post_unavailable(post: &CollabPostRecord, now_ms: u64) -> bool {
    post.status != "open"
        || post.hidden
        || post.deleted_at_ms.is_some()
        || post.deadline_at_ms.is_some_and(|d| d <= now_ms)
}
