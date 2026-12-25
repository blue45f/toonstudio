#![forbid(unsafe_code)]
//! 순수 Rust 졸업 도메인(`studio_scenario_node` 13개 · `studio_ai_extended` 15개 신규 라우트)
//! 실TCP · AES-256-GCM WAL 재기동 · 협소 Strangler 501 경계 통합 테스트.

mod common;
mod graduated_support;

use graduated_support::{
    base64_encode, csrf_hdrs, lock_env, login_cookie, make_solid_png, read_wal_dir_lossy,
    start_wal_server, temp_db_path, EnvGuard, MockMotionOutbound,
};
use serde_json::json;
use std::sync::Arc;
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module;

const SCENARIO_SCRIPT: &str = "S#1. 중앙역 (낮)\n주은: 원고를 지켜.\n\nS#2. 열차 (노을)\n도윤: 함께 가자.\n\nS#3. 광장 (낮)\n주은: 이 대사를 바꾸지 마.";

#[test]
fn graduated_studio_ai_28_routes_wal_restart_and_narrow_strangler_boundaries() {
    let _env_lock = lock_env();
    let _comfy_off = EnvGuard::set("STUDIO_COMFYUI_API_URL", None);

    let db_path = temp_db_path("ai-28-e2e");
    let seed = [
        ("ai-u1", "ai1.grad@example.com", "user"),
        ("ai-u2", "ai2.grad@example.com", "user"),
    ];
    let project_id: String;
    let layered_job_id: String;

    {
        let (handle, mut client) =
            start_wal_server(&db_path, &seed, Some(Arc::new(MockMotionOutbound)));
        let u1_ck = login_cookie(&mut client, "ai1.grad@example.com");
        let u2_ck = login_cookie(&mut client, "ai2.grad@example.com");

        // --- A. All 13 studio-scenario-node routes ---
        let parsed = client.send(
            "POST",
            "/api/studio-ai/scenario-node/parse",
            &csrf_hdrs(&u1_ck),
            json!({ "title": "심야 열차", "rawScenarioText": SCENARIO_SCRIPT, "genre": "modern-thriller" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(parsed.status, 200, "{}", parsed.text());
        let pj = parsed.json();
        project_id = pj["graph"]["projectId"].as_str().unwrap().to_string();
        assert_eq!(pj["revision"], 1);

        let list = client.send("GET", "/api/studio-ai/scenario-node/projects", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(list.status, 200);
        assert_eq!(list.json()["projects"][0]["projectId"], project_id);

        let get_p = client.send(
            "GET",
            &format!("/api/studio-ai/scenario-node/projects/{project_id}"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(get_p.status, 200, "{}", get_p.text());
        assert_eq!(
            client
                .send(
                    "GET",
                    &format!("/api/studio-ai/scenario-node/projects/{project_id}"),
                    &[("Cookie", &u2_ck)],
                    &[],
                )
                .status,
            404
        );

        let mut mod_g = pj["graph"].clone();
        mod_g["title"] = json!("심야 열차 수정본");
        let put_ok = client.send(
            "PUT",
            &format!("/api/studio-ai/scenario-node/projects/{project_id}"),
            &csrf_hdrs(&u1_ck),
            json!({ "graph": mod_g, "expectedRevision": 1 }).to_string().as_bytes(),
        );
        assert_eq!(put_ok.status, 200, "{}", put_ok.text());
        assert_eq!(put_ok.json()["revision"], 2);

        mod_g["title"] = json!("충돌 시나리오");
        let put_stale = client.send(
            "PUT",
            &format!("/api/studio-ai/scenario-node/projects/{project_id}"),
            &csrf_hdrs(&u1_ck),
            json!({ "graph": mod_g, "expectedRevision": 1 }).to_string().as_bytes(),
        );
        assert_eq!(put_stale.status, 409, "{}", put_stale.text());

        let syn = client.send(
            "POST",
            "/api/studio-ai/scenario-node/synopsis-assist",
            &csrf_hdrs(&u1_ck),
            json!({ "synopsisText": "주은은 중앙역에서 단서를 찾는다." }).to_string().as_bytes(),
        );
        assert_eq!(syn.status, 200, "{}", syn.text());

        let chat = client.send(
            "POST",
            "/api/studio-ai/scenario-node/chat-edit",
            &csrf_hdrs(&u1_ck),
            json!({
                "projectId": project_id,
                "expectedRevision": 2,
                "chatInstruction": "3씬 밤으로 어둡고 불안하게"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(chat.status, 200, "{}", chat.text());
        let cj = chat.json();
        assert_eq!(cj["revision"], 3);
        assert_eq!(cj["graph"]["scenes"][2]["dialogues"][0]["line"], "이 대사를 바꾸지 마.");

        let wb = client.send(
            "POST",
            "/api/studio-ai/scenario-node/writer-batch",
            &csrf_hdrs(&u1_ck),
            json!({ "projectId": project_id, "expectedRevision": 3, "toneProfileId": "ton-noir-thriller" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(wb.status, 200, "{}", wb.text());
        assert_eq!(wb.json()["revision"], 4);

        let cb = client.send(
            "POST",
            "/api/studio-ai/scenario-node/conti-batch",
            &csrf_hdrs(&u1_ck),
            json!({ "projectId": project_id, "expectedRevision": 4, "cameraRule": "extreme-closeup" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(cb.status, 200, "{}", cb.text());
        assert_eq!(cb.json()["revision"], 5);

        let rt_add = client.send(
            "POST",
            "/api/studio-ai/scenario-node/retake",
            &csrf_hdrs(&u1_ck),
            json!({
                "projectId": project_id,
                "expectedRevision": 5,
                "shotId": "scene-3-shot-1",
                "action": "append",
                "variationNoteKo": "흔들림 억제"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(rt_add.status, 200, "{}", rt_add.text());
        let rt_sel = client.send(
            "POST",
            "/api/studio-ai/scenario-node/retake",
            &csrf_hdrs(&u1_ck),
            json!({
                "projectId": project_id,
                "expectedRevision": 6,
                "shotId": "scene-3-shot-1",
                "action": "select",
                "versionIndex": 0
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(rt_sel.status, 200, "{}", rt_sel.text());
        assert_eq!(rt_sel.json()["revision"], 7);

        let rstat = client.send("GET", "/api/studio-ai/scenario-node/runtime-status", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(rstat.status, 200);
        assert_eq!(rstat.json()["endpoints"].as_array().unwrap().len(), 3);

        let tiny_png_b64 = base64_encode(&make_solid_png(4, 4, [20, 40, 60, 255]));
        let up503 = client.send(
            "POST",
            "/api/studio-ai/scenario-node/upload-comfy-input",
            &csrf_hdrs(&u1_ck),
            json!({
                "projectId": project_id,
                "expectedRevision": 7,
                "fileName": "guide.png",
                "imageBase64": tiny_png_b64
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(up503.status, 503, "{}", up503.text());

        let disp_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "scenario-e2e-idem-0001"),
        ];
        let dp503 = client.send(
            "POST",
            "/api/studio-ai/scenario-node/dispatch-comfy",
            &disp_hdrs,
            json!({ "projectId": project_id, "expectedRevision": 7, "cutId": "scene-1-cut-1" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(dp503.status, 503, "{}", dp503.text());
        assert_eq!(
            client
                .send(
                    "GET",
                    "/api/studio-ai/scenario-node/dispatches/sn_missing",
                    &[("Cookie", &u1_ck)],
                    &[],
                )
                .status,
            404
        );

        // --- B. All 6 native studio-ai/3d routes ---
        let d3_st = client.send("GET", "/api/studio-ai/3d/status", &[], &[]);
        assert_eq!(d3_st.status, 200);
        assert_eq!(d3_st.json()["configured"], false);
        let d3_pr = client.send("GET", "/api/studio-ai/3d/smart-broker/presets", &[], &[]);
        assert_eq!(d3_pr.status, 200);
        assert_eq!(d3_pr.json()["intents"].as_array().unwrap().len(), 7);

        let d3_route = client.send(
            "POST",
            "/api/studio-ai/3d/smart-broker/plan-route",
            &csrf_hdrs(&u1_ck),
            json!({
                "intent": "quad-hero-architecture",
                "r2SemanticCacheHit": false,
                "monthlyBaseCreditsRemaining": 100,
                "monthlyPoolTotalCredits": 1000,
                "userMonthlyConsumedCredits": 40,
                "providers": {
                    "meshy": { "available": true },
                    "tripo": { "available": true },
                    "localParametric": { "available": true }
                }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(d3_route.status, 200, "{}", d3_route.text());
        assert_eq!(d3_route.json()["target"], "local-parametric");

        let d3_cm = client.send(
            "POST",
            "/api/studio-ai/3d/smart-broker/plan-cross-mcp",
            &csrf_hdrs(&u1_ck),
            json!({
                "pipelineId": "scene-split-smart-props",
                "r2SemanticCacheHit": false,
                "monthlyBaseCreditsRemaining": 100,
                "monthlyPoolTotalCredits": 1000,
                "userMonthlyConsumedCredits": 0,
                "providers": {
                    "meshy": { "available": true, "creditsExhausted": false },
                    "tripo": { "available": true, "creditsExhausted": true },
                    "localParametric": { "available": false }
                }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(d3_cm.status, 200, "{}", d3_cm.text());
        assert_eq!(d3_cm.json()["status"], "planned");

        let h64 = "c".repeat(64);
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/3d/rights-bom/attest",
                    &csrf_hdrs(&u1_ck),
                    json!({
                        "assetId": "forged-1",
                        "providerId": "meshy-3d",
                        "licenseTier": "paid-api-commercial",
                        "sourceArtworkSha256": h64,
                        "outputGlbSha256": h64,
                        "no3dAiTrainingClause": true
                    })
                    .to_string()
                    .as_bytes(),
                )
                .status,
            400
        );
        let att_ok = client.send(
            "POST",
            "/api/studio-ai/3d/rights-bom/attest",
            &csrf_hdrs(&u1_ck),
            json!({
                "assetId": "desk-1",
                "providerId": "local-parametric",
                "licenseTier": "paid-api-commercial",
                "sourceArtworkSha256": h64,
                "outputGlbSha256": h64,
                "no3dAiTrainingClause": true
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(att_ok.status, 200, "{}", att_ok.text());
        let mut att_val = att_ok.json();
        assert_eq!(att_val["clearanceStatus"], "cleared");
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/3d/rights-bom/verify",
                    &csrf_hdrs(&u1_ck),
                    att_val.to_string().as_bytes(),
                )
                .json()["valid"],
            true
        );
        att_val["assetId"] = json!("tampered-desk");
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/3d/rights-bom/verify",
                    &csrf_hdrs(&u1_ck),
                    att_val.to_string().as_bytes(),
                )
                .json()["valid"],
            false
        );

        // --- C. All 4 studio-ai/layered-stage routes ---
        let ls_st = client.send("GET", "/api/studio-ai/layered-stage/status", &[("Cookie", &u1_ck)], &[]);
        assert_eq!(ls_st.status, 200, "{}", ls_st.text());
        assert_eq!(ls_st.json()["configured"], false);

        let ls_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "layered-e2e-region-0001"),
        ];
        let region_body = json!({
            "requestId": "req-ls-1",
            "projectId": "proj-ls-1",
            "targetStages": ["lineart"],
            "regionMask": { "kind": "rect", "x": 0, "y": 0, "width": 256, "height": 256 },
            "characterId": null,
            "sceneInstruction": "지하철 승강장",
            "backgroundReferenceRef": null,
            "storedQuality": "max"
        });
        let ls_r1 = client.send(
            "POST",
            "/api/studio-ai/layered-stage/region-generate",
            &ls_hdrs,
            region_body.to_string().as_bytes(),
        );
        assert_eq!(ls_r1.status, 200, "{}", ls_r1.text());
        let ls_j1 = ls_r1.json();
        layered_job_id = ls_j1["jobId"].as_str().unwrap().to_string();
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/layered-stage/region-generate",
                    &ls_hdrs,
                    region_body.to_string().as_bytes(),
                )
                .json(),
            ls_j1
        );
        let mut diff_reg = region_body;
        diff_reg["sceneInstruction"] = json!("다른 장면 설명");
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/layered-stage/region-generate",
                    &ls_hdrs,
                    diff_reg.to_string().as_bytes(),
                )
                .status,
            409
        );

        let ls_sheet_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "layered-e2e-sheet-0001"),
        ];
        let ls_sh = client.send(
            "POST",
            "/api/studio-ai/layered-stage/character-sheet",
            &ls_sheet_hdrs,
            json!({
                "requestId": "req-ls-sheet-1",
                "characterName": "주은",
                "conversationBrief": "검은 코트",
                "mode": "initial"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(ls_sh.status, 200, "{}", ls_sh.text());
        assert_eq!(ls_sh.json()["failures"][0]["code"], "LAYERED_STAGE_REFERENCE_UNAVAILABLE");

        let ls_get = client.send(
            "GET",
            &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(ls_get.status, 200);
        assert_eq!(ls_get.json()["jobId"], layered_job_id);
        assert_eq!(
            client
                .send(
                    "GET",
                    &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"),
                    &[("Cookie", &u2_ck)],
                    &[],
                )
                .status,
            404
        );

        // --- D. All 5 native studio-ai/motion routes ---
        let m_cap = client.send("GET", "/api/studio-ai/motion/capabilities", &[], &[]);
        assert_eq!(m_cap.status, 200);
        assert_eq!(m_cap.json()["operations"].as_object().unwrap().len(), 20);

        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-ai/motion/requests",
                    &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
                    b"{}",
                )
                .status,
            401
        );
        let m_key_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("x-motion-api-key", "pv_test_key_12345"),
        ];
        let m_nocost = client.send(
            "POST",
            "/api/studio-ai/motion/requests",
            &m_key_hdrs,
            json!({ "operation": "upscale", "payload": { "source_video_id": 77 } })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(m_nocost.status, 400);
        assert_eq!(m_nocost.json()["code"], "MOTION_BILLING_CONFIRMATION_REQUIRED");

        let m_ok = client.send(
            "POST",
            "/api/studio-ai/motion/requests",
            &m_key_hdrs,
            json!({ "operation": "upscale", "costConfirmed": true, "payload": { "source_video_id": 77 } })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(m_ok.status, 200, "{}", m_ok.text());
        assert_eq!(m_ok.json()["id"], "9001");

        let m_task = client.send(
            "GET",
            "/api/studio-ai/motion/tasks/9001?kind=video",
            &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")],
            &[],
        );
        assert_eq!(m_task.status, 200, "{}", m_task.text());
        assert_eq!(m_task.json()["state"], "succeeded");

        // Mixed-case normalized path slicing over live TCP (motion, layered-stage, scenario-node)
        let m_task_mixed = client.send(
            "GET",
            "/API/Studio-AI/Motion/Tasks/9001/?kind=video",
            &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")],
            &[],
        );
        assert_eq!(m_task_mixed.status, 200, "{}", m_task_mixed.text());
        assert_eq!(m_task_mixed.json()["id"], "9001");

        let ls_get_mixed = client.send(
            "GET",
            &format!("/API/Studio-AI/Layered-Stage/Jobs/{layered_job_id}/"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(ls_get_mixed.status, 200, "{}", ls_get_mixed.text());
        assert_eq!(ls_get_mixed.json()["jobId"], layered_job_id);

        let sn_get_mixed = client.send(
            "GET",
            &format!("/API/Studio-AI/Scenario-Node/Projects/{project_id}/"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(sn_get_mixed.status, 200, "{}", sn_get_mixed.text());
        assert_eq!(sn_get_mixed.json()["revision"], 7);

        let m_cat = client.send(
            "GET",
            "/api/studio-ai/motion/catalog/templates?page=1",
            &[("Cookie", &u1_ck), ("x-motion-api-key", "pv_test_key_12345")],
            &[],
        );
        assert_eq!(m_cat.status, 200, "{}", m_cat.text());
        assert_eq!(m_cat.json()["data"]["items"][0]["template_id"], "101");

        let m_up = client.send(
            "POST",
            "/api/studio-ai/motion/uploads/image",
            &m_key_hdrs,
            json!({
                "name": "frame.png",
                "data": format!("data:image/png;base64,{tiny_png_b64}")
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(m_up.status, 200, "{}", m_up.text());
        assert_eq!(m_up.json()["id"], "55501");

        // --- E. Exact narrow strangler boundaries (only 3 unmigrated subpaths return 501) ---
        for (method, path) in [
            ("POST", "/api/studio-ai/motion/artifacts/123"),
            ("GET", "/api/studio-ai/3d/jobs"),
            ("GET", "/api/studio-ai/3d/artifacts/rev-1"),
        ] {
            assert_eq!(identify_remaining_module(path), Some("studio-ai"), "expected strangler {path}");
            let hdrs: &[(&str, &str)] = if method == "POST" {
                &csrf_hdrs(&u1_ck)
            } else {
                &[("Cookie", u1_ck.as_str())]
            };
            let res = client.send(method, path, hdrs, if method == "POST" { b"{}" } else { b"" });
            assert_eq!(res.status, 501, "expected 501 on {method} {path}: {}", res.text());
            assert_eq!(res.json()["code"], "NOT_MIGRATED_YET");
        }

        for graduated in [
            "/api/studio-project-graph/approved-cut-changes",
            "/api/studio-project-graph/review-captures/prepare",
            "/api/studio-project-graph/reviews/rev-1/previews",
            "/api/studio/ai/modes",
            "/api/studio-ai/scenario-node/projects",
            "/api/studio-ai/layered-stage/status",
            "/api/studio-ai/motion/capabilities",
            "/api/studio-ai/3d/status",
            "/api/studio-ai/3d/smart-broker/presets",
        ] {
            assert_eq!(identify_remaining_module(graduated), None, "must not strangler {graduated}");
            let res = client.send("GET", graduated, &[("Cookie", &u1_ck)], &[]);
            assert_ne!(res.status, 501, "graduated route returned 501: {graduated}");
        }

        drop(client);
        handle.shutdown();
    }

    assert!(
        !read_wal_dir_lossy(&db_path).contains("이 대사를 바꾸지 마."),
        "raw WAL must not contain unsealed scenario dialogue"
    );
    {
        let (handle, mut client) = start_wal_server(&db_path, &[], None);
        let u1_ck = login_cookie(&mut client, "ai1.grad@example.com");

        let get_after = client.send(
            "GET",
            &format!("/api/studio-ai/scenario-node/projects/{project_id}"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(get_after.status, 200, "{}", get_after.text());
        assert_eq!(get_after.json()["revision"], 7);
        assert_eq!(get_after.json()["graph"]["scenes"][2]["dialogues"][0]["line"], "이 대사를 바꾸지 마.");

        let ls_after = client.send(
            "GET",
            &format!("/api/studio-ai/layered-stage/jobs/{layered_job_id}"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(ls_after.status, 200, "{}", ls_after.text());
        assert_eq!(ls_after.json()["jobId"], layered_job_id);

        drop(client);
        handle.shutdown();
    }

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}
