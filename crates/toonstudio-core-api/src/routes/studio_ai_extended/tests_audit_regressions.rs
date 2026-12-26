#![forbid(unsafe_code)]
//! Studio-AI 보안·무결성 감사 6건(HIGH-3, HIGH-4, MEDIUM-1, MEDIUM-2, LOW-1, LOW-2) 회귀 테스트.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

use super::super::domain_store::Ledger;
use super::super::CoreState;
use super::tests_final_three::TEST_ENV_LOCK;
use super::three_d_input::ThreeDJobRequestSummary;
use super::three_d_jobs_ledger::{
    expire_overdue_jobs, ThreeDJobRecord, MAX_3D_JOBS, STUDIO_3D_JOB_VERSION,
};
use super::three_d_providers_http::{assert_safe_provider_url, execute_with_redirects};
use super::three_d_rights_bom::verify_attestation_fields;
use super::{handle, handle_public_stateless, matches_public_stateless_route};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::security_middleware::RequestContext;
use crate::storage::InMemoryStorage;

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

type MockFn =
    Box<dyn Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync>;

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

fn ctx(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req_audit_reg".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: None,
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

fn state_with(
    f: impl Fn(&OutboundRequest) -> Result<OutboundResponse, OutboundError> + Send + Sync + 'static,
) -> (Arc<CoreState>, Arc<MockOut>) {
    let mock = Arc::new(MockOut { calls: Mutex::new(Vec::new()), f: Box::new(f) });
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let st = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "mem")
        .with_outbound(mock.clone());
    (Arc::new(st), mock)
}

fn synthetic_job(id: &str, user_id: &str, state: &str, deadline_at_ms: u64) -> ThreeDJobRecord {
    let now = unix_timestamp_ms();
    ThreeDJobRecord {
        version: STUDIO_3D_JOB_VERSION,
        id: id.into(),
        user_id: user_id.into(),
        idempotency_key_hash: sha256_hex(format!("idem-{id}").as_bytes()),
        request_hash: sha256_hex(format!("req-{id}").as_bytes()),
        request: ThreeDJobRequestSummary {
            mode: "text-to-3d".into(),
            prompt_hash: Some(sha256_hex(b"prompt")),
            input_content_hashes: Vec::new(),
            source_asset_revision_id: None,
            provider: "meshy-3d".into(),
            model: "Meshy Latest".into(),
            tier: "latest".into(),
            mesh_mode: None,
            target_face_count: None,
            material: None,
            texture_mode: None,
            texture_resolution: None,
            seed: None,
            symmetry: None,
            pose: None,
            transport: "byok".into(),
        },
        state: state.into(),
        generation: 1,
        provider_subscription_key_hash: None,
        provider_task_id: None,
        provider_request_id_hash: None,
        estimated_credits: 1,
        actual_credits: None,
        created_at_ms: now,
        updated_at_ms: now,
        deadline_at_ms,
        cancellation_requested_at_ms: None,
        terminal_reason: None,
        artifact_revision: None,
    }
}

#[test]
fn high3_unvalidated_options_tier_rejected_and_ledger_stays_valid() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let _no_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", None);
    let _no_db = EnvReset::set("TOONSTUDIO_RUST_DB_PATH", None);

    let (st, _) = state_with(|r| {
        if r.url == "https://api.meshy.ai/openapi/v2/text-to-3d" {
            Ok(OutboundResponse {
                status: 202,
                headers: vec![],
                body: Bytes::from(json!({ "id": "meshy-tier-ok", "status": "PENDING" }).to_string()),
            })
        } else {
            Err(OutboundError::Network)
        }
    });

    for (idx, bad_tier) in [
        json!(""),
        json!("   "),
        json!("a".repeat(200)),
        json!("한".repeat(60)),
        json!(123),
        json!(true),
        json!(["latest"]),
    ]
    .into_iter()
    .enumerate()
    {
        let r = req(
            HttpMethod::Post,
            "/api/studio-ai/3d/jobs",
            vec![
                ("idempotency-key", &format!("high3-bad-{idx}")),
                ("x-studio-3d-provider-key", "meshy:valid_user_key_123456"),
            ],
            Some(json!({
                "mode": "text-to-3d",
                "prompt": "ceramic vase",
                "options": { "provider": "meshy-3d", "tier": bad_tier }
            })),
        );
        let err = handle(&st, &st.studio_ai_ledger, &r, &ctx(Some("u1")))
            .err()
            .expect("invalid options.tier must return 400");
        assert_eq!(err.status, 400);
    }
    {
        let g = st.studio_ai_ledger.lock().unwrap();
        assert!(g.valid());
        assert!(g.three_d_jobs.jobs.is_empty());
    }

    let ok_req = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![
            ("idempotency-key", "high3-trimmed-ok"),
            ("x-studio-3d-provider-key", "meshy:valid_user_key_123456"),
        ],
        Some(json!({
            "mode": "text-to-3d",
            "prompt": "ceramic vase",
            "options": { "provider": "meshy-3d", "tier": "  latest  " }
        })),
    );
    let ok_res = handle(&st, &st.studio_ai_ledger, &ok_req, &ctx(Some("u1")))
        .unwrap()
        .unwrap();
    assert_eq!(ok_res.status, 202);
    assert_eq!(body_json(&ok_res)["request"]["tier"], "latest");
    assert_eq!(body_json(&ok_res)["request"]["model"], "latest");
    assert!(st.studio_ai_ledger.lock().unwrap().valid());
}

#[test]
fn high4_per_job_rev_id_isolation_and_eviction_safety() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let _no_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", None);
    let _no_db = EnvReset::set("TOONSTUDIO_RUST_DB_PATH", None);

    let glb = make_valid_glb();
    let glb_c = glb.clone();
    let counter = Arc::new(Mutex::new(0_u64));
    let counter_c = counter.clone();
    let (st, _) = state_with(move |r| {
        if r.url == "https://api.meshy.ai/openapi/v2/text-to-3d" && r.method == "POST" {
            let mut n = counter_c.lock().unwrap();
            *n += 1;
            Ok(OutboundResponse {
                status: 202,
                headers: vec![],
                body: Bytes::from(json!({ "id": format!("meshy-h4-{n}"), "status": "PENDING" }).to_string()),
            })
        } else if let Some(tid) = r.url.strip_prefix("https://api.meshy.ai/openapi/v2/tasks/") {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(
                    json!({
                        "id": tid,
                        "status": "SUCCEEDED",
                        "progress": 100,
                        "output": { "model_urls": { "glb": "https://assets.meshy.ai/shared.glb" } }
                    })
                    .to_string(),
                ),
            })
        } else if r.url == "https://assets.meshy.ai/shared.glb" {
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Type".into(), "model/gltf-binary".into())],
                body: Bytes::from(glb_c.clone()),
            })
        } else {
            Err(OutboundError::Network)
        }
    });

    let run_user = |uid: &str, idem: &str| -> (String, String) {
        let create = handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Post,
                "/api/studio-ai/3d/jobs",
                vec![
                    ("idempotency-key", idem),
                    ("x-studio-3d-provider-key", "meshy:valid_user_key_123456"),
                ],
                Some(json!({
                    "mode": "text-to-3d",
                    "prompt": "identical tea cup",
                    "options": { "provider": "meshy-3d" }
                })),
            ),
            &ctx(Some(uid)),
        )
        .unwrap()
        .unwrap();
        assert_eq!(create.status, 202);
        let jid = body_json(&create)["id"].as_str().unwrap().to_string();
        let adv = handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/studio-ai/3d/jobs/{jid}/advance"),
                vec![("x-studio-3d-provider-key", "meshy:valid_user_key_123456")],
                None,
            ),
            &ctx(Some(uid)),
        )
        .unwrap()
        .unwrap();
        assert_eq!(adv.status, 200);
        let rev_id = body_json(&adv)["artifactRevision"]["id"].as_str().unwrap().to_string();
        (jid, rev_id)
    };

    let (job_a, rev_a) = run_user("user-a", "idem-h4-a");
    let (job_b, rev_b) = run_user("user-b", "idem-h4-b");
    assert_ne!(rev_a, rev_b, "identical GLB bytes must produce distinct per-job rev_ids");

    for (uid, rev) in [("user-a", &rev_a), ("user-b", &rev_b)] {
        let dl = handle(
            &st,
            &st.studio_ai_ledger,
            &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{rev}"), vec![], None),
            &ctx(Some(uid)),
        )
        .unwrap()
        .unwrap();
        assert_eq!(dl.status, 200);
        assert_eq!(body_bytes(&dl), glb);
    }
    for (uid, rev) in [("user-a", &rev_b), ("user-b", &rev_a)] {
        let err = handle(
            &st,
            &st.studio_ai_ledger,
            &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{rev}"), vec![], None),
            &ctx(Some(uid)),
        )
        .err()
        .unwrap();
        assert_eq!(err.status, 403);
    }

    // Evicting User A's job must NOT delete User B's artifact_refs entry (including legacy collision guard)
    {
        let mut g = st.studio_ai_ledger.lock().unwrap();
        let store = &mut g.three_d_jobs;
        for i in 0..(MAX_3D_JOBS - store.jobs.len()) {
            let id = format!("3djob_pad_{i:04}");
            store.jobs.insert(id.clone(), synthetic_job(&id, "pad-user", "failed", u64::MAX));
            store.order.push_back(id);
        }
        assert!(store.evict_oldest_terminal_if_full());
        assert!(!store.jobs.contains_key(&job_a));
        assert!(!store.artifact_refs.contains_key(&rev_a));
        assert!(store.jobs.contains_key(&job_b));
        assert!(store.artifact_refs.contains_key(&rev_b));

        let mut colliding = synthetic_job("3djob_legacy_collision", "legacy-user", "ready", u64::MAX);
        let mut fake_rev = store.artifact_refs.get(&rev_b).unwrap().revision.clone();
        fake_rev.source_job_id = colliding.id.clone();
        colliding.artifact_revision = Some(fake_rev);
        store.jobs.insert(colliding.id.clone(), colliding.clone());
        store.order.push_front(colliding.id);
        assert!(store.evict_oldest_terminal_if_full());
        assert!(store.artifact_refs.contains_key(&rev_b));
        assert!(g.valid());
    }

    let dl_b_after = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Get, &format!("/api/studio-ai/3d/artifacts/{rev_b}"), vec![], None),
        &ctx(Some("user-b")),
    )
    .unwrap()
    .unwrap();
    assert_eq!(dl_b_after.status, 200);
    assert_eq!(body_bytes(&dl_b_after), glb);
}

#[test]
fn medium1_deadline_expiration_frees_concurrency_clears_sealed_and_projects_reads() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let _no_dir = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", None);
    let _no_db = EnvReset::set("TOONSTUDIO_RUST_DB_PATH", None);
    let _max_c = EnvReset::set("STUDIO_3D_MAX_CONCURRENT_JOBS", Some("1"));

    let (st, mock) = state_with(|r| {
        if r.url == "https://api.meshy.ai/openapi/v2/text-to-3d" && r.method == "POST" {
            Ok(OutboundResponse {
                status: 202,
                headers: vec![],
                body: Bytes::from(json!({ "id": "meshy-m1-new", "status": "PENDING" }).to_string()),
            })
        } else {
            Err(OutboundError::Network)
        }
    });

    let past_deadline = unix_timestamp_ms().saturating_sub(5_000);
    let overdue_id = "3djob_overdue_uploading_1";
    {
        let mut g = st.studio_ai_ledger.lock().unwrap();
        g.three_d_jobs
            .jobs
            .insert(overdue_id.into(), synthetic_job(overdue_id, "u1", "uploading", past_deadline));
        g.three_d_jobs.order.push_back(overdue_id.into());
        g.three_d_jobs
            .sealed_identities
            .insert(overdue_id.into(), "sealed-ciphertext-placeholder".into());
    }

    // Read endpoints immediately project expiration before any write occurs
    let get_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Get, &format!("/api/studio-ai/3d/jobs/{overdue_id}"), vec![], None),
        &ctx(Some("u1")),
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&get_res)["state"], "expired");
    assert_eq!(body_json(&get_res)["terminalReason"], "deadline-exceeded");

    let list_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(HttpMethod::Get, "/api/studio-ai/3d/jobs", vec![], None),
        &ctx(Some("u1")),
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&list_res)[0]["state"], "expired");
    assert_eq!(body_json(&list_res)[0]["terminalReason"], "deadline-exceeded");

    // Creating a new job with max_concurrent=1 expires the overdue job first and succeeds
    let create_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/3d/jobs",
            vec![
                ("idempotency-key", "m1-new-job"),
                ("x-studio-3d-provider-key", "meshy:valid_user_key_123456"),
            ],
            Some(json!({
                "mode": "text-to-3d",
                "prompt": "paper lantern",
                "options": { "provider": "meshy-3d" }
            })),
        ),
        &ctx(Some("u1")),
    )
    .unwrap()
    .unwrap();
    assert_eq!(create_res.status, 202);
    {
        let g = st.studio_ai_ledger.lock().unwrap();
        let expired = g.three_d_jobs.jobs.get(overdue_id).unwrap();
        assert_eq!(expired.state, "expired");
        assert_eq!(expired.terminal_reason.as_deref(), Some("deadline-exceeded"));
        assert_eq!(expired.generation, 2);
        assert!(!g.three_d_jobs.sealed_identities.contains_key(overdue_id));
        assert!(g.valid());
    }

    // Advance & cancel on overdue jobs expire them without contacting external provider
    let calls_before = mock.calls.lock().unwrap().len();
    let (adv_id, can_id) = ("3djob_overdue_advance_1", "3djob_overdue_cancel_1");
    {
        let mut g = st.studio_ai_ledger.lock().unwrap();
        for id in [adv_id, can_id] {
            g.three_d_jobs
                .jobs
                .insert(id.into(), synthetic_job(id, "u2", "generating-geometry", past_deadline));
            g.three_d_jobs.order.push_back(id.into());
            g.three_d_jobs
                .sealed_identities
                .insert(id.into(), "sealed-placeholder".into());
        }
    }
    for (id, action) in [(adv_id, "advance"), (can_id, "cancel")] {
        let res = handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/studio-ai/3d/jobs/{id}/{action}"),
                vec![("x-studio-3d-provider-key", "meshy:valid_user_key_123456")],
                None,
            ),
            &ctx(Some("u2")),
        )
        .unwrap()
        .unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(body_json(&res)["state"], "expired");
        assert_eq!(body_json(&res)["terminalReason"], "deadline-exceeded");
    }
    assert_eq!(mock.calls.lock().unwrap().len(), calls_before);

    let mut g = st.studio_ai_ledger.lock().unwrap();
    assert!(!g.three_d_jobs.sealed_identities.contains_key(adv_id));
    assert!(!g.three_d_jobs.sealed_identities.contains_key(can_id));
    assert!(!expire_overdue_jobs(&mut g.three_d_jobs, unix_timestamp_ms()));
    assert!(g.valid());
}

#[test]
fn medium2_duplicate_and_empty_byok_headers_never_hit_public_cache() {
    let (st, _) = state_with(|_| Err(OutboundError::Network));

    let cases = [
        (
            "/api/studio-ai/3d/status",
            vec![
                ("x-studio-3d-provider-key", "meshy:first_key_12345"),
                ("x-studio-3d-provider-key", "meshy:second_key_67890"),
            ],
            "X-Studio-3D-Provider-Key",
            true,
        ),
        (
            "/api/studio-ai/3d/status",
            vec![("x-studio-3d-provider-key", "")],
            "x-studio-3d-provider-key",
            true,
        ),
        (
            "/api/studio-ai/motion/capabilities",
            vec![("x-motion-api-key", "")],
            "X-Motion-Api-Key",
            false,
        ),
        (
            "/api/studio-ai/motion/capabilities",
            vec![("x-motion-api-key", "pv_key_1"), ("x-motion-api-key", "pv_key_2")],
            "x-motion-api-key",
            false,
        ),
    ];

    for (path, headers, probe_header, check_configured_false) in cases {
        let r = req(HttpMethod::Get, path, headers, None);
        assert!(r.has_header(probe_header));
        assert!(!matches_public_stateless_route(&r));
        assert!(handle_public_stateless(&r).is_none());
        let res = handle(&st, &st.studio_ai_ledger, &r, &ctx(None)).unwrap().unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(hdr(&res, "cache-control"), Some("private, no-store, max-age=0"));
        if check_configured_false {
            assert_eq!(body_json(&res)["configured"], false);
        }
    }
}

#[test]
fn low1_non_standard_port_rejected_and_cross_origin_redirect_strips_multi_provider_keys() {
    let port_err = assert_safe_provider_url(
        "https://api.meshy.ai:8443/model.glb",
        None,
        "Meshy artifact URL",
        "invalid-response",
    )
    .expect_err("custom port must be rejected");
    assert_eq!(port_err.code, "invalid-response");
    assert!(assert_safe_provider_url(
        "https://api.meshy.ai/model.glb",
        None,
        "Meshy artifact URL",
        "invalid-response",
    )
    .is_ok());
    assert!(assert_safe_provider_url(
        "https://api.meshy.ai:443/model.glb",
        None,
        "Meshy artifact URL",
        "invalid-response",
    )
    .is_ok());

    let (st, mock) = state_with(|r| {
        if r.url == "https://api.origin-a.example/v1/model" {
            Ok(OutboundResponse {
                status: 302,
                headers: vec![("Location".into(), "https://cdn.origin-b.example/model.glb".into())],
                body: Bytes::new(),
            })
        } else if r.url == "https://api.origin-a.example/v1/bad-port" {
            Ok(OutboundResponse {
                status: 302,
                headers: vec![("Location".into(), "https://cdn.origin-b.example:8443/model.glb".into())],
                body: Bytes::new(),
            })
        } else if r.url == "https://cdn.origin-b.example/model.glb" {
            Ok(OutboundResponse { status: 200, headers: vec![], body: Bytes::from_static(b"ok") })
        } else {
            Err(OutboundError::Network)
        }
    });

    let res = execute_with_redirects(
        &st,
        "GET",
        "https://api.origin-a.example/v1/model",
        vec![
            ("Authorization".into(), "Bearer secret-token".into()),
            ("x-api-key".into(), "varco-studio-secret".into()),
            ("OPENAPI_KEY".into(), "varco-nc-secret".into()),
            ("Accept".into(), "application/octet-stream".into()),
        ],
        None,
        3,
        None,
        true,
        1024,
        "3D redirect test",
    )
    .expect("cross-origin redirect must succeed after stripping credentials");
    assert_eq!(res.status, 200);

    let calls = mock.calls.lock().unwrap();
    assert_eq!(calls.len(), 2);
    let redirected_headers = &calls[1].headers;
    for forbidden in ["authorization", "x-api-key", "openapi_key"] {
        assert!(
            !redirected_headers
                .iter()
                .any(|(k, _)| k.eq_ignore_ascii_case(forbidden)),
            "cross-origin redirect must strip {forbidden}"
        );
    }
    assert!(redirected_headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("accept") && v == "application/octet-stream"));
    drop(calls);

    let redir_port_err = execute_with_redirects(
        &st,
        "GET",
        "https://api.origin-a.example/v1/bad-port",
        vec![],
        None,
        3,
        None,
        true,
        1024,
        "3D redirect port test",
    )
    .expect_err("redirect to non-standard port must be rejected");
    assert_eq!(redir_port_err.code, "invalid-response");
}

#[test]
fn low2_verify_attestation_fields_fails_closed_on_injected_verified_job_or_transport() {
    let (st, _) = state_with(|_| Err(OutboundError::Network));
    let h64 = "a".repeat(64);
    let attest_res = handle(
        &st,
        &st.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            "/api/studio-ai/3d/rights-bom/attest",
            vec![],
            Some(json!({
                "assetId": "local-chair-1",
                "providerId": "local-parametric",
                "licenseTier": "paid-api-commercial",
                "sourceArtworkSha256": h64,
                "outputGlbSha256": h64,
                "no3dAiTrainingClause": true
            })),
        ),
        &ctx(Some("u1")),
    )
    .unwrap()
    .unwrap();
    assert_eq!(attest_res.status, 200);
    let base_att = body_json(&attest_res);
    let secret = st.config.auth_session_secret.trim();
    assert!(verify_attestation_fields(base_att.as_object().unwrap(), secret));

    for (field, val) in [
        ("verifiedJobId", json!("")),
        ("verifiedJobId", json!("   ")),
        ("verifiedJobId", json!(123)),
        ("verifiedJobId", Value::Null),
        ("verifiedTransport", json!("")),
        ("verifiedTransport", json!(42)),
        ("verifiedTransport", json!(true)),
        ("verifiedTransport", Value::Null),
    ] {
        let mut tampered = base_att.clone();
        tampered.as_object_mut().unwrap().insert(field.to_string(), val.clone());
        assert!(
            !verify_attestation_fields(tampered.as_object().unwrap(), secret),
            "verify_attestation_fields must reject {field}={val}"
        );
        let http_ver = handle(
            &st,
            &st.studio_ai_ledger,
            &req(HttpMethod::Post, "/api/studio-ai/3d/rights-bom/verify", vec![], Some(tampered)),
            &ctx(Some("u1")),
        )
        .unwrap()
        .unwrap();
        assert_eq!(http_ver.status, 200);
        assert_eq!(body_json(&http_ver)["valid"], false);
    }
}
