//! Wave B/C 미이관 경로용 Strangler Fig HTTP/WebSocket 프록시 및 명시적 `501 NOT_MIGRATED_YET` 응답기.

use bytes::BytesMut;
use serde_json::json;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

const MAX_WS_TUNNELS: usize = 256;

use super::strangler_proxy_upstream::{
    read_upstream_body, read_upstream_head, UpstreamOrigin, UpstreamStream, MAX_HTTP_HEAD_BYTES,
    MAX_WS_HEAD_BYTES,
};
use crate::config::ServerConfig;
use crate::http_types::{reason_phrase, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{
    apply_cors_headers, format_exception_response, ApiError, RequestContext,
};

const STRANGLER_PREFIXES: &[(&str, &str)] = &[
    ("/socket.io", "studio-live"),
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
    ("/api/community", "community"),
    ("/api/corporate-billing", "corporate-billing"),
    ("/api/corporate-quotation", "corporate-quotation"),
    ("/api/organizations", "organizations"),
    ("/api/creator-ecosystem", "creator-ecosystem"),
    ("/api/creator-intelligence", "creator-intelligence"),
    ("/api/creator-marketplace", "creator-marketplace"),
    ("/api/creator/marketplace", "creator-marketplace"),
    ("/api/creator-support", "creator-support"),
    ("/api/creator/dashboard", "creator"),
    ("/api/creator/keepalive-check", "creator"),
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
    ("/api/auth/sso", "organization-sso"),
    ("/api/auth/oauth", "auth-oauth"),
    ("/api/auth/email/verification", "auth-email-verification"),
    ("/api/auth/password", "auth-password"),
    ("/api/auth/account-merge", "auth-account-merge"),
    ("/api/auth", "auth"),
    ("/api/commerce", "commerce"),
    ("/api/admin/commerce", "commerce"),
    ("/api/creator/uploads", "studio-chunked-upload"),
    ("/api/creator", "creator"),
    ("/api/config", "catalog-config"),
    ("/api/studio-project-library", "studio-project-library"),
    ("/api/analytics/traffic", "traffic-analytics"),
    ("/api/me", "me"),
    ("/api/feedback", "feedback"),
    ("/api/business", "business-inquiry"),
];

fn is_unmigrated_oauth_root_subpath(path: &str) -> bool {
    let Some(provider) = path.strip_prefix("/api/auth/oauth/") else {
        return false;
    };
    !provider.is_empty() && !provider.contains('/') && provider != "exchange"
}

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
    if is_unmigrated_oauth_root_subpath(path) {
        return Some("auth-oauth");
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

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_once(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hi = bytes.get(i + 1).copied().and_then(hex_val)?;
            let lo = bytes.get(i + 2).copied().and_then(hex_val)?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn has_unsafe_path_segment_or_chars(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || !path.starts_with('/')
        || path.contains("..")
        || path.contains("//")
        || path.contains('\\')
        || lower.contains("%2e.")
        || lower.contains(".%2e")
        || lower.contains("%2e%2e")
        || lower.contains("%5c")
        || path.bytes().any(|b| b < 0x20 || b == 0x7f)
    {
        return true;
    }
    path.split(['/', '\\'])
        .any(|seg| seg == "." || seg == ".." || seg.starts_with("..;") || seg.starts_with(".;"))
}

fn has_unsafe_proxy_path(raw_path: &str) -> bool {
    if has_unsafe_path_segment_or_chars(raw_path) {
        return true;
    }
    let Some(decoded_1) = percent_decode_once(raw_path) else {
        return true;
    };
    if has_unsafe_path_segment_or_chars(&decoded_1) {
        return true;
    }
    if decoded_1.contains('%') {
        let Some(decoded_2) = percent_decode_once(&decoded_1) else {
            return true;
        };
        if has_unsafe_path_segment_or_chars(&decoded_2) {
            return true;
        }
    }
    false
}

fn sanitize_upstream_origin_target(req: &HttpRequest) -> Result<String, ApiError> {
    let raw_no_frag = req.raw_target.split('#').next().unwrap_or(&req.raw_target);
    let raw_path = raw_no_frag.split('?').next().unwrap_or(raw_no_frag);
    if has_unsafe_proxy_path(raw_path)
        || has_unsafe_proxy_path(&req.path)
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
    let origin = UpstreamOrigin::parse(upstream_origin)?;
    let mut stream = UpstreamStream::connect(&origin, Duration::from_secs(15))?;

    let mut out = Vec::with_capacity(512 + req.body.len());
    out.extend_from_slice(format!("{} {target} HTTP/1.1\r\n", req.method.as_str()).as_bytes());
    out.extend_from_slice(format!("Host: {}\r\n", origin.host_header).as_bytes());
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
    stream
        .write_all(&out)
        .and_then(|()| stream.flush())
        .map_err(|_| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_WRITE_FAILED", "retryable": true }),
            )
        })?;

    let mut buf = BytesMut::with_capacity(8192);
    let mut head = read_upstream_head(&mut stream, &mut buf, MAX_HTTP_HEAD_BYTES)?;
    let body = read_upstream_body(&mut stream, &mut buf, &head, req.method == HttpMethod::Head)?;
    head.headers.push((
        "X-ToonStudio-Proxy".to_string(),
        "strangler-legacy".to_string(),
    ));
    Ok(HttpResponse {
        status: head.status,
        headers: head.headers,
        body: ResponseBody::Bytes(body),
    })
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
    let origin = match UpstreamOrigin::parse(upstream_origin) {
        Ok(o) => o,
        Err(err) => {
            write_ws_api_error(&mut client_stream, req, err, ctx, config);
            return;
        }
    };
    if origin.is_https {
        let err = ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_UNSUPPORTED_SCHEME" }));
        write_ws_api_error(&mut client_stream, req, err, ctx, config);
        return;
    }
    let mut upstream = match origin.connect_tcp(Duration::from_secs(10)) {
        Ok(s) => s,
        Err(err) => {
            write_ws_api_error(&mut client_stream, req, err, ctx, config);
            return;
        }
    };

    let mut upgrade_wire = Vec::with_capacity(512 + buffered_tail.len());
    upgrade_wire.extend_from_slice(format!("GET {target} HTTP/1.1\r\n").as_bytes());
    upgrade_wire.extend_from_slice(format!("Host: {}\r\n", origin.host_header).as_bytes());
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

    let mut buf = BytesMut::with_capacity(MAX_WS_HEAD_BYTES);
    let head = match read_upstream_head(&mut upstream, &mut buf, MAX_WS_HEAD_BYTES) {
        Ok(h) => h,
        Err(err) => {
            write_ws_api_error(&mut client_stream, req, err, ctx, config);
            return;
        }
    };
    if head.status != 101 {
        let body = match read_upstream_body(&mut upstream, &mut buf, &head, false) {
            Ok(b) => b,
            Err(err) => {
                write_ws_api_error(&mut client_stream, req, err, ctx, config);
                return;
            }
        };
        let res = HttpResponse {
            status: head.status,
            headers: head.headers,
            body: ResponseBody::Bytes(body),
        };
        write_ws_http_response(&mut client_stream, res);
        return;
    }
    if client_stream.write_all(&head.raw_head).is_err()
        || (!buf.is_empty() && client_stream.write_all(&buf).is_err())
        || client_stream.flush().is_err()
    {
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

fn write_ws_http_response(stream: &mut TcpStream, res: HttpResponse) {
    let reason = reason_phrase(res.status);
    let bytes = match res.body {
        ResponseBody::Bytes(b) => b,
        ResponseBody::SseFrames(_) | ResponseBody::SseChannel(_) => Vec::new(),
    };
    let mut wire = Vec::with_capacity(256 + bytes.len());
    wire.extend_from_slice(format!("HTTP/1.1 {} {reason}\r\n", res.status).as_bytes());
    for (k, v) in &res.headers {
        if !k.eq_ignore_ascii_case("content-length")
            && !k.eq_ignore_ascii_case("connection")
            && !has_crlf_or_nul(k)
            && !has_crlf_or_nul(v)
        {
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

fn write_ws_api_error(
    stream: &mut TcpStream,
    req: &HttpRequest,
    err: ApiError,
    ctx: &RequestContext,
    config: &ServerConfig,
) {
    let mut res = format_exception_response(err, &req.path, ctx, config);
    apply_cors_headers(req, &mut res, config);
    write_ws_http_response(stream, res);
}

#[cfg(test)]
mod tests {
    use super::super::strangler_proxy_upstream::UpstreamHost;
    use super::*;
    use std::io::Cursor;
    use std::net::{IpAddr, Ipv6Addr};

    fn decode_chunked_for_test(raw: &[u8]) -> Result<Vec<u8>, ApiError> {
        let mut buf = BytesMut::new();
        let mut full = Vec::from(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n" as &[u8]);
        full.extend_from_slice(raw);
        let mut rdr = Cursor::new(full);
        let head = read_upstream_head(&mut rdr, &mut buf, MAX_HTTP_HEAD_BYTES)?;
        read_upstream_body(&mut rdr, &mut buf, &head, false)
    }

    #[test]
    fn decode_chunked_http_body_rejects_overflow_and_truncated_chunks() {
        assert!(decode_chunked_for_test(b"ffffffffffffffff\r\nabc\r\n").is_err());
        assert!(decode_chunked_for_test(b"5\r\nabc").is_err());
        assert!(decode_chunked_for_test(b"3\r\nabc\r\n").is_err());
        assert!(decode_chunked_for_test(b"5\r\nabcdeXX0\r\n\r\n").is_err());
        assert_eq!(
            decode_chunked_for_test(b"3\r\nabc\r\n0\r\n\r\n").unwrap(),
            b"abc"
        );
    }

    #[test]
    fn upstream_origin_parses_ipv6_trailing_slash_and_https_cleanly() {
        let v6_default = UpstreamOrigin::parse("http://[::1]").unwrap();
        assert!(!v6_default.is_https);
        assert_eq!(v6_default.port, 80);
        assert_eq!(v6_default.host_header, "[::1]");
        assert_eq!(
            v6_default.host,
            UpstreamHost::Ip(IpAddr::V6(Ipv6Addr::LOCALHOST))
        );

        let v6_slash = UpstreamOrigin::parse("http://[::1]:4000/").unwrap();
        assert_eq!(v6_slash.port, 4000);
        assert_eq!(v6_slash.host_header, "[::1]:4000");

        let https_v6 = UpstreamOrigin::parse("https://[::1]/").unwrap();
        assert!(https_v6.is_https);
        assert_eq!(https_v6.port, 443);
        assert_eq!(https_v6.host_header, "[::1]");

        let https_dom = UpstreamOrigin::parse("https://legacy.example:8443/").unwrap();
        assert!(https_dom.is_https);
        assert_eq!(https_dom.port, 8443);
        assert_eq!(https_dom.host_header, "legacy.example:8443");

        let userinfo_url = format!(
            "{}://{}:{}@127.0.0.1:4000",
            "http", "sample_name", "sample_cred"
        );
        for bad in [
            "ftp://127.0.0.1:4000",
            userinfo_url.as_str(),
            "http://127.0.0.1:4000/extra",
            "http://127.0.0.1:4000?a=1",
            "not-a-url",
        ] {
            assert!(UpstreamOrigin::parse(bad).is_err(), "must reject {bad}");
        }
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
        let ok_space = HttpRequest {
            raw_target: "/api/creator/file%20v1.2.png".into(),
            path: "/api/creator/file v1.2.png".into(),
            normalized_lower_path: "/api/creator/file v1.2.png".into(),
            raw_query: String::new(),
            ..ok_req.clone()
        };
        assert_eq!(
            sanitize_upstream_origin_target(&ok_space).unwrap(),
            "/api/creator/file%20v1.2.png"
        );

        for bad_target in [
            "//evil.example/steal",
            "http://evil.example/api/creator/x",
            "/api/creator/%2e./secret",
            "/api/creator/.%2e/secret",
            "/api/creator/%2E%2E/secret",
            "/api/creator/%252e./secret",
            "/api/creator/.%252e/secret",
            "/api/creator/..\\secret",
            "/api/creator/%5c..%5csecret",
            "/api/creator/..%5Csecret",
            "/api/creator/%2e/secret",
            "/api/creator/./secret",
            "/api/creator/%ff%2e%2e/secret",
            "/api/creator/%00/secret",
        ] {
            let bad_req = HttpRequest {
                raw_target: bad_target.into(),
                path: bad_target.into(),
                ..ok_req.clone()
            };
            assert!(
                sanitize_upstream_origin_target(&bad_req).is_err(),
                "must reject traversal/smuggling target {bad_target}"
            );
        }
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
