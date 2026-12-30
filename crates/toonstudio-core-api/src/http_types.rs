//! HTTP/1.1 요청·응답 타입, URL/쿼리 디코딩, 쿠키 및 multipart 청크 파서.

use bytes::Bytes;
use memchr::memmem;
use serde_json::Value;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::mpsc::Receiver;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HttpMethod {
    Get,
    Head,
    Post,
    Put,
    Patch,
    Delete,
    Options,
    Other(String),
}

impl HttpMethod {
    pub fn parse(raw: &str) -> Self {
        if raw.eq_ignore_ascii_case("GET") {
            Self::Get
        } else if raw.eq_ignore_ascii_case("POST") {
            Self::Post
        } else if raw.eq_ignore_ascii_case("HEAD") {
            Self::Head
        } else if raw.eq_ignore_ascii_case("PUT") {
            Self::Put
        } else if raw.eq_ignore_ascii_case("PATCH") {
            Self::Patch
        } else if raw.eq_ignore_ascii_case("DELETE") {
            Self::Delete
        } else if raw.eq_ignore_ascii_case("OPTIONS") {
            Self::Options
        } else {
            Self::Other(raw.to_ascii_uppercase())
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Get => "GET",
            Self::Head => "HEAD",
            Self::Post => "POST",
            Self::Put => "PUT",
            Self::Patch => "PATCH",
            Self::Delete => "DELETE",
            Self::Options => "OPTIONS",
            Self::Other(s) => s.as_str(),
        }
    }

    pub fn is_csrf_protected(&self) -> bool {
        matches!(self, Self::Post | Self::Put | Self::Patch | Self::Delete)
    }

    pub fn is_read_only(&self) -> bool {
        matches!(self, Self::Get | Self::Head)
    }
}
#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub method: HttpMethod,
    pub raw_target: String,
    pub path: String,
    pub normalized_lower_path: String,
    pub raw_query: String,
    pub query: HashMap<String, Vec<String>>,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

impl HttpRequest {
    pub fn has_header(&self, name: &str) -> bool {
        self.headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case(name))
    }

    pub fn single_header(&self, name: &str) -> Option<&str> {
        let mut found: Option<&str> = None;
        for (k, v) in &self.headers {
            if k.eq_ignore_ascii_case(name) {
                if found.is_some() {
                    return None;
                }
                found = Some(v.as_str());
            }
        }
        found.filter(|s| !s.is_empty())
    }

    pub fn merged_cookie_header(&self) -> Option<String> {
        let vals: Vec<&str> = self
            .headers
            .iter()
            .filter(|(k, _)| k.eq_ignore_ascii_case("cookie"))
            .map(|(_, v)| v.as_str())
            .collect();
        if vals.is_empty() {
            None
        } else {
            Some(vals.join("; "))
        }
    }

    pub fn cookie_value(&self, cookie_name: &str) -> Option<String> {
        let mut first_cookie: Option<&str> = None;
        let mut count = 0_usize;
        for (k, v) in &self.headers {
            if k.eq_ignore_ascii_case("cookie") {
                if count == 0 {
                    first_cookie = Some(v.as_str());
                }
                count += 1;
            }
        }
        if count == 0 {
            return None;
        }
        let merged_storage;
        let source = if count == 1 {
            first_cookie.unwrap_or("")
        } else {
            merged_storage = self.merged_cookie_header()?;
            merged_storage.as_str()
        };
        for chunk in source.split(';') {
            let trimmed = chunk.trim();
            if let Some((name, value)) = trimmed.split_once('=') {
                if name.trim() == cookie_name {
                    let v = value.trim();
                    return Some(percent_decode_str(v).unwrap_or_else(|| v.to_string()));
                }
            }
        }
        None
    }

    pub fn query_first(&self, key: &str) -> Option<&str> {
        self.query
            .get(key)
            .and_then(|vals| vals.first())
            .map(String::as_str)
    }
}
pub(crate) const JSON_OK_BYTES: &[u8] = br#"{"ok":true}"#;
pub(crate) const JSON_ACCEPTED_TRUE_BYTES: &[u8] = br#"{"accepted":true}"#;
pub(crate) const JSON_UNAUTHENTICATED_BYTES: &[u8] = br#"{"authenticated":false,"user":null}"#;

pub(crate) fn json_empty_object() -> Value {
    Value::Object(serde_json::Map::new())
}

pub(crate) fn json_bool_field(key: &'static str, value: bool) -> Value {
    let mut map = serde_json::Map::new();
    map.insert(key.to_owned(), Value::Bool(value));
    Value::Object(map)
}

pub(crate) fn json_ok() -> Value {
    json_bool_field("ok", true)
}

pub(crate) fn json_deleted(deleted: bool) -> Value {
    json_bool_field("deleted", deleted)
}

pub(crate) fn json_deleted_soft_false() -> Value {
    let mut map = serde_json::Map::new();
    map.insert("deleted".to_owned(), Value::Bool(false));
    map.insert("soft".to_owned(), Value::Bool(false));
    Value::Object(map)
}

pub(crate) fn json_received() -> Value {
    json_bool_field("received", true)
}

pub struct SseStreamGuard(Option<Box<dyn FnOnce() + Send>>);

impl SseStreamGuard {
    pub fn new(on_drop: impl FnOnce() + Send + 'static) -> Self {
        Self(Some(Box::new(on_drop)))
    }
}

impl Drop for SseStreamGuard {
    fn drop(&mut self) {
        if let Some(cb) = self.0.take() {
            cb();
        }
    }
}

pub enum ResponseBody {
    Bytes(Bytes),
    SseFrames(Vec<String>),
    SseChannel(Receiver<String>, Option<SseStreamGuard>),
}

pub struct HttpResponse {
    pub status: u16,
    pub headers: Vec<(Cow<'static, str>, Cow<'static, str>)>,
    pub body: ResponseBody,
}

impl HttpResponse {
    pub fn json(status: u16, value: &Value) -> Self {
        Self::serializable_json(status, value)
    }

    pub fn serializable_json(status: u16, value: &impl serde::Serialize) -> Self {
        let payload = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
        let mut headers = Vec::with_capacity(14);
        headers.push((
            Cow::Borrowed("Content-Type"),
            Cow::Borrowed("application/json; charset=utf-8"),
        ));
        Self {
            status,
            headers,
            body: ResponseBody::Bytes(payload.into()),
        }
    }

    pub fn static_json(status: u16, body: &'static [u8]) -> Self {
        let mut headers = Vec::with_capacity(14);
        headers.push((
            Cow::Borrowed("Content-Type"),
            Cow::Borrowed("application/json; charset=utf-8"),
        ));
        Self {
            status,
            headers,
            body: ResponseBody::Bytes(Bytes::from_static(body)),
        }
    }

    pub fn text(status: u16, content_type: &str, body: impl Into<Bytes>) -> Self {
        let mut headers = Vec::with_capacity(14);
        headers.push((
            Cow::Borrowed("Content-Type"),
            Cow::Owned(content_type.to_string()),
        ));
        Self {
            status,
            headers,
            body: ResponseBody::Bytes(body.into()),
        }
    }

    pub fn empty(status: u16) -> Self {
        Self {
            status,
            headers: Vec::with_capacity(14),
            body: ResponseBody::Bytes(Bytes::new()),
        }
    }

    pub fn redirect(location: &str) -> Self {
        let mut res = Self::empty(302);
        res.set_static_name_header("Location", location);
        res.set_static_header("Cache-Control", "no-store, max-age=0");
        res
    }

    pub fn set_static_header(&mut self, name: &'static str, value: &'static str) {
        if let Some((_, v)) = self
            .headers
            .iter_mut()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
        {
            *v = Cow::Borrowed(value);
        } else {
            self.headers.push((Cow::Borrowed(name), Cow::Borrowed(value)));
        }
    }

    pub fn set_static_name_header(&mut self, name: &'static str, value: &str) {
        if let Some((_, v)) = self
            .headers
            .iter_mut()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
        {
            *v = Cow::Owned(value.to_string());
        } else {
            self.headers
                .push((Cow::Borrowed(name), Cow::Owned(value.to_string())));
        }
    }

    pub fn set_header(&mut self, name: &str, value: &str) {
        if let Some((_, v)) = self
            .headers
            .iter_mut()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
        {
            *v = Cow::Owned(value.to_string());
        } else {
            self.headers
                .push((Cow::Owned(name.to_string()), Cow::Owned(value.to_string())));
        }
    }

    pub fn add_header(&mut self, name: &str, value: &str) {
        self.headers
            .push((Cow::Owned(name.to_string()), Cow::Owned(value.to_string())));
    }

    pub fn set_cookie(&mut self, name: &str, value: &str, max_age_secs: u64, secure: bool) {
        let sec = if secure { "; Secure" } else { "" };
        self.headers.push((
            Cow::Borrowed("Set-Cookie"),
            Cow::Owned(format!(
                "{name}={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{sec}"
            )),
        ));
    }

    pub fn clear_cookie(&mut self, name: &str, secure: bool) {
        let sec = if secure { "; Secure" } else { "" };
        self.headers.push((
            Cow::Borrowed("Set-Cookie"),
            Cow::Owned(format!(
                "{name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{sec}"
            )),
        ));
    }
}

pub fn reason_phrase(status: u16) -> &'static str {
    match status {
        200 => "OK",
        201 => "Created",
        202 => "Accepted",
        204 => "No Content",
        302 => "Found",
        303 => "See Other",
        304 => "Not Modified",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        413 => "Payload Too Large",
        426 => "Upgrade Required",
        428 => "Precondition Required",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        501 => "Not Implemented",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        _ => "OK",
    }
}
pub fn parse_request_target(
    raw_target: &str,
) -> (String, String, String, HashMap<String, Vec<String>>) {
    let target_path_and_query =
        if raw_target.starts_with("http://") || raw_target.starts_with("https://") {
            let after_scheme = raw_target
                .split_once("://")
                .map(|(_, r)| r)
                .unwrap_or(raw_target);
            if let Some(idx) = after_scheme.find('/') {
                &after_scheme[idx..]
            } else {
                "/"
            }
        } else {
            raw_target
        };
    let (raw_path, raw_query) = target_path_and_query
        .split_once('?')
        .map(|(p, q)| (p, q.split('#').next().unwrap_or(q)))
        .unwrap_or((
            target_path_and_query
                .split('#')
                .next()
                .unwrap_or(target_path_and_query),
            "",
        ));
    let mut path = percent_decode_str(raw_path).unwrap_or_else(|| raw_path.to_string());
    if !path.starts_with('/') {
        path.insert(0, '/');
    }
    while path.len() > 1 && path.ends_with('/') {
        path.pop();
    }
    let normalized_lower_path = if path.bytes().any(|b| b.is_ascii_uppercase()) {
        path.to_ascii_lowercase()
    } else {
        path.clone()
    };
    let query = parse_query_map(raw_query);
    (path, normalized_lower_path, raw_query.to_string(), query)
}

pub fn trim_trailing_slashes(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut end = bytes.len();
    while end > 1 && bytes[end - 1] == b'/' {
        end -= 1;
    }
    path[..end].to_string()
}
pub fn parse_query_map(raw_query: &str) -> HashMap<String, Vec<String>> {
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    if raw_query.is_empty() {
        return map;
    }
    for pair in raw_query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k_raw, v_raw) = pair.split_once('=').unwrap_or((pair, ""));
        let key = percent_decode_str_plus(k_raw).unwrap_or_else(|| k_raw.to_string());
        let val = percent_decode_str_plus(v_raw).unwrap_or_else(|| v_raw.to_string());
        map.entry(key).or_default().push(val);
    }
    map
}

pub fn percent_decode_str(raw: &str) -> Option<String> {
    percent_decode_bytes(raw.as_bytes(), false)
}

pub fn percent_decode_str_plus(raw: &str) -> Option<String> {
    percent_decode_bytes(raw.as_bytes(), true)
}

fn percent_decode_bytes(bytes: &[u8], plus_as_space: bool) -> Option<String> {
    let needs_decode = bytes
        .iter()
        .any(|&b| b == b'%' || (plus_as_space && b == b'+'));
    if !needs_decode {
        return std::str::from_utf8(bytes).ok().map(str::to_string);
    }
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else if plus_as_space && bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}
pub fn extract_multipart_chunk(content_type: &str, body: &Bytes) -> Option<Bytes> {
    let boundary = content_type.split(';').find_map(|part| {
        let trimmed = part.trim();
        trimmed
            .strip_prefix("boundary=")
            .map(|b| b.trim_matches('"'))
    })?;
    if boundary.is_empty() {
        return None;
    }
    let delim = format!("--{boundary}");
    let delim_bytes = delim.as_bytes();
    let finder = memmem::Finder::new(delim_bytes);
    let header_end_finder = memmem::Finder::new(b"\r\n\r\n");

    let mut cursor = 0_usize;
    while let Some(pos) = finder.find(&body[cursor..]) {
        let part_start = cursor + pos + delim_bytes.len();
        if body.get(part_start..part_start + 2) == Some(b"--") {
            break;
        }
        let body_after_crlf = if body.get(part_start..part_start + 2) == Some(b"\r\n") {
            part_start + 2
        } else {
            part_start
        };
        let hdr_rel_end = header_end_finder.find(&body[body_after_crlf..])?;
        let hdr_bytes = &body[body_after_crlf..body_after_crlf + hdr_rel_end];
        let hdr_str = std::str::from_utf8(hdr_bytes).unwrap_or("");
        let data_start = body_after_crlf + hdr_rel_end + 4;
        let next_pos = finder.find(&body[data_start..])?;
        let mut data_end = data_start + next_pos;
        if data_end >= data_start + 2 && &body[data_end - 2..data_end] == b"\r\n" {
            data_end -= 2;
        }
        if hdr_str.contains("name=\"chunk\"") {
            return Some(body.slice(data_start..data_end));
        }
        cursor = data_start + next_pos;
    }
    None
}

pub fn percent_encode_component(raw: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(raw.len());
    for &b in raw.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

/// Read directly into the growable wire buffer. Restore its length on all errors.
pub(crate) fn read_into_buffer(
    reader: &mut impl std::io::Read,
    buf: &mut bytes::BytesMut,
) -> std::io::Result<usize> {
    let offset = buf.len();
    buf.resize(offset + 8192, 0);
    let result = reader.read(&mut buf[offset..]);
    buf.truncate(offset + result.as_ref().copied().unwrap_or(0));
    result
}

/// Send headers and payload without coalescing them, including on short writes.
pub(crate) fn write_pair(
    writer: &mut impl std::io::Write,
    head: &[u8],
    body: &[u8],
) -> std::io::Result<()> {
    use std::io::{ErrorKind, IoSlice};
    let mut parts = &mut [IoSlice::new(head), IoSlice::new(body)][..];
    while !parts.is_empty() {
        match writer.write_vectored(parts) {
            Ok(0) => return Err(ErrorKind::WriteZero.into()),
            Ok(n) => IoSlice::advance_slices(&mut parts, n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

pub(crate) fn write_chunk_vectored(
    writer: &mut impl std::io::Write,
    data: &[u8],
) -> std::io::Result<()> {
    use std::io::{ErrorKind, IoSlice};
    const HEX: &[u8; 16] = b"0123456789abcdef";
    if data.is_empty() {
        return Ok(());
    }
    let mut hdr_buf = [0_u8; 18];
    let mut len = data.len();
    let mut pos = 16;
    hdr_buf[16] = b'\r';
    hdr_buf[17] = b'\n';
    while len > 0 {
        pos -= 1;
        hdr_buf[pos] = HEX[len & 0x0f];
        len >>= 4;
    }
    let mut parts = &mut [
        IoSlice::new(&hdr_buf[pos..]),
        IoSlice::new(data),
        IoSlice::new(b"\r\n"),
    ][..];
    while !parts.is_empty() {
        match writer.write_vectored(parts) {
            Ok(0) => return Err(ErrorKind::WriteZero.into()),
            Ok(n) => IoSlice::advance_slices(&mut parts, n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

/// SSE 채널 프레임을 청크 전송하면서 피어 소켓 종료(FIN/RST)를 최대 50ms 내에 감지해
/// 호출자의 `SseStreamGuard`와 워커 스레드를 즉시 회수한다.
pub(crate) fn stream_sse_channel(
    writer: &mut std::net::TcpStream,
    rx: Receiver<String>,
) -> std::io::Result<()> {
    use std::io::{ErrorKind, Write};
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::Duration;

    let write_frame = |w: &mut std::net::TcpStream, data: &[u8]| -> std::io::Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        write_chunk_vectored(w, data)?;
        w.flush()?;
        crate::http_metrics::streamed(data.len());
        Ok(())
    };

    loop {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(frame) => write_frame(writer, frame.as_bytes())?,
            Err(RecvTimeoutError::Timeout) => {
                if writer.set_nonblocking(true).is_ok() {
                    let mut probe = [0_u8; 1];
                    let peer_closed = match writer.peek(&mut probe) {
                        Ok(0) => true,
                        Ok(_) => false,
                        Err(e)
                            if matches!(
                                e.kind(),
                                ErrorKind::WouldBlock | ErrorKind::Interrupted
                            ) =>
                        {
                            false
                        }
                        Err(_) => true,
                    };
                    let _ = writer.set_nonblocking(false);
                    if peer_closed {
                        return Ok(());
                    }
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                writer.write_all(b"0\r\n\r\n")?;
                writer.flush()?;
                return Ok(());
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_multipart_chunk_handles_empty_part_without_panic() {
        let ct = "multipart/form-data; boundary=----ToonBoundary";
        let empty = b"------ToonBoundary\r\nContent-Disposition: form-data; name=\"chunk\"\r\n\r\n------ToonBoundary--\r\n";
        assert_eq!(
            extract_multipart_chunk(ct, &Bytes::from_static(empty)),
            Some(Bytes::new())
        );

        let non_empty = b"------ToonBoundary\r\nContent-Disposition: form-data; name=\"chunk\"\r\n\r\nABC\r\n------ToonBoundary--\r\n";
        assert_eq!(
            extract_multipart_chunk(ct, &Bytes::from_static(non_empty)),
            Some(Bytes::from_static(b"ABC"))
        );
    }
}
