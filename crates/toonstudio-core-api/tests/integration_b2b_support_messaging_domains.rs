//! 신규 Rust 이관 5개 도메인(`collaboration`, `corporate-quotation`, `corporate-billing`,
//! `customer-support`, `messaging`) 및 OAuth 언링크 웹훅·만료 청크 업로드 정리의
//! 실소켓 HTTP/1.1 통합·권한 경계·WAL 재기동 영속성·권위 단일화 검증.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, signup_and_login, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use toonstudio_core_api::crypto::{
    format_iso8601_utc, random_uuid_v4, unix_timestamp_ms,
};
use toonstudio_core_api::http_server::start_server;
use toonstudio_core_api::routes::domain_store::Snapshot;
use toonstudio_core_api::routes::health::{MIGRATED_RUST_MODULES, REMAINING_NEST_MODULES};
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module_with_mode;
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::{UploadSessionRecord, UserRecord};

static ENV_LOCK: Mutex<()> = Mutex::new(());

struct EnvRestore(Vec<(String, Option<String>)>);

impl EnvRestore {
    fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        let mut saved = Vec::with_capacity(pairs.len());
        for (k, v) in pairs {
            saved.push(((*k).to_string(), std::env::var(k).ok()));
            match v {
                Some(val) => std::env::set_var(k, val),
                None => std::env::remove_var(k),
            }
        }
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
    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let body = json!({ "email": email, "password": test_passphrase() }).to_string();
    let res = client.send("POST", "/api/auth/login", &hdrs, body.as_bytes());
    assert_eq!(res.status, 200, "login failed: {}", res.text());
    res.session_cookie_pair().expect("session cookie")
}

fn csrf_hdrs(cookie: &str) -> [(&'static str, &str); 3] {
    [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", cookie),
    ]
}

fn sample_collab_post_body() -> String {
    json!({
        "type": "team", "role": "color", "title": "주간 연재 웹툰 채색 파트너 구합니다",
        "payType": "paid", "workMode": "remote",
        "details": {
            "description": "주 1회 70컷 분량의 풀컬러 웹툰 채색 작업을 함께할 파트너를 모집합니다. 파일은 PSD로 공유됩니다.",
            "deliverables": "주 1회 70컷 밑색 및 명암 PSD 납품", "terms": "마감 전 24시간 검수 피드백 1회 포함",
            "compensation": "컷당 15,000원, 월 2회 정산", "budgetMin": 15000, "budgetMax": 20000,
            "budgetUnit": "cut", "deadline": "2027-06-30", "location": "", "genre": "판타지",
            "tools": ["Clip Studio Paint"], "portfolioUrl": "https://portfolio.toonstudio.test/sample"
        }
    })
    .to_string()
}

fn sample_hiring_slot_body(starts_at: &str, due_at: &str, tz: &str) -> String {
    json!({
        "expectedRevision": 0, "expectedPostVersion": 1,
        "terms": {
            "model": "freelance-task", "role": "color", "publicScope": "1화 채색",
            "quantity": 70, "quantityUnit": "cut", "startsAt": starts_at, "dueAt": due_at,
            "timeZone": tz, "compensation": "paid", "currency": "KRW",
            "minRate": 15000, "maxRate": 20000, "rateUnit": "cut",
            "tools": ["Clip Studio Paint"], "formats": ["PSD"], "revisionRounds": 1,
            "acceptanceCriteria": "레이어 분리 유지", "ndaRequired": true,
            "creditPolicy": "엔딩 크레딧 표기", "portfolioPolicy": "approval-required", "aiPolicy": "prohibited"
        }
    })
    .to_string()
}

#[test]
fn b2b_support_messaging_domains_have_single_authority_in_inventory() {
    let out = Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args(["../../scripts/replay-api-contract-diff.mjs", "--inventory"])
        .output()
        .expect("controller inventory");
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let routes: Vec<Value> = serde_json::from_slice(&out.stdout).expect("inventory json");
    for name in [
        "collaboration",
        "corporate-billing",
        "corporate-quotation",
        "customer-support",
        "messaging",
    ] {
        assert_eq!(
            MIGRATED_RUST_MODULES
                .iter()
                .filter(|(m, _)| *m == name)
                .count(),
            1,
            "migrated list must include {name}"
        );
        assert!(
            !REMAINING_NEST_MODULES.iter().any(|(m, _)| *m == name),
            "remaining list must exclude {name}"
        );
        let rows: Vec<_> = routes.iter().filter(|r| r["module"] == name).collect();
        assert!(!rows.is_empty(), "inventory has no routes for {name}");
        for row in rows {
            let path = row["route"]
                .as_str()
                .expect("route string")
                .to_ascii_lowercase();
            assert_eq!(
                identify_remaining_module_with_mode(&path, true),
                None,
                "standalone rust-authoritative mode must own {path}"
            );
            assert_eq!(
                identify_remaining_module_with_mode(&path, false),
                Some(name),
                "hybrid postgres mode must proxy {path} to {name}"
            );
        }
    }
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/chunked-uploads/purge-expired", true),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/chunked-uploads/purge-expired", false),
        Some("studio-chunked-upload")
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/webhooks/kakao/unlink", true),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/webhooks/naver/unlink", false),
        Some("webhooks")
    );
}

#[test]
fn collaboration_posts_slots_positions_and_restart_durability_end_to_end() {
    let dir = std::env::temp_dir().join(format!("toon-b2b-collab-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("collab.rdb");
    let storage = Arc::new(RustDbStorage::open_file(&db_path).expect("open rust db"));
    let app = Arc::new(CoreState::with_storage(
        base_config(),
        storage,
        "rust-db-file-wal",
    ));
    let handle = start_server("127.0.0.1:0", app).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());

    let (owner_cookie, _) = signup_and_login(&mut c, "collab-owner@toonstudio.test");
    let (applicant_cookie, _) = signup_and_login(&mut c, "collab-applicant@toonstudio.test");
    let owner_hdrs = csrf_hdrs(&owner_cookie);
    let applicant_hdrs = csrf_hdrs(&applicant_cookie);

    let create_body = sample_collab_post_body();
    let created = c.send("POST", "/api/collaborations/posts", &owner_hdrs, create_body.as_bytes());
    assert_eq!(created.status, 201, "create post: {}", created.text());
    let post_id = created.json()["id"].as_str().unwrap().to_string();

    let starts_at = format_iso8601_utc(unix_timestamp_ms() + 3_600_000);
    let due_at = format_iso8601_utc(unix_timestamp_ms() + 14 * 86_400_000);
    let bad_tz_slot = sample_hiring_slot_body(&starts_at, &due_at, "Nowhere/Fake");
    let slots_url = format!("/api/collaborations/hiring/posts/{post_id}/slots");
    let bad_tz = c.send("POST", &slots_url, &owner_hdrs, bad_tz_slot.as_bytes());
    assert_eq!(bad_tz.status, 400, "invalid IANA timezone must fail 400");

    let valid_slot = bad_tz_slot.replace("Nowhere/Fake", "Asia/Seoul");
    let slot_res = c.send("POST", &slots_url, &owner_hdrs, valid_slot.as_bytes());
    assert_eq!(slot_res.status, 201, "create slot: {}", slot_res.text());

    let positions = c.send("GET", "/api/collaborations/hiring/positions", &[], &[]);
    assert_eq!(positions.status, 200, "public positions: {}", positions.text());
    assert_eq!(positions.json()["items"].as_array().unwrap().len(), 1);

    let apply_body = json!({
        "message": "웹툰 채색 실무 경력 3년으로 안정적으로 마감 맞출 수 있습니다.",
        "contact": "applicant@toonstudio.test",
        "portfolioUrl": "https://portfolio.toonstudio.test/applicant"
    })
    .to_string();
    let apply = c.send(
        "POST",
        &format!("/api/collaborations/posts/{post_id}/applications"),
        &applicant_hdrs,
        apply_body.as_bytes(),
    );
    assert_eq!(apply.status, 201, "apply: {}", apply.text());

    handle.shutdown();

    let storage2 = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen rust db"));
    let app2 = Arc::new(CoreState::with_storage(
        base_config(),
        storage2,
        "rust-db-file-wal",
    ));
    let handle2 = start_server("127.0.0.1:0", app2).expect("restart server");
    let mut c2 = KeepAliveClient::connect(handle2.addr());
    let after_restart = c2.send(
        "GET",
        &format!("/api/collaborations/posts/{post_id}"),
        &[],
        &[],
    );
    assert_eq!(after_restart.status, 200);
    assert_eq!(after_restart.json()["post"]["id"], json!(post_id));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn corporate_b2b_sealed_journal_admin_guards_and_restart_end_to_end() {
    let dir = std::env::temp_dir().join(format!("toon-b2b-corp-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("corp.rdb");
    let storage = Arc::new(RustDbStorage::open_file(&db_path).expect("open rust db"));
    seed_user(storage.as_ref(), "org-owner", "org-owner@toonstudio.test", "user");
    seed_user(storage.as_ref(), "outsider", "outsider@toonstudio.test", "user");
    seed_user(storage.as_ref(), "op-user", "op@toonstudio.test", "operator");
    seed_user(storage.as_ref(), "admin-user", "admin@toonstudio.test", "admin");

    let mut members: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    members
        .entry("org-acme".into())
        .or_default()
        .insert("org-owner".into(), "owner".into());
    storage
        .domain_store()
        .expect("domain store")
        .save(
            "production_organization_member",
            &Snapshot {
                revision: 1,
                payload: serde_json::to_value(&members).unwrap(),
            },
        )
        .expect("seed org member projection");

    let app = Arc::new(CoreState::with_storage(
        base_config(),
        storage.clone(),
        "rust-db-file-wal",
    ));
    let handle = start_server("127.0.0.1:0", app).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());
    let owner_cookie = login_cookie(&mut c, "org-owner@toonstudio.test");
    let outsider_cookie = login_cookie(&mut c, "outsider@toonstudio.test");
    let op_cookie = login_cookie(&mut c, "op@toonstudio.test");
    let admin_cookie = login_cookie(&mut c, "admin@toonstudio.test");

    let owner_hdrs = csrf_hdrs(&owner_cookie);
    let outsider_hdrs = csrf_hdrs(&outsider_cookie);
    let op_hdrs = csrf_hdrs(&op_cookie);
    let admin_hdrs = csrf_hdrs(&admin_cookie);

    // Outsider gets 404 (no org existence leak).
    let outsider_get = c.send("GET", "/api/organizations/org-acme/quotations", &outsider_hdrs, &[]);
    assert_eq!(outsider_get.status, 404);

    let valid_until = format_iso8601_utc(unix_timestamp_ms() + 30 * 86_400_000);
    let quo_body = json!({
        "businessNumber": "220-81-62517",
        "companyName": "주식회사 에크미웹툰",
        "representativeName": "홍길동",
        "address": "서울시 강남구 테헤란로 100",
        "validUntil": valid_until,
        "items": [{
            "kind": "team_subscription",
            "description": "팀 스튜디오 10석 연간 이용권",
            "quantity": 1,
            "unitPriceKrw": 1100000
        }]
    })
    .to_string();
    let created_q = c.send(
        "POST",
        "/api/organizations/org-acme/quotations",
        &owner_hdrs,
        quo_body.as_bytes(),
    );
    assert_eq!(created_q.status, 200, "create quotation: {}", created_q.text());
    let q_json = created_q.json();
    let q_id = q_json["quotation"]["id"].as_str().unwrap().to_string();
    assert_eq!(q_json["quotation"]["businessNumberMasked"], json!("220-81-*****"));
    assert!(!created_q.text().contains("62517"));

    assert_eq!(
        c.send(
            "POST",
            &format!("/api/organizations/org-acme/quotations/{q_id}/issue"),
            &owner_hdrs,
            b"{}"
        )
        .status,
        200
    );
    assert_eq!(
        c.send(
            "POST",
            &format!("/api/organizations/org-acme/quotations/{q_id}/accept"),
            &owner_hdrs,
            b"{}"
        )
        .status,
        200
    );

    let pay_body = json!({
        "method": "bank_transfer",
        "amountKrw": 1100000,
        "period": "2026-12",
        "bankName": "국민은행",
        "accountHolder": "에크미웹툰",
        "accountLast4": "1234"
    })
    .to_string();
    let pay_res = c.send(
        "POST",
        "/api/organizations/org-acme/corporate-payments",
        &owner_hdrs,
        pay_body.as_bytes(),
    );
    assert_eq!(pay_res.status, 200, "create payment: {}", pay_res.text());
    let pay_id = pay_res.json()["payment"]["id"].as_str().unwrap().to_string();

    // Operator can read admin list, but is blocked 403 on strict admin mutation.
    assert_eq!(
        c.send("GET", "/api/admin/corporate-billing/payments", &op_hdrs, &[])
            .status,
        200
    );
    assert_eq!(
        c.send(
            "POST",
            &format!("/api/admin/corporate-billing/payments/{pay_id}/confirm"),
            &op_hdrs,
            b"{}"
        )
        .status,
        403
    );

    let confirmed = c.send(
        "POST",
        &format!("/api/admin/corporate-billing/payments/{pay_id}/confirm"),
        &admin_hdrs,
        r#"{"note":"입금 확인 완료"}"#.as_bytes(),
    );
    assert_eq!(confirmed.status, 201, "confirm payment: {}", confirmed.text());

    let convert_body = json!({ "targetType": "corporate_payment", "targetId": pay_id }).to_string();
    assert_eq!(
        c.send(
            "POST",
            &format!("/api/organizations/org-acme/quotations/{q_id}/convert"),
            &owner_hdrs,
            convert_body.as_bytes()
        )
        .status,
        200
    );

    let inv_body = json!({
        "sourceType": "corporate_payment",
        "sourceId": pay_id,
        "businessNumber": "220-81-62517",
        "companyName": "주식회사 에크미웹툰",
        "representativeName": "홍길동",
        "address": "서울시 강남구 테헤란로 100"
    })
    .to_string();
    let inv = c.send(
        "POST",
        "/api/organizations/org-acme/tax-invoices",
        &owner_hdrs,
        inv_body.as_bytes(),
    );
    assert_eq!(inv.status, 200, "issue tax invoice: {}", inv.text());
    assert_eq!(inv.json()["invoice"]["supplyAmountKrw"], json!(1000000));
    assert_eq!(inv.json()["invoice"]["vatAmountKrw"], json!(100000));

    // Sealed snapshot in RustDbStorage must NOT contain raw business number in plaintext.
    let raw_snap = storage
        .domain_store()
        .unwrap()
        .load("corporate_b2b")
        .unwrap()
        .expect("corporate_b2b snapshot");
    assert!(raw_snap.payload.is_string());
    assert!(!raw_snap.payload.to_string().contains("62517"));

    handle.shutdown();

    let storage2 = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen rust db"));
    let app2 = Arc::new(CoreState::with_storage(
        base_config(),
        storage2,
        "rust-db-file-wal",
    ));
    let handle2 = start_server("127.0.0.1:0", app2).expect("restart server");
    let mut c2 = KeepAliveClient::connect(handle2.addr());
    let owner_cookie2 = login_cookie(&mut c2, "org-owner@toonstudio.test");
    let owner_hdrs2 = csrf_hdrs(&owner_cookie2);
    let report = c2.send(
        "GET",
        "/api/organizations/org-acme/corporate-billing/report?period=2026-12",
        &owner_hdrs2,
        &[],
    );
    assert_eq!(report.status, 200, "report after restart: {}", report.text());
    assert_eq!(report.json()["taxInvoices"]["totalAmountKrw"], json!(1100000));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn customer_support_messaging_upload_purge_and_webhooks_end_to_end() {
    let _env_guard = ENV_LOCK.lock().unwrap();
    let _env = EnvRestore::set(&[
        ("KAKAO_ADMIN_KEY", Some("kakao-admin-test-key")),
        ("KAKAO_APP_ID", Some("123456")),
        ("NAVER_OAUTH_CLIENT_ID", Some("fixture-naver-client-id")),
        (
            "NAVER_OAUTH_CLIENT_SECRET",
            Some("fixture-naver-client-secret"),
        ),
    ]);

    let storage = Arc::new(RustDbStorage::open_in_memory().expect("open mem rust db"));
    seed_user(storage.as_ref(), "op-user", "op@toonstudio.test", "operator");
    seed_user(storage.as_ref(), "admin-user", "admin@toonstudio.test", "admin");
    seed_user(storage.as_ref(), "alice", "alice@toonstudio.test", "user");
    seed_user(storage.as_ref(), "bob", "bob@toonstudio.test", "user");

    // Seed an expired uploading chunked session to verify admin purge on RustDbStorage.
    let now_ms = unix_timestamp_ms();
    let expired_session_id = random_uuid_v4();
    storage
        .create_upload_session(UploadSessionRecord {
            id: expired_session_id.clone(),
            owner_user_id: "alice".into(),
            file_name: "expired.png".into(),
            content_type: "image/png".into(),
            total_bytes: 16,
            chunk_size_bytes: 16,
            total_chunks: 1,
            expected_sha256: None,
            state: "uploading".into(),
            expires_at_ms: now_ms.saturating_sub(1_000),
        })
        .expect("seed expired upload session");
    let app = Arc::new(CoreState::with_storage(
        base_config(),
        storage,
        "rust-db-in-memory",
    ));
    let handle = start_server("127.0.0.1:0", app).expect("start server");

    let mut c = KeepAliveClient::connect(handle.addr());
    let op_cookie = login_cookie(&mut c, "op@toonstudio.test");
    let admin_cookie = login_cookie(&mut c, "admin@toonstudio.test");
    let alice_cookie = login_cookie(&mut c, "alice@toonstudio.test");
    let bob_cookie = login_cookie(&mut c, "bob@toonstudio.test");

    let op_hdrs = csrf_hdrs(&op_cookie);
    let admin_hdrs = csrf_hdrs(&admin_cookie);
    let alice_hdrs = csrf_hdrs(&alice_cookie);
    let bob_hdrs = csrf_hdrs(&bob_cookie);

    // 1. Chunked upload admin purge: operator 403, admin 201 with purgedSessionIds.
    assert_eq!(
        c.send("POST", "/api/admin/chunked-uploads/purge-expired", &op_hdrs, b"")
            .status,
        403
    );
    let purged = c.send(
        "POST",
        "/api/admin/chunked-uploads/purge-expired",
        &admin_hdrs,
        b"",
    );
    assert_eq!(purged.status, 201, "purge expired: {}", purged.text());
    assert_eq!(purged.json()["purgedSessionIds"], json!([expired_session_id]));

    // 2. Kakao (200) & Naver (403 on bad signature) unlink webhooks.
    let kakao_ok = c.send(
        "POST",
        "/api/webhooks/kakao/unlink",
        &[
            ("Authorization", "KakaoAK kakao-admin-test-key"),
            ("Content-Type", "application/json"),
        ],
        br#"{"app_id":"123456","user_id":"987654321","referrer_type":"UNLINK_FROM_APPS"}"#,
    );
    assert_eq!(kakao_ok.status, 200, "kakao unlink: {}", kakao_ok.text());
    assert_eq!(kakao_ok.json(), json!({ "ok": true }));

    let naver_bad = c.send(
        "POST",
        "/api/webhooks/naver/unlink",
        &[("Content-Type", "application/json")],
        br#"{"clientId":"fixture-naver-client-id","encryptUniqueId":"ABEiM0RVZneImaq7zN3u__pmwdJA8cLTEl9FJQvleGYR7v_NscYy21jlUgTwEFCZ","timestamp":"1800000000","signature":"invalid"}"#,
    );
    assert_eq!(naver_bad.status, 403);

    // 3. Customer support: guest AI chat + user ticket + operator reply.
    let ai_start = c.send(
        "POST",
        "/api/customer-support/ai-chat",
        &[("Content-Type", "application/json")],
        br#"{"action":"start","currentPath":"/studio"}"#,
    );
    assert_eq!(ai_start.status, 201, "ai start: {}", ai_start.text());
    assert_eq!(ai_start.json()["costKrw"], json!(0));

    let ticket = c.send(
        "POST",
        "/api/support/conversations",
        &alice_hdrs,
        r#"{"subject":"결제 영수증 문의","mode":"human"}"#.as_bytes(),
    );
    assert_eq!(ticket.status, 201, "create support ticket: {}", ticket.text());
    let conv_id = ticket.json()["conversation"]["id"].as_str().unwrap().to_string();
    let msg_id = random_uuid_v4();
    let admin_reply = c.send(
        "POST",
        &format!("/api/admin/support/conversations/{conv_id}/messages"),
        &op_hdrs,
        json!({ "content": "확인 후 안내드립니다.", "clientMessageId": msg_id })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(admin_reply.status, 201, "admin reply: {}", admin_reply.text());
    assert_eq!(admin_reply.json()["conversation"]["status"], json!("open"));

    // 4. Member messaging: reject URL in first request, accept, reply, read, unread count.
    let url_reject = c.send(
        "POST",
        "/api/messages/requests",
        &alice_hdrs,
        r#"{"recipientId":"bob","text":"https://spam.example 확인하세요"}"#.as_bytes(),
    );
    assert_eq!(url_reject.status, 400);

    let dm_req = c.send(
        "POST",
        "/api/messages/requests",
        &alice_hdrs,
        r#"{"recipientId":"bob","category":"collaboration","text":"안녕하세요 협업 문의드립니다."}"#.as_bytes(),
    );
    assert_eq!(dm_req.status, 201, "dm request: {}", dm_req.text());
    let thread_id = dm_req.json()["thread"]["id"].as_str().unwrap().to_string();

    let unread_before = c.send("GET", "/api/messages/unread-count", &bob_hdrs, &[]);
    assert_eq!(unread_before.status, 200);
    assert_eq!(unread_before.json()["requests"], json!(1));

    let accepted = c.send(
        "POST",
        &format!("/api/messages/requests/{thread_id}/accept"),
        &bob_hdrs,
        b"{}",
    );
    assert_eq!(accepted.status, 200, "accept dm: {}", accepted.text());
    assert_eq!(accepted.json()["thread"]["state"], json!("active"));

    let bob_reply = c.send(
        "POST",
        &format!("/api/messages/threads/{thread_id}/messages"),
        &bob_hdrs,
        r#"{"text":"반갑습니다! 작업 일정 공유해 주세요."}"#.as_bytes(),
    );
    assert_eq!(bob_reply.status, 201, "bob reply: {}", bob_reply.text());
    let bob_msg_id = bob_reply.json()["id"].as_str().unwrap().to_string();

    let reported = c.send(
        "POST",
        &format!("/api/messages/{bob_msg_id}/report"),
        &alice_hdrs,
        r#"{"reason":"other","details":"테스트 신고"}"#.as_bytes(),
    );
    assert_eq!(reported.status, 201, "report message: {}", reported.text());
    assert_eq!(reported.json()["status"], json!("open"));

    handle.shutdown();
}

#[test]
fn messaging_block_hides_candidate_and_blocks_offer_in_standalone_collab_hiring() {
    let storage = Arc::new(RustDbStorage::open_in_memory().expect("open mem rust db"));
    seed_user(storage.as_ref(), "h2-owner", "h2-owner@toonstudio.test", "user");
    seed_user(storage.as_ref(), "h2-cand", "h2-cand@toonstudio.test", "user");
    let app = Arc::new(CoreState::with_storage(base_config(), storage, "rust-db-in-memory"));
    let handle = start_server("127.0.0.1:0", app).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());

    let owner_cookie = login_cookie(&mut c, "h2-owner@toonstudio.test");
    let cand_cookie = login_cookie(&mut c, "h2-cand@toonstudio.test");
    let owner_hdrs = csrf_hdrs(&owner_cookie);
    let cand_hdrs = csrf_hdrs(&cand_cookie);

    let now = unix_timestamp_ms();
    let avail_body = json!({
        "startsAt": format_iso8601_utc(now.saturating_sub(60_000)),
        "endsAt": format_iso8601_utc(now + 15 * 86_400_000),
        "roles": ["color"], "tools": ["Clip Studio Paint"], "formats": ["PSD"],
        "capacity": 2, "minRate": 10000, "rateUnit": "cut",
        "discoverable": true, "notificationOptIn": true, "expectedRevision": 0
    })
    .to_string();
    assert_eq!(c.send("PUT", "/api/collaborations/hiring/availability/me", &cand_hdrs, avail_body.as_bytes()).status, 200);

    let post_body = sample_collab_post_body();
    let post = c.send("POST", "/api/collaborations/posts", &owner_hdrs, post_body.as_bytes());
    assert_eq!(post.status, 201, "post: {}", post.text());
    let post_id = post.json()["id"].as_str().unwrap().to_string();

    let starts_at = format_iso8601_utc(now + 3_600_000);
    let due_at = format_iso8601_utc(now + 10 * 86_400_000);
    let slot_body = sample_hiring_slot_body(&starts_at, &due_at, "Asia/Seoul");
    let slot = c.send("POST", &format!("/api/collaborations/hiring/posts/{post_id}/slots"), &owner_hdrs, slot_body.as_bytes());
    assert_eq!(slot.status, 201, "slot: {}", slot.text());
    let slot_id = slot.json()["id"].as_str().unwrap().to_string();

    let cands_url = format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/candidates");
    let before = c.send("GET", &cands_url, &owner_hdrs, &[]);
    assert_eq!(before.status, 200, "before block: {}", before.text());
    assert_eq!(before.json()["items"].as_array().unwrap().len(), 1);
    assert_eq!(before.json()["items"][0]["userId"], json!("h2-cand"));

    assert_eq!(c.send("POST", "/api/messages/blocks/h2-cand", &owner_hdrs, b"").status, 200);

    let after = c.send("GET", &cands_url, &owner_hdrs, &[]);
    assert_eq!(after.status, 200, "after block: {}", after.text());
    assert!(after.json()["items"].as_array().unwrap().is_empty());

    let offer_body = json!({
        "candidateId": "h2-cand", "expectedRevision": 1,
        "expiresAt": format_iso8601_utc(now + 3_600_000), "mutationId": random_uuid_v4()
    })
    .to_string();
    let offer = c.send("POST", &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/offers"), &owner_hdrs, offer_body.as_bytes());
    assert_eq!(offer.status, 409, "blocked candidate offer must fail 409: {}", offer.text());
    assert_eq!(offer.json()["code"], json!("hiring_candidate_ineligible"));

    handle.shutdown();
}
