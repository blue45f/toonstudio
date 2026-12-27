#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 인증 저장소 공용 모듈 (자동 DDL 금지).
//!
//! - `password`: 순수 안전 Rust RFC 7914 `scrypt` (`v2` 포맷·레거시 hex 검증·정책).
//! - `tokens`: `"verificationToken"` 원타임 토큰 CRUD 및 Resend HTTP 메일 발송.
//! - `rate_limit`: 10분 고정 윈도우 이중 키(IP + 계정/토큰) SHA-256 속도 제한기.

pub mod account_merge;
pub mod credentials;
pub mod http;
mod http_credentials;
mod http_oauth;
mod http_sso;
pub mod oauth;
pub mod password;
pub mod rate_limit;
pub mod sso;
pub mod tokens;
pub mod unlink_webhooks;

use std::fmt;

use tokio_postgres::Error as PgError;

use crate::pg_rw::PgRwError;

pub const SQLSTATE_UNIQUE_VIOLATION: &str = "23505";
pub const SQLSTATE_FOREIGN_KEY_VIOLATION: &str = "23503";
pub const SQLSTATE_CHECK_VIOLATION: &str = "23514";

pub const AUTH_EMAIL_DELIVERY_FAILED_MSG: &str =
    "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.";
pub const AUTH_RATE_LIMITED_MSG: &str =
    "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
pub const AUTH_RATE_LIMIT_SATURATED_MSG: &str =
    "인증 요청 한도 검증 용량이 일시적으로 부족해요.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthPgError {
    Configuration(&'static str),
    Unavailable(String),
    RateLimited { retry_after_ms: u64 },
    Saturated,
    InvalidInput(String),
    InvalidToken,
}

impl AuthPgError {
    pub const fn status_code(&self) -> u16 {
        match self {
            Self::Configuration(_) | Self::Unavailable(_) | Self::Saturated => 503,
            Self::RateLimited { .. } => 429,
            Self::InvalidInput(_) | Self::InvalidToken => 400,
        }
    }

    pub fn into_pg_rw_error(self) -> PgRwError {
        match self {
            Self::Configuration(msg) => PgRwError::Unavailable(msg.to_string()),
            Self::Unavailable(msg) => PgRwError::Unavailable(msg),
            Self::RateLimited { .. } => PgRwError::RateLimited(AUTH_RATE_LIMITED_MSG.to_string()),
            Self::Saturated => PgRwError::Unavailable(AUTH_RATE_LIMIT_SATURATED_MSG.to_string()),
            Self::InvalidInput(msg) => PgRwError::BadRequest(msg),
            Self::InvalidToken => {
                PgRwError::BadRequest("유효하지 않거나 만료된 인증 링크예요.".to_string())
            }
        }
    }
}

impl fmt::Display for AuthPgError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Configuration(msg) => write!(f, "{msg}"),
            Self::Unavailable(msg) => write!(f, "{msg}"),
            Self::RateLimited { retry_after_ms } => {
                write!(f, "rate limited (retry_after_ms={retry_after_ms})")
            }
            Self::Saturated => write!(f, "{AUTH_RATE_LIMIT_SATURATED_MSG}"),
            Self::InvalidInput(msg) => write!(f, "{msg}"),
            Self::InvalidToken => write!(f, "invalid or expired auth token"),
        }
    }
}

impl std::error::Error for AuthPgError {}

pub fn is_pg_sqlstate(err: &PgError, expected_code: &str) -> bool {
    err.as_db_error()
        .is_some_and(|db_err| db_err.code().code() == expected_code)
}

pub fn is_unique_violation(err: &PgError) -> bool {
    is_pg_sqlstate(err, SQLSTATE_UNIQUE_VIOLATION)
}

pub fn is_foreign_key_violation(err: &PgError) -> bool {
    is_pg_sqlstate(err, SQLSTATE_FOREIGN_KEY_VIOLATION)
}

pub fn is_check_violation(err: &PgError) -> bool {
    is_pg_sqlstate(err, SQLSTATE_CHECK_VIOLATION)
}

/// 원시 SQL·DSN·자격증명 노출을 막기 위해 SQLSTATE 코드만 남기고 Unavailable로 변환한다.
pub fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => PgRwError::Unavailable(format!(
            "{context}: database error ({})",
            db_err.code().code()
        )),
        None => PgRwError::Unavailable(format!("{context}: database unavailable")),
    }
}

pub fn optional_non_empty(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub fn normalize_email(raw: &str) -> String {
    raw.trim().to_lowercase()
}

pub fn is_valid_email_basic(email: &str) -> bool {
    let trimmed = email.trim();
    if trimmed.is_empty() || trimmed.len() > 254 {
        return false;
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let mut parts = trimmed.split('@');
    let (Some(local), Some(domain), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    !local.is_empty()
        && local.len() <= 64
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !domain.contains("..")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_helpers_and_error_mappings() {
        assert_eq!(optional_non_empty(None), None);
        assert_eq!(optional_non_empty(Some("   \t ")), None);
        assert_eq!(optional_non_empty(Some("  resend ")).as_deref(), Some("resend"));

        assert_eq!(normalize_email("  User@Example.COM "), "user@example.com");
        assert!(is_valid_email_basic("creator@toonstudio.cloud"));
        assert!(!is_valid_email_basic(""));
        assert!(!is_valid_email_basic("no-at-sign.example"));
        assert!(!is_valid_email_basic("a@b@c.com"));
        assert!(!is_valid_email_basic("a@.example.com"));
        assert!(!is_valid_email_basic("a@example..com"));
        assert!(!is_valid_email_basic("a b@example.com"));

        assert_eq!(AuthPgError::Configuration("missing").status_code(), 503);
        assert_eq!(AuthPgError::Saturated.status_code(), 503);
        assert_eq!(AuthPgError::RateLimited { retry_after_ms: 1000 }.status_code(), 429);
        assert_eq!(AuthPgError::InvalidToken.status_code(), 400);
        assert!(matches!(
            AuthPgError::RateLimited { retry_after_ms: 500 }.into_pg_rw_error(),
            PgRwError::RateLimited(_)
        ));
        assert!(matches!(
            AuthPgError::Saturated.into_pg_rw_error(),
            PgRwError::Unavailable(_)
        ));
    }
}
