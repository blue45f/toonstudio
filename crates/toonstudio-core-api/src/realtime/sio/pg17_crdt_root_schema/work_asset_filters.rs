#![forbid(unsafe_code)]
//! `studio-work-asset-contract.ts` + `studio-smart-filter-stack-contract.ts` +
//! `studio-work-asset-restoration-schemas.ts` 1:1 Rust 포트.

use std::collections::BTreeMap;

use crate::realtime::sio::room_types::utf16_len;

use super::doc_model::YVal;
use super::primitives::{
    finite_number_in_range, has_only_json_keys, is_exact_json_object, is_hex_color_6,
    is_safe_integer_val, STUDIO_CRDT_MAX_COORDINATE,
};
use super::work_asset_lighting::{
    auto_color_pair_matches_element, is_exact_identifier, is_exact_identifier_str,
    is_normal_lighting_id, is_valid_auto_color_layer_pair, is_valid_bundle_source_credit,
    is_valid_normal_lighting_document,
};

pub const STUDIO_WORK_ASSET_TYPES: &[&str] = &["image", "vrm", "background3d"];
pub const STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK: usize = 250;

pub const STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS: &[&str] = &[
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

pub const STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS: &[&str] = &[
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

pub const STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES: &[(&str, f64, f64)] = &[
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

const STUDIO_ADJUSTMENT_ENGINE_IDS: &[&str] = &[
    "curves", "levels", "brightness-contrast", "shadow-highlight", "hue-saturation",
    "color-balance", "channel-mixer", "gradient-map", "blur", "gaussian-blur", "motion-blur",
    "spin-blur", "zoom-blur", "lens-blur", "field-iris-blur", "tilt-shift-blur",
    "selective-gaussian-blur", "tileable-blur", "sharpen", "smart-sharpen", "median-despeckle",
    "high-pass", "noise", "invert", "grayscale", "sepia", "pixelate", "posterize",
    "ink-threshold", "line-extraction", "line-cleanup", "screentone-removal",
    "jpeg-artifact-reduction", "edge-aware-denoise", "dust-scratches", "difference-of-gaussians",
    "color-to-alpha", "screentone", "color-halftone", "chromatic-aberration", "edge-detect",
    "emboss", "solarize", "oil-paint", "exposure", "unsharp-mask", "morphology", "offset",
    "custom-convolution", "clouds", "surface-blur", "crystal-mosaic", "pencil-sketch",
    "crosshatch", "ordered-dither", "glowing-edges", "cutout", "retro-film", "watercolor",
    "diffuse-glow", "wave-warp", "ripple-warp", "fisheye", "twirl", "pinch-bloat",
    "lens-distortion", "film-grain-pro", "salt-pepper", "rgb-noise", "perlin-texture",
    "pointillize", "stained-glass", "poster-edges", "photocopy", "normal-map", "god-rays",
    "polar-coordinates", "flow-based-abstraction", "pencil-art", "smoothing", "sharp-strong",
    "sphere-warp", "zigzag-warp", "panorama-warp", "line-width-correct", "film-camera-style",
];

pub fn scalar_filter_range(key: &str) -> Option<(f64, f64)> {
    STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES
        .iter()
        .find(|&&(k, _, _)| k == key)
        .map(|&(_, min, max)| (min, max))
}

fn is_border_effect_color(s: &str) -> bool {
    if let Some(hex) = s.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    let inner = s
        .strip_prefix("rgba(")
        .or_else(|| s.strip_prefix("rgb("))
        .and_then(|rest| rest.strip_suffix(')'));
    let Some(inner) = inner else {
        return false;
    };
    let parts: Vec<&str> = inner.split(',').map(str::trim).collect();
    if parts.len() != 3 && parts.len() != 4 {
        return false;
    }
    for ch in &parts[..3] {
        if ch.is_empty()
            || ch.len() > 3
            || !ch.bytes().all(|b| b.is_ascii_digit())
            || ch.parse::<u16>().unwrap_or(999) > 255
        {
            return false;
        }
    }
    if let Some(&alpha) = parts.get(3) {
        if alpha == "0" || alpha == "1" {
            return true;
        }
        if let Some(frac) = alpha.strip_prefix("0.").or_else(|| alpha.strip_prefix('.')) {
            return !frac.is_empty() && frac.len() <= 6 && frac.bytes().all(|b| b.is_ascii_digit());
        }
        if let Some(frac) = alpha.strip_prefix("1.") {
            return !frac.is_empty() && frac.len() <= 6 && frac.bytes().all(|b| b == b'0');
        }
        return false;
    }
    true
}

fn is_valid_curve(value: &YVal) -> bool {
    let Some(pts) = value.as_array() else {
        return false;
    };
    if !(2..=16).contains(&pts.len()) {
        return false;
    }
    let mut prev_x: Option<i64> = None;
    for (idx, pt) in pts.iter().enumerate() {
        if is_exact_json_object(pt, &["x", "y"]).is_none() {
            return false;
        }
        let (Some(x), Some(y)) = (
            pt.obj_get("x").and_then(is_safe_integer_val),
            pt.obj_get("y").and_then(is_safe_integer_val),
        ) else {
            return false;
        };
        if !(0..=255).contains(&x)
            || !(0..=255).contains(&y)
            || (idx == 0 && x != 0)
            || (idx + 1 == pts.len() && x != 255)
            || prev_x.is_some_and(|px| x <= px)
        {
            return false;
        }
        prev_x = Some(x);
    }
    true
}

fn is_valid_smart_filters(value: &YVal) -> bool {
    if is_exact_json_object(value, &["version", "entries"]).is_none()
        || value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
    {
        return false;
    }
    let Some(entries) = value.obj_get("entries").and_then(YVal::as_array) else {
        return false;
    };
    entries.len() <= 24
        && entries.iter().all(|entry| {
            let Some(fields) = entry.as_object() else {
                return false;
            };
            has_only_json_keys(fields, &["id", "engine", "enabled", "opacity", "params"])
                && entry
                    .obj_get("id")
                    .and_then(YVal::as_str)
                    .is_some_and(|s| (1..=80).contains(&utf16_len(s)))
                && entry
                    .obj_get("engine")
                    .and_then(YVal::as_str)
                    .is_some_and(|e| STUDIO_ADJUSTMENT_ENGINE_IDS.contains(&e))
                && entry.obj_get("enabled").and_then(YVal::as_bool).is_some()
                && entry
                    .obj_get("opacity")
                    .is_none_or(|o| finite_number_in_range(o, 0.0, 1.0))
                && entry.obj_get("params").and_then(YVal::as_object).is_some_and(|p| {
                    p.len() <= 16
                        && p.iter().all(|(k, v)| {
                            (1..=48).contains(&utf16_len(k))
                                && match v {
                                    YVal::Number(n) => n.is_finite(),
                                    YVal::String(s) => utf16_len(s) <= 128,
                                    YVal::Bool(_) => true,
                                    _ => false,
                                }
                        })
                })
        })
}

pub fn is_valid_work_asset_structured_edit(key: &str, value: &YVal) -> bool {
    match key {
        "bundleSourceCredit" => is_valid_bundle_source_credit(value),
        "blurFx" => {
            is_exact_json_object(value, &["type", "strength", "radius", "angle"]).is_some()
                && matches!(
                    value.obj_get("type").and_then(YVal::as_str),
                    Some("gaussian" | "motion" | "spin" | "zoom")
                )
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 100.0))
                && value.obj_get("radius").is_some_and(|v| finite_number_in_range(v, 1.0, 40.0))
                && value.obj_get("angle").is_some_and(|v| finite_number_in_range(v, 0.0, 360.0))
        }
        "lensBlur" => {
            is_exact_json_object(
                value,
                &["radius", "sampleCount", "apertureBlades", "apertureRotationRadians"],
            )
            .is_some()
                && value.obj_get("radius").is_some_and(|v| finite_number_in_range(v, 0.25, 18.0))
                && value.obj_get("sampleCount").and_then(is_safe_integer_val).is_some_and(|n| (5..=64).contains(&n))
                && value.obj_get("apertureBlades").and_then(is_safe_integer_val).is_some_and(|n| (3..=12).contains(&n))
                && value.obj_get("apertureRotationRadians").is_some_and(|v| finite_number_in_range(v, -std::f64::consts::PI, std::f64::consts::PI))
        }
        "fieldIrisBlur" => {
            is_exact_json_object(
                value,
                &[
                    "focusCenterX", "focusCenterY", "focusRadius", "feather",
                    "maximumBlurRadius", "sampleCount", "apertureBlades",
                ],
            )
            .is_some()
                && value.obj_get("focusCenterX").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("focusCenterY").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("focusRadius").is_some_and(|v| finite_number_in_range(v, 0.0, std::f64::consts::SQRT_2))
                && value.obj_get("feather").is_some_and(|v| finite_number_in_range(v, 0.001, std::f64::consts::SQRT_2))
                && value.obj_get("maximumBlurRadius").is_some_and(|v| finite_number_in_range(v, 0.25, 18.0))
                && value.obj_get("sampleCount").and_then(is_safe_integer_val).is_some_and(|n| (5..=64).contains(&n))
                && value.obj_get("apertureBlades").and_then(is_safe_integer_val).is_some_and(|n| (3..=12).contains(&n))
        }
        "tiltShiftBlur" => {
            is_exact_json_object(
                value,
                &["axisRadians", "focusWidth", "feather", "maximumBlurRadius", "sampleCount"],
            )
            .is_some()
                && value.obj_get("axisRadians").is_some_and(|v| finite_number_in_range(v, -std::f64::consts::PI, std::f64::consts::PI))
                && value.obj_get("focusWidth").is_some_and(|v| finite_number_in_range(v, 0.0, std::f64::consts::SQRT_2 * 2.0))
                && value.obj_get("feather").is_some_and(|v| finite_number_in_range(v, 0.001, std::f64::consts::SQRT_2))
                && value.obj_get("maximumBlurRadius").is_some_and(|v| finite_number_in_range(v, 0.25, 18.0))
                && value.obj_get("sampleCount").and_then(is_safe_integer_val).is_some_and(|n| (5..=64).contains(&n))
        }
        "selectiveGaussianBlur" => {
            is_exact_json_object(value, &["radius", "spatialSigma", "edgeThreshold", "edgeSoftness"]).is_some()
                && value.obj_get("radius").and_then(is_safe_integer_val).is_some_and(|n| (1..=10).contains(&n))
                && value.obj_get("spatialSigma").is_some_and(|v| finite_number_in_range(v, 0.1, 20.0))
                && value.obj_get("edgeThreshold").is_some_and(|v| finite_number_in_range(v, 0.0, 255.0))
                && value.obj_get("edgeSoftness").is_some_and(|v| finite_number_in_range(v, 0.0, 2.0))
        }
        "tileableBlur" => {
            is_exact_json_object(value, &["radius", "sigma", "strength"]).is_some()
                && value.obj_get("radius").and_then(is_safe_integer_val).is_some_and(|n| (1..=20).contains(&n))
                && value.obj_get("sigma").is_some_and(|v| finite_number_in_range(v, 0.1, 20.0))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
        }
        "differenceOfGaussians" => {
            if is_exact_json_object(value, &["smallSigma", "largeSigma", "threshold", "strength"]).is_none() {
                return false;
            }
            let (Some(small), Some(large)) = (
                value.obj_get("smallSigma").and_then(YVal::as_f64),
                value.obj_get("largeSigma").and_then(YVal::as_f64),
            ) else {
                return false;
            };
            small.is_finite()
                && (0.25..=6.0).contains(&small)
                && large.is_finite()
                && (0.35..=12.0).contains(&large)
                && large >= small + 0.1
                && value.obj_get("threshold").is_some_and(|v| finite_number_in_range(v, 0.0, 64.0))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 32.0))
        }
        "dustScratches" => {
            is_exact_json_object(value, &["radius", "threshold", "strength"]).is_some()
                && value.obj_get("radius").and_then(is_safe_integer_val).is_some_and(|n| (1..=5).contains(&n))
                && value.obj_get("threshold").is_some_and(|v| finite_number_in_range(v, 0.0, 255.0))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
        }
        "colorToAlpha" => {
            is_exact_json_object(value, &["keyColor", "strength"]).is_some()
                && value.obj_get("keyColor").and_then(YVal::as_str).is_some_and(|c| is_hex_color_6(c, true))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 100.0))
        }
        "borderEffect" => {
            let Some(entries) = value.as_object() else {
                return false;
            };
            has_only_json_keys(
                entries,
                &["enabled", "thickness", "color", "type", "antiAliased", "respectTransparency"],
            ) && value.obj_get("enabled").and_then(YVal::as_bool).is_some()
                && value.obj_get("thickness").and_then(YVal::as_f64).is_some_and(|t| {
                    t.is_finite() && (t == 0.0 || (1.0..=32.0).contains(&t))
                })
                && value.obj_get("color").and_then(YVal::as_str).is_some_and(|c| {
                    (1..=48).contains(&utf16_len(c)) && is_border_effect_color(c)
                })
                && matches!(
                    value.obj_get("type").and_then(YVal::as_str),
                    Some("outer" | "inner" | "center")
                )
                && value.obj_get("antiAliased").is_none_or(|b| b.as_bool().is_some())
                && value.obj_get("respectTransparency").is_none_or(|b| b.as_bool().is_some())
        }
        "curve" => is_valid_curve(value),
        "curveCh" => value.as_object().is_some_and(|entries| {
            has_only_json_keys(entries, &["r", "g", "b"])
                && entries.iter().all(|(_, v)| is_valid_curve(v))
        }),
        "edgeAwareDenoise" => {
            is_exact_json_object(value, &["radius", "strength", "rangeThreshold"]).is_some()
                && value.obj_get("radius").and_then(is_safe_integer_val).is_some_and(|n| (1..=3).contains(&n))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("rangeThreshold").is_some_and(|v| finite_number_in_range(v, 4.0, 192.0))
        }
        "jpegArtifactReduction" => {
            is_exact_json_object(
                value,
                &[
                    "deblockStrength", "deringStrength", "boundaryThreshold",
                    "protectedEdgeThreshold", "ringingThreshold", "inkLumaThreshold",
                ],
            )
            .is_some()
                && value.obj_get("deblockStrength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("deringStrength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("boundaryThreshold").is_some_and(|v| finite_number_in_range(v, 1.0, 64.0))
                && value.obj_get("protectedEdgeThreshold").is_some_and(|v| finite_number_in_range(v, 32.0, 224.0))
                && value.obj_get("ringingThreshold").is_some_and(|v| finite_number_in_range(v, 1.0, 96.0))
                && value.obj_get("inkLumaThreshold").is_some_and(|v| finite_number_in_range(v, 0.0, 160.0))
        }
        "lineCleanup" => {
            is_exact_json_object(value, &["threshold", "strength"]).is_some()
                && value.obj_get("threshold").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
        }
        "screentoneRemoval" => {
            is_exact_json_object(value, &["radius", "strength", "inkLumaThreshold"]).is_some()
                && value.obj_get("radius").and_then(is_safe_integer_val).is_some_and(|n| (1..=3).contains(&n))
                && value.obj_get("strength").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
                && value.obj_get("inkLumaThreshold").is_some_and(|v| finite_number_in_range(v, 0.0, 160.0))
        }
        "smartFilters" => is_valid_smart_filters(value),
        "adjustmentLayer" => {
            is_exact_json_object(value, &["version", "scope"]).is_some()
                && value.obj_get("version").and_then(is_safe_integer_val) == Some(1)
                && matches!(
                    value.obj_get("scope").and_then(YVal::as_str),
                    Some("composite-below" | "clip-previous")
                )
        }
        "normalLighting" => is_valid_normal_lighting_document(value),
        "normalLightingAttachment" => {
            is_exact_json_object(value, &["ownerId", "role"]).is_some()
                && value.obj_get("ownerId").and_then(is_normal_lighting_id).is_some()
                && matches!(
                    value.obj_get("role").and_then(YVal::as_str),
                    Some("source" | "normal" | "shadow" | "light")
                )
        }
        "autoColorLayerPair" => is_valid_auto_color_layer_pair(value),
        _ => false,
    }
}

/// `StudioWorkAssetElementSchema` 1:1 Rust 포트.
pub fn is_valid_studio_work_asset_element(
    id: &str,
    element_type: &str,
    edit_props: &BTreeMap<String, YVal>,
) -> bool {
    if !is_exact_identifier_str(id) || !STUDIO_WORK_ASSET_TYPES.contains(&element_type) {
        return false;
    }
    for req in ["x", "y", "width", "height", "rotation"] {
        if !edit_props.contains_key(req) {
            return false;
        }
    }
    for (k, v) in edit_props {
        let ok = match k.as_str() {
            "x" | "y" => {
                finite_number_in_range(v, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
            }
            "width" | "height" => v
                .as_f64()
                .is_some_and(|n| n.is_finite() && n > 0.0 && n <= STUDIO_CRDT_MAX_COORDINATE),
            "rotation" => finite_number_in_range(v, -360_000.0, 360_000.0),
            "name" => v
                .as_str()
                .is_some_and(|s| (1..=200).contains(&utf16_len(s))),
            "opacity" => finite_number_in_range(v, 0.0, 1.0),
            "frameClipId" => is_exact_identifier(v).is_some(),
            key if STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS.contains(&key) => v.as_bool().is_some(),
            key if STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS.contains(&key) => {
                element_type == "image" && is_valid_work_asset_structured_edit(key, v)
            }
            key => scalar_filter_range(key)
                .is_some_and(|(min, max)| finite_number_in_range(v, min, max)),
        };
        if !ok {
            return false;
        }
    }
    if let Some(pair) = edit_props.get("autoColorLayerPair") {
        if element_type != "image" || !auto_color_pair_matches_element(id, pair) {
            return false;
        }
    }
    true
}
