#![forbid(unsafe_code)]
//! 1:1 무료 AI 고객센터 채팅의 인메모리 세션·속도제한·입력 파싱 상태.

use std::collections::{HashMap, VecDeque};

use serde::Serialize;
use serde_json::{json, Map, Value};

use super::kb::{SupportActionLink, SupportChatTopicId};
use super::PremiumLimits;
use crate::crypto::{utc_day_key, utc_month_key};
use crate::security_middleware::ApiError;

pub(super) const MAX_SESSIONS: usize = 400;
pub(super) const SESSION_TTL_MS: u64 = 30 * 60 * 1_000;
pub(super) const MAX_TURNS_PER_SESSION: usize = 24;
const MAX_RATE_BUCKETS: usize = 1_000;
const RATE_WINDOW_MS: u64 = 60_000;
const GUEST_MAX_PER_MIN: usize = 20;
const USER_MAX_PER_MIN: usize = 40;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SupportChatTurn {
    pub id: String,
    pub role: &'static str,
    pub content: String,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub topic_id: Option<SupportChatTopicId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub topic_label_ko: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps: Option<&'static [&'static str]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_links: Option<&'static [SupportActionLink]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub follow_up_prompts: Option<&'static [&'static str]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggest_escalation: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pii_masked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub masked_kinds: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<&'static str>,
}

#[derive(Debug, Clone)]
pub(super) struct StoredChatSession {
    pub session_id: String,
    pub owner_key: String,
    pub updated_at_ms: u64,
    pub last_topic_id: SupportChatTopicId,
    pub turns: Vec<SupportChatTurn>,
}

#[derive(Debug, Clone)]
struct ClaudeUsageEntry {
    reservation_id: u64,
    actor_key: String,
    tokens: u64,
    created_at_ms: u64,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct ClaudeBudgetReservation {
    id: u64,
}

pub(super) fn session_owner_key(user_id: Option<&str>, client_ip: Option<&str>) -> String {
    match user_id.map(str::trim).filter(|s| !s.is_empty()) {
        Some(uid) => format!("user:{uid}"),
        None => {
            let raw = client_ip
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("guest-local");
            let clipped: String = raw.chars().take(64).collect();
            format!("guest:{clipped}")
        }
    }
}

#[derive(Default)]
pub(super) struct ChatEphemeralState {
    pub sessions: HashMap<String, StoredChatSession>,
    pub session_order: VecDeque<String>,
    rate_buckets: HashMap<String, Vec<u64>>,
    rate_order: VecDeque<String>,
    claude_usage: Vec<ClaudeUsageEntry>,
    next_claude_reservation_id: u64,
}

impl ChatEphemeralState {
    pub(super) fn enforce_rate_limit(
        &mut self,
        user_id: Option<&str>,
        client_ip: Option<&str>,
        now_ms: u64,
    ) -> Result<(), ApiError> {
        let limit = if user_id.map(str::trim).is_some_and(|s| !s.is_empty()) {
            USER_MAX_PER_MIN
        } else {
            GUEST_MAX_PER_MIN
        };
        let key = session_owner_key(user_id, client_ip);
        if !self.rate_buckets.contains_key(&key) {
            while self.rate_buckets.len() >= MAX_RATE_BUCKETS {
                let Some(oldest) = self.rate_order.pop_front() else {
                    break;
                };
                self.rate_buckets.remove(&oldest);
            }
            self.rate_order.push_back(key.clone());
        }
        let bucket = self.rate_buckets.entry(key).or_default();
        bucket.retain(|&ts| now_ms.saturating_sub(ts) < RATE_WINDOW_MS);
        if bucket.len() >= limit {
            return Err(ApiError::new(
                429,
                json!({
                    "statusCode": 429,
                    "error": "Too Many Requests",
                    "code": "SUPPORT_CHAT_RATE_LIMITED",
                    "message": "잠시 숨을 고른 뒤 다시 질문해 주세요. 1분 안에 요청이 너무 많이 들어왔어요.",
                }),
            ));
        }
        bucket.push(now_ms);
        Ok(())
    }

    pub(super) fn prune_sessions(&mut self, now_ms: u64) {
        self.sessions
            .retain(|_, s| now_ms.saturating_sub(s.updated_at_ms) <= SESSION_TTL_MS);
        self.session_order
            .retain(|id| self.sessions.contains_key(id));
        while self.sessions.len() >= MAX_SESSIONS {
            let Some(oldest) = self.session_order.pop_front() else {
                break;
            };
            self.sessions.remove(&oldest);
        }
    }

    pub(super) fn session_owned_by_other(&self, session_id: &str, owner_key: &str) -> bool {
        self.sessions
            .get(session_id)
            .is_some_and(|s| s.owner_key != owner_key)
    }

    pub(super) fn snapshot_session(
        &self,
        session_id: Option<&str>,
        owner_key: &str,
    ) -> (Option<String>, Option<SupportChatTopicId>, Vec<SupportChatTurn>) {
        match session_id
            .and_then(|id| self.sessions.get(id))
            .filter(|s| s.owner_key == owner_key)
        {
            Some(s) => (
                Some(s.session_id.clone()),
                Some(s.last_topic_id),
                s.turns.clone(),
            ),
            None => (None, None, Vec::new()),
        }
    }

    pub(super) fn insert_session(&mut self, session: StoredChatSession) {
        let id = session.session_id.clone();
        if !self.sessions.contains_key(&id) {
            self.session_order.push_back(id.clone());
        }
        self.sessions.insert(id, session);
    }

    pub(super) fn reserve_claude_budget(
        &mut self,
        actor_key: &str,
        limits: &PremiumLimits,
        reserved_tokens: u64,
        now_ms: u64,
    ) -> Option<ClaudeBudgetReservation> {
        let day = utc_day_key(now_ms);
        let month = utc_month_key(now_ms);
        self.claude_usage
            .retain(|u| utc_month_key(u.created_at_ms) == month);
        let (mut d_own, mut d_all, mut d_tok) = (0_u64, 0_u64, 0_u64);
        let (mut m_own, mut m_all, mut m_tok) = (0_u64, 0_u64, 0_u64);
        for item in &self.claude_usage {
            m_all += 1;
            m_tok = m_tok.saturating_add(item.tokens);
            if item.actor_key == actor_key {
                m_own += 1;
            }
            if utc_day_key(item.created_at_ms) == day {
                d_all += 1;
                d_tok = d_tok.saturating_add(item.tokens);
                if item.actor_key == actor_key {
                    d_own += 1;
                }
            }
        }
        let allowed = d_own < limits.user_daily_requests
            && d_all < limits.global_daily_requests
            && d_tok < limits.global_daily_tokens
            && d_tok.saturating_add(reserved_tokens) <= limits.global_daily_tokens
            && m_own < limits.user_monthly_requests
            && m_all < limits.global_monthly_requests
            && m_tok < limits.global_monthly_tokens
            && m_tok.saturating_add(reserved_tokens) <= limits.global_monthly_tokens;
        if !allowed {
            return None;
        }
        self.next_claude_reservation_id = self.next_claude_reservation_id.saturating_add(1);
        let id = self.next_claude_reservation_id;
        self.claude_usage.push(ClaudeUsageEntry {
            reservation_id: id,
            actor_key: actor_key.to_string(),
            tokens: reserved_tokens,
            created_at_ms: now_ms,
        });
        Some(ClaudeBudgetReservation { id })
    }

    pub(super) fn finalize_claude_budget(
        &mut self,
        reservation: ClaudeBudgetReservation,
        actual_tokens: u64,
    ) {
        if let Some(entry) = self
            .claude_usage
            .iter_mut()
            .find(|u| u.reservation_id == reservation.id)
        {
            entry.tokens = actual_tokens;
        }
    }

    pub(super) fn release_claude_budget(&mut self, reservation: ClaudeBudgetReservation) {
        self.claude_usage
            .retain(|u| u.reservation_id != reservation.id);
    }
}

pub(super) struct HistoryInputItem {
    pub role: &'static str,
    pub content: String,
    pub topic_id: Option<SupportChatTopicId>,
}

pub(super) fn normalize_current_path(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if !trimmed.starts_with('/') || trimmed.starts_with("//") {
        return None;
    }
    Some(trimmed.chars().take(120).collect())
}

pub(super) fn parse_history_list(
    raw: &Value,
    max_items: usize,
    err_msg: &str,
) -> Result<Vec<HistoryInputItem>, ApiError> {
    let arr = raw.as_array().ok_or_else(|| ApiError::bad_request(err_msg))?;
    if arr.len() > max_items {
        return Err(ApiError::bad_request(err_msg));
    }
    let mut out = Vec::with_capacity(arr.len());
    for entry in arr {
        let obj = entry
            .as_object()
            .ok_or_else(|| ApiError::bad_request(err_msg))?;
        if obj
            .keys()
            .any(|k| !matches!(k.as_str(), "role" | "content" | "topicId"))
        {
            return Err(ApiError::bad_request(err_msg));
        }
        let role = match obj.get("role").and_then(Value::as_str) {
            Some("user") => "user",
            Some("assistant") => "assistant",
            _ => return Err(ApiError::bad_request(err_msg)),
        };
        let content = obj
            .get("content")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 2_000)
            .ok_or_else(|| ApiError::bad_request(err_msg))?
            .to_string();
        let topic_id = match obj.get("topicId") {
            None | Some(Value::Null) => None,
            Some(v) => Some(
                v.as_str()
                    .and_then(SupportChatTopicId::parse_topic)
                    .ok_or_else(|| ApiError::bad_request(err_msg))?,
            ),
        };
        out.push(HistoryInputItem {
            role,
            content,
            topic_id,
        });
    }
    Ok(out)
}

pub(super) fn parse_opt_trimmed(
    map: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
    err_msg: &str,
) -> Result<Option<String>, ApiError> {
    let Some(val) = map.get(key) else {
        return Ok(None);
    };
    let s = val
        .as_str()
        .ok_or_else(|| ApiError::bad_request(err_msg))?
        .trim();
    let len = s.chars().count();
    if len < min || len > max {
        return Err(ApiError::bad_request(err_msg));
    }
    Ok(Some(s.to_string()))
}
