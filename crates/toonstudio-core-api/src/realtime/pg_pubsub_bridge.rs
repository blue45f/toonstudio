#![forbid(unsafe_code)]
//! `RealtimeHub`와 PostgreSQL 다중 인스턴스 pub/sub 어댑터 간 브리지.

use std::sync::Arc;

use bytes::Bytes;

use crate::crypto::unix_timestamp_ms;
use crate::realtime::crdt_bridge::{decode_tscr_envelope, TscrEnvelope, TscrKind};
use crate::realtime::pg_pubsub::StudioLivePgPubSub;
use crate::realtime::pg_pubsub_wire::{ClusterEnvelope, RoomBroadcastPayload};
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::crdt_protocol::{STUDIO_CRDT_BINARY_REMOTE_EVENT, STUDIO_CRDT_UPDATE_EVENT};
use crate::realtime::crdt_state::apply_remote_crdt_receipt_locked;
use crate::realtime::native_wire::NativePacket;
use crate::realtime::hub::{HubInner, RealtimeHub};
use crate::realtime::sink::{ClientSink, OutboundFrame};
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

    pub fn has_local_room_member(&self, nsp: &str, room_key: &str, conn_id: &str) -> bool {
        self.inner.lock().ok().is_some_and(|guard| {
            guard
                .connections
                .get(conn_id)
                .is_some_and(|conn| conn.nsp == nsp && conn.rooms.contains(room_key))
                && guard
                    .rooms
                    .get(room_key)
                    .is_some_and(|room| room.members.contains(conn_id))
        })
    }

    /// 대상 지정 시그널·화면 공유 요청이 로컬 방에 없는 대상을 가리키면 락 밖에서 원격 방 소속을 검증한다.
    pub(crate) fn verify_remote_room_target_if_needed(
        &self,
        eio_sid: &str,
        nsp: &str,
        pkt: &NativePacket,
    ) -> Option<(String, String)> {
        let (event_name, args) = pkt.event_name_and_args()?;
        if !matches!(
            event_name,
            "studio:signal"
                | "studio:voice:signal"
                | "studio:direct:relay"
                | "studio:screen:request"
                | "studio:screen:access"
        ) {
            return None;
        }
        let payload = args.first()?;
        let work_id = payload
            .get("workId")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())?;
        let target_id = payload
            .get("targetConnectionId")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())?;
        let room_key = room_key_for_work(work_id);
        let pubsub = {
            let guard = self.inner.lock().ok()?;
            let conn_id = guard.eio_sessions.get(eio_sid)?.nsp_connections.get(nsp)?;
            if conn_id == target_id {
                return None;
            }
            let sender = guard.connections.get(conn_id)?;
            if !sender.rooms.contains(&room_key) {
                return None;
            }
            let local_present = guard
                .rooms
                .get(&room_key)
                .is_some_and(|r| r.members.contains(target_id))
                && guard.connections.contains_key(target_id);
            if local_present {
                return None;
            }
            guard.pg_pubsub.clone()?
        };
        let in_remote = pubsub
            .query_remote_room_member(nsp, &room_key, target_id)
            .unwrap_or(false);
        if in_remote {
            Some((room_key, target_id.to_string()))
        } else {
            None
        }
    }

    pub(crate) fn queue_room_broadcast(
        guard: &HubInner,
        room_key: &str,
        member_ids: &[String],
        except_conn_id: Option<&str>,
        pkt: NativePacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let nsp = pkt.nsp.clone();
        let sio_text = pkt.encode_text();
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
        pkt: NativePacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let nsp = pkt.nsp.clone();
        let sio_text = pkt.encode_text();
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
        let decoded_binary = match payload.binary_base64.as_deref() {
            Some(b64) => match base64_std_decode(b64) {
                Some(raw) => Some(raw),
                None => return,
            },
            None => None,
        };
        let frame = if let Some(ref raw) = decoded_binary {
            let Ok(relay_pkt) = NativePacket::decode_text(&payload.sio_text) else {
                return;
            };
            let relay_header: Arc<str> = Arc::from(relay_pkt.encode_text());
            let Ok(tslv_payload) = relay_pkt.encode_binary_frame(&[raw]) else {
                return;
            };
            let ws_wire = Bytes::from(encode_server_frame(OpCode::Binary, &tslv_payload));
            OutboundFrame::PreencodedBinary {
                ws_wire,
                header_json: relay_header,
                payload: Bytes::from(raw.clone()),
            }
        } else {
            let wire: Arc<str> = Arc::from(payload.sio_text.clone());
            let ws_wire = Bytes::from(encode_server_frame(OpCode::Text, wire.as_bytes()));
            OutboundFrame::PreencodedText {
                ws_wire,
                wire_text: wire,
            }
        };

        let targets: Vec<ClientSink> = {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            apply_remote_crdt_broadcast_locked(
                &mut guard,
                &payload,
                decoded_binary.as_deref(),
            );
            let collect_for_ids = |ids: Vec<&str>| -> Vec<ClientSink> {
                ids.into_iter()
                    .filter(|pid| payload.except_conn_id.as_deref() != Some(*pid))
                    .filter_map(|pid| guard.connections.get(pid))
                    .filter(|conn| conn.nsp == nsp)
                    .map(|conn| conn.sink.clone())
                    .collect()
            };
            if let Some(ref explicit) = payload.target_conn_ids {
                // 원격 노드에서도 대상이 실제로 같은 방 멤버인지 재검증해 교차 룸 유출을 차단한다.
                if payload.room_key.starts_with("work:") {
                    match guard.rooms.get(&payload.room_key) {
                        Some(room) => collect_for_ids(
                            explicit
                                .iter()
                                .map(String::as_str)
                                .filter(|pid| room.members.contains(*pid))
                                .collect(),
                        ),
                        None => Vec::new(),
                    }
                } else if payload.room_key.starts_with("studio-project-space:v1:") {
                    match guard.project_spaces.rooms.get(&payload.room_key) {
                        Some(set) => collect_for_ids(
                            explicit
                                .iter()
                                .map(String::as_str)
                                .filter(|pid| set.contains(*pid))
                                .collect(),
                        ),
                        None => Vec::new(),
                    }
                } else {
                    Vec::new()
                }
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

fn apply_remote_crdt_broadcast_locked(
    guard: &mut HubInner,
    payload: &RoomBroadcastPayload,
    decoded_binary: Option<&[u8]>,
) {
    let Ok(pkt) = NativePacket::decode_text(&payload.sio_text) else {
        return;
    };
    let Some((event_name, args)) = pkt.event_name_and_args() else {
        return;
    };
    let Some(meta) = args.first() else {
        return;
    };
    let Some(work_id) = meta
        .get("workId")
        .and_then(|v| v.as_str())
        .or(payload.work_id.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return;
    };
    if payload.room_key != room_key_for_work(work_id) {
        return;
    }
    let update_id = meta
        .get("updateId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let server_sequence = meta
        .get("serverSequence")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok());
    let envelope = match (event_name, decoded_binary) {
        ("studio:crdt:binary:update", Some(raw)) => decode_tscr_envelope(raw).ok(),
        (STUDIO_CRDT_BINARY_REMOTE_EVENT, Some(raw)) => {
            if update_id.is_none() {
                return;
            }
            decode_tscr_envelope(raw).ok()
        }
        (STUDIO_CRDT_UPDATE_EVENT, None) => {
            if update_id.is_none() {
                return;
            }
            let Some(b64) = meta.get("update").and_then(|v| v.as_str()) else {
                return;
            };
            let Some(bytes) = base64_std_decode(b64.trim()) else {
                return;
            };
            Some(TscrEnvelope {
                kind: TscrKind::Update,
                payload: bytes,
            })
        }
        _ => None,
    };
    if let Some(env) = envelope {
        apply_remote_crdt_receipt_locked(
            guard,
            work_id,
            update_id,
            server_sequence,
            env,
            unix_timestamp_ms(),
        );
    }
}
