#![forbid(unsafe_code)]
//! 회원 메시지 스레드 조회·키셋 페이지네이션·읽음·보관·알림음소거·미읽음 집계 핸들러(6개 라우트).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::directory::{lookup_user, project_missing_user, project_user, require_active_actor};
use super::{
    conflict_msg, json_response, parse_json_object_or_empty, validate_id, MemberMessageRecord,
    MessageParticipantRecord, MessageThreadRecord, MessagingLedger,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const MAX_MUTE_MS: u64 = 365 * 24 * 60 * 60_000;

pub(super) fn is_blocked_between(data: &MessagingLedger, a: &str, b: &str) -> bool {
    data.blocks.iter().any(|blk| {
        (blk.blocker_id == a && blk.blocked_user_id == b)
            || (blk.blocker_id == b && blk.blocked_user_id == a)
    })
}

pub(super) fn message_type_for_context(context_type: &str) -> &'static str {
    match context_type {
        "work" => "work_card",
        "project" => "project_card",
        _ => "text",
    }
}

fn context_href(
    context_type: &str,
    context_id: Option<&str>,
    other_user_id: &str,
) -> Option<String> {
    match context_type {
        "profile" => Some(format!("/u/{}", percent_encode_component(other_user_id))),
        "work" => context_id.map(|id| format!("/showcase/work/{}", percent_encode_component(id))),
        "project" => context_id.map(|id| format!("/studio/work/{}", percent_encode_component(id))),
        _ => None,
    }
}

fn thread_context_for_viewer(
    context_type: &str,
    context_id: Option<&str>,
    context_label: &str,
    other_user: &Value,
) -> Value {
    let other_id = other_user["id"].as_str().unwrap_or("");
    if context_type == "profile" {
        return json!({
            "type": "profile",
            "id": other_id,
            "label": other_user["name"].as_str().unwrap_or(other_id),
            "href": context_href("profile", Some(other_id), other_id),
        });
    }
    json!({
        "type": context_type,
        "id": context_id,
        "label": context_label,
        "href": context_href(context_type, context_id, other_id),
    })
}

pub(super) fn project_message(
    msg: &MemberMessageRecord,
    actor_id: &str,
    other_last_read_at_ms: Option<u64>,
    other_read_receipt: bool,
    include_receipt: bool,
) -> Value {
    let mine = msg.sender_id.as_deref() == Some(actor_id);
    let read_by_other = include_receipt
        && mine
        && other_read_receipt
        && other_last_read_at_ms.is_some_and(|r| r >= msg.created_at_ms);
    let deleted = msg.deleted_at_ms.is_some();
    json!({
        "id": msg.id,
        "threadId": msg.thread_id,
        "senderId": msg.sender_id,
        "type": msg.msg_type,
        "body": if deleted { "삭제된 메시지예요." } else { msg.body.as_str() },
        "metadata": if deleted { crate::http_types::json_empty_object() } else { msg.metadata.clone() },
        "createdAt": format_iso8601_utc(msg.created_at_ms),
        "deletedAt": msg.deleted_at_ms.map(format_iso8601_utc),
        "mine": mine,
        "readByOther": read_by_other,
    })
}

fn project_thread_summary(
    state: &CoreState,
    data: &MessagingLedger,
    thread: &MessageThreadRecord,
    participant: &MessageParticipantRecord,
    actor_id: &str,
) -> Result<Value, ApiError> {
    let other_id = if thread.member_a_id == actor_id {
        thread.member_b_id.as_str()
    } else {
        thread.member_a_id.as_str()
    };
    let other_user = match lookup_user(state, other_id)? {
        Some(u) => project_user(&u),
        None => project_missing_user(other_id),
    };
    let blocked = is_blocked_between(data, actor_id, other_id);
    let unread_count = data
        .messages
        .iter()
        .filter(|m| {
            m.thread_id == thread.id
                && m.sender_id.as_deref() != Some(actor_id)
                && m.deleted_at_ms.is_none()
                && participant
                    .last_read_at_ms
                    .is_none_or(|r| m.created_at_ms > r)
        })
        .count();
    let last_msg = data
        .messages
        .iter()
        .filter(|m| m.thread_id == thread.id)
        .max_by(|a, b| a.created_at_ms.cmp(&b.created_at_ms).then_with(|| a.id.cmp(&b.id)))
        .map(|m| {
            let body = if m.deleted_at_ms.is_some() {
                "삭제된 메시지예요."
            } else {
                m.body.as_str()
            };
            json!({
                "id": m.id,
                "senderId": m.sender_id,
                "type": m.msg_type,
                "body": body,
                "createdAt": format_iso8601_utc(m.created_at_ms),
                "deletedAt": m.deleted_at_ms.map(format_iso8601_utc),
            })
        });
    Ok(json!({
        "id": thread.id,
        "state": thread.state,
        "category": thread.request_category,
        "context": thread_context_for_viewer(
            &thread.context_type,
            thread.context_id.as_deref(),
            &thread.context_label,
            &other_user,
        ),
        "otherUser": other_user,
        "createdByMe": thread.created_by == actor_id,
        "incomingRequest": thread.state == "pending" && thread.request_recipient_id == actor_id,
        "canReply": thread.state == "active" && !blocked,
        "blocked": blocked,
        "archivedAt": participant.archived_at_ms.map(format_iso8601_utc),
        "mutedUntil": participant.muted_until_ms.map(format_iso8601_utc),
        "unreadCount": unread_count,
        "lastMessage": last_msg,
        "createdAt": format_iso8601_utc(thread.created_at_ms),
        "updatedAt": format_iso8601_utc(thread.updated_at_ms),
        "lastMessageAt": format_iso8601_utc(thread.last_message_at_ms),
    }))
}

pub(super) fn load_thread_detail(
    state: &CoreState,
    data: &MessagingLedger,
    actor_id: &str,
    thread_id: &str,
    before: Option<&str>,
    limit: usize,
) -> Result<Value, ApiError> {
    let participant = data
        .participants
        .iter()
        .find(|p| p.thread_id == thread_id && p.user_id == actor_id)
        .ok_or_else(|| ApiError::forbidden("이 대화에 접근할 수 없어요."))?;
    let thread = data
        .threads
        .iter()
        .find(|t| t.id == thread_id)
        .ok_or_else(|| ApiError::not_found("대화를 찾을 수 없어요."))?;
    let summary = project_thread_summary(state, data, thread, participant, actor_id)?;

    let cursor = match before {
        None => None,
        Some(bid) => {
            let target = data
                .messages
                .iter()
                .find(|m| m.thread_id == thread_id && m.id == bid)
                .ok_or_else(|| ApiError::not_found("메시지를 찾을 수 없어요."))?;
            Some((target.created_at_ms, target.id.as_str()))
        }
    };

    let other_part = data
        .participants
        .iter()
        .find(|p| p.thread_id == thread_id && p.user_id != actor_id);
    let other_last_read = other_part.and_then(|p| p.last_read_at_ms);
    let other_receipt = other_part
        .and_then(|p| data.preferences.get(&p.user_id))
        .map(|pref| pref.read_receipt)
        .unwrap_or(true);

    let mut matching: Vec<&MemberMessageRecord> = data
        .messages
        .iter()
        .filter(|m| {
            m.thread_id == thread_id
                && cursor.is_none_or(|(c_ts, c_id)| {
                    (m.created_at_ms, m.id.as_str()) < (c_ts, c_id)
                })
        })
        .collect();
    matching.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.id.cmp(&a.id))
    });

    let has_more = matching.len() > limit;
    let page = &matching[..matching.len().min(limit)];
    let next_before = if has_more {
        page.last().map(|m| m.id.clone())
    } else {
        None
    };
    let messages: Vec<Value> = page
        .iter()
        .rev()
        .map(|m| project_message(m, actor_id, other_last_read, other_receipt, true))
        .collect();

    Ok(json!({
        "thread": summary,
        "messages": messages,
        "nextBefore": next_before,
    }))
}

pub(super) fn handle_list_threads(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    for (k, vals) in &req.query {
        if !matches!(k.as_str(), "tab" | "limit" | "offset") || vals.len() > 1 {
            return Err(bad());
        }
    }
    let tab = req.query_first("tab").unwrap_or("active");
    if !matches!(tab, "active" | "requests" | "archived" | "all") {
        return Err(bad());
    }
    let limit = match req.query_first("limit") {
        None => 30_usize,
        Some(raw) => {
            let n = raw.trim().parse::<i64>().map_err(|_| bad())?;
            if !(1..=50).contains(&n) {
                return Err(bad());
            }
            n as usize
        }
    };
    let offset = match req.query_first("offset") {
        None => 0_usize,
        Some(raw) => {
            let n = raw.trim().parse::<i64>().map_err(|_| bad())?;
            if !(0..=10_000).contains(&n) {
                return Err(bad());
            }
            n as usize
        }
    };

    let val = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<(&MessageThreadRecord, &MessageParticipantRecord)> = data
            .participants
            .iter()
            .filter(|p| p.user_id == actor.id)
            .filter_map(|p| {
                let t = data.threads.iter().find(|t| t.id == p.thread_id)?;
                let matched = match tab {
                    "requests" => {
                        t.state == "pending"
                            && t.request_recipient_id == actor.id
                            && p.archived_at_ms.is_none()
                    }
                    "archived" => p.archived_at_ms.is_some(),
                    "all" => true,
                    _ => {
                        p.archived_at_ms.is_none()
                            && (t.state == "active"
                                || (t.state == "pending" && t.created_by == actor.id))
                    }
                };
                matched.then_some((t, p))
            })
            .collect();
        rows.sort_by(|(a, _), (b, _)| {
            b.last_message_at_ms
                .cmp(&a.last_message_at_ms)
                .then_with(|| b.id.cmp(&a.id))
        });
        let mut items = Vec::new();
        for (t, p) in rows.into_iter().skip(offset).take(limit) {
            items.push(project_thread_summary(state, data, t, p, &actor.id)?);
        }
        Ok(json!({ "items": items }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_get_thread(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    for (k, vals) in &req.query {
        if !matches!(k.as_str(), "before" | "limit") || vals.len() > 1 {
            return Err(bad());
        }
    }
    let before = match req.query_first("before") {
        None => None,
        Some(raw) => Some(validate_id(raw)?),
    };
    let limit = match req.query_first("limit") {
        None => 50_usize,
        Some(raw) => {
            let n = raw.trim().parse::<i64>().map_err(|_| bad())?;
            if !(1..=100).contains(&n) {
                return Err(bad());
            }
            n as usize
        }
    };
    let val = run_ledger(state, ledger, true, |data| {
        load_thread_detail(state, data, &actor.id, &thread_id, before.as_deref(), limit)
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_mark_read(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let obj = parse_json_object_or_empty(req, true)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    if obj.keys().any(|k| k != "messageId") {
        return Err(bad());
    }
    let message_id = match obj.get("messageId") {
        None => None,
        Some(v) => Some(validate_id(v.as_str().ok_or_else(bad)?)?),
    };
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let p_idx = data
            .participants
            .iter()
            .position(|p| p.thread_id == thread_id && p.user_id == actor.id)
            .ok_or_else(|| ApiError::forbidden("이 대화에 접근할 수 없어요."))?;
        let target = match message_id.as_deref() {
            Some(mid) => {
                let found = data
                    .messages
                    .iter()
                    .find(|m| m.thread_id == thread_id && m.id == mid)
                    .ok_or_else(|| ApiError::not_found("메시지를 찾을 수 없어요."))?;
                Some((found.id.clone(), found.created_at_ms))
            }
            None => data
                .messages
                .iter()
                .filter(|m| m.thread_id == thread_id)
                .max_by(|a, b| a.created_at_ms.cmp(&b.created_at_ms).then_with(|| a.id.cmp(&b.id)))
                .map(|m| (m.id.clone(), m.created_at_ms)),
        };
        let (target_id, read_at_ms) = match target {
            Some((id, ts)) => (Some(id), ts),
            None => (None, now_ms),
        };
        let part = &mut data.participants[p_idx];
        if part.last_read_at_ms.is_none_or(|prev| prev <= read_at_ms) {
            part.last_read_message_id = target_id.clone();
        }
        part.last_read_at_ms = Some(
            part.last_read_at_ms
                .map_or(read_at_ms, |prev| prev.max(read_at_ms)),
        );
        Ok(json!({
            "threadId": thread_id,
            "messageId": target_id,
            "readAt": format_iso8601_utc(read_at_ms),
        }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_archive_thread(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let thread_id = validate_id(raw_tid)?;
    let obj = parse_json_object_or_empty(req, true)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    if obj.keys().any(|k| k != "archived") {
        return Err(bad());
    }
    let archived = match obj.get("archived") {
        None => true,
        Some(v) => v.as_bool().ok_or_else(bad)?,
    };
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let part = data
            .participants
            .iter_mut()
            .find(|p| p.thread_id == thread_id && p.user_id == actor.id)
            .ok_or_else(|| ApiError::forbidden("이 대화에 접근할 수 없어요."))?;
        let archived_at = archived.then_some(now_ms);
        part.archived_at_ms = archived_at;
        Ok(json!({
            "threadId": thread_id,
            "archivedAt": archived_at.map(format_iso8601_utc),
        }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_mute_thread(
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
    if obj.len() != 1 || !obj.contains_key("until") {
        return Err(bad());
    }
    let until_ms: Option<i64> = match obj.get("until") {
        Some(Value::Null) => None,
        Some(Value::String(raw)) => Some(parse_iso8601_ms(raw).ok_or_else(bad)?),
        _ => return Err(bad()),
    };
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let part = data
            .participants
            .iter_mut()
            .find(|p| p.thread_id == thread_id && p.user_id == actor.id)
            .ok_or_else(|| ApiError::forbidden("이 대화에 접근할 수 없어요."))?;
        let muted_until = match until_ms {
            None => None,
            Some(ts) => {
                if ts <= now_ms as i64 || ts > now_ms.saturating_add(MAX_MUTE_MS) as i64 {
                    return Err(conflict_msg("현재 대화 상태에서는 이 작업을 할 수 없어요."));
                }
                Some(ts as u64)
            }
        };
        part.muted_until_ms = muted_until;
        Ok(json!({
            "threadId": thread_id,
            "mutedUntil": muted_until.map(format_iso8601_utc),
        }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_unread_count(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, true, |data| {
        let mut messages = 0_usize;
        let mut requests = 0_usize;
        for part in data.participants.iter().filter(|p| {
            p.user_id == actor.id
                && p.archived_at_ms.is_none()
                && p.muted_until_ms.is_none_or(|m| m <= now_ms)
        }) {
            let Some(thread) = data.threads.iter().find(|t| t.id == part.thread_id) else {
                continue;
            };
            if thread.state == "pending" && thread.request_recipient_id == actor.id {
                requests += 1;
            }
            if thread.state == "active" {
                messages += data
                    .messages
                    .iter()
                    .filter(|m| {
                        m.thread_id == thread.id
                            && m.sender_id.as_deref() != Some(actor.id.as_str())
                            && m.deleted_at_ms.is_none()
                            && part.last_read_at_ms.is_none_or(|r| m.created_at_ms > r)
                    })
                    .count();
            }
        }
        Ok(json!({
            "messages": messages,
            "requests": requests,
            "total": messages + requests,
        }))
    })?;
    Ok(json_response(200, &val))
}
