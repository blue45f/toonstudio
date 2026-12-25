#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 WAL 외부(R2/CaptureStorage · 로컬 디스크 · 비운영 메모리) 저장소.
//!
//! 원시 이미지 바이트는 절대 WAL JSON에 저장하지 않으며,
//! 디스크/오브젝트 저장소가 활성화된 경우 첨부 완료 사진은 64 MiB RAM 캐시를 점유하지 않는다.

use std::io::Write;
use std::path::PathBuf;

use serde_json::{json, Value};

use super::types::{
    is_safe_relative_attachment_path, service_unavailable_code, ReviewAttachmentStorageRef,
    ATTACHMENT_MAX_UPLOAD_BYTES,
};
use super::{CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger};
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

#[derive(Debug, Clone)]
pub(super) struct RetiredAttachment {
    pub id: String,
    pub storage_ref: Option<ReviewAttachmentStorageRef>,
    pub shared_private_object: bool,
}

pub(super) fn attachment_storage_unavailable() -> ApiError {
    service_unavailable_code(
        "review_attachment_storage_unavailable",
        "후기 사진 영속 저장소가 구성되지 않았거나 접근할 수 없어요.",
    )
}

pub(super) fn attachment_content_unavailable() -> ApiError {
    service_unavailable_code(
        "review_attachment_content_unavailable",
        "후기 사진 콘텐츠를 불러올 수 없어요.",
    )
}

pub(super) fn resolve_local_base_dir(
    runtime: &CreatorMarketplaceAttachmentRuntime,
) -> Option<PathBuf> {
    if let Some(dir) = runtime.local_dir_override() {
        return Some(dir);
    }
    if let Some(dir) = std::env::var("MARKET_REVIEW_ATTACHMENT_DIR")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
    {
        return Some(PathBuf::from(dir));
    }
    let raw_db = std::env::var("TOONSTUDIO_RUST_DB_PATH").ok()?;
    let trimmed = raw_db.trim();
    if trimmed.is_empty() {
        return None;
    }
    let db_path = PathBuf::from(trimmed);
    let parent = db_path.parent().map(|p| {
        if p.as_os_str().is_empty() {
            PathBuf::from(".")
        } else {
            p.to_path_buf()
        }
    })?;
    Some(parent.join("review-attachments"))
}

pub(super) fn has_durable_storage(runtime: &CreatorMarketplaceAttachmentRuntime) -> bool {
    CaptureStorageBackend::from_env().is_some() || resolve_local_base_dir(runtime).is_some()
}

/// 운영 환경에서 외부 오브젝트 저장소 또는 디스크 경로가 없으면 fail-closed 503을 반환한다.
pub(super) fn assert_off_wal_storage_ready(
    state: &CoreState,
    runtime: &CreatorMarketplaceAttachmentRuntime,
) -> Result<(), ApiError> {
    if has_durable_storage(runtime) {
        return Ok(());
    }
    if state.config.is_production() {
        return Err(attachment_storage_unavailable());
    }
    Ok(())
}

pub(super) fn ledger_user_draft_bytes(
    ledger: &CreatorMarketplaceLedger,
    owner_id: &str,
    exclude_attachment_id: Option<&str>,
    now_ms: u64,
) -> usize {
    ledger
        .review_attachments
        .values()
        .filter(|a| {
            a.owner_id == owner_id
                && exclude_attachment_id.is_none_or(|ex| a.id != ex)
                && a.review_id.is_none()
                && a.state == "ready"
                && a.expires_at_ms > now_ms
        })
        .map(|a| a.byte_length.unwrap_or(0))
        .fold(0, usize::saturating_add)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn persist_attachment_bytes(
    state: &CoreState,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    attachment_id: &str,
    owner_id: &str,
    resource_id: &str,
    content_type: &str,
    bytes: &[u8],
    expires_at_ms: Option<u64>,
    now_ms: u64,
) -> Result<ReviewAttachmentStorageRef, ApiError> {
    if bytes.is_empty() || bytes.len() > ATTACHMENT_MAX_UPLOAD_BYTES {
        return Err(attachment_storage_unavailable());
    }
    if let Some(backend) = CaptureStorageBackend::from_env() {
        let control = json!({
            "documentId": "creator-marketplace-review-attachment",
            "ownerId": owner_id,
            "resourceId": resource_id,
            "attachmentId": attachment_id,
            "labels": { "scope": "market-review-attachment" },
        })
        .to_string();
        let reference = backend
            .upload_immutable_v2(state, "derived", bytes, content_type, &control)
            .map_err(|_| attachment_storage_unavailable())?;
        return Ok(ReviewAttachmentStorageRef::PrivateObject { reference });
    }
    if let Some(base_dir) = resolve_local_base_dir(runtime) {
        let id_lower = attachment_id.to_ascii_lowercase();
        if !is_valid_uuid(&id_lower) {
            return Err(attachment_storage_unavailable());
        }
        let rel = format!("{}/{id_lower}.bin", &id_lower[..2]);
        let target = base_dir.join(&rel);
        let parent = target.parent().ok_or_else(attachment_storage_unavailable)?;
        std::fs::create_dir_all(parent).map_err(|_| attachment_storage_unavailable())?;
        let tmp_path = parent.join(format!("{id_lower}.{}.tmp", random_uuid_v4()));
        let write_res = (|| -> std::io::Result<()> {
            let mut file = std::fs::File::create(&tmp_path)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            std::fs::rename(&tmp_path, &target)?;
            Ok(())
        })();
        if write_res.is_err() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(attachment_storage_unavailable());
        }
        return Ok(ReviewAttachmentStorageRef::LocalFile { relative_path: rel });
    }
    if state.config.is_production() {
        return Err(attachment_storage_unavailable());
    }
    runtime.put_bytes(attachment_id, bytes.to_vec(), expires_at_ms, owner_id, now_ms)?;
    Ok(ReviewAttachmentStorageRef::InMemory)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn load_attachment_bytes(
    state: &CoreState,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    attachment_id: &str,
    storage_ref: Option<&ReviewAttachmentStorageRef>,
    expected_mime: &str,
    expected_len: usize,
    expected_sha256: &str,
    now_ms: u64,
) -> Result<Vec<u8>, ApiError> {
    match storage_ref {
        Some(ReviewAttachmentStorageRef::PrivateObject { reference }) => {
            let backend =
                CaptureStorageBackend::from_env().ok_or_else(attachment_content_unavailable)?;
            backend
                .fetch_signed_object(
                    state,
                    reference,
                    expected_mime,
                    expected_len,
                    expected_sha256,
                    ATTACHMENT_MAX_UPLOAD_BYTES,
                )
                .map_err(|_| attachment_content_unavailable())
        }
        Some(ReviewAttachmentStorageRef::LocalFile { relative_path }) => {
            if !is_safe_relative_attachment_path(relative_path) {
                return Err(attachment_content_unavailable());
            }
            let base_dir =
                resolve_local_base_dir(runtime).ok_or_else(attachment_content_unavailable)?;
            let target = base_dir.join(relative_path);
            std::fs::read(&target).map_err(|_| attachment_content_unavailable())
        }
        Some(ReviewAttachmentStorageRef::InMemory) | None => {
            if state.config.is_production() {
                return Err(attachment_content_unavailable());
            }
            runtime
                .get_bytes(attachment_id, now_ms)
                .ok_or_else(attachment_content_unavailable)
        }
    }
}

fn extract_private_object_digest(reference: &Value) -> Option<&str> {
    if let Some(raw) = reference.get("digest").and_then(Value::as_str) {
        let trimmed = raw.trim();
        let stripped = trimmed.strip_prefix("sha256:").unwrap_or(trimmed);
        if !stripped.is_empty() {
            return Some(stripped);
        }
    }
    if let Some(path) = reference.get("objectPath").and_then(Value::as_str) {
        if let Some(hex) = path
            .rsplit('/')
            .next()
            .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Some(hex);
        }
    }
    None
}

pub(super) fn has_other_private_object_ref(
    ledger: &CreatorMarketplaceLedger,
    exclude_id: &str,
    storage_ref: Option<&ReviewAttachmentStorageRef>,
) -> bool {
    let Some(ReviewAttachmentStorageRef::PrivateObject { reference }) = storage_ref else {
        return false;
    };
    let target_path = reference.get("objectPath").and_then(Value::as_str);
    let target_digest = extract_private_object_digest(reference);
    ledger.review_attachments.values().any(|other| {
        if other.id == exclude_id || !matches!(other.state.as_str(), "ready" | "uploading") {
            return false;
        }
        if other.state == "uploading" {
            if let (Some(td), Some(od)) = (target_digest, other.digest.as_deref()) {
                let od_norm = od.trim().strip_prefix("sha256:").unwrap_or(od.trim());
                if od_norm.eq_ignore_ascii_case(td) {
                    return true;
                }
            }
        }
        match other.storage_ref.as_ref() {
            Some(ReviewAttachmentStorageRef::PrivateObject { reference: r }) => {
                if let Some(tp) = target_path {
                    r.get("objectPath").and_then(Value::as_str) == Some(tp)
                } else {
                    r == reference
                }
            }
            _ => false,
        }
    })
}

pub(super) fn sweep_expired_drafts_in_ledger(
    ledger: &mut CreatorMarketplaceLedger,
    now_ms: u64,
) -> Vec<RetiredAttachment> {
    let mut expired = Vec::new();
    for att in ledger.review_attachments.values_mut() {
        if att.review_id.is_none()
            && att.expires_at_ms <= now_ms
            && matches!(att.state.as_str(), "reserved" | "uploading" | "ready")
        {
            att.state = "deleting".into();
            att.updated_at_ms = now_ms;
            expired.push((att.id.clone(), att.storage_ref.take()));
        }
    }
    expired
        .into_iter()
        .map(|(id, storage_ref)| {
            let shared = has_other_private_object_ref(ledger, &id, storage_ref.as_ref());
            RetiredAttachment {
                id,
                storage_ref,
                shared_private_object: shared,
            }
        })
        .collect()
}

fn finalize_deleted_attachments(
    state: &CoreState,
    ledger: &std::sync::Mutex<CreatorMarketplaceLedger>,
    ids: &[String],
) {
    if ids.is_empty() {
        return;
    }
    let has_deleting = ledger
        .lock()
        .ok()
        .is_some_and(|g| {
            ids.iter().any(|id| {
                g.review_attachments
                    .get(id)
                    .is_some_and(|a| a.state == "deleting")
            })
        });
    if !has_deleting {
        return;
    }
    let now_ms = unix_timestamp_ms();
    let _ = run_ledger(state, ledger, false, |d| {
        for id in ids {
            if let Some(att) = d.review_attachments.get_mut(id) {
                if att.state == "deleting" {
                    att.state = "deleted".into();
                    att.updated_at_ms = now_ms;
                }
            }
        }
        Ok(Value::Null)
    });
}

pub(super) fn cleanup_retired_attachments(
    state: &CoreState,
    ledger: &std::sync::Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    retired: &[RetiredAttachment],
) {
    let mut cleaned_ids = Vec::new();
    for item in retired {
        runtime.remove_bytes(&item.id);
        let cleaned = match item.storage_ref.as_ref() {
            Some(ReviewAttachmentStorageRef::LocalFile { relative_path }) => {
                if is_safe_relative_attachment_path(relative_path) {
                    if let Some(base_dir) = resolve_local_base_dir(runtime) {
                        match std::fs::remove_file(base_dir.join(relative_path)) {
                            Ok(()) => true,
                            Err(e) if e.kind() == std::io::ErrorKind::NotFound => true,
                            Err(_) => false,
                        }
                    } else {
                        false
                    }
                } else {
                    true
                }
            }
            Some(ReviewAttachmentStorageRef::PrivateObject { reference })
                if !item.shared_private_object =>
            {
                if let Some(backend) = CaptureStorageBackend::from_env() {
                    backend.delete_object(state, reference).is_ok()
                } else {
                    false
                }
            }
            _ => true,
        };
        if cleaned {
            cleaned_ids.push(item.id.clone());
        }
    }
    finalize_deleted_attachments(state, ledger, &cleaned_ids);
}
