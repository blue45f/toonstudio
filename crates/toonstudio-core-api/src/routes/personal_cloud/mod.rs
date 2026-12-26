#![forbid(unsafe_code)]
//! 개인 클라우드(`/api/personal-cloud/*`) 라우터 및 봉인 영속 원장(`PersonalCloudLedger`).
//!
//! 네트워크 I/O(토큰 교환·갱신·프로필 조회·철회) 중에는 절대 `PersonalCloudLedger` 또는 저널 락을 보유하지 않는다.

mod crypto_and_provider;

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::domain_store::{run_ledger, Ledger};
use super::CoreState;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

use crypto_and_provider::{
    build_authorize_url, build_callback_redirect_url, canonical_provider_id, create_nonce,
    create_pkce_pair, decrypt_secret, encode_oauth_state, encrypt_secret, exchange_code,
    fetch_account_profile, is_provider, mask_account_label, refresh_token, resolve_runtime_config,
    revoke_token, safe_return_to, token_context, verify_oauth_state, CloudServiceError,
    OAuthCookiePayload, OAuthStatePayload, RuntimeConfig, OAUTH_COOKIE_NAME,
    OAUTH_STATE_MAX_AGE_MS, PERSONAL_CLOUD_PROVIDERS,
};

const ROOT_PATH: &str = "/api/personal-cloud";
const REFRESH_BUFFER_MS: u64 = 90_000;
const OAUTH_COOKIE_PATH: &str = "/api/personal-cloud/oauth";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonalCloudConnection {
    pub user_id: String,
    pub provider: String,
    pub provider_account_id: String,
    pub account_label: String,
    pub encrypted_access_token: String,
    pub encrypted_refresh_token: String,
    pub token_type: String,
    pub scope: String,
    pub access_token_expires_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub last_used_at_ms: Option<u64>,
}

#[derive(Default, Serialize, Deserialize)]
pub struct PersonalCloudLedger {
    #[serde(default)]
    connections: BTreeMap<String, BTreeMap<String, PersonalCloudConnection>>,
}

impl Ledger for PersonalCloudLedger {
    const NAME: &'static str = "personal_cloud";

    fn valid(&self) -> bool {
        self.connections.iter().all(|(uid, providers)| {
            !uid.is_empty()
                && uid.len() <= 200
                && providers.iter().all(|(prov, c)| {
                    c.user_id == *uid
                        && c.provider == *prov
                        && is_provider(prov)
                        && !c.provider_account_id.is_empty()
                        && c.encrypted_access_token.starts_with("v1.")
                        && c.encrypted_refresh_token.starts_with("v1.")
                })
        })
    }
}

impl PersonalCloudLedger {
    fn list_user(&self, user_id: &str) -> Vec<PersonalCloudConnection> {
        self.connections.get(user_id).map(|m| m.values().cloned().collect()).unwrap_or_default()
    }

    fn find(&self, user_id: &str, provider: &str) -> Option<PersonalCloudConnection> {
        self.connections.get(user_id)?.get(provider).cloned()
    }

    fn upsert(&mut self, mut record: PersonalCloudConnection) {
        let user_map = self.connections.entry(record.user_id.clone()).or_default();
        if let Some(prev) = user_map.get(&record.provider) {
            record.created_at_ms = prev.created_at_ms;
        }
        user_map.insert(record.provider.clone(), record);
    }

    #[allow(clippy::too_many_arguments)]
    fn update_tokens(
        &mut self,
        user_id: &str,
        provider: &str,
        encrypted_access: String,
        encrypted_refresh: String,
        token_type: String,
        scope: String,
        expires_at_ms: u64,
        now_ms: u64,
    ) {
        if let Some(c) = self.connections.get_mut(user_id).and_then(|m| m.get_mut(provider)) {
            c.encrypted_access_token = encrypted_access;
            c.encrypted_refresh_token = encrypted_refresh;
            c.token_type = token_type;
            c.scope = scope;
            c.access_token_expires_at_ms = expires_at_ms;
            c.updated_at_ms = now_ms;
            c.last_used_at_ms = Some(now_ms);
        }
    }

    fn touch(&mut self, user_id: &str, provider: &str, now_ms: u64) {
        if let Some(c) = self.connections.get_mut(user_id).and_then(|m| m.get_mut(provider)) {
            c.last_used_at_ms = Some(now_ms);
        }
    }

    fn remove(&mut self, user_id: &str, provider: &str) -> bool {
        let removed = self.connections.get_mut(user_id).is_some_and(|m| m.remove(provider).is_some());
        if self.connections.get(user_id).is_some_and(BTreeMap::is_empty) {
            self.connections.remove(user_id);
        }
        removed
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    normalized_lower_path == ROOT_PATH
        || normalized_lower_path.strip_prefix(ROOT_PATH).is_some_and(|r| r.starts_with('/'))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let suffix = req.path.trim_end_matches('/').strip_prefix(ROOT_PATH).unwrap_or("");
    let segs: Vec<&str> = suffix.split('/').filter(|p| !p.is_empty()).collect();
    let get_env = |key: &str| std::env::var(key).ok();
    let now_ms = unix_timestamp_ms();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, ["status"]) => handle_status(state, ledger, ctx, &get_env).map(Some),
        (HttpMethod::Post, ["oauth", provider, "start"]) => handle_start(state, req, ctx, provider, &get_env, now_ms).map(Some),
        (HttpMethod::Get, ["oauth", provider, "callback"]) => Ok(Some(handle_callback(state, ledger, req, ctx, provider, &get_env, now_ms))),
        (HttpMethod::Post, [provider, "access-token"]) => handle_access_token(state, ledger, ctx, provider, &get_env, now_ms).map(Some),
        (HttpMethod::Delete, [provider]) => handle_disconnect(state, ledger, ctx, provider, &get_env).map(Some),
        _ => Ok(None),
    }
}

fn require_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn map_service_error(err: CloudServiceError) -> ApiError {
    if err.status == 502 {
        ApiError::new(502, json!({ "error": "개인 저장소 요청을 완료하지 못했어요." }))
    } else {
        ApiError::new(err.status, json!({ "error": err.message, "code": err.code }))
    }
}

fn split_scope(raw: &str) -> Vec<String> {
    raw.split([' ', ',']).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect()
}

fn write_oauth_cookie(res: &mut HttpResponse, value: &str, max_age_secs: u64, secure: bool) {
    let sec = if secure { "; Secure" } else { "" };
    res.add_header("Set-Cookie", &format!("{OAUTH_COOKIE_NAME}={value}; Path={OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{sec}"));
}

fn handle_status<E: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    ctx: &RequestContext,
    get_env: &E,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_id(ctx)?;
    let list_val = run_ledger(state, ledger, true, |d| {
        serde_json::to_value(d.list_user(user_id)).map_err(|_| map_service_error(CloudServiceError::upstream("serialize")))
    })?;
    let list: Vec<PersonalCloudConnection> = serde_json::from_value(list_val).unwrap_or_default();
    let by_prov: BTreeMap<String, PersonalCloudConnection> = list.into_iter().map(|c| (c.provider.clone(), c)).collect();
    let items: Vec<Value> = PERSONAL_CLOUD_PROVIDERS.iter().map(|provider| {
        let cfg = resolve_runtime_config(provider, get_env).provider;
        let conn = by_prov.get(*provider);
        json!({
            "provider": provider, "label": cfg.label, "configured": cfg.configured, "connected": conn.is_some(),
            "reason": if cfg.configured { Value::Null } else { json!(cfg.reason) },
            "accountLabel": conn.map(|c| mask_account_label(&c.account_label)),
            "scope": conn.map(|c| split_scope(&c.scope)).unwrap_or_default(),
            "accessTokenExpiresAt": conn.map(|c| format_iso8601_utc(c.access_token_expires_at_ms)),
            "updatedAt": conn.map(|c| format_iso8601_utc(c.updated_at_ms)),
            "lastUsedAt": conn.and_then(|c| c.last_used_at_ms).map(format_iso8601_utc),
        })
    }).collect();
    let mut res = HttpResponse::json(200, &Value::Array(items));
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    Ok(res)
}

fn handle_start<E: Fn(&str) -> Option<String>>(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_provider: &str,
    get_env: &E,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let return_to = if req.body.is_empty() {
        safe_return_to(None)
    } else {
        let body: Value = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
        safe_return_to(body.get("returnTo").and_then(Value::as_str))
    };
    let runtime = resolve_runtime_config(provider, get_env);
    if !runtime.provider.configured {
        return Err(map_service_error(CloudServiceError::with_code(
            503,
            "provider-not-configured",
            format!("{} 개인 저장소 연결이 아직 설정되지 않았어요.", runtime.provider.label),
        )));
    }
    let nonce = create_nonce().map_err(map_service_error)?;
    let (verifier, challenge) = create_pkce_pair().map_err(map_service_error)?;
    let oauth_state = encode_oauth_state(
        &OAuthStatePayload { version: 1, provider: provider.into(), user_id: user_id.into(), nonce: nonce.clone(), return_to: return_to.clone(), issued_at: now_ms },
        &runtime.state_secret,
    ).map_err(map_service_error)?;
    let cookie_json = serde_json::to_string(&OAuthCookiePayload {
        version: 1, provider: provider.into(), user_id: user_id.into(), nonce, verifier, return_to, issued_at: now_ms,
    }).map_err(|_| map_service_error(CloudServiceError::upstream("cookie")))?;
    let cookie_val = encrypt_secret(&cookie_json, &token_context(user_id, provider, "oauth-cookie"), &runtime.token_encryption_secret).map_err(map_service_error)?;
    let authorize_url = build_authorize_url(&runtime.provider, &oauth_state, &challenge).map_err(map_service_error)?;
    let mut res = HttpResponse::json(200, &json!({ "authorizeUrl": authorize_url, "expiresInMs": OAUTH_STATE_MAX_AGE_MS }));
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    write_oauth_cookie(&mut res, &cookie_val, OAUTH_STATE_MAX_AGE_MS / 1_000, state.config.is_production());
    Ok(res)
}

fn handle_callback<E: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_provider: &str,
    get_env: &E,
    now_ms: u64,
) -> HttpResponse {
    let secure = state.config.is_production();
    let web_base = resolve_runtime_config("google-drive", get_env).web_app_base_url;
    let done = |loc: String| {
        let mut res = HttpResponse::redirect(&loc);
        write_oauth_cookie(&mut res, "", 0, secure);
        res
    };
    let Some(provider) = canonical_provider_id(raw_provider) else {
        return done(build_callback_redirect_url(&web_base, None, None, "error", Some("unsupported-provider")));
    };
    if ["code", "state", "error"].iter().any(|k| req.query.get(*k).is_some_and(|v| v.len() > 1)) {
        return done(build_callback_redirect_url(&web_base, None, Some(provider), "error", Some("invalid-query")));
    }
    let code = req.query_first("code").filter(|s| !s.is_empty());
    let raw_state = req.query_first("state").filter(|s| !s.is_empty());
    let provider_err = req.query_first("error").filter(|s| !s.is_empty());
    if provider_err.is_some() || code.is_none() || raw_state.is_none() {
        return done(build_callback_redirect_url(&web_base, None, Some(provider), "error", Some(provider_err.unwrap_or("missing-code"))));
    }
    let runtime = resolve_runtime_config(provider, get_env);
    let cookie_val = req.cookie_value(OAUTH_COOKIE_NAME).unwrap_or_default();
    let session_user_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    match complete_callback_connection(state, ledger, &runtime, code.unwrap_or(""), raw_state.unwrap_or(""), &cookie_val, session_user_id, now_ms) {
        Ok(return_to) => done(build_callback_redirect_url(&runtime.web_app_base_url, Some(&return_to), Some(provider), "connected", None)),
        Err(err) => done(build_callback_redirect_url(&runtime.web_app_base_url, None, Some(provider), "error", Some(&err.code))),
    }
}

#[allow(clippy::too_many_arguments)]
fn complete_callback_connection(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    runtime: &RuntimeConfig,
    code: &str,
    raw_state: &str,
    cookie_val: &str,
    session_user_id: Option<&str>,
    now_ms: u64,
) -> Result<String, CloudServiceError> {
    if !runtime.provider.configured {
        return Err(CloudServiceError::with_code(503, "provider-not-configured", "개인 저장소 연결이 설정되지 않았어요."));
    }
    let verified = verify_oauth_state(raw_state, &runtime.state_secret, now_ms)
        .filter(|s| s.provider == runtime.provider.id)
        .ok_or_else(|| CloudServiceError::with_code(400, "invalid-state", "저장소 연결 요청이 만료되었거나 올바르지 않아요."))?;
    let active_user = session_user_id
        .ok_or_else(|| CloudServiceError::with_code(401, "session-required", "저장소 연결을 완료하려면 다시 로그인해 주세요."))?;
    if active_user != verified.user_id {
        return Err(CloudServiceError::with_code(403, "session-user-mismatch", "현재 로그인 계정과 저장소 연결 요청이 일치하지 않아요."));
    }
    let cookie_err = || CloudServiceError::with_code(400, "invalid-oauth-cookie", "저장소 연결 확인 정보를 복구하지 못했어요.");
    let cookie_plain = decrypt_secret(cookie_val, &token_context(&verified.user_id, runtime.provider.id, "oauth-cookie"), &runtime.token_encryption_secret).map_err(|_| cookie_err())?;
    let cookie: OAuthCookiePayload = serde_json::from_str(&cookie_plain).map_err(|_| cookie_err())?;
    if cookie.version != 1 || cookie.provider != verified.provider || cookie.user_id != verified.user_id
        || cookie.nonce != verified.nonce || cookie.return_to != verified.return_to
        || cookie.issued_at != verified.issued_at || !(43..=128).contains(&cookie.verifier.len())
    {
        return Err(CloudServiceError::with_code(400, "oauth-binding-mismatch", "저장소 연결 요청 정보가 일치하지 않아요."));
    }
    // Lock-free outbound HTTP exchange & account profile fetch.
    let tokens = exchange_code(state.outbound.as_ref(), &runtime.provider, code, &cookie.verifier, now_ms)?;
    let profile = fetch_account_profile(state.outbound.as_ref(), &runtime.provider, &tokens.access_token)?;
    let refresh_raw = tokens.refresh_token.as_deref()
        .ok_or_else(|| CloudServiceError::with_code(409, "offline-access-required", "장기 저장 권한을 받지 못했어요. 계정을 다시 연결해 주세요."))?;
    let enc_access = encrypt_secret(&tokens.access_token, &token_context(&verified.user_id, runtime.provider.id, "access"), &runtime.token_encryption_secret)?;
    let enc_refresh = encrypt_secret(refresh_raw, &token_context(&verified.user_id, runtime.provider.id, "refresh"), &runtime.token_encryption_secret)?;
    let scope = if tokens.scope.is_empty() { runtime.provider.scopes.join(" ") } else { tokens.scope };
    let record = PersonalCloudConnection {
        user_id: verified.user_id.clone(), provider: runtime.provider.id.into(),
        provider_account_id: profile.provider_account_id, account_label: profile.account_label,
        encrypted_access_token: enc_access, encrypted_refresh_token: enc_refresh,
        token_type: tokens.token_type, scope, access_token_expires_at_ms: tokens.expires_at_ms,
        created_at_ms: now_ms, updated_at_ms: now_ms, last_used_at_ms: None,
    };
    run_ledger(state, ledger, false, |d| { d.upsert(record); Ok(Value::Null) })
        .map_err(|_| CloudServiceError::upstream("commit failed"))?;
    Ok(safe_return_to(Some(&verified.return_to)))
}

fn handle_access_token<E: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    ctx: &RequestContext,
    raw_provider: &str,
    get_env: &E,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let runtime = resolve_runtime_config(provider, get_env);
    if !runtime.provider.configured {
        return Err(map_service_error(CloudServiceError::with_code(503, "provider-not-configured", "개인 저장소 연결이 설정되지 않았어요.")));
    }
    let rec_val = run_ledger(state, ledger, true, |d| Ok(serde_json::to_value(d.find(user_id, provider)).unwrap_or(Value::Null)))?;
    let record: PersonalCloudConnection = serde_json::from_value(rec_val).map_err(|_| {
        map_service_error(CloudServiceError::with_code(404, "connection-not-found", "연결된 개인 저장소 계정이 없어요."))
    })?;
    let mut access_token = decrypt_secret(&record.encrypted_access_token, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret).map_err(map_service_error)?;
    let mut expires_at_ms = record.access_token_expires_at_ms;
    let mut scope = record.scope.clone();
    let mut token_type = record.token_type.clone();
    if expires_at_ms <= now_ms.saturating_add(REFRESH_BUFFER_MS) {
        let refresh_tok = decrypt_secret(&record.encrypted_refresh_token, &token_context(user_id, provider, "refresh"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        // Lock-free refresh HTTP call.
        let refreshed = refresh_token(state.outbound.as_ref(), &runtime.provider, &refresh_tok, now_ms).map_err(map_service_error)?;
        let next_refresh = refreshed.refresh_token.as_deref().ok_or_else(|| {
            map_service_error(CloudServiceError::with_code(409, "offline-access-required", "장기 저장 권한을 받지 못했어요. 계정을 다시 연결해 주세요."))
        })?;
        let enc_access = encrypt_secret(&refreshed.access_token, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        let enc_refresh = encrypt_secret(next_refresh, &token_context(user_id, provider, "refresh"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        let next_scope = if refreshed.scope.is_empty() { record.scope.clone() } else { refreshed.scope };
        run_ledger(state, ledger, false, |d| {
            d.update_tokens(user_id, provider, enc_access, enc_refresh, refreshed.token_type.clone(), next_scope.clone(), refreshed.expires_at_ms, now_ms);
            Ok(Value::Null)
        })?;
        access_token = refreshed.access_token;
        expires_at_ms = refreshed.expires_at_ms;
        scope = next_scope;
        token_type = refreshed.token_type;
    } else {
        run_ledger(state, ledger, false, |d| { d.touch(user_id, provider, now_ms); Ok(Value::Null) })?;
    }
    let mut res = HttpResponse::json(200, &json!({
        "accessToken": access_token, "tokenType": token_type,
        "expiresAt": format_iso8601_utc(expires_at_ms),
        "scope": split_scope(&scope), "accountLabel": mask_account_label(&record.account_label),
    }));
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    Ok(res)
}

fn handle_disconnect<E: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    ctx: &RequestContext,
    raw_provider: &str,
    get_env: &E,
) -> Result<HttpResponse, ApiError> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let runtime = resolve_runtime_config(provider, get_env);
    let rec_val = run_ledger(state, ledger, true, |d| Ok(serde_json::to_value(d.find(user_id, provider)).unwrap_or(Value::Null)))?;
    if let Ok(rec) = serde_json::from_value::<PersonalCloudConnection>(rec_val) {
        if runtime.provider.configured {
            if let Ok(tok) = decrypt_secret(&rec.encrypted_access_token, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret) {
                revoke_token(state.outbound.as_ref(), provider, &tok);
            }
        }
    }
    let removed = run_ledger(state, ledger, false, |d| Ok(json!(d.remove(user_id, provider))))?;
    let mut res = HttpResponse::json(200, &json!({ "disconnected": removed }));
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    const ENC_SECRET: &str = "personal-cloud-test-token-encryption-key-32b";
    const STATE_SECRET: &str = "personal-cloud-test-oauth-state-secret-32b!!";

    struct StubOutbound;
    impl OutboundHttpClient for StubOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            let body = if req.url.contains("oauth2.googleapis.com/token") {
                Bytes::from_static(br#"{"access_token":"tok-fresh","refresh_token":"ref-fresh","token_type":"Bearer","expires_in":3600,"scope":"openid email"}"#)
            } else if req.url.contains("userinfo") {
                Bytes::from_static(br#"{"sub":"google-sub-1","email":"artist@example.test"}"#)
            } else {
                Bytes::new()
            };
            Ok(OutboundResponse { status: 200, headers: vec![], body })
        }
    }

    fn test_env(key: &str) -> Option<String> {
        match key {
            "GOOGLE_DRIVE_OAUTH_CLIENT_ID" => Some("cid-123".into()),
            "GOOGLE_DRIVE_OAUTH_CLIENT_SECRET" => Some("csec-456".into()),
            "PERSONAL_CLOUD_OAUTH_STATE_SECRET" => Some(STATE_SECRET.into()),
            "PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY" => Some(ENC_SECRET.into()),
            "WEB_APP_BASE_URL" => Some("https://www.toonstudio.cloud".into()),
            _ => None,
        }
    }

    #[test]
    fn secret_envelope_and_s2_state_roundtrip_and_tamper_rejection() {
        let ctx = token_context("user-1", "google-drive", "access");
        let env = encrypt_secret("ya29.secret-token", &ctx, ENC_SECRET).expect("enc");
        assert!(env.starts_with("v1.") && env.split('.').count() == 4);
        assert_eq!(decrypt_secret(&env, &ctx, ENC_SECRET).unwrap(), "ya29.secret-token");
        assert!(decrypt_secret(&env, &token_context("user-2", "google-drive", "access"), ENC_SECRET).is_err());
        let mut tampered = env.clone();
        tampered.pop();
        tampered.push(if env.ends_with('A') { 'B' } else { 'A' });
        assert!(decrypt_secret(&tampered, &ctx, ENC_SECRET).is_err());

        let now_ms = 1_785_459_600_000;
        let payload = OAuthStatePayload {
            version: 1, provider: "google-drive".into(), user_id: "user-1".into(),
            nonce: "abcdefghijklmnop12345678".into(), return_to: "/studio?view=storage".into(), issued_at: now_ms,
        };
        let encoded = encode_oauth_state(&payload, STATE_SECRET).expect("state");
        assert!(encoded.starts_with("s2."));
        assert_eq!(verify_oauth_state(&encoded, STATE_SECRET, now_ms + 5_000).unwrap().user_id, "user-1");
        assert!(verify_oauth_state(&encoded, STATE_SECRET, now_ms + 700_000).is_none());
        assert!(verify_oauth_state(&encoded.replace("s2.", "s1."), STATE_SECRET, now_ms).is_none());
    }

    #[test]
    fn start_callback_refresh_and_masking_work_end_to_end() {
        assert_eq!(mask_account_label("artist@example.test"), "ar****@example.test");
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory").with_outbound(Arc::new(StubOutbound));
        let ledger = Mutex::new(PersonalCloudLedger::default());
        let now_ms = 1_785_459_600_000;
        let ctx = RequestContext {
            request_id: "req-1".into(),
            auth_user: Some(VerifiedSession { user_id: "user-1".into(), session_version: 1, expires_at_ms: now_ms + 3_600_000 }),
            auth_source: None,
        };
        let (p, nlp, rq, q) = parse_request_target("/api/personal-cloud/oauth/google-drive/start");
        let start_req = HttpRequest {
            method: HttpMethod::Post, raw_target: "/api/personal-cloud/oauth/google-drive/start".into(),
            path: p, normalized_lower_path: nlp, raw_query: rq, query: q, headers: vec![],
            body: Bytes::from_static(br#"{"returnTo":"/studio?view=storage"}"#),
        };
        let start_res = handle_start(&state, &start_req, &ctx, "google-drive", &test_env, now_ms).expect("start");
        let set_cookie = start_res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("set-cookie")).unwrap().1.as_ref();
        assert!(set_cookie.contains("Path=/api/personal-cloud/oauth"));
        let cookie_val = set_cookie.split(';').next().unwrap().split_once('=').unwrap().1;
        let ResponseBody::Bytes(ref b) = start_res.body else { panic!("bytes"); };
        let start_json: Value = serde_json::from_slice(b).unwrap();
        let auth_url = url::Url::parse(start_json["authorizeUrl"].as_str().unwrap()).unwrap();
        let state_param = auth_url.query_pairs().find(|(k, _)| k == "state").unwrap().1.into_owned();

        let cb_target = format!("/api/personal-cloud/oauth/google-drive/callback?code=c1&state={state_param}");
        let (p2, nlp2, rq2, q2) = parse_request_target(&cb_target);
        let cb_req = HttpRequest {
            method: HttpMethod::Get, raw_target: cb_target, path: p2, normalized_lower_path: nlp2,
            raw_query: rq2, query: q2, headers: vec![("cookie".into(), format!("{OAUTH_COOKIE_NAME}={cookie_val}"))], body: Bytes::new(),
        };
        let cb_res = handle_callback(&state, &ledger, &cb_req, &ctx, "google-drive", &test_env, now_ms + 1_000);
        assert_eq!(cb_res.status, 302);
        assert!(cb_res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("location")).unwrap().1.contains("cloud=connected"));

        let tok_res = handle_access_token(&state, &ledger, &ctx, "google-drive", &test_env, now_ms + 3_550_000).expect("refresh");
        let ResponseBody::Bytes(ref tb) = tok_res.body else { panic!("bytes"); };
        let tok_json: Value = serde_json::from_slice(tb).unwrap();
        assert_eq!(tok_json["accessToken"], "tok-fresh");
        assert_eq!(tok_json["accountLabel"], "ar****@example.test");
    }
}
