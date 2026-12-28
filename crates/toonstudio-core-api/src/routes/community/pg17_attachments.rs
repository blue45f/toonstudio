#![forbid(unsafe_code)]
//! 그룹 보드 비공개 첨부파일(`0164`) 5개 라우트 PG17 + Cloudflare R2 핸들러.
//! - `CaptureStorageBackend`로 `export` 프로바이더(`cloudflare-r2`) 구성을 검증하고 미구성 시 `503` fail-closed 한다.
//! - RAM·로컬 디스크 폴백을 절대 사용하지 않으며 내부 `objectPath`/`bucket`/`providerId`/`digest`/`leaseToken`을 노출하지 않는다.
//! - 업로드·인텐트·삭제·정책 라우트는 본문/multipart 파싱보다 먼저 **`403`** 인증 검사를 수행한다.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::json;
use url::Url;

use super::attachment_policy::{coded_err, parse_intent_body, validate_slug_param, validate_uuid_param};
use super::attachment_validators::{parse_strict_single_file_multipart, validate_attachment_bytes};
use super::pg17::{map_pg_rw_err, private_no_store_err, require_pg_pool};
use super::types::CommunityAttachmentRuntime;
use super::{private_no_store_json, viewer_id_from_ctx, PRIVATE_NO_STORE_CACHE_CONTROL};
use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundRequest;
use crate::pg_rw::community::attachments as pg_att;
use crate::pg_rw::PgRwPool;
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const EMPTY_SHA256: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const CONTRACT_HEADER: &str = "x-amz-meta-toonstudio-community-contract";
const ID_HEADER: &str = "x-amz-meta-toonstudio-community-attachment";
const DIGEST_HEADER: &str = "x-amz-meta-toonstudio-community-digest";
const LENGTH_HEADER: &str = "x-amz-meta-toonstudio-community-length";
const COMMUNITY_ATTACHMENT_STORAGE_VERSION: &str = "toonstudio.community-attachment.v1";
const MAX_R2_TIMEOUT_MS: u64 = 30_000;
const DEFAULT_MAX_ASSET_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
enum AttachmentRoute<'a> {
    Policy(&'a str),
    CreateIntent(&'a str),
    UploadContent(&'a str, &'a str),
    Cancel(&'a str, &'a str),
    GetContent(&'a str, &'a str),
}

fn kw(seg: &str, expected: &str) -> bool {
    seg.eq_ignore_ascii_case(expected)
}

fn parse_attachment_route<'a>(method: &HttpMethod, path: &'a str) -> Option<AttachmentRoute<'a>> {
    let segs: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() < 5 || !kw(segs[0], "api") || !kw(segs[1], "community") {
        return None;
    }
    use HttpMethod::{Delete, Get, Head, Post, Put};
    match (method, segs.as_slice()) {
        (Get | Head, [_, _, c, slug, e]) if kw(c, "cafes") && kw(e, "attachment-policy") => {
            Some(AttachmentRoute::Policy(slug))
        }
        (Post, [_, _, c, slug, e, f]) if kw(c, "cafes") && kw(e, "attachments") && kw(f, "intents") => {
            Some(AttachmentRoute::CreateIntent(slug))
        }
        (Put, [_, _, c, slug, e, att_id, g])
            if kw(c, "cafes") && kw(e, "attachments") && kw(g, "content") =>
        {
            Some(AttachmentRoute::UploadContent(slug, att_id))
        }
        (Delete, [_, _, c, slug, e, att_id]) if kw(c, "cafes") && kw(e, "attachments") => {
            Some(AttachmentRoute::Cancel(slug, att_id))
        }
        (Get | Head, [_, _, c, post_id, e, att_id, g])
            if kw(c, "posts") && kw(e, "attachments") && kw(g, "content") =>
        {
            Some(AttachmentRoute::GetContent(post_id, att_id))
        }
        _ => None,
    }
}

fn require_pg17_attachment_user_403(ctx: &RequestContext) -> Result<String, ApiError> {
    viewer_id_from_ctx(ctx)
        .filter(|id| !id.contains('\0'))
        .map(str::to_string)
        .ok_or_else(|| private_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn attachment_err(status: u16, code: &str) -> ApiError {
    private_no_store_err(coded_err(status, code))
}

struct R2ObjectSpec<'a> {
    id: &'a str,
    digest: &'a str,
    byte_length: usize,
    content_type: &'a str,
}

#[derive(Clone)]
struct R2AttachmentStorage {
    endpoint: String,
    region: String,
    access_key_id: String,
    secret_access_key: String,
    export_bucket: String,
    timeout_ms: u64,
    max_asset_bytes: u64,
}

impl fmt::Debug for R2AttachmentStorage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2AttachmentStorage")
            .field("endpoint", &"[REDACTED]")
            .field("region", &self.region)
            .field("access_key_id", &"[REDACTED]")
            .field("secret_access_key", &"[REDACTED]")
            .field("export_bucket", &"[REDACTED]")
            .field("timeout_ms", &self.timeout_ms)
            .finish()
    }
}

impl R2AttachmentStorage {
    fn from_env() -> Option<Self> {
        Self::from_env_map(|k| std::env::var(k).ok())
    }

    fn from_env_map(get: impl Fn(&str) -> Option<String>) -> Option<Self> {
        if get("COMMUNITY_ATTACHMENTS_ENABLED").as_deref() != Some("true") {
            return None;
        }
        let backend = CaptureStorageBackend::from_env_map(&get)?;
        if backend.provider_id_for("export") != Some(pg_att::ATTACHMENT_PROVIDER_R2) {
            return None;
        }
        let env = |k: &str| get(&format!("R2_OBJECT_STORAGE_{k}"));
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
        let export_bucket = env("EXPORT_BUCKET")?;
        if region.is_empty()
            || !(8..=512).contains(&access_key_id.len())
            || !(16..=2048).contains(&secret_access_key.len())
            || !pg_att::is_valid_r2_bucket(&export_bucket)
        {
            return None;
        }
        Some(Self {
            endpoint: endpoint_url.origin().ascii_serialization(),
            region,
            access_key_id,
            secret_access_key,
            export_bucket,
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, MAX_R2_TIMEOUT_MS),
            max_asset_bytes: env("MAXIMUM_ASSET_BYTES")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(DEFAULT_MAX_ASSET_BYTES),
        })
    }

    fn object_url(&self, id: &str, digest: &str) -> Result<Url, ApiError> {
        let path = format!("{}/community-attachments/{id}/{digest}", self.export_bucket);
        let encoded = path.split('/').map(aws_encode).collect::<Vec<_>>().join("/");
        Url::parse(&format!("{}/{encoded}", self.endpoint))
            .map_err(|_| attachment_err(503, "community_attachments_unavailable"))
    }

    fn upload(
        &self,
        state: &CoreState,
        spec: &R2ObjectSpec<'_>,
        bytes: &[u8],
        lease_expires_ms: u64,
    ) -> Result<(), ApiError> {
        let unavailable = || attachment_err(503, "community_attachment_upload_unavailable");
        let now_ms = unix_timestamp_ms();
        if lease_expires_ms <= now_ms
            || (bytes.len() as u64) > self.max_asset_bytes
            || bytes.len() != spec.byte_length
            || !pg_att::is_valid_uuid(spec.id)
            || !pg_att::is_valid_sha256_hex(spec.digest)
            || sha256_hex(bytes) != spec.digest
        {
            return Err(unavailable());
        }
        let url = self.object_url(spec.id, spec.digest)?;
        let mut extra = BTreeMap::new();
        extra.insert("cache-control".into(), "private, no-store".into());
        extra.insert("content-type".into(), spec.content_type.into());
        extra.insert("if-none-match".into(), "*".into());
        extra.insert(CONTRACT_HEADER.into(), COMMUNITY_ATTACHMENT_STORAGE_VERSION.into());
        extra.insert(ID_HEADER.into(), spec.id.into());
        extra.insert(DIGEST_HEADER.into(), spec.digest.into());
        extra.insert(LENGTH_HEADER.into(), spec.byte_length.to_string());
        let headers = sigv4_headers(
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            "PUT",
            &url,
            &extra,
            spec.digest,
            now_ms,
        );
        let timeout_ms = self
            .timeout_ms
            .min(lease_expires_ms.saturating_sub(now_ms))
            .max(1);
        let res = state
            .outbound
            .execute(&OutboundRequest {
                method: "PUT".into(),
                url: url.to_string(),
                headers,
                body: Some(bytes.to_vec().into()),
                timeout_ms,
                max_response_bytes: 16 * 1024,
            })
            .map_err(|_| unavailable())?;
        if matches!(res.status, 200 | 201) {
            return Ok(());
        }
        if matches!(res.status, 409 | 412) {
            let _ = self.read(state, spec)?;
            return Ok(());
        }
        Err(unavailable())
    }

    fn read(&self, state: &CoreState, spec: &R2ObjectSpec<'_>) -> Result<Vec<u8>, ApiError> {
        let unavailable = || attachment_err(503, "community_attachment_content_unavailable");
        if spec.byte_length == 0
            || !pg_att::is_valid_uuid(spec.id)
            || !pg_att::is_valid_sha256_hex(spec.digest)
        {
            return Err(unavailable());
        }
        let url = self.object_url(spec.id, spec.digest)?;
        let headers = sigv4_headers(
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            "GET",
            &url,
            &BTreeMap::new(),
            EMPTY_SHA256,
            unix_timestamp_ms(),
        );
        let res = state
            .outbound
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: url.to_string(),
                headers,
                body: None,
                timeout_ms: self.timeout_ms,
                max_response_bytes: spec.byte_length,
            })
            .map_err(|_| unavailable())?;
        let got_mime = res
            .header("content-type")
            .and_then(|v| v.split(';').next())
            .map(|v| v.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let len_str = spec.byte_length.to_string();
        if res.status != 200
            || got_mime != spec.content_type
            || res.header(CONTRACT_HEADER) != Some(COMMUNITY_ATTACHMENT_STORAGE_VERSION)
            || res.header(ID_HEADER) != Some(spec.id)
            || res.header(DIGEST_HEADER) != Some(spec.digest)
            || res.header(LENGTH_HEADER) != Some(len_str.as_str())
        {
            return Err(unavailable());
        }
        if let Some(cl) = res.header("content-length") {
            if cl.trim() != len_str {
                return Err(unavailable());
            }
        }
        if res.body.len() != spec.byte_length || sha256_hex(&res.body) != spec.digest {
            return Err(unavailable());
        }
        Ok(res.body.to_vec())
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
    let iso = format_iso8601_utc(now_ms);
    let date_stamp = iso[..10].replace('-', "");
    let amz_date = format!("{date_stamp}T{}Z", iso[11..19].replace(':', ""));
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
    let k_date = hmac_sha256(format!("AWS4{secret_key}").as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let sig = hex_encode(&hmac_sha256(&k_signing, to_sign.as_bytes()));
    let auth = format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={sig}"
    );
    let mut out: Vec<(String, String)> = map.into_iter().filter(|(k, _)| k != "host").collect();
    out.push(("authorization".into(), auth));
    out
}

pub(super) fn is_r2_storage_configured() -> bool {
    R2AttachmentStorage::from_env().is_some()
}

fn require_r2_storage() -> Result<R2AttachmentStorage, ApiError> {
    R2AttachmentStorage::from_env()
        .ok_or_else(|| attachment_err(503, "community_attachments_unavailable"))
}

fn build_download_response(
    method: &HttpMethod,
    content_type: &str,
    file_name: &str,
    bytes: Vec<u8>,
) -> HttpResponse {
    let encoded_name = percent_encode_component(file_name);
    let body = if *method == HttpMethod::Head {
        Vec::new()
    } else {
        bytes
    };
    let mut res = HttpResponse::text(200, content_type, body);
    res.set_header(
        "Content-Disposition",
        &format!("attachment; filename=\"attachment\"; filename*=UTF-8''{encoded_name}"),
    );
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    res.set_header("Cross-Origin-Resource-Policy", "same-origin");
    res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    res.set_header("Vary", "Origin, Cookie, X-User-Id");
    res
}

pub(super) fn handle(
    state: &CoreState,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_attachment_route(&req.method, &req.path) else {
        return Ok(None);
    };
    let pool = require_pg_pool(state)?;
    dispatch(state, pool, runtime, req, ctx, route)
        .map(Some)
        .map_err(private_no_store_err)
}

fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: AttachmentRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    match route {
        AttachmentRoute::Policy(slug) => {
            let uid = require_pg17_attachment_user_403(ctx)?;
            validate_slug_param(slug)?;
            let out = pg_att::get_attachment_policy(pool, &uid, slug).map_err(map_pg_rw_err)?;
            let db_ok = out.get("available").and_then(|v| v.as_bool()).unwrap_or(false);
            Ok(private_no_store_json(
                200,
                &json!({ "available": db_ok && is_r2_storage_configured() }),
            ))
        }
        AttachmentRoute::CreateIntent(slug) => {
            // 본문 JSON 파싱 및 R2 확인보다 먼저 403 인증 검사를 수행한다.
            let uid = require_pg17_attachment_user_403(ctx)?;
            validate_slug_param(slug)?;
            let _r2 = require_r2_storage()?;
            let parsed = parse_intent_body(req)?;
            let byte_length = i32::try_from(parsed.byte_length)
                .map_err(|_| attachment_err(400, "community_attachment_params_invalid"))?;
            let out = pg_att::create_attachment_intent(
                pool,
                &uid,
                slug,
                &pg_att::AttachmentIntentInput {
                    file_name: parsed.file_name,
                    content_type: parsed.content_type,
                    byte_length,
                    operation_id: parsed.operation_id,
                },
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        AttachmentRoute::UploadContent(slug, attachment_id) => {
            handle_upload(state, pool, runtime, req, ctx, slug, attachment_id)
        }
        AttachmentRoute::Cancel(slug, attachment_id) => {
            let uid = require_pg17_attachment_user_403(ctx)?;
            validate_slug_param(slug)?;
            validate_uuid_param(attachment_id)?;
            let out = pg_att::delete_attachment_intent(pool, &uid, slug, attachment_id)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }
        AttachmentRoute::GetContent(post_id, attachment_id) => {
            handle_get_content(state, pool, &req.method, ctx, post_id, attachment_id)
        }
    }
}

fn handle_upload(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    // 1. multipart 파싱·바이트 검증·R2 호출보다 먼저 403 인증을 강제한다.
    let uid = require_pg17_attachment_user_403(ctx)?;
    validate_slug_param(slug)?;
    validate_uuid_param(attachment_id)?;
    let r2 = require_r2_storage()?;
    pg_att::authorize_attachment_upload(pool, &uid, slug, attachment_id).map_err(map_pg_rw_err)?;
    let _slot = runtime
        .try_acquire_upload_slot()
        .ok_or_else(|| attachment_err(429, "community_attachment_upload_busy"))?;
    let parsed_file = parse_strict_single_file_multipart(req.single_header("content-type"), &req.body)?;

    // 2. 업로드 리스 획득(이미 ready면 멱등 재시도 검증만 수행).
    let claimed = pg_att::claim_attachment_upload(pool, &uid, slug, attachment_id)
        .map_err(map_pg_rw_err)?;
    let lease_token = claimed.lease_token.clone();
    let expected_len = usize::try_from(claimed.byte_length)
        .map_err(|_| attachment_err(409, "community_attachment_file_mismatch"))?;
    let digest = (|| -> Result<String, ApiError> {
        if parsed_file.bytes.len() != expected_len
            || parsed_file.content_type != claimed.content_type
        {
            return Err(attachment_err(400, "community_attachment_file_mismatch"));
        }
        validate_attachment_bytes(&claimed.content_type, &parsed_file.bytes)?;
        Ok(sha256_hex(&parsed_file.bytes))
    })();
    let digest = match digest {
        Ok(d) => d,
        Err(err) => {
            if let Some(ref tok) = lease_token {
                let _ = pg_att::fail_attachment_upload(pool, attachment_id, tok);
            }
            return Err(err);
        }
    };
    if claimed.already_ready {
        if !claimed.matches_ready_digest(&digest) {
            return Err(attachment_err(409, "community_attachment_retry_mismatch"));
        }
        return Ok(private_no_store_json(
            200,
            &json!({
                "id": claimed.attachment_id,
                "fileName": claimed.file_name,
                "contentType": claimed.content_type,
                "byteLength": claimed.byte_length,
                "expiresAt": claimed.expires_at,
            }),
        ));
    }
    let Some(token) = lease_token else {
        return Err(attachment_err(409, "community_attachment_upload_expired"));
    };
    let lease_expires_ms = claimed
        .lease_expires_at
        .as_deref()
        .and_then(parse_iso8601_ms)
        .and_then(|v| u64::try_from(v).ok())
        .filter(|&ms| ms > unix_timestamp_ms())
        .ok_or_else(|| {
            let _ = pg_att::fail_attachment_upload(pool, attachment_id, &token);
            attachment_err(409, "community_attachment_upload_expired")
        })?;

    // 3. `0164` CHECK 규약에 맞춰 객체 위치를 DB에 먼저 기록한 뒤 R2에 업로드한다.
    let record_res = pg_att::record_attachment_upload_object(
        pool,
        &pg_att::RecordUploadObjectInput {
            attachment_id: attachment_id.to_string(),
            lease_token: token.clone(),
            provider_id: pg_att::ATTACHMENT_PROVIDER_R2.to_string(),
            bucket: r2.export_bucket.clone(),
            digest: digest.clone(),
            byte_length: claimed.byte_length,
            content_type: claimed.content_type.clone(),
        },
    )
    .map_err(map_pg_rw_err);
    if let Err(err) = record_res {
        let _ = pg_att::fail_attachment_upload(pool, attachment_id, &token);
        return Err(err);
    }
    let spec = R2ObjectSpec {
        id: attachment_id,
        digest: &digest,
        byte_length: expected_len,
        content_type: &claimed.content_type,
    };
    if let Err(err) = r2.upload(state, &spec, &parsed_file.bytes, lease_expires_ms) {
        let _ = pg_att::fail_attachment_upload(pool, attachment_id, &token);
        return Err(err);
    }
    match pg_att::finish_attachment_upload(
        pool,
        &uid,
        slug,
        &claimed.cafe_id,
        attachment_id,
        &token,
    )
    .map_err(map_pg_rw_err)
    {
        Ok(dto) => Ok(private_no_store_json(200, &dto)),
        Err(err) => {
            let _ = pg_att::fail_attachment_upload(pool, attachment_id, &token);
            Err(err)
        }
    }
}

fn handle_get_content(
    state: &CoreState,
    pool: &PgRwPool,
    method: &HttpMethod,
    ctx: &RequestContext,
    post_id: &str,
    attachment_id: &str,
) -> Result<HttpResponse, ApiError> {
    validate_uuid_param(post_id)?;
    validate_uuid_param(attachment_id)?;
    let r2 = require_r2_storage()?;
    let viewer = viewer_id_from_ctx(ctx);
    let first = pg_att::get_bound_attachment(pool, post_id, attachment_id, viewer)
        .map_err(map_pg_rw_err)?;
    if first.provider_id() != pg_att::ATTACHMENT_PROVIDER_R2 || first.bucket() != r2.export_bucket {
        return Err(attachment_err(503, "community_attachment_content_unavailable"));
    }
    let byte_length = usize::try_from(first.byte_length)
        .map_err(|_| attachment_err(503, "community_attachment_content_unavailable"))?;
    let spec = R2ObjectSpec {
        id: &first.id,
        digest: first.digest(),
        byte_length,
        content_type: &first.content_type,
    };
    let bytes = r2.read(state, &spec)?;
    // 대기 중 삭제·차단·비공개 전환·내용 교체를 막기 위해 읽기 후 재검증한다.
    let second = pg_att::get_bound_attachment(pool, post_id, attachment_id, viewer)
        .map_err(map_pg_rw_err)?;
    if second.digest() != first.digest()
        || second.bucket() != first.bucket()
        || second.object_path() != first.object_path()
    {
        return Err(attachment_err(409, "community_attachment_changed"));
    }
    Ok(build_download_response(
        method,
        &second.content_type,
        &second.file_name,
        bytes,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::community::tests::{ctx_for, make_state, req_json, resp_header};

    fn hdr<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn attachment_route_parser_collapses_slashes_and_preserves_case() {
        assert_eq!(
            parse_attachment_route(
                &HttpMethod::Get,
                "//api//COMMUNITY//cafes//MyCafe//ATTACHMENT-POLICY"
            ),
            Some(AttachmentRoute::Policy("MyCafe"))
        );
        assert_eq!(
            parse_attachment_route(
                &HttpMethod::Post,
                "//api//community//cafes//MyCafe//attachments//intents"
            ),
            Some(AttachmentRoute::CreateIntent("MyCafe"))
        );
        assert_eq!(
            parse_attachment_route(
                &HttpMethod::Put,
                "//api//community//cafes//MyCafe//attachments//AttId//CONTENT"
            ),
            Some(AttachmentRoute::UploadContent("MyCafe", "AttId"))
        );
        assert_eq!(
            parse_attachment_route(
                &HttpMethod::Delete,
                "//api//community//cafes//MyCafe//attachments//AttId"
            ),
            Some(AttachmentRoute::Cancel("MyCafe", "AttId"))
        );
        assert_eq!(
            parse_attachment_route(
                &HttpMethod::Get,
                "//api//community//posts//PostId//attachments//AttId//content"
            ),
            Some(AttachmentRoute::GetContent("PostId", "AttId"))
        );
    }

    #[test]
    fn attachment_auth_is_403_and_unconfigured_pg_rw_is_503_no_store() {
        let err403 = require_pg17_attachment_user_403(&ctx_for(None)).expect_err("403");
        assert_eq!(err403.status, 403);
        assert_eq!(hdr(&err403, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let err_nul = require_pg17_attachment_user_403(&ctx_for(Some("u\0x"))).expect_err("403 nul");
        assert_eq!(err_nul.status, 403);

        let state = make_state();
        let runtime = CommunityAttachmentRuntime::default();
        let req = req_json(
            HttpMethod::Post,
            "//api//community//cafes//slug-1//attachments//intents",
            &[],
            None,
        );
        let err503 = match handle(&state, &runtime, &req, &ctx_for(None)) {
            Err(e) => e,
            Ok(_) => panic!("must fail closed 503 when pg_rw is None"),
        };
        assert_eq!(err503.status, 503);
        assert_eq!(err503.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(hdr(&err503, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
    }

    #[test]
    fn r2_storage_config_fails_closed_and_redacts_secrets() {
        assert!(R2AttachmentStorage::from_env_map(|_| None).is_none());

        let canonical = "source=cloudflare-r2\nderived=cloudflare-r2\nexport=cloudflare-r2";
        let fp = format!("sha256:{}", sha256_hex(canonical.as_bytes()));
        let env = |enabled: bool, k: &str| match k {
            "COMMUNITY_ATTACHMENTS_ENABLED" if enabled => Some("true".into()),
            "PRIVATE_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT" => Some(fp.clone()),
            "R2_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED" => Some("true".into()),
            "R2_OBJECT_STORAGE_ENDPOINT" => Some("https://r2.example.test".into()),
            "R2_OBJECT_STORAGE_REGION" => Some("auto".into()),
            "R2_OBJECT_STORAGE_ACCESS_KEY_ID" => Some("r2_key_01234567".into()),
            "R2_OBJECT_STORAGE_SECRET_ACCESS_KEY" => Some("r2_secret_0123456789abcdef".into()),
            "R2_OBJECT_STORAGE_DERIVED_BUCKET" => Some("toon-derived".into()),
            "R2_OBJECT_STORAGE_EXPORT_BUCKET" => Some("toon-export-secret".into()),
            _ => None,
        };
        assert!(R2AttachmentStorage::from_env_map(|k| env(false, k)).is_none());
        let cfg = R2AttachmentStorage::from_env_map(|k| env(true, k)).expect("valid r2 config");
        let dbg = format!("{cfg:?}");
        for (idx, secret) in [
            "r2.example.test",
            "r2_key_01234567",
            "r2_secret_0123456789abcdef",
            "toon-export-secret",
        ].iter().enumerate() {
            assert!(!dbg.contains(secret), "leaked forbidden value #{idx} in Debug");
        }
        let url = cfg
            .object_url("11111111-1111-4111-8111-111111111111", &"a".repeat(64))
            .expect("url");
        assert!(url
            .path()
            .ends_with(&format!("/community-attachments/11111111-1111-4111-8111-111111111111/{}", "a".repeat(64))));
    }

    #[test]
    fn download_response_sets_hardened_headers_and_empty_head_body() {
        let res = build_download_response(&HttpMethod::Head, "application/pdf", "가이드.pdf", b"data".to_vec());
        assert_eq!(res.status, 200);
        assert_eq!(resp_header(&res, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        assert_eq!(resp_header(&res, "X-Content-Type-Options"), Some("nosniff"));
        assert_eq!(resp_header(&res, "Cross-Origin-Resource-Policy"), Some("same-origin"));
        assert!(resp_header(&res, "Content-Security-Policy")
            .is_some_and(|v| v.contains("sandbox")));
        assert!(matches!(res.body, crate::http_types::ResponseBody::Bytes(ref b) if b.is_empty()));
    }
}
