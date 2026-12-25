#![forbid(unsafe_code)]
//! `studio_scenario_node` 13개 라우트 · 원장 불변식 · SSRF · 래스터 검증 단위 테스트.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

use super::super::domain_store::Ledger;
use super::super::CoreState;
use super::comfy_runtime::{
    cached_loopback_client, execute_runtime_http, validate_scenario_runtime_base_url,
};
use super::comfy_templates::normalize_comfy_upload_file_name;
use super::ledger::{
    claim_dispatch_in_ledger, complete_dispatch_in_ledger, ClaimDispatchParams,
    DISPATCH_ACTIVE_WINDOW_MS, MAX_DISPATCHES_TOTAL, MAX_LEDGER_BYTES,
};
use super::raster_inspector::inspect_comfy_input_raster_bytes;
use super::{handle, matches_path, ScenarioNodeLedger, StoredScenarioDispatch};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, sha256_hex};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;

const SCRIPT: &str = "S#1. 중앙역 (낮)\n주은: 원고를 지켜.\n\nS#2. 열차 (노을)\n도윤: 함께 가자.\n\nS#3. 광장 (낮)\n주은: 이 대사를 바꾸지 마.";
const TINY_PNG_B64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+WdZbrcAAAAASUVORK5CYII=";

fn req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = body.map(|v| Bytes::from(serde_json::to_vec(&v).unwrap())).unwrap_or_default();
    HttpRequest {
        method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
        headers: headers.into_iter().map(|(k, v)| (k.to_ascii_lowercase(), v.into())).collect(),
        body: bytes,
    }
}

fn ctx(uid: Option<&str>, src: Option<AuthSource>) -> RequestContext {
    RequestContext {
        request_id: "req_sn".into(),
        auth_user: uid.map(|u| VerifiedSession { user_id: u.into(), session_version: 1, expires_at_ms: u64::MAX }),
        auth_source: src,
    }
}

fn body_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

fn state() -> CoreState {
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "mem")
}

#[test]
fn scenario_node_full_lifecycle_isolation_cas_and_validation() {
    let st = state();
    let ledger = Mutex::new(ScenarioNodeLedger::default());
    assert!(matches_path("/api/studio-ai/scenario-node/projects"));
    assert!(matches_path("/api/studio-ai/scenario-node/dispatch-comfy"));
    assert!(!matches_path("/api/studio-ai/scenario-node"));

    // 401 without auth
    assert_eq!(handle(&st, &ledger, &req(HttpMethod::Get, "/api/studio-ai/scenario-node/projects", vec![], None), &ctx(None, None)).err().unwrap().status, 401);

    // Cookie POST without CSRF -> 403
    let csrf = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/parse", vec![], Some(json!({ "title": "열차", "rawScenarioText": SCRIPT }))), &ctx(Some("u1"), Some(AuthSource::Cookie))).unwrap().unwrap();
    assert_eq!(csrf.status, 403);

    // Parse -> revision 1
    let parsed = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/parse", vec![], Some(json!({ "title": "열차", "rawScenarioText": SCRIPT, "genre": "modern-thriller" }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(parsed.status, 200);
    let pj = body_json(&parsed);
    let pid = pj["graph"]["projectId"].as_str().unwrap().to_string();
    assert_eq!(pj["revision"], 1);
    assert_eq!(pj["graph"]["scenes"].as_array().unwrap().len(), 3);
    assert_eq!(pj["yieldMetrics"]["totalPlannedTakes"], 3);

    // Owner isolation on GET
    assert_eq!(handle(&st, &ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/scenario-node/projects/{pid}"), vec![], None), &ctx(Some("u2"), None)).err().unwrap().status, 404);

    // Chat edit preserves untouched scenes [1, 2] & dialogue verbatim
    let edited = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/chat-edit", vec![], Some(json!({ "projectId": pid, "expectedRevision": 1, "chatInstruction": "3씬 밤으로 어둡고 불안하게" }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    let ej = body_json(&edited);
    assert_eq!(ej["revision"], 2);
    assert_eq!(ej["untouchedSceneNumbers"], json!([1, 2]));
    assert_eq!(ej["graph"]["scenes"][2]["timeOfDay"], "night");
    assert_eq!(ej["graph"]["scenes"][2]["mood"], "uneasy-dark");
    assert_eq!(ej["graph"]["scenes"][2]["dialogues"][0]["line"], "이 대사를 바꾸지 마.");

    // Writer batch + Conti batch + Retake append/select
    let writer = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/writer-batch", vec![], Some(json!({ "projectId": pid, "expectedRevision": 2, "toneProfileId": "ton-noir-thriller" }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&writer)["revision"], 3);
    let conti = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/conti-batch", vec![], Some(json!({ "projectId": pid, "expectedRevision": 3, "cameraRule": "extreme-closeup" }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&conti)["revision"], 4);
    assert!(body_json(&conti)["comfyWorkflowJson"].as_str().unwrap().contains("CheckpointLoaderSimple"));
    let app = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/retake", vec![], Some(json!({ "projectId": pid, "expectedRevision": 4, "shotId": "scene-3-shot-1", "action": "append", "variationNoteKo": "흔들림 억제" }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&app)["revision"], 5);
    let sel = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/retake", vec![], Some(json!({ "projectId": pid, "expectedRevision": 5, "shotId": "scene-3-shot-1", "action": "select", "versionIndex": 0 }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    let sj = body_json(&sel);
    assert_eq!(sj["revision"], 6);
    assert_eq!(sj["graph"]["scenes"][2]["shots"][0]["activeRetakeIndex"], 0);

    // PUT idempotent retry (expectedRevision=5 with same graph -> returns rev 6 without increment)
    let idemp = handle(&st, &ledger, &req(HttpMethod::Put, &format!("/api/studio-ai/scenario-node/projects/{pid}"), vec![], Some(json!({ "graph": sj["graph"], "expectedRevision": 5 }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&idemp)["revision"], 6);

    // Stale revision conflict -> 409
    let mut changed = sj["graph"].clone();
    changed["title"] = json!("변경됨");
    assert_eq!(handle(&st, &ledger, &req(HttpMethod::Put, &format!("/api/studio-ai/scenario-node/projects/{pid}"), vec![], Some(json!({ "graph": changed, "expectedRevision": 4 }))), &ctx(Some("u1"), None)).err().unwrap().status, 409);

    // Synopsis assist + Runtime status + Unconfigured Comfy upload/dispatch -> 503
    let syn = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/synopsis-assist", vec![], Some(json!({ "synopsisText": "주은은 중앙역에서 단서를 찾는다." }))), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(syn.status, 200);
    let rs = handle(&st, &ledger, &req(HttpMethod::Get, "/api/studio-ai/scenario-node/runtime-status", vec![], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&rs)["endpoints"].as_array().unwrap().len(), 3);

    if std::env::var("STUDIO_COMFYUI_API_URL").ok().filter(|s| !s.trim().is_empty()).is_none() {
        let up_503 = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/upload-comfy-input", vec![], Some(json!({ "projectId": pid, "expectedRevision": 6, "fileName": "가이드.png", "imageBase64": TINY_PNG_B64 }))), &ctx(Some("u1"), None)).err().unwrap();
        assert_eq!(up_503.status, 503);
        assert_eq!(up_503.body["code"], "SCENARIO_RUNTIME_UNCONFIGURED");

        let dp_503 = handle(&st, &ledger, &req(HttpMethod::Post, "/api/studio-ai/scenario-node/dispatch-comfy", vec![("idempotency-key", "scenario-idem-123")], Some(json!({ "projectId": pid, "expectedRevision": 6, "cutId": "scene-1-cut-1" }))), &ctx(Some("u1"), None)).err().unwrap();
        assert_eq!(dp_503.status, 503);
        assert_eq!(dp_503.body["code"], "SCENARIO_RUNTIME_UNCONFIGURED");
    }
    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn ssrf_raster_and_filename_normalization_boundaries() {
    for bad in ["https://127.0.0.2", "https://localhost.", "https://[::ffff:127.0.0.1]", "https://169.254.169.254", "https://10.1.1.1", "https://[fc00::1]", "https://svc.internal", "https://u:p@comfy.example.com", "https://comfy.example.com/?k=1"] {
        assert!(validate_scenario_runtime_base_url(bad, true, true).is_err(), "must reject {bad}");
    }
    assert_eq!(validate_scenario_runtime_base_url("https://fd.example.com", true, false).unwrap().0, "https://fd.example.com");
    assert!(validate_scenario_runtime_base_url("http://localhost:8188", false, false).is_err());
    assert_eq!(validate_scenario_runtime_base_url("http://localhost:8188/", false, true).unwrap().0, "http://localhost:8188");

    // Static PNG valid; garbage & animated WebP rejected
    let png = super::raster_inspector::decode_canonical_base64(TINY_PNG_B64).unwrap();
    let info = inspect_comfy_input_raster_bytes(&png).unwrap();
    assert_eq!((info.mime, info.width, info.height), ("image/png", 2, 2));
    assert!(inspect_comfy_input_raster_bytes(b"not-an-image").is_err());
    // Animated WebP with VP8X animation flag (0x02) must fail
    let mut anim_webp = b"RIFF".to_vec();
    anim_webp.extend_from_slice(&22u32.to_le_bytes());
    anim_webp.extend_from_slice(b"WEBP");
    anim_webp.extend_from_slice(b"VP8X");
    anim_webp.extend_from_slice(&10u32.to_le_bytes());
    anim_webp.extend_from_slice(&[0x02, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    assert!(inspect_comfy_input_raster_bytes(&anim_webp).is_err());

    let norm = normalize_comfy_upload_file_name("../한글 가이드!.png", "image/png", "abcd1234").unwrap();
    assert_eq!(norm, "studio_input_abcd1234.png");
    let _ = base64_encode(&png);
}

#[test]
fn jpeg_short_sof0_segment_returns_error_without_panic() {
    // Crafted JPEG with APP0 padding (to pass >= 12-byte header check) + SOF0 seg_len = 2
    // so unguarded bytes[off + 7] would panic out-of-bounds.
    let sof0_len2: Vec<u8> = vec![
        0xff, 0xd8, // SOI
        0xff, 0xe0, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, // APP0 len=6
        0xff, 0xc0, 0x00, 0x02, // SOF0 seg_len=2 (off=12, off+7=19 >= len=16)
        0xff, 0xd9, // EOI
    ];
    assert!(inspect_comfy_input_raster_bytes(&sof0_len2).is_err());

    // Exact boundary: SOF0 seg_len = 5 (off=10, off+5=15, EOI at 15..17, off+7 == len)
    let sof0_len5: Vec<u8> = vec![
        0xff, 0xd8,
        0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
        0xff, 0xc0, 0x00, 0x05, 0x08, 0x00, 0x01,
        0xff, 0xd9,
    ];
    assert!(inspect_comfy_input_raster_bytes(&sof0_len5).is_err());

    // SOF0 seg_len = 7 (too short for component count at off + 7)
    let sof0_len7: Vec<u8> = vec![
        0xff, 0xd8,
        0xff, 0xc0, 0x00, 0x07, 0x08, 0x00, 0x01, 0x00, 0x01,
        0xff, 0xd9,
    ];
    assert!(inspect_comfy_input_raster_bytes(&sof0_len7).is_err());

    // End-to-end upload-comfy-input returns 400 (not panic) for crafted short SOF0 JPEG
    let st = state();
    let ledger = Mutex::new(ScenarioNodeLedger::default());
    let parsed = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/scenario-node/parse",
            vec![],
            Some(json!({ "title": "열차", "rawScenarioText": SCRIPT })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    let pid = body_json(&parsed)["graph"]["projectId"].as_str().unwrap().to_string();
    let err = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/scenario-node/upload-comfy-input",
            vec![],
            Some(json!({
                "projectId": pid,
                "expectedRevision": 1,
                "fileName": "bad.jpg",
                "imageBase64": base64_encode(&sof0_len2),
            })),
        ),
        &ctx(Some("u1"), None),
    )
    .err()
    .unwrap();
    assert_eq!(err.status, 400);
    assert_eq!(err.body["code"], "INVALID_SCENARIO_INPUT");
}

#[test]
fn dispatch_ledger_capacity_eviction_and_byte_budget_keep_valid() {
    let st = state();
    let ledger_mutex = Mutex::new(ScenarioNodeLedger::default());
    let p1 = handle(
        &st,
        &ledger_mutex,
        &req(HttpMethod::Post, "/api/studio-ai/scenario-node/parse", vec![], Some(json!({ "title": "P1", "rawScenarioText": SCRIPT }))),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    let pid1 = body_json(&p1)["graph"]["projectId"].as_str().unwrap().to_string();
    let p2 = handle(
        &st,
        &ledger_mutex,
        &req(HttpMethod::Post, "/api/studio-ai/scenario-node/parse", vec![], Some(json!({ "title": "P2", "rawScenarioText": SCRIPT }))),
        &ctx(Some("u2"), None),
    )
    .unwrap()
    .unwrap();
    let pid2 = body_json(&p2)["graph"]["projectId"].as_str().unwrap().to_string();

    let now_ms: u64 = 1_760_000_000_000;
    let hash64 = sha256_hex(b"seed");
    let mut ledger = ledger_mutex.into_inner().unwrap();
    for i in 0..MAX_DISPATCHES_TOTAL {
        let id = format!("sn_seed_{i:04}");
        let (state_str, created_at_ms) = if i == 0 {
            ("accepted", now_ms - 30_000)
        } else if i == 1 {
            ("accepted", now_ms - 20_000)
        } else {
            ("submitting", now_ms - 5_000)
        };
        ledger.dispatches.insert(
            id.clone(),
            StoredScenarioDispatch {
                id,
                user_id: format!("other-{i}"),
                project_id: pid1.clone(),
                project_revision: 1,
                key_hash: hash64.clone(),
                request_hash: hash64.clone(),
                state: state_str.into(),
                prompt_id: None,
                origin: None,
                created_at_ms,
                updated_at_ms: created_at_ms,
            },
        );
    }
    assert_eq!(ledger.dispatches.len(), MAX_DISPATCHES_TOTAL);
    assert!(ledger.valid());

    // Inserting at MAX_DISPATCHES_TOTAL evicts oldest non-submitting (sn_seed_0000) and stays valid
    let claimed = claim_dispatch_in_ledger(
        &mut ledger,
        &ClaimDispatchParams {
            user_id: "u1",
            project_id: &pid1,
            expected_revision: 1,
            dispatch_id: "sn_u1_new",
            key_hash: &hash64,
            request_hash: &hash64,
            now_ms,
        },
    )
    .unwrap();
    assert_eq!(claimed["replayed"], false);
    assert!(!ledger.dispatches.contains_key("sn_seed_0000"));
    assert!(ledger.dispatches.contains_key("sn_seed_0001"));
    assert!(ledger.dispatches.contains_key("sn_u1_new"));
    assert_eq!(ledger.dispatches.len(), MAX_DISPATCHES_TOTAL);
    assert!(ledger.valid());

    // Make remaining accepted dispatch actively submitting -> all 4,096 actively submitting -> 503
    if let Some(d) = ledger.dispatches.get_mut("sn_seed_0001") {
        d.state = "submitting".into();
        d.created_at_ms = now_ms - 5_000;
    }
    let cap_err = claim_dispatch_in_ledger(
        &mut ledger,
        &ClaimDispatchParams {
            user_id: "u2",
            project_id: &pid2,
            expected_revision: 1,
            dispatch_id: "sn_u2_blocked",
            key_hash: &hash64,
            request_hash: &hash64,
            now_ms,
        },
    )
    .err()
    .unwrap();
    assert_eq!(cap_err.status, 503);
    assert_eq!(cap_err.body["code"], "SCENARIO_DISPATCH_CAPACITY");
    assert_eq!(ledger.dispatches.len(), MAX_DISPATCHES_TOTAL);
    assert!(ledger.valid());

    // Once a submitting entry ages past DISPATCH_ACTIVE_WINDOW_MS (still < 1h), it becomes evictable
    if let Some(d) = ledger.dispatches.get_mut("sn_seed_0002") {
        d.created_at_ms = now_ms - DISPATCH_ACTIVE_WINDOW_MS - 1_000;
    }
    assert!(claim_dispatch_in_ledger(
        &mut ledger,
        &ClaimDispatchParams {
            user_id: "u2",
            project_id: &pid2,
            expected_revision: 1,
            dispatch_id: "sn_u2_ok",
            key_hash: &hash64,
            request_hash: &hash64,
            now_ms,
        },
    )
    .is_ok());
    assert!(!ledger.dispatches.contains_key("sn_seed_0002"));
    assert_eq!(ledger.dispatches.len(), MAX_DISPATCHES_TOTAL);
    assert!(ledger.valid());

    // Byte-budget rollback guard on both claim and completion (MAX_LEDGER_BYTES = 8 MiB)
    let mut tight = ScenarioNodeLedger::default();
    let template_proj = ledger.projects["u1"][&pid1].clone();
    tight.projects.entry("u1".into()).or_default().insert(pid1.clone(), template_proj.clone());
    tight.dispatches.insert(
        "sn_sub_tight".into(),
        StoredScenarioDispatch {
            id: "sn_sub_tight".into(),
            user_id: "u2".into(),
            project_id: pid1.clone(),
            project_revision: 1,
            key_hash: hash64.clone(),
            request_hash: hash64.clone(),
            state: "submitting".into(),
            prompt_id: None,
            origin: None,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        },
    );
    let mut pad_idx = 0usize;
    loop {
        let cur_len = serde_json::to_vec(&tight).unwrap().len();
        if MAX_LEDGER_BYTES.saturating_sub(cur_len) < 250_000 {
            break;
        }
        let mut p = template_proj.clone();
        p.graph.project_id = format!("proj-pad-{pad_idx:02}");
        p.graph.source_text = "x".repeat(240_000);
        tight.projects.entry("pad-user".into()).or_default().insert(p.graph.project_id.clone(), p);
        pad_idx += 1;
    }
    let mut final_pad = template_proj.clone();
    final_pad.graph.project_id = "proj-pad-final".into();
    final_pad.graph.source_text = String::new();
    tight.projects.entry("pad-user".into()).or_default().insert("proj-pad-final".into(), final_pad);
    let base_len = serde_json::to_vec(&tight).unwrap().len();
    let fill = MAX_LEDGER_BYTES.saturating_sub(base_len + 80);
    tight.projects.get_mut("pad-user").unwrap().get_mut("proj-pad-final").unwrap().graph.source_text =
        "x".repeat(fill);
    assert!(tight.valid());
    let rev_before = tight.revision;

    let claim_over = claim_dispatch_in_ledger(
        &mut tight,
        &ClaimDispatchParams {
            user_id: "u1",
            project_id: &pid1,
            expected_revision: 1,
            dispatch_id: "sn_over_budget",
            key_hash: &hash64,
            request_hash: &hash64,
            now_ms,
        },
    )
    .err()
    .unwrap();
    assert_eq!(claim_over.status, 503);
    assert_eq!(claim_over.body["code"], "SCENARIO_DISPATCH_CAPACITY");
    assert!(!tight.dispatches.contains_key("sn_over_budget"));
    assert_eq!(tight.revision, rev_before);
    assert!(tight.valid());

    let long_meta = (
        "prompt_id_0123456789_abcdefghijklmnopqrstuvwxyz".to_string(),
        "https://comfy.example.com/very/long/origin/path/exceeding/remaining/eighty/bytes".to_string(),
    );
    let comp_over = complete_dispatch_in_ledger(&mut tight, "sn_sub_tight", Some(&long_meta), now_ms + 500)
        .err()
        .unwrap();
    assert_eq!(comp_over.status, 503);
    assert_eq!(comp_over.body["code"], "SCENARIO_DISPATCH_CAPACITY");
    assert_eq!(tight.dispatches["sn_sub_tight"].state, "submitting");
    assert!(tight.dispatches["sn_sub_tight"].prompt_id.is_none());
    assert_eq!(tight.revision, rev_before);
    assert!(tight.valid());
}

#[test]
fn mixed_case_paths_loopback_client_cache_and_long_scene_header_roundtrip() {
    let st = state();
    let ledger = Mutex::new(ScenarioNodeLedger::default());

    // [LOW-5] 1,000-char scene header truncates loc_name & scene.title to <= 500 chars and passes PUT
    let long_name = "한".repeat(1_000);
    let long_script = format!("S#1. {long_name} (낮)\n주은: 긴 제목 테스트 대사.");
    let parsed = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/scenario-node/parse",
            vec![],
            Some(json!({ "title": "긴 헤더", "rawScenarioText": long_script })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(parsed.status, 200);
    let pj = body_json(&parsed);
    let pid = pj["graph"]["projectId"].as_str().unwrap().to_string();
    let loc_name = pj["graph"]["locations"][0]["name"].as_str().unwrap();
    let scene_title = pj["graph"]["scenes"][0]["title"].as_str().unwrap();
    let scene_loc = pj["graph"]["scenes"][0]["locationName"].as_str().unwrap();
    assert_eq!(loc_name.chars().count(), 500);
    assert_eq!(scene_title.chars().count(), 500);
    assert_eq!(scene_loc, loc_name);

    // [LOW-3] Mixed-case prefix + trailing slash works on GET & PUT while preserving case-sensitive ID
    let mut mixed_graph = pj["graph"].clone();
    mixed_graph["projectId"] = json!("Proj-MixedCase-01");
    let put_mixed = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Put,
            "/API/Studio-AI/Scenario-Node/Projects/Proj-MixedCase-01/",
            vec![],
            Some(json!({ "graph": mixed_graph, "expectedRevision": 0 })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(put_mixed.status, 200);
    assert_eq!(body_json(&put_mixed)["revision"], 1);

    let get_mixed = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Get,
            "/API/Studio-AI/Scenario-Node/Projects/Proj-MixedCase-01/",
            vec![],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(get_mixed.status, 200);
    assert_eq!(body_json(&get_mixed)["graph"]["projectId"], "Proj-MixedCase-01");

    // Round-trip the original parsed graph through PUT /projects/:id -> 200 (revision 2)
    let mut g2 = pj["graph"].clone();
    g2["title"] = json!("긴 헤더 저장 확인");
    let put_orig = handle(
        &st,
        &ledger,
        &req(
            HttpMethod::Put,
            &format!("/API/Studio-AI/Scenario-Node/Projects/{pid}/"),
            vec![],
            Some(json!({ "graph": g2, "expectedRevision": 1 })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(put_orig.status, 200);
    assert_eq!(body_json(&put_orig)["revision"], 2);

    // [LOW-4] Loopback client cache reuses Arc per origin & execute_runtime_http respects mock state.outbound
    let c1 = cached_loopback_client("http://localhost:8188/prompt");
    let c2 = cached_loopback_client("http://localhost:8188/object_info");
    let c3 = cached_loopback_client("http://localhost:8189/object_info");
    assert!(Arc::ptr_eq(&c1, &c2));
    assert!(!Arc::ptr_eq(&c1, &c3));

    struct LoopbackMock(Mutex<usize>);
    impl OutboundHttpClient for LoopbackMock {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            *self.0.lock().unwrap() += 1;
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from_static(b"{}") })
        }
    }
    let mock = Arc::new(LoopbackMock(Mutex::new(0)));
    let mock_state = state().with_outbound(mock.clone());
    let resp = execute_runtime_http(
        &mock_state,
        "http://localhost:8188",
        true,
        &OutboundRequest {
            method: "GET".into(),
            url: "http://localhost:8188/object_info".into(),
            headers: vec![],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1_024,
        },
    )
    .unwrap();
    assert_eq!(resp.status, 200);
    assert_eq!(*mock.0.lock().unwrap(), 1);
}
