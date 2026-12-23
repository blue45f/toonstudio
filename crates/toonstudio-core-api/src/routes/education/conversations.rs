#![forbid(unsafe_code)]
//! 교실 선택 대화 공유(`/api/education/classes/:classId/conversations*`) 5개 엔드포인트 구현.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{
    ClassMemberRecord, ConversationMessageRecord, ConversationRecord, EducationLedger,
};
use super::policy::{
    has_only_keys, is_database_text, is_uuid_v1_to_8, is_valid_class_id, parse_canonical_iso_ms,
    strict_js_int, utf16_len,
};
use super::{conflict, parse_json_value, private_no_store_json, require_user_id};

const CONSENT_VERSION: u8 = 1;
const MAX_MESSAGES: usize = 50;
const MAX_TOTAL_TEXT: usize = 24_000;
const MAX_MESSAGE_TEXT: usize = 4_000;
const MAX_TITLE: usize = 100;
const MAX_REASON: usize = 1_000;
const PAGE_SIZE: usize = 50;
const REVOKED_TITLE: &str = "철회한 대화";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ViewerRole {
    Student,
    Instructor,
}

impl ViewerRole {
    fn as_str(self) -> &'static str {
        match self {
            Self::Student => "student",
            Self::Instructor => "instructor",
        }
    }
}

struct ConversationAccess<'a> {
    role: ViewerRole,
    membership: Option<&'a ClassMemberRecord>,
}

struct CreateConversationInput {
    request_id: String,
    title: String,
    messages: Vec<ConversationMessageRecord>,
    consent_version: u8,
}

struct ReviewConversationInput {
    revision: i64,
    status: String,
    reason: String,
}

fn require_class_id(raw: &str) -> Result<&str, ApiError> {
    if !is_valid_class_id(raw) {
        return Err(ApiError::bad_request("반 식별자가 올바르지 않아요."));
    }
    Ok(raw)
}

fn require_conversation_id(raw: &str) -> Result<String, ApiError> {
    if !is_uuid_v1_to_8(raw) {
        return Err(ApiError::bad_request("공유 대화 식별자가 올바르지 않아요."));
    }
    Ok(raw.to_ascii_lowercase())
}

fn is_bounded_db_text(val: Option<&Value>, max_utf16: usize, min_chars: usize) -> Option<&str> {
    let s = val?.as_str()?;
    if utf16_len(s) > max_utf16
        || s.trim().chars().count() < min_chars
        || !is_database_text(s)
    {
        return None;
    }
    Some(s)
}

fn parse_messages(input: Option<&Value>) -> Result<Vec<ConversationMessageRecord>, ApiError> {
    let Some(arr) = input.and_then(Value::as_array) else {
        return Err(ApiError::bad_request(
            "공유할 대화는 1개 이상 50개 이하로 골라 주세요.",
        ));
    };
    if arr.is_empty() || arr.len() > MAX_MESSAGES {
        return Err(ApiError::bad_request(
            "공유할 대화는 1개 이상 50개 이하로 골라 주세요.",
        ));
    }
    let mut ids = HashSet::with_capacity(arr.len());
    let mut messages = Vec::with_capacity(arr.len());
    let mut total_utf16: usize = 0;
    for item in arr {
        let Some(map) = item.as_object() else {
            return Err(ApiError::bad_request(
                "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요.",
            ));
        };
        if !has_only_keys(map, &["id", "role", "speaker", "content"]) {
            return Err(ApiError::bad_request(
                "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요.",
            ));
        }
        let (Some(id), Some(speaker), Some(content), Some(role)) = (
            is_bounded_db_text(map.get("id"), 100, 1),
            is_bounded_db_text(map.get("speaker"), 80, 1),
            is_bounded_db_text(map.get("content"), MAX_MESSAGE_TEXT, 1),
            map.get("role")
                .and_then(Value::as_str)
                .filter(|r| matches!(*r, "user" | "assistant")),
        ) else {
            return Err(ApiError::bad_request(
                "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요.",
            ));
        };
        if !ids.insert(id) {
            return Err(ApiError::bad_request(
                "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요.",
            ));
        }
        total_utf16 = total_utf16.saturating_add(utf16_len(content));
        if total_utf16 > MAX_TOTAL_TEXT {
            return Err(ApiError::bad_request(
                "선택한 대화의 전체 본문은 24,000자 이하여야 해요.",
            ));
        }
        messages.push(ConversationMessageRecord {
            id: id.to_string(),
            role: role.to_string(),
            speaker: speaker.to_string(),
            content: content.to_string(),
        });
    }
    Ok(messages)
}

fn parse_create_input(body: &Value) -> Result<CreateConversationInput, ApiError> {
    let Some(map) = body.as_object() else {
        return Err(ApiError::bad_request("대화 공유 요청 형식이 올바르지 않아요."));
    };
    if !has_only_keys(
        map,
        &["requestId", "title", "messages", "consent", "consentVersion"],
    ) {
        return Err(ApiError::bad_request("대화 공유 요청 형식이 올바르지 않아요."));
    }
    let Some(request_id) = map
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_uuid_v1_to_8(s))
    else {
        return Err(ApiError::bad_request("공유 요청 식별자가 올바르지 않아요."));
    };
    let consent_ok = map.get("consent") == Some(&Value::Bool(true))
        && map.get("consentVersion").and_then(strict_js_int) == Some(i64::from(CONSENT_VERSION));
    if !consent_ok {
        return Err(ApiError::bad_request(
            "선택한 대화를 이 반의 교사·기관 관리자에게 공유하는 데 동의해 주세요.",
        ));
    }
    let Some(title) = is_bounded_db_text(map.get("title"), MAX_TITLE, 2) else {
        return Err(ApiError::bad_request(
            "제목은 2자 이상 100자 이하로 입력해 주세요.",
        ));
    };
    let messages = parse_messages(map.get("messages"))?;
    Ok(CreateConversationInput {
        request_id: request_id.to_ascii_lowercase(),
        title: title.trim().to_string(),
        messages,
        consent_version: CONSENT_VERSION,
    })
}

fn parse_review_input(body: &Value) -> Result<ReviewConversationInput, ApiError> {
    let invalid = || {
        ApiError::bad_request(
            "검토 상태와 사유를 확인해 주세요. 반려할 때는 사유가 필요해요.",
        )
    };
    let Some(map) = body.as_object() else {
        return Err(invalid());
    };
    if !has_only_keys(map, &["revision", "status", "reason"]) {
        return Err(invalid());
    }
    let Some(revision) = map
        .get("revision")
        .and_then(strict_js_int)
        .filter(|&r| (1..2_147_483_647).contains(&r))
    else {
        return Err(invalid());
    };
    let Some(status) = map
        .get("status")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "approved" | "rejected"))
    else {
        return Err(invalid());
    };
    let Some(reason) = map
        .get("reason")
        .and_then(Value::as_str)
        .filter(|r| utf16_len(r) <= MAX_REASON && is_database_text(r))
    else {
        return Err(invalid());
    };
    let trimmed = reason.trim();
    if status == "rejected" && trimmed.is_empty() {
        return Err(invalid());
    }
    Ok(ReviewConversationInput {
        revision,
        status: status.to_string(),
        reason: trimmed.to_string(),
    })
}

fn parse_cursor(raw: &str) -> Option<(u64, String)> {
    if raw.len() != 61 || raw.as_bytes()[24] != b'_' {
        return None;
    }
    let date_part = &raw[..24];
    let id_part = &raw[25..];
    if !is_uuid_v1_to_8(id_part) {
        return None;
    }
    let created_at_ms = parse_canonical_iso_ms(date_part)?;
    Some((created_at_ms, id_part.to_ascii_lowercase()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CanonicalConversationDigest<'a> {
    title: &'a str,
    messages: &'a [ConversationMessageRecord],
    consent_version: u8,
}

fn hash_conversation(input: &CreateConversationInput) -> String {
    let payload = CanonicalConversationDigest {
        title: &input.title,
        messages: &input.messages,
        consent_version: input.consent_version,
    };
    let bytes = serde_json::to_vec(&payload).unwrap_or_default();
    sha256_hex(&bytes)
}

fn resolve_access<'a>(
    data: &'a EducationLedger,
    actor_id: &str,
    class_id: &str,
) -> Option<ConversationAccess<'a>> {
    let class_row = data.classes.get(class_id).filter(|c| c.status == "active")?;
    let institution = data
        .institutions
        .get(&class_row.institution_id)
        .filter(|i| i.status == "active")?;
    let membership = data.find_class_member(class_id, actor_id);
    if institution.owner_id == actor_id {
        return Some(ConversationAccess {
            role: ViewerRole::Instructor,
            membership,
        });
    }
    let active_member = membership.filter(|m| m.status == "active")?;
    let role = if active_member.role == "instructor" {
        ViewerRole::Instructor
    } else {
        ViewerRole::Student
    };
    Some(ConversationAccess {
        role,
        membership: Some(active_member),
    })
}

fn is_visible(
    data: &EducationLedger,
    actor_id: &str,
    row: &ConversationRecord,
    instructor_only: bool,
) -> bool {
    let Some(access) = resolve_access(data, actor_id, &row.class_id) else {
        return false;
    };
    let Some(student) = data.find_class_member(&row.class_id, &row.student_id) else {
        return false;
    };
    // 동의 세대 불변식: 학생 탈퇴·재가입 또는 역할 전환으로 joinedAt이 바뀌면 기존 사본을 숨긴다.
    let same_generation = student.id == row.student_membership_id
        && student.status == "active"
        && student.role == "student"
        && student.joined_at_ms == row.membership_joined_at_ms;
    if !same_generation {
        return false;
    }
    access.role == ViewerRole::Instructor || (!instructor_only && row.student_id == actor_id)
}

fn to_summary(row: &ConversationRecord) -> Value {
    let revoked = row.status == "revoked";
    json!({
        "id": row.id,
        "classId": row.class_id,
        "studentId": row.student_id,
        "title": if revoked { REVOKED_TITLE } else { row.title.as_str() },
        "status": row.status,
        "revision": row.revision,
        "messageCount": if revoked { 0 } else { row.messages.len() },
        "reviewReason": if revoked { "" } else { row.review_reason.as_str() },
        "reviewedBy": if revoked { Value::Null } else { json!(row.reviewed_by) },
        "reviewedAt": if revoked {
            Value::Null
        } else {
            json!(row.reviewed_at_ms.map(format_iso8601_utc))
        },
        "consentedAt": format_iso8601_utc(row.consented_at_ms),
        "revokedAt": row.revoked_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

fn to_detail(row: &ConversationRecord) -> Result<Value, ApiError> {
    if row.status == "revoked" {
        return Err(ApiError::not_found("공유 대화를 볼 수 없어요."));
    }
    let mut val = to_summary(row);
    if let Value::Object(ref mut map) = val {
        map.insert("messages".into(), json!(row.messages));
        map.insert("consentVersion".into(), json!(CONSENT_VERSION));
    }
    Ok(val)
}

pub(super) fn create_conversation(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let input = parse_create_input(&body)?;
    require_class_id(class_id)?;
    let digest = hash_conversation(&input);
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let access = resolve_access(data, &actor_id, class_id).ok_or_else(|| {
            ApiError::forbidden("현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.")
        })?;
        let Some(member) = access
            .membership
            .filter(|m| m.role == "student" && m.status == "active")
            .cloned()
        else {
            return Err(ApiError::forbidden(
                "이 반의 활성 학생만 선택한 대화를 공유할 수 있어요.",
            ));
        };
        let existing = data
            .conversations
            .values()
            .find(|r| {
                r.class_id == class_id
                    && r.student_id == actor_id
                    && r.request_id == input.request_id
            })
            .cloned();
        if let Some(row) = existing {
            if !is_visible(data, &actor_id, &row, false)
                || row.status == "revoked"
                || row.request_digest.as_deref() != Some(digest.as_str())
            {
                return Err(conflict(
                    "공유 요청이나 반 참여 상태가 바뀌었어요. 내용을 다시 확인해 주세요.",
                ));
            }
            return Ok(json!({ "conversation": to_detail(&row)? }));
        }
        let id = random_uuid_v4();
        let row = ConversationRecord {
            id: id.clone(),
            class_id: class_id.to_string(),
            student_id: actor_id,
            student_membership_id: member.id,
            membership_joined_at_ms: member.joined_at_ms,
            request_id: input.request_id,
            request_digest: Some(digest),
            title: input.title,
            messages: input.messages,
            status: "pending".to_string(),
            revision: 1,
            consent_version: input.consent_version,
            consented_at_ms: now_ms,
            revoked_at_ms: None,
            reviewed_at_ms: None,
            reviewed_by: None,
            review_reason: String::new(),
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let detail = to_detail(&row)?;
        data.conversations.insert(id, row);
        Ok(json!({ "conversation": detail }))
    })?;
    Ok(private_no_store_json(201, &payload))
}

pub(super) fn list_conversations(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    require_class_id(class_id)?;
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(raw) => Some(
            parse_cursor(raw)
                .ok_or_else(|| ApiError::bad_request("목록 위치가 올바르지 않아요."))?,
        ),
    };
    let payload = run_ledger(state, ledger, true, |data| {
        let access = resolve_access(data, actor_id, class_id).ok_or_else(|| {
            ApiError::forbidden("현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.")
        })?;
        let role = access.role;
        let mut visible: Vec<&ConversationRecord> = data
            .conversations
            .values()
            .filter(|row| {
                row.class_id == class_id
                    && !(row.status == "revoked" && row.student_id != actor_id)
                    && is_visible(data, actor_id, row, false)
            })
            .filter(|row| match cursor.as_ref() {
                None => true,
                Some((c_ms, c_id)) => {
                    row.created_at_ms < *c_ms
                        || (row.created_at_ms == *c_ms && row.id.as_str() < c_id.as_str())
                }
            })
            .collect();
        visible.sort_by(|a, b| {
            b.created_at_ms
                .cmp(&a.created_at_ms)
                .then_with(|| b.id.cmp(&a.id))
        });
        let has_more = visible.len() > PAGE_SIZE;
        let page = &visible[..visible.len().min(PAGE_SIZE)];
        let next_cursor = if has_more {
            page.last()
                .map(|last| format!("{}_{}", format_iso8601_utc(last.created_at_ms), last.id))
        } else {
            None
        };
        let items: Vec<Value> = page.iter().map(|row| to_summary(row)).collect();
        Ok(json!({
            "role": role.as_str(),
            "items": items,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn get_conversation(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
    conversation_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    require_class_id(class_id)?;
    let normalized_id = require_conversation_id(conversation_id)?;
    let payload = run_ledger(state, ledger, true, |data| {
        resolve_access(data, actor_id, class_id).ok_or_else(|| {
            ApiError::forbidden("현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.")
        })?;
        let row = data
            .conversations
            .get(&normalized_id)
            .filter(|r| {
                r.class_id == class_id
                    && r.status != "revoked"
                    && is_visible(data, actor_id, r, false)
            })
            .ok_or_else(|| ApiError::not_found("공유 대화를 볼 수 없어요."))?;
        Ok(json!({ "conversation": to_detail(row)? }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn review_conversation(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
    conversation_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let input = parse_review_input(&body)?;
    require_class_id(class_id)?;
    let normalized_id = require_conversation_id(conversation_id)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let access = resolve_access(data, &actor_id, class_id).ok_or_else(|| {
            ApiError::forbidden("현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.")
        })?;
        if access.role != ViewerRole::Instructor {
            return Err(ApiError::forbidden(
                "이 반의 교사·기관 관리자만 검토할 수 있어요.",
            ));
        }
        let can_review = data.conversations.get(&normalized_id).is_some_and(|r| {
            r.class_id == class_id
                && r.student_id != actor_id
                && r.status != "revoked"
                && r.revision == input.revision
                && is_visible(data, &actor_id, r, true)
        });
        if !can_review {
            return Err(conflict(
                "대화가 철회됐거나 검토 상태가 바뀌었어요. 목록을 새로 불러와 주세요.",
            ));
        }
        let row = data
            .conversations
            .get_mut(&normalized_id)
            .ok_or_else(|| {
                conflict("대화가 철회됐거나 검토 상태가 바뀌었어요. 목록을 새로 불러와 주세요.")
            })?;
        row.status = input.status;
        row.review_reason = input.reason;
        row.reviewed_by = Some(actor_id);
        row.reviewed_at_ms = Some(now_ms);
        row.updated_at_ms = now_ms;
        row.revision = row.revision.saturating_add(1);
        Ok(json!({ "conversation": to_detail(row)? }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn revoke_conversation(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
    conversation_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let body = parse_json_value(req)?;
    if !body.as_object().is_some_and(|m| m.is_empty()) {
        return Err(ApiError::bad_request(
            "철회 요청에는 다른 사용자의 정보나 대화 내용을 넣을 수 없어요.",
        ));
    }
    require_class_id(class_id)?;
    let normalized_id = require_conversation_id(conversation_id)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        // 반 탈퇴·기관 중단 뒤에도 본인 철회는 허용한다.
        let Some(row) = data
            .conversations
            .get_mut(&normalized_id)
            .filter(|r| r.class_id == class_id && r.student_id == actor_id)
        else {
            return Err(ApiError::not_found("본인이 공유한 대화를 찾을 수 없어요."));
        };
        if row.status != "revoked" {
            row.status = "revoked".to_string();
            row.revoked_at_ms = Some(now_ms);
            row.updated_at_ms = now_ms;
            row.title = REVOKED_TITLE.to_string();
            row.messages.clear();
            row.request_digest = None;
            row.review_reason.clear();
            row.reviewed_by = None;
            row.reviewed_at_ms = None;
            row.revision = row.revision.saturating_add(1);
        }
        Ok(json!({ "conversation": to_summary(row) }))
    })?;
    Ok(private_no_store_json(200, &payload))
}
