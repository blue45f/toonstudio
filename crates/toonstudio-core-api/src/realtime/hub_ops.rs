#![forbid(unsafe_code)]
//! `RealtimeHub`의 방 입장·퇴장·잠금·브로드캐스트·WebRTC 시그널·연결 정리 핸들러.

use std::collections::BTreeSet;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::realtime::hub::{HubInner, RealtimeHub, RoomState};
use crate::realtime::native_wire::NativePacket;
use crate::realtime::signal::relay::{
    build_stamped_direct_relay_event, build_stamped_signal_event, check_signal_rate_limit,
    room_key_for_work, validate_direct_relay_payload, validate_signal_payload,
    verify_same_room_delivery,
};
use crate::realtime::sink::{ClientSink, OutboundFrame};
use crate::realtime::ws::frame::{encode_server_frame, OpCode};
use crate::realtime::{
    crdt_protocol::{
        cleanup_crdt_wire_connection_locked, cleanup_crdt_wire_for_work_locked,
        clear_crdt_receipts_for_empty_room_locked, issue_join_crdt_wire_epoch_locked,
        sync_crdt_node_load_counts_locked, STUDIO_CRDT_SUPPORTED_WIRE_FORMATS,
    },
    lock_leases::{
        lock_snapshot_json_locked, release_connection_locks_locked,
        STUDIO_LIVE_LOCK_PROTOCOL_VERSION, STUDIO_LIVE_LOCK_REVISION_VERSION,
    },
    project_space::cleanup_project_space_connection_locked,
    room_types::{ack_err, canonical_join_data},
    screen_voice::{cleanup_ephemeral_room_state_locked, emit_disconnect_ephemeral_cleanup_locked},
};

impl RealtimeHub {
    pub(super) fn on_join_locked(
        guard: &mut HubInner,
        conn_id: &str,
        payload: &Value,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) -> Value {
        let Some(work_id) = payload
            .get("workId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 128)
        else {
            return json!({ "ok": false, "code": "INVALID_WORK_ID" });
        };
        // A failed durable snapshot must not create a room membership or empty revision.
        let Ok((locks, lock_snapshot_rev)) = lock_snapshot_json_locked(guard, work_id, unix_timestamp_ms()) else {
            return ack_err("lock_snapshot_unavailable", "편집 잠금 상태를 확인하지 못했어요.");
        };
        if let Some(name) = payload
            .get("userName")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Some(conn) = guard.connections.get_mut(conn_id) {
                conn.display_name = name.chars().take(64).collect();
            }
        }
        let room_key = room_key_for_work(work_id);
        let next_seed = guard.next_actor_seed;
        guard.next_actor_seed = guard.next_actor_seed.wrapping_add(1).max(1);
        let room = guard
            .rooms
            .entry(room_key.clone())
            .or_insert_with(|| RoomState::new(next_seed));
        let newly_joined = room.members.insert(conn_id.to_string());
        let state_version = room.crdt.state_version;
        let peer_ids: Vec<String> = room.members.iter().cloned().collect();
        if let Some(conn) = guard.connections.get_mut(conn_id) {
            conn.rooms.insert(room_key.clone());
        }
        RealtimeHub::update_connection_join_meta(guard, conn_id, payload, newly_joined);
        let (nsp, user_id, display_name) = match guard.connections.get(conn_id) {
            Some(c) => (c.nsp.clone(), c.user_id.clone(), c.display_name.clone()),
            None => return json!({ "ok": false }),
        };
        let peers: Vec<Value> = peer_ids
            .iter()
            .filter_map(|pid| guard.connections.get(pid))
            .map(|c| {
                json!({
                    "connectionId": c.connection_id,
                    "userId": c.user_id,
                    "userName": c.display_name,
                })
            })
            .collect();
        let joined_ev = NativePacket::event(
            &nsp,
            None,
            "studio:peer-joined",
            vec![json!({
                "workId": work_id,
                "connectionId": conn_id,
                "userId": user_id,
                "userName": display_name,
            })],
        );
        Self::queue_room_broadcast(guard, &room_key, &peer_ids, Some(conn_id), joined_ev, outgoing);
        let crdt_wire_epoch = issue_join_crdt_wire_epoch_locked(guard, conn_id, work_id);
        sync_crdt_node_load_counts_locked(guard);
        let Some(data) = canonical_join_data(guard, conn_id, &peer_ids, work_id, &locks, &lock_snapshot_rev, &crdt_wire_epoch) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        json!({
            "ok": true, "connectionId": conn_id, "workId": work_id, "peers": peers, "locks": locks, "stateVersion": state_version,
            "lockProtocolVersion": STUDIO_LIVE_LOCK_PROTOCOL_VERSION, "lockRevisionVersion": STUDIO_LIVE_LOCK_REVISION_VERSION,
            "lockSnapshotRevision": lock_snapshot_rev, "crdtWireFormats": STUDIO_CRDT_SUPPORTED_WIRE_FORMATS, "crdtWireSelectionEpoch": crdt_wire_epoch,
            "data": data,
        })
    }

    pub(super) fn on_leave_locked(
        guard: &mut HubInner,
        conn_id: &str,
        payload: &Value,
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
        let room_key = room_key_for_work(work_id);
        let nsp = guard
            .connections
            .get(conn_id)
            .map(|c| c.nsp.clone())
            .unwrap_or_else(|| "/studio-live".to_string());
        if let Some(conn) = guard.connections.get_mut(conn_id) {
            conn.rooms.remove(&room_key);
            conn.held_locks.retain(|(rk, _)| rk != &room_key);
            if conn.rooms.is_empty() {
                conn.meta.joined_at = None;
            }
        }
        if let Some(room) = guard.rooms.get_mut(&room_key) {
            room.members.remove(conn_id);
            room.cut_locks.retain(|_, owner| owner != conn_id);
            let members: Vec<String> = room.members.iter().cloned().collect();
            let room_empty = room.members.is_empty();
            let left_ev = NativePacket::event(
                &nsp,
                None,
                "studio:peer-left",
                vec![json!({ "workId": work_id, "connectionId": conn_id })],
            );
            Self::queue_room_broadcast(guard, &room_key, &members, None, left_ev, outgoing);
            cleanup_crdt_wire_for_work_locked(guard, conn_id, work_id);
            release_connection_locks_locked(guard, conn_id, &nsp, work_id, &members, unix_timestamp_ms(), outgoing);
            cleanup_ephemeral_room_state_locked(guard, conn_id, &nsp, work_id, &members, outgoing);
            if room_empty {
                guard.rooms.remove(&room_key);
                clear_crdt_receipts_for_empty_room_locked(guard, work_id);
            }
        }
        sync_crdt_node_load_counts_locked(guard);
        json!({ "ok": true, "workId": work_id })
    }

    pub(super) fn on_lock_locked(
        guard: &mut HubInner,
        conn_id: &str,
        acquire: bool,
        payload: &Value,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) -> Value {
        let Some(work_id) = payload.get("workId").and_then(Value::as_str).map(str::trim) else {
            return json!({ "ok": false, "code": "INVALID_WORK_ID" });
        };
        let Some(cut_id) = payload.get("cutId").and_then(Value::as_str).map(str::trim) else {
            return json!({ "ok": false, "code": "INVALID_CUT_ID" });
        };
        let room_key = room_key_for_work(work_id);
        let in_room = guard
            .connections
            .get(conn_id)
            .is_some_and(|c| c.rooms.contains(&room_key));
        if !in_room {
            return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
        }
        let nsp = guard
            .connections
            .get(conn_id)
            .map(|c| c.nsp.clone())
            .unwrap_or_else(|| "/".into());
        let Some(room) = guard.rooms.get_mut(&room_key) else {
            return json!({ "ok": false, "code": "ROOM_NOT_FOUND" });
        };
        if acquire {
            if let Some(holder) = room.cut_locks.get(cut_id) {
                if holder != conn_id {
                    return json!({ "ok": false, "code": "LOCK_CONFLICT", "holderConnectionId": holder });
                }
            }
            room.cut_locks
                .insert(cut_id.to_string(), conn_id.to_string());
            if let Some(conn) = guard.connections.get_mut(conn_id) {
                conn.held_locks
                    .insert((room_key.clone(), cut_id.to_string()));
            }
        } else if room.cut_locks.get(cut_id).is_some_and(|h| h == conn_id) {
            room.cut_locks.remove(cut_id);
            if let Some(conn) = guard.connections.get_mut(conn_id) {
                conn.held_locks
                    .remove(&(room_key.clone(), cut_id.to_string()));
            }
        }
        let members: Vec<String> = room.members.iter().cloned().collect();
        let ev = NativePacket::event(
            &nsp,
            None,
            if acquire {
                "studio:locked"
            } else {
                "studio:unlocked"
            },
            vec![json!({ "workId": work_id, "cutId": cut_id, "connectionId": conn_id })],
        );
        Self::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), ev, outgoing);
        json!({ "ok": true, "workId": work_id, "cutId": cut_id, "locked": acquire })
    }

    pub(super) fn on_room_broadcast_locked(
        guard: &mut HubInner,
        conn_id: &str,
        event_name: &str,
        payload: &Value,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) -> Value {
        let Some(work_id) = payload.get("workId").and_then(Value::as_str).map(str::trim) else {
            return json!({ "ok": false, "code": "INVALID_WORK_ID" });
        };
        let room_key = room_key_for_work(work_id);
        let Some(conn) = guard.connections.get(conn_id) else {
            return json!({ "ok": false });
        };
        if !conn.rooms.contains(&room_key) {
            return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
        }
        let nsp = conn.nsp.clone();
        let user_name = conn.display_name.clone();
        let mut stamped = payload.as_object().cloned().unwrap_or_default();
        stamped.insert("fromConnectionId".into(), json!(conn_id));
        stamped.insert("fromName".into(), json!(user_name));
        let members: Vec<String> = guard
            .rooms
            .get(&room_key)
            .map(|r| r.members.iter().cloned().collect())
            .unwrap_or_default();
        let ev = NativePacket::event(&nsp, None, event_name, vec![Value::Object(stamped)]);
        Self::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), ev, outgoing);
        crate::http_types::json_ok()
    }

    pub(super) fn on_signal_locked(
        guard: &mut HubInner,
        conn_id: &str,
        event_name: &str,
        payload: &Value,
        verified_remote_target: Option<&(String, String)>,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) -> Value {
        let now_ms = unix_timestamp_ms();
        let (sender_rooms, nsp, display_name) = match guard.connections.get_mut(conn_id) {
            Some(c) => {
                if let Err(err) = check_signal_rate_limit(&mut c.signal_rate_history, now_ms) {
                    return json!({ "ok": false, "code": err.code(), "message": err.message() });
                }
                (c.rooms.clone(), c.nsp.clone(), c.display_name.clone())
            }
            None => return json!({ "ok": false }),
        };
        if event_name == "studio:direct:relay" {
            let relay = match validate_direct_relay_payload(payload) {
                Ok(v) => v,
                Err(err) => {
                    return json!({ "ok": false, "code": err.code(), "message": err.message() })
                }
            };
            let room_key = room_key_for_work(&relay.work_id);
            let Some(members) = guard.rooms.get(&room_key).map(|r| &r.members) else {
                return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
            };
            let targets = match resolve_signal_targets(
                &sender_rooms,
                &relay.work_id,
                members,
                Some(&relay.target_connection_id),
                verified_remote_target,
            ) {
                Ok(list) => list,
                Err(err) => {
                    return json!({ "ok": false, "code": err.code(), "message": err.message() })
                }
            };
            let stamped = build_stamped_direct_relay_event(&relay, conn_id, &display_name);
            let ev = NativePacket::event(&nsp, None, event_name, vec![stamped]);
            Self::queue_targets_broadcast(guard, &room_key, &targets, Some(conn_id), ev, outgoing);
            return crate::http_types::json_ok();
        }

        let sig = match validate_signal_payload(payload) {
            Ok(v) => v,
            Err(err) => return json!({ "ok": false, "code": err.code(), "message": err.message() }),
        };
        let room_key = room_key_for_work(&sig.work_id);
        let Some(members) = guard.rooms.get(&room_key).map(|r| &r.members) else {
            return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
        };
        let targets = match resolve_signal_targets(
            &sender_rooms,
            &sig.work_id,
            members,
            sig.target_connection_id.as_deref(),
            verified_remote_target,
        ) {
            Ok(list) => list,
            Err(err) => return json!({ "ok": false, "code": err.code(), "message": err.message() }),
        };
        let stamped = build_stamped_signal_event(&sig, conn_id, &display_name);
        let ev = NativePacket::event(&nsp, None, event_name, vec![stamped]);
        Self::queue_targets_broadcast(guard, &room_key, &targets, Some(conn_id), ev, outgoing);
        crate::http_types::json_ok()
    }

    pub(crate) fn queue_room_except(
        guard: &HubInner,
        member_ids: &[String],
        except_conn_id: Option<&str>,
        pkt: NativePacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let wire: Arc<str> = Arc::from(pkt.encode_text());
        let ws_wire = Bytes::from(encode_server_frame(OpCode::Text, wire.as_bytes()));
        for pid in member_ids {
            if except_conn_id == Some(pid.as_str()) { continue; }
            if let Some(peer) = guard.connections.get(pid) {
                outgoing.push((
                    peer.sink.clone(),
                    vec![OutboundFrame::PreencodedText {
                        ws_wire: ws_wire.clone(),
                        wire_text: Arc::clone(&wire),
                    }],
                ));
            }
        }
    }

    pub(super) fn remove_connection_locked(
        guard: &mut HubInner,
        conn_id: &str,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(conn) = guard.connections.remove(conn_id) else {
            return;
        };
        cleanup_project_space_connection_locked(guard, conn_id);
        cleanup_crdt_wire_connection_locked(guard, conn_id);
        if let Some(sess) = guard.eio_sessions.get_mut(&conn.eio_sid) {
            sess.nsp_connections.remove(&conn.nsp);
        }
        for room_key in conn.rooms {
            let work_id = room_key.strip_prefix("work:").unwrap_or(&room_key);
            if let Some(room) = guard.rooms.get_mut(&room_key) {
                room.members.remove(conn_id);
                room.cut_locks.retain(|_, owner| owner != conn_id);
                let members: Vec<String> = room.members.iter().cloned().collect();
                let room_empty = room.members.is_empty();
                release_connection_locks_locked(guard, conn_id, &conn.nsp, work_id, &members, unix_timestamp_ms(), outgoing);
                emit_disconnect_ephemeral_cleanup_locked(guard, conn_id, &conn.nsp, &conn.display_name, work_id, conn.meta.active_screen_share.clone(), conn.meta.voice_member.clone(), &members, outgoing);
                let left_ev = NativePacket::event(
                    &conn.nsp,
                    None,
                    "studio:peer-left",
                    vec![json!({ "workId": work_id, "connectionId": conn_id })],
                );
                Self::queue_room_broadcast(guard, &room_key, &members, None, left_ev, outgoing);
                if room_empty {
                    guard.rooms.remove(&room_key);
                    clear_crdt_receipts_for_empty_room_locked(guard, work_id);
                }
            }
        }
        sync_crdt_node_load_counts_locked(guard);
    }
}

fn resolve_signal_targets(
    sender_rooms: &BTreeSet<String>,
    work_id: &str,
    members: &BTreeSet<String>,
    target_id: Option<&str>,
    verified_remote_target: Option<&(String, String)>,
) -> Result<Vec<String>, crate::realtime::signal::relay::SignalError> {
    match verify_same_room_delivery(sender_rooms, work_id, members, target_id) {
        Ok(list) => Ok(list.into_iter().map(str::to_string).collect()),
        Err(crate::realtime::signal::relay::SignalError::CrossRoomTarget) => {
            let room_key = room_key_for_work(work_id);
            if let Some(target) = target_id {
                if verified_remote_target
                    .is_some_and(|(rk, tid)| rk == &room_key && tid == target)
                {
                    return Ok(vec![target.to_string()]);
                }
            }
            Err(crate::realtime::signal::relay::SignalError::CrossRoomTarget)
        }
        Err(err) => Err(err),
    }
}
