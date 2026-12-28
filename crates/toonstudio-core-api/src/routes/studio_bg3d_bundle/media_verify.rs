#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 업로드 바이트 검증(장면 v4·PNG 구조/픽셀 해제) 및 선택적 필드 strict multipart 파서.

use memchr::memmem;
use serde_json::Value;
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::sha256_hex;
use crate::gzip_inflate::{inflate_deflate_bounded, MAX_BOUNDED_DEFLATE_BYTES};
use crate::http_types::HttpRequest;
use crate::pg_rw::creator::bg3d_bundle_contract::{
    hash_canonical_json, is_bg3d_role, Bg3dExpectedArtifact, ParsedBg3dManifest,
    BG3D_PNG_MAX_BYTES, BG3D_SCENE_MAX_BYTES,
};
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::security_middleware::ApiError;

const MAX_FIELD_NAME_LEN: usize = 64;
const MAX_WRITE_CONTEXT_FIELD_BYTES: usize = 16 * 1024;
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
pub(super) struct Bg3dMultipartUpload {
    pub file_bytes: Vec<u8>,
    pub file_mime: String,
    pub write_context_raw: Option<String>,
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
    if name.is_empty() || name.len() > MAX_FIELD_NAME_LEN {
        return Err(ApiError::bad_request("multipart 필드 이름이 올바르지 않아요."));
    }
    Ok((name, has_filename, part_mime))
}

/// NestJS `FileInterceptor("file", { fileSize: 64 MiB, files: 1, fields: 1, fieldNameSize: 64, fieldSize: 16 KiB, parts: 2 })` 일치 파서.
pub(super) fn parse_bg3d_artifact_multipart(
    req: &HttpRequest,
    role: &str,
) -> Result<Bg3dMultipartUpload, ApiError> {
    if !is_bg3d_role(role) {
        return Err(ApiError::bad_request("지원하지 않는 6패스 출력 역할이에요."));
    }
    let ct = req
        .single_header("content-type")
        .ok_or_else(|| ApiError::bad_request("multipart/form-data Content-Type이 필요해요."))?;
    let boundary = extract_boundary(ct)
        .ok_or_else(|| ApiError::bad_request("multipart boundary 형식이 올바르지 않아요."))?;
    let max_file_bytes = if role == "scene" {
        BG3D_SCENE_MAX_BYTES as usize
    } else {
        BG3D_PNG_MAX_BYTES as usize
    };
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
    let mut write_context_raw: Option<String> = None;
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
                return Err(ApiError::bad_request("6패스 출력 파일이 비어 있어요."));
            }
            if slice.len() > max_file_bytes {
                return Err(ApiError::new(
                    413,
                    serde_json::json!({
                        "statusCode": 413,
                        "error": "Payload Too Large",
                        "message": "6패스 출력 파일이 허용 크기를 초과했어요.",
                    }),
                ));
            }
            file_part = Some((slice.to_vec(), part_mime.unwrap_or_default()));
        } else if field_name == "writeContext" {
            if has_filename || write_context_raw.is_some() {
                return Err(ApiError::bad_request("단일 writeContext 필드만 허용해요."));
            }
            if slice.len() > MAX_WRITE_CONTEXT_FIELD_BYTES {
                return Err(ApiError::new(
                    413,
                    serde_json::json!({
                        "statusCode": 413,
                        "error": "Payload Too Large",
                        "message": "writeContext 필드가 허용 크기를 초과했어요.",
                    }),
                ));
            }
            let text = std::str::from_utf8(slice)
                .map_err(|_| ApiError::bad_request("writeContext가 UTF-8 형식이 아니에요."))?;
            write_context_raw = Some(text.to_string());
        } else {
            return Err(ApiError::bad_request("허용되지 않은 multipart 필드가 포함됐어요."));
        }
        cursor = data_end + 2;
    }

    let (file_bytes, file_mime) =
        file_part.ok_or_else(|| ApiError::bad_request("6패스 출력 file 파트가 필요해요."))?;
    Ok(Bg3dMultipartUpload {
        file_bytes,
        file_mime,
        write_context_raw,
    })
}

fn png_channels(color_type: u8, bit_depth: u8) -> Result<usize, &'static str> {
    let valid = match color_type {
        0 => matches!(bit_depth, 1 | 2 | 4 | 8 | 16),
        2 => matches!(bit_depth, 8 | 16),
        3 => matches!(bit_depth, 1 | 2 | 4 | 8),
        4 => matches!(bit_depth, 8 | 16),
        6 => matches!(bit_depth, 8 | 16),
        _ => false,
    };
    if !valid {
        return Err("PNG IHDR 형식이 올바르지 않아요.");
    }
    Ok(match color_type {
        0 | 3 => 1,
        2 => 3,
        4 => 2,
        6 => 4,
        _ => return Err("지원하지 않는 PNG 색상 형식"),
    })
}

/// `inspectStudioPngStructure` + `assertStudioBg3dBundlePngPixels` 동등 검증.
pub(crate) fn verify_png_bytes(
    bytes: &[u8],
    expected_width: u32,
    expected_height: u32,
) -> Result<(), &'static str> {
    if bytes.len() < 57 || bytes[..8] != PNG_SIGNATURE {
        return Err("PNG 서명·길이가 올바르지 않아요.");
    }
    let mut offset = 8usize;
    let mut idat_seen = false;
    let mut idat_bytes_len = 0usize;
    let mut idat_ended = false;
    let mut palette = false;
    let mut color_type = 0u8;
    let mut bit_depth = 0u8;
    let mut interlaced = false;
    let mut idat_stream = Vec::new();
    let mut ended = false;

    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("PNG 블록이 잘렸어요.");
        }
        let length = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]) as usize;
        let end = offset
            .checked_add(12)
            .and_then(|n| n.checked_add(length))
            .ok_or("PNG 블록 경계가 올바르지 않아요.")?;
        if end > bytes.len() {
            return Err("PNG 블록 경계가 올바르지 않아요.");
        }
        let type_bytes = &bytes[offset + 4..offset + 8];
        if !type_bytes.iter().all(u8::is_ascii_alphabetic) {
            return Err("PNG 블록 이름이 올바르지 않아요.");
        }
        let stored_crc = u32::from_be_bytes([
            bytes[end - 4],
            bytes[end - 3],
            bytes[end - 2],
            bytes[end - 1],
        ]);
        if crc32_ieee(&bytes[offset + 4..end - 4]) != stored_crc {
            return Err("PNG CRC가 달라요.");
        }
        let payload = &bytes[offset + 8..end - 4];
        if offset == 8 {
            if type_bytes != b"IHDR" || length != 13 {
                return Err("PNG IHDR 크기가 영수증과 달라요.");
            }
            let w = u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]);
            let h = u32::from_be_bytes([payload[4], payload[5], payload[6], payload[7]]);
            if w != expected_width || h != expected_height {
                return Err("PNG IHDR 크기가 영수증과 달라요.");
            }
            bit_depth = payload[8];
            color_type = payload[9];
            let _ = png_channels(color_type, bit_depth)?;
            if payload[10] != 0 || payload[11] != 0 || (payload[12] != 0 && payload[12] != 1) {
                return Err("PNG IHDR 형식이 올바르지 않아요.");
            }
            interlaced = payload[12] == 1;
        } else if type_bytes == b"IHDR" {
            return Err("PNG IHDR가 중복됐어요.");
        }
        if matches!(type_bytes, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("움직이는 PNG는 6패스 본문으로 저장할 수 없어요.");
        }
        if type_bytes == b"PLTE" {
            if idat_seen || palette || !(3..=768).contains(&length) || !length.is_multiple_of(3) {
                return Err("PNG 팔레트가 올바르지 않아요.");
            }
            palette = true;
        }
        if type_bytes == b"IDAT" {
            if idat_ended || (color_type == 3 && !palette) {
                return Err("PNG 픽셀 블록 순서가 올바르지 않아요.");
            }
            idat_seen = true;
            idat_bytes_len = idat_bytes_len.saturating_add(length);
            idat_stream.extend_from_slice(payload);
        } else if idat_seen {
            idat_ended = true;
        }
        if type_bytes == b"IEND" {
            if length != 0 || !idat_seen || idat_bytes_len == 0 || end != bytes.len() {
                return Err("PNG 종료·픽셀 블록이 올바르지 않아요.");
            }
            ended = true;
            break;
        }
        if !matches!(type_bytes, b"IHDR" | b"PLTE" | b"IDAT") && type_bytes[0].is_ascii_uppercase() {
            return Err("알 수 없는 필수 PNG 블록이에요.");
        }
        offset = end;
    }
    if !ended {
        return Err("PNG 종료 블록이 없어요.");
    }

    let channels = png_channels(color_type, bit_depth)?;
    let bpp_bits = channels
        .checked_mul(usize::from(bit_depth))
        .ok_or("PNG 픽셀 예산 계산 오류")?;
    let passes: &[(u32, u32, u32, u32)] = if interlaced {
        &ADAM7_PASSES
    } else {
        &[(0, 0, 1, 1)]
    };
    let mut rows: Vec<(usize, usize)> = Vec::with_capacity(passes.len());
    let mut expected_raw: usize = 0;
    for &(x0, y0, dx, dy) in passes {
        if expected_width <= x0 || expected_height <= y0 {
            continue;
        }
        let pw = (expected_width - x0).div_ceil(dx) as usize;
        let ph = (expected_height - y0).div_ceil(dy) as usize;
        let row_bytes = pw
            .checked_mul(bpp_bits)
            .ok_or("PNG 행 크기 계산 오류")?
            .div_ceil(8);
        let pass_bytes = row_bytes
            .checked_add(1)
            .and_then(|n| n.checked_mul(ph))
            .ok_or("PNG 픽셀 크기 계산 오류")?;
        expected_raw = expected_raw
            .checked_add(pass_bytes)
            .ok_or("PNG 픽셀 크기 계산 오류")?;
        rows.push((row_bytes, ph));
    }
    if expected_raw > MAX_BOUNDED_DEFLATE_BYTES || idat_stream.len() < 6 {
        return Err("PNG 압축 본문이 허용 범위를 벗어났어요.");
    }
    let (cmf, flg) = (idat_stream[0], idat_stream[1]);
    if (cmf & 0x0f) != 8
        || (cmf >> 4) > 7
        || !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31)
        || (flg & 0x20) != 0
    {
        return Err("PNG zlib 헤더가 올바르지 않아요.");
    }
    let expected_adler = u32::from_be_bytes([
        idat_stream[idat_stream.len() - 4],
        idat_stream[idat_stream.len() - 3],
        idat_stream[idat_stream.len() - 2],
        idat_stream[idat_stream.len() - 1],
    ]);
    let raw = inflate_deflate_bounded(&idat_stream[2..idat_stream.len() - 4], expected_raw)
        .map_err(|_| "PNG 압축 본문을 해제할 수 없어요.")?;
    if raw.len() != expected_raw || adler32(&raw) != expected_adler {
        return Err("PNG 압축 픽셀 길이가 IHDR과 달라요.");
    }
    let mut cur = 0usize;
    for (row_bytes, count) in rows {
        for _ in 0..count {
            let filter = *raw.get(cur).ok_or("PNG 픽셀 필터가 올바르지 않아요.")?;
            if filter > 4 {
                return Err("PNG 픽셀 필터가 올바르지 않아요.");
            }
            cur = cur.saturating_add(row_bytes + 1);
        }
    }
    Ok(())
}

fn is_hex_color6(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 7
        && b[0] == b'#'
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
}

fn read_scene_envelope(bytes: &[u8], active_shot_id: Option<&str>) -> Result<Value, &'static str> {
    let text = std::str::from_utf8(bytes).map_err(|_| "장면 JSON·UTF-8이 올바르지 않아요.")?;
    let scene: Value = serde_json::from_str(text).map_err(|_| "장면 JSON·UTF-8이 올바르지 않아요.")?;
    let obj = scene
        .as_object()
        .ok_or("장면 v4·현재 6패스·활성 컷 결박이 올바르지 않아요.")?;
    let kind_ok = obj.get("kind").and_then(Value::as_str) == Some("toonstudio.bg3d-scene");
    let ver_ok = obj.get("version").and_then(Value::as_u64) == Some(4);
    let cam_ok = obj.get("camera").is_some_and(Value::is_object);
    let out_obj = obj.get("output").and_then(Value::as_object);
    let nodes = obj.get("nodes").and_then(Value::as_array);
    let attachments = obj.get("attachments").and_then(Value::as_array);
    let shots_ok = match obj.get("shots") {
        None => true,
        Some(Value::Array(arr)) => arr.len() <= 64,
        _ => false,
    };
    let active_ok = match obj.get("activeShotId") {
        None | Some(Value::Null) => active_shot_id.is_none(),
        Some(Value::String(s)) => active_shot_id == Some(s.as_str()),
        _ => false,
    };
    let (Some(out_obj), Some(nodes), Some(attachments)) = (out_obj, nodes, attachments) else {
        return Err("장면 v4·현재 6패스·활성 컷 결박이 올바르지 않아요.");
    };
    if !kind_ok || !ver_ok || !cam_ok || nodes.len() > 512 || !shots_ok || attachments.len() > 256 || !active_ok {
        return Err("장면 v4·현재 6패스·활성 컷 결박이 올바르지 않아요.");
    }
    if !attachments.is_empty()
        || nodes
            .iter()
            .any(|n| n.get("kind").and_then(Value::as_str) != Some("primitive"))
    {
        return Err("묶음 v1은 원본 첨부가 없는 primitive 장면만 지원해요. 외부 모델 원본 입장을 검증하지 못했어요.");
    }
    let settings = out_obj
        .get("sixPassLt")
        .and_then(Value::as_object)
        .ok_or("장면 6패스 설정이 올바르지 않아요.")?;
    let expected_keys = [
        "depthFogOpacity",
        "fogFarMeters",
        "fogNearMeters",
        "fogTintHex",
        "shadowOpacity",
        "version",
    ];
    if settings.len() != expected_keys.len()
        || !expected_keys.iter().all(|k| settings.contains_key(*k))
        || settings.get("version").and_then(Value::as_u64) != Some(1)
        || !settings
            .get("fogTintHex")
            .and_then(Value::as_str)
            .is_some_and(is_hex_color6)
    {
        return Err("장면 6패스 설정이 올바르지 않아요.");
    }
    for k in ["shadowOpacity", "depthFogOpacity"] {
        let ok = settings
            .get(k)
            .and_then(Value::as_f64)
            .is_some_and(|v| v.is_finite() && (0.0..=1.0).contains(&v));
        if !ok {
            return Err("장면 불투명도가 올바르지 않아요.");
        }
    }
    let near = settings.get("fogNearMeters").and_then(Value::as_f64);
    let far = settings.get("fogFarMeters").and_then(Value::as_f64);
    let (Some(near), Some(far)) = (near, far) else {
        return Err("장면 안개 거리가 올바르지 않아요.");
    };
    if !near.is_finite() || !far.is_finite() || near < 0.0 || near >= far || far > 100_000.0 {
        return Err("장면 안개 거리가 올바르지 않아요.");
    }
    if let Some(shot_id) = active_shot_id {
        let found = obj
            .get("shots")
            .and_then(Value::as_array)
            .is_some_and(|arr| {
                arr.iter()
                    .any(|shot| shot.get("id").and_then(Value::as_str) == Some(shot_id))
            });
        if !found {
            return Err("활성 컷 원본이 장면에 없어요.");
        }
    }
    Ok(scene)
}

pub(super) fn verify_artifact_bytes(
    artifact: &Bg3dExpectedArtifact,
    bytes: &[u8],
) -> Result<(), &'static str> {
    if (bytes.len() as u64) != artifact.byte_size {
        return Err("본문 길이가 영수증과 달라요.");
    }
    if format!("sha256:{}", sha256_hex(bytes)) != artifact.content_hash {
        return Err("본문 SHA-256이 영수증과 달라요.");
    }
    if artifact.mime_type == "image/png" {
        let (Some(w), Some(h)) = (artifact.width, artifact.height) else {
            return Err("PNG 해상도 영수증이 없어요.");
        };
        verify_png_bytes(bytes, w, h)
    } else {
        let _ = read_scene_envelope(bytes, artifact.active_shot_id.as_deref())?;
        Ok(())
    }
}

pub(super) fn verify_scene_bytes(
    manifest: &ParsedBg3dManifest,
    scene_bytes: &[u8],
    work_scope: bool,
) -> Result<Option<String>, &'static str> {
    verify_artifact_bytes(&manifest.scene, scene_bytes)?;
    let scene = read_scene_envelope(scene_bytes, manifest.scene.active_shot_id.as_deref())?;
    let linked = scene
        .pointer("/pinnedVersionedCut/source/linkedVrm");
    if manifest.version == 2 {
        let ok = linked.is_some_and(|v| {
            v.is_object()
                && v.get("version").and_then(Value::as_u64) == Some(1)
                && v.get("characters")
                    .and_then(Value::as_array)
                    .is_some_and(|a| !a.is_empty())
        });
        if !ok {
            return Err("팀 캐릭터의 고정 원본이 6패스 장면에 없어요.");
        }
    } else if work_scope && linked.is_some() {
        return Err("작품의 6패스 저장 형식에는 고정한 VRM 컷의 모델과 페인트 파일을 넣을 수 없어요.");
    }
    let camera = scene.get("camera").ok_or("장면 카메라가 없어요.")?;
    let output = scene.get("output").ok_or("장면 출력 설정이 없어요.")?;
    if hash_canonical_json(camera)? != manifest.camera_hash
        || hash_canonical_json(output)? != manifest.output_settings_hash
    {
        return Err("장면 카메라·출력 설정 hash가 달라요.");
    }
    if manifest.version == 2 {
        let linked_val = linked.ok_or("팀 캐릭터의 고정 원본이 6패스 장면에 없어요.")?;
        Ok(Some(hash_canonical_json(linked_val)?))
    } else {
        Ok(None)
    }
}
