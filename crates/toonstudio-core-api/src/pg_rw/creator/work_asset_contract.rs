#![forbid(unsafe_code)]
//! `studio-work-asset` 계약 상수, 식별자/쿼리 검증 및 순수 플래닝 헬퍼.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use crate::pg_rw::creator::bg3d_bundle_contract::{exact_keys, serialize_canonical_json};
use crate::pg_rw::creator::{is_sha256_hex, is_sha256_prefixed, is_uuid_v4_or_v8};
use crate::pg_rw::PgRwError;

pub const WORK_ASSET_CONTRACT_VERSION: u32 = 1;
pub const WORK_ASSET_LAYER_LIFT_BATCH_VERSION: u32 = 1;
pub const WORK_ASSET_ADMISSION_ENV: &str = "STUDIO_WORK_ASSET_ADMISSION";
pub const WORK_ASSET_ADMISSION_TOKEN: &str = "enable-immutable-readonly-work-assets-v1";

pub const WORK_ASSET_MAX_DESCRIPTOR_BYTES: usize = 2 * 1024;
pub const WORK_ASSET_MAX_ASSETS_PER_WORK: usize = 250;
pub const WORK_ASSET_MAX_TOMBSTONES_PER_WORK: usize = 5_000;
pub const WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK: u64 = 256 * 1024 * 1024;
pub const WORK_ASSET_MAX_IMAGE_AXIS: u32 = 16_384;
pub const WORK_ASSET_MAX_IMAGE_DECODED_BYTES: u64 = 64 * 1024 * 1024;
pub const WORK_ASSET_MAX_IMAGE_PIXELS: u64 = WORK_ASSET_MAX_IMAGE_DECODED_BYTES / 4;
pub const WORK_ASSET_MAX_BYTES_IMAGE: usize = 8 * 1024 * 1024;
pub const WORK_ASSET_MAX_BYTES_MODEL: usize = 12 * 1024 * 1024;
pub const WORK_ASSET_GLB_MAX_JSON_BYTES: usize = 2 * 1024 * 1024;

pub const WORK_ASSET_SIGNED_READ_MIN_SECS: u64 = 30;
pub const WORK_ASSET_SIGNED_READ_MAX_SECS: u64 = 300;
pub const WORK_ASSET_SIGNED_READ_DEFAULT_SECS: u64 = 120;

pub const WORK_VRM_CUT_SCENE_BYTES: usize = 2 * 1024 * 1024;
pub const WORK_VRM_CUT_BODY_BYTES: usize = 32 * 1024 * 1024;
pub const WORK_VRM_CUT_MAX_ATTACHMENTS: usize = 12;
pub const WORK_VRM_CUT_RESERVED_PREFIX: &str = "vrmcut-";
pub const LINKED_3D_PASS_ASSET_ID_PREFIX: &str = "linked3d-pass-sha256-";

/// 마이그레이션 `0048`이 `0024`의 `creator_asset_storage_object_contract_check`를
/// `toonspectrum.private-object-storage.v2` (+ `providerId NOT NULL`)로 승격했다.
pub const PRIVATE_OBJECT_STORAGE_CONTRACT_V2: &str = "toonspectrum.private-object-storage.v2";
pub const PRIVATE_OBJECT_STORAGE_CONTRACT_V2_ALIAS: &str = "toonstudio.private-object-storage.v2";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IntrinsicImage {
    pub width: u32,
    pub height: u32,
    pub decoded_rgba_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageObjectRef {
    pub contract_version: String,
    pub provider_id: String,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub byte_length: u64,
    pub content_type: String,
}

impl StorageObjectRef {
    pub fn expected_source(sha256: &str, byte_length: u64, content_type: &str) -> Self {
        Self::expected("source", sha256, byte_length, content_type)
    }

    pub fn expected(purpose: &str, sha256: &str, byte_length: u64, content_type: &str) -> Self {
        let prefix = if sha256.len() >= 2 { &sha256[..2] } else { "" };
        Self {
            contract_version: PRIVATE_OBJECT_STORAGE_CONTRACT_V2.to_string(),
            provider_id: String::new(),
            purpose: purpose.to_string(),
            digest: format!("sha256:{sha256}"),
            object_path: format!("sha256/{prefix}/{sha256}"),
            byte_length,
            content_type: content_type.to_string(),
        }
    }

    pub fn to_json(&self) -> Value {
        json!({
            "contractVersion": self.contract_version,
            "providerId": self.provider_id,
            "purpose": self.purpose,
            "digest": self.digest,
            "objectPath": self.object_path,
            "byteLength": self.byte_length,
            "contentType": self.content_type,
        })
    }

    pub fn from_json(value: &Value) -> Result<Self, &'static str> {
        let obj = value.as_object().ok_or("오브젝트 참조는 객체여야 해요.")?;
        if !exact_keys(
            obj,
            &[
                "contractVersion",
                "providerId",
                "purpose",
                "digest",
                "objectPath",
                "byteLength",
                "contentType",
            ],
        ) {
            return Err("오브젝트 참조 필드가 올바르지 않아요.");
        }
        let contract_version = obj
            .get("contractVersion")
            .and_then(Value::as_str)
            .filter(|v| {
                matches!(
                    *v,
                    PRIVATE_OBJECT_STORAGE_CONTRACT_V2 | PRIVATE_OBJECT_STORAGE_CONTRACT_V2_ALIAS
                )
            })
            .ok_or("오브젝트 참조 계약 버전이 올바르지 않아요.")?;
        let provider_id = obj
            .get("providerId")
            .and_then(Value::as_str)
            .filter(|v| matches!(*v, "supabase" | "cloudflare-r2" | "backblaze-b2"))
            .ok_or("오브젝트 저장소 공급자가 올바르지 않아요.")?;
        let purpose = obj
            .get("purpose")
            .and_then(Value::as_str)
            .filter(|v| matches!(*v, "source" | "derived" | "export"))
            .ok_or("오브젝트 용도가 올바르지 않아요.")?;
        let digest = obj
            .get("digest")
            .and_then(Value::as_str)
            .filter(|v| is_sha256_prefixed(v))
            .ok_or("오브젝트 digest가 올바르지 않아요.")?;
        let hex = &digest[7..];
        let object_path = obj
            .get("objectPath")
            .and_then(Value::as_str)
            .filter(|v| *v == format!("sha256/{}/{hex}", &hex[..2]))
            .ok_or("오브젝트 경로가 올바르지 않아요.")?;
        let byte_length = obj
            .get("byteLength")
            .and_then(Value::as_u64)
            .filter(|&n| (1..=5_368_709_120).contains(&n))
            .ok_or("오브젝트 크기가 올바르지 않아요.")?;
        let content_type = obj
            .get("contentType")
            .and_then(Value::as_str)
            .filter(|v| (3..=160).contains(&v.len()) && v.contains('/'))
            .ok_or("오브젝트 contentType이 올바르지 않아요.")?;
        Ok(Self {
            contract_version: contract_version.to_string(),
            provider_id: provider_id.to_string(),
            purpose: purpose.to_string(),
            digest: digest.to_string(),
            object_path: object_path.to_string(),
            byte_length,
            content_type: content_type.to_string(),
        })
    }

    pub fn matches_expected(&self, expected: &Self) -> bool {
        let content_ok = self.purpose == expected.purpose
            && self.digest == expected.digest
            && self.object_path == expected.object_path
            && self.byte_length == expected.byte_length
            && self.content_type == expected.content_type;
        if !content_ok {
            return false;
        }
        if expected.provider_id.is_empty() {
            matches!(
                self.provider_id.as_str(),
                "supabase" | "cloudflare-r2" | "backblaze-b2"
            )
        } else {
            self.provider_id == expected.provider_id
        }
    }
}

#[derive(Debug, Clone)]
pub struct WorkAssetWriteInput {
    pub work_id: String,
    pub asset_id: String,
    pub element_type: String,
    pub mime_type: String,
    pub descriptor: Value,
    pub payload: Vec<u8>,
    pub sha256: String,
    pub intrinsic_image: Option<IntrinsicImage>,
    pub storage_object: StorageObjectRef,
}

#[derive(Debug, Clone)]
pub struct ExistingAssetMeta {
    pub asset_id: String,
    pub element_type: String,
    pub sha256: String,
    pub descriptor: Value,
    pub intrinsic_image: Option<IntrinsicImage>,
}

#[derive(Debug, Clone)]
pub struct LayerLiftEntry {
    pub role: &'static str,
    pub asset_id: String,
    pub descriptor: Value,
    pub expected_sha256: String,
    pub byte_size: usize,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone)]
pub struct LayerLiftBatchMetadata {
    pub batch_id: String,
    pub assets: [LayerLiftEntry; 2],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanupCandidate {
    pub element_type: String,
    pub sha256: String,
    pub uploaded_by: Option<String>,
}

pub fn max_bytes_for_element_type(element_type: &str) -> Option<usize> {
    match element_type {
        "image" => Some(WORK_ASSET_MAX_BYTES_IMAGE),
        "vrm" | "background3d" => Some(WORK_ASSET_MAX_BYTES_MODEL),
        _ => None,
    }
}

pub fn is_valid_element_type(raw: &str) -> bool {
    matches!(raw, "image" | "vrm" | "background3d")
}

pub fn is_valid_generated_purpose(raw: &str) -> bool {
    matches!(raw, "derived" | "export")
}

pub fn has_disallowed_control_char(raw: &str) -> bool {
    raw.chars().any(|ch| {
        let cp = ch as u32;
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    })
}

pub fn is_exact_asset_id(raw: &str) -> bool {
    let char_len = raw.encode_utf16().count();
    (1..=160).contains(&char_len) && !raw.trim().is_empty() && !has_disallowed_control_char(raw)
}

pub fn normalize_work_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let len = trimmed.encode_utf16().count();
    if (1..=160).contains(&len) && !trimmed.contains('\0') {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn is_vrm_cut_anchor_id(raw: &str) -> bool {
    raw.strip_prefix(WORK_VRM_CUT_RESERVED_PREFIX)
        .is_some_and(is_uuid_v4_or_v8)
}

pub fn is_vrm_cut_reserved_asset_id(raw: &str) -> bool {
    raw.starts_with(WORK_VRM_CUT_RESERVED_PREFIX)
}

pub fn is_linked_3d_pass_server_asset_id(raw: &str) -> bool {
    raw.strip_prefix(LINKED_3D_PASS_ASSET_ID_PREFIX)
        .is_some_and(is_sha256_hex)
}

pub fn is_admission_opted_in(raw: Option<&str>) -> bool {
    raw == Some(WORK_ASSET_ADMISSION_TOKEN)
}

pub fn parse_expires_in_seconds(raw: Option<&str>) -> Result<u64, &'static str> {
    let Some(s) = raw else {
        return Ok(WORK_ASSET_SIGNED_READ_DEFAULT_SECS);
    };
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return Err("서명 URL 유효 시간은 30초에서 300초 사이여야 해요.");
    }
    if s.len() > 1 && s.starts_with('0') {
        return Err("서명 URL 유효 시간은 30초에서 300초 사이여야 해요.");
    }
    let val = s
        .parse::<u64>()
        .map_err(|_| "서명 URL 유효 시간은 30초에서 300초 사이여야 해요.")?;
    if !(WORK_ASSET_SIGNED_READ_MIN_SECS..=WORK_ASSET_SIGNED_READ_MAX_SECS).contains(&val) {
        return Err("서명 URL 유효 시간은 30초에서 300초 사이여야 해요.");
    }
    Ok(val)
}

pub fn parse_expected_sha256(raw: &str) -> Result<String, &'static str> {
    if is_sha256_hex(raw) {
        Ok(raw.to_string())
    } else {
        Err("expectedSha256 형식이 올바르지 않아요.")
    }
}

pub fn parse_expected_digest(raw: &str) -> Result<String, &'static str> {
    if is_sha256_prefixed(raw) {
        Ok(raw.to_string())
    } else {
        Err("삭제할 생성물 digest가 올바르지 않아요.")
    }
}

pub fn is_idempotent_replay(existing: &ExistingAssetMeta, incoming: &WorkAssetWriteInput) -> bool {
    if existing.element_type != incoming.element_type
        || existing.sha256 != incoming.sha256
        || existing.intrinsic_image != incoming.intrinsic_image
    {
        return false;
    }
    match (
        serialize_canonical_json(&existing.descriptor),
        serialize_canonical_json(&incoming.descriptor),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

pub fn quota_error(quota: &str, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.to_string(),
        details: Some(json!({ "__httpStatus": 413, "quota": quota })),
    }
}

pub fn plan_batch_upsert<'a>(
    writes: &'a [WorkAssetWriteInput],
    existing: &[ExistingAssetMeta],
    reserved_ids: &BTreeSet<String>,
    asset_count: usize,
    total_bytes: u64,
    extra_scene_bytes: u64,
) -> Result<Vec<&'a WorkAssetWriteInput>, PgRwError> {
    if writes.is_empty() {
        return Err(PgRwError::BadRequest("소재 배치가 비어 있어요.".to_string()));
    }
    let work_id = &writes[0].work_id;
    let mut seen = BTreeSet::new();
    for w in writes {
        if &w.work_id != work_id {
            return Err(PgRwError::BadRequest(
                "서로 다른 작품의 소재를 함께 저장할 수 없어요.".to_string(),
            ));
        }
        if !seen.insert(w.asset_id.as_str()) || reserved_ids.contains(&w.asset_id) {
            return Err(PgRwError::Conflict {
                code: None,
                message: "이미 동기화된 소재 ID는 변경할 수 없어요. 새 ID로 추가해 주세요."
                    .to_string(),
                details: None,
            });
        }
    }
    let mut missing = Vec::new();
    for w in writes {
        match existing.iter().find(|e| e.asset_id == w.asset_id) {
            None => missing.push(w),
            Some(ex) if ex.element_type != w.element_type => {
                return Err(PgRwError::Conflict {
                    code: None,
                    message: "같은 ID로 다른 타입의 소재가 이미 있어요.".to_string(),
                    details: None,
                });
            }
            Some(ex) if !is_idempotent_replay(ex, w) => {
                return Err(PgRwError::Conflict {
                    code: None,
                    message: "이미 동기화된 소재 ID는 변경할 수 없어요. 새 ID로 추가해 주세요."
                        .to_string(),
                    details: None,
                });
            }
            Some(_) => {}
        }
    }
    if missing.is_empty() {
        return Ok(Vec::new());
    }
    if asset_count.saturating_add(missing.len()) > WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(quota_error(
            "count",
            "작품에 연결할 수 있는 소재 수를 초과했어요.",
        ));
    }
    let missing_bytes = missing
        .iter()
        .try_fold(0u64, |acc, w| acc.checked_add(w.payload.len() as u64))
        .ok_or_else(|| quota_error("bytes", "작품 소재의 전체 저장 용량을 초과했어요."))?;
    let next_total = total_bytes
        .checked_add(extra_scene_bytes)
        .and_then(|v| v.checked_add(missing_bytes))
        .ok_or_else(|| quota_error("bytes", "작품 소재의 전체 저장 용량을 초과했어요."))?;
    if next_total > WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK {
        return Err(quota_error(
            "bytes",
            "작품 소재의 전체 저장 용량을 초과했어요.",
        ));
    }
    Ok(missing)
}

pub fn plan_orphan_cleanup(
    existing: Option<&CleanupCandidate>,
    actor_user_id: &str,
    element_type: &str,
    expected_sha256: &str,
    durably_referenced: bool,
) -> Result<bool, PgRwError> {
    let Some(ex) = existing else {
        return Ok(false);
    };
    if ex.element_type != element_type || ex.sha256 != expected_sha256 {
        return Ok(false);
    }
    if ex.uploaded_by.as_deref() != Some(actor_user_id) {
        return Err(PgRwError::Forbidden(
            "직접 업로드한 미사용 작품 소재만 정리할 수 있어요.".to_string(),
        ));
    }
    if durably_referenced {
        return Err(PgRwError::Conflict {
            code: None,
            message: "이미 팀 문서에 기록된 작품 소재는 자동 정리할 수 없어요.".to_string(),
            details: None,
        });
    }
    Ok(true)
}

pub fn plan_linked_3d_pass_orphan_cleanup(
    existing: Option<&CleanupCandidate>,
    actor_user_id: &str,
    element_type: &str,
    expected_sha256: &str,
    durably_referenced: bool,
) -> bool {
    existing.is_some_and(|ex| {
        ex.element_type == element_type
            && ex.sha256 == expected_sha256
            && ex.uploaded_by.as_deref() == Some(actor_user_id)
            && !durably_referenced
    })
}

#[allow(clippy::too_many_arguments)]
pub fn manifest_json(
    asset_id: &str,
    element_type: &str,
    mime_type: &str,
    byte_size: u64,
    sha256: &str,
    intrinsic_image: Option<&IntrinsicImage>,
    descriptor: &Value,
    updated_at: &str,
) -> Value {
    let intrinsic = match intrinsic_image {
        Some(img) => json!({
            "width": img.width,
            "height": img.height,
            "decodedRgbaBytes": img.decoded_rgba_bytes,
        }),
        None => Value::Null,
    };
    json!({
        "version": WORK_ASSET_CONTRACT_VERSION,
        "assetId": asset_id,
        "elementType": element_type,
        "mimeType": mime_type,
        "byteSize": byte_size,
        "sha256": sha256,
        "intrinsicImage": intrinsic,
        "descriptor": descriptor,
        "updatedAt": updated_at,
    })
}

pub fn has_bundle_credit_mismatch(descriptor: &Value, sha256: &str) -> bool {
    descriptor
        .pointer("/element/bundleSourceCredit/contentHash")
        .and_then(Value::as_str)
        .is_some_and(|h| h != format!("sha256:{sha256}"))
}

pub fn check_tombstone_quota(tombstone_count: usize) -> Result<(), PgRwError> {
    if tombstone_count >= WORK_ASSET_MAX_TOMBSTONES_PER_WORK {
        return Err(quota_error(
            "tombstones",
            "이 작품에서 삭제할 수 있는 소재 ID 수를 초과했어요. 작품을 복제해 정리해 주세요.",
        ));
    }
    Ok(())
}
