#![forbid(unsafe_code)]
//! 순수 Rust 졸업 도메인(`studio_scenario_node` 13개 · `studio_ai_extended` 전체 22개 신규 라우트)
//! 실TCP · AES-256-GCM WAL 재기동 · MockR2Outbound 외부 아티팩트 통합 테스트.

mod common;
mod graduated_support;

use bytes::Bytes;
use common::{KeepAliveClient, RawHttpResponse};
use graduated_support::{
    base64_encode, csrf_hdrs, enable_test_r2_env, lock_env, login_cookie, make_solid_png,
    read_wal_dir_lossy, start_wal_server, temp_db_path, EnvGuard, MockMotionOutbound,
    MockR2Outbound,
};
use serde_json::{json, Value};
use std::sync::Arc;
use toonstudio_core_api::crypto::sha256_hex;
use toonstudio_core_api::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
};
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module;

const SCENARIO_SCRIPT: &str = "S#1. 중앙역 (낮)\n주은: 원고를 지켜.\n\nS#2. 열차 (노을)\n도윤: 함께 가자.\n\nS#3. 광장 (낮)\n주은: 이 대사를 바꾸지 마.";
const GLB_MARKER: &str = "RAW_GLB_SECRET_MUST_NOT_ENTER_WAL";

fn sample_mp4_bytes() -> Vec<u8> {
    vec![0, 0, 0, 24, b'f', b't', b'y', b'p', b'i', b's', b'o', b'm', 0, 0, 0, 0]
}

fn sample_glb_bytes() -> Vec<u8> {
    let mut json_chunk = format!(r#"{{"asset":{{"version":"2.0","note":"{GLB_MARKER}"}}}}"#).into_bytes();
    while !json_chunk.len().is_multiple_of(4) {
        json_chunk.push(b' ');
    }
    let total = 12 + 8 + json_chunk.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(&0x4654_6c67_u32.to_le_bytes());
    out.extend_from_slice(&2_u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4e4f_534a_u32.to_le_bytes());
    out.extend_from_slice(&json_chunk);
    out
}

fn post_json(c: &mut KeepAliveClient, path: &str, hdrs: &[(&str, &str)], body: &Value) -> RawHttpResponse {
    c.send("POST", path, hdrs, body.to_string().as_bytes())
}

struct CompositeStudioAiOutbound {
    r2: Arc<MockR2Outbound>,
    mp4: Vec<u8>,
    glb: Vec<u8>,
}

impl OutboundHttpClient for CompositeStudioAiOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        if req.url.starts_with("https://r2.test.example/") {
            return self.r2.execute(req);
        }
        if req.url == "https://media.pixverse.ai/out-9001.mp4" {
            assert!(req.headers.is_empty(), "media download must omit auth/cookie headers");
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Length".into(), self.mp4.len().to_string())],
                body: Bytes::from(self.mp4.clone()),
            });
        }
        if req.url.starts_with("https://app-api.pixverse.ai/") {
            return MockMotionOutbound.execute(req);
        }
        if req.url == "https://api.meshy.ai/openapi/v2/text-to-3d" && req.method == "POST" {
            let v: Value = serde_json::from_slice(req.body.as_deref().unwrap_or(&[])).unwrap_or(Value::Null);
            let tid = if v["prompt"].as_str().unwrap_or("").contains("cancel") {
                "e2e-meshy-cancel-1"
            } else {
                "e2e-meshy-ready-1"
            };
            return Ok(OutboundResponse {
                status: 202,
                headers: vec![],
                body: Bytes::from(json!({ "id": tid, "status": "PENDING" }).to_string()),
            });
        }
        if req.url == "https://api.meshy.ai/openapi/v2/tasks/e2e-meshy-ready-1" && req.method == "GET" {
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(json!({
                    "id": "e2e-meshy-ready-1", "status": "SUCCEEDED", "progress": 100,
                    "output": { "model_urls": { "glb": "https://assets.meshy.ai/e2e-ready.glb" } }
                }).to_string()),
            });
        }
        if req.url == "https://api.meshy.ai/openapi/v2/tasks/e2e-meshy-cancel-1" && req.method == "DELETE" {
            return Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::new() });
        }
        if req.url == "https://assets.meshy.ai/e2e-ready.glb" && req.method == "GET" {
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Type".into(), "model/gltf-binary".into())],
                body: Bytes::from(self.glb.clone()),
            });
        }
        if req.url == "https://openapi.tripo3d.ai/v3/generation/text-to-model" && req.method == "POST" {
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(json!({ "code": 0, "data": { "task_id": "e2e-tripo-1" } }).to_string()),
            });
        }
        Err(OutboundError::Network)
    }
}

#[test]
fn graduated_studio_ai_28_routes_wal_restart_and_narrow_strangler_boundaries() {
    let _env_lock = lock_env();
    let _comfy_off = EnvGuard::set("STUDIO_COMFYUI_API_URL", None);
    let _r2_env = enable_test_r2_env();
    let _3d_secret = EnvGuard::set("STUDIO_3D_JOB_SECRET", Some("e2e-studio-3d-sealed-secret-0123456789"));

    let db_path = temp_db_path("ai-28-e2e");
    let seed = [
        ("ai-u1", "ai1.grad@example.com", "user"),
        ("ai-u2", "ai2.grad@example.com", "user"),
    ];
    let r2_mock = Arc::new(MockR2Outbound::new());
    let mp4_bytes = sample_mp4_bytes();
    let glb_bytes = sample_glb_bytes();
    let project_id: String;
    let layered_job_id: String;
    let ready_3d_job_id: String;
    let ready_3d_rev_id: String;
    let ready_3d_glb_sha = sha256_hex(&glb_bytes);

    {
        let outbound = Arc::new(CompositeStudioAiOutbound {
            r2: r2_mock.clone(),
            mp4: mp4_bytes.clone(),
            glb: glb_bytes.clone(),
        });
        let (handle, mut client) = start_wal_server(&db_path, &seed, Some(outbound));
        let u1_ck = login_cookie(&mut client, "ai1.grad@example.com");
        let u2_ck = login_cookie(&mut client, "ai2.grad@example.com");

        // --- A. All 13 studio-scenario-node routes ---
        let parsed = post_json(&mut client, "/api/studio-ai/scenario-node/parse", &csrf_hdrs(&u1_ck), &json!({
            "title": "심야 열차", "rawScenarioText": SCENARIO_SCRIPT, "genre": "modern-thriller"
        }));
        assert_eq!(parsed.status, 200, "{}", parsed.text());
        let pj = parsed.json();
        project_id = pj["graph"]["projectId"].as_str().unwrap().to_string();
        assert_eq!(pj["revision"], 1);

        let list = client.send("GET", "/api/studio-ai/scenario-node/projects", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(list.status, 200);
        assert_eq!(list.json()["projects"][0]["projectId"], project_id);
        assert_eq!(client.send("GET", &format!("/api/studio-ai/scenario-node/projects/{project_id}"), &[("Cookie", &u1_ck)], &[]).status, 200);
        assert_eq!(client.send("GET", &format!("/api/studio-ai/scenario-node/projects/{project_id}"), &[("Cookie", &u2_ck)], &[]).status, 404);

        let mut mod_g = pj["graph"].clone();
        mod_g["title"] = json!("심야 열차 수정본");
        let put_ok = client.send("PUT", &format!("/api/studio-ai/scenario-node/projects/{project_id}"), &csrf_hdrs(&u1_ck), json!({ "graph": mod_g, "expectedRevision": 1 }).to_string().as_bytes());
        assert_eq!(put_ok.status, 200, "{}", put_ok.text());
        assert_eq!(put_ok.json()["revision"], 2);
        mod_g["title"] = json!("충돌 시나리오");
        assert_eq!(client.send("PUT", &format!("/api/studio-ai/scenario-node/projects/{project_id}"), &csrf_hdrs(&u1_ck), json!({ "graph": mod_g, "expectedRevision": 1 }).to_string().as_bytes()).status, 409);

        assert_eq!(post_json(&mut client, "/api/studio-ai/scenario-node/synopsis-assist", &csrf_hdrs(&u1_ck), &json!({ "synopsisText": "주은은 중앙역에서 단서를 찾는다." })).status, 200);
        let chat = post_json(&mut client, "/api/studio-ai/scenario-node/chat-edit", &csrf_hdrs(&u1_ck), &json!({
            "projectId": project_id, "expectedRevision": 2, "chatInstruction": "3씬 밤으로 어둡고 불안하게"
        }));
        assert_eq!(chat.status, 200, "{}", chat.text());
        assert_eq!(chat.json()["revision"], 3);
        assert_eq!(chat.json()["graph"]["scenes"][2]["dialogues"][0]["line"], "이 대사를 바꾸지 마.");

        let wb = post_json(&mut client, "/api/studio-ai/scenario-node/writer-batch", &csrf_hdrs(&u1_ck), &json!({ "projectId": project_id, "expectedRevision": 3, "toneProfileId": "ton-noir-thriller" }));
        assert_eq!(wb.status, 200);
        assert_eq!(wb.json()["revision"], 4);
        let cb = post_json(&mut client, "/api/studio-ai/scenario-node/conti-batch", &csrf_hdrs(&u1_ck), &json!({ "projectId": project_id, "expectedRevision": 4, "cameraRule": "extreme-closeup" }));
        assert_eq!(cb.status, 200);
        assert_eq!(cb.json()["revision"], 5);
        assert_eq!(post_json(&mut client, "/api/studio-ai/scenario-node/retake", &csrf_hdrs(&u1_ck), &json!({ "projectId": project_id, "expectedRevision": 5, "shotId": "scene-3-shot-1", "action": "append", "variationNoteKo": "흔들림 억제" })).status, 200);
        let rt_sel = post_json(&mut client, "/api/studio-ai/scenario-node/retake", &csrf_hdrs(&u1_ck), &json!({ "projectId": project_id, "expectedRevision": 6, "shotId": "scene-3-shot-1", "action": "select", "versionIndex": 0 }));
        assert_eq!(rt_sel.status, 200);
        assert_eq!(rt_sel.json()["revision"], 7);

        let rstat = client.send("GET", "/api/studio-ai/scenario-node/runtime-status", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(rstat.status, 200);
        assert_eq!(rstat.json()["endpoints"].as_array().unwrap().len(), 3);
        let tiny_png_b64 = base64_encode(&make_solid_png(4, 4, [20, 40, 60, 255]));
        assert_eq!(post_json(&mut client, "/api/studio-ai/scenario-node/upload-comfy-input", &csrf_hdrs(&u1_ck), &json!({ "projectId": project_id, "expectedRevision": 7, "fileName": "guide.png", "imageBase64": tiny_png_b64 })).status, 503);
        let disp_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()), ("Idempotency-Key", "scenario-e2e-idem-0001")];
        assert_eq!(post_json(&mut client, "/api/studio-ai/scenario-node/dispatch-comfy", &disp_hdrs, &json!({ "projectId": project_id, "expectedRevision": 7, "cutId": "scene-1-cut-1" })).status, 503);
        assert_eq!(client.send("GET", "/api/studio-ai/scenario-node/dispatches/sn_missing", &[("Cookie", &u1_ck)], &[]).status, 404);

        // --- B. Native studio-ai/3d broker & local Rights BOM routes ---
        let d3_st = client.send("GET", "/api/studio-ai/3d/status", &[], &[]);
        assert_eq!(d3_st.status, 200);
        assert_eq!(d3_st.json()["configured"], false);
        let d3_pr = client.send("GET", "/api/studio-ai/3d/smart-broker/presets", &[], &[]);
        assert_eq!(d3_pr.status, 200);
        assert_eq!(d3_pr.json()["intents"].as_array().unwrap().len(), 7);
        let d3_route = post_json(&mut client, "/api/studio-ai/3d/smart-broker/plan-route", &csrf_hdrs(&u1_ck), &json!({
            "intent": "quad-hero-architecture", "r2SemanticCacheHit": false,
            "monthlyBaseCreditsRemaining": 100, "monthlyPoolTotalCredits": 1000, "userMonthlyConsumedCredits": 40,
            "providers": { "meshy": { "available": true }, "tripo": { "available": true }, "localParametric": { "available": true } }
        }));
        assert_eq!(d3_route.status, 200);
        assert_eq!(d3_route.json()["target"], "local-parametric");
        let d3_cm = post_json(&mut client, "/api/studio-ai/3d/smart-broker/plan-cross-mcp", &csrf_hdrs(&u1_ck), &json!({
            "pipelineId": "scene-split-smart-props", "r2SemanticCacheHit": false,
            "monthlyBaseCreditsRemaining": 100, "monthlyPoolTotalCredits": 1000, "userMonthlyConsumedCredits": 0,
            "providers": { "meshy": { "available": true, "creditsExhausted": false }, "tripo": { "available": true, "creditsExhausted": true }, "localParametric": { "available": false } }
        }));
        assert_eq!(d3_cm.status, 200);
        assert_eq!(d3_cm.json()["status"], "planned");

        let h64 = "c".repeat(64);
        assert_eq!(post_json(&mut client, "/api/studio-ai/3d/rights-bom/attest", &csrf_hdrs(&u1_ck), &json!({
            "assetId": "forged-1", "providerId": "meshy-3d", "licenseTier": "paid-api-commercial",
            "sourceArtworkSha256": h64, "outputGlbSha256": h64, "no3dAiTrainingClause": true
        })).status, 400);
        let att_ok = post_json(&mut client, "/api/studio-ai/3d/rights-bom/attest", &csrf_hdrs(&u1_ck), &json!({
            "assetId": "desk-1", "providerId": "local-parametric", "licenseTier": "paid-api-commercial",
            "sourceArtworkSha256": h64, "outputGlbSha256": h64, "no3dAiTrainingClause": true
        }));
        assert_eq!(att_ok.status, 200);
        let mut att_val = att_ok.json();
        assert_eq!(att_val["clearanceStatus"], "cleared");
        assert_eq!(post_json(&mut client, "/api/studio-ai/3d/rights-bom/verify", &csrf_hdrs(&u1_ck), &att_val).json()["valid"], true);
        att_val["assetId"] = json!("tampered-desk");
        assert_eq!(post_json(&mut client, "/api/studio-ai/3d/rights-bom/verify", &csrf_hdrs(&u1_ck), &att_val).json()["valid"], false);

        // --- C. All 4 studio-ai/layered-stage routes ---
        let ls_st = client.send("GET", "/api/studio-ai/layered-stage/status", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(ls_st.status, 200);
        assert_eq!(ls_st.json()["configured"], false);
        let ls_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()), ("Idempotency-Key", "layered-e2e-region-0001")];
        let region_body = json!({
            "requestId": "req-ls-1", "projectId": "proj-ls-1", "targetStages": ["lineart"],
            "regionMask": { "kind": "rect", "x": 0, "y": 0, "width": 256, "height": 256 },
            "characterId": null, "sceneInstruction": "지하철 승강장", "backgroundReferenceRef": null, "storedQuality": "max"
        });
        let ls_r1 = post_json(&mut client, "/api/studio-ai/layered-stage/region-generate", &ls_hdrs, &region_body);
        assert_eq!(ls_r1.status, 200, "{}", ls_r1.text());
        let ls_j1 = ls_r1.json();
        layered_job_id = ls_j1["jobId"].as_str().unwrap().to_string();
        assert_eq!(post_json(&mut client, "/api/studio-ai/layered-stage/region-generate", &ls_hdrs, &region_body).json(), ls_j1);
        let mut diff_reg = region_body;
        diff_reg["sceneInstruction"] = json!("다른 장면 설명");
        assert_eq!(post_json(&mut client, "/api/studio-ai/layered-stage/region-generate", &ls_hdrs, &diff_reg).status, 409);

        let ls_sheet_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()), ("Idempotency-Key", "layered-e2e-sheet-0001")];
        let ls_sh = post_json(&mut client, "/api/studio-ai/layered-stage/character-sheet", &ls_sheet_hdrs, &json!({
            "requestId": "req-ls-sheet-1", "characterName": "주은", "conversationBrief": "검은 코트", "mode": "initial"
        }));
        assert_eq!(ls_sh.status, 200);
        assert_eq!(ls_sh.json()["failures"][0]["code"], "LAYERED_STAGE_REFERENCE_UNAVAILABLE");
        assert_eq!(client.send("GET", &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"), &[("Cookie", &u1_ck)], &[]).json()["jobId"], layered_job_id);
        assert_eq!(client.send("GET", &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"), &[("Cookie", &u2_ck)], &[]).status, 404);

        // --- D. All 6 native studio-ai/motion routes (including POST /motion/artifacts/:id) ---
        let m_cap = client.send("GET", "/api/studio-ai/motion/capabilities", &[], &[]);
        assert_eq!(m_cap.status, 200);
        assert_eq!(m_cap.json()["operations"].as_object().unwrap().len(), 20);
        assert_eq!(client.send("POST", "/api/studio-ai/motion/requests", &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")], b"{}").status, 401);

        let m_key_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()), ("x-motion-api-key", "pv_test_key_12345")];
        let m_nocost = post_json(&mut client, "/api/studio-ai/motion/requests", &m_key_hdrs, &json!({ "operation": "upscale", "payload": { "source_video_id": 77 } }));
        assert_eq!(m_nocost.status, 400);
        assert_eq!(m_nocost.json()["code"], "MOTION_BILLING_CONFIRMATION_REQUIRED");
        let m_ok = post_json(&mut client, "/api/studio-ai/motion/requests", &m_key_hdrs, &json!({ "operation": "upscale", "costConfirmed": true, "payload": { "source_video_id": 77 } }));
        assert_eq!(m_ok.status, 200, "{}", m_ok.text());
        assert_eq!(m_ok.json()["id"], "9001");

        let m_task = client.send("GET", "/api/studio-ai/motion/tasks/9001?kind=video", &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")], &[]);
        assert_eq!(m_task.status, 200);
        assert_eq!(m_task.json()["state"], "succeeded");
        assert_eq!(client.send("GET", "/API/Studio-AI/Motion/Tasks/9001/?kind=video", &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")], &[]).json()["id"], "9001");
        assert_eq!(client.send("GET", &format!("/API/Studio-AI/Layered-Stage/Jobs/{layered_job_id}/"), &[("Cookie", &u1_ck)], &[]).json()["jobId"], layered_job_id);
        assert_eq!(client.send("GET", &format!("/API/Studio-AI/Scenario-Node/Projects/{project_id}/"), &[("Cookie", &u1_ck)], &[]).json()["revision"], 7);
        assert_eq!(client.send("GET", "/api/studio-ai/motion/catalog/templates?page=1", &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")], &[]).json()["data"]["items"][0]["template_id"], "101");
        assert_eq!(post_json(&mut client, "/api/studio-ai/motion/uploads/image", &m_key_hdrs, &json!({ "name": "frame.png", "data": format!("data:image/png;base64,{tiny_png_b64}") })).json()["id"], "55501");

        let m_art = client.send("POST", "/api/studio-ai/motion/artifacts/9001?kind=video", &m_key_hdrs, b"");
        assert_eq!(m_art.status, 200, "{}", m_art.text());
        assert_eq!(m_art.header("content-type"), Some("video/mp4"));
        assert_eq!(m_art.header("x-content-sha256"), Some(sha256_hex(&mp4_bytes).as_str()));
        assert_eq!(m_art.header("cache-control"), Some("no-store, max-age=0"));
        assert_eq!(m_art.body, mp4_bytes);

        // --- E. Final 2 3D prefixes: /3d/jobs* (5 routes) & /3d/artifacts/:revId + Rights BOM jobId ---
        let d3_key_hdrs = [
            ("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "e2e-3d-meshy-ready-0001"), ("x-studio-3d-provider-key", "meshy:e2e_user_key_123456"),
        ];
        let meshy_body = json!({ "mode": "text-to-3d", "prompt": "celadon teapot", "transport": "byok", "options": { "provider": "meshy-3d" } });
        let d3_create = post_json(&mut client, "/api/studio-ai/3d/jobs", &d3_key_hdrs, &meshy_body);
        assert_eq!(d3_create.status, 202, "{}", d3_create.text());
        ready_3d_job_id = d3_create.json()["id"].as_str().unwrap().to_string();
        assert_eq!(d3_create.json()["state"], "generating-geometry");
        let d3_replay = post_json(&mut client, "/api/studio-ai/3d/jobs", &d3_key_hdrs, &meshy_body);
        assert_eq!(d3_replay.status, 202);
        assert_eq!(d3_replay.json()["id"], ready_3d_job_id);
        assert_eq!(client.send("GET", &format!("/api/studio-ai/3d/jobs/{ready_3d_job_id}"), &[("Cookie", &u2_ck)], &[]).status, 403);
        assert_eq!(client.send("GET", "/api/studio-ai/3d/jobs", &[("Cookie", &u1_ck)], &[]).json()[0]["id"], ready_3d_job_id);

        let d3_adv_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()), ("x-studio-3d-provider-key", "meshy:e2e_user_key_123456")];
        let d3_adv = client.send("POST", &format!("/api/studio-ai/3d/jobs/{ready_3d_job_id}/advance"), &d3_adv_hdrs, b"");
        assert_eq!(d3_adv.status, 200, "{}", d3_adv.text());
        assert_eq!(d3_adv.json()["state"], "ready");
        ready_3d_rev_id = d3_adv.json()["artifactRevision"]["id"].as_str().unwrap().to_string();
        assert_eq!(d3_adv.json()["artifactRevision"]["contentHashSha256"], ready_3d_glb_sha);
        assert_eq!(r2_mock.objects.lock().unwrap().len(), 1, "GLB must be persisted in R2 off-WAL");

        let d3_art = client.send("GET", &format!("/api/studio-ai/3d/artifacts/{ready_3d_rev_id}"), &[("Cookie", &u1_ck)], &[]);
        assert_eq!(d3_art.status, 200, "{}", d3_art.text());
        assert_eq!(d3_art.header("content-type"), Some("model/gltf-binary"));
        assert_eq!(d3_art.header("cache-control"), Some("private, no-store, max-age=0"));
        assert_eq!(d3_art.header("x-studio-asset-revision"), Some(ready_3d_rev_id.as_str()));
        assert_eq!(d3_art.body, glb_bytes);
        assert_eq!(client.send("GET", &format!("/api/studio-ai/3d/artifacts/{ready_3d_rev_id}"), &[("Cookie", &u2_ck)], &[]).status, 403);

        let bom_job = post_json(&mut client, "/api/studio-ai/3d/rights-bom/attest", &csrf_hdrs(&u1_ck), &json!({
            "jobId": ready_3d_job_id, "assetId": ready_3d_rev_id, "providerId": "meshy-3d",
            "licenseTier": "paid-api-commercial", "sourceArtworkSha256": h64,
            "outputGlbSha256": ready_3d_glb_sha, "no3dAiTrainingClause": true
        }));
        assert_eq!(bom_job.status, 200, "{}", bom_job.text());
        let bj = bom_job.json();
        assert_eq!(bj["verifiedJobId"], ready_3d_job_id);
        assert_eq!(post_json(&mut client, "/api/studio-ai/3d/rights-bom/verify", &csrf_hdrs(&u1_ck), &bj).json()["valid"], true);

        let d3_can_hdrs = [
            ("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "e2e-3d-meshy-cancel-0001"), ("x-studio-3d-provider-key", "meshy:e2e_user_key_123456"),
        ];
        let can_job = post_json(&mut client, "/api/studio-ai/3d/jobs", &d3_can_hdrs, &json!({ "mode": "text-to-3d", "prompt": "cancel lantern", "options": { "provider": "meshy-3d" } }));
        assert_eq!(can_job.status, 202, "{}", can_job.text());
        let can_id = can_job.json()["id"].as_str().unwrap().to_string();
        let can_done = client.send("POST", &format!("/api/studio-ai/3d/jobs/{can_id}/cancel"), &d3_adv_hdrs, b"");
        assert_eq!(can_done.status, 200, "{}", can_done.text());
        assert_eq!(can_done.json()["state"], "cancelled");

        let tripo_hdrs = [
            ("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "e2e-3d-tripo-0001"), ("x-studio-3d-provider-key", "tsk_e2e_tripo_key_123456"),
        ];
        let tripo_job = post_json(&mut client, "/api/studio-ai/3d/jobs", &tripo_hdrs, &json!({ "mode": "text-to-3d", "prompt": "tripo shelf", "options": { "provider": "tripo-3d" } }));
        assert_eq!(tripo_job.status, 202, "{}", tripo_job.text());
        let tripo_id = tripo_job.json()["id"].as_str().unwrap().to_string();
        assert_eq!(client.send("POST", &format!("/api/studio-ai/3d/jobs/{tripo_id}/cancel"), &[
            ("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", u1_ck.as_str()),
            ("x-studio-3d-provider-key", "tsk_e2e_tripo_key_123456"),
        ], b"").status, 409);

        for graduated in [
            "/api/studio-project-graph/approved-cut-changes",
            "/api/studio-project-graph/review-captures/prepare",
            "/api/studio-project-graph/reviews/rev-1/previews",
            "/api/studio/ai/modes",
            "/api/studio-ai/scenario-node/projects",
            "/api/studio-ai/layered-stage/status",
            "/api/studio-ai/motion/capabilities",
            "/api/studio-ai/motion/artifacts/123",
            "/api/studio-ai/3d/status",
            "/api/studio-ai/3d/smart-broker/presets",
            "/api/studio-ai/3d/jobs",
            "/api/studio-ai/3d/artifacts/rev-1",
        ] {
            assert_eq!(identify_remaining_module(graduated), None, "must not strangler {graduated}");
            assert_ne!(client.send("GET", graduated, &[("Cookie", &u1_ck)], &[]).status, 501);
        }

        drop(client);
        handle.shutdown();
    }

    let wal_dump = read_wal_dir_lossy(&db_path);
    assert!(!wal_dump.contains("이 대사를 바꾸지 마."), "raw WAL must not contain unsealed scenario dialogue");
    assert!(!wal_dump.contains(GLB_MARKER), "raw WAL must NEVER contain raw GLB binary bytes");
    assert!(!wal_dump.contains("e2e-tripo-1"), "raw WAL must not contain unsealed 3D provider task identity");

    {
        let outbound_after = Arc::new(CompositeStudioAiOutbound {
            r2: r2_mock.clone(),
            mp4: mp4_bytes,
            glb: glb_bytes.clone(),
        });
        let (handle, mut client) = start_wal_server(&db_path, &[], Some(outbound_after));
        let u1_ck = login_cookie(&mut client, "ai1.grad@example.com");

        let get_after = client.send("GET", &format!("/api/studio-ai/scenario-node/projects/{project_id}"), &[("Cookie", &u1_ck)], &[]);
        assert_eq!(get_after.status, 200);
        assert_eq!(get_after.json()["revision"], 7);
        assert_eq!(get_after.json()["graph"]["scenes"][2]["dialogues"][0]["line"], "이 대사를 바꾸지 마.");
        assert_eq!(client.send("GET", &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"), &[("Cookie", &u1_ck)], &[]).json()["jobId"], layered_job_id);

        // Verify 3D job, off-WAL R2 artifact, and jobId Rights BOM all survive WAL restart
        assert_eq!(client.send("GET", &format!("/api/studio-ai/3d/jobs/{ready_3d_job_id}"), &[("Cookie", &u1_ck)], &[]).json()["state"], "ready");
        let art_after = client.send("GET", &format!("/api/studio-ai/3d/artifacts/{ready_3d_rev_id}"), &[("Cookie", &u1_ck)], &[]);
        assert_eq!(art_after.status, 200, "{}", art_after.text());
        assert_eq!(art_after.body, glb_bytes);
        let bom_after = post_json(&mut client, "/api/studio-ai/3d/rights-bom/attest", &csrf_hdrs(&u1_ck), &json!({
            "jobId": ready_3d_job_id, "assetId": ready_3d_rev_id, "providerId": "meshy-3d",
            "licenseTier": "paid-api-commercial", "sourceArtworkSha256": "c".repeat(64),
            "outputGlbSha256": ready_3d_glb_sha, "no3dAiTrainingClause": true
        }));
        assert_eq!(bom_after.status, 200, "{}", bom_after.text());
        assert_eq!(bom_after.json()["verifiedJobId"], ready_3d_job_id);

        drop(client);
        handle.shutdown();
    }

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}
