#![forbid(unsafe_code)]
//! 그룹 보드 첨부파일 정책 검증·소유권·결합·공개 DTO 투영 헬퍼(내부 locator/digest 비노출).

use serde_json::{json, Map, Value};

use super::attachment_validators::{
    attachment_byte_limit, attachment_type_for_name, is_valid_attachment_filename,
    is_valid_cafe_slug_param,
};
use super::cafe_access::CafeAccessScope;
use super::types::{
    CommunityAttachmentRecord, CommunityAttachmentRuntime, CommunityLedger, CommunityPostRecord,
    ATTACHMENT_CONTENT_TYPES,
};
use crate::crypto::format_iso8601_utc;
use crate::http_types::HttpRequest;
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

pub(super) struct AttachmentIntentInput {
    pub file_name: String,
    pub content_type: String,
    pub byte_length: usize,
    pub operation_id: String,
}

pub(super) fn coded_err(status: u16, code: &str) -> ApiError {
    ApiError::new(
        status,
        json!({
            "statusCode": status,
            "error": crate::http_types::reason_phrase(status),
            "code": code,
        }),
    )
}

pub(super) fn validate_slug_param(slug: &str) -> Result<(), ApiError> {
    if !is_valid_cafe_slug_param(slug) {
        return Err(coded_err(400, "community_attachment_params_invalid"));
    }
    Ok(())
}

pub(super) fn validate_uuid_param(id: &str) -> Result<(), ApiError> {
    if !is_valid_uuid(id) {
        return Err(coded_err(400, "community_attachment_params_invalid"));
    }
    Ok(())
}

pub(super) fn parse_intent_body(req: &HttpRequest) -> Result<AttachmentIntentInput, ApiError> {
    let bad = |msg: &str| ApiError::bad_request(msg);
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| bad("첨부 요청 본문 형식을 확인해 주세요."))?;
    let obj = val
        .as_object()
        .ok_or_else(|| bad("첨부 요청 본문 형식을 확인해 주세요."))?;
    if obj.len() != 4
        || obj.keys().any(|k| {
            !matches!(
                k.as_str(),
                "fileName" | "contentType" | "byteLength" | "operationId"
            )
        })
    {
        return Err(bad("허용되지 않은 필드가 포함되어 있어요."));
    }
    let file_name = obj
        .get("fileName")
        .and_then(Value::as_str)
        .filter(|s| is_valid_attachment_filename(s))
        .ok_or_else(|| bad("경로나 제어 문자가 없는 파일 이름을 사용해 주세요."))?;
    let content_type = obj
        .get("contentType")
        .and_then(Value::as_str)
        .filter(|ct| ATTACHMENT_CONTENT_TYPES.contains(ct))
        .ok_or_else(|| bad("지원하지 않는 첨부 형식이에요."))?;
    let byte_length_u64 = obj
        .get("byteLength")
        .and_then(Value::as_u64)
        .ok_or_else(|| bad("첨부 파일 크기를 확인해 주세요."))?;
    let byte_length = usize::try_from(byte_length_u64)
        .map_err(|_| bad("첨부 가능한 파일 크기를 초과했어요."))?;
    let max_bytes = attachment_byte_limit(content_type)
        .ok_or_else(|| bad("지원하지 않는 첨부 형식이에요."))?;
    if byte_length == 0 || byte_length > max_bytes {
        return Err(bad("첨부 가능한 파일 크기를 초과했어요."));
    }
    if attachment_type_for_name(file_name) != Some(content_type) {
        return Err(bad("파일 확장자와 형식을 확인해 주세요."));
    }
    let operation_id = obj
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|id| is_valid_uuid(id))
        .ok_or_else(|| bad("작업 식별자 형식을 확인해 주세요."))?;
    Ok(AttachmentIntentInput {
        file_name: file_name.to_string(),
        content_type: content_type.to_string(),
        byte_length,
        operation_id: operation_id.to_string(),
    })
}

pub(super) fn require_owned_attachment<'a>(
    row: Option<&'a CommunityAttachmentRecord>,
    scope: &CafeAccessScope,
    user_id: &str,
) -> Result<&'a CommunityAttachmentRecord, ApiError> {
    let Some(att) = row else {
        return Err(coded_err(404, "community_attachment_not_found"));
    };
    if att.owner_id != user_id
        || att.cafe_key != scope.cafe_id
        || att.target_slug != scope.target_slug
        || att.cafe_id.as_deref() != Some(scope.cafe_id.as_str())
    {
        return Err(coded_err(404, "community_attachment_not_found"));
    }
    Ok(att)
}

pub(super) fn assert_temporary_attachment(att: &CommunityAttachmentRecord) -> Result<(), ApiError> {
    if att.post_id.is_some() || att.post_key.is_some() {
        return Err(coded_err(409, "community_attachment_already_attached"));
    }
    Ok(())
}

pub(super) fn has_valid_stored_object(att: &CommunityAttachmentRecord) -> bool {
    let Some(ref dig) = att.digest else {
        return false;
    };
    let expected_path = format!("community-attachments/{}/{dig}", att.id);
    att.provider_id.as_deref().is_some_and(|p| !p.is_empty())
        && att.bucket.as_deref().is_some_and(|b| !b.is_empty())
        && att.object_path.as_deref() == Some(expected_path.as_str())
        && dig.len() == 64
        && dig
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub(super) fn uploaded_attachment_json(att: &CommunityAttachmentRecord) -> Value {
    json!({
        "id": att.id,
        "fileName": att.file_name,
        "contentType": att.content_type,
        "byteLength": att.byte_length,
        "expiresAt": format_iso8601_utc(att.expires_at_ms),
    })
}

fn public_attachment_json(att: &CommunityAttachmentRecord) -> Option<Value> {
    let post_id = att.post_id.as_deref()?;
    let mut obj = Map::new();
    obj.insert("id".into(), json!(att.id));
    obj.insert("fileName".into(), json!(att.file_name));
    obj.insert("contentType".into(), json!(att.content_type));
    obj.insert("byteLength".into(), json!(att.byte_length));
    obj.insert(
        "contentUrl".into(),
        json!(format!(
            "/api/community/posts/{post_id}/attachments/{}/content",
            att.id
        )),
    );
    Some(Value::Object(obj))
}

pub(super) fn project_post_attachments(
    ledger: &CommunityLedger,
    post: &CommunityPostRecord,
) -> Vec<Value> {
    if post.hidden || post.scope != "cafe" {
        return Vec::new();
    }
    let mut rows: Vec<&CommunityAttachmentRecord> = ledger
        .attachments
        .iter()
        .filter(|a| {
            a.post_id.as_deref() == Some(post.id.as_str())
                && a.target_slug == post.target_id
                && a.owner_id == post.user_id
                && a.state == "ready"
        })
        .collect();
    rows.sort_by(|a, b| {
        a.position
            .unwrap_or(usize::MAX)
            .cmp(&b.position.unwrap_or(usize::MAX))
            .then_with(|| a.id.cmp(&b.id))
    });
    rows.into_iter().filter_map(public_attachment_json).collect()
}

/// 글 생성 트랜잭션과 원자적으로 첨부파일을 검증·결합한다. 실패 시 게시글을 생성하지 않는다.
pub(super) fn validate_and_bind_attachments_in_ledger(
    ledger: &mut CommunityLedger,
    scope: &CafeAccessScope,
    user_id: &str,
    post_id: &str,
    attachment_ids: &[String],
    now_ms: u64,
) -> Result<(), ApiError> {
    let mut indices = Vec::with_capacity(attachment_ids.len());
    for att_id in attachment_ids {
        let idx = ledger.attachments.iter().position(|a| a.id == *att_id);
        let att = require_owned_attachment(idx.map(|i| &ledger.attachments[i]), scope, user_id)?;
        if att.state != "ready"
            || (att.post_id.is_some() && att.post_id.as_deref() != Some(post_id))
            || (att.post_key.is_some() && att.post_key.as_deref() != Some(post_id))
            || (att.post_id.is_none() && att.expires_at_ms <= now_ms)
            || !has_valid_stored_object(att)
        {
            return Err(coded_err(409, "community_attachment_not_attachable"));
        }
        indices.push(idx.unwrap_or(0));
    }
    for (position, idx) in indices.into_iter().enumerate() {
        let att = &mut ledger.attachments[idx];
        att.post_id = Some(post_id.to_string());
        att.post_key = Some(post_id.to_string());
        att.position = Some(position);
        att.updated_at_ms = now_ms;
    }
    Ok(())
}

/// 게시글 삭제·첨부 정리 시 `post_id`만 비우고 `post_key` 이력을 유지해 재결합을 차단한다.
pub(super) fn detach_post_attachments_on_delete(
    ledger: &mut CommunityLedger,
    runtime: &CommunityAttachmentRuntime,
    post_id: &str,
    now_ms: u64,
) {
    let mut detached_ids = Vec::new();
    for att in ledger
        .attachments
        .iter_mut()
        .filter(|a| a.post_id.as_deref() == Some(post_id))
    {
        att.post_id = None;
        att.state = "deleting".to_string();
        att.lease_token = None;
        att.cleanup_at_ms = now_ms.saturating_add(60_000);
        att.updated_at_ms = now_ms;
        detached_ids.push(att.id.clone());
    }
    for id in detached_ids {
        runtime.remove_payload(&id);
    }
}
