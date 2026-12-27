#![forbid(unsafe_code)]
//! 제작 프로젝트 표지 준비(`ProductionProjectCoverController`, 1개 라우트) 및
//! 회차 검수 음성 해설(`ProductionVoiceCommentaryController`, 4개 라우트) 순수 Rust 구현.

use std::sync::Mutex;

use memchr::memmem;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{base64_encode, format_iso8601_utc, parse_iso8601_ms, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::{
    CaptureObjectRef, CaptureStorageBackend,
};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::cover_jpeg_decoder::decode_jpeg_oriented;
use super::cover_png_codec::{decode_png, encode_png_rgba, resize_cover, MAX_COVER_EDGE};
use super::ledger::{
    canonical_digest, cap_receipt_map, no_store_json, now_ms, parse_json_object, require_identity,
    resolve_production_actor, resolve_work_access, IdempotencyReceipt,
    ProductionCollaborationLedger, VoiceCommentaryRecord, WorkAccess,
};

pub(super) const MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;
pub(super) const MAX_COVER_DATA_URL_CHARS: usize = 2_000_000;
const MAX_VOICE_METADATA_CHARS: usize = 1_048_576;
const MAX_VOICE_KEYFRAMES: usize = 3_600;
const DEFAULT_RETENTION_DAYS: u64 = 14;
const MAX_RETENTION_DAYS: u64 = 30;
pub(super) const SIGNED_READ_TTL_SECS: u64 = 300;
const MAX_FIELD_NAME_LEN: usize = 64;

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (req.method.clone(), segs) {
        (HttpMethod::Post, ["projects", pid, "cover", "prepare"]) => {
            prepare_project_cover(state, ledger, req, ctx, pid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "episodes", eid, "voice-commentaries"]) => {
            create_voice_commentary(state, ledger, req, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "episodes", eid, "voice-commentaries", "query"]) => {
            query_voice_commentaries(state, ledger, req, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "episodes", eid, "voice-commentaries", tid, "read"]) => {
            read_voice_commentary(state, ledger, req, ctx, pid, eid, tid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "episodes", eid, "voice-commentaries", tid, "delete"]) => {
            delete_voice_commentary(state, ledger, req, ctx, pid, eid, tid).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn coded_err(status: u16, error: &str, code: &str, msg: &str) -> ApiError {
    ApiError::new(status, json!({"statusCode": status, "error": error, "code": code, "message": msg}))
}

pub(super) fn voice_unavailable() -> ApiError {
    coded_err(503, "Service Unavailable", "production_voice_commentary_unavailable", "음성 해설 저장소를 사용할 수 없어요.")
}

pub(super) fn cover_invalid() -> ApiError {
    coded_err(400, "Bad Request", "production_project_cover_invalid_image", "표지 이미지 형식이 올바르지 않거나 손상됐어요.")
}

pub(super) struct MultipartPart {
    pub name: String,
    pub has_filename: bool,
    pub mime: String,
    pub body: Vec<u8>,
}

fn extract_boundary(ct: &str) -> Option<String> {
    let mut parts = ct.split(';');
    if !parts.next()?.trim().eq_ignore_ascii_case("multipart/form-data") {
        return None;
    }
    for param in parts {
        if let Some((k, v)) = param.trim().split_once('=') {
            if k.trim().eq_ignore_ascii_case("boundary") {
                let b = v.trim().trim_matches('"');
                if !b.is_empty() && b.len() <= 200 && b.is_ascii() {
                    return Some(b.to_string());
                }
            }
        }
    }
    None
}

pub(super) fn parse_multipart(req: &HttpRequest, max_parts: usize) -> Result<Vec<MultipartPart>, ApiError> {
    let ct = req.single_header("content-type").ok_or_else(|| ApiError::bad_request("multipart/form-data Content-Type이 필요해요."))?;
    let boundary = extract_boundary(ct).ok_or_else(|| ApiError::bad_request("multipart boundary가 올바르지 않아요."))?;
    let delim = format!("--{boundary}");
    let (finder, hdr_finder, body) = (memmem::Finder::new(delim.as_bytes()), memmem::Finder::new(b"\r\n\r\n"), &req.body);
    let mut cursor = finder.find(body).ok_or_else(|| ApiError::bad_request("multipart 본문 형식이 올바르지 않아요."))?;
    let mut out = Vec::new();

    loop {
        let after = cursor + delim.len();
        if body.get(after..after + 2) == Some(b"--") {
            break;
        }
        if body.get(after..after + 2) != Some(b"\r\n") || out.len() >= max_parts {
            return Err(ApiError::bad_request("multipart 파트 구조가 올바르지 않아요."));
        }
        let hdr_start = after + 2;
        let hdr_rel = hdr_finder.find(&body[hdr_start..]).ok_or_else(|| ApiError::bad_request("multipart 헤더 오류"))?;
        let hdr_text = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel]).map_err(|_| ApiError::bad_request("multipart UTF-8 오류"))?;
        let data_start = hdr_start + hdr_rel + 4;
        let next_rel = finder.find(&body[data_start..]).ok_or_else(|| ApiError::bad_request("multipart 종료 경계 없음"))?;
        let mut data_end = data_start + next_rel;
        if data_end < data_start + 2 || &body[data_end - 2..data_end] != b"\r\n" {
            return Err(ApiError::bad_request("multipart 파트 끝 오류"));
        }
        data_end -= 2;

        let (mut name, mut has_filename, mut mime) = (None, false, String::new());
        for line in hdr_text.split("\r\n") {
            let Some((k, v)) = line.split_once(':') else { continue; };
            if k.trim().eq_ignore_ascii_case("content-disposition") {
                for seg in v.split(';').skip(1) {
                    if let Some((pk, pv)) = seg.trim().split_once('=') {
                        let pkey = pk.trim();
                        let pval = pv.trim().trim_matches('"');
                        if pkey.eq_ignore_ascii_case("name") { name = Some(pval.to_string()); }
                        else if pkey.eq_ignore_ascii_case("filename") || pkey.eq_ignore_ascii_case("filename*") { has_filename = true; }
                    }
                }
            } else if k.trim().eq_ignore_ascii_case("content-type") {
                mime = v.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
            }
        }
        let name = name.filter(|n| !n.is_empty() && n.len() <= MAX_FIELD_NAME_LEN)
            .ok_or_else(|| ApiError::bad_request("multipart 필드 이름이 올바르지 않아요."))?;
        out.push(MultipartPart { name, has_filename, mime, body: body[data_start..data_end].to_vec() });
        cursor = data_start + next_rel;
    }
    Ok(out)
}

fn project_and_access(
    state: &CoreState,
    d: &ProductionCollaborationLedger,
    project_id: &str,
    actor_id: &str,
    nf_code: Option<&str>,
    fb_code: Option<&str>,
) -> Result<(Value, WorkAccess), ApiError> {
    let project = d.projects.get(project_id).cloned().ok_or_else(|| match nf_code {
        Some(c) => coded_err(404, "Not Found", c, "제작 프로젝트를 찾을 수 없어요."),
        None => ApiError::not_found("제작 프로젝트를 찾을 수 없어요."),
    })?;
    let forbid = || match fb_code {
        Some(c) => coded_err(403, "Forbidden", c, "프로젝트 접근 권한이 없어요."),
        None => ApiError::forbidden("프로젝트 접근 권한이 없어요."),
    };
    let work_id = project["workId"].as_str().ok_or_else(forbid)?;
    let access = resolve_work_access(state, work_id, actor_id).filter(|a| a.view).ok_or_else(forbid)?;
    Ok((project, access))
}

fn assert_episode_exists(project: &Value, episode_id: &str) -> Result<(), ApiError> {
    let found = project["episodes"].as_array().is_some_and(|eps| {
        eps.iter().any(|e| e["episodeId"].as_str() == Some(episode_id))
    });
    if !found {
        return Err(coded_err(400, "Bad Request", "production_voice_commentary_invalid_source", "프로젝트에 등록된 회차가 아니에요."));
    }
    Ok(())
}

// --- 1. POST /api/production/projects/:projectId/cover/prepare ---

fn prepare_project_cover(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let _ = run_ledger(state, ledger, true, |d| {
        let (_, access) = project_and_access(state, d, &project_id, &actor.id, None, None)?;
        if !access.edit {
            return Err(ApiError::forbidden("이 제작 프로젝트를 변경할 권한이 없어요."));
        }
        Ok(Value::Null)
    })?;

    let parts = parse_multipart(req, 1)?;
    let part = parts.into_iter().next().filter(|p| p.name == "file" && p.has_filename)
        .ok_or_else(|| coded_err(400, "Bad Request", "production_project_cover_file_required", "단일 표지 파일(file)이 필요해요."))?;
    if part.body.is_empty() {
        return Err(coded_err(400, "Bad Request", "production_project_cover_file_required", "표지 파일이 비어 있어요."));
    }
    if part.body.len() > MAX_UPLOAD_BYTES {
        return Err(coded_err(413, "Payload Too Large", "production_project_cover_too_large", "표지 파일은 5MiB 이하여야 해요."));
    }
    if part.mime != "image/png" && part.mime != "image/jpeg" {
        return Err(coded_err(415, "Unsupported Media Type", "production_project_cover_media_type", "PNG 또는 JPEG 표지 이미지만 지원해요."));
    }
    let decoded = if part.mime == "image/png" {
        decode_png(&part.body).map_err(|_| cover_invalid())?
    } else {
        decode_jpeg_oriented(&part.body).map_err(|_| cover_invalid())?
    };
    let resized = resize_cover(&decoded, MAX_COVER_EDGE);
    let encoded = encode_png_rgba(&resized);
    let cover_url = format!("data:image/png;base64,{}", base64_encode(&encoded));
    if cover_url.len() > MAX_COVER_DATA_URL_CHARS {
        return Err(cover_invalid());
    }
    Ok(no_store_json(200, &json!({
        "coverImageUrl": cover_url, "width": resized.width, "height": resized.height,
        "byteSize": encoded.len(), "mimeType": "image/png",
    })))
}

// --- Voice Commentary DTO & Magic-Byte Validation ---

fn default_retention_days() -> u64 { DEFAULT_RETENTION_DAYS }

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum CompareSourceDto {
    #[serde(rename_all = "camelCase")]
    Revision { process_id: String, revision_id: String },
    #[serde(rename_all = "camelCase")]
    External { asset_id: String },
    #[serde(rename_all = "camelCase")]
    Page { project_id: String, episode_id: String, page_id: String },
    #[serde(rename_all = "camelCase")]
    Reference { board_id: String, item_id: String },
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct CompareViewportDto { scale: f64, tx: f64, ty: f64 }

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct CompareOffsetDto { source: CompareSourceDto, dx: f64, dy: f64 }

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CompareBlinkDto { enabled: bool, interval_ms: f64, phase: bool }

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct VoiceCompareDto {
    version: i64,
    panes: Vec<CompareSourceDto>,
    mode: String,
    sync_view: bool,
    offsets: Vec<CompareOffsetDto>,
    flip_both: bool,
    flip_vertical: bool,
    diff_on: bool,
    overlay_opacity: f64,
    shared: CompareViewportDto,
    locals: Vec<CompareViewportDto>,
    slider_position: f64,
    blink: CompareBlinkDto,
    focused_pane: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct VoiceViewSnapshotDto {
    surface: String,
    pool_item_id: Option<String>,
    page_id: Option<String>,
    mode: Option<String>,
    scale: f64,
    tx: f64,
    ty: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    compare: Option<VoiceCompareDto>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct VoiceKeyframeDto {
    at_ms: i64,
    view: VoiceViewSnapshotDto,
    pin_thread_ids: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct VoiceTrackMetaDto {
    version: i64,
    id: String,
    episode_id: String,
    author_id: Option<String>,
    author_name: String,
    created_at: String,
    duration_ms: i64,
    keyframes: Vec<VoiceKeyframeDto>,
    pin_thread_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct VoiceCreateDto {
    operation_id: String,
    track: VoiceTrackMetaDto,
    #[serde(default = "default_retention_days")]
    retention_days: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct VoiceDeleteDto {
    pub operation_id: String,
    pub expected_sha256: String,
}

fn check_compare_source(src: &CompareSourceDto) -> bool {
    let ok = |s: &str| (1..=500).contains(&s.chars().count());
    match src {
        CompareSourceDto::Revision { process_id, revision_id } => ok(process_id) && ok(revision_id),
        CompareSourceDto::External { asset_id } => ok(asset_id),
        CompareSourceDto::Page { project_id, episode_id, page_id } => ok(project_id) && ok(episode_id) && ok(page_id),
        CompareSourceDto::Reference { board_id, item_id } => ok(board_id) && ok(item_id),
    }
}

fn check_viewport(vp: &CompareViewportDto) -> bool {
    vp.scale.is_finite() && (0.25..=8.0).contains(&vp.scale)
        && vp.tx.is_finite() && (-1.0..=1.0).contains(&vp.tx)
        && vp.ty.is_finite() && (-1.0..=1.0).contains(&vp.ty)
}

pub(super) fn parse_voice_metadata(raw: &[u8]) -> Result<(String, u64, String, String, Value), ApiError> {
    let text = std::str::from_utf8(raw).map_err(|_| ApiError::bad_request("metadata UTF-8 오류"))?;
    if text.chars().count() > MAX_VOICE_METADATA_CHARS {
        return Err(ApiError::bad_request("음성 해설 metadata 크기가 1MiB를 초과했어요."));
    }
    let mut dto: VoiceCreateDto =
        serde_json::from_str(text).map_err(|_| ApiError::bad_request("Invalid voice commentary metadata"))?;
    let op_id = require_identity(&dto.operation_id, "operationId")?;
    if !(1..=MAX_RETENTION_DAYS).contains(&dto.retention_days) || dto.track.version != 1 {
        return Err(ApiError::bad_request("Invalid voice commentary metadata"));
    }
    dto.track.id = require_identity(&dto.track.id, "track.id")?;
    dto.track.episode_id = require_identity(&dto.track.episode_id, "track.episodeId")?;
    if let Some(a) = &mut dto.track.author_id {
        *a = require_identity(a, "track.authorId")?;
    }
    dto.track.author_name = dto.track.author_name.trim().to_string();
    if dto.track.author_name.is_empty() || dto.track.author_name.chars().count() > 160
        || parse_iso8601_ms(&dto.track.created_at).is_none()
        || !(0..=86_400_000).contains(&dto.track.duration_ms)
        || dto.track.keyframes.len() > MAX_VOICE_KEYFRAMES
        || dto.track.pin_thread_ids.len() > 1_000
    {
        return Err(ApiError::bad_request("Invalid voice commentary metadata"));
    }
    for p in &mut dto.track.pin_thread_ids {
        *p = require_identity(p, "track.pinThreadId")?;
    }
    for kf in &mut dto.track.keyframes {
        for p in &mut kf.pin_thread_ids {
            *p = require_identity(p, "keyframe.pinThreadId")?;
        }
        let v = &kf.view;
        if !(0..=86_400_000).contains(&kf.at_ms)
            || kf.pin_thread_ids.len() > 200
            || !matches!(v.surface.as_str(), "compare" | "manuscript")
            || v.pool_item_id.as_deref().is_some_and(|s| s.chars().count() > 500)
            || v.page_id.as_deref().is_some_and(|s| s.chars().count() > 500)
            || v.mode.as_deref().is_some_and(|s| s.chars().count() > 200)
            || !v.scale.is_finite() || !v.tx.is_finite() || !v.ty.is_finite()
        {
            return Err(ApiError::bad_request("Invalid voice commentary keyframe"));
        }
        if let Some(c) = &v.compare {
            if v.surface != "compare" || c.version != 1 || c.panes.is_empty() || c.panes.len() > 4
                || !c.panes.iter().all(check_compare_source)
                || !matches!(c.mode.as_str(), "panes" | "slider" | "blink" | "overlay")
                || c.offsets.len() > 4
                || !c.offsets.iter().all(|o| check_compare_source(&o.source) && o.dx.is_finite() && (-0.25..=0.25).contains(&o.dx) && o.dy.is_finite() && (-0.25..=0.25).contains(&o.dy))
                || !(c.overlay_opacity.is_finite() && (0.0..=1.0).contains(&c.overlay_opacity))
                || !(c.slider_position.is_finite() && (0.0..=100.0).contains(&c.slider_position))
                || !check_viewport(&c.shared) || c.locals.len() != c.panes.len() || !c.locals.iter().all(check_viewport)
                || !(c.blink.interval_ms.is_finite() && (250.0..=2_000.0).contains(&c.blink.interval_ms))
                || !(0..c.panes.len() as i64).contains(&c.focused_pane)
            {
                return Err(ApiError::bad_request("Invalid voice commentary compare state"));
            }
        }
    }
    let meta_val = serde_json::to_value(&dto.track).map_err(|_| ApiError::bad_request("metadata 직렬화 실패"))?;
    Ok((op_id, dto.retention_days, dto.track.id, dto.track.episode_id, meta_val))
}

pub(super) fn validate_audio(mime: &str, bytes: &[u8]) -> Result<&'static str, ApiError> {
    let ct = match mime {
        "audio/webm" => "audio/webm", "audio/ogg" => "audio/ogg", "audio/mpeg" => "audio/mpeg",
        "audio/mp4" => "audio/mp4", "audio/wav" => "audio/wav",
        _ => return Err(coded_err(415, "Unsupported Media Type", "production_voice_commentary_media_type", "지원하지 않는 오디오 형식이에요.")),
    };
    let ok = match ct {
        "audio/webm" => bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]),
        "audio/ogg" => bytes.starts_with(b"OggS"),
        "audio/wav" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE"),
        "audio/mp4" => bytes.len() >= 12 && bytes.get(4..8) == Some(b"ftyp"),
        "audio/mpeg" => bytes.starts_with(b"ID3") || (bytes.len() >= 2 && bytes[0] == 0xff && (bytes[1] & 0xe0) == 0xe0),
        _ => false,
    };
    if !ok {
        return Err(coded_err(415, "Unsupported Media Type", "production_voice_commentary_signature", "오디오 매직바이트가 형식과 달라요."));
    }
    Ok(ct)
}

fn obj_ref_of(rec: &VoiceCommentaryRecord) -> Result<CaptureObjectRef, ApiError> {
    Ok(CaptureObjectRef {
        contract_version: "toonspectrum.supabase-object-storage.v1".into(),
        provider_id: None,
        purpose: "derived".into(),
        digest: format!("sha256:{}", rec.sha256.as_deref().ok_or_else(voice_unavailable)?),
        object_path: rec.object_path.clone().ok_or_else(voice_unavailable)?,
        byte_length: rec.byte_size,
        content_type: rec.mime_type.clone().ok_or_else(voice_unavailable)?,
    })
}

fn build_view(rec: &VoiceCommentaryRecord, url: Option<String>, actor_id: &str, manage: bool) -> Value {
    let mut track = rec.track_meta.as_object().cloned().unwrap_or_default();
    let audio = if rec.deleted_at.is_none() {
        url.map(|u| json!({"kind": "server", "url": u, "mimeType": rec.mime_type, "byteSize": rec.byte_size}))
    } else {
        None
    };
    track.insert("audio".into(), audio.unwrap_or(Value::Null));
    json!({"track": Value::Object(track), "canDelete": rec.author_user_id == actor_id || manage})
}

pub(super) fn require_empty_obj(req: &HttpRequest, allow_empty_body: bool) -> Result<(), ApiError> {
    if allow_empty_body && req.body.iter().all(u8::is_ascii_whitespace) {
        return Ok(());
    }
    if !parse_json_object(req)?.is_empty() {
        return Err(ApiError::bad_request("빈 JSON 객체({})만 허용해요."));
    }
    Ok(())
}

// --- 2..5. Voice Commentary Routes ---

fn create_voice_commentary(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    let (mut file_part, mut meta_part) = (None, None);
    for p in parse_multipart(req, 2)? {
        if p.name == "file" && p.has_filename && file_part.is_none() { file_part = Some(p); }
        else if p.name == "metadata" && !p.has_filename && meta_part.is_none() { meta_part = Some(p); }
        else { return Err(ApiError::bad_request("예상하지 못한 multipart 필드예요.")); }
    }
    let (op_id, retention_days, track_id, track_eid, track_meta) = parse_voice_metadata(
        meta_part.as_ref().map(|p| p.body.as_slice()).ok_or_else(|| ApiError::bad_request("metadata 필드가 필요해요."))?,
    )?;
    if track_eid != episode_id {
        return Err(coded_err(400, "Bad Request", "production_voice_commentary_invalid_source", "트랙 회차 ID가 경로와 달라요."));
    }
    let file = file_part.filter(|f| !f.body.is_empty())
        .ok_or_else(|| coded_err(400, "Bad Request", "production_voice_commentary_file_required", "오디오 파일이 필요해요."))?;
    if file.body.len() > MAX_UPLOAD_BYTES {
        return Err(coded_err(413, "Payload Too Large", "production_voice_commentary_too_large", "오디오 파일은 5MiB 이하여야 해요."));
    }
    let content_type = validate_audio(&file.mime, &file.body)?;

    let can_manage = run_ledger(state, ledger, true, |d| {
        let (proj, access) = project_and_access(state, d, &project_id, &actor.id, Some("production_voice_commentary_not_found"), Some("production_voice_commentary_forbidden"))?;
        if !access.comment {
            return Err(coded_err(403, "Forbidden", "production_voice_commentary_forbidden", "음성 해설 업로드 권한이 없어요."));
        }
        assert_episode_exists(&proj, &episode_id)?;
        Ok(json!(access.manage_members))
    })?.as_bool().unwrap_or(false);

    let backend = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let obj_ref = backend.upload_immutable(state, &op_id, content_type, &file.body).map_err(|_| voice_unavailable())?;
    let sha = sha256_hex(&file.body);
    let req_hash = canonical_digest(&json!({
        "projectId": project_id, "episodeId": episode_id, "track": track_meta,
        "retentionDays": retention_days, "contentType": content_type,
        "byteLength": file.body.len(), "sha256": sha, "objectPath": obj_ref.object_path,
    }));

    let (mut stored, mut replayed) = (None, false);
    let _ = run_ledger(state, ledger, false, |d| {
        let (proj, access) = project_and_access(state, d, &project_id, &actor.id, Some("production_voice_commentary_not_found"), Some("production_voice_commentary_forbidden"))?;
        if !access.comment {
            return Err(coded_err(403, "Forbidden", "production_voice_commentary_forbidden", "음성 해설 업로드 권한이 없어요."));
        }
        assert_episode_exists(&proj, &episode_id)?;
        let rkey = format!("{}:{op_id}", actor.id);
        if let Some(prev) = d.voice_receipts.get(&rkey) {
            if prev.request_digest != req_hash {
                return Err(coded_err(409, "Conflict", "production_voice_commentary_idempotency", "동일한 operationId로 다른 요청을 보낼 수 없어요."));
            }
            if let Some(rec) = prev.response["recordKey"].as_str().and_then(|k| d.voice_commentaries.get(k)) {
                stored = Some(rec.clone());
                replayed = true;
                return Ok(Value::Null);
            }
        }
        if d.voice_commentaries.values().any(|r| r.id == track_id) {
            return Err(coded_err(409, "Conflict", "production_voice_commentary_conflict", "같은 트랙 ID가 이미 존재해요."));
        }
        let now = now_ms();
        let now_iso = format_iso8601_utc(now);
        let rec_key = format!("{project_id}:{episode_id}:{track_id}");
        let rec = VoiceCommentaryRecord {
            id: track_id.clone(), project_id: project_id.clone(), episode_id: episode_id.clone(),
            author_user_id: actor.id.clone(), object_path: Some(obj_ref.object_path.clone()),
            sha256: Some(sha.clone()), mime_type: Some(content_type.into()), byte_size: file.body.len(),
            expires_at_ms: now + retention_days * 86_400_000, deleted_at: None, delete_operation_id: None,
            track_meta: track_meta.clone(), created_at: now_iso.clone(), updated_at: now_iso.clone(),
        };
        d.voice_commentaries.insert(rec_key.clone(), rec.clone());
        cap_receipt_map(&mut d.voice_receipts);
        d.voice_receipts.insert(rkey, IdempotencyReceipt {
            request_digest: req_hash.clone(), response: json!({"recordKey": rec_key}), created_at: now_iso,
        });
        stored = Some(rec);
        Ok(Value::Null)
    })?;

    let rec = stored.ok_or_else(voice_unavailable)?;
    let url = if rec.deleted_at.is_none() {
        Some(backend.signed_read_url(state, &obj_ref_of(&rec)?, SIGNED_READ_TTL_SECS).map_err(|_| voice_unavailable())?)
    } else {
        None
    };
    Ok(no_store_json(200, &json!({"view": build_view(&rec, url, &actor.id, can_manage), "replayed": replayed})))
}

fn query_voice_commentaries(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    require_empty_obj(req, false)?;
    let (mut active, mut manage) = (Vec::new(), false);
    let _ = run_ledger(state, ledger, false, |d| {
        let (proj, access) = project_and_access(state, d, &project_id, &actor.id, Some("production_voice_commentary_not_found"), Some("production_voice_commentary_forbidden"))?;
        assert_episode_exists(&proj, &episode_id)?;
        manage = access.manage_members;
        let now = now_ms();
        let now_iso = format_iso8601_utc(now);
        for rec in d.voice_commentaries.values_mut() {
            if rec.deleted_at.is_none() && rec.expires_at_ms <= now {
                rec.deleted_at = Some(now_iso.clone());
                rec.delete_operation_id = Some(format!("retention:{}", rec.id));
                rec.updated_at = now_iso.clone();
            }
        }
        active = d.voice_commentaries.values()
            .filter(|r| r.project_id == project_id && r.episode_id == episode_id && r.deleted_at.is_none() && r.expires_at_ms > now)
            .cloned().collect();
        active.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        active.truncate(100);
        Ok(Value::Null)
    })?;
    let mut items = Vec::with_capacity(active.len());
    if !active.is_empty() {
        let backend = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
        for rec in &active {
            let url = backend.signed_read_url(state, &obj_ref_of(rec)?, SIGNED_READ_TTL_SECS).map_err(|_| voice_unavailable())?;
            items.push(build_view(rec, Some(url), &actor.id, manage));
        }
    }
    Ok(no_store_json(200, &json!({"items": items})))
}

fn read_voice_commentary(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    let track_id = require_identity(raw_tid, "trackId")?;
    require_empty_obj(req, true)?;
    let backend = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let rec_key = format!("{project_id}:{episode_id}:{track_id}");

    let load = || -> Result<(VoiceCommentaryRecord, bool), ApiError> {
        let (mut found, mut manage) = (None, false);
        let _ = run_ledger(state, ledger, true, |d| {
            let (_, access) = project_and_access(state, d, &project_id, &actor.id, Some("production_voice_commentary_not_found"), Some("production_voice_commentary_forbidden"))?;
            manage = access.manage_members;
            let now = now_ms();
            found = Some(d.voice_commentaries.get(&rec_key)
                .filter(|r| r.deleted_at.is_none() && r.expires_at_ms > now)
                .cloned()
                .ok_or_else(|| coded_err(404, "Not Found", "production_voice_commentary_not_found", "음성 해설 트랙을 찾을 수 없어요."))?);
            Ok(Value::Null)
        })?;
        Ok((found.ok_or_else(voice_unavailable)?, manage))
    };

    let (first, _) = load()?;
    let url = backend.signed_read_url(state, &obj_ref_of(&first)?, SIGNED_READ_TTL_SECS).map_err(|_| voice_unavailable())?;
    let expires_at = now_ms() + SIGNED_READ_TTL_SECS * 1_000;
    let (cur, manage) = load()?;
    if cur.sha256 != first.sha256 || cur.object_path != first.object_path {
        return Err(coded_err(409, "Conflict", "production_voice_commentary_changed_during_read", "읽기 도중 음성 해설 트랙이 변경됐어요."));
    }
    let mut view = build_view(&cur, Some(url.clone()), &actor.id, manage);
    if let Some(o) = view.as_object_mut() {
        o.insert("signedRead".into(), json!({"url": url, "expiresAtEpochMs": expires_at}));
    }
    Ok(no_store_json(200, &view))
}

fn delete_voice_commentary(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_tid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    let track_id = require_identity(raw_tid, "trackId")?;
    let dto: VoiceDeleteDto = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("삭제 요청 본문이 올바르지 않아요."))?;
    let op_id = require_identity(&dto.operation_id, "operationId")?;
    if dto.expected_sha256.len() != 64 || !dto.expected_sha256.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(ApiError::bad_request("expectedSha256 형식이 올바르지 않아요."));
    }
    let _backend = CaptureStorageBackend::from_env().ok_or_else(voice_unavailable)?;
    let rec_key = format!("{project_id}:{episode_id}:{track_id}");

    let payload = run_ledger(state, ledger, false, |d| {
        let (_, access) = project_and_access(state, d, &project_id, &actor.id, Some("production_voice_commentary_not_found"), Some("production_voice_commentary_forbidden"))?;
        let rec = d.voice_commentaries.get_mut(&rec_key)
            .ok_or_else(|| coded_err(404, "Not Found", "production_voice_commentary_not_found", "음성 해설 트랙을 찾을 수 없어요."))?;
        if rec.author_user_id != actor.id && !access.manage_members {
            return Err(coded_err(403, "Forbidden", "production_voice_commentary_forbidden", "작성자 또는 관리자만 음성 해설을 삭제할 수 있어요."));
        }
        if rec.sha256.as_deref() != Some(dto.expected_sha256.as_str()) {
            return Err(coded_err(409, "Conflict", "production_voice_commentary_conflict", "음성 해설 해시가 일치하지 않아요."));
        }
        let replayed = if rec.deleted_at.is_some() {
            if rec.delete_operation_id.as_deref() != Some(op_id.as_str()) {
                return Err(coded_err(409, "Conflict", "production_voice_commentary_conflict", "이미 다른 삭제 요청으로 삭제된 트랙이에요."));
            }
            true
        } else {
            let now_iso = format_iso8601_utc(now_ms());
            rec.deleted_at = Some(now_iso.clone());
            rec.delete_operation_id = Some(op_id.clone());
            rec.updated_at = now_iso;
            false
        };
        Ok(json!({"view": build_view(rec, None, &actor.id, access.manage_members), "replayed": replayed}))
    })?;
    Ok(no_store_json(200, &payload))
}
