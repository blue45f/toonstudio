#![forbid(unsafe_code)]
//! `learning` 모듈 순수 Rust 핸들러 (`GET /api/learning/youtube/search`).

use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::security_middleware::{extract_client_ip, ApiError};

const YOUTUBE_SEARCH_ENDPOINT: &str = "https://www.googleapis.com/youtube/v3/search";
const CACHE_TTL_MS: u64 = 10 * 60 * 1_000;
const MAX_CACHE_ENTRIES: usize = 100;
const RATE_LIMIT_WINDOW_MS: u64 = 60_000;
const RATE_LIMIT_MAX: usize = 30;
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeLearningVideo {
    pub id: String,
    pub title: String,
    pub description: String,
    pub channel_title: String,
    pub published_at: String,
    pub thumbnail_url: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeLearningSearchResult {
    pub configured: bool,
    pub query: String,
    pub items: Vec<YouTubeLearningVideo>,
    pub fallback_url: String,
    pub status: &'static str,
}

struct CacheEntry {
    cached_at_ms: u64,
    result: YouTubeLearningSearchResult,
}

struct RateBucket {
    until_ms: u64,
    count: usize,
}

pub struct LearningState {
    cache: Mutex<(HashMap<String, CacheEntry>, VecDeque<String>)>,
    clients: Mutex<HashMap<String, RateBucket>>,
}

impl LearningState {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new((HashMap::new(), VecDeque::new())),
            clients: Mutex::new(HashMap::new()),
        }
    }

    fn take_rate_limit(&self, client_ip: &str, now_ms: u64) -> Result<(), ApiError> {
        let Ok(mut guard) = self.clients.lock() else {
            return Ok(());
        };
        guard.retain(|_, b| b.until_ms > now_ms);
        let key: String = client_ip.chars().take(100).collect();
        if let Some(bucket) = guard.get_mut(&key) {
            if bucket.count >= RATE_LIMIT_MAX {
                return Err(ApiError::new(
                    429,
                    json!({
                        "statusCode": 429,
                        "error": "Too Many Requests",
                        "message": "요청이 많아요. 잠시 후 다시 시도하세요.",
                    }),
                ));
            }
            bucket.count += 1;
        } else if guard.len() < 1_000 {
            guard.insert(
                key,
                RateBucket {
                    until_ms: now_ms + RATE_LIMIT_WINDOW_MS,
                    count: 1,
                },
            );
        } else {
            return Err(ApiError::new(
                429,
                json!({
                    "statusCode": 429,
                    "error": "Too Many Requests",
                    "message": "검색이 혼잡해요. 잠시 후 다시 시도하세요.",
                }),
            ));
        }
        Ok(())
    }

    fn get_cached(&self, key: &str, now_ms: u64) -> Option<YouTubeLearningSearchResult> {
        let mut guard = self.cache.lock().ok()?;
        if let Some(hit) = guard.0.get(key) {
            if now_ms.saturating_sub(hit.cached_at_ms) < CACHE_TTL_MS {
                return Some(hit.result.clone());
            }
        }
        guard.0.remove(key);
        None
    }

    fn put_cached(&self, key: String, now_ms: u64, result: YouTubeLearningSearchResult) {
        let Ok(mut guard) = self.cache.lock() else {
            return;
        };
        if !guard.0.contains_key(&key) {
            guard.1.push_back(key.clone());
        }
        guard.0.insert(
            key,
            CacheEntry {
                cached_at_ms: now_ms,
                result,
            },
        );
        while guard.0.len() > MAX_CACHE_ENTRIES {
            if let Some(old) = guard.1.pop_front() {
                guard.0.remove(&old);
            } else {
                break;
            }
        }
    }
}

impl Default for LearningState {
    fn default() -> Self {
        Self::new()
    }
}

pub fn handle(
    req: &HttpRequest,
    state: &LearningState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_env(req, state, outbound, &|k| std::env::var(k).ok())
}

pub fn handle_with_env(
    req: &HttpRequest,
    state: &LearningState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        || req.path != "/api/learning/youtube/search"
    {
        return Ok(None);
    }
    let now_ms = unix_timestamp_ms();
    state.take_rate_limit(&extract_client_ip(req), now_ms)?;
    let result = search_youtube(
        req.query_first("q"),
        req.query_first("limit"),
        state,
        outbound,
        env,
        now_ms,
    );
    let cacheable = result.status != "temporarily-unavailable"
        && !crate::routes::native_dispatch::has_sensitive_auth_headers(req);
    let mut res = HttpResponse::json(
        200,
        &serde_json::to_value(result).unwrap_or_else(|_| json!({})),
    );
    if cacheable {
        res.set_header(
            "Cache-Control",
            "public, max-age=300, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400",
        );
    } else {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
    }
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    Ok(Some(res))
}

fn normalize_ascii_nfkc_lite(raw: &str) -> String {
    let mapped: String = raw
        .chars()
        .map(|c| match c {
            '\u{3000}' => ' ',
            '\u{FF01}'..='\u{FF5E}' => char::from_u32(u32::from(c) - 0xFEE0).unwrap_or(c),
            other => other,
        })
        .collect();
    mapped
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect()
}

fn resolve_limit(raw: Option<&str>) -> usize {
    raw.and_then(|s| s.trim().parse::<isize>().ok())
        .map(|n| n.clamp(1, 12) as usize)
        .unwrap_or(8)
}

fn youtube_fallback_url(query: &str) -> String {
    let phrase = if query.is_empty() {
        "웹툰 제작 강좌".to_string()
    } else {
        format!("웹툰 {query}")
    };
    format!(
        "https://www.youtube.com/results?search_query={}",
        percent_encode_component(&phrase)
    )
}

fn unavailable_result(query: &str, configured: bool) -> YouTubeLearningSearchResult {
    YouTubeLearningSearchResult {
        configured,
        query: query.to_string(),
        items: Vec::new(),
        fallback_url: youtube_fallback_url(query),
        status: if configured {
            "temporarily-unavailable"
        } else {
            "unconfigured"
        },
    }
}

#[derive(Deserialize)]
struct YouTubePayload {
    #[serde(default)]
    items: Vec<YouTubeEntry>,
}

#[derive(Deserialize)]
struct YouTubeEntry {
    #[serde(default)]
    id: Option<YouTubeVideoId>,
    #[serde(default)]
    snippet: Option<YouTubeSnippet>,
}

#[derive(Deserialize)]
struct YouTubeVideoId {
    #[serde(rename = "videoId", default)]
    video_id: Option<String>,
}

#[derive(Deserialize)]
struct YouTubeSnippet {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(rename = "channelTitle", default)]
    channel_title: Option<String>,
    #[serde(rename = "publishedAt", default)]
    published_at: Option<String>,
    #[serde(default)]
    thumbnails: Option<YouTubeThumbnails>,
}

#[derive(Deserialize)]
struct YouTubeThumbnails {
    #[serde(default)]
    medium: Option<YouTubeThumbUrl>,
    #[serde(default)]
    default: Option<YouTubeThumbUrl>,
}

#[derive(Deserialize)]
struct YouTubeThumbUrl {
    #[serde(default)]
    url: Option<String>,
}

pub fn search_youtube(
    raw_query: Option<&str>,
    raw_limit: Option<&str>,
    state: &LearningState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
    now_ms: u64,
) -> YouTubeLearningSearchResult {
    let query = raw_query.map(normalize_ascii_nfkc_lite).unwrap_or_default();
    let fallback_url = youtube_fallback_url(&query);
    let api_key = env("YOUTUBE_DATA_API_KEY")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            env("YOUTUBE_API_KEY")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });
    let Some(key) = api_key else {
        return unavailable_result(&query, false);
    };
    if query.chars().count() < 2 {
        return unavailable_result(&query, true);
    }
    let limit = resolve_limit(raw_limit);
    let cache_key = format!("{query}:{limit}");
    if let Some(hit) = state.get_cached(&cache_key, now_ms) {
        return hit;
    }

    let q_param = percent_encode_component(&format!("웹툰 {query}"));
    let key_param = percent_encode_component(&key);
    let url = format!(
        "{YOUTUBE_SEARCH_ENDPOINT}?part=snippet&type=video&videoEmbeddable=true&safeSearch=moderate&regionCode=KR&relevanceLanguage=ko&maxResults={limit}&q={q_param}&key={key_param}"
    );
    let Ok(res) = outbound.execute(&OutboundRequest {
        method: "GET".into(),
        url,
        headers: vec![("Accept".into(), "application/json".into())],
        body: None,
        timeout_ms: 6_000,
        max_response_bytes: MAX_RESPONSE_BYTES,
    }) else {
        return unavailable_result(&query, true);
    };
    if res.status != 200 {
        return unavailable_result(&query, true);
    }
    let Ok(payload) = serde_json::from_slice::<YouTubePayload>(&res.body) else {
        return unavailable_result(&query, true);
    };
    let items: Vec<YouTubeLearningVideo> = payload
        .items
        .into_iter()
        .filter_map(|entry| {
            let vid = entry.id?.video_id?.trim().to_string();
            let snip = entry.snippet?;
            let title = snip.title?;
            if vid.is_empty() || title.is_empty() {
                return None;
            }
            let thumb = snip.thumbnails.and_then(|t| {
                t.medium
                    .and_then(|m| m.url)
                    .or_else(|| t.default.and_then(|d| d.url))
            });
            Some(YouTubeLearningVideo {
                id: vid.clone(),
                title: title.chars().take(300).collect(),
                description: snip
                    .description
                    .unwrap_or_default()
                    .chars()
                    .take(600)
                    .collect(),
                channel_title: snip
                    .channel_title
                    .unwrap_or_else(|| "YouTube".into())
                    .chars()
                    .take(200)
                    .collect(),
                published_at: snip.published_at.unwrap_or_default(),
                thumbnail_url: thumb,
                url: format!(
                    "https://www.youtube.com/watch?v={}",
                    percent_encode_component(&vid)
                ),
            })
        })
        .collect();
    let result = YouTubeLearningSearchResult {
        configured: true,
        query,
        items,
        fallback_url,
        status: "ok",
    };
    state.put_cached(cache_key, now_ms, result.clone());
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundError, OutboundResponse};
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockYtClient {
        calls: AtomicUsize,
    }

    impl OutboundHttpClient for MockYtClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(req.url.contains("key=server-only-secret"));
            self.calls.fetch_add(1, Ordering::SeqCst);
            let body = serde_json::to_vec(&json!({
                "items": [{
                    "id": { "videoId": "video123" },
                    "snippet": {
                        "title": "웹툰 액션 콘티",
                        "description": "카메라와 컷 흐름 설명",
                        "channelTitle": "Creator Channel",
                        "publishedAt": "2026-01-02T00:00:00Z",
                        "thumbnails": { "medium": { "url": "https://img.youtube.com/example.jpg" } }
                    }
                }]
            }))
            .unwrap();
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: body.into(),
            })
        }
    }

    #[test]
    fn degrades_when_unconfigured_and_caches_without_exposing_key() {
        let state = LearningState::new();
        let client = MockYtClient {
            calls: AtomicUsize::new(0),
        };
        let unconf = search_youtube(
            Some("콘티 연출"),
            Some("8"),
            &state,
            &client,
            &|_| None,
            100,
        );
        assert!(!unconf.configured);
        assert_eq!(unconf.status, "unconfigured");
        assert!(unconf.items.is_empty());

        let env = |k: &str| {
            if k == "YOUTUBE_DATA_API_KEY" {
                Some("server-only-secret".to_string())
            } else {
                None
            }
        };
        let r1 = search_youtube(Some("액션 콘티"), Some("99"), &state, &client, &env, 200);
        let r2 = search_youtube(Some("액션 콘티"), Some("99"), &state, &client, &env, 300);
        assert!(r1.configured);
        assert_eq!(r1.status, "ok");
        assert_eq!(r1.items[0].id, "video123");
        assert!(!serde_json::to_string(&r1)
            .unwrap()
            .contains("server-only-secret"));
        assert_eq!(r2.items.len(), 1);
        assert_eq!(client.calls.load(Ordering::SeqCst), 1);
    }
}
