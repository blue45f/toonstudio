#![forbid(unsafe_code)]
//! PostgreSQL `LISTEN`/`NOTIFY` pub/sub 설정·채널·엔벨로프·중복제거·수명주기·fail-closed 단위 테스트.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use serde_json::json;

use crate::config::{
    CoreRuntimeMode, ServerConfig, StudioLiveClusterAdapterConfig,
    STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX,
};
use crate::realtime::pg_pubsub::StudioLivePgPubSub;
use crate::realtime::pg_pubsub_wire::{
    channel_for_namespace, decode_attachment_envelope, decode_notification_payload,
    encode_cluster_envelope, format_attachment_header, format_inline_header,
    AcousticBindQueryPayload, AcousticBindReplyPayload, AcousticInvalidatePayload, ClusterEnvelope,
    DecodedNotification, EncodedClusterMessage, ListenerLifecycleStatus, ListenerStatusTracker,
    RoomBroadcastPayload, CLEANUP_ATTACHMENTS_SQL, DELETE_ATTACHMENT_BY_ID_SQL,
    ENVELOPE_TYPE_ACOUSTIC_INVALIDATE, ENVELOPE_TYPE_ROOM_BROADCAST, INSERT_ATTACHMENT_SQL,
    PG_NOTIFY_SQL, POSTGRES_CHANNEL_IDENTIFIER_MAX_BYTES, PREFLIGHT_CATALOG_SQL,
    PREFLIGHT_SELECT_ATTACHMENT_SQL, SELECT_ATTACHMENT_SQL, STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
    STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS, STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
    STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL, STUDIO_LIVE_REQUIRED_NAMESPACES,
};
use crate::realtime::sio::acoustic_binding::{
    AcousticBindingLookup, AcousticCoreBinding, STUDIO_ACOUSTIC_CONVERSATION_EVENT,
};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::realtime::ws::handshake::base64_std_encode;
use crate::routes::CoreState;
use crate::storage::InMemoryStorage;

#[test]
fn namespace_registration_is_not_blocked_by_full_publish_queue() {
    use super::{next_active_event, record_namespace, ActiveLoopEvent, PubSubCommand};
    use std::collections::BTreeSet;
    use std::time::Duration;
    use tokio::sync::{mpsc, Notify};

    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build()
        .expect("test runtime");
    runtime.block_on(async {
        let mut tracker = ListenerStatusTracker::new(
            STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS,
        )
        .expect("tracker");
        tracker.mark_active();
        let status = Mutex::new(tracker);
        let shutdown = Notify::new();
        let changed = Notify::new();
        let desired = Mutex::new(BTreeSet::new());
        let (_notif_tx, mut notif_rx) = mpsc::channel(1);
        let (command_tx, mut command_rx) = mpsc::channel(1);
        let envelope = ClusterEnvelope::room_broadcast(
            "/studio-live",
            "rust_node_a",
            RoomBroadcastPayload {
                room_key: "work:w1".into(),
                except_conn_id: None,
                target_conn_ids: None,
                binary_room_only: false,
                work_id: None,
                sio_text: r#"2/studio-live,["studio:chat:message",{"text":"test"}]"#.into(),
                binary_base64: None,
            },
        );
        assert!(command_tx.try_send(PubSubCommand::Publish(envelope)).is_ok());
        assert_eq!(command_tx.capacity(), 0);

        record_namespace(&desired, &changed, "one".into());
        record_namespace(&desired, &changed, "two".into());
        assert_eq!(
            *desired.lock().unwrap(),
            BTreeSet::from(["one".to_string(), "two".to_string()])
        );
        let event = tokio::time::timeout(
            Duration::from_secs(1),
            next_active_event(&status, &shutdown, &changed, &mut notif_rx, &mut command_rx),
        )
        .await
        .expect("namespace reconciliation must not wait on the publish queue");
        assert!(matches!(event, ActiveLoopEvent::NamespacesChanged));
        record_namespace(&desired, &changed, "one".into());

        let event = tokio::time::timeout(
            Duration::from_secs(1),
            next_active_event(&status, &shutdown, &changed, &mut notif_rx, &mut command_rx),
        )
        .await
        .expect("the original publication must remain available");
        assert!(matches!(event, ActiveLoopEvent::Cmd(Some(PubSubCommand::Publish(_)))));
    });
}

fn cfg_from_pairs(pairs: &[(&str, &str)]) -> Result<ServerConfig, crate::config::ConfigError> {
    ServerConfig::from_env_map(|k| {
        pairs
            .iter()
            .find(|(key, _)| *key == k)
            .map(|(_, val)| (*val).to_string())
    })
}

#[test]
fn config_validates_adapter_mode_url_pool_max_inline_binary_and_pg17_runtime() {
    let default_cfg = cfg_from_pairs(&[]).expect("default cfg");
    assert_eq!(
        default_cfg.studio_live_cluster_adapter,
        StudioLiveClusterAdapterConfig::Memory
    );
    assert!(!default_cfg.studio_live_multi_instance);

    let mem_cfg = cfg_from_pairs(&[("STUDIO_LIVE_CLUSTER_ADAPTER", "memory")]).expect("mem");
    assert_eq!(
        mem_cfg.studio_live_cluster_adapter,
        StudioLiveClusterAdapterConfig::Memory
    );
    assert!(!mem_cfg.studio_live_multi_instance);

    for bad_mode in ["redis", "MEMORY", "postgres-pooler", "unknown"] {
        let err = cfg_from_pairs(&[("STUDIO_LIVE_CLUSTER_ADAPTER", bad_mode)]).unwrap_err();
        assert_eq!(err.code(), "INVALID_STUDIO_LIVE_ADAPTER", "mode={bad_mode}");
    }

    let missing_url = cfg_from_pairs(&[("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres")]).unwrap_err();
    assert_eq!(missing_url.code(), "INVALID_STUDIO_LIVE_ADAPTER");

    for bad_url in [
        "http://u:secret@db.example.com:5432/app?sslmode=require",
        "postgres://db.example.com:5432/app?sslmode=require",
        "postgres://u:secret@db.example.com:5432/?sslmode=require",
        "postgres://u:secret@db.example.com:5432/app?sslmode=require#frag",
        "postgres://u:secret@ep-pooler.example.com:5432/app?sslmode=require",
        "postgres://u:secret@pgbouncer.example.com:5432/app?sslmode=require",
        "postgres://u:secret@db.example.com:5432/app",
        "postgres://u:secret@db.example.com:5432/app?sslmode=disable",
        "postgres://u:secret@db.example.com:5432/app?sslmode=no-verify",
        "postgres://u:secret@db.example.com:5432/app?sslmode=prefer",
        "postgres://u:secret@db.example.com:5432/app?SSLMODE=require",
        "postgres://u:secret@db.example.com:5432/app?sslmode=require&sslmode=verify-full",
        "postgres://u:secret@db.example.com:5432/app?sslmode=require&options=foo",
        "postgres://u:secret@db.example.com:5432/app?sslmode=require&channel_binding=bogus",
    ] {
        let err = cfg_from_pairs(&[
            ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
            ("STUDIO_LIVE_POSTGRES_URL", bad_url),
        ])
        .unwrap_err();
        assert_eq!(err.code(), "INVALID_STUDIO_LIVE_ADAPTER", "url={bad_url}");
        assert!(!err.to_string().contains("secret"), "secret leaked for {bad_url}");
    }

    let prod_loopback = cfg_from_pairs(&[
        ("NODE_ENV", "production"),
        ("AUTH_SESSION_SECRET", "prod-session-secret-at-least-32-bytes!!"),
        ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
        ("STUDIO_LIVE_POSTGRES_URL", "postgres://u:pw@127.0.0.1:5432/app"),
    ])
    .unwrap_err();
    assert_eq!(prod_loopback.code(), "INVALID_STUDIO_LIVE_ADAPTER");

    for local_url in [
        concat!("postgres://u", ":localSecret", "@localhost:5432/app"),
        concat!("postgres://u", ":localSecret", "@127.0.0.1:5432/app"),
        concat!(
            "postgresql://u",
            ":localSecret",
            "@[::1]:5432/app?sslmode=disable&channel_binding=prefer",
        ),
    ] {
        let ok = cfg_from_pairs(&[
            ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
            ("STUDIO_LIVE_POSTGRES_URL", local_url),
        ])
        .expect("dev loopback allowed");
        assert!(ok.studio_live_multi_instance);
        assert!(!format!("{ok:?}").contains("localSecret"));
        let StudioLiveClusterAdapterConfig::Postgres(pg) = &ok.studio_live_cluster_adapter else {
            panic!("expected postgres config");
        };
        assert_eq!(pg.pool_max, STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX);
        assert!(!pg.inline_binary_payloads);
    }

    let secure = cfg_from_pairs(&[
        ("NODE_ENV", "production"),
        ("AUTH_SESSION_SECRET", "prod-session-secret-at-least-32-bytes!!"),
        ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
        (
            "STUDIO_LIVE_POSTGRES_URL",
            "postgres://u:p@db.internal:5432/app?sslmode=verify-full&channel_binding=require",
        ),
        ("STUDIO_LIVE_POSTGRES_POOL_MAX", "10"),
        ("STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED", "true"),
    ])
    .expect("secure prod config");
    let StudioLiveClusterAdapterConfig::Postgres(pg) = &secure.studio_live_cluster_adapter else {
        panic!("expected postgres config");
    };
    assert_eq!(pg.pool_max, 10);
    assert!(pg.inline_binary_payloads);

    for bad_pool in ["0", "1", "11", "-2", "2.5", "abc"] {
        let err = cfg_from_pairs(&[
            ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
            ("STUDIO_LIVE_POSTGRES_URL", "postgres://u:p@127.0.0.1:5432/app"),
            ("STUDIO_LIVE_POSTGRES_POOL_MAX", bad_pool),
        ])
        .unwrap_err();
        assert_eq!(err.code(), "INVALID_STUDIO_LIVE_ADAPTER", "pool={bad_pool}");
    }

    for bad_inline in ["1", "0", "TRUE", "yes"] {
        let err = cfg_from_pairs(&[
            ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
            ("STUDIO_LIVE_POSTGRES_URL", "postgres://u:p@127.0.0.1:5432/app"),
            ("STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED", bad_inline),
        ])
        .unwrap_err();
        assert_eq!(err.code(), "INVALID_STUDIO_LIVE_ADAPTER", "inline={bad_inline}");
    }

    let pg17_cfg = cfg_from_pairs(&[
        ("CORE_API_RUNTIME_MODE", "rust-pg17-runtime"),
        ("DATABASE_URL", "postgres://u:p@127.0.0.1:5432/app?sslmode=disable"),
        ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
        ("STUDIO_LIVE_POSTGRES_URL", "postgres://u:p@127.0.0.1:5432/app"),
    ])
    .expect("rust-pg17-runtime with postgres adapter should boot without partial opt-in");
    assert_eq!(pg17_cfg.runtime_mode, CoreRuntimeMode::RustPg17Runtime);
    assert!(pg17_cfg.studio_live_multi_instance);
}

#[test]
fn channel_naming_enforces_63_utf8_byte_limit() {
    assert_eq!(STUDIO_LIVE_REQUIRED_NAMESPACES, ["/", "/studio-live"]);
    assert_eq!(
        STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL,
        "toonspectrum_studio_live_preflight_v1"
    );
    assert!(STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL.len() <= POSTGRES_CHANNEL_IDENTIFIER_MAX_BYTES);
    assert_eq!(
        channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, "/").unwrap(),
        "toonspectrum:studio-live:v1#/"
    );
    assert_eq!(
        channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, "/studio-live").unwrap(),
        "toonspectrum:studio-live:v1#/studio-live"
    );
    let prefix_len = STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX.len() + 2;
    let exact_63 = format!("/{}", "a".repeat(POSTGRES_CHANNEL_IDENTIFIER_MAX_BYTES - prefix_len));
    assert_eq!(
        channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, &exact_63)
            .unwrap()
            .len(),
        63
    );
    let too_long_64 = format!("{exact_63}a");
    assert!(channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, &too_long_64).is_err());

    let utf8_over = format!("/{}", "가".repeat(12));
    assert!(utf8_over.chars().count() < 63);
    assert!(channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, &utf8_over).is_err());
    assert!(channel_for_namespace("", "/studio-live").is_err());
    assert!(channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, "studio-live").is_err());
    assert!(channel_for_namespace(STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, "/bad\nns").is_err());
}

#[test]
fn envelope_handles_direct_inline_binary_attachment_overflow_and_strict_validation() {
    let small = ClusterEnvelope::room_broadcast(
        "/studio-live",
        "rust_node_a",
        RoomBroadcastPayload {
            room_key: "work:w1".into(),
            except_conn_id: Some("sio_sender".into()),
            target_conn_ids: None,
            binary_room_only: false,
            work_id: None,
            sio_text: r#"2/studio-live,["studio:chat:message",{"text":"hello"}]"#.into(),
            binary_base64: None,
        },
    );
    let EncodedClusterMessage::DirectNotify(direct_json) = encode_cluster_envelope(
        &small,
        false,
        STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
    )
    .unwrap() else {
        panic!("expected direct notify");
    };
    assert_eq!(
        decode_notification_payload(
            &direct_json,
            "rust_node_b",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::Direct(small.clone())
    );
    assert_eq!(
        decode_notification_payload(
            &direct_json,
            "rust_node_a",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::IgnoredSelf
    );

    let big = ClusterEnvelope::room_broadcast(
        "/studio-live",
        "rust_node_a",
        RoomBroadcastPayload {
            room_key: "work:w1".into(),
            except_conn_id: None,
            target_conn_ids: None,
            binary_room_only: false,
            work_id: None,
            sio_text: "x".repeat(STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES),
            binary_base64: None,
        },
    );
    let EncodedClusterMessage::AttachmentOverflow { bytes: big_bytes } = encode_cluster_envelope(
        &big,
        false,
        STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
    )
    .unwrap() else {
        panic!("expected attachment overflow");
    };
    let attach_hdr = format_attachment_header(
        "/studio-live",
        "rust_node_a",
        ENVELOPE_TYPE_ROOM_BROADCAST,
        "42",
    );
    assert_eq!(
        decode_notification_payload(
            &attach_hdr,
            "rust_node_a",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::IgnoredSelf
    );
    assert_eq!(
        decode_notification_payload(
            &attach_hdr,
            "rust_node_b",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::AttachmentRef {
            nsp: "/studio-live".into(),
            uid: "rust_node_a".into(),
            msg_type: ENVELOPE_TYPE_ROOM_BROADCAST,
            attachment_id: 42,
        }
    );
    assert_eq!(
        decode_attachment_envelope(
            "/studio-live",
            "rust_node_a",
            ENVELOPE_TYPE_ROOM_BROADCAST,
            &big_bytes
        )
        .unwrap(),
        big
    );

    let bin = ClusterEnvelope::room_broadcast(
        "/studio-live",
        "rust_node_a",
        RoomBroadcastPayload {
            room_key: "work:w1".into(),
            except_conn_id: Some("sio_1".into()),
            target_conn_ids: None,
            binary_room_only: true,
            work_id: Some("w1".into()),
            sio_text: r#"51-/studio-live,["studio:crdt:remote:binary:v1",{}]"#.into(),
            binary_base64: Some(base64_std_encode(&[1, 2, 3, 4])),
        },
    );
    assert!(matches!(
        encode_cluster_envelope(&bin, false, STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES).unwrap(),
        EncodedClusterMessage::AttachmentOverflow { .. }
    ));
    let EncodedClusterMessage::InlineBinaryNotify(inline_hdr) =
        encode_cluster_envelope(&bin, true, STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES).unwrap()
    else {
        panic!("expected inline binary notify when opted in and below threshold");
    };
    assert_eq!(
        decode_notification_payload(
            &inline_hdr,
            "rust_node_b",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::Direct(bin.clone())
    );
    assert_eq!(
        decode_notification_payload(
            &inline_hdr,
            "rust_node_a",
            STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES
        )
        .unwrap(),
        DecodedNotification::IgnoredSelf
    );

    let huge_bin = ClusterEnvelope::room_broadcast(
        "/studio-live",
        "rust_node_a",
        RoomBroadcastPayload {
            room_key: "work:w1".into(),
            except_conn_id: None,
            target_conn_ids: None,
            binary_room_only: true,
            work_id: Some("w1".into()),
            sio_text: "h".into(),
            binary_base64: Some(base64_std_encode(&vec![7u8; 7_000])),
        },
    );
    assert!(matches!(
        encode_cluster_envelope(&huge_bin, true, STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES)
            .unwrap(),
        EncodedClusterMessage::AttachmentOverflow { .. }
    ));

    let both = r#"{"nsp":"/studio-live","uid":"a","type":1,"inlinePayload":"AA==","attachmentId":"1"}"#;
    assert!(decode_notification_payload(both, "b", 8_000).is_err());
    let non_canon = r#"{"uid":"a","nsp":"/studio-live","type":1,"attachmentId":"1"}"#;
    assert!(decode_notification_payload(non_canon, "b", 8_000).is_err());
    let bad_b64 = format_inline_header("/studio-live", "a", 1, "AB==");
    assert!(decode_notification_payload(&bad_b64, "b", 8_000).is_err());
    let bad_id = format_attachment_header("/studio-live", "a", 1, "0");
    assert!(decode_notification_payload(&bad_id, "b", 8_000).is_err());
    let mismatched_meta = decode_attachment_envelope("/", "rust_node_a", 1, &big_bytes);
    assert!(mismatched_meta.is_err());
    let oversized_inline = format_inline_header("/studio-live", "a", 1, &"A".repeat(8_000));
    assert!(decode_notification_payload(&oversized_inline, "b", 8_000).is_err());
}

#[test]
fn acoustic_invalidation_bind_rpc_envelopes_and_remote_delivery_stay_targeted() {
    let inv = ClusterEnvelope::acoustic_invalidate(
        "/studio-live",
        "rust_node_a",
        AcousticInvalidatePayload {
            target_conn_id: "sio_target".into(),
            payload: json!({
                "version": 1,
                "workId": "w-1",
                "conversationId": "11111111-1111-4111-8111-111111111111",
                "selfSessionEpoch": "22222222-2222-4222-8222-222222222222",
            }),
        },
    );
    let EncodedClusterMessage::DirectNotify(json_str) = encode_cluster_envelope(
        &inv,
        false,
        STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
    )
    .unwrap() else {
        panic!("expected direct notify");
    };
    assert_eq!(inv.msg_type, ENVELOPE_TYPE_ACOUSTIC_INVALIDATE);
    assert_eq!(
        decode_notification_payload(&json_str, "rust_node_b", 8_000).unwrap(),
        DecodedNotification::Direct(inv.clone())
    );

    let q = ClusterEnvelope::acoustic_bind_query(
        "/studio-live",
        "rust_node_a",
        AcousticBindQueryPayload {
            request_id: "33333333-3333-4333-8333-333333333333".into(),
            work_id: "w-1".into(),
            user_id: "u-1".into(),
            session_version: 2,
            connection_id: "sio_c".into(),
            client_instance_id: "tab-1".into(),
        },
    );
    let q_json = serde_json::to_string(&q).unwrap();
    assert_eq!(
        decode_notification_payload(&q_json, "rust_node_b", 8_000).unwrap(),
        DecodedNotification::Direct(q)
    );
    let r = ClusterEnvelope::acoustic_bind_reply(
        "/studio-live",
        "rust_node_b",
        AcousticBindReplyPayload {
            request_id: "33333333-3333-4333-8333-333333333333".into(),
            binding: Some(AcousticCoreBinding {
                connection_id: "sio_c".into(),
                client_instance_id: "tab-1".into(),
                joined_at: "2026-12-28T00:00:00.000Z".into(),
            }),
        },
    );
    let r_json = serde_json::to_string(&r).unwrap();
    assert_eq!(
        decode_notification_payload(&r_json, "rust_node_a", 8_000).unwrap(),
        DecodedNotification::Direct(r)
    );

    let hub = RealtimeHub::new();
    hub.open_eio_session("eio-a", ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.open_eio_session("eio-b", ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet("eio-a", SioPacket::connect("/studio-live", Some(json!({ "userId": "ua" }))), &[]);
    hub.handle_sio_packet("eio-b", SioPacket::connect("/studio-live", Some(json!({ "userId": "ub" }))), &[]);
    let conn_a = extract_sid(&hub, "eio-a");
    let _conn_b = extract_sid(&hub, "eio-b");
    for eio in ["eio-a", "eio-b"] {
        hub.handle_sio_packet(
            eio,
            SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w-1" })]),
            &[],
        );
    }
    let _ = hub.drain_polling_payload("eio-a");
    let _ = hub.drain_polling_payload("eio-b");

    let payload = json!({
        "version": 1,
        "workId": "w-1",
        "conversationId": "11111111-1111-4111-8111-111111111111",
        "selfSessionEpoch": "22222222-2222-4222-8222-222222222222",
    });
    assert!(hub.deliver_remote_acoustic_invalidation("/studio-live", &conn_a, &payload));
    assert!(!hub.deliver_remote_acoustic_invalidation("/", &conn_a, &payload));
    let recv_a = hub.drain_polling_payload("eio-a").unwrap();
    let recv_b = hub.drain_polling_payload("eio-b").unwrap();
    assert!(recv_a.contains(STUDIO_ACOUSTIC_CONVERSATION_EVENT));
    assert!(!recv_b.contains(STUDIO_ACOUSTIC_CONVERSATION_EVENT));

    hub.deliver_remote_room_broadcast(
        "/studio-live",
        RoomBroadcastPayload {
            room_key: "work:w-1".into(),
            except_conn_id: Some(conn_a.clone()),
            target_conn_ids: None,
            binary_room_only: false,
            work_id: None,
            sio_text: SioPacket::event("/studio-live", None, "studio:chat:message", vec![json!({"text":"remote"})]).encode(),
            binary_base64: None,
        },
    );
    assert!(!hub.drain_polling_payload("eio-a").unwrap().contains("remote"));
    assert!(hub.drain_polling_payload("eio-b").unwrap().contains("remote"));
}

#[test]
fn listener_grace_window_sql_has_no_ddl_and_unattached_hub_fails_closed() {
    let mut tracker =
        ListenerStatusTracker::new(STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS).unwrap();
    assert_eq!(tracker.status(1_000), ListenerLifecycleStatus::Stale);
    tracker.mark_active();
    assert_eq!(tracker.status(1_000), ListenerLifecycleStatus::Active);
    tracker.mark_disconnected(1_000);
    assert_eq!(tracker.status(1_000), ListenerLifecycleStatus::Reconnecting);
    assert_eq!(tracker.status(21_000), ListenerLifecycleStatus::Reconnecting);
    tracker.mark_disconnected(15_000);
    assert_eq!(tracker.status(21_001), ListenerLifecycleStatus::Stale);
    tracker.mark_active();
    assert_eq!(tracker.status(30_000), ListenerLifecycleStatus::Active);
    tracker.mark_closed();
    assert_eq!(tracker.status(30_000), ListenerLifecycleStatus::Closed);
    tracker.mark_active();
    assert_eq!(tracker.status(30_000), ListenerLifecycleStatus::Closed);
    assert!(ListenerStatusTracker::new(0).is_err());
    assert!(ListenerStatusTracker::new(60_001).is_err());

    for sql in [
        PREFLIGHT_CATALOG_SQL,
        INSERT_ATTACHMENT_SQL,
        SELECT_ATTACHMENT_SQL,
        PREFLIGHT_SELECT_ATTACHMENT_SQL,
        DELETE_ATTACHMENT_BY_ID_SQL,
        CLEANUP_ATTACHMENTS_SQL,
        PG_NOTIFY_SQL,
    ] {
        let upper = sql.to_ascii_uppercase();
        assert!(!upper.contains("CREATE TABLE"), "runtime DDL forbidden: {sql}");
        assert!(!upper.contains("ALTER TABLE"), "runtime DDL forbidden: {sql}");
        assert!(!upper.contains("DROP TABLE"), "runtime DDL forbidden: {sql}");
    }

    let hub = RealtimeHub::new();
    assert!(!hub.has_pg_pubsub());
    assert!(!hub.is_pg_pubsub_ready());
    assert_eq!(
        hub.lookup_acoustic_binding("w-1", "u-1", 1, "sio_missing", "tab-1"),
        AcousticBindingLookup::NotFound
    );

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let closed_port = listener.local_addr().unwrap().port();
    drop(listener);
    let pg_cfg = cfg_from_pairs(&[
        ("STUDIO_LIVE_CLUSTER_ADAPTER", "postgres"),
        (
            "STUDIO_LIVE_POSTGRES_URL",
            &format!(
                "{}://app:{}@127.0.0.1:{closed_port}/toonstudio",
                "postgres", "mySecretPass"
            ),
        ),
    ])
    .unwrap();
    let StudioLiveClusterAdapterConfig::Postgres(ref inner) = pg_cfg.studio_live_cluster_adapter
    else {
        panic!("expected postgres config");
    };
    let direct_err = StudioLivePgPubSub::connect_and_start(inner, std::sync::Weak::new())
        .err()
        .expect("closed port must fail");
    assert!(!direct_err.contains("mySecretPass"));
    let state_err = CoreState::try_with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "test")
        .err()
        .expect("CoreState must fail closed");
    assert!(!state_err.contains("mySecretPass"));
}

fn extract_sid(hub: &RealtimeHub, eio_sid: &str) -> String {
    let payload = hub.drain_polling_payload(eio_sid).expect("connect payload");
    let start = payload.find('{').expect("connect json");
    let val: serde_json::Value = serde_json::from_str(&payload[start..]).expect("json");
    val["sid"].as_str().expect("sid").to_string()
}

#[path = "pg_pubsub_codex_tests.rs"]
mod codex_tests;
