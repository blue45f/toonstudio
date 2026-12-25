#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 업로드(I/O 2단계 잠금·R2 삭제 경합 방지) 및 콘텐츠 서빙 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::image_sanitizer::{parse_strict_multipart_file, validate_and_sanitize_image};
use super::resources_catalog::resolve_public_visible_resource;
use super::review_attachment_storage::{
    assert_off_wal_storage_ready, cleanup_retired_attachments, finalize_deleted_attachments,
    has_durable_storage, has_other_private_object_ref, ledger_user_draft_bytes,
    load_attachment_bytes, persist_attachment_bytes, sweep_expired_drafts_in_ledger,
    RetiredAttachment,
};
use super::review_attachments::{
    att_not_found, public_attachment_dto, require_photos_enabled, same_storage_ref,
};
use super::social_projection::assert_review_eligible;
use super::types::{
    package_thread_id, too_many_requests_code, ReviewAttachmentMetaRecord,
    ReviewAttachmentStorageRef, MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES,
};
use super::{
    private_no_store_json, require_active_actor, CreatorMarketplaceAttachmentRuntime,
    CreatorMarketplaceLedger,
};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const REVIEW_ATTACHMENT_CSP: &str =
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox";

fn check_ready_match(
    att: &ReviewAttachmentMetaRecord,
    digest: &str,
    byte_len: usize,
) -> Result<(), ApiError> {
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

fn load_uploadable_attachment(
    state: &CoreState,
    d: &CreatorMarketplaceLedger,
    resource_id: &str,
    attachment_id: &str,
    actor_id: &str,
    now_ms: u64,
    allow_uploading: bool,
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
        if allow_uploading {
            return Ok(att.clone());
        }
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

fn revert_uploading_state(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    attachment_id: &str,
    expected_digest: &str,
) {
    let now_ms = unix_timestamp_ms();
    let _ = run_ledger(state, ledger, false, |d| {
        if let Some(att) = d.review_attachments.get_mut(attachment_id) {
            if att.state == "uploading" && att.digest.as_deref() == Some(expected_digest) {
                att.state = "reserved".into();
                att.digest = None;
                att.updated_at_ms = now_ms;
            }
        }
        Ok(Value::Null)
    });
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
    let _slot = runtime.acquire_upload_slot()?;

    // 잠금 외부: 멀티파트 파싱 · 매직 바이트 검사 · 메타데이터 제거 · SHA-256 계산
    let uploaded = parse_strict_multipart_file(req)?;
    let sanitized = validate_and_sanitize_image(&uploaded)?;
    let byte_len = sanitized.bytes.len();
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);
    let durable = has_durable_storage(runtime);

    // Phase 1 (짧은 쓰기 잠금): 소유권·상태 검증 후 `reserved` -> `uploading` + `digest` 사전 기록
    // 동시 삭제가 공유 R2 오브젝트를 업로드 도중 지우지 못하도록 해시를 먼저 등록한다.
    let mut att_snapshot: Option<ReviewAttachmentMetaRecord> = None;
    let mut transitioned_to_uploading = false;
    let _ = run_ledger(state, ledger, false, |d| {
        let att = load_uploadable_attachment(state, d, resource_id, attachment_id, &actor.id, now_ms, false)?;
        if att.state == "ready" {
            check_ready_match(&att, &sanitized.digest, byte_len)?;
            att_snapshot = Some(att);
        } else {
            let cur_draft = ledger_user_draft_bytes(d, &actor.id, Some(attachment_id), now_ms);
            check_draft_quota(durable, cur_draft, byte_len)?;
            let live = d.review_attachments.get_mut(attachment_id).ok_or_else(att_not_found)?;
            live.state = "uploading".into();
            live.digest = Some(sanitized.digest.clone());
            live.updated_at_ms = now_ms;
            transitioned_to_uploading = true;
            att_snapshot = Some(live.clone());
        }
        Ok(Value::Null)
    })?;
    let att_snapshot = att_snapshot.ok_or_else(att_not_found)?;

    // 잠금 외부: 기존 바이트 가독성 확인 및 R2/디스크 I/O
    let io_now_ms = unix_timestamp_ms();
    if att_snapshot.expires_at_ms <= io_now_ms {
        if transitioned_to_uploading {
            revert_uploading_state(state, ledger, attachment_id, &sanitized.digest);
        }
        return Err(ApiError::conflict("review_attachment_intent_expired", "만료된 사진 예약이에요.", None));
    }

    let need_persist = if att_snapshot.state == "ready" {
        !load_attachment_bytes(
            state, runtime, attachment_id, att_snapshot.storage_ref.as_ref(),
            &sanitized.content_type, byte_len, &sanitized.digest, io_now_ms,
        )
        .is_ok_and(|bytes| bytes.len() == byte_len && sha256_hex(&bytes) == sanitized.digest)
    } else {
        true
    };
    let newly_persisted = if need_persist {
        match persist_attachment_bytes(
            state, runtime, attachment_id, &actor.id, resource_id,
            &sanitized.content_type, &sanitized.bytes, Some(att_snapshot.expires_at_ms), io_now_ms,
        ) {
            Ok(storage_ref) => Some(storage_ref),
            Err(err) => {
                if transitioned_to_uploading {
                    revert_uploading_state(state, ledger, attachment_id, &sanitized.digest);
                }
                return Err(err);
            }
        }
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
            transitioned_to_uploading,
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

        if live_att.digest.as_deref() != Some(sanitized.digest.as_str()) {
            return Err(ApiError::conflict(
                "review_attachment_upload_in_progress",
                "이미 업로드가 진행 중인 사진이에요.",
                None,
            ));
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
            if transitioned_to_uploading {
                revert_uploading_state(state, ledger, attachment_id, &sanitized.digest);
            }
            if let Some(rollback) = persisted_for_rollback {
                cleanup_retired_attachments(state, runtime, &[rollback]);
            }
            return Err(err);
        }
    };
    cleanup_retired_attachments(state, runtime, &post_commit_cleanup);
    let cleaned_ids: Vec<String> = post_commit_cleanup.iter().map(|r| r.id.clone()).collect();
    finalize_deleted_attachments(state, ledger, &cleaned_ids);
    Ok(private_no_store_json(200, &val))
}

struct ReadableAttachmentInfo {
    content_type: String,
    expected_digest: String,
    expected_len: usize,
    storage_ref: Option<ReviewAttachmentStorageRef>,
    is_public_review: bool,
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
        is_public_review: public_review,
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
    res.set_header("Content-Security-Policy", REVIEW_ATTACHMENT_CSP);
    res.set_header(
        "Cross-Origin-Resource-Policy",
        if info.is_public_review {
            "cross-origin"
        } else {
            "same-origin"
        },
    );
    res.set_header(
        "Content-Disposition",
        &format!("inline; filename=\"{filename}\""),
    );
    Ok(res)
}
