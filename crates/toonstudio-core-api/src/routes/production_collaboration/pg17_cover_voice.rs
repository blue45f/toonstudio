#![forbid(unsafe_code)]
//! PG17 직접 연동: 표지 준비(1개) · 회차 검수 음성 해설(4개) = 5개 라우트.
//!
//! - 음성 해설 오브젝트 참조는 `toonspectrum.private-object-storage.v2` 및 비어 있지 않은 `providerId`만 허용한다.
//! - 외부 오브젝트 업로드/서명 URL 발급은 DB 트랜잭션 바깥에서 수행한다.
//! - **안전 주의:** `pg_rw::production_collaboration::voice_commentary`는 내용 주소 경로
//!   (`sha256/{prefix}/{hex}`)에 대해 단일 테이블 참조 수만 계산하므로, 교차 테이블 참조 집계가
//!   추가될 때까지 물리 R2 `DELETE`는 호출하지 않는다(타 테이블 블롭 오삭제 방지).
//! - 응답 JSON에는 `objectPath`, `providerId`, `objectReference`, `requestHash`, `operationId`를 포함하지 않는다.

use serde_json::{json, Value};

use crate::crypto::{base64_encode, format_iso8601_utc, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::projects as pg_projects;
use crate::pg_rw::production_collaboration::voice_commentary::{
    self as pg_voice, CreateVoiceCommentaryInput, StoredVoiceObjectRef, OBJECT_CONTRACT_VERSION,
};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::cover_and_voice::{
    coded_err, cover_invalid, parse_multipart, parse_voice_metadata, require_empty_obj,
    validate_audio, voice_unavailable, VoiceDeleteDto, MAX_COVER_DATA_URL_CHARS, MAX_UPLOAD_BYTES,
    SIGNED_READ_TTL_SECS,
};
use super::cover_jpeg_decoder::decode_jpeg_oriented;
use super::cover_png_codec::{decode_png, encode_png_rgba, resize_cover, MAX_COVER_EDGE};
use super::ledger::now_ms;
use super::pg17::{
    map_pg_rw_err, parse_strict_json_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool,
};

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, segs) {
        (HttpMethod::Post, [pr_kw, pid, cv_kw, prep_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && cv_kw.eq_ignore_ascii_case("cover")
                && prep_kw.eq_ignore_ascii_case("prepare") =>
        {
            prepare_project_cover(state, req, ctx, pid).map(Some)
        }
        (HttpMethod::Post, [pr_kw, pid, ep_kw, eid, vc_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && ep_kw.eq_ignore_ascii_case("episodes")
                && vc_kw.eq_ignore_ascii_case("voice-commentaries") =>
        {
            create_voice_commentary(state, req, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Post, [pr_kw, pid, ep_kw, eid, vc_kw, q_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && ep_kw.eq_ignore_ascii_case("episodes")
                && vc_kw.eq_ignore_ascii_case("voice-commentaries")
                && q_kw.eq_ignore_ascii_case("query") =>
        {
            query_voice_commentaries(state, req, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Post, [pr_kw, pid, ep_kw, eid, vc_kw, tid, rd_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && ep_kw.eq_ignore_ascii_case("episodes")
                && vc_kw.eq_ignore_ascii_case("voice-commentaries")
                && rd_kw.eq_ignore_ascii_case("read") =>
        {
            read_voice_commentary(state, req, ctx, pid, eid, tid).map(Some)
        }
        (HttpMethod::Post, [pr_kw, pid, ep_kw, eid, vc_kw, tid, del_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && ep_kw.eq_ignore_ascii_case("episodes")
                && vc_kw.eq_ignore_ascii_case("voice-commentaries")
                && del_kw.eq_ignore_ascii_case("delete") =>
        {
            delete_voice_commentary(state, req, ctx, pid, eid, tid).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn parse_v2_voice_object_ref(val: &Value) -> Result<StoredVoiceObjectRef, ApiError> {
    let ver = val.get("contractVersion").and_then(Value::as_str).unwrap_or("");
    if ver != OBJECT_CONTRACT_VERSION {
        return Err(private_no_store_err(voice_unavailable()));
    }
    let non_empty = |k: &str| {
        val.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or_else(|| private_no_store_err(voice_unavailable()))
    };
    let provider_id = non_empty("providerId")?;
    let purpose = non_empty("purpose")?;
    if purpose != "derived" {
        return Err(private_no_store_err(voice_unavailable()));
    }
    let digest = non_empty("digest")?;
    let object_path = non_empty("objectPath")?;
    let content_type = non_empty("contentType")?;
    let byte_raw = val
        .get("byteLength")
        .and_then(Value::as_i64)
        .filter(|&n| n > 0 && n <= pg_voice::MAX_VOICE_BYTES as i64)
        .ok_or_else(|| private_no_store_err(voice_unavailable()))?;
    let byte_length =
        i32::try_from(byte_raw).map_err(|_| private_no_store_err(voice_unavailable()))?;
    Ok(StoredVoiceObjectRef {
        provider_id,
        purpose,
        digest,
        object_path,
        content_type,
        byte_length,
    })
}

fn stored_ref_to_v2_json(obj: &StoredVoiceObjectRef) -> Value {
    json!({
        "contractVersion": OBJECT_CONTRACT_VERSION,
        "providerId": obj.provider_id,
        "purpose": obj.purpose,
        "digest": obj.digest,
        "objectPath": obj.object_path,
        "contentType": obj.content_type,
        "byteLength": obj.byte_length,
    })
}

fn assert_episode_exists(agg: &Value, episode_id: &str) -> Result<(), ApiError> {
    let found = agg["episodes"].as_array().is_some_and(|eps| {
        eps.iter().any(|e| e["episodeId"].as_str() == Some(episode_id))
    });
    if !found {
        return Err(private_no_store_err(coded_err(
            400,
            "Bad Request",
            "production_voice_commentary_invalid_source",
            "프로젝트에 등록된 회차가 아니에요.",
        )));
    }
    Ok(())
}

fn prepare_project_cover(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let rec = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    if !rec.access.edit {
        return Err(private_no_store_err(ApiError::forbidden(
            "이 제작 프로젝트를 변경할 권한이 없어요.",
        )));
    }

    let parts = parse_multipart(req, 1).map_err(private_no_store_err)?;
    let part = parts
        .into_iter()
        .next()
        .filter(|p| p.name == "file" && p.has_filename)
        .ok_or_else(|| {
            private_no_store_err(coded_err(
                400,
                "Bad Request",
                "production_project_cover_file_required",
                "단일 표지 파일(file)이 필요해요.",
            ))
        })?;
    if part.body.is_empty() {
        return Err(private_no_store_err(coded_err(
            400,
            "Bad Request",
            "production_project_cover_file_required",
            "표지 파일이 비어 있어요.",
        )));
    }
    if part.body.len() > MAX_UPLOAD_BYTES {
        return Err(private_no_store_err(coded_err(
            413,
            "Payload Too Large",
            "production_project_cover_too_large",
            "표지 파일은 5MiB 이하여야 해요.",
        )));
    }
    if part.mime != "image/png" && part.mime != "image/jpeg" {
        return Err(private_no_store_err(coded_err(
            415,
            "Unsupported Media Type",
            "production_project_cover_media_type",
            "PNG 또는 JPEG 표지 이미지만 지원해요.",
        )));
    }
    let decoded = if part.mime == "image/png" {
        decode_png(&part.body).map_err(|_| private_no_store_err(cover_invalid()))?
    } else {
        decode_jpeg_oriented(&part.body).map_err(|_| private_no_store_err(cover_invalid()))?
    };
    let resized = resize_cover(&decoded, MAX_COVER_EDGE);
    let encoded = encode_png_rgba(&resized);
    let cover_url = format!("data:image/png;base64,{}", base64_encode(&encoded));
    if cover_url.len() > MAX_COVER_DATA_URL_CHARS {
        return Err(private_no_store_err(cover_invalid()));
    }
    Ok(private_no_store_json(
        200,
        &json!({
            "coverImageUrl": cover_url,
            "width": resized.width,
            "height": resized.height,
            "byteSize": encoded.len(),
            "mimeType": "image/png",
        }),
    ))
}

fn create_voice_commentary(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    // 멀티파트 파싱 전에 프로젝트 접근·comment 권한 및 회차 소속을 검증한다.
    let rec = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    if !rec.access.comment {
        return Err(private_no_store_err(coded_err(
            403,
            "Forbidden",
            "production_voice_commentary_forbidden",
            "음성 해설을 등록할 권한이 없어요.",
        )));
    }
    assert_episode_exists(&rec.aggregate, &episode_id)?;

    let parts = parse_multipart(req, 2).map_err(private_no_store_err)?;
    let (mut meta_part, mut audio_part) = (None, None);
    for p in parts {
        match p.name.as_str() {
            "metadata" if !p.has_filename && meta_part.is_none() => meta_part = Some(p),
            "audio" if p.has_filename && audio_part.is_none() => audio_part = Some(p),
            _ => {
                return Err(private_no_store_err(ApiError::bad_request(
                    "허용되지 않은 음성 해설 업로드 파트예요.",
                )))
            }
        }
    }
    let meta = meta_part.ok_or_else(|| {
        private_no_store_err(ApiError::bad_request("metadata 파트가 필요해요."))
    })?;
    let audio = audio_part.ok_or_else(|| {
        private_no_store_err(ApiError::bad_request("audio 파트가 필요해요."))
    })?;
    let (operation_id, retention_days, _track_id, track_ep_id, track_val) =
        parse_voice_metadata(&meta.body).map_err(private_no_store_err)?;
    if track_ep_id != episode_id {
        return Err(private_no_store_err(ApiError::bad_request(
            "경로의 회차 ID와 메타데이터의 episodeId가 일치하지 않아요.",
        )));
    }
    let content_type = validate_audio(&audio.mime, &audio.body).map_err(private_no_store_err)?;
    let sha = sha256_hex(&audio.body);
    let byte_len = i32::try_from(audio.body.len()).map_err(|_| {
        private_no_store_err(ApiError::bad_request("오디오 크기가 허용 범위를 초과했어요."))
    })?;
    let duration_ms = i32::try_from(track_val["durationMs"].as_i64().unwrap_or(0))
        .map_err(|_| private_no_store_err(ApiError::bad_request("durationMs 범위 오류")))?;

    pg_voice::authorize_create(pool, &actor_id, &project_id, &episode_id, &track_ep_id)
        .map_err(map_pg_rw_err)?;

    // 외부 오브젝트 업로드는 반드시 DB 트랜잭션 바깥에서 수행한다.
    let backend = CaptureStorageBackend::from_env()
        .ok_or_else(|| private_no_store_err(voice_unavailable()))?;
    let ref_val = backend
        .upload_immutable_v2(
            state,
            "derived",
            &audio.body,
            content_type,
            "production-voice-commentary",
        )
        .map_err(|_| private_no_store_err(voice_unavailable()))?;
    let obj_ref = parse_v2_voice_object_ref(&ref_val)?;
    // DB 실패 시에도 내용 주소 경로(sha256/{prefix}/{hex})에 대해 단일 테이블 참조 수만 계산하므로,
    // 교차 테이블 참조 집계가 추가될 때까지 물리 R2 DELETE를 생략한다(타 테이블 블롭 오삭제 방지).
    let saved = pg_voice::create_voice_commentary(
        pool,
        &actor_id,
        CreateVoiceCommentaryInput {
            project_id,
            episode_id,
            operation_id,
            track: track_val,
            duration_ms,
            retention_days,
            content_type: content_type.to_string(),
            byte_length: byte_len,
            sha256: sha,
            object: obj_ref,
        },
    )
    .map_err(map_pg_rw_err)?;
    let v2_ref = stored_ref_to_v2_json(&saved.record.object);
    let signed_url = backend
        .signed_read_url_v2(state, &v2_ref, SIGNED_READ_TTL_SECS)
        .ok()
        .map(|(url, _)| url);
    Ok(private_no_store_json(
        201,
        &saved.record.to_public_json(signed_url.as_deref()),
    ))
}

fn query_voice_commentaries(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    let rec = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    assert_episode_exists(&rec.aggregate, &episode_id)?;
    require_empty_obj(req, true).map_err(private_no_store_err)?;

    let list = pg_voice::list_voice_commentaries(pool, &actor_id, &project_id, &episode_id)
        .map_err(map_pg_rw_err)?;
    let backend = CaptureStorageBackend::from_env();
    let mut items = Vec::with_capacity(list.len());
    for item in list {
        let signed = if item.deleted_at.is_none() {
            backend.as_ref().and_then(|b| {
                let v2 = stored_ref_to_v2_json(&item.object);
                b.signed_read_url_v2(state, &v2, SIGNED_READ_TTL_SECS)
                    .ok()
                    .map(|(u, _)| u)
            })
        } else {
            None
        };
        items.push(item.to_public_json(signed.as_deref()));
    }
    Ok(private_no_store_json(200, &json!({ "tracks": items })))
}

fn read_voice_commentary(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    let track_id = require_id_pg(raw_tid, "trackId")?;
    let _ = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    require_empty_obj(req, true).map_err(private_no_store_err)?;

    let first = pg_voice::read_voice_commentary(pool, &actor_id, &project_id, &episode_id, &track_id)
        .map_err(map_pg_rw_err)?;
    let backend = CaptureStorageBackend::from_env()
        .ok_or_else(|| private_no_store_err(voice_unavailable()))?;
    let v2 = stored_ref_to_v2_json(&first.object);
    let (signed_url, expires_ms) = backend
        .signed_read_url_v2(state, &v2, SIGNED_READ_TTL_SECS)
        .map_err(|_| private_no_store_err(voice_unavailable()))?;
    // 서명 URL 발급 도중 삭제·교체되었는지 재확인한다.
    let second = pg_voice::read_voice_commentary(pool, &actor_id, &project_id, &episode_id, &track_id)
        .map_err(|_| {
            private_no_store_err(coded_err(
                409,
                "Conflict",
                "production_voice_commentary_changed_during_read",
                "음성 해설을 읽는 동안 상태가 변경됐어요. 다시 시도해 주세요.",
            ))
        })?;
    if second.deleted_at.is_some()
        || second.sha256 != first.sha256
        || second.object.object_path != first.object.object_path
    {
        return Err(private_no_store_err(coded_err(
            409,
            "Conflict",
            "production_voice_commentary_changed_during_read",
            "음성 해설을 읽는 동안 상태가 변경됐어요. 다시 시도해 주세요.",
        )));
    }
    let mut body = second.to_public_json(Some(&signed_url));
    if let Value::Object(ref mut obj) = body {
        obj.insert(
            "signedRead".into(),
            json!({
                "url": signed_url,
                "expiresAt": format_iso8601_utc(expires_ms),
                "contentType": second.content_type,
                "byteLength": second.byte_length,
            }),
        );
    }
    Ok(private_no_store_json(200, &body))
}

fn delete_voice_commentary(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    let track_id = require_id_pg(raw_tid, "trackId")?;
    let _ = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;

    let dto: VoiceDeleteDto = parse_strict_json_pg(req, "삭제 요청 본문이 올바르지 않아요.")?;
    let deleted = pg_voice::delete_voice_commentary(
        pool,
        &actor_id,
        &project_id,
        &episode_id,
        &track_id,
        &dto.operation_id,
        &dto.expected_sha256,
    )
    .map_err(map_pg_rw_err)?;
    // `voice_commentary.rs`가 단일 테이블 참조 수만 세므로 내용 주소 경로(sha256/...) 물리 R2 DELETE는 보류한다.
    let mut body = deleted.record.to_public_json(None);
    if let Value::Object(ref mut obj) = body {
        obj.insert("deletedAt".into(), json!(deleted.record.deleted_at.unwrap_or_else(|| format_iso8601_utc(now_ms()))));
        obj.insert("objectDeleteDeferred".into(), json!(deleted.delete_object));
    }
    Ok(private_no_store_json(200, &body))
}
