#![forbid(unsafe_code)]
//! `scene-element:*` 7종(`text`, `bubble`, `sticker`, `frame`, `focusLines`, `speedLines`,
//! `reference`) 검증 및 `scene_reference` 재수출.

use std::collections::BTreeMap;

use super::doc_model::{YMapData, YVal};
use super::primitives::{
    bounded_exact_text, bounded_string, encoded_json_byte_length, finite_number_in_range,
    is_bounded_studio_crdt_id_val, is_exact_json_object, is_safe_integer_val, props_map_to_yval,
    read_reserved_properties, STUDIO_CRDT_JSON_MAX_STRING_LENGTH, STUDIO_CRDT_MAX_COORDINATE,
    STUDIO_CRDT_SCENE_PAYLOAD_MAX_BYTES,
};
use super::procedural_lettering::{
    is_valid_studio_crdt_lettering, STUDIO_CRDT_LETTERING_BUBBLE_KEYS,
    STUDIO_CRDT_LETTERING_TEXT_KEYS,
};
pub use super::scene_reference::{
    has_valid_studio_filter_mask_surface_references, has_valid_studio_psd_element_metadata,
    has_valid_studio_psd_metadata_entries, has_valid_work_asset_reference_props,
    is_studio_crdt_scene_type, is_valid_work_asset_reference_candidate, reference_allowed_keys,
    snapshot_studio_work_asset_references, studio_work_asset_reference_key,
    StudioCrdtWorkAssetReferenceSnapshot, StudioWorkAssetReference, SCENE_METADATA_KEYS,
};
use super::work_asset_lighting::is_valid_bundle_source_credit;

const STUDIO_FRAME_MAX_POLYGON_VERTICES: usize = 256;

const COMMON_SCENE_KEYS: &[&str] = &[
    "name",
    "hidden",
    "locked",
    "noClip",
    "opacity",
    "blendMode",
    "lockAspect",
    "groupId",
    "frameClipId",
    "clipBelow",
    "alphaLocked",
    "maskSrc",
    "maskEnabled",
    "layerRole",
    "layerColor",
    "emeresSourceId",
    "psdSource",
    "psdGroupId",
    "psdFolderPath",
    "psdRasterSourceId",
];

const TEXT_EXTRA_KEYS: &[&str] = &[
    "text", "x", "y", "width", "fontSize", "fill", "rotation", "font", "stroke", "strokeWidth",
    "letterSpacing", "lineHeight", "vertical", "align", "fontStyle", "shadowColor", "shadowBlur",
    "shadowOffsetX", "shadowOffsetY", "shadowOpacity", "fillType", "gradientColorStart",
    "gradientColorEnd", "gradientDirection", "gradient", "textPath", "skewX", "skewY",
    "stickyNotePresetId", "stickyNoteFill",
];

const BUBBLE_EXTRA_KEYS: &[&str] = &[
    "variant", "text", "x", "y", "width", "height", "fill", "textFill", "rotation", "tail",
    "tailDirection", "extraTails", "font", "fontSize", "lineHeight", "vertical", "align",
    "fontStyle", "tailXRatio", "tailHeight", "tailBase", "tailBend", "tailAnchorId",
    "tailAnchorPoint", "stroke", "strokeWidth", "strokeStyle", "gradient", "autoShrinkText",
    "autoShrinkMinFontSize", "starAmplitude", "shadowColor", "shadowBlur", "shadowOffsetX",
    "shadowOffsetY", "shadowOpacity", "customShapePoints",
];

const STICKER_EXTRA_KEYS: &[&str] = &["text", "x", "y", "fontSize", "rotation", "skewX", "skewY"];

const FRAME_EXTRA_KEYS: &[&str] = &[
    "x", "y", "width", "height", "bg", "bgColor", "stroke", "strokeWidth", "dashStyle",
    "storyBeat", "aiProvenance", "points", "editableFrame", "bundleSourceCredit",
];

const FOCUS_LINES_EXTRA_KEYS: &[&str] = &[
    "x", "y", "width", "height", "lineCount", "innerRadius", "outerRadius", "stroke",
    "strokeWidth", "noise", "rotation", "centerXRatio", "centerYRatio",
];

const SPEED_LINES_EXTRA_KEYS: &[&str] = &[
    "x", "y", "width", "height", "lineCount", "direction", "stroke", "strokeWidth", "noise",
    "rotation",
];

fn allowed_scene_keys(scene_type: &str) -> Vec<&'static str> {
    match scene_type {
        "text" => [COMMON_SCENE_KEYS, TEXT_EXTRA_KEYS, STUDIO_CRDT_LETTERING_TEXT_KEYS].concat(),
        "bubble" => {
            [COMMON_SCENE_KEYS, BUBBLE_EXTRA_KEYS, STUDIO_CRDT_LETTERING_BUBBLE_KEYS].concat()
        }
        "sticker" => [COMMON_SCENE_KEYS, STICKER_EXTRA_KEYS].concat(),
        "frame" => [COMMON_SCENE_KEYS, FRAME_EXTRA_KEYS].concat(),
        "focusLines" => [COMMON_SCENE_KEYS, FOCUS_LINES_EXTRA_KEYS].concat(),
        "speedLines" => [COMMON_SCENE_KEYS, SPEED_LINES_EXTRA_KEYS].concat(),
        "reference" => reference_allowed_keys(),
        _ => Vec::new(),
    }
}

fn required_scene_keys(scene_type: &str) -> &'static [&'static str] {
    match scene_type {
        "text" => &["text", "x", "y", "width", "fontSize", "fill", "rotation"],
        "bubble" => &["variant", "text", "x", "y", "width", "height", "fill", "textFill", "rotation"],
        "sticker" => &["text", "x", "y", "fontSize", "rotation"],
        "frame" => &["x", "y", "width", "height"],
        "focusLines" => &[
            "x", "y", "width", "height", "lineCount", "innerRadius", "outerRadius", "stroke",
            "strokeWidth", "noise", "rotation",
        ],
        "speedLines" => &[
            "x", "y", "width", "height", "lineCount", "direction", "stroke", "strokeWidth",
            "rotation",
        ],
        "reference" => &["elementType"],
        _ => &[],
    }
}

fn has_valid_studio_bundle_scene_credit(
    scene_type: &str,
    props: &BTreeMap<String, YVal>,
    record: &YMapData,
) -> bool {
    for (key, value) in record.iter() {
        if (key == "base:bundleSourceCredit" || key == "prop:bundleSourceCredit")
            && !is_valid_bundle_source_credit(value)
        {
            return false;
        }
    }
    let Some(credit) = props.get("bundleSourceCredit") else {
        return true;
    };
    let owner_ok = scene_type == "frame"
        || (scene_type == "reference"
            && props.get("elementType").and_then(YVal::as_str) == Some("image"));
    owner_ok && is_valid_bundle_source_credit(credit)
}

pub fn is_studio_frame_polygon_points(value: &YVal) -> bool {
    let Some(values) = value.as_array() else {
        return false;
    };
    if values.len() < 6
        || values.len() % 2 != 0
        || values.len() > STUDIO_FRAME_MAX_POLYGON_VERTICES * 2
    {
        return false;
    }
    let limit = if values.len() == 8 {
        STUDIO_CRDT_MAX_COORDINATE
    } else {
        30_000.0
    };
    values
        .iter()
        .all(|v| finite_number_in_range(v, -limit, limit))
}

fn is_valid_editable_frame_source(value: &YVal) -> bool {
    if is_exact_json_object(value, &["version", "vertices"]).is_none()
        || value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
    {
        return false;
    }
    let Some(vertices) = value.obj_get("vertices").and_then(YVal::as_array) else {
        return false;
    };
    (3..=64).contains(&vertices.len())
        && vertices.iter().all(|v| {
            is_exact_json_object(v, &["x", "y", "cornerRadius"]).is_some()
                && v.obj_get("x")
                    .is_some_and(|n| finite_number_in_range(n, -30_000.0, 30_000.0))
                && v.obj_get("y")
                    .is_some_and(|n| finite_number_in_range(n, -30_000.0, 30_000.0))
                && v.obj_get("cornerRadius")
                    .is_some_and(|n| finite_number_in_range(n, 0.0, 8_192.0))
        })
}

pub fn read_studio_crdt_scene_properties(
    record: &YMapData,
    scene_type: &str,
) -> Option<BTreeMap<String, YVal>> {
    let allowed = allowed_scene_keys(scene_type);
    let props = read_reserved_properties(record, &allowed, SCENE_METADATA_KEYS)?;
    if scene_type == "text" || scene_type == "bubble" {
        let lettering_keys = if scene_type == "text" {
            STUDIO_CRDT_LETTERING_TEXT_KEYS
        } else {
            STUDIO_CRDT_LETTERING_BUBBLE_KEYS
        };
        for &key in lettering_keys {
            for prefix in ["base:", "prop:"] {
                let stored = format!("{prefix}{key}");
                if let Some(val) = record.get(&stored) {
                    if !is_valid_studio_crdt_lettering(scene_type, key, val) {
                        return None;
                    }
                }
            }
        }
    }
    Some(props)
}

pub fn validate_scene_element_root(id: &str, record: &YMapData) -> bool {
    let Some(scene_type) = record.get("type").and_then(YVal::as_str) else {
        return false;
    };
    if record.get("id").and_then(YVal::as_str) != Some(id)
        || record
            .get("pageId")
            .and_then(is_bounded_studio_crdt_id_val)
            .is_none()
        || record
            .get("layerId")
            .and_then(is_bounded_studio_crdt_id_val)
            .is_none()
        || record.get("payloadVersion").and_then(is_safe_integer_val) != Some(1)
        || !is_studio_crdt_scene_type(scene_type)
        || (record.has("deleted") && record.get("deleted").and_then(YVal::as_bool).is_none())
    {
        return false;
    }
    let Some(props) = read_studio_crdt_scene_properties(record, scene_type) else {
        return false;
    };
    if !has_valid_studio_bundle_scene_credit(scene_type, &props, record) {
        return false;
    }
    if required_scene_keys(scene_type)
        .iter()
        .any(|req| !props.contains_key(*req))
    {
        return false;
    }
    if scene_type == "reference" {
        if !has_valid_work_asset_reference_props(id, &props) {
            return false;
        }
        for (key, value) in record.iter() {
            if let Some(property) = key
                .strip_prefix("base:")
                .or_else(|| key.strip_prefix("prop:"))
            {
                if !is_valid_work_asset_reference_candidate(property, value) {
                    return false;
                }
            }
        }
    }
    for key in [
        "x", "y", "letterSpacing", "lineHeight", "shadowBlur", "shadowOffsetX", "shadowOffsetY",
        "shadowOpacity", "skewX", "skewY", "tailXRatio", "tailHeight", "tailBase", "tailBend",
        "autoShrinkMinFontSize", "starAmplitude", "lineCount", "innerRadius", "outerRadius",
        "noise", "centerXRatio", "centerYRatio",
    ] {
        if props.get(key).is_some_and(|v| {
            !finite_number_in_range(v, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
        }) {
            return false;
        }
    }
    for key in ["width", "height", "fontSize", "strokeWidth"] {
        if props
            .get(key)
            .is_some_and(|v| !finite_number_in_range(v, 0.0, STUDIO_CRDT_MAX_COORDINATE))
        {
            return false;
        }
    }
    if props
        .get("rotation")
        .is_some_and(|r| !finite_number_in_range(r, -1_000_000.0, 1_000_000.0))
        || props
            .get("opacity")
            .is_some_and(|o| !finite_number_in_range(o, 0.0, 1.0))
    {
        return false;
    }
    for key in [
        "hidden", "locked", "noClip", "lockAspect", "clipBelow", "alphaLocked", "maskEnabled",
        "vertical", "autoShrinkText",
    ] {
        if props.get(key).is_some_and(|v| v.as_bool().is_none()) {
            return false;
        }
    }
    if !has_valid_studio_psd_element_metadata(&props)
        || props
            .get("text")
            .is_some_and(|t| bounded_string(t, STUDIO_CRDT_JSON_MAX_STRING_LENGTH).is_none())
        || props
            .get("stickyNotePresetId")
            .is_some_and(|p| bounded_exact_text(p, 160).is_none())
    {
        return false;
    }
    for key in [
        "fill",
        "textFill",
        "stroke",
        "variant",
        "direction",
        "stickyNoteFill",
    ] {
        if props
            .get(key)
            .is_some_and(|v| bounded_string(v, 512).is_none())
        {
            return false;
        }
    }
    let enums: &[(&str, &[&str])] = &[
        ("align", &["left", "center", "right"]),
        ("fontStyle", &["normal", "bold", "italic", "bold italic"]),
        ("fillType", &["solid", "gradient"]),
        ("gradientDirection", &["vertical", "horizontal"]),
        ("tail", &["left", "right", "none"]),
        ("tailDirection", &["bottom", "top", "left", "right"]),
        ("dashStyle", &["solid", "dashed"]),
        ("direction", &["horizontal", "vertical"]),
    ];
    for &(key, values) in enums {
        if props
            .get(key)
            .is_some_and(|v| !v.as_str().is_some_and(|s| values.contains(&s)))
        {
            return false;
        }
    }
    if props
        .get("lineCount")
        .is_some_and(|lc| !is_safe_integer_val(lc).is_some_and(|n| n >= 1))
    {
        return false;
    }
    if let Some(ef) = props.get("editableFrame") {
        if scene_type != "frame"
            || !is_valid_editable_frame_source(ef)
            || !props.get("points").is_some_and(is_studio_frame_polygon_points)
        {
            return false;
        }
    }
    if props
        .get("points")
        .is_some_and(|pts| !is_studio_frame_polygon_points(pts))
    {
        return false;
    }
    if let Some(cpts) = props.get("customShapePoints") {
        let ok = cpts.as_array().is_some_and(|arr| {
            arr.len() >= 6
                && arr.len() % 2 == 0
                && arr.iter().all(|v| {
                    finite_number_in_range(v, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
                })
        });
        if !ok {
            return false;
        }
    }
    let envelope = YVal::Object(vec![
        ("version".to_owned(), YVal::Number(1.0)),
        ("type".to_owned(), YVal::String(scene_type.to_owned())),
        ("props".to_owned(), props_map_to_yval(&props)),
    ]);
    encoded_json_byte_length(&envelope).is_some_and(|n| n <= STUDIO_CRDT_SCENE_PAYLOAD_MAX_BYTES)
}
