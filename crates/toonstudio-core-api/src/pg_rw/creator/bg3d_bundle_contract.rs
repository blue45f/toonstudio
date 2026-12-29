#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 정본 계약 파서, JS 호환 정규 JSON 해싱, 상태 전이, 봉인 체인 검증기.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::{is_sha256_hex, is_sha256_prefixed, is_uuid_v4_or_v8};

pub const BG3D_BUNDLE_CONTRACT_V1: &str = "toonstudio.bg3d-sixpass-bundle.v1";
pub const BG3D_BUNDLE_CONTRACT_V2: &str = "toonstudio.bg3d-sixpass-bundle.v2";
pub const BG3D_BUNDLE_STATE_CONTRACT: &str = "toonstudio.bg3d-sixpass-bundles.v1";
pub const BG3D_BUNDLE_RECEIPT_CONTRACT: &str = "toonstudio.bg3d-sixpass-bundle-receipt.v1";
pub const BG3D_CAPABILITY_V1: &str = "bg3d-sixpass-bundle.v1";
pub const BG3D_CAPABILITY_V2: &str = "bg3d-sixpass-bundle.v2";

pub const PRIVATE_OBJECT_V1_CONTRACT: &str = "toonspectrum.supabase-object-storage.v1";
pub const PRIVATE_OBJECT_V2_CONTRACT: &str = "toonspectrum.private-object-storage.v2";
pub const PRIVATE_OBJECT_V2_ALIAS_CONTRACT: &str = "toonstudio.private-object-storage.v2";

pub const BG3D_ARTIFACT_ROLES: [&str; 7] = [
    "scene",
    "color",
    "tone",
    "shadow",
    "depth",
    "texture-line",
    "main-line",
];
pub const BG3D_PASS_ROLES: [&str; 6] = [
    "color",
    "tone",
    "shadow",
    "depth",
    "texture-line",
    "main-line",
];
pub const BG3D_PNG_MAX_BYTES: u64 = 64 * 1024 * 1024;
pub const BG3D_PNG_TOTAL_MAX_BYTES: u64 = 6 * BG3D_PNG_MAX_BYTES;
pub const BG3D_SCENE_MAX_BYTES: u64 = 320 * 1024;
pub const BG3D_MANIFEST_MAX_BYTES: usize = 8 * 1024;
pub const BG3D_STATE_MAX_BYTES: usize = 16 * 1024 * 1024;
pub const BG3D_MAX_PIXELS: u64 = 8_388_608;
pub const BG3D_MAX_AXIS: u64 = 8_192;
const MAX_SAFE_INT_U64: u64 = 9_007_199_254_740_991;
const MAX_SAFE_INT_F64: f64 = 9_007_199_254_740_991.0;

pub const BG3D_CHAIN_INVALID_CODE: &str = "studio_bg3d_bundle_chain_invalid";
pub const BG3D_CHAIN_TOO_LARGE_CODE: &str = "studio_bg3d_bundle_chain_too_large";
pub const BG3D_QUOTA_CODE: &str = "studio_bg3d_bundle_quota";
pub const BG3D_QUOTA_MSG: &str = "현재 저장·파일·일일 업로드 한도에서 6패스를 저장할 수 없어요. 품질이나 요금 한도를 자동 변경하지 않았어요.";

pub(crate) const BLEND_MODES: [&str; 27] = [
    "normal",
    "source-over",
    "source-in",
    "source-out",
    "source-atop",
    "destination-over",
    "destination-in",
    "destination-out",
    "destination-atop",
    "lighter",
    "copy",
    "xor",
    "multiply",
    "screen",
    "overlay",
    "darken",
    "lighten",
    "color-dodge",
    "color-burn",
    "hard-light",
    "soft-light",
    "difference",
    "exclusion",
    "hue",
    "saturation",
    "color",
    "luminosity",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bg3dExpectedArtifact {
    pub content_hash: String,
    pub byte_size: u64,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub active_shot_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bg3dWorkVrmCutRef {
    pub anchor_id: String,
    pub scene_sha256: String,
    pub composite_sha256: String,
}

#[derive(Debug, Clone)]
pub struct ParsedBg3dManifest {
    pub normalized: Value,
    pub version: u8,
    pub bundle_id: String,
    pub render_revision_id: String,
    pub parent_revision_id: Option<String>,
    pub line_pass_revision: u64,
    pub page_id: String,
    pub group_id: String,
    pub anchor_element_id: String,
    pub camera_hash: String,
    pub output_settings_hash: String,
    pub scene: Bg3dExpectedArtifact,
    pub layer_element_ids: [String; 6],
    pub layer_artifacts: [Bg3dExpectedArtifact; 6],
    pub work_vrm_cut: Option<Bg3dWorkVrmCutRef>,
    pub reserved_bytes: u64,
    pub largest_file_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bg3dObjectReference {
    pub contract_version: String,
    pub provider_id: Option<String>,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub byte_length: u64,
    pub content_type: String,
}

impl Bg3dObjectReference {
    pub fn to_internal_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("contractVersion".into(), json!(self.contract_version));
        if let Some(pid) = &self.provider_id {
            map.insert("providerId".into(), json!(pid));
        }
        map.insert("purpose".into(), json!(self.purpose));
        map.insert("digest".into(), json!(self.digest));
        map.insert("objectPath".into(), json!(self.object_path));
        map.insert("byteLength".into(), json!(self.byte_length));
        map.insert("contentType".into(), json!(self.content_type));
        Value::Object(map)
    }
}

pub fn is_controller_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    (1..=160).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'~' | b'-'))
}

pub fn is_manifest_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    (1..=128).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'-'))
}

pub fn is_bg3d_role(raw: &str) -> bool {
    BG3D_ARTIFACT_ROLES.contains(&raw)
}

pub fn is_vrm_cut_anchor(raw: &str) -> bool {
    raw.strip_prefix("vrmcut-").is_some_and(is_uuid_v4_or_v8)
}

pub fn is_scoped_identity(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    (1..=160).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|b| {
            b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

pub(crate) fn exact_keys(obj: &Map<String, Value>, allowed: &[&str]) -> bool {
    obj.len() == allowed.len() && allowed.iter().all(|k| obj.contains_key(*k))
}

fn write_canonical_json(value: &Value, out: &mut String, depth: usize) -> Result<(), &'static str> {
    if depth > 64 {
        return Err("6패스 JSON 중첩이 너무 깊어요.");
    }
    match value {
        Value::Null => {
            out.push_str("null");
            Ok(())
        }
        Value::Bool(b) => {
            out.push_str(if *b { "true" } else { "false" });
            Ok(())
        }
        Value::String(s) => {
            let encoded = serde_json::to_string(s).map_err(|_| "JSON 문자열 직렬화 실패")?;
            out.push_str(&encoded);
            Ok(())
        }
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                out.push_str(&i.to_string());
                return Ok(());
            }
            if let Some(u) = n.as_u64() {
                out.push_str(&u.to_string());
                return Ok(());
            }
            let Some(f) = n.as_f64().filter(|v| v.is_finite()) else {
                return Err("6패스 JSON에 유한하지 않은 숫자가 있어요.");
            };
            if f == 0.0 {
                out.push('0');
            } else if f.fract() == 0.0 && f.abs() <= MAX_SAFE_INT_F64 {
                out.push_str(&(f as i64).to_string());
            } else {
                let encoded = serde_json::to_string(n).map_err(|_| "JSON 숫자 직렬화 실패")?;
                out.push_str(&encoded);
            }
            Ok(())
        }
        Value::Array(arr) => {
            out.push('[');
            for (idx, item) in arr.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical_json(item, out, depth + 1)?;
            }
            out.push(']');
            Ok(())
        }
        Value::Object(map) => {
            let mut keys: Vec<&str> = map.keys().map(String::as_str).collect();
            keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
            out.push('{');
            for (idx, key) in keys.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                let encoded = serde_json::to_string(key).map_err(|_| "JSON 키 직렬화 실패")?;
                out.push_str(&encoded);
                out.push(':');
                if let Some(v) = map.get(*key) {
                    write_canonical_json(v, out, depth + 1)?;
                }
            }
            out.push('}');
            Ok(())
        }
    }
}

pub fn serialize_canonical_json(value: &Value) -> Result<String, &'static str> {
    let mut out = String::new();
    write_canonical_json(value, &mut out, 0)?;
    Ok(out)
}

pub fn hash_canonical_json(value: &Value) -> Result<String, &'static str> {
    let canonical = serialize_canonical_json(value)?;
    Ok(format!("sha256:{}", sha256_hex(canonical.as_bytes())))
}

pub fn hash_manifest_value(value: &Value) -> Result<String, &'static str> {
    let parsed = parse_bundle_manifest(value)?;
    hash_canonical_json(&parsed.normalized)
}

pub(crate) fn parse_safe_uint(val: Option<&Value>, min: u64, max: u64) -> Result<u64, &'static str> {
    let Some(v) = val else {
        return Err("필수 정수가 없어요.");
    };
    let n = if let Some(u) = v.as_u64() {
        u
    } else if let Some(f) = v.as_f64() {
        if !f.is_finite() || f < 0.0 || f.fract() != 0.0 || f > MAX_SAFE_INT_F64 {
            return Err("정수 값이 올바르지 않아요.");
        }
        f as u64
    } else {
        return Err("정수 값이 올바르지 않아요.");
    };
    if n < min || n > max {
        return Err("정수 값이 허용 범위를 벗어났어요.");
    }
    Ok(n)
}

fn parse_png_artifact(val: &Value) -> Result<(Value, Bg3dExpectedArtifact), &'static str> {
    let obj = val.as_object().ok_or("PNG artifact는 객체여야 해요.")?;
    if !exact_keys(obj, &["contentHash", "byteSize", "mimeType", "width", "height"]) {
        return Err("PNG artifact 필드가 올바르지 않아요.");
    }
    let content_hash = obj
        .get("contentHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("PNG contentHash가 올바르지 않아요.")?;
    let byte_size = parse_safe_uint(obj.get("byteSize"), 1, BG3D_PNG_MAX_BYTES)?;
    if obj.get("mimeType").and_then(Value::as_str) != Some("image/png") {
        return Err("PNG mimeType이 올바르지 않아요.");
    }
    let width = parse_safe_uint(obj.get("width"), 1, BG3D_MAX_AXIS)?;
    let height = parse_safe_uint(obj.get("height"), 1, BG3D_MAX_AXIS)?;
    if width.saturating_mul(height) > BG3D_MAX_PIXELS {
        return Err("6패스 PNG 픽셀 예산을 초과했어요.");
    }
    let normalized = json!({
        "contentHash": content_hash,
        "byteSize": byte_size,
        "mimeType": "image/png",
        "width": width,
        "height": height,
    });
    Ok((
        normalized,
        Bg3dExpectedArtifact {
            content_hash: content_hash.to_string(),
            byte_size,
            mime_type: "image/png".to_string(),
            width: Some(width as u32),
            height: Some(height as u32),
            active_shot_id: None,
        },
    ))
}

fn parse_scene_artifact(val: &Value) -> Result<(Value, Bg3dExpectedArtifact), &'static str> {
    let obj = val.as_object().ok_or("scene artifact는 객체여야 해요.")?;
    if !exact_keys(
        obj,
        &["documentVersion", "contentHash", "byteSize", "mimeType", "activeShotId"],
    ) {
        return Err("scene artifact 필드가 올바르지 않아요.");
    }
    if parse_safe_uint(obj.get("documentVersion"), 4, 4)? != 4 {
        return Err("scene documentVersion이 4가 아니에요.");
    }
    let content_hash = obj
        .get("contentHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("scene contentHash가 올바르지 않아요.")?;
    let byte_size = parse_safe_uint(obj.get("byteSize"), 1, BG3D_SCENE_MAX_BYTES)?;
    if obj.get("mimeType").and_then(Value::as_str) != Some("application/json") {
        return Err("scene mimeType이 올바르지 않아요.");
    }
    let active_shot_id = match obj.get("activeShotId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_manifest_id(s) => Some(s.clone()),
        _ => return Err("scene activeShotId가 올바르지 않아요."),
    };
    let normalized = json!({
        "documentVersion": 4,
        "contentHash": content_hash,
        "byteSize": byte_size,
        "mimeType": "application/json",
        "activeShotId": active_shot_id,
    });
    Ok((
        normalized,
        Bg3dExpectedArtifact {
            content_hash: content_hash.to_string(),
            byte_size,
            mime_type: "application/json".to_string(),
            width: None,
            height: None,
            active_shot_id,
        },
    ))
}

pub fn parse_bundle_manifest(value: &Value) -> Result<ParsedBg3dManifest, &'static str> {
    let obj = value.as_object().ok_or("manifest는 객체여야 해요.")?;
    let version = match parse_safe_uint(obj.get("version"), 1, 2)? {
        1 => 1u8,
        2 => 2u8,
        _ => return Err("지원하지 않는 manifest 버전이에요."),
    };
    let has_line_rev = obj.contains_key("linePassRevision");
    let expected_key_count = if version == 1 { 16 } else { 17 } + usize::from(has_line_rev);
    if obj.len() != expected_key_count {
        return Err("manifest에 누락되거나 허용되지 않은 필드가 있어요.");
    }
    let contract = obj.get("contract").and_then(Value::as_str).unwrap_or("");
    let min_reader = obj
        .get("minimumReaderCapability")
        .and_then(Value::as_str)
        .unwrap_or("");
    let expected_contract = if version == 1 {
        BG3D_BUNDLE_CONTRACT_V1
    } else {
        BG3D_BUNDLE_CONTRACT_V2
    };
    let expected_reader = if version == 1 {
        BG3D_CAPABILITY_V1
    } else {
        BG3D_CAPABILITY_V2
    };
    if contract != expected_contract || min_reader != expected_reader {
        return Err("manifest contract 또는 reader capability가 올바르지 않아요.");
    }
    if parse_safe_uint(obj.get("minimumProjectVersion"), 5, 5)? != 5 {
        return Err("minimumProjectVersion은 5여야 해요.");
    }
    let req_id = |k: &str| -> Result<String, &'static str> {
        obj.get(k)
            .and_then(Value::as_str)
            .filter(|s| is_manifest_id(s))
            .map(str::to_string)
            .ok_or("manifest 식별자가 올바르지 않아요.")
    };
    let bundle_id = req_id("bundleId")?;
    let render_revision_id = req_id("renderRevisionId")?;
    let parent_revision_id = match obj.get("parentRevisionId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_manifest_id(s) => Some(s.clone()),
        _ => return Err("parentRevisionId가 올바르지 않아요."),
    };
    if parent_revision_id.as_deref() == Some(render_revision_id.as_str()) {
        return Err("6패스 revision은 자신을 부모로 가질 수 없어요.");
    }
    let line_pass_revision = if has_line_rev {
        parse_safe_uint(obj.get("linePassRevision"), 1, MAX_SAFE_INT_U64)?
    } else {
        1
    };
    let page_id = req_id("pageId")?;
    let group_id = req_id("groupId")?;
    let anchor_element_id = req_id("anchorElementId")?;
    let width = parse_safe_uint(obj.get("width"), 1, BG3D_MAX_AXIS)?;
    let height = parse_safe_uint(obj.get("height"), 1, BG3D_MAX_AXIS)?;
    if width.saturating_mul(height) > BG3D_MAX_PIXELS {
        return Err("6패스 해상도가 픽셀 예산을 초과했어요.");
    }
    let camera_hash = obj
        .get("cameraHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("cameraHash가 올바르지 않아요.")?
        .to_string();
    let output_settings_hash = obj
        .get("outputSettingsHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("outputSettingsHash가 올바르지 않아요.")?
        .to_string();
    let (scene_val, scene) = parse_scene_artifact(obj.get("scene").ok_or("scene이 없어요.")?)?;
    let raw_layers = obj
        .get("layers")
        .and_then(Value::as_array)
        .filter(|arr| arr.len() == 6)
        .ok_or("layers는 정확히 6개여야 해요.")?;

    let mut norm_layers = Vec::with_capacity(6);
    let mut layer_element_ids: Vec<String> = Vec::with_capacity(6);
    let mut layer_artifacts: Vec<Bg3dExpectedArtifact> = Vec::with_capacity(6);
    let mut seen_el_ids = BTreeSet::new();
    let mut png_total_bytes: u64 = 0;
    let mut largest_file_bytes = scene.byte_size;

    for (idx, layer_val) in raw_layers.iter().enumerate() {
        let lobj = layer_val.as_object().ok_or("layer는 객체여야 해요.")?;
        if !exact_keys(
            lobj,
            &["role", "elementId", "artifact", "blendMode", "opacity", "visible"],
        ) {
            return Err("layer 필드가 올바르지 않아요.");
        }
        let expected_role = BG3D_PASS_ROLES[idx];
        if lobj.get("role").and_then(Value::as_str) != Some(expected_role) {
            return Err("layer 역할 순서가 올바르지 않아요.");
        }
        let element_id = lobj
            .get("elementId")
            .and_then(Value::as_str)
            .filter(|s| is_manifest_id(s))
            .ok_or("layer elementId가 올바르지 않아요.")?
            .to_string();
        if !seen_el_ids.insert(element_id.clone()) {
            return Err("6패스 요소 ID가 중복됐어요.");
        }
        let blend_mode = lobj
            .get("blendMode")
            .and_then(Value::as_str)
            .filter(|m| BLEND_MODES.contains(m))
            .ok_or("layer blendMode가 올바르지 않아요.")?;
        let opacity = lobj
            .get("opacity")
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
            .ok_or("layer opacity가 올바르지 않아요.")?;
        let visible = lobj
            .get("visible")
            .and_then(Value::as_bool)
            .ok_or("layer visible이 불리언이 아니에요.")?;
        let (art_val, art) = parse_png_artifact(lobj.get("artifact").ok_or("artifact가 없어요.")?)?;
        if art.width != Some(width as u32) || art.height != Some(height as u32) {
            return Err("6패스 해상도가 일치하지 않아요.");
        }
        png_total_bytes = png_total_bytes.saturating_add(art.byte_size);
        largest_file_bytes = largest_file_bytes.max(art.byte_size);
        layer_element_ids.push(element_id.clone());
        layer_artifacts.push(art);
        let opacity_val = lobj.get("opacity").cloned().unwrap_or_else(|| json!(opacity));
        norm_layers.push(json!({
            "role": expected_role,
            "elementId": element_id,
            "artifact": art_val,
            "blendMode": blend_mode,
            "opacity": opacity_val,
            "visible": visible,
        }));
    }
    if !seen_el_ids.contains(&anchor_element_id) {
        return Err("6패스 앵커 요소 ID가 레이어에 없어요.");
    }
    if png_total_bytes > BG3D_PNG_TOTAL_MAX_BYTES {
        return Err("6패스 PNG 합계 바이트 예산을 초과했어요.");
    }

    let work_vrm_cut = if version == 2 {
        let cut_obj = obj
            .get("workVrmCut")
            .and_then(Value::as_object)
            .ok_or("v2 manifest에는 workVrmCut이 필요해요.")?;
        if !exact_keys(cut_obj, &["anchorId", "sceneSha256", "compositeSha256"]) {
            return Err("workVrmCut 필드가 올바르지 않아요.");
        }
        let anchor_id = cut_obj
            .get("anchorId")
            .and_then(Value::as_str)
            .filter(|s| is_vrm_cut_anchor(s))
            .ok_or("workVrmCut anchorId가 올바르지 않아요.")?;
        let scene_sha256 = cut_obj
            .get("sceneSha256")
            .and_then(Value::as_str)
            .filter(|s| is_sha256_hex(s))
            .ok_or("workVrmCut sceneSha256이 올바르지 않아요.")?;
        let composite_sha256 = cut_obj
            .get("compositeSha256")
            .and_then(Value::as_str)
            .filter(|s| is_sha256_hex(s))
            .ok_or("workVrmCut compositeSha256이 올바르지 않아요.")?;
        Some(Bg3dWorkVrmCutRef {
            anchor_id: anchor_id.to_string(),
            scene_sha256: scene_sha256.to_string(),
            composite_sha256: composite_sha256.to_string(),
        })
    } else {
        None
    };

    let mut norm_map = Map::new();
    norm_map.insert("contract".into(), json!(expected_contract));
    norm_map.insert("version".into(), json!(version));
    norm_map.insert("minimumReaderCapability".into(), json!(expected_reader));
    norm_map.insert("minimumProjectVersion".into(), json!(5));
    norm_map.insert("bundleId".into(), json!(bundle_id));
    norm_map.insert("renderRevisionId".into(), json!(render_revision_id));
    norm_map.insert("parentRevisionId".into(), json!(parent_revision_id));
    norm_map.insert("linePassRevision".into(), json!(line_pass_revision));
    norm_map.insert("pageId".into(), json!(page_id));
    norm_map.insert("groupId".into(), json!(group_id));
    norm_map.insert("anchorElementId".into(), json!(anchor_element_id));
    norm_map.insert("width".into(), json!(width));
    norm_map.insert("height".into(), json!(height));
    norm_map.insert("cameraHash".into(), json!(camera_hash));
    norm_map.insert("outputSettingsHash".into(), json!(output_settings_hash));
    norm_map.insert("scene".into(), scene_val);
    norm_map.insert("layers".into(), Value::Array(norm_layers));
    if let Some(ref cut) = work_vrm_cut {
        norm_map.insert(
            "workVrmCut".into(),
            json!({
                "anchorId": cut.anchor_id,
                "sceneSha256": cut.scene_sha256,
                "compositeSha256": cut.composite_sha256,
            }),
        );
    }
    let normalized = Value::Object(norm_map);
    if serialize_canonical_json(&normalized)?.len() > BG3D_MANIFEST_MAX_BYTES {
        return Err("6패스 JSON 바이트 예산을 초과했어요.");
    }
    let [e0, e1, e2, e3, e4, e5]: [String; 6] = layer_element_ids
        .try_into()
        .map_err(|_| "layers 길이가 6이 아니에요.")?;
    let [a0, a1, a2, a3, a4, a5]: [Bg3dExpectedArtifact; 6] = layer_artifacts
        .try_into()
        .map_err(|_| "layers 길이가 6이 아니에요.")?;

    Ok(ParsedBg3dManifest {
        normalized,
        version,
        bundle_id,
        render_revision_id,
        parent_revision_id,
        line_pass_revision,
        page_id,
        group_id,
        anchor_element_id,
        camera_hash,
        output_settings_hash,
        reserved_bytes: scene.byte_size.saturating_add(png_total_bytes),
        largest_file_bytes,
        scene,
        layer_element_ids: [e0, e1, e2, e3, e4, e5],
        layer_artifacts: [a0, a1, a2, a3, a4, a5],
        work_vrm_cut,
    })
}

pub fn expected_artifact<'a>(
    manifest: &'a ParsedBg3dManifest,
    role: &str,
) -> Option<&'a Bg3dExpectedArtifact> {
    if role == "scene" {
        return Some(&manifest.scene);
    }
    let idx = BG3D_PASS_ROLES.iter().position(|r| *r == role)?;
    Some(&manifest.layer_artifacts[idx])
}

pub fn parse_object_reference(value: &Value) -> Result<Bg3dObjectReference, &'static str> {
    let obj = value.as_object().ok_or("objectReference는 객체여야 해요.")?;
    let cv = obj
        .get("contractVersion")
        .and_then(Value::as_str)
        .ok_or("contractVersion이 없어요.")?;
    let is_v2 = matches!(cv, PRIVATE_OBJECT_V2_CONTRACT | PRIVATE_OBJECT_V2_ALIAS_CONTRACT);
    let is_v1 = cv == PRIVATE_OBJECT_V1_CONTRACT;
    if !is_v1 && !is_v2 {
        return Err("지원하지 않는 objectReference contractVersion이에요.");
    }
    let expected_keys: &[&str] = if is_v2 {
        &[
            "contractVersion",
            "providerId",
            "purpose",
            "digest",
            "objectPath",
            "byteLength",
            "contentType",
        ]
    } else {
        &[
            "contractVersion",
            "purpose",
            "digest",
            "objectPath",
            "byteLength",
            "contentType",
        ]
    };
    if !exact_keys(obj, expected_keys) {
        return Err("objectReference 필드가 올바르지 않아요.");
    }
    let provider_id = if is_v2 {
        let pid = obj
            .get("providerId")
            .and_then(Value::as_str)
            .filter(|s| matches!(*s, "supabase" | "cloudflare-r2" | "backblaze-b2"))
            .ok_or("objectReference providerId가 올바르지 않아요.")?;
        Some(pid.to_string())
    } else {
        None
    };
    let purpose = obj
        .get("purpose")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "source" | "derived" | "export"))
        .ok_or("objectReference purpose가 올바르지 않아요.")?;
    let digest = obj
        .get("digest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or("objectReference digest가 올바르지 않아요.")?;
    let raw_hex = &digest["sha256:".len()..];
    let object_path = obj
        .get("objectPath")
        .and_then(Value::as_str)
        .ok_or("objectReference objectPath가 올바르지 않아요.")?;
    if object_path != format!("sha256/{}/{raw_hex}", &raw_hex[..2]) {
        return Err("objectReference objectPath가 올바르지 않아요.");
    }
    let byte_length = parse_safe_uint(obj.get("byteLength"), 1, MAX_SAFE_INT_U64)?;
    let content_type = obj
        .get("contentType")
        .and_then(Value::as_str)
        .filter(|s| (3..=160).contains(&s.len()))
        .ok_or("objectReference contentType이 올바르지 않아요.")?;
    Ok(Bg3dObjectReference {
        contract_version: cv.to_string(),
        provider_id,
        purpose: purpose.to_string(),
        digest: digest.to_string(),
        object_path: object_path.to_string(),
        byte_length,
        content_type: content_type.to_string(),
    })
}

pub fn object_matches_expected(
    manifest: &ParsedBg3dManifest,
    role: &str,
    obj: &Bg3dObjectReference,
) -> bool {
    let Some(art) = expected_artifact(manifest, role) else {
        return false;
    };
    let Some(raw_hex) = art.content_hash.strip_prefix("sha256:") else {
        return false;
    };
    obj.purpose == "source"
        && obj.digest == art.content_hash
        && obj.byte_length == art.byte_size
        && obj.content_type == art.mime_type
        && obj.object_path == format!("sha256/{}/{raw_hex}", &raw_hex[..2])
}
