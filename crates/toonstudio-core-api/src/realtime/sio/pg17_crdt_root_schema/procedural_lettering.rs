#![forbid(unsafe_code)]
//! `studio-procedural-svg.ts` 및 `studio-crdt-lettering.ts` 1:1 Rust 포트.

use crate::realtime::sio::room_types::{has_control_char, utf16_len};

use super::doc_model::YVal;
use super::primitives::{
    bounded_string, encoded_json_byte_length, finite_number_in_range, has_only_json_keys,
    is_exact_json_object, is_hex_color_6, is_safe_integer_val, STUDIO_CRDT_MAX_COORDINATE,
};

pub const STUDIO_PROCEDURAL_SVG_MAX_BYTES: usize = 8_192;

const PROCEDURAL_CHARACTER_SLOTS: &[&str] = &[
    "body",
    "left_arm",
    "left_hand",
    "right_arm",
    "right_hand",
    "leg",
    "face_shape",
    "face_expression",
    "front_hair",
    "back_hair",
    "glasses",
    "beard",
    "wrinkle",
    "face_effect",
    "accessary",
    "accessary_head",
];

pub const STUDIO_CRDT_LETTERING_TEXT_KEYS: &[&str] = &[
    "wrapInBox",
    "flowInsideCircle",
    "flowInsideTriangle",
    "flowEllipseHeight",
    "flowShapeId",
    "baselineShift",
    "dominantBaseline",
    "alignmentBaseline",
    "flowShiftX",
    "flowShiftY",
    "paintOrder",
    "glyphOffsets",
    "sfxPresetId",
    "textBackgroundEnabled",
    "textBackgroundColor",
    "textBackgroundAlpha",
    "textBackgroundPaddingPx",
    "textHorizontalRatio",
    "textVerticalRatio",
    "dynamicText",
    "rangeFormats",
    "rubySpans",
];

pub const STUDIO_CRDT_LETTERING_BUBBLE_KEYS: &[&str] = &[
    "textHorizontalRatio",
    "textVerticalRatio",
    "dynamicText",
    "extraTailAnchorIds",
    "extraTailAnchorPoints",
    "rangeFormats",
    "rubySpans",
    "starPoints",
    "outlineStyle",
];

fn is_valid_procedural_bubble_params(v: &YVal) -> bool {
    let keys = &[
        "shapeType",
        "emotionType",
        "width",
        "height",
        "numPoints",
        "sharpness",
        "radiusVariance",
        "angleVariance",
        "normalSpacing",
        "innerRatio",
        "normalLength",
        "lengthVariance",
        "taperWidth",
        "numCurves",
        "convexity",
        "exponent",
        "hasTail",
        "tailThickness",
        "tailTipOffset",
    ];
    if is_exact_json_object(v, keys).is_none() {
        return false;
    }
    if !matches!(
        v.obj_get("shapeType").and_then(YVal::as_str),
        Some("Rectangle" | "Ellipse" | "Thought" | "Shout" | "SelfTalk" | "Squircle")
    ) || !matches!(
        v.obj_get("emotionType").and_then(YVal::as_str),
        Some("General" | "Daily" | "Serious" | "Action" | "Comedy" | "Fury" | "Custom")
    ) || !v
        .obj_get("width")
        .is_some_and(|n| finite_number_in_range(n, 24.0, 4_096.0))
        || !v
            .obj_get("height")
            .is_some_and(|n| finite_number_in_range(n, 24.0, 4_096.0))
        || !v
            .obj_get("numPoints")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| (3..=256).contains(&n))
        || !v
            .obj_get("numCurves")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| (3..=256).contains(&n))
        || !v
            .obj_get("sharpness")
            .is_some_and(|n| finite_number_in_range(n, 0.1, 16.0))
        || !v
            .obj_get("normalSpacing")
            .is_some_and(|n| finite_number_in_range(n, 1.0, 1_024.0))
        || !v
            .obj_get("normalLength")
            .is_some_and(|n| finite_number_in_range(n, 0.0, 1_024.0))
        || !v
            .obj_get("taperWidth")
            .is_some_and(|n| finite_number_in_range(n, 0.0, 1_024.0))
        || !v
            .obj_get("exponent")
            .is_some_and(|n| finite_number_in_range(n, 0.1, 32.0))
        || !v
            .obj_get("tailThickness")
            .is_some_and(|n| finite_number_in_range(n, 0.0, 1_024.0))
        || v.obj_get("hasTail").and_then(YVal::as_bool).is_none()
    {
        return false;
    }
    for k in [
        "radiusVariance",
        "angleVariance",
        "innerRatio",
        "lengthVariance",
        "convexity",
    ] {
        if !v
            .obj_get(k)
            .is_some_and(|n| finite_number_in_range(n, 0.0, 1.0))
        {
            return false;
        }
    }
    v.obj_get("tailTipOffset")
        .and_then(YVal::as_array)
        .is_some_and(|arr| {
            arr.len() == 2
                && arr
                    .iter()
                    .all(|n| finite_number_in_range(n, -8_192.0, 8_192.0))
        })
}

fn is_valid_character_preset(s: &str) -> bool {
    if utf16_len(s) > 160 {
        return false;
    }
    let (prefix, suffix) = match s.rsplit_once('-') {
        Some((p, suf)) => (Some(p), suf),
        None => (None, s),
    };
    if !matches!(suffix, "none" | "01" | "02" | "03") {
        return false;
    }
    prefix.is_none_or(|p| {
        !p.is_empty()
            && p.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}

pub fn is_valid_procedural_svg_source(value: &YVal) -> bool {
    if value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
        || value.obj_get("generatorVersion").and_then(is_safe_integer_val) != Some(1)
    {
        return false;
    }
    let ok = match value.obj_get("kind").and_then(YVal::as_str) {
        Some("bubble") => {
            is_exact_json_object(value, &["version", "generatorVersion", "kind", "params"])
                .is_some()
                && value
                    .obj_get("params")
                    .is_some_and(is_valid_procedural_bubble_params)
        }
        Some("character") => {
            is_exact_json_object(value, &["version", "generatorVersion", "kind", "state"]).is_some()
                && value.obj_get("state").is_some_and(|st| {
                    let st_keys = &[
                        "characterSetId",
                        "viewDirection",
                        "flipX",
                        "flipY",
                        "headAngleDeg",
                        "bodyAngleDeg",
                        "partPresets",
                        "partColorsHex",
                    ];
                    if is_exact_json_object(st, st_keys).is_none() {
                        return false;
                    }
                    let id_ok = st
                        .obj_get("characterSetId")
                        .and_then(YVal::as_str)
                        .is_some_and(|s| {
                            (1..=80).contains(&s.len())
                                && s.bytes()
                                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                        });
                    let dir_ok = matches!(
                        st.obj_get("viewDirection").and_then(YVal::as_str),
                        Some("front" | "side" | "back")
                    );
                    let bools_ok = st.obj_get("flipX").and_then(YVal::as_bool).is_some()
                        && st.obj_get("flipY").and_then(YVal::as_bool).is_some();
                    let angles_ok = st
                        .obj_get("headAngleDeg")
                        .is_some_and(|n| finite_number_in_range(n, -45.0, 45.0))
                        && st
                            .obj_get("bodyAngleDeg")
                            .is_some_and(|n| finite_number_in_range(n, -45.0, 45.0));
                    let (Some(presets), Some(colors)) =
                        (st.obj_get("partPresets"), st.obj_get("partColorsHex"))
                    else {
                        return false;
                    };
                    if !id_ok
                        || !dir_ok
                        || !bools_ok
                        || !angles_ok
                        || is_exact_json_object(presets, PROCEDURAL_CHARACTER_SLOTS).is_none()
                        || is_exact_json_object(colors, PROCEDURAL_CHARACTER_SLOTS).is_none()
                    {
                        return false;
                    }
                    PROCEDURAL_CHARACTER_SLOTS.iter().all(|slot| {
                        presets
                            .obj_get(slot)
                            .and_then(YVal::as_str)
                            .is_some_and(is_valid_character_preset)
                            && colors
                                .obj_get(slot)
                                .and_then(YVal::as_str)
                                .is_some_and(|c| is_hex_color_6(c, true))
                    })
                })
        }
        Some("merged-bubble") => {
            is_exact_json_object(value, &["version", "generatorVersion", "kind", "parts"]).is_some()
                && value
                    .obj_get("parts")
                    .and_then(YVal::as_array)
                    .is_some_and(|parts| {
                        (2..=5).contains(&parts.len())
                            && parts.iter().all(|part| {
                                if is_exact_json_object(part, &["params", "matrix"]).is_none()
                                    || !part
                                        .obj_get("params")
                                        .is_some_and(is_valid_procedural_bubble_params)
                                {
                                    return false;
                                }
                                let Some(m) = part.obj_get("matrix").and_then(YVal::as_array) else {
                                    return false;
                                };
                                if m.len() != 6
                                    || !m
                                        .iter()
                                        .all(|n| finite_number_in_range(n, -100_000.0, 100_000.0))
                                {
                                    return false;
                                }
                                let det = m[0].as_f64().unwrap_or(0.0) * m[3].as_f64().unwrap_or(0.0)
                                    - m[1].as_f64().unwrap_or(0.0) * m[2].as_f64().unwrap_or(0.0);
                                let abs_det = det.abs();
                                (1e-8..=1e8).contains(&abs_det)
                            })
                    })
        }
        _ => false,
    };
    ok && encoded_json_byte_length(value).is_some_and(|n| n <= STUDIO_PROCEDURAL_SVG_MAX_BYTES)
}

pub fn parse_procedural_svg_source_uri(value: &YVal) -> Option<&str> {
    let s = value.as_str()?;
    let id = s.strip_prefix("procedural-svg://")?;
    let bytes = id.as_bytes();
    if bytes.is_empty() || bytes.len() > 160 || !bytes[0].is_ascii_alphanumeric() {
        return None;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'-'))
        .then_some(id)
}

fn is_lettering_num(v: &YVal) -> bool {
    finite_number_in_range(v, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
}

fn is_lettering_size(v: &YVal) -> bool {
    finite_number_in_range(v, 0.0, STUDIO_CRDT_MAX_COORDINATE)
}

fn is_lettering_plain_text(v: &YVal, limit: usize) -> bool {
    v.as_str()
        .is_some_and(|s| (1..=limit).contains(&utf16_len(s)) && !has_control_char(s))
}

fn is_lettering_offset(v: &YVal) -> Option<i64> {
    is_safe_integer_val(v).filter(|&n| (0..=65_536).contains(&n))
}

fn is_valid_range_formats(v: &YVal) -> bool {
    let Some(items) = v.as_array() else {
        return false;
    };
    items.len() <= 256
        && items.iter().all(|item| {
            let Some(entries) = item.as_object() else {
                return false;
            };
            if !has_only_json_keys(entries, &["start", "end", "fontSize", "fontStyle", "textColor"])
            {
                return false;
            }
            let (Some(start), Some(end)) = (
                item.obj_get("start").and_then(is_lettering_offset),
                item.obj_get("end").and_then(is_lettering_offset),
            ) else {
                return false;
            };
            start < end
                && item.obj_get("fontSize").is_none_or(is_lettering_size)
                && item.obj_get("fontStyle").is_none_or(|fs| {
                    matches!(
                        fs.as_str(),
                        Some("normal" | "bold" | "italic" | "bold italic")
                    )
                })
                && item
                    .obj_get("textColor")
                    .is_none_or(|c| bounded_string(c, 512).is_some())
        })
}

fn is_valid_ruby_spans(v: &YVal) -> bool {
    let Some(items) = v.as_array() else {
        return false;
    };
    items.len() <= 256
        && items.iter().all(|item| {
            if is_exact_json_object(item, &["start", "end", "ruby"]).is_none() {
                return false;
            }
            let (Some(start), Some(end)) = (
                item.obj_get("start").and_then(is_lettering_offset),
                item.obj_get("end").and_then(is_lettering_offset),
            ) else {
                return false;
            };
            start < end
                && item
                    .obj_get("ruby")
                    .is_some_and(|r| is_lettering_plain_text(r, 256))
        })
}

pub fn is_valid_studio_crdt_lettering(scene_type: &str, key: &str, value: &YVal) -> bool {
    match (scene_type, key) {
        (
            "text",
            "wrapInBox" | "flowInsideCircle" | "flowInsideTriangle" | "textBackgroundEnabled"
            | "dynamicText",
        )
        | ("bubble", "dynamicText") => value.as_bool().is_some(),
        ("text", "flowEllipseHeight" | "baselineShift" | "flowShiftX" | "flowShiftY")
        | ("bubble", "starPoints") => is_lettering_num(value),
        ("text", "flowShapeId") => bounded_string(value, 160).is_some(),
        ("text", "dominantBaseline") => matches!(
            value.as_str(),
            Some("alphabetic" | "central" | "hanging" | "ideographic")
        ),
        ("text", "alignmentBaseline") => {
            matches!(value.as_str(), Some("alphabetic" | "central" | "hanging"))
        }
        ("text", "paintOrder") => matches!(value.as_str(), Some("fill" | "stroke")),
        ("text", "glyphOffsets") => value.as_array().is_some_and(|items| {
            items.iter().all(|item| {
                is_exact_json_object(item, &["dx", "dy"]).is_some()
                    && item.obj_get("dx").is_some_and(is_lettering_num)
                    && item.obj_get("dy").is_some_and(is_lettering_num)
            })
        }),
        ("text", "sfxPresetId") => is_lettering_plain_text(value, 160),
        ("text", "textBackgroundColor") => bounded_string(value, 512).is_some(),
        (
            "text",
            "textBackgroundAlpha" | "textBackgroundPaddingPx" | "textHorizontalRatio"
            | "textVerticalRatio",
        )
        | ("bubble", "textHorizontalRatio" | "textVerticalRatio") => is_lettering_size(value),
        ("text" | "bubble", "rangeFormats") => is_valid_range_formats(value),
        ("text" | "bubble", "rubySpans") => is_valid_ruby_spans(value),
        ("bubble", "extraTailAnchorIds") => value.as_array().is_some_and(|items| {
            items.len() <= 16 && items.iter().all(|item| is_lettering_plain_text(item, 160))
        }),
        ("bubble", "extraTailAnchorPoints") => value.as_array().is_some_and(|items| {
            items.len() <= 16
                && items.iter().all(|item| {
                    is_exact_json_object(item, &["x", "y"]).is_some()
                        && item.obj_get("x").is_some_and(is_lettering_num)
                        && item.obj_get("y").is_some_and(is_lettering_num)
                })
        }),
        ("bubble", "outlineStyle") => matches!(value.as_str(), Some("rough" | "wobbly")),
        _ => true,
    }
}
