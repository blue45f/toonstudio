#![forbid(unsafe_code)]
//! 페이지 `drawingAssist`(투시·등각·고급 자) 및 `drawingPractice`(따라 그리기) 검증기.

use std::collections::BTreeSet;

use super::doc_model::YVal;
use super::primitives::{
    bounded_exact_text, encoded_json_byte_length, finite_number_in_range, has_only_json_keys,
    is_bounded_studio_crdt_id_val, is_exact_json_object, is_negative_zero, is_safe_integer_val,
    is_sha256_prefixed, STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES,
};

const DRAWING_ASSIST_LEGACY_VERSION: i64 = 1;
const DRAWING_ASSIST_VERSION: i64 = 2;
const DRAWING_ASSIST_MAX_VANISHING_POINTS: usize = 3;
const ADVANCED_RULER_MAX_COUNT: usize = 12;
const ADVANCED_RULER_MAX_BYTES: usize = 6 * 1_024;
const ADVANCED_RULER_MAX_NAME_LENGTH: usize = 80;
const ADVANCED_RULER_MAX_OFFSET: f64 = 1_000_000.0;
const ADVANCED_RULER_MIN_CONTROL_POLYGON_LENGTH: f64 = 1e-6;
const DRAWING_PRACTICE_MAX_BYTES: usize = 4 * 1_024;

fn is_coord(v: &YVal) -> bool {
    finite_number_in_range(v, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
}

fn is_line_angle(v: &YVal) -> bool {
    v.as_f64()
        .is_some_and(|n| n.is_finite() && (0.0..180.0).contains(&n))
}

fn is_guide_spacing(v: &YVal) -> bool {
    finite_number_in_range(v, 16.0, 512.0)
}

fn is_point(v: &YVal) -> Option<(f64, f64)> {
    is_exact_json_object(v, &["x", "y"])?;
    let x = v.obj_get("x")?;
    let y = v.obj_get("y")?;
    (is_coord(x) && is_coord(y)).then(|| (x.as_f64().unwrap_or(0.0), y.as_f64().unwrap_or(0.0)))
}

fn is_concentric_ellipse(v: &YVal) -> bool {
    if is_exact_json_object(v, &["ratio", "angleDeg"]).is_none() {
        return false;
    }
    let ratio_ok = v
        .obj_get("ratio")
        .and_then(YVal::as_f64)
        .is_some_and(|r| r.is_finite() && (0.01..1.0).contains(&r));
    ratio_ok && v.obj_get("angleDeg").is_some_and(is_line_angle)
}

fn is_valid_advanced_ruler_scope(v: &YVal) -> bool {
    if is_exact_json_object(v, &["kind", "groupId"]).is_none() {
        return false;
    }
    match (v.obj_get("kind").and_then(YVal::as_str), v.obj_get("groupId")) {
        (Some("page"), Some(YVal::Null)) => true,
        (Some("group"), Some(gid)) => is_bounded_studio_crdt_id_val(gid).is_some(),
        _ => false,
    }
}

fn is_valid_advanced_ruler(v: &YVal) -> Option<(String, bool)> {
    let entries = v.as_object()?;
    let ruler_type = v.obj_get("type").and_then(YVal::as_str)?;
    let has_ellipse = ruler_type == "concentric" && v.obj_get("ellipse").is_some();
    let expected_keys: &[&str] = match ruler_type {
        "curve" => &[
            "id", "type", "name", "enabled", "visible", "scope", "snapMode", "fixedOffset", "p0",
            "p1", "p2", "p3",
        ],
        "fisheye" => &[
            "id", "type", "name", "enabled", "visible", "scope", "guideFamily", "centerX",
            "centerY", "radius", "rotationDeg", "fovDeg", "strength", "outsidePolicy",
        ],
        "parallel" => &[
            "id", "type", "name", "enabled", "visible", "scope", "angleDeg", "originX", "originY",
            "guideSpacing",
        ],
        "concentric" if has_ellipse => &[
            "id", "type", "name", "enabled", "visible", "scope", "centerX", "centerY",
            "guideSpacing", "ellipse",
        ],
        "concentric" => &[
            "id", "type", "name", "enabled", "visible", "scope", "centerX", "centerY",
            "guideSpacing",
        ],
        "radial" => &["id", "type", "name", "enabled", "visible", "scope", "centerX", "centerY"],
        _ => return None,
    };
    if entries.len() != expected_keys.len() || !has_only_json_keys(entries, expected_keys) {
        return None;
    }
    let id = is_bounded_studio_crdt_id_val(v.obj_get("id")?)?;
    bounded_exact_text(v.obj_get("name")?, ADVANCED_RULER_MAX_NAME_LENGTH)?;
    let enabled = v.obj_get("enabled")?.as_bool()?;
    v.obj_get("visible")?.as_bool()?;
    if !is_valid_advanced_ruler_scope(v.obj_get("scope")?) {
        return None;
    }
    let fields_ok = match ruler_type {
        "curve" => {
            let snap_ok = matches!(
                v.obj_get("snapMode").and_then(YVal::as_str),
                Some("through-start" | "on-curve" | "fixed" | "arc")
            );
            let offset_ok = v.obj_get("fixedOffset").is_some_and(|o| {
                finite_number_in_range(o, -ADVANCED_RULER_MAX_OFFSET, ADVANCED_RULER_MAX_OFFSET)
            });
            let (Some(p0), Some(p1), Some(p2), Some(p3)) = (
                v.obj_get("p0").and_then(is_point),
                v.obj_get("p1").and_then(is_point),
                v.obj_get("p2").and_then(is_point),
                v.obj_get("p3").and_then(is_point),
            ) else {
                return None;
            };
            let len = (p1.0 - p0.0).hypot(p1.1 - p0.1)
                + (p2.0 - p1.0).hypot(p2.1 - p1.1)
                + (p3.0 - p2.0).hypot(p3.1 - p2.1);
            snap_ok && offset_ok && len >= ADVANCED_RULER_MIN_CONTROL_POLYGON_LENGTH
        }
        "fisheye" => {
            matches!(
                v.obj_get("guideFamily").and_then(YVal::as_str),
                Some("auto" | "radial" | "spherical")
            ) && v.obj_get("centerX").is_some_and(is_coord)
                && v.obj_get("centerY").is_some_and(is_coord)
                && v.obj_get("radius")
                    .is_some_and(|r| finite_number_in_range(r, 8.0, STUDIO_CRDT_MAX_COORDINATE))
                && v.obj_get("rotationDeg")
                    .and_then(YVal::as_f64)
                    .is_some_and(|r| r.is_finite() && (0.0..360.0).contains(&r))
                && v.obj_get("fovDeg")
                    .is_some_and(|f| finite_number_in_range(f, 30.0, 220.0))
                && v.obj_get("strength")
                    .is_some_and(|s| finite_number_in_range(s, 0.25, 4.0))
                && matches!(
                    v.obj_get("outsidePolicy").and_then(YVal::as_str),
                    Some("reject" | "clamp" | "passthrough")
                )
        }
        "parallel" => {
            v.obj_get("angleDeg").is_some_and(is_line_angle)
                && v.obj_get("originX").is_some_and(is_coord)
                && v.obj_get("originY").is_some_and(is_coord)
                && v.obj_get("guideSpacing").is_some_and(is_guide_spacing)
        }
        "concentric" => {
            v.obj_get("centerX").is_some_and(is_coord)
                && v.obj_get("centerY").is_some_and(is_coord)
                && v.obj_get("guideSpacing").is_some_and(is_guide_spacing)
                && (!has_ellipse || v.obj_get("ellipse").is_some_and(is_concentric_ellipse))
        }
        "radial" => {
            v.obj_get("centerX").is_some_and(is_coord) && v.obj_get("centerY").is_some_and(is_coord)
        }
        _ => false,
    };
    fields_ok.then(|| (id.to_owned(), enabled))
}

fn is_valid_advanced_ruler_document(v: &YVal) -> Option<bool> {
    is_exact_json_object(v, &["version", "rulers", "activeSnapRulerId", "selectedRulerId"])?;
    if is_safe_integer_val(v.obj_get("version")?) != Some(1) {
        return None;
    }
    let rulers = v.obj_get("rulers")?.as_array()?;
    if rulers.len() > ADVANCED_RULER_MAX_COUNT {
        return None;
    }
    let mut ids = BTreeSet::new();
    let mut enabled_ids = BTreeSet::new();
    for ruler in rulers {
        let (id, enabled) = is_valid_advanced_ruler(ruler)?;
        if !ids.insert(id.clone()) {
            return None;
        }
        if enabled {
            enabled_ids.insert(id);
        }
    }
    let active_snap_non_null = match v.obj_get("activeSnapRulerId")? {
        YVal::Null => false,
        other => {
            let sid = is_bounded_studio_crdt_id_val(other)?;
            if !enabled_ids.contains(sid) {
                return None;
            }
            true
        }
    };
    match v.obj_get("selectedRulerId")? {
        YVal::Null => {}
        other => {
            let sid = is_bounded_studio_crdt_id_val(other)?;
            if !ids.contains(sid) {
                return None;
            }
        }
    }
    let bytes = encoded_json_byte_length(v)?;
    (bytes <= ADVANCED_RULER_MAX_BYTES).then_some(active_snap_non_null)
}

pub fn is_valid_drawing_assist(value: &YVal) -> bool {
    let Some(version) = value.obj_get("version").and_then(is_safe_integer_val) else {
        return false;
    };
    let keys: &[&str] = match version {
        DRAWING_ASSIST_LEGACY_VERSION => &["version", "perspective", "isometric"],
        DRAWING_ASSIST_VERSION => &["version", "perspective", "isometric", "advanced"],
        _ => return false,
    };
    if is_exact_json_object(value, keys).is_none() {
        return false;
    }
    let (Some(perspective), Some(isometric)) =
        (value.obj_get("perspective"), value.obj_get("isometric"))
    else {
        return false;
    };
    let persp_keys_ok = is_exact_json_object(perspective, &["active", "points", "eyeLevelY", "lockHorizon"]).is_some()
        || is_exact_json_object(perspective, &["active", "points"]).is_some();
    if !persp_keys_ok
        || is_exact_json_object(
            isometric,
            &["active", "angleDeg", "cellSize", "originX", "originY"],
        )
        .is_none()
    {
        return false;
    }
    let (Some(p_active), Some(i_active)) = (
        perspective.obj_get("active").and_then(YVal::as_bool),
        isometric.obj_get("active").and_then(YVal::as_bool),
    ) else {
        return false;
    };
    if p_active && i_active {
        return false;
    }
    let Some(points) = perspective.obj_get("points").and_then(YVal::as_array) else {
        return false;
    };
    if points.len() > DRAWING_ASSIST_MAX_VANISHING_POINTS
        || !isometric
            .obj_get("angleDeg")
            .is_some_and(|v| finite_number_in_range(v, 1.0, 89.0))
        || !isometric
            .obj_get("cellSize")
            .is_some_and(|v| finite_number_in_range(v, 8.0, 200.0))
        || !isometric.obj_get("originX").is_some_and(is_coord)
        || !isometric.obj_get("originY").is_some_and(is_coord)
    {
        return false;
    }
    if let Some(eye_level_y) = perspective.obj_get("eyeLevelY") {
        if !matches!(eye_level_y, YVal::Null) && !is_coord(eye_level_y) {
            return false;
        }
    }
    if let Some(lock_horizon) = perspective.obj_get("lockHorizon") {
        if lock_horizon.as_bool().is_none() {
            return false;
        }
    }
    let mut point_ids = BTreeSet::new();
    for pt in points {
        if is_exact_json_object(pt, &["id", "x", "y"]).is_none() {
            return false;
        }
        let Some(pid) = pt.obj_get("id").and_then(is_bounded_studio_crdt_id_val) else {
            return false;
        };
        if !point_ids.insert(pid)
            || !pt.obj_get("x").is_some_and(is_coord)
            || !pt.obj_get("y").is_some_and(is_coord)
        {
            return false;
        }
    }
    if version == DRAWING_ASSIST_VERSION {
        let Some(adv) = value.obj_get("advanced") else {
            return false;
        };
        let Some(has_active_snap) = is_valid_advanced_ruler_document(adv) else {
            return false;
        };
        if has_active_snap && (p_active || i_active) {
            return false;
        }
    }
    encoded_json_byte_length(value).is_some_and(|n| n <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES)
}

fn is_trimmed_text(v: &YVal, max: usize) -> Option<&str> {
    let s = bounded_exact_text(v, max)?;
    (s.trim() == s).then_some(s)
}

fn is_practice_id(v: &YVal) -> bool {
    is_trimmed_text(v, 160)
        .is_some_and(|s| !matches!(s, "__proto__" | "constructor" | "prototype"))
}

fn is_pixel_count(v: &YVal) -> bool {
    is_safe_integer_val(v)
        .is_some_and(|n| n >= 1 && (n as f64) <= STUDIO_CRDT_MAX_COORDINATE)
}

fn is_valid_image_mime(s: &str) -> bool {
    let Some(sub) = s.strip_prefix("image/") else {
        return false;
    };
    let bytes = sub.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
        && bytes[1..].iter().all(|b| {
            b.is_ascii_lowercase()
                || b.is_ascii_digit()
                || matches!(b, b'!' | b'#' | b'$' | b'&' | b'^' | b'_' | b'.' | b'+' | b'-')
        })
}

fn is_valid_drawing_practice_source(v: &YVal) -> bool {
    let Some(entries) = v.as_object() else {
        return false;
    };
    if !has_only_json_keys(entries, &["sha256", "assetId", "name", "mimeType", "width", "height"]) {
        return false;
    }
    if !v.obj_get("sha256").and_then(YVal::as_str).is_some_and(is_sha256_prefixed)
        || v.obj_get("assetId").is_some_and(|a| !is_practice_id(a))
        || v.obj_get("name").is_some_and(|n| is_trimmed_text(n, 512).is_none())
        || v.obj_get("mimeType")
            .is_some_and(|m| !m.as_str().is_some_and(is_valid_image_mime))
    {
        return false;
    }
    let has_w = v.obj_get("width").is_some();
    let has_h = v.obj_get("height").is_some();
    if has_w != has_h {
        return false;
    }
    !has_w || (v.obj_get("width").is_some_and(is_pixel_count) && v.obj_get("height").is_some_and(is_pixel_count))
}

pub fn is_valid_drawing_practice(value: &YVal) -> bool {
    let Some(entries) = value.as_object() else {
        return false;
    };
    if !has_only_json_keys(
        entries,
        &[
            "version",
            "attemptId",
            "attemptIndex",
            "purpose",
            "status",
            "source",
            "view",
            "targetGroupId",
        ],
    ) {
        return false;
    }
    if value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
        || !value.obj_get("attemptId").is_some_and(is_practice_id)
        || !value
            .obj_get("attemptIndex")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| (1..=9_999).contains(&n))
        || !matches!(
            value.obj_get("purpose").and_then(YVal::as_str),
            Some("practice" | "production-assist")
        )
        || !matches!(
            value.obj_get("status").and_then(YVal::as_str),
            Some("active" | "completed")
        )
        || !value
            .obj_get("source")
            .is_some_and(is_valid_drawing_practice_source)
        || value
            .obj_get("targetGroupId")
            .is_some_and(|g| !is_practice_id(g))
    {
        return false;
    }
    let Some(view) = value.obj_get("view") else {
        return false;
    };
    let view_keys = &[
        "mode", "centerX", "centerY", "width", "height", "rotationDeg", "opacity", "grayscale",
        "flipX", "flipY", "visible", "locked", "placement",
    ];
    if is_exact_json_object(view, view_keys).is_none() {
        return false;
    }
    let rot_ok = view.obj_get("rotationDeg").and_then(YVal::as_f64).is_some_and(|r| {
        r.is_finite() && (-180.0..180.0).contains(&r) && !is_negative_zero(r)
    });
    let view_ok = matches!(
        view.obj_get("mode").and_then(YVal::as_str),
        Some("overlay" | "reference-window")
    ) && view.obj_get("centerX").is_some_and(is_coord)
        && view.obj_get("centerY").is_some_and(is_coord)
        && view
            .obj_get("width")
            .is_some_and(|w| finite_number_in_range(w, 1.0, STUDIO_CRDT_MAX_COORDINATE))
        && view
            .obj_get("height")
            .is_some_and(|h| finite_number_in_range(h, 1.0, STUDIO_CRDT_MAX_COORDINATE))
        && rot_ok
        && view
            .obj_get("opacity")
            .is_some_and(|o| finite_number_in_range(o, 0.0, 1.0))
        && view.obj_get("grayscale").and_then(YVal::as_bool).is_some()
        && view.obj_get("flipX").and_then(YVal::as_bool).is_some()
        && view.obj_get("flipY").and_then(YVal::as_bool).is_some()
        && view.obj_get("visible").and_then(YVal::as_bool).is_some()
        && view.obj_get("locked").and_then(YVal::as_bool).is_some()
        && matches!(
            view.obj_get("placement").and_then(YVal::as_str),
            Some("below-artwork" | "above-artwork")
        );
    view_ok
        && encoded_json_byte_length(value)
            .is_some_and(|n| n <= DRAWING_PRACTICE_MAX_BYTES)
}
