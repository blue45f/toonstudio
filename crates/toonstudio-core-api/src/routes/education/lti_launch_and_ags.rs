#![forbid(unsafe_code)]
//! 교육 LTI 1.3 ID 토큰 검증(JWKS 1시간 캐시), 도구 RS256 JWT 서명 및 로그인 URL 조립.

use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Map, Value};
use url::Url;

use crate::crypto::{base64url_decode, base64url_encode, constant_time_eq};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};

use super::lti_state_and_policy::is_public_https_url;
use super::rsa_rs256::{
    parse_rsa_private_key_pem, rs256_sign, rs256_verify, rsa_public_jwk, RsaPrivateKey,
};

pub(super) const FETCH_TIMEOUT_MS: u64 = 10_000;
pub(super) const MAX_RESPONSE_BYTES: usize = 512 * 1024;
const JWKS_CACHE_TTL_MS: u64 = 60 * 60_000;
const JWKS_CACHE_MAX_ENTRIES: usize = 256;
const ID_TOKEN_MAX_LENGTH: usize = 16_384;

pub(super) const LTI_VERSION: &str = "1.3.0";
pub(super) const LTI_MESSAGE_TYPE_CLAIM: &str =
    "https://purl.imsglobal.org/spec/lti/claim/message_type";
pub(super) const LTI_VERSION_CLAIM: &str = "https://purl.imsglobal.org/spec/lti/claim/version";
pub(super) const LTI_DEPLOYMENT_ID_CLAIM: &str =
    "https://purl.imsglobal.org/spec/lti/claim/deployment_id";
const LTI_TARGET_LINK_URI_CLAIM: &str =
    "https://purl.imsglobal.org/spec/lti/claim/target_link_uri";
const LTI_CONTEXT_CLAIM: &str = "https://purl.imsglobal.org/spec/lti/claim/context";
const LTI_RESOURCE_LINK_CLAIM: &str = "https://purl.imsglobal.org/spec/lti/claim/resource_link";
const LTI_ROLES_CLAIM: &str = "https://purl.imsglobal.org/spec/lti/claim/roles";
const LTI_CUSTOM_CLAIM: &str = "https://purl.imsglobal.org/spec/lti/claim/custom";
const LTI_AGS_ENDPOINT_CLAIM: &str = "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint";
const LTI_DEEP_LINKING_SETTINGS_CLAIM: &str =
    "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiLaunchError {
    pub code: &'static str,
    pub message: String,
}

impl LtiLaunchError {
    pub(super) fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LtiMessageType {
    ResourceLink,
    DeepLinking,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiContextClaim {
    pub id: String,
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiResourceLinkClaim {
    pub id: String,
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiAgsClaim {
    pub scope: Vec<String>,
    pub lineitems: Option<String>,
    pub lineitem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiDeepLinkingSettingsClaim {
    pub deep_link_return_url: String,
    pub data: Option<String>,
    pub accept_types: Vec<String>,
    pub accept_multiple: bool,
    pub accept_media_types: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiLaunchClaims {
    pub sub: String,
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
    pub deployment_id: String,
    pub message_type: LtiMessageType,
    pub version: String,
    pub target_link_uri: Option<String>,
    pub context: Option<LtiContextClaim>,
    pub resource_link: Option<LtiResourceLinkClaim>,
    pub roles: Vec<String>,
    pub custom: BTreeMap<String, String>,
    pub ags: Option<LtiAgsClaim>,
    pub deep_linking_settings: Option<LtiDeepLinkingSettingsClaim>,
}

#[derive(Debug, Clone)]
pub(super) struct LtiToolKey {
    pub private_key: RsaPrivateKey,
    pub key_id: String,
}

#[derive(Debug, Clone)]
struct PlatformJwk {
    kid: Option<String>,
    kty: Option<String>,
    alg: Option<String>,
    use_field: Option<String>,
    n: Option<String>,
    e: Option<String>,
}

#[derive(Debug, Clone)]
struct CachedJwks {
    expires_at_ms: u64,
    keys: Vec<PlatformJwk>,
}

static PLATFORM_JWKS_CACHE: OnceLock<Mutex<BTreeMap<String, CachedJwks>>> = OnceLock::new();

fn jwks_cache() -> &'static Mutex<BTreeMap<String, CachedJwks>> {
    PLATFORM_JWKS_CACHE.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn decode_jwt_object(part: &str) -> Result<Map<String, Value>, LtiLaunchError> {
    let bytes = base64url_decode(part)
        .ok_or_else(|| LtiLaunchError::new("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요."))?;
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|_| LtiLaunchError::new("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요."))?;
    value
        .as_object()
        .cloned()
        .ok_or_else(|| LtiLaunchError::new("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요."))
}

fn normalized_email(val: Option<&Value>) -> Option<String> {
    let raw = val?.as_str()?;
    let email = raw.trim().to_ascii_lowercase();
    if email.is_empty() || email.len() > 320 {
        return None;
    }
    let at = email.find('@')?;
    if at < 1 || Some(at) != email.rfind('@') {
        return None;
    }
    Some(email)
}

fn string_claim(map: &Map<String, Value>, key: &str) -> Option<String> {
    map.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn public_https_claim(map: &Map<String, Value>, key: &str) -> Option<String> {
    string_claim(map, key).filter(|u| is_public_https_url(u))
}

fn string_array_claim(map: &Map<String, Value>, key: &str) -> Vec<String> {
    let Some(arr) = map.get(key).and_then(Value::as_array) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

fn lookup_cached_jwks(
    cache: &mut BTreeMap<String, CachedJwks>,
    key_set_url: &str,
    now_ms: u64,
) -> Option<Vec<PlatformJwk>> {
    cache.retain(|_, entry| entry.expires_at_ms > now_ms);
    cache.get(key_set_url).map(|entry| entry.keys.clone())
}

fn store_cached_jwks(
    cache: &mut BTreeMap<String, CachedJwks>,
    key_set_url: &str,
    keys: Vec<PlatformJwk>,
    now_ms: u64,
) {
    cache.retain(|_, entry| entry.expires_at_ms > now_ms);
    if !cache.contains_key(key_set_url) {
        while cache.len() >= JWKS_CACHE_MAX_ENTRIES {
            let Some(oldest_url) = cache
                .iter()
                .min_by_key(|(_, entry)| entry.expires_at_ms)
                .map(|(url, _)| url.clone())
            else {
                break;
            };
            cache.remove(&oldest_url);
        }
    }
    cache.insert(
        key_set_url.to_string(),
        CachedJwks {
            expires_at_ms: now_ms.saturating_add(JWKS_CACHE_TTL_MS),
            keys,
        },
    );
}

fn select_platform_jwk<'a>(keys: &'a [PlatformJwk], kid: &str) -> Option<&'a PlatformJwk> {
    keys.iter().find(|c| {
        c.kid.as_deref() == Some(kid)
            && c.kty.as_deref() == Some("RSA")
            && c.alg.as_deref().is_none_or(|a| a == "RS256")
            && c.use_field.as_deref().is_none_or(|u| u == "sig")
            && c.n.is_some()
            && c.e.is_some()
    })
}

fn fetch_platform_jwks(
    key_set_url: &str,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
    force_refresh: bool,
) -> Result<(Vec<PlatformJwk>, bool), LtiLaunchError> {
    if !is_public_https_url(key_set_url) {
        return Err(LtiLaunchError::new(
            "invalid_platform",
            "LMS 플랫폼 주소가 올바르지 않아요.",
        ));
    }
    if !force_refresh {
        if let Ok(mut cache) = jwks_cache().lock() {
            if let Some(keys) = lookup_cached_jwks(&mut cache, key_set_url, now_ms) {
                return Ok((keys, true));
            }
        }
    }
    let res = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: key_set_url.to_string(),
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_RESPONSE_BYTES,
        })
        .map_err(|_| {
            LtiLaunchError::new("provider_unreachable", "LMS 플랫폼에 연결하지 못했어요.")
        })?;
    if !(200..300).contains(&res.status) {
        return Err(LtiLaunchError::new(
            "provider_error",
            "LMS 플랫폼이 요청을 거절했어요.",
        ));
    }
    let doc: Value = serde_json::from_slice(&res.body).map_err(|_| {
        LtiLaunchError::new("provider_error", "LMS 플랫폼의 응답을 읽지 못했어요.")
    })?;
    let keys_arr = doc
        .as_object()
        .and_then(|m| m.get("keys"))
        .and_then(Value::as_array)
        .ok_or_else(|| {
            LtiLaunchError::new("invalid_jwks", "LMS 플랫폼의 서명 키를 읽지 못했어요.")
        })?;
    let parsed: Vec<PlatformJwk> = keys_arr
        .iter()
        .filter_map(Value::as_object)
        .map(|obj| PlatformJwk {
            kid: obj.get("kid").and_then(Value::as_str).map(str::to_string),
            kty: obj.get("kty").and_then(Value::as_str).map(str::to_string),
            alg: obj.get("alg").and_then(Value::as_str).map(str::to_string),
            use_field: obj.get("use").and_then(Value::as_str).map(str::to_string),
            n: obj.get("n").and_then(Value::as_str).map(str::to_string),
            e: obj.get("e").and_then(Value::as_str).map(str::to_string),
        })
        .collect();
    if let Ok(mut cache) = jwks_cache().lock() {
        store_cached_jwks(&mut cache, key_set_url, parsed.clone(), now_ms);
    }
    Ok((parsed, false))
}

pub(super) struct VerifyIdTokenOptions<'a> {
    pub issuer: &'a str,
    pub audience: &'a str,
    pub deployment_id: &'a str,
    pub nonce: &'a str,
    pub key_set_url: &'a str,
    pub now_ms: u64,
}

/// 플랫폼 LTI 1.3 `id_token`의 RS256 서명과 모든 표준 클레임을 검증한다.
pub(super) fn verify_lti_id_token(
    id_token: &str,
    opts: &VerifyIdTokenOptions<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<LtiLaunchClaims, LtiLaunchError> {
    if !is_public_https_url(opts.issuer) || !is_public_https_url(opts.key_set_url) {
        return Err(LtiLaunchError::new(
            "invalid_platform",
            "LMS 플랫폼 주소가 올바르지 않아요.",
        ));
    }
    let token = id_token.trim();
    if token.is_empty() || token.len() > ID_TOKEN_MAX_LENGTH {
        return Err(LtiLaunchError::new(
            "invalid_id_token",
            "LTI 토큰 형식이 올바르지 않아요.",
        ));
    }
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return Err(LtiLaunchError::new(
            "invalid_id_token",
            "LTI 토큰 형식이 올바르지 않아요.",
        ));
    }
    let (header_part, payload_part, sig_part) = (parts[0], parts[1], parts[2]);
    let header = decode_jwt_object(header_part)?;
    let payload = decode_jwt_object(payload_part)?;

    let alg_ok = header.get("alg").and_then(Value::as_str) == Some("RS256");
    let kid = header
        .get("kid")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    if !alg_ok || kid.is_none() {
        return Err(LtiLaunchError::new(
            "unsupported_id_token",
            "지원하지 않는 LTI 토큰 서명이에요.",
        ));
    }
    let kid = kid.unwrap_or_default();

    let (keys, from_cache) = fetch_platform_jwks(opts.key_set_url, outbound, opts.now_ms, false)?;
    let jwk = match select_platform_jwk(&keys, kid) {
        Some(found) => found.clone(),
        None if from_cache => {
            let (refreshed, _) =
                fetch_platform_jwks(opts.key_set_url, outbound, opts.now_ms, true)?;
            select_platform_jwk(&refreshed, kid)
                .cloned()
                .ok_or_else(|| {
                    LtiLaunchError::new("unknown_signing_key", "LTI 토큰 서명 키를 찾지 못했어요.")
                })?
        }
        None => {
            return Err(LtiLaunchError::new(
                "unknown_signing_key",
                "LTI 토큰 서명 키를 찾지 못했어요.",
            ));
        }
    };
    let n_be = jwk
        .n
        .as_deref()
        .and_then(base64url_decode)
        .ok_or_else(|| {
            LtiLaunchError::new("unknown_signing_key", "LTI 토큰 서명 키를 읽지 못했어요.")
        })?;
    let e_be = jwk
        .e
        .as_deref()
        .and_then(base64url_decode)
        .ok_or_else(|| {
            LtiLaunchError::new("unknown_signing_key", "LTI 토큰 서명 키를 읽지 못했어요.")
        })?;
    let sig_bytes = base64url_decode(sig_part).ok_or_else(|| {
        LtiLaunchError::new("invalid_id_token", "LTI 토큰 서명이 올바르지 않아요.")
    })?;
    let signing_input = format!("{header_part}.{payload_part}");
    if !rs256_verify(&n_be, &e_be, signing_input.as_bytes(), &sig_bytes) {
        return Err(LtiLaunchError::new(
            "invalid_signature",
            "LTI 토큰 서명이 올바르지 않아요.",
        ));
    }

    let now_secs = (opts.now_ms / 1_000) as f64;
    let iss_matches = payload.get("iss").and_then(Value::as_str) == Some(opts.issuer);
    let aud_matches = match payload.get("aud") {
        Some(Value::String(s)) => s == opts.audience,
        Some(Value::Array(arr)) => arr.iter().any(|v| v.as_str() == Some(opts.audience)),
        _ => false,
    };
    if !iss_matches || !aud_matches {
        return Err(LtiLaunchError::new(
            "invalid_issuer_audience",
            "LTI 토큰 발급자나 대상이 올바르지 않아요.",
        ));
    }
    if payload
        .get("exp")
        .and_then(Value::as_f64)
        .is_none_or(|v| !v.is_finite() || v <= now_secs)
    {
        return Err(LtiLaunchError::new(
            "expired_id_token",
            "LMS 인증이 만료되었어요. LMS에서 다시 열어 주세요.",
        ));
    }
    if payload
        .get("iat")
        .and_then(Value::as_f64)
        .is_none_or(|v| !v.is_finite() || v > now_secs + 60.0)
    {
        return Err(LtiLaunchError::new(
            "invalid_id_token",
            "LTI 토큰 발급 시간이 올바르지 않아요.",
        ));
    }
    let token_nonce = payload
        .get("nonce")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            LtiLaunchError::new("invalid_nonce", "LTI 토큰 검증 값이 올바르지 않아요.")
        })?;
    if !constant_time_eq(opts.nonce.as_bytes(), token_nonce.as_bytes()) {
        return Err(LtiLaunchError::new(
            "invalid_nonce",
            "LTI 토큰 검증 값이 올바르지 않아요.",
        ));
    }
    if payload
        .get(LTI_DEPLOYMENT_ID_CLAIM)
        .and_then(Value::as_str)
        != Some(opts.deployment_id)
    {
        return Err(LtiLaunchError::new(
            "invalid_deployment",
            "등록되지 않은 LMS 배포예요.",
        ));
    }
    if payload.get(LTI_VERSION_CLAIM).and_then(Value::as_str) != Some(LTI_VERSION) {
        return Err(LtiLaunchError::new(
            "unsupported_version",
            "지원하지 않는 LTI 버전이에요.",
        ));
    }
    let message_type = match payload
        .get(LTI_MESSAGE_TYPE_CLAIM)
        .and_then(Value::as_str)
    {
        Some("LtiResourceLinkRequest") => LtiMessageType::ResourceLink,
        Some("LtiDeepLinkingRequest") => LtiMessageType::DeepLinking,
        _ => {
            return Err(LtiLaunchError::new(
                "unsupported_message_type",
                "지원하지 않는 LTI 메시지예요.",
            ))
        }
    };
    let sub = string_claim(&payload, "sub").ok_or_else(|| {
        LtiLaunchError::new("invalid_id_token", "LTI 토큰에 사용자 정보가 없어요.")
    })?;
    let email = normalized_email(payload.get("email")).ok_or_else(|| {
        LtiLaunchError::new(
            "email_required",
            "LMS에서 이메일이 없는 계정은 열 수 없어요.",
        )
    })?;
    let name = payload
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let picture = public_https_claim(&payload, "picture");

    let context = payload
        .get(LTI_CONTEXT_CLAIM)
        .and_then(Value::as_object)
        .and_then(|obj| {
            let id = string_claim(obj, "id")?;
            let title = obj.get("title").and_then(Value::as_str).map(str::to_string);
            Some(LtiContextClaim { id, title })
        });
    let resource_link = payload
        .get(LTI_RESOURCE_LINK_CLAIM)
        .and_then(Value::as_object)
        .and_then(|obj| {
            let id = string_claim(obj, "id")?;
            let title = obj.get("title").and_then(Value::as_str).map(str::to_string);
            Some(LtiResourceLinkClaim { id, title })
        });
    let mut custom = BTreeMap::new();
    if let Some(obj) = payload.get(LTI_CUSTOM_CLAIM).and_then(Value::as_object) {
        for (k, v) in obj {
            if let Some(s) = v.as_str() {
                custom.insert(k.clone(), s.to_string());
            }
        }
    }
    let ags = payload
        .get(LTI_AGS_ENDPOINT_CLAIM)
        .and_then(Value::as_object)
        .map(|obj| LtiAgsClaim {
            scope: string_array_claim(obj, "scope"),
            lineitems: public_https_claim(obj, "lineitems"),
            lineitem: public_https_claim(obj, "lineitem"),
        });

    let mut deep_linking_settings = None;
    if let Some(obj) = payload
        .get(LTI_DEEP_LINKING_SETTINGS_CLAIM)
        .and_then(Value::as_object)
    {
        let return_url = public_https_claim(obj, "deep_link_return_url").ok_or_else(|| {
            LtiLaunchError::new(
                "invalid_deep_linking",
                "딥 링킹 반환 주소가 올바르지 않아요.",
            )
        })?;
        deep_linking_settings = Some(LtiDeepLinkingSettingsClaim {
            deep_link_return_url: return_url,
            data: string_claim(obj, "data"),
            accept_types: string_array_claim(obj, "accept_types"),
            accept_multiple: obj.get("accept_multiple").and_then(Value::as_bool) == Some(true),
            accept_media_types: string_claim(obj, "accept_media_types"),
        });
    }
    if message_type == LtiMessageType::DeepLinking && deep_linking_settings.is_none() {
        return Err(LtiLaunchError::new(
            "invalid_deep_linking",
            "딥 링킹 설정이 없는 요청이에요.",
        ));
    }

    Ok(LtiLaunchClaims {
        sub,
        email,
        name,
        picture,
        deployment_id: opts.deployment_id.to_string(),
        message_type,
        version: LTI_VERSION.to_string(),
        target_link_uri: string_claim(&payload, LTI_TARGET_LINK_URI_CLAIM),
        context,
        resource_link,
        roles: string_array_claim(&payload, LTI_ROLES_CLAIM),
        custom,
        ags,
        deep_linking_settings,
    })
}

/// 환경에서 도구 RSA 개인키(`LTI_TOOL_PRIVATE_KEY`)와 `kid`(`LTI_TOOL_KEY_ID`)를 읽는다.
pub(super) fn load_lti_tool_key_with_env<F: Fn(&str) -> Option<String>>(
    get_env: &F,
) -> Result<Option<LtiToolKey>, LtiLaunchError> {
    let Some(raw) = get_env("LTI_TOOL_PRIVATE_KEY") else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let private_key = parse_rsa_private_key_pem(trimmed).map_err(|_| {
        LtiLaunchError::new("tool_key_invalid", "LTI 도구 키 형식이 올바르지 않아요.")
    })?;
    let key_id = get_env("LTI_TOOL_KEY_ID")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "lti-tool-1".to_string());
    Ok(Some(LtiToolKey {
        private_key,
        key_id,
    }))
}

/// 도구 키로 RS256 JWT에 서명한다(`iat`/`exp` 기본값 자동 주입).
pub(super) fn sign_lti_tool_jwt(
    key: &LtiToolKey,
    mut payload: Map<String, Value>,
    now_ms: u64,
) -> Result<String, LtiLaunchError> {
    let now_secs = now_ms / 1_000;
    payload.entry("iat".to_string()).or_insert_with(|| json!(now_secs));
    payload
        .entry("exp".to_string())
        .or_insert_with(|| json!(now_secs + 300));
    let header_json = json!({
        "alg": "RS256",
        "typ": "JWT",
        "kid": key.key_id,
    });
    let header_bytes = serde_json::to_vec(&header_json).map_err(|_| {
        LtiLaunchError::new("tool_sign_failed", "LTI 토큰 헤더 직렬화에 실패했어요.")
    })?;
    let payload_bytes = serde_json::to_vec(&Value::Object(payload)).map_err(|_| {
        LtiLaunchError::new("tool_sign_failed", "LTI 토큰 본문 직렬화에 실패했어요.")
    })?;
    let signing_input = format!(
        "{}.{}",
        base64url_encode(&header_bytes),
        base64url_encode(&payload_bytes),
    );
    let sig = rs256_sign(&key.private_key, signing_input.as_bytes()).map_err(|_| {
        LtiLaunchError::new("tool_sign_failed", "LTI 토큰 서명에 실패했어요.")
    })?;
    Ok(format!("{signing_input}.{}", base64url_encode(&sig)))
}

/// LMS 등록용 도구 공개 JWKS 문서를 생성한다.
pub(super) fn build_lti_tool_jwks(key: &LtiToolKey) -> Value {
    json!({
        "keys": [rsa_public_jwk(&key.private_key, &key.key_id)]
    })
}

/// LTI OIDC 로그인 개시 URL을 조립한다.
pub(super) fn build_lti_login_url(
    auth_login_url: &str,
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    nonce: &str,
    login_hint: Option<&str>,
) -> Result<String, LtiLaunchError> {
    let mut url = Url::parse(auth_login_url).map_err(|_| {
        LtiLaunchError::new("invalid_platform", "LMS 인증 주소가 올바르지 않아요.")
    })?;
    let mut pairs: Vec<(String, String)> = url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    let mut set_param = |key: &str, val: &str| {
        if let Some(entry) = pairs.iter_mut().find(|(k, _)| k == key) {
            entry.1 = val.to_string();
        } else {
            pairs.push((key.to_string(), val.to_string()));
        }
    };
    set_param("response_type", "id_token");
    set_param("response_mode", "form_post");
    set_param("scope", "openid");
    set_param("client_id", client_id);
    set_param("redirect_uri", redirect_uri);
    set_param("state", state);
    set_param("nonce", nonce);
    set_param("prompt", "none");
    if let Some(hint) = login_hint.filter(|s| !s.is_empty()) {
        set_param("login_hint", hint);
    }
    url.set_query(None);
    {
        let mut qp = url.query_pairs_mut();
        for (k, v) in pairs {
            qp.append_pair(&k, &v);
        }
    }
    Ok(url.to_string())
}

#[cfg(test)]
mod jwks_cache_tests {
    use super::*;

    #[test]
    fn jwks_cache_prunes_expired_and_evicts_oldest_over_256_cap() {
        let mut cache = BTreeMap::new();
        let base_ms = 1_000_000_u64;
        store_cached_jwks(&mut cache, "https://expired.example/jwks", vec![], base_ms);
        assert!(lookup_cached_jwks(
            &mut cache,
            "https://expired.example/jwks",
            base_ms + JWKS_CACHE_TTL_MS
        )
        .is_none());
        assert!(cache.is_empty());

        for i in 0..(JWKS_CACHE_MAX_ENTRIES + 4) {
            store_cached_jwks(
                &mut cache,
                &format!("https://lms-{i}.example/jwks"),
                vec![],
                base_ms + (i as u64),
            );
        }
        assert_eq!(cache.len(), JWKS_CACHE_MAX_ENTRIES);
        for evicted in 0..4 {
            assert!(!cache.contains_key(&format!("https://lms-{evicted}.example/jwks")));
        }
        assert!(cache.contains_key(&format!(
            "https://lms-{}.example/jwks",
            JWKS_CACHE_MAX_ENTRIES + 3
        )));
    }
}
