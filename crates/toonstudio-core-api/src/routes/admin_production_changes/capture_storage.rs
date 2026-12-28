#![forbid(unsafe_code)]
//! 제작 변경 검증 캡처 및 스튜디오 비공개 오브젝트 저장소(R2/B2 S3 SigV4 · Supabase REST, 미구성 시 503 fail-closed).

#[path = "capture_storage_io.rs"]
mod io;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

use crate::crypto::{base64_encode, base64url_encode, sha256_hex, unix_timestamp_ms};
use crate::outbound_http::OutboundRequest;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use io::{
    is_lower_hex64, sigv4_headers, sigv4_presigned_get, supabase_auth_headers, EMPTY_SHA256,
};

const IMMUTABLE_CACHE_CONTROL: &str = "private, max-age=31536000, immutable";
const SUPABASE_CACHE_CONTROL: &str = "max-age=31536000, immutable";
const CONTRACT_STANDARD: &str = "toonspectrum.supabase-object-storage.v1";
pub const CONTRACT_PRIVATE_OBJECT_V2: &str = "toonspectrum.private-object-storage.v2";
const CONTRACT_PRIVATE_OBJECT_V2_ALIAS: &str = "toonstudio.private-object-storage.v2";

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
enum StorageProvider {
    S3 {
        provider_id: String,
        endpoint: String,
        region: String,
        access_key_id: String,
        secret_access_key: String,
        derived_bucket: Option<String>,
        source_bucket: Option<String>,
        export_bucket: Option<String>,
        timeout_ms: u64,
        max_asset_bytes: u64,
    },
    Supabase {
        origin: String,
        key: String,
        derived_bucket: Option<String>,
        source_bucket: Option<String>,
        export_bucket: Option<String>,
        timeout_ms: u64,
    },
}

impl StorageProvider {
    fn resolve_s3(
        get: &impl Fn(&str) -> Option<String>,
        provider_id: &str,
        prefix: &str,
        required_purpose: &str,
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
        if region.is_empty()
            || !(8..=512).contains(&access_key_id.len())
            || !(16..=2048).contains(&secret_access_key.len())
        {
            return None;
        }
        let opt_bucket = |name: &str| env(name).filter(|b| (3..=63).contains(&b.len()));
        let prov = Self::S3 {
            provider_id: provider_id.into(),
            endpoint: endpoint_url.origin().ascii_serialization(),
            region,
            access_key_id,
            secret_access_key,
            derived_bucket: opt_bucket("DERIVED_BUCKET"),
            source_bucket: opt_bucket("SOURCE_BUCKET"),
            export_bucket: opt_bucket("EXPORT_BUCKET"),
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, 120_000),
            max_asset_bytes: env("MAXIMUM_ASSET_BYTES")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(100 * 1024 * 1024),
        };
        prov.bucket_for(required_purpose).ok()?;
        Some(prov)
    }

    fn resolve_supabase(
        get: &impl Fn(&str) -> Option<String>,
        required_purpose: &str,
    ) -> Option<Self> {
        let env = |k: &str| get(&format!("SUPABASE_OBJECT_STORAGE_{k}"));
        if env("ENABLED").as_deref() != Some("true") {
            return None;
        }
        let url = Url::parse(&env("URL")?).ok()?;
        let key = env("SECRET_KEY").or_else(|| env("SERVICE_ROLE_KEY"))?;
        if url.scheme() != "https" || !(32..=16_384).contains(&key.len()) {
            return None;
        }
        let opt_bucket = |name: &str| env(name).filter(|b| (3..=63).contains(&b.len()));
        let prov = Self::Supabase {
            origin: url.origin().ascii_serialization(),
            key,
            derived_bucket: opt_bucket("DERIVED_BUCKET"),
            source_bucket: opt_bucket("SOURCE_BUCKET"),
            export_bucket: opt_bucket("EXPORT_BUCKET"),
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, 120_000),
        };
        prov.bucket_for(required_purpose).ok()?;
        Some(prov)
    }

    fn provider_id(&self) -> &str {
        match self {
            Self::S3 { provider_id, .. } => provider_id.as_str(),
            Self::Supabase { .. } => "supabase",
        }
    }

    fn timeout_ms(&self) -> u64 {
        match self {
            Self::S3 { timeout_ms, .. } | Self::Supabase { timeout_ms, .. } => *timeout_ms,
        }
    }

    fn bucket_for(&self, purpose: &str) -> Result<&str, ApiError> {
        let (derived, source, export) = match self {
            Self::S3 {
                derived_bucket,
                source_bucket,
                export_bucket,
                ..
            }
            | Self::Supabase {
                derived_bucket,
                source_bucket,
                export_bucket,
                ..
            } => (
                derived_bucket.as_deref(),
                source_bucket.as_deref(),
                export_bucket.as_deref(),
            ),
        };
        match purpose {
            "derived" => derived.ok_or_else(capture_storage_unavailable),
            "source" => source.ok_or_else(capture_storage_unavailable),
            "export" => export.ok_or_else(capture_storage_unavailable),
            _ => Err(capture_storage_unavailable()),
        }
    }

    fn put_raw(
        &self,
        state: &CoreState,
        purpose: &str,
        mime: &str,
        bytes: &[u8],
        control_json: &str,
    ) -> Result<(String, String), ApiError> {
        if bytes.is_empty() || mime.trim().is_empty() {
            return Err(capture_storage_unavailable());
        }
        let bucket = self.bucket_for(purpose)?;
        let hash = sha256_hex(bytes);
        let object_path = format!("sha256/{}/{}", &hash[..2], hash);
        let digest = format!("sha256:{hash}");
        match self {
            Self::S3 {
                endpoint,
                region,
                access_key_id,
                secret_access_key,
                timeout_ms,
                max_asset_bytes,
                ..
            } => {
                if (bytes.len() as u64) > *max_asset_bytes {
                    return Err(capture_storage_unavailable());
                }
                let url = Url::parse(&format!("{endpoint}/{bucket}/{object_path}"))
                    .map_err(|_| capture_storage_unavailable())?;
                let mut extra = BTreeMap::new();
                extra.insert("cache-control".into(), IMMUTABLE_CACHE_CONTROL.into());
                extra.insert("content-type".into(), mime.into());
                extra.insert("if-none-match".into(), "*".into());
                extra.insert(
                    "x-amz-meta-toonstudio-contract".into(),
                    CONTRACT_STANDARD.into(),
                );
                extra.insert("x-amz-meta-toonstudio-purpose".into(), purpose.into());
                extra.insert("x-amz-meta-toonstudio-digest".into(), digest.clone());
                extra.insert(
                    "x-amz-meta-toonstudio-byte-length".into(),
                    bytes.len().to_string(),
                );
                extra.insert(
                    "x-amz-meta-toonstudio-control".into(),
                    base64url_encode(control_json.as_bytes()),
                );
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
                let put_timeout_ms = if bytes.len() > 16 * 1024 * 1024 {
                    (*timeout_ms).clamp(15_000, 60_000)
                } else {
                    (*timeout_ms).min(15_000)
                };
                let res = state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "PUT".into(),
                        url: url.to_string(),
                        headers,
                        body: Some(bytes.to_vec().into()),
                        timeout_ms: put_timeout_ms,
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
                Ok((digest, object_path))
            }
            Self::Supabase {
                origin,
                key,
                timeout_ms,
                ..
            } => {
                let control_val = serde_json::from_str::<Value>(control_json)
                    .unwrap_or_else(|_| Value::String(control_json.to_string()));
                let meta = json!({
                    "contractVersion": CONTRACT_STANDARD,
                    "purpose": purpose,
                    "digest": digest,
                    "byteLength": bytes.len(),
                    "control": control_val,
                })
                .to_string();
                let mut headers = supabase_auth_headers(key);
                headers.push(("Content-Type".into(), mime.into()));
                headers.push(("Cache-Control".into(), SUPABASE_CACHE_CONTROL.into()));
                headers.push(("x-upsert".into(), "false".into()));
                headers.push(("x-metadata".into(), base64_encode(meta.as_bytes())));
                let post_timeout_ms = if bytes.len() > 16 * 1024 * 1024 {
                    (*timeout_ms).clamp(15_000, 60_000)
                } else {
                    (*timeout_ms).min(15_000)
                };
                let res = state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "POST".into(),
                        url: format!("{origin}/storage/v1/object/{bucket}/{object_path}"),
                        headers,
                        body: Some(bytes.to_vec().into()),
                        timeout_ms: post_timeout_ms,
                        max_response_bytes: 64 * 1024,
                    })
                    .map_err(|_| capture_storage_unavailable())?;
                if !(200..300).contains(&res.status) {
                    return Err(capture_storage_unavailable());
                }
                Ok((digest, object_path))
            }
        }
    }

    fn sign_read_raw(
        &self,
        state: &CoreState,
        purpose: &str,
        object_path: &str,
        expires_in_secs: u64,
        now_ms: u64,
    ) -> Result<String, ApiError> {
        let bucket = self.bucket_for(purpose)?;
        match self {
            Self::S3 {
                endpoint,
                region,
                access_key_id,
                secret_access_key,
                ..
            } => {
                let url = Url::parse(&format!("{endpoint}/{bucket}/{object_path}"))
                    .map_err(|_| capture_storage_unavailable())?;
                Ok(sigv4_presigned_get(
                    access_key_id,
                    secret_access_key,
                    region,
                    &url,
                    expires_in_secs,
                    now_ms,
                ))
            }
            Self::Supabase {
                origin,
                key,
                timeout_ms,
                ..
            } => {
                let path = format!("/object/sign/{bucket}/{object_path}");
                let mut headers = supabase_auth_headers(key);
                headers.push(("Content-Type".into(), "application/json".into()));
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

    fn delete_raw(&self, state: &CoreState, purpose: &str, object_path: &str) -> Result<(), ApiError> {
        let bucket = self.bucket_for(purpose)?;
        let res = match self {
            Self::S3 {
                endpoint,
                region,
                access_key_id,
                secret_access_key,
                timeout_ms,
                ..
            } => {
                let url = Url::parse(&format!("{endpoint}/{bucket}/{object_path}"))
                    .map_err(|_| capture_storage_unavailable())?;
                let headers = sigv4_headers(
                    access_key_id,
                    secret_access_key,
                    region,
                    "DELETE",
                    &url,
                    &BTreeMap::new(),
                    EMPTY_SHA256,
                    unix_timestamp_ms(),
                );
                state
                    .outbound
                    .execute(&OutboundRequest {
                        method: "DELETE".into(),
                        url: url.to_string(),
                        headers,
                        body: None,
                        timeout_ms: (*timeout_ms).min(15_000),
                        max_response_bytes: 16 * 1024,
                    })
                    .map_err(|_| capture_storage_unavailable())?
            }
            Self::Supabase {
                origin,
                key,
                timeout_ms,
                ..
            } => state
                .outbound
                .execute(&OutboundRequest {
                    method: "DELETE".into(),
                    url: format!("{origin}/storage/v1/object/{bucket}/{object_path}"),
                    headers: supabase_auth_headers(key),
                    body: None,
                    timeout_ms: (*timeout_ms).min(15_000),
                    max_response_bytes: 16 * 1024,
                })
                .map_err(|_| capture_storage_unavailable())?,
        };
        if matches!(res.status, 200 | 202 | 204 | 404) {
            Ok(())
        } else {
            Err(capture_storage_unavailable())
        }
    }
}

#[derive(Clone)]
pub struct CaptureStorageBackend {
    derived: StorageProvider,
    source: Option<StorageProvider>,
    export: Option<StorageProvider>,
}

impl CaptureStorageBackend {
    pub fn from_env() -> Option<Self> {
        Self::from_env_map(|k| std::env::var(k).ok())
    }

    pub fn from_env_map(get: impl Fn(&str) -> Option<String>) -> Option<Self> {
        let enabled = get("PRIVATE_OBJECT_STORAGE_ENABLED");
        match enabled.as_deref().map(str::trim) {
            None | Some("") => {
                let derived = StorageProvider::resolve_supabase(&get, "derived")?;
                let source = StorageProvider::resolve_supabase(&get, "source");
                let export = StorageProvider::resolve_supabase(&get, "export");
                Some(Self {
                    derived,
                    source,
                    export,
                })
            }
            Some("false") => None,
            Some("true") => {
                let src = get("PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER")?;
                let drv = get("PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER")?;
                let exp = get("PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER")?;
                let fp = get("PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT")?;
                if !matches!(src.as_str(), "cloudflare-r2" | "backblaze-b2" | "supabase")
                    || !matches!(drv.as_str(), "cloudflare-r2" | "backblaze-b2" | "supabase")
                    || !matches!(exp.as_str(), "cloudflare-r2" | "backblaze-b2" | "supabase")
                {
                    return None;
                }
                let canonical = format!("source={src}\nderived={drv}\nexport={exp}");
                if fp != format!("sha256:{}", sha256_hex(canonical.as_bytes())) {
                    return None;
                }
                let resolve_class = |name: &str, purpose: &str| match name {
                    "cloudflare-r2" => {
                        StorageProvider::resolve_s3(&get, "cloudflare-r2", "R2_OBJECT_STORAGE", purpose)
                    }
                    "backblaze-b2" => {
                        StorageProvider::resolve_s3(&get, "backblaze-b2", "B2_OBJECT_STORAGE", purpose)
                    }
                    "supabase" => StorageProvider::resolve_supabase(&get, purpose),
                    _ => None,
                };
                let derived = resolve_class(&drv, "derived")?;
                let source = resolve_class(&src, "source");
                let export = resolve_class(&exp, "export");
                Some(Self {
                    derived,
                    source,
                    export,
                })
            }
            _ => None,
        }
    }

    fn provider_for(&self, purpose: &str) -> Result<&StorageProvider, ApiError> {
        match purpose {
            "derived" => Ok(&self.derived),
            "source" => self.source.as_ref().ok_or_else(capture_storage_unavailable),
            "export" => self.export.as_ref().ok_or_else(capture_storage_unavailable),
            _ => Err(capture_storage_unavailable()),
        }
    }

    pub fn provider_id_for(&self, purpose: &str) -> Option<&str> {
        self.provider_for(purpose)
            .ok()
            .map(StorageProvider::provider_id)
    }

    pub fn upload_immutable(
        &self,
        state: &CoreState,
        op_id: &str,
        mime: &str,
        bytes: &[u8],
    ) -> Result<CaptureObjectRef, ApiError> {
        let control = json!({
            "documentId": "admin-production-changes",
            "operationId": op_id,
            "labels": { "scope": "verification-capture" }
        })
        .to_string();
        let (digest, object_path) =
            self.derived.put_raw(state, "derived", mime, bytes, &control)?;
        Ok(CaptureObjectRef {
            contract_version: CONTRACT_STANDARD.into(),
            provider_id: Some(self.derived.provider_id().into()),
            purpose: "derived".into(),
            digest,
            object_path,
            byte_length: bytes.len(),
            content_type: mime.into(),
        })
    }

    pub fn upload_immutable_v2(
        &self,
        state: &CoreState,
        purpose: &str,
        bytes: &[u8],
        content_type: &str,
        control_metadata: &str,
    ) -> Result<Value, ApiError> {
        let provider = self.provider_for(purpose)?;
        let (digest, object_path) =
            provider.put_raw(state, purpose, content_type, bytes, control_metadata)?;
        Ok(json!({
            "contractVersion": CONTRACT_PRIVATE_OBJECT_V2,
            "providerId": provider.provider_id(),
            "purpose": purpose,
            "digest": digest,
            "objectPath": object_path,
            "byteLength": bytes.len(),
            "contentType": content_type,
        }))
    }

    pub fn signed_read_url(
        &self,
        state: &CoreState,
        reference: &CaptureObjectRef,
        expires_in_secs: u64,
    ) -> Result<String, ApiError> {
        let purpose = if reference.purpose.is_empty() {
            "derived"
        } else {
            reference.purpose.as_str()
        };
        let provider = self.provider_for(purpose)?;
        if let Some(pid) = reference.provider_id.as_deref() {
            if pid != provider.provider_id() {
                return Err(capture_storage_unavailable());
            }
        }
        provider.sign_read_raw(
            state,
            purpose,
            &reference.object_path,
            expires_in_secs,
            unix_timestamp_ms(),
        )
    }

    fn parse_reference<'a>(
        &'a self,
        reference: &'a Value,
    ) -> Result<(&'a StorageProvider, &'a str, &'a str, &'a str, usize), ApiError> {
        let obj = reference.as_object().ok_or_else(capture_storage_unavailable)?;
        let version = obj.get("contractVersion").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            version,
            CONTRACT_PRIVATE_OBJECT_V2 | CONTRACT_PRIVATE_OBJECT_V2_ALIAS | CONTRACT_STANDARD
        ) {
            return Err(capture_storage_unavailable());
        }
        let purpose = obj.get("purpose").and_then(Value::as_str).unwrap_or("");
        let provider = self.provider_for(purpose)?;
        match obj.get("providerId") {
            Some(Value::String(pid)) if version != CONTRACT_STANDARD => {
                if pid != provider.provider_id() {
                    return Err(capture_storage_unavailable());
                }
            }
            Some(_) => return Err(capture_storage_unavailable()),
            None if version != CONTRACT_STANDARD => return Err(capture_storage_unavailable()),
            None => {}
        }
        let _ = provider.bucket_for(purpose)?;
        let digest = obj.get("digest").and_then(Value::as_str).unwrap_or("");
        let hex = digest
            .strip_prefix("sha256:")
            .filter(|h| is_lower_hex64(h))
            .ok_or_else(capture_storage_unavailable)?;
        let object_path = obj.get("objectPath").and_then(Value::as_str).unwrap_or("");
        if object_path != format!("sha256/{}/{hex}", &hex[..2]) {
            return Err(capture_storage_unavailable());
        }
        let byte_length = obj
            .get("byteLength")
            .and_then(Value::as_u64)
            .and_then(|v| usize::try_from(v).ok())
            .filter(|&v| v > 0)
            .ok_or_else(capture_storage_unavailable)?;
        Ok((provider, purpose, object_path, hex, byte_length))
    }

    pub fn signed_read_url_v2(
        &self,
        state: &CoreState,
        reference: &Value,
        ttl_secs: u64,
    ) -> Result<(String, u64), ApiError> {
        if !(30..=86_400).contains(&ttl_secs) {
            return Err(capture_storage_unavailable());
        }
        let (provider, purpose, object_path, _, _) = self.parse_reference(reference)?;
        let now_ms = unix_timestamp_ms();
        let url = provider.sign_read_raw(state, purpose, object_path, ttl_secs, now_ms)?;
        Ok((url, now_ms.saturating_add(ttl_secs.saturating_mul(1_000))))
    }

    pub fn delete_object(&self, state: &CoreState, reference: &Value) -> Result<(), ApiError> {
        let (provider, purpose, object_path, _, _) = self.parse_reference(reference)?;
        provider.delete_raw(state, purpose, object_path)
    }

    pub fn fetch_signed_object(
        &self,
        state: &CoreState,
        reference: &Value,
        expected_mime: &str,
        expected_len: usize,
        expected_sha256: &str,
        max_bytes: usize,
    ) -> Result<Vec<u8>, ApiError> {
        let want_mime = expected_mime.trim().to_ascii_lowercase();
        if expected_len == 0
            || expected_len > max_bytes
            || want_mime.is_empty()
            || !is_lower_hex64(expected_sha256)
        {
            return Err(capture_storage_unavailable());
        }
        let (provider, _, _, ref_hex, ref_len) = self.parse_reference(reference)?;
        if ref_hex != expected_sha256 || ref_len != expected_len {
            return Err(capture_storage_unavailable());
        }
        let large_object = max_bytes > 16 * 1024 * 1024;
        let ttl_secs: u64 = if large_object { 60 } else { 30 };
        let (signed_url, expires_at_ms) = self.signed_read_url_v2(state, reference, ttl_secs)?;
        let now_ms = unix_timestamp_ms();
        let parsed = Url::parse(&signed_url).map_err(|_| capture_storage_unavailable())?;
        if parsed.scheme() != "https"
            || !parsed.username().is_empty()
            || parsed.password().is_some()
            || parsed.fragment().is_some()
            || signed_url.len() > 8_192
            || expires_at_ms <= now_ms
            || expires_at_ms > now_ms.saturating_add(ttl_secs * 1_000)
        {
            return Err(capture_storage_unavailable());
        }
        let get_timeout_ms = if large_object {
            provider.timeout_ms().clamp(15_000, 60_000)
        } else {
            provider.timeout_ms().min(15_000)
        };
        let res = state
            .outbound
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: signed_url,
                headers: vec![("Cache-Control".into(), "no-store".into())],
                body: None,
                timeout_ms: get_timeout_ms,
                max_response_bytes: expected_len.min(max_bytes),
            })
            .map_err(|_| capture_storage_unavailable())?;
        if res.status != 200 {
            return Err(capture_storage_unavailable());
        }
        let got_mime = res
            .header("content-type")
            .and_then(|v| v.split(';').next())
            .map(|v| v.trim().to_ascii_lowercase())
            .unwrap_or_default();
        if got_mime != want_mime {
            return Err(capture_storage_unavailable());
        }
        if let Some(cl) = res.header("content-length") {
            let trimmed = cl.trim();
            if trimmed.is_empty()
                || !trimmed.bytes().all(|b| b.is_ascii_digit())
                || trimmed.parse::<usize>().ok() != Some(expected_len)
            {
                return Err(capture_storage_unavailable());
            }
        }
        if res.body.len() != expected_len || sha256_hex(&res.body) != expected_sha256 {
            return Err(capture_storage_unavailable());
        }
        Ok(res.body.to_vec())
    }
}
