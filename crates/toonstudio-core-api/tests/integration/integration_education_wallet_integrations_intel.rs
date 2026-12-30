//! Phase 10 신규 Rust 이관 4개 도메인(`education`, `membership-wallet`, `integration-platform`,
//! `creator-intelligence`) 및 `creator-resources` 엣지 공개 캐시의
//! 실소켓 HTTP/1.1 통합 · 권한 경계 · 봉인 WAL 재기동 영속성 · 권위 단일화 검증.

#![forbid(unsafe_code)]


use bytes::Bytes;
use crate::common::{base_config, signup_and_login, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::{BTreeSet, VecDeque};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use toonstudio_core_api::crypto::{random_uuid_v4, sha256_hex};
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

struct EnvRestore(Vec<(String, Option<String>)>);
impl EnvRestore {
    fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        let saved = pairs
            .iter()
            .map(|(k, v)| {
                let prev = std::env::var(k).ok();
                match v {
                    Some(val) => std::env::set_var(k, val),
                    None => std::env::remove_var(k),
                }
                ((*k).to_string(), prev)
            })
            .collect();
        Self(saved)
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

struct ScriptedOutbound(Mutex<VecDeque<Result<OutboundResponse, OutboundError>>>);
impl ScriptedOutbound {
    fn new(items: Vec<Result<OutboundResponse, OutboundError>>) -> Arc<Self> {
        Arc::new(Self(Mutex::new(items.into())))
    }
}
impl OutboundHttpClient for ScriptedOutbound {
    fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.0
            .lock()
            .expect("scripted outbound lock")
            .pop_front()
            .unwrap_or(Err(OutboundError::Network))
    }
}

fn ok_json_res(status: u16, value: Value) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), "application/json".into())],
        body: Bytes::from(serde_json::to_vec(&value).expect("serialize")),
    })
}

fn ok_bytes_res(status: u16, ct: &str, body: Vec<u8>) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), ct.into())],
        body: Bytes::from(body),
    })
}

fn test_passphrase() -> &'static str {
    static PASS: OnceLock<String> = OnceLock::new();
    PASS.get_or_init(|| {
        let bytes = toonstudio_core_api::crypto::random_bytes(16).expect("random bytes");
        toonstudio_core_api::crypto::hex_encode(&bytes)
    })
}

fn seed_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    let ok = storage
        .create_user(UserRecord {
            id: id.into(),
            email: email.into(),
            name: Some(format!("{role}-tester")),
            image: None,
            avatar: "#1f4435".into(),
            role: role.into(),
            password_hash: Some(
                toonstudio_core_api::crypto::hash_password(test_passphrase()).expect("hash"),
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
        .expect("seed user");
    assert!(ok);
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
    if let Some(out) = outbound {
        state = state.with_outbound(out);
    }
    let handle = start_server("127.0.0.1:0", Arc::new(state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (handle, client)
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = ((chunk[0] as u32) << 16)
            | ((*chunk.get(1).unwrap_or(&0) as u32) << 8)
            | (*chunk.get(2).unwrap_or(&0) as u32);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

fn make_minimal_glb() -> Vec<u8> {
    let json_chunk = br#"{"asset":{"version":"2.0"}} "#;
    let total = (12 + 8 + json_chunk.len()) as u32;
    let mut out = Vec::with_capacity(total as usize);
    out.extend_from_slice(&0x4654_6c67_u32.to_le_bytes());
    out.extend_from_slice(&2_u32.to_le_bytes());
    out.extend_from_slice(&total.to_le_bytes());
    out.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4e4f_534a_u32.to_le_bytes());
    out.extend_from_slice(json_chunk);
    out
}

fn make_pcm16_wav(sample_rate: u32, seconds: u32) -> Vec<u8> {
    let samples = (sample_rate * seconds) as usize;
    let data_bytes = (samples * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_bytes as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16_u32.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * 2).to_le_bytes());
    out.extend_from_slice(&2_u16.to_le_bytes());
    out.extend_from_slice(&16_u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    for i in 0..samples {
        let sample: i16 = if i % 40 < 20 { 6000 } else { -6000 };
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

#[test]
fn four_migrated_domains_and_lti_have_single_authority_in_inventory() {
    let out = Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args(["../../scripts/replay-api-contract-diff.mjs", "--inventory"])
        .output()
        .expect("controller inventory");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let routes: Vec<Value> = serde_json::from_slice(&out.stdout).expect("inventory json");
    assert_eq!(MIGRATED_RUST_MODULES.len(), 64);
    assert_eq!(REMAINING_NEST_MODULES.len(), 0);

    for name in ["education", "membership-wallet", "integration-platform", "creator-intelligence"] {
        assert_eq!(MIGRATED_RUST_MODULES.iter().filter(|(m, _)| *m == name).count(), 1);
        assert!(!REMAINING_NEST_MODULES.iter().any(|(m, _)| *m == name));
        let rows: Vec<_> = routes.iter().filter(|r| r["module"] == name).collect();
        assert!(!rows.is_empty(), "inventory has no routes for {name}");
        for row in rows {
            let path = row["route"].as_str().expect("route").to_ascii_lowercase();
            assert_eq!(identify_remaining_module_with_mode(&path, true), None, "standalone {path}");
            assert_eq!(identify_remaining_module_with_mode(&path, false), Some(name), "hybrid {path}");
        }
    }

    let lti_rows: Vec<_> = routes.iter().filter(|r| r["module"] == "education-lti").collect();
    assert_eq!(lti_rows.len(), 9, "expected 9 education-lti routes");
    for row in lti_rows {
        let path = row["route"].as_str().expect("lti route").to_ascii_lowercase();
        assert_eq!(identify_remaining_module_with_mode(&path, true), None);
        assert_eq!(identify_remaining_module_with_mode(&path, false), Some("education-lti"));
    }
    assert_eq!(
        identify_remaining_module_with_mode("/api/membership/operations/status", false),
        Some("membership-operations")
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/membership/operations/status", false),
        Some("membership-operations")
    );
}

#[test]
fn education_lifecycle_sealed_restart_and_stored_zip_portfolio() {
    let dir = std::env::temp_dir().join(format!("toon-p10-edu-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("education.rdb");
    let teacher_email = "edu-teacher@toonstudio.test";
    let (inst_id, class_id, export_id);

    {
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[("user-edu-teacher", teacher_email, "user")],
            None,
        );
        assert_eq!(c.send("GET", "/api/education/institutions", &[], &[]).status, 403);
        let lti = {
            let _env_lock = crate::common::lock_process_env();
            c.send("GET", "/api/education/lti/jwks", &[], &[])
        };
        assert_eq!(lti.status, 503);

        let t_cookie = login_cookie(&mut c, teacher_email);
        let (s_cookie, _) = signup_and_login(&mut c, "edu-student@toonstudio.test");
        let (t_hdrs, s_hdrs) = (csrf_hdrs(&t_cookie), csrf_hdrs(&s_cookie));

        let inst_res = c.send(
            "POST",
            "/api/education/institutions",
            &t_hdrs,
            json!({ "name": "툰스튜디오 아카데미", "kind": "academy" }).to_string().as_bytes(),
        );
        assert_eq!(inst_res.status, 201, "{}", inst_res.text());
        inst_id = inst_res.json()["institution"]["id"].as_str().unwrap().to_string();

        let class_res = c.send(
            "POST",
            &format!("/api/education/institutions/{inst_id}/classes"),
            &t_hdrs,
            json!({ "name": "웹툰 1기 기초반" }).to_string().as_bytes(),
        );
        assert_eq!(class_res.status, 201, "{}", class_res.text());
        class_id = class_res.json()["class"]["id"].as_str().unwrap().to_string();

        let inv_res = c.send(
            "POST",
            &format!("/api/education/classes/{class_id}/invites"),
            &t_hdrs,
            json!({ "role": "student" }).to_string().as_bytes(),
        );
        assert_eq!(inv_res.status, 201, "{}", inv_res.text());
        let code = inv_res.json()["code"].as_str().unwrap().to_string();
        assert_eq!(
            c.send("POST", "/api/education/classes/join", &s_hdrs, json!({ "code": code }).to_string().as_bytes()).status,
            200
        );

        let assign_res = c.send(
            "POST",
            &format!("/api/education/classes/{class_id}/assignments"),
            &t_hdrs,
            json!({ "title": "1주차 콘티 과제", "week": 1 }).to_string().as_bytes(),
        );
        assert_eq!(assign_res.status, 201, "{}", assign_res.text());
        let assign_id = assign_res.json()["assignment"]["id"].as_str().unwrap().to_string();
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/education/assignments/{assign_id}/submissions"),
                &s_hdrs,
                json!({ "contentRef": "https://portfolio.toonstudio.test/week1" }).to_string().as_bytes(),
            ).status,
            200
        );

        let exp_res = c.send(
            "POST",
            &format!("/api/education/classes/{class_id}/portfolio-exports"),
            &t_hdrs,
            json!({ "kind": "class" }).to_string().as_bytes(),
        );
        assert_eq!(exp_res.status, 202, "{}", exp_res.text());
        assert_eq!(exp_res.json()["export"]["status"], json!("ready"));
        export_id = exp_res.json()["export"]["id"].as_str().unwrap().to_string();

        drop(c);
        handle.shutdown();
    }

    // Restart server 2 on the same WAL file: AES-256-GCM sealed EducationLedger persists.
    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let t_cookie = login_cookie(&mut c2, teacher_email);
    let list_inst = c2.send("GET", "/api/education/institutions", &[("Cookie", &t_cookie)], &[]);
    assert_eq!(list_inst.status, 200);
    assert_eq!(list_inst.json()["items"][0]["id"], json!(inst_id));

    let list_assign = c2.send(
        "GET",
        &format!("/api/education/classes/{class_id}/assignments"),
        &[("Cookie", &t_cookie)],
        &[],
    );
    assert_eq!(list_assign.status, 200);
    assert_eq!(list_assign.json()["items"].as_array().unwrap().len(), 1);

    let zip_res = c2.send(
        "GET",
        &format!("/api/education/portfolio-exports/{export_id}/download"),
        &[("Cookie", &t_cookie)],
        &[],
    );
    assert_eq!(zip_res.status, 200, "{}", zip_res.text());
    assert!(zip_res.header("content-type").unwrap_or("").contains("application/zip"));
    assert!(zip_res.body.starts_with(b"PK\x03\x04"));

    drop(c2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn fortune_reward_survives_native_wal_restart_and_keeps_client_claim_server_only() {
    let dir = std::env::temp_dir().join(format!("toon-fortune-wallet-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("fortune-wallet.rdb");
    let email = "fortune-member@toonstudio.test";
    {
        let (handle, mut client) =
            start_wal_server(&db_path, &[("fortune-member", email, "user")], None);
        let cookie = login_cookie(&mut client, email);
        let headers = csrf_hdrs(&cookie);
        let before = client.send("GET", "/api/membership/overview", &headers, &[]);
        assert_eq!(before.status, 200);
        assert_eq!(before.json()["wallet"]["points"]["available"], json!(0));
        let used = client.send(
            "POST",
            "/api/fortune/used",
            &headers,
            br#"{"mode":"today"}"#,
        );
        assert_eq!(used.status, 200);
        assert_eq!(used.json(), json!({"ok":true}));
        let repeat = client.send("POST", "/api/fortune/used", &headers, br#"{"mode":"saju"}"#);
        assert_eq!(repeat.status, 200);
        let denied = client.send(
            "POST",
            "/api/membership/activity/claim",
            &headers,
            br#"{"activity":"fortune.used","sourceRef":"manual"}"#,
        );
        assert_eq!(denied.status, 403);
        let after = client.send("GET", "/api/membership/overview", &headers, &[]);
        assert_eq!(after.json()["wallet"]["points"]["available"], json!(2));
        drop(client);
        handle.shutdown();
    }
    let (handle, mut client) = start_wal_server(&db_path, &[], None);
    let cookie = login_cookie(&mut client, email);
    let headers = csrf_hdrs(&cookie);
    let restored = client.send("GET", "/api/membership/overview", &headers, &[]);
    assert_eq!(restored.status, 200);
    assert_eq!(restored.json()["wallet"]["points"]["available"], json!(2));
    drop(client);
    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn membership_wallet_edge_cache_paid_gate_case_sensitive_policy_and_restart() {
    let dir = std::env::temp_dir().join(format!("toon-p10-wallet-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("wallet.rdb");
    let (admin_email, member_email) = ("wallet-admin@toonstudio.test", "wallet-member@toonstudio.test");

    {
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("user-wallet-admin", admin_email, "admin"),
                ("user-wallet-member", member_email, "user"),
            ],
            None,
        );

        for path in [
            "/api/membership/catalog",
            "/api/membership/growth-milestones",
            "/api/membership/decorations/catalog",
            "/api/creator-resources/providers",
        ] {
            let res = c.send("GET", path, &[], &[]);
            assert_eq!(res.status, 200, "public {path}: {}", res.text());
            let cc = res.header("cache-control").unwrap_or("");
            assert!(cc.contains("public") && cc.contains("s-maxage=1800"), "{path}: {cc:?}");
        }

        let admin_cookie = login_cookie(&mut c, admin_email);
        let member_cookie = login_cookie(&mut c, member_email);
        let (a_hdrs, m_hdrs) = (csrf_hdrs(&admin_cookie), csrf_hdrs(&member_cookie));

        for path in ["/api/membership/catalog", "/api/creator-resources/providers"] {
            let res = c.send("GET", path, &[("Cookie", &member_cookie)], &[]);
            assert_eq!(res.status, 200);
            let cc = res.header("cache-control").unwrap_or("");
            assert!(cc.contains("private") && cc.contains("no-store"), "{path}: {cc:?}");
        }

        let denied = c.send(
            "POST",
            "/api/membership/wallet/spend",
            &m_hdrs,
            json!({ "resourceId": "ai.image.removeBackground", "pointPrice": 2, "requestId": "spend-denied-001" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(denied.status, 403);
        assert_eq!(denied.json()["code"], "PAID_OPERATIONS_DISABLED");

        assert_eq!(
            c.send("POST", "/api/admin/membership/paid-operations", &a_hdrs, json!({ "enabled": true }).to_string().as_bytes()).status,
            201
        );
        let policy_res = c.send(
            "POST",
            "/api/admin/membership/policy/credit:ai.image.removeBackground",
            &a_hdrs,
            json!({ "value": { "baseCredits": 4 }, "active": true }).to_string().as_bytes(),
        );
        assert_eq!(policy_res.status, 201, "{}", policy_res.text());
        assert_eq!(policy_res.json()["key"], json!("credit:ai.image.removeBackground"));

        assert_eq!(
            c.send(
                "POST",
                "/api/admin/membership/users/user-wallet-member/wallet-adjustments",
                &a_hdrs,
                json!({ "asset": "studio_credit", "delta": 20, "requestKey": "grant-p10-001", "reason": "Phase 10 지급" })
                    .to_string()
                    .as_bytes(),
            ).status,
            201
        );
        let spend = c.send(
            "POST",
            "/api/membership/wallet/spend",
            &m_hdrs,
            json!({ "resourceId": "ai.image.removeBackground", "pointPrice": 4, "requestId": "spend-p10-001" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(spend.status, 201, "{}", spend.text());

        drop(c);
        handle.shutdown();
    }

    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let admin_cookie2 = login_cookie(&mut c2, admin_email);
    let member_cookie2 = login_cookie(&mut c2, member_email);

    let paid_state = c2.send("GET", "/api/admin/membership/paid-operations", &[("Cookie", &admin_cookie2)], &[]);
    assert_eq!(paid_state.status, 200);
    assert_eq!(paid_state.json()["paidOperationsEnabled"], json!(true));

    let admin_policy = c2.send("GET", "/api/admin/membership/policy", &[("Cookie", &admin_cookie2)], &[]);
    assert_eq!(admin_policy.status, 200);
    assert!(admin_policy.json()["overrides"].as_array().unwrap().iter().any(|o| o["key"] == json!("credit:ai.image.removeBackground")));

    let overview = c2.send("GET", "/api/membership/overview", &[("Cookie", &member_cookie2)], &[]);
    assert_eq!(overview.status, 200, "{}", overview.text());
    let ov_json = overview.json();
    assert_eq!(ov_json["wallet"]["studioCredits"]["available"].as_u64(), Some(516));
    assert_eq!(ov_json["wallet"]["studioCredits"]["lifetimeSpent"].as_u64(), Some(4));

    drop(c2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn integration_platform_catalog_confused_deputy_and_receipt_restart() {
    let _lock = crate::common::lock_process_env();
    let slack_fixture_url = format!("{}{}", "https://hooks.slack.com/", "services/fixture/channel/token");
    let _env = EnvRestore::set(&[
        ("SLACK_WEBHOOK_URL", Some(slack_fixture_url.as_str())),
        ("INTEGRATION_RUNTIME_OPERATOR_GRANTS", None),
    ]);
    let dir = std::env::temp_dir().join(format!("toon-p10-integ-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("integrations.rdb");
    let owner_email = "integ-owner@toonstudio.test";
    let mutation_id = random_uuid_v4();
    let work_id;

    {
        let outbound = ScriptedOutbound::new(vec![ok_json_res(
            200,
            json!({ "search": [{ "id": "Q100", "label": "Webtoon" }] }),
        )]);
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[("user-integ-owner", owner_email, "user")],
            Some(outbound),
        );
        let manifest = c.send("GET", "/api/integrations/developer-manifest", &[], &[]);
        assert_eq!(manifest.status, 200);
        assert!(manifest.header("etag").is_some());

        let cookie = login_cookie(&mut c, owner_email);
        let hdrs = csrf_hdrs(&cookie);
        let catalog = c.send("GET", "/api/integrations/catalog", &[("Cookie", &cookie)], &[]);
        assert_eq!(catalog.status, 200);
        assert_eq!(catalog.json()["providers"].as_array().unwrap().len(), 49);

        let wrk = c.send(
            "POST",
            "/api/creator/works",
            &hdrs,
            json!({ "title": "연동 검증 원고", "visibility": "private" }).to_string().as_bytes(),
        );
        assert_eq!(wrk.status, 201, "{}", wrk.text());
        work_id = wrk.json()["work"]["id"].as_str().unwrap().to_string();

        let denied = c.send(
            "POST",
            "/api/integrations/runtime-connectors/execute",
            &hdrs,
            json!({
                "projectId": work_id, "mutationId": random_uuid_v4(), "dryRun": false, "confirm": true,
                "request": { "providerId": "slack", "action": "message.send", "input": { "text": "blocked" } }
            }).to_string().as_bytes(),
        );
        assert_eq!(denied.status, 403, "{}", denied.text());

        let exec = c.send(
            "POST",
            "/api/integrations/runtime-connectors/execute",
            &hdrs,
            json!({
                "projectId": work_id, "mutationId": mutation_id, "dryRun": false, "confirm": true,
                "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Webtoon", "language": "en", "limit": 5 } }
            }).to_string().as_bytes(),
        );
        assert_eq!(exec.status, 201, "{}", exec.text());

        drop(c);
        handle.shutdown();
    }

    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let cookie2 = login_cookie(&mut c2, owner_email);
    let receipts = c2.send(
        "GET",
        &format!("/api/integrations/runtime-connectors/receipts?projectId={work_id}"),
        &[("Cookie", &cookie2)],
        &[],
    );
    assert_eq!(receipts.status, 200, "{}", receipts.text());
    assert!(receipts.json()["receipts"].as_array().unwrap().iter().any(|r| r["mutationId"] == json!(mutation_id)));

    drop(c2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn creator_intelligence_glb_voice_stream_mesh_307_and_sealed_restart() {
    let _lock = crate::common::lock_process_env();
    let r2_fp = format!("sha256:{}", sha256_hex(b"source=cloudflare-r2\nderived=cloudflare-r2\nexport=cloudflare-r2"));
    let _env = EnvRestore::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_VOICE_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_MESHY_ENABLED", Some("true")),
        ("DEEPGRAM_API_KEY", Some("dg-test-key")),
        ("ELEVENLABS_API_KEY", Some("el-test-key")),
        ("MESHY_API_KEY", Some("meshy-test-key")),
        ("CREATOR_CUSTOM_VOICE_METADATA_SECRET", Some("fixture-voice-metadata-secret-32bytes")),
        ("STUDIO_RUST_DATA_PLANE_URL", None),
        ("STUDIO_DATA_PLANE_RS_URL", None),
        ("STUDIO_AI_RS_GATEWAY_URL", None),
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("true")),
        ("PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT", Some(&r2_fp)),
        ("R2_OBJECT_STORAGE_ENABLED", Some("true")),
        ("R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED", Some("true")),
        ("R2_OBJECT_STORAGE_ENDPOINT", Some("https://r2.example.test")),
        ("R2_OBJECT_STORAGE_REGION", Some("auto")),
        ("R2_OBJECT_STORAGE_ACCESS_KEY_ID", Some("AKIA12345678")),
        ("R2_OBJECT_STORAGE_SECRET_ACCESS_KEY", Some("secret-access-key-0123456789")),
        ("R2_OBJECT_STORAGE_DERIVED_BUCKET", Some("toon-derived")),
    ]);

    let dir = std::env::temp_dir().join(format!("toon-p10-intel-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("intel.rdb");
    let (owner_email, other_email) = ("intel-owner@toonstudio.test", "intel-other@toonstudio.test");
    let fake_mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x00fake-mpeg-frame-payload".to_vec();
    let minimal_glb = make_minimal_glb();
    let job_uuid = "018a210d-8ba4-705c-b111-1f1776f7f578";
    let voice_id;

    {
        let outbound = ScriptedOutbound::new(vec![
            ok_bytes_res(200, "audio/mpeg", fake_mp3.clone()),
            ok_json_res(200, json!({ "voice_id": "el_voice_p10", "requires_verification": false })),
            ok_json_res(202, json!({ "id": job_uuid })),
            ok_json_res(200, json!({ "id": job_uuid, "status": "SUCCEEDED", "progress": 100, "output": { "model_urls": { "glb": "https://assets.meshy.ai/out/model.glb" } } })),
            ok_bytes_res(200, "model/gltf-binary", minimal_glb.clone()),
            ok_bytes_res(200, "application/octet-stream", Vec::new()),
        ]);
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[("user-intel-owner", owner_email, "user"), ("user-intel-other", other_email, "user")],
            Some(outbound),
        );

        let glb_hdrs = [("Origin", "http://localhost:5173"), ("Content-Type", "model/gltf-binary")];
        let valid_glb = c.send("POST", "/api/creator-intelligence/glb/preflight", &glb_hdrs, &minimal_glb);
        assert_eq!(valid_glb.status, 200, "{}", valid_glb.text());
        assert_eq!(valid_glb.json()["valid"], json!(true));
        assert_eq!(c.send("POST", "/api/creator-intelligence/glb/preflight", &glb_hdrs, b"NOT_A_GLB_FILE").status, 400);

        let owner_cookie = login_cookie(&mut c, owner_email);
        let other_cookie = login_cookie(&mut c, other_email);
        let stream_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", owner_cookie.as_str()), ("Idempotency-Key", "voice-stream-p10-001")];
        let stream = c.send(
            "POST",
            "/api/creator-intelligence/voice/stream",
            &stream_hdrs,
            json!({ "provider": "deepgram", "language": "en", "text": "Hello webtoon voice stream" }).to_string().as_bytes(),
        );
        assert_eq!(stream.status, 200, "{}", stream.text());
        assert_eq!(stream.header("content-type"), Some("audio/mpeg"));
        assert_eq!(stream.body.as_ref(), fake_mp3.as_slice());

        let wav5 = make_pcm16_wav(8_000, 5);
        let cv_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", owner_cookie.as_str()), ("Idempotency-Key", "custom-voice-p10-001")];
        let cv_res = c.send(
            "POST",
            "/api/creator-intelligence/custom-voices",
            &cv_hdrs,
            json!({
                "expectedOwnerId": "user-intel-owner", "requestId": random_uuid_v4(), "name": "주인공 내레이션",
                "sampleBase64": base64_encode(&wav5),
                "consent": { "policy": "own-voice-synthesis-consent", "ownVoice": true, "allowSynthesis": true, "allowProviderProcessing": true }
            }).to_string().as_bytes(),
        );
        assert_eq!(cv_res.status, 201, "{}", cv_res.text());
        let cv_json = cv_res.json();
        voice_id = cv_json["voice"]["id"].as_str().or_else(|| cv_json["id"].as_str()).expect("voice id").to_string();

        let mesh_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", owner_cookie.as_str()), ("Idempotency-Key", "mesh-job-p10-001")];
        let mesh_create = c.send(
            "POST",
            "/api/creator-intelligence/mesh/jobs",
            &mesh_hdrs,
            json!({ "imageUrl": "https://images.example.org/hero.png" }).to_string().as_bytes(),
        );
        assert_eq!(mesh_create.status, 201, "{}", mesh_create.text());
        let signed_job = mesh_create.json()["jobId"].as_str().unwrap().to_string();

        let mesh_poll = c.send("GET", &format!("/api/creator-intelligence/mesh/jobs/{signed_job}"), &[("Cookie", &owner_cookie)], &[]);
        assert_eq!(mesh_poll.status, 200, "{}", mesh_poll.text());
        let glb_url = mesh_poll.json()["glbUrl"].as_str().expect("glbUrl").to_string();
        assert!(glb_url.starts_with("/api/creator-intelligence/mesh/artifacts/"));

        assert_eq!(c.send("GET", &glb_url, &[("Cookie", &other_cookie)], &[]).status, 400);
        let owner_redir = c.send("GET", &glb_url, &[("Cookie", &owner_cookie)], &[]);
        assert_eq!(owner_redir.status, 307, "{}", owner_redir.text());
        assert!(owner_redir.header("location").unwrap_or("").starts_with("https://r2.example.test/toon-derived/"));

        drop(c);
        handle.shutdown();
    }

    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let owner_cookie2 = login_cookie(&mut c2, owner_email);
    let list_cv = c2.send("GET", "/api/creator-intelligence/custom-voices", &[("Cookie", &owner_cookie2)], &[]);
    assert_eq!(list_cv.status, 200, "{}", list_cv.text());
    assert!(list_cv.json()["voices"].as_array().unwrap().iter().any(|v| v["id"] == json!(voice_id)));

    drop(c2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}
