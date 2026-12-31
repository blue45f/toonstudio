#![forbid(unsafe_code)]
//! 순수 Rust 네이티브 실시간 스택(RFC 6455 WS, `/studio-live` JSON/TSLV, WebRTC `studio:signal`, `TSCR` CRDT 브리지) 통합 테스트.


use crate::common::{base_config, spawn_server, KeepAliveClient};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;
use toonstudio_core_api::realtime::crdt_bridge::{
    decode_tscr_envelope, encode_tscr_envelope, TscrKind, YjsStateVector, YjsSyncMessage,
};
use toonstudio_core_api::realtime::native_wire::{
    binary_placeholder, NativePacket, NativePacketKind,
};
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
fn native_live_paths_stay_native_when_legacy_upstream_is_configured() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind unused upstream");
    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{}", listener.local_addr().unwrap()));
    cfg.native_realtime_enabled = false;
    assert!(!cfg.use_native_realtime());
    let (_app, handle) = spawn_server(cfg);
    for target in ["/studio-live", "/studio-live-collab"] {
        let mut ws = WsTestClient::connect(handle.addr(), target, "http://localhost:5173")
            .expect("native path must not tunnel to the Socket.IO upstream");
        let open: Value = serde_json::from_str(&ws.read_text()).expect("native open frame");
        assert_eq!(open["t"], json!("open"), "{target}");
        drop(ws);
    }
    handle.shutdown();
}

#[test]
fn ws_handshake_rejects_disallowed_origin_and_verifies_accept_and_fragmented_frames() {
    let (_app, handle) = spawn_server(base_config());

    let err = WsTestClient::connect(
        handle.addr(),
        "/studio-live",
        "https://evil.example",
    )
    .err()
    .expect("disallowed Origin must fail-closed with 403");
    assert!(err.starts_with("HTTP/1.1 403 "), "unexpected status: {err}");

    let mut ws = WsTestClient::connect(
        handle.addr(),
        "/studio-live",
        "http://localhost:5173",
    )
    .expect("allowed Origin must complete 101 Switching Protocols");

    let open: Value = serde_json::from_str(&ws.read_text()).expect("decode native open");
    assert_eq!(open["t"], json!("open"));
    assert!(!open["sid"].as_str().unwrap_or("").is_empty());
    assert_eq!(open["pingIntervalMs"], json!(25_000));

    let f1 = encode_frame_with_mask(false, OpCode::Text, br#"{"t":"#, Some([9, 8, 7, 6]));
    let ping = encode_client_frame(OpCode::Ping, b"hb", [4, 3, 2, 1]);
    let f2 = encode_frame_with_mask(true, OpCode::Continuation, br#""ping"}"#, Some([1, 3, 5, 7]));
    ws.stream.write_all(&f1).unwrap();
    ws.stream.write_all(&ping).unwrap();
    ws.stream.write_all(&f2).unwrap();
    ws.stream.flush().unwrap();

    assert_eq!(
        ws.reader.read_message().unwrap(),
        WsMessage::Pong(b"hb".to_vec())
    );
    let pong: Value = serde_json::from_str(&ws.read_text()).expect("decode native pong");
    assert_eq!(pong["t"], json!("pong"));

    handle.shutdown();
}

#[test]
fn native_studio_live_rooms_locks_webrtc_signal_and_atomic_tslv_crdt_sync() {
    let mut cfg = base_config();
    cfg.native_realtime_enabled = true;
    let (_app, handle) = spawn_server(cfg);

    let mut peer_a =
        WsTestClient::connect(handle.addr(), "/studio-live", "http://localhost:5173")
            .expect("peer A connect");
    let _open_a = peer_a.read_text();
    peer_a.send_text(
        &NativePacket::connect("/studio-live", Some(json!({ "userName": "Alice" }))).encode_text(),
    );
    let conn_a = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(conn_a.kind, NativePacketKind::Connect);
    assert_eq!(conn_a.nsp, "/studio-live");
    let sid_a = conn_a.data.unwrap()["sid"].as_str().unwrap().to_string();

    let mut peer_b =
        WsTestClient::connect(handle.addr(), "/studio-live", "http://localhost:5173")
            .expect("peer B connect");
    let _open_b = peer_b.read_text();
    peer_b.send_text(
        &NativePacket::connect("/studio-live", Some(json!({ "userName": "Bob" }))).encode_text(),
    );
    let conn_b = NativePacket::decode_text(&peer_b.read_text()).unwrap();
    let sid_b = conn_b.data.unwrap()["sid"].as_str().unwrap().to_string();

    let mut peer_c =
        WsTestClient::connect(handle.addr(), "/studio-live-collab", "http://localhost:5173")
            .expect("peer C connect");
    let _open_c = peer_c.read_text();
    peer_c.send_text(
        &NativePacket::connect("/studio-live-collab", Some(json!({ "userName": "Carol" })))
            .encode_text(),
    );
    let sid_c = NativePacket::decode_text(&peer_c.read_text())
        .unwrap()
        .data
        .unwrap()["sid"]
        .as_str()
        .unwrap()
        .to_string();
    peer_c.send_text(
        &NativePacket::event(
            "/studio-live-collab",
            Some(1),
            "studio:join",
            vec![json!({ "workId": "work-other" })],
        )
        .encode_text(),
    );
    let _ = peer_c.read_text();

    peer_a.send_text(
        &NativePacket::event(
            "/studio-live",
            Some(1),
            "studio:join",
            vec![json!({ "workId": "work-99" })],
        )
        .encode_text(),
    );
    let join_a = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(join_a.data.unwrap()[0]["ok"], json!(true));

    peer_b.send_text(
        &NativePacket::event(
            "/studio-live",
            Some(2),
            "studio:join",
            vec![json!({ "workId": "work-99" })],
        )
        .encode_text(),
    );
    let joined_notice = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(
        joined_notice.event_name_and_args().unwrap().0,
        "studio:peer-joined"
    );
    let join_b = NativePacket::decode_text(&peer_b.read_text()).unwrap();
    let join_b_payload = join_b.data.unwrap()[0].clone();
    assert_eq!(join_b_payload["peers"].as_array().unwrap().len(), 2);
    assert_eq!(join_b_payload["data"]["self"]["connectionId"], json!(sid_b));
    assert_eq!(join_b_payload["data"]["self"]["role"], json!("viewer"));
    assert_eq!(join_b_payload["data"]["participants"].as_array().unwrap().len(), 2);
    assert_eq!(join_b_payload["data"]["locks"], json!([]));
    assert_eq!(join_b_payload["data"]["lockSnapshotRevision"], json!("0"));
    assert!(join_b_payload["data"]["crdtWireSelectionEpoch"].is_string());

    peer_a.send_text(
        &NativePacket::event(
            "/studio-live",
            Some(3),
            "studio:lock",
            vec![json!({ "workId": "work-99", "cutId": "cut-1" })],
        )
        .encode_text(),
    );
    let _ = peer_b.read_text();
    let ack_lock_a = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(ack_lock_a.data.unwrap()[0]["locked"], json!(true));

    peer_b.send_text(
        &NativePacket::event(
            "/studio-live",
            Some(4),
            "studio:lock",
            vec![json!({ "workId": "work-99", "cutId": "cut-1" })],
        )
        .encode_text(),
    );
    let lock_conflict = NativePacket::decode_text(&peer_b.read_text()).unwrap();
    assert_eq!(
        lock_conflict.data.unwrap()[0]["code"],
        json!("LOCK_CONFLICT")
    );

    let sig_msg = NativePacket::event(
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
    peer_a.send_text(&sig_msg.encode_text());
    let relayed_sig = NativePacket::decode_text(&peer_b.read_text()).unwrap();
    let (ev, args) = relayed_sig.event_name_and_args().unwrap();
    assert_eq!(ev, "studio:signal");
    assert_eq!(args[0]["fromConnectionId"], json!(sid_a));
    assert_eq!(args[0]["fromName"], json!("Alice"));
    let _sig_ack = peer_a.read_text();

    let cross_room = NativePacket::event(
        "/studio-live",
        Some(6),
        "studio:signal",
        vec![json!({ "workId": "work-99", "targetConnectionId": sid_c, "kind": "bye" })],
    );
    peer_a.send_text(&cross_room.encode_text());
    let cross_ack = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(
        cross_ack.data.unwrap()[0]["code"],
        json!("SAME_ROOM_REQUIRED")
    );

    let tscr_update = encode_tscr_envelope(TscrKind::Update, b"brush-stroke-1").unwrap();
    let update_pkt = NativePacket::event(
        "/studio-live",
        Some(7),
        "studio:crdt:binary:update",
        vec![json!({ "workId": "work-99", "data": binary_placeholder(0) })],
    );
    peer_a.send_binary(&update_pkt.encode_binary_frame(&[&tscr_update]).unwrap());
    let ack_crdt = NativePacket::decode_text(&peer_a.read_text()).unwrap();
    assert_eq!(ack_crdt.data.unwrap()[0]["stateVersion"], json!(1));

    let (relay_pkt, relay_bins) = NativePacket::decode_binary(&peer_b.read_binary()).unwrap();
    assert_eq!(relay_pkt.kind, NativePacketKind::Event);
    assert_eq!(relay_bins, vec![tscr_update]);

    let sync1 = YjsSyncMessage::SyncStep1(YjsStateVector::default().encode()).encode();
    let req_diff = encode_tscr_envelope(TscrKind::SyncDiff, &sync1).unwrap();
    let sync_pkt = NativePacket::event(
        "/studio-live",
        Some(8),
        "studio:crdt:binary:sync",
        vec![json!({ "workId": "work-99", "data": binary_placeholder(0) })],
    );
    peer_b.send_binary(&sync_pkt.encode_binary_frame(&[&req_diff]).unwrap());
    let (sync_reply, sync_bins) = NativePacket::decode_binary(&peer_b.read_binary()).unwrap();
    assert_eq!(
        sync_reply.event_name_and_args().unwrap().0,
        "studio:crdt:binary:sync"
    );
    let sync_env = decode_tscr_envelope(&sync_bins[0]).unwrap();
    assert_eq!(
        YjsSyncMessage::decode(&sync_env.payload).unwrap(),
        YjsSyncMessage::SyncStep2(b"brush-stroke-1".to_vec())
    );
    let _sync_ack = peer_b.read_text();

    let mut http = KeepAliveClient::connect(handle.addr());
    let non_ws = http.send("GET", "/studio-live", &[], &[]);
    assert_eq!(non_ws.status, 426);
    assert_eq!(non_ws.header("upgrade"), Some("websocket"));

    handle.shutdown();
}

#[test]
fn raw_stroke_ws_greets_tssp_and_fans_out_valid_spatial_pose_without_tscr_receipts() {
    use crate::common::signup_and_login;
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
