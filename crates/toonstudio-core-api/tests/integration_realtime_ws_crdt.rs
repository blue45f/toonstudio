#![forbid(unsafe_code)]
//! 순수 Rust 실시간 스택(RFC 6455 WS, Engine.IO v4, Socket.IO v5, WebRTC `studio:signal`, `TSCR` CRDT 브리지) 통합 테스트.

mod common;

use common::{base_config, spawn_server, KeepAliveClient};
use serde_json::json;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;
use toonstudio_core_api::realtime::crdt_bridge::{
    decode_tscr_envelope, encode_tscr_envelope, TscrKind, YjsStateVector, YjsSyncMessage,
};
use toonstudio_core_api::realtime::sio::eio::EioPacket;
use toonstudio_core_api::realtime::sio::packet::{SioPacket, SioPacketKind};
use toonstudio_core_api::realtime::ws::frame::{
    encode_client_frame, encode_frame_with_mask, BufferedWsReader, OpCode, WsMessage,
};

struct WsTestClient {
    stream: TcpStream,
    reader: BufferedWsReader<TcpStream>,
}

impl WsTestClient {
    fn connect(addr: std::net::SocketAddr, target: &str, origin: &str) -> Result<Self, String> {
        Self::connect_with_headers(addr, target, origin, &[])
    }

    fn connect_with_headers(
        addr: std::net::SocketAddr,
        target: &str,
        origin: &str,
        extra_headers: &[(&str, &str)],
    ) -> Result<Self, String> {
        let mut stream = TcpStream::connect(addr).map_err(|e| e.to_string())?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let mut extra = String::new();
        for (k, v) in extra_headers {
            extra.push_str(&format!("{k}: {v}\r\n"));
        }
        let req = format!(
            "GET {target} HTTP/1.1\r\nHost: {addr}\r\nOrigin: {origin}\r\n{extra}Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
        );
        stream
            .write_all(req.as_bytes())
            .map_err(|e| e.to_string())?;
        stream.flush().map_err(|e| e.to_string())?;

        let mut head_buf = Vec::new();
        let mut byte = [0u8; 1];
        while !head_buf.ends_with(b"\r\n\r\n") {
            let n = stream.read(&mut byte).map_err(|e| e.to_string())?;
            if n == 0 {
                return Err("EOF during WS handshake".into());
            }
            head_buf.push(byte[0]);
            if head_buf.len() > 8192 {
                return Err("WS response header exceeded 8 KiB".into());
            }
        }
        let head = String::from_utf8_lossy(&head_buf).into_owned();
        if !head.starts_with("HTTP/1.1 101 ") {
            return Err(head);
        }
        assert!(
            head.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="),
            "missing RFC 6455 Sec-WebSocket-Accept in: {head}"
        );
        let reader_stream = stream.try_clone().map_err(|e| e.to_string())?;
        let reader = BufferedWsReader::new(reader_stream, &[], false);
        Ok(Self { stream, reader })
    }

    fn send_text(&mut self, text: &str) {
        let frame = encode_client_frame(OpCode::Text, text.as_bytes(), [1, 2, 3, 4]);
        self.stream.write_all(&frame).expect("write ws text");
        self.stream.flush().expect("flush ws text");
    }

    fn send_binary(&mut self, bytes: &[u8]) {
        let frame = encode_client_frame(OpCode::Binary, bytes, [5, 6, 7, 8]);
        self.stream.write_all(&frame).expect("write ws binary");
        self.stream.flush().expect("flush ws binary");
    }

    fn read_text(&mut self) -> String {
        match self.reader.read_message().expect("read ws text") {
            WsMessage::Text(t) => t,
            other => panic!("expected Text WS message, got {other:?}"),
        }
    }

    fn read_binary(&mut self) -> Vec<u8> {
        match self.reader.read_message().expect("read ws binary") {
            WsMessage::Binary(b) => b,
            other => panic!("expected Binary WS message, got {other:?}"),
        }
    }
}

#[test]
fn ws_handshake_rejects_disallowed_origin_and_verifies_accept_and_fragmented_frames() {
    let (_app, handle) = spawn_server(base_config());

    let err = WsTestClient::connect(
        handle.addr(),
        "/studio-live?EIO=4&transport=websocket",
        "https://evil.example",
    )
    .err()
    .expect("disallowed Origin must fail-closed with 403");
    assert!(err.starts_with("HTTP/1.1 403 "), "unexpected status: {err}");

    let mut ws = WsTestClient::connect(
        handle.addr(),
        "/studio-live?EIO=4&transport=websocket",
        "http://localhost:5173",
    )
    .expect("allowed Origin must complete 101 Switching Protocols");

    let open = ws.read_text();
    match EioPacket::decode_text(&open).expect("decode EIO OPEN") {
        EioPacket::Open(h) => assert!(!h.sid.is_empty()),
        other => panic!("expected EIO OPEN, got {other:?}"),
    }

    let f1 = encode_frame_with_mask(false, OpCode::Text, b"2pr", Some([9, 8, 7, 6]));
    let ping = encode_client_frame(OpCode::Ping, b"hb", [4, 3, 2, 1]);
    let f2 = encode_frame_with_mask(true, OpCode::Continuation, b"obe", Some([1, 3, 5, 7]));
    ws.stream.write_all(&f1).unwrap();
    ws.stream.write_all(&ping).unwrap();
    ws.stream.write_all(&f2).unwrap();
    ws.stream.flush().unwrap();

    assert_eq!(
        ws.reader.read_message().unwrap(),
        WsMessage::Pong(b"hb".to_vec())
    );
    assert_eq!(ws.read_text(), "3probe");

    handle.shutdown();
}

#[test]
fn socketio_v5_native_rooms_locks_webrtc_signal_and_crdt_binary_sync() {
    let mut cfg = base_config();
    cfg.native_realtime_enabled = true;
    let (_app, handle) = spawn_server(cfg);

    let mut peer_a = WsTestClient::connect(
        handle.addr(),
        "/socket.io/?EIO=4&transport=websocket",
        "http://localhost:5173",
    )
    .expect("peer A connect");
    let _open_a = peer_a.read_text();
    peer_a.send_text(r#"40/studio-live,{"userName":"Alice"}"#);
    let conn_a = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(conn_a.kind, SioPacketKind::Connect);
    assert_eq!(conn_a.nsp, "/studio-live");
    let sid_a = conn_a.data.unwrap()["sid"].as_str().unwrap().to_string();

    let mut peer_b = WsTestClient::connect(
        handle.addr(),
        "/socket.io/?EIO=4&transport=websocket",
        "http://localhost:5173",
    )
    .expect("peer B connect");
    let _open_b = peer_b.read_text();
    peer_b.send_text(r#"40/studio-live,{"userName":"Bob"}"#);
    let conn_b = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    let sid_b = conn_b.data.unwrap()["sid"].as_str().unwrap().to_string();

    let mut peer_c = WsTestClient::connect(
        handle.addr(),
        "/socket.io/?EIO=4&transport=websocket",
        "http://localhost:5173",
    )
    .expect("peer C connect");
    let _open_c = peer_c.read_text();
    peer_c.send_text(r#"40/studio-live-collab,{"userName":"Carol"}"#);
    let sid_c = SioPacket::decode(peer_c.read_text().strip_prefix('4').unwrap())
        .unwrap()
        .data
        .unwrap()["sid"]
        .as_str()
        .unwrap()
        .to_string();
    peer_c.send_text(r#"42/studio-live-collab,1["studio:join",{"workId":"work-other"}]"#);
    let _ = peer_c.read_text();

    peer_a.send_text(r#"42/studio-live,1["studio:join",{"workId":"work-99"}]"#);
    let join_a = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(join_a.data.unwrap()[0]["ok"], json!(true));

    peer_b.send_text(r#"42/studio-live,2["studio:join",{"workId":"work-99"}]"#);
    let joined_notice = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(
        joined_notice.event_name_and_args().unwrap().0,
        "studio:peer-joined"
    );
    let join_b = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(
        join_b.data.unwrap()[0]["peers"].as_array().unwrap().len(),
        2
    );

    peer_a.send_text(r#"42/studio-live,3["studio:lock",{"workId":"work-99","cutId":"cut-1"}]"#);
    let _ = peer_b.read_text();
    let ack_lock_a = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(ack_lock_a.data.unwrap()[0]["locked"], json!(true));

    peer_b.send_text(r#"42/studio-live,4["studio:lock",{"workId":"work-99","cutId":"cut-1"}]"#);
    let lock_conflict = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(
        lock_conflict.data.unwrap()[0]["code"],
        json!("LOCK_CONFLICT")
    );

    let sig_msg = SioPacket::event(
        "/studio-live",
        Some(5),
        "studio:signal",
        vec![json!({
            "workId": "work-99",
            "targetConnectionId": sid_b,
            "fromConnectionId": "spoofed-id",
            "fromName": "Attacker",
            "kind": "description",
            "description": { "type": "offer", "sdp": "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n" }
        })],
    );
    peer_a.send_text(&format!("4{}", sig_msg.encode()));
    let relayed_sig = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    let (ev, args) = relayed_sig.event_name_and_args().unwrap();
    assert_eq!(ev, "studio:signal");
    assert_eq!(args[0]["fromConnectionId"], json!(sid_a));
    assert_eq!(args[0]["fromName"], json!("Alice"));
    let _sig_ack = peer_a.read_text();

    let cross_room = SioPacket::event(
        "/studio-live",
        Some(6),
        "studio:signal",
        vec![json!({ "workId": "work-99", "targetConnectionId": sid_c, "kind": "bye" })],
    );
    peer_a.send_text(&format!("4{}", cross_room.encode()));
    let cross_ack = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(
        cross_ack.data.unwrap()[0]["code"],
        json!("SAME_ROOM_REQUIRED")
    );

    let tscr_update = encode_tscr_envelope(TscrKind::Update, b"brush-stroke-1").unwrap();
    peer_a.send_text(
        r#"451-/studio-live,7["studio:crdt:binary:update",{"workId":"work-99","data":{"_placeholder":true,"num":0}}]"#,
    );
    peer_a.send_binary(&tscr_update);
    let ack_crdt = SioPacket::decode(peer_a.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(ack_crdt.data.unwrap()[0]["stateVersion"], json!(1));

    let relay_hdr = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(relay_hdr.kind, SioPacketKind::BinaryEvent);
    assert_eq!(peer_b.read_binary(), tscr_update);

    let sync1 = YjsSyncMessage::SyncStep1(YjsStateVector::default().encode()).encode();
    let req_diff = encode_tscr_envelope(TscrKind::SyncDiff, &sync1).unwrap();
    peer_b.send_text(
        r#"451-/studio-live,8["studio:crdt:binary:sync",{"workId":"work-99","data":{"_placeholder":true,"num":0}}]"#,
    );
    peer_b.send_binary(&req_diff);
    let sync_hdr = SioPacket::decode(peer_b.read_text().strip_prefix('4').unwrap()).unwrap();
    assert_eq!(
        sync_hdr.event_name_and_args().unwrap().0,
        "studio:crdt:binary:sync"
    );
    let sync_env = decode_tscr_envelope(&peer_b.read_binary()).unwrap();
    assert_eq!(
        YjsSyncMessage::decode(&sync_env.payload).unwrap(),
        YjsSyncMessage::SyncStep2(b"brush-stroke-1".to_vec())
    );
    let _sync_ack = peer_b.read_text();

    let mut http = KeepAliveClient::connect(handle.addr());
    let poll_open = http.send("GET", "/socket.io/?EIO=4&transport=polling", &[], &[]);
    assert_eq!(poll_open.status, 200);
    let EioPacket::Open(poll_hand) = EioPacket::decode_text(&poll_open.text()).unwrap() else {
        panic!("expected EIO OPEN over polling");
    };
    let post_conn = http.send(
        "POST",
        &format!("/socket.io/?EIO=4&transport=polling&sid={}", poll_hand.sid),
        &[("Content-Type", "text/plain")],
        b"40/studio-live-collab,",
    );
    assert_eq!(post_conn.status, 200);
    let poll_drain = http.send(
        "GET",
        &format!("/socket.io/?EIO=4&transport=polling&sid={}", poll_hand.sid),
        &[],
        &[],
    );
    assert!(poll_drain.text().contains("40/studio-live-collab,"));

    handle.shutdown();
}

#[test]
fn raw_stroke_ws_greets_tssp_and_fans_out_valid_spatial_pose_without_tscr_receipts() {
    use common::signup_and_login;
    use toonstudio_core_api::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};

    let (app, handle) = spawn_server(base_config());
    let mut http = KeepAliveClient::connect(handle.addr());
    let (owner_cookie, owner_id) = signup_and_login(&mut http, "tssp-owner@toonstudio.test");
    let (viewer_cookie, viewer_id) = signup_and_login(&mut http, "tssp-viewer@toonstudio.test");

    {
        let mut guard = app.state().creator_studio.inner.write().expect("creator write");
        guard.works.insert(
            "work-tssp-1".into(),
            WorkRecord {
                id: "work-tssp-1".into(),
                author_id: owner_id.clone(),
                series_id: None,
                title: "TSSP 테스트".into(),
                synopsis: String::new(),
                format: "webtoon".into(),
                status: "draft".into(),
                visibility: "private".into(),
                tags: vec![],
                content: json!({}),
                likes: Default::default(),
                bookmarks: Default::default(),
                current_revision: 0,
                scheduled_publish_at: None,
                created_at: String::new(),
                updated_at: String::new(),
            },
        );
        guard.team_members.insert(
            "work-tssp-1".into(),
            vec![TeamMemberRecord {
                work_id: "work-tssp-1".into(),
                user_id: viewer_id,
                role: "viewer".into(),
                status: "accepted".into(),
                invited_by: owner_id,
                invited_at: String::new(),
                responded_at: None,
            }],
        );
    }

    let mut peer_a = WsTestClient::connect_with_headers(
        handle.addr(),
        "/api/studio/strokes/ws?roomId=work-tssp-1",
        "http://localhost:5173",
        &[("Cookie", &owner_cookie)],
    )
    .expect("peer A connect");
    assert_eq!(peer_a.read_text(), "tscr:receipts-v1");
    assert_eq!(peer_a.read_text(), "tssp:v1");

    let mut peer_b = WsTestClient::connect_with_headers(
        handle.addr(),
        "/api/studio/strokes/ws?roomId=work-tssp-1",
        "http://localhost:5173",
        &[("Cookie", &viewer_cookie)],
    )
    .expect("peer B connect");
    assert_eq!(peer_b.read_text(), "tscr:receipts-v1");
    assert_eq!(peer_b.read_text(), "tssp:v1");

    let mut valid_tssp = [0u8; 36];
    valid_tssp[0..4].copy_from_slice(b"TSSP");
    valid_tssp[4] = 1;
    valid_tssp[5] = 3;
    valid_tssp[8..12].copy_from_slice(&99u32.to_be_bytes());
    valid_tssp[12..16].copy_from_slice(&1u32.to_be_bytes());
    let mut crc: u16 = 0xffff;
    for &b in valid_tssp[0..6].iter().chain(valid_tssp[8..36].iter()) {
        crc ^= u16::from(b) << 8;
        for _ in 0..8 {
            crc = if (crc & 0x8000) != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    valid_tssp[6..8].copy_from_slice(&crc.to_be_bytes());

    peer_a.send_binary(&valid_tssp);
    assert_eq!(peer_b.read_binary(), valid_tssp.to_vec());

    // Invalid TSSP must also be dropped silently without emitting tscr:stored or tscr:retry.
    let mut bad_tssp = valid_tssp;
    bad_tssp[7] ^= 0xff;
    peer_a.send_binary(&bad_tssp);
    peer_a.send_text("ping");
    assert_eq!(peer_a.read_text(), "pong");

    handle.shutdown();
}
