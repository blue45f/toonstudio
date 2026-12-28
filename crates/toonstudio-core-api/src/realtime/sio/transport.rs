#![forbid(unsafe_code)]
//! WebSocket(RFC 6455) 및 Engine.IO v4 HTTP 폴링 트랜스포트 루프.

use std::collections::VecDeque;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::aes_gcm::VerifiedSession;
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::realtime::crdt_bridge::{decode_tscr_envelope, unwrap_tscr_stroke_wire};
use crate::realtime::sio::eio::{
    EioOpenHandshake, EioPacket, EIO_MAX_PAYLOAD_BYTES, EIO_PING_INTERVAL_MS, EIO_PING_TIMEOUT_MS,
};
use crate::realtime::sio::packet::{extract_placeholders_len, SioPacket};
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::realtime::ws::frame::{
    encode_close_payload, write_server_frame, BufferedWsReader, OpCode, WsCodecError, WsMessage,
};
use crate::realtime::ws::handshake::base64_std_decode;
use crate::routes::studio_strokes_tsh1::StudioStrokeTsh1Service;

#[derive(Default)]
pub struct WsStrokeSessionDeps<'a> {
    pub creator_state: Option<&'a crate::routes::creator_studio_store::CreatorStudioState>,
    pub pg17_stroke_active: bool,
    pub pg_rw: Option<&'a crate::pg_rw::PgRwPool>,
    pub raw_tscr_room: Option<(String, String)>,
    pub verified_session: Option<VerifiedSession>,
    pub stroke_tsh1: Option<&'a StudioStrokeTsh1Service>,
    pub realtime_plane: Option<&'a RealtimeDataPlaneState>,
}

struct ActiveWsGuard {
    counter: Arc<AtomicUsize>,
}

impl Drop for ActiveWsGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::SeqCst);
    }
}

struct PendingBinaryPacket {
    packet: SioPacket,
    expected_binaries: usize,
    buffers: Vec<Vec<u8>>,
}

pub fn run_websocket_session(
    hub: &Arc<RealtimeHub>,
    stream: TcpStream,
    buffered_tail: &[u8],
    is_eio: bool,
    default_nsp: &str,
    stop: &Arc<AtomicBool>,
    active_ws: Arc<AtomicUsize>,
) {
    run_websocket_session_with_strokes(
        hub,
        stream,
        buffered_tail,
        is_eio,
        default_nsp,
        stop,
        active_ws,
        WsStrokeSessionDeps::default(),
    );
}

#[allow(clippy::too_many_arguments)]
pub fn run_websocket_session_with_strokes(
    hub: &Arc<RealtimeHub>,
    stream: TcpStream,
    buffered_tail: &[u8],
    is_eio: bool,
    default_nsp: &str,
    stop: &Arc<AtomicBool>,
    active_ws: Arc<AtomicUsize>,
    stroke_deps: WsStrokeSessionDeps<'_>,
) {
    let _ws_guard = ActiveWsGuard { counter: active_ws };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    let Ok(read_stream) = stream.try_clone() else {
        return;
    };
    let writer_mtx = Arc::new(Mutex::new(stream));
    let mut reader = BufferedWsReader::new(read_stream, buffered_tail, true);
    let eio_sid = format!("eio_{}", random_uuid_v4());
    let ws_sink = ClientSink::WebSocket(Arc::clone(&writer_mtx));
    hub.open_eio_session_with_auth(
        &eio_sid,
        ws_sink.clone(),
        stroke_deps.verified_session.clone(),
    );

    let cached_raw_tscr_room = stroke_deps.raw_tscr_room.clone();
    if let Some((ref room_id, ref actor_id)) = cached_raw_tscr_room {
        hub.stroke_stream
            .register_raw_ws_subscriber(&eio_sid, room_id, actor_id, ws_sink);
        if send_ws_text(&writer_mtx, "tscr:receipts-v1").is_err() {
            hub.stroke_stream.unregister_raw_ws_subscriber(&eio_sid);
            hub.close_eio_session(&eio_sid);
            return;
        }
        if send_ws_text(&writer_mtx, "tssp:v1").is_err() {
            hub.stroke_stream.unregister_raw_ws_subscriber(&eio_sid);
            hub.close_eio_session(&eio_sid);
            return;
        }
    }

    if is_eio {
        let open = EioPacket::Open(EioOpenHandshake {
            sid: eio_sid.clone(),
            upgrades: vec![],
            ping_interval: EIO_PING_INTERVAL_MS,
            ping_timeout: EIO_PING_TIMEOUT_MS,
            max_payload: EIO_MAX_PAYLOAD_BYTES,
        })
        .encode_text();
        if send_ws_text(&writer_mtx, &open).is_err() {
            hub.stroke_stream.unregister_raw_ws_subscriber(&eio_sid);
            hub.close_eio_session(&eio_sid);
            return;
        }
    }

    let mut pending_bin: Option<PendingBinaryPacket> = None;
    while !stop.load(Ordering::SeqCst) {
        match reader.read_message() {
            Ok(WsMessage::Text(text)) => {
                if !handle_ws_text_frame(
                    hub,
                    &eio_sid,
                    is_eio,
                    default_nsp,
                    &writer_mtx,
                    &text,
                    &mut pending_bin,
                ) {
                    break;
                }
            }
            Ok(WsMessage::Binary(bytes)) => {
                if let Some(mut pending) = pending_bin.take() {
                    pending.buffers.push(bytes);
                    if pending.buffers.len() >= pending.expected_binaries {
                        hub.handle_sio_packet(&eio_sid, pending.packet, &pending.buffers);
                    } else {
                        pending_bin = Some(pending);
                    }
                } else if let Some((ref work_id, ref actor_id)) = cached_raw_tscr_room {
                    if bytes.len() >= 4 && &bytes[0..4] == b"TSSP" {
                        if is_valid_tssp_spatial_pose(&bytes) {
                            if let Some(state) = stroke_deps.creator_state {
                                if crate::routes::studio_stroke_access::require_access_with_mode(
                                    stroke_deps.pg17_stroke_active,
                                    stroke_deps.pg_rw,
                                    state,
                                    actor_id,
                                    work_id,
                                    false,
                                )
                                .is_ok()
                                {
                                    hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                                        work_id,
                                        &bytes,
                                        Some(&eio_sid),
                                        stroke_deps.pg17_stroke_active,
                                        stroke_deps.pg_rw,
                                        state,
                                    );
                                }
                            }
                        }
                        continue;
                    }
                    let stored = if let (Some(state), Some(svc), Ok(inner_wire)) = (
                        stroke_deps.creator_state,
                        stroke_deps.stroke_tsh1,
                        unwrap_tscr_stroke_wire(&bytes),
                    ) {
                        if crate::routes::studio_stroke_access::require_access_with_mode(
                            stroke_deps.pg17_stroke_active,
                            stroke_deps.pg_rw,
                            state,
                            actor_id,
                            work_id,
                            true,
                        )
                        .is_ok()
                            && svc
                                .ingest_raw_binary_wire(
                                    work_id,
                                    "default-canvas-domain",
                                    &inner_wire,
                                    stroke_deps.realtime_plane,
                                )
                                .is_ok()
                        {
                            hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                                work_id,
                                &bytes,
                                Some(&eio_sid),
                                stroke_deps.pg17_stroke_active,
                                stroke_deps.pg_rw,
                                state,
                            );
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if send_ws_text(
                        &writer_mtx,
                        if stored { "tscr:stored" } else { "tscr:retry" },
                    )
                    .is_err()
                    {
                        break;
                    }
                } else if decode_tscr_envelope(&bytes).is_ok() {
                    let _ = send_ws_binary(&writer_mtx, &bytes);
                }
            }
            Ok(WsMessage::Ping(payload)) => {
                if send_ws_pong(&writer_mtx, &payload).is_err() {
                    break;
                }
            }
            Ok(WsMessage::Pong(_)) => {}
            Ok(WsMessage::Close(_)) => {
                let close_bytes = encode_close_payload(1000, "normal");
                if let Ok(mut w) = writer_mtx.lock() {
                    let _ = write_server_frame(&mut *w, OpCode::Close, &close_bytes);
                }
                break;
            }
            Err(WsCodecError::Io(ref io_err))
                if matches!(
                    io_err.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => break,
        }
    }

    hub.stroke_stream.unregister_raw_ws_subscriber(&eio_sid);
    hub.close_eio_session(&eio_sid);
}

fn handle_ws_text_frame(
    hub: &Arc<RealtimeHub>,
    eio_sid: &str,
    is_eio: bool,
    default_nsp: &str,
    writer_mtx: &Arc<Mutex<TcpStream>>,
    text: &str,
    pending_bin: &mut Option<PendingBinaryPacket>,
) -> bool {
    if is_eio {
        match EioPacket::decode_text(text) {
            Ok(EioPacket::Ping(probe)) => {
                let pong = EioPacket::Pong(probe).encode_text();
                return send_ws_text(writer_mtx, &pong).is_ok();
            }
            Ok(EioPacket::Pong(_)) | Ok(EioPacket::Upgrade) | Ok(EioPacket::Noop) => return true,
            Ok(EioPacket::Close) => return false,
            Ok(EioPacket::Message(sio_raw)) => {
                dispatch_sio_text_payload(hub, eio_sid, &sio_raw, pending_bin);
                return true;
            }
            _ => {}
        }
    }
    if text.starts_with(|c: char| ('0'..='6').contains(&c)) {
        dispatch_sio_text_payload(hub, eio_sid, text, pending_bin);
        return true;
    }
    if text == "ping" {
        return send_ws_text(writer_mtx, "pong").is_ok();
    }
    let _ = default_nsp;
    send_ws_text(writer_mtx, text).is_ok()
}

fn dispatch_sio_text_payload(
    hub: &Arc<RealtimeHub>,
    eio_sid: &str,
    sio_raw: &str,
    pending_bin: &mut Option<PendingBinaryPacket>,
) {
    let Ok(pkt) = SioPacket::decode(sio_raw) else {
        return;
    };
    if pkt.kind.has_attachments() && pkt.attachments > 0 {
        let placeholder_count = pkt
            .data
            .as_ref()
            .map(extract_placeholders_len)
            .unwrap_or(0)
            .max(pkt.attachments);
        *pending_bin = Some(PendingBinaryPacket {
            packet: pkt,
            expected_binaries: placeholder_count,
            buffers: Vec::with_capacity(placeholder_count),
        });
        return;
    }
    hub.handle_sio_packet(eio_sid, pkt, &[]);
}

pub fn handle_eio_polling_request(hub: &Arc<RealtimeHub>, req: &HttpRequest) -> HttpResponse {
    handle_eio_polling_request_with_auth(hub, req, None)
}

pub fn handle_eio_polling_request_with_auth(
    hub: &Arc<RealtimeHub>,
    req: &HttpRequest,
    verified_session: Option<VerifiedSession>,
) -> HttpResponse {
    if req.query_first("transport") != Some("polling") {
        let mut res = HttpResponse::json(
            400,
            &serde_json::json!({ "code": 0, "message": "Transport unknown" }),
        );
        res.set_header("Cache-Control", "no-store, max-age=0");
        return res;
    }
    if req.query_first("EIO").is_some_and(|v| v != "4") {
        let mut res = HttpResponse::json(
            400,
            &serde_json::json!({ "code": 5, "message": "Unsupported protocol version" }),
        );
        res.set_header("Cache-Control", "no-store, max-age=0");
        return res;
    }
    let sid = req
        .query_first("sid")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    match (&req.method, sid) {
        (HttpMethod::Get, None) => {
            let eio_sid = format!("eio_{}", random_uuid_v4());
            let sink = ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new())));
            hub.open_eio_session_with_auth(&eio_sid, sink, verified_session);
            let body = EioPacket::Open(EioOpenHandshake {
                sid: eio_sid,
                upgrades: vec!["websocket".into()],
                ping_interval: EIO_PING_INTERVAL_MS,
                ping_timeout: EIO_PING_TIMEOUT_MS,
                max_payload: EIO_MAX_PAYLOAD_BYTES,
            })
            .encode_text();
            text_plain_response(200, &body)
        }
        (HttpMethod::Get, Some(eio_sid)) => match hub.drain_polling_payload(eio_sid) {
            Some(payload) => text_plain_response(200, &payload),
            None => text_plain_response(400, r#"{"code":1,"message":"Session ID unknown"}"#),
        },
        (HttpMethod::Post, Some(eio_sid)) => {
            let raw_body = std::str::from_utf8(&req.body).unwrap_or("");
            let mut pending: Option<PendingBinaryPacket> = None;
            for part in raw_body.split('\x1e') {
                if part.is_empty() {
                    continue;
                }
                if let Some(b64) = part.strip_prefix('b') {
                    if let Some(bytes) = base64_std_decode(b64) {
                        if let Some(mut p) = pending.take() {
                            p.buffers.push(bytes);
                            if p.buffers.len() >= p.expected_binaries {
                                hub.handle_sio_packet(eio_sid, p.packet, &p.buffers);
                            } else {
                                pending = Some(p);
                            }
                        }
                    }
                    continue;
                }
                if let Ok(EioPacket::Message(sio_raw)) = EioPacket::decode_text(part) {
                    dispatch_sio_text_payload(hub, eio_sid, &sio_raw, &mut pending);
                } else if let Ok(EioPacket::Close) = EioPacket::decode_text(part) {
                    hub.close_eio_session(eio_sid);
                }
            }
            text_plain_response(200, "ok")
        }
        _ => text_plain_response(400, r#"{"code":0,"message":"Transport unknown"}"#),
    }
}

fn text_plain_response(status: u16, body: &str) -> HttpResponse {
    let mut headers = Vec::with_capacity(14);
    headers.push((
        std::borrow::Cow::Borrowed("Content-Type"),
        std::borrow::Cow::Borrowed("text/plain; charset=UTF-8"),
    ));
    let mut res = HttpResponse {
        status,
        headers,
        body: ResponseBody::Bytes(bytes::Bytes::copy_from_slice(body.as_bytes())),
    };
    res.set_static_header("Cache-Control", "no-store, max-age=0");
    res
}

fn send_ws_text(writer_mtx: &Arc<Mutex<TcpStream>>, text: &str) -> std::io::Result<()> {
    let Ok(mut w) = writer_mtx.lock() else {
        return Err(std::io::Error::other("writer mutex poisoned"));
    };
    write_server_frame(&mut *w, OpCode::Text, text.as_bytes())
}

fn send_ws_binary(writer_mtx: &Arc<Mutex<TcpStream>>, payload: &[u8]) -> std::io::Result<()> {
    let Ok(mut w) = writer_mtx.lock() else {
        return Err(std::io::Error::other("writer mutex poisoned"));
    };
    write_server_frame(&mut *w, OpCode::Binary, payload)
}

fn send_ws_pong(writer_mtx: &Arc<Mutex<TcpStream>>, payload: &[u8]) -> std::io::Result<()> {
    let Ok(mut w) = writer_mtx.lock() else {
        return Err(std::io::Error::other("writer mutex poisoned"));
    };
    write_server_frame(&mut *w, OpCode::Pong, payload)
}

const TSSP_FRAME_BYTES: usize = 36;

fn crc16_ccitt_false(head: &[u8], tail: &[u8]) -> u16 {
    let mut crc: u16 = 0xffff;
    for &byte in head.iter().chain(tail.iter()) {
        crc ^= u16::from(byte) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

pub(crate) fn is_valid_tssp_spatial_pose(bytes: &[u8]) -> bool {
    if bytes.len() != TSSP_FRAME_BYTES || &bytes[0..4] != b"TSSP" {
        return false;
    }
    if bytes[4] > 2 || (bytes[5] & 0xfc) != 0 {
        return false;
    }
    let expected = u16::from_be_bytes([bytes[6], bytes[7]]);
    crc16_ccitt_false(&bytes[0..6], &bytes[8..TSSP_FRAME_BYTES]) == expected
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_tssp(kind: u8, flags: u8) -> [u8; TSSP_FRAME_BYTES] {
        let mut buf = [0u8; TSSP_FRAME_BYTES];
        buf[0..4].copy_from_slice(b"TSSP");
        buf[4] = kind;
        buf[5] = flags;
        buf[8..12].copy_from_slice(&42u32.to_be_bytes());
        buf[12..16].copy_from_slice(&7u32.to_be_bytes());
        buf[16..20].copy_from_slice(&1.5f32.to_be_bytes());
        buf[20..24].copy_from_slice(&(-2.25f32).to_be_bytes());
        buf[24..28].copy_from_slice(&3.0f32.to_be_bytes());
        buf[34..36].copy_from_slice(&4500u16.to_be_bytes());
        let crc = crc16_ccitt_false(&buf[0..6], &buf[8..TSSP_FRAME_BYTES]);
        buf[6..8].copy_from_slice(&crc.to_be_bytes());
        buf
    }

    #[test]
    fn tssp_crc16_validation_accepts_valid_and_rejects_tampered_frames() {
        assert_eq!(crc16_ccitt_false(b"123456", b"789"), 0x29b1);
        for kind in 0..=2u8 {
            for flags in 0..=3u8 {
                let valid = build_tssp(kind, flags);
                assert!(is_valid_tssp_spatial_pose(&valid));
            }
        }
        let mut tampered_payload = build_tssp(1, 2);
        tampered_payload[18] ^= 0x01;
        assert!(!is_valid_tssp_spatial_pose(&tampered_payload));

        let mut tampered_crc = build_tssp(0, 0);
        tampered_crc[7] ^= 0x80;
        assert!(!is_valid_tssp_spatial_pose(&tampered_crc));

        let invalid_kind = build_tssp(3, 0);
        assert!(!is_valid_tssp_spatial_pose(&invalid_kind));

        let invalid_flags = build_tssp(0, 0x04);
        assert!(!is_valid_tssp_spatial_pose(&invalid_flags));

        let valid = build_tssp(0, 1);
        assert!(!is_valid_tssp_spatial_pose(&valid[..35]));
        let mut too_long = valid.to_vec();
        too_long.push(0);
        assert!(!is_valid_tssp_spatial_pose(&too_long));
    }

    fn polling_req(target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) =
            crate::http_types::parse_request_target(target);
        HttpRequest {
            method: HttpMethod::Get,
            raw_target: target.to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: bytes::Bytes::new(),
        }
    }

    #[test]
    fn eio_polling_rejects_unknown_transport_and_unsupported_protocol_before_session() {
        let hub = Arc::new(RealtimeHub::new());
        let bare = handle_eio_polling_request(&hub, &polling_req("/socket.io/"));
        assert_eq!(bare.status, 400);
        assert!(bare
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "no-store, max-age=0"));
        let ResponseBody::Bytes(ref bare_bytes) = bare.body else {
            panic!("expected bytes");
        };
        let bare_json: serde_json::Value = serde_json::from_slice(bare_bytes).unwrap();
        assert_eq!(bare_json["code"], serde_json::json!(0));
        assert_eq!(bare_json["message"], serde_json::json!("Transport unknown"));

        let bad_eio =
            handle_eio_polling_request(&hub, &polling_req("/socket.io/?EIO=3&transport=polling"));
        assert_eq!(bad_eio.status, 400);
        assert!(bad_eio
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "no-store, max-age=0"));
        let ResponseBody::Bytes(ref eio_bytes) = bad_eio.body else {
            panic!("expected bytes");
        };
        let eio_json: serde_json::Value = serde_json::from_slice(eio_bytes).unwrap();
        assert_eq!(eio_json["code"], serde_json::json!(5));
        assert_eq!(
            eio_json["message"],
            serde_json::json!("Unsupported protocol version")
        );

        let ok =
            handle_eio_polling_request(&hub, &polling_req("/socket.io/?EIO=4&transport=polling"));
        assert_eq!(ok.status, 200);
    }
}
