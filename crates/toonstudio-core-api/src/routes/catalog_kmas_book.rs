#![forbid(unsafe_code)]
//! KMAS 출판·웹툰 목록 조회 및 접근 시 병합 핸들러 (`/api/kmas/book-webtoons`, `/api/kmas/merge-on-access`).

use serde_json::{json, Value};
use std::sync::Mutex;

use super::catalog_stateless::split_https_allowlisted;
use super::native_dispatch::has_sensitive_auth_headers;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use crate::security_middleware::{ApiError, RequestContext};

const KMAS_MERGE_CACHE_TTL_MS: u64 = 300_000;
const KMAS_TIMEOUT_MS: u64 = 8_000;
const KMAS_MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const KMAS_MERGE_MAX_TITLES: usize = 24;
const KMAS_ALLOWLIST: [&str; 2] = ["https://www.kmas.or.kr", "https://kmas.or.kr"];
const KMAS_PUBLIC_CACHE: &str =
    "public, max-age=300, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400";
const KMAS_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const KMAS_VARY_AUTH: &str = "Authorization, Cookie, X-User-Id";

#[derive(Debug, Clone, Copy)]
pub(crate) struct KmasMergeCacheEntry {
    pub(crate) completed_at_ms: u64,
    pub(crate) attempted: usize,
    pub(crate) matched: usize,
    pub(crate) updated: usize,
}

#[derive(Default)]
pub(crate) struct KmasMergeState {
    pub(crate) cache: Option<KmasMergeCacheEntry>,
    pub(crate) in_flight: bool,
}

#[derive(Default)]
pub struct KmasMergeRuntime {
    pub(crate) state: Mutex<KmasMergeState>,
}

struct InFlightResetGuard<'a> {
    runtime: &'a KmasMergeRuntime,
    released: bool,
}

impl InFlightResetGuard<'_> {
    fn complete(mut self, entry: KmasMergeCacheEntry) {
        if let Ok(mut guard) = self.runtime.state.lock() {
            guard.cache = Some(entry);
            guard.in_flight = false;
        }
        self.released = true;
    }
}

impl Drop for InFlightResetGuard<'_> {
    fn drop(&mut self) {
        if !self.released {
            if let Ok(mut guard) = self.runtime.state.lock() {
                guard.in_flight = false;
            }
        }
    }
}

fn kmas_error(status: u16, error: &'static str, code: &'static str, message: &'static str) -> ApiError {
    ApiError::new(
        status,
        json!({ "statusCode": status, "error": error, "code": code, "message": message }),
    )
}

fn clean_query_text(raw: Option<&str>, max_chars: usize) -> Result<Option<String>, ApiError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if trimmed.chars().count() > max_chars || trimmed.chars().any(char::is_control) {
        return Err(ApiError::bad_request("KMAS 조회 파라미터 형식이 올바르지 않아요."));
    }
    Ok(Some(trimmed.to_string()))
}

fn parse_clamped_usize(raw: Option<&str>, default: usize, min: usize, max: usize) -> Result<usize, ApiError> {
    let Some(s) = raw.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(default);
    };
    let parsed: usize = s
        .parse()
        .map_err(|_| ApiError::bad_request("페이지 또는 건수 파라미터는 정수여야 해요."))?;
    Ok(parsed.clamp(min, max))
}

fn resolve_kmas_base_origin(env: &dyn Fn(&str) -> Option<String>) -> Result<String, ApiError> {
    let base_raw = env("KMAS_BASE_URL").unwrap_or_else(|| "https://www.kmas.or.kr".to_string());
    let (matched_origin, _) =
        split_https_allowlisted(base_raw.trim(), &KMAS_ALLOWLIST).ok_or_else(|| {
            kmas_error(
                503,
                "Service Unavailable",
                "KMAS_BASE_URL_INVALID",
                "허용된 KMAS 호스트만 호출할 수 있어요.",
            )
        })?;
    Ok(matched_origin.trim_end_matches('/').to_string())
}

fn kmas_str(obj: &serde_json::Map<String, Value>, key: &str, max_chars: usize) -> String {
    obj.get(key)
        .and_then(|v| match v {
            Value::String(s) => Some(s.trim().chars().take(max_chars).collect()),
            Value::Number(n) => Some(n.to_string()),
            _ => None,
        })
        .unwrap_or_default()
}

fn normalize_kmas_image_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let after_scheme = trimmed.strip_prefix("https://")?;
    let authority = after_scheme.split(['/', '?', '#']).next()?;
    if authority.is_empty()
        || authority.len() > 253
        || authority
            .chars()
            .any(|c| matches!(c, '\\' | '@' | ':') || c.is_whitespace() || c.is_control())
    {
        return None;
    }
    let lower = authority.to_ascii_lowercase();
    if lower != "kmas.or.kr" && !lower.ends_with(".kmas.or.kr") {
        return None;
    }
    let valid_labels = lower.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    });
    valid_labels.then(|| trimmed.to_string())
}

fn extract_kmas_items(raw_json: &Value) -> Vec<Value> {
    raw_json
        .get("itemList")
        .or_else(|| raw_json.get("itemlist"))
        .or_else(|| raw_json.get("result").and_then(|r| r.get("itemList")))
        .or_else(|| raw_json.get("result").and_then(|r| r.get("itemlist")))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

fn normalize_book_webtoon_item(entry: &Value, index: usize) -> Option<Value> {
    let obj = entry.as_object()?;
    let title = {
        let prdct = kmas_str(obj, "prdctNm", 300);
        if prdct.is_empty() { kmas_str(obj, "title", 300) } else { prdct }
    };
    if title.is_empty() {
        return None;
    }
    let master = kmas_str(obj, "mastrId", 80);
    let isbn = kmas_str(obj, "isbn", 40);
    let id_seed = if !master.is_empty() {
        master
    } else if !isbn.is_empty() {
        isbn.clone()
    } else {
        format!("idx-{index}")
    };
    let author = ["sntncWritrNm", "writrNm", "storyWritrNm", "pictrWritrNm"]
        .into_iter()
        .map(|k| kmas_str(obj, k, 200))
        .find(|s| !s.is_empty())
        .unwrap_or_else(|| "미상".to_string());
    let artist = kmas_str(obj, "pictrWritrNm", 200);
    let finished = kmas_str(obj, "fnshYn", 8) == "Y" || !kmas_str(obj, "pusryEndDe", 20).is_empty();
    let genre = kmas_str(obj, "mainGenreCdNm", 120);
    let outline = kmas_str(obj, "outline", 4_000);
    let id = format!("kmas-{id_seed}");
    Some(json!({
        "id": id,
        "slug": id,
        "type": "webtoon",
        "title": title,
        "author": author,
        "artist": (!artist.is_empty() && artist != author).then_some(artist),
        "genres": [if genre.is_empty() { "드라마".to_string() } else { genre }],
        "tags": ["규장각", if finished { "완결" } else { "연재중" }],
        "synopsis": if outline.is_empty() { format!("{title} · 만화규장각 등록 작품.") } else { outline },
        "coverImage": normalize_kmas_image_url(&kmas_str(obj, "imageDownloadUrl", 600)),
        "status": if finished { "completed" } else { "ongoing" },
        "ageRating": kmas_str(obj, "ageGradCdNm", 60),
        "isbn": isbn,
        "publisher": kmas_str(obj, "plscmpnIdNm", 200),
        "platform": kmas_str(obj, "pltfomCdNm", 200),
        "availability": [{ "platformId": "kmas", "pricing": "free", "isOriginal": false }],
        "statsEstimated": true,
    }))
}

pub fn handle_book_webtoons(
    req: &HttpRequest,
    ctx: &RequestContext,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_book_webtoons_with_env(req, ctx, outbound, &|k| std::env::var(k).ok())
}

pub(crate) fn handle_book_webtoons_with_env(
    req: &HttpRequest,
    ctx: &RequestContext,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        || req.normalized_lower_path.trim_end_matches('/') != "/api/kmas/book-webtoons"
    {
        return Ok(None);
    }
    let key = env("KMAS_PRV_KEY")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            kmas_error(
                503,
                "Service Unavailable",
                "KMAS_API_KEY_MISSING",
                "KMAS OpenAPI 키(KMAS_PRV_KEY)가 설정되지 않았어요.",
            )
        })?;
    let title = clean_query_text(req.query_first("title").or_else(|| req.query_first("keyword")), 120)?;
    let page_no = parse_clamped_usize(req.query_first("pageNo"), 1, 1, 100)?;
    let view_cnt = parse_clamped_usize(
        req.query_first("viewItemCnt").or_else(|| req.query_first("numOfRows")),
        20,
        1,
        50,
    )?;
    let base_origin = resolve_kmas_base_origin(env)?;
    let mut url = format!(
        "{base_origin}/openapi/search/bookAndWebtoonList?prvKey={}&pageNo={page_no}&viewItemCnt={view_cnt}",
        percent_encode_component(&key),
    );
    if let Some(ref t) = title {
        url.push_str("&title=");
        url.push_str(&percent_encode_component(t));
    }
    for param in [
        "isbn", "listSeCd", "pictrWritrNm", "sntncWritrNm", "pltfomCdNm",
        "plscmpnIdNm", "startDate", "endDate", "clCode",
    ] {
        if let Some(val) = clean_query_text(req.query_first(param), 120)? {
            url.push('&');
            url.push_str(param);
            url.push('=');
            url.push_str(&percent_encode_component(&val));
        }
    }
    let up = outbound
        .execute(&OutboundRequest {
            method: "GET".to_string(),
            url,
            headers: vec![("Accept".to_string(), "application/json".to_string())],
            body: None,
            timeout_ms: KMAS_TIMEOUT_MS,
            max_response_bytes: KMAS_MAX_RESPONSE_BYTES,
        })
        .map_err(|e| match e {
            OutboundError::Timeout => kmas_error(502, "Bad Gateway", "KMAS_TIMEOUT", "KMAS 응답 시간이 초과되었어요."),
            _ => kmas_error(502, "Bad Gateway", "KMAS_UNAVAILABLE", "KMAS 도서·웹툰 정보를 조회하지 못했어요."),
        })?;
    if up.status == 429 {
        return Err(kmas_error(429, "Too Many Requests", "KMAS_RATE_LIMITED", "KMAS 조회 한도에 도달했어요."));
    }
    if !(200..300).contains(&up.status) {
        return Err(kmas_error(502, "Bad Gateway", "KMAS_UNAVAILABLE", "KMAS 상류 응답이 올바르지 않아요."));
    }
    let raw_json: Value = serde_json::from_slice(&up.body)
        .map_err(|_| kmas_error(502, "Bad Gateway", "KMAS_UNAVAILABLE", "KMAS 응답 JSON을 해석하지 못했어요."))?;
    let result_envelope = raw_json
        .get("result")
        .cloned()
        .ok_or_else(|| kmas_error(502, "Bad Gateway", "KMAS_UNAVAILABLE", "KMAS 응답에 result 필드가 없어요."))?;
    let item_list = extract_kmas_items(&raw_json);
    let normalized_items: Vec<Value> = item_list
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| normalize_book_webtoon_item(item, idx))
        .collect();
    let payload = json!({
        "result": result_envelope,
        "itemList": item_list,
        "normalizedItems": normalized_items,
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
    });
    let mut res = HttpResponse::json(200, &payload);
    res.set_header(
        "Cache-Control",
        if ctx.auth_user.is_none() && !has_sensitive_auth_headers(req) {
            KMAS_PUBLIC_CACHE
        } else {
            KMAS_PRIVATE_NO_STORE
        },
    );
    res.set_header("Vary", KMAS_VARY_AUTH);
    Ok(Some(res))
}

fn is_admin_caller(state: &CoreState, ctx: &RequestContext) -> bool {
    if ctx.auth_user.is_none() {
        return false;
    }
    if (!state.rust_db_authoritative()
        || state.config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime)
        && state.pg_read.is_none()
    {
        return false;
    }
    state
        .domain_actor(ctx)
        .ok()
        .flatten()
        .is_some_and(|actor| actor.role == "admin")
}

fn merge_no_store_json(val: Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, &val);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

pub fn handle_merge_on_access(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_merge_on_access_with_env(req, ctx, state, &|k| std::env::var(k).ok())
}

pub(crate) fn handle_merge_on_access_with_env(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Post
        || req.normalized_lower_path.trim_end_matches('/') != "/api/kmas/merge-on-access"
    {
        return Ok(None);
    }
    let key = env("KMAS_PRV_KEY").map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let flag_disabled = env("KMAS_MERGE_ON_ACCESS")
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false"));
    let now_ms = unix_timestamp_ms();
    let Some(prv_key) = key.filter(|_| !flag_disabled) else {
        return Ok(Some(merge_no_store_json(json!({
            "enabled": false, "attempted": 0, "matched": 0, "updated": 0, "cached": false,
            "cacheTtlMs": KMAS_MERGE_CACHE_TTL_MS,
            "generatedAt": format_iso8601_utc(now_ms),
        }))));
    };
    let force = matches!(req.query_first("force"), Some("1" | "true")) && is_admin_caller(state, ctx);
    let in_flight_guard = {
        let mut guard = state.kmas_merge.state.lock().map_err(|_| {
            kmas_error(
                503,
                "Service Unavailable",
                "KMAS_UNAVAILABLE",
                "KMAS 병합 상태를 확인할 수 없어요.",
            )
        })?;
        if guard.in_flight {
            let entry = guard.cache;
            return Ok(Some(merge_no_store_json(json!({
                "enabled": true,
                "attempted": entry.map_or(0, |e| e.attempted),
                "matched": entry.map_or(0, |e| e.matched),
                "updated": 0,
                "cached": true,
                "cacheTtlMs": KMAS_MERGE_CACHE_TTL_MS,
                "generatedAt": format_iso8601_utc(now_ms),
            }))));
        }
        if !force {
            if let Some(entry) = guard.cache {
                if now_ms.saturating_sub(entry.completed_at_ms) < KMAS_MERGE_CACHE_TTL_MS {
                    return Ok(Some(merge_no_store_json(json!({
                        "enabled": true,
                        "attempted": entry.attempted,
                        "matched": entry.matched,
                        "updated": entry.updated,
                        "cached": true,
                        "cacheTtlMs": KMAS_MERGE_CACHE_TTL_MS,
                        "generatedAt": format_iso8601_utc(now_ms),
                    }))));
                }
            }
        }
        guard.in_flight = true;
        InFlightResetGuard {
            runtime: &state.kmas_merge,
            released: false,
        }
    };
    let base_origin = resolve_kmas_base_origin(env)?;
    let candidates: Vec<String> = state.catalog.snapshot_read(state.config.catalog_file.as_deref(), |snap| {
        let mut list: Vec<_> = snap
            .titles
            .iter()
            .filter(|t| !t.cover_image.as_deref().is_some_and(|u| u.to_ascii_lowercase().contains("kmas.or.kr")))
            .collect();
        list.sort_by(|a, b| {
            b.featured.cmp(&a.featured).then_with(|| {
                b.stats.views.partial_cmp(&a.stats.views).unwrap_or(std::cmp::Ordering::Equal)
            })
        });
        list.into_iter().take(KMAS_MERGE_MAX_TITLES).map(|t| t.title.clone()).collect()
    });
    let (mut attempted, mut matched) = (0_usize, 0_usize);
    let encoded_key = percent_encode_component(&prv_key);
    for title in &candidates {
        attempted += 1;
        let url = format!(
            "{base_origin}/openapi/search/bookAndWebtoonList?prvKey={encoded_key}&title={}&pageNo=1&viewItemCnt=10",
            percent_encode_component(title),
        );
        let Ok(up) = state.outbound.execute(&OutboundRequest {
            method: "GET".to_string(),
            url,
            headers: vec![("Accept".to_string(), "application/json".to_string())],
            body: None,
            timeout_ms: KMAS_TIMEOUT_MS,
            max_response_bytes: KMAS_MAX_RESPONSE_BYTES,
        }) else {
            continue;
        };
        if !(200..300).contains(&up.status) {
            continue;
        }
        let Ok(raw_json) = serde_json::from_slice::<Value>(&up.body) else {
            continue;
        };
        if raw_json.get("result").and_then(|r| r.get("resultState")).and_then(Value::as_str) == Some("success")
            && !extract_kmas_items(&raw_json).is_empty()
        {
            matched += 1;
        }
    }
    let done_ms = unix_timestamp_ms();
    in_flight_guard.complete(KmasMergeCacheEntry {
        completed_at_ms: done_ms,
        attempted,
        matched,
        updated: 0,
    });
    Ok(Some(merge_no_store_json(json!({
        "enabled": true, "attempted": attempted, "matched": matched, "updated": 0, "cached": false,
        "cacheTtlMs": KMAS_MERGE_CACHE_TTL_MS,
        "generatedAt": format_iso8601_utc(done_ms),
    }))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::catalog_store::CatalogTitle;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::outbound_http::OutboundResponse;
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::collections::BTreeSet;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{mpsc, Arc};

    fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: headers
                .into_iter()
                .map(|(k, v)| (k.into(), v.into()))
                .collect(),
            body: Bytes::new(),
        }
    }

    fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_ref())
    }

    fn body_json(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else {
            panic!("bytes");
        };
        serde_json::from_slice(b).unwrap()
    }

    fn anon_ctx() -> RequestContext {
        RequestContext {
            request_id: "kmas-req".into(),
            auth_user: None,
            auth_source: None,
        }
    }

    fn user_ctx(uid: &str) -> RequestContext {
        RequestContext {
            request_id: "kmas-req".into(),
            auth_user: Some(VerifiedSession {
                user_id: uid.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    struct StaticKmasOutbound {
        calls: AtomicUsize,
    }

    impl OutboundHttpClient for StaticKmasOutbound {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Type".into(), "application/json".into())],
                body: Bytes::from(
                    json!({
                        "result": { "resultState": "success" },
                        "itemList": [{
                            "prdctNm": "은하 웹툰",
                            "imageDownloadUrl": "https://www.kmas.or.kr/img/cover.png"
                        }]
                    })
                    .to_string(),
                ),
            })
        }
    }

    #[test]
    fn m1_normalize_kmas_image_url_and_base_origin_reject_authority_tricks() {
        assert_eq!(
            normalize_kmas_image_url("https://kmas.or.kr/a.png").as_deref(),
            Some("https://kmas.or.kr/a.png")
        );
        assert_eq!(
            normalize_kmas_image_url("https://www.kmas.or.kr/a.png?v=1").as_deref(),
            Some("https://www.kmas.or.kr/a.png?v=1")
        );
        assert_eq!(
            normalize_kmas_image_url("https://cdn-1.sub.kmas.or.kr/img.jpg").as_deref(),
            Some("https://cdn-1.sub.kmas.or.kr/img.jpg")
        );
        for bad in [
            r"https://evil.com\.kmas.or.kr/x.png",
            "https://evil.com@www.kmas.or.kr/x.png",
            "https://www.kmas.or.kr:8443/x.png",
            "https://.kmas.or.kr/x.png",
            "https://-bad.kmas.or.kr/x.png",
            "https://bad-.kmas.or.kr/x.png",
            "https://a..kmas.or.kr/x.png",
            "https://www.kmas.or.kr /x.png",
            "https://www.kmas.or.kr\n/x.png",
            "https://notkmas.or.kr/x.png",
            "http://www.kmas.or.kr/x.png",
        ] {
            assert_eq!(normalize_kmas_image_url(bad), None, "must reject {bad:?}");
        }

        let stripped = resolve_kmas_base_origin(&|k| {
            (k == "KMAS_BASE_URL")
                .then(|| "https://www.kmas.or.kr/evil/path?foo=bar#frag".to_string())
        })
        .expect("allowlisted host");
        assert_eq!(stripped, "https://www.kmas.or.kr");

        assert!(resolve_kmas_base_origin(&|k| {
            (k == "KMAS_BASE_URL").then(|| "https://evil.com/x".to_string())
        })
        .is_err());
    }

    #[test]
    fn l1_book_webtoons_requires_no_auth_user_and_no_sensitive_headers_for_public_cache() {
        let outbound = StaticKmasOutbound {
            calls: AtomicUsize::new(0),
        };
        let env = |k: &str| (k == "KMAS_PRV_KEY").then(|| "test-key".to_string());

        let pub_res = handle_book_webtoons_with_env(
            &make_req(HttpMethod::Get, "/API/KMAS/Book-Webtoons/?title=galaxy", vec![]),
            &anon_ctx(),
            &outbound,
            &env,
        )
        .unwrap()
        .unwrap();
        assert_eq!(hdr(&pub_res, "Cache-Control"), Some(KMAS_PUBLIC_CACHE));

        // Authenticated ctx.auth_user with NO headers must still be private, no-store!
        let ctx_authed = handle_book_webtoons_with_env(
            &make_req(HttpMethod::Get, "/api/kmas/book-webtoons?title=galaxy", vec![]),
            &user_ctx("u-1"),
            &outbound,
            &env,
        )
        .unwrap()
        .unwrap();
        assert_eq!(hdr(&ctx_authed, "Cache-Control"), Some(KMAS_PRIVATE_NO_STORE));

        // Anonymous ctx with sensitive header must be private, no-store!
        let hdr_authed = handle_book_webtoons_with_env(
            &make_req(
                HttpMethod::Get,
                "/api/kmas/book-webtoons?title=galaxy",
                vec![("Authorization", "Bearer tok")],
            ),
            &anon_ctx(),
            &outbound,
            &env,
        )
        .unwrap()
        .unwrap();
        assert_eq!(hdr(&hdr_authed, "Cache-Control"), Some(KMAS_PRIVATE_NO_STORE));
    }

    fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
        storage.create_user(UserRecord {
            id: id.into(), email: format!("{id}@test.local"), name: Some(id.into()), image: None,
            avatar: "a".into(), role: role.into(), password_hash: None, email_verified_at: None,
            status: "active".into(), session_version: 1, linked_providers: BTreeSet::new(),
            created_at: "2026-01-01T00:00:00Z".into(), bio: None, creator_role_profile: None,
            region_settings: None, deleted_at: None,
        }).unwrap();
    }

    #[test]
    fn m2_merge_in_flight_prevents_stampede_resets_on_error_and_reports_truthful_updated_zero() {
        struct BlockingOutbound {
            calls: AtomicUsize,
            entered_tx: Mutex<Option<mpsc::Sender<()>>>,
            release_rx: Mutex<mpsc::Receiver<()>>,
        }
        impl OutboundHttpClient for BlockingOutbound {
            fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
                self.calls.fetch_add(1, Ordering::SeqCst);
                if let Some(tx) = self.entered_tx.lock().unwrap().take() {
                    let _ = tx.send(());
                }
                let _ = self.release_rx.lock().unwrap().recv();
                Ok(OutboundResponse {
                    status: 200,
                    headers: vec![],
                    body: Bytes::from(
                        json!({
                            "result": { "resultState": "success" },
                            "itemList": [{ "prdctNm": "은하 웹툰" }]
                        })
                        .to_string(),
                    ),
                })
            }
        }

        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let outbound = Arc::new(BlockingOutbound {
            calls: AtomicUsize::new(0),
            entered_tx: Mutex::new(Some(entered_tx)),
            release_rx: Mutex::new(release_rx),
        });
        let storage = Arc::new(InMemoryStorage::new());
        seed_user(&storage, "adm-1", "admin");
        let state = Arc::new(
            CoreState::with_storage(
                ServerConfig::from_env_map(|_| None).unwrap(),
                storage,
                "in-memory",
            )
            .with_outbound(outbound.clone()),
        );
        let sample: CatalogTitle = serde_json::from_value(json!({
            "id": "t-1", "slug": "t-1", "type": "webtoon", "title": "은하 웹툰",
            "author": "작가", "genres": ["판타지"], "tags": ["판타지"], "synopsis": "s",
            "releaseYear": 2026, "updateDays": ["월"],
            "availability": [{ "platformId": "naver", "pricing": "free" }],
            "stats": { "views": 100.0, "likes": 1.0, "bookmarks": 1.0, "ratingAvg": 5.0, "ratingCount": 1.0, "trendingScore": 1.0 },
            "featured": true
        }))
        .unwrap();
        state.catalog.seed_for_test(vec![sample]);

        // 1. Error path (invalid KMAS_BASE_URL) must reset in_flight via InFlightResetGuard!
        let err = handle_merge_on_access_with_env(
            &make_req(HttpMethod::Post, "/API/KMAS/Merge-On-Access/", vec![]),
            &anon_ctx(),
            &state,
            &|k| match k {
                "KMAS_PRV_KEY" => Some("key".into()),
                "KMAS_BASE_URL" => Some("https://evil.com".into()),
                _ => None,
            },
        )
        .err()
        .expect("invalid base url must fail");
        assert_eq!(err.status, 503);
        assert!(!state.kmas_merge.state.lock().unwrap().in_flight);

        // 2. Concurrent caller while merge is in_flight immediately returns 200 cached:true (0 extra outbound calls)!
        let state_bg = state.clone();
        let bg = std::thread::spawn(move || {
            handle_merge_on_access_with_env(
                &make_req(HttpMethod::Post, "/api/kmas/merge-on-access", vec![]),
                &anon_ctx(),
                &state_bg,
                &|k| (k == "KMAS_PRV_KEY").then(|| "key".into()),
            )
            .unwrap()
            .unwrap()
        });
        entered_rx.recv().expect("worker entered outbound");

        let concurrent = handle_merge_on_access_with_env(
            &make_req(HttpMethod::Post, "/api/kmas/merge-on-access?force=1", vec![]),
            &user_ctx("adm-1"),
            &state,
            &|k| (k == "KMAS_PRV_KEY").then(|| "key".into()),
        )
        .unwrap()
        .unwrap();
        assert_eq!(concurrent.status, 200);
        let cj = body_json(&concurrent);
        assert_eq!(cj["cached"], json!(true));
        assert_eq!(cj["updated"], json!(0));
        assert_eq!(outbound.calls.load(Ordering::SeqCst), 1);

        let _ = release_tx.send(());
        let first = bg.join().expect("worker join");
        let fj = body_json(&first);
        assert_eq!(fj["cached"], json!(false));
        assert_eq!(fj["attempted"], json!(1));
        assert_eq!(fj["matched"], json!(1));
        assert_eq!(fj["updated"], json!(0));
        assert!(!state.kmas_merge.state.lock().unwrap().in_flight);
    }

    #[test]
    fn pg17_merge_force_fails_closed_without_pg_read_or_for_non_admin() {
        let storage = Arc::new(InMemoryStorage::new());
        seed_user(&storage, "adm-1", "admin");
        seed_user(&storage, "usr-1", "user");
        let outbound = Arc::new(StaticKmasOutbound { calls: AtomicUsize::new(0) });
        let mut state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(), storage.clone(), "pg17-direct",
        ).with_outbound(outbound.clone());
        state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
        assert!(!is_admin_caller(&state, &anon_ctx()) && !is_admin_caller(&state, &user_ctx("usr-1")));
        assert!(!is_admin_caller(&state, &user_ctx("adm-1")));
        let mut mixed_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        mixed_cfg.legacy_api_upstream_url = Some("http://127.0.0.1:49999".into());
        let mixed = CoreState::with_storage(mixed_cfg, storage, "in-memory");
        assert!(!mixed.rust_db_authoritative() && !is_admin_caller(&mixed, &user_ctx("adm-1")));
        let noop = handle_merge_on_access_with_env(
            &make_req(HttpMethod::Post, "/api/kmas/merge-on-access", vec![]), &anon_ctx(), &state, &|_| None,
        ).unwrap().unwrap();
        assert_eq!((noop.status, body_json(&noop)["enabled"].clone()), (200, json!(false)));
        state.kmas_merge.state.lock().unwrap().cache = Some(KmasMergeCacheEntry {
            completed_at_ms: unix_timestamp_ms(), attempted: 1, matched: 1, updated: 0,
        });
        let force_req = make_req(HttpMethod::Post, "/api/kmas/merge-on-access?force=1", vec![]);
        for ctx in [anon_ctx(), user_ctx("usr-1"), user_ctx("adm-1")] {
            let res = handle_merge_on_access_with_env(&force_req, &ctx, &state, &|k| (k == "KMAS_PRV_KEY").then(|| "key".into())).unwrap().unwrap();
            assert_eq!((res.status, body_json(&res)["cached"].clone()), (200, json!(true)));
        }
        assert_eq!(outbound.calls.load(Ordering::SeqCst), 0);
    }
}
