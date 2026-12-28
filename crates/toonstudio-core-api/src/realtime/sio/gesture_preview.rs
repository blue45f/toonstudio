#![forbid(unsafe_code)]
//! `studio:gesture:preview` 엄격 스키마 검증 및 작업실 내 실시간 중계 핸들러.

use serde_json::{json, Map, Value};

use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::room_types::{
    ack_err, ack_ok, has_control_char, require_strict_object, utf16_len, MAX_WORK_ID_LEN,
};
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};

pub const GESTURE_PREVIEW_EVENT: &str = "studio:gesture:preview";
pub const GESTURE_PREVIEW_RATE_LIMIT: usize = 90;
pub const GESTURE_PREVIEW_RATE_WINDOW_MS: u64 = 3_000;

const MAX_BYTES: usize = 64 * 1_024;
const MAX_SAMPLES_PER_MESSAGE: usize = 512;
const MAX_SAMPLES_PER_GESTURE: u64 = 100_000;
const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;
const ID_MAX_LEN: usize = 160;
const COLOR_MAX_LEN: usize = 64;
const COORD_MAGNITUDE: f64 = 10_000_000.0;
const STROKE_WIDTH_MAX: f64 = 8_192.0;
const SAMPLE_SPACING_MAX: f64 = 8_192.0;
const SPEED_MAX: f64 = 1_000_000.0;
const CONTACT_SIZE_MAX: f64 = 8_192.0;
const SAMPLE_TIME_OFFSET_MAX_MS: f64 = 600_000.0;
const RETOUCH_RADIUS_NORM_MAX: f64 = 4.0;
const BRUSH_SEED_MAX: u64 = 0xffff_ffff;

const BLEND_MODES: &[&str] = &[
    "normal",
    "source-over",
    "multiply",
    "screen",
    "overlay",
    "darken",
    "lighten",
    "color-dodge",
    "lighter",
    "color-burn",
    "hard-light",
    "soft-light",
    "difference",
    "exclusion",
    "hue",
    "saturation",
    "color",
    "luminosity",
    "linear-dodge",
    "linear-burn",
    "vivid-light",
    "linear-light",
    "pin-light",
    "hard-mix",
    "darker-color",
    "lighter-color",
    "subtract",
    "divide",
    "invert",
];

const DRAW_KINDS: &[&str] = &[
    "freehand", "line", "rect", "ellipse", "star", "arrow", "triangle", "polygon",
];
const SHAPE_KINDS: &[&str] = &[
    "line", "rect", "ellipse", "star", "arrow", "triangle", "polygon",
];
const SAMPLE_CHANNELS: &[(&str, f64, f64)] = &[
    ("pressures", 0.0, 1.0),
    ("tiltXs", -90.0, 90.0),
    ("tiltYs", -90.0, 90.0),
    ("twists", 0.0, 359.0),
    ("speeds", 0.0, SPEED_MAX),
    ("tangentialPressures", -1.0, 1.0),
    ("altitudeAngles", 0.0, std::f64::consts::FRAC_PI_2),
    ("azimuthAngles", 0.0, std::f64::consts::TAU),
    ("contactWidths", 0.0, CONTACT_SIZE_MAX),
    ("contactHeights", 0.0, CONTACT_SIZE_MAX),
    ("sampleTimeOffsets", 0.0, SAMPLE_TIME_OFFSET_MAX_MS),
];

pub(crate) fn handle_gesture_preview_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some((work_id, preview)) = parse_gesture_preview_envelope(payload) else {
        return ack_err("invalid_payload", "제스처 미리보기 정보가 올바르지 않아요.");
    };
    let user_id = match guard.connections.get(conn_id) {
        Some(c) => c.user_id.clone(),
        None => return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."),
    };
    if !guard.rate_limits.consume(
        &user_id,
        "gesture-preview",
        GESTURE_PREVIEW_RATE_LIMIT,
        GESTURE_PREVIEW_RATE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "제스처 미리보기 전송이 너무 빨라요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (in_room, can_edit, nsp) = match guard.connections.get(conn_id) {
        Some(c) => (
            c.rooms.contains(&room_key),
            c.meta.capabilities.edit,
            c.nsp.clone(),
        ),
        None => return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."),
    };
    if !in_room {
        return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
    }
    if !can_edit {
        return ack_err("forbidden", "이 작품을 편집할 권한이 없어요.");
    }
    let members: Vec<String> = guard
        .rooms
        .get(&room_key)
        .map(|r| r.members.iter().cloned().collect())
        .unwrap_or_default();
    // 웹 클라이언트 `parseStudioLiveGesturePreviewSocketRelay`는 정확히 2개 키(`connectionId`, `preview`)만 허용한다.
    let ev = SioPacket::event(
        &nsp,
        None,
        GESTURE_PREVIEW_EVENT,
        vec![json!({
            "connectionId": conn_id,
            "preview": preview,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), ev, outgoing);
    ack_ok(json!({ "accepted": true }))
}

fn parse_gesture_preview_envelope(value: &Value) -> Option<(String, &Value)> {
    let obj = require_strict_object(value, &["workId", "preview"])?;
    let work_id = safe_str(obj.get("workId"), MAX_WORK_ID_LEN)?;
    let preview = obj.get("preview")?;
    if !validate_preview_payload(preview) {
        return None;
    }
    Some((work_id, preview))
}

fn validate_preview_payload(value: &Value) -> bool {
    let Some(obj) = require_strict_object(
        value,
        &[
            "version",
            "gestureId",
            "pageId",
            "seq",
            "phase",
            "operation",
            "base",
            "renderer",
            "samples",
            "shape",
            "retouch",
        ],
    ) else {
        return false;
    };
    if obj.get("version").and_then(Value::as_u64) != Some(1) {
        return false;
    }
    if safe_str(obj.get("gestureId"), ID_MAX_LEN).is_none()
        || safe_str(obj.get("pageId"), ID_MAX_LEN).is_none()
    {
        return false;
    }
    let Some(seq) = safe_int(obj.get("seq"), 1, MAX_SAFE_INT) else {
        return false;
    };
    let Some(phase) = obj.get("phase").and_then(Value::as_str) else {
        return false;
    };
    let Some(operation) = obj.get("operation").and_then(Value::as_str) else {
        return false;
    };
    if !matches!(phase, "begin" | "append" | "replace" | "end" | "cancel")
        || !matches!(operation, "draw" | "erase" | "shape" | "lasso-fill" | "retouch")
    {
        return false;
    }

    let has_base = obj.contains_key("base");
    let has_renderer = obj.contains_key("renderer");
    let has_samples = obj.contains_key("samples");
    let has_shape = obj.contains_key("shape");
    let has_retouch = obj.contains_key("retouch");

    let base = if has_base {
        let Some(b) = obj.get("base").and_then(validate_base) else {
            return false;
        };
        Some(b)
    } else {
        None
    };
    let renderer = if has_renderer {
        let Some(r) = obj.get("renderer").and_then(validate_renderer) else {
            return false;
        };
        Some(r)
    } else {
        None
    };
    let samples_start = if has_samples {
        let Some(s) = obj.get("samples").and_then(validate_samples) else {
            return false;
        };
        Some(s)
    } else {
        None
    };
    let shape_kind = if has_shape {
        let Some(k) = obj.get("shape").and_then(validate_shape) else {
            return false;
        };
        Some(k)
    } else {
        None
    };
    let retouch_start = if has_retouch {
        let Some(s) = obj.get("retouch").and_then(validate_retouch) else {
            return false;
        };
        Some(s)
    } else {
        None
    };

    let phase_ok = match phase {
        "begin" => {
            if seq != 1 {
                false
            } else if operation == "retouch" {
                matches!(base, Some((true, true)))
                    && retouch_start == Some(0)
                    && !has_renderer
                    && !has_samples
                    && !has_shape
            } else if let Some((kind, mode, has_fill)) = renderer {
                renderer_matches_op(kind, mode, has_fill, operation, shape_kind)
                    && if operation == "shape" {
                        has_shape && !has_samples && !has_retouch
                    } else {
                        samples_start == Some(0) && !has_shape && !has_retouch
                    }
            } else {
                false
            }
        }
        "append" => {
            !has_base
                && !has_renderer
                && !has_shape
                && if operation == "retouch" {
                    has_retouch && !has_samples
                } else {
                    operation != "shape" && has_samples && !has_retouch
                }
        }
        "replace" => {
            operation == "shape" && !has_base && !has_renderer && !has_samples && has_shape && !has_retouch
        }
        "end" | "cancel" => !has_base && !has_renderer && !has_samples && !has_shape && !has_retouch,
        _ => false,
    };
    if !phase_ok {
        return false;
    }
    serde_json::to_vec(value)
        .map(|bytes| bytes.len() <= MAX_BYTES)
        .unwrap_or(false)
}

fn renderer_matches_op(
    kind: &str,
    mode: &str,
    has_fill: bool,
    operation: &str,
    shape_kind: Option<&str>,
) -> bool {
    match operation {
        "draw" => kind == "freehand" && mode == "pen" && !has_fill,
        "erase" => kind == "freehand" && mode == "eraser" && !has_fill,
        "lasso-fill" => kind == "freehand" && mode == "pen" && has_fill,
        "shape" => kind != "freehand" && mode == "pen" && shape_kind == Some(kind),
        _ => false,
    }
}

fn validate_base(value: &Value) -> Option<(bool, bool)> {
    let obj = require_strict_object(value, &["documentGeneration", "targetElementId", "targetRevision"])?;
    safe_int(obj.get("documentGeneration"), 0, MAX_SAFE_INT)?;
    let has_target_el = match obj.get("targetElementId") {
        None => false,
        Some(v) => {
            safe_str(Some(v), ID_MAX_LEN)?;
            true
        }
    };
    let has_target_rev = match obj.get("targetRevision") {
        None => false,
        Some(v) => {
            safe_str(Some(v), ID_MAX_LEN)?;
            true
        }
    };
    Some((has_target_el, has_target_rev))
}

fn validate_renderer(value: &Value) -> Option<(&str, &str, bool)> {
    let obj = require_strict_object(
        value,
        &[
            "kind",
            "mode",
            "stroke",
            "strokeWidth",
            "opacity",
            "fill",
            "brush",
            "brushCatalogId",
            "brushCatalogName",
            "sampleSpacing",
            "blendMode",
            "paintModel",
            "pressureModel",
            "materialPressureModel",
            "materialMinimumDiameterRatio",
            "watercolorPipeline",
            "stampPipeline",
            "brushTip",
            "strokeStyle",
            "shapeParams",
            "sketch",
            "symmetry",
            "brushDynamics",
        ],
    )?;
    let kind = obj.get("kind")?.as_str()?;
    if !DRAW_KINDS.contains(&kind) {
        return None;
    }
    let mode = obj.get("mode")?.as_str()?;
    if !matches!(mode, "pen" | "eraser") {
        return None;
    }
    safe_str(obj.get("stroke"), COLOR_MAX_LEN)?;
    finite_range(obj.get("strokeWidth"), f64::EPSILON, STROKE_WIDTH_MAX)?;
    opt_finite(obj, "opacity", 0.0, 1.0)?;
    let has_fill = opt_safe_str(obj, "fill", COLOR_MAX_LEN)?;
    opt_safe_str(obj, "brush", ID_MAX_LEN)?;
    opt_safe_str(obj, "brushCatalogId", ID_MAX_LEN)?;
    opt_safe_str(obj, "brushCatalogName", ID_MAX_LEN)?;
    opt_finite(obj, "sampleSpacing", 0.0, SAMPLE_SPACING_MAX)?;
    if let Some(v) = obj.get("blendMode") {
        if !BLEND_MODES.contains(&v.as_str()?) {
            return None;
        }
    }
    if let Some(v) = obj.get("paintModel") {
        if !matches!(v.as_str()?, "layered-flow-v1" | "bounded-flow-v2") {
            return None;
        }
    }
    if let Some(v) = obj.get("pressureModel") {
        if !matches!(
            v.as_str()?,
            "linear-full-v1" | "linear-residual-v2" | "linear-residual-path-v3"
        ) {
            return None;
        }
    }
    if let Some(v) = obj.get("materialPressureModel") {
        if v.as_str()? != "canonical-material-v1" {
            return None;
        }
    }
    opt_finite(obj, "materialMinimumDiameterRatio", 0.0, 1.0)?;
    if let Some(v) = obj.get("watercolorPipeline") {
        if v.as_str()? != "causal-walker-v2" {
            return None;
        }
    }
    if let Some(v) = obj.get("stampPipeline") {
        if v.as_str()? != "causal-walker-v2" {
            return None;
        }
    }
    validate_renderer_nested(obj)?;
    Some((kind, mode, has_fill))
}

fn validate_renderer_nested(obj: &Map<String, Value>) -> Option<()> {
    if let Some(tip) = obj.get("brushTip") {
        let t = require_strict_object(tip, &["tiltEnabled", "angleDeg", "roundness"])?;
        t.get("tiltEnabled")?.as_bool()?;
        finite_range(t.get("angleDeg"), -360.0, 360.0)?;
        finite_range(t.get("roundness"), 0.01, 1.0)?;
    }
    if let Some(style) = obj.get("strokeStyle") {
        let s = require_strict_object(style, &["dash", "lineCap", "arrowStart", "arrowEnd"])?;
        if !matches!(
            s.get("dash")?.as_str()?,
            "solid" | "dash" | "longDash" | "dot" | "dashDot" | "sparse"
        ) || !matches!(s.get("lineCap")?.as_str()?, "butt" | "round" | "square")
            || !matches!(s.get("arrowStart")?.as_str()?, "none" | "arrow" | "dot")
            || !matches!(s.get("arrowEnd")?.as_str()?, "none" | "arrow" | "dot")
        {
            return None;
        }
    }
    if let Some(sp) = obj.get("shapeParams") {
        let p = require_strict_object(sp, &["starPoints", "starInnerRatio", "polygonSides", "cornerRadius"])?;
        safe_int(p.get("starPoints"), 3, 12)?;
        finite_range(p.get("starInnerRatio"), 0.1, 0.9)?;
        safe_int(p.get("polygonSides"), 3, 12)?;
        finite_range(p.get("cornerRadius"), 0.0, 120.0)?;
    }
    if let Some(sk) = obj.get("sketch") {
        let s = require_strict_object(sk, &["enabled", "roughness", "bowing", "fillStyle"])?;
        s.get("enabled")?.as_bool()?;
        finite_range(s.get("roughness"), 0.5, 3.0)?;
        finite_range(s.get("bowing"), 0.0, 6.0)?;
        if !matches!(
            s.get("fillStyle")?.as_str()?,
            "hachure" | "solid" | "cross-hatch" | "zigzag"
        ) {
            return None;
        }
    }
    if let Some(sym) = obj.get("symmetry") {
        let s = require_strict_object(sym, &["type", "centerX", "centerY", "radialCount"])?;
        let sym_type = s.get("type")?.as_str()?;
        if !matches!(
            sym_type,
            "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval"
        ) {
            return None;
        }
        finite_range(s.get("centerX"), -COORD_MAGNITUDE, COORD_MAGNITUDE)?;
        finite_range(s.get("centerY"), -COORD_MAGNITUDE, COORD_MAGNITUDE)?;
        let radial = matches!(sym_type, "radial" | "kaleidoscope" | "silk");
        if radial != s.contains_key("radialCount") {
            return None;
        }
        if radial {
            safe_int(s.get("radialCount"), 1, 32)?;
        }
    }
    if let Some(dyn_cfg) = obj.get("brushDynamics") {
        let d = require_strict_object(
            dyn_cfg,
            &[
                "version",
                "presetId",
                "seed",
                "fallbackPressure",
                "minimumDiameterRatio",
                "spacingRatio",
                "scatterRatio",
            ],
        )?;
        if d.get("version").and_then(Value::as_u64) != Some(1) {
            return None;
        }
        if !matches!(d.get("presetId")?.as_str()?, "ink-particle" | "airbrush" | "dry-media") {
            return None;
        }
        safe_int(d.get("seed"), 0, BRUSH_SEED_MAX)?;
        finite_range(d.get("fallbackPressure"), 0.0, 1.0)?;
        opt_finite(d, "minimumDiameterRatio", 0.0, 1.0)?;
        for (key, lo, hi) in [("spacingRatio", 0.01, 16.0), ("scatterRatio", 0.0, 16.0)] {
            if let Some(val) = d.get(key) {
                if !val.is_null() {
                    finite_range(Some(val), lo, hi)?;
                }
            }
        }
    }
    Some(())
}

fn validate_samples(value: &Value) -> Option<u64> {
    let obj = require_strict_object(
        value,
        &[
            "startIndex",
            "points",
            "pressures",
            "tiltXs",
            "tiltYs",
            "twists",
            "speeds",
            "tangentialPressures",
            "altitudeAngles",
            "azimuthAngles",
            "contactWidths",
            "contactHeights",
            "sampleTimeOffsets",
        ],
    )?;
    let start_index = safe_int(obj.get("startIndex"), 0, MAX_SAMPLES_PER_GESTURE)?;
    let points = obj.get("points")?.as_array()?;
    if points.len() < 2 || points.len() > MAX_SAMPLES_PER_MESSAGE * 2 || points.len() % 2 != 0 {
        return None;
    }
    for p in points {
        finite_range(Some(p), -COORD_MAGNITUDE, COORD_MAGNITUDE)?;
    }
    let sample_count = points.len() / 2;
    if start_index.saturating_add(sample_count as u64) > MAX_SAMPLES_PER_GESTURE {
        return None;
    }
    for &(key, lo, hi) in SAMPLE_CHANNELS {
        let Some(ch) = obj.get(key) else {
            continue;
        };
        let arr = ch.as_array()?;
        if arr.len() != sample_count || arr.is_empty() || arr.len() > MAX_SAMPLES_PER_MESSAGE {
            return None;
        }
        let mut prev: Option<f64> = None;
        for v in arr {
            let num = finite_range(Some(v), lo, hi)?;
            if key == "sampleTimeOffsets" && prev.is_some_and(|p| num < p) {
                return None;
            }
            prev = Some(num);
        }
    }
    Some(start_index)
}

fn validate_shape(value: &Value) -> Option<&str> {
    let obj = require_strict_object(value, &["kind", "x0", "y0", "x1", "y1"])?;
    let kind = obj.get("kind")?.as_str()?;
    if !SHAPE_KINDS.contains(&kind) {
        return None;
    }
    for key in ["x0", "y0", "x1", "y1"] {
        finite_range(obj.get(key), -COORD_MAGNITUDE, COORD_MAGNITUDE)?;
    }
    Some(kind)
}

fn validate_retouch(value: &Value) -> Option<u64> {
    let obj = require_strict_object(value, &["tool", "startIndex", "points", "radiusNorm", "strength"])?;
    if obj.get("tool")?.as_str()? != "smudge" {
        return None;
    }
    let start_index = safe_int(obj.get("startIndex"), 0, MAX_SAMPLES_PER_GESTURE)?;
    let points = obj.get("points")?.as_array()?;
    if points.len() < 2 || points.len() > MAX_SAMPLES_PER_MESSAGE * 2 || points.len() % 2 != 0 {
        return None;
    }
    for p in points {
        finite_range(Some(p), 0.0, 1.0)?;
    }
    if start_index.saturating_add((points.len() / 2) as u64) > MAX_SAMPLES_PER_GESTURE {
        return None;
    }
    finite_range(obj.get("radiusNorm"), f64::EPSILON, RETOUCH_RADIUS_NORM_MAX)?;
    finite_range(obj.get("strength"), 0.0, 1.0)?;
    Some(start_index)
}

fn safe_str(value: Option<&Value>, max_len: usize) -> Option<String> {
    let s = value?.as_str()?;
    let len = utf16_len(s);
    if len == 0 || len > max_len || s != s.trim() || has_control_char(s) || contains_forbidden_resource_uri(s) {
        return None;
    }
    Some(s.to_string())
}

fn opt_safe_str(obj: &Map<String, Value>, key: &str, max_len: usize) -> Option<bool> {
    match obj.get(key) {
        None => Some(false),
        Some(v) => {
            safe_str(Some(v), max_len)?;
            Some(true)
        }
    }
}

fn finite_range(value: Option<&Value>, lo: f64, hi: f64) -> Option<f64> {
    let num = value?.as_f64()?;
    if !num.is_finite() || num < lo || num > hi {
        return None;
    }
    Some(num)
}

fn opt_finite(obj: &Map<String, Value>, key: &str, lo: f64, hi: f64) -> Option<()> {
    if let Some(v) = obj.get(key) {
        finite_range(Some(v), lo, hi)?;
    }
    Some(())
}

fn safe_int(value: Option<&Value>, lo: u64, hi: u64) -> Option<u64> {
    let n = value?.as_u64()?;
    (n >= lo && n <= hi).then_some(n)
}

fn contains_forbidden_resource_uri(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    for scheme in [b"http:".as_slice(), b"https:", b"data:", b"blob:", b"file:", b"javascript:"] {
        let mut search_from = 0;
        while let Some(rel) = find_subslice(&bytes[search_from..], scheme) {
            let idx = search_from + rel;
            let boundary_ok = idx == 0 || !is_word_byte(bytes[idx - 1]);
            if boundary_ok {
                return true;
            }
            search_from = idx + 1;
        }
    }
    let mut search_from = 0;
    while let Some(rel) = find_subslice(&bytes[search_from..], b"url") {
        let idx = search_from + rel;
        let boundary_ok = idx == 0 || !is_word_byte(bytes[idx - 1]);
        if boundary_ok {
            let mut cursor = idx + 3;
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if bytes.get(cursor) == Some(&b'(') {
                return true;
            }
        }
        search_from = idx + 1;
    }
    false
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}
