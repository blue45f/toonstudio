//! 바운디드 외부 HTTP/HTTPS 클라이언트 (`http://` 순수 TCP + `https://` curl `--config -`).
//! 시크릿·API 키·URL은 프로세스 인자(argv)에 절대 노출하지 않고 stdin 파이프만 사용한다.

use memchr::memmem;
use std::fmt;
use std::io::{BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::process::{Command, Stdio};
use std::time::Duration;

const DEFAULT_MAX_HEADER_OVERHEAD: usize = 64 * 1024;

#[derive(Debug, Clone)]
pub struct OutboundRequest {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<Vec<u8>>,
    pub timeout_ms: u64,
    pub max_response_bytes: usize,
}

#[derive(Debug, Clone)]
pub struct OutboundResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl OutboundResponse {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OutboundError {
    Timeout,
    TooLarge,
    InvalidUrl(&'static str),
    Network,
}

impl fmt::Display for OutboundError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Timeout => write!(f, "outbound request timed out"),
            Self::TooLarge => write!(f, "outbound response exceeded size limit"),
            Self::InvalidUrl(msg) => write!(f, "invalid outbound url: {msg}"),
            Self::Network => write!(f, "outbound network request failed"),
        }
    }
}

pub trait OutboundHttpClient: Send + Sync {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError>;
}

pub struct SystemOutboundHttpClient;

impl SystemOutboundHttpClient {
    pub fn new() -> Self {
        Self
    }
}

impl Default for SystemOutboundHttpClient {
    fn default() -> Self {
        Self::new()
    }
}

impl OutboundHttpClient for SystemOutboundHttpClient {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        if has_ctl(&req.method) || has_ctl(&req.url) {
            return Err(OutboundError::InvalidUrl("control character in request"));
        }
        if req.url.starts_with("http://") {
            execute_plain_http(req)
        } else if req.url.starts_with("https://") {
            execute_curl_https(req)
        } else {
            Err(OutboundError::InvalidUrl("unsupported scheme"))
        }
    }
}

fn has_ctl(s: &str) -> bool {
    s.bytes().any(|b| b < 0x20 || b == 0x7f)
}

fn execute_plain_http(req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
    if req.method.is_empty()
        || !req
            .method
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(OutboundError::InvalidUrl("invalid method"));
    }
    let rest = req
        .url
        .strip_prefix("http://")
        .ok_or(OutboundError::InvalidUrl("expected http://"))?;
    let (authority, target) = match rest.find(['/', '?', '#']) {
        Some(idx) => {
            let suffix = &rest[idx..];
            let target = if suffix.starts_with('/') {
                suffix.split('#').next().unwrap_or("/")
            } else {
                "/"
            };
            (&rest[..idx], target)
        }
        None => (rest, "/"),
    };
    if authority.is_empty()
        || authority.contains('@')
        || authority.bytes().any(|b| b <= 0x20 || b == 0x7f)
        || target.bytes().any(|b| b <= 0x20 || b == 0x7f)
    {
        return Err(OutboundError::InvalidUrl("invalid authority"));
    }
    let addr_str = if authority.contains(':') {
        authority.to_string()
    } else {
        format!("{authority}:80")
    };
    let sock_addr = addr_str
        .to_socket_addrs()
        .ok()
        .and_then(|mut it| it.next())
        .ok_or(OutboundError::Network)?;
    let timeout = Duration::from_millis(req.timeout_ms.max(200));
    let mut stream = TcpStream::connect_timeout(&sock_addr, timeout.min(Duration::from_secs(5)))
        .map_err(map_io_err)?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));

    let body_bytes = req.body.as_deref().unwrap_or(&[]);
    let mut wire = Vec::with_capacity(256 + body_bytes.len());
    wire.extend_from_slice(format!("{} {target} HTTP/1.1\r\n", req.method).as_bytes());
    wire.extend_from_slice(format!("Host: {authority}\r\nConnection: close\r\n").as_bytes());
    for (k, v) in &req.headers {
        if !has_ctl(k)
            && !has_ctl(v)
            && !k.eq_ignore_ascii_case("host")
            && !k.eq_ignore_ascii_case("connection")
        {
            wire.extend_from_slice(format!("{k}: {v}\r\n").as_bytes());
        }
    }
    if !body_bytes.is_empty() || req.method.eq_ignore_ascii_case("POST") {
        wire.extend_from_slice(format!("Content-Length: {}\r\n", body_bytes.len()).as_bytes());
    }
    wire.extend_from_slice(b"\r\n");
    wire.extend_from_slice(body_bytes);
    stream.write_all(&wire).map_err(map_io_err)?;

    let cap = req
        .max_response_bytes
        .saturating_add(DEFAULT_MAX_HEADER_OVERHEAD);
    let mut raw = Vec::new();
    BufReader::new(stream)
        .take((cap + 1) as u64)
        .read_to_end(&mut raw)
        .map_err(map_io_err)?;
    if raw.len() > cap {
        return Err(OutboundError::TooLarge);
    }
    parse_http_wire_response(&raw, req.max_response_bytes, true)
}

fn execute_curl_https(req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
    let mut cfg = String::with_capacity(512);
    cfg.push_str("silent\nshow-error\ninclude\nmax-redirs = 0\nconnect-timeout = 5\n");
    let max_secs = (req.timeout_ms.max(200) as f64) / 1000.0;
    cfg.push_str(&format!("max-time = {max_secs:.3}\n"));
    cfg.push_str(&format!("max-filesize = {}\n", req.max_response_bytes));
    cfg.push_str(&format!("url = \"{}\"\n", escape_curl_value(&req.url)?));
    cfg.push_str(&format!(
        "request = \"{}\"\n",
        escape_curl_value(&req.method)?
    ));
    for (k, v) in &req.headers {
        if has_ctl(k) || has_ctl(v) {
            return Err(OutboundError::InvalidUrl("control byte in header"));
        }
        cfg.push_str(&format!(
            "header = \"{}: {}\"\n",
            escape_curl_value(k)?,
            escape_curl_value(v)?
        ));
    }
    if let Some(body) = &req.body {
        let text = std::str::from_utf8(body)
            .map_err(|_| OutboundError::InvalidUrl("non-utf8 request body"))?;
        cfg.push_str(&format!("data-raw = \"{}\"\n", escape_curl_value(text)?));
    }

    let mut child = Command::new("curl")
        .arg("--config")
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| OutboundError::Network)?;

    if let Some(mut stdin) = child.stdin.take() {
        if stdin.write_all(cfg.as_bytes()).is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(OutboundError::Network);
        }
    }

    let cap = req
        .max_response_bytes
        .saturating_add(DEFAULT_MAX_HEADER_OVERHEAD);
    let mut stdout_buf = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        stdout
            .take((cap + 1) as u64)
            .read_to_end(&mut stdout_buf)
            .map_err(|_| OutboundError::Network)?;
    }
    let mut err_buf = Vec::new();
    if let Some(stderr) = child.stderr.take() {
        let _ = stderr.take(4096).read_to_end(&mut err_buf);
    }
    let status = child.wait().map_err(|_| OutboundError::Network)?;
    if stdout_buf.len() > cap {
        return Err(OutboundError::TooLarge);
    }
    if !status.success() {
        return Err(match status.code() {
            Some(28) => OutboundError::Timeout,
            Some(63) => OutboundError::TooLarge,
            _ => OutboundError::Network,
        });
    }
    // `curl -i` outputs decoded payload after headers even if Transfer-Encoding: chunked appears.
    parse_http_wire_response(&stdout_buf, req.max_response_bytes, false)
}

fn escape_curl_value(raw: &str) -> Result<String, OutboundError> {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '\0' => return Err(OutboundError::InvalidUrl("nul byte in curl value")),
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    Ok(out)
}

fn map_io_err(err: std::io::Error) -> OutboundError {
    if matches!(
        err.kind(),
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
    ) {
        OutboundError::Timeout
    } else {
        OutboundError::Network
    }
}

pub(crate) fn parse_http_wire_response(
    raw: &[u8],
    max_body: usize,
    decode_chunks: bool,
) -> Result<OutboundResponse, OutboundError> {
    let mut slice = raw;
    let mut header_end_sep: Option<(usize, usize)>;
    loop {
        header_end_sep = memmem::find(slice, b"\r\n\r\n")
            .map(|i| (i, 4usize))
            .or_else(|| memmem::find(slice, b"\n\n").map(|i| (i, 2usize)));
        let Some((end, sep)) = header_end_sep else {
            return Err(OutboundError::Network);
        };
        let head_str = String::from_utf8_lossy(&slice[..end]);
        let first_line = head_str.lines().next().unwrap_or("");
        if first_line.starts_with("HTTP/1.")
            && first_line
                .to_ascii_lowercase()
                .contains("200 connection established")
        {
            slice = &slice[(end + sep)..];
            continue;
        }
        let status = first_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u16>().ok())
            .ok_or(OutboundError::Network)?;

        let mut headers = Vec::new();
        let mut is_chunked = false;
        let mut declared_len: Option<usize> = None;
        for line in head_str.lines().skip(1) {
            let Some((k, v)) = line.split_once(':') else {
                continue;
            };
            let kl = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if kl == "transfer-encoding" && val.to_ascii_lowercase().contains("chunked") {
                is_chunked = true;
            }
            if kl == "content-length" {
                if let Ok(len) = val.parse::<usize>() {
                    declared_len = Some(len);
                }
            }
            headers.push((kl, val.to_string()));
        }
        if declared_len.is_some_and(|n| n > max_body) {
            return Err(OutboundError::TooLarge);
        }
        let body_bytes = &slice[(end + sep)..];
        let body = if decode_chunks && is_chunked {
            decode_chunked_bounded(body_bytes, max_body)?
        } else {
            if body_bytes.len() > max_body {
                return Err(OutboundError::TooLarge);
            }
            body_bytes.to_vec()
        };
        return Ok(OutboundResponse {
            status,
            headers,
            body,
        });
    }
}

fn decode_chunked_bounded(raw: &[u8], max_body: usize) -> Result<Vec<u8>, OutboundError> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < raw.len() {
        let Some(rel) = memmem::find(&raw[pos..], b"\r\n") else {
            return Err(OutboundError::Network);
        };
        let line = String::from_utf8_lossy(&raw[pos..pos + rel]);
        let hex = line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(hex, 16).map_err(|_| OutboundError::Network)?;
        pos += rel + 2;
        if size == 0 {
            return Ok(out);
        }
        let end = pos.checked_add(size).ok_or(OutboundError::TooLarge)?;
        if end > raw.len() || out.len().saturating_add(size) > max_body {
            return Err(if out.len().saturating_add(size) > max_body {
                OutboundError::TooLarge
            } else {
                OutboundError::Network
            });
        }
        out.extend_from_slice(&raw[pos..end]);
        if raw.get(end..end + 2) != Some(b"\r\n") {
            return Err(OutboundError::Network);
        }
        pos = end + 2;
    }
    Err(OutboundError::Network)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::thread;

    #[test]
    fn curl_escape_quotes_backslashes_and_rejects_nul() {
        assert_eq!(escape_curl_value(r#"a"b\c"#).unwrap(), r#"a\"b\\c"#);
        assert!(escape_curl_value("bad\0val").is_err());
        assert!(has_ctl("x\ty"));
        assert!(decode_chunked_bounded(b"3\r\nabc\r\n", 1024).is_err());
        assert!(decode_chunked_bounded(b"3\r\nabcXX0\r\n\r\n", 1024).is_err());
        assert_eq!(
            decode_chunked_bounded(b"3\r\nabc\r\n0\r\n\r\n", 1024).unwrap(),
            b"abc"
        );
    }

    #[test]
    fn plain_http_loopback_decodes_chunked_and_enforces_size_limit() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().unwrap();
        let srv = thread::spawn(move || {
            for _ in 0..2 {
                if let Ok((mut s, _)) = listener.accept() {
                    let mut req_buf = [0u8; 1024];
                    let _ = s.read(&mut req_buf);
                    let resp = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Type: application/json\r\n\r\n9\r\n{\"ok\":12}\r\n0\r\n\r\n";
                    let _ = s.write_all(resp);
                }
            }
        });
        let client = SystemOutboundHttpClient::new();
        let ok = client
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: format!("http://{addr}/probe"),
                headers: vec![("Accept".into(), "application/json".into())],
                body: None,
                timeout_ms: 2_000,
                max_response_bytes: 1024,
            })
            .expect("ok response");
        assert_eq!(ok.status, 200);
        assert_eq!(ok.body, br#"{"ok":12}"#);

        let too_big = client.execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/probe"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 4,
        });
        assert_eq!(too_big.unwrap_err(), OutboundError::TooLarge);
        let _ = srv.join();
    }
}
