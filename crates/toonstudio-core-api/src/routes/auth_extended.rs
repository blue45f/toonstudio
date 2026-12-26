#![forbid(unsafe_code)]
//! `auth` 확장 핸들러 (이메일 인증 재전송, 비밀번호 재설정, 계정 통합, OAuth·SSO 위임).

use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};
use std::sync::RwLock;

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::config::ServerConfig;
use crate::crypto::{
    format_iso8601_utc, hash_password, missing_password_policy_error, password_policy_error,
    random_uuid_v4, sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundHttpClient;
use crate::routes::auth_extended_oauth;
use crate::routes::auth_extended_sso::{self, OrganizationSsoState};
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

#[derive(Debug, Clone)]
struct OAuthExchangeEntry {
    user_id: String,
    expires_at_ms: u64,
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
struct AuthExtendedInner {
    password_overrides: HashMap<String, String>,
    extra_providers: HashMap<String, BTreeSet<String>>,
    #[serde(with = "super::domain_store::pairs")]
    oauth_subjects: HashMap<(String, String), String>,
    merged_into: HashMap<String, String>,
    #[serde(skip)]
    dispatched_tokens: HashMap<(String, String), String>,
    #[serde(skip)]
    oauth_exchange_codes: HashMap<String, OAuthExchangeEntry>,
}

#[derive(Default)]
pub struct AuthExtendedState {
    inner: RwLock<AuthExtendedInner>,
    pub sso: OrganizationSsoState,
    pub(crate) oauth_jwks: auth_extended_oauth::jwks::OAuthJwksCache,
}

impl AuthExtendedState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn effective_password_hash(&self, user: &UserRecord) -> Option<String> {
        if let Ok(guard) = self.inner.read() {
            if let Some(over) = guard.password_overrides.get(&user.id) {
                return Some(over.clone());
            }
        }
        user.password_hash.clone()
    }

    pub fn is_user_merged(&self, user_id: &str) -> bool {
        self.inner
            .read()
            .is_ok_and(|g| g.merged_into.contains_key(user_id))
    }

    pub fn linked_providers_for(&self, user: &UserRecord) -> BTreeSet<String> {
        let mut set = user.linked_providers.clone();
        if let Ok(guard) = self.inner.read() {
            if let Some(extra) = guard.extra_providers.get(&user.id) {
                set.extend(extra.iter().cloned());
            }
        }
        set
    }

    pub fn unlink_oauth_provider(&self, user_id: &str, provider: &str) -> bool {
        let Ok(mut guard) = self.inner.write() else {
            return false;
        };
        let removed_extra = guard
            .extra_providers
            .get_mut(user_id)
            .is_some_and(|extra| extra.remove(provider));
        let before = guard.oauth_subjects.len();
        guard
            .oauth_subjects
            .retain(|(p, _), uid| !(p == provider && uid == user_id));
        removed_extra || guard.oauth_subjects.len() < before
    }

    pub fn take_dispatched_token(&self, purpose: &str, email: &str) -> Option<String> {
        self.inner
            .write()
            .ok()?
            .dispatched_tokens
            .remove(&(purpose.to_string(), email.to_ascii_lowercase()))
    }

    pub fn seed_oauth_exchange_code(&self, code: &str, user_id: &str, ttl_ms: u64) {
        if let Ok(mut guard) = self.inner.write() {
            guard.oauth_exchange_codes.insert(
                sha256_hex(code.as_bytes()),
                OAuthExchangeEntry {
                    user_id: user_id.to_string(),
                    expires_at_ms: unix_timestamp_ms() + ttl_ms,
                },
            );
        }
    }

    pub(crate) fn find_oauth_subject(&self, provider: &str, sub: &str) -> Option<String> {
        self.inner.read().ok()?.oauth_subjects.get(&(provider.to_string(), sub.to_string())).cloned()
    }

    pub(crate) fn insert_oauth_subject(&self, provider: &str, sub: &str, user_id: &str) -> Result<(), ApiError> {
        let mut guard = self.inner.write().map_err(|_| ApiError::new(500, json!({ "error": "Auth state poisoned" })))?;
        guard.oauth_subjects.insert((provider.to_string(), sub.to_string()), user_id.to_string());
        Ok(())
    }

    pub(crate) fn link_oauth_identity(&self, provider: &str, sub: &str, user_id: &str, stored_providers: &BTreeSet<String>) -> Result<(), &'static str> {
        let mut guard = self.inner.write().map_err(|_| "poisoned")?;
        let key = (provider.to_string(), sub.to_string());
        if let Some(owner) = guard.oauth_subjects.get(&key) {
            return if owner == user_id { Ok(()) } else { Err("identity_already_linked") };
        }
        let has_provider = stored_providers.contains(provider)
            || guard.extra_providers.get(user_id).is_some_and(|s| s.contains(provider))
            || guard.oauth_subjects.iter().any(|((p, _), uid)| p == provider && uid == user_id);
        if has_provider {
            return Err("provider_already_linked");
        }
        guard.oauth_subjects.insert(key, user_id.to_string());
        guard.extra_providers.entry(user_id.to_string()).or_default().insert(provider.to_string());
        Ok(())
    }

    #[cfg(test)]
    pub(crate) fn link_oauth_subject(
        &self,
        provider: &str,
        sub: &str,
        user_id: &str,
    ) -> Result<(), ApiError> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| ApiError::new(500, json!({ "error": "Auth state poisoned" })))?;
        let key = (provider.to_string(), sub.to_string());
        if let Some(existing) = guard.oauth_subjects.get(&key) {
            if existing != user_id {
                return Err(ApiError::conflict(
                    "OAUTH_ALREADY_LINKED",
                    "이미 다른 계정에 연결된 계정이에요.",
                    None,
                ));
            }
        }
        guard.oauth_subjects.insert(key, user_id.to_string());
        guard
            .extra_providers
            .entry(user_id.to_string())
            .or_default()
            .insert(provider.to_string());
        Ok(())
    }

    pub(crate) fn exchange_oauth_code(
        &self,
        code: &str,
        now_ms: u64,
        storage: &dyn CoreStorage,
    ) -> Result<UserRecord, ApiError> {
        let code_hash = sha256_hex(code.as_bytes());
        let entry = self
            .inner
            .write()
            .map_err(|_| ApiError::new(500, json!({ "error": "Auth state poisoned" })))?
            .oauth_exchange_codes
            .remove(&code_hash);
        let Some(valid) = entry.filter(|e| e.expires_at_ms >= now_ms) else {
            return Err(ApiError::unauthorized(
                None,
                "만료되었거나 유효하지 않은 교환 코드예요.",
            ));
        };
        storage
            .find_user_by_id(&valid.user_id)
            .filter(|u| u.status == "active" && !self.is_user_merged(&u.id))
            .ok_or_else(|| ApiError::unauthorized(None, "사용자를 찾을 수 없어요."))
    }

    #[cfg(test)]
    pub(crate) fn upsert_oauth_user(
        &self,
        provider: &str,
        sub: &str,
        email: &str,
        name_opt: Option<String>,
        storage: &dyn CoreStorage,
    ) -> UserRecord {
        let existing_id = self.inner.read().ok().and_then(|g| {
            g.oauth_subjects
                .get(&(provider.to_string(), sub.to_string()))
                .cloned()
        });
        if let Some(uid) = existing_id {
            if let Some(u) = storage.find_user_by_id(&uid) {
                return u;
            }
        }
        if let Some(u) = storage.find_user_by_email(email) {
            let _ = self.link_oauth_subject(provider, sub, &u.id);
            return u;
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let mut providers = BTreeSet::new();
        providers.insert(provider.to_string());
        let user = UserRecord {
            id: format!("usr_{}", random_uuid_v4()),
            email: email.to_string(),
            name: name_opt.or_else(|| email.split('@').next().map(str::to_string)),
            image: None,
            avatar: "#1F4435".to_string(),
            role: "user".to_string(),
            password_hash: None,
            email_verified_at: Some(now_iso.clone()),
            status: "active".to_string(),
            session_version: 1,
            linked_providers: providers,
            created_at: now_iso,
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        };
        let _ = storage.create_user(user.clone());
        if let Ok(mut guard) = self.inner.write() {
            guard
                .oauth_subjects
                .insert((provider.to_string(), sub.to_string()), user.id.clone());
        }
        storage.find_user_by_id(&user.id).unwrap_or(user)
    }
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = auth_extended_sso::handle(req, ctx, config, storage, &state.sso)? {
        return Ok(Some(res));
    }

    let path = req.normalized_lower_path.as_str();
    match (&req.method, path) {
        (HttpMethod::Post, "/api/auth/email/verification/resend") => {
            resend_email_verification(req, config, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/auth/password/reset/request") => {
            request_password_reset(req, config, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/auth/password/reset/confirm") => {
            confirm_password_reset(req, config, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/google/id-token") => {
            auth_extended_oauth::oauth_google_id_token(req, ctx, config, storage, state, outbound, false).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/google/link") => {
            auth_extended_oauth::oauth_google_id_token(req, ctx, config, storage, state, outbound, true).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/exchange") => {
            auth_extended_oauth::oauth_exchange(req, config, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/apple/callback") => {
            auth_extended_oauth::oauth_apple_callback(req, config, storage, state, outbound).map(Some)
        }
        (HttpMethod::Post, "/api/auth/account-merge/code") => {
            issue_account_merge_code(ctx, storage).map(Some)
        }
        (HttpMethod::Post, "/api/auth/account-merge/preview") => {
            preview_account_merge(req, ctx, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/auth/account-merge/confirm") => {
            confirm_account_merge(req, ctx, config, storage, state).map(Some)
        }
        _ => dispatch_oauth_dynamic(req, ctx, config, storage, state, outbound),
    }
}

fn dispatch_oauth_dynamic(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(rest) = req.normalized_lower_path.strip_prefix("/api/auth/oauth/") else {
        return Ok(None);
    };
    let segs: Vec<&str> = rest.split('/').collect();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get, [provider, "start"]) => {
            auth_extended_oauth::oauth_start(provider, req, config, storage, state, None).map(Some)
        }
        (HttpMethod::Get, [provider, "link", "start"]) => {
            let Some(principal) = &ctx.auth_user else {
                return Err(ApiError::unauthorized(None, "계정을 연결하려면 다시 로그인해 주세요."));
            };
            auth_extended_oauth::oauth_start(provider, req, config, storage, state, Some(&principal.user_id)).map(Some)
        }
        (HttpMethod::Get, [provider, "callback"]) => Ok(Some(auth_extended_oauth::oauth_callback(
            provider, req, config, storage, state, outbound,
        ))),
        (HttpMethod::Post, [provider, "demo"]) => {
            auth_extended_oauth::oauth_demo(provider, req, config, storage, state).map(Some)
        }
        _ => Ok(None),
    }
}

fn resend_email_verification(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_body(req)?;
    let email = body
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !storage.check_rate_limit(
        &format!("email-verify-resend:{email}"),
        10,
        600_000,
        unix_timestamp_ms(),
    ) {
        return Err(ApiError::new(
            429,
            json!({ "error": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    assert_email_delivery_available(config)?;
    if is_valid_email(&email) {
        if let Some(user) = storage.find_user_by_email(&email) {
            if user.status == "active"
                && user.email_verified_at.is_none()
                && user.password_hash.is_some()
            {
                issue_auth_dispatch("verify-email", &user, storage, state)?;
            }
        }
    }
    Ok(HttpResponse::json(
        200,
        &json!({ "ok": true, "message": "입력하신 이메일로 인증 안내를 보냈어요." }),
    ))
}

fn request_password_reset(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_body(req)?;
    let email = body
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !storage.check_rate_limit(
        &format!("pw-reset-req:{email}"),
        10,
        600_000,
        unix_timestamp_ms(),
    ) {
        return Err(ApiError::new(
            429,
            json!({ "error": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    assert_email_delivery_available(config)?;
    if is_valid_email(&email) {
        if let Some(user) = storage.find_user_by_email(&email) {
            let has_pw = state.effective_password_hash(&user).is_some();
            if user.status == "active" && user.email_verified_at.is_some() && has_pw {
                issue_auth_dispatch("reset-password", &user, storage, state)?;
            }
        }
    }
    Ok(HttpResponse::json(
        200,
        &json!({ "ok": true, "message": "비밀번호 재설정 안내를 이메일로 보냈어요." }),
    ))
}

fn confirm_password_reset(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_body(req)?;
    let raw_token = body
        .get("token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if !storage.check_rate_limit("pw-reset-confirm", 30, 600_000, unix_timestamp_ms()) {
        return Err(ApiError::new(
            429,
            json!({ "error": "요청이 너무 많아요." }),
        ));
    }
    let Some(password) = body.get("password").and_then(Value::as_str) else {
        return Err(ApiError::new(
            400,
            json!({ "error": missing_password_policy_error() }),
        ));
    };
    if let Some(err_msg) = password_policy_error(password) {
        return Err(ApiError::new(400, json!({ "error": err_msg })));
    }
    if raw_token.is_empty() {
        return Err(ApiError::bad_request(
            "만료되었거나 이미 사용된 비밀번호 재설정 링크예요.",
        ));
    }
    let token_hash = sha256_hex(raw_token.as_bytes());
    let now_ms = unix_timestamp_ms();
    let Some(user_id) = storage
        .consume_one_time_token("reset-password", &token_hash, now_ms)
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?
    else {
        return Err(ApiError::bad_request(
            "만료되었거나 이미 사용된 비밀번호 재설정 링크예요.",
        ));
    };
    let Some(user) = storage.find_user_by_id(&user_id) else {
        return Err(ApiError::bad_request(
            "만료되었거나 이미 사용된 비밀번호 재설정 링크예요.",
        ));
    };
    if user.status != "active" || state.is_user_merged(&user_id) {
        return Err(ApiError::bad_request("사용할 수 없는 계정이에요."));
    }
    let pw_hash = hash_password(password)
        .map_err(|_| ApiError::new(503, json!({ "error": "비밀번호를 암호화하지 못했어요." })))?;
    if let Ok(mut guard) = state.inner.write() {
        guard.password_overrides.insert(user_id.clone(), pw_hash);
    }
    storage
        .verify_user_email(&user_id, &format_iso8601_utc(now_ms))
        .map_err(|_| crate::security_middleware::database_unavailable_503("auth"))?;
    storage
        .revoke_user_sessions(&user_id)
        .map_err(|_| crate::security_middleware::database_unavailable_503("auth"))?;
    let mut res = HttpResponse::json(200, &json!({ "ok": true }));
    res.clear_cookie(session_cookie_name(config), config.is_production());
    Ok(res)
}

fn issue_account_merge_code(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let now_ms = unix_timestamp_ms();
    if !storage.check_rate_limit(
        &format!("acct-merge:{}", principal.user_id),
        20,
        600_000,
        now_ms,
    ) {
        return Err(ApiError::new(
            429,
            json!({ "error": "요청이 너무 많아요." }),
        ));
    }
    let token = format!("mrg_{}", random_uuid_v4());
    let expires_at_ms = now_ms + 15 * 60 * 1_000;
    storage
        .issue_one_time_token(
            "account-merge",
            &principal.user_id,
            &sha256_hex(token.as_bytes()),
            expires_at_ms,
        )
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    Ok(HttpResponse::json(
        200,
        &json!({
            "ok": true,
            "token": token,
            "expiresAt": format_iso8601_utc(expires_at_ms),
        }),
    ))
}

fn preview_account_merge(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let body = parse_json_body(req)?;
    let raw_token = body
        .get("token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if raw_token.is_empty() {
        return Err(ApiError::bad_request("계정 통합 코드가 필요해요."));
    }
    let token_hash = sha256_hex(raw_token.as_bytes());
    let Some(source_id) = storage
        .consume_one_time_token("account-merge", &token_hash, unix_timestamp_ms())
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?
    else {
        return Err(ApiError::bad_request(
            "만료되었거나 유효하지 않은 통합 코드예요.",
        ));
    };
    let expires_at_ms = unix_timestamp_ms() + 15 * 60 * 1_000;
    let _ = storage.issue_one_time_token("account-merge", &source_id, &token_hash, expires_at_ms);

    if source_id == principal.user_id {
        return Err(ApiError::bad_request("같은 계정은 통합할 수 없어요."));
    }
    let Some(source) = storage.find_user_by_id(&source_id) else {
        return Err(ApiError::not_found("원본 계정을 찾지 못했어요."));
    };
    let Some(target) = storage.find_user_by_id(&principal.user_id) else {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    };
    let src_providers: Vec<String> = state.linked_providers_for(&source).into_iter().collect();
    let dst_providers: Vec<String> = state.linked_providers_for(&target).into_iter().collect();
    Ok(HttpResponse::json(
        200,
        &json!({
            "ok": true,
            "source": { "name": source.name, "email": source.email, "providers": src_providers, "profile": user_projection(&source) },
            "target": { "name": target.name, "email": target.email, "providers": dst_providers, "profile": user_projection(&target) },
            "affectedRecordCount": 0,
            "deduplicatedRecordCount": 0,
            "expiresAt": format_iso8601_utc(expires_at_ms),
            "warnings": [],
        }),
    ))
}

fn confirm_account_merge(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let body = parse_json_body(req)?;
    let raw_token = body
        .get("token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if raw_token.is_empty() {
        return Err(ApiError::bad_request("계정 통합 코드가 필요해요."));
    }
    let Some(source_id) = storage
        .consume_one_time_token(
            "account-merge",
            &sha256_hex(raw_token.as_bytes()),
            unix_timestamp_ms(),
        )
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?
    else {
        return Err(ApiError::bad_request(
            "만료되었거나 이미 사용된 통합 코드예요.",
        ));
    };
    if source_id == principal.user_id {
        return Err(ApiError::bad_request("같은 계정은 통합할 수 없어요."));
    }
    let Some(source) = storage.find_user_by_id(&source_id) else {
        return Err(ApiError::not_found("원본 계정을 찾지 못했어요."));
    };
    let Some(target) = storage.find_user_by_id(&principal.user_id) else {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Auth state poisoned" })))?;
    let mut target_providers = target.linked_providers.clone();
    if let Some(extra) = guard.extra_providers.get(&target.id) {
        target_providers.extend(extra.iter().cloned());
    }
    for ((prov, _), owner) in &guard.oauth_subjects {
        if owner == &target.id {
            target_providers.insert(prov.clone());
        }
    }
    if guard
        .oauth_subjects
        .iter()
        .any(|((prov, _), owner)| owner == &source_id && target_providers.contains(prov))
    {
        return Err(ApiError::conflict(
            "ACCOUNT_MERGE_PROVIDER_CONFLICT",
            "같은 소셜 로그인 제공자가 두 계정에 모두 연결되어 있어 통합할 수 없어요.",
            None,
        ));
    }
    let mut source_providers = source.linked_providers.clone();
    if let Some(extra) = guard.extra_providers.remove(&source_id) {
        source_providers.extend(extra);
    }
    for ((prov, _), owner) in guard.oauth_subjects.iter_mut() {
        if owner == &source_id {
            *owner = target.id.clone();
            source_providers.insert(prov.clone());
        }
    }
    guard.extra_providers.entry(target.id.clone()).or_default().extend(source_providers);
    guard.merged_into.insert(source_id.clone(), target.id.clone());
    drop(guard);
    storage
        .revoke_user_sessions(&source_id)
        .map_err(|_| crate::security_middleware::database_unavailable_503("auth"))?;
    let mut res = HttpResponse::json(
        200,
        &json!({
            "ok": true,
            "mergedUserId": target.id,
            "sourceUserId": source_id,
            "user": user_projection(&target),
        }),
    );
    apply_session_cookie(&mut res, &target, config);
    Ok(res)
}

fn issue_auth_dispatch(
    purpose: &str,
    user: &UserRecord,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<(), ApiError> {
    let token = random_uuid_v4();
    let now_ms = unix_timestamp_ms();
    storage
        .issue_one_time_token(
            purpose,
            &user.id,
            &sha256_hex(token.as_bytes()),
            now_ms + 30 * 60 * 1_000,
        )
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    if let Ok(mut guard) = state.inner.write() {
        guard.dispatched_tokens.insert(
            (purpose.to_string(), user.email.to_ascii_lowercase()),
            token,
        );
    }
    Ok(())
}

fn assert_email_delivery_available(config: &ServerConfig) -> Result<(), ApiError> {
    if !config.is_production() || config.allow_local_auto_verify_signup {
        return Ok(());
    }
    if std::env::var("RESEND_API_KEY")
        .ok()
        .is_some_and(|v| !v.trim().is_empty())
    {
        return Ok(());
    }
    Err(ApiError::new(
        503,
        json!({ "error": "이메일 인증 서비스 설정이 완료되지 않았어요. 잠시 후 다시 시도해 주세요." }),
    ))
}

pub(crate) fn apply_session_cookie(
    res: &mut HttpResponse,
    user: &UserRecord,
    config: &ServerConfig,
) {
    let jwt = sign_session_jwt(
        &user.id,
        user.session_version,
        &config.auth_session_secret,
        unix_timestamp_ms(),
    );
    let wrapped = encrypt_session_cookie_token(&jwt, &config.auth_session_secret).unwrap_or(jwt);
    res.set_cookie(
        session_cookie_name(config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        config.is_production(),
    );
}

pub(crate) fn user_projection(user: &UserRecord) -> Value {
    json!({
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "image": user.image,
        "role": match user.role.as_str() { "admin" => "admin", "operator" => "operator", "creator" => "creator", _ => "user" },
    })
}

pub(crate) fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

pub(crate) fn is_valid_email(email: &str) -> bool {
    !email.is_empty()
        && email.contains('@')
        && email.split('@').nth(1).is_some_and(|d| d.contains('.'))
}

fn is_dev_loopback_origin(trimmed: &str) -> bool {
    if trimmed == "http://localhost" || trimmed == "http://127.0.0.1" {
        return true;
    }
    let Some(port) = trimmed
        .strip_prefix("http://localhost:")
        .or_else(|| trimmed.strip_prefix("http://127.0.0.1:"))
    else {
        return false;
    };
    !port.is_empty() && port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit())
}

pub(crate) fn resolve_web_base(req: &HttpRequest, config: &ServerConfig) -> String {
    if let Some(origin) = req.single_header("origin") {
        let trimmed = origin.trim().trim_end_matches('/');
        if config.cors_allowed_origins.contains(trimmed)
            || (!config.is_production() && is_dev_loopback_origin(trimmed))
        {
            return trimmed.to_string();
        }
    }
    format!("https://{}", config.canonical_host)
}

impl super::domain_store::DomainState for AuthExtendedState {
    const NAME: &'static str = "auth_extended";
    fn snapshot(&self) -> Result<Value, super::domain_store::StoreError> {
        let inner = serde_json::to_value(&self.inner).map_err(|_| super::domain_store::StoreError)?;
        Ok(json!({"inner":inner,"sso":self.sso.snapshot()?}))
    }
    fn snapshot_bytes(&self) -> Result<Vec<u8>, super::domain_store::StoreError> {
        #[derive(serde::Serialize)]
        struct AuthRef<'a> { inner: &'a RwLock<AuthExtendedInner>, sso: &'a RwLock<auth_extended_sso::OrganizationSsoInner> }
        serde_json::to_vec(&AuthRef { inner: &self.inner, sso: &self.sso.inner }).map_err(|_| super::domain_store::StoreError)
    }
    fn restore(&self, value: Value) -> Result<(), super::domain_store::StoreError> {
        #[derive(serde::Deserialize)]
        struct StoredAuth { inner: AuthExtendedInner, sso: Value }
        let StoredAuth { inner, sso } = serde_json::from_value(value).map_err(|_| super::domain_store::StoreError)?;
        let mut g = self.inner.write().map_err(|_| super::domain_store::StoreError)?;
        self.sso.restore(sso)?;
        *g = AuthExtendedInner { dispatched_tokens: std::mem::take(&mut g.dispatched_tokens), oauth_exchange_codes: std::mem::take(&mut g.oauth_exchange_codes), ..inner };
        Ok(())
    }
    fn restore_bytes(&self, bytes: &[u8]) -> Result<(), super::domain_store::StoreError> {
        #[derive(serde::Deserialize)]
        struct StoredAuthBytes { inner: AuthExtendedInner, sso: auth_extended_sso::OrganizationSsoInner }
        let StoredAuthBytes { inner, sso } = serde_json::from_slice(bytes).map_err(|_| super::domain_store::StoreError)?;
        let mut g = self.inner.write().map_err(|_| super::domain_store::StoreError)?;
        self.sso.restore_inner(sso)?;
        *g = AuthExtendedInner { dispatched_tokens: std::mem::take(&mut g.dispatched_tokens), oauth_exchange_codes: std::mem::take(&mut g.oauth_exchange_codes), ..inner };
        Ok(())
    }
}
