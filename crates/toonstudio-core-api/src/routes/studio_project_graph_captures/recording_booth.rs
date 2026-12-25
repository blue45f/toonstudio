#![forbid(unsafe_code)]
//! 녹음부스 에셋(`/api/studio-project-graph/works/:workId/recording-booth-assets*`, 4 라우트).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::{
    delete_object_if_unreferenced, evict_booth_asset_slot, is_object_referenced,
    prune_booth_op_index, work_scoped_key, MAX_BOOTH_OP_INDEX, MAX_STORED_BOOTH_RECORDS,
};
use super::multipart::{parse_multipart_file_and_field, validate_booth_audio_mime};
use super::{
    canonical_json_string, canonical_sha256, check_exact_keys, err_code, is_sha256_hex,
    no_store_json, now_iso, parse_json_object, require_bounded_str, require_entity_id,
    resolve_actor, resolve_work_access, with_ledger, StudioProjectGraphCapturesLedger,
};

pub(super) const AUDIO_MAX_BYTES: usize = 5 * 1024 * 1024;
pub(super) const METADATA_MAX_BYTES: usize = 16_384;
const BOOTH_MAX_DURATION_MS: u64 = 300_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct BoothAssetRecord {
    pub id: String,
    pub work_id: String,
    pub author_user_id: String,
    pub name: String,
    pub booth_id: String,
    pub duration_ms: u64,
    pub content_type: String,
    pub byte_length: usize,
    pub sha256: String,
    pub object_ref: Value,
    pub request_hash: String,
    pub operation_id: String,
    pub created_at: String,
    pub deleted_at: Option<String>,
    pub delete_operation_id: Option<String>,
    #[serde(default)]
    pub seq: u64,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.recording_booth_assets.len() <= MAX_STORED_BOOTH_RECORDS
        && data.recording_booth_op_index.len() <= MAX_BOOTH_OP_INDEX
        && data.recording_booth_assets.iter().all(|(k, v)| {
            k == &work_scoped_key(&v.work_id, &v.id)
                && v.byte_length > 0
                && v.byte_length <= AUDIO_MAX_BYTES
                && is_sha256_hex(&v.sha256)
        })
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Post {
        return Ok(None);
    }
    match sub_l {
        ["works", _, "recording-booth-assets"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            create_booth_asset(state, ledger, req, ctx, work_id).map(Some)
        }
        ["works", _, "recording-booth-assets", "query"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            list_booth_assets(state, ledger, req, ctx, work_id).map(Some)
        }
        ["works", _, "recording-booth-assets", _, "read"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let asset_id = require_entity_id(sub_o[3], "assetId")?;
            read_booth_asset(state, ledger, ctx, work_id, asset_id).map(Some)
        }
        ["works", _, "recording-booth-assets", _, "delete"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let asset_id = require_entity_id(sub_o[3], "assetId")?;
            delete_booth_asset(state, ledger, req, ctx, work_id, asset_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn booth_view_json(rec: &BoothAssetRecord, actor_id: &str, can_manage: bool) -> Value {
    json!({
        "asset": {
            "contract": "studio-recording-booth-asset-v1",
            "id": rec.id,
            "workId": rec.work_id,
            "authorUserId": rec.author_user_id,
            "name": rec.name,
            "boothId": rec.booth_id,
            "durationMs": rec.duration_ms,
            "contentType": rec.content_type,
            "byteLength": rec.byte_length,
            "sha256": rec.sha256,
            "createdAt": rec.created_at,
            "deletedAt": rec.deleted_at,
        },
        "canDelete": rec.author_user_id == actor_id || can_manage,
    })
}

fn booth_unavailable() -> ApiError {
    err_code(
        503,
        "studio_recording_booth_asset_unavailable",
        "녹음부스 저장소를 사용할 수 없어요.",
    )
}

fn create_booth_asset(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let part = parse_multipart_file_and_field(
        req,
        "metadata",
        METADATA_MAX_BYTES,
        AUDIO_MAX_BYTES,
        "studio_recording_booth_asset_too_large",
        "studio_recording_booth_asset_file_required",
    )?;
    let meta: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| ApiError::bad_request("녹음부스 메타데이터 JSON이 올바르지 않아요."))?;
    let meta_obj = meta
        .as_object()
        .ok_or_else(|| ApiError::bad_request("녹음부스 메타데이터는 JSON 객체여야 해요."))?;
    check_exact_keys(
        meta_obj,
        &["operationId", "assetId", "name", "boothId", "durationMs"],
    )?;
    let op_id = require_bounded_str(meta_obj, "operationId", 1, 160)?;
    let asset_id = require_bounded_str(meta_obj, "assetId", 1, 160)?;
    let name = require_bounded_str(meta_obj, "name", 1, 160)?;
    let booth_id = require_bounded_str(meta_obj, "boothId", 1, 160)?;
    let duration_ms = meta_obj
        .get("durationMs")
        .and_then(Value::as_u64)
        .filter(|&d| (1..=BOOTH_MAX_DURATION_MS).contains(&d))
        .ok_or_else(|| ApiError::bad_request("durationMs 범위가 올바르지 않아요."))?;

    let content_type = validate_booth_audio_mime(&part.file_mime, &part.file_bytes)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.comment)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_recording_booth_asset_forbidden",
                "녹음부스 에셋 업로드 권한이 없어요.",
            )
        })?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(booth_unavailable)?;
    let sha256 = sha256_hex(&part.file_bytes);
    let byte_length = part.file_bytes.len();
    let control = json!({
        "documentId": work_id,
        "operationId": op_id,
        "labels": { "kind": "recording-booth-asset", "boothId": booth_id }
    })
    .to_string();
    let object_ref = storage
        .upload_immutable_v2(state, "derived", &part.file_bytes, content_type, &control)
        .map_err(|_| booth_unavailable())?;

    let input_canon = json!({
        "operationId": op_id,
        "assetId": asset_id,
        "name": name,
        "boothId": booth_id,
        "durationMs": duration_ms,
    });
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "input": input_canon,
        "contentType": content_type,
        "byteLength": byte_length,
        "sha256": sha256,
        "object": object_ref,
    }));

    let asset_key = work_scoped_key(work_id, &asset_id);
    let key = format!("{work_id}\0{}\0{op_id}", actor.id);
    let result = with_ledger(state, ledger, false, |data| {
        if let Some(prior_key) = data.recording_booth_op_index.get(&key) {
            if let Some(prior) = data.recording_booth_assets.get(prior_key) {
                if prior.request_hash != req_hash {
                    return Err(err_code(
                        409,
                        "studio_recording_booth_asset_idempotency",
                        "같은 operationId가 다른 녹음부스 요청에 이미 사용됐어요.",
                    ));
                }
                return Ok(json!({
                    "view": booth_view_json(prior, &actor.id, access.manage),
                    "replayed": true,
                }));
            }
        }
        if data.recording_booth_assets.contains_key(&asset_key) {
            return Err(err_code(
                409,
                "studio_recording_booth_asset_conflict",
                "같은 assetId의 녹음부스 에셋이 이미 존재해요.",
            ));
        }
        evict_booth_asset_slot(data)?;
        prune_booth_op_index(data);
        let seq = data.alloc_seq();
        let rec = BoothAssetRecord {
            id: asset_id,
            work_id: work_id.to_string(),
            author_user_id: actor.id.clone(),
            name,
            booth_id,
            duration_ms,
            content_type: content_type.to_string(),
            byte_length,
            sha256,
            object_ref: object_ref.clone(),
            request_hash: req_hash,
            operation_id: op_id,
            created_at: now_iso(),
            deleted_at: None,
            delete_operation_id: None,
            seq,
        };
        let resp = json!({
            "view": booth_view_json(&rec, &actor.id, access.manage),
            "replayed": false,
        });
        data.recording_booth_assets.insert(asset_key.clone(), rec);
        data.recording_booth_op_index.insert(key, asset_key);
        data.revision = data.revision.saturating_add(1);
        Ok(resp)
    });

    match result {
        Ok(val) => Ok(no_store_json(200, &val)),
        Err(err) => {
            let _ = delete_object_if_unreferenced(state, ledger, &storage, &object_ref);
            Err(err)
        }
    }
}

fn list_booth_assets(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &[])?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_recording_booth_asset_forbidden",
                "녹음부스 에셋 조회 권한이 없어요.",
            )
        })?;
    let items = with_ledger(state, ledger, true, |data| {
        let mut rows: Vec<&BoothAssetRecord> = data
            .recording_booth_assets
            .values()
            .filter(|r| r.work_id == work_id && r.deleted_at.is_none())
            .collect();
        rows.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        rows.truncate(100);
        Ok(rows
            .into_iter()
            .map(|r| booth_view_json(r, &actor.id, access.manage))
            .collect::<Vec<_>>())
    })?;
    Ok(no_store_json(200, &json!({ "items": items })))
}

fn read_booth_asset(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(booth_unavailable)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_recording_booth_asset_forbidden",
                "녹음부스 에셋 읽기 권한이 없어요.",
            )
        })?;
    let asset_key = work_scoped_key(work_id, asset_id);
    let load_one = || {
        with_ledger(state, ledger, true, |data| {
            data.recording_booth_assets
                .get(&asset_key)
                .filter(|r| r.work_id == work_id && r.id == asset_id && r.deleted_at.is_none())
                .cloned()
                .ok_or_else(|| {
                    err_code(
                        404,
                        "studio_recording_booth_asset_not_found",
                        "녹음부스 에셋을 찾을 수 없어요.",
                    )
                })
        })
    };
    let first = load_one()?;
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &first.object_ref, 300)
        .map_err(|_| booth_unavailable())?;
    let current = load_one()?;
    if current.sha256 != first.sha256
        || canonical_json_string(&current.object_ref) != canonical_json_string(&first.object_ref)
    {
        return Err(err_code(
            409,
            "studio_recording_booth_asset_changed_during_read",
            "읽는 도중 녹음부스 에셋이 변경됐어요.",
        ));
    }
    let mut body = booth_view_json(&current, &actor.id, access.manage);
    if let Some(m) = body.as_object_mut() {
        m.insert(
            "signedRead".into(),
            json!({ "url": url, "expiresAtEpochMs": expires_at_ms }),
        );
    }
    Ok(no_store_json(200, &body))
}

fn delete_booth_asset(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["operationId", "expectedSha256"])?;
    let op_id = require_bounded_str(&obj, "operationId", 1, 160)?;
    let expected_sha = obj
        .get("expectedSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("expectedSha256은 64자리 소문자 16진수여야 해요."))?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(booth_unavailable)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_recording_booth_asset_forbidden",
                "녹음부스 에셋 삭제 권한이 없어요.",
            )
        })?;

    let asset_key = work_scoped_key(work_id, asset_id);
    let now_ms = unix_timestamp_ms() as i64;
    let (view, object_ref, should_delete, replayed) = with_ledger(state, ledger, false, |data| {
        let existing = data
            .recording_booth_assets
            .get(&asset_key)
            .filter(|r| r.work_id == work_id && r.id == asset_id)
            .ok_or_else(|| {
                err_code(
                    404,
                    "studio_recording_booth_asset_not_found",
                    "녹음부스 에셋을 찾을 수 없어요.",
                )
            })?
            .clone();
        if existing.author_user_id != actor.id && !access.manage {
            return Err(err_code(
                403,
                "studio_recording_booth_asset_forbidden",
                "작성자 또는 관리자만 녹음부스 에셋을 삭제할 수 있어요.",
            ));
        }
        if existing.sha256 != expected_sha {
            return Err(err_code(
                409,
                "studio_recording_booth_asset_conflict",
                "에셋 해시가 일치하지 않아요.",
            ));
        }
        let replayed = if existing.deleted_at.is_some() {
            if existing.delete_operation_id.as_deref() != Some(op_id.as_str()) {
                return Err(err_code(
                    409,
                    "studio_recording_booth_asset_conflict",
                    "이미 다른 작업으로 삭제된 에셋이에요.",
                ));
            }
            true
        } else {
            if let Some(slot) = data.recording_booth_assets.get_mut(&asset_key) {
                slot.deleted_at = Some(now_iso());
                slot.delete_operation_id = Some(op_id.clone());
            }
            data.revision = data.revision.saturating_add(1);
            false
        };
        let updated = data.recording_booth_assets.get(&asset_key).expect("present");
        let view = booth_view_json(updated, &actor.id, access.manage);
        let obj_ref = updated.object_ref.clone();
        let should_delete = !is_object_referenced(data, &obj_ref, now_ms);
        Ok((view, obj_ref, should_delete, replayed))
    })?;

    if should_delete {
        delete_object_if_unreferenced(state, ledger, &storage, &object_ref)
            .map_err(|_| booth_unavailable())?;
    }
    let mut body = view;
    if let Some(m) = body.as_object_mut() {
        m.insert("replayed".into(), json!(replayed));
    }
    Ok(no_store_json(200, &body))
}
