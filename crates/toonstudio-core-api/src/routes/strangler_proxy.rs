//! Wave B/C 미이관 경로용 Strangler Fig HTTP/WebSocket 프록시 및 명시적 `501 NOT_MIGRATED_YET` 응답기.

use memchr::memmem;
use serde_json::json;
use std::io::{BufReader, Read, Write};
use std::net::{Shutdown, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

const MAX_UPSTREAM_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const MAX_WS_HEAD_BYTES: usize = 8192;
const MAX_WS_TUNNELS: usize = 256;

use crate::config::ServerConfig;
use crate::http_types::{reason_phrase, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{
    apply_cors_headers, format_exception_response, ApiError, RequestContext,
};

const STRANGLER_PREFIXES: &[(&str, &str)] = &[
    ("/socket.io", "studio-live"),
    ("/api/auth/sso", "organization-sso"),
    ("/api/auth/oauth", "auth-oauth"),
    ("/api/auth/email/verification", "auth-email-verification"),
    ("/api/auth/password", "auth-password"),
    ("/api/auth/account-merge", "auth-account-merge"),
    ("/api/webhooks", "webhooks"),
    ("/api/cover", "catalog-cover"),
    ("/api/kmas", "catalog-kmas"),
    ("/api/studio-ai", "studio-ai"),
    ("/api/studio/ai", "studio-ai"),
    ("/api/studio-project-graph", "studio-project-graph"),
    (
        "/api/admin/chunked-uploads/purge-expired",
        "studio-chunked-upload",
    ),
    ("/api/admin/nestjs-quality", "admin-nestjs-quality"),
    ("/api/admin/production-changes", "admin-production-changes"),
    ("/api/admin/workspace", "admin-workspace"),
    ("/api/admin", "admin"),
    ("/api/business-plan", "business-plan"),
    ("/api/collaborations", "collaboration"),
    ("/api/commerce", "commerce"),
    ("/api/community", "community"),
    ("/api/corporate-billing", "corporate-billing"),
    ("/api/corporate-quotation", "corporate-quotation"),
    ("/api/organizations", "organizations"),
    ("/api/creator-ecosystem", "creator-ecosystem"),
    ("/api/creator-intelligence", "creator-intelligence"),
    ("/api/creator-marketplace", "creator-marketplace"),
    ("/api/creator/marketplace", "creator-marketplace"),
    ("/api/creator-support", "creator-support"),
    ("/api/creator", "creator"),
    ("/api/customer-support", "customer-support"),
    ("/api/support", "customer-support"),
    ("/api/education-lti", "education-lti"),
    ("/api/education", "education"),
    ("/api/final-submission", "final-submission"),
    ("/api/fortune", "fortune"),
    ("/api/incident-alerts", "incident-alerts"),
    ("/api/integrations", "integration-platform"),
    ("/api/ip-governance", "ip-governance"),
    ("/api/marketplace/settlements", "marketplace-settlement"),
    ("/api/meeting", "meeting"),
    ("/api/membership", "membership-wallet"),
    ("/api/messages", "messaging"),
    ("/api/personal-cloud", "personal-cloud"),
    ("/api/production", "production-collaboration"),
    ("/api/promotions", "promotion"),
    ("/api/recruitment", "recruitment"),
    ("/api/reviews", "reviews"),
    ("/api/studio-ecosystem", "studio-ecosystem"),
    ("/api/studio-realtime", "studio-realtime-ticket"),
    ("/api/studio-team-trash", "studio-team-trash"),
    ("/api/studio/space", "studio-virtual-space"),
    ("/api/supporter-payments", "supporter-payment"),
    ("/api/team-subscriptions", "team-subscription-billing"),
];

const POSTGRES_OWNED_PREFIXES: &[(&str, &str)] = &[
    ("/api/auth", "auth"),
    ("/api/config", "catalog-config"),
    ("/api/studio-project-library", "studio-project-library"),
    ("/api/creator/uploads", "studio-chunked-upload"),
    ("/api/analytics/traffic", "traffic-analytics"),
    ("/api/me", "me"),
    ("/api/feedback", "feedback"),
    ("/api/business", "business-inquiry"),
];

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix || path.starts_with(&format!("{prefix}/"))
}

fn is_title_reviews_subpath(path: &str) -> bool {
    let Some(rest) = path.strip_prefix("/api/titles/") else {
        return false;
    };
    let mut segs = rest.split('/');
    let Some(title_id) = segs.next() else {
        return false;
    };
    if title_id.is_empty() || title_id == "reviews" {
        return false;
    }
    segs.next() == Some("reviews")
}

pub fn identify_remaining_module(path: &str) -> Option<&'static str> {
    identify_remaining_module_with_mode(path, true)
}

pub fn identify_remaining_module_with_mode(
    path: &str,
    rust_db_authoritative: bool,
) -> Option<&'static str> {
    if is_title_reviews_subpath(path) {
        return Some("catalog-reviews");
    }
    if let Some((_, module)) = STRANGLER_PREFIXES
        .iter()
        .find(|(prefix, _)| matches_prefix(path, prefix))
    {
        return Some(*module);
    }
    if !rust_db_authoritative {
        if let Some((_, module)) = POSTGRES_OWNED_PREFIXES
            .iter()
            .find(|(prefix, _)| matches_prefix(path, prefix))
        {
            return Some(*module);
        }
    }
    None
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
) -> Result<HttpResponse, ApiError> {
    handle_with_mode(req, ctx, config, true)
}

pub fn handle_with_mode(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    rust_db_authoritative: bool,
) -> Result<HttpResponse, ApiError> {
    let Some(module_name) =
        identify_remaining_module_with_mode(&req.normalized_lower_path, rust_db_authoritative)
    else {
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
    let raw_no_frag = req.raw_target.split('#').next().unwrap_or(&req.raw_target);
    let raw_path = raw_no_frag.split('?').next().unwrap_or(raw_no_frag);
    let lower_path = raw_path.to_ascii_lowercase();
    if lower_path.starts_with("http://")
        || lower_path.starts_with("https://")
        || lower_path.contains("%2e%2e")
        || raw_path.contains("..")
        || raw_path.contains("//")
        || !raw_path.starts_with('/')
        || req.path.contains("..")
        || req.path.contains("//")
        || raw_no_frag.bytes().any(|b| b <= 0x20 || b == 0x7f)
    {
        return Err(ApiError::bad_request("Invalid proxy target"));
    }
    Ok(raw_no_frag.to_string())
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
                | "x-request-id"
        ) || has_crlf_or_nul(k)
            || has_crlf_or_nul(v)
        {
            continue;
        }
        out.extend_from_slice(format!("{k}: {v}\r\n").as_bytes());
    }
    out.extend_from_slice(format!("X-Request-Id: {}\r\n", ctx.request_id).as_bytes());
    if !req.body.is_empty()
        || matches!(
            req.method,
            HttpMethod::Post | HttpMethod::Put | HttpMethod::Patch
        )
    {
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
    Err(ApiError::new(
        502,
        json!({ "code": "LEGACY_UPSTREAM_TRUNCATED_CHUNK", "retryable": true }),
    ))
}

pub fn is_websocket_upgrade_request(req: &HttpRequest) -> bool {
    if req.method != HttpMethod::Get {
        return false;
    }
    let path = req.normalized_lower_path.as_str();
    if path != "/socket.io" && !path.starts_with("/socket.io/") {
        return false;
    }
    let has_ws_upgrade = req
        .single_header("upgrade")
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("websocket"));
    let has_conn_upgrade = req.headers.iter().any(|(k, v)| {
        k == "connection"
            && v.split(',')
                .any(|tok| tok.trim().eq_ignore_ascii_case("upgrade"))
    });
    has_ws_upgrade && has_conn_upgrade
}

pub fn handle_websocket_upgrade(
    req: &HttpRequest,
    mut client_stream: TcpStream,
    buffered_tail: &[u8],
    config: &ServerConfig,
    ctx: &RequestContext,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
) {
    let target = match sanitize_upstream_origin_target(req) {
        Ok(t) => t,
        Err(err) => {
            write_ws_api_error(&mut client_stream, req, err, ctx, config);
            return;
        }
    };
    let Some(upstream_origin) = config.legacy_api_upstream_url.as_deref() else {
        let err = ApiError::new(
            501,
            json!({
                "error": "Not Implemented",
                "code": "NOT_MIGRATED_YET",
                "module": "studio-live",
                "wave": "B/C",
                "message": "Socket.IO upgrade requires LEGACY_API_UPSTREAM_URL.",
                "migrationLedger": "/api/health/migration-ledger",
            }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    };
    if active_ws.load(Ordering::SeqCst) >= MAX_WS_TUNNELS {
        let err = ApiError::new(
            503,
            json!({ "code": "WS_TUNNEL_LIMIT_REACHED", "retryable": true }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    }
    let Some(authority) = upstream_origin.strip_prefix("http://") else {
        let err = ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_UNSUPPORTED_SCHEME" }));
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    };
    let addr_str = if authority.contains(':') {
        authority.to_string()
    } else {
        format!("{authority}:80")
    };
    let Some(sock_addr) = addr_str.to_socket_addrs().ok().and_then(|mut it| it.next()) else {
        let err = ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    };
    let Ok(mut upstream) = TcpStream::connect_timeout(&sock_addr, Duration::from_secs(5)) else {
        let err = ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    };
    let _ = upstream.set_nodelay(true);
    let _ = upstream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = upstream.set_write_timeout(Some(Duration::from_secs(10)));

    let mut upgrade_wire = Vec::with_capacity(512 + buffered_tail.len());
    upgrade_wire.extend_from_slice(format!("GET {target} HTTP/1.1\r\n").as_bytes());
    upgrade_wire.extend_from_slice(format!("Host: {authority}\r\n").as_bytes());
    for (k, v) in &req.headers {
        if matches!(k.as_str(), "host" | "x-request-id") || has_crlf_or_nul(k) || has_crlf_or_nul(v)
        {
            continue;
        }
        upgrade_wire.extend_from_slice(format!("{k}: {v}\r\n").as_bytes());
    }
    upgrade_wire.extend_from_slice(format!("X-Request-Id: {}\r\n\r\n", ctx.request_id).as_bytes());
    upgrade_wire.extend_from_slice(buffered_tail);
    if upstream.write_all(&upgrade_wire).is_err() {
        let err = ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_WRITE_FAILED", "retryable": true }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    }

    let mut head_buf = vec![0u8; MAX_WS_HEAD_BYTES];
    let mut read_len = 0usize;
    let mut hdr_end = None;
    while read_len < head_buf.len() {
        let Ok(n) = upstream.read(&mut head_buf[read_len..]) else {
            break;
        };
        if n == 0 {
            break;
        }
        read_len += n;
        if let Some(pos) = memmem::find(&head_buf[..read_len], b"\r\n\r\n") {
            hdr_end = Some(pos + 4);
            break;
        }
    }
    let Some(_) = hdr_end else {
        let err = ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_INVALID_RESPONSE", "retryable": true }),
        );
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    };
    let head_line = String::from_utf8_lossy(&head_buf[..read_len])
        .lines()
        .next()
        .unwrap_or("")
        .to_string();
    let status = head_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    if client_stream.write_all(&head_buf[..read_len]).is_err() || client_stream.flush().is_err() {
        return;
    }
    if status != 101 {
        let mut rest = [0u8; 8192];
        while let Ok(n) = upstream.read(&mut rest) {
            if n == 0 || client_stream.write_all(&rest[..n]).is_err() {
                break;
            }
        }
        let _ = client_stream.flush();
        return;
    }

    let _ = client_stream.set_write_timeout(None);
    let _ = upstream.set_write_timeout(None);
    let stop_clone = Arc::clone(stop);
    let active_clone = Arc::clone(active_ws);
    active_clone.fetch_add(1, Ordering::SeqCst);
    if std::thread::Builder::new()
        .name("ws-tunnel".into())
        .spawn(move || {
            struct ActiveWsGuard(Arc<AtomicUsize>);
            impl Drop for ActiveWsGuard {
                fn drop(&mut self) {
                    self.0.fetch_sub(1, Ordering::SeqCst);
                }
            }
            let _guard = ActiveWsGuard(active_clone);
            let Ok(client_read) = client_stream.try_clone() else {
                return;
            };
            let Ok(upstream_write) = upstream.try_clone() else {
                return;
            };
            let stop_ref = &stop_clone;
            std::thread::scope(|s| {
                s.spawn(move || pump_ws_half(client_read, upstream_write, stop_ref));
                pump_ws_half(upstream, client_stream, stop_ref);
            });
        })
        .is_err()
    {
        active_ws.fetch_sub(1, Ordering::SeqCst);
    }
}

fn pump_ws_half(mut reader: TcpStream, mut writer: TcpStream, stop: &AtomicBool) {
    let _ = reader.set_read_timeout(Some(Duration::from_millis(250)));
    let mut buf = [0u8; 16 * 1024];
    while !stop.load(Ordering::SeqCst) {
        match reader.read(&mut buf) {
            Ok(0) => {
                let _ = writer.shutdown(Shutdown::Write);
                return;
            }
            Ok(n) => {
                if writer.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => break,
        }
    }
    let _ = writer.shutdown(Shutdown::Both);
    let _ = reader.shutdown(Shutdown::Read);
}

fn write_ws_api_error(
    stream: &mut TcpStream,
    req: &HttpRequest,
    err: ApiError,
    ctx: &RequestContext,
    config: &ServerConfig,
) {
    let mut res = format_exception_response(err, &req.path, ctx, config);
    apply_cors_headers(req, &mut res, config);
    let reason = reason_phrase(res.status);
    let bytes = match res.body {
        ResponseBody::Bytes(b) => b,
        ResponseBody::SseFrames(_) | ResponseBody::SseChannel(_) => Vec::new(),
    };
    let mut wire = Vec::with_capacity(256 + bytes.len());
    wire.extend_from_slice(format!("HTTP/1.1 {} {reason}\r\n", res.status).as_bytes());
    for (k, v) in &res.headers {
        if !k.eq_ignore_ascii_case("content-length") && !k.eq_ignore_ascii_case("connection") {
            wire.extend_from_slice(format!("{k}: {v}\r\n").as_bytes());
        }
    }
    wire.extend_from_slice(
        format!(
            "Content-Length: {}\r\nConnection: close\r\n\r\n",
            bytes.len()
        )
        .as_bytes(),
    );
    wire.extend_from_slice(&bytes);
    let _ = stream.write_all(&wire);
    let _ = stream.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_chunked_http_body_rejects_overflow_and_truncated_chunks() {
        assert!(decode_chunked_http_body(b"ffffffffffffffff\r\nabc\r\n").is_err());
        assert!(decode_chunked_http_body(b"5\r\nabc").is_err());
        assert!(decode_chunked_http_body(b"3\r\nabc\r\n").is_err());
        assert!(decode_chunked_http_body(b"5\r\nabcdeXX0\r\n\r\n").is_err());
        assert_eq!(
            decode_chunked_http_body(b"3\r\nabc\r\n0\r\n\r\n").unwrap(),
            b"abc"
        );
    }

    #[test]
    fn sanitize_proxy_target_allows_urls_in_query_and_blocks_traversal() {
        let ok_req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/cover?u=https://cdn.example/cover.jpg&w=480".into(),
            path: "/api/cover".into(),
            normalized_lower_path: "/api/cover".into(),
            raw_query: "u=https://cdn.example/cover.jpg&w=480".into(),
            query: Default::default(),
            headers: vec![],
            body: Vec::new().into(),
        };
        assert_eq!(
            sanitize_upstream_origin_target(&ok_req).unwrap(),
            "/api/cover?u=https://cdn.example/cover.jpg&w=480"
        );
        let bad_req = HttpRequest {
            raw_target: "//evil.example/steal".into(),
            path: "//evil.example/steal".into(),
            ..ok_req
        };
        assert!(sanitize_upstream_origin_target(&bad_req).is_err());
    }

    #[test]
    fn title_reviews_and_module_prefixes_fail_closed() {
        assert_eq!(
            identify_remaining_module("/api/titles/title-01/reviews"),
            Some("catalog-reviews")
        );
        assert_eq!(identify_remaining_module("/api/titles/reviews"), None);
        assert_eq!(identify_remaining_module("/api/titles//reviews"), None);
        assert_eq!(identify_remaining_module("/api/unknown-module"), None);
        assert_eq!(
            identify_remaining_module("/socket.io/"),
            Some("studio-live")
        );
        assert_eq!(
            identify_remaining_module("/api/collaborations/hiring"),
            Some("collaboration")
        );
        assert_eq!(identify_remaining_module("/api/auth/login"), None);
        assert_eq!(
            identify_remaining_module_with_mode("/api/auth/login", false),
            Some("auth")
        );
    }

    #[test]
    fn migrated_stateless_prefixes_are_absent_and_partial_prefixes_remain() {
        for removed in [
            "/api/go/ridi",
            "/api/recommend",
            "/api/creator-resources/providers",
            "/api/learning/youtube/search",
            "/api/research/status",
            "/api/studio-music/status",
        ] {
            assert_eq!(
                identify_remaining_module_with_mode(removed, false),
                None,
                "{removed} must not fall through to strangler proxy"
            );
        }
        assert_eq!(
            identify_remaining_module("/api/cover"),
            Some("catalog-cover")
        );
        assert_eq!(
            identify_remaining_module("/api/kmas/book-webtoons"),
            Some("catalog-kmas")
        );
        assert_eq!(
            identify_remaining_module("/api/studio-ai/layered-stage"),
            Some("studio-ai")
        );
        assert_eq!(
            identify_remaining_module("/api/studio-project-graph/acoustic"),
            Some("studio-project-graph")
        );
    }
}
