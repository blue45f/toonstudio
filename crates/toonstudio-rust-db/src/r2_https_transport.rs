#![forbid(unsafe_code)]
//! 순수 `rustls` + AWS SigV4 기반 Cloudflare R2 HTTPS 객체 전송기 (`r2-tls` 피처 전용).

use crate::checksum_crypto::{
    bytes_to_hex, crc32_ieee, sha256_hex, sign_r2_sigv4_headers, Sha256, SigV4Request,
};
use crate::object_snapshot_sync::{SNAPSHOT_HEADER_SIZE, SNAPSHOT_MAGIC, SNAPSHOT_TRAILER_SIZE};
use crate::r2_http_parse::{
    assemble_http_head, encode_s3_component, encode_s3_uri_path, read_http_response, HttpResp,
};
pub use crate::r2_http_parse::{decode_chunked_body, extract_xml_tags, format_sigv4_amz_date};
#[cfg(test)]
use crate::r2_http_parse::read_http_response_with_limit;
use crate::storage_traits::{SnapshotObjectMeta, SnapshotTransport, ToonDbError};
use crate::txn_clock::current_wall_epoch_ms;
use crate::wal_shipper::{ArchivePutMode, ArchivePutResult, WalArchiveTransport};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::time::Duration;
use url::Url;

const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const EMPTY_SHA256_HEX: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

#[derive(Clone)]
pub struct R2HttpsConfig {
    pub endpoint_url: String,
    pub bucket: String,
    pub region: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub timeout_ms: u64,
}

impl std::fmt::Debug for R2HttpsConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("R2HttpsConfig")
            .field("endpoint_url", &self.endpoint_url)
            .field("bucket", &self.bucket)
            .field("region", &self.region)
            .field("access_key_id", &"[REDACTED]")
            .field("secret_access_key", &"[REDACTED]")
            .field("timeout_ms", &self.timeout_ms)
            .finish()
    }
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

    #[allow(clippy::too_many_arguments)]
    fn build_signed_request_head(
        &self,
        method: &str,
        canonical_uri: &str,
        canonical_query: &str,
        extra_headers: &[(&str, &str)],
        body_len: usize,
        payload_sha256_hex: &str,
        amz_date: &str,
    ) -> Result<Vec<u8>, ToonDbError> {
        let host_hdr = self.host_header();
        let bundle = sign_r2_sigv4_headers(
            &SigV4Request {
                method,
                host: &host_hdr,
                canonical_uri,
                canonical_query,
                region: &self.config.region,
                service: "s3",
                amz_date,
                payload_sha256_hex,
                access_key_id: &self.config.access_key_id,
                secret_access_key: &self.config.secret_access_key,
            },
            extra_headers,
        )?;
        Ok(assemble_http_head(
            method,
            canonical_uri,
            canonical_query,
            &bundle.headers,
            body_len,
        ))
    }

    #[cfg(test)]
    fn build_signed_request_wire(
        &self,
        method: &str,
        canonical_uri: &str,
        canonical_query: &str,
        extra_headers: &[(&str, &str)],
        body: &[u8],
        amz_date: &str,
    ) -> Result<Vec<u8>, ToonDbError> {
        let payload_sha = if body.is_empty() {
            EMPTY_SHA256_HEX.to_string()
        } else {
            sha256_hex(body)
        };
        let mut head = self.build_signed_request_head(
            method,
            canonical_uri,
            canonical_query,
            extra_headers,
            body.len(),
            &payload_sha,
            amz_date,
        )?;
        head.extend_from_slice(body);
        Ok(head)
    }

    fn execute_signed(
        &self,
        method: &str,
        canonical_uri: &str,
        canonical_query: &str,
        extra_headers: &[(&str, &str)],
        body: &[u8],
    ) -> Result<HttpResp, ToonDbError> {
        Ok(self
            .execute_signed_with_sha(method, canonical_uri, canonical_query, extra_headers, body, None)?
            .0)
    }

    fn execute_signed_with_sha(
        &self,
        method: &str,
        canonical_uri: &str,
        canonical_query: &str,
        extra_headers: &[(&str, &str)],
        body: &[u8],
        precomputed_sha: Option<&str>,
    ) -> Result<(HttpResp, String), ToonDbError> {
        let payload_sha = match precomputed_sha {
            Some(sha) => sha.to_string(),
            None if body.is_empty() => EMPTY_SHA256_HEX.to_string(),
            None => sha256_hex(body),
        };
        let amz_date = format_sigv4_amz_date(current_wall_epoch_ms());
        let head = self.build_signed_request_head(
            method,
            canonical_uri,
            canonical_query,
            extra_headers,
            body.len(),
            &payload_sha,
            &amz_date,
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
        tls.write_all(&head)?;
        if !body.is_empty() {
            tls.write_all(body)?;
        }
        tls.flush()?;
        let resp = read_http_response(&mut tls, method == "HEAD")?;
        Ok((resp, payload_sha))
    }

    fn put_object_with_sha(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
        precomputed_sha: Option<&str>,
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
        let (resp, sha_hex) =
            self.execute_signed_with_sha("PUT", &uri, "", &extras, data, precomputed_sha)?;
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
        self.put_object_with_sha(key, data, mode, None)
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
        let (verified_sha, full_archive_sha) =
            validate_snapshot_archive_and_hash_full(data, sha256_hex_expected, crc32)?;
        let res =
            self.put_object_with_sha(key, data, ArchivePutMode::Unconditional, Some(&full_archive_sha))?;
        Ok(SnapshotObjectMeta {
            key: key.to_string(),
            byte_len: res.byte_len as usize,
            sha256_hex: verified_sha,
            crc32,
            created_at_ms,
        })
    }

    fn get_snapshot(&self, key: &str) -> Result<Option<Vec<u8>>, ToonDbError> {
        Ok(self.get_object_with_etag(key)?.map(|(b, _)| b))
    }

    fn head_snapshot(&self, key: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError> {
        let resp = self.execute_signed("HEAD", &self.object_uri(key), "", &[], &[])?;
        if resp.status == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&resp.status) {
            return Err(ToonDbError::Io(format!("R2 snapshot HEAD 실패(HTTP {})", resp.status)));
        }
        let byte_len = resp.headers.get("content-length").and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let etag = resp.headers.get("etag").map(|s| s.trim_matches('"').to_string()).unwrap_or_default();
        Ok(Some(SnapshotObjectMeta {
            key: key.to_string(),
            byte_len: byte_len as usize,
            sha256_hex: etag,
            crc32: 0,
            created_at_ms: 0,
        }))
    }

    fn list_snapshots(&self, prefix: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError> {
        Ok(self.list_objects(prefix)?.into_iter().map(|key| SnapshotObjectMeta {
            key, byte_len: 0, sha256_hex: String::new(), crc32: 0, created_at_ms: 0,
        }).collect())
    }
}

pub fn validate_snapshot_archive_bytes(
    data: &[u8],
    sha256_hex_expected: &str,
    crc32: u32,
) -> Result<String, ToonDbError> {
    Ok(validate_snapshot_archive_and_hash_full(data, sha256_hex_expected, crc32)?.0)
}

/// 단일 패스 SHA-256으로 페이로드 다이제스트 검증과 전체 아카이브 다이제스트 계산을 함께 수행한다.
pub fn validate_snapshot_archive_and_hash_full(
    data: &[u8],
    sha256_hex_expected: &str,
    crc32: u32,
) -> Result<(String, String), ToonDbError> {
    if data.len() < SNAPSHOT_HEADER_SIZE + SNAPSHOT_TRAILER_SIZE {
        return Err(ToonDbError::SnapshotIntegrity("스냅샷 아카이브 길이가 최소 헤더/트레일러보다 짧습니다".into()));
    }
    if &data[0..8] != SNAPSHOT_MAGIC {
        return Err(ToonDbError::SnapshotIntegrity("유효하지 않은 스냅샷 매직".into()));
    }
    let body_end = data.len() - SNAPSHOT_TRAILER_SIZE;
    let actual_crc = crc32_ieee(&data[SNAPSHOT_HEADER_SIZE..body_end]);
    if actual_crc != crc32 {
        return Err(ToonDbError::ChecksumMismatch { expected: crc32, actual: actual_crc });
    }
    let mut hasher = Sha256::new();
    hasher.update(&data[..body_end]);
    let actual_sha = bytes_to_hex(&hasher.clone().finalize());
    if actual_sha != sha256_hex_expected {
        return Err(ToonDbError::Corrupted { context: "스냅샷 SHA-256 검증 불일치".into() });
    }
    if bytes_to_hex(&data[body_end..]) != actual_sha {
        return Err(ToonDbError::SnapshotIntegrity("스냅샷 트레일러 SHA-256 다이제스트 불일치".into()));
    }
    hasher.update(&data[body_end..]);
    let full_archive_sha = bytes_to_hex(&hasher.finalize());
    Ok((actual_sha, full_archive_sha))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::object_snapshot_sync::encode_snapshot_archive;
    use crate::pager_buffer::DbFileHeader;
    use crate::storage_traits::PAGE_SIZE;

    fn sample_transport() -> R2HttpsTransport {
        R2HttpsTransport::new(R2HttpsConfig::new(
            "https://acct.r2.cloudflarestorage.com", "toonstudio-bucket", "AKIAEXAMPLE", "secret-key",
        )).expect("build transport")
    }

    fn header_values(wire: &[u8], name: &str) -> Vec<String> {
        let head_end = wire.windows(4).position(|w| w == b"\r\n\r\n").expect("head end");
        std::str::from_utf8(&wire[..head_end]).expect("utf8 head").split("\r\n").skip(1)
            .filter_map(|line| line.split_once(':'))
            .filter(|(k, _)| k.trim().eq_ignore_ascii_case(name))
            .map(|(_, v)| v.trim().to_string())
            .collect()
    }

    #[test]
    fn put_snapshot_validates_encoded_snapshot_archive_framing() {
        let page0 = DbFileHeader::default().encode_page();
        let mut page1 = [0u8; PAGE_SIZE];
        page1[0..6].copy_from_slice(b"STUDIO");
        let (archive, sha_hex, payload_crc) = encode_snapshot_archive(
            &[page0, page1], 42, 1_765_000_000_000, r#"{"engine":"toonstudio-rust-db"}"#,
        ).expect("encode snapshot");

        assert_eq!(validate_snapshot_archive_bytes(&archive, &sha_hex, payload_crc).unwrap(), sha_hex);
        let mut transport = sample_transport();
        assert!(matches!(
            transport.put_snapshot("k", &archive, &sha_hex, payload_crc ^ 1, 1),
            Err(ToonDbError::ChecksumMismatch { .. })
        ));
        assert!(matches!(
            transport.put_snapshot("k", &archive, "0000", payload_crc, 1),
            Err(ToonDbError::Corrupted { .. })
        ));
        let mut tampered = archive.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0xFF;
        assert!(matches!(
            validate_snapshot_archive_bytes(&tampered, &sha_hex, payload_crc),
            Err(ToonDbError::SnapshotIntegrity(_))
        ));
    }

    #[test]
    fn signed_http_request_emits_single_content_length_header() {
        let transport = sample_transport();
        let body = b"segment-bytes";
        let len_s = body.len().to_string();
        let put_wire = transport.build_signed_request_wire(
            "PUT", "/toonstudio-bucket/segments/seg.tswseg", "",
            &[("content-type", "application/octet-stream"), ("Content-Length", &len_s)],
            body, "20261220T000000Z",
        ).expect("build PUT wire");
        assert_eq!(header_values(&put_wire, "content-length"), vec!["13"]);
        assert_eq!(header_values(&put_wire, "connection"), vec!["close"]);
        assert!(put_wire.ends_with(body));

        let get_wire = transport.build_signed_request_wire(
            "GET", "/toonstudio-bucket/manifest.json", "", &[], &[], "20261220T000000Z",
        ).expect("build GET wire");
        assert_eq!(header_values(&get_wire, "content-length"), vec!["0"]);
        assert_eq!(header_values(&get_wire, "connection"), vec!["close"]);
    }

    #[test]
    fn config_debug_redacts_credentials_and_xml_unescapes_entities() {
        let cfg = R2HttpsConfig::new(
            "https://acct.r2.cloudflarestorage.com",
            "toonstudio-bucket",
            "AKIA_DO_NOT_LOG",
            "SECRET_DO_NOT_LOG",
        );
        let dbg = format!("{cfg:?}");
        assert!(dbg.contains("[REDACTED]"));
        assert!(!dbg.contains("AKIA_DO_NOT_LOG"));
        assert!(!dbg.contains("SECRET_DO_NOT_LOG"));

        let xml = "<ListBucketResult><Contents><Key>dir/a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;&amp;lt;f</Key></Contents></ListBucketResult>";
        assert_eq!(extract_xml_tags(xml, "Key"), vec!["dir/a&b<c>\"d\"'e'&lt;f"]);
    }

    #[test]
    fn http_response_without_content_length_rejects_oversized_body_instead_of_truncating() {
        let ok_raw = b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n12345678";
        let mut cur_ok = std::io::Cursor::new(&ok_raw[..]);
        let ok = read_http_response_with_limit(&mut cur_ok, false, 8).expect("exact limit ok");
        assert_eq!(ok.body, b"12345678");

        let over_raw = b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n123456789";
        let mut cur_over = std::io::Cursor::new(&over_raw[..]);
        let err = read_http_response_with_limit(&mut cur_over, false, 8).err().expect("must reject overflow");
        assert!(matches!(err, ToonDbError::Io(_)));
    }

    #[test]
    fn single_pass_snapshot_sha_and_exact_content_length_read_match_reference() {
        let page0 = DbFileHeader::default().encode_page();
        let (archive, sha_hex, crc) =
            encode_snapshot_archive(&[page0], 7, 1_765_000_000_000, "{}").expect("encode");
        let (p_sha, full_sha) = validate_snapshot_archive_and_hash_full(&archive, &sha_hex, crc).unwrap();
        assert_eq!(p_sha, sha_hex);
        assert_eq!(full_sha, sha256_hex(&archive));

        let raw = b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhelloTRAILING_KEEPALIVE";
        let mut cur = std::io::Cursor::new(&raw[..]);
        let resp = read_http_response_with_limit(&mut cur, false, 64).unwrap();
        assert_eq!(resp.body, b"hello");
    }
}
