//! Tier 1 PG Read 라우트, Fail-Closed 세션, `/api/health/capabilities` 위임, `/api/cover` HEAD/정책 통합 검증.

#![forbid(unsafe_code)]


use crate::common::{base_config, spawn_server, KeepAliveClient, TEST_SESSION_SECRET};
use serde_json::json;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use toonstudio_core_api::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt};
use toonstudio_core_api::catalog_store::CatalogTitle;
use toonstudio_core_api::crypto::unix_timestamp_ms;
use toonstudio_core_api::pg_read::PgReadSettings;
use toonstudio_core_api::pg_tls::PgConnectionMode;
fn closed_loopback_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    port
}

fn spawn_mock_nest_upstream(
    capabilities_ok: Arc<AtomicBool>,
    recorded: Arc<Mutex<Vec<String>>>,
) -> (SocketAddr, Arc<AtomicBool>, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock nest upstream");
    let addr = listener.local_addr().unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let stop_c = Arc::clone(&stop);

    let jh = thread::spawn(move || {
        while !stop_c.load(Ordering::SeqCst) {
            let Ok((mut stream, _)) = listener.accept() else {
                break;
            };
            if stop_c.load(Ordering::SeqCst) {
                break;
            }
            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
            let mut buf = [0_u8; 4096];
            let Ok(n) = stream.read(&mut buf) else {
                continue;
            };
            if n == 0 {
                continue;
            }
            let text = String::from_utf8_lossy(&buf[..n]);
            let first = text.lines().next().unwrap_or("");
            let mut parts = first.split_whitespace();
            let method = parts.next().unwrap_or("GET");
            let target = parts.next().unwrap_or("/");
            recorded.lock().unwrap().push(format!("{method} {target}"));
            write_mock_upstream_response(&mut stream, target, &capabilities_ok);
        }
    });
    (addr, stop, jh)
}
fn write_mock_upstream_response(
    stream: &mut TcpStream,
    target: &str,
    capabilities_ok: &AtomicBool,
) {
    let (status, reason, body) = if target == "/api/health/capabilities" {
        if capabilities_ok.load(Ordering::SeqCst) {
            (
                200,
                "OK",
                json!({
                    "status": "available",
                    "source": "mock-nestjs-capabilities",
                    "capabilities": { "communityRead": "available" }
                })
                .to_string(),
            )
        } else {
            (500, "Internal Server Error", "upstream failure".to_string())
        }
    } else if target == "/api/health/ready" {
        (200, "OK", json!({ "status": "ready" }).to_string())
    } else {
        (200, "OK", json!({ "upstreamHandled": target }).to_string())
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn seed_family_and_episode_catalog() -> Vec<CatalogTitle> {
    let novel: CatalogTitle = serde_json::from_value(json!({
        "id": "novel-orig-1",
        "slug": "novel-orig-1",
        "type": "webnovel",
        "title": "원작 아틀리에 연대기",
        "genres": ["판타지"],
        "tags": ["회귀", "마법"],
        "stats": { "views": 95000.0, "ratingAvg": 4.9, "ratingCount": 500.0 }
    }))
    .unwrap();
    let webtoon: CatalogTitle = serde_json::from_value(json!({
        "id": "nw-119874",
        "slug": "nw-119874",
        "type": "webtoon",
        "title": "덴마",
        "genres": ["판타지", "SF"],
        "tags": ["회귀", "군상극"],
        "adaptedFrom": "novel-orig-1",
        "stats": { "views": 88000.0, "ratingAvg": 4.8, "ratingCount": 410.0 }
    }))
    .unwrap();
    vec![novel, webtoon]
}
#[test]
fn pg_outage_fails_closed_for_sessions_without_clearing_cookie_and_skips_loopback() {
    let caps_ok = Arc::new(AtomicBool::new(true));
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let (up_addr, stop, jh) = spawn_mock_nest_upstream(Arc::clone(&caps_ok), Arc::clone(&recorded));

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}"));
    cfg.pg_read_settings = Some(PgReadSettings {
        dsn: format!(
            concat!(
                "postgres://app",
                ":p%40ss",
                "@127.0.0.1:{}/toonstudio?sslmode=disable",
            ),
            closed_loopback_port(),
        ),
        max_size: 2,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    });
    let (app, handle) = spawn_server(cfg);
    app.state()
        .catalog
        .seed_for_test(seed_family_and_episode_catalog());
    let mut client = KeepAliveClient::connect(handle.addr());

    // Valid non-demo cookie during PG outage => 503 and NEVER clears session cookie.
    let now_ms = unix_timestamp_ms();
    let user_jwt = sign_session_jwt("real-user-1", 1, TEST_SESSION_SECRET, now_ms);
    let user_enc = encrypt_session_cookie_token(&user_jwt, TEST_SESSION_SECRET).unwrap();
    let user_cookie = format!("toonstudio-auth-session={user_enc}");
    let out_res = client.send("GET", "/api/auth/session", &[("Cookie", &user_cookie)], &[]);
    assert_eq!(out_res.status, 503);
    assert_eq!(out_res.json()["code"], json!("DATABASE_UNAVAILABLE"));
    assert!(!out_res
        .headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("set-cookie")));

    // Health live stays 200 even with valid non-demo cookie; health ready returns 503 on PG failure.
    let live = client.send("GET", "/api/health/live", &[("Cookie", &user_cookie)], &[]);
    assert_eq!(live.status, 200);
    let ready = client.send("GET", "/api/health/ready", &[], &[]);
    assert_eq!(ready.status, 503);
    assert_eq!(ready.json()["incidentId"], json!("inc_core_pg_not_ready"));

    // Demo session (sv=1) authenticates without hitting PG or upstream /api/auth/session.
    let demo_jwt = sign_session_jwt("demo-google", 1, TEST_SESSION_SECRET, now_ms);
    let demo_enc = encrypt_session_cookie_token(&demo_jwt, TEST_SESSION_SECRET).unwrap();
    let demo_cookie = format!("toonstudio-auth-session={demo_enc}");
    let demo_sess = client.send("GET", "/api/auth/session", &[("Cookie", &demo_cookie)], &[]);
    assert_eq!(demo_sess.status, 200);
    assert_eq!(demo_sess.json()["authenticated"], json!(true));
    assert_eq!(demo_sess.json()["user"]["id"], json!("demo-google"));
    assert_eq!(demo_sess.json()["user"]["name"], json!("구글 데모 사용자"));

    // Auth accounts fail closed 503 when PG unreachable.
    let accts = client.send(
        "GET",
        "/api/auth/accounts",
        &[("Cookie", &demo_cookie)],
        &[],
    );
    assert_eq!(accts.status, 503);
    assert_eq!(accts.json()["code"], json!("DATABASE_UNAVAILABLE"));

    // Protected route /api/research/brief skips upstream loopback /api/auth/session when pg_read is set.
    let research = client.send(
        "POST",
        "/api/research/brief",
        &[
            ("x-user-id", demo_jwt.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        r#"{"question":"배경 자료"}"#.as_bytes(),
    );
    assert_eq!(research.status, 503);
    assert_eq!(research.json()["code"], json!("RESEARCH_NOT_CONFIGURED"));

    // Anonymous /api/auth/session clears cookie.
    let anon_sess = client.send("GET", "/api/auth/session", &[], &[]);
    assert_eq!(anon_sess.status, 200);
    assert_eq!(anon_sess.json()["authenticated"], json!(false));
    assert!(anon_sess
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("set-cookie") && v.contains("Max-Age=0")));

    // /api/health/capabilities delegates to legacy upstream rather than synthesizing hybrid JSON.
    let caps = client.send("GET", "/api/health/capabilities", &[], &[]);
    assert_eq!(caps.status, 200);
    assert_eq!(caps.json()["source"], json!("mock-nestjs-capabilities"));
    caps_ok.store(false, Ordering::SeqCst);
    let caps_down = client.send("GET", "/api/health/capabilities", &[], &[]);
    assert_eq!(caps_down.status, 503);

    // /api/config delegates to legacy upstream when PG read fails and legacy upstream is configured.
    let cfg_proxy = client.send("GET", "/api/config", &[], &[]);
    assert_eq!(cfg_proxy.status, 200);
    assert_eq!(cfg_proxy.json()["upstreamHandled"], json!("/api/config"));

    stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect(up_addr);
    jh.join().unwrap();
    handle.shutdown();

    let hits = recorded.lock().unwrap();
    assert!(!hits.iter().any(|h| h == "GET /api/auth/session"));
    assert!(hits.iter().any(|h| h == "GET /api/health/capabilities"));
}
#[test]
fn tier1_catalog_pg_fail_soft_families_episodes_and_cover_head() {
    let _kmas_env = crate::graduated_support::lock_unconfigured_kmas_env();
    let mut cfg = base_config();
    cfg.pg_read_settings = Some(PgReadSettings {
        dsn: format!(
            "postgres://app:pw@127.0.0.1:{}/toonstudio?sslmode=disable",
            closed_loopback_port()
        ),
        max_size: 2,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    });
    let (app, handle) = spawn_server(cfg);
    app.state()
        .catalog
        .seed_for_test(seed_family_and_episode_catalog());
    let mut client = KeepAliveClient::connect(handle.addr());

    // /api/config fails soft to NestJS DEFAULTS on DB error.
    let cfg_res = client.send("GET", "/api/config", &[], &[]);
    assert_eq!(cfg_res.status, 200);
    let cfg_json = cfg_res.json();
    assert_eq!(cfg_json["billingMode"], json!("free"));
    assert_eq!(cfg_json["showCovers"], json!(true));
    assert_eq!(
        cfg_json["maintenanceMessage"],
        json!("시스템 점검 중이에요.")
    );
    assert!(cfg_res
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "no-store"));
    assert_eq!(
        cfg_res.header("x-toonstudio-config-fallback"),
        Some("degraded")
    );

    // /api/home includes families and fails soft with reviewsStatus=unavailable.
    let home = client.send("GET", "/api/home", &[], &[]);
    assert_eq!(home.status, 200);
    let home_json = home.json();
    assert_eq!(home_json["reviewsStatus"], json!("unavailable"));
    assert_eq!(home_json["stats"]["reviews"], json!(0));
    let families = home_json["families"].as_array().unwrap();
    assert_eq!(families.len(), 1);
    assert_eq!(families[0]["original"]["id"], json!("novel-orig-1"));
    assert_eq!(families[0]["adaptations"][0]["id"], json!("nw-119874"));
    assert!(home
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v.contains("public, max-age=30")));

    // /api/titles/:id attaches episodes (from title-episodes.json), family, similar, and reviewsStatus.
    let detail = client.send("GET", "/api/titles/nw-119874", &[], &[]);
    assert_eq!(detail.status, 200);
    assert_eq!(
        detail.header("cache-control"),
        Some("private, no-store, max-age=0")
    );
    let d_json = detail.json();
    assert_eq!(d_json["reviewsStatus"], json!("unavailable"));
    assert_eq!(d_json["hasFamily"], json!(true));
    assert_eq!(d_json["original"]["id"], json!("novel-orig-1"));
    assert_eq!(d_json["source"], json!("server-catalog"));
    assert!(d_json["generatedAt"].as_str().is_some());
    assert!(!d_json["similar"].as_array().unwrap().is_empty());
    assert_eq!(d_json["title"]["totalEpisodes"], json!(1414));
    assert!(!d_json["episodes"].as_array().unwrap().is_empty());

    // /api/titles/:id/reviews fails closed 503 when PG unreachable.
    let reviews_err = client.send("GET", "/api/titles/nw-119874/reviews", &[], &[]);
    assert_eq!(reviews_err.status, 503);
    assert_eq!(reviews_err.json()["code"], json!("DATABASE_UNAVAILABLE"));
    assert_eq!(reviews_err.header("cache-control"), Some("no-store"));

    // HEAD /api/cover reaches cover handler over HTTP without sending body.
    let cover_head = client.send("HEAD", "/api/cover?u=https://evil.test/x.png", &[], &[]);
    assert_eq!(cover_head.status, 403);
    assert!(cover_head.body.is_empty());

    handle.shutdown();

    // Without PG configured, /api/titles/:id preserves catalog rating_avg and /reviews returns empty JSON array.
    let (app2, handle2) = spawn_server(base_config());
    app2.state()
        .catalog
        .seed_for_test(seed_family_and_episode_catalog());
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    let detail_no_pg = client2.send("GET", "/api/titles/nw-119874", &[], &[]);
    assert_eq!(detail_no_pg.status, 200);
    assert_eq!(detail_no_pg.json()["reviewsStatus"], json!("available"));
    assert_eq!(detail_no_pg.json()["reviewAvg"], json!(4.8));
    assert!(detail_no_pg
        .header("cache-control")
        .is_some_and(|v| v.contains("public, max-age=30")));
    let empty_reviews = client2.send("GET", "/api/titles/nw-119874/reviews", &[], &[]);
    assert_eq!(empty_reviews.status, 200);
    assert_eq!(
        empty_reviews.header("cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(empty_reviews.json(), json!([]));
    handle2.shutdown();
}
