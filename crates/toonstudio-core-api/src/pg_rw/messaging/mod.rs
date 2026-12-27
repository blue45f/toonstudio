#![forbid(unsafe_code)]
//! `public.member_message_*` PostgreSQL 17 직접 읽기/쓰기 저장소 (16개 라우트, 자동 DDL 금지).
//!
//! - `types`: 요청·필터 열거형, 입력 구조체 및 파서.
//! - `sql`: 읽기 레인 / 쓰기 트랜잭션 SQL 정본 상수.
//! - `directory_moderation`: 사용자·팔로우·컨텍스트 helper 및 수신 설정·차단·신고 6개 라우트.
//! - `threads`: 스레드 목록·상세·읽음·보관·음소거·미읽음 집계 6개 라우트.
//! - `requests`: 메시지 요청 생성·수락·거절·전송 4개 쓰기 라우트(`with_rw_tx` 원자 잠금).

mod directory_moderation;
mod requests;
mod sql;
mod threads;
mod types;

#[cfg(test)]
mod tests;

use std::fmt;

use serde_json::{json, Value};

use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::pg_rw::PgRwError;
use crate::pg_tls::redact_pg_error_text;
use crate::security_middleware::ApiError;

pub use directory_moderation::{
    block_user, display_name, get_preferences, is_blocked_between, list_blocks, report_message,
    unblock_user, update_preferences, ContextProjection,
};
pub use requests::{accept_request, create_request, decline_request, send_message};
pub use threads::{
    archive_thread, get_thread, list_threads, mark_read, message_type_for_context, mute_thread,
    project_message_json, thread_context_for_viewer, unread_count, MessageProjectionInput,
};
pub use types::{
    parse_context_type, parse_message_kind, parse_receive_from, parse_report_reason,
    parse_request_category, parse_thread_tab, ContextType, CreateRequestInput, GetThreadQuery,
    ListThreadsQuery, MessageKind, ReceiveFrom, ReportMessageInput, ReportReason, RequestCategory,
    SendMessageInput, ThreadListTab, UpdatePreferencesInput,
};

pub const REQUEST_WINDOW_MS: u64 = 24 * 60 * 60_000;
pub const NEW_ACCOUNT_AGE_MS: u64 = 7 * 24 * 60 * 60_000;
pub const SEND_WINDOW_MS: u64 = 10 * 60_000;
pub const MAX_MUTE_MS: u64 = 365 * 24 * 60 * 60_000;
pub const EVIDENCE_WINDOW_MS: u64 = 24 * 60 * 60_000;

pub const MAX_ID_CHARS: usize = 160;
pub const REQUEST_TEXT_MAX_CHARS: usize = 300;
pub const MESSAGE_TEXT_MAX_CHARS: usize = 2_000;
pub const CONTEXT_LABEL_MAX_CHARS: usize = 160;
pub const REPORT_DETAILS_MAX_CHARS: usize = 1_000;
pub const MAX_THREAD_LIST_LIMIT: usize = 50;
pub const DEFAULT_THREAD_LIST_LIMIT: usize = 30;
pub const MAX_THREAD_LIST_OFFSET: usize = 10_000;
pub const MAX_THREAD_DETAIL_LIMIT: usize = 100;
pub const DEFAULT_THREAD_DETAIL_LIMIT: usize = 50;
pub const MAX_NEW_THREADS_STANDARD: i64 = 10;
pub const MAX_NEW_THREADS_NEW_ACCOUNT: i64 = 3;
pub const MAX_DUP_REQUEST_TEXT: i64 = 3;
pub const MAX_THREAD_MESSAGES_10M: i64 = 30;
pub const MAX_GLOBAL_MESSAGES_10M: i64 = 100;
pub const MAX_DUP_MESSAGES_24H: i64 = 5;

pub(crate) const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub(crate) const INVALID_REQUEST_MSG: &str = "메시지 요청 내용을 확인해 주세요.";
pub(crate) const CONTROL_CHAR_MSG: &str = "메시지에 제어 문자를 사용할 수 없어요.";
pub(crate) const EXTERNAL_URL_MSG: &str = "첫 메시지에는 외부 링크를 넣을 수 없어요.";
pub(crate) const CONTEXT_ID_REQUIRED_MSG: &str = "작품 또는 프로젝트 식별자가 필요해요.";
pub(crate) const CARD_CONTEXT_REQUIRED_MSG: &str = "카드 메시지에는 연결할 항목이 필요해요.";
pub(crate) const EMPTY_PREFS_MSG: &str = "변경할 설정이 없어요.";
pub(crate) const USER_NOT_FOUND_MSG: &str = "회원을 찾을 수 없어요.";
pub(crate) const THREAD_NOT_FOUND_MSG: &str = "대화를 찾을 수 없어요.";
pub(crate) const MESSAGE_NOT_FOUND_MSG: &str = "메시지를 찾을 수 없어요.";
pub(crate) const CONTEXT_NOT_FOUND_MSG: &str = "연결할 작품이나 프로젝트를 찾을 수 없어요.";
pub(crate) const INACTIVE_USER_MSG: &str = "현재 메시지를 사용할 수 없는 계정이에요.";
pub(crate) const MEMBERSHIP_FORBIDDEN_MSG: &str = "이 대화에 접근할 수 없어요.";
pub(crate) const REQUEST_RECIPIENT_ONLY_MSG: &str = "받은 메시지 요청만 처리할 수 있어요.";
pub(crate) const BLOCKED_FORBIDDEN_MSG: &str = "차단 관계에서는 메시지를 주고받을 수 없어요.";
pub(crate) const REPORT_OWN_MESSAGE_MSG: &str = "본인이 보낸 메시지는 신고할 수 없어요.";
pub(crate) const CONTEXT_ACCESS_FORBIDDEN_MSG: &str = "이 작품 또는 프로젝트를 공유할 권한이 없어요.";
pub(crate) const VERIFICATION_REQUIRED_MSG: &str =
    "이메일 인증 또는 소셜 로그인을 완료한 뒤 메시지를 보낼 수 있어요.";
pub(crate) const PREF_FOLLOWERS_MSG: &str = "상대방은 팔로워의 메시지 요청만 받고 있어요.";
pub(crate) const PREF_MUTUALS_MSG: &str = "상대방은 서로 팔로우한 회원의 요청만 받고 있어요.";
pub(crate) const PREF_NOBODY_MSG: &str = "상대방이 새 메시지 요청을 받지 않고 있어요.";
pub(crate) const SELF_CONFLICT_MSG: &str = "자신에게 메시지를 보낼 수 없어요.";
pub(crate) const THREAD_EXISTS_MSG: &str = "이미 이 회원과의 메시지 요청 또는 대화가 있어요.";
pub(crate) const INVALID_STATE_MSG: &str = "현재 대화 상태에서는 이 작업을 할 수 없어요.";
pub(crate) const ALREADY_REPORTED_MSG: &str = "이미 신고한 메시지예요.";
pub(crate) const RATE_LIMIT_MSG: &str = "메시지 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
pub(crate) const SCHEMA_UNAVAILABLE_MSG: &str =
    "메시지 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub(crate) const STORE_UNAVAILABLE_MSG: &str =
    "메시지 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub(crate) const DELETED_MESSAGE_BODY: &str = "삭제된 메시지예요.";
pub(crate) const DELETED_USER_NAME: &str = "탈퇴한 사용자";
pub(crate) const GENERAL_CONTEXT_LABEL: &str = "일반 문의";

#[cfg(test)]
pub(crate) const UTC_ISO_MS_EXPR: &str = "'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MessagingPgError {
    BadRequest(String),
    Unauthorized(String),
    Forbidden(String),
    NotFound(String),
    Conflict(String),
    RateLimited {
        reason: &'static str,
        retry_after_secs: u64,
    },
    Unavailable(String),
}

impl MessagingPgError {
    pub const fn status_code(&self) -> u16 {
        match self {
            Self::BadRequest(_) => 400,
            Self::Unauthorized(_) => 401,
            Self::Forbidden(_) => 403,
            Self::NotFound(_) => 404,
            Self::Conflict(_) => 409,
            Self::RateLimited { .. } => 429,
            Self::Unavailable(_) => 503,
        }
    }

    pub fn to_error_json(&self) -> Value {
        match self {
            Self::BadRequest(msg) => json!({ "statusCode": 400, "error": "Bad Request", "message": msg }),
            Self::Unauthorized(msg) => json!({ "statusCode": 401, "error": "Unauthorized", "message": msg }),
            Self::Forbidden(msg) => json!({ "statusCode": 403, "error": "Forbidden", "message": msg }),
            Self::NotFound(msg) => json!({ "statusCode": 404, "error": "Not Found", "message": msg }),
            Self::Conflict(msg) => json!({ "statusCode": 409, "error": "Conflict", "message": msg }),
            Self::RateLimited {
                reason,
                retry_after_secs,
            } => json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": RATE_LIMIT_MSG,
                "retryAfterSeconds": (*retry_after_secs).max(1),
                "reason": reason,
            }),
            Self::Unavailable(msg) => {
                json!({ "statusCode": 503, "error": "Service Unavailable", "message": msg })
            }
        }
    }

    pub fn to_api_error(&self) -> ApiError {
        ApiError::new(self.status_code(), self.to_error_json())
    }

    pub fn into_pg_rw_error(self) -> PgRwError {
        match self {
            Self::BadRequest(msg) => PgRwError::BadRequest(msg),
            Self::Unauthorized(msg) => PgRwError::Unauthorized(msg),
            Self::Forbidden(msg) => PgRwError::Forbidden(msg),
            Self::NotFound(msg) => PgRwError::NotFound(msg),
            Self::Conflict(msg) => PgRwError::Conflict {
                code: None,
                message: msg,
                details: None,
            },
            Self::RateLimited { .. } => PgRwError::RateLimited(RATE_LIMIT_MSG.to_string()),
            Self::Unavailable(msg) => PgRwError::Unavailable(msg),
        }
    }
}

impl fmt::Display for MessagingPgError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadRequest(msg)
            | Self::Unauthorized(msg)
            | Self::Forbidden(msg)
            | Self::NotFound(msg)
            | Self::Conflict(msg)
            | Self::Unavailable(msg) => write!(f, "{msg}"),
            Self::RateLimited { .. } => write!(f, "{RATE_LIMIT_MSG}"),
        }
    }
}

impl std::error::Error for MessagingPgError {}

impl From<PgRwError> for MessagingPgError {
    fn from(err: PgRwError) -> Self {
        match err {
            PgRwError::BadRequest(msg) => Self::BadRequest(msg),
            PgRwError::Unauthorized(msg) => Self::Unauthorized(msg),
            PgRwError::Forbidden(msg) => Self::Forbidden(msg),
            PgRwError::NotFound(msg) => Self::NotFound(msg),
            PgRwError::Conflict { message, .. } => Self::Conflict(message),
            PgRwError::RateLimited(_) => Self::RateLimited {
                reason: "rate_limited",
                retry_after_secs: 60,
            },
            // Never echo raw driver/config error text that might contain DSN, SQLSTATE, or PII.
            PgRwError::InvalidConfig(_) | PgRwError::Unavailable(_) => {
                Self::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
            }
        }
    }
}

/// Typed `with_rw_tx` exit preserving structured 429 fields without committing writes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MessagingTxExit<T> {
    Done(T),
    RateLimited {
        reason: &'static str,
        retry_after_secs: u64,
    },
    AlreadyReported,
    ThreadExists,
}

impl<T> MessagingTxExit<T> {
    pub(crate) fn into_result(self) -> Result<T, MessagingPgError> {
        match self {
            Self::Done(value) => Ok(value),
            Self::RateLimited {
                reason,
                retry_after_secs,
            } => Err(MessagingPgError::RateLimited {
                reason,
                retry_after_secs: retry_after_secs.max(1),
            }),
            Self::AlreadyReported => Err(MessagingPgError::Conflict(ALREADY_REPORTED_MSG.into())),
            Self::ThreadExists => Err(MessagingPgError::Conflict(THREAD_EXISTS_MSG.into())),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PgErrorContext {
    General,
    CreateRequest,
    ReportMessage,
    ParticipantScoped,
    UserScoped,
}

pub fn ordered_pair<'a>(first: &'a str, second: &'a str) -> (&'a str, &'a str) {
    if first < second {
        (first, second)
    } else {
        (second, first)
    }
}

pub fn build_direct_message_key(first_user_id: &str, second_user_id: &str) -> String {
    let (member_a, member_b) = ordered_pair(first_user_id, second_user_id);
    let framed = format!(
        "{}:{}{}:{}",
        member_a.encode_utf16().count(),
        member_a,
        member_b.encode_utf16().count(),
        member_b
    );
    sha256_hex(framed.as_bytes())
}

fn within_char_and_utf16_limit(text: &str, max_len: usize) -> bool {
    text.chars().count() <= max_len && text.encode_utf16().count() <= max_len
}

pub fn validate_id(raw: &str) -> Result<String, MessagingPgError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || !within_char_and_utf16_limit(trimmed, MAX_ID_CHARS) || trimmed.contains('\0') {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn require_non_empty_actor(raw: &str) -> Result<String, MessagingPgError> {
    if raw.trim().is_empty() || raw.contains('\0') {
        return Err(MessagingPgError::Unauthorized(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(raw.to_string())
}

pub fn has_control_character(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = ch as u32;
        cp != 0x0a && (cp <= 31 || (127..=159).contains(&cp) || cp == 0x200b)
    })
}

pub fn normalize_text(raw: &str, max_chars: usize) -> Result<String, MessagingPgError> {
    if !within_char_and_utf16_limit(raw, max_chars + 200) {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();
    if trimmed.is_empty() || !within_char_and_utf16_limit(trimmed, max_chars) {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    if has_control_character(trimmed) {
        return Err(MessagingPgError::BadRequest(CONTROL_CHAR_MSG.into()));
    }
    Ok(trimmed.to_string())
}

/// Pure-Rust equivalent of `/\b(?:https?:\/\/|www\.)/iu`.
pub fn contains_external_url(text: &str) -> bool {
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

pub fn validate_optional_context_label(
    raw: Option<&str>,
) -> Result<Option<String>, MessagingPgError> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if !within_char_and_utf16_limit(trimmed, CONTEXT_LABEL_MAX_CHARS) || trimmed.contains('\0') {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn validate_report_details(raw: &str) -> Result<String, MessagingPgError> {
    let trimmed = raw.trim();
    if !within_char_and_utf16_limit(trimmed, REPORT_DETAILS_MAX_CHARS) || trimmed.contains('\0') {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn is_valid_calendar_date(year: i64, month: u32, day: u32) -> bool {
    let abs_y = year.unsigned_abs();
    let leap = abs_y.is_multiple_of(4) && (!abs_y.is_multiple_of(100) || abs_y.is_multiple_of(400));
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=max_day).contains(&day)
}

pub fn validate_iso8601_offset_datetime(raw: &str) -> Result<String, MessagingPgError> {
    let trimmed = raw.trim();
    if parse_iso8601_ms(trimmed).is_none() {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    let (Some(y_str), Some(m_str), Some(d_str)) =
        (trimmed.get(0..4), trimmed.get(5..7), trimmed.get(8..10))
    else {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    };
    let (Ok(year), Ok(month), Ok(day)) = (y_str.parse::<i64>(), m_str.parse::<u32>(), d_str.parse::<u32>())
    else {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    };
    if !is_valid_calendar_date(year, month, day) {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    Ok(trimmed.to_string())
}

pub fn validate_mute_until_ms(until_ms: i64, now_ms: u64) -> Result<u64, MessagingPgError> {
    let now_i64 = i64::try_from(now_ms).unwrap_or(i64::MAX);
    let max_i64 = i64::try_from(now_ms.saturating_add(MAX_MUTE_MS)).unwrap_or(i64::MAX);
    if until_ms <= now_i64 || until_ms > max_i64 {
        return Err(MessagingPgError::Conflict(INVALID_STATE_MSG.into()));
    }
    Ok(until_ms as u64)
}

pub fn seconds_until(oldest_ms: u64, window_ms: u64, now_ms: u64) -> u64 {
    oldest_ms
        .saturating_add(window_ms)
        .saturating_sub(now_ms)
        .div_ceil(1_000)
        .max(1)
}

pub(crate) fn assemble_report_evidence<T>(
    mut before_newest_first: Vec<T>,
    target: T,
    after_oldest_first: Vec<T>,
) -> Vec<T> {
    before_newest_first.reverse();
    before_newest_first.push(target);
    before_newest_first.extend(after_oldest_first);
    before_newest_first
}

pub(crate) fn decode_json_object_text(raw: &str) -> Value {
    match serde_json::from_str::<Value>(raw) {
        Ok(val @ Value::Object(_)) => val,
        _ => json!({}),
    }
}

pub(crate) fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.to_string(),
        details: None,
    }
}

pub(crate) fn redact_messaging_error(raw: &str, dsn: &str) -> String {
    let sanitized = redact_pg_error_text(raw, dsn);
    if sanitized.contains("db error:")
        || sanitized.contains("SQLSTATE")
        || sanitized.contains("Key (")
        || sanitized.contains("DETAIL:")
        || sanitized.contains("relation ")
        || sanitized.contains("column ")
    {
        return STORE_UNAVAILABLE_MSG.to_string();
    }
    sanitized
}

pub(crate) fn map_pg_sqlstate(code: &str, ctx: PgErrorContext) -> PgRwError {
    match code {
        "23505" => conflict_err(if ctx == PgErrorContext::ReportMessage {
            ALREADY_REPORTED_MSG
        } else {
            THREAD_EXISTS_MSG
        }),
        "23503" => match ctx {
            PgErrorContext::CreateRequest | PgErrorContext::UserScoped => {
                PgRwError::NotFound(USER_NOT_FOUND_MSG.into())
            }
            PgErrorContext::ReportMessage => PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into()),
            PgErrorContext::ParticipantScoped => PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into()),
            PgErrorContext::General => PgRwError::BadRequest(INVALID_REQUEST_MSG.into()),
        },
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => {
            PgRwError::BadRequest(INVALID_REQUEST_MSG.into())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.into()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()),
    }
}

pub(crate) fn map_pg_error(err: tokio_postgres::Error, ctx: PgErrorContext) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), ctx);
    }
    let _ = redact_messaging_error(&err.to_string(), "");
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into())
}

pub(crate) fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into())
}
