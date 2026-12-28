#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 7개 API 라우트(PG17 + 비공개 객체 저장소 `purpose: "source"`).

pub(crate) mod media_verify;
#[cfg(test)]
mod tests;

use serde_json::{json, Value};
use url::Url;

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::bg3d_bundle_chain::{
    build_bundle_receipt, parse_scoped_write_context,
};
use crate::pg_rw::creator::bg3d_bundle_contract::{
    expected_artifact, hash_canonical_json, is_bg3d_role, is_controller_id,
    object_matches_expected, parse_bundle_manifest, parse_object_reference, Bg3dObjectReference,
    BG3D_ARTIFACT_ROLES, BG3D_CAPABILITY_V1, BG3D_CAPABILITY_V2, BG3D_PNG_MAX_BYTES,
    BG3D_PNG_TOTAL_MAX_BYTES, BG3D_SCENE_MAX_BYTES,
};
use crate::pg_rw::creator::bg3d_bundles::{
    self as pg_bg3d, Bg3dBundleKey, Bg3dBundleRecord,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use media_verify::{parse_bg3d_artifact_multipart, verify_artifact_bytes, verify_scene_bytes};

const DOMAIN: &str = "studio-bg3d-bundle";
const ADMISSION_ENV: &str = "STUDIO_WORK_ASSET_ADMISSION";
const ADMISSION_TOKEN: &str = "enable-immutable-readonly-work-assets-v1";
const CACHE_PRIVATE_NO_STORE: &str = "private, no-store";
const SIGNED_READ_TTL_SECS: u64 = 120;
const SIGNED_READ_MAX_MS: u64 = 120_000;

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
                && kw(e, "bg3d-bundles")
                && kw(f, "capabilities")
        }
        [a, b, c, _, e, _, g] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "sealed-chain")
        }
        [a, b, c, _, e, _, g, _] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
        }
        [a, b, c, _, e, _, g, _, i] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
                && kw(i, "seal")
        }
        [a, b, c, _, e, _, g, _, i, _] => {
            kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
                && kw(i, "artifacts")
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
        .filter(|id| !id.is_empty() && !id.contains('\0') && id.encode_utf16().count() <= 160)
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn is_admission_opted_in(raw: Option<&str>) -> bool {
    raw == Some(ADMISSION_TOKEN)
}

fn assert_admission_enabled() -> Result<(), ApiError> {
    let val = std::env::var(ADMISSION_ENV).ok();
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
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": msg,
        }),
    ))
}

fn require_source_storage() -> Result<CaptureStorageBackend, ApiError> {
    let backend = CaptureStorageBackend::from_env()
        .filter(|b| b.provider_id_for("source").is_some())
        .ok_or_else(|| service_unavailable("비공개 저장소가 준비되지 않았어요."))?;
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
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503(DOMAIN),
    };
    with_no_store_err(mapped)
}

fn require_id_param(raw: &str) -> Result<String, ApiError> {
    if is_controller_id(raw) {
        Ok(raw.to_string())
    } else {
        Err(with_no_store_err(ApiError::bad_request(
            "경로 식별자 형식이 올바르지 않아요.",
        )))
    }
}

fn require_role_param(raw: &str) -> Result<&'static str, ApiError> {
    BG3D_ARTIFACT_ROLES
        .iter()
        .copied()
        .find(|r| *r == raw)
        .filter(|r| is_bg3d_role(r))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "지원하지 않는 6패스 출력 역할이에요.",
            ))
        })
}

fn parse_json_object(req: &HttpRequest) -> Result<serde_json::Map<String, Value>, ApiError> {
    let value: Value = serde_json::from_slice(&req.body)
        .map_err(|_| with_no_store_err(ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요.")))?;
    value
        .as_object()
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")))
}

fn parse_optional_write_context_value(val: Option<&Value>) -> Result<Option<Value>, ApiError> {
    let Some(raw) = val else {
        return Ok(None);
    };
    let parsed = parse_scoped_write_context(raw)
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    Ok(Some(parsed))
}

fn parse_optional_write_context_str(raw: Option<&str>) -> Result<Option<Value>, ApiError> {
    let Some(text) = raw else {
        return Ok(None);
    };
    let val: Value = serde_json::from_str(text)
        .map_err(|_| with_no_store_err(ApiError::bad_request("writeContext JSON 형식이 올바르지 않아요.")))?;
    parse_optional_write_context_value(Some(&val))
}

fn receipt_response(status: u16, record: &Bg3dBundleRecord, work_id: &str) -> HttpResponse {
    let body = build_bundle_receipt(
        work_id,
        &record.state,
        &record.manifest,
        &record.manifest_hash,
        record.sealed_at.as_deref(),
        record.uploaded_roles(),
    );
    no_store_json(status, &body)
}

fn build_source_control_metadata(work_id: &str, manifest_hash: &str, role: &str) -> String {
    let doc_hash = sha256_hex(work_id.as_bytes());
    let op_hash = sha256_hex(format!("{manifest_hash}{role}").as_bytes());
    json!({
        "documentId": format!("work-{doc_hash}"),
        "operationId": format!("bg3d-{op_hash}"),
        "labels": { "purpose": "source" },
    })
    .to_string()
}

fn verify_signed_read_url(url: &str, expires_at_ms: u64, now_ms: u64) -> bool {
    let Ok(parsed) = Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    let Some(remaining) = expires_at_ms.checked_sub(now_ms) else {
        return false;
    };
    remaining > 0 && remaining <= SIGNED_READ_MAX_MS
}

fn parse_and_verify_uploaded_object(
    uploaded: &Value,
    record: &Bg3dBundleRecord,
    role: &'static str,
) -> Result<Bg3dObjectReference, ApiError> {
    let obj = parse_object_reference(uploaded).map_err(|_| {
        service_unavailable("비공개 저장소의 6패스 객체 영수증이 원본과 달라요.")
    })?;
    if !object_matches_expected(&record.manifest, role, &obj) {
        return Err(service_unavailable(
            "비공개 저장소의 6패스 객체 영수증이 원본과 달라요.",
        ));
    }
    Ok(obj)
}

fn handle_prepare(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    bundle_id: &str,
    rev_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_id_param(work_id)?;
    let bundle_id = require_id_param(bundle_id)?;
    let rev_id = require_id_param(rev_id)?;
    let obj = parse_json_object(req)?;
    for k in obj.keys() {
        if !matches!(k.as_str(), "manifest" | "writeContext") {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 필드가 포함됐어요.",
            )));
        }
    }
    let write_context = parse_optional_write_context_value(obj.get("writeContext"))?;
    let raw_manifest = obj.get("manifest").ok_or_else(|| {
        with_no_store_err(ApiError::bad_request(
            "6패스 manifest와 revision 경로가 올바르지 않아요.",
        ))
    })?;
    let manifest = parse_bundle_manifest(raw_manifest).map_err(|_| {
        with_no_store_err(ApiError::bad_request(
            "6패스 manifest와 revision 경로가 올바르지 않아요.",
        ))
    })?;
    if manifest.bundle_id != bundle_id || manifest.render_revision_id != rev_id {
        return Err(with_no_store_err(ApiError::bad_request(
            "6패스 manifest와 revision 경로가 올바르지 않아요.",
        )));
    }
    let saved = pg_bg3d::prepare_bundle(pool, actor, &work_id, manifest, write_context)
        .map_err(map_pg_err)?;
    Ok(receipt_response(200, &saved, &work_id))
}

fn handle_upload(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_key: (&str, &str, &str),
    role_raw: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_id_param(raw_key.0)?;
    let bundle_id = require_id_param(raw_key.1)?;
    let rev_id = require_id_param(raw_key.2)?;
    let role = require_role_param(role_raw)?;
    let upload = parse_bg3d_artifact_multipart(req, role).map_err(with_no_store_err)?;
    let write_context = parse_optional_write_context_str(upload.write_context_raw.as_deref())?;
    let key = Bg3dBundleKey {
        work_id: work_id.clone(),
        bundle_id,
        render_revision_id: rev_id,
    };
    let record = pg_bg3d::read_bundle(
        pool,
        actor,
        key.clone(),
        true,
        write_context.clone(),
        role == "scene",
    )
    .map_err(map_pg_err)?;
    let artifact = expected_artifact(&record.manifest, role).ok_or_else(|| {
        with_no_store_err(ApiError::conflict(
            "bg3d_artifact_role_missing",
            "6패스 manifest에 없는 출력 역할이에요.",
            None,
        ))
    })?;
    if (upload.file_bytes.len() as u64) != artifact.byte_size
        || upload.file_mime != artifact.mime_type
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "6패스 출력의 크기·형식이 manifest와 달라요.",
        )));
    }
    let verify_result = if role == "scene" {
        verify_scene_bytes(&record.manifest, &upload.file_bytes, true).and_then(|actors| {
            if actors != record.linked_vrm_hash {
                Err("고정 캐릭터가 봉인된 원본과 달라요.")
            } else {
                Ok(())
            }
        })
    } else {
        verify_artifact_bytes(artifact, &upload.file_bytes)
    };
    if verify_result.is_err() {
        return Err(with_no_store_err(ApiError::bad_request(
            "6패스 출력의 픽셀·장면·SHA-256을 확인하지 못했어요.",
        )));
    }
    if record.artifacts.iter().any(|entry| entry.role == role) {
        return Ok(receipt_response(200, &record, &work_id));
    }
    if record.state != "prepared" {
        return Err(with_no_store_err(ApiError::new(
            409,
            json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": "봉인한 6패스 revision을 변경할 수 없어요.",
            }),
        )));
    }
    let storage = require_source_storage()?;
    let manifest_hash = hash_canonical_json(&record.manifest.normalized).map_err(|_| {
        service_unavailable("비공개 저장소의 6패스 객체 영수증이 원본과 달라요.")
    })?;
    let control = build_source_control_metadata(&work_id, &manifest_hash, role);
    let uploaded = storage
        .upload_immutable_v2(
            state,
            "source",
            &upload.file_bytes,
            &artifact.mime_type,
            &control,
        )
        .map_err(|_| {
            service_unavailable(
                "6패스 비공개 객체 업로드가 완료됐는지 확인할 수 없어요. revision 상태를 조회한 뒤 같은 바이트로 재개하세요.",
            )
        })?;
    let obj_ref = parse_and_verify_uploaded_object(&uploaded, &record, role)?;
    let saved = pg_bg3d::store_artifact(pool, actor, key, role, obj_ref, write_context)
        .map_err(map_pg_err)?;
    Ok(receipt_response(200, &saved, &work_id))
}

fn handle_seal(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    bundle_id: &str,
    rev_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_id_param(work_id)?;
    let bundle_id = require_id_param(bundle_id)?;
    let rev_id = require_id_param(rev_id)?;
    let obj = parse_json_object(req)?;
    for k in obj.keys() {
        if k != "writeContext" {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 필드가 포함됐어요.",
            )));
        }
    }
    let write_context = parse_optional_write_context_value(obj.get("writeContext"))?;
    let key = Bg3dBundleKey {
        work_id: work_id.clone(),
        bundle_id,
        render_revision_id: rev_id,
    };
    let saved = pg_bg3d::seal_bundle(pool, actor, key, write_context).map_err(map_pg_err)?;
    Ok(receipt_response(200, &saved, &work_id))
}

fn handle_get(
    pool: &PgRwPool,
    ctx: &RequestContext,
    work_id: &str,
    bundle_id: &str,
    rev_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_id_param(work_id)?;
    let bundle_id = require_id_param(bundle_id)?;
    let rev_id = require_id_param(rev_id)?;
    let key = Bg3dBundleKey {
        work_id: work_id.clone(),
        bundle_id,
        render_revision_id: rev_id,
    };
    let record = pg_bg3d::read_bundle(pool, actor, key, false, None, false).map_err(map_pg_err)?;
    Ok(receipt_response(200, &record, &work_id))
}

fn handle_download(
    state: &CoreState,
    pool: &PgRwPool,
    ctx: &RequestContext,
    work_id: &str,
    bundle_id: &str,
    rev_id: &str,
    role_raw: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_id_param(work_id)?;
    let bundle_id = require_id_param(bundle_id)?;
    let rev_id = require_id_param(rev_id)?;
    let role = require_role_param(role_raw)?;
    let key = Bg3dBundleKey {
        work_id,
        bundle_id,
        render_revision_id: rev_id,
    };
    let record = pg_bg3d::read_bundle(pool, actor, key, false, None, false).map_err(map_pg_err)?;
    if record.state != "sealed" {
        return Err(with_no_store_err(ApiError::new(
            409,
            json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": "봉인하지 않은 6패스 출력은 원고에서 참조하거나 다운로드할 수 없어요.",
            }),
        )));
    }
    let artifact = record
        .artifacts
        .iter()
        .find(|entry| entry.role == role)
        .ok_or_else(|| service_unavailable("6패스 원본을 읽을 수 없어요."))?;
    let storage = CaptureStorageBackend::from_env()
        .filter(|b| b.provider_id_for("source").is_some())
        .ok_or_else(|| service_unavailable("6패스 원본을 읽을 수 없어요."))?;
    let internal_ref = artifact.object.to_internal_json();
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &internal_ref, SIGNED_READ_TTL_SECS)
        .map_err(|_| service_unavailable("6패스 원본의 비공개 읽기 주소를 발급하지 못했어요."))?;
    let now_ms = unix_timestamp_ms();
    if !verify_signed_read_url(&url, expires_at_ms, now_ms) {
        return Err(service_unavailable(
            "6패스 원본의 비공개 읽기 주소를 발급하지 못했어요.",
        ));
    }
    Ok(no_store_json(
        200,
        &json!({
            "manifestHash": record.manifest_hash,
            "role": role,
            "contentHash": artifact.object.digest,
            "signedRead": {
                "url": url,
                "expiresAtEpochMs": expires_at_ms,
            },
        }),
    ))
}

fn handle_sealed_chain(
    pool: &PgRwPool,
    ctx: &RequestContext,
    work_id: &str,
    bundle_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_id_param(work_id)?;
    let bundle_id = require_id_param(bundle_id)?;
    let chain = pg_bg3d::read_sealed_chain(pool, actor, &work_id, &bundle_id).map_err(map_pg_err)?;
    Ok(no_store_json(200, &chain))
}

fn handle_capabilities(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_id_param(work_id)?;
    let version = if req.query_first("manifestVersion") == Some("2") {
        2u8
    } else {
        1u8
    };
    let caps = pg_bg3d::read_capabilities(pool, actor, &work_id, version, unix_timestamp_ms())
        .map_err(map_pg_err)?;
    let admission = std::env::var(ADMISSION_ENV).ok();
    let enabled = is_admission_opted_in(admission.as_deref()) && caps.schema_ready;
    Ok(no_store_json(
        200,
        &json!({
            "enabled": enabled,
            "readerCapability": if version == 2 { BG3D_CAPABILITY_V2 } else { BG3D_CAPABILITY_V1 },
            "maximumPngBytes": BG3D_PNG_MAX_BYTES,
            "maximumPngTotalBytes": BG3D_PNG_TOTAL_MAX_BYTES,
            "maximumSceneBytes": BG3D_SCENE_MAX_BYTES,
            "fileMaxBytes": caps.file_max_bytes,
            "remainingStorageBytes": caps.remaining_storage_bytes,
            "remainingDailyUploadBytes": caps.remaining_daily_upload_bytes,
        }),
    ))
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
    use HttpMethod::{Get, Head, Put};
    let m = &req.method;
    let pool = require_pg_pool(state)?;
    match (m, segs.as_slice()) {
        (Put, [a, b, c, id, e, bundle_id, g, rev_id])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions") =>
        {
            handle_prepare(pool, req, ctx, id, bundle_id, rev_id).map(Some)
        }
        (Put, [a, b, c, id, e, bundle_id, g, rev_id, i, role])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
                && kw(i, "artifacts") =>
        {
            handle_upload(state, pool, req, ctx, (id, bundle_id, rev_id), role).map(Some)
        }
        (Put, [a, b, c, id, e, bundle_id, g, rev_id, i])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
                && kw(i, "seal") =>
        {
            handle_seal(pool, req, ctx, id, bundle_id, rev_id).map(Some)
        }
        (Get | Head, [a, b, c, id, e, bundle_id, g, rev_id])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions") =>
        {
            handle_get(pool, ctx, id, bundle_id, rev_id).map(Some)
        }
        (Get | Head, [a, b, c, id, e, bundle_id, g, rev_id, i, role])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "revisions")
                && kw(i, "artifacts") =>
        {
            handle_download(state, pool, ctx, id, bundle_id, rev_id, role).map(Some)
        }
        (Get | Head, [a, b, c, id, e, bundle_id, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(g, "sealed-chain") =>
        {
            handle_sealed_chain(pool, ctx, id, bundle_id).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "bg3d-bundles")
                && kw(f, "capabilities") =>
        {
            handle_capabilities(pool, req, ctx, id).map(Some)
        }
        _ => Ok(None),
    }
}
