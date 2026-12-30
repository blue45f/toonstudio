//! Wave A 핵심 도메인 HTTP/1.1 + Keep-Alive + chunked/SSE 통합 테스트.

#![forbid(unsafe_code)]


use crate::common::{base_config, signup_and_login, spawn_server, KeepAliveClient, TEST_EDGE_SECRET};
use serde_json::json;
use toonstudio_core_api::catalog_store::CatalogTitle;
use toonstudio_core_api::config::{ConfigError, ServerConfig};
use toonstudio_core_api::crypto::sha256_hex;

#[test]
fn config_fails_closed_on_invalid_secrets() {
    let padded = ServerConfig::from_env_map(|k| match k {
        "CLOUDFLARE_EDGE_ORIGIN_SECRET" => Some(format!(" {TEST_EDGE_SECRET}")),
        _ => None,
    });
    assert!(matches!(padded, Err(ConfigError::InvalidEdgeOriginSecret)));

    let short = ServerConfig::from_env_map(|k| match k {
        "CLOUDFLARE_EDGE_ORIGIN_SECRET" => Some("too-short".into()),
        _ => None,
    });
    assert!(matches!(short, Err(ConfigError::InvalidEdgeOriginSecret)));

    let missing_prod = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        _ => None,
    });
    assert!(matches!(
        missing_prod,
        Err(ConfigError::InvalidAuthSessionSecret(_))
    ));
}

#[test]
fn edge_origin_auth_security_headers_cors_and_body_limits_over_keepalive() {
    let mut cfg = base_config();
    cfg.node_env = "production".into();
    cfg.edge_origin_secret = Some(TEST_EDGE_SECRET.as_bytes().to_vec());
    let (_app, handle) = spawn_server(cfg);

    let mut client = KeepAliveClient::connect(handle.addr());

    let live = client.send("GET", "/api/health/live", &[], &[]);
    assert_eq!(live.status, 200);
    assert_eq!(live.json(), json!({ "status": "ok" }));
    assert!(live.header("x-request-id").is_some());
    for h in [
        "content-security-policy",
        "cross-origin-opener-policy",
        "permissions-policy",
        "referrer-policy",
        "x-content-type-options",
        "x-dns-prefetch-control",
        "x-frame-options",
        "strict-transport-security",
    ] {
        assert!(live.header(h).is_some(), "missing security header: {h}");
    }

    let head_ready = client.send("HEAD", "/api/health/ready", &[], &[]);
    assert_eq!(head_ready.status, 200);
    assert!(head_ready.body.is_empty());

    let blocked = client.send("GET", "/api/health/capabilities", &[], &[]);
    assert_eq!(blocked.status, 403);
    assert_eq!(
        blocked.json(),
        json!({
            "statusCode": 403,
            "error": "forbidden",
            "message": "Trusted edge origin is required",
        })
    );

    let edge_hdr = [("x-toonstudio-origin-secret", TEST_EDGE_SECRET)];
    let preflight = client.send(
        "OPTIONS",
        "/api/titles",
        &[
            ("x-toonstudio-origin-secret", TEST_EDGE_SECRET),
            ("Origin", "https://www.toonstudio.cloud"),
        ],
        &[],
    );
    assert_eq!(preflight.status, 204);
    assert_eq!(
        preflight.header("access-control-allow-origin"),
        Some("https://www.toonstudio.cloud")
    );
    assert_eq!(
        preflight.header("access-control-allow-credentials"),
        Some("true")
    );

    let caps = client.send("GET", "/api/health/capabilities", &edge_hdr, &[]);
    assert_eq!(caps.status, 200);
    let caps_json = caps.json();
    assert_eq!(caps_json["edgeOriginAuth"], json!("enforced"));
    assert_eq!(caps_json["status"], json!("available"));
    assert!(caps_json["incidentId"].is_null());
    assert_eq!(caps_json["capabilities"]["realtimeCollaboration"], json!("available"));
    assert_eq!(caps_json["capabilities"]["publishing"], json!("available"));

    let ledger = client.send("GET", "/api/health/migration-ledger", &edge_hdr, &[]);
    assert_eq!(ledger.status, 200);
    let lj = ledger.json();
    assert_eq!(lj["migratedCount"], json!(64));
    assert_eq!(lj["remainingCount"], json!(0));

    let oversized = vec![b'a'; 20 * 1024];
    let limit_res = client.send(
        "POST",
        "/api/community/participation",
        &edge_hdr,
        &oversized,
    );
    assert_eq!(limit_res.status, 413);
    assert!(limit_res.json()["requestId"].as_str().is_some());
    handle.shutdown();
}

#[test]
fn auth_csrf_signup_login_session_cookie_accounts_logout() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    let no_csrf = client.send(
        "POST",
        "/api/auth/login",
        &[("Origin", "http://localhost:5173")],
        br#"{"email":"a@toonstudio.test","password":"toonstudio-passphrase-12345"}"#,
    );
    assert_eq!(no_csrf.status, 403);
    assert_eq!(
        no_csrf.json(),
        json!({
            "statusCode": 403,
            "error": "Forbidden",
            "message": "요청 출처를 확인할 수 없어요.",
        })
    );

    let providers = client.send("GET", "/api/auth/providers", &[], &[]);
    assert_eq!(providers.status, 200);
    assert_eq!(providers.json()["email"]["available"], json!(true));

    let auth_hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let missing_signup_pw = client.send(
        "POST",
        "/api/auth/signup",
        &auth_hdrs,
        br#"{"email":"missing-pw@toonstudio.test"}"#,
    );
    assert_eq!(missing_signup_pw.status, 400);
    assert_eq!(
        missing_signup_pw.json()["error"],
        json!("비밀번호는 15자 이상이어야 해요.")
    );

    let missing_login_pw = client.send(
        "POST",
        "/api/auth/login",
        &auth_hdrs,
        br#"{"email":"creator@toonstudio.test"}"#,
    );
    assert_eq!(missing_login_pw.status, 400);
    assert_eq!(
        missing_login_pw.json()["error"],
        json!("이메일 또는 비밀번호를 확인해 주세요.")
    );

    let (cookie, user_id) = signup_and_login(&mut client, "creator@toonstudio.test");
    assert!(cookie.contains("=enc1."));

    let sess = client.send("GET", "/api/auth/session", &[("Cookie", &cookie)], &[]);
    assert_eq!(sess.status, 200);
    let sj = sess.json();
    assert_eq!(sj["authenticated"], json!(true));
    assert_eq!(sj["user"]["id"], json!(user_id));

    let accounts = client.send("GET", "/api/auth/accounts", &[("Cookie", &cookie)], &[]);
    assert_eq!(accounts.status, 200);
    let aj = accounts.json();
    assert_eq!(aj["password"], json!(true));
    assert_eq!(aj["emailVerified"], json!(true));
    assert_eq!(aj["loginMethodCount"], json!(1));

    let logout = client.send(
        "POST",
        "/api/auth/logout",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        b"{}",
    );
    assert_eq!(logout.status, 200);

    let revoked = client.send("GET", "/api/auth/session", &[("Cookie", &cookie)], &[]);
    assert_eq!(revoked.status, 200);
    assert_eq!(revoked.json()["authenticated"], json!(false));
    handle.shutdown();
}

#[test]
fn catalog_endpoints_over_http() {
    let _kmas_env = crate::graduated_support::lock_unconfigured_kmas_env();
    let (app, handle) = spawn_server(base_config());
    let sample_title: CatalogTitle = serde_json::from_value(json!({
        "id": "title-atelier-01",
        "slug": "moonlit-atelier",
        "type": "webtoon",
        "title": "달빛 아틀리에",
        "author": "한빛작가",
        "genres": ["로맨스", "판타지"],
        "tags": ["힐링", "창작"],
        "synopsis": "낡은 화실에서 시작되는 웹툰 스튜디오 이야기.",
        "releaseYear": 2026,
        "updateDays": ["월", "목"],
        "availability": [{ "platformId": "naver", "pricing": "free" }],
        "stats": { "views": 125000.0, "likes": 4300.0, "bookmarks": 910.0, "ratingAvg": 4.9, "ratingCount": 320.0, "trendingScore": 98.5 },
        "featured": true
    }))
    .expect("construct CatalogTitle");
    let genres = sample_title.genres.clone();
    let mut titles = vec![sample_title.clone()];
    // Cover both the initial visible section and the complete ordered results.
    titles.extend((1..42).map(|i| {
        let mut title = sample_title.clone();
        title.id = format!("synthetic-{i}").into();
        title.slug = format!("synthetic-{i}").into();
        title
    }));
    app.state().catalog.seed_for_test(titles);

    let mut client = KeepAliveClient::connect(handle.addr());
    let response = client.send(
        "GET",
        "/api/explore?genre=%EB%A1%9C%EB%A7%A8%EC%8A%A4",
        &[],
        &[],
    );
    assert_eq!(response.status, 200);
    let explore_cc = response.header("Cache-Control").unwrap_or("");
    assert!(explore_cc.contains("public") && explore_cc.contains("s-maxage=120"), "{explore_cc}");
    for (k, v) in [("Authorization", "Bearer t"), ("Cookie", "ts_session=d")] {
        let cred = client.send("GET", "/api/explore?genre=%EB%A1%9C%EB%A7%A8%EC%8A%A4", &[(k, v)], &[]);
        assert_eq!((cred.status, cred.header("Cache-Control")), (200, Some("private, no-store, max-age=0")));
    }
    assert_eq!(
        response.header("Content-Type"),
        Some("application/json; charset=utf-8")
    );
    let explore = response.json();
    let results = explore["results"].as_array().expect("complete results");
    assert_eq!(results.len(), 42);
    assert_eq!(explore["shown"], json!(&results[..40]));
    assert!(results.iter().all(|title| title["genres"] == json!(genres)));
    assert_eq!(explore["hasMore"], true);
    assert_eq!(explore["showCount"], 40);
    assert_eq!(explore["pageSize"], 40);
    assert_eq!(explore["filters"], json!({ "sort": "popular" }));
    assert_eq!(explore["source"], "server-catalog");
    assert_eq!(
        explore["catalog"]["platformCoverage"],
        explore["catalog"]["filteredPlatformCoverage"]
    );
    for path in [
        "/api/config",
        "/api/titles",
        "/api/titles/title-atelier-01",
        "/api/titles/title-atelier-01/reviews",
        "/api/search?q=%EB%8B%AC%EB%B9%9B",
        "/api/home",
        "/api/explore?genre=%EB%A1%9C%EB%A7%A8%EC%8A%A4",
        "/api/tags",
        "/api/authors",
        "/api/random?count=1",
        "/api/calendar",
        "/api/insights",
        "/api/ranking",
    ] {
        let res = client.send("GET", path, &[], &[]);
        assert_eq!(
            res.status,
            200,
            "catalog path {path} failed: {}",
            res.text()
        );
    }
    let post_search = client.send(
        "POST",
        "/api/search",
        &[],
        "{\"q\":\"아틀리에\"}".as_bytes(),
    );
    assert_eq!(post_search.status, 200);
    handle.shutdown();
}

#[test]
fn studio_project_library_and_graph_if_match_and_idempotency() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    let anon = client.send("GET", "/api/studio-project-library", &[], &[]);
    assert_eq!(anon.status, 401);

    let (cookie, uid) = signup_and_login(&mut client, "graph@toonstudio.test");
    let put_body = json!({
        "projects": [{
            "id": "lib-proj-1",
            "kind": "webtoon",
            "title": "첫 화실 원고",
            "description": "설명",
            "status": "active",
            "primaryLocale": "ko",
            "createdAt": "2026-12-01T00:00:00Z",
            "updatedAt": "2026-12-02T00:00:00Z",
            "lastOpenedAt": "2026-12-02T00:00:00Z"
        }],
        "deletedIds": []
    })
    .to_string();
    let put_res = client.send(
        "PUT",
        "/api/studio-project-library",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        put_body.as_bytes(),
    );
    assert_eq!(
        put_res.status,
        200,
        "put library failed: {}",
        put_res.text()
    );
    assert_eq!(put_res.json()["projects"].as_array().map(Vec::len), Some(1));

    let create_proj = json!({
        "projectId": "proj_100",
        "workId": "work_100",
        "workspaceId": "ws_100",
        "artifact": {
            "id": "art_100",
            "kind": "episode",
            "title": "1화",
            "scope": { "projectId": "proj_100", "episodeId": "ep_1" }
        },
        "initialRevision": {
            "id": "rev_100",
            "rootGraphHash": "hash_init",
            "deviceId": "dev_mac",
            "createdAt": "2026-12-01T00:00:00Z"
        }
    })
    .to_string();
    let p_res = client.send(
        "POST",
        "/api/studio-project-graph/projects",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Idempotency-Key", "idem-create-proj-100"),
        ],
        create_proj.as_bytes(),
    );
    assert_eq!(p_res.status, 201, "create project failed: {}", p_res.text());

    let rev_body = json!({
        "revisionId": "rev_101",
        "kind": "checkpoint",
        "parentIds": ["rev_100"],
        "rootGraphHash": "hash_101",
        "deviceId": "dev_mac",
        "createdAt": "2026-12-02T00:00:00Z",
        "command": {
            "id": "cmd_101",
            "type": "panel.add",
            "scope": { "projectId": "proj_100", "episodeId": "ep_1" },
            "payloadHash": "p_hash_101",
            "issuedAt": "2026-12-02T00:00:00Z"
        }
    })
    .to_string();

    let no_if_match = client.send(
        "POST",
        "/api/studio-project-graph/artifacts/art_100/revisions",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Idempotency-Key", "idem-rev-101"),
        ],
        rev_body.as_bytes(),
    );
    assert_eq!(no_if_match.status, 428);

    let wrong_if_match = client.send(
        "POST",
        "/api/studio-project-graph/artifacts/art_100/revisions",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("If-Match", "\"rev_stale\""),
            ("Idempotency-Key", "idem-rev-101"),
        ],
        rev_body.as_bytes(),
    );
    assert_eq!(wrong_if_match.status, 409);

    let ok_rev = client.send(
        "POST",
        "/api/studio-project-graph/artifacts/art_100/revisions",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("If-Match", "\"rev_100\""),
            ("Idempotency-Key", "idem-rev-101"),
        ],
        rev_body.as_bytes(),
    );
    assert_eq!(
        ok_rev.status,
        201,
        "commit revision failed: {}",
        ok_rev.text()
    );
    assert_eq!(ok_rev.json()["replayed"], json!(false));

    let replay_rev = client.send(
        "POST",
        "/api/studio-project-graph/artifacts/art_100/revisions",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("If-Match", "\"rev_100\""),
            ("Idempotency-Key", "idem-rev-101"),
        ],
        rev_body.as_bytes(),
    );
    assert_eq!(replay_rev.status, 201);
    assert_eq!(replay_rev.json()["replayed"], json!(true));

    let review_body = json!({
        "id": "review_1",
        "revisionId": "rev_101",
        "title": "1화 검수",
        "reviewerIds": [uid]
    })
    .to_string();
    let rev_create = client.send(
        "POST",
        "/api/studio-project-graph/artifacts/art_100/reviews",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        review_body.as_bytes(),
    );
    assert_eq!(rev_create.status, 201);

    let cmt_body = json!({
        "id": "cmt_1",
        "body": "말풍선 위치가 좋아요.",
        "severity": "note"
    })
    .to_string();
    let cmt_create = client.send(
        "POST",
        "/api/studio-project-graph/reviews/review_1/comments",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        cmt_body.as_bytes(),
    );
    assert_eq!(cmt_create.status, 201);
    handle.shutdown();
}

#[test]
fn studio_chunked_upload_and_corruption_reject() {
    let (app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let (cookie, _uid) = signup_and_login(&mut client, "upload@toonstudio.test");

    let payload = b"TOONSTUDIO_WEBP_BINARY_CHUNK_PAYLOAD_0123456789".to_vec();
    let expected_digest = format!("sha256:{}", sha256_hex(&payload));
    let create_body = json!({
        "fileName": "panel-01.webp",
        "contentType": "image/webp",
        "totalBytes": payload.len(),
        "expectedSha256": expected_digest,
    })
    .to_string();
    let auth_hdrs = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let sess_res = client.send(
        "POST",
        "/api/creator/uploads",
        &auth_hdrs,
        create_body.as_bytes(),
    );
    assert_eq!(sess_res.status, 201);
    let session_id = sess_res.json()["sessionId"].as_str().unwrap().to_string();

    let missing = client.send(
        "POST",
        &format!("/api/creator/uploads/{session_id}/complete"),
        &auth_hdrs,
        b"{}",
    );
    assert_eq!(missing.status, 409);
    assert_eq!(missing.json()["code"], json!("chunks_missing"));

    let bad_hash = client.send(
        "PUT",
        &format!("/api/creator/uploads/{session_id}/chunks/0"),
        &[
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Content-Type", "application/octet-stream"),
            (
                "x-chunk-sha256",
                "0000000000000000000000000000000000000000000000000000000000000000",
            ),
        ],
        &payload,
    );
    assert_eq!(bad_hash.status, 400);

    let chunk_sha = sha256_hex(&payload);
    let ok_put = client.send(
        "PUT",
        &format!("/api/creator/uploads/{session_id}/chunks/0"),
        &[
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Content-Type", "application/octet-stream"),
            ("x-chunk-sha256", &chunk_sha),
        ],
        &payload,
    );
    assert_eq!(ok_put.status, 200);

    assert!(app
        .state()
        .storage
        .corrupt_upload_chunk_bytes(&session_id, 0));
    let corrupt_complete = client.send(
        "POST",
        &format!("/api/creator/uploads/{session_id}/complete"),
        &auth_hdrs,
        b"{}",
    );
    assert_eq!(corrupt_complete.status, 409);
    assert_eq!(corrupt_complete.json()["code"], json!("chunk_corrupt"));

    let boundary = "----ToonBoundary";
    let mut mp_body = Vec::new();
    mp_body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"chunk\"; filename=\"chunk.bin\"\r\nContent-Type: application/octet-stream\r\n\r\n").as_bytes(),
    );
    mp_body.extend_from_slice(&payload);
    mp_body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let mp_ct = format!("multipart/form-data; boundary={boundary}");
    let reupload = client.send(
        "PUT",
        &format!("/api/creator/uploads/{session_id}/chunks/0"),
        &[
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Content-Type", &mp_ct),
            ("x-chunk-sha256", &chunk_sha),
        ],
        &mp_body,
    );
    assert_eq!(reupload.status, 200);

    let done = client.send(
        "POST",
        &format!("/api/creator/uploads/{session_id}/complete"),
        &auth_hdrs,
        b"{}",
    );
    assert_eq!(done.status, 200, "complete failed: {}", done.text());
    assert_eq!(done.json()["digest"], json!(expected_digest));

    let del_after = client.send(
        "DELETE",
        &format!("/api/creator/uploads/{session_id}"),
        &auth_hdrs,
        &[],
    );
    assert_eq!(del_after.status, 409);
    handle.shutdown();
}

#[test]
fn studio_ai_sse_stream_quota_and_credits() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let (cookie, _uid) = signup_and_login(&mut client, "ai@toonstudio.test");

    let status = client.send("GET", "/api/studio-ai/status", &[("Cookie", &cookie)], &[]);
    assert_eq!(status.status, 200);
    assert_eq!(status.json()["streamMode"], json!("rust-sidecar"));

    let chat_req = json!({
        "task": "dialogue",
        "promptVersion": 1,
        "system": "웹툰 대사 다듬기 도우미",
        "user": "주인공의 첫 등장 대사를 자연스럽게 다듬어 주세요."
    })
    .to_string();
    let chat = client.send(
        "POST",
        "/api/studio-ai/chat",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        chat_req.as_bytes(),
    );
    assert_eq!(chat.status, 200, "ai chat failed: {}", chat.text());
    assert!(chat.json()["usage"]["totalTokens"].as_u64().unwrap_or(0) > 0);

    let stream = client.send(
        "POST",
        "/api/studio-ai/chat/stream",
        &[
            ("Cookie", &cookie),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Idempotency-Key", "idem-ai-stream-001"),
        ],
        chat_req.as_bytes(),
    );
    assert_eq!(stream.status, 200, "ai stream failed: {}", stream.text());
    assert_eq!(stream.header("x-accel-buffering"), Some("no"));
    assert_eq!(
        stream.header("x-toonstudio-ai-stream-mode"),
        Some("rust-sidecar")
    );
    let sse_text = stream.text();
    assert!(
        sse_text.contains("\"type\":\"delta\"") || sse_text.contains("event: delta"),
        "sse: {sse_text}"
    );
    assert!(
        sse_text.contains("\"type\":\"done\"") || sse_text.contains("event: done"),
        "sse: {sse_text}"
    );

    let quota = client.send("GET", "/api/studio/ai/free-quota-status", &[], &[]);
    assert_eq!(quota.status, 200);
    let credits = client.send(
        "GET",
        "/api/studio/ai/monthly-credits/status",
        &[("Cookie", &cookie)],
        &[],
    );
    assert_eq!(credits.status, 200);
    handle.shutdown();
}

fn send_raw_wire(addr: std::net::SocketAddr, wire: &[u8]) -> crate::common::RawHttpResponse {
    use std::io::{BufReader, Write};
    use std::net::TcpStream;
    let mut s = TcpStream::connect(addr).expect("connect raw wire");
    s.write_all(wire).expect("write wire");
    s.flush().expect("flush wire");
    let _ = s.shutdown(std::net::Shutdown::Write);
    let mut r = BufReader::new(s);
    crate::common::read_http_response(&mut r, false)
}

#[test]
fn block_1_to_3_regressions_catalog_slice_multipart_empty_and_http_framing() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    // [BLOCK #1] GET /api/titles/reviews must return 404 without panicking, keeping worker alive.
    assert_eq!(
        client.send("GET", "/api/titles/reviews", &[], &[]).status,
        404
    );
    assert_eq!(
        client.send("GET", "/api/titles//reviews", &[], &[]).status,
        404
    );
    assert_eq!(client.send("GET", "/api/health/live", &[], &[]).status, 200);

    // [BLOCK #2] Multipart upload with 0-byte chunk part returns 400 cleanly without panic.
    let (cookie, _uid) = signup_and_login(&mut client, "empty-part@toonstudio.test");
    let auth_hdrs = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let sess = client.send(
        "POST",
        "/api/creator/uploads",
        &auth_hdrs,
        br#"{"fileName":"p.bin","contentType":"application/octet-stream","totalBytes":4}"#,
    );
    assert_eq!(sess.status, 201);
    let sid = sess.json()["sessionId"].as_str().unwrap().to_string();
    let empty_mp = b"------EmptyBound\r\nContent-Disposition: form-data; name=\"chunk\"\r\n\r\n------EmptyBound--\r\n";
    let empty_res = client.send(
        "PUT",
        &format!("/api/creator/uploads/{sid}/chunks/0"),
        &[
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            (
                "Content-Type",
                "multipart/form-data; boundary=----EmptyBound",
            ),
        ],
        empty_mp,
    );
    assert_eq!(empty_res.status, 400);

    // [BLOCK #3] HTTP/1.1 framing defenses: >4 empty lines, bare CR, +Content-Length, bad chunk/trailer.
    let empty_flood = send_raw_wire(
        handle.addr(),
        b"\r\n\r\n\r\n\r\n\r\nGET /api/health/live HTTP/1.1\r\nHost: x\r\n\r\n",
    );
    assert_eq!(empty_flood.status, 400);

    let bare_cr = send_raw_wire(
        handle.addr(),
        b"GET /api/health/live HTTP/1.1\r\nHost: x\r\nX-Evil: a\rb\r\n\r\n",
    );
    assert_eq!(bare_cr.status, 400);

    let plus_cl = send_raw_wire(
        handle.addr(),
        b"POST /api/search HTTP/1.1\r\nHost: x\r\nContent-Length: +5\r\n\r\nhello",
    );
    assert_eq!(plus_cl.status, 400);

    let bad_chunk_term = send_raw_wire(
        handle.addr(),
        b"POST /api/search HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhiXX0\r\n\r\n",
    );
    assert_eq!(bad_chunk_term.status, 400);

    let eof_trailer = send_raw_wire(
        handle.addr(),
        b"POST /api/search HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n0\r\nX-Tr: 1\r\n",
    );
    assert_eq!(eof_trailer.status, 400);

    let ok_chunked = send_raw_wire(
        handle.addr(),
        b"POST /api/search HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n9\r\n{\"q\":\"a\"}\r\n0\r\nX-Tr: ok\r\n\r\n",
    );
    assert_eq!(ok_chunked.status, 200);

    drop(client);
    handle.shutdown();
}
