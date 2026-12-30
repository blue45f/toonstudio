#![forbid(unsafe_code)]
//! 회원 메시지 요청 생성·수락·거절 및 메시지 전송 핸들러(4개 쓰기 라우트).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::directory::{
    check_follow_relation, require_active_actor, require_active_user, resolve_context,
};
use super::threads::{
    is_blocked_between, load_thread_detail, message_type_for_context, project_message,
};
use super::{
    build_direct_message_key, conflict_msg, contains_external_url, json_response, normalize_text,
    ordered_pair, parse_json_object_or_empty, rate_limit_error, seconds_until, validate_id,
    MemberMessageRecord, MessageParticipantRecord, MessageThreadRecord, MessagingLedger,
};
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const REQUEST_WINDOW_MS: u64 = 24 * 60 * 60_000;
const NEW_ACCOUNT_AGE_MS: u64 = 7 * 24 * 60 * 60_000;
const SEND_WINDOW_MS: u64 = 10 * 60_000;

pub(super) fn handle_create_request(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let obj = parse_json_object_or_empty(req, false)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "recipientId" | "category" | "text" | "contextType" | "contextId" | "contextLabel"
        )
    }) {
        return Err(bad());
    }
    let recipient_id = obj
        .get("recipientId")
        .and_then(Value::as_str)
        .ok_or_else(bad)
        .and_then(validate_id)?;
    let category = match obj.get("category") {
        None => "general".to_string(),
        Some(v) => match v.as_str() {
            Some(s @ ("feedback" | "collaboration" | "business" | "general")) => s.to_string(),
            _ => return Err(bad()),
        },
    };
    let raw_text = obj.get("text").and_then(Value::as_str).ok_or_else(bad)?;
    let text = normalize_text(raw_text, 300)?;
    let context_type = match obj.get("contextType") {
        None => "profile".to_string(),
        Some(v) => match v.as_str() {
            Some(s @ ("profile" | "work" | "project" | "general")) => s.to_string(),
            _ => return Err(bad()),
        },
    };
    let context_id = match obj.get("contextId") {
        None => None,
        Some(v) => Some(validate_id(v.as_str().ok_or_else(bad)?)?),
    };
    if let Some(v) = obj.get("contextLabel") {
        let s = v.as_str().ok_or_else(bad)?.trim();
        if s.chars().count() > 160 {
            return Err(bad());
        }
    }
    if matches!(context_type.as_str(), "work" | "project") && context_id.is_none() {
        return Err(ApiError::bad_request("작품 또는 프로젝트 식별자가 필요해요."));
    }
    if contains_external_url(&text) {
        return Err(ApiError::bad_request(
            "첫 메시지에는 외부 링크를 넣을 수 없어요.",
        ));
    }

    if actor.id == recipient_id {
        return Err(conflict_msg("자신에게 메시지를 보낼 수 없어요."));
    }
    let _recipient = require_active_user(state, &recipient_id)?;
    if !actor.email_verified && !actor.has_oauth_account {
        return Err(ApiError::forbidden(
            "이메일 인증 또는 소셜 로그인을 완료한 뒤 메시지를 보낼 수 있어요.",
        ));
    }

    let (follows, followed_back) = check_follow_relation(state, &actor.id, &recipient_id)?;
    let now_ms = unix_timestamp_ms();
    let dm_key = build_direct_message_key(&actor.id, &recipient_id);
    let (member_a, member_b) = {
        let (a, b) = ordered_pair(&actor.id, &recipient_id);
        (a.to_string(), b.to_string())
    };

    let val = run_ledger(state, ledger, false, |data| {
        if is_blocked_between(data, &actor.id, &recipient_id) {
            return Err(ApiError::forbidden(
                "차단 관계에서는 메시지를 주고받을 수 없어요.",
            ));
        }
        let receive_from = data
            .preferences
            .get(&recipient_id)
            .map(|p| p.receive_from.as_str())
            .unwrap_or("everyone");
        match receive_from {
            "everyone" => {}
            "nobody" => {
                return Err(ApiError::forbidden(
                    "상대방이 새 메시지 요청을 받지 않고 있어요.",
                ));
            }
            "followers" if !follows => {
                return Err(ApiError::forbidden(
                    "상대방은 팔로워의 메시지 요청만 받고 있어요.",
                ));
            }
            "mutuals" if !(follows && followed_back) => {
                return Err(ApiError::forbidden(
                    "상대방은 서로 팔로우한 회원의 요청만 받고 있어요.",
                ));
            }
            _ => {}
        }

        let context = resolve_context(
            state,
            &actor.id,
            &recipient_id,
            &context_type,
            context_id.as_deref(),
        )?;

        let cutoff = now_ms.saturating_sub(REQUEST_WINDOW_MS);
        let thread_limit = if now_ms.saturating_sub(actor.created_at_ms) < NEW_ACCOUNT_AGE_MS {
            3_usize
        } else {
            10_usize
        };
        let recent_threads: Vec<u64> = data
            .threads
            .iter()
            .filter(|t| t.created_by == actor.id && t.created_at_ms >= cutoff)
            .map(|t| t.created_at_ms)
            .collect();
        if recent_threads.len() >= thread_limit {
            let oldest = recent_threads.into_iter().min().unwrap_or(now_ms);
            return Err(rate_limit_error(
                "new_threads",
                seconds_until(oldest, REQUEST_WINDOW_MS, now_ms),
            ));
        }
        let recent_dups: Vec<u64> = data
            .messages
            .iter()
            .filter(|m| {
                m.sender_id.as_deref() == Some(actor.id.as_str())
                    && m.body == text
                    && m.created_at_ms >= cutoff
            })
            .map(|m| m.created_at_ms)
            .collect();
        if recent_dups.len() >= 3 {
            let oldest = recent_dups.into_iter().min().unwrap_or(now_ms);
            return Err(rate_limit_error(
                "duplicate",
                seconds_until(oldest, REQUEST_WINDOW_MS, now_ms),
            ));
        }
        if data.threads.iter().any(|t| t.dm_key == dm_key) {
            return Err(conflict_msg(
                "이미 이 회원과의 메시지 요청 또는 대화가 있어요.",
            ));
        }

        let thread_id = random_uuid_v4();
        let message_id = random_uuid_v4();
        let msg_type = message_type_for_context(&context.context_type);
        let metadata = if msg_type == "text" {
            crate::http_types::json_empty_object()
        } else {
            json!({ "context": context })
        };

        data.threads.push(MessageThreadRecord {
            id: thread_id.clone(),
            dm_key,
            member_a_id: member_a,
            member_b_id: member_b,
            created_by: actor.id.clone(),
            request_recipient_id: recipient_id.clone(),
            state: "pending".to_string(),
            request_category: category,
            context_type: context.context_type,
            context_id: context.id,
            context_label: context.label,
            accepted_at_ms: None,
            declined_at_ms: None,
            last_message_at_ms: now_ms,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        });
        data.participants.push(MessageParticipantRecord {
            thread_id: thread_id.clone(),
            user_id: actor.id.clone(),
            last_read_message_id: Some(message_id.clone()),
            last_read_at_ms: Some(now_ms),
            archived_at_ms: None,
            muted_until_ms: None,
            joined_at_ms: now_ms,
        });
        data.participants.push(MessageParticipantRecord {
            thread_id: thread_id.clone(),
            user_id: recipient_id,
            last_read_message_id: None,
            last_read_at_ms: None,
            archived_at_ms: None,
            muted_until_ms: None,
            joined_at_ms: now_ms,
        });
        data.messages.push(MemberMessageRecord {
            id: message_id,
            thread_id: thread_id.clone(),
            sender_id: Some(actor.id.clone()),
            msg_type: msg_type.to_string(),
            body: text,
            metadata,
            created_at_ms: now_ms,
            deleted_at_ms: None,
        });
        load_thread_detail(state, data, &actor.id, &thread_id, None, 50)
    })?;
    Ok(json_response(201, &val))
}

pub(super) fn handle_accept_request(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let is_member = data
            .participants
            .iter()
            .any(|p| p.thread_id == thread_id && p.user_id == actor.id);
        let idx = data
            .threads
            .iter()
            .position(|t| t.id == thread_id && is_member)
            .ok_or_else(|| ApiError::not_found("대화를 찾을 수 없어요."))?;
        let (state_str, recipient_id, other_id) = {
            let t = &data.threads[idx];
            let other = if t.member_a_id == actor.id {
                t.member_b_id.clone()
            } else {
                t.member_a_id.clone()
            };
            (t.state.clone(), t.request_recipient_id.clone(), other)
        };
        if state_str != "pending" {
            return Err(conflict_msg("현재 대화 상태에서는 이 작업을 할 수 없어요."));
        }
        if recipient_id != actor.id {
            return Err(ApiError::forbidden("받은 메시지 요청만 처리할 수 있어요."));
        }
        let _other = require_active_user(state, &other_id)?;
        if is_blocked_between(data, &actor.id, &other_id) {
            return Err(ApiError::forbidden(
                "차단 관계에서는 메시지를 주고받을 수 없어요.",
            ));
        }
        let t = &mut data.threads[idx];
        t.state = "active".to_string();
        t.accepted_at_ms = Some(now_ms);
        t.declined_at_ms = None;
        t.updated_at_ms = now_ms;
        for p in data
            .participants
            .iter_mut()
            .filter(|p| p.thread_id == thread_id)
        {
            p.archived_at_ms = None;
        }
        load_thread_detail(state, data, &actor.id, &thread_id, None, 50)
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_decline_request(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let is_member = data
            .participants
            .iter()
            .any(|p| p.thread_id == thread_id && p.user_id == actor.id);
        let idx = data
            .threads
            .iter()
            .position(|t| t.id == thread_id && is_member)
            .ok_or_else(|| ApiError::not_found("대화를 찾을 수 없어요."))?;
        if data.threads[idx].state != "pending" {
            return Err(conflict_msg("현재 대화 상태에서는 이 작업을 할 수 없어요."));
        }
        if data.threads[idx].request_recipient_id != actor.id {
            return Err(ApiError::forbidden("받은 메시지 요청만 처리할 수 있어요."));
        }
        let t = &mut data.threads[idx];
        t.state = "declined".to_string();
        t.declined_at_ms = Some(now_ms);
        t.updated_at_ms = now_ms;
        if let Some(p) = data
            .participants
            .iter_mut()
            .find(|p| p.thread_id == thread_id && p.user_id == actor.id)
        {
            p.archived_at_ms = Some(now_ms);
        }
        Ok(json!({ "ok": true, "threadId": thread_id }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_send_message(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let obj = parse_json_object_or_empty(req, false)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "text" | "type" | "contextId" | "contextLabel"))
    {
        return Err(bad());
    }
    let raw_text = obj.get("text").and_then(Value::as_str).ok_or_else(bad)?;
    let text = normalize_text(raw_text, 2_000)?;
    let msg_type = match obj.get("type") {
        None => "text".to_string(),
        Some(v) => match v.as_str() {
            Some(s @ ("text" | "work_card" | "project_card")) => s.to_string(),
            _ => return Err(bad()),
        },
    };
    let context_id = match obj.get("contextId") {
        None => None,
        Some(v) => Some(validate_id(v.as_str().ok_or_else(bad)?)?),
    };
    if let Some(v) = obj.get("contextLabel") {
        let s = v.as_str().ok_or_else(bad)?.trim();
        if s.chars().count() > 160 {
            return Err(bad());
        }
    }
    if msg_type != "text" && context_id.is_none() {
        return Err(ApiError::bad_request("카드 메시지에는 연결할 항목이 필요해요."));
    }

    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let is_member = data
            .participants
            .iter()
            .any(|p| p.thread_id == thread_id && p.user_id == actor.id);
        let idx = data
            .threads
            .iter()
            .position(|t| t.id == thread_id && is_member)
            .ok_or_else(|| ApiError::not_found("대화를 찾을 수 없어요."))?;
        if data.threads[idx].state != "active" {
            return Err(conflict_msg("현재 대화 상태에서는 이 작업을 할 수 없어요."));
        }
        let other_id = if data.threads[idx].member_a_id == actor.id {
            data.threads[idx].member_b_id.clone()
        } else {
            data.threads[idx].member_a_id.clone()
        };
        let _other = require_active_user(state, &other_id)?;
        if is_blocked_between(data, &actor.id, &other_id) {
            return Err(ApiError::forbidden(
                "차단 관계에서는 메시지를 주고받을 수 없어요.",
            ));
        }

        let ten_min_cut = now_ms.saturating_sub(SEND_WINDOW_MS);
        let day_cut = now_ms.saturating_sub(REQUEST_WINDOW_MS);
        let (mut thread_hits, mut global_hits, mut dup_hits) = (Vec::new(), Vec::new(), Vec::new());
        for m in &data.messages {
            if m.sender_id.as_deref() != Some(actor.id.as_str()) || m.created_at_ms < day_cut {
                continue;
            }
            if m.created_at_ms >= ten_min_cut {
                global_hits.push(m.created_at_ms);
                if m.thread_id == thread_id {
                    thread_hits.push(m.created_at_ms);
                }
            }
            if m.body == text {
                dup_hits.push(m.created_at_ms);
            }
        }
        if thread_hits.len() >= 30 {
            let oldest = thread_hits.into_iter().min().unwrap_or(now_ms);
            return Err(rate_limit_error(
                "thread_messages",
                seconds_until(oldest, SEND_WINDOW_MS, now_ms),
            ));
        }
        if global_hits.len() >= 100 {
            let oldest = global_hits.into_iter().min().unwrap_or(now_ms);
            return Err(rate_limit_error(
                "global_messages",
                seconds_until(oldest, SEND_WINDOW_MS, now_ms),
            ));
        }
        if dup_hits.len() >= 5 {
            let oldest = dup_hits.into_iter().min().unwrap_or(now_ms);
            return Err(rate_limit_error(
                "duplicate",
                seconds_until(oldest, REQUEST_WINDOW_MS, now_ms),
            ));
        }

        let metadata = if msg_type != "text" {
            let ctx_kind = if msg_type == "work_card" {
                "work"
            } else {
                "project"
            };
            let proj = resolve_context(
                state,
                &actor.id,
                &other_id,
                ctx_kind,
                context_id.as_deref(),
            )?;
            json!({ "context": proj })
        } else {
            crate::http_types::json_empty_object()
        };

        let msg = MemberMessageRecord {
            id: random_uuid_v4(),
            thread_id: thread_id.clone(),
            sender_id: Some(actor.id.clone()),
            msg_type,
            body: text,
            metadata,
            created_at_ms: now_ms,
            deleted_at_ms: None,
        };
        let msg_id = msg.id.clone();
        let projected = project_message(&msg, &actor.id, None, true, false);
        data.messages.push(msg);
        let t = &mut data.threads[idx];
        t.last_message_at_ms = now_ms;
        t.updated_at_ms = now_ms;
        for p in data
            .participants
            .iter_mut()
            .filter(|p| p.thread_id == thread_id)
        {
            p.archived_at_ms = None;
            if p.user_id == actor.id {
                p.last_read_message_id = Some(msg_id.clone());
                p.last_read_at_ms = Some(now_ms);
            }
        }
        Ok(projected)
    })?;
    Ok(json_response(201, &val))
}
