#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 예약·업로드·삭제·이중 가시성 조회 핸들러.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

pub use super::photo_reviews::handle_list_photo_reviews;
use super::image_sanitizer::{parse_strict_multipart_file, validate_and_sanitize_image};
use super::resources_catalog::find_public_visible_resource;
use super::social_projection::assert_review_eligible;
use super::types::{
    not_found_code, package_thread_id, service_unavailable_code, too_many_requests_code,
    ReviewAttachmentMetaRecord, ATTACHMENT_DAILY_LIMIT, ATTACHMENT_PENDING_LIMIT,
    ATTACHMENT_TTL_MS,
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

pub fn bind_attachments_in_ledger(
    ledger: &mut CreatorMarketplaceLedger,
    thread_id: &str,
    user_id: &str,
    review_id: &str,
    ids: &[String],
    now_ms: u64,
) -> Result<(Vec<String>, Vec<String>), ApiError> {
    for att_id in ids {
        let att = ledger
            .review_attachments
            .get(att_id)
            .filter(|a| a.owner_id == user_id && a.thread_id == thread_id)
            .ok_or_else(|| {
                not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
            })?;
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
    let mut to_remove_bytes = Vec::new();
    for att in ledger.review_attachments.values_mut() {
        if att.review_id.as_deref() == Some(review_id) && !selected.contains(att.id.as_str()) {
            att.review_id = None;
            att.state = "deleting".into();
            att.updated_at_ms = now_ms;
            to_remove_bytes.push(att.id.clone());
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
    Ok((ids.to_vec(), to_remove_bytes))
}

pub fn retire_review_attachments(
    ledger: &mut CreatorMarketplaceLedger,
    review_id: &str,
    now_ms: u64,
) -> Vec<String> {
    let mut removed = Vec::new();
    for att in ledger.review_attachments.values_mut() {
        if att.review_id.as_deref() == Some(review_id) {
            att.review_id = None;
            att.state = "deleting".into();
            att.updated_at_ms = now_ms;
            removed.push(att.id.clone());
        }
    }
    removed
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

    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        assert_review_eligible(d, &res, &actor.id)?;
        let tid = package_thread_id(&res.publisher_id, &res.package_id);

        if let Some(existing) = d
            .review_attachments
            .values()
            .find(|a| a.owner_id == actor.id && a.operation_id == operation_id)
        {
            if existing.thread_id != tid {
                return Err(not_found_code(
                    "review_attachment_not_found",
                    "후기 사진을 찾을 수 없어요.",
                ));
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
        runtime.check_can_reserve(&actor.id, now_ms)?;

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
    Ok(private_no_store_json(201, &val))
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
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);

    let _precheck = run_ledger(state, ledger, true, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        assert_review_eligible(d, res, &actor.id)?;
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let att = d
            .review_attachments
            .get(attachment_id)
            .filter(|a| a.owner_id == actor.id && a.thread_id == tid)
            .ok_or_else(|| {
                not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
            })?;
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
        if !matches!(att.state.as_str(), "reserved" | "ready") {
            return Err(ApiError::conflict(
                "review_attachment_not_uploadable",
                "현재 업로드할 수 없는 상태예요.",
                None,
            ));
        }
        Ok(Value::Null)
    })?;

    let _slot = runtime.acquire_upload_slot()?;
    let uploaded = parse_strict_multipart_file(req)?;
    let sanitized = validate_and_sanitize_image(&uploaded)?;
    let byte_len = sanitized.bytes.len();
    let commit_now_ms = unix_timestamp_ms();

    let mut inserted_new_bytes = false;
    let result = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        assert_review_eligible(d, &res, &actor.id)?;
        let tid = package_thread_id(&res.publisher_id, &res.package_id);

        let att = d
            .review_attachments
            .get_mut(attachment_id)
            .filter(|a| a.owner_id == actor.id && a.thread_id == tid)
            .ok_or_else(|| {
                not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
            })?;
        if att.review_id.is_some() {
            return Err(ApiError::conflict(
                "attachment_already_attached",
                "이미 후기에 첨부된 사진은 변경할 수 없어요.",
                None,
            ));
        }
        if att.expires_at_ms <= commit_now_ms {
            return Err(ApiError::conflict(
                "review_attachment_intent_expired",
                "만료된 사진 예약이에요.",
                None,
            ));
        }
        if att.state == "ready" {
            if att.digest.as_deref() != Some(sanitized.digest.as_str())
                || att.byte_length != Some(byte_len)
            {
                return Err(ApiError::conflict(
                    "review_attachment_retry_mismatch",
                    "이미 업로드된 사진과 다른 파일로 덮어쓸 수 없어요.",
                    None,
                ));
            }
            return Ok(public_attachment_dto(att, resource_id));
        }
        if att.state != "reserved" {
            return Err(ApiError::conflict(
                "review_attachment_upload_in_progress",
                "이미 업로드가 진행 중인 사진이에요.",
                None,
            ));
        }
        runtime.put_bytes(
            attachment_id,
            sanitized.bytes.clone(),
            Some(att.expires_at_ms),
            &actor.id,
            commit_now_ms,
        )?;
        inserted_new_bytes = true;
        att.state = "ready".into();
        att.content_type = Some(sanitized.content_type.clone());
        att.width = Some(sanitized.width);
        att.height = Some(sanitized.height);
        att.byte_length = Some(byte_len);
        att.digest = Some(sanitized.digest.clone());
        att.updated_at_ms = commit_now_ms;
        Ok(public_attachment_dto(att, resource_id))
    });
    let val = match result {
        Ok(v) => v,
        Err(err) => {
            if inserted_new_bytes {
                runtime.remove_bytes(attachment_id);
            }
            return Err(err);
        }
    };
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
    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let att = d
            .review_attachments
            .get_mut(attachment_id)
            .filter(|a| a.owner_id == actor.id && a.thread_id == tid)
            .ok_or_else(|| {
                not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
            })?;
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
        Ok(json!({ "deleted": true }))
    })?;
    runtime.remove_bytes(attachment_id);
    Ok(private_no_store_json(200, &val))
}

fn check_attachment_readable(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    resource_id: &str,
    attachment_id: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> Result<(String, String), ApiError> {
    let pub_ids: Vec<&str> = ledger
        .resources
        .get(resource_id)
        .map(|r| vec![r.publisher_id.as_str()])
        .unwrap_or_default();
    let profiles = state.domain_profiles(pub_ids, false)?;
    let res = find_public_visible_resource(ledger, &profiles, resource_id)
        .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
    let tid = package_thread_id(&res.publisher_id, &res.package_id);
    let att = ledger
        .review_attachments
        .get(attachment_id)
        .filter(|a| a.thread_id == tid && a.state == "ready")
        .ok_or_else(|| {
            not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
        })?;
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
        return Err(not_found_code(
            "review_attachment_not_found",
            "후기 사진을 찾을 수 없어요.",
        ));
    }
    let expected_digest = att.digest.clone().ok_or_else(|| {
        not_found_code("review_attachment_not_found", "후기 사진을 찾을 수 없어요.")
    })?;
    Ok((
        att.content_type
            .clone()
            .unwrap_or_else(|| "image/png".to_string()),
        expected_digest,
    ))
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

    let mut content_type = String::new();
    let mut expected_digest = String::new();
    let _ = run_ledger(state, ledger, true, |d| {
        let (ct, digest) =
            check_attachment_readable(state, d, resource_id, attachment_id, viewer_id, now_ms)?;
        content_type = ct;
        expected_digest = digest;
        Ok(Value::Null)
    })?;

    let bytes = runtime.get_bytes(attachment_id, now_ms).ok_or_else(|| {
        service_unavailable_code(
            "review_attachment_content_unavailable",
            "후기 사진 콘텐츠를 불러올 수 없어요.",
        )
    })?;

    let actual_digest = sha256_hex(&bytes);
    if actual_digest != expected_digest {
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
        let (_, d2) = check_attachment_readable(
            state,
            d,
            resource_id,
            attachment_id,
            viewer_id,
            unix_timestamp_ms(),
        )?;
        digest_after = d2;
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

    let filename = if content_type == "image/jpeg" {
        "review-image.jpg"
    } else {
        "review-image.png"
    };
    let mut res = HttpResponse::text(200, &content_type, bytes);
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
