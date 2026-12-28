#![forbid(unsafe_code)]
//! HTTP/1.1 요청 라인·헤더·본문(Content-Length / chunked) 바운디드 리더.

use bytes::{Bytes, BytesMut};
use std::io::{BufRead, BufReader, Read};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::security_middleware::body_limit_for_path;

const MAX_HEADER_COUNT: usize = 128;
const MAX_HEADER_LINE_BYTES: usize = 16 * 1024;
const MAX_HEADER_TOTAL_BYTES: usize = 64 * 1024;
pub(super) const CONNECTION_IO_TIMEOUT: Duration = Duration::from_secs(30);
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

fn read_bounded_line_bytes<'a>(
    reader: &mut BufReader<TcpStream>,
    max_len: usize,
    raw: &'a mut Vec<u8>,
) -> std::io::Result<Option<&'a [u8]>> {
    raw.clear();
    loop {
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
) -> Option<Result<(HttpMethod, String, bool), ()>> {
    let mut empty_lines = 0_usize;
    loop {
        if !wait_for_request_bytes(reader, stop, current_timeout) {
            return None;
        }
        let line_bytes = match read_bounded_line_bytes(reader, MAX_HEADER_LINE_BYTES, line_scratch)
        {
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
    line_scratch: &mut Vec<u8>,
) -> Result<ParsedHeaders, ()> {
    let mut headers = Vec::with_capacity(16);
    let mut total_bytes = 0usize;
    let mut content_length: Option<usize> = None;
    let mut te_count = 0usize;
    let mut saw_close = false;
    let mut saw_keep_alive = false;
    loop {
        let line = read_bounded_line_bytes(reader, MAX_HEADER_LINE_BYTES, line_scratch)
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
    let (method, raw_target, is_http_11) =
        match read_request_line(reader, stop, line_scratch, current_timeout) {
            None => return ReadOutcome::Eof,
            Some(Err(())) => return ReadOutcome::BadRequest,
            Some(Ok(v)) => v,
        };
    let Ok(ParsedHeaders {
        headers,
        content_length,
        is_chunked,
        keep_alive,
    }) = parse_headers(reader, is_http_11, line_scratch)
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
        match read_body_chunked(reader, limit, line_scratch) {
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

/// `http_types::read_into_buffer`와 같은 안전 패턴으로 `BytesMut` 여유 영역에 직접 읽고
/// 오류·EOF 시 항상 `buf` 길이를 호출 전 오프셋으로 복원한다.
fn read_exact_into(reader: &mut impl Read, len: usize, buf: &mut BytesMut) -> Result<(), ()> {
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
            match reader.read(&mut buf[offset..next_len]) {
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                other => break other,
            }
        };
        match read_res {
            Ok(n) if n > 0 && n <= want => {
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

fn read_body_exact(reader: &mut BufReader<TcpStream>, len: usize) -> Result<Bytes, ()> {
    if len == 0 {
        return Ok(Bytes::new());
    }
    let mut buf = BytesMut::new();
    read_exact_into(reader, len, &mut buf)?;
    Ok(buf.freeze())
}

fn read_body_chunked(
    reader: &mut BufReader<TcpStream>,
    limit: usize,
    line_scratch: &mut Vec<u8>,
) -> Result<Bytes, bool> {
    let mut out = BytesMut::new();
    loop {
        let line = read_bounded_line_bytes(reader, 1024, line_scratch)
            .map_err(|_| false)?
            .ok_or(false)?;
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
                let trailer = read_bounded_line_bytes(reader, 1024, line_scratch)
                    .map_err(|_| false)?
                    .ok_or(false)?;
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
        read_exact_into(reader, size, &mut out).map_err(|_| false)?;
        let mut crlf = [0u8; 2];
        reader.read_exact(&mut crlf).map_err(|_| false)?;
        if crlf != *b"\r\n" {
            return Err(false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    fn pair(raw: &[u8]) -> (BufReader<TcpStream>, TcpStream) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local addr");
        let mut client = TcpStream::connect(addr).expect("connect");
        let (server, _) = listener.accept().expect("accept");
        client.write_all(raw).expect("write request");
        client.flush().expect("flush");
        (BufReader::with_capacity(16 * 1024, server), client)
    }

    fn read_once(raw: &[u8]) -> ReadOutcome {
        let (mut reader, client) = pair(raw);
        let stop = AtomicBool::new(false);
        let mut scratch = Vec::new();
        let mut cur_timeout = None;
        let out = read_http_request(&mut reader, &stop, &mut scratch, &mut cur_timeout);
        drop(client);
        out
    }

    #[test]
    fn rejects_invalid_and_ambiguous_transfer_encoding_headers() {
        for bad_te in [
            "notchunked",
            "gzip",
            "chunked, identity",
            "gzip, chunked",
            "chunked, chunked",
            "",
        ] {
            let req = format!(
                "POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: {bad_te}\r\n\r\n0\r\n\r\n"
            );
            assert!(
                matches!(read_once(req.as_bytes()), ReadOutcome::BadRequest),
                "expected BadRequest for Transfer-Encoding: {bad_te}"
            );
        }
        let multi_header = b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\nTransfer-Encoding: identity\r\n\r\n0\r\n\r\n";
        assert!(matches!(read_once(multi_header), ReadOutcome::BadRequest));

        let valid = b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: Chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n";
        match read_once(valid) {
            ReadOutcome::Ready { req, keep_alive } => {
                assert_eq!(&req.body[..], b"hello");
                assert!(keep_alive);
            }
            _ => panic!("expected Ready for valid chunked request"),
        }
    }

    #[test]
    fn connection_close_persists_even_when_keep_alive_follows() {
        let req = b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nConnection: keep-alive\r\n\r\n";
        match read_once(req) {
            ReadOutcome::Ready { keep_alive, .. } => assert!(!keep_alive),
            _ => panic!("expected Ready"),
        }
    }

    #[test]
    fn read_timeout_cache_updates_only_on_success() {
        let (reader, _client) = pair(b"");
        let stream = reader.get_ref();
        let mut current = None;
        set_read_timeout_if_changed(stream, &mut current, Duration::ZERO);
        assert_eq!(current, None);
        let ok_dur = Duration::from_secs(5);
        set_read_timeout_if_changed(stream, &mut current, ok_dur);
        assert_eq!(current, Some(ok_dur));
        set_read_timeout_if_changed(stream, &mut current, Duration::ZERO);
        assert_eq!(current, Some(ok_dur));
    }

    #[test]
    fn read_request_line_accepts_only_http_1_0_and_1_1() {
        for bad in ["HTTP/1.9", "HTTP/1.2", "HTTP/1.10", "HTTP/2.0"] {
            let raw = format!("GET /api/health {bad}\r\nHost: localhost\r\n\r\n");
            assert!(
                matches!(read_once(raw.as_bytes()), ReadOutcome::BadRequest),
                "expected BadRequest for {bad}"
            );
        }
        match read_once(b"GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n") {
            ReadOutcome::Ready { keep_alive, .. } => assert!(!keep_alive),
            _ => panic!("expected Ready for HTTP/1.0"),
        }
        match read_once(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\n\r\n") {
            ReadOutcome::Ready { keep_alive, .. } => assert!(keep_alive),
            _ => panic!("expected Ready for HTTP/1.1"),
        }
    }

    #[test]
    fn chunked_body_reads_incrementally_without_eager_full_allocation() {
        let mut raw = Vec::new();
        raw.extend_from_slice(
            b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n",
        );
        // Claims a 2 MiB chunk (> 1 MiB prealloc cap) then sends only 16 bytes and closes.
        let claimed = 2 * 1024 * 1024usize;
        raw.extend_from_slice(format!("{claimed:x}\r\n0123456789abcdef").as_bytes());
        let (mut reader, client) = pair(&raw);
        drop(client);
        let mut scratch = Vec::new();
        let mut cur_timeout = None;
        let stop = AtomicBool::new(false);
        let out = read_http_request(&mut reader, &stop, &mut scratch, &mut cur_timeout);
        assert!(matches!(out, ReadOutcome::BadRequest));

        // Direct read_body_chunked check verifies incremental read handles truncated big chunk cleanly.
        let (mut r2, c2) = pair(format!("{claimed:x}\r\nshort").as_bytes());
        drop(c2);
        let err = read_body_chunked(&mut r2, claimed + 1024, &mut scratch).unwrap_err();
        assert!(!err);
    }

    #[test]
    fn read_exact_into_reads_directly_handles_interrupted_and_restores_len_on_eof() {
        struct FlakyReader<'a> {
            data: &'a [u8],
            pos: usize,
            interrupt_next: bool,
            max_step: usize,
        }
        impl Read for FlakyReader<'_> {
            fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
                if self.interrupt_next {
                    self.interrupt_next = false;
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::Interrupted,
                        "interrupted",
                    ));
                }
                if self.pos >= self.data.len() {
                    return Ok(0);
                }
                let take = out.len().min(self.max_step).min(self.data.len() - self.pos);
                out[..take].copy_from_slice(&self.data[self.pos..self.pos + take]);
                self.pos += take;
                Ok(take)
            }
        }

        let payload: Vec<u8> = (0..(BODY_READ_CHUNK_BYTES + 1234))
            .map(|i| (i % 251) as u8)
            .collect();
        let mut reader = FlakyReader {
            data: &payload,
            pos: 0,
            interrupt_next: true,
            max_step: 4093,
        };
        let mut buf = BytesMut::from(&b"hdr:"[..]);
        read_exact_into(&mut reader, payload.len(), &mut buf).expect("exact read");
        assert_eq!(&buf[..4], b"hdr:");
        assert_eq!(&buf[4..], payload.as_slice());

        let mut eof_reader = FlakyReader {
            data: b"abc",
            pos: 0,
            interrupt_next: false,
            max_step: 8,
        };
        let mut partial = BytesMut::from(&b"keep:"[..]);
        assert!(read_exact_into(&mut eof_reader, 10, &mut partial).is_err());
        assert_eq!(&partial[..], b"keep:");
    }
}
