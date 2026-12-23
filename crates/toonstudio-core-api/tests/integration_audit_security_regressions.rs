//! 독립 감사 보완(`H-1`, `H-2`, `H-4`, `H-5`, `M-1`, `M-6`, `M-9`) 실소켓 HTTP/1.1 + SSE + WAL 통합 회귀 테스트.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use toonstudio_core_api::crypto::{random_uuid_v4, sha256_hex};
use toonstudio_core_api::http_server::{start_server, ServerHandle};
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

fn start_wal_server_with_state(
    db_path: &Path,
    seed: &[(&str, &str, &str)],
) -> (Arc<CoreState>, ServerHandle, KeepAliveClient) {
    let storage = Arc::new(RustDbStorage::open_file(db_path).expect("open rust db"));
    for (id, email, role) in seed {
        seed_user(storage.as_ref(), id, email, role);
    }
    let mut cfg = base_config();
    cfg.allow_local_auto_verify_signup = true;
    let state = Arc::new(CoreState::with_storage(cfg, storage, "rust-db-file-wal"));
    let handle = start_server("127.0.0.1:0", Arc::clone(&state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (state, handle, client)
}

fn start_wal_server(db_path: &Path, seed: &[(&str, &str, &str)]) -> (ServerHandle, KeepAliveClient) {
    let (_state, handle, client) = start_wal_server_with_state(db_path, seed);
    (handle, client)
}

#[test]
fn h1_h2_global_revoke_new_signup_and_cross_domain_role_demotion_persist_over_wal() {
    let db_path = std::env::temp_dir().join(format!(
        "toon-audit-h1h2-{}.rdb",
        random_uuid_v4()
    ));
    let _ = fs::remove_file(&db_path);
    let _ = fs::remove_file(db_path.with_extension("rdb.wal"));

    let admin1_email = "adm1@example.com";
    let admin2_email = "adm2@example.com";
    let new_user_email = "post-revoke-new@example.com";
    let old_user_email = "pre-revoke-old@example.com";

    {
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("adm-1", admin1_email, "admin"),
                ("adm-2", admin2_email, "admin"),
                ("usr-old", old_user_email, "user"),
            ],
        );

        let adm1_cookie = login_cookie(&mut c, admin1_email);
        let old_cookie = login_cookie(&mut c, old_user_email);
        assert_eq!(
            c.send("GET", "/api/me", &[("Cookie", &old_cookie)], &[]).status,
            200
        );

        // H-1: 전역 세션 무효화 2회 연속 수행 후 기존 토큰 거부, 재로그인 및 신규 가입 정상
        let rev1 = c.send(
            "POST",
            "/api/admin/system/revoke-sessions",
            &csrf_hdrs(&adm1_cookie),
            b"{}",
        );
        assert_eq!(rev1.status, 201, "{}", rev1.text());
        assert_eq!(
            c.send("GET", "/api/me", &[("Cookie", &old_cookie)], &[]).status,
            401
        );

        let adm1_cookie_v2 = login_cookie(&mut c, admin1_email);
        let rev2 = c.send(
            "POST",
            "/api/admin/system/revoke-sessions",
            &csrf_hdrs(&adm1_cookie_v2),
            b"{}",
        );
        assert_eq!(rev2.status, 201, "{}", rev2.text());

        let reg = c.send(
            "POST",
            "/api/auth/signup",
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")],
            json!({
                "email": new_user_email,
                "password": test_passphrase(),
                "name": "신규가입자"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(reg.status, 201, "{}", reg.text());
        let new_cookie = login_cookie(&mut c, new_user_email);
        assert_eq!(
            c.send("GET", "/api/me", &[("Cookie", &new_cookie)], &[]).status,
            200
        );

        // H-2: adm-2를 user로 강등 -> 재로그인 후 commerce 관리자 설정(타 도메인) 즉시 403
        let adm1_cookie_v3 = login_cookie(&mut c, admin1_email);
        let demote = c.send(
            "POST",
            "/api/admin/users/adm-2/role",
            &csrf_hdrs(&adm1_cookie_v3),
            br#"{"role":"user"}"#,
        );
        assert_eq!(demote.status, 201, "{}", demote.text());

        let adm2_relogin = login_cookie(&mut c, admin2_email);
        let commerce_admin = c.send(
            "GET",
            "/api/admin/commerce/settings",
            &[("Cookie", &adm2_relogin)],
            &[],
        );
        assert_eq!(commerce_admin.status, 403, "{}", commerce_admin.text());

        drop(c);
        handle.shutdown();
    }

    // WAL 재기동 후에도 min_session_version 바닥 및 강등 역할이 영속 유지되어야 함
    {
        let (handle, mut c) = start_wal_server(&db_path, &[]);
        let new_cookie_after = login_cookie(&mut c, new_user_email);
        assert_eq!(
            c.send("GET", "/api/me", &[("Cookie", &new_cookie_after)], &[])
                .status,
            200
        );
        let adm2_after = login_cookie(&mut c, admin2_email);
        assert_eq!(
            c.send(
                "GET",
                "/api/admin/commerce/settings",
                &[("Cookie", &adm2_after)],
                &[],
            )
            .status,
            403
        );
        drop(c);
        handle.shutdown();
    }

    let _ = fs::remove_file(&db_path);
    let _ = fs::remove_file(db_path.with_extension("rdb.wal"));
}

#[test]
fn h4_h5_m1_m6_m9_cross_workspace_me_boundary_sse_cleanup_and_sealed_market() {
    let db_path = std::env::temp_dir().join(format!(
        "toon-audit-sec-{}.rdb",
        random_uuid_v4()
    ));
    let _ = fs::remove_file(&db_path);
    let _ = fs::remove_file(db_path.with_extension("rdb.wal"));

    let owner_a = "owner-a@example.com";
    let owner_b = "owner-b@example.com";
    let admin_email = "market-adm@example.com";
    let resource_id: String;

    {
        let (_state, handle, mut c) = start_wal_server_with_state(
            &db_path,
            &[
                ("usr-a", owner_a, "creator"),
                ("usr-b", owner_b, "creator"),
                ("usr-m-adm", admin_email, "admin"),
            ],
        );
        let cookie_a = login_cookie(&mut c, owner_a);
        let cookie_adm = login_cookie(&mut c, admin_email);
        let hdrs_a = csrf_hdrs(&cookie_a);
        let hdrs_adm = csrf_hdrs(&cookie_adm);

        // H-4: 관리자 설정 ws-b BYOK 정책에 대해 비소유자 usr-a가 탈취 시도 -> 403
        let set_b = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/byok/ws-b",
            &hdrs_adm,
            br#"{"provider":"openai","keyTailHint":"hint-b-5678","enabled":true}"#,
        );
        assert_eq!(set_b.status, 201, "{}", set_b.text());

        let hijack = c.send(
            "POST",
            "/api/studio-ecosystem/handoff/byok/ws-b",
            &hdrs_a,
            br#"{"provider":"openai","keyTailHint":"hint-hijack-9999","enabled":true}"#,
        );
        assert_eq!(hijack.status, 403, "{}", hijack.text());
        let read_hijack = c.send(
            "GET",
            "/api/studio-ecosystem/handoff/byok/ws-b",
            &[("Cookie", &cookie_a)],
            &[],
        );
        assert_eq!(read_hijack.status, 403, "{}", read_hijack.text());

        // H-5: 선행 공백/대문자 마켓 예약 ID로 /api/me/collection 및 /api/me/merge 우회 차단(400)
        let bad_col = c.send(
            "POST",
            "/api/me/collection",
            &hdrs_a,
            br#"{"action":"toggle","titleId":" TOONSPECTRUM:MARKET-PACKAGE:abc "}"#,
        );
        assert_eq!(bad_col.status, 400, "{}", bad_col.text());

        let bad_merge_likes = c.send(
            "POST",
            "/api/me/merge",
            &hdrs_a,
            br#"{"likedReviews":{" MARKET-REVIEW:rev-1 ":true}}"#,
        );
        assert_eq!(bad_merge_likes.status, 400, "{}", bad_merge_likes.text());

        let bad_merge_cols = c.send(
            "POST",
            "/api/me/merge",
            &hdrs_a,
            r#"{"collections":[{"id":"col-1","name":"찜","titleIds":[" toonspectrum:market-package:xyz "]}]}"#
                .as_bytes(),
        );
        assert_eq!(bad_merge_cols.status, 400, "{}", bad_merge_cols.text());

        // M-1: SSE 6회 연속 연결/종료해도 25초 하트비트 대기 없이 즉시 슬롯 회수 (503 없음)
        for idx in 0..6 {
            let mut s = TcpStream::connect(handle.addr()).expect("sse connect");
            s.set_read_timeout(Some(Duration::from_millis(800))).ok();
            let req_raw = format!(
                "GET /api/studio-ecosystem/events/stream HTTP/1.1\r\nHost: localhost\r\nCookie: {cookie_a}\r\nConnection: close\r\n\r\n"
            );
            s.write_all(req_raw.as_bytes()).expect("write sse");
            let mut buf = [0_u8; 512];
            let n = s.read(&mut buf).expect("read sse head");
            let head = String::from_utf8_lossy(&buf[..n]);
            assert!(
                head.starts_with("HTTP/1.1 200"),
                "sse attempt {idx} got: {head}"
            );
            drop(s);
            std::thread::sleep(Duration::from_millis(120));
        }

        // M-6 & M-9a: 마켓 퍼블리시 + 콜론 키(`usr-a:ink-pack`) 커머스 가격 설정 + 가격순 공개 조회 + 봉인 WAL 재기동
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
            "packageId": "ink-pack",
            "kind": "brush",
            "name": "정밀 펜 브러시 팩",
            "description": "선화용 커스텀 브러시 프리셋입니다.",
            "resourceVersion": "1.0.0",
            "minimumStudioVersion": "0.1.0",
            "license": "cc0-1.0",
            "attributionText": "",
            "containsAi": false,
            "rightsConfirmed": true,
            "provenance": { "origin": "original", "authoredByPublisher": true },
            "compatibility": { "engines": ["canvas2d"] },
            "tags": ["브러시", "선화"],
            "entries": [{
                "id": "ink-pack/main",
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
        let pub_res = c.send(
            "POST",
            "/api/creator/marketplace/resources",
            &hdrs_a,
            manifest.to_string().as_bytes(),
        );
        assert_eq!(pub_res.status, 201, "{}", pub_res.text());
        resource_id = pub_res.json()["id"].as_str().expect("res id").to_string();

        let mon_on = c.send(
            "PATCH",
            "/api/admin/commerce/settings",
            &hdrs_adm,
            br#"{"monetizationEnabled":true,"billingMode":"paid"}"#,
        );
        assert_eq!(mon_on.status, 200, "{}", mon_on.text());

        let set_price = c.send(
            "PATCH",
            "/api/admin/commerce/market/usr-a:ink-pack/price",
            &hdrs_adm,
            br#"{"priceKrw":12000,"purchasable":true}"#,
        );
        assert_eq!(set_price.status, 200, "{}", set_price.text());

        let mut cursor: Option<String> = None;
        let mut found: Option<Value> = None;
        for _ in 0..25 {
            let path = match cursor.as_deref() {
                Some(cur) => format!(
                    "/api/creator/marketplace/resources?sort=priceAsc&limit=20&cursor={cur}"
                ),
                None => "/api/creator/marketplace/resources?sort=priceAsc&limit=20".to_string(),
            };
            let list_sorted = c.send("GET", &path, &[], &[]);
            assert_eq!(list_sorted.status, 200, "{}", list_sorted.text());
            let body = list_sorted.json();
            let items = body["items"].as_array().cloned().unwrap_or_default();
            if let Some(hit) = items
                .into_iter()
                .find(|item| item["id"] == Value::String(resource_id.clone()))
            {
                found = Some(hit);
                break;
            }
            cursor = body["nextCursor"].as_str().map(str::to_string);
            if cursor.is_none() {
                break;
            }
        }
        let found = found.expect("published resource in priceAsc list");
        assert_eq!(found["catalog"]["priceKrw"], json!(12_000));

        drop(c);
        handle.shutdown();
    }

    // M-9a: AES-256-GCM 봉인된 CreatorMarketplaceLedger WAL 재기동 복구 확인
    {
        let (handle, mut c) = start_wal_server(&db_path, &[]);
        let detail = c.send(
            "GET",
            &format!("/api/creator/marketplace/resources/{resource_id}"),
            &[],
            &[],
        );
        assert_eq!(detail.status, 200, "{}", detail.text());
        assert_eq!(detail.json()["packageId"], json!("ink-pack"));
        drop(c);
        handle.shutdown();
    }

    let _ = fs::remove_file(&db_path);
    let _ = fs::remove_file(db_path.with_extension("rdb.wal"));
}
