#![forbid(unsafe_code)]
//! 외부 참고 이미지 가져오기(`POST /api/creator/reference-images/import`) 네이티브 핸들러.

pub mod format;
pub mod network;

#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use self::format::{inspect_reference_image, ImageFormatError, ReferenceImageMediaType, MAX_IMAGE_BYTES};
use self::network::{
    parse_reference_url, resolve_reference_endpoint, NetworkFetchError, ReferenceDnsResolver,
    ReferenceHttpRequester, SystemReferenceDnsResolver, SystemReferenceHttpRequester,
};
use crate::crypto::{base64_encode, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::creator_studio_ext::pg17_shared::collapsed_segments;
use crate::security_middleware::{ApiError, RequestContext};

pub const CONTRACT_VERSION: u64 = 1;
pub const MAX_REDIRECTS: usize = 3;
pub const REQUEST_TIMEOUT_MS: u64 = 10_000;
const RATE_LIMIT_WINDOW_MS: u64 = 60_000;
const RATE_LIMIT_MAX_REQUESTS: u32 = 20;
const RATE_LIMIT_MAX_USERS: usize = 20_000;
const MAX_CONCURRENT_PER_USER: usize = 2;
const MAX_CONCURRENT_GLOBAL: usize = 8;
const MAX_ACTIVE_DELIVERIES: usize = 8;
const MAX_PENDING_DELIVERIES: usize = 32;
const DELIVERY_WAIT_TIMEOUT_MS: u64 = 10_000;

pub(crate) fn matches_path(path: &str) -> bool {
    let segs = collapsed_segments(path);
    matches!(
        segs.as_slice(),
        [a, b, c, d]
            if a.eq_ignore_ascii_case("api")
                && b.eq_ignore_ascii_case("creator")
                && c.eq_ignore_ascii_case("reference-images")
                && d.eq_ignore_ascii_case("import")
    )
}

fn apply_security_headers(headers: &mut Vec<(String, String)>) {
    headers.retain(|(k, _)| {
        !k.eq_ignore_ascii_case("cache-control")
            && !k.eq_ignore_ascii_case("pragma")
            && !k.eq_ignore_ascii_case("x-content-type-options")
            && !k.eq_ignore_ascii_case("referrer-policy")
    });
    headers.push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    headers.push(("Pragma".into(), "no-cache".into()));
    headers.push(("X-Content-Type-Options".into(), "nosniff".into()));
    headers.push(("Referrer-Policy".into(), "no-referrer".into()));
}

fn sec_err(status: u16, error: &str, code: Option<&str>, message: &str) -> ApiError {
    let mut map = serde_json::Map::new();
    map.insert("statusCode".into(), json!(status));
    map.insert("error".into(), json!(error));
    if let Some(c) = code {
        map.insert("code".into(), json!(c));
    }
    map.insert("message".into(), json!(message));
    let mut err = ApiError::new(status, Value::Object(map));
    apply_security_headers(&mut err.headers);
    err
}

fn sec_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("Referrer-Policy", "no-referrer");
    res
}

struct DeliveryState {
    active: usize,
    pending: VecDeque<u64>,
    next_ticket: u64,
}

pub struct DeliveryLimiter {
    max_active: usize,
    max_pending: usize,
    wait_timeout: Duration,
    inner: Mutex<DeliveryState>,
    cv: Condvar,
}

impl Default for DeliveryLimiter {
    fn default() -> Self {
        Self::new(
            MAX_ACTIVE_DELIVERIES,
            MAX_PENDING_DELIVERIES,
            Duration::from_millis(DELIVERY_WAIT_TIMEOUT_MS),
        )
    }
}

impl DeliveryLimiter {
    pub fn new(max_active: usize, max_pending: usize, wait_timeout: Duration) -> Self {
        Self {
            max_active,
            max_pending,
            wait_timeout,
            inner: Mutex::new(DeliveryState {
                active: 0,
                pending: VecDeque::new(),
                next_ticket: 1,
            }),
            cv: Condvar::new(),
        }
    }

    pub fn acquire(&self) -> Result<DeliveryLease<'_>, DeliveryError> {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if guard.active < self.max_active && guard.pending.is_empty() {
            guard.active += 1;
            return Ok(DeliveryLease { limiter: self });
        }
        if guard.pending.len() >= self.max_pending {
            return Err(DeliveryError::Busy);
        }
        let ticket = guard.next_ticket;
        guard.next_ticket = guard.next_ticket.wrapping_add(1);
        guard.pending.push_back(ticket);
        let deadline = Instant::now() + self.wait_timeout;
        loop {
            if guard.active < self.max_active && guard.pending.front() == Some(&ticket) {
                guard.pending.pop_front();
                guard.active += 1;
                return Ok(DeliveryLease { limiter: self });
            }
            let Some(rem) = deadline.checked_duration_since(Instant::now()) else {
                guard.pending.retain(|&t| t != ticket);
                self.cv.notify_all();
                return Err(DeliveryError::WaitTimeout);
            };
            let (next, _) = self
                .cv
                .wait_timeout(guard, rem)
                .unwrap_or_else(|e| e.into_inner());
            guard = next;
        }
    }

    #[cfg(test)]
    pub fn counts(&self) -> (usize, usize) {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        (guard.active, guard.pending.len())
    }
}

#[derive(Debug)]
pub enum DeliveryError {
    Busy,
    WaitTimeout,
}

pub struct DeliveryLease<'a> {
    limiter: &'a DeliveryLimiter,
}

impl Drop for DeliveryLease<'_> {
    fn drop(&mut self) {
        let mut guard = self
            .limiter
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        guard.active = guard.active.saturating_sub(1);
        self.limiter.cv.notify_all();
    }
}

struct RateBucket {
    count: u32,
    expires_at_ms: u64,
}

#[derive(Default)]
struct FetchGuardState {
    active_global: usize,
    active_by_user: HashMap<String, usize>,
    rate_buckets: HashMap<String, RateBucket>,
}

pub struct RemoteReferenceRuntime {
    delivery: DeliveryLimiter,
    fetch: Mutex<FetchGuardState>,
    dns: SystemReferenceDnsResolver,
    http: SystemReferenceHttpRequester,
}

impl Default for RemoteReferenceRuntime {
    fn default() -> Self {
        Self {
            delivery: DeliveryLimiter::default(),
            fetch: Mutex::new(FetchGuardState::default()),
            dns: SystemReferenceDnsResolver,
            http: SystemReferenceHttpRequester::default(),
        }
    }
}

struct FetchLease<'a> {
    runtime: &'a RemoteReferenceRuntime,
    user_id: String,
}

impl Drop for FetchLease<'_> {
    fn drop(&mut self) {
        let mut guard = self.runtime.fetch.lock().unwrap_or_else(|e| e.into_inner());
        guard.active_global = guard.active_global.saturating_sub(1);
        if let Some(cnt) = guard.active_by_user.get_mut(&self.user_id) {
            if *cnt <= 1 {
                guard.active_by_user.remove(&self.user_id);
            } else {
                *cnt -= 1;
            }
        }
    }
}

impl RemoteReferenceRuntime {
    fn check_rate_limit_and_acquire<'a>(
        &'a self,
        user_id: &str,
        now_ms: u64,
    ) -> Result<FetchLease<'a>, ApiError> {
        let mut guard = self.fetch.lock().unwrap_or_else(|e| e.into_inner());
        if guard.rate_buckets.len() >= RATE_LIMIT_MAX_USERS {
            guard.rate_buckets.retain(|_, b| b.expires_at_ms > now_ms);
        }
        let allowed = match guard.rate_buckets.get_mut(user_id) {
            Some(bucket) if bucket.expires_at_ms > now_ms => {
                if bucket.count >= RATE_LIMIT_MAX_REQUESTS {
                    false
                } else {
                    bucket.count += 1;
                    true
                }
            }
            Some(bucket) => {
                bucket.count = 1;
                bucket.expires_at_ms = now_ms.saturating_add(RATE_LIMIT_WINDOW_MS);
                true
            }
            None => {
                if guard.rate_buckets.len() >= RATE_LIMIT_MAX_USERS {
                    false
                } else {
                    guard.rate_buckets.insert(
                        user_id.to_string(),
                        RateBucket {
                            count: 1,
                            expires_at_ms: now_ms.saturating_add(RATE_LIMIT_WINDOW_MS),
                        },
                    );
                    true
                }
            }
        };
        if !allowed {
            return Err(sec_err(
                429,
                "Too Many Requests",
                Some("creator_remote_reference_rate_limited"),
                "원격 참고 이미지 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
            ));
        }
        let active_user = guard.active_by_user.get(user_id).copied().unwrap_or(0);
        if guard.active_global >= MAX_CONCURRENT_GLOBAL || active_user >= MAX_CONCURRENT_PER_USER {
            return Err(sec_err(
                429,
                "Too Many Requests",
                Some("creator_remote_reference_busy"),
                "처리 중인 원격 참고 이미지가 있어요. 잠시 후 다시 시도해 주세요.",
            ));
        }
        guard.active_global += 1;
        guard
            .active_by_user
            .insert(user_id.to_string(), active_user + 1);
        Ok(FetchLease {
            runtime: self,
            user_id: user_id.to_string(),
        })
    }
}

fn require_actor_401(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
        .ok_or_else(|| {
            sec_err(
                401,
                "Unauthorized",
                None,
                "원격 참고 이미지를 가져오려면 로그인이 필요해요.",
            )
        })
}

fn parse_request_url_body(body: &[u8]) -> Result<String, ApiError> {
    let val: Value = serde_json::from_slice(body).map_err(|_| {
        sec_err(
            400,
            "Bad Request",
            None,
            "올바른 JSON 요청 본문을 입력해 주세요.",
        )
    })?;
    let Some(obj) = val.as_object() else {
        return Err(sec_err(
            400,
            "Bad Request",
            None,
            "요청 본문은 JSON 객체여야 해요.",
        ));
    };
    if obj.len() != 1 || !obj.contains_key("url") {
        return Err(sec_err(
            400,
            "Bad Request",
            None,
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let Some(raw_url) = obj.get("url").and_then(Value::as_str) else {
        return Err(sec_err(
            400,
            "Bad Request",
            None,
            "이미지 URL을 입력해 주세요.",
        ));
    };
    let parsed = parse_reference_url(raw_url).map_err(|_| {
        sec_err(
            400,
            "Bad Request",
            None,
            "공개 인터넷의 HTTP 또는 HTTPS 표준 포트 이미지 URL만 사용할 수 있어요.",
        )
    })?;
    Ok(parsed.into())
}

fn safe_single_header<'a>(
    headers: &'a [(String, String)],
    name: &str,
) -> Result<Option<&'a str>, NetworkFetchError> {
    let mut found: Option<&'a str> = None;
    for (k, v) in headers {
        if k.eq_ignore_ascii_case(name) {
            if found.is_some() {
                return Err(NetworkFetchError::AmbiguousResponseHeader);
            }
            found = Some(v.as_str());
        }
    }
    Ok(found)
}

fn is_canonical_nonneg_int(raw: &str) -> bool {
    if raw == "0" {
        return true;
    }
    let b = raw.as_bytes();
    !b.is_empty() && (b'1'..=b'9').contains(&b[0]) && b.iter().all(u8::is_ascii_digit)
}

fn validate_declared_content_length(
    headers: &[(String, String)],
) -> Result<Option<usize>, ApiError> {
    let raw = safe_single_header(headers, "content-length").map_err(map_network_err)?;
    let Some(raw) = raw else {
        return Ok(None);
    };
    if !is_canonical_nonneg_int(raw) {
        return Err(map_network_err(NetworkFetchError::InvalidContentLength));
    }
    let parsed = raw
        .parse::<usize>()
        .map_err(|_| map_network_err(NetworkFetchError::InvalidContentLength))?;
    if parsed > MAX_IMAGE_BYTES {
        return Err(sec_err(
            413,
            "Payload Too Large",
            None,
            "원격 참고 이미지는 3MB 이하만 가져올 수 있어요.",
        ));
    }
    if parsed < 1 {
        return Err(map_network_err(NetworkFetchError::EmptyResponse));
    }
    Ok(Some(parsed))
}

fn validate_declared_media_type(
    headers: &[(String, String)],
) -> Result<ReferenceImageMediaType, ApiError> {
    let encoding = safe_single_header(headers, "content-encoding")
        .map_err(map_network_err)?
        .map(|s| s.trim().to_ascii_lowercase());
    if encoding.as_deref().is_some_and(|e| !e.is_empty() && e != "identity") {
        return Err(sec_err(
            415,
            "Unsupported Media Type",
            None,
            "압축 전송된 원격 이미지는 안전하게 검사할 수 없어요.",
        ));
    }
    let raw_type = safe_single_header(headers, "content-type").map_err(map_network_err)?;
    let media_type = raw_type
        .and_then(|s| s.split(';').next())
        .map(|s| s.trim().to_ascii_lowercase())
        .and_then(|s| ReferenceImageMediaType::parse(&s));
    media_type.ok_or_else(|| {
        sec_err(
            415,
            "Unsupported Media Type",
            None,
            "원격 주소가 PNG, JPG, WebP 또는 GIF 이미지로 응답하지 않았어요.",
        )
    })
}

fn map_network_err(err: NetworkFetchError) -> ApiError {
    match err {
        NetworkFetchError::Timeout => sec_err(
            504,
            "Gateway Timeout",
            None,
            "원격 참고 이미지를 가져오는 시간이 초과됐어요.",
        ),
        NetworkFetchError::Policy(_) => sec_err(
            400,
            "Bad Request",
            None,
            "공개 인터넷의 HTTP 또는 HTTPS 이미지 주소만 사용할 수 있어요.",
        ),
        NetworkFetchError::BodyTooLarge => sec_err(
            413,
            "Payload Too Large",
            None,
            "원격 참고 이미지는 3MB 이하만 가져올 수 있어요.",
        ),
        NetworkFetchError::DnsFailed
        | NetworkFetchError::DnsAnswerInvalid
        | NetworkFetchError::HeaderTooLarge
        | NetworkFetchError::RequestFailed
        | NetworkFetchError::AmbiguousResponseHeader
        | NetworkFetchError::InvalidContentLength
        | NetworkFetchError::ContentLengthMismatch
        | NetworkFetchError::EmptyResponse
        | NetworkFetchError::RedirectLoop
        | NetworkFetchError::TooManyRedirects
        | NetworkFetchError::RedirectWithoutLocation
        | NetworkFetchError::InvalidRedirect
        | NetworkFetchError::UpstreamStatus => sec_err(
            502,
            "Bad Gateway",
            None,
            "원격 이미지 서버의 응답을 안전하게 가져오지 못했어요.",
        ),
    }
}

fn map_format_err(err: ImageFormatError) -> ApiError {
    if err.is_payload_too_large() {
        sec_err(
            413,
            "Payload Too Large",
            None,
            "이미지 해상도 또는 애니메이션 디코드 비용이 안전 한도를 넘었어요.",
        )
    } else {
        sec_err(
            415,
            "Unsupported Media Type",
            None,
            "이미지 파일의 형식, MIME 또는 내부 크기 정보를 안전하게 확인하지 못했어요.",
        )
    }
}

pub fn import_validated_image(
    source_url: &str,
    resolver: &dyn ReferenceDnsResolver,
    requester: &dyn ReferenceHttpRequester,
    timeout: Duration,
) -> Result<Value, ApiError> {
    let deadline = Instant::now() + timeout;
    let mut current = parse_reference_url(source_url)
        .map_err(|e| map_network_err(NetworkFetchError::Policy(e)))?;
    let mut visited = HashSet::new();

    for redirects in 0.. {
        if Instant::now() >= deadline {
            return Err(map_network_err(NetworkFetchError::Timeout));
        }
        if !visited.insert(current.as_str().to_string()) {
            return Err(map_network_err(NetworkFetchError::RedirectLoop));
        }
        let endpoint = resolve_reference_endpoint(&current, resolver).map_err(map_network_err)?;
        if Instant::now() >= deadline {
            return Err(map_network_err(NetworkFetchError::Timeout));
        }

        let mut head_error: Option<ApiError> = None;
        let mut expected_len: Option<usize> = None;
        let mut declared_mime: Option<ReferenceImageMediaType> = None;

        let response = requester
            .get_pinned(
                &current,
                endpoint,
                deadline,
                MAX_IMAGE_BYTES,
                &mut |status, hdrs| {
                    if status != 200 {
                        return false;
                    }
                    match validate_declared_content_length(hdrs)
                        .and_then(|cl| validate_declared_media_type(hdrs).map(|mt| (cl, mt)))
                    {
                        Ok((cl, mt)) => {
                            expected_len = cl;
                            declared_mime = Some(mt);
                            true
                        }
                        Err(e) => {
                            head_error = Some(e);
                            false
                        }
                    }
                },
            )
            .map_err(map_network_err)?;

        if matches!(response.status_code, 301 | 302 | 303 | 307 | 308) {
            if redirects >= MAX_REDIRECTS {
                return Err(map_network_err(NetworkFetchError::TooManyRedirects));
            }
            let location = safe_single_header(&response.headers, "location")
                .map_err(map_network_err)?
                .ok_or_else(|| map_network_err(NetworkFetchError::RedirectWithoutLocation))?;
            let resolved = current
                .join(location)
                .map_err(|_| map_network_err(NetworkFetchError::InvalidRedirect))?;
            let next = parse_reference_url(resolved.as_str())
                .map_err(|e| map_network_err(NetworkFetchError::Policy(e)))?;
            if current.scheme() == "https" && next.scheme() != "https" {
                return Err(map_network_err(NetworkFetchError::Policy(
                    self::network::NetworkPolicyError::HttpsDowngrade,
                )));
            }
            current = next;
            continue;
        }
        if response.status_code != 200 {
            return Err(map_network_err(NetworkFetchError::UpstreamStatus));
        }
        if let Some(err) = head_error {
            return Err(err);
        }
        let media_type = match declared_mime {
            Some(mt) => mt,
            None => {
                // 테스트용 mock requester가 콜백을 생략한 경우에도 헤더 검증을 건너뛰지 않는다.
                expected_len = validate_declared_content_length(&response.headers)?;
                validate_declared_media_type(&response.headers)?
            }
        };
        let payload = &response.body;
        if payload.is_empty() {
            return Err(map_network_err(NetworkFetchError::EmptyResponse));
        }
        if payload.len() > MAX_IMAGE_BYTES {
            return Err(map_network_err(NetworkFetchError::BodyTooLarge));
        }
        if let Some(exp) = expected_len {
            if exp != payload.len() {
                return Err(map_network_err(NetworkFetchError::ContentLengthMismatch));
            }
        }
        let meta = inspect_reference_image(media_type, payload).map_err(map_format_err)?;
        let sha256 = sha256_hex(payload);
        let data_url = format!("data:{};base64,{}", meta.media_type.as_str(), base64_encode(payload));
        return Ok(json!({
            "version": CONTRACT_VERSION,
            "mediaType": meta.media_type.as_str(),
            "byteLength": payload.len(),
            "width": meta.width,
            "height": meta.height,
            "decodedRgbaBytes": meta.decoded_rgba_bytes,
            "sha256": sha256,
            "dataUrl": data_url,
        }));
    }
    Err(map_network_err(NetworkFetchError::TooManyRedirects))
}

pub(crate) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    runtime: &RemoteReferenceRuntime,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    if req.method != HttpMethod::Post {
        return Ok(None);
    }
    let user_id = require_actor_401(ctx)?;
    let source_url = parse_request_url_body(&req.body)?;

    let _delivery = runtime.delivery.acquire().map_err(|err| match err {
        DeliveryError::Busy => sec_err(
            429,
            "Too Many Requests",
            Some("creator_remote_reference_delivery_busy"),
            "원격 참고 이미지 전송이 혼잡해요. 잠시 후 다시 시도해 주세요.",
        ),
        DeliveryError::WaitTimeout => sec_err(
            503,
            "Service Unavailable",
            Some("creator_remote_reference_delivery_wait_timeout"),
            "원격 참고 이미지 전송 대기 시간이 초과됐어요. 다시 시도해 주세요.",
        ),
    })?;
    let _fetch_lease = runtime.check_rate_limit_and_acquire(user_id, unix_timestamp_ms())?;
    let body = import_validated_image(
        &source_url,
        &runtime.dns,
        &runtime.http,
        Duration::from_millis(REQUEST_TIMEOUT_MS),
    )?;
    Ok(Some(sec_json(200, &body)))
}
