#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 도메인 타입, 상수, 영속 레코드 및 공통 오류 빌더.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::sha256_hex;
use crate::security_middleware::ApiError;

pub const SOCIAL_THREAD_PREFIX: &str = "toonspectrum:market-package:";
pub const SOCIAL_COMMENT_PREFIX: &str = "market-comment:";
pub const SOCIAL_REVIEW_PREFIX: &str = "market-review:";
pub const MARKET_SOCIAL_BOUNDARY_MESSAGE: &str =
    "마켓 댓글과 평가는 마켓 전용 API에서만 변경할 수 있어요.";

pub const PURCHASE_VERIFICATION_MEDIA_TYPE: &str =
    "application/vnd.toonstudio.market-social.purchase-verification+json";
pub const REVIEW_PHOTO_MEDIA_TYPE: &str =
    "application/vnd.toonstudio.market-social.review-photos+json";
pub const REVIEW_CURATION_MEDIA_TYPE: &str =
    "application/vnd.toonstudio.marketplace-review-curation.v1+json";

pub const MAX_MANIFEST_BYTES: usize = 64 * 1024;
pub const MAX_ENTRY_BYTES: usize = 16 * 1024;
pub const MAX_ENTRIES: usize = 32;
pub const MAX_PAGE_SIZE: usize = 20;
pub const MAX_MODERATION_PAGE_SIZE: usize = 50;
pub const MAX_LIBRARY_PAGE_SIZE: usize = 50;
pub const MAX_CURSOR_CHARS: usize = 512;
pub const MAX_RELEASE_ORDINAL: u32 = 2_147_483_647;
pub const MAX_CATALOG_PRICE_KRW: u64 = 10_000_000;
pub const DEFAULT_PAID_MARKET_PRICE_KRW: u64 = 300;

pub const PUBLISH_RATE_LIMIT: usize = 20;
pub const PUBLISH_WINDOW_MS: u64 = 60 * 60 * 1_000;
pub const REPORT_RATE_LIMIT: usize = 20;
pub const REPORT_WINDOW_MS: u64 = 24 * 60 * 60 * 1_000;

pub const COMMENT_MAX_CHARS: usize = 700;
pub const COMMENT_PAGE_SIZE: usize = 200;
pub const REVIEW_TITLE_MAX_CHARS: usize = 80;
pub const REVIEW_CONTENT_MAX_CHARS: usize = 1_000;
pub const REVIEW_ROLE_MAX_CHARS: usize = 40;
pub const REVIEW_TAG_MAX_CHARS: usize = 24;
pub const REVIEW_MAX_TAGS: usize = 5;
pub const REVIEW_PAGE_SIZE: usize = 100;

pub const CURATION_REASON_MAX_CHARS: usize = 1_000;
pub const CURATION_MAX_REVISION: u32 = 2_147_483_647;

pub const ATTACHMENT_MAX_COUNT: usize = 5;
pub const ATTACHMENT_MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;
pub const ATTACHMENT_MAX_DIMENSION: u32 = 4_096;
pub const ATTACHMENT_MAX_PIXELS: u64 = 4_194_304;
pub const ATTACHMENT_TTL_MS: u64 = 24 * 60 * 60 * 1_000;
pub const ATTACHMENT_PENDING_LIMIT: usize = 10;
pub const ATTACHMENT_DAILY_LIMIT: usize = 50;
pub const ATTACHMENT_UPLOAD_CONCURRENCY: usize = 4;
pub const MARKET_ATTACHMENT_RUNTIME_MAX_BYTES: usize = 64 * 1024 * 1024;
pub const MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES: usize = 20 * 1024 * 1024;

pub const AI_BRIEF_MAX_CHARS: usize = 500;
pub const AI_MAX_CANDIDATES: usize = 20;
pub const AI_MAX_RECOMMENDATIONS: usize = 5;
pub const AI_REASON_MAX_CHARS: usize = 240;
pub const AI_PROMPT_MAX_BYTES: usize = 12_000;
pub const AI_CACHE_CAPACITY: usize = 500;

pub const RESOURCE_KINDS: [&str; 7] = [
    "asset",
    "brush",
    "filter",
    "palette",
    "template",
    "3d-preset",
    "3d-asset",
];
pub const RESOURCE_LICENSES: [&str; 5] = [
    "toonstudio-standard",
    "toonspectrum-standard",
    "cc0-1.0",
    "cc-by-4.0",
    "cc-by-nc-4.0",
];
pub const RESOURCE_ENGINES: [&str; 4] = ["canvas2d", "webgl2", "webgpu", "three"];
pub const PROVENANCE_ORIGINS: [&str; 2] = ["original", "permissive"];
pub const REPORT_REASONS: [&str; 5] = ["copyright", "unsafe", "spam", "misleading", "other"];
pub const REPORT_STATUSES: [&str; 3] = ["open", "resolved", "dismissed"];
pub const MODERATION_ACTIONS: [&str; 3] = ["hide", "restore", "dismiss"];
pub const RESOURCE_SORTS: [&str; 8] = [
    "newest",
    "relevance",
    "nameAsc",
    "nameDesc",
    "priceAsc",
    "priceDesc",
    "reviewCount",
    "helpfulCount",
];
pub const STUDIO_CONFIRMABLE_KINDS: [&str; 3] = ["brush", "filter", "palette"];

pub fn package_key(publisher_id: &str, package_id: &str) -> String {
    format!("{}\0{}", publisher_id.trim(), package_id.trim())
}

pub fn package_key_hash_hex(publisher_id: &str, package_id: &str) -> String {
    sha256_hex(package_key(publisher_id, package_id).as_bytes())
}

pub fn logical_pack_id(publisher_id: &str, package_id: &str) -> String {
    format!("community:{}", package_key_hash_hex(publisher_id, package_id))
}

pub fn package_thread_id(publisher_id: &str, package_id: &str) -> String {
    format!(
        "{SOCIAL_THREAD_PREFIX}{}",
        package_key_hash_hex(publisher_id, package_id)
    )
}

pub fn catalog_product_id(publisher_id: &str, package_id: &str) -> String {
    format!("{publisher_id}/{package_id}")
}

pub fn studio_confirmable_kind(kind: &str) -> bool {
    STUDIO_CONFIRMABLE_KINDS.contains(&kind)
}

pub fn is_catalog_sort(sort: &str) -> bool {
    matches!(
        sort,
        "priceAsc" | "priceDesc" | "reviewCount" | "helpfulCount"
    )
}

pub fn is_price_sort(sort: &str) -> bool {
    matches!(sort, "priceAsc" | "priceDesc")
}

pub fn is_name_sort(sort: &str) -> bool {
    matches!(sort, "nameAsc" | "nameDesc")
}

pub fn is_hex64_lower(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn placement_priority(placement: &str) -> u8 {
    match placement {
        "featured" => 0,
        "deprioritized" => 2,
        _ => 1,
    }
}

pub fn bad_request_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        400,
        json!({ "statusCode": 400, "error": "Bad Request", "code": code, "message": message }),
    )
}

pub fn not_found_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        404,
        json!({ "statusCode": 404, "error": "Not Found", "code": code, "message": message }),
    )
}

pub fn too_many_requests_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        429,
        json!({ "statusCode": 429, "error": "Too Many Requests", "code": code, "message": message }),
    )
}

pub fn service_unavailable_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        503,
        json!({ "statusCode": 503, "error": "Service Unavailable", "code": code, "message": message }),
    )
}

pub fn payment_required_error(amount: u64, resource_id: &str) -> ApiError {
    ApiError::new(
        402,
        json!({
            "statusCode": 402,
            "error": "Payment Required",
            "code": "commerce_payment_required",
            "message": "이 리소스는 결제 후 내 소재에 추가할 수 있어요.",
            "amount": amount,
            "currency": "KRW",
            "resourceId": resource_id,
        }),
    )
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceReleaseRecord {
    pub id: String,
    pub publisher_id: String,
    pub package_id: String,
    pub name: String,
    pub description: String,
    pub kind: String,
    pub resource_version: String,
    pub minimum_studio_version: String,
    pub release_ordinal: u32,
    pub tags: Vec<String>,
    pub license: String,
    pub contains_ai: bool,
    pub engines: Vec<String>,
    pub provenance_origin: String,
    pub manifest: Value,
    pub manifest_hash: String,
    pub manifest_byte_size: usize,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub delisted_at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageModerationRecord {
    pub publisher_id: String,
    pub package_id: String,
    pub state: String,
    pub revision: u32,
    pub hidden_at_ms: Option<u64>,
    pub current_decision_id: Option<String>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageModerationDecisionRecord {
    pub id: String,
    pub publisher_id: String,
    pub package_id: String,
    pub revision: u32,
    pub action: String,
    pub reviewer_id: String,
    pub note: String,
    pub source_resource_id: String,
    pub source_report_id: Option<String>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceReportRecord {
    pub id: String,
    pub resource_id: Option<String>,
    pub resource_snapshot_id: String,
    pub package_publisher_id: String,
    pub package_id: String,
    pub package_moderation_revision: u32,
    pub package_report_epoch: u32,
    pub reporter_id: Option<String>,
    pub reporter_key_hash: String,
    pub reason: String,
    pub details: String,
    pub status: String,
    pub resolution_note: String,
    pub reviewed_by: Option<String>,
    pub reviewed_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub evidence: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItemRecord {
    pub id: String,
    pub user_id: String,
    pub package_key_hash: String,
    pub publisher_id: Option<String>,
    pub package_id: String,
    pub kind: String,
    pub name_snapshot: String,
    pub added_from_release_id: Option<String>,
    pub added_from_resource_version: String,
    pub added_from_release_ordinal: u32,
    pub added_from_manifest_hash: String,
    pub added_at_ms: u64,
    pub archived_at_ms: Option<u64>,
    pub last_confirmed_release_id: Option<String>,
    pub last_confirmed_resource_version: Option<String>,
    pub last_confirmed_release_ordinal: Option<u32>,
    pub last_confirmed_manifest_hash: Option<String>,
    pub first_confirmed_at_ms: Option<u64>,
    pub last_confirmed_at_ms: Option<u64>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketCommentRecord {
    pub id: String,
    pub thread_id: String,
    pub parent_id: Option<String>,
    pub user_id: String,
    pub content: String,
    pub deleted_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketReviewRecord {
    pub id: String,
    pub thread_id: String,
    pub user_id: String,
    pub rating: u8,
    pub title: String,
    pub content: String,
    pub role_tag: Option<String>,
    pub tags: Vec<String>,
    pub qualification: String,
    pub source_resource_version: String,
    pub installed_resource_version: Option<String>,
    pub hidden: bool,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCurationRecord {
    pub review_id: String,
    pub placement: String,
    pub revision: u32,
    pub reason: String,
    pub updated_by: String,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCurationAuditRecord {
    pub id: String,
    pub review_id: String,
    pub thread_id: String,
    pub previous_placement: String,
    pub placement: String,
    pub previous_revision: u32,
    pub revision: u32,
    pub actor_id: String,
    pub reason: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ReviewAttachmentStorageRef {
    PrivateObject {
        reference: Value,
    },
    LocalFile {
        relative_path: String,
    },
    InMemory,
}

pub fn is_safe_relative_attachment_path(rel: &str) -> bool {
    let Some((prefix, file)) = rel.split_once('/') else {
        return false;
    };
    if file.contains('/') || file.contains('\\') || rel.contains("..") {
        return false;
    }
    let Some(att_id) = file.strip_suffix(".bin") else {
        return false;
    };
    if !crate::routes::me_validation::is_valid_uuid(att_id)
        || att_id != att_id.to_ascii_lowercase()
    {
        return false;
    }
    prefix.len() == 2
        && prefix == &att_id[..2]
        && prefix
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl ReviewAttachmentStorageRef {
    pub fn valid(&self) -> bool {
        match self {
            Self::PrivateObject { reference } => reference.is_object(),
            Self::LocalFile { relative_path } => is_safe_relative_attachment_path(relative_path),
            Self::InMemory => true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewAttachmentMetaRecord {
    pub id: String,
    pub owner_id: String,
    pub operation_id: String,
    pub thread_id: String,
    pub resource_id: String,
    pub review_id: Option<String>,
    pub review_key: Option<String>,
    pub position: Option<usize>,
    pub state: String,
    pub content_type: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub byte_length: Option<usize>,
    pub digest: Option<String>,
    #[serde(default)]
    pub storage_ref: Option<ReviewAttachmentStorageRef>,
    pub expires_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedRecommendationRecord {
    pub key: String,
    pub request_hash: String,
    pub candidate_hashes: BTreeMap<String, String>,
    pub response: Value,
    pub created_at_ms: u64,
}
