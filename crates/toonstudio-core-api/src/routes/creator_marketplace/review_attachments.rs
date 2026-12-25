#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 예약·바인딩·삭제 및 투영 핸들러.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

pub use super::photo_reviews::handle_list_photo_reviews;
pub use super::review_attachment_io::{handle_get_attachment_content, handle_upload_content};
use super::resources_catalog::resolve_public_visible_resource;
use super::review_attachment_storage::{
    assert_off_wal_storage_ready, cleanup_retired_attachments, finalize_deleted_attachments,
    has_durable_storage, has_other_private_object_ref, ledger_user_draft_bytes,
    sweep_expired_drafts_in_ledger, RetiredAttachment,
};
use super::social_projection::assert_review_eligible;
use super::types::{
    not_found_code, package_thread_id, service_unavailable_code, too_many_requests_code,
    ReviewAttachmentMetaRecord, ReviewAttachmentStorageRef, ATTACHMENT_DAILY_LIMIT,
    ATTACHMENT_PENDING_LIMIT, ATTACHMENT_TTL_MS, MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_active_actor,
    CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub fn require_photos_enabled(runtime: &CreatorMarketplaceAttachmentRuntime) -> Result<(), ApiError> {
    if !runtime.photos_enabled() {
        return Err(service_unavailable_code(
            "review_photos_unavailable",
            "후기 사진 기능을 현재 사용할 수 없어요.",
        ));
    }
    Ok(())
}

pub fn public_attachment_dto(att: &ReviewAttachmentMetaRecord, resource_id: &str) -> Value {
    json!({
        "id": att.id,
        "contentUrl": format!("/api/creator/marketplace/resources/{resource_id}/review-attachments/{}/content", att.id),
        "contentType": att.content_type.as_deref().unwrap_or("image/png"),
        "width": att.width.unwrap_or(1),
        "height": att.height.unwrap_or(1),
        "byteLength": att.byte_length.unwrap_or(1),
    })
}

pub fn public_attachments_for_reviews(
    ledger: &CreatorMarketplaceLedger,
    thread_id: &str,
    resource_id: &str,
    review_ids: &[&str],
) -> HashMap<String, Vec<Value>> {
    let target_reviews: HashSet<&str> = review_ids.iter().copied().collect();
    let mut grouped: HashMap<String, Vec<&ReviewAttachmentMetaRecord>> = HashMap::new();
    for att in ledger.review_attachments.values() {
        let Some(ref rid) = att.review_id else {
            continue;
        };
        if !target_reviews.contains(rid.as_str())
            || att.thread_id != thread_id
            || att.state != "ready"
        {
            continue;
        }
        let Some(rev) = ledger.reviews.get(rid) else {
            continue;
        };
        if rev.hidden || rev.thread_id != thread_id || rev.user_id != att.owner_id {
            continue;
        }
        grouped.entry(rid.clone()).or_default().push(att);
    }
    let mut out = HashMap::new();
    for (rid, mut list) in grouped {
        list.sort_by(|a, b| {
            a.position
                .unwrap_or(usize::MAX)
                .cmp(&b.position.unwrap_or(usize::MAX))
                .then_with(|| a.id.cmp(&b.id))
        });
        out.insert(
            rid,
            list.into_iter()
                .map(|a| public_attachment_dto(a, resource_id))
                .collect(),
        );
    }
    out
}

pub(super) fn att_not_found() -> ApiError {
    not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
}

pub(super) fn same_storage_ref(
    existing: Option<&ReviewAttachmentStorageRef>,
    candidate: &ReviewAttachmentStorageRef,
) -> bool {
    match (existing, candidate) {
        (
            Some(ReviewAttachmentStorageRef::LocalFile { relative_path: a }),
            ReviewAttachmentStorageRef::LocalFile { relative_path: b },
        ) => a == b,
        (
            Some(ReviewAttachmentStorageRef::PrivateObject { reference: a }),
            ReviewAttachmentStorageRef::PrivateObject { reference: b },
        ) => match (
            a.get("objectPath").and_then(Value::as_str).filter(|s| !s.is_empty()),
            b.get("objectPath").and_then(Value::as_str).filter(|s| !s.is_empty()),
        ) {
            (Some(ap), Some(bp)) => ap == bp,
            _ => a == b,
        },
        (Some(ReviewAttachmentStorageRef::InMemory), ReviewAttachmentStorageRef::InMemory) => true,
        _ => false,
    }
}

pub(super) fn bind_attachments_in_ledger(
    ledger: &mut CreatorMarketplaceLedger,
    thread_id: &str,
    user_id: &str,
    review_id: &str,
    ids: &[String],
    now_ms: u64,
) -> Result<(Vec<String>, Vec<RetiredAttachment>), ApiError> {
    for att_id in ids {
        let att = ledger
            .review_attachments
            .get(att_id)
            .filter(|a| a.owner_id == user_id && a.thread_id == thread_id)
            .ok_or_else(att_not_found)?;
        let attachable = att.state == "ready"
            && (att.review_id.is_none() || att.review_id.as_deref() == Some(review_id))
            && (att.review_key.is_none() || att.review_key.as_deref() == Some(review_id))
            && (att.review_id.is_some() || att.expires_at_ms > now_ms)
            && att.digest.is_some()
            && att.byte_length.is_some();
        if !attachable {
            return Err(ApiError::conflict(
                "review_attachment_not_attachable",
                "첨부할 수 없는 상태의 사진이에요.",
                None,
            ));
        }
    }
    let selected: HashSet<&str> = ids.iter().map(String::as_str).collect();
    let mut detached_raw = Vec::new();
    for att in ledger.review_attachments.values_mut() {
        if att.review_id.as_deref() == Some(review_id) && !selected.contains(att.id.as_str()) {
            att.review_id = None;
            att.state = "deleting".into();
            att.updated_at_ms = now_ms;
            detached_raw.push((att.id.clone(), att.storage_ref.take()));
        }
    }
    for (pos, att_id) in ids.iter().enumerate() {
        if let Some(att) = ledger.review_attachments.get_mut(att_id) {
            att.review_id = Some(review_id.to_string());
            att.review_key = Some(review_id.to_string());
            att.position = Some(pos);
            att.updated_at_ms = now_ms;
        }
    }
    let to_remove = detached_raw
        .into_iter()
        .map(|(id, storage_ref)| {
            let shared = has_other_private_object_ref(ledger, &id, storage_ref.as_ref());
            RetiredAttachment {
                id,
                storage_ref,
                shared_private_object: shared,
            }
        })
        .collect();
    Ok((ids.to_vec(), to_remove))
}

pub(super) fn retire_review_attachments(
    ledger: &mut CreatorMarketplaceLedger,
    review_id: &str,
    now_ms: u64,
) -> Vec<RetiredAttachment> {
    let mut removed_raw = Vec::new();
    for att in ledger.review_attachments.values_mut() {
        if att.review_id.as_deref() == Some(review_id) {
            att.review_id = None;
            att.state = "deleting".into();
            att.updated_at_ms = now_ms;
            removed_raw.push((att.id.clone(), att.storage_ref.take()));
        }
    }
    removed_raw
        .into_iter()
        .map(|(id, storage_ref)| {
            let shared = has_other_private_object_ref(ledger, &id, storage_ref.as_ref());
            RetiredAttachment {
                id,
                storage_ref,
                shared_private_object: shared,
            }
        })
        .collect()
}

pub fn handle_create_intent(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    require_photos_enabled(runtime)?;
    assert_off_wal_storage_ready(state, runtime)?;
    let body = parse_strict_json_object(req)?;
    if body.len() != 1 {
        return Err(ApiError::bad_request("첨부 예약 요청 형식이 올바르지 않아요."));
    }
    let operation_id = body
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?
        .to_ascii_lowercase();
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);
    let durable = has_durable_storage(runtime);
    let mut expired_to_cleanup = Vec::new();

    let val = run_ledger(state, ledger, false, |d| {
        let (res_ref, _) = resolve_public_visible_resource(state, d, resource_id)?
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        let res = res_ref.clone();
        assert_review_eligible(d, &res, &actor.id)?;
        let tid = package_thread_id(&res.publisher_id, &res.package_id);

        if let Some(existing) = d
            .review_attachments
            .values()
            .find(|a| a.owner_id == actor.id && a.operation_id == operation_id)
        {
            if existing.thread_id != tid {
                return Err(att_not_found());
            }
            if existing.expires_at_ms <= now_ms
                || matches!(existing.state.as_str(), "deleting" | "deleted")
            {
                return Err(ApiError::conflict(
                    "review_attachment_intent_expired",
                    "만료되었거나 취소된 사진 예약이에요.",
                    None,
                ));
            }
            return Ok(json!({
                "attachmentId": existing.id,
                "expiresAt": format_iso8601_utc(existing.expires_at_ms),
            }));
        }

        expired_to_cleanup = sweep_expired_drafts_in_ledger(d, now_ms);

        let day_cutoff = now_ms.saturating_sub(ATTACHMENT_TTL_MS);
        let daily_count = d
            .review_attachments
            .values()
            .filter(|a| a.owner_id == actor.id && a.created_at_ms >= day_cutoff)
            .count();
        let pending_count = d
            .review_attachments
            .values()
            .filter(|a| {
                a.owner_id == actor.id
                    && a.review_id.is_none()
                    && matches!(a.state.as_str(), "reserved" | "uploading" | "ready")
                    && a.expires_at_ms > now_ms
            })
            .count();
        if daily_count >= ATTACHMENT_DAILY_LIMIT || pending_count >= ATTACHMENT_PENDING_LIMIT {
            return Err(too_many_requests_code(
                "review_attachment_quota_exceeded",
                "사진 첨부 허용 한도를 초과했어요.",
            ));
        }
        if durable {
            if ledger_user_draft_bytes(d, &actor.id, None, now_ms)
                >= MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES
            {
                return Err(too_many_requests_code(
                    "review_attachment_draft_quota_exceeded",
                    "사용자 임시 사진 저장 한도를 초과했어요.",
                ));
            }
        } else {
            runtime.check_can_reserve(&actor.id, now_ms)?;
        }

        let att_id = random_uuid_v4();
        let expires_at_ms = now_ms.saturating_add(ATTACHMENT_TTL_MS);
        d.review_attachments.insert(
            att_id.clone(),
            ReviewAttachmentMetaRecord {
                id: att_id.clone(),
                owner_id: actor.id.clone(),
                operation_id,
                thread_id: tid,
                resource_id: resource_id.to_string(),
                review_id: None,
                review_key: None,
                position: None,
                state: "reserved".into(),
                content_type: None,
                width: None,
                height: None,
                byte_length: None,
                digest: None,
                storage_ref: None,
                expires_at_ms,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
        );
        Ok(json!({
            "attachmentId": att_id,
            "expiresAt": format_iso8601_utc(expires_at_ms),
        }))
    })?;
    cleanup_retired_attachments(state, runtime, &expired_to_cleanup);
    let cleaned_ids: Vec<String> = expired_to_cleanup.iter().map(|r| r.id.clone()).collect();
    finalize_deleted_attachments(state, ledger, &cleaned_ids);
    Ok(private_no_store_json(201, &val))
}

pub fn handle_delete_attachment(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    require_photos_enabled(runtime)?;
    let now_ms = unix_timestamp_ms();
    let mut retired = Vec::new();
    let val = run_ledger(state, ledger, false, |d| {
        let (res_ref, _) = resolve_public_visible_resource(state, d, resource_id)?
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        let res = res_ref.clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let removed_ref = {
            let att = d
                .review_attachments
                .get_mut(attachment_id)
                .filter(|a| a.owner_id == actor.id && a.thread_id == tid)
                .ok_or_else(att_not_found)?;
            if att.review_id.is_some() {
                return Err(ApiError::conflict(
                    "attachment_already_attached",
                    "이미 후기에 첨부된 사진은 삭제할 수 없어요.",
                    None,
                ));
            }
            if !matches!(att.state.as_str(), "deleting" | "deleted") {
                att.state = "deleting".into();
                att.updated_at_ms = now_ms;
            }
            att.storage_ref.take()
        };
        let shared = has_other_private_object_ref(d, attachment_id, removed_ref.as_ref());
        retired = sweep_expired_drafts_in_ledger(d, now_ms);
        retired.push(RetiredAttachment {
            id: attachment_id.to_string(),
            storage_ref: removed_ref,
            shared_private_object: shared,
        });
        Ok(json!({ "deleted": true }))
    })?;
    cleanup_retired_attachments(state, runtime, &retired);
    let cleaned_ids: Vec<String> = retired.iter().map(|r| r.id.clone()).collect();
    finalize_deleted_attachments(state, ledger, &cleaned_ids);
    Ok(private_no_store_json(200, &val))
}
