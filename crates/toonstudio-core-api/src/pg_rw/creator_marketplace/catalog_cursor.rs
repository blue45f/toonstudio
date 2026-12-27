#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 카탈로그 키셋 커서(버전 3/4/5) 인코딩·디코딩.
//!
//! - 최신순/관련도순: JSON 버전 3 (`queryHash`로 스코프·필터 격리)
//! - 이름순: 이진 버전 4 (`[4, dir(1|2), queryHash(32), uuid(16), f64_be(ms)(8), utf8(nameKey)]`)
//! - 가격·리뷰·도움순: JSON 버전 5 (`sortValue` 포함)

use serde_json::{json, Value};

use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, hex_encode, parse_iso8601_ms,
    sha256_hex,
};
use crate::pg_rw::PgRwError;
use crate::routes::creator_marketplace::types::{is_catalog_sort, is_name_sort, is_price_sort};
use crate::routes::me_validation::is_valid_uuid;

use super::catalog::CatalogListInput;
use super::{
    ascii_lower_name_key, bad_request_code, decode_hex_bytes, is_valid_hex64_lower,
    MAX_CATALOG_PRICE_KRW, MAX_CURSOR_CHARS,
};

const NAME_CURSOR_HEADER_BYTES: usize = 58;
const MAX_RELEVANCE_SCORE: i64 = 2_147_483_647;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodedListCursor {
    Newest { created_at_ms: u64, id: String },
    Relevance { relevance_score: i64, created_at_ms: u64, id: String },
    Name { asc: bool, name_key: String, created_at_ms: u64, id: String },
    CatalogNumeric { sort: String, sort_value: u64, created_at_ms: u64, id: String },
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
    input: &CatalogListInput,
    price_policy_key: Option<&str>,
) -> String {
    let mut parts = vec![
        format!(r#""scope":{}"#, opt_json_str(Some(scope))),
        format!(r#""sort":{}"#, opt_json_str(Some(sort))),
        format!(r#""publisherId":{}"#, opt_json_str(publisher_id)),
        format!(
            r#""search":{}"#,
            opt_json_str(input.search.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        ),
        format!(
            r#""tag":{}"#,
            opt_json_str(input.tag.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        ),
        format!(r#""kind":{}"#, opt_json_str(input.kind.as_deref())),
        format!(r#""license":{}"#, opt_json_str(input.license.as_deref())),
    ];
    if input.contains_ai.is_some()
        || input.engine.is_some()
        || input.commercial.is_some()
        || input.origin.is_some()
    {
        parts.push(format!(r#""containsAi":{}"#, opt_json_bool(input.contains_ai)));
        parts.push(format!(r#""engine":{}"#, opt_json_str(input.engine.as_deref())));
        parts.push(format!(r#""commercial":{}"#, opt_json_bool(input.commercial)));
        parts.push(format!(r#""origin":{}"#, opt_json_str(input.origin.as_deref())));
    }
    if let Some(pk) = price_policy_key {
        parts.push(format!(r#""pricePolicyKey":{}"#, opt_json_str(Some(pk))));
    }
    sha256_hex(format!("{{{}}}", parts.join(",")).as_bytes())
}

fn invalid_cursor() -> PgRwError {
    bad_request_code(
        "creator_marketplace_cursor_invalid",
        "마켓 목록 커서가 올바르지 않아요.",
    )
}

pub fn decode_list_cursor(
    raw: Option<&str>,
    expected_sort: &str,
    expected_hash: &str,
) -> Result<Option<DecodedListCursor>, PgRwError> {
    let Some(token) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if token.len() > MAX_CURSOR_CHARS || !is_valid_hex64_lower(expected_hash) {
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
        let h = hex_encode(&bytes[34..50]);
        let id = format!(
            "{}-{}-{}-{}-{}",
            &h[0..8],
            &h[8..12],
            &h[12..16],
            &h[16..20],
            &h[20..32]
        );
        let ts_f64 = f64::from_be_bytes(bytes[50..58].try_into().map_err(|_| invalid_cursor())?);
        let name_key = std::str::from_utf8(&bytes[NAME_CURSOR_HEADER_BYTES..])
            .map_err(|_| invalid_cursor())?;
        if !is_valid_uuid(&id)
            || !ts_f64.is_finite()
            || ts_f64 < 0.0
            || ts_f64.fract() != 0.0
            || name_key.is_empty()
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
    let numeric = is_catalog_sort(expected_sort);
    let expected_ver = if numeric { 5u64 } else { 3u64 };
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
    if numeric {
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
        let mut payload = Vec::with_capacity(NAME_CURSOR_HEADER_BYTES + name_key.len());
        payload.push(4);
        payload.push(if sort == "nameAsc" { 1 } else { 2 });
        payload.extend_from_slice(&decode_hex_bytes(query_hash).unwrap_or_else(|| vec![0; 32]));
        payload.extend_from_slice(&decode_hex_bytes(&id.replace('-', "")).unwrap_or_else(|| vec![0; 16]));
        payload.extend_from_slice(&(created_at_ms as f64).to_be_bytes());
        payload.extend_from_slice(name_key.as_bytes());
        return base64url_encode(&payload);
    }
    let val = if is_catalog_sort(sort) {
        json!({
            "version": 5,
            "sort": sort,
            "queryHash": query_hash,
            "createdAt": format_iso8601_utc(created_at_ms),
            "id": id,
            "sortValue": sort_value.unwrap_or(0),
        })
    } else if sort == "relevance" {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_v3_v4_v5_roundtrip_and_query_hash_isolation() {
        let input = CatalogListInput { search: Some("잉크".into()), ..Default::default() };
        let qh_rel = cursor_query_hash("public-heads", "relevance", None, &input, None);
        let tok_v3 = encode_list_cursor(
            "잉크 브러시",
            1_700_000_000_000,
            "11111111-1111-4111-8111-111111111111",
            420,
            None,
            "relevance",
            &qh_rel,
        );
        assert!(matches!(
            decode_list_cursor(Some(&tok_v3), "relevance", &qh_rel),
            Ok(Some(DecodedListCursor::Relevance { relevance_score: 420, .. }))
        ));
        assert!(decode_list_cursor(Some(&tok_v3), "newest", &qh_rel).is_err());

        let qh_name = cursor_query_hash("owned-heads", "nameAsc", Some("pub-1"), &CatalogListInput::default(), None);
        let tok_v4 = encode_list_cursor(
            "AbC한글",
            1_700_000_000_123,
            "11111111-1111-4111-8111-111111111111",
            0,
            None,
            "nameAsc",
            &qh_name,
        );
        assert!(matches!(
            decode_list_cursor(Some(&tok_v4), "nameAsc", &qh_name),
            Ok(Some(DecodedListCursor::Name { asc: true, ref name_key, .. })) if name_key == "abc한글"
        ));

        let qh_price = cursor_query_hash(
            "public-heads",
            "priceAsc",
            None,
            &CatalogListInput::default(),
            Some(r#"{"operationMode":"paid","defaultMarketPriceKrw":4900}"#),
        );
        let tok_v5 = encode_list_cursor(
            "소재",
            1_700_000_000_000,
            "11111111-1111-4111-8111-111111111111",
            0,
            Some(4_900),
            "priceAsc",
            &qh_price,
        );
        assert!(matches!(
            decode_list_cursor(Some(&tok_v5), "priceAsc", &qh_price),
            Ok(Some(DecodedListCursor::CatalogNumeric { sort_value: 4_900, .. }))
        ));
        assert!(decode_list_cursor(Some(&tok_v5), "priceDesc", &qh_price).is_err());
    }
}
