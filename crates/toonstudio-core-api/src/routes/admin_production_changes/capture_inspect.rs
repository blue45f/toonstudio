#![forbid(unsafe_code)]
//! 제작 변경 검증 캡처의 순수 Rust multipart 파서 및 PNG/JPEG/WebP 바이너리 구조 검사기.

use memchr::memmem;

use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

pub const PRODUCTION_CAPTURE_MAX_BYTES: usize = 5 * 1024 * 1024;
const MAX_DIMENSION: u32 = 16_384;
const MAX_TOTAL_PIXELS: u64 = 64_000_000;
const MAX_JPEG_SEGMENTS: usize = 4_096;
const MAX_WEBP_CHUNKS: usize = 8_192;
const MAX_FIELD_NAME_LEN: usize = 64;

#[derive(Debug, Clone)]
pub struct CaptureUpload {
    pub bytes: Vec<u8>,
    pub mime: String,
}

fn bad_capture_size() -> ApiError {
    ApiError::bad_request("캡처는 5MiB 이하의 PNG·JPG·WebP 파일이어야 해요.")
}

fn bad_capture_content() -> ApiError {
    ApiError::bad_request(
        "캡처 파일의 형식·내용·크기를 확인해 주세요. 정지된 PNG·JPG·WebP 이미지만 저장해요.",
    )
}

/// 엄격한 multipart/form-data 파서: 단일 `"file"` 파일 필드만 허용(여분 텍스트/파일 필드 0개).
pub fn parse_multipart_capture(req: &HttpRequest) -> Result<CaptureUpload, ApiError> {
    let ct = req
        .single_header("content-type")
        .ok_or_else(bad_capture_size)?;
    let boundary = extract_boundary(ct).ok_or_else(bad_capture_size)?;
    parse_multipart_bytes(&boundary, &req.body)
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

pub fn parse_multipart_bytes(boundary: &str, body: &[u8]) -> Result<CaptureUpload, ApiError> {
    let delim = format!("--{boundary}");
    let delim_bytes = delim.as_bytes();
    let finder = memmem::Finder::new(delim_bytes);
    let hdr_finder = memmem::Finder::new(b"\r\n\r\n");

    let mut cursor = finder.find(body).ok_or_else(bad_capture_size)?;
    let mut found: Option<CaptureUpload> = None;
    let mut part_count = 0usize;

    loop {
        let after_delim = cursor + delim_bytes.len();
        if body.get(after_delim..after_delim + 2) == Some(b"--") {
            break;
        }
        if body.get(after_delim..after_delim + 2) != Some(b"\r\n") {
            return Err(bad_capture_size());
        }
        let hdr_start = after_delim + 2;
        part_count += 1;
        if part_count > 1 {
            return Err(ApiError::bad_request("캡처 업로드는 단일 file 필드만 허용해요."));
        }
        let hdr_rel_end = hdr_finder
            .find(&body[hdr_start..])
            .ok_or_else(bad_capture_size)?;
        let hdr_text = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel_end])
            .map_err(|_| bad_capture_size())?;
        let data_start = hdr_start + hdr_rel_end + 4;
        let next_rel = finder
            .find(&body[data_start..])
            .ok_or_else(bad_capture_size)?;
        let mut data_end = data_start + next_rel;
        if data_end < data_start + 2 || &body[data_end - 2..data_end] != b"\r\n" {
            return Err(bad_capture_size());
        }
        data_end -= 2;

        let (field_name, has_filename, part_mime) = parse_part_headers(hdr_text)?;
        if field_name.len() > MAX_FIELD_NAME_LEN {
            return Err(ApiError::bad_request("파일 필드 이름이 너무 길어요."));
        }
        if field_name != "file" {
            return Err(ApiError::bad_request(&format!(
                "예상하지 못한 파일 필드예요: {field_name}"
            )));
        }
        if !has_filename {
            return Err(ApiError::bad_request("단일 파일 업로드만 허용해요."));
        }
        let slice = &body[data_start..data_end];
        if slice.is_empty() || slice.len() > PRODUCTION_CAPTURE_MAX_BYTES {
            return Err(bad_capture_size());
        }
        found = Some(CaptureUpload {
            bytes: slice.to_vec(),
            mime: part_mime.unwrap_or_default(),
        });
        cursor = data_start + next_rel;
    }

    found.ok_or_else(bad_capture_size)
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
    Ok((field_name.ok_or_else(bad_capture_size)?, has_filename, part_mime))
}

/// 정지 PNG/JPEG/WebP 바이너리 헤더·청크 엄격 검사(APNG·애니메이션 WebP·SVG·초과 해상도 차단).
pub fn validate_capture(upload: &CaptureUpload) -> Result<(u32, u32), ApiError> {
    if upload.bytes.is_empty() || upload.bytes.len() > PRODUCTION_CAPTURE_MAX_BYTES {
        return Err(bad_capture_size());
    }
    let (w, h) = match upload.mime.as_str() {
        "image/png" => inspect_png_strict(&upload.bytes).map_err(|_| bad_capture_content())?,
        "image/jpeg" => inspect_jpeg_strict(&upload.bytes).map_err(|_| bad_capture_content())?,
        "image/webp" => {
            inspect_static_webp_strict(&upload.bytes).map_err(|_| bad_capture_content())?
        }
        _ => return Err(bad_capture_content()),
    };
    if w < 1
        || h < 1
        || w > MAX_DIMENSION
        || h > MAX_DIMENSION
        || u64::from(w) * u64::from(h) > MAX_TOTAL_PIXELS
    {
        return Err(bad_capture_content());
    }
    Ok((w, h))
}

fn crc32_ieee(data: &[u8]) -> u32 {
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

pub fn inspect_png_strict(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 57 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("invalid-png-signature");
    }
    let (mut offset, mut dims) = (8usize, None);
    let (mut idat, mut idat_bytes, mut idat_ended, mut palette, mut color_type) =
        (false, 0usize, false, false, 255u8);

    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("truncated-png-chunk");
        }
        let len = u32::from_be_bytes(bytes[offset..offset + 4].try_into().map_err(|_| "len")?)
            as usize;
        let end = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(len))
            .ok_or("png-overflow")?;
        if end > bytes.len() {
            return Err("chunk-bounds");
        }
        let kind = &bytes[offset + 4..offset + 8];
        if !kind.iter().all(u8::is_ascii_alphabetic) {
            return Err("invalid-chunk-type");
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
            return Err("animated-png-forbidden");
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
            return dims.ok_or("missing-ihdr");
        }
        if !matches!(kind, b"IHDR" | b"PLTE" | b"IDAT") && kind[0].is_ascii_uppercase() {
            return Err("unknown-critical-chunk");
        }
        offset = end;
    }
    Err("missing-iend")
}

pub fn inspect_jpeg_strict(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 12 || bytes[0..2] != [0xff, 0xd8] || bytes[bytes.len() - 2..] != [0xff, 0xd9] {
        return Err("invalid-jpeg");
    }
    let (mut dims, mut offset, mut segments) = (None, 2usize, 0usize);
    let (mut saw_scan, mut in_entropy) = (false, false);
    let mut frame_components = [false; 256];

    while offset < bytes.len() {
        let marker = if in_entropy {
            let mut found = None;
            while offset < bytes.len() {
                if bytes[offset] != 0xff {
                    offset += 1;
                    continue;
                }
                offset += 1;
                while offset < bytes.len() && bytes[offset] == 0xff {
                    offset += 1;
                }
                if offset >= bytes.len() {
                    return Err("invalid-jpeg");
                }
                let m = bytes[offset];
                offset += 1;
                if m == 0x00 || (0xd0..=0xd7).contains(&m) {
                    continue;
                }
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
        if marker == 0x00 || marker == 0xd8 || marker == 0xdc || (0xd0..=0xd7).contains(&marker) {
            return Err("invalid-jpeg");
        }
        if marker == 0xd9 {
            return if offset == bytes.len() && saw_scan {
                dims.ok_or("invalid-jpeg")
            } else {
                Err("invalid-jpeg")
            };
        }
        if marker == 0x01 {
            continue;
        }
        if offset + 2 > bytes.len() {
            return Err("invalid-jpeg");
        }
        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if seg_len < 2 || offset + seg_len > bytes.len() {
            return Err("invalid-jpeg");
        }
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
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
                if frame_components[id] || !(1..=4).contains(&hs) || !(1..=4).contains(&vs) || qt > 3 {
                    return Err("invalid-jpeg");
                }
                frame_components[id] = true;
            }
            dims = Some((w, h));
        } else if marker == 0xda {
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
                if !frame_components[id] || scan_seen[id] || (tbl >> 4) > 3 || (tbl & 0x0f) > 3 {
                    return Err("invalid-jpeg");
                }
                scan_seen[id] = true;
            }
            saw_scan = true;
            offset += seg_len;
            in_entropy = true;
            continue;
        }
        offset += seg_len;
    }
    Err("invalid-jpeg")
}

pub fn inspect_static_webp_strict(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 26 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err("invalid-webp");
    }
    let riff_size = u32::from_le_bytes(bytes[4..8].try_into().map_err(|_| "webp")?) as usize;
    if riff_size.checked_add(8) != Some(bytes.len()) {
        return Err("invalid-webp");
    }
    let (mut offset, mut chunks, mut extended, mut image_dims) = (12usize, 0usize, None, None);
    let (mut payloads, mut is_vp8l, mut intrinsic_alpha) = (0u32, false, false);
    let (mut f_iccp, mut f_alpha, mut f_exif, mut f_xmp) = (false, false, false, false);
    let (mut n_iccp, mut n_alpha, mut n_exif, mut n_xmp) = (0u32, 0u32, 0u32, 0u32);

    while offset < bytes.len() {
        chunks += 1;
        if chunks > MAX_WEBP_CHUNKS {
            return Err("webp-too-complex");
        }
        if bytes.len() - offset < 8 {
            return Err("invalid-webp");
        }
        let kind = &bytes[offset..offset + 4];
        let clen =
            u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().map_err(|_| "webp")?)
                as usize;
        let data_start = offset + 8;
        let data_end = data_start.checked_add(clen).ok_or("invalid-webp")?;
        let pad = clen % 2;
        let chunk_end = data_end.checked_add(pad).ok_or("invalid-webp")?;
        if chunk_end > bytes.len() || (pad == 1 && bytes[data_end] != 0) {
            return Err("invalid-webp");
        }
        let data = &bytes[data_start..data_end];
        match kind {
            b"VP8X" => {
                if offset != 12 || extended.is_some() || clen != 10 {
                    return Err("invalid-webp");
                }
                let fl = data[0];
                if (fl & 0xc1) != 0 || (fl & 0x02) != 0 || data[1..4] != [0, 0, 0] {
                    return Err("invalid-webp");
                }
                f_iccp = (fl & 0x20) != 0;
                f_alpha = (fl & 0x10) != 0;
                f_exif = (fl & 0x08) != 0;
                f_xmp = (fl & 0x04) != 0;
                let w = u32::from_le_bytes([data[4], data[5], data[6], 0]) + 1;
                let h = u32::from_le_bytes([data[7], data[8], data[9], 0]) + 1;
                extended = Some((w, h));
            }
            b"ANIM" | b"ANMF" => return Err("animated-webp-forbidden"),
            b"ICCP" => {
                n_iccp += 1;
                if extended.is_none() || !f_iccp || n_iccp > 1 || payloads > 0 || clen == 0 {
                    return Err("invalid-webp");
                }
            }
            b"ALPH" => {
                n_alpha += 1;
                if extended.is_none() || !f_alpha || n_alpha > 1 || payloads > 0 || clen == 0 {
                    return Err("invalid-webp");
                }
            }
            b"VP8 " => {
                if clen < 10 || data[3..6] != [0x9d, 0x01, 0x2a] || (data[0] & 1) != 0 || payloads > 0 {
                    return Err("invalid-webp");
                }
                let w = u32::from(u16::from_le_bytes([data[6], data[7]]) & 0x3fff);
                let h = u32::from(u16::from_le_bytes([data[8], data[9]]) & 0x3fff);
                if w == 0 || h == 0 {
                    return Err("invalid-webp");
                }
                payloads += 1;
                image_dims = Some((w, h));
                is_vp8l = false;
                intrinsic_alpha = false;
            }
            b"VP8L" => {
                if clen < 5 || data[0] != 0x2f || (data[4] & 0xe0) != 0 || payloads > 0 {
                    return Err("invalid-webp");
                }
                let (b0, b1, b2, b3) = (
                    u32::from(data[1]),
                    u32::from(data[2]),
                    u32::from(data[3]),
                    u32::from(data[4]),
                );
                payloads += 1;
                image_dims = Some((
                    1 + b0 + ((b1 & 0x3f) << 8),
                    1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)),
                ));
                is_vp8l = true;
                intrinsic_alpha = (b3 & 0x10) != 0;
            }
            b"EXIF" => {
                n_exif += 1;
                if extended.is_none() || !f_exif || n_exif > 1 || payloads != 1 || clen == 0 {
                    return Err("invalid-webp");
                }
            }
            b"XMP " => {
                n_xmp += 1;
                if extended.is_none() || !f_xmp || n_xmp > 1 || payloads != 1 || clen == 0 {
                    return Err("invalid-webp");
                }
            }
            _ if extended.is_none() => return Err("invalid-webp"),
            _ => {}
        }
        offset = chunk_end;
    }

    let dims = image_dims.ok_or("invalid-webp")?;
    if offset != bytes.len() || payloads != 1 {
        return Err("invalid-webp");
    }
    if let Some(c) = extended {
        if c != dims || f_iccp != (n_iccp == 1) || f_exif != (n_exif == 1) || f_xmp != (n_xmp == 1) {
            return Err("invalid-webp");
        }
    }
    if (!is_vp8l && f_alpha != (n_alpha == 1))
        || (is_vp8l && (n_alpha != 0 || (extended.is_some() && f_alpha != intrinsic_alpha)))
    {
        return Err("invalid-webp");
    }
    Ok(extended.unwrap_or(dims))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(data.len() + 12);
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
        out
    }

    fn build_png(w: u32, h: u32, extra: Option<(&[u8; 4], &[u8])>) -> Vec<u8> {
        let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
        let mut ihdr = [0u8; 13];
        ihdr[0..4].copy_from_slice(&w.to_be_bytes());
        ihdr[4..8].copy_from_slice(&h.to_be_bytes());
        ihdr[8] = 8;
        ihdr[9] = 6;
        out.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
        if let Some((k, d)) = extra {
            out.extend_from_slice(&png_chunk(k, d));
        }
        out.extend_from_slice(&png_chunk(b"IDAT", &[0x78, 0x9c, 0x63, 0, 0, 0, 1, 0, 1]));
        out.extend_from_slice(&png_chunk(b"IEND", &[]));
        out
    }

    fn build_jpeg(w: u16, h: u16) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 8];
        out.extend_from_slice(&h.to_be_bytes());
        out.extend_from_slice(&w.to_be_bytes());
        out.extend_from_slice(&[1, 1, 0x11, 0, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 63, 0, 0x12, 0xff, 0xd9]);
        out
    }

    fn build_vp8l_webp(w: u32, h: u32) -> Vec<u8> {
        let (wm, hm) = (w - 1, h - 1);
        let payload = [
            0x2f,
            (wm & 0xff) as u8,
            (((wm >> 8) & 0x3f) | ((hm & 0x03) << 6)) as u8,
            ((hm >> 2) & 0xff) as u8,
            ((hm >> 10) & 0x0f) as u8,
            0,
        ];
        let mut body = b"WEBPVP8L".to_vec();
        body.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        body.extend_from_slice(&payload);
        let mut out = b"RIFF".to_vec();
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(&body);
        out
    }

    #[test]
    fn accepts_valid_rasters_and_rejects_apng_animated_webp_svg_and_oversize() {
        let png = build_png(128, 64, None);
        assert_eq!(validate_capture(&CaptureUpload { bytes: png.clone(), mime: "image/png".into() }).unwrap(), (128, 64));
        assert!(validate_capture(&CaptureUpload { bytes: build_png(128, 64, Some((b"acTL", &[0, 0, 0, 2, 0, 0, 0, 0]))), mime: "image/png".into() }).is_err());
        let mut bad_crc = png;
        *bad_crc.last_mut().unwrap() ^= 1;
        assert!(validate_capture(&CaptureUpload { bytes: bad_crc, mime: "image/png".into() }).is_err());
        assert_eq!(validate_capture(&CaptureUpload { bytes: build_jpeg(640, 480), mime: "image/jpeg".into() }).unwrap(), (640, 480));
        assert!(validate_capture(&CaptureUpload { bytes: build_png(16_385, 10, None), mime: "image/png".into() }).is_err());
        assert!(validate_capture(&CaptureUpload { bytes: build_png(10_000, 7_000, None), mime: "image/png".into() }).is_err());
        assert_eq!(validate_capture(&CaptureUpload { bytes: build_vp8l_webp(320, 240), mime: "image/webp".into() }).unwrap(), (320, 240));
        let mut anim = b"RIFF".to_vec();
        let mut body = b"WEBPVP8X".to_vec();
        body.extend_from_slice(&10u32.to_le_bytes());
        body.extend_from_slice(&[0x02, 0, 0, 0, 9, 0, 0, 9, 0, 0]);
        anim.extend_from_slice(&(body.len() as u32).to_le_bytes());
        anim.extend_from_slice(&body);
        assert!(validate_capture(&CaptureUpload { bytes: anim, mime: "image/webp".into() }).is_err());
        assert!(validate_capture(&CaptureUpload { bytes: b"<svg/>".to_vec(), mime: "image/svg+xml".into() }).is_err());
    }

    #[test]
    fn multipart_parser_enforces_single_file_field() {
        let png = build_png(16, 16, None);
        let mut body = b"--BND\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\n".to_vec();
        body.extend_from_slice(&png);
        body.extend_from_slice(b"\r\n--BND--\r\n");
        let parsed = parse_multipart_bytes("BND", &body).unwrap();
        assert_eq!(parsed.mime, "image/png");
        assert_eq!(parsed.bytes, png);
        let bad = b"--BND\r\nContent-Disposition: form-data; name=\"unexpectedField\"; filename=\"a.txt\"\r\n\r\nhi\r\n--BND--\r\n";
        let err = parse_multipart_bytes("BND", bad).unwrap_err();
        assert_eq!(err.status, 400);
        assert!(err.body["message"].as_str().unwrap().contains("unexpectedField"));
    }
}
