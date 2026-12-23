#![forbid(unsafe_code)]
//! 제작 변경 검증 캡처 비공개 오브젝트 저장소(R2/B2 S3 SigV4 · Supabase REST, 미구성 시 503 fail-closed).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

use crate::crypto::{
    base64_encode, base64url_encode, format_iso8601_utc, hex_encode, hmac_sha256, sha256_hex,
    unix_timestamp_ms,
};
use crate::outbound_http::OutboundRequest;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const EMPTY_SHA256: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const IMMUTABLE_CACHE_CONTROL: &str = "private, max-age=31536000, immutable";
const SUPABASE_CACHE_CONTROL: &str = "max-age=31536000, immutable";
const CONTRACT_STANDARD: &str = "toonspectrum.supabase-object-storage.v1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureObjectRef {
    pub contract_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_id: Option<String>,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub byte_length: usize,
    pub content_type: String,
}

pub fn capture_storage_unavailable() -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": "캡처 저장소를 사용할 수 없어요. 저장 설정과 허용 용량을 확인해 주세요. 증빙 링크는 별도로 기록할 수 있어요.",
        }),
    )
}

#[derive(Clone)]
pub enum CaptureStorageBackend {
    S3 {
        provider_id: String,
        endpoint: String,
        region: String,
        access_key_id: String,
        secret_access_key: String,
        derived_bucket: String,
        timeout_ms: u64,
        max_asset_bytes: u64,
    },
    Supabase {
        origin: String,
        key: String,
        derived_bucket: String,
        timeout_ms: u64,
    },
}

impl CaptureStorageBackend {
    pub fn from_env() -> Option<Self> {
        Self::from_env_map(|k| std::env::var(k).ok())
    }

    pub fn from_env_map(get: impl Fn(&str) -> Option<String>) -> Option<Self> {
        let enabled = get("PRIVATE_OBJECT_STORAGE_ENABLED");
        match enabled.as_deref().map(str::trim) {
            None | Some("") => Self::resolve_supabase(&get),
            Some("false") => None,
            Some("true") => {
                let src = get("PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER")?;
                let drv = get("PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER")?;
                let exp = get("PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER")?;
                let fp = get("PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT")?;
                let canonical = format!("source={src}\nderived={drv}\nexport={exp}");
                if fp != format!("sha256:{}", sha256_hex(canonical.as_bytes())) {
                    return None;
                }
                match drv.as_str() {
                    "cloudflare-r2" => Self::resolve_s3(&get, "cloudflare-r2", "R2_OBJECT_STORAGE"),
                    "backblaze-b2" => Self::resolve_s3(&get, "backblaze-b2", "B2_OBJECT_STORAGE"),
                    "supabase" => Self::resolve_supabase(&get),
                    _ => None,
                }
            }
            _ => None,
        }
    }

    fn resolve_s3(
        get: &impl Fn(&str) -> Option<String>,
        provider_id: &str,
        prefix: &str,
    ) -> Option<Self> {
        let env = |k: &str| get(&format!("{prefix}_{k}"));
        if env("ENABLED").as_deref() != Some("true")
            || env("PRIVATE_BUCKETS_CONFIRMED").as_deref() != Some("true")
        {
            return None;
        }
        let endpoint_url = Url::parse(&env("ENDPOINT")?).ok()?;
        if endpoint_url.scheme() != "https"
            || !endpoint_url.username().is_empty()
            || endpoint_url.password().is_some()
            || endpoint_url.path() != "/"
            || endpoint_url.query().is_some()
            || endpoint_url.fragment().is_some()
        {
            return None;
        }
        let region = env("REGION")?;
        let access_key_id = env("ACCESS_KEY_ID")?;
        let secret_access_key = env("SECRET_ACCESS_KEY")?;
        let derived_bucket = env("DERIVED_BUCKET")?;
        if region.is_empty()
            || !(8..=512).contains(&access_key_id.len())
            || !(16..=2048).contains(&secret_access_key.len())
            || !(3..=63).contains(&derived_bucket.len())
        {
            return None;
        }
        Some(Self::S3 {
            provider_id: provider_id.into(),
            endpoint: endpoint_url.origin().ascii_serialization(),
            region,
            access_key_id,
            secret_access_key,
            derived_bucket,
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, 120_000),
            max_asset_bytes: env("MAXIMUM_ASSET_BYTES")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(64 * 1024 * 1024),
        })
    }

    fn resolve_supabase(get: &impl Fn(&str) -> Option<String>) -> Option<Self> {
        let env = |k: &str| get(&format!("SUPABASE_OBJECT_STORAGE_{k}"));
        if env("ENABLED").as_deref() != Some("true") {
            return None;
        }
        let url = Url::parse(&env("URL")?).ok()?;
        let key = env("SECRET_KEY").or_else(|| env("SERVICE_ROLE_KEY"))?;
        let derived_bucket = env("DERIVED_BUCKET")?;
        if url.scheme() != "https" || !(32..=16_384).contains(&key.len()) || derived_bucket.len() < 3
        {
            return None;
        }
        Some(Self::Supabase {
            origin: url.origin().ascii_serialization(),
            key,
            derived_bucket,
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, 120_000),
        })
    }

    pub fn upload_immutable(
        &self,
        state: &CoreState,
        op_id: &str,
        mime: &str,
        bytes: &[u8],
    ) -> Result<CaptureObjectRef, ApiError> {
        let hash = sha256_hex(bytes);
        let object_path = format!("sha256/{}/{}", &hash[..2], hash);
        let digest = format!("sha256:{hash}");
        match self {
            Self::S3 {
                provider_id,
                endpoint,
                region,
                access_key_id,
                secret_access_key,
                derived_bucket,
                timeout_ms,
                max_asset_bytes,
            } => {
                if (bytes.len() as u64) > *max_asset_bytes {
                    return Err(capture_storage_unavailable());
                }
                let url = Url::parse(&format!("{endpoint}/{derived_bucket}/{object_path}"))
                    .map_err(|_| capture_storage_unavailable())?;
                let control = base64url_encode(
                    json!({
                        "documentId": "admin-production-changes",
                        "operationId": op_id,
                        "labels": { "scope": "verification-capture" }
                    })
                    .to_string()
                    .as_bytes(),
                );
                let mut extra = BTreeMap::new();
                extra.insert("cache-control".into(), IMMUTABLE_CACHE_CONTROL.into());
                extra.insert("content-type".into(), mime.into());
                extra.insert("if-none-match".into(), "*".into());
                extra.insert("x-amz-meta-toonstudio-contract".into(), CONTRACT_STANDARD.into());
                extra.insert("x-amz-meta-toonstudio-purpose".into(), "derived".into());
                extra.insert("x-amz-meta-toonstudio-digest".into(), digest.clone());
                extra.insert(
                    "x-amz-meta-toonstudio-byte-length".into(),
                    bytes.len().to_string(),
                );
                extra.insert("x-amz-meta-toonstudio-control".into(), control);
                let headers = sigv4_headers(
                    access_key_id,
                    secret_access_key,
                    region,
                    "PUT",
                    &url,
                    &extra,
                    &hash,
                    unix_timestamp_ms(),
                );
                let res = state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "PUT".into(),
                        url: url.to_string(),
                        headers,
                        body: Some(bytes.to_vec().into()),
                        timeout_ms: (*timeout_ms).min(15_000),
                        max_response_bytes: 16 * 1024,
                    })
                    .map_err(|_| capture_storage_unavailable())?;
                if !matches!(res.status, 200 | 201 | 409 | 412) {
                    return Err(capture_storage_unavailable());
                }
                if matches!(res.status, 409 | 412) {
                    let head_headers = sigv4_headers(
                        access_key_id,
                        secret_access_key,
                        region,
                        "HEAD",
                        &url,
                        &BTreeMap::new(),
                        EMPTY_SHA256,
                        unix_timestamp_ms(),
                    );
                    let head = state
                        .outbound
                        .execute(&OutboundRequest {
                            method: "HEAD".into(),
                            url: url.to_string(),
                            headers: head_headers,
                            body: None,
                            timeout_ms: (*timeout_ms).min(15_000),
                            max_response_bytes: 8 * 1024,
                        })
                        .map_err(|_| capture_storage_unavailable())?;
                    if head.status != 200
                        || head.header("x-amz-meta-toonstudio-digest") != Some(digest.as_str())
                        || head.header("x-amz-meta-toonstudio-byte-length")
                            != Some(bytes.len().to_string().as_str())
                    {
                        return Err(capture_storage_unavailable());
                    }
                }
                Ok(CaptureObjectRef {
                    contract_version: CONTRACT_STANDARD.into(),
                    provider_id: Some(provider_id.clone()),
                    purpose: "derived".into(),
                    digest,
                    object_path,
                    byte_length: bytes.len(),
                    content_type: mime.into(),
                })
            }
            Self::Supabase {
                origin,
                key,
                derived_bucket,
                timeout_ms,
            } => {
                let meta = json!({
                    "contractVersion": CONTRACT_STANDARD,
                    "purpose": "derived",
                    "digest": digest,
                    "byteLength": bytes.len(),
                    "control": {
                        "documentId": "admin-production-changes",
                        "operationId": op_id,
                        "labels": { "scope": "verification-capture" }
                    }
                })
                .to_string();
                let mut headers = vec![
                    ("apikey".into(), key.clone()),
                    ("Accept".into(), "application/json".into()),
                    ("Content-Type".into(), mime.into()),
                    ("Cache-Control".into(), SUPABASE_CACHE_CONTROL.into()),
                    ("x-upsert".into(), "false".into()),
                    ("x-metadata".into(), base64_encode(meta.as_bytes())),
                ];
                if !key.starts_with("sb_secret_") {
                    headers.push(("Authorization".into(), format!("Bearer {key}")));
                }
                let res = state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "POST".into(),
                        url: format!("{origin}/storage/v1/object/{derived_bucket}/{object_path}"),
                        headers,
                        body: Some(bytes.to_vec().into()),
                        timeout_ms: (*timeout_ms).min(15_000),
                        max_response_bytes: 64 * 1024,
                    })
                    .map_err(|_| capture_storage_unavailable())?;
                if !(200..300).contains(&res.status) {
                    return Err(capture_storage_unavailable());
                }
                Ok(CaptureObjectRef {
                    contract_version: CONTRACT_STANDARD.into(),
                    provider_id: Some("supabase".into()),
                    purpose: "derived".into(),
                    digest,
                    object_path,
                    byte_length: bytes.len(),
                    content_type: mime.into(),
                })
            }
        }
    }

    pub fn signed_read_url(
        &self,
        state: &CoreState,
        reference: &CaptureObjectRef,
        expires_in_secs: u64,
    ) -> Result<String, ApiError> {
        match self {
            Self::S3 {
                endpoint,
                region,
                access_key_id,
                secret_access_key,
                derived_bucket,
                ..
            } => {
                let url = Url::parse(&format!(
                    "{endpoint}/{derived_bucket}/{}",
                    reference.object_path
                ))
                .map_err(|_| capture_storage_unavailable())?;
                Ok(sigv4_presigned_get(
                    access_key_id,
                    secret_access_key,
                    region,
                    &url,
                    expires_in_secs,
                    unix_timestamp_ms(),
                ))
            }
            Self::Supabase {
                origin,
                key,
                derived_bucket,
                timeout_ms,
            } => {
                let path = format!("/object/sign/{derived_bucket}/{}", reference.object_path);
                let mut headers = vec![
                    ("apikey".into(), key.clone()),
                    ("Accept".into(), "application/json".into()),
                    ("Content-Type".into(), "application/json".into()),
                ];
                if !key.starts_with("sb_secret_") {
                    headers.push(("Authorization".into(), format!("Bearer {key}")));
                }
                let res = state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "POST".into(),
                        url: format!("{origin}/storage/v1{path}"),
                        headers,
                        body: Some(json!({ "expiresIn": expires_in_secs }).to_string().into()),
                        timeout_ms: (*timeout_ms).min(10_000),
                        max_response_bytes: 64 * 1024,
                    })
                    .map_err(|_| capture_storage_unavailable())?;
                if !(200..300).contains(&res.status) {
                    return Err(capture_storage_unavailable());
                }
                let val: Value =
                    serde_json::from_slice(&res.body).map_err(|_| capture_storage_unavailable())?;
                let signed = val["signedURL"]
                    .as_str()
                    .filter(|s| s.starts_with(&format!("{path}?")))
                    .ok_or_else(capture_storage_unavailable)?;
                Ok(format!("{origin}/storage/v1{signed}"))
            }
        }
    }
}

fn aws_encode(raw: &str) -> String {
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

fn sigv4_timestamps(now_ms: u64) -> (String, String) {
    let iso = format_iso8601_utc(now_ms);
    let date_stamp = iso[..10].replace('-', "");
    let time_stamp = iso[11..19].replace(':', "");
    (format!("{date_stamp}T{time_stamp}Z"), date_stamp)
}

fn sigv4_signature(secret: &str, date_stamp: &str, region: &str, to_sign: &str) -> String {
    let k_date = hmac_sha256(format!("AWS4{secret}").as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    hex_encode(&hmac_sha256(&k_signing, to_sign.as_bytes()))
}

#[allow(clippy::too_many_arguments)]
fn sigv4_headers(
    access_key: &str,
    secret_key: &str,
    region: &str,
    method: &str,
    url: &Url,
    extra: &BTreeMap<String, String>,
    payload_hash: &str,
    now_ms: u64,
) -> Vec<(String, String)> {
    let (amz_date, date_stamp) = sigv4_timestamps(now_ms);
    let host = match url.port() {
        Some(p) => format!("{}:{p}", url.host_str().unwrap_or_default()),
        None => url.host_str().unwrap_or_default().to_string(),
    };
    let mut map = BTreeMap::new();
    for (k, v) in extra {
        map.insert(k.to_ascii_lowercase(), v.trim().to_string());
    }
    map.insert("host".into(), host);
    map.insert("x-amz-content-sha256".into(), payload_hash.into());
    map.insert("x-amz-date".into(), amz_date.clone());
    let canonical_headers: String = map.iter().map(|(k, v)| format!("{k}:{v}\n")).collect();
    let signed_headers: String = map.keys().cloned().collect::<Vec<_>>().join(";");
    let canonical_uri: String = url.path().split('/').map(aws_encode).collect::<Vec<_>>().join("/");
    let canonical_req =
        format!("{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}");
    let scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        sha256_hex(canonical_req.as_bytes())
    );
    let sig = sigv4_signature(secret_key, &date_stamp, region, &to_sign);
    let auth = format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={sig}"
    );
    let mut out: Vec<(String, String)> = map.into_iter().filter(|(k, _)| k != "host").collect();
    out.push(("authorization".into(), auth));
    out
}

fn sigv4_presigned_get(
    access_key: &str,
    secret_key: &str,
    region: &str,
    url: &Url,
    expires_secs: u64,
    now_ms: u64,
) -> String {
    let (amz_date, date_stamp) = sigv4_timestamps(now_ms);
    let scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let host = match url.port() {
        Some(p) => format!("{}:{p}", url.host_str().unwrap_or_default()),
        None => url.host_str().unwrap_or_default().to_string(),
    };
    let mut query = [
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256".to_string()),
        ("X-Amz-Credential", format!("{access_key}/{scope}")),
        ("X-Amz-Date", amz_date.clone()),
        ("X-Amz-Expires", expires_secs.to_string()),
        ("X-Amz-SignedHeaders", "host".to_string()),
    ];
    query.sort_by(|a, b| a.0.cmp(b.0));
    let canonical_query = query
        .iter()
        .map(|(k, v)| format!("{}={}", aws_encode(k), aws_encode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let canonical_uri: String = url.path().split('/').map(aws_encode).collect::<Vec<_>>().join("/");
    let canonical_req =
        format!("GET\n{canonical_uri}\n{canonical_query}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD");
    let to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        sha256_hex(canonical_req.as_bytes())
    );
    let sig = sigv4_signature(secret_key, &date_stamp, region, &to_sign);
    format!(
        "{}{}?{canonical_query}&X-Amz-Signature={sig}",
        url.origin().ascii_serialization(),
        url.path()
    )
}
