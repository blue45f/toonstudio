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
        &serde_json::to_vec(&json!({"action":"fork","parent":"main","child":"cut-experiment"})).unwrap(),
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
