use super::{
    accept_loop, clamped_worker_count, drain_ws_tunnels, handle_connection, send_busy_503,
    start_server, try_acquire_ws_slot, QueueState, WorkerPool, BUSY_503_RESPONSE,
};
use bytes::Bytes;
use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const BUSY_503_BODY: &[u8] =
    br#"{"statusCode":503,"error":"Service Unavailable","message":"Request could not be completed"}"#;

#[test]
fn worker_count_clamp_matches_config_bounds() {
    assert_eq!(clamped_worker_count(0), 2);
    assert_eq!(clamped_worker_count(1), 2);
    assert_eq!(clamped_worker_count(2), 2);
    assert_eq!(clamped_worker_count(64), 64);
    assert_eq!(clamped_worker_count(96), 96);
    assert_eq!(clamped_worker_count(128), 128);
    assert_eq!(clamped_worker_count(256), 128);
}

#[test]
fn busy_503_response_constant_matches_body_length_and_payload() {
    let expected = format!(
        "HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        BUSY_503_BODY.len(),
        std::str::from_utf8(BUSY_503_BODY).expect("utf-8 busy 503 body"),
    );
    assert_eq!(BUSY_503_RESPONSE, expected.as_bytes());
    let parsed: serde_json::Value =
        serde_json::from_slice(BUSY_503_BODY).expect("valid busy 503 json");
    assert_eq!(parsed["statusCode"], 503);
    assert_eq!(parsed["error"], "Service Unavailable");
}

#[test]
fn send_busy_503_sets_nonblocking_and_does_not_stall_acceptor() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let addr = listener.local_addr().expect("local addr");
    let mut client = TcpStream::connect(addr).expect("connect client");
    let (mut server_stream, _) = listener.accept().expect("accept stream");
    send_busy_503(&mut server_stream).expect("write busy 503");

    // send_busy_503 이후 소켓이 논블로킹 상태여서 침묵 피어 read가 즉시 WouldBlock을 돌려줘야 한다.
    let mut probe = [0_u8; 1];
    let err = server_stream.read(&mut probe).expect_err("peer sent nothing");
    assert_eq!(err.kind(), ErrorKind::WouldBlock);
    drop(server_stream);

    let mut raw = Vec::new();
    client
        .set_read_timeout(Some(Duration::from_secs(1)))
        .expect("set timeout");
    client.read_to_end(&mut raw).expect("read 503 response");
    assert_eq!(raw, BUSY_503_RESPONSE);

    // 과부하 거절 경로에서 첫 번째 침묵 클라이언트가 뒤따르는 클라이언트 수락을 막지 않는다.
    let overload_listener = TcpListener::bind("127.0.0.1:0").expect("bind overload");
    let overload_addr = overload_listener.local_addr().expect("overload addr");
    let stop = Arc::new(AtomicBool::new(false));
    let pool = Arc::new(WorkerPool {
        queue: Mutex::new(QueueState {
            streams: VecDeque::new(),
            shutdown: true,
        }),
        cond: Condvar::new(),
    });
    let acceptor_stop = Arc::clone(&stop);
    let acceptor_pool = Arc::clone(&pool);
    let handle = thread::spawn(move || accept_loop(overload_listener, acceptor_stop, acceptor_pool));

    let mut stalled_client = TcpStream::connect(overload_addr).expect("connect stalled");
    let started = Instant::now();
    let mut second_client = TcpStream::connect(overload_addr).expect("connect second");
    second_client
        .set_read_timeout(Some(Duration::from_secs(1)))
        .expect("set second timeout");
    let mut second_raw = Vec::new();
    second_client
        .read_to_end(&mut second_raw)
        .expect("read second 503");
    assert_eq!(second_raw, BUSY_503_RESPONSE);
    assert!(started.elapsed() < Duration::from_millis(500));

    let mut stalled_raw = Vec::new();
    stalled_client
        .set_read_timeout(Some(Duration::from_secs(1)))
        .expect("set stalled timeout");
    stalled_client
        .read_to_end(&mut stalled_raw)
        .expect("read stalled 503");
    assert_eq!(stalled_raw, BUSY_503_RESPONSE);

    stop.store(true, Ordering::SeqCst);
    let _ = TcpStream::connect_timeout(&overload_addr, Duration::from_millis(200));
    handle.join().expect("join acceptor");
}

fn read_http_head(stream: &mut TcpStream) -> String {
    let mut head = Vec::new();
    let mut b = [0_u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        let n = stream.read(&mut b).expect("read head byte");
        assert!(n > 0, "unexpected EOF while reading response head");
        head.push(b[0]);
        assert!(head.len() < 16 * 1024);
    }
    String::from_utf8_lossy(&head).into_owned()
}

#[test]
fn ws_slot_guard_enforces_limit_atomically_and_releases_on_panic() {
    let active = Arc::new(AtomicUsize::new(0));
    let g1 = try_acquire_ws_slot(&active, 2).expect("first slot");
    let g2 = try_acquire_ws_slot(&active, 2).expect("second slot");
    assert_eq!(active.load(Ordering::SeqCst), 2);
    assert!(try_acquire_ws_slot(&active, 2).is_none());
    assert_eq!(active.load(Ordering::SeqCst), 2);

    let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        let _guard = g2;
        panic!("simulated ws panic");
    }));
    assert!(panicked.is_err());
    assert_eq!(active.load(Ordering::SeqCst), 1);
    drop(g1);
    assert_eq!(active.load(Ordering::SeqCst), 0);
}

#[test]
fn offloaded_ws_upgrades_do_not_starve_http_workers_and_reject_503_when_saturated() {
    let cfg = crate::config::ServerConfig::from_env_map(|k| match k {
        "CORE_API_WORKERS" => Some("2".into()),
        "RUST_NATIVE_REALTIME" => Some("true".into()),
        _ => None,
    })
    .expect("config");
    let state = Arc::new(crate::routes::CoreState::with_storage(
        cfg,
        Arc::new(crate::storage::InMemoryStorage::new()),
        "in-memory",
    ));
    let handle = start_server("127.0.0.1:0", Arc::clone(&state)).expect("start server");
    let addr = handle.addr();

    // Open 4 simultaneous native WS sessions (> 2 HTTP worker threads).
    let mut ws_clients = Vec::with_capacity(4);
    for _ in 0..4 {
        let mut s = TcpStream::connect(addr).expect("connect ws");
        s.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        s.set_write_timeout(Some(Duration::from_secs(2))).unwrap();
        let req = format!(
            "GET /studio-live HTTP/1.1\r\nHost: {addr}\r\nOrigin: http://localhost:5173\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
        );
        s.write_all(req.as_bytes()).expect("write ws upgrade");
        let head = read_http_head(&mut s);
        assert!(head.starts_with("HTTP/1.1 101 "), "unexpected ws head: {head}");
        ws_clients.push(s);
    }
    assert_eq!(handle.active_ws.load(Ordering::SeqCst), 4);

    // HTTP worker pool must remain completely responsive while all 4 WS sessions are open.
    let mut http = TcpStream::connect(addr).expect("connect health");
    http.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
    http.write_all(
        format!("GET /api/health/live HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n")
            .as_bytes(),
    )
    .expect("write health");
    let mut resp = String::new();
    http.read_to_string(&mut resp).expect("read health");
    assert!(resp.starts_with("HTTP/1.1 200 "), "health starved: {resp}");

    drop(ws_clients);
    handle.shutdown();

    // Pre-saturated active_ws must fail-closed with 503 without altering count.
    let sat_listener = TcpListener::bind("127.0.0.1:0").expect("bind sat");
    let sat_addr = sat_listener.local_addr().expect("sat addr");
    let sat_stop = Arc::new(AtomicBool::new(false));
    let sat_limit = crate::realtime::MAX_NATIVE_WS_CONNECTIONS;
    let sat_ws = Arc::new(AtomicUsize::new(sat_limit));
    let sat_state = Arc::clone(&state);
    let sat_stop_t = Arc::clone(&sat_stop);
    let sat_ws_t = Arc::clone(&sat_ws);
    let server_t = thread::spawn(move || {
        let (stream, _) = sat_listener.accept().expect("accept sat");
        handle_connection(stream, &sat_state, &sat_stop_t, &sat_ws_t);
    });
    let mut sat_client = TcpStream::connect(sat_addr).expect("connect sat");
    sat_client
        .set_read_timeout(Some(Duration::from_secs(2)))
        .unwrap();
    sat_client
        .write_all(
            format!(
                "GET /studio-live HTTP/1.1\r\nHost: {sat_addr}\r\nOrigin: http://localhost:5173\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
            )
            .as_bytes(),
        )
        .expect("write sat upgrade");
    let mut sat_raw = Vec::new();
    sat_client.read_to_end(&mut sat_raw).expect("read sat 503");
    assert_eq!(sat_raw, BUSY_503_RESPONSE);
    server_t.join().expect("join sat");
    assert_eq!(sat_ws.load(Ordering::SeqCst), sat_limit);
}

#[test]
fn proxy_ws_slot_counts_once_and_allows_256th_tunnel_without_double_count() {
    let up = TcpListener::bind("127.0.0.1:0").expect("bind upstream");
    let up_addr = up.local_addr().expect("upstream addr");
    let up_t = thread::spawn(move || {
        let (mut s, _) = up.accept().expect("accept upstream");
        let mut buf = [0_u8; 1024];
        let _ = s.read(&mut buf);
        let _ = s.write_all(
            b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
        );
        let mut sink = [0_u8; 16];
        let _ = s.read(&mut sink);
    });
    let cfg = crate::config::ServerConfig::from_env_map(|k| match k {
        "LEGACY_API_UPSTREAM_URL" => Some(format!("http://{up_addr}")),
        _ => None,
    })
    .expect("proxy cfg");
    let max_tunnels = crate::realtime::ws_upgrade::MAX_WS_TUNNELS;
    let active_ws = Arc::new(AtomicUsize::new(max_tunnels - 1));
    let slot = try_acquire_ws_slot(&active_ws, max_tunnels).expect("256th slot");
    assert_eq!(active_ws.load(Ordering::SeqCst), max_tunnels);
    assert!(try_acquire_ws_slot(&active_ws, max_tunnels).is_none());

    let l = TcpListener::bind("127.0.0.1:0").expect("bind client");
    let addr = l.local_addr().expect("client addr");
    let stop = Arc::new(AtomicBool::new(false));
    let (st, ct) = (
        Arc::clone(&stop),
        crate::security_middleware::RequestContext {
            request_id: "r1".into(),
            auth_user: None,
            auth_source: None,
        },
    );
    let req = crate::http_types::HttpRequest {
        method: crate::http_types::HttpMethod::Get,
        raw_target: "/studio-live".into(),
        path: "/studio-live".into(),
        normalized_lower_path: "/studio-live".into(),
        raw_query: String::new(),
        query: Default::default(),
        headers: vec![
            ("upgrade".into(), "websocket".into()),
            ("connection".into(), "Upgrade".into()),
        ],
        body: Bytes::new(),
    };
    let srv = thread::spawn(move || {
        let (s, _) = l.accept().expect("accept client");
        crate::routes::strangler_proxy::handle_websocket_upgrade_with_slot(
            &req, s, &[], &cfg, &ct, &st, slot,
        );
    });
    let mut client = TcpStream::connect(addr).expect("connect client");
    let head = read_http_head(&mut client);
    assert!(
        head.starts_with("HTTP/1.1 101 "),
        "256th proxy ws rejected: {head}"
    );
    assert_eq!(active_ws.load(Ordering::SeqCst), max_tunnels);
    srv.join().expect("join srv");
    stop.store(true, Ordering::SeqCst);
    drop(client);
    let _ = up_t.join();
    drain_ws_tunnels(&active_ws);
    assert_eq!(active_ws.load(Ordering::SeqCst), max_tunnels - 1);
}

#[test]
fn dispatch_native_ws_with_slot_releases_global_slot_exactly_once_on_rejection() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind listener");
    let addr = listener.local_addr().expect("local addr");
    let client = TcpStream::connect(addr).expect("connect client");
    let (server_stream, _) = listener.accept().expect("accept");
    let active_ws = Arc::new(AtomicUsize::new(0));
    let slot = try_acquire_ws_slot(&active_ws, 1).expect("acquire slot");
    assert_eq!(active_ws.load(Ordering::SeqCst), 1);

    let cfg = crate::config::ServerConfig::from_env_map(|_| None).expect("config");
    let state = crate::routes::CoreState::with_storage(
        cfg,
        Arc::new(crate::storage::InMemoryStorage::new()),
        "in-memory",
    );
    let stop = Arc::new(AtomicBool::new(false));
    let req = crate::http_types::HttpRequest {
        method: crate::http_types::HttpMethod::Get,
        raw_target: "/studio-live".into(),
        path: "/studio-live".into(),
        normalized_lower_path: "/studio-live".into(),
        raw_query: String::new(),
        query: Default::default(),
        headers: vec![
            ("upgrade".into(), "websocket".into()),
            ("connection".into(), "Upgrade".into()),
        ],
        body: Bytes::new(),
    };
    crate::routes::dispatch_native_websocket_upgrade(
        &req,
        server_stream,
        &[],
        &state,
        "req-native-slot".into(),
        &stop,
        slot,
    );
    assert_eq!(active_ws.load(Ordering::SeqCst), 0);
    drop(client);
}
