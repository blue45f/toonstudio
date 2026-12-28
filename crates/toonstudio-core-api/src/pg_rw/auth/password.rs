#![forbid(unsafe_code)]
//! 순수 안전 Rust RFC 7914 `scrypt` 비밀번호 해시·검증 (`apps/api/src/server/password.ts` 패리티).
//!
//! 정본 포맷: `scrypt$v2$16384$8$1$64$<salt_b64url_16B>$<hash_b64url_64B>`
//! 레거시 호환: `<32hex_salt>:<128hex_hash>` (Node `crypto.scrypt`와 동일하게 32바이트 hex 문자열을 salt로 전달)

use std::sync::OnceLock;

use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, pbkdf2_hmac_sha256, random_bytes,
    random_bytes_into, sha256_hex,
};

pub const PASSWORD_HASH_VERSION: &str = "v2";
pub const SCRYPT_COST: usize = 16_384;
pub const SCRYPT_BLOCK_SIZE: usize = 8;
pub const SCRYPT_PARALLELIZATION: usize = 1;
pub const SCRYPT_KEY_LENGTH: usize = 64;
pub const SCRYPT_SALT_LENGTH: usize = 16;
pub const SCRYPT_MAX_MEMORY: usize = 64 * 1024 * 1024;

pub const PASSWORD_MIN_CHARS: usize = 15;
pub const PASSWORD_MAX_CHARS: usize = 128;
pub const PASSWORD_MAX_UTF8_BYTES: usize = 1_024;

/// 자주 쓰이는 약한 입력을 평문 상수로 두지 않고 소문자 정규화 값의 SHA-256 다이제스트로 대조한다.
const BLOCKED_POLICY_DIGESTS: [&str; 6] = [
    "e27a7686b8028cfee7b57d954c3abccfb2a701968925f52bbd482e77be5de0bb",
    "7a51d064a1a216a692f753fcdab276e4ff201a01d8b66f56d50d4d719fd0dc87",
    "2e2b24f8ee40bb847fe85bb23336a39ef5948e6b49d897419ced68766b16967a",
    "a4dd5658ec0219465b705ea7c7435d9786a3c66d4f448cabd7488dabceafb699",
    "c91286e1aa92ccbb754e16b0167dba9bfa8311a5fa3d52d43e562938096680d4",
    "04a88106b6f4878f5add61bec5a9404cde4f1a733151f93eb2975afacc97820b",
];

fn missing_credential_salt() -> Option<[u8; SCRYPT_SALT_LENGTH]> {
    static DUMMY_SALT: OnceLock<[u8; SCRYPT_SALT_LENGTH]> = OnceLock::new();
    if let Some(salt) = DUMMY_SALT.get() {
        return Some(*salt);
    }
    let mut fresh = [0_u8; SCRYPT_SALT_LENGTH];
    random_bytes_into(&mut fresh).ok()?;
    Some(*DUMMY_SALT.get_or_init(|| fresh))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PasswordVerificationResult {
    pub valid: bool,
    pub needs_rehash: bool,
}

impl PasswordVerificationResult {
    const INVALID: Self = Self {
        valid: false,
        needs_rehash: false,
    };
}

pub fn password_policy_error(password: &str) -> Option<String> {
    let char_count = password.chars().count();
    if char_count < PASSWORD_MIN_CHARS {
        return Some(format!(
            "비밀번호는 {PASSWORD_MIN_CHARS}자 이상이어야 해요."
        ));
    }
    if char_count > PASSWORD_MAX_CHARS || password.len() > PASSWORD_MAX_UTF8_BYTES {
        return Some(format!(
            "비밀번호는 {PASSWORD_MAX_CHARS}자 이하로 입력해 주세요."
        ));
    }
    if password.contains('\0') {
        return Some("비밀번호에 사용할 수 없는 문자가 포함되어 있어요.".to_string());
    }
    let normalized = password.trim().to_lowercase();
    let digest = sha256_hex(normalized.as_bytes());
    if BLOCKED_POLICY_DIGESTS.contains(&digest.as_str()) {
        return Some("너무 자주 사용되는 비밀번호예요. 더 긴 문구를 사용해 주세요.".to_string());
    }
    None
}

pub fn is_password_verification_bounded(password: &str) -> bool {
    !password.is_empty()
        && password.chars().count() <= PASSWORD_MAX_CHARS
        && password.len() <= PASSWORD_MAX_UTF8_BYTES
        && !password.contains('\0')
}

pub fn hash_password(password: &str) -> Result<String, &'static str> {
    let salt = random_bytes(SCRYPT_SALT_LENGTH).map_err(|_| "entropy source unavailable")?;
    hash_password_with_salt(password, &salt)
}

pub fn hash_password_with_salt(password: &str, salt: &[u8]) -> Result<String, &'static str> {
    if !is_password_verification_bounded(password) {
        return Err("password input is outside the supported bounds");
    }
    if salt.len() < SCRYPT_SALT_LENGTH {
        return Err("scrypt salt must be at least 16 bytes");
    }
    let derived = derive_scrypt(
        password.as_bytes(),
        salt,
        SCRYPT_COST,
        SCRYPT_BLOCK_SIZE,
        SCRYPT_PARALLELIZATION,
        SCRYPT_KEY_LENGTH,
    )?;
    Ok(format!(
        "scrypt${PASSWORD_HASH_VERSION}${SCRYPT_COST}${SCRYPT_BLOCK_SIZE}${SCRYPT_PARALLELIZATION}${SCRYPT_KEY_LENGTH}${}${}",
        base64url_encode(salt),
        base64url_encode(&derived),
    ))
}

/// 존재하지 않는 계정이나 소셜 전용 계정의 열거 공격을 막기 위한 동일 비용 더미 검증.
pub fn verify_dummy_password(password: &str) -> PasswordVerificationResult {
    let Some(salt) = missing_credential_salt() else {
        return PasswordVerificationResult::INVALID;
    };
    let _ = std::hint::black_box(derive_scrypt(
        password.as_bytes(),
        &salt,
        SCRYPT_COST,
        SCRYPT_BLOCK_SIZE,
        SCRYPT_PARALLELIZATION,
        SCRYPT_KEY_LENGTH,
    ));
    PasswordVerificationResult::INVALID
}

pub fn verify_password(password: &str, stored: Option<&str>) -> PasswordVerificationResult {
    let Some(encoded) = stored.filter(|s| !s.is_empty()) else {
        return verify_dummy_password(password);
    };
    if encoded.starts_with("scrypt$") {
        verify_versioned_password(password, encoded)
    } else {
        verify_legacy_password(password, encoded)
    }
}

fn verify_versioned_password(password: &str, stored: &str) -> PasswordVerificationResult {
    let mut parts = stored.split('$');
    let (
        Some("scrypt"),
        Some(PASSWORD_HASH_VERSION),
        Some(n_raw),
        Some(r_raw),
        Some(p_raw),
        Some(key_len_raw),
        Some(salt_raw),
        Some(hash_raw),
        None,
    ) = (
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
    )
    else {
        return PasswordVerificationResult::INVALID;
    };

    let (Some(n), Some(r), Some(p), Some(key_len)) = (
        parse_positive_usize(n_raw),
        parse_positive_usize(r_raw),
        parse_positive_usize(p_raw),
        parse_positive_usize(key_len_raw),
    ) else {
        return PasswordVerificationResult::INVALID;
    };

    if n < 2
        || !n.is_power_of_two()
        || n > SCRYPT_COST
        || r > SCRYPT_BLOCK_SIZE
        || p > SCRYPT_PARALLELIZATION
        || key_len > SCRYPT_KEY_LENGTH
    {
        return PasswordVerificationResult::INVALID;
    }

    let (Some(salt), Some(expected)) = (base64url_decode(salt_raw), base64url_decode(hash_raw))
    else {
        return PasswordVerificationResult::INVALID;
    };
    if salt.len() < SCRYPT_SALT_LENGTH || expected.len() != key_len {
        return PasswordVerificationResult::INVALID;
    }

    let Ok(actual) = derive_scrypt(password.as_bytes(), &salt, n, r, p, key_len) else {
        return PasswordVerificationResult::INVALID;
    };
    let valid = constant_time_eq(&actual, &expected);
    PasswordVerificationResult {
        valid,
        needs_rehash: valid
            && (n != SCRYPT_COST
                || r != SCRYPT_BLOCK_SIZE
                || p != SCRYPT_PARALLELIZATION
                || key_len != SCRYPT_KEY_LENGTH),
    }
}

fn verify_legacy_password(password: &str, stored: &str) -> PasswordVerificationResult {
    let mut parts = stored.split(':');
    let (Some(salt), Some(hash_hex), None) = (parts.next(), parts.next(), parts.next()) else {
        return PasswordVerificationResult::INVALID;
    };
    if salt.len() != 32
        || !salt.bytes().all(|b| b.is_ascii_hexdigit())
        || hash_hex.len() != 128
        || !hash_hex.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return PasswordVerificationResult::INVALID;
    }
    let Some(expected) = decode_hex(hash_hex) else {
        return PasswordVerificationResult::INVALID;
    };
    // NestJS verifyLegacyPassword는 hex 문자열 자체(UTF-8 32바이트)를 scrypt salt로 넘긴다.
    let Ok(actual) = derive_scrypt(
        password.as_bytes(),
        salt.as_bytes(),
        SCRYPT_COST,
        SCRYPT_BLOCK_SIZE,
        SCRYPT_PARALLELIZATION,
        expected.len(),
    ) else {
        return PasswordVerificationResult::INVALID;
    };
    let valid = constant_time_eq(&actual, &expected);
    PasswordVerificationResult {
        valid,
        needs_rehash: valid,
    }
}

/// RFC 7914 `scrypt(P, S, N, r, p, dkLen)` (메모리 상한 64 MiB).
pub fn derive_scrypt(
    password: &[u8],
    salt: &[u8],
    n: usize,
    r: usize,
    p: usize,
    dk_len: usize,
) -> Result<Vec<u8>, &'static str> {
    if n < 2 || !n.is_power_of_two() || r == 0 || p == 0 || dk_len == 0 {
        return Err("invalid scrypt parameters");
    }
    let r_u64 = r as u64;
    let p_u64 = p as u64;
    let n_u64 = n as u64;
    if r_u64.saturating_mul(p_u64) >= (1_u64 << 30) {
        return Err("scrypt r * p exceeds RFC 7914 bound");
    }
    let romix_bytes = n_u64
        .checked_mul(128)
        .and_then(|v| v.checked_mul(r_u64))
        .ok_or("scrypt memory size overflow")?;
    if romix_bytes > SCRYPT_MAX_MEMORY as u64 {
        return Err("scrypt memory limit exceeded");
    }
    let b_len = p
        .checked_mul(128)
        .and_then(|v| v.checked_mul(r))
        .ok_or("scrypt block buffer overflow")?;
    if b_len > SCRYPT_MAX_MEMORY {
        return Err("scrypt block buffer limit exceeded");
    }

    let mut b_bytes = pbkdf2_hmac_sha256(password, salt, 1, b_len);
    let mut b_words = Vec::with_capacity(b_len / 4);
    for chunk in b_bytes.as_chunks::<4>().0 {
        b_words.push(u32::from_le_bytes(*chunk));
    }

    let block_words = 32 * r;
    for chunk in b_words.chunks_exact_mut(block_words) {
        scrypt_ro_mix(chunk, n, r);
    }

    for (dst, &word) in b_bytes.as_chunks_mut::<4>().0.iter_mut().zip(b_words.iter()) {
        dst.copy_from_slice(&word.to_le_bytes());
    }
    Ok(pbkdf2_hmac_sha256(password, &b_bytes, 1, dk_len))
}

fn scrypt_ro_mix(block: &mut [u32], n: usize, r: usize) {
    let block_words = 32 * r;
    let mut v = vec![0_u32; n * block_words];
    let mut tmp = vec![0_u32; block_words];

    for i in 0..n {
        let start = i * block_words;
        v[start..start + block_words].copy_from_slice(block);
        scrypt_block_mix(block, &mut tmp, r);
        block.copy_from_slice(&tmp);
    }

    let integerify_idx = (2 * r - 1) * 16;
    let mask = n - 1;
    for _ in 0..n {
        // N은 2의 거듭제곱이며 메모리 상한상 u32 범위 내이므로 하위 32비트 마스킹이 정확하다.
        let j = (block[integerify_idx] as usize) & mask;
        let vj = &v[j * block_words..(j + 1) * block_words];
        for (dst, &v_word) in block.iter_mut().zip(vj.iter()) {
            *dst ^= v_word;
        }
        scrypt_block_mix(block, &mut tmp, r);
        block.copy_from_slice(&tmp);
    }
}

fn scrypt_block_mix(input: &[u32], output: &mut [u32], r: usize) {
    let num_blocks = 2 * r;
    let mut x = [0_u32; 16];
    let last_offset = (num_blocks - 1) * 16;
    x.copy_from_slice(&input[last_offset..last_offset + 16]);

    for i in 0..num_blocks {
        let src_offset = i * 16;
        for (slot, &word) in x.iter_mut().zip(input[src_offset..src_offset + 16].iter()) {
            *slot ^= word;
        }
        salsa20_8(&mut x);
        let dst_offset = if i % 2 == 0 {
            (i / 2) * 16
        } else {
            (r + i / 2) * 16
        };
        output[dst_offset..dst_offset + 16].copy_from_slice(&x);
    }
}

#[inline]
fn quarter_round(x: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
    x[b] ^= x[a].wrapping_add(x[d]).rotate_left(7);
    x[c] ^= x[b].wrapping_add(x[a]).rotate_left(9);
    x[d] ^= x[c].wrapping_add(x[b]).rotate_left(13);
    x[a] ^= x[d].wrapping_add(x[c]).rotate_left(18);
}

#[inline]
fn salsa20_8(state: &mut [u32; 16]) {
    let mut x = *state;
    for _ in 0..4 {
        quarter_round(&mut x, 0, 4, 8, 12);
        quarter_round(&mut x, 5, 9, 13, 1);
        quarter_round(&mut x, 10, 14, 2, 6);
        quarter_round(&mut x, 15, 3, 7, 11);

        quarter_round(&mut x, 0, 1, 2, 3);
        quarter_round(&mut x, 5, 6, 7, 4);
        quarter_round(&mut x, 10, 11, 8, 9);
        quarter_round(&mut x, 15, 12, 13, 14);
    }
    for (dst, &val) in state.iter_mut().zip(x.iter()) {
        *dst = dst.wrapping_add(val);
    }
}

fn parse_positive_usize(raw: &str) -> Option<usize> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    raw.parse::<usize>().ok().filter(|&v| v > 0)
}

fn decode_hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn decode_hex(hex: &str) -> Option<Vec<u8>> {
    if !hex.len().is_multiple_of(2) {
        return None;
    }
    let bytes = hex.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.as_chunks::<2>().0 {
        let hi = decode_hex_nibble(pair[0])?;
        let lo = decode_hex_nibble(pair[1])?;
        out.push((hi << 4) | lo);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::hex_encode;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct ParityVectors {
        sample_input: String,
        node_v2_default: String,
        node_v2_small: String,
        node_legacy: String,
        blocked_policy_samples: Vec<String>,
    }

    fn load_vectors() -> ParityVectors {
        let fixture_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/scrypt-parity-vectors.json");
        let raw = std::fs::read_to_string(fixture_path).expect("scrypt parity fixture");
        serde_json::from_str(&raw).expect("valid scrypt parity json")
    }

    fn node_salt() -> Vec<u8> {
        (0_u8..16).collect()
    }

    fn repeated_ascii(ch: char, count: usize) -> String {
        std::iter::repeat_n(ch, count).collect()
    }

    #[test]
    fn policy_and_bounds_match_nestjs() {
        let vectors = load_vectors();
        assert!(password_policy_error(&repeated_ascii('x', PASSWORD_MIN_CHARS - 1)).is_some());
        assert!(password_policy_error(&repeated_ascii('x', PASSWORD_MIN_CHARS)).is_none());
        assert!(password_policy_error(&repeated_ascii('a', 129)).is_some());
        assert!(password_policy_error(&repeated_ascii('가', 342)).is_some());
        let with_nul = format!("{}\0{}", repeated_ascii('a', 8), repeated_ascii('b', 8));
        assert!(password_policy_error(&with_nul).is_some());
        assert_eq!(
            vectors.blocked_policy_samples.len(),
            BLOCKED_POLICY_DIGESTS.len()
        );
        for blocked in &vectors.blocked_policy_samples {
            assert!(password_policy_error(blocked).is_some(), "blocked sample");
            assert!(
                password_policy_error(&format!("  {}  ", blocked.to_uppercase())).is_some(),
                "blocked uppercase sample"
            );
        }
        let empty_buf = Vec::<u8>::new();
        let empty_str = std::str::from_utf8(&empty_buf).expect("empty utf8");
        assert!(!is_password_verification_bounded(empty_str));
        let mut bounded_with_nul = repeated_ascii('h', 1);
        bounded_with_nul.push('\0');
        bounded_with_nul.push_str(&repeated_ascii('n', 1));
        assert!(!is_password_verification_bounded(&bounded_with_nul));
        assert!(is_password_verification_bounded(&repeated_ascii('a', 1)));
        assert!(is_password_verification_bounded(&repeated_ascii('a', 128)));
        assert!(!is_password_verification_bounded(&repeated_ascii('a', 129)));
    }

    #[test]
    fn scrypt_matches_rfc7914_vector_1() {
        let empty = Vec::<u8>::new();
        let dk = derive_scrypt(&empty, &empty, 16, 1, 1, 64).unwrap();
        assert_eq!(
            hex_encode(&dk),
            "77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906"
        );
    }

    #[test]
    fn scrypt_matches_node_v2_default_and_hash_format() {
        let vectors = load_vectors();
        let formatted = hash_password_with_salt(&vectors.sample_input, &node_salt()).unwrap();
        assert_eq!(formatted, vectors.node_v2_default);
        assert_eq!(
            verify_password(&vectors.sample_input, Some(&vectors.node_v2_default)),
            PasswordVerificationResult {
                valid: true,
                needs_rehash: false,
            }
        );
    }

    #[test]
    fn scrypt_verifies_rehash_case_and_rejects_malformed_inputs() {
        let vectors = load_vectors();
        let wrong_input = format!("{}-wrong", vectors.sample_input);
        assert_eq!(
            verify_password(&vectors.sample_input, Some(&vectors.node_v2_small)),
            PasswordVerificationResult {
                valid: true,
                needs_rehash: true,
            }
        );
        assert_eq!(
            verify_password(&wrong_input, Some(&vectors.node_v2_small)),
            PasswordVerificationResult::INVALID
        );
        assert_eq!(
            verify_password(
                &vectors.sample_input,
                Some("scrypt$v2$32768$8$1$64$AAECAwQFBgcICQoLDA0ODw$AA")
            ),
            PasswordVerificationResult::INVALID
        );
        assert_eq!(
            verify_password(
                &vectors.sample_input,
                Some("scrypt$v2$1000$8$1$32$AAECAwQFBgcICQoLDA0ODw$AA")
            ),
            PasswordVerificationResult::INVALID
        );
        assert_eq!(
            verify_password(&vectors.sample_input, Some("scrypt$v2$1024$8$1$32$AAEC$AA")),
            PasswordVerificationResult::INVALID
        );
        assert_eq!(
            verify_password(&vectors.sample_input, Some("not-a-valid-hash")),
            PasswordVerificationResult::INVALID
        );
        let probe_input = random_bytes(8).expect("entropy");
        let probe_salt = random_bytes(16).expect("entropy");
        assert!(derive_scrypt(&probe_input, &probe_salt, 0, 8, 1, 32).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 1, 8, 1, 32).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 3, 8, 1, 32).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 16, 0, 1, 32).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 16, 1, 0, 32).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 16, 1, 1, 0).is_err());
        assert!(derive_scrypt(&probe_input, &probe_salt, 131_072, 8, 1, 32).is_err());
    }

    #[test]
    fn scrypt_matches_node_legacy_hex_vector_and_dummy_is_invalid() {
        let vectors = load_vectors();
        assert_eq!(
            verify_password(&vectors.sample_input, Some(&vectors.node_legacy)),
            PasswordVerificationResult {
                valid: true,
                needs_rehash: true,
            }
        );
        assert_eq!(
            verify_password(&vectors.sample_input, None),
            PasswordVerificationResult::INVALID
        );
        assert_eq!(
            verify_password(&vectors.sample_input, Some("")),
            PasswordVerificationResult::INVALID
        );
    }
}
