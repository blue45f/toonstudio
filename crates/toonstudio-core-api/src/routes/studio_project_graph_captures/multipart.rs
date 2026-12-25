#![forbid(unsafe_code)]
//! 순수 안전 Rust 엄격 multipart/form-data 파서(파일 1 + 텍스트 필드 1) 및 오디오 매직바이트 검증기.

use memchr::memmem;

use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

use super::err_code;

const MAX_FIELD_NAME_LEN: usize = 64;

#[derive(Debug, Clone)]
pub(super) struct MultipartFileAndField {
    pub file_bytes: Vec<u8>,
    pub file_mime: String,
    pub field_value: String,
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
    let name = field_name.ok_or_else(|| ApiError::bad_request("multipart 필드 이름이 없어요."))?;
    if name.len() > MAX_FIELD_NAME_LEN {
        return Err(ApiError::bad_request("multipart 필드 이름이 너무 길어요."));
    }
    Ok((name, has_filename, part_mime))
}

/// 정확히 파일 1개(`"file"`)와 텍스트 필드 1개(`expected_field`)만 허용하는 엄격 파서.
pub(super) fn parse_multipart_file_and_field(
    req: &HttpRequest,
    expected_field: &str,
    max_field_bytes: usize,
    max_file_bytes: usize,
    too_large_code: &str,
    missing_file_code: &str,
) -> Result<MultipartFileAndField, ApiError> {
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
    let mut file_part: Option<(Vec<u8>, String)> = None;
    let mut text_part: Option<String> = None;
    let mut parts_seen = 0usize;

    loop {
        let after_delim = cursor + delim_bytes.len();
        if body.get(after_delim..after_delim + 2) == Some(b"--") {
            break;
        }
        if body.get(after_delim..after_delim + 2) != Some(b"\r\n") {
            return Err(ApiError::bad_request("multipart 구분자 형식이 올바르지 않아요."));
        }
        parts_seen += 1;
        if parts_seen > 2 {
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

        let (field_name, has_filename, part_mime) = parse_part_headers(hdr_text)?;
        let slice = &body[data_start..data_end];
        if field_name == "file" {
            if !has_filename || file_part.is_some() {
                return Err(ApiError::bad_request("단일 file 파트만 허용해요."));
            }
            if slice.is_empty() {
                return Err(err_code(400, missing_file_code, "업로드 파일이 비어 있어요."));
            }
            if slice.len() > max_file_bytes {
                return Err(err_code(
                    413,
                    too_large_code,
                    "업로드 파일 크기가 허용 한도를 초과했어요.",
                ));
            }
            file_part = Some((slice.to_vec(), part_mime.unwrap_or_default()));
        } else if field_name == expected_field {
            if has_filename || text_part.is_some() {
                return Err(ApiError::bad_request("단일 메타데이터 텍스트 필드만 허용해요."));
            }
            if slice.len() > max_field_bytes {
                return Err(ApiError::bad_request("메타데이터 필드 크기가 너무 커요."));
            }
            let text = std::str::from_utf8(slice)
                .map_err(|_| ApiError::bad_request("메타데이터가 UTF-8 형식이 아니에요."))?;
            text_part = Some(text.to_string());
        } else {
            return Err(ApiError::bad_request("예상하지 못한 multipart 필드가 포함되었어요."));
        }
        cursor = data_end + 2;
    }

    let (file_bytes, file_mime) = file_part
        .ok_or_else(|| err_code(400, missing_file_code, "업로드 파일이 필요해요."))?;
    let field_value = text_part.ok_or_else(|| {
        ApiError::bad_request(&format!("{expected_field} 필드가 필요해요."))
    })?;
    Ok(MultipartFileAndField {
        file_bytes,
        file_mime,
        field_value,
    })
}

/// 녹음부스 오디오(`audio/webm` EBML `1a 45 df a3`) 매직바이트 검증.
pub(super) fn validate_booth_audio_mime(mime: &str, bytes: &[u8]) -> Result<&'static str, ApiError> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if base != "audio/webm" {
        return Err(err_code(
            415,
            "studio_recording_booth_asset_media_type",
            "녹음부스 에셋은 audio/webm 형식만 지원해요.",
        ));
    }
    if bytes.len() < 4 || bytes[..4] != [0x1a, 0x45, 0xdf, 0xa3] {
        return Err(err_code(
            415,
            "studio_recording_booth_asset_signature",
            "WebM 오디오 시그니처가 올바르지 않아요.",
        ));
    }
    Ok("audio/webm")
}

/// 검수 음성 메모 5종 오디오 매직바이트 검증.
pub(super) fn validate_voice_note_audio_mime(
    mime: &str,
    bytes: &[u8],
) -> Result<&'static str, ApiError> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    let canonical = match base.as_str() {
        "audio/webm" => "audio/webm",
        "audio/ogg" => "audio/ogg",
        "audio/wav" => "audio/wav",
        "audio/mp4" => "audio/mp4",
        "audio/mpeg" => "audio/mpeg",
        _ => {
            return Err(err_code(
                415,
                "studio_review_voice_note_media_type",
                "지원하지 않는 음성 메모 오디오 형식이에요.",
            ));
        }
    };
    let matched = match canonical {
        "audio/webm" => bytes.len() >= 4 && bytes[..4] == [0x1a, 0x45, 0xdf, 0xa3],
        "audio/ogg" => bytes.len() >= 4 && &bytes[..4] == b"OggS",
        "audio/wav" => bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WAVE",
        "audio/mp4" => bytes.len() >= 12 && &bytes[4..8] == b"ftyp",
        "audio/mpeg" => {
            (bytes.len() >= 3 && &bytes[..3] == b"ID3")
                || (bytes.len() >= 2
                    && bytes[0] == 0xff
                    && (bytes[1] & 0xe0) == 0xe0
                    && (bytes[1] & 0x18) != 0x08
                    && (bytes[1] & 0x06) != 0)
        }
        _ => false,
    };
    if !matched {
        return Err(err_code(
            415,
            "studio_review_voice_note_signature",
            "음성 메모 오디오 시그니처가 형식과 일치하지 않아요.",
        ));
    }
    Ok(canonical)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::{parse_request_target, HttpMethod};
    use bytes::Bytes;

    #[test]
    fn multipart_binary_containing_bare_boundary_and_mp3_sync_guard() {
        let boundary = "----TestBoundary";
        let mut payload = b"\x1a\x45\xdf\xa3".to_vec();
        payload.extend_from_slice(b"mid-binary--");
        payload.extend_from_slice(boundary.as_bytes());
        payload.extend_from_slice(b"-tail");

        let mut raw = Vec::new();
        raw.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n{{}}\r\n")
                .as_bytes(),
        );
        raw.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.webm\"\r\nContent-Type: audio/webm\r\n\r\n"
            )
            .as_bytes(),
        );
        raw.extend_from_slice(&payload);
        raw.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let (path, normalized_lower_path, raw_query, query) = parse_request_target("/upload");
        let req = HttpRequest {
            method: HttpMethod::Post,
            raw_target: "/upload".into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![(
                "content-type".into(),
                format!("multipart/form-data; boundary={boundary}"),
            )],
            body: Bytes::from(raw),
        };
        let parsed = parse_multipart_file_and_field(&req, "metadata", 1024, 4096, "big", "missing")
            .expect("binary payload with bare boundary must succeed");
        assert_eq!(parsed.file_bytes, payload);

        // ADTS-AAC (0xFF 0xF1 / 0xFF 0xF9) and reserved MPEG version (0xFF 0xEB) must fail as audio/mpeg
        assert!(validate_voice_note_audio_mime("audio/mpeg", &[0xff, 0xf1, 0x50, 0x80]).is_err());
        assert!(validate_voice_note_audio_mime("audio/mpeg", &[0xff, 0xf9, 0x50, 0x80]).is_err());
        assert!(validate_voice_note_audio_mime("audio/mpeg", &[0xff, 0xeb, 0x90, 0x00]).is_err());
        // Valid MPEG1 Layer3 (0xFF 0xFB) and ID3 header succeed
        assert_eq!(
            validate_voice_note_audio_mime("audio/mpeg", &[0xff, 0xfb, 0x90, 0x00]).unwrap(),
            "audio/mpeg"
        );
        assert_eq!(
            validate_voice_note_audio_mime("audio/mpeg", b"ID3\x03\x00\x00").unwrap(),
            "audio/mpeg"
        );
    }
}
