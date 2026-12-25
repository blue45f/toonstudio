#![forbid(unsafe_code)]
//! 조직 SSO AES-256-GCM 봉투 암호화, DER X.509 인증서 파서·지문·키 쌍 대조 및 HMAC state·쿠키.

use serde_json::{json, Value};

use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::config::ServerConfig;
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, hex_encode, hmac_sha256, random_bytes,
    sha256,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::education::rsa_rs256::parse_rsa_private_key_pem;
use crate::security_middleware::ApiError;

pub const ORGANIZATION_SSO_STATE_MAX_LEN: usize = 512;
pub const SSO_STATE_TTL_MS: u64 = 10 * 60_000;
const SSO_STATE_SECRET_MIN_BYTES: usize = 32;
const AUTH_TAG_BYTES: usize = 16;
const MIN_RSA_MODULUS_BYTES: usize = 256;
const MAX_RSA_MODULUS_BYTES: usize = 512;

/// PKCS#1 rsaEncryption OID (`1.2.840.113549.1.1.1`).
const OID_RSA_ENCRYPTION: [u8; 9] = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];

const PEM_BEGIN_CERT: &str = "-----BEGIN CERTIFICATE-----";
const PEM_END_CERT: &str = "-----END CERTIFICATE-----";
const PEM_BEGIN_PKCS8: &str = concat!("-----BEGIN ", "PRIVATE KEY-----");
const PEM_END_PKCS8: &str = concat!("-----END ", "PRIVATE KEY-----");
const PEM_BEGIN_PKCS1: &str = concat!("-----BEGIN ", "RSA PRIVATE KEY-----");
const PEM_END_PKCS1: &str = concat!("-----END ", "RSA PRIVATE KEY-----");

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedX509Cert {
    pub der: Vec<u8>,
    pub spki_der: Vec<u8>,
    pub rsa_n: Vec<u8>,
    pub rsa_e: Vec<u8>,
    pub fingerprint_sha256: String,
}

// ── AES-256-GCM 봉투 암호화 (`v1.<iv>.<tag>.<ct>`) ────────────────────────────

pub fn resolve_encryption_key_from(raw: Option<&str>) -> Option<[u8; 32]> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    decode_base64_std_relaxed(trimmed)?.try_into().ok()
}

pub fn resolve_encryption_key() -> Option<[u8; 32]> {
    let raw = std::env::var("ORGANIZATION_SSO_ENCRYPTION_KEY").ok();
    resolve_encryption_key_from(raw.as_deref())
}

pub fn require_encryption_key() -> Result<[u8; 32], ApiError> {
    resolve_encryption_key().ok_or_else(|| {
        ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "조직 SSO 암호화 키(ORGANIZATION_SSO_ENCRYPTION_KEY)가 설정되지 않았어요.",
            }),
        )
    })
}

pub fn encrypt_client_secret(secret: &str, key: &[u8; 32]) -> Result<String, &'static str> {
    encrypt_envelope(&json!({ "clientSecret": secret }), key)
}

pub fn decrypt_client_secret(ciphertext: &str, key: &[u8; 32]) -> Result<String, &'static str> {
    decrypt_envelope(ciphertext, key)?
        .get("clientSecret")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or("invalid organization sso secret payload")
}

pub fn encrypt_sp_signing_private_key(pem: &str, key: &[u8; 32]) -> Result<String, &'static str> {
    encrypt_envelope(&json!({ "spSigningPrivateKey": pem }), key)
}

pub fn decrypt_sp_signing_private_key(
    ciphertext: &str,
    key: &[u8; 32],
) -> Result<String, &'static str> {
    decrypt_envelope(ciphertext, key)?
        .get("spSigningPrivateKey")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or("invalid organization sso secret payload")
}

fn encrypt_envelope(payload: &Value, key: &[u8; 32]) -> Result<String, &'static str> {
    let iv: [u8; 12] = random_bytes(12)
        .map_err(|_| "entropy source unavailable")?
        .try_into()
        .map_err(|_| "invalid iv length")?;
    let plain = serde_json::to_vec(payload).map_err(|_| "json serialize failed")?;
    let (ct, tag) = aes256_gcm_encrypt(key, &iv, &[], &plain);
    Ok(format!(
        "v1.{}.{}.{}",
        base64url_encode(&iv),
        base64url_encode(&tag),
        base64url_encode(&ct)
    ))
}

fn decrypt_envelope(ciphertext: &str, key: &[u8; 32]) -> Result<Value, &'static str> {
    let mut parts = ciphertext.split('.');
    let (Some(ver), Some(iv_raw), Some(tag_raw), Some(ct_raw), None) = (
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
    ) else {
        return Err("invalid organization sso secret envelope");
    };
    if ver != "v1" || iv_raw.is_empty() || tag_raw.is_empty() || ct_raw.is_empty() {
        return Err("invalid organization sso secret envelope");
    }
    let iv: [u8; 12] = base64url_decode(iv_raw)
        .and_then(|b| b.try_into().ok())
        .ok_or("invalid organization sso secret envelope")?;
    let tag_bytes = base64url_decode(tag_raw).ok_or("invalid organization sso secret envelope")?;
    if tag_bytes.len() != AUTH_TAG_BYTES {
        return Err("invalid organization sso secret envelope");
    }
    let tag: [u8; 16] = tag_bytes.try_into().map_err(|_| "invalid envelope")?;
    let ct = base64url_decode(ct_raw).ok_or("invalid organization sso secret envelope")?;
    let plain =
        aes256_gcm_decrypt(key, &iv, &[], &ct, &tag).ok_or("invalid organization sso secret envelope")?;
    serde_json::from_slice::<Value>(&plain)
        .ok()
        .filter(Value::is_object)
        .ok_or("invalid organization sso secret payload")
}

// ── 순수 Rust DER X.509 인증서·SPKI·키 쌍 검증 ──────────────────────────────

pub fn normalize_cert_pem(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 8_192 {
        return None;
    }
    parse_x509_cert_pem(trimmed)?;
    Some(trimmed.to_string())
}

pub fn cert_fingerprint_sha256(pem: &str) -> Option<String> {
    parse_x509_cert_pem(pem).map(|c| c.fingerprint_sha256)
}

pub fn extract_cert_base64_body(pem: &str) -> Option<String> {
    let body = pem.trim().strip_prefix(PEM_BEGIN_CERT)?.strip_suffix(PEM_END_CERT)?;
    let compact: String = body.chars().filter(|c| !c.is_ascii_whitespace()).collect();
    (!compact.is_empty() && compact.len().is_multiple_of(4)).then_some(compact)
}

fn validate_pem_body_strict(body: &str) -> Option<String> {
    if !body.starts_with(['\n', '\r', ' ', '\t']) || !body.ends_with(['\n', '\r', ' ', '\t']) {
        return None;
    }
    let compact: String = body.chars().filter(|c| !matches!(c, '\r' | '\n')).collect();
    if compact.is_empty()
        || !compact.len().is_multiple_of(4)
        || !compact
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    {
        return None;
    }
    Some(compact)
}

pub fn parse_x509_cert_pem(pem: &str) -> Option<ParsedX509Cert> {
    let trimmed = pem.trim();
    if trimmed.is_empty() || trimmed.len() > 8_192 {
        return None;
    }
    let body = trimmed.strip_prefix(PEM_BEGIN_CERT)?.strip_suffix(PEM_END_CERT)?;
    let compact = validate_pem_body_strict(body)?;
    let der = decode_base64_std_relaxed(&compact)?;
    parse_x509_cert_der(&der)
}

pub fn parse_x509_cert_der(der: &[u8]) -> Option<ParsedX509Cert> {
    let mut top = DerCursor::new(der);
    let mut cert_seq = top.read_sequence()?;
    if !top.is_empty() {
        return None;
    }
    let mut tbs = cert_seq.read_sequence()?;
    let _sig_alg = cert_seq.read_sequence()?;
    let _sig_val = cert_seq.read_tlv(0x03)?;
    if !cert_seq.is_empty() {
        return None;
    }
    if tbs.peek_tag() == Some(0xa0) {
        let mut ver_wrap = DerCursor::new(tbs.read_tlv(0xa0)?);
        let _ver = ver_wrap.read_tlv(0x02)?;
        if !ver_wrap.is_empty() {
            return None;
        }
    }
    if tbs.read_tlv(0x02)?.is_empty() {
        return None;
    }
    let _tbs_sig = tbs.read_sequence()?;
    let _issuer = tbs.read_sequence()?;
    let mut validity = tbs.read_sequence()?;
    read_x509_time(&mut validity)?;
    read_x509_time(&mut validity)?;
    if !validity.is_empty() {
        return None;
    }
    let _subject = tbs.read_sequence()?;
    let (spki_der_slice, spki_content) = tbs.read_tlv_with_raw(0x30)?;
    let (rsa_n, rsa_e) = parse_rsa_spki(spki_content)?;

    for opt_tag in [0x81_u8, 0x82, 0xa3] {
        if tbs.peek_tag() == Some(opt_tag) {
            let _ = tbs.read_tlv(opt_tag)?;
        }
    }
    if !tbs.is_empty() {
        return None;
    }
    Some(ParsedX509Cert {
        der: der.to_vec(),
        spki_der: spki_der_slice.to_vec(),
        rsa_n,
        rsa_e,
        fingerprint_sha256: format_colon_hex_upper(&sha256(der)),
    })
}

fn read_x509_time(cur: &mut DerCursor<'_>) -> Option<()> {
    match cur.peek_tag()? {
        0x17 if cur.read_tlv(0x17)?.len() >= 11 => Some(()),
        0x18 if cur.read_tlv(0x18)?.len() >= 13 => Some(()),
        _ => None,
    }
}

fn parse_rsa_spki(spki_content: &[u8]) -> Option<(Vec<u8>, Vec<u8>)> {
    let mut spki = DerCursor::new(spki_content);
    let mut alg_seq = spki.read_sequence()?;
    if alg_seq.read_tlv(0x06)? != OID_RSA_ENCRYPTION {
        return None;
    }
    if !alg_seq.is_empty() && (!alg_seq.read_tlv(0x05)?.is_empty() || !alg_seq.is_empty()) {
        return None;
    }
    let bit_str = spki.read_tlv(0x03)?;
    if !spki.is_empty() || bit_str.len() < 2 || bit_str[0] != 0x00 {
        return None;
    }
    let mut pk_top = DerCursor::new(&bit_str[1..]);
    let mut pk_seq = pk_top.read_sequence()?;
    if !pk_top.is_empty() {
        return None;
    }
    let n_bytes = pk_seq.read_uint_bytes()?;
    let e_bytes = pk_seq.read_uint_bytes()?;
    if !pk_seq.is_empty() {
        return None;
    }
    if !(MIN_RSA_MODULUS_BYTES..=MAX_RSA_MODULUS_BYTES).contains(&n_bytes.len())
        || n_bytes[0] == 0
        || (n_bytes[n_bytes.len() - 1] & 1) == 0
        || e_bytes.is_empty()
        || e_bytes[0] == 0
        || (e_bytes[e_bytes.len() - 1] & 1) == 0
        || (e_bytes.len() == 1 && e_bytes[0] < 3)
    {
        return None;
    }
    Some((n_bytes.to_vec(), e_bytes.to_vec()))
}

pub fn normalize_sp_signing_private_key_pem(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 8_192 {
        return None;
    }
    let body = trimmed
        .strip_prefix(PEM_BEGIN_PKCS8)
        .and_then(|r| r.strip_suffix(PEM_END_PKCS8))
        .or_else(|| {
            trimmed
                .strip_prefix(PEM_BEGIN_PKCS1)
                .and_then(|r| r.strip_suffix(PEM_END_PKCS1))
        })?;
    validate_pem_body_strict(body)?;
    parse_rsa_private_key_pem(trimmed).ok()?;
    Some(trimmed.to_string())
}

pub fn verify_sp_signing_key_pair(private_key_pem: &str, cert_pem: &str) -> bool {
    let (Ok(key), Some(cert)) = (
        parse_rsa_private_key_pem(private_key_pem),
        parse_x509_cert_pem(cert_pem),
    ) else {
        return false;
    };
    let (key_n, key_e) = key.public_n_e();
    key.modulus_len() == cert.rsa_n.len() && key_n == cert.rsa_n && key_e == cert.rsa_e
}

fn format_colon_hex_upper(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(bytes.len() * 3);
    for (idx, &b) in bytes.iter().enumerate() {
        if idx > 0 {
            out.push(':');
        }
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

// ── DER 커서 & Base64 디코더 ─────────────────────────────────────────────────

struct DerCursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> DerCursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }
    fn is_empty(&self) -> bool {
        self.pos >= self.data.len()
    }
    fn peek_tag(&self) -> Option<u8> {
        self.data.get(self.pos).copied()
    }
    fn read_tlv_with_raw(&mut self, expected_tag: u8) -> Option<(&'a [u8], &'a [u8])> {
        let start = self.pos;
        if *self.data.get(self.pos)? != expected_tag {
            return None;
        }
        self.pos += 1;
        let len_byte = *self.data.get(self.pos)?;
        self.pos += 1;
        let len = if len_byte < 0x80 {
            len_byte as usize
        } else {
            let count = (len_byte & 0x7f) as usize;
            if count == 0 || count > 4 {
                return None;
            }
            let lb = self.data.get(self.pos..self.pos + count)?;
            if lb[0] == 0 {
                return None;
            }
            self.pos += count;
            let val = lb.iter().fold(0_usize, |acc, &b| (acc << 8) | (b as usize));
            if val < 0x80 {
                return None;
            }
            val
        };
        let end = self.pos.checked_add(len)?;
        let content = self.data.get(self.pos..end)?;
        let raw = self.data.get(start..end)?;
        self.pos = end;
        Some((raw, content))
    }
    fn read_tlv(&mut self, expected_tag: u8) -> Option<&'a [u8]> {
        self.read_tlv_with_raw(expected_tag).map(|(_, c)| c)
    }
    fn read_sequence(&mut self) -> Option<DerCursor<'a>> {
        Some(DerCursor::new(self.read_tlv(0x30)?))
    }
    fn read_uint_bytes(&mut self) -> Option<&'a [u8]> {
        let raw = self.read_tlv(0x02)?;
        if raw.is_empty() || (raw[0] & 0x80) != 0 {
            return None;
        }
        if raw.len() > 1 && raw[0] == 0x00 {
            return ((raw[1] & 0x80) != 0).then_some(&raw[1..]);
        }
        Some(raw)
    }
}

pub fn decode_base64_std_relaxed(raw: &str) -> Option<Vec<u8>> {
    let compact: Vec<u8> = raw.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if compact.is_empty() || compact.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity((compact.len() * 3) / 4);
    let (mut i, mut seen_pad) = (0, false);
    while i < compact.len() {
        if seen_pad {
            return None;
        }
        let rem = compact.len() - i;
        let b0 = b64_std_val(compact[i])?;
        let b1 = b64_std_val(*compact.get(i + 1)?)?;
        out.push((b0 << 2) | (b1 >> 4));
        if rem > 2 {
            let c2 = compact[i + 2];
            if c2 == b'=' {
                if rem != 4 || compact[i + 3] != b'=' {
                    return None;
                }
                seen_pad = true;
            } else {
                let b2 = b64_std_val(c2)?;
                out.push(((b1 & 0x0f) << 4) | (b2 >> 2));
                if rem > 3 {
                    let c3 = compact[i + 3];
                    if c3 == b'=' {
                        if rem != 4 {
                            return None;
                        }
                        seen_pad = true;
                    } else {
                        out.push(((b2 & 0x03) << 6) | b64_std_val(c3)?);
                    }
                }
            }
        }
        i += 4;
    }
    Some(out)
}

fn b64_std_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

// ── HMAC 서명 state, PKCE S256 및 브라우저 바운드 쿠키 ────────────────────────

pub fn is_valid_identity(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 160
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn resolve_state_secret(config: &ServerConfig) -> Result<String, &'static str> {
    if let Ok(raw) = std::env::var("AUTH_STATE_SECRET") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if config.is_production()
                && (trimmed != raw || trimmed.len() < SSO_STATE_SECRET_MIN_BYTES)
            {
                return Err("AUTH_STATE_SECRET invalid in production");
            }
            return Ok(trimmed.to_string());
        }
    }
    if config.auth_session_secret.is_empty() {
        return Err("missing auth session secret");
    }
    Ok(config.auth_session_secret.clone())
}

pub fn issue_sso_state(
    provider_id: &str,
    config: &ServerConfig,
    now_ms: u64,
) -> Result<String, &'static str> {
    let secret = resolve_state_secret(config)?;
    let nonce_bytes = random_bytes(16).map_err(|_| "entropy unavailable")?;
    let payload = serde_json::to_string(&json!({
        "p": provider_id,
        "n": hex_encode(&nonce_bytes),
        "t": now_ms,
    }))
    .map_err(|_| "state serialize failed")?;
    let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes()));
    Ok(format!("{}.{sig}", base64url_encode(payload.as_bytes())))
}

pub fn read_sso_state_provider(state: &str, config: &ServerConfig, now_ms: u64) -> Option<String> {
    if state.is_empty() || state.len() > ORGANIZATION_SSO_STATE_MAX_LEN {
        return None;
    }
    let secret = resolve_state_secret(config).ok()?;
    let (payload_b64, sig) = state.rsplit_once('.')?;
    let payload_bytes = base64url_decode(payload_b64)?;
    let payload_str = std::str::from_utf8(&payload_bytes).ok()?;
    let expected = base64url_encode(&hmac_sha256(secret.as_bytes(), payload_str.as_bytes()));
    if !constant_time_eq(sig.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let parsed: Value = serde_json::from_str(payload_str).ok()?;
    let provider_id = parsed.get("p").and_then(Value::as_str)?;
    let nonce = parsed.get("n").and_then(Value::as_str)?;
    let issued = parsed.get("t").and_then(Value::as_u64)?;
    if !is_valid_identity(provider_id)
        || nonce.len() != 32
        || !nonce.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    {
        return None;
    }
    let age_ms = (now_ms as i128) - (issued as i128);
    ((-60_000..SSO_STATE_TTL_MS as i128).contains(&age_ms)).then(|| provider_id.to_string())
}

pub fn verify_browser_bound_sso_state(
    state: &str,
    cookie_state: &str,
    expected_provider_id: &str,
    config: &ServerConfig,
    now_ms: u64,
) -> bool {
    !state.is_empty()
        && !cookie_state.is_empty()
        && constant_time_eq(state.as_bytes(), cookie_state.as_bytes())
        && read_sso_state_provider(state, config, now_ms).as_deref() == Some(expected_provider_id)
}

pub fn issue_sso_nonce() -> Result<String, &'static str> {
    Ok(hex_encode(&random_bytes(16).map_err(|_| "entropy unavailable")?))
}

pub fn issue_pkce_verifier() -> Result<String, &'static str> {
    Ok(base64url_encode(
        &random_bytes(32).map_err(|_| "entropy unavailable")?,
    ))
}

pub fn pkce_code_challenge(verifier: &str) -> String {
    base64url_encode(&sha256(verifier.as_bytes()))
}

pub fn sso_state_cookie_name(is_prod: bool) -> &'static str {
    if is_prod { "__Host-toonstudio-sso-state" } else { "toonstudio-sso-state" }
}
pub fn sso_nonce_cookie_name(is_prod: bool) -> &'static str {
    if is_prod { "__Host-toonstudio-sso-nonce" } else { "toonstudio-sso-nonce" }
}
pub fn sso_verifier_cookie_name(is_prod: bool) -> &'static str {
    if is_prod { "__Host-toonstudio-sso-verifier" } else { "toonstudio-sso-verifier" }
}

pub fn set_sso_flow_cookie(
    res: &mut HttpResponse,
    name: &str,
    value: &str,
    is_prod: bool,
    same_site: &str,
) {
    let path = if is_prod { "/" } else { "/api/auth/sso" };
    res.add_header(
        "Set-Cookie",
        &format!(
            "{name}={value}; Path={path}; HttpOnly; Secure; SameSite={same_site}; Max-Age={}",
            SSO_STATE_TTL_MS / 1_000
        ),
    );
}

pub fn clear_sso_flow_cookies(res: &mut HttpResponse, is_prod: bool, saml_same_site_none: bool) {
    let path = if is_prod { "/" } else { "/api/auth/sso" };
    let state_same_site = if saml_same_site_none { "None" } else { "Lax" };
    for (name, same_site) in [
        (sso_state_cookie_name(is_prod), state_same_site),
        (sso_nonce_cookie_name(is_prod), "Lax"),
        (sso_verifier_cookie_name(is_prod), "Lax"),
    ] {
        res.add_header(
            "Set-Cookie",
            &format!("{name}=; Path={path}; HttpOnly; Secure; SameSite={same_site}; Max-Age=0"),
        );
    }
}

pub fn read_sso_cookie(req: &HttpRequest, name: &str) -> Option<String> {
    req.cookie_value(name)
}
