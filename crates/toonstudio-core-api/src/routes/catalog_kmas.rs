//! `GET /api/kmas/references` 무상태 KMAS 레퍼런스 조회·LRU 캐시 핸들러.

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Mutex;

use super::catalog_stateless::split_https_allowlisted;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use crate::security_middleware::ApiError;

const REFERENCE_PAGE_SIZE: usize = 24;
const KMAS_CACHE_TTL_MS: u64 = 30 * 60 * 1_000;
const KMAS_MAX_CACHE_ENTRIES: usize = 128;
const KMAS_MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const KMAS_MAX_CACHE_BYTES: usize = 8 * 1024 * 1024;

pub struct KmasCacheState {
    inner: Mutex<KmasStateInner>,
}

struct KmasCacheEntry {
    expires_ms: u64,
    bytes: usize,
    result: Value,
}

#[derive(Default)]
struct KmasStateInner {
    scope: String,
    cache: HashMap<String, KmasCacheEntry>,
    order: VecDeque<String>,
    cached_bytes: usize,
    misses: VecDeque<u64>,
}

impl KmasCacheState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(KmasStateInner::default()),
        }
    }
}

impl Default for KmasCacheState {
    fn default() -> Self {
        Self::new()
    }
}

fn kmas_field_param(field: &str) -> Option<&'static str> {
    match field {
        "title" => Some("title"),
        "illustrator" => Some("pictrWritrNm"),
        "writer" => Some("sntncWritrNm"),
        "publisher" => Some("plscmpnIdNm"),
        "platform" => Some("pltfomCdNm"),
        "isbn" => Some("isbn"),
        _ => None,
    }
}

fn kmas_err(status: u16, code: &'static str) -> ApiError {
    ApiError::new(status, json!({ "code": code }))
}

pub fn handle_kmas_references(
    req: &HttpRequest,
    cache: &KmasCacheState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<HttpResponse, ApiError> {
    if req
        .query
        .keys()
        .any(|k| !matches!(k.as_str(), "field" | "q" | "page"))
    {
        return Err(kmas_err(400, "INVALID_QUERY"));
    }
    let field = req.query_first("field").unwrap_or("title");
    let Some(upstream_field) = kmas_field_param(field) else {
        return Err(kmas_err(400, "INVALID_QUERY"));
    };
    let Some(raw_q) = req.query_first("q") else {
        return Err(kmas_err(400, "INVALID_QUERY"));
    };
    let mut q = raw_q.trim().to_string();
    if q.is_empty()
        || q.chars().count() > 120
        || q.chars().any(|c| (c as u32) < 32 || (c as u32) == 127)
    {
        return Err(kmas_err(400, "INVALID_QUERY"));
    }
    if field == "isbn" {
        q = q
            .chars()
            .filter(|c| !c.is_whitespace() && *c != '-')
            .collect::<String>()
            .to_ascii_uppercase();
        let valid_13 = q.len() == 13 && q.bytes().all(|b| b.is_ascii_digit());
        let valid_10 = q.len() == 10
            && q.bytes().take(9).all(|b| b.is_ascii_digit())
            && (q.as_bytes()[9].is_ascii_digit() || q.as_bytes()[9] == b'X');
        if !valid_13 && !valid_10 {
            return Err(kmas_err(400, "INVALID_QUERY"));
        }
    }
    let page_txt = req.query_first("page").unwrap_or("1");
    if page_txt.is_empty() || page_txt.len() > 4 || !page_txt.bytes().all(|b| b.is_ascii_digit()) {
        return Err(kmas_err(400, "INVALID_QUERY"));
    }
    let page: u32 = page_txt
        .parse()
        .map_err(|_| kmas_err(400, "INVALID_QUERY"))?;
    if !(1..=1000).contains(&page) {
        return Err(kmas_err(400, "INVALID_QUERY"));
    }

    let key = env("KMAS_PRV_KEY")
        .or_else(|| env("KMAS_API_KEY"))
        .or_else(|| env("KMAS_KEY"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| kmas_err(503, "KMAS_NOT_CONFIGURED"))?;
    let base_raw = env("KMAS_BASE_URL").unwrap_or_else(|| "https://www.kmas.or.kr".into());
    let (_, clean_base) = split_https_allowlisted(
        base_raw.trim(),
        &["https://www.kmas.or.kr", "https://kmas.or.kr"],
    )
    .ok_or_else(|| kmas_err(503, "KMAS_NOT_CONFIGURED"))?;
    let base_origin = clean_base.trim_end_matches('/');

    let scope = format!("{key}\0{base_origin}");
    let cache_key = format!(
        "field={}&q={}&page={}",
        percent_encode_component(field),
        percent_encode_component(&q),
        page
    );
    let now_ms = unix_timestamp_ms();
    if let Ok(mut guard) = cache.inner.lock() {
        if guard.scope != scope {
            guard.scope = scope;
            guard.cache.clear();
            guard.order.clear();
            guard.cached_bytes = 0;
        }
        let expired: Vec<String> = guard
            .cache
            .iter()
            .filter(|(_, e)| e.expires_ms <= now_ms)
            .map(|(k, _)| k.clone())
            .collect();
        for k in expired {
            if let Some(e) = guard.cache.remove(&k) {
                guard.cached_bytes = guard.cached_bytes.saturating_sub(e.bytes);
            }
        }
        if let Some(hit) = guard.cache.get(&cache_key).map(|e| e.result.clone()) {
            let mut val = hit;
            if let Some(map) = val.as_object_mut() {
                map.insert("cached".into(), json!(true));
            }
            let mut res = HttpResponse::json(200, &val);
            res.set_header(
                "Cache-Control",
                "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600",
            );
            return Ok(res);
        }
        if env("KMAS_UNLIMITED").as_deref() != Some("1") {
            while let Some(&front) = guard.misses.front() {
                if now_ms.saturating_sub(front) >= 60_000 {
                    guard.misses.pop_front();
                } else {
                    break;
                }
            }
            if guard.misses.len() >= 30 {
                return Err(kmas_err(429, "KMAS_RATE_LIMITED"));
            }
            guard.misses.push_back(now_ms);
        }
    }

    let url = format!(
        "{base_origin}/openapi/search/bookAndWebtoonList?prvKey={}&{}={}&pageNo={page}&viewItemCnt={REFERENCE_PAGE_SIZE}",
        percent_encode_component(&key),
        upstream_field,
        percent_encode_component(&q),
    );
    let up = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url,
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            timeout_ms: 8_000,
            max_response_bytes: KMAS_MAX_RESPONSE_BYTES,
        })
        .map_err(|e| match e {
            OutboundError::Timeout => kmas_err(502, "KMAS_TIMEOUT"),
            _ => kmas_err(502, "KMAS_UNAVAILABLE"),
        })?;
    if up.status == 429 {
        return Err(kmas_err(429, "KMAS_RATE_LIMITED"));
    }
    if up.status < 200 || up.status >= 300 {
        return Err(kmas_err(502, "KMAS_UNAVAILABLE"));
    }
    let raw_json: Value =
        serde_json::from_slice(&up.body).map_err(|_| kmas_err(502, "KMAS_UNAVAILABLE"))?;
    let normalized = normalize_kmas_response(&raw_json, field, &q, page, now_ms)?;
    let entry_bytes = serde_json::to_vec(&normalized)
        .map(|b| b.len())
        .unwrap_or(0);
    if entry_bytes <= KMAS_MAX_CACHE_BYTES {
        if let Ok(mut guard) = cache.inner.lock() {
            while !guard.order.is_empty()
                && (guard.cache.len() >= KMAS_MAX_CACHE_ENTRIES
                    || guard.cached_bytes + entry_bytes > KMAS_MAX_CACHE_BYTES)
            {
                if let Some(old_k) = guard.order.pop_front() {
                    if let Some(old_e) = guard.cache.remove(&old_k) {
                        guard.cached_bytes = guard.cached_bytes.saturating_sub(old_e.bytes);
                    }
                }
            }
            guard.order.push_back(cache_key.clone());
            guard.cached_bytes += entry_bytes;
            guard.cache.insert(
                cache_key,
                KmasCacheEntry {
                    expires_ms: now_ms + KMAS_CACHE_TTL_MS,
                    bytes: entry_bytes,
                    result: normalized.clone(),
                },
            );
        }
    }
    let mut res = HttpResponse::json(200, &normalized);
    res.set_header(
        "Cache-Control",
        "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600",
    );
    Ok(res)
}

fn kmas_txt(val: Option<&Value>, limit: usize) -> String {
    val.and_then(Value::as_str)
        .map(|s| s.trim().chars().take(limit).collect())
        .unwrap_or_default()
}

fn normalize_kmas_response(
    root: &Value,
    field: &str,
    q: &str,
    page: u32,
    now_ms: u64,
) -> Result<Value, ApiError> {
    let result_obj = root
        .get("result")
        .and_then(Value::as_object)
        .ok_or_else(|| kmas_err(502, "KMAS_UNAVAILABLE"))?;
    if result_obj.get("resultState").and_then(Value::as_str) != Some("success") {
        return Err(kmas_err(502, "KMAS_UNAVAILABLE"));
    }
    let raw_items = root
        .get("itemlist")
        .or_else(|| root.get("itemList"))
        .or_else(|| result_obj.get("itemlist"))
        .or_else(|| result_obj.get("itemList"))
        .and_then(Value::as_array);
    let total: Option<u64> = match result_obj.get("totalCount") {
        Some(Value::Number(n)) => n.as_u64(),
        Some(Value::String(s)) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => {
            s.parse().ok()
        }
        _ => None,
    };
    if raw_items.is_none() && total != Some(0) {
        return Err(kmas_err(502, "KMAS_UNAVAILABLE"));
    }
    let list = raw_items.map(Vec::as_slice).unwrap_or(&[]);
    if list.len() > 100 {
        return Err(kmas_err(502, "KMAS_UNAVAILABLE"));
    }
    let mut unique_ids = HashSet::new();
    let mut items = Vec::new();
    for entry in list {
        let Some(obj) = entry.as_object() else {
            continue;
        };
        let title = {
            let t = kmas_txt(obj.get("title"), 300);
            if t.is_empty() {
                kmas_txt(obj.get("prdctNm"), 300)
            } else {
                t
            }
        };
        if title.is_empty() {
            continue;
        }
        let isbn = kmas_txt(obj.get("isbn"), 40);
        let illustrator = kmas_txt(obj.get("pictrWritrNm"), 300);
        let writer = kmas_txt(obj.get("sntncWritrNm"), 300);
        let publisher = kmas_txt(obj.get("plscmpnIdNm"), 300);
        let platform = kmas_txt(obj.get("pltfomCdNm"), 300);
        let master = match obj.get("mastrId") {
            Some(Value::Number(n)) => n.to_string(),
            other => kmas_txt(other, 80),
        };
        let identity = if !master.is_empty() {
            json!(["id", master])
        } else if !isbn.is_empty() {
            json!(["isbn", isbn])
        } else {
            json!([
                "metadata",
                title,
                kmas_txt(obj.get("subtitl"), 300),
                kmas_txt(obj.get("edtn"), 300),
                illustrator,
                writer,
                publisher,
                platform
            ])
        };
        let id = format!("kmas:{identity}");
        if unique_ids.insert(id.clone()) {
            items.push(json!({
                "id": id,
                "title": title,
                "subtitle": kmas_txt(obj.get("subtitl"), 300),
                "illustrator": illustrator,
                "writer": writer,
                "publisher": publisher,
                "platform": platform,
                "genre": kmas_txt(obj.get("mainGenreCdNm"), 300),
                "age": kmas_txt(obj.get("ageGradCdNm"), 300),
                "isbn": isbn,
                "outline": kmas_txt(obj.get("outline"), 6000),
            }));
        }
    }
    if !list.is_empty() && items.is_empty() {
        return Err(kmas_err(502, "KMAS_UNAVAILABLE"));
    }
    let has_next = !list.is_empty()
        && match total {
            None => list.len() >= REFERENCE_PAGE_SIZE,
            Some(t) => (u64::from(page) * (REFERENCE_PAGE_SIZE as u64)) < t,
        };
    Ok(json!({
        "source": "kmas",
        "query": { "field": field, "q": q, "page": page },
        "items": items,
        "total": total,
        "hasNext": has_next,
        "fetchedAt": format_iso8601_utc(now_ms),
        "cached": false,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use crate::outbound_http::OutboundResponse;

    struct MockKmasClient;
    impl OutboundHttpClient for MockKmasClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(req.url.contains("prvKey=secret-prv"));
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: serde_json::to_vec(&json!({
                    "result": { "resultState": "success", "totalCount": "1" },
                    "itemList": [{
                        "mastrId": 42,
                        "title": "나 혼자 테스트",
                        "pictrWritrNm": "그림작가",
                        "sntncWritrNm": "글작가",
                        "plscmpnIdNm": "출판사",
                        "pltfomCdNm": "네이버",
                        "mainGenreCdNm": "판타지",
                        "ageGradCdNm": "전체",
                        "isbn": "9791100000001",
                        "outline": "줄거리"
                    }]
                }))
                .unwrap()
                .into(),
            })
        }
    }

    #[test]
    fn kmas_caches_normalizes_and_redacts_key() {
        let kmas = KmasCacheState::new();
        let client = MockKmasClient;
        let req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/kmas/references?q=테스트".into(),
            path: "/api/kmas/references".into(),
            normalized_lower_path: "/api/kmas/references".into(),
            raw_query: "q=테스트".into(),
            query: [("q".into(), vec!["테스트".into()])].into_iter().collect(),
            headers: vec![],
            body: Default::default(),
        };
        let res = handle_kmas_references(&req, &kmas, &client, &|k| {
            (k == "KMAS_PRV_KEY").then(|| "secret-prv".into())
        })
        .unwrap();
        assert_eq!(res.status, 200);
        let crate::http_types::ResponseBody::Bytes(raw) = res.body else {
            panic!("bytes");
        };
        assert!(!String::from_utf8_lossy(&raw).contains("secret-prv"));
        let v: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(v["items"][0]["title"], json!("나 혼자 테스트"));
    }
}
