#![forbid(unsafe_code)]
//! 회원 1:1 메시지(`/api/messages/*`) 라우터, 영속 원장(`MessagingLedger`) 및 공통 검증 유틸리티.

mod directory;
mod moderation;
mod requests;
mod threads;

#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const ROOT_PATH: &str = "/api/messages";
const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MessageThreadRecord {
    pub id: String,
    pub dm_key: String,
    pub member_a_id: String,
    pub member_b_id: String,
    pub created_by: String,
    pub request_recipient_id: String,
    pub state: String,
    pub request_category: String,
    pub context_type: String,
    #[serde(default)]
    pub context_id: Option<String>,
    pub context_label: String,
    #[serde(default)]
    pub accepted_at_ms: Option<u64>,
    #[serde(default)]
    pub declined_at_ms: Option<u64>,
    pub last_message_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MessageParticipantRecord {
    pub thread_id: String,
    pub user_id: String,
    #[serde(default)]
    pub last_read_message_id: Option<String>,
    #[serde(default)]
    pub last_read_at_ms: Option<u64>,
    #[serde(default)]
    pub archived_at_ms: Option<u64>,
    #[serde(default)]
    pub muted_until_ms: Option<u64>,
    pub joined_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MemberMessageRecord {
    pub id: String,
    pub thread_id: String,
    #[serde(default)]
    pub sender_id: Option<String>,
    pub msg_type: String,
    pub body: String,
    #[serde(default)]
    pub metadata: Value,
    pub created_at_ms: u64,
    #[serde(default)]
    pub deleted_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MessagePreferenceRecord {
    pub receive_from: String,
    pub email_notification: bool,
    pub read_receipt: bool,
    #[serde(default)]
    pub updated_at_ms: Option<u64>,
}

impl Default for MessagePreferenceRecord {
    fn default() -> Self {
        Self {
            receive_from: "everyone".to_string(),
            email_notification: false,
            read_receipt: true,
            updated_at_ms: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MessageBlockRecord {
    pub blocker_id: String,
    pub blocked_user_id: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MessageReportRecord {
    pub id: String,
    pub reporter_id: String,
    pub reported_user_id: String,
    pub message_id: String,
    pub reason: String,
    pub details: String,
    pub evidence_snapshot: Value,
    pub status: String,
    pub created_at_ms: u64,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct MessagingLedger {
    #[serde(default)]
    pub threads: Vec<MessageThreadRecord>,
    #[serde(default)]
    pub participants: Vec<MessageParticipantRecord>,
    #[serde(default)]
    pub messages: Vec<MemberMessageRecord>,
    #[serde(default)]
    pub preferences: BTreeMap<String, MessagePreferenceRecord>,
    #[serde(default)]
    pub blocks: Vec<MessageBlockRecord>,
    #[serde(default)]
    pub reports: Vec<MessageReportRecord>,
}

impl Ledger for MessagingLedger {
    const NAME: &'static str = "member_messaging";

    fn valid(&self) -> bool {
        let mut thread_ids = HashSet::new();
        let mut dm_keys = HashSet::new();
        for t in &self.threads {
            if t.id.is_empty()
                || t.dm_key.len() != 64
                || !thread_ids.insert(t.id.as_str())
                || !dm_keys.insert(t.dm_key.as_str())
                || !matches!(t.state.as_str(), "pending" | "active" | "declined" | "closed")
                || !matches!(
                    t.request_category.as_str(),
                    "feedback" | "collaboration" | "business" | "general"
                )
                || !matches!(
                    t.context_type.as_str(),
                    "profile" | "work" | "project" | "general"
                )
            {
                return false;
            }
        }
        let mut part_keys = HashSet::new();
        for p in &self.participants {
            if !thread_ids.contains(p.thread_id.as_str())
                || p.user_id.is_empty()
                || !part_keys.insert((p.thread_id.as_str(), p.user_id.as_str()))
            {
                return false;
            }
        }
        let mut msg_ids = HashSet::new();
        for m in &self.messages {
            if m.id.is_empty()
                || !thread_ids.contains(m.thread_id.as_str())
                || !msg_ids.insert(m.id.as_str())
                || !matches!(
                    m.msg_type.as_str(),
                    "text" | "work_card" | "project_card" | "system"
                )
            {
                return false;
            }
        }
        if !self.preferences.values().all(|pref| {
            matches!(
                pref.receive_from.as_str(),
                "everyone" | "followers" | "mutuals" | "nobody"
            )
        }) {
            return false;
        }
        let mut block_keys = HashSet::new();
        for b in &self.blocks {
            if b.blocker_id.is_empty()
                || b.blocked_user_id.is_empty()
                || b.blocker_id == b.blocked_user_id
                || !block_keys.insert((b.blocker_id.as_str(), b.blocked_user_id.as_str()))
            {
                return false;
            }
        }
        let mut report_keys = HashSet::new();
        self.reports.iter().all(|r| {
            !r.id.is_empty()
                && !r.reporter_id.is_empty()
                && !r.message_id.is_empty()
                && report_keys.insert((r.reporter_id.as_str(), r.message_id.as_str()))
        })
    }
}

pub(super) fn is_blocked_in_ledger(
    state: &CoreState,
    a: &str,
    b: &str,
) -> Result<bool, ApiError> {
    state.journal.run(state, &state.messaging, true, || {
        let guard = state
            .messaging
            .lock()
            .map_err(|_| database_unavailable_503(MessagingLedger::NAME))?;
        Ok(threads::is_blocked_between(&guard, a, b))
    })
}

fn route_segments(req: &HttpRequest) -> (Vec<&str>, Vec<&str>) {
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    (lower, orig)
}

pub(super) fn matches_path(path: &str) -> bool {
    path == ROOT_PATH
        || path
            .strip_prefix(ROOT_PATH)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<MessagingLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let (lower, orig) = route_segments(req);

    match (&req.method, lower.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "threads"]) => {
            threads::handle_list_threads(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "threads", _]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            threads::handle_get_thread(state, ledger, req, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "requests"]) => {
            requests::handle_create_request(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "requests", _, "accept"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            requests::handle_accept_request(state, ledger, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "requests", _, "decline"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            requests::handle_decline_request(state, ledger, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "messages"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            requests::handle_send_message(state, ledger, req, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "read"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            threads::handle_mark_read(state, ledger, req, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "archive"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            threads::handle_archive_thread(state, ledger, req, ctx, tid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "mute"]) => {
            let tid = orig.get(3).copied().unwrap_or(lower[3]);
            threads::handle_mute_thread(state, ledger, req, ctx, tid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "unread-count"]) => {
            threads::handle_unread_count(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "preferences"]) => {
            moderation::handle_get_preferences(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Patch, ["api", "messages", "preferences"]) => {
            moderation::handle_update_preferences(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "blocks"]) => {
            moderation::handle_list_blocks(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", "blocks", _]) => {
            let uid = orig.get(3).copied().unwrap_or(lower[3]);
            moderation::handle_block_user(state, ledger, ctx, uid).map(Some)
        }
        (HttpMethod::Delete, ["api", "messages", "blocks", _]) => {
            let uid = orig.get(3).copied().unwrap_or(lower[3]);
            moderation::handle_unblock_user(state, ledger, ctx, uid).map(Some)
        }
        (HttpMethod::Post, ["api", "messages", _, "report"]) => {
            let mid = orig.get(2).copied().unwrap_or(lower[2]);
            moderation::handle_report_message(state, ledger, req, ctx, mid).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn json_response(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE);
    res
}

pub(super) fn conflict_msg(message: &str) -> ApiError {
    ApiError::new(
        409,
        json!({
            "statusCode": 409,
            "error": "Conflict",
            "message": message,
        }),
    )
}

pub(super) fn rate_limit_error(reason: &str, retry_after_secs: u64) -> ApiError {
    ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "message": "메시지 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
            "retryAfterSeconds": retry_after_secs.max(1),
            "reason": reason,
        }),
    )
}

pub(super) fn seconds_until(oldest_ms: u64, window_ms: u64, now_ms: u64) -> u64 {
    oldest_ms
        .saturating_add(window_ms)
        .saturating_sub(now_ms)
        .div_ceil(1_000)
        .max(1)
}

pub(super) fn ordered_pair<'a>(a: &'a str, b: &'a str) -> (&'a str, &'a str) {
    if a < b {
        (a, b)
    } else {
        (b, a)
    }
}

pub(super) fn build_direct_message_key(first: &str, second: &str) -> String {
    let (a, b) = ordered_pair(first, second);
    let framed = format!(
        "{}:{}{}:{}",
        a.encode_utf16().count(),
        a,
        b.encode_utf16().count(),
        b
    );
    sha256_hex(framed.as_bytes())
}

pub(super) fn validate_id(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 160 {
        return Err(ApiError::bad_request("메시지 요청 내용을 확인해 주세요."));
    }
    Ok(trimmed.to_string())
}

pub(super) fn parse_json_object_or_empty(
    req: &HttpRequest,
    allow_empty: bool,
) -> Result<Map<String, Value>, ApiError> {
    if allow_empty && req.body.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("메시지 요청 내용을 확인해 주세요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request("메시지 요청 내용을 확인해 주세요.")),
    }
}

fn has_control_character(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = ch as u32;
        if cp == 0x0a {
            return false;
        }
        cp <= 31 || (127..=159).contains(&cp) || cp == 0x200b
    })
}

pub(super) fn normalize_text(raw: &str, max: usize) -> Result<String, ApiError> {
    if raw.chars().count() > max + 200 {
        return Err(ApiError::bad_request("메시지 요청 내용을 확인해 주세요."));
    }
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > max {
        return Err(ApiError::bad_request("메시지 요청 내용을 확인해 주세요."));
    }
    if has_control_character(trimmed) {
        return Err(ApiError::bad_request("메시지에 제어 문자를 사용할 수 없어요."));
    }
    Ok(trimmed.to_string())
}

/// Pure-Rust equivalent of `/\b(?:https?:\/\/|www\.)/iu`.
pub(super) fn contains_external_url(text: &str) -> bool {
    let bytes = text.as_bytes();
    for i in 0..bytes.len() {
        let prev_is_word = i > 0 && (bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_');
        if prev_is_word {
            continue;
        }
        let rest = &bytes[i..];
        if (rest.len() >= 7 && rest[..7].eq_ignore_ascii_case(b"http://"))
            || (rest.len() >= 8 && rest[..8].eq_ignore_ascii_case(b"https://"))
            || (rest.len() >= 4 && rest[..4].eq_ignore_ascii_case(b"www."))
        {
            return true;
        }
    }
    false
}
