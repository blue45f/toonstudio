//! 순수 `std::net::TcpListener` 기반 바운디드 워커 풀 HTTP/1.1 + Keep-Alive + chunked/SSE 서버.

use crate::http_metrics;
use crate::http_types::write_pair;
use bytes::Bytes;
use serde_json::json;
use std::collections::VecDeque;
use std::io::BufReader;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::http_server_read::{read_http_request, ReadOutcome, CONNECTION_IO_TIMEOUT};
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

fn spawn_workers(
    pool: &Arc<WorkerPool>,
    state: &Arc<CoreState>,
    stop: &Arc<AtomicBool>,
    active_ws: &Arc<AtomicUsize>,
) -> Vec<JoinHandle<()>> {
    let count = state.config.worker_threads.clamp(2, 64);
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

fn send_busy_503(stream: &mut TcpStream) -> std::io::Result<()> {
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let body = br#"{"statusCode":503,"error":"Service Unavailable","message":"Request could not be completed"}"#;
    let mut ibuf = itoa::Buffer::new();
    let mut head = Vec::with_capacity(256);
    head.extend_from_slice(
        b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ",
    );
    head.extend_from_slice(ibuf.format(body.len()).as_bytes());
    head.extend_from_slice(b"\r\nConnection: close\r\n\r\n");
    write_pair(stream, &head, body)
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
        match read_http_request(
            &mut reader,
            stop,
            &mut line_scratch,
            &mut current_read_timeout,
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
    let label = if status == 413 {
        "Payload Too Large"
    } else {
        "Bad Request"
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
