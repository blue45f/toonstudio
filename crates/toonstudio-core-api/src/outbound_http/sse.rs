//! `memchr` + `bytes` 기반 증분 Server-Sent Events(SSE) 파서 및 스트리밍 이터레이터.

use super::pool::{ConnectionPool, PoolKey, PooledConn};
use super::wire::{read_some_into_buf, BodyDecoder, BodySink, BodyStep};
use super::OutboundError;
use bytes::{Buf, Bytes, BytesMut};
use memchr::memchr;
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Instant;

const DEFAULT_MAX_SSE_EVENT_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
    pub id: Option<String>,
    pub retry_ms: Option<u64>,
}

impl SseEvent {
    pub fn event_type(&self) -> &str {
        self.event.as_deref().unwrap_or("message")
    }
}

pub struct SseParser {
    buf: BytesMut,
    max_event_bytes: usize,
    checked_bom: bool,
    cur_event: Option<String>,
    cur_data: BytesMut,
    saw_data_line: bool,
    cur_id: Option<String>,
    cur_retry: Option<u64>,
    cur_event_bytes: usize,
    pending: VecDeque<SseEvent>,
}

impl SseParser {
    pub fn new(max_event_bytes: usize) -> Self {
        Self {
            buf: BytesMut::with_capacity(4096),
            max_event_bytes: max_event_bytes.max(64),
            checked_bom: false,
            cur_event: None,
            cur_data: BytesMut::new(),
            saw_data_line: false,
            cur_id: None,
            cur_retry: None,
            cur_event_bytes: 0,
            pending: VecDeque::new(),
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Result<(), OutboundError> {
        if self.buf.len().saturating_add(chunk.len()) > self.max_event_bytes {
            return Err(OutboundError::TooLarge);
        }
        self.buf.extend_from_slice(chunk);
        self.process_lines(false)
    }

    pub fn push_bytes(&mut self, chunk: Bytes) -> Result<(), OutboundError> {
        if self.buf.is_empty() {
            if chunk.len() > self.max_event_bytes {
                return Err(OutboundError::TooLarge);
            }
            self.buf = chunk.into();
            self.process_lines(false)
        } else {
            self.push(&chunk)
        }
    }

    pub fn finish(&mut self) -> Result<(), OutboundError> {
        self.checked_bom = true;
        self.process_lines(true)
    }

    pub fn pop_event(&mut self) -> Option<SseEvent> {
        self.pending.pop_front()
    }

    pub fn last_event_id(&self) -> Option<&str> {
        self.cur_id.as_deref()
    }

    fn strip_leading_bom(&mut self, is_eof: bool) -> bool {
        if self.checked_bom {
            return true;
        }
        if self.buf.is_empty() {
            return is_eof;
        }
        if self.buf[0] != 0xef {
            self.checked_bom = true;
            return true;
        }
        if self.buf.len() >= 2 && self.buf[1] != 0xbb {
            self.checked_bom = true;
            return true;
        }
        if self.buf.len() >= 3 {
            if &self.buf[..3] == b"\xef\xbb\xbf" {
                self.buf.advance(3);
            }
            self.checked_bom = true;
            return true;
        }
        if is_eof {
            self.checked_bom = true;
            return true;
        }
        false
    }

    fn process_lines(&mut self, is_eof: bool) -> Result<(), OutboundError> {
        if !self.strip_leading_bom(is_eof) {
            return Ok(());
        }
        while let Some((line_end, delim_len)) = find_next_line(&self.buf, is_eof) {
            let line = self.buf.split_to(line_end);
            self.buf.advance(delim_len);
            self.handle_line(&line)?;
        }
        if !is_eof && self.buf.len() > self.max_event_bytes {
            return Err(OutboundError::TooLarge);
        }
        Ok(())
    }

    fn handle_line(&mut self, raw_line: &[u8]) -> Result<(), OutboundError> {
        if raw_line.is_empty() {
            self.dispatch_event()?;
            return Ok(());
        }
        if raw_line[0] == b':' {
            return Ok(());
        }
        let line_str = std::str::from_utf8(raw_line).map_err(|_| OutboundError::Network)?;
        let (field, val) = match line_str.split_once(':') {
            Some((k, v)) => (k, v.strip_prefix(' ').unwrap_or(v)),
            None => (line_str, ""),
        };
        match field {
            "event" => {
                self.cur_event_bytes = self.cur_event_bytes.saturating_add(val.len());
                if self.cur_event_bytes > self.max_event_bytes {
                    return Err(OutboundError::TooLarge);
                }
                self.cur_event = if val.is_empty() {
                    None
                } else {
                    Some(val.to_string())
                };
            }
            "data" => {
                self.cur_event_bytes = self.cur_event_bytes.saturating_add(val.len() + 1);
                if self.cur_event_bytes > self.max_event_bytes {
                    return Err(OutboundError::TooLarge);
                }
                self.saw_data_line = true;
                self.cur_data.extend_from_slice(val.as_bytes());
                self.cur_data.extend_from_slice(b"\n");
            }
            "id" => {
                if !val.contains('\0') {
                    self.cur_event_bytes = self.cur_event_bytes.saturating_add(val.len());
                    if self.cur_event_bytes > self.max_event_bytes {
                        return Err(OutboundError::TooLarge);
                    }
                    self.cur_id = Some(val.to_string());
                }
            }
            "retry" if !val.is_empty() && val.bytes().all(|b| b.is_ascii_digit()) => {
                if let Ok(ms) = val.parse::<u64>() {
                    self.cur_retry = Some(ms);
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn dispatch_event(&mut self) -> Result<(), OutboundError> {
        if !self.saw_data_line {
            self.cur_event = None;
            self.cur_event_bytes = 0;
            return Ok(());
        }
        if self.cur_data.last() == Some(&b'\n') {
            self.cur_data.truncate(self.cur_data.len() - 1);
        }
        let raw_data = std::mem::take(&mut self.cur_data).into();
        let data = String::from_utf8(raw_data).map_err(|_| OutboundError::Network)?;
        let event = self.cur_event.take();
        let id = self.cur_id.clone();
        let retry_ms = self.cur_retry;
        self.saw_data_line = false;
        self.cur_event_bytes = 0;
        self.pending.push_back(SseEvent {
            event,
            data,
            id,
            retry_ms,
        });
        Ok(())
    }
}

impl Default for SseParser {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_SSE_EVENT_BYTES)
    }
}

fn find_next_line(buf: &[u8], is_eof: bool) -> Option<(usize, usize)> {
    let lf = memchr(b'\n', buf);
    let cr = memchr(b'\r', buf);
    match (cr, lf) {
        (Some(c), Some(l)) if c < l => {
            if c + 1 == l {
                Some((c, 2))
            } else {
                Some((c, 1))
            }
        }
        (Some(_), Some(l)) | (None, Some(l)) => Some((l, 1)),
        (Some(c), None) => {
            if c + 1 < buf.len() || is_eof {
                Some((c, 1))
            } else {
                None
            }
        }
        (None, None) => None,
    }
}

struct SseSink<'a> {
    parser: &'a mut SseParser,
}

impl BodySink for SseSink<'_> {
    fn push_bytes(&mut self, bytes: Bytes) -> Result<(), OutboundError> {
        self.parser.push_bytes(bytes)
    }
}

pub struct OutboundSseStream {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    conn: Option<PooledConn>,
    pool: Option<Arc<ConnectionPool>>,
    pool_key: Option<PoolKey>,
    peer_close: bool,
    decoder: BodyDecoder,
    parser: SseParser,
    deadline: Instant,
    finished: bool,
    errored: bool,
}

impl OutboundSseStream {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn new(
        status: u16,
        headers: Vec<(String, String)>,
        conn: PooledConn,
        pool: Arc<ConnectionPool>,
        pool_key: PoolKey,
        peer_close: bool,
        decoder: BodyDecoder,
        max_event_bytes: usize,
        deadline: Instant,
    ) -> Self {
        Self {
            status,
            headers,
            conn: Some(conn),
            pool: Some(pool),
            pool_key: Some(pool_key),
            peer_close,
            decoder,
            parser: SseParser::new(max_event_bytes),
            deadline,
            finished: false,
            errored: false,
        }
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    pub fn next_event(&mut self) -> Result<Option<SseEvent>, OutboundError> {
        loop {
            if let Some(ev) = self.parser.pop_event() {
                return Ok(Some(ev));
            }
            if self.finished || self.errored {
                return Ok(None);
            }
            let Some(conn) = self.conn.as_mut() else {
                self.finished = true;
                return Ok(None);
            };
            let step = {
                let mut sink = SseSink {
                    parser: &mut self.parser,
                };
                self.decoder.feed(&mut conn.read_buf, &mut sink)
            };
            match step {
                Ok(BodyStep::Eof { clean_reusable }) => {
                    self.parser.finish().inspect_err(|_| {
                        self.errored = true;
                        self.close_dirty();
                    })?;
                    self.finish_clean(clean_reusable);
                }
                Ok(BodyStep::NeedMore) if !self.parser.pending.is_empty() => continue,
                Ok(BodyStep::NeedMore) => match read_some_into_buf(conn, self.deadline) {
                    Ok(0) => {
                        if self.decoder.can_complete_on_eof() {
                            self.parser.finish().inspect_err(|_| {
                                self.errored = true;
                                self.close_dirty();
                            })?;
                            self.finish_clean(false);
                        } else {
                            self.errored = true;
                            self.close_dirty();
                            return Err(OutboundError::Network);
                        }
                    }
                    Ok(_) => {}
                    Err(e) => {
                        self.errored = true;
                        self.close_dirty();
                        return Err(e);
                    }
                },
                Err(e) => {
                    self.errored = true;
                    self.close_dirty();
                    return Err(e);
                }
            }
        }
    }

    fn finish_clean(&mut self, clean_reusable: bool) {
        self.finished = true;
        let Some(conn) = self.conn.take() else {
            return;
        };
        if clean_reusable && self.status != 101 && !self.peer_close && conn.read_buf.is_empty() {
            if let (Some(pool), Some(key)) = (self.pool.take(), self.pool_key.take()) {
                pool.put(key, conn);
                return;
            }
        }
        conn.transport.close_gracefully();
    }

    fn close_dirty(&mut self) {
        if let Some(conn) = self.conn.take() {
            conn.transport.close_gracefully();
        }
    }
}

impl Iterator for OutboundSseStream {
    type Item = Result<SseEvent, OutboundError>;

    fn next(&mut self) -> Option<Self::Item> {
        match self.next_event() {
            Ok(Some(ev)) => Some(Ok(ev)),
            Ok(None) => None,
            Err(e) => Some(Err(e)),
        }
    }
}

impl Drop for OutboundSseStream {
    fn drop(&mut self) {
        self.close_dirty();
    }
}
