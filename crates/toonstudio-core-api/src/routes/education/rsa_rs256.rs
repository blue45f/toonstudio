#![forbid(unsafe_code)]
//! 순수 안전 Rust RFC 8017 RS256 서명·검증, DER PKCS#8/PKCS#1 PEM 파서 및 RFC 7518 JWK 직렬화.

use serde_json::{json, Value};

use crate::crypto::{base64url_encode, constant_time_eq, sha256};
use crate::realtime::ws::handshake::sha1_digest;

use super::rsa_bigint::BigUint;

const MIN_MODULUS_BYTES: usize = 256;
const MIN_MODULUS_BITS: usize = 2048;
const MAX_MODULUS_BYTES: usize = 512;

/// RFC 8017 Section 9.2 SHA-256 DigestInfo DER 접두사 (19바이트, NULL 파라미터 포함).
const SHA256_DIGEST_INFO_PREFIX: [u8; 19] = [
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01,
    0x05, 0x00, 0x04, 0x20,
];

/// RFC 8017 Section 9.2 SHA-1 DigestInfo DER 접두사 (15바이트, NULL 파라미터 포함 — SAML rsa-sha1 호환).
const SHA1_DIGEST_INFO_PREFIX: [u8; 15] = [
    0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14,
];

/// PKCS#1 rsaEncryption OID (1.2.840.113549.1.1.1).
const OID_RSA_ENCRYPTION: [u8; 9] = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];

const PEM_BEGIN_PKCS8: &str = concat!("-----BEGIN ", "PRIVATE KEY-----");
const PEM_END_PKCS8: &str = concat!("-----END ", "PRIVATE KEY-----");
const PEM_BEGIN_PKCS1: &str = concat!("-----BEGIN ", "RSA PRIVATE KEY-----");
const PEM_END_PKCS1: &str = concat!("-----END ", "RSA PRIVATE KEY-----");

#[derive(Debug, Clone)]
struct RsaCrtParams {
    p: BigUint,
    q: BigUint,
    dp: BigUint,
    dq: BigUint,
    qinv: BigUint,
}

#[derive(Debug, Clone)]
pub(crate) struct RsaPrivateKey {
    n: BigUint,
    e: BigUint,
    d: BigUint,
    modulus_len_bytes: usize,
    crt: Option<RsaCrtParams>,
}

impl RsaPrivateKey {
    pub(crate) fn private_exp(&self, m: &BigUint) -> BigUint {
        if let Some(ref crt) = self.crt {
            let m1 = m.rem(&crt.p).pow_mod(&crt.dp, &crt.p);
            let m2 = m.rem(&crt.q).pow_mod(&crt.dq, &crt.q);
            let m2_mod_p = m2.rem(&crt.p);
            let diff = if m1 >= m2_mod_p {
                m1.sub(&m2_mod_p)
            } else {
                m1.add(&crt.p).sub(&m2_mod_p)
            };
            let h = crt.qinv.mul(&diff).rem(&crt.p);
            m2.add(&h.mul(&crt.q))
        } else {
            m.pow_mod(&self.d, &self.n)
        }
    }

    #[cfg(test)]
    pub(crate) fn without_crt(&self) -> Self {
        let mut cloned = self.clone();
        cloned.crt = None;
        cloned
    }

    pub(crate) fn modulus_len(&self) -> usize {
        self.modulus_len_bytes
    }

    pub(crate) fn public_n_e(&self) -> (Vec<u8>, Vec<u8>) {
        (self.n.to_be_bytes_min(), self.e.to_be_bytes_min())
    }
}

/// Base64 인코딩된 PEM 또는 원본 PKCS#8 / PKCS#1 PEM 문자열에서 RSA 개인키를 파싱한다.
pub(crate) fn parse_rsa_private_key_pem(pem_or_b64: &str) -> Result<RsaPrivateKey, String> {
    let trimmed = pem_or_b64.trim();
    if trimmed.is_empty() {
        return Err("LTI 도구 키가 비어 있어요.".into());
    }
    let pem_owned;
    let pem = if trimmed.contains("-----BEGIN ") {
        trimmed
    } else {
        let decoded = decode_base64_relaxed(trimmed)
            .ok_or_else(|| "LTI 도구 키 base64 형식이 올바르지 않아요.".to_string())?;
        pem_owned = String::from_utf8(decoded)
            .map_err(|_| "LTI 도구 키 UTF-8 형식이 올바르지 않아요.".to_string())?;
        if !pem_owned.contains("PRIVATE KEY") {
            return Err("LTI 도구 키 PEM 헤더가 없어요.".into());
        }
        pem_owned.as_str()
    };

    if let Some(der) = extract_pem_block(pem, PEM_BEGIN_PKCS8, PEM_END_PKCS8)? {
        return parse_pkcs8_rsa_der(&der);
    }
    if let Some(der) = extract_pem_block(pem, PEM_BEGIN_PKCS1, PEM_END_PKCS1)? {
        return parse_pkcs1_rsa_der(&der);
    }
    Err("지원하는 PKCS#8 또는 PKCS#1 RSA 개인키 PEM이 아니에요.".into())
}

fn extract_pem_block(pem: &str, begin: &str, end: &str) -> Result<Option<Vec<u8>>, String> {
    let Some(start_idx) = pem.find(begin) else {
        return Ok(None);
    };
    let after_begin = &pem[start_idx + begin.len()..];
    let Some(end_idx) = after_begin.find(end) else {
        return Err("PEM 종료 헤더를 찾지 못했어요.".into());
    };
    let body = &after_begin[..end_idx];
    let der = decode_base64_relaxed(body)
        .ok_or_else(|| "PEM 본문 base64 디코딩에 실패했어요.".to_string())?;
    Ok(Some(der))
}

fn decode_base64_relaxed(raw: &str) -> Option<Vec<u8>> {
    let compact: Vec<u8> = raw.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if compact.is_empty() || compact.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity((compact.len() * 3) / 4);
    let mut i = 0;
    let mut seen_pad = false;
    while i < compact.len() {
        if seen_pad {
            return None;
        }
        let rem = compact.len() - i;
        let b0 = b64_val(compact[i])?;
        let b1 = b64_val(*compact.get(i + 1)?)?;
        out.push((b0 << 2) | (b1 >> 4));
        if rem > 2 {
            let c2 = compact[i + 2];
            if c2 == b'=' {
                if rem != 4 || compact[i + 3] != b'=' {
                    return None;
                }
                seen_pad = true;
            } else {
                let b2 = b64_val(c2)?;
                out.push(((b1 & 0x0f) << 4) | (b2 >> 2));
                if rem > 3 {
                    let c3 = compact[i + 3];
                    if c3 == b'=' {
                        if rem != 4 {
                            return None;
                        }
                        seen_pad = true;
                    } else {
                        let b3 = b64_val(c3)?;
                        out.push(((b2 & 0x03) << 6) | b3);
                    }
                }
            }
        }
        i += 4;
    }
    Some(out)
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

struct DerReader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> DerReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn is_empty(&self) -> bool {
        self.pos >= self.data.len()
    }

    fn read_tlv(&mut self, expected_tag: u8) -> Result<&'a [u8], String> {
        let tag = *self
            .data
            .get(self.pos)
            .ok_or_else(|| "DER 데이터가 잘렸어요.".to_string())?;
        if tag != expected_tag {
            return Err(format!(
                "DER 태그 불일치(기대 0x{expected_tag:02x}, 실제 0x{tag:02x})."
            ));
        }
        self.pos += 1;
        let len_byte = *self
            .data
            .get(self.pos)
            .ok_or_else(|| "DER 길이 바이트가 없어요.".to_string())?;
        self.pos += 1;
        let len = if len_byte < 0x80 {
            len_byte as usize
        } else {
            let count = (len_byte & 0x7f) as usize;
            if count == 0 || count > 4 {
                return Err("지원하지 않는 DER 길이 인코딩이에요.".into());
            }
            let len_bytes = self
                .data
                .get(self.pos..self.pos + count)
                .ok_or_else(|| "DER 길이 바이트가 잘렸어요.".to_string())?;
            if len_bytes[0] == 0 {
                return Err("비정규 DER 길이 인코딩이에요.".into());
            }
            self.pos += count;
            let mut val = 0_usize;
            for &b in len_bytes {
                val = (val << 8) | (b as usize);
            }
            if val < 0x80 {
                return Err("비정규 DER 길이 인코딩이에요.".into());
            }
            val
        };
        let end = self
            .pos
            .checked_add(len)
            .ok_or_else(|| "DER 길이 오버플로예요.".to_string())?;
        let slice = self
            .data
            .get(self.pos..end)
            .ok_or_else(|| "DER 본문이 잘렸어요.".to_string())?;
        self.pos = end;
        Ok(slice)
    }

    fn read_sequence(&mut self) -> Result<DerReader<'a>, String> {
        Ok(DerReader::new(self.read_tlv(0x30)?))
    }

    fn read_uint_bytes(&mut self) -> Result<&'a [u8], String> {
        let raw = self.read_tlv(0x02)?;
        if raw.is_empty() || (raw[0] & 0x80) != 0 {
            return Err("유효한 무부호 DER 정수가 아니에요.".into());
        }
        if raw.len() > 1 && raw[0] == 0x00 {
            if (raw[1] & 0x80) == 0 {
                return Err("비정규 DER 정수 인코딩이에요.".into());
            }
            return Ok(&raw[1..]);
        }
        Ok(raw)
    }
}

fn parse_pkcs8_rsa_der(der: &[u8]) -> Result<RsaPrivateKey, String> {
    let mut top = DerReader::new(der);
    let mut seq = top.read_sequence()?;
    if !top.is_empty() {
        return Err("PKCS#8 뒤에 불필요한 데이터가 있어요.".into());
    }
    let version = seq.read_uint_bytes()?;
    if version != [0] && version != [1] {
        return Err("지원하지 않는 PKCS#8 버전이에요.".into());
    }
    let mut alg_seq = seq.read_sequence()?;
    let oid = alg_seq.read_tlv(0x06)?;
    if oid != OID_RSA_ENCRYPTION {
        return Err("RSA 개인키가 아니에요.".into());
    }
    if !alg_seq.is_empty() {
        let null_param = alg_seq.read_tlv(0x05)?;
        if !null_param.is_empty() || !alg_seq.is_empty() {
            return Err("RSA 알고리즘 파라미터가 올바르지 않아요.".into());
        }
    }
    let pkcs1_der = seq.read_tlv(0x04)?;
    parse_pkcs1_rsa_der(pkcs1_der)
}

fn parse_pkcs1_rsa_der(der: &[u8]) -> Result<RsaPrivateKey, String> {
    let mut top = DerReader::new(der);
    let mut seq = top.read_sequence()?;
    if !top.is_empty() {
        return Err("PKCS#1 뒤에 불필요한 데이터가 있어요.".into());
    }
    let version = seq.read_uint_bytes()?;
    if version != [0] {
        return Err("two-prime RSA 개인키만 지원해요.".into());
    }
    let n_bytes = seq.read_uint_bytes()?;
    let e_bytes = seq.read_uint_bytes()?;
    let d_bytes = seq.read_uint_bytes()?;
    let p_bytes = seq.read_uint_bytes()?;
    let q_bytes = seq.read_uint_bytes()?;
    let dp_bytes = seq.read_uint_bytes()?;
    let dq_bytes = seq.read_uint_bytes()?;
    let qinv_bytes = seq.read_uint_bytes()?;

    let n = BigUint::from_be_bytes(n_bytes);
    let e = BigUint::from_be_bytes(e_bytes);
    let d = BigUint::from_be_bytes(d_bytes);
    let modulus_len_bytes = n.to_be_bytes_min().len();
    if !(MIN_MODULUS_BYTES..=MAX_MODULUS_BYTES).contains(&modulus_len_bytes)
        || n.bit_len() < MIN_MODULUS_BITS
        || !n.is_odd()
    {
        return Err("RSA 모듈러스 크기가 올바르지 않아요.".into());
    }
    if e < BigUint::from_u64(3) || !e.is_odd() || e >= n {
        return Err("RSA 공개 지수가 올바르지 않아요.".into());
    }
    if d.is_zero() || d >= n {
        return Err("RSA 개인 지수가 올바르지 않아요.".into());
    }

    let p = BigUint::from_be_bytes(p_bytes);
    let q = BigUint::from_be_bytes(q_bytes);
    let dp = BigUint::from_be_bytes(dp_bytes);
    let dq = BigUint::from_be_bytes(dq_bytes);
    let qinv = BigUint::from_be_bytes(qinv_bytes);
    let one = BigUint::one();
    let crt_valid = p > one
        && q > one
        && p.is_odd()
        && q.is_odd()
        && !dp.is_zero()
        && !dq.is_zero()
        && qinv < p
        && p.mul(&q) == n
        && q.mul(&qinv).rem(&p) == one;
    let crt = crt_valid.then_some(RsaCrtParams { p, q, dp, dq, qinv });

    Ok(RsaPrivateKey {
        n,
        e,
        d,
        modulus_len_bytes,
        crt,
    })
}

/// RFC 7518 규칙에 따라 선행 0 바이트를 제거한 RSA 공개 JWK를 생성한다.
pub(crate) fn rsa_public_jwk(key: &RsaPrivateKey, kid: &str) -> Value {
    let n_be = key.n.to_be_bytes_min();
    let e_be = key.e.to_be_bytes_min();
    json!({
        "kty": "RSA",
        "n": base64url_encode(&n_be),
        "e": base64url_encode(&e_be),
        "kid": kid,
        "alg": "RS256",
        "use": "sig",
    })
}

fn build_emsa_pkcs1_v15(prefix: &[u8], digest: &[u8], em_len: usize) -> Result<Vec<u8>, String> {
    let t_len = prefix.len() + digest.len();
    if em_len < t_len + 11 {
        return Err("모듈러스 길이가 EMSA-PKCS1-v1_5 패딩에 부족해요.".into());
    }
    let ps_len = em_len - t_len - 3;
    let mut em = Vec::with_capacity(em_len);
    em.push(0x00);
    em.push(0x01);
    em.resize(2 + ps_len, 0xff);
    em.push(0x00);
    em.extend_from_slice(prefix);
    em.extend_from_slice(digest);
    Ok(em)
}

fn rsa_verify_with_digest(
    n_be: &[u8],
    e_be: &[u8],
    prefix: &[u8],
    digest: &[u8],
    signature: &[u8],
) -> bool {
    if !(MIN_MODULUS_BYTES..=MAX_MODULUS_BYTES).contains(&n_be.len()) || n_be[0] == 0 {
        return false;
    }
    if e_be.is_empty() || e_be[0] == 0 || e_be.len() > n_be.len() {
        return false;
    }
    if signature.len() != n_be.len() {
        return false;
    }
    let n = BigUint::from_be_bytes(n_be);
    let e = BigUint::from_be_bytes(e_be);
    if n.bit_len() < MIN_MODULUS_BITS
        || !n.is_odd()
        || !e.is_odd()
        || e < BigUint::from_u64(3)
        || e >= n
    {
        return false;
    }
    let s = BigUint::from_be_bytes(signature);
    if s >= n {
        return false;
    }
    let m = s.pow_mod(&e, &n);
    let Ok(actual_em) = m.to_be_bytes_padded(n_be.len()) else {
        return false;
    };
    let Ok(expected_em) = build_emsa_pkcs1_v15(prefix, digest, n_be.len()) else {
        return false;
    };
    constant_time_eq(&actual_em, &expected_em)
}

/// RFC 8017 RSASSA-PKCS1-v1_5 SHA-256 서명 생성.
pub(crate) fn rs256_sign(key: &RsaPrivateKey, signing_input: &[u8]) -> Result<Vec<u8>, String> {
    let digest = sha256(signing_input);
    let em = build_emsa_pkcs1_v15(&SHA256_DIGEST_INFO_PREFIX, &digest, key.modulus_len_bytes)?;
    let m = BigUint::from_be_bytes(&em);
    let s = key.private_exp(&m);
    s.to_be_bytes_padded(key.modulus_len_bytes)
}

/// RFC 8017 RSASSA-PKCS1-v1_5 SHA-1 서명 생성(SAML rsa-sha1 AuthnRequest 호환).
pub(crate) fn rs1_sign(key: &RsaPrivateKey, signing_input: &[u8]) -> Result<Vec<u8>, String> {
    let digest = sha1_digest(signing_input);
    let em = build_emsa_pkcs1_v15(&SHA1_DIGEST_INFO_PREFIX, &digest, key.modulus_len_bytes)?;
    let m = BigUint::from_be_bytes(&em);
    let s = key.private_exp(&m);
    s.to_be_bytes_padded(key.modulus_len_bytes)
}

/// RFC 8017 RSASSA-PKCS1-v1_5 SHA-256 서명 검증(상수 시간 비교, 비정규/약한 키·짧은 패딩 거부).
pub(crate) fn rs256_verify(n_be: &[u8], e_be: &[u8], signing_input: &[u8], signature: &[u8]) -> bool {
    let digest = sha256(signing_input);
    rsa_verify_with_digest(n_be, e_be, &SHA256_DIGEST_INFO_PREFIX, &digest, signature)
}

/// RFC 8017 RSASSA-PKCS1-v1_5 SHA-1 서명 검증(SAML rsa-sha1 호환).
pub(crate) fn rs1_verify(n_be: &[u8], e_be: &[u8], signing_input: &[u8], signature: &[u8]) -> bool {
    let digest = sha1_digest(signing_input);
    rsa_verify_with_digest(n_be, e_be, &SHA1_DIGEST_INFO_PREFIX, &digest, signature)
}
