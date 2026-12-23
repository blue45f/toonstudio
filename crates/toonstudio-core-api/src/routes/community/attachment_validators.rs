#![forbid(unsafe_code)]
//! 그룹 보드 첨부파일 이름·strict multipart/form-data·5종 MIME 바이트/구조 검증기
//! (`text/plain`, `text/markdown`, `application/pdf`, `video/mp4`, `video/webm`).

use memchr::memmem;
use serde_json::json;

use super::types::{
    ATTACHMENT_PDF_MAX_BYTES, ATTACHMENT_TEXT_MAX_BYTES, ATTACHMENT_VIDEO_MAX_BYTES,
};
use crate::security_middleware::ApiError;

const MAX_FIELD_NAME_LEN: usize = 64;

pub(super) struct ParsedMultipartFile {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

pub(super) fn attachment_byte_limit(content_type: &str) -> Option<usize> {
    match content_type {
        "video/mp4" | "video/webm" => Some(ATTACHMENT_VIDEO_MAX_BYTES),
        "application/pdf" => Some(ATTACHMENT_PDF_MAX_BYTES),
        "text/plain" | "text/markdown" => Some(ATTACHMENT_TEXT_MAX_BYTES),
        _ => None,
    }
}

pub(super) fn attachment_type_for_name(file_name: &str) -> Option<&'static str> {
    let (_, ext) = file_name.rsplit_once('.')?;
    match ext.to_ascii_lowercase().as_str() {
        "pdf" => Some("application/pdf"),
        "txt" => Some("text/plain"),
        "md" | "markdown" => Some("text/markdown"),
        "mp4" => Some("video/mp4"),
        "webm" => Some("video/webm"),
        _ => None,
    }
}

fn contains_unsafe_name_char(name: &str) -> bool {
    name.chars().any(|ch| {
        let cp = ch as u32;
        cp < 32
            || (127..=159).contains(&cp)
            || (0x200b..=0x200f).contains(&cp)
            || (0x202a..=0x202e).contains(&cp)
            || (0x2066..=0x2069).contains(&cp)
            || matches!(ch, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*')
    })
}

/// 순수 Rust NFD(조합형 분해 문자) 거부 검사 — Hangul Jamo 분해 및 라틴 결합 분음 기호를 차단한다.
fn looks_non_nfc(name: &str) -> bool {
    let mut prev_composable = false;
    for ch in name.chars() {
        let cp = ch as u32;
        if (0x1100..=0x11ff).contains(&cp) {
            return true;
        }
        if (0x0300..=0x036f).contains(&cp) && prev_composable {
            return true;
        }
        prev_composable = ch.is_alphabetic() && !(0x0300..=0x036f).contains(&cp);
    }
    false
}

pub(super) fn is_valid_attachment_filename(name: &str) -> bool {
    let char_len = name.chars().count();
    (1..=120).contains(&char_len)
        && name.len() <= 240
        && name == name.trim()
        && !name.starts_with('.')
        && !contains_unsafe_name_char(name)
        && !looks_non_nfc(name)
}

pub(super) fn is_valid_cafe_slug_param(slug: &str) -> bool {
    let len = slug.chars().count();
    (1..=160).contains(&len)
        && slug
            .chars()
            .all(|ch| ch.is_alphabetic() || ch.is_numeric() || ch == '-')
}

fn attachment_bad_request(code: &str) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": code,
        }),
    )
}

fn extract_multipart_boundary(content_type: &str) -> Option<String> {
    let mut parts = content_type.split(';');
    let mime = parts.next()?.trim();
    if !mime.eq_ignore_ascii_case("multipart/form-data") {
        return None;
    }
    for param in parts {
        let trimmed = param.trim();
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        if k.trim().eq_ignore_ascii_case("boundary") {
            let unquoted = v.trim().trim_matches('"');
            if !unquoted.is_empty()
                && unquoted.len() <= 200
                && !unquoted.bytes().any(|b| b < 0x20 || b == 0x7f)
            {
                return Some(unquoted.to_string());
            }
            return None;
        }
    }
    None
}

fn parse_disposition_params(header_value: &str) -> Option<(Option<String>, Option<String>)> {
    let mut sections = header_value.split(';');
    let kind = sections.next()?.trim();
    if !kind.eq_ignore_ascii_case("form-data") {
        return None;
    }
    let mut name: Option<String> = None;
    let mut filename: Option<String> = None;
    for param in sections {
        let trimmed = param.trim();
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = v.trim();
        let decoded = if val.starts_with('"') && val.ends_with('"') && val.len() >= 2 {
            val[1..val.len() - 1].replace("\\\"", "\"")
        } else {
            val.to_string()
        };
        if key == "name" {
            name = Some(decoded);
        } else if key == "filename" || (key == "filename*" && filename.is_none()) {
            filename = Some(decoded);
        }
    }
    Some((name, filename))
}

/// 엄격한 `multipart/form-data` 단일 파일 파서 (`files: 1, fields: 0, name="file"`).
/// 추가 필드, 잘못된 필드명, 파일 크기 초과(413), 손상된 경계를 모두 차단한다.
pub(super) fn parse_strict_single_file_multipart(
    content_type_header: Option<&str>,
    body: &[u8],
) -> Result<ParsedMultipartFile, ApiError> {
    let bad = || attachment_bad_request("community_attachment_file_mismatch");
    let ct = content_type_header.ok_or_else(bad)?;
    let boundary = extract_multipart_boundary(ct).ok_or_else(bad)?;
    let delim = format!("--{boundary}");
    let delim_bytes = delim.as_bytes();
    let finder = memmem::Finder::new(delim_bytes);
    let header_sep = memmem::Finder::new(b"\r\n\r\n");

    let first_pos = finder.find(body).ok_or_else(bad)?;
    let mut cursor = first_pos;
    let mut parsed_file: Option<ParsedMultipartFile> = None;

    loop {
        let after_delim = cursor + delim_bytes.len();
        let tail = body.get(after_delim..).ok_or_else(bad)?;
        if tail.starts_with(b"--") {
            break;
        }
        let part_start = if tail.starts_with(b"\r\n") {
            after_delim + 2
        } else {
            return Err(bad());
        };
        // 정확히 1개의 파일 파트만 허용한다(추가 필드·복수 파일 차단).
        if parsed_file.is_some() {
            return Err(bad());
        }
        let hdr_rel_end = header_sep.find(&body[part_start..]).ok_or_else(bad)?;
        let hdr_str =
            std::str::from_utf8(&body[part_start..part_start + hdr_rel_end]).map_err(|_| bad())?;
        let data_start = part_start + hdr_rel_end + 4;
        let next_rel = finder.find(&body[data_start..]).ok_or_else(bad)?;
        let raw_data_end = data_start + next_rel;
        if raw_data_end < data_start + 2 || &body[raw_data_end - 2..raw_data_end] != b"\r\n" {
            return Err(bad());
        }
        let data_end = raw_data_end - 2;

        let mut disp_val: Option<&str> = None;
        let mut part_ct: Option<&str> = None;
        for line in hdr_str.split("\r\n") {
            let Some((hname, hval)) = line.split_once(':') else {
                return Err(bad());
            };
            if hname.trim().eq_ignore_ascii_case("content-disposition") {
                disp_val = Some(hval.trim());
            } else if hname.trim().eq_ignore_ascii_case("content-type") {
                part_ct = Some(hval.trim());
            }
        }
        let (field_name, file_name) =
            parse_disposition_params(disp_val.ok_or_else(bad)?).ok_or_else(bad)?;
        let field_name = field_name.ok_or_else(bad)?;
        if field_name.len() > MAX_FIELD_NAME_LEN || field_name != "file" {
            return Err(bad());
        }
        let _file_name = file_name.filter(|s| !s.trim().is_empty()).ok_or_else(bad)?;
        let data = &body[data_start..data_end];
        if data.len() > ATTACHMENT_VIDEO_MAX_BYTES {
            return Err(ApiError::new(
                413,
                json!({
                    "statusCode": 413,
                    "error": "Payload Too Large",
                    "code": "community_attachment_file_too_large",
                    "message": "첨부 가능한 파일 크기를 초과했어요.",
                }),
            ));
        }
        let normalized_mime = part_ct
            .unwrap_or("application/octet-stream")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        parsed_file = Some(ParsedMultipartFile {
            bytes: data.to_vec(),
            content_type: normalized_mime,
        });
        cursor = raw_data_end;
    }

    parsed_file.ok_or_else(bad)
}

pub(super) fn validate_attachment_bytes(content_type: &str, bytes: &[u8]) -> Result<(), ApiError> {
    match content_type {
        "text/plain" | "text/markdown" => validate_utf8_text(bytes),
        "application/pdf" => validate_pdf(bytes),
        "video/mp4" => validate_mp4(bytes),
        "video/webm" => validate_webm(bytes),
        _ => Err(attachment_bad_request("community_attachment_file_mismatch")),
    }
}

fn validate_utf8_text(bytes: &[u8]) -> Result<(), ApiError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| attachment_bad_request("community_attachment_text_not_utf8"))?;
    let has_binary_ctrl = text.chars().any(|ch| {
        let code = ch as u32;
        (code < 32 && code != 9 && code != 10 && code != 13) || (127..=159).contains(&code)
    });
    if has_binary_ctrl {
        return Err(attachment_bad_request("community_attachment_text_binary"));
    }
    Ok(())
}

fn decode_pdf_hex_escapes(latin1: &str) -> String {
    let bytes = latin1.as_bytes();
    let mut out = String::with_capacity(latin1.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8 as char);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

fn is_ascii_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn has_pdf_type_entry(decoded: &str, type_name: &str) -> bool {
    let bytes = decoded.as_bytes();
    let target = type_name.as_bytes();
    let mut pos = 0;
    while let Some(rel) = memmem::find(&bytes[pos..], b"/Type") {
        let idx = pos + rel + 5;
        let mut cursor = idx;
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if bytes.get(cursor) == Some(&b'/') {
            let after_slash = cursor + 1;
            if bytes[after_slash..].starts_with(target) {
                let end = after_slash + target.len();
                let boundary_ok = bytes.get(end).is_none_or(|&b| !is_ascii_word_byte(b));
                if boundary_ok {
                    return true;
                }
            }
        }
        pos = idx;
    }
    false
}

fn has_forbidden_pdf_name(decoded: &str) -> bool {
    const FORBIDDEN: [&[u8]; 11] = [
        b"JavaScript",
        b"JS",
        b"OpenAction",
        b"AA",
        b"Launch",
        b"EmbeddedFile",
        b"EmbeddedFiles",
        b"RichMedia",
        b"XFA",
        b"Encrypt",
        b"ObjStm",
    ];
    let bytes = decoded.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if b != b'/' {
            continue;
        }
        let rest = &bytes[idx + 1..];
        for name in FORBIDDEN {
            if rest.starts_with(name) {
                let boundary_ok = rest.get(name.len()).is_none_or(|&next| !is_ascii_word_byte(next));
                if boundary_ok {
                    return true;
                }
            }
        }
    }
    false
}

fn parse_pdf_startxref_offset(text: &str) -> Option<usize> {
    let trimmed = text.trim_end();
    let before_eof = trimmed.strip_suffix("%%EOF")?;
    let before_eof_ws = before_eof.trim_end();
    if before_eof_ws.len() == before_eof.len() {
        return None;
    }
    let digit_start = before_eof_ws
        .bytes()
        .rposition(|b| !b.is_ascii_digit())
        .map_or(0, |i| i + 1);
    let digits = &before_eof_ws[digit_start..];
    if digits.is_empty() {
        return None;
    }
    let before_digits = &before_eof_ws[..digit_start];
    let before_digits_ws = before_digits.trim_end();
    if before_digits_ws.len() == before_digits.len() || !before_digits_ws.ends_with("startxref") {
        return None;
    }
    digits.parse::<usize>().ok()
}

fn has_valid_pdf_header(bytes: &[u8]) -> bool {
    if !bytes.starts_with(b"%PDF-") || bytes.len() < 9 {
        return false;
    }
    let ver = &bytes[5..8];
    let valid_ver =
        (ver[0] == b'1' && ver[1] == b'.' && (b'0'..=b'7').contains(&ver[2])) || ver == b"2.0";
    valid_ver && matches!(bytes[8], b'\r' | b'\n')
}

fn validate_pdf(bytes: &[u8]) -> Result<(), ApiError> {
    let err = || attachment_bad_request("community_attachment_pdf_unsupported");
    if !has_valid_pdf_header(bytes) {
        return Err(err());
    }
    let text: String = bytes.iter().map(|&b| b as char).collect();
    let offset = parse_pdf_startxref_offset(&text).ok_or_else(err)?;
    if offset < 8 || offset >= bytes.len() {
        return Err(err());
    }
    let decoded = decode_pdf_hex_escapes(&text);
    if !has_pdf_type_entry(&decoded, "Catalog")
        || !has_pdf_type_entry(&decoded, "Pages")
        || has_forbidden_pdf_name(&decoded)
    {
        return Err(err());
    }
    Ok(())
}

fn is_allowed_mp4_brand(brand: &[u8]) -> bool {
    matches!(
        brand,
        b"isom"
            | b"iso2"
            | b"iso3"
            | b"iso4"
            | b"iso5"
            | b"iso6"
            | b"iso7"
            | b"iso8"
            | b"iso9"
            | b"mp41"
            | b"mp42"
            | b"avc1"
            | b"M4V "
    )
}

pub(super) fn validate_mp4(bytes: &[u8]) -> Result<(), ApiError> {
    let err = || attachment_bad_request("community_attachment_video_invalid");
    let mut offset = 0_usize;
    let mut boxes = 0_usize;
    let mut brand_ok = false;
    let mut movie = false;
    let mut media = false;

    while offset < bytes.len() && boxes < 8_192 {
        if offset + 8 > bytes.len() {
            return Err(err());
        }
        let declared = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]);
        let box_type = &bytes[offset + 4..offset + 8];
        let (header, length) = if declared == 1 {
            if offset + 16 > bytes.len() {
                return Err(err());
            }
            let ext = u64::from_be_bytes([
                bytes[offset + 8],
                bytes[offset + 9],
                bytes[offset + 10],
                bytes[offset + 11],
                bytes[offset + 12],
                bytes[offset + 13],
                bytes[offset + 14],
                bytes[offset + 15],
            ]);
            if ext > bytes.len() as u64 {
                return Err(err());
            }
            (16_usize, ext as usize)
        } else if declared == 0 {
            (8_usize, bytes.len() - offset)
        } else {
            (8_usize, declared as usize)
        };
        if length < header || length > bytes.len() - offset {
            return Err(err());
        }
        if boxes == 0 && box_type != b"ftyp" {
            return Err(err());
        }
        if box_type == b"ftyp" {
            if offset != 0 || length < header + 8 || !(length - header).is_multiple_of(4) {
                return Err(err());
            }
            let major = &bytes[offset + header..offset + header + 4];
            brand_ok = is_allowed_mp4_brand(major);
            if !brand_ok {
                let compat = &bytes[offset + header + 8..offset + length];
                brand_ok = compat
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .any(|chunk| is_allowed_mp4_brand(chunk));
            }
        }
        if box_type == b"moov" {
            if movie || length <= header + 8 {
                return Err(err());
            }
            let content = &bytes[offset + header..offset + length];
            movie = memmem::find(content, b"mvhd").is_some()
                && memmem::find(content, b"trak").is_some();
        }
        if box_type == b"mdat" && length > header {
            media = true;
        }
        offset += length;
        boxes += 1;
    }
    if offset != bytes.len() || !brand_ok || !movie || !media {
        return Err(err());
    }
    Ok(())
}

struct EbmlElement {
    id: u64,
    start: usize,
    end: usize,
    unknown: bool,
}

fn read_ebml_vint(bytes: &[u8], offset: usize, is_id: bool) -> Result<(usize, u64, bool), ApiError> {
    let err = || attachment_bad_request("community_attachment_video_invalid");
    let first = *bytes.get(offset).ok_or_else(err)?;
    if first == 0 {
        return Err(err());
    }
    let mut len = 1_usize;
    while len <= 8 && (first & (1_u8 << (8 - len))) == 0 {
        len += 1;
    }
    let max_len = if is_id { 4 } else { 8 };
    if len > max_len || offset + len > bytes.len() {
        return Err(err());
    }
    let mut value: u64 = if is_id {
        u64::from(first)
    } else {
        let mask = (1_u16 << (8 - len)) - 1;
        u64::from(first & (mask as u8))
    };
    for idx in 1..len {
        value = (value << 8) | u64::from(bytes[offset + idx]);
    }
    let unknown_sentinel = (1_u64 << (7 * len)) - 1;
    let unknown = !is_id && value == unknown_sentinel;
    if !unknown && value > 9_007_199_254_740_991 {
        return Err(err());
    }
    Ok((len, value, unknown))
}

fn read_ebml_element(
    bytes: &[u8],
    offset: usize,
    boundary: usize,
    allow_unknown: bool,
) -> Result<EbmlElement, ApiError> {
    let err = || attachment_bad_request("community_attachment_video_invalid");
    let (id_len, id, _) = read_ebml_vint(bytes, offset, true)?;
    let (size_len, size, unknown) = read_ebml_vint(bytes, offset + id_len, false)?;
    let start = offset + id_len + size_len;
    if unknown && !allow_unknown {
        return Err(err());
    }
    let end = if unknown {
        boundary
    } else {
        let size_usize = usize::try_from(size).map_err(|_| err())?;
        start.checked_add(size_usize).ok_or_else(err)?
    };
    if start > boundary || end > boundary || end < start {
        return Err(err());
    }
    Ok(EbmlElement {
        id,
        start,
        end,
        unknown,
    })
}

pub(super) fn validate_webm(bytes: &[u8]) -> Result<(), ApiError> {
    let err = || attachment_bad_request("community_attachment_video_invalid");
    let header = read_ebml_element(bytes, 0, bytes.len(), false)?;
    if header.id != 0x1a45_dfa3 || header.end > 4_096 {
        return Err(err());
    }
    let mut offset = header.start;
    let mut webm_doc = false;
    let mut count = 0_usize;
    while offset < header.end && count < 64 {
        count += 1;
        let entry = read_ebml_element(bytes, offset, header.end, false)?;
        if entry.id == 0x4282 {
            webm_doc = &bytes[entry.start..entry.end] == b"webm";
        }
        offset = entry.end;
    }
    if !webm_doc || offset != header.end {
        return Err(err());
    }
    let segment = read_ebml_element(bytes, header.end, bytes.len(), true)?;
    if segment.id != 0x1853_8067 || segment.end != bytes.len() {
        return Err(err());
    }
    offset = segment.start;
    let mut tracks = false;
    let mut cluster = false;
    count = 0;
    while offset < segment.end && count < 8_192 {
        count += 1;
        let entry = read_ebml_element(bytes, offset, segment.end, true)?;
        if entry.unknown && entry.id != 0x1f43_b675 {
            return Err(err());
        }
        if entry.id == 0x1654_ae6b {
            let content = &bytes[entry.start..entry.end];
            tracks = memmem::find(content, b"V_VP8").is_some()
                || memmem::find(content, b"V_VP9").is_some()
                || memmem::find(content, b"V_AV1").is_some();
        }
        if entry.id == 0x1f43_b675 && entry.end > entry.start {
            cluster = true;
        }
        offset = entry.end;
    }
    if offset != segment.end || !tracks || !cluster {
        return Err(err());
    }
    Ok(())
}
