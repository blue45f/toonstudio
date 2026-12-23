#![forbid(unsafe_code)]
//! 회원 메시지 수신 설정·차단 관리·메시지 신고 핸들러(6개 라우트).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::directory::{lookup_user, project_user, require_active_actor, require_existing_user};
use super::{
    conflict_msg, json_response, parse_json_object_or_empty, validate_id, MemberMessageRecord,
    MessageBlockRecord, MessagePreferenceRecord, MessageReportRecord, MessagingLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const EVIDENCE_WINDOW_MS: u64 = 24 * 60 * 60_000;

fn project_preferences(pref: &MessagePreferenceRecord) -> Value {
    json!({
        "receiveFrom": pref.receive_from,
        "emailNotification": pref.email_notification,
        "readReceipt": pref.read_receipt,
        "updatedAt": pref.updated_at_ms.map(format_iso8601_utc),
    })
}

pub(super) fn handle_get_preferences(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let val = run_ledger(state, ledger, true, |data| {
        let pref = data.preferences.get(&actor.id).cloned().unwrap_or_default();
        Ok(project_preferences(&pref))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_update_preferences(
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
            "receiveFrom" | "emailNotification" | "readReceipt"
        )
    }) {
        return Err(bad());
    }
    if obj.is_empty() {
        return Err(ApiError::bad_request("변경할 설정이 없어요."));
    }
    let receive_from = match obj.get("receiveFrom") {
        None => None,
        Some(v) => match v.as_str() {
            Some(s @ ("everyone" | "followers" | "mutuals" | "nobody")) => Some(s.to_string()),
            _ => return Err(bad()),
        },
    };
    let email_notification = match obj.get("emailNotification") {
        None => None,
        Some(v) => Some(v.as_bool().ok_or_else(bad)?),
    };
    let read_receipt = match obj.get("readReceipt") {
        None => None,
        Some(v) => Some(v.as_bool().ok_or_else(bad)?),
    };

    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let entry = data.preferences.entry(actor.id.clone()).or_default();
        if let Some(rf) = receive_from {
            entry.receive_from = rf;
        }
        if let Some(en) = email_notification {
            entry.email_notification = en;
        }
        if let Some(rr) = read_receipt {
            entry.read_receipt = rr;
        }
        entry.updated_at_ms = Some(now_ms);
        Ok(project_preferences(entry))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_list_blocks(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let val = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<&MessageBlockRecord> = data
            .blocks
            .iter()
            .filter(|b| b.blocker_id == actor.id)
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let mut items = Vec::new();
        for blk in rows {
            if let Some(target) = lookup_user(state, &blk.blocked_user_id)? {
                items.push(json!({
                    "user": project_user(&target),
                    "blockedAt": format_iso8601_utc(blk.created_at_ms),
                }));
            }
        }
        Ok(json!({ "items": items }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_block_user(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
    raw_uid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let target_id = validate_id(raw_uid)?;
    if actor.id == target_id {
        return Err(conflict_msg("자신에게 메시지를 보낼 수 없어요."));
    }
    let _target = require_existing_user(state, &target_id)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let exists = data
            .blocks
            .iter()
            .any(|b| b.blocker_id == actor.id && b.blocked_user_id == target_id);
        if !exists {
            data.blocks.push(MessageBlockRecord {
                blocker_id: actor.id.clone(),
                blocked_user_id: target_id.clone(),
                created_at_ms: now_ms,
            });
        }
        let pair_thread_ids: Vec<String> = data
            .threads
            .iter()
            .filter(|t| {
                (t.member_a_id == actor.id && t.member_b_id == target_id)
                    || (t.member_a_id == target_id && t.member_b_id == actor.id)
            })
            .map(|t| t.id.clone())
            .collect();
        for p in &mut data.participants {
            if p.user_id == actor.id && pair_thread_ids.iter().any(|tid| tid == &p.thread_id) {
                p.archived_at_ms = Some(now_ms);
            }
        }
        Ok(json!({ "blocked": true, "userId": target_id }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_unblock_user(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    ctx: &RequestContext,
    raw_uid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let target_id = validate_id(raw_uid)?;
    let val = run_ledger(state, ledger, false, |data| {
        data.blocks
            .retain(|b| !(b.blocker_id == actor.id && b.blocked_user_id == target_id));
        Ok(json!({ "blocked": false, "userId": target_id }))
    })?;
    Ok(json_response(200, &val))
}

pub(super) fn handle_report_message(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_mid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let message_id = validate_id(raw_mid)?;
    let obj = parse_json_object_or_empty(req, false)?;
    let bad = || ApiError::bad_request("메시지 요청 내용을 확인해 주세요.");
    if obj.keys().any(|k| !matches!(k.as_str(), "reason" | "details")) {
        return Err(bad());
    }
    let reason = match obj.get("reason").and_then(Value::as_str) {
        Some(
            s @ ("harassment" | "spam" | "scam" | "sexual" | "threat" | "copyright" | "other"),
        ) => s.to_string(),
        _ => return Err(bad()),
    };
    let details = match obj.get("details") {
        None => String::new(),
        Some(v) => {
            let trimmed = v.as_str().ok_or_else(bad)?.trim();
            if trimmed.chars().count() > 1_000 {
                return Err(bad());
            }
            trimmed.to_string()
        }
    };

    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let target = data
            .messages
            .iter()
            .find(|m| {
                m.id == message_id
                    && data
                        .participants
                        .iter()
                        .any(|p| p.thread_id == m.thread_id && p.user_id == actor.id)
            })
            .cloned()
            .ok_or_else(|| ApiError::not_found("메시지를 찾을 수 없어요."))?;

        let Some(reported_user_id) = target.sender_id.clone() else {
            return Err(ApiError::forbidden("본인이 보낸 메시지는 신고할 수 없어요."));
        };
        if reported_user_id == actor.id {
            return Err(ApiError::forbidden("본인이 보낸 메시지는 신고할 수 없어요."));
        }
        if data
            .reports
            .iter()
            .any(|r| r.reporter_id == actor.id && r.message_id == message_id)
        {
            return Err(conflict_msg("이미 신고한 메시지예요."));
        }

        let min_ts = target.created_at_ms.saturating_sub(EVIDENCE_WINDOW_MS);
        let max_ts = target.created_at_ms.saturating_add(EVIDENCE_WINDOW_MS);
        let mut before: Vec<&MemberMessageRecord> = data
            .messages
            .iter()
            .filter(|m| {
                m.thread_id == target.thread_id
                    && m.created_at_ms >= min_ts
                    && (m.created_at_ms, m.id.as_str()) < (target.created_at_ms, target.id.as_str())
            })
            .collect();
        before.sort_by(|a, b| {
            b.created_at_ms
                .cmp(&a.created_at_ms)
                .then_with(|| b.id.cmp(&a.id))
        });
        before.truncate(10);
        before.reverse();

        let mut after: Vec<&MemberMessageRecord> = data
            .messages
            .iter()
            .filter(|m| {
                m.thread_id == target.thread_id
                    && m.created_at_ms <= max_ts
                    && (m.created_at_ms, m.id.as_str()) > (target.created_at_ms, target.id.as_str())
            })
            .collect();
        after.sort_by(|a, b| {
            a.created_at_ms
                .cmp(&b.created_at_ms)
                .then_with(|| a.id.cmp(&b.id))
        });
        after.truncate(10);

        let mut evidence_messages = Vec::with_capacity(before.len() + 1 + after.len());
        for m in before {
            evidence_messages.push(project_evidence_row(m));
        }
        evidence_messages.push(project_evidence_row(&target));
        for m in after {
            evidence_messages.push(project_evidence_row(m));
        }

        let report_id = random_uuid_v4();
        let snapshot = json!({
            "schemaVersion": 1,
            "capturedAt": format_iso8601_utc(now_ms),
            "threadId": target.thread_id,
            "targetMessageId": target.id,
            "messages": evidence_messages,
        });
        data.reports.push(MessageReportRecord {
            id: report_id.clone(),
            reporter_id: actor.id.clone(),
            reported_user_id,
            message_id,
            reason,
            details,
            evidence_snapshot: snapshot,
            status: "open".to_string(),
            created_at_ms: now_ms,
        });
        Ok(json!({ "id": report_id, "status": "open" }))
    })?;
    Ok(json_response(201, &val))
}

fn project_evidence_row(m: &MemberMessageRecord) -> Value {
    json!({
        "id": m.id,
        "senderId": m.sender_id,
        "type": m.msg_type,
        "body": m.body,
        "metadata": m.metadata,
        "createdAt": format_iso8601_utc(m.created_at_ms),
    })
}
