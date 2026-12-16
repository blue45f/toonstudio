#![forbid(unsafe_code)]
//! PostgreSQL 호환 `TSJB` JSONB 바이너리 코덱, 정규화 직렬화 및 포함/경로 질의.

use crate::decimal::Decimal;
use crate::jsonb_parse::{parse_jsonb, JsonbNumber, JsonbValue};
use crate::record_codec::DbValue;
use crate::storage_traits::ToonDbError;
use std::collections::BTreeMap;

const JSONB_MAGIC: &[u8; 4] = b"TSJB";
const TAG_NULL: u8 = 0;
const TAG_FALSE: u8 = 1;
const TAG_TRUE: u8 = 2;
const TAG_INT64: u8 = 3;
const TAG_DEC_STR: u8 = 4;
const TAG_STRING: u8 = 5;
const TAG_ARRAY: u8 = 6;
const TAG_OBJECT: u8 = 7;

pub fn canonicalize_jsonb(raw: &str) -> Result<String, ToonDbError> {
    let val = parse_jsonb(raw)?;
    Ok(to_canonical_json_string(&val))
}

pub fn to_canonical_json_string(val: &JsonbValue) -> String {
    let mut out = String::new();
    write_canonical_json(val, &mut out);
    out
}

fn write_canonical_json(val: &JsonbValue, out: &mut String) {
    match val {
        JsonbValue::Null => out.push_str("null"),
        JsonbValue::Bool(true) => out.push_str("true"),
        JsonbValue::Bool(false) => out.push_str("false"),
        JsonbValue::Number(JsonbNumber::Int64(n)) => out.push_str(&n.to_string()),
        JsonbValue::Number(JsonbNumber::Decimal(d)) => out.push_str(&d.to_canonical_string()),
        JsonbValue::Number(JsonbNumber::RawFloat(s)) => out.push_str(s),
        JsonbValue::String(s) => write_escaped_json_str(s, out),
        JsonbValue::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical_json(item, out);
            }
            out.push(']');
        }
        JsonbValue::Object(map) => {
            let mut entries: Vec<(&String, &JsonbValue)> = map.iter().collect();
            // PostgreSQL jsonb는 키 길이 우선, 동일 길이면 UTF-8 바이트 순으로 정렬한다.
            entries.sort_by(|(a, _), (b, _)| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
            out.push('{');
            for (idx, (k, v)) in entries.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_escaped_json_str(k, out);
                out.push(':');
                write_canonical_json(v, out);
            }
            out.push('}');
        }
    }
}

fn write_escaped_json_str(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

pub fn encode_jsonb(val: &JsonbValue) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::from(*JSONB_MAGIC);
    encode_node(val, &mut out)?;
    Ok(out)
}

fn encode_node(val: &JsonbValue, out: &mut Vec<u8>) -> Result<(), ToonDbError> {
    match val {
        JsonbValue::Null => out.push(TAG_NULL),
        JsonbValue::Bool(false) => out.push(TAG_FALSE),
        JsonbValue::Bool(true) => out.push(TAG_TRUE),
        JsonbValue::Number(JsonbNumber::Int64(n)) => {
            out.push(TAG_INT64);
            out.extend_from_slice(&n.to_le_bytes());
        }
        JsonbValue::Number(JsonbNumber::Decimal(d)) => {
            out.push(TAG_DEC_STR);
            push_len_bytes(d.to_canonical_string().as_bytes(), out)?;
        }
        JsonbValue::Number(JsonbNumber::RawFloat(s)) => {
            out.push(TAG_DEC_STR);
            push_len_bytes(s.as_bytes(), out)?;
        }
        JsonbValue::String(s) => {
            out.push(TAG_STRING);
            push_len_bytes(s.as_bytes(), out)?;
        }
        JsonbValue::Array(items) => {
            out.push(TAG_ARRAY);
            let len = u32::try_from(items.len())
                .map_err(|_| ToonDbError::Serialization("JSONB 배열 크기 초과".into()))?;
            out.extend_from_slice(&len.to_le_bytes());
            for item in items {
                encode_node(item, out)?;
            }
        }
        JsonbValue::Object(map) => {
            out.push(TAG_OBJECT);
            let len = u32::try_from(map.len())
                .map_err(|_| ToonDbError::Serialization("JSONB 객체 키 개수 초과".into()))?;
            out.extend_from_slice(&len.to_le_bytes());
            for (k, v) in map {
                push_len_bytes(k.as_bytes(), out)?;
                encode_node(v, out)?;
            }
        }
    }
    Ok(())
}

fn push_len_bytes(b: &[u8], out: &mut Vec<u8>) -> Result<(), ToonDbError> {
    let len = u32::try_from(b.len())
        .map_err(|_| ToonDbError::Serialization("JSONB 문자열 길이 초과".into()))?;
    out.extend_from_slice(&len.to_le_bytes());
    out.extend_from_slice(b);
    Ok(())
}

pub fn decode_jsonb(bytes: &[u8]) -> Result<JsonbValue, ToonDbError> {
    if bytes.len() < 5 || &bytes[0..4] != JSONB_MAGIC {
        return Err(ToonDbError::Corrupted {
            context: "유효하지 않은 TSJB 매직입니다".into(),
        });
    }
    let mut pos = 4usize;
    let node = decode_node(bytes, &mut pos, 0)?;
    if pos != bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "TSJB 컨테이너 뒤에 잔여 바이트가 있습니다".into(),
        });
    }
    Ok(node)
}

fn decode_node(bytes: &[u8], pos: &mut usize, depth: usize) -> Result<JsonbValue, ToonDbError> {
    if depth > 64 {
        return Err(ToonDbError::Corrupted {
            context: "TSJB 디코딩 중첩 깊이 초과".into(),
        });
    }
    let tag = *bytes.get(*pos).ok_or_else(|| ToonDbError::Corrupted {
        context: "TSJB 태그 누락".into(),
    })?;
    *pos += 1;
    match tag {
        TAG_NULL => Ok(JsonbValue::Null),
        TAG_FALSE => Ok(JsonbValue::Bool(false)),
        TAG_TRUE => Ok(JsonbValue::Bool(true)),
        TAG_INT64 => {
            if *pos + 8 > bytes.len() {
                return Err(ToonDbError::Corrupted {
                    context: "TSJB i64 잘림".into(),
                });
            }
            let n = i64::from_le_bytes(bytes[*pos..*pos + 8].try_into().unwrap_or([0; 8]));
            *pos += 8;
            Ok(JsonbValue::Number(JsonbNumber::Int64(n)))
        }
        TAG_DEC_STR => {
            let s = read_len_str(bytes, pos)?;
            if let Ok(d) = Decimal::parse(&s) {
                Ok(JsonbValue::Number(JsonbNumber::Decimal(d)))
            } else {
                Ok(JsonbValue::Number(JsonbNumber::RawFloat(s)))
            }
        }
        TAG_STRING => Ok(JsonbValue::String(read_len_str(bytes, pos)?)),
        TAG_ARRAY => {
            let count = read_u32(bytes, pos)? as usize;
            if count > bytes.len().saturating_sub(*pos) {
                return Err(ToonDbError::Corrupted {
                    context: "TSJB 배열 요소 수 손상".into(),
                });
            }
            let mut items = Vec::with_capacity(count);
            for _ in 0..count {
                items.push(decode_node(bytes, pos, depth + 1)?);
            }
            Ok(JsonbValue::Array(items))
        }
        TAG_OBJECT => {
            let count = read_u32(bytes, pos)? as usize;
            if count > bytes.len().saturating_sub(*pos) {
                return Err(ToonDbError::Corrupted {
                    context: "TSJB 객체 키 개수 손상".into(),
                });
            }
            let mut map = BTreeMap::new();
            for _ in 0..count {
                let k = read_len_str(bytes, pos)?;
                let v = decode_node(bytes, pos, depth + 1)?;
                map.insert(k, v);
            }
            Ok(JsonbValue::Object(map))
        }
        other => Err(ToonDbError::Corrupted {
            context: format!("알 수 없는 TSJB 태그: {other}"),
        }),
    }
}

fn read_u32(bytes: &[u8], pos: &mut usize) -> Result<u32, ToonDbError> {
    if *pos + 4 > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "TSJB u32 잘림".into(),
        });
    }
    let v = u32::from_le_bytes(bytes[*pos..*pos + 4].try_into().unwrap_or([0; 4]));
    *pos += 4;
    Ok(v)
}

fn read_len_str(bytes: &[u8], pos: &mut usize) -> Result<String, ToonDbError> {
    let len = read_u32(bytes, pos)? as usize;
    let end = pos.checked_add(len).ok_or_else(|| ToonDbError::Corrupted {
        context: "TSJB 길이 오버플로".into(),
    })?;
    if end > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "TSJB 문자열 범위 초과".into(),
        });
    }
    let s = std::str::from_utf8(&bytes[*pos..end])
        .map_err(|_| ToonDbError::Corrupted {
            context: "TSJB UTF-8 손상".into(),
        })?
        .to_string();
    *pos = end;
    Ok(s)
}

pub fn jsonb_contains(haystack: &JsonbValue, needle: &JsonbValue) -> bool {
    match (haystack, needle) {
        (JsonbValue::Object(h), JsonbValue::Object(n)) => n
            .iter()
            .all(|(k, nv)| h.get(k).is_some_and(|hv| jsonb_contains(hv, nv))),
        (JsonbValue::Array(h), JsonbValue::Array(n)) => {
            n.iter().all(|nv| h.iter().any(|hv| jsonb_contains(hv, nv)))
        }
        _ => haystack == needle,
    }
}

pub fn jsonb_to_db_value(val: &JsonbValue) -> DbValue {
    match val {
        JsonbValue::Null => DbValue::Null,
        JsonbValue::Bool(b) => DbValue::Int64(i64::from(*b)),
        JsonbValue::Number(JsonbNumber::Int64(n)) => DbValue::Int64(*n),
        JsonbValue::Number(JsonbNumber::Decimal(d)) => DbValue::Float64(d.to_f64()),
        JsonbValue::Number(JsonbNumber::RawFloat(s)) => {
            DbValue::Float64(s.parse::<f64>().unwrap_or(0.0))
        }
        JsonbValue::String(s) => DbValue::Text(s.clone()),
        arr @ (JsonbValue::Array(_) | JsonbValue::Object(_)) => {
            DbValue::Text(to_canonical_json_string(arr))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonicalization_binary_roundtrip_and_contains() {
        let canon =
            canonicalize_jsonb(r#"{ "longKey": 1.500, "a": 1, "b": {"x": true} }"#).unwrap();
        assert_eq!(canon, r#"{"a":1,"b":{"x":true},"longKey":1.5}"#);

        let val = parse_jsonb(&canon).unwrap();
        let encoded = encode_jsonb(&val).unwrap();
        let decoded = decode_jsonb(&encoded).unwrap();
        assert_eq!(decoded, val);

        let sub = parse_jsonb(r#"{"b":{"x":true}}"#).unwrap();
        assert!(jsonb_contains(&decoded, &sub));
    }
}
