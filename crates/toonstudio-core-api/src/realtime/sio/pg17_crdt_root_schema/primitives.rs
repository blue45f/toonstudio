#![forbid(unsafe_code)]
//! `studio-crdt-root-schema-primitives.ts` 및 `studio-crdt-identifiers.ts` 1:1 Rust 포트.

use std::collections::{BTreeMap, BTreeSet};

use crate::realtime::sio::room_types::{has_control_char, utf16_len};

use super::doc_model::{YMapData, YVal};

pub const STUDIO_CRDT_SCENE_INDEX_ROOT: &str = "scene-elements";
pub const STUDIO_CRDT_PAGE_INDEX_ROOT: &str = "studio-pages";
pub const STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT: &str = "layer-groups";
pub const STUDIO_CRDT_SCENE_ROOT_PREFIX: &str = "scene-element:";
pub const STUDIO_CRDT_PAGE_ROOT_PREFIX: &str = "studio-page:";
pub const STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX: &str = "layer-group:";
pub const STUDIO_CRDT_PAGE_ORDER_ROOT: &str = "page-order";
pub const STUDIO_CRDT_DELETION_OPS_ROOT: &str = "studio-deletion-ops";
pub const STUDIO_CRDT_DELETION_ACKS_ROOT: &str = "studio-deletion-acks";
pub const STUDIO_BG3D_BUNDLE_REVISIONS_ROOT: &str = "studio-bg3d-bundle-revisions-v1";
pub const STUDIO_BG3D_BUNDLE_ACTIVE_ROOT: &str = "studio-bg3d-bundle-active-v1";
pub const STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT: &str = "studio-shared-3d-stage-records-v1";
pub const STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT: &str =
    "studio-shared-3d-stage-visibility-receipts-v1";
pub const STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX: &str = "studio-shared-3d-stage-record:";
pub const STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX: &str =
    "studio-shared-3d-stage-visibility-receipt:";

pub const STUDIO_CRDT_SCENE_PAYLOAD_MAX_BYTES: usize = 16 * 1_024;
pub const STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES: usize = 8 * 1_024;
pub const STUDIO_CRDT_LAYER_GROUP_PAYLOAD_MAX_BYTES: usize = 2 * 1_024;
pub const STUDIO_CRDT_COLLECTION_MAX_ENTRIES: usize = 100_000;
pub const STUDIO_CRDT_LAYER_GROUP_MAX_ENTRIES: usize = 4_096;
pub const STUDIO_CRDT_ACTIVE_ORDER_ENTRY_MAX_COUNT: usize = 256;
pub const STUDIO_CRDT_JSON_MAX_DEPTH: usize = 10;
pub const STUDIO_CRDT_JSON_MAX_ENTRIES: usize = 4_096;
pub const STUDIO_CRDT_JSON_MAX_STRING_LENGTH: usize = 64 * 1_024;
pub const STUDIO_CRDT_MAX_COORDINATE: f64 = 10_000_000.0;
pub const STUDIO_CRDT_DELETION_TARGET_MAX_LENGTH: usize = 384;
pub const MAX_SAFE_INTEGER_F64: f64 = 9_007_199_254_740_991.0;

pub fn is_bounded_studio_crdt_id(value: &str) -> bool {
    let len = utf16_len(value);
    len > 0 && len <= 160 && !has_control_char(value)
}

pub fn is_bounded_studio_crdt_id_val(value: &YVal) -> Option<&str> {
    let s = value.as_str()?;
    is_bounded_studio_crdt_id(s).then_some(s)
}

pub fn finite_number_in_range(value: &YVal, minimum: f64, maximum: f64) -> bool {
    let Some(n) = value.as_f64() else {
        return false;
    };
    n.is_finite() && n >= minimum && n <= maximum
}

pub fn is_safe_integer_f64(n: f64) -> bool {
    n.is_finite() && n.fract() == 0.0 && n.abs() <= MAX_SAFE_INTEGER_F64
}

pub fn is_safe_integer_val(value: &YVal) -> Option<i64> {
    let n = value.as_f64()?;
    is_safe_integer_f64(n).then_some(n as i64)
}

pub fn is_negative_zero(n: f64) -> bool {
    n == 0.0 && n.is_sign_negative()
}

pub fn bounded_string(value: &YVal, maximum: usize) -> Option<&str> {
    let s = value.as_str()?;
    (utf16_len(s) <= maximum && !s.contains('\0')).then_some(s)
}

pub fn bounded_exact_text(value: &YVal, maximum: usize) -> Option<&str> {
    let s = value.as_str()?;
    let len = utf16_len(s);
    (len > 0 && len <= maximum && !has_control_char(s)).then_some(s)
}

pub fn is_exact_json_object<'a>(
    value: &'a YVal,
    required_keys: &[&str],
) -> Option<&'a [(String, YVal)]> {
    let entries = value.as_object()?;
    if entries.len() != required_keys.len() {
        return None;
    }
    if entries
        .iter()
        .all(|(k, _)| required_keys.contains(&k.as_str()))
    {
        Some(entries)
    } else {
        None
    }
}

pub fn has_only_json_keys(entries: &[(String, YVal)], allowed: &[&str]) -> bool {
    entries.iter().all(|(k, _)| allowed.contains(&k.as_str()))
}

pub fn has_only_map_keys(record: &YMapData, allowed: &[&str]) -> bool {
    record.keys().all(|k| allowed.contains(&k))
}

fn check_bounded_json_value(value: &YVal, entries: &mut usize, depth: usize) -> bool {
    *entries += 1;
    if depth > STUDIO_CRDT_JSON_MAX_DEPTH || *entries > STUDIO_CRDT_JSON_MAX_ENTRIES {
        return false;
    }
    match value {
        YVal::Null | YVal::Bool(_) => true,
        YVal::Number(n) => n.is_finite(),
        YVal::String(s) => utf16_len(s) <= STUDIO_CRDT_JSON_MAX_STRING_LENGTH && !s.contains('\0'),
        YVal::Array(items) => items
            .iter()
            .all(|item| check_bounded_json_value(item, entries, depth + 1)),
        YVal::Object(pairs) => pairs.iter().all(|(k, v)| {
            let klen = utf16_len(k);
            klen > 0
                && klen <= 512
                && !k.contains('\0')
                && check_bounded_json_value(v, entries, depth + 1)
        }),
        YVal::Undefined
        | YVal::YMap(_)
        | YVal::YArray(_)
        | YVal::OtherYType
        | YVal::NonJson => false,
    }
}

pub fn is_bounded_json_value(value: &YVal) -> bool {
    let mut entries = 0usize;
    check_bounded_json_value(value, &mut entries, 0)
}

/// JS `JSON.stringify`와 동일한 콤팩트 표현(정수 실수는 `1`로 출력, `-0`은 `0`으로 출력).
pub(crate) fn write_js_json(value: &YVal, out: &mut String) -> bool {
    match value {
        YVal::Null => out.push_str("null"),
        YVal::Bool(true) => out.push_str("true"),
        YVal::Bool(false) => out.push_str("false"),
        YVal::Number(n) => {
            if !n.is_finite() {
                return false;
            }
            if *n == 0.0 {
                out.push('0');
            } else if is_safe_integer_f64(*n) {
                let mut buf = itoa::Buffer::new();
                out.push_str(buf.format(*n as i64));
            } else {
                let Ok(encoded) = serde_json::to_string(n) else {
                    return false;
                };
                out.push_str(&encoded);
            }
        }
        YVal::String(s) => {
            let Ok(encoded) = serde_json::to_string(s) else {
                return false;
            };
            out.push_str(&encoded);
        }
        YVal::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                if !write_js_json(item, out) {
                    return false;
                }
            }
            out.push(']');
        }
        YVal::Object(entries) => {
            out.push('{');
            let mut first = true;
            for (k, v) in entries {
                if matches!(v, YVal::Undefined) {
                    continue;
                }
                if !first {
                    out.push(',');
                }
                first = false;
                let Ok(encoded_key) = serde_json::to_string(k) else {
                    return false;
                };
                out.push_str(&encoded_key);
                out.push(':');
                if !write_js_json(v, out) {
                    return false;
                }
            }
            out.push('}');
        }
        YVal::Undefined
        | YVal::YMap(_)
        | YVal::YArray(_)
        | YVal::OtherYType
        | YVal::NonJson => return false,
    }
    true
}

pub fn stringify_js_json(value: &YVal) -> Option<String> {
    let mut out = String::new();
    write_js_json(value, &mut out).then_some(out)
}

pub fn encoded_json_byte_length(value: &YVal) -> Option<usize> {
    stringify_js_json(value).map(|s| s.len())
}

/// ECMA-262 `encodeURIComponent` 1:1 구현.
pub fn js_encode_uri_component(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')')
        {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

/// ECMA-262 `decodeURIComponent` 1:1 구현.
pub fn js_decode_uri_component(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut idx = 0usize;
    while idx < bytes.len() {
        if bytes[idx] == b'%' {
            let hi = hex_nibble(*bytes.get(idx + 1)?)?;
            let lo = hex_nibble(*bytes.get(idx + 2)?)?;
            out.push((hi << 4) | lo);
            idx += 3;
        } else {
            out.push(bytes[idx]);
            idx += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn canonical_reserved_root_id(root_name: &str, prefix: &str) -> Option<String> {
    let encoded_id = root_name.strip_prefix(prefix)?;
    if encoded_id.is_empty() {
        return None;
    }
    let id = js_decode_uri_component(encoded_id)?;
    (is_bounded_studio_crdt_id(&id) && js_encode_uri_component(&id) == encoded_id).then_some(id)
}

/// UTF-16 코드 유닛 길이 기반 복합 키 `<len1>:<part1><len2>:<part2>` 파서.
pub fn parse_utf16_composite_key(key: &str) -> Option<(String, String)> {
    let u16_len = utf16_len(key);
    if !(5..=328).contains(&u16_len) {
        return None;
    }
    let units: Vec<u16> = key.encode_utf16().collect();
    let read_part = |offset: usize| -> Option<(String, usize)> {
        let colon_pos = units.get(offset..)?.iter().position(|&u| u == u16::from(b':'))? + offset;
        let len_units = &units[offset..colon_pos];
        if len_units.is_empty() {
            return None;
        }
        let len_str = String::from_utf16(len_units).ok()?;
        if !is_canonical_nonneg_decimal(&len_str) {
            return None;
        }
        let part_len = len_str.parse::<usize>().ok()?;
        if part_len == 0 || part_len > 160 {
            return None;
        }
        let start = colon_pos + 1;
        let end = start.checked_add(part_len)?;
        if end > units.len() {
            return None;
        }
        let val = String::from_utf16(&units[start..end]).ok()?;
        Some((val, end))
    };
    let (first, next) = read_part(0)?;
    let (second, end) = read_part(next)?;
    if end != units.len() {
        return None;
    }
    let canonical = format!("{}:{}{}:{}", utf16_len(&first), first, utf16_len(&second), second);
    (canonical == key).then_some((first, second))
}

pub fn is_canonical_nonneg_decimal(s: &str) -> bool {
    if s == "0" {
        return true;
    }
    let bytes = s.as_bytes();
    !bytes.is_empty() && (b'1'..=b'9').contains(&bytes[0]) && bytes.iter().all(u8::is_ascii_digit)
}

pub fn is_lowercase_hex(s: &str, exact_len: usize) -> bool {
    s.len() == exact_len
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn is_hex_color_6(s: &str, case_insensitive: bool) -> bool {
    let Some(rest) = s.strip_prefix('#') else {
        return false;
    };
    if rest.len() != 6 {
        return false;
    }
    if case_insensitive {
        rest.bytes().all(|b| b.is_ascii_hexdigit())
    } else {
        rest.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
}

pub fn is_sha256_prefixed(s: &str) -> bool {
    s.strip_prefix("sha256:")
        .is_some_and(|hex| is_lowercase_hex(hex, 64))
}

/// `readReservedProperties` 1:1 포트.
/// `base:` / `prop:` / `unset:` 규칙을 적용해 유효 속성을 산출하고, 최종 트리 전체에 대해
/// 4,096-엔트리 공용 JSON 예산을 재검증한다.
pub fn read_reserved_properties(
    record: &YMapData,
    allowed_properties: &[&str],
    metadata_keys: &[&str],
) -> Option<BTreeMap<String, YVal>> {
    let mut baseline: BTreeMap<String, YVal> = BTreeMap::new();
    let mut properties: BTreeMap<String, YVal> = BTreeMap::new();
    let mut unset: BTreeSet<String> = BTreeSet::new();

    for (key, value) in record.iter() {
        if metadata_keys.contains(&key) {
            continue;
        }
        let (prefix, property) = if let Some(p) = key.strip_prefix("base:") {
            ("base:", p)
        } else if let Some(p) = key.strip_prefix("prop:") {
            ("prop:", p)
        } else {
            let p = key.strip_prefix("unset:")?;
            ("unset:", p)
        };
        if !allowed_properties.contains(&property) {
            return None;
        }
        if prefix == "unset:" {
            let b = value.as_bool()?;
            if b {
                unset.insert(property.to_owned());
            }
            continue;
        }
        if !is_bounded_json_value(value) {
            return None;
        }
        if property == "frameClipId" && is_bounded_studio_crdt_id_val(value).is_none() {
            return None;
        }
        if prefix == "base:" {
            baseline.insert(property.to_owned(), value.clone());
        } else {
            properties.insert(property.to_owned(), value.clone());
        }
    }

    let mut effective = baseline;
    for (k, v) in properties {
        effective.insert(k, v);
    }
    for prop in &unset {
        effective.remove(prop);
    }
    let as_obj = YVal::Object(
        effective
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
    );
    is_bounded_json_value(&as_obj).then_some(effective)
}

pub fn props_map_to_yval(props: &BTreeMap<String, YVal>) -> YVal {
    YVal::Object(props.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
}
