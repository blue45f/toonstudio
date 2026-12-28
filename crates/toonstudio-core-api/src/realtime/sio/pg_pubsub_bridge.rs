#![forbid(unsafe_code)]
//! `RealtimeHub`와 PostgreSQL 다중 인스턴스 pub/sub 어댑터 간 브리지.

use std::sync::Arc;

use bytes::Bytes;

use crate::realtime::pg_pubsub::StudioLivePgPubSub;
use crate::realtime::pg_pubsub_wire::{ClusterEnvelope, RoomBroadcastPayload};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};
use crate::realtime::ws::frame::{encode_server_frame, OpCode};
use crate::realtime::ws::handshake::{base64_std_decode, base64_std_encode};

impl RealtimeHub {
    pub fn attach_pg_pubsub(&self, pubsub: Arc<StudioLivePgPubSub>) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.pg_pubsub = Some(pubsub);
        }
    }

    pub fn has_pg_pubsub(&self) -> bool {
        self.inner.lock().ok().is_some_and(|g| g.pg_pubsub.is_some())
    }

    pub fn is_pg_pubsub_ready(&self) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.pg_pubsub.clone())
            .is_some_and(|ps| ps.is_ready())
    }

    pub fn shutdown_pg_pubsub(&self) {
        let detached = self.inner.lock().ok().and_then(|mut g| g.pg_pubsub.take());
        if let Some(ps) = detached {
            ps.close();
        }
    }

    pub(crate) fn queue_room_broadcast(
        guard: &HubInner,
        room_key: &str,
        member_ids: &[String],
        except_conn_id: Option<&str>,
        pkt: SioPacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let nsp = pkt.nsp.clone();
        let sio_text = pkt.encode();
        Self::queue_room_except(guard, member_ids, except_conn_id, pkt, outgoing);
        if let Some(ps) = guard.pg_pubsub.as_ref() {
            let env = ClusterEnvelope::room_broadcast(
                &nsp,
                ps.node_id(),
                RoomBroadcastPayload {
                    room_key: room_key.to_string(),
                    except_conn_id: except_conn_id.map(str::to_string),
                    target_conn_ids: None,
                    binary_room_only: false,
                    work_id: None,
                    sio_text,
                    binary_base64: None,
                },
            );
            let _ = ps.enqueue_publish(env);
        }
    }

    pub(crate) fn queue_targets_broadcast(
        guard: &HubInner,
        room_key: &str,
        target_ids: &[String],
        except_conn_id: Option<&str>,
        pkt: SioPacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let nsp = pkt.nsp.clone();
        let sio_text = pkt.encode();
        Self::queue_room_except(guard, target_ids, except_conn_id, pkt, outgoing);
        if let Some(ps) = guard.pg_pubsub.as_ref() {
            let env = ClusterEnvelope::room_broadcast(
                &nsp,
                ps.node_id(),
                RoomBroadcastPayload {
                    room_key: room_key.to_string(),
                    except_conn_id: except_conn_id.map(str::to_string),
                    target_conn_ids: Some(target_ids.to_vec()),
                    binary_room_only: false,
                    work_id: None,
                    sio_text,
                    binary_base64: None,
                },
            );
            let _ = ps.enqueue_publish(env);
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn publish_binary_room_broadcast(
        guard: &HubInner,
        room_key: &str,
        nsp: &str,
        except_conn_id: Option<&str>,
        binary_room_only: bool,
        work_id: Option<&str>,
        header_sio_text: &str,
        raw_bytes: &[u8],
    ) {
        let Some(ps) = guard.pg_pubsub.as_ref() else {
            return;
        };
        let env = ClusterEnvelope::room_broadcast(
            nsp,
            ps.node_id(),
            RoomBroadcastPayload {
                room_key: room_key.to_string(),
                except_conn_id: except_conn_id.map(str::to_string),
                target_conn_ids: None,
                binary_room_only,
                work_id: work_id.map(str::to_string),
                sio_text: header_sio_text.to_string(),
                binary_base64: Some(base64_std_encode(raw_bytes)),
            },
        );
        let _ = ps.enqueue_publish(env);
    }

    pub(crate) fn deliver_remote_room_broadcast(&self, nsp: &str, payload: RoomBroadcastPayload) {
        let frame = if let Some(b64) = payload.binary_base64.as_deref() {
            let Some(raw) = base64_std_decode(b64) else {
                return;
            };
            let relay_header: Arc<str> = Arc::from(payload.sio_text);
            let head_eio = format!("4{relay_header}");
            let head_ws = Bytes::from(encode_server_frame(OpCode::Text, head_eio.as_bytes()));
            let bin_ws = Bytes::from(encode_server_frame(OpCode::Binary, &raw));
            OutboundFrame::PreencodedBinaryEvent {
                head_ws,
                bin_ws,
                header_sio_text: relay_header,
                binary: Bytes::from(raw),
            }
        } else {
            let wire: Arc<str> = Arc::from(format!("4{}", payload.sio_text));
            let ws_wire = Bytes::from(encode_server_frame(OpCode::Text, wire.as_bytes()));
            OutboundFrame::PreencodedText {
                ws_wire,
                sio_text: wire,
            }
        };

        let targets: Vec<ClientSink> = {
            let Ok(guard) = self.inner.lock() else {
                return;
            };
            let collect_for_ids = |ids: Vec<&str>| -> Vec<ClientSink> {
                ids.into_iter()
                    .filter(|pid| payload.except_conn_id.as_deref() != Some(*pid))
                    .filter_map(|pid| guard.connections.get(pid))
                    .filter(|conn| conn.nsp == nsp)
                    .map(|conn| conn.sink.clone())
                    .collect()
            };
            if let Some(ref explicit) = payload.target_conn_ids {
                collect_for_ids(explicit.iter().map(String::as_str).collect())
            } else if payload.binary_room_only {
                let Some(work_id) = payload.work_id.as_deref() else {
                    return;
                };
                match guard.crdt_wire.binary_rooms.get(work_id) {
                    Some(set) => collect_for_ids(set.iter().map(String::as_str).collect()),
                    None => Vec::new(),
                }
            } else if payload.room_key.starts_with("studio-project-space:v1:") {
                match guard.project_spaces.rooms.get(&payload.room_key) {
                    Some(set) => collect_for_ids(set.iter().map(String::as_str).collect()),
                    None => Vec::new(),
                }
            } else {
                match guard.rooms.get(&payload.room_key) {
                    Some(room) => collect_for_ids(room.members.iter().map(String::as_str).collect()),
                    None => Vec::new(),
                }
            }
        };
        for sink in targets {
            let _ = sink.send_frames(std::slice::from_ref(&frame));
        }
    }
}
