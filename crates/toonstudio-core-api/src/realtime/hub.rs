#![forbid(unsafe_code)]
//! Socket.IO v5 네임스페이스·방·잠금·WebRTC 시그널·`TSCR` CRDT 동기화 중앙 허브.

use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use crate::aes_gcm::VerifiedSession;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::realtime::acoustic_binding::resolve_connect_verified_session;
use crate::realtime::crdt_bridge::CrdtRoomState;
use crate::realtime::native_wire::{normalize_nsp, NativePacket, NativePacketKind};
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::sink::{ClientSink, OutboundFrame};
use crate::realtime::{
    crdt_node_load::CrdtNodeLoadTracker,
    crdt_protocol::{
        dispatch_crdt_wire_event_with_admission_at_ms, is_crdt_wire_event, map_store_error,
        sync_crdt_node_load_counts_locked, CrdtStoreError, CrdtWireState,
    },
    crdt_state::{pre_admit_crdt_operation, CrdtPreAdmission},
    lock_leases::{dispatch_lock_lease_event_at_ms, is_lock_lease_event, LockLeaseState},
    pg17_adapters::{
        apply_pre_join_auth_locked, prepare_pre_join_auth, PreJoinAuthOutcome, RoomAuthorizer,
    },
    project_space::ProjectSpaceRegistry,
    room_types::{RateLimitLedger, RoomConnectionMeta, SioHandlerAck},
    screen_voice::{dispatch_room_parity_event_with_remote_locked, is_room_parity_event},
};

#[derive(Clone)]
pub(crate) struct ConnectionEntry {
    pub(crate) connection_id: String,
    pub(super) eio_sid: String,
    pub(crate) nsp: String,
    pub(crate) user_id: String,
    pub(crate) display_name: String,
    pub(crate) session_version: Option<i64>,
    pub(crate) session_expires_at_ms: Option<u64>,
    pub(crate) rooms: BTreeSet<String>,
    pub(super) held_locks: BTreeSet<(String, String)>,
    pub(super) signal_rate_history: VecDeque<u64>,
    pub(crate) meta: RoomConnectionMeta,
    pub(crate) sink: ClientSink,
}

pub(crate) struct RoomState {
    pub(crate) members: BTreeSet<String>,
    pub(super) cut_locks: HashMap<String, String>,
    pub(crate) crdt: CrdtRoomState,
}

impl RoomState {
    pub(super) fn new(actor_seed: u32) -> Self {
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
    pub(super) next_actor_seed: u32,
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
}

fn flush_outgoing(outgoing: &[(ClientSink, Vec<OutboundFrame>)]) {
    for (sink, frames) in outgoing {
        let _ = sink.send_frames(frames);
    }
}
