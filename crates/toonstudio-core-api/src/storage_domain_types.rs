//! 확장 이관 도메인(`me`, `feedback`, `community-participation`, `operation-policy`, `business-inquiry`) 저장소 모델.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeRatingRecord {
    pub user_id: String,
    pub title_id: String,
    pub value_x10: i32,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeReadRecord {
    pub user_id: String,
    pub title_id: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeReviewRecord {
    pub id: String,
    pub user_id: String,
    pub title_id: String,
    pub rating_x10: i32,
    pub text: String,
    pub tags: Vec<String>,
    pub spoiler: bool,
    pub hidden: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeCollectionRecord {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub emoji: String,
    pub title_ids: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanonSnapshotRecord {
    pub owner_id: String,
    pub revision: i64,
    pub document: Value,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicWorldSnapshotRecord {
    pub owner_id: String,
    pub revision: i64,
    pub document: Value,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct UserProfilePatch {
    pub name: Option<String>,
    pub bio: Option<Option<String>>,
    pub image: Option<Option<String>>,
    pub creator_role_profile: Option<Value>,
    pub region_settings: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct MeReviewInput {
    pub title_id: String,
    pub rating_x10: i32,
    pub text: String,
    pub tags: Vec<String>,
    pub spoiler: bool,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub enum CollectionMutationCommand {
    Create {
        client_id: Option<String>,
        name: String,
        emoji: String,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    SetItem {
        id: String,
        title_id: String,
        included: bool,
    },
    Toggle {
        id: String,
        title_id: String,
    },
}

#[derive(Debug, Clone, Default)]
pub struct MeMergeInput {
    pub ratings: Vec<(String, i32)>,
    pub reads: Vec<(String, String)>,
    pub subscriptions: Vec<String>,
    pub reviews: Vec<MeReviewInput>,
    pub liked_reviews: Vec<String>,
    pub collections: Vec<MeMergeCollectionInput>,
}

#[derive(Debug, Clone)]
pub struct MeMergeCollectionInput {
    pub client_id: Option<String>,
    pub name: String,
    pub emoji: String,
    pub title_ids: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackPostRecord {
    pub id: String,
    pub user_id: String,
    pub category: String,
    pub title: String,
    pub text: String,
    pub tags: Vec<String>,
    pub hidden: bool,
    pub progress: String,
    pub metadata: Value,
    pub status: String,
    pub answered_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackReplyRecord {
    pub id: String,
    pub post_id: String,
    pub parent_id: Option<String>,
    pub user_id: String,
    pub text: String,
    pub is_official: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default)]
pub struct FeedbackListFilter {
    pub category: String,
    pub status: String,
    pub progress: String,
    pub query: String,
    pub tag: String,
    pub cursor_ms: Option<u64>,
    pub cursor_id: Option<String>,
    pub limit: usize,
    pub viewer_id: Option<String>,
    pub mine: bool,
    pub id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct NewFeedbackPostInput {
    pub category: String,
    pub title: String,
    pub text: String,
    pub tags: Vec<String>,
    pub metadata: Value,
}

#[derive(Debug, Clone)]
pub struct NewFeedbackReplyInput {
    pub post_id: String,
    pub parent_id: Option<String>,
    pub user_id: String,
    pub text: String,
}

#[derive(Debug, Clone)]
pub struct FeedbackProgressUpdateInput {
    pub post_id: String,
    pub user_id: String,
    pub progress: String,
    pub note: String,
    pub expected_progress: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParticipationRecord {
    pub receipt_id: String,
    pub role: String,
    pub age_group: String,
    pub request_hash: String,
    pub withdrawal_hash: String,
    pub payload: Value,
    pub created_at: String,
    pub created_at_ms: u64,
    pub expires_at: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationPolicyStateRecord {
    pub revision: i64,
    pub draft: Value,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationPolicyAuditRecord {
    pub revision: i64,
    pub actor_user_id: String,
    pub reason: String,
    pub before_digest: String,
    pub after_digest: String,
    pub occurred_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationPolicyReceiptRecord {
    pub actor_user_id: String,
    pub mutation_id: String,
    pub request_digest: String,
    pub accepted_revision: i64,
}

#[derive(Debug, Clone)]
pub struct OperationPolicyApplyInput {
    pub actor_user_id: String,
    pub expected_revision: i64,
    pub draft: Value,
    pub mutation_id: String,
    pub preview_digest: String,
    pub reason: String,
    pub request_digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessInquiryRecord {
    pub id: String,
    pub inquiry_type: String,
    pub organization: String,
    pub contact_name: String,
    pub email: String,
    pub website: String,
    pub message: String,
    pub source_path: String,
    pub consent_version: String,
    pub fingerprint: String,
    pub status: String,
    pub created_at: String,
    pub created_at_ms: u64,
    pub updated_at: String,
}
#[derive(Debug, Clone)]
pub struct NewBusinessInquiryInput {
    pub inquiry_type: String,
    pub organization: String,
    pub contact_name: String,
    pub email: String,
    pub website: String,
    pub message: String,
    pub source_path: String,
    pub consent_version: String,
    pub fingerprint: String,
}
