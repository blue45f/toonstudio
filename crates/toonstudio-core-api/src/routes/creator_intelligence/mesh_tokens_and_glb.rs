#![forbid(unsafe_code)]
//! 3D 메시 작업/아티팩트 서명 토큰(v1 · v1a) 및 순수 Rust GLB v2 프리플라이트 검증기.

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::core_providers::valid_meshy_job_id;
use super::{
    base64_decode_tolerant, env_trimmed, execute_sidecar_request, is_production_env,
    no_store_json, resolve_sidecar_origin,
};
use crate::config::is_ephemeral_dev_session_secret;
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, hex_encode, hmac_sha256, random_bytes,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundRequest};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const JOB_TOKEN_VERSION: &str = "v1";
const JOB_TOKEN_TTL_MS: u64 = 7 * 24 * 60 * 60 * 1_000;
const ARTIFACT_TOKEN_VERSION: &str = "v1a";
const ARTIFACT_TOKEN_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1_000;

static EPHEMERAL_DEV_MESH_SECRET: OnceLock<String> = OnceLock::new();

fn ephemeral_dev_mesh_secret() -> Result<&'static str, ApiError> {
    if let Some(existing) = EPHEMERAL_DEV_MESH_SECRET.get() {
        return Ok(existing.as_str());
    }
    let bytes = random_bytes(32).map_err(|_| {
        ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "creator_intelligence_mesh_token_entropy_unavailable",
                "message": "Creator Intelligence mesh token signing entropy is unavailable.",
            }),
        )
    })?;
    let candidate = format!("mesh-dev-ephemeral-{}", hex_encode(&bytes));
    Ok(EPHEMERAL_DEV_MESH_SECRET
        .get_or_init(|| candidate)
        .as_str())
}

pub(super) const MAX_STUDIO_GLB_BYTES: usize = 200 * 1024 * 1024;
pub(super) const MAX_STUDIO_GLB_JSON_BYTES: usize = 4 * 1024 * 1024;
const GLB_HEADER_BYTES: usize = 12;
const GLB_CHUNK_HEADER_BYTES: usize = 8;
const GLB_MAGIC: u32 = 0x4654_6c67;
const GLB_VERSION: u32 = 2;
const GLB_JSON_CHUNK: u32 = 0x4e4f_534a;
const GLB_BIN_CHUNK: u32 = 0x004e_4942;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct PrivateObjectReference {
    pub contract_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider_id: Option<String>,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub byte_length: usize,
    pub content_type: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct VerifiedMeshArtifact {
    pub object: PrivateObjectReference,
    pub filename: String,
}

#[derive(Serialize, Deserialize)]
struct MeshJobTokenPayload {
    sub: String,
    job: String,
    exp: u64,
}

#[derive(Serialize, Deserialize)]
struct MeshArtifactTokenPayload {
    sub: String,
    object: PrivateObjectReference,
    filename: String,
    exp: u64,
}

fn mesh_signing_secret(state: &CoreState) -> Result<String, ApiError> {
    let env_session = env_trimmed("AUTH_SESSION_SECRET");
    if !env_session.is_empty() {
        return Ok(env_session);
    }
    let env_state = env_trimmed("AUTH_STATE_SECRET");
    if !env_state.is_empty() {
        return Ok(env_state);
    }
    let configured = state.config.auth_session_secret.trim();
    if !configured.is_empty() && !is_ephemeral_dev_session_secret(configured) {
        return Ok(configured.to_string());
    }
    if is_production_env(state) {
        return Err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "creator_intelligence_mesh_token_unconfigured",
                "message": "Creator Intelligence mesh tokens require AUTH_SESSION_SECRET.",
            }),
        ));
    }
    Ok(ephemeral_dev_mesh_secret()?.to_string())
}

fn sign_token_body(secret: &str, body: &str) -> String {
    base64url_encode(&hmac_sha256(secret.as_bytes(), body.as_bytes()))
}

fn valid_user_id(value: &str) -> Option<&str> {
    let trimmed = value.trim();
    (!trimmed.is_empty() && trimmed.len() <= 256).then_some(trimmed)
}

pub(super) fn is_valid_artifact_filename(value: &str) -> bool {
    let bytes = value.trim().as_bytes();
    if bytes.is_empty() || bytes.len() > 160 || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn is_lower_hex_str(s: &str, expected_len: usize) -> bool {
    s.len() == expected_len
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_valid_mime_token(part: &str) -> bool {
    let bytes = part.as_bytes();
    if bytes.is_empty() || !(bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit()) {
        return false;
    }
    bytes.iter().all(|b| {
        b.is_ascii_lowercase()
            || b.is_ascii_digit()
            || matches!(b, b'!' | b'#' | b'$' | b'&' | b'^' | b'_' | b'.' | b'+' | b'-')
    })
}

pub(super) fn is_valid_private_object_ref(obj: &PrivateObjectReference) -> bool {
    let version_ok = match obj.contract_version.as_str() {
        "toonspectrum.private-object-storage.v2" | "toonstudio.private-object-storage.v2" => {
            matches!(
                obj.provider_id.as_deref(),
                Some("supabase" | "cloudflare-r2" | "backblaze-b2")
            )
        }
        "toonspectrum.supabase-object-storage.v1" => obj.provider_id.is_none(),
        _ => false,
    };
    if !version_ok || !matches!(obj.purpose.as_str(), "source" | "derived" | "export") {
        return false;
    }
    let Some(digest_hex) = obj.digest.strip_prefix("sha256:") else {
        return false;
    };
    if !is_lower_hex_str(digest_hex, 64) {
        return false;
    }
    let path_parts: Vec<&str> = obj.object_path.split('/').collect();
    if path_parts.len() != 3
        || path_parts[0] != "sha256"
        || !is_lower_hex_str(path_parts[1], 2)
        || !is_lower_hex_str(path_parts[2], 64)
    {
        return false;
    }
    if obj.byte_length < 1 || !(3..=160).contains(&obj.content_type.len()) {
        return false;
    }
    let Some((top, sub)) = obj.content_type.split_once('/') else {
        return false;
    };
    !sub.contains('/') && is_valid_mime_token(top) && is_valid_mime_token(sub)
}

pub(super) fn sign_mesh_job_token(
    state: &CoreState,
    user_id: &str,
    job_id: &str,
    now_ms: u64,
) -> Result<String, ApiError> {
    let sub = valid_user_id(user_id)
        .ok_or_else(|| ApiError::bad_request("3D 작업 소유자 계정이 올바르지 않아요."))?;
    let job = job_id.trim();
    if !valid_meshy_job_id(job) {
        return Err(ApiError::bad_request("3D 작업 ID가 올바르지 않아요."));
    }
    let secret = mesh_signing_secret(state)?;
    let payload = MeshJobTokenPayload {
        sub: sub.to_string(),
        job: job.to_string(),
        exp: now_ms.saturating_add(JOB_TOKEN_TTL_MS),
    };
    let encoded = base64url_encode(
        &serde_json::to_vec(&payload).map_err(|_| ApiError::bad_request("토큰 인코딩 실패"))?,
    );
    let body = format!("{JOB_TOKEN_VERSION}.{encoded}");
    Ok(format!("{body}.{}", sign_token_body(&secret, &body)))
}

pub(super) fn verify_mesh_job_token(
    state: &CoreState,
    token_raw: &str,
    user_id: &str,
    now_ms: u64,
) -> Option<String> {
    let token = token_raw.trim();
    if token.is_empty() || token.len() > 768 {
        return None;
    }
    let mut parts = token.split('.');
    let (Some(ver), Some(encoded), Some(provided), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    if ver != JOB_TOKEN_VERSION || encoded.is_empty() || provided.is_empty() {
        return None;
    }
    let secret = mesh_signing_secret(state).ok()?;
    let body = format!("{ver}.{encoded}");
    let expected = sign_token_body(&secret, &body);
    if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let payload: MeshJobTokenPayload = serde_json::from_slice(&base64url_decode(encoded)?).ok()?;
    let expected_sub = valid_user_id(user_id)?;
    if payload.sub != expected_sub || payload.exp <= now_ms || !valid_meshy_job_id(&payload.job) {
        return None;
    }
    Some(payload.job)
}

pub(super) fn sign_mesh_artifact_token(
    state: &CoreState,
    user_id: &str,
    object: PrivateObjectReference,
    filename: &str,
    now_ms: u64,
) -> Result<String, ApiError> {
    let sub = valid_user_id(user_id)
        .ok_or_else(|| ApiError::bad_request("3D 아티팩트 소유자 계정이 올바르지 않아요."))?;
    let clean_name = filename.trim();
    if !is_valid_artifact_filename(clean_name) || !is_valid_private_object_ref(&object) {
        return Err(ApiError::bad_request("3D 아티팩트 메타데이터가 올바르지 않아요."));
    }
    let secret = mesh_signing_secret(state)?;
    let payload = MeshArtifactTokenPayload {
        sub: sub.to_string(),
        object,
        filename: clean_name.to_string(),
        exp: now_ms.saturating_add(ARTIFACT_TOKEN_TTL_MS),
    };
    let encoded = base64url_encode(
        &serde_json::to_vec(&payload).map_err(|_| ApiError::bad_request("토큰 인코딩 실패"))?,
    );
    let body = format!("{ARTIFACT_TOKEN_VERSION}.{encoded}");
    Ok(format!("{body}.{}", sign_token_body(&secret, &body)))
}

pub(super) fn verify_mesh_artifact_token(
    state: &CoreState,
    token_raw: &str,
    user_id: &str,
    now_ms: u64,
) -> Option<VerifiedMeshArtifact> {
    let token = token_raw.trim();
    if token.is_empty() || token.len() > 4_096 {
        return None;
    }
    let mut parts = token.split('.');
    let (Some(ver), Some(encoded), Some(provided), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    if ver != ARTIFACT_TOKEN_VERSION || encoded.is_empty() || provided.is_empty() {
        return None;
    }
    let secret = mesh_signing_secret(state).ok()?;
    let body = format!("{ver}.{encoded}");
    let expected = sign_token_body(&secret, &body);
    if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let payload: MeshArtifactTokenPayload =
        serde_json::from_slice(&base64url_decode(encoded)?).ok()?;
    let expected_sub = valid_user_id(user_id)?;
    if payload.sub != expected_sub
        || payload.exp <= now_ms
        || !is_valid_private_object_ref(&payload.object)
        || !is_valid_artifact_filename(&payload.filename)
    {
        return None;
    }
    Some(VerifiedMeshArtifact {
        object: payload.object,
        filename: payload.filename,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct GlbEnvelopeInspection {
    pub json_start: usize,
    pub json_end: usize,
    pub bin_range: Option<(usize, usize)>,
}

fn glb_bad_request(code: &str, message: &str, engine: Option<&str>) -> ApiError {
    let mut body = json!({
        "statusCode": 400,
        "error": "Bad Request",
        "code": code,
        "message": message,
    });
    if let (Some(eng), Value::Object(ref mut map)) = (engine, &mut body) {
        map.insert("engine".into(), json!(eng));
    }
    ApiError::new(400, body)
}

fn glb_payload_too_large(max_bytes: usize, actual_bytes: usize) -> ApiError {
    ApiError::new(
        413,
        json!({
            "statusCode": 413,
            "error": "Payload Too Large",
            "code": "PAYLOAD_TOO_LARGE",
            "maxBytes": max_bytes,
            "actualBytes": actual_bytes,
            "message": format!("GLB 파일이 최대 허용 크기({}MiB)를 초과했습니다.", max_bytes / 1024 / 1024),
        }),
    )
}

fn glb_unavailable(code: &str, message: &str, http_status: Option<u16>) -> ApiError {
    let mut body = json!({
        "statusCode": 503,
        "error": "Service Unavailable",
        "code": code,
        "message": message,
        "engine": "native64-data-plane",
    });
    if let (Some(st), Value::Object(ref mut map)) = (http_status, &mut body) {
        map.insert("httpStatus".into(), json!(st));
    }
    ApiError::new(503, body)
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice: [u8; 4] = bytes.get(offset..offset.checked_add(4)?)?.try_into().ok()?;
    Some(u32::from_le_bytes(slice))
}

fn map_wire_envelope_code(code: &str) -> Option<(&'static str, &'static str)> {
    Some(match code {
        "truncated-header" => ("TRUNCATED_HEADER", "GLB 12바이트 헤더가 잘려 있습니다."),
        "invalid-magic" => ("INVALID_MAGIC", "유효한 glTF 매직 헤더(0x46546C67)가 아닙니다."),
        "unsupported-version" => ("UNSUPPORTED_VERSION", "지원되지 않는 GLB 버전입니다(버전 2.0만 허용)."),
        "declared-length-mismatch" => ("DECLARED_LENGTH_MISMATCH", "헤더 선언 길이와 실제 바이트 크기가 불일치합니다."),
        "invalid-chunk-alignment" => ("INVALID_CHUNK_ALIGNMENT", "GLB 청크 길이가 4바이트 정렬 규칙을 위반했습니다."),
        "invalid-chunk-bounds" => ("INVALID_CHUNK_BOUNDS", "GLB 청크 경계가 컨테이너 범위를 벗어났습니다."),
        "missing-json-chunk" => ("MISSING_JSON_CHUNK", "필수 첫 번째 JSON 청크가 누락되었습니다."),
        "duplicate-json-chunk" => ("DUPLICATE_JSON_CHUNK", "중복된 JSON 청크가 포함되어 있습니다."),
        "duplicate-bin-chunk" => ("DUPLICATE_BIN_CHUNK", "중복된 BIN 청크가 포함되어 있습니다."),
        "json-chunk-too-large" => ("JSON_CHUNK_TOO_LARGE", "GLB JSON 청크가 허용 상한을 초과했습니다."),
        "unsupported-chunk-type" => ("UNSUPPORTED_CHUNK_TYPE", "지원되지 않는 GLB 청크 타입이 포함되어 있습니다."),
        _ => return None,
    })
}

fn inproc_glb_engine() -> &'static str {
    if usize::BITS == 64 { "native64-inproc" } else { "native32-inproc" }
}

pub(super) fn inspect_glb_envelope_bytes(
    bytes: &[u8],
    max_bytes: usize,
    max_json_bytes: usize,
) -> Result<GlbEnvelopeInspection, ApiError> {
    let eng = inproc_glb_engine();
    if bytes.is_empty() {
        return Err(glb_bad_request("EMPTY_PAYLOAD", "검증할 GLB 바이트 페이로드가 비어 있습니다.", None));
    }
    if bytes.len() > max_bytes {
        return Err(glb_payload_too_large(max_bytes, bytes.len()));
    }
    if bytes.len() < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES {
        return Err(glb_bad_request("TRUNCATED_HEADER", "GLB 12바이트 헤더가 잘려 있습니다.", Some(eng)));
    }
    if read_u32_le(bytes, 0) != Some(GLB_MAGIC) {
        return Err(glb_bad_request("INVALID_MAGIC", "유효한 glTF 매직 헤더(0x46546C67)가 아닙니다.", Some(eng)));
    }
    if read_u32_le(bytes, 4) != Some(GLB_VERSION) {
        return Err(glb_bad_request("UNSUPPORTED_VERSION", "지원되지 않는 GLB 버전입니다(버전 2.0만 허용).", Some(eng)));
    }
    if read_u32_le(bytes, 8).and_then(|v| usize::try_from(v).ok()) != Some(bytes.len()) {
        return Err(glb_bad_request("DECLARED_LENGTH_MISMATCH", "헤더 선언 길이와 실제 바이트 크기가 불일치합니다.", Some(eng)));
    }

    let capped_json = max_json_bytes.min(MAX_STUDIO_GLB_JSON_BYTES);
    let mut offset = GLB_HEADER_BYTES;
    let mut json_range: Option<(usize, usize)> = None;
    let mut bin_range: Option<(usize, usize)> = None;

    while offset < bytes.len() {
        if !offset.is_multiple_of(4) {
            return Err(glb_bad_request("INVALID_CHUNK_ALIGNMENT", "GLB 청크 길이가 4바이트 정렬 규칙을 위반했습니다.", Some(eng)));
        }
        let content = offset
            .checked_add(GLB_CHUNK_HEADER_BYTES)
            .filter(|&c| c <= bytes.len())
            .ok_or_else(|| glb_bad_request("INVALID_CHUNK_BOUNDS", "GLB 청크 경계가 컨테이너 범위를 벗어났습니다.", Some(eng)))?;
        let chunk_len = read_u32_le(bytes, offset)
            .and_then(|v| usize::try_from(v).ok())
            .ok_or_else(|| glb_bad_request("INVALID_CHUNK_BOUNDS", "GLB 청크 경계가 컨테이너 범위를 벗어났습니다.", Some(eng)))?;
        let chunk_type = read_u32_le(bytes, offset + 4)
            .ok_or_else(|| glb_bad_request("INVALID_CHUNK_BOUNDS", "GLB 청크 경계가 컨테이너 범위를 벗어났습니다.", Some(eng)))?;
        if !chunk_len.is_multiple_of(4) {
            return Err(glb_bad_request("INVALID_CHUNK_ALIGNMENT", "GLB 청크 길이가 4바이트 정렬 규칙을 위반했습니다.", Some(eng)));
        }
        let end = content
            .checked_add(chunk_len)
            .filter(|&e| e <= bytes.len())
            .ok_or_else(|| glb_bad_request("INVALID_CHUNK_BOUNDS", "GLB 청크 경계가 컨테이너 범위를 벗어났습니다.", Some(eng)))?;
        if offset == GLB_HEADER_BYTES && chunk_type != GLB_JSON_CHUNK {
            return Err(glb_bad_request("MISSING_JSON_CHUNK", "필수 첫 번째 JSON 청크가 누락되었습니다.", Some(eng)));
        }
        match chunk_type {
            GLB_JSON_CHUNK if json_range.is_some() => {
                return Err(glb_bad_request("DUPLICATE_JSON_CHUNK", "중복된 JSON 청크가 포함되어 있습니다.", Some(eng)));
            }
            GLB_JSON_CHUNK if chunk_len > capped_json => {
                return Err(glb_bad_request("JSON_CHUNK_TOO_LARGE", "GLB JSON 청크가 허용 상한을 초과했습니다.", Some(eng)));
            }
            GLB_JSON_CHUNK => json_range = Some((content, end)),
            GLB_BIN_CHUNK if bin_range.is_some() => {
                return Err(glb_bad_request("DUPLICATE_BIN_CHUNK", "중복된 BIN 청크가 포함되어 있습니다.", Some(eng)));
            }
            GLB_BIN_CHUNK => bin_range = Some((content, end)),
            _ => {
                return Err(glb_bad_request("UNSUPPORTED_CHUNK_TYPE", "지원되지 않는 GLB 청크 타입이 포함되어 있습니다.", Some(eng)));
            }
        }
        offset = end;
    }

    let (json_start, json_end) = json_range.ok_or_else(|| {
        glb_bad_request("MISSING_JSON_CHUNK", "필수 첫 번째 JSON 청크가 누락되었습니다.", Some(eng))
    })?;
    Ok(GlbEnvelopeInspection { json_start, json_end, bin_range })
}

fn strip_data_url_prefix(raw: &str) -> &str {
    let trimmed = raw.trim();
    if trimmed.len() > 5 && trimmed[..5].eq_ignore_ascii_case("data:") {
        if let Some(semi) = trimmed.find(';') {
            let after = &trimmed[semi + 1..];
            if after.len() >= 7 && after[..7].eq_ignore_ascii_case("base64,") {
                return &after[7..];
            }
        }
    }
    trimmed
}

fn extract_glb_request_bytes(req: &HttpRequest) -> Result<Vec<u8>, ApiError> {
    let ct = req
        .single_header("content-type")
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if ct.contains("model/gltf-binary") || ct.contains("application/octet-stream") {
        if req.body.is_empty() {
            return Err(glb_bad_request("EMPTY_PAYLOAD", "검증할 GLB 바이트 페이로드가 비어 있습니다.", None));
        }
        if req.body.len() > MAX_STUDIO_GLB_BYTES {
            return Err(glb_payload_too_large(MAX_STUDIO_GLB_BYTES, req.body.len()));
        }
        return Ok(req.body.to_vec());
    }
    if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&req.body) {
        if let Some(raw_val) = map.get("base64") {
            let Some(raw_str) = raw_val.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                return Err(glb_bad_request("INVALID_BASE64_PAYLOAD", "유효한 base64 GLB 문자열이 필요합니다.", None));
            };
            let payload = strip_data_url_prefix(raw_str);
            if payload.is_empty()
                || !payload
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=' | b'_' | b'-'))
            {
                return Err(glb_bad_request("INVALID_BASE64_PAYLOAD", "올바른 Base64 인코딩 형식이 아닙니다.", None));
            }
            let decoded = base64_decode_tolerant(payload).ok_or_else(|| {
                glb_bad_request("INVALID_BASE64_PAYLOAD", "올바른 Base64 인코딩 형식이 아닙니다.", None)
            })?;
            return Ok(decoded);
        }
    }
    Err(glb_bad_request(
        "EMPTY_PAYLOAD",
        "model/gltf-binary 바이너리 본문 또는 { base64 } JSON 페이로드를 전송해 주세요.",
        None,
    ))
}

pub(super) fn handle_glb_preflight(
    state: &CoreState,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let glb_bytes = extract_glb_request_bytes(req)?;
    if glb_bytes.is_empty() {
        return Err(glb_bad_request("EMPTY_PAYLOAD", "검증할 GLB 바이트 페이로드가 비어 있습니다.", None));
    }
    if glb_bytes.len() > MAX_STUDIO_GLB_BYTES {
        return Err(glb_payload_too_large(MAX_STUDIO_GLB_BYTES, glb_bytes.len()));
    }

    let primary_url = env_trimmed("STUDIO_RUST_DATA_PLANE_URL");
    let legacy_url = env_trimmed("STUDIO_DATA_PLANE_RS_URL");
    let (raw_url, require_token) = if !primary_url.is_empty() {
        (primary_url, false)
    } else {
        (legacy_url, true)
    };
    let raw_token = {
        let t1 = env_trimmed("STUDIO_RUST_DATA_PLANE_TOKEN");
        if !t1.is_empty() {
            t1
        } else {
            let t2 = env_trimmed("STUDIO_DATA_PLANE_RS_TOKEN");
            if !t2.is_empty() { t2 } else { env_trimmed("STUDIO_AI_RS_GATEWAY_TOKEN") }
        }
    };
    let endpoint = resolve_sidecar_origin(&raw_url, &raw_token, require_token)
        .map_err(|msg| glb_unavailable("DATA_PLANE_CONFIG_INVALID", &msg, None))?;

    if let Some(ep) = endpoint {
        let mut headers = vec![("Content-Type".into(), "model/gltf-binary".into())];
        if let Some(tok) = ep.token {
            headers.push(("x-toonstudio-gateway-token".into(), tok));
        }
        let out_req = OutboundRequest {
            method: "POST".into(),
            url: format!("{}/v1/glb/preflight", ep.origin),
            headers,
            body: Some(glb_bytes.clone().into()),
            timeout_ms: 30_000,
            max_response_bytes: 64 * 1024,
        };
        match execute_sidecar_request(state, &out_req, ep.is_loopback) {
            Ok(res) if (200..300).contains(&res.status) => {
                let report: Value = serde_json::from_slice(&res.body).map_err(|_| {
                    glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 응답 JSON이 올바르지 않습니다.", Some(res.status))
                })?;
                if report.get("valid").and_then(Value::as_bool) != Some(true) {
                    return Err(glb_bad_request("INVALID_DATA_PLANE_PAYLOAD", "64-bit 데이터 플레인이 GLB 컨테이너를 거부했습니다.", Some("native64-data-plane")));
                }
                let json_len = report
                    .get("jsonByteLength")
                    .and_then(Value::as_u64)
                    .and_then(|v| usize::try_from(v).ok())
                    .ok_or_else(|| glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 JSON 청크 길이가 올바르지 않습니다.", Some(res.status)))?;
                let bin_len = report
                    .get("binByteLength")
                    .and_then(Value::as_u64)
                    .and_then(|v| usize::try_from(v).ok())
                    .ok_or_else(|| glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 BIN 청크 길이가 올바르지 않습니다.", Some(res.status)))?;
                if json_len == 0 || json_len > MAX_STUDIO_GLB_JSON_BYTES {
                    return Err(glb_bad_request("JSON_CHUNK_TOO_LARGE", "GLB JSON 청크가 허용 상한을 초과했습니다.", Some("native64-data-plane")));
                }
                let json_start = 20_usize;
                let json_end = json_start
                    .checked_add(json_len)
                    .filter(|&end| end <= glb_bytes.len())
                    .ok_or_else(|| glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 JSON 범위가 페이로드 크기를 초과했습니다.", Some(res.status)))?;
                let bin_range = if bin_len > 0 {
                    let bin_start = json_end
                        .checked_add(8)
                        .ok_or_else(|| glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 BIN 시작 위치가 유효하지 않습니다.", Some(res.status)))?;
                    let bin_end = bin_start
                        .checked_add(bin_len)
                        .filter(|&end| end <= glb_bytes.len())
                        .ok_or_else(|| glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "데이터 플레인 BIN 범위가 페이로드 크기를 초과했습니다.", Some(res.status)))?;
                    json!({ "start": bin_start, "end": bin_end })
                } else {
                    Value::Null
                };
                let pointer_bits = if report.get("pointerBits").and_then(Value::as_u64) == Some(32) { 32 } else { 64 };
                return Ok(no_store_json(200, &json!({
                    "valid": true, "contentType": "model/gltf-binary", "engine": "native64-data-plane",
                    "pointerBits": pointer_bits, "byteLength": glb_bytes.len(),
                    "jsonByteLength": json_len, "binByteLength": bin_len,
                    "jsonRange": { "start": json_start, "end": json_end }, "binRange": bin_range,
                })));
            }
            Ok(res) if res.status == 422 => {
                let wire_code = serde_json::from_slice::<Value>(&res.body).ok()
                    .and_then(|v| v.get("code").and_then(Value::as_str).map(str::trim).map(String::from));
                let (code, msg) = wire_code.as_deref().and_then(map_wire_envelope_code)
                    .unwrap_or(("INVALID_DATA_PLANE_PAYLOAD", "네이티브 GLB 프리플라이트 거절"));
                return Err(glb_bad_request(code, msg, Some("native64-data-plane")));
            }
            Ok(res) if res.status == 413 => {
                return Err(glb_payload_too_large(MAX_STUDIO_GLB_BYTES, glb_bytes.len()));
            }
            Ok(res) => {
                return Err(glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", &format!("네이티브 GLB 프리플라이트 거절 (HTTP {})", res.status), Some(res.status)));
            }
            Err(OutboundError::Network) => {}
            Err(_) => {
                return Err(glb_unavailable("DATA_PLANE_PREFLIGHT_UNAVAILABLE", "네이티브 데이터 플레인 호출에 실패했습니다.", None));
            }
        }
    }

    let env = inspect_glb_envelope_bytes(&glb_bytes, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES)?;
    let bin_len = env.bin_range.map(|(s, e)| e - s).unwrap_or(0);
    let bin_json = match env.bin_range {
        Some((s, e)) => json!({ "start": s, "end": e }),
        None => Value::Null,
    };
    Ok(no_store_json(200, &json!({
        "valid": true, "contentType": "model/gltf-binary", "engine": inproc_glb_engine(),
        "pointerBits": if usize::BITS == 64 { 64 } else { 32 }, "byteLength": glb_bytes.len(),
        "jsonByteLength": env.json_end - env.json_start, "binByteLength": bin_len,
        "jsonRange": { "start": env.json_start, "end": env.json_end }, "binRange": bin_json,
    })))
}
