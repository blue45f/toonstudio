//! 순수 `std::net::TcpListener` 기반 바운디드 워커 풀 HTTP/1.1 + Keep-Alive + chunked/SSE 서버.

use crate::http_metrics;
use bytes::Bytes;
use serde_json::json;
use std::collections::VecDeque;
use std::io::{BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::http_server_read::{read_http_request_with_guard, ReadOutcome, CONNECTION_IO_TIMEOUT};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::{dispatch_from_peer, strangler_proxy, CoreState};
use crate::security_middleware::{
    apply_cors_headers, check_edge_origin_auth, check_runtime_role_guard,
    format_exception_response, resolve_request_id, ApiError, RequestContext,
};

const MAX_QUEUE_CAPACITY: usize = 512;
const MAX_KEEPALIVE_REQUESTS: usize = 1_000;
const MAX_RETAINED_HEAD_BUF_BYTES: usize = 16 * 1024;

struct QueueState {
    streams: VecDeque<(TcpStream, Instant)>,
    shutdown: bool,
}

struct WorkerPool {
    queue: Mutex<QueueState>,
    cond: Condvar,
}

pub struct ServerHandle {
    addr: SocketAddr,
    stop: Arc<AtomicBool>,
    active_ws: Arc<AtomicUsize>,
    pool: Arc<WorkerPool>,
    state: Arc<CoreState>,
    threads: Vec<JoinHandle<()>>,
}

impl ServerHandle {
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn base_url(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub fn shutdown(mut self) {
        self.finalize_shutdown();
    }

    fn finalize_shutdown(&mut self) {
        self.signal_stop();
        for handle in self.threads.drain(..) {
            let _ = handle.join();
        }
        drain_ws_tunnels(&self.active_ws);
        self.state.storage.flush_durability();
    }

    fn signal_stop(&self) {
        if self.stop.swap(true, Ordering::SeqCst) {
            return;
        }
        self.state.shutdown_background_streams();
        {
            if let Ok(mut guard) = self.pool.queue.lock() {
                guard.shutdown = true;
            }
            self.pool.cond.notify_all();
        }
        let wake_addr = if self.addr.ip().is_unspecified() {
            SocketAddr::from(([127, 0, 0, 1], self.addr.port()))
        } else {
            self.addr
        };
        let _ = TcpStream::connect_timeout(&wake_addr, Duration::from_millis(200));
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.finalize_shutdown();
    }
}

fn drain_ws_tunnels(active_ws: &AtomicUsize) {
    for _ in 0..40 {
        if active_ws.load(Ordering::SeqCst) == 0 {
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }
}

pub fn start_server(bind_addr: &str, state: Arc<CoreState>) -> std::io::Result<ServerHandle> {
    let listener = TcpListener::bind(bind_addr)?;
    start_with_listener(listener, state)
}

pub fn start_with_listener(
    listener: TcpListener,
    state: Arc<CoreState>,
) -> std::io::Result<ServerHandle> {
    let addr = listener.local_addr()?;
    let stop = Arc::new(AtomicBool::new(false));
    let active_ws = Arc::new(AtomicUsize::new(0));
    let pool = Arc::new(WorkerPool {
        queue: Mutex::new(QueueState {
            streams: VecDeque::with_capacity(MAX_QUEUE_CAPACITY.min(64)),
            shutdown: false,
        }),
        cond: Condvar::new(),
    });
    let mut threads = spawn_workers(&pool, &state, &stop, &active_ws);
    let accept_stop = Arc::clone(&stop);
    let accept_pool = Arc::clone(&pool);
    let accept_thread = thread::Builder::new()
        .name("core-api-acceptor".into())
        .spawn(move || accept_loop(listener, accept_stop, accept_pool))?;
    threads.push(accept_thread);
    Ok(ServerHandle {
        addr,
        stop,
        active_ws,
        pool,
        state,
        threads,
    })
}

pub fn serve_blocking(listener: TcpListener, state: Arc<CoreState>) -> std::io::Result<()> {
    let stop = Arc::new(AtomicBool::new(false));
    let active_ws = Arc::new(AtomicUsize::new(0));
    let pool = Arc::new(WorkerPool {
        queue: Mutex::new(QueueState {
            streams: VecDeque::with_capacity(MAX_QUEUE_CAPACITY.min(64)),
            shutdown: false,
        }),
        cond: Condvar::new(),
    });
    let workers = spawn_workers(&pool, &state, &stop, &active_ws);
    accept_loop(listener, Arc::clone(&stop), Arc::clone(&pool));
    stop.store(true, Ordering::SeqCst);
    state.shutdown_background_streams();
    if let Ok(mut q) = pool.queue.lock() {
        q.shutdown = true;
        pool.cond.notify_all();
    }
    for worker in workers {
        let _ = worker.join();
    }
    state.storage.flush_durability();
    Ok(())
}

// config.rs::parse_workers와 동일한 워커 수 범위(2..=128)를 유지한다.
const MIN_WORKER_THREADS: usize = 2;
const MAX_WORKER_THREADS: usize = 128;

#[inline]
fn clamped_worker_count(configured: usize) -> usize {
    configured.clamp(MIN_WORKER_THREADS, MAX_WORKER_THREADS)
}

fn spawn_workers(
    pool: &Arc<WorkerPool>,
    state: &Arc<CoreState>,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
) -> Vec<JoinHandle<()>> {
    let count = clamped_worker_count(state.config.worker_threads);
    let mut threads = Vec::with_capacity(count);
    for idx in 0..count {
        let p = Arc::clone(pool);
        let s = Arc::clone(state);
        let st = Arc::clone(stop);
        let ws = Arc::clone(active_ws);
        if let Ok(handle) = thread::Builder::new()
            .name(format!("core-api-worker-{idx}"))
            .stack_size(1024 * 1024)
            .spawn(move || worker_loop(p, s, st, ws))
        {
            threads.push(handle);
        }
    }
    if let Some(monitor) = crate::routes::incidents::start(state, stop) {
        threads.push(monitor);
    }
    threads
}

fn accept_loop(listener: TcpListener, stop: Arc<AtomicBool>, pool: Arc<WorkerPool>) {
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _peer)) => {
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                let rejected = {
                    let mut guard = match pool.queue.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };
                    if guard.shutdown || guard.streams.len() >= MAX_QUEUE_CAPACITY {
                        Some(stream)
                    } else {
                        guard.streams.push_back((stream, Instant::now()));
                        pool.cond.notify_one();
                        None
                    }
                };
                if let Some(mut s) = rejected {
                    let started = Instant::now();
                    let failed = send_busy_503(&mut s).is_err();
                    http_metrics::boundary("busy", started.elapsed(), 503, failed);
                }
            }
            Err(_) => {
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
        }
    }
}

fn worker_loop(
    pool: Arc<WorkerPool>,
    state: Arc<CoreState>,
    stop: Arc<AtomicBool>,
    active_ws: Arc<AtomicUsize>,
) {
    loop {
        let (stream, queued) = {
            let mut guard = match pool.queue.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            while guard.streams.is_empty() && !guard.shutdown {
                guard = match pool.cond.wait(guard) {
                    Ok(g) => g,
                    Err(_) => return,
                };
            }
            if guard.shutdown && guard.streams.is_empty() {
                return;
            }
            match guard.streams.pop_front() {
                Some(s) => s,
                None => continue,
            }
        };
        http_metrics::boundary("queue", queued.elapsed(), 0, false);
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            handle_connection(stream, &state, &stop, &active_ws);
        }));
    }
}

const BUSY_503_RESPONSE: &[u8] = b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: 91\r\nConnection: close\r\n\r\n{\"statusCode\":503,\"error\":\"Service Unavailable\",\"message\":\"Request could not be completed\"}";

fn send_busy_503(stream: &mut TcpStream) -> std::io::Result<()> {
    // 어셉터 스레드가 느리거나 멈춘 클라이언트에 묶이지 않도록 논블로킹 단발 전송만 시도한다.
    stream.set_nonblocking(true)?;
    match stream.write(BUSY_503_RESPONSE) {
        Ok(n) if n == BUSY_503_RESPONSE.len() => Ok(()),
        Ok(_) => Err(std::io::ErrorKind::WriteZero.into()),
        Err(err) => Err(err),
    }
}

fn handle_connection(
    stream: TcpStream,
    state: &CoreState,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
) {
    let _ = stream.set_write_timeout(Some(CONNECTION_IO_TIMEOUT));
    let _ = stream.set_nodelay(true);
    let Ok(read_stream) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::with_capacity(16 * 1024, read_stream);
    let peer = stream.peer_addr().ok().map(|addr| addr.ip());
    let mut writer = stream;
    let mut line_scratch = Vec::with_capacity(256);
    let mut head_buf = Vec::with_capacity(256 + 14 * 48);
    let mut current_read_timeout: Option<Duration> = None;

    for _ in 0..MAX_KEEPALIVE_REQUESTS {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        // Keep-Alive에서 다음 요청을 기다린 시간은 응답 지연에서 제외한다.
        if !crate::http_server_read::wait_for_request_bytes(
            &mut reader,
            stop,
            &mut current_read_timeout,
        ) {
            break;
        }
        let started = Instant::now();
        let raster_upload_admitted = crate::routes::studio_raster_asset::is_admission_opted_in(
            state.config.studio_raster_asset_admission.as_deref(),
        );
        match read_http_request_with_guard(
            &mut reader,
            stop,
            &mut line_scratch,
            &mut current_read_timeout,
            raster_upload_admitted,
        ) {
            ReadOutcome::Eof => break,
            ReadOutcome::BadRequest => {
                let res = build_parse_error(400, "Bad Request", "/", &[], state);
                let status = res.status;
                let failed =
                    write_http_response_with_buf(&mut writer, false, res, false, &mut head_buf)
                        .is_err();
                http_metrics::boundary("parse", started.elapsed(), status, failed);
                break;
            }
            ReadOutcome::PayloadTooLarge {
                path,
                headers,
                limit,
            } => {
                let msg = format!("Payload exceeds limit ({limit} bytes)");
                let res = build_parse_error(413, &msg, &path, &headers, state);
                let status = res.status;
                let failed =
                    write_http_response_with_buf(&mut writer, false, res, false, &mut head_buf)
                        .is_err();
                http_metrics::boundary("parse", started.elapsed(), status, failed);
                break;
            }
            ReadOutcome::Forbidden {
                path,
                headers,
                message,
            } => {
                let mut res = build_parse_error(403, message, &path, &headers, state);
                res.set_static_header("Cache-Control", "private, no-store, max-age=0");
                let status = res.status;
                let failed =
                    write_http_response_with_buf(&mut writer, false, res, false, &mut head_buf)
                        .is_err();
                http_metrics::boundary("parse", started.elapsed(), status, failed);
                break;
            }
            ReadOutcome::Ready { req, keep_alive } => {
                let _request = http_metrics::begin(&req, started);
                if crate::realtime::is_native_ws_upgrade_request(&req, &state.config)
                    || strangler_proxy::is_websocket_upgrade_request(&req)
                {
                    http_metrics::lane("rust_ws");
                    let request_id = resolve_request_id(&req);
                    if let Some(res) = check_edge_origin_auth(&req, &state.config, &request_id) {
                        let status = res.status;
                        let result = write_http_response_with_buf(
                            &mut writer,
                            false,
                            res,
                            false,
                            &mut head_buf,
                        );
                        http_metrics::finish(status, result.is_err(), 0);
                        break;
                    }
                    if let Some(mut res) =
                        check_runtime_role_guard(&req, &state.config, &request_id)
                    {
                        apply_cors_headers(&req, &mut res, &state.config);
                        let status = res.status;
                        let result = write_http_response_with_buf(
                            &mut writer,
                            false,
                            res,
                            false,
                            &mut head_buf,
                        );
                        http_metrics::finish(status, result.is_err(), 0);
                        break;
                    }
                    crate::routes::dispatch_websocket_upgrade(
                        &req,
                        writer,
                        reader.buffer(),
                        state,
                        request_id,
                        stop,
                        active_ws,
                    );
                    break;
                }
                let is_head = req.method == HttpMethod::Head;
                let res = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let _dispatch = http_metrics::stage("dispatch");
                    dispatch_from_peer(&req, state, peer)
                })) {
                    Ok(resp) => resp,
                    Err(_) => build_parse_error(
                        500,
                        "Request could not be completed",
                        &req.path,
                        &req.headers,
                        state,
                    ),
                };
                if head_buf.capacity() > MAX_RETAINED_HEAD_BUF_BYTES {
                    head_buf = Vec::with_capacity(256 + res.headers.len() * 48);
                }
                let status = res.status;
                let size = match &res.body {
                    crate::http_types::ResponseBody::Bytes(bytes) => {
                        if is_head || matches!(status, 204 | 304) {
                            0
                        } else {
                            bytes.len() as u64
                        }
                    }
                    _ => {
                        http_metrics::lane("rust_sse");
                        0
                    }
                };
                let outcome = write_http_response_with_buf(
                    &mut writer,
                    is_head,
                    res,
                    keep_alive,
                    &mut head_buf,
                );
                http_metrics::finish(
                    status,
                    outcome.is_err(),
                    if outcome.is_ok() { size } else { 0 },
                );
                match outcome {
                    Ok(true) => continue,
                    _ => break,
                }
            }
        }
    }
}

fn build_parse_error(
    status: u16,
    message: &str,
    path: &str,
    headers: &[(String, String)],
    state: &CoreState,
) -> HttpResponse {
    let dummy = HttpRequest {
        method: HttpMethod::Get,
        raw_target: path.to_string(),
        path: path.to_string(),
        normalized_lower_path: path.to_ascii_lowercase(),
        raw_query: String::new(),
        query: Default::default(),
        headers: headers.to_vec(),
        body: Bytes::new(),
    };
    let ctx = RequestContext {
        request_id: resolve_request_id(&dummy),
        auth_user: None,
        auth_source: None,
    };
    let label = match status {
        403 => "Forbidden",
        413 => "Payload Too Large",
        _ => "Bad Request",
    };
    let err = ApiError::new(
        status,
        json!({ "statusCode": status, "error": label, "message": message }),
    );
    let mut res = format_exception_response(err, path, &ctx, &state.config);
    apply_cors_headers(&dummy, &mut res, &state.config);
    res
}

use crate::http_server_write::write_http_response_with_buf;

#[cfg(test)]
mod tests {
    use super::{
        accept_loop, clamped_worker_count, send_busy_503, QueueState, WorkerPool,
        BUSY_503_RESPONSE,
    };
    const BUSY_503_BODY: &[u8] =
        br#"{"statusCode":503,"error":"Service Unavailable","message":"Request could not be completed"}"#;
    use std::collections::VecDeque;
    use std::io::{ErrorKind, Read};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Condvar, Mutex};
    use std::thread;
    use std::time::{Duration, Instant};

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
}
