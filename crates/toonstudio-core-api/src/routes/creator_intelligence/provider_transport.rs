#![forbid(unsafe_code)]
//! 외부 창작 도구 제공처 공통 HTTP/JSON 송수신, 입력 정규화, HTTPS 안전 URL 검증 및 비밀/URL 마스킹.

use serde_json::{json, Value};
use url::Url;

use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundRequest;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub(super) const MAX_JSON_BYTES: usize = 2 * 1024 * 1024;
pub(super) const REQUEST_TIMEOUT_MS: u64 = 10_000;
pub(super) const USER_AGENT: &str = "ToonStudio/1.0 (+https://www.toonstudio.cloud/about/crawler)";

pub(super) fn upstream_502() -> ApiError {
    ApiError::new(
        502,
        json!({
            "statusCode": 502,
            "error": "Bad Gateway",
            "message": "외부 창작 도구 제공처의 응답을 확인하지 못했어요. 잠시 후 다시 시도하세요.",
        }),
    )
}

pub(super) fn clean_query(value: Option<&str>, label: &str, max_chars: usize) -> Result<String, ApiError> {
    let Some(raw) = value else {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    };
    let normalized = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let has_ctrl = normalized.chars().any(|c| {
        let code = c as u32;
        code <= 31 || code == 127
    });
    let len = normalized.chars().count();
    if len < 2 || len > max_chars || has_ctrl {
        return Err(ApiError::bad_request(&format!("{label}는 2~{max_chars}자로 입력하세요.")));
    }
    Ok(normalized)
}

pub(super) fn clean_page(value: Option<&str>) -> Result<usize, ApiError> {
    let Some(raw) = value.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(1);
    };
    let Ok(page) = raw.parse::<usize>() else {
        return Err(ApiError::bad_request("페이지는 1~20 범위여야 해요."));
    };
    if !(1..=20).contains(&page) {
        return Err(ApiError::bad_request("페이지는 1~20 범위여야 해요."));
    }
    Ok(page)
}

pub(super) fn clean_text(value: Option<&Value>, max_chars: usize, secret: Option<&str>) -> String {
    let Some(raw) = value.and_then(Value::as_str) else {
        return String::new();
    };
    let mut s = raw.to_string();
    if let Some(sec) = secret.filter(|v| !v.is_empty()) {
        s = s.replace(sec, "[redacted]");
        s = redact_http_urls(&s);
    }
    let stripped = strip_html_tags(&s);
    let collapsed = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(max_chars).collect()
}

fn redact_http_urls(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let rest = &bytes[i..];
        let is_http = rest.len() >= 7 && rest[..7].eq_ignore_ascii_case(b"http://");
        let is_https = rest.len() >= 8 && rest[..8].eq_ignore_ascii_case(b"https://");
        if is_http || is_https {
            let mut end = i + if is_https { 8 } else { 7 };
            while end < bytes.len() {
                let b = bytes[end];
                if b.is_ascii_whitespace() || matches!(b, b'"' | b'\'' | b'<' | b'>') {
                    break;
                }
                end += 1;
            }
            out.push_str("[redacted-url]");
            i = end;
        } else if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.char_indices().peekable();
    while let Some((idx, ch)) = chars.next() {
        if ch == '<' {
            if let Some(close_rel) = input[idx + 1..].find('>') {
                let target = idx + 1 + close_rel + 1;
                while let Some(&(next_idx, _)) = chars.peek() {
                    if next_idx < target {
                        chars.next();
                    } else {
                        break;
                    }
                }
                out.push(' ');
                continue;
            }
        }
        out.push(ch);
    }
    out
}

pub(super) fn finite_num(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64).filter(|v| v.is_finite())
}

pub(super) fn finite_i64(value: Option<&Value>) -> Option<i64> {
    finite_num(value).map(|v| v.trunc() as i64)
}

pub(super) fn finite_json_number(value: Option<&Value>) -> Value {
    let Some(Value::Number(n)) = value else {
        return Value::Null;
    };
    if let Some(i) = n.as_i64() {
        return json!(i);
    }
    if let Some(u) = n.as_u64() {
        return json!(u);
    }
    match n.as_f64() {
        Some(f) if f.is_finite() => {
            if f.fract() == 0.0 && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f)
            {
                json!(f as i64)
            } else {
                json!(f)
            }
        }
        _ => Value::Null,
    }
}

pub(super) fn safe_https_str(raw: &str) -> String {
    if raw.len() > 3_000 {
        return String::new();
    }
    let Ok(url) = Url::parse(raw) else {
        return String::new();
    };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return String::new();
    }
    let Some(host) = url.host_str() else {
        return String::new();
    };
    let lower = host.to_ascii_lowercase();
    if lower == "localhost"
        || lower.ends_with(".local")
        || lower.starts_with("127.")
        || lower.starts_with("0.")
        || lower.starts_with("10.")
        || lower.starts_with("192.168.")
        || lower.starts_with("169.254.")
        || is_rfc1918_172(&lower)
        || is_private_v6_host(&lower)
    {
        return String::new();
    }
    url.into()
}

pub(super) fn safe_https(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).map(safe_https_str).unwrap_or_default()
}

fn is_rfc1918_172(host: &str) -> bool {
    let Some(rest) = host.strip_prefix("172.") else {
        return false;
    };
    let Some((second, _)) = rest.split_once('.') else {
        return false;
    };
    second.parse::<u8>().is_ok_and(|n| (16..=31).contains(&n))
}

fn is_private_v6_host(host: &str) -> bool {
    let trimmed = host.trim_start_matches('[');
    trimmed.starts_with("fc")
        || trimmed.starts_with("fd")
        || trimmed.starts_with("fe80:")
        || trimmed == "::1]"
        || trimmed == "::1"
}

pub(super) fn configured_endpoint(raw: &str, fallback_path: &str) -> Option<Url> {
    if raw.is_empty() {
        return None;
    }
    let mut url = Url::parse(raw).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    if !fallback_path.is_empty() && (url.path() == "/" || url.path().is_empty()) {
        url.set_path(fallback_path);
    }
    Some(url)
}

pub(super) fn upstream_json(
    state: &CoreState,
    method: &str,
    url: String,
    extra_headers: Vec<(String, String)>,
    body: Option<Vec<u8>>,
    timeout_ms: u64,
    max_bytes: usize,
) -> Result<Value, ApiError> {
    let mut headers = vec![
        ("Accept".to_string(), "application/json".to_string()),
        ("User-Agent".to_string(), USER_AGENT.to_string()),
    ];
    headers.extend(extra_headers);
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: method.to_string(),
            url,
            headers,
            body: body.map(Into::into),
            timeout_ms,
            max_response_bytes: max_bytes,
        })
        .map_err(|_| upstream_502())?;
    if !(200..300).contains(&res.status) {
        return Err(upstream_502());
    }
    let ct = res
        .header("content-type")
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !ct.contains("json") {
        return Err(upstream_502());
    }
    serde_json::from_slice(&res.body).map_err(|_| upstream_502())
}

pub(super) fn build_query(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(k, v)| format!("{}={}", percent_encode_component(k), percent_encode_component(v)))
        .collect::<Vec<_>>()
        .join("&")
}
