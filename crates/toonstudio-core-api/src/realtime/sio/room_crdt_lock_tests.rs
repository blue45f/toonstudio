#![forbid(unsafe_code)]
//! CRDT `binary-v1`/`base64-v4` 협상·동기화·업데이트 및 잠금 v2 임대 프로토콜 단위 테스트.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::realtime::crdt_bridge::{
    decode_tscr_envelope, encode_tscr_envelope, TscrKind, YjsStateVector, YjsSyncMessage,
};
use crate::realtime::sio::crdt_protocol::{
    dispatch_crdt_wire_event_at_ms, CrdtApplyUpdateInput, CrdtApplyUpdateOutput,
    CrdtPersistenceStore, CrdtStoreError, CrdtSyncPayload, STUDIO_CRDT_BINARY_REMOTE_EVENT,
    STUDIO_CRDT_BINARY_SYNC_EVENT, STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES,
    STUDIO_CRDT_BINARY_UPDATE_EVENT, STUDIO_CRDT_SYNC_EVENT, STUDIO_CRDT_UPDATE_EVENT,
    STUDIO_CRDT_WIRE_SELECT_EVENT,
};
use crate::realtime::sio::lock_leases::{
    dispatch_lock_lease_event_at_ms, STUDIO_LIVE_LOCK_RELEASE_EVENT,
    STUDIO_LIVE_LOCK_REQUEST_EVENT, STUDIO_LIVE_LOCK_UPDATE_EVENT,
};
use crate::realtime::sio::packet::{SioPacket, SioPacketKind};
use crate::realtime::sio::room_types::{
    is_valid_rfc_uuid, ParticipantCapabilities, ParticipantRole, SioHandlerAck,
};
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::realtime::ws::handshake::{base64_std_decode, base64_std_encode};

const BASE_MS: u64 = 1_760_000_000_000;

struct Peer {
    eio_sid: String,
    conn_id: String,
    sink: ClientSink,
}

impl Peer {
    fn connect(hub: &RealtimeHub, eio_sid: &str, user_id: &str, name: &str) -> Self {
        let sink = ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new())));
        hub.open_eio_session(eio_sid, sink.clone());
        hub.handle_sio_packet(
            eio_sid,
            SioPacket::connect(
                "/studio-live",
                Some(json!({ "userId": user_id, "userName": name })),
            ),
            &[],
        );
        let frames = sink.drain_polling_frames().expect("connect frames");
        let pkt = SioPacket::decode(frames[0].strip_prefix('4').expect("eio 4")).expect("sio");
        let conn_id = pkt.data.expect("data")["sid"]
            .as_str()
            .expect("sid")
            .to_string();
        Self {
            eio_sid: eio_sid.to_string(),
            conn_id,
            sink,
        }
    }

    fn set_auth(&self, hub: &RealtimeHub, role: ParticipantRole, edit: bool) {
        assert!(hub.set_connection_participant_auth(
            &self.conn_id,
            role,
            ParticipantCapabilities {
                view: true,
                comment: edit,
                edit,
                manage_members: matches!(role, ParticipantRole::Owner | ParticipantRole::Admin),
            },
        ));
    }

    fn join(&self, hub: &RealtimeHub, work_id: &str) -> Value {
        hub.handle_sio_packet(
            &self.eio_sid,
            SioPacket::event(
                "/studio-live",
                Some(1),
                "studio:join",
                vec![json!({ "workId": work_id, "clientInstanceId": format!("i-{}", self.conn_id) })],
            ),
            &[],
        );
        let frames = self.sink.drain_polling_frames().expect("join frames");
        let pkt = SioPacket::decode(frames.last().expect("ack").strip_prefix('4').expect("eio 4"))
            .expect("sio ack");
        pkt.data.expect("ack data")[0].clone()
    }

    fn drain_raw(&self) -> Vec<String> {
        self.sink.drain_polling_frames().unwrap_or_default()
    }

    fn drain_events(&self) -> Vec<(String, Value, Vec<Vec<u8>>)> {
        let frames = self.drain_raw();
        let mut out = Vec::new();
        let mut idx = 0;
        while idx < frames.len() {
            if let Some(rest) = frames[idx].strip_prefix('4') {
                if let Ok(pkt) = SioPacket::decode(rest) {
                    if let Some((ev, args)) = pkt.event_name_and_args() {
                        let mut bins = Vec::new();
                        if pkt.kind == SioPacketKind::BinaryEvent {
                            for _ in 0..pkt.attachments {
                                idx += 1;
                                if let Some(b64) = frames.get(idx).and_then(|f| f.strip_prefix('b'))
                                {
                                    bins.push(base64_std_decode(b64).expect("bin b64"));
                                }
                            }
                        }
                        out.push((ev.to_string(), args.first().cloned().unwrap_or(Value::Null), bins));
                    }
                }
            }
            idx += 1;
        }
        out
    }

    fn crdt_at(
        &self,
        hub: &RealtimeHub,
        ev: &str,
        payload: Value,
        bins: &[Vec<u8>],
        now_ms: u64,
    ) -> SioHandlerAck {
        let mut broadcasts = Vec::new();
        let ack = {
            let mut guard = hub.inner.lock().expect("lock");
            dispatch_crdt_wire_event_at_ms(
                &mut guard,
                &self.conn_id,
                ev,
                &payload,
                bins,
                now_ms,
                &mut broadcasts,
            )
        };
        for (sink, frames) in broadcasts {
            let _ = sink.send_frames(&frames);
        }
        ack
    }

    fn crdt_json(&self, hub: &RealtimeHub, ev: &str, payload: Value, bins: &[Vec<u8>], now_ms: u64) -> Value {
        match self.crdt_at(hub, ev, payload, bins, now_ms) {
            SioHandlerAck::Json(v) => v,
            SioHandlerAck::Binary { .. } => panic!("expected json ack"),
        }
    }

    fn lock_at(&self, hub: &RealtimeHub, ev: &str, payload: Value, now_ms: u64) -> Value {
        let mut outgoing = Vec::new();
        let ack = {
            let mut guard = hub.inner.lock().expect("lock");
            dispatch_lock_lease_event_at_ms(
                &mut guard,
                &self.conn_id,
                ev,
                &payload,
                now_ms,
                &mut outgoing,
            )
        };
        for (sink, frames) in outgoing {
            let _ = sink.send_frames(&frames);
        }
        ack
    }
}

struct LargeDiffMockStore {
    diff: Vec<u8>,
}

impl CrdtPersistenceStore for LargeDiffMockStore {
    fn is_durable(&self) -> bool {
        true
    }

    fn sync_bytes(
        &self,
        _work_id: &str,
        _state_vector: &[u8],
        _reader_capabilities: &[String],
    ) -> Result<CrdtSyncPayload, CrdtStoreError> {
        Ok(CrdtSyncPayload {
            diff: self.diff.clone(),
            server_state_vector: vec![0x01, 0x01, 0x07],
            server_sequence: 7,
            required_reader_capabilities: vec![],
        })
    }

    fn apply_update(&self, _input: &CrdtApplyUpdateInput) -> Result<CrdtApplyUpdateOutput, CrdtStoreError> {
        Err(CrdtStoreError::Internal)
    }
}

fn select_binary(hub: &RealtimeHub, peer: &Peer, work_id: &str, epoch: &str) -> Value {
    peer.crdt_json(
        hub,
        STUDIO_CRDT_WIRE_SELECT_EVENT,
        json!({
            "protocolVersion": 8,
            "wireVersion": 1,
            "workId": work_id,
            "format": "binary-v1",
            "selectionEpoch": epoch,
        }),
        &[],
        BASE_MS,
    )
}

#[test]
fn crdt_wire_select_binary_sync_update_idempotency_and_rbac_parity() {
    let hub = RealtimeHub::new();
    assert!(!hub.has_durable_crdt_store());
    let editor = Peer::connect(&hub, "e-c1", "u-ed", "Ed");
    let bin_peer = Peer::connect(&hub, "e-c2", "u-bp", "BinPeer");
    let legacy_peer = Peer::connect(&hub, "e-c3", "u-lp", "LegacyPeer");
    let viewer = Peer::connect(&hub, "e-c4", "u-vw", "Viewer");
    editor.set_auth(&hub, ParticipantRole::Editor, true);
    bin_peer.set_auth(&hub, ParticipantRole::Editor, true);
    legacy_peer.set_auth(&hub, ParticipantRole::Editor, true);

    let join_ed = editor.join(&hub, "w-crdt");
    let epoch_ed = join_ed["crdtWireSelectionEpoch"].as_str().expect("epoch").to_string();
    assert!(is_valid_rfc_uuid(&epoch_ed));
    assert_eq!(join_ed["crdtWireFormats"], json!(["binary-v1", "base64-v4"]));
    assert_eq!(join_ed["lockProtocolVersion"], json!(2));
    assert_eq!(join_ed["lockRevisionVersion"], json!(1));
    assert_eq!(join_ed["lockSnapshotRevision"], json!("0"));

    let join_bp = bin_peer.join(&hub, "w-crdt");
    let epoch_bp = join_bp["crdtWireSelectionEpoch"].as_str().expect("epoch").to_string();
    let _ = legacy_peer.join(&hub, "w-crdt");
    let join_vw = viewer.join(&hub, "w-crdt");
    let epoch_vw = join_vw["crdtWireSelectionEpoch"].as_str().expect("epoch").to_string();
    for p in [&editor, &bin_peer, &legacy_peer, &viewer] {
        let _ = p.drain_raw();
    }

    // Must reject binary:v1 ops before studio:crdt:wire:select.
    let raw_update = b"yjs-stroke-alpha".to_vec();
    let env_update = encode_tscr_envelope(TscrKind::Update, &raw_update).expect("enc");
    assert_eq!(&env_update[8..10], &[0x00, 0x18]);
    let u1 = random_uuid_v4();
    let before_select = editor.crdt_json(
        &hub,
        STUDIO_CRDT_BINARY_UPDATE_EVENT,
        json!({
            "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
            "updateId": u1, "clientSequence": 1, "update": { "_placeholder": true, "num": 0 }
        }),
        std::slice::from_ref(&env_update),
        BASE_MS,
    );
    assert_eq!(before_select["code"], json!("not_joined"));

    // Wrong epoch fails closed; valid epoch succeeds and is idempotent.
    assert_eq!(select_binary(&hub, &editor, "w-crdt", &epoch_bp)["code"], json!("not_joined"));
    let sel_ok = select_binary(&hub, &editor, "w-crdt", &epoch_ed);
    assert_eq!(sel_ok["ok"], json!(true));
    assert_eq!(sel_ok["data"]["selected"], json!(true));
    assert_eq!(sel_ok["data"]["format"], json!("binary-v1"));
    assert_eq!(select_binary(&hub, &editor, "w-crdt", &epoch_ed)["ok"], json!(true));
    assert_eq!(select_binary(&hub, &bin_peer, "w-crdt", &epoch_bp)["ok"], json!(true));
    assert_eq!(select_binary(&hub, &viewer, "w-crdt", &epoch_vw)["ok"], json!(true));

    // Cross-kind TSCR envelope and bad header flags are rejected.
    let env_sv = encode_tscr_envelope(TscrKind::StateVector, &YjsStateVector::default().encode()).expect("sv");
    assert_eq!(
        editor.crdt_json(
            &hub,
            STUDIO_CRDT_BINARY_UPDATE_EVENT,
            json!({
                "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                "updateId": random_uuid_v4(), "clientSequence": 1, "update": { "_placeholder": true, "num": 0 }
            }),
            std::slice::from_ref(&env_sv),
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );
    let mut bad_flag = env_update.clone();
    bad_flag[7] = 1;
    assert_eq!(
        editor.crdt_json(
            &hub,
            STUDIO_CRDT_BINARY_UPDATE_EVENT,
            json!({
                "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                "updateId": random_uuid_v4(), "clientSequence": 1, "update": { "_placeholder": true, "num": 0 }
            }),
            &[bad_flag],
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );

    // Viewer RBAC block even if writeContext is forged.
    assert_eq!(
        viewer.crdt_json(
            &hub,
            STUDIO_CRDT_BINARY_UPDATE_EVENT,
            json!({
                "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                "updateId": random_uuid_v4(), "clientSequence": 1,
                "update": { "_placeholder": true, "num": 0 },
                "writeContext": { "grantIds": ["forged"] }
            }),
            std::slice::from_ref(&env_update),
            BASE_MS,
        )["code"],
        json!("forbidden")
    );
    // Editor also fails closed on unverified writeContext when no scoped-write store is wired.
    assert_eq!(
        editor.crdt_json(
            &hub,
            STUDIO_CRDT_BINARY_UPDATE_EVENT,
            json!({
                "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                "updateId": random_uuid_v4(), "clientSequence": 1,
                "update": { "_placeholder": true, "num": 0 },
                "writeContext": { "grantIds": [] }
            }),
            std::slice::from_ref(&env_update),
            BASE_MS,
        )["code"],
        json!("forbidden")
    );

    // Valid binary update: exact ACK keys, legacy broadcast to room, binary remote ONLY to binary peers.
    let ack = editor.crdt_json(
        &hub,
        STUDIO_CRDT_BINARY_UPDATE_EVENT,
        json!({
            "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
            "updateId": u1, "clientSequence": 1, "update": { "_placeholder": true, "num": 0 }
        }),
        std::slice::from_ref(&env_update),
        BASE_MS,
    );
    assert_eq!(ack["ok"], json!(true));
    assert_eq!(ack["data"]["serverSequence"], json!("1"));
    assert_eq!(ack["data"]["duplicate"], json!(false));
    assert_eq!(ack["data"].as_object().expect("obj").len(), 6);
    assert!(editor.drain_events().is_empty());

    let bp_evs = bin_peer.drain_events();
    assert!(bp_evs.iter().any(|(ev, d, _)| ev == STUDIO_CRDT_UPDATE_EVENT && d["update"] == json!(base64_std_encode(&raw_update))));
    let remote_bin = bp_evs
        .iter()
        .find(|(ev, _, _)| ev == STUDIO_CRDT_BINARY_REMOTE_EVENT)
        .expect("remote binary");
    assert_eq!(remote_bin.1["protocolVersion"], json!(8));
    assert_eq!(remote_bin.1["wireVersion"], json!(1));
    assert_eq!(remote_bin.1["updateId"], json!(u1));
    assert_eq!(remote_bin.1["serverSequence"], json!("1"));
    assert_eq!(remote_bin.1["update"], json!({ "_placeholder": true, "num": 0 }));
    assert_eq!(remote_bin.2.len(), 1);
    assert_eq!(decode_tscr_envelope(&remote_bin.2[0]).expect("dec").payload, raw_update);

    let lp_evs = legacy_peer.drain_events();
    assert!(lp_evs.iter().any(|(ev, _, _)| ev == STUDIO_CRDT_UPDATE_EVENT));
    assert!(!lp_evs.iter().any(|(ev, _, _)| ev == STUDIO_CRDT_BINARY_REMOTE_EVENT));

    // Duplicate same updateId + same payload -> duplicate: true, no rebroadcast.
    let dup = editor.crdt_json(
        &hub,
        STUDIO_CRDT_BINARY_UPDATE_EVENT,
        json!({
            "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
            "updateId": u1, "clientSequence": 1, "update": { "_placeholder": true, "num": 0 }
        }),
        std::slice::from_ref(&env_update),
        BASE_MS,
    );
    assert_eq!(dup["data"]["duplicate"], json!(true));
    assert_eq!(dup["data"]["serverSequence"], json!("1"));
    assert!(bin_peer.drain_events().is_empty());

    // Same updateId + different payload -> invalid_payload conflict.
    let other_env = encode_tscr_envelope(TscrKind::Update, b"tampered-payload").expect("enc");
    assert_eq!(
        editor.crdt_json(
            &hub,
            STUDIO_CRDT_BINARY_UPDATE_EVENT,
            json!({
                "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                "updateId": u1, "clientSequence": 2, "update": { "_placeholder": true, "num": 0 }
            }),
            &[other_env],
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );

    // binary:v1 sync returns BinaryAck with fragments + stateVector placeholder.
    let sync_ack = bin_peer.crdt_at(
        &hub,
        STUDIO_CRDT_BINARY_SYNC_EVENT,
        json!({
            "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
            "requestId": "req-1", "stateVector": { "_placeholder": true, "num": 0 }
        }),
        std::slice::from_ref(&env_sv),
        BASE_MS,
    );
    let SioHandlerAck::Binary { attachments, payload, binaries } = sync_ack else {
        panic!("expected BinaryAck");
    };
    assert_eq!(attachments, 2);
    assert_eq!(payload["ok"], json!(true));
    assert_eq!(payload["data"]["fragmentCount"], json!(1));
    assert_eq!(payload["data"]["serverSequence"], json!("1"));
    assert_eq!(payload["data"]["serverStateVector"], json!({ "_placeholder": true, "num": 1 }));
    let diff_env = decode_tscr_envelope(&binaries[0]).expect("diff env");
    assert_eq!(diff_env.kind, TscrKind::SyncDiff);
    assert_eq!(
        YjsSyncMessage::decode(&diff_env.payload).expect("yjs"),
        YjsSyncMessage::SyncStep2(raw_update.clone())
    );
    let sv_env = decode_tscr_envelope(&binaries[1]).expect("sv env");
    assert_eq!(sv_env.kind, TscrKind::StateVector);

    // Real Socket.IO BinaryAck roundtrip over hub.handle_sio_packet (polling).
    hub.handle_sio_packet(
        &bin_peer.eio_sid,
        SioPacket {
            kind: SioPacketKind::BinaryEvent,
            attachments: 1,
            nsp: "/studio-live".to_string(),
            id: Some(77),
            data: Some(json!([
                STUDIO_CRDT_BINARY_SYNC_EVENT,
                {
                    "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
                    "requestId": "req-wire", "stateVector": { "_placeholder": true, "num": 0 }
                }
            ])),
        },
        std::slice::from_ref(&env_sv),
    );
    let raw_ack = bin_peer.drain_raw();
    assert_eq!(raw_ack.len(), 3);
    assert!(raw_ack[0].starts_with("462-/studio-live,77["));
    assert!(raw_ack[1].starts_with('b') && raw_ack[2].starts_with('b'));

    // End-to-end handle_sio_packet binary update emits ACK and relays remote:binary:v1.
    let u2 = random_uuid_v4();
    let env2 = encode_tscr_envelope(TscrKind::Update, b"ordered-ack-first").expect("enc2");
    hub.handle_sio_packet(
        &editor.eio_sid,
        SioPacket {
            kind: SioPacketKind::BinaryEvent, attachments: 1, nsp: "/studio-live".to_string(), id: Some(88),
            data: Some(json!([STUDIO_CRDT_BINARY_UPDATE_EVENT, { "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt", "updateId": u2, "clientSequence": 2, "update": { "_placeholder": true, "num": 0 } }])),
        },
        &[env2],
    );
    assert!(editor.drain_raw()[0].starts_with("43/studio-live,88["));
    assert!(bin_peer.drain_events().iter().any(|(ev, d, _)| ev == STUDIO_CRDT_BINARY_REMOTE_EVENT && d["updateId"] == json!(u2)));

    // Multi-fragment binary sync via injected store seam.
    let big_diff = vec![0xAB; STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES + 200];
    hub.set_crdt_store(Arc::new(LargeDiffMockStore { diff: big_diff.clone() }));
    assert!(hub.has_durable_crdt_store());
    let SioHandlerAck::Binary { attachments, payload, binaries } = bin_peer.crdt_at(
        &hub,
        STUDIO_CRDT_BINARY_SYNC_EVENT,
        json!({
            "protocolVersion": 8, "wireVersion": 1, "workId": "w-crdt",
            "requestId": "req-big", "stateVector": { "_placeholder": true, "num": 0 }
        }),
        &[env_sv],
        BASE_MS,
    ) else {
        panic!("expected multi-fragment BinaryAck");
    };
    assert_eq!(attachments, 3);
    assert_eq!(payload["data"]["fragmentCount"], json!(2));
    assert_eq!(payload["data"]["totalBytes"], json!(big_diff.len()));
    let mut joined = Vec::new();
    joined.extend_from_slice(&binaries[0]);
    joined.extend_from_slice(&binaries[1]);
    assert_eq!(decode_tscr_envelope(&joined).expect("reassemble").payload, big_diff);
}

#[test]
fn crdt_base64_fallback_and_reconnect_shared_quota() {
    let hub = RealtimeHub::new();
    let ed = Peer::connect(&hub, "e-b1", "u-b1", "Ed");
    let peer = Peer::connect(&hub, "e-b2", "u-b2", "Peer");
    let vw = Peer::connect(&hub, "e-b3", "u-b3", "View");
    ed.set_auth(&hub, ParticipantRole::Editor, true);
    let _ = ed.join(&hub, "w-b64");
    let _ = peer.join(&hub, "w-b64");
    let _ = vw.join(&hub, "w-b64");
    let _ = ed.drain_events();
    let _ = peer.drain_events();

    let raw = b"base64-stroke-payload";
    let b64 = base64_std_encode(raw);
    let u1 = random_uuid_v4();
    assert_eq!(
        vw.crdt_json(
            &hub,
            STUDIO_CRDT_UPDATE_EVENT,
            json!({ "protocolVersion": 8, "workId": "w-b64", "updateId": random_uuid_v4(), "clientSequence": 1, "update": b64 }),
            &[],
            BASE_MS,
        )["code"],
        json!("forbidden")
    );
    let ack = ed.crdt_json(
        &hub,
        STUDIO_CRDT_UPDATE_EVENT,
        json!({ "protocolVersion": 8, "workId": "w-b64", "updateId": u1, "clientSequence": 1, "update": b64 }),
        &[],
        BASE_MS,
    );
    assert_eq!(ack["ok"], json!(true));
    assert_eq!(ack["data"]["serverSequence"], json!("1"));
    assert!(ack["data"]["serverStateVector"].as_str().is_some());
    let peer_evs = peer.drain_events();
    assert_eq!(peer_evs.len(), 1);
    assert_eq!(peer_evs[0].0, STUDIO_CRDT_UPDATE_EVENT);
    assert_eq!(peer_evs[0].1["update"], json!(b64));

    let sv_b64 = base64_std_encode(&YjsStateVector::default().encode());
    let sync = peer.crdt_json(
        &hub,
        STUDIO_CRDT_SYNC_EVENT,
        json!({ "protocolVersion": 8, "workId": "w-b64", "requestId": "sr-1", "stateVector": sv_b64 }),
        &[],
        BASE_MS,
    );
    assert_eq!(sync["ok"], json!(true));
    assert_eq!(sync["data"]["chunkCount"], json!(1));
    assert_eq!(sync["data"]["serverSequence"], json!("1"));
    let diff = base64_std_decode(sync["data"]["chunks"][0].as_str().expect("chunk")).expect("dec");
    assert_eq!(YjsSyncMessage::decode(&diff).expect("yjs"), YjsSyncMessage::SyncStep2(raw.to_vec()));

    // Non-canonical base64 rejected (trailing non-zero bits).
    assert_eq!(
        peer.crdt_json(
            &hub,
            STUDIO_CRDT_SYNC_EVENT,
            json!({ "protocolVersion": 8, "workId": "w-b64", "requestId": "sr-bad", "stateVector": "AB==" }),
            &[],
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );

    // Sync quota 30/60s survives disconnect/reconnect for same userId.
    for i in 0..29 {
        assert_eq!(
            peer.crdt_json(
                &hub,
                STUDIO_CRDT_SYNC_EVENT,
                json!({ "protocolVersion": 8, "workId": "w-b64", "requestId": format!("sr-{i}"), "stateVector": sv_b64 }),
                &[],
                BASE_MS + i,
            )["ok"],
            json!(true)
        );
    }
    hub.close_eio_session(&peer.eio_sid);
    let peer2 = Peer::connect(&hub, "e-b2-re", "u-b2", "Peer");
    let _ = peer2.join(&hub, "w-b64");
    assert_eq!(
        peer2.crdt_json(
            &hub,
            STUDIO_CRDT_SYNC_EVENT,
            json!({ "protocolVersion": 8, "workId": "w-b64", "requestId": "sr-over", "stateVector": sv_b64 }),
            &[],
            BASE_MS + 100,
        )["code"],
        json!("rate_limited")
    );
}

#[test]
fn lock_lease_acquire_renew_conflict_stale_release_expiry_and_disconnect() {
    let hub = RealtimeHub::new();
    assert!(!hub.has_durable_lock_store());
    let alice = Peer::connect(&hub, "e-l1", "u-al", "Alice");
    let bob = Peer::connect(&hub, "e-l2", "u-bo", "Bob");
    let viewer = Peer::connect(&hub, "e-l3", "u-vw", "Viewer");
    alice.set_auth(&hub, ParticipantRole::Editor, true);
    bob.set_auth(&hub, ParticipantRole::Editor, true);
    let _ = alice.join(&hub, "w-lk");
    let _ = bob.join(&hub, "w-lk");
    let _ = viewer.join(&hub, "w-lk");
    for p in [&alice, &bob, &viewer] {
        let _ = p.drain_events();
    }

    // Viewer RBAC & strict schema checks.
    let vw_req = random_uuid_v4();
    let vw_res = viewer.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": vw_req, "leaseMs": 10_000 }),
        BASE_MS,
    );
    assert_eq!(vw_res["ok"], json!(false));
    assert_eq!(vw_res["code"], json!("forbidden"));
    assert_eq!(vw_res["decision"], json!("denied"));
    assert_eq!(vw_res["requestId"], json!(vw_req));

    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "studio-acoustic:z1", "protocolVersion": 2, "requestId": random_uuid_v4() }),
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );
    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2 }),
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );
    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p1", "renewLeaseId": "l1" }),
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );
    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": random_uuid_v4(), "revision": "1" }),
            BASE_MS,
        )["code"],
        json!("invalid_payload")
    );

    // Acquire page:p1 by Alice.
    let req1 = random_uuid_v4();
    let acq = alice.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": req1, "leaseMs": 10_000 }),
        BASE_MS,
    );
    assert_eq!(acq["ok"], json!(true));
    assert_eq!(acq["data"]["decision"], json!("acquired"));
    assert_eq!(acq["data"]["requestId"], json!(req1));
    let lease1 = acq["data"]["lock"]["leaseId"].as_str().expect("lease1").to_string();
    assert_eq!(acq["data"]["lock"]["revision"], json!("1"));
    assert_eq!(alice.drain_events()[0].0, STUDIO_LIVE_LOCK_UPDATE_EVENT);
    assert_eq!(bob.drain_events()[0].1["action"], json!("acquired"));

    // Fresh v2 request from same owner without renewLeaseId fails as lock_stale.
    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 10_000 }),
            BASE_MS + 100,
        )["code"],
        json!("lock_stale")
    );

    // Hierarchical conflict: Bob cannot lock layer:p1:l1 while Alice holds page:p1, but can lock page:p2.
    let conf = bob.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "layer:p1:l1", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 10_000 }),
        BASE_MS + 200,
    );
    assert_eq!(conf["code"], json!("lock_conflict"));
    assert_eq!(conf["lock"]["ownerConnectionId"], json!(alice.conn_id));
    assert_eq!(
        bob.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p2", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 10_000 }),
            BASE_MS + 250,
        )["data"]["lock"]["revision"],
        json!("2")
    );

    // Renew rotates leaseId (L1 -> L2) and bumps revision (2 -> 3).
    let renew = alice.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": random_uuid_v4(), "renewLeaseId": lease1, "leaseMs": 10_000 }),
        BASE_MS + 500,
    );
    let lease2 = renew["data"]["lock"]["leaseId"].as_str().expect("lease2").to_string();
    assert_ne!(lease1, lease2);
    assert_eq!(renew["data"]["lock"]["revision"], json!("3"));

    // Stale renewal & wrong-owner/stale release are fail-closed without broadcasting.
    assert_eq!(
        alice.lock_at(
            &hub,
            STUDIO_LIVE_LOCK_REQUEST_EVENT,
            json!({ "workId": "w-lk", "resourceId": "page:p1", "protocolVersion": 2, "requestId": random_uuid_v4(), "renewLeaseId": lease1, "leaseMs": 10_000 }),
            BASE_MS + 600,
        )["code"],
        json!("lock_stale")
    );
    let _ = alice.drain_events();
    let _ = bob.drain_events();
    let bad_rel = alice.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_RELEASE_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p1", "leaseId": lease1, "requestId": random_uuid_v4() }),
        BASE_MS + 700,
    );
    assert_eq!(bad_rel["ok"], json!(true));
    assert_eq!(bad_rel["data"]["released"], json!(false));
    assert!(bad_rel["data"].get("revision").is_none());
    assert!(bob.drain_events().is_empty());

    // Exact release succeeds and broadcasts revision 4.
    let rel_req = random_uuid_v4();
    let good_rel = alice.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_RELEASE_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p1", "leaseId": lease2, "requestId": rel_req }),
        BASE_MS + 800,
    );
    assert_eq!(good_rel["data"]["released"], json!(true));
    assert_eq!(good_rel["data"]["revision"], json!("4"));
    let rel_ev = bob.drain_events().pop().expect("release event");
    assert_eq!(rel_ev.0, STUDIO_LIVE_LOCK_UPDATE_EVENT);
    assert_eq!(rel_ev.1["action"], json!("released"));
    assert_eq!(rel_ev.1["releaseRequestId"], json!(rel_req));
    assert_eq!(rel_ev.1["revision"], json!("4"));

    // Expiry purge allows Alice to take Bob's expired page:p2 with revision past expiry bump (5 -> 6).
    let after_expiry = bob.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p2", "protocolVersion": 2, "requestId": random_uuid_v4(), "renewLeaseId": "missing", "leaseMs": 10_000 }),
        BASE_MS + 11_000,
    );
    assert_eq!(after_expiry["code"], json!("lock_stale"));
    let taken = alice.lock_at(
        &hub,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p2", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 10_000 }),
        BASE_MS + 11_100,
    );
    assert_eq!(taken["data"]["lock"]["revision"], json!("6"));

    // Disconnect & leave use wall-clock unix_timestamp_ms() inside close_eio_session / handle_sio_packet.
    let wall_now = crate::crypto::unix_timestamp_ms();
    let live_acq = alice.lock_at(
        &hub, STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "page:p2", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 20_000 }),
        wall_now,
    );
    assert_eq!(live_acq["ok"], json!(true));
    let _ = bob.drain_events();
    hub.close_eio_session(&alice.eio_sid);
    let disc_evs = bob.drain_events();
    assert!(disc_evs.iter().any(|(ev, d, _)| ev == STUDIO_LIVE_LOCK_UPDATE_EVENT && d["action"] == json!("released") && d["resourceId"] == json!("page:p2")));

    let carol = Peer::connect(&hub, "e-l4", "u-ca", "Carol");
    carol.set_auth(&hub, ParticipantRole::Editor, true);
    let _ = carol.join(&hub, "w-lk");
    let bob_acq = bob.lock_at(
        &hub, STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({ "workId": "w-lk", "resourceId": "element:p3:e1", "protocolVersion": 2, "requestId": random_uuid_v4(), "leaseMs": 20_000 }),
        wall_now,
    );
    assert_eq!(bob_acq["ok"], json!(true));
    let _ = carol.drain_events();
    hub.handle_sio_packet(&bob.eio_sid, SioPacket::event("/studio-live", Some(9), "studio:leave", vec![json!({ "workId": "w-lk" })]), &[]);
    let leave_evs = carol.drain_events();
    assert!(leave_evs.iter().any(|(ev, d, _)| ev == STUDIO_LIVE_LOCK_UPDATE_EVENT && d["action"] == json!("released") && d["resourceId"] == json!("element:p3:e1")));
}
