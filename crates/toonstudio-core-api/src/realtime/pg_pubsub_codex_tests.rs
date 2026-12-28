#![forbid(unsafe_code)]
//! PR #4338 사후 Codex P1/P2 회귀 테스트(원격 CRDT 반영, 원격 방 멤버 검증, 수신 큐 오버플로).

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::extract_sid;
use crate::realtime::crdt_bridge::{encode_tscr_envelope, TscrKind, YjsStateVector};
use crate::realtime::pg_pubsub_room_rpc::{
    enqueue_and_wait_room_member, resolve_room_member_reply, try_enqueue_notification,
    ListenerQueueHealth, PendingRoomQueries,
};
use crate::realtime::pg_pubsub_wire::{
    decode_notification_payload, encode_cluster_envelope, ClusterEnvelope, DecodedNotification,
    EncodedClusterMessage, ListenerLifecycleStatus, ListenerStatusTracker, RoomBroadcastPayload,
    RoomMemberQueryPayload, RoomMemberReplyPayload,
    STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS,
};
use crate::realtime::sio::crdt_protocol::{
    STUDIO_CRDT_BINARY_REMOTE_EVENT, STUDIO_CRDT_UPDATE_EVENT,
};
use crate::realtime::sio::crdt_state::execute_sync_locked;
use crate::realtime::sio::packet::{SioPacket, SioPacketKind};
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::realtime::ws::handshake::base64_std_encode;

#[test]
fn remote_crdt_updates_apply_once_and_survive_resync_without_cross_room_pollution() {
    let hub = RealtimeHub::new();
    hub.open_eio_session("eio-b", ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(
        "eio-b",
        SioPacket::connect("/studio-live", Some(json!({ "userId": "ub" }))),
        &[],
    );
    let _conn_b = extract_sid(&hub, "eio-b");
    hub.handle_sio_packet(
        "eio-b",
        SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w-sync" })]),
        &[],
    );
    let _ = hub.drain_polling_payload("eio-b");

    // 1) 같은 updateId로 도착한 JSON + binary-v1 원격 브로드캐스트는 정확히 1회만 반영된다.
    let raw_update = vec![0u8, 0u8];
    let tscr_env = encode_tscr_envelope(TscrKind::Update, &raw_update).unwrap();
    let json_pkt = SioPacket::event(
        "/studio-live",
        None,
        STUDIO_CRDT_UPDATE_EVENT,
        vec![json!({
            "protocolVersion": 8,
            "workId": "w-sync",
            "updateId": "11111111-1111-4111-8111-111111111111",
            "serverSequence": "1",
            "update": base64_std_encode(&raw_update),
        })],
    );
    hub.deliver_remote_room_broadcast(
        "/studio-live",
        RoomBroadcastPayload {
            room_key: "work:w-sync".into(),
            except_conn_id: None,
            target_conn_ids: None,
            binary_room_only: false,
            work_id: Some("w-sync".into()),
            sio_text: json_pkt.encode(),
            binary_base64: None,
        },
    );
    let bin_pkt = SioPacket {
        kind: SioPacketKind::BinaryEvent,
        attachments: 1,
        nsp: "/studio-live".into(),
        id: None,
        data: Some(json!([
            STUDIO_CRDT_BINARY_REMOTE_EVENT,
            {
                "protocolVersion": 8,
                "wireVersion": 1,
                "workId": "w-sync",
                "updateId": "11111111-1111-4111-8111-111111111111",
                "serverSequence": "1",
                "update": { "_placeholder": true, "num": 0 },
            }
        ])),
    };
    hub.deliver_remote_room_broadcast(
        "/studio-live",
        RoomBroadcastPayload {
            room_key: "work:w-sync".into(),
            except_conn_id: None,
            target_conn_ids: None,
            binary_room_only: true,
            work_id: Some("w-sync".into()),
            sio_text: bin_pkt.encode(),
            binary_base64: Some(base64_std_encode(&tscr_env)),
        },
    );

    // 2) updateId 없는 구형 TSCR 바이너리 업데이트는 페이로드 해시로 중복 반영을 막는다.
    let raw_tscr_2 = encode_tscr_envelope(TscrKind::Update, &[1u8, 2u8, 3u8]).unwrap();
    let legacy_bin = SioPacket {
        kind: SioPacketKind::BinaryEvent,
        attachments: 1,
        nsp: "/studio-live".into(),
        id: None,
        data: Some(json!([
            "studio:crdt:binary:update",
            {
                "workId": "w-sync",
                "fromConnectionId": "remote-a",
                "stateVersion": 2,
                "data": { "_placeholder": true, "num": 0 },
            }
        ])),
    };
    let payload_2 = RoomBroadcastPayload {
        room_key: "work:w-sync".into(),
        except_conn_id: None,
        target_conn_ids: None,
        binary_room_only: false,
        work_id: None,
        sio_text: legacy_bin.encode(),
        binary_base64: Some(base64_std_encode(&raw_tscr_2)),
    };
    hub.deliver_remote_room_broadcast("/studio-live", payload_2.clone());
    hub.deliver_remote_room_broadcast("/studio-live", payload_2);

    // 3) room_key와 workId가 불일치하는 위조 메시지는 room.crdt에 반영하지 않는다.
    let forged = RoomBroadcastPayload {
        room_key: "work:other".into(),
        except_conn_id: None,
        target_conn_ids: None,
        binary_room_only: false,
        work_id: Some("w-sync".into()),
        sio_text: legacy_bin.encode(),
        binary_base64: Some(base64_std_encode(
            &encode_tscr_envelope(TscrKind::Update, &[9u8, 9u8]).unwrap(),
        )),
    };
    hub.deliver_remote_room_broadcast("/studio-live", forged);

    let mut guard = hub.inner.lock().unwrap();
    let room = guard.rooms.get("work:w-sync").unwrap();
    assert_eq!(room.crdt.state_version, 2);
    let sync = execute_sync_locked(&mut guard, "w-sync", &YjsStateVector::default().encode(), &[])
        .unwrap();
    assert!(!sync.diff.is_empty());
}

#[test]
fn remote_targeted_delivery_enforces_room_membership_and_rpc_roundtrip() {
    let q = ClusterEnvelope::room_member_query(
        "/studio-live",
        "rust_node_a",
        RoomMemberQueryPayload {
            request_id: "req-1".into(),
            room_key: "work:w-1".into(),
            target_connection_id: "sio_remote".into(),
        },
    );
    assert!(q.is_type_consistent());
    let q_json = match encode_cluster_envelope(&q, true, 8_000).unwrap() {
        EncodedClusterMessage::DirectNotify(s) => s,
        other => panic!("unexpected {other:?}"),
    };
    assert_eq!(
        decode_notification_payload(&q_json, "rust_node_b", 8_000).unwrap(),
        DecodedNotification::Direct(q)
    );
    let r = ClusterEnvelope::room_member_reply(
        "/studio-live",
        "rust_node_b",
        RoomMemberReplyPayload {
            request_id: "req-1".into(),
            in_room: true,
        },
    );
    assert!(r.is_type_consistent());

    let pending: PendingRoomQueries = Arc::new(Mutex::new(HashMap::new()));
    let p_reply = Arc::clone(&pending);
    let responder = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(15));
        resolve_room_member_reply(&p_reply, "req-false", false);
        resolve_room_member_reply(&p_reply, "req-true", true);
    });
    assert!(enqueue_and_wait_room_member(&pending, "req-true".into(), 500, || true).unwrap());
    assert!(!enqueue_and_wait_room_member(&pending, "req-false".into(), 40, || true).unwrap());
    responder.join().unwrap();

    // 수신 노드에서도 대상 연결이 같은 방 멤버인지 재검증한다.
    let hub = RealtimeHub::new();
    hub.open_eio_session("eio-a", ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.open_eio_session("eio-b", ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(
        "eio-a",
        SioPacket::connect("/studio-live", Some(json!({ "userId": "ua" }))),
        &[],
    );
    hub.handle_sio_packet(
        "eio-b",
        SioPacket::connect("/studio-live", Some(json!({ "userId": "ub" }))),
        &[],
    );
    let conn_a = extract_sid(&hub, "eio-a");
    let conn_b = extract_sid(&hub, "eio-b");
    hub.handle_sio_packet(
        "eio-a",
        SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w-1" })]),
        &[],
    );
    hub.handle_sio_packet(
        "eio-b",
        SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w-2" })]),
        &[],
    );
    let _ = hub.drain_polling_payload("eio-a");
    let _ = hub.drain_polling_payload("eio-b");

    assert!(hub.has_local_room_member("/studio-live", "work:w-1", &conn_a));
    assert!(!hub.has_local_room_member("/studio-live", "work:w-1", &conn_b));
    assert!(!hub.has_local_room_member("/", "work:w-1", &conn_a));

    let sig_pkt = SioPacket::event(
        "/studio-live",
        None,
        "studio:signal",
        vec![json!({ "workId": "w-1", "kind": "offer" })],
    );
    hub.deliver_remote_room_broadcast(
        "/studio-live",
        RoomBroadcastPayload {
            room_key: "work:w-1".into(),
            except_conn_id: None,
            target_conn_ids: Some(vec![conn_a.clone(), conn_b.clone()]),
            binary_room_only: false,
            work_id: None,
            sio_text: sig_pkt.encode(),
            binary_base64: None,
        },
    );
    assert!(hub.drain_polling_payload("eio-a").unwrap().contains("studio:signal"));
    assert!(!hub.drain_polling_payload("eio-b").unwrap().contains("studio:signal"));
}

#[test]
fn notification_queue_overflow_transitions_active_listener_to_stale_and_counts_drops() {
    let mut tracker =
        ListenerStatusTracker::new(STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS).unwrap();
    tracker.mark_active();
    assert_eq!(tracker.status(1_000), ListenerLifecycleStatus::Active);
    let status = Arc::new(Mutex::new(tracker));
    let health = ListenerQueueHealth::new();

    let (tx, _rx) = tokio::sync::mpsc::channel::<u8>(1);
    assert!(try_enqueue_notification(&tx, 1, &status, &health));
    assert_eq!(status.lock().unwrap().status(1_000), ListenerLifecycleStatus::Active);
    assert_eq!(health.dropped_count(), 0);

    // 큐 포화 시 무음 폐기하지 않고 Stale로 전환하며 유실 횟수를 기록한다.
    assert!(!try_enqueue_notification(&tx, 2, &status, &health));
    assert_eq!(health.dropped_count(), 1);
    assert_eq!(health.overflow_event_count(), 1);
    assert_eq!(status.lock().unwrap().status(1_000), ListenerLifecycleStatus::Stale);
    assert!(health.take_overflowed());
    assert!(!health.take_overflowed());

    status.lock().unwrap().mark_closed();
    status.lock().unwrap().mark_overflow();
    assert_eq!(status.lock().unwrap().status(1_000), ListenerLifecycleStatus::Closed);
}
