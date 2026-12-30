#![forbid(unsafe_code)]
//! `lib0` `Any` 태그 직렬화·역직렬화, `VarInt` 부호 있는 가변 정수, JSON 중첩 깊이 검증.

use super::codec::{Lib0Decoder, Lib0Encoder};
use super::YjsV1Error;

pub const MAX_ANY_NESTING_DEPTH: usize = 64;
pub const MAX_LIB0_SAFE_INT: u64 = 9_007_199_254_740_991; // 2^53 - 1

const ANY_TAG_BYTES: u8 = 116;
const ANY_TAG_ARRAY: u8 = 117;
const ANY_TAG_OBJECT: u8 = 118;
const ANY_TAG_STRING: u8 = 119;
const ANY_TAG_BOOL_TRUE: u8 = 120;
const ANY_TAG_BOOL_FALSE: u8 = 121;
const ANY_TAG_BIGINT64: u8 = 122;
const ANY_TAG_FLOAT64: u8 = 123;
const ANY_TAG_FLOAT32: u8 = 124;
const ANY_TAG_INT: u8 = 125;
const ANY_TAG_NULL: u8 = 126;
const ANY_TAG_UNDEFINED: u8 = 127;

/// `lib0/encoding.js` `writeAny` / `decoding.js` `readAny`와 바이트 단위로 일치하는 값 표현.
/// 부동소수는 IEEE-754 빅엔디안 비트(`u32`/`u64`)로 보관해 `-0.0`, NaN 페이로드, 서브노멀을 무손실 보존하고,
/// 객체는 `Vec<(String, Lib0Any)>`로 키 순서를 그대로 유지한다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Lib0Any {
    Undefined,
    Null,
    Int { negative: bool, magnitude: u64 },
    Float32(u32),
    Float64(u64),
    BigInt64(i64),
    Bool(bool),
    String(String),
    Object(Vec<(String, Lib0Any)>),
    Array(Vec<Lib0Any>),
    Bytes(Vec<u8>),
}

pub(crate) fn read_var_int(dec: &mut Lib0Decoder<'_>) -> Result<(bool, u64), YjsV1Error> {
    let first = dec.read_u8()?;
    let negative = (first & 0x40) != 0;
    let mut mag = u128::from(first & 0x3f);
    if (first & 0x80) == 0 {
        return Ok((negative, mag as u64));
    }
    let mut shift = 6u32;
    loop {
        let byte = dec.read_u8()?;
        if shift >= 64 {
            return Err(YjsV1Error::Overflow);
        }
        mag = mag
            .checked_add(u128::from(byte & 0x7f) << shift)
            .ok_or(YjsV1Error::Overflow)?;
        if mag > u128::from(MAX_LIB0_SAFE_INT) {
            return Err(YjsV1Error::Overflow);
        }
        if (byte & 0x80) == 0 {
            return Ok((negative, mag as u64));
        }
        shift += 7;
    }
}

pub(crate) fn write_var_int(
    enc: &mut Lib0Encoder,
    negative: bool,
    mut magnitude: u64,
) -> Result<(), YjsV1Error> {
    if magnitude > MAX_LIB0_SAFE_INT {
        return Err(YjsV1Error::Overflow);
    }
    let cont = if magnitude > 0x3f { 0x80 } else { 0 };
    let sign = if negative { 0x40 } else { 0 };
    enc.write_u8(cont | sign | ((magnitude & 0x3f) as u8));
    magnitude >>= 6;
    while magnitude > 0 {
        let mut byte = (magnitude & 0x7f) as u8;
        magnitude >>= 7;
        if magnitude > 0 {
            byte |= 0x80;
        }
        enc.write_u8(byte);
    }
    Ok(())
}

pub(crate) fn read_any(dec: &mut Lib0Decoder<'_>, depth: usize) -> Result<Lib0Any, YjsV1Error> {
    let tag = dec.read_u8()?;
    match tag {
        ANY_TAG_UNDEFINED => Ok(Lib0Any::Undefined),
        ANY_TAG_NULL => Ok(Lib0Any::Null),
        ANY_TAG_INT => {
            let (negative, magnitude) = read_var_int(dec)?;
            Ok(Lib0Any::Int {
                negative,
                magnitude,
            })
        }
        ANY_TAG_FLOAT32 => {
            let raw = dec.read_exact_array::<4>()?;
            Ok(Lib0Any::Float32(u32::from_be_bytes(raw)))
        }
        ANY_TAG_FLOAT64 => {
            let raw = dec.read_exact_array::<8>()?;
            Ok(Lib0Any::Float64(u64::from_be_bytes(raw)))
        }
        ANY_TAG_BIGINT64 => {
            let raw = dec.read_exact_array::<8>()?;
            Ok(Lib0Any::BigInt64(i64::from_be_bytes(raw)))
        }
        ANY_TAG_BOOL_FALSE => Ok(Lib0Any::Bool(false)),
        ANY_TAG_BOOL_TRUE => Ok(Lib0Any::Bool(true)),
        ANY_TAG_STRING => Ok(Lib0Any::String(dec.read_var_string()?)),
        ANY_TAG_OBJECT => {
            if depth >= MAX_ANY_NESTING_DEPTH {
                return Err(YjsV1Error::NestingTooDeep);
            }
            let len = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
            if len > dec.remaining() / 2 {
                return Err(YjsV1Error::Truncated);
            }
            let mut entries = Vec::with_capacity(len.min(1024));
            for _ in 0..len {
                let key = dec.read_var_string()?;
                let val = read_any(dec, depth + 1)?;
                entries.push((key, val));
            }
            Ok(Lib0Any::Object(entries))
        }
        ANY_TAG_ARRAY => {
            if depth >= MAX_ANY_NESTING_DEPTH {
                return Err(YjsV1Error::NestingTooDeep);
            }
            let len = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
            if len > dec.remaining() {
                return Err(YjsV1Error::Truncated);
            }
            let mut items = Vec::with_capacity(len.min(1024));
            for _ in 0..len {
                items.push(read_any(dec, depth + 1)?);
            }
            Ok(Lib0Any::Array(items))
        }
        ANY_TAG_BYTES => Ok(Lib0Any::Bytes(dec.read_var_bytes()?.to_vec())),
        other => Err(YjsV1Error::InvalidAnyTag(other)),
    }
}

pub(crate) fn write_any(
    enc: &mut Lib0Encoder,
    value: &Lib0Any,
    depth: usize,
) -> Result<(), YjsV1Error> {
    match value {
        Lib0Any::Undefined => enc.write_u8(ANY_TAG_UNDEFINED),
        Lib0Any::Null => enc.write_u8(ANY_TAG_NULL),
        Lib0Any::Int {
            negative,
            magnitude,
        } => {
            enc.write_u8(ANY_TAG_INT);
            write_var_int(enc, *negative, *magnitude)?;
        }
        Lib0Any::Float32(bits) => {
            enc.write_u8(ANY_TAG_FLOAT32);
            enc.write_bytes(&bits.to_be_bytes());
        }
        Lib0Any::Float64(bits) => {
            enc.write_u8(ANY_TAG_FLOAT64);
            enc.write_bytes(&bits.to_be_bytes());
        }
        Lib0Any::BigInt64(num) => {
            enc.write_u8(ANY_TAG_BIGINT64);
            enc.write_bytes(&num.to_be_bytes());
        }
        Lib0Any::Bool(false) => enc.write_u8(ANY_TAG_BOOL_FALSE),
        Lib0Any::Bool(true) => enc.write_u8(ANY_TAG_BOOL_TRUE),
        Lib0Any::String(s) => {
            enc.write_u8(ANY_TAG_STRING);
            enc.write_var_string(s);
        }
        Lib0Any::Object(entries) => {
            if depth >= MAX_ANY_NESTING_DEPTH {
                return Err(YjsV1Error::NestingTooDeep);
            }
            enc.write_u8(ANY_TAG_OBJECT);
            enc.write_var_uint(entries.len() as u64);
            for (k, v) in entries {
                enc.write_var_string(k);
                write_any(enc, v, depth + 1)?;
            }
        }
        Lib0Any::Array(items) => {
            if depth >= MAX_ANY_NESTING_DEPTH {
                return Err(YjsV1Error::NestingTooDeep);
            }
            enc.write_u8(ANY_TAG_ARRAY);
            enc.write_var_uint(items.len() as u64);
            for item in items {
                write_any(enc, item, depth + 1)?;
            }
        }
        Lib0Any::Bytes(bytes) => {
            enc.write_u8(ANY_TAG_BYTES);
            enc.write_var_bytes(bytes);
        }
    }
    Ok(())
}

/// `ContentJSON`/`ContentEmbed`/`ContentFormat`의 원문 JSON 문자열을 검증하고 중첩 깊이를 제한한다.
pub(crate) fn validate_json_str(raw: &str, allow_undefined: bool) -> Result<(), YjsV1Error> {
    if allow_undefined && raw == "undefined" {
        return Ok(());
    }
    let bytes = raw.as_bytes();
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for &b in bytes {
        if in_string {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_string = false;
            }
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'{' | b'[' => {
                depth += 1;
                if depth > MAX_ANY_NESTING_DEPTH {
                    return Err(YjsV1Error::NestingTooDeep);
                }
            }
            b'}' | b']' => {
                depth = depth.checked_sub(1).ok_or(YjsV1Error::InvalidJson)?;
            }
            _ => {}
        }
    }
    if in_string || depth != 0 {
        return Err(YjsV1Error::InvalidJson);
    }
    serde_json::from_str::<serde_json::Value>(raw).map_err(|_| YjsV1Error::InvalidJson)?;
    Ok(())
}
