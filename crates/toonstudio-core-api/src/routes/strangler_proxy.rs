//! Wave B/C 52개 미이관 경로용 Strangler Fig 프록시 및 명시적 `501 NOT_MIGRATED_YET` 응답기.

use memchr::memmem;
use serde_json::json;
use std::io::{BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

const MAX_UPSTREAM_RESPONSE_BYTES: usize = 32 * 1024 * 1024;

use crate::config::ServerConfig;
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{ApiError, RequestContext};

const STRANGLER_PREFIXES: [(&str, &str); 52] = [
    ("/api/admin/nestjs-quality", "admin-nestjs-quality"),
    ("/api/admin/production-changes", "admin-production-changes"),
    ("/api/admin/workspace", "admin-workspace"),
    ("/api/admin", "admin"),
    ("/api/business-inquiry", "business-inquiry"),
    ("/api/business-plan", "business-plan"),
    ("/api/collaboration", "collaboration"),
    ("/api/commerce", "commerce"),
    ("/api/community/participation", "community-participation"),
    ("/api/community", "community"),
    ("/api/corporate-billing", "corporate-billing"),
    ("/api/corporate-quotation", "corporate-quotation"),
    ("/api/creator-analytics", "creator-analytics"),
    ("/api/creator-ecosystem", "creator-ecosystem"),
    ("/api/creator-intelligence", "creator-intelligence"),
    ("/api/creator-marketplace", "creator-marketplace"),
    ("/api/creator-resources", "creator-resources"),
    ("/api/creator-support", "creator-support"),
    ("/api/creator", "creator"),
    ("/api/customer-support", "customer-support"),
    ("/api/education-lti", "education-lti"),
    ("/api/education", "education"),
    ("/api/feedback", "feedback"),
    ("/api/final-submission", "final-submission"),
    ("/api/fortune", "fortune"),
    ("/api/incident-alerts", "incident-alerts"),
    ("/api/integration-platform", "integration-platform"),
    ("/api/ip-governance", "ip-governance"),
    ("/api/learning", "learning"),
    ("/api/legal", "legal"),
    ("/api/marketplace-settlement", "marketplace-settlement"),
    ("/api/me", "me"),
    ("/api/meeting", "meeting"),
    ("/api/membership-operations", "membership-operations"),
    ("/api/membership-wallet", "membership-wallet"),
    ("/api/messaging", "messaging"),
    ("/api/operation-policy", "operation-policy"),
    ("/api/auth/sso", "organization-sso"),
    ("/api/personal-cloud", "personal-cloud"),
    ("/api/production-collaboration", "production-collaboration"),
    ("/api/promotion", "promotion"),
    ("/api/recruitment", "recruitment"),
    ("/api/research", "research"),
    ("/api/studio-ecosystem", "studio-ecosystem"),
    ("/api/studio-music", "studio-music"),
    ("/api/studio-realtime", "studio-realtime-ticket"),
    ("/api/studio-team-trash", "studio-team-trash"),
    (
        "/api/studio-virtual-space-access",
        "studio-virtual-space-access",
    ),
    (
        "/api/studio-virtual-space-booking",
        "studio-virtual-space-booking",
    ),
    (
        "/api/studio-virtual-space-decoration",
        "studio-virtual-space-decoration",
    ),
    ("/api/supporter-payment", "supporter-payment"),
    (
        "/api/team-subscription-billing",
        "team-subscription-billing",
    ),
];

pub fn identify_remaining_module(path: &str) -> Option<&'static str> {
    STRANGLER_PREFIXES
        .iter()
        .find(|(prefix, _)| path == *prefix || path.starts_with(&format!("{prefix}/")))
        .map(|(_, module)| *module)
}
pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
) -> Result<HttpResponse, ApiError> {
    let Some(module_name) = identify_remaining_module(&req.normalized_lower_path) else {
        return Err(ApiError::not_found("Cannot handle route"));
    };
    let Some(upstream_origin) = config.legacy_api_upstream_url.as_deref() else {
        return Err(ApiError::new(
            501,
            json!({
                "error": "Not Implemented",
                "code": "NOT_MIGRATED_YET",
                "module": module_name,
                "wave": "B/C",
                "message": "This module has not been migrated to Rust yet and LEGACY_API_UPSTREAM_URL is not configured.",
                "migrationLedger": "/api/health/migration-ledger",
            }),
        ));
    };

    forward_http(req, ctx, upstream_origin)
}

fn sanitize_upstream_origin_target(req: &HttpRequest) -> Result<String, ApiError> {
    let lower_raw = req.raw_target.to_ascii_lowercase();
    if lower_raw.starts_with("http://")
        || lower_raw.starts_with("https://")
        || lower_raw.contains("%2e%2e")
        || req.path.contains("..")
        || req.path.contains("//")
        || !req.path.starts_with('/')
        || req.path.chars().any(|c| matches!(c, '\r' | '\n' | '\0'))
        || req
            .raw_query
            .chars()
            .any(|c| matches!(c, '\r' | '\n' | '\0'))
    {
        return Err(ApiError::bad_request("Invalid proxy target"));
    }
    if req.raw_query.is_empty() {
        Ok(req.path.clone())
    } else {
        Ok(format!("{}?{}", req.path, req.raw_query))
    }
}

fn has_crlf_or_nul(s: &str) -> bool {
    s.bytes().any(|b| matches!(b, b'\r' | b'\n' | 0))
}

fn forward_http(
    req: &HttpRequest,
    ctx: &RequestContext,
    upstream_origin: &str,
) -> Result<HttpResponse, ApiError> {
    let target = sanitize_upstream_origin_target(req)?;
    let authority = upstream_origin.strip_prefix("http://").ok_or_else(|| {
        ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_UNSUPPORTED_SCHEME" }))
    })?;
    let addr_str = if authority.contains(':') {
        authority.to_string()
    } else {
        format!("{authority}:80")
    };
    let sock_addr = addr_str
        .to_socket_addrs()
        .ok()
        .and_then(|mut it| it.next())
        .ok_or_else(|| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
            )
        })?;
    let mut stream =
        TcpStream::connect_timeout(&sock_addr, Duration::from_secs(5)).map_err(|_| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
            )
        })?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut out = Vec::with_capacity(512 + req.body.len());
    out.extend_from_slice(format!("{} {target} HTTP/1.1\r\n", req.method.as_str()).as_bytes());
    out.extend_from_slice(format!("Host: {authority}\r\n").as_bytes());
    out.extend_from_slice(b"Connection: close\r\n");
    for (k, v) in &req.headers {
        if matches!(
            k.as_str(),
            "host"
                | "connection"
                | "keep-alive"
                | "content-length"
                | "transfer-encoding"
                | "proxy-connection"
                | "te"
                | "trailer"
                | "upgrade"
        ) || has_crlf_or_nul(k)
            || has_crlf_or_nul(v)
        {
            continue;
        }
        out.extend_from_slice(format!("{k}: {v}\r\n").as_bytes());
    }
    out.extend_from_slice(format!("X-Request-Id: {}\r\n", ctx.request_id).as_bytes());
    if !req.body.is_empty() {
        out.extend_from_slice(format!("Content-Length: {}\r\n", req.body.len()).as_bytes());
    }
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(&req.body);
    stream.write_all(&out).map_err(|_| {
        ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_WRITE_FAILED", "retryable": true }),
        )
    })?;

    let mut raw_resp = Vec::new();
    let reader = BufReader::new(stream);
    reader
        .take((MAX_UPSTREAM_RESPONSE_BYTES + 1) as u64)
        .read_to_end(&mut raw_resp)
        .map_err(|_| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_READ_FAILED", "retryable": true }),
            )
        })?;
    if raw_resp.len() > MAX_UPSTREAM_RESPONSE_BYTES {
        return Err(ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_RESPONSE_TOO_LARGE", "retryable": false }),
        ));
    }
    parse_upstream_response(&raw_resp)
}

fn parse_upstream_response(raw: &[u8]) -> Result<HttpResponse, ApiError> {
    let (hdr_end, sep_len) = memmem::find(raw, b"\r\n\r\n")
        .map(|i| (i, 4usize))
        .or_else(|| memmem::find(raw, b"\n\n").map(|i| (i, 2usize)))
        .ok_or_else(|| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_INVALID_RESPONSE", "retryable": true }),
            )
        })?;
    let head_str = String::from_utf8_lossy(&raw[..hdr_end]);
    let mut lines = head_str.lines();
    let status_line = lines.next().unwrap_or("");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_INVALID_STATUS", "retryable": false }),
            )
        })?;

    let mut headers = Vec::new();
    let mut chunked = false;
    for line in lines {
        let Some((k, v)) = line.split_once(':') else {
            continue;
        };
        let kl = k.trim().to_ascii_lowercase();
        let val = v.trim();
        if kl == "transfer-encoding" && val.to_ascii_lowercase().contains("chunked") {
            chunked = true;
            continue;
        }
        if matches!(
            kl.as_str(),
            "connection" | "keep-alive" | "content-length" | "proxy-connection"
        ) {
            continue;
        }
        headers.push((k.trim().to_string(), val.to_string()));
    }
    headers.push((
        "X-ToonStudio-Proxy".to_string(),
        "strangler-legacy".to_string(),
    ));
    let body_slice = &raw[(hdr_end + sep_len)..];
    let body = if chunked {
        decode_chunked_http_body(body_slice)?
    } else {
        body_slice.to_vec()
    };
    Ok(HttpResponse {
        status,
        headers,
        body: ResponseBody::Bytes(body),
    })
}

fn decode_chunked_http_body(raw: &[u8]) -> Result<Vec<u8>, ApiError> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < raw.len() {
        let Some(rel_end) = memmem::find(&raw[pos..], b"\r\n") else {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_TRUNCATED_CHUNK", "retryable": true }),
            ));
        };
        let size_line = String::from_utf8_lossy(&raw[pos..pos + rel_end]);
        let hex_part = size_line.split(';').next().unwrap_or("").trim();
        if hex_part.is_empty() || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_BAD_CHUNK", "retryable": false }),
            ));
        }
        let size = usize::from_str_radix(hex_part, 16).map_err(|_| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_BAD_CHUNK", "retryable": false }),
            )
        })?;
        pos = pos.saturating_add(rel_end + 2);
        if size == 0 {
            return Ok(out);
        }
        let Some(end) = pos.checked_add(size) else {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_BAD_CHUNK", "retryable": false }),
            ));
        };
        if end > raw.len()
            || out
                .len()
                .checked_add(size)
                .is_none_or(|n| n > MAX_UPSTREAM_RESPONSE_BYTES)
        {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_TRUNCATED_CHUNK", "retryable": true }),
            ));
        }
        out.extend_from_slice(&raw[pos..end]);
        pos = end;
        if raw.get(pos..pos + 2) != Some(b"\r\n") {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_BAD_CHUNK", "retryable": false }),
            ));
        }
        pos += 2;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_chunked_http_body_rejects_overflow_and_truncated_chunks() {
        assert!(decode_chunked_http_body(b"ffffffffffffffff\r\nabc\r\n").is_err());
        assert!(decode_chunked_http_body(b"5\r\nabc").is_err());
        assert!(decode_chunked_http_body(b"5\r\nabcdeXX0\r\n\r\n").is_err());
        assert_eq!(
            decode_chunked_http_body(b"3\r\nabc\r\n0\r\n\r\n").unwrap(),
            b"abc"
        );
    }
}
