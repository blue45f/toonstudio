//! 공통 프로세스 로컬 고정 윈도 요청 한도 (`apps/api/src/platform/http/api-rate-limit.ts` 계약 일치).
//!
//! `CoreState.rate_limiter`로 라이브 요청 경로(`route_request`)에 연결되어 있으며,
//! 라이브 경로는 검증된 세션 사용자 ID(`ctx.auth_user`)만 신원으로 인정하고 비검증 `x-user-id` 헤더를 무시한다.
//! 단독 Rust 컷오버 모드 및 혼합 Strangler 모드의 확정 네이티브 경로는 핸들러 부수효과 전에 선행 검사하고,
//! NestJS upstream으로 프록시되는 요청은 집계하지 않아 이중 카운트를 방지한다.

use std::borrow::Cow;
use std::collections::hash_map::Entry;
use std::collections::HashMap;
#[cfg(test)]
use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use crate::config::{ServerConfig, TrustedIpHeader};
use crate::crypto::{constant_time_eq, unix_timestamp_ms, Sha256Hasher};
use crate::http_types::{percent_decode_str, HttpRequest, HttpResponse};
use crate::security_middleware::EDGE_ORIGIN_AUTH_HEADER;

const LIMITER_SHARD_COUNT: usize = 16;

pub const WINDOW_MS: u64 = 60_000;
pub const DEFAULT_MAXIMUM_BUCKETS: usize = 20_000;
pub const RATE_LIMITED_CODE: &str = "rate_limited";
pub const RATE_LIMITED_MESSAGE: &str = "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";

pub const IDENTITY_KIND_UNKNOWN: u8 = 0;
pub const IDENTITY_KIND_USER: u8 = 1;
pub const IDENTITY_KIND_IPV4: u8 = 2;
pub const IDENTITY_KIND_IPV6: u8 = 3;
pub const IDENTITY_KIND_RAW_CLIENT: u8 = 4;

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

    pub const fn tag(self) -> u8 {
        match self {
            Self::GuestToken => 1,
            Self::StudioEcosystem => 2,
            Self::Write => 3,
            Self::Read => 4,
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
    min_expires_at_ms: u64,
}

impl LimiterState {
    fn sweep_expired(&mut self, at_ms: u64) -> usize {
        if self.min_expires_at_ms > at_ms {
            return 0;
        }
        let before = self.buckets.len();
        let mut next_min = u64::MAX;
        self.buckets.retain(|_, bucket| {
            if bucket.expires_at_ms > at_ms {
                next_min = next_min.min(bucket.expires_at_ms);
                true
            } else {
                false
            }
        });
        self.min_expires_at_ms = next_min;
        before.saturating_sub(self.buckets.len())
    }
}

struct SweepGuard<'a>(&'a AtomicBool);
impl Drop for SweepGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// 16-샤드 프로세스 로컬 고정 윈도 요청 한도기 (`[u8; 32]` SHA-256 키로 힙 문자열 할당 0건).
pub struct SharedRateLimiter {
    maximum_buckets: usize,
    total_buckets: AtomicUsize,
    sweep_in_progress: AtomicBool,
    shards: [Mutex<LimiterState>; LIMITER_SHARD_COUNT],
}

impl Default for SharedRateLimiter {
    fn default() -> Self { Self::new(DEFAULT_MAXIMUM_BUCKETS) }
}

impl SharedRateLimiter {
    pub fn new(maximum_buckets: usize) -> Self {
        Self {
            maximum_buckets,
            total_buckets: AtomicUsize::new(0),
            sweep_in_progress: AtomicBool::new(false),
            shards: std::array::from_fn(|_| {
                Mutex::new(LimiterState {
                    buckets: HashMap::new(),
                    min_expires_at_ms: u64::MAX,
                })
            }),
        }
    }

    #[inline]
    fn shard_for_key(&self, key: &[u8; 32]) -> &Mutex<LimiterState> {
        &self.shards[(key[0] as usize) & (LIMITER_SHARD_COUNT - 1)]
    }

    fn sweep_all_shards(&self, at_ms: u64) {
        if self
            .sweep_in_progress
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return;
        }
        let _guard = SweepGuard(&self.sweep_in_progress);
        for shard in &self.shards {
            if let Ok(mut s) = shard.lock() {
                let removed = s.sweep_expired(at_ms);
                if removed > 0 {
                    self.total_buckets.fetch_sub(removed, Ordering::Release);
                }
            }
        }
    }

    pub fn prepare_authenticated_bucket(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
    ) -> Option<(RateLimitPolicy, [u8; 32])> {
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        let policy = policy_for(req.method.as_str(), raw_pathname)?;
        let key = bucket_key(policy.group, authenticated_user_id, client_ip);
        Some((policy, key))
    }

    /// 힙 할당 없이 `IpAddr` 바이트를 직접 SHA-256 해시하는 라이브 경로용 버킷 준비기.
    pub fn prepare_authenticated_bucket_ip(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<IpAddr>,
    ) -> Option<(RateLimitPolicy, [u8; 32])> {
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        let policy = policy_for(req.method.as_str(), raw_pathname)?;
        let key = bucket_key_for_ip(policy.group, authenticated_user_id, client_ip);
        Some((policy, key))
    }

    pub fn check_prepared(
        &self,
        policy: RateLimitPolicy,
        key: [u8; 32],
        at_ms: u64,
    ) -> RateLimitDecision {
        for attempt in 0..2 {
            let Ok(mut state) = self.shard_for_key(&key).lock() else {
                return RateLimitDecision::Limited { retry_after_secs: 60 };
            };
            let removed = state.sweep_expired(at_ms);
            if removed > 0 {
                self.total_buckets.fetch_sub(removed, Ordering::Release);
            }
            match state.buckets.entry(key) {
                Entry::Occupied(mut entry) => {
                    let bucket = entry.get_mut();
                    if bucket.count >= policy.limit {
                        let retry_after_secs = bucket.expires_at_ms.saturating_sub(at_ms).div_ceil(1000).max(1);
                        return RateLimitDecision::Limited { retry_after_secs };
                    }
                    bucket.count = bucket.count.saturating_add(1);
                    return RateLimitDecision::Allowed;
                }
                Entry::Vacant(entry) => {
                    if self.maximum_buckets == 0 {
                        return RateLimitDecision::Limited { retry_after_secs: 60 };
                    }
                    // 활성 버킷을 밀어내 우회로를 만들지 않고 새 신원을 잠시 거절한다.
                    let prev = self.total_buckets.fetch_add(1, Ordering::AcqRel);
                    if prev < self.maximum_buckets {
                        let expires_at_ms = at_ms.saturating_add(WINDOW_MS);
                        entry.insert(Bucket { count: 1, expires_at_ms });
                        state.min_expires_at_ms = state.min_expires_at_ms.min(expires_at_ms);
                        return RateLimitDecision::Allowed;
                    }
                    self.total_buckets.fetch_sub(1, Ordering::Release);
                    drop(state);
                    if attempt == 0 {
                        // 다른 샤드에 만료된 슬롯이 있을 수 있으므로 락 해제 후 전 샤드를 1회 정리한다.
                        self.sweep_all_shards(at_ms);
                        if self.total_buckets.load(Ordering::Acquire) < self.maximum_buckets {
                            continue;
                        }
                    }
                    return RateLimitDecision::Limited { retry_after_secs: 60 };
                }
            }
        }
        RateLimitDecision::Limited { retry_after_secs: 60 }
    }

    pub fn peek_prepared(
        &self,
        policy: RateLimitPolicy,
        key: [u8; 32],
        at_ms: u64,
    ) -> Option<HttpResponse> {
        let Ok(state) = self.shard_for_key(&key).lock() else {
            return Some(rate_limited_response(60));
        };
        if let Some(bucket) = state.buckets.get(&key) {
            if bucket.expires_at_ms > at_ms && bucket.count >= policy.limit {
                let retry_after_secs = bucket.expires_at_ms.saturating_sub(at_ms).div_ceil(1000).max(1);
                return Some(rate_limited_response(retry_after_secs));
            }
            return None;
        }
        drop(state);
        if self.maximum_buckets == 0 {
            return Some(rate_limited_response(60));
        }
        if self.total_buckets.load(Ordering::Acquire) >= self.maximum_buckets {
            let mut active = 0_usize;
            for shard in &self.shards {
                if let Ok(s) = shard.lock() {
                    active += if s.min_expires_at_ms > at_ms {
                        s.buckets.len()
                    } else {
                        s.buckets.values().filter(|b| b.expires_at_ms > at_ms).count()
                    };
                }
            }
            if active >= self.maximum_buckets {
                return Some(rate_limited_response(60));
            }
        }
        None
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
        self.check_prepared(policy, key, at_ms)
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
        let (policy, key) = self.prepare_authenticated_bucket(req, authenticated_user_id, client_ip)?;
        self.check_prepared(policy, key, at_ms).into_response()
    }

    pub fn check_authenticated_request_now(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
    ) -> Option<HttpResponse> {
        self.check_authenticated_request(req, authenticated_user_id, client_ip, unix_timestamp_ms())
    }

    pub fn check_authenticated_request_ip_now(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<IpAddr>,
    ) -> Option<HttpResponse> {
        let (policy, key) =
            self.prepare_authenticated_bucket_ip(req, authenticated_user_id, client_ip)?;
        self.check_prepared(policy, key, unix_timestamp_ms())
            .into_response()
    }

    /// 버킷을 생성하거나 카운트를 증가시키지 않고 이미 한도에 도달했는지만 선행 확인한다.
    pub fn peek_authenticated_request_now(
        &self,
        req: &HttpRequest,
        authenticated_user_id: Option<&str>,
        client_ip: Option<&str>,
    ) -> Option<HttpResponse> {
        let (policy, key) = self.prepare_authenticated_bucket(req, authenticated_user_id, client_ip)?;
        self.peek_prepared(policy, key, unix_timestamp_ms())
    }

    /// NestJS `sessionAuth` 미들웨어가 이미 `x-user-id`를 덮어쓴 뒤의 헤더 정규화 동등성 검증용 헬퍼.
    pub fn check_request(&self, req: &HttpRequest, client_ip: Option<&str>, at_ms: u64) -> Option<HttpResponse> {
        let user_id = single_header_value(req, "x-user-id");
        let raw_pathname = extract_raw_pathname(&req.raw_target);
        self.check(req.method.as_str(), raw_pathname, user_id, client_ip, at_ms).into_response()
    }

    pub fn active_bucket_count(&self) -> usize {
        self.shards
            .iter()
            .filter_map(|s| s.lock().ok().map(|state| state.buckets.len()))
            .sum()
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

#[inline]
fn hash_bucket_key(group: RateLimitGroup, identity_kind: u8, payload: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256Hasher::new();
    hasher.update(&[group.tag(), identity_kind]);
    hasher.update(&(payload.len() as u64).to_be_bytes());
    hasher.update(payload);
    hasher.finalize()
}

/// 그룹 태그 1B + 신원 종류 1B + 길이 8B(big-endian) + 본문 바이트의 길이 구분 프레이밍으로
/// 힙 할당 없이 충돌 불가능한 `[u8; 32]` SHA-256 키를 생성한다.
pub fn bucket_key_for_ip(
    group: RateLimitGroup,
    user_id: Option<&str>,
    client_ip: Option<IpAddr>,
) -> [u8; 32] {
    if let Some(id) = user_id.filter(|id| !id.is_empty()) {
        return hash_bucket_key(group, IDENTITY_KIND_USER, id.as_bytes());
    }
    match client_ip.map(|ip| ip.to_canonical()) {
        Some(IpAddr::V4(v4)) => hash_bucket_key(group, IDENTITY_KIND_IPV4, &v4.octets()),
        Some(IpAddr::V6(v6)) => hash_bucket_key(group, IDENTITY_KIND_IPV6, &v6.octets()),
        None => hash_bucket_key(group, IDENTITY_KIND_UNKNOWN, &[]),
    }
}

pub fn bucket_key(group: RateLimitGroup, user_id: Option<&str>, client_ip: Option<&str>) -> [u8; 32] {
    if let Some(id) = user_id.filter(|id| !id.is_empty()) {
        return hash_bucket_key(group, IDENTITY_KIND_USER, id.as_bytes());
    }
    let Some(raw) = client_ip.filter(|ip| !ip.is_empty()) else {
        return hash_bucket_key(group, IDENTITY_KIND_UNKNOWN, &[]);
    };
    if let Some(addr) = parse_canonical_ip(raw) {
        return match addr {
            IpAddr::V4(v4) => hash_bucket_key(group, IDENTITY_KIND_IPV4, &v4.octets()),
            IpAddr::V6(v6) => hash_bucket_key(group, IDENTITY_KIND_IPV6, &v6.octets()),
        };
    }
    hash_bucket_key(group, IDENTITY_KIND_RAW_CLIENT, raw.as_bytes())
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

fn normalize_pathname(raw_pathname: &str) -> Cow<'_, str> {
    if raw_pathname
        .bytes()
        .all(|b| b.is_ascii() && b != b'%' && !b.is_ascii_uppercase())
    {
        return Cow::Borrowed(raw_pathname);
    }
    let lowered = raw_pathname.to_lowercase();
    // JS decodeURIComponent와 동일하게 잘린 퍼센트 시퀀스가 있으면 전체 디코딩을 포기하고 소문자 원문을 유지한다.
    if has_truncated_percent(lowered.as_bytes()) {
        return Cow::Owned(lowered);
    }
    Cow::Owned(
        percent_decode_str(&lowered)
            .map(|decoded| decoded.to_lowercase())
            .unwrap_or(lowered),
    )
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

/// 신뢰 경계를 통과한 클라이언트 IP를 힙 할당 없이 정규화 `IpAddr`로 반환한다.
///
/// 비신뢰 직접 연결은 `X-Forwarded-For`·`CF-Connecting-IP` 스푸핑을 무시하고 `peer` 소켓 주소로
/// 고정한다. 에지 출처 비밀(`x-toonstudio-origin-secret`)을 증명한 Cloudflare 에지 요청이나
/// `AUTH_TRUSTED_PROXY_*` 허용 목록에 등록된 프록시 경유 요청에서만 전달 IP 헤더를 인정한다.
pub fn resolve_rate_limit_client_ip_addr(
    req: &HttpRequest,
    peer: Option<IpAddr>,
    config: &ServerConfig,
) -> Option<IpAddr> {
    let rle = &config.rate_limit_env;
    if rle.edge_client_ip_enabled {
        let edge_authenticated = config.edge_origin_secret.as_deref().is_some_and(|expected| {
            single_header_value(req, EDGE_ORIGIN_AUTH_HEADER)
                .is_some_and(|supplied| constant_time_eq(supplied.as_bytes(), expected))
        });
        if edge_authenticated {
            if let Some(addr) = single_header_value(req, "x-toonstudio-client-ip")
                .and_then(parse_canonical_ip)
            {
                return Some(addr);
            }
        }
    }
    if rle.trusted_proxy_enabled && !rle.trusted_proxy_ips.is_empty() {
        if let Some(peer_addr) = peer {
            if rle.trusted_proxy_ips.contains(&peer_addr.to_canonical()) {
                if let Some(header) = rle.trusted_client_ip_header {
                    if let Some(raw) = single_header_value(req, header.as_str()) {
                        let resolved = match header {
                            TrustedIpHeader::CfConnectingIp | TrustedIpHeader::XRealIp => {
                                parse_canonical_ip(raw)
                            }
                            TrustedIpHeader::XForwardedFor => rle.trusted_proxy_max_hops.and_then(|max_hops| {
                                let mut hop_count = 0usize;
                                let mut untrusted: Option<IpAddr> = None;
                                let mut leftmost: Option<IpAddr> = None;
                                for part in raw.rsplit(',') {
                                    hop_count += 1;
                                    if hop_count > max_hops {
                                        return None;
                                    }
                                    let addr = parse_canonical_ip(part)?;
                                    leftmost = Some(addr);
                                    if untrusted.is_none()
                                        && !rle.trusted_proxy_ips.contains(&addr)
                                    {
                                        untrusted = Some(addr);
                                    }
                                }
                                untrusted.or(leftmost)
                            }),
                        };
                        if let Some(addr) = resolved {
                            return Some(addr);
                        }
                    }
                }
            }
        }
    }
    peer.map(|addr| addr.to_canonical())
}

pub fn resolve_rate_limit_client_ip(
    req: &HttpRequest,
    peer: Option<IpAddr>,
    config: &ServerConfig,
) -> Option<String> {
    resolve_rate_limit_client_ip_addr(req, peer, config).map(|addr| addr.to_string())
}

#[cfg(test)]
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

#[cfg(test)]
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
#[path = "shared_rate_limit_tests.rs"]
mod tests;
