//! pure-Rust(`rustls` + `webpki-roots`) 바운디드 HTTP/1.1 클라이언트, Keep-Alive 연결 풀, SSRF 방어 및 SSE 스트리밍.

mod pool;
mod sse;
mod ssrf;
mod wire;

#[cfg(test)]
mod tests;

use pool::{build_tls_client_config, dial_connection, ConnectionPool, PoolKey, PooledConn};
use rustls::ClientConfig;
use ssrf::{validate_method, SsrfPolicy};
use std::fmt;
use std::sync::Arc;
use std::time::{Duration, Instant};
use wire::{
    read_http_body, read_http_head, read_http_head_with_limit, serialize_http_request,
    write_all_with_deadline, BodyDecoder, HeadReadErr, ParsedHead,
};

pub use sse::{OutboundSseStream, SseEvent, SseParser};
pub(crate) use ssrf::{has_ctl, is_forbidden_hostname, is_forbidden_ip, parse_and_validate_url, ParsedTarget};
pub(crate) use wire::is_chunked_transfer_encoding;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum PinnedGetError {
    Timeout,
    HeaderTooLarge,
    BodyTooLarge,
    InvalidUrl(&'static str),
    Network,
}

impl From<OutboundError> for PinnedGetError {
    fn from(err: OutboundError) -> Self {
        match err {
            OutboundError::Timeout => Self::Timeout,
            OutboundError::TooLarge => Self::BodyTooLarge,
            OutboundError::InvalidUrl(msg) => Self::InvalidUrl(msg),
            OutboundError::Network => Self::Network,
        }
    }
}

/// DNS 리바인딩 방지를 위해 검증 완료된 단일 `SocketAddr`로 직접 연결(`Connection: close`)한다.
#[allow(clippy::too_many_arguments)]
pub(crate) fn execute_pinned_get(
    target: &ParsedTarget,
    pinned_addr: std::net::SocketAddr,
    headers: Vec<(String, String)>,
    deadline: Instant,
    max_header_bytes: usize,
    max_response_bytes: usize,
    tls_config: &Arc<ClientConfig>,
    should_read_body: impl FnOnce(u16, &[(String, String)]) -> bool,
) -> Result<OutboundResponse, PinnedGetError> {
    let req = OutboundRequest {
        method: "GET".to_string(),
        url: String::new(),
        headers,
        body: None,
        timeout_ms: 0,
        max_response_bytes,
    };
    let wire_req = serialize_http_request(&req, target, true)?;
    let mut conn = dial_connection(target, &[pinned_addr], tls_config, deadline)?;
    if let Err(err) = write_all_with_deadline(&mut conn, &wire_req, deadline) {
        conn.transport.close_gracefully();
        return Err(err.into());
    }
    let head = match read_http_head_with_limit(
        &mut conn,
        deadline,
        false,
        max_response_bytes,
        max_header_bytes,
        true,
    ) {
        Ok(h) => h,
        Err(HeadReadErr::HeaderTooLarge) => {
            conn.transport.close_gracefully();
            return Err(PinnedGetError::HeaderTooLarge);
        }
        Err(HeadReadErr::ZeroBytesEof) => {
            conn.transport.close_gracefully();
            return Err(PinnedGetError::Network);
        }
        Err(HeadReadErr::Error(e)) => {
            conn.transport.close_gracefully();
            return Err(e.into());
        }
    };
    if !should_read_body(head.status, &head.headers) {
        conn.transport.close_gracefully();
        return Ok(OutboundResponse {
            status: head.status,
            headers: head.headers,
            body: bytes::Bytes::new(),
        });
    }
    match read_http_body(&mut conn, &head, false, max_response_bytes, deadline) {
        Ok((body, _)) => {
            conn.transport.close_gracefully();
            Ok(OutboundResponse {
                status: head.status,
                headers: head.headers,
                body,
            })
        }
        Err(err) => {
            conn.transport.close_gracefully();
            Err(err.into())
        }
    }
}

#[derive(Debug, Clone)]
pub struct OutboundRequest {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<bytes::Bytes>,
    pub timeout_ms: u64,
    pub max_response_bytes: usize,
}

#[derive(Debug, Clone)]
pub struct OutboundResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: bytes::Bytes,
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

impl std::error::Error for OutboundError {}

pub trait OutboundHttpClient: Send + Sync {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError>;
}

pub(crate) fn build_default_tls_client_config() -> Result<Arc<ClientConfig>, OutboundError> {
    build_tls_client_config(&[])
}

pub struct SystemOutboundHttpClient {
    policy: SsrfPolicy,
    pool: Arc<ConnectionPool>,
    tls_config: Arc<ClientConfig>,
}

impl SystemOutboundHttpClient {
    pub fn new() -> Self {
        let tls_config = build_tls_client_config(&[])
            .expect("webpki-roots + ring rustls client config must initialize");
        Self {
            policy: SsrfPolicy::strict(),
            pool: Arc::new(ConnectionPool::new()),
            tls_config,
        }
    }

    pub fn with_trusted_origins<'a>(trusted_urls: impl IntoIterator<Item = &'a str>) -> Self {
        let tls_config = build_tls_client_config(&[])
            .expect("webpki-roots + ring rustls client config must initialize");
        Self {
            policy: SsrfPolicy::with_trusted_urls(trusted_urls),
            pool: Arc::new(ConnectionPool::new()),
            tls_config,
        }
    }

    #[cfg(test)]
    pub(crate) fn for_tests(
        allow_loopback: bool,
        trusted_urls: &[&str],
        extra_ca_ders: &[Vec<u8>],
    ) -> Self {
        let policy = if allow_loopback {
            SsrfPolicy::allow_loopback_for_tests()
        } else {
            SsrfPolicy::with_trusted_urls(trusted_urls.iter().copied())
        };
        let tls_config = build_tls_client_config(extra_ca_ders).expect("test tls config");
        Self {
            policy,
            pool: Arc::new(ConnectionPool::new()),
            tls_config,
        }
    }

    pub fn execute_sse(&self, req: &OutboundRequest) -> Result<OutboundSseStream, OutboundError> {
        let (target, key, mut conn, head, deadline) = self.send_and_read_head(req, false)?;
        let _ = target;
        let is_head = req.method.eq_ignore_ascii_case("HEAD");
        let decoder = BodyDecoder::from_head(&head, is_head);
        let peer_close = head.peer_close;
        Ok(OutboundSseStream::new(
            head.status,
            head.headers,
            conn.take().expect("open connection"),
            Arc::clone(&self.pool),
            key,
            peer_close,
            decoder,
            req.max_response_bytes.max(64),
            deadline,
        ))
    }

    fn send_and_read_head(
        &self,
        req: &OutboundRequest,
        close_connection: bool,
    ) -> Result<
        (
            ParsedTarget,
            PoolKey,
            Option<PooledConn>,
            ParsedHead,
            Instant,
        ),
        OutboundError,
    > {
        validate_method(&req.method)?;
        let target = parse_and_validate_url(&req.url)?;
        let addrs = self.policy.resolve_and_validate(&target)?;
        let wire_req = serialize_http_request(req, &target, close_connection)?;
        let timeout = Duration::from_millis(req.timeout_ms.max(50));
        let deadline = Instant::now() + timeout;
        let key = PoolKey::from_target(&target);

        let mut conn = match self.pool.take(&key) {
            Some(c) => c,
            None => dial_connection(&target, &addrs, &self.tls_config, deadline)?,
        };

        let is_idempotent = is_retryable_method(&req.method);
        let is_head = req.method.eq_ignore_ascii_case("HEAD");
        match self.roundtrip_head(
            &mut conn,
            &wire_req,
            deadline,
            is_head,
            req.max_response_bytes,
        ) {
            Ok(head) => Ok((target, key, Some(conn), head, deadline)),
            Err(HeadRetryable::RetryFresh) if conn.from_pool && is_idempotent => {
                conn.transport.close_gracefully();
                let mut fresh = dial_connection(&target, &addrs, &self.tls_config, deadline)?;
                let head = self
                    .roundtrip_head(
                        &mut fresh,
                        &wire_req,
                        deadline,
                        is_head,
                        req.max_response_bytes,
                    )
                    .map_err(HeadRetryable::into_error)?;
                Ok((target, key, Some(fresh), head, deadline))
            }
            Err(err) => {
                conn.transport.close_gracefully();
                Err(err.into_error())
            }
        }
    }

    fn roundtrip_head(
        &self,
        conn: &mut PooledConn,
        wire_req: &(bytes::Bytes, bytes::Bytes),
        deadline: Instant,
        is_head_method: bool,
        max_response_bytes: usize,
    ) -> Result<ParsedHead, HeadRetryable> {
        if let Err(err) = write_all_with_deadline(conn, wire_req, deadline) {
            return Err(match err {
                OutboundError::Network => HeadRetryable::RetryFresh,
                other => HeadRetryable::Fatal(other),
            });
        }
        match read_http_head(conn, deadline, is_head_method, max_response_bytes) {
            Ok(head) => Ok(head),
            Err(HeadReadErr::ZeroBytesEof) => Err(HeadRetryable::RetryFresh),
            Err(HeadReadErr::HeaderTooLarge) => Err(HeadRetryable::Fatal(OutboundError::TooLarge)),
            Err(HeadReadErr::Error(e)) => Err(HeadRetryable::Fatal(e)),
        }
    }
}

enum HeadRetryable {
    RetryFresh,
    Fatal(OutboundError),
}

impl HeadRetryable {
    fn into_error(self) -> OutboundError {
        match self {
            Self::RetryFresh => OutboundError::Network,
            Self::Fatal(e) => e,
        }
    }
}

fn is_retryable_method(method: &str) -> bool {
    method.eq_ignore_ascii_case("GET")
        || method.eq_ignore_ascii_case("HEAD")
        || method.eq_ignore_ascii_case("OPTIONS")
        || method.eq_ignore_ascii_case("PUT")
        || method.eq_ignore_ascii_case("DELETE")
}

impl Default for SystemOutboundHttpClient {
    fn default() -> Self {
        Self::new()
    }
}

impl OutboundHttpClient for SystemOutboundHttpClient {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let (_target, key, mut conn_opt, head, deadline) = self.send_and_read_head(req, false)?;
        let mut conn = conn_opt.take().expect("open connection");
        let is_head = req.method.eq_ignore_ascii_case("HEAD");
        match read_http_body(&mut conn, &head, is_head, req.max_response_bytes, deadline) {
            Ok((body, reusable)) => {
                if reusable {
                    self.pool.put(key, conn);
                } else {
                    conn.transport.close_gracefully();
                }
                Ok(OutboundResponse {
                    status: head.status,
                    headers: head.headers,
                    body,
                })
            }
            Err(err) => {
                conn.transport.close_gracefully();
                Err(err)
            }
        }
    }
}
