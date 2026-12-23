#![forbid(unsafe_code)]
//! 후기 사진 엄격 multipart/form-data 파서 및 순수 Rust PNG/JPEG 검증·메타데이터 제거기.

use memchr::memmem;
use serde_json::json;

use super::types::{
    bad_request_code, ATTACHMENT_MAX_DIMENSION, ATTACHMENT_MAX_PIXELS, ATTACHMENT_MAX_UPLOAD_BYTES,
};
use crate::crypto::sha256_hex;
use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

const MAX_FIELD_NAME_LEN: usize = 64;
const MAX_JPEG_SEGMENTS: usize = 4_096;

#[derive(Debug, Clone)]
pub struct UploadedReviewFile {
    pub bytes: Vec<u8>,
    pub mime: String,
}

#[derive(Debug, Clone)]
pub struct SanitizedReviewImage {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub width: u32,
    pub height: u32,
    pub digest: String,
}

fn file_required_err() -> ApiError {
    bad_request_code("review_attachment_file_required", "업로드할 파일이 필요해요.")
}

fn too_large_err() -> ApiError {
    ApiError::new(
        413,
        json!({
            "statusCode": 413,
            "error": "Payload Too Large",
            "code": "review_attachment_too_large",
            "message": "후기 사진은 5MiB 이하여야 해요.",
        }),
    )
}

fn unsupported_media_err() -> ApiError {
    ApiError::new(
        415,
        json!({
            "statusCode": 415,
            "error": "Unsupported Media Type",
            "code": "review_attachment_media_type",
            "message": "PNG 또는 JPEG 이미지만 업로드할 수 있어요.",
        }),
    )
}

fn invalid_image_err() -> ApiError {
    bad_request_code(
        "review_attachment_invalid_image",
        "유효한 정지 PNG 또는 JPEG 이미지 파일만 저장할 수 있어요.",
    )
}

pub fn parse_strict_multipart_file(req: &HttpRequest) -> Result<UploadedReviewFile, ApiError> {
    let ct = req
        .single_header("content-type")
        .ok_or_else(file_required_err)?;
    let boundary = extract_boundary(ct).ok_or_else(file_required_err)?;
    parse_multipart_body(&boundary, &req.body)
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

fn parse_multipart_body(boundary: &str, body: &[u8]) -> Result<UploadedReviewFile, ApiError> {
    let delim = format!("--{boundary}");
    let delim_bytes = delim.as_bytes();
    let finder = memmem::Finder::new(delim_bytes);
    let hdr_finder = memmem::Finder::new(b"\r\n\r\n");

    let mut cursor = finder.find(body).ok_or_else(file_required_err)?;
    let mut found: Option<UploadedReviewFile> = None;
    let mut part_count = 0usize;

    loop {
        let after = cursor + delim_bytes.len();
        if body.get(after..after + 2) == Some(b"--") {
            break;
        }
        if body.get(after..after + 2) != Some(b"\r\n") {
            return Err(file_required_err());
        }
        part_count += 1;
        if part_count > 1 {
            return Err(bad_request_code(
                "review_attachment_file_required",
                "단일 file 필드만 업로드할 수 있어요.",
            ));
        }
        let hdr_start = after + 2;
        let hdr_rel_end = hdr_finder
            .find(&body[hdr_start..])
            .ok_or_else(file_required_err)?;
        let hdr_text = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel_end])
            .map_err(|_| file_required_err())?;
        let data_start = hdr_start + hdr_rel_end + 4;
        let next_rel = finder
            .find(&body[data_start..])
            .ok_or_else(file_required_err)?;
        let mut data_end = data_start + next_rel;
        if data_end < data_start + 2 || &body[data_end - 2..data_end] != b"\r\n" {
            return Err(file_required_err());
        }
        data_end -= 2;

        let (field_name, has_filename, part_mime) = parse_part_headers(hdr_text)?;
        if field_name.len() > MAX_FIELD_NAME_LEN || field_name != "file" || !has_filename {
            return Err(file_required_err());
        }
        let slice = &body[data_start..data_end];
        if slice.is_empty() {
            return Err(file_required_err());
        }
        if slice.len() > ATTACHMENT_MAX_UPLOAD_BYTES {
            return Err(too_large_err());
        }
        found = Some(UploadedReviewFile {
            bytes: slice.to_vec(),
            mime: part_mime.unwrap_or_default(),
        });
        cursor = data_start + next_rel;
    }

    found.ok_or_else(file_required_err)
}

fn parse_part_headers(raw: &str) -> Result<(String, bool, Option<String>), ApiError> {
    let mut field_name: Option<String> = None;
    let mut has_filename = false;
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
                        || pkey.eq_ignore_ascii_case("filename*")
                    {
                        has_filename = true;
                    }
                }
            }
        } else if key.eq_ignore_ascii_case("content-type") {
            let base = val.split(';').next().unwrap_or("").trim();
            part_mime = Some(base.to_ascii_lowercase());
        }
    }
    Ok((
        field_name.ok_or_else(file_required_err)?,
        has_filename,
        part_mime,
    ))
}

pub fn validate_and_sanitize_image(
    upload: &UploadedReviewFile,
) -> Result<SanitizedReviewImage, ApiError> {
    if upload.bytes.is_empty() {
        return Err(file_required_err());
    }
    if upload.bytes.len() > ATTACHMENT_MAX_UPLOAD_BYTES {
        return Err(too_large_err());
    }
    let mime = upload
        .mime
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let (sanitized, width, height, content_type) = match mime.as_str() {
        "image/png" => {
            let (out, w, h) =
                validate_and_strip_png(&upload.bytes).map_err(|_| invalid_image_err())?;
            (out, w, h, "image/png".to_string())
        }
        "image/jpeg" => {
            let (out, w, h) =
                validate_and_strip_jpeg(&upload.bytes).map_err(|_| invalid_image_err())?;
            (out, w, h, "image/jpeg".to_string())
        }
        _ => return Err(unsupported_media_err()),
    };
    if width < 1
        || height < 1
        || width > ATTACHMENT_MAX_DIMENSION
        || height > ATTACHMENT_MAX_DIMENSION
        || u64::from(width) * u64::from(height) > ATTACHMENT_MAX_PIXELS
    {
        return Err(invalid_image_err());
    }
    let digest = sha256_hex(&sanitized);
    Ok(SanitizedReviewImage {
        bytes: sanitized,
        content_type,
        width,
        height,
        digest,
    })
}

pub fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                0xedb8_8320 ^ (crc >> 1)
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn validate_and_strip_png(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), &'static str> {
    if bytes.len() < 57 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("invalid-png-signature");
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut offset = 8usize;
    let mut dims: Option<(u32, u32)> = None;
    let mut idat = false;
    let mut idat_bytes = 0usize;
    let mut idat_ended = false;
    let mut palette = false;
    let mut color_type = 255u8;

    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("truncated-chunk");
        }
        let len = u32::from_be_bytes(bytes[offset..offset + 4].try_into().map_err(|_| "len")?)
            as usize;
        let end = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(len))
            .ok_or("overflow")?;
        if end > bytes.len() {
            return Err("chunk-bounds");
        }
        let kind = &bytes[offset + 4..offset + 8];
        if !kind.iter().all(u8::is_ascii_alphabetic) {
            return Err("invalid-kind");
        }
        let expected_crc =
            u32::from_be_bytes(bytes[end - 4..end].try_into().map_err(|_| "crc")?);
        if crc32_ieee(&bytes[offset + 4..end - 4]) != expected_crc {
            return Err("crc-mismatch");
        }
        if offset == 8 {
            if kind != b"IHDR" || len != 13 {
                return Err("missing-ihdr");
            }
            let w = u32::from_be_bytes(bytes[16..20].try_into().map_err(|_| "ihdr")?);
            let h = u32::from_be_bytes(bytes[20..24].try_into().map_err(|_| "ihdr")?);
            let depth = bytes[24];
            color_type = bytes[25];
            let valid_depth = match color_type {
                0 => matches!(depth, 1 | 2 | 4 | 8 | 16),
                2 | 4 | 6 => matches!(depth, 8 | 16),
                3 => matches!(depth, 1 | 2 | 4 | 8),
                _ => false,
            };
            if w == 0
                || h == 0
                || !valid_depth
                || bytes[26] != 0
                || bytes[27] != 0
                || !matches!(bytes[28], 0 | 1)
            {
                return Err("invalid-ihdr");
            }
            dims = Some((w, h));
        } else if kind == b"IHDR" {
            return Err("duplicate-ihdr");
        }
        if matches!(kind, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("apng-forbidden");
        }
        if kind == b"PLTE" {
            if idat || palette || !(3..=768).contains(&len) || !len.is_multiple_of(3) {
                return Err("invalid-plte");
            }
            palette = true;
        }
        if kind == b"IDAT" {
            if idat_ended || (color_type == 3 && !palette) {
                return Err("invalid-idat-order");
            }
            idat = true;
            idat_bytes = idat_bytes.saturating_add(len);
        } else if idat {
            idat_ended = true;
        }
        if kind == b"IEND" {
            if len != 0 || !idat || idat_bytes == 0 || end != bytes.len() {
                return Err("invalid-iend");
            }
            out.extend_from_slice(&bytes[offset..end]);
            let (w, h) = dims.ok_or("missing-ihdr")?;
            return Ok((out, w, h));
        }
        if !matches!(kind, b"IHDR" | b"PLTE" | b"IDAT") && kind[0].is_ascii_uppercase() {
            return Err("unknown-critical-chunk");
        }
        // 엄격 청크 허용목록: IHDR, PLTE, tRNS, gAMA, cHRM, sRGB, pHYs, IDAT, IEND만 유지
        let allow_chunk = matches!(
            kind,
            b"IHDR" | b"PLTE" | b"tRNS" | b"gAMA" | b"cHRM" | b"sRGB" | b"pHYs" | b"IDAT"
        );
        if allow_chunk {
            out.extend_from_slice(&bytes[offset..end]);
        }
        offset = end;
    }
    Err("missing-iend")
}

fn is_jfif_app0(seg_payload: &[u8]) -> bool {
    if seg_payload.len() < 14 || &seg_payload[0..5] != b"JFIF\0" {
        return false;
    }
    let x_thumb = usize::from(seg_payload[12]);
    let y_thumb = usize::from(seg_payload[13]);
    seg_payload.len() == 14 + 3 * x_thumb * y_thumb
}

fn validate_and_strip_jpeg(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), &'static str> {
    if bytes.len() < 12 || bytes[0..2] != [0xff, 0xd8] || bytes[bytes.len() - 2..] != [0xff, 0xd9] {
        return Err("invalid-jpeg");
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&[0xff, 0xd8]);

    let mut dims: Option<(u32, u32)> = None;
    let mut offset = 2usize;
    let mut segments = 0usize;
    let mut saw_scan = false;
    let mut in_entropy = false;
    let mut frame_components = [false; 256];

    while offset < bytes.len() {
        let marker = if in_entropy {
            let entropy_start = offset;
            let mut found = None;
            while offset < bytes.len() {
                if bytes[offset] != 0xff {
                    offset += 1;
                    continue;
                }
                let marker_pos = offset;
                offset += 1;
                while offset < bytes.len() && bytes[offset] == 0xff {
                    offset += 1;
                }
                if offset >= bytes.len() {
                    return Err("invalid-jpeg");
                }
                let m = bytes[offset];
                offset += 1;
                if m == 0x00 {
                    if offset - marker_pos != 2 {
                        return Err("invalid-jpeg");
                    }
                    continue;
                }
                if (0xd0..=0xd7).contains(&m) {
                    continue;
                }
                out.extend_from_slice(&bytes[entropy_start..marker_pos]);
                found = Some(m);
                break;
            }
            in_entropy = false;
            found.ok_or("invalid-jpeg")?
        } else {
            if bytes[offset] != 0xff {
                return Err("invalid-jpeg");
            }
            while offset < bytes.len() && bytes[offset] == 0xff {
                offset += 1;
            }
            if offset >= bytes.len() {
                return Err("invalid-jpeg");
            }
            let m = bytes[offset];
            offset += 1;
            m
        };

        segments += 1;
        if segments > MAX_JPEG_SEGMENTS {
            return Err("jpeg-too-complex");
        }
        if marker == 0x00
            || marker == 0x01
            || marker == 0xd8
            || marker == 0xdc
            || (0xd0..=0xd7).contains(&marker)
        {
            return Err("invalid-jpeg");
        }
        if marker == 0xd9 {
            if offset == bytes.len() && saw_scan {
                out.extend_from_slice(&[0xff, 0xd9]);
                let (w, h) = dims.ok_or("invalid-jpeg")?;
                return Ok((out, w, h));
            }
            return Err("invalid-jpeg");
        }
        if offset + 2 > bytes.len() {
            return Err("invalid-jpeg");
        }
        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if seg_len < 2 || offset + seg_len > bytes.len() {
            return Err("invalid-jpeg");
        }
        match marker {
            // SOF0..SOF2만 허용 (Baseline / Extended Sequential / Progressive DCT)
            0xc0..=0xc2 => {
                if dims.is_some() || seg_len < 8 {
                    return Err("invalid-jpeg");
                }
                let comp_count = usize::from(bytes[offset + 7]);
                if bytes[offset + 2] != 8
                    || !(1..=4).contains(&comp_count)
                    || seg_len != 8 + 3 * comp_count
                {
                    return Err("invalid-jpeg");
                }
                let h = u32::from(u16::from_be_bytes([bytes[offset + 3], bytes[offset + 4]]));
                let w = u32::from(u16::from_be_bytes([bytes[offset + 5], bytes[offset + 6]]));
                if w == 0 || h == 0 {
                    return Err("invalid-jpeg");
                }
                for c in 0..comp_count {
                    let b = offset + 8 + c * 3;
                    let (id, hs, vs, qt) = (
                        usize::from(bytes[b]),
                        bytes[b + 1] >> 4,
                        bytes[b + 1] & 0x0f,
                        bytes[b + 2],
                    );
                    if frame_components[id]
                        || !(1..=4).contains(&hs)
                        || !(1..=4).contains(&vs)
                        || qt > 3
                    {
                        return Err("invalid-jpeg");
                    }
                    frame_components[id] = true;
                }
                dims = Some((w, h));
                out.extend_from_slice(&[0xff, marker]);
                out.extend_from_slice(&bytes[offset..offset + seg_len]);
            }
            // SOS + 엔트로피 스캔 데이터 유지
            0xda => {
                if dims.is_none() || seg_len < 6 {
                    return Err("invalid-jpeg");
                }
                let scan_count = usize::from(bytes[offset + 2]);
                if !(1..=4).contains(&scan_count) || seg_len != 6 + 2 * scan_count {
                    return Err("invalid-jpeg");
                }
                let mut scan_seen = [false; 256];
                for c in 0..scan_count {
                    let b = offset + 3 + c * 2;
                    let (id, tbl) = (usize::from(bytes[b]), bytes[b + 1]);
                    if !frame_components[id]
                        || scan_seen[id]
                        || (tbl >> 4) > 3
                        || (tbl & 0x0f) > 3
                    {
                        return Err("invalid-jpeg");
                    }
                    scan_seen[id] = true;
                }
                saw_scan = true;
                out.extend_from_slice(&[0xff, marker]);
                out.extend_from_slice(&bytes[offset..offset + seg_len]);
                offset += seg_len;
                in_entropy = true;
                continue;
            }
            // DQT(0xDB), DHT(0xC4) 허용
            0xdb | 0xc4 => {
                out.extend_from_slice(&[0xff, marker]);
                out.extend_from_slice(&bytes[offset..offset + seg_len]);
            }
            // DRI(0xDD) 허용 (고정 길이 4바이트)
            0xdd => {
                if seg_len != 4 {
                    return Err("invalid-jpeg");
                }
                out.extend_from_slice(&[0xff, marker]);
                out.extend_from_slice(&bytes[offset..offset + seg_len]);
            }
            // APP0(0xE0)는 표준 JFIF 헤더만 허용하고 그 외 APP0는 제거
            0xe0 => {
                if is_jfif_app0(&bytes[offset + 2..offset + seg_len]) {
                    out.extend_from_slice(&[0xff, marker]);
                    out.extend_from_slice(&bytes[offset..offset + seg_len]);
                }
            }
            // APP1..APP15(EXIF/XMP/ICC/APP13 Photoshop-IPTC/Adobe 포함) 및 COM(0xFE) 모두 제거
            0xe1..=0xef | 0xfe => {}
            // 허용목록 외 비표준/산술/무손실 마커는 안전하게 거부
            _ => return Err("invalid-jpeg"),
        }
        offset += seg_len;
    }
    Err("invalid-jpeg")
}
