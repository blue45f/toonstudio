#![forbid(unsafe_code)]
//! 공유 소재(`creator_asset`) 검증·메타데이터·라이선스·이미지 헤더 검사기 (`0013`).
//!
//! - `creator_asset_license_check`는 `toonspectrum-standard`, `cc0-1.0`, `cc-by-4.0`, `cc-by-nc-4.0`만 허용한다.
//! - 외부 데이터 URL은 정규 base64, MIME 매직/구조(PNG CRC/IDAT/IEND, JPEG SOF, 정적 WebP),
//!   크기·해상도·픽셀 한도를 모두 통과해야 한다.

use serde_json::{json, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::INVALID_INPUT_MSG;
use crate::pg_rw::PgRwError;

pub const MAX_ASSET_NAME_CHARS: usize = 60;
pub const MAX_ASSET_DESC_CHARS: usize = 500;
pub const MAX_ASSET_ATTRIBUTION_CHARS: usize = 160;
pub const MAX_ASSET_REPORT_DETAILS_CHARS: usize = 500;
pub const MAX_ASSET_MODERATION_NOTE_CHARS: usize = 500;
pub const MAX_ASSET_TAG_LIMIT: usize = 8;
pub const MAX_ASSET_TAG_CHARS: usize = 24;
pub const MAX_ASSET_ENCODED_BYTES: usize = 2_250_000;
pub const MAX_ASSET_DIMENSION: u32 = 4_096;
pub const MAX_ASSET_PIXELS: u64 = 16_777_216;
pub const MAX_PREVIEW_DATA_URL_CHARS: usize = 180_000;
pub const MAX_PREVIEW_BYTES: usize = 131_072;
pub const MAX_PREVIEW_DIMENSION: u32 = 320;
pub const MAX_VRM_FRAGMENT_ENCODED_CHARS: usize = 256 * 1_024;
pub const MAX_VRM_FRAGMENT_DECODED_BYTES: usize = 192 * 1_024;
pub const MAX_LIST_RESPONSE_BYTES: usize = 4_000_000;
pub const CATALOG_MAX_PAGE_SIZE: i64 = 20;
pub const MODERATION_MAX_PAGE_SIZE: i64 = 20;
pub const LEGACY_FULL_MAX_PAGE_SIZE: i64 = 1;
pub const FALLBACK_PREVIEW_DATA_URL: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";
pub const QA_USER_ID_PREFIX: &str = "test-user-";

#[derive(Debug, Clone)]
pub struct AssetLicenseMeta {
    pub id: &'static str,
    pub short_label: &'static str,
    pub url: Option<&'static str>,
    pub attribution_required: bool,
    pub commercial_use: bool,
}

#[derive(Debug, Clone)]
pub struct InspectedAssetImage {
    pub data_url: String,
    pub mime_type: &'static str,
    pub byte_size: i32,
    pub width: i32,
    pub height: i32,
    pub sha256: String,
}

pub fn is_valid_asset_license_db(raw: &str) -> bool {
    matches!(
        raw,
        "toonspectrum-standard" | "cc0-1.0" | "cc-by-4.0" | "cc-by-nc-4.0"
    )
}

pub fn is_valid_asset_kind(raw: &str) -> bool {
    matches!(raw, "image" | "sticker" | "vrm_pose")
}

pub fn is_valid_asset_report_reason(raw: &str) -> bool {
    matches!(raw, "copyright" | "unsafe" | "spam" | "misleading" | "other")
}

pub fn is_valid_asset_moderation_status(raw: &str) -> bool {
    matches!(raw, "published" | "under_review" | "rejected")
}

pub fn is_valid_asset_report_status(raw: &str) -> bool {
    matches!(raw, "open" | "resolved" | "dismissed")
}

pub fn is_valid_asset_sort(raw: &str) -> bool {
    matches!(raw, "newest" | "popular" | "name")
}

pub fn asset_license_meta(raw: &str) -> AssetLicenseMeta {
    match raw {
        "cc0-1.0" => AssetLicenseMeta {
            id: "cc0-1.0",
            short_label: "CC0",
            url: Some("https://creativecommons.org/publicdomain/zero/1.0/"),
            attribution_required: false,
            commercial_use: true,
        },
        "cc-by-4.0" => AssetLicenseMeta {
            id: "cc-by-4.0",
            short_label: "CC BY",
            url: Some("https://creativecommons.org/licenses/by/4.0/"),
            attribution_required: true,
            commercial_use: true,
        },
        "cc-by-nc-4.0" => AssetLicenseMeta {
            id: "cc-by-nc-4.0",
            short_label: "CC BY-NC",
            url: Some("https://creativecommons.org/licenses/by-nc/4.0/"),
            attribution_required: true,
            commercial_use: false,
        },
        "toonstudio-standard" => AssetLicenseMeta {
            id: "toonstudio-standard",
            short_label: "표준 사용권",
            url: None,
            attribution_required: false,
            commercial_use: true,
        },
        _ => AssetLicenseMeta {
            id: "toonspectrum-standard",
            short_label: "표준 사용권",
            url: None,
            attribution_required: false,
            commercial_use: true,
        },
    }
}

pub fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn normalize_asset_tags(raw: &Value) -> Vec<String> {
    let source: Vec<String> = match raw {
        Value::Array(items) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        Value::String(s) => s.split([',', '#']).map(str::to_string).collect(),
        _ => Vec::new(),
    };
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for item in source {
        let stripped = item.trim().trim_start_matches('#');
        let collapsed: String = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
        let tag: String = collapsed.chars().take(MAX_ASSET_TAG_CHARS).collect();
        if tag.is_empty() {
            continue;
        }
        let key = tag.to_lowercase();
        if seen.insert(key) {
            out.push(tag);
        }
        if out.len() >= MAX_ASSET_TAG_LIMIT {
            break;
        }
    }
    out
}

pub fn resolve_preview_projection(
    preview_data_url: Option<&str>,
    preview_width: Option<i32>,
    preview_height: Option<i32>,
    preview_mime_type: Option<&str>,
    preview_byte_size: Option<i32>,
    preview_content_hash: Option<&str>,
) -> Value {
    let valid = preview_data_url.is_some_and(|u| !u.is_empty() && u.len() <= MAX_PREVIEW_DATA_URL_CHARS)
        && preview_width.is_some_and(|w| (1..=MAX_PREVIEW_DIMENSION as i32).contains(&w))
        && preview_height.is_some_and(|h| (1..=MAX_PREVIEW_DIMENSION as i32).contains(&h))
        && preview_mime_type.is_some_and(|m| matches!(m, "image/png" | "image/jpeg" | "image/webp"))
        && preview_byte_size.is_some_and(|b| (1..=MAX_PREVIEW_BYTES as i32).contains(&b))
        && preview_content_hash.is_some_and(|h| {
            h.len() == 64 && h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        });
    if valid {
        json!({
            "previewDataUrl": preview_data_url.unwrap_or(FALLBACK_PREVIEW_DATA_URL),
            "previewWidth": preview_width.unwrap_or(1),
            "previewHeight": preview_height.unwrap_or(1),
            "previewAvailable": true,
        })
    } else {
        json!({
            "previewDataUrl": FALLBACK_PREVIEW_DATA_URL,
            "previewWidth": 1,
            "previewHeight": 1,
            "previewAvailable": false,
        })
    }
}

pub fn assert_response_budget(value: &Value) -> Result<(), PgRwError> {
    let len = serde_json::to_vec(value)
        .map(|b| b.len())
        .map_err(|_| PgRwError::Unavailable("소재 응답 직렬화에 실패했어요.".to_string()))?;
    if len > MAX_LIST_RESPONSE_BYTES {
        return Err(PgRwError::BadRequest(
            "공유 소재 목록 응답이 안전한 전송 크기를 초과했어요.".to_string(),
        ));
    }
    Ok(())
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub fn decode_base64_std_canonical(encoded: &str) -> Option<Vec<u8>> {
    let bytes = encoded.as_bytes();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return None;
    }
    let pad = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3 - pad);
    for (idx, chunk) in bytes.as_chunks::<4>().0.iter().enumerate() {
        let is_last = idx + 1 == bytes.len() / 4;
        let a = b64_val(chunk[0])?;
        let b = b64_val(chunk[1])?;
        if is_last && pad == 2 {
            if chunk[2] != b'=' || chunk[3] != b'=' || (b & 0x0f) != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
        } else if is_last && pad == 1 {
            let c = b64_val(chunk[2])?;
            if chunk[3] != b'=' || (c & 0x03) != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
        } else {
            let c = b64_val(chunk[2])?;
            let d = b64_val(chunk[3])?;
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
            out.push((c << 6) | d);
        }
    }
    Some(out)
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffff_u32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if (crc & 1) != 0 {
                (crc >> 1) ^ 0xedb8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn inspect_png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    const SIG: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
    if bytes.len() < 33 || bytes[..8] != SIG {
        return None;
    }
    let mut pos = 8_usize;
    let mut seen_ihdr = false;
    let mut seen_idat = false;
    let mut dims = (0_u32, 0_u32);
    while pos + 12 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]) as usize;
        let kind = &bytes[pos + 4..pos + 8];
        let data_start = pos + 8;
        let data_end = data_start.checked_add(len)?;
        let crc_end = data_end.checked_add(4)?;
        if crc_end > bytes.len() {
            return None;
        }
        let stored_crc = u32::from_be_bytes([
            bytes[data_end],
            bytes[data_end + 1],
            bytes[data_end + 2],
            bytes[data_end + 3],
        ]);
        if crc32_ieee(&bytes[pos + 4..data_end]) != stored_crc {
            return None;
        }
        if !seen_ihdr {
            if kind != b"IHDR" || len != 13 {
                return None;
            }
            let w = u32::from_be_bytes([bytes[data_start], bytes[data_start + 1], bytes[data_start + 2], bytes[data_start + 3]]);
            let h = u32::from_be_bytes([bytes[data_start + 4], bytes[data_start + 5], bytes[data_start + 6], bytes[data_start + 7]]);
            dims = (w, h);
            seen_ihdr = true;
        } else if kind == b"IHDR" {
            return None;
        } else if kind == b"IDAT" {
            seen_idat = true;
        } else if kind == b"IEND" {
            if len != 0 || !seen_idat || crc_end != bytes.len() {
                return None;
            }
            return Some(dims);
        }
        pos = crc_end;
    }
    None
}

fn inspect_jpeg_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 4 || bytes[0] != 0xff || bytes[1] != 0xd8 {
        return None;
    }
    let mut pos = 2_usize;
    while pos + 3 < bytes.len() {
        while pos < bytes.len() && bytes[pos] == 0xff {
            pos += 1;
        }
        if pos >= bytes.len() {
            return None;
        }
        let marker = bytes[pos];
        pos += 1;
        if marker == 0xd9 || marker == 0xda {
            return None;
        }
        if marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            continue;
        }
        if pos + 2 > bytes.len() {
            return None;
        }
        let seg_len = u16::from_be_bytes([bytes[pos], bytes[pos + 1]]) as usize;
        if seg_len < 2 || pos + seg_len > bytes.len() {
            return None;
        }
        if matches!(
            marker,
            0xc0 | 0xc1 | 0xc2 | 0xc3 | 0xc5 | 0xc6 | 0xc7 | 0xc9 | 0xca | 0xcb | 0xcd | 0xce | 0xcf
        ) {
            if seg_len < 7 {
                return None;
            }
            let h = u16::from_be_bytes([bytes[pos + 3], bytes[pos + 4]]) as u32;
            let w = u16::from_be_bytes([bytes[pos + 5], bytes[pos + 6]]) as u32;
            return (w > 0 && h > 0).then_some((w, h));
        }
        pos += seg_len;
    }
    None
}

fn inspect_static_webp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 30 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    let riff_size = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    if riff_size.checked_add(8)? > bytes.len() || riff_size < 12 {
        return None;
    }
    let chunk = &bytes[12..16];
    let chunk_size = u32::from_le_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]) as usize;
    if 20_usize.checked_add(chunk_size)? > bytes.len() {
        return None;
    }
    match chunk {
        b"VP8 " if chunk_size >= 10 && bytes[23..26] == [0x9d, 0x01, 0x2a] => {
            let w = u32::from(u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3fff);
            let h = u32::from(u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3fff);
            (w > 0 && h > 0).then_some((w, h))
        }
        b"VP8L" if chunk_size >= 5 && bytes[20] == 0x2f => {
            let b0 = u32::from(bytes[21]);
            let b1 = u32::from(bytes[22]);
            let b2 = u32::from(bytes[23]);
            let b3 = u32::from(bytes[24]);
            let w = (b0 | ((b1 & 0x3f) << 8)) + 1;
            let h = ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)) + 1;
            Some((w, h))
        }
        b"VP8X" if chunk_size >= 10 => {
            // 애니메이션 WebP(flags bit 1 = 0x02)는 fail-closed 차단한다.
            if (bytes[20] & 0x02) != 0 {
                return None;
            }
            let w = (u32::from(bytes[24]) | (u32::from(bytes[25]) << 8) | (u32::from(bytes[26]) << 16)) + 1;
            let h = (u32::from(bytes[27]) | (u32::from(bytes[28]) << 8) | (u32::from(bytes[29]) << 16)) + 1;
            Some((w, h))
        }
        _ => None,
    }
}

fn percent_decode_utf8(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0_usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn validate_vrm_pose_fragment(fragment: &str) -> Result<(), PgRwError> {
    if fragment.is_empty() || fragment.len() > MAX_VRM_FRAGMENT_ENCODED_CHARS || fragment.contains('#') {
        return Err(PgRwError::BadRequest("VRM 포즈 메타데이터 크기가 올바르지 않아요.".to_string()));
    }
    let decoded = percent_decode_utf8(fragment)
        .ok_or_else(|| PgRwError::BadRequest("VRM 포즈 메타데이터 인코딩이 손상됐어요.".to_string()))?;
    if decoded.len() > MAX_VRM_FRAGMENT_DECODED_BYTES {
        return Err(PgRwError::BadRequest("VRM 포즈 메타데이터는 192KiB 이하여야 해요.".to_string()));
    }
    let parsed: Value = serde_json::from_str(&decoded)
        .map_err(|_| PgRwError::BadRequest("VRM 포즈 메타데이터 JSON이 손상됐어요.".to_string()))?;
    let Some(obj) = parsed.as_object() else {
        return Err(PgRwError::BadRequest("VRM 포즈 메타데이터는 JSON 객체여야 해요.".to_string()));
    };
    if obj.get("tool").and_then(Value::as_str) != Some("vrm-poser") {
        return Err(PgRwError::BadRequest("VRM 포즈 메타데이터 도구 식별자가 올바르지 않아요.".to_string()));
    }
    let mut stack: Vec<(&Value, usize)> = vec![(&parsed, 0)];
    let mut nodes = 0_usize;
    while let Some((node, depth)) = stack.pop() {
        nodes += 1;
        if nodes > 20_000 || depth > 32 {
            return Err(PgRwError::BadRequest("VRM 포즈 메타데이터 구조 한도를 초과했어요.".to_string()));
        }
        match node {
            Value::Array(arr) => {
                for item in arr {
                    stack.push((item, depth + 1));
                }
            }
            Value::Object(map) => {
                for v in map.values() {
                    stack.push((v, depth + 1));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn inspect_image_data_url_core(
    data_url: &str,
    claimed_width: i32,
    claimed_height: i32,
    max_bytes: usize,
    max_dim: u32,
    max_pixels: u64,
    allow_fragment: bool,
) -> Result<InspectedAssetImage, PgRwError> {
    let (base, fragment) = match data_url.split_once('#') {
        Some((b, f)) => (b, Some(f)),
        None => (data_url, None),
    };
    let max_b64_chars = max_bytes.div_ceil(3) * 4 + 32;
    if base.len() > max_b64_chars {
        return Err(PgRwError::BadRequest("이미지 크기가 허용 범위를 초과했어요.".to_string()));
    }
    if let Some(frag) = fragment {
        if !allow_fragment {
            return Err(PgRwError::BadRequest("재편집 메타데이터가 올바르지 않아요.".to_string()));
        }
        validate_vrm_pose_fragment(frag)?;
    }
    let Some((header, encoded)) = base.split_once(";base64,") else {
        return Err(PgRwError::BadRequest("PNG, JPEG 또는 WebP 이미지 데이터만 공유할 수 있어요.".to_string()));
    };
    let mime_type: &'static str = match header {
        "data:image/png" => "image/png",
        "data:image/jpeg" => "image/jpeg",
        "data:image/webp" => "image/webp",
        _ => return Err(PgRwError::BadRequest("PNG, JPEG 또는 WebP 이미지 데이터만 공유할 수 있어요.".to_string())),
    };
    let bytes = decode_base64_std_canonical(encoded)
        .ok_or_else(|| PgRwError::BadRequest("이미지 base64 데이터가 손상됐어요.".to_string()))?;
    if bytes.len() < 24 || bytes.len() > max_bytes {
        return Err(PgRwError::BadRequest("이미지 파일 크기가 허용 범위를 벗어났어요.".to_string()));
    }
    let dims = match mime_type {
        "image/png" => inspect_png_dimensions(&bytes),
        "image/jpeg" => inspect_jpeg_dimensions(&bytes),
        "image/webp" => inspect_static_webp_dimensions(&bytes),
        _ => None,
    }
    .ok_or_else(|| PgRwError::BadRequest("파일 내용과 이미지 형식이 일치하지 않거나 손상됐어요.".to_string()))?;
    let (w, h) = dims;
    if w < 1 || h < 1 || w > max_dim || h > max_dim || u64::from(w) * u64::from(h) > max_pixels {
        return Err(PgRwError::BadRequest("이미지 해상도가 허용 범위를 초과했어요.".to_string()));
    }
    if i32::try_from(w).ok() != Some(claimed_width) || i32::try_from(h).ok() != Some(claimed_height) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let byte_size = i32::try_from(bytes.len())
        .map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
    Ok(InspectedAssetImage {
        data_url: data_url.to_string(),
        mime_type,
        byte_size,
        width: claimed_width,
        height: claimed_height,
        sha256: sha256_hex(&bytes),
    })
}

pub fn validate_asset_payload(
    data_url: &str,
    kind: &str,
    claimed_width: i32,
    claimed_height: i32,
) -> Result<InspectedAssetImage, PgRwError> {
    if !is_valid_asset_kind(kind) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    inspect_image_data_url_core(
        data_url,
        claimed_width,
        claimed_height,
        MAX_ASSET_ENCODED_BYTES,
        MAX_ASSET_DIMENSION,
        MAX_ASSET_PIXELS,
        kind == "vrm_pose",
    )
}

pub fn validate_preview_payload(
    preview_data_url: &str,
    preview_width: i32,
    preview_height: i32,
    orig_width: i32,
    orig_height: i32,
) -> Result<InspectedAssetImage, PgRwError> {
    if preview_data_url.len() > MAX_PREVIEW_DATA_URL_CHARS {
        return Err(PgRwError::BadRequest("미리보기 이미지 크기가 너무 커요.".to_string()));
    }
    let inspected = inspect_image_data_url_core(
        preview_data_url,
        preview_width,
        preview_height,
        MAX_PREVIEW_BYTES,
        MAX_PREVIEW_DIMENSION,
        u64::from(MAX_PREVIEW_DIMENSION) * u64::from(MAX_PREVIEW_DIMENSION),
        false,
    )?;
    if preview_width > orig_width || preview_height > orig_height || orig_width <= 0 || orig_height <= 0 {
        return Err(PgRwError::BadRequest("미리보기 크기가 원본보다 클 수 없어요.".to_string()));
    }
    let p_ratio = f64::from(preview_width) / f64::from(preview_height);
    let o_ratio = f64::from(orig_width) / f64::from(orig_height);
    let max_ratio = p_ratio.max(o_ratio);
    let err = (p_ratio - o_ratio).abs() / max_ratio;
    if !err.is_finite() || err > 0.03 {
        return Err(PgRwError::BadRequest("미리보기 크기 비율이 원본 이미지와 일치하지 않아요.".to_string()));
    }
    Ok(inspected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_asset_licenses_tags_and_base64() {
        assert!(is_valid_asset_license_db("toonspectrum-standard"));
        assert!(!is_valid_asset_license_db("toonstudio-standard"));
        assert!(is_valid_asset_license_db("cc0-1.0"));
        assert!(asset_license_meta("cc-by-4.0").attribution_required);
        assert!(!asset_license_meta("cc-by-nc-4.0").commercial_use);
        assert_eq!(escape_like_pattern("50%_a\\b"), "50\\%\\_a\\\\b");
        assert_eq!(
            normalize_asset_tags(&json!(["#배경", "배경", "밤하늘"])),
            vec!["배경", "밤하늘"]
        );
        assert!(decode_base64_std_canonical("YQ==").is_some());
        assert!(decode_base64_std_canonical("YR==").is_none());
        let png_1x1 = decode_base64_std_canonical("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=").unwrap();
        assert_eq!(inspect_png_dimensions(&png_1x1), Some((1, 1)));
    }
}
