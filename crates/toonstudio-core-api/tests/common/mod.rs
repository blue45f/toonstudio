#![allow(dead_code)]
//! 실제 `127.0.0.1:0` Ephemeral TCP 소켓 기반 HTTP/1.1 + Keep-Alive + chunked/SSE 통합 테스트.

#![forbid(unsafe_code)]

use bytes::Bytes;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use toonstudio_core_api::config::{ApiRuntimeRole, ServerConfig};
use toonstudio_core_api::http_server::ServerHandle;
use toonstudio_core_api::CoreApiApp;

pub const TEST_SESSION_SECRET: &str = "toonstudio-integration-session-secret-0123456789abcdef";
pub const TEST_EDGE_SECRET: &str = "toonstudio-edge-origin-secret-0123456789abcdef-valid";

/// 단일 통합 테스트 바이너리에서 프로세스 환경 변수를 변경하는 테스트가 공유하는 직렬화 락.
pub fn lock_process_env() -> MutexGuard<'static, ()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}
const MAX_TEST_RESPONSE_BYTES: usize = 4 * 1024 * 1024;

pub struct RawHttpResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

impl RawHttpResponse {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .rev()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    pub fn json(&self) -> Value {
        assert!(
            self.body.len() <= MAX_TEST_RESPONSE_BYTES,
            "response body exceeded test JSON limit: {} bytes",
            self.body.len()
        );
        let mut deserializer = serde_json::Deserializer::from_slice(&self.body);
        let value = Value::deserialize(&mut deserializer).unwrap_or_else(|e| {
            panic!(
                "JSON parse failed ({e}): {}",
                String::from_utf8_lossy(&self.body)
            )
        });
        deserializer.end().unwrap_or_else(|e| {
            panic!(
                "JSON trailing bytes ({e}): {}",
                String::from_utf8_lossy(&self.body)
            )
        });
        value
    }

    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }

    pub fn session_cookie_pair(&self) -> Option<String> {
        for (k, v) in &self.headers {
            if k.eq_ignore_ascii_case("set-cookie") {
                if let Some(pair) = v.split(';').next() {
                    if pair.starts_with("toonstudio-auth-session=") && !pair.ends_with('=') {
                        return Some(pair.to_string());
                    }
                }
            }
        }
        None
    }
}

pub struct KeepAliveClient {
    addr: SocketAddr,
    reader: BufReader<TcpStream>,
    writer: TcpStream,
}

impl KeepAliveClient {
    pub fn connect(addr: SocketAddr) -> Self {
        assert!(
            addr.ip().is_loopback(),
            "ephemeral test client must connect to loopback only: {addr}"
        );
        let writer = TcpStream::connect(addr).expect("connect to ephemeral server");
        let _ = writer.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = writer.set_write_timeout(Some(Duration::from_secs(10)));
        let reader = BufReader::new(writer.try_clone().expect("clone tcp stream"));
        Self {
            addr,
            reader,
            writer,
        }
    }

    pub fn send(
        &mut self,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &[u8],
    ) -> RawHttpResponse {
        let mut raw = format!("{method} {path} HTTP/1.1\r\nHost: {}\r\n", self.addr);
        let mut has_ct = false;
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("content-type") {
                has_ct = true;
            }
            raw.push_str(&format!("{k}: {v}\r\n"));
        }
        if !body.is_empty() && !has_ct {
            raw.push_str("Content-Type: application/json\r\n");
        }
        if !body.is_empty() || matches!(method, "POST" | "PUT" | "PATCH") {
            raw.push_str(&format!("Content-Length: {}\r\n", body.len()));
        }
        raw.push_str("\r\n");
        self.writer
            .write_all(raw.as_bytes())
            .expect("write request head");
        if !body.is_empty() {
            self.writer.write_all(body).expect("write request body");
        }
        self.writer.flush().expect("flush request");
        read_http_response(&mut self.reader, method.eq_ignore_ascii_case("HEAD"))
    }
}

pub fn read_http_response(reader: &mut BufReader<TcpStream>, is_head: bool) -> RawHttpResponse {
    let mut status_line = String::new();
    reader
        .read_line(&mut status_line)
        .expect("read status line");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or_else(|| panic!("invalid status line: {status_line:?}"));
    let mut headers = Vec::new();
    let mut content_length: Option<usize> = None;
    let mut chunked = false;
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).expect("read header line");
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_string();
            let val = v.trim().to_string();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = val.parse().ok();
            } else if key.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                chunked = true;
            }
            headers.push((key, val));
        }
    }
    let body = if is_head || status == 204 {
        Bytes::new()
    } else if chunked {
        Bytes::from(read_chunked_response_body(reader))
    } else if let Some(len) = content_length {
        assert!(
            len <= MAX_TEST_RESPONSE_BYTES,
            "response Content-Length exceeded limit: {len}"
        );
        let mut buf = vec![0u8; len];
        reader.read_exact(&mut buf).expect("read exact body");
        Bytes::from(buf)
    } else {
        let mut buf = Vec::new();
        let mut limited = reader.by_ref().take((MAX_TEST_RESPONSE_BYTES + 1) as u64);
        let _ = limited.read_to_end(&mut buf);
        assert!(
            buf.len() <= MAX_TEST_RESPONSE_BYTES,
            "unbounded response body exceeded limit"
        );
        Bytes::from(buf)
    };
    RawHttpResponse {
        status,
        headers,
        body,
    }
}

fn read_chunked_response_body(reader: &mut BufReader<TcpStream>) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).expect("read chunk size");
        let hex = line.trim().split(';').next().unwrap_or("");
        let size = usize::from_str_radix(hex, 16)
            .unwrap_or_else(|e| panic!("invalid chunk hex {hex:?}: {e}"));
        if size == 0 {
            let mut trailer = String::new();
            let _ = reader.read_line(&mut trailer);
            break;
        }
        let start = out.len();
        let next_len = start.saturating_add(size);
        assert!(
            next_len <= MAX_TEST_RESPONSE_BYTES,
            "chunked response exceeded limit: {next_len}"
        );
        out.resize(next_len, 0);
        reader
            .read_exact(&mut out[start..])
            .expect("read chunk payload");
        let mut crlf = [0u8; 2];
        reader.read_exact(&mut crlf).expect("read chunk crlf");
    }
    out
}

pub fn base_config() -> ServerConfig {
    let mut cors = BTreeSet::new();
    cors.insert("https://www.toonstudio.cloud".to_string());
    cors.insert("https://toonstudio.cloud".to_string());
    cors.insert("http://localhost:5173".to_string());
    ServerConfig {
        furniture_storage: None,
        incidents: Default::default(),
        supporter: Default::default(),
        commerce_payment:
            toonstudio_core_api::routes::commerce_payment_provider::Settings::from_env(|key| {
                (key == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())
            }),
        host: "127.0.0.1".into(),
        port: 0,
        node_env: "development".into(),
        edge_origin_secret: None,
        auth_session_secret: TEST_SESSION_SECRET.into(),
        session_crypto: toonstudio_core_api::aes_gcm::DerivedSessionCrypto::from_secret(
            TEST_SESSION_SECRET,
        ),
        rate_limit_env: toonstudio_core_api::config::RateLimitEnvConfig::default(),
        has_database_url: false,
        runtime_role: ApiRuntimeRole::Full,
        runtime_mode: toonstudio_core_api::config::CoreRuntimeMode::Mixed,
        rust_pg17_domains: BTreeSet::new(),
        cors_allowed_origins: cors,
        legacy_api_upstream_url: None,
        traffic_analytics_hash_secret: Some("traffic-salt-1234567890".into()),
        canonical_host: "www.toonstudio.cloud".into(),
        catalog_file: None,
        worker_threads: 4,
        allow_local_auto_verify_signup: true,
        native_realtime_enabled: false,
        studio_live_cluster_adapter:
            toonstudio_core_api::config::StudioLiveClusterAdapterConfig::Memory,
        studio_live_multi_instance: false,
        studio_live_voice_enabled: false,
        studio_raster_asset_admission: None,
        pg_read_settings: None,
        pg_rw_settings: None,
        pg_write_settings: None,
    }
}

pub fn spawn_server(config: ServerConfig) -> (Arc<CoreApiApp>, ServerHandle) {
    let app = Arc::new(CoreApiApp::new(config));
    let handle = app.spawn_ephemeral().expect("spawn ephemeral http server");
    (app, handle)
}

pub fn signup_and_login(client: &mut KeepAliveClient, email: &str) -> (String, String) {
    let pass = "toonstudio-passphrase-12345";
    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let signup_body = json!({ "email": email, "password": pass, "name": "테스터" }).to_string();
    let s_res = client.send("POST", "/api/auth/signup", &hdrs, signup_body.as_bytes());
    assert_eq!(s_res.status, 201, "signup failed: {}", s_res.text());

    let login_body = json!({ "email": email, "password": pass }).to_string();
    let l_res = client.send("POST", "/api/auth/login", &hdrs, login_body.as_bytes());
    assert_eq!(l_res.status, 200, "login failed: {}", l_res.text());
    let cookie = l_res.session_cookie_pair().expect("session cookie");
    let uid = l_res.json()["user"]["id"]
        .as_str()
        .expect("user id")
        .to_string();
    (cookie, uid)
}
