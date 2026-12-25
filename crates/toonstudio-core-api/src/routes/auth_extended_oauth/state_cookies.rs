#![forbid(unsafe_code)]
//! OAuth 상태·PKCE·쿠키(Apple SameSite=None / __Host-)·출신 검증·엄격 계정 매칭 헬퍼.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::providers::{NormalizedOAuthProfile, OAuthEnv, OAuthProvider};
use crate::aes_gcm::{
    aes256_gcm_decrypt, aes256_gcm_encrypt, decrypt_session_cookie_token, VerifiedSession,
};
use crate::config::ServerConfig;
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, format_iso8601_utc, hex_encode,
    hmac_sha256, random_bytes, random_uuid_v4, sha256, unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::auth_extended::{resolve_web_base, AuthExtendedState};
use crate::security_middleware::{is_allowed_csrf_origin, session_cookie_name, ApiError};
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

pub(super) const OAUTH_STATE_MAX_LENGTH: usize = 512;
pub(super) const OAUTH_STATE_TTL_MS: u64 = 10 * 60_000;
pub(super) const OAUTH_CODE_MAX_LENGTH: usize = 2_048;
pub(super) const OAUTH_COOKIE_MAX_AGE_SECS: u64 = 600;
const AVATAR_COLORS: [&str; 6] = [
    "#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum OAuthStatePurpose {
    Login,
    Link { user_id: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum OAuthAccountError {
    AccountLinkRequired,
    AccountBlocked(&'static str),
    IdentityAlreadyLinked,
    ProviderAlreadyLinked,
    Internal,
}

fn oauth_cookie_name(base: &str, is_prod: bool) -> String {
    if is_prod {
        format!("__Host-{base}")
    } else {
        base.to_string()
    }
}

pub(crate) fn oauth_state_cookie_name(p: OAuthProvider, is_prod: bool) -> String {
    oauth_cookie_name(&format!("toonstudio-oauth-state-{}", p.as_str()), is_prod)
}

pub(crate) fn oauth_pkce_cookie_name(p: OAuthProvider, is_prod: bool) -> String {
    oauth_cookie_name(&format!("toonstudio-oauth-pkce-{}", p.as_str()), is_prod)
}

pub(crate) fn oauth_link_session_cookie_name(p: OAuthProvider, is_prod: bool) -> String {
    oauth_cookie_name(
        &format!("toonstudio-oauth-link-session-{}", p.as_str()),
        is_prod,
    )
}

pub(super) fn set_oauth_cookie(
    res: &mut HttpResponse,
    name: &str,
    value: &str,
    p: OAuthProvider,
    max_age_secs: u64,
    is_prod: bool,
) {
    let path = if is_prod {
        "/".to_string()
    } else {
        format!("/api/auth/oauth/{}", p.as_str())
    };
    let same_site = if p == OAuthProvider::Apple {
        "None"
    } else {
        "Lax"
    };
    res.add_header(
        "Set-Cookie",
        &format!(
            "{name}={value}; Path={path}; HttpOnly; Secure; SameSite={same_site}; Max-Age={max_age_secs}"
        ),
    );
}

pub(super) fn clear_oauth_cookie(
    res: &mut HttpResponse,
    name: &str,
    p: OAuthProvider,
    is_prod: bool,
) {
    set_oauth_cookie(res, name, "", p, 0, is_prod);
}

fn apple_link_cookie_key(secret: &str) -> [u8; 32] {
    hmac_sha256(secret.as_bytes(), b"toonstudio:session-cookie:enc1:apple-link")
}

pub(super) fn encrypt_apple_link_session(token: &str, secret: &str) -> Option<String> {
    let iv: [u8; 12] = random_bytes(12).ok()?.try_into().ok()?;
    let (cipher, tag) = aes256_gcm_encrypt(&apple_link_cookie_key(secret), &iv, &[], token.as_bytes());
    Some(format!(
        "enc1.{}.{}.{}",
        base64url_encode(&iv),
        base64url_encode(&tag),
        base64url_encode(&cipher),
    ))
}

pub(super) fn decrypt_apple_link_session(raw: &str, secret: &str) -> Option<String> {
    if raw.len() > 4_096 {
        return None;
    }
    let parts: Vec<&str> = raw.split('.').collect();
    if parts.len() != 4 || parts[0] != "enc1" {
        return None;
    }
    let iv: [u8; 12] = base64url_decode(parts[1])?.try_into().ok()?;
    let tag: [u8; 16] = base64url_decode(parts[2])?.try_into().ok()?;
    let cipher = base64url_decode(parts[3])?;
    if cipher.is_empty() {
        return None;
    }
    let plain = aes256_gcm_decrypt(&apple_link_cookie_key(secret), &iv, &[], &cipher, &tag)?;
    String::from_utf8(plain).ok()
}

pub(super) fn issue_oauth_state(
    p: OAuthProvider,
    purpose: OAuthStatePurpose,
    secret: &str,
    now_ms: u64,
) -> Result<String, ApiError> {
    let nonce_bytes = random_bytes(16)
        .map_err(|_| ApiError::new(503, json!({ "error": "보안 상태를 생성하지 못했어요." })))?;
    let nonce = hex_encode(&nonce_bytes);
    let payload = match purpose {
        OAuthStatePurpose::Login => json!({ "p": p.as_str(), "n": nonce, "t": now_ms, "m": "login" }),
        OAuthStatePurpose::Link { user_id } => {
            let trimmed = user_id.trim();
            if trimmed.is_empty() || trimmed.len() > 128 || trimmed.chars().any(char::is_whitespace) {
                return Err(ApiError::bad_request("유효한 사용자 식별자가 필요해요."));
            }
            json!({ "p": p.as_str(), "n": nonce, "t": now_ms, "m": "link", "u": trimmed })
        }
    }
    .to_string();
    let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes()));
    Ok(format!("{}.{sig}", base64url_encode(payload.as_bytes())))
}

pub(super) fn read_oauth_state_context(
    p: OAuthProvider,
    raw_state: &str,
    secret: &str,
    now_ms: u64,
) -> Option<OAuthStatePurpose> {
    if raw_state.is_empty() || raw_state.len() > OAUTH_STATE_MAX_LENGTH {
        return None;
    }
    let (payload_b64, sig) = raw_state.rsplit_once('.')?;
    let payload_bytes = base64url_decode(payload_b64)?;
    let expected = base64url_encode(&hmac_sha256(secret.as_bytes(), &payload_bytes));
    if !constant_time_eq(sig.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let parsed: Value = serde_json::from_slice(&payload_bytes).ok()?;
    if parsed.get("p").and_then(Value::as_str) != Some(p.as_str()) {
        return None;
    }
    let nonce = parsed.get("n").and_then(Value::as_str)?;
    if nonce.len() != 32 || !nonce.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    let issued = parsed.get("t").and_then(Value::as_u64)?;
    if issued > now_ms.saturating_add(60_000) || now_ms.saturating_sub(issued) >= OAUTH_STATE_TTL_MS {
        return None;
    }
    match parsed.get("m").and_then(Value::as_str) {
        Some("login") => Some(OAuthStatePurpose::Login),
        Some("link") => {
            let uid = parsed.get("u").and_then(Value::as_str)?;
            if uid.is_empty() || uid.len() > 128 || uid.chars().any(char::is_whitespace) {
                return None;
            }
            Some(OAuthStatePurpose::Link { user_id: uid.to_string() })
        }
        _ => None,
    }
}

pub(super) fn issue_pkce_verifier() -> Result<String, ApiError> {
    let bytes = random_bytes(48)
        .map_err(|_| ApiError::new(503, json!({ "error": "PKCE 검증값을 생성하지 못했어요." })))?;
    Ok(base64url_encode(&bytes))
}

pub(super) fn is_valid_pkce_verifier(raw: Option<&str>) -> bool {
    let Some(v) = raw else {
        return false;
    };
    (43..=128).contains(&v.len())
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~'))
}

pub(super) fn create_pkce_code_challenge(verifier: &str) -> String {
    base64url_encode(&sha256(verifier.as_bytes()))
}

pub(super) fn resolve_oauth_web_base(req: &HttpRequest, config: &ServerConfig, env: &OAuthEnv) -> String {
    if let Some(base) = env.web_app_base_url.as_deref() {
        return base.trim_end_matches('/').to_string();
    }
    resolve_web_base(req, config)
}

pub(super) fn is_allowed_auth_request_origin(req: &HttpRequest, config: &ServerConfig) -> bool {
    if !req.has_header("origin") {
        return true;
    }
    let Some(origin) = req.single_header("origin") else {
        return false;
    };
    is_allowed_csrf_origin(origin, config)
}

pub(super) fn user_auth_block(user: &UserRecord, state: &AuthExtendedState) -> Option<&'static str> {
    if state.is_user_merged(&user.id) || user.status.eq_ignore_ascii_case("merged") {
        return Some("다른 계정으로 통합된 계정이에요.");
    }
    match user.status.trim().to_ascii_lowercase().as_str() {
        "active" => None,
        "deleted" => Some("탈퇴한 계정이에요."),
        "suspended" => Some("정지된 계정이에요. 운영팀에 문의해 주세요."),
        _ => Some("사용자 정보를 확인할 수 없어요."),
    }
}

pub(super) fn resolve_cookie_session_jwt(req: &HttpRequest, config: &ServerConfig) -> Option<String> {
    let raw = req.cookie_value(session_cookie_name(config))?;
    decrypt_session_cookie_token(&raw, &config.auth_session_secret)
}

pub(super) fn verify_active_principal(
    principal: &VerifiedSession,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Option<UserRecord> {
    let user = storage.find_user_by_id(&principal.user_id)?;
    if user_auth_block(&user, state).is_some() {
        return None;
    }
    if user.session_version.max(1) != principal.session_version.max(1) {
        return None;
    }
    Some(user)
}

pub(super) fn avatar_for(seed: &str) -> &'static str {
    let mut h: u32 = 0;
    for ch in seed.chars() {
        h = h.wrapping_mul(31).wrapping_add(ch as u32);
    }
    AVATAR_COLORS[(h as usize) % AVATAR_COLORS.len()]
}

pub(super) fn upsert_oauth_user_strict(
    p: OAuthProvider,
    profile: &NormalizedOAuthProfile,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<UserRecord, OAuthAccountError> {
    let prov = p.as_str();
    if let Some(uid) = state.find_oauth_subject(prov, &profile.provider_account_id) {
        let user = storage
            .find_user_by_id(&uid)
            .ok_or(OAuthAccountError::AccountBlocked("사용자 정보를 확인할 수 없어요."))?;
        if let Some(msg) = user_auth_block(&user, state) {
            return Err(OAuthAccountError::AccountBlocked(msg));
        }
        return Ok(user);
    }

    let trusted_email = profile.email_verified.then_some(profile.email.as_deref()).flatten();
    if let Some(email) = trusted_email {
        if storage.find_user_by_email(email).is_some() {
            return Err(OAuthAccountError::AccountLinkRequired);
        }
    }

    let stored_email = trusted_email
        .map(str::to_string)
        .unwrap_or_else(|| format!("{prov}_{}@{prov}.local", random_uuid_v4()));
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let candidate = UserRecord {
        id: format!("usr_{}", random_uuid_v4()),
        email: stored_email.clone(),
        name: profile.name.clone().or_else(|| Some(p.label().to_string())),
        image: profile.image.clone(),
        avatar: avatar_for(&stored_email).to_string(),
        role: "user".to_string(),
        password_hash: None,
        email_verified_at: trusted_email.map(|_| now_iso.clone()),
        status: "active".to_string(),
        session_version: 1,
        linked_providers: BTreeSet::from([prov.to_string()]),
        created_at: now_iso,
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    };

    let created = storage.create_user(candidate.clone()).map_err(|_| OAuthAccountError::Internal)?;
    let user_id = if created {
        candidate.id
    } else if let Some(uid) = state.find_oauth_subject(prov, &profile.provider_account_id) {
        uid
    } else if trusted_email.is_some() {
        return Err(OAuthAccountError::AccountLinkRequired);
    } else {
        return Err(OAuthAccountError::Internal);
    };
    let final_user = storage.find_user_by_id(&user_id).ok_or(OAuthAccountError::Internal)?;
    if let Some(msg) = user_auth_block(&final_user, state) {
        return Err(OAuthAccountError::AccountBlocked(msg));
    }
    state
        .insert_oauth_subject(prov, &profile.provider_account_id, &user_id)
        .map_err(|_| OAuthAccountError::Internal)?;
    Ok(final_user)
}

pub(super) fn link_oauth_identity_strict(
    p: OAuthProvider,
    profile: &NormalizedOAuthProfile,
    target_user_id: &str,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<UserRecord, OAuthAccountError> {
    let target = storage
        .find_user_by_id(target_user_id)
        .ok_or(OAuthAccountError::AccountBlocked("연결할 사용자 계정을 찾을 수 없어요."))?;
    if let Some(msg) = user_auth_block(&target, state) {
        return Err(OAuthAccountError::AccountBlocked(msg));
    }
    state
        .link_oauth_identity(p.as_str(), &profile.provider_account_id, target_user_id, &target.linked_providers)
        .map_err(|code| match code {
            "identity_already_linked" => OAuthAccountError::IdentityAlreadyLinked,
            "provider_already_linked" => OAuthAccountError::ProviderAlreadyLinked,
            _ => OAuthAccountError::Internal,
        })?;
    if profile.email_verified
        && profile.email.as_deref() == Some(target.email.as_str())
        && target.email_verified_at.is_none()
    {
        let _ = storage.verify_user_email(target_user_id, &format_iso8601_utc(unix_timestamp_ms()));
    }
    Ok(storage.find_user_by_id(target_user_id).unwrap_or(target))
}
