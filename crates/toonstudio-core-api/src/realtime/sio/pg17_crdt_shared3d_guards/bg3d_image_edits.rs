#![forbid(unsafe_code)]
//! BG3D 6패스 이미지 참조 속성·필터 마스크·소재 편집 계약 검증기.
//!
//! TS 정본 `studio-crdt-bg3d-shape.ts`, `@toonstudio/contracts/studio-bg3d-six-pass-reference`,
//! `studio-filter-mask-surface-contract`, `studio-work-asset-contract`와 1:1 동등 계약을 구현한다.

use std::collections::BTreeMap;

use super::ymap_view::YVal;
use crate::pg_rw::creator::bg3d_bundle_contract::{is_manifest_id, BG3D_PASS_ROLES};
use crate::pg_rw::creator::is_sha256_prefixed;
use crate::pg_rw::creator::work_asset_contract::is_exact_asset_id;
use crate::realtime::sio::room_types::is_valid_rfc_uuid;

pub(super) const STUDIO_BG3D_IMAGE_PROPERTIES: [&str; 6] = [
    "src",
    "bg3dLtBundleReference",
    "bg3dLtBundleId",
    "bg3dLtRole",
    "bg3dLtRenderMode",
    "blendMode",
];
pub(super) const BG3D_MARKER_PROPS: [&str; 4] = [
    "bg3dLtBundleReference",
    "bg3dLtBundleId",
    "bg3dLtRole",
    "bg3dLtRenderMode",
];
const FILTER_MASK_EDIT_KEYS: [&str; 2] = ["filterMaskSurfaceId", "filterMaskEnabled"];
const FILTER_MASK_ID_PREFIX: &str = "filter-mask:v1:";
const ARTIFACT_URI_PREFIX: &str = "bg3d-lt-artifact://sha256/";
const OPFS_CAS_PREFIX: &str = "studio-opfs-cas:";

const BLEND_MODES: [&str; 27] = [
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Bg3dBundleImageRef {
    pub(super) bundle_id: String,
    pub(super) render_revision_id: String,
    pub(super) manifest_hash: String,
    pub(super) role: String,
    pub(super) element_id: String,
}

fn is_bg3d_pass_role(raw: &str) -> bool {
    BG3D_PASS_ROLES.contains(&raw)
}

fn is_blend_mode(raw: &str) -> bool {
    BLEND_MODES.contains(&raw)
}

pub(super) fn parse_artifact_source_uri(val: &YVal) -> Option<String> {
    let raw = val.as_str()?;
    let hex = raw.strip_prefix(ARTIFACT_URI_PREFIX)?;
    if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        Some(format!("sha256:{hex}"))
    } else {
        None
    }
}

fn source_hash(val: &YVal) -> Option<String> {
    if let Some(hash) = parse_artifact_source_uri(val) {
        return Some(hash);
    }
    let raw = val.as_str()?;
    let hash = raw.strip_prefix(OPFS_CAS_PREFIX)?;
    is_sha256_prefixed(hash).then(|| hash.to_owned())
}

pub(super) fn parse_bundle_image_reference(val: &YVal) -> Option<Bg3dBundleImageRef> {
    let entries = val.as_obj()?;
    if entries.len() != 6 {
        return None;
    }
    let mut keys: Vec<&str> = entries.iter().map(|(k, _)| k.as_str()).collect();
    keys.sort_unstable();
    if keys
        != [
            "bundleId",
            "elementId",
            "kind",
            "manifestHash",
            "renderRevisionId",
            "role",
        ]
    {
        return None;
    }
    let kind = val.obj_get("kind")?.as_str()?;
    let bundle_id = val.obj_get("bundleId")?.as_str()?;
    let render_revision_id = val.obj_get("renderRevisionId")?.as_str()?;
    let manifest_hash = val.obj_get("manifestHash")?.as_str()?;
    let role = val.obj_get("role")?.as_str()?;
    let element_id = val.obj_get("elementId")?.as_str()?;
    if kind != "bg3d-sixpass-bundle"
        || !is_bg3d_pass_role(role)
        || !is_sha256_prefixed(manifest_hash)
        || !is_manifest_id(bundle_id)
        || !is_manifest_id(render_revision_id)
        || !is_manifest_id(element_id)
    {
        return None;
    }
    Some(Bg3dBundleImageRef {
        bundle_id: bundle_id.to_owned(),
        render_revision_id: render_revision_id.to_owned(),
        manifest_hash: manifest_hash.to_owned(),
        role: role.to_owned(),
        element_id: element_id.to_owned(),
    })
}

fn is_valid_filter_mask_surface_id(val: &YVal) -> bool {
    let Some(uuid) = val.as_str().and_then(|raw| raw.strip_prefix(FILTER_MASK_ID_PREFIX)) else {
        return false;
    };
    is_valid_rfc_uuid(uuid) && uuid.bytes().all(|b| !b.is_ascii_uppercase())
}

fn is_valid_filter_mask_props(mask: &BTreeMap<&str, &YVal>) -> bool {
    mask.get("filterMaskSurfaceId")
        .is_some_and(|v| is_valid_filter_mask_surface_id(v))
        && mask
            .get("filterMaskEnabled")
            .is_none_or(|v| v.as_bool().is_some())
        && mask.keys().all(|k| FILTER_MASK_EDIT_KEYS.contains(k))
}

fn finite_range(val: &YVal, min: f64, max: f64) -> Option<f64> {
    val.as_finite_f64().filter(|&n| n >= min && n <= max)
}

fn is_valid_border_color(raw: &str) -> bool {
    if let Some(hex) = raw.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    let lower = raw.to_ascii_lowercase();
    let Some(inner) = lower
        .strip_prefix("rgba(")
        .or_else(|| lower.strip_prefix("rgb("))
        .and_then(|s| s.strip_suffix(')'))
    else {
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
    rgb_ok
        && parts.get(3).is_none_or(|alpha| {
            alpha
                .parse::<f64>()
                .is_ok_and(|a| a.is_finite() && (0.0..=1.0).contains(&a))
        })
}

fn valid_curve_points(val: &YVal) -> bool {
    let YVal::Arr(arr) = val else {
        return false;
    };
    if !(2..=16).contains(&arr.len()) {
        return false;
    }
    let mut prev_x: Option<i64> = None;
    for (idx, pt) in arr.iter().enumerate() {
        if !exact_yval_keys(pt, &["x", "y"]) {
            return false;
        }
        let (Some(x), Some(y)) = (
            pt.obj_get("x").and_then(YVal::as_safe_i64),
            pt.obj_get("y").and_then(YVal::as_safe_i64),
        ) else {
            return false;
        };
        if !(0..=255).contains(&x)
            || !(0..=255).contains(&y)
            || (idx == 0 && x != 0)
            || (idx + 1 == arr.len() && x != 255)
            || prev_x.is_some_and(|px| x <= px)
        {
            return false;
        }
        prev_x = Some(x);
    }
    true
}

fn exact_yval_keys(val: &YVal, required: &[&str]) -> bool {
    val.as_obj()
        .is_some_and(|entries| entries.len() == required.len() && required.iter().all(|k| val.obj_get(k).is_some()))
}

fn range_field(val: &YVal, k: &str, min: f64, max: f64) -> bool {
    val.obj_get(k).is_some_and(|v| finite_range(v, min, max).is_some())
}

fn int_field(val: &YVal, k: &str, min: i64, max: i64) -> bool {
    val.obj_get(k)
        .and_then(YVal::as_safe_i64)
        .is_some_and(|n| (min..=max).contains(&n))
}

fn validate_structured_edit(key: &str, val: &YVal) -> bool {
    use std::f64::consts::{PI, SQRT_2};
    match key {
        "blurFx" => {
            exact_yval_keys(val, &["type", "strength", "radius", "angle"])
                && val
                    .obj_get("type")
                    .and_then(YVal::as_str)
                    .is_some_and(|t| matches!(t, "gaussian" | "motion" | "spin" | "zoom"))
                && range_field(val, "strength", 0.0, 100.0)
                && range_field(val, "radius", 1.0, 40.0)
                && range_field(val, "angle", 0.0, 360.0)
        }
        "colorToAlpha" => {
            exact_yval_keys(val, &["keyColor", "strength"])
                && val.obj_get("keyColor").and_then(YVal::as_str).is_some_and(|s| {
                    s.len() == 7
                        && s.starts_with('#')
                        && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                })
                && range_field(val, "strength", 0.0, 100.0)
        }
        "borderEffect" => val.as_obj().is_some_and(|entries| {
            entries.iter().all(|(k, _)| {
                matches!(
                    k.as_str(),
                    "enabled" | "thickness" | "color" | "type" | "antiAliased" | "respectTransparency"
                )
            }) && val.obj_get("enabled").and_then(YVal::as_bool).is_some()
                && val
                    .obj_get("thickness")
                    .and_then(|v| finite_range(v, 0.0, 32.0))
                    .is_some_and(|t| t == 0.0 || t >= 1.0)
                && val
                    .obj_get("color")
                    .and_then(YVal::as_str)
                    .is_some_and(|c| (1..=48).contains(&c.len()) && is_valid_border_color(c))
                && val
                    .obj_get("type")
                    .and_then(YVal::as_str)
                    .is_some_and(|t| matches!(t, "outer" | "inner" | "center"))
                && val.obj_get("antiAliased").is_none_or(|v| v.as_bool().is_some())
                && val.obj_get("respectTransparency").is_none_or(|v| v.as_bool().is_some())
        }),
        "curve" => valid_curve_points(val),
        "curveCh" => val.as_obj().is_some_and(|entries| {
            entries
                .iter()
                .all(|(k, v)| matches!(k.as_str(), "r" | "g" | "b") && valid_curve_points(v))
        }),
        "lensBlur" => {
            exact_yval_keys(val, &["radius", "sampleCount", "apertureBlades", "apertureRotationRadians"])
                && range_field(val, "radius", 0.25, 18.0)
                && int_field(val, "sampleCount", 5, 64)
                && int_field(val, "apertureBlades", 3, 12)
                && range_field(val, "apertureRotationRadians", -PI, PI)
        }
        "fieldIrisBlur" => {
            exact_yval_keys(
                val,
                &[
                    "focusCenterX",
                    "focusCenterY",
                    "focusRadius",
                    "feather",
                    "maximumBlurRadius",
                    "sampleCount",
                    "apertureBlades",
                ],
            ) && range_field(val, "focusCenterX", 0.0, 1.0)
                && range_field(val, "focusCenterY", 0.0, 1.0)
                && range_field(val, "focusRadius", 0.0, SQRT_2)
                && range_field(val, "feather", 0.001, SQRT_2)
                && range_field(val, "maximumBlurRadius", 0.25, 18.0)
                && int_field(val, "sampleCount", 5, 64)
                && int_field(val, "apertureBlades", 3, 12)
        }
        "tiltShiftBlur" => {
            exact_yval_keys(
                val,
                &["axisRadians", "focusWidth", "feather", "maximumBlurRadius", "sampleCount"],
            ) && range_field(val, "axisRadians", -PI, PI)
                && range_field(val, "focusWidth", 0.0, SQRT_2 * 2.0)
                && range_field(val, "feather", 0.001, SQRT_2)
                && range_field(val, "maximumBlurRadius", 0.25, 18.0)
                && int_field(val, "sampleCount", 5, 64)
        }
        "selectiveGaussianBlur" => {
            exact_yval_keys(val, &["radius", "spatialSigma", "edgeThreshold", "edgeSoftness"])
                && int_field(val, "radius", 1, 10)
                && range_field(val, "spatialSigma", 0.1, 20.0)
                && range_field(val, "edgeThreshold", 0.0, 255.0)
                && range_field(val, "edgeSoftness", 0.0, 2.0)
        }
        "tileableBlur" => {
            exact_yval_keys(val, &["radius", "sigma", "strength"])
                && int_field(val, "radius", 1, 20)
                && range_field(val, "sigma", 0.1, 20.0)
                && range_field(val, "strength", 0.0, 1.0)
        }
        "differenceOfGaussians" => {
            if !exact_yval_keys(val, &["smallSigma", "largeSigma", "threshold", "strength"]) {
                return false;
            }
            let (Some(s), Some(l)) = (
                val.obj_get("smallSigma").and_then(|v| finite_range(v, 0.25, 6.0)),
                val.obj_get("largeSigma").and_then(|v| finite_range(v, 0.35, 12.0)),
            ) else {
                return false;
            };
            l >= s + 0.1
                && range_field(val, "threshold", 0.0, 64.0)
                && range_field(val, "strength", 0.0, 32.0)
        }
        "dustScratches" => {
            exact_yval_keys(val, &["radius", "threshold", "strength"])
                && int_field(val, "radius", 1, 5)
                && range_field(val, "threshold", 0.0, 255.0)
                && range_field(val, "strength", 0.0, 1.0)
        }
        _ => val.as_obj().is_some() && val.is_bounded_json(),
    }
}

fn validate_work_asset_image_edits(id: &str, edit: &BTreeMap<&str, &YVal>) -> bool {
    if !is_exact_asset_id(id) {
        return false;
    }
    let geom_ok = edit
        .get("x")
        .is_some_and(|v| finite_range(v, -10_000_000.0, 10_000_000.0).is_some())
        && edit
            .get("y")
            .is_some_and(|v| finite_range(v, -10_000_000.0, 10_000_000.0).is_some())
        && edit
            .get("width")
            .and_then(|v| finite_range(v, 0.0, 10_000_000.0))
            .is_some_and(|w| w > 0.0)
        && edit
            .get("height")
            .and_then(|v| finite_range(v, 0.0, 10_000_000.0))
            .is_some_and(|h| h > 0.0)
        && edit
            .get("rotation")
            .is_some_and(|v| finite_range(v, -360_000.0, 360_000.0).is_some());
    if !geom_ok {
        return false;
    }
    for (&k, &v) in edit {
        match k {
            "x" | "y" | "width" | "height" | "rotation" => {}
            "opacity" => {
                if finite_range(v, 0.0, 1.0).is_none() {
                    return false;
                }
            }
            "frameClipId" => {
                if !v.as_str().is_some_and(is_exact_asset_id) {
                    return false;
                }
            }
            key if BOOLEAN_EDIT_KEYS.contains(&key) => {
                if v.as_bool().is_none() {
                    return false;
                }
            }
            key if STRUCTURED_EDIT_KEYS.contains(&key) => {
                if !validate_structured_edit(key, v) {
                    return false;
                }
            }
            key => {
                let Some((_, min, max)) = SCALAR_FILTER_RANGES.iter().find(|(rk, _, _)| *rk == key)
                else {
                    return false;
                };
                if finite_range(v, *min, *max).is_none() {
                    return false;
                }
            }
        }
    }
    true
}

/// `hasValidStudioBg3dImageReferenceProps` 1:1 포트.
pub(super) fn has_valid_bg3d_image_reference_props(
    id: &str,
    value: &BTreeMap<String, YVal>,
) -> Option<bool> {
    let has_marker = BG3D_MARKER_PROPS.iter().any(|k| value.contains_key(*k))
        || value
            .get("src")
            .and_then(YVal::as_str)
            .is_some_and(|s| s.starts_with("bg3d-lt-artifact:"));
    if !has_marker {
        return None;
    }
    let Some(img_ref) = value
        .get("bg3dLtBundleReference")
        .and_then(parse_bundle_image_reference)
    else {
        return Some(false);
    };
    let Some(src) = value.get("src") else {
        return Some(false);
    };
    if img_ref.element_id != id
        || value.get("elementType").and_then(YVal::as_str) != Some("image")
        || value.get("bg3dLtBundleId").and_then(YVal::as_str) != Some(img_ref.bundle_id.as_str())
        || value.get("bg3dLtRole").and_then(YVal::as_str) != Some(img_ref.role.as_str())
        || value.get("bg3dLtRenderMode").and_then(YVal::as_str) != Some("separated")
        || source_hash(src).is_none()
        || (img_ref.role != "main-line" && parse_artifact_source_uri(src).is_none())
        || !value
            .get("blendMode")
            .and_then(YVal::as_str)
            .is_some_and(is_blend_mode)
    {
        return Some(false);
    }

    let mut edit: BTreeMap<&str, &YVal> = BTreeMap::new();
    let mut mask: BTreeMap<&str, &YVal> = BTreeMap::new();
    for (k, v) in value {
        let ks = k.as_str();
        if ks == "elementType" || STUDIO_BG3D_IMAGE_PROPERTIES.contains(&ks) {
            continue;
        }
        if FILTER_MASK_EDIT_KEYS.contains(&ks) {
            mask.insert(ks, v);
            continue;
        }
        edit.insert(ks, v);
    }
    let mask_ok = mask.is_empty() || is_valid_filter_mask_props(&mask);
    Some(mask_ok && validate_work_asset_image_edits(id, &edit))
}

/// `isValidStudioBg3dImageReferenceCandidate` 1:1 포트.
pub(super) fn is_valid_bg3d_image_reference_candidate(
    property: &str,
    value: &YVal,
) -> Option<bool> {
    match property {
        "bg3dLtBundleReference" => Some(parse_bundle_image_reference(value).is_some()),
        "bg3dLtBundleId" => Some(value.as_str().is_some_and(is_manifest_id)),
        "bg3dLtRole" => Some(value.as_str().is_some_and(is_bg3d_pass_role)),
        "bg3dLtRenderMode" => Some(value.as_str() == Some("separated")),
        "blendMode" => Some(value.as_str().is_some_and(is_blend_mode)),
        "src" => Some(source_hash(value).is_some()),
        _ => None,
    }
}
