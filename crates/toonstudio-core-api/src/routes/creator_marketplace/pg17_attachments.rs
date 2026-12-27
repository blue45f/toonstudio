#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 첨부(`0161`) 및 포토 후기 5개 라우트 PG17 + Cloudflare R2 핸들러.
//! - 외부 R2 PUT/GET은 항상 DB 트랜잭션 밖에서 실행한다(`claim` -> `prepare` -> R2 -> `finish` / `fail`).
//! - RAM/로컬 디스크 폴백을 절대 사용하지 않으며 내부 `objectPath`/`bucket`/`providerId`/`digest`/`leaseToken`을 노출하지 않는다.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::Value;
use url::Url;

use super::image_sanitizer::{parse_strict_multipart_file, validate_and_sanitize_image};
use super::pg17::{
    coded_err, map_pg_rw_err, optional_viewer_id, require_pg17_active_actor, MarketRoute,
};
use super::review_attachments::require_photos_enabled;
use super::social_projection::{negotiate_representation, set_vary_accept};
use super::{
    parse_strict_json_object, private_no_store_json, require_uuid_param,
    CreatorMarketplaceAttachmentRuntime, CACHE_PRIVATE_NO_STORE,
};
use crate::crypto::{
    format_iso8601_utc, hex_encode, hmac_sha256, parse_iso8601_ms, sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundRequest;
use crate::pg_rw::creator_marketplace::{
    self as pg_market, review_attachments as pg_att, social as pg_soc,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const EMPTY_SHA256: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const CONTRACT_HEADER: &str = "x-amz-meta-toonstudio-market-review-contract";
const ID_HEADER: &str = "x-amz-meta-toonstudio-market-review-attachment";
const DIGEST_HEADER: &str = "x-amz-meta-toonstudio-market-review-digest";
const LENGTH_HEADER: &str = "x-amz-meta-toonstudio-market-review-length";
const STORAGE_VERSION: &str = "toonstudio.market-review-image.v1";
const REVIEW_ATTACHMENT_CSP: &str =
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox";
const MAX_R2_TIMEOUT_MS: u64 = 30_000;

#[derive(Clone)]
pub(super) struct R2ReviewImageStorage {
    endpoint: String,
    region: String,
    access_key_id: String,
    secret_access_key: String,
    derived_bucket: String,
    timeout_ms: u64,
}

impl fmt::Debug for R2ReviewImageStorage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2ReviewImageStorage")
            .field("endpoint", &"[REDACTED]")
            .field("region", &self.region)
            .field("access_key_id", &"[REDACTED]")
            .field("secret_access_key", &"[REDACTED]")
            .field("derived_bucket", &"[REDACTED]")
            .field("timeout_ms", &self.timeout_ms)
            .finish()
    }
}

fn is_valid_r2_bucket(raw: &str) -> bool {
    let b = raw.as_bytes();
    let ok_ch = |c: &u8| c.is_ascii_lowercase() || c.is_ascii_digit();
    (3..=63).contains(&b.len())
        && b.first().is_some_and(ok_ch)
        && b.last().is_some_and(ok_ch)
        && b.iter().all(|c| ok_ch(c) || matches!(c, b'.' | b'-'))
}

fn storage_unavailable() -> ApiError {
    coded_err(
        503,
        "Service Unavailable",
        "review_attachment_storage_unavailable",
        "후기 사진 영속 저장소가 구성되지 않았거나 접근할 수 없어요.",
    )
}

fn content_unavailable() -> ApiError {
    coded_err(
        503,
        "Service Unavailable",
        "review_attachment_content_unavailable",
        "후기 사진 콘텐츠를 불러올 수 없어요.",
    )
}

impl R2ReviewImageStorage {
    pub(super) fn from_env() -> Option<Self> {
        Self::from_env_map(|k| std::env::var(k).ok())
    }

    pub(super) fn from_env_map(get: impl Fn(&str) -> Option<String>) -> Option<Self> {
        if !get("MARKET_REVIEW_IMAGES_ENABLED")
            .as_deref()
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"))
        {
            return None;
        }
        let backend = CaptureStorageBackend::from_env_map(&get)?;
        if backend.provider_id_for("derived") != Some(pg_att::ATTACHMENT_PROVIDER_R2) {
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
        let derived_bucket = env("DERIVED_BUCKET")?;
        if region.is_empty()
            || !(8..=512).contains(&access_key_id.len())
            || !(16..=2048).contains(&secret_access_key.len())
            || !is_valid_r2_bucket(&derived_bucket)
        {
            return None;
        }
        Some(Self {
            endpoint: endpoint_url.origin().ascii_serialization(),
            region,
            access_key_id,
            secret_access_key,
            derived_bucket,
            timeout_ms: env("TIMEOUT_MS")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(15_000)
                .clamp(100, MAX_R2_TIMEOUT_MS),
        })
    }

    pub(super) fn object_url(&self, object_path: &str) -> Result<Url, ApiError> {
        let full = format!("{}/{}", self.derived_bucket, object_path.trim_start_matches('/'));
        let encoded = full.split('/').map(aws_encode).collect::<Vec<_>>().join("/");
        Url::parse(&format!("{}/{encoded}", self.endpoint)).map_err(|_| storage_unavailable())
    }

    fn put_object(
        &self,
        state: &CoreState,
        spec: &pg_att::ReviewAttachmentObjectSpec,
        bytes: &[u8],
        lease_expires_ms: u64,
    ) -> Result<(), ApiError> {
        let now_ms = unix_timestamp_ms();
        let expected_len = usize::try_from(spec.byte_length).map_err(|_| storage_unavailable())?;
        if lease_expires_ms <= now_ms
            || bytes.len() != expected_len
            || sha256_hex(bytes) != spec.digest
        {
            return Err(storage_unavailable());
        }
        let url = self.object_url(&spec.object_path)?;
        let mut extra = BTreeMap::new();
        extra.insert("cache-control".into(), "private, no-store".into());
        extra.insert("content-type".into(), spec.content_type.clone());
        extra.insert("if-none-match".into(), "*".into());
        extra.insert(CONTRACT_HEADER.into(), STORAGE_VERSION.into());
        extra.insert(ID_HEADER.into(), spec.id.clone());
        extra.insert(DIGEST_HEADER.into(), spec.digest.clone());
        extra.insert(LENGTH_HEADER.into(), spec.byte_length.to_string());
        let headers = sigv4_headers(
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            "PUT",
            &url,
            &extra,
            &spec.digest,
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
            .map_err(|_| storage_unavailable())?;
        if matches!(res.status, 200 | 201) {
            return Ok(());
        }
        if matches!(res.status, 409 | 412) {
            let _ = self.get_object(state, spec)?;
            return Ok(());
        }
        Err(storage_unavailable())
    }

    fn get_object(
        &self,
        state: &CoreState,
        spec: &pg_att::ReviewAttachmentObjectSpec,
    ) -> Result<Vec<u8>, ApiError> {
        let expected_len = usize::try_from(spec.byte_length).map_err(|_| content_unavailable())?;
        if expected_len == 0 {
            return Err(content_unavailable());
        }
        let url = self.object_url(&spec.object_path)?;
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
                max_response_bytes: expected_len,
            })
            .map_err(|_| content_unavailable())?;
        let got_mime = res
            .header("content-type")
            .and_then(|v| v.split(';').next())
            .map(|v| v.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let len_str = spec.byte_length.to_string();
        if res.status != 200 || got_mime != spec.content_type {
            return Err(content_unavailable());
        }
        if let Some(cl) = res.header("content-length") {
            if cl.trim() != len_str {
                return Err(content_unavailable());
            }
        }
        if res.body.len() != expected_len || sha256_hex(&res.body) != spec.digest {
            return Err(content_unavailable());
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

fn require_r2_storage() -> Result<R2ReviewImageStorage, ApiError> {
    R2ReviewImageStorage::from_env().ok_or_else(storage_unavailable)
}

fn resolve_scope_and_eligibility(
    pool: &PgRwPool,
    resource_id: &str,
    viewer_id: Option<&str>,
    require_review_eligible: bool,
) -> Result<pg_att::ReviewAttachmentScope, ApiError> {
    let rid = resource_id.to_string();
    let uid = viewer_id.map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(pg_soc::SELECT_PUBLIC_VISIBLE_RESOURCE_SQL, &[&rid])
                .await
                .map_err(pg_market::map_market_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("공유 리소스를 찾을 수 없어요.".into()))?;
            let pub_id: String = row.try_get(1).map_err(pg_market::decode_err)?;
            let pkg_id: String = row.try_get(2).map_err(pg_market::decode_err)?;
            let kind: String = row.try_get(3).map_err(pg_market::decode_err)?;
            if require_review_eligible {
                let actor = uid
                    .as_deref()
                    .ok_or_else(|| PgRwError::Forbidden(pg_market::LOGIN_REQUIRED_MSG.into()))?;
                if pub_id == actor {
                    return Err(PgRwError::Forbidden(
                        "배급자는 자신의 리소스를 평가할 수 없어요.".into(),
                    ));
                }
                let ids = vec![actor.to_string()];
                let mem = client
                    .query_opt(pg_soc::SELECT_LIBRARY_MEMBERSHIP_SQL, &[&ids, &pub_id, &pkg_id])
                    .await
                    .map_err(pg_market::map_market_pg_error)?
                    .ok_or_else(|| {
                        PgRwError::Forbidden(
                            "계정 라이브러리에 리소스를 추가한 뒤 평가할 수 있어요.".into(),
                        )
                    })?;
                let studio_verified: bool = mem.try_get(2).map_err(pg_market::decode_err)?;
                if !studio_verified && pg_market::STUDIO_CONFIRMABLE_KINDS.contains(&kind.as_str()) {
                    return Err(PgRwError::Forbidden(
                        "Studio에서 설치를 완료한 뒤 평가할 수 있어요.".into(),
                    ));
                }
            }
            Ok(pg_att::ReviewAttachmentScope {
                title_id: pg_soc::social_thread_id(&pub_id, &pkg_id),
                resource_id: rid,
            })
        })
    })
    .map_err(map_pg_rw_err)
}

fn probe_curation_table(pool: &PgRwPool) -> Result<bool, ApiError> {
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(pg_soc::PROBE_CURATION_TABLE_SQL, &[])
                .await
                .map_err(pg_market::map_market_pg_error)?
            else {
                return Ok(false);
            };
            row.try_get::<_, bool>(0).map_err(pg_market::decode_err)
        })
    })
    .map_err(map_pg_rw_err)
}

pub(super) fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: MarketRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    match route {
        MarketRoute::CreateAttachmentIntent(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            require_photos_enabled(runtime)?;
            let _r2 = require_r2_storage()?;
            let body = parse_strict_json_object(req)?;
            if body.len() != 1 {
                return Err(ApiError::bad_request("첨부 예약 요청 형식이 올바르지 않아요."));
            }
            let op_id = body
                .get("operationId")
                .and_then(Value::as_str)
                .filter(|s| is_valid_uuid(s))
                .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?
                .to_ascii_lowercase();
            let scope = resolve_scope_and_eligibility(pool, &id, Some(&uid), true)?;
            let val = pg_att::reserve_attachment_intent(pool, &scope, &uid, &op_id)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &val))
        }
        MarketRoute::UploadAttachmentContent(raw_id, raw_att_id) => {
            handle_upload(state, pool, runtime, req, ctx, raw_id, raw_att_id)
        }
        MarketRoute::DeleteAttachment(raw_id, raw_att_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let att_id = require_uuid_param(raw_att_id, "attachmentId")?;
            require_photos_enabled(runtime)?;
            let scope = resolve_scope_and_eligibility(pool, &id, Some(&uid), false)?;
            let val = pg_att::cancel_attachment(pool, &scope, &uid, &att_id)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::GetAttachmentContent(raw_id, raw_att_id) => {
            handle_get_content(state, pool, runtime, &req.method, ctx, raw_id, raw_att_id)
        }
        MarketRoute::ListPhotoReviews(raw_id) => {
            require_photos_enabled(runtime)?;
            let id = require_uuid_param(raw_id, "id")?;
            for key in req.query.keys() {
                if !matches!(key.as_str(), "limit" | "cursor") {
                    return Err(ApiError::bad_request("허용되지 않은 포토 후기 파라미터예요."));
                }
            }
            let limit = match req.query_first("limit") {
                None => pg_att::PHOTO_REVIEW_DEFAULT_LIMIT,
                Some(raw) => {
                    let n: i64 = raw
                        .trim()
                        .parse()
                        .map_err(|_| ApiError::bad_request("limit은 1~20 정수여야 해요."))?;
                    if !(1..=pg_att::PHOTO_REVIEW_MAX_LIMIT).contains(&n) {
                        return Err(ApiError::bad_request("limit은 1~20 정수여야 해요."));
                    }
                    n
                }
            };
            let scope = resolve_scope_and_eligibility(pool, &id, optional_viewer_id(ctx), false)?;
            let rep = negotiate_representation(req);
            let curated = if rep.include_review_curation {
                probe_curation_table(pool)?
            } else {
                false
            };
            let query = pg_att::PhotoReviewQuery {
                cursor: req
                    .query_first("cursor")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string),
                limit,
                curated,
            };
            let val = pg_att::list_photo_reviews(pool, &scope, &query).map_err(map_pg_rw_err)?;
            let mut res = private_no_store_json(200, &val);
            set_vary_accept(&mut res);
            Ok(res)
        }
        _ => Err(ApiError::not_found("지원하지 않는 마켓 경로예요.")),
    }
}

fn handle_upload(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
    raw_att_id: &str,
) -> Result<HttpResponse, ApiError> {
    let uid = require_pg17_active_actor(pool, ctx)?;
    let id = require_uuid_param(raw_id, "id")?;
    let att_id = require_uuid_param(raw_att_id, "attachmentId")?;
    require_photos_enabled(runtime)?;
    let r2 = require_r2_storage()?;
    let scope = resolve_scope_and_eligibility(pool, &id, Some(&uid), true)?;
    pg_att::authorize_attachment_upload(pool, &scope, &uid, &att_id).map_err(map_pg_rw_err)?;
    let _slot = runtime.acquire_upload_slot()?;

    // DB 트랜잭션 외부에서 multipart 파싱·PNG 검증·메타데이터 제거·SHA-256 계산을 끝낸다.
    let uploaded = parse_strict_multipart_file(req)?;
    let sanitized = validate_and_sanitize_image(&uploaded)?;
    if sanitized.content_type != pg_att::ATTACHMENT_CONTENT_TYPE_PNG {
        return Err(coded_err(
            415,
            "Unsupported Media Type",
            "review_attachment_media_type",
            "PNG 이미지만 업로드할 수 있어요.",
        ));
    }
    let max_bytes = usize::try_from(pg_att::ATTACHMENT_MAX_OUTPUT_BYTES).unwrap_or(4 * 1024 * 1024);
    if sanitized.bytes.len() > max_bytes {
        return Err(coded_err(
            413,
            "Payload Too Large",
            "review_attachment_too_large",
            "후기 사진은 4MiB 이하여야 해요.",
        ));
    }
    let max_dim = pg_att::ATTACHMENT_MAX_OUTPUT_DIMENSION as u32;
    if sanitized.width == 0
        || sanitized.height == 0
        || sanitized.width > max_dim
        || sanitized.height > max_dim
    {
        return Err(coded_err(
            400,
            "Bad Request",
            "review_attachment_invalid_image",
            "후기 사진 해상도는 1600×1600px 이하여야 해요.",
        ));
    }
    let byte_len_i32 =
        i32::try_from(sanitized.bytes.len()).map_err(|_| storage_unavailable())?;
    let width_i32 = i32::try_from(sanitized.width).map_err(|_| storage_unavailable())?;
    let height_i32 = i32::try_from(sanitized.height).map_err(|_| storage_unavailable())?;

    let claimed = pg_att::claim_attachment_upload(pool, &scope, &uid, &att_id)
        .map_err(map_pg_rw_err)?;
    if claimed.state == "ready" {
        if claimed.digest.as_deref() != Some(sanitized.digest.as_str())
            || claimed.byte_length != Some(byte_len_i32)
        {
            return Err(coded_err(
                409,
                "Conflict",
                "review_attachment_retry_mismatch",
                "이미 업로드된 사진과 다른 파일로 덮어쓸 수 없어요.",
            ));
        }
        let dto = pg_att::public_attachment_json(
            &att_id,
            &id,
            claimed
                .content_type
                .as_deref()
                .unwrap_or(pg_att::ATTACHMENT_CONTENT_TYPE_PNG),
            claimed.width.unwrap_or(width_i32),
            claimed.height.unwrap_or(height_i32),
            claimed.byte_length.unwrap_or(byte_len_i32),
        );
        return Ok(private_no_store_json(200, &dto));
    }
    let Some(lease_token) = claimed.lease_token.clone() else {
        return Err(coded_err(
            409,
            "Conflict",
            "review_attachment_upload_expired",
            "업로드 세션이 만료되었어요.",
        ));
    };
    let lease_expires_ms = claimed
        .lease_expires_at
        .as_deref()
        .and_then(parse_iso8601_ms)
        .and_then(|v| u64::try_from(v).ok())
        .filter(|&ms| ms > unix_timestamp_ms())
        .ok_or_else(|| {
            let _ = pg_att::fail_attachment_upload(pool, &att_id, &lease_token);
            coded_err(
                409,
                "Conflict",
                "review_attachment_upload_expired",
                "업로드 세션이 만료되었어요.",
            )
        })?;

    let spec = pg_att::ReviewAttachmentObjectSpec {
        id: att_id.clone(),
        provider_id: pg_att::ATTACHMENT_PROVIDER_R2.to_string(),
        bucket: r2.derived_bucket.clone(),
        object_path: pg_att::canonical_review_object_path(&att_id, &sanitized.digest),
        digest: sanitized.digest.clone(),
        byte_length: byte_len_i32,
        content_type: sanitized.content_type.clone(),
        width: width_i32,
        height: height_i32,
    };

    // DB 트랜잭션 단계 1: 객체 메타 사전 기록(`prepare_attachment_upload`).
    if let Err(err) = pg_att::prepare_attachment_upload(pool, &lease_token, &spec) {
        let _ = pg_att::fail_attachment_upload(pool, &att_id, &lease_token);
        return Err(map_pg_rw_err(err));
    }
    // DB 트랜잭션 외부: Cloudflare R2 PUT 업로드.
    if let Err(err) = r2.put_object(state, &spec, &sanitized.bytes, lease_expires_ms) {
        let _ = pg_att::fail_attachment_upload(pool, &att_id, &lease_token);
        return Err(err);
    }
    // DB 트랜잭션 단계 2: `ready` 확정(`finish_attachment_upload`).
    match pg_att::finish_attachment_upload(pool, &id, &att_id, &lease_token) {
        Ok(dto) => Ok(private_no_store_json(200, &dto)),
        Err(err) => {
            let _ = pg_att::fail_attachment_upload(pool, &att_id, &lease_token);
            Err(map_pg_rw_err(err))
        }
    }
}

fn handle_get_content(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    method: &HttpMethod,
    ctx: &RequestContext,
    raw_id: &str,
    raw_att_id: &str,
) -> Result<HttpResponse, ApiError> {
    require_photos_enabled(runtime)?;
    let id = require_uuid_param(raw_id, "id")?;
    let att_id = require_uuid_param(raw_att_id, "attachmentId")?;
    let r2 = require_r2_storage()?;
    let viewer = optional_viewer_id(ctx);
    let scope = resolve_scope_and_eligibility(pool, &id, viewer, false)?;
    let first = pg_att::resolve_readable_attachment(pool, &scope, &att_id, viewer)
        .map_err(map_pg_rw_err)?;
    if first.provider_id != pg_att::ATTACHMENT_PROVIDER_R2 || first.bucket != r2.derived_bucket {
        return Err(content_unavailable());
    }
    let bytes = r2.get_object(state, &first)?;
    let second = pg_att::resolve_readable_attachment(pool, &scope, &att_id, viewer)
        .map_err(map_pg_rw_err)?;
    if second.digest != first.digest
        || second.bucket != first.bucket
        || second.object_path != first.object_path
    {
        return Err(coded_err(
            409,
            "Conflict",
            "review_attachment_changed",
            "후기 사진 상태가 변경되었어요. 다시 시도해 주세요.",
        ));
    }
    let is_public = viewer.is_none()
        || pg_att::resolve_readable_attachment(pool, &scope, &att_id, None).is_ok();
    let body = if *method == HttpMethod::Head {
        Vec::new()
    } else {
        bytes
    };
    let mut res = HttpResponse::text(200, &second.content_type, body);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("Content-Security-Policy", REVIEW_ATTACHMENT_CSP);
    res.set_header(
        "Cross-Origin-Resource-Policy",
        if is_public {
            "cross-origin"
        } else {
            "same-origin"
        },
    );
    res.set_header("Content-Disposition", "inline; filename=\"review-image.png\"");
    Ok(res)
}
