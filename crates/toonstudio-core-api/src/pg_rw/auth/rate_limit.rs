#![forbid(unsafe_code)]
//! 인증 이중 키(IP + 계정/토큰) SHA-256 지문 속도 제한기 (`auth-rate-limit.ts` 패리티).
//!
//! - 10분 고정 윈도우(`AUTH_RATE_LIMIT_WINDOW_MS = 600_000`), 기본 10,000개 엔트리 상한.
//! - 슬롯이 모두 활성 상태일 때는 기존 버킷을 축출하지 않고 새 식별자를 fail-closed(`Saturated`)로 거부한다.

use std::collections::HashMap;
use std::sync::Mutex;

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::pg_rw::PgRwError;

use super::{optional_non_empty, AUTH_RATE_LIMITED_MSG, AUTH_RATE_LIMIT_SATURATED_MSG};

pub const AUTH_RATE_LIMIT_WINDOW_MS: u64 = 10 * 60_000;
pub const DEFAULT_MAX_IDENTITIES: usize = 10_000;
pub const DEFAULT_SWEEP_INTERVAL_MS: u64 = 60_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthRateLimitAction {
    OauthGoogleIdtoken,
    OauthDemo,
    Signup,
    Login,
    EmailVerify,
    EmailVerificationResend,
    PasswordResetRequest,
    PasswordResetConfirm,
    AccountLink,
    AccountUnlink,
    AccountMerge,
}

impl AuthRateLimitAction {
    pub const ALL: [Self; 11] = [
        Self::OauthGoogleIdtoken,
        Self::OauthDemo,
        Self::Signup,
        Self::Login,
        Self::EmailVerify,
        Self::EmailVerificationResend,
        Self::PasswordResetRequest,
        Self::PasswordResetConfirm,
        Self::AccountLink,
        Self::AccountUnlink,
        Self::AccountMerge,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::OauthGoogleIdtoken => "oauth-google-idtoken",
            Self::OauthDemo => "oauth-demo",
            Self::Signup => "signup",
            Self::Login => "login",
            Self::EmailVerify => "email-verify",
            Self::EmailVerificationResend => "email-verification-resend",
            Self::PasswordResetRequest => "password-reset-request",
            Self::PasswordResetConfirm => "password-reset-confirm",
            Self::AccountLink => "account-link",
            Self::AccountUnlink => "account-unlink",
            Self::AccountMerge => "account-merge",
        }
    }

    pub const fn limit(self) -> u32 {
        match self {
            Self::OauthGoogleIdtoken => 30,
            Self::OauthDemo => 20,
            Self::Signup | Self::PasswordResetRequest | Self::AccountMerge => 5,
            Self::EmailVerificationResend => 3,
            Self::Login
            | Self::EmailVerify
            | Self::PasswordResetConfirm
            | Self::AccountLink
            | Self::AccountUnlink => 10,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthRateLimitSubjectKind {
    Ip,
    Account,
    Token,
}

impl AuthRateLimitSubjectKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Ip => "ip",
            Self::Account => "account",
            Self::Token => "token",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthRateLimitMode {
    Distributed,
    SingleInstanceLocal,
}

/// NestJS `resolveAuthRateLimitConfig` 패리티: 운영 환경에서는 토폴로지를 명시하지 않으면 fail-closed.
pub fn resolve_rate_limit_mode<F: Fn(&str) -> Option<String>>(
    get: F,
    upstash_enabled: bool,
) -> Result<AuthRateLimitMode, PgRwError> {
    let invalid = || PgRwError::InvalidConfig("Auth distributed rate-limit configuration is invalid.".to_string());
    let parsed_mode = match optional_non_empty(get("AUTH_RATE_LIMIT_MODE").as_deref()).as_deref() {
        None => None,
        Some("distributed") => Some(AuthRateLimitMode::Distributed),
        Some("single-instance-local") => Some(AuthRateLimitMode::SingleInstanceLocal),
        Some(_) => return Err(invalid()),
    };
    let parsed_legacy = match optional_non_empty(get("AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED").as_deref()).as_deref() {
        None => None,
        Some("true") => Some(AuthRateLimitMode::Distributed),
        Some("false") => Some(AuthRateLimitMode::SingleInstanceLocal),
        Some(_) => return Err(invalid()),
    };
    if matches!((parsed_mode, parsed_legacy), (Some(m), Some(l)) if m != l) {
        return Err(invalid());
    }
    let is_production = optional_non_empty(get("NODE_ENV").as_deref()).is_some_and(|env| env == "production");
    let default_mode = if upstash_enabled {
        AuthRateLimitMode::Distributed
    } else {
        AuthRateLimitMode::SingleInstanceLocal
    };
    let mode = parsed_mode
        .or(if is_production { None } else { parsed_legacy.or(Some(default_mode)) })
        .ok_or_else(invalid)?;
    if mode == AuthRateLimitMode::Distributed && !upstash_enabled {
        return Err(invalid());
    }
    Ok(mode)
}

pub fn create_subject_fingerprint(
    action: AuthRateLimitAction,
    subject: &str,
    kind: AuthRateLimitSubjectKind,
) -> String {
    let payload = serde_json::to_string(&["toonstudio-auth-rate-limit-v2", action.as_str(), kind.as_str(), subject])
        .expect("string tuple serialization cannot fail");
    format!("sha256:{}", sha256_hex(payload.as_bytes()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthRateLimitDecision {
    Accepted { remaining_ttl_ms: u64 },
    RateLimited { remaining_ttl_ms: u64 },
    Saturated,
}

impl AuthRateLimitDecision {
    pub const fn is_accepted(self) -> bool {
        matches!(self, Self::Accepted { .. })
    }

    pub fn into_pg_rw_error(self) -> Option<PgRwError> {
        match self {
            Self::Accepted { .. } => None,
            Self::RateLimited { .. } => Some(PgRwError::RateLimited(AUTH_RATE_LIMITED_MSG.to_string())),
            Self::Saturated => Some(PgRwError::Unavailable(AUTH_RATE_LIMIT_SATURATED_MSG.to_string())),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Entry {
    request_count: u32,
    expires_at_ms: u64,
}

struct LimiterState {
    entries: HashMap<String, Entry>,
    next_sweep_at_ms: u64,
}

impl LimiterState {
    fn sweep(&mut self, now_ms: u64, sweep_interval_ms: u64) {
        self.entries.retain(|_, entry| entry.expires_at_ms > now_ms);
        self.next_sweep_at_ms = now_ms.saturating_add(sweep_interval_ms);
    }
}

pub struct AuthRateLimiter {
    inner: Mutex<LimiterState>,
    max_identities: usize,
    sweep_interval_ms: u64,
}

impl Default for AuthRateLimiter {
    fn default() -> Self {
        Self::new()
    }
}

impl AuthRateLimiter {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(LimiterState { entries: HashMap::new(), next_sweep_at_ms: 0 }),
            max_identities: DEFAULT_MAX_IDENTITIES,
            sweep_interval_ms: DEFAULT_SWEEP_INTERVAL_MS,
        }
    }

    pub fn with_options(max_identities: usize, sweep_interval_ms: u64) -> Result<Self, PgRwError> {
        if max_identities == 0 || sweep_interval_ms == 0 {
            return Err(PgRwError::InvalidConfig(
                "rate limiter capacity and sweep interval must be positive".to_string(),
            ));
        }
        Ok(Self {
            inner: Mutex::new(LimiterState { entries: HashMap::new(), next_sweep_at_ms: 0 }),
            max_identities,
            sweep_interval_ms,
        })
    }

    pub fn identity_count(&self) -> usize {
        self.inner.lock().map_or(self.max_identities, |s| s.entries.len())
    }

    pub fn consume(&self, identity: &str, max_requests: u32, window_ms: u64) -> AuthRateLimitDecision {
        self.consume_at(identity, max_requests, window_ms, unix_timestamp_ms())
    }

    pub fn consume_at(
        &self,
        identity: &str,
        max_requests: u32,
        window_ms: u64,
        now_ms: u64,
    ) -> AuthRateLimitDecision {
        if max_requests == 0 || window_ms == 0 {
            return AuthRateLimitDecision::Saturated;
        }
        let Ok(mut state) = self.inner.lock() else {
            return AuthRateLimitDecision::Saturated;
        };
        if now_ms >= state.next_sweep_at_ms
            || (!state.entries.contains_key(identity) && state.entries.len() >= self.max_identities)
        {
            state.sweep(now_ms, self.sweep_interval_ms);
        }
        if let Some(entry) = state.entries.get(identity).copied() {
            if entry.expires_at_ms > now_ms {
                if entry.request_count >= max_requests {
                    return AuthRateLimitDecision::RateLimited {
                        remaining_ttl_ms: entry.expires_at_ms.saturating_sub(now_ms),
                    };
                }
                let updated = Entry { request_count: entry.request_count.saturating_add(1), expires_at_ms: entry.expires_at_ms };
                state.entries.insert(identity.to_string(), updated);
                return AuthRateLimitDecision::Accepted {
                    remaining_ttl_ms: updated.expires_at_ms.saturating_sub(now_ms),
                };
            }
            state.entries.remove(identity);
        }
        if state.entries.len() >= self.max_identities {
            return AuthRateLimitDecision::Saturated;
        }
        let expires_at_ms = now_ms.saturating_add(window_ms);
        state.entries.insert(identity.to_string(), Entry { request_count: 1, expires_at_ms });
        AuthRateLimitDecision::Accepted {
            remaining_ttl_ms: expires_at_ms.saturating_sub(now_ms),
        }
    }

    pub fn check_dual(
        &self,
        action: AuthRateLimitAction,
        source_ip: &str,
        secondary: Option<(AuthRateLimitSubjectKind, &str)>,
    ) -> Result<(), PgRwError> {
        match self.check_dual_at(action, source_ip, secondary, unix_timestamp_ms()).into_pg_rw_error() {
            None => Ok(()),
            Some(err) => Err(err),
        }
    }

    pub fn check_dual_at(
        &self,
        action: AuthRateLimitAction,
        source_ip: &str,
        secondary: Option<(AuthRateLimitSubjectKind, &str)>,
        now_ms: u64,
    ) -> AuthRateLimitDecision {
        let trimmed_ip = source_ip.trim();
        let ip = if trimmed_ip.is_empty() { "unknown" } else { trimmed_ip };
        let mut subjects = Vec::with_capacity(2);
        subjects.push((AuthRateLimitSubjectKind::Ip, ip));
        if let Some((kind, raw)) = secondary {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                subjects.push((kind, trimmed));
            }
        }
        self.check_subjects_at(action, &subjects, now_ms)
    }

    pub fn check_subjects_at(
        &self,
        action: AuthRateLimitAction,
        subjects: &[(AuthRateLimitSubjectKind, &str)],
        now_ms: u64,
    ) -> AuthRateLimitDecision {
        let limit = action.limit();
        let mut last = AuthRateLimitDecision::Accepted { remaining_ttl_ms: AUTH_RATE_LIMIT_WINDOW_MS };
        for &(kind, value) in subjects {
            let fingerprint = create_subject_fingerprint(action, value, kind);
            let decision = self.consume_at(&fingerprint, limit, AUTH_RATE_LIMIT_WINDOW_MS, now_ms);
            if !decision.is_accepted() {
                return decision;
            }
            last = decision;
        }
        last
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_eleven_policies_and_fingerprints_match_nestjs() {
        let expected = [
            (AuthRateLimitAction::OauthGoogleIdtoken, "oauth-google-idtoken", 30),
            (AuthRateLimitAction::OauthDemo, "oauth-demo", 20),
            (AuthRateLimitAction::Signup, "signup", 5),
            (AuthRateLimitAction::Login, "login", 10),
            (AuthRateLimitAction::EmailVerify, "email-verify", 10),
            (AuthRateLimitAction::EmailVerificationResend, "email-verification-resend", 3),
            (AuthRateLimitAction::PasswordResetRequest, "password-reset-request", 5),
            (AuthRateLimitAction::PasswordResetConfirm, "password-reset-confirm", 10),
            (AuthRateLimitAction::AccountLink, "account-link", 10),
            (AuthRateLimitAction::AccountUnlink, "account-unlink", 10),
            (AuthRateLimitAction::AccountMerge, "account-merge", 5),
        ];
        assert_eq!(AuthRateLimitAction::ALL.len(), expected.len());
        for (action, name, limit) in expected {
            assert_eq!((action.as_str(), action.limit()), (name, limit));
        }
        assert_eq!((AUTH_RATE_LIMIT_WINDOW_MS, DEFAULT_MAX_IDENTITIES), (600_000, 10_000));
        assert_eq!(
            create_subject_fingerprint(AuthRateLimitAction::Login, "203.0.113.10", AuthRateLimitSubjectKind::Ip),
            "sha256:7aee3c231360a229a3a9ea085449b5124629f79c9d1e1470ff413a3b56d35e3d"
        );
        assert_eq!(
            create_subject_fingerprint(AuthRateLimitAction::Signup, "user@example.com", AuthRateLimitSubjectKind::Account),
            "sha256:b455d188741f21aab6d115aa9a70f7a567da677a9d0a5c9dfdbdf147ebd4c32e"
        );
        assert_eq!(
            create_subject_fingerprint(AuthRateLimitAction::EmailVerify, "abc\"\\def", AuthRateLimitSubjectKind::Token),
            "sha256:55a5434ce517bc166dc3f8f1cb0b44fb741fdd2f1b027b0a26ff9aa24e713a85"
        );
    }

    #[test]
    fn enforces_fixed_window_and_saturation_fail_closed() {
        let limiter = AuthRateLimiter::with_options(2, 60_000).unwrap();
        assert_eq!(limiter.consume_at("k1", 2, 10_000, 1_000), AuthRateLimitDecision::Accepted { remaining_ttl_ms: 10_000 });
        assert_eq!(limiter.consume_at("k1", 2, 10_000, 2_000), AuthRateLimitDecision::Accepted { remaining_ttl_ms: 9_000 });
        assert_eq!(limiter.consume_at("k1", 2, 10_000, 3_000), AuthRateLimitDecision::RateLimited { remaining_ttl_ms: 8_000 });
        assert!(limiter.consume_at("k2", 1, 10_000, 3_000).is_accepted());
        assert_eq!(limiter.consume_at("k3", 1, 10_000, 4_000), AuthRateLimitDecision::Saturated);
        assert_eq!(limiter.identity_count(), 2);
        assert!(matches!(limiter.consume_at("k1", 2, 10_000, 4_500), AuthRateLimitDecision::RateLimited { .. }));
        assert!(limiter.consume_at("k3", 1, 10_000, 11_000).is_accepted());
    }

    #[test]
    fn dual_limits_and_production_mode_guards() {
        let limiter = AuthRateLimiter::new();
        for i in 0..3 {
            let ip = format!("198.51.100.{i}");
            assert!(limiter.check_dual_at(AuthRateLimitAction::EmailVerificationResend, &ip, Some((AuthRateLimitSubjectKind::Account, "victim@example.com")), 1_000).is_accepted());
        }
        assert!(matches!(
            limiter.check_dual_at(AuthRateLimitAction::EmailVerificationResend, "198.51.100.99", Some((AuthRateLimitSubjectKind::Account, "victim@example.com")), 2_000),
            AuthRateLimitDecision::RateLimited { .. }
        ));
        assert!(limiter.check_dual_at(AuthRateLimitAction::PasswordResetRequest, "198.51.100.99", Some((AuthRateLimitSubjectKind::Account, "victim@example.com")), 2_000).is_accepted());

        assert_eq!(resolve_rate_limit_mode(|_| None, false).unwrap(), AuthRateLimitMode::SingleInstanceLocal);
        assert!(resolve_rate_limit_mode(|k| (k == "NODE_ENV").then(|| "production".into()), false).is_err());
        assert!(resolve_rate_limit_mode(|k| match k { "NODE_ENV" => Some("production".into()), "AUTH_RATE_LIMIT_MODE" => Some("distributed".into()), _ => None }, false).is_err());
        assert_eq!(resolve_rate_limit_mode(|k| match k { "NODE_ENV" => Some("production".into()), "AUTH_RATE_LIMIT_MODE" => Some("single-instance-local".into()), _ => None }, false).unwrap(), AuthRateLimitMode::SingleInstanceLocal);
        assert!(resolve_rate_limit_mode(|k| match k { "AUTH_RATE_LIMIT_MODE" => Some("distributed".into()), "AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED" => Some("false".into()), _ => None }, true).is_err());
    }
}
