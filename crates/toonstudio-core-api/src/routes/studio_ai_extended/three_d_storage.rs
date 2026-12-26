#![forbid(unsafe_code)]
//! 3D 생성 공급자 식별자 AES-256-GCM 봉인 및 WAL 외부(R2/디스크/바운디드 메모리) GLB 아티팩트 저장소.
//! WAL 본문에는 원시 GLB 바이트와 평문 공급자 식별자를 절대 저장하지 않는다.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::super::admin_production_changes::capture_storage::CaptureStorageBackend;
use super::super::CoreState;
use super::three_d_input::STUDIO_3D_MAX_ARTIFACT_BYTES;
use super::three_d_jobs_ledger::{StoredArtifactMetadata, MAX_3D_JOBS};
use super::three_d_providers_http::{ProviderDownloadResult, ProviderIdentity};
use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::crypto::{base64url_decode, base64url_encode, random_bytes, random_uuid_v4, sha256, sha256_hex};
use crate::security_middleware::ApiError;

const IN_MEMORY_MAX_TOTAL_BYTES: usize = 256 * 1024 * 1024;
const IDENTITY_AAD_PREFIX: &str = "toonstudio:studio-3d-identity:v1:";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ArtifactStorageRef {
    PrivateObject {
        reference: Value,
    },
    LocalFile {
        relative_path: String,
    },
    InMemory,
}

impl ArtifactStorageRef {
    pub(super) fn valid(&self) -> bool {
        match self {
            Self::PrivateObject { reference } => reference.is_object(),
            Self::LocalFile { relative_path } => is_safe_relative_glb_path(relative_path),
            Self::InMemory => true,
        }
    }
}

#[derive(Default)]
struct InMemoryCacheInner {
    blobs: BTreeMap<String, Vec<u8>>,
    order: VecDeque<String>,
    total_bytes: usize,
}

pub(super) enum PendingImport {
    Downloaded(ProviderDownloadResult),
    Stored(Box<StoredArtifactMetadata>),
}

impl PendingImport {
    fn bytes(&self) -> usize {
        match self {
            Self::Downloaded(file) => file.bytes.len(),
            Self::Stored(_) => 0,
        }
    }
}

#[derive(Default)]
pub struct ThreeDArtifactRuntime {
    inner: Mutex<InMemoryCacheInner>,
    // 유료 원본을 다시 요청하지 않고 저장만 재시도한다. 원장에는 원본을 넣지 않는다.
    pending: Mutex<BTreeMap<String, (u64, PendingImport)>>,
}

impl ThreeDArtifactRuntime {
    pub(super) fn defer_import(&self, job_id: &str, deadline: u64, model: PendingImport) -> bool {
        let now = crate::crypto::unix_timestamp_ms();
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.retain(|_, (expires, _)| *expires > now);
        let used: usize = pending.values().map(|(_, file)| file.bytes()).sum();
        if deadline <= now
            || pending.len() >= MAX_3D_JOBS
            || used.saturating_add(model.bytes()) > IN_MEMORY_MAX_TOTAL_BYTES
        {
            return false;
        }
        pending.insert(job_id.to_string(), (deadline, model));
        true
    }

    pub(super) fn take_import(&self, job_id: &str, now: u64) -> Option<PendingImport> {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.retain(|_, (expires, _)| *expires > now);
        pending.remove(job_id).map(|(_, file)| file)
    }

    fn put(&self, sha256_key: &str, bytes: &[u8]) -> Result<(), ApiError> {
        if bytes.is_empty() || bytes.len() > IN_MEMORY_MAX_TOTAL_BYTES {
            return Err(artifact_storage_unavailable());
        }
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if g.blobs.contains_key(sha256_key) {
            return Ok(());
        }
        while g.total_bytes.saturating_add(bytes.len()) > IN_MEMORY_MAX_TOTAL_BYTES {
            let Some(oldest) = g.order.pop_front() else {
                break;
            };
            if let Some(removed) = g.blobs.remove(&oldest) {
                g.total_bytes = g.total_bytes.saturating_sub(removed.len());
            }
        }
        if g.total_bytes.saturating_add(bytes.len()) > IN_MEMORY_MAX_TOTAL_BYTES {
            return Err(artifact_storage_unavailable());
        }
        g.total_bytes = g.total_bytes.saturating_add(bytes.len());
        g.blobs.insert(sha256_key.to_string(), bytes.to_vec());
        g.order.push_back(sha256_key.to_string());
        Ok(())
    }

    fn get(&self, sha256_key: &str) -> Option<Vec<u8>> {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.blobs.get(sha256_key).cloned()
    }
}

pub(super) fn artifact_storage_unavailable() -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": "STUDIO_3D_ARTIFACT_STORAGE_UNAVAILABLE",
            "message": "3D 아티팩트 외부 저장소가 구성되지 않았거나 접근할 수 없어요.",
        }),
    )
}

fn explicit_artifact_dir() -> Option<PathBuf> {
    std::env::var("STUDIO_3D_ARTIFACT_DIR")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn non_prod_db_artifact_dir() -> Option<PathBuf> {
    let raw = std::env::var("TOONSTUDIO_RUST_DB_PATH").ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = PathBuf::from(trimmed);
    path.parent().map(Path::to_path_buf)
}

fn resolve_local_base_dir(state: &CoreState) -> Option<PathBuf> {
    if let Some(dir) = explicit_artifact_dir() {
        return Some(dir);
    }
    if !state.config.is_production() {
        return non_prod_db_artifact_dir();
    }
    None
}

/// 운영 환경에서는 R2/CaptureStorage 또는 명시 `STUDIO_3D_ARTIFACT_DIR`가 없으면 fail-closed 503을 반환한다.
pub(super) fn assert_off_wal_storage_ready(state: &CoreState) -> Result<(), ApiError> {
    if CaptureStorageBackend::from_env().is_some() || explicit_artifact_dir().is_some() {
        return Ok(());
    }
    if state.config.is_production() {
        return Err(artifact_storage_unavailable());
    }
    Ok(())
}

fn is_lower_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_safe_relative_glb_path(rel: &str) -> bool {
    let Some(rest) = rel.strip_prefix("studio-3d-artifacts/sha256/") else {
        return false;
    };
    let Some((prefix, file)) = rest.split_once('/') else {
        return false;
    };
    let Some(hex) = file.strip_suffix(".glb") else {
        return false;
    };
    prefix.len() == 2 && is_lower_hex64(hex) && &hex[..2] == prefix
}

/// GLB 바이너리를 WAL 외부 저장소에 원자적으로 저장한다(1순위 R2/CaptureStorage, 2순위 로컬 디렉터리, 3순위 비운영 메모리).
pub(super) fn persist_glb_off_wal(
    state: &CoreState,
    user_id: &str,
    job_id: &str,
    mime_type: &str,
    bytes: &[u8],
) -> Result<ArtifactStorageRef, ApiError> {
    if !(20..=STUDIO_3D_MAX_ARTIFACT_BYTES).contains(&bytes.len()) {
        return Err(artifact_storage_unavailable());
    }
    let digest_hex = sha256_hex(bytes);
    if let Some(backend) = CaptureStorageBackend::from_env() {
        let control = json!({
            "documentId": "studio-3d-generation",
            "userId": user_id,
            "jobId": job_id,
            "labels": { "scope": "studio-3d-glb" },
        })
        .to_string();
        let reference = backend
            .upload_immutable_v2(state, "derived", bytes, mime_type, &control)
            .map_err(|_| artifact_storage_unavailable())?;
        return Ok(ArtifactStorageRef::PrivateObject { reference });
    }
    if let Some(base_dir) = resolve_local_base_dir(state) {
        let rel = format!("studio-3d-artifacts/sha256/{}/{digest_hex}.glb", &digest_hex[..2]);
        let target = base_dir.join(&rel);
        let parent = target.parent().ok_or_else(artifact_storage_unavailable)?;
        std::fs::create_dir_all(parent).map_err(|_| artifact_storage_unavailable())?;
        let tmp_name = format!("{digest_hex}.{}.tmp", random_uuid_v4());
        let tmp_path = parent.join(tmp_name);
        let write_res = (|| -> std::io::Result<()> {
            let mut file = std::fs::File::create(&tmp_path)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            std::fs::rename(&tmp_path, &target)?;
            Ok(())
        })();
        if write_res.is_err() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(artifact_storage_unavailable());
        }
        return Ok(ArtifactStorageRef::LocalFile { relative_path: rel });
    }
    if state.config.is_production() {
        return Err(artifact_storage_unavailable());
    }
    state.three_d_artifacts.put(&digest_hex, bytes)?;
    Ok(ArtifactStorageRef::InMemory)
}

/// WAL 메타데이터 참조로 GLB 바이너리를 로드하고 길이·SHA-256 무결성을 검증한다.
pub(super) fn load_glb_off_wal(
    state: &CoreState,
    storage_ref: &ArtifactStorageRef,
    expected_mime: &str,
    expected_len: usize,
    expected_sha256: &str,
) -> Result<Vec<u8>, ApiError> {
    if !(20..=STUDIO_3D_MAX_ARTIFACT_BYTES).contains(&expected_len) || !is_lower_hex64(expected_sha256) {
        return Err(artifact_storage_unavailable());
    }
    let bytes = match storage_ref {
        ArtifactStorageRef::PrivateObject { reference } => {
            let backend = CaptureStorageBackend::from_env().ok_or_else(artifact_storage_unavailable)?;
            backend
                .fetch_signed_object(
                    state,
                    reference,
                    expected_mime,
                    expected_len,
                    expected_sha256,
                    STUDIO_3D_MAX_ARTIFACT_BYTES,
                )
                .map_err(|_| artifact_storage_unavailable())?
        }
        ArtifactStorageRef::LocalFile { relative_path } => {
            if !is_safe_relative_glb_path(relative_path) {
                return Err(artifact_storage_unavailable());
            }
            let base_dir = resolve_local_base_dir(state).ok_or_else(artifact_storage_unavailable)?;
            let target = base_dir.join(relative_path);
            std::fs::read(&target).map_err(|_| artifact_storage_unavailable())?
        }
        ArtifactStorageRef::InMemory => {
            if state.config.is_production() {
                return Err(artifact_storage_unavailable());
            }
            state
                .three_d_artifacts
                .get(expected_sha256)
                .ok_or_else(artifact_storage_unavailable)?
        }
    };
    if bytes.len() != expected_len || sha256_hex(&bytes) != expected_sha256 {
        return Err(artifact_storage_unavailable());
    }
    Ok(bytes)
}

fn identity_seal_key(state: &CoreState) -> Result<[u8; 32], ApiError> {
    if let Ok(v) = std::env::var("STUDIO_3D_JOB_SECRET") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(sha256(trimmed.as_bytes()));
        }
    }
    let fallback = state.config.auth_session_secret.trim();
    if fallback.is_empty() {
        return Err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "3D generation identity encryption is not configured.",
            }),
        ));
    }
    Ok(sha256(fallback.as_bytes()))
}

pub(super) fn seal_provider_identity(
    state: &CoreState,
    job_id: &str,
    identity: &ProviderIdentity,
) -> Result<String, ApiError> {
    let key = identity_seal_key(state)?;
    let iv_vec = random_bytes(12).map_err(|_| artifact_storage_unavailable())?;
    let iv: [u8; 12] = iv_vec
        .try_into()
        .map_err(|_| artifact_storage_unavailable())?;
    let plain = serde_json::to_vec(identity).map_err(|_| artifact_storage_unavailable())?;
    let aad = format!("{IDENTITY_AAD_PREFIX}{job_id}");
    let (cipher, tag) = aes256_gcm_encrypt(&key, &iv, aad.as_bytes(), &plain);
    let mut packed = Vec::with_capacity(12 + 16 + cipher.len());
    packed.extend_from_slice(&iv);
    packed.extend_from_slice(&tag);
    packed.extend_from_slice(&cipher);
    Ok(base64url_encode(&packed))
}

pub(super) fn open_provider_identity(
    state: &CoreState,
    job_id: &str,
    sealed: &str,
) -> Result<ProviderIdentity, ApiError> {
    let key = identity_seal_key(state)?;
    let raw = base64url_decode(sealed).ok_or_else(identity_unavailable)?;
    let (iv, rest) = raw.split_first_chunk::<12>().ok_or_else(identity_unavailable)?;
    let (tag, cipher) = rest.split_first_chunk::<16>().ok_or_else(identity_unavailable)?;
    let aad = format!("{IDENTITY_AAD_PREFIX}{job_id}");
    let plain = aes256_gcm_decrypt(&key, iv, aad.as_bytes(), cipher, tag)
        .ok_or_else(identity_unavailable)?;
    serde_json::from_slice(&plain).map_err(|_| identity_unavailable())
}

fn identity_unavailable() -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": "3D generation provider identity is unavailable.",
        }),
    )
}
