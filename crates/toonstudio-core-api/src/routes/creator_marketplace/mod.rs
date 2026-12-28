#![forbid(unsafe_code)]
//! 창작자 마켓플레이스(`/api/creator/marketplace/*`, 34개 라우트) 통합 영속 원장 및 디스패처.

mod catalog_cursor;
mod catalog_search;
mod commerce_and_projection;
mod image_sanitizer;
mod library_ops;
mod library_projection;
mod manifest_validation;
mod moderation_ops;
mod pg17;
mod pg17_attachments;
mod pg17_catalog_publish;
mod pg17_social;
mod photo_reviews;
mod publish_and_moderation;
mod recommendations;
mod resource_history;
mod resource_projection;
mod resources_catalog;
mod review_attachment_io;
mod review_attachment_storage;
mod review_attachments;
mod review_curation;
mod semver_and_canon;
mod social_and_curation;
mod social_projection;
pub(crate) mod starter_catalog;
pub mod types;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_commerce_and_idempotency;
#[cfg(test)]
mod tests_edge_cases;
#[cfg(test)]
mod tests_moderation_and_library;
#[cfg(test)]
mod tests_pg17;
#[cfg(test)]
mod tests_quota_and_ai;
#[cfg(test)]
mod tests_review_attachments;
#[cfg(test)]
mod tests_security_audit;
#[cfg(test)]
mod tests_social_and_attachments;
#[cfg(test)]
mod tests_starter_catalog;

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::domain_store::Ledger;
use super::domain_users::Actor;
use super::me_validation::is_valid_uuid;
use super::CoreState;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

use types::{
    is_hex64_lower, service_unavailable_code, too_many_requests_code, CachedRecommendationRecord,
    LibraryItemRecord, MarketCommentRecord, MarketReviewRecord, PackageModerationDecisionRecord,
    PackageModerationRecord, ResourceReleaseRecord, ResourceReportRecord,
    ReviewAttachmentMetaRecord, ReviewAttachmentStorageRef, ReviewCurationAuditRecord,
    ReviewCurationRecord, ATTACHMENT_UPLOAD_CONCURRENCY,
    MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES, MARKET_ATTACHMENT_RUNTIME_MAX_BYTES,
    SOCIAL_COMMENT_PREFIX, SOCIAL_REVIEW_PREFIX, SOCIAL_THREAD_PREFIX,
};

pub(crate) use commerce_and_projection::{
    resolve_marketplace_checkout_target, MarketplaceCheckoutInfo, MarketplaceCheckoutTarget,
};
pub(crate) use resource_projection::resolve_marketplace_order_metadata;
pub(crate) use types::DEFAULT_PAID_MARKET_PRICE_KRW as DEFAULT_PAID_MARKET_PRICE_KRW_BRIDGE;
pub use types::{
    logical_pack_id, package_thread_id, MARKET_SOCIAL_BOUNDARY_MESSAGE,
};

const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorMarketplaceLedger {
    #[serde(default)]
    pub resources: BTreeMap<String, ResourceReleaseRecord>,
    #[serde(default)]
    pub package_moderation: BTreeMap<String, PackageModerationRecord>,
    #[serde(default)]
    pub moderation_decisions: Vec<PackageModerationDecisionRecord>,
    #[serde(default)]
    pub reports: BTreeMap<String, ResourceReportRecord>,
    #[serde(default)]
    pub publish_events: BTreeMap<String, Vec<u64>>,
    #[serde(default)]
    pub report_events: BTreeMap<String, Vec<u64>>,
    #[serde(default)]
    pub library_items: BTreeMap<String, LibraryItemRecord>,
    #[serde(default)]
    pub comments: BTreeMap<String, MarketCommentRecord>,
    #[serde(default)]
    pub comment_likes: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub reviews: BTreeMap<String, MarketReviewRecord>,
    #[serde(default)]
    pub review_helpful: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub review_curations: BTreeMap<String, ReviewCurationRecord>,
    #[serde(default)]
    pub review_curation_audits: Vec<ReviewCurationAuditRecord>,
    #[serde(default)]
    pub review_attachments: BTreeMap<String, ReviewAttachmentMetaRecord>,
    #[serde(default)]
    pub recommendation_cache: BTreeMap<String, CachedRecommendationRecord>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disable_starter_catalog: bool,
}

impl Ledger for CreatorMarketplaceLedger {
    const NAME: &'static str = "creator_marketplace";

    fn valid(&self) -> bool {
        if self.resources.len() > 200_000
            || self.reports.len() > 200_000
            || self.library_items.len() > 500_000
            || self.comments.len() > 500_000
            || self.reviews.len() > 200_000
            || self.review_attachments.len() > 500_000
        {
            return false;
        }
        let resources_ok = self.resources.iter().all(|(k, r)| {
            r.id == *k
                && is_valid_uuid(&r.id)
                && !r.publisher_id.trim().is_empty()
                && !r.package_id.trim().is_empty()
                && r.release_ordinal >= 1
                && is_hex64_lower(&r.manifest_hash)
        });
        let moderation_ok = self.package_moderation.values().all(|m| {
            matches!(m.state.as_str(), "active" | "hidden")
                && ((m.state == "hidden") == m.hidden_at_ms.is_some())
                && !(m.revision == 0 && m.state != "active")
        });
        let reports_ok = self.reports.iter().all(|(k, r)| {
            r.id == *k
                && is_valid_uuid(&r.id)
                && matches!(r.status.as_str(), "open" | "resolved" | "dismissed")
        });
        let library_ok = self.library_items.iter().all(|(k, item)| {
            item.id == *k
                && is_valid_uuid(&item.id)
                && is_hex64_lower(&item.package_key_hash)
                && !item.user_id.trim().is_empty()
        });
        let reviews_ok = self.reviews.iter().all(|(k, r)| {
            r.id == *k
                && is_valid_uuid(&r.id)
                && r.thread_id.starts_with(SOCIAL_THREAD_PREFIX)
                && (1..=5).contains(&r.rating)
        });
        let curations_ok = self.review_curations.iter().all(|(k, c)| {
            c.review_id == *k
                && matches!(c.placement.as_str(), "featured" | "normal" | "deprioritized")
                && c.revision >= 1
        });
        let attachments_ok = self.review_attachments.iter().all(|(k, a)| {
            a.id == *k
                && is_valid_uuid(&a.id)
                && matches!(
                    a.state.as_str(),
                    "reserved" | "uploading" | "ready" | "deleting" | "deleted"
                )
                && a.storage_ref
                    .as_ref()
                    .is_none_or(ReviewAttachmentStorageRef::valid)
        });
        resources_ok
            && moderation_ok
            && reports_ok
            && library_ok
            && reviews_ok
            && curations_ok
            && attachments_ok
    }
}

#[derive(Debug, Clone)]
struct AttachmentRuntimeEntry {
    bytes: Vec<u8>,
    expires_at_ms: Option<u64>,
    owner_user_id: String,
}

#[derive(Debug, Default)]
struct AttachmentBytesState {
    entries: HashMap<String, AttachmentRuntimeEntry>,
    total_bytes: usize,
    per_user_draft_bytes: HashMap<String, usize>,
}

impl AttachmentBytesState {
    fn remove_entry(&mut self, id: &str) -> Option<AttachmentRuntimeEntry> {
        let old = self.entries.remove(id)?;
        self.total_bytes = self.total_bytes.saturating_sub(old.bytes.len());
        if old.expires_at_ms.is_some() {
            if let Some(cur) = self.per_user_draft_bytes.get_mut(&old.owner_user_id) {
                *cur = cur.saturating_sub(old.bytes.len());
                if *cur == 0 {
                    self.per_user_draft_bytes.remove(&old.owner_user_id);
                }
            }
        }
        Some(old)
    }

    fn sweep_expired(&mut self, now_ms: u64) -> usize {
        let expired_ids: Vec<String> = self
            .entries
            .iter()
            .filter_map(|(id, entry)| {
                entry
                    .expires_at_ms
                    .filter(|&exp| exp <= now_ms)
                    .map(|_| id.clone())
            })
            .collect();
        let count = expired_ids.len();
        for id in expired_ids {
            self.remove_entry(&id);
        }
        count
    }
}

/// 대용량 후기 사진 바이트와 동시 업로드(최대 4건)·만료/RAM 상한을 WAL JSON에서 분리 관리하는 런타임.
#[derive(Debug, Default)]
pub struct CreatorMarketplaceAttachmentRuntime {
    bytes_store: Mutex<AttachmentBytesState>,
    active_uploads: Mutex<usize>,
    enabled_override: Mutex<Option<bool>>,
    local_dir_override: Mutex<Option<std::path::PathBuf>>,
}

pub(crate) struct UploadSlotGuard<'a> {
    runtime: &'a CreatorMarketplaceAttachmentRuntime,
}

impl Drop for UploadSlotGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.runtime.active_uploads.lock() {
            *active = active.saturating_sub(1);
        }
    }
}

impl CreatorMarketplaceAttachmentRuntime {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn photos_enabled(&self) -> bool {
        if let Ok(ov) = self.enabled_override.lock() {
            if let Some(flag) = *ov {
                return flag;
            }
        }
        std::env::var("MARKET_REVIEW_IMAGES_ENABLED")
            .ok()
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"))
    }

    #[cfg(test)]
    pub(crate) fn set_enabled_override(&self, value: Option<bool>) {
        if let Ok(mut ov) = self.enabled_override.lock() {
            *ov = value;
        }
    }

    pub(crate) fn local_dir_override(&self) -> Option<std::path::PathBuf> {
        self.local_dir_override
            .lock()
            .ok()
            .and_then(|ov| ov.clone())
    }

    #[cfg(test)]
    pub(crate) fn set_local_dir_override(&self, dir: Option<std::path::PathBuf>) {
        if let Ok(mut ov) = self.local_dir_override.lock() {
            *ov = dir;
        }
    }

    pub(crate) fn acquire_upload_slot(&self) -> Result<UploadSlotGuard<'_>, ApiError> {
        let mut active = self
            .active_uploads
            .lock()
            .map_err(|_| ApiError::new(503, serde_json::json!({ "code": "review_photos_unavailable" })))?;
        if *active >= ATTACHMENT_UPLOAD_CONCURRENCY {
            return Err(too_many_requests_code(
                "review_attachment_upload_busy",
                "사진 업로드 요청이 몰려 있어요. 잠시 후 다시 시도해 주세요.",
            ));
        }
        *active += 1;
        Ok(UploadSlotGuard { runtime: self })
    }

    pub fn sweep_expired(&self, now_ms: u64) -> usize {
        self.bytes_store
            .lock()
            .map(|mut store| store.sweep_expired(now_ms))
            .unwrap_or(0)
    }

    pub(crate) fn check_can_reserve(&self, owner_user_id: &str, now_ms: u64) -> Result<(), ApiError> {
        let mut store = self.bytes_store.lock().map_err(|_| {
            service_unavailable_code(
                "review_photos_unavailable",
                "후기 사진 기능을 현재 사용할 수 없어요.",
            )
        })?;
        store.sweep_expired(now_ms);
        let user_draft = store
            .per_user_draft_bytes
            .get(owner_user_id)
            .copied()
            .unwrap_or(0);
        if user_draft >= MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES {
            return Err(too_many_requests_code(
                "review_attachment_draft_quota_exceeded",
                "사용자 임시 사진 저장 한도를 초과했어요.",
            ));
        }
        if store.total_bytes >= MARKET_ATTACHMENT_RUNTIME_MAX_BYTES {
            return Err(service_unavailable_code(
                "review_attachment_storage_full",
                "후기 사진 저장 공간이 가득 찼어요. 잠시 후 다시 시도해 주세요.",
            ));
        }
        Ok(())
    }

    pub(crate) fn put_bytes(
        &self,
        id: &str,
        data: Vec<u8>,
        expires_at_ms: Option<u64>,
        owner_user_id: &str,
        now_ms: u64,
    ) -> Result<(), ApiError> {
        let mut store = self.bytes_store.lock().map_err(|_| {
            service_unavailable_code(
                "review_photos_unavailable",
                "후기 사진 기능을 현재 사용할 수 없어요.",
            )
        })?;
        store.sweep_expired(now_ms);

        let new_len = data.len();
        let existing_len = store.entries.get(id).map_or(0, |e| e.bytes.len());
        let existing_user_draft_len = store
            .entries
            .get(id)
            .filter(|e| e.expires_at_ms.is_some() && e.owner_user_id == owner_user_id)
            .map_or(0, |e| e.bytes.len());

        if expires_at_ms.is_some() {
            let cur_user_draft = store
                .per_user_draft_bytes
                .get(owner_user_id)
                .copied()
                .unwrap_or(0);
            let next_user_draft = cur_user_draft
                .saturating_sub(existing_user_draft_len)
                .saturating_add(new_len);
            if next_user_draft > MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES {
                return Err(too_many_requests_code(
                    "review_attachment_draft_quota_exceeded",
                    "사용자 임시 사진 저장 한도를 초과했어요.",
                ));
            }
        }

        let next_total = store
            .total_bytes
            .saturating_sub(existing_len)
            .saturating_add(new_len);
        if next_total > MARKET_ATTACHMENT_RUNTIME_MAX_BYTES {
            return Err(service_unavailable_code(
                "review_attachment_storage_full",
                "후기 사진 저장 공간이 가득 찼어요. 잠시 후 다시 시도해 주세요.",
            ));
        }

        store.remove_entry(id);
        store.total_bytes = store.total_bytes.saturating_add(new_len);
        if expires_at_ms.is_some() {
            *store
                .per_user_draft_bytes
                .entry(owner_user_id.to_string())
                .or_default() += new_len;
        }
        store.entries.insert(
            id.to_string(),
            AttachmentRuntimeEntry {
                bytes: data,
                expires_at_ms,
                owner_user_id: owner_user_id.to_string(),
            },
        );
        Ok(())
    }

    pub(crate) fn mark_attached(&self, id: &str) {
        if let Ok(mut store) = self.bytes_store.lock() {
            let released = if let Some(entry) = store.entries.get_mut(id) {
                if entry.expires_at_ms.take().is_some() {
                    Some((entry.owner_user_id.clone(), entry.bytes.len()))
                } else {
                    None
                }
            } else {
                None
            };
            if let Some((owner_id, byte_len)) = released {
                if let Some(cur) = store.per_user_draft_bytes.get_mut(&owner_id) {
                    *cur = cur.saturating_sub(byte_len);
                    if *cur == 0 {
                        store.per_user_draft_bytes.remove(&owner_id);
                    }
                }
            }
        }
    }

    pub(crate) fn get_bytes(&self, id: &str, now_ms: u64) -> Option<Vec<u8>> {
        let mut store = self.bytes_store.lock().ok()?;
        store.sweep_expired(now_ms);
        store.entries.get(id).map(|e| e.bytes.clone())
    }

    pub(crate) fn remove_bytes(&self, id: &str) {
        if let Ok(mut store) = self.bytes_store.lock() {
            store.remove_entry(id);
        }
    }

    #[cfg(test)]
    pub(crate) fn total_bytes(&self) -> usize {
        self.bytes_store
            .lock()
            .map(|store| store.total_bytes)
            .unwrap_or(0)
    }

    #[cfg(test)]
    pub(crate) fn user_draft_bytes(&self, user_id: &str) -> usize {
        self.bytes_store
            .lock()
            .ok()
            .and_then(|store| store.per_user_draft_bytes.get(user_id).copied())
            .unwrap_or(0)
    }
}

/// `/api/creator/marketplace(/*)` 및 방어 별칭 `/api/creator-marketplace(/*)` 매칭(`//` 병합).
pub fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    let Some(api) = segs.next() else {
        return false;
    };
    if !api.eq_ignore_ascii_case("api") {
        return false;
    }
    let Some(second) = segs.next() else {
        return false;
    };
    if second.eq_ignore_ascii_case("creator-marketplace") {
        return true;
    }
    second.eq_ignore_ascii_case("creator")
        && segs
            .next()
            .is_some_and(|third| third.eq_ignore_ascii_case("marketplace"))
}

/// 전역 소셜 경계 헬퍼: `me.rs`·일반 커뮤니티 API에서 마켓 예약 ID 변조를 차단할 때 사용한다.
pub fn is_market_social_reserved_id(id: &str) -> bool {
    let lower = id.trim().to_ascii_lowercase();
    lower.starts_with(SOCIAL_THREAD_PREFIX)
        || lower.starts_with(SOCIAL_COMMENT_PREFIX)
        || lower.starts_with(SOCIAL_REVIEW_PREFIX)
        || lower.starts_with("market-review")
}

pub(super) fn split_subpath(req: &HttpRequest) -> Option<(Vec<String>, Vec<&str>)> {
    let orig_all: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    if orig_all
        .first()
        .is_none_or(|s| !s.eq_ignore_ascii_case("api"))
    {
        return None;
    }
    let drop_count = if orig_all
        .get(1)
        .is_some_and(|s| s.eq_ignore_ascii_case("creator-marketplace"))
    {
        2
    } else if orig_all
        .get(1)
        .is_some_and(|s| s.eq_ignore_ascii_case("creator"))
        && orig_all
            .get(2)
            .is_some_and(|s| s.eq_ignore_ascii_case("marketplace"))
    {
        3
    } else {
        return None;
    };
    let orig_segs: Vec<&str> = orig_all.into_iter().skip(drop_count).collect();
    let low_segs: Vec<String> = orig_segs.iter().map(|s| s.to_ascii_lowercase()).collect();
    Some((low_segs, orig_segs))
}

pub(super) fn require_uuid_param(raw: &str, name: &str) -> Result<String, ApiError> {
    if !is_valid_uuid(raw) {
        return Err(ApiError::bad_request(&format!(
            "{name} 파라미터는 유효한 UUID여야 해요."
        )));
    }
    Ok(raw.to_ascii_lowercase())
}

pub(in crate::routes) fn handle(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("creator-marketplace") {
        return pg17::handle(state, runtime, req, ctx);
    }
    let Some((low, orig)) = split_subpath(req) else {
        return Ok(None);
    };
    let low_refs: Vec<&str> = low.iter().map(String::as_str).collect();
    match (&req.method, low_refs.as_slice()) {
        // ── Group A & F: /resources ──
        (HttpMethod::Get | HttpMethod::Head, ["resources"]) => {
            resources_catalog::handle_list_public(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["resources"]) => {
            publish_and_moderation::handle_publish(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["resources", "recommendations"]) => {
            recommendations::handle_recommendations(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "moderation"]) => {
            publish_and_moderation::handle_list_moderation(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Patch, ["resources", "moderation", "reports", _]) => {
            let id = require_uuid_param(orig[3], "id")?;
            publish_and_moderation::handle_dismiss_orphan_report(state, ledger, req, ctx, &id)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "mine"]) => {
            resources_catalog::handle_list_mine(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "mine", "heads"]) => {
            resources_catalog::handle_list_owned_heads(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "mine", "history"]) => {
            resources_catalog::handle_list_owned_history(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "identity", _]) => {
            let id = require_uuid_param(orig[2], "id")?;
            resources_catalog::handle_get_identity(state, ledger, req, ctx, &id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", "history", _]) => {
            let id = require_uuid_param(orig[2], "id")?;
            resources_catalog::handle_public_history(state, ledger, req, ctx, &id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", _]) => {
            let id = require_uuid_param(orig[1], "id")?;
            resources_catalog::handle_get_by_id(state, ledger, req, ctx, &id).map(Some)
        }
        (HttpMethod::Delete, ["resources", _]) => {
            let id = require_uuid_param(orig[1], "id")?;
            publish_and_moderation::handle_delete_owned(state, ledger, ctx, &id).map(Some)
        }
        (HttpMethod::Post, ["resources", _, "report"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            publish_and_moderation::handle_report(state, ledger, req, ctx, &id).map(Some)
        }
        (HttpMethod::Post, ["resources", _, "relist"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            publish_and_moderation::handle_relist_owned(state, ledger, ctx, &id).map(Some)
        }
        (HttpMethod::Patch, ["resources", _, "moderation"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            publish_and_moderation::handle_moderate_resource(state, ledger, req, ctx, &id).map(Some)
        }

        // ── Group C: /resources/:id/social, comments, reviews ──
        (HttpMethod::Get | HttpMethod::Head, ["resources", _, "social"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            social_and_curation::handle_get_social(state, ledger, runtime, req, ctx, &id).map(Some)
        }
        (HttpMethod::Post, ["resources", _, "comments"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            social_and_curation::handle_create_comment(state, ledger, runtime, req, ctx, &id)
                .map(Some)
        }
        (HttpMethod::Delete, ["resources", _, "comments", _]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let cid = require_uuid_param(orig[3], "commentId")?;
            social_and_curation::handle_delete_comment(state, ledger, runtime, req, ctx, &id, &cid)
                .map(Some)
        }
        (HttpMethod::Post, ["resources", _, "comments", _, "like"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let cid = require_uuid_param(orig[3], "commentId")?;
            social_and_curation::handle_toggle_comment_like(
                state, ledger, runtime, req, ctx, &id, &cid,
            )
            .map(Some)
        }
        (HttpMethod::Put, ["resources", _, "review"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            social_and_curation::handle_upsert_review(state, ledger, runtime, req, ctx, &id)
                .map(Some)
        }
        (HttpMethod::Delete, ["resources", _, "review"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            social_and_curation::handle_delete_review(state, ledger, runtime, req, ctx, &id)
                .map(Some)
        }
        (HttpMethod::Post, ["resources", _, "reviews", _, "helpful"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let rid = require_uuid_param(orig[3], "reviewId")?;
            social_and_curation::handle_toggle_review_helpful(
                state, ledger, runtime, req, ctx, &id, &rid,
            )
            .map(Some)
        }

        // ── Group E: /resources/:id/review-attachments & photo-reviews ──
        (HttpMethod::Post, ["resources", _, "review-attachments", "intents"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            review_attachments::handle_create_intent(state, ledger, runtime, req, ctx, &id)
                .map(Some)
        }
        (HttpMethod::Put, ["resources", _, "review-attachments", _, "content"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let att_id = require_uuid_param(orig[3], "attachmentId")?;
            review_attachments::handle_upload_content(
                state, ledger, runtime, req, ctx, &id, &att_id,
            )
            .map(Some)
        }
        (HttpMethod::Delete, ["resources", _, "review-attachments", _]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let att_id = require_uuid_param(orig[3], "attachmentId")?;
            review_attachments::handle_delete_attachment(state, ledger, runtime, ctx, &id, &att_id)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", _, "review-attachments", _, "content"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            let att_id = require_uuid_param(orig[3], "attachmentId")?;
            review_attachments::handle_get_attachment_content(
                state, ledger, runtime, ctx, &id, &att_id,
            )
            .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["resources", _, "photo-reviews"]) => {
            let id = require_uuid_param(orig[1], "id")?;
            review_attachments::handle_list_photo_reviews(state, ledger, runtime, req, ctx, &id)
                .map(Some)
        }

        // ── Group B: /library ──
        (HttpMethod::Get | HttpMethod::Head, ["library"]) => {
            library_ops::handle_list_library(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["library", "acquisition-target", _]) => {
            let id = require_uuid_param(orig[2], "id")?;
            library_ops::handle_resolve_acquisition_target(state, ledger, ctx, &id).map(Some)
        }
        (HttpMethod::Post, ["library", "acquisitions", _]) => {
            let id = require_uuid_param(orig[2], "id")?;
            library_ops::handle_acquire(state, ledger, ctx, &id).map(Some)
        }
        (HttpMethod::Post, ["library", "install-confirmations", _]) => {
            let id = require_uuid_param(orig[2], "id")?;
            library_ops::handle_confirm_studio_install(state, ledger, req, ctx, &id).map(Some)
        }
        (HttpMethod::Patch, ["library", _]) => {
            let id = require_uuid_param(orig[1], "id")?;
            library_ops::handle_set_archived(state, ledger, req, ctx, &id).map(Some)
        }

        // ── Group D: /reviews/:reviewId/curation ──
        (HttpMethod::Get | HttpMethod::Head, ["reviews", _, "curation"]) => {
            social_and_curation::handle_get_review_curation(state, ledger, ctx, orig[1]).map(Some)
        }
        (HttpMethod::Patch, ["reviews", _, "curation"]) => {
            social_and_curation::handle_set_review_curation(state, ledger, req, ctx, orig[1])
                .map(Some)
        }

        _ => Ok(None),
    }
}

pub(crate) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

fn require_active_actor(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn require_staff_actor(
    state: &CoreState,
    ctx: &RequestContext,
    forbidden_msg: &str,
) -> Result<Actor, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden(forbidden_msg));
    }
    Ok(actor)
}

pub(crate) fn parse_strict_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")),
    }
}
