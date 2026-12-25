#![forbid(unsafe_code)]
//! PixVerse 모션 업로드 매직바이트 검증·안전 출력 URL·카탈로그 정제 모듈.

use serde_json::{json, Map, Value};

use super::motion_byok_contracts::{validate_motion_resource_id, MOTION_UPLOAD_LIMIT};
use crate::crypto::base64_encode;

const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub(super) struct DecodedMotionUpload {
    pub bytes: Vec<u8>,
    pub filename: String,
    pub mime_type: &'static str,
}

#[derive(Debug)]
pub(super) struct MotionUploadError {
    pub code: &'static str,
    pub message: &'static str,
}

pub(super) fn safe_motion_output_url(value: Option<&Value>) -> Option<String> {
    let raw = value.and_then(Value::as_str)?;
    if raw.len() > 4_096 || raw.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    if parsed.scheme() != "https"
        || parsed.host_str() != Some("media.pixverse.ai")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some_and(|p| p != 443)
        || parsed.fragment().is_some()
    {
        return None;
    }
    Some(parsed.as_str().to_string())
}

pub(super) fn decode_standard_base64_canonical(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return None;
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for (idx, chunk) in bytes.as_chunks::<4>().0.iter().enumerate() {
        let is_last = (idx + 1) * 4 == bytes.len();
        let v0 = b64_std_val(chunk[0])?;
        let v1 = b64_std_val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return None;
            }
            break;
        }
        let v2 = b64_std_val(chunk[2])?;
        out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
        if chunk[3] == b'=' {
            if !is_last {
                return None;
            }
            break;
        }
        let v3 = b64_std_val(chunk[3])?;
        out.push(((v2 & 0x03) << 6) | v3);
    }
    if base64_encode(&out) != input {
        return None;
    }
    Some(out)
}

fn b64_std_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// 원시 AAC ADTS 프레임 경계 검증 (MP3로 오인하지 않도록 먼저 검사).
pub(super) fn is_adts_audio(bytes: &[u8]) -> bool {
    let mut offset = 0usize;
    while offset < bytes.len() {
        if offset + 7 > bytes.len() || bytes[offset] != 0xff || (bytes[offset + 1] & 0xf6) != 0xf0 {
            return false;
        }
        let freq_idx = (bytes[offset + 2] >> 2) & 0x0f;
        if freq_idx > 12 {
            return false;
        }
        let header_bytes = if (bytes[offset + 1] & 1) == 1 { 7 } else { 9 };
        let frame_bytes = (usize::from(bytes[offset + 3] & 3) << 11)
            | (usize::from(bytes[offset + 4]) << 3)
            | usize::from(bytes[offset + 5] >> 5);
        if frame_bytes <= header_bytes || offset + frame_bytes > bytes.len() {
            return false;
        }
        offset += frame_bytes;
    }
    offset > 0
}

pub(super) fn motion_media_mime(bytes: &[u8], kind: &str) -> Result<&'static str, MotionUploadError> {
    if bytes.len() < 12 {
        return Err(MotionUploadError {
            code: "MOTION_MEDIA_INVALID",
            message: "미디어 파일의 서명을 확인하지 못했어요.",
        });
    }
    let png = bytes.starts_with(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let jpeg = bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff;
    let riff = &bytes[0..4] == b"RIFF";
    let webp = riff && &bytes[8..12] == b"WEBP";
    if kind == "image" {
        if png { return Ok("image/png"); }
        if jpeg { return Ok("image/jpeg"); }
        if webp { return Ok("image/webp"); }
    }
    let mp4 = &bytes[4..8] == b"ftyp";
    let webm = bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]);
    if kind == "video" {
        if mp4 { return Ok("video/mp4"); }
        if webm { return Ok("video/webm"); }
    }
    if kind == "audio" {
        if riff && &bytes[8..12] == b"WAVE" { return Ok("audio/wav"); }
        if is_adts_audio(bytes) { return Ok("audio/aac"); }
        let mpeg_frame = bytes[0] == 0xff
            && (bytes[1] & 0xe0) == 0xe0
            && (bytes[1] & 0x18) != 0x08
            && (bytes[1] & 0x06) != 0;
        if &bytes[0..3] == b"ID3" || mpeg_frame { return Ok("audio/mpeg"); }
        if mp4 && matches!(&bytes[8..12], b"M4A " | b"M4B " | b"isom" | b"mp42") {
            return Ok("audio/mp4");
        }
    }
    Err(MotionUploadError {
        code: "MOTION_MEDIA_INVALID",
        message: "지원하는 이미지·영상·음성 원본을 선택해 주세요.",
    })
}

fn is_valid_data_uri_mime(mime: &str) -> bool {
    let Some((top, sub)) = mime.split_once('/') else { return false; };
    !top.is_empty()
        && top.bytes().all(|b| b.is_ascii_lowercase())
        && !sub.is_empty()
        && sub.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'+' | b'-'))
}

pub(super) fn decode_motion_upload(body: &Value, kind: &str) -> Result<DecodedMotionUpload, MotionUploadError> {
    let bad = |message| MotionUploadError { code: "MOTION_UPLOAD_INVALID", message };
    let obj = body.as_object().ok_or_else(|| bad("업로드 입력을 확인해 주세요."))?;
    let max_data_len = MOTION_UPLOAD_LIMIT.div_ceil(3) * 4 + 100;
    let Some(data) = obj.get("data").and_then(Value::as_str) else {
        return Err(bad("8MiB 이하의 미디어 파일을 선택해 주세요."));
    };
    let Some(name) = obj.get("name").and_then(Value::as_str) else {
        return Err(bad("8MiB 이하의 미디어 파일을 선택해 주세요."));
    };
    if obj.keys().any(|k| k != "data" && k != "name")
        || data.len() > max_data_len
        || name.trim().is_empty()
        || name.chars().count() > 160
    {
        return Err(bad("8MiB 이하의 미디어 파일을 선택해 주세요."));
    }
    let rest = data.strip_prefix("data:").ok_or_else(|| bad("파일 인코딩을 확인해 주세요."))?;
    let (declared_mime, b64) = rest
        .split_once(";base64,")
        .ok_or_else(|| bad("파일 인코딩을 확인해 주세요."))?;
    if !is_valid_data_uri_mime(declared_mime) || !b64.len().is_multiple_of(4) {
        return Err(bad("파일 인코딩을 확인해 주세요."));
    }
    let decoded = decode_standard_base64_canonical(b64)
        .ok_or_else(|| bad("파일 크기 또는 인코딩이 올바르지 않아요."))?;
    if decoded.is_empty() || decoded.len() > MOTION_UPLOAD_LIMIT {
        return Err(bad("파일 크기 또는 인코딩이 올바르지 않아요."));
    }
    let mime_type = motion_media_mime(&decoded, kind)?;
    let mime_ok = match mime_type {
        "audio/aac" => matches!(declared_mime, "audio/aac" | "audio/x-aac"),
        "audio/mpeg" => matches!(declared_mime, "audio/mp3" | "audio/mpeg"),
        "audio/mp4" => matches!(declared_mime, "audio/mp4" | "audio/x-m4a"),
        "audio/wav" => matches!(declared_mime, "audio/wav" | "audio/x-wav"),
        "video/mp4" => matches!(declared_mime, "video/mp4" | "video/quicktime"),
        other => declared_mime == other,
    };
    if !mime_ok {
        return Err(bad("파일 확장자와 실제 형식이 일치하지 않아요."));
    }
    let leaf = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let sanitized: String = leaf
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '-' })
        .take(120)
        .collect();
    let filename = if sanitized.is_empty() { "media".to_string() } else { sanitized };
    Ok(DecodedMotionUpload { bytes: decoded, filename, mime_type })
}

pub(super) fn safe_text(value: Option<&Value>, max_chars: usize) -> Option<String> {
    let raw = value.and_then(Value::as_str)?;
    Some(
        raw.chars()
            .take(max_chars)
            .map(|c| if (c as u32) < 0x20 || (c as u32) == 0x7f { ' ' } else { c })
            .collect(),
    )
}

pub(super) fn safe_token(value: Option<&Value>) -> Option<String> {
    let raw = value.and_then(Value::as_str)?;
    if !raw.is_empty() && raw.len() <= 128 && raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        Some(raw.to_string())
    } else {
        None
    }
}

pub(super) fn nonneg_int(value: Option<&Value>) -> Option<u64> {
    match value? {
        Value::Number(n) => n.as_u64().filter(|&v| v <= MAX_SAFE_INTEGER),
        Value::String(s) => {
            if s == "0" || (!s.is_empty() && (b'1'..=b'9').contains(&s.as_bytes()[0]) && s.bytes().all(|b| b.is_ascii_digit())) {
                s.parse::<u64>().ok().filter(|&v| v <= MAX_SAFE_INTEGER)
            } else {
                None
            }
        }
        _ => None,
    }
}

pub(super) fn nonneg_num(value: Option<&Value>) -> Option<Value> {
    match value? {
        Value::Number(n) => {
            let f = n.as_f64()?;
            if f.is_finite() && f >= 0.0 && f <= MAX_SAFE_INTEGER as f64 {
                Some(Value::Number(n.clone()))
            } else {
                None
            }
        }
        Value::String(s) => {
            let f: f64 = s.parse().ok()?;
            if f.is_finite() && f >= 0.0 && f <= MAX_SAFE_INTEGER as f64 {
                if f.fract() == 0.0 { Some(json!(f as u64)) } else { Some(json!(f)) }
            } else {
                None
            }
        }
        _ => None,
    }
}

pub(super) fn sanitize_catalog_item(kind: &str, item: &Map<String, Value>) -> Value {
    match kind {
        "speakers" => json!({
            "speaker_id": safe_token(item.get("speaker_id")),
            "name": safe_text(item.get("name"), 200),
            "speaker_type": safe_text(item.get("speaker_type"), 20),
        }),
        "restyles" => json!({
            "restyle_id": item.get("restyle_id").and_then(|v| validate_motion_resource_id(v).ok()),
            "name": safe_text(item.get("name"), 200),
            "thumbnail": safe_motion_output_url(item.get("thumbnail")),
        }),
        _ => {
            let qualities: Vec<String> = item.get("qualities").and_then(Value::as_array)
                .map(|a| a.iter().take(10).filter_map(|v| safe_text(Some(v), 20)).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default();
            let effect_length: Vec<u64> = item.get("effect_length").and_then(Value::as_array)
                .map(|a| a.iter().take(20).filter_map(|v| nonneg_int(Some(v))).collect())
                .unwrap_or_default();
            let input_limit: Vec<Value> = item.get("input_limit").and_then(Value::as_array)
                .map(|a| a.iter().take(32).filter_map(Value::as_object).map(|v| json!({
                    "input_key": safe_text(v.get("input_key"), 128),
                    "content_type": safe_text(v.get("content_type"), 20),
                    "name": safe_text(v.get("name"), 300),
                    "max_size": nonneg_int(v.get("max_size")),
                })).collect())
                .unwrap_or_default();
            let outputs: Vec<Value> = item.get("outputs").and_then(Value::as_array)
                .map(|a| a.iter().take(16).filter_map(Value::as_object).map(|v| json!({
                    "content_type": safe_text(v.get("content_type"), 20),
                })).collect())
                .unwrap_or_default();
            let credit_consume: Vec<Value> = item.get("credit_consume").and_then(Value::as_array)
                .map(|a| a.iter().take(16).filter_map(Value::as_object).map(|v| json!({
                    "consume_desc_key": safe_text(v.get("consume_desc_key"), 50),
                    "credit": nonneg_num(v.get("credit")),
                })).collect())
                .unwrap_or_default();
            json!({
                "template_id": item.get("template_id").and_then(|v| validate_motion_resource_id(v).ok()),
                "display_name": safe_text(item.get("display_name"), 200),
                "display_prompt": safe_text(item.get("display_prompt"), 2_048),
                "thumbnail_video_url": safe_motion_output_url(item.get("thumbnail_video_url")),
                "type": nonneg_int(item.get("type")),
                "qualities": qualities,
                "effect_length": effect_length,
                "template_mode": safe_text(item.get("template_mode"), 32),
                "canvas_image_count": nonneg_int(item.get("canvas_image_count")),
                "input_limit": input_limit,
                "outputs": outputs,
                "credit_consume": credit_consume,
            })
        }
    }
}
