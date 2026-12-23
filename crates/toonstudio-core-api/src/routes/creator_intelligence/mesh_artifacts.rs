#![forbid(unsafe_code)]
//! 3D 메시 아티팩트 비공개 오브젝트 저장소 내재화 및 단기 서명 리디렉션 생성.

use std::collections::HashSet;

use serde_json::{json, Value};
use url::Url;

use super::is_production_env;
use super::mesh_tokens_and_glb::{
    inspect_glb_envelope_bytes, sign_mesh_artifact_token, PrivateObjectReference,
    VerifiedMeshArtifact, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES,
};
use super::provider_transport::safe_https_str;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundRequest;
use crate::routes::admin_production_changes::capture_storage::{
    CaptureObjectRef, CaptureStorageBackend,
};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const MAX_THUMBNAIL_BYTES: usize = 10 * 1024 * 1024;
const SIGNED_READ_SECONDS: u64 = 300;
const MAX_ARTIFACT_REDIRECTS: usize = 3;
const ARTIFACT_FETCH_TIMEOUT_MS: u64 = 90_000;

fn artifact_storage_error(message: &str) -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": "creator_intelligence_mesh_artifact_storage_unavailable",
            "message": message,
        }),
    )
}

pub(super) fn mesh_artifacts_status() -> Value {
    let configured = CaptureStorageBackend::from_env().is_some();
    json!({
        "configured": configured,
        "requiredInProduction": true,
        "providerUrlsReturnedInProduction": false,
    })
}

pub(super) fn assert_mesh_create_ready(state: &CoreState) -> Result<(), ApiError> {
    if is_production_env(state) && CaptureStorageBackend::from_env().is_none() {
        return Err(artifact_storage_error(
            "3D 생성 결과를 영구 보관할 내부 객체 저장소가 준비되지 않아 Meshy 요청을 중지했어요.",
        ));
    }
    Ok(())
}

fn fetch_bounded_artifact(
    state: &CoreState,
    source_url: &str,
    max_bytes: usize,
) -> Result<(Option<String>, Vec<u8>), ApiError> {
    let mut current = safe_https_str(source_url);
    if current.is_empty() {
        return Err(artifact_storage_error("3D 공급자가 안전하지 않은 결과 주소를 반환했어요."));
    }
    let mut visited = HashSet::new();
    for redirect in 0..=MAX_ARTIFACT_REDIRECTS {
        if !visited.insert(current.clone()) {
            return Err(artifact_storage_error("3D 결과 다운로드 리디렉션이 반복돼요."));
        }
        let res = state
            .outbound
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: current.clone(),
                headers: vec![
                    (
                        "Accept".into(),
                        "model/gltf-binary,image/png,image/jpeg,image/webp,application/octet-stream"
                            .into(),
                    ),
                    ("User-Agent".into(), "ToonStudio-MeshArtifact/1.0".into()),
                ],
                body: None,
                timeout_ms: ARTIFACT_FETCH_TIMEOUT_MS,
                max_response_bytes: max_bytes,
            })
            .map_err(|_| {
                artifact_storage_error("3D 공급자 결과 주소의 네트워크 경로를 확인하지 못했어요.")
            })?;
        if (300..400).contains(&res.status) {
            let Some(loc) = res.header("location") else {
                return Err(artifact_storage_error("3D 결과 다운로드 리디렉션을 확인하지 못했어요."));
            };
            if redirect == MAX_ARTIFACT_REDIRECTS {
                return Err(artifact_storage_error("3D 결과 다운로드 리디렉션이 너무 많아요."));
            }
            let base = Url::parse(&current).map_err(|_| {
                artifact_storage_error("3D 공급자가 올바르지 않은 결과 주소를 반환했어요.")
            })?;
            let resolved = base.join(loc).map_err(|_| {
                artifact_storage_error("3D 공급자가 올바르지 않은 결과 주소를 반환했어요.")
            })?;
            current = safe_https_str(resolved.as_str());
            if current.is_empty() {
                return Err(artifact_storage_error("3D 공급자가 안전하지 않은 결과 주소를 반환했어요."));
            }
            continue;
        }
        if res.status != 200 {
            return Err(artifact_storage_error(&format!(
                "3D 결과를 내부 저장소로 복사하지 못했어요 (HTTP {}).",
                res.status
            )));
        }
        if res.body.is_empty() {
            return Err(artifact_storage_error("3D 공급자 결과 파일이 비어 있어요."));
        }
        if res.body.len() > max_bytes {
            return Err(artifact_storage_error("3D 결과 파일이 내부 저장 한도를 초과했어요."));
        }
        let ct = res
            .header("content-type")
            .and_then(|s| s.split(';').next())
            .map(|s| s.trim().to_ascii_lowercase());
        return Ok((ct, res.body.to_vec()));
    }
    Err(artifact_storage_error("3D 결과 다운로드 리디렉션이 너무 많아요."))
}

fn detect_thumbnail_mime(
    header_ct: Option<&str>,
    bytes: &[u8],
) -> Result<(&'static str, &'static str), ApiError> {
    let detected = if bytes.len() >= 8 && &bytes[0..4] == b"\x89PNG" {
        Some(("image/png", "png"))
    } else if bytes.len() >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff {
        Some(("image/jpeg", "jpg"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("image/webp", "webp"))
    } else {
        None
    };
    let Some((mime, ext)) = detected else {
        return Err(artifact_storage_error(
            "3D 썸네일이 지원되는 PNG/JPEG/WebP 형식이 아니에요.",
        ));
    };
    if let Some(h) = header_ct.filter(|s| !s.is_empty()) {
        if h != mime && h != "application/octet-stream" {
            return Err(artifact_storage_error(
                "3D 썸네일 콘텐츠 형식이 파일 내용과 일치하지 않아요.",
            ));
        }
    }
    Ok((mime, ext))
}

fn capture_ref_to_private_ref(c: CaptureObjectRef) -> PrivateObjectReference {
    let contract_version = if c.provider_id.is_some() {
        "toonspectrum.private-object-storage.v2".to_string()
    } else {
        "toonspectrum.supabase-object-storage.v1".to_string()
    };
    PrivateObjectReference {
        contract_version,
        provider_id: c.provider_id,
        purpose: c.purpose,
        digest: c.digest,
        object_path: c.object_path,
        byte_length: c.byte_length,
        content_type: c.content_type,
    }
}

pub(super) fn internalize_mesh_artifacts(
    state: &CoreState,
    user_id: &str,
    provider_job_id: &str,
    mut result: Value,
) -> Result<Value, ApiError> {
    let Some(backend) = CaptureStorageBackend::from_env() else {
        assert_mesh_create_ready(state)?;
        if let Value::Object(ref mut map) = result {
            map.insert("artifactPersistence".into(), json!("provider-temporary"));
        }
        return Ok(result);
    };

    let now_ms = unix_timestamp_ms();
    let glb_src = result
        .get("glbUrl")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let thumb_src = result
        .get("thumbnailUrl")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    if let Value::Object(ref mut map) = result {
        map.insert("artifactPersistence".into(), json!("private-object-storage"));
    }
    if !glb_src.is_empty() {
        let (ct, bytes) = fetch_bounded_artifact(state, &glb_src, MAX_STUDIO_GLB_BYTES)?;
        if let Some(c) = ct.as_deref().filter(|s| !s.is_empty()) {
            if c != "model/gltf-binary" && c != "application/octet-stream" {
                return Err(artifact_storage_error(
                    "3D 공급자가 GLB가 아닌 콘텐츠 형식을 반환했어요.",
                ));
            }
        }
        inspect_glb_envelope_bytes(&bytes, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES)
            .map_err(|_| artifact_storage_error("3D 공급자 결과가 유효한 GLB 파일이 아니에요."))?;
        let uploaded = backend
            .upload_immutable(
                state,
                &format!("mesh-glb:{provider_job_id}"),
                "model/gltf-binary",
                &bytes,
            )
            .map_err(|_| artifact_storage_error("3D 결과를 내부 저장소에 보관하지 못했어요."))?;
        let token = sign_mesh_artifact_token(
            state,
            user_id,
            capture_ref_to_private_ref(uploaded),
            &format!("{provider_job_id}.glb"),
            now_ms,
        )?;
        if let Value::Object(ref mut map) = result {
            map.insert(
                "glbUrl".into(),
                json!(format!(
                    "/api/creator-intelligence/mesh/artifacts/{}",
                    percent_encode_component(&token)
                )),
            );
        }
    }
    if !thumb_src.is_empty() {
        let (ct, bytes) = fetch_bounded_artifact(state, &thumb_src, MAX_THUMBNAIL_BYTES)?;
        let (mime, ext) = detect_thumbnail_mime(ct.as_deref(), &bytes)?;
        let uploaded = backend
            .upload_immutable(
                state,
                &format!("mesh-thumbnail:{provider_job_id}"),
                mime,
                &bytes,
            )
            .map_err(|_| artifact_storage_error("3D 썸네일을 내부 저장소에 보관하지 못했어요."))?;
        let token = sign_mesh_artifact_token(
            state,
            user_id,
            capture_ref_to_private_ref(uploaded),
            &format!("{provider_job_id}.{ext}"),
            now_ms,
        )?;
        if let Value::Object(ref mut map) = result {
            map.insert(
                "thumbnailUrl".into(),
                json!(format!(
                    "/api/creator-intelligence/mesh/artifacts/{}",
                    percent_encode_component(&token)
                )),
            );
        }
    }
    Ok(result)
}

pub(super) fn signed_mesh_artifact_read(
    state: &CoreState,
    artifact: &VerifiedMeshArtifact,
) -> Result<String, ApiError> {
    let Some(backend) = CaptureStorageBackend::from_env() else {
        return Err(artifact_storage_error("3D 결과 내부 저장소에 연결할 수 없어요."));
    };
    let capture_ref = CaptureObjectRef {
        contract_version: artifact.object.contract_version.clone(),
        provider_id: artifact.object.provider_id.clone(),
        purpose: artifact.object.purpose.clone(),
        digest: artifact.object.digest.clone(),
        object_path: artifact.object.object_path.clone(),
        byte_length: artifact.object.byte_length,
        content_type: artifact.object.content_type.clone(),
    };
    let signed = backend
        .signed_read_url(state, &capture_ref, SIGNED_READ_SECONDS)
        .map_err(|_| artifact_storage_error("3D 결과 내부 저장소에 연결할 수 없어요."))?;
    if signed.bytes().any(|b| b <= 0x20 || b == 0x7f) || safe_https_str(&signed).is_empty() {
        return Err(artifact_storage_error(
            "3D 결과 내부 저장소가 안전하지 않은 서명 주소를 반환했어요.",
        ));
    }
    Ok(signed)
}
