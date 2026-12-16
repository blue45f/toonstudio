//! C4 Cutover 통합 테스트: WebSocket `/socket.io` 터널링, `/api/health/ready` 능동 프로브,
//! Postgres split-brain 가드, 부분 이관 모듈 Strangler 폴스루 및 무상태 Rust 도메인 검증.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, spawn_server, KeepAliveClient, TEST_SESSION_SECRET};
use serde_json::json;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use toonstudio_core_api::aes_gcm::sign_session_jwt;
use toonstudio_core_api::catalog_store::CatalogTitle;
use toonstudio_core_api::crypto::unix_timestamp_ms;

fn spawn_mock_http_upstream(
    ready_ok: Arc<AtomicBool>,
    session_ok: Arc<AtomicBool>,
    recorded: Arc<Mutex<Vec<String>>>,
) -> (SocketAddr, Arc<AtomicBool>, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock upstream");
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
            let mut buf = [0u8; 8192];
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

            let (status, reason, body) = if target == "/api/health/ready" {
                if ready_ok.load(Ordering::SeqCst) {
                    (200, "OK", json!({ "status": "ready" }).to_string())
                } else {
                    (
                        503,
                        "Service Unavailable",
                        json!({ "status": "not_ready" }).to_string(),
                    )
                }
            } else if target == "/api/auth/session" {
                if session_ok.load(Ordering::SeqCst) {
                    (
                        200,
                        "OK",
                        json!({ "authenticated": true, "user": { "id": "pg-user-1" } }).to_string(),
                    )
                } else {
                    (
                        401,
                        "Unauthorized",
                        json!({ "authenticated": false }).to_string(),
                    )
                }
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
    });
    (addr, stop, jh)
}

#[test]
fn websocket_socketio_upgrade_tunnels_frames_bidirectionally() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ws upstream");
    let ws_addr = listener.local_addr().unwrap();
    let seen_req = Arc::new(Mutex::new(String::new()));
    let seen_c = Arc::clone(&seen_req);

    let ws_thread = thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("accept upgraded tunnel");
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        while head.len() < 4096 {
            if stream.read_exact(&mut byte).is_err() {
                break;
            }
            head.push(byte[0]);
            if head.ends_with(b"\r\n\r\n") {
                break;
            }
        }
        *seen_c.lock().unwrap() = String::from_utf8_lossy(&head).into_owned();
        stream
            .write_all(
                b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
            )
            .unwrap();
        stream.flush().unwrap();

        let mut payload = [0u8; 14];
        stream.read_exact(&mut payload).unwrap();
        assert_eq!(&payload, b"PING_WS_TUNNEL");
        stream.write_all(b"PONG_WS_TUNNEL").unwrap();
        stream.flush().unwrap();
    });

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{ws_addr}"));
    let (_app, handle) = spawn_server(cfg);

    let mut client = TcpStream::connect(handle.addr()).expect("connect rust server");
    let _ = client.set_read_timeout(Some(Duration::from_secs(5)));
    client
        .write_all(
            b"GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n\
Host: 127.0.0.1\r\n\
Upgrade: websocket\r\n\
Connection: Upgrade\r\n\
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
Sec-WebSocket-Version: 13\r\n\
X-Request-Id: ws-req-1\r\n\r\n",
        )
        .unwrap();
    client.flush().unwrap();

    let mut resp_head = Vec::new();
    let mut b = [0u8; 1];
    while resp_head.len() < 4096 {
        client.read_exact(&mut b).unwrap();
        resp_head.push(b[0]);
        if resp_head.ends_with(b"\r\n\r\n") {
            break;
        }
    }
    let head_txt = String::from_utf8_lossy(&resp_head);
    assert!(
        head_txt.starts_with("HTTP/1.1 101 Switching Protocols"),
        "{head_txt}"
    );

    client.write_all(b"PING_WS_TUNNEL").unwrap();
    client.flush().unwrap();
    let mut pong = [0u8; 14];
    client.read_exact(&mut pong).unwrap();
    assert_eq!(&pong, b"PONG_WS_TUNNEL");
    drop(client);

    ws_thread.join().unwrap();
    handle.shutdown();

    let captured = seen_req.lock().unwrap();
    assert!(captured.starts_with("GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n"));
    let lower = captured.to_ascii_lowercase();
    assert!(lower.contains("upgrade: websocket"));
    assert!(lower.contains("connection: upgrade"));
    assert!(lower.contains("x-request-id: ws-req-1"));
}

#[test]
fn health_ready_actively_probes_legacy_upstream_200_and_503() {
    let ready_ok = Arc::new(AtomicBool::new(true));
    let session_ok = Arc::new(AtomicBool::new(false));
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let (up_addr, stop, jh) =
        spawn_mock_http_upstream(Arc::clone(&ready_ok), session_ok, Arc::clone(&recorded));

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}"));
    let (_app, handle) = spawn_server(cfg);
    let mut client = KeepAliveClient::connect(handle.addr());

    let ok = client.send("GET", "/api/health/ready", &[], &[]);
    assert_eq!(ok.status, 200);
    assert_eq!(ok.json()["status"], json!("ready"));

    ready_ok.store(false, Ordering::SeqCst);
    let unhealthy = client.send("GET", "/api/health/ready", &[], &[]);
    assert_eq!(unhealthy.status, 503);
    assert_eq!(
        unhealthy.json()["incidentId"],
        json!("inc_legacy_upstream_not_ready")
    );

    stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect(up_addr);
    jh.join().unwrap();

    let down = client.send("GET", "/api/health/ready", &[], &[]);
    assert_eq!(down.status, 503);
    handle.shutdown();
}

#[test]
fn hybrid_cutover_prevents_postgres_split_brain_and_verifies_upstream_session() {
    let ready_ok = Arc::new(AtomicBool::new(true));
    let session_ok = Arc::new(AtomicBool::new(true));
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let (up_addr, stop, jh) =
        spawn_mock_http_upstream(ready_ok, Arc::clone(&session_ok), Arc::clone(&recorded));

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}"));
    let (app, handle) = spawn_server(cfg);
    app.state().catalog.seed_for_test(Vec::new());
    let mut client = KeepAliveClient::connect(handle.addr());

    let ledger = client.send("GET", "/api/health/migration-ledger", &[], &[]);
    assert_eq!(ledger.status, 200);
    assert_eq!(ledger.json()["rustDbAuthoritative"], json!(false));

    // Postgres 소유 상태 도메인은 인메모리 WAL 대신 Nest upstream으로 폴스루
    for path in [
        "/api/me/state",
        "/api/feedback/posts",
        "/api/studio-project-library",
        "/api/titles/t1/reviews",
        "/api/config",
        "/api/studio/ai/monthly-credits/status",
        // 부분 이관 미처리 하위 경로 및 신규 prefix
        "/api/auth/oauth/google",
        "/api/webhooks/stripe",
        "/api/studio-ai/layered-stage",
        "/api/admin/chunked-uploads/purge-expired",
        "/api/collaborations/invitations",
    ] {
        let res = client.send("GET", path, &[], &[]);
        assert_eq!(
            res.status,
            200,
            "expected upstream proxy for {path}: {}",
            res.text()
        );
        assert_eq!(res.json()["upstreamHandled"], json!(path));
    }

    // 잘못된/미정의 경로는 fail-closed 404 유지 (완전 이관된 6개 prefix의 미정의 하위 경로 포함)
    for bad in [
        "/api/titles/reviews",
        "/api/titles//reviews",
        "/api/unknown-domain/test",
        "/api/go/a/b",
        "/api/recommend/extra",
        "/api/creator-resources/unknown",
        "/api/learning/unknown",
        "/api/research/unknown",
        "/api/studio-music/unknown",
    ] {
        let res = client.send("GET", bad, &[], &[]);
        assert_eq!(
            res.status,
            404,
            "expected fail-closed 404 for {bad}: {}",
            res.text()
        );
    }

    // 무상태 인증 필요 경로(/api/research/brief)는 upstream /api/auth/session으로 실세션 확인
    let jwt = sign_session_jwt("pg-user-1", 1, TEST_SESSION_SECRET, unix_timestamp_ms());
    let hdrs = [
        ("x-user-id", jwt.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let allowed = client.send(
        "POST",
        "/api/research/brief",
        &hdrs,
        "{\"question\":\"웹툰 배경\"}".as_bytes(),
    );
    assert_eq!(allowed.status, 503);
    assert_eq!(allowed.json()["code"], json!("RESEARCH_NOT_CONFIGURED"));

    session_ok.store(false, Ordering::SeqCst);
    let revoked = client.send(
        "POST",
        "/api/research/brief",
        &hdrs,
        "{\"question\":\"웹툰 배경\"}".as_bytes(),
    );
    assert_eq!(revoked.status, 401);
    assert_eq!(revoked.json()["code"], json!("RESEARCH_LOGIN_REQUIRED"));

    stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect(up_addr);
    jh.join().unwrap();
    handle.shutdown();

    let hits = recorded.lock().unwrap();
    assert!(hits.iter().any(|h| h == "GET /api/auth/session"));
    assert!(hits.iter().any(|h| h == "GET /api/me/state"));
    assert!(hits.iter().any(|h| h == "GET /api/webhooks/stripe"));
}

#[test]
fn stateless_migrated_routes_roundtrip_over_http() {
    let (app, handle) = spawn_server(base_config());
    let t1: CatalogTitle = serde_json::from_value(json!({
        "id": "t1", "slug": "s1", "type": "webtoon", "title": "별빛 판타지",
        "genres": ["판타지"], "tags": ["마법"], "stats": { "views": 900, "ratingAvg": 4.8, "ratingCount": 40 }
    }))
    .unwrap();
    let t2: CatalogTitle = serde_json::from_value(json!({
        "id": "t2", "slug": "s2", "type": "webtoon", "title": "여명 마도사",
        "genres": ["판타지"], "tags": ["마법", "회귀"], "stats": { "views": 500, "ratingAvg": 4.6, "ratingCount": 20 }
    }))
    .unwrap();
    app.state().catalog.seed_for_test(vec![t1, t2]);

    let mut client = KeepAliveClient::connect(handle.addr());

    let learn = client.send(
        "GET",
        "/api/learning/youtube/search?q=%EC%84%A0%ED%99%94",
        &[],
        &[],
    );
    assert_eq!(learn.status, 200);
    assert!(learn.json()["fallbackUrl"].as_str().is_some());

    let res_status = client.send("GET", "/api/research/status", &[], &[]);
    assert_eq!(res_status.status, 200);
    assert_eq!(res_status.json()["maxQueryLength"], json!(128));

    let providers = client.send("GET", "/api/creator-resources/providers", &[], &[]);
    assert_eq!(providers.status, 200);
    assert_eq!(providers.json().as_array().unwrap().len(), 26);

    let short_q = client.send(
        "GET",
        "/api/creator-resources/search?provider=met&q=a",
        &[],
        &[],
    );
    assert_eq!(short_q.status, 400);

    let unconf = client.send(
        "GET",
        "/api/creator-resources/search?provider=kakao&q=webtoon",
        &[],
        &[],
    );
    assert_eq!(unconf.status, 200);
    assert_eq!(unconf.json()["status"], json!("not_configured"));

    let music_status = client.send("GET", "/api/studio-music/status", &[], &[]);
    assert_eq!(music_status.status, 200);
    assert_eq!(music_status.json()["provider"], json!("elevenlabs"));
    assert_eq!(music_status.json()["maxSeconds"], json!(60));

    let go_ok = client.send(
        "GET",
        "/api/go/ridi?to=https%3A%2F%2Fridibooks.com%2Fbooks%2F1",
        &[],
        &[],
    );
    assert_eq!(go_ok.status, 302);
    assert_eq!(
        go_ok.header("location"),
        Some("https://ridibooks.com/books/1?ridi_affiliate=toonstudio")
    );

    let go_ssrf = client.send("GET", "/api/go/naver?to=https://evil.test/x", &[], &[]);
    assert_eq!(go_ssrf.status, 400);

    let rec = client.send(
        "POST",
        "/api/recommend",
        &[],
        "{\"picked\":[\"판타지\"],\"seedId\":\"t1\"}".as_bytes(),
    );
    assert_eq!(rec.status, 200);
    assert_eq!(rec.json()["similar"][0]["id"], json!("t2"));

    let kmas_bad_q = client.send("GET", "/api/kmas/references", &[], &[]);
    assert_eq!(kmas_bad_q.status, 400);
    assert_eq!(kmas_bad_q.json()["code"], json!("INVALID_QUERY"));

    let kmas_missing = client.send("GET", "/api/kmas/references?q=test", &[], &[]);
    assert_eq!(kmas_missing.status, 503);
    assert_eq!(kmas_missing.json()["code"], json!("KMAS_NOT_CONFIGURED"));

    let csrf_hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let exist_res = client.send(
        "POST",
        "/api/research/existence-check",
        &csrf_hdrs,
        "{\"title\":\"테스트\"}".as_bytes(),
    );
    assert_eq!(exist_res.status, 401);
    assert_eq!(exist_res.json()["code"], json!("RESEARCH_LOGIN_REQUIRED"));

    let digest_res = client.send(
        "POST",
        "/api/research/trend-digest",
        &csrf_hdrs,
        "{\"genre\":\"판타지\"}".as_bytes(),
    );
    assert_eq!(digest_res.status, 401);
    assert_eq!(digest_res.json()["code"], json!("RESEARCH_LOGIN_REQUIRED"));

    let music_gen = client.send(
        "POST",
        "/api/studio-music/generate",
        &csrf_hdrs,
        "{\"prompt\":\"calm atelier\"}".as_bytes(),
    );
    assert_eq!(music_gen.status, 401);
    assert_eq!(music_gen.json()["statusCode"], json!(401));

    handle.shutdown();
}

#[test]
fn outbound_keeps_ssrf_strict_while_trusted_upstream_allows_legacy_and_keepalive_does_not_hang() {
    use std::time::Instant;
    use toonstudio_core_api::outbound_http::{OutboundError, OutboundRequest};

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind keepalive upstream");
    let up_addr = listener.local_addr().unwrap();
    let hold_stop = Arc::new(AtomicBool::new(false));
    let hold_stop_srv = Arc::clone(&hold_stop);

    let up_thread = thread::spawn(move || {
        let mut held = Vec::new();
        for _ in 0..3 {
            let Ok((mut s, _)) = listener.accept() else {
                break;
            };
            let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
            let mut req_buf = [0u8; 4096];
            let n = s.read(&mut req_buf).unwrap_or(0);
            let txt = String::from_utf8_lossy(&req_buf[..n]);
            let target = txt
                .lines()
                .next()
                .and_then(|l| l.split_whitespace().nth(1))
                .unwrap_or("/");
            if target == "/api/health/ready" {
                let _ = s.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 16\r\nConnection: close\r\n\r\n{\"status\":\"ok!\"}",
                );
                let _ = s.flush();
            } else if target.starts_with("/socket.io") {
                let _ = s.write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 18\r\nConnection: keep-alive\r\n\r\n{\"error\":\"denied\"}",
                );
                let _ = s.flush();
                held.push(s);
            } else {
                let _ = s.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 10\r\nConnection: keep-alive\r\n\r\n{\"ka\":123}",
                );
                let _ = s.flush();
                held.push(s);
            }
        }
        while !hold_stop_srv.load(Ordering::SeqCst) {
            thread::sleep(Duration::from_millis(20));
        }
        drop(held);
    });

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{up_addr}/"));
    let (app, handle) = spawn_server(cfg);

    // 1. 일반 state.outbound는 legacy_api_upstream_url(사설/루프백 IP)을 절대 신뢰하지 않는다.
    let ssrf_err = app
        .state()
        .outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{up_addr}/api/health/ready"),
            headers: vec![],
            body: None,
            timeout_ms: 1_500,
            max_response_bytes: 4096,
        })
        .unwrap_err();
    assert!(
        matches!(ssrf_err, OutboundError::InvalidUrl(_)),
        "general outbound must reject loopback legacy upstream, got {ssrf_err:?}"
    );

    // 2. trusted_upstream_outbound만 legacy_api_upstream_url 헬스/세션 확인을 허용한다.
    let trusted_ok = app
        .state()
        .trusted_upstream_outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{up_addr}/api/health/ready"),
            headers: vec![],
            body: None,
            timeout_ms: 1_500,
            max_response_bytes: 4096,
        })
        .expect("trusted upstream outbound succeeds");
    assert_eq!(trusted_ok.status, 200);

    // 3. Strangler HTTP keep-alive + Content-Length 응답이 EOF 대기 없이 즉시 반환된다.
    let mut client = KeepAliveClient::connect(handle.addr());
    let t0 = Instant::now();
    let ka_res = client.send("GET", "/api/creator/keepalive-check", &[], &[]);
    assert!(
        t0.elapsed() < Duration::from_secs(2),
        "keep-alive HTTP response hung for {:?}",
        t0.elapsed()
    );
    assert_eq!(ka_res.status, 200);
    assert_eq!(ka_res.json(), json!({ "ka": 123 }));

    // 4. WebSocket 비-101 응답(401 + keep-alive + Content-Length)이 10초 타임아웃 없이 즉시 반환된다.
    let mut ws_sock = TcpStream::connect(handle.addr()).expect("connect ws");
    let _ = ws_sock.set_read_timeout(Some(Duration::from_secs(3)));
    let t1 = Instant::now();
    ws_sock
        .write_all(
            b"GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n\
Host: 127.0.0.1\r\n\
Upgrade: websocket\r\n\
Connection: Upgrade\r\n\
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
Sec-WebSocket-Version: 13\r\n\r\n",
        )
        .unwrap();
    ws_sock.flush().unwrap();
    let mut raw_ws_resp = Vec::new();
    ws_sock.read_to_end(&mut raw_ws_resp).unwrap();
    assert!(
        t1.elapsed() < Duration::from_secs(2),
        "non-101 WS response hung for {:?}",
        t1.elapsed()
    );
    let resp_str = String::from_utf8_lossy(&raw_ws_resp);
    assert!(resp_str.starts_with("HTTP/1.1 401 Unauthorized\r\n"));
    assert!(resp_str.ends_with("{\"error\":\"denied\"}"));

    hold_stop.store(true, Ordering::SeqCst);
    drop(client);
    handle.shutdown();
    up_thread.join().unwrap();
}
