//! 순수 `std::net::TcpListener` 기반 바운디드 워커 풀 HTTP/1.1 + Keep-Alive + chunked/SSE 서버.

use crate::http_types::write_pair;
use bytes::{Bytes, BytesMut};
use serde_json::json;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crate::http_types::{
    parse_request_target, reason_phrase, HttpMethod, HttpRequest, HttpResponse, ResponseBody,
};
use crate::routes::{dispatch_from_peer, strangler_proxy, CoreState};
use crate::security_middleware::{
    apply_cors_headers, body_limit_for_path, check_edge_origin_auth, check_runtime_role_guard,
    format_exception_response, resolve_request_id, ApiError, RequestContext,
};

const MAX_QUEUE_CAPACITY: usize = 512;
const MAX_HEADER_COUNT: usize = 128;
const MAX_HEADER_LINE_BYTES: usize = 16 * 1024;
const MAX_HEADER_TOTAL_BYTES: usize = 64 * 1024;
const CONNECTION_IO_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_KEEPALIVE_REQUESTS: usize = 1_000;

struct QueueState {
    streams: VecDeque<TcpStream>,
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
    storage: Arc<dyn crate::storage::CoreStorage>,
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
        self.storage.flush_durability();
    }

    fn signal_stop(&self) {
        if self.stop.swap(true, Ordering::SeqCst) {
            return;
        }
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
        storage: Arc::clone(&state.storage),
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
                        guard.streams.push_back(stream);
                        pool.cond.notify_one();
                        None
                    }
                };
                if let Some(mut s) = rejected {
                    send_busy_503(&mut s);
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
        let stream = {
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
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            handle_connection(stream, &state, &stop, &active_ws);
        }));
    }
}

fn send_busy_503(stream: &mut TcpStream) {
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let body = br#"{"statusCode":503,"error":"Service Unavailable","message":"Request could not be completed"}"#;
    let mut ibuf = itoa::Buffer::new();
    let len_str = ibuf.format(body.len());
    let head = format!(
        "HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {len_str}\r\nConnection: close\r\n\r\n"
    );
    let _ = write_pair(stream, head.as_bytes(), body);
}

enum ReadOutcome {
    Ready {
        req: HttpRequest,
        keep_alive: bool,
    },
    Eof,
    BadRequest,
    PayloadTooLarge {
        path: String,
        headers: Vec<(String, String)>,
        limit: usize,
    },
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

    for _ in 0..MAX_KEEPALIVE_REQUESTS {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        match read_http_request(&mut reader, stop) {
            ReadOutcome::Eof => break,
            ReadOutcome::BadRequest => {
                let res = build_parse_error(400, "Bad Request", "/", &[], state);
                let _ = write_http_response(&mut writer, false, res, false);
                break;
            }
            ReadOutcome::PayloadTooLarge {
                path,
                headers,
                limit,
            } => {
                let msg = format!("Payload exceeds limit ({limit} bytes)");
                let res = build_parse_error(413, &msg, &path, &headers, state);
                let _ = write_http_response(&mut writer, false, res, false);
                break;
            }
            ReadOutcome::Ready { req, keep_alive } => {
                if crate::realtime::is_native_ws_upgrade_request(&req, &state.config)
                    || strangler_proxy::is_websocket_upgrade_request(&req)
                {
                    let request_id = resolve_request_id(&req);
                    if let Some(res) = check_edge_origin_auth(&req, &state.config, &request_id) {
                        let _ = write_http_response(&mut writer, false, res, false);
                        break;
                    }
                    if let Some(mut res) =
                        check_runtime_role_guard(&req, &state.config, &request_id)
                    {
                        apply_cors_headers(&req, &mut res, &state.config);
                        let _ = write_http_response(&mut writer, false, res, false);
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
                match write_http_response(&mut writer, is_head, res, keep_alive) {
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
    let request_id = resolve_request_id(&dummy);
    let ctx = RequestContext {
        request_id,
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

fn read_bounded_line(
    reader: &mut BufReader<TcpStream>,
    max_len: usize,
) -> std::io::Result<Option<String>> {
    let mut raw = Vec::with_capacity(128);
    loop {
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            return if raw.is_empty() {
                Ok(None)
            } else {
                Ok(Some(String::from_utf8_lossy(&raw).into_owned()))
            };
        }
        if let Some(pos) = memchr::memchr(b'\n', buf) {
            let take = pos + 1;
            if raw.len() + take > max_len {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "line too long",
                ));
            }
            raw.extend_from_slice(&buf[..take]);
            reader.consume(take);
            if raw.last() == Some(&b'\n') {
                raw.pop();
            }
            if raw.last() == Some(&b'\r') {
                raw.pop();
            }
            if raw.iter().any(|&b| b == b'\r' || b == 0) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "invalid control byte in line",
                ));
            }
            return Ok(Some(String::from_utf8_lossy(&raw).into_owned()));
        }
        let len = buf.len();
        if raw.len() + len > max_len {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "line too long",
            ));
        }
        raw.extend_from_slice(buf);
        reader.consume(len);
    }
}

fn wait_for_request_bytes(reader: &mut BufReader<TcpStream>, stop: &AtomicBool) -> bool {
    let poll = Duration::from_millis(200);
    let _ = reader.get_ref().set_read_timeout(Some(poll));
    let mut waited = Duration::ZERO;
    loop {
        if stop.load(Ordering::SeqCst) {
            return false;
        }
        match reader.fill_buf() {
            Ok([]) => return false,
            Ok(_) => {
                let _ = reader
                    .get_ref()
                    .set_read_timeout(Some(CONNECTION_IO_TIMEOUT));
                return true;
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                waited += poll;
                if waited >= CONNECTION_IO_TIMEOUT {
                    return false;
                }
            }
            Err(_) => return false,
        }
    }
}

const MAX_EMPTY_REQUEST_LINES: usize = 4;
const MAX_TRAILER_LINES: usize = 32;
const MAX_TRAILER_BYTES: usize = 8 * 1024;

fn read_request_line(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
) -> Option<Result<(HttpMethod, String, bool), ()>> {
    let mut empty_lines = 0_usize;
    loop {
        if !wait_for_request_bytes(reader, stop) {
            return None;
        }
        let line = match read_bounded_line(reader, MAX_HEADER_LINE_BYTES) {
            Ok(Some(l)) => l,
            Ok(None) => return None,
            Err(_) => return Some(Err(())),
        };
        if line.is_empty() {
            empty_lines += 1;
            if empty_lines > MAX_EMPTY_REQUEST_LINES {
                return Some(Err(()));
            }
            continue;
        }
        let mut parts = line.split_whitespace();
        let method = parts.next().map(HttpMethod::parse);
        let target = parts.next();
        let version = parts.next();
        if parts.next().is_some() {
            return Some(Err(()));
        }
        let (Some(method), Some(target), Some(ver)) = (method, target, version) else {
            return Some(Err(()));
        };
        if !ver.starts_with("HTTP/1.") {
            return Some(Err(()));
        }
        return Some(Ok((method, target.to_string(), ver == "HTTP/1.1")));
    }
}

struct ParsedHeaders {
    headers: Vec<(String, String)>,
    content_length: Option<usize>,
    is_chunked: bool,
    keep_alive: bool,
}

fn parse_headers(
    reader: &mut BufReader<TcpStream>,
    default_keep_alive: bool,
) -> Result<ParsedHeaders, ()> {
    let mut headers = Vec::new();
    let mut total_bytes = 0usize;
    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;
    let mut keep_alive = default_keep_alive;
    loop {
        let line = read_bounded_line(reader, MAX_HEADER_LINE_BYTES)
            .map_err(|_| ())?
            .ok_or(())?;
        if line.is_empty() {
            break;
        }
        total_bytes += line.len() + 2;
        if headers.len() >= MAX_HEADER_COUNT || total_bytes > MAX_HEADER_TOTAL_BYTES {
            return Err(());
        }
        let (k, v) = line.split_once(':').ok_or(())?;
        let key = k.trim().to_ascii_lowercase();
        let val = v.trim().to_string();
        if key == "content-length" {
            if val.is_empty() || !val.bytes().all(|b| b.is_ascii_digit()) {
                return Err(());
            }
            let parsed = val.parse::<usize>().map_err(|_| ())?;
            if content_length.is_some_and(|prev| prev != parsed) {
                return Err(());
            }
            content_length = Some(parsed);
        } else if key == "transfer-encoding" && val.to_ascii_lowercase().contains("chunked") {
            is_chunked = true;
        } else if key == "connection" {
            let lower = val.to_ascii_lowercase();
            if lower.split(',').any(|t| t.trim() == "close") {
                keep_alive = false;
            } else if lower.split(',').any(|t| t.trim() == "keep-alive") {
                keep_alive = true;
            }
        }
        headers.push((key, val));
    }
    if is_chunked && content_length.is_some() {
        return Err(());
    }
    Ok(ParsedHeaders {
        headers,
        content_length,
        is_chunked,
        keep_alive,
    })
}

fn read_http_request(reader: &mut BufReader<TcpStream>, stop: &AtomicBool) -> ReadOutcome {
    let (method, raw_target, is_http_11) = match read_request_line(reader, stop) {
        None => return ReadOutcome::Eof,
        Some(Err(())) => return ReadOutcome::BadRequest,
        Some(Ok(v)) => v,
    };
    let Ok(ParsedHeaders {
        headers,
        content_length,
        is_chunked,
        keep_alive,
    }) = parse_headers(reader, is_http_11)
    else {
        return ReadOutcome::BadRequest;
    };
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(&raw_target);
    let limit = body_limit_for_path(&normalized_lower_path);

    let body = if is_chunked {
        match read_body_chunked(reader, limit) {
            Ok(b) => b,
            Err(true) => {
                return ReadOutcome::PayloadTooLarge {
                    path,
                    headers,
                    limit,
                }
            }
            Err(false) => return ReadOutcome::BadRequest,
        }
    } else if let Some(len) = content_length {
        if len > limit {
            return ReadOutcome::PayloadTooLarge {
                path,
                headers,
                limit,
            };
        }
        match read_body_exact(reader, len) {
            Ok(b) => b,
            Err(()) => return ReadOutcome::BadRequest,
        }
    } else {
        Bytes::new()
    };

    ReadOutcome::Ready {
        req: HttpRequest {
            method,
            raw_target,
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers,
            body,
        },
        keep_alive,
    }
}

fn read_body_exact(reader: &mut BufReader<TcpStream>, len: usize) -> Result<Bytes, ()> {
    if len == 0 {
        return Ok(Bytes::new());
    }
    let mut buf = BytesMut::zeroed(len);
    reader.read_exact(&mut buf).map_err(|_| ())?;
    Ok(buf.freeze())
}

fn read_body_chunked(reader: &mut BufReader<TcpStream>, limit: usize) -> Result<Bytes, bool> {
    let mut out = BytesMut::new();
    loop {
        let line = read_bounded_line(reader, 1024)
            .map_err(|_| false)?
            .ok_or(false)?;
        let hex = line.split(';').next().unwrap_or("").trim();
        if hex.is_empty() || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(false);
        }
        let size = usize::from_str_radix(hex, 16).map_err(|_| false)?;
        if size == 0 {
            let mut trailer_lines = 0_usize;
            let mut trailer_bytes = 0_usize;
            loop {
                let trailer = read_bounded_line(reader, 1024)
                    .map_err(|_| false)?
                    .ok_or(false)?;
                if trailer.is_empty() {
                    return Ok(out.freeze());
                }
                trailer_lines += 1;
                trailer_bytes += trailer.len() + 2;
                if trailer_lines > MAX_TRAILER_LINES
                    || trailer_bytes > MAX_TRAILER_BYTES
                    || !trailer.contains(':')
                {
                    return Err(false);
                }
            }
        }
        if out.len().checked_add(size).is_none_or(|n| n > limit) {
            return Err(true);
        }
        let start = out.len();
        out.resize(start + size, 0);
        reader.read_exact(&mut out[start..]).map_err(|_| false)?;
        let mut crlf = [0u8; 2];
        reader.read_exact(&mut crlf).map_err(|_| false)?;
        if crlf != *b"\r\n" {
            return Err(false);
        }
    }
}

fn write_http_response(
    writer: &mut TcpStream,
    is_head: bool,
    mut res: HttpResponse,
    keep_alive: bool,
) -> std::io::Result<bool> {
    let mut ibuf = itoa::Buffer::new();
    let status_str = ibuf.format(res.status);
    let reason = reason_phrase(res.status);
    let mut head = String::with_capacity(512);
    head.push_str("HTTP/1.1 ");
    head.push_str(status_str);
    head.push(' ');
    head.push_str(reason);
    head.push_str("\r\n");

    for (k, v) in &res.headers {
        if k.eq_ignore_ascii_case("content-length")
            || k.eq_ignore_ascii_case("connection")
            || k.eq_ignore_ascii_case("transfer-encoding")
        {
            continue;
        }
        head.push_str(k);
        head.push_str(": ");
        head.push_str(v);
        head.push_str("\r\n");
    }
    head.push_str(if keep_alive {
        "Connection: keep-alive\r\n"
    } else {
        "Connection: close\r\n"
    });

    match std::mem::replace(&mut res.body, ResponseBody::Bytes(Bytes::new())) {
        ResponseBody::Bytes(body) => {
            if res.status != 204 && res.status != 304 && !(100..200).contains(&res.status) {
                let mut lbuf = itoa::Buffer::new();
                head.push_str("Content-Length: ");
                head.push_str(lbuf.format(body.len()));
                head.push_str("\r\n");
            }
            head.push_str("\r\n");
            let payload = if is_head || res.status == 204 {
                &[][..]
            } else {
                &body
            };
            write_pair(writer, head.as_bytes(), payload)?;
            writer.flush()?;
        }
        ResponseBody::SseFrames(frames) => {
            head.push_str("Transfer-Encoding: chunked\r\n\r\n");
            writer.write_all(head.as_bytes())?;
            writer.flush()?;
            if !is_head {
                for frame in frames {
                    write_chunk(writer, frame.as_bytes())?;
                }
                writer.write_all(b"0\r\n\r\n")?;
                writer.flush()?;
            }
        }
        ResponseBody::SseChannel(rx) => {
            head.push_str("Transfer-Encoding: chunked\r\n\r\n");
            writer.write_all(head.as_bytes())?;
            writer.flush()?;
            if !is_head {
                for frame in rx {
                    write_chunk(writer, frame.as_bytes())?;
                }
                writer.write_all(b"0\r\n\r\n")?;
                writer.flush()?;
            }
        }
    }
    Ok(keep_alive)
}

fn write_chunk(writer: &mut TcpStream, data: &[u8]) -> std::io::Result<()> {
    if data.is_empty() {
        return Ok(());
    }
    let header = format!("{:x}\r\n", data.len());
    writer.write_all(header.as_bytes())?;
    writer.write_all(data)?;
    writer.write_all(b"\r\n")?;
    writer.flush()
}
