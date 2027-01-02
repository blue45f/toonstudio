#![forbid(unsafe_code)]
//! HTTP/1.1 요청 라인·헤더·본문(Content-Length / chunked) 바운디드 리더.

use bytes::{Bytes, BytesMut};
use std::io::{BufRead, BufReader, Read};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::security_middleware::body_limit_for_path;

const MAX_HEADER_COUNT: usize = 128;
const MAX_HEADER_LINE_BYTES: usize = 16 * 1024;
const MAX_HEADER_TOTAL_BYTES: usize = 64 * 1024;
pub(super) const CONNECTION_IO_TIMEOUT: Duration = Duration::from_secs(30);
const HEADER_TOTAL_READ_TIMEOUT: Duration = Duration::from_secs(10);
const BODY_TOTAL_READ_TIMEOUT: Duration = Duration::from_secs(60);
const BODY_MAX_TOTAL_READ_TIMEOUT: Duration = Duration::from_secs(120);
const BODY_PROGRESS_BASE_BYTES: usize = 16 * 1024 * 1024;
const BODY_PROGRESS_BYTES_PER_SECOND: usize = 1024 * 1024;

// 만료 전에 실제로 받은 본문 바이트만 시간 예산에 반영한다. 선언 길이,
// 청크 프레이밍과 유휴 시간은 절대 데드라인을 연장하지 않는다.
struct BodyReadBudget {
    started: Instant,
    base_timeout: Duration,
    admitted_bytes: usize,
    received_bytes: usize,
}

impl BodyReadBudget {
    fn new(started: Instant, base_timeout: Duration, admitted_bytes: usize) -> Self {
        Self {
            started,
            base_timeout,
            admitted_bytes,
            received_bytes: 0,
        }
    }

    fn deadline(&self) -> Instant {
        let earned_seconds = self
            .received_bytes
            .saturating_sub(BODY_PROGRESS_BASE_BYTES)
            / BODY_PROGRESS_BYTES_PER_SECOND;
        let total = self
            .base_timeout
            .saturating_add(Duration::from_secs(earned_seconds as u64))
            .min(BODY_MAX_TOTAL_READ_TIMEOUT);
        self.started + total
    }

    fn check_at(&self, now: Instant) -> std::io::Result<()> {
        if now >= self.deadline() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "cumulative body read deadline exceeded",
            ));
        }
        Ok(())
    }

    fn credit_at(&mut self, received: usize, now: Instant) -> std::io::Result<()> {
        self.check_at(now)?;
        self.received_bytes = self
            .received_bytes
            .checked_add(received)
            .filter(|total| *total <= self.admitted_bytes)
            .ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::InvalidData, "body read budget exceeded")
            })?;
        Ok(())
    }

    fn guard_read(
        &mut self,
        stream: &TcpStream,
        current: &mut Option<Duration>,
        received: usize,
    ) -> std::io::Result<()> {
        if received == 0 {
            apply_deadline_timeout(stream, current, self.deadline())
        } else {
            self.credit_at(received, Instant::now())
        }
    }
}
const KEEPALIVE_POLL_INTERVAL: Duration = Duration::from_millis(1_000);
const MAX_EMPTY_REQUEST_LINES: usize = 4;
const MAX_TRAILER_LINES: usize = 32;
const MAX_TRAILER_BYTES: usize = 8 * 1024;
const BODY_READ_CHUNK_BYTES: usize = 64 * 1024;
const MAX_PREALLOC_BODY_BYTES: usize = 1_048_576;

pub(super) enum ReadOutcome {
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
    Forbidden {
        path: String,
        headers: Vec<(String, String)>,
        message: &'static str,
    },
}

fn apply_deadline_timeout(
    stream: &TcpStream,
    current: &mut Option<Duration>,
    deadline: Instant,
) -> std::io::Result<()> {
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::TimedOut,
            "cumulative read deadline exceeded",
        ));
    }
    set_read_timeout_if_changed(stream, current, remaining.min(CONNECTION_IO_TIMEOUT));
    Ok(())
}

fn read_bounded_line_bytes<'a>(
    reader: &mut BufReader<TcpStream>,
    max_len: usize,
    raw: &'a mut Vec<u8>,
    deadline: Option<Instant>,
    current_timeout: &mut Option<Duration>,
) -> std::io::Result<Option<&'a [u8]>> {
    raw.clear();
    loop {
        if reader.buffer().is_empty() {
            if let Some(dl) = deadline {
                apply_deadline_timeout(reader.get_ref(), current_timeout, dl)?;
            }
        }
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            return Ok((!raw.is_empty()).then_some(raw.as_slice()));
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
            return Ok(Some(raw.as_slice()));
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

fn set_read_timeout_if_changed(
    stream: &TcpStream,
    current: &mut Option<Duration>,
    next: Duration,
) {
    if *current != Some(next) && stream.set_read_timeout(Some(next)).is_ok() {
        *current = Some(next);
    }
}

pub(super) fn wait_for_request_bytes(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
    current_timeout: &mut Option<Duration>,
) -> bool {
    if stop.load(Ordering::SeqCst) {
        return false;
    }
    if !reader.buffer().is_empty() {
        return true;
    }
    set_read_timeout_if_changed(reader.get_ref(), current_timeout, KEEPALIVE_POLL_INTERVAL);
    let mut waited = Duration::ZERO;
    loop {
        if stop.load(Ordering::SeqCst) {
            return false;
        }
        match reader.fill_buf() {
            Ok([]) => return false,
            Ok(_) => {
                set_read_timeout_if_changed(
                    reader.get_ref(),
                    current_timeout,
                    CONNECTION_IO_TIMEOUT,
                );
                return true;
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                waited += KEEPALIVE_POLL_INTERVAL;
                if waited >= CONNECTION_IO_TIMEOUT {
                    return false;
                }
            }
            Err(_) => return false,
        }
    }
}

fn read_request_line(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
    line_scratch: &mut Vec<u8>,
    current_timeout: &mut Option<Duration>,
    header_timeout: Duration,
) -> Option<Result<(HttpMethod, String, bool, Instant), ()>> {
    let mut empty_lines = 0_usize;
    let mut header_deadline: Option<Instant> = None;
    loop {
        if header_deadline.is_none() {
            if !wait_for_request_bytes(reader, stop, current_timeout) {
                return None;
            }
            header_deadline = Some(Instant::now() + header_timeout);
        }
        let line_bytes = match read_bounded_line_bytes(
            reader,
            MAX_HEADER_LINE_BYTES,
            line_scratch,
            header_deadline,
            current_timeout,
        ) {
            Ok(Some(b)) => b,
            Ok(None) => return None,
            Err(_) => return Some(Err(())),
        };
        if line_bytes.is_empty() {
            empty_lines += 1;
            if empty_lines > MAX_EMPTY_REQUEST_LINES {
                return Some(Err(()));
            }
            continue;
        }
        let line = String::from_utf8_lossy(line_bytes);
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
        if ver != "HTTP/1.1" && ver != "HTTP/1.0" {
            return Some(Err(()));
        }
        let deadline = header_deadline.unwrap_or_else(|| Instant::now() + header_timeout);
        return Some(Ok((method, target.to_string(), ver == "HTTP/1.1", deadline)));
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
    line_scratch: &mut Vec<u8>,
    header_deadline: Instant,
    current_timeout: &mut Option<Duration>,
) -> Result<ParsedHeaders, ()> {
    let mut headers = Vec::with_capacity(16);
    let mut total_bytes = 0usize;
    let mut content_length: Option<usize> = None;
    let mut te_count = 0usize;
    let mut saw_close = false;
    let mut saw_keep_alive = false;
    loop {
        let line = read_bounded_line_bytes(
            reader,
            MAX_HEADER_LINE_BYTES,
            line_scratch,
            Some(header_deadline),
            current_timeout,
        )
        .map_err(|_| ())?
        .ok_or(())?;
        if line.is_empty() {
            break;
        }
        total_bytes += line.len() + 2;
        if headers.len() >= MAX_HEADER_COUNT || total_bytes > MAX_HEADER_TOTAL_BYTES {
            return Err(());
        }
        let colon = memchr::memchr(b':', line).ok_or(())?;
        let key_bytes = line[..colon].trim_ascii();
        let val_bytes = line[colon + 1..].trim_ascii();
        if key_bytes.eq_ignore_ascii_case(b"content-length") {
            if val_bytes.is_empty() || !val_bytes.iter().all(u8::is_ascii_digit) {
                return Err(());
            }
            let val_str = std::str::from_utf8(val_bytes).map_err(|_| ())?;
            let parsed = val_str.parse::<usize>().map_err(|_| ())?;
            if content_length.is_some_and(|prev| prev != parsed) {
                return Err(());
            }
            content_length = Some(parsed);
        } else if key_bytes.eq_ignore_ascii_case(b"transfer-encoding") {
            for tok in val_bytes.split(|&b| b == b',') {
                let t = tok.trim_ascii();
                if !t.eq_ignore_ascii_case(b"chunked") {
                    return Err(());
                }
                te_count += 1;
            }
            if te_count != 1 {
                return Err(());
            }
        } else if key_bytes.eq_ignore_ascii_case(b"connection") {
            for tok in val_bytes.split(|&b| b == b',') {
                let t = tok.trim_ascii();
                if t.eq_ignore_ascii_case(b"close") {
                    saw_close = true;
                } else if t.eq_ignore_ascii_case(b"keep-alive") {
                    saw_keep_alive = true;
                }
            }
        }
        let mut key = String::from_utf8_lossy(key_bytes).into_owned();
        key.make_ascii_lowercase();
        let val = String::from_utf8_lossy(val_bytes).into_owned();
        headers.push((key, val));
    }
    let is_chunked = te_count == 1;
    if is_chunked && content_length.is_some() {
        return Err(());
    }
    let keep_alive = if saw_close {
        false
    } else if saw_keep_alive {
        true
    } else {
        default_keep_alive
    };
    Ok(ParsedHeaders {
        headers,
        content_length,
        is_chunked,
        keep_alive,
    })
}

fn has_session_credential(headers: &[(String, String)]) -> bool {
    headers.iter().any(|(k, v)| {
        (k.eq_ignore_ascii_case("authorization") || k.eq_ignore_ascii_case("cookie"))
            && !v.trim().is_empty()
    })
}

#[cfg(test)]
pub(super) fn read_http_request(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
    line_scratch: &mut Vec<u8>,
    current_timeout: &mut Option<Duration>,
) -> ReadOutcome {
    read_http_request_with_guard(reader, stop, line_scratch, current_timeout, false)
}

pub(super) fn read_http_request_with_guard(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
    line_scratch: &mut Vec<u8>,
    current_timeout: &mut Option<Duration>,
    raster_upload_admitted: bool,
) -> ReadOutcome {
    read_http_request_with_deadlines(
        reader,
        stop,
        line_scratch,
        current_timeout,
        raster_upload_admitted,
        HEADER_TOTAL_READ_TIMEOUT,
        BODY_TOTAL_READ_TIMEOUT,
    )
}

fn read_http_request_with_deadlines(
    reader: &mut BufReader<TcpStream>,
    stop: &AtomicBool,
    line_scratch: &mut Vec<u8>,
    current_timeout: &mut Option<Duration>,
    raster_upload_admitted: bool,
    header_timeout: Duration,
    body_timeout: Duration,
) -> ReadOutcome {
    let (method, raw_target, is_http_11, header_deadline) = match read_request_line(
        reader,
        stop,
        line_scratch,
        current_timeout,
        header_timeout,
    ) {
        None => return ReadOutcome::Eof,
        Some(Err(())) => return ReadOutcome::BadRequest,
        Some(Ok(v)) => v,
    };
    let Ok(ParsedHeaders {
        headers,
        content_length,
        is_chunked,
        keep_alive,
    }) = parse_headers(
        reader,
        is_http_11,
        line_scratch,
        header_deadline,
        current_timeout,
    )
    else {
        return ReadOutcome::BadRequest;
    };
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(&raw_target);
    if method == HttpMethod::Put
        && crate::routes::studio_raster_asset::is_raster_asset_item_path(&normalized_lower_path)
    {
        if !has_session_credential(&headers) {
            return ReadOutcome::Forbidden {
                path,
                headers,
                message: crate::routes::studio_raster_asset::LOGIN_REQUIRED_MSG,
            };
        }
        if !raster_upload_admitted {
            return ReadOutcome::Forbidden {
                path,
                headers,
                message: crate::routes::studio_raster_asset::ADMISSION_DISABLED_MSG,
            };
        }
    }
    let limit = body_limit_for_path(&normalized_lower_path);
    let body = if is_chunked {
        let mut budget = BodyReadBudget::new(Instant::now(), body_timeout, limit);
        match read_body_chunked(reader, limit, line_scratch, &mut budget, current_timeout) {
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
        let mut budget = BodyReadBudget::new(Instant::now(), body_timeout, len);
        match read_body_exact(reader, len, &mut budget, current_timeout) {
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

/// `http_types::read_into_buffer`와 같은 안전 패턴으로 `BytesMut` 여유 영역에 직접 읽고
/// 오류·EOF 시 항상 `buf` 길이를 호출 전 오프셋으로 복원한다.
fn read_exact_into_guarded(
    reader: &mut impl Read,
    len: usize,
    buf: &mut BytesMut,
    mut guard_read: impl FnMut(usize) -> std::io::Result<()>,
) -> Result<(), ()> {
    if len == 0 {
        return Ok(());
    }
    let start_len = buf.len();
    buf.reserve(len.min(MAX_PREALLOC_BODY_BYTES));
    let mut remaining = len;
    while remaining > 0 {
        let want = remaining.min(BODY_READ_CHUNK_BYTES);
        let offset = buf.len();
        let Some(next_len) = offset.checked_add(want) else {
            buf.truncate(start_len);
            return Err(());
        };
        buf.resize(next_len, 0);
        let read_res = loop {
            if let Err(err) = guard_read(0) {
                break Err(err);
            }
            match reader.read(&mut buf[offset..next_len]) {
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                other => break other,
            }
        };
        match read_res {
            Ok(n) if n > 0 && n <= want && guard_read(n).is_ok() => {
                buf.truncate(offset + n);
                remaining -= n;
            }
            _ => {
                buf.truncate(start_len);
                return Err(());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
fn read_exact_into(reader: &mut impl Read, len: usize, buf: &mut BytesMut) -> Result<(), ()> {
    read_exact_into_guarded(reader, len, buf, |_| Ok(()))
}

fn read_body_exact(
    reader: &mut BufReader<TcpStream>,
    len: usize,
    budget: &mut BodyReadBudget,
    current_timeout: &mut Option<Duration>,
) -> Result<Bytes, ()> {
    if len == 0 {
        return Ok(Bytes::new());
    }
    let mut buf = BytesMut::new();
    let stream = reader.get_ref().try_clone().map_err(|_| ())?;
    read_exact_into_guarded(reader, len, &mut buf, |received| {
        budget.guard_read(&stream, current_timeout, received)
    })?;
    Ok(buf.freeze())
}

fn read_body_chunked(
    reader: &mut BufReader<TcpStream>,
    limit: usize,
    line_scratch: &mut Vec<u8>,
    budget: &mut BodyReadBudget,
    current_timeout: &mut Option<Duration>,
) -> Result<Bytes, bool> {
    let mut out = BytesMut::new();
    let stream = reader.get_ref().try_clone().map_err(|_| false)?;
    loop {
        let line = read_bounded_line_bytes(
            reader,
            1024,
            line_scratch,
            Some(budget.deadline()),
            current_timeout,
        )
        .map_err(|_| false)?
        .ok_or(false)?;
        budget.check_at(Instant::now()).map_err(|_| false)?;
        let hex_bytes = line
            .split(|&b| b == b';')
            .next()
            .unwrap_or(&[])
            .trim_ascii();
        if hex_bytes.is_empty() || !hex_bytes.iter().all(u8::is_ascii_hexdigit) {
            return Err(false);
        }
        let hex = std::str::from_utf8(hex_bytes).map_err(|_| false)?;
        let size = usize::from_str_radix(hex, 16).map_err(|_| false)?;
        if size == 0 {
            let mut trailer_lines = 0_usize;
            let mut trailer_bytes = 0_usize;
            loop {
                let trailer = read_bounded_line_bytes(
                    reader,
                    1024,
                    line_scratch,
                    Some(budget.deadline()),
                    current_timeout,
                )
                .map_err(|_| false)?
                .ok_or(false)?;
                budget.check_at(Instant::now()).map_err(|_| false)?;
                if trailer.is_empty() {
                    return Ok(out.freeze());
                }
                trailer_lines += 1;
                trailer_bytes += trailer.len() + 2;
                if trailer_lines > MAX_TRAILER_LINES
                    || trailer_bytes > MAX_TRAILER_BYTES
                    || memchr::memchr(b':', trailer).is_none()
                {
                    return Err(false);
                }
            }
        }
        if out.len().checked_add(size).is_none_or(|n| n > limit) {
            return Err(true);
        }
        read_exact_into_guarded(reader, size, &mut out, |received| {
            budget.guard_read(&stream, current_timeout, received)
        })
        .map_err(|_| false)?;
        let mut crlf = [0u8; 2];
        let mut crlf_got = 0usize;
        while crlf_got < 2 {
            apply_deadline_timeout(&stream, current_timeout, budget.deadline()).map_err(|_| false)?;
            match reader.read(&mut crlf[crlf_got..]) {
                Ok(0) => return Err(false),
                Ok(n) => crlf_got += n,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => return Err(false),
            }
        }
        budget.check_at(Instant::now()).map_err(|_| false)?;
        if crlf != *b"\r\n" {
            return Err(false);
        }
    }
}

#[cfg(test)]
#[path = "http_server_read_tests.rs"]
mod tests;
