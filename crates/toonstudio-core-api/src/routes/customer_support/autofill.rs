#![forbid(unsafe_code)]
//! 1:1 무료 AI 고객센터 티켓 자동 채우기(`/api/customer-support/ai-chat/autofill-ticket`).

use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::json;

use super::chat_state::{
    normalize_current_path, parse_history_list, parse_opt_trimmed, session_owner_key,
    HistoryInputItem,
};
use super::kb::{classify_support_topic, kb_entry, urgency_label_ko};
use super::pii_mask::mask_sensitive_support_text;
use super::{no_store_json, parse_json_object, CustomerSupportLedger};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

struct ParsedAutofillRequest {
    session_id: Option<String>,
    one_line_issue: Option<String>,
    messages: Option<Vec<HistoryInputItem>>,
    current_path: Option<String>,
}

fn parse_autofill_request(req: &HttpRequest) -> Result<ParsedAutofillRequest, ApiError> {
    let err = "담당자 문의 자동 채우기 입력을 확인해 주세요.";
    let obj = parse_json_object(req, err)?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "sessionId" | "oneLineIssue" | "messages" | "currentPath"
        )
    }) {
        return Err(ApiError::bad_request(err));
    }
    let session_id = parse_opt_trimmed(&obj, "sessionId", 8, 80, err)?;
    let one_line_issue = parse_opt_trimmed(&obj, "oneLineIssue", 0, 200, err)?;
    let messages = match obj.get("messages") {
        None => None,
        Some(v) => Some(parse_history_list(v, 24, err)?),
    };
    let current_path = parse_opt_trimmed(&obj, "currentPath", 0, 200, err)?;
    Ok(ParsedAutofillRequest {
        session_id,
        one_line_issue,
        messages,
        current_path,
    })
}

pub(super) fn handle_autofill_ticket(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let data = parse_autofill_request(req)?;
    let user_id = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|s| !s.trim().is_empty());
    let client_ip = resolve_rate_limit_client_ip(req, peer, &state.config);
    let now_ms = unix_timestamp_ms();

    let owner_key = session_owner_key(user_id, client_ip.as_deref());
    let (stored_session_id, stored_last_topic, stored_turns, foreign_session) = {
        let mut guard = ledger
            .lock()
            .map_err(|_| database_unavailable_503("customer_support"))?;
        guard
            .chat
            .enforce_rate_limit(user_id, client_ip.as_deref(), now_ms)?;
        guard.chat.prune_sessions(now_ms);
        let foreign = data
            .session_id
            .as_deref()
            .is_some_and(|id| guard.chat.session_owned_by_other(id, &owner_key));
        let (sid, topic, turns) = guard
            .chat
            .snapshot_session(data.session_id.as_deref(), &owner_key);
        (sid, topic, turns, foreign)
    };

    let mut raw_user_messages = Vec::new();
    let mut masked_kinds = Vec::new();
    let mut seen_kinds = HashSet::new();
    let mut pii_masked = false;

    let mut sanitize = |text: &str| -> String {
        let res = mask_sensitive_support_text(text.trim());
        if res.pii_masked {
            pii_masked = true;
            for kind in res.masked_kinds {
                if seen_kinds.insert(kind.clone()) {
                    masked_kinds.push(kind);
                }
            }
        }
        res.masked
    };

    let use_req_msgs = data.messages.as_ref().is_some_and(|m| !m.is_empty());
    if use_req_msgs {
        for turn in data.messages.as_deref().unwrap_or(&[]) {
            if turn.role == "user" {
                let clean = sanitize(&turn.content);
                if !clean.is_empty() {
                    raw_user_messages.push(clean);
                }
            }
        }
    } else {
        for turn in &stored_turns {
            if turn.role == "user" {
                let clean = sanitize(&turn.content);
                if !clean.is_empty() {
                    raw_user_messages.push(clean);
                }
            }
        }
    }

    let explicit_line = data
        .one_line_issue
        .as_deref()
        .map(&mut sanitize)
        .unwrap_or_default();
    let derived_line = if !explicit_line.is_empty() {
        explicit_line.clone()
    } else {
        raw_user_messages
            .last()
            .map(|s| s.chars().take(120).collect())
            .unwrap_or_default()
    };
    if derived_line.is_empty() {
        return Err(ApiError::bad_request(
            "문의 한 줄을 입력하거나 진행 중인 상담 대화를 전달해 주세요.",
        ));
    }

    let mut combined_parts = Vec::new();
    if !explicit_line.is_empty() {
        combined_parts.push(explicit_line);
    }
    combined_parts.extend(raw_user_messages.iter().cloned());
    let combined = combined_parts.join("\n");
    let classification = classify_support_topic(&combined, stored_last_topic);
    let kb = kb_entry(classification.topic_id);
    let safe_path = normalize_current_path(data.current_path.as_deref());

    let mut summary_lines = vec![
        format!("[문의 한 줄] {derived_line}"),
        format!(
            "[AI 자동 분류] {} · 긴급도: {}",
            kb.label_ko,
            urgency_label_ko(classification.urgency)
        ),
    ];
    if let Some(path) = safe_path {
        summary_lines.push(format!("[발생 화면] {path}"));
    }
    if !raw_user_messages.is_empty() {
        let start = raw_user_messages.len().saturating_sub(4);
        let listed = raw_user_messages[start..]
            .iter()
            .enumerate()
            .map(|(idx, line)| format!("{}. {}", idx + 1, line))
            .collect::<Vec<_>>()
            .join("\n");
        summary_lines.push(format!("[상담 질문 기록]\n{listed}"));
    }
    let checklist_lines = kb
        .diagnostic_checklist
        .iter()
        .map(|item| format!("- [ ] {item}"))
        .collect::<Vec<_>>()
        .join("\n");
    summary_lines.push(format!("[AI 사전 안내 체크]\n{checklist_lines}"));

    Ok(no_store_json(
        201,
        &json!({
            "sessionId": stored_session_id.or_else(|| (!foreign_session).then_some(data.session_id).flatten()),
            "oneLineIssue": derived_line,
            "requiredFieldCount": 1,
            "requiredFieldLabelKo": "문의 한 줄",
            "category": kb.topic_id.as_str(),
            "categoryLabelKo": kb.label_ko,
            "creatorSupportCategory": kb.creator_support_category,
            "urgency": classification.urgency,
            "urgencyLabelKo": urgency_label_ko(classification.urgency),
            "summary": summary_lines.join("\n\n"),
            "diagnosticChecklist": kb.diagnostic_checklist,
            "actionLinks": kb.action_links,
            "piiMasked": pii_masked,
            "maskedKinds": masked_kinds,
            "costKrw": 0,
            "paidBillingBlocked": true,
        }),
    ))
}
