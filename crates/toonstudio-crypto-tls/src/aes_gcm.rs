//! 순수 안전 Rust AES-256-GCM 및 세션 토큰(HS256 JWT / v2 레거시 / enc1 쿠키) 모듈.

#[path = "aes_ghash.rs"]
mod ghash_math;

use ghash_math::{ghash, ghash_with_table, GhashTable};
use serde::{Deserialize, Serialize};

use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, hmac_sha256, random_bytes,
};

pub const SESSION_TOKEN_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1_000;
const COOKIE_VERSION: &str = "enc1";
const COOKIE_TAG_BYTES: usize = 16;
const JWT_ISSUER: &str = "toonstudio";
const JWT_AUDIENCE: &str = "toonstudio-web";

#[rustfmt::skip]
const SBOX: [u8; 256] = [
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
];
#[rustfmt::skip]
const INV_SBOX: [u8; 256] = [
    0x52,0x09,0x6a,0xd5,0x30,0x36,0xa5,0x38,0xbf,0x40,0xa3,0x9e,0x81,0xf3,0xd7,0xfb,
    0x7c,0xe3,0x39,0x82,0x9b,0x2f,0xff,0x87,0x34,0x8e,0x43,0x44,0xc4,0xde,0xe9,0xcb,
    0x54,0x7b,0x94,0x32,0xa6,0xc2,0x23,0x3d,0xee,0x4c,0x95,0x0b,0x42,0xfa,0xc3,0x4e,
    0x08,0x2e,0xa1,0x66,0x28,0xd9,0x24,0xb2,0x76,0x5b,0xa2,0x49,0x6d,0x8b,0xd1,0x25,
    0x72,0xf8,0xf6,0x64,0x86,0x68,0x98,0x16,0xd4,0xa4,0x5c,0xcc,0x5d,0x65,0xb6,0x92,
    0x6c,0x70,0x48,0x50,0xfd,0xed,0xb9,0xda,0x5e,0x15,0x46,0x57,0xa7,0x8d,0x9d,0x84,
    0x90,0xd8,0xab,0x00,0x8c,0xbc,0xd3,0x0a,0xf7,0xe4,0x58,0x05,0xb8,0xb3,0x45,0x06,
    0xd0,0x2c,0x1e,0x8f,0xca,0x3f,0x0f,0x02,0xc1,0xaf,0xbd,0x03,0x01,0x13,0x8a,0x6b,
    0x3a,0x91,0x11,0x41,0x4f,0x67,0xdc,0xea,0x97,0xf2,0xcf,0xce,0xf0,0xb4,0xe6,0x73,
    0x96,0xac,0x74,0x22,0xe7,0xad,0x35,0x85,0xe2,0xf9,0x37,0xe8,0x1c,0x75,0xdf,0x6e,
    0x47,0xf1,0x1a,0x71,0x1d,0x29,0xc5,0x89,0x6f,0xb7,0x62,0x0e,0xaa,0x18,0xbe,0x1b,
    0xfc,0x56,0x3e,0x4b,0xc6,0xd2,0x79,0x20,0x9a,0xdb,0xc0,0xfe,0x78,0xcd,0x5a,0xf4,
    0x1f,0xdd,0xa8,0x33,0x88,0x07,0xc7,0x31,0xb1,0x12,0x10,0x59,0x27,0x80,0xec,0x5f,
    0x60,0x51,0x7f,0xa9,0x19,0xb5,0x4a,0x0d,0x2d,0xe5,0x7a,0x9f,0x93,0xc9,0x9c,0xef,
    0xa0,0xe0,0x3b,0x4d,0xae,0x2a,0xf5,0xb0,0xc8,0xeb,0xbb,0x3c,0x83,0x53,0x99,0x61,
    0x17,0x2b,0x04,0x7e,0xba,0x77,0xd6,0x26,0xe1,0x69,0x14,0x63,0x55,0x21,0x0c,0x7d,
];

const RCON: [u32; 10] = [
    0x01000000, 0x02000000, 0x04000000, 0x08000000, 0x10000000, 0x20000000, 0x40000000, 0x80000000,
    0x1b000000, 0x36000000,
];

fn sub_word(w: u32) -> u32 {
    let b = w.to_be_bytes();
    u32::from_be_bytes([
        SBOX[b[0] as usize],
        SBOX[b[1] as usize],
        SBOX[b[2] as usize],
        SBOX[b[3] as usize],
    ])
}

fn expand_key_256(key: &[u8; 32]) -> [u32; 60] {
    let mut w = [0_u32; 60];
    for i in 0..8 {
        w[i] = u32::from_be_bytes([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]);
    }
    for i in 8..60 {
        let mut temp = w[i - 1];
        if i % 8 == 0 {
            temp = sub_word(temp.rotate_left(8)) ^ RCON[(i / 8) - 1];
        } else if i % 8 == 4 {
            temp = sub_word(temp);
        }
        w[i] = w[i - 8] ^ temp;
    }
    w
}
#[inline]
fn xtime(x: u8) -> u8 {
    ((x as u16) << 1) as u8 ^ (((x >> 7) & 1) * 0x1b)
}

fn aes256_encrypt_block(round_keys: &[u32; 60], input: &[u8; 16]) -> [u8; 16] {
    let mut s = *input;
    add_round_key(&mut s, &round_keys[0..4]);
    for round in 1..14 {
        for byte in &mut s {
            *byte = SBOX[*byte as usize];
        }
        shift_rows(&mut s);
        mix_columns(&mut s);
        add_round_key(&mut s, &round_keys[round * 4..(round + 1) * 4]);
    }
    for byte in &mut s {
        *byte = SBOX[*byte as usize];
    }
    shift_rows(&mut s);
    add_round_key(&mut s, &round_keys[56..60]);
    s
}

fn add_round_key(s: &mut [u8; 16], rk: &[u32]) {
    for (col, &word) in rk.iter().enumerate() {
        let kb = word.to_be_bytes();
        for row in 0..4 {
            s[col * 4 + row] ^= kb[row];
        }
    }
}

fn shift_rows(s: &mut [u8; 16]) {
    let t1 = s[1];
    s[1] = s[5];
    s[5] = s[9];
    s[9] = s[13];
    s[13] = t1;
    s.swap(2, 10);
    s.swap(6, 14);
    let t15 = s[15];
    s[15] = s[11];
    s[11] = s[7];
    s[7] = s[3];
    s[3] = t15;
}

fn mix_columns(s: &mut [u8; 16]) {
    for c in 0..4 {
        let i = c * 4;
        let (a0, a1, a2, a3) = (s[i], s[i + 1], s[i + 2], s[i + 3]);
        let t = a0 ^ a1 ^ a2 ^ a3;
        s[i] ^= t ^ xtime(a0 ^ a1);
        s[i + 1] ^= t ^ xtime(a1 ^ a2);
        s[i + 2] ^= t ^ xtime(a2 ^ a3);
        s[i + 3] ^= t ^ xtime(a3 ^ a0);
    }
}
fn expand_key_128(key: &[u8; 16]) -> [u32; 44] {
    let mut w = [0_u32; 44];
    for i in 0..4 {
        w[i] = u32::from_be_bytes([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]);
    }
    for i in 4..44 {
        let mut temp = w[i - 1];
        if i % 4 == 0 {
            temp = sub_word(temp.rotate_left(8)) ^ RCON[(i / 4) - 1];
        }
        w[i] = w[i - 4] ^ temp;
    }
    w
}

fn inv_shift_rows(s: &mut [u8; 16]) {
    let t13 = s[13];
    s[13] = s[9];
    s[9] = s[5];
    s[5] = s[1];
    s[1] = t13;
    s.swap(2, 10);
    s.swap(6, 14);
    let t3 = s[3];
    s[3] = s[7];
    s[7] = s[11];
    s[11] = s[15];
    s[15] = t3;
}

fn inv_mix_columns(s: &mut [u8; 16]) {
    let mul = |x: u8, factor: u8| -> u8 {
        let x2 = xtime(x);
        let x4 = xtime(x2);
        let x8 = xtime(x4);
        match factor {
            9 => x8 ^ x,
            11 => x8 ^ x2 ^ x,
            13 => x8 ^ x4 ^ x,
            _ => x8 ^ x4 ^ x2,
        }
    };
    for c in 0..4 {
        let i = c * 4;
        let (a0, a1, a2, a3) = (s[i], s[i + 1], s[i + 2], s[i + 3]);
        s[i] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
        s[i + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
        s[i + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
        s[i + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
    }
}

fn aes128_decrypt_block(round_keys: &[u32; 44], input: &[u8; 16]) -> [u8; 16] {
    let mut s = *input;
    add_round_key(&mut s, &round_keys[40..44]);
    for round in (1..10).rev() {
        inv_shift_rows(&mut s);
        for byte in &mut s {
            *byte = INV_SBOX[*byte as usize];
        }
        add_round_key(&mut s, &round_keys[round * 4..(round + 1) * 4]);
        inv_mix_columns(&mut s);
    }
    inv_shift_rows(&mut s);
    for byte in &mut s {
        *byte = INV_SBOX[*byte as usize];
    }
    add_round_key(&mut s, &round_keys[0..4]);
    s
}

/// AES-128-CBC 복호화 + 상수시간 PKCS#7 패딩 검증 (Naver 연결 해제 웹훅 프로토콜 전용).
pub fn aes128_cbc_decrypt_pkcs7(
    key: &[u8; 16],
    iv: &[u8; 16],
    ciphertext: &[u8],
) -> Option<Vec<u8>> {
    if ciphertext.is_empty() || !ciphertext.len().is_multiple_of(16) {
        return None;
    }
    let rk = expand_key_128(key);
    let mut out = Vec::with_capacity(ciphertext.len());
    let mut prev = *iv;
    for block in ciphertext.as_chunks::<16>().0 {
        let mut plain = aes128_decrypt_block(&rk, block);
        for i in 0..16 {
            plain[i] ^= prev[i];
        }
        out.extend_from_slice(&plain);
        prev = *block;
    }
    let last = &out[out.len() - 16..];
    let pad = last[15];
    let mut bad = u8::from(pad == 0 || pad > 16);
    for (idx, &byte) in last.iter().enumerate() {
        let in_pad_mask = if 16 - idx <= usize::from(pad) { 0xff } else { 0x00 };
        bad |= std::hint::black_box((byte ^ pad) & in_pad_mask);
    }
    if std::hint::black_box(bad) != 0 {
        return None;
    }
    out.truncate(out.len() - usize::from(pad));
    Some(out)
}


fn gctr(round_keys: &[u32; 60], icb: [u8; 16], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut counter = icb;
    for chunk in data.chunks(16) {
        let mask = aes256_encrypt_block(round_keys, &counter);
        for (&d, &m) in chunk.iter().zip(mask.iter()) {
            out.push(d ^ m);
        }
        let c = u32::from_be_bytes([counter[12], counter[13], counter[14], counter[15]])
            .wrapping_add(1);
        counter[12..16].copy_from_slice(&c.to_be_bytes());
    }
    out
}

fn aes128_encrypt_block(round_keys: &[u32; 44], input: &[u8; 16]) -> [u8; 16] {
    let mut s = *input;
    add_round_key(&mut s, &round_keys[0..4]);
    for round in 1..10 {
        for byte in &mut s {
            *byte = SBOX[*byte as usize];
        }
        shift_rows(&mut s);
        mix_columns(&mut s);
        add_round_key(&mut s, &round_keys[round * 4..(round + 1) * 4]);
    }
    for byte in &mut s {
        *byte = SBOX[*byte as usize];
    }
    shift_rows(&mut s);
    add_round_key(&mut s, &round_keys[40..44]);
    s
}

fn gctr_128(round_keys: &[u32; 44], icb: [u8; 16], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut counter = icb;
    for chunk in data.chunks(16) {
        let mask = aes128_encrypt_block(round_keys, &counter);
        for (&d, &m) in chunk.iter().zip(mask.iter()) {
            out.push(d ^ m);
        }
        let c = u32::from_be_bytes([counter[12], counter[13], counter[14], counter[15]])
            .wrapping_add(1);
        counter[12..16].copy_from_slice(&c.to_be_bytes());
    }
    out
}

pub fn aes128_gcm_encrypt(
    key: &[u8; 16],
    iv: &[u8; 12],
    aad: &[u8],
    plaintext: &[u8],
) -> (Vec<u8>, [u8; 16]) {
    let rk = expand_key_128(key);
    let h = u128::from_be_bytes(aes128_encrypt_block(&rk, &[0_u8; 16]));
    let mut j0 = [0_u8; 16];
    j0[..12].copy_from_slice(iv);
    j0[15] = 1;
    let mut icb = j0;
    icb[15] = 2;
    let ciphertext = gctr_128(&rk, icb, plaintext);
    let s = ghash(h, aad, &ciphertext);
    let tag_mask = aes128_encrypt_block(&rk, &j0);
    let mut tag = [0_u8; 16];
    for i in 0..16 {
        tag[i] = s[i] ^ tag_mask[i];
    }
    (ciphertext, tag)
}

pub fn aes256_gcm_encrypt(
    key: &[u8; 32],
    iv: &[u8; 12],
    aad: &[u8],
    plaintext: &[u8],
) -> (Vec<u8>, [u8; 16]) {
    let rk = expand_key_256(key);
    let h = u128::from_be_bytes(aes256_encrypt_block(&rk, &[0_u8; 16]));
    let mut j0 = [0_u8; 16];
    j0[..12].copy_from_slice(iv);
    j0[15] = 1;
    let mut icb = j0;
    icb[15] = 2;
    let ciphertext = gctr(&rk, icb, plaintext);
    let s = ghash(h, aad, &ciphertext);
    let tag_mask = aes256_encrypt_block(&rk, &j0);
    let mut tag = [0_u8; 16];
    for i in 0..16 {
        tag[i] = s[i] ^ tag_mask[i];
    }
    (ciphertext, tag)
}

/// `[iv(12) | tag(16) | ciphertext]`를 단일 할당 버퍼로 직접 암호화한다.
pub fn aes256_gcm_encrypt_packed(
    key: &[u8; 32],
    iv: &[u8; 12],
    aad: &[u8],
    plaintext: &[u8],
) -> Vec<u8> {
    let rk = expand_key_256(key);
    let h = u128::from_be_bytes(aes256_encrypt_block(&rk, &[0_u8; 16]));
    let mut j0 = [0_u8; 16];
    j0[..12].copy_from_slice(iv);
    j0[15] = 1;
    let mut icb = j0;
    icb[15] = 2;
    let mut out = Vec::with_capacity(28 + plaintext.len());
    out.extend_from_slice(iv);
    out.extend_from_slice(&[0_u8; 16]);
    for chunk in plaintext.chunks(16) {
        let mask = aes256_encrypt_block(&rk, &icb);
        for (&d, &m) in chunk.iter().zip(mask.iter()) {
            out.push(d ^ m);
        }
        let c = u32::from_be_bytes([icb[12], icb[13], icb[14], icb[15]]).wrapping_add(1);
        icb[12..16].copy_from_slice(&c.to_be_bytes());
    }
    let s = ghash(h, aad, &out[28..]);
    let tag_mask = aes256_encrypt_block(&rk, &j0);
    for i in 0..16 {
        out[12 + i] = s[i] ^ tag_mask[i];
    }
    out
}

fn aes256_gcm_decrypt_expanded(
    rk: &[u32; 60],
    tbl: &GhashTable,
    iv: &[u8; 12],
    aad: &[u8],
    ciphertext: &[u8],
    tag: &[u8; 16],
) -> Option<Vec<u8>> {
    let mut j0 = [0_u8; 16];
    j0[..12].copy_from_slice(iv);
    j0[15] = 1;
    let s = ghash_with_table(tbl, aad, ciphertext);
    let tag_mask = aes256_encrypt_block(rk, &j0);
    let mut expected_tag = [0_u8; 16];
    for i in 0..16 {
        expected_tag[i] = s[i] ^ tag_mask[i];
    }
    if !constant_time_eq(&expected_tag, tag) {
        return None;
    }
    let mut icb = j0;
    icb[15] = 2;
    Some(gctr(rk, icb, ciphertext))
}

pub fn aes256_gcm_decrypt(
    key: &[u8; 32],
    iv: &[u8; 12],
    aad: &[u8],
    ciphertext: &[u8],
    tag: &[u8; 16],
) -> Option<Vec<u8>> {
    let rk = expand_key_256(key);
    let h = u128::from_be_bytes(aes256_encrypt_block(&rk, &[0_u8; 16]));
    let tbl = GhashTable::new(h);
    aes256_gcm_decrypt_expanded(&rk, &tbl, iv, aad, ciphertext, tag)
}

/// 기동 시 1회 유도해 재사용하는 세션 쿠키용 AES-256-GCM 확장 키와 GHASH 테이블.
#[derive(Clone)]
pub struct DerivedSessionCrypto {
    round_keys: [u32; 60],
    ghash_table: GhashTable,
}

impl std::fmt::Debug for DerivedSessionCrypto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("[redacted DerivedSessionCrypto]")
    }
}

impl DerivedSessionCrypto {
    pub fn from_secret(secret: &str) -> Self {
        let key = session_cookie_key(secret);
        let round_keys = expand_key_256(&key);
        let h = u128::from_be_bytes(aes256_encrypt_block(&round_keys, &[0_u8; 16]));
        Self {
            round_keys,
            ghash_table: GhashTable::new(h),
        }
    }
}

fn session_cookie_key(secret: &str) -> [u8; 32] {
    hmac_sha256(secret.as_bytes(), b"toonstudio:session-cookie:enc1:auth")
}

pub fn encrypt_session_cookie_token(token: &str, secret: &str) -> Option<String> {
    let rnd = random_bytes(12).ok()?;
    let iv: [u8; 12] = rnd.try_into().ok()?;
    let key = session_cookie_key(secret);
    let (cipher, tag) = aes256_gcm_encrypt(&key, &iv, &[], token.as_bytes());
    Some(format!(
        "{COOKIE_VERSION}.{}.{}.{}",
        base64url_encode(&iv),
        base64url_encode(&tag),
        base64url_encode(&cipher),
    ))
}

pub fn decrypt_session_cookie_token(raw: &str, secret: &str) -> Option<String> {
    let crypto = DerivedSessionCrypto::from_secret(secret);
    decrypt_session_cookie_token_cached(raw, &crypto)
}

pub fn decrypt_session_cookie_token_cached(
    raw: &str,
    crypto: &DerivedSessionCrypto,
) -> Option<String> {
    if raw.len() > 4_096 {
        return None;
    }
    let Some(rest) = raw.strip_prefix("enc1.") else {
        return Some(raw.to_string());
    };
    let (iv_b64, rest) = rest.split_once('.')?;
    let (tag_b64, ct_b64) = rest.split_once('.')?;
    if ct_b64.contains('.') {
        return None;
    }
    let iv: [u8; 12] = base64url_decode(iv_b64)?.try_into().ok()?;
    let tag: [u8; 16] = base64url_decode(tag_b64)?.try_into().ok()?;
    let cipher = base64url_decode(ct_b64)?;
    if tag.len() != COOKIE_TAG_BYTES || cipher.is_empty() {
        return None;
    }
    let plain =
        aes256_gcm_decrypt_expanded(&crypto.round_keys, &crypto.ghash_table, &iv, &[], &cipher, &tag)?;
    String::from_utf8(plain).ok()
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedSession {
    pub user_id: String,
    pub session_version: u64,
    pub expires_at_ms: u64,
}

#[derive(Serialize, Deserialize)]
struct JwtHeader {
    alg: String,
    typ: String,
}

#[derive(Serialize, Deserialize)]
struct JwtClaims {
    sub: String,
    sv: u64,
    iss: String,
    aud: String,
    iat: u64,
    exp: u64,
}

pub fn sign_session_jwt(user_id: &str, session_version: u64, secret: &str, now_ms: u64) -> String {
    let sv = session_version.max(1);
    let iat = now_ms / 1_000;
    let exp = (now_ms + SESSION_TOKEN_TTL_MS) / 1_000;
    let header = base64url_encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let claims = JwtClaims {
        sub: user_id.to_string(),
        sv,
        iss: JWT_ISSUER.to_string(),
        aud: JWT_AUDIENCE.to_string(),
        iat,
        exp,
    };
    let payload_json = serde_json::to_vec(&claims).unwrap_or_default();
    let body = base64url_encode(&payload_json);
    let signing_input = format!("{header}.{body}");
    let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), signing_input.as_bytes()));
    format!("{signing_input}.{sig}")
}
pub fn verify_session_token(token: &str, secret: &str, now_ms: u64) -> Option<VerifiedSession> {
    if token.is_empty() || token.len() > 4_096 {
        return None;
    }
    if token.starts_with("v2.") {
        return verify_legacy_token(token, secret, now_ms);
    }
    verify_jwt(token, secret, now_ms)
}

fn verify_jwt(token: &str, secret: &str, now_ms: u64) -> Option<VerifiedSession> {
    let (hdr_b64, rest) = token.split_once('.')?;
    let (body_b64, sig_b64) = rest.split_once('.')?;
    if sig_b64.contains('.') || hdr_b64.is_empty() || body_b64.is_empty() || sig_b64.is_empty() {
        return None;
    }
    let signing_input = &token.as_bytes()[..hdr_b64.len() + 1 + body_b64.len()];
    let expected = base64url_encode(&hmac_sha256(secret.as_bytes(), signing_input));
    if !constant_time_eq(sig_b64.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let hdr_bytes = base64url_decode(hdr_b64)?;
    let hdr: JwtHeader = serde_json::from_slice(&hdr_bytes).ok()?;
    if hdr.alg != "HS256" || hdr.typ != "JWT" {
        return None;
    }
    let body_bytes = base64url_decode(body_b64)?;
    let claims: JwtClaims = serde_json::from_slice(&body_bytes).ok()?;
    if claims.iss != JWT_ISSUER
        || claims.aud != JWT_AUDIENCE
        || claims.sub.is_empty()
        || claims.sv < 1
    {
        return None;
    }
    let expires_at_ms = claims.exp.checked_mul(1_000)?;
    if expires_at_ms <= now_ms {
        return None;
    }
    Some(VerifiedSession {
        user_id: claims.sub,
        session_version: claims.sv,
        expires_at_ms,
    })
}
fn verify_legacy_token(token: &str, secret: &str, now_ms: u64) -> Option<VerifiedSession> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 5 || parts[0] != "v2" {
        return None;
    }
    let (user_id, raw_sv, raw_exp, provided) = (parts[1], parts[2], parts[3], parts[4]);
    if user_id.is_empty() || provided.is_empty() {
        return None;
    }
    let session_version: u64 = raw_sv.parse().ok()?;
    let expires_at_ms: u64 = raw_exp.parse().ok()?;
    if session_version < 1 || expires_at_ms <= now_ms {
        return None;
    }
    let payload = format!("v2.{user_id}.{session_version}.{expires_at_ms}");
    let expected = base64url_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes()));
    if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
        return None;
    }
    Some(VerifiedSession {
        user_id: user_id.to_string(),
        session_version,
        expires_at_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{decode_test_hex, hex_encode, md5};

    #[test]
    fn aes128_cbc_pkcs7_matches_naver_static_vectors() {
        for i in 0..=255_u8 {
            assert_eq!(INV_SBOX[SBOX[i as usize] as usize], i);
        }
        let key = md5(b"fixture-naver-client-secret");
        let payload =
            base64url_decode("ABEiM0RVZneImaq7zN3u__pmwdJA8cLTEl9FJQvleGYR7v_NscYy21jlUgTwEFCZ")
                .expect("valid naver fixture payload");
        let iv: [u8; 16] = payload[..16].try_into().unwrap();
        let plain = aes128_cbc_decrypt_pkcs7(&key, &iv, &payload[16..]);
        assert_eq!(plain, Some(b"fixture_naver_user_1".to_vec()));

        let invalid =
            base64url_decode("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA").expect("valid b64url");
        let inv_iv: [u8; 16] = invalid[..16].try_into().unwrap();
        assert_eq!(aes128_cbc_decrypt_pkcs7(&key, &inv_iv, &invalid[16..]), None);
        assert_eq!(aes128_cbc_decrypt_pkcs7(&key, &iv, &[]), None);
        assert_eq!(aes128_cbc_decrypt_pkcs7(&key, &iv, &[0_u8; 15]), None);
    }

    #[test]
    fn aes256_gcm_matches_nist_sp800_38d_test_case_14() {
        let key: [u8; 32] =
            decode_test_hex("0000000000000000000000000000000000000000000000000000000000000000")
                .try_into()
                .unwrap();
        let iv: [u8; 12] = decode_test_hex("000000000000000000000000")
            .try_into()
            .unwrap();
        let plain: [u8; 16] = decode_test_hex("00000000000000000000000000000000")
            .try_into()
            .unwrap();
        let (ct, tag) = aes256_gcm_encrypt(&key, &iv, &[], &plain);
        assert_eq!(hex_encode(&ct), "cea7403d4d606b6e074ec5d3baf39d18");
        assert_eq!(hex_encode(&tag), "d0d1c8a799996bf0265b98b5d48ab919");
        let dec = aes256_gcm_decrypt(&key, &iv, &[], &ct, &tag).unwrap();
        assert_eq!(dec, plain);
        let mut bad_tag = tag;
        bad_tag[0] ^= 1;
        assert!(aes256_gcm_decrypt(&key, &iv, &[], &ct, &bad_tag).is_none());

        // NIST SP 800-38D Test Case 2 (AES-128-GCM, 16-byte all-zero key/iv/pt)
        let k128 = [0_u8; 16];
        let (ct128, tag128) = aes128_gcm_encrypt(&k128, &iv, &[], &plain);
        assert_eq!(hex_encode(&ct128), "0388dace60b6a392f328c2b971b2fe78");
        assert_eq!(hex_encode(&tag128), "ab6e47d42cec13bdf53a67b21257bddf");
    }

    #[test]
    fn jwt_and_enc1_cookie_and_legacy_v2_roundtrip() {
        let secret = "test-secret-with-at-least-32-utf8-bytes";
        let now = 1_700_000_000_000;
        let jwt = sign_session_jwt("user-42", 3, secret, now);
        let cookie = encrypt_session_cookie_token(&jwt, secret).unwrap();
        assert!(cookie.starts_with("enc1."));
        let unwrapped = decrypt_session_cookie_token(&cookie, secret).unwrap();
        assert_eq!(unwrapped, jwt);
        let verified = verify_session_token(&unwrapped, secret, now + 1000).unwrap();
        assert_eq!(verified.user_id, "user-42");
        assert_eq!(verified.session_version, 3);

        // Legacy v2 format compatibility
        let exp = now + 60_000;
        let payload = format!("v2.user-99.2.{exp}");
        let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes()));
        let v2_tok = format!("{payload}.{sig}");
        let v2_res = verify_session_token(&v2_tok, secret, now).unwrap();
        assert_eq!(v2_res.user_id, "user-99");
        assert_eq!(v2_res.session_version, 2);
    }

    #[test]
    fn shoup_4bit_ghash_matches_reference_and_nist_sp800_38d_tc16() {
        // Check exact parity with bit-by-bit reference multiplier across edge and pseudo-random inputs.
        let mut s = 0x9E37_79B9_7F4A_7C15_u128;
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s.wrapping_mul(0xBF58_476D_1CE4_E5B9)
        };
        let edges = [0_u128, 1, u128::MAX, 1 << 127, 0x0f0f_0f0f_f0f0_f0f0_1234_5678_9abc_def0];
        let hs: Vec<u128> = edges.into_iter().chain((0..32).map(|_| next())).collect();
        let xs: Vec<u128> = edges.into_iter().chain((0..16).map(|_| next())).collect();
        for h in hs {
            let tbl = GhashTable::new(h);
            for &x in &xs {
                assert_eq!(
                    tbl.mul(x),
                    ghash_math::gf_mul_ref(x, h),
                    "mismatch for x={x:#x}, h={h:#x}"
                );
            }
        }

        // NIST SP 800-38D Test Case 16 (AES-256-GCM with 60-byte PT and 20-byte AAD).
        let key: [u8; 32] = decode_test_hex(
            "feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308",
        )
        .try_into()
        .unwrap();
        let iv: [u8; 12] = decode_test_hex("cafebabefacedbaddecaf888")
            .try_into()
            .unwrap();
        let aad = decode_test_hex("feedfacedeadbeeffeedfacedeadbeefabaddad2");
        let pt = decode_test_hex(
            "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72\
             1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39",
        );
        let expected_ct = "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa\
                           8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662";
        let expected_tag = "76fc6ece0f4e1768cddf8853bb2d551b";
        let (ct, tag) = aes256_gcm_encrypt(&key, &iv, &aad, &pt);
        assert_eq!(hex_encode(&ct), expected_ct);
        assert_eq!(hex_encode(&tag), expected_tag);
        let packed = aes256_gcm_encrypt_packed(&key, &iv, &aad, &pt);
        assert_eq!(&packed[..12], &iv);
        assert_eq!(&packed[12..28], &tag);
        assert_eq!(&packed[28..], ct.as_slice());
        assert_eq!(aes256_gcm_decrypt(&key, &iv, &aad, &ct, &tag).unwrap(), pt);
    }
}
