#![forbid(unsafe_code)]
//! 최종 3개 접두사(`motion/artifacts/*`, `3d/jobs*`, `3d/artifacts/*`) 및 Rights BOM 원장 연동 단위 테스트.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::{Arc, Barrier, Mutex, OnceLock};

use super::super::domain_store::Ledger;
use super::super::CoreState;
use super::motion_byok_artifacts::is_motion_artifact_url;
use super::three_d_input::{compute_authoritative_credits, validate_glb_v2};
use super::{handle, matches_standalone_path};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, random_uuid_v4, sha256_hex};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;

#[path = "tests_model_generation.rs"]
mod model_generation;

pub(super) static TEST_ENV_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

struct EnvReset {
    key: &'static str,
    prev: Option<String>,
}

impl EnvReset {
    fn set(key: &'static str, val: Option<&str>) -> Self {
        let prev = std::env::var(key).ok();
        match val {
            Some(v) => std::env::set_var(key, v),
            None => std::env::remove_var(key),
        }
        Self { key, prev }
    }
}

impl Drop for EnvReset {
    fn drop(&mut self) {
        match &self.prev {
            Some(v) => std::env::set_var(self.key, v),
            None => std::env::remove_var(self.key),
        }
    }
}

type MockFn = Box<dyn Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync>;

struct MockOut {
    calls: Mutex<Vec<OutboundRequest>>,
    f: MockFn,
}

impl OutboundHttpClient for MockOut {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.calls.lock().unwrap().push(req.clone());
        (self.f)(req)
    }
}

fn req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.into()))
            .collect(),
        body: bytes,
    }
}

fn ctx(uid: Option<&str>, src: Option<AuthSource>) -> RequestContext {
    RequestContext {
        request_id: "req_f3".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: src,
    }
}

fn body_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

fn body_bytes(res: &HttpResponse) -> Vec<u8> {
    match &res.body {
        ResponseBody::Bytes(b) => b.to_vec(),
        _ => Vec::new(),
    }
}

fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

fn make_valid_glb() -> Vec<u8> {
    let json_chunk = br#"{"asset":{"version":"2.0"}} "#;
    let total_len = 12 + 8 + json_chunk.len();
    let mut out = Vec::with_capacity(total_len);
    out.extend_from_slice(&0x4654_6c67_u32.to_le_bytes());
    out.extend_from_slice(&2_u32.to_le_bytes());
    out.extend_from_slice(&(total_len as u32).to_le_bytes());
    out.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4e4f_534a_u32.to_le_bytes());
    out.extend_from_slice(json_chunk);
    out
}

fn make_valid_mp4() -> Vec<u8> {
    vec![0, 0, 0, 24, b'f', b't', b'y', b'p', b'i', b's', b'o', b'm', 0, 0, 0, 0]
}

fn state_with(
    prod: bool,
    f: impl Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync + 'static,
) -> (Arc<CoreState>, Arc<MockOut>) {
    let mock = Arc::new(MockOut {
        calls: Mutex::new(Vec::new()),
        f: Box::new(f),
    });
    let cfg = ServerConfig::from_env_map(|k| match (prod, k) {
        (true, "NODE_ENV") => Some("production".into()),
        (true, "AUTH_SESSION_SECRET") => Some("prod-test-secret-0123456789abcdef0123456789".into()),
        _ => None,
    })
    .unwrap();
    let st = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "mem")
        .with_outbound(mock.clone());
    (Arc::new(st), mock)
}

#[test]
fn motion_artifacts_url_ssrf_validation_headers_and_raii_concurrency() {
    for bad in [
        "http://media.pixverse.ai/a.mp4",
        "https://media.pixverse.ai.evil.example/a.mp4",
        "https://user@media.pixverse.ai/a.mp4",
        "https://media.pixverse.ai:444/a.mp4",
        "https://127.0.0.1/a.mp4",
        "https://media.pixverse.ai/a.mp4#frag",
    ] {
        assert!(!is_motion_artifact_url(bad), "must reject {bad}");
    }
    assert!(is_motion_artifact_url("https://media.pixverse.ai/video/out.mp4"));

    let mp4 = make_valid_mp4();
    let mp4_clone = mp4.clone();
    let (st, mock) = state_with(false, move |r| {
        if r.url.contains("/result/42") {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(
                    br#"{"ErrCode":0,"Resp":{"id":"42","status":1,"url":"https://media.pixverse.ai/out-42.mp4"}}"#,
                ),
            })
        } else if r.url.contains("/result/43") {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(br#"{"ErrCode":0,"Resp":{"id":"43","status":5}}"#),
            })
        } else if r.url.contains("/result/44") {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(
                    br#"{"ErrCode":0,"Resp":{"id":"44","status":1,"url":"https://evil.example/out.mp4"}}"#,
                ),
            })
        } else if r.url == "https://media.pixverse.ai/out-42.mp4" {
            assert!(r.headers.is_empty(), "must not forward auth/cookie headers");
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Length".into(), mp4_clone.len().to_string())],
                body: Bytes::from(mp4_clone.clone()),
            })
        } else {
            Err(OutboundError::Network)
        }
    });

    // Auth first -> CSRF -> Key -> Kind -> ID
    let r_unauth = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![], None);
    assert_eq!(handle(&st, &st.studio_ai_ledger, &r_unauth, &ctx(None, None)).err().unwrap().status, 401);
    let r_csrf = handle(&st, &st.studio_ai_ledger, &r_unauth, &ctx(Some("u1"), Some(AuthSource::Cookie))).unwrap().unwrap();
    assert_eq!(r_csrf.status, 403);
    let r_bad_key = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![("x-motion-api-key", "abc")], None);
    assert_eq!(handle(&st, &st.studio_ai_ledger, &r_bad_key, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_KEY_REQUIRED");
    let r_bad_kind = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42?kind=audio", vec![("x-motion-api-key", "pv_valid_key_123")], None);
    assert_eq!(handle(&st, &st.studio_ai_ledger, &r_bad_kind, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_KIND_INVALID");
    let r_bad_id = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/not-a-num", vec![("x-motion-api-key", "pv_valid_key_123")], None);
    assert_eq!(handle(&st, &st.studio_ai_ledger, &r_bad_id, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_INPUT_INVALID");

    // Not ready -> 400 MOTION_OUTPUT_NOT_READY
    let r_nr = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/43?kind=video", vec![("x-motion-api-key", "pv_valid_key_123")], None);
    assert_eq!(handle(&st, &st.studio_ai_ledger, &r_nr, &ctx(Some("u1"), None)).err().unwrap().body["code"], "MOTION_OUTPUT_NOT_READY");

    // Unverified host -> direct 502 MOTION_OUTPUT_HOST_UNVERIFIED, zero media fetch
    let calls_before = mock.calls.lock().unwrap().len();
    let r_evil = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/44?kind=video", vec![("x-motion-api-key", "pv_valid_key_123")], None);
    let evil_res = handle(&st, &st.studio_ai_ledger, &r_evil, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(evil_res.status, 502);
    assert_eq!(body_json(&evil_res)["code"], "MOTION_OUTPUT_HOST_UNVERIFIED");
    assert_eq!(mock.calls.lock().unwrap().len(), calls_before + 1);

    // Happy path
    let r_ok = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42?kind=video", vec![("x-motion-api-key", "pv_valid_key_123")], None);
    let ok_res = handle(&st, &st.studio_ai_ledger, &r_ok, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(ok_res.status, 200);
    assert_eq!(hdr(&ok_res, "content-type"), Some("video/mp4"));
    assert_eq!(hdr(&ok_res, "x-content-sha256"), Some(sha256_hex(&mp4).as_str()));
    assert_eq!(hdr(&ok_res, "cache-control"), Some("no-store, max-age=0"));
    assert_eq!(hdr(&ok_res, "x-content-type-options"), Some("nosniff"));
    assert_eq!(body_bytes(&ok_res), mp4);
    assert_eq!(st.motion_artifacts.active_count(), 0);

    // Concurrency guard: same user rejected & 3rd user rejected when 2 in flight, then released
    let b_enter = Arc::new(Barrier::new(3));
    let b_leave = Arc::new(Barrier::new(3));
    let b_in_1 = b_enter.clone();
    let b_out_1 = b_leave.clone();
    let mp4_c2 = mp4.clone();
    let (st_conc, _) = state_with(false, move |r| {
        if r.url.contains("/result/") {
            b_in_1.wait();
            b_out_1.wait();
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from_static(
                    br#"{"ErrCode":0,"Resp":{"id":"42","status":1,"url":"https://media.pixverse.ai/out-42.mp4"}}"#,
                ),
            })
        } else {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Length".into(), mp4_c2.len().to_string())],
                body: Bytes::from(mp4_c2.clone()),
            })
        }
    });
    let st_t1 = st_conc.clone();
    let t1 = std::thread::spawn(move || {
        let r = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![("x-motion-api-key", "pv_valid_key_123")], None);
        handle(&st_t1, &st_t1.studio_ai_ledger, &r, &ctx(Some("u1"), None)).unwrap().unwrap().status
    });
    let st_t2 = st_conc.clone();
    let t2 = std::thread::spawn(move || {
        let r = req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![("x-motion-api-key", "pv_valid_key_123")], None);
        handle(&st_t2, &st_t2.studio_ai_ledger, &r, &ctx(Some("u2"), None)).unwrap().unwrap().status
    });
    b_enter.wait();
    let dup_u1 = handle(
        &st_conc,
        &st_conc.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![("x-motion-api-key", "pv_valid_key_123")], None),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(dup_u1.status, 429);
    assert_eq!(body_json(&dup_u1)["code"], "MOTION_DOWNLOAD_BUSY");
    let third_u3 = handle(
        &st_conc,
        &st_conc.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/motion/artifacts/42", vec![("x-motion-api-key", "pv_valid_key_123")], None),
        &ctx(Some("u3"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(third_u3.status, 429);
    b_leave.wait();
    assert_eq!(t1.join().unwrap(), 200);
    assert_eq!(t2.join().unwrap(), 200);
    assert_eq!(st_conc.motion_artifacts.active_count(), 0);
}

#[test]
fn three_d_jobs_meshy_lifecycle_idempotency_cancel_rights_bom_and_redaction() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let _no_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", None);
    let _no_db = EnvReset::set("TOONSTUDIO_RUST_DB_PATH", None);
    let _max_c = EnvReset::set("STUDIO_3D_MAX_CONCURRENT_JOBS", Some("5"));
    let _daily = EnvReset::set("STUDIO_3D_DAILY_CREDIT_BUDGET", Some("20"));
    let _monthly = EnvReset::set("STUDIO_3D_MONTHLY_CREDIT_BUDGET", Some("200"));

    assert!(matches_standalone_path("/api/studio-ai/3d/jobs"));
    assert!(matches_standalone_path("/api/studio-ai/3d/jobs/3djob_abc/advance"));
    assert!(matches_standalone_path("/api/studio-ai/3d/artifacts/3drev_abc"));
    assert_eq!(compute_authoritative_credits("multiview-to-3d", serde_json::json!({"quality":"high"}).as_object().unwrap()), 3);
    assert!(validate_glb_v2(&make_valid_glb()).is_ok());
    assert!(validate_glb_v2(b"not-a-glb-file-at-all").is_err());

    let glb = make_valid_glb();
    let glb_c = glb.clone();
    let secret_key = "meshy:super_secret_key_99999";
    let (st, mock) = state_with(false, move |r| {
        if r.url == "https://api.meshy.ai/openapi/v2/text-to-3d" && r.method == "POST" {
            let body: Value = serde_json::from_slice(r.body.as_deref().unwrap_or(&[])).unwrap();
            let prompt = body["prompt"].as_str().unwrap_or("");
            let id = if prompt.contains("fail-me") {
                "meshy-task-fail"
            } else if prompt.contains("cancel-me") {
                "meshy-task-cancel"
            } else {
                "meshy-task-ok"
            };
            Ok(OutboundResponse {
                status: 202,
                headers: vec![],
                body: Bytes::from(json!({ "id": id, "status": "PENDING" }).to_string()),
            })
        } else if r.url == "https://api.meshy.ai/openapi/v2/tasks/meshy-task-ok" && r.method == "GET" {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(
                    json!({
                        "id": "meshy-task-ok",
                        "status": "SUCCEEDED",
                        "progress": 100,
                        "output": { "model_urls": { "glb": "https://assets.meshy.ai/models/ok.glb" } }
                    })
                    .to_string(),
                ),
            })
        } else if r.url == "https://assets.meshy.ai/models/ok.glb" && r.method == "GET" {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Type".into(), "model/gltf-binary".into())],
                body: Bytes::from(glb_c.clone()),
            })
        } else if r.url == "https://api.meshy.ai/openapi/v2/tasks/meshy-task-fail" && r.method == "GET" {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(
                    json!({
                        "id": "meshy-task-fail",
                        "status": "FAILED",
                        "task_error": { "message": "실패 super_secret_key_99999 https://assets.meshy.ai/private.glb?sig=1" }
                    })
                    .to_string(),
                ),
            })
        } else if r.url == "https://api.meshy.ai/openapi/v2/tasks/meshy-task-cancel" && r.method == "DELETE" {
            Ok(OutboundResponse {
                status: 404,
                headers: vec![],
                body: Bytes::from(json!({ "code": "task_not_found" }).to_string()),
            })
        } else {
            Err(OutboundError::Network)
        }
    });

    // Auth first, forbidden option keys, missing key
    assert_eq!(
        handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![], Some(json!({}))), &ctx(None, None))
            .err()
            .unwrap()
            .status,
        401
    );
    let bad_opt = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![("idempotency-key", "k-bad"), ("x-studio-3d-provider-key", secret_key)],
        Some(json!({ "mode": "text-to-3d", "prompt": "bowl", "options": { "__proto__": "x" } })),
    );
    assert_eq!(handle(&st, &st.studio_ai_ledger, &bad_opt, &ctx(Some("u1"), None)).err().unwrap().status, 400);

    // Create + idempotency replay + conflict
    let create_body = json!({
        "mode": "text-to-3d",
        "prompt": "celadon teapot",
        "transport": "byok",
        "estimatedCredits": 0,
        "options": { "provider": "meshy-3d", "quality": "high" }
    });
    let r_create = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![("idempotency-key", "idem-meshy-1"), ("x-studio-3d-provider-key", secret_key)],
        Some(create_body.clone()),
    );
    let created = handle(&st, &st.studio_ai_ledger, &r_create, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(created.status, 202);
    let cj = body_json(&created);
    let job_id = cj["id"].as_str().unwrap().to_string();
    assert_eq!(cj["state"], "generating-geometry");
    assert_eq!(cj["estimatedCredits"], 2);

    let replay = handle(&st, &st.studio_ai_ledger, &r_create, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(replay.status, 202);
    assert_eq!(body_json(&replay)["id"], job_id);
    assert_eq!(mock.calls.lock().unwrap().iter().filter(|c| c.method == "POST").count(), 1);

    let conflict_req = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![("idempotency-key", "idem-meshy-1"), ("x-studio-3d-provider-key", secret_key)],
        Some(json!({ "mode": "text-to-3d", "prompt": "different teapot", "options": { "provider": "meshy-3d" } })),
    );
    assert_eq!(handle(&st, &st.studio_ai_ledger, &conflict_req, &ctx(Some("u1"), None)).err().unwrap().status, 409);

    // Owner isolation on GET
    assert_eq!(
        handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/3d/jobs/{job_id}"), vec![], None), &ctx(Some("u2"), None))
            .err()
            .unwrap()
            .status,
        403
    );

    // Advance to ready -> sealed identity deleted, off-WAL stored
    let adv = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{job_id}/advance"), vec![("x-studio-3d-provider-key", secret_key)], None),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(adv.status, 200);
    let aj = body_json(&adv);
    assert_eq!(aj["state"], "ready");
    let rev_id = aj["artifactRevision"]["id"].as_str().unwrap().to_string();
    let out_sha = aj["artifactRevision"]["contentHashSha256"].as_str().unwrap().to_string();
    assert_eq!(out_sha, sha256_hex(&glb));
    assert!(!st.studio_ai_ledger.lock().unwrap().three_d_jobs.sealed_identities.contains_key(&job_id));

    // GET artifact without provider key + owner check
    let art_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{rev_id}"), vec![], None),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(art_res.status, 200);
    assert_eq!(hdr(&art_res, "content-type"), Some("model/gltf-binary"));
    assert_eq!(hdr(&art_res, "cache-control"), Some("private, no-store, max-age=0"));
    assert_eq!(hdr(&art_res, "x-studio-asset-revision"), Some(rev_id.as_str()));
    assert_eq!(body_bytes(&art_res), glb);
    assert_eq!(
        handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{rev_id}"), vec![], None), &ctx(Some("u2"), None))
            .err()
            .unwrap()
            .status,
        403
    );

    // Rights BOM attest with real jobId + verify + non-owner 403
    let src_sha = "1".repeat(64);
    let att_req = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/rights-bom/attest",
        vec![],
        Some(json!({
            "jobId": job_id,
            "assetId": rev_id,
            "providerId": "meshy-3d",
            "licenseTier": "non-commercial-restricted",
            "sourceArtworkSha256": src_sha,
            "outputGlbSha256": out_sha,
            "no3dAiTrainingClause": true
        })),
    );
    assert_eq!(handle(&st, &st.studio_ai_ledger, &att_req, &ctx(Some("u2"), None)).err().unwrap().status, 403);
    let att_ok = handle(&st, &st.studio_ai_ledger, &att_req, &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(att_ok.status, 200);
    let att_val = body_json(&att_ok);
    assert_eq!(att_val["verifiedJobId"], job_id);
    assert_eq!(att_val["verifiedTransport"], "byok");
    assert_eq!(att_val["licenseTier"], "paid-api-commercial");
    let ver = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/verify", vec![], Some(att_val)),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&ver)["valid"], true);

    // Failure redacts key & URL
    let fail_c = handle(
        &st,
        &st.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/3d/jobs",
            vec![("idempotency-key", "idem-fail"), ("x-studio-3d-provider-key", secret_key)],
            Some(json!({ "mode": "text-to-3d", "prompt": "fail-me", "options": { "provider": "meshy-3d" } })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    let fail_id = body_json(&fail_c)["id"].as_str().unwrap().to_string();
    let fail_adv = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{fail_id}/advance"), vec![("x-studio-3d-provider-key", secret_key)], None),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(fail_adv.status, 200);
    let fj = body_json(&fail_adv);
    assert_eq!(fj["state"], "failed");
    let reason = fj["terminalReason"].as_str().unwrap();
    assert!(!reason.contains("super_secret_key_99999"));
    assert!(!reason.contains("https://"));

    // Meshy cancel with 404 task_not_found counts as cancelled
    let can_c = handle(
        &st,
        &st.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/3d/jobs",
            vec![("idempotency-key", "idem-cancel"), ("x-studio-3d-provider-key", secret_key)],
            Some(json!({ "mode": "text-to-3d", "prompt": "cancel-me", "options": { "provider": "meshy-3d" } })),
        ),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    let can_id = body_json(&can_c)["id"].as_str().unwrap().to_string();
    let can_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{can_id}/cancel"), vec![("x-studio-3d-provider-key", secret_key)], None),
        &ctx(Some("u1"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(can_res.status, 200);
    assert_eq!(body_json(&can_res)["state"], "cancelled");
    assert!(st.studio_ai_ledger.lock().unwrap().valid());
}

#[test]
fn three_d_tripo_varco_hyper3d_quotas_and_prod_fail_closed_storage() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let dir = std::env::temp_dir().join(format!("toon-3d-offwal-{}", random_uuid_v4()));
    let _art_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", Some(dir.to_str().unwrap()));
    let _max_c = EnvReset::set("STUDIO_3D_MAX_CONCURRENT_JOBS", Some("3"));
    let _daily = EnvReset::set("STUDIO_3D_DAILY_CREDIT_BUDGET", Some("3"));
    let _monthly = EnvReset::set("STUDIO_3D_MONTHLY_CREDIT_BUDGET", Some("20"));

    let glb = make_valid_glb();
    let glb_c = glb.clone();
    let (st, _) = state_with(false, move |r| {
        if r.url == "https://openapi.tripo3d.ai/v3/files" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"code":0,"data":{"file_token":"ft_1"}}).to_string()) })
        } else if r.url == "https://openapi.tripo3d.ai/v3/generation/image-to-model" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"code":0,"data":{"task_id":"tripo-t1"}}).to_string()) })
        } else if r.url == "https://openapi.tripo3d.ai/v3/tasks/tripo-t1" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"code":0,"data":{"status":"success","output":{"model_url":"https://cdn.tripo3d.ai/t1.glb"}}}).to_string()) })
        } else if r.url == "https://openapi.ai.nc.com/3d/varco/v1/image-to-3d" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"requestId":"varco-r1"}).to_string()) })
        } else if r.url == "https://openapi.ai.nc.com/inference/result/varco-r1" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"status":"COMPLETED","glbUrl":"https://cdn.varco.ai/v1.glb"}).to_string()) })
        } else if r.url == "https://api.hyper3d.com/api/v2/rodin" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"uuid":"rodin-u1","jobs":{"subscription_key":"sub-1","uuids":["j1"]}}).to_string()) })
        } else if r.url == "https://api.hyper3d.com/api/v2/status" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"jobs":[{"uuid":"j1","status":"Done"}]}).to_string()) })
        } else if r.url == "https://api.hyper3d.com/api/v2/download" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from(json!({"list":[{"name":"model.glb","url":"https://cdn.hyper3d.com/r1.glb"}]}).to_string()) })
        } else if r.url.ends_with(".glb") {
            Ok(OutboundResponse { status: 200, headers: vec![("Content-Type".into(), "model/gltf-binary".into())], body: Bytes::from(glb_c.clone()) })
        } else {
            Err(OutboundError::Network)
        }
    });

    let img_b64 = base64_encode(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    let img_obj = json!({ "filename": "ref.png", "mimeType": "image/png", "dataBase64": img_b64 });

    // 1) Tripo: cancel -> 409 preserving job & identity, then advance -> ready on disk
    let t_res = handle(
        &st, &st.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![("idempotency-key", "t-1"), ("x-studio-3d-provider-key", "tsk_tripo_key_12345")], Some(json!({"mode":"image-to-3d","images":[img_obj],"options":{"provider":"tripo-3d"}}))),
        &ctx(Some("u1"), None),
    ).unwrap().unwrap();
    let tid = body_json(&t_res)["id"].as_str().unwrap().to_string();
    assert_eq!(handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{tid}/cancel"), vec![("x-studio-3d-provider-key", "tsk_tripo_key_12345")], None), &ctx(Some("u1"), None)).err().unwrap().status, 409);
    let t_adv = handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{tid}/advance"), vec![("x-studio-3d-provider-key", "tsk_tripo_key_12345")], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&t_adv)["state"], "ready");
    let t_rev = body_json(&t_adv)["artifactRevision"]["id"].as_str().unwrap().to_string();
    let t_art = handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{t_rev}"), vec![], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_bytes(&t_art), glb);

    // 2) VARCO nc-openapi
    let v_res = handle(
        &st, &st.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![("idempotency-key", "v-1"), ("x-studio-3d-provider-key", "varco:key_1234567890")], Some(json!({"mode":"image-to-3d","images":[img_obj],"options":{"provider":"varco-3d"}}))),
        &ctx(Some("u1"), None),
    ).unwrap().unwrap();
    let vid = body_json(&v_res)["id"].as_str().unwrap().to_string();
    let v_adv = handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{vid}/advance"), vec![("x-studio-3d-provider-key", "varco:key_1234567890")], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&v_adv)["state"], "ready");

    // 3) Hyper3D Rodin
    let h_res = handle(
        &st, &st.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![("idempotency-key", "h-1"), ("x-studio-3d-provider-key", "rodin_key_1234567890")], Some(json!({"mode":"text-to-3d","prompt":"lantern"}))),
        &ctx(Some("u1"), None),
    ).unwrap().unwrap();
    let hid = body_json(&h_res)["id"].as_str().unwrap().to_string();
    let h_adv = handle(&st, &st.studio_ai_ledger, &req(HttpMethod::Post, &format!("/api/studio-ai/3d/jobs/{hid}/advance"), vec![("x-studio-3d-provider-key", "rodin_key_1234567890")], None), &ctx(Some("u1"), None)).unwrap().unwrap();
    assert_eq!(body_json(&h_adv)["state"], "ready");

    // 4) Daily quota exceeded (3 credits already spent) -> 429
    let q_err = handle(
        &st, &st.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![("idempotency-key", "q-over"), ("x-studio-3d-provider-key", "rodin_key_1234567890")], Some(json!({"mode":"text-to-3d","prompt":"over"}))),
        &ctx(Some("u1"), None),
    ).err().unwrap();
    assert_eq!(q_err.status, 429);

    // 5) Production fail-closed 503 when neither R2 nor STUDIO_3D_ARTIFACT_DIR configured
    drop(_art_dir);
    let _unset_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", None);
    let (st_prod, _) = state_with(true, |_| Err(OutboundError::Network));
    let prod_err = handle(
        &st_prod, &st_prod.studio_ai_ledger,
        &req(HttpMethod::Post, "/api/studio-ai/3d/jobs", vec![("idempotency-key", "p-1"), ("x-studio-3d-provider-key", "rodin_key_1234567890")], Some(json!({"mode":"text-to-3d","prompt":"prod"}))),
        &ctx(Some("u1"), None),
    ).err().unwrap();
    assert_eq!(prod_err.status, 503);
    let _ = std::fs::remove_dir_all(&dir);
}
