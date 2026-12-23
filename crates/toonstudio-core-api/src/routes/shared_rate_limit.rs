//! 공통 프로세스 로컬 고정 윈도 요청 한도 (`apps/api/src/platform/http/api-rate-limit.ts` 계약 일치).
//!
//! `CoreState.rate_limiter`로 라이브 요청 경로(`route_request`)에 연결되어 있으며,
//! 라이브 경로는 검증된 세션 사용자 ID(`ctx.auth_user`)만 신원으로 인정하고 비검증 `x-user-id` 헤더를 무시한다.
//! 단독 Rust 컷오버 모드 및 혼합 Strangler 모드의 확정 네이티브 경로는 핸들러 부수효과 전에 선행 검사하고,
//! NestJS upstream으로 프록시되는 요청은 집계하지 않아 이중 카운트를 방지한다.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::Mutex;

use crate::config::ServerConfig;
use crate::crypto::{constant_time_eq, unix_timestamp_ms, Sha256Hasher};
use crate::http_types::{percent_decode_str, HttpRequest, HttpResponse};
use crate::security_middleware::EDGE_ORIGIN_AUTH_HEADER;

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

    /// 검증된 세션 사용자 ID만 사용하는 라이브 요청 경로용 한도 검사기.
    /// 비검증 `x-user-id` 헤더는 절대 신뢰하지 않는다.
    pub fn check_authenticated_request(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
        at_ms: u64,
    ) -> Option<HttpResponse> {
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        self.check(
            req.method.as_str(),
            raw_pathname,
            authenticated_user_id,
            client_ip,
            at_ms,
        )
        .into_response()
    }

    pub fn check_authenticated_request_now(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
    ) -> Option<HttpResponse> {
        self.check_authenticated_request(req, authenticated_user_id, client_ip, unix_timestamp_ms())
    }

    /// 버킷을 생성하거나 카운트를 증가시키지 않고 이미 한도에 도달했는지만 선행 확인한다.
    pub fn peek_authenticated_request_now(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
    ) -> Option<HttpResponse> {
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        let policy = policy_for(req.method.as_str(), raw_pathname)?;
        let at_ms = unix_timestamp_ms();
        let key = bucket_key(policy.group, authenticated_user_id, client_ip);
        let Ok(state) = self.inner.lock() else {
            return Some(rate_limited_response(60));
        };
        if let Some(bucket) = state.buckets.get(&key) {
            if bucket.expires_at_ms > at_ms && bucket.count >= policy.limit {
                let retry_after_secs = bucket.expires_at_ms.saturating_sub(at_ms).div_ceil(1000).max(1);
                return Some(rate_limited_response(retry_after_secs));
            }
            return None;
        }
        if state.buckets.len() >= self.maximum_buckets {
            let active = state.buckets.values().filter(|bucket| bucket.expires_at_ms > at_ms).count();
            if active >= self.maximum_buckets {
                return Some(rate_limited_response(60));
            }
        }
        None
    }

    /// NestJS `sessionAuth` 미들웨어가 이미 `x-user-id`를 덮어쓴 뒤의 헤더 정규화 동등성 검증용 헬퍼.
    pub fn check_request(&self, req: &HttpRequest, client_ip: Option<&str>, at_ms: u64) -> Option<HttpResponse> {
        let user_id = single_header_value(req, "x-user-id");
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        self.check(req.method.as_str(), raw_pathname, user_id, client_ip, at_ms).into_response()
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

/// 신뢰 경계를 통과한 클라이언트 IP만 반환한다.
///
/// 비신뢰 직접 연결은 `X-Forwarded-For`·`CF-Connecting-IP` 스푸핑을 무시하고 `peer` 소켓 주소로
/// 고정한다. 에지 출처 비밀(`x-toonstudio-origin-secret`)을 증명한 Cloudflare 에지 요청이나
/// `AUTH_TRUSTED_PROXY_*` 허용 목록에 등록된 프록시 경유 요청에서만 전달 IP 헤더를 인정한다.
pub fn resolve_rate_limit_client_ip(
    req: &HttpRequest,
    peer: Option<IpAddr>,
    config: &ServerConfig,
) -> Option<String> {
    resolve_rate_limit_client_ip_with_env(req, peer, config, |key| {
        std::env::var(key).unwrap_or_default()
    })
}

fn resolve_rate_limit_client_ip_with_env(
    req: &HttpRequest,
    peer: Option<IpAddr>,
    config: &ServerConfig,
    env: impl Fn(&str) -> String,
) -> Option<String> {
    let edge_authenticated = config.edge_origin_secret.as_deref().is_some_and(|expected| {
        single_header_value(req, EDGE_ORIGIN_AUTH_HEADER)
            .is_some_and(|supplied| constant_time_eq(supplied.as_bytes(), expected))
    });
    if edge_authenticated && env("AUTH_EDGE_CLIENT_IP_ENABLED") == "true" {
        if let Some(addr) = single_header_value(req, "x-toonstudio-client-ip")
            .and_then(parse_canonical_ip)
        {
            return Some(addr.to_string());
        }
    }
    if env("AUTH_TRUSTED_PROXY_ENABLED") == "true" {
        if let Some(addr) = resolve_trusted_proxy_ip(req, peer, &env) {
            return Some(addr.to_string());
        }
    }
    peer.map(|addr| addr.to_canonical().to_string())
}

fn resolve_trusted_proxy_ip(
    req: &HttpRequest,
    peer: Option<IpAddr>,
    env: &impl Fn(&str) -> String,
) -> Option<IpAddr> {
    let trusted_raw = env("AUTH_TRUSTED_PROXY_IPS");
    if trusted_raw.trim().is_empty() {
        return None;
    }
    let trusted = trusted_raw
        .split(',')
        .map(parse_canonical_ip)
        .collect::<Option<HashSet<_>>>()?;
    if !trusted.contains(&peer?.to_canonical()) {
        return None;
    }
    let header = env("AUTH_TRUSTED_CLIENT_IP_HEADER");
    let raw = single_header_value(req, &header)?;
    match header.as_str() {
        "cf-connecting-ip" | "x-real-ip" => parse_canonical_ip(raw),
        "x-forwarded-for" => {
            let max_hops_raw = env("AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS");
            let max_hops = if max_hops_raw.trim().is_empty() {
                8
            } else {
                max_hops_raw.trim().parse::<usize>().ok()?
            };
            if !(1..=32).contains(&max_hops) || raw.split(',').count() > max_hops {
                return None;
            }
            let hops = raw
                .split(',')
                .map(parse_canonical_ip)
                .collect::<Option<Vec<_>>>()?;
            hops.iter()
                .rev()
                .find(|addr| !trusted.contains(addr))
                .or_else(|| hops.first())
                .copied()
        }
        _ => None,
    }
}

fn parse_canonical_ip(raw: &str) -> Option<IpAddr> {
    let trimmed = raw.trim();
    let unbracketed = trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(trimmed);
    unbracketed.parse::<IpAddr>().ok().map(|addr| addr.to_canonical())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::{parse_request_target, HttpMethod};
    use bytes::Bytes;

    fn test_config(edge_secret: Option<&str>) -> ServerConfig {
        ServerConfig::from_env_map(|key| match key {
            "CLOUDFLARE_EDGE_ORIGIN_SECRET" => edge_secret.map(str::to_string),
            _ => None,
        })
        .expect("valid test config")
    }

    fn req_with_headers(headers: &[(&str, &str)]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target("/api/titles");
        HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/titles".to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            body: Bytes::new(),
        }
    }

    #[test]
    fn untrusted_clients_cannot_spoof_forwarded_headers() {
        let cfg = test_config(None);
        let peer = Some("127.0.0.1".parse::<IpAddr>().unwrap());
        let req = req_with_headers(&[
            ("cf-connecting-ip", "203.0.113.10"),
            ("x-forwarded-for", "198.51.100.20"),
            ("x-toonstudio-client-ip", "198.51.100.30"),
        ]);
        assert_eq!(
            resolve_rate_limit_client_ip_with_env(&req, peer, &cfg, |_| String::new()),
            Some("127.0.0.1".to_string())
        );

        let secret = "edge-secret-0123456789abcdef0123456789";
        let secret_cfg = test_config(Some(secret));
        let wrong_secret_req = req_with_headers(&[
            (EDGE_ORIGIN_AUTH_HEADER, "wrong-secret-0123456789abcdef01234567"),
            ("cf-connecting-ip", "203.0.113.10"),
        ]);
        assert_eq!(
            resolve_rate_limit_client_ip_with_env(&wrong_secret_req, peer, &secret_cfg, |_| {
                String::new()
            }),
            Some("127.0.0.1".to_string())
        );
    }

    #[test]
    fn edge_authenticated_requests_require_flag_and_dedicated_client_ip_header() {
        let secret = "edge-secret-0123456789abcdef0123456789";
        let cfg = test_config(Some(secret));
        let peer = Some("10.0.0.2".parse::<IpAddr>().unwrap());

        // AUTH_EDGE_CLIENT_IP_ENABLED가 꺼져 있으면 cf-connecting-ip·최좌측 XFF를 신뢰하지 않는다.
        let cf_req = req_with_headers(&[
            (EDGE_ORIGIN_AUTH_HEADER, secret),
            ("cf-connecting-ip", "::ffff:203.0.113.42"),
            ("x-forwarded-for", "198.51.100.1, 10.0.0.1"),
            ("x-toonstudio-client-ip", "198.51.100.88"),
        ]);
        assert_eq!(
            resolve_rate_limit_client_ip_with_env(&cf_req, peer, &cfg, |_| String::new()),
            Some("10.0.0.2".to_string())
        );

        // 플래그가 켜져 있어도 x-toonstudio-client-ip가 없으면 최좌측 XFF/CF 헤더로 폴백하지 않는다.
        let xff_only_req = req_with_headers(&[
            (EDGE_ORIGIN_AUTH_HEADER, secret),
            ("cf-connecting-ip", "203.0.113.42"),
            ("x-forwarded-for", "198.51.100.77, 172.70.0.1"),
        ]);
        assert_eq!(
            resolve_rate_limit_client_ip_with_env(&xff_only_req, peer, &cfg, |key| {
                if key == "AUTH_EDGE_CLIENT_IP_ENABLED" {
                    "true".to_string()
                } else {
                    String::new()
                }
            }),
            Some("10.0.0.2".to_string())
        );

        let dedicated_req = req_with_headers(&[
            (EDGE_ORIGIN_AUTH_HEADER, secret),
            ("x-toonstudio-client-ip", "::ffff:198.51.100.88"),
            ("cf-connecting-ip", "172.70.0.9"),
        ]);
        assert_eq!(
            resolve_rate_limit_client_ip_with_env(&dedicated_req, peer, &cfg, |key| {
                if key == "AUTH_EDGE_CLIENT_IP_ENABLED" {
                    "true".to_string()
                } else {
                    String::new()
                }
            }),
            Some("198.51.100.88".to_string())
        );
    }

    #[test]
    fn authenticated_request_check_ignores_raw_x_user_id_header_and_peek_does_not_mutate() {
        let limiter = SharedRateLimiter::default();
        let req_spoof = req_with_headers(&[("x-user-id", "spoofed-attacker")]);
        assert!(limiter
            .peek_authenticated_request_now(&req_spoof, None, Some("198.51.100.1"))
            .is_none());
        assert_eq!(limiter.active_bucket_count(), 0);

        let now = unix_timestamp_ms();
        for idx in 0..30 {
            let spoof_header = format!("spoof-{idx}");
            let mut post_req = req_with_headers(&[("x-user-id", &spoof_header)]);
            post_req.method = HttpMethod::Post;
            post_req.raw_target = "/api/creator/review/test".to_string();
            assert!(limiter
                .check_authenticated_request(&post_req, None, Some("198.51.100.1"), now)
                .is_none());
        }
        assert_eq!(limiter.active_bucket_count(), 1);

        let mut blocked_req = req_with_headers(&[("x-user-id", "spoof-new")]);
        blocked_req.method = HttpMethod::Post;
        blocked_req.raw_target = "/api/creator/review/test".to_string();
        assert_eq!(
            limiter
                .peek_authenticated_request_now(&blocked_req, None, Some("198.51.100.1"))
                .map(|r| r.status),
            Some(429)
        );
        assert_eq!(
            limiter
                .check_authenticated_request(&blocked_req, None, Some("198.51.100.1"), now)
                .map(|r| r.status),
            Some(429)
        );
        // 검증된 세션 사용자 ID가 전달되면 별도 사용자 버킷으로 정상 허용된다.
        assert!(limiter
            .check_authenticated_request(&blocked_req, Some("verified-u1"), Some("198.51.100.1"), now)
            .is_none());
        assert_eq!(limiter.active_bucket_count(), 2);
    }

    #[test]
    fn trusted_proxy_allowlist_walks_xff_right_to_left() {
        let cfg = test_config(None);
        let peer = Some("10.0.0.5".parse::<IpAddr>().unwrap());
        let req = req_with_headers(&[("x-forwarded-for", "198.51.100.1, 203.0.113.9, 10.0.0.5")]);
        let resolved = resolve_rate_limit_client_ip_with_env(&req, peer, &cfg, |key| match key {
            "AUTH_TRUSTED_PROXY_ENABLED" => "true".to_string(),
            "AUTH_TRUSTED_PROXY_IPS" => "10.0.0.5".to_string(),
            "AUTH_TRUSTED_CLIENT_IP_HEADER" => "x-forwarded-for".to_string(),
            _ => String::new(),
        });
        assert_eq!(resolved, Some("203.0.113.9".to_string()));
    }
}
