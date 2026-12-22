//! 공통 프로세스 로컬 고정 윈도 요청 한도 (`apps/api/src/platform/http/api-rate-limit.ts` 계약 일치).
//!
//! 혼합 NestJS upstream 모드에서는 이중 카운트를 피하기 위해 `route_request`에 강제 연결하지 않고,
//! 단독 Rust 컷오버 전환 시 그대로 활성화할 준비 모듈·검증 계약으로 유지한다.

use std::collections::hash_map::Entry;
use std::collections::HashMap;
use std::sync::Mutex;

use crate::crypto::{unix_timestamp_ms, Sha256Hasher};
use crate::http_types::{percent_decode_str, HttpRequest, HttpResponse};

pub const WINDOW_MS: u64 = 60_000;
pub const DEFAULT_MAXIMUM_BUCKETS: usize = 20_000;
pub const RATE_LIMITED_CODE: &str = "rate_limited";
pub const RATE_LIMITED_MESSAGE: &str = "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";

const GUEST_TOKEN_SUBSTRINGS: [&str; 6] = [
    "/creator/review/",
    "/handoff/guest-links",
    "/version-shares",
    "/pinned-review-shares",
    "/public-reviews",
    "/rights-certificate",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateLimitGroup {
    GuestToken,
    StudioEcosystem,
    Write,
    Read,
}

impl RateLimitGroup {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::GuestToken => "guest-token",
            Self::StudioEcosystem => "studio-ecosystem",
            Self::Write => "write",
            Self::Read => "read",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RateLimitPolicy {
    pub group: RateLimitGroup,
    pub limit: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateLimitDecision {
    Allowed,
    Limited { retry_after_secs: u64 },
}

impl RateLimitDecision {
    pub fn into_response(self) -> Option<HttpResponse> {
        match self {
            Self::Allowed => None,
            Self::Limited { retry_after_secs } => Some(rate_limited_response(retry_after_secs)),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Bucket { count: u32, expires_at_ms: u64 }

struct LimiterState {
    buckets: HashMap<[u8; 32], Bucket>,
    next_sweep_at_ms: u64,
}

/// 프로세스 로컬 고정 윈도 요청 한도기 (`[u8; 32]` SHA-256 키로 힙 문자열 할당 0건).
pub struct SharedRateLimiter {
    maximum_buckets: usize,
    inner: Mutex<LimiterState>,
}

impl Default for SharedRateLimiter {
    fn default() -> Self { Self::new(DEFAULT_MAXIMUM_BUCKETS) }
}

impl SharedRateLimiter {
    pub fn new(maximum_buckets: usize) -> Self {
        Self {
            maximum_buckets,
            inner: Mutex::new(LimiterState { buckets: HashMap::new(), next_sweep_at_ms: 0 }),
        }
    }

    pub fn check(
        &self,
        method: &str,
        raw_pathname: &str,
        user_id: Option<&str>,
        client_ip: Option<&str>,
        at_ms: u64,
    ) -> RateLimitDecision {
        let Some(policy) = policy_for(method, raw_pathname) else {
            return RateLimitDecision::Allowed;
        };
        let key = bucket_key(policy.group, user_id, client_ip);
        let Ok(mut state) = self.inner.lock() else {
            return RateLimitDecision::Limited { retry_after_secs: 60 };
        };
        if at_ms >= state.next_sweep_at_ms {
            state.buckets.retain(|_, bucket| bucket.expires_at_ms > at_ms);
            state.next_sweep_at_ms = at_ms.saturating_add(WINDOW_MS);
        }
        let current_len = state.buckets.len();
        match state.buckets.entry(key) {
            Entry::Occupied(mut entry) => {
                let bucket = entry.get_mut();
                if bucket.expires_at_ms > at_ms {
                    if bucket.count >= policy.limit {
                        let retry_after_secs = bucket.expires_at_ms.saturating_sub(at_ms).div_ceil(1000).max(1);
                        return RateLimitDecision::Limited { retry_after_secs };
                    }
                    bucket.count = bucket.count.saturating_add(1);
                } else {
                    *bucket = Bucket { count: 1, expires_at_ms: at_ms.saturating_add(WINDOW_MS) };
                }
                RateLimitDecision::Allowed
            }
            Entry::Vacant(entry) => {
                // 활성 버킷을 밀어내 우회로를 만들지 않고 새 신원을 잠시 거절한다.
                if current_len >= self.maximum_buckets {
                    return RateLimitDecision::Limited { retry_after_secs: 60 };
                }
                entry.insert(Bucket { count: 1, expires_at_ms: at_ms.saturating_add(WINDOW_MS) });
                RateLimitDecision::Allowed
            }
        }
    }

    pub fn check_request(&self, req: &HttpRequest, client_ip: Option<&str>, at_ms: u64) -> Option<HttpResponse> {
        let user_id = single_header_value(req, "x-user-id");
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        self.check(req.method.as_str(), raw_pathname, user_id, client_ip, at_ms).into_response()
    }

    pub fn check_request_now(&self, req: &HttpRequest, client_ip: Option<&str>) -> Option<HttpResponse> {
        self.check_request(req, client_ip, unix_timestamp_ms())
    }

    pub fn active_bucket_count(&self) -> usize {
        self.inner.lock().map(|state| state.buckets.len()).unwrap_or(0)
    }
}

pub fn extract_raw_pathname(raw_target: &str) -> &str {
    let path_and_query = if raw_target.starts_with("http://") || raw_target.starts_with("https://") {
        raw_target
            .split_once("://")
            .and_then(|(_, rest)| rest.find('/').map(|idx| &rest[idx..]))
            .unwrap_or("/")
    } else {
        raw_target
    };
    let without_query = path_and_query.split_once('?').map(|(p, _)| p).unwrap_or(path_and_query);
    let without_fragment = without_query.split_once('#').map(|(p, _)| p).unwrap_or(without_query);
    if without_fragment.is_empty() { "/" } else { without_fragment }
}

pub fn policy_for(method: &str, raw_pathname: &str) -> Option<RateLimitPolicy> {
    let pathname = normalize_pathname(raw_pathname);
    let mut seg = pathname.split('/').filter(|segment| !segment.is_empty());
    // 상태 확인은 정확한 경로만 제외한다. /community/posts/health 같은 일반 경로는 일반 한도에 포함한다.
    let is_health = matches!(
        (seg.next(), seg.next(), seg.next(), seg.next()),
        (Some("api"), Some("health"), None, None)
            | (Some("api"), Some("health"), Some("live" | "ready"), None)
            | (Some("health"), None, None, None)
            | (Some("health"), Some("live" | "ready"), None, None)
    );
    if is_health || pathname.ends_with("/events/stream") {
        return None;
    }

    let is_write = !(method.eq_ignore_ascii_case("GET")
        || method.eq_ignore_ascii_case("HEAD")
        || method.eq_ignore_ascii_case("OPTIONS"));
    if GUEST_TOKEN_SUBSTRINGS.iter().any(|needle| pathname.contains(needle)) {
        return Some(RateLimitPolicy { group: RateLimitGroup::GuestToken, limit: if is_write { 30 } else { 120 } });
    }
    if pathname.contains("/studio-ecosystem/") {
        return Some(RateLimitPolicy { group: RateLimitGroup::StudioEcosystem, limit: if is_write { 120 } else { 600 } });
    }
    Some(RateLimitPolicy {
        group: if is_write { RateLimitGroup::Write } else { RateLimitGroup::Read },
        limit: if is_write { 600 } else { 1_800 },
    })
}

pub fn bucket_key(group: RateLimitGroup, user_id: Option<&str>, client_ip: Option<&str>) -> [u8; 32] {
    let mut hasher = Sha256Hasher::new();
    hasher.update(group.as_str().as_bytes());
    hasher.update(b"\0");
    match user_id.filter(|id| !id.is_empty()) {
        Some(id) => {
            hasher.update(b"user:");
            hasher.update(id.as_bytes());
        }
        None => {
            hasher.update(b"ip:");
            hasher.update(client_ip.filter(|ip| !ip.is_empty()).unwrap_or("unknown").as_bytes());
        }
    }
    hasher.finalize()
}

pub fn rate_limited_response(retry_after_secs: u64) -> HttpResponse {
    let mut res = HttpResponse::json(
        429,
        &serde_json::json!({
            "statusCode": 429,
            "code": RATE_LIMITED_CODE,
            "message": RATE_LIMITED_MESSAGE,
        }),
    );
    let mut retry_buf = itoa::Buffer::new();
    res.set_header("Retry-After", retry_buf.format(retry_after_secs.max(1)));
    res
}

fn normalize_pathname(raw_pathname: &str) -> String {
    let lowered = raw_pathname.to_lowercase();
    // JS decodeURIComponent와 동일하게 잘린 퍼센트 시퀀스가 있으면 전체 디코딩을 포기하고 소문자 원문을 유지한다.
    if has_truncated_percent(lowered.as_bytes()) {
        return lowered;
    }
    percent_decode_str(&lowered)
        .map(|decoded| decoded.to_lowercase())
        .unwrap_or(lowered)
}

fn has_truncated_percent(bytes: &[u8]) -> bool {
    let mut idx = 0;
    while idx < bytes.len() {
        if bytes[idx] == b'%' {
            if idx + 2 >= bytes.len() {
                return true;
            }
            idx += 3;
        } else {
            idx += 1;
        }
    }
    false
}

fn single_header_value<'a>(req: &'a HttpRequest, name: &str) -> Option<&'a str> {
    let mut found: Option<&'a str> = None;
    for (key, value) in &req.headers {
        if key.eq_ignore_ascii_case(name) {
            if found.is_some() {
                return None;
            }
            found = Some(value.as_str());
        }
    }
    found.filter(|value| !value.is_empty())
}
