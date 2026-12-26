#![forbid(unsafe_code)]
//! 3D 생성 공급자 공용 HTTP 전송, SSRF 차단, 리다이렉트 제어, 멀티파트 빌더 및 시크릿 마스킹.

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::net::IpAddr;
use url::Url;

use super::super::CoreState;
use super::json_no_store;
use crate::crypto::random_uuid_v4;
use crate::http_types::HttpResponse;
use crate::outbound_http::{OutboundError, OutboundRequest, OutboundResponse};

pub(super) const PROVIDER_TIMEOUT_MS: u64 = 60_000;
pub(super) const MAX_JSON_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
pub(super) const MAX_REDIRECTS: usize = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ProviderIdentity {
    pub provider_id: String,
    pub request_id: String,
    pub task_uuid: String,
    pub subscription_key: String,
    pub job_uuids: Vec<String>,
}

#[derive(Debug, Clone)]
pub(super) struct ProviderSubmission {
    pub identity: ProviderIdentity,
    pub provider_request_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum ProviderPollState {
    Queued,
    Running,
    RunningTexture,
    Succeeded,
    Failed,
}

#[derive(Debug, Clone)]
pub(super) struct ProviderPollResult {
    pub state: ProviderPollState,
    pub terminal_reason: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct ProviderDownloadResult {
    pub bytes: Vec<u8>,
    pub mime_type: String,
}

#[derive(Debug, Clone)]
pub(super) struct ProviderError {
    pub code: &'static str,
    pub message: String,
    pub retryable: bool,
    pub response_status: Option<u16>,
    pub retry_after_ms: Option<u64>,
    pub provider_code: Option<String>,
}

impl ProviderError {
    pub(super) fn invalid_request(message: impl Into<String>) -> Self {
        Self {
            code: "invalid-request",
            message: message.into(),
            retryable: false,
            response_status: Some(400),
            retry_after_ms: None,
            provider_code: None,
        }
    }

    pub(super) fn invalid_response(message: impl Into<String>, status: Option<u16>) -> Self {
        Self {
            code: "invalid-response",
            message: message.into(),
            retryable: false,
            response_status: status,
            retry_after_ms: None,
            provider_code: None,
        }
    }

    pub(super) fn unavailable(message: impl Into<String>, status: Option<u16>) -> Self {
        Self {
            code: "provider-unavailable",
            message: message.into(),
            retryable: true,
            response_status: status,
            retry_after_ms: None,
            provider_code: None,
        }
    }
}

/// 공급자 오류를 안전한 HTTP 응답으로 변환해 직접 반환한다(`format_exception_response`의 메시지 덮어쓰기 방지).
pub(super) fn provider_error_to_http_response(err: &ProviderError) -> HttpResponse {
    let limits = match err.code {
        "credits-exhausted" => Some(("STUDIO_3D_PROVIDER_CREDITS_EXHAUSTED", "3D 생성 크레딧이 부족해요. 공급자 계정의 잔액을 확인해 주세요.")),
        "download-limit" => Some(("STUDIO_3D_PROVIDER_DOWNLOAD_LIMIT", "이번 달 모델 다운로드 한도를 모두 사용했어요. 한도 갱신 후 VARCO 3D에서 완성한 모델을 GLB로 내려받아 불러오세요.")),
        "plan-required" => Some(("STUDIO_3D_PROVIDER_PLAN_REQUIRED", "현재 플랜으로는 이 설정을 사용할 수 없어요. 플랜과 면 수를 확인해 주세요.")),
        _ => None,
    };
    let authentication =
        matches!(err.response_status, Some(401 | 403)) || err.code == "authentication";
    let status: u16 = if authentication {
        400
    } else if err.response_status == Some(409) {
        409
    } else if err.response_status == Some(429) || err.code == "rate-limited" {
        429
    } else if err
        .response_status
        .is_some_and(|s| (400..500).contains(&s))
    {
        400
    } else {
        503
    };
    let code = if let Some((limit, _)) = limits {
        limit
    } else if authentication {
        "STUDIO_3D_PROVIDER_KEY_REQUIRED"
    } else if status == 409 {
        "STUDIO_3D_PROVIDER_CONFLICT"
    } else if status == 429 {
        "STUDIO_3D_PROVIDER_RATE_LIMITED"
    } else {
        "STUDIO_3D_PROVIDER_UNAVAILABLE"
    };
    let message = if let Some((_, text)) = limits {
        text
    } else if authentication {
        "선택한 3D 공급자의 개인 키와 이용 권한을 확인해 주세요. 기존 작업은 다시 조회할 수 있어요."
    } else if status == 409 {
        "공급자가 현재 요청을 처리할 수 없어요. 기존 작업 상태를 다시 확인해 주세요."
    } else if status == 429 {
        "공급자 요청이 많아요. 잠시 후 기존 작업 상태를 다시 확인해 주세요."
    } else {
        "공급자 응답을 확인하지 못했어요. 기존 작업 상태를 다시 확인해 주세요."
    };
    let retry_after_secs = err
        .retry_after_ms
        .map(|ms| ms.div_ceil(1_000).clamp(1, 3_600));
    let mut body = Map::new();
    body.insert("statusCode".into(), json!(status));
    body.insert("code".into(), json!(code));
    body.insert("message".into(), json!(message));
    body.insert("retryable".into(), json!(err.retryable));
    if let Some(secs) = retry_after_secs {
        body.insert("retryAfterSeconds".into(), json!(secs));
    }
    let mut res = json_no_store(status, &Value::Object(body));
    if let Some(secs) = retry_after_secs {
        res.set_header("Retry-After", &secs.to_string());
    }
    res
}

/// API 키·URL·토큰을 오류 메시지에서 완전히 제거하고 최대 240자로 제한한다.
pub(super) fn redact_sensitive_message(message: &str, api_key: &str) -> String {
    let mut clean = message.to_string();
    if !api_key.is_empty() {
        clean = clean.replace(api_key, "[redacted]");
        let encoded = crate::http_types::percent_encode_component(api_key);
        if encoded != api_key && !encoded.is_empty() {
            clean = clean.replace(&encoded, "[redacted]");
        }
    }
    clean = strip_urls(&clean);
    clean = strip_bearer_and_prefixed_tokens(&clean);
    clean.chars().take(240).collect()
}

fn strip_urls(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let rest_bytes = &bytes[i..];
        let matched = [b"https://".as_slice(), b"http://", b"file://", b"ftp://"]
            .iter()
            .any(|p| rest_bytes.len() >= p.len() && rest_bytes[..p.len()].eq_ignore_ascii_case(p));
        if matched {
            out.push_str("[redacted-url]");
            while i < bytes.len()
                && (0x21..0x7f).contains(&bytes[i])
                && !matches!(bytes[i], b'"' | b'\'' | b'<' | b'>')
            {
                i += 1;
            }
        } else {
            let ch = input[i..].chars().next().unwrap_or(' ');
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

fn strip_bearer_and_prefixed_tokens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let rest_bytes = &bytes[i..];
        let is_word_start = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if is_word_start
            && rest_bytes.len() >= 7
            && rest_bytes[..6].eq_ignore_ascii_case(b"bearer")
            && bytes[i + 6].is_ascii_whitespace()
        {
            let mut j = i + 6;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let start_tok = j;
            while j < bytes.len()
                && (bytes[j].is_ascii_alphanumeric()
                    || matches!(bytes[j], b'.' | b'_' | b'~' | b'+' | b'/' | b'=' | b'-'))
            {
                j += 1;
            }
            if j > start_tok {
                out.push_str("[redacted]");
                i = j;
                continue;
            }
        }
        if is_word_start {
            let prefix_len = [b"msy_".as_slice(), b"tsk_", b"tcli_", b"sk_"]
                .iter()
                .find(|p| {
                    rest_bytes.len() >= p.len() && rest_bytes[..p.len()].eq_ignore_ascii_case(p)
                })
                .map(|p| p.len());
            if let Some(plen) = prefix_len {
                let mut j = i + plen;
                while j < bytes.len()
                    && (bytes[j].is_ascii_alphanumeric() || matches!(bytes[j], b'_' | b'-'))
                {
                    j += 1;
                }
                if j - (i + plen) >= 6 {
                    out.push_str("[redacted]");
                    i = j;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap_or(' ');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub(super) fn is_private_or_restricted_host(host: &str) -> bool {
    let lower = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if lower.is_empty()
        || matches!(
            lower.as_str(),
            "localhost" | "0.0.0.0" | "::" | "::1" | "metadata.google.internal" | "metadata"
        )
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || lower.ends_with(".localhost")
    {
        return true;
    }
    if let Ok(ip) = lower.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                let [a, b, _, _] = v4.octets();
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_multicast()
                    || a == 0
                    || (a == 100 && (64..=127).contains(&b))
                    || a >= 224
            }
            IpAddr::V6(v6) => {
                let seg0 = v6.segments()[0];
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_multicast()
                    || (seg0 & 0xfe00) == 0xfc00
                    || (seg0 & 0xffc0) == 0xfe80
                    || v6.to_ipv4_mapped().is_some()
            }
        };
    }
    false
}

pub(super) fn assert_safe_provider_url(
    raw: &str,
    allowed_exact_host: Option<&str>,
    label: &str,
    error_code: &'static str,
) -> Result<Url, ProviderError> {
    let parsed = Url::parse(raw.trim()).map_err(|_| ProviderError {
        code: error_code,
        message: format!("{label} must be a valid URL."),
        retryable: false,
        response_status: None,
        retry_after_ms: None,
        provider_code: None,
    })?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ProviderError {
            code: error_code,
            message: format!("{label} must not embed credentials."),
            retryable: false,
            response_status: None,
            retry_after_ms: None,
            provider_code: None,
        });
    }
    if parsed.scheme() != "https" {
        return Err(ProviderError {
            code: error_code,
            message: format!("{label} must use HTTPS."),
            retryable: false,
            response_status: None,
            retry_after_ms: None,
            provider_code: None,
        });
    }
    if parsed.port().is_some() {
        return Err(ProviderError::invalid_response(
            format!("{label} must not specify a custom port."),
            None,
        ));
    }
    let host = parsed.host_str().unwrap_or("");
    if is_private_or_restricted_host(host) {
        return Err(ProviderError {
            code: error_code,
            message: format!("{label} targets a restricted network address."),
            retryable: false,
            response_status: None,
            retry_after_ms: None,
            provider_code: None,
        });
    }
    if let Some(exact) = allowed_exact_host {
        if !host.eq_ignore_ascii_case(exact) {
            return Err(ProviderError::invalid_response(
                format!("{label} redirected to an unauthorized host."),
                None,
            ));
        }
    }
    Ok(parsed)
}

pub(super) fn parse_retry_after_ms(header: Option<&str>) -> Option<u64> {
    let raw = header?.trim();
    if raw.is_empty() {
        return None;
    }
    let secs: f64 = raw.parse().ok()?;
    if !secs.is_finite() || secs < 0.0 {
        return None;
    }
    Some(((secs * 1_000.0).round() as u64).clamp(1_000, 300_000))
}

fn execute_once(
    state: &CoreState,
    request: &OutboundRequest,
    label: &str,
) -> Result<OutboundResponse, ProviderError> {
    state.outbound.execute(request).map_err(|e| match e {
        OutboundError::Timeout => ProviderError {
            code: "timeout",
            message: format!("{label} timed out."),
            retryable: true,
            response_status: None,
            retry_after_ms: None,
            provider_code: None,
        },
        OutboundError::TooLarge => {
            ProviderError::invalid_response(format!("{label} exceeds size limit."), None)
        }
        OutboundError::InvalidUrl(_) => {
            ProviderError::invalid_response(format!("{label} URL is invalid."), None)
        }
        OutboundError::Network => {
            ProviderError::unavailable(format!("{label} network request failed."), None)
        }
    })
}

/// 한 번씩 한도를 차감하는 모델 내보내기는 대기용 303을 따라가지 않는다.
pub(super) fn download_metered_model(
    state: &CoreState,
    url: &str,
    host: &str,
    headers: Vec<(String, String)>,
    max_response_bytes: usize,
) -> Result<OutboundResponse, ProviderError> {
    let label = "VARCO Studio GLB download";
    let origin = assert_safe_provider_url(url, Some(host), label, "invalid-response")?;
    let response = execute_once(
        state,
        &OutboundRequest {
            method: "GET".into(),
            url: origin.to_string(),
            headers,
            body: None,
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes,
        },
        label,
    )?;
    if !(300..400).contains(&response.status) {
        return Ok(response);
    }
    let invalid = || {
        ProviderError::invalid_response(
            "모델 파일 전용 주소로 한 번만 이동할 수 있어요.",
            Some(response.status),
        )
    };
    if response.status != 302 {
        return Err(invalid());
    }
    let target = assert_safe_provider_url(
        response.header("location").ok_or_else(invalid)?,
        None,
        label,
        "invalid-response",
    )?;
    if target.origin() == origin.origin() && target.path().starts_with("/api/rest/v1/tasks/") {
        return Err(invalid());
    }
    // 같은 출처의 공개 파일에도 인증 정보는 보내지 않는다.
    execute_with_redirects(
        state,
        "GET",
        target.as_str(),
        Vec::new(),
        None,
        0,
        None,
        true,
        max_response_bytes,
        label,
    )
}

#[allow(clippy::too_many_arguments)]
pub(super) fn execute_with_redirects(
    state: &CoreState,
    method: &str,
    initial_url: &str,
    initial_headers: Vec<(String, String)>,
    body: Option<Bytes>,
    max_redirects: usize,
    allowed_exact_host: Option<&str>,
    strip_auth_cross_origin: bool,
    max_response_bytes: usize,
    label: &str,
) -> Result<OutboundResponse, ProviderError> {
    let mut current_url =
        assert_safe_provider_url(initial_url, allowed_exact_host, label, "invalid-response")?;
    let mut headers = initial_headers;
    let is_read = method.eq_ignore_ascii_case("GET") || method.eq_ignore_ascii_case("HEAD");

    for hop in 0..=max_redirects {
        let out_req = OutboundRequest {
            method: method.to_string(),
            url: current_url.to_string(),
            headers: headers.clone(),
            body: body.clone(),
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes,
        };
        let res = execute_once(state, &out_req, label)?;
        if (300..400).contains(&res.status) {
            if !is_read || max_redirects == 0 {
                return Err(ProviderError::invalid_response(
                    format!("{label} returned a disallowed redirect."),
                    Some(res.status),
                ));
            }
            let Some(loc) = res.header("location") else {
                return Err(ProviderError::invalid_response(
                    format!("{label} returned redirect without location."),
                    Some(res.status),
                ));
            };
            if hop == max_redirects {
                return Err(ProviderError::invalid_response(
                    format!("{label} redirect limit exceeded."),
                    Some(res.status),
                ));
            }
            let joined = current_url.join(loc).map_err(|_| {
                ProviderError::invalid_response(format!("{label} redirect URL invalid."), Some(res.status))
            })?;
            let next_url = assert_safe_provider_url(
                joined.as_str(),
                allowed_exact_host,
                label,
                "invalid-response",
            )?;
            if strip_auth_cross_origin && next_url.origin() != current_url.origin() {
                headers.retain(|(k, _)| {
                    !k.eq_ignore_ascii_case("authorization")
                        && !k.eq_ignore_ascii_case("x-api-key")
                        && !k.eq_ignore_ascii_case("openapi_key")
                });
            }
            current_url = next_url;
            continue;
        }
        return Ok(res);
    }
    Err(ProviderError::invalid_response(
        format!("{label} redirect limit exceeded."),
        None,
    ))
}

pub(super) struct MultipartBuilder {
    boundary: String,
    buf: Vec<u8>,
}

impl MultipartBuilder {
    pub(super) fn new(prefix: &str) -> Self {
        Self {
            boundary: format!("----{prefix}{}", random_uuid_v4().replace('-', "")),
            buf: Vec::new(),
        }
    }

    pub(super) fn field(&mut self, name: &str, value: &str) {
        self.buf.extend_from_slice(
            format!(
                "--{}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n",
                self.boundary
            )
            .as_bytes(),
        );
    }

    pub(super) fn file(&mut self, name: &str, filename: &str, mime: &str, bytes: &[u8]) {
        let safe_name: String = filename
            .chars()
            .filter(|c| !matches!(c, '"' | '\r' | '\n' | '\\' | '/'))
            .take(160)
            .collect();
        let safe_mime: String = mime
            .chars()
            .filter(|c| !matches!(c, '\r' | '\n'))
            .take(120)
            .collect();
        self.buf.extend_from_slice(
            format!(
                "--{}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{safe_name}\"\r\nContent-Type: {safe_mime}\r\n\r\n",
                self.boundary
            )
            .as_bytes(),
        );
        self.buf.extend_from_slice(bytes);
        self.buf.extend_from_slice(b"\r\n");
    }

    pub(super) fn finish(mut self) -> (String, Bytes) {
        self.buf
            .extend_from_slice(format!("--{}--\r\n", self.boundary).as_bytes());
        (
            format!("multipart/form-data; boundary={}", self.boundary),
            Bytes::from(self.buf),
        )
    }
}
