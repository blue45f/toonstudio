#![forbid(unsafe_code)]
//! 조직 SSO OIDC 클라이언트(SSRF 차단 HTTPS discovery · PKCE S256 · 코드 교환 · JWKS 1시간 캐시 · RS256 ID 토큰 검증).

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::Mutex;

use bytes::Bytes;
use serde_json::Value;
use url::{Host, Url};

use crate::crypto::{base64url_decode, constant_time_eq};
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::routes::education::rsa_rs256::rs256_verify;

const FETCH_TIMEOUT_MS: u64 = 10_000;
const MAX_OIDC_RESPONSE_BYTES: usize = 256 * 1024;
const ID_TOKEN_MAX_LEN: usize = 16_384;
const JWKS_CACHE_TTL_MS: u64 = 60 * 60_000;
const JWKS_MISS_REFRESH_COOLDOWN_MS: u64 = 60_000;
const MAX_JWKS_CACHE_ENTRIES: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OidcError {
    pub code: &'static str,
    pub message: String,
}

impl OidcError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OidcDiscovery {
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub jwks_uri: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedOidcIdentity {
    pub sub: String,
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
    /// 검증 단언(email_verified/xms_edov)이 있을 때만 true. 단언 없는
    /// 이메일 주장은 초대 수락·자동 가입·계정 연결에 쓰지 않는다.
    pub email_verified_assertion: bool,
}

#[derive(Debug, Clone)]
pub struct CachedJwk {
    pub kid: Option<String>,
    pub kty: Option<String>,
    pub alg: Option<String>,
    pub use_field: Option<String>,
    pub n: Option<String>,
    pub e: Option<String>,
}

#[derive(Debug, Clone)]
struct CachedJwksEntry {
    fetched_at_ms: u64,
    expires_at_ms: u64,
    keys: Vec<CachedJwk>,
}

#[derive(Debug, Default)]
pub struct OidcJwksCache {
    entries: Mutex<HashMap<String, CachedJwksEntry>>,
}

impl OidcJwksCache {
    pub fn clear(&self) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.clear();
        }
    }
    pub fn get(&self, uri: &str, now_ms: u64) -> Option<Vec<CachedJwk>> {
        let guard = self.entries.lock().ok()?;
        guard
            .get(uri)
            .filter(|e| e.expires_at_ms > now_ms)
            .map(|e| e.keys.clone())
    }
    pub fn get_for_kid(&self, uri: &str, required_kid: &str, now_ms: u64) -> Option<Vec<CachedJwk>> {
        let guard = self.entries.lock().ok()?;
        let entry = guard.get(uri)?;
        if entry.expires_at_ms <= now_ms {
            return None;
        }
        if entry.keys.iter().any(|k| is_matching_rsa_sig_jwk(k, required_kid))
            || now_ms.saturating_sub(entry.fetched_at_ms) < JWKS_MISS_REFRESH_COOLDOWN_MS
        {
            return Some(entry.keys.clone());
        }
        None
    }
    pub fn put(&self, uri: String, keys: Vec<CachedJwk>, now_ms: u64) {
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|_, e| e.expires_at_ms > now_ms);
        if guard.len() >= MAX_JWKS_CACHE_ENTRIES && !guard.contains_key(&uri) {
            if let Some(oldest) = guard
                .iter()
                .min_by_key(|(_, e)| e.expires_at_ms)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest);
            }
        }
        guard.insert(
            uri,
            CachedJwksEntry {
                fetched_at_ms: now_ms,
                expires_at_ms: now_ms.saturating_add(JWKS_CACHE_TTL_MS),
                keys,
            },
        );
    }
}

fn is_matching_rsa_sig_jwk(c: &CachedJwk, kid: &str) -> bool {
    c.kid.as_deref() == Some(kid)
        && c.kty.as_deref() == Some("RSA")
        && matches!(c.alg.as_deref(), None | Some("RS256"))
        && matches!(c.use_field.as_deref(), None | Some("sig"))
        && c.n.is_some()
        && c.e.is_some()
}

// ── 공개 HTTPS / 도메인 / Issuer 검증 (`@toonstudio/contracts/organization-sso` 일치) ─

pub fn is_public_https_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 2_048 || raw.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return false;
    }
    let Ok(url) = Url::parse(raw) else { return false; };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match url.host() {
        Some(Host::Domain(dom)) => {
            let lower = dom.trim_end_matches('.').to_ascii_lowercase();
            if lower.is_empty()
                || !lower.contains('.')
                || matches!(lower.as_str(), "localhost" | "ip6-localhost" | "ip6-loopback" | "metadata.google.internal" | "metadata.goog")
                || lower.ends_with(".localhost")
                || lower.ends_with(".local")
                || lower.ends_with(".internal")
                || lower.ends_with(".localdomain")
            {
                return false;
            }
            lower.parse::<IpAddr>().map_or(true, |ip| !is_forbidden_ip(ip))
        }
        Some(Host::Ipv4(v4)) => !is_forbidden_ipv4(v4),
        Some(Host::Ipv6(v6)) => !is_forbidden_ipv6(v6),
        None => false,
    }
}

fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_forbidden_ipv4(v4),
        IpAddr::V6(v6) => is_forbidden_ipv6(v6),
    }
}

fn is_forbidden_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        || o[0] >= 224
}

fn is_forbidden_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() || ip.is_unique_local() || ip.is_unicast_link_local() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4() {
        return is_forbidden_ipv4(v4);
    }
    let s = ip.segments();
    if (s[0] == 0x0064 && s[1] == 0xff9b)
        || (s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0)
        || (s[0] == 0x2001 && (s[1] == 0x0db8 || s[1] == 0))
        || (s[0] & 0xffc0) == 0xfec0
    {
        return true;
    }
    s[0] == 0x2002 && is_forbidden_ipv4(Ipv4Addr::new((s[1] >> 8) as u8, (s[1] & 0xff) as u8, (s[2] >> 8) as u8, (s[2] & 0xff) as u8))
}

pub fn normalize_sso_domain(raw: &str) -> Option<String> {
    let norm = raw.trim().to_ascii_lowercase();
    if norm.is_empty() || norm.len() > 253 {
        return None;
    }
    let labels: Vec<&str> = norm.split('.').collect();
    if labels.len() < 2 {
        return None;
    }
    let tld = labels[labels.len() - 1];
    if tld.len() < 2 || !tld.bytes().all(|b| b.is_ascii_lowercase()) {
        return None;
    }
    for label in &labels[..labels.len() - 1] {
        let b = label.as_bytes();
        if b.is_empty()
            || b.len() > 63
            || !(b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
            || !(b[b.len() - 1].is_ascii_lowercase() || b[b.len() - 1].is_ascii_digit())
            || !b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
        {
            return None;
        }
    }
    Some(norm)
}

pub fn normalize_sso_allowed_domains(values: &[String]) -> Option<Vec<String>> {
    if values.is_empty() || values.len() > 10 {
        return None;
    }
    let mut out = Vec::with_capacity(values.len());
    for raw in values {
        let dom = normalize_sso_domain(raw)?;
        if out.contains(&dom) {
            return None;
        }
        out.push(dom);
    }
    Some(out)
}

pub fn sso_domain_of_email(email: &str) -> Option<String> {
    let trimmed = email.trim();
    let at = trimmed.rfind('@')?;
    (at >= 1 && trimmed.find('@') == Some(at))
        .then(|| normalize_sso_domain(&trimmed[at + 1..]))
        .flatten()
}

pub fn normalize_sso_issuer(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 320 || !is_public_https_url(trimmed) {
        return None;
    }
    let url = Url::parse(trimmed).ok()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.port().is_some()
    {
        return None;
    }
    let host = url.host_str().filter(|h| !h.is_empty())?;
    Some(format!("https://{host}{}", url.path().trim_end_matches('/')))
}

pub fn sso_issuer_host(issuer: &str) -> String {
    Url::parse(issuer)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_else(|| issuer.to_string())
}

// ── OIDC Discovery · Authorize URL · Token Exchange · JWKS · ID Token 검증 ───

fn fetch_json_get(url: &str, outbound: &dyn OutboundHttpClient) -> Result<Value, OidcError> {
    if !is_public_https_url(url) {
        return Err(OidcError::new("invalid_discovery", "회사 계정 제공자 정보가 올바르지 않아요."));
    }
    let res = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: url.into(),
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_OIDC_RESPONSE_BYTES,
        })
        .map_err(|_| OidcError::new("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요."))?;
    if !(200..300).contains(&res.status) {
        return Err(OidcError::new("provider_error", "회사 계정 제공자가 요청을 거절했어요."));
    }
    serde_json::from_slice(&res.body)
        .map_err(|_| OidcError::new("provider_error", "회사 계정 제공자의 응답을 읽지 못했어요."))
}

pub fn discover_oidc_configuration(
    issuer: &str,
    outbound: &dyn OutboundHttpClient,
) -> Result<OidcDiscovery, OidcError> {
    if !is_public_https_url(issuer) {
        return Err(OidcError::new("invalid_issuer", "회사 계정 제공자 주소가 올바르지 않아요."));
    }
    let well_known = format!("{}/.well-known/openid-configuration", issuer.trim_end_matches('/'));
    let doc = fetch_json_get(&well_known, outbound)?;
    if doc.get("issuer").and_then(Value::as_str) != Some(issuer) {
        return Err(OidcError::new("issuer_mismatch", "회사 계정 제공자 정보가 일치하지 않아요."));
    }
    let req_url = |k: &str| {
        doc.get(k)
            .and_then(Value::as_str)
            .filter(|u| is_public_https_url(u))
            .map(str::to_string)
            .ok_or_else(|| OidcError::new("invalid_discovery", "회사 계정 제공자 정보가 올바르지 않아요."))
    };
    Ok(OidcDiscovery {
        issuer: issuer.to_string(),
        authorization_endpoint: req_url("authorization_endpoint")?,
        token_endpoint: req_url("token_endpoint")?,
        jwks_uri: req_url("jwks_uri")?,
    })
}

pub fn build_oidc_authorize_url(
    discovery: &OidcDiscovery,
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    nonce: &str,
    code_challenge: &str,
) -> String {
    let sep = if discovery.authorization_endpoint.contains('?') { '&' } else { '?' };
    format!(
        "{}{sep}response_type=code&client_id={}&redirect_uri={}&scope=openid%20email%20profile&state={}&nonce={}&code_challenge={}&code_challenge_method=S256",
        discovery.authorization_endpoint,
        percent_encode_component(client_id),
        percent_encode_component(redirect_uri),
        percent_encode_component(state),
        percent_encode_component(nonce),
        percent_encode_component(code_challenge),
    )
}

pub struct OidcCodeExchangeInput<'a> {
    pub token_endpoint: &'a str,
    pub client_id: &'a str,
    pub client_secret: &'a str,
    pub code: &'a str,
    pub redirect_uri: &'a str,
    pub code_verifier: &'a str,
}

pub fn exchange_oidc_code(
    input: &OidcCodeExchangeInput<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<String, OidcError> {
    if !is_public_https_url(input.token_endpoint) {
        return Err(OidcError::new("invalid_discovery", "회사 계정 제공자 정보가 올바르지 않아요."));
    }
    let body = format!(
        "grant_type=authorization_code&client_id={}&client_secret={}&code={}&redirect_uri={}&code_verifier={}",
        percent_encode_component(input.client_id),
        percent_encode_component(input.client_secret),
        percent_encode_component(input.code),
        percent_encode_component(input.redirect_uri),
        percent_encode_component(input.code_verifier),
    );
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: input.token_endpoint.into(),
            headers: vec![
                ("Content-Type".into(), "application/x-www-form-urlencoded".into()),
                ("Accept".into(), "application/json".into()),
            ],
            body: Some(Bytes::from(body)),
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_OIDC_RESPONSE_BYTES,
        })
        .map_err(|_| OidcError::new("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요."))?;
    if !(200..300).contains(&res.status) {
        return Err(OidcError::new("code_exchange_failed", "회사 계정 인증을 마치지 못했어요. 다시 로그인해 주세요."));
    }
    let payload: Value = serde_json::from_slice(&res.body)
        .map_err(|_| OidcError::new("provider_error", "회사 계정 제공자의 응답을 읽지 못했어요."))?;
    if payload.get("error").and_then(Value::as_str).is_some() {
        return Err(OidcError::new("code_exchange_failed", "회사 계정 제공자가 인증을 거절했어요."));
    }
    payload
        .get("id_token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .ok_or_else(|| OidcError::new("code_exchange_failed", "회사 계정 제공자가 ID 토큰을 주지 않았어요."))
}

pub struct VerifyOidcIdTokenInput<'a> {
    pub id_token: &'a str,
    pub issuer: &'a str,
    pub audience: &'a str,
    pub nonce: Option<&'a str>,
    pub jwks_uri: &'a str,
    pub now_ms: u64,
}

pub fn verify_oidc_id_token(
    input: &VerifyOidcIdTokenInput<'_>,
    jwks_cache: &OidcJwksCache,
    outbound: &dyn OutboundHttpClient,
) -> Result<VerifiedOidcIdentity, OidcError> {
    let token = input.id_token.trim();
    if token.is_empty() || token.len() > ID_TOKEN_MAX_LEN {
        return Err(OidcError::new("invalid_id_token", "ID 토큰 형식이 올바르지 않아요."));
    }
    let mut parts = token.split('.');
    let (Some(hdr_part), Some(pay_part), Some(sig_part), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(OidcError::new("invalid_id_token", "ID 토큰 형식이 올바르지 않아요."));
    };
    let (header, payload) = (decode_jwt_object(hdr_part)?, decode_jwt_object(pay_part)?);
    let alg = header.get("alg").and_then(Value::as_str).unwrap_or("");
    let kid = header.get("kid").and_then(Value::as_str).unwrap_or("");
    if alg != "RS256" || kid.is_empty() {
        return Err(OidcError::new("unsupported_id_token", "지원하지 않는 ID 토큰 서명이에요."));
    }

    let keys = fetch_jwks(input.jwks_uri, kid, jwks_cache, outbound, input.now_ms)?;
    let jwk = keys
        .iter()
        .find(|c| is_matching_rsa_sig_jwk(c, kid))
        .ok_or_else(|| OidcError::new("unknown_signing_key", "ID 토큰 서명 키를 찾지 못했어요."))?;
    let n_raw = jwk.n.as_deref().and_then(base64url_decode)
        .ok_or_else(|| OidcError::new("unknown_signing_key", "ID 토큰 서명 키를 읽지 못했어요."))?;
    let e_raw = jwk.e.as_deref().and_then(base64url_decode)
        .ok_or_else(|| OidcError::new("unknown_signing_key", "ID 토큰 서명 키를 읽지 못했어요."))?;
    let sig_bytes = base64url_decode(sig_part)
        .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰 서명이 올바르지 않아요."))?;
    let signing_input = format!("{hdr_part}.{pay_part}");
    if !rs256_verify(trim_leading_zeros(&n_raw), trim_leading_zeros(&e_raw), signing_input.as_bytes(), &sig_bytes) {
        return Err(OidcError::new("invalid_signature", "ID 토큰 서명이 올바르지 않아요."));
    }

    let now_secs = (input.now_ms / 1_000) as i64;
    let aud_ok = match payload.get("aud") {
        Some(Value::String(s)) => s == input.audience,
        Some(Value::Array(arr)) => arr.iter().any(|v| v.as_str() == Some(input.audience)),
        _ => false,
    };
    if payload.get("iss").and_then(Value::as_str) != Some(input.issuer) || !aud_ok {
        return Err(OidcError::new("invalid_issuer_audience", "ID 토큰 발급자나 대상이 올바르지 않아요."));
    }
    let exp = payload.get("exp").and_then(Value::as_f64).filter(|v| v.is_finite())
        .ok_or_else(|| OidcError::new("expired_id_token", "회사 계정 인증이 만료되었어요. 다시 로그인해 주세요."))?;
    if (exp as i64) <= now_secs {
        return Err(OidcError::new("expired_id_token", "회사 계정 인증이 만료되었어요. 다시 로그인해 주세요."));
    }
    let iat = payload.get("iat").and_then(Value::as_f64).filter(|v| v.is_finite())
        .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰 발급 시간이 올바르지 않아요."))?;
    if (iat as i64) > now_secs + 60 {
        return Err(OidcError::new("invalid_id_token", "ID 토큰 발급 시간이 올바르지 않아요."));
    }
    if let Some(nbf_val) = payload.get("nbf") {
        let nbf = nbf_val.as_f64().filter(|v| v.is_finite())
            .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰 유효 시작 시간이 올바르지 않아요."))?;
        if (nbf as i64) > now_secs + 60 {
            return Err(OidcError::new("invalid_id_token", "ID 토큰이 아직 유효하지 않아요."));
        }
    }
    if let Some(expected_nonce) = input.nonce {
        let tok_nonce = payload.get("nonce").and_then(Value::as_str).filter(|s| !s.is_empty())
            .ok_or_else(|| OidcError::new("invalid_nonce", "ID 토큰 검증 값이 올바르지 않아요."))?;
        if !constant_time_eq(expected_nonce.as_bytes(), tok_nonce.as_bytes()) {
            return Err(OidcError::new("invalid_nonce", "ID 토큰 검증 값이 올바르지 않아요."));
        }
    }

    let sub = payload.get("sub").and_then(Value::as_str).filter(|s| !s.is_empty())
        .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰에 사용자 정보가 없어요."))?
        .to_string();
    let email_claim = normalize_id_token_email(payload.get("email"));
    let username_email = if email_claim.is_none() {
        normalize_id_token_email(payload.get("preferred_username"))
    } else {
        None
    };
    let email_verified_assertion = payload.get("email_verified") == Some(&Value::Bool(true))
        || payload.get("xms_edov") == Some(&Value::Bool(true));
    if username_email.is_some() && !email_verified_assertion {
        return Err(OidcError::new(
            "email_required",
            "검증된 회사 계정 이메일을 확인하지 못했어요.",
        ));
    }
    let email = email_claim
        .or(username_email)
        .ok_or_else(|| OidcError::new("email_required", "회사 계정 이메일을 확인하지 못했어요."))?;
    let email_unverified = match payload.get("email_verified") {
        Some(Value::Bool(false)) => true,
        Some(Value::String(s)) if s.trim().eq_ignore_ascii_case("false") => true,
        _ => false,
    };
    if email_unverified {
        return Err(OidcError::new("email_required", "인증되지 않은 회사 계정 이메일이에요."));
    }
    let name = payload.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let picture = payload.get("picture").and_then(Value::as_str).filter(|u| is_public_https_url(u)).map(str::to_string);
    Ok(VerifiedOidcIdentity { sub, email, name, picture, email_verified_assertion })
}

fn fetch_jwks(
    jwks_uri: &str,
    required_kid: &str,
    cache: &OidcJwksCache,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<Vec<CachedJwk>, OidcError> {
    if let Some(cached) = cache.get_for_kid(jwks_uri, required_kid, now_ms) {
        return Ok(cached);
    }
    let doc = fetch_json_get(jwks_uri, outbound)?;
    let arr = doc.get("keys").and_then(Value::as_array)
        .ok_or_else(|| OidcError::new("invalid_jwks", "회사 계정 제공자의 서명 키를 읽지 못했어요."))?;
    let keys: Vec<CachedJwk> = arr
        .iter()
        .filter_map(|item| {
            let obj = item.as_object()?;
            let s = |k: &str| obj.get(k).and_then(Value::as_str).map(str::to_string);
            Some(CachedJwk { kid: s("kid"), kty: s("kty"), alg: s("alg"), use_field: s("use"), n: s("n"), e: s("e") })
        })
        .collect();
    cache.put(jwks_uri.to_string(), keys.clone(), now_ms);
    Ok(keys)
}

fn decode_jwt_object(part: &str) -> Result<Value, OidcError> {
    let bytes = base64url_decode(part)
        .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰 형식이 올바르지 않아요."))?;
    let val: Value = serde_json::from_slice(&bytes)
        .map_err(|_| OidcError::new("invalid_id_token", "ID 토큰 형식이 올바르지 않아요."))?;
    val.is_object().then_some(val)
        .ok_or_else(|| OidcError::new("invalid_id_token", "ID 토큰 형식이 올바르지 않아요."))
}

fn normalize_id_token_email(val: Option<&Value>) -> Option<String> {
    let email = val?.as_str()?.trim().to_ascii_lowercase();
    let at = email.find('@')?;
    (!email.is_empty() && email.len() <= 320 && at >= 1 && email.rfind('@') == Some(at)).then_some(email)
}

fn trim_leading_zeros(bytes: &[u8]) -> &[u8] {
    let first = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
    &bytes[first..]
}
