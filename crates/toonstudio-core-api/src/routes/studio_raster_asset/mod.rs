#![forbid(unsafe_code)]
//! `studio-raster-asset` 4개 엔드포인트 순수 Rust PG17 핸들러(오브젝트 스토리지 0 · 신규 테이블 0).
//!
//! - `PUT    /api/creator/works/:id/raster-assets/:assetId`
//! - `GET|HEAD /api/creator/works/:id/raster-assets/:assetId`
//! - `GET|HEAD /api/creator/works/:id/raster-assets/:assetId/content`
//! - `DELETE /api/creator/works/:id/raster-assets/:assetId?expectedSha256&mediaType&byteLength&width&height`

pub mod crdt_refs;
pub mod multipart;
pub mod pg17_repo;
pub mod png_validate;

#[cfg(test)]
mod tests;

use bytes::Bytes;
use serde_json::json;

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::pg_rw::creator::bg3d_bundle_chain::parse_scoped_write_context;
use crate::pg_rw::studio_live::is_lowercase_hex_64;
use crate::routes::creator_studio_ext::pg17_shared::{
    collapsed_segments, kw, private_no_store_json, require_actor_403, require_pg_pool,
    with_no_store_err, CACHE_PRIVATE_NO_STORE,
};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use self::multipart::{parse_raster_upload_multipart, STUDIO_RASTER_ASSET_MAX_BYTES};
use self::pg17_repo::{
    delete_unreferenced_raster_asset, get_raster_content, get_raster_manifest, put_raster_asset,
    RasterCleanupReceipt, RasterPutInput, RasterRepoError,
};
use self::png_validate::{
    admit_raster_payload, STUDIO_RASTER_ASSET_MAX_AXIS, STUDIO_RASTER_ASSET_MEDIA_TYPE,
};

pub const STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN: &str = "verified-renderer-handoff-v1";
pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ADMISSION_DISABLED_MSG: &str =
    "래스터 공동 편집 저장은 검증된 렌더러 인계가 준비될 때까지 비활성화되어 있어요.";

const MAX_WORK_ID_CHARS: usize = 160;
const ASSET_DOMAIN: &str = "creator";

pub fn is_admission_opted_in(raw: Option<&str>) -> bool {
    raw == Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN)
}

/// `/api/creator/works/:id/raster-assets/:assetId` (본문 업로드/매니페스트/삭제 경로) 판별.
pub fn is_raster_asset_item_path(path: &str) -> bool {
    let segs = collapsed_segments(path);
    matches!(
        segs.as_slice(),
        [a, b, c, id, e, asset_id]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && !id.is_empty()
                && kw(e, "raster-assets")
                && !asset_id.is_empty()
    )
}

/// `studio-raster-asset` 4개 라우트 전체 경로 매칭(`//` 병합, 키워드 대소문자 무시, ID 원문 보존).
pub fn matches_path(path: &str) -> bool {
    let segs = collapsed_segments(path);
    match segs.as_slice() {
        [a, b, c, id, e, asset_id]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && !id.is_empty()
                && kw(e, "raster-assets")
                && !asset_id.is_empty() =>
        {
            true
        }
        [a, b, c, id, e, asset_id, g]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && !id.is_empty()
                && kw(e, "raster-assets")
                && !asset_id.is_empty()
                && kw(g, "content") =>
        {
            true
        }
        _ => false,
    }
}

fn has_control_chars(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = u32::from(ch);
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    })
}

fn validate_params(raw_work_id: &str, raw_asset_id: &str) -> Result<(String, String), ApiError> {
    let work_id = raw_work_id.trim();
    if work_id.is_empty()
        || work_id.chars().count() > MAX_WORK_ID_CHARS
        || has_control_chars(work_id)
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "작품 식별자 형식이 올바르지 않아요.",
        )));
    }
    if !is_lowercase_hex_64(raw_asset_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "소문자 SHA-256 래스터 자산 ID가 필요해요.",
        )));
    }
    Ok((work_id.to_string(), raw_asset_id.to_string()))
}

fn parse_strict_single_query<'a>(req: &'a HttpRequest, key: &str) -> Result<&'a str, ApiError> {
    let Some(values) = req.query.get(key) else {
        return Err(with_no_store_err(ApiError::bad_request(
            "래스터 자산 삭제 쿼리 파라미터가 누락됐어요.",
        )));
    };
    if values.len() != 1 {
        return Err(with_no_store_err(ApiError::bad_request(
            "래스터 자산 삭제 쿼리 파라미터가 중복됐어요.",
        )));
    }
    Ok(values[0].as_str())
}

fn parse_strict_i32_query(
    req: &HttpRequest,
    key: &str,
    min: i32,
    max: i32,
) -> Result<i32, ApiError> {
    let raw = parse_strict_single_query(req, key)?;
    let parsed = raw.parse::<i32>().map_err(|_| {
        with_no_store_err(ApiError::bad_request(
            "래스터 자산 삭제 쿼리 숫자가 올바르지 않아요.",
        ))
    })?;
    if !(min..=max).contains(&parsed) {
        return Err(with_no_store_err(ApiError::bad_request(
            "래스터 자산 삭제 쿼리 범위가 올바르지 않아요.",
        )));
    }
    Ok(parsed)
}

fn parse_delete_receipt(
    req: &HttpRequest,
    work_id: String,
    asset_id: String,
) -> Result<RasterCleanupReceipt, ApiError> {
    for key in req.query.keys() {
        if !matches!(
            key.as_str(),
            "expectedSha256" | "mediaType" | "byteLength" | "width" | "height"
        ) {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 삭제 쿼리 파라미터가 포함되어 있어요.",
            )));
        }
    }
    let expected_sha256 = parse_strict_single_query(req, "expectedSha256")?;
    if !is_lowercase_hex_64(expected_sha256) {
        return Err(with_no_store_err(ApiError::bad_request(
            "소문자 SHA-256 래스터 자산 ID가 필요해요.",
        )));
    }
    let media_type = parse_strict_single_query(req, "mediaType")?;
    if media_type != STUDIO_RASTER_ASSET_MEDIA_TYPE {
        return Err(with_no_store_err(ApiError::bad_request(
            "지원하지 않는 래스터 미디어 형식이에요.",
        )));
    }
    let byte_length = parse_strict_i32_query(
        req,
        "byteLength",
        1,
        STUDIO_RASTER_ASSET_MAX_BYTES as i32,
    )?;
    let width = parse_strict_i32_query(req, "width", 1, STUDIO_RASTER_ASSET_MAX_AXIS as i32)?;
    let height = parse_strict_i32_query(req, "height", 1, STUDIO_RASTER_ASSET_MAX_AXIS as i32)?;
    Ok(RasterCleanupReceipt {
        work_id,
        asset_id,
        sha256: expected_sha256.to_string(),
        media_type: media_type.to_string(),
        byte_length,
        width,
        height,
    })
}

fn map_repo_err(err: RasterRepoError) -> ApiError {
    let mapped = match err {
        RasterRepoError::NotFound(m) => ApiError::not_found(m),
        RasterRepoError::Forbidden(m) => ApiError::forbidden(m),
        RasterRepoError::Conflict(m) => ApiError::new(
            409,
            json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": m,
            }),
        ),
        RasterRepoError::ScopedPolicyChanged {
            message,
            policy_version,
        } => {
            let mut body = json!({
                "statusCode": 409,
                "error": "Conflict",
                "code": "studio_scoped_policy_changed",
                "message": message,
            });
            if let Some(ver) = policy_version {
                body["policyVersion"] = json!(ver);
            }
            ApiError::new(409, body)
        }
        RasterRepoError::PayloadTooLarge(m) => ApiError::new(
            413,
            json!({
                "statusCode": 413,
                "error": "Payload Too Large",
                "message": m,
            }),
        ),
        RasterRepoError::IntegrityMismatch => ApiError::new(
            500,
            json!({
                "statusCode": 500,
                "error": "Internal Server Error",
                "message": "Request could not be completed",
            }),
        ),
        RasterRepoError::Unavailable(_) => database_unavailable_503(ASSET_DOMAIN),
    };
    with_no_store_err(mapped)
}

fn handle_put(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_work_id: &str,
    raw_asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    if !is_admission_opted_in(state.config.studio_raster_asset_admission.as_deref()) {
        return Err(with_no_store_err(ApiError::forbidden(ADMISSION_DISABLED_MSG)));
    }
    let (work_id, asset_id) = validate_params(raw_work_id, raw_asset_id)?;
    let parsed = parse_raster_upload_multipart(req).map_err(with_no_store_err)?;
    let write_context = match parsed.write_context {
        Some(wc) => {
            let validated = parse_scoped_write_context(&wc)
                .map_err(|msg| with_no_store_err(ApiError::bad_request(msg)))?;
            let creations_empty = validated
                .get("creations")
                .and_then(serde_json::Value::as_array)
                .is_some_and(Vec::is_empty);
            let restorations_empty = validated
                .get("restorations")
                .and_then(serde_json::Value::as_array)
                .is_some_and(Vec::is_empty);
            if !creations_empty || !restorations_empty {
                return Err(with_no_store_err(ApiError::forbidden(
                    "이 작품에 래스터 타일을 추가할 권한이 없어요.",
                )));
            }
            Some(validated)
        }
        None => None,
    };
    let admitted = admit_raster_payload(&parsed.file_mime, &parsed.file_bytes)
        .map_err(|msg| with_no_store_err(ApiError::bad_request(msg)))?;
    if asset_id != admitted.sha256 {
        return Err(with_no_store_err(ApiError::bad_request(
            "래스터 자산 ID와 파일 SHA-256이 일치하지 않아요.",
        )));
    }
    let pool = require_pg_pool(state)?;
    let manifest = put_raster_asset(
        pool,
        actor,
        RasterPutInput {
            work_id,
            asset_id,
            sha256: admitted.sha256,
            media_type: admitted.media_type,
            width: admitted.width,
            height: admitted.height,
            payload: parsed.file_bytes,
            write_context,
        },
    )
    .map_err(map_repo_err)?;
    Ok(private_no_store_json(200, &manifest.to_json()))
}

fn handle_get_manifest(
    state: &CoreState,
    ctx: &RequestContext,
    raw_work_id: &str,
    raw_asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let (work_id, asset_id) = validate_params(raw_work_id, raw_asset_id)?;
    let pool = require_pg_pool(state)?;
    let manifest = get_raster_manifest(pool, actor, &work_id, &asset_id).map_err(map_repo_err)?;
    Ok(private_no_store_json(200, &manifest.to_json()))
}

fn handle_get_content(
    state: &CoreState,
    ctx: &RequestContext,
    raw_work_id: &str,
    raw_asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let (work_id, asset_id) = validate_params(raw_work_id, raw_asset_id)?;
    let pool = require_pg_pool(state)?;
    let content = get_raster_content(pool, actor, &work_id, &asset_id).map_err(map_repo_err)?;
    let mut res = HttpResponse {
        status: 200,
        headers: Vec::with_capacity(8),
        body: ResponseBody::Bytes(Bytes::from(content.payload)),
    };
    res.set_header("Content-Type", &content.manifest.media_type);
    res.set_header("Content-Length", &content.manifest.byte_length.to_string());
    res.set_header("Content-Disposition", "inline");
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("ETag", &format!("\"{}\"", content.manifest.sha256));
    Ok(res)
}

fn handle_delete(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_work_id: &str,
    raw_asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let (work_id, asset_id) = validate_params(raw_work_id, raw_asset_id)?;
    let receipt = parse_delete_receipt(req, work_id, asset_id)?;
    let pool = require_pg_pool(state)?;
    let deleted =
        delete_unreferenced_raster_asset(pool, actor, receipt).map_err(map_repo_err)?;
    Ok(private_no_store_json(200, &json!({ "deleted": deleted })))
}

pub fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Put, [a, b, c, work_id, e, asset_id])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "raster-assets") =>
        {
            handle_put(state, req, ctx, work_id, asset_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [a, b, c, work_id, e, asset_id])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "raster-assets") =>
        {
            handle_get_manifest(state, ctx, work_id, asset_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [a, b, c, work_id, e, asset_id, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "raster-assets")
                && kw(g, "content") =>
        {
            handle_get_content(state, ctx, work_id, asset_id).map(Some)
        }
        (HttpMethod::Delete, [a, b, c, work_id, e, asset_id])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "raster-assets") =>
        {
            handle_delete(state, req, ctx, work_id, asset_id).map(Some)
        }
        _ => Ok(None),
    }
}
