#![forbid(unsafe_code)]
//! Wave B/C 미이관 경로용 Strangler Fig HTTP/WebSocket 프록시 및 명시적 `501 NOT_MIGRATED_YET` 응답기.

use crate::http_types::write_pair;
use bytes::{Bytes, BytesMut};
use serde_json::json;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub(crate) const MAX_WS_TUNNELS: usize = 256;

use super::strangler_proxy_upstream::{
    read_upstream_body, read_upstream_head, UpstreamOrigin, UpstreamStream, MAX_HTTP_HEAD_BYTES,
    MAX_WS_HEAD_BYTES,
};
use crate::config::ServerConfig;
use crate::http_types::{reason_phrase, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{
    apply_cors_headers, format_exception_response, ApiError, RequestContext,
};

const STRANGLER_PREFIXES: &[(&str, &str)] = &[];

// These native domains are still upstream-owned in hybrid Postgres mode.
// Match before the broad /api/admin and /api/creator legacy prefixes.
pub const NATIVE_LEDGER_PREFIXES: &[(&str, &str)] = &[
    ("/socket.io", "studio-live"),
    ("/api/studio/projects", "studio-project-persistence"),
    ("/api/studio/shared-projects", "studio-project-persistence"),
    (
        "/api/admin/chunked-uploads/purge-expired",
        "studio-chunked-upload",
    ),
    ("/api/admin/corporate-billing", "corporate-billing"),
    ("/api/admin/corporate-quotations", "corporate-quotation"),
    ("/api/admin/support", "customer-support"),
    ("/api/admin/production-changes", "admin-production-changes"),
    ("/api/admin/workspaces/toonstudio", "admin-workspace"),
    ("/api/admin/membership/operations", "membership-operations"),
    ("/api/membership/operations", "membership-operations"),
    ("/api/admin/membership", "membership-wallet"),
    ("/api/membership", "membership-wallet"),
    ("/api/admin/education", "education"),
    ("/api/education", "education"),
    ("/api/integrations", "integration-platform"),
    ("/api/creator-intelligence", "creator-intelligence"),
    ("/api/collaborations/rooms", "meeting"),
    ("/api/collaborations/career-confirmations", "recruitment"),
    ("/api/collaborations/career", "recruitment"),
    ("/api/collaborations/teams", "recruitment"),
    ("/api/collaborations", "collaboration"),
    ("/api/corporate-billing", "corporate-billing"),
    ("/api/corporate-quotation", "corporate-quotation"),
    ("/api/customer-support", "customer-support"),
    ("/api/support", "customer-support"),
    ("/api/messages", "messaging"),
    ("/api/webhooks", "webhooks"),
    ("/api/fortune", "fortune"),
    ("/api/personal-cloud", "personal-cloud"),
    ("/api/studio-realtime", "studio-realtime-ticket"),
    ("/api/studio/space/access", "studio-virtual-space-access"),
    (
        "/api/studio/space/decoration",
        "studio-virtual-space-decoration",
    ),
    (
        "/api/studio/space/furniture",
        "studio-virtual-space-decoration",
    ),
    ("/api/admin/supporter-payments", "supporter-payment"),
    ("/api/supporter-payments", "supporter-payment"),
    ("/api/team-subscriptions", "team-subscription-billing"),
    (
        "/api/admin/marketplace/settlements",
        "marketplace-settlement",
    ),
    ("/api/marketplace/settlements", "marketplace-settlement"),
    ("/api/admin/incident-status", "incident-alerts"),
    ("/api/admin/incident-monitor", "incident-alerts"),
    ("/api/admin/incidents", "incident-alerts"),
    ("/api/ip-governance", "ip-governance"),
    ("/api/admin/business-plan", "business-plan"),
    ("/api/admin/creator-ecosystem", "creator-ecosystem"),
    ("/api/creator-ecosystem", "creator-ecosystem"),
    ("/api/studio/space/bookings", "studio-virtual-space-booking"),
    ("/api/studio/space/waitlist", "studio-virtual-space-booking"),
    (
        "/api/studio/space/gallery-likes",
        "studio-virtual-space-booking",
    ),
    ("/api/admin/quality/nestjs", "admin-nestjs-quality"),
    ("/api/admin/final-submission", "submission-review"),
    ("/api/admin/creator-support", "creator-support"),
    ("/api/community/participation", "community-participation"),
    ("/api/admin/community-participation", "community-participation"),
    ("/api/admin/trash/purge-expired", "studio-team-trash"),
    ("/api/creator/trash", "studio-team-trash"),
    ("/api/creator-support", "creator-support"),
    ("/api/promotions", "promotion"),
    ("/api/studio-ecosystem", "studio-ecosystem"),
    ("/api/creator/marketplace", "creator-marketplace"),
    ("/api/creator-marketplace", "creator-marketplace"),
];

pub const POSTGRES_OWNED_PREFIXES: &[(&str, &str)] = &[
    ("/api/auth/sso", "organization-sso"),
    ("/api/auth/oauth", "auth-oauth"),
    ("/api/auth/email/verification", "auth-email-verification"),
    ("/api/auth/password", "auth-password"),
    ("/api/auth/account-merge", "auth-account-merge"),
    ("/api/auth", "auth"),
    ("/api/commerce", "commerce"),
    ("/api/admin/commerce", "commerce"),
    ("/api/kmas", "catalog-kmas"),
    ("/api/creator/uploads", "studio-chunked-upload"),
    ("/api/creator/analytics", "creator-analytics"),
    ("/api/creator", "creator"),
    ("/api/config", "catalog-config"),
    ("/api/studio-project-library", "studio-project-library"),
    ("/api/studio-project-graph", "studio-project-graph"),
    ("/api/studio-ai", "studio-ai"),
    ("/api/studio/ai", "studio-ai"),
    ("/api/analytics/traffic", "traffic-analytics"),
    ("/api/og", "og"),
    ("/api/me", "me"),
    ("/api/feedback", "feedback"),
    ("/api/business", "business-inquiry"),
    ("/api/admin/business-inquiries", "business-inquiry"),
];

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(super) fn is_org_sso(path: &str) -> bool {
    let collapsed = super::native_dispatch::collapsed_lower_path(path);
    collapsed
        .strip_prefix("/api/production/organizations/")
        .and_then(|p| p.split_once('/'))
        .is_some_and(|(id, rest)| !id.is_empty() && matches_prefix(rest, "sso"))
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
    if rust_db_authoritative && STRANGLER_PREFIXES.is_empty() {
        return None;
    }
    if super::education::is_education_lti_path(path) {
        return (!rust_db_authoritative).then_some("education-lti");
    }
    // Operation policy is a separate domain: production_collaboration deliberately
    // excludes it. Keep the existing PostgreSQL-backed Nest authority in mixed mode.
    // Match exact controller routes, not arbitrary /api/production/* subpaths.
    if matches!(
        path.trim_end_matches('/'),
        "/api/production/operation-policy"
            | "/api/admin/production/operation-policy"
            | "/api/admin/production/operation-policy/preview"
            | "/api/admin/production/operation-policy/apply"
    ) {
        return (!rust_db_authoritative).then_some("operation-policy");
    }
    if super::production_collaboration::matches_path(path) {
        return (!rust_db_authoritative).then_some("production-collaboration");
    }
    if let Some((_, module)) = NATIVE_LEDGER_PREFIXES
        .iter()
        .find(|(prefix, _)| matches_prefix(path, prefix))
    {
        return (!rust_db_authoritative).then_some(*module);
    }
    if super::community::matches_path(path) {
        return (!rust_db_authoritative).then_some("community");
    }
    if super::admin_console::matches_path(path) {
        return (!rust_db_authoritative).then_some("admin");
    }
    if let Some((id, action)) = path
        .strip_prefix("/api/creator/works/")
        .and_then(|p| p.split_once('/'))
    {
        if !id.is_empty() && matches!(action, "trash" | "restore" | "permanent") {
            return (!rust_db_authoritative).then_some("studio-team-trash");
        }
    }
    if let Some((org_id, sub)) = path
        .strip_prefix("/api/organizations/")
        .and_then(|p| p.split_once('/'))
    {
        if !org_id.is_empty() {
            match sub.split('/').next()? {
                "quotations" => return (!rust_db_authoritative).then_some("corporate-quotation"),
                "corporate-billing" | "tax-invoices" | "corporate-payments" => {
                    return (!rust_db_authoritative).then_some("corporate-billing")
                }
                _ => {}
            }
        }
    }
    if is_org_sso(path) {
        return (!rust_db_authoritative).then_some("organization-sso");
    }
    if is_title_reviews_subpath(path) {
        return (!rust_db_authoritative).then_some("catalog-reviews");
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

pub fn identify_remaining_module_for_config(
    path: &str,
    rust_db_authoritative: bool,
    config: &ServerConfig,
) -> Option<&'static str> {
    let module = identify_remaining_module_with_mode(path, rust_db_authoritative)?;
    let flag_domain = match module {
        "auth-oauth" | "auth-email-verification" | "auth-password" | "auth-account-merge" => "auth",
        "webhooks" if super::oauth_unlink_webhooks::matches_path(path) => "auth",
        other => other,
    };
    (!config.is_pg17_domain_enabled(flag_domain)).then_some(module)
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
        identify_remaining_module_for_config(&req.normalized_lower_path, rust_db_authoritative, config)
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

    crate::http_metrics::lane("nest");
    let _upstream = crate::http_metrics::stage("upstream");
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

    let mut out = Vec::with_capacity(256 + req.headers.len() * 48);
    out.extend_from_slice(req.method.as_str().as_bytes());
    out.push(b' ');
    out.extend_from_slice(target.as_bytes());
    out.extend_from_slice(b" HTTP/1.1\r\nHost: ");
    out.extend_from_slice(origin.host_header.as_bytes());
    out.extend_from_slice(b"\r\nConnection: close\r\n");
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
        out.extend_from_slice(k.as_bytes());
        out.extend_from_slice(b": ");
        out.extend_from_slice(v.as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(b"X-Request-Id: ");
    out.extend_from_slice(ctx.request_id.as_bytes());
    out.extend_from_slice(b"\r\n");
    if !req.body.is_empty()
        || matches!(
            req.method,
            HttpMethod::Post | HttpMethod::Put | HttpMethod::Patch
        )
    {
        let mut lbuf = itoa::Buffer::new();
        out.extend_from_slice(b"Content-Length: ");
        out.extend_from_slice(lbuf.format(req.body.len()).as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(b"\r\n");
    write_pair(&mut stream, &out, &req.body)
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
        headers: head
            .headers
            .into_iter()
            .map(|(k, v)| (k.into(), v.into()))
            .collect(),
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
    client_stream: TcpStream,
    buffered_tail: &[u8],
    config: &ServerConfig,
    ctx: &RequestContext,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
) {
    handle_websocket_upgrade_inner(
        req,
        client_stream,
        buffered_tail,
        config,
        ctx,
        stop,
        active_ws,
        None,
    );
}

pub(crate) fn handle_websocket_upgrade_with_slot(
    req: &HttpRequest,
    client_stream: TcpStream,
    buffered_tail: &[u8],
    config: &ServerConfig,
    ctx: &RequestContext,
    stop: &Arc<AtomicBool>,
    slot: crate::http_server::WsSlotGuard,
) {
    let active_ws = slot.counter();
    handle_websocket_upgrade_inner(
        req,
        client_stream,
        buffered_tail,
        config,
        ctx,
        stop,
        &active_ws,
        Some(slot),
    );
}

#[allow(clippy::too_many_arguments)]
fn handle_websocket_upgrade_inner(
    req: &HttpRequest,
    mut client_stream: TcpStream,
    buffered_tail: &[u8],
    config: &ServerConfig,
    ctx: &RequestContext,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
    pre_reserved_slot: Option<crate::http_server::WsSlotGuard>,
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
    if pre_reserved_slot.is_none() && active_ws.load(Ordering::SeqCst) >= MAX_WS_TUNNELS {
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
    crate::http_metrics::lane("nest_ws");
    let mut upstream = match origin.connect_tcp(Duration::from_secs(10)) {
        Ok(s) => s,
        Err(err) => {
            write_ws_api_error(&mut client_stream, req, err, ctx, config);
            return;
        }
    };

    let mut upgrade_wire = Vec::with_capacity(256 + req.headers.len() * 48);
    upgrade_wire.extend_from_slice(b"GET ");
    upgrade_wire.extend_from_slice(target.as_bytes());
    upgrade_wire.extend_from_slice(b" HTTP/1.1\r\nHost: ");
    upgrade_wire.extend_from_slice(origin.host_header.as_bytes());
    upgrade_wire.extend_from_slice(b"\r\n");
    for (k, v) in &req.headers {
        if matches!(k.as_str(), "host" | "x-request-id") || has_crlf_or_nul(k) || has_crlf_or_nul(v)
        {
            continue;
        }
        upgrade_wire.extend_from_slice(k.as_bytes());
        upgrade_wire.extend_from_slice(b": ");
        upgrade_wire.extend_from_slice(v.as_bytes());
        upgrade_wire.extend_from_slice(b"\r\n");
    }
    upgrade_wire.extend_from_slice(b"X-Request-Id: ");
    upgrade_wire.extend_from_slice(ctx.request_id.as_bytes());
    upgrade_wire.extend_from_slice(b"\r\n\r\n");
    if write_pair(&mut upstream, &upgrade_wire, buffered_tail).is_err() {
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
            headers: head
                .headers
                .into_iter()
                .map(|(k, v)| (k.into(), v.into()))
                .collect(),
            body: ResponseBody::Bytes(body),
        };
        write_ws_http_response(&mut client_stream, res);
        return;
    }
    if client_stream.write_all(&head.raw_head).is_err()
        || (!buf.is_empty() && client_stream.write_all(&buf).is_err())
        || client_stream.flush().is_err()
    {
        crate::http_metrics::finish(101, true, 0);
        return;
    }
    crate::http_metrics::finish(101, false, 0);

    let _ = client_stream.set_write_timeout(None);
    let _ = upstream.set_write_timeout(None);
    let stop_clone = Arc::clone(stop);
    let slot_guard = match pre_reserved_slot {
        Some(slot) => slot,
        None => match crate::http_server::try_acquire_ws_slot(active_ws, MAX_WS_TUNNELS) {
            Some(slot) => slot,
            None => {
                let err = ApiError::new(
                    503,
                    json!({ "code": "WS_TUNNEL_LIMIT_REACHED", "retryable": true }),
                );
                write_ws_api_error(&mut client_stream, req, err, ctx, config);
                return;
            }
        },
    };
    let _ = std::thread::Builder::new()
        .name("ws-tunnel".into())
        .spawn(move || {
            let _guard = slot_guard;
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
        });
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
        ResponseBody::SseFrames(_) | ResponseBody::SseChannel(_, _) => Bytes::new(),
    };
    let mut ibuf = itoa::Buffer::new();
    let mut lbuf = itoa::Buffer::new();
    let mut wire = Vec::with_capacity(256 + res.headers.len() * 48);
    wire.extend_from_slice(b"HTTP/1.1 ");
    wire.extend_from_slice(ibuf.format(res.status).as_bytes());
    wire.push(b' ');
    wire.extend_from_slice(reason.as_bytes());
    wire.extend_from_slice(b"\r\n");
    for (k, v) in &res.headers {
        if !k.eq_ignore_ascii_case("content-length")
            && !k.eq_ignore_ascii_case("connection")
            && !has_crlf_or_nul(k)
            && !has_crlf_or_nul(v)
        {
            wire.extend_from_slice(k.as_bytes());
            wire.extend_from_slice(b": ");
            wire.extend_from_slice(v.as_bytes());
            wire.extend_from_slice(b"\r\n");
        }
    }
    wire.extend_from_slice(b"Content-Length: ");
    wire.extend_from_slice(lbuf.format(bytes.len()).as_bytes());
    wire.extend_from_slice(b"\r\nConnection: close\r\n\r\n");
    let failed = write_pair(stream, &wire, &bytes)
        .and_then(|_| stream.flush())
        .is_err();
    crate::http_metrics::finish(
        res.status,
        failed,
        if failed { 0 } else { bytes.len() as u64 },
    );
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
mod tests;
