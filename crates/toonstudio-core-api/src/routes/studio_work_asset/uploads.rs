#![forbid(unsafe_code)]
//! `studio-work-asset` 원본·배치·VRM 컷 업로드 3개 핸들러.

use serde_json::{json, Value};

use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator::bg3d_bundle_contract::serialize_canonical_json;
use crate::pg_rw::creator::work_asset_contract::{
    is_vrm_cut_anchor_id, is_vrm_cut_reserved_asset_id, WorkAssetWriteInput,
    WORK_ASSET_LAYER_LIFT_BATCH_VERSION, WORK_ASSET_MAX_BYTES_IMAGE, WORK_ASSET_MAX_BYTES_MODEL,
    WORK_VRM_CUT_BODY_BYTES, WORK_VRM_CUT_MAX_ATTACHMENTS,
};
use crate::pg_rw::creator::work_asset_descriptor::{
    parse_descriptor_json, parse_layer_lift_batch_metadata,
};
use crate::pg_rw::creator::work_assets as pg_assets;
use crate::pg_rw::PgRwPool;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::media_verify::{admit_work_asset_payload, parse_multipart_form, AdmittedPayload, MultipartSpec};
use super::vrm_cut_verify::prepare_work_vrm_cut_upload;
use super::{
    assert_admission_enabled, map_pg_err, no_store_json, parse_opt_write_context, require_actor,
    require_asset_id, require_element_type, require_private_storage, require_work_id,
    resolve_storage_object, service_unavailable, with_no_store_err,
};

const VRM_CUT_MULTIPART_OVERHEAD_BYTES: usize = 128 * 1024;

fn check_vrm_cut_content_length(req: &HttpRequest) -> Result<(), ApiError> {
    let raw = req.single_header("content-length").ok_or_else(|| {
        with_no_store_err(ApiError::new(
            411,
            json!({ "statusCode": 411, "error": "Length Required", "message": "팀 컷 업로드 본문의 전체 길이가 필요해요." }),
        ))
    })?;
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(with_no_store_err(ApiError::new(
            411,
            json!({ "statusCode": 411, "error": "Length Required", "message": "팀 컷 업로드 본문의 전체 길이가 필요해요." }),
        )));
    }
    let len = raw.parse::<usize>().unwrap_or(usize::MAX);
    if len > WORK_VRM_CUT_BODY_BYTES + VRM_CUT_MULTIPART_OVERHEAD_BYTES {
        return Err(with_no_store_err(ApiError::new(
            413,
            json!({ "statusCode": 413, "error": "Payload Too Large", "message": "팀 컷 파일의 전체 크기를 초과했어요." }),
        )));
    }
    Ok(())
}

pub(super) fn handle_upload_vrm_cut(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    anchor_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    check_vrm_cut_content_length(req)?;
    let work_id = require_work_id(work_id)?;
    if !is_vrm_cut_anchor_id(anchor_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "컷 레이어 ID가 올바르지 않아요.",
        )));
    }
    let spec = MultipartSpec {
        max_file_bytes: WORK_ASSET_MAX_BYTES_MODEL,
        max_files: WORK_VRM_CUT_MAX_ATTACHMENTS + 2,
        max_fields: 2,
        max_parts: WORK_VRM_CUT_MAX_ATTACHMENTS + 4,
        allowed_fields: &["metadata", "writeContext"],
        file_limits: &[
            ("scene", 1),
            ("composite", 1),
            ("attachments", WORK_VRM_CUT_MAX_ATTACHMENTS),
        ],
    };
    let form = parse_multipart_form(req, &spec).map_err(with_no_store_err)?;
    let metadata_json = form
        .fields
        .get("metadata")
        .map(String::as_str)
        .filter(|s| (2..=48 * 1024).contains(&s.len()))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("컷 저장 정보가 올바르지 않아요.")))?;
    let write_context =
        parse_opt_write_context(form.fields.get("writeContext").map(String::as_str))?;
    let scene_file = form
        .files
        .get("scene")
        .and_then(|v| (v.len() == 1).then(|| &v[0]))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "컷 장면과 합성 이미지가 각각 하나씩 필요해요.",
            ))
        })?;
    let comp_file = form
        .files
        .get("composite")
        .and_then(|v| (v.len() == 1).then(|| &v[0]))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "컷 장면과 합성 이미지가 각각 하나씩 필요해요.",
            ))
        })?;
    let extras = form.files.get("attachments").map(Vec::as_slice).unwrap_or(&[]);

    pg_assets::assert_can_edit_work(pool, actor, &work_id, write_context.clone())
        .map_err(map_pg_err)?;
    if !pg_assets::has_work_vrm_cut_storage(pool).map_err(map_pg_err)? {
        return Err(service_unavailable(
            "이 서버가 팀 컷 저장을 준비하고 있어요. 현재 원고에서 다시 시도해 주세요.",
        ));
    }
    let prepared = prepare_work_vrm_cut_upload(
        &work_id,
        anchor_id,
        metadata_json,
        scene_file,
        comp_file,
        extras,
    )
    .map_err(with_no_store_err)?;
    pg_assets::assert_work_vrm_cut_can_stage(pool, &prepared.seal, &prepared.writes[0].descriptor)
        .map_err(map_pg_err)?;
    let storage = require_private_storage()?;
    let mut stored_writes = Vec::with_capacity(prepared.writes.len());
    for w in prepared.writes {
        let adm = AdmittedPayload {
            mime_type: w.mime_type,
            payload: w.payload,
            sha256: w.sha256,
            intrinsic_image: w.intrinsic_image,
        };
        let (obj, _) =
            resolve_storage_object(state, pool, &storage, "source", &adm, &work_id, &w.asset_id)?;
        stored_writes.push(WorkAssetWriteInput {
            work_id: work_id.clone(),
            asset_id: w.asset_id,
            element_type: w.element_type.to_string(),
            mime_type: w.mime_type.to_string(),
            descriptor: w.descriptor,
            payload: adm.payload,
            sha256: adm.sha256,
            intrinsic_image: adm.intrinsic_image,
            storage_object: obj,
        });
    }
    let _ = pg_assets::upsert_batch(pool, actor, stored_writes, Some(prepared.seal), write_context)
        .map_err(map_pg_err)?;
    let receipt = pg_assets::get_vrm_cut(pool, actor, &work_id, anchor_id).map_err(map_pg_err)?;
    Ok(no_store_json(200, &receipt))
}

pub(super) fn handle_upload_layer_lift_batch(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_work_id(work_id)?;
    let spec = MultipartSpec {
        max_file_bytes: WORK_ASSET_MAX_BYTES_IMAGE,
        max_files: 2,
        max_fields: 2,
        max_parts: 4,
        allowed_fields: &["metadata", "writeContext"],
        file_limits: &[("background", 1), ("foreground", 1)],
    };
    let form = parse_multipart_form(req, &spec).map_err(with_no_store_err)?;
    let metadata_raw = form
        .fields
        .get("metadata")
        .map(String::as_str)
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "레이어 분리 소재 metadata가 필요해요.",
            ))
        })?;
    let write_context =
        parse_opt_write_context(form.fields.get("writeContext").map(String::as_str))?;
    let metadata = parse_layer_lift_batch_metadata(metadata_raw)
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    if metadata
        .assets
        .iter()
        .any(|e| is_vrm_cut_reserved_asset_id(&e.asset_id))
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "팀 컷에 예약된 이미지 ID예요.",
        )));
    }
    let bg = form
        .files
        .get("background")
        .and_then(|v| (v.len() == 1).then(|| &v[0]));
    let fg = form
        .files
        .get("foreground")
        .and_then(|v| (v.len() == 1).then(|| &v[0]));
    let (Some(bg_file), Some(fg_file)) = (bg, fg) else {
        return Err(with_no_store_err(ApiError::bad_request(
            "배경과 전경 PNG 파일이 각각 하나씩 필요해요.",
        )));
    };
    if form.files.len() != 2 {
        return Err(with_no_store_err(ApiError::bad_request(
            "배경과 전경 PNG 파일이 각각 하나씩 필요해요.",
        )));
    }
    let files = [bg_file, fg_file];
    let mut admitted_pair = Vec::with_capacity(2);
    for (entry, file) in metadata.assets.iter().zip(files.iter()) {
        if file.bytes.len() != entry.byte_size {
            return Err(with_no_store_err(ApiError::bad_request(
                "PNG 크기가 metadata와 달라요.",
            )));
        }
        if file.mime != "image/png" {
            return Err(with_no_store_err(ApiError::bad_request(
                "레이어 분리 결과는 PNG 파일만 업로드할 수 있어요.",
            )));
        }
        let adm = admit_work_asset_payload("image", &file.mime, &file.bytes)
            .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
        if adm.mime_type != "image/png"
            || adm.sha256 != entry.expected_sha256
            || adm.payload.len() != entry.byte_size
            || adm.intrinsic_image.as_ref().map(|i| (i.width, i.height))
                != Some((entry.width, entry.height))
        {
            return Err(with_no_store_err(ApiError::bad_request(
                "PNG가 요청에 바인딩된 내용과 달라요.",
            )));
        }
        admitted_pair.push((entry, adm));
    }
    pg_assets::assert_can_edit_work(pool, actor, &work_id, write_context.clone())
        .map_err(map_pg_err)?;
    let storage = require_private_storage()?;
    let mut writes = Vec::with_capacity(2);
    for (entry, adm) in admitted_pair {
        let (obj, _) = resolve_storage_object(
            state,
            pool,
            &storage,
            "source",
            &adm,
            &work_id,
            &entry.asset_id,
        )?;
        writes.push(WorkAssetWriteInput {
            work_id: work_id.clone(),
            asset_id: entry.asset_id.clone(),
            element_type: "image".to_string(),
            mime_type: adm.mime_type.to_string(),
            descriptor: entry.descriptor.clone(),
            payload: adm.payload,
            sha256: adm.sha256,
            intrinsic_image: adm.intrinsic_image,
            storage_object: obj,
        });
    }
    let stored = pg_assets::upsert_batch(pool, actor, writes, None, write_context)
        .map_err(map_pg_err)?;
    if stored.len() != 2 {
        return Err(service_unavailable(
            "레이어 분리 배치 저장 영수증이 불완전해요.",
        ));
    }
    for (val, expected) in stored.iter().zip(metadata.assets.iter()) {
        let desc_match = val
            .get("descriptor")
            .and_then(|d| serialize_canonical_json(d).ok())
            .zip(serialize_canonical_json(&expected.descriptor).ok())
            .is_some_and(|(a, b)| a == b);
        if val.get("assetId").and_then(Value::as_str) != Some(expected.asset_id.as_str())
            || val.get("sha256").and_then(Value::as_str) != Some(expected.expected_sha256.as_str())
            || val.get("byteSize").and_then(Value::as_u64) != Some(expected.byte_size as u64)
            || !desc_match
        {
            return Err(service_unavailable(
                "레이어 분리 배치 저장 영수증이 요청과 달라요.",
            ));
        }
    }
    Ok(no_store_json(
        200,
        &json!({
            "version": WORK_ASSET_LAYER_LIFT_BATCH_VERSION,
            "batchId": metadata.batch_id,
            "assets": [
                { "role": "background", "manifest": stored[0] },
                { "role": "foreground", "manifest": stored[1] },
            ],
        }),
    ))
}

pub(super) fn handle_upload_asset(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    assert_admission_enabled()?;
    let work_id = require_work_id(work_id)?;
    let asset_id = require_asset_id(asset_id)?;
    let spec = MultipartSpec {
        max_file_bytes: WORK_ASSET_MAX_BYTES_MODEL,
        max_files: 1,
        max_fields: 3,
        max_parts: 4,
        allowed_fields: &["elementType", "descriptor", "writeContext"],
        file_limits: &[("file", 1)],
    };
    let form = parse_multipart_form(req, &spec).map_err(with_no_store_err)?;
    let element_type = require_element_type(form.fields.get("elementType").map(String::as_str))?;
    let desc_raw = form
        .fields
        .get("descriptor")
        .map(String::as_str)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("소재 요소 설명이 필요해요.")))?;
    let write_context =
        parse_opt_write_context(form.fields.get("writeContext").map(String::as_str))?;
    let file = form
        .files
        .get("file")
        .and_then(|v| (v.len() == 1).then(|| &v[0]))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("업로드할 소재 파일이 필요해요.")))?;
    if is_vrm_cut_reserved_asset_id(&asset_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "고정한 컷은 팀 컷 저장에서 추가해 주세요.",
        )));
    }
    let descriptor = parse_descriptor_json(desc_raw, &asset_id, element_type)
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    let admitted = admit_work_asset_payload(element_type, &file.mime, &file.bytes)
        .map_err(|m| with_no_store_err(ApiError::bad_request(m)))?;
    pg_assets::assert_can_edit_work(pool, actor, &work_id, write_context.clone())
        .map_err(map_pg_err)?;
    let storage = require_private_storage()?;
    let (obj, _) =
        resolve_storage_object(state, pool, &storage, "source", &admitted, &work_id, &asset_id)?;
    let write = WorkAssetWriteInput {
        work_id,
        asset_id,
        element_type: element_type.to_string(),
        mime_type: admitted.mime_type.to_string(),
        descriptor,
        payload: admitted.payload,
        sha256: admitted.sha256,
        intrinsic_image: admitted.intrinsic_image,
        storage_object: obj,
    };
    let mut stored = pg_assets::upsert_batch(pool, actor, vec![write], None, write_context)
        .map_err(map_pg_err)?;
    let manifest = stored
        .pop()
        .ok_or_else(|| service_unavailable("소재 저장 응답이 비어 있어요."))?;
    Ok(no_store_json(200, &manifest))
}
