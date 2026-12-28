#![forbid(unsafe_code)]
//! `studio-work-asset` 13개 API 라우트(PG17 + `CaptureStorageBackend` 비공개 객체 저장소).

mod generated;
mod media_verify;
#[cfg(test)]
mod tests;
mod uploads;
mod vrm_cut_scene_shape;
mod vrm_cut_verify;

use serde_json::{json, Value};
use url::Url;

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::bg3d_bundle_chain::parse_scoped_write_context;
use crate::pg_rw::creator::work_asset_contract::{
    is_admission_opted_in, is_exact_asset_id, is_valid_generated_purpose, is_vrm_cut_anchor_id,
    normalize_work_id, parse_expected_sha256, StorageObjectRef, WORK_ASSET_ADMISSION_ENV,
};
use crate::pg_rw::creator::work_assets as pg_assets;
use crate::pg_rw::creator::work_assets_sql::WorkAssetStorageReference;
use crate::pg_rw::creator::work_assets_storage_refs as pg_refs;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use generated::{
    handle_delete_generated, handle_generated_content_url, handle_generated_storage_ref,
    handle_source_content_url, handle_source_storage_ref, handle_upload_generated,
};
use media_verify::AdmittedPayload;
use uploads::{handle_upload_asset, handle_upload_layer_lift_batch, handle_upload_vrm_cut};

const DOMAIN: &str = "studio-work-asset";
const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

#[inline]
fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

fn collapsed_segments(path: &str) -> Vec<&str> {
    path.split('/').filter(|s| !s.is_empty()).collect()
}

pub fn matches_path(path: &str) -> bool {
    let segs = collapsed_segments(path);
    match segs.as_slice() {
        [a, b, c, _, e, f] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && (kw(e, "vrm-cuts")
                    || kw(e, "assets")
                    || (kw(e, "asset-batches") && kw(f, "layer-lift")))
        }
        [a, b, c, _, e, _, g] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "assets")
                && (kw(g, "content") || kw(g, "storage-reference") || kw(g, "content-url"))
        }
        [a, b, c, _, e, _, g, _, _] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "assets")
                && kw(g, "generated")
        }
        [a, b, c, _, e, _, g, _, _, j] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "assets")
                && kw(g, "generated")
                && kw(j, "content-url")
        }
        _ => false,
    }
}

pub(super) fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

fn require_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn assert_admission_enabled() -> Result<(), ApiError> {
    let val = std::env::var(WORK_ASSET_ADMISSION_ENV).ok();
    if is_admission_opted_in(val.as_deref()) {
        Ok(())
    } else {
        Err(with_no_store_err(ApiError::forbidden(
            "협업 소재 등록은 안전한 버전 교체 기능을 준비하는 동안 꺼 두었어요.",
        )))
    }
}

fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(DOMAIN)))
}

fn service_unavailable(msg: &str) -> ApiError {
    with_no_store_err(ApiError::new(
        503,
        json!({ "statusCode": 503, "error": "Service Unavailable", "message": msg }),
    ))
}

fn require_private_storage() -> Result<CaptureStorageBackend, ApiError> {
    let backend = CaptureStorageBackend::from_env()
        .ok_or_else(|| service_unavailable("비공개 오브젝트 저장소가 구성되지 않았어요."))?;
    if backend.provider_id_for("source").is_none()
        || backend.provider_id_for("derived").is_none()
        || backend.provider_id_for("export").is_none()
    {
        return Err(service_unavailable(
            "비공개 오브젝트 저장소 정책을 확인할 수 없어요.",
        ));
    }
    Ok(backend)
}

fn map_pg_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            let status = details
                .as_ref()
                .and_then(|d| d.get("__httpStatus"))
                .and_then(Value::as_u64)
                .and_then(|s| u16::try_from(s).ok())
                .unwrap_or(409);
            let mut body = json!({
                "statusCode": status,
                "error": if status == 413 { "Payload Too Large" } else { "Conflict" },
                "message": message,
            });
            if let Some(map) = body.as_object_mut() {
                if let Some(c) = code {
                    map.insert("code".into(), json!(c));
                }
                if let Some(Value::Object(extra)) = details {
                    for (k, v) in extra {
                        if k != "__httpStatus" {
                            map.insert(k, v);
                        }
                    }
                }
            }
            ApiError::new(status, body)
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503(DOMAIN),
    };
    with_no_store_err(mapped)
}

fn require_work_id(raw: &str) -> Result<String, ApiError> {
    normalize_work_id(raw)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("작품 ID 형식이 올바르지 않아요.")))
}

fn require_asset_id(raw: &str) -> Result<String, ApiError> {
    if is_exact_asset_id(raw) {
        Ok(raw.to_string())
    } else {
        Err(with_no_store_err(ApiError::bad_request(
            "소재 식별자 형식이 올바르지 않아요.",
        )))
    }
}

fn require_element_type(raw: Option<&str>) -> Result<&'static str, ApiError> {
    match raw {
        Some("image") => Ok("image"),
        Some("vrm") => Ok("vrm"),
        Some("background3d") => Ok("background3d"),
        _ => Err(with_no_store_err(ApiError::bad_request(
            "지원하지 않는 소재 타입이에요.",
        ))),
    }
}

fn require_generated_purpose(raw: &str) -> Result<&'static str, ApiError> {
    if is_valid_generated_purpose(raw) {
        Ok(if raw == "derived" { "derived" } else { "export" })
    } else {
        Err(with_no_store_err(ApiError::bad_request(
            "원본 소재는 생성물 경로에서 사용할 수 없어요.",
        )))
    }
}

fn parse_opt_write_context(raw: Option<&str>) -> Result<Option<Value>, ApiError> {
    let Some(text) = raw else {
        return Ok(None);
    };
    let val: Value = serde_json::from_str(text).map_err(|_| {
        with_no_store_err(ApiError::bad_request("writeContext JSON 형식이 올바르지 않아요."))
    })?;
    let parsed =
        parse_scoped_write_context(&val).map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    Ok(Some(parsed))
}

fn opaque_control_id(ns: &str, value: &str) -> String {
    format!("{ns}:{}", sha256_hex(value.as_bytes()))
}

fn resolve_storage_object(
    state: &CoreState,
    pool: &PgRwPool,
    storage: &CaptureStorageBackend,
    purpose: &str,
    admitted: &AdmittedPayload,
    work_id: &str,
    reference_id: &str,
) -> Result<(StorageObjectRef, bool), ApiError> {
    let expected = StorageObjectRef::expected(
        purpose,
        &admitted.sha256,
        admitted.payload.len() as u64,
        admitted.mime_type,
    );
    if let Some(reusable) =
        pg_refs::find_reusable_storage_object(pool, &expected).map_err(map_pg_err)?
    {
        if !reusable.matches_expected(&expected) {
            return Err(with_no_store_err(ApiError::new(
                409,
                json!({ "statusCode": 409, "error": "Conflict", "message": "저장된 오브젝트 메타데이터가 일치하지 않아요." }),
            )));
        }
        return Ok((reusable, false));
    }
    let control = json!({
        "documentId": opaque_control_id("work", work_id),
        "operationId": opaque_control_id(&format!("{purpose}-upload"), &expected.digest),
        "labels": { "purpose": purpose, "reference": opaque_control_id("ref", reference_id) },
    })
    .to_string();
    let uploaded_val = storage
        .upload_immutable_v2(
            state,
            purpose,
            &admitted.payload,
            admitted.mime_type,
            &control,
        )
        .map_err(|_| service_unavailable("비공개 오브젝트 저장소 요청을 완료할 수 없어요."))?;
    let uploaded = StorageObjectRef::from_json(&uploaded_val).map_err(|_| {
        service_unavailable("오브젝트 저장소가 업로드 무결성 확인을 통과하지 못했어요.")
    })?;
    if !uploaded.matches_expected(&expected) {
        return Err(service_unavailable(
            "오브젝트 저장소가 업로드 무결성 확인을 통과하지 못했어요.",
        ));
    }
    Ok((uploaded, true))
}

fn create_signed_read_response(
    state: &CoreState,
    reference: &WorkAssetStorageReference,
    expires_in_secs: u64,
) -> Result<HttpResponse, ApiError> {
    let storage = require_private_storage()?;
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &reference.object.to_json(), expires_in_secs)
        .map_err(|_| service_unavailable("비공개 오브젝트 저장소 요청을 완료할 수 없어요."))?;
    let now_ms = unix_timestamp_ms();
    let parsed_ok = Url::parse(&url)
        .is_ok_and(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none());
    let max_ms = expires_in_secs.saturating_mul(1_000);
    if !parsed_ok || expires_at_ms <= now_ms || expires_at_ms > now_ms.saturating_add(max_ms) {
        return Err(service_unavailable(
            "오브젝트 저장소가 안전한 만료 시간을 반환하지 않았어요.",
        ));
    }
    Ok(no_store_json(
        200,
        &json!({
            "reference": reference.to_json(),
            "signedRead": { "url": url, "expiresAtEpochMs": expires_at_ms },
        }),
    ))
}

fn handle_get_vrm_cut(
    pool: &PgRwPool,
    ctx: &RequestContext,
    work_id: &str,
    anchor_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    if !is_vrm_cut_anchor_id(anchor_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "컷 레이어 ID가 올바르지 않아요.",
        )));
    }
    let receipt = pg_assets::get_vrm_cut(pool, actor, &work_id, anchor_id).map_err(map_pg_err)?;
    Ok(no_store_json(200, &receipt))
}

fn handle_get_manifest(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let element_type = require_element_type(req.query_first("elementType"))?;
    let manifest = pg_assets::get_manifest(pool, actor, &work_id, &asset_id, element_type)
        .map_err(map_pg_err)?;
    Ok(no_store_json(200, &manifest))
}

fn handle_get_content(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let element_type = require_element_type(req.query_first("elementType"))?;
    let content = pg_assets::get_content(pool, actor, &work_id, &asset_id, element_type)
        .map_err(map_pg_err)?;
    if content.payload.len() as u64 != content.byte_size
        || sha256_hex(&content.payload) != content.sha256
    {
        return Err(service_unavailable(
            "저장된 작품 소재 무결성을 확인할 수 없어요.",
        ));
    }
    let body = if req.method == HttpMethod::Head {
        Vec::new()
    } else {
        content.payload
    };
    let mut res = HttpResponse::text(200, &content.mime_type, body);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("ETag", &format!("\"{}\"", content.sha256));
    res.set_header("Content-Length", &content.byte_size.to_string());
    res.set_header("Content-Disposition", "inline");
    Ok(res)
}

fn handle_delete_unreferenced(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let element_type = require_element_type(req.query_first("elementType"))?;
    let expected_sha = parse_expected_sha256(req.query_first("expectedSha256").unwrap_or(""))
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    let deleted = pg_assets::delete_unreferenced_upload(
        pool,
        actor,
        &work_id,
        &asset_id,
        element_type,
        &expected_sha,
    )
    .map_err(map_pg_err)?;
    Ok(no_store_json(200, &json!({ "deleted": deleted })))
}

pub(crate) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    let segs = collapsed_segments(&req.path);
    let m = &req.method;
    let pool = require_pg_pool(state)?;
    use HttpMethod::{Delete, Get, Head, Put};
    match (m, segs.as_slice()) {
        (Put, [_, _, _, id, e, anchor]) if kw(e, "vrm-cuts") => {
            handle_upload_vrm_cut(state, pool, req, ctx, id, anchor).map(Some)
        }
        (Get | Head, [_, _, _, id, e, anchor]) if kw(e, "vrm-cuts") => {
            handle_get_vrm_cut(pool, ctx, id, anchor).map(Some)
        }
        (Put, [_, _, _, id, e, f]) if kw(e, "asset-batches") && kw(f, "layer-lift") => {
            handle_upload_layer_lift_batch(state, pool, req, ctx, id).map(Some)
        }
        (Put, [_, _, _, id, e, asset_id]) if kw(e, "assets") => {
            handle_upload_asset(state, pool, req, ctx, id, asset_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id]) if kw(e, "assets") => {
            handle_get_manifest(pool, req, ctx, id, asset_id).map(Some)
        }
        (Delete, [_, _, _, id, e, asset_id]) if kw(e, "assets") => {
            handle_delete_unreferenced(pool, req, ctx, id, asset_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id, g]) if kw(e, "assets") && kw(g, "content") => {
            handle_get_content(pool, req, ctx, id, asset_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id, g])
            if kw(e, "assets") && kw(g, "storage-reference") =>
        {
            handle_source_storage_ref(pool, req, ctx, id, asset_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id, g]) if kw(e, "assets") && kw(g, "content-url") => {
            handle_source_content_url(state, pool, req, ctx, id, asset_id).map(Some)
        }
        (Put, [_, _, _, id, e, asset_id, g, purpose, ref_id])
            if kw(e, "assets") && kw(g, "generated") =>
        {
            handle_upload_generated(state, pool, req, ctx, id, asset_id, purpose, ref_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id, g, purpose, ref_id])
            if kw(e, "assets") && kw(g, "generated") =>
        {
            handle_generated_storage_ref(pool, ctx, id, asset_id, purpose, ref_id).map(Some)
        }
        (Delete, [_, _, _, id, e, asset_id, g, purpose, ref_id])
            if kw(e, "assets") && kw(g, "generated") =>
        {
            handle_delete_generated(state, pool, req, ctx, id, asset_id, purpose, ref_id).map(Some)
        }
        (Get | Head, [_, _, _, id, e, asset_id, g, purpose, ref_id, j])
            if kw(e, "assets") && kw(g, "generated") && kw(j, "content-url") =>
        {
            handle_generated_content_url(state, pool, req, ctx, id, asset_id, purpose, ref_id)
                .map(Some)
        }
        _ => Ok(None),
    }
}
