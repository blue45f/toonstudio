//! Core API 영속 저장소 도메인 모델과 오류 계약 (`CoreStorage` 트레이트 공용).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageError {
    NotFound(String),
    Forbidden(String),
    Conflict {
        code: String,
        message: String,
        details: Option<Value>,
    },
    PreconditionFailed {
        code: String,
        message: String,
    },
    BadRequest(String),
    Unprocessable {
        code: String,
        message: String,
    },
    Unavailable(String),
}

impl fmt::Display for StorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound(m) | Self::Forbidden(m) | Self::BadRequest(m) | Self::Unavailable(m) => {
                write!(f, "{m}")
            }
            Self::Conflict { message, .. }
            | Self::PreconditionFailed { message, .. }
            | Self::Unprocessable { message, .. } => write!(f, "{message}"),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserRecord {
    pub id: String,
    pub email: String,
    pub name: Option<String>,
    pub image: Option<String>,
    pub avatar: String,
    pub role: String,
    pub password_hash: Option<String>,
    pub email_verified_at: Option<String>,
    pub status: String,
    pub session_version: u64,
    pub linked_providers: BTreeSet<String>,
    pub created_at: String,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub creator_role_profile: Option<Value>,
    #[serde(default)]
    pub region_settings: Option<Value>,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfigRecord {
    pub monetization_enabled: bool,
    pub billing_mode: String,
    pub auth_kakao: bool,
    pub auth_naver: bool,
    pub show_covers: bool,
    pub show_pricing: bool,
    pub show_availability: bool,
    pub show_synopsis: bool,
    pub show_related_info: bool,
    pub maintenance_mode_enabled: bool,
    pub maintenance_message: String,
}

impl Default for AppConfigRecord {
    fn default() -> Self {
        Self {
            monetization_enabled: false,
            billing_mode: "free".to_string(),
            auth_kakao: false,
            auth_naver: false,
            show_covers: true,
            show_pricing: true,
            show_availability: true,
            show_synopsis: true,
            show_related_info: true,
            maintenance_mode_enabled: false,
            maintenance_message: "시스템 점검 중이에요.".to_string(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectLibraryEntry {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub status: String,
    pub status_before_trash: Option<String>,
    pub template_id: Option<String>,
    pub description: String,
    pub primary_locale: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_opened_at: String,
    pub last_opened_document_id: Option<String>,
    pub thumbnail_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub definition: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioBlobCommitRef {
    pub sha256: String,
    pub role: String,
    pub ordinal: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioArtifactRecord {
    pub id: String,
    pub project_id: String,
    pub kind: String,
    pub title: String,
    pub scope: Value,
    pub head_revision_id: String,
    pub approved_revision_id: Option<String>,
    pub owner_workspace_id: String,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectGraphRecord {
    pub id: String,
    pub work_id: String,
    pub schema_version: u32,
    pub authority_version: String,
    pub owner_user_id: String,
    pub workspace_id: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioRevisionRecord {
    pub id: String,
    pub artifact_id: String,
    pub kind: String,
    pub parent_ids: Vec<String>,
    pub root_graph_hash: String,
    pub operation_first: Option<u64>,
    pub operation_last: Option<u64>,
    pub created_by: Option<String>,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub compatibility_report_id: Option<String>,
    pub provenance_manifest_id: Option<String>,
    pub blob_refs: Vec<StudioBlobCommitRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioOperationRecord {
    pub artifact_id: String,
    pub sequence: u64,
    pub command_id: String,
    pub base_revision_id: String,
    pub result_revision_id: String,
    pub actor_user_id: String,
    pub device_id: String,
    pub command_type: String,
    pub scope: Value,
    pub payload_hash: String,
    pub issued_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioBlobRecord {
    pub hash: String,
    pub size: u64,
    pub media_type: String,
    pub object_key: String,
    pub malware_status: String,
    pub format_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewRecord {
    pub id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub requested_by: Option<String>,
    pub title: String,
    pub status: String,
    pub reviewer_ids: Vec<String>,
    pub decided_at: Option<String>,
    pub decided_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewCommentRecord {
    pub id: String,
    pub review_id: String,
    pub artifact_id: String,
    pub anchor: Value,
    pub author_id: String,
    pub body: String,
    pub severity: String,
    pub status: String,
    pub assignee_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub due_at: Option<String>,
    pub resolution_revision_id: Option<String>,
    pub resolved_by: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadSessionRecord {
    pub id: String,
    pub owner_user_id: String,
    pub file_name: String,
    pub content_type: String,
    pub total_bytes: u64,
    pub chunk_size_bytes: u64,
    pub total_chunks: u32,
    pub expected_sha256: Option<String>,
    pub state: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone)]
pub struct UploadChunkRecord {
    pub session_id: String,
    pub chunk_index: u32,
    pub byte_length: usize,
    pub sha256: String,
    pub bytes: bytes::Bytes,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficEventRecord {
    pub kind: String,
    pub path: String,
    pub visitor_hash: String,
    pub session_hash: String,
    pub occurred_at: String,
    pub metadata: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyCreditsSnapshot {
    pub source: String,
    pub plan_id: String,
    pub base_monthly_credits: u64,
    pub activity_earned_credits: u64,
    pub daily_activity_earned_credits: u64,
    pub used_credits: u64,
    pub gpu_pool_used_credits: u64,
    pub gpu_pool_total_used_credits: u64,
}
