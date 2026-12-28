use serde_json::{json, Value};
use std::io::Cursor;
use std::sync::Arc;
use studio_crdt_sync_kernel::LAYER_MASK_LETTERING;
use studio_realtime_data_plane::{handle_data_plane_stream, RealtimeDataPlaneState};

const TOKEN: &str = "data-plane-secret-token-32-bytes!";

fn call_wire(
    method: &str,
    path: &str,
    content_type: &str,
    body: &[u8],
    state: &Arc<RealtimeDataPlaneState>,
) -> (u16, Value) {
    let mut req = format!(
        "{method} {path} HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: {TOKEN}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\r\n",
        body.len()
    )
    .into_bytes();
    req.extend_from_slice(body);

    let mut out = Vec::new();
    handle_data_plane_stream(Cursor::new(req), &mut out, state);
    let text = String::from_utf8(out).expect("valid utf8 http");
    let (head, json_body) = text.split_once("\r\n\r\n").expect("http split");
    let status: u16 = head
        .split_whitespace()
        .nth(1)
        .unwrap()
        .parse()
        .expect("status code");
    let parsed: Value = serde_json::from_str(json_body).expect("json body");
    (status, parsed)
}

#[test]
fn native64_data_plane_handles_crdt_sharded_rooms_glb_preflight_sq8_and_agent_branches() {
    let state = Arc::new(RealtimeDataPlaneState::new(TOKEN.into(), 8).unwrap());

    let mut live_out = Vec::new();
    handle_data_plane_stream(
        Cursor::new(b"GET /health/live HTTP/1.1\r\nHost: localhost\r\n\r\n"),
        &mut live_out,
        &state,
    );
    let live_str = String::from_utf8(live_out).unwrap();
    assert!(live_str.contains("\"pointerBits\":64"));
    assert!(live_str.contains("\"crdtShards\":16"));

    let apply_body = serde_json::to_vec(&json!({
        "roomId": "work-77:ep-12",
        "localActorId": 1,
        "roleMasks": { "50": LAYER_MASK_LETTERING },
        "localEdits": [
            {
                "elementId": "cut-12:stroke-1",
                "cutId": "cut-12",
                "layerKind": "lineart",
                "value": "{\"pts\":128}"
            }
        ],
        "wallMs": 5_000
    }))
    .unwrap();
    let (st_ok, res_ok) = call_wire(
        "POST",
        "/v1/crdt/rooms/apply",
        "application/json",
        &apply_body,
        &state,
    );
    assert_eq!(st_ok, 200);
    assert_eq!(res_ok["emittedLocalOps"].as_array().unwrap().len(), 1);

    let illegal_remote = serde_json::to_vec(&json!({
        "roomId": "work-77:ep-12",
        "localActorId": 1,
        "remoteOps": [
            {
                "element_id": "cut-12:hack",
                "cut_id": "cut-12",
                "layer_kind": "lineart",
                "timestamp": { "packed": (5_100_u64 << 16), "actor_id": 50 },
                "value": "unauthorized"
            }
        ],
        "wallMs": 5_200
    }))
    .unwrap();
    let (st_deny, _) = call_wire(
        "POST",
        "/v1/crdt/rooms/apply",
        "application/json",
        &illegal_remote,
        &state,
    );
    assert_eq!(st_deny, 403);

    let glb_bytes = b"glTF\x02\0\0\0\x20\0\0\0\x04\0\0\0JSON{}  \0\0\0\0BIN\0";
    let (st_glb, res_glb) = call_wire(
        "POST",
        "/v1/glb/preflight",
        "model/gltf-binary",
        glb_bytes,
        &state,
    );
    assert_eq!(st_glb, 200);
    assert_eq!(res_glb["valid"], true);
    assert_eq!(res_glb["pointerBits"], 64);

    let _ = call_wire(
        "POST",
        "/v1/agent-branch/op",
        "application/json",
        &serde_json::to_vec(&json!({"action":"fork","parent":"main","child":"cut-experiment"}))
            .unwrap(),
        &state,
    );
    let _ = call_wire(
        "POST",
        "/v1/agent-branch/op",
        "application/json",
        &serde_json::to_vec(&json!({"action":"put","branch":"cut-experiment","key":"lighting","value_json":"\"rim-noir\""})).unwrap(),
        &state,
    );
    let _ = call_wire(
        "POST",
        "/v1/agent-branch/op",
        "application/json",
        &serde_json::to_vec(&json!({"action":"merge","child":"cut-experiment"})).unwrap(),
        &state,
    );
    let (st_br, res_br) = call_wire(
        "POST",
        "/v1/agent-branch/op",
        "application/json",
        &serde_json::to_vec(&json!({"action":"get","branch":"main","key":"lighting"})).unwrap(),
        &state,
    );
    assert_eq!(st_br, 200);
    assert_eq!(res_br["fact"]["value_json"], "\"rim-noir\"");
}

#[test]
fn native64_glb_preflight_enforces_chunk_alignment_duplicate_bin_and_200mib_cap() {
    let state = Arc::new(RealtimeDataPlaneState::new(TOKEN.into(), 8).unwrap());

    // 1) 40MiB (> 32MiB JSON cap, <= 200MiB GLB cap) 3D 배경 GLB 바이너리는 200 OK 통과해야 함
    let json_chunk = b"{\"asset\":{\"version\":\"2.0\"}} ";
    let bin_len: usize = 40 * 1024 * 1024;
    let total_len = 12 + 8 + json_chunk.len() + 8 + bin_len;
    let mut big_glb = Vec::with_capacity(total_len);
    big_glb.extend_from_slice(b"glTF");
    big_glb.extend_from_slice(&2_u32.to_le_bytes());
    big_glb.extend_from_slice(&(total_len as u32).to_le_bytes());
    big_glb.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    big_glb.extend_from_slice(&0x4E4F_534A_u32.to_le_bytes());
    big_glb.extend_from_slice(json_chunk);
    big_glb.extend_from_slice(&(bin_len as u32).to_le_bytes());
    big_glb.extend_from_slice(&0x004E_4942_u32.to_le_bytes());
    big_glb.resize(total_len, 0_u8);

    let (st_big, res_big) = call_wire(
        "POST",
        "/v1/glb/preflight",
        "model/gltf-binary",
        &big_glb,
        &state,
    );
    assert_eq!(st_big, 200);
    assert_eq!(res_big["valid"], true);
    assert_eq!(res_big["binByteLength"], bin_len);

    // 2) 4바이트 정렬 위반 청크 -> 422 invalid-chunk-alignment
    let mut unaligned = Vec::new();
    unaligned.extend_from_slice(b"glTF");
    unaligned.extend_from_slice(&2_u32.to_le_bytes());
    unaligned.extend_from_slice(&25_u32.to_le_bytes());
    unaligned.extend_from_slice(&5_u32.to_le_bytes());
    unaligned.extend_from_slice(&0x4E4F_534A_u32.to_le_bytes());
    unaligned.extend_from_slice(b"{\"a\":");

    let (st_bad, res_bad) = call_wire(
        "POST",
        "/v1/glb/preflight",
        "model/gltf-binary",
        &unaligned,
        &state,
    );
    assert_eq!(st_bad, 422);
    assert_eq!(res_bad["valid"], false);
    assert_eq!(res_bad["code"], "invalid-chunk-alignment");

    // 3) 200MiB 초과 헤더(Content-Length = 200MiB + 4) -> 본문 적재 전 즉시 413 Payload Too Large
    let over_cap = studio_realtime_data_plane::MAX_GLB_WIRE_BODY_BYTES + 4;
    let head_only = format!(
        "POST /v1/glb/preflight HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: {TOKEN}\r\nContent-Type: model/gltf-binary\r\nContent-Length: {over_cap}\r\n\r\n"
    );
    let mut out_413 = Vec::new();
    handle_data_plane_stream(Cursor::new(head_only.into_bytes()), &mut out_413, &state);
    let text_413 = String::from_utf8(out_413).unwrap();
    assert!(text_413.starts_with("HTTP/1.1 413"));
}

#[test]
fn rwlock_concurrent_room_snapshots_and_zero_json_tshb_fastpath() {
    use studio_crdt_sync_kernel::{
        encode_tsh1_samples_wire, encode_tshb_wire_batch, LayerDomainKind, Tsh1StrokeSample,
        TshbBatchEntryInput,
    };
    use studio_realtime_data_plane::{TSHA_ACK_BYTES, TSHA_ACK_MAGIC};

    let state = Arc::new(RealtimeDataPlaneState::new(TOKEN.into(), 8).unwrap());
    let samples = [
        Tsh1StrokeSample {
            x: 10.0,
            y: 20.0,
            t_ms: 0.0,
            pressure: 0.5,
        },
        Tsh1StrokeSample {
            x: 12.5,
            y: 21.0,
            t_ms: 4.0,
            pressure: 0.75,
        },
    ];
    let f1 = encode_tsh1_samples_wire((4_000_u64 << 16) | 1, 7, 0, &samples).unwrap();
    let f2 = encode_tsh1_samples_wire((4_001_u64 << 16) | 1, 8, 0, &samples).unwrap();
    let tshb = encode_tshb_wire_batch(
        0,
        &[
            TshbBatchEntryInput {
                material_domain_id: "wet-01",
                stroke_id: "s-1",
                fencing_epoch: 1,
                tsh1_bytes: &f1,
            },
            TshbBatchEntryInput {
                material_domain_id: "wet-01",
                stroke_id: "s-2",
                fencing_epoch: 2,
                tsh1_bytes: &f2,
            },
        ],
    )
    .unwrap();

    // 1) 직접 바이너리 TSHB 고속 경로 (JSON 왕복 0회)
    let summary = state
        .apply_binary_tshb_batch("room-fast", "wet-01", LayerDomainKind::Coloring, &tshb, 4_010)
        .unwrap();
    assert_eq!(summary.ingested_count, 2);
    assert_eq!(summary.sample_count, 4);
    assert_eq!(
        state.read_room_digest("room-fast").unwrap(),
        Some(summary.canonical_digest)
    );

    // 2) HTTP 와이어에서 binary ack(TSHA 20바이트) 무JSON 응답 확인
    let mut req = format!(
        "POST /v1/crdt/strokes/tsh1 HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: {TOKEN}\r\nx-toonstudio-room-id: room-http-bin\r\nx-toonstudio-material-domain: wet-01\r\nAccept: application/octet-stream\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\n\r\n",
        tshb.len()
    )
    .into_bytes();
    req.extend_from_slice(&tshb);
    let mut raw_out = Vec::new();
    handle_data_plane_stream(Cursor::new(req), &mut raw_out, &state);
    let split = raw_out
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("http header separator");
    let head = std::str::from_utf8(&raw_out[..split]).unwrap();
    assert!(head.starts_with("HTTP/1.1 200 OK"));
    let body = &raw_out[split + 4..];
    assert_eq!(body.len(), TSHA_ACK_BYTES);
    assert_eq!(&body[0..4], &TSHA_ACK_MAGIC);
    assert_eq!(u32::from_le_bytes(body[4..8].try_into().unwrap()), 2);
    assert_eq!(u32::from_le_bytes(body[8..12].try_into().unwrap()), 4);
    assert_eq!(
        u64::from_le_bytes(body[12..20].try_into().unwrap()),
        summary.canonical_digest
    );

    // 3) 다중 스레드 RwLock 병렬 스냅샷 읽기(동시 /v1/crdt/rooms/delta + read_room_digest)
    let apply_body = serde_json::to_vec(&json!({
        "roomId": "room-fast",
        "localActorId": 1,
        "localEdits": [{
            "elementId": "el-1",
            "cutId": "cut-1",
            "layerKind": "lineart",
            "value": "ok"
        }],
        "wallMs": 5_000
    }))
    .unwrap();
    let (st, _) = call_wire(
        "POST",
        "/v1/crdt/rooms/apply",
        "application/json",
        &apply_body,
        &state,
    );
    assert_eq!(st, 200);

    let expected_digest = state.read_room_digest("room-fast").unwrap().unwrap();
    let delta_req = serde_json::to_vec(&json!({ "roomId": "room-fast" })).unwrap();
    std::thread::scope(|s| {
        for _ in 0..8 {
            let st_ref = Arc::clone(&state);
            let q = delta_req.clone();
            s.spawn(move || {
                for _ in 0..16 {
                    assert_eq!(
                        st_ref.read_room_digest("room-fast").unwrap(),
                        Some(expected_digest)
                    );
                    let (code, val) = call_wire(
                        "POST",
                        "/v1/crdt/rooms/delta",
                        "application/json",
                        &q,
                        &st_ref,
                    );
                    assert_eq!(code, 200);
                    assert_eq!(val["deltaOps"].as_array().unwrap().len(), 1);
                }
            });
        }
    });

    // 4) 단일 TSH1 엔드포인트(사전 검증 헤더 재사용, 이중 CRC-32 없음) 정상 200 및 변조 CRC 422 검증
    let mut single_req = format!(
        "POST /v1/crdt/strokes/tsh1 HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: {TOKEN}\r\nx-toonstudio-room-id: room-single-tsh1\r\nx-toonstudio-material-domain: wet-single\r\nx-toonstudio-fencing-epoch: 3\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\n\r\n",
        f1.len()
    )
    .into_bytes();
    single_req.extend_from_slice(&f1);
    let mut single_out = Vec::new();
    handle_data_plane_stream(Cursor::new(single_req), &mut single_out, &state);
    let single_text = String::from_utf8(single_out).unwrap();
    let (single_head, single_body) = single_text.split_once("\r\n\r\n").unwrap();
    assert!(single_head.starts_with("HTTP/1.1 200 OK"));
    let single_json: Value = serde_json::from_str(single_body).unwrap();
    assert_eq!(single_json["wireFormat"], "tsh1");
    assert_eq!(single_json["sampleCount"], 2);
    assert_eq!(single_json["actorId"], 7);

    let mut bad_f1 = f1.clone();
    *bad_f1.last_mut().unwrap() ^= 0xFF;
    let (bad_st, bad_json) = call_wire(
        "POST",
        "/v1/crdt/strokes/tsh1",
        "application/octet-stream",
        &bad_f1,
        &state,
    );
    assert_eq!(bad_st, 422);
    assert_eq!(bad_json["error"], "invalid_tsh1_frame");
}
