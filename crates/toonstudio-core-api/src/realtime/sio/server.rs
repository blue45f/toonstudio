#![forbid(unsafe_code)]
//! Socket.IO v5 네임스페이스·방·잠금·WebRTC 시그널·`TSCR` CRDT 동기화 중앙 허브.

use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::Mutex;

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::realtime::crdt_bridge::{decode_tscr_envelope, CrdtRoomState};
use crate::realtime::signal::relay::{
    build_stamped_direct_relay_event, build_stamped_signal_event, check_signal_rate_limit,
    room_key_for_work, validate_direct_relay_payload, validate_signal_payload,
    verify_same_room_delivery,
};
use crate::realtime::sio::eio::EioPacket;
use crate::realtime::sio::packet::{normalize_nsp, resolve_binary_placeholder, SioPacket};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};
use crate::realtime::ws::handshake::base64_std_decode;

#[derive(Clone)]
struct ConnectionEntry {
    connection_id: String,
    eio_sid: String,
    nsp: String,
    user_id: String,
    display_name: String,
    rooms: BTreeSet<String>,
    held_locks: BTreeSet<(String, String)>,
    signal_rate_history: VecDeque<u64>,
    sink: ClientSink,
}

struct RoomState {
    members: BTreeSet<String>,
    cut_locks: HashMap<String, String>,
    crdt: CrdtRoomState,
}

impl RoomState {
    fn new(actor_seed: u32) -> Self {
        Self {
            members: BTreeSet::new(),
            cut_locks: HashMap::new(),
            crdt: CrdtRoomState::new(actor_seed),
        }
    }
}

#[derive(Default)]
struct HubInner {
    connections: HashMap<String, ConnectionEntry>,
    eio_sessions: HashMap<String, EioSessionState>,
    rooms: HashMap<String, RoomState>,
    next_actor_seed: u32,
}

struct EioSessionState {
    sink: ClientSink,
    nsp_connections: BTreeMap<String, String>,
}

pub struct RealtimeHub {
    inner: Mutex<HubInner>,
    pub stroke_stream: crate::realtime::tscr_stroke_stream::TscrStrokeStreamBroker,
}

impl Default for RealtimeHub {
    fn default() -> Self {
        Self::new()
    }
}

impl RealtimeHub {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HubInner {
                next_actor_seed: 1,
                ..HubInner::default()
            }),
            stroke_stream: crate::realtime::tscr_stroke_stream::TscrStrokeStreamBroker::new(),
        }
    }

    pub fn open_eio_session(&self, eio_sid: &str, sink: ClientSink) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.eio_sessions.insert(
                eio_sid.to_string(),
                EioSessionState {
                    sink,
                    nsp_connections: BTreeMap::new(),
                },
            );
        }
    }

    pub fn close_eio_session(&self, eio_sid: &str) {
        let mut outgoing: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            let Some(session) = guard.eio_sessions.remove(eio_sid) else {
                return;
            };
            for (_, conn_id) in session.nsp_connections {
                Self::remove_connection_locked(&mut guard, &conn_id, &mut outgoing);
            }
        }
        flush_outgoing(&outgoing);
    }

    pub fn drain_polling_payload(&self, eio_sid: &str) -> Option<String> {
        let sink = {
            let guard = self.inner.lock().ok()?;
            guard.eio_sessions.get(eio_sid)?.sink.clone()
        };
        let parts = sink.drain_polling_frames()?;
        if parts.is_empty() {
            Some(EioPacket::Noop.encode_text())
        } else {
            Some(parts.join("\x1e"))
        }
    }

    pub fn handle_sio_packet(&self, eio_sid: &str, pkt: SioPacket, binaries: &[Vec<u8>]) {
        let mut outgoing: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            let nsp = normalize_nsp(&pkt.nsp);
            match pkt.kind {
                crate::realtime::sio::packet::SioPacketKind::Connect => {
                    self.handle_connect_locked(&mut guard, eio_sid, &nsp, &pkt, &mut outgoing);
                }
                crate::realtime::sio::packet::SioPacketKind::Disconnect => {
                    if let Some(sess) = guard.eio_sessions.get_mut(eio_sid) {
                        if let Some(conn_id) = sess.nsp_connections.remove(&nsp) {
                            Self::remove_connection_locked(&mut guard, &conn_id, &mut outgoing);
                        }
                    }
                }
                crate::realtime::sio::packet::SioPacketKind::Event
                | crate::realtime::sio::packet::SioPacketKind::BinaryEvent => {
                    self.handle_event_locked(
                        &mut guard,
                        eio_sid,
                        &nsp,
                        &pkt,
                        binaries,
                        &mut outgoing,
                    );
                }
                _ => {}
            }
        }
        flush_outgoing(&outgoing);
    }

    fn handle_connect_locked(
        &self,
        guard: &mut HubInner,
        eio_sid: &str,
        nsp: &str,
        pkt: &SioPacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(sess_sink) = guard.eio_sessions.get(eio_sid).map(|s| s.sink.clone()) else {
            return;
        };
        if !matches!(nsp, "/" | "/studio-live" | "/studio-live-collab") {
            let err_wire = format!(
                "4{}",
                SioPacket::connect_error(nsp, "Invalid namespace").encode()
            );
            outgoing.push((sess_sink, vec![OutboundFrame::TextPacket(err_wire)]));
            return;
        }
        if let Some(existing) = guard
            .eio_sessions
            .get(eio_sid)
            .and_then(|s| s.nsp_connections.get(nsp).cloned())
        {
            let wire = format!(
                "4{}",
                SioPacket::connect(nsp, Some(json!({ "sid": existing }))).encode()
            );
            outgoing.push((sess_sink, vec![OutboundFrame::TextPacket(wire)]));
            return;
        }
        let conn_id = format!("sio_{}", random_uuid_v4());
        let user_id = pkt
            .data
            .as_ref()
            .and_then(|d| d.get("userId").or_else(|| d.get("actorId")))
            .and_then(Value::as_str)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("guest_{conn_id}"));
        let display_name = pkt
            .data
            .as_ref()
            .and_then(|d| d.get("userName").or_else(|| d.get("name")))
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(64).collect::<String>())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "작가".to_string());

        guard.connections.insert(
            conn_id.clone(),
            ConnectionEntry {
                connection_id: conn_id.clone(),
                eio_sid: eio_sid.to_string(),
                nsp: nsp.to_string(),
                user_id,
                display_name,
                rooms: BTreeSet::new(),
                held_locks: BTreeSet::new(),
                signal_rate_history: VecDeque::new(),
                sink: sess_sink.clone(),
            },
        );
        if let Some(sess) = guard.eio_sessions.get_mut(eio_sid) {
            sess.nsp_connections
                .insert(nsp.to_string(), conn_id.clone());
        }
        let ok_pkt = SioPacket::connect(nsp, Some(json!({ "sid": conn_id })));
        outgoing.push((
            sess_sink,
            vec![OutboundFrame::TextPacket(format!("4{}", ok_pkt.encode()))],
        ));
    }

    fn handle_event_locked(
        &self,
        guard: &mut HubInner,
        eio_sid: &str,
        nsp: &str,
        pkt: &SioPacket,
        binaries: &[Vec<u8>],
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(conn_id) = guard
            .eio_sessions
            .get(eio_sid)
            .and_then(|s| s.nsp_connections.get(nsp).cloned())
        else {
            return;
        };
        let Some((event_name, args)) = pkt.event_name_and_args() else {
            return;
        };
        let payload = args.first().cloned().unwrap_or(Value::Null);
        let sender_sink = match guard.connections.get(&conn_id) {
            Some(c) => c.sink.clone(),
            None => return,
        };

        let ack_value = match event_name {
            "studio:join" => Self::on_join_locked(guard, &conn_id, &payload, outgoing),
            "studio:leave" => Self::on_leave_locked(guard, &conn_id, &payload, outgoing),
            "studio:lock" | "studio:unlock" => Self::on_lock_locked(
                guard,
                &conn_id,
                event_name == "studio:lock",
                &payload,
                outgoing,
            ),
            "studio:cursor" | "studio:presence" | "studio:chat" | "studio:cut-focus" => {
                Self::on_room_broadcast_locked(guard, &conn_id, event_name, &payload, outgoing)
            }
            "studio:signal" | "studio:voice:signal" | "studio:direct:relay" => {
                Self::on_signal_locked(guard, &conn_id, event_name, &payload, outgoing)
            }
            "studio:crdt:binary:update" | "studio:crdt:binary:sync" | "studio:strokes:tscr" => {
                self.on_crdt_binary_locked(guard, &conn_id, event_name, &payload, binaries, outgoing)
            }
            _ => json!({ "ok": false, "error": "UNKNOWN_EVENT" }),
        };

        if let Some(ack_id) = pkt.id {
            let ack_wire = format!("4{}", SioPacket::ack(nsp, ack_id, vec![ack_value]).encode());
            outgoing.push((sender_sink, vec![OutboundFrame::TextPacket(ack_wire)]));
        }
    }

    fn on_join_locked(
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
        room.members.insert(conn_id.to_string());
        let state_version = room.crdt.state_version;
        let locks: Value = serde_json::to_value(&room.cut_locks).unwrap_or(json!({}));
        let peer_ids: Vec<String> = room.members.iter().cloned().collect();

        if let Some(conn) = guard.connections.get_mut(conn_id) {
            conn.rooms.insert(room_key.clone());
        }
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
        let joined_ev = SioPacket::event(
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
        Self::queue_room_except(guard, &peer_ids, Some(conn_id), joined_ev, outgoing);
        json!({
            "ok": true,
            "connectionId": conn_id,
            "workId": work_id,
            "peers": peers,
            "locks": locks,
            "stateVersion": state_version,
        })
    }

    fn on_leave_locked(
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
        }
        if let Some(room) = guard.rooms.get_mut(&room_key) {
            room.members.remove(conn_id);
            room.cut_locks.retain(|_, owner| owner != conn_id);
            let members: Vec<String> = room.members.iter().cloned().collect();
            let room_empty = room.members.is_empty();
            let left_ev = SioPacket::event(
                &nsp,
                None,
                "studio:peer-left",
                vec![json!({ "workId": work_id, "connectionId": conn_id })],
            );
            Self::queue_room_except(guard, &members, None, left_ev, outgoing);
            if room_empty {
                guard.rooms.remove(&room_key);
            }
        }
        json!({ "ok": true, "workId": work_id })
    }

    fn on_lock_locked(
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
        let ev = SioPacket::event(
            &nsp,
            None,
            if acquire {
                "studio:locked"
            } else {
                "studio:unlocked"
            },
            vec![json!({ "workId": work_id, "cutId": cut_id, "connectionId": conn_id })],
        );
        Self::queue_room_except(guard, &members, Some(conn_id), ev, outgoing);
        json!({ "ok": true, "workId": work_id, "cutId": cut_id, "locked": acquire })
    }

    fn on_room_broadcast_locked(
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
        let ev = SioPacket::event(&nsp, None, event_name, vec![Value::Object(stamped)]);
        Self::queue_room_except(guard, &members, Some(conn_id), ev, outgoing);
        json!({ "ok": true })
    }

    fn on_signal_locked(
        guard: &mut HubInner,
        conn_id: &str,
        event_name: &str,
        payload: &Value,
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
            let targets = match verify_same_room_delivery(
                &sender_rooms,
                &relay.work_id,
                members,
                Some(&relay.target_connection_id),
            ) {
                Ok(list) => list.into_iter().map(str::to_string).collect::<Vec<_>>(),
                Err(err) => {
                    return json!({ "ok": false, "code": err.code(), "message": err.message() })
                }
            };
            let stamped = build_stamped_direct_relay_event(&relay, conn_id, &display_name);
            let ev = SioPacket::event(&nsp, None, event_name, vec![stamped]);
            Self::queue_room_except(guard, &targets, Some(conn_id), ev, outgoing);
            return json!({ "ok": true });
        }

        let sig = match validate_signal_payload(payload) {
            Ok(v) => v,
            Err(err) => return json!({ "ok": false, "code": err.code(), "message": err.message() }),
        };
        let room_key = room_key_for_work(&sig.work_id);
        let Some(members) = guard.rooms.get(&room_key).map(|r| &r.members) else {
            return json!({ "ok": false, "code": "ROOM_JOIN_REQUIRED" });
        };
        let targets = match verify_same_room_delivery(
            &sender_rooms,
            &sig.work_id,
            members,
            sig.target_connection_id.as_deref(),
        ) {
            Ok(list) => list.into_iter().map(str::to_string).collect::<Vec<_>>(),
            Err(err) => return json!({ "ok": false, "code": err.code(), "message": err.message() }),
        };
        let stamped = build_stamped_signal_event(&sig, conn_id, &display_name);
        let ev = SioPacket::event(&nsp, None, event_name, vec![stamped]);
        Self::queue_room_except(guard, &targets, Some(conn_id), ev, outgoing);
        json!({ "ok": true })
    }

    fn on_crdt_binary_locked(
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
        if decode_tscr_envelope(&raw_bytes).is_err() {
            return json!({ "ok": false, "code": "INVALID_TSCR_ENVELOPE" });
        }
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
        let reply_diff = match room.crdt.record_tscr_update(&raw_bytes, now_ms) {
            Ok(opt) => opt,
            Err(err) => {
                return json!({ "ok": false, "code": "CRDT_REJECTED", "message": err.to_string() })
            }
        };
        let state_version = room.crdt.state_version;
        let members: Vec<String> = room.members.iter().cloned().collect();

        if let Some(diff_bytes) = reply_diff {
            let sync_header = SioPacket {
                kind: crate::realtime::sio::packet::SioPacketKind::BinaryEvent,
                attachments: 1,
                nsp: nsp.clone(),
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
            let relay_header = SioPacket {
                kind: crate::realtime::sio::packet::SioPacketKind::BinaryEvent,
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
            .encode();
            for pid in &members {
                if pid == conn_id {
                    continue;
                }
                if let Some(peer) = guard.connections.get(pid) {
                    outgoing.push((
                        peer.sink.clone(),
                        vec![OutboundFrame::BinaryEventWithAttachment {
                            header_sio_text: relay_header.clone(),
                            binary: raw_bytes.clone(),
                        }],
                    ));
                }
            }
            if event_name == crate::realtime::tscr_stroke_stream::STUDIO_STROKES_TSCR_EVENT {
                let _ = self.stroke_stream.fanout_raw_ws_tscr(work_id, &raw_bytes, None);
            }
        }
        json!({ "ok": true, "stateVersion": state_version })
    }

    /// HTTP 또는 순수 WebSocket 스트로크 경로에서 확정된 `TSCR` 바이너리 프레임을 모든 룸 피어에 즉시 팬아웃한다.
    pub fn fanout_external_tscr_stroke(
        &self,
        work_id: &str,
        sender_actor: &str,
        tscr_bytes: &[u8],
        except_raw_session: Option<&str>,
    ) -> usize {
        let raw_cnt = self.stroke_stream.fanout_raw_ws_tscr(work_id, tscr_bytes, except_raw_session);
        let mut outgoing: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        if let Ok(mut guard) = self.inner.lock() {
            let room_key = room_key_for_work(work_id);
            if let Some(room) = guard.rooms.get_mut(&room_key) {
                let _ = room.crdt.record_tscr_update(tscr_bytes, unix_timestamp_ms());
                let sv = room.crdt.state_version;
                let members: Vec<String> = room.members.iter().cloned().collect();
                for pid in &members {
                    if let Some(peer) = guard.connections.get(pid) {
                        let hdr = SioPacket {
                            kind: crate::realtime::sio::packet::SioPacketKind::BinaryEvent,
                            attachments: 1,
                            nsp: peer.nsp.clone(),
                            id: None,
                            data: Some(json!(["studio:strokes:tscr", { "workId": work_id, "senderActorId": sender_actor, "stateVersion": sv, "data": { "_placeholder": true, "num": 0 } }])),
                        }.encode();
                        outgoing.push((peer.sink.clone(), vec![OutboundFrame::BinaryEventWithAttachment { header_sio_text: hdr, binary: tscr_bytes.to_vec() }]));
                    }
                }
            }
        }
        let sio_cnt = outgoing.len();
        flush_outgoing(&outgoing);
        raw_cnt + sio_cnt
    }

    fn queue_room_except(
        guard: &HubInner,
        member_ids: &[String],
        except_conn_id: Option<&str>,
        pkt: SioPacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let wire = format!("4{}", pkt.encode());
        for pid in member_ids {
            if except_conn_id == Some(pid.as_str()) {
                continue;
            }
            if let Some(peer) = guard.connections.get(pid) {
                outgoing.push((
                    peer.sink.clone(),
                    vec![OutboundFrame::TextPacket(wire.clone())],
                ));
            }
        }
    }

    fn remove_connection_locked(
        guard: &mut HubInner,
        conn_id: &str,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(conn) = guard.connections.remove(conn_id) else {
            return;
        };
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
                let left_ev = SioPacket::event(
                    &conn.nsp,
                    None,
                    "studio:peer-left",
                    vec![json!({ "workId": work_id, "connectionId": conn_id })],
                );
                Self::queue_room_except(guard, &members, None, left_ev, outgoing);
                if room_empty {
                    guard.rooms.remove(&room_key);
                }
            }
        }
    }
}

fn extract_crdt_bytes(payload: &Value, binaries: &[Vec<u8>]) -> Option<Vec<u8>> {
    if !binaries.is_empty() {
        for val in [payload.get("data"), payload.get("envelope"), Some(payload)]
            .into_iter()
            .flatten()
        {
            if let Some(bytes) = resolve_binary_placeholder(val, binaries) {
                return Some(bytes);
            }
        }
        return binaries.first().cloned();
    }
    if let Some(b64) = payload.get("payloadBase64").and_then(Value::as_str) {
        return base64_std_decode(b64.trim());
    }
    if let Some(arr) = payload.get("bytes").and_then(Value::as_array) {
        let mut out = Vec::with_capacity(arr.len());
        for v in arr {
            let byte = u8::try_from(v.as_u64()?).ok()?;
            out.push(byte);
        }
        return Some(out);
    }
    None
}

fn flush_outgoing(outgoing: &[(ClientSink, Vec<OutboundFrame>)]) {
    for (sink, frames) in outgoing {
        let _ = sink.send_frames(frames);
    }
}
