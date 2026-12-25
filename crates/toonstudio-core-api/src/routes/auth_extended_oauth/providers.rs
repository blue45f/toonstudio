#![forbid(unsafe_code)]
//! OAuth 2.0 제공자 설정(NestJS 정본 환경변수 패리티), 인가 URL 생성, 코드 교환 및 프로필 정규화.

use bytes::Bytes;
use serde_json::Value;

use super::jwks::{
    apple_nonce_for_state, create_apple_client_secret, normalize_email, parse_p256_private_key_pem,
};
use crate::config::ServerConfig;
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};

const OAUTH_STATE_SECRET_MIN_BYTES: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OAuthProvider {
    Google,
    Apple,
    Github,
    Kakao,
    Naver,
}

impl OAuthProvider {
    pub(crate) fn parse(raw: &str) -> Option<Self> {
        match raw {
            "google" => Some(Self::Google),
            "apple" => Some(Self::Apple),
            "github" => Some(Self::Github),
            "kakao" => Some(Self::Kakao),
            "naver" => Some(Self::Naver),
            _ => None,
        }
    }

    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::Google => "google",
            Self::Apple => "apple",
            Self::Github => "github",
            Self::Kakao => "kakao",
            Self::Naver => "naver",
        }
    }

    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::Google => "Google",
            Self::Apple => "Apple",
            Self::Github => "GitHub",
            Self::Kakao => "카카오",
            Self::Naver => "네이버",
        }
    }

    pub(crate) const fn demo_identity(self) -> (&'static str, &'static str) {
        match self {
            Self::Google => ("구글 데모 사용자", "demo.google@webdex.local"),
            Self::Apple => ("Apple 사용자", "demo.apple@webdex.local"),
            Self::Github => ("GitHub 데모 사용자", "demo.github@webdex.local"),
            Self::Kakao => ("카카오 데모 사용자", "demo.kakao@webdex.local"),
            Self::Naver => ("네이버 데모 사용자", "demo.naver@webdex.local"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OAuthProviderMode {
    OAuth,
    Demo,
    Disabled,
}

impl OAuthProviderMode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::OAuth => "oauth",
            Self::Demo => "demo",
            Self::Disabled => "disabled",
        }
    }
}

pub(crate) fn is_demo_enabled(env: &OAuthEnv, config: &ServerConfig) -> bool {
    !config.is_production() && env.social_demo_enabled
}

#[derive(Debug, Clone, Default)]
pub(crate) struct OAuthEnv {
    pub google_client_id: Option<String>,
    pub google_client_secret: Option<String>,
    pub github_client_id: Option<String>,
    pub github_client_secret: Option<String>,
    pub kakao_client_id: Option<String>,
    pub kakao_client_secret: Option<String>,
    pub kakao_account_email_scope: bool,
    pub naver_client_id: Option<String>,
    pub naver_client_secret: Option<String>,
    pub apple_service_id: Option<String>,
    pub apple_team_id: Option<String>,
    pub apple_key_id: Option<String>,
    pub apple_private_key: Option<String>,
    pub redirect_base_url: Option<String>,
    pub web_app_base_url: Option<String>,
    pub auth_state_secret_raw: Option<String>,
    pub social_demo_enabled: bool,
}

impl OAuthEnv {
    pub(crate) fn from_process_env() -> Self {
        Self::from_map(|k| std::env::var(k).ok())
    }

    pub(crate) fn from_map<F>(get: F) -> Self
    where
        F: Fn(&str) -> Option<String>,
    {
        let first = |keys: &[&str]| -> Option<String> {
            keys.iter().find_map(|k| {
                get(k)
                    .map(|v| v.trim().to_string())
                    .filter(|v| !v.is_empty())
            })
        };
        Self {
            google_client_id: first(&["GOOGLE_OAUTH_CLIENT_ID", "OAUTH_GOOGLE_CLIENT_ID"]),
            google_client_secret: first(&[
                "GOOGLE_OAUTH_CLIENT_SECRET",
                "OAUTH_GOOGLE_CLIENT_SECRET",
            ]),
            github_client_id: first(&["GITHUB_OAUTH_CLIENT_ID", "OAUTH_GITHUB_CLIENT_ID"]),
            github_client_secret: first(&[
                "GITHUB_OAUTH_CLIENT_SECRET",
                "OAUTH_GITHUB_CLIENT_SECRET",
            ]),
            kakao_client_id: first(&[
                "KAKAO_REST_API_KEY",
                "KAKAO_OAUTH_CLIENT_ID",
                "OAUTH_KAKAO_CLIENT_ID",
            ]),
            kakao_client_secret: first(&[
                "KAKAO_CLIENT_SECRET",
                "KAKAO_OAUTH_CLIENT_SECRET",
                "OAUTH_KAKAO_CLIENT_SECRET",
            ]),
            kakao_account_email_scope: first(&["KAKAO_ACCOUNT_EMAIL_SCOPE_ENABLED"]).as_deref()
                == Some("true"),
            naver_client_id: first(&[
                "NAVER_OAUTH_CLIENT_ID",
                "NAVER_CLIENT_ID",
                "OAUTH_NAVER_CLIENT_ID",
            ]),
            naver_client_secret: first(&[
                "NAVER_OAUTH_CLIENT_SECRET",
                "NAVER_CLIENT_SECRET",
                "OAUTH_NAVER_CLIENT_SECRET",
            ]),
            apple_service_id: first(&[
                "APPLE_SERVICE_ID",
                "APPLE_CLIENT_ID",
                "OAUTH_APPLE_CLIENT_ID",
            ]),
            apple_team_id: first(&["APPLE_TEAM_ID"]),
            apple_key_id: first(&["APPLE_KEY_ID"]),
            apple_private_key: first(&["APPLE_PRIVATE_KEY"]),
            redirect_base_url: first(&["OAUTH_REDIRECT_BASE_URL"]),
            web_app_base_url: first(&["WEB_APP_BASE_URL"]),
            auth_state_secret_raw: get("AUTH_STATE_SECRET").filter(|v| !v.trim().is_empty()),
            social_demo_enabled: first(&["AUTH_SOCIAL_DEMO_ENABLED"]).as_deref() == Some("true"),
        }
    }

    pub(crate) fn client_id(&self, p: OAuthProvider) -> Option<&str> {
        match p {
            OAuthProvider::Google => self.google_client_id.as_deref(),
            OAuthProvider::Apple => self.apple_service_id.as_deref(),
            OAuthProvider::Github => self.github_client_id.as_deref(),
            OAuthProvider::Kakao => self.kakao_client_id.as_deref(),
            OAuthProvider::Naver => self.naver_client_id.as_deref(),
        }
    }

    pub(crate) fn client_secret(&self, p: OAuthProvider) -> Option<&str> {
        match p {
            OAuthProvider::Google => self.google_client_secret.as_deref(),
            OAuthProvider::Apple => None,
            OAuthProvider::Github => self.github_client_secret.as_deref(),
            OAuthProvider::Kakao => self.kakao_client_secret.as_deref(),
            OAuthProvider::Naver => self.naver_client_secret.as_deref(),
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct NormalizedOAuthProfile {
    pub provider_account_id: String,
    pub email: Option<String>,
    pub email_verified: bool,
    pub name: Option<String>,
    pub image: Option<String>,
}

fn is_valid_apple_service_id(v: &str) -> bool {
    (3..=255).contains(&v.len())
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
}

fn is_valid_apple_ten_char_id(v: &str) -> bool {
    v.len() == 10
        && v.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub(crate) fn resolve_apple_credentials(env: &OAuthEnv) -> Option<([u8; 32], &str, &str, &str)> {
    let client_id = env.apple_service_id.as_deref()?;
    let team_id = env.apple_team_id.as_deref()?;
    let key_id = env.apple_key_id.as_deref()?;
    let pem = env.apple_private_key.as_deref()?;
    if !is_valid_apple_service_id(client_id)
        || !is_valid_apple_ten_char_id(team_id)
        || !is_valid_apple_ten_char_id(key_id)
    {
        return None;
    }
    let scalar = parse_p256_private_key_pem(pem).ok()?;
    Some((scalar, client_id, team_id, key_id))
}

pub(crate) fn provider_mode(
    p: OAuthProvider,
    env: &OAuthEnv,
    config: &ServerConfig,
) -> OAuthProviderMode {
    match p {
        OAuthProvider::Google => {
            if env.google_client_id.is_some() {
                OAuthProviderMode::OAuth
            } else {
                OAuthProviderMode::Disabled
            }
        }
        OAuthProvider::Apple => {
            if resolve_apple_credentials(env).is_some() {
                OAuthProviderMode::OAuth
            } else {
                OAuthProviderMode::Disabled
            }
        }
        OAuthProvider::Github => {
            if env.github_client_id.is_some() && env.github_client_secret.is_some() {
                OAuthProviderMode::OAuth
            } else {
                OAuthProviderMode::Disabled
            }
        }
        OAuthProvider::Kakao | OAuthProvider::Naver => {
            if env.client_id(p).is_some() && env.client_secret(p).is_some() {
                OAuthProviderMode::OAuth
            } else if is_demo_enabled(env, config) {
                OAuthProviderMode::Demo
            } else {
                OAuthProviderMode::Disabled
            }
        }
    }
}

pub(crate) fn is_authorization_code_flow_configured(p: OAuthProvider, env: &OAuthEnv) -> bool {
    match p {
        OAuthProvider::Apple => resolve_apple_credentials(env).is_some(),
        _ => env.client_id(p).is_some() && env.client_secret(p).is_some(),
    }
}

pub(crate) fn resolve_state_secret(
    env: &OAuthEnv,
    config: &ServerConfig,
) -> Result<String, &'static str> {
    if let Some(raw) = env.auth_state_secret_raw.as_deref() {
        let trimmed = raw.trim();
        if config.is_production()
            && (raw != trimmed || trimmed.len() < OAUTH_STATE_SECRET_MIN_BYTES)
        {
            return Err("invalid_auth_state_secret");
        }
        return Ok(trimmed.to_string());
    }
    Ok(config.auth_session_secret.clone())
}

pub(crate) fn redirect_uri(p: OAuthProvider, env: &OAuthEnv) -> String {
    let base = env
        .redirect_base_url
        .as_deref()
        .unwrap_or("http://localhost:4001")
        .trim_end_matches('/');
    format!("{base}/api/auth/oauth/{}/callback", p.as_str())
}

fn authorize_endpoint(p: OAuthProvider) -> &'static str {
    match p {
        OAuthProvider::Google => "https://accounts.google.com/o/oauth2/v2/auth",
        OAuthProvider::Apple => "https://appleid.apple.com/auth/authorize",
        OAuthProvider::Github => "https://github.com/login/oauth/authorize",
        OAuthProvider::Kakao => "https://kauth.kakao.com/oauth/authorize",
        OAuthProvider::Naver => "https://nid.naver.com/oauth2.0/authorize",
    }
}

fn token_endpoint(p: OAuthProvider) -> &'static str {
    match p {
        OAuthProvider::Google => "https://oauth2.googleapis.com/token",
        OAuthProvider::Apple => "https://appleid.apple.com/auth/token",
        OAuthProvider::Github => "https://github.com/login/oauth/access_token",
        OAuthProvider::Kakao => "https://kauth.kakao.com/oauth/token",
        OAuthProvider::Naver => "https://nid.naver.com/oauth2.0/token",
    }
}

fn userinfo_endpoint(p: OAuthProvider) -> &'static str {
    match p {
        OAuthProvider::Google => "https://openidconnect.googleapis.com/v1/userinfo",
        OAuthProvider::Apple => "https://appleid.apple.com/auth/keys",
        OAuthProvider::Github => "https://api.github.com/user",
        OAuthProvider::Kakao => "https://kapi.kakao.com/v2/user/me?secure_resource=true",
        OAuthProvider::Naver => "https://openapi.naver.com/v1/nid/me",
    }
}

fn provider_scope(p: OAuthProvider, env: &OAuthEnv) -> &'static str {
    match p {
        OAuthProvider::Google => "openid email profile",
        OAuthProvider::Apple => "name email",
        OAuthProvider::Github => "user:email",
        OAuthProvider::Kakao => {
            if env.kakao_account_email_scope {
                "profile_nickname,profile_image,account_email"
            } else {
                "profile_nickname,profile_image"
            }
        }
        OAuthProvider::Naver => "",
    }
}

fn is_valid_pkce_challenge(ch: &str) -> bool {
    ch.len() == 43
        && ch
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub(crate) fn build_authorize_url(
    p: OAuthProvider,
    env: &OAuthEnv,
    state: &str,
    pkce_challenge: Option<&str>,
) -> Option<String> {
    if !is_authorization_code_flow_configured(p, env) {
        return None;
    }
    let client_id = env.client_id(p)?;
    let redirect = redirect_uri(p, env);
    let mut pairs: Vec<(&str, String)> = vec![
        ("client_id", client_id.to_string()),
        ("redirect_uri", redirect),
        ("response_type", "code".into()),
    ];
    let scope = provider_scope(p, env);
    if !scope.is_empty() {
        pairs.push(("scope", scope.into()));
    }
    pairs.push(("state", state.to_string()));
    match p {
        OAuthProvider::Google => {
            pairs.push(("access_type", "offline".into()));
            pairs.push(("prompt", "select_account".into()));
        }
        OAuthProvider::Apple => {
            pairs.push(("response_mode", "form_post".into()));
            pairs.push(("nonce", apple_nonce_for_state(state)));
        }
        OAuthProvider::Github => {
            let challenge = pkce_challenge.filter(|c| is_valid_pkce_challenge(c))?;
            pairs.push(("code_challenge", challenge.to_string()));
            pairs.push(("code_challenge_method", "S256".into()));
        }
        OAuthProvider::Kakao | OAuthProvider::Naver => {}
    }
    let qs = encode_form_pairs(&pairs);
    Some(format!("{}?{qs}", authorize_endpoint(p)))
}

fn encode_form_pairs(pairs: &[(&str, String)]) -> String {
    pairs
        .iter()
        .map(|(k, v)| {
            format!(
                "{}={}",
                percent_encode_component(k),
                percent_encode_component(v)
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}

pub(crate) fn exchange_authorization_code(
    p: OAuthProvider,
    env: &OAuthEnv,
    code: &str,
    state: &str,
    pkce_verifier: Option<&str>,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<Value, &'static str> {
    let client_id = env.client_id(p).ok_or("missing_client_id")?;
    let mut pairs: Vec<(&str, String)> = vec![
        ("grant_type", "authorization_code".into()),
        ("client_id", client_id.to_string()),
        ("redirect_uri", redirect_uri(p, env)),
        ("code", code.to_string()),
    ];
    if p == OAuthProvider::Apple {
        let (scalar, cid, tid, kid) =
            resolve_apple_credentials(env).ok_or("apple_not_configured")?;
        let secret = create_apple_client_secret(cid, tid, kid, &scalar, now_ms)?;
        pairs.push(("client_secret", secret));
    } else if let Some(secret) = env.client_secret(p) {
        pairs.push(("client_secret", secret.to_string()));
    }
    if p == OAuthProvider::Naver {
        pairs.push(("state", state.to_string()));
    }
    if p == OAuthProvider::Github {
        let verifier = pkce_verifier.ok_or("missing_pkce_verifier")?;
        pairs.push(("code_verifier", verifier.to_string()));
    }
    let body = encode_form_pairs(&pairs);
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: token_endpoint(p).into(),
            headers: vec![
                (
                    "Content-Type".into(),
                    "application/x-www-form-urlencoded".into(),
                ),
                ("Accept".into(), "application/json".into()),
            ],
            body: Some(Bytes::from(body)),
            timeout_ms: 12_000,
            max_response_bytes: 256 * 1024,
        })
        .map_err(|_| "token_exchange_network_error")?;
    if !(200..300).contains(&res.status) {
        return Err("token_exchange_http_error");
    }
    let payload: Value =
        serde_json::from_slice(&res.body).map_err(|_| "token_exchange_invalid_json")?;
    if payload.get("error").and_then(Value::as_str).is_some() {
        return Err("token_exchange_provider_rejected");
    }
    Ok(payload)
}

fn normalized_provider_account_id(val: Option<&Value>) -> Result<String, &'static str> {
    let raw = match val {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => return Err("missing_provider_account_id"),
    };
    if raw.is_empty() || raw.len() > 512 {
        return Err("invalid_provider_account_id");
    }
    Ok(raw)
}

fn opt_trimmed(val: Option<&Value>) -> Option<String> {
    val.and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(crate) fn select_github_verified_email(val: &Value) -> Option<String> {
    let arr = val.as_array()?;
    let mut fallback: Option<String> = None;
    for entry in arr {
        if entry.get("verified").and_then(Value::as_bool) != Some(true) {
            continue;
        }
        let Some(email) = normalize_email(entry.get("email").and_then(Value::as_str)) else {
            continue;
        };
        if entry.get("primary").and_then(Value::as_bool) == Some(true) {
            return Some(email);
        }
        if fallback.is_none() {
            fallback = Some(email);
        }
    }
    fallback
}

pub(crate) fn fetch_oauth_profile(
    p: OAuthProvider,
    access_token: &str,
    outbound: &dyn OutboundHttpClient,
) -> Result<NormalizedOAuthProfile, &'static str> {
    let mut headers = vec![
        ("Authorization".into(), format!("Bearer {access_token}")),
        ("Accept".into(), "application/json".into()),
    ];
    if p == OAuthProvider::Github {
        headers[1] = ("Accept".into(), "application/vnd.github+json".into());
        headers.push(("User-Agent".into(), "ToonStudio-OAuth".into()));
        headers.push(("X-GitHub-Api-Version".into(), "2026-03-10".into()));
    }
    let res = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: userinfo_endpoint(p).into(),
            headers: headers.clone(),
            body: None,
            timeout_ms: 12_000,
            max_response_bytes: 256 * 1024,
        })
        .map_err(|_| "profile_fetch_network_error")?;
    if !(200..300).contains(&res.status) {
        return Err("profile_fetch_http_error");
    }
    let raw: Value = serde_json::from_slice(&res.body).map_err(|_| "profile_invalid_json")?;
    match p {
        OAuthProvider::Google => {
            let email = normalize_email(raw.get("email").and_then(Value::as_str))
                .ok_or("google_profile_missing_email")?;
            if raw.get("email_verified").and_then(Value::as_bool) != Some(true) {
                return Err("google_profile_unverified_email");
            }
            Ok(NormalizedOAuthProfile {
                provider_account_id: normalized_provider_account_id(raw.get("sub"))?,
                email: Some(email),
                email_verified: true,
                name: opt_trimmed(raw.get("name")).or_else(|| opt_trimmed(raw.get("given_name"))),
                image: opt_trimmed(raw.get("picture")),
            })
        }
        OAuthProvider::Github => {
            let mut verified_email = None;
            if let Ok(email_res) = outbound.execute(&OutboundRequest {
                method: "GET".into(),
                url: "https://api.github.com/user/emails".into(),
                headers,
                body: None,
                timeout_ms: 12_000,
                max_response_bytes: 256 * 1024,
            }) {
                if (200..300).contains(&email_res.status) {
                    if let Ok(emails_json) = serde_json::from_slice::<Value>(&email_res.body) {
                        verified_email = select_github_verified_email(&emails_json);
                    }
                }
            }
            Ok(NormalizedOAuthProfile {
                provider_account_id: normalized_provider_account_id(raw.get("id"))?,
                email_verified: verified_email.is_some(),
                email: verified_email,
                name: opt_trimmed(raw.get("name")).or_else(|| opt_trimmed(raw.get("login"))),
                image: opt_trimmed(raw.get("avatar_url")),
            })
        }
        OAuthProvider::Naver => {
            let r = raw.get("response").unwrap_or(&Value::Null);
            Ok(NormalizedOAuthProfile {
                provider_account_id: normalized_provider_account_id(r.get("id"))?,
                email: normalize_email(r.get("email").and_then(Value::as_str)),
                email_verified: false,
                name: opt_trimmed(r.get("name")).or_else(|| opt_trimmed(r.get("nickname"))),
                image: opt_trimmed(r.get("profile_image")),
            })
        }
        OAuthProvider::Kakao => {
            let acc = raw.get("kakao_account").unwrap_or(&Value::Null);
            let prof = acc
                .get("profile")
                .or_else(|| raw.get("properties"))
                .unwrap_or(&Value::Null);
            let email = normalize_email(acc.get("email").and_then(Value::as_str));
            let verified = email.is_some()
                && acc.get("is_email_valid").and_then(Value::as_bool) == Some(true)
                && acc.get("is_email_verified").and_then(Value::as_bool) == Some(true);
            Ok(NormalizedOAuthProfile {
                provider_account_id: normalized_provider_account_id(raw.get("id"))?,
                email: if verified { email } else { None },
                email_verified: verified,
                name: opt_trimmed(prof.get("nickname")),
                image: opt_trimmed(prof.get("profile_image_url"))
                    .or_else(|| opt_trimmed(prof.get("profile_image"))),
            })
        }
        OAuthProvider::Apple => Err("apple_uses_id_token"),
    }
}

pub(crate) fn parse_apple_user_name(raw: Option<&Value>) -> Option<String> {
    let val = raw?;
    let owned;
    let obj = match val {
        Value::String(s) => {
            if s.len() > 8_192 {
                return None;
            }
            owned = serde_json::from_str::<Value>(s).ok()?;
            &owned
        }
        other => other,
    };
    let name = obj.get("name")?;
    let clean = |v: Option<&Value>| -> String {
        v.and_then(Value::as_str)
            .unwrap_or("")
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(100)
            .collect()
    };
    let first = clean(name.get("firstName"));
    let last = clean(name.get("lastName"));
    let combined = [first, last]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    (!combined.is_empty()).then_some(combined)
}
