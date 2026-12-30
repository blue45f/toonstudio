#![forbid(unsafe_code)]
//! 네이티브 `/studio-live` WebSocket 세션 트랜스포트 루프.

use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::aes_gcm::VerifiedSession;
use crate::crypto::random_uuid_v4;
use crate::realtime::crdt_bridge::decode_tscr_envelope;
use crate::realtime::hub::RealtimeHub;
use crate::realtime::native_wire::{
    encode_app_pong_frame, encode_open_frame, NativePacket, NativeTextFrame,
    NATIVE_WS_MAX_HEADER_BYTES,
};
use crate::realtime::sink::ClientSink;
use crate::realtime::ws::frame::{
    encode_close_payload, write_server_frame, BufferedWsReader, OpCode, WsCodecError, WsMessage,
};
use crate::realtime::ws_strokes_session::{
    send_ws_binary, send_ws_pong, send_ws_text, ActiveWsGuard,
};

#[allow(clippy::too_many_arguments)]
pub fn run_native_live_ws_session(
    hub: &Arc<RealtimeHub>,
    stream: TcpStream,
    buffered_tail: &[u8],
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
    let session_id = format!("live_{}", random_uuid_v4());
    let ws_sink = ClientSink::WebSocket(Arc::clone(&writer_mtx));
    hub.open_live_session_with_auth(&session_id, ws_sink, verified_session);

    let open = encode_open_frame(&session_id);
    if send_ws_text(&writer_mtx, &open).is_err() {
        hub.close_live_session(&session_id);
        return;
    }

    while !stop.load(Ordering::SeqCst) {
        match reader.read_message() {
            Ok(WsMessage::Text(text)) => {
                if !handle_native_text_frame(hub, &session_id, &writer_mtx, &text) {
                    break;
                }
            }
            Ok(WsMessage::Binary(bytes)) => {
                if let Ok((pkt, binaries)) = NativePacket::decode_binary(&bytes) {
                    hub.handle_native_packet(&session_id, pkt, &binaries);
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

    hub.close_live_session(&session_id);
}

fn handle_native_text_frame(
    hub: &Arc<RealtimeHub>,
    session_id: &str,
    writer_mtx: &Arc<Mutex<TcpStream>>,
    text: &str,
) -> bool {
    if text.len() > NATIVE_WS_MAX_HEADER_BYTES {
        return false;
    }
    match NativePacket::decode_text_or_control(text) {
        Ok(NativeTextFrame::Ping) => send_ws_text(writer_mtx, encode_app_pong_frame()).is_ok(),
        Ok(NativeTextFrame::Pong) | Err(_) => true,
        Ok(NativeTextFrame::Packet(pkt)) => {
            hub.handle_native_packet(session_id, pkt, &[]);
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn oversized_text_frame_terminates_session_before_json_parse() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let client = TcpStream::connect(addr).expect("connect");
        let (server, _) = listener.accept().expect("accept");
        let writer = Arc::new(Mutex::new(server));
        let hub = Arc::new(RealtimeHub::new());
        let pad = " ".repeat(NATIVE_WS_MAX_HEADER_BYTES);
        let huge_ping = format!(r#"{{"t":"ping"{pad}}}"#);
        assert!(!handle_native_text_frame(&hub, "s-huge", &writer, &huge_ping));
        drop(client);
    }
}
