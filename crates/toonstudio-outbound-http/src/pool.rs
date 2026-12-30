//! pure-Rust TLS(`rustls` + `webpki-roots`) 설정 및 `(scheme, host, port)` Keep-Alive 연결 풀.

use super::ssrf::ParsedTarget;
use super::OutboundError;
use bytes::BytesMut;
use rustls::pki_types::{CertificateDer, ServerName};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::collections::{HashMap, VecDeque};
use std::io::{self, ErrorKind, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const POOL_IDLE_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_IDLE_PER_HOST: usize = 4;
const MAX_POOL_HOSTS: usize = 64;
const MAX_CONNECT_STEP_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Hash, PartialEq, Eq)]
pub(crate) struct PoolKey {
    pub is_https: bool,
    pub host: String,
    pub port: u16,
}

impl PoolKey {
    pub fn from_target(target: &ParsedTarget) -> Self {
        Self {
            is_https: target.is_https,
            host: target.host.clone(),
            port: target.port,
        }
    }
}

pub(crate) enum PooledTransport {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}

impl PooledTransport {
    pub fn tcp_stream(&self) -> &TcpStream {
        match self {
            Self::Plain(s) => s,
            Self::Tls(s) => &s.sock,
        }
    }

    pub fn set_timeouts(&self, timeout: Duration) {
        let clamped = Some(timeout.max(Duration::from_millis(1)));
        let sock = self.tcp_stream();
        let _ = sock.set_read_timeout(clamped);
        let _ = sock.set_write_timeout(clamped);
    }

    pub fn is_reusable(&mut self) -> bool {
        match self {
            Self::Plain(sock) => {
                if sock.set_nonblocking(true).is_err() {
                    return false;
                }
                let mut probe = [0u8; 1];
                let ok = matches!(sock.peek(&mut probe), Err(ref e) if e.kind() == ErrorKind::WouldBlock);
                let _ = sock.set_nonblocking(false);
                ok
            }
            Self::Tls(stream) => {
                if stream.sock.set_nonblocking(true).is_err() {
                    return false;
                }
                let mut probe = [0u8; 1];
                let ok = matches!(
                    stream.read(&mut probe),
                    Err(ref e) if e.kind() == ErrorKind::WouldBlock
                );
                let _ = stream.sock.set_nonblocking(false);
                ok
            }
        }
    }

    pub fn close_gracefully(mut self) {
        match &mut self {
            Self::Plain(sock) => {
                let _ = sock.shutdown(Shutdown::Both);
            }
            Self::Tls(stream) => {
                stream.conn.send_close_notify();
                let _ = stream.conn.write_tls(&mut stream.sock);
                let _ = stream.sock.shutdown(Shutdown::Both);
            }
        }
    }
}

impl Read for PooledTransport {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Plain(s) => s.read(buf),
            Self::Tls(s) => s.read(buf),
        }
    }
}

impl Write for PooledTransport {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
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
    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Plain(s) => s.flush(),
            Self::Tls(s) => s.flush(),
        }
    }
}

pub(crate) struct PooledConn {
    pub transport: PooledTransport,
    pub read_buf: BytesMut,
    pub from_pool: bool,
    pub last_used: Instant,
}

impl PooledConn {
    pub fn apply_deadline(&self, deadline: Instant) -> Result<(), OutboundError> {
        let now = Instant::now();
        if now >= deadline {
            return Err(OutboundError::Timeout);
        }
        self.transport
            .set_timeouts(deadline.saturating_duration_since(now));
        Ok(())
    }
}

pub(crate) struct ConnectionPool {
    buckets: Mutex<HashMap<PoolKey, VecDeque<PooledConn>>>,
    idle_timeout: Duration,
}

impl ConnectionPool {
    pub fn new() -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            idle_timeout: POOL_IDLE_TIMEOUT,
        }
    }

    #[cfg(test)]
    pub fn with_idle_timeout_for_test(idle_timeout: Duration) -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            idle_timeout,
        }
    }

    pub fn take(&self, key: &PoolKey) -> Option<PooledConn> {
        loop {
            let (candidate, stale) = {
                let mut guard = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
                let mut stale = Vec::new();
                let mut picked = None;
                if let Some(queue) = guard.get_mut(key) {
                    while let Some(conn) = queue.pop_back() {
                        if conn.last_used.elapsed() < self.idle_timeout && conn.read_buf.is_empty()
                        {
                            picked = Some(conn);
                            break;
                        }
                        stale.push(conn);
                    }
                    if queue.is_empty() {
                        guard.remove(key);
                    }
                }
                (picked, stale)
            };
            for conn in stale {
                conn.transport.close_gracefully();
            }
            let mut conn = candidate?;
            if conn.transport.is_reusable() {
                conn.from_pool = true;
                return Some(conn);
            }
            conn.transport.close_gracefully();
        }
    }

    pub fn put(&self, key: PoolKey, mut conn: PooledConn) {
        if !conn.read_buf.is_empty() {
            conn.transport.close_gracefully();
            return;
        }
        conn.last_used = Instant::now();
        let (evicted_bucket, expired) = {
            let mut guard = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
            let evicted_bucket = if !guard.contains_key(&key) && guard.len() >= MAX_POOL_HOSTS {
                guard
                    .keys()
                    .next()
                    .cloned()
                    .and_then(|victim_key| guard.remove(&victim_key))
            } else {
                None
            };
            let queue = guard.entry(key).or_default();
            let mut expired = Vec::new();
            while let Some(front) = queue.front() {
                if front.last_used.elapsed() >= self.idle_timeout {
                    if let Some(old) = queue.pop_front() {
                        expired.push(old);
                    }
                } else {
                    break;
                }
            }
            while queue.len() >= MAX_IDLE_PER_HOST {
                if let Some(old) = queue.pop_front() {
                    expired.push(old);
                }
            }
            queue.push_back(conn);
            (evicted_bucket, expired)
        };
        if let Some(mut victim_q) = evicted_bucket {
            while let Some(old) = victim_q.pop_front() {
                old.transport.close_gracefully();
            }
        }
        for old in expired {
            old.transport.close_gracefully();
        }
    }

    #[cfg(test)]
    pub fn idle_count(&self, key: &PoolKey) -> usize {
        let guard = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(key).map_or(0, VecDeque::len)
    }
}

#[allow(deprecated)]
fn ring_crypto_provider() -> rustls::crypto::CryptoProvider {
    rustls::crypto::ring::default_provider()
}

pub(crate) fn build_tls_client_config(
    extra_ca_ders: &[Vec<u8>],
) -> Result<Arc<ClientConfig>, OutboundError> {
    let mut roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    for der in extra_ca_ders {
        let cert = CertificateDer::from(der.clone());
        roots.add(cert).map_err(|_| OutboundError::Network)?;
    }
    let provider = Arc::new(ring_crypto_provider());
    let mut config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|_| OutboundError::Network)?
        .with_root_certificates(roots)
        .with_no_client_auth();
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(Arc::new(config))
}

pub(crate) fn dial_connection(
    target: &ParsedTarget,
    addrs: &[SocketAddr],
    tls_config: &Arc<ClientConfig>,
    deadline: Instant,
) -> Result<PooledConn, OutboundError> {
    let stream = connect_any_addr(addrs, deadline)?;
    let _ = stream.set_nodelay(true);
    let transport = if target.is_https {
        let server_name = ServerName::try_from(target.host.clone())
            .map_err(|_| OutboundError::InvalidUrl("invalid tls server name"))?;
        let mut conn = ClientConnection::new(Arc::clone(tls_config), server_name)
            .map_err(|_| OutboundError::Network)?;
        while conn.is_handshaking() {
            let now = Instant::now();
            if now >= deadline {
                return Err(OutboundError::Timeout);
            }
            let rem = deadline
                .saturating_duration_since(now)
                .max(Duration::from_millis(1));
            let _ = stream.set_read_timeout(Some(rem));
            let _ = stream.set_write_timeout(Some(rem));
            let mut sock_ref = &stream;
            if let Err(err) = conn.complete_io(&mut sock_ref) {
                return Err(map_io_err(err));
            }
        }
        PooledTransport::Tls(Box::new(StreamOwned::new(conn, stream)))
    } else {
        PooledTransport::Plain(stream)
    };
    let conn = PooledConn {
        transport,
        read_buf: BytesMut::with_capacity(8192),
        from_pool: false,
        last_used: Instant::now(),
    };
    conn.apply_deadline(deadline)?;
    Ok(conn)
}

fn connect_any_addr(addrs: &[SocketAddr], deadline: Instant) -> Result<TcpStream, OutboundError> {
    let mut saw_timeout = false;
    for addr in addrs {
        let now = Instant::now();
        if now >= deadline {
            return Err(OutboundError::Timeout);
        }
        let step_timeout = deadline
            .saturating_duration_since(now)
            .min(MAX_CONNECT_STEP_TIMEOUT)
            .max(Duration::from_millis(1));
        match TcpStream::connect_timeout(addr, step_timeout) {
            Ok(s) => return Ok(s),
            Err(e) => {
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) {
                    saw_timeout = true;
                }
            }
        }
    }
    Err(if saw_timeout {
        OutboundError::Timeout
    } else {
        OutboundError::Network
    })
}

pub(crate) fn map_io_err(err: io::Error) -> OutboundError {
    if matches!(err.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) {
        OutboundError::Timeout
    } else {
        OutboundError::Network
    }
}
