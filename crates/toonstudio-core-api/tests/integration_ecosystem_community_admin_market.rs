//! 순수 Rust 이관 4대 도메인(`studio-ecosystem`, `community`, `admin`, `creator-marketplace`)
//! 실소켓 HTTP/1.1 + SSE 스트리밍 + 교차 도메인 모더레이션 + AES-256-GCM 봉인 WAL 재기동 영속성
//! + 컨트롤러 인벤토리 단일 권위 통합 검증.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use toonstudio_core_api::crypto::{random_uuid_v4, sha256_hex};
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::routes::health::{MIGRATED_RUST_MODULES, REMAINING_NEST_MODULES};
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module_with_mode;
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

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

fn start_wal_server(db_path: &Path, seed: &[(&str, &str, &str)]) -> (ServerHandle, KeepAliveClient) {
    let storage = Arc::new(RustDbStorage::open_file(db_path).expect("open rust db"));
    for (id, email, role) in seed {
        seed_user(storage.as_ref(), id, email, role);
    }
    let state = CoreState::with_storage(base_config(), storage, "rust-db-file-wal");
    let handle = start_server("127.0.0.1:0", Arc::new(state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (handle, client)
}

#[test]
fn four_migrated_domains_and_two_remaining_modules_match_inventory_authority() {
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
    assert_eq!(MIGRATED_RUST_MODULES.len(), 62);
    assert_eq!(REMAINING_NEST_MODULES.len(), 0);

    for name in [
        "studio-ecosystem",
        "community",
        "admin",
        "creator-marketplace",
    ] {
        assert_eq!(
            MIGRATED_RUST_MODULES
                .iter()
                .filter(|(m, _)| *m == name)
                .count(),
            1
        );
        assert!(!REMAINING_NEST_MODULES.iter().any(|(m, _)| *m == name));
        let rows: Vec<_> = routes.iter().filter(|r| r["module"] == name).collect();
        assert!(!rows.is_empty(), "inventory has no routes for {name}");
        for row in rows {
            let path = row["route"].as_str().expect("route").to_ascii_lowercase();
            assert_eq!(
                identify_remaining_module_with_mode(&path, true),
                None,
                "standalone {path}"
            );
            assert_eq!(
                identify_remaining_module_with_mode(&path, false),
                Some(name),
                "hybrid {path}"
            );
        }
    }

    for migrated_final in ["education-lti", "production-collaboration"] {
        assert!(MIGRATED_RUST_MODULES
            .iter()
            .any(|(m, _)| *m == migrated_final));
        let rows: Vec<_> = routes
            .iter()
            .filter(|r| r["module"] == migrated_final)
            .collect();
        assert!(!rows.is_empty(), "inventory missing {migrated_final}");
        for row in rows {
            let path = row["route"].as_str().expect("route").to_ascii_lowercase();
            assert_eq!(
                identify_remaining_module_with_mode(&path, true),
                None,
                "standalone {path}"
            );
            assert_eq!(
                identify_remaining_module_with_mode(&path, false),
                Some(migrated_final),
                "hybrid {path}"
            );
        }
    }
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/commerce/orders", false),
        Some("commerce")
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/community/participation/status", true),
        None
    );
}

#[test]
fn studio_ecosystem_public_cache_sse_stream_and_sealed_wal_restart() {
    let dir = std::env::temp_dir().join(format!("toon-p11-eco-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("ecosystem.rdb");
    let email = "eco-owner@toonstudio.test";
    let (party_id, cert_id, cert_digest, guest_token);

    {
        let (handle, mut c) = start_wal_server(&db_path, &[("user-eco-1", email, "creator")]);

        // 1) 익명 공개 카탈로그 캐시 헤더 vs 인증 우회
        let pub_roles = c.send("GET", "/api/studio-ecosystem/rbac/roles", &[], &[]);
        assert_eq!(pub_roles.status, 200);
        let pub_cc = pub_roles.header("cache-control").unwrap_or("");
        assert!(pub_cc.contains("public") && pub_cc.contains("s-maxage=1800"), "{pub_cc}");
        assert_eq!(pub_roles.json()["roles"].as_array().map(Vec::len), Some(12));

        let cookie = login_cookie(&mut c, email);
        let auth_roles = c.send(
            "GET",
            "/api/studio-ecosystem/rbac/roles",
            &[("Cookie", &cookie)],
            &[],
        );
        assert_eq!(auth_roles.status, 200);
        assert!(
            auth_roles
                .header("cache-control")
                .unwrap_or("")
                .contains("no-store")
        );

        let hdrs = csrf_hdrs(&cookie);

        // 2) 광장 파티·메시지 생성
        let party = c.send(
            "POST",
            "/api/studio-ecosystem/plaza/parties",
            &hdrs,
            r#"{"title":"3D 배경 어시 급구","studioName":"스튜디오 아틀리에","budgetPerCutKrw":25000}"#.as_bytes(),
        );
        assert_eq!(party.status, 201, "{}", party.text());
        party_id = party.json()["partyId"].as_str().expect("partyId").to_string();

        // 3) 실소켓 TCP SSE 스트림 연결: 초기 heartbeat + 실시간 이벤트 수신
        let mut sse = TcpStream::connect(handle.addr()).expect("connect sse");
        sse.set_read_timeout(Some(Duration::from_secs(2))).expect("timeout");
        let req = format!(
            "GET /api/studio-ecosystem/events/stream HTTP/1.1\r\nHost: localhost\r\nCookie: {cookie}\r\nAccept: text/event-stream\r\n\r\n"
        );
        sse.write_all(req.as_bytes()).expect("write sse req");
        sse.flush().expect("flush");

        let mut head_buf = Vec::new();
        let mut tmp = [0u8; 1024];
        while !String::from_utf8_lossy(&head_buf).contains("event: heartbeat") {
            let n = sse.read(&mut tmp).expect("read initial sse");
            assert!(n > 0, "sse closed prematurely");
            head_buf.extend_from_slice(&tmp[..n]);
        }
        let initial_text = String::from_utf8_lossy(&head_buf);
        assert!(initial_text.contains("text/event-stream"), "{initial_text}");
        assert!(initial_text.contains("event: heartbeat"), "{initial_text}");

        // 공개 광장 메시지 발행 -> SSE 스트림으로 실시간 푸시 확인
        let msg = c.send(
            "POST",
            "/api/studio-ecosystem/plaza/messages",
            &hdrs,
            r#"{"text":"실시간 SSE 브로드캐스트 테스트"}"#.as_bytes(),
        );
        assert_eq!(msg.status, 201, "{}", msg.text());

        let mut live_buf = Vec::new();
        while !String::from_utf8_lossy(&live_buf).contains("plaza.message_posted") {
            let n = sse.read(&mut tmp).expect("read live sse event");
            assert!(n > 0, "sse closed before live event");
            live_buf.extend_from_slice(&tmp[..n]);
        }
        let live_text = String::from_utf8_lossy(&live_buf);
        assert!(live_text.contains("id: evt-"), "{live_text}");
        drop(sse);

        // 4) 권리 확인서 + 게스트 링크 + BYOK 마스킹
        let cert = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/rights-certificate",
            &hdrs,
            r#"{"workTitle":"웹툰 1화","episodeLabel":"EP01","creatorName":"작가","zeroUnauthorizedAiConfirmed":true,"verifiedAssets":[{"assetName":"bg.glb","category":"3d-bg","licenseType":"CC0","licenseVerified":true}]}"#.as_bytes(),
        );
        assert_eq!(cert.status, 201, "{}", cert.text());
        cert_id = cert.json()["certificateId"].as_str().expect("certId").to_string();
        cert_digest = cert.json()["sha256Digest"].as_str().expect("digest").to_string();

        let gl = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/guest-links",
            &hdrs,
            br#"{"workspaceId":"ws-eco-01","episodeCutLabel":"EP01-C04","ttlHours":24}"#,
        );
        assert_eq!(gl.status, 201, "{}", gl.text());
        guest_token = gl.json()["token"].as_str().expect("token").to_string();
        assert!(guest_token.starts_with("grv_"));

        let pin = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/guest-links/pins",
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
            json!({ "token": guest_token, "cutNumber": 4, "noteKo": "말풍선 간격 조정" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(pin.status, 201, "{}", pin.text());

        drop(c);
        handle.shutdown();
    }

    // 5) 재기동 후 봉인 WAL 복원 검증
    {
        let (handle, mut c) = start_wal_server(&db_path, &[]);
        let parties = c.send("GET", "/api/studio-ecosystem/plaza/parties", &[], &[]);
        assert_eq!(parties.status, 200);
        assert!(parties.json()["parties"]
            .as_array()
            .expect("parties")
            .iter()
            .any(|p| p["partyId"] == json!(party_id)));

        let verify = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/rights-certificate/verify",
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
            json!({ "certificateId": cert_id, "digest": cert_digest })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(verify.status, 201, "{}", verify.text());
        assert_eq!(verify.json()["valid"], json!(true));

        let session = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/guest-links/session",
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
            json!({ "token": guest_token }).to_string().as_bytes(),
        );
        assert_eq!(session.status, 201, "{}", session.text());
        assert!(session.json().get("token").is_none());
        assert_eq!(session.json()["pins"].as_array().map(Vec::len), Some(1));

        drop(c);
        handle.shutdown();
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn community_admin_cross_domain_moderation_csv_and_wal_restart() {
    let dir = std::env::temp_dir().join(format!("toon-p11-com-adm-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("com_adm.rdb");
    let user_email = "member-com@toonstudio.test";
    let op_email = "operator-adm@toonstudio.test";
    let admin_email = "admin-adm@toonstudio.test";
    let (post_id, report_id);

    {
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("user-com-1", user_email, "user"),
                ("user-op-1", op_email, "operator"),
                ("user-adm-1", admin_email, "admin"),
            ],
        );

        // 0) standalone capabilities 승격 확인
        let caps = c.send("GET", "/api/health/capabilities", &[], &[]);
        assert_eq!(caps.status, 200);
        assert_eq!(caps.json()["capabilities"]["communityRead"], json!("available"));
        assert_eq!(caps.json()["capabilities"]["communityWrite"], json!("available"));
        assert_eq!(caps.json()["capabilities"]["marketplaceRead"], json!("available"));

        // 1) 익명 /api/community/boards 공개 캐시 vs 인증 private, no-store
        let pub_boards = c.send("GET", "/api/community/boards", &[], &[]);
        assert_eq!(pub_boards.status, 200);
        let pub_cc = pub_boards.header("cache-control").unwrap_or("");
        assert!(pub_cc.contains("public") && pub_cc.contains("s-maxage=600"), "{pub_cc}");

        let user_cookie = login_cookie(&mut c, user_email);
        let auth_boards = c.send(
            "GET",
            "/api/community/boards",
            &[("Cookie", &user_cookie)],
            &[],
        );
        assert_eq!(auth_boards.status, 200);
        assert!(auth_boards.header("cache-control").unwrap_or("").contains("private"));

        // 2) Admin fail-closed: 익명 403, 일반 user 403
        assert_eq!(c.send("GET", "/api/admin/me", &[], &[]).status, 403);
        assert_eq!(
            c.send("GET", "/api/admin/me", &[("Cookie", &user_cookie)], &[]).status,
            403
        );

        // 3) 마켓 예약 ID 전역 경계 차단 (/api/me/review 및 /api/reviews/:id/replies)
        let user_hdrs = csrf_hdrs(&user_cookie);
        let blocked_me = c.send(
            "POST",
            "/api/me/review",
            &user_hdrs,
            r#"{"titleId":"toonspectrum:market-package:abc","rating":5,"text":"우회 시도"}"#.as_bytes(),
        );
        assert_eq!(blocked_me.status, 400);
        let blocked_rev = c.send(
            "GET",
            "/api/reviews/market-review:123/replies",
            &[("Cookie", &user_cookie)],
            &[],
        );
        assert_eq!(blocked_rev.status, 400);

        // 4) 커뮤니티 카페 + 게시글 + 신고 생성
        let cafe = c.send(
            "POST",
            "/api/community/cafes",
            &user_hdrs,
            r#"{"name":"웹툰 배경 모임","slug":"bg-club","description":"배경 3D 스터디 카페입니다.","kind":"study"}"#.as_bytes(),
        );
        assert_eq!(cafe.status, 201, "{}", cafe.text());

        let post = c.send(
            "POST",
            "/api/community/posts",
            &user_hdrs,
            r#"{"scope":"cafe","targetId":"bg-club","targetLabel":"웹툰 배경 모임","title":"첫 배경 공유","text":"조명 세팅과 카메라 앵글을 공유합니다."}"#.as_bytes(),
        );
        assert_eq!(post.status, 201, "{}", post.text());
        post_id = post.json()["id"].as_str().expect("post id").to_string();

        let report = c.send(
            "POST",
            &format!("/api/community/posts/{post_id}/reports"),
            &user_hdrs,
            r#"{"reason":"스팸 홍보 문구가 포함된 게시글입니다."}"#.as_bytes(),
        );
        assert_eq!(report.status, 201, "{}", report.text());

        // 5) Operator: 조회/모더레이션 허용, 고위험 POST /api/admin/config 차단(403)
        let op_cookie = login_cookie(&mut c, op_email);
        let op_hdrs = csrf_hdrs(&op_cookie);
        let op_me = c.send("GET", "/api/admin/me", &[("Cookie", &op_cookie)], &[]);
        assert_eq!(op_me.status, 200);
        assert_eq!(op_me.json()["role"], json!("operator"));

        let op_cfg = c.send("POST", "/api/admin/config", &op_hdrs, br#"{"showCovers":false}"#);
        assert_eq!(op_cfg.status, 403);

        // 교차 도메인 브리지: /api/admin/community/posts 및 /api/admin/reports 실시간 조회
        let adm_posts = c.send(
            "GET",
            "/api/admin/community/posts",
            &[("Cookie", &op_cookie)],
            &[],
        );
        assert_eq!(adm_posts.status, 200, "{}", adm_posts.text());
        assert!(adm_posts.json()["items"]
            .as_array()
            .expect("items")
            .iter()
            .any(|p| p["id"] == json!(post_id)));

        let adm_reports = c.send(
            "GET",
            "/api/admin/reports?status=pending",
            &[("Cookie", &op_cookie)],
            &[],
        );
        assert_eq!(adm_reports.status, 200, "{}", adm_reports.text());
        report_id = adm_reports.json()["items"]
            .as_array()
            .expect("reports")
            .iter()
            .find(|r| r["targetId"] == json!(post_id))
            .and_then(|r| r["id"].as_str())
            .expect("live fanpost report visible in admin")
            .to_string();

        let resolved = c.send(
            "POST",
            &format!("/api/admin/reports/{report_id}/resolve"),
            &op_hdrs,
            r#"{"action":"resolve","note":"검토 완료"}"#.as_bytes(),
        );
        assert_eq!(resolved.status, 201, "{}", resolved.text());
        let dup_resolve = c.send(
            "POST",
            &format!("/api/admin/reports/{report_id}/resolve"),
            &op_hdrs,
            br#"{"action":"dismiss"}"#,
        );
        assert_eq!(dup_resolve.status, 409);
        assert_eq!(dup_resolve.json()["code"], json!("report_already_processed"));

        // 6) Admin: 고위험 config + CSV(BOM 유무) + cloud-workboard 낙관적 락
        let adm_cookie = login_cookie(&mut c, admin_email);
        let adm_hdrs = csrf_hdrs(&adm_cookie);
        let cfg = c.send(
            "POST",
            "/api/admin/config",
            &adm_hdrs,
            br#"{"showCovers":false}"#,
        );
        assert_eq!(cfg.status, 201, "{}", cfg.text());
        assert_eq!(cfg.json()["showCovers"], json!(false));

        let users_csv = c.send(
            "GET",
            "/api/admin/users/export/csv",
            &[("Cookie", &adm_cookie)],
            &[],
        );
        assert_eq!(users_csv.status, 200);
        assert!(users_csv.body.starts_with(&[0xEF, 0xBB, 0xBF]), "users csv must include UTF-8 BOM");

        let rev_csv = c.send(
            "GET",
            "/api/admin/revenue/export/csv",
            &[("Cookie", &adm_cookie)],
            &[],
        );
        assert_eq!(rev_csv.status, 200);
        assert!(!rev_csv.body.starts_with(&[0xEF, 0xBB, 0xBF]), "revenue csv must omit BOM");

        // Operator cloud-workboard GET 차단(403)
        assert_eq!(
            c.send("GET", "/api/admin/cloud-workboard", &[("Cookie", &op_cookie)], &[])
                .status,
            403
        );
        let wb_get = c.send(
            "GET",
            "/api/admin/cloud-workboard",
            &[("Cookie", &adm_cookie)],
            &[],
        );
        assert_eq!(wb_get.status, 200);
        assert_eq!(wb_get.json()["revision"], json!(0));

        drop(c);
        handle.shutdown();
    }

    // 7) 재기동 후 봉인 WAL 복원 검증
    {
        let (handle, mut c) = start_wal_server(&db_path, &[]);
        let adm_cookie = login_cookie(&mut c, admin_email);
        let logs = c.send(
            "GET",
            "/api/admin/audit-logs",
            &[("Cookie", &adm_cookie)],
            &[],
        );
        assert_eq!(logs.status, 200);
        let items = logs.json()["items"].as_array().expect("audit logs").clone();
        assert!(items.iter().any(|e| e["action"] == json!("CONFIG_UPDATE")));
        assert!(items
            .iter()
            .any(|e| e["action"] == json!("FAN_POST_REPORT_RESOLVE")));

        let post_after = c.send("GET", &format!("/api/community/posts/{post_id}"), &[], &[]);
        assert_eq!(post_after.status, 200);
        assert_eq!(post_after.json()["id"], json!(post_id));

        drop(c);
        handle.shutdown();
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn creator_marketplace_publish_library_social_curation_ai_and_wal_restart() {
    let dir = std::env::temp_dir().join(format!("toon-p11-mkt-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("marketplace.rdb");
    let pub_email = "mkt-pub@toonstudio.test";
    let buyer_email = "mkt-buyer@toonstudio.test";
    let admin_email = "mkt-admin@toonstudio.test";
    let (resource_id, review_id);

    let entry_payload = json!({
        "schemaVersion": 1,
        "resourceKind": "brush",
        "runtime": "studio-brush-v1",
        "definition": { "snapshot": { "presetId": "ink-pen", "size": 6 } },
    });
    let entry_canon = r#"{"definition":{"snapshot":{"presetId":"ink-pen","size":6}},"resourceKind":"brush","runtime":"studio-brush-v1","schemaVersion":1}"#;
    let entry_sha = sha256_hex(entry_canon.as_bytes());
    let manifest = json!({
        "schemaVersion": 1,
        "packageId": "atelier-gpen-pack",
        "kind": "brush",
        "name": "아틀리에 G펜 브러시 팩",
        "description": "웹툰 선화에 최적화된 결정론 브러시 프리셋입니다.",
        "resourceVersion": "1.0.0",
        "minimumStudioVersion": "0.1.0",
        "license": "cc0-1.0",
        "attributionText": "",
        "containsAi": false,
        "rightsConfirmed": true,
        "provenance": { "origin": "original", "authoredByPublisher": true },
        "compatibility": { "engines": ["canvas2d"] },
        "tags": ["브러시", "선화", "잉크"],
        "entries": [{
            "id": "atelier-gpen-pack/main",
            "kind": "brush",
            "name": "선화 펜",
            "delivery": {
                "mode": "portable-json",
                "mediaType": "application/vnd.toonstudio.brush+json",
                "payload": entry_payload,
                "byteSize": entry_canon.len(),
                "sha256": entry_sha,
            },
        }],
    });

    {
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("user-mkt-pub", pub_email, "creator"),
                ("user-mkt-buyer", buyer_email, "user"),
                ("user-mkt-admin", admin_email, "admin"),
            ],
        );

        let pub_cookie = login_cookie(&mut c, pub_email);
        let pub_hdrs = csrf_hdrs(&pub_cookie);
        let created = c.send(
            "POST",
            "/api/creator/marketplace/resources",
            &pub_hdrs,
            manifest.to_string().as_bytes(),
        );
        assert_eq!(created.status, 201, "{}", created.text());
        resource_id = created.json()["id"].as_str().expect("res id").to_string();
        let manifest_hash = created.json()["manifestHash"]
            .as_str()
            .expect("manifestHash")
            .to_string();

        // 구매자 획득 -> 설치 확인 -> 리뷰 작성
        let buyer_cookie = login_cookie(&mut c, buyer_email);
        let buyer_hdrs = csrf_hdrs(&buyer_cookie);
        let acq = c.send(
            "POST",
            &format!("/api/creator/marketplace/library/acquisitions/{resource_id}"),
            &buyer_hdrs,
            b"{}",
        );
        assert_eq!(acq.status, 200, "{}", acq.text());
        let acq_json = acq.json();
        let logical_pack_id = acq_json["item"]["logicalPackId"]
            .as_str()
            .or_else(|| acq_json["logicalPackId"].as_str())
            .expect("logicalPackId")
            .to_string();

        // 설치 확인 전 리뷰 시도 -> 403
        let pre_rev = c.send(
            "PUT",
            &format!("/api/creator/marketplace/resources/{resource_id}/review"),
            &buyer_hdrs,
            r#"{"rating":5,"title":"좋아요","content":"선화가 부드럽습니다."}"#.as_bytes(),
        );
        assert_eq!(pre_rev.status, 403);

        let inst = c.send(
            "POST",
            &format!("/api/creator/marketplace/library/install-confirmations/{resource_id}"),
            &buyer_hdrs,
            json!({
                "schemaVersion": 1,
                "logicalPackId": logical_pack_id,
                "packageFingerprint": manifest_hash,
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(inst.status, 200, "{}", inst.text());

        let rev = c.send(
            "PUT",
            &format!("/api/creator/marketplace/resources/{resource_id}/review"),
            &buyer_hdrs,
            r#"{"rating":5,"title":"선화 최고","content":"필압 반응이 깔끔합니다.","tags":["lineart"]}"#.as_bytes(),
        );
        assert_eq!(rev.status, 200, "{}", rev.text());
        review_id = rev.json()["viewer"]["myReviewId"]
            .as_str()
            .expect("review id")
            .to_string();

        // 리뷰 첨부: 환경변수 미설정 시 fail-closed 503
        let intent = c.send(
            "POST",
            &format!("/api/creator/marketplace/resources/{resource_id}/review-attachments/intents"),
            &buyer_hdrs,
            json!({ "operationId": random_uuid_v4() }).to_string().as_bytes(),
        );
        assert_eq!(intent.status, 503);
        assert_eq!(intent.json()["code"], json!("review_photos_unavailable"));

        // 관리자 큐레이션 + 낙관적 락 409
        let adm_cookie = login_cookie(&mut c, admin_email);
        let adm_hdrs = csrf_hdrs(&adm_cookie);
        let cur = c.send(
            "PATCH",
            &format!("/api/creator/marketplace/reviews/{review_id}/curation"),
            &adm_hdrs,
            r#"{"placement":"featured","expectedRevision":0,"reason":"실사용 검증 후기"}"#.as_bytes(),
        );
        assert_eq!(cur.status, 200, "{}", cur.text());
        let cur_conflict = c.send(
            "PATCH",
            &format!("/api/creator/marketplace/reviews/{review_id}/curation"),
            &adm_hdrs,
            r#"{"placement":"normal","expectedRevision":0,"reason":"구 리비전"}"#.as_bytes(),
        );
        assert_eq!(cur_conflict.status, 409);
        assert_eq!(
            cur_conflict.json()["code"],
            json!("market_review_curation_conflict")
        );

        // AI 추천: 익명 401, idempotency-key 누락 400, 정상 200
        assert_eq!(
            c.send(
                "POST",
                "/api/creator/marketplace/resources/recommendations",
                &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
                r#"{"brief":"선화 브러시","filters":{},"dataClass":"public","transmissionConfirmed":true}"#.as_bytes(),
            )
            .status,
            401
        );
        let missing_idem = c.send(
            "POST",
            "/api/creator/marketplace/resources/recommendations",
            &buyer_hdrs,
            r#"{"brief":"선화 브러시","filters":{},"dataClass":"public","transmissionConfirmed":true}"#.as_bytes(),
        );
        assert_eq!(missing_idem.status, 400);
        let idem_key = random_uuid_v4();
        let rec = c.send(
            "POST",
            "/api/creator/marketplace/resources/recommendations",
            &[
                ("Origin", "http://localhost:5173"),
                ("x-toonstudio-csrf", "1"),
                ("Cookie", &buyer_cookie),
                ("idempotency-key", &idem_key),
            ],
            r#"{"brief":"선화 브러시","filters":{},"dataClass":"public","transmissionConfirmed":true}"#.as_bytes(),
        );
        assert_eq!(rec.status, 200, "{}", rec.text());
        assert_eq!(rec.json()["source"], json!("ai"));

        drop(c);
        handle.shutdown();
    }

    // 재기동 후 마켓플레이스 WAL 복원 확인
    {
        let (handle, mut c) = start_wal_server(&db_path, &[]);
        let fetched = c.send(
            "GET",
            &format!("/api/creator/marketplace/resources/{resource_id}"),
            &[],
            &[],
        );
        assert_eq!(fetched.status, 200);
        assert_eq!(fetched.json()["id"], json!(resource_id));

        let social = c.send(
            "GET",
            &format!("/api/creator/marketplace/resources/{resource_id}/social"),
            &[],
            &[],
        );
        assert_eq!(social.status, 200);
        assert_eq!(social.json()["stats"]["totalCount"], json!(1));
        assert!(social.json()["reviews"]
            .as_array()
            .expect("reviews")
            .iter()
            .any(|r| r["id"] == json!(review_id)));

        drop(c);
        handle.shutdown();
    }

    let _ = fs::remove_dir_all(&dir);
}
