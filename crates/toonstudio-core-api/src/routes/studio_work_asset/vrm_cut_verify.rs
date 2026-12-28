#![forbid(unsafe_code)]
//! `PUT /api/creator/works/:id/vrm-cuts/:anchorId` 업로드 검증·권리 확인·봉인 준비기.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::bg3d_bundle_contract::exact_keys;
use crate::pg_rw::creator::work_asset_contract::{
    is_vrm_cut_anchor_id, IntrinsicImage, WORK_VRM_CUT_BODY_BYTES, WORK_VRM_CUT_MAX_ATTACHMENTS,
    WORK_VRM_CUT_SCENE_BYTES,
};
use crate::pg_rw::creator::work_asset_descriptor::parse_work_asset_descriptor;
use crate::pg_rw::creator::work_asset_vrm_license::{
    is_archive_redistribution_authorized, is_valid_archive_rights_receipt,
    parse_vrm_license_metadata, work_vrm_cut_bundled_digest,
};
use crate::pg_rw::creator::work_assets_sql::WorkVrmCutSeal;
use crate::pg_rw::creator::{is_sha256_hex, is_sha256_prefixed};
use crate::security_middleware::ApiError;

use super::media_verify::{
    admit_work_asset_payload, parse_glb_json, verify_vrm_cut_png, MultipartFilePart,
};
use super::vrm_cut_scene_shape::{
    check_scene3d_camera_basics, check_scene_bounds, has_pretty_whitespace_outside_strings,
    is_safe_actor_id, is_valid_actor_scene, require_primitive_background, TEXTURE_CHANNELS,
};

#[derive(Debug, Clone)]
pub(super) struct PreparedVrmCutWrite {
    pub asset_id: String,
    pub element_type: &'static str,
    pub mime_type: &'static str,
    pub descriptor: Value,
    pub payload: Vec<u8>,
    pub sha256: String,
    pub intrinsic_image: Option<IntrinsicImage>,
}

#[derive(Debug, Clone)]
pub(super) struct PreparedVrmCut {
    pub writes: Vec<PreparedVrmCutWrite>,
    pub seal: WorkVrmCutSeal,
}

#[derive(Debug, Clone)]
struct RequiredAttachment {
    sha256: String,
    byte_size: u64,
    element_type: &'static str,
    asset_id: String,
    width: Option<u32>,
    height: Option<u32>,
    painted: bool,
    scalar: bool,
}

fn payload_too_large(msg: &str) -> ApiError {
    ApiError::new(
        413,
        json!({ "statusCode": 413, "error": "Payload Too Large", "message": msg }),
    )
}

fn is_valid_page_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=160).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b.iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
}

fn format_js_number(f: f64) -> Result<String, &'static str> {
    if f == 0.0 {
        return Ok("0".to_string());
    }
    let mut out = String::new();
    let abs = if f.is_sign_negative() {
        out.push('-');
        -f
    } else {
        f
    };
    // serde_json 1.0.157 formats finite f64 via zmij (shortest round-half-to-even digits),
    // matching ECMAScript tie-breaking unlike std::fmt's format!("{abs:e}").
    let raw = serde_json::to_string(&abs).map_err(|_| "장면 직렬화 실패")?;
    let (mantissa, base_exp) = match raw.split_once(['e', 'E']) {
        Some((m, e)) => (m, e.parse::<i32>().unwrap_or(0)),
        None => (raw.as_str(), 0),
    };
    let (int_part, frac_part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let combined = format!("{int_part}{frac_part}");
    let trimmed_left = combined.trim_start_matches('0');
    let leading_zeros = (combined.len() - trimmed_left.len()) as i32;
    let digits = trimmed_left.trim_end_matches('0');
    let k = digits.len() as i32;
    let exp = int_part.len() as i32 - 1 - leading_zeros + base_exp;
    let n = exp + 1;
    // Match ECMAScript Number::toString(10): fixed for -6 < n <= 21, exponential otherwise.
    if k <= n && n <= 21 {
        out.push_str(digits);
        for _ in 0..(n - k) {
            out.push('0');
        }
    } else if n > 0 && n <= 21 {
        let split = n as usize;
        out.push_str(&digits[..split]);
        out.push('.');
        out.push_str(&digits[split..]);
    } else if n > -6 && n <= 0 {
        out.push_str("0.");
        for _ in 0..(-n) {
            out.push('0');
        }
        out.push_str(digits);
    } else {
        let exp_out = n - 1;
        if k == 1 {
            out.push_str(digits);
        } else {
            out.push_str(&digits[..1]);
            out.push('.');
            out.push_str(&digits[1..]);
        }
        out.push('e');
        if exp_out >= 0 {
            out.push('+');
        }
        out.push_str(&exp_out.to_string());
    }
    Ok(out)
}

fn canonical_cut_value(val: &Value, out: &mut String) -> Result<(), &'static str> {
    match val {
        Value::Null => out.push('n'),
        Value::Bool(b) => out.push_str(if *b { "b:1" } else { "b:0" }),
        Value::String(s) => {
            out.push_str("s:");
            out.push_str(&serde_json::to_string(s).map_err(|_| "장면 직렬화 실패")?);
        }
        Value::Number(n) => {
            let f = n
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or("장면에 유효하지 않은 수치가 있어요.")?;
            out.push_str("d:");
            out.push_str(&format_js_number(f)?);
        }
        Value::Array(arr) => {
            out.push_str("a:[");
            for (i, item) in arr.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical_cut_value(item, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            out.push_str("o:{");
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            for (i, k) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).map_err(|_| "장면 직렬화 실패")?);
                out.push(':');
                canonical_cut_value(&map[*k], out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

pub(super) fn hash_scene3d_cut_value(val: &Value) -> Result<String, &'static str> {
    let mut buf = String::from("o:{\"value\":");
    canonical_cut_value(val, &mut buf)?;
    buf.push('}');
    Ok(format!("sha256:{}", sha256_hex(buf.as_bytes())))
}

fn upsert_dependency(
    required: &mut BTreeMap<String, RequiredAttachment>,
    ref_obj: &serde_json::Map<String, Value>,
    elem_type: &'static str,
    painted: bool,
) -> Result<(), &'static str> {
    let hash = ref_obj
        .get("hash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("컷 첨부의 해시 또는 바이트 수가 잘못됐어요.")?;
    let byte_size = ref_obj
        .get("byteSize")
        .and_then(Value::as_u64)
        .filter(|&n| n >= 1)
        .ok_or("컷 첨부의 해시 또는 바이트 수가 잘못됐어요.")?;
    let sha = &hash[7..];
    let (width, height) = if elem_type == "image" {
        if ref_obj.get("mime").and_then(Value::as_str) != Some("image/png") {
            return Err("채색 파일의 PNG 규격이 잘못됐어요.");
        }
        let w = ref_obj
            .get("width")
            .and_then(Value::as_u64)
            .and_then(|v| u32::try_from(v).ok())
            .filter(|&v| v >= 1)
            .ok_or("채색 파일의 PNG 규격이 잘못됐어요.")?;
        let h = ref_obj
            .get("height")
            .and_then(Value::as_u64)
            .and_then(|v| u32::try_from(v).ok())
            .filter(|&v| v >= 1)
            .ok_or("채색 파일의 PNG 규격이 잘못됐어요.")?;
        (Some(w), Some(h))
    } else {
        (None, None)
    };
    let slot = ref_obj
        .get("textureSlot")
        .and_then(Value::as_str)
        .unwrap_or("");
    let is_scalar = TEXTURE_CHANNELS
        .iter()
        .any(|(name, _, _, sc)| *name == slot && *sc);
    if let Some(prev) = required.get(sha) {
        if prev.element_type != elem_type
            || prev.byte_size != byte_size
            || prev.width != width
            || prev.height != height
        {
            return Err("같은 해시를 가진 첨부의 규격이 서로 달라요.");
        }
    }
    let prev_scalar = required.get(sha).is_some_and(|p| p.scalar);
    let prev_painted = required.get(sha).is_some_and(|p| p.painted);
    required.insert(
        sha.to_string(),
        RequiredAttachment {
            sha256: sha.to_string(),
            byte_size,
            element_type: elem_type,
            asset_id: format!("vrmcut-asset-{elem_type}-{sha}"),
            width,
            height,
            painted: painted || prev_painted,
            scalar: prev_scalar || is_scalar,
        },
    );
    if required.len() > WORK_VRM_CUT_MAX_ATTACHMENTS {
        return Err("팀 컷 한 개의 첨부 파일 수를 초과했어요.");
    }
    Ok(())
}

pub(super) fn prepare_work_vrm_cut_upload(
    work_id: &str,
    anchor_id: &str,
    metadata_json: &str,
    scene_file: &MultipartFilePart,
    composite_file: &MultipartFilePart,
    extras: &[MultipartFilePart],
) -> Result<PreparedVrmCut, ApiError> {
    if !is_vrm_cut_anchor_id(anchor_id) {
        return Err(ApiError::bad_request("컷 레이어 ID가 올바르지 않아요."));
    }
    let meta_val: Value = serde_json::from_str(metadata_json)
        .map_err(|_| ApiError::bad_request("컷 저장 정보가 올바르지 않아요."))?;
    let meta = meta_val
        .as_object()
        .ok_or_else(|| ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요."))?;
    let allowed_meta = [
        "version",
        "pageId",
        "descriptor",
        "sceneSha256",
        "compositeSha256",
        "bundledModels",
        "rights",
    ];
    if meta.get("version").and_then(Value::as_u64) != Some(1)
        || !meta.keys().all(|k| allowed_meta.contains(&k.as_str()))
    {
        return Err(ApiError::bad_request(
            "컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.",
        ));
    }
    let page_id = meta
        .get("pageId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_page_id(s))
        .ok_or_else(|| ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요."))?;
    let scene_sha = meta
        .get("sceneSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요."))?;
    let composite_sha = meta
        .get("compositeSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요."))?;
    let bundled_arr = meta
        .get("bundledModels")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= WORK_VRM_CUT_MAX_ATTACHMENTS)
        .ok_or_else(|| ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요."))?;
    let mut bundled_models: Vec<(String, String)> = Vec::with_capacity(bundled_arr.len());
    for entry in bundled_arr {
        let o = entry.as_object().ok_or_else(|| {
            ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.")
        })?;
        if !exact_keys(o, &["id", "sha256"]) {
            return Err(ApiError::bad_request(
                "컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.",
            ));
        }
        let bid = o
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| (1..=128).contains(&s.len()))
            .ok_or_else(|| {
                ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.")
            })?;
        let bsha = o
            .get("sha256")
            .and_then(Value::as_str)
            .filter(|s| is_sha256_hex(s))
            .ok_or_else(|| {
                ApiError::bad_request("컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.")
            })?;
        bundled_models.push((bid.to_string(), bsha.to_string()));
    }
    let rights = match meta.get("rights") {
        None => None,
        Some(v) if is_valid_archive_rights_receipt(v) => Some(v.clone()),
        Some(_) => {
            return Err(ApiError::bad_request(
                "컷 저장 정보나 이용 조건 확인값이 올바르지 않아요.",
            ));
        }
    };
    let desc_raw = meta
        .get("descriptor")
        .ok_or_else(|| ApiError::bad_request("컷 이미지의 레이어 정보가 올바르지 않아요."))?;
    let descriptor = parse_work_asset_descriptor(desc_raw, anchor_id, "image")
        .map_err(|_| ApiError::bad_request("컷 이미지의 레이어 정보가 올바르지 않아요."))?;
    if scene_file.bytes.is_empty()
        || composite_file.bytes.is_empty()
        || extras.iter().any(|f| f.bytes.is_empty())
    {
        return Err(ApiError::bad_request(
            "비어 있거나 끝까지 받지 못한 컷 파일이에요.",
        ));
    }
    let total_bytes = extras.iter().fold(
        scene_file.bytes.len().saturating_add(composite_file.bytes.len()),
        |acc, f| acc.saturating_add(f.bytes.len()),
    );
    if scene_file.bytes.len() > WORK_VRM_CUT_SCENE_BYTES || total_bytes > WORK_VRM_CUT_BODY_BYTES {
        return Err(payload_too_large("컷 저장 용량을 초과했어요."));
    }
    if sha256_hex(&scene_file.bytes) != scene_sha {
        return Err(ApiError::bad_request("컷 장면 파일이 바뀌었어요."));
    }
    if scene_file.bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        return Err(ApiError::bad_request("컷 장면 파일을 읽을 수 없어요."));
    }
    let scene_text = std::str::from_utf8(&scene_file.bytes)
        .map_err(|_| ApiError::bad_request("컷 장면 파일을 읽을 수 없어요."))?;
    if has_pretty_whitespace_outside_strings(scene_text) {
        return Err(ApiError::bad_request(
            "컷 장면은 편집기가 내보낸 JSON 형식으로 저장해 주세요.",
        ));
    }
    let scene: Value = serde_json::from_str(scene_text)
        .map_err(|_| ApiError::bad_request("컷 장면 파일을 읽을 수 없어요."))?;
    check_scene_bounds(&scene).map_err(ApiError::bad_request)?;
    require_primitive_background(&scene).map_err(ApiError::bad_request)?;
    let cut = scene
        .get("pinnedVersionedCut")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("고정한 컷 원본이나 장면 해시가 올바르지 않아요."))?;
    let source = cut
        .get("source")
        .ok_or_else(|| ApiError::bad_request("고정한 컷 원본이나 장면 해시가 올바르지 않아요."))?;
    let scene3d = source
        .get("scene")
        .ok_or_else(|| ApiError::bad_request("고정한 컷 원본이나 장면 해시가 올바르지 않아요."))?;
    let cam = cut
        .get("camera")
        .ok_or_else(|| ApiError::bad_request("고정한 컷 원본이나 장면 해시가 올바르지 않아요."))?;
    let source_hash = hash_scene3d_cut_value(source).map_err(ApiError::bad_request)?;
    if cut.get("id").and_then(Value::as_str).is_none()
        || !cut
            .get("revision")
            .and_then(Value::as_i64)
            .is_some_and(|r| r >= 0)
        || !cut
            .get("name")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty())
        || !cut
            .get("status")
            .and_then(Value::as_str)
            .is_some_and(|s| matches!(s, "draft" | "approved" | "needs-review"))
        || !cut
            .get("corrections")
            .and_then(Value::as_array)
            .is_some_and(|a| a.len() <= 512)
        || !cut.get("performances").is_some_and(Value::is_object)
        || !source.get("characters").is_some_and(Value::is_object)
        || scene3d.get("kind").and_then(Value::as_str) != Some("toonstudio.scene3d")
        || !scene3d
            .get("assets")
            .and_then(Value::as_array)
            .is_some_and(Vec::is_empty)
        || cut.get("sourceHash").and_then(Value::as_str) != Some(source_hash.as_str())
    {
        return Err(ApiError::bad_request(
            "고정한 컷 원본이나 장면 해시가 올바르지 않아요.",
        ));
    }
    check_scene3d_camera_basics(scene3d, cam).map_err(ApiError::bad_request)?;
    if let Some(legacy) = source.get("legacyBg3d") {
        require_primitive_background(legacy).map_err(ApiError::bad_request)?;
        if legacy.get("pinnedVersionedCut").is_some_and(|v| !v.is_null()) {
            return Err(ApiError::bad_request("중첩된 컷 원본을 저장할 수 없어요."));
        }
    }
    let scope_input = serde_json::to_string(&json!(["studio-work-vrm-cut:v1", work_id, page_id]))
        .map_err(|_| ApiError::bad_request("고정한 컷 원본이나 장면 해시가 올바르지 않아요."))?;
    let expected_scope = format!("sha256:{}", sha256_hex(scope_input.as_bytes()));
    let linked = source
        .get("linkedVrm")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("현재 작품·페이지에 고정한 VRM 컷을 선택해 주세요."))?;
    let chars = linked
        .get("characters")
        .and_then(Value::as_array)
        .filter(|a| (1..=12).contains(&a.len()));
    if linked.get("version").and_then(Value::as_u64) != Some(1)
        || linked.get("documentScope").and_then(Value::as_str) != Some(expected_scope.as_str())
        || chars.is_none()
    {
        return Err(ApiError::bad_request(
            "현재 작품·페이지에 고정한 VRM 컷을 선택해 주세요.",
        ));
    }
    let mut required: BTreeMap<String, RequiredAttachment> = BTreeMap::new();
    let mut bundled_seen: BTreeSet<String> = BTreeSet::new();
    let mut actor_ids: BTreeSet<String> = BTreeSet::new();
    for actor in chars.into_iter().flatten() {
        let ao = actor.as_object().ok_or_else(|| {
            ApiError::bad_request("고정한 캐릭터나 무대 배치가 올바르지 않아요.")
        })?;
        let eid = ao
            .get("elementId")
            .and_then(Value::as_str)
            .filter(|s| is_safe_actor_id(s))
            .ok_or_else(|| {
                ApiError::bad_request("고정한 캐릭터나 무대 배치가 올바르지 않아요.")
            })?;
        let vrm_scene = ao
            .get("vrmScene")
            .filter(|v| is_valid_actor_scene(v))
            .ok_or_else(|| {
                ApiError::bad_request("고정한 캐릭터나 무대 배치가 올바르지 않아요.")
            })?;
        let st = ao
            .get("stageTransform")
            .and_then(Value::as_object)
            .ok_or_else(|| {
                ApiError::bad_request("고정한 캐릭터나 무대 배치가 올바르지 않아요.")
            })?;
        if !actor_ids.insert(eid.to_string())
            || !st.get("position").and_then(Value::as_array).is_some_and(|p| {
                p.len() == 3 && p.iter().all(|n| n.as_f64().is_some_and(f64::is_finite))
            })
            || !st
                .get("rotationY")
                .and_then(Value::as_f64)
                .is_some_and(f64::is_finite)
        {
            return Err(ApiError::bad_request(
                "고정한 캐릭터나 무대 배치가 올바르지 않아요.",
            ));
        }
        let model = vrm_scene
            .get("model")
            .and_then(Value::as_object)
            .ok_or_else(|| ApiError::bad_request("캐릭터 원본 또는 채색 정보가 없어요."))?;
        let textures = vrm_scene
            .pointer("/surfacePaint/textures")
            .and_then(Value::as_array)
            .ok_or_else(|| ApiError::bad_request("캐릭터 원본 또는 채색 정보가 없어요."))?;
        match model.get("source").and_then(Value::as_str) {
            Some("bundled") => {
                let bid = model
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|s| work_vrm_cut_bundled_digest(s).is_some())
                    .ok_or_else(|| {
                        ApiError::bad_request("작품에서 다시 열 수 있는 VRM 모델을 선택해 주세요.")
                    })?;
                bundled_seen.insert(bid.to_string());
            }
            Some("attachment") => {
                upsert_dependency(&mut required, model, "vrm", !textures.is_empty())
                    .map_err(ApiError::bad_request)?;
            }
            _ => {
                return Err(ApiError::bad_request(
                    "작품에서 다시 열 수 있는 VRM 모델을 선택해 주세요.",
                ));
            }
        }
        for tex in textures {
            let to = tex
                .as_object()
                .ok_or_else(|| ApiError::bad_request("채색 파일 정보가 올바르지 않아요."))?;
            upsert_dependency(&mut required, to, "image", false).map_err(ApiError::bad_request)?;
        }
    }
    if bundled_models.len() != bundled_seen.len()
        || !bundled_models.iter().all(|(id, sha)| {
            bundled_seen.remove(id) && work_vrm_cut_bundled_digest(id) == Some(sha.as_str())
        })
    {
        return Err(ApiError::bad_request(
            "캐릭터 파일 버전이 달라졌어요. 컷을 다시 열어 확인해 주세요.",
        ));
    }
    let mut by_hash: BTreeMap<&str, &MultipartFilePart> = BTreeMap::new();
    for f in extras {
        if by_hash.insert(f.original_name.as_str(), f).is_some() {
            return Err(ApiError::bad_request("컷 원본 파일이 중복되었거나 빠졌어요."));
        }
    }
    if extras.len() != required.len() {
        return Err(ApiError::bad_request("컷 원본 파일이 중복되었거나 빠졌어요."));
    }
    let composite = admit_work_asset_payload("image", &composite_file.mime, &composite_file.bytes)
        .map_err(ApiError::bad_request)?;
    let Some(ref comp_img) = composite.intrinsic_image else {
        return Err(ApiError::bad_request("컷 이미지는 PNG로 저장해 주세요."));
    };
    if composite.mime_type != "image/png" {
        return Err(ApiError::bad_request("컷 이미지는 PNG로 저장해 주세요."));
    }
    verify_vrm_cut_png(&composite.payload, comp_img.width, comp_img.height, false)
        .map_err(ApiError::bad_request)?;
    if composite.sha256 != composite_sha {
        return Err(ApiError::bad_request("합성 이미지 해시가 달라요."));
    }
    let mut writes = vec![PreparedVrmCutWrite {
        asset_id: anchor_id.to_string(),
        element_type: "image",
        mime_type: composite.mime_type,
        descriptor,
        payload: composite.payload,
        sha256: composite.sha256.clone(),
        intrinsic_image: composite.intrinsic_image,
    }];
    let mut attachments_json = Vec::with_capacity(required.len());
    for req_att in required.values() {
        let file = by_hash
            .get(req_att.sha256.as_str())
            .ok_or_else(|| ApiError::bad_request("원본 파일이 없거나 크기가 달라요."))?;
        if file.bytes.len() as u64 != req_att.byte_size {
            return Err(ApiError::bad_request("원본 파일이 없거나 크기가 달라요."));
        }
        let admitted = admit_work_asset_payload(req_att.element_type, &file.mime, &file.bytes)
            .map_err(ApiError::bad_request)?;
        if req_att.element_type == "image" {
            let Some(ref img) = admitted.intrinsic_image else {
                return Err(ApiError::bad_request("컷 이미지는 PNG로 저장해 주세요."));
            };
            if admitted.mime_type != "image/png" {
                return Err(ApiError::bad_request("컷 이미지는 PNG로 저장해 주세요."));
            }
            verify_vrm_cut_png(&admitted.payload, img.width, img.height, req_att.scalar)
                .map_err(ApiError::bad_request)?;
        }
        if admitted.sha256 != req_att.sha256
            || admitted.intrinsic_image.as_ref().map(|i| i.width) != req_att.width
            || admitted.intrinsic_image.as_ref().map(|i| i.height) != req_att.height
        {
            return Err(ApiError::bad_request(
                "컷에 고정한 원본과 업로드한 파일이 달라요.",
            ));
        }
        if req_att.element_type == "vrm" {
            let glb_doc = parse_glb_json(&admitted.payload).map_err(ApiError::bad_request)?;
            let license = parse_vrm_license_metadata(&glb_doc).map_err(|_| {
                ApiError::forbidden("업로드 모델의 원본 이용 조건과 팀 제공 동의를 확인해 주세요.")
            })?;
            let Some(ref rights_val) = rights else {
                return Err(ApiError::forbidden(
                    "업로드 모델의 원본 이용 조건과 팀 제공 동의를 확인해 주세요.",
                ));
            };
            if !is_archive_redistribution_authorized(&license, rights_val, req_att.painted) {
                return Err(ApiError::forbidden(
                    "모델의 이용 조건으로 이 컷을 팀에 제공할 수 없어요.",
                ));
            }
        }
        attachments_json.push(json!({
            "sha256": req_att.sha256,
            "byteSize": req_att.byte_size,
            "elementType": req_att.element_type,
            "assetId": req_att.asset_id,
        }));
        let att_desc = json!({
            "version": 1,
            "element": {
                "id": req_att.asset_id,
                "type": req_att.element_type,
                "x": 0, "y": 0, "rotation": 0,
                "width": req_att.width.unwrap_or(1),
                "height": req_att.height.unwrap_or(1),
            },
        });
        writes.push(PreparedVrmCutWrite {
            asset_id: req_att.asset_id.clone(),
            element_type: req_att.element_type,
            mime_type: admitted.mime_type,
            descriptor: att_desc,
            payload: admitted.payload,
            sha256: admitted.sha256,
            intrinsic_image: admitted.intrinsic_image,
        });
    }
    bundled_models.sort_by(|a, b| a.0.cmp(&b.0));
    let bundled_json: Vec<Value> = bundled_models
        .into_iter()
        .map(|(id, sha)| json!({ "id": id, "sha256": sha }))
        .collect();
    Ok(PreparedVrmCut {
        writes,
        seal: WorkVrmCutSeal {
            work_id: work_id.to_string(),
            anchor_id: anchor_id.to_string(),
            page_id: page_id.to_string(),
            scene_text: scene_text.to_string(),
            scene_sha256: scene_sha.to_string(),
            composite_sha256: composite.sha256,
            bundled_models: Value::Array(bundled_json),
            attachments: Value::Array(attachments_json),
            rights,
        },
    })
}
