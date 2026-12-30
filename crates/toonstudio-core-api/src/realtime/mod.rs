#![forbid(unsafe_code)]
//! 순수 Rust 실시간 스택 (RFC 6455 WebSocket, Engine.IO v4, Socket.IO v5, WebRTC 시그널 릴레이, TSCR CRDT 브리지).

pub mod acoustic_binding;
pub mod crdt_bridge;
pub mod crdt_node_load;
pub mod crdt_protocol;
pub mod crdt_state;
pub mod gesture_preview;
pub mod hub;
pub mod lock_leases;
pub mod pg17_adapters;
pub(crate) mod pg17_crdt_db_admission;
pub mod pg17_crdt_guards;
pub mod pg17_crdt_raster_guards;
mod pg17_crdt_raster_schema;
mod pg17_crdt_reader_caps;
pub mod pg17_crdt_root_schema;
pub(crate) mod pg17_crdt_scoped_authoring;
mod pg17_crdt_scoped_decode;
mod pg17_crdt_scoped_projection;
pub(crate) mod pg17_crdt_scoped_write;
pub mod pg17_crdt_shared3d_guards;
pub mod pg17_crdt_store;
mod pg17_crdt_store_scoped;
pub mod pg_pubsub;
mod pg_pubsub_bridge;
mod pg_pubsub_preflight;
mod pg_pubsub_room_rpc;
pub mod pg_pubsub_wire;
pub mod project_space;
pub mod room_types;
pub mod screen_share;
pub mod screen_voice;
mod server_crdt;
pub mod signal;
pub mod sink;
pub mod sio;
pub mod tscr_stroke_stream;
pub mod ws;
pub mod ws_strokes_session;
pub mod ws_upgrade;
pub mod yjs_protocol_v1;

#[cfg(test)]
mod pg17_crdt_deletion_ack_tests;
#[cfg(test)]
mod pg17_crdt_guards_tests;
#[cfg(test)]
mod pg17_crdt_raster_guards_tests;
#[cfg(test)]
mod pg17_crdt_scoped_write_tests;
#[cfg(test)]
mod room_crdt_lock_tests;
#[cfg(test)]
mod room_events_tests;
#[cfg(test)]
mod room_events_voice_space_tests;

use std::collections::BTreeSet;
use std::io::Write;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;

use serde_json::json;
use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::studio_strokes_tsh1::StudioStrokeTsh1Service;
use crate::security_middleware::{apply_security_headers, ApiError};
use hub::RealtimeHub;
use sio::transport::{handle_eio_polling_request_with_auth, run_sio_ws_session};
use tscr_stroke_stream::STUDIO_STROKES_WS_PATH;
use ws::handshake::{format_ws_switching_protocols, validate_ws_upgrade_request};
use ws_strokes_session::{run_raw_stroke_ws_session, WsStrokeSessionDeps};

pub const MAX_NATIVE_WS_CONNECTIONS: usize = 512;

#[inline]
fn matches_segment(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub fn is_native_realtime_path(path: &str, config: &ServerConfig) -> bool {
    if matches_segment(path, "/studio-live")
        || matches_segment(path, "/studio-live-collab")
        || path == STUDIO_STROKES_WS_PATH
    {
        return true;
    }
    if matches_segment(path, "/socket.io") {
        return config.use_native_realtime();
    }
    false
}

pub fn is_native_ws_upgrade_request(req: &HttpRequest, config: &ServerConfig) -> bool {
    if !is_native_realtime_path(&req.normalized_lower_path, config) {
        return false;
    }
    ws_upgrade::has_websocket_upgrade_headers(req)
}

pub fn handle_polling_request(hub: &Arc<RealtimeHub>, req: &HttpRequest) -> HttpResponse {
    handle_polling_request_with_auth(hub, req, None)
}

pub fn handle_polling_request_with_auth(
    hub: &Arc<RealtimeHub>,
    req: &HttpRequest,
    verified_session: Option<VerifiedSession>,
) -> HttpResponse {
    if req.normalized_lower_path == STUDIO_STROKES_WS_PATH {
        let mut res = HttpResponse::json(
            426,
            &json!({
                "statusCode": 426,
                "error": "Upgrade Required",
                "message": "WebSocket upgrade is required for stroke stream",
            }),
        );
        res.set_header("Upgrade", "websocket");
        res.set_header("Cache-Control", "no-store, max-age=0");
        return res;
    }
    handle_eio_polling_request_with_auth(hub, req, verified_session)
}

pub(crate) fn is_raw_stroke_websocket(req: &HttpRequest) -> bool {
    req.normalized_lower_path == STUDIO_STROKES_WS_PATH || req.query_first("stream") == Some("tscr")
}

pub struct WsUpgradeContext<'a> {
    pub config: &'a ServerConfig,
    pub request_id: &'a str,
    pub stop: &'a Arc<AtomicBool>,
    pub active_ws: &'a Arc<AtomicUsize>,
    pub creator_state: &'a crate::routes::creator_studio_store::CreatorStudioState,
    pub pg17_stroke_active: bool,
    pub pg_rw: Option<&'a crate::pg_rw::PgRwPool>,
    pub stroke_user: Option<&'a str>,
    pub verified_session: Option<VerifiedSession>,
    pub stroke_tsh1: Option<&'a StudioStrokeTsh1Service>,
    pub realtime_plane: Option<&'a RealtimeDataPlaneState>,
}

pub fn handle_websocket_upgrade(
    hub: &Arc<RealtimeHub>,
    req: &HttpRequest,
    mut stream: TcpStream,
    buffered_tail: &[u8],
    ws_ctx: WsUpgradeContext<'_>,
) {
    let config = ws_ctx.config;
    let request_id = ws_ctx.request_id;
    let stop = ws_ctx.stop;
    let active_ws = ws_ctx.active_ws;
    let allowed = build_effective_ws_origins(req, config);
    let accept = match validate_ws_upgrade_request(req, &allowed) {
        Ok(ok) => ok,
        Err(err) => {
            let api_err = ApiError::new(
                err.status(),
                json!({
                    "statusCode": err.status(),
                    "error": if err.status() == 403 { "Forbidden" } else { "Bad Request" },
                    "message": err.message(),
                    "requestId": request_id,
                }),
            );
            let mut res = HttpResponse::json(api_err.status, &api_err.body);
            apply_security_headers(&mut res, config, request_id);
            let body_bytes = match &res.body {
                crate::http_types::ResponseBody::Bytes(b) => b.as_ref(),
                _ => &[],
            };
            let wire = format!(
                "HTTP/1.1 {} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                res.status,
                crate::http_types::reason_phrase(res.status),
                body_bytes.len()
            );
            let failed = stream
                .write_all(wire.as_bytes())
                .and_then(|_| stream.write_all(body_bytes))
                .is_err();
            crate::http_metrics::finish(
                res.status,
                failed,
                if failed { 0 } else { body_bytes.len() as u64 },
            );
            return;
        }
    };

    let is_raw_tscr_ws = is_raw_stroke_websocket(req);
    let raw_tscr_room = if is_raw_tscr_ws {
        let authorized = req
            .query_first("roomId")
            .or_else(|| req.query_first("workId"))
            .map(str::trim)
            .filter(|room| !room.is_empty() && room.len() <= 160)
            .zip(ws_ctx.stroke_user)
            .filter(|(room, user)| {
                crate::routes::studio_stroke_access::require_access_with_mode(
                    ws_ctx.pg17_stroke_active,
                    ws_ctx.pg_rw,
                    ws_ctx.creator_state,
                    user,
                    room,
                    false,
                )
                .is_ok()
            });
        let Some((room, user)) = authorized else {
            let failed = stream
                .write_all(
                    b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .is_err();
            crate::http_metrics::finish(403, failed, 0);
            return;
        };
        Some((room.to_owned(), user.to_owned()))
    } else {
        None
    };

    if active_ws.fetch_add(1, Ordering::SeqCst) >= MAX_NATIVE_WS_CONNECTIONS {
        active_ws.fetch_sub(1, Ordering::SeqCst);
        let failed = stream.write_all(
            b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        ).is_err();
        crate::http_metrics::finish(503, failed, 0);
        return;
    }

    let upgrade_bytes = format_ws_switching_protocols(&accept.accept_key);
    if stream.write_all(&upgrade_bytes).is_err() || stream.flush().is_err() {
        active_ws.fetch_sub(1, Ordering::SeqCst);
        crate::http_metrics::finish(101, true, 0);
        return;
    }
    crate::http_metrics::finish(101, false, 0);

    if let Some(raw_tscr_room) = raw_tscr_room {
        run_raw_stroke_ws_session(
            hub,
            stream,
            buffered_tail,
            stop,
            Arc::clone(active_ws),
            WsStrokeSessionDeps {
                creator_state: ws_ctx.creator_state,
                pg17_stroke_active: ws_ctx.pg17_stroke_active,
                pg_rw: ws_ctx.pg_rw,
                raw_tscr_room,
                verified_session: ws_ctx.verified_session,
                stroke_tsh1: ws_ctx.stroke_tsh1,
                realtime_plane: ws_ctx.realtime_plane,
            },
        );
        return;
    }

    let is_eio = req.query.contains_key("EIO")
        || matches_segment(&req.normalized_lower_path, "/socket.io")
        || req.query_first("transport") == Some("websocket");
    let default_nsp = if matches_segment(&req.normalized_lower_path, "/studio-live-collab") {
        "/studio-live-collab"
    } else if matches_segment(&req.normalized_lower_path, "/studio-live") {
        "/studio-live"
    } else {
        "/"
    };

    run_sio_ws_session(
        hub,
        stream,
        buffered_tail,
        is_eio,
        default_nsp,
        stop,
        Arc::clone(active_ws),
        ws_ctx.verified_session,
    );
}

fn build_effective_ws_origins(req: &HttpRequest, config: &ServerConfig) -> BTreeSet<String> {
    let mut allowed = config.cors_allowed_origins.clone();
    if !config.is_production() {
        if let Some(host) = req
            .single_header("host")
            .map(str::trim)
            .filter(|h| !h.is_empty())
        {
            let lower = host.to_ascii_lowercase();
            allowed.insert(format!("http://{lower}"));
            allowed.insert(format!("https://{lower}"));
        }
    }
    allowed
}
