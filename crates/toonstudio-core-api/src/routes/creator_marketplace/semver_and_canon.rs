#![forbid(unsafe_code)]
//! 엄격 SemVer 2.0 파서/비교기, 정규화 JSON 직렬화 및 portable payload 안전성 검사기.

use std::cmp::Ordering;
use std::collections::HashSet;

use serde_json::{Map, Value};

const SEMVER_MAX_CHARS: usize = 40;
const PORTABLE_MAX_DEPTH: usize = 12;
const PORTABLE_MAX_NODES: usize = 4_096;
const PORTABLE_MAX_ARRAY_LEN: usize = 256;
const PORTABLE_MAX_STR_LEN: usize = 1_000;
const CANON_MAX_DEPTH: usize = 64;
const CANON_MAX_NODES: usize = 100_000;

pub fn runtime_for_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "asset" => Some("studio-procedural-asset-v1"),
        "brush" => Some("studio-brush-v1"),
        "filter" => Some("studio-filter-v1"),
        "palette" => Some("studio-palette-v1"),
        "template" => Some("studio-template-v1"),
        "3d-preset" => Some("studio-bg3d-preset-v1"),
        "3d-asset" => Some("studio-3d-asset-v1"),
        _ => None,
    }
}

pub fn builtin_prefix_for_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "asset" => Some("studio-asset:"),
        "template" => Some("studio-scene-template:"),
        "3d-preset" => Some("studio-bg3d-preset:"),
        "3d-asset" => Some("studio-3d-asset:"),
        _ => None,
    }
}

pub fn media_type_for_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "asset" => Some("application/vnd.toonstudio.asset+json"),
        "brush" => Some("application/vnd.toonstudio.brush+json"),
        "filter" => Some("application/vnd.toonstudio.filter+json"),
        "palette" => Some("application/vnd.toonstudio.palette+json"),
        "template" => Some("application/vnd.toonstudio.template+json"),
        "3d-preset" => Some("application/vnd.toonstudio.3d-preset+json"),
        "3d-asset" => Some("application/vnd.toonstudio.3d-asset+json"),
        _ => None,
    }
}

pub fn is_valid_resource_key(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 160
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'/' | b'-'))
}

pub fn is_valid_stable_id(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 160
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'/' | b'-'))
}

pub fn is_valid_https_url(s: &str) -> bool {
    s.len() <= 500
        && s.starts_with("https://")
        && url::Url::parse(s).is_ok_and(|u| u.scheme() == "https" && u.host_str().is_some())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSemver {
    pub major: String,
    pub minor: String,
    pub patch: String,
    pub prerelease: Vec<String>,
}

fn is_no_leading_zero_uint(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.iter().all(u8::is_ascii_digit)
        && (bytes.len() == 1 || bytes[0] != b'0')
}

fn is_valid_ident_chars(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn parse_strict_semver(raw: &str) -> Option<ParsedSemver> {
    if raw.is_empty() || raw.len() > SEMVER_MAX_CHARS {
        return None;
    }
    let (without_build, build_opt) = match raw.split_once('+') {
        Some((l, r)) => (l, Some(r)),
        None => (raw, None),
    };
    if let Some(build) = build_opt {
        if build.is_empty() || !build.split('.').all(is_valid_ident_chars) {
            return None;
        }
    }
    let (core_str, pre_opt) = match without_build.split_once('-') {
        Some((l, r)) => (l, Some(r)),
        None => (without_build, None),
    };
    let mut parts = core_str.split('.');
    let major = parts.next()?;
    let minor = parts.next()?;
    let patch = parts.next()?;
    if parts.next().is_some()
        || !is_no_leading_zero_uint(major)
        || !is_no_leading_zero_uint(minor)
        || !is_no_leading_zero_uint(patch)
    {
        return None;
    }
    let mut prerelease = Vec::new();
    if let Some(pre) = pre_opt {
        if pre.is_empty() {
            return None;
        }
        for ident in pre.split('.') {
            if !is_valid_ident_chars(ident) {
                return None;
            }
            if ident.bytes().all(|b| b.is_ascii_digit()) && !is_no_leading_zero_uint(ident) {
                return None;
            }
            prerelease.push(ident.to_string());
        }
    }
    Some(ParsedSemver {
        major: major.to_string(),
        minor: minor.to_string(),
        patch: patch.to_string(),
        prerelease,
    })
}

pub fn is_valid_semver(raw: &str) -> bool {
    parse_strict_semver(raw).is_some()
}

fn cmp_decimal_uint(a: &str, b: &str) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

pub fn compare_semver(left: &str, right: &str) -> Result<Ordering, &'static str> {
    let a = parse_strict_semver(left).ok_or("invalid-left-semver")?;
    let b = parse_strict_semver(right).ok_or("invalid-right-semver")?;
    let core_cmp = cmp_decimal_uint(&a.major, &b.major)
        .then_with(|| cmp_decimal_uint(&a.minor, &b.minor))
        .then_with(|| cmp_decimal_uint(&a.patch, &b.patch));
    if core_cmp != Ordering::Equal {
        return Ok(core_cmp);
    }
    match (a.prerelease.is_empty(), b.prerelease.is_empty()) {
        (true, true) => Ok(Ordering::Equal),
        (true, false) => Ok(Ordering::Greater),
        (false, true) => Ok(Ordering::Less),
        (false, false) => {
            for (li, ri) in a.prerelease.iter().zip(b.prerelease.iter()) {
                if li == ri {
                    continue;
                }
                let l_num = li.bytes().all(|c| c.is_ascii_digit());
                let r_num = ri.bytes().all(|c| c.is_ascii_digit());
                return Ok(match (l_num, r_num) {
                    (true, true) => cmp_decimal_uint(li, ri),
                    (true, false) => Ordering::Less,
                    (false, true) => Ordering::Greater,
                    (false, false) => li.cmp(ri),
                });
            }
            Ok(a.prerelease.len().cmp(&b.prerelease.len()))
        }
    }
}

pub fn canonicalize_json(value: &Value) -> Result<String, &'static str> {
    let mut out = String::new();
    let mut visited = 0usize;
    canonicalize_inner(value, 0, &mut visited, &mut out)?;
    Ok(out)
}

fn canonicalize_inner(
    value: &Value,
    depth: usize,
    visited: &mut usize,
    out: &mut String,
) -> Result<(), &'static str> {
    *visited += 1;
    if *visited > CANON_MAX_NODES || depth > CANON_MAX_DEPTH {
        return Err("canonical-limit-exceeded");
    }
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => {
            if n.as_f64().is_some_and(|f| !f.is_finite()) {
                return Err("non-finite-number");
            }
            out.push_str(&serde_json::to_string(n).map_err(|_| "num-ser")?);
        }
        Value::String(s) => out.push_str(&serde_json::to_string(s).map_err(|_| "str-ser")?),
        Value::Array(arr) => {
            out.push('[');
            for (idx, item) in arr.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                canonicalize_inner(item, depth + 1, visited, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by_key(|(a, _)| *a);
            out.push('{');
            for (idx, (k, v)) in entries.into_iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).map_err(|_| "key-ser")?);
                out.push(':');
                canonicalize_inner(v, depth + 1, visited, out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

fn has_ascii_control(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

fn has_uri_scheme_prefix(s: &str) -> bool {
    let trimmed = s.trim();
    if trimmed.starts_with("//") || trimmed.starts_with("\\\\") {
        return true;
    }
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    for &b in &bytes[1..] {
        if b == b':' {
            return true;
        }
        if !(b.is_ascii_alphanumeric() || matches!(b, b'+' | b'.' | b'-')) {
            return false;
        }
    }
    false
}

fn is_valid_portable_key(key: &str) -> bool {
    let bytes = key.as_bytes();
    if bytes.is_empty()
        || bytes.len() > 80
        || !bytes[0].is_ascii_alphabetic()
        || !bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
    {
        return false;
    }
    !matches!(
        key.to_ascii_lowercase().as_str(),
        "dataurl"
            | "data-url"
            | "data_url"
            | "base64"
            | "binary"
            | "blob"
            | "remoteurl"
            | "remote-url"
            | "remote_url"
    )
}

pub fn inspect_portable_payload(value: &Value) -> Result<(), &'static str> {
    let mut visited = 0usize;
    inspect_portable_inner(value, 0, &mut visited)
}

fn inspect_portable_inner(
    value: &Value,
    depth: usize,
    visited: &mut usize,
) -> Result<(), &'static str> {
    *visited += 1;
    if *visited > PORTABLE_MAX_NODES {
        return Err("portable JSON 항목 수가 너무 많아요.");
    }
    if depth > PORTABLE_MAX_DEPTH {
        return Err("portable JSON 중첩 깊이가 너무 커요.");
    }
    match value {
        Value::Null | Value::Bool(_) => Ok(()),
        Value::Number(n) => {
            if n.as_f64().is_some_and(|f| !f.is_finite()) {
                return Err("portable JSON 숫자는 유한해야 해요.");
            }
            Ok(())
        }
        Value::String(s) => {
            if s.chars().count() > PORTABLE_MAX_STR_LEN
                || has_ascii_control(s)
                || has_uri_scheme_prefix(s)
            {
                return Err("portable JSON에는 제어문자, URI scheme 또는 원격 참조를 넣을 수 없어요.");
            }
            Ok(())
        }
        Value::Array(arr) => {
            if arr.len() > PORTABLE_MAX_ARRAY_LEN {
                return Err("portable JSON 배열 항목이 너무 많아요.");
            }
            for item in arr {
                inspect_portable_inner(item, depth + 1, visited)?;
            }
            Ok(())
        }
        Value::Object(map) => {
            for (k, v) in map {
                if !is_valid_portable_key(k) {
                    return Err("portable JSON 키 형식이 올바르지 않거나 금지된 필드예요.");
                }
                inspect_portable_inner(v, depth + 1, visited)?;
            }
            Ok(())
        }
    }
}

pub fn inspect_kind_definition(kind: &str, def: &Map<String, Value>) -> Result<(), &'static str> {
    if def.is_empty() {
        return Err("portable JSON definition은 비어 있지 않은 일반 객체여야 해요.");
    }
    match kind {
        "brush" => {
            if def.len() != 1
                || !def
                    .get("snapshot")
                    .and_then(Value::as_object)
                    .is_some_and(|m| !m.is_empty())
            {
                return Err("브러시 definition은 비어 있지 않은 snapshot 객체 하나만 포함해야 해요.");
            }
        }
        "filter" => {
            let engine_ok = def
                .get("engine")
                .and_then(Value::as_str)
                .is_some_and(is_valid_stable_id);
            let values_ok = def
                .get("values")
                .and_then(Value::as_object)
                .is_some_and(|m| !m.is_empty());
            if def.len() != 2 || !engine_ok || !values_ok {
                return Err("필터 definition에는 engine과 비어 있지 않은 values 객체가 필요해요.");
            }
        }
        "palette" => {
            let Some(colors) = def.get("colors").and_then(Value::as_array) else {
                return Err("팔레트에는 1~64개의 색상이 필요해요.");
            };
            if def.len() != 1 || colors.is_empty() || colors.len() > 64 {
                return Err("팔레트에는 1~64개의 색상이 필요해요.");
            }
            let mut seen = HashSet::new();
            for c in colors {
                let Some(hex) = c.as_str() else {
                    return Err("팔레트 색상은 중복 없는 소문자 #rrggbb 형식이어야 해요.");
                };
                let b = hex.as_bytes();
                let valid = b.len() == 7
                    && b[0] == b'#'
                    && b[1..]
                        .iter()
                        .all(|x| x.is_ascii_digit() || (b'a'..=b'f').contains(x));
                if !valid || !seen.insert(hex) {
                    return Err("팔레트 색상은 중복 없는 소문자 #rrggbb 형식이어야 해요.");
                }
            }
        }
        "template" => {
            if def.len() != 1
                || !def
                    .get("templateId")
                    .and_then(Value::as_str)
                    .is_some_and(is_valid_stable_id)
            {
                return Err("템플릿 definition에는 안정적인 templateId 하나만 필요해요.");
            }
        }
        _ => {
            let valid_keys = (def.len() == 1 && def.contains_key("recipeId"))
                || (def.len() == 2
                    && def.contains_key("recipeId")
                    && def.contains_key("parameters"));
            let recipe_ok = def
                .get("recipeId")
                .and_then(Value::as_str)
                .is_some_and(is_valid_stable_id);
            let params_ok = def.get("parameters").is_none_or(Value::is_object);
            if !valid_keys || !recipe_ok || !params_ok {
                return Err("절차형 2D/3D definition에는 recipeId와 선택적 parameters 객체만 사용할 수 있어요.");
            }
        }
    }
    Ok(())
}
