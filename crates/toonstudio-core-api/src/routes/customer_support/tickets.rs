#![forbid(unsafe_code)]
//! 비공개 1:1 고객상담 티켓·메시지·운영자 관리(`/api/support/*`, `/api/admin/support/*`).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::tickets_ai::{answer_conversation, answer_conversation_pg17};
use super::{
    ai_status_from_env, free_chat_summary, free_fallback_enabled, is_valid_uuid, no_store_json,
    parse_json_object, require_operator, require_user_id, resolve_pg_pool, resolve_premium_config,
    CustomerSupportLedger,
};
use crate::crypto::{
    format_iso8601_utc, random_uuid_v4, unix_timestamp_ms, utc_day_key, utc_month_key,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::customer_support as pg_support;
use crate::pg_rw::PgRwError;
use crate::pg_tls::redact_pg_error_text;
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const SUPPORT_SUBJECT_MAX: usize = 120;
pub(super) const SUPPORT_MESSAGE_MAX: usize = 4_000;
pub(super) const SUPPORT_CONVERSATION_LIMIT: usize = 200;
const HOUR_MS: u64 = 3_600_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SupportConversationRecord {
    pub id: String,
    pub owner_id: String,
    pub subject: String,
    pub status: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    #[serde(default)]
    pub ai_lease: Option<String>,
    #[serde(default)]
    pub ai_lease_until_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SupportMessageRecord {
    pub id: String,
    pub conversation_id: String,
    #[serde(default)]
    pub client_message_id: Option<String>,
    pub role: String,
    #[serde(default)]
    pub sender_id: Option<String>,
    pub content: String,
    pub sequence: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SupportAiAttemptRecord {
    pub id: String,
    pub conversation_id: String,
    pub owner_id: String,
    pub reserved_tokens: u64,
    pub created_at_ms: u64,
}

fn too_many_support(message: &str) -> ApiError {
    ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "code": "SUPPORT_RATE_LIMIT",
            "message": message,
        }),
    )
}

pub(super) fn conflict_msg(message: &str) -> ApiError {
    ApiError::new(
        409,
        json!({ "statusCode": 409, "error": "Conflict", "message": message }),
    )
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = redact_pg_error_text(msg, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_customer_support_error",
            "kind": kind,
            "message": redacted,
        })
    );
}

pub(super) fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => conflict_msg(&message),
        },
        PgRwError::RateLimited(m) => too_many_support(&m),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            database_unavailable_503("customer-support")
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            database_unavailable_503("customer-support")
        }
    }
}

fn project_conversation(row: &SupportConversationRecord) -> Value {
    json!({
        "id": row.id,
        "subject": row.subject,
        "status": row.status,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

fn project_message(row: &SupportMessageRecord) -> Value {
    json!({
        "id": row.id,
        "conversationId": row.conversation_id,
        "role": row.role,
        "content": row.content,
        "createdAt": format_iso8601_utc(row.created_at_ms),
    })
}

pub(super) fn build_detail(
    data: &CustomerSupportLedger,
    id: &str,
    owner_filter: Option<&str>,
) -> Result<Value, ApiError> {
    let conv = data
        .conversations
        .iter()
        .find(|c| c.id == id && owner_filter.is_none_or(|o| c.owner_id == o))
        .ok_or_else(|| ApiError::not_found("문의를 찾을 수 없어요."))?;
    let mut msgs: Vec<&SupportMessageRecord> = data
        .messages
        .iter()
        .filter(|m| m.conversation_id == id)
        .collect();
    msgs.sort_by_key(|m| m.sequence);
    let projected: Vec<Value> = msgs
        .into_iter()
        .take(SUPPORT_CONVERSATION_LIMIT)
        .map(project_message)
        .collect();
    Ok(json!({ "conversation": project_conversation(conv), "messages": projected }))
}

pub(super) fn attach_ai_error(mut detail: Value, code: &str, message: &str) -> Value {
    if let Some(obj) = detail.as_object_mut() {
        obj.insert("aiError".into(), json!({ "code": code, "message": message }));
    }
    detail
}

fn parse_list_query(req: &HttpRequest) -> Result<(Option<String>, usize, usize), ApiError> {
    let bad = || ApiError::bad_request("문의 입력 내용을 확인해 주세요.");
    for (k, vals) in &req.query {
        if !matches!(k.as_str(), "status" | "limit" | "offset") || vals.len() > 1 {
            return Err(bad());
        }
    }
    let status = match req.query_first("status") {
        None => None,
        Some(s) if pg_support::is_valid_status(s) => Some(s.to_string()),
        Some(_) => return Err(bad()),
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
    let offset = match req.query_first("offset") {
        None => 0_usize,
        Some(raw) => {
            let n = raw.trim().parse::<i64>().map_err(|_| bad())?;
            if !(0..=100_000).contains(&n) {
                return Err(bad());
            }
            n as usize
        }
    };
    Ok((status, limit, offset))
}

fn parse_uuid_param(id: &str) -> Result<&str, ApiError> {
    if !is_valid_uuid(id) {
        return Err(ApiError::bad_request("문의 입력 내용을 확인해 주세요."));
    }
    Ok(id)
}

fn parse_create_body(req: &HttpRequest) -> Result<(String, String), ApiError> {
    let err = "문의 입력 내용을 확인해 주세요.";
    let obj = parse_json_object(req, err)?;
    if obj.keys().any(|k| !matches!(k.as_str(), "subject" | "mode")) {
        return Err(ApiError::bad_request(err));
    }
    let subject = obj
        .get("subject")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.contains('\0') && (2..=SUPPORT_SUBJECT_MAX).contains(&s.chars().count()))
        .ok_or_else(|| ApiError::bad_request(err))?
        .to_string();
    let mode = match obj.get("mode").and_then(Value::as_str) {
        Some("ai") => "ai".to_string(),
        Some("human") => "human".to_string(),
        _ => return Err(ApiError::bad_request(err)),
    };
    Ok((subject, mode))
}

fn parse_send_body(req: &HttpRequest) -> Result<(String, String), ApiError> {
    let err = "문의 입력 내용을 확인해 주세요.";
    let obj = parse_json_object(req, err)?;
    if obj.keys().any(|k| !matches!(k.as_str(), "content" | "clientMessageId")) {
        return Err(ApiError::bad_request(err));
    }
    let content = obj
        .get("content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.contains('\0') && (1..=SUPPORT_MESSAGE_MAX).contains(&s.chars().count()))
        .ok_or_else(|| ApiError::bad_request(err))?
        .to_string();
    let client_msg_id = obj
        .get("clientMessageId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| ApiError::bad_request(err))?
        .to_string();
    Ok((content, client_msg_id))
}

fn parse_admin_status_body(req: &HttpRequest) -> Result<&'static str, ApiError> {
    let err = "문의 입력 내용을 확인해 주세요.";
    let obj = parse_json_object(req, err)?;
    if obj.len() != 1 || !obj.contains_key("status") {
        return Err(ApiError::bad_request(err));
    }
    match obj.get("status").and_then(Value::as_str) {
        Some("open") => Ok("open"),
        Some("closed") => Ok("closed"),
        _ => Err(ApiError::bad_request(err)),
    }
}

fn build_admin_ai_status_response(state: &CoreState, usage: pg_support::SupportAiUsage) -> HttpResponse {
    let premium = resolve_premium_config();
    let (available, reason) = ai_status_from_env();
    let free = free_chat_summary(state);
    no_store_json(
        200,
        &json!({
            "premium": {
                "available": available,
                "reason": reason,
                "model": premium.model,
                "daily": {
                    "requests": usage.today_requests,
                    "requestsLimit": premium.limits.global_daily_requests,
                    "tokens": usage.today_tokens,
                    "tokensLimit": premium.limits.global_daily_tokens,
                },
                "monthly": {
                    "requests": usage.month_requests,
                    "requestsLimit": premium.limits.global_monthly_requests,
                    "tokens": usage.month_tokens,
                    "tokensLimit": premium.limits.global_monthly_tokens,
                },
            },
            "freeChat": {
                "activeCloudCount": free.active_cloud_count,
                "configuredCloudCount": free.configured_cloud_count,
                "blockedCloudCount": free.blocked_cloud_count,
                "localFallbackReady": free.local_fallback_ready,
            },
            "freeFallbackEnabled": free_fallback_enabled(),
        }),
    )
}

pub(super) fn handle_status(ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let _ = require_user_id(ctx)?;
    let (available, reason) = ai_status_from_env();
    Ok(no_store_json(200, &json!({ "ai": { "available": available, "reason": reason } })))
}

pub(super) fn handle_admin_ai_status(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if let Some(pool) = resolve_pg_pool(state)? {
        let actor = require_user_id(ctx)?;
        let usage = pg_support::ai_usage(pool, actor).map_err(map_pg_rw_error)?;
        return Ok(build_admin_ai_status_response(state, usage));
    }
    let _ = require_operator(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let (day, month) = (utc_day_key(now_ms), utc_month_key(now_ms));
    let val = run_ledger(state, ledger, true, |data| {
        let (mut d_req, mut d_tok, mut m_req, mut m_tok) = (0_u64, 0_u64, 0_u64, 0_u64);
        for item in &data.ai_attempts {
            if utc_month_key(item.created_at_ms) == month {
                m_req += 1;
                m_tok = m_tok.saturating_add(item.reserved_tokens);
                if utc_day_key(item.created_at_ms) == day {
                    d_req += 1;
                    d_tok = d_tok.saturating_add(item.reserved_tokens);
                }
            }
        }
        Ok(json!([d_req, d_tok, m_req, m_tok]))
    })?;
    let usage = pg_support::SupportAiUsage {
        today_requests: val[0].as_u64().unwrap_or(0),
        today_tokens: val[1].as_u64().unwrap_or(0),
        month_requests: val[2].as_u64().unwrap_or(0),
        month_tokens: val[3].as_u64().unwrap_or(0),
    };
    Ok(build_admin_ai_status_response(state, usage))
}

pub(super) fn handle_list(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    admin: bool,
) -> Result<HttpResponse, ApiError> {
    if let Some(pool) = resolve_pg_pool(state)? {
        let actor = require_user_id(ctx)?;
        if admin {
            pg_support::ensure_operator(pool, actor).map_err(map_pg_rw_error)?;
        }
        let (status, limit, offset) = parse_list_query(req)?;
        let val = pg_support::list_conversations(pool, actor, admin, status.as_deref(), limit, offset)
            .map_err(map_pg_rw_error)?;
        return Ok(no_store_json(200, &val));
    }
    let actor = if admin { require_operator(state, ctx)? } else { require_user_id(ctx)? };
    let (status, limit, offset) = parse_list_query(req)?;
    let owner_filter = if admin { None } else { Some(actor) };
    let val = run_ledger(state, ledger, true, |data| {
        let mut matched: Vec<&SupportConversationRecord> = data
            .conversations
            .iter()
            .filter(|c| {
                owner_filter.is_none_or(|o| c.owner_id == o)
                    && status.as_deref().is_none_or(|s| c.status == s)
            })
            .collect();
        matched.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms).then_with(|| a.id.cmp(&b.id)));
        let total = matched.len();
        let items: Vec<Value> = matched.into_iter().skip(offset).take(limit).map(project_conversation).collect();
        Ok(json!({ "items": items, "total": total }))
    })?;
    Ok(no_store_json(200, &val))
}

pub(super) fn handle_create(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_id(ctx)?;
    let (subject, mode) = parse_create_body(req)?;
    if let Some(pool) = resolve_pg_pool(state)? {
        let val = pg_support::create_conversation(pool, actor, &subject, &mode).map_err(map_pg_rw_error)?;
        return Ok(no_store_json(201, &val));
    }
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let recent = data
            .conversations
            .iter()
            .filter(|c| c.owner_id == actor && c.created_at_ms > now_ms.saturating_sub(HOUR_MS))
            .count();
        if recent >= 10 {
            return Err(too_many_support("문의는 한 시간에 10개까지 만들 수 있어요."));
        }
        let rec = SupportConversationRecord {
            id: random_uuid_v4(),
            owner_id: actor.to_string(),
            subject,
            status: if mode == "human" { "waiting" } else { "ai" }.to_string(),
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            ai_lease: None,
            ai_lease_until_ms: None,
        };
        let projected = project_conversation(&rec);
        data.conversations.push(rec);
        Ok(json!({ "conversation": projected, "messages": [] }))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_detail(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    ctx: &RequestContext,
    raw_id: &str,
    admin: bool,
) -> Result<HttpResponse, ApiError> {
    if let Some(pool) = resolve_pg_pool(state)? {
        let actor = require_user_id(ctx)?;
        if admin {
            pg_support::ensure_operator(pool, actor).map_err(map_pg_rw_error)?;
        }
        let id = parse_uuid_param(raw_id)?;
        let val = pg_support::get_conversation_detail(pool, actor, id, admin).map_err(map_pg_rw_error)?;
        return Ok(no_store_json(200, &val));
    }
    let actor = if admin { require_operator(state, ctx)? } else { require_user_id(ctx)? };
    let id = parse_uuid_param(raw_id)?;
    let owner_filter = if admin { None } else { Some(actor) };
    let val = run_ledger(state, ledger, true, |data| build_detail(data, id, owner_filter))?;
    Ok(no_store_json(200, &val))
}

pub(super) fn handle_send(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
    admin: bool,
) -> Result<HttpResponse, ApiError> {
    if let Some(pool) = resolve_pg_pool(state)? {
        let actor = require_user_id(ctx)?;
        if admin {
            pg_support::ensure_operator(pool, actor).map_err(map_pg_rw_error)?;
        }
        let id = parse_uuid_param(raw_id)?;
        let (content, client_message_id) = parse_send_body(req)?;
        let inserted = pg_support::send_message(pool, actor, id, &client_message_id, &content, admin)
            .map_err(map_pg_rw_error)?;
        let detail = pg_support::get_conversation_detail(pool, actor, id, admin)
            .map_err(map_pg_rw_error)?;
        if !admin && inserted && detail["conversation"]["status"].as_str() == Some("ai") {
            let answered = answer_conversation_pg17(state, pool, id, actor)?;
            return Ok(no_store_json(201, &answered));
        }
        return Ok(no_store_json(201, &detail));
    }
    let actor = if admin { require_operator(state, ctx)? } else { require_user_id(ctx)? };
    let id = parse_uuid_param(raw_id)?;
    let (content, client_message_id) = parse_send_body(req)?;
    let now_ms = unix_timestamp_ms();
    let owner_filter = if admin { None } else { Some(actor) };
    let step = run_ledger(state, ledger, false, |data| {
        let conv_idx = data
            .conversations
            .iter()
            .position(|c| c.id == id && owner_filter.is_none_or(|o| c.owner_id == o))
            .ok_or_else(|| ApiError::not_found("문의를 찾을 수 없어요."))?;
        if let Some(dup) = data.messages.iter().find(|m| {
            m.conversation_id == id && m.client_message_id.as_deref() == Some(&client_message_id)
        }) {
            if dup.sender_id.as_deref() != Some(actor) || dup.content != content {
                return Err(conflict_msg("이미 사용한 메시지 번호예요. 새 메시지로 다시 보내 주세요."));
            }
            let detail = build_detail(data, id, owner_filter)?;
            return Ok(json!({ "inserted": false, "status": data.conversations[conv_idx].status, "detail": detail }));
        }
        let conv = &data.conversations[conv_idx];
        if conv.status == "closed" {
            return Err(conflict_msg("종료된 문의예요. 새 문의를 만들어 주세요."));
        }
        if !admin && conv.ai_lease_until_ms.is_some_and(|until| until > now_ms) {
            return Err(conflict_msg("AI 답변을 작성하고 있어요. 잠시 후 다시 보내 주세요."));
        }
        let msg_count = data.messages.iter().filter(|m| m.conversation_id == id).count();
        let maximum = if !admin && conv.status == "ai" {
            SUPPORT_CONVERSATION_LIMIT - 1
        } else {
            SUPPORT_CONVERSATION_LIMIT
        };
        if msg_count >= maximum {
            return Err(conflict_msg("대화가 길어졌어요. 새 문의를 만들어 주세요."));
        }
        let recent_sent = data
            .messages
            .iter()
            .filter(|m| {
                m.sender_id.as_deref() == Some(actor)
                    && m.created_at_ms > now_ms.saturating_sub(HOUR_MS)
            })
            .count();
        if recent_sent >= if admin { 300 } else { 60 } {
            return Err(too_many_support("메시지를 많이 보내셨어요. 잠시 후 다시 시도해 주세요."));
        }
        data.next_sequence = data.next_sequence.saturating_add(1);
        let seq = data.next_sequence;
        data.messages.push(SupportMessageRecord {
            id: random_uuid_v4(),
            conversation_id: id.to_string(),
            client_message_id: Some(client_message_id),
            role: if admin { "admin" } else { "user" }.to_string(),
            sender_id: Some(actor.to_string()),
            content,
            sequence: seq,
            created_at_ms: now_ms,
        });
        let conv_mut = &mut data.conversations[conv_idx];
        if admin {
            conv_mut.status = "open".to_string();
        }
        conv_mut.updated_at_ms = now_ms;
        conv_mut.ai_lease = None;
        conv_mut.ai_lease_until_ms = None;
        let status = conv_mut.status.clone();
        let detail = build_detail(data, id, owner_filter)?;
        Ok(json!({ "inserted": true, "status": status, "detail": detail }))
    })?;
    let inserted = step.get("inserted").and_then(Value::as_bool).unwrap_or(false);
    let status = step.get("status").and_then(Value::as_str).unwrap_or("");
    if !admin && inserted && status == "ai" {
        let answered = answer_conversation(state, ledger, id, actor)?;
        return Ok(no_store_json(201, &answered));
    }
    Ok(no_store_json(201, &step["detail"]))
}

pub(super) fn handle_retry(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_id(ctx)?;
    let id = parse_uuid_param(raw_id)?;
    if let Some(pool) = resolve_pg_pool(state)? {
        pg_support::check_retry_preconditions(pool, actor, id).map_err(map_pg_rw_error)?;
        let detail = answer_conversation_pg17(state, pool, id, actor)?;
        return Ok(no_store_json(201, &detail));
    }
    run_ledger(state, ledger, true, |data| {
        let conv = data
            .conversations
            .iter()
            .find(|c| c.id == id && c.owner_id == actor)
            .ok_or_else(|| ApiError::not_found("문의를 찾을 수 없어요."))?;
        if conv.status != "ai" {
            return Err(conflict_msg("AI 상담 중인 문의만 답변을 요청할 수 있어요."));
        }
        let last_role = data
            .messages
            .iter()
            .filter(|m| m.conversation_id == id)
            .max_by_key(|m| m.sequence)
            .map(|m| m.role.as_str());
        if last_role != Some("user") {
            return Err(conflict_msg("답변할 새 질문이 없어요."));
        }
        Ok(Value::Null)
    })?;
    let detail = answer_conversation(state, ledger, id, actor)?;
    Ok(no_store_json(201, &detail))
}

pub(super) fn handle_user_status(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    ctx: &RequestContext,
    raw_id: &str,
    target_status: &'static str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_id(ctx)?;
    let id = parse_uuid_param(raw_id)?;
    if let Some(pool) = resolve_pg_pool(state)? {
        let val = pg_support::set_conversation_status(pool, actor, id, target_status, false)
            .map_err(map_pg_rw_error)?;
        return Ok(no_store_json(201, &val));
    }
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let idx = data
            .conversations
            .iter()
            .position(|c| c.id == id && c.owner_id == actor)
            .ok_or_else(|| ApiError::not_found("문의를 찾을 수 없어요."))?;
        if data.conversations[idx].status == "closed" && target_status != "closed" {
            return Err(conflict_msg("종료된 문의예요. 새 문의를 만들어 주세요."));
        }
        let conv = &mut data.conversations[idx];
        conv.status = target_status.to_string();
        conv.updated_at_ms = now_ms;
        conv.ai_lease = None;
        conv.ai_lease_until_ms = None;
        build_detail(data, id, Some(actor))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_admin_status(
    state: &CoreState,
    ledger: &Mutex<CustomerSupportLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    if let Some(pool) = resolve_pg_pool(state)? {
        let actor = require_user_id(ctx)?;
        pg_support::ensure_operator(pool, actor).map_err(map_pg_rw_error)?;
        let id = parse_uuid_param(raw_id)?;
        let target_status = parse_admin_status_body(req)?;
        let val = pg_support::set_conversation_status(pool, actor, id, target_status, true)
            .map_err(map_pg_rw_error)?;
        return Ok(no_store_json(201, &val));
    }
    let _ = require_operator(state, ctx)?;
    let id = parse_uuid_param(raw_id)?;
    let target_status = parse_admin_status_body(req)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let idx = data
            .conversations
            .iter()
            .position(|c| c.id == id)
            .ok_or_else(|| ApiError::not_found("문의를 찾을 수 없어요."))?;
        let conv = &mut data.conversations[idx];
        conv.status = target_status.to_string();
        conv.updated_at_ms = now_ms;
        conv.ai_lease = None;
        conv.ai_lease_until_ms = None;
        build_detail(data, id, None)
    })?;
    Ok(no_store_json(201, &val))
}

#[cfg(test)]
mod pg_error_tests {
    use super::*;

    #[test]
    fn maps_pg_rw_errors_preserving_support_rate_limit_and_redacting_503() {
        let rl = map_pg_rw_error(PgRwError::RateLimited("초과".into()));
        assert_eq!(rl.status, 429);
        assert_eq!(rl.body["code"], "SUPPORT_RATE_LIMIT");

        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: None,
            message: "충돌".into(),
            details: None,
        });
        assert_eq!(conflict.status, 409);
        assert_eq!(conflict.body["message"], "충돌");

        let unavailable = map_pg_rw_error(PgRwError::Unavailable(
            concat!("postgres", "://", "u:TopSecretPw@10.0.0.1:5432/app SELECT * FROM secret").into(),
        ));
        assert_eq!(unavailable.status, 503);
        assert_eq!(unavailable.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(unavailable.body["capability"], "customer-support");
        let serialized = unavailable.body.to_string();
        assert!(!serialized.contains("TopSecretPw"));
        assert!(!serialized.contains("SELECT"));
    }
}
