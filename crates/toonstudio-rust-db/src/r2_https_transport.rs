#![forbid(unsafe_code)]
//! 순수 `rustls` + AWS SigV4 기반 Cloudflare R2 HTTPS 객체 전송기 (`r2-tls` 피처 전용).

use crate::checksum_crypto::{crc32_ieee, sha256_hex, sign_r2_sigv4_headers, SigV4Request};
use crate::storage_traits::{SnapshotObjectMeta, SnapshotTransport, ToonDbError};
use crate::txn_clock::{current_wall_epoch_ms, format_utc_iso8601_ms};
use crate::wal_shipper::{ArchivePutMode, ArchivePutResult, WalArchiveTransport};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::time::Duration;
use url::Url;

const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MAX_HTTP_HEAD_BYTES: usize = 64 * 1024;
const MAX_OBJECT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct R2HttpsConfig {
    pub endpoint_url: String,
    pub bucket: String,
    pub region: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub timeout_ms: u64,
}

impl R2HttpsConfig {
    pub fn new(
        endpoint_url: impl Into<String>,
        bucket: impl Into<String>,
        access_key_id: impl Into<String>,
        secret_access_key: impl Into<String>,
    ) -> Self {
        Self {
            endpoint_url: endpoint_url.into(),
            bucket: bucket.into(),
            region: "auto".into(),
            access_key_id: access_key_id.into(),
            secret_access_key: secret_access_key.into(),
            timeout_ms: DEFAULT_TIMEOUT_MS,
        }
    }
}

pub struct R2HttpsTransport {
    config: R2HttpsConfig,
    host: String,
    port: u16,
    tls_config: Arc<ClientConfig>,
}

impl R2HttpsTransport {
    pub fn new(config: R2HttpsConfig) -> Result<Self, ToonDbError> {
        let parsed = Url::parse(config.endpoint_url.trim())
            .map_err(|e| ToonDbError::ConstraintViolation(format!("R2 URL 오류: {e}")))?;
        if parsed.scheme() != "https" {
            return Err(ToonDbError::ConstraintViolation(
                "R2 엔드포인트는 https 스킴만 허용합니다".into(),
            ));
        }
        let host = parsed
            .host_str()
            .ok_or_else(|| ToonDbError::ConstraintViolation("R2 호스트가 비어 있습니다".into()))?
            .to_string();
        let port = parsed.port_or_known_default().unwrap_or(443);

        let mut roots = RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let tls_config = ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| ToonDbError::Io(format!("TLS 프로토콜 초기화 실패: {e}")))?
            .with_root_certificates(roots)
            .with_no_client_auth();

        Ok(Self {
            config,
            host,
            port,
            tls_config: Arc::new(tls_config),
        })
    }

    fn host_header(&self) -> String {
        if self.port == 443 {
            self.host.clone()
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    fn execute_signed(
        &self,
        method: &str,
        canonical_uri: &str,
        canonical_query: &str,
        extra_headers: &[(&str, &str)],
        body: &[u8],
    ) -> Result<HttpResp, ToonDbError> {
        let amz_date = format_sigv4_amz_date(current_wall_epoch_ms());
        let payload_sha = sha256_hex(body);
        let host_hdr = self.host_header();
        let bundle = sign_r2_sigv4_headers(
            &SigV4Request {
                method,
                host: &host_hdr,
                canonical_uri,
                canonical_query,
                region: &self.config.region,
                service: "s3",
                amz_date: &amz_date,
                payload_sha256_hex: &payload_sha,
                access_key_id: &self.config.access_key_id,
                secret_access_key: &self.config.secret_access_key,
            },
            extra_headers,
        )?;

        let server_name = ServerName::try_from(self.host.clone()).map_err(|e| {
            ToonDbError::ConstraintViolation(format!("유효하지 않은 TLS 서버명: {e}"))
        })?;
        let addr = format!("{}:{}", self.host, self.port)
            .to_socket_addrs()
            .map_err(|e| ToonDbError::Io(format!("R2 DNS 조회 실패: {e}")))?
            .next()
            .ok_or_else(|| ToonDbError::Io("R2 엔드포인트 주소를 해석하지 못했습니다".into()))?;

        let timeout = Duration::from_millis(self.config.timeout_ms.max(1_000));
        let tcp = TcpStream::connect_timeout(&addr, timeout)?;
        tcp.set_read_timeout(Some(timeout))?;
        tcp.set_write_timeout(Some(timeout))?;

        let conn = ClientConnection::new(Arc::clone(&self.tls_config), server_name)
            .map_err(|e| ToonDbError::Io(format!("R2 TLS 연결 실패: {e}")))?;
        let mut tls = StreamOwned::new(conn, tcp);

        let target = if canonical_query.is_empty() {
            canonical_uri.to_string()
        } else {
            format!("{canonical_uri}?{canonical_query}")
        };
        let mut wire = Vec::with_capacity(512 + body.len());
        wire.extend_from_slice(format!("{method} {target} HTTP/1.1\r\n").as_bytes());
        for (name, val) in &bundle.headers {
            wire.extend_from_slice(format!("{name}: {val}\r\n").as_bytes());
        }
        wire.extend_from_slice(
            format!(
                "content-length: {}\r\nconnection: close\r\n\r\n",
                body.len()
            )
            .as_bytes(),
        );
        wire.extend_from_slice(body);

        tls.write_all(&wire)?;
        tls.flush()?;

        read_http_response(&mut tls, method == "HEAD")
    }

    fn object_uri(&self, key: &str) -> String {
        let clean_bucket = self.config.bucket.trim_matches('/');
        let clean_key = key.trim_start_matches('/');
        format!("/{clean_bucket}/{}", encode_s3_uri_path(clean_key))
    }

    fn bucket_uri(&self) -> String {
        format!("/{}", self.config.bucket.trim_matches('/'))
    }
}

impl WalArchiveTransport for R2HttpsTransport {
    fn put_object(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
    ) -> Result<ArchivePutResult, ToonDbError> {
        let uri = self.object_uri(key);
        let len_s = data.len().to_string();
        let mut extras: Vec<(&str, &str)> = vec![
            ("content-type", "application/octet-stream"),
            ("content-length", &len_s),
        ];
        let etag_val;
        match &mode {
            ArchivePutMode::Unconditional => {}
            ArchivePutMode::IfNoneMatchStar => extras.push(("if-none-match", "*")),
            ArchivePutMode::IfMatch(etag) => {
                etag_val = etag.clone();
                extras.push(("if-match", &etag_val));
            }
        }
        let resp = self.execute_signed("PUT", &uri, "", &extras, data)?;
        if resp.status == 412 {
            return Err(ToonDbError::TransactionConflict(format!(
                "R2 CAS 충돌(412): {key}"
            )));
        }
        if !(200..300).contains(&resp.status) {
            return Err(ToonDbError::Io(format!(
                "R2 PUT 실패(HTTP {}): {key}",
                resp.status
            )));
        }
        let sha_hex = sha256_hex(data);
        let etag = resp
            .headers
            .get("etag")
            .cloned()
            .unwrap_or_else(|| format!("\"{}\"", &sha_hex[..32]));
        Ok(ArchivePutResult {
            etag,
            sha256_hex: sha_hex,
            byte_len: data.len() as u64,
        })
    }

    fn get_object_with_etag(&self, key: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError> {
        let uri = self.object_uri(key);
        let resp = self.execute_signed("GET", &uri, "", &[], &[])?;
        if resp.status == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&resp.status) {
            return Err(ToonDbError::Io(format!(
                "R2 GET 실패(HTTP {}): {key}",
                resp.status
            )));
        }
        let etag = resp
            .headers
            .get("etag")
            .cloned()
            .unwrap_or_else(|| format!("\"{}\"", &sha256_hex(&resp.body)[..32]));
        Ok(Some((resp.body, etag)))
    }

    fn head_object_etag(&self, key: &str) -> Result<Option<String>, ToonDbError> {
        let uri = self.object_uri(key);
        let resp = self.execute_signed("HEAD", &uri, "", &[], &[])?;
        if resp.status == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&resp.status) {
            return Err(ToonDbError::Io(format!(
                "R2 HEAD 실패(HTTP {}): {key}",
                resp.status
            )));
        }
        Ok(Some(resp.headers.get("etag").cloned().unwrap_or_default()))
    }

    fn list_objects(&self, prefix: &str) -> Result<Vec<String>, ToonDbError> {
        let mut keys = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let mut params = Vec::new();
            if let Some(ref cont) = token {
                params.push(("continuation-token", cont.as_str()));
            }
            params.push(("list-type", "2"));
            params.push(("prefix", prefix));
            params.sort_by(|a, b| a.0.cmp(b.0));
            let query = params
                .iter()
                .map(|(k, v)| format!("{}={}", encode_s3_component(k), encode_s3_component(v)))
                .collect::<Vec<_>>()
                .join("&");

            let resp = self.execute_signed("GET", &self.bucket_uri(), &query, &[], &[])?;
            if !(200..300).contains(&resp.status) {
                return Err(ToonDbError::Io(format!(
                    "R2 ListObjectsV2 실패(HTTP {})",
                    resp.status
                )));
            }
            let xml = String::from_utf8_lossy(&resp.body);
            keys.extend(extract_xml_tags(&xml, "Key"));
            let truncated = extract_xml_tags(&xml, "IsTruncated")
                .into_iter()
                .next()
                .is_some_and(|v| v == "true");
            token = if truncated {
                extract_xml_tags(&xml, "NextContinuationToken")
                    .into_iter()
                    .next()
            } else {
                None
            };
            if token.is_none() {
                break;
            }
        }
        Ok(keys)
    }
}

impl SnapshotTransport for R2HttpsTransport {
    fn put_snapshot(
        &mut self,
        key: &str,
        data: &[u8],
        sha256_hex_expected: &str,
        crc32: u32,
        created_at_ms: u64,
    ) -> Result<SnapshotObjectMeta, ToonDbError> {
        let actual_crc = crc32_ieee(data);
        if actual_crc != crc32 {
            return Err(ToonDbError::ChecksumMismatch {
                expected: crc32,
                actual: actual_crc,
            });
        }
        let res = self.put_object(key, data, ArchivePutMode::Unconditional)?;
        if res.sha256_hex != sha256_hex_expected {
            return Err(ToonDbError::Corrupted {
                context: "스냅샷 SHA-256 검증 불일치".into(),
            });
        }
        Ok(SnapshotObjectMeta {
            key: key.to_string(),
            byte_len: res.byte_len as usize,
            sha256_hex: res.sha256_hex,
            crc32,
            created_at_ms,
        })
    }

    fn get_snapshot(&self, key: &str) -> Result<Option<Vec<u8>>, ToonDbError> {
        Ok(self.get_object_with_etag(key)?.map(|(b, _)| b))
    }

    fn head_snapshot(&self, key: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError> {
        let uri = self.object_uri(key);
        let resp = self.execute_signed("HEAD", &uri, "", &[], &[])?;
        if resp.status == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&resp.status) {
            return Err(ToonDbError::Io(format!(
                "R2 snapshot HEAD 실패(HTTP {})",
                resp.status
            )));
        }
        let byte_len = resp
            .headers
            .get("content-length")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        let etag = resp
            .headers
            .get("etag")
            .map(|s| s.trim_matches('"').to_string())
            .unwrap_or_default();
        Ok(Some(SnapshotObjectMeta {
            key: key.to_string(),
            byte_len: byte_len as usize,
            sha256_hex: etag,
            crc32: 0,
            created_at_ms: 0,
        }))
    }

    fn list_snapshots(&self, prefix: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError> {
        let keys = self.list_objects(prefix)?;
        Ok(keys
            .into_iter()
            .map(|key| SnapshotObjectMeta {
                key,
                byte_len: 0,
                sha256_hex: String::new(),
                crc32: 0,
                created_at_ms: 0,
            })
            .collect())
    }
}

struct HttpResp {
    status: u16,
    headers: BTreeMap<String, String>,
    body: Vec<u8>,
}

fn read_http_response(reader: &mut dyn Read, is_head: bool) -> Result<HttpResp, ToonDbError> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let head_end;
    loop {
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            return Err(ToonDbError::Io(
                "R2 HTTP 응답 헤더가 조기 종료되었습니다".into(),
            ));
        }
        raw.extend_from_slice(&chunk[..n]);
        if raw.len() > MAX_HTTP_HEAD_BYTES {
            return Err(ToonDbError::Io("R2 HTTP 응답 헤더가 너무 큽니다".into()));
        }
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            head_end = pos + 4;
            break;
        }
    }
    let head_str = std::str::from_utf8(&raw[..head_end])
        .map_err(|_| ToonDbError::Io("R2 HTTP 응답 헤더가 유효한 UTF-8이 아닙니다".into()))?;
    let mut lines = head_str.split("\r\n");
    let status_line = lines.next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| ToonDbError::Io(format!("잘못된 R2 상태 줄: {status_line}")))?;

    let mut headers = BTreeMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    if is_head || status == 204 || status == 304 {
        return Ok(HttpResp {
            status,
            headers,
            body: Vec::new(),
        });
    }
    let mut rest = raw[head_end..].to_vec();
    while rest.len() < MAX_OBJECT_BYTES {
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        rest.extend_from_slice(&chunk[..n]);
    }
    let is_chunked = headers
        .get("transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"));
    let body = if is_chunked {
        decode_chunked_body(&rest)?
    } else if let Some(cl) = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
    {
        if rest.len() < cl {
            return Err(ToonDbError::Io(
                "R2 HTTP 본문이 Content-Length보다 짧습니다".into(),
            ));
        }
        rest.truncate(cl);
        rest
    } else {
        rest
    };
    Ok(HttpResp {
        status,
        headers,
        body,
    })
}

pub fn decode_chunked_body(raw: &[u8]) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    loop {
        let Some(rel_end) = raw[pos..].windows(2).position(|w| w == b"\r\n") else {
            return Err(ToonDbError::Io("chunked 응답 크기 줄 누락".into()));
        };
        let line = std::str::from_utf8(&raw[pos..pos + rel_end])
            .map_err(|_| ToonDbError::Io("chunked 크기 UTF-8 오류".into()))?;
        let hex_part = line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(hex_part, 16)
            .map_err(|_| ToonDbError::Io(format!("chunked 크기 파싱 실패: {hex_part}")))?;
        pos += rel_end + 2;
        if size == 0 {
            break;
        }
        if pos + size + 2 > raw.len() {
            return Err(ToonDbError::Io("chunked 본문이 잘렸습니다".into()));
        }
        out.extend_from_slice(&raw[pos..pos + size]);
        pos += size + 2;
    }
    Ok(out)
}

pub fn extract_xml_tags(xml: &str, tag: &str) -> Vec<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let mut out = Vec::new();
    let mut cursor = 0usize;
    while let Some(s) = xml[cursor..].find(&open) {
        let start = cursor + s + open.len();
        let Some(e) = xml[start..].find(&close) else {
            break;
        };
        out.push(xml[start..start + e].trim().to_string());
        cursor = start + e + close.len();
    }
    out
}

pub fn format_sigv4_amz_date(epoch_ms: u64) -> String {
    let iso = format_utc_iso8601_ms(epoch_ms);
    let bytes = iso.as_bytes();
    if bytes.len() >= 19 {
        let y = &iso[0..4];
        let mo = &iso[5..7];
        let d = &iso[8..10];
        let h = &iso[11..13];
        let mi = &iso[14..16];
        let s = &iso[17..19];
        format!("{y}{mo}{d}T{h}{mi}{s}Z")
    } else {
        "19700101T000000Z".into()
    }
}

fn encode_s3_uri_path(raw: &str) -> String {
    raw.split('/')
        .map(encode_s3_component)
        .collect::<Vec<_>>()
        .join("/")
}

fn encode_s3_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write as _;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}
