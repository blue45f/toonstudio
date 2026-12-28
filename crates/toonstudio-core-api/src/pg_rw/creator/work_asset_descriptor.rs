#![forbid(unsafe_code)]
//! `studio-work-asset` 요소 설명(`descriptor`) 및 레이어 분리 배치 메타데이터 검증기.

use serde_json::Value;

use crate::pg_rw::creator::bg3d_bundle_contract::{exact_keys, serialize_canonical_json};
use crate::pg_rw::creator::work_asset_contract::{
    is_exact_asset_id, is_valid_element_type, LayerLiftBatchMetadata, LayerLiftEntry,
    WORK_ASSET_CONTRACT_VERSION, WORK_ASSET_LAYER_LIFT_BATCH_VERSION, WORK_ASSET_MAX_BYTES_IMAGE,
    WORK_ASSET_MAX_DESCRIPTOR_BYTES, WORK_ASSET_MAX_IMAGE_AXIS, WORK_ASSET_MAX_IMAGE_PIXELS,
};
use crate::pg_rw::creator::{is_sha256_hex, is_uuid_v1_to_v8};

const BOOLEAN_EDIT_KEYS: [&str; 14] = [
    "hidden",
    "locked",
    "noClip",
    "lockAspect",
    "clipBelow",
    "alphaLocked",
    "flipped",
    "flippedY",
    "filterPageComposite",
    "grayscale",
    "sepia",
    "screentone",
    "lineart",
    "invert",
];

const SCALAR_FILTER_RANGES: [(&str, f64, f64); 12] = [
    ("blur", 0.0, 30.0),
    ("brightness", -0.8, 0.8),
    ("contrast", -80.0, 80.0),
    ("chromatic", 0.0, 12.0),
    ("posterize", 0.0, 8.0),
    ("noise", 0.0, 100.0),
    ("saturation", -1.0, 1.0),
    ("hue", -180.0, 180.0),
    ("temperature", -100.0, 100.0),
    ("sharpen", 0.0, 1.0),
    ("pixelate", 0.0, 40.0),
    ("inkThreshold", 0.0, 1.0),
];

const STRUCTURED_EDIT_KEYS: [&str; 22] = [
    "bundleSourceCredit",
    "blurFx",
    "lensBlur",
    "fieldIrisBlur",
    "tiltShiftBlur",
    "selectiveGaussianBlur",
    "tileableBlur",
    "differenceOfGaussians",
    "dustScratches",
    "colorToAlpha",
    "borderEffect",
    "curve",
    "curveCh",
    "edgeAwareDenoise",
    "jpegArtifactReduction",
    "lineCleanup",
    "screentoneRemoval",
    "smartFilters",
    "adjustmentLayer",
    "normalLighting",
    "normalLightingAttachment",
    "autoColorLayerPair",
];

fn finite_in_range(val: &Value, min: f64, max: f64) -> Option<f64> {
    let n = val.as_f64()?;
    if n.is_finite() && n >= min && n <= max {
        Some(n)
    } else {
        None
    }
}

fn is_valid_hex_or_rgba_color(raw: &str) -> bool {
    if let Some(hex) = raw.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    let lower = raw.to_ascii_lowercase();
    let inner = lower
        .strip_prefix("rgba(")
        .or_else(|| lower.strip_prefix("rgb("))
        .and_then(|s| s.strip_suffix(')'));
    let Some(inner) = inner else {
        return false;
    };
    let parts: Vec<&str> = inner.split(',').map(str::trim).collect();
    if !matches!(parts.len(), 3 | 4) {
        return false;
    }
    let rgb_ok = parts[..3].iter().all(|p| {
        !p.is_empty()
            && p.len() <= 3
            && p.bytes().all(|b| b.is_ascii_digit())
            && p.parse::<u16>().is_ok_and(|n| n <= 255)
    });
    if !rgb_ok {
        return false;
    }
    if let Some(alpha) = parts.get(3) {
        if let Ok(a) = alpha.parse::<f64>() {
            return a.is_finite() && (0.0..=1.0).contains(&a);
        }
        return false;
    }
    true
}

fn validate_curve_points(val: &Value) -> bool {
    let Some(arr) = val.as_array() else {
        return false;
    };
    if !(2..=16).contains(&arr.len()) {
        return false;
    }
    let mut prev_x: Option<i64> = None;
    for (idx, pt) in arr.iter().enumerate() {
        let Some(obj) = pt.as_object() else {
            return false;
        };
        if !exact_keys(obj, &["x", "y"]) {
            return false;
        }
        let (Some(x), Some(y)) = (
            obj.get("x").and_then(Value::as_i64),
            obj.get("y").and_then(Value::as_i64),
        ) else {
            return false;
        };
        if !(0..=255).contains(&x) || !(0..=255).contains(&y) {
            return false;
        }
        if idx == 0 && x != 0 {
            return false;
        }
        if idx + 1 == arr.len() && x != 255 {
            return false;
        }
        if prev_x.is_some_and(|px| x <= px) {
            return false;
        }
        prev_x = Some(x);
    }
    true
}

fn validate_bounded_plain_json(val: &Value, depth: usize, nodes: &mut usize) -> bool {
    *nodes += 1;
    if depth > 16 || *nodes > 512 {
        return false;
    }
    match val {
        Value::Null | Value::Bool(_) => true,
        Value::Number(n) => n.as_f64().is_some_and(f64::is_finite),
        Value::String(s) => s.len() <= 512 && !s.contains('\0'),
        Value::Array(arr) => {
            arr.len() <= 64
                && arr
                    .iter()
                    .all(|v| validate_bounded_plain_json(v, depth + 1, nodes))
        }
        Value::Object(map) => {
            map.len() <= 64
                && map.iter().all(|(k, v)| {
                    !matches!(k.as_str(), "__proto__" | "prototype" | "constructor")
                        && validate_bounded_plain_json(v, depth + 1, nodes)
                })
        }
    }
}

fn validate_structured_edit(key: &str, val: &Value) -> bool {
    match key {
        "blurFx" => val.as_object().is_some_and(|o| {
            exact_keys(o, &["type", "strength", "radius", "angle"])
                && o.get("type")
                    .and_then(Value::as_str)
                    .is_some_and(|t| matches!(t, "gaussian" | "motion" | "spin" | "zoom"))
                && o.get("strength")
                    .is_some_and(|v| finite_in_range(v, 0.0, 100.0).is_some())
                && o.get("radius")
                    .is_some_and(|v| finite_in_range(v, 1.0, 40.0).is_some())
                && o.get("angle")
                    .is_some_and(|v| finite_in_range(v, 0.0, 360.0).is_some())
        }),
        "colorToAlpha" => val.as_object().is_some_and(|o| {
            exact_keys(o, &["keyColor", "strength"])
                && o.get("keyColor").and_then(Value::as_str).is_some_and(|s| {
                    s.len() == 7
                        && s.starts_with('#')
                        && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                })
                && o.get("strength")
                    .is_some_and(|v| finite_in_range(v, 0.0, 100.0).is_some())
        }),
        "borderEffect" => val.as_object().is_some_and(|o| {
            o.keys().all(|k| {
                matches!(
                    k.as_str(),
                    "enabled"
                        | "thickness"
                        | "color"
                        | "type"
                        | "antiAliased"
                        | "respectTransparency"
                )
            }) && o.get("enabled").is_some_and(Value::is_boolean)
                && o.get("thickness")
                    .and_then(|v| finite_in_range(v, 0.0, 32.0))
                    .is_some_and(|t| t == 0.0 || t >= 1.0)
                && o.get("color")
                    .and_then(Value::as_str)
                    .is_some_and(|c| (1..=48).contains(&c.len()) && is_valid_hex_or_rgba_color(c))
                && o.get("type")
                    .and_then(Value::as_str)
                    .is_some_and(|t| matches!(t, "outer" | "inner" | "center"))
                && o.get("antiAliased").is_none_or(Value::is_boolean)
                && o.get("respectTransparency").is_none_or(Value::is_boolean)
        }),
        "curve" => validate_curve_points(val),
        "curveCh" => val.as_object().is_some_and(|o| {
            o.iter()
                .all(|(k, v)| matches!(k.as_str(), "r" | "g" | "b") && validate_curve_points(v))
        }),
        "lensBlur" => val.as_object().is_some_and(|o| {
            exact_keys(
                o,
                &[
                    "radius",
                    "sampleCount",
                    "apertureBlades",
                    "apertureRotationRadians",
                ],
            ) && o
                .get("radius")
                .is_some_and(|v| finite_in_range(v, 0.25, 18.0).is_some())
                && o.get("sampleCount")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (5..=64).contains(&n))
                && o.get("apertureBlades")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (3..=12).contains(&n))
                && o.get("apertureRotationRadians").is_some_and(|v| {
                    finite_in_range(v, -std::f64::consts::PI, std::f64::consts::PI).is_some()
                })
        }),
        "fieldIrisBlur" => val.as_object().is_some_and(|o| {
            exact_keys(
                o,
                &[
                    "focusCenterX",
                    "focusCenterY",
                    "focusRadius",
                    "feather",
                    "maximumBlurRadius",
                    "sampleCount",
                    "apertureBlades",
                ],
            ) && o
                .get("focusCenterX")
                .is_some_and(|v| finite_in_range(v, 0.0, 1.0).is_some())
                && o.get("focusCenterY")
                    .is_some_and(|v| finite_in_range(v, 0.0, 1.0).is_some())
                && o.get("focusRadius")
                    .is_some_and(|v| finite_in_range(v, 0.0, std::f64::consts::SQRT_2).is_some())
                && o.get("feather")
                    .is_some_and(|v| finite_in_range(v, 0.001, std::f64::consts::SQRT_2).is_some())
                && o.get("maximumBlurRadius")
                    .is_some_and(|v| finite_in_range(v, 0.25, 18.0).is_some())
                && o.get("sampleCount")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (5..=64).contains(&n))
                && o.get("apertureBlades")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (3..=12).contains(&n))
        }),
        "tiltShiftBlur" => val.as_object().is_some_and(|o| {
            exact_keys(
                o,
                &[
                    "axisRadians",
                    "focusWidth",
                    "feather",
                    "maximumBlurRadius",
                    "sampleCount",
                ],
            ) && o.get("axisRadians").is_some_and(|v| {
                finite_in_range(v, -std::f64::consts::PI, std::f64::consts::PI).is_some()
            }) && o.get("focusWidth").is_some_and(|v| {
                finite_in_range(v, 0.0, std::f64::consts::SQRT_2 * 2.0).is_some()
            }) && o
                .get("feather")
                .is_some_and(|v| finite_in_range(v, 0.001, std::f64::consts::SQRT_2).is_some())
                && o.get("maximumBlurRadius")
                    .is_some_and(|v| finite_in_range(v, 0.25, 18.0).is_some())
                && o.get("sampleCount")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (5..=64).contains(&n))
        }),
        "selectiveGaussianBlur" => val.as_object().is_some_and(|o| {
            exact_keys(
                o,
                &["radius", "spatialSigma", "edgeThreshold", "edgeSoftness"],
            ) && o
                .get("radius")
                .and_then(Value::as_i64)
                .is_some_and(|n| (1..=10).contains(&n))
                && o.get("spatialSigma")
                    .is_some_and(|v| finite_in_range(v, 0.1, 20.0).is_some())
                && o.get("edgeThreshold")
                    .is_some_and(|v| finite_in_range(v, 0.0, 255.0).is_some())
                && o.get("edgeSoftness")
                    .is_some_and(|v| finite_in_range(v, 0.0, 2.0).is_some())
        }),
        "tileableBlur" => val.as_object().is_some_and(|o| {
            exact_keys(o, &["radius", "sigma", "strength"])
                && o.get("radius")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (1..=20).contains(&n))
                && o.get("sigma")
                    .is_some_and(|v| finite_in_range(v, 0.1, 20.0).is_some())
                && o.get("strength")
                    .is_some_and(|v| finite_in_range(v, 0.0, 1.0).is_some())
        }),
        "differenceOfGaussians" => val.as_object().is_some_and(|o| {
            if !exact_keys(o, &["smallSigma", "largeSigma", "threshold", "strength"]) {
                return false;
            }
            let (Some(s), Some(l)) = (
                o.get("smallSigma")
                    .and_then(|v| finite_in_range(v, 0.25, 6.0)),
                o.get("largeSigma")
                    .and_then(|v| finite_in_range(v, 0.35, 12.0)),
            ) else {
                return false;
            };
            l >= s + 0.1
                && o.get("threshold")
                    .is_some_and(|v| finite_in_range(v, 0.0, 64.0).is_some())
                && o.get("strength")
                    .is_some_and(|v| finite_in_range(v, 0.0, 32.0).is_some())
        }),
        "dustScratches" => val.as_object().is_some_and(|o| {
            exact_keys(o, &["radius", "threshold", "strength"])
                && o.get("radius")
                    .and_then(Value::as_i64)
                    .is_some_and(|n| (1..=5).contains(&n))
                && o.get("threshold")
                    .is_some_and(|v| finite_in_range(v, 0.0, 255.0).is_some())
                && o.get("strength")
                    .is_some_and(|v| finite_in_range(v, 0.0, 1.0).is_some())
        }),
        _ => {
            let mut nodes = 0usize;
            val.is_object() && validate_bounded_plain_json(val, 0, &mut nodes)
        }
    }
}

pub fn parse_work_asset_descriptor(
    value: &Value,
    expected_asset_id: &str,
    expected_type: &str,
) -> Result<Value, &'static str> {
    let root = value.as_object().ok_or("소재 요소 설명은 객체여야 해요.")?;
    if !exact_keys(root, &["version", "element"]) {
        return Err("소재 요소 설명 필드가 올바르지 않아요.");
    }
    if root.get("version").and_then(Value::as_u64) != Some(u64::from(WORK_ASSET_CONTRACT_VERSION)) {
        return Err("소재 요소 설명 버전이 올바르지 않아요.");
    }
    let elem = root
        .get("element")
        .and_then(Value::as_object)
        .ok_or("소재 element 설명이 객체여야 해요.")?;
    let id = elem
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_exact_asset_id(s))
        .ok_or("소재 식별자 형식이 올바르지 않아요.")?;
    let elem_type = elem
        .get("type")
        .and_then(Value::as_str)
        .filter(|s| is_valid_element_type(s))
        .ok_or("소재 타입이 올바르지 않아요.")?;
    if id != expected_asset_id || elem_type != expected_type {
        return Err("소재 식별자와 요소 설명이 일치하지 않아요.");
    }
    if elem
        .get("x")
        .is_none_or(|v| finite_in_range(v, -10_000_000.0, 10_000_000.0).is_none())
        || elem
            .get("y")
            .is_none_or(|v| finite_in_range(v, -10_000_000.0, 10_000_000.0).is_none())
        || elem
            .get("width")
            .and_then(|v| finite_in_range(v, 0.0, 10_000_000.0))
            .is_none_or(|w| w <= 0.0)
        || elem
            .get("height")
            .and_then(|v| finite_in_range(v, 0.0, 10_000_000.0))
            .is_none_or(|h| h <= 0.0)
        || elem
            .get("rotation")
            .is_none_or(|v| finite_in_range(v, -360_000.0, 360_000.0).is_none())
    {
        return Err("소재 위치·크기·회전 값이 올바르지 않아요.");
    }
    for (k, v) in elem {
        match k.as_str() {
            "id" | "type" | "x" | "y" | "width" | "height" | "rotation" => {}
            "name" => {
                if !v
                    .as_str()
                    .is_some_and(|s| (1..=200).contains(&s.chars().count()))
                {
                    return Err("소재 이름이 올바르지 않아요.");
                }
            }
            "opacity" => {
                if finite_in_range(v, 0.0, 1.0).is_none() {
                    return Err("소재 불투명도가 올바르지 않아요.");
                }
            }
            "frameClipId" => {
                if !v.as_str().is_some_and(is_exact_asset_id) {
                    return Err("frameClipId 형식이 올바르지 않아요.");
                }
            }
            key if BOOLEAN_EDIT_KEYS.contains(&key) => {
                if !v.is_boolean() {
                    return Err("소재 불리언 옵션 형식이 올바르지 않아요.");
                }
            }
            key if STRUCTURED_EDIT_KEYS.contains(&key) => {
                if elem_type != "image" {
                    return Err("구조화된 필터는 이미지 소재에만 사용할 수 있어요.");
                }
                if !validate_structured_edit(key, v) {
                    return Err("소재 구조화 필터 형식이 올바르지 않아요.");
                }
            }
            key => {
                let Some((_, min, max)) = SCALAR_FILTER_RANGES.iter().find(|(rk, _, _)| *rk == key)
                else {
                    return Err("소재 요소 설명에 허용되지 않은 필드가 있어요.");
                };
                if finite_in_range(v, *min, *max).is_none() {
                    return Err("소재 필터 수치가 허용 범위를 벗어났어요.");
                }
            }
        }
    }
    let canonical = serialize_canonical_json(value)?;
    if canonical.len() > WORK_ASSET_MAX_DESCRIPTOR_BYTES {
        return Err("소재 요소 설명이 안전 한도를 넘었어요.");
    }
    Ok(value.clone())
}

pub fn parse_descriptor_json(
    raw: &str,
    expected_asset_id: &str,
    expected_type: &str,
) -> Result<Value, &'static str> {
    if raw.len() < 2 || raw.len() > 4_096 {
        return Err("소재 요소 설명 크기가 올바르지 않아요.");
    }
    let val: Value =
        serde_json::from_str(raw).map_err(|_| "소재 요소 설명이 올바른 JSON이 아니에요.")?;
    parse_work_asset_descriptor(&val, expected_asset_id, expected_type)
}

fn parse_layer_lift_entry(
    val: &Value,
    expected_role: &'static str,
) -> Result<LayerLiftEntry, &'static str> {
    let obj = val
        .as_object()
        .ok_or("레이어 분리 소재 metadata 형식이 올바르지 않아요.")?;
    if !exact_keys(
        obj,
        &[
            "role",
            "assetId",
            "descriptor",
            "expectedSha256",
            "byteSize",
            "width",
            "height",
        ],
    ) {
        return Err("레이어 분리 소재 metadata 형식이 올바르지 않아요.");
    }
    if obj.get("role").and_then(Value::as_str) != Some(expected_role) {
        return Err("레이어 분리 소재 role이 올바르지 않아요.");
    }
    let asset_id = obj
        .get("assetId")
        .and_then(Value::as_str)
        .filter(|s| is_exact_asset_id(s))
        .ok_or("레이어 분리 소재 ID가 올바르지 않아요.")?;
    let desc_raw = obj
        .get("descriptor")
        .ok_or("레이어 분리 소재 설명이 없어요.")?;
    let descriptor = parse_work_asset_descriptor(desc_raw, asset_id, "image")?;
    let expected_sha256 = obj
        .get("expectedSha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or("레이어 분리 소재 expectedSha256이 올바르지 않아요.")?;
    let byte_size = obj
        .get("byteSize")
        .and_then(Value::as_u64)
        .and_then(|n| usize::try_from(n).ok())
        .filter(|&n| (1..=WORK_ASSET_MAX_BYTES_IMAGE).contains(&n))
        .ok_or("레이어 분리 소재 크기가 올바르지 않아요.")?;
    let width = obj
        .get("width")
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
        .filter(|&n| (1..=WORK_ASSET_MAX_IMAGE_AXIS).contains(&n))
        .ok_or("레이어 분리 이미지 너비가 올바르지 않아요.")?;
    let height = obj
        .get("height")
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
        .filter(|&n| (1..=WORK_ASSET_MAX_IMAGE_AXIS).contains(&n))
        .ok_or("레이어 분리 이미지 높이가 올바르지 않아요.")?;
    if u64::from(width) * u64::from(height) > WORK_ASSET_MAX_IMAGE_PIXELS {
        return Err("레이어 분리 이미지의 디코드 크기가 안전 한도를 넘었어요.");
    }
    Ok(LayerLiftEntry {
        role: expected_role,
        asset_id: asset_id.to_string(),
        descriptor,
        expected_sha256: expected_sha256.to_string(),
        byte_size,
        width,
        height,
    })
}

pub fn parse_layer_lift_batch_metadata(raw: &str) -> Result<LayerLiftBatchMetadata, &'static str> {
    if raw.len() < 2 || raw.len() > 12_288 {
        return Err("레이어 분리 소재 metadata 형식이 올바르지 않아요.");
    }
    let val: Value = serde_json::from_str(raw)
        .map_err(|_| "레이어 분리 소재 metadata가 올바른 JSON이 아니에요.")?;
    let obj = val
        .as_object()
        .ok_or("레이어 분리 소재 metadata 형식이 올바르지 않아요.")?;
    if !exact_keys(obj, &["version", "batchId", "assets"]) {
        return Err("레이어 분리 소재 metadata 형식이 올바르지 않아요.");
    }
    if obj.get("version").and_then(Value::as_u64)
        != Some(u64::from(WORK_ASSET_LAYER_LIFT_BATCH_VERSION))
    {
        return Err("레이어 분리 소재 metadata 형식이 올바르지 않아요.");
    }
    let batch_id = obj
        .get("batchId")
        .and_then(Value::as_str)
        .filter(|s| is_uuid_v1_to_v8(s))
        .ok_or("레이어 분리 batchId 형식이 올바르지 않아요.")?;
    let assets = obj
        .get("assets")
        .and_then(Value::as_array)
        .filter(|a| a.len() == 2)
        .ok_or("배경과 전경 metadata 항목이 각각 하나씩 필요해요.")?;
    let bg = parse_layer_lift_entry(&assets[0], "background")?;
    let fg = parse_layer_lift_entry(&assets[1], "foreground")?;
    if bg.asset_id == fg.asset_id {
        return Err("배경과 전경 소재 ID는 서로 달라야 해요.");
    }
    Ok(LayerLiftBatchMetadata {
        batch_id: batch_id.to_string(),
        assets: [bg, fg],
    })
}
