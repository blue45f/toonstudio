//! `research` 검색 공급자 어댑터 및 SSRF 안전 URL 정규화기.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::Mutex;
use std::time::Duration;

use crate::crypto::unix_timestamp_ms;
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use crate::security_middleware::ApiError;

pub(super) const DEFAULT_PROVIDER: &str = "deepseek";
const DEFAULT_DEEPSEEK_BASE_URL: &str = "https://api.deepseek.com";
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MIN_REQUEST_INTERVAL_MS: u64 = 200;
const MAX_FETCH_CHARS: usize = 20_000;
const RESEARCH_RATE_WINDOW_MS: u64 = 60_000;
const RESEARCH_RATE_MAX_REQ_PER_USER: u32 = 20;
const RESEARCH_RATE_MAX_ENTRIES: usize = 4_096;

pub struct ResearchState {
    throttle_ms: Mutex<u64>,
    user_rate: Mutex<HashMap<String, (u64, u32)>>,
}

impl ResearchState {
    pub fn new() -> Self {
        Self {
            throttle_ms: Mutex::new(0),
            user_rate: Mutex::new(HashMap::new()),
        }
    }

    pub(super) fn check_user_rate_limit(&self, user_id: &str, now_ms: u64) -> Result<(), ApiError> {
        let Ok(mut map) = self.user_rate.lock() else {
            return Ok(());
        };
        if map.len() >= RESEARCH_RATE_MAX_ENTRIES {
            map.retain(|_, (win_start, _)| {
                now_ms.saturating_sub(*win_start) < RESEARCH_RATE_WINDOW_MS
            });
            if map.len() >= RESEARCH_RATE_MAX_ENTRIES {
                map.clear();
            }
        }
        let entry = map.entry(user_id.to_string()).or_insert((now_ms, 0));
        if now_ms.saturating_sub(entry.0) >= RESEARCH_RATE_WINDOW_MS {
            *entry = (now_ms, 1);
            return Ok(());
        }
        if entry.1 >= RESEARCH_RATE_MAX_REQ_PER_USER {
            return Err(ApiError::new(
                429,
                json!({
                    "code": "RESEARCH_RATE_LIMITED",
                    "message": "리서치 요청이 너무 많아요. 잠시 후 다시 시도하세요.",
                }),
            ));
        }
        entry.1 += 1;
        Ok(())
    }

    pub(super) fn wait_throttle(&self) {
        let sleep_ms = {
            let Ok(mut next_allowed) = self.throttle_ms.lock() else {
                return;
            };
            let now = unix_timestamp_ms();
            let scheduled = now.max(*next_allowed);
            *next_allowed = scheduled.saturating_add(MIN_REQUEST_INTERVAL_MS);
            scheduled.saturating_sub(now)
        };
        if sleep_ms > 0 {
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }
    }
}

impl Default for ResearchState {
    fn default() -> Self {
        Self::new()
    }
}

pub(super) struct ProviderConfig {
    pub provider: String,
    pub api_key: String,
    pub base_url: String,
    pub timeout_ms: u64,
}

pub(super) struct ErrorCodes {
    pub invalid_query: &'static str,
    pub invalid_url: &'static str,
    pub auth: &'static str,
    pub rate_limited: &'static str,
    pub timeout: &'static str,
    pub upstream: &'static str,
}

pub(super) const DEEPSEEK_CODES: ErrorCodes = ErrorCodes {
    invalid_query: "DEEPSEEK_INVALID_QUERY",
    invalid_url: "DEEPSEEK_INVALID_URL",
    auth: "DEEPSEEK_AUTH_ERROR",
    rate_limited: "DEEPSEEK_RATE_LIMITED",
    timeout: "DEEPSEEK_TIMEOUT",
    upstream: "DEEPSEEK_UPSTREAM_ERROR",
};

pub(super) const GENERIC_CODES: ErrorCodes = ErrorCodes {
    invalid_query: "SEARCH_INVALID_QUERY",
    invalid_url: "SEARCH_INVALID_URL",
    auth: "SEARCH_AUTH_ERROR",
    rate_limited: "SEARCH_RATE_LIMITED",
    timeout: "SEARCH_TIMEOUT",
    upstream: "SEARCH_UPSTREAM_ERROR",
};

#[derive(Clone)]
pub(super) struct SearchResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
    pub summary: String,
    pub site_name: String,
    pub relevance_score: f64,
    pub authority: f64,
}

pub(super) struct FetchPageResult {
    pub title: String,
    pub content: String,
}

fn parse_pos_u64(raw: Option<String>, fallback: u64) -> u64 {
    raw.and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&v| v > 0)
        .unwrap_or(fallback)
}

pub(super) fn resolve_provider_name(env: &dyn Fn(&str) -> Option<String>) -> String {
    env("RESEARCH_SEARCH_PROVIDER")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_PROVIDER.to_string())
}

pub(super) fn resolve_config(env: &dyn Fn(&str) -> Option<String>) -> Option<ProviderConfig> {
    let api_key = env("RESEARCH_SEARCH_API_KEY")
        .or_else(|| env("DEEPSEEK_API_KEY"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    let provider = resolve_provider_name(env);
    let base_url = env("RESEARCH_SEARCH_BASE_URL")
        .or_else(|| env("DEEPSEEK_BASE_URL"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            (provider == DEFAULT_PROVIDER).then(|| DEFAULT_DEEPSEEK_BASE_URL.to_string())
        })?;
    let timeout_ms = parse_pos_u64(
        env("RESEARCH_SEARCH_TIMEOUT_MS").or_else(|| env("DEEPSEEK_TIMEOUT_MS")),
        DEFAULT_TIMEOUT_MS,
    );
    Some(ProviderConfig {
        provider,
        api_key,
        base_url: base_url.trim_end_matches('/').to_string(),
        timeout_ms,
    })
}

pub(super) fn resolve_pricing(env: &dyn Fn(&str) -> Option<String>) -> (u64, u64) {
    let per_search = parse_pos_u64(
        env("RESEARCH_CREDITS_PER_SEARCH").or_else(|| env("DEEPSEEK_CREDITS_PER_SEARCH")),
        1,
    );
    let per_fetch = parse_pos_u64(
        env("RESEARCH_CREDITS_PER_FETCH").or_else(|| env("DEEPSEEK_CREDITS_PER_FETCH")),
        1,
    );
    (per_search, per_fetch)
}

pub(super) fn active_cfg_and_codes(
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<(ProviderConfig, &'static ErrorCodes, (u64, u64)), ApiError> {
    let cfg = resolve_config(env).ok_or_else(|| {
        ApiError::new(
            503,
            json!({
                "code": "RESEARCH_NOT_CONFIGURED",
                "message": "검색 API 키가 설정되지 않아 리서치 기능을 사용할 수 없어요.",
            }),
        )
    })?;
    let codes = if cfg.provider == DEFAULT_PROVIDER {
        &DEEPSEEK_CODES
    } else {
        &GENERIC_CODES
    };
    if !cfg.base_url.starts_with("https://") {
        return Err(ApiError::new(
            502,
            json!({ "code": codes.upstream, "message": "검색 API URL은 HTTPS여야 해요." }),
        ));
    }
    Ok((cfg, codes, resolve_pricing(env)))
}

fn bounded_str(val: Option<&Value>, max_chars: usize) -> String {
    val.and_then(Value::as_str)
        .map(|s| s.trim().chars().take(max_chars).collect())
        .unwrap_or_default()
}

fn bounded_num(val: Option<&Value>, min: f64, max: f64) -> f64 {
    val.and_then(Value::as_f64)
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(min, max))
        .unwrap_or(min)
}

pub(super) fn truncate_chars(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        text.to_string()
    } else {
        let mut s: String = text.chars().take(max_chars).collect();
        s.push('…');
        s
    }
}

pub(super) fn normalize_fetch_url(raw: &str, codes: &ErrorCodes) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.chars().any(char::is_whitespace)
        || !trimmed.starts_with("https://")
    {
        return Err(ApiError::new(
            400,
            json!({ "code": codes.invalid_url, "message": "가져올 URL은 올바른 HTTPS 주소여야 해요." }),
        ));
    }
    let after = &trimmed["https://".len()..];
    let authority = after.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(ApiError::new(
            400,
            json!({ "code": codes.invalid_url, "message": "허용되지 않는 URL 형식이에요." }),
        ));
    }
    let host_raw = if let Some(rest) = authority.strip_prefix('[') {
        rest.split(']').next().unwrap_or("")
    } else if let Some((h, p)) = authority.split_once(':') {
        if p != "443" {
            return Err(ApiError::new(
                400,
                json!({ "code": codes.invalid_url, "message": "비표준 포트는 허용되지 않아요." }),
            ));
        }
        h
    } else {
        authority
    };
    let host_lower = host_raw.to_ascii_lowercase();
    let blocked_host = host_lower.is_empty()
        || host_lower == "localhost"
        || host_lower.ends_with(".local")
        || host_lower.ends_with(".internal");
    let is_blocked_v4 = |v4: Ipv4Addr| {
        let o = v4.octets();
        let is_cgnat = o[0] == 100 && (o[1] & 0xc0) == 64;
        let is_benchmark = o[0] == 198 && (o[1] & 0xfe) == 18;
        v4.is_loopback()
            || v4.is_private()
            || v4.is_link_local()
            || v4.is_unspecified()
            || v4.is_broadcast()
            || v4.is_multicast()
            || is_cgnat
            || is_benchmark
    };
    let blocked_ip = host_lower.parse::<IpAddr>().is_ok_and(|ip| match ip {
        IpAddr::V4(v4) => is_blocked_v4(v4),
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
                || v6.to_ipv4_mapped().is_some_and(is_blocked_v4)
        }
    });
    if blocked_host || blocked_ip {
        return Err(ApiError::new(
            400,
            json!({ "code": codes.invalid_url, "message": "사설·로컬 주소는 가져올 수 없어요." }),
        ));
    }
    Ok(trimmed.to_string())
}

fn post_search_api(
    cfg: &ProviderConfig,
    codes: &ErrorCodes,
    path: &str,
    payload: &Value,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Value, ApiError> {
    state.wait_throttle();
    let body = serde_json::to_vec(payload).map_err(|_| {
        ApiError::new(
            400,
            json!({ "code": codes.invalid_query, "message": "요청 형식이 올바르지 않아요." }),
        )
    })?;
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: format!("{}{path}", cfg.base_url),
            headers: vec![
                ("Authorization".into(), format!("Bearer {}", cfg.api_key)),
                ("Content-Type".into(), "application/json".into()),
                ("Accept".into(), "application/json".into()),
            ],
            body: Some(body.into()),
            timeout_ms: cfg.timeout_ms,
            max_response_bytes: 4 * 1024 * 1024,
        })
        .map_err(|err| match err {
            OutboundError::Timeout => ApiError::new(
                504,
                json!({ "code": codes.timeout, "message": "검색 API 호출 시간이 초과됐어요." }),
            ),
            _ => ApiError::new(
                502,
                json!({ "code": codes.upstream, "message": "검색 API 호출 중 오류가 발생했어요." }),
            ),
        })?;
    if res.status == 401 || res.status == 403 {
        return Err(ApiError::new(
            503,
            json!({ "code": codes.auth, "message": "검색 API 키가 유효하지 않거나 권한이 없어요." }),
        ));
    }
    if res.status == 429 {
        return Err(ApiError::new(
            429,
            json!({ "code": codes.rate_limited, "message": "검색 API 호출 한도에 도달했어요. 잠시 후 다시 시도하세요." }),
        ));
    }
    if !(200..300).contains(&res.status) {
        return Err(ApiError::new(
            502,
            json!({ "code": codes.upstream, "message": format!("검색 API 호출이 실패했어요 (HTTP {}).", res.status) }),
        ));
    }
    serde_json::from_slice::<Value>(&res.body).map_err(|_| {
        ApiError::new(
            502,
            json!({ "code": codes.upstream, "message": "검색 API 응답을 해석하지 못했어요." }),
        )
    })
}

pub(super) fn provider_search(
    cfg: &ProviderConfig,
    codes: &ErrorCodes,
    query: &str,
    count: usize,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Vec<SearchResult>, ApiError> {
    let body = post_search_api(
        cfg,
        codes,
        "/v1/tools/search",
        &json!({ "query": query, "count": count.clamp(1, 50), "need_content": false }),
        state,
        outbound,
    )?;
    let Some(arr) = body.get("results").and_then(Value::as_array) else {
        return Ok(Vec::new());
    };
    let mut results = Vec::new();
    for item in arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let url = bounded_str(obj.get("url"), 2048);
        if url.is_empty() {
            continue;
        }
        let rel = obj
            .get("rerank_score")
            .or_else(|| obj.get("relevance_score"));
        results.push(SearchResult {
            title: bounded_str(obj.get("title"), 300),
            url,
            snippet: bounded_str(obj.get("snippet"), 500),
            summary: bounded_str(obj.get("summary"), 1000),
            site_name: bounded_str(
                obj.get("site_name")
                    .or_else(|| obj.get("siteName"))
                    .or_else(|| obj.get("site")),
                200,
            ),
            relevance_score: bounded_num(rel, 0.0, 3.0),
            authority: bounded_num(obj.get("authority"), -1.0, 4.0),
        });
    }
    results.sort_by(|a, b| {
        b.relevance_score
            .partial_cmp(&a.relevance_score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                b.authority
                    .partial_cmp(&a.authority)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });
    Ok(results)
}

pub(super) fn provider_fetch_page(
    cfg: &ProviderConfig,
    codes: &ErrorCodes,
    url: &str,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
) -> Result<FetchPageResult, ApiError> {
    let normalized = normalize_fetch_url(url, codes)?;
    let body = post_search_api(
        cfg,
        codes,
        "/v1/tools/fetch",
        &json!({ "url": normalized }),
        state,
        outbound,
    )?;
    Ok(FetchPageResult {
        title: bounded_str(body.get("title"), 300),
        content: bounded_str(body.get("content"), MAX_FETCH_CHARS),
    })
}
