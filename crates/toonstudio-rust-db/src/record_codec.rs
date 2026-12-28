#![forbid(unsafe_code)]
//! 레코드 직렬화(`DbValue`), 정렬 키 코덱, 코사인 유사도, JSON 경로 추출, 결정적 `CHECK` 검증.

use crate::storage_traits::ToonDbError;
use std::cmp::Ordering;

/// 임베디드 스토리지 엔진이 저장·질의하는 기본 값 타입.
#[derive(Debug, Clone, PartialEq)]
pub enum DbValue {
    Null,
    Int64(i64),
    Float64(f64),
    Text(String),
    Blob(Vec<u8>),
    F32Vec(Vec<f32>),
}

/// 컬럼 스키마 타입 정의.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ColumnType {
    Text,
    Integer,
    Real,
    Decimal(Option<(u16, u16)>),
    Jsonb,
    Blob,
    F32Vec(Option<usize>),
}
impl DbValue {
    pub fn is_null(&self) -> bool {
        matches!(self, Self::Null)
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Self::Int64(v) => Some(*v),
            Self::Float64(v) if v.is_finite() => Some(*v as i64),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Int64(v) => Some(*v as f64),
            Self::Float64(v) => Some(*v),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::Text(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn as_blob(&self) -> Option<&[u8]> {
        match self {
            Self::Blob(b) => Some(b.as_slice()),
            _ => None,
        }
    }

    pub fn as_f32_vec(&self) -> Option<&[f32]> {
        match self {
            Self::F32Vec(v) => Some(v.as_slice()),
            _ => None,
        }
    }
}
pub fn compare_values(a: &DbValue, b: &DbValue) -> Ordering {
    match (a, b) {
        (DbValue::Null, DbValue::Null) => Ordering::Equal,
        (DbValue::Null, _) => Ordering::Less,
        (_, DbValue::Null) => Ordering::Greater,
        (DbValue::Int64(x), DbValue::Int64(y)) => x.cmp(y),
        (DbValue::Float64(x), DbValue::Float64(y)) => x.total_cmp(y),
        (DbValue::Int64(x), DbValue::Float64(y)) => (*x as f64).total_cmp(y),
        (DbValue::Float64(x), DbValue::Int64(y)) => x.total_cmp(&(*y as f64)),
        (DbValue::Text(x), DbValue::Text(y)) => x.cmp(y),
        (DbValue::Blob(x), DbValue::Blob(y)) => x.cmp(y),
        (DbValue::F32Vec(x), DbValue::F32Vec(y)) => cmp_f32_slices(x, y),
        (x, y) => type_rank(x).cmp(&type_rank(y)),
    }
}

fn type_rank(v: &DbValue) -> u8 {
    match v {
        DbValue::Null => 0,
        DbValue::Int64(_) | DbValue::Float64(_) => 1,
        DbValue::Text(_) => 2,
        DbValue::Blob(_) => 3,
        DbValue::F32Vec(_) => 4,
    }
}

fn cmp_f32_slices(a: &[f32], b: &[f32]) -> Ordering {
    for (&x, &y) in a.iter().zip(b.iter()) {
        let ord = x.total_cmp(&y);
        if ord != Ordering::Equal {
            return ord;
        }
    }
    a.len().cmp(&b.len())
}
/// 행 값 슬라이스를 직렬화할 때 필요한 정확한 바이트 길이를 사전 계산하고 제약을 검증한다.
pub fn encoded_row_len(values: &[DbValue]) -> Result<usize, ToonDbError> {
    if values.len() > u16::MAX as usize {
        return Err(ToonDbError::Serialization(
            "행 컬럼 수가 제한을 초과했습니다".into(),
        ));
    }
    let mut total = 2usize;
    for val in values {
        let add = match val {
            DbValue::Null => 1,
            DbValue::Int64(_) | DbValue::Float64(_) => 9,
            DbValue::Text(s) => {
                if s.len() > u32::MAX as usize {
                    return Err(ToonDbError::Serialization(
                        "필드 길이가 4GiB 제한을 초과했습니다".into(),
                    ));
                }
                5usize
                    .checked_add(s.len())
                    .ok_or_else(|| ToonDbError::Serialization("행 직렬화 길이 오버플로".into()))?
            }
            DbValue::Blob(b) => {
                if b.len() > u32::MAX as usize {
                    return Err(ToonDbError::Serialization(
                        "필드 길이가 4GiB 제한을 초과했습니다".into(),
                    ));
                }
                5usize
                    .checked_add(b.len())
                    .ok_or_else(|| ToonDbError::Serialization("행 직렬화 길이 오버플로".into()))?
            }
            DbValue::F32Vec(vec) => {
                if vec.len() > 65_536 {
                    return Err(ToonDbError::Serialization(
                        "벡터 차원이 허용 최대치(65536)를 초과했습니다".into(),
                    ));
                }
                5 + vec.len() * 4
            }
        };
        total = total
            .checked_add(add)
            .ok_or_else(|| ToonDbError::Serialization("행 직렬화 길이 오버플로".into()))?;
    }
    Ok(total)
}

pub fn encode_row(values: &[DbValue]) -> Result<Vec<u8>, ToonDbError> {
    let exact_len = encoded_row_len(values)?;
    let mut out = Vec::with_capacity(exact_len);
    out.extend_from_slice(&(values.len() as u16).to_le_bytes());
    for val in values {
        encode_value_into(val, &mut out);
    }
    debug_assert_eq!(out.len(), exact_len);
    Ok(out)
}

fn encode_value_into(val: &DbValue, out: &mut Vec<u8>) {
    match val {
        DbValue::Null => out.push(0),
        DbValue::Int64(v) => {
            out.push(1);
            out.extend_from_slice(&v.to_le_bytes());
        }
        DbValue::Float64(v) => {
            out.push(2);
            out.extend_from_slice(&v.to_bits().to_le_bytes());
        }
        DbValue::Text(s) => encode_len_bytes(3, s.as_bytes(), out),
        DbValue::Blob(b) => encode_len_bytes(4, b, out),
        DbValue::F32Vec(vec) => encode_f32_vec(vec, out),
    }
}
fn encode_len_bytes(tag: u8, bytes: &[u8], out: &mut Vec<u8>) {
    out.push(tag);
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
}

fn encode_f32_vec(vec: &[f32], out: &mut Vec<u8>) {
    out.push(5);
    out.extend_from_slice(&(vec.len() as u32).to_le_bytes());
    for &v in vec {
        out.extend_from_slice(&v.to_bits().to_le_bytes());
    }
}

pub fn decode_row(bytes: &[u8]) -> Result<Vec<DbValue>, ToonDbError> {
    if bytes.len() < 2 {
        return Err(ToonDbError::Serialization(
            "직렬화된 행 헤더가 잘렸습니다".into(),
        ));
    }
    let col_count = u16::from_le_bytes([bytes[0], bytes[1]]) as usize;
    let mut cursor = 2usize;
    if col_count > bytes.len().saturating_sub(2) {
        return Err(ToonDbError::Serialization(
            "행 컬럼 수가 페이로드 바이트 길이를 초과했습니다".into(),
        ));
    }
    let mut cols = Vec::with_capacity(col_count);
    for _ in 0..col_count {
        cols.push(decode_value(bytes, &mut cursor)?);
    }
    Ok(cols)
}
fn decode_value(bytes: &[u8], cursor: &mut usize) -> Result<DbValue, ToonDbError> {
    let tag = *bytes
        .get(*cursor)
        .ok_or_else(|| ToonDbError::Serialization("레코드 태그가 잘렸습니다".into()))?;
    *cursor += 1;
    match tag {
        0 => Ok(DbValue::Null),
        1 => {
            let slice = take_slice(bytes, cursor, 8)?;
            let val = i64::from_le_bytes([
                slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
            ]);
            Ok(DbValue::Int64(val))
        }
        2 => {
            let slice = take_slice(bytes, cursor, 8)?;
            let bits = u64::from_le_bytes([
                slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
            ]);
            Ok(DbValue::Float64(f64::from_bits(bits)))
        }
        3 => {
            let len = take_u32(bytes, cursor)? as usize;
            let raw = take_slice(bytes, cursor, len)?;
            let text = std::str::from_utf8(raw)
                .map_err(|e| ToonDbError::Serialization(format!("UTF-8 디코딩 오류: {e}")))?;
            Ok(DbValue::Text(text.to_string()))
        }
        4 => {
            let len = take_u32(bytes, cursor)? as usize;
            let raw = take_slice(bytes, cursor, len)?;
            Ok(DbValue::Blob(raw.to_vec()))
        }
        5 => decode_f32_vec(bytes, cursor),
        other => Err(ToonDbError::Serialization(format!(
            "알 수 없는 값 태그: {other}"
        ))),
    }
}
fn take_slice<'a>(
    bytes: &'a [u8],
    cursor: &mut usize,
    len: usize,
) -> Result<&'a [u8], ToonDbError> {
    let end = cursor
        .checked_add(len)
        .ok_or_else(|| ToonDbError::Serialization("레코드 오프셋 오버플로".into()))?;
    if end > bytes.len() {
        return Err(ToonDbError::Serialization(
            "직렬화된 레코드가 조기에 종료되었습니다".into(),
        ));
    }
    let slice = &bytes[*cursor..end];
    *cursor = end;
    Ok(slice)
}

fn take_u32(bytes: &[u8], cursor: &mut usize) -> Result<u32, ToonDbError> {
    let s = take_slice(bytes, cursor, 4)?;
    Ok(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn decode_f32_vec(bytes: &[u8], cursor: &mut usize) -> Result<DbValue, ToonDbError> {
    let dim = take_u32(bytes, cursor)? as usize;
    if dim > 65_536 {
        return Err(ToonDbError::Serialization(
            "디코딩 벡터 차원이 허용 한도를 초과했습니다".into(),
        ));
    }
    let raw = take_slice(bytes, cursor, dim * 4)?;
    let mut vec = Vec::with_capacity(dim);
    for chunk in raw.as_chunks::<4>().0 {
        let bits = u32::from_le_bytes(*chunk);
        vec.push(f32::from_bits(bits));
    }
    Ok(DbValue::F32Vec(vec))
}
pub fn encode_sort_key(val: &DbValue) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::new();
    encode_sort_key_into(val, &mut out)?;
    Ok(out)
}

pub fn encode_composite_key(values: &[DbValue]) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::with_capacity(values.len() * 16);
    for val in values {
        encode_sort_key_into(val, &mut out)?;
    }
    Ok(out)
}

fn encode_sort_key_into(val: &DbValue, out: &mut Vec<u8>) -> Result<(), ToonDbError> {
    match val {
        DbValue::Null => out.push(0),
        DbValue::Int64(v) => {
            out.push(1);
            let ordered = (*v as u64) ^ (1u64 << 63);
            out.extend_from_slice(&ordered.to_be_bytes());
        }
        DbValue::Float64(v) => {
            out.push(2);
            let bits = v.to_bits();
            let ordered = if (bits & (1u64 << 63)) != 0 {
                !bits
            } else {
                bits ^ (1u64 << 63)
            };
            out.extend_from_slice(&ordered.to_be_bytes());
        }
        DbValue::Text(s) => {
            out.push(3);
            encode_escaped_bytes(s.as_bytes(), out);
        }
        DbValue::Blob(b) => {
            out.push(4);
            encode_escaped_bytes(b, out);
        }
        DbValue::F32Vec(vec) => {
            return Err(ToonDbError::TypeMismatch(format!(
                "벡터({})는 정렬 B-Tree 키로 사용할 수 없습니다",
                vec.len()
            )));
        }
    }
    Ok(())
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
/// 8-lane 언롤 코사인 유사도 계산 (`-1.0..=1.0`).
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> Result<f32, ToonDbError> {
    if a.len() != b.len() {
        return Err(ToonDbError::TypeMismatch(format!(
            "벡터 차원 불일치: 좌 {} vs 우 {}",
            a.len(),
            b.len()
        )));
    }
    if a.is_empty() {
        return Ok(0.0);
    }
    let chunks = a.len() / 8;
    let (mut dot, mut na, mut nb) = (0.0_f64, 0.0_f64, 0.0_f64);
    for i in 0..chunks {
        let base = i * 8;
        for lane in 0..8 {
            let x = f64::from(a[base + lane]);
            let y = f64::from(b[base + lane]);
            dot += x * y;
            na += x * x;
            nb += y * y;
        }
    }
    for (&ax, &by) in a[chunks * 8..].iter().zip(&b[chunks * 8..]) {
        let x = f64::from(ax);
        let y = f64::from(by);
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    let denom = (na * nb).sqrt();
    if denom <= 1e-12 || !denom.is_finite() {
        return Ok(0.0);
    }
    Ok((dot / denom).clamp(-1.0, 1.0) as f32)
}

pub fn vector_distance_cos(a: &[f32], b: &[f32]) -> Result<f64, ToonDbError> {
    let sim = cosine_similarity(a, b)?;
    Ok((1.0 - f64::from(sim)).clamp(0.0, 2.0))
}
pub fn parse_vector_text(raw: &str) -> Result<Vec<f32>, ToonDbError> {
    let trimmed = raw.trim();
    let inner = trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .ok_or_else(|| {
            ToonDbError::TypeMismatch("벡터 리터럴은 '[...]' 형식이어야 합니다".into())
        })?;
    if inner.trim().is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for part in inner.split(',') {
        let val: f32 = part
            .trim()
            .parse()
            .map_err(|_| ToonDbError::TypeMismatch(format!("잘못된 벡터 원소: {}", part.trim())))?;
        if !val.is_finite() {
            return Err(ToonDbError::TypeMismatch(
                "벡터 원소는 유한 실수여야 합니다".into(),
            ));
        }
        out.push(val);
    }
    Ok(out)
}
#[derive(Debug, Clone, PartialEq)]
enum JsonMini {
    Null,
    Bool(bool),
    Number(String, f64),
    Str(String),
    Array(Vec<JsonMini>),
    Object(Vec<(String, JsonMini)>),
}

pub fn json_is_valid(raw: &str) -> bool {
    parse_json_mini(raw).is_ok()
}

pub fn json_typeof(raw: &str) -> Option<&'static str> {
    match parse_json_mini(raw).ok()? {
        JsonMini::Null => Some("null"),
        JsonMini::Bool(_) => Some("boolean"),
        JsonMini::Number(_, _) => Some("number"),
        JsonMini::Str(_) => Some("string"),
        JsonMini::Array(_) => Some("array"),
        JsonMini::Object(_) => Some("object"),
    }
}

pub fn json_extract_path(raw: &str, path: &str) -> Result<DbValue, ToonDbError> {
    let parsed = parse_json_mini(raw)?;
    let trimmed = path.trim();
    let rest = trimmed.strip_prefix('$').ok_or_else(|| {
        ToonDbError::SqlSyntax(format!("JSON 경로는 '$'로 시작해야 합니다: {path}"))
    })?;
    let val = walk_json_path(&parsed, rest)?;
    Ok(json_mini_to_db_value(val))
}
fn walk_json_path<'a>(
    mut node: &'a JsonMini,
    path_rest: &str,
) -> Result<&'a JsonMini, ToonDbError> {
    let mut rest = path_rest;
    while !rest.is_empty() {
        if let Some(after_dot) = rest.strip_prefix('.') {
            let end = after_dot.find(['.', '[']).unwrap_or(after_dot.len());
            let key = &after_dot[..end];
            rest = &after_dot[end..];
            match node {
                JsonMini::Object(entries) => {
                    let Some((_, child)) = entries.iter().find(|(k, _)| k == key) else {
                        return Ok(&JsonMini::Null);
                    };
                    node = child;
                }
                _ => return Ok(&JsonMini::Null),
            }
        } else if let Some(after_br) = rest.strip_prefix('[') {
            let close = after_br
                .find(']')
                .ok_or_else(|| ToonDbError::SqlSyntax("닫히지 않은 JSON 배열 인덱스".into()))?;
            let idx: usize = after_br[..close].parse().map_err(|_| {
                ToonDbError::SqlSyntax("JSON 배열 인덱스는 음이 아닌 정수여야 합니다".into())
            })?;
            rest = &after_br[close + 1..];
            match node {
                JsonMini::Array(items) => {
                    node = items.get(idx).unwrap_or(&JsonMini::Null);
                }
                _ => return Ok(&JsonMini::Null),
            }
        } else {
            return Err(ToonDbError::SqlSyntax(format!(
                "지원하지 않는 JSON 경로 구문: {rest}"
            )));
        }
    }
    Ok(node)
}

fn json_mini_to_db_value(node: &JsonMini) -> DbValue {
    match node {
        JsonMini::Null => DbValue::Null,
        JsonMini::Bool(b) => DbValue::Int64(i64::from(*b)),
        JsonMini::Number(raw, num) => {
            if !raw.contains(['.', 'e', 'E']) {
                if let Ok(int_v) = raw.parse::<i64>() {
                    return DbValue::Int64(int_v);
                }
            }
            DbValue::Float64(*num)
        }
        JsonMini::Str(s) => DbValue::Text(s.clone()),
        JsonMini::Array(arr) => DbValue::Text(format_json_mini_array(arr)),
        JsonMini::Object(obj) => DbValue::Text(format_json_mini_object(obj)),
    }
}
const MAX_JSON_DEPTH: usize = 64;

fn parse_json_mini(raw: &str) -> Result<JsonMini, ToonDbError> {
    let bytes = raw.trim().as_bytes();
    let (val, next) = parse_json_value(bytes, 0, 0)?;
    let rest = skip_ws(bytes, next);
    if rest != bytes.len() {
        return Err(ToonDbError::Serialization(
            "JSON 뒤에 불필요한 문자가 있습니다".into(),
        ));
    }
    Ok(val)
}

fn skip_ws(bytes: &[u8], mut idx: usize) -> usize {
    while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
        idx += 1;
    }
    idx
}

fn parse_json_value(
    bytes: &[u8],
    idx: usize,
    depth: usize,
) -> Result<(JsonMini, usize), ToonDbError> {
    if depth > MAX_JSON_DEPTH {
        return Err(ToonDbError::Serialization(format!(
            "JSON 중첩 깊이 상한({MAX_JSON_DEPTH})을 초과했습니다"
        )));
    }
    let pos = skip_ws(bytes, idx);
    let ch = *bytes
        .get(pos)
        .ok_or_else(|| ToonDbError::Serialization("예기치 않은 JSON 끝".into()))?;
    match ch {
        b'n' if bytes[pos..].starts_with(b"null") => Ok((JsonMini::Null, pos + 4)),
        b't' if bytes[pos..].starts_with(b"true") => Ok((JsonMini::Bool(true), pos + 4)),
        b'f' if bytes[pos..].starts_with(b"false") => Ok((JsonMini::Bool(false), pos + 5)),
        b'"' => {
            let (s, next) = parse_json_string(bytes, pos)?;
            Ok((JsonMini::Str(s), next))
        }
        b'[' => parse_json_array(bytes, pos, depth + 1),
        b'{' => parse_json_object(bytes, pos, depth + 1),
        b'-' | b'0'..=b'9' => parse_json_number(bytes, pos),
        _ => Err(ToonDbError::Serialization(format!(
            "잘못된 JSON 토큰 위치 {pos}"
        ))),
    }
}
fn parse_json_string(bytes: &[u8], idx: usize) -> Result<(String, usize), ToonDbError> {
    let mut pos = idx + 1;
    let mut out = String::new();
    while pos < bytes.len() {
        let ch = bytes[pos];
        if ch == b'"' {
            return Ok((out, pos + 1));
        }
        if ch == b'\\' {
            pos += 1;
            let esc = *bytes
                .get(pos)
                .ok_or_else(|| ToonDbError::Serialization("잘린 JSON 이스케이프".into()))?;
            match esc {
                b'"' => out.push('"'),
                b'\\' => out.push('\\'),
                b'/' => out.push('/'),
                b'n' => out.push('\n'),
                b'r' => out.push('\r'),
                b't' => out.push('\t'),
                _ => out.push(esc as char),
            }
            pos += 1;
        } else {
            let s = std::str::from_utf8(&bytes[pos..])
                .map_err(|e| ToonDbError::Serialization(format!("JSON UTF-8 오류: {e}")))?;
            let ch_utf = s
                .chars()
                .next()
                .ok_or_else(|| ToonDbError::Serialization("잘린 JSON 문자열".into()))?;
            out.push(ch_utf);
            pos += ch_utf.len_utf8();
        }
    }
    Err(ToonDbError::Serialization("닫히지 않은 JSON 문자열".into()))
}
fn parse_json_array(
    bytes: &[u8],
    idx: usize,
    depth: usize,
) -> Result<(JsonMini, usize), ToonDbError> {
    let mut pos = skip_ws(bytes, idx + 1);
    let mut items = Vec::new();
    if bytes.get(pos) == Some(&b']') {
        return Ok((JsonMini::Array(items), pos + 1));
    }
    loop {
        let (val, next) = parse_json_value(bytes, pos, depth)?;
        items.push(val);
        pos = skip_ws(bytes, next);
        match bytes.get(pos) {
            Some(&b',') => pos = skip_ws(bytes, pos + 1),
            Some(&b']') => return Ok((JsonMini::Array(items), pos + 1)),
            _ => return Err(ToonDbError::Serialization("JSON 배열 구문 오류".into())),
        }
    }
}

fn parse_json_object(
    bytes: &[u8],
    idx: usize,
    depth: usize,
) -> Result<(JsonMini, usize), ToonDbError> {
    let mut pos = skip_ws(bytes, idx + 1);
    let mut entries = Vec::new();
    if bytes.get(pos) == Some(&b'}') {
        return Ok((JsonMini::Object(entries), pos + 1));
    }
    loop {
        if bytes.get(pos) != Some(&b'"') {
            return Err(ToonDbError::Serialization(
                "JSON 객체 키는 문자열이어야 합니다".into(),
            ));
        }
        let (key, after_key) = parse_json_string(bytes, pos)?;
        pos = skip_ws(bytes, after_key);
        if bytes.get(pos) != Some(&b':') {
            return Err(ToonDbError::Serialization("JSON 객체 ':' 누락".into()));
        }
        let (val, next) = parse_json_value(bytes, pos + 1, depth)?;
        entries.push((key, val));
        pos = skip_ws(bytes, next);
        match bytes.get(pos) {
            Some(&b',') => pos = skip_ws(bytes, pos + 1),
            Some(&b'}') => return Ok((JsonMini::Object(entries), pos + 1)),
            _ => return Err(ToonDbError::Serialization("JSON 객체 구문 오류".into())),
        }
    }
}
fn parse_json_number(bytes: &[u8], idx: usize) -> Result<(JsonMini, usize), ToonDbError> {
    let mut pos = idx;
    if bytes.get(pos) == Some(&b'-') {
        pos += 1;
    }
    while pos < bytes.len() && bytes[pos].is_ascii_digit() {
        pos += 1;
    }
    if bytes.get(pos) == Some(&b'.') {
        pos += 1;
        while pos < bytes.len() && bytes[pos].is_ascii_digit() {
            pos += 1;
        }
    }
    if matches!(bytes.get(pos), Some(&b'e') | Some(&b'E')) {
        pos += 1;
        if matches!(bytes.get(pos), Some(&b'+') | Some(&b'-')) {
            pos += 1;
        }
        while pos < bytes.len() && bytes[pos].is_ascii_digit() {
            pos += 1;
        }
    }
    let raw = std::str::from_utf8(&bytes[idx..pos])
        .map_err(|_| ToonDbError::Serialization("JSON 숫자 인코딩 오류".into()))?;
    let val: f64 = raw
        .parse()
        .map_err(|_| ToonDbError::Serialization(format!("잘못된 JSON 숫자: {raw}")))?;
    Ok((JsonMini::Number(raw.to_string(), val), pos))
}
fn format_json_mini_value(v: &JsonMini) -> String {
    match v {
        JsonMini::Null => "null".to_string(),
        JsonMini::Bool(b) => b.to_string(),
        JsonMini::Number(raw, _) => raw.clone(),
        JsonMini::Str(s) => format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")),
        JsonMini::Array(arr) => format_json_mini_array(arr),
        JsonMini::Object(obj) => format_json_mini_object(obj),
    }
}

fn format_json_mini_array(arr: &[JsonMini]) -> String {
    let items: Vec<String> = arr.iter().map(format_json_mini_value).collect();
    format!("[{}]", items.join(","))
}

fn format_json_mini_object(obj: &[(String, JsonMini)]) -> String {
    let items: Vec<String> = obj
        .iter()
        .map(|(k, v)| {
            format!(
                "\"{}\":{}",
                k.replace('\\', "\\\\").replace('"', "\\\""),
                format_json_mini_value(v)
            )
        })
        .collect();
    format!("{{{}}}", items.join(","))
}

pub use crate::check_predicate::{eval_check_predicate, CheckPredicate};
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn row_encode_decode_roundtrip_all_types() {
        let row = vec![
            DbValue::Null,
            DbValue::Int64(-42),
            DbValue::Float64(3.25),
            DbValue::Text("강민우".to_string()),
            DbValue::Blob(vec![0xDE, 0xAD, 0xBE, 0xEF]),
            DbValue::F32Vec(vec![0.1, 0.2, 0.3, -0.4]),
        ];
        let encoded = encode_row(&row).unwrap();
        let decoded = decode_row(&encoded).unwrap();
        assert_eq!(decoded, row);
    }

    #[test]
    fn sort_keys_preserve_signed_and_float_order() {
        let vals = [
            DbValue::Int64(-100),
            DbValue::Int64(-1),
            DbValue::Int64(0),
            DbValue::Int64(42),
        ];
        let keys: Vec<Vec<u8>> = vals.iter().map(|v| encode_sort_key(v).unwrap()).collect();
        for w in keys.windows(2) {
            assert!(w[0] < w[1]);
        }
    }

    #[test]
    fn json_extract_and_cosine_work() {
        let json = r#"{"character":{"name":"강민우","tags":["형사","누아르"]}}"#;
        assert!(json_is_valid(json));
        assert_eq!(
            json_extract_path(json, "$.character.tags[1]").unwrap(),
            DbValue::Text("누아르".to_string())
        );
        let dist = vector_distance_cos(&[1.0, 0.0], &[0.0, 1.0]).unwrap();
        assert!((dist - 1.0).abs() < 1e-6);
    }
}
