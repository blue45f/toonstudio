#![forbid(unsafe_code)]
//! `studio_ai_extended` 신규 15개 라우트(모션 BYOK 5 · 3D 브로커/Rights BOM 6 · 4단계 작화 4) 종합 단위 테스트.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

use super::super::domain_store::Ledger;
use super::super::CoreState;
use super::{
    handle, handle_public_stateless, layered_stage, matches_public_stateless_route,
    matches_standalone_path, motion_byok, motion_byok_media, three_d_broker,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::base64_encode;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;

type MockResponder =
    Box<dyn Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync>;

struct MockOutbound {
    calls: Mutex<Vec<OutboundRequest>>,
    responder: MockResponder,
}

impl OutboundHttpClient for MockOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.calls.lock().unwrap().push(req.clone());
        (self.responder)(req)
    }
}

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
        request_id: "req_ext".into(),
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

fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
}

fn state_with(responder: impl Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync + 'static) -> (CoreState, Arc<MockOutbound>) {
    let mock = Arc::new(MockOutbound { calls: Mutex::new(Vec::new()), responder: Box::new(responder) });
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let st = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "mem").with_outbound(mock.clone());
    (st, mock)
}

#[test]
fn motion_byok_capabilities_auth_order_error_mapping_and_adts() {
    assert!(matches_standalone_path("/api/studio-ai/motion/artifacts/123"));
    assert!(matches_standalone_path("/api/studio-ai/motion/capabilities"));
    let cap_req = req(HttpMethod::Get, "/api/studio-ai/motion/capabilities", vec![], None);
    assert!(matches_public_stateless_route(&cap_req));
    let cap = handle_public_stateless(&cap_req).unwrap();
    assert_eq!(cap.status, 200);
    assert_eq!(
        header_val(&cap, "cache-control"),
        Some("public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400")
    );
    assert_eq!(
        header_val(&cap, "vary"),
        Some("Authorization, Cookie, X-User-Id, X-Motion-Api-Key")
    );
    let keyed_cap_req = req(
        HttpMethod::Get,
        "/api/studio-ai/motion/capabilities",
        vec![("x-motion-api-key", "valid_key_12345")],
        None,
    );
    assert!(!matches_public_stateless_route(&keyed_cap_req));
    let (st_cap, _) = state_with(|_| Err(OutboundError::Network));
    let keyed_cap = motion_byok::handle(&st_cap, &keyed_cap_req, &ctx(None, None))
        .unwrap()
        .unwrap();
    assert_eq!(
        header_val(&keyed_cap, "cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(body_json(&cap)["operations"].as_object().unwrap().len(), 20);
    assert_eq!(body_json(&cap)["userFunded"], true);
    assert_eq!(body_json(&cap)["operatorFunded"], false);

    let (st, _) = state_with(|_| Err(OutboundError::Network));
    let no_auth = req(HttpMethod::Post, "/api/studio-ai/motion/requests", vec![], Some(json!({})));
    let e = handle(&st, &st.studio_ai_ledger, &no_auth, &ctx(None, None)).err().unwrap();
    assert_eq!(e.status, 401);
    assert_eq!(e.body["code"], "AUTH_REQUIRED");

    let bad_key = req(HttpMethod::Post, "/api/studio-ai/motion/requests", vec![("x-motion-api-key", "short")], Some(json!({})));
    assert_eq!(handle(&st, &st.studio_ai_ledger, &bad_key, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_KEY_REQUIRED");

    let no_confirm = req(
        HttpMethod::Post, "/api/studio-ai/motion/requests",
        vec![("x-motion-api-key", "valid_key_12345")],
        Some(json!({ "operation": "upscale", "payload": { "source_video_id": 123 } })),
    );
    assert_eq!(handle(&st, &st.studio_ai_ledger, &no_confirm, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_BILLING_CONFIRMATION_REQUIRED");

    // Upstream 401 -> 400; timeout -> 502 with deliveryUnknown: true preserved
    let (st_401, _) = state_with(|_| Ok(OutboundResponse { status: 401, headers: vec![], body: Bytes::new() }));
    let submit_r = req(
        HttpMethod::Post, "/api/studio-ai/motion/requests",
        vec![("x-motion-api-key", "valid_key_12345")],
        Some(json!({ "operation": "upscale", "costConfirmed": true, "payload": { "source_video_id": 77 } })),
    );
    let r401 = motion_byok::handle(&st_401, &submit_r, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(r401.status, 400);
    assert_eq!(body_json(&r401)["deliveryUnknown"], false);

    let (st_to, _) = state_with(|_| Err(OutboundError::Timeout));
    let r502 = motion_byok::handle(&st_to, &submit_r, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(r502.status, 502);
    assert_eq!(body_json(&r502)["code"], "MOTION_SUBMISSION_UNKNOWN");
    assert_eq!(body_json(&r502)["deliveryUnknown"], true);

    // ADTS AAC must NOT be misclassified as MP3
    let mut adts = vec![0xff, 0xf1, 0x50, 0x80, 0x01, 0x9f, 0xfc, 0, 0, 0, 0, 0];
    adts.extend_from_slice(&[0xff, 0xf1, 0x50, 0x80, 0x01, 0x9f, 0xfc, 0, 0, 0, 0, 0]);
    let uri_aac = format!("data:audio/aac;base64,{}", base64_encode(&adts));
    assert_eq!(motion_byok_media::decode_motion_upload(&json!({ "data": uri_aac, "name": "beat.aac" }), "audio").unwrap().mime_type, "audio/aac");
    let uri_mp3 = format!("data:audio/mpeg;base64,{}", base64_encode(&adts));
    assert!(motion_byok_media::decode_motion_upload(&json!({ "data": uri_mp3, "name": "fake.mp3" }), "audio").is_err());

    // vibe-mv runs verify-audio preflight first and stops on error
    let (st_mv, mock_mv) = state_with(|req| {
        assert!(req.url.ends_with("/openapi/v2/audio/verification"));
        Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from_static(br#"{"ErrCode":400011,"Resp":{}}"#) })
    });
    let mv_req = req(
        HttpMethod::Post, "/api/studio-ai/motion/requests",
        vec![("x-motion-api-key", "valid_key_12345")],
        Some(json!({ "operation": "vibe-mv", "costConfirmed": true, "payload": { "audio_media_id": 999 } })),
    );
    let mv_res = motion_byok::handle(&st_mv, &mv_req, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(mv_res.status, 400);
    assert_eq!(body_json(&mv_res)["code"], "MOTION_AUDIO_VERIFICATION_FAILED");
    assert_eq!(body_json(&mv_res)["providerCode"], 400011);
    assert_eq!(mock_mv.calls.lock().unwrap().len(), 1);

    // Task status + catalog pagination check
    let (st_get, _) = state_with(|req| {
        if req.url.contains("/result/42") {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from_static(br#"{"ErrCode":0,"Resp":{"id":"42","status":1,"url":"https://media.pixverse.ai/v.mp4"}}"#) })
        } else {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from_static(br#"{"ErrCode":0,"Resp":{"credit_monthly":10,"credit_package":5}}"#) })
        }
    });
    let t_res = motion_byok::handle(&st_get, &req(HttpMethod::Get, "/api/studio-ai/motion/tasks/42?kind=video", vec![("x-motion-api-key", "valid_key_12345")], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&t_res)["state"], "succeeded");
    let c_res = motion_byok::handle(&st_get, &req(HttpMethod::Get, "/api/studio-ai/motion/catalog/balance", vec![("x-motion-api-key", "valid_key_12345")], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&c_res)["data"]["credit_monthly"], 10);
    assert_eq!(motion_byok::handle(&st_get, &req(HttpMethod::Get, "/api/studio-ai/motion/catalog/templates?page=0", vec![("x-motion-api-key", "valid_key_12345")], None), &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_CATALOG_PAGE_INVALID");
}

#[test]
fn three_d_broker_status_presets_routing_cross_mcp_and_rights_bom() {
    assert!(matches_standalone_path("/api/studio-ai/3d/jobs"));
    assert!(matches_standalone_path("/api/studio-ai/3d/jobs/j1/cancel"));
    assert!(matches_standalone_path("/api/studio-ai/3d/artifacts/rev1"));
    assert!(matches_standalone_path("/api/studio-ai/3d/status"));

    let st_req = req(HttpMethod::Get, "/api/studio-ai/3d/status", vec![], None);
    assert!(matches_public_stateless_route(&st_req));
    let st_pub = handle_public_stateless(&st_req).unwrap();
    assert_eq!(body_json(&st_pub)["configured"], false);
    assert_eq!(
        header_val(&st_pub, "cache-control"),
        Some("public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400")
    );
    assert_eq!(
        header_val(&st_pub, "vary"),
        Some("Authorization, Cookie, X-User-Id, X-Studio-3D-Provider-Key")
    );
    let st_key = req(HttpMethod::Get, "/api/studio-ai/3d/status", vec![("x-studio-3d-provider-key", "msy_key")], None);
    assert!(!matches_public_stateless_route(&st_key));
    let (st, _) = state_with(|_| Err(OutboundError::Network));
    let st_key_res = three_d_broker::handle(&st, &st.studio_ai_ledger, &st_key, &ctx(None, None)).unwrap().unwrap();
    assert_eq!(body_json(&st_key_res)["configured"], true);
    assert_eq!(header_val(&st_key_res, "cache-control"), Some("private, no-store, max-age=0"));
    let pr = handle_public_stateless(&req(HttpMethod::Get, "/api/studio-ai/3d/smart-broker/presets", vec![], None)).unwrap();
    assert_eq!(
        header_val(&pr, "cache-control"),
        Some("public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400")
    );
    assert_eq!(body_json(&pr)["intents"].as_array().unwrap().len(), 7);
    assert_eq!(body_json(&pr)["crossMcpPipelineIds"].as_array().unwrap().len(), 5);
    let route_body = json!({
        "intent": "quad-hero-architecture", "r2SemanticCacheHit": false,
        "monthlyBaseCreditsRemaining": 100, "monthlyPoolTotalCredits": 1000, "userMonthlyConsumedCredits": 40,
        "providers": { "meshy": { "available": true }, "tripo": { "available": true }, "localParametric": { "available": true } }
    });
    let r = three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/smart-broker/plan-route", vec![], Some(route_body)), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&r)["target"], "local-parametric");
    assert_eq!(body_json(&r)["monopolyCapTriggered"], true);

    let cm_body = json!({
        "pipelineId": "scene-split-smart-props", "r2SemanticCacheHit": false,
        "monthlyBaseCreditsRemaining": 100, "monthlyPoolTotalCredits": 1000, "userMonthlyConsumedCredits": 0,
        "providers": { "meshy": { "available": true, "creditsExhausted": false }, "tripo": { "available": true, "creditsExhausted": true }, "localParametric": { "available": false } }
    });
    let cm = three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/smart-broker/plan-cross-mcp", vec![], Some(cm_body)), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&cm)["status"], "planned");
    assert_eq!(body_json(&cm)["serverCreditsCharged"], 5);

    let hash = "a".repeat(64);
    let forged = json!({
        "assetId": "a1", "providerId": "meshy-3d", "licenseTier": "paid-api-commercial",
        "sourceArtworkSha256": hash, "outputGlbSha256": hash, "no3dAiTrainingClause": true
    });
    assert_eq!(three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/attest", vec![], Some(forged)), &ctx(Some("u1"), None)).err().unwrap().status, 400);

    let ok_att = json!({
        "assetId": "chair-1", "providerId": "local-parametric", "licenseTier": "paid-api-commercial",
        "sourceArtworkSha256": hash, "outputGlbSha256": hash, "no3dAiTrainingClause": true
    });
    let att_res = three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/attest", vec![], Some(ok_att)), &ctx(Some("u1"), None)).unwrap().unwrap();
    let mut att_val = body_json(&att_res);
    assert_eq!(att_val["clearanceStatus"], "cleared");
    let ver_ok = three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/verify", vec![], Some(att_val.clone())), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&ver_ok)["valid"], true);
    att_val["assetId"] = json!("tampered");
    let ver_bad = three_d_broker::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/verify", vec![], Some(att_val)), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&ver_bad)["valid"], false);
}

#[test]
fn layered_stage_status_csrf_strict_validation_conflict_and_owner_isolation() {
    let (st, _) = state_with(|_| Err(OutboundError::Network));
    assert!(!matches_standalone_path("/api/studio-ai/layered-stage"));
    assert!(matches_standalone_path("/api/studio-ai/layered-stage/status"));
    assert_eq!(layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, "/api/studio-ai/layered-stage/status", vec![], None), &ctx(None, None)).err().unwrap().status, 401);

    let status = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, "/api/studio-ai/layered-stage/status", vec![], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    let sj = body_json(&status);
    assert_eq!(sj["configured"], false);
    assert_eq!(sj["account"]["planId"], "free");
    assert_eq!(sj["billing"]["mode"], "free-pool");

    let valid_region = json!({
        "requestId": "req-1", "projectId": "proj-1", "targetStages": ["lineart"],
        "regionMask": { "kind": "rect", "x": 0, "y": 0, "width": 256, "height": 256 },
        "characterId": null, "sceneInstruction": "지하철 승강장",
        "backgroundReferenceRef": null, "storedQuality": "max"
    });
    let csrf = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(valid_region.clone())), &ctx(Some("u1"), Some(AuthSource::Cookie))).unwrap().unwrap();
    assert_eq!(csrf.status, 403);

    let mut forged = valid_region.clone();
    forged["planAtGeneration"] = json!("team");
    assert_eq!(layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(forged)), &ctx(Some("u1"), None)).err().unwrap().status, 400);

    let mut ext_bg = valid_region.clone();
    ext_bg["backgroundReferenceRef"] = json!("https://evil.example/bg.png");
    assert_eq!(layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(ext_bg)), &ctx(Some("u1"), None)).err().unwrap().status, 400);

    let r1 = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(valid_region.clone())), &ctx(Some("u1"), None)).unwrap().unwrap();
    let j1 = body_json(&r1);
    assert_eq!(r1.status, 200);
    assert_eq!(j1["status"], "failed");
    assert_eq!(j1["quality"]["requested"], "high");
    assert_eq!(j1["failures"][0]["code"], "FREE_AI_IMAGE_UNAVAILABLE");
    let jid = j1["jobId"].as_str().unwrap().to_string();

    let r_rep = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(valid_region.clone())), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&r_rep), j1);

    let mut diff = valid_region;
    diff["sceneInstruction"] = json!("다른 장면 설명");
    let conflict = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/region-generate", vec![("idempotency-key", "layered-idem-key-0001")], Some(diff)), &ctx(Some("u1"), None)).err().unwrap();
    assert_eq!(conflict.status, 409);
    assert_eq!(conflict.body["code"], "LAYERED_STAGE_CONFLICT");

    let get_ok = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/layered-stage/jobs/{jid}"), vec![], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&get_ok)["jobId"], jid);
    assert_eq!(layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/layered-stage/jobs/{jid}"), vec![], None), &ctx(Some("u2"), None)).err().unwrap().status, 404);

    let sheet = json!({ "requestId": "req-sheet-1", "characterName": "주은", "conversationBrief": "검은 코트", "mode": "initial" });
    let s_res = layered_stage::handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/layered-stage/character-sheet", vec![("idempotency-key", "layered-sheet-key-01")], Some(sheet)), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&s_res)["failures"][0]["code"], "LAYERED_STAGE_REFERENCE_UNAVAILABLE");
    assert_eq!(body_json(&s_res)["failures"][0]["view"], "front");
    assert!(st.studio_ai_ledger.lock().unwrap().valid());
}

#[test]
fn motion_get_non_definitive_errcode_returns_502_and_mixed_case_paths_work() {
    // [MEDIUM-6] Non-definitive ErrCode (999999) on GET tasks & catalog -> HTTP 502 (not 400)
    let (st_nondef, _) = state_with(|_| {
        Ok(OutboundResponse {
            status: 200,
            headers: vec![],
            body: Bytes::from_static(br#"{"ErrCode":999999,"Resp":{}}"#),
        })
    });
    let task_502 = motion_byok::handle(
        &st_nondef,
        &req(
            HttpMethod::Get,
            "/api/studio-ai/motion/tasks/9001?kind=video",
            vec![("x-motion-api-key", "valid_key_12345")],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(task_502.status, 502);
    assert_eq!(body_json(&task_502)["code"], "MOTION_PROVIDER_REQUEST_FAILED");
    assert_eq!(body_json(&task_502)["providerCode"], 999999);
    assert_eq!(body_json(&task_502)["deliveryUnknown"], false);

    let cat_502 = motion_byok::handle(
        &st_nondef,
        &req(
            HttpMethod::Get,
            "/api/studio-ai/motion/catalog/templates?page=1",
            vec![("x-motion-api-key", "valid_key_12345")],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(cat_502.status, 502);
    assert_eq!(body_json(&cat_502)["providerCode"], 999999);
    assert_eq!(body_json(&cat_502)["deliveryUnknown"], false);

    // Definitive ErrCode (400011) on GET tasks -> still HTTP 400
    let (st_def, _) = state_with(|_| {
        Ok(OutboundResponse {
            status: 200,
            headers: vec![],
            body: Bytes::from_static(br#"{"ErrCode":400011,"Resp":{}}"#),
        })
    });
    let task_400 = motion_byok::handle(
        &st_def,
        &req(
            HttpMethod::Get,
            "/api/studio-ai/motion/tasks/9001?kind=video",
            vec![("x-motion-api-key", "valid_key_12345")],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(task_400.status, 400);
    assert_eq!(body_json(&task_400)["providerCode"], 400011);
    assert_eq!(body_json(&task_400)["deliveryUnknown"], false);

    // [LOW-3] Mixed-case prefix + trailing slash on motion & layered-stage routes
    let (st_ok, _) = state_with(|req| {
        if req.url.contains("/result/9001") {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(
                    br#"{"ErrCode":0,"Resp":{"id":"9001","status":1,"url":"https://media.pixverse.ai/v.mp4"}}"#,
                ),
            })
        } else {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(br#"{"ErrCode":0,"Resp":{"credit_monthly":7,"credit_package":3}}"#),
            })
        }
    });
    let mixed_task = motion_byok::handle(
        &st_ok,
        &req(
            HttpMethod::Get,
            "/API/Studio-AI/Motion/Tasks/9001/?kind=video",
            vec![("x-motion-api-key", "valid_key_12345")],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(mixed_task.status, 200);
    assert_eq!(body_json(&mixed_task)["id"], "9001");
    assert_eq!(body_json(&mixed_task)["state"], "succeeded");

    let mixed_cat = motion_byok::handle(
        &st_ok,
        &req(
            HttpMethod::Get,
            "/API/Studio-AI/Motion/Catalog/balance/",
            vec![("x-motion-api-key", "valid_key_12345")],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(mixed_cat.status, 200);
    assert_eq!(body_json(&mixed_cat)["data"]["credit_monthly"], 7);

    let created = layered_stage::handle(
        &st_ok,
        &st_ok.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            "/API/Studio-AI/Layered-Stage/Character-Sheet/",
            vec![("idempotency-key", "layered-mixed-case-0001")],
            Some(json!({
                "requestId": "req-mixed-1",
                "characterName": "주은",
                "conversationBrief": "코트",
                "mode": "initial"
            })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    let jid = body_json(&created)["jobId"].as_str().unwrap().to_string();
    let mixed_job = layered_stage::handle(
        &st_ok,
        &st_ok.studio_ai_ledger,
        &req(
            HttpMethod::Get,
            &format!("/API/Studio-AI/Layered-Stage/Jobs/{jid}/"),
            vec![],
            None,
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(mixed_job.status, 200);
    assert_eq!(body_json(&mixed_job)["jobId"], jid);
}
