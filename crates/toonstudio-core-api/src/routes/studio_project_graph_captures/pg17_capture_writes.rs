#![forbid(unsafe_code)]
//! 검수 캡처 4종(`prepare`, `pages/:ordinal`, `complete`, `cancel`) PG17 직접 쓰기 핸들러.
//!
//! - 일반 편집 권한(`edit`)과 제한 편집(`writeContext`, `capture_scoped_write`)을 모두 검증한다.
//! - 인증(`require_pg17_actor`)과 반입 허용(`assert_admission_enabled`) 검사를 본문/멀티파트 파싱 전에 실행한다.
//! - 오브젝트 저장소 보상 삭제(`deleteToken` 2단계 상태 머신 및 미등록 롤백 객체 삭제)는 DB 트랜잭션 밖에서 실행한다.

use std::collections::HashSet;

use serde_json::{json, Map, Value};

use super::capture_contracts::{
    assert_admission_enabled, is_valid_ordinal_str, parse_capture_base, parse_intent,
};
use super::capture_png::{
    canonicalize_review_preview_png, STUDIO_REVIEW_PREVIEW_MAX_BYTES,
    STUDIO_REVIEW_PREVIEW_VALIDATOR,
};
use super::multipart::parse_multipart_file_and_field;
use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, require_pg17_actor, with_no_store_err,
};
use super::{check_exact_keys, err_code, is_sha256_hex};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::canonical_sha256_pg;
use crate::pg_rw::studio_project_graph::capture_write::{
    assert_pending_capture_pg17, begin_delete_generated_ref_pg17, cancel_capture_pg17,
    capture_intent_key, capture_page_asset_id, complete_capture_pg17,
    complete_delete_generated_ref_pg17, delete_unreferenced_capture_asset_pg17,
    find_prepared_capture_pg17, is_derived_object_unregistered_pg17, list_capture_assets_pg17,
    parse_storage_object_spec, prepare_capture_pg17, register_capture_page_pg17,
    CaptureTerminalStatus, RegisterCapturePageInput,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::{
    CaptureStorageBackend, CONTRACT_PRIVATE_OBJECT_V2,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn map_capture_pg_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Forbidden(_) => with_no_store_err(err_code(
            403,
            "preview-access-denied",
            "원고 편집 또는 검수 권한이 필요해요.",
        )),
        PgRwError::NotFound(_) => with_no_store_err(err_code(
            404,
            "preview-source-unavailable",
            "작품 원고 또는 검수 대상을 찾을 수 없어요.",
        )),
        other => map_pg_err(other),
    }
}

pub(super) fn validate_complete_pages(
    obj: &Map<String, Value>,
    page_count: usize,
) -> Result<Vec<(usize, String)>, ApiError> {
    let arr = obj
        .get("pages")
        .and_then(Value::as_array)
        .filter(|a| a.len() == page_count)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("pages 길이가 pageCount와 일치해야 해요.")))?;
    let mut pages = Vec::with_capacity(page_count);
    let mut seen = HashSet::with_capacity(page_count);
    for (idx, item) in arr.iter().enumerate() {
        let p = item
            .as_object()
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("pages 항목은 JSON 객체여야 해요.")))?;
        check_exact_keys(p, &["ordinal", "sha256"]).map_err(with_no_store_err)?;
        let ord = p.get("ordinal").and_then(Value::as_u64).map(|v| v as usize);
        let sha = p.get("sha256").and_then(Value::as_str).unwrap_or("");
        if ord != Some(idx) || !is_sha256_hex(sha) || !seen.insert(sha.to_string()) {
            return Err(with_no_store_err(ApiError::bad_request(
                "pages 순서와 고유 해시가 올바르지 않아요.",
            )));
        }
        pages.push((idx, sha.to_string()));
    }
    Ok(pages)
}

#[allow(clippy::too_many_arguments)]
fn delete_generated_asset_best_effort(
    state: &CoreState,
    pool: &PgRwPool,
    storage: &CaptureStorageBackend,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    sha256: &str,
    write_context: Option<&Value>,
) -> bool {
    let Ok(plan) = begin_delete_generated_ref_pg17(
        pool,
        actor_id,
        work_id,
        asset_id,
        sha256,
        write_context.cloned(),
    ) else {
        return false;
    };
    if !plan.remote_delete_required {
        return true;
    }
    let obj_ref = json!({
        "contractVersion": CONTRACT_PRIVATE_OBJECT_V2,
        "providerId": plan.object.provider_id,
        "purpose": plan.object.purpose,
        "digest": plan.object.digest,
        "objectPath": plan.object.object_path,
        "byteLength": plan.object.byte_length,
        "contentType": plan.object.content_type,
    });
    if storage.delete_object(state, &obj_ref).is_err() {
        return false;
    }
    complete_delete_generated_ref_pg17(pool, plan).is_ok()
}

pub(super) fn handle_prepare(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    assert_admission_enabled().map_err(with_no_store_err)?;
    let obj = parse_json_object_no_store(req)?;
    let capture = parse_capture_base(&obj, false).map_err(with_no_store_err)?;
    let intent = prepare_capture_pg17(pool, &actor.id, capture).map_err(map_capture_pg_err)?;
    Ok(no_store_json(201, &intent))
}

pub(super) fn handle_upload_page(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_ordinal: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    assert_admission_enabled().map_err(with_no_store_err)?;
    let ordinal = is_valid_ordinal_str(raw_ordinal)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("페이지 순번(ordinal) 형식이 올바르지 않아요.")))?;
    let part = parse_multipart_file_and_field(
        req,
        "intent",
        8_192,
        STUDIO_REVIEW_PREVIEW_MAX_BYTES,
        "preview-byte-budget-exceeded",
        "preview-page-invalid",
    )
    .map_err(with_no_store_err)?;
    if part.file_mime != "image/png" {
        return Err(with_no_store_err(err_code(
            400,
            "preview-page-invalid",
            "프리뷰 페이지는 image/png 형식이어야 해요.",
        )));
    }
    let intent_val: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| with_no_store_err(ApiError::bad_request("intent JSON 형식이 올바르지 않아요.")))?;
    let intent = parse_intent(Some(&intent_val)).map_err(with_no_store_err)?;
    let page_count = intent.get("pageCount").and_then(Value::as_u64).unwrap_or(0) as usize;
    if ordinal >= page_count {
        return Err(with_no_store_err(err_code(
            400,
            "preview-page-invalid",
            "ordinal이 pageCount 범위를 벗어났어요.",
        )));
    }
    assert_pending_capture_pg17(pool, &actor.id, intent.clone()).map_err(map_capture_pg_err)?;

    let page_identity = format!("{}:{ordinal}", canonical_sha256_pg(&intent));
    let canonical =
        canonicalize_review_preview_png(&part.file_bytes, &page_identity).map_err(with_no_store_err)?;
    assert_pending_capture_pg17(pool, &actor.id, intent.clone()).map_err(map_capture_pg_err)?;

    let storage = CaptureStorageBackend::from_env()
        .filter(|b| b.provider_id_for("source").is_some() && b.provider_id_for("derived").is_some())
        .ok_or_else(|| {
            with_no_store_err(err_code(
                503,
                "preview-storage-unavailable",
                "프리뷰 오브젝트 저장소를 사용할 수 없어요.",
            ))
        })?;
    let work_id = intent.get("workId").and_then(Value::as_str).unwrap_or("").to_string();
    let intent_id = intent.get("intentId").and_then(Value::as_str).unwrap_or("");
    let key = capture_intent_key(&actor.id, &work_id, intent_id);
    let asset_id = capture_page_asset_id(&key, ordinal);
    let control = json!({
        "documentId": work_id,
        "operationId": asset_id,
        "labels": { "kind": "review-preview-page", "ordinal": ordinal },
    })
    .to_string();
    let src_val = storage
        .upload_immutable_v2(state, "source", &canonical.bytes, "image/png", &control)
        .map_err(|_| {
            with_no_store_err(err_code(
                503,
                "preview-storage-unavailable",
                "프리뷰 원본 업로드에 실패했어요.",
            ))
        })?;
    let src_spec = parse_storage_object_spec(&src_val, "source").map_err(map_capture_pg_err)?;

    let drv_val = match storage.upload_immutable_v2(
        state,
        "derived",
        &canonical.bytes,
        "image/png",
        &control,
    ) {
        Ok(v) => v,
        Err(_) => {
            return Err(with_no_store_err(err_code(
                503,
                "preview-storage-unavailable",
                "프리뷰 파생본 업로드에 실패했어요.",
            )));
        }
    };
    let drv_spec = match parse_storage_object_spec(&drv_val, "derived") {
        Ok(s) => s,
        Err(e) => {
            let _ = storage.delete_object(state, &drv_val);
            return Err(map_capture_pg_err(e));
        }
    };

    let write_context = intent.get("writeContext").cloned();
    let reg = register_capture_page_pg17(
        pool,
        &actor.id,
        RegisterCapturePageInput {
            intent,
            ordinal,
            asset_id: asset_id.clone(),
            bytes: canonical.bytes,
            sha256: canonical.sha256.clone(),
            width: canonical.width,
            height: canonical.height,
            source_object: src_spec,
            derived_object: drv_spec,
        },
    );
    if let Err(err) = reg {
        let deleted_registered = delete_generated_asset_best_effort(
            state,
            pool,
            &storage,
            &actor.id,
            &work_id,
            &asset_id,
            &canonical.sha256,
            write_context.as_ref(),
        );
        let _ = delete_unreferenced_capture_asset_pg17(
            pool,
            &actor.id,
            &work_id,
            &asset_id,
            &canonical.sha256,
            write_context,
        );
        if !deleted_registered
            && is_derived_object_unregistered_pg17(pool, &canonical.sha256).unwrap_or(false)
        {
            let _ = storage.delete_object(state, &drv_val);
        }
        return Err(map_capture_pg_err(err));
    }

    Ok(no_store_json(
        200,
        &json!({
            "ordinal": ordinal,
            "sha256": canonical.sha256,
            "width": canonical.width,
            "height": canonical.height,
        }),
    ))
}

pub(super) fn handle_complete(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    assert_admission_enabled().map_err(with_no_store_err)?;
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["intent", "pages"]).map_err(with_no_store_err)?;
    let intent = parse_intent(obj.get("intent")).map_err(with_no_store_err)?;
    let page_count = intent.get("pageCount").and_then(Value::as_u64).unwrap_or(0) as usize;
    let pages = validate_complete_pages(&obj, page_count)?;
    let status = complete_capture_pg17(
        pool,
        &actor.id,
        intent,
        pages,
        STUDIO_REVIEW_PREVIEW_VALIDATOR,
    )
    .map_err(map_capture_pg_err)?;
    let body = match status {
        CaptureTerminalStatus::Cancelled => json!({ "status": "cancelled" }),
        CaptureTerminalStatus::Completed(subject) => {
            json!({ "status": "completed", "subject": subject })
        }
    };
    Ok(no_store_json(201, &body))
}

pub(super) fn handle_cancel(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["intent"]).map_err(with_no_store_err)?;
    let intent_val = obj
        .get("intent")
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("intent가 필요해요.")))?;
    let intent = if let Ok(full) = parse_intent(Some(intent_val)) {
        full
    } else {
        let base_obj = intent_val
            .as_object()
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("intent는 JSON 객체여야 해요.")))?;
        let base = parse_capture_base(base_obj, false).map_err(with_no_store_err)?;
        match find_prepared_capture_pg17(pool, &actor.id, base).map_err(map_capture_pg_err)? {
            Some(found) => found,
            None => return Ok(no_store_json(201, &json!({ "status": "cancelled", "cleanupPending": false }))),
        }
    };
    let status = cancel_capture_pg17(pool, &actor.id, intent.clone()).map_err(map_capture_pg_err)?;
    if let CaptureTerminalStatus::Completed(subject) = status {
        return Ok(no_store_json(201, &json!({ "status": "completed", "subject": subject })));
    }
    let work_id = intent.get("workId").and_then(Value::as_str).unwrap_or("");
    let write_context = intent.get("writeContext");
    let assets = list_capture_assets_pg17(pool, &actor.id, intent.clone()).map_err(map_capture_pg_err)?;
    let storage = CaptureStorageBackend::from_env();
    let mut cleanup_pending = false;
    for asset in &assets {
        if asset.generated {
            let Some(ref backend) = storage else {
                cleanup_pending = true;
                continue;
            };
            if !delete_generated_asset_best_effort(
                state,
                pool,
                backend,
                &actor.id,
                work_id,
                &asset.asset_id,
                &asset.sha256,
                write_context,
            ) {
                cleanup_pending = true;
                continue;
            }
        }
        if delete_unreferenced_capture_asset_pg17(
            pool,
            &actor.id,
            work_id,
            &asset.asset_id,
            &asset.sha256,
            write_context.cloned(),
        )
        .is_err()
        {
            cleanup_pending = true;
        }
    }
    Ok(no_store_json(201, &json!({ "status": "cancelled", "cleanupPending": cleanup_pending })))
}
