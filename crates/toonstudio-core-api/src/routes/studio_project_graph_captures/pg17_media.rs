#![forbid(unsafe_code)]
//! `0090` 검수 음성 메모 · `0102` 녹음 부스 에셋(8개 라우트) PostgreSQL 17 직접 R/W 핸들러.
//!
//! - `objectPath`·`providerId`·`objectReference`·`requestHash`·`operationId`·`deleteOperationId`는
//!   공개 HTTP JSON에서 엄격히 제외한다.
//! - 외부 객체 저장소(R2) PUT 및 서명 URL 생성은 DB 트랜잭션 밖에서만 수행한다.
//! - **안전 주의:** `pg_rw::media_assets::{soft_delete_voice_note, soft_delete_booth_asset}`는
//!   내용 주소 경로(`sha256/{prefix}/{hex}`)에 대해 단일 테이블 참조 수만 계산하므로, 교차 테이블
//!   참조 집계가 추가될 때까지 물리 R2 `DELETE`는 호출하지 않는다(타 테이블 블롭 오삭제 방지).

use serde_json::{json, Value};

use super::multipart::{
    parse_multipart_file_and_field, validate_booth_audio_mime, validate_voice_note_audio_mime,
};
use super::pg17::{
    build_internal_object_ref, map_pg_err, no_store_json, parse_json_object_no_store,
    pg17_op_unavailable, require_pg17_actor, with_no_store_err,
};
use super::recording_booth::{AUDIO_MAX_BYTES, METADATA_MAX_BYTES};
use super::{
    canonical_sha256, check_exact_keys, err_code, is_sha256_hex, parse_capture_subject,
    require_bounded_str, require_entity_id,
};
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::media_assets::{
    self as pg_media, BoothAssetPublicView, CreateBoothAssetInput, CreateVoiceNoteInput,
    PrivateObjectRef, VoiceNotePublicView, MAX_BOOTH_DURATION_MS, MAX_VOICE_DURATION_MS,
    MAX_VOICE_RETENTION_DAYS,
};
use crate::pg_rw::PgRwPool;
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn voice_public_dto(v: &VoiceNotePublicView) -> Value {
    json!({
        "note": {
            "contract": "studio-review-voice-note-v1",
            "id": v.id,
            "workId": v.work_id,
            "subject": v.subject,
            "authorUserId": v.author_user_id,
            "title": v.title,
            "transcript": v.transcript,
            "durationMs": v.duration_ms,
            "contentType": v.content_type,
            "byteLength": v.byte_length,
            "sha256": v.sha256,
            "createdAt": v.created_at,
            "expiresAt": v.expires_at,
            "deletedAt": v.deleted_at,
        },
        "canDelete": v.can_delete,
    })
}

pub(super) fn booth_public_dto(v: &BoothAssetPublicView) -> Value {
    json!({
        "asset": {
            "contract": "studio-recording-booth-asset-v1",
            "id": v.id,
            "workId": v.work_id,
            "authorUserId": v.author_user_id,
            "name": v.name,
            "boothId": v.booth_id,
            "durationMs": v.duration_ms,
            "contentType": v.content_type,
            "byteLength": v.byte_length,
            "sha256": v.sha256,
            "createdAt": v.created_at,
            "deletedAt": v.deleted_at,
        },
        "canDelete": v.can_delete,
    })
}

fn booth_unavailable() -> ApiError {
    pg17_op_unavailable(
        "studio_recording_booth_asset_unavailable",
        "녹음부스 저장소를 사용할 수 없어요.",
    )
}

fn voice_unavailable() -> ApiError {
    pg17_op_unavailable(
        "studio_review_voice_note_unavailable",
        "음성 메모 저장소를 사용할 수 없어요.",
    )
}

fn object_refs_match(a: &PrivateObjectRef, b: &PrivateObjectRef) -> bool {
    a.provider_id == b.provider_id
        && a.purpose == b.purpose
        && a.digest == b.digest
        && a.object_path == b.object_path
        && a.content_type == b.content_type
        && a.byte_length == b.byte_length
}

fn safe_read_meta_json(id: &str, work_id: &str, obj: &PrivateObjectRef, url: String, exp: u64) -> Value {
    let sha = obj.digest.strip_prefix("sha256:").unwrap_or("");
    json!({
        "id": id,
        "workId": work_id,
        "contentType": obj.content_type,
        "byteLength": obj.byte_length,
        "sha256": sha,
        "signedRead": { "url": url, "expiresAtEpochMs": exp },
    })
}

pub(super) fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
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
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            create_booth_asset(state, pool, req, &actor.id, work_id).map(Some)
        }
        ["works", _, "recording-booth-assets", "query"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            list_booth_assets(pool, req, &actor.id, work_id).map(Some)
        }
        ["works", _, "recording-booth-assets", _, "read"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            let asset_id = require_entity_id(sub_o[3], "assetId").map_err(with_no_store_err)?;
            read_booth_asset(state, pool, &actor.id, work_id, asset_id).map(Some)
        }
        ["works", _, "recording-booth-assets", _, "delete"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            let asset_id = require_entity_id(sub_o[3], "assetId").map_err(with_no_store_err)?;
            delete_booth_asset(pool, req, &actor.id, work_id, asset_id).map(Some)
        }
        ["works", _, "review-voice-notes"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            create_voice_note(state, pool, req, &actor.id, work_id).map(Some)
        }
        ["works", _, "review-voice-notes", "query"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            list_voice_notes(pool, req, &actor.id, work_id).map(Some)
        }
        ["works", _, "review-voice-notes", _, "read"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            let note_id = require_entity_id(sub_o[3], "noteId").map_err(with_no_store_err)?;
            read_voice_note(state, pool, &actor.id, work_id, note_id).map(Some)
        }
        ["works", _, "review-voice-notes", _, "delete"] => {
            let actor = require_pg17_actor(ctx)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_no_store_err)?;
            let note_id = require_entity_id(sub_o[3], "noteId").map_err(with_no_store_err)?;
            delete_voice_note(pool, req, &actor.id, work_id, note_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn create_booth_asset(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let part = parse_multipart_file_and_field(
        req,
        "metadata",
        METADATA_MAX_BYTES,
        AUDIO_MAX_BYTES,
        "studio_recording_booth_asset_too_large",
        "studio_recording_booth_asset_file_required",
    )
    .map_err(with_no_store_err)?;
    let meta: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| with_no_store_err(ApiError::bad_request("녹음부스 메타데이터 JSON이 올바르지 않아요.")))?;
    let meta_obj = meta
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("녹음부스 메타데이터는 JSON 객체여야 해요.")))?;
    check_exact_keys(
        meta_obj,
        &["operationId", "assetId", "name", "boothId", "durationMs"],
    )
    .map_err(with_no_store_err)?;
    let op_id = require_bounded_str(meta_obj, "operationId", 1, 160).map_err(with_no_store_err)?;
    let asset_id = require_bounded_str(meta_obj, "assetId", 1, 160).map_err(with_no_store_err)?;
    let name = require_bounded_str(meta_obj, "name", 1, 160).map_err(with_no_store_err)?;
    let booth_id = require_bounded_str(meta_obj, "boothId", 1, 160).map_err(with_no_store_err)?;
    let duration_ms = meta_obj
        .get("durationMs")
        .and_then(Value::as_u64)
        .and_then(|d| i32::try_from(d).ok())
        .filter(|&d| (1..=MAX_BOOTH_DURATION_MS).contains(&d))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("durationMs 범위가 올바르지 않아요.")))?;
    let content_type =
        validate_booth_audio_mime(&part.file_mime, &part.file_bytes).map_err(with_no_store_err)?;
    let byte_length = i32::try_from(part.file_bytes.len())
        .map_err(|_| with_no_store_err(ApiError::bad_request("파일 크기가 허용 범위를 초과했어요.")))?;

    // 외부 R2 업로드 전에 comment 권한(활성·미삭제·미병합 계정 + 미삭제 작품)을 DB RO로 확인하고, 업로드는 DB 트랜잭션 밖에서 실행한다.
    pg_media::check_comment_access_ro(pool, actor_id, work_id).map_err(map_pg_err)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(booth_unavailable)?;
    let sha256 = sha256_hex(&part.file_bytes);
    let control = json!({
        "documentId": work_id,
        "operationId": op_id,
        "labels": { "kind": "recording-booth-asset", "boothId": booth_id }
    })
    .to_string();
    let object_ref = storage
        .upload_immutable_v2(state, "derived", &part.file_bytes, content_type, &control)
        .map_err(|_| booth_unavailable())?;
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "input": {
            "operationId": op_id,
            "assetId": asset_id,
            "name": name,
            "boothId": booth_id,
            "durationMs": duration_ms,
        },
        "contentType": content_type,
        "byteLength": byte_length,
        "sha256": sha256,
        "object": object_ref,
    }));

    // DB 실패 시에도 내용 주소 경로(sha256/...) 교차 테이블 참조 보호를 위해 블롭 즉시 삭제를 생략한다.
    let (view, replayed) = pg_media::create_booth_asset(
        pool,
        actor_id,
        CreateBoothAssetInput {
            asset_id,
            work_id: work_id.to_string(),
            name,
            booth_id,
            duration_ms,
            content_type: content_type.to_string(),
            byte_length,
            sha256,
            object_reference: object_ref,
            request_hash: req_hash,
            operation_id: op_id,
        },
    )
    .map_err(map_pg_err)?;
    Ok(no_store_json(
        200,
        &json!({ "view": booth_public_dto(&view), "replayed": replayed }),
    ))
}

fn list_booth_assets(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &[]).map_err(with_no_store_err)?;
    let rows = pg_media::list_booth_assets(pool, actor_id, work_id).map_err(map_pg_err)?;
    let items: Vec<Value> = rows.iter().map(booth_public_dto).collect();
    Ok(no_store_json(200, &json!({ "items": items })))
}

fn read_booth_asset(
    state: &CoreState,
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let storage = CaptureStorageBackend::from_env().ok_or_else(booth_unavailable)?;
    let first = pg_media::read_booth_asset_object_for_download(pool, actor_id, work_id, asset_id)
        .map_err(map_pg_err)?;
    let internal_ref = build_internal_object_ref(&first);
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &internal_ref, 300)
        .map_err(|_| booth_unavailable())?;
    let current = pg_media::read_booth_asset_object_for_download(pool, actor_id, work_id, asset_id)
        .map_err(map_pg_err)?;
    if !object_refs_match(&first, &current) {
        return Err(with_no_store_err(err_code(
            409,
            "studio_recording_booth_asset_changed_during_read",
            "읽는 도중 녹음부스 에셋이 변경됐어요.",
        )));
    }
    let body = pg_media::list_booth_assets(pool, actor_id, work_id)
        .ok()
        .and_then(|list| list.into_iter().find(|item| item.id == asset_id))
        .map(|view| {
            let mut dto = booth_public_dto(&view);
            if let Some(m) = dto.as_object_mut() {
                m.insert(
                    "signedRead".into(),
                    json!({ "url": url, "expiresAtEpochMs": expires_at_ms }),
                );
            }
            dto
        })
        .unwrap_or_else(|| safe_read_meta_json(asset_id, work_id, &current, url, expires_at_ms));
    Ok(no_store_json(200, &body))
}

fn delete_booth_asset(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["operationId", "expectedSha256"]).map_err(with_no_store_err)?;
    let op_id = require_bounded_str(&obj, "operationId", 1, 160).map_err(with_no_store_err)?;
    let expected_sha = obj
        .get("expectedSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "expectedSha256은 64자리 소문자 16진수여야 해요.",
            ))
        })?;
    let outcome = pg_media::soft_delete_booth_asset(
        pool,
        actor_id,
        work_id,
        asset_id,
        expected_sha,
        &op_id,
    )
    .map_err(map_pg_err)?;
    // `media_assets.rs`가 단일 테이블 참조 수만 세므로 물리 R2 DELETE는 보류한다.
    Ok(no_store_json(
        200,
        &json!({
            "id": asset_id,
            "workId": work_id,
            "deletedAt": outcome.deleted_at,
            "replayed": outcome.replayed,
            "objectDeleteDeferred": outcome.delete_object,
        }),
    ))
}

fn create_voice_note(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let part = parse_multipart_file_and_field(
        req,
        "metadata",
        METADATA_MAX_BYTES,
        AUDIO_MAX_BYTES,
        "studio_review_voice_note_too_large",
        "studio_review_voice_note_file_required",
    )
    .map_err(with_no_store_err)?;
    let meta: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| with_no_store_err(ApiError::bad_request("음성 메모 메타데이터 JSON이 올바르지 않아요.")))?;
    let meta_obj = meta
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("음성 메모 메타데이터는 JSON 객체여야 해요.")))?;
    for k in meta_obj.keys() {
        if !matches!(
            k.as_str(),
            "operationId"
                | "noteId"
                | "subject"
                | "title"
                | "transcript"
                | "durationMs"
                | "retentionDays"
        ) {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 메타데이터 필드가 포함됐어요.",
            )));
        }
    }
    let op_id = require_bounded_str(meta_obj, "operationId", 1, 160).map_err(with_no_store_err)?;
    let note_id = require_bounded_str(meta_obj, "noteId", 1, 160).map_err(with_no_store_err)?;
    let subject = parse_capture_subject(meta_obj.get("subject")).map_err(with_no_store_err)?;
    if subject.work_id != work_id {
        return Err(with_no_store_err(err_code(
            400,
            "studio_review_voice_note_invalid_source",
            "음성 메모 검수 대상이 현재 작품과 일치하지 않아요.",
        )));
    }
    let title = require_bounded_str(meta_obj, "title", 1, 160).map_err(with_no_store_err)?;
    let transcript =
        require_bounded_str(meta_obj, "transcript", 1, 4_000).map_err(with_no_store_err)?;
    let duration_ms = meta_obj
        .get("durationMs")
        .and_then(Value::as_u64)
        .and_then(|d| i32::try_from(d).ok())
        .filter(|&d| (1..=MAX_VOICE_DURATION_MS).contains(&d))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("durationMs 범위가 올바르지 않아요.")))?;
    let retention_days = match meta_obj.get("retentionDays") {
        None => 14i32,
        Some(v) => v
            .as_u64()
            .and_then(|d| i32::try_from(d).ok())
            .filter(|&d| (1..=MAX_VOICE_RETENTION_DAYS).contains(&d))
            .ok_or_else(|| {
                with_no_store_err(ApiError::bad_request(
                    "retentionDays는 1~30 사이 정수여야 해요.",
                ))
            })?,
    };
    let content_type =
        validate_voice_note_audio_mime(&part.file_mime, &part.file_bytes).map_err(with_no_store_err)?;
    let byte_length = i32::try_from(part.file_bytes.len())
        .map_err(|_| with_no_store_err(ApiError::bad_request("파일 크기가 허용 범위를 초과했어요.")))?;

    // 외부 R2 업로드 전에 comment 권한(활성·미삭제·미병합 계정 + 미삭제 작품)을 DB RO로 확인한다.
    pg_media::check_comment_access_ro(pool, actor_id, work_id).map_err(map_pg_err)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let sha256 = sha256_hex(&part.file_bytes);
    let control = json!({
        "documentId": work_id,
        "operationId": op_id,
        "labels": {
            "kind": "review-voice-note",
            "reviewId": subject.review_id,
            "revisionId": subject.revision_id,
        }
    })
    .to_string();
    let object_ref = storage
        .upload_immutable_v2(state, "derived", &part.file_bytes, content_type, &control)
        .map_err(|_| voice_unavailable())?;
    let subject_json = subject.to_json();
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "input": {
            "operationId": op_id,
            "noteId": note_id,
            "subject": subject_json,
            "title": title,
            "transcript": transcript,
            "durationMs": duration_ms,
            "retentionDays": retention_days,
        },
        "contentType": content_type,
        "byteLength": byte_length,
        "sha256": sha256,
        "object": object_ref,
    }));

    let (view, replayed) = pg_media::create_voice_note(
        pool,
        actor_id,
        CreateVoiceNoteInput {
            note_id,
            work_id: work_id.to_string(),
            review_id: subject.review_id,
            revision_id: subject.revision_id,
            root_graph_hash: subject.root_graph_hash,
            subject: subject_json,
            title,
            transcript,
            duration_ms,
            content_type: content_type.to_string(),
            byte_length,
            sha256,
            object_reference: object_ref,
            request_hash: req_hash,
            operation_id: op_id,
            retention_days,
        },
    )
    .map_err(map_pg_err)?;
    Ok(no_store_json(
        200,
        &json!({ "view": voice_public_dto(&view), "replayed": replayed }),
    ))
}

fn list_voice_notes(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["subject"]).map_err(with_no_store_err)?;
    let subject = parse_capture_subject(obj.get("subject")).map_err(with_no_store_err)?;
    if subject.work_id != work_id {
        return Err(with_no_store_err(err_code(
            400,
            "studio_review_voice_note_invalid_source",
            "음성 메모 검수 대상이 현재 작품과 일치하지 않아요.",
        )));
    }
    let rows = pg_media::list_voice_notes(
        pool,
        actor_id,
        work_id,
        &subject.review_id,
        &subject.revision_id,
        &subject.root_graph_hash,
    )
    .map_err(map_pg_err)?;
    let items: Vec<Value> = rows.iter().map(voice_public_dto).collect();
    Ok(no_store_json(200, &json!({ "items": items })))
}

fn read_voice_note(
    state: &CoreState,
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    note_id: &str,
) -> Result<HttpResponse, ApiError> {
    let storage = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let first = pg_media::read_voice_note_object_for_download(pool, actor_id, work_id, note_id)
        .map_err(map_pg_err)?;
    let internal_ref = build_internal_object_ref(&first);
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &internal_ref, 300)
        .map_err(|_| voice_unavailable())?;
    let current = pg_media::read_voice_note_object_for_download(pool, actor_id, work_id, note_id)
        .map_err(map_pg_err)?;
    if !object_refs_match(&first, &current) {
        return Err(with_no_store_err(err_code(
            409,
            "studio_review_voice_note_changed_during_read",
            "읽는 도중 음성 메모가 변경됐어요.",
        )));
    }
    Ok(no_store_json(
        200,
        &safe_read_meta_json(note_id, work_id, &current, url, expires_at_ms),
    ))
}

fn delete_voice_note(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
    note_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["operationId", "expectedSha256"]).map_err(with_no_store_err)?;
    let op_id = require_bounded_str(&obj, "operationId", 1, 160).map_err(with_no_store_err)?;
    let expected_sha = obj
        .get("expectedSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "expectedSha256은 64자리 소문자 16진수여야 해요.",
            ))
        })?;
    let outcome = pg_media::soft_delete_voice_note(
        pool,
        actor_id,
        work_id,
        note_id,
        expected_sha,
        &op_id,
    )
    .map_err(map_pg_err)?;
    // `media_assets.rs`가 단일 테이블 참조 수만 세므로 물리 R2 DELETE는 보류한다.
    Ok(no_store_json(
        200,
        &json!({
            "id": note_id,
            "workId": work_id,
            "deletedAt": outcome.deleted_at,
            "replayed": outcome.replayed,
            "objectDeleteDeferred": outcome.delete_object,
        }),
    ))
}
