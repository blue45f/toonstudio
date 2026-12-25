#![forbid(unsafe_code)]
//! 그룹 보드 첨부파일 5개 라우트 핸들러(정책·인텐트·업로드·취소·안전 다운로드).

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::attachment_policy::{
    assert_temporary_attachment, coded_err, has_valid_stored_object, parse_intent_body,
    require_owned_attachment, uploaded_attachment_json, validate_slug_param, validate_uuid_param,
};
use super::attachment_validators::{parse_strict_single_file_multipart, validate_attachment_bytes};
use super::cafe_access::{
    assert_cafe_content_access, assert_cafe_post_access, assert_cafe_posting_access,
    find_visible_cafe_by_slug,
};
use super::types::{
    CommunityAttachmentRecord, CommunityAttachmentRuntime, CommunityLedger, ATTACHMENT_DAILY_LIMIT,
    ATTACHMENT_LEASE_MS, ATTACHMENT_PENDING_LIMIT, ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES,
    ATTACHMENT_TTL_MS,
};
use super::{
    private_no_store_json, require_attachment_user_403, snapshot_blocked_users, viewer_id_from_ctx,
    PRIVATE_NO_STORE_CACHE_CONTROL,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle_attachment_policy(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_attachment_user_403(ctx)?;
    validate_slug_param(slug)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        assert_cafe_posting_access(data, slug, &user_id, now_ms)?;
        Ok(json!({ "available": true }))
    })?;
    Ok(private_no_store_json(200, &out))
}

pub(super) fn handle_create_attachment_intent(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_attachment_user_403(ctx)?;
    validate_slug_param(slug)?;
    let input = parse_intent_body(req)?;
    let profiles = state.domain_profiles([user_id.as_str()], false)?;
    if let Some(prof) = profiles.get(&user_id) {
        if !prof.active {
            return Err(coded_err(403, "community_attachment_account_unavailable"));
        }
    }
    let now_ms = unix_timestamp_ms();
    runtime.sweep_expired(now_ms);
    let runtime_pending_bytes = runtime.user_pending_bytes(&user_id);

    let out = run_ledger(state, ledger, false, |data| {
        let scope = assert_cafe_posting_access(data, slug, &user_id, now_ms)?;
        if let Some(existing) = data
            .attachments
            .iter()
            .find(|a| a.owner_id == user_id && a.operation_id == input.operation_id)
        {
            require_owned_attachment(Some(existing), &scope, &user_id)?;
            assert_temporary_attachment(existing)?;
            if existing.file_name != input.file_name
                || existing.content_type != input.content_type
                || existing.byte_length != input.byte_length
            {
                return Err(coded_err(409, "community_attachment_retry_mismatch"));
            }
            if existing.expires_at_ms <= now_ms
                || matches!(existing.state.as_str(), "deleting" | "deleted")
            {
                return Err(coded_err(409, "community_attachment_intent_expired"));
            }
            return Ok(json!({
                "attachmentId": existing.id,
                "expiresAt": format_iso8601_utc(existing.expires_at_ms),
            }));
        }

        let window_start = now_ms.saturating_sub(ATTACHMENT_TTL_MS);
        let daily_count = data
            .attachments
            .iter()
            .filter(|a| a.owner_id == user_id && a.created_at_ms >= window_start)
            .count();
        let mut pending_count = 0_usize;
        let mut pending_bytes = 0_usize;
        for a in data.attachments.iter().filter(|a| {
            a.owner_id == user_id
                && a.post_key.is_none()
                && matches!(a.state.as_str(), "reserved" | "uploading" | "ready")
                && a.expires_at_ms > now_ms
        }) {
            pending_count += 1;
            pending_bytes = pending_bytes.saturating_add(a.byte_length);
        }
        if daily_count >= ATTACHMENT_DAILY_LIMIT
            || pending_count >= ATTACHMENT_PENDING_LIMIT
            || pending_bytes.saturating_add(input.byte_length)
                > ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES
            || runtime_pending_bytes.saturating_add(input.byte_length)
                > ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES
        {
            return Err(coded_err(429, "community_attachment_quota_exceeded"));
        }

        let id = random_uuid_v4();
        let expires_at_ms = now_ms.saturating_add(ATTACHMENT_TTL_MS);
        data.attachments.push(CommunityAttachmentRecord {
            id: id.clone(),
            owner_id: user_id.clone(),
            operation_id: input.operation_id,
            cafe_id: Some(scope.cafe_id.clone()),
            cafe_key: scope.cafe_id,
            target_slug: scope.target_slug,
            post_id: None,
            post_key: None,
            position: None,
            file_name: input.file_name,
            content_type: input.content_type,
            byte_length: input.byte_length,
            state: "reserved".to_string(),
            provider_id: None,
            bucket: None,
            object_path: None,
            digest: None,
            lease_token: None,
            lease_expires_at_ms: None,
            expires_at_ms,
            cleanup_at_ms: expires_at_ms,
            deleted_at_ms: None,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        });
        Ok(json!({
            "attachmentId": id,
            "expiresAt": format_iso8601_utc(expires_at_ms),
        }))
    })?;
    Ok(private_no_store_json(201, &out))
}

fn mark_upload_failed(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    attachment_id: &str,
    lease_token: &str,
    now_ms: u64,
) {
    let _ = run_ledger(state, ledger, false, |data| {
        if let Some(att) = data.attachments.iter_mut().find(|a| {
            a.id == attachment_id
                && a.state == "uploading"
                && a.lease_token.as_deref() == Some(lease_token)
                && a.post_key.is_none()
        }) {
            att.state = "deleting".to_string();
            att.lease_token = None;
            att.updated_at_ms = now_ms;
        }
        Ok(Value::Null)
    });
}

pub(super) fn handle_upload_attachment_content(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    // 1. multipart 파싱 전에 인증·파라미터·소유권·결합 상태를 먼저 검사한다.
    let user_id = require_attachment_user_403(ctx)?;
    validate_slug_param(slug)?;
    validate_uuid_param(attachment_id)?;
    let now_ms = unix_timestamp_ms();

    let _ = run_ledger(state, ledger, true, |data| {
        let scope = assert_cafe_posting_access(data, slug, &user_id, now_ms)?;
        let att = require_owned_attachment(
            data.attachments.iter().find(|a| a.id == attachment_id),
            &scope,
            &user_id,
        )?;
        assert_temporary_attachment(att)?;
        if att.expires_at_ms <= now_ms || !matches!(att.state.as_str(), "reserved" | "ready") {
            return Err(coded_err(409, "community_attachment_not_uploadable"));
        }
        Ok(Value::Null)
    })?;

    // 2. 메모리 파싱 전에 동시 업로드 수(최대 2건)를 제한한다.
    let _slot_guard = runtime
        .try_acquire_upload_slot()
        .ok_or_else(|| coded_err(429, "community_attachment_upload_busy"))?;

    // 3. 엄격한 단일 파일 multipart/form-data 파싱.
    let parsed_file =
        parse_strict_single_file_multipart(req.single_header("content-type"), &req.body)?;

    // 4. 업로드 리스 획득(이미 ready면 멱등 검증용으로 반환).
    let claimed_val = run_ledger(state, ledger, false, |data| {
        let scope = assert_cafe_posting_access(data, slug, &user_id, now_ms)?;
        let idx = data.attachments.iter().position(|a| a.id == attachment_id);
        let att = require_owned_attachment(idx.map(|i| &data.attachments[i]), &scope, &user_id)?;
        assert_temporary_attachment(att)?;
        if att.expires_at_ms <= now_ms {
            return Err(coded_err(409, "community_attachment_intent_expired"));
        }
        let idx = idx.unwrap_or(0);
        if data.attachments[idx].state == "ready" {
            return Ok(serde_json::to_value(&data.attachments[idx]).unwrap_or(Value::Null));
        }
        if data.attachments[idx].state != "reserved" {
            return Err(coded_err(409, "community_attachment_upload_in_progress"));
        }
        let lease_token = random_uuid_v4();
        let lease_exp = now_ms.saturating_add(ATTACHMENT_LEASE_MS);
        let row = &mut data.attachments[idx];
        row.state = "uploading".to_string();
        row.lease_token = Some(lease_token);
        row.lease_expires_at_ms = Some(lease_exp);
        row.cleanup_at_ms = lease_exp.max(now_ms).saturating_add(60_000);
        row.updated_at_ms = now_ms;
        Ok(serde_json::to_value(row).unwrap_or(Value::Null))
    })?;
    let claimed: CommunityAttachmentRecord = serde_json::from_value(claimed_val)
        .map_err(|_| coded_err(503, "community_attachment_upload_unavailable"))?;

    let lease_token = claimed.lease_token.clone();
    let validate_result = (|| -> Result<String, ApiError> {
        if parsed_file.bytes.len() != claimed.byte_length
            || parsed_file.content_type != claimed.content_type
        {
            return Err(coded_err(400, "community_attachment_file_mismatch"));
        }
        validate_attachment_bytes(&claimed.content_type, &parsed_file.bytes)?;
        Ok(sha256_hex(&parsed_file.bytes))
    })();

    let digest = match validate_result {
        Ok(d) => d,
        Err(err) => {
            if let Some(ref tok) = lease_token {
                mark_upload_failed(state, ledger, attachment_id, tok, unix_timestamp_ms());
            }
            return Err(err);
        }
    };

    if claimed.state == "ready" {
        if claimed.digest.as_deref() != Some(digest.as_str()) {
            return Err(coded_err(409, "community_attachment_retry_mismatch"));
        }
        return Ok(private_no_store_json(200, &uploaded_attachment_json(&claimed)));
    }

    let Some(token) = lease_token else {
        return Err(coded_err(409, "community_attachment_upload_expired"));
    };

    if let Err(err) = runtime.store_payload(
        attachment_id,
        &user_id,
        Some(claimed.expires_at_ms),
        parsed_file.bytes,
        unix_timestamp_ms(),
    ) {
        mark_upload_failed(state, ledger, attachment_id, &token, unix_timestamp_ms());
        return Err(err);
    }

    let finish_now = unix_timestamp_ms();
    let finish_res = run_ledger(state, ledger, false, |data| {
        let current_scope = assert_cafe_posting_access(data, slug, &user_id, finish_now)?;
        if Some(current_scope.cafe_id.as_str()) != claimed.cafe_id.as_deref() {
            return Err(coded_err(409, "community_attachment_scope_changed"));
        }
        let att = data
            .attachments
            .iter_mut()
            .find(|a| {
                a.id == attachment_id
                    && a.state == "uploading"
                    && a.lease_token.as_deref() == Some(token.as_str())
                    && a.lease_expires_at_ms.is_some_and(|exp| exp > finish_now)
                    && a.post_key.is_none()
            })
            .ok_or_else(|| coded_err(409, "community_attachment_upload_expired"))?;
        att.provider_id = Some("rust-memory".to_string());
        att.bucket = Some("community-attachments".to_string());
        att.object_path = Some(format!("community-attachments/{attachment_id}/{digest}"));
        att.digest = Some(digest.clone());
        att.state = "ready".to_string();
        att.lease_token = None;
        att.lease_expires_at_ms = None;
        att.cleanup_at_ms = att.expires_at_ms;
        att.updated_at_ms = finish_now;
        Ok(uploaded_attachment_json(att))
    });

    match finish_res {
        Ok(out) => Ok(private_no_store_json(200, &out)),
        Err(err) => {
            runtime.remove_payload(attachment_id);
            mark_upload_failed(state, ledger, attachment_id, &token, unix_timestamp_ms());
            Err(err)
        }
    }
}

pub(super) fn handle_cancel_attachment(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    ctx: &RequestContext,
    slug: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_attachment_user_403(ctx)?;
    validate_slug_param(slug)?;
    validate_uuid_param(attachment_id)?;
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let att = data
            .attachments
            .iter_mut()
            .find(|a| a.id == attachment_id && a.owner_id == user_id && a.target_slug == slug)
            .ok_or_else(|| coded_err(404, "community_attachment_not_found"))?;
        assert_temporary_attachment(att)?;
        if !matches!(att.state.as_str(), "deleting" | "deleted") {
            let retire_base = att.lease_expires_at_ms.unwrap_or(0).max(now_ms);
            att.state = "deleting".to_string();
            att.lease_token = None;
            att.cleanup_at_ms = retire_base.saturating_add(60_000);
            att.updated_at_ms = now_ms;
        }
        Ok(json!({ "deleted": true }))
    })?;
    runtime.remove_payload(attachment_id);
    Ok(private_no_store_json(200, &out))
}

fn check_bound_readable_attachment(
    data: &CommunityLedger,
    post_id: &str,
    attachment_id: &str,
    viewer_id: Option<&str>,
    blocked: &HashSet<String>,
    now_ms: u64,
) -> Result<(String, String, String), ApiError> {
    let not_found = || coded_err(404, "community_attachment_not_found");
    let att = data
        .attachments
        .iter()
        .find(|a| {
            a.id == attachment_id
                && a.post_id.as_deref() == Some(post_id)
                && a.post_key.as_deref() == Some(post_id)
                && a.state == "ready"
        })
        .ok_or_else(not_found)?;
    let post = data
        .posts
        .iter()
        .find(|p| {
            p.id == post_id
                && !p.hidden
                && p.scope == "cafe"
                && p.user_id == att.owner_id
                && p.target_id == att.target_slug
                && !blocked.contains(&p.user_id)
        })
        .ok_or_else(not_found)?;
    assert_cafe_post_access(data, &post.id, viewer_id, now_ms)?;
    let cafe = find_visible_cafe_by_slug(data, &att.target_slug).ok_or_else(not_found)?;
    assert_cafe_content_access(data, &cafe.slug, viewer_id, now_ms)?;
    if att.cafe_id.as_deref() != Some(cafe.id.as_str()) || att.cafe_key != cafe.id {
        return Err(not_found());
    }
    if !has_valid_stored_object(att) {
        return Err(coded_err(409, "community_attachment_not_ready"));
    }
    let digest = att.digest.clone().ok_or_else(not_found)?;
    Ok((digest, att.content_type.clone(), att.file_name.clone()))
}

pub(super) fn handle_get_attachment_content(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    ctx: &RequestContext,
    post_id: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    validate_uuid_param(post_id)?;
    validate_uuid_param(attachment_id)?;
    let viewer_id = viewer_id_from_ctx(ctx);
    let now_ms = unix_timestamp_ms();
    let blocked_first = snapshot_blocked_users(state, viewer_id)?;

    // 1차 권한·결합 검사(읽기 전).
    let first_meta = run_ledger(state, ledger, true, |data| {
        let (digest, ct, name) = check_bound_readable_attachment(
            data,
            post_id,
            attachment_id,
            viewer_id,
            &blocked_first,
            now_ms,
        )?;
        Ok(json!({ "digest": digest, "contentType": ct, "fileName": name }))
    })?;
    let first_digest = first_meta["digest"].as_str().unwrap_or("").to_string();

    let bytes = runtime
        .read_payload(attachment_id)
        .ok_or_else(|| coded_err(503, "community_attachment_content_unavailable"))?;

    // 2차 권한·무결성 재검증(읽기 후 — 대기 중 삭제·차단·비공개 전환·내용 변경 차단).
    let check_now = unix_timestamp_ms();
    let blocked_second = snapshot_blocked_users(state, viewer_id)?;
    let second_meta = run_ledger(state, ledger, true, |data| {
        let (digest, ct, name) = check_bound_readable_attachment(
            data,
            post_id,
            attachment_id,
            viewer_id,
            &blocked_second,
            check_now,
        )?;
        Ok(json!({ "digest": digest, "contentType": ct, "fileName": name }))
    })?;
    let current_digest = second_meta["digest"].as_str().unwrap_or("");
    if current_digest != first_digest || sha256_hex(&bytes) != first_digest {
        return Err(coded_err(409, "community_attachment_changed"));
    }

    let content_type = second_meta["contentType"]
        .as_str()
        .unwrap_or("application/octet-stream");
    let file_name = second_meta["fileName"].as_str().unwrap_or("attachment");
    let encoded_name = percent_encode_component(file_name);

    let mut res = HttpResponse::text(200, content_type, bytes);
    res.set_header(
        "Content-Disposition",
        &format!("attachment; filename=\"attachment\"; filename*=UTF-8''{encoded_name}"),
    );
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    res.set_header("Cross-Origin-Resource-Policy", "same-origin");
    res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    res.set_header("Vary", "Origin, Cookie, X-User-Id");
    Ok(res)
}
