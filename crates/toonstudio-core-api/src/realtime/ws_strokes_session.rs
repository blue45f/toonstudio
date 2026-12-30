#![forbid(unsafe_code)]
//! 순수 RFC 6455 바이너리 스트로크 WebSocket(`/api/studio/strokes/ws`) 세션.
//!
//! `TSCR`(`TSHB`·`TSH1`·`TSHT`) 및 `TSSP` 공간 포즈 프레임을 Engine.IO/Socket.IO
//! 프레이밍 없이 직접 수신·검증·팬아웃한다.

use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::aes_gcm::VerifiedSession;
use crate::crypto::random_uuid_v4;
use crate::realtime::crdt_bridge::unwrap_tscr_stroke_wire;
use crate::realtime::hub::RealtimeHub;
use crate::realtime::sink::ClientSink;
use crate::realtime::ws::frame::{
    encode_close_payload, write_server_frame, BufferedWsReader, OpCode, WsCodecError, WsMessage,
};
use crate::routes::studio_strokes_tsh1::StudioStrokeTsh1Service;

pub struct WsStrokeSessionDeps<'a> {
    pub creator_state: &'a crate::routes::creator_studio_store::CreatorStudioState,
    pub pg17_stroke_active: bool,
    pub pg_rw: Option<&'a crate::pg_rw::PgRwPool>,
    pub raw_tscr_room: (String, String),
    pub verified_session: Option<VerifiedSession>,
    pub stroke_tsh1: Option<&'a StudioStrokeTsh1Service>,
    pub realtime_plane: Option<&'a RealtimeDataPlaneState>,
}

pub(crate) struct ActiveWsGuard {
    pub(crate) counter: Arc<AtomicUsize>,
}

impl Drop for ActiveWsGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::SeqCst);
    }
}

pub fn run_raw_stroke_ws_session(
    hub: &Arc<RealtimeHub>,
    stream: TcpStream,
    buffered_tail: &[u8],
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
    let session_id = format!("live_{}", random_uuid_v4());
    let ws_sink = ClientSink::WebSocket(Arc::clone(&writer_mtx));
    hub.open_live_session_with_auth(
        &session_id,
        ws_sink.clone(),
        stroke_deps.verified_session.clone(),
    );

    let (work_id, actor_id) = stroke_deps.raw_tscr_room;
    hub.stroke_stream
        .register_raw_ws_subscriber(&session_id, &work_id, &actor_id, ws_sink);
    if send_ws_text(&writer_mtx, "tscr:receipts-v1").is_err()
        || send_ws_text(&writer_mtx, "tssp:v1").is_err()
    {
        hub.stroke_stream.unregister_raw_ws_subscriber(&session_id);
        hub.close_live_session(&session_id);
        return;
    }

    while !stop.load(Ordering::SeqCst) {
        match reader.read_message() {
            Ok(WsMessage::Text(text)) => {
                let reply = if text == "ping" { "pong" } else { text.as_str() };
                if send_ws_text(&writer_mtx, reply).is_err() {
                    break;
                }
            }
            Ok(WsMessage::Binary(bytes)) => {
                if bytes.len() >= 4 && &bytes[0..4] == b"TSSP" {
                    if is_valid_tssp_spatial_pose(&bytes)
                        && crate::routes::studio_stroke_access::require_access_with_mode(
                            stroke_deps.pg17_stroke_active,
                            stroke_deps.pg_rw,
                            stroke_deps.creator_state,
                            &actor_id,
                            &work_id,
                            false,
                        )
                        .is_ok()
                    {
                        hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                            &work_id,
                            &bytes,
                            Some(&session_id),
                            stroke_deps.pg17_stroke_active,
                            stroke_deps.pg_rw,
                            stroke_deps.creator_state,
                        );
                    }
                    continue;
                }
                let stored = if let (Some(svc), Ok(inner_wire)) =
                    (stroke_deps.stroke_tsh1, unwrap_tscr_stroke_wire(&bytes))
                {
                    if crate::routes::studio_stroke_access::require_access_with_mode(
                        stroke_deps.pg17_stroke_active,
                        stroke_deps.pg_rw,
                        stroke_deps.creator_state,
                        &actor_id,
                        &work_id,
                        true,
                    )
                    .is_ok()
                        && svc
                            .ingest_raw_binary_wire(
                                &work_id,
                                "default-canvas-domain",
                                &inner_wire,
                                stroke_deps.realtime_plane,
                            )
                            .is_ok()
                    {
                        hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                            &work_id,
                            &bytes,
                            Some(&session_id),
                            stroke_deps.pg17_stroke_active,
                            stroke_deps.pg_rw,
                            stroke_deps.creator_state,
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

    hub.stroke_stream.unregister_raw_ws_subscriber(&session_id);
    hub.close_live_session(&session_id);
}

pub(crate) fn send_ws_text(writer_mtx: &Arc<Mutex<TcpStream>>, text: &str) -> std::io::Result<()> {
    let Ok(mut w) = writer_mtx.lock() else {
        return Err(std::io::Error::other("writer mutex poisoned"));
    };
    write_server_frame(&mut *w, OpCode::Text, text.as_bytes())
}

pub(crate) fn send_ws_binary(
    writer_mtx: &Arc<Mutex<TcpStream>>,
    payload: &[u8],
) -> std::io::Result<()> {
    let Ok(mut w) = writer_mtx.lock() else {
        return Err(std::io::Error::other("writer mutex poisoned"));
    };
    write_server_frame(&mut *w, OpCode::Binary, payload)
}

pub(crate) fn send_ws_pong(
    writer_mtx: &Arc<Mutex<TcpStream>>,
    payload: &[u8],
) -> std::io::Result<()> {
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
}
