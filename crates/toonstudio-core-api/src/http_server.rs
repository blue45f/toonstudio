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
use crate::routes::{dispatch_from_peer, CoreState};
use crate::security_middleware::{
    apply_cors_headers, check_edge_origin_auth, check_runtime_role_guard,
    format_exception_response, resolve_request_id, ApiError, RequestContext,
};

const MAX_QUEUE_CAPACITY: usize = 512;
const MAX_KEEPALIVE_REQUESTS: usize = 1_000;
const MAX_RETAINED_HEAD_BUF_BYTES: usize = 16 * 1024;
const WS_THREAD_STACK_BYTES: usize = 1024 * 1024;

pub(crate) struct WsSlotGuard(Arc<AtomicUsize>);

impl WsSlotGuard {
    pub(crate) fn counter(&self) -> Arc<AtomicUsize> {
        Arc::clone(&self.0)
    }
}

impl Drop for WsSlotGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

pub(crate) fn try_acquire_ws_slot(active_ws: &Arc<AtomicUsize>, limit: usize) -> Option<WsSlotGuard> {
    let mut current = active_ws.load(Ordering::SeqCst);
    loop {
        if current >= limit {
            return None;
        }
        match active_ws.compare_exchange_weak(
            current,
            current + 1,
            Ordering::SeqCst,
            Ordering::SeqCst,
        ) {
            Ok(_) => return Some(WsSlotGuard(Arc::clone(active_ws))),
            Err(observed) => current = observed,
        }
    }
}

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
    drain_ws_tunnels(&active_ws);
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

fn write_ws_busy_503(writer: &mut TcpStream, req: &HttpRequest, started: Instant) {
    let _request = http_metrics::begin(req, started);
    http_metrics::lane("rust_ws");
    let failed = writer.write_all(BUSY_503_RESPONSE).is_err();
    http_metrics::finish(503, failed, 0);
}

fn write_ws_early_response(
    writer: &mut TcpStream,
    req: &HttpRequest,
    started: Instant,
    res: HttpResponse,
    head_buf: &mut Vec<u8>,
) {
    let _request = http_metrics::begin(req, started);
    http_metrics::lane("rust_ws");
    let status = res.status;
    let result = write_http_response_with_buf(writer, false, res, false, head_buf);
    http_metrics::finish(status, result.is_err(), 0);
}

struct WsOffload {
    req: HttpRequest,
    writer: TcpStream,
    tail: Vec<u8>,
    is_native_ws: bool,
    started: Instant,
}

fn offload_websocket_upgrade(
    job: WsOffload,
    state: &Arc<CoreState>,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
    head_buf: &mut Vec<u8>,
) {
    let WsOffload { req, mut writer, tail, is_native_ws, started } = job;
    let request_id = resolve_request_id(&req);
    if let Some(res) = check_edge_origin_auth(&req, &state.config, &request_id) {
        write_ws_early_response(&mut writer, &req, started, res, head_buf);
        return;
    }
    if let Some(mut res) = check_runtime_role_guard(&req, &state.config, &request_id) {
        apply_cors_headers(&req, &mut res, &state.config);
        write_ws_early_response(&mut writer, &req, started, res, head_buf);
        return;
    }
    if stop.load(Ordering::SeqCst) {
        write_ws_busy_503(&mut writer, &req, started);
        return;
    }
    let ws_limit = if is_native_ws {
        crate::realtime::MAX_NATIVE_WS_CONNECTIONS
    } else {
        crate::realtime::ws_upgrade::MAX_WS_TUNNELS
    };
    let Some(slot_guard) = try_acquire_ws_slot(active_ws, ws_limit) else {
        write_ws_busy_503(&mut writer, &req, started);
        return;
    };
    let Ok(mut fallback_writer) = writer.try_clone() else {
        drop(slot_guard);
        write_ws_busy_503(&mut writer, &req, started);
        return;
    };
    let (ws_state, ws_stop) = (Arc::clone(state), Arc::clone(stop));
    let spawn_res = thread::Builder::new()
        .name("core-api-ws".into())
        .stack_size(WS_THREAD_STACK_BYTES)
        .spawn(move || {
            let _ws_request = http_metrics::begin(&req, started);
            http_metrics::lane("rust_ws");
            if ws_stop.load(Ordering::SeqCst) {
                let failed = writer.write_all(BUSY_503_RESPONSE).is_err();
                http_metrics::finish(503, failed, 0);
                return;
            }
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                if is_native_ws {
                    let _slot_guard = slot_guard;
                    let local_ws = Arc::new(AtomicUsize::new(0));
                    crate::routes::dispatch_websocket_upgrade(
                        &req, writer, &tail, &ws_state, request_id, &ws_stop, &local_ws,
                    );
                } else {
                    crate::routes::dispatch_proxy_websocket_upgrade(
                        &req, writer, &tail, &ws_state, request_id, &ws_stop, slot_guard,
                    );
                }
            }));
        });
    if spawn_res.is_err() {
        let failed = fallback_writer.write_all(BUSY_503_RESPONSE).is_err();
        http_metrics::boundary("ws_spawn", started.elapsed(), 503, failed);
    }
}

fn handle_connection(
    stream: TcpStream,
    state: &Arc<CoreState>,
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
                let is_native_ws =
                    crate::realtime::is_native_ws_upgrade_request(&req, &state.config);
                let is_proxy_ws =
                    !is_native_ws && crate::realtime::ws_upgrade::is_websocket_upgrade_request(&req);
                if is_native_ws || is_proxy_ws {
                    let tail = reader.buffer().to_vec();
                    let job = WsOffload { req, writer, tail, is_native_ws, started };
                    offload_websocket_upgrade(job, state, stop, active_ws, &mut head_buf);
                    break;
                }
                let _request = http_metrics::begin(&req, started);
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
#[path = "http_server_tests.rs"]
mod tests;
