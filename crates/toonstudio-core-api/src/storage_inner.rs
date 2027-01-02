//! `InMemoryStorage` 내부 상태 컨테이너 (`StoreInner`) 및 공용 보조 타입.

use serde_json::Value;
use std::collections::HashMap;

use crate::storage_domain_types::{
    BusinessInquiryRecord, CanonSnapshotRecord, ComicWorldSnapshotRecord, FeedbackPostRecord,
    FeedbackReplyRecord, MeCollectionRecord, MeRatingRecord, MeReadRecord, MeReviewRecord,
    OperationPolicyAuditRecord, OperationPolicyReceiptRecord, OperationPolicyStateRecord,
    ParticipationRecord,
};
use crate::storage_types::{
    AppConfigRecord, StorageError, StudioArtifactRecord, StudioBlobRecord, StudioOperationRecord,
    StudioProjectGraphRecord, StudioProjectLibraryEntry, StudioReviewCommentRecord,
    StudioReviewRecord, StudioRevisionRecord, UploadChunkRecord,
    UploadSessionRecord, UserRecord,
};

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
    pub min_session_version: u64,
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
    pub user_credits_used: HashMap<(String, String), u64>,
    pub user_gpu_used: HashMap<(String, String), u64>,
    pub pool_gpu_used: HashMap<String, u64>,

    pub me_ratings: HashMap<(String, String), MeRatingRecord>,
    pub me_reads: HashMap<(String, String), MeReadRecord>,
    pub me_subscriptions: HashMap<(String, String), String>,
    pub me_reviews: HashMap<(String, String), MeReviewRecord>,
    pub me_review_id_index: HashMap<String, (String, String)>,
    pub me_review_likes: HashMap<(String, String), String>,
    pub me_collections: HashMap<String, MeCollectionRecord>,
    pub canon_characters: HashMap<String, CanonSnapshotRecord>,
    pub comic_worlds: HashMap<String, ComicWorldSnapshotRecord>,

    pub feedback_posts: HashMap<String, FeedbackPostRecord>,
    pub feedback_replies: HashMap<String, FeedbackReplyRecord>,
    pub feedback_votes: HashMap<(String, String), String>,
    pub participation_records: HashMap<String, ParticipationRecord>,
    pub operation_policy: Option<OperationPolicyStateRecord>,
    pub operation_policy_audits: Vec<OperationPolicyAuditRecord>,
    pub operation_policy_receipts: HashMap<(String, String), OperationPolicyReceiptRecord>,
    pub business_inquiries: HashMap<String, BusinessInquiryRecord>,
}

use std::collections::BTreeSet;
use std::sync::RwLock;

use crate::crypto::parse_iso8601_ms;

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

pub(crate) fn is_session_allowed(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    session_version: u64,
) -> bool {
    is_session_allowed_with_demo_bypass(inner, user_id, session_version, true)
}

pub(crate) fn is_session_allowed_with_demo_bypass(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    session_version: u64,
    allow_demo_bypass: bool,
) -> bool {
    let Ok(g) = inner.read() else {
        return false;
    };
    let floor = g.min_session_version.max(1);
    if session_version.max(1) < floor {
        return false;
    }
    if allow_demo_bypass && user_id.starts_with("demo-") && session_version == 1 {
        return true;
    }
    let Some(user) = g.users_by_id.get(user_id) else {
        return false;
    };
    user.status == "active" && user.session_version.max(1) == session_version.max(1)
}

pub(crate) fn create_user(
    inner: &RwLock<StoreInner>,
    mut user: UserRecord,
) -> Result<bool, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    if g.user_id_by_email.contains_key(&user.email) {
        return Ok(false);
    }
    let floor = g.min_session_version.max(1);
    user.session_version = user.session_version.max(floor);
    g.user_id_by_email
        .insert(user.email.clone(), user.id.clone());
    g.users_by_id.insert(user.id.clone(), user);
    Ok(true)
}

pub(crate) fn rollback_provisional_user(
    inner: &RwLock<StoreInner>,
    user_id: &str,
) -> Result<bool, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let Some(user) = g.users_by_id.get(user_id) else {
        return Ok(false);
    };
    if user.password_hash.is_some() || !user.linked_providers.is_empty() {
        return Ok(false);
    }
    let email = user.email.clone();
    g.users_by_id.remove(user_id);
    if g.user_id_by_email.get(&email).map(String::as_str) == Some(user_id) {
        g.user_id_by_email.remove(&email);
    }
    Ok(true)
}

pub(crate) fn verify_user_email(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    verified_at: &str,
) -> Result<bool, StorageError> {
    let mut g = inner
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

pub(crate) fn revoke_user_sessions(
    inner: &RwLock<StoreInner>,
    user_id: &str,
) -> Result<u64, StorageError> {
    if user_id.starts_with("demo-") {
        return Ok(1);
    }
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let floor = g.min_session_version.max(1);
    let Some(u) = g.users_by_id.get_mut(user_id) else {
        return Err(StorageError::NotFound("user_not_found".into()));
    };
    u.session_version = u.session_version.saturating_add(1).max(floor);
    Ok(u.session_version)
}

pub(crate) fn revoke_all_user_sessions(
    inner: &RwLock<StoreInner>,
    min_session_version: u64,
) -> Result<usize, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let next_floor = g.min_session_version.max(min_session_version.max(1));
    g.min_session_version = next_floor;
    let mut updated = 0usize;
    for u in g.users_by_id.values_mut() {
        u.session_version = u.session_version.saturating_add(1).max(next_floor);
        updated += 1;
    }
    Ok(updated)
}

pub(crate) fn admin_set_user_role(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    role: &str,
) -> Result<bool, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let floor = g.min_session_version.max(1);
    let Some(u) = g.users_by_id.get_mut(user_id) else {
        return Ok(false);
    };
    u.role = role.to_string();
    u.session_version = u.session_version.saturating_add(1).max(floor);
    Ok(true)
}

pub(crate) fn admin_set_user_status(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    status: &str,
    now_iso: &str,
) -> Result<bool, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let floor = g.min_session_version.max(1);
    let Some(u) = g.users_by_id.get_mut(user_id) else {
        return Ok(false);
    };
    u.status = status.to_string();
    if status == "active" {
        u.deleted_at = None;
    } else {
        if status == "deleted" {
            u.deleted_at = Some(now_iso.to_string());
        }
        u.session_version = u.session_version.saturating_add(1).max(floor);
    }
    Ok(true)
}

pub(crate) fn unlink_provider(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    provider: &str,
) -> Result<(bool, u64), StorageError> {
    let mut g = inner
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

pub(crate) fn force_unlink_provider(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    provider: &str,
) -> Result<bool, StorageError> {
    let mut g = inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let Some(u) = g.users_by_id.get_mut(user_id) else {
        return Ok(false);
    };
    Ok(u.linked_providers.remove(provider))
}

pub(crate) fn issue_one_time_token(
    inner: &RwLock<StoreInner>,
    purpose: &str,
    user_id: &str,
    token_hash: &str,
    expires_at_ms: u64,
) -> Result<(), StorageError> {
    let mut g = inner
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

pub(crate) fn consume_one_time_token(
    inner: &RwLock<StoreInner>,
    purpose: &str,
    token_hash: &str,
    now_ms: u64,
) -> Result<Option<String>, StorageError> {
    let mut g = inner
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

pub(crate) fn get_project_library(
    inner: &RwLock<StoreInner>,
    user_id: &str,
) -> Vec<StudioProjectLibraryEntry> {
    let Ok(g) = inner.read() else {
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

pub(crate) fn sync_project_library(
    inner: &RwLock<StoreInner>,
    user_id: &str,
    incoming: Vec<StudioProjectLibraryEntry>,
    deleted_ids: Vec<String>,
) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
    let mut g = inner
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
