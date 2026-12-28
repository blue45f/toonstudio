#![forbid(unsafe_code)]
//! `studio:chat:send`, `studio:gesture:preview`, `studio:screen:*` 단위 테스트.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::room_types::{ParticipantCapabilities, ParticipantRole};
use crate::realtime::sio::screen_voice::dispatch_room_parity_event_at_ms;
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;

pub(super) const BASE_MS: u64 = 1_760_000_000_000;

pub(super) struct TestPeer {
    pub(super) eio_sid: String,
    pub(super) conn_id: String,
    sink: ClientSink,
}

impl TestPeer {
    pub(super) fn connect(hub: &RealtimeHub, eio_sid: &str, user_id: &str, name: &str) -> Self {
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
        let conn_pkt = frames
            .first()
            .and_then(|s| s.strip_prefix('4'))
            .and_then(|s| SioPacket::decode(s).ok())
            .expect("decode connect packet");
        let conn_id = conn_pkt
            .data
            .expect("connect data")["sid"]
            .as_str()
            .expect("sid")
            .to_string();
        Self {
            eio_sid: eio_sid.to_string(),
            conn_id,
            sink,
        }
    }

    pub(super) fn set_auth(&self, hub: &RealtimeHub, role: ParticipantRole, comment: bool, edit: bool) {
        assert!(hub.set_connection_participant_auth(
            &self.conn_id,
            role,
            ParticipantCapabilities {
                view: true,
                comment,
                edit,
                manage_members: matches!(role, ParticipantRole::Owner | ParticipantRole::Admin),
            },
        ));
    }

    pub(super) fn join_work(&self, hub: &RealtimeHub, work_id: &str) {
        hub.handle_sio_packet(
            &self.eio_sid,
            SioPacket::event(
                "/studio-live",
                Some(1),
                "studio:join",
                vec![json!({ "workId": work_id, "clientInstanceId": format!("inst-{}", self.conn_id) })],
            ),
            &[],
        );
        let _ = self.drain_events();
    }

    pub(super) fn call_at(&self, hub: &RealtimeHub, event: &str, payload: Value, now_ms: u64) -> Value {
        let mut outgoing = Vec::new();
        let ack = {
            let mut guard = hub.inner.lock().expect("hub lock");
            dispatch_room_parity_event_at_ms(
                &mut guard,
                &self.conn_id,
                event,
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

    pub(super) fn drain_events(&self) -> Vec<(String, Value)> {
        let frames = self.sink.drain_polling_frames().unwrap_or_default();
        frames
            .into_iter()
            .filter_map(|raw| {
                let pkt = SioPacket::decode(raw.strip_prefix('4')?).ok()?;
                let (ev, args) = pkt.event_name_and_args()?;
                Some((ev.to_string(), args.first().cloned().unwrap_or(Value::Null)))
            })
            .collect()
    }
}

fn freehand_begin(gesture_id: &str) -> Value {
    json!({
        "version": 1,
        "gestureId": gesture_id,
        "pageId": "page-1",
        "seq": 1,
        "phase": "begin",
        "operation": "draw",
        "renderer": {
            "kind": "freehand",
            "mode": "pen",
            "stroke": "#1F4435",
            "strokeWidth": 4.0,
            "blendMode": "multiply"
        },
        "samples": {
            "startIndex": 0,
            "points": [10.0, 20.0, 12.0, 24.0],
            "pressures": [0.5, 0.7],
            "sampleTimeOffsets": [0.0, 16.0]
        }
    })
}

#[test]
fn chat_send_enforces_rbac_validation_rate_limit_and_keeps_legacy_chat() {
    let hub = RealtimeHub::new();
    let alice = TestPeer::connect(&hub, "e-chat-a", "u-alice", "Alice");
    let bob = TestPeer::connect(&hub, "e-chat-b", "u-bob", "Bob");
    let viewer = TestPeer::connect(&hub, "e-chat-v", "u-viewer", "Viewer");
    alice.join_work(&hub, "w1");
    bob.join_work(&hub, "w1");
    viewer.join_work(&hub, "w1");
    let _ = alice.drain_events();
    let _ = bob.drain_events();

    let denied = viewer.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-v", "text": "hello" }),
        BASE_MS,
    );
    assert_eq!(denied["ok"], json!(false));
    assert_eq!(denied["code"], json!("forbidden"));

    alice.set_auth(&hub, ParticipantRole::Commenter, true, false);
    let ok = alice.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-1", "text": "  반가워요  " }),
        BASE_MS,
    );
    assert_eq!(ok["ok"], json!(true));
    assert_eq!(ok["data"]["delivered"], json!(true));
    assert!(ok["data"]["sentAt"].as_str().is_some_and(|s| s.ends_with('Z')));
    assert!(alice.drain_events().is_empty());
    let bob_events = bob.drain_events();
    assert_eq!(bob_events.len(), 1);
    assert_eq!(bob_events[0].0, "studio:chat:message");
    assert_eq!(bob_events[0].1["fromConnectionId"], json!(alice.conn_id));
    assert_eq!(bob_events[0].1["fromName"], json!("Alice"));
    assert_eq!(bob_events[0].1["messageId"], json!("m-1"));
    assert_eq!(bob_events[0].1["text"], json!("반가워요"));

    let ctrl = alice.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-ctrl", "text": "bad\u{0007}text" }),
        BASE_MS,
    );
    assert_eq!(ctrl["code"], json!("invalid_payload"));
    let too_long = alice.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-long", "text": "가".repeat(501) }),
        BASE_MS,
    );
    assert_eq!(too_long["code"], json!("invalid_payload"));

    for i in 0..19 {
        let res = alice.call_at(
            &hub,
            "studio:chat:send",
            json!({ "workId": "w1", "messageId": format!("m-r-{i}"), "text": "ping" }),
            BASE_MS + i,
        );
        assert_eq!(res["ok"], json!(true));
    }
    let limited = alice.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-r-over", "text": "ping" }),
        BASE_MS + 50,
    );
    assert_eq!(limited["code"], json!("rate_limited"));

    hub.close_eio_session(&alice.eio_sid);
    let alice2 = TestPeer::connect(&hub, "e-chat-a2", "u-alice", "Alice");
    alice2.set_auth(&hub, ParticipantRole::Editor, true, true);
    alice2.join_work(&hub, "w1");
    let still_limited = alice2.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-r-reconnect", "text": "ping" }),
        BASE_MS + 100,
    );
    assert_eq!(still_limited["code"], json!("rate_limited"));
    let after_window = alice2.call_at(
        &hub,
        "studio:chat:send",
        json!({ "workId": "w1", "messageId": "m-r-after", "text": "ok" }),
        BASE_MS + 10_001,
    );
    assert_eq!(after_window["ok"], json!(true));

    let _ = bob.drain_events();
    hub.handle_sio_packet(
        &alice2.eio_sid,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:chat",
            vec![json!({ "workId": "w1", "text": "legacy" })],
        ),
        &[],
    );
    let legacy = bob.drain_events();
    assert!(legacy.iter().any(|(ev, p)| ev == "studio:chat" && p["text"] == json!("legacy")));
}

#[test]
fn gesture_preview_validates_schema_edit_capability_exact_relay_keys_and_rate_limit() {
    let hub = RealtimeHub::new();
    let editor = TestPeer::connect(&hub, "e-g-e", "u-ed", "Ed");
    let commenter = TestPeer::connect(&hub, "e-g-c", "u-cm", "Cm");
    editor.set_auth(&hub, ParticipantRole::Editor, true, true);
    commenter.set_auth(&hub, ParticipantRole::Commenter, true, false);
    editor.join_work(&hub, "w-g");
    commenter.join_work(&hub, "w-g");
    let _ = editor.drain_events();
    let _ = commenter.drain_events();

    let preview = freehand_begin("g-1");
    assert_eq!(
        commenter.call_at(
            &hub,
            "studio:gesture:preview",
            json!({ "workId": "w-g", "preview": preview }),
            BASE_MS,
        )["code"],
        json!("forbidden")
    );

    let ok = editor.call_at(
        &hub,
        "studio:gesture:preview",
        json!({ "workId": "w-g", "preview": preview }),
        BASE_MS,
    );
    assert_eq!(ok, json!({ "ok": true, "data": { "accepted": true } }));
    assert!(editor.drain_events().is_empty());
    let relayed = commenter.drain_events();
    assert_eq!(relayed.len(), 1);
    assert_eq!(relayed[0].0, "studio:gesture:preview");
    let obj = relayed[0].1.as_object().expect("relay object");
    assert_eq!(obj.len(), 2);
    assert_eq!(obj["connectionId"], json!(editor.conn_id));
    assert!(obj.contains_key("preview"));

    let mut bad_url = freehand_begin("g-url");
    bad_url["renderer"]["brushCatalogName"] = json!("https://evil.example/brush.png");
    assert_eq!(
        editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": bad_url }), BASE_MS)["code"],
        json!("invalid_payload")
    );

    let mut bad_time = freehand_begin("g-time");
    bad_time["samples"]["sampleTimeOffsets"] = json!([20.0, 10.0]);
    assert_eq!(
        editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": bad_time }), BASE_MS)["code"],
        json!("invalid_payload")
    );

    let mut bad_blend = freehand_begin("g-blend");
    bad_blend["renderer"]["blendMode"] = json!("unknown-mode");
    assert_eq!(
        editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": bad_blend }), BASE_MS)["code"],
        json!("invalid_payload")
    );
    let mut huge = freehand_begin("g-huge");
    huge["renderer"]["brush"] = json!("a".repeat(161));
    assert_eq!(
        editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": huge }), BASE_MS)["code"],
        json!("invalid_payload")
    );

    for i in 0..89 {
        let end_ev = json!({
            "version": 1, "gestureId": format!("g-r-{i}"), "pageId": "p1",
            "seq": 2, "phase": "end", "operation": "draw"
        });
        assert_eq!(
            editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": end_ev }), BASE_MS + i)["ok"],
            json!(true)
        );
    }
    let over = json!({
        "version": 1, "gestureId": "g-over", "pageId": "p1",
        "seq": 2, "phase": "end", "operation": "draw"
    });
    assert_eq!(
        editor.call_at(&hub, "studio:gesture:preview", json!({ "workId": "w-g", "preview": over }), BASE_MS + 100)["code"],
        json!("rate_limited")
    );
}

#[test]
fn screen_share_lifecycle_targets_self_block_stale_stop_disconnect_and_limits() {
    let hub = RealtimeHub::new();
    let host = TestPeer::connect(&hub, "e-sc-h", "u-sc-h", "Host");
    let peer = TestPeer::connect(&hub, "e-sc-p", "u-sc-p", "Peer");
    let outsider = TestPeer::connect(&hub, "e-sc-o", "u-sc-o", "Out");
    host.join_work(&hub, "w-sc");
    peer.join_work(&hub, "w-sc");
    outsider.join_work(&hub, "w-other");
    let _ = host.drain_events();
    let _ = peer.drain_events();

    let ann1 = host.call_at(
        &hub,
        "studio:screen:announce",
        json!({ "workId": "w-sc", "shareId": "sh-1", "label": "작업 캔버스" }),
        BASE_MS,
    );
    assert_eq!(ann1, json!({ "ok": true, "data": { "delivered": true } }));
    let pevs = peer.drain_events();
    assert_eq!(pevs[0].0, "studio:presence:update");
    assert_eq!(pevs[0].1["sharingScreen"], json!(true));
    assert_eq!(pevs[1].0, "studio:screen:announce");
    assert_eq!(pevs[1].1["shareId"], json!("sh-1"));
    let _ = host.drain_events();

    let _ = host.call_at(
        &hub,
        "studio:screen:announce",
        json!({ "workId": "w-sc", "shareId": "sh-2", "label": "원고 창" }),
        BASE_MS + 10,
    );
    let pevs = peer.drain_events();
    assert!(pevs.iter().any(|(ev, p)| ev == "studio:screen:stop" && p["shareId"] == json!("sh-1")));
    assert!(pevs.iter().any(|(ev, p)| ev == "studio:screen:announce" && p["shareId"] == json!("sh-2")));
    let _ = host.drain_events();

    let stale = host.call_at(
        &hub,
        "studio:screen:stop",
        json!({ "workId": "w-sc", "shareId": "sh-1" }),
        BASE_MS + 20,
    );
    assert_eq!(stale, json!({ "ok": true, "data": { "delivered": true } }));
    assert!(peer.drain_events().is_empty());

    assert_eq!(
        peer.call_at(
            &hub,
            "studio:screen:request",
            json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-2" }),
            BASE_MS + 30
        )["code"],
        json!("peer_unavailable")
    );
    assert_eq!(
        peer.call_at(
            &hub,
            "studio:screen:request",
            json!({ "workId": "w-sc", "targetConnectionId": outsider.conn_id, "shareId": "sh-2" }),
            BASE_MS + 31
        )["code"],
        json!("peer_unavailable")
    );
    assert_eq!(
        peer.call_at(
            &hub,
            "studio:screen:request",
            json!({ "workId": "w-sc", "targetConnectionId": host.conn_id, "shareId": "sh-2" }),
            BASE_MS + 32
        ),
        json!({ "ok": true, "data": { "delivered": true } })
    );
    assert_eq!(host.drain_events()[0].0, "studio:screen:request");

    assert_eq!(
        host.call_at(
            &hub,
            "studio:screen:access",
            json!({ "workId": "w-sc", "targetConnectionId": host.conn_id, "shareId": "sh-2", "decision": "approved" }),
            BASE_MS + 33
        )["code"],
        json!("peer_unavailable")
    );
    assert_eq!(
        host.call_at(
            &hub,
            "studio:screen:access",
            json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-2", "decision": "approved" }),
            BASE_MS + 34
        )["ok"],
        json!(true)
    );
    let access_ev = peer.drain_events();
    assert_eq!(access_ev[0].0, "studio:screen:access");
    assert_eq!(access_ev[0].1["decision"], json!("approved"));

    let set_off = host.call_at(
        &hub,
        "studio:screen:set",
        json!({ "workId": "w-sc", "sharing": false }),
        BASE_MS + 40,
    );
    assert_eq!(set_off["data"]["participant"]["sharingScreen"], json!(false));
    let off_evs = peer.drain_events();
    assert!(off_evs.iter().any(|(ev, p)| ev == "studio:screen:stop" && p["shareId"] == json!("sh-2")));
    assert!(off_evs.iter().any(|(ev, p)| ev == "studio:presence:update" && p["sharingScreen"] == json!(false)));

    let _ = host.call_at(
        &hub,
        "studio:screen:announce",
        json!({ "workId": "w-sc", "shareId": "sh-3", "label": "마감" }),
        BASE_MS + 50,
    );
    let _ = peer.drain_events();
    hub.close_eio_session(&host.eio_sid);
    let disc_evs = peer.drain_events();
    assert!(disc_evs.iter().any(|(ev, p)| ev == "studio:screen:stop" && p["shareId"] == json!("sh-3")));

    for i in 0..30 {
        assert_eq!(
            peer.call_at(&hub, "studio:screen:set", json!({ "workId": "w-sc", "sharing": i % 2 == 0 }), BASE_MS + 100 + i)["ok"],
            json!(true)
        );
    }
    assert_eq!(
        peer.call_at(&hub, "studio:screen:set", json!({ "workId": "w-sc", "sharing": true }), BASE_MS + 200)["code"],
        json!("rate_limited")
    );

    let host2 = TestPeer::connect(&hub, "e-sc-h2", "u-sc-h2", "Host2");
    host2.join_work(&hub, "w-sc");
    for i in 0..30 {
        assert_eq!(
            host2.call_at(&hub, "studio:screen:announce", json!({ "workId": "w-sc", "shareId": format!("a-{i}"), "label": "L" }), BASE_MS + 300 + i)["ok"],
            json!(true)
        );
    }
    assert_eq!(
        host2.call_at(&hub, "studio:screen:announce", json!({ "workId": "w-sc", "shareId": "a-over", "label": "L" }), BASE_MS + 400)["code"],
        json!("rate_limited")
    );
    for i in 0..30 {
        assert_eq!(
            host2.call_at(&hub, "studio:screen:stop", json!({ "workId": "w-sc", "shareId": format!("s-{i}") }), BASE_MS + 500 + i)["ok"],
            json!(true)
        );
    }
    assert_eq!(
        host2.call_at(&hub, "studio:screen:stop", json!({ "workId": "w-sc", "shareId": "s-over" }), BASE_MS + 600)["code"],
        json!("rate_limited")
    );
    for i in 0..60 {
        assert_eq!(
            host2.call_at(&hub, "studio:screen:request", json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-x" }), BASE_MS + 700 + i)["ok"],
            json!(true)
        );
        assert_eq!(
            host2.call_at(&hub, "studio:screen:access", json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-x", "decision": "ended" }), BASE_MS + 700 + i)["ok"],
            json!(true)
        );
    }
    assert_eq!(
        host2.call_at(&hub, "studio:screen:request", json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-x" }), BASE_MS + 800)["code"],
        json!("rate_limited")
    );
    assert_eq!(
        host2.call_at(&hub, "studio:screen:access", json!({ "workId": "w-sc", "targetConnectionId": peer.conn_id, "shareId": "sh-x", "decision": "ended" }), BASE_MS + 800)["code"],
        json!("rate_limited")
    );
}
