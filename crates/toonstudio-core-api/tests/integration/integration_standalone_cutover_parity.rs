//! 단독 Rust 컷오버 실소켓 통합 테스트:
//! - `SharedRateLimiter` 라이브 적용 및 헬스 경로 면제 · 비신뢰 포워딩 헤더 스푸핑 차단
//! - 혼합 Strangler 모드 무이중카운트 (`active_bucket_count() == 0` -> 네이티브 경로 `1`)
//! - `GET`/`HEAD /api/integrations/developer-manifest` 조건부 요청 및 픽스처 바이트 일치
//! - `POST /api/fortune/source/zodiac` 결정적 응답·캐시 헤더·입력 검증

#![forbid(unsafe_code)]


use crate::common::{base_config, KeepAliveClient};
use serde_json::json;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::routes::shared_rate_limit::{RATE_LIMITED_CODE, RATE_LIMITED_MESSAGE};
use toonstudio_core_api::routes::CoreState;

const MANIFEST_BODY: &[u8] =
    include_bytes!("../../src/routes/fixtures/integrations-developer-manifest.json");
const MANIFEST_ETAG: &str =
    include_str!("../../src/routes/fixtures/integrations-developer-manifest.etag");
const MANIFEST_CACHE_CONTROL: &str = "public, max-age=300, s-maxage=300";
const FORTUNE_CACHE_CONTROL: &str = "private, no-store, max-age=0";

fn start_with_state(
    config: toonstudio_core_api::config::ServerConfig,
) -> (Arc<CoreState>, ServerHandle) {
    let state = Arc::new(CoreState::new(config));
    let handle = start_server("127.0.0.1:0", Arc::clone(&state)).expect("start core server");
    (state, handle)
}

fn spawn_mock_nest_upstream(
    recorded: Arc<Mutex<Vec<String>>>,
) -> (SocketAddr, Arc<AtomicBool>, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock nest upstream");
    let addr = listener.local_addr().unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let handle = thread::spawn(move || {
        while !stop_flag.load(Ordering::SeqCst) {
            let Ok((mut stream, _)) = listener.accept() else {
                break;
            };
            if stop_flag.load(Ordering::SeqCst) {
                break;
            }
            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
            let mut buf = [0u8; 4096];
            let Ok(n) = stream.read(&mut buf) else {
                continue;
            };
            if n == 0 {
                continue;
            }
            let head = String::from_utf8_lossy(&buf[..n]);
            let first = head.lines().next().unwrap_or("");
            let mut parts = first.split_whitespace();
            let method = parts.next().unwrap_or("GET");
            let target = parts.next().unwrap_or("/");
            recorded.lock().unwrap().push(format!("{method} {target}"));

            let body = json!({ "upstream": "mock-nest", "target": target }).to_string();
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
            let _ = stream.flush();
        }
    });
    (addr, stop, handle)
}

#[test]
fn standalone_shared_rate_limiter_enforces_guest_token_limit_and_exempts_health() {
    let (state, handle) = start_with_state(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    for idx in 0..30 {
        let res = client.send("POST", "/api/creator/review/test-rate-limit", &[], b"{}");
        assert_ne!(
            res.status,
            429,
            "request {} should not be rate limited",
            idx + 1
        );
    }
    assert_eq!(state.rate_limiter.active_bucket_count(), 1);

    let limited = client.send("POST", "/api/creator/review/test-rate-limit", &[], b"{}");
    assert_eq!(limited.status, 429);
    let retry_after: u64 = limited
        .header("retry-after")
        .expect("Retry-After header")
        .parse()
        .expect("numeric Retry-After");
    assert!((1..=60).contains(&retry_after));
    assert_eq!(
        limited.json(),
        json!({
            "statusCode": 429,
            "code": RATE_LIMITED_CODE,
            "message": RATE_LIMITED_MESSAGE,
        })
    );

    // 비신뢰 클라이언트는 X-Forwarded-For·CF-Connecting-IP·비검증 x-user-id를 바꿔도 한도를 우회할 수 없다.
    let spoofed = client.send(
        "POST",
        "/api/creator/review/test-rate-limit",
        &[
            ("X-Forwarded-For", "198.51.100.99"),
            ("CF-Connecting-IP", "203.0.113.77"),
            ("x-user-id", "spoof-1"),
        ],
        b"{}",
    );
    assert_eq!(spoofed.status, 429);
    let spoofed_user_2 = client.send(
        "POST",
        "/api/creator/review/test-rate-limit",
        &[("X-User-Id", "spoof-2")],
        b"{}",
    );
    assert_eq!(spoofed_user_2.status, 429);
    assert_eq!(state.rate_limiter.active_bucket_count(), 1);

    // 헬스 엔드포인트는 한도 초과 상태에서도 200으로 계속 응답한다.
    assert_eq!(client.send("GET", "/api/health/live", &[], &[]).status, 200);
    assert_eq!(
        client.send("GET", "/api/health/ready", &[], &[]).status,
        200
    );

    drop(client);
    handle.shutdown();
}

#[test]
fn mixed_strangler_mode_avoids_double_counting_proxied_routes_and_counts_native_routes_once() {
    let _kmas_env = crate::graduated_support::lock_unconfigured_kmas_env();
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let (up_addr, up_stop, up_thread) = spawn_mock_nest_upstream(Arc::clone(&recorded));

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}"));
    let (state, handle) = start_with_state(cfg);
    let mut client = KeepAliveClient::connect(handle.addr());

    let posts = client.send("GET", "/api/community/posts", &[], &[]);
    assert_eq!(posts.status, 200);
    assert_eq!(posts.header("x-toonstudio-proxy"), Some("strangler-legacy"));
    assert_eq!(state.rate_limiter.active_bucket_count(), 0);

    // 혼합 모드에서는 developer-manifest·fortune도 NestJS 프록시를 유지하며 이중 카운트하지 않는다.
    let manifest_proxy = client.send("GET", "/api/integrations/developer-manifest", &[], &[]);
    assert_eq!(manifest_proxy.status, 200);
    assert_eq!(
        manifest_proxy.header("x-toonstudio-proxy"),
        Some("strangler-legacy")
    );
    let zodiac_proxy = client.send(
        "POST",
        "/api/fortune/source/zodiac",
        &[],
        br#"{"sign":"aries"}"#,
    );
    assert_eq!(zodiac_proxy.status, 200);
    assert_eq!(
        zodiac_proxy.header("x-toonstudio-proxy"),
        Some("strangler-legacy")
    );
    assert_eq!(state.rate_limiter.active_bucket_count(), 0);

    for (method, path) in [
        ("GET", "/api/commerce/config"),
        ("POST", "/api/commerce/market/fixture/orders"),
        ("POST", "/api/membership/marketplace/credit-payment"),
        ("POST", "/api/commerce/confirm"),
        ("POST", "/api/admin/commerce/orders/fixture/cancel"),
        ("POST", "/api/commerce/webhooks/toss"),
    ] {
        let response = client.send(
            method,
            path,
            &[],
            if method == "POST" { b"{}" } else { b"" },
        );
        assert_eq!(response.status, 200, "{method} {path}");
        assert_eq!(
            response.header("x-toonstudio-proxy"),
            Some("strangler-legacy")
        );
    }
    assert_eq!(state.rate_limiter.active_bucket_count(), 0);
    let seen = recorded.lock().unwrap().clone();
    assert_eq!(
        seen,
        vec![
            "GET /api/community/posts",
            "GET /api/integrations/developer-manifest",
            "POST /api/fortune/source/zodiac",
            "GET /api/commerce/config",
            "POST /api/commerce/market/fixture/orders",
            "POST /api/membership/marketplace/credit-payment",
            "POST /api/commerce/confirm",
            "POST /api/admin/commerce/orders/fixture/cancel",
            "POST /api/commerce/webhooks/toss",
        ]
    );

    // Strangler 접두사와 겹치는 확정 네이티브 경로(/api/studio-ai/status)는 실행 전 1회 집계된다.
    let ai_status = client.send("GET", "/api/studio-ai/status", &[], &[]);
    assert_eq!(ai_status.status, 200);
    assert_eq!(ai_status.header("x-toonstudio-proxy"), None);
    assert_eq!(state.rate_limiter.active_bucket_count(), 1);

    // 순수 Rust 경로(/api/titles)도 동일 읽기 IP 버킷을 공유한다.
    let titles = client.send("GET", "/api/titles", &[], &[]);
    assert_eq!(titles.status, 200);
    assert_eq!(titles.header("x-toonstudio-proxy"), None);
    assert_eq!(state.rate_limiter.active_bucket_count(), 1);

    drop(client);
    handle.shutdown();
    up_stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect(up_addr);
    let _ = up_thread.join();
}

#[test]
fn standalone_developer_manifest_serves_exact_fixture_etag_head_and_conditional_304() {
    let (_state, handle) = start_with_state(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    for path in [
        "/api/integrations/developer-manifest",
        "/api/integrations/developer-manifest/",
    ] {
        let get_res = client.send("GET", path, &[], &[]);
        assert_eq!(get_res.status, 200);
        assert_eq!(get_res.header("etag"), Some(MANIFEST_ETAG));
        assert_eq!(
            get_res.header("cache-control"),
            Some(MANIFEST_CACHE_CONTROL)
        );
        assert_eq!(
            get_res.header("content-type"),
            Some("application/json; charset=utf-8")
        );
        assert_eq!(get_res.body.as_ref(), MANIFEST_BODY);

        let head_res = client.send("HEAD", path, &[], &[]);
        assert_eq!(head_res.status, 200);
        assert_eq!(head_res.header("etag"), Some(MANIFEST_ETAG));
        assert_eq!(
            head_res.header("content-length"),
            Some(MANIFEST_BODY.len().to_string().as_str())
        );
        assert!(head_res.body.is_empty());
    }

    // 304 Not Modified 응답은 본문·Content-Length가 없으므로 Connection: close로 즉시 종결 검증한다.
    let mut cond_client = KeepAliveClient::connect(handle.addr());
    let not_modified = cond_client.send(
        "GET",
        "/api/integrations/developer-manifest",
        &[("If-None-Match", MANIFEST_ETAG), ("Connection", "close")],
        &[],
    );
    assert_eq!(not_modified.status, 304);
    assert_eq!(not_modified.header("etag"), Some(MANIFEST_ETAG));
    assert_eq!(
        not_modified.header("cache-control"),
        Some(MANIFEST_CACHE_CONTROL)
    );
    assert!(not_modified.body.is_empty());

    let reload = client.send(
        "GET",
        "/api/integrations/developer-manifest",
        &[
            ("If-None-Match", MANIFEST_ETAG),
            ("Cache-Control", "no-cache"),
        ],
        &[],
    );
    assert_eq!(reload.status, 200);
    assert_eq!(reload.header("etag"), Some(MANIFEST_ETAG));
    assert_eq!(reload.body.as_ref(), MANIFEST_BODY);

    drop(client);
    handle.shutdown();
}

#[test]
fn standalone_fortune_source_zodiac_returns_deterministic_201_and_validates_payload() {
    let (_state, handle) = start_with_state(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    for path in ["/api/fortune/source/zodiac", "/api/fortune/source/zodiac/"] {
        let res = client.send("POST", path, &[], br#"{"sign":"aries"}"#);
        assert_eq!(res.status, 201);
        assert_eq!(res.header("cache-control"), Some(FORTUNE_CACHE_CONTROL));
        let body = res.json();
        assert_eq!(body["sign"], json!("aries"));
        assert!(body["text"].as_str().is_some_and(|t| !t.is_empty()));
        assert_eq!(body["provenance"]["provider"], json!("ToonStudio local"));
        assert_eq!(body["provenance"]["source"], json!("local-deterministic"));
        assert_eq!(body["provenance"]["timeZone"], json!("Asia/Seoul"));
        assert_eq!(body["provenance"]["status"], json!("local-default"));
        assert_eq!(body["provenance"]["externalStatus"], json!("disabled"));
        assert!(body["provenance"]["sourceDate"]
            .as_str()
            .is_some_and(|d| d.len() == 10));
    }

    for invalid_body in [
        br#"{"sign":"unknown"}"#.as_slice(),
        br#"{"sign":"aries","extra":true}"#.as_slice(),
    ] {
        let bad = client.send("POST", "/api/fortune/source/zodiac", &[], invalid_body);
        assert_eq!(bad.status, 400);
        assert_eq!(bad.header("cache-control"), Some(FORTUNE_CACHE_CONTROL));
        assert_eq!(bad.json()["statusCode"], json!(400));
    }

    drop(client);
    handle.shutdown();
}

#[test]
fn production_mixed_commerce_remains_nest_authoritative() {
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let (up_addr, up_stop, up_thread) = spawn_mock_nest_upstream(recorded.clone());
    let mut cfg = base_config();
    cfg.node_env = "production".into();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}"));
    let (state, handle) = start_with_state(cfg);
    assert!(!state.rust_db_authoritative());
    let mut client = KeepAliveClient::connect(handle.addr());
    for (method, path) in [
        ("GET", "/api/commerce/config"),
        ("GET", "/api/commerce/market/fixture/quote"),
        ("POST", "/api/commerce/market/fixture/orders"),
        ("POST", "/api/commerce/confirm"),
        ("POST", "/api/admin/commerce/orders/fixture/cancel"),
        ("POST", "/api/membership/marketplace/credit-payment"),
        (
            "POST",
            "/api/creator/marketplace/library/acquisitions/fixture",
        ),
    ] {
        let response = client.send(
            method,
            path,
            &[],
            if method == "POST" { b"{}" } else { b"" },
        );
        assert_eq!(response.status, 200, "{method} {path}: {}", response.text());
        assert_eq!(
            response.header("x-toonstudio-proxy"),
            Some("strangler-legacy")
        );
        assert_eq!(response.json()["target"], path);
    }
    drop(client);
    handle.shutdown();
    up_stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect(up_addr);
    let _ = up_thread.join();
}
