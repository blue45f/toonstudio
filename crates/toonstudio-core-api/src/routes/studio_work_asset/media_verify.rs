#![forbid(unsafe_code)]
//! `studio-work-asset` multipart 파서, 정적 이미지(PNG/JPEG/WebP) 검증, GLB 2.0/VRM 검사 및 회색조 PNG 픽셀 검증.

use std::collections::BTreeMap;

use memchr::memmem;
use serde_json::Value;

use crate::crypto::sha256_hex;
use crate::gzip_inflate::{inflate_deflate_bounded, MAX_BOUNDED_DEFLATE_BYTES};
use crate::http_types::HttpRequest;
use crate::pg_rw::creator::work_asset_contract::{
    max_bytes_for_element_type, IntrinsicImage, WORK_ASSET_GLB_MAX_JSON_BYTES,
    WORK_ASSET_MAX_IMAGE_AXIS, WORK_ASSET_MAX_IMAGE_DECODED_BYTES, WORK_ASSET_MAX_IMAGE_PIXELS,
};
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::routes::studio_bg3d_bundle::media_verify::verify_png_bytes;
use crate::security_middleware::ApiError;

const MAX_FIELD_NAME_LEN: usize = 64;
const MAX_FIELD_SIZE_BYTES: usize = 48 * 1024;
const GLB_HEADER_BYTES: usize = 12;
const GLB_CHUNK_HEADER_BYTES: usize = 8;
const GLB_MAGIC: u32 = 0x4654_6c67;
const GLB_VERSION: u32 = 2;
const GLB_JSON_CHUNK: u32 = 0x4e4f_534a;
const GLB_BIN_CHUNK: u32 = 0x004e_4942;

const JPEG_SOF_MARKERS: [u8; 13] = [
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
];
const ADAM7_PASSES: [(u32, u32, u32, u32); 7] = [
    (0, 0, 8, 8),
    (4, 0, 8, 8),
    (0, 4, 4, 8),
    (2, 0, 4, 4),
    (0, 2, 2, 4),
    (1, 0, 2, 2),
    (0, 1, 1, 2),
];

#[derive(Debug, Clone)]
pub(super) struct MultipartFilePart {
    pub bytes: Vec<u8>,
    pub mime: String,
    pub original_name: String,
}

#[derive(Debug, Default)]
pub(super) struct MultipartForm {
    pub fields: BTreeMap<String, String>,
    pub files: BTreeMap<String, Vec<MultipartFilePart>>,
}

#[derive(Debug, Clone)]
pub(super) struct MultipartSpec<'a> {
    pub max_file_bytes: usize,
    pub max_files: usize,
    pub max_fields: usize,
    pub max_parts: usize,
    pub allowed_fields: &'a [&'a str],
    pub file_limits: &'a [(&'a str, usize)],
}

#[derive(Debug, Clone)]
pub(super) struct AdmittedPayload {
    pub mime_type: &'static str,
    pub payload: Vec<u8>,
    pub sha256: String,
    pub intrinsic_image: Option<IntrinsicImage>,
}

fn payload_too_large(msg: &str) -> ApiError {
    ApiError::new(
        413,
        serde_json::json!({
            "statusCode": 413,
            "error": "Payload Too Large",
            "message": msg,
        }),
    )
}

fn extract_boundary(content_type: &str) -> Option<String> {
    let mut parts = content_type.split(';');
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

fn parse_part_headers(raw: &str) -> Result<(String, Option<String>, Option<String>), ApiError> {
    let mut field_name: Option<String> = None;
    let mut filename: Option<String> = None;
    let mut part_mime: Option<String> = None;
    for line in raw.split("\r\n") {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let key = name.trim();
        let val = value.trim();
        if key.eq_ignore_ascii_case("content-disposition") {
            for seg in val.split(';').skip(1) {
                if let Some((pk, pv)) = seg.trim().split_once('=') {
                    let pkey = pk.trim();
                    let pval = pv.trim().trim_matches('"');
                    if pkey.eq_ignore_ascii_case("name") {
                        field_name = Some(pval.to_string());
                    } else if pkey.eq_ignore_ascii_case("filename")
                        || (pkey.eq_ignore_ascii_case("filename*") && filename.is_none())
                    {
                        filename = Some(pval.to_string());
                    }
                }
            }
        } else if key.eq_ignore_ascii_case("content-type") {
            let base = val.split(';').next().unwrap_or("").trim();
            part_mime = Some(base.to_ascii_lowercase());
        }
    }
    let name = field_name.ok_or_else(|| ApiError::bad_request("multipart 필드 이름이 없어요."))?;
    if name.is_empty() || name.len() > MAX_FIELD_NAME_LEN {
        return Err(ApiError::bad_request("multipart 필드 이름이 올바르지 않아요."));
    }
    Ok((name, filename, part_mime))
}

pub(super) fn parse_multipart_form(
    req: &HttpRequest,
    spec: &MultipartSpec<'_>,
) -> Result<MultipartForm, ApiError> {
    let ct = req
        .single_header("content-type")
        .ok_or_else(|| ApiError::bad_request("multipart/form-data Content-Type이 필요해요."))?;
    let boundary = extract_boundary(ct)
        .ok_or_else(|| ApiError::bad_request("multipart boundary 형식이 올바르지 않아요."))?;
    let body = &req.body;
    let delim = format!("--{boundary}");
    let delim_bytes = delim.as_bytes();
    let part_end_delim = format!("\r\n--{boundary}");
    let end_finder = memmem::Finder::new(part_end_delim.as_bytes());
    let hdr_finder = memmem::Finder::new(b"\r\n\r\n");
    let mut cursor = if body.starts_with(delim_bytes) {
        0
    } else {
        end_finder
            .find(body)
            .map(|idx| idx + 2)
            .ok_or_else(|| ApiError::bad_request("multipart 본문 시작 구분자가 없어요."))?
    };
    let mut form = MultipartForm::default();
    let mut parts_seen = 0usize;
    let mut files_seen = 0usize;
    let mut fields_seen = 0usize;
    loop {
        let after_delim = cursor + delim_bytes.len();
        if body.get(after_delim..after_delim + 2) == Some(b"--") {
            break;
        }
        if body.get(after_delim..after_delim + 2) != Some(b"\r\n") {
            return Err(ApiError::bad_request("multipart 구분자 형식이 올바르지 않아요."));
        }
        parts_seen += 1;
        if parts_seen > spec.max_parts {
            return Err(ApiError::bad_request("허용된 multipart 파트 수를 초과했어요."));
        }
        let hdr_start = after_delim + 2;
        let hdr_rel_end = hdr_finder
            .find(&body[hdr_start..])
            .ok_or_else(|| ApiError::bad_request("multipart 헤더가 끝나지 않았어요."))?;
        let hdr_text = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel_end])
            .map_err(|_| ApiError::bad_request("multipart 헤더 인코딩이 올바르지 않아요."))?;
        let data_start = hdr_start + hdr_rel_end + 4;
        let mut search_from = data_start;
        let data_end = loop {
            let rel = end_finder
                .find(&body[search_from..])
                .ok_or_else(|| ApiError::bad_request("multipart 종료 구분자가 없어요."))?;
            let candidate_end = search_from + rel;
            let after_next = candidate_end + 2 + delim_bytes.len();
            let tail = body.get(after_next..after_next + 2);
            if tail == Some(b"\r\n") || tail == Some(b"--") {
                break candidate_end;
            }
            search_from = candidate_end + 2;
        };
        let (field_name, filename, part_mime) = parse_part_headers(hdr_text)?;
        let slice = &body[data_start..data_end];
        if let Some((_, max_count)) = spec.file_limits.iter().find(|(n, _)| *n == field_name) {
            let Some(orig) = filename else {
                return Err(ApiError::bad_request("파일 파트의 filename 정보가 필요해요."));
            };
            files_seen += 1;
            if files_seen > spec.max_files {
                return Err(ApiError::bad_request("허용된 파일 수를 초과했어요."));
            }
            if slice.len() > spec.max_file_bytes {
                return Err(payload_too_large("업로드 파일이 허용 크기를 초과했어요."));
            }
            let entry = form.files.entry(field_name).or_default();
            if entry.len() >= *max_count {
                return Err(ApiError::bad_request("허용된 파일 파트 개수를 초과했어요."));
            }
            entry.push(MultipartFilePart {
                bytes: slice.to_vec(),
                mime: part_mime.unwrap_or_default(),
                original_name: orig,
            });
        } else if spec.allowed_fields.contains(&field_name.as_str()) {
            if filename.is_some() {
                return Err(ApiError::bad_request("텍스트 필드에 파일을 보낼 수 없어요."));
            }
            fields_seen += 1;
            if fields_seen > spec.max_fields || form.fields.contains_key(&field_name) {
                return Err(ApiError::bad_request("중복되었거나 허용되지 않은 multipart 필드예요."));
            }
            if slice.len() > MAX_FIELD_SIZE_BYTES {
                return Err(payload_too_large("multipart 텍스트 필드가 허용 크기를 초과했어요."));
            }
            let text = std::str::from_utf8(slice)
                .map_err(|_| ApiError::bad_request("multipart 필드 인코딩이 UTF-8이 아니에요."))?;
            form.fields.insert(field_name, text.to_string());
        } else {
            return Err(ApiError::bad_request("허용되지 않은 multipart 필드가 포함됐어요."));
        }
        cursor = data_end + 2;
    }
    Ok(form)
}

fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    let s = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let s = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u16_be(bytes: &[u8], offset: usize) -> Option<u16> {
    let s = bytes.get(offset..offset + 2)?;
    Some(u16::from_be_bytes([s[0], s[1]]))
}

fn read_u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    let s = bytes.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([s[0], s[1]]))
}

pub(super) fn sniff_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&PNG_SIGNATURE) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Some("image/jpeg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    None
}

fn checked_intrinsic(width: u32, height: u32) -> Result<IntrinsicImage, &'static str> {
    if width == 0
        || height == 0
        || width > WORK_ASSET_MAX_IMAGE_AXIS
        || height > WORK_ASSET_MAX_IMAGE_AXIS
    {
        return Err("이미지는 한 변 16,384px, 총 16MP 이하만 사용할 수 있어요.");
    }
    let pixels = u64::from(width) * u64::from(height);
    if pixels > WORK_ASSET_MAX_IMAGE_PIXELS {
        return Err("이미지는 한 변 16,384px, 총 16MP 이하만 사용할 수 있어요.");
    }
    let rgba = pixels * 4;
    if rgba > WORK_ASSET_MAX_IMAGE_DECODED_BYTES {
        return Err("이미지 RGBA 디코드 크기가 안전 한도를 넘었어요.");
    }
    Ok(IntrinsicImage {
        width,
        height,
        decoded_rgba_bytes: rgba,
    })
}

fn assert_static_png(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 33 || read_u32_be(bytes, 8) != Some(13) || bytes.get(12..16) != Some(b"IHDR") {
        return Err("PNG IHDR 헤더가 잘렸거나 올바르지 않아요.");
    }
    let mut offset = 8usize;
    let mut chunk_index = 0usize;
    let mut ended = false;
    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("PNG 내부 블록이 잘렸어요.");
        }
        let length = read_u32_be(bytes, offset).ok_or("PNG 내부 블록이 잘렸어요.")? as usize;
        let chunk_type = bytes
            .get(offset + 4..offset + 8)
            .ok_or("PNG 내부 블록이 잘렸어요.")?;
        let chunk_end = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(length))
            .ok_or("PNG 내부 블록 경계가 올바르지 않아요.")?;
        if chunk_end > bytes.len() {
            return Err("PNG 내부 블록 경계가 올바르지 않아요.");
        }
        if chunk_index == 0 && (chunk_type != b"IHDR" || length != 13) {
            return Err("PNG IHDR 헤더가 올바르지 않아요.");
        }
        if chunk_type == b"acTL" {
            return Err("움직이는 APNG는 협업 소재로 사용할 수 없어요. 정적 PNG로 변환해 주세요.");
        }
        if chunk_type == b"IEND" {
            if length != 0 || chunk_end != bytes.len() {
                return Err("PNG 종료 블록이 올바르지 않아요.");
            }
            ended = true;
            break;
        }
        offset = chunk_end;
        chunk_index += 1;
    }
    if !ended {
        return Err("PNG 종료 블록을 찾을 수 없어요.");
    }
    let w = read_u32_be(bytes, 16).ok_or("PNG IHDR 헤더가 올바르지 않아요.")?;
    let h = read_u32_be(bytes, 20).ok_or("PNG IHDR 헤더가 올바르지 않아요.")?;
    Ok((w, h))
}

fn jpeg_dimensions(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    let mut offset = 2usize;
    while offset < bytes.len() {
        if bytes[offset] != 0xff {
            return Err("JPEG 헤더가 올바르지 않아요.");
        }
        while offset < bytes.len() && bytes[offset] == 0xff {
            offset += 1;
        }
        if offset >= bytes.len() {
            break;
        }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0x00 {
            return Err("JPEG 헤더가 올바르지 않아요.");
        }
        if marker == 0xd9 || marker == 0xda {
            break;
        }
        if marker == 0xd8 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            continue;
        }
        if offset + 2 > bytes.len() {
            break;
        }
        let seg_len = read_u16_be(bytes, offset).ok_or("JPEG 헤더가 잘렸어요.")? as usize;
        if seg_len < 2 || offset.saturating_add(seg_len) > bytes.len() {
            return Err("JPEG 헤더가 잘렸어요.");
        }
        if JPEG_SOF_MARKERS.contains(&marker) {
            if seg_len < 7 {
                return Err("JPEG 크기 헤더가 올바르지 않아요.");
            }
            let h = u32::from(read_u16_be(bytes, offset + 3).ok_or("JPEG 크기 헤더가 올바르지 않아요.")?);
            let w = u32::from(read_u16_be(bytes, offset + 5).ok_or("JPEG 크기 헤더가 올바르지 않아요.")?);
            return Ok((w, h));
        }
        offset += seg_len;
    }
    Err("JPEG 크기 헤더를 찾을 수 없어요.")
}

fn assert_static_and_read_webp_dims(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 20 {
        return Err("WebP 헤더가 잘렸어요.");
    }
    let declared = (read_u32_le(bytes, 4).ok_or("WebP 헤더가 잘렸어요.")? as usize)
        .checked_add(8)
        .ok_or("WebP 파일 길이가 올바르지 않아요.")?;
    if declared != bytes.len() {
        return Err("WebP 파일 길이가 올바르지 않아요.");
    }
    let mut offset = 12usize;
    while offset < bytes.len() {
        if bytes.len() - offset < 8 {
            return Err("WebP 내부 블록이 잘렸어요.");
        }
        let chunk_type = bytes.get(offset..offset + 4).ok_or("WebP 내부 블록이 잘렸어요.")?;
        let length = read_u32_le(bytes, offset + 4).ok_or("WebP 내부 블록이 잘렸어요.")? as usize;
        let padded = length.checked_add(length % 2).ok_or("WebP 내부 블록 경계가 올바르지 않아요.")?;
        let chunk_end = offset
            .checked_add(8)
            .and_then(|v| v.checked_add(padded))
            .ok_or("WebP 내부 블록 경계가 올바르지 않아요.")?;
        if chunk_end > bytes.len() {
            return Err("WebP 내부 블록 경계가 올바르지 않아요.");
        }
        if chunk_type == b"ANIM"
            || chunk_type == b"ANMF"
            || (chunk_type == b"VP8X" && length >= 1 && (bytes[offset + 8] & 0x02) != 0)
        {
            return Err("움직이는 WebP는 협업 소재로 사용할 수 없어요. 정적 이미지로 변환해 주세요.");
        }
        offset = chunk_end;
    }
    if offset != bytes.len() {
        return Err("WebP 내부 블록 경계가 올바르지 않아요.");
    }
    let chunk_len = read_u32_le(bytes, 16).ok_or("WebP 헤더가 잘렸어요.")? as usize;
    if chunk_len > declared - 20 {
        return Err("WebP 파일 길이가 올바르지 않아요.");
    }
    match &bytes[12..16] {
        b"VP8X" => {
            if chunk_len < 10 || bytes.len() < 30 {
                return Err("WebP VP8X 헤더가 잘렸어요.");
            }
            let w = 1 + u32::from(bytes[24]) + (u32::from(bytes[25]) << 8) + (u32::from(bytes[26]) << 16);
            let h = 1 + u32::from(bytes[27]) + (u32::from(bytes[28]) << 8) + (u32::from(bytes[29]) << 16);
            Ok((w, h))
        }
        b"VP8 " => {
            if chunk_len < 10 || bytes.len() < 30 || bytes[23..26] != [0x9d, 0x01, 0x2a] {
                return Err("WebP VP8 헤더가 올바르지 않아요.");
            }
            let w = u32::from(read_u16_le(bytes, 26).ok_or("WebP VP8 헤더가 올바르지 않아요.")? & 0x3fff);
            let h = u32::from(read_u16_le(bytes, 28).ok_or("WebP VP8 헤더가 올바르지 않아요.")? & 0x3fff);
            Ok((w, h))
        }
        b"VP8L" => {
            if chunk_len < 5 || bytes.len() < 25 || bytes[20] != 0x2f {
                return Err("WebP VP8L 헤더가 올바르지 않아요.");
            }
            let w = 1 + u32::from(bytes[21]) + (u32::from(bytes[22] & 0x3f) << 8);
            let h = 1
                + (u32::from(bytes[22] & 0xc0) >> 6)
                + (u32::from(bytes[23]) << 2)
                + (u32::from(bytes[24] & 0x0f) << 10);
            Ok((w, h))
        }
        _ => Err("지원하지 않는 WebP 이미지 헤더예요."),
    }
}

pub(super) fn parse_glb_json(bytes: &[u8]) -> Result<Value, &'static str> {
    if bytes.len() < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES {
        return Err("3D 소재 파일이 완전하지 않아요.");
    }
    if read_u32_le(bytes, 0) != Some(GLB_MAGIC) || read_u32_le(bytes, 4) != Some(GLB_VERSION) {
        return Err("GLB 2.0 형식만 사용할 수 있어요.");
    }
    if read_u32_le(bytes, 8).map(|v| v as usize) != Some(bytes.len()) {
        return Err("3D 소재의 선언 길이와 실제 크기가 달라요.");
    }
    let mut chunk_offset = GLB_HEADER_BYTES;
    let mut json_chunks = 0usize;
    let mut bin_chunks = 0usize;
    while chunk_offset < bytes.len() {
        if bytes.len() - chunk_offset < GLB_CHUNK_HEADER_BYTES {
            return Err("3D 소재 내부 블록이 완전하지 않아요.");
        }
        let chunk_len = read_u32_le(bytes, chunk_offset).ok_or("3D 소재 내부 블록이 완전하지 않아요.")? as usize;
        let chunk_type = read_u32_le(bytes, chunk_offset + 4).ok_or("3D 소재 내부 블록이 완전하지 않아요.")?;
        let chunk_end = chunk_offset
            .checked_add(GLB_CHUNK_HEADER_BYTES)
            .and_then(|v| v.checked_add(chunk_len))
            .ok_or("3D 소재 내부 블록 경계가 올바르지 않아요.")?;
        if !chunk_len.is_multiple_of(4) || chunk_end > bytes.len() {
            return Err("3D 소재 내부 블록 경계가 올바르지 않아요.");
        }
        if chunk_type == GLB_JSON_CHUNK {
            json_chunks += 1;
        } else if chunk_type == GLB_BIN_CHUNK {
            bin_chunks += 1;
        } else {
            return Err("지원하지 않는 3D 소재 내부 블록이 있어요.");
        }
        if json_chunks > 1
            || bin_chunks > 1
            || (chunk_offset == GLB_HEADER_BYTES && chunk_type != GLB_JSON_CHUNK)
        {
            return Err("3D 소재 내부 블록 구성이 올바르지 않아요.");
        }
        chunk_offset = chunk_end;
    }
    if chunk_offset != bytes.len() || json_chunks != 1 {
        return Err("3D 소재 장면 블록이 없어요.");
    }
    let json_len = read_u32_le(bytes, GLB_HEADER_BYTES).ok_or("3D 소재 장면 헤더가 없어요.")? as usize;
    if !(2..=WORK_ASSET_GLB_MAX_JSON_BYTES).contains(&json_len) {
        return Err("3D 소재 장면 설명이 올바르지 않아요.");
    }
    let start = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES;
    let slice = bytes.get(start..start + json_len).ok_or("3D 소재 장면 설명이 올바르지 않아요.")?;
    let text = std::str::from_utf8(slice).map_err(|_| "3D 소재 장면 설명의 인코딩이 올바르지 않아요.")?;
    let trimmed = text.trim_end_matches(['\0', ' ']);
    let parsed: Value = serde_json::from_str(trimmed).map_err(|_| "3D 소재 장면 설명을 해석할 수 없어요.")?;
    if parsed.pointer("/asset/version").and_then(Value::as_str) != Some("2.0") {
        return Err("GLB 2.0 장면 정보가 없어요.");
    }
    for name in ["buffers", "images"] {
        if let Some(arr) = parsed.get(name).and_then(Value::as_array) {
            if arr.iter().any(|entry| entry.get("uri").is_some_and(Value::is_string)) {
                return Err("외부 리소스를 참조하는 3D 소재는 사용할 수 없어요.");
            }
        }
    }
    Ok(parsed)
}

pub(super) fn is_vrm_document(doc: &Value) -> bool {
    let used = doc
        .get("extensionsUsed")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .any(|s| s == "VRM" || s == "VRMC_vrm")
        });
    let ext = doc
        .get("extensions")
        .and_then(Value::as_object)
        .is_some_and(|o| o.contains_key("VRM") || o.contains_key("VRMC_vrm"));
    used || ext
}

pub(super) fn admit_work_asset_payload(
    element_type: &str,
    declared_mime: &str,
    bytes: &[u8],
) -> Result<AdmittedPayload, &'static str> {
    let max_bytes = max_bytes_for_element_type(element_type)
        .ok_or("지원하지 않는 소재 타입이에요.")?;
    if bytes.is_empty() || bytes.len() > max_bytes {
        return Err(if element_type == "image" {
            "소재는 8MB 이하만 사용할 수 있어요."
        } else {
            "소재는 12MB 이하만 사용할 수 있어요."
        });
    }
    let declared = declared_mime.trim().to_ascii_lowercase();
    let (mime_type, intrinsic_image) = if element_type == "image" {
        let sniffed = sniff_image_mime(bytes);
        if sniffed == Some("image/gif") {
            return Err("움직일 수 있는 GIF는 협업 소재로 사용할 수 없어요. 정적 PNG, JPEG 또는 WebP로 변환해 주세요.");
        }
        let Some(sniffed_mime) = sniffed else {
            return Err("정적 PNG, JPEG, WebP 이미지 파일만 사용할 수 있어요.");
        };
        if !matches!(declared.as_str(), "image/png" | "image/jpeg" | "image/webp" | "application/octet-stream") {
            return Err("정적 PNG, JPEG, WebP 이미지 파일만 사용할 수 있어요.");
        }
        if declared != "application/octet-stream" && declared != sniffed_mime {
            return Err("이미지 MIME 형식과 실제 파일 내용이 달라요.");
        }
        let (w, h) = match sniffed_mime {
            "image/png" => assert_static_png(bytes)?,
            "image/jpeg" => jpeg_dimensions(bytes)?,
            "image/webp" => assert_static_and_read_webp_dims(bytes)?,
            _ => return Err("지원하지 않는 이미지 형식이에요."),
        };
        (sniffed_mime, Some(checked_intrinsic(w, h)?))
    } else {
        if !matches!(
            declared.as_str(),
            "model/gltf-binary" | "application/octet-stream" | "application/vrm" | "model/vrm"
        ) {
            return Err("VRM과 3D 배경은 내장 리소스가 포함된 GLB 파일만 사용할 수 있어요.");
        }
        let doc = parse_glb_json(bytes)?;
        if element_type == "vrm" && !is_vrm_document(&doc) {
            return Err("VRM 확장 정보가 없는 모델이에요.");
        }
        ("model/gltf-binary", None)
    };
    Ok(AdmittedPayload {
        mime_type,
        payload: bytes.to_vec(),
        sha256: sha256_hex(bytes),
        intrinsic_image,
    })
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let (ai, bi, ci) = (i32::from(a), i32::from(b), i32::from(c));
    let p = ai + bi - ci;
    let pa = (p - ai).abs();
    let pb = (p - bi).abs();
    let pc = (p - ci).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

fn unfilter_scanline(filter: u8, row: &mut [u8], prev: &[u8], bpp: usize) -> Result<(), &'static str> {
    match filter {
        0 => Ok(()),
        1 => {
            for i in bpp..row.len() {
                row[i] = row[i].wrapping_add(row[i - bpp]);
            }
            Ok(())
        }
        2 => {
            for (px, p) in row.iter_mut().zip(prev.iter()) {
                *px = px.wrapping_add(*p);
            }
            Ok(())
        }
        3 => {
            for i in 0..row.len() {
                let left = if i >= bpp { u16::from(row[i - bpp]) } else { 0 };
                let up = u16::from(prev.get(i).copied().unwrap_or(0));
                row[i] = row[i].wrapping_add(((left + up) / 2) as u8);
            }
            Ok(())
        }
        4 => {
            for i in 0..row.len() {
                let left = if i >= bpp { row[i - bpp] } else { 0 };
                let up = prev.get(i).copied().unwrap_or(0);
                let up_left = if i >= bpp { prev.get(i - bpp).copied().unwrap_or(0) } else { 0 };
                row[i] = row[i].wrapping_add(paeth(left, up, up_left));
            }
            Ok(())
        }
        _ => Err("PNG 픽셀 필터가 올바르지 않아요."),
    }
}

/// VRM 컷 합성/채색 PNG 엄격 검증 (`verify_png_bytes` + scalar 채널 시 불투명 회색조 확인).
pub(super) fn verify_vrm_cut_png(
    bytes: &[u8],
    width: u32,
    height: u32,
    scalar: bool,
) -> Result<(), &'static str> {
    verify_png_bytes(bytes, width, height)?;
    if !scalar {
        return Ok(());
    }
    let bit_depth = bytes[24];
    let color_type = bytes[25];
    let interlaced = bytes[28] == 1;
    let mut plte: Option<&[u8]> = None;
    let mut trns: Option<&[u8]> = None;
    let mut idat = Vec::new();
    let mut off = 8usize;
    while off < bytes.len() {
        let len = read_u32_be(bytes, off).ok_or("PNG 블록이 잘렸어요.")? as usize;
        let t = &bytes[off + 4..off + 8];
        let payload = &bytes[off + 8..off + 8 + len];
        if t == b"PLTE" {
            plte = Some(payload);
        } else if t == b"tRNS" {
            trns = Some(payload);
        } else if t == b"IDAT" {
            idat.extend_from_slice(payload);
        } else if t == b"IEND" {
            break;
        }
        off += 12 + len;
    }
    if color_type == 3 {
        let Some(p) = plte else {
            return Err("PNG 팔레트가 올바르지 않아요.");
        };
        for rgb in p.as_chunks::<3>().0 {
            if rgb[0] != rgb[1] || rgb[0] != rgb[2] {
                return Err("거칠기·금속성·불투명도 PNG는 불투명한 회색조로 저장해 주세요.");
            }
        }
        if let Some(a) = trns {
            if a.iter().any(|&v| v != 255) {
                return Err("거칠기·금속성·불투명도 PNG는 불투명한 회색조로 저장해 주세요.");
            }
        }
        return Ok(());
    }
    if color_type == 0 {
        if let Some(t) = trns {
            if !t.is_empty() {
                return Err("거칠기·금속성·불투명도 PNG는 불투명한 회색조로 저장해 주세요.");
            }
        }
        return Ok(());
    }
    if idat.len() < 6 {
        return Err("채색 PNG를 끝까지 읽을 수 없어요.");
    }
    let channels: usize = match color_type {
        2 => 3,
        4 => 2,
        6 => 4,
        _ => return Err("채색 PNG를 끝까지 읽을 수 없어요."),
    };
    let bpp = (channels * usize::from(bit_depth)) / 8;
    let passes: &[(u32, u32, u32, u32)] = if interlaced { &ADAM7_PASSES } else { &[(0, 0, 1, 1)] };
    let mut expected_raw = 0usize;
    let mut pass_dims = Vec::with_capacity(passes.len());
    for &(x0, y0, dx, dy) in passes {
        if width <= x0 || height <= y0 {
            continue;
        }
        let pw = (width - x0).div_ceil(dx) as usize;
        let ph = (height - y0).div_ceil(dy) as usize;
        let rb = pw.saturating_mul(bpp);
        expected_raw = expected_raw.saturating_add((rb + 1).saturating_mul(ph));
        pass_dims.push((pw, ph, rb));
    }
    if expected_raw > MAX_BOUNDED_DEFLATE_BYTES {
        return Err("채색 PNG를 끝까지 읽을 수 없어요.");
    }
    let raw = inflate_deflate_bounded(&idat[2..idat.len() - 4], expected_raw)
        .map_err(|_| "채색 PNG를 끝까지 읽을 수 없어요.")?;
    let expected_adler = read_u32_be(&idat, idat.len() - 4).ok_or("채색 PNG를 끝까지 읽을 수 없어요.")?;
    if raw.len() != expected_raw || adler32(&raw) != expected_adler {
        return Err("채색 PNG를 끝까지 읽을 수 없어요.");
    }
    let mut cur = 0usize;
    let max_byte = if bit_depth == 16 { 0xffffu16 } else { 0xffu16 };
    for (pw, ph, rb) in pass_dims {
        let mut prev = vec![0u8; rb];
        let mut row = vec![0u8; rb];
        for _ in 0..ph {
            let filter = raw[cur];
            row.copy_from_slice(&raw[cur + 1..cur + 1 + rb]);
            cur += 1 + rb;
            unfilter_scanline(filter, &mut row, &prev, bpp)?;
            for x in 0..pw {
                let p = &row[x * bpp..(x + 1) * bpp];
                let bad = match (color_type, bit_depth) {
                    (2, 8) => p[0] != p[1] || p[0] != p[2],
                    (2, 16) => p[0..2] != p[2..4] || p[0..2] != p[4..6],
                    (4, 8) => u16::from(p[1]) != max_byte,
                    (4, 16) => u16::from_be_bytes([p[2], p[3]]) != max_byte,
                    (6, 8) => p[0] != p[1] || p[0] != p[2] || u16::from(p[3]) != max_byte,
                    (6, 16) => {
                        p[0..2] != p[2..4]
                            || p[0..2] != p[4..6]
                            || u16::from_be_bytes([p[6], p[7]]) != max_byte
                    }
                    _ => false,
                };
                if bad {
                    return Err("거칠기·금속성·불투명도 PNG는 불투명한 회색조로 저장해 주세요.");
                }
            }
            std::mem::swap(&mut prev, &mut row);
        }
    }
    Ok(())
}
