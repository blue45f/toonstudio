#![forbid(unsafe_code)]
//! `public.customer_support_*` PostgreSQL 17 직접 읽기/쓰기 저장소 (NestJS `PostgresCustomerSupportRepository` 패리티).
//!
//! 런타임 최소 권한 ACL: `SELECT, INSERT` 전용 + `customer_support_conversation`의
//! `status, "aiLease", "aiLeaseUntil", "updatedAt"` 컬럼 한정 `UPDATE`.

mod ai;
mod conversations;
mod sql;

pub use ai::{
    ai_usage, check_retry_preconditions, finish_ai, reserve_ai, save_assistant_message,
    save_assistant_reply_if_unanswered,
};
pub use conversations::{
    create_conversation, ensure_operator, get_conversation_detail, list_conversations,
    send_message, set_conversation_status,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const MAX_CONVERSATIONS_PER_HOUR: i32 = 10;
pub const MAX_USER_MESSAGES_PER_HOUR: i32 = 60;
pub const MAX_ADMIN_MESSAGES_PER_HOUR: i32 = 300;
pub const MAX_CONVERSATION_MESSAGES: i32 = 200;
pub const MAX_USER_AI_CONVERSATION_MESSAGES: i32 = 199;
pub const MAX_MESSAGE_CHARS: usize = 4_000;
pub const HARD_CAP_USER_DAILY_REQUESTS: u64 = 30;
pub const HARD_CAP_GLOBAL_DAILY_REQUESTS: u64 = 400;
pub const HARD_CAP_GLOBAL_DAILY_TOKENS: u64 = 3_000_000;
pub const HARD_CAP_USER_MONTHLY_REQUESTS: u64 = 300;
pub const HARD_CAP_GLOBAL_MONTHLY_REQUESTS: u64 = 4_000;
pub const HARD_CAP_GLOBAL_MONTHLY_TOKENS: u64 = 30_000_000;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const OPERATOR_REQUIRED_MSG: &str = "운영자 권한이 필요해요.";
const NOT_FOUND_MSG: &str = "문의를 찾을 수 없어요.";
const INVALID_INPUT_MSG: &str = "문의 입력 내용을 확인해 주세요.";
const DUPLICATE_CLIENT_MSG_ID_MSG: &str = "이미 사용한 메시지 번호예요. 새 메시지로 다시 보내 주세요.";
const CLOSED_CONVERSATION_MSG: &str = "종료된 문의예요. 새 문의를 만들어 주세요.";
const AI_BUSY_SEND_MSG: &str = "AI 답변을 작성하고 있어요. 잠시 후 다시 보내 주세요.";
const AI_BUSY_RETRY_MSG: &str = "AI 답변을 작성하고 있어요. 잠시 후 새로고침해 주세요.";
const CONVERSATION_TOO_LONG_MSG: &str = "대화가 길어졌어요. 새 문의를 만들어 주세요.";
const CREATE_RATE_LIMIT_MSG: &str = "문의는 한 시간에 10개까지 만들 수 있어요.";
const SEND_RATE_LIMIT_MSG: &str = "메시지를 많이 보내셨어요. 잠시 후 다시 시도해 주세요.";
const AI_STATUS_ONLY_MSG: &str = "AI 상담 중인 문의만 답변을 요청할 수 있어요.";
const NO_NEW_QUESTION_MSG: &str = "답변할 새 질문이 없어요.";
const AI_DAILY_LIMIT_MSG: &str =
    "오늘의 AI 상담 한도에 도달했어요. 1:1 문의로 전환하거나 내일 다시 이용해 주세요.";
const AI_MONTHLY_LIMIT_MSG: &str =
    "이번 달 AI 상담 한도에 도달했어요. 1:1 문의로 전환하거나 다음 달에 다시 이용해 주세요.";

#[derive(Debug, Clone, PartialEq, Eq)]
struct ConversationRow {
    id: String,
    owner_id: String,
    subject: String,
    status: String,
    ai_lease: Option<String>,
    ai_lease_active: bool,
    created_at: String,
    updated_at: String,
}

impl ConversationRow {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "subject": self.subject,
            "status": self.status,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SupportMessageView {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub created_at: String,
}

impl SupportMessageView {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "conversationId": self.conversation_id,
            "role": self.role,
            "content": self.content,
            "createdAt": self.created_at,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiContextMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SupportAiBudgetLimits {
    pub user_daily_requests: u64,
    pub global_daily_requests: u64,
    pub global_daily_tokens: u64,
    pub user_monthly_requests: u64,
    pub global_monthly_requests: u64,
    pub global_monthly_tokens: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AiBucketCount {
    pub total: u64,
    pub own: u64,
    pub tokens: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SupportAiUsage {
    pub today_requests: u64,
    pub today_tokens: u64,
    pub month_requests: u64,
    pub month_tokens: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AiReservation {
    Reserved {
        lease: String,
        messages: Vec<SupportMessageView>,
    },
    Busy {
        code: &'static str,
        message: &'static str,
    },
    Limit {
        code: &'static str,
        message: &'static str,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaveReplyOutcome {
    Saved,
    AlreadyAnswered,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PgErrorContext {
    General,
    CreateConversation,
    SendMessage,
    ConversationScoped,
}

pub fn is_valid_uuid(raw: &str) -> bool {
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

pub fn is_valid_status(raw: &str) -> bool {
    matches!(raw, "ai" | "waiting" | "open" | "closed")
}

pub fn ai_context_messages(messages: &[SupportMessageView]) -> Vec<AiContextMessage> {
    let mut result = Vec::new();
    let mut size = 0_usize;
    for item in messages.iter().rev() {
        if item.role == "admin" {
            continue;
        }
        let char_len = item.content.chars().count();
        if result.len() >= 20 || size + char_len > 16_000 {
            break;
        }
        size += char_len;
        result.push(AiContextMessage {
            role: item.role.clone(),
            content: item.content.clone(),
        });
    }
    result.reverse();
    while result.len() > 1 && result[0].role != "user" {
        result.remove(0);
    }
    result
}

pub fn ai_reserved_tokens(context: &[AiContextMessage]) -> u64 {
    context
        .iter()
        .fold(9_216_u64, |sum, m| sum.saturating_add(m.content.len() as u64))
}

pub fn evaluate_ai_budget(
    day: AiBucketCount,
    month: AiBucketCount,
    reserved_tokens: u64,
    limits: &SupportAiBudgetLimits,
) -> Option<(&'static str, &'static str)> {
    if day.own >= HARD_CAP_USER_DAILY_REQUESTS.min(limits.user_daily_requests)
        || day.total >= HARD_CAP_GLOBAL_DAILY_REQUESTS.min(limits.global_daily_requests)
        || day.tokens.saturating_add(reserved_tokens)
            > HARD_CAP_GLOBAL_DAILY_TOKENS.min(limits.global_daily_tokens)
    {
        return Some(("SUPPORT_AI_LIMIT", AI_DAILY_LIMIT_MSG));
    }
    if month.own >= HARD_CAP_USER_MONTHLY_REQUESTS.min(limits.user_monthly_requests)
        || month.total >= HARD_CAP_GLOBAL_MONTHLY_REQUESTS.min(limits.global_monthly_requests)
        || month.tokens.saturating_add(reserved_tokens)
            > HARD_CAP_GLOBAL_MONTHLY_TOKENS.min(limits.global_monthly_tokens)
    {
        return Some(("SUPPORT_AI_LIMIT", AI_MONTHLY_LIMIT_MSG));
    }
    None
}

fn check_send_preconditions(
    status: &str,
    ai_lease_active: bool,
    msg_count: i32,
    admin: bool,
) -> Result<(), PgRwError> {
    if status == "closed" {
        return Err(conflict(CLOSED_CONVERSATION_MSG));
    }
    if !admin && ai_lease_active {
        return Err(conflict(AI_BUSY_SEND_MSG));
    }
    let maximum = if !admin && status == "ai" {
        MAX_USER_AI_CONVERSATION_MESSAGES
    } else {
        MAX_CONVERSATION_MESSAGES
    };
    if msg_count >= maximum {
        return Err(conflict(CONVERSATION_TOO_LONG_MSG));
    }
    Ok(())
}

fn check_status_transition(
    owner_scoped: bool,
    current_status: &str,
    target_status: &str,
) -> Result<(), PgRwError> {
    if owner_scoped && current_status == "closed" && target_status != "closed" {
        return Err(conflict(CLOSED_CONVERSATION_MSG));
    }
    Ok(())
}

fn conflict(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.into(),
        details: None,
    }
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

fn parse_u64_sum(raw: &str) -> u64 {
    raw.trim().parse::<u64>().unwrap_or(0)
}

fn clip_message_content(content: &str) -> String {
    content.chars().take(MAX_MESSAGE_CHARS).collect()
}

fn require_uuid(raw: &str) -> Result<String, PgRwError> {
    if !is_valid_uuid(raw) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(raw.to_string())
}

fn require_non_empty_user(raw: &str) -> Result<String, PgRwError> {
    if raw.trim().is_empty() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(raw.to_string())
}

pub(crate) fn map_pg_sqlstate(
    code: &str,
    constraint: Option<&str>,
    ctx: PgErrorContext,
    redacted_msg: String,
) -> PgRwError {
    match code {
        "23505" => conflict(DUPLICATE_CLIENT_MSG_ID_MSG),
        "23503" => {
            let lower = constraint.map(|c| c.to_ascii_lowercase());
            if lower
                .as_deref()
                .is_some_and(|c| c.contains("owner") || c.contains("sender") || c.contains("user"))
            {
                PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())
            } else if lower.as_deref().is_some_and(|c| c.contains("conversation")) {
                PgRwError::NotFound(NOT_FOUND_MSG.into())
            } else {
                match ctx {
                    PgErrorContext::CreateConversation | PgErrorContext::SendMessage => {
                        PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())
                    }
                    PgErrorContext::ConversationScoped => PgRwError::NotFound(NOT_FOUND_MSG.into()),
                    PgErrorContext::General => PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
                }
            }
        }
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error, ctx: PgErrorContext) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), db_err.constraint(), ctx, redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn conversation_from_row(row: &Row) -> Result<ConversationRow, PgRwError> {
    Ok(ConversationRow {
        id: row.try_get(0).map_err(decode_err)?,
        owner_id: row.try_get(1).map_err(decode_err)?,
        subject: row.try_get(2).map_err(decode_err)?,
        status: row.try_get(3).map_err(decode_err)?,
        ai_lease: row.try_get(4).map_err(decode_err)?,
        ai_lease_active: row.try_get(5).map_err(decode_err)?,
        created_at: row.try_get(6).map_err(decode_err)?,
        updated_at: row.try_get(7).map_err(decode_err)?,
    })
}

fn message_from_row(row: &Row) -> Result<SupportMessageView, PgRwError> {
    Ok(SupportMessageView {
        id: row.try_get(0).map_err(decode_err)?,
        conversation_id: row.try_get(1).map_err(decode_err)?,
        role: row.try_get(2).map_err(decode_err)?,
        content: row.try_get(3).map_err(decode_err)?,
        created_at: row.try_get(4).map_err(decode_err)?,
    })
}

fn bucket_from_row(row: &Row) -> Result<AiBucketCount, PgRwError> {
    let total: i32 = row.try_get(0).map_err(decode_err)?;
    let own: i32 = row.try_get(1).map_err(decode_err)?;
    let tokens_raw: String = row.try_get(2).map_err(decode_err)?;
    Ok(AiBucketCount {
        total: total.max(0) as u64,
        own: own.max(0) as u64,
        tokens: parse_u64_sum(&tokens_raw),
    })
}

async fn require_operator_client(client: &PgRwClient<'_>, actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into()));
    }
    let found = client
        .query_opt(sql::CHECK_OPERATOR_SQL, &[&actor_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    if found.is_none() {
        return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn require_operator_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into()));
    }
    let found = tx
        .query_opt(sql::CHECK_OPERATOR_SQL, &[&actor_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    if found.is_none() {
        return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn locked_conversation_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    id: &str,
    owner_id: Option<&str>,
) -> Result<ConversationRow, PgRwError> {
    let row = tx
        .query_opt(sql::LOCK_CONVERSATION_SQL, &[&id, &owner_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
    conversation_from_row(&row)
}

async fn detail_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    id: &str,
    owner_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let conv = locked_conversation_tx(tx, id, owner_id).await?;
    let rows = tx
        .query(sql::LIST_MESSAGES_DETAIL_SQL, &[&id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
    let mut messages = Vec::with_capacity(rows.len());
    for row in &rows {
        messages.push(message_from_row(row)?.to_json());
    }
    Ok(json!({ "conversation": conv.to_json(), "messages": messages }))
}

async fn insert_assistant_and_clear_lease_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    conversation_id: &str,
    client_message_id: &str,
    content: &str,
) -> Result<(), PgRwError> {
    let msg_id = random_uuid_v4();
    let clipped = clip_message_content(content);
    tx.execute(
        sql::INSERT_ASSISTANT_MESSAGE_SQL,
        &[&msg_id, &conversation_id, &client_message_id, &clipped],
    )
    .await
    .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
    tx.execute(sql::UPDATE_CONVERSATION_CLEAR_LEASE_SQL, &[&conversation_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
    Ok(())
}

pub fn is_operator(pool: &PgRwPool, user_id: &str) -> Result<bool, PgRwError> {
    if user_id.trim().is_empty() {
        return Ok(false);
    }
    let uid = user_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            Ok(client
                .query_opt(sql::CHECK_OPERATOR_SQL, &[&uid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .is_some())
        })
    })
}

#[cfg(test)]
mod tests;
