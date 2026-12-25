#![forbid(unsafe_code)]
//! 순수 Rust 암호화·체크섬 유틸리티 (IEEE CRC32, SHA-256, HMAC-SHA256, PBKDF2-SHA256, AWS SigV4 R2).

use crate::storage_traits::ToonDbError;

const fn build_crc32_slice8_tables() -> [[u32; 256]; 8] {
    let mut tables = [[0u32; 256]; 8];
    let mut idx = 0usize;
    while idx < 256 {
        let mut crc = idx as u32;
        let mut bit = 0;
        while bit < 8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
            bit += 1;
        }
        tables[0][idx] = crc;
        idx += 1;
    }
    let mut t = 1usize;
    while t < 8 {
        let mut i = 0usize;
        while i < 256 {
            let prev = tables[t - 1][i];
            tables[t][i] = (prev >> 8) ^ tables[0][(prev & 0xFF) as usize];
            i += 1;
        }
        t += 1;
    }
    tables
}

const CRC32_SLICE8: [[u32; 256]; 8] = build_crc32_slice8_tables();

#[inline]
pub fn crc32_update(mut state: u32, data: &[u8]) -> u32 {
    let (chunks, remainder) = data.as_chunks::<8>();
    for chunk in chunks {
        let lo = state ^ u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        let hi = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        state = CRC32_SLICE8[7][(lo & 0xFF) as usize]
            ^ CRC32_SLICE8[6][((lo >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[5][((lo >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[4][((lo >> 24) & 0xFF) as usize]
            ^ CRC32_SLICE8[3][(hi & 0xFF) as usize]
            ^ CRC32_SLICE8[2][((hi >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[1][((hi >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[0][((hi >> 24) & 0xFF) as usize];
    }
    for &b in remainder {
        let idx = ((state ^ u32::from(b)) & 0xFF) as usize;
        state = (state >> 8) ^ CRC32_SLICE8[0][idx];
    }
    state
}

#[inline]
pub fn crc32_ieee(data: &[u8]) -> u32 {
    !crc32_update(0xFFFF_FFFF, data)
}

pub fn bytes_to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0F) as usize] as char);
    }
    out
}

pub fn hex_to_bytes(hex: &str) -> Result<Vec<u8>, ToonDbError> {
    if !hex.len().is_multiple_of(2) {
        return Err(ToonDbError::Serialization(
            "16진수 문자열 길이가 홀수입니다".into(),
        ));
    }
    let bytes = hex.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.as_chunks::<2>().0 {
        let hi = decode_hex_nibble(pair[0])?;
        let lo = decode_hex_nibble(pair[1])?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}
fn decode_hex_nibble(byte: u8) -> Result<u8, ToonDbError> {
    match byte {
        b'0'..=b'9' => Ok(byte - b'0'),
        b'a'..=b'f' => Ok(byte - b'a' + 10),
        b'A'..=b'F' => Ok(byte - b'A' + 10),
        _ => Err(ToonDbError::Serialization(format!(
            "유효하지 않은 16진수 문자: 0x{byte:02x}"
        ))),
    }
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= core::hint::black_box(x ^ y);
    }
    core::hint::black_box(diff) == 0
}

const SHA256_K: [u32; 64] = [
    0x428a_2f98,
    0x7137_4491,
    0xb5c0_fbcf,
    0xe9b5_dba5,
    0x3956_c25b,
    0x59f1_11f1,
    0x923f_82a4,
    0xab1c_5ed5,
    0xd807_aa98,
    0x1283_5b01,
    0x2431_85be,
    0x550c_7dc3,
    0x72be_5d74,
    0x80de_b1fe,
    0x9bdc_06a7,
    0xc19b_f174,
    0xe49b_69c1,
    0xefbe_4786,
    0x0fc1_9dc6,
    0x240c_a1cc,
    0x2de9_2c6f,
    0x4a74_84aa,
    0x5cb0_a9dc,
    0x76f9_88da,
    0x983e_5152,
    0xa831_c66d,
    0xb003_27c8,
    0xbf59_7fc7,
    0xc6e0_0bf3,
    0xd5a7_9147,
    0x06ca_6351,
    0x1429_2967,
    0x27b7_0a85,
    0x2e1b_2138,
    0x4d2c_6dfc,
    0x5338_0d13,
    0x650a_7354,
    0x766a_0abb,
    0x81c2_c92e,
    0x9272_2c85,
    0xa2bf_e8a1,
    0xa81a_664b,
    0xc24b_8b70,
    0xc76c_51a3,
    0xd192_e819,
    0xd699_0624,
    0xf40e_3585,
    0x106a_a070,
    0x19a4_c116,
    0x1e37_6c08,
    0x2748_774c,
    0x34b0_bcb5,
    0x391c_0cb3,
    0x4ed8_aa4a,
    0x5b9c_ca4f,
    0x682e_6ff3,
    0x748f_82ee,
    0x78a5_636f,
    0x84c8_7814,
    0x8cc7_0208,
    0x90be_fffa,
    0xa450_6ceb,
    0xbef9_a3f7,
    0xc671_78f2,
];
const SHA256_INIT: [u32; 8] = [
    0x6a09_e667,
    0xbb67_ae85,
    0x3c6e_f372,
    0xa54f_f53a,
    0x510e_527f,
    0x9b05_688c,
    0x1f83_d9ab,
    0x5be0_cd19,
];

#[derive(Debug, Clone)]
pub struct Sha256 {
    state: [u32; 8],
    buffer: [u8; 64],
    buf_len: usize,
    total_bytes: u64,
}

impl Default for Sha256 {
    fn default() -> Self {
        Self::new()
    }
}

impl Sha256 {
    pub fn new() -> Self {
        Self {
            state: SHA256_INIT,
            buffer: [0u8; 64],
            buf_len: 0,
            total_bytes: 0,
        }
    }

    pub fn update(&mut self, data: &[u8]) {
        self.total_bytes = self.total_bytes.saturating_add(data.len() as u64);
        let mut offset = 0usize;
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buffer[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            offset += take;
            if self.buf_len == 64 {
                let block = self.buffer;
                sha256_compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while offset + 64 <= data.len() {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[offset..offset + 64]);
            sha256_compress(&mut self.state, &block);
            offset += 64;
        }
        if offset < data.len() {
            let rem = data.len() - offset;
            self.buffer[..rem].copy_from_slice(&data[offset..]);
            self.buf_len = rem;
        }
    }
    pub fn finalize(mut self) -> [u8; 32] {
        let bit_len = self.total_bytes.wrapping_mul(8);
        self.update(&[0x80]);
        if self.buf_len > 56 {
            self.buffer[self.buf_len..64].fill(0);
            let block = self.buffer;
            sha256_compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buffer[self.buf_len..56].fill(0);
        self.buffer[56..64].copy_from_slice(&bit_len.to_be_bytes());
        let block = self.buffer;
        sha256_compress(&mut self.state, &block);

        let mut out = [0u8; 32];
        for (i, word) in self.state.iter().enumerate() {
            out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }
}
fn sha256_compress(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut w = [0u32; 64];
    for (i, slot) in w.iter_mut().enumerate().take(16) {
        let base = i * 4;
        *slot = u32::from_be_bytes([
            block[base],
            block[base + 1],
            block[base + 2],
            block[base + 3],
        ]);
    }
    for i in 16..64 {
        let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
        let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16]
            .wrapping_add(s0)
            .wrapping_add(w[i - 7])
            .wrapping_add(s1);
    }
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
    for i in 0..64 {
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = (e & f) ^ ((!e) & g);
        let temp1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(SHA256_K[i])
            .wrapping_add(w[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) ^ (a & c) ^ (b & c);
        let temp2 = s0.wrapping_add(maj);
        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(temp1);
        d = c;
        c = b;
        b = a;
        a = temp1.wrapping_add(temp2);
    }
    let delta = [a, b, c, d, e, f, g, h];
    for (dst, add) in state.iter_mut().zip(delta) {
        *dst = dst.wrapping_add(add);
    }
}
pub fn sha256(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize()
}

pub fn sha256_hex(data: &[u8]) -> String {
    bytes_to_hex(&sha256(data))
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = sha256(key);
        key_block[..32].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5Cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }
    let mut inner = Sha256::new();
    inner.update(&ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(&opad);
    outer.update(&inner_hash);
    outer.finalize()
}

pub fn hmac_sha256_hex(key: &[u8], data: &[u8]) -> String {
    bytes_to_hex(&hmac_sha256(key, data))
}
pub fn pbkdf2_hmac_sha256(
    password: &[u8],
    salt: &[u8],
    iterations: u32,
    dk_len: usize,
) -> Result<Vec<u8>, ToonDbError> {
    if iterations == 0 || dk_len == 0 {
        return Err(ToonDbError::ConstraintViolation(
            "PBKDF2 반복 횟수와 키 길이는 1 이상이어야 합니다".into(),
        ));
    }
    let blocks = dk_len.div_ceil(32);
    let mut derived = Vec::with_capacity(blocks * 32);
    for block_idx in 1..=blocks {
        let mut init = Vec::with_capacity(salt.len() + 4);
        init.extend_from_slice(salt);
        init.extend_from_slice(&(block_idx as u32).to_be_bytes());
        let mut u = hmac_sha256(password, &init);
        let mut t = u;
        for _ in 1..iterations {
            u = hmac_sha256(password, &u);
            for (dst, &src) in t.iter_mut().zip(u.iter()) {
                *dst ^= src;
            }
        }
        derived.extend_from_slice(&t);
    }
    derived.truncate(dk_len);
    Ok(derived)
}
pub fn hash_password_pbkdf2(
    password: &str,
    salt: &[u8],
    iterations: u32,
) -> Result<String, ToonDbError> {
    if password.is_empty() || salt.is_empty() {
        return Err(ToonDbError::ConstraintViolation(
            "비밀번호와 솔트는 비어 있을 수 없습니다".into(),
        ));
    }
    let dk = pbkdf2_hmac_sha256(password.as_bytes(), salt, iterations, 32)?;
    Ok(format!(
        "pbkdf2_sha256${iterations}${}${}",
        bytes_to_hex(salt),
        bytes_to_hex(&dk)
    ))
}

pub fn verify_password_pbkdf2(password: &str, stored_hash: &str) -> Result<bool, ToonDbError> {
    let mut parts = stored_hash.split('$');
    let Some(alg) = parts.next() else {
        return Ok(false);
    };
    let Some(iter_raw) = parts.next() else {
        return Ok(false);
    };
    let Some(salt_hex) = parts.next() else {
        return Ok(false);
    };
    let Some(hash_hex) = parts.next() else {
        return Ok(false);
    };
    if parts.next().is_some() || alg != "pbkdf2_sha256" {
        return Ok(false);
    }
    let Ok(iterations) = iter_raw.parse::<u32>() else {
        return Ok(false);
    };
    if iterations == 0 {
        return Ok(false);
    }
    let salt = hex_to_bytes(salt_hex)?;
    let expected = hex_to_bytes(hash_hex)?;
    let actual = pbkdf2_hmac_sha256(password.as_bytes(), &salt, iterations, expected.len())?;
    Ok(constant_time_eq(&actual, &expected))
}
/// AWS SigV4 (Cloudflare R2 S3 호환) 서명 입력 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct SigV4Request<'a> {
    pub method: &'a str,
    pub host: &'a str,
    pub canonical_uri: &'a str,
    pub canonical_query: &'a str,
    pub region: &'a str,
    pub service: &'a str,
    pub amz_date: &'a str,
    pub payload_sha256_hex: &'a str,
    pub access_key_id: &'a str,
    pub secret_access_key: &'a str,
}

/// AWS SigV4 서명 완료 HTTP 헤더 묶음.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SigV4SignedHeaders {
    pub authorization: String,
    pub x_amz_date: String,
    pub x_amz_content_sha256: String,
    pub host: String,
    pub canonical_request_sha256: String,
}

pub fn sign_r2_sigv4(req: &SigV4Request<'_>) -> Result<SigV4SignedHeaders, ToonDbError> {
    if req.amz_date.len() < 8 {
        return Err(ToonDbError::ConstraintViolation(
            "amz_date는 YYYYMMDDTHHMMSSZ 형식이어야 합니다".into(),
        ));
    }
    let date_stamp = &req.amz_date[..8];
    let scope = format!("{date_stamp}/{}/{}/aws4_request", req.region, req.service);
    let canonical_headers = format!(
        "host:{}\nx-amz-content-sha256:{}\nx-amz-date:{}\n",
        req.host.trim(),
        req.payload_sha256_hex.trim(),
        req.amz_date.trim()
    );
    let signed_headers = "host;x-amz-content-sha256;x-amz-date";
    let canonical_req = format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        req.method,
        req.canonical_uri,
        req.canonical_query,
        canonical_headers,
        signed_headers,
        req.payload_sha256_hex
    );
    let canonical_request_sha256 = sha256_hex(canonical_req.as_bytes());
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{}\n{}\n{}",
        req.amz_date, scope, canonical_request_sha256
    );
    let k_secret = format!("AWS4{}", req.secret_access_key);
    let k_date = hmac_sha256(k_secret.as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, req.region.as_bytes());
    let k_service = hmac_sha256(&k_region, req.service.as_bytes());
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let signature = hmac_sha256_hex(&k_signing, string_to_sign.as_bytes());
    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={}/{}, SignedHeaders={}, Signature={}",
        req.access_key_id, scope, signed_headers, signature
    );
    Ok(SigV4SignedHeaders {
        authorization,
        x_amz_date: req.amz_date.to_string(),
        x_amz_content_sha256: req.payload_sha256_hex.to_string(),
        host: req.host.to_string(),
        canonical_request_sha256,
    })
}

/// 추가 헤더(`if-none-match`, `if-match`, `content-type` 등)를 포함한 SigV4 서명 결과.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SigV4HeaderBundle {
    pub authorization: String,
    pub signed_headers: String,
    pub canonical_request_sha256: String,
    pub headers: Vec<(String, String)>,
}

pub fn sign_r2_sigv4_headers(
    req: &SigV4Request<'_>,
    extra_headers: &[(&str, &str)],
) -> Result<SigV4HeaderBundle, ToonDbError> {
    use std::collections::BTreeMap;

    if req.amz_date.len() < 8 {
        return Err(ToonDbError::ConstraintViolation(
            "amz_date는 YYYYMMDDTHHMMSSZ 형식이어야 합니다".into(),
        ));
    }
    let mut hdr_map: BTreeMap<String, String> = BTreeMap::new();
    hdr_map.insert("host".into(), req.host.trim().to_string());
    hdr_map.insert(
        "x-amz-content-sha256".into(),
        req.payload_sha256_hex.trim().to_string(),
    );
    hdr_map.insert("x-amz-date".into(), req.amz_date.trim().to_string());
    for (raw_name, raw_val) in extra_headers {
        let name = raw_name.trim().to_ascii_lowercase();
        let val = raw_val.trim();
        if name.is_empty() || name.contains(['\r', '\n', ':']) || val.contains(['\r', '\n']) {
            return Err(ToonDbError::ConstraintViolation(
                "SigV4 서명 헤더에 유효하지 않은 문자가 포함되어 있습니다".into(),
            ));
        }
        hdr_map.insert(name, val.to_string());
    }
    let mut canonical_headers = String::new();
    let mut signed_names = Vec::with_capacity(hdr_map.len());
    for (k, v) in &hdr_map {
        canonical_headers.push_str(k);
        canonical_headers.push(':');
        canonical_headers.push_str(v);
        canonical_headers.push('\n');
        signed_names.push(k.as_str());
    }
    let signed_headers = signed_names.join(";");
    let canonical_req = format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        req.method,
        req.canonical_uri,
        req.canonical_query,
        canonical_headers,
        signed_headers,
        req.payload_sha256_hex
    );
    let canonical_request_sha256 = sha256_hex(canonical_req.as_bytes());
    let date_stamp = &req.amz_date[..8];
    let scope = format!("{date_stamp}/{}/{}/aws4_request", req.region, req.service);
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{}\n{}\n{}",
        req.amz_date, scope, canonical_request_sha256
    );
    let k_secret = format!("AWS4{}", req.secret_access_key);
    let k_date = hmac_sha256(k_secret.as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, req.region.as_bytes());
    let k_service = hmac_sha256(&k_region, req.service.as_bytes());
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let signature = hmac_sha256_hex(&k_signing, string_to_sign.as_bytes());
    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={}/{}, SignedHeaders={}, Signature={}",
        req.access_key_id, scope, signed_headers, signature
    );
    let mut out_headers: Vec<(String, String)> = hdr_map.into_iter().collect();
    out_headers.push(("authorization".into(), authorization.clone()));
    Ok(SigV4HeaderBundle {
        authorization,
        signed_headers,
        canonical_request_sha256,
        headers: out_headers,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn random_test_bytes(len: usize) -> Vec<u8> {
        let mut out = Vec::with_capacity(len);
        let state = RandomState::new();
        while out.len() < len {
            let mut hasher = state.build_hasher();
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default();
            hasher.write_u128(nanos);
            hasher.write_usize(out.len());
            out.extend_from_slice(&hasher.finish().to_le_bytes());
        }
        out.truncate(len);
        out
    }

    #[test]
    fn crc32_ieee_matches_standard_vector() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn crc32_slice8_matches_naive_one_byte_reference_across_lengths() {
        fn naive_crc32_update(mut state: u32, data: &[u8]) -> u32 {
            for &b in data {
                let idx = ((state ^ u32::from(b)) & 0xFF) as usize;
                state = (state >> 8) ^ CRC32_SLICE8[0][idx];
            }
            state
        }
        let pattern: Vec<u8> = (0..4096usize)
            .map(|i| ((i.wrapping_mul(131) ^ (i >> 3) ^ 0x5A) & 0xFF) as u8)
            .collect();
        for len in (0..=64).chain([65, 127, 128, 255, 513, 4096]) {
            let slice = &pattern[..len];
            let expected = !naive_crc32_update(0xFFFF_FFFF, slice);
            assert_eq!(crc32_ieee(slice), expected, "len={len}");
            if len >= 7 {
                let mid = len / 2;
                let s1 = crc32_update(0xFFFF_FFFF, &slice[..mid]);
                let s2 = crc32_update(s1, &slice[mid..]);
                assert_eq!(!s2, expected, "incremental len={len}");
            }
        }
    }

    #[test]
    fn sha256_matches_nist_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let long_msg = b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
        assert_eq!(
            sha256_hex(long_msg),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn hmac_sha256_matches_rfc4231_case1() {
        let key = [0x0bu8; 20];
        let data = b"Hi There";
        assert_eq!(
            hmac_sha256_hex(&key, data),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
    }

    #[test]
    fn pbkdf2_sha256_matches_rfc7914_and_verifies_password() {
        let rfc_pw = hex_to_bytes("70617373776f7264").unwrap();
        let rfc_salt = hex_to_bytes("73616c74").unwrap();
        let dk = pbkdf2_hmac_sha256(&rfc_pw, &rfc_salt, 2, 32).unwrap();
        assert_eq!(
            bytes_to_hex(&dk),
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
        let pw = bytes_to_hex(&random_test_bytes(16));
        let mut wrong_bytes = random_test_bytes(16);
        let mut wrong_pw = bytes_to_hex(&wrong_bytes);
        if wrong_pw == pw {
            wrong_bytes[0] ^= 0xff;
            wrong_pw = bytes_to_hex(&wrong_bytes);
        }
        let salt = random_test_bytes(8);
        let hashed = hash_password_pbkdf2(&pw, &salt, 50).unwrap();
        assert!(verify_password_pbkdf2(&pw, &hashed).unwrap());
        assert!(!verify_password_pbkdf2(&wrong_pw, &hashed).unwrap());
    }

    #[test]
    fn r2_sigv4_produces_valid_authorization_header() {
        let payload_sha = sha256_hex(b"snapshot-payload");
        let signed = sign_r2_sigv4(&SigV4Request {
            method: "PUT",
            host: "acct.r2.cloudflarestorage.com",
            canonical_uri: "/toonstudio/snap.tssnap",
            canonical_query: "",
            region: "auto",
            service: "s3",
            amz_date: "20261215T083000Z",
            payload_sha256_hex: &payload_sha,
            access_key_id: "AKIA_TEST",
            secret_access_key: "SECRET_TEST",
        })
        .unwrap();
        assert!(signed
            .authorization
            .starts_with("AWS4-HMAC-SHA256 Credential=AKIA_TEST/20261215/auto/s3/aws4_request,"));
        assert!(signed
            .authorization
            .contains("SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature="));
        assert_eq!(signed.x_amz_content_sha256, payload_sha);
    }
}
