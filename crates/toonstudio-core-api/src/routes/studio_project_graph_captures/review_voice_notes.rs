#![forbid(unsafe_code)]
//! 검수 음성 메모(`/api/studio-project-graph/works/:workId/review-voice-notes*`, 4 라우트).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::{
    delete_object_if_unreferenced, evict_voice_note_slot, is_object_referenced,
    prune_voice_op_index, work_scoped_key, MAX_STORED_VOICE_RECORDS, MAX_VOICE_OP_INDEX,
};
use super::multipart::{parse_multipart_file_and_field, validate_voice_note_audio_mime};
use super::recording_booth::{AUDIO_MAX_BYTES, METADATA_MAX_BYTES};
use super::{
    canonical_json_string, canonical_sha256, check_exact_keys, err_code, is_sha256_hex,
    no_store_json, now_iso, parse_capture_subject, parse_json_object, require_bounded_str,
    require_entity_id, resolve_actor, resolve_live_review_approval, resolve_work_access,
    with_ledger, CaptureSubject, StudioProjectGraphCapturesLedger,
};

const VOICE_MAX_DURATION_MS: u64 = 120_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct VoiceNoteRecord {
    pub id: String,
    pub work_id: String,
    pub subject: CaptureSubject,
    pub author_user_id: String,
    pub title: String,
    pub transcript: String,
    pub duration_ms: u64,
    pub content_type: String,
    pub byte_length: usize,
    pub sha256: String,
    pub object_ref: Value,
    pub request_hash: String,
    pub operation_id: String,
    pub created_at: String,
    pub expires_at: String,
    pub deleted_at: Option<String>,
    pub delete_operation_id: Option<String>,
    #[serde(default)]
    pub seq: u64,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.review_voice_notes.len() <= MAX_STORED_VOICE_RECORDS
        && data.review_voice_note_op_index.len() <= MAX_VOICE_OP_INDEX
        && data.review_voice_notes.iter().all(|(k, v)| {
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
        ["works", _, "review-voice-notes"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            create_voice_note(state, ledger, req, ctx, work_id).map(Some)
        }
        ["works", _, "review-voice-notes", "query"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            list_voice_notes(state, ledger, req, ctx, work_id).map(Some)
        }
        ["works", _, "review-voice-notes", _, "read"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let note_id = require_entity_id(sub_o[3], "noteId")?;
            read_voice_note(state, ledger, ctx, work_id, note_id).map(Some)
        }
        ["works", _, "review-voice-notes", _, "delete"] => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let note_id = require_entity_id(sub_o[3], "noteId")?;
            delete_voice_note(state, ledger, req, ctx, work_id, note_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn voice_view_json(rec: &VoiceNoteRecord, actor_id: &str, can_manage: bool) -> Value {
    json!({
        "note": {
            "contract": "studio-review-voice-note-v1",
            "id": rec.id,
            "subject": rec.subject.to_json(),
            "authorUserId": rec.author_user_id,
            "title": rec.title,
            "transcript": rec.transcript,
            "durationMs": rec.duration_ms,
            "contentType": rec.content_type,
            "byteLength": rec.byte_length,
            "sha256": rec.sha256,
            "createdAt": rec.created_at,
            "expiresAt": rec.expires_at,
            "deletedAt": rec.deleted_at,
        },
        "canDelete": rec.author_user_id == actor_id || can_manage,
    })
}

fn voice_unavailable() -> ApiError {
    err_code(
        503,
        "studio_review_voice_note_unavailable",
        "음성 메모 저장소를 사용할 수 없어요.",
    )
}

fn verify_voice_note_subject(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    actor_id: &str,
    work_id: &str,
    subject: &CaptureSubject,
) -> Result<(), ApiError> {
    if subject.work_id != work_id {
        return Err(err_code(
            400,
            "studio_review_voice_note_invalid_source",
            "음성 메모 검수 대상이 현재 작품과 일치하지 않아요.",
        ));
    }
    let exists = with_ledger(state, ledger, true, |data| {
        Ok(data
            .attested_captures
            .get(&subject.review_id)
            .is_some_and(|c| &c.subject == subject))
    })?;
    if !exists {
        return Err(err_code(
            400,
            "studio_review_voice_note_invalid_source",
            "검증된 검수 캡처를 찾을 수 없어요.",
        ));
    }
    if let Some(live) = resolve_live_review_approval(state, subject, actor_id)? {
        if live.status == "cancelled" {
            return Err(err_code(
                400,
                "studio_review_voice_note_invalid_source",
                "취소된 검수에는 음성 메모를 연결할 수 없어요.",
            ));
        }
    }
    Ok(())
}

fn create_voice_note(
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
        "studio_review_voice_note_too_large",
        "studio_review_voice_note_file_required",
    )?;
    let meta: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| ApiError::bad_request("음성 메모 메타데이터 JSON이 올바르지 않아요."))?;
    let meta_obj = meta
        .as_object()
        .ok_or_else(|| ApiError::bad_request("음성 메모 메타데이터는 JSON 객체여야 해요."))?;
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
            return Err(ApiError::bad_request("허용되지 않은 메타데이터 필드가 포함됐어요."));
        }
    }
    let op_id = require_bounded_str(meta_obj, "operationId", 1, 160)?;
    let note_id = require_bounded_str(meta_obj, "noteId", 1, 160)?;
    let subject = parse_capture_subject(meta_obj.get("subject"))?;
    let title = require_bounded_str(meta_obj, "title", 1, 160)?;
    let transcript = require_bounded_str(meta_obj, "transcript", 1, 4_000)?;
    let duration_ms = meta_obj
        .get("durationMs")
        .and_then(Value::as_u64)
        .filter(|&d| (1..=VOICE_MAX_DURATION_MS).contains(&d))
        .ok_or_else(|| ApiError::bad_request("durationMs 범위가 올바르지 않아요."))?;
    let retention_days = match meta_obj.get("retentionDays") {
        None => 14u64,
        Some(v) => v
            .as_u64()
            .filter(|&d| (1..=30).contains(&d))
            .ok_or_else(|| ApiError::bad_request("retentionDays는 1~30 사이 정수여야 해요."))?,
    };

    let content_type = validate_voice_note_audio_mime(&part.file_mime, &part.file_bytes)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.comment)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_review_voice_note_forbidden",
                "음성 메모 작성 권한이 없어요.",
            )
        })?;
    verify_voice_note_subject(state, ledger, &actor.id, work_id, &subject)?;

    let storage = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let sha256 = sha256_hex(&part.file_bytes);
    let byte_length = part.file_bytes.len();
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

    let input_canon = json!({
        "operationId": op_id,
        "noteId": note_id,
        "subject": subject.to_json(),
        "title": title,
        "transcript": transcript,
        "durationMs": duration_ms,
        "retentionDays": retention_days,
    });
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "input": input_canon,
        "contentType": content_type,
        "byteLength": byte_length,
        "sha256": sha256,
        "object": object_ref,
    }));

    let now_ms = unix_timestamp_ms();
    let note_key = work_scoped_key(work_id, &note_id);
    let key = format!("{work_id}\0{}\0{op_id}", actor.id);
    let result = with_ledger(state, ledger, false, |data| {
        if let Some(prior_key) = data.review_voice_note_op_index.get(&key) {
            if let Some(prior) = data.review_voice_notes.get(prior_key) {
                if prior.request_hash != req_hash {
                    return Err(err_code(
                        409,
                        "studio_review_voice_note_idempotency",
                        "같은 operationId가 다른 음성 메모 요청에 이미 사용됐어요.",
                    ));
                }
                return Ok(json!({
                    "view": voice_view_json(prior, &actor.id, access.manage),
                    "replayed": true,
                }));
            }
        }
        if data.review_voice_notes.contains_key(&note_key) {
            return Err(err_code(
                409,
                "studio_review_voice_note_conflict",
                "같은 noteId의 음성 메모가 이미 존재해요.",
            ));
        }
        evict_voice_note_slot(data, now_ms as i64)?;
        prune_voice_op_index(data, now_ms as i64);
        let seq = data.alloc_seq();
        let created_at = format_iso8601_utc(now_ms);
        let expires_at = format_iso8601_utc(now_ms.saturating_add(retention_days * 86_400_000));
        let rec = VoiceNoteRecord {
            id: note_id,
            work_id: work_id.to_string(),
            subject,
            author_user_id: actor.id.clone(),
            title,
            transcript,
            duration_ms,
            content_type: content_type.to_string(),
            byte_length,
            sha256,
            object_ref: object_ref.clone(),
            request_hash: req_hash,
            operation_id: op_id,
            created_at,
            expires_at,
            deleted_at: None,
            delete_operation_id: None,
            seq,
        };
        let resp = json!({
            "view": voice_view_json(&rec, &actor.id, access.manage),
            "replayed": false,
        });
        data.review_voice_notes.insert(note_key.clone(), rec);
        data.review_voice_note_op_index.insert(key, note_key);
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

fn list_voice_notes(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["subject"])?;
    let subject = parse_capture_subject(obj.get("subject"))?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_review_voice_note_forbidden",
                "음성 메모 조회 권한이 없어요.",
            )
        })?;
    verify_voice_note_subject(state, ledger, &actor.id, work_id, &subject)?;

    let now_ms = unix_timestamp_ms() as i64;
    let now_str = format_iso8601_utc(now_ms as u64);
    let (items, to_delete) = with_ledger(state, ledger, false, |data| {
        let mut expired_ids = Vec::new();
        for (id, rec) in &data.review_voice_notes {
            if rec.deleted_at.is_none()
                && parse_iso8601_ms(&rec.expires_at).is_some_and(|exp| exp <= now_ms)
            {
                expired_ids.push(id.clone());
                if expired_ids.len() >= 20 {
                    break;
                }
            }
        }
        let mut candidates = Vec::new();
        for key in expired_ids {
            if let Some(rec) = data.review_voice_notes.get_mut(&key) {
                rec.deleted_at = Some(now_str.clone());
                rec.delete_operation_id = Some(format!("retention:{}", rec.id));
                candidates.push(rec.object_ref.clone());
            }
        }
        if !candidates.is_empty() {
            data.revision = data.revision.saturating_add(1);
        }
        let to_delete: Vec<Value> = candidates
            .into_iter()
            .filter(|o| !is_object_referenced(data, o, now_ms))
            .collect();

        let mut rows: Vec<&VoiceNoteRecord> = data
            .review_voice_notes
            .values()
            .filter(|r| {
                r.work_id == work_id
                    && r.subject.review_id == subject.review_id
                    && r.subject.revision_id == subject.revision_id
                    && r.subject.root_graph_hash == subject.root_graph_hash
                    && r.deleted_at.is_none()
                    && parse_iso8601_ms(&r.expires_at).is_some_and(|exp| exp > now_ms)
            })
            .collect();
        rows.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        rows.truncate(100);
        let items = rows
            .into_iter()
            .map(|r| voice_view_json(r, &actor.id, access.manage))
            .collect::<Vec<_>>();
        Ok((items, to_delete))
    })?;

    if !to_delete.is_empty() {
        if let Some(storage) = CaptureStorageBackend::from_env() {
            for obj_ref in to_delete {
                let _ = delete_object_if_unreferenced(state, ledger, &storage, &obj_ref);
            }
        }
    }
    Ok(no_store_json(200, &json!({ "items": items })))
}

fn read_voice_note(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    note_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_review_voice_note_forbidden",
                "음성 메모 읽기 권한이 없어요.",
            )
        })?;
    let note_key = work_scoped_key(work_id, note_id);
    let load_live = || -> Result<VoiceNoteRecord, ApiError> {
        let now_ms = unix_timestamp_ms() as i64;
        let rec = with_ledger(state, ledger, true, |data| {
            data.review_voice_notes
                .get(&note_key)
                .filter(|r| {
                    r.work_id == work_id
                        && r.id == note_id
                        && r.deleted_at.is_none()
                        && parse_iso8601_ms(&r.expires_at).is_some_and(|exp| exp > now_ms)
                })
                .cloned()
                .ok_or_else(|| {
                    err_code(
                        404,
                        "studio_review_voice_note_not_found",
                        "음성 메모를 찾을 수 없어요.",
                    )
                })
        })?;
        verify_voice_note_subject(state, ledger, &actor.id, work_id, &rec.subject)?;
        Ok(rec)
    };
    let first = load_live()?;
    let (url, expires_at_ms) = storage
        .signed_read_url_v2(state, &first.object_ref, 300)
        .map_err(|_| voice_unavailable())?;
    let current = load_live()?;
    if current.sha256 != first.sha256
        || canonical_json_string(&current.object_ref) != canonical_json_string(&first.object_ref)
    {
        return Err(err_code(
            409,
            "studio_review_voice_note_changed_during_read",
            "읽는 도중 음성 메모가 변경됐어요.",
        ));
    }
    let mut body = voice_view_json(&current, &actor.id, access.manage);
    if let Some(m) = body.as_object_mut() {
        m.insert(
            "signedRead".into(),
            json!({ "url": url, "expiresAtEpochMs": expires_at_ms }),
        );
    }
    Ok(no_store_json(200, &body))
}

fn delete_voice_note(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    note_id: &str,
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
    let storage = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let access = resolve_work_access(state, &actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| {
            err_code(
                403,
                "studio_review_voice_note_forbidden",
                "음성 메모 삭제 권한이 없어요.",
            )
        })?;

    let note_key = work_scoped_key(work_id, note_id);
    let now_ms = unix_timestamp_ms() as i64;
    let (view, object_ref, should_delete, replayed) = with_ledger(state, ledger, false, |data| {
        let existing = data
            .review_voice_notes
            .get(&note_key)
            .filter(|r| r.work_id == work_id && r.id == note_id)
            .ok_or_else(|| {
                err_code(
                    404,
                    "studio_review_voice_note_not_found",
                    "음성 메모를 찾을 수 없어요.",
                )
            })?
            .clone();
        if existing.author_user_id != actor.id && !access.manage {
            return Err(err_code(
                403,
                "studio_review_voice_note_forbidden",
                "작성자 또는 관리자만 음성 메모를 삭제할 수 있어요.",
            ));
        }
        if existing.sha256 != expected_sha {
            return Err(err_code(
                409,
                "studio_review_voice_note_conflict",
                "음성 메모 해시가 일치하지 않아요.",
            ));
        }
        let replayed = if existing.deleted_at.is_some() {
            if existing.delete_operation_id.as_deref() != Some(op_id.as_str()) {
                return Err(err_code(
                    409,
                    "studio_review_voice_note_conflict",
                    "이미 다른 작업으로 삭제된 음성 메모예요.",
                ));
            }
            true
        } else {
            if let Some(slot) = data.review_voice_notes.get_mut(&note_key) {
                slot.deleted_at = Some(now_iso());
                slot.delete_operation_id = Some(op_id.clone());
            }
            data.revision = data.revision.saturating_add(1);
            false
        };
        let updated = data.review_voice_notes.get(&note_key).expect("present");
        let view = voice_view_json(updated, &actor.id, access.manage);
        let obj_ref = updated.object_ref.clone();
        let should_delete = !is_object_referenced(data, &obj_ref, now_ms);
        Ok((view, obj_ref, should_delete, replayed))
    })?;

    if should_delete {
        delete_object_if_unreferenced(state, ledger, &storage, &object_ref)
            .map_err(|_| voice_unavailable())?;
    }
    let mut body = view;
    if let Some(m) = body.as_object_mut() {
        m.insert("replayed".into(), json!(replayed));
    }
    Ok(no_store_json(200, &body))
}
