#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 목록 조회 쿼리 파싱 및 키셋 커서(버전 3/4/5) 인코딩·디코딩.

use serde_json::{json, Value};

use super::types::{
    bad_request_code, is_catalog_sort, is_hex64_lower, is_name_sort, is_price_sort,
    MAX_CATALOG_PRICE_KRW, MAX_CURSOR_CHARS, MAX_PAGE_SIZE, PROVENANCE_ORIGINS, RESOURCE_ENGINES,
    RESOURCE_KINDS, RESOURCE_LICENSES, RESOURCE_SORTS,
};
use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, hex_encode, parse_iso8601_ms,
    sha256_hex,
};
use crate::http_types::HttpRequest;
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

const NAME_CURSOR_HEADER_BYTES: usize = 58;
pub const MAX_RELEVANCE_SCORE: i64 = 2_147_483_647;

#[derive(Debug, Clone, Default)]
pub struct CatalogListQuery {
    pub limit: usize,
    pub cursor: Option<String>,
    pub search: Option<String>,
    pub tag: Option<String>,
    pub kind: Option<String>,
    pub license: Option<String>,
    pub publisher: Option<String>,
    pub contains_ai: Option<bool>,
    pub engine: Option<String>,
    pub commercial: Option<bool>,
    pub origin: Option<String>,
    pub sort: Option<String>,
}

#[derive(Debug, Clone)]
pub enum DecodedListCursor {
    Newest {
        created_at_ms: u64,
        id: String,
    },
    Relevance {
        relevance_score: i64,
        created_at_ms: u64,
        id: String,
    },
    Name {
        asc: bool,
        name_key: String,
        created_at_ms: u64,
        id: String,
    },
    CatalogNumeric {
        sort: String,
        sort_value: u64,
        created_at_ms: u64,
        id: String,
    },
}

fn has_control(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

fn parse_bool_param(raw: &str, name: &str) -> Result<bool, ApiError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "true" => Ok(true),
        "false" => Ok(false),
        _ => Err(ApiError::bad_request(&format!(
            "{name} 파라미터는 true 또는 false여야 해요."
        ))),
    }
}

pub fn parse_list_query(req: &HttpRequest) -> Result<CatalogListQuery, ApiError> {
    let allowed = [
        "limit",
        "cursor",
        "search",
        "tag",
        "kind",
        "license",
        "publisher",
        "containsAi",
        "engine",
        "commercial",
        "origin",
        "sort",
    ];
    for key in req.query.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(ApiError::bad_request("허용되지 않은 목록 조회 파라미터예요."));
        }
    }
    let limit = match req.query_first("limit") {
        None => MAX_PAGE_SIZE,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~20 정수여야 해요."))?;
            if !(1..=MAX_PAGE_SIZE).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~20 정수여야 해요."));
            }
            n
        }
    };
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(raw) if raw.trim().is_empty() => None,
        Some(raw) => {
            if raw.len() > MAX_CURSOR_CHARS
                || !raw
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            {
                return Err(invalid_cursor());
            }
            Some(raw.to_string())
        }
    };
    let search = match req.query_first("search") {
        None => None,
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.chars().count() > 80 || has_control(trimmed) {
                return Err(ApiError::bad_request("검색어 형식이 올바르지 않아요."));
            }
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        }
    };
    let tag = match req.query_first("tag") {
        None => None,
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.chars().count() > 24 || has_control(trimmed) {
                return Err(ApiError::bad_request("태그 형식이 올바르지 않아요."));
            }
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        }
    };
    let kind = match req.query_first("kind") {
        None => None,
        Some(raw) if RESOURCE_KINDS.contains(&raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 리소스 종류예요.")),
    };
    let license = match req.query_first("license") {
        None => None,
        Some(raw) if RESOURCE_LICENSES.contains(&raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 라이선스예요.")),
    };
    let publisher = match req.query_first("publisher") {
        None => None,
        Some(raw) if is_valid_uuid(raw.trim()) => Some(raw.trim().to_ascii_lowercase()),
        Some(_) => return Err(ApiError::bad_request("publisher는 유효한 UUID여야 해요.")),
    };
    let contains_ai = req
        .query_first("containsAi")
        .map(|v| parse_bool_param(v, "containsAi"))
        .transpose()?;
    let engine = match req.query_first("engine") {
        None => None,
        Some(raw) if RESOURCE_ENGINES.contains(&raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 엔진 필터예요.")),
    };
    let commercial = req
        .query_first("commercial")
        .map(|v| parse_bool_param(v, "commercial"))
        .transpose()?;
    let origin = match req.query_first("origin") {
        None => None,
        Some(raw) if PROVENANCE_ORIGINS.contains(&raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 출처 필터예요.")),
    };
    let sort = match req.query_first("sort") {
        None => None,
        Some(raw) if RESOURCE_SORTS.contains(&raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 정렬 기준이에요.")),
    };
    if sort.as_deref() == Some("relevance") && search.is_none() {
        return Err(bad_request_code(
            "creator_marketplace_relevance_requires_search",
            "관련도순 정렬에는 검색어가 필요해요.",
        ));
    }
    Ok(CatalogListQuery {
        limit,
        cursor,
        search,
        tag,
        kind,
        license,
        publisher,
        contains_ai,
        engine,
        commercial,
        origin,
        sort,
    })
}

pub fn ascii_lower_name_key(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_uppercase() {
                c.to_ascii_lowercase()
            } else {
                c
            }
        })
        .collect()
}

fn opt_json_str(val: Option<&str>) -> String {
    val.map(|s| serde_json::to_string(s).unwrap_or_default())
        .unwrap_or_else(|| "null".into())
}

fn opt_json_bool(val: Option<bool>) -> &'static str {
    match val {
        Some(true) => "true",
        Some(false) => "false",
        None => "null",
    }
}

pub fn cursor_query_hash(
    scope: &str,
    sort: &str,
    publisher_id: Option<&str>,
    query: &CatalogListQuery,
    price_policy_key: Option<&str>,
) -> String {
    let mut parts = vec![
        format!(r#""scope":{}"#, opt_json_str(Some(scope))),
        format!(r#""sort":{}"#, opt_json_str(Some(sort))),
        format!(r#""publisherId":{}"#, opt_json_str(publisher_id)),
        format!(r#""search":{}"#, opt_json_str(query.search.as_deref())),
        format!(r#""tag":{}"#, opt_json_str(query.tag.as_deref())),
        format!(r#""kind":{}"#, opt_json_str(query.kind.as_deref())),
        format!(r#""license":{}"#, opt_json_str(query.license.as_deref())),
    ];
    if query.contains_ai.is_some()
        || query.engine.is_some()
        || query.commercial.is_some()
        || query.origin.is_some()
    {
        parts.push(format!(r#""containsAi":{}"#, opt_json_bool(query.contains_ai)));
        parts.push(format!(r#""engine":{}"#, opt_json_str(query.engine.as_deref())));
        parts.push(format!(r#""commercial":{}"#, opt_json_bool(query.commercial)));
        parts.push(format!(r#""origin":{}"#, opt_json_str(query.origin.as_deref())));
    }
    if let Some(pk) = price_policy_key {
        parts.push(format!(r#""pricePolicyKey":{}"#, opt_json_str(Some(pk))));
    }
    sha256_hex(format!("{{{}}}", parts.join(",")).as_bytes())
}

fn hex_decode_exact(hex: &str) -> Option<Vec<u8>> {
    if !hex.len().is_multiple_of(2) {
        return None;
    }
    let mut out = Vec::with_capacity(hex.len() / 2);
    for pair in hex.as_bytes().as_chunks::<2>().0 {
        let hi = (pair[0] as char).to_digit(16)?;
        let lo = (pair[1] as char).to_digit(16)?;
        out.push(((hi << 4) | lo) as u8);
    }
    Some(out)
}

fn invalid_cursor() -> ApiError {
    bad_request_code(
        "creator_marketplace_cursor_invalid",
        "마켓 목록 커서가 올바르지 않아요.",
    )
}

pub fn decode_list_cursor(
    raw: Option<&str>,
    expected_sort: &str,
    expected_hash: &str,
) -> Result<Option<DecodedListCursor>, ApiError> {
    let Some(token) = raw else {
        return Ok(None);
    };
    if token.len() > MAX_CURSOR_CHARS || !is_hex64_lower(expected_hash) {
        return Err(invalid_cursor());
    }
    let bytes = base64url_decode(token).ok_or_else(invalid_cursor)?;
    if bytes.is_empty() {
        return Err(invalid_cursor());
    }
    if bytes[0] == 4 {
        if !is_name_sort(expected_sort) || bytes.len() <= NAME_CURSOR_HEADER_BYTES {
            return Err(invalid_cursor());
        }
        let expected_dir = if expected_sort == "nameAsc" { 1u8 } else { 2u8 };
        if bytes[1] != expected_dir || hex_encode(&bytes[2..34]) != expected_hash {
            return Err(invalid_cursor());
        }
        let id_hex = hex_encode(&bytes[34..50]);
        let id = format!(
            "{}-{}-{}-{}-{}",
            &id_hex[0..8],
            &id_hex[8..12],
            &id_hex[12..16],
            &id_hex[16..20],
            &id_hex[20..32]
        );
        if !is_valid_uuid(&id) {
            return Err(invalid_cursor());
        }
        let ts_bytes: [u8; 8] = bytes[50..58].try_into().map_err(|_| invalid_cursor())?;
        let ts_f64 = f64::from_be_bytes(ts_bytes);
        if !ts_f64.is_finite() || ts_f64 < 0.0 || ts_f64.fract() != 0.0 {
            return Err(invalid_cursor());
        }
        let name_key =
            std::str::from_utf8(&bytes[NAME_CURSOR_HEADER_BYTES..]).map_err(|_| invalid_cursor())?;
        if name_key.is_empty()
            || name_key.chars().count() > 80
            || name_key.contains('\0')
            || name_key != ascii_lower_name_key(name_key)
        {
            return Err(invalid_cursor());
        }
        return Ok(Some(DecodedListCursor::Name {
            asc: expected_sort == "nameAsc",
            name_key: name_key.to_string(),
            created_at_ms: ts_f64 as u64,
            id,
        }));
    }

    if is_name_sort(expected_sort) {
        return Err(invalid_cursor());
    }
    let val: Value = serde_json::from_slice(&bytes).map_err(|_| invalid_cursor())?;
    let obj = val.as_object().ok_or_else(invalid_cursor)?;
    let numeric_sort = is_catalog_sort(expected_sort);
    let expected_ver = if numeric_sort { 5u64 } else { 3u64 };
    if obj.get("version").and_then(Value::as_u64) != Some(expected_ver)
        || obj.get("sort").and_then(Value::as_str) != Some(expected_sort)
        || obj.get("queryHash").and_then(Value::as_str) != Some(expected_hash)
    {
        return Err(invalid_cursor());
    }
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(invalid_cursor)?
        .to_string();
    let created_str = obj
        .get("createdAt")
        .and_then(Value::as_str)
        .ok_or_else(invalid_cursor)?;
    let created_ms = parse_iso8601_ms(created_str)
        .and_then(|v| u64::try_from(v).ok())
        .ok_or_else(invalid_cursor)?;
    if format_iso8601_utc(created_ms) != created_str {
        return Err(invalid_cursor());
    }
    if numeric_sort {
        if obj.contains_key("relevanceScore") {
            return Err(invalid_cursor());
        }
        let sv = obj
            .get("sortValue")
            .and_then(Value::as_u64)
            .ok_or_else(invalid_cursor)?;
        if is_price_sort(expected_sort) && sv > MAX_CATALOG_PRICE_KRW {
            return Err(invalid_cursor());
        }
        return Ok(Some(DecodedListCursor::CatalogNumeric {
            sort: expected_sort.to_string(),
            sort_value: sv,
            created_at_ms: created_ms,
            id,
        }));
    }
    if obj.contains_key("sortValue") {
        return Err(invalid_cursor());
    }
    if expected_sort == "relevance" {
        let score = obj
            .get("relevanceScore")
            .and_then(Value::as_i64)
            .filter(|s| (0..=MAX_RELEVANCE_SCORE).contains(s))
            .ok_or_else(invalid_cursor)?;
        return Ok(Some(DecodedListCursor::Relevance {
            relevance_score: score,
            created_at_ms: created_ms,
            id,
        }));
    }
    if obj.contains_key("relevanceScore") {
        return Err(invalid_cursor());
    }
    Ok(Some(DecodedListCursor::Newest {
        created_at_ms: created_ms,
        id,
    }))
}

pub fn encode_list_cursor(
    name: &str,
    created_at_ms: u64,
    id: &str,
    relevance_score: i64,
    sort_value: Option<u64>,
    sort: &str,
    query_hash: &str,
) -> String {
    if is_name_sort(sort) {
        let name_key = ascii_lower_name_key(name);
        let name_bytes = name_key.as_bytes();
        let mut payload = Vec::with_capacity(NAME_CURSOR_HEADER_BYTES + name_bytes.len());
        payload.push(4);
        payload.push(if sort == "nameAsc" { 1 } else { 2 });
        let qh = hex_decode_exact(query_hash).unwrap_or_else(|| vec![0; 32]);
        payload.extend_from_slice(&qh);
        let id_clean = id.replace('-', "");
        let id_bytes = hex_decode_exact(&id_clean).unwrap_or_else(|| vec![0; 16]);
        payload.extend_from_slice(&id_bytes);
        payload.extend_from_slice(&(created_at_ms as f64).to_be_bytes());
        payload.extend_from_slice(name_bytes);
        return base64url_encode(&payload);
    }
    if is_catalog_sort(sort) {
        let val = json!({
            "version": 5,
            "sort": sort,
            "queryHash": query_hash,
            "createdAt": format_iso8601_utc(created_at_ms),
            "id": id,
            "sortValue": sort_value.unwrap_or(0),
        });
        return base64url_encode(val.to_string().as_bytes());
    }
    let val = if sort == "relevance" {
        json!({
            "version": 3,
            "sort": sort,
            "queryHash": query_hash,
            "createdAt": format_iso8601_utc(created_at_ms),
            "id": id,
            "relevanceScore": relevance_score.clamp(0, MAX_RELEVANCE_SCORE),
        })
    } else {
        json!({
            "version": 3,
            "sort": sort,
            "queryHash": query_hash,
            "createdAt": format_iso8601_utc(created_at_ms),
            "id": id,
        })
    };
    base64url_encode(val.to_string().as_bytes())
}
