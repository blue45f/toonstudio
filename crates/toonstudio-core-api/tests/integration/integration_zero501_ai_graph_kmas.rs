#![forbid(unsafe_code)]
//! 단독 순수 Rust 전환 도메인(커머스 Admin, KMAS, 원점 공개 캐시, `studio_ai_extended`,
//! `studio_project_graph`) 실TCP·WAL 재기동·AES-256-GCM 봉인·보안 경계 통합 테스트.


use bytes::Bytes;
use crate::common::{base_config, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use toonstudio_core_api::crypto::{hash_password, hex_encode, random_bytes, random_uuid_v4};
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
};
use toonstudio_core_api::routes::strangler_proxy::{
    identify_remaining_module, identify_remaining_module_with_mode,
};
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

fn test_passphrase() -> &'static str {
    static PASS: OnceLock<String> = OnceLock::new();
    PASS.get_or_init(|| hex_encode(&random_bytes(16).expect("random bytes")))
}

struct EnvGuard {
    key: &'static str,
    prev: Option<String>,
}

impl EnvGuard {
    fn set(key: &'static str, val: Option<&str>) -> Self {
        let prev = std::env::var(key).ok();
        match val {
            Some(v) => std::env::set_var(key, v),
            None => std::env::remove_var(key),
        }
        Self { key, prev }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        match &self.prev {
            Some(v) => std::env::set_var(self.key, v),
            None => std::env::remove_var(self.key),
        }
    }
}

struct MockKmasOutbound {
    calls: AtomicUsize,
}

impl OutboundHttpClient for MockKmasOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if req.url.starts_with("https://www.kmas.or.kr/openapi/search/bookAndWebtoonList") {
            let body = json!({
                "result": { "resultState": "success", "totalCount": 1, "viewItemCnt": 20, "pageNo": 1 },
                "itemList": [{
                    "prdctNm": "은하 웹툰 원고",
                    "pictrWritrNm": "김작가",
                    "sntncWritrNm": "이글",
                    "pltfomCdNm": "네이버웹툰",
                    "mainGenreCdNm": "판타지",
                    "isbn": "9791100000001"
                }]
            })
            .to_string();
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("Content-Type".into(), "application/json".into())],
                body: Bytes::from(body),
            });
        }
        Err(OutboundError::Network)
    }
}

fn temp_db_path(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("toonstudio-z501-{label}-{}", random_uuid_v4()));
    std::fs::create_dir_all(&dir).expect("create temp db dir");
    dir.join("core.db")
}

fn seed_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    let _ = storage.create_user(UserRecord {
        id: id.into(),
        email: email.into(),
        name: Some(format!("테스터-{id}")),
        image: None,
        avatar: "#1f4435".into(),
        role: role.into(),
        password_hash: Some(hash_password(test_passphrase()).expect("hash")),
        email_verified_at: Some("2026-12-01T00:00:00Z".into()),
        status: "active".into(),
        session_version: 1,
        linked_providers: BTreeSet::new(),
        created_at: "2026-12-01T00:00:00Z".into(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    });
}

fn start_wal_server_with_catalog(
    db_path: &Path,
    seed: &[(&str, &str, &str)],
    outbound: Option<Arc<dyn OutboundHttpClient>>,
    catalog_file: Option<String>,
) -> (ServerHandle, KeepAliveClient) {
    let storage = Arc::new(RustDbStorage::open_file(db_path).expect("open rust db"));
    for (id, email, role) in seed {
        seed_user(storage.as_ref(), id, email, role);
    }
    let mut cfg = base_config();
    cfg.catalog_file = catalog_file;
    let mut state = CoreState::with_storage(cfg, storage, "rust-db-file-wal");
    if let Some(client) = outbound {
        state = state.with_outbound(client);
    }
    let handle = start_server("127.0.0.1:0", Arc::new(state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (handle, client)
}

fn start_wal_server(
    db_path: &Path,
    seed: &[(&str, &str, &str)],
    outbound: Option<Arc<dyn OutboundHttpClient>>,
) -> (ServerHandle, KeepAliveClient) {
    start_wal_server_with_catalog(db_path, seed, outbound, None)
}

fn login_cookie(client: &mut KeepAliveClient, email: &str) -> String {
    let hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")];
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

fn raw_session_token(cookie_pair: &str) -> &str {
    cookie_pair
        .strip_prefix("toonstudio-auth-session=")
        .expect("cookie prefix")
}

#[test]
fn commerce_admin_kmas_graduation_and_origin_public_cache_headers() {
    let _env_lock = crate::common::lock_process_env();
    let _g_key = EnvGuard::set("KMAS_PRV_KEY", None);
    let _g_merge = EnvGuard::set("KMAS_MERGE_ON_ACCESS", None);

    assert_eq!(identify_remaining_module("/api/admin/commerce/settings"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/commerce/settings", false),
        Some("commerce")
    );
    assert_eq!(identify_remaining_module("/api/kmas/book-webtoons"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/kmas/book-webtoons", false),
        Some("catalog-kmas")
    );

    let db_path = temp_db_path("commerce-kmas-cache");
    let catalog_path = db_path.parent().unwrap().join("catalog.json");
    std::fs::write(
        &catalog_path,
        json!({
            "titles": [{
                "id": "title-alpha",
                "slug": "title-alpha",
                "type": "webtoon",
                "title": "은하 웹툰 원고",
                "author": "김작가",
                "genres": ["판타지"],
                "tags": ["판타지"],
                "synopsis": "테스트 작품",
                "status": "ongoing",
                "releaseYear": 2026,
                "updateDays": ["월"],
                "availability": [{ "platformId": "naver", "pricing": "free" }],
                "stats": { "views": 120000, "ratingAvg": 9.8, "trendingScore": 980 }
            }]
        })
        .to_string(),
    )
    .expect("write catalog fixture");
    let outbound = Arc::new(MockKmasOutbound {
        calls: AtomicUsize::new(0),
    });
    let (handle, mut client) = start_wal_server_with_catalog(
        &db_path,
        &[
            ("adm-1", "adm.z501@example.com", "admin"),
            ("usr-1", "usr.z501@example.com", "user"),
        ],
        Some(outbound.clone()),
        Some(catalog_path.to_string_lossy().into_owned()),
    );
    let admin_cookie = login_cookie(&mut client, "adm.z501@example.com");
    let user_cookie = login_cookie(&mut client, "usr.z501@example.com");

    // 1. Commerce Admin POST & PATCH both accepted + orders.items parity
    let post_settings = client.send(
        "POST",
        "/api/admin/commerce/settings",
        &csrf_hdrs(&admin_cookie),
        json!({ "operationMode": "free", "defaultMarketPriceKrw": 3500 })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(post_settings.status, 200, "{}", post_settings.text());
    assert_eq!(post_settings.json()["defaultMarketPriceKrw"], 3500);

    let patch_settings = client.send(
        "PATCH",
        "/api/admin/commerce/settings",
        &csrf_hdrs(&admin_cookie),
        json!({ "defaultMarketPriceKrw": 4200 }).to_string().as_bytes(),
    );
    assert_eq!(patch_settings.status, 200, "{}", patch_settings.text());
    assert_eq!(patch_settings.json()["defaultMarketPriceKrw"], 4200);

    let post_price = client.send(
        "POST",
        "/api/admin/commerce/market/title-alpha/price",
        &csrf_hdrs(&admin_cookie),
        json!({ "priceKrw": 2900 }).to_string().as_bytes(),
    );
    assert_eq!(post_price.status, 200, "{}", post_price.text());
    assert_eq!(post_price.json()["ok"], true);
    assert_eq!(post_price.json()["priceKrw"], 2900);

    let patch_price = client.send(
        "PATCH",
        "/api/admin/commerce/market/title-alpha/price",
        &csrf_hdrs(&admin_cookie),
        json!({ "amount": 3100 }).to_string().as_bytes(),
    );
    assert_eq!(patch_price.status, 200, "{}", patch_price.text());
    assert_eq!(patch_price.json()["amount"], 3100);

    let orders = client.send("GET", "/api/admin/commerce/orders", &[("Cookie", &admin_cookie)], &[]);
    assert_eq!(orders.status, 200);
    assert!(orders.json()["items"].is_array());
    assert!(orders.json()["orders"].is_array());

    // Non-admin blocked fail-closed
    assert_eq!(
        client
            .send(
                "POST",
                "/api/admin/commerce/settings",
                &csrf_hdrs(&user_cookie),
                json!({ "defaultMarketPriceKrw": 100 }).to_string().as_bytes(),
            )
            .status,
        403
    );

    // 2. KMAS merge-on-access (unconfigured fast 200 no-op, never 501) & book-webtoons
    let merge_noop = client.send(
        "POST",
        "/api/kmas/merge-on-access",
        &[("Origin", "http://localhost:5173")],
        b"{}",
    );
    assert_eq!(merge_noop.status, 200, "{}", merge_noop.text());
    assert_eq!(merge_noop.json()["enabled"], false);
    assert_eq!(merge_noop.json()["attempted"], 0);
    assert_eq!(merge_noop.json()["cacheTtlMs"], 300_000);

    let kmas_missing = client.send("GET", "/api/kmas/book-webtoons?title=test", &[], &[]);
    assert_eq!(kmas_missing.status, 503);
    assert_eq!(kmas_missing.json()["code"], "KMAS_API_KEY_MISSING");

    {
        let _g_key_on = EnvGuard::set("KMAS_PRV_KEY", Some("test-kmas-prv-key"));
        let kmas_ok = client.send("GET", "/api/kmas/book-webtoons?title=galaxy&numOfRows=5", &[], &[]);
        assert_eq!(kmas_ok.status, 200, "{}", kmas_ok.text());
        assert_eq!(kmas_ok.json()["normalizedItems"].as_array().unwrap().len(), 1);
        assert!(kmas_ok.header("cache-control").unwrap_or("").contains("public"));
        let kmas_authed = client.send(
            "GET",
            "/api/kmas/book-webtoons?title=galaxy",
            &[("Cookie", &user_cookie)],
            &[],
        );
        assert_eq!(kmas_authed.status, 200);
        assert_eq!(kmas_authed.header("cache-control"), Some("private, no-store, max-age=0"));

        let merge_run = client.send(
            "POST",
            "/api/kmas/merge-on-access?force=1",
            &csrf_hdrs(&user_cookie),
            b"{}",
        );
        assert_eq!(merge_run.status, 200, "{}", merge_run.text());
        assert_eq!(merge_run.json()["enabled"], true);
        let calls_after_first = outbound.calls.load(Ordering::SeqCst);
        // Non-admin ?force=1 must NOT bypass 5-minute TTL cache
        let merge_non_admin_force = client.send(
            "POST",
            "/api/kmas/merge-on-access?force=1",
            &csrf_hdrs(&user_cookie),
            b"{}",
        );
        assert_eq!(merge_non_admin_force.status, 200);
        assert_eq!(merge_non_admin_force.json()["cached"], true);
        assert_eq!(outbound.calls.load(Ordering::SeqCst), calls_after_first);
    }

    // 3. Origin public-read Cache-Control + Vary for anonymous vs fail-closed private on auth/mine
    for path in [
        "/api/explore?limit=5",
        "/api/ranking?limit=5",
        "/api/titles?limit=5",
        "/api/search?q=test&limit=5",
        "/api/commerce/config",
        "/api/creator/challenges",
        "/api/studio/ai/modes",
        "/api/studio-ai/openai-assist/status",
        "/api/community/posts",
        "/api/community/cafes",
    ] {
        let anon = client.send("GET", path, &[], &[]);
        assert_eq!(anon.status, 200, "anon GET {path} failed: {}", anon.text());
        let cc = anon.header("cache-control").unwrap_or("");
        assert!(
            cc.contains("public") && cc.contains("s-maxage="),
            "expected public cache header on {path}, got {cc:?}"
        );
        let authed = client.send("GET", path, &[("Cookie", &user_cookie)], &[]);
        assert_eq!(authed.status, 200, "authed GET {path} failed");
        let acc = authed.header("cache-control").unwrap_or("");
        assert!(
            acc.contains("no-store") && acc.contains("private"),
            "expected private no-store on authed {path}, got {acc:?}"
        );
    }
    let posts_mine_anon = client.send("GET", "/api/community/posts?mine=true", &[], &[]);
    assert_eq!(posts_mine_anon.status, 401);
    assert!(
        !posts_mine_anon
            .header("cache-control")
            .unwrap_or("")
            .contains("public"),
        "anonymous mine=true error must never be publicly cached"
    );
    let posts_mine_authed = client.send(
        "GET",
        "/api/community/posts?mine=true",
        &[("Cookie", &user_cookie)],
        &[],
    );
    assert_eq!(posts_mine_authed.status, 200);
    assert!(
        posts_mine_authed
            .header("cache-control")
            .unwrap_or("")
            .contains("no-store"),
        "authenticated mine=true must never be publicly cached"
    );

    drop(client);
    handle.shutdown();
    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}

#[test]
fn studio_ai_and_project_graph_wal_durability_encryption_and_cookie_security() {
    let db_path = temp_db_path("ai-graph-wal");
    let seed = [
        ("adm-1", "adm.ag@example.com", "admin"),
        ("u1", "u1.ag@example.com", "user"),
        ("u2", "u2.ag@example.com", "user"),
        ("u3", "u3.ag@example.com", "user"),
    ];
    let secret_pw = "SuperSecretSharePassphrase-987654!";
    let secret_note = "TOP_SECRET_DIRECTOR_MARKER_Z501";
    let share_tok = "ShareTokenE2E_0123456789ABCDEF";
    let session_id: String;
    let work_id = "work-z501";
    let report_id = "rep-z501";
    let world_pin: Value;

    {
        let (handle, mut client) = start_wal_server(&db_path, &seed, None);
        let adm_ck = login_cookie(&mut client, "adm.ag@example.com");
        let u1_ck = login_cookie(&mut client, "u1.ag@example.com");
        let u2_ck = login_cookie(&mut client, "u2.ag@example.com");
        let u1_bearer = format!("Bearer {}", raw_session_token(&u1_ck));

        // --- studio_ai_extended ---
        let inf_status = client.send("GET", "/api/studio-ai/inference/status", &[], &[]);
        assert_eq!(inf_status.status, 200);
        assert_eq!(inf_status.json()["enabled"], false);
        let inf_job = client.send(
            "POST",
            "/api/studio-ai/inference/jobs",
            &csrf_hdrs(&u1_ck),
            b"{}",
        );
        assert_eq!(inf_job.status, 503);
        assert_eq!(inf_job.json()["code"], "PERSONAL_CREATOR_RUNTIME_REQUIRED");

        // monthly-credits activity-reward idempotency
        let rew1 = client.send(
            "POST",
            "/api/studio/ai/monthly-credits/activity-reward",
            &csrf_hdrs(&u1_ck),
            json!({ "action": "post", "referenceId": "post-1", "idempotencyKey": "rew-key-0001" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(rew1.status, 200, "{}", rew1.text());
        assert_eq!(rew1.json()["grantedCredits"], 15);
        assert_eq!(rew1.json()["duplicate"], false);

        let rew2 = client.send(
            "POST",
            "/api/studio/ai/monthly-credits/activity-reward",
            &csrf_hdrs(&u1_ck),
            json!({ "action": "post", "referenceId": "post-1", "idempotencyKey": "rew-key-0001" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(rew2.status, 200);
        assert_eq!(rew2.json()["duplicate"], true);

        // credit-cascade/plan & admin/cost-ledger fail-closed
        let plan = client.send(
            "POST",
            "/api/studio-ai/credit-cascade/plan",
            &csrf_hdrs(&u1_ck),
            json!({ "taskKind": "creative-assist", "estimatedCredits": 5 })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(plan.status, 200, "{}", plan.text());
        assert_eq!(
            client
                .send("GET", "/api/studio-ai/admin/cost-ledger", &[("Cookie", &u1_ck)], &[])
                .status,
            403
        );
        assert_eq!(
            client
                .send("GET", "/api/studio-ai/admin/cost-ledger", &[("Cookie", &adm_ck)], &[])
                .status,
            200
        );

        // comic-director session CRUD + cross-user 403
        let cd_create = client.send(
            "POST",
            "/api/studio-ai/comic-director/sessions",
            &csrf_hdrs(&u1_ck),
            json!({ "title": secret_note, "stage": "brief", "payload": { "prompt": secret_note } })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(cd_create.status, 201, "{}", cd_create.text());
        session_id = cd_create.json()["id"].as_str().expect("session id").to_string();
        assert_eq!(
            client
                .send(
                    "GET",
                    &format!("/api/studio-ai/comic-director/sessions/{session_id}"),
                    &[("Cookie", &u2_ck)],
                    &[],
                )
                .status,
            403
        );

        // --- studio_project_graph ---
        let h64 = "b".repeat(64);
        let rep = client.send(
            "POST",
            "/api/studio-project-graph/projects/proj-z501/compatibility-reports",
            &csrf_hdrs(&u1_ck),
            json!({
                "id": report_id,
                "source": { "fileName": "ep1.psd", "format": "psd", "hash": h64, "size": 512 },
                "items": [{ "id": "i1", "path": "/a", "feature": "fx", "outcome": "unsupported", "impact": "blocking", "message": "m" }],
                "createdAt": "2026-12-01T00:00:00.000Z"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(rep.status, 201, "{}", rep.text());
        let app_rep = client.send(
            "POST",
            &format!("/api/studio-project-graph/compatibility-reports/{report_id}/approve"),
            &csrf_hdrs(&u1_ck),
            b"{}",
        );
        assert_eq!(app_rep.status, 200, "{}", app_rep.text());

        // review policy commands
        let pin = json!({ "reviewId": "rv-z501", "artifactId": "art-z501", "revisionId": "rev-1", "rootGraphHash": h64 });
        let pol = client.send(
            "POST",
            "/api/studio-project-graph/reviews/rv-z501/policy/commands",
            &csrf_hdrs(&u1_ck),
            json!({
                "id": "cmd-z1", "type": "configure", "pin": pin,
                "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "init",
                "definition": { "mode": "parallel", "groups": [{ "id": "g1", "label": "lead", "reviewerIds": ["u2"], "requiredApprovals": 1 }] }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(pol.status, 200, "{}", pol.text());

        // manuscript snapshot + password-protected version-share + 5-strike 429 throttle
        let snap = client.send(
            "POST",
            "/api/studio-project-graph/artifacts/art-z501/manuscript-snapshots",
            &csrf_hdrs(&u1_ck),
            json!({ "id": "snap-z1", "revisionId": "rev-1", "memo": "v1" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(snap.status, 201, "{}", snap.text());
        let sh = client.send(
            "POST",
            "/api/studio-project-graph/artifacts/art-z501/version-shares",
            &csrf_hdrs(&u1_ck),
            json!({
                "id": "sh-z1", "snapshotId": "snap-z1", "token": share_tok,
                "permission": "view", "expiresInDays": 7, "watermark": true, "password": secret_pw
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(sh.status, 201, "{}", sh.text());
        let tok_path = format!("/api/studio-project-graph/version-shares/{share_tok}");
        for _ in 0..5 {
            let bad = client.send("GET", &tok_path, &[("x-version-share-password", "wrong")], &[]);
            assert_eq!(bad.status, 401);
            assert_eq!(bad.header("referrer-policy"), Some("no-referrer"));
            assert_eq!(bad.header("x-robots-tag"), Some("noindex, nofollow"));
        }
        let locked = client.send("GET", &tok_path, &[("x-version-share-password", secret_pw)], &[]);
        assert_eq!(locked.status, 429, "5th failure must throttle: {}", locked.text());

        // world/publish + Idempotency-Key replay
        let manifest = json!({
            "id": "studio-main", "version": 1, "width": 1000, "height": 800,
            "backgroundAssetKey": "bg-main", "backgroundUrl": "/assets/bg.png",
            "rooms": [{ "id": "room-1", "x": 0, "y": 0, "width": 1000, "height": 800, "labelKo": "작업실", "labelEn": "Studio" }],
            "props": [], "colliders": [], "interactions": [], "portals": [],
            "spawns": [{ "id": "sp-1", "point": { "x": 100, "y": 100 } }], "npcs": [],
            "acousticZones": [{ "id": "zone-1", "roomId": "room-1", "policy": "private", "doorId": "door-1", "x": 100, "y": 100, "width": 200, "height": 200 }]
        });
        let w_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "world-idem-key-0001"),
        ];
        let wp1 = client.send(
            "POST",
            &format!("/api/studio-project-graph/works/{work_id}/world/publish"),
            &w_hdrs,
            json!({ "expectedPublishedRevisionId": null, "manifest": manifest })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(wp1.status, 200, "{}", wp1.text());
        let wp1_j = wp1.json();
        assert_eq!(wp1_j["replayed"], false);
        let wp2 = client.send(
            "POST",
            &format!("/api/studio-project-graph/works/{work_id}/world/publish"),
            &w_hdrs,
            json!({ "expectedPublishedRevisionId": null, "manifest": manifest })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(wp2.status, 200);
        assert_eq!(wp2.json()["replayed"], true);
        world_pin = json!({
            "worldId": "studio-main",
            "revisionId": wp1_j["publication"]["revisionId"],
            "contentHash": wp1_j["publication"]["contentHash"],
        });

        // acoustic_rooms: Bearer header-only rejected with 401; Cookie without Idempotency-Key -> 400; Cookie + Key -> 200
        let bearer_door = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/zones/zone-1/door"),
            &[("Authorization", &u1_bearer)],
            &[],
        );
        assert_eq!(bearer_door.status, 401, "Bearer auth must be rejected on acoustic rooms");

        let no_idem = client.send(
            "POST",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/door"),
            &csrf_hdrs(&u1_ck),
            json!({
                "world": world_pin, "zoneId": "zone-1", "expectedDoorEpoch": null,
                "open": true, "allowedUserIds": ["u1", "u2"]
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(no_idem.status, 400);
        assert_eq!(no_idem.json()["code"], "studio_idempotency_key_required");

        let door_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u1_ck.as_str()),
            ("Idempotency-Key", "door-idem-key-0001"),
        ];
        let door_ok = client.send(
            "POST",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/door"),
            &door_hdrs,
            json!({
                "world": world_pin, "zoneId": "zone-1", "expectedDoorEpoch": null,
                "open": true, "allowedUserIds": ["u1", "u2"]
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(door_ok.status, 200, "{}", door_ok.text());

        drop(client);
        handle.shutdown();
    }

    // Verify raw WAL files on disk are AES-256-GCM sealed (zero plaintext secrets or hmac marker!)
    let mut disk_blob = Vec::new();
    for entry in std::fs::read_dir(db_path.parent().unwrap()).expect("read db dir") {
        let p = entry.expect("entry").path();
        if p.is_file() {
            disk_blob.extend_from_slice(&std::fs::read(&p).expect("read wal file"));
        }
    }
    let disk_lossy = String::from_utf8_lossy(&disk_blob);
    assert!(!disk_lossy.contains(secret_pw), "raw WAL must not contain plaintext share password");
    assert!(!disk_lossy.contains("hmac-sha256$"), "raw WAL must not contain unsealed password hash");
    assert!(!disk_lossy.contains(secret_note), "raw WAL must not contain unsealed comic_director secret");

    // Reopen WAL from disk and verify durability across full server restart!
    {
        let (handle, mut client) = start_wal_server(&db_path, &[], None);
        let u1_ck = login_cookie(&mut client, "u1.ag@example.com");
        let u3_ck = login_cookie(&mut client, "u3.ag@example.com");

        // 1. comic-director session survived restart
        let cd_get = client.send(
            "GET",
            &format!("/api/studio-ai/comic-director/sessions/{session_id}"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(cd_get.status, 200, "{}", cd_get.text());
        assert_eq!(cd_get.json()["session"]["title"], secret_note);

        // 2. monthly-credits idempotency survived restart
        let rew_after = client.send(
            "POST",
            "/api/studio/ai/monthly-credits/activity-reward",
            &csrf_hdrs(&u1_ck),
            json!({ "action": "post", "referenceId": "post-1", "idempotencyKey": "rew-key-0001" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(rew_after.status, 200);
        assert_eq!(rew_after.json()["duplicate"], true);

        // 3. world & acoustic door survived restart + non-member still forbidden on acoustic door read
        let w_get = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/world"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(w_get.status, 200, "{}", w_get.text());
        assert_eq!(w_get.json()["publication"]["contentHash"], world_pin["contentHash"]);

        let door_get = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/zones/zone-1/door"),
            &[("Cookie", &u1_ck)],
            &[],
        );
        assert_eq!(door_get.status, 200, "{}", door_get.text());
        assert_eq!(door_get.json()["open"], true);
        assert_eq!(door_get.json()["permitted"], true);
        let door_epoch = door_get.json()["epoch"].as_str().expect("door epoch").to_string();

        let u2_ck = login_cookie(&mut client, "u2.ag@example.com");
        let door_u2 = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/zones/zone-1/door"),
            &[("Cookie", &u2_ck)],
            &[],
        );
        assert_eq!(door_u2.status, 200, "invited door member u2 must read open door: {}", door_u2.text());
        assert_eq!(door_u2.json()["permitted"], true);
        assert!(door_u2.json().get("allowedUserIds").is_none());

        let world_u3 = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/world"),
            &[("Cookie", &u3_ck)],
            &[],
        );
        assert_eq!(world_u3.status, 403, "non-member u3 must be denied world read");

        let door_u3 = client.send(
            "GET",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/zones/zone-1/door"),
            &[("Cookie", &u3_ck)],
            &[],
        );
        assert_eq!(door_u3.status, 403, "non-member u3 must be denied acoustic door read");
        assert_eq!(door_u3.json()["code"], "studio_view_forbidden");

        let u3_open_hdrs = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Cookie", u3_ck.as_str()),
            ("Idempotency-Key", "u3-open-deny-0001"),
        ];
        let u3_open = client.send(
            "POST",
            &format!("/api/studio-project-graph/works/{work_id}/acoustic/sessions/open"),
            &u3_open_hdrs,
            json!({
                "world": world_pin, "zoneId": "zone-1", "doorEpoch": door_epoch,
                "connectionId": "c3", "clientInstanceId": "ci3", "expectedSessionEpoch": null
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(u3_open.status, 403, "non-member u3 must be denied opening acoustic session");

        drop(client);
        handle.shutdown();
    }

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}
