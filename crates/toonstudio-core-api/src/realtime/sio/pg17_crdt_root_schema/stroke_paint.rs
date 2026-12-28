#![forbid(unsafe_code)]
//! `studio-crdt-root-schema-stroke-paint.ts` + `studio-brush-r8-grain-asset-contract.ts` +
//! `studio-ink-input-contract.ts` 1:1 Rust 포트.

use super::doc_model::YVal;
use super::primitives::{is_exact_json_object, is_safe_integer_val, stringify_js_json};
pub use super::stroke_programs::{
    has_valid_studio_brush_engine_program_extension, has_valid_studio_legacy_pigment_archive_stroke,
    is_valid_linked_3d_correction_provenance, STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION,
    STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
};

pub const STUDIO_CRDT_STROKE_SAMPLE_MAX_COUNT: usize = 100_000;
pub const STUDIO_CRDT_STROKE_METADATA_MAX_BYTES: usize = 16 * 1_024;
pub const STUDIO_CRDT_STROKE_WIDTH_MAX: f64 = 8_192.0;

pub const STUDIO_CRDT_LEGACY_STROKE_PAYLOAD_VERSION: i64 = 1;
pub const STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION: i64 = 2;
pub const STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION: i64 = 3;
pub const STUDIO_CRDT_STROKE_PAYLOAD_VERSION: i64 = 4;
pub const STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION: i64 = 5;

pub const STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION: f64 = 65_536.0;
pub const STUDIO_INK_INPUT_V2_MAX_TIME_OFFSET_MS: f64 = 86_400_000.0;
pub const STUDIO_CRDT_MATERIAL_PRESSURE_MODEL: &str = "canonical-material-v1";

pub const STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS: &[&str] = &[
    "points",
    "pressures",
    "tiltXs",
    "tiltYs",
    "twists",
    "speeds",
    "tangentialPressures",
];

pub const STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS: &[&str] = &[
    "altitudeAngles",
    "azimuthAngles",
    "contactWidths",
    "contactHeights",
    "sampleTimeOffsets",
];

pub const STUDIO_CRDT_STROKE_JSON_KEYS: &[&str] = &[
    "gradient",
    "pattern",
    "brushDynamics",
    "brushTip",
    "strokeStyle",
    "shapeParams",
    "sketch",
    "symmetry",
    "extensions",
];

pub const STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS: &[(&str, usize)] = &[
    ("fill", 512),
    ("fillRule", 512),
    ("brush", 512),
    ("blendMode", 512),
    ("brushCatalogId", 160),
    ("brushCatalogName", 120),
];

pub const STUDIO_CRDT_STROKE_RECORD_KEYS: &[&str] = &[
    "id", "pageId", "layerId", "status", "deleted", "payloadVersion", "type", "kind", "mode",
    "stroke", "strokeWidth", "opacity", "sampleSpacing", "fill", "fillRule", "brush", "blendMode",
    "brushCatalogId", "brushCatalogName", "gradient", "pattern", "brushDynamics", "brushTip",
    "strokeStyle", "shapeParams", "sketch", "symmetry", "extensions", "points", "pressures",
    "tiltXs", "tiltYs", "twists", "speeds", "tangentialPressures", "altitudeAngles",
    "azimuthAngles", "contactWidths", "contactHeights", "sampleTimeOffsets",
];

pub const STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES: &[&str] = &[
    "causal-deposit-v3-segmented",
    "causal-deposit-v4-taper-spacing",
];

const STUDIO_CRDT_CAUSAL_PRESSURE_MODELS: &[&str] = &[
    "linear-full-v1",
    "linear-residual-v2",
    "linear-residual-path-v3",
];

const STUDIO_CRDT_LAYERED_FLOW_COMPATIBLE_BRUSH_IDS: &[&str] = &[
    "pen", "fineliner", "ballpoint", "gel-pen", "glass-pen", "ruling-pen", "technical-pen",
    "kneaded-eraser", "marker", "felt-tip", "marker-bold", "alcohol-marker",
];

const STUDIO_CRDT_KNOWN_INCOMPATIBLE_LAYERED_FLOW_BRUSH_IDS: &[&str] = &[
    "pixel-grid-v1", "gpen", "school-pen", "maru-pen", "liner", "mapping-pen", "kaburapen",
    "ink-brush", "airbrush-fine", "pencil-grain", "wash-brush", "calligraphy", "fountain-pen",
    "parallel-pen", "brush-pen", "perfect-ink", "perfect-marker", "highlighter",
    "chisel-highlighter", "pastel-highlighter", "neon", "glow", "soft-glow", "glitter",
    "star-dust", "sparkle-star", "brush", "flat-brush", "watercolor", "ink-wash", "inkwash-pen",
    "inkwash-water-brush", "inkwash-bleed-wash", "inkwash-white-ink", "gouache", "oil", "acrylic",
    "paint-tube", "pastel", "oil-pastel", "ink-particle", "tangent-normal-brush", "airbrush",
    "hard-airbrush", "spray", "splatter", "soft-brush", "dry-media", "crayon", "chalk", "charcoal",
    "pencil", "erodible-pencil", "soft-pencil", "pencil-2b", "pencil-6b", "colored-pencil",
    "screentone", "crosshatch", "sketchpad-tile", "web-multi-agent", "web-gravity-drip",
    "web-soft-cloud", "web-calligraphy-ribbon", "web-scatter-stamp", "web-blend-softener",
    "web-dot-tone", "web-kaleido-ink", "web-fur-strand", "web-radial-burst", "web-spiro-orbit",
    "web-neon-tube", "web-smudge-trail",
];

const STUDIO_CRDT_BOUNDED_FLOW_DYNAMIC_BRUSH_IDS: &[&str] = &[
    "ink-particle", "airbrush", "dry-media", "soft-brush", "spray", "splatter", "hard-airbrush",
    "erodible-pencil", "paint-tube", "tangent-normal-brush", "crayon", "chalk", "charcoal",
    "pastel", "oil-pastel", "sketchpad-tile", "sketchpad-mirror", "sketchpad-soft-marker",
    "web-multi-agent", "web-rough-ink", "web-gravity-drip", "web-soft-cloud",
    "web-calligraphy-ribbon", "web-dash-stitch", "web-scatter-stamp", "web-rainbow-flow",
    "web-lazy-ink", "web-hatch-color", "web-cel-flat", "web-blend-softener", "web-dot-tone",
    "web-kaleido-ink", "web-fur-strand", "web-contour-double", "web-radial-burst",
    "web-mirror-ink", "web-grid-ink", "web-spiro-orbit", "web-zigzag-edge", "web-neon-tube",
    "web-pressure-flat", "web-smudge-trail", "web-cross-hatch-pen", "oil--tube-extrude",
    "oil--knife-edge", "acrylic--polymer-flat", "charcoal--vine-soft",
    "charcoal--compressed-edge", "crayon--wax-scrape", "chalk--klecks-powder",
    "pastel--cake-soft", "oil-pastel--waxy-film", "pencil--erodible-wear",
    "airbrush--klecks-grit", "airbrush--hard-envelope", "spray--equal-area",
    "splatter--burst-cloud", "marker--soft-dynamic", "brush--dry-rake",
    "ink-particle--scatter-cloud", "oil-pastel--wgm-mix",
];

pub fn stroke_payload_supports_continuation(version: i64) -> bool {
    matches!(
        version,
        STUDIO_CRDT_STROKE_PAYLOAD_VERSION
            | STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION
            | STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION
            | STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum R8GrainAdmission {
    Absent,
    Valid,
    Invalid,
}

fn is_r8_asset_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && s.trim() == s
        && b[0].is_ascii_alphanumeric()
        && !matches!(s, "__proto__" | "constructor" | "prototype")
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}

fn canonical_r8_sha256(s: &str) -> Option<String> {
    let hex = s.strip_prefix("sha256:").unwrap_or(s);
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(format!("sha256:{}", hex.to_ascii_lowercase()))
}

pub fn renderer_significant_r8_grain_admission(brush_dynamics: Option<&YVal>) -> R8GrainAdmission {
    let Some(grain) = brush_dynamics.and_then(|bd| bd.obj_get("grain")) else {
        return R8GrainAdmission::Absent;
    };
    if grain.as_object().is_none() {
        return R8GrainAdmission::Absent;
    }
    let Some(source) = grain.obj_get("source") else {
        return R8GrainAdmission::Absent;
    };
    if matches!(source, YVal::Null | YVal::Undefined) {
        return R8GrainAdmission::Absent;
    }
    if is_exact_json_object(source, &["kind", "asset"]).is_none()
        || source.obj_get("kind").and_then(YVal::as_str) != Some("r8-texture-v1")
    {
        return R8GrainAdmission::Invalid;
    }
    let Some(asset) = source.obj_get("asset") else {
        return R8GrainAdmission::Invalid;
    };
    let asset_keys = &[
        "assetId",
        "encodedSha256",
        "decodedSha256",
        "byteLength",
        "mediaType",
        "width",
        "height",
        "channel",
        "encoding",
    ];
    if is_exact_json_object(asset, asset_keys).is_none() {
        return R8GrainAdmission::Invalid;
    }
    let (Some(aid), Some(enc), Some(dec), Some(blen), Some(w), Some(h), Some(ch)) = (
        asset.obj_get("assetId").and_then(YVal::as_str),
        asset
            .obj_get("encodedSha256")
            .and_then(YVal::as_str)
            .and_then(canonical_r8_sha256),
        asset
            .obj_get("decodedSha256")
            .and_then(YVal::as_str)
            .and_then(canonical_r8_sha256),
        asset.obj_get("byteLength").and_then(is_safe_integer_val),
        asset.obj_get("width").and_then(is_safe_integer_val),
        asset.obj_get("height").and_then(is_safe_integer_val),
        asset.obj_get("channel").and_then(YVal::as_str),
    ) else {
        return R8GrainAdmission::Invalid;
    };
    let max_bytes: i64 = 64 * 1_024 * 1_024;
    if !is_r8_asset_id(aid)
        || !(1..=max_bytes).contains(&blen)
        || !(1..=16_384).contains(&w)
        || !(1..=16_384).contains(&h)
        || w.saturating_mul(h) > max_bytes
        || asset.obj_get("mediaType").and_then(YVal::as_str) != Some("image/png")
        || !matches!(ch, "alpha" | "luminance")
        || asset.obj_get("encoding").and_then(YVal::as_str) != Some("r8-unorm")
    {
        return R8GrainAdmission::Invalid;
    }
    let canonical = YVal::Object(vec![
        ("kind".to_owned(), YVal::String("r8-texture-v1".to_owned())),
        (
            "asset".to_owned(),
            YVal::Object(vec![
                ("assetId".to_owned(), YVal::String(aid.to_owned())),
                ("encodedSha256".to_owned(), YVal::String(enc)),
                ("decodedSha256".to_owned(), YVal::String(dec)),
                ("byteLength".to_owned(), YVal::Number(blen as f64)),
                ("mediaType".to_owned(), YVal::String("image/png".to_owned())),
                ("width".to_owned(), YVal::Number(w as f64)),
                ("height".to_owned(), YVal::Number(h as f64)),
                ("channel".to_owned(), YVal::String(ch.to_owned())),
                ("encoding".to_owned(), YVal::String("r8-unorm".to_owned())),
            ]),
        ),
    ]);
    match (stringify_js_json(&canonical), stringify_js_json(source)) {
        (Some(c), Some(raw)) if c == raw => R8GrainAdmission::Valid,
        _ => R8GrainAdmission::Invalid,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InkInputVersion {
    V1,
    V2,
}

pub fn normalize_studio_ink_input_contract(value: &YVal) -> Option<InkInputVersion> {
    let keys = &[
        "kind",
        "version",
        "transport",
        "authoritativeSamples",
        "predictedSamples",
        "privacy",
        "pointerType",
        "pressureSource",
        "channels",
    ];
    is_exact_json_object(value, keys)?;
    let channels = value.obj_get("channels")?;
    let pointer_type = value.obj_get("pointerType")?.as_str()?;
    let pressure_source = value.obj_get("pressureSource")?.as_str()?;
    let shared_ok = value.obj_get("kind")?.as_str() == Some("studio-ink-input-contract")
        && value.obj_get("transport")?.as_str() == Some("pointer-events-level-3-v1")
        && value.obj_get("authoritativeSamples")?.as_str() == Some("coalesced-or-dispatched-v1")
        && value.obj_get("predictedSamples")?.as_str() == Some("preview-only-never-persisted-v1")
        && value.obj_get("privacy")?.as_str() == Some("no-device-identifier-v1")
        && matches!(pointer_type, "pen" | "touch" | "mouse" | "unknown")
        && if pointer_type == "pen" {
            pressure_source == "device-or-browser"
        } else {
            pressure_source == "simulated"
        };
    if !shared_ok {
        return None;
    }
    match value.obj_get("version").and_then(is_safe_integer_val)? {
        1 => {
            is_exact_json_object(
                channels,
                &[
                    "position",
                    "pressure",
                    "orientation",
                    "speed",
                    "tangentialPressure",
                    "timestamps",
                ],
            )?;
            let ok = channels.obj_get("position")?.as_str() == Some("studio-document-px")
                && channels.obj_get("pressure")?.as_str() == Some("normalized-0-1")
                && channels.obj_get("orientation")?.as_str()
                    == Some("pointer-event-degrees-or-neutral")
                && channels.obj_get("speed")?.as_str() == Some("client-css-px-per-ms-derived")
                && channels.obj_get("tangentialPressure")?.as_str()
                    == Some("normalized-minus1-to1-or-neutral")
                && channels.obj_get("timestamps")?.as_str() == Some("not-persisted-v1");
            ok.then_some(InkInputVersion::V1)
        }
        2 => {
            is_exact_json_object(
                channels,
                &[
                    "position",
                    "pressure",
                    "tilt",
                    "altitudeAngle",
                    "azimuthAngle",
                    "twist",
                    "contactGeometry",
                    "speed",
                    "tangentialPressure",
                    "timestamps",
                ],
            )?;
            let ok = channels.obj_get("position")?.as_str() == Some("studio-document-px")
                && channels.obj_get("pressure")?.as_str() == Some("normalized-0-1")
                && channels.obj_get("tilt")?.as_str() == Some("pointer-event-degrees-or-neutral")
                && channels.obj_get("altitudeAngle")?.as_str()
                    == Some("pointer-event-radians-0-pi-over-2-or-neutral")
                && channels.obj_get("azimuthAngle")?.as_str()
                    == Some("pointer-event-radians-0-2pi-or-neutral")
                && channels.obj_get("twist")?.as_str()
                    == Some("pointer-event-degrees-0-360-or-neutral")
                && channels.obj_get("contactGeometry")?.as_str()
                    == Some("pointer-event-css-px-or-neutral")
                && channels.obj_get("speed")?.as_str() == Some("client-css-px-per-ms-derived")
                && channels.obj_get("tangentialPressure")?.as_str()
                    == Some("normalized-minus1-to1-or-neutral")
                && channels.obj_get("timestamps")?.as_str()
                    == Some("authoritative-gesture-relative-ms-v1");
            ok.then_some(InkInputVersion::V2)
        }
        _ => None,
    }
}

pub struct StrokePaintContractInput<'a> {
    pub brush_engine_programs: Option<&'a YVal>,
    pub payload_version: i64,
    pub paint_model: &'a YVal,
    pub kind: Option<&'a YVal>,
    pub mode: Option<&'a YVal>,
    pub brush: Option<&'a YVal>,
    pub sample_spacing: Option<&'a YVal>,
    pub pressure_model: Option<&'a YVal>,
    pub fill: Option<&'a YVal>,
    pub brush_dynamics: Option<&'a YVal>,
    pub stamp_pipeline: Option<&'a YVal>,
    pub watercolor_pipeline: Option<&'a YVal>,
    pub symmetry: Option<&'a YVal>,
}

fn is_layered_flow_brush_compatible(brush: Option<&YVal>) -> bool {
    let Some(b) = brush.and_then(YVal::as_str).filter(|s| !s.is_empty()) else {
        return true;
    };
    if STUDIO_CRDT_LAYERED_FLOW_COMPATIBLE_BRUSH_IDS.contains(&b) {
        return true;
    }
    if STUDIO_CRDT_KNOWN_INCOMPATIBLE_LAYERED_FLOW_BRUSH_IDS.contains(&b) {
        return false;
    }
    if b.contains("--") {
        return b == "gpen--causal-round";
    }
    true
}

fn has_non_identity_symmetry(sym: Option<&YVal>) -> bool {
    match sym {
        None | Some(YVal::Undefined | YVal::Null) => false,
        Some(v) if v.as_object().is_some() => match v.obj_get("type") {
            None | Some(YVal::Undefined) => false,
            Some(YVal::String(s)) if s == "none" => false,
            _ => true,
        },
        _ => true,
    }
}

fn is_bounded_flow_symmetry_compatible(sym: Option<&YVal>) -> bool {
    let Some(v) = sym else {
        return true;
    };
    if matches!(v, YVal::Undefined | YVal::Null) {
        return true;
    }
    if v.as_object().is_none() {
        return false;
    }
    let sym_type = match v.obj_get("type") {
        None | Some(YVal::Undefined) => return true,
        Some(YVal::String(s)) if s == "none" => return true,
        Some(YVal::String(s)) => s.as_str(),
        _ => return false,
    };
    if !matches!(sym_type, "vertical" | "horizontal" | "radial" | "kaleidoscope") {
        return false;
    }
    let centers_ok = v
        .obj_get("centerX")
        .and_then(YVal::as_f64)
        .is_some_and(f64::is_finite)
        && v.obj_get("centerY")
            .and_then(YVal::as_f64)
            .is_some_and(f64::is_finite);
    if !centers_ok {
        return false;
    }
    if matches!(sym_type, "vertical" | "horizontal") {
        return true;
    }
    v.obj_get("radialCount")
        .and_then(is_safe_integer_val)
        .is_some_and(|n| (1..=32).contains(&n))
}

pub fn has_valid_studio_crdt_stroke_paint_contract(input: &StrokePaintContractInput<'_>) -> bool {
    if !has_valid_studio_brush_engine_program_extension(
        input.payload_version,
        input.brush_engine_programs,
    ) {
        return false;
    }
    if input.payload_version != STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION
        && input.payload_version != STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
        && !stroke_payload_supports_continuation(input.payload_version)
    {
        return false;
    }
    let deposit_pipeline = input
        .brush_dynamics
        .and_then(|bd| bd.obj_get("depositPipeline"))
        .and_then(YVal::as_str);
    if deposit_pipeline == Some("causal-deposit-v4-taper-spacing")
        && input.payload_version != STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION
        && input.payload_version != STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION
        && input.payload_version != STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
    {
        return false;
    }
    match renderer_significant_r8_grain_admission(input.brush_dynamics) {
        R8GrainAdmission::Invalid => return false,
        R8GrainAdmission::Valid
            if !stroke_payload_supports_continuation(input.payload_version) =>
        {
            return false;
        }
        _ => {}
    }
    if deposit_pipeline
        .is_some_and(|dp| STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES.contains(&dp))
        && !stroke_payload_supports_continuation(input.payload_version)
    {
        return false;
    }
    let kind_ok = match input.kind {
        None | Some(YVal::Undefined) => true,
        Some(YVal::String(s)) => s == "freehand",
        _ => false,
    };
    let mode_ok = match input.mode {
        None | Some(YVal::Undefined) => true,
        Some(YVal::String(s)) => s == "pen",
        _ => false,
    };
    if !kind_ok || !mode_ok {
        return false;
    }
    let absent_or_null = |opt: Option<&YVal>| matches!(opt, None | Some(YVal::Undefined | YVal::Null));
    if !absent_or_null(input.fill)
        || !absent_or_null(input.stamp_pipeline)
        || !absent_or_null(input.watercolor_pipeline)
    {
        return false;
    }
    let has_causal_geom = input
        .sample_spacing
        .and_then(YVal::as_f64)
        .is_some_and(|n| n.is_finite() && n >= 0.0)
        || input
            .pressure_model
            .and_then(YVal::as_str)
            .is_some_and(|pm| STUDIO_CRDT_CAUSAL_PRESSURE_MODELS.contains(&pm));
    if !has_causal_geom {
        return false;
    }

    match input.paint_model.as_str() {
        Some("layered-flow-v1") => {
            absent_or_null(input.brush_dynamics)
                && !has_non_identity_symmetry(input.symmetry)
                && is_layered_flow_brush_compatible(input.brush)
        }
        Some("bounded-flow-v2") => {
            input
                .brush_dynamics
                .is_some_and(|bd| bd.as_object().is_some())
                && input
                    .brush
                    .and_then(YVal::as_str)
                    .is_some_and(|b| STUDIO_CRDT_BOUNDED_FLOW_DYNAMIC_BRUSH_IDS.contains(&b))
                && is_bounded_flow_symmetry_compatible(input.symmetry)
        }
        _ => false,
    }
}
