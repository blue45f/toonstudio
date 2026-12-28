#![forbid(unsafe_code)]
//! `studio:voice:*`, `studio:project-space:*` 단위 테스트.

use serde_json::json;

use crate::realtime::sio::project_space::ProjectSpaceGrant;
use crate::realtime::sio::room_events_tests::{TestPeer, BASE_MS};
use crate::realtime::sio::room_types::ParticipantRole;
use crate::realtime::sio::server::RealtimeHub;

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

    hub.close_eio_session(&peers[1].eio_sid);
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

    hub.close_eio_session(&alice.eio_sid);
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
