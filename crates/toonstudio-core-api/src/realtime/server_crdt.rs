#![forbid(unsafe_code)]
//! Socket.IO `studio:crdt:binary:{update,sync}` 처리 보조 모듈.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::Arc;

use super::crdt_state::extract_crdt_bytes;
use crate::realtime::sio::packet::{SioPacket, SioPacketKind};
use super::hub::{HubInner, RealtimeHub};
use super::sink::{ClientSink, OutboundFrame};
use crate::crypto::unix_timestamp_ms;
use crate::realtime::crdt_bridge::decode_tscr_envelope;
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::ws::frame::{encode_server_frame, OpCode};

impl RealtimeHub {
    pub(super) fn on_crdt_binary_locked(
        &self,
        guard: &mut HubInner,
        conn_id: &str,
        event_name: &str,
        payload: &Value,
        binaries: &[Vec<u8>],
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) -> Value {
        let Some(work_id) = payload
            .get("workId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return json!({ "ok": false, "code": "INVALID_WORK_ID" });
        };
        let Some(raw_bytes) = extract_crdt_bytes(payload, binaries) else {
            return json!({ "ok": false, "code": "INVALID_CRDT_BINARY" });
        };
        let Ok(tscr_env) = decode_tscr_envelope(&raw_bytes) else {
            return json!({ "ok": false, "code": "INVALID_TSCR_ENVELOPE" });
        };
        let room_key = room_key_for_work(work_id);
        let (in_room, nsp, sender_sink) = match guard.connections.get(conn_id) {
            Some(c) => (c.rooms.contains(&room_key), c.nsp.clone(), c.sink.clone()),
            None => return json!({ "ok": false }),
        };
        if !in_room {
            return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
        }
        let now_ms = unix_timestamp_ms();
        let Some(room) = guard.rooms.get_mut(&room_key) else {
            return json!({ "ok": false, "code": "ROOM_NOT_FOUND" });
        };
        let reply_diff = match room.crdt.record_decoded_tscr_envelope(tscr_env, now_ms) {
            Ok(opt) => opt,
            Err(err) => {
                return json!({ "ok": false, "code": "CRDT_REJECTED", "message": err.to_string() })
            }
        };
        let state_version = room.crdt.state_version;
        let members: Vec<String> = room.members.iter().cloned().collect();

        if let Some(diff_bytes) = reply_diff {
            let sync_header = SioPacket {
                kind: SioPacketKind::BinaryEvent,
                attachments: 1,
                nsp,
                id: None,
                data: Some(json!([
                    "studio:crdt:binary:sync",
                    {
                        "workId": work_id,
                        "stateVersion": state_version,
                        "data": { "_placeholder": true, "num": 0 }
                    }
                ])),
            };
            outgoing.push((
                sender_sink,
                vec![OutboundFrame::BinaryEventWithAttachment {
                    header_sio_text: sync_header.encode(),
                    binary: diff_bytes,
                }],
            ));
        } else {
            let relay_header: Arc<str> = Arc::from(
                SioPacket {
                    kind: SioPacketKind::BinaryEvent,
                    attachments: 1,
                    nsp: nsp.clone(),
                    id: None,
                    data: Some(json!([
                        event_name,
                        {
                            "workId": work_id,
                            "fromConnectionId": conn_id,
                            "stateVersion": state_version,
                            "data": { "_placeholder": true, "num": 0 }
                        }
                    ])),
                }
                .encode(),
            );
            let head_eio = format!("4{relay_header}");
            let head_ws = Bytes::from(encode_server_frame(OpCode::Text, head_eio.as_bytes()));
            let bin_ws = Bytes::from(encode_server_frame(OpCode::Binary, &raw_bytes));
            let shared_bin = Bytes::from(raw_bytes);
            RealtimeHub::publish_binary_room_broadcast(
                guard,
                &room_key,
                &nsp,
                Some(conn_id),
                false,
                None,
                &relay_header,
                &shared_bin,
            );
            for pid in &members {
                if pid == conn_id {
                    continue;
                }
                if let Some(peer) = guard.connections.get(pid) {
                    outgoing.push((
                        peer.sink.clone(),
                        vec![OutboundFrame::PreencodedBinaryEvent {
                            head_ws: head_ws.clone(),
                            bin_ws: bin_ws.clone(),
                            header_sio_text: Arc::clone(&relay_header),
                            binary: shared_bin.clone(),
                        }],
                    ));
                }
            }
        }
        json!({ "ok": true, "stateVersion": state_version })
    }
}
