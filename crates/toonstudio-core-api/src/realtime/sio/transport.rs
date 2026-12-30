#![forbid(unsafe_code)]
//! Engine.IO v4 / Socket.IO v5 WebSocket 및 HTTP 폴링 트랜스포트 루프.

use std::collections::VecDeque;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::aes_gcm::VerifiedSession;
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::realtime::crdt_bridge::decode_tscr_envelope;
use crate::realtime::hub::RealtimeHub;
use crate::realtime::sink::ClientSink;
use crate::realtime::sio::eio::{
    EioOpenHandshake, EioPacket, EIO_MAX_PAYLOAD_BYTES, EIO_PING_INTERVAL_MS, EIO_PING_TIMEOUT_MS,
};
use crate::realtime::sio::packet::{extract_placeholders_len, SioPacket};
use crate::realtime::ws::frame::{
    encode_close_payload, write_server_frame, BufferedWsReader, OpCode, WsCodecError, WsMessage,
};
use crate::realtime::ws::handshake::base64_std_decode;
use crate::realtime::ws_strokes_session::{
    send_ws_binary, send_ws_pong, send_ws_text, ActiveWsGuard,
};

struct PendingBinaryPacket {
    packet: SioPacket,
    expected_binaries: usize,
    buffers: Vec<Vec<u8>>,
}

#[allow(clippy::too_many_arguments)]
pub fn run_sio_ws_session(
    hub: &Arc<RealtimeHub>,
    stream: TcpStream,
    buffered_tail: &[u8],
    is_eio: bool,
    default_nsp: &str,
    stop: &Arc<AtomicBool>,
    active_ws: Arc<AtomicUsize>,
    verified_session: Option<VerifiedSession>,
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
    hub.open_eio_session_with_auth(&eio_sid, ws_sink, verified_session);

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

#[cfg(test)]
mod tests {
    use super::*;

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
