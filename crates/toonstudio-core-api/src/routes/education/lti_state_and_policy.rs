#![forbid(unsafe_code)]
//! 교육 LTI 1.3 공개 HTTPS URL SSRF 정책, HMAC-SHA256 state 서명·검증, 역할·AGS 점수·딥 링킹 정책.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use serde_json::{json, Value};
use url::{Host, Url};

use crate::config::ServerConfig;
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, hex_encode, hmac_sha256, random_bytes,
    unix_timestamp_ms,
};

use super::policy::utf16_len;

pub(super) const EDUCATION_LTI_STATE_MAX_LENGTH: usize = 512;
pub(super) const LTI_STATE_TTL_MS: i128 = 10 * 60_000;
const LTI_STATE_FUTURE_SKEW_MS: i128 = -60_000;
const LTI_STATE_SECRET_MIN_BYTES: usize = 32;
const MAX_URL_LENGTH: usize = 2_048;
const MAX_ID_LENGTH: usize = 512;
const MAX_PLATFORM_ID_LENGTH: usize = 160;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiPlatformInput {
    pub name: String,
    pub issuer: String,
    pub client_id: String,
    pub auth_login_url: String,
    pub auth_token_url: String,
    pub key_set_url: String,
    pub deployment_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiLoginState {
    pub state: String,
    pub nonce: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ParsedLtiState {
    pub platform_id: String,
    pub nonce: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LtiDeepLinkContentItem {
    pub title: String,
    pub url: String,
}

fn is_blocked_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 169 && b == 254)
        || (a == 100 && (64..=127).contains(&b))
        || a >= 224
}

fn is_blocked_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || ip.is_unique_local()
        || ip.is_unicast_link_local()
        || ip.to_ipv4_mapped().is_some()
        || ip.to_ipv4().is_some()
    {
        return true;
    }
    let s = ip.segments();
    (s[0] == 0x0064 && s[1] == 0xff9b) || (s[0] & 0xffc0) == 0xfec0
}

/// 서버가 직접 호출하는 외부 주소는 공개 `https:` URL만 허용한다(SSRF 경계).
pub(super) fn is_public_https_url(value: &str) -> bool {
    if value.is_empty() || utf16_len(value) > MAX_URL_LENGTH {
        return false;
    }
    let Ok(parsed) = Url::parse(value) else {
        return false;
    };
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return false;
    }
    match parsed.host() {
        Some(Host::Domain(dom)) => {
            let host = dom.trim_end_matches('.').to_ascii_lowercase();
            if host.is_empty()
                || host == "localhost"
                || host.ends_with(".localhost")
                || host.ends_with(".local")
                || host.ends_with(".internal")
            {
                return false;
            }
            if let Ok(IpAddr::V4(v4)) = host.parse::<IpAddr>() {
                return !is_blocked_ipv4(v4);
            }
            host.contains('.')
        }
        Some(Host::Ipv4(v4)) => !is_blocked_ipv4(v4),
        Some(Host::Ipv6(v6)) => !is_blocked_ipv6(v6),
        None => false,
    }
}

pub(super) fn is_valid_lti_platform_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > MAX_PLATFORM_ID_LENGTH {
        return false;
    }
    bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|&b| {
            b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-')
        })
}

fn is_lower_hex_32(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// `AUTH_STATE_SECRET` 우선, 미설정 시 `config.auth_session_secret` 폴백.
pub(super) fn resolve_lti_state_secret_with_env<F: Fn(&str) -> Option<String>>(
    config: &ServerConfig,
    get_env: &F,
) -> Result<String, String> {
    if let Some(raw) = get_env("AUTH_STATE_SECRET") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if config.is_production()
                && (trimmed != raw || trimmed.len() < LTI_STATE_SECRET_MIN_BYTES)
            {
                return Err(
                    "AUTH_STATE_SECRET must be an unpadded secret of at least 32 UTF-8 bytes in production"
                        .into(),
                );
            }
            return Ok(trimmed.to_string());
        }
    }
    if config.auth_session_secret.is_empty() {
        return Err("AUTH_STATE_SECRET must be set for education LTI state".into());
    }
    Ok(config.auth_session_secret.clone())
}

fn sign_state_payload(payload: &str, secret: &str) -> String {
    base64url_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes()))
}

/// 원문 UTF-8 JSON `{"p":...,"n":...,"t":...}`에 HMAC-SHA256 서명한 state와 nonce를 발급한다.
pub(super) fn issue_lti_state(platform_id: &str, secret: &str, now_ms: u64) -> LtiLoginState {
    let nonce_bytes = random_bytes(16).unwrap_or_else(|_| {
        let seed = unix_timestamp_ms().to_le_bytes();
        crate::crypto::sha256(&seed)[..16].to_vec()
    });
    let nonce = hex_encode(&nonce_bytes);
    let payload = json!({ "p": platform_id, "n": nonce, "t": now_ms }).to_string();
    let sig = sign_state_payload(&payload, secret);
    let state = format!("{}.{sig}", base64url_encode(payload.as_bytes()));
    LtiLoginState { state, nonce }
}

/// HMAC-SHA256 서명·형식·TTL(`-60_000 <= age_ms < 600_000`)을 검증해 플랫폼 id와 nonce를 돌려준다.
pub(super) fn read_lti_state(
    state: &str,
    secret: &str,
    now_ms: u64,
) -> Option<ParsedLtiState> {
    if state.is_empty() || state.len() > EDUCATION_LTI_STATE_MAX_LENGTH {
        return None;
    }
    let (payload_b64, actual_sig) = state.rsplit_once('.')?;
    let payload_bytes = base64url_decode(payload_b64)?;
    let payload = String::from_utf8(payload_bytes).ok()?;
    let expected_sig = sign_state_payload(&payload, secret);
    if !constant_time_eq(actual_sig.as_bytes(), expected_sig.as_bytes()) {
        return None;
    }
    let parsed: Value = serde_json::from_str(&payload).ok()?;
    let map = parsed.as_object()?;
    let platform_id = map.get("p").and_then(Value::as_str)?;
    if !is_valid_lti_platform_id(platform_id) {
        return None;
    }
    let nonce = map.get("n").and_then(Value::as_str)?;
    if !is_lower_hex_32(nonce) {
        return None;
    }
    let issued_f64 = map.get("t").and_then(Value::as_f64)?;
    if !issued_f64.is_finite() {
        return None;
    }
    let age_ms = (now_ms as i128) - (issued_f64 as i128);
    if !(LTI_STATE_FUTURE_SKEW_MS..LTI_STATE_TTL_MS).contains(&age_ms) {
        return None;
    }
    Some(ParsedLtiState {
        platform_id: platform_id.to_string(),
        nonce: nonce.to_string(),
    })
}

fn trimmed_text(value: Option<&Value>, max_len: usize) -> Option<String> {
    let raw = value?.as_str()?;
    let trimmed = raw.trim();
    let len = utf16_len(trimmed);
    if len == 0 || len > max_len {
        return None;
    }
    Some(trimmed.to_string())
}

/// 플랫폼 등록 입력을 검증한다.
pub(super) fn validate_lti_platform_input(body: &Value) -> Option<LtiPlatformInput> {
    let map = body.as_object()?;
    let name = trimmed_text(map.get("name"), 200)?;
    let issuer = trimmed_text(map.get("issuer"), MAX_URL_LENGTH)?;
    let client_id = trimmed_text(map.get("clientId"), MAX_ID_LENGTH)?;
    let deployment_id = trimmed_text(map.get("deploymentId"), MAX_ID_LENGTH)?;
    let auth_login_url = trimmed_text(map.get("authLoginUrl"), MAX_URL_LENGTH)?;
    let auth_token_url = trimmed_text(map.get("authTokenUrl"), MAX_URL_LENGTH)?;
    let key_set_url = trimmed_text(map.get("keySetUrl"), MAX_URL_LENGTH)?;
    if !is_public_https_url(&issuer)
        || !is_public_https_url(&auth_login_url)
        || !is_public_https_url(&auth_token_url)
        || !is_public_https_url(&key_set_url)
    {
        return None;
    }
    Some(LtiPlatformInput {
        name,
        issuer,
        client_id,
        auth_login_url,
        auth_token_url,
        key_set_url,
        deployment_id,
    })
}

/// LTI 역할 URI 배열을 반 역할(`instructor` > `student`)로 매핑한다.
pub(super) fn lti_roles_to_class_role(roles: &[String]) -> Option<&'static str> {
    let mut has_learner = false;
    for role in roles {
        let tail = role.rsplit(['/', '#']).next().unwrap_or(role.as_str());
        let normalized = tail.trim().to_ascii_lowercase();
        if matches!(
            normalized.as_str(),
            "instructor" | "teacher" | "contentdeveloper"
        ) {
            return Some("instructor");
        }
        if matches!(normalized.as_str(), "learner" | "student") {
            has_learner = true;
        }
    }
    has_learner.then_some("student")
}

/// 5축 루브릭 합계(5..=25)를 LMS lineitem 만점 기준으로 환산한다(소수 2자리 반올림).
pub(super) fn compute_ags_score_given(total_score: f64, score_maximum: f64) -> Option<f64> {
    if !total_score.is_finite() || !(5.0..=25.0).contains(&total_score) {
        return None;
    }
    if !score_maximum.is_finite() || score_maximum <= 0.0 {
        return None;
    }
    Some(((total_score / 25.0) * score_maximum * 100.0).round() / 100.0)
}

pub(super) fn json_clean_number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        json!(value as i64)
    } else {
        json!(value)
    }
}

/// 딥 링킹 콘텐츠 항목 입력(1..=10개 `ltiResourceLink`)을 검증한다.
pub(super) fn validate_deep_link_content_items(
    body: Option<&Value>,
) -> Option<Vec<LtiDeepLinkContentItem>> {
    let arr = body?.as_array()?;
    if arr.is_empty() || arr.len() > 10 {
        return None;
    }
    let mut items = Vec::with_capacity(arr.len());
    for entry in arr {
        let map = entry.as_object()?;
        if map.get("type").and_then(Value::as_str) != Some("ltiResourceLink") {
            return None;
        }
        let title = trimmed_text(map.get("title"), 200)?;
        let url = trimmed_text(map.get("url"), MAX_URL_LENGTH)?;
        let parsed = Url::parse(&url).ok()?;
        if parsed.scheme() != "https" {
            return None;
        }
        items.push(LtiDeepLinkContentItem { title, url });
    }
    Some(items)
}

/// AGS 스코프에 점수 전송 권한이 포함되었는지 확인한다.
#[cfg(test)]
pub(super) fn has_ags_score_scope(scope: &[String]) -> bool {
    scope.iter().any(|entry| {
        entry == "https://purl.imsglobal.org/spec/lti-ags/scope/score"
            || entry.ends_with("/scope/score")
    })
}

/// LTI 도구 공개 베이스 주소(`LTI_TOOL_BASE_URL`, `https:` 필수).
pub(super) fn lti_tool_base_url_with_env<F: Fn(&str) -> Option<String>>(
    get_env: &F,
) -> Option<String> {
    let raw = get_env("LTI_TOOL_BASE_URL")?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    Some(parsed.as_str().trim_end_matches('/').to_string())
}

/// 웹 앱 베이스 주소(`WEB_APP_BASE_URL`, 기본값 개발 `http://localhost:5173` / 운영 `https://<canonical_host>`).
pub(super) fn web_app_base_url_with_env<F: Fn(&str) -> Option<String>>(
    config: &ServerConfig,
    get_env: &F,
) -> String {
    if let Some(raw) = get_env("WEB_APP_BASE_URL") {
        let trimmed = raw.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    if config.is_production() {
        format!("https://{}", config.canonical_host)
    } else {
        "http://localhost:5173".to_string()
    }
}
