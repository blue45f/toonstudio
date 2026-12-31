#![forbid(unsafe_code)]
//! `studio:voice:*`, `studio:project-space:*` 단위 테스트.

use serde_json::json;

use crate::realtime::project_space::ProjectSpaceGrant;
use crate::realtime::room_events_tests::{TestPeer, BASE_MS};
use crate::realtime::room_types::ParticipantRole;
use crate::realtime::hub::RealtimeHub;

fn grant_space(
    hub: &RealtimeHub,
    peer: &TestPeer,
    user_id: &str,
    project_id: &str,
    can_comment: bool,
    expires_at_ms: u64,
) {
    assert!(hub.authorize_project_space_connection(ProjectSpaceGrant {
        connection_id: peer.conn_id.clone(),
        user_id: user_id.to_string(),
        project_id: project_id.to_string(),
        acl_work_id: format!("acl-{project_id}"),
        can_comment,
        session_expires_at_ms: expires_at_ms,
        authorization_expires_at_ms: Some(expires_at_ms),
    }));
}

#[test]
fn voice_respects_feature_flag_viewer_block_max_six_switch_and_disconnect_cleanup() {
    let hub_off = RealtimeHub::new();
    let p_off = TestPeer::connect(&hub_off, "e-v-off", "u-off", "Off");
    p_off.set_auth(&hub_off, ParticipantRole::Editor, true, true);
    p_off.join_work(&hub_off, "w-v");
    assert_eq!(
        p_off.call_at(
            &hub_off,
            "studio:voice:join",
            json!({ "workId": "w-v", "callId": "c1", "muted": false }),
            BASE_MS
        )["code"],
        json!("forbidden")
    );

    let hub = RealtimeHub::with_voice_enabled(true);
    let viewer = TestPeer::connect(&hub, "e-v-vw", "u-vw", "View");
    viewer.join_work(&hub, "w-v");
    assert_eq!(
        viewer.call_at(
            &hub,
            "studio:voice:join",
            json!({ "workId": "w-v", "callId": "c1", "muted": false }),
            BASE_MS
        )["code"],
        json!("forbidden")
    );

    let mut peers = Vec::new();
    for i in 0..7 {
        let p = TestPeer::connect(&hub, &format!("e-v-{i}"), &format!("u-v-{i}"), &format!("P{i}"));
        p.set_auth(&hub, ParticipantRole::Editor, true, true);
        p.join_work(&hub, "w-v");
        peers.push(p);
    }
    for p in &peers {
        let _ = p.drain_events();
    }

    for (i, p) in peers.iter().take(6).enumerate() {
        let res = p.call_at(
            &hub,
            "studio:voice:join",
            json!({ "workId": "w-v", "callId": "c1", "muted": i % 2 == 0 }),
            BASE_MS + i as u64,
        );
        assert_eq!(res["ok"], json!(true));
        assert_eq!(res["data"]["members"].as_array().expect("members").len(), i + 1);
        let self_evs = p.drain_events();
        assert!(self_evs
            .iter()
            .any(|(ev, d)| ev == "studio:voice:snapshot" && d["callId"] == json!("c1")));
    }

    assert_eq!(
        peers[6].call_at(
            &hub,
            "studio:voice:join",
            json!({ "workId": "w-v", "callId": "c1", "muted": false }),
            BASE_MS + 10
        )["code"],
        json!("rate_limited")
    );

    let _ = peers[1].drain_events();
    assert_eq!(
        peers[0].call_at(
            &hub,
            "studio:voice:join",
            json!({ "workId": "w-v", "callId": "c2", "muted": true }),
            BASE_MS + 20
        )["ok"],
        json!(true)
    );
    assert!(peers[1].drain_events().iter().any(|(ev, d)| {
        ev == "studio:voice:leave" && d["callId"] == json!("c1") && d["reason"] == json!("switched")
    }));

    let st = peers[1].call_at(
        &hub,
        "studio:voice:state",
        json!({ "workId": "w-v", "callId": "c1", "muted": false }),
        BASE_MS + 30,
    );
    assert_eq!(st["data"]["member"]["muted"], json!(false));
    assert!(peers[2]
        .drain_events()
        .iter()
        .any(|(ev, d)| ev == "studio:voice:state" && d["muted"] == json!(false)));

    assert_eq!(
        peers[1].call_at(
            &hub,
            "studio:voice:state",
            json!({ "workId": "w-v", "callId": "c-wrong", "muted": true }),
            BASE_MS + 31
        )["code"],
        json!("forbidden")
    );

    hub.close_live_session(&peers[1].eio_sid);
    assert!(peers[2].drain_events().iter().any(|(ev, d)| {
        ev == "studio:voice:leave"
            && d["connectionId"] == json!(peers[1].conn_id)
            && d["reason"] == json!("removed")
    }));

    assert_eq!(
        peers[0].call_at(
            &hub,
            "studio:voice:leave",
            json!({ "workId": "w-v", "callId": "c2" }),
            BASE_MS + 40
        ),
        json!({ "ok": true, "data": { "left": true } })
    );
    assert_eq!(
        peers[0].call_at(
            &hub,
            "studio:voice:leave",
            json!({ "workId": "w-v", "callId": "c2" }),
            BASE_MS + 41
        )["code"],
        json!("invalid_payload")
    );

    let rl_peer = TestPeer::connect(&hub, "e-v-rl", "u-v-rl", "RL");
    rl_peer.set_auth(&hub, ParticipantRole::Editor, true, true);
    rl_peer.join_work(&hub, "w-v-rl");
    for i in 0..20 {
        assert_eq!(
            rl_peer.call_at(
                &hub,
                "studio:voice:join",
                json!({ "workId": "w-v-rl", "callId": "c-rl", "muted": false }),
                BASE_MS + 100 + i
            )["ok"],
            json!(true)
        );
    }
    assert_eq!(
        rl_peer.call_at(
            &hub,
            "studio:voice:join",
            json!({ "workId": "w-v-rl", "callId": "c-rl", "muted": false }),
            BASE_MS + 130
        )["code"],
        json!("rate_limited")
    );
    for i in 0..90 {
        assert_eq!(
            rl_peer.call_at(
                &hub,
                "studio:voice:state",
                json!({ "workId": "w-v-rl", "callId": "c-rl", "muted": i % 2 == 0 }),
                BASE_MS + 200 + i
            )["ok"],
            json!(true)
        );
    }
    assert_eq!(
        rl_peer.call_at(
            &hub,
            "studio:voice:state",
            json!({ "workId": "w-v-rl", "callId": "c-rl", "muted": true }),
            BASE_MS + 300
        )["code"],
        json!("rate_limited")
    );
}

#[test]
fn project_space_enforces_fail_closed_auth_dedupe_replay_caps_and_cleanup() {
    let hub = RealtimeHub::new();
    let alice = TestPeer::connect(&hub, "e-ps-a", "u-ps-a", "Alice");
    let bob = TestPeer::connect(&hub, "e-ps-b", "u-ps-b", "Bob");
    let subject = json!({ "kind": "project-space", "projectId": "proj-1" });

    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "c-shared" }),
            BASE_MS
        )["code"],
        json!("forbidden")
    );

    grant_space(&hub, &alice, "u-ps-a", "proj-1", true, BASE_MS + 60_000);
    grant_space(&hub, &bob, "u-ps-b", "proj-1", false, BASE_MS + 60_000);

    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "c-shared" }),
            BASE_MS
        ),
        json!({ "ok": true, "data": { "joined": true, "projectId": "proj-1" } })
    );
    assert_eq!(
        bob.call_at(
            &hub,
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "c-shared" }),
            BASE_MS
        )["code"],
        json!("forbidden")
    );
    assert_eq!(
        bob.call_at(
            &hub,
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "c-bob" }),
            BASE_MS
        )["ok"],
        json!(true)
    );

    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "cursor", "x": 1_000_001, "y": 0 } }),
            BASE_MS + 100
        )["code"],
        json!("forbidden")
    );
    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "cursor", "x": 12.5, "y": -4.0 } }),
            BASE_MS + 100
        ),
        json!({ "ok": true, "data": { "accepted": true } })
    );
    assert_eq!(bob.drain_events()[0].0, "studio:project-space:peer");
    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "presence", "state": "idle" } }),
            BASE_MS + 5_001
        )["code"],
        json!("forbidden")
    );

    assert_eq!(
        bob.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "msg_1", "text": "nope" }),
            BASE_MS + 200
        )["code"],
        json!("forbidden")
    );
    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "bad id!", "text": "nope" }),
            BASE_MS + 200
        )["code"],
        json!("forbidden")
    );
    let m1 = alice.call_at(
        &hub,
        "studio:project-space:chat",
        json!({ "subject": subject, "clientMessageId": "msg_1", "text": "  안녕  " }),
        BASE_MS + 200,
    );
    assert_eq!(m1["data"]["seq"], json!(1));
    assert_eq!(m1["data"]["text"], json!("안녕"));
    assert_eq!(bob.drain_events()[0].0, "studio:project-space:chat");

    let dup_ok = alice.call_at(
        &hub,
        "studio:project-space:chat",
        json!({ "subject": subject, "clientMessageId": "msg_1", "text": "안녕" }),
        BASE_MS + 201,
    );
    assert_eq!(dup_ok["data"], m1["data"]);
    assert!(bob.drain_events().is_empty());

    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "msg_1", "text": "변조" }),
            BASE_MS + 202
        )["code"],
        json!("forbidden")
    );

    for seq in 2..=105 {
        let t = BASE_MS + 10_000 * seq;
        grant_space(&hub, &alice, "u-ps-a", "proj-1", true, t + 60_000);
        grant_space(&hub, &bob, "u-ps-b", "proj-1", false, t + 60_000);
        let res = alice.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": format!("seq-{seq}"), "text": format!("m{seq}") }),
            t,
        );
        assert_eq!(res["data"]["seq"], json!(seq));
    }
    let replay_old = bob.call_at(
        &hub,
        "studio:project-space:chat:replay",
        json!({ "subject": subject, "after": 0 }),
        BASE_MS + 10_000 * 105 + 100,
    );
    assert_eq!(replay_old["data"]["latest"], json!(105));
    assert_eq!(replay_old["data"]["missingOlder"], json!(true));
    assert_eq!(replay_old["data"]["messages"].as_array().expect("msgs").len(), 100);

    let replay_fresh = bob.call_at(
        &hub,
        "studio:project-space:chat:replay",
        json!({ "subject": subject, "after": 103 }),
        BASE_MS + 10_000 * 105 + 100,
    );
    assert_eq!(replay_fresh["data"]["missingOlder"], json!(false));
    assert_eq!(replay_fresh["data"]["messages"].as_array().expect("msgs").len(), 2);
    let replay_boundary = bob.call_at(
        &hub,
        "studio:project-space:chat:replay",
        json!({ "subject": subject, "after": 5 }),
        BASE_MS + 10_000 * 105 + 100,
    );
    assert_eq!(replay_boundary["data"]["missingOlder"], json!(false));
    assert_eq!(replay_boundary["data"]["messages"].as_array().expect("msgs").len(), 100);
    let replay_future = bob.call_at(
        &hub,
        "studio:project-space:chat:replay",
        json!({ "subject": subject, "after": 106 }),
        BASE_MS + 10_000 * 105 + 100,
    );
    assert_eq!(replay_future["data"]["missingOlder"], json!(true));
    assert_eq!(replay_future["data"]["messages"].as_array().expect("msgs").len(), 0);

    let rate_t = BASE_MS + 10_000 * 150;
    grant_space(&hub, &alice, "u-ps-a", "proj-1", true, rate_t + 60_000);
    for i in 0..20 {
        let r = alice.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": format!("rl-{i}"), "text": "ok" }),
            rate_t + i,
        );
        assert_eq!(r["ok"], json!(true));
    }
    assert_eq!(
        alice.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "rl-over", "text": "no" }),
            rate_t + 25
        )["code"],
        json!("forbidden")
    );

    hub.close_live_session(&alice.eio_sid);
    let carol = TestPeer::connect(&hub, "e-ps-c", "u-ps-c", "Carol");
    grant_space(&hub, &carol, "u-ps-c", "proj-1", true, BASE_MS + 10_000 * 200);
    assert_eq!(
        carol.call_at(
            &hub,
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "c-shared" }),
            BASE_MS + 10_000 * 110
        )["ok"],
        json!(true)
    );
    assert_eq!(
        carol.call_at(
            &hub,
            "studio:project-space:leave",
            json!({}),
            BASE_MS + 10_000 * 111
        ),
        json!({ "ok": true, "data": { "left": true } })
    );
}

#[test]
fn project_space_caps_chat_rooms_at_32() {
    let hub = RealtimeHub::new();
    for i in 0..33 {
        let p = TestPeer::connect(&hub, &format!("e-rm-{i}"), &format!("u-rm-{i}"), "U");
        let project_id = format!("room-{i}");
        grant_space(&hub, &p, &format!("u-rm-{i}"), &project_id, true, BASE_MS + 60_000);
        let subject = json!({ "kind": "project-space", "projectId": project_id });
        assert_eq!(
            p.call_at(
                &hub,
                "studio:project-space:join",
                json!({ "subject": subject, "clientInstanceId": format!("ci-{i}") }),
                BASE_MS
            )["ok"],
            json!(true)
        );
        let chat = p.call_at(
            &hub,
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "m1", "text": "hi" }),
            BASE_MS + 1,
        );
        if i < 32 {
            assert_eq!(chat["ok"], json!(true), "room {i} should succeed");
        } else {
            assert_eq!(chat["code"], json!("forbidden"), "room 33 must fail closed");
        }
    }
}

#[test]
fn join_ack_returns_active_lock_leases_and_matching_snapshot_revision() {
    use crate::crypto::random_uuid_v4;
    use crate::realtime::lock_leases::STUDIO_LIVE_LOCK_REQUEST_EVENT;
    use crate::realtime::native_wire::NativePacket;
    use crate::realtime::room_types::ParticipantCapabilities;
    use crate::realtime::sink::ClientSink;

    let connect = |hub: &RealtimeHub, eio_sid: &str, user_id: &str| {
        let sink = ClientSink::new_capture();
        hub.open_live_session(eio_sid, sink.clone());
        hub.handle_native_packet(
            eio_sid,
            NativePacket::connect("/studio-live", Some(json!({ "userId": user_id }))),
            &[],
        );
        let conn_id = NativePacket::decode_text(
            &sink.drain_captured_texts().expect("connect frames")[0],
        )
        .ok()
        .and_then(|p| p.data)
        .and_then(|d| d["sid"].as_str().map(str::to_string))
        .expect("sid");
        assert!(hub.set_connection_participant_auth(
            &conn_id,
            ParticipantRole::Editor,
            ParticipantCapabilities {
                view: true,
                comment: true,
                edit: true,
                manage_members: false,
            },
        ));
        sink
    };
    let call_sio_ack = |hub: &RealtimeHub, eio_sid: &str, sink: &ClientSink, id: u64, ev: &str, payload: serde_json::Value| {
        hub.handle_native_packet(
            eio_sid,
            NativePacket::event("/studio-live", Some(id), ev, vec![payload]),
            &[],
        );
        let raw = sink.drain_captured_texts().expect("ack frames");
        raw.iter()
            .filter_map(|f| NativePacket::decode_text(f).ok())
            .find(|p| p.id == Some(id))
            .and_then(|p| p.data)
            .and_then(|d| d.as_array().and_then(|a| a.first().cloned()))
            .expect("ack payload")
    };

    let hub = RealtimeHub::new();
    let alice_sink = connect(&hub, "e-ls-a", "u-ls-a");
    let bob_sink = connect(&hub, "e-ls-b", "u-ls-b");

    let alice_join = call_sio_ack(
        &hub,
        "e-ls-a",
        &alice_sink,
        1,
        "studio:join",
        json!({ "workId": "w-snap", "clientInstanceId": "c-a" }),
    );
    assert_eq!(alice_join["locks"], json!([]));
    assert_eq!(alice_join["lockSnapshotRevision"], json!("0"));

    let acq = call_sio_ack(
        &hub,
        "e-ls-a",
        &alice_sink,
        2,
        STUDIO_LIVE_LOCK_REQUEST_EVENT,
        json!({
            "workId": "w-snap",
            "resourceId": "page:p1",
            "protocolVersion": 2,
            "requestId": random_uuid_v4(),
            "leaseMs": 20_000,
        }),
    );
    assert_eq!(acq["ok"], json!(true));
    let expected_lock = acq["data"]["lock"].clone();
    assert_eq!(expected_lock["revision"], json!("1"));

    let bob_join = call_sio_ack(
        &hub,
        "e-ls-b",
        &bob_sink,
        3,
        "studio:join",
        json!({ "workId": "w-snap", "clientInstanceId": "c-b" }),
    );
    assert_eq!(bob_join["lockSnapshotRevision"], json!("1"));
    assert_eq!(bob_join["locks"], json!([expected_lock]));
    assert_eq!(bob_join["data"]["locks"], bob_join["locks"]);
    assert_eq!(bob_join["data"]["lockSnapshotRevision"], json!("1"));
    let bob = &bob_join["data"]["self"];
    assert_eq!(bob["clientInstanceId"], json!("c-b"));
    assert_eq!(bob["role"], json!("editor"));
    let owner_id = bob_join["data"]["locks"][0]["ownerConnectionId"].as_str().expect("lock owner");
    assert!(bob_join["data"]["participants"].as_array().expect("participants").iter()
        .any(|p| p["connectionId"] == json!(owner_id)));
    // Rejoining the same live connection receives the same server-side lease snapshot and a fresh wire epoch.
    let retry = call_sio_ack(&hub, "e-ls-b", &bob_sink, 4, "studio:join",
        json!({ "workId": "w-snap", "clientInstanceId": "c-b" }));
    assert_eq!(retry["data"]["self"]["connectionId"], bob["connectionId"]);
    assert_eq!(retry["data"]["locks"], bob_join["data"]["locks"]);
    assert_eq!(retry["data"]["lockSnapshotRevision"], bob_join["data"]["lockSnapshotRevision"]);
    assert_ne!(retry["data"]["crdtWireSelectionEpoch"], bob_join["data"]["crdtWireSelectionEpoch"]);

}

#[test]
fn project_space_reauthorizes_after_cache_expiry_and_denies_when_revoked() {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;

    use crate::aes_gcm::VerifiedSession;
    use crate::crypto::unix_timestamp_ms;
    use crate::realtime::native_wire::NativePacket;
    use crate::realtime::pg17_adapters::{RoomAuthorizer, WorkJoinGrant};
    use crate::realtime::project_space::PROJECT_SPACE_ACCESS_CACHE_MS;
    use crate::realtime::sink::ClientSink;

    struct RotatingSpaceAuthorizer {
        calls: AtomicUsize,
        allow: AtomicBool,
        can_comment: AtomicBool,
        alt_acl_work: AtomicBool,
    }

    impl RoomAuthorizer for RotatingSpaceAuthorizer {
        fn authorize_work(&self, _u: &str, _sv: i64, _w: &str) -> Option<WorkJoinGrant> {
            None
        }

        fn authorize_project_space(
            &self,
            conn_id: &str,
            user_id: &str,
            sv: i64,
            exp: u64,
            project_id: &str,
        ) -> Option<ProjectSpaceGrant> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if !self.allow.load(Ordering::SeqCst) || sv != 3 || project_id != "proj-r" {
                return None;
            }
            let acl_work_id = if self.alt_acl_work.load(Ordering::SeqCst) {
                "w-rotated"
            } else {
                "w-orig"
            };
            let auth_exp = unix_timestamp_ms()
                .saturating_add(PROJECT_SPACE_ACCESS_CACHE_MS)
                .min(exp);
            Some(ProjectSpaceGrant {
                connection_id: conn_id.to_string(),
                user_id: user_id.to_string(),
                project_id: project_id.to_string(),
                acl_work_id: acl_work_id.to_string(),
                can_comment: self.can_comment.load(Ordering::SeqCst),
                session_expires_at_ms: exp,
                authorization_expires_at_ms: Some(auth_exp),
            })
        }
    }

    let hub = RealtimeHub::new();
    let auth = Arc::new(RotatingSpaceAuthorizer {
        calls: AtomicUsize::new(0),
        allow: AtomicBool::new(true),
        can_comment: AtomicBool::new(true),
        alt_acl_work: AtomicBool::new(false),
    });
    hub.set_room_authorizer(auth.clone());

    let sink = ClientSink::new_capture();
    let future_ms = unix_timestamp_ms().saturating_add(60_000);
    hub.open_live_session_with_auth(
        "e-reauth",
        sink.clone(),
        Some(VerifiedSession {
            user_id: "u-reauth".into(),
            session_version: 3,
            expires_at_ms: future_ms,
        }),
    );
    hub.handle_native_packet(
        "e-reauth",
        NativePacket::connect("/studio-live", Some(json!({ "userId": "u-reauth" }))),
        &[],
    );
    let conn_id = NativePacket::decode_text(
        &sink.drain_captured_texts().expect("connect frames")[0],
    )
    .ok()
    .and_then(|p| p.data)
    .and_then(|d| d["sid"].as_str().map(str::to_string))
    .expect("sid");

    let send = |ev: &str, payload: serde_json::Value| {
        hub.handle_native_packet(
            "e-reauth",
            NativePacket::event("/studio-live", Some(7), ev, vec![payload]),
            &[],
        );
        sink.drain_captured_texts()
            .expect("ack frames")
            .iter()
            .filter_map(|raw| NativePacket::decode_text(raw).ok())
            .find(|p| p.id == Some(7))
            .and_then(|p| p.data)
            .and_then(|d| d.as_array().and_then(|a| a.first().cloned()))
            .expect("ack payload")
    };
    let expire = || {
        let expired = unix_timestamp_ms().saturating_sub(1);
        hub.inner
            .lock()
            .expect("lock")
            .project_spaces
            .expire_cache_for_test(&conn_id, "proj-r", expired);
    };

    let subject = json!({ "kind": "project-space", "projectId": "proj-r" });
    assert_eq!(
        send(
            "studio:project-space:join",
            json!({ "subject": subject, "clientInstanceId": "tab-r" })
        )["ok"],
        json!(true)
    );
    assert_eq!(auth.calls.load(Ordering::SeqCst), 1);

    assert_eq!(
        send(
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "presence", "state": "active" } })
        )["ok"],
        json!(true)
    );
    assert_eq!(auth.calls.load(Ordering::SeqCst), 1);

    expire();
    assert_eq!(
        send(
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "presence", "state": "idle" } })
        )["ok"],
        json!(true)
    );
    assert_eq!(auth.calls.load(Ordering::SeqCst), 2);

    expire();
    assert_eq!(
        send(
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "m-1", "text": "hello" })
        )["ok"],
        json!(true)
    );
    assert_eq!(auth.calls.load(Ordering::SeqCst), 3);

    expire();
    let replay = send(
        "studio:project-space:chat:replay",
        json!({ "subject": subject, "after": 0 }),
    );
    assert_eq!(replay["ok"], json!(true));
    assert_eq!(replay["data"]["latest"], json!(1));
    assert_eq!(auth.calls.load(Ordering::SeqCst), 4);

    auth.can_comment.store(false, Ordering::SeqCst);
    expire();
    assert_eq!(
        send(
            "studio:project-space:chat",
            json!({ "subject": subject, "clientMessageId": "m-2", "text": "nope" })
        )["code"],
        json!("forbidden")
    );
    assert_eq!(auth.calls.load(Ordering::SeqCst), 5);
    assert_eq!(
        send(
            "studio:project-space:chat:replay",
            json!({ "subject": subject, "after": 0 })
        )["ok"],
        json!(true)
    );

    auth.alt_acl_work.store(true, Ordering::SeqCst);
    expire();
    assert_eq!(
        send(
            "studio:project-space:peer",
            json!({ "subject": subject, "payload": { "kind": "presence", "state": "away" } })
        )["code"],
        json!("forbidden")
    );

    auth.alt_acl_work.store(false, Ordering::SeqCst);
    auth.allow.store(false, Ordering::SeqCst);
    expire();
    assert_eq!(
        send(
            "studio:project-space:chat:replay",
            json!({ "subject": subject, "after": 0 })
        )["code"],
        json!("forbidden")
    );
}
