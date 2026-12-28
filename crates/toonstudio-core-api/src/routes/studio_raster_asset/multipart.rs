#![forbid(unsafe_code)]
//! `PUT /api/creator/works/:id/raster-assets/:assetId` 엄격 multipart 파서 및 `writeContext` 검증기.

use std::collections::BTreeSet;

use memchr::memmem;
use serde_json::Value;

use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

pub const STUDIO_RASTER_ASSET_MAX_BYTES: usize = 16 * 1_024 * 1_024;
pub const STUDIO_RASTER_ASSET_MAX_WRITE_CONTEXT_BYTES: usize = 48 * 1_024;
pub const STUDIO_RASTER_ASSET_MAX_PARTS: usize = 2;
const MAX_FIELD_NAME_LEN: usize = 64;
const MAX_ID_LEN: usize = 160;
const MAX_CONTEXT_ITEMS: usize = 100_000;

#[derive(Debug, Clone)]
pub struct ParsedRasterUpload {
    pub file_bytes: Vec<u8>,
    pub file_mime: String,
    pub write_context: Option<Value>,
}

fn bad_req(msg: &str) -> ApiError {
    ApiError::bad_request(msg)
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
    let name = field_name.ok_or_else(|| bad_req("업로드할 래스터 타일 파일이 필요해요."))?;
    if name.len() > MAX_FIELD_NAME_LEN {
        return Err(bad_req("multipart 필드 이름이 너무 길어요."));
    }
    Ok((name, has_filename, part_mime))
}

/// `FileInterceptor("file", { limits: { fileSize: 16MiB, files: 1, fields: 1, fieldNameSize: 64, fieldSize: 48KiB, parts: 2 } })` 패리티 파서.
pub fn parse_raster_upload_multipart(req: &HttpRequest) -> Result<ParsedRasterUpload, ApiError> {
    let ct = req
        .single_header("content-type")
        .ok_or_else(|| bad_req("업로드할 래스터 타일 파일이 필요해요."))?;
    let boundary = extract_boundary(ct)
        .ok_or_else(|| bad_req("multipart/form-data Content-Type이 필요해요."))?;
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
            .ok_or_else(|| bad_req("multipart 본문 시작 구분자가 없어요."))?
    };

    let mut file_part: Option<(Vec<u8>, String)> = None;
    let mut write_context_raw: Option<String> = None;
    let mut parts_seen = 0usize;

    loop {
        let after_delim = cursor
            .checked_add(delim_bytes.len())
            .ok_or_else(|| bad_req("multipart 구분자 형식이 올바르지 않아요."))?;
        if body.get(after_delim..after_delim + 2) == Some(b"--") {
            break;
        }
        if body.get(after_delim..after_delim + 2) != Some(b"\r\n") {
            return Err(bad_req("multipart 구분자 형식이 올바르지 않아요."));
        }
        parts_seen += 1;
        if parts_seen > STUDIO_RASTER_ASSET_MAX_PARTS {
            return Err(bad_req("허용된 multipart 파트 수를 초과했어요."));
        }
        let hdr_start = after_delim + 2;
        let hdr_rel_end = hdr_finder
            .find(&body[hdr_start..])
            .ok_or_else(|| bad_req("multipart 헤더가 끝나지 않았어요."))?;
        let hdr_text = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel_end])
            .map_err(|_| bad_req("multipart 헤더 인코딩이 올바르지 않아요."))?;
        let data_start = hdr_start + hdr_rel_end + 4;
        let mut search_from = data_start;
        let data_end = loop {
            let rel = end_finder
                .find(&body[search_from..])
                .ok_or_else(|| bad_req("multipart 종료 구분자가 없어요."))?;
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
                return Err(bad_req("단일 file 파트만 허용해요."));
            }
            if slice.is_empty() {
                return Err(bad_req("업로드할 래스터 타일 파일이 필요해요."));
            }
            if slice.len() > STUDIO_RASTER_ASSET_MAX_BYTES {
                return Err(payload_too_large("래스터 타일 파일이 16MB 한도를 넘었어요."));
            }
            file_part = Some((slice.to_vec(), part_mime.unwrap_or_default()));
        } else if field_name == "writeContext" {
            if has_filename || write_context_raw.is_some() {
                return Err(bad_req("단일 writeContext 텍스트 필드만 허용해요."));
            }
            if slice.len() > STUDIO_RASTER_ASSET_MAX_WRITE_CONTEXT_BYTES {
                return Err(bad_req("writeContext 필드 크기가 48KiB 한도를 넘었어요."));
            }
            let text = std::str::from_utf8(slice)
                .map_err(|_| bad_req("writeContext가 UTF-8 형식이 아니에요."))?;
            write_context_raw = Some(text.to_string());
        } else {
            return Err(bad_req("예상하지 못한 multipart 필드가 포함되었어요."));
        }
        cursor = data_end + 2;
    }

    let (file_bytes, file_mime) =
        file_part.ok_or_else(|| bad_req("업로드할 래스터 타일 파일이 필요해요."))?;
    let write_context = match write_context_raw {
        Some(raw) => Some(parse_and_validate_write_context(&raw)?),
        None => None,
    };
    Ok(ParsedRasterUpload {
        file_bytes,
        file_mime,
        write_context,
    })
}

fn is_scoped_identity(value: &str) -> bool {
    let b = value.as_bytes();
    (1..=MAX_ID_LEN).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

fn validate_entity_list(value: &Value) -> bool {
    let Some(arr) = value.as_array() else {
        return false;
    };
    if arr.len() > MAX_CONTEXT_ITEMS {
        return false;
    }
    let mut seen = BTreeSet::new();
    for item in arr {
        let Some(obj) = item.as_object() else {
            return false;
        };
        if obj.len() != 3 {
            return false;
        }
        let Some(kind) = obj.get("kind").and_then(Value::as_str) else {
            return false;
        };
        if !matches!(kind, "element" | "stroke" | "group" | "surface") {
            return false;
        }
        let Some(id) = obj.get("id").and_then(Value::as_str) else {
            return false;
        };
        let Some(target_id) = obj.get("targetId").and_then(Value::as_str) else {
            return false;
        };
        if !is_scoped_identity(id) || !is_scoped_identity(target_id) {
            return false;
        }
        let key = if kind == "group" {
            serde_json::json!([kind, id, target_id]).to_string()
        } else {
            serde_json::json!([kind, id]).to_string()
        };
        if !seen.insert(key) {
            return false;
        }
    }
    true
}

/// `StudioScopedWriteContextSchema` strict JSON 검증.
pub fn parse_and_validate_write_context(raw: &str) -> Result<Value, ApiError> {
    let val: Value = serde_json::from_str(raw)
        .map_err(|_| bad_req("writeContext JSON 형식이 올바르지 않아요."))?;
    let obj = val
        .as_object()
        .ok_or_else(|| bad_req("writeContext 형식이 올바르지 않아요."))?;
    if obj.len() != 5
        || !obj.keys().all(|k| {
            matches!(
                k.as_str(),
                "version" | "policyVersion" | "grantIds" | "creations" | "restorations"
            )
        })
    {
        return Err(bad_req("writeContext 필드 집합이 올바르지 않아요."));
    }
    if obj.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(bad_req("지원하지 않는 writeContext 버전이에요."));
    }
    if obj
        .get("policyVersion")
        .and_then(Value::as_i64)
        .is_none_or(|v| !(1..=i32::MAX as i64).contains(&v))
    {
        return Err(bad_req("writeContext policyVersion이 올바르지 않아요."));
    }
    let grant_ids = obj
        .get("grantIds")
        .and_then(Value::as_array)
        .filter(|arr| !arr.is_empty() && arr.len() <= MAX_CONTEXT_ITEMS)
        .ok_or_else(|| bad_req("writeContext grantIds가 올바르지 않아요."))?;
    let mut seen_grants = BTreeSet::new();
    for entry in grant_ids {
        let gid = entry
            .as_str()
            .filter(|s| is_scoped_identity(s))
            .ok_or_else(|| bad_req("writeContext grantId 형식이 올바르지 않아요."))?;
        if !seen_grants.insert(gid) {
            return Err(bad_req("writeContext grantIds에 중복 값이 있어요."));
        }
    }
    let creations_ok = obj.get("creations").is_some_and(validate_entity_list);
    let restorations_ok = obj.get("restorations").is_some_and(validate_entity_list);
    if !creations_ok || !restorations_ok {
        return Err(bad_req("writeContext creations/restorations 형식이 올바르지 않아요."));
    }
    Ok(val)
}
