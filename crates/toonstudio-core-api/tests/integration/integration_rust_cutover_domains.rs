//! 신규 Rust 이관 8개 도메인(`meeting`, `recruitment`, `admin-production-changes`,
//! `admin-workspace`, `studio-realtime-ticket`, `personal-cloud`, `fortune`,
//! `membership-operations`) 실소켓 HTTP/1.1 통합·보안·봉인 영속성·권위 단일화 검증.

#![forbid(unsafe_code)]


use crate::common::{base_config, signup_and_login, spawn_server, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::process::Command;
use std::sync::{Arc, MutexGuard, OnceLock};
use toonstudio_core_api::crypto::random_uuid_v4;
use toonstudio_core_api::http_server::start_server;
use toonstudio_core_api::routes::domain_store::DomainStore;
use toonstudio_core_api::routes::health::{MIGRATED_RUST_MODULES, REMAINING_NEST_MODULES};
use toonstudio_core_api::routes::strangler_proxy::identify_remaining_module_with_mode;
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

struct EnvRestore {
    // Drop 순서: Drop::drop이 saved를 먼저 원복한 뒤 빈 Vec이 drop되고 마지막에 _guard가 락을 해제한다.
    saved: Vec<(String, Option<String>)>,
    _guard: MutexGuard<'static, ()>,
}

impl EnvRestore {
    fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        let guard = crate::common::lock_process_env();
        let mut saved = Vec::with_capacity(pairs.len());
        for (k, v) in pairs {
            saved.push(((*k).to_string(), std::env::var(k).ok()));
            match v {
                Some(val) => std::env::set_var(k, val),
                None => std::env::remove_var(k),
            }
        }
        Self {
            saved,
            _guard: guard,
        }
    }
}

impl Drop for EnvRestore {
    fn drop(&mut self) {
        for (k, prev) in self.saved.drain(..).rev() {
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

#[test]
fn cutover_eight_domains_have_single_authority_in_inventory() {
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
        "admin-production-changes",
        "admin-workspace",
        "fortune",
        "meeting",
        "membership-operations",
        "personal-cloud",
        "recruitment",
        "studio-realtime-ticket",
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
}

#[test]
fn collab_hiring_public_gallery_rooms_media_503_and_team_flow() {
    let (_app, handle) = {
        let _env = EnvRestore::set(&[]);
        spawn_server(base_config())
    };
    let mut c = KeepAliveClient::connect(handle.addr());

    let gallery = c.send("GET", "/api/collaborations/career/gallery", &[], &[]);
    assert_eq!(gallery.status, 200, "public gallery: {}", gallery.text());
    assert!(gallery
        .header("cache-control")
        .is_some_and(|v| v.contains("no-store")));

    let unauth_teams = c.send("GET", "/api/collaborations/teams", &[], &[]);
    assert_eq!(unauth_teams.status, 401);

    let (cookie, _uid) = signup_and_login(&mut c, "hiring-owner@toonstudio.test");
    let (member_cookie, member_uid) = signup_and_login(&mut c, "hiring-member@toonstudio.test");
    let hdrs = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let member_hdrs = [
        ("Cookie", member_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let team_body = json!({ "name": "선화 스튜디오 팀" }).to_string();
    let created = c.send(
        "POST",
        "/api/collaborations/teams",
        &hdrs,
        team_body.as_bytes(),
    );
    assert_eq!(created.status, 201, "create team: {}", created.text());
    let team_id = created.json()["id"].as_str().expect("team id").to_string();

    let inv_body = json!({ "targetAccountId": member_uid }).to_string();
    let invited = c.send(
        "POST",
        &format!("/api/collaborations/teams/{team_id}/invitations"),
        &hdrs,
        inv_body.as_bytes(),
    );
    assert_eq!(invited.status, 201, "invite member: {}", invited.text());

    let accepted = c.send(
        "POST",
        &format!("/api/collaborations/teams/{team_id}/respond"),
        &member_hdrs,
        br#"{"accept":true,"inviteRevision":1}"#,
    );
    assert_eq!(accepted.status, 201, "accept invite: {}", accepted.text());

    let now_ms = toonstudio_core_api::crypto::unix_timestamp_ms();
    let room_body = json!({
        "title": "주간 콘티 미팅",
        "kind": "meeting",
        "applicationId": Value::Null,
        "teamId": team_id,
        "participantIds": [member_uid],
        "startsAt": toonstudio_core_api::crypto::format_iso8601_utc(now_ms + 60_000),
        "endsAt": toonstudio_core_api::crypto::format_iso8601_utc(now_ms + 3_600_000)
    })
    .to_string();
    let room = c.send(
        "POST",
        "/api/collaborations/rooms",
        &hdrs,
        room_body.as_bytes(),
    );
    assert_eq!(room.status, 201, "create room: {}", room.text());
    let room_id = room.json()["id"].as_str().expect("room id").to_string();

    let media = c.send(
        "POST",
        &format!("/api/collaborations/rooms/{room_id}/media"),
        &hdrs,
        br#"{"expectedEpoch":1}"#,
    );
    assert_eq!(media.status, 503, "room media must fail closed with 503");
    handle.shutdown();
}

#[test]
fn admin_production_changes_and_admin_workspace_auth_and_non_leakage() {
    let db = Arc::new(RustDbStorage::open_in_memory().expect("in-memory db"));
    seed_user(db.as_ref(), "adm-1", "adm@cutover.test", "admin");
    seed_user(db.as_ref(), "op-1", "op@cutover.test", "operator");
    let state = Arc::new(
        CoreState::try_with_storage(base_config(), db, "toonstudio-rust-db (in-memory-wal)")
            .expect("core state"),
    );
    let handle = start_server("127.0.0.1:0", state).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());

    // admin-production-changes: anon -> 401
    let anon_pc = c.send("GET", "/api/admin/production-changes", &[], &[]);
    assert_eq!(anon_pc.status, 401);

    // admin-workspace: anon -> 403 (contract)
    let anon_ws = c.send("GET", "/api/admin/workspaces/toonstudio", &[], &[]);
    assert_eq!(anon_ws.status, 403);

    let admin_cookie = login_cookie(&mut c, "adm@cutover.test");
    let op_cookie = login_cookie(&mut c, "op@cutover.test");
    let admin_hdrs = [
        ("Cookie", admin_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let op_hdrs = [
        ("Cookie", op_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    // operator read allowed (200), operator write forbidden (403)
    let op_list = c.send("GET", "/api/admin/production-changes", &op_hdrs, &[]);
    assert_eq!(op_list.status, 200, "op list: {}", op_list.text());
    let op_create = c.send(
        "POST",
        "/api/admin/production-changes",
        &op_hdrs,
        r#"{"mutationId":"m1","title":"운영 변경"}"#.as_bytes(),
    );
    assert_eq!(op_create.status, 403);

    // admin-workspace initial state must be non-leaking null
    let ws_init = c.send("GET", "/api/admin/workspaces/toonstudio", &admin_hdrs, &[]);
    assert_eq!(ws_init.status, 200, "ws init: {}", ws_init.text());
    assert_eq!(ws_init.json()["state"], Value::Null);

    // unconfigured capture storage fails closed with 503 after admin auth passes
    let boundary = "----ToonBoundary7MA4YWxkTrZu0gW";
    let png_1x1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];
    let mut mp = Vec::new();
    mp.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cap.png\"\r\nContent-Type: image/png\r\n\r\n").as_bytes());
    mp.extend_from_slice(png_1x1);
    mp.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let ct = format!("multipart/form-data; boundary={boundary}");
    let cap_hdrs = [
        ("Cookie", admin_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Content-Type", ct.as_str()),
    ];
    let cap_res = c.send(
        "POST",
        "/api/admin/production-changes/captures",
        &cap_hdrs,
        &mp,
    );
    assert_eq!(cap_res.status, 503, "unconfigured capture storage: {}", cap_res.text());
    handle.shutdown();
}

#[test]
fn fortune_and_membership_operations_end_to_end() {
    let db = Arc::new(RustDbStorage::open_in_memory().expect("in-memory db"));
    seed_user(db.as_ref(), "mem-adm", "memadm@cutover.test", "admin");
    seed_user(db.as_ref(), "mem-usr", "memusr@cutover.test", "user");
    let state = Arc::new(
        CoreState::try_with_storage(base_config(), db, "toonstudio-rust-db (in-memory-wal)")
            .expect("core state"),
    );
    let handle = start_server("127.0.0.1:0", state).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());

    let chars = c.send("GET", "/api/fortune/characters", &[], &[]);
    assert_eq!(chars.status, 200, "characters: {}", chars.text());
    let chars_json = chars.json();
    let char_count = chars_json
        .as_array()
        .or_else(|| chars_json.get("items").and_then(Value::as_array))
        .or_else(|| chars_json.get("characters").and_then(Value::as_array))
        .map(Vec::len);
    assert_eq!(char_count, Some(4), "characters json: {chars_json}");

    let caps = c.send("GET", "/api/fortune/capabilities", &[], &[]);
    assert_eq!(caps.status, 200);
    let cal = c.send("GET", "/api/fortune/calendar?month=2026-12", &[], &[]);
    assert_eq!(cal.status, 200, "calendar: {}", cal.text());
    let bad_q = c.send(
        "GET",
        "/api/fortune/calendar?month=2026-12&unknown=1",
        &[],
        &[],
    );
    assert_eq!(bad_q.status, 400);

    let zodiac = c.send("POST", "/api/fortune/source/zodiac", &[], br#"{"sign":"aries"}"#);
    assert_eq!(zodiac.status, 201);

    // membership-operations: anon -> 403
    let anon_mo = c.send("GET", "/api/membership/operations/overview", &[], &[]);
    assert_eq!(anon_mo.status, 403);

    let user_cookie = login_cookie(&mut c, "memusr@cutover.test");
    let user_hdrs = [
        ("Cookie", user_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let ov = c.send("GET", "/api/membership/operations/overview", &user_hdrs, &[]);
    assert_eq!(ov.status, 200, "overview: {}", ov.text());
    assert_eq!(ov.header("cache-control"), Some("private, no-store, max-age=0"));

    let missing_seen = c.send(
        "PATCH",
        "/api/membership/operations/notices/nonexistent/seen",
        &user_hdrs,
        b"{}",
    );
    assert_eq!(missing_seen.status, 200);
    assert_eq!(missing_seen.json(), json!({ "updated": false, "notice": null }));

    let non_staff_admin = c.send(
        "GET",
        "/api/admin/membership/operations/policy-history",
        &user_hdrs,
        &[],
    );
    assert_eq!(non_staff_admin.status, 403);

    let admin_cookie = login_cookie(&mut c, "memadm@cutover.test");
    let admin_hdrs = [
        ("Cookie", admin_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let history = c.send(
        "GET",
        "/api/admin/membership/operations/policy-history",
        &admin_hdrs,
        &[],
    );
    assert_eq!(history.status, 200, "policy-history: {}", history.text());
    handle.shutdown();
}

#[test]
fn realtime_ticket_and_personal_cloud_sealed_journal_end_to_end() {
    let _env = EnvRestore::set(&[
        ("STUDIO_REALTIME_TICKET_ENABLED", Some("true")),
        ("STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID", Some("cloudflare-realtime-v1")),
        ("STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER", Some("toonstudio-api")),
        ("STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE", Some("toonspectrum-realtime")),
        (
            "STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET",
            Some("realtime-ticket-hmac-secret-0123456789abcdef-valid"),
        ),
        (
            "PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY",
            Some("personal-cloud-enc-key-0123456789abcdef"),
        ),
        (
            "PERSONAL_CLOUD_OAUTH_STATE_SECRET",
            Some("personal-cloud-state-secret-0123456789abcdef"),
        ),
    ]);

    let dir = std::env::temp_dir().join(format!("toon-cutover-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("cutover.db");
    let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open file db"));
    let state = Arc::new(
        CoreState::try_with_storage(base_config(), db.clone(), db.backend_label())
            .expect("core state"),
    );
    let handle = start_server("127.0.0.1:0", state).expect("start server");
    let mut c = KeepAliveClient::connect(handle.addr());

    // Instant jam guest ticket (200 + 2-part HMAC ticket + strict headers)
    let jam_req = json!({
        "version": 1,
        "providerId": "cloudflare-realtime-v1",
        "sessionId": "sess-jam-1",
        "scope": { "workId": "work-instant-demo12-ab12", "roomId": "work-instant-demo12-ab12" },
        "workloads": ["presence"],
        "capabilities": ["presence.snapshot-v1", "presence.cursor-v1"]
    })
    .to_string();
    let jam_res = c.send(
        "POST",
        "/api/studio-realtime/tickets",
        &[("Origin", "https://www.toonstudio.cloud"), ("x-toonstudio-csrf", "1")],
        jam_req.as_bytes(),
    );
    assert_eq!(jam_res.status, 200, "jam ticket: {}", jam_res.text());
    assert_eq!(
        jam_res.header("cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(jam_res.header("referrer-policy"), Some("no-referrer"));
    let ticket = jam_res.json()["ticket"].as_str().expect("ticket").to_string();
    assert_eq!(ticket.split('.').count(), 2);

    // Personal cloud status + callback always clears cookie & 302 redirects
    let (cookie, _uid) = signup_and_login(&mut c, "cloud-user@toonstudio.test");
    let hdrs = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let pc_status = c.send("GET", "/api/personal-cloud/status", &hdrs, &[]);
    assert_eq!(pc_status.status, 200, "pc status: {}", pc_status.text());
    let cb = c.send(
        "GET",
        "/api/personal-cloud/oauth/google-drive/callback?error=access_denied",
        &hdrs,
        &[],
    );
    assert_eq!(cb.status, 302);
    assert!(cb
        .header("set-cookie")
        .is_some_and(|v| v.contains("Path=/api/personal-cloud/oauth")));

    // Verify DomainStore snapshot load path works cleanly for personal_cloud
    let _ = db.load("personal_cloud").expect("load personal_cloud snapshot");
    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn r2_env_without_db_path_fails_closed_and_status_cache_control_splits_by_auth() {
    // The env-mutating startup assertion must remain isolated from other tests:
    // CoreState::try_new reads these process variables while unrelated servers boot.
    const CHILD_MARKER: &str = "TOONSTUDIO_TEST_R2_MISSING_WAL_CHILD";
    const CHILD_PROOF: &str = "isolated R2 missing-WAL assertion passed";
    const CHILD_TEST: &str = "integration_rust_cutover_domains::r2_env_without_db_path_fails_closed_and_status_cache_control_splits_by_auth";
    if std::env::var_os(CHILD_MARKER).is_some() {
        assert!(std::env::args().any(|arg| arg == CHILD_TEST), "child marker requires exact test filter");
        assert!(RustDbStorage::open_from_env().is_err());
        assert!(CoreState::try_new(base_config()).is_err());
        println!("{CHILD_PROOF}");
        return;
    }
    let mut child = Command::new(std::env::current_exe().expect("integration test executable"))
        .args(["--exact", CHILD_TEST, "--nocapture"])
        .env(CHILD_MARKER, "1")
        .env_remove("TOONSTUDIO_RUST_DB_PATH")
        .env("TOONSTUDIO_RUST_DB_R2_ENDPOINT", "https://acct.r2.cloudflarestorage.com")
        .env("TOONSTUDIO_RUST_DB_R2_BUCKET", "toonstudio-prod")
        .env("TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID", "AKIA_SAMPLE")
        .env("TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY", "SECRET_SAMPLE")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .expect("isolated R2 startup test");
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if std::time::Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                panic!("isolated R2 startup test failed to exit before deadline");
            }
        }
    }
    let child = child.wait_with_output().expect("collect isolated R2 startup test");
    assert!(
        child.status.success() && String::from_utf8_lossy(&child.stdout).contains(CHILD_PROOF),
        "isolated startup assertion did not complete: {}",
        String::from_utf8_lossy(&child.stderr)
    );

    let (_app, handle) = {
        let _env = EnvRestore::set(&[]);
        spawn_server(base_config())
    };
    let mut c = KeepAliveClient::connect(handle.addr());
    for path in [
        "/api/studio-ai/status",
        "/api/studio-music/status",
        "/api/research/status",
    ] {
        let anon = c.send("GET", path, &[], &[]);
        assert_eq!(anon.status, 200);
        assert_eq!(
            anon.header("cache-control"),
            Some("public, max-age=15, s-maxage=30, stale-while-revalidate=120"),
            "anon cache-control mismatch for {path}"
        );
    }
    let (cookie, _uid) = signup_and_login(&mut c, "cache-split@toonstudio.test");
    for path in [
        "/api/studio-ai/status",
        "/api/studio-music/status",
        "/api/research/status",
    ] {
        let authed = c.send("GET", path, &[("Cookie", cookie.as_str())], &[]);
        assert_eq!(authed.status, 200);
        assert_eq!(
            authed.header("cache-control"),
            Some("private, no-store, max-age=0"),
            "authed cache-control mismatch for {path}"
        );
    }
    handle.shutdown();
}
