#![forbid(unsafe_code)]
//! 개인 클라우드 OAuth2 · PKCE · AES-256-GCM(`v1.<iv>.<ct>.<tag>`) · 상태 토큰(`s2.<payload>.<hmac>`) 및 외부 공급자 HTTP 어댑터.

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, hmac_sha256, random_bytes, sha256,
};
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};

pub(super) const PERSONAL_CLOUD_PROVIDERS: [&str; 3] = ["google-drive", "dropbox", "onedrive"];
pub(super) const OAUTH_COOKIE_NAME: &str = "toonstudio.personal-cloud-oauth.v1";
pub(super) const OAUTH_STATE_MAX_AGE_MS: u64 = 10 * 60_000;
const ENVELOPE_PREFIX: &str = "v1";
const STATE_PREFIX: &str = "s2";
const MAX_CIPHERTEXT_BYTES: usize = 64 * 1024;
const MAX_PROVIDER_RESPONSE_BYTES: usize = 256 * 1024;
const PROVIDER_TIMEOUT_MS: u64 = 15_000;
const REVOKE_TIMEOUT_MS: u64 = 8_000;

#[derive(Debug, Clone)]
pub(super) struct CloudServiceError {
    pub status: u16,
    pub code: String,
    pub message: String,
}

impl CloudServiceError {
    pub fn with_code(status: u16, code: impl Into<String>, message: impl Into<String>) -> Self {
        Self { status, code: code.into(), message: message.into() }
    }
    pub fn upstream(message: impl Into<String>) -> Self {
        Self { status: 502, code: "provider-failure".into(), message: message.into() }
    }
}

#[derive(Debug, Clone)]
pub(super) struct ProviderConfig {
    pub id: &'static str,
    pub label: &'static str,
    pub client_id: String,
    pub client_secret: String,
    pub authorize_url: String,
    pub token_url: String,
    pub account_url: &'static str,
    pub scopes: &'static [&'static str],
    pub redirect_uri: String,
    pub configured: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct RuntimeConfig {
    pub provider: ProviderConfig,
    pub web_app_base_url: String,
    pub state_secret: String,
    pub token_encryption_secret: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OAuthStatePayload {
    pub version: u8,
    pub provider: String,
    pub user_id: String,
    pub nonce: String,
    pub return_to: String,
    pub issued_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OAuthCookiePayload {
    pub version: u8,
    pub provider: String,
    pub user_id: String,
    pub nonce: String,
    pub verifier: String,
    pub return_to: String,
    pub issued_at: u64,
}

#[derive(Debug, Clone)]
pub(super) struct TokenSet {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub token_type: String,
    pub scope: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone)]
pub(super) struct AccountProfile {
    pub provider_account_id: String,
    pub account_label: String,
}

pub(super) fn is_provider(value: &str) -> bool {
    PERSONAL_CLOUD_PROVIDERS.contains(&value)
}

pub(super) fn canonical_provider_id(value: &str) -> Option<&'static str> {
    PERSONAL_CLOUD_PROVIDERS.iter().copied().find(|c| *c == value)
}

pub(super) fn token_context(user_id: &str, provider: &str, kind: &str) -> String {
    format!("toonstudio.personal-cloud.v1:{kind}:{provider}:{user_id}")
}

pub(super) fn safe_return_to(value: Option<&str>) -> String {
    let cand = value.map(str::trim).unwrap_or("");
    if !cand.is_empty() && cand.len() <= 1_000 && cand.starts_with("/studio") && !cand.starts_with("//") && !cand.contains('\0') {
        cand.into()
    } else {
        "/studio?view=storage".into()
    }
}

pub(super) fn mask_account_label(value: &str) -> String {
    let clean: String = value.trim().chars().take(320).collect();
    if let Some((local, domain)) = clean.split_once('@') {
        if !local.is_empty() {
            let lc: Vec<char> = local.chars().collect();
            let vis = lc.len().min(2);
            let head: String = lc[..vis].iter().collect();
            let stars = lc.len().saturating_sub(vis).clamp(3, 8);
            return format!("{head}{}@{domain}", "*".repeat(stars));
        }
    }
    let ch: Vec<char> = clean.chars().collect();
    if ch.len() <= 4 {
        let head: String = ch.first().copied().into_iter().collect();
        return format!("{head}***");
    }
    let head: String = ch[..2].iter().collect();
    let tail: String = ch[ch.len() - 2..].iter().collect();
    format!("{head}{}{tail}", "*".repeat(ch.len().saturating_sub(4).min(8)))
}

pub(super) fn create_pkce_pair() -> Result<(String, String), CloudServiceError> {
    let verifier = base64url_encode(&random_bytes(48).map_err(|_| CloudServiceError::upstream("entropy"))?);
    let challenge = base64url_encode(&sha256(verifier.as_bytes()));
    Ok((verifier, challenge))
}

pub(super) fn create_nonce() -> Result<String, CloudServiceError> {
    Ok(base64url_encode(&random_bytes(24).map_err(|_| CloudServiceError::upstream("entropy"))?))
}

pub(super) fn encrypt_secret(plaintext: &str, context: &str, secret: &str) -> Result<String, CloudServiceError> {
    if secret.len() < 32 {
        return Err(CloudServiceError::upstream("encryption secret too short"));
    }
    let key = sha256(secret.as_bytes());
    let iv: [u8; 12] = random_bytes(12)
        .map_err(|_| CloudServiceError::upstream("entropy"))?
        .try_into()
        .map_err(|_| CloudServiceError::upstream("iv"))?;
    let (ct, tag) = aes256_gcm_encrypt(&key, &iv, context.as_bytes(), plaintext.as_bytes());
    Ok(format!("{ENVELOPE_PREFIX}.{}.{}.{}", base64url_encode(&iv), base64url_encode(&ct), base64url_encode(&tag)))
}

pub(super) fn decrypt_secret(envelope: &str, context: &str, secret: &str) -> Result<String, CloudServiceError> {
    let invalid = || CloudServiceError::upstream("invalid secret envelope");
    if secret.len() < 32 {
        return Err(invalid());
    }
    let parts: Vec<&str> = envelope.split('.').collect();
    if parts.len() != 4 || parts[0] != ENVELOPE_PREFIX || parts[1..].iter().any(|p| p.is_empty()) {
        return Err(invalid());
    }
    let iv: [u8; 12] = base64url_decode(parts[1]).ok_or_else(invalid)?.try_into().map_err(|_| invalid())?;
    let ct = base64url_decode(parts[2]).ok_or_else(invalid)?;
    let tag: [u8; 16] = base64url_decode(parts[3]).ok_or_else(invalid)?.try_into().map_err(|_| invalid())?;
    if ct.len() > MAX_CIPHERTEXT_BYTES {
        return Err(invalid());
    }
    let key = sha256(secret.as_bytes());
    let plain = aes256_gcm_decrypt(&key, &iv, context.as_bytes(), &ct, &tag).ok_or_else(invalid)?;
    String::from_utf8(plain).map_err(|_| invalid())
}

pub(super) fn encode_oauth_state(payload: &OAuthStatePayload, secret: &str) -> Result<String, CloudServiceError> {
    if secret.len() < 32 {
        return Err(CloudServiceError::upstream("state secret too short"));
    }
    let encoded = base64url_encode(&serde_json::to_vec(payload).map_err(|_| CloudServiceError::upstream("encode"))?);
    let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), encoded.as_bytes()));
    Ok(format!("{STATE_PREFIX}.{encoded}.{sig}"))
}

pub(super) fn verify_oauth_state(raw: &str, secret: &str, now_ms: u64) -> Option<OAuthStatePayload> {
    if raw.len() > 4_096 || secret.len() < 32 {
        return None;
    }
    let parts: Vec<&str> = raw.split('.').collect();
    if parts.len() != 3 || parts[0] != STATE_PREFIX || parts[1].is_empty() || parts[2].is_empty() {
        return None;
    }
    let expected = base64url_encode(&hmac_sha256(secret.as_bytes(), parts[1].as_bytes()));
    if !constant_time_eq(parts[2].as_bytes(), expected.as_bytes()) {
        return None;
    }
    let payload: OAuthStatePayload = serde_json::from_slice(&base64url_decode(parts[1])?).ok()?;
    let valid = payload.version == 1
        && (1..=200).contains(&payload.user_id.len())
        && (16..=256).contains(&payload.nonce.len())
        && payload.return_to.starts_with("/studio")
        && !payload.return_to.starts_with("//")
        && payload.return_to.len() <= 1_000
        && payload.issued_at <= now_ms.saturating_add(30_000)
        && now_ms.saturating_sub(payload.issued_at) <= OAUTH_STATE_MAX_AGE_MS
        && is_provider(&payload.provider);
    valid.then_some(payload)
}

fn first_env<E: Fn(&str) -> Option<String>>(get_env: &E, keys: &[&str]) -> String {
    keys.iter()
        .find_map(|k| get_env(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()))
        .unwrap_or_default()
}

fn exact_origin(raw: &str, fallback: &str) -> String {
    let cand = if raw.is_empty() { fallback } else { raw };
    let Ok(parsed) = Url::parse(cand) else { return fallback.into(); };
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.query().is_some()
        || parsed.fragment().is_some() || (parsed.path() != "/" && !parsed.path().is_empty())
    {
        return fallback.into();
    }
    let host = parsed.host_str().unwrap_or("");
    let ok = parsed.scheme() == "https" || (parsed.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1"));
    if ok { parsed.origin().ascii_serialization() } else { fallback.into() }
}

fn safe_onedrive_tenant(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if matches!(lower.as_str(), "common" | "consumers" | "organizations")
        || (raw.len() == 36 && raw.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
    {
        raw.into()
    } else {
        "common".into()
    }
}

pub(super) fn resolve_runtime_config<E: Fn(&str) -> Option<String>>(provider: &'static str, get_env: E) -> RuntimeConfig {
    const GOOGLE_SCOPES: &[&str] = &["openid", "email", "profile", "https://www.googleapis.com/auth/drive.file"];
    const DROPBOX_SCOPES: &[&str] = &["account_info.read", "files.metadata.read", "files.content.read", "files.content.write"];
    const ONEDRIVE_SCOPES: &[&str] = &["openid", "profile", "email", "offline_access", "Files.ReadWrite.AppFolder", "User.Read"];

    let (client_id, client_secret, label, authorize_url, token_url, account_url, scopes) = match provider {
        "google-drive" => (
            first_env(&get_env, &["GOOGLE_DRIVE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID"]),
            first_env(&get_env, &["GOOGLE_DRIVE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_CLIENT_SECRET"]),
            "Google Drive",
            "https://accounts.google.com/o/oauth2/v2/auth".into(),
            "https://oauth2.googleapis.com/token".into(),
            "https://openidconnect.googleapis.com/v1/userinfo",
            GOOGLE_SCOPES,
        ),
        "dropbox" => (
            first_env(&get_env, &["DROPBOX_OAUTH_CLIENT_ID"]),
            first_env(&get_env, &["DROPBOX_OAUTH_CLIENT_SECRET"]),
            "Dropbox",
            "https://www.dropbox.com/oauth2/authorize".into(),
            "https://api.dropboxapi.com/oauth2/token".into(),
            "https://api.dropboxapi.com/2/users/get_current_account",
            DROPBOX_SCOPES,
        ),
        _ => {
            let tenant = safe_onedrive_tenant(&first_env(&get_env, &["ONEDRIVE_OAUTH_TENANT"]));
            (
                first_env(&get_env, &["ONEDRIVE_OAUTH_CLIENT_ID"]),
                first_env(&get_env, &["ONEDRIVE_OAUTH_CLIENT_SECRET"]),
                "OneDrive",
                format!("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize"),
                format!("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"),
                "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
                ONEDRIVE_SCOPES,
            )
        }
    };
    let redirect_base = exact_origin(&first_env(&get_env, &["PERSONAL_CLOUD_OAUTH_REDIRECT_BASE_URL", "OAUTH_REDIRECT_BASE_URL"]), "http://localhost:4001");
    let state_secret = first_env(&get_env, &["PERSONAL_CLOUD_OAUTH_STATE_SECRET", "AUTH_STATE_SECRET"]);
    let token_encryption_secret = first_env(&get_env, &["PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY"]);
    let mut missing = Vec::new();
    if client_id.is_empty() { missing.push("client-id"); }
    if client_secret.is_empty() { missing.push("client-secret"); }
    if state_secret.len() < 32 { missing.push("state-secret"); }
    if token_encryption_secret.len() < 32 { missing.push("token-encryption-key"); }
    let configured = missing.is_empty();
    let reason = (!configured).then(|| format!("missing-{}", missing.join("+")));
    RuntimeConfig {
        provider: ProviderConfig {
            id: provider,
            label,
            client_id,
            client_secret,
            authorize_url,
            token_url,
            account_url,
            scopes,
            redirect_uri: format!("{redirect_base}/api/personal-cloud/oauth/{provider}/callback"),
            configured,
            reason,
        },
        web_app_base_url: exact_origin(&first_env(&get_env, &["WEB_APP_BASE_URL"]), "http://localhost:5173"),
        state_secret,
        token_encryption_secret,
    }
}

pub(super) fn build_authorize_url(cfg: &ProviderConfig, state: &str, challenge: &str) -> Result<String, CloudServiceError> {
    if !cfg.configured {
        return Err(CloudServiceError::with_code(503, "provider-not-configured", format!("{} 개인 저장소 연결이 아직 설정되지 않았어요.", cfg.label)));
    }
    let mut url = Url::parse(&cfg.authorize_url).map_err(|_| CloudServiceError::upstream("authorize url"))?;
    let scope_str = cfg.scopes.join(" ");
    {
        let mut p = url.query_pairs_mut();
        p.append_pair("client_id", &cfg.client_id)
            .append_pair("redirect_uri", &cfg.redirect_uri)
            .append_pair("response_type", "code")
            .append_pair("state", state)
            .append_pair("code_challenge", challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("scope", &scope_str);
        match cfg.id {
            "google-drive" => { p.append_pair("access_type", "offline").append_pair("include_granted_scopes", "true").append_pair("prompt", "consent select_account"); }
            "dropbox" => { p.append_pair("token_access_type", "offline"); }
            _ => { p.append_pair("response_mode", "query").append_pair("prompt", "select_account"); }
        }
    }
    Ok(url.to_string())
}

pub(super) fn build_callback_redirect_url(
    web_base: &str,
    return_to: Option<&str>,
    provider: Option<&str>,
    status: &str,
    error: Option<&str>,
) -> String {
    let base = Url::parse(web_base).or_else(|_| Url::parse("http://localhost:5173")).expect("fallback url");
    let path = return_to.filter(|p| p.starts_with("/studio") && !p.starts_with("//") && !p.contains('\0')).unwrap_or("/studio?view=storage");
    let mut url = base.join(path).unwrap_or_else(|_| base.join("/studio?view=storage").expect("studio path"));
    set_query_param(&mut url, "cloud", status);
    if let Some(p) = provider { set_query_param(&mut url, "provider", p); }
    if let Some(err) = error {
        let cut: String = err.chars().take(80).collect();
        set_query_param(&mut url, "cloudError", &cut);
    }
    url.to_string()
}

fn set_query_param(url: &mut Url, key: &str, val: &str) {
    let kept: Vec<(String, String)> = url.query_pairs().filter(|(k, _)| k != key).map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let mut p = url.query_pairs_mut();
    p.clear();
    for (k, v) in kept { p.append_pair(&k, &v); }
    p.append_pair(key, val);
}

fn checked_provider_json(outbound: &dyn OutboundHttpClient, req: &OutboundRequest, op: &str) -> Result<Value, CloudServiceError> {
    let res = outbound.execute(req).map_err(|_| CloudServiceError::upstream(format!("{op} failed")))?;
    let parsed = if res.body.is_empty() {
        Value::Object(Default::default())
    } else {
        serde_json::from_slice::<Value>(&res.body).map_err(|_| CloudServiceError::upstream(format!("{op} invalid json")))?
    };
    if !(200..300).contains(&res.status) {
        let msg = parsed.get("error_description").or_else(|| parsed.get("error_summary"))
            .or_else(|| parsed.get("error").and_then(|e| e.get("message")))
            .or_else(|| parsed.get("message")).and_then(Value::as_str).unwrap_or("provider error");
        return Err(CloudServiceError::upstream(msg.chars().take(400).collect::<String>()));
    }
    Ok(parsed)
}

fn parse_token_set(body: &Value, fallback_refresh: Option<&str>, now_ms: u64) -> Result<TokenSet, CloudServiceError> {
    let str_opt = |k: &str| body.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let access_token = str_opt("access_token").ok_or_else(|| CloudServiceError::upstream("missing access_token"))?;
    let refresh_token = str_opt("refresh_token").or_else(|| fallback_refresh.map(str::to_string));
    let secs = body.get("expires_in").and_then(|v| {
        v.as_u64()
            .or_else(|| v.as_f64().filter(|f| f.is_finite() && *f > 0.0).map(|f| f as u64))
            .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
    }).filter(|&s| s > 0).map_or(3_600, |s| s.min(86_400));
    Ok(TokenSet {
        access_token,
        refresh_token,
        token_type: str_opt("token_type").unwrap_or_else(|| "Bearer".into()),
        scope: str_opt("scope").unwrap_or_default(),
        expires_at_ms: now_ms.saturating_add(secs * 1_000),
    })
}

fn form_post(url: &str, pairs: &[(&str, &str)]) -> OutboundRequest {
    let mut ser = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in pairs { ser.append_pair(k, v); }
    OutboundRequest {
        method: "POST".into(),
        url: url.into(),
        headers: vec![("Content-Type".into(), "application/x-www-form-urlencoded".into()), ("Accept".into(), "application/json".into())],
        body: Some(Bytes::from(ser.finish())),
        timeout_ms: PROVIDER_TIMEOUT_MS,
        max_response_bytes: MAX_PROVIDER_RESPONSE_BYTES,
    }
}

pub(super) fn exchange_code(outbound: &dyn OutboundHttpClient, cfg: &ProviderConfig, code: &str, verifier: &str, now_ms: u64) -> Result<TokenSet, CloudServiceError> {
    let req = form_post(&cfg.token_url, &[
        ("client_id", &cfg.client_id), ("client_secret", &cfg.client_secret),
        ("grant_type", "authorization_code"), ("code", code), ("code_verifier", verifier), ("redirect_uri", &cfg.redirect_uri),
    ]);
    let tokens = parse_token_set(&checked_provider_json(outbound, &req, "token exchange")?, None, now_ms)?;
    if tokens.refresh_token.is_none() {
        return Err(CloudServiceError::with_code(409, "offline-access-required", "장기 저장 권한을 받지 못했어요. 계정을 다시 연결해 주세요."));
    }
    Ok(tokens)
}

pub(super) fn refresh_token(outbound: &dyn OutboundHttpClient, cfg: &ProviderConfig, refresh_tok: &str, now_ms: u64) -> Result<TokenSet, CloudServiceError> {
    let joined = cfg.scopes.join(" ");
    let mut pairs = vec![("client_id", cfg.client_id.as_str()), ("client_secret", cfg.client_secret.as_str()), ("grant_type", "refresh_token"), ("refresh_token", refresh_tok)];
    if cfg.id == "onedrive" { pairs.push(("scope", &joined)); }
    let req = form_post(&cfg.token_url, &pairs);
    parse_token_set(&checked_provider_json(outbound, &req, "token refresh")?, Some(refresh_tok), now_ms)
}

pub(super) fn fetch_account_profile(outbound: &dyn OutboundHttpClient, cfg: &ProviderConfig, access_token: &str) -> Result<AccountProfile, CloudServiceError> {
    let dropbox = cfg.id == "dropbox";
    let mut headers = vec![("Authorization".into(), format!("Bearer {access_token}")), ("Accept".into(), "application/json".into())];
    if dropbox { headers.push(("Content-Type".into(), "application/json".into())); }
    let body = checked_provider_json(outbound, &OutboundRequest {
        method: if dropbox { "POST" } else { "GET" }.into(),
        url: cfg.account_url.into(),
        headers,
        body: dropbox.then(|| Bytes::from_static(b"null")),
        timeout_ms: PROVIDER_TIMEOUT_MS,
        max_response_bytes: MAX_PROVIDER_RESPONSE_BYTES,
    }, "account lookup")?;
    let pick = |v: Option<&Value>| v.and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let incomplete = || CloudServiceError::upstream("account profile incomplete");
    match cfg.id {
        "google-drive" => Ok(AccountProfile { provider_account_id: pick(body.get("sub")).ok_or_else(incomplete)?, account_label: pick(body.get("email")).ok_or_else(incomplete)? }),
        "dropbox" => Ok(AccountProfile {
            provider_account_id: pick(body.get("account_id")).ok_or_else(incomplete)?,
            account_label: pick(body.get("email")).or_else(|| pick(body.get("name").and_then(|n| n.get("display_name")))).ok_or_else(incomplete)?,
        }),
        _ => Ok(AccountProfile {
            provider_account_id: pick(body.get("id")).ok_or_else(incomplete)?,
            account_label: pick(body.get("mail")).or_else(|| pick(body.get("userPrincipalName"))).or_else(|| pick(body.get("displayName"))).ok_or_else(incomplete)?,
        }),
    }
}

pub(super) fn revoke_token(outbound: &dyn OutboundHttpClient, provider: &str, access_token: &str) {
    let req = match provider {
        "google-drive" => OutboundRequest {
            method: "POST".into(),
            url: format!("https://oauth2.googleapis.com/revoke?token={}", percent_encode_component(access_token)),
            headers: vec![("Content-Type".into(), "application/x-www-form-urlencoded".into())],
            body: None,
            timeout_ms: REVOKE_TIMEOUT_MS,
            max_response_bytes: 32 * 1024,
        },
        "dropbox" => OutboundRequest {
            method: "POST".into(),
            url: "https://api.dropboxapi.com/2/auth/token/revoke".into(),
            headers: vec![("Authorization".into(), format!("Bearer {access_token}"))],
            body: None,
            timeout_ms: REVOKE_TIMEOUT_MS,
            max_response_bytes: 32 * 1024,
        },
        _ => return,
    };
    let _ = outbound.execute(&req);
}
