#![forbid(unsafe_code)]
//! `studio-work-asset` 생성물(`derived`/`export`) 등록·참조·서명 읽기 URL·삭제 6개 핸들러.

use serde_json::json;

use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator::work_asset_contract::{
    parse_expected_digest, parse_expires_in_seconds, WORK_ASSET_MAX_BYTES_MODEL,
};
use crate::pg_rw::creator::work_assets_sql::WorkAssetStorageReference;
use crate::pg_rw::creator::work_assets_storage_refs as pg_refs;
use crate::pg_rw::PgRwPool;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::media_verify::{admit_work_asset_payload, parse_multipart_form, MultipartSpec};
use super::{
    assert_admission_enabled, create_signed_read_response, map_pg_err, no_store_json,
    parse_opt_write_context, require_actor, require_asset_id, require_element_type,
    require_generated_purpose, require_private_storage, require_work_id, resolve_storage_object,
    service_unavailable, with_no_store_err,
};

#[allow(clippy::too_many_arguments)]
pub(super) fn handle_upload_generated(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    source_asset_id: &str,
    purpose: &str,
    reference_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_work_id(work_id)?;
    let source_asset_id = require_asset_id(source_asset_id)?;
    let purpose = require_generated_purpose(purpose)?;
    let reference_id = require_asset_id(reference_id)?;
    let spec = MultipartSpec {
        max_file_bytes: WORK_ASSET_MAX_BYTES_MODEL,
        max_files: 1,
        max_fields: 2,
        max_parts: 3,
        allowed_fields: &["elementType", "writeContext"],
        file_limits: &[("file", 1)],
    };
    let form = parse_multipart_form(req, &spec).map_err(with_no_store_err)?;
    let element_type = require_element_type(form.fields.get("elementType").map(String::as_str))?;
    let write_context = parse_opt_write_context(form.fields.get("writeContext").map(String::as_str))?;
    let file = form
        .files
        .get("file")
        .and_then(|v| (v.len() == 1).then(|| &v[0]))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("업로드할 생성물 파일이 필요해요.")))?;
    pg_refs::assert_can_store_generated_object(
        pool,
        actor,
        &work_id,
        &source_asset_id,
        write_context.clone(),
    )
    .map_err(map_pg_err)?;
    let admitted = admit_work_asset_payload(element_type, &file.mime, &file.bytes)
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    let storage = require_private_storage()?;
    let (obj, uploaded) = resolve_storage_object(
        state,
        pool,
        &storage,
        purpose,
        &admitted,
        &work_id,
        &reference_id,
    )?;
    let reference = pg_refs::register_generated_storage_reference(
        pool,
        actor,
        WorkAssetStorageReference {
            work_id,
            source_asset_id,
            reference_id,
            object: obj,
        },
        uploaded,
        write_context,
    )
    .map_err(map_pg_err)?;
    Ok(no_store_json(200, &reference.to_json()))
}

pub(super) fn handle_source_storage_ref(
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
    let reference = pg_refs::get_storage_reference(
        pool,
        actor,
        &work_id,
        &asset_id,
        "source",
        &asset_id,
        Some(element_type),
    )
    .map_err(map_pg_err)?;
    let _ = require_private_storage()?;
    Ok(no_store_json(200, &reference.to_json()))
}

pub(super) fn handle_source_content_url(
    state: &CoreState,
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
    let expires = parse_expires_in_seconds(req.query_first("expiresInSeconds"))
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    let reference = pg_refs::get_storage_reference(
        pool,
        actor,
        &work_id,
        &asset_id,
        "source",
        &asset_id,
        Some(element_type),
    )
    .map_err(map_pg_err)?;
    create_signed_read_response(state, &reference, expires)
}

pub(super) fn handle_generated_storage_ref(
    pool: &PgRwPool,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
    purpose: &str,
    reference_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let purpose = require_generated_purpose(purpose)?;
    let reference_id = require_asset_id(reference_id)?;
    let reference = pg_refs::get_storage_reference(
        pool,
        actor,
        &work_id,
        &asset_id,
        purpose,
        &reference_id,
        None,
    )
    .map_err(map_pg_err)?;
    let _ = require_private_storage()?;
    Ok(no_store_json(200, &reference.to_json()))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn handle_generated_content_url(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
    purpose: &str,
    reference_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let purpose = require_generated_purpose(purpose)?;
    let reference_id = require_asset_id(reference_id)?;
    let expires = parse_expires_in_seconds(req.query_first("expiresInSeconds"))
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    let reference = pg_refs::get_storage_reference(
        pool,
        actor,
        &work_id,
        &asset_id,
        purpose,
        &reference_id,
        None,
    )
    .map_err(map_pg_err)?;
    create_signed_read_response(state, &reference, expires)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn handle_delete_generated(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
    purpose: &str,
    reference_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let purpose = require_generated_purpose(purpose)?;
    let reference_id = require_asset_id(reference_id)?;
    let expected_digest = parse_expected_digest(req.query_first("expectedDigest").unwrap_or(""))
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    pg_refs::assert_can_store_generated_object(pool, actor, &work_id, &asset_id, None)
        .map_err(map_pg_err)?;
    let storage = require_private_storage()?;
    let plan = pg_refs::begin_generated_storage_reference_delete(
        pool,
        actor,
        &work_id,
        &asset_id,
        purpose,
        &reference_id,
        &expected_digest,
    )
    .map_err(map_pg_err)?;
    if !plan.remote_delete_required {
        return Ok(no_store_json(
            200,
            &json!({ "deleted": true, "remoteObjectDeleted": false }),
        ));
    }
    if plan.delete_token.is_none() || plan.reference.object.purpose == "source" {
        return Err(with_no_store_err(ApiError::new(
            409,
            json!({ "statusCode": 409, "error": "Conflict", "message": "생성물 삭제 상태가 일치하지 않아요." }),
        )));
    }
    storage
        .delete_object(state, &plan.reference.object.to_json())
        .map_err(|_| service_unavailable("비공개 오브젝트 저장소 요청을 완료할 수 없어요."))?;
    pg_refs::complete_generated_storage_reference_delete(pool, &plan).map_err(map_pg_err)?;
    Ok(no_store_json(
        200,
        &json!({ "deleted": true, "remoteObjectDeleted": true }),
    ))
}
