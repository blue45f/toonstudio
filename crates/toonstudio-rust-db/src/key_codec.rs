#![forbid(unsafe_code)]
//! 순서 보존 memcomparable B+Tree 키 코덱 (`NULL`, 부호 있는 `INTEGER`, `REAL`, `TEXT`, `BLOB`, `UUID`, `DESC`).

use crate::record_codec::DbValue;
use crate::storage_traits::ToonDbError;

pub const TAG_NULL: u8 = 0x05;
pub const TAG_INT: u8 = 0x10;
pub const TAG_FLOAT: u8 = 0x15;
pub const TAG_UUID: u8 = 0x20;
pub const TAG_TEXT: u8 = 0x30;
pub const TAG_BLOB: u8 = 0x40;

#[derive(Debug, Clone, PartialEq)]
pub enum KeyPart<'a> {
    Null,
    Int64(i64),
    Float64(f64),
    Uuid(&'a [u8; 16]),
    Text(&'a str),
    Blob(&'a [u8]),
}

impl<'a> KeyPart<'a> {
    pub fn from_db_value(val: &'a DbValue) -> Result<Self, ToonDbError> {
        match val {
            DbValue::Null => Ok(Self::Null),
            DbValue::Int64(v) => Ok(Self::Int64(*v)),
            DbValue::Float64(v) => Ok(Self::Float64(*v)),
            DbValue::Text(s) => Ok(Self::Text(s.as_str())),
            DbValue::Blob(b) => Ok(Self::Blob(b.as_slice())),
            DbValue::F32Vec(vec) => Err(ToonDbError::TypeMismatch(format!(
                "벡터({})는 B+Tree 순서 보존 키로 인코딩할 수 없습니다",
                vec.len()
            ))),
        }
    }
}

/// 단일 키 값을 순서 보존(`ASC` 또는 비트 반전 `DESC`) 바이트 시퀀스로 인코딩한다.
pub fn encode_key_part(
    part: KeyPart<'_>,
    descending: bool,
    out: &mut Vec<u8>,
) -> Result<(), ToonDbError> {
    let start = out.len();
    match part {
        KeyPart::Null => out.push(TAG_NULL),
        KeyPart::Int64(v) => {
            out.push(TAG_INT);
            let ordered = (v as u64) ^ (1u64 << 63);
            out.extend_from_slice(&ordered.to_be_bytes());
        }
        KeyPart::Float64(v) => {
            out.push(TAG_FLOAT);
            let canonical = if v == 0.0 { 0.0_f64 } else { v };
            let bits = canonical.to_bits();
            let ordered = if (bits & (1u64 << 63)) != 0 {
                !bits
            } else {
                bits ^ (1u64 << 63)
            };
            out.extend_from_slice(&ordered.to_be_bytes());
        }
        KeyPart::Uuid(bytes) => {
            out.push(TAG_UUID);
            out.extend_from_slice(bytes);
        }
        KeyPart::Text(s) => {
            out.push(TAG_TEXT);
            encode_escaped_bytes(s.as_bytes(), out);
        }
        KeyPart::Blob(b) => {
            out.push(TAG_BLOB);
            encode_escaped_bytes(b, out);
        }
    }
    if descending {
        for b in &mut out[start..] {
            *b = !*b;
        }
    }
    Ok(())
}

pub fn encode_db_value_key(
    val: &DbValue,
    descending: bool,
    out: &mut Vec<u8>,
) -> Result<(), ToonDbError> {
    encode_key_part(KeyPart::from_db_value(val)?, descending, out)
}

pub fn encode_uuid_key(uuid: &[u8; 16], descending: bool, out: &mut Vec<u8>) {
    let start = out.len();
    out.push(TAG_UUID);
    out.extend_from_slice(uuid);
    if descending {
        for b in &mut out[start..] {
            *b = !*b;
        }
    }
}

pub fn decode_uuid_key(raw: &[u8], descending: bool) -> Option<[u8; 16]> {
    if raw.len() != 17 {
        return None;
    }
    let expected_tag = if descending { !TAG_UUID } else { TAG_UUID };
    if raw[0] != expected_tag {
        return None;
    }
    let mut uuid = [0u8; 16];
    for (dst, &src) in uuid.iter_mut().zip(&raw[1..17]) {
        *dst = if descending { !src } else { src };
    }
    Some(uuid)
}

/// 하이픈 포함 canonical UUID(`8-4-4-4-12`) 또는 32자리 16진수 문자열을 16바이트 배열로 파싱한다.
pub fn parse_uuid_bytes(raw: &str) -> Option<[u8; 16]> {
    let trimmed = raw.trim();
    let hex_only: String = if trimmed.len() == 36
        && trimmed.as_bytes().get(8) == Some(&b'-')
        && trimmed.as_bytes().get(13) == Some(&b'-')
        && trimmed.as_bytes().get(18) == Some(&b'-')
        && trimmed.as_bytes().get(23) == Some(&b'-')
    {
        let mut s = String::with_capacity(32);
        s.push_str(&trimmed[0..8]);
        s.push_str(&trimmed[9..13]);
        s.push_str(&trimmed[14..18]);
        s.push_str(&trimmed[19..23]);
        s.push_str(&trimmed[24..36]);
        s
    } else if trimmed.len() == 32 {
        trimmed.to_string()
    } else {
        return None;
    };
    if hex_only.len() != 32 || !hex_only.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut out = [0u8; 16];
    for (idx, slot) in out.iter_mut().enumerate() {
        let pair = &hex_only[(idx * 2)..(idx * 2 + 2)];
        *slot = u8::from_str_radix(pair, 16).ok()?;
    }
    Some(out)
}

/// 보조 인덱스 prefix(PK 제외)를 인코딩한다.
pub fn encode_index_prefix(
    values: &[DbValue],
    desc_flags: &[bool],
) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::with_capacity(values.len() * 16);
    for (idx, val) in values.iter().enumerate() {
        let desc = desc_flags.get(idx).copied().unwrap_or(false);
        encode_db_value_key(val, desc, &mut out)?;
    }
    Ok(out)
}

/// 보조 인덱스 전체 B+Tree 키(`[컬럼들...][PK tie-breaker]`)를 인코딩한다.
pub fn encode_secondary_index_key(
    values: &[DbValue],
    desc_flags: &[bool],
    pk_bytes: &[u8],
) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::with_capacity(values.len() * 16 + pk_bytes.len() + 4);
    for (idx, val) in values.iter().enumerate() {
        let desc = desc_flags.get(idx).copied().unwrap_or(false);
        encode_db_value_key(val, desc, &mut out)?;
    }
    out.push(0x01);
    out.extend_from_slice(pk_bytes);
    Ok(out)
}

/// 주어진 prefix로 시작하는 모든 키보다 엄격히 큰 최소 상한 바이트열을 계산한다.
pub fn prefix_upper_bound(prefix: &[u8]) -> Option<Vec<u8>> {
    let mut upper = prefix.to_vec();
    while let Some(last) = upper.pop() {
        if last < 0xff {
            upper.push(last + 1);
            return Some(upper);
        }
    }
    None
}

/// `ASC` 범위 스캔에서 `NULL`을 건너뛰는 비-NULL 시작 하한.
pub fn non_null_asc_start(prefix: &[u8]) -> Vec<u8> {
    let mut key = Vec::with_capacity(prefix.len() + 1);
    key.extend_from_slice(prefix);
    key.push(TAG_NULL + 1);
    key
}

/// `DESC` 범위 스캔에서 맨 뒤 `NULL`(`!TAG_NULL = 0xFA`) 직전에서 멈추는 비-NULL 배타 상한.
pub fn non_null_desc_end(prefix: &[u8]) -> Vec<u8> {
    let mut key = Vec::with_capacity(prefix.len() + 1);
    key.extend_from_slice(prefix);
    key.push(!TAG_NULL);
    key
}

fn encode_escaped_bytes(bytes: &[u8], out: &mut Vec<u8>) {
    for &b in bytes {
        if b == 0 {
            out.push(0x00);
            out.push(0x01);
        } else {
            out.push(b);
        }
    }
    out.push(0x00);
    out.push(0x00);
}
