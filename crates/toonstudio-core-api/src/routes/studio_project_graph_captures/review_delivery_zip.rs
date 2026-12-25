#![forbid(unsafe_code)]
//! 승인 검수 납품 결정적 무압축 ZIP(`zip-store`) 빌더 및 원고 소재 권리 검증기.

use std::collections::{HashMap, HashSet};

use serde_json::Value;
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::security_middleware::ApiError;

use super::{err_code, is_sha256_hex};

pub(super) const REVIEW_DELIVERY_MAX_ARCHIVE_BYTES: usize = 160 * 1024 * 1024;
const MAX_FILES: usize = 103;
const UTF8_FLAG: u16 = 0x0800;
const DOS_DATE_1980_01_01: u16 = 0x0021;

const BLOCKED_WORK_VRM_IDS: &[&str] = &[
    "meebit",
    "avatar-a",
    "avatar-b",
    "avatar-c",
    "mio",
    "noa",
];

pub(super) struct ZipEntry<'a> {
    pub path: String,
    pub bytes: &'a [u8],
}

pub(super) struct ZipArchive {
    pub bytes: Vec<u8>,
    pub sha256: String,
}

fn is_safe_zip_path(path: &str) -> bool {
    if path.is_empty() || path.len() > 240 {
        return false;
    }
    if matches!(
        path,
        "manifest.json" | "source/manuscript.toonstudio-work.json" | "README.txt"
    ) {
        return true;
    }
    let Some(rest) = path.strip_prefix("pages/") else {
        return false;
    };
    let Some((digits, ext)) = rest.split_once('.') else {
        return false;
    };
    digits.len() == 6
        && digits.bytes().all(|b| b.is_ascii_digit())
        && matches!(ext, "png" | "jpg" | "webp")
}

/// 결정적 무압축 ZIP(`zip-store`, CRC32, UTF-8 플래그 `0x0800`, 고정 DOS 날짜 `0x0021`) 생성.
pub(super) fn build_review_delivery_zip(entries: &[ZipEntry<'_>]) -> Result<ZipArchive, ApiError> {
    let zip_err = || {
        err_code(
            503,
            "studio_review_delivery_unavailable",
            "납품 ZIP 아카이브를 생성할 수 없어요.",
        )
    };
    if entries.len() < 3 || entries.len() > MAX_FILES {
        return Err(zip_err());
    }
    let mut seen_paths = HashSet::with_capacity(entries.len());
    let mut local_chunks: Vec<Vec<u8>> = Vec::with_capacity(entries.len() * 2);
    let mut central_chunks: Vec<Vec<u8>> = Vec::with_capacity(entries.len());
    let mut offset: u32 = 0;
    let mut source_bytes: usize = 0;

    for entry in entries {
        if !is_safe_zip_path(&entry.path)
            || !seen_paths.insert(entry.path.as_str())
            || entry.bytes.is_empty()
        {
            return Err(zip_err());
        }
        source_bytes = source_bytes.saturating_add(entry.bytes.len());
        if source_bytes > REVIEW_DELIVERY_MAX_ARCHIVE_BYTES {
            return Err(zip_err());
        }
        let name = entry.path.as_bytes();
        let data_len = u32::try_from(entry.bytes.len()).map_err(|_| zip_err())?;
        let name_len = u16::try_from(name.len()).map_err(|_| zip_err())?;
        let checksum = crc32_ieee(entry.bytes);

        let mut local = Vec::with_capacity(30 + name.len());
        local.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        local.extend_from_slice(&20u16.to_le_bytes());
        local.extend_from_slice(&UTF8_FLAG.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes()); // method: store
        local.extend_from_slice(&0u16.to_le_bytes()); // mod time
        local.extend_from_slice(&DOS_DATE_1980_01_01.to_le_bytes());
        local.extend_from_slice(&checksum.to_le_bytes());
        local.extend_from_slice(&data_len.to_le_bytes());
        local.extend_from_slice(&data_len.to_le_bytes());
        local.extend_from_slice(&name_len.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(name);

        let mut central = Vec::with_capacity(46 + name.len());
        central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&UTF8_FLAG.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&DOS_DATE_1980_01_01.to_le_bytes());
        central.extend_from_slice(&checksum.to_le_bytes());
        central.extend_from_slice(&data_len.to_le_bytes());
        central.extend_from_slice(&data_len.to_le_bytes());
        central.extend_from_slice(&name_len.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name);

        let step = u32::try_from(local.len() + entry.bytes.len()).map_err(|_| zip_err())?;
        offset = offset.checked_add(step).ok_or_else(zip_err)?;
        local_chunks.push(local);
        local_chunks.push(entry.bytes.to_vec());
        central_chunks.push(central);
    }

    let central_offset = offset;
    let central_bytes: u32 = central_chunks
        .iter()
        .map(|c| c.len() as u32)
        .try_fold(0u32, u32::checked_add)
        .ok_or_else(zip_err)?;
    let count = u16::try_from(entries.len()).map_err(|_| zip_err())?;

    let mut end = Vec::with_capacity(22);
    end.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    end.extend_from_slice(&0u16.to_le_bytes());
    end.extend_from_slice(&0u16.to_le_bytes());
    end.extend_from_slice(&count.to_le_bytes());
    end.extend_from_slice(&count.to_le_bytes());
    end.extend_from_slice(&central_bytes.to_le_bytes());
    end.extend_from_slice(&central_offset.to_le_bytes());
    end.extend_from_slice(&0u16.to_le_bytes());

    let total_len = (central_offset as usize)
        .saturating_add(central_bytes as usize)
        .saturating_add(22);
    if total_len > REVIEW_DELIVERY_MAX_ARCHIVE_BYTES {
        return Err(zip_err());
    }
    let mut bytes = Vec::with_capacity(total_len);
    for chunk in local_chunks {
        bytes.extend_from_slice(&chunk);
    }
    for chunk in central_chunks {
        bytes.extend_from_slice(&chunk);
    }
    bytes.extend_from_slice(&end);

    let sha256 = sha256_hex(&bytes);
    Ok(ZipArchive { bytes, sha256 })
}

fn rights_blocked() -> ApiError {
    err_code(
        409,
        "studio_review_delivery_material_rights",
        "원고에 사용한 소재의 사용권과 출처 표기를 확인하고 수정본을 다시 승인해 주세요.",
    )
}

fn has_non_empty_text(v: Option<&Value>) -> bool {
    v.and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty())
}

fn is_work_asset_uri(raw: &str) -> bool {
    raw.starts_with("work-asset://image/")
        || raw.starts_with("work-asset://vrm/")
        || raw.starts_with("work-asset://background3d/")
}

fn check_vrm_scene(scene: &Value) -> Result<(), ApiError> {
    let Some(model) = scene.get("model").and_then(Value::as_object) else {
        return Ok(());
    };
    let source = model.get("source").and_then(Value::as_str).unwrap_or("");
    if source == "bundled" {
        if let Some(id) = model.get("id").and_then(Value::as_str) {
            if BLOCKED_WORK_VRM_IDS.contains(&id) {
                return Err(rights_blocked());
            }
        }
    }
    if source == "attachment" {
        // 첨부 VRM 모델은 검증된 VRM 라이선스 원본 없이는 출고 불가(fail-closed).
        return Err(rights_blocked());
    }
    Ok(())
}

fn check_bg3d_scene(scene_val: &Value) -> Result<(), ApiError> {
    let scene = scene_val.as_object().ok_or_else(rights_blocked)?;
    let nodes = scene
        .get("nodes")
        .and_then(Value::as_array)
        .ok_or_else(rights_blocked)?;
    if let Some(chars) = scene
        .get("pinnedVersionedCut")
        .and_then(|v| v.get("source"))
        .and_then(|v| v.get("linkedVrm"))
        .and_then(|v| v.get("characters"))
        .and_then(Value::as_array)
    {
        for actor in chars {
            if let Some(vrm) = actor.get("vrmScene") {
                check_vrm_scene(vrm)?;
            }
        }
    }
    let mut attachments: HashMap<&str, &serde_json::Map<String, Value>> = HashMap::new();
    if let Some(arr) = scene.get("attachments").and_then(Value::as_array) {
        for item in arr {
            if let Some(obj) = item.as_object() {
                if let Some(id) = obj.get("id").and_then(Value::as_str) {
                    attachments.insert(id, obj);
                }
            }
        }
    }
    for item in nodes {
        let Some(node) = item.as_object() else { continue };
        if node.get("kind").and_then(Value::as_str) != Some("model") {
            continue;
        }
        let att = node
            .get("attachmentId")
            .and_then(Value::as_str)
            .and_then(|id| attachments.get(id).copied())
            .ok_or_else(rights_blocked)?;
        let rights = att
            .get("rights")
            .and_then(Value::as_object)
            .ok_or_else(rights_blocked)?;
        let status = rights.get("status").and_then(Value::as_str).unwrap_or("");
        let commercial = rights.get("commercialUse").and_then(Value::as_bool) == Some(true);
        let attr_req = rights.get("attributionRequired").and_then(Value::as_bool);
        if !matches!(status, "owned" | "licensed" | "public-domain")
            || !commercial
            || attr_req.is_none()
            || (attr_req == Some(true) && !has_non_empty_text(rights.get("attribution")))
        {
            return Err(rights_blocked());
        }
    }
    Ok(())
}

fn check_panel_import_rights(val: &Value) -> bool {
    let Some(obj) = val.as_object() else { return false };
    if obj.get("schema").and_then(Value::as_str) != Some("toonstudio.panel-import-rights")
        || obj.get("version").and_then(Value::as_u64) != Some(1)
        || obj.get("statement").and_then(Value::as_str) != Some("owned-or-licensed")
        || obj
            .get("attestedAt")
            .and_then(Value::as_str)
            .is_none_or(|s| parse_iso8601_ms(s).is_none())
        || obj
            .get("note")
            .and_then(Value::as_str)
            .is_none_or(|s| s.len() > 600)
    {
        return false;
    }
    let Some(src) = obj.get("source").and_then(Value::as_object) else {
        return false;
    };
    let fn_ok = src
        .get("fileName")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty() && s.len() <= 255);
    let mime_ok = src.get("mimeType").and_then(Value::as_str).is_some();
    let size_ok = src.get("sizeBytes").and_then(Value::as_u64).is_some_and(|n| n > 0);
    let w_ok = src.get("width").and_then(Value::as_u64).is_some_and(|n| n > 0);
    let h_ok = src.get("height").and_then(Value::as_u64).is_some_and(|n| n > 0);
    let sha_ok = src
        .get("sha256")
        .and_then(Value::as_str)
        .is_some_and(is_sha256_hex);
    fn_ok && mime_ok && size_ok && w_ok && h_ok && sha_ok
}

fn check_editable_page(page: &Value) -> Result<(), ApiError> {
    let archive_err = || {
        err_code(
            409,
            "studio_review_delivery_archive_required",
            "단독 JSON으로 열 수 없는 3D 패스 참조가 있어 보관 파일로만 전달할 수 있어요.",
        )
    };
    let obj = page.as_object().ok_or_else(archive_err)?;
    let elements = obj
        .get("elements")
        .and_then(Value::as_array)
        .ok_or_else(archive_err)?;
    if obj.get("bg3dLtBundles").is_some() {
        return Err(archive_err());
    }
    if let Some(linked) = obj.get("linked3dRender") {
        let links = linked.get("links").and_then(Value::as_array);
        if links.is_none_or(|a| !a.is_empty()) {
            return Err(archive_err());
        }
    }
    for el in elements {
        let Some(e) = el.as_object() else { continue };
        if e.contains_key("bg3dLtBundleReference")
            || e.get("src")
                .and_then(Value::as_str)
                .is_some_and(|s| s.starts_with("bg3d-lt-artifact:"))
        {
            return Err(archive_err());
        }
    }
    Ok(())
}

fn check_page_material_rights(page: &Value) -> Result<(), ApiError> {
    let obj = page.as_object().ok_or_else(rights_blocked)?;
    let elements = obj
        .get("elements")
        .and_then(Value::as_array)
        .ok_or_else(rights_blocked)?;
    if obj.contains_key("bg3dLtBundles") {
        return Err(rights_blocked());
    }
    for item in elements {
        let Some(el) = item.as_object() else { continue };
        let el_type = el.get("type").and_then(Value::as_str).unwrap_or("");
        let src_val = if el_type == "image" {
            el.get("src")
        } else if el_type == "frame" {
            el.get("bg")
        } else {
            None
        };
        if let Some(src) = src_val.and_then(Value::as_str) {
            if is_work_asset_uri(src) {
                // 미검증 work-asset:// 참조는 fail-closed 차단한다.
                return Err(rights_blocked());
            }
        }
        if el.contains_key("bundleSourceCredit") {
            return Err(rights_blocked());
        }
        if let Some(comm) = el.get("communityAssetCredit") {
            let c = comm.as_object().ok_or_else(rights_blocked)?;
            let lid = c.get("licenseId").and_then(Value::as_str).unwrap_or("");
            let (lic_comm, lic_attr) = match lid {
                "toonspectrum-standard" | "toonstudio-standard" | "cc0-1.0" => (true, false),
                "cc-by-4.0" => (true, true),
                "cc-by-nc-4.0" => (false, true),
                _ => return Err(rights_blocked()),
            };
            let req_attr = lic_attr || c.get("attributionRequired").and_then(Value::as_bool) == Some(true);
            if !lic_comm
                || c.get("commercialUse").and_then(Value::as_bool) != Some(true)
                || (req_attr
                    && !has_non_empty_text(c.get("attributionText"))
                    && !has_non_empty_text(c.get("authorName")))
            {
                return Err(rights_blocked());
            }
        }
        if let Some(stock) = el.get("stockImageCredit") {
            let s = stock.as_object().ok_or_else(rights_blocked)?;
            if !has_non_empty_text(s.get("photographerName"))
                || !has_non_empty_text(s.get("photographerProfileUrl"))
                || !has_non_empty_text(s.get("unsplashPhotoPageUrl"))
            {
                return Err(rights_blocked());
            }
        }
        if let Some(sr) = el.get("sourceRights") {
            if !check_panel_import_rights(sr) {
                return Err(rights_blocked());
            }
        }
        if let Some(vrm) = el.get("vrmScene") {
            check_vrm_scene(vrm)?;
        }
        if let Some(bg3d) = el.get("bg3dScene") {
            check_bg3d_scene(bg3d)?;
        }
    }
    Ok(())
}

/// 원고 JSON의 모든 페이지·마스터 소재 권리를 검증한다(미검증 VRM/work-asset 참조 시 409 fail-closed).
pub(super) fn assert_review_delivery_material_rights(
    snapshot: &Value,
    include_editable_source: bool,
) -> Result<(), ApiError> {
    let doc = snapshot.as_object().ok_or_else(rights_blocked)?;
    let pages = doc
        .get("pagesList")
        .and_then(Value::as_array)
        .ok_or_else(rights_blocked)?;
    for page in pages {
        if include_editable_source {
            check_editable_page(page)?;
        }
        check_page_material_rights(page)?;
    }
    if let Some(master) = doc.get("master") {
        if !master.is_null() {
            let any_shows_master = include_editable_source
                || pages
                    .iter()
                    .any(|p| p.get("hideMaster").and_then(Value::as_bool) != Some(true));
            if any_shows_master {
                check_page_material_rights(master)?;
            }
        }
    }
    Ok(())
}
