#![forbid(unsafe_code)]
//! `"verificationToken"` PG17 원타임 토큰 CRUD 및 Resend HTTP 이메일 발송.
//!
//! - NestJS `auth-one-time-token.ts` / `auth-email.ts` 계약 패리티 (런타임 DDL 없음).
//! - 원본 토큰은 32바이트 CSPRNG base64url(43자), DB에는 `sha256:<hex>`만 저장.
//! - 발송 실패 시 새로 발급된 동시 요청 토큰을 보호하기 위해 실패한 단일 토큰만 폐기한다.

use std::fmt;
use std::future::Future;
use std::pin::Pin;

use bytes::Bytes;
use serde_json::{json, Value};

use crate::crypto::{base64url_encode, random_bytes, sha256_hex};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::{map_pg_unavailable, optional_non_empty, AUTH_EMAIL_DELIVERY_FAILED_MSG};

pub const RAW_TOKEN_BYTE_LEN: usize = 32;
pub const RAW_TOKEN_CHAR_LEN: usize = 43;
pub const VERIFY_EMAIL_TTL_SECS: f64 = 30.0 * 60.0;
pub const RESET_PASSWORD_TTL_SECS: f64 = 20.0 * 60.0;
pub const RESEND_EMAILS_URL: &str = "https://api.resend.com/emails";
pub const RESEND_TIMEOUT_MS: u64 = 10_000;
pub const RESEND_MAX_RESPONSE_BYTES: usize = 65_536;
const DEFAULT_WEB_APP_BASE_URL: &str = "http://localhost:5173";

pub const DELETE_PRIOR_TOKENS_SQL: &str =
    r#"DELETE FROM public."verificationToken" WHERE identifier = $1::text"#;
pub const INSERT_TOKEN_SQL: &str = r#"INSERT INTO public."verificationToken" (identifier, token, expires)
VALUES ($1::text, $2::text, (now() AT TIME ZONE 'UTC') + make_interval(secs => $3::double precision))"#;
pub const REVOKE_SINGLE_TOKEN_SQL: &str =
    r#"DELETE FROM public."verificationToken" WHERE identifier = $1::text AND token = $2::text"#;
pub const CONSUME_TOKEN_SQL: &str = r#"DELETE FROM public."verificationToken"
WHERE token = $1::text AND identifier LIKE $2::text AND expires > (now() AT TIME ZONE 'UTC')
RETURNING identifier::text"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthTokenPurpose { VerifyEmail, ResetPassword }

impl AuthTokenPurpose {
    pub const fn as_str(self) -> &'static str {
        match self { Self::VerifyEmail => "verify-email", Self::ResetPassword => "reset-password" }
    }
    pub const fn ttl_secs(self) -> f64 {
        match self { Self::VerifyEmail => VERIFY_EMAIL_TTL_SECS, Self::ResetPassword => RESET_PASSWORD_TTL_SECS }
    }
    pub const fn ttl_ms(self) -> u64 {
        match self { Self::VerifyEmail => 30 * 60_000, Self::ResetPassword => 20 * 60_000 }
    }
    pub const fn route_path(self) -> &'static str {
        match self { Self::VerifyEmail => "/auth/verify-email", Self::ResetPassword => "/auth/reset-password" }
    }
    pub const fn email_category_tag(self) -> &'static str {
        match self { Self::VerifyEmail => "verify_email", Self::ResetPassword => "reset_password" }
    }
}

pub fn token_identifier(purpose: AuthTokenPurpose, user_id: &str) -> String {
    format!("{}:{user_id}", purpose.as_str())
}

pub fn hash_auth_token(raw_token: &str) -> String {
    format!("sha256:{}", sha256_hex(raw_token.as_bytes()))
}

pub fn generate_raw_auth_token() -> Result<String, PgRwError> {
    let bytes = random_bytes(RAW_TOKEN_BYTE_LEN)
        .map_err(|_| PgRwError::Unavailable("entropy source unavailable".to_string()))?;
    Ok(base64url_encode(&bytes))
}

pub fn is_valid_raw_auth_token(value: &str) -> bool {
    value.len() == RAW_TOKEN_CHAR_LEN
        && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn parse_user_id(purpose: AuthTokenPurpose, identifier: &str) -> Option<&str> {
    let prefix = format!("{}:", purpose.as_str());
    identifier.strip_prefix(&prefix).filter(|id| !id.is_empty())
}

pub async fn issue_token_in_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    purpose: AuthTokenPurpose,
    user_id: &str,
) -> Result<String, PgRwError> {
    if user_id.trim().is_empty() {
        return Err(PgRwError::BadRequest("유효하지 않은 사용자 식별자예요.".to_string()));
    }
    let raw_token = generate_raw_auth_token()?;
    let identifier = token_identifier(purpose, user_id);
    let token_hash = hash_auth_token(&raw_token);
    let ttl_secs = purpose.ttl_secs();
    tx.execute(DELETE_PRIOR_TOKENS_SQL, &[&identifier])
        .await
        .map_err(|e| map_pg_unavailable("auth.tokens.delete_prior", e))?;
    tx.execute(INSERT_TOKEN_SQL, &[&identifier, &token_hash, &ttl_secs])
        .await
        .map_err(|e| map_pg_unavailable("auth.tokens.insert", e))?;
    Ok(raw_token)
}

pub fn issue_token(pool: &PgRwPool, purpose: AuthTokenPurpose, user_id: &str) -> Result<String, PgRwError> {
    let user_id = user_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move { issue_token_in_tx(tx, purpose, &user_id).await }))
}

pub async fn revoke_token_with_client(
    client: &PgRwClient<'_>,
    purpose: AuthTokenPurpose,
    user_id: &str,
    raw_token: &str,
) -> Result<u64, PgRwError> {
    let identifier = token_identifier(purpose, user_id);
    let token_hash = hash_auth_token(raw_token);
    client
        .execute(REVOKE_SINGLE_TOKEN_SQL, &[&identifier, &token_hash])
        .await
        .map_err(|e| map_pg_unavailable("auth.tokens.revoke", e))
}

pub fn revoke_token(pool: &PgRwPool, purpose: AuthTokenPurpose, user_id: &str, raw_token: &str) -> Result<u64, PgRwError> {
    let (user_id, raw_token) = (user_id.to_string(), raw_token.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { revoke_token_with_client(&PgRwClient::Tx(tx), purpose, &user_id, &raw_token).await })
    })
}

pub async fn consume_token_in_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    purpose: AuthTokenPurpose,
    raw_token: &str,
) -> Result<Option<String>, PgRwError> {
    if !is_valid_raw_auth_token(raw_token) {
        return Ok(None);
    }
    let token_hash = hash_auth_token(raw_token);
    let pattern = format!("{}:%", purpose.as_str());
    let Some(row) = tx
        .query_opt(CONSUME_TOKEN_SQL, &[&token_hash, &pattern])
        .await
        .map_err(|e| map_pg_unavailable("auth.tokens.consume", e))?
    else {
        return Ok(None);
    };
    let identifier: String = row
        .try_get(0)
        .map_err(|e| map_pg_unavailable("auth.tokens.consume_decode", e))?;
    Ok(parse_user_id(purpose, &identifier).map(str::to_string))
}

pub fn consume_token_with<F, T>(
    pool: &PgRwPool,
    purpose: AuthTokenPurpose,
    raw_token: &str,
    apply: F,
) -> Result<Option<T>, PgRwError>
where
    T: 'static,
    F: 'static
        + for<'tx> FnOnce(
            &'tx deadpool_postgres::Transaction<'tx>,
            String,
        ) -> Pin<Box<dyn Future<Output = Result<T, PgRwError>> + 'tx>>,
{
    if !is_valid_raw_auth_token(raw_token) {
        return Ok(None);
    }
    let raw_token = raw_token.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(user_id) = consume_token_in_tx(tx, purpose, &raw_token).await? else {
                return Ok(None);
            };
            apply(tx, user_id).await.map(Some)
        })
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthEmailProvider { Disabled, Resend }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthEmailAvailabilityReason { Configured, Disabled, MissingKey, MissingSender, InvalidConfiguration }

impl AuthEmailAvailabilityReason {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Configured => "configured",
            Self::Disabled => "disabled",
            Self::MissingKey => "missing-key",
            Self::MissingSender => "missing-sender",
            Self::InvalidConfiguration => "invalid-configuration",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuthEmailAvailability { pub available: bool, pub reason: AuthEmailAvailabilityReason }
impl AuthEmailAvailability {
    pub fn to_json(self) -> Value { json!({ "available": self.available, "reason": self.reason.as_str() }) }
}

#[derive(Clone, PartialEq, Eq)]
pub struct AuthEmailConfig {
    pub provider: AuthEmailProvider,
    api_key: Option<String>,
    pub from: Option<String>,
    pub reply_to: Option<String>,
    pub web_app_base_url: String,
}
impl fmt::Debug for AuthEmailConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AuthEmailConfig")
            .field("provider", &self.provider)
            .field("api_key", &self.api_key.as_ref().map(|_| "[REDACTED]"))
            .field("from", &self.from)
            .field("reply_to", &self.reply_to)
            .field("web_app_base_url", &self.web_app_base_url)
            .finish()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthEmailError { NotConfigured, Delivery(Option<u16>) }
impl AuthEmailError {
    pub const fn status_code(self) -> u16 { 503 }
    pub fn reason_code(self) -> String {
        match self {
            Self::NotConfigured => "configuration".to_string(),
            Self::Delivery(Some(status)) => format!("provider-{status}"),
            Self::Delivery(None) => "provider-network".to_string(),
        }
    }
    pub fn into_pg_rw_error(self) -> PgRwError { PgRwError::Unavailable(AUTH_EMAIL_DELIVERY_FAILED_MSG.to_string()) }
}
impl fmt::Display for AuthEmailError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotConfigured => write!(f, "authentication email delivery is not configured"),
            Self::Delivery(Some(status)) => write!(f, "authentication email delivery failed ({status})"),
            Self::Delivery(None) => write!(f, "authentication email delivery failed"),
        }
    }
}
impl std::error::Error for AuthEmailError {}

fn select_provider_name(explicit: Option<&str>, has_key: bool, has_from: bool) -> String {
    optional_non_empty(explicit).unwrap_or_else(|| {
        if has_key || has_from { "resend".to_string() } else { "disabled".to_string() }
    })
}

impl AuthEmailConfig {
    pub fn from_env() -> Result<Self, AuthEmailError> {
        Self::from_env_fn(|key| std::env::var(key).ok())
    }

    pub fn from_env_fn<F: Fn(&str) -> Option<String>>(get: F) -> Result<Self, AuthEmailError> {
        let api_key = optional_non_empty(get("RESEND_API_KEY").as_deref());
        let from = optional_non_empty(get("AUTH_EMAIL_FROM").as_deref());
        let reply_to = optional_non_empty(get("AUTH_EMAIL_REPLY_TO").as_deref());
        let selected = select_provider_name(
            get("AUTH_EMAIL_PROVIDER").as_deref(),
            api_key.is_some(),
            from.is_some(),
        );
        let provider = match selected.as_str() {
            "disabled" => AuthEmailProvider::Disabled,
            "resend" => AuthEmailProvider::Resend,
            _ => return Err(AuthEmailError::NotConfigured),
        };
        let web_app_base_url = optional_non_empty(get("WEB_APP_BASE_URL").as_deref())
            .unwrap_or_else(|| DEFAULT_WEB_APP_BASE_URL.to_string())
            .trim_end_matches('/')
            .to_string();
        if provider == AuthEmailProvider::Resend
            && (api_key.is_none() || from.is_none() || !is_valid_http_base_url(&web_app_base_url))
        {
            return Err(AuthEmailError::NotConfigured);
        }
        Ok(Self { provider, api_key, from, reply_to, web_app_base_url })
    }

    pub fn availability_from_env_fn<F: Fn(&str) -> Option<String>>(get: F) -> AuthEmailAvailability {
        let key = optional_non_empty(get("RESEND_API_KEY").as_deref());
        let sender = optional_non_empty(get("AUTH_EMAIL_FROM").as_deref());
        let selected = select_provider_name(
            get("AUTH_EMAIL_PROVIDER").as_deref(),
            key.is_some(),
            sender.is_some(),
        );
        let reason = match selected.as_str() {
            "disabled" => AuthEmailAvailabilityReason::Disabled,
            "resend" if key.is_none() => AuthEmailAvailabilityReason::MissingKey,
            "resend" if sender.is_none() => AuthEmailAvailabilityReason::MissingSender,
            "resend" if Self::from_env_fn(&get).is_ok() => AuthEmailAvailabilityReason::Configured,
            _ => AuthEmailAvailabilityReason::InvalidConfiguration,
        };
        AuthEmailAvailability { available: reason == AuthEmailAvailabilityReason::Configured, reason }
    }

    pub fn is_configured(&self) -> bool { self.ensure_resend_ready().is_ok() }

    pub fn ensure_resend_ready(&self) -> Result<(&str, &str), AuthEmailError> {
        if self.provider != AuthEmailProvider::Resend || !is_valid_http_base_url(&self.web_app_base_url) {
            return Err(AuthEmailError::NotConfigured);
        }
        let api_key = self.api_key.as_deref().filter(|v| !v.is_empty()).ok_or(AuthEmailError::NotConfigured)?;
        let from = self.from.as_deref().filter(|v| !v.is_empty()).ok_or(AuthEmailError::NotConfigured)?;
        Ok((api_key, from))
    }
}

fn build_auth_email_copy(purpose: AuthTokenPurpose) -> (&'static str, &'static str, &'static str, &'static str) {
    if purpose == AuthTokenPurpose::VerifyEmail {
        ("[ToonStudio] 이메일 주소를 확인해 주세요", "이메일 주소 확인", "아래 버튼을 눌러 이메일 주소를 확인하면 가입이 완료돼요.", "30분")
    } else {
        ("[ToonStudio] 비밀번호를 재설정해 주세요", "비밀번호 재설정", "아래 버튼을 눌러 새 비밀번호를 설정해 주세요.", "20분")
    }
}

pub fn build_auth_email_request(
    config: &AuthEmailConfig,
    purpose: AuthTokenPurpose,
    to: &str,
    raw_token: &str,
) -> Result<OutboundRequest, AuthEmailError> {
    let (api_key, from) = config.ensure_resend_ready()?;
    let link = format!("{}{}?token={}", config.web_app_base_url.trim_end_matches('/'), purpose.route_path(), encode_uri_component(raw_token));
    let (subject, heading, instruction, expiry) = build_auth_email_copy(purpose);
    let text = format!("{heading}\n\n{instruction}\n{link}\n\n이 링크는 {expiry} 동안 한 번만 사용할 수 있어요.\n본인이 요청하지 않았다면 이 메일을 무시해 주세요.");
    let safe_link = escape_html(&link);
    let html = format!(
        "<!doctype html><html lang=\"ko\"><body style=\"margin:0;background:#f6f5f2;color:#211f1c;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif\"><div style=\"max-width:560px;margin:0 auto;padding:40px 20px\"><div style=\"background:#fff;border:1px solid #dedbd5;border-radius:18px;padding:32px\"><p style=\"margin:0 0 8px;font-size:13px;font-weight:700;color:#e4542f\">TOONSTUDIO</p><h1 style=\"margin:0 0 18px;font-size:24px\">{heading}</h1><p style=\"margin:0 0 24px;line-height:1.7\">{instruction}</p><p style=\"margin:0 0 24px\"><a href=\"{safe_link}\" style=\"display:inline-block;padding:13px 20px;border-radius:10px;background:#e4542f;color:#fff;text-decoration:none;font-weight:700\">{heading}</a></p><p style=\"margin:0;color:#6b665f;font-size:13px;line-height:1.7\">이 링크는 {expiry} 동안 한 번만 사용할 수 있어요.<br>본인이 요청하지 않았다면 이 메일을 무시해 주세요.</p></div></div></body></html>"
    );
    let mut payload = json!({
        "from": from, "to": [to], "subject": subject, "text": text, "html": html,
        "tags": [{ "name": "category", "value": purpose.email_category_tag() }],
    });
    if let (Some(reply_to), Some(obj)) = (config.reply_to.as_deref(), payload.as_object_mut()) {
        obj.insert("reply_to".to_string(), Value::String(reply_to.to_string()));
    }
    let mut idempotency_key = format!("auth-{}-{}", purpose.as_str(), sha256_hex(raw_token.as_bytes()));
    idempotency_key.truncate(256);
    Ok(OutboundRequest {
        method: "POST".to_string(),
        url: RESEND_EMAILS_URL.to_string(),
        headers: vec![
            ("Authorization".to_string(), format!("Bearer {api_key}")),
            ("Content-Type".to_string(), "application/json".to_string()),
            ("Idempotency-Key".to_string(), idempotency_key),
        ],
        body: Some(Bytes::from(payload.to_string())),
        timeout_ms: RESEND_TIMEOUT_MS,
        max_response_bytes: RESEND_MAX_RESPONSE_BYTES,
    })
}

pub fn send_auth_email(
    config: &AuthEmailConfig,
    client: &dyn OutboundHttpClient,
    purpose: AuthTokenPurpose,
    to: &str,
    raw_token: &str,
) -> Result<String, AuthEmailError> {
    let request = build_auth_email_request(config, purpose, to, raw_token)?;
    let response = client.execute(&request).map_err(|_| AuthEmailError::Delivery(None))?;
    if !(200..=299).contains(&response.status) {
        return Err(AuthEmailError::Delivery(Some(response.status)));
    }
    let payload: Value = serde_json::from_slice(&response.body)
        .map_err(|_| AuthEmailError::Delivery(Some(response.status)))?;
    payload
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .ok_or(AuthEmailError::Delivery(Some(response.status)))
}

/// 설정 검증(fail-closed 503) -> 토큰 발급 -> 메일 발송 -> 실패 시 해당 단일 토큰만 폐기.
pub fn deliver_auth_challenge(
    pool: &PgRwPool,
    config: &AuthEmailConfig,
    client: &dyn OutboundHttpClient,
    purpose: AuthTokenPurpose,
    user_id: &str,
    to: &str,
) -> Result<String, PgRwError> {
    config.ensure_resend_ready().map_err(AuthEmailError::into_pg_rw_error)?;
    let raw_token = issue_token(pool, purpose, user_id)?;
    match send_auth_email(config, client, purpose, to, &raw_token) {
        Ok(provider_message_id) => Ok(provider_message_id),
        Err(err) => {
            let _ = revoke_token(pool, purpose, user_id, &raw_token);
            Err(err.into_pg_rw_error())
        }
    }
}

fn is_valid_http_base_url(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        && url::Url::parse(value)
            .ok()
            .is_some_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

fn escape_html(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"), '<' => out.push_str("&lt;"), '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"), '\'' => out.push_str("&#39;"), _ => out.push(ch),
        }
    }
    out
}

fn encode_uri_component(value: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(value.len());
    for &b in value.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundError, OutboundResponse};
    use std::sync::Mutex;

    struct MockOutbound {
        captured: Mutex<Option<OutboundRequest>>,
        result: Mutex<Option<Result<OutboundResponse, OutboundError>>>,
    }
    impl MockOutbound {
        fn with_response(status: u16, body: &'static str) -> Self {
            Self {
                captured: Mutex::new(None),
                result: Mutex::new(Some(Ok(OutboundResponse { status, headers: vec![], body: Bytes::from_static(body.as_bytes()) }))),
            }
        }
        fn with_error(err: OutboundError) -> Self {
            Self { captured: Mutex::new(None), result: Mutex::new(Some(Err(err))) }
        }
    }
    impl OutboundHttpClient for MockOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            *self.captured.lock().unwrap() = Some(req.clone());
            self.result.lock().unwrap().take().unwrap()
        }
    }

    fn configured_email() -> AuthEmailConfig {
        AuthEmailConfig::from_env_fn(|k| match k {
            "AUTH_EMAIL_PROVIDER" => Some("resend".to_string()),
            "RESEND_API_KEY" => Some("re_secret_fixture_key".to_string()),
            "AUTH_EMAIL_FROM" => Some("ToonStudio <account@toonstudio.cloud>".to_string()),
            "AUTH_EMAIL_REPLY_TO" => Some("help@toonstudio.cloud".to_string()),
            "WEB_APP_BASE_URL" => Some("https://www.toonstudio.cloud/".to_string()),
            _ => None,
        }).unwrap()
    }

    #[test]
    fn token_identifier_hash_validation_and_sql_contracts() {
        let raw = "A".repeat(43);
        assert_eq!(hash_auth_token(&raw), "sha256:0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a");
        assert_eq!(token_identifier(AuthTokenPurpose::VerifyEmail, "u1"), "verify-email:u1");
        assert_eq!(token_identifier(AuthTokenPurpose::ResetPassword, "u1"), "reset-password:u1");
        assert_eq!((AuthTokenPurpose::VerifyEmail.ttl_ms(), AuthTokenPurpose::ResetPassword.ttl_ms()), (1_800_000, 1_200_000));
        assert_eq!(parse_user_id(AuthTokenPurpose::VerifyEmail, "verify-email:u1"), Some("u1"));
        assert_eq!(parse_user_id(AuthTokenPurpose::VerifyEmail, "verify-email:"), None);
        assert_eq!(parse_user_id(AuthTokenPurpose::VerifyEmail, "reset-password:u1"), None);
        assert!(is_valid_raw_auth_token(&generate_raw_auth_token().unwrap()));
        assert!(!is_valid_raw_auth_token("too-short"));
        assert!(!is_valid_raw_auth_token(&format!("{}=", "A".repeat(42))));
        for sql in [DELETE_PRIOR_TOKENS_SQL, INSERT_TOKEN_SQL, REVOKE_SINGLE_TOKEN_SQL, CONSUME_TOKEN_SQL] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE ") && !upper.contains("ALTER ") && !upper.contains("DROP "));
            assert!(sql.contains(r#"public."verificationToken""#));
        }
        assert!(CONSUME_TOKEN_SQL.contains("RETURNING identifier::text"));
        assert!(CONSUME_TOKEN_SQL.contains("expires > (now() AT TIME ZONE 'UTC')"));
    }

    #[test]
    fn email_config_availability_and_debug_redaction() {
        let cfg = configured_email();
        assert!(cfg.is_configured());
        assert!(!format!("{cfg:?}").contains("re_secret_fixture_key"));
        assert_eq!(cfg.web_app_base_url, "https://www.toonstudio.cloud");
        type EnvFn = fn(&str) -> Option<String>;
        let cases: &[(EnvFn, AuthEmailAvailabilityReason)] = &[
            (|_| None, AuthEmailAvailabilityReason::Disabled),
            (|k| (k == "AUTH_EMAIL_PROVIDER").then(|| "resend".into()), AuthEmailAvailabilityReason::MissingKey),
            (|k| match k { "AUTH_EMAIL_PROVIDER" => Some("resend".into()), "RESEND_API_KEY" => Some("k".into()), _ => None }, AuthEmailAvailabilityReason::MissingSender),
            (|k| match k { "RESEND_API_KEY" => Some("k".into()), "AUTH_EMAIL_FROM" => Some("s@x.test".into()), "WEB_APP_BASE_URL" => Some("not-a-url".into()), _ => None }, AuthEmailAvailabilityReason::InvalidConfiguration),
            (|k| (k == "AUTH_EMAIL_PROVIDER").then(|| "unknown".into()), AuthEmailAvailabilityReason::InvalidConfiguration),
        ];
        for &(env, expected) in cases {
            assert_eq!(AuthEmailConfig::availability_from_env_fn(env).reason, expected);
        }
    }

    #[test]
    fn send_auth_email_matches_resend_contract_and_fails_closed() {
        let (cfg, raw) = (configured_email(), "A".repeat(43));
        let mock = MockOutbound::with_response(200, r#"{"id":"email_123"}"#);
        assert_eq!(send_auth_email(&cfg, &mock, AuthTokenPurpose::ResetPassword, "u@example.test", &raw).unwrap(), "email_123");
        let req = mock.captured.lock().unwrap().clone().unwrap();
        assert_eq!((req.method.as_str(), req.url.as_str(), req.timeout_ms), ("POST", RESEND_EMAILS_URL, 10_000));
        assert!(req.headers.iter().any(|(k, v)| k == "Authorization" && v == "Bearer re_secret_fixture_key"));
        assert!(req.headers.iter().any(|(k, v)| k == "Idempotency-Key" && v == "auth-reset-password-0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a"));
        let body: Value = serde_json::from_slice(req.body.as_ref().unwrap()).unwrap();
        assert_eq!((body["reply_to"].as_str(), body["tags"][0]["value"].as_str()), (Some("help@toonstudio.cloud"), Some("reset_password")));
        assert!(body["html"].as_str().unwrap().contains("https://www.toonstudio.cloud/auth/reset-password?token="));

        let disabled = AuthEmailConfig::from_env_fn(|_| None).unwrap();
        assert_eq!(send_auth_email(&disabled, &MockOutbound::with_response(200, r#"{"id":"x"}"#), AuthTokenPurpose::VerifyEmail, "u@example.test", &raw), Err(AuthEmailError::NotConfigured));
        assert_eq!(AuthEmailError::NotConfigured.status_code(), 503);
        assert_eq!(send_auth_email(&cfg, &MockOutbound::with_response(429, "{}"), AuthTokenPurpose::VerifyEmail, "u@example.test", &raw), Err(AuthEmailError::Delivery(Some(429))));
        assert_eq!(send_auth_email(&cfg, &MockOutbound::with_error(OutboundError::Timeout), AuthTokenPurpose::VerifyEmail, "u@example.test", &raw), Err(AuthEmailError::Delivery(None)));
        assert_eq!(send_auth_email(&cfg, &MockOutbound::with_response(200, r#"{"id":""}"#), AuthTokenPurpose::VerifyEmail, "u@example.test", &raw), Err(AuthEmailError::Delivery(Some(200))));
        assert_eq!(escape_html("<a href=\"x&'y\">"), "&lt;a href=&quot;x&amp;&#39;y&quot;&gt;");
    }
}
