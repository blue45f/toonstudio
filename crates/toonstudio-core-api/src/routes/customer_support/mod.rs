#![forbid(unsafe_code)]
//! 고객센터(`/api/customer-support/*`, `/api/support/*`, `/api/admin/support/*`) 라우터 및 영속 원장.

mod ai_chat;
mod autofill;
mod chat_state;
mod kb;
mod pii_mask;
mod tickets;
mod tickets_ai;

#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use chat_state::ChatEphemeralState;
use tickets::{SupportAiAttemptRecord, SupportConversationRecord, SupportMessageRecord};

pub(super) fn resolve_pg_pool(state: &CoreState) -> Result<Option<&PgRwPool>, ApiError> {
    if state.uses_pg17_direct("customer-support") {
        Ok(state.pg_rw.as_deref())
    } else if state.config.is_pg17_domain_enabled("customer-support") {
        Err(database_unavailable_503("customer-support"))
    } else {
        Ok(None)
    }
}

const AI_CHAT_ROOT: &str = "/api/customer-support";
const SUPPORT_ROOT: &str = "/api/support";
const ADMIN_SUPPORT_ROOT: &str = "/api/admin/support";
const CACHE_CONTROL_NO_STORE: &str = "no-store, max-age=0";

const DEFAULT_PREMIUM_MODEL: &str = "claude-opus-5-5";
const DEFAULT_CLAUDE_CHAT_MODEL: &str = "claude-sonnet-5-5";

#[derive(Default, Serialize, Deserialize)]
pub(super) struct CustomerSupportLedger {
    #[serde(default)]
    conversations: Vec<SupportConversationRecord>,
    #[serde(default)]
    messages: Vec<SupportMessageRecord>,
    #[serde(default)]
    ai_attempts: Vec<SupportAiAttemptRecord>,
    #[serde(default)]
    next_sequence: u64,
    #[serde(skip)]
    chat: ChatEphemeralState,
}

impl Ledger for CustomerSupportLedger {
    const NAME: &'static str = "customer_support";

    fn valid(&self) -> bool {
        let mut conv_ids = HashSet::new();
        for conv in &self.conversations {
            if !is_valid_uuid(&conv.id)
                || conv.owner_id.trim().is_empty()
                || conv.subject.trim().is_empty()
                || conv.subject.chars().count() > 120
                || !matches!(conv.status.as_str(), "ai" | "waiting" | "open" | "closed")
                || !conv_ids.insert(conv.id.as_str())
            {
                return false;
            }
        }
        let mut client_keys = HashSet::new();
        for msg in &self.messages {
            if msg.id.is_empty()
                || !conv_ids.contains(msg.conversation_id.as_str())
                || !matches!(msg.role.as_str(), "user" | "assistant" | "admin")
                || msg.content.is_empty()
                || msg.content.chars().count() > 4_000
            {
                return false;
            }
            if let Some(cid) = msg.client_message_id.as_deref() {
                if !client_keys.insert((msg.conversation_id.as_str(), cid)) {
                    return false;
                }
            }
        }
        self.ai_attempts
            .iter()
            .all(|a| !a.id.is_empty() && !a.conversation_id.is_empty() && !a.owner_id.is_empty())
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    matches_prefix(path, AI_CHAT_ROOT)
        || matches_prefix(path, SUPPORT_ROOT)
        || matches_prefix(path, ADMIN_SUPPORT_ROOT)
}

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix || path.strip_prefix(prefix).is_some_and(|r| r.starts_with('/'))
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

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let (lower, orig) = route_segments(req);

    match (&req.method, lower.as_slice()) {
        (HttpMethod::Post, ["api", "customer-support", "ai-chat"]) => {
            ai_chat::handle_ai_chat(state, ledger, req, ctx, peer).map(Some)
        }
        (HttpMethod::Post, ["api", "customer-support", "ai-chat", "autofill-ticket"]) => {
            autofill::handle_autofill_ticket(state, ledger, req, ctx, peer).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "support", "status"]) => {
            tickets::handle_status(ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "support", "conversations"]) => {
            tickets::handle_list(state, ledger, req, ctx, false).map(Some)
        }
        (HttpMethod::Post, ["api", "support", "conversations"]) => {
            tickets::handle_create(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "support", "conversations", _]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            tickets::handle_detail(state, ledger, ctx, id, false).map(Some)
        }
        (HttpMethod::Post, ["api", "support", "conversations", _, "messages"]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            tickets::handle_send(state, ledger, req, ctx, id, false).map(Some)
        }
        (HttpMethod::Post, ["api", "support", "conversations", _, "retry"]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            tickets::handle_retry(state, ledger, ctx, id).map(Some)
        }
        (HttpMethod::Post, ["api", "support", "conversations", _, "escalate"]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            tickets::handle_user_status(state, ledger, ctx, id, "waiting").map(Some)
        }
        (HttpMethod::Post, ["api", "support", "conversations", _, "close"]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            tickets::handle_user_status(state, ledger, ctx, id, "closed").map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "support", "ai-status"]) => {
            tickets::handle_admin_ai_status(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "support", "conversations"]) => {
            tickets::handle_list(state, ledger, req, ctx, true).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "support", "conversations", _]) => {
            let id = orig.get(4).copied().unwrap_or(lower[4]);
            tickets::handle_detail(state, ledger, ctx, id, true).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "support", "conversations", _, "messages"]) => {
            let id = orig.get(4).copied().unwrap_or(lower[4]);
            tickets::handle_send(state, ledger, req, ctx, id, true).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "support", "conversations", _, "status"]) => {
            let id = orig.get(4).copied().unwrap_or(lower[4]);
            tickets::handle_admin_status(state, ledger, req, ctx, id).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_NO_STORE);
    res
}

pub(super) fn parse_json_object(
    req: &HttpRequest,
    err_msg: &str,
) -> Result<Map<String, Value>, ApiError> {
    let parsed: Value =
        serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request(err_msg))?;
    match parsed {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request(err_msg)),
    }
}

pub(super) fn is_valid_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return false;
            }
        } else if !b.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

pub(super) fn require_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

pub(super) fn require_operator<'a>(
    state: &CoreState,
    ctx: &'a RequestContext,
) -> Result<&'a str, ApiError> {
    let user_id = require_user_id(ctx)?;
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))?;
    if !actor.staff() {
        return Err(ApiError::forbidden("운영자 권한이 필요해요."));
    }
    Ok(user_id)
}

pub(super) struct FreeChatSummary {
    pub active_cloud_count: usize,
    pub configured_cloud_count: usize,
    pub blocked_cloud_count: usize,
    pub local_fallback_ready: bool,
}

pub(super) fn free_chat_summary(state: &CoreState) -> FreeChatSummary {
    let configured = state
        .ai
        .gateway
        .as_deref()
        .map(|g| {
            g.providers
                .iter()
                .filter(|p| p.id.is_free_pool() && p.configured)
                .count()
        })
        .unwrap_or(0);
    FreeChatSummary {
        active_cloud_count: configured,
        configured_cloud_count: configured,
        blocked_cloud_count: 0,
        local_fallback_ready: true,
    }
}

pub(super) struct PremiumLimits {
    pub user_daily_requests: u64,
    pub global_daily_requests: u64,
    pub global_daily_tokens: u64,
    pub user_monthly_requests: u64,
    pub global_monthly_requests: u64,
    pub global_monthly_tokens: u64,
}

pub(super) struct PremiumConfig {
    pub configured: bool,
    pub automatic: bool,
    pub model: String,
    pub limits: PremiumLimits,
    pub workspace_id: Option<String>,
}

fn env_trimmed(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn bounded_limit(key: &str, fallback: u64, maximum: u64) -> u64 {
    env_trimmed(key)
        .and_then(|s| s.parse::<u64>().ok())
        .map(|v| v.min(maximum))
        .unwrap_or(fallback)
}

fn is_premium_model_id(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("claude-") else {
        return false;
    };
    let bytes = rest.as_bytes();
    (2..=79).contains(&bytes.len())
        && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-'))
}

fn is_valid_workspace_id(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("wrkspc_") else {
        return false;
    };
    (6..=64).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub(super) fn resolve_anthropic_api_key() -> String {
    env_trimmed("STUDIO_AI_ANTHROPIC_API_KEY")
        .or_else(|| env_trimmed("ANTHROPIC_API_KEY"))
        .or_else(|| env_trimmed("CLAUDE_API_KEY"))
        .unwrap_or_default()
}

pub(super) fn resolve_claude_chat_model() -> String {
    let requested = env_trimmed("STUDIO_AI_ANTHROPIC_MODEL")
        .or_else(|| env_trimmed("ANTHROPIC_MODEL"))
        .or_else(|| env_trimmed("CLAUDE_MODEL"))
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if is_premium_model_id(&requested) {
        requested
    } else {
        DEFAULT_CLAUDE_CHAT_MODEL.to_string()
    }
}

pub(super) fn resolve_premium_config() -> PremiumConfig {
    let configured = !resolve_anthropic_api_key().is_empty();
    let auto_disabled = env_trimmed("STUDIO_AI_PREMIUM_AUTO")
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
        == Some("false");
    let requested = env_trimmed("STUDIO_AI_ANTHROPIC_MODEL")
        .or_else(|| env_trimmed("ANTHROPIC_MODEL"))
        .or_else(|| env_trimmed("CLAUDE_MODEL"))
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let model = if is_premium_model_id(&requested) {
        requested
    } else {
        DEFAULT_PREMIUM_MODEL.to_string()
    };
    let workspace_id =
        env_trimmed("STUDIO_AI_ANTHROPIC_WORKSPACE_ID").filter(|w| is_valid_workspace_id(w));
    PremiumConfig {
        configured,
        automatic: configured && !auto_disabled,
        model,
        limits: PremiumLimits {
            user_daily_requests: bounded_limit("STUDIO_AI_PREMIUM_USER_DAILY_REQUEST_LIMIT", 30, 10_000),
            global_daily_requests: bounded_limit("STUDIO_AI_PREMIUM_GLOBAL_DAILY_REQUEST_LIMIT", 400, 1_000_000),
            global_daily_tokens: bounded_limit("STUDIO_AI_PREMIUM_GLOBAL_DAILY_TOKEN_LIMIT", 3_000_000, 1_000_000_000),
            user_monthly_requests: bounded_limit("STUDIO_AI_PREMIUM_USER_MONTHLY_REQUEST_LIMIT", 300, 100_000),
            global_monthly_requests: bounded_limit("STUDIO_AI_PREMIUM_GLOBAL_MONTHLY_REQUEST_LIMIT", 4_000, 10_000_000),
            global_monthly_tokens: bounded_limit("STUDIO_AI_PREMIUM_GLOBAL_MONTHLY_TOKEN_LIMIT", 30_000_000, 10_000_000_000),
        },
        workspace_id,
    }
}

pub(super) fn ai_status_from_env() -> (bool, &'static str) {
    let premium = resolve_premium_config();
    let support_disabled = env_trimmed("CUSTOMER_SUPPORT_AI_ENABLED")
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
        == Some("false");
    let auto_disabled = env_trimmed("STUDIO_AI_PREMIUM_AUTO")
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
        == Some("false");
    let lim = &premium.limits;
    if support_disabled
        || auto_disabled
        || lim.user_daily_requests == 0
        || lim.global_daily_requests == 0
        || lim.global_daily_tokens == 0
        || lim.user_monthly_requests == 0
        || lim.global_monthly_requests == 0
        || lim.global_monthly_tokens == 0
    {
        return (false, "disabled");
    }
    if premium.configured {
        (true, "configured")
    } else {
        (false, "missing_key")
    }
}

pub(super) fn free_fallback_enabled() -> bool {
    env_trimmed("CUSTOMER_SUPPORT_AI_FREE_FALLBACK_ENABLED")
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
        != Some("false")
}
