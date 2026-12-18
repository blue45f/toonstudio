use super::*;
use bytes::Bytes;
use studio_crdt_sync_kernel::encode_raw_tsh1_frame;

use crate::aes_gcm::sign_session_jwt;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, ResponseBody};
use crate::routes::{dispatch_request, CoreState};

fn authed_request(
    method: HttpMethod,
    target: &str,
    body: Vec<u8>,
    state: &CoreState,
) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let now_ms = unix_timestamp_ms();
    let token = sign_session_jwt(
        "demo-artist-01",
        1,
        &state.config.auth_session_secret,
        now_ms,
    );
    let mut headers = vec![
        ("x-user-id".to_string(), token),
        (
            "content-type".to_string(),
            "application/octet-stream".to_string(),
        ),
    ];
    if method.is_csrf_protected() {
        headers.push(("origin".to_string(), "http://localhost:5173".to_string()));
    }
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers,
        body: Bytes::from(body),
    }
}

fn response_bytes(res: HttpResponse) -> Vec<u8> {
    match res.body {
        ResponseBody::Bytes(b) => b.to_vec(),
        _ => Vec::new(),
    }
}

#[test]
fn live_http_tshb_batch_ingest_orders_domain_replays_binary_and_tombstones_undo() {
    let config = ServerConfig::from_env_map(|_| None).unwrap();
    let state = CoreState::new(config);
    crate::routes::studio_stroke_access::seed_work(&state.creator_studio, "work-live-1", "reader");

    // 미인증 요청은 401로 차단
    let (p, lp, rq, q) = parse_request_target("/api/studio/strokes/tsh1?roomId=work-live-1");
    let unauthed = HttpRequest {
        method: HttpMethod::Get,
        raw_target: "/api/studio/strokes/tsh1?roomId=work-live-1".into(),
        path: p,
        normalized_lower_path: lp,
        raw_query: rq,
        query: q,
        headers: Vec::new(),
        body: Bytes::new(),
    };
    assert_eq!(dispatch_request(&unauthed, &state).status, 401);

    let f_late = encode_raw_tsh1_frame((9_000_u64 << 16) | 2, 77, 0, 18, &[0x01, 0x02, 0x03]);
    let f_early = encode_raw_tsh1_frame((8_500_u64 << 16) | 1, 88, 1, 12, &[0x09, 0x0A]);
    let tshb = encode_tshb_wire_batch(
        0,
        &[
            TshbBatchEntryInput {
                material_domain_id: "cut-01:wet-km38",
                stroke_id: "st-epoch2",
                fencing_epoch: 2,
                tsh1_bytes: &f_late,
            },
            TshbBatchEntryInput {
                material_domain_id: "cut-01:wet-km38",
                stroke_id: "st-epoch1",
                fencing_epoch: 1,
                tsh1_bytes: &f_early,
            },
        ],
    )
    .unwrap();

    let post_req = authed_request(
        HttpMethod::Post,
        "/api/studio/strokes/tsh1?roomId=work-live-1&materialDomainId=cut-01:wet-km38",
        tshb,
        &state,
    );
    let post_res = dispatch_request(&post_req, &state);
    assert_eq!(post_res.status, 200);
    let post_json: serde_json::Value = serde_json::from_slice(&response_bytes(post_res)).unwrap();
    assert_eq!(post_json["wireFormat"], "tshb");
    assert_eq!(post_json["ingestedCount"], 2);
    assert_eq!(post_json["totalSamples"], 30);
    assert_eq!(post_json["orderedDomainCount"], 2);

    // GET 바이너리 TSHB 정본 순서(fencing_epoch 1 -> 2) 리플레이 검증
    let get_bin_req = authed_request(
        HttpMethod::Get,
        "/api/studio/strokes/tsh1?roomId=work-live-1&materialDomainId=cut-01:wet-km38&format=tshb",
        Vec::new(),
        &state,
    );
    let get_bin_res = dispatch_request(&get_bin_req, &state);
    assert_eq!(get_bin_res.status, 200);
    let replay_bytes = response_bytes(get_bin_res);
    let (_flags, decoded) = verify_and_decode_tshb_wire_batch(&replay_bytes).unwrap();
    assert_eq!(decoded.len(), 2);
    assert_eq!(decoded[0].stroke_id, "st-epoch1");
    assert_eq!(decoded[1].stroke_id, "st-epoch2");

    // DELETE Undo Tombstone 기록 후 활성 스트로크 1건만 남는지 검증
    let del_req = authed_request(
        HttpMethod::Delete,
        &format!(
            "/api/studio/strokes/tsh1?roomId=work-live-1&materialDomainId=cut-01:wet-km38&strokeId=st-epoch1&fencingEpoch=1&actorId=88&hlc={}",
            (9_500_u64 << 16) | 1
        ),
        Vec::new(),
        &state,
    );
    let del_res = dispatch_request(&del_req, &state);
    assert_eq!(del_res.status, 200);
    let del_json: serde_json::Value = serde_json::from_slice(&response_bytes(del_res)).unwrap();
    assert_eq!(del_json["remainingActiveCount"], 1);

    let get_json_req = authed_request(
        HttpMethod::Get,
        "/api/studio/strokes/tsh1?roomId=work-live-1&materialDomainId=cut-01:wet-km38&format=json",
        Vec::new(),
        &state,
    );
    let get_json_res = dispatch_request(&get_json_req, &state);
    assert_eq!(get_json_res.status, 200);
    let meta: serde_json::Value = serde_json::from_slice(&response_bytes(get_json_res)).unwrap();
    assert_eq!(meta["orderedStrokeIds"], json!(["st-epoch2"]));
}
