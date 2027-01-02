//! 62/62 전 도메인 인벤토리 권위 · 단독 모드 capabilities `available` 승격 ·
//! `education-lti` 9개 라우트(OpenSSL RSA-2048 교차검증 RS256/딥링킹/AGS/계정탈취방어/WAL) ·
//! `1c06384fd1` 마켓플레이스 394 스타터·`toonstudio-standard`·`commerce.resourceId` 통합 검증.

#![forbid(unsafe_code)]


use bytes::Bytes;
use crate::common::{base_config, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::{BTreeSet, VecDeque};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use toonstudio_core_api::crypto::{random_bytes, random_uuid_v4};
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
};
use toonstudio_core_api::routes::health::{MIGRATED_RUST_MODULES, REMAINING_NEST_MODULES};
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module_with_mode;
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

type CapturedReq = (String, String, Vec<(String, String)>, Vec<u8>);

struct EnvRestore(Vec<(String, Option<String>)>);
impl EnvRestore {
    fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        Self(
            pairs
                .iter()
                .map(|(k, v)| {
                    let prev = std::env::var(k).ok();
                    match v {
                        Some(val) => std::env::set_var(k, val),
                        None => std::env::remove_var(k),
                    }
                    ((*k).to_string(), prev)
                })
                .collect(),
        )
    }
}
impl Drop for EnvRestore {
    fn drop(&mut self) {
        for (k, prev) in self.0.drain(..) {
            match prev {
                Some(val) => std::env::set_var(&k, val),
                None => std::env::remove_var(&k),
            }
        }
    }
}

struct RecordingOutbound {
    responses: Mutex<VecDeque<Result<OutboundResponse, OutboundError>>>,
    requests: Mutex<Vec<CapturedReq>>,
}
impl RecordingOutbound {
    fn new(items: Vec<Result<OutboundResponse, OutboundError>>) -> Arc<Self> {
        Arc::new(Self { responses: Mutex::new(items.into()), requests: Mutex::new(Vec::new()) })
    }
    fn captured(&self) -> Vec<CapturedReq> {
        self.requests.lock().expect("req lock").clone()
    }
}
impl OutboundHttpClient for RecordingOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.requests.lock().expect("req lock").push((
            req.method.clone(),
            req.url.clone(),
            req.headers.clone(),
            req.body.as_ref().map(|b| b.to_vec()).unwrap_or_default(),
        ));
        self.responses.lock().expect("resp lock").pop_front().unwrap_or(Err(OutboundError::Network))
    }
}

fn ok_json(status: u16, value: Value) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), "application/json".into())],
        body: Bytes::from(serde_json::to_vec(&value).expect("json")),
    })
}

fn test_passphrase() -> &'static str {
    static PASS: OnceLock<String> = OnceLock::new();
    PASS.get_or_init(|| toonstudio_core_api::crypto::hex_encode(&random_bytes(16).expect("rand")))
}

fn seed_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    assert!(storage
        .create_user(UserRecord {
            id: id.into(),
            email: email.into(),
            name: Some(format!("{role}-tester")),
            image: None,
            avatar: "#1f4435".into(),
            role: role.into(),
            password_hash: Some(
                toonstudio_core_api::crypto::hash_password(test_passphrase()).expect("hash")
            ),
            email_verified_at: Some("2026-12-01T00:00:00Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2026-12-01T00:00:00Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user"));
}

fn login_cookie(client: &mut KeepAliveClient, email: &str) -> String {
    let hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")];
    let body = json!({ "email": email, "password": test_passphrase() }).to_string();
    let res = client.send("POST", "/api/auth/login", &hdrs, body.as_bytes());
    assert_eq!(res.status, 200, "login failed: {}", res.text());
    res.session_cookie_pair().expect("session cookie")
}

fn csrf_hdrs(cookie: &str) -> [(&'static str, &str); 3] {
    [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", cookie)]
}

fn start_wal_server(
    db_path: &Path,
    seed: &[(&str, &str, &str)],
    outbound: Option<Arc<dyn OutboundHttpClient>>,
) -> (ServerHandle, KeepAliveClient) {
    let storage = Arc::new(RustDbStorage::open_file(db_path).expect("open rust db"));
    for (id, email, role) in seed {
        seed_user(storage.as_ref(), id, email, role);
    }
    let mut state = CoreState::with_storage(base_config(), storage, "rust-db-file-wal");
    if let Some(client) = outbound {
        state = state.with_outbound(client);
    }
    let handle = start_server("127.0.0.1:0", Arc::new(state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (handle, client)
}

fn node_crypto_json(script: &str, arg: &str) -> Value {
    let out = Command::new("node").args(["-e", script, arg]).output().expect("node crypto");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    serde_json::from_slice(&out.stdout).expect("node json")
}

#[test]
fn full_62_module_inventory_and_standalone_capabilities_authority() {
    let out = Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args(["../../scripts/replay-api-contract-diff.mjs", "--inventory"])
        .output()
        .expect("controller inventory");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let routes: Vec<Value> = serde_json::from_slice(&out.stdout).expect("inventory json");
    assert_eq!(MIGRATED_RUST_MODULES.len(), 64);
    assert!(REMAINING_NEST_MODULES.is_empty());

    let lti_rows: Vec<_> = routes.iter().filter(|r| r["module"] == "education-lti").collect();
    let prod_rows: Vec<_> =
        routes.iter().filter(|r| r["module"] == "production-collaboration").collect();
    assert_eq!(lti_rows.len(), 9);
    // Work-scoped worldview read (#4630) is the 66th and episode slices GET is the 67th route.
    // PR #5010 added POST /api/production/slices/:sliceId/transition and
    // GET /api/production/projects/:projectId/locks as the 68th and 69th Nest routes.
    assert_eq!(prod_rows.len(), 69);
    assert_eq!(
        prod_rows.iter().filter(|row| {
            row["method"] == "GET" && row["route"] == "/api/production/works/:workId/worldviews"
        }).count(),
        1,
        "work-scoped worldview GET must appear exactly once in controller inventory"
    );
    assert_eq!(
        prod_rows.iter().filter(|row| {
            row["method"] == "GET"
                && row["route"] == "/api/production/projects/:projectId/episodes/:episodeId/slices"
        }).count(),
        1,
        "episode slices GET must appear exactly once in controller inventory"
    );
    for (module, rows) in [("education-lti", lti_rows), ("production-collaboration", prod_rows)] {
        for row in rows {
            let path = row["route"].as_str().expect("route").to_ascii_lowercase();
            assert_eq!(identify_remaining_module_with_mode(&path, true), None, "standalone {path}");
            assert_eq!(
                identify_remaining_module_with_mode(&path, false),
                Some(module),
                "hybrid {path}"
            );
        }
    }

    let dir = std::env::temp_dir().join(format!("toon-p12-caps-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let (handle, mut c) = start_wal_server(&dir.join("caps.rdb"), &[], None);
    // Exercise actual standalone HTTP dispatch, not only the prefix authority table.
    let worldview = c.send("GET", "/api/production/works/work-target/worldviews", &[], &[]);
    assert_eq!(worldview.status, 403);
    assert_eq!(worldview.header("cache-control"), Some("private, no-store, max-age=0"));
    assert_eq!(worldview.header("x-toonstudio-proxy"), None);
    let slices_unauth = c.send("GET", "/api/production/projects/proj-target/episodes/ep-1/slices", &[], &[]);
    assert_eq!(slices_unauth.status, 403);
    assert_eq!(slices_unauth.header("cache-control"), Some("private, no-store, max-age=0"));
    assert_eq!(slices_unauth.header("x-toonstudio-proxy"), None);
    let caps = c.send("GET", "/api/health/capabilities", &[], &[]);
    assert_eq!(caps.status, 200, "{}", caps.text());
    let cj = caps.json();
    assert_eq!(cj["status"], json!("available"));
    assert!(cj["incidentId"].is_null());
    assert!(cj["retryAfterSeconds"].is_null());
    assert_eq!(cj["capabilities"]["realtimeCollaboration"], json!("available"));
    assert_eq!(cj["capabilities"]["publishing"], json!("available"));
    let ledger = c.send("GET", "/api/health/migration-ledger", &[], &[]).json();
    assert_eq!(ledger["migratedCount"], json!(64));
    assert_eq!(ledger["remainingCount"], json!(0));
    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn education_lti_rs256_launch_deep_linking_ags_and_anti_takeover_over_wal() {
    let _guard = crate::common::lock_process_env();
    let keys = node_crypto_json(
        r#"
          const c = require('node:crypto');
          const gen = (kid) => {
            const { publicKey, privateKey } = c.generateKeyPairSync('rsa', { modulusLength: 2048 });
            const jwk = Object.assign({ kid, use: 'sig', alg: 'RS256' }, publicKey.export({ format: 'jwk' }));
            const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
            return { jwk, pem, b64: Buffer.from(pem, 'utf8').toString('base64') };
          };
          console.log(JSON.stringify({ tool: gen('tool-k1'), platform: gen('plat-k1') }));
        "#,
        "",
    );
    let tool_b64 = keys["tool"]["b64"].as_str().expect("tool b64");
    let plat_pem = keys["platform"]["pem"].as_str().expect("plat pem");
    let plat_jwk = keys["platform"]["jwk"].clone();
    let _env = EnvRestore::set(&[
        ("LTI_TOOL_PRIVATE_KEY", Some(tool_b64)),
        ("LTI_TOOL_KEY_ID", Some("tool-k1")),
        ("LTI_TOOL_BASE_URL", Some("https://api.toonstudio.cloud")),
        ("WEB_PUBLIC_URL", Some("https://www.toonstudio.cloud")),
        ("AUTH_STATE_SECRET", Some("phase12-lti-state-secret-key-32bytes-minimum")),
    ]);

    let dir = std::env::temp_dir().join(format!("toon-p12-lti-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("lti.rdb");
    let (platform_id, inst_id);

    {
        let outbound = RecordingOutbound::new(vec![
            ok_json(200, json!({ "keys": [plat_jwk.clone()] })),
            ok_json(200, json!({ "access_token": "ags-tok-123", "token_type": "Bearer" })),
            ok_json(200, json!({ "scoreMaximum": 100 })),
            ok_json(200, json!({ "id": "score-ok-1" })),
        ]);
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("u-teacher-1", "lti-teacher@toonstudio.test", "user"),
                ("u-victim-1", "victim-owner@toonstudio.test", "user"),
            ],
            Some(outbound.clone()),
        );

        let jwks = c.send("GET", "/api/education/lti/jwks", &[], &[]);
        assert_eq!(jwks.status, 200, "{}", jwks.text());
        assert_eq!(jwks.header("cache-control"), Some("public, max-age=3600"));
        let tool_jwk = jwks.json()["keys"][0].clone();
        assert_eq!(tool_jwk["kid"], json!("tool-k1"));
        assert_eq!(tool_jwk["alg"], json!("RS256"));

        let t_cookie = login_cookie(&mut c, "lti-teacher@toonstudio.test");
        let t_hdrs = csrf_hdrs(&t_cookie);
        let inst = c.send(
            "POST",
            "/api/education/institutions",
            &t_hdrs,
            json!({ "name": "툰스튜디오 LTI 대학", "kind": "university" }).to_string().as_bytes(),
        );
        assert_eq!(inst.status, 201, "{}", inst.text());
        inst_id = inst.json()["institution"]["id"].as_str().expect("inst id").to_string();

        let ssrf = c.send(
            "POST",
            &format!("/api/education/institutions/{inst_id}/lti-platforms"),
            &t_hdrs,
            json!({
                "name": "Bad LMS", "issuer": "http://127.0.0.1:8080", "clientId": "cid-bad",
                "deploymentId": "dep-1", "authLoginUrl": "https://lms.example.edu/auth",
                "authTokenUrl": "https://lms.example.edu/token", "keySetUrl": "https://127.0.0.1/jwks"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(ssrf.status, 400, "{}", ssrf.text());

        let plat_body = json!({
            "name": "Canvas LMS", "issuer": "https://lms.example.edu", "clientId": "cid-toonstudio",
            "deploymentId": "dep-2026", "authLoginUrl": "https://lms.example.edu/api/lti/authorize",
            "authTokenUrl": "https://lms.example.edu/login/oauth2/token",
            "keySetUrl": "https://lms.example.edu/api/lti/security/jwks"
        })
        .to_string();
        let reg = c.send(
            "POST",
            &format!("/api/education/institutions/{inst_id}/lti-platforms"),
            &t_hdrs,
            plat_body.as_bytes(),
        );
        assert_eq!(reg.status, 201, "{}", reg.text());
        platform_id = reg.json()["platform"]["id"].as_str().expect("platform id").to_string();
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/education/institutions/{inst_id}/lti-platforms"),
                &t_hdrs,
                plat_body.as_bytes(),
            )
            .status,
            409
        );

        let sign_jwt = |claims: Value| -> String {
            let arg = json!({ "pem": plat_pem, "claims": claims }).to_string();
            let script = r#"
              const c = require('node:crypto');
              const { pem, claims } = JSON.parse(process.argv[1]);
              const b64u = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
              const input = b64u({ alg: 'RS256', typ: 'JWT', kid: 'plat-k1' }) + '.' + b64u(claims);
              const sig = c.createSign('RSA-SHA256').update(input).sign(pem).toString('base64url');
              console.log(JSON.stringify({ jwt: input + '.' + sig }));
            "#;
            node_crypto_json(script, &arg)["jwt"].as_str().expect("jwt").to_string()
        };

        let extract_login_params = |c: &mut KeepAliveClient| -> (String, String) {
            let login = c.send(
                "GET",
                &format!("/api/education/lti/platforms/{platform_id}/login?iss=https://lms.example.edu&login_hint=lh-1&target_link_uri=https://api.toonstudio.cloud/api/education/lti/launch"),
                &[],
                &[],
            );
            assert_eq!(login.status, 302, "{}", login.text());
            let parsed = url::Url::parse(login.header("location").expect("loc")).expect("url");
            let state = parsed.query_pairs().find(|(k, _)| k == "state").map(|(_, v)| v.into_owned()).expect("state");
            let nonce = parsed.query_pairs().find(|(k, _)| k == "nonce").map(|(_, v)| v.into_owned()).expect("nonce");
            (state, nonce)
        };

        // 1) Anti-account-takeover: 비소유자 기존 이메일 탈취 차단
        let (st_take, nonce_take) = extract_login_params(&mut c);
        let now_s = toonstudio_core_api::crypto::unix_timestamp_ms() / 1000;
        let takeover_jwt = sign_jwt(json!({
            "iss": "https://lms.example.edu", "aud": "cid-toonstudio", "sub": "lms-evil-sub",
            "email": "victim-owner@toonstudio.test", "name": "Spoofer",
            "exp": now_s + 300, "iat": now_s, "nonce": nonce_take,
            "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
            "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
            "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "dep-2026",
            "https://purl.imsglobal.org/spec/lti/claim/resource_link": { "id": "rl-1", "title": "1주차" },
            "https://purl.imsglobal.org/spec/lti/claim/context": { "id": "ctx-1", "title": "웹툰 실습" },
            "https://purl.imsglobal.org/spec/lti/claim/roles": ["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"]
        }));
        let blocked_launch = c.send(
            "POST",
            "/api/education/lti/launch",
            &[("Content-Type", "application/x-www-form-urlencoded")],
            format!("id_token={takeover_jwt}&state={st_take}").as_bytes(),
        );
        assert_eq!(blocked_launch.status, 302);
        assert!(blocked_launch.header("location").unwrap_or("").contains("lti=failed"));

        // 2) Deep Linking 런치 + OpenSSL RS256 교차 검증
        let (st_dl, nonce_dl) = extract_login_params(&mut c);
        let dl_jwt = sign_jwt(json!({
            "iss": "https://lms.example.edu", "aud": "cid-toonstudio", "sub": "lms-inst-1",
            "email": "lti-teacher@toonstudio.test", "name": "교수님",
            "exp": now_s + 300, "iat": now_s, "nonce": nonce_dl,
            "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
            "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest",
            "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "dep-2026",
            "https://purl.imsglobal.org/spec/lti/claim/context": { "id": "ctx-dl-1", "title": "스토리보드 반" },
            "https://purl.imsglobal.org/spec/lti/claim/roles": ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
            "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": {
                "deep_link_return_url": "https://lms.example.edu/dl/return",
                "accept_types": ["ltiResourceLink"], "data": "opaque-dl-token"
            }
        }));
        let dl_launch = c.send(
            "POST",
            "/api/education/lti/launch",
            &[("Content-Type", "application/x-www-form-urlencoded")],
            format!("id_token={dl_jwt}&state={st_dl}").as_bytes(),
        );
        assert_eq!(dl_launch.status, 302, "{}", dl_launch.text());
        let dl_loc = dl_launch.header("location").expect("dl loc").to_string();
        let dl_cookie = dl_launch.session_cookie_pair().expect("lti session cookie");
        let launch_id = url::Url::parse(&dl_loc)
            .expect("url")
            .query_pairs()
            .find(|(k, _)| k == "launch")
            .map(|(_, v)| v.into_owned())
            .expect("launch id");

        let dl_info = c.send(
            "GET",
            &format!("/api/education/lti/launches/{launch_id}/deep-linking"),
            &[("Cookie", &dl_cookie)],
            &[],
        );
        assert_eq!(dl_info.status, 200, "{}", dl_info.text());
        assert_eq!(dl_info.json()["launch"]["returnUrl"], json!("https://lms.example.edu/dl/return"));

        let dl_item_url = format!("https://api.toonstudio.cloud/api/education/lti/platforms/{platform_id}/login?assignment=assign-1");
        let dl_resp = c.send(
            "POST",
            &format!("/api/education/lti/launches/{launch_id}/deep-linking/response"),
            &csrf_hdrs(&dl_cookie),
            json!({ "contentItems": [{ "type": "ltiResourceLink", "title": "1화 콘티 과제", "url": dl_item_url }] })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(dl_resp.status, 201, "{}", dl_resp.text());
        let signed_dl_jwt = dl_resp.json()["jwt"].as_str().expect("signed jwt").to_string();
        let verified = node_crypto_json(
            r#"
              const c = require('node:crypto');
              const { jwk, jwt } = JSON.parse(process.argv[1]);
              const [h, p, s] = jwt.split('.');
              const key = c.createPublicKey({ key: jwk, format: 'jwk' });
              console.log(JSON.stringify({ ok: c.createVerify('RSA-SHA256').update(h + '.' + p).verify(key, Buffer.from(s, 'base64url')) }));
            "#,
            &json!({ "jwk": tool_jwk, "jwt": signed_dl_jwt }).to_string(),
        );
        assert_eq!(verified["ok"], json!(true));

        // 3) 강사 ResourceLink 런치(과제·AGS lineitem 연결) -> 학생 ResourceLink 런치 -> 제출 -> 채점 -> AGS 전송
        let (st_t_rl, nonce_t_rl) = extract_login_params(&mut c);
        let lineitem_url = "https://lms.example.edu/api/lti/courses/10/line_items/77";
        let teacher_rl_jwt = sign_jwt(json!({
            "iss": "https://lms.example.edu", "aud": "cid-toonstudio", "sub": "lms-inst-1",
            "email": "lti-teacher@toonstudio.test", "name": "교수님",
            "exp": now_s + 300, "iat": now_s, "nonce": nonce_t_rl,
            "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
            "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
            "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "dep-2026",
            "https://purl.imsglobal.org/spec/lti/claim/resource_link": { "id": "rl-assign-1", "title": "1화 과제" },
            "https://purl.imsglobal.org/spec/lti/claim/context": { "id": "ctx-dl-1", "title": "스토리보드 반" },
            "https://purl.imsglobal.org/spec/lti/claim/roles": ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
            "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
                "lineitem": lineitem_url,
                "scope": ["https://purl.imsglobal.org/spec/lti-ags/scope/score"]
            }
        }));
        let t_rl_launch = c.send(
            "POST",
            "/api/education/lti/launch",
            &[("Content-Type", "application/x-www-form-urlencoded")],
            format!("id_token={teacher_rl_jwt}&state={st_t_rl}").as_bytes(),
        );
        assert_eq!(t_rl_launch.status, 302, "{}", t_rl_launch.text());
        assert!(t_rl_launch.session_cookie_pair().is_some(), "teacher rl launch: {:?}", t_rl_launch.header("location"));

        let (st_stu, nonce_stu) = extract_login_params(&mut c);
        let stu_jwt = sign_jwt(json!({
            "iss": "https://lms.example.edu", "aud": "cid-toonstudio", "sub": "lms-stu-9",
            "email": "fresh-lti-student@toonstudio.test", "name": "신규학생",
            "exp": now_s + 300, "iat": now_s, "nonce": nonce_stu,
            "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
            "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
            "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "dep-2026",
            "https://purl.imsglobal.org/spec/lti/claim/resource_link": { "id": "rl-assign-1", "title": "1화 과제" },
            "https://purl.imsglobal.org/spec/lti/claim/context": { "id": "ctx-dl-1", "title": "스토리보드 반" },
            "https://purl.imsglobal.org/spec/lti/claim/roles": ["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"],
            "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
                "lineitem": lineitem_url,
                "scope": ["https://purl.imsglobal.org/spec/lti-ags/scope/score"]
            }
        }));
        let stu_launch = c.send(
            "POST",
            "/api/education/lti/launch",
            &[("Content-Type", "application/x-www-form-urlencoded")],
            format!("id_token={stu_jwt}&state={st_stu}").as_bytes(),
        );
        assert_eq!(stu_launch.status, 302, "{}", stu_launch.text());
        let stu_cookie = stu_launch
            .session_cookie_pair()
            .unwrap_or_else(|| panic!("student cookie missing: {:?}", stu_launch.header("location")));
        let class_id = url::Url::parse(stu_launch.header("location").expect("loc"))
            .expect("url")
            .query_pairs()
            .find(|(k, _)| k == "classId")
            .map(|(_, v)| v.into_owned())
            .expect("classId");

        let assigns = c.send(
            "GET",
            &format!("/api/education/classes/{class_id}/assignments"),
            &[("Cookie", &t_cookie)],
            &[],
        );
        assert_eq!(assigns.status, 200, "{}", assigns.text());
        let assign_id = assigns.json()["items"][0]["id"].as_str().expect("linked assign id").to_string();

        let sub_res = c.send(
            "POST",
            &format!("/api/education/assignments/{assign_id}/submissions"),
            &csrf_hdrs(&stu_cookie),
            json!({ "contentRef": "https://portfolio.toonstudio.test/lti-week1" }).to_string().as_bytes(),
        );
        assert_eq!(sub_res.status, 200, "{}", sub_res.text());
        let sub_id = sub_res.json()["submission"]["id"].as_str().expect("sub id").to_string();

        let grade = c.send(
            "POST",
            &format!("/api/education/submissions/{sub_id}/grades"),
            &t_hdrs,
            json!({
                "scores": {
                    "direction-composition": 5, "perspective-anatomy": 5,
                    "lineart-pressure": 5, "balloon-readability": 4, "finish-polish": 4
                },
                "feedback": "구도와 연출이 탄탄합니다"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(grade.status, 200, "{}", grade.text());

        let ags = c.send("POST", &format!("/api/education/submissions/{sub_id}/lti-score"), &t_hdrs, b"{}");
        assert_eq!(ags.status, 201, "{}", ags.text());
        assert!(outbound.captured().iter().any(|(m, u, _, _)| m == "POST" && u == lineitem_url));

        drop(c);
        handle.shutdown();
    }

    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let t_cookie2 = login_cookie(&mut c2, "lti-teacher@toonstudio.test");
    let list_after = c2.send(
        "GET",
        &format!("/api/education/institutions/{inst_id}/lti-platforms"),
        &[("Cookie", &t_cookie2)],
        &[],
    );
    assert_eq!(list_after.status, 200, "{}", list_after.text());
    let plats = list_after.json()["platforms"].as_array().cloned().unwrap_or_default();
    assert!(plats.iter().any(|p| p["id"] == json!(platform_id)));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn marketplace_394_starters_toonstudio_standard_and_commerce_resource_id_parity() {
    let dir = std::env::temp_dir().join(format!("toon-p12-mkt-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let (handle, mut c) = start_wal_server(
        &dir.join("mkt.rdb"),
        &[("u-mkt-1", "mkt-creator@toonstudio.test", "user")],
        None,
    );

    let count_all_public = |c: &mut KeepAliveClient| -> (usize, String) {
        let mut cursor: Option<String> = None;
        let mut total = 0usize;
        let mut first_id = String::new();
        loop {
            let path = match &cursor {
                Some(cur) => format!("/api/creator/marketplace/resources?limit=20&cursor={cur}"),
                None => "/api/creator/marketplace/resources?limit=20".to_string(),
            };
            let res = c.send("GET", &path, &[], &[]);
            assert_eq!(res.status, 200, "{}", res.text());
            if cursor.is_none() {
                let cc = res.header("cache-control").unwrap_or("");
                assert!(cc.contains("public") && cc.contains("s-maxage=180"), "{cc}");
            }
            let body = res.json();
            let items = body["items"].as_array().expect("items array");
            if first_id.is_empty() {
                first_id = items[0]["id"].as_str().expect("starter id").to_string();
            }
            total += items.len();
            if body["hasMore"] != json!(true) {
                break;
            }
            cursor = body["nextCursor"].as_str().map(str::to_string);
            if cursor.is_none() {
                break;
            }
        }
        (total, first_id)
    };
    let (total_before, starter_id) = count_all_public(&mut c);
    assert_eq!(total_before, 394);

    let hist_c1 = c.send(
        "GET",
        &format!("/api/creator/marketplace/resources/history/{starter_id}?cursor=1"),
        &[],
        &[],
    );
    assert_eq!(hist_c1.status, 200);
    assert_eq!(hist_c1.json()["items"].as_array().map(Vec::len), Some(0));

    let cookie = login_cookie(&mut c, "mkt-creator@toonstudio.test");
    let hdrs = csrf_hdrs(&cookie);
    let acq = c.send(
        "POST",
        &format!("/api/creator/marketplace/library/acquisitions/{starter_id}"),
        &hdrs,
        b"{}",
    );
    assert!(acq.status == 200 || acq.status == 201, "{}", acq.text());
    let (total_after, _) = count_all_public(&mut c);
    assert_eq!(total_after, 394, "materialized starter must not duplicate public total");

    let bad_manifest = json!({
        "packageId": "relicense-block", "version": "1.0.0", "kind": "brush",
        "title": "불법 재라이선스 브러시", "license": "toonstudio-standard",
        "provenance": { "origin": "permissive", "upstreamLicense": "MIT" },
        "payload": { "kind": "brush", "brushId": "b1", "name": "B1" }
    })
    .to_string();
    assert_eq!(
        c.send("POST", "/api/creator/marketplace/resources", &hdrs, bad_manifest.as_bytes()).status,
        400
    );

    let quote = c.send(
        "GET",
        &format!("/api/commerce/market/{starter_id}/quote"),
        &[("Cookie", &cookie)],
        &[],
    );
    assert_eq!(quote.status, 200, "{}", quote.text());
    assert_eq!(quote.json()["resourceId"], json!(starter_id));

    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn production_episode_slices_get_returns_raw_slices_and_validates_query_over_wal() {
    let dir = std::env::temp_dir().join(format!("toon-slices-get-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let (handle, mut c) = start_wal_server(
        &dir.join("slices.rdb"),
        &[("u-pd-slices", "pd-slices@toonstudio.test", "user")],
        None,
    );

    let cookie = login_cookie(&mut c, "pd-slices@toonstudio.test");
    let hdrs = csrf_hdrs(&cookie);
    let work_res = c.send(
        "POST",
        "/api/creator/works",
        &hdrs,
        json!({ "title": "슬라이스 조회 테스트 작품", "visibility": "private" }).to_string().as_bytes(),
    );
    assert_eq!(work_res.status, 201, "{}", work_res.text());
    let work_id = work_res.json()["work"]["id"].as_str().expect("work id").to_string();
    let project_id = format!("proj_sl_{}", &random_uuid_v4()[..8]);
    let proj_res = c.send(
        "POST",
        "/api/production/projects",
        &hdrs,
        json!({
            "projectId": project_id,
            "workId": work_id,
            "title": "슬라이스 조회 프로젝트",
            "collaborationModel": "studio-production",
            "ownerPartyId": "party-pd-slices",
            "ownerDisplayName": "슬라이스 PD",
            "clientMutationId": random_uuid_v4()
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(proj_res.status, 201, "{}", proj_res.text());

    for stage in ["line", "flat"] {
        let part_res = c.send(
            "POST",
            "/api/production/episodes/ep-1/slices/partition",
            &hdrs,
            json!({
                "projectId": project_id,
                "stageCode": stage,
                "totalCuts": 10,
                "sliceCount": 2,
                "assigneeUserIds": ["u-pd-slices"]
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(part_res.status, 201, "{}", part_res.text());
    }
    let other_ep = c.send(
        "POST",
        "/api/production/episodes/ep-2/slices/partition",
        &hdrs,
        json!({
            "projectId": project_id,
            "stageCode": "line",
            "totalCuts": 5,
            "sliceCount": 1
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(other_ep.status, 201, "{}", other_ep.text());

    let auth_hdr = [("Cookie", cookie.as_str())];
    let all_res = c.send(
        "GET",
        &format!("/api/production/projects/{project_id}/episodes/ep-1/slices"),
        &auth_hdr,
        &[],
    );
    assert_eq!(all_res.status, 200, "{}", all_res.text());
    assert_eq!(all_res.header("cache-control"), Some("private, no-store, max-age=0"));
    assert_eq!(all_res.header("x-toonstudio-proxy"), None);
    let all_json = all_res.json();
    assert_eq!(all_json["projectId"], json!(project_id));
    assert_eq!(all_json["episodeId"], json!("ep-1"));
    let all_slices = all_json["slices"].as_array().expect("slices array");
    assert_eq!(all_slices.len(), 4);
    assert_eq!(all_slices[0]["stageCode"], json!("flat"));
    assert_eq!(all_slices[2]["stageCode"], json!("line"));
    for s in all_slices {
        assert_eq!(s["episodeId"], json!("ep-1"));
        assert!(s.get("cutCount").is_none(), "must return raw slice, not decorated: {s}");
        assert!(s.get("contextCutBefore").is_none());
        assert!(s.get("contextCutAfter").is_none());
    }

    let stage_res = c.send(
        "GET",
        &format!("/api/production/projects/{project_id}/episodes/ep-1/slices?stageCode=line"),
        &auth_hdr,
        &[],
    );
    assert_eq!(stage_res.status, 200, "{}", stage_res.text());
    assert_eq!(stage_res.header("cache-control"), Some("private, no-store, max-age=0"));
    let line_slices = stage_res.json()["slices"].as_array().expect("line slices").clone();
    assert_eq!(line_slices.len(), 2);
    assert_eq!(line_slices[0]["cutStart"], json!(1));
    assert_eq!(line_slices[1]["cutStart"], json!(6));
    assert!(line_slices.iter().all(|s| s["stageCode"] == json!("line")));

    let bad_stage = c.send(
        "GET",
        &format!("/api/production/projects/{project_id}/episodes/ep-1/slices?stageCode=invalid_stage"),
        &auth_hdr,
        &[],
    );
    assert_eq!(bad_stage.status, 400, "{}", bad_stage.text());
    assert_eq!(bad_stage.header("cache-control"), Some("private, no-store, max-age=0"));

    let unknown_q = c.send(
        "GET",
        &format!("/api/production/projects/{project_id}/episodes/ep-1/slices?extra=1"),
        &auth_hdr,
        &[],
    );
    assert_eq!(unknown_q.status, 400, "{}", unknown_q.text());
    assert_eq!(unknown_q.header("cache-control"), Some("private, no-store, max-age=0"));

    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}
