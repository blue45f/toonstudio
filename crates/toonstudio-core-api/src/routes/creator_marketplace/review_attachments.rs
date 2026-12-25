#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 예약·업로드·삭제·이중 가시성 조회 핸들러.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

pub use super::photo_reviews::handle_list_photo_reviews;
use super::image_sanitizer::{parse_strict_multipart_file, validate_and_sanitize_image};
use super::resources_catalog::resolve_public_visible_resource;
use super::review_attachment_storage::{
    assert_off_wal_storage_ready, cleanup_retired_attachments, has_durable_storage,
    has_other_private_object_ref, ledger_user_draft_bytes, load_attachment_bytes,
    persist_attachment_bytes, sweep_expired_drafts_in_ledger, RetiredAttachment,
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
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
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
    Ok(private_no_store_json(201, &val))
}

fn att_not_found() -> ApiError {
    not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
}

fn check_ready_match(att: &ReviewAttachmentMetaRecord, digest: &str, byte_len: usize) -> Result<(), ApiError> {
    if att.digest.as_deref() != Some(digest) || att.byte_length != Some(byte_len) {
        return Err(ApiError::conflict(
            "review_attachment_retry_mismatch",
            "이미 업로드된 사진과 다른 파일로 덮어쓸 수 없어요.",
            None,
        ));
    }
    Ok(())
}

fn check_draft_quota(durable: bool, cur_draft: usize, byte_len: usize) -> Result<(), ApiError> {
    if durable && cur_draft.saturating_add(byte_len) > MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES {
        return Err(too_many_requests_code(
            "review_attachment_draft_quota_exceeded",
            "사용자 임시 사진 저장 한도를 초과했어요.",
        ));
    }
    Ok(())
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

fn load_uploadable_attachment(
    state: &CoreState,
    d: &CreatorMarketplaceLedger,
    resource_id: &str,
    attachment_id: &str,
    actor_id: &str,
    now_ms: u64,
) -> Result<ReviewAttachmentMetaRecord, ApiError> {
    let (res, _) = resolve_public_visible_resource(state, d, resource_id)?
        .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
    assert_review_eligible(d, res, actor_id)?;
    let tid = package_thread_id(&res.publisher_id, &res.package_id);
    let att = d
        .review_attachments
        .get(attachment_id)
        .filter(|a| a.owner_id == actor_id && a.thread_id == tid)
        .ok_or_else(att_not_found)?;
    if att.review_id.is_some() {
        return Err(ApiError::conflict(
            "attachment_already_attached",
            "이미 후기에 첨부된 사진은 변경할 수 없어요.",
            None,
        ));
    }
    if att.expires_at_ms <= now_ms {
        return Err(ApiError::conflict(
            "review_attachment_intent_expired",
            "만료된 사진 예약이에요.",
            None,
        ));
    }
    if att.state == "uploading" {
        return Err(ApiError::conflict(
            "review_attachment_upload_in_progress",
            "이미 업로드가 진행 중인 사진이에요.",
            None,
        ));
    }
    if !matches!(att.state.as_str(), "reserved" | "ready") {
        return Err(ApiError::conflict(
            "review_attachment_not_uploadable",
            "현재 업로드할 수 없는 상태예요.",
            None,
        ));
    }
    Ok(att.clone())
}

pub fn handle_upload_content(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    require_photos_enabled(runtime)?;
    assert_off_wal_storage_ready(state, runtime)?;
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);
    let durable = has_durable_storage(runtime);

    // Phase 1 (짧은 읽기 잠금): 소유권·존재·상태·만료 검증 및 스냅샷 추출
    let mut att_snapshot: Option<ReviewAttachmentMetaRecord> = None;
    let mut precheck_draft_bytes = 0usize;
    let _ = run_ledger(state, ledger, true, |d| {
        let att =
            load_uploadable_attachment(state, d, resource_id, attachment_id, &actor.id, now_ms)?;
        if durable && att.state == "reserved" {
            precheck_draft_bytes = ledger_user_draft_bytes(d, &actor.id, Some(attachment_id), now_ms);
        }
        att_snapshot = Some(att);
        Ok(Value::Null)
    })?;
    let att_snapshot = att_snapshot.ok_or_else(att_not_found)?;

    // 잠금 외부: 업로드 슬롯 확보, 멀티파트 파싱·정제, 기존 바이트 가독성 확인 및 R2/디스크 I/O
    let _slot = runtime.acquire_upload_slot()?;
    let uploaded = parse_strict_multipart_file(req)?;
    let sanitized = validate_and_sanitize_image(&uploaded)?;
    let byte_len = sanitized.bytes.len();
    let io_now_ms = unix_timestamp_ms();
    if att_snapshot.expires_at_ms <= io_now_ms {
        return Err(ApiError::conflict(
            "review_attachment_intent_expired",
            "만료된 사진 예약이에요.",
            None,
        ));
    }

    let need_persist = if att_snapshot.state == "ready" {
        check_ready_match(&att_snapshot, &sanitized.digest, byte_len)?;
        !load_attachment_bytes(
            state,
            runtime,
            attachment_id,
            att_snapshot.storage_ref.as_ref(),
            &sanitized.content_type,
            byte_len,
            &sanitized.digest,
            io_now_ms,
        )
        .is_ok_and(|bytes| bytes.len() == byte_len && sha256_hex(&bytes) == sanitized.digest)
    } else {
        check_draft_quota(durable, precheck_draft_bytes, byte_len)?;
        true
    };
    let newly_persisted = if need_persist {
        Some(persist_attachment_bytes(
            state,
            runtime,
            attachment_id,
            &actor.id,
            resource_id,
            &sanitized.content_type,
            &sanitized.bytes,
            Some(att_snapshot.expires_at_ms),
            io_now_ms,
        )?)
    } else {
        None
    };

    // 이미 커밋된 storage_ref와 동일한 경로/객체는 롤백 삭제 대상에 넣지 않는다.
    let mut persisted_for_rollback = newly_persisted
        .as_ref()
        .filter(|new_ref| !same_storage_ref(att_snapshot.storage_ref.as_ref(), new_ref))
        .map(|new_ref| RetiredAttachment {
            id: attachment_id.to_string(),
            storage_ref: Some(new_ref.clone()),
            shared_private_object: false,
        });

    // Phase 2 (짧은 쓰기 잠금): 최신 상태·쿼터 재검증, 메타데이터·storage_ref 갱신 및 WAL/PG 커밋
    let commit_now_ms = unix_timestamp_ms();
    let mut post_commit_cleanup = Vec::new();
    let result = run_ledger(state, ledger, false, |d| {
        if let Some(new_ref) = newly_persisted.as_ref() {
            let live_matches = d
                .review_attachments
                .get(attachment_id)
                .is_some_and(|live| same_storage_ref(live.storage_ref.as_ref(), new_ref));
            if live_matches {
                persisted_for_rollback = None;
            } else if let Some(rb) = persisted_for_rollback.as_mut() {
                rb.shared_private_object =
                    has_other_private_object_ref(d, attachment_id, Some(new_ref));
            }
        }

        let live_att = load_uploadable_attachment(
            state,
            d,
            resource_id,
            attachment_id,
            &actor.id,
            commit_now_ms,
        )?;
        post_commit_cleanup = sweep_expired_drafts_in_ledger(d, commit_now_ms);

        if live_att.state == "ready" {
            check_ready_match(&live_att, &sanitized.digest, byte_len)?;
            if let Some(storage_ref) = newly_persisted.clone() {
                let retire_ref = if att_snapshot.state == "ready" {
                    let prev = d.review_attachments.get_mut(attachment_id).and_then(|att| {
                        let old = att.storage_ref.replace(storage_ref.clone());
                        att.updated_at_ms = commit_now_ms;
                        old
                    });
                    prev.filter(|old| {
                        !same_storage_ref(Some(old), &storage_ref)
                            && !matches!(storage_ref, ReviewAttachmentStorageRef::InMemory)
                    })
                } else if !same_storage_ref(live_att.storage_ref.as_ref(), &storage_ref)
                    && !matches!(live_att.storage_ref, Some(ReviewAttachmentStorageRef::InMemory))
                {
                    Some(storage_ref)
                } else {
                    None
                };
                if let Some(old_ref) = retire_ref {
                    let shared = has_other_private_object_ref(d, attachment_id, Some(&old_ref));
                    post_commit_cleanup.push(RetiredAttachment {
                        id: attachment_id.to_string(),
                        storage_ref: Some(old_ref),
                        shared_private_object: shared,
                    });
                }
            }
            let att = d.review_attachments.get(attachment_id).ok_or_else(att_not_found)?;
            return Ok(public_attachment_dto(att, resource_id));
        }

        let cur_draft = ledger_user_draft_bytes(d, &actor.id, Some(attachment_id), commit_now_ms);
        check_draft_quota(durable, cur_draft, byte_len)?;
        let storage_ref = newly_persisted.clone().ok_or_else(|| {
            ApiError::conflict(
                "review_attachment_not_uploadable",
                "현재 업로드할 수 없는 상태예요.",
                None,
            )
        })?;
        let att = d.review_attachments.get_mut(attachment_id).ok_or_else(att_not_found)?;
        att.state = "ready".into();
        att.content_type = Some(sanitized.content_type.clone());
        att.width = Some(sanitized.width);
        att.height = Some(sanitized.height);
        att.byte_length = Some(byte_len);
        att.digest = Some(sanitized.digest.clone());
        att.storage_ref = Some(storage_ref);
        att.updated_at_ms = commit_now_ms;
        Ok(public_attachment_dto(att, resource_id))
    });
    let val = match result {
        Ok(v) => v,
        Err(err) => {
            if let Some(rollback) = persisted_for_rollback {
                cleanup_retired_attachments(state, runtime, &[rollback]);
            }
            return Err(err);
        }
    };
    cleanup_retired_attachments(state, runtime, &post_commit_cleanup);
    Ok(private_no_store_json(200, &val))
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
    Ok(private_no_store_json(200, &val))
}

struct ReadableAttachmentInfo {
    content_type: String,
    expected_digest: String,
    expected_len: usize,
    storage_ref: Option<ReviewAttachmentStorageRef>,
}

fn check_attachment_readable(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    resource_id: &str,
    attachment_id: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> Result<ReadableAttachmentInfo, ApiError> {
    let (res, _) = resolve_public_visible_resource(state, ledger, resource_id)?
        .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
    let tid = package_thread_id(&res.publisher_id, &res.package_id);
    let att = ledger
        .review_attachments
        .get(attachment_id)
        .filter(|a| a.thread_id == tid && a.state == "ready")
        .ok_or_else(att_not_found)?;
    let public_review = att.review_id.as_deref().is_some_and(|rid| {
        ledger
            .reviews
            .get(rid)
            .is_some_and(|rev| !rev.hidden && rev.thread_id == tid && rev.user_id == att.owner_id)
    });
    let own_draft = att.review_id.is_none()
        && att.review_key.is_none()
        && viewer_id == Some(att.owner_id.as_str())
        && att.expires_at_ms > now_ms;
    if !public_review && !own_draft {
        return Err(att_not_found());
    }
    let expected_digest = att.digest.clone().ok_or_else(att_not_found)?;
    let expected_len = att.byte_length.filter(|&n| n > 0).ok_or_else(att_not_found)?;
    Ok(ReadableAttachmentInfo {
        content_type: att
            .content_type
            .clone()
            .unwrap_or_else(|| "image/png".to_string()),
        expected_digest,
        expected_len,
        storage_ref: att.storage_ref.clone(),
    })
}

pub fn handle_get_attachment_content(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    require_photos_enabled(runtime)?;
    let viewer = state.domain_actor(ctx).ok().flatten();
    let viewer_id = viewer.as_ref().map(|a| a.id.as_str());
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);

    let mut info: Option<ReadableAttachmentInfo> = None;
    let _ = run_ledger(state, ledger, true, |d| {
        info = Some(check_attachment_readable(
            state,
            d,
            resource_id,
            attachment_id,
            viewer_id,
            now_ms,
        )?);
        Ok(Value::Null)
    })?;
    let info = info.ok_or_else(att_not_found)?;

    let bytes = load_attachment_bytes(
        state,
        runtime,
        attachment_id,
        info.storage_ref.as_ref(),
        &info.content_type,
        info.expected_len,
        &info.expected_digest,
        now_ms,
    )?;

    let actual_digest = sha256_hex(&bytes);
    if bytes.len() != info.expected_len || actual_digest != info.expected_digest {
        return Err(ApiError::new(
            500,
            json!({
                "statusCode": 500,
                "error": "Internal Server Error",
                "code": "review_attachment_integrity_failed",
                "message": "후기 사진 무결성 검증에 실패했어요.",
            }),
        ));
    }

    let mut digest_after = String::new();
    let _ = run_ledger(state, ledger, true, |d| {
        let after = check_attachment_readable(
            state,
            d,
            resource_id,
            attachment_id,
            viewer_id,
            unix_timestamp_ms(),
        )?;
        digest_after = after.expected_digest;
        Ok(Value::Null)
    })?;
    if actual_digest != digest_after {
        return Err(ApiError::new(
            500,
            json!({
                "statusCode": 500,
                "error": "Internal Server Error",
                "code": "review_attachment_integrity_failed",
                "message": "후기 사진 무결성 검증에 실패했어요.",
            }),
        ));
    }

    let filename = if info.content_type == "image/jpeg" {
        "review-image.jpg"
    } else {
        "review-image.png"
    };
    let mut res = HttpResponse::text(200, &info.content_type, bytes);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("Content-Security-Policy", "default-src 'none'; sandbox");
    res.set_header("Cross-Origin-Resource-Policy", "same-origin");
    res.set_header(
        "Content-Disposition",
        &format!("inline; filename=\"{filename}\""),
    );
    Ok(res)
}
