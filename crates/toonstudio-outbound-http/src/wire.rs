//! HTTP/1.1 요청 직렬화, 응답 헤더 파싱, `Content-Length` / `Transfer-Encoding: chunked` 증분 디코더.

use super::pool::{map_io_err, PooledConn};
use super::ssrf::{has_ctl, ParsedTarget};
use super::{OutboundError, OutboundRequest};
use bytes::{Buf, Bytes, BytesMut};
use memchr::memmem;
use std::io::{ErrorKind, Write};
use std::time::Instant;

const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_CHUNK_LINE_BYTES: usize = 4 * 1024;
const MAX_TRAILER_BYTES: usize = 16 * 1024;
const MAX_INTERIM_RESPONSES: usize = 8;

#[derive(Debug, Clone)]
pub(crate) struct ParsedHead {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub is_chunked: bool,
    pub content_length: Option<usize>,
    pub peer_close: bool,
}

#[derive(Debug)]
pub(crate) enum HeadReadErr {
    ZeroBytesEof,
    HeaderTooLarge,
    Error(OutboundError),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ChunkState {
    SizeLine,
    Data(usize),
    DataCrLf,
    Trailers(usize),
    Done,
}

#[derive(Debug, Clone)]
pub(crate) enum BodyDecoder {
    Empty,
    ContentLength(usize),
    Chunked(ChunkState),
    UntilEof,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BodyStep {
    NeedMore,
    Eof { clean_reusable: bool },
}

impl BodyDecoder {
    pub fn from_head(head: &ParsedHead, is_head_method: bool) -> Self {
        if is_head_method
            || head.status == 204
            || head.status == 304
            || (100..200).contains(&head.status)
        {
            return Self::Empty;
        }
        if head.is_chunked {
            Self::Chunked(ChunkState::SizeLine)
        } else if let Some(len) = head.content_length {
            if len == 0 {
                Self::Empty
            } else {
                Self::ContentLength(len)
            }
        } else {
            Self::UntilEof
        }
    }

    pub fn can_complete_on_eof(&self) -> bool {
        matches!(
            self,
            Self::UntilEof | Self::Empty | Self::ContentLength(0) | Self::Chunked(ChunkState::Done)
        )
    }

    pub fn feed(
        &mut self,
        read_buf: &mut BytesMut,
        out: &mut impl BodySink,
    ) -> Result<BodyStep, OutboundError> {
        match self {
            Self::Empty => Ok(BodyStep::Eof {
                clean_reusable: true,
            }),
            Self::ContentLength(rem) => {
                if *rem == 0 {
                    return Ok(BodyStep::Eof {
                        clean_reusable: true,
                    });
                }
                if read_buf.is_empty() {
                    return Ok(BodyStep::NeedMore);
                }
                let take = (*rem).min(read_buf.len());
                let chunk = read_buf.split_to(take).freeze();
                *rem -= take;
                out.push_bytes(chunk)?;
                if *rem == 0 {
                    Ok(BodyStep::Eof {
                        clean_reusable: true,
                    })
                } else {
                    Ok(BodyStep::NeedMore)
                }
            }
            Self::UntilEof => {
                if !read_buf.is_empty() {
                    let chunk = read_buf.split().freeze();
                    out.push_bytes(chunk)?;
                }
                Ok(BodyStep::NeedMore)
            }
            Self::Chunked(state) => step_chunked(state, read_buf, out),
        }
    }
}

pub(crate) trait BodySink {
    fn push_bytes(&mut self, bytes: Bytes) -> Result<(), OutboundError>;
}

struct ChunkSink<'a> {
    buf: &'a mut BytesMut,
    max_bytes: usize,
}

impl BodySink for ChunkSink<'_> {
    fn push_bytes(&mut self, bytes: Bytes) -> Result<(), OutboundError> {
        if self.buf.len().saturating_add(bytes.len()) > self.max_bytes {
            return Err(OutboundError::TooLarge);
        }
        self.buf.extend_from_slice(&bytes);
        Ok(())
    }
}

fn step_chunked(
    state: &mut ChunkState,
    read_buf: &mut BytesMut,
    out: &mut impl BodySink,
) -> Result<BodyStep, OutboundError> {
    loop {
        match state {
            ChunkState::Done => {
                return Ok(BodyStep::Eof {
                    clean_reusable: true,
                });
            }
            ChunkState::SizeLine => {
                let Some(pos) = memmem::find(read_buf, b"\r\n") else {
                    if read_buf.len() > MAX_CHUNK_LINE_BYTES {
                        return Err(OutboundError::Network);
                    }
                    return Ok(BodyStep::NeedMore);
                };
                if pos > MAX_CHUNK_LINE_BYTES {
                    return Err(OutboundError::Network);
                }
                let line =
                    std::str::from_utf8(&read_buf[..pos]).map_err(|_| OutboundError::Network)?;
                let hex = line.split(';').next().unwrap_or("").trim();
                if hex.is_empty() {
                    return Err(OutboundError::Network);
                }
                let size = usize::from_str_radix(hex, 16).map_err(|_| OutboundError::Network)?;
                read_buf.advance(pos + 2);
                *state = if size == 0 {
                    ChunkState::Trailers(0)
                } else {
                    ChunkState::Data(size)
                };
            }
            ChunkState::Data(rem) => {
                if *rem == 0 {
                    *state = ChunkState::DataCrLf;
                    continue;
                }
                if read_buf.is_empty() {
                    return Ok(BodyStep::NeedMore);
                }
                let take = (*rem).min(read_buf.len());
                let chunk = read_buf.split_to(take).freeze();
                *rem -= take;
                out.push_bytes(chunk)?;
                if *rem == 0 {
                    *state = ChunkState::DataCrLf;
                }
            }
            ChunkState::DataCrLf => {
                if read_buf.len() < 2 {
                    return Ok(BodyStep::NeedMore);
                }
                if &read_buf[..2] != b"\r\n" {
                    return Err(OutboundError::Network);
                }
                read_buf.advance(2);
                *state = ChunkState::SizeLine;
            }
            ChunkState::Trailers(seen) => {
                let Some(pos) = memmem::find(read_buf, b"\r\n") else {
                    if seen.saturating_add(read_buf.len()) > MAX_TRAILER_BYTES {
                        return Err(OutboundError::TooLarge);
                    }
                    return Ok(BodyStep::NeedMore);
                };
                *seen = seen.saturating_add(pos + 2);
                if *seen > MAX_TRAILER_BYTES {
                    return Err(OutboundError::TooLarge);
                }
                read_buf.advance(pos + 2);
                if pos == 0 {
                    *state = ChunkState::Done;
                    return Ok(BodyStep::Eof {
                        clean_reusable: true,
                    });
                }
            }
        }
    }
}

fn is_tchar(b: u8) -> bool {
    b.is_ascii_alphanumeric()
        || matches!(
            b,
            b'!' | b'#'
                | b'$'
                | b'%'
                | b'&'
                | b'\''
                | b'*'
                | b'+'
                | b'-'
                | b'.'
                | b'^'
                | b'_'
                | b'`'
                | b'|'
                | b'~'
        )
}

fn is_valid_header_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(is_tchar)
}

pub fn is_chunked_transfer_encoding(val: &str) -> bool {
    val.split(',')
        .map(str::trim)
        .rfind(|tok| !tok.is_empty())
        .is_some_and(|tok| tok.eq_ignore_ascii_case("chunked"))
}

pub(crate) fn serialize_http_request(
    req: &OutboundRequest,
    target: &ParsedTarget,
    close_connection: bool,
) -> Result<(Bytes, Bytes), OutboundError> {
    let body_bytes = req.body.as_deref().unwrap_or(&[]);
    let mut wire = BytesMut::with_capacity(256);
    wire.extend_from_slice(req.method.as_bytes());
    wire.extend_from_slice(b" ");
    wire.extend_from_slice(target.request_target.as_bytes());
    wire.extend_from_slice(b" HTTP/1.1\r\nHost: ");
    wire.extend_from_slice(target.host_header.as_bytes());
    wire.extend_from_slice(b"\r\nConnection: ");
    wire.extend_from_slice(if close_connection {
        b"close"
    } else {
        b"keep-alive"
    });
    wire.extend_from_slice(b"\r\n");

    let mut has_accept_encoding = false;
    for (k, v) in &req.headers {
        if !is_valid_header_name(k) {
            return Err(OutboundError::InvalidUrl("invalid header name"));
        }
        if has_ctl(v) {
            return Err(OutboundError::InvalidUrl("control byte in header"));
        }
        if k.eq_ignore_ascii_case("host")
            || k.eq_ignore_ascii_case("connection")
            || k.eq_ignore_ascii_case("proxy-connection")
            || k.eq_ignore_ascii_case("keep-alive")
            || k.eq_ignore_ascii_case("content-length")
            || k.eq_ignore_ascii_case("transfer-encoding")
        {
            continue;
        }
        if k.eq_ignore_ascii_case("accept-encoding") {
            has_accept_encoding = true;
        }
        wire.extend_from_slice(k.as_bytes());
        wire.extend_from_slice(b": ");
        wire.extend_from_slice(v.as_bytes());
        wire.extend_from_slice(b"\r\n");
    }
    if !has_accept_encoding {
        wire.extend_from_slice(b"Accept-Encoding: identity\r\n");
    }
    if !body_bytes.is_empty()
        || req.method.eq_ignore_ascii_case("POST")
        || req.method.eq_ignore_ascii_case("PUT")
        || req.method.eq_ignore_ascii_case("PATCH")
    {
        let mut len_buf = itoa::Buffer::new();
        wire.extend_from_slice(b"Content-Length: ");
        wire.extend_from_slice(len_buf.format(body_bytes.len()).as_bytes());
        wire.extend_from_slice(b"\r\n");
    }
    wire.extend_from_slice(b"\r\n");
    Ok((wire.freeze(), req.body.clone().unwrap_or_default()))
}

pub(crate) fn write_all_with_deadline(
    conn: &mut PooledConn,
    data: &(Bytes, Bytes),
    deadline: Instant,
) -> Result<(), OutboundError> {
    let mut bufs = &mut [
        std::io::IoSlice::new(&data.0),
        std::io::IoSlice::new(&data.1),
    ][..];
    while !bufs.is_empty() {
        conn.apply_deadline(deadline)?;
        match conn.transport.write_vectored(bufs) {
            Ok(0) => return Err(OutboundError::Network),
            Ok(n) => std::io::IoSlice::advance_slices(&mut bufs, n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(map_io_err(e)),
        }
    }
    conn.apply_deadline(deadline)?;
    conn.transport.flush().map_err(map_io_err)
}

/// Read directly into the growable wire buffer. Restore its length on all errors.
fn read_into_buffer(reader: &mut impl std::io::Read, buf: &mut BytesMut) -> std::io::Result<usize> {
    let offset = buf.len();
    buf.resize(offset + 8192, 0);
    let result = reader.read(&mut buf[offset..]);
    buf.truncate(offset + result.as_ref().copied().unwrap_or(0));
    result
}

pub(crate) fn read_some_into_buf(
    conn: &mut PooledConn,
    deadline: Instant,
) -> Result<usize, OutboundError> {
    loop {
        conn.apply_deadline(deadline)?;
        match read_into_buffer(&mut conn.transport, &mut conn.read_buf) {
            Ok(n) => return Ok(n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(map_io_err(e)),
        }
    }
}

pub(crate) fn read_http_head(
    conn: &mut PooledConn,
    deadline: Instant,
    is_head_method: bool,
    max_response_bytes: usize,
) -> Result<ParsedHead, HeadReadErr> {
    read_http_head_with_limit(
        conn,
        deadline,
        is_head_method,
        max_response_bytes,
        MAX_HEADER_BYTES,
        false,
    )
}

pub(crate) fn read_http_head_with_limit(
    conn: &mut PooledConn,
    deadline: Instant,
    is_head_method: bool,
    max_response_bytes: usize,
    max_header_bytes: usize,
    allow_oversized_redirect_cl: bool,
) -> Result<ParsedHead, HeadReadErr> {
    let mut interim_count = 0usize;
    let mut read_any_bytes = !conn.read_buf.is_empty();
    loop {
        let sep = find_header_end(&conn.read_buf);
        let Some((end, sep_len)) = sep else {
            if conn.read_buf.len() >= max_header_bytes {
                return Err(HeadReadErr::HeaderTooLarge);
            }
            match read_some_into_buf(conn, deadline) {
                Ok(0) => {
                    return Err(if !read_any_bytes && conn.read_buf.is_empty() {
                        HeadReadErr::ZeroBytesEof
                    } else {
                        HeadReadErr::Error(OutboundError::Network)
                    });
                }
                Ok(_) => {
                    read_any_bytes = true;
                    continue;
                }
                Err(e) => return Err(HeadReadErr::Error(e)),
            }
        };
        if end > max_header_bytes {
            return Err(HeadReadErr::HeaderTooLarge);
        }
        let head_bytes = conn.read_buf.split_to(end + sep_len);
        let head = parse_header_block_with_limit(
            &head_bytes[..end],
            is_head_method,
            max_response_bytes,
            allow_oversized_redirect_cl,
        )
        .map_err(HeadReadErr::Error)?;
        if matches!(head.status, 100 | 102 | 103) {
            interim_count += 1;
            if interim_count >= MAX_INTERIM_RESPONSES {
                return Err(HeadReadErr::Error(OutboundError::Network));
            }
            continue;
        }
        return Ok(head);
    }
}

fn find_header_end(buf: &[u8]) -> Option<(usize, usize)> {
    let crlf = memmem::find(buf, b"\r\n\r\n").map(|i| (i, 4usize));
    let lf = memmem::find(buf, b"\n\n").map(|i| (i, 2usize));
    match (crlf, lf) {
        (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

fn parse_header_block_with_limit(
    head: &[u8],
    is_head_method: bool,
    max_response_bytes: usize,
    allow_oversized_redirect_cl: bool,
) -> Result<ParsedHead, OutboundError> {
    let head_str = std::str::from_utf8(head).map_err(|_| OutboundError::Network)?;
    let mut lines = head_str.split('\n').map(|l| l.trim_end_matches('\r'));
    let first_line = lines.next().ok_or(OutboundError::Network)?;
    let mut status_parts = first_line.split_whitespace();
    let version = status_parts.next().ok_or(OutboundError::Network)?;
    if !version.starts_with("HTTP/1.") {
        return Err(OutboundError::Network);
    }
    let is_http_10 = version == "HTTP/1.0";
    let status = status_parts
        .next()
        .and_then(|s| s.parse::<u16>().ok())
        .filter(|code| (100..=599).contains(code))
        .ok_or(OutboundError::Network)?;

    let mut headers = Vec::new();
    let mut is_chunked = false;
    let mut content_length: Option<usize> = None;
    let mut conn_close = false;
    let mut conn_keep_alive = false;

    for line in lines {
        if line.is_empty() {
            continue;
        }
        let (k, v) = line.split_once(':').ok_or(OutboundError::Network)?;
        if !is_valid_header_name(k) {
            return Err(OutboundError::Network);
        }
        let kl = k.to_ascii_lowercase();
        let val = v.trim();
        if kl == "transfer-encoding" {
            is_chunked = is_chunked_transfer_encoding(val);
        }
        if kl == "content-length" {
            let parsed = val.parse::<usize>().map_err(|_| OutboundError::Network)?;
            if let Some(prev) = content_length {
                if prev != parsed {
                    return Err(OutboundError::Network);
                }
            }
            content_length = Some(parsed);
        }
        if kl == "connection" {
            for token in val.split(',').map(str::trim) {
                if token.eq_ignore_ascii_case("close") {
                    conn_close = true;
                } else if token.eq_ignore_ascii_case("keep-alive") {
                    conn_keep_alive = true;
                }
            }
        }
        headers.push((kl, val.to_string()));
    }
    if is_chunked && content_length.is_some() {
        return Err(OutboundError::Network);
    }
    let is_redirect = matches!(status, 301 | 302 | 303 | 307 | 308);
    if !is_head_method
        && !(allow_oversized_redirect_cl && is_redirect)
        && content_length.is_some_and(|n| n > max_response_bytes)
    {
        return Err(OutboundError::TooLarge);
    }
    let peer_close = conn_close || (is_http_10 && !conn_keep_alive);
    Ok(ParsedHead {
        status,
        headers,
        is_chunked,
        content_length,
        peer_close,
    })
}

pub(crate) fn read_http_body(
    conn: &mut PooledConn,
    head: &ParsedHead,
    is_head_method: bool,
    max_response_bytes: usize,
    deadline: Instant,
) -> Result<(Bytes, bool), OutboundError> {
    let mut decoder = BodyDecoder::from_head(head, is_head_method);
    if let BodyDecoder::ContentLength(len) = decoder {
        if len > max_response_bytes {
            return Err(OutboundError::TooLarge);
        }
        while conn.read_buf.len() < len {
            if read_some_into_buf(conn, deadline)? == 0 {
                return Err(OutboundError::Network);
            }
        }
        let bytes = conn.read_buf.split_to(len).freeze();
        return Ok((bytes, !head.peer_close && conn.read_buf.is_empty()));
    }
    let mut body = BytesMut::new();
    let mut sink = ChunkSink {
        buf: &mut body,
        max_bytes: max_response_bytes,
    };
    loop {
        match decoder.feed(&mut conn.read_buf, &mut sink)? {
            BodyStep::Eof { clean_reusable } => {
                let reusable = clean_reusable
                    && head.status != 101
                    && !head.peer_close
                    && conn.read_buf.is_empty();
                return Ok((body.freeze(), reusable));
            }
            BodyStep::NeedMore => {
                if read_some_into_buf(conn, deadline)? == 0 {
                    if decoder.can_complete_on_eof() {
                        return Ok((body.freeze(), false));
                    }
                    return Err(OutboundError::Network);
                }
            }
        }
    }
}

#[cfg(test)]
pub(crate) fn decode_chunked_for_test(
    raw: &[u8],
    max_bytes: usize,
) -> Result<Bytes, OutboundError> {
    let mut dec = BodyDecoder::Chunked(ChunkState::SizeLine);
    let mut buf = BytesMut::from(raw);
    let mut out = BytesMut::new();
    let mut sink = ChunkSink {
        buf: &mut out,
        max_bytes,
    };
    match dec.feed(&mut buf, &mut sink)? {
        BodyStep::Eof { .. } => Ok(out.freeze()),
        BodyStep::NeedMore => Err(OutboundError::Network),
    }
}
