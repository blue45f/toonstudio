#![forbid(unsafe_code)]
//! 1:1 무료 AI 고객센터 채팅(`/api/customer-support/ai-chat`) 핸들러.
//!
//! 아웃바운드 Anthropic 호출 동안 어떤 `MutexGuard`도 보유하지 않는다.

use std::net::IpAddr;
use std::sync::Mutex;

use bytes::Bytes;
use serde_json::{json, Map, Value};

use super::chat_state::{
    normalize_current_path, parse_history_list, parse_opt_trimmed, session_owner_key,
    HistoryInputItem, StoredChatSession, SupportChatTurn, MAX_TURNS_PER_SESSION,
};
use super::kb::{classify_support_topic, kb_entry, SupportChatTopicId, QUICK_PROMPTS};
use super::pii_mask::mask_sensitive_support_text;
use super::{
    free_chat_summary, no_store_json, parse_json_object, resolve_anthropic_api_key,
    resolve_claude_chat_model, resolve_premium_config, CustomerSupportLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const MAX_FREE_AI_RESPONSE_CHARS: usize = 1_500;
const ANTHROPIC_MESSAGES_URL: &str = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_API_VERSION: &str = "2023-06-01";
const CLAUDE_CHAT_TIMEOUT_MS: u64 = 30_000;
const CLAUDE_CHAT_RESERVED_TOKENS: u64 = 450;

const FREE_AI_SYSTEM_PROMPT: &str = "당신은 ToonStudio의 초보자 친화 1:1 AI 고객센터 상담사입니다.\n규칙:\n- 자연스럽고 따뜻한 한국어로 3~5문장 이내로 간결하게 답하세요. 번역투를 피하세요.\n- 사용자가 직접 시도할 수 있는 구체적 해결 단계만 안내하고, 확인되지 않은 요금·환불 정책·운영 시간은 지어내지 마세요.\n- 계정·결제·환불 변경을 직접 완료했다고 말하지 말고, 필요하면 화면의 '담당자 연결'을 권하세요.\n- 개인정보·비밀번호·API 키를 요구하거나 출력하지 마세요. 마크다운 코드블록이나 HTML 태그는 쓰지 마세요.";

struct ParsedChatRequest {
    action: Option<String>,
    session_id: Option<String>,
    message: Option<String>,
    history: Vec<HistoryInputItem>,
    current_path: Option<String>,
    use_free_ai: bool,
}

fn is_safe_free_ai_reply(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_FREE_AI_RESPONSE_CHARS {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    !lower.contains("<script") && !lower.contains("<iframe") && !lower.contains("javascript:")
}

fn parse_chat_request(req: &HttpRequest) -> Result<ParsedChatRequest, ApiError> {
    let err = "AI 채팅상담 요청 내용을 확인해 주세요.";
    let obj = parse_json_object(req, err)?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "action" | "sessionId" | "message" | "history" | "currentPath" | "useFreeAi"
        )
    }) {
        return Err(ApiError::bad_request(err));
    }
    let action = match obj.get("action") {
        None => None,
        Some(v) => match v.as_str() {
            Some("start") => Some("start".to_string()),
            Some("message") => Some("message".to_string()),
            _ => return Err(ApiError::bad_request(err)),
        },
    };
    let session_id = parse_opt_trimmed(&obj, "sessionId", 8, 80, err)?;
    let message = parse_opt_trimmed(&obj, "message", 1, 2_000, err)?;
    let history = match obj.get("history") {
        None => Vec::new(),
        Some(v) => parse_history_list(v, 16, err)?,
    };
    let current_path = parse_opt_trimmed(&obj, "currentPath", 0, 200, err)?;
    let use_free_ai = match obj.get("useFreeAi") {
        None => true,
        Some(v) => v.as_bool().ok_or_else(|| ApiError::bad_request(err))?,
    };
    Ok(ParsedChatRequest {
        action,
        session_id,
        message,
        history,
        current_path,
        use_free_ai,
    })
}

struct ClaudeChatCall {
    api_key: String,
    model: String,
    workspace_id: Option<String>,
    user_prompt: String,
}

fn call_claude_chat(
    outbound: &dyn OutboundHttpClient,
    call: &ClaudeChatCall,
) -> Option<(String, String, u64)> {
    let mut headers = vec![
        ("Content-Type".to_string(), "application/json".to_string()),
        (
            "anthropic-version".to_string(),
            ANTHROPIC_API_VERSION.to_string(),
        ),
        ("x-api-key".to_string(), call.api_key.clone()),
    ];
    if let Some(ws) = &call.workspace_id {
        headers.push(("anthropic-workspace-id".to_string(), ws.clone()));
    }
    let payload = json!({
        "model": call.model,
        "max_tokens": 450,
        "system": FREE_AI_SYSTEM_PROMPT,
        "messages": [{ "role": "user", "content": call.user_prompt }],
    });
    let body = Bytes::from(serde_json::to_vec(&payload).ok()?);
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".to_string(),
            url: ANTHROPIC_MESSAGES_URL.to_string(),
            headers,
            body: Some(body),
            timeout_ms: CLAUDE_CHAT_TIMEOUT_MS,
            max_response_bytes: 256 * 1024,
        })
        .ok()?;
    if res.status != 200 {
        return None;
    }
    let json_val: Value = serde_json::from_slice(&res.body).ok()?;
    let obj = json_val.as_object()?;
    if obj.get("stop_reason").and_then(Value::as_str) != Some("end_turn") {
        return None;
    }
    let blocks = obj.get("content")?.as_array()?;
    let parts: Vec<&str> = blocks
        .iter()
        .filter_map(|b| {
            let rec = b.as_object()?;
            if rec.get("type").and_then(Value::as_str) == Some("text") {
                rec.get("text").and_then(Value::as_str)
            } else {
                None
            }
        })
        .collect();
    let text = parts.join("\n").trim().to_string();
    if !is_safe_free_ai_reply(&text) {
        return None;
    }
    let usage = obj.get("usage").and_then(Value::as_object);
    let in_tok = usage
        .and_then(|u| u.get("input_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let out_tok = usage
        .and_then(|u| u.get("output_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let total = if in_tok + out_tok > 0 {
        in_tok + out_tok
    } else {
        450
    };
    let model = obj
        .get("model")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(120).collect())
        .unwrap_or_else(|| call.model.clone());
    Some((text, model, total))
}

pub(super) fn handle_ai_chat(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let data = parse_chat_request(req)?;
    let user_id = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|s| !s.trim().is_empty());
    let client_ip = resolve_rate_limit_client_ip(req, peer, &state.config);
    let now_ms = unix_timestamp_ms();

    if data.action.as_deref() == Some("start") && data.message.is_none() {
        return start_session(
            state,
            ledger,
            data.current_path.as_deref(),
            user_id,
            client_ip.as_deref(),
            now_ms,
        );
    }
    let Some(message_text) = data.message else {
        return Err(ApiError::bad_request(
            "질문 내용을 한 글자 이상 입력해 주세요.",
        ));
    };

    let sanitized_user = mask_sensitive_support_text(&message_text);
    let now_iso = format_iso8601_utc(now_ms);
    let actor_key = session_owner_key(user_id, client_ip.as_deref());

    let premium = resolve_premium_config();
    let api_key = resolve_anthropic_api_key();
    let support_enabled = std::env::var("CUSTOMER_SUPPORT_AI_ENABLED")
        .ok()
        .map(|v| v.trim().to_ascii_lowercase())
        .as_deref()
        != Some("false");

    // Step 1: Rate-limit, hydrate session, reserve budget & build prompt under lock, then DROP lock before HTTP.
    let (session_id, classification, is_repeat, suggest_escalation, claude_call, claude_reservation) = {
        let mut guard = ledger
            .lock()
            .map_err(|_| database_unavailable_503("customer_support"))?;
        guard
            .chat
            .enforce_rate_limit(user_id, client_ip.as_deref(), now_ms)?;
        guard.chat.prune_sessions(now_ms);

        let session_id = match data.session_id {
            Some(id) if !guard.chat.session_owned_by_other(&id, &actor_key) => id,
            _ => random_uuid_v4(),
        };

        if !guard.chat.sessions.contains_key(&session_id) {
            let mut hydrated = Vec::with_capacity(data.history.len());
            for item in &data.history {
                let s = mask_sensitive_support_text(&item.content);
                hydrated.push(SupportChatTurn {
                    id: random_uuid_v4(),
                    role: item.role,
                    content: s.masked,
                    created_at: now_iso.clone(),
                    topic_id: item.topic_id,
                    topic_label_ko: None,
                    steps: None,
                    action_links: None,
                    follow_up_prompts: None,
                    suggest_escalation: None,
                    pii_masked: Some(s.pii_masked),
                    masked_kinds: Some(s.masked_kinds),
                    mode: None,
                });
            }
            let last_known = hydrated
                .iter()
                .rev()
                .find_map(|t| t.topic_id.filter(|&id| id != SupportChatTopicId::General))
                .unwrap_or(SupportChatTopicId::General);
            guard.chat.insert_session(StoredChatSession {
                session_id: session_id.clone(),
                owner_key: actor_key.clone(),
                updated_at_ms: now_ms,
                last_topic_id: last_known,
                turns: hydrated,
            });
        }

        let (prev_topic, prior_user_turns, recent_context) = {
            let session = guard
                .chat
                .sessions
                .get(&session_id)
                .filter(|s| s.owner_key == actor_key);
            let prev_topic = session.map(|s| s.last_topic_id);
            let prior_user_turns = session
                .map(|s| s.turns.iter().filter(|t| t.role == "user").count())
                .unwrap_or(0);
            let recent_context = session
                .map(|s| {
                    let start = s.turns.len().saturating_sub(4);
                    s.turns[start..]
                        .iter()
                        .map(|t| {
                            format!(
                                "{}: {}",
                                if t.role == "user" { "사용자" } else { "상담사" },
                                t.content
                            )
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            (prev_topic, prior_user_turns, recent_context)
        };
        let classification = classify_support_topic(&sanitized_user.masked, prev_topic);
        let is_repeat = classification.is_follow_up
            || (prev_topic == Some(classification.topic_id)
                && prior_user_turns >= 1
                && classification.topic_id != SupportChatTopicId::General);
        let suggest_escalation =
            classification.needs_human_escalation || is_repeat || prior_user_turns >= 3;

        let claude_reservation = if data.use_free_ai
            && !api_key.is_empty()
            && premium.configured
            && premium.automatic
            && support_enabled
        {
            guard.chat.reserve_claude_budget(
                &actor_key,
                &premium.limits,
                CLAUDE_CHAT_RESERVED_TOKENS,
                now_ms,
            )
        } else {
            None
        };

        let claude_call = claude_reservation.map(|_| {
            let kb = kb_entry(classification.topic_id);
            let steps = if is_repeat {
                kb.follow_up_steps
            } else {
                kb.steps
            };
            let safe_path = normalize_current_path(data.current_path.as_deref());
            let mut parts = vec![format!("감지된 주제: {}", kb.label_ko)];
            if let Some(p) = safe_path {
                parts.push(format!("현재 화면: {p}"));
            }
            if !recent_context.is_empty() {
                parts.push(format!("최근 대화:\n{recent_context}"));
            }
            parts.push(format!("새 질문: {}", sanitized_user.masked));
            parts.push(format!("공식 해결 기준:\n- {}", steps.join("\n- ")));
            parts.push(
                "위 공식 기준을 벗어나지 않으면서 초보자가 바로 따라 할 수 있게 친절한 한국어로 답하세요."
                    .to_string(),
            );
            ClaudeChatCall {
                api_key,
                model: resolve_claude_chat_model(),
                workspace_id: premium.workspace_id,
                user_prompt: parts.join("\n\n"),
            }
        });
        (
            session_id,
            classification,
            is_repeat,
            suggest_escalation,
            claude_call,
            claude_reservation,
        )
    };

    // Step 2: Lock-free optional outbound Anthropic request.
    let kb = kb_entry(classification.topic_id);
    let steps = if is_repeat {
        kb.follow_up_steps
    } else {
        kb.steps
    };
    let deterministic_reply = if is_repeat {
        kb.follow_up_reply_ko
    } else {
        kb.reply_ko
    };

    let (reply_text, mode, provider, model, used_tokens) = match claude_call
        .as_ref()
        .and_then(|c| call_claude_chat(state.outbound.as_ref(), c))
    {
        Some((raw_text, used_model, tokens)) => {
            let masked_ai = mask_sensitive_support_text(&raw_text);
            (
                masked_ai.masked,
                "zero-bill-free-ai",
                "anthropic",
                Some(used_model),
                Some(tokens),
            )
        }
        None => (
            deterministic_reply.to_string(),
            "deterministic-kb",
            "local-zero-cost-fallback",
            None,
            None,
        ),
    };

    let user_turn = SupportChatTurn {
        id: random_uuid_v4(),
        role: "user",
        content: sanitized_user.masked,
        created_at: now_iso.clone(),
        topic_id: Some(classification.topic_id),
        topic_label_ko: None,
        steps: None,
        action_links: None,
        follow_up_prompts: None,
        suggest_escalation: None,
        pii_masked: Some(sanitized_user.pii_masked),
        masked_kinds: Some(sanitized_user.masked_kinds.clone()),
        mode: None,
    };
    let assistant_turn = SupportChatTurn {
        id: random_uuid_v4(),
        role: "assistant",
        content: reply_text,
        created_at: now_iso,
        topic_id: Some(classification.topic_id),
        topic_label_ko: Some(kb.label_ko),
        steps: Some(steps),
        action_links: Some(kb.action_links),
        follow_up_prompts: Some(kb.follow_up_prompts),
        suggest_escalation: Some(suggest_escalation),
        pii_masked: Some(sanitized_user.pii_masked),
        masked_kinds: Some(sanitized_user.masked_kinds.clone()),
        mode: Some(mode),
    };

    // Step 3: Re-acquire lock to commit session turns and finalize/release Claude budget reservation.
    let (session_id, turn_count) = {
        let mut guard = ledger
            .lock()
            .map_err(|_| database_unavailable_503("customer_support"))?;
        if let Some(reservation) = claude_reservation {
            match used_tokens {
                Some(tokens) => guard.chat.finalize_claude_budget(reservation, tokens),
                None => guard.chat.release_claude_budget(reservation),
            }
        }
        let target_id = if guard.chat.session_owned_by_other(&session_id, &actor_key) {
            random_uuid_v4()
        } else {
            session_id
        };
        if !guard.chat.sessions.contains_key(&target_id) {
            guard.chat.session_order.push_back(target_id.clone());
        }
        let session = guard
            .chat
            .sessions
            .entry(target_id.clone())
            .or_insert_with(|| StoredChatSession {
                session_id: target_id.clone(),
                owner_key: actor_key.clone(),
                updated_at_ms: now_ms,
                last_topic_id: classification.topic_id,
                turns: Vec::new(),
            });
        session.turns.push(user_turn.clone());
        session.turns.push(assistant_turn.clone());
        if session.turns.len() > MAX_TURNS_PER_SESSION {
            let drain = session.turns.len() - MAX_TURNS_PER_SESSION;
            session.turns.drain(..drain);
        }
        session.last_topic_id = classification.topic_id;
        session.updated_at_ms = now_ms;
        let count = session.turns.iter().filter(|t| t.role == "user").count();
        (target_id, count)
    };

    let mut body = Map::new();
    body.insert("sessionId".into(), json!(session_id));
    body.insert("userTurn".into(), json!(user_turn));
    body.insert("assistantTurn".into(), json!(assistant_turn));
    body.insert("topicId".into(), json!(classification.topic_id.as_str()));
    body.insert("topicLabelKo".into(), json!(kb.label_ko));
    body.insert("mode".into(), json!(mode));
    body.insert("costKrw".into(), json!(0));
    body.insert("paidBillingBlocked".into(), json!(true));
    body.insert("piiMasked".into(), json!(sanitized_user.pii_masked));
    body.insert("maskedKinds".into(), json!(sanitized_user.masked_kinds));
    body.insert("actionLinks".into(), json!(kb.action_links));
    body.insert("steps".into(), json!(steps));
    body.insert("followUpPrompts".into(), json!(kb.follow_up_prompts));
    body.insert("suggestEscalation".into(), json!(suggest_escalation));
    body.insert("turnCount".into(), json!(turn_count));
    body.insert("quickPrompts".into(), json!(QUICK_PROMPTS));
    body.insert("provider".into(), json!(provider));
    if let Some(m) = model {
        body.insert("model".into(), json!(m));
    }
    Ok(no_store_json(201, &Value::Object(body)))
}

fn start_session(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    current_path: Option<&str>,
    user_id: Option<&str>,
    client_ip: Option<&str>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let session_id = random_uuid_v4();
    let safe_path = normalize_current_path(current_path);
    let greeting_content = match safe_path {
        Some(path) => format!(
            "안녕하세요! ToonStudio AI 고객센터예요. 현재 화면({path}) 기준으로 막힌 부분이나 궁금한 점을 편하게 물어보세요. 개인정보와 비밀키는 자동으로 마스킹되며, 모든 AI 상담은 ₩0 무료로 안전하게 제공돼요."
        ),
        None => "안녕하세요! ToonStudio AI 고객센터예요. 작업 파일 복구, 3D 배경·VRM 합성, 성능 개선, 무료 AI ₩0 한도, 분업 잠금 해제, 내보내기 오류까지 원클릭 해결 버튼과 함께 안내해 드릴게요. 개인정보·비밀키는 자동 마스킹돼요.".to_string(),
    };
    let general = kb_entry(SupportChatTopicId::General);
    let greeting = SupportChatTurn {
        id: random_uuid_v4(),
        role: "assistant",
        content: greeting_content,
        created_at: format_iso8601_utc(now_ms),
        topic_id: Some(SupportChatTopicId::General),
        topic_label_ko: Some(general.label_ko),
        steps: None,
        action_links: Some(general.action_links),
        follow_up_prompts: Some(general.follow_up_prompts),
        suggest_escalation: None,
        pii_masked: None,
        masked_kinds: None,
        mode: Some("deterministic-kb"),
    };
    let owner_key = session_owner_key(user_id, client_ip);
    {
        let mut guard = ledger
            .lock()
            .map_err(|_| database_unavailable_503("customer_support"))?;
        guard.chat.enforce_rate_limit(user_id, client_ip, now_ms)?;
        guard.chat.prune_sessions(now_ms);
        guard.chat.insert_session(StoredChatSession {
            session_id: session_id.clone(),
            owner_key,
            updated_at_ms: now_ms,
            last_topic_id: SupportChatTopicId::General,
            turns: vec![greeting.clone()],
        });
    }
    let free = free_chat_summary(state);
    Ok(no_store_json(
        201,
        &json!({
            "sessionId": session_id,
            "greeting": greeting,
            "quickPrompts": QUICK_PROMPTS,
            "costKrw": 0,
            "paidBillingBlocked": true,
            "zeroBillActiveCloudCount": free.active_cloud_count,
        }),
    ))
}
