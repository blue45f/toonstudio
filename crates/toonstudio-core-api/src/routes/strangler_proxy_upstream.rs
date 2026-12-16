//! Strangler Fig 업스트림 Origin 파싱, HTTP/HTTPS 연결 및 HTTP/1.1 프레이밍 응답 디코더.

use bytes::{Buf, Bytes, BytesMut};
use memchr::memmem;
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, StreamOwned};
use serde_json::json;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use url::{Host, Url};

use crate::outbound_http::{build_default_tls_client_config, is_chunked_transfer_encoding};
use crate::security_middleware::ApiError;

pub(super) const MAX_UPSTREAM_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
pub(super) const MAX_HTTP_HEAD_BYTES: usize = 64 * 1024;
pub(super) const MAX_WS_HEAD_BYTES: usize = 8192;
const MAX_TRAILER_BYTES: usize = 16 * 1024;
const MAX_INTERIM_RESPONSES: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum UpstreamHost {
    Domain(String),
    Ip(IpAddr),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct UpstreamOrigin {
    pub is_https: bool,
    pub host: UpstreamHost,
    pub host_header: String,
    pub port: u16,
}
impl UpstreamOrigin {
    pub fn parse(raw: &str) -> Result<Self, ApiError> {
        let url = Url::parse(raw.trim())
            .map_err(|_| ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" })))?;
        let (is_https, default_port) = match url.scheme() {
            "http" => (false, 80),
            "https" => (true, 443),
            _ => {
                return Err(ApiError::new(
                    502,
                    json!({ "code": "LEGACY_UPSTREAM_UNSUPPORTED_SCHEME" }),
                ));
            }
        };
        if !url.username().is_empty()
            || url.password().is_some()
            || (url.path() != "/" && !url.path().is_empty())
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" }),
            ));
        }
        let Some(host_val) = url.host() else {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" }),
            ));
        };
        let (host, authority_host) = match host_val {
            Host::Domain(dom) if !dom.is_empty() => {
                (UpstreamHost::Domain(dom.to_string()), dom.to_string())
            }
            Host::Ipv4(ip) => (UpstreamHost::Ip(IpAddr::V4(ip)), ip.to_string()),
            Host::Ipv6(ip) => (UpstreamHost::Ip(IpAddr::V6(ip)), format!("[{ip}]")),
            _ => {
                return Err(ApiError::new(
                    502,
                    json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" }),
                ));
            }
        };
        let port = url
            .port_or_known_default()
            .ok_or_else(|| ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" })))?;
        let host_header = if url.port().is_some() && port != default_port {
            format!("{authority_host}:{port}")
        } else {
            authority_host
        };
        Ok(Self {
            is_https,
            host,
            host_header,
            port,
        })
    }

    pub fn connect_tcp(&self, io_timeout: Duration) -> Result<TcpStream, ApiError> {
        let addrs: Vec<SocketAddr> = match &self.host {
            UpstreamHost::Ip(ip) => vec![SocketAddr::new(*ip, self.port)],
            UpstreamHost::Domain(dom) => (dom.as_str(), self.port)
                .to_socket_addrs()
                .map_err(|_| {
                    ApiError::new(
                        502,
                        json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
                    )
                })?
                .collect(),
        };
        for addr in addrs {
            if let Ok(stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(5)) {
                let _ = stream.set_nodelay(true);
                let _ = stream.set_read_timeout(Some(io_timeout));
                let _ = stream.set_write_timeout(Some(io_timeout));
                return Ok(stream);
            }
        }
        Err(ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
        ))
    }

    fn tls_server_name(&self) -> Result<ServerName<'static>, ApiError> {
        match &self.host {
            UpstreamHost::Domain(dom) => ServerName::try_from(dom.clone()),
            UpstreamHost::Ip(ip) => Ok(ServerName::from(*ip)),
        }
        .map_err(|_| ApiError::new(502, json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" })))
    }
}
fn shared_tls_config() -> Result<&'static Arc<ClientConfig>, ApiError> {
    static TLS_CFG: OnceLock<Result<Arc<ClientConfig>, ()>> = OnceLock::new();
    match TLS_CFG.get_or_init(|| build_default_tls_client_config().map_err(|_| ())) {
        Ok(cfg) => Ok(cfg),
        Err(()) => Err(ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_TLS_INIT_FAILED", "retryable": false }),
        )),
    }
}

pub(super) enum UpstreamStream {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}

impl UpstreamStream {
    pub fn connect(origin: &UpstreamOrigin, io_timeout: Duration) -> Result<Self, ApiError> {
        let tcp = origin.connect_tcp(io_timeout)?;
        if !origin.is_https {
            return Ok(Self::Plain(tcp));
        }
        let tls_cfg = shared_tls_config()?;
        let server_name = origin.tls_server_name()?;
        let mut conn = ClientConnection::new(Arc::clone(tls_cfg), server_name).map_err(|_| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
            )
        })?;
        while conn.is_handshaking() {
            let mut sock_ref = &tcp;
            if conn.complete_io(&mut sock_ref).is_err() {
                return Err(ApiError::new(
                    502,
                    json!({ "code": "LEGACY_UPSTREAM_TLS_HANDSHAKE_FAILED", "retryable": true }),
                ));
            }
        }
        Ok(Self::Tls(Box::new(StreamOwned::new(conn, tcp))))
    }
}

impl Read for UpstreamStream {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(s) => s.read(buf),
            Self::Tls(s) => s.read(buf),
        }
    }
}

impl Write for UpstreamStream {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(s) => s.write(buf),
            Self::Tls(s) => s.write(buf),
        }
    }

    fn write_vectored(&mut self, chunks: &[std::io::IoSlice<'_>]) -> std::io::Result<usize> {
        match self {
            Self::Plain(s) => s.write_vectored(chunks),
            Self::Tls(s) => s.write_vectored(chunks),
        }
    }
    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Self::Plain(s) => s.flush(),
            Self::Tls(s) => s.flush(),
        }
    }
}

pub(super) struct UpstreamHead {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub is_chunked: bool,
    pub content_length: Option<usize>,
    pub raw_head: Bytes,
}
fn find_head_sep(buf: &[u8]) -> Option<(usize, usize)> {
    let crlf = memmem::find(buf, b"\r\n\r\n").map(|i| (i, 4usize));
    let lf = memmem::find(buf, b"\n\n").map(|i| (i, 2usize));
    match (crlf, lf) {
        (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

fn invalid_upstream_err() -> ApiError {
    ApiError::new(
        502,
        json!({ "code": "LEGACY_UPSTREAM_INVALID_RESPONSE", "retryable": true }),
    )
}

fn read_more_upstream<R: Read>(stream: &mut R, buf: &mut BytesMut) -> Result<usize, ApiError> {
    loop {
        match crate::http_types::read_into_buffer(stream, buf) {
            Ok(n) => return Ok(n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(_) => {
                return Err(ApiError::new(
                    502,
                    json!({ "code": "LEGACY_UPSTREAM_READ_FAILED", "retryable": true }),
                ));
            }
        }
    }
}

fn parse_upstream_head_block(raw_block: &[u8], raw_head: Bytes) -> Result<UpstreamHead, ApiError> {
    let head_str = std::str::from_utf8(raw_block).map_err(|_| invalid_upstream_err())?;
    let mut lines = head_str.split('\n').map(|l| l.trim_end_matches('\r'));
    let status_line = lines.next().ok_or_else(invalid_upstream_err)?;
    let mut status_parts = status_line.split_whitespace();
    let version = status_parts.next().ok_or_else(invalid_upstream_err)?;
    if !version.starts_with("HTTP/1.") {
        return Err(invalid_upstream_err());
    }
    let status = status_parts
        .next()
        .and_then(|s| s.parse::<u16>().ok())
        .filter(|code| (100..=599).contains(code))
        .ok_or_else(|| {
            ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_INVALID_STATUS", "retryable": false }),
            )
        })?;
    let mut headers = Vec::new();
    let mut is_chunked = false;
    let mut content_length: Option<usize> = None;
    for line in lines {
        if line.is_empty() {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            return Err(invalid_upstream_err());
        };
        let key = k.trim();
        let kl = key.to_ascii_lowercase();
        let val = v.trim();
        if kl == "transfer-encoding" {
            is_chunked = is_chunked_transfer_encoding(val);
            continue;
        }
        if kl == "content-length" {
            if val.is_empty() || !val.bytes().all(|b| b.is_ascii_digit()) {
                return Err(invalid_upstream_err());
            }
            let parsed = val.parse::<usize>().map_err(|_| invalid_upstream_err())?;
            if content_length.is_some_and(|prev| prev != parsed) {
                return Err(invalid_upstream_err());
            }
            content_length = Some(parsed);
            continue;
        }
        if matches!(
            kl.as_str(),
            "connection" | "keep-alive" | "proxy-connection"
        ) {
            continue;
        }
        headers.push((key.to_string(), val.to_string()));
    }
    if is_chunked && content_length.is_some() {
        return Err(invalid_upstream_err());
    }
    if content_length.is_some_and(|n| n > MAX_UPSTREAM_RESPONSE_BYTES) {
        return Err(ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_RESPONSE_TOO_LARGE", "retryable": false }),
        ));
    }
    Ok(UpstreamHead {
        status,
        headers,
        is_chunked,
        content_length,
        raw_head,
    })
}
pub(super) fn read_upstream_head<R: Read>(
    stream: &mut R,
    buf: &mut BytesMut,
    max_head_bytes: usize,
) -> Result<UpstreamHead, ApiError> {
    let mut interim_count = 0usize;
    loop {
        let Some((hdr_end, sep_len)) = find_head_sep(buf) else {
            if buf.len() >= max_head_bytes {
                return Err(invalid_upstream_err());
            }
            if read_more_upstream(stream, buf)? == 0 {
                return Err(invalid_upstream_err());
            }
            continue;
        };
        if hdr_end > max_head_bytes {
            return Err(invalid_upstream_err());
        }
        let raw_head = buf.split_to(hdr_end + sep_len).freeze();
        let head = parse_upstream_head_block(&raw_head[..hdr_end], raw_head.clone())?;
        if matches!(head.status, 100 | 102 | 103) {
            interim_count += 1;
            if interim_count >= MAX_INTERIM_RESPONSES {
                return Err(invalid_upstream_err());
            }
            continue;
        }
        return Ok(head);
    }
}

fn read_chunked_stream_body<R: Read>(
    stream: &mut R,
    buf: &mut BytesMut,
) -> Result<Bytes, ApiError> {
    let bad_chunk = || {
        ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_BAD_CHUNK", "retryable": false }),
        )
    };
    let trunc_chunk = || {
        ApiError::new(
            502,
            json!({ "code": "LEGACY_UPSTREAM_TRUNCATED_CHUNK", "retryable": true }),
        )
    };
    let mut out = BytesMut::new();
    loop {
        let line_end = loop {
            if let Some(pos) = memmem::find(buf, b"\r\n") {
                break pos;
            }
            if buf.len() > 4096 {
                return Err(bad_chunk());
            }
            if read_more_upstream(stream, buf)? == 0 {
                return Err(trunc_chunk());
            }
        };
        let size_line = std::str::from_utf8(&buf[..line_end]).map_err(|_| bad_chunk())?;
        let hex_part = size_line.split(';').next().unwrap_or("").trim();
        if hex_part.is_empty() || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(bad_chunk());
        }
        let size = usize::from_str_radix(hex_part, 16).map_err(|_| bad_chunk())?;
        buf.advance(line_end + 2);
        if size == 0 {
            let mut trailer_bytes = 0usize;
            loop {
                let pos = loop {
                    if let Some(p) = memmem::find(buf, b"\r\n") {
                        break p;
                    }
                    if trailer_bytes.saturating_add(buf.len()) > MAX_TRAILER_BYTES {
                        return Err(bad_chunk());
                    }
                    if read_more_upstream(stream, buf)? == 0 {
                        return Err(trunc_chunk());
                    }
                };
                trailer_bytes = trailer_bytes.saturating_add(pos + 2);
                if trailer_bytes > MAX_TRAILER_BYTES {
                    return Err(bad_chunk());
                }
                buf.advance(pos + 2);
                if pos == 0 {
                    return Ok(out.freeze());
                }
            }
        }
        if out
            .len()
            .checked_add(size)
            .is_none_or(|n| n > MAX_UPSTREAM_RESPONSE_BYTES)
        {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_RESPONSE_TOO_LARGE", "retryable": false }),
            ));
        }
        let need = size.checked_add(2).ok_or_else(bad_chunk)?;
        while buf.len() < need {
            if read_more_upstream(stream, buf)? == 0 {
                return Err(trunc_chunk());
            }
        }
        if &buf[size..size + 2] != b"\r\n" {
            return Err(bad_chunk());
        }
        out.extend_from_slice(&buf[..size]);
        buf.advance(need);
    }
}

pub(super) fn read_upstream_body<R: Read>(
    stream: &mut R,
    buf: &mut BytesMut,
    head: &UpstreamHead,
    is_head_method: bool,
) -> Result<Bytes, ApiError> {
    if is_head_method
        || head.status == 204
        || head.status == 304
        || (100..200).contains(&head.status)
    {
        return Ok(Bytes::new());
    }
    if head.is_chunked {
        return read_chunked_stream_body(stream, buf);
    }
    if let Some(len) = head.content_length {
        while buf.len() < len {
            if read_more_upstream(stream, buf)? == 0 {
                return Err(invalid_upstream_err());
            }
        }
        return Ok(buf.split_to(len).freeze());
    }
    while read_more_upstream(stream, buf)? > 0 {
        if buf.len() > MAX_UPSTREAM_RESPONSE_BYTES {
            return Err(ApiError::new(
                502,
                json!({ "code": "LEGACY_UPSTREAM_RESPONSE_TOO_LARGE", "retryable": false }),
            ));
        }
    }
    Ok(buf.split().freeze())
}
