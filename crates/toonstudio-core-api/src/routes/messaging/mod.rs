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
use crate::pg_rw::{messaging as pg_msg, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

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

enum MsgRoute<'a> {
    ListThreads,
    GetThread(&'a str),
    CreateRequest,
    AcceptRequest(&'a str),
    DeclineRequest(&'a str),
    SendMessage(&'a str),
    MarkRead(&'a str),
    ArchiveThread(&'a str),
    MuteThread(&'a str),
    UnreadCount,
    GetPreferences,
    UpdatePreferences,
    ListBlocks,
    BlockUser(&'a str),
    UnblockUser(&'a str),
    ReportMessage(&'a str),
}

pub(super) fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    segs.next().is_some_and(|s| s.eq_ignore_ascii_case("api"))
        && segs
            .next()
            .is_some_and(|s| s.eq_ignore_ascii_case("messages"))
}

fn parse_route<'a>(
    method: &HttpMethod,
    lower: &[&'a str],
    orig: &[&'a str],
) -> Option<MsgRoute<'a>> {
    let id_at = |idx: usize| orig.get(idx).copied().unwrap_or(lower[idx]);
    match (method, lower) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "threads"]) => {
            Some(MsgRoute::ListThreads)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "threads", _]) => {
            Some(MsgRoute::GetThread(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "requests"]) => Some(MsgRoute::CreateRequest),
        (HttpMethod::Post, ["api", "messages", "requests", _, "accept"]) => {
            Some(MsgRoute::AcceptRequest(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "requests", _, "decline"]) => {
            Some(MsgRoute::DeclineRequest(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "messages"]) => {
            Some(MsgRoute::SendMessage(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "read"]) => {
            Some(MsgRoute::MarkRead(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "archive"]) => {
            Some(MsgRoute::ArchiveThread(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", "threads", _, "mute"]) => {
            Some(MsgRoute::MuteThread(id_at(3)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "unread-count"]) => {
            Some(MsgRoute::UnreadCount)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "preferences"]) => {
            Some(MsgRoute::GetPreferences)
        }
        (HttpMethod::Patch, ["api", "messages", "preferences"]) => {
            Some(MsgRoute::UpdatePreferences)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "messages", "blocks"]) => {
            Some(MsgRoute::ListBlocks)
        }
        (HttpMethod::Post, ["api", "messages", "blocks", _]) => Some(MsgRoute::BlockUser(id_at(3))),
        (HttpMethod::Delete, ["api", "messages", "blocks", _]) => {
            Some(MsgRoute::UnblockUser(id_at(3)))
        }
        (HttpMethod::Post, ["api", "messages", _, "report"]) => {
            Some(MsgRoute::ReportMessage(id_at(2)))
        }
        _ => None,
    }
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
    let Some(route) = parse_route(&req.method, lower.as_slice(), orig.as_slice()) else {
        return Ok(None);
    };
    if state.config.is_pg17_domain_enabled("messaging") {
        let pool = state
            .pg_rw
            .as_deref()
            .ok_or_else(|| private_no_store_err(database_unavailable_503("messaging")))?;
        return dispatch_pg17(pool, route, req, ctx).map(Some);
    }
    match route {
        MsgRoute::ListThreads => threads::handle_list_threads(state, ledger, req, ctx),
        MsgRoute::GetThread(tid) => threads::handle_get_thread(state, ledger, req, ctx, tid),
        MsgRoute::CreateRequest => requests::handle_create_request(state, ledger, req, ctx),
        MsgRoute::AcceptRequest(tid) => requests::handle_accept_request(state, ledger, ctx, tid),
        MsgRoute::DeclineRequest(tid) => requests::handle_decline_request(state, ledger, ctx, tid),
        MsgRoute::SendMessage(tid) => requests::handle_send_message(state, ledger, req, ctx, tid),
        MsgRoute::MarkRead(tid) => threads::handle_mark_read(state, ledger, req, ctx, tid),
        MsgRoute::ArchiveThread(tid) => {
            threads::handle_archive_thread(state, ledger, req, ctx, tid)
        }
        MsgRoute::MuteThread(tid) => threads::handle_mute_thread(state, ledger, req, ctx, tid),
        MsgRoute::UnreadCount => threads::handle_unread_count(state, ledger, ctx),
        MsgRoute::GetPreferences => moderation::handle_get_preferences(state, ledger, ctx),
        MsgRoute::UpdatePreferences => {
            moderation::handle_update_preferences(state, ledger, req, ctx)
        }
        MsgRoute::ListBlocks => moderation::handle_list_blocks(state, ledger, ctx),
        MsgRoute::BlockUser(uid) => moderation::handle_block_user(state, ledger, ctx, uid),
        MsgRoute::UnblockUser(uid) => moderation::handle_unblock_user(state, ledger, ctx, uid),
        MsgRoute::ReportMessage(mid) => {
            moderation::handle_report_message(state, ledger, req, ctx, mid)
        }
    }
    .map(Some)
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn map_pg_err(err: pg_msg::MessagingPgError) -> ApiError {
    private_no_store_err(err.to_api_error())
}

fn bad_pg_request() -> ApiError {
    private_no_store_err(ApiError::bad_request("메시지 요청 내용을 확인해 주세요."))
}

fn parse_query_usize(raw: &str, min: usize, max: usize) -> Result<usize, ApiError> {
    let n = raw.trim().parse::<i64>().map_err(|_| bad_pg_request())?;
    let (lo, hi) = (i64::try_from(min).unwrap_or(0), i64::try_from(max).unwrap_or(i64::MAX));
    if !(lo..=hi).contains(&n) {
        return Err(bad_pg_request());
    }
    Ok(n as usize)
}

fn optional_str_field(obj: &Map<String, Value>, key: &str) -> Result<Option<String>, ApiError> {
    match obj.get(key) {
        None => Ok(None),
        Some(v) => v.as_str().map(str::to_string).ok_or_else(bad_pg_request).map(Some),
    }
}

fn optional_bool_field(obj: &Map<String, Value>, key: &str) -> Result<Option<bool>, ApiError> {
    match obj.get(key) {
        None => Ok(None),
        Some(v) => v.as_bool().ok_or_else(bad_pg_request).map(Some),
    }
}

fn check_allowed_query(req: &HttpRequest, allowed: &[&str]) -> Result<(), ApiError> {
    for (k, vals) in &req.query {
        if !allowed.contains(&k.as_str()) || vals.len() > 1 {
            return Err(bad_pg_request());
        }
    }
    Ok(())
}

fn dispatch_pg17(
    pool: &PgRwPool,
    route: MsgRoute<'_>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = directory::require_auth_user_id(ctx).map_err(private_no_store_err)?;
    let (status, val) = match route {
        MsgRoute::ListThreads => {
            check_allowed_query(req, &["tab", "limit", "offset"])?;
            let tab = match req.query_first("tab") {
                None => pg_msg::ThreadListTab::Active,
                Some(raw) => pg_msg::parse_thread_tab(raw).map_err(map_pg_err)?,
            };
            let limit = match req.query_first("limit") {
                None => pg_msg::DEFAULT_THREAD_LIST_LIMIT,
                Some(raw) => parse_query_usize(raw, 1, pg_msg::MAX_THREAD_LIST_LIMIT)?,
            };
            let offset = match req.query_first("offset") {
                None => 0,
                Some(raw) => parse_query_usize(raw, 0, pg_msg::MAX_THREAD_LIST_OFFSET)?,
            };
            let q = pg_msg::ListThreadsQuery { tab, limit, offset };
            (200, pg_msg::list_threads(pool, actor, &q).map_err(map_pg_err)?)
        }
        MsgRoute::GetThread(tid) => {
            check_allowed_query(req, &["before", "limit"])?;
            let before = req.query_first("before").map(str::to_string);
            let limit = match req.query_first("limit") {
                None => pg_msg::DEFAULT_THREAD_DETAIL_LIMIT,
                Some(raw) => parse_query_usize(raw, 1, pg_msg::MAX_THREAD_DETAIL_LIMIT)?,
            };
            let q = pg_msg::GetThreadQuery { before, limit };
            (200, pg_msg::get_thread(pool, actor, tid, &q).map_err(map_pg_err)?)
        }
        MsgRoute::CreateRequest => {
            let obj = parse_json_object_or_empty(req, false).map_err(private_no_store_err)?;
            if obj.keys().any(|k| {
                !matches!(
                    k.as_str(),
                    "recipientId" | "category" | "text" | "contextType" | "contextId" | "contextLabel"
                )
            }) {
                return Err(bad_pg_request());
            }
            let input = pg_msg::CreateRequestInput {
                recipient_id: obj.get("recipientId").and_then(Value::as_str).ok_or_else(bad_pg_request)?.to_string(),
                category: match obj.get("category") {
                    None => pg_msg::RequestCategory::General,
                    Some(v) => pg_msg::parse_request_category(v.as_str().ok_or_else(bad_pg_request)?).map_err(map_pg_err)?,
                },
                text: obj.get("text").and_then(Value::as_str).ok_or_else(bad_pg_request)?.to_string(),
                context_type: match obj.get("contextType") {
                    None => pg_msg::ContextType::Profile,
                    Some(v) => pg_msg::parse_context_type(v.as_str().ok_or_else(bad_pg_request)?).map_err(map_pg_err)?,
                },
                context_id: optional_str_field(&obj, "contextId")?,
                context_label: optional_str_field(&obj, "contextLabel")?,
            };
            (201, pg_msg::create_request(pool, actor, &input).map_err(map_pg_err)?)
        }
        MsgRoute::AcceptRequest(tid) => {
            (200, pg_msg::accept_request(pool, actor, tid).map_err(map_pg_err)?)
        }
        MsgRoute::DeclineRequest(tid) => {
            (200, pg_msg::decline_request(pool, actor, tid).map_err(map_pg_err)?)
        }
        MsgRoute::SendMessage(tid) => {
            let obj = parse_json_object_or_empty(req, false).map_err(private_no_store_err)?;
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "text" | "type" | "contextId" | "contextLabel"))
            {
                return Err(bad_pg_request());
            }
            let input = pg_msg::SendMessageInput {
                text: obj.get("text").and_then(Value::as_str).ok_or_else(bad_pg_request)?.to_string(),
                msg_type: match obj.get("type") {
                    None => pg_msg::MessageKind::Text,
                    Some(v) => pg_msg::parse_message_kind(v.as_str().ok_or_else(bad_pg_request)?).map_err(map_pg_err)?,
                },
                context_id: optional_str_field(&obj, "contextId")?,
                context_label: optional_str_field(&obj, "contextLabel")?,
            };
            (201, pg_msg::send_message(pool, actor, tid, &input).map_err(map_pg_err)?)
        }
        MsgRoute::MarkRead(tid) => {
            let obj = parse_json_object_or_empty(req, true).map_err(private_no_store_err)?;
            if obj.keys().any(|k| k != "messageId") {
                return Err(bad_pg_request());
            }
            let message_id = optional_str_field(&obj, "messageId")?;
            (200, pg_msg::mark_read(pool, actor, tid, message_id.as_deref()).map_err(map_pg_err)?)
        }
        MsgRoute::ArchiveThread(tid) => {
            let obj = parse_json_object_or_empty(req, true).map_err(private_no_store_err)?;
            if obj.keys().any(|k| k != "archived") {
                return Err(bad_pg_request());
            }
            let archived = optional_bool_field(&obj, "archived")?.unwrap_or(true);
            (200, pg_msg::archive_thread(pool, actor, tid, archived).map_err(map_pg_err)?)
        }
        MsgRoute::MuteThread(tid) => {
            let obj = parse_json_object_or_empty(req, false).map_err(private_no_store_err)?;
            if obj.len() != 1 || !obj.contains_key("until") {
                return Err(bad_pg_request());
            }
            let until = match obj.get("until") {
                Some(Value::Null) => None,
                Some(Value::String(raw)) => Some(raw.as_str()),
                _ => return Err(bad_pg_request()),
            };
            (200, pg_msg::mute_thread(pool, actor, tid, until).map_err(map_pg_err)?)
        }
        MsgRoute::UnreadCount => (200, pg_msg::unread_count(pool, actor).map_err(map_pg_err)?),
        MsgRoute::GetPreferences => {
            (200, pg_msg::get_preferences(pool, actor).map_err(map_pg_err)?)
        }
        MsgRoute::UpdatePreferences => {
            let obj = parse_json_object_or_empty(req, false).map_err(private_no_store_err)?;
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "receiveFrom" | "emailNotification" | "readReceipt"))
            {
                return Err(bad_pg_request());
            }
            let input = pg_msg::UpdatePreferencesInput {
                receive_from: match obj.get("receiveFrom") {
                    None => None,
                    Some(v) => Some(pg_msg::parse_receive_from(v.as_str().ok_or_else(bad_pg_request)?).map_err(map_pg_err)?),
                },
                email_notification: optional_bool_field(&obj, "emailNotification")?,
                read_receipt: optional_bool_field(&obj, "readReceipt")?,
            };
            (200, pg_msg::update_preferences(pool, actor, &input).map_err(map_pg_err)?)
        }
        MsgRoute::ListBlocks => (200, pg_msg::list_blocks(pool, actor).map_err(map_pg_err)?),
        MsgRoute::BlockUser(uid) => {
            (200, pg_msg::block_user(pool, actor, uid).map_err(map_pg_err)?)
        }
        MsgRoute::UnblockUser(uid) => {
            (200, pg_msg::unblock_user(pool, actor, uid).map_err(map_pg_err)?)
        }
        MsgRoute::ReportMessage(mid) => {
            let obj = parse_json_object_or_empty(req, false).map_err(private_no_store_err)?;
            if obj.keys().any(|k| !matches!(k.as_str(), "reason" | "details")) {
                return Err(bad_pg_request());
            }
            let reason = obj.get("reason").and_then(Value::as_str).ok_or_else(bad_pg_request)?;
            let input = pg_msg::ReportMessageInput {
                reason: pg_msg::parse_report_reason(reason).map_err(map_pg_err)?,
                details: optional_str_field(&obj, "details")?.unwrap_or_default(),
            };
            (201, pg_msg::report_message(pool, actor, mid, &input).map_err(map_pg_err)?)
        }
    };
    Ok(json_response(status, &val))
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
