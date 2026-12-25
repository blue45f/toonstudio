#![forbid(unsafe_code)]
//! OAuth 2.0 / OIDC 암호 검증(Google·Apple RS256 JWKS 캐시 검증 및 Apple ES256 client_secret 서명).

use std::sync::RwLock;

use serde_json::{json, Value};

use crate::crypto::{base64url_decode, base64url_encode, constant_time_eq, hmac_sha256, sha256};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::routes::education::rsa_bigint::BigUint;
use crate::routes::education::rsa_rs256::rs256_verify;
use crate::routes::production_collaboration::web_push_crypto::{
    decode_b64_flex, public_key_from_private,
};

pub(crate) const GOOGLE_JWKS_URL: &str = "https://www.googleapis.com/oauth2/v3/certs";
pub(crate) const APPLE_JWKS_URL: &str = "https://appleid.apple.com/auth/keys";
pub(crate) const JWKS_TTL_MS: u64 = 60 * 60 * 1_000;
pub(crate) const MAX_ID_TOKEN_LEN: usize = 16_384;

/// OID 1.2.840.10045.2.1 (id-ecPublicKey)
const OID_EC_PUBLIC_KEY: [u8; 7] = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01];
/// OID 1.2.840.10045.3.1.7 (prime256v1 / secp256r1)
const OID_PRIME256V1: [u8; 8] = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07];

/// NIST P-256 curve order n (big-endian 32 bytes).
const P256_ORDER_BE: [u8; 32] = [
    0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xbc, 0xe6, 0xfa, 0xad, 0xa7, 0x17, 0x9e, 0x84, 0xf3, 0xb9, 0xca, 0xc2, 0xfc, 0x63, 0x25, 0x51,
];

const PEM_BEGIN_PKCS8: &str = concat!("-----BEGIN ", "PRIVATE KEY-----");
const PEM_END_PKCS8: &str = concat!("-----END ", "PRIVATE KEY-----");
const PEM_BEGIN_EC: &str = concat!("-----BEGIN ", "EC PRIVATE KEY-----");
const PEM_END_EC: &str = concat!("-----END ", "EC PRIVATE KEY-----");

#[derive(Debug, Clone)]
pub(crate) struct RsaJwk {
    pub kid: String,
    pub n_be: Vec<u8>,
    pub e_be: Vec<u8>,
}

#[derive(Debug, Clone)]
struct CachedJwks {
    fetched_at_ms: u64,
    expires_at_ms: u64,
    keys: Vec<RsaJwk>,
}

const JWKS_MISS_REFRESH_COOLDOWN_MS: u64 = 60_000;

#[derive(Default)]
pub(crate) struct OAuthJwksCache {
    google: RwLock<Option<CachedJwks>>,
    apple: RwLock<Option<CachedJwks>>,
}

#[derive(Debug, Clone)]
pub(crate) struct VerifiedIdTokenClaims {
    pub sub: String,
    pub email: Option<String>,
    pub email_verified: bool,
    pub name: Option<String>,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum JwtVerifyError {
    Credential,
    JwksUnavailable,
}

pub(crate) fn apple_nonce_for_state(state: &str) -> String {
    base64url_encode(&sha256(state.as_bytes()))
}

pub(crate) fn normalize_email(raw: Option<&str>) -> Option<String> {
    let email = raw?.trim().to_ascii_lowercase();
    if email.is_empty()
        || email.len() > 254
        || !email.contains('@')
        || email.chars().any(char::is_whitespace)
    {
        return None;
    }
    let mut parts = email.split('@');
    let local = parts.next()?;
    let domain = parts.next()?;
    if local.is_empty() || domain.is_empty() || !domain.contains('.') || parts.next().is_some() {
        return None;
    }
    Some(email)
}

fn strip_leading_zeros(bytes: Vec<u8>) -> Vec<u8> {
    let first_nz = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
    bytes[first_nz..].to_vec()
}

fn parse_jwks_json(bytes: &[u8]) -> Result<Vec<RsaJwk>, &'static str> {
    let payload: Value = serde_json::from_slice(bytes).map_err(|_| "invalid_jwks_json")?;
    let arr = payload
        .get("keys")
        .and_then(Value::as_array)
        .ok_or("missing_jwks_keys")?;
    let mut out = Vec::new();
    for item in arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        if obj.get("kty").and_then(Value::as_str) != Some("RSA") {
            continue;
        }
        if let Some(alg) = obj.get("alg").and_then(Value::as_str) {
            if alg != "RS256" {
                continue;
            }
        }
        if let Some(usage) = obj.get("use").and_then(Value::as_str) {
            if usage != "sig" {
                continue;
            }
        }
        let Some(kid) = obj
            .get("kid")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let (Some(n_raw), Some(e_raw)) = (
            obj.get("n").and_then(Value::as_str),
            obj.get("e").and_then(Value::as_str),
        ) else {
            continue;
        };
        let (Some(n_bytes), Some(e_bytes)) = (base64url_decode(n_raw), base64url_decode(e_raw))
        else {
            continue;
        };
        let n_be = strip_leading_zeros(n_bytes);
        let e_be = strip_leading_zeros(e_bytes);
        if n_be.is_empty() || e_be.is_empty() {
            continue;
        }
        out.push(RsaJwk {
            kid: kid.to_string(),
            n_be,
            e_be,
        });
    }
    if out.is_empty() {
        return Err("empty_jwks");
    }
    Ok(out)
}

fn fetch_or_cached_jwks(
    slot: &RwLock<Option<CachedJwks>>,
    url: &str,
    required_kid: &str,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<Vec<RsaJwk>, JwtVerifyError> {
    if let Ok(guard) = slot.read() {
        if let Some(cached) = guard.as_ref() {
            if cached.expires_at_ms > now_ms
                && (cached.keys.iter().any(|k| k.kid == required_kid)
                    || now_ms.saturating_sub(cached.fetched_at_ms) < JWKS_MISS_REFRESH_COOLDOWN_MS)
            {
                return Ok(cached.keys.clone());
            }
        }
    }
    let res = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: url.into(),
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            timeout_ms: 8_000,
            max_response_bytes: 256 * 1024,
        })
        .map_err(|_| JwtVerifyError::JwksUnavailable)?;
    if !(200..300).contains(&res.status) {
        return Err(JwtVerifyError::JwksUnavailable);
    }
    let keys = parse_jwks_json(&res.body).map_err(|_| JwtVerifyError::JwksUnavailable)?;
    if let Ok(mut guard) = slot.write() {
        *guard = Some(CachedJwks {
            fetched_at_ms: now_ms,
            expires_at_ms: now_ms.saturating_add(JWKS_TTL_MS),
            keys: keys.clone(),
        });
    }
    Ok(keys)
}

fn decode_json_b64url(segment: &str) -> Result<Value, JwtVerifyError> {
    let bytes = base64url_decode(segment).ok_or(JwtVerifyError::Credential)?;
    let val: Value = serde_json::from_slice(&bytes).map_err(|_| JwtVerifyError::Credential)?;
    if !val.is_object() {
        return Err(JwtVerifyError::Credential);
    }
    Ok(val)
}

fn verify_rs256_jwt(
    id_token: &str,
    slot: &RwLock<Option<CachedJwks>>,
    jwks_url: &str,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<Value, JwtVerifyError> {
    let token = id_token.trim();
    if token.is_empty() || token.len() > MAX_ID_TOKEN_LEN {
        return Err(JwtVerifyError::Credential);
    }
    let mut parts = token.split('.');
    let (Some(header_b64), Some(payload_b64), Some(sig_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(JwtVerifyError::Credential);
    };
    if header_b64.is_empty() || payload_b64.is_empty() || sig_b64.is_empty() {
        return Err(JwtVerifyError::Credential);
    }
    let header = decode_json_b64url(header_b64)?;
    if header.get("alg").and_then(Value::as_str) != Some("RS256") {
        return Err(JwtVerifyError::Credential);
    }
    let kid = header
        .get("kid")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or(JwtVerifyError::Credential)?;
    let payload = decode_json_b64url(payload_b64)?;
    let sig_bytes = base64url_decode(sig_b64).ok_or(JwtVerifyError::Credential)?;

    let keys = fetch_or_cached_jwks(slot, jwks_url, kid, outbound, now_ms)?;
    let jwk = keys
        .iter()
        .find(|k| k.kid == kid)
        .ok_or(JwtVerifyError::Credential)?;
    let signing_input = format!("{header_b64}.{payload_b64}");
    if !rs256_verify(&jwk.n_be, &jwk.e_be, signing_input.as_bytes(), &sig_bytes) {
        return Err(JwtVerifyError::Credential);
    }
    Ok(payload)
}

fn json_u64_claim(val: Option<&Value>) -> Option<u64> {
    let v = val?;
    if let Some(u) = v.as_u64() {
        return Some(u);
    }
    if let Some(i) = v.as_i64() {
        return u64::try_from(i).ok();
    }
    let f = v.as_f64()?;
    if f.is_finite() && f >= 0.0 && f <= (u64::MAX as f64) {
        Some(f as u64)
    } else {
        None
    }
}

fn audience_matches(aud: Option<&Value>, expected: &str) -> bool {
    match aud {
        Some(Value::String(s)) => s == expected,
        Some(Value::Array(arr)) => arr.iter().any(|item| item.as_str() == Some(expected)),
        _ => false,
    }
}

pub(crate) fn verify_google_id_token(
    id_token: &str,
    expected_client_id: &str,
    cache: &OAuthJwksCache,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<VerifiedIdTokenClaims, JwtVerifyError> {
    let payload = verify_rs256_jwt(id_token, &cache.google, GOOGLE_JWKS_URL, outbound, now_ms)?;
    let iss = payload.get("iss").and_then(Value::as_str).unwrap_or("");
    if iss != "accounts.google.com" && iss != "https://accounts.google.com" {
        return Err(JwtVerifyError::Credential);
    }
    if !audience_matches(payload.get("aud"), expected_client_id) {
        return Err(JwtVerifyError::Credential);
    }
    if payload.get("aud").and_then(Value::as_array).is_some_and(|a| a.len() > 1)
        && payload.get("azp").and_then(Value::as_str) != Some(expected_client_id)
    {
        return Err(JwtVerifyError::Credential);
    }
    let now_secs = now_ms / 1_000;
    let exp = json_u64_claim(payload.get("exp")).ok_or(JwtVerifyError::Credential)?;
    if exp <= now_secs {
        return Err(JwtVerifyError::Credential);
    }
    if let Some(nbf) = json_u64_claim(payload.get("nbf")) {
        if nbf > now_secs.saturating_add(60) {
            return Err(JwtVerifyError::Credential);
        }
    }
    let sub = payload
        .get("sub")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 512)
        .ok_or(JwtVerifyError::Credential)?;
    if payload.get("email_verified") != Some(&Value::Bool(true)) {
        return Err(JwtVerifyError::Credential);
    }
    let email = normalize_email(payload.get("email").and_then(Value::as_str))
        .ok_or(JwtVerifyError::Credential)?;
    let name = payload
        .get("name")
        .or_else(|| payload.get("given_name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let picture = payload
        .get("picture")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Ok(VerifiedIdTokenClaims {
        sub: sub.to_string(),
        email: Some(email),
        email_verified: true,
        name,
        picture,
    })
}

pub(crate) fn verify_apple_id_token(
    id_token: &str,
    state_param: &str,
    expected_client_id: &str,
    cache: &OAuthJwksCache,
    outbound: &dyn OutboundHttpClient,
    now_ms: u64,
) -> Result<VerifiedIdTokenClaims, JwtVerifyError> {
    let payload = verify_rs256_jwt(id_token, &cache.apple, APPLE_JWKS_URL, outbound, now_ms)?;
    if payload.get("iss").and_then(Value::as_str) != Some("https://appleid.apple.com") {
        return Err(JwtVerifyError::Credential);
    }
    if !audience_matches(payload.get("aud"), expected_client_id) {
        return Err(JwtVerifyError::Credential);
    }
    let now_secs = now_ms / 1_000;
    let exp = json_u64_claim(payload.get("exp")).ok_or(JwtVerifyError::Credential)?;
    if exp <= now_secs {
        return Err(JwtVerifyError::Credential);
    }
    let iat = json_u64_claim(payload.get("iat")).ok_or(JwtVerifyError::Credential)?;
    if iat > now_secs.saturating_add(60) {
        return Err(JwtVerifyError::Credential);
    }
    let expected_nonce = apple_nonce_for_state(state_param);
    let actual_nonce = payload.get("nonce").and_then(Value::as_str).unwrap_or("");
    if !constant_time_eq(actual_nonce.as_bytes(), expected_nonce.as_bytes()) {
        return Err(JwtVerifyError::Credential);
    }
    let sub = payload
        .get("sub")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 512)
        .ok_or(JwtVerifyError::Credential)?;
    let email = normalize_email(payload.get("email").and_then(Value::as_str));
    let verified_claim = match payload.get("email_verified") {
        Some(Value::Bool(true)) => true,
        Some(Value::String(s)) => s == "true",
        _ => false,
    };
    let email_verified = email.is_some() && verified_claim;
    Ok(VerifiedIdTokenClaims {
        sub: sub.to_string(),
        email: if email_verified { email } else { None },
        email_verified,
        name: None,
        picture: None,
    })
}

// ── Apple ES256 (NIST P-256) PEM 파서 및 RFC 6979 JWT 서명 ──

struct DerSlice<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> DerSlice<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn read_tlv(&mut self, expected_tag: u8) -> Result<&'a [u8], &'static str> {
        let tag = *self.data.get(self.pos).ok_or("der_truncated")?;
        if tag != expected_tag {
            return Err("der_tag_mismatch");
        }
        self.pos += 1;
        let len_b = *self.data.get(self.pos).ok_or("der_len_truncated")?;
        self.pos += 1;
        let len = if len_b < 0x80 {
            len_b as usize
        } else {
            let cnt = (len_b & 0x7f) as usize;
            if cnt == 0 || cnt > 4 {
                return Err("der_bad_len");
            }
            let slice = self
                .data
                .get(self.pos..self.pos + cnt)
                .ok_or("der_len_short")?;
            self.pos += cnt;
            slice.iter().fold(0_usize, |acc, &b| (acc << 8) | (b as usize))
        };
        let end = self.pos.checked_add(len).ok_or("der_overflow")?;
        let out = self.data.get(self.pos..end).ok_or("der_body_short")?;
        self.pos = end;
        Ok(out)
    }
}

fn extract_pem(pem: &str, begin: &str, end: &str) -> Option<Vec<u8>> {
    let start = pem.find(begin)?;
    let rest = &pem[start + begin.len()..];
    let stop = rest.find(end)?;
    let compact: String = rest[..stop]
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();
    decode_b64_flex(&compact)
}

fn parse_sec1_p256_der(der: &[u8]) -> Result<[u8; 32], &'static str> {
    let mut top = DerSlice::new(der);
    let mut seq = DerSlice::new(top.read_tlv(0x30)?);
    let ver = seq.read_tlv(0x02)?;
    if ver != [1] {
        return Err("unsupported_ec_version");
    }
    let key_bytes = seq.read_tlv(0x04)?;
    if key_bytes.is_empty() || key_bytes.len() > 32 {
        return Err("invalid_p256_scalar_len");
    }
    let mut scalar = [0_u8; 32];
    scalar[32 - key_bytes.len()..].copy_from_slice(key_bytes);
    public_key_from_private(&scalar).map_err(|_| "invalid_p256_scalar")?;
    Ok(scalar)
}

pub(crate) fn parse_p256_private_key_pem(pem_raw: &str) -> Result<[u8; 32], &'static str> {
    let normalized = pem_raw.trim().replace("\\n", "\n");
    if let Some(der) = extract_pem(&normalized, PEM_BEGIN_PKCS8, PEM_END_PKCS8) {
        let mut top = DerSlice::new(&der);
        let mut seq = DerSlice::new(top.read_tlv(0x30)?);
        let ver = seq.read_tlv(0x02)?;
        if ver != [0] && ver != [1] {
            return Err("unsupported_pkcs8_version");
        }
        let mut alg = DerSlice::new(seq.read_tlv(0x30)?);
        if alg.read_tlv(0x06)? != OID_EC_PUBLIC_KEY {
            return Err("not_ec_private_key");
        }
        if alg.read_tlv(0x06)? != OID_PRIME256V1 {
            return Err("not_p256_curve");
        }
        let sec1 = seq.read_tlv(0x04)?;
        return parse_sec1_p256_der(sec1);
    }
    if let Some(der) = extract_pem(&normalized, PEM_BEGIN_EC, PEM_END_EC) {
        return parse_sec1_p256_der(&der);
    }
    Err("unsupported_p256_pem")
}

/// RFC 6979 결정적 ES256 서명 (`web_push_crypto::public_key_from_private` + `BigUint` 재사용).
pub(crate) fn sign_p256_es256(
    priv_scalar: &[u8; 32],
    msg_hash: &[u8; 32],
) -> Result<[u8; 64], &'static str> {
    let n = BigUint::from_be_bytes(&P256_ORDER_BE);
    let n_minus_2 = n.sub(&BigUint::from_u64(2));
    let d = BigUint::from_be_bytes(priv_scalar);
    if d.is_zero() || d >= n {
        return Err("invalid_p256_scalar");
    }
    let z = BigUint::from_be_bytes(msg_hash).rem(&n);
    let z_bytes = z.to_be_bytes_padded(32).map_err(|_| "z_pad_error")?;

    let (mut v, mut k_mac, mut seed) = ([0x01_u8; 32], [0x00_u8; 32], [0_u8; 97]);
    seed[0..32].copy_from_slice(&v);
    seed[33..65].copy_from_slice(priv_scalar);
    seed[65..97].copy_from_slice(&z_bytes);
    k_mac = hmac_sha256(&k_mac, &seed);
    v = hmac_sha256(&k_mac, &v);
    seed[0..32].copy_from_slice(&v);
    seed[32] = 0x01;
    k_mac = hmac_sha256(&k_mac, &seed);
    v = hmac_sha256(&k_mac, &v);

    for _ in 0..64 {
        v = hmac_sha256(&k_mac, &v);
        let k_big = BigUint::from_be_bytes(&v);
        if !k_big.is_zero() && k_big < n {
            if let Ok(point) = public_key_from_private(&v) {
                let rx = BigUint::from_be_bytes(&point[1..33]);
                let r = rx.rem(&n);
                if !r.is_zero() {
                    let k_inv = k_big.pow_mod(&n_minus_2, &n);
                    let rd = r.mul(&d).rem(&n);
                    let s = k_inv.mul(&z.add(&rd).rem(&n)).rem(&n);
                    if !s.is_zero() {
                        let r_be = r.to_be_bytes_padded(32).map_err(|_| "r_pad_error")?;
                        let s_be = s.to_be_bytes_padded(32).map_err(|_| "s_pad_error")?;
                        let mut sig = [0_u8; 64];
                        sig[0..32].copy_from_slice(&r_be);
                        sig[32..64].copy_from_slice(&s_be);
                        return Ok(sig);
                    }
                }
            }
        }
        let mut next = [0_u8; 33];
        next[0..32].copy_from_slice(&v);
        k_mac = hmac_sha256(&k_mac, &next);
        v = hmac_sha256(&k_mac, &v);
    }
    Err("es256_nonce_exhausted")
}

pub(crate) fn create_apple_client_secret(
    client_id: &str,
    team_id: &str,
    key_id: &str,
    priv_scalar: &[u8; 32],
    now_ms: u64,
) -> Result<String, &'static str> {
    let issued_at = now_ms / 1_000;
    let header_json = json!({ "alg": "ES256", "kid": key_id, "typ": "JWT" }).to_string();
    let payload_json = json!({
        "iss": team_id,
        "iat": issued_at,
        "exp": issued_at.saturating_add(5 * 60),
        "aud": "https://appleid.apple.com",
        "sub": client_id,
    })
    .to_string();
    let signing_input = format!(
        "{}.{}",
        base64url_encode(header_json.as_bytes()),
        base64url_encode(payload_json.as_bytes()),
    );
    let digest = sha256(signing_input.as_bytes());
    let sig = sign_p256_es256(priv_scalar, &digest)?;
    Ok(format!("{signing_input}.{}", base64url_encode(&sig)))
}
