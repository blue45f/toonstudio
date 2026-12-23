#![forbid(unsafe_code)]
//! 외부 런타임 커넥터 바운디드 HTTPS 전송 계층.
//!
//! 허용 호스트 검증, HTTPS 강제, 리다이렉트 차단, 15초 타임아웃, 요청 128 KiB / 응답 1 MiB(또는 64 KiB) 상한을 적용한다.

use bytes::Bytes;
use serde_json::{Map, Value};
use url::Url;

use super::{env_non_empty, public_https_url, EnvLookup};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};

pub(super) const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MAX_REQUEST_BYTES: usize = 131_072;
pub(super) const DEFAULT_MAX_RESPONSE_BYTES: usize = 1_048_576;
pub(super) const COMPACT_MAX_RESPONSE_BYTES: usize = 65_536;
const MAX_PLAIN_TEXT_CHARS: usize = 16_384;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum ProviderError {
    Configuration {
        provider_id: &'static str,
    },
    External {
        code: String,
        status: Option<u16>,
        uncertain: bool,
    },
}

impl ProviderError {
    pub(super) fn external(code: impl Into<String>, status: Option<u16>, uncertain: bool) -> Self {
        Self::External {
            code: code.into(),
            status,
            uncertain,
        }
    }
}

#[derive(Debug, Clone)]
pub(super) struct ProviderExecutionResult {
    pub external_id: Option<String>,
    pub response: Value,
    pub receipt_response: Option<Value>,
}

pub(super) struct ExternalHttpRequest<'a> {
    pub url: &'a str,
    pub method: &'a str,
    pub allowed_hosts: &'a [&'a str],
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub timeout_ms: u64,
    pub max_response_bytes: usize,
}

pub(super) struct ExternalHttpResponse {
    pub status: u16,
    pub body: Value,
}

fn host_allowed(hostname: &str, allowed: &[&str]) -> bool {
    let lower = hostname.to_ascii_lowercase();
    allowed.iter().any(|candidate| {
        let expected = candidate.to_ascii_lowercase();
        if expected.starts_with('.') {
            lower.ends_with(&expected) && lower.len() > expected.len()
        } else {
            lower == expected
        }
    })
}

pub(super) fn safe_external_url(raw: &str, allowed_hosts: &[&str]) -> Result<Url, ProviderError> {
    let url = Url::parse(raw)
        .map_err(|_| ProviderError::external("external_url_invalid", None, false))?;
    let host_ok = url
        .host_str()
        .is_some_and(|host| host_allowed(host, allowed_hosts));
    let port_ok = url.port().is_none() || url.port() == Some(443);
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || !port_ok
        || !host_ok
    {
        return Err(ProviderError::external(
            "external_url_rejected",
            None,
            false,
        ));
    }
    Ok(url)
}

pub(super) fn request_external(
    outbound: &dyn OutboundHttpClient,
    req: ExternalHttpRequest<'_>,
) -> Result<ExternalHttpResponse, ProviderError> {
    let url = safe_external_url(req.url, req.allowed_hosts)?;
    if let Some(ref body) = req.body {
        if body.len() > MAX_REQUEST_BYTES {
            return Err(ProviderError::external(
                "external_request_too_large",
                None,
                false,
            ));
        }
    }

    let mut headers: Vec<(String, String)> = vec![(
        "Accept".to_string(),
        "application/json, text/plain;q=0.8".to_string(),
    )];
    let has_content_type = req
        .headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("content-type"));
    if req.body.is_some() && !has_content_type {
        headers.push(("Content-Type".to_string(), "application/json".to_string()));
    }
    for (k, v) in req.headers {
        if let Some((_, existing)) = headers
            .iter_mut()
            .find(|(ek, _)| ek.eq_ignore_ascii_case(&k))
        {
            *existing = v;
        } else {
            headers.push((k, v));
        }
    }

    let outbound_req = OutboundRequest {
        method: req.method.to_string(),
        url: url.as_str().to_string(),
        headers,
        body: req.body.map(Bytes::from),
        timeout_ms: req.timeout_ms,
        max_response_bytes: req.max_response_bytes,
    };

    let response = outbound.execute(&outbound_req).map_err(|err| match err {
        OutboundError::Timeout => ProviderError::external("external_timeout", None, true),
        OutboundError::TooLarge => {
            ProviderError::external("external_response_too_large", None, true)
        }
        OutboundError::InvalidUrl(_) => {
            ProviderError::external("external_url_rejected", None, false)
        }
        OutboundError::Network => ProviderError::external("external_network_error", None, true),
    })?;

    if (300..400).contains(&response.status) {
        return Err(ProviderError::external(
            "external_redirect_blocked",
            Some(response.status),
            true,
        ));
    }

    if let Some(raw_len) = response.header("content-length") {
        let declared = raw_len.trim().parse::<usize>();
        if declared.is_err() || declared.is_ok_and(|n| n > req.max_response_bytes) {
            return Err(ProviderError::external(
                "external_response_too_large",
                Some(response.status),
                true,
            ));
        }
    }
    if response.body.len() > req.max_response_bytes {
        return Err(ProviderError::external(
            "external_response_too_large",
            Some(response.status),
            true,
        ));
    }

    let parsed = if response.body.is_empty() {
        Value::Null
    } else {
        let text = String::from_utf8_lossy(&response.body);
        let content_type = response
            .header("content-type")
            .unwrap_or("")
            .to_ascii_lowercase();
        let first_char = text.trim_start().chars().next();
        if content_type.contains("json") || matches!(first_char, Some('{' | '[')) {
            serde_json::from_str::<Value>(&text).map_err(|_| {
                ProviderError::external(
                    "external_response_invalid_json",
                    Some(response.status),
                    (200..300).contains(&response.status),
                )
            })?
        } else {
            Value::String(text.chars().take(MAX_PLAIN_TEXT_CHARS).collect())
        }
    };

    if !(200..300).contains(&response.status) {
        let uncertain = matches!(response.status, 408 | 409 | 425 | 429) || response.status >= 500;
        return Err(ProviderError::external(
            format!("external_http_{}", response.status),
            Some(response.status),
            uncertain,
        ));
    }

    Ok(ExternalHttpResponse {
        status: response.status,
        body: parsed,
    })
}

pub(super) fn require_env(
    env: EnvLookup<'_>,
    key: &str,
    provider_id: &'static str,
) -> Result<String, ProviderError> {
    env_non_empty(env, key).ok_or(ProviderError::Configuration { provider_id })
}

pub(super) fn as_object<'a>(
    value: &'a Value,
    code: &str,
    status: u16,
) -> Result<&'a Map<String, Value>, ProviderError> {
    value
        .as_object()
        .ok_or_else(|| ProviderError::external(code, Some(status), true))
}

pub(super) fn non_empty_text(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(super) fn number_or_string(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) => {
            let trimmed = s.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        }
        _ => None,
    }
}

pub(super) fn opt_public_url(value: Option<&Value>) -> Option<String> {
    non_empty_text(value).and_then(|s| public_https_url(&s))
}
