#![forbid(unsafe_code)]
//! Socket.IO v5 네임스페이스·방·잠금·WebRTC 시그널·`TSCR` CRDT 동기화 중앙 허브.

use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use crate::aes_gcm::VerifiedSession;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::realtime::crdt_bridge::CrdtRoomState;
use crate::realtime::signal::relay::{
    build_stamped_direct_relay_event, build_stamped_signal_event, check_signal_rate_limit,
    room_key_for_work, validate_direct_relay_payload, validate_signal_payload,
    verify_same_room_delivery,
};
use crate::realtime::acoustic_binding::resolve_connect_verified_session;
use crate::realtime::native_wire::{normalize_nsp, NativePacket, NativePacketKind};
use crate::realtime::{
    crdt_node_load::CrdtNodeLoadTracker,
    crdt_protocol::{
        cleanup_crdt_wire_connection_locked, cleanup_crdt_wire_for_work_locked,
        clear_crdt_receipts_for_empty_room_locked, dispatch_crdt_wire_event_with_admission_at_ms,
        is_crdt_wire_event, issue_join_crdt_wire_epoch_locked, map_store_error,
        sync_crdt_node_load_counts_locked, CrdtStoreError, CrdtWireState,
        STUDIO_CRDT_SUPPORTED_WIRE_FORMATS,
    },
    crdt_state::{pre_admit_crdt_operation, CrdtPreAdmission},
    lock_leases::{
        dispatch_lock_lease_event_at_ms, is_lock_lease_event, lock_snapshot_json_locked,
        release_connection_locks_locked, LockLeaseState, STUDIO_LIVE_LOCK_PROTOCOL_VERSION,
        STUDIO_LIVE_LOCK_REVISION_VERSION,
    },
    pg17_adapters::{
        apply_pre_join_auth_locked, prepare_pre_join_auth, PreJoinAuthOutcome, RoomAuthorizer,
    },
    project_space::{cleanup_project_space_connection_locked, ProjectSpaceRegistry},
    room_types::{ack_err, canonical_join_data, RateLimitLedger, RoomConnectionMeta, SioHandlerAck},
    screen_voice::{
        cleanup_ephemeral_room_state_locked, dispatch_room_parity_event_with_remote_locked,
        emit_disconnect_ephemeral_cleanup_locked, is_room_parity_event,
    },
};
use crate::realtime::sink::{ClientSink, OutboundFrame};
use crate::realtime::ws::frame::{encode_server_frame, OpCode};

#[derive(Clone)]
pub(crate) struct ConnectionEntry {
    pub(crate) connection_id: String,
    eio_sid: String,
    pub(crate) nsp: String,
    pub(crate) user_id: String,
    pub(crate) display_name: String,
    pub(crate) session_version: Option<i64>,
    pub(crate) session_expires_at_ms: Option<u64>,
    pub(crate) rooms: BTreeSet<String>,
    held_locks: BTreeSet<(String, String)>,
    signal_rate_history: VecDeque<u64>,
    pub(crate) meta: RoomConnectionMeta,
    pub(crate) sink: ClientSink,
}

pub(crate) struct RoomState {
    pub(crate) members: BTreeSet<String>,
    cut_locks: HashMap<String, String>,
    pub(crate) crdt: CrdtRoomState,
}

impl RoomState {
    fn new(actor_seed: u32) -> Self {
        Self {
            members: BTreeSet::new(),
            cut_locks: HashMap::new(),
            crdt: CrdtRoomState::new(actor_seed),
        }
    }

    #[cfg(test)]
    pub(crate) fn new_for_test(actor_seed: u32) -> Self {
        Self::new(actor_seed)
    }
}

#[derive(Default)]
pub(crate) struct HubInner {
    pub(crate) connections: HashMap<String, ConnectionEntry>,
    pub(crate) eio_sessions: HashMap<String, LiveSessionState>,
    pub(crate) rooms: HashMap<String, RoomState>,
    pub(crate) auth_session_secret: Option<Arc<str>>,
    pub(crate) voice_enabled: bool,
    pub(crate) rate_limits: RateLimitLedger,
    pub(crate) project_spaces: ProjectSpaceRegistry,
    pub(crate) crdt_wire: CrdtWireState,
    pub(crate) lock_leases: LockLeaseState,
    pub(crate) room_authorizer: Option<Arc<dyn RoomAuthorizer>>,
    pub(crate) pg_pubsub: Option<Arc<crate::realtime::pg_pubsub::StudioLivePgPubSub>>,
    next_actor_seed: u32,
}

pub(crate) struct LiveSessionState {
    pub(crate) sink: ClientSink,
    pub(crate) verified_session: Option<VerifiedSession>,
    pub(crate) nsp_connections: BTreeMap<String, String>,
}

pub struct RealtimeHub {
    pub(crate) inner: Mutex<HubInner>,
    pub(crate) node_load: Arc<CrdtNodeLoadTracker>,
    pub stroke_stream: crate::realtime::tscr_stroke_stream::TscrStrokeStreamBroker,
}

impl Default for RealtimeHub {
    fn default() -> Self {
        Self::new()
    }
}

impl RealtimeHub {
    pub fn new() -> Self {
        let node_load = Arc::new(CrdtNodeLoadTracker::new());
        Self {
            inner: Mutex::new(HubInner {
                next_actor_seed: 1,
                crdt_wire: CrdtWireState::with_node_load(Arc::clone(&node_load)),
                ..HubInner::default()
            }),
            node_load,
            stroke_stream: crate::realtime::tscr_stroke_stream::TscrStrokeStreamBroker::new(),
        }
    }

    /// 단일 인스턴스 `RealtimeHub`에 실제 연결·입장한 소켓의 `(work_id, user_id, connection_id)` 일치 여부를 확인한다.
    pub fn has_room_member_connection(
        &self,
        work_id: &str,
        user_id: &str,
        connection_id: &str,
    ) -> bool {
        if work_id.trim().is_empty() || user_id.trim().is_empty() || connection_id.trim().is_empty()
        {
            return false;
        }
        let Ok(guard) = self.inner.lock() else {
            return false;
        };
        let room_key = room_key_for_work(work_id);
        guard.connections.get(connection_id).is_some_and(|conn| {
            conn.user_id == user_id
                && conn.rooms.contains(&room_key)
                && guard
                    .rooms
                    .get(&room_key)
                    .is_some_and(|room| room.members.contains(connection_id))
        })
    }

    pub fn close_live_session(&self, session_id: &str) {
        let mut outgoing: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            let Some(session) = guard.eio_sessions.remove(session_id) else {
                return;
            };
            for (_, conn_id) in session.nsp_connections {
                Self::remove_connection_locked(&mut guard, &conn_id, &mut outgoing);
            }
        }
        flush_outgoing(&outgoing);
    }

    #[cfg(test)]
    pub(crate) fn drain_captured_payload_for_test(&self, session_id: &str) -> Option<String> {
        let sink = {
            let guard = self.inner.lock().ok()?;
            guard.eio_sessions.get(session_id)?.sink.clone()
        };
        let parts = sink.drain_captured_texts()?;
        Some(parts.join("\n"))
    }

    pub fn handle_native_packet(&self, session_id: &str, pkt: NativePacket, binaries: &[Vec<u8>]) {
        let nsp = normalize_nsp(&pkt.nsp);
        let pre_join = prepare_pre_join_auth(self, session_id, &nsp, &pkt);
        let remote_target = self.verify_remote_room_target_if_needed(session_id, &nsp, &pkt);
        let (crdt_admitted, crdt_backpressured, _crdt_op_guard) =
            match pre_admit_crdt_operation(&self.node_load, &pkt, unix_timestamp_ms()) {
                CrdtPreAdmission::None => (false, false, None),
                CrdtPreAdmission::Admitted(op_guard) => (true, false, Some(op_guard)),
                CrdtPreAdmission::Backpressure => (false, true, None),
            };

        let mut outgoing: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            match pkt.kind {
                NativePacketKind::Connect => {
                    self.handle_connect_locked(&mut guard, session_id, &nsp, &pkt, &mut outgoing);
                }
                NativePacketKind::Disconnect => {
                    if let Some(sess) = guard.eio_sessions.get_mut(session_id) {
                        if let Some(conn_id) = sess.nsp_connections.remove(&nsp) {
                            Self::remove_connection_locked(&mut guard, &conn_id, &mut outgoing);
                        }
                    }
                }
                NativePacketKind::Event => {
                    self.handle_event_locked(
                        &mut guard,
                        session_id,
                        &nsp,
                        &pkt,
                        binaries,
                        pre_join,
                        remote_target,
                        crdt_admitted,
                        crdt_backpressured,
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
        session_id: &str,
        nsp: &str,
        pkt: &NativePacket,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(sess_sink) = guard.eio_sessions.get(session_id).map(|s| s.sink.clone()) else {
            return;
        };
        if !matches!(nsp, "/" | "/studio-live" | "/studio-live-collab") {
            let err_wire = NativePacket::connect_error(nsp, "Invalid namespace").encode_text();
            outgoing.push((sess_sink, vec![OutboundFrame::TextPacket(err_wire)]));
            return;
        }
        if let Some(existing) = guard
            .eio_sessions
            .get(session_id)
            .and_then(|s| s.nsp_connections.get(nsp).cloned())
        {
            let wire = NativePacket::connect(nsp, Some(json!({ "sid": existing }))).encode_text();
            outgoing.push((sess_sink, vec![OutboundFrame::TextPacket(wire)]));
            return;
        }
        let conn_id = format!("live_{}", random_uuid_v4());
        let verified_auth = resolve_connect_verified_session(
            pkt.data.as_ref(),
            guard
                .eio_sessions
                .get(session_id)
                .and_then(|s| s.verified_session.as_ref()),
            guard.auth_session_secret.as_deref(),
            unix_timestamp_ms(),
        );
        let (user_id, session_version, session_expires_at_ms) = match verified_auth {
            Some(v) => (
                v.user_id,
                i64::try_from(v.session_version).ok().filter(|&sv| sv > 0),
                Some(v.expires_at_ms),
            ),
            None => (
                pkt.data
                    .as_ref()
                    .and_then(|d| d.get("userId").or_else(|| d.get("actorId")))
                    .and_then(Value::as_str)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| format!("guest_{conn_id}")),
                None,
                None,
            ),
        };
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
                eio_sid: session_id.to_string(),
                nsp: nsp.to_string(),
                user_id,
                display_name,
                session_version,
                session_expires_at_ms,
                rooms: BTreeSet::new(),
                held_locks: BTreeSet::new(),
                signal_rate_history: VecDeque::new(),
                meta: RoomConnectionMeta::new(&conn_id),
                sink: sess_sink.clone(),
            },
        );
        if let Some(sess) = guard.eio_sessions.get_mut(session_id) {
            sess.nsp_connections
                .insert(nsp.to_string(), conn_id.clone());
        }
        if let Some(ps) = guard.pg_pubsub.as_ref() { ps.ensure_namespace(nsp); }
        sync_crdt_node_load_counts_locked(guard);
        let ok_pkt = NativePacket::connect(nsp, Some(json!({ "sid": conn_id })));
        outgoing.push((
            sess_sink,
            vec![OutboundFrame::TextPacket(ok_pkt.encode_text())],
        ));
    }

    #[allow(clippy::too_many_arguments)]
    fn handle_event_locked(
        &self,
        guard: &mut HubInner,
        session_id: &str,
        nsp: &str,
        pkt: &NativePacket,
        binaries: &[Vec<u8>],
        pre_join: Option<PreJoinAuthOutcome>,
        verified_remote_target: Option<(String, String)>,
        crdt_admitted: bool,
        crdt_backpressured: bool,
        outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
    ) {
        let Some(conn_id) = guard
            .eio_sessions
            .get(session_id)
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
        if let Some(outcome) = pre_join {
            if let Err(err) =
                apply_pre_join_auth_locked(guard, &conn_id, event_name, &payload, outcome)
            {
                if let Some(ack_id) = pkt.id {
                    outgoing.push((sender_sink, vec![OutboundFrame::TextPacket(NativePacket::ack(nsp, ack_id, vec![err]).encode_text())]));
                }
                return;
            }
        }

        let mut deferred_broadcasts: Vec<(ClientSink, Vec<OutboundFrame>)> = Vec::new();
        let ack_value = match event_name {
            "studio:join" => SioHandlerAck::Json(Self::on_join_locked(guard, &conn_id, &payload, outgoing)),
            "studio:leave" => SioHandlerAck::Json(Self::on_leave_locked(guard, &conn_id, &payload, outgoing)),
            "studio:lock" | "studio:unlock" => SioHandlerAck::Json(Self::on_lock_locked(guard, &conn_id, event_name == "studio:lock", &payload, outgoing)),
            "studio:cursor" | "studio:presence" | "studio:chat" | "studio:cut-focus" => SioHandlerAck::Json(Self::on_room_broadcast_locked(guard, &conn_id, event_name, &payload, outgoing)),
            "studio:signal" | "studio:voice:signal" | "studio:direct:relay" => SioHandlerAck::Json(Self::on_signal_locked(guard, &conn_id, event_name, &payload, verified_remote_target.as_ref(), outgoing)),
            "studio:crdt:binary:update" | "studio:crdt:binary:sync" => SioHandlerAck::Json(self.on_crdt_binary_locked(guard, &conn_id, event_name, &payload, binaries, outgoing)),
            ev if is_crdt_wire_event(ev) => {
                if crdt_backpressured {
                    SioHandlerAck::Json(map_store_error(CrdtStoreError::Backpressure))
                } else {
                    dispatch_crdt_wire_event_with_admission_at_ms(
                        guard,
                        &conn_id,
                        ev,
                        &payload,
                        binaries,
                        unix_timestamp_ms(),
                        crdt_admitted,
                        &mut deferred_broadcasts,
                    )
                }
            }
            ev if is_lock_lease_event(ev) => SioHandlerAck::Json(dispatch_lock_lease_event_at_ms(guard, &conn_id, ev, &payload, unix_timestamp_ms(), outgoing)),
            ev if is_room_parity_event(ev) => SioHandlerAck::Json(dispatch_room_parity_event_with_remote_locked(guard, &conn_id, ev, &payload, verified_remote_target.as_ref(), outgoing)),
            _ => SioHandlerAck::Json(json!({ "ok": false, "error": "UNKNOWN_EVENT" })),
        };
        if let Some(ack_id) = pkt.id {
            let frame = match ack_value {
                SioHandlerAck::Json(val) => {
                    OutboundFrame::TextPacket(NativePacket::ack(nsp, ack_id, vec![val]).encode_text())
                }
                SioHandlerAck::Binary { attachments, payload, binaries } => {
                    let refs: Vec<&[u8]> = binaries.iter().map(Vec::as_slice).collect();
                    let encoded = (attachments == binaries.len())
                        .then(|| NativePacket::ack(nsp, ack_id, vec![payload]).encode_binary_frame(&refs))
                        .and_then(Result::ok);
                    match encoded {
                        Some(bytes) => OutboundFrame::BinaryPacket { ws_payload: Bytes::from(bytes) },
                        None => OutboundFrame::TextPacket(NativePacket::ack(nsp, ack_id, vec![json!({ "ok": false, "code": "INTERNAL_WIRE_ERROR" })]).encode_text()),
                    }
                }
            };
            outgoing.push((sender_sink, vec![frame]));
        }
        outgoing.extend(deferred_broadcasts);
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
        let ev = NativePacket::event(&nsp, None, event_name, vec![Value::Object(stamped)]);
        Self::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), ev, outgoing);
        crate::http_types::json_ok()
    }

    fn on_signal_locked(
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

    fn remove_connection_locked(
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

fn flush_outgoing(outgoing: &[(ClientSink, Vec<OutboundFrame>)]) {
    for (sink, frames) in outgoing {
        let _ = sink.send_frames(frames);
    }
}
