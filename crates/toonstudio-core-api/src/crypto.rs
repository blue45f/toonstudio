//! 순수 안전 Rust 암호·서명·인코딩·시간 유틸리티 (외부 크레이트 무의존).

use std::cell::RefCell;
use std::fs::File;
use std::io::Read;
use std::time::{SystemTime, UNIX_EPOCH};

thread_local! {
    static URANDOM_FILE: RefCell<Option<File>> = const { RefCell::new(None) };
}

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const SHA256_IV: [u32; 8] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0_u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= std::hint::black_box(x ^ y);
    }
    std::hint::black_box(diff) == 0
}
#[derive(Clone)]
pub struct Sha256Hasher {
    state: [u32; 8],
    buf: [u8; 64],
    buf_len: usize,
    total_bits: u64,
}

impl Default for Sha256Hasher {
    fn default() -> Self {
        Self::new()
    }
}

impl Sha256Hasher {
    pub fn new() -> Self {
        Self {
            state: SHA256_IV,
            buf: [0_u8; 64],
            buf_len: 0,
            total_bits: 0,
        }
    }

    pub fn update(&mut self, data: &[u8]) {
        self.total_bits = self.total_bits.wrapping_add((data.len() as u64) * 8);
        let mut offset = 0;
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            offset += take;
            if self.buf_len == 64 {
                let block = self.buf;
                compress_block(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while offset + 64 <= data.len() {
            let block: [u8; 64] = data[offset..offset + 64].try_into().unwrap_or([0; 64]);
            compress_block(&mut self.state, &block);
            offset += 64;
        }
        if offset < data.len() {
            let rem = data.len() - offset;
            self.buf[..rem].copy_from_slice(&data[offset..]);
            self.buf_len = rem;
        }
    }
    pub fn finalize(mut self) -> [u8; 32] {
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buf[self.buf_len..64].fill(0);
            let block = self.buf;
            compress_block(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&self.total_bits.to_be_bytes());
        let block = self.buf;
        compress_block(&mut self.state, &block);

        let mut out = [0_u8; 32];
        for (i, word) in self.state.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }
}

fn compress_block(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut w = [0_u32; 64];
    for (i, chunk) in block.as_chunks::<4>().0.iter().enumerate() {
        w[i] = u32::from_be_bytes(*chunk);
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
        let t1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(SHA256_K[i])
            .wrapping_add(w[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) ^ (a & c) ^ (b & c);
        let t2 = s0.wrapping_add(maj);
        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(t1);
        d = c;
        c = b;
        b = a;
        a = t1.wrapping_add(t2);
    }
    let vals = [a, b, c, d, e, f, g, h];
    for (slot, delta) in state.iter_mut().zip(vals) {
        *slot = slot.wrapping_add(delta);
    }
}
pub fn sha256(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256Hasher::new();
    hasher.update(data);
    hasher.finalize()
}

const MD5_S: [u32; 64] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
    14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15,
    21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

#[rustfmt::skip]
const MD5_K: [u32; 64] = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

/// RFC 1321 MD5 (Naver 공식 연결 해제 웹훅 프로토콜 키 유도 호환 전용).
pub fn md5(data: &[u8]) -> [u8; 16] {
    let mut state = [0x6745_2301_u32, 0xefcd_ab89, 0x98ba_dcfe, 0x1032_5476];
    let mut padded = Vec::with_capacity((data.len() + 9).next_multiple_of(64));
    padded.extend_from_slice(data);
    padded.push(0x80);
    while padded.len() % 64 != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&((data.len() as u64).wrapping_mul(8)).to_le_bytes());

    for block in padded.as_chunks::<64>().0 {
        let mut m = [0_u32; 16];
        for (slot, chunk) in m.iter_mut().zip(block.as_chunks::<4>().0) {
            *slot = u32::from_le_bytes(*chunk);
        }
        let [mut a, mut b, mut c, mut d] = state;
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let acc = f
                .wrapping_add(a)
                .wrapping_add(MD5_K[i])
                .wrapping_add(m[g]);
            a = d;
            d = c;
            c = b;
            b = b.wrapping_add(acc.rotate_left(MD5_S[i]));
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
    }
    let mut out = [0_u8; 16];
    for (i, word) in state.iter().enumerate() {
        out[i * 4..(i + 1) * 4].copy_from_slice(&word.to_le_bytes());
    }
    out
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex_encode(&sha256(data))
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_block = [0_u8; 64];
    if key.len() > 64 {
        let hashed = sha256(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36_u8; 64];
    let mut opad = [0x5c_u8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }
    let mut inner = Sha256Hasher::new();
    inner.update(&ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256Hasher::new();
    outer.update(&opad);
    outer.update(&inner_hash);
    outer.finalize()
}
pub fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32, dk_len: usize) -> Vec<u8> {
    let mut k_block = [0_u8; 64];
    if password.len() > 64 {
        let hashed = sha256(password);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..password.len()].copy_from_slice(password);
    }
    let mut ipad = [0x36_u8; 64];
    let mut opad = [0x5c_u8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }
    let mut ipad_state = Sha256Hasher::new();
    ipad_state.update(&ipad);
    let mut opad_state = Sha256Hasher::new();
    opad_state.update(&opad);

    let blocks = dk_len.div_ceil(32);
    let mut out = Vec::with_capacity(blocks * 32);
    for block_idx in 1..=(blocks as u32) {
        let mut inner = ipad_state.clone();
        inner.update(salt);
        inner.update(&block_idx.to_be_bytes());
        let inner_hash = inner.finalize();
        let mut outer = opad_state.clone();
        outer.update(&inner_hash);
        let mut u = outer.finalize();
        let mut t = u;
        for _ in 1..iterations {
            let mut in_h = ipad_state.clone();
            in_h.update(&u);
            let h1 = in_h.finalize();
            let mut out_h = opad_state.clone();
            out_h.update(&h1);
            u = out_h.finalize();
            for (acc, &x) in t.iter_mut().zip(u.iter()) {
                *acc ^= x;
            }
        }
        out.extend_from_slice(&t);
    }
    out.truncate(dk_len);
    out
}

pub const PBKDF2_DEFAULT_ITERATIONS: u32 = 100_000;
const PASSWORD_MIN_CHARS: usize = 15;
const PASSWORD_MAX_CHARS: usize = 128;
const PASSWORD_MAX_BYTES: usize = 1_024;
const COMMON_PASSWORDS: [&str; 6] = [
    "123456789012345",
    "1234567890123456",
    "passwordpassword",
    "password123456",
    "qwertyuiopasdfgh",
    "toonstudio123",
];
pub fn missing_password_policy_error() -> String {
    format!("비밀번호는 {PASSWORD_MIN_CHARS}자 이상이어야 해요.")
}

pub fn password_policy_error(password: &str) -> Option<String> {
    let chars = password.chars().count();
    if chars < PASSWORD_MIN_CHARS {
        return Some(missing_password_policy_error());
    }
    if chars > PASSWORD_MAX_CHARS || password.len() > PASSWORD_MAX_BYTES {
        return Some(format!(
            "비밀번호는 {PASSWORD_MAX_CHARS}자 이하로 입력해 주세요."
        ));
    }
    if password.contains('\0') {
        return Some("비밀번호에 사용할 수 없는 문자가 포함되어 있어요.".to_string());
    }
    let lowered = password.trim().to_ascii_lowercase();
    if COMMON_PASSWORDS.contains(&lowered.as_str()) {
        return Some("너무 자주 사용되는 비밀번호예요. 더 긴 문구를 사용해 주세요.".to_string());
    }
    None
}

pub fn is_password_verification_bounded(password: &str) -> bool {
    !password.is_empty()
        && password.chars().count() <= PASSWORD_MAX_CHARS
        && password.len() <= PASSWORD_MAX_BYTES
        && !password.contains('\0')
}

pub fn hash_password(password: &str) -> Result<String, &'static str> {
    if !is_password_verification_bounded(password) {
        return Err("password input is outside supported bounds");
    }
    let salt = random_bytes(16).map_err(|_| "entropy source unavailable")?;
    let derived = pbkdf2_hmac_sha256(password.as_bytes(), &salt, PBKDF2_DEFAULT_ITERATIONS, 32);
    Ok(format!(
        "pbkdf2$sha256${PBKDF2_DEFAULT_ITERATIONS}${}${}",
        base64url_encode(&salt),
        base64url_encode(&derived),
    ))
}
pub fn verify_password(password: &str, stored: Option<&str>) -> bool {
    let Some(encoded) = stored else {
        if let Ok(dummy_salt) = random_bytes(16) {
            let _ = pbkdf2_hmac_sha256(
                password.as_bytes(),
                &dummy_salt,
                PBKDF2_DEFAULT_ITERATIONS,
                32,
            );
        }
        return false;
    };
    let parts: Vec<&str> = encoded.split('$').collect();
    if parts.len() != 5 || parts[0] != "pbkdf2" || parts[1] != "sha256" {
        return false;
    }
    let Ok(iterations) = parts[2].parse::<u32>() else {
        return false;
    };
    if iterations == 0 || iterations > 600_000 {
        return false;
    }
    let (Some(salt), Some(expected)) = (base64url_decode(parts[3]), base64url_decode(parts[4]))
    else {
        return false;
    };
    if salt.len() < 16 || expected.len() != 32 {
        return false;
    }
    let actual = pbkdf2_hmac_sha256(password.as_bytes(), &salt, iterations, 32);
    constant_time_eq(&actual, &expected)
}
const B64URL_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = *chunk.get(1).unwrap_or(&0) as usize;
        let b2 = *chunk.get(2).unwrap_or(&0) as usize;
        out.push(B64URL_ALPHABET[b0 >> 2] as char);
        out.push(B64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        if chunk.len() > 1 {
            out.push(B64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] as char);
        }
        if chunk.len() > 2 {
            out.push(B64URL_ALPHABET[b2 & 0x3f] as char);
        }
    }
    out
}

pub(crate) fn base64_encode(input: &[u8]) -> String {
    let mut out = base64url_encode(input).replace('-', "+").replace('_', "/");
    while !out.len().is_multiple_of(4) {
        out.push('=')
    }
    out
}
pub fn base64url_decode(input: &str) -> Option<Vec<u8>> {
    if input.len() % 4 == 1 {
        return None;
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity((bytes.len() * 3) / 4);
    for chunk in bytes.chunks(4) {
        let v0 = b64val(chunk[0])?;
        let v1 = b64val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        match chunk.len() {
            2 => {
                // 정본 무패딩 base64url: 마지막 4개의 미사용 하위 비트는 반드시 0이어야 한다.
                if (v1 & 0x0f) != 0 {
                    return None;
                }
            }
            3 => {
                let v2 = b64val(chunk[2])?;
                // 정본 무패딩 base64url: 마지막 2개의 미사용 하위 비트는 반드시 0이어야 한다.
                if (v2 & 0x03) != 0 {
                    return None;
                }
                out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            }
            4 => {
                let v2 = b64val(chunk[2])?;
                let v3 = b64val(chunk[3])?;
                out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
                out.push(((v2 & 0x03) << 6) | v3);
            }
            _ => return None,
        }
    }
    Some(out)
}

fn b64val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}
fn with_urandom<T>(f: impl FnOnce(&mut File) -> std::io::Result<T>) -> std::io::Result<T> {
    URANDOM_FILE.with(|slot| {
        let mut guard = slot.borrow_mut();
        if guard.is_none() {
            *guard = Some(File::open("/dev/urandom")?);
        }
        let file = guard
            .as_mut()
            .ok_or_else(|| std::io::Error::other("/dev/urandom handle missing"))?;
        match f(file) {
            Ok(val) => Ok(val),
            Err(err) => {
                *guard = None;
                Err(err)
            }
        }
    })
}

pub fn random_bytes_into(dst: &mut [u8]) -> std::io::Result<()> {
    if dst.is_empty() {
        return Ok(());
    }
    with_urandom(|file| file.read_exact(dst))
}

pub fn random_bytes(len: usize) -> std::io::Result<Vec<u8>> {
    if len == 0 {
        return Ok(Vec::new());
    }
    with_urandom(|file| {
        let mut buf = Vec::with_capacity(len);
        let read = file.by_ref().take(len as u64).read_to_end(&mut buf)?;
        if read != len || buf.len() != len {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "failed to fill whole buffer",
            ));
        }
        Ok(buf)
    })
}

#[inline]
pub(crate) fn write_uuid_v4_bytes(out: &mut [u8; 36]) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut bytes = [0_u8; 16];
    if random_bytes_into(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        bytes = sha256(&nanos.to_le_bytes())[..16]
            .try_into()
            .unwrap_or([0; 16]);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let mut pos = 0;
    for (i, &b) in bytes.iter().enumerate() {
        if matches!(i, 4 | 6 | 8 | 10) {
            out[pos] = b'-';
            pos += 1;
        }
        out[pos] = HEX[(b >> 4) as usize];
        out[pos + 1] = HEX[(b & 0x0f) as usize];
        pos += 2;
    }
}

pub fn random_uuid_v4() -> String {
    let mut out = [0_u8; 36];
    write_uuid_v4_bytes(&mut out);
    // HEX와 '-'만 쓰므로 항상 유효한 ASCII UTF-8이다.
    String::from_utf8(out.to_vec()).unwrap_or_default()
}
pub fn unix_timestamp_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + (d as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}
pub fn format_iso8601_utc(ms: u64) -> String {
    let total_secs = (ms / 1000) as i64;
    let millis = ms % 1000;
    let days = total_secs.div_euclid(86_400);
    let rem = total_secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

pub fn utc_day_key(ms: u64) -> String {
    format_iso8601_utc(ms)[..10].to_string()
}

pub fn utc_month_key(ms: u64) -> String {
    format_iso8601_utc(ms)[..7].to_string()
}

pub fn next_utc_midnight_ms(ms: u64) -> u64 {
    const DAY_MS: u64 = 86_400_000;
    ((ms / DAY_MS) + 1) * DAY_MS
}

// 다음 달 같은 날짜로 옮기되, 그 날짜가 없는 달(1월 31일 → 2월)은 말일로 맞춘다.
// 현재 달 일수를 그대로 더하면 1월 31일이 3월 3일로 넘어가 2월 청구가 사라진다.
pub(crate) fn next_month_ms(ms: u64) -> u64 {
    const DAY_MS: u64 = 86_400_000;
    let (year, month, day) = civil_from_days((ms / DAY_MS) as i64);
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let (after_year, after_month) = if next_month == 12 {
        (next_year + 1, 1)
    } else {
        (next_year, next_month + 1)
    };
    let days_in_next_month =
        (days_from_civil(after_year, after_month, 1) - days_from_civil(next_year, next_month, 1))
            as u32;
    let clamped_day = day.min(days_in_next_month);
    let next_days = days_from_civil(next_year, next_month, clamped_day);
    (next_days as u64) * DAY_MS + (ms % DAY_MS)
}
pub fn next_utc_month_reset_iso(ms: u64) -> String {
    let days = (ms / 86_400_000) as i64;
    let (year, month, _) = civil_from_days(days);
    let (ny, nm) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_days = days_from_civil(ny, nm, 1);
    format_iso8601_utc((next_days as u64) * 86_400_000)
}
pub fn parse_iso8601_ms(raw: &str) -> Option<i64> {
    let bytes = raw.as_bytes();
    if bytes.len() < 20 || bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }
    let year: i64 = raw.get(0..4)?.parse().ok()?;
    let month: u32 = raw.get(5..7)?.parse().ok()?;
    let day: u32 = raw.get(8..10)?.parse().ok()?;
    if bytes[13] != b':' || bytes[16] != b':' {
        return None;
    }
    let hour: i64 = raw.get(11..13)?.parse().ok()?;
    let min: i64 = raw.get(14..16)?.parse().ok()?;
    let sec: i64 = raw.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    let mut idx = 19;
    let mut millis: i64 = 0;
    if bytes.get(idx) == Some(&b'.') {
        idx += 1;
        let start = idx;
        while idx < bytes.len() && bytes[idx].is_ascii_digit() {
            idx += 1;
        }
        if idx == start {
            return None;
        }
        let frac = &raw[start..idx];
        let padded = format!("{frac:0<3}");
        millis = padded.get(0..3)?.parse().ok()?;
    }
    let offset_secs = parse_tz_offset(raw.get(idx..)?)?;
    let days = days_from_civil(year, month, day);
    let secs = days * 86_400 + hour * 3_600 + min * 60 + sec - offset_secs;
    Some(secs * 1_000 + millis)
}

fn parse_tz_offset(tz: &str) -> Option<i64> {
    if tz == "Z" {
        return Some(0);
    }
    let bytes = tz.as_bytes();
    if bytes.len() != 6 || (bytes[0] != b'+' && bytes[0] != b'-') || bytes[3] != b':' {
        return None;
    }
    let sign = if bytes[0] == b'-' { -1 } else { 1 };
    let oh: i64 = tz.get(1..3)?.parse().ok()?;
    let om: i64 = tz.get(4..6)?.parse().ok()?;
    if oh > 23 || om > 59 {
        return None;
    }
    Some(sign * (oh * 3_600 + om * 60))
}
#[cfg(test)]
fn decode_test_hex_nibble(b: u8) -> u8 {
    match b {
        b'0'..=b'9' => b - b'0',
        b'a'..=b'f' => b - b'a' + 10,
        b'A'..=b'F' => b - b'A' + 10,
        _ => panic!("invalid test hex byte: {b}"),
    }
}

#[cfg(test)]
pub(crate) fn decode_test_hex(hex: &str) -> Vec<u8> {
    assert!(hex.len().is_multiple_of(2), "odd test hex length");
    hex.as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| (decode_test_hex_nibble(pair[0]) << 4) | decode_test_hex_nibble(pair[1]))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn md5_matches_rfc1321_vectors() {
        assert_eq!(hex_encode(&md5(b"")), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(hex_encode(&md5(b"abc")), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            hex_encode(&md5(b"message digest")),
            "f96b697d7cb7938d525a2f31aaf161d0"
        );
    }

    #[test]
    fn sha256_and_hmac_match_rfc_vectors() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // RFC 4231 Test Case 2
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(
            hex_encode(&mac),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // RFC 6070 PBKDF2-HMAC-SHA256 vector
        let rfc_pw = decode_test_hex("70617373776f7264");
        let rfc_salt = decode_test_hex("73616c74");
        let dk = pbkdf2_hmac_sha256(&rfc_pw, &rfc_salt, 2, 32);
        assert_eq!(
            hex_encode(&dk),
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
    }

    #[test]
    fn password_hashing_and_iso8601_roundtrip() {
        assert!(random_bytes(0).unwrap().is_empty());
        let (r1, r2) = (random_bytes(16).unwrap(), random_bytes(16).unwrap());
        assert_eq!((r1.len(), r2.len(), r1 != r2), (16, 16, true));
        let short_pw = hex_encode(&random_bytes(2).unwrap());
        assert!(password_policy_error(&short_pw).is_some());
        let pw = hex_encode(&random_bytes(16).unwrap());
        assert!(password_policy_error(&pw).is_none());
        let hashed = hash_password(&pw).unwrap();
        assert!(verify_password(&pw, Some(&hashed)));
        let mut wrong_bytes = random_bytes(16).unwrap();
        if hex_encode(&wrong_bytes) == pw {
            wrong_bytes[0] ^= 0xff;
        }
        let wrong_pw = hex_encode(&wrong_bytes);
        assert!(!verify_password(&wrong_pw, Some(&hashed)));
        assert!(!verify_password(&pw, None));

        let ts = "2026-12-15T08:27:04.123Z";
        let ms = parse_iso8601_ms(ts).unwrap();
        assert_eq!(format_iso8601_utc(ms as u64), ts);
        assert!(parse_iso8601_ms("2026-12-15T17:27:04+09:00").is_some());
    }

    #[test]
    fn next_month_clamps_month_end_instead_of_skipping_a_month() {
        let cases = [
            ("2026-01-31T09:00:00.000Z", "2026-02-28T09:00:00.000Z"),
            ("2028-01-31T09:00:00.000Z", "2028-02-29T09:00:00.000Z"),
            ("2026-03-31T09:00:00.000Z", "2026-04-30T09:00:00.000Z"),
            ("2026-12-31T09:00:00.000Z", "2027-01-31T09:00:00.000Z"),
            ("2026-01-15T09:00:00.000Z", "2026-02-15T09:00:00.000Z"),
        ];
        for (from, expected) in cases {
            let ms = parse_iso8601_ms(from).unwrap() as u64;
            assert_eq!(format_iso8601_utc(next_month_ms(ms)), expected, "{from}");
        }
    }

    #[test]
    fn base64url_decode_rejects_non_canonical_padding_and_roundtrips() {
        for sample in [&b""[..], b"a", b"ab", b"abc", b"abcd", b"hello world!"] {
            let enc = base64url_encode(sample);
            assert_eq!(base64url_decode(&enc).as_deref(), Some(sample));
        }
        // len % 4 == 1 is always invalid
        assert_eq!(base64url_decode("A"), None);
        // len % 4 == 2 with non-zero trailing 4 bits ('B' => v1=1) must be rejected
        assert_eq!(base64url_decode("AB"), None);
        // len % 4 == 2 with zero trailing 4 bits ('Q' => v1=16) succeeds
        assert_eq!(base64url_decode("AQ").as_deref(), Some(&b"\x01"[..]));
        // len % 4 == 3 with non-zero trailing 2 bits ('B' => v2=1) must be rejected
        assert_eq!(base64url_decode("AAB"), None);
        // len % 4 == 3 with zero trailing 2 bits ('E' => v2=4) succeeds
        assert_eq!(base64url_decode("AAE").as_deref(), Some(&b"\x00\x01"[..]));
        // Padding '=' and standard '+'/'/' must be rejected
        assert_eq!(base64url_decode("AA=="), None);
        assert_eq!(base64url_decode("ab+c"), None);
        assert_eq!(base64url_decode("ab/c"), None);
    }
}
