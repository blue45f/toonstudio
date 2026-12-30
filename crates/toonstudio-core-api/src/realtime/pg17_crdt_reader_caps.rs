#![forbid(unsafe_code)]
//! `StudioCrdtService` 필수 `requiredReaderCapabilities` 추출·강제 모듈.
//!
//! `bg3d-sixpass-bundle.v1`, `bg3d-sixpass-bundle.v2`, `legacy-pigment-preservation.v1`과
//! `STUDIO_AUTHORING_READER_CAPABILITIES` 정본 순서(13종)를 Yjs v1 구조체(삭제된 undo 이력 및
//! 미해결 인과 항목 `key == None` 포함)에서 추출한다.
//! `studio-public-draft-projection.v1`는 `creator_works.doc` JSON 키에 존재하므로 여기서는
//! 정본 상수 순서만 유지하고 CRDT 맵에서는 방출하지 않는다(NestJS `studioAuthoringCrdtReaders`와 동일).

use std::collections::BTreeSet;

use serde_json::Value;

use super::crdt_state::CrdtStoreError;
use super::pg17_crdt_guards::{DocIndex, RootChain, STUDIO_BG3D_BUNDLE_REVISIONS_ROOT};
use crate::realtime::yjs_protocol_v1::{ItemContent, Lib0Any, YjsUpdate};

pub const STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY: &str = "bg3d-sixpass-bundle.v1";
pub const STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY: &str = "bg3d-sixpass-bundle.v2";
pub const STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY: &str = "legacy-pigment-preservation.v1";

pub const STUDIO_PROCEDURAL_SVG_CAPABILITY: &str = "procedural-svg.v1";
pub const STUDIO_AUTHORING_GEOMETRY_CAPABILITY: &str = "authoring-geometry.v1";
pub const STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY: &str = "studio-crdt-text-layout-v1";
pub const STUDIO_COMPOSITE_FOLDER_CAPABILITY: &str = "layer-composite-folder.v1";
pub const STUDIO_CRDT_LETTERING_CAPABILITY: &str = "studio-crdt-lettering-v1";
pub const STUDIO_CRDT_TEXT_BOX_CAPABILITY: &str = "studio-crdt-text-box-v1";
pub const STUDIO_PRINT_GUIDE_CAPABILITY: &str = "print-guide.v1";
pub const STUDIO_CRDT_PAGE_GRADE_CAPABILITY: &str = "studio-crdt-page-grade-v1";
pub const STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY: &str = "studio-crdt-stroke-fill-rule-v1";
pub const STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY: &str = "studio-public-draft-projection.v1";

/// `packages/contracts/src/studio-authoring-reader.ts`의 정본 순서.
pub const STUDIO_AUTHORING_READER_CAPABILITIES: [&str; 10] = [
    STUDIO_PROCEDURAL_SVG_CAPABILITY,
    STUDIO_AUTHORING_GEOMETRY_CAPABILITY,
    STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY,
    STUDIO_COMPOSITE_FOLDER_CAPABILITY,
    STUDIO_CRDT_LETTERING_CAPABILITY,
    STUDIO_CRDT_TEXT_BOX_CAPABILITY,
    STUDIO_PRINT_GUIDE_CAPABILITY,
    STUDIO_CRDT_PAGE_GRADE_CAPABILITY,
    STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY,
    STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
];

/// `apps/api/src/modules/creator/studio-bg3d-reader-capability.ts`의 정본 순서.
pub const STUDIO_READER_CAPABILITIES: [&str; 13] = [
    STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY,
    STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY,
    STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY,
    STUDIO_PROCEDURAL_SVG_CAPABILITY,
    STUDIO_AUTHORING_GEOMETRY_CAPABILITY,
    STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY,
    STUDIO_COMPOSITE_FOLDER_CAPABILITY,
    STUDIO_CRDT_LETTERING_CAPABILITY,
    STUDIO_CRDT_TEXT_BOX_CAPABILITY,
    STUDIO_PRINT_GUIDE_CAPABILITY,
    STUDIO_CRDT_PAGE_GRADE_CAPABILITY,
    STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY,
    STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
];

const PRESERVED_DRAW_FIELDS: [&str; 8] = [
    "legacyPigmentArchive",
    "psdGroupId",
    "psdRasterSourceId",
    "psdSource",
    "psdFolderPath",
    "colorizeMask",
    "colorizeMaskEnabled",
    "linked3dCorrection",
];
const PRESERVED_DRAW_STROKE_VERSION: u64 = 7;
const STUDIO_PRINT_FRAME_MAX_COUNT: usize = 2;
const STUDIO_PRINT_FRAME_MAX_PIXELS: f64 = 100_000.0;

const TEXT_LAYOUT_KEYS: [&str; 8] = [
    "wrapInBox",
    "flowInsideCircle",
    "flowInsideTriangle",
    "flowEllipseHeight",
    "flowShapeId",
    "baselineShift",
    "dominantBaseline",
    "alignmentBaseline",
];
const LETTERING_KEYS: [&str; 8] = [
    "flowShiftX",
    "flowShiftY",
    "paintOrder",
    "glyphOffsets",
    "sfxPresetId",
    "rangeFormats",
    "extraTailAnchorIds",
    "extraTailAnchorPoints",
];
const TEXT_BOX_KEYS: [&str; 7] = [
    "textBackgroundEnabled",
    "textBackgroundColor",
    "textBackgroundAlpha",
    "textBackgroundPaddingPx",
    "textHorizontalRatio",
    "textVerticalRatio",
    "dynamicText",
];

pub(crate) fn enforce_reader_capabilities(
    required: &[String],
    provided: &[String],
) -> Result<(), CrdtStoreError> {
    if required.is_empty() {
        return Ok(());
    }
    if required.iter().any(|cap| !provided.iter().any(|p| p == cap)) {
        return Err(CrdtStoreError::ReaderUpgradeRequired(required.to_vec()));
    }
    Ok(())
}

/// 문서에 기록된(삭제된 undo 이력 및 미해결 인과 항목 포함) 모든 필수 reader capability를 추출한다.
pub(crate) fn extract_required_reader_capabilities(update: &YjsUpdate) -> Vec<String> {
    let index = DocIndex::build(update);
    let mut required: BTreeSet<&'static str> = BTreeSet::new();
    for item in index.items_iter() {
        match index.resolve_root_chain(item) {
            RootChain::Root { root, key } if root == STUDIO_BG3D_BUNDLE_REVISIONS_ROOT => {
                if key.is_some() {
                    required.insert(STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY);
                    if bg3d_revision_requires_v2(&item.content) {
                        required.insert(STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY);
                    }
                }
            }
            RootChain::NestedInRoot {
                root: "strokes",
                key,
            } => {
                if key == Some("fillRule") {
                    required.insert(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
                }
                inspect_stroke_preserved_pigment(key, &item.content, &mut required);
            }
            RootChain::Root { root, key }
                if root.starts_with("studio-page:")
                    || root.starts_with("scene-element:")
                    || root.starts_with("layer-group:") =>
            {
                inspect_authoring_entry(key, &item.content, &mut required);
            }
            RootChain::Unresolved { key } => {
                inspect_stroke_preserved_pigment(key, &item.content, &mut required);
                inspect_authoring_entry(key, &item.content, &mut required);
            }
            _ => {}
        }
    }
    STUDIO_READER_CAPABILITIES
        .iter()
        .filter(|cap| required.contains(*cap))
        .map(|cap| (*cap).to_owned())
        .collect()
}

fn bg3d_revision_requires_v2(content: &ItemContent) -> bool {
    let vals = extract_guard_values(content);
    if vals.is_empty() {
        return true;
    }
    vals.iter().any(|val| match val {
        GuardVal::Str(raw) => match serde_json::from_str::<Value>(raw) {
            Ok(Value::Object(map)) => map.get("version").and_then(Value::as_u64) != Some(1),
            _ => true,
        },
        GuardVal::Obj(entries) => {
            let versions: Vec<&GuardVal> = entries
                .iter()
                .filter(|(k, _)| k == "version")
                .map(|(_, v)| v)
                .collect();
            versions.is_empty() || versions.iter().any(|v| v.as_exact_u64() != Some(1))
        }
        _ => true,
    })
}

fn inspect_stroke_preserved_pigment(
    key: Option<&str>,
    content: &ItemContent,
    required: &mut BTreeSet<&'static str>,
) {
    let vals = extract_guard_values(content);
    if key == Some("payloadVersion")
        && vals
            .iter()
            .any(|v| v.as_exact_u64() == Some(PRESERVED_DRAW_STROKE_VERSION))
    {
        required.insert(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY);
    }
    if (key == Some("extensions") || key.is_none()) && vals.iter().any(has_preserved_draw_fields) {
        required.insert(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY);
    }
}

fn inspect_authoring_entry(
    key: Option<&str>,
    content: &ItemContent,
    required: &mut BTreeSet<&'static str>,
) {
    if let Some(cap) = lettering_reader_for_key(key) {
        required.insert(cap);
    }
    if matches!(key, Some("base:proceduralSvg" | "prop:proceduralSvg")) {
        required.insert(STUDIO_PROCEDURAL_SVG_CAPABILITY);
    }
    if matches!(
        key,
        Some("base:canvasW" | "prop:canvasW" | "base:editableFrame" | "prop:editableFrame")
    ) {
        required.insert(STUDIO_AUTHORING_GEOMETRY_CAPABILITY);
    }
    if matches!(
        key,
        Some("base:compositePath" | "prop:compositePath" | "unset:compositePath")
    ) {
        required.insert(STUDIO_COMPOSITE_FOLDER_CAPABILITY);
    }
    if matches!(
        key,
        Some("base:printFrames" | "prop:printFrames" | "unset:printFrames")
    ) {
        required.insert(STUDIO_PRINT_GUIDE_CAPABILITY);
    }
    if matches!(key, Some("base:grade" | "prop:grade" | "unset:grade")) {
        required.insert(STUDIO_CRDT_PAGE_GRADE_CAPABILITY);
    }
    if key == Some("fillRule") {
        required.insert(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
    }
    for val in extract_guard_values(content) {
        if matches!(key, Some("base:points" | "prop:points"))
            && matches!(&val, GuardVal::Arr(items) if items.len() != 8)
        {
            required.insert(STUDIO_AUTHORING_GEOMETRY_CAPABILITY);
        }
        if matches!(key, Some("base:drawingAssist" | "prop:drawingAssist") | None)
            && drawing_assist_requires_print_guide(&val)
        {
            required.insert(STUDIO_PRINT_GUIDE_CAPABILITY);
        }
        if key.is_none() && is_studio_print_frames(&val) {
            required.insert(STUDIO_PRINT_GUIDE_CAPABILITY);
        }
        if key.is_none() && matches!(&val, GuardVal::Str(s) if s == "evenodd") {
            required.insert(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
        }
        if key.is_none() && is_procedural_svg_generator_marker(&val) {
            required.insert(STUDIO_PROCEDURAL_SVG_CAPABILITY);
        }
    }
}

fn lettering_reader_for_key(key: Option<&str>) -> Option<&'static str> {
    let raw = key?;
    let prop = raw
        .strip_prefix("base:")
        .or_else(|| raw.strip_prefix("prop:"))
        .or_else(|| raw.strip_prefix("unset:"))?;
    if TEXT_LAYOUT_KEYS.contains(&prop) {
        Some(STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY)
    } else if LETTERING_KEYS.contains(&prop) {
        Some(STUDIO_CRDT_LETTERING_CAPABILITY)
    } else if TEXT_BOX_KEYS.contains(&prop) {
        Some(STUDIO_CRDT_TEXT_BOX_CAPABILITY)
    } else {
        None
    }
}

enum GuardVal {
    Undefined,
    Null,
    Int { negative: bool, magnitude: u64 },
    Float(f64),
    Str(String),
    Arr(Vec<GuardVal>),
    Obj(Vec<(String, GuardVal)>),
    Other,
}

impl GuardVal {
    fn from_any(v: &Lib0Any) -> Self {
        match v {
            Lib0Any::Undefined => Self::Undefined,
            Lib0Any::Null => Self::Null,
            Lib0Any::Int {
                negative,
                magnitude,
            } => Self::Int {
                negative: *negative,
                magnitude: *magnitude,
            },
            Lib0Any::Float32(bits) => Self::Float(f64::from(f32::from_bits(*bits))),
            Lib0Any::Float64(bits) => Self::Float(f64::from_bits(*bits)),
            Lib0Any::String(s) => Self::Str(s.clone()),
            Lib0Any::Array(items) => Self::Arr(items.iter().map(Self::from_any).collect()),
            Lib0Any::Object(entries) => Self::Obj(
                entries
                    .iter()
                    .map(|(k, val)| (k.clone(), Self::from_any(val)))
                    .collect(),
            ),
            Lib0Any::Bool(_) | Lib0Any::BigInt64(_) | Lib0Any::Bytes(_) => Self::Other,
        }
    }

    fn from_json(v: Value) -> Self {
        match v {
            Value::Null => Self::Null,
            Value::Number(n) => {
                if let Some(u) = n.as_u64() {
                    Self::Int {
                        negative: false,
                        magnitude: u,
                    }
                } else if let Some(i) = n.as_i64() {
                    Self::Int {
                        negative: true,
                        magnitude: i.unsigned_abs(),
                    }
                } else {
                    n.as_f64().map(Self::Float).unwrap_or(Self::Other)
                }
            }
            Value::String(s) => Self::Str(s),
            Value::Array(items) => Self::Arr(items.into_iter().map(Self::from_json).collect()),
            Value::Object(map) => Self::Obj(
                map.into_iter()
                    .map(|(k, val)| (k, Self::from_json(val)))
                    .collect(),
            ),
            Value::Bool(_) => Self::Other,
        }
    }

    fn as_exact_u64(&self) -> Option<u64> {
        match self {
            Self::Int {
                negative: false,
                magnitude,
            } => Some(*magnitude),
            Self::Float(f) if f.is_finite() && f.fract() == 0.0 && *f >= 0.0 => Some(*f as u64),
            _ => None,
        }
    }

    fn as_f64_num(&self) -> Option<f64> {
        match self {
            Self::Int {
                negative,
                magnitude,
            } => Some(if *negative {
                -(*magnitude as f64)
            } else {
                *magnitude as f64
            }),
            Self::Float(f) if f.is_finite() => Some(*f),
            _ => None,
        }
    }
}

fn extract_guard_values(content: &ItemContent) -> Vec<GuardVal> {
    match content {
        ItemContent::Any(items) => items.iter().map(GuardVal::from_any).collect(),
        ItemContent::Json(items) => items
            .iter()
            .filter_map(|raw| {
                if raw == "undefined" {
                    Some(GuardVal::Undefined)
                } else {
                    serde_json::from_str::<Value>(raw)
                        .ok()
                        .map(GuardVal::from_json)
                }
            })
            .collect(),
        ItemContent::String(s) => vec![GuardVal::Str(s.clone())],
        _ => Vec::new(),
    }
}

fn object_get<'a>(entries: &'a [(String, GuardVal)], key: &str) -> Option<&'a GuardVal> {
    entries.iter().rev().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn has_preserved_draw_fields(val: &GuardVal) -> bool {
    let GuardVal::Obj(entries) = val else {
        return false;
    };
    entries
        .iter()
        .any(|(k, _)| PRESERVED_DRAW_FIELDS.contains(&k.as_str()))
}

fn drawing_assist_requires_print_guide(val: &GuardVal) -> bool {
    let GuardVal::Obj(root) = val else {
        return false;
    };
    let Some(GuardVal::Obj(advanced)) = object_get(root, "advanced") else {
        return false;
    };
    let Some(GuardVal::Arr(rulers)) = object_get(advanced, "rulers") else {
        return false;
    };
    rulers.iter().any(|ruler| {
        let GuardVal::Obj(fields) = ruler else {
            return false;
        };
        matches!(object_get(fields, "type"), Some(GuardVal::Str(t)) if t == "concentric")
            && !matches!(object_get(fields, "ellipse"), None | Some(GuardVal::Undefined))
    })
}

fn is_procedural_svg_generator_marker(val: &GuardVal) -> bool {
    let GuardVal::Obj(fields) = val else {
        return false;
    };
    object_get(fields, "generatorVersion").and_then(GuardVal::as_exact_u64) == Some(1)
        && matches!(
            object_get(fields, "kind"),
            Some(GuardVal::Str(k)) if matches!(k.as_str(), "bubble" | "merged-bubble" | "character")
        )
}

fn has_exact_keys(entries: &[(String, GuardVal)], expected: &[&str]) -> bool {
    let unique: BTreeSet<&str> = entries.iter().map(|(k, _)| k.as_str()).collect();
    unique.len() == expected.len() && expected.iter().all(|k| unique.contains(k))
}

fn is_print_frame_box(val: &GuardVal) -> bool {
    let GuardVal::Obj(fields) = val else {
        return false;
    };
    if !has_exact_keys(fields, &["x", "y", "width", "height"]) {
        return false;
    }
    let (Some(x), Some(y), Some(w), Some(h)) = (
        object_get(fields, "x").and_then(GuardVal::as_f64_num),
        object_get(fields, "y").and_then(GuardVal::as_f64_num),
        object_get(fields, "width").and_then(GuardVal::as_f64_num),
        object_get(fields, "height").and_then(GuardVal::as_f64_num),
    ) else {
        return false;
    };
    (-STUDIO_PRINT_FRAME_MAX_PIXELS..=STUDIO_PRINT_FRAME_MAX_PIXELS).contains(&x)
        && (-STUDIO_PRINT_FRAME_MAX_PIXELS..=STUDIO_PRINT_FRAME_MAX_PIXELS).contains(&y)
        && (w > 0.0 && w <= STUDIO_PRINT_FRAME_MAX_PIXELS)
        && (h > 0.0 && h <= STUDIO_PRINT_FRAME_MAX_PIXELS)
}

fn is_studio_print_frames(val: &GuardVal) -> bool {
    let GuardVal::Arr(items) = val else {
        return false;
    };
    if items.is_empty() || items.len() > STUDIO_PRINT_FRAME_MAX_COUNT {
        return false;
    }
    items.iter().all(|item| {
        let GuardVal::Obj(fields) = item else {
            return false;
        };
        if !has_exact_keys(fields, &["trim", "bleed", "inner"]) {
            return false;
        }
        let Some(trim) = object_get(fields, "trim") else {
            return false;
        };
        let Some(bleed) = object_get(fields, "bleed").and_then(GuardVal::as_f64_num) else {
            return false;
        };
        let inner_ok = match object_get(fields, "inner") {
            Some(GuardVal::Null) => true,
            Some(other) => is_print_frame_box(other),
            None => false,
        };
        is_print_frame_box(trim)
            && (0.0..=STUDIO_PRINT_FRAME_MAX_PIXELS).contains(&bleed)
            && inner_ok
    })
}
