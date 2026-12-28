#![forbid(unsafe_code)]
//! `studio-brush-material-program-contract.ts` + `studio-legacy-pigment-archive.ts` +
//! `studio-linked-3d-correction.ts` 1:1 Rust 포트.

use std::collections::BTreeSet;

use crate::realtime::sio::room_types::{has_control_char, utf16_len};

use super::doc_model::YVal;
use super::primitives::{
    has_only_json_keys, is_exact_json_object, is_hex_color_6, is_negative_zero,
    is_safe_integer_val, is_sha256_prefixed,
};

pub const STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION: i64 = 6;
pub const STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION: i64 = 7;

const LEGACY_PIGMENT_ELEMENT_EXT_KEYS: &[&str] = &[
    "psdGroupId",
    "psdRasterSourceId",
    "psdSource",
    "psdFolderPath",
    "colorizeMask",
    "colorizeMaskEnabled",
    "linked3dCorrection",
];

const LEGACY_PIGMENT_STROKE_EXT_KEYS: &[&str] = &[
    "smartShape",
    "stamp",
    "stampPipeline",
    "watercolorPipeline",
    "name",
    "hidden",
    "locked",
    "noClip",
    "frameClipId",
    "lockAspect",
    "groupId",
    "clipBelow",
    "alphaLocked",
    "maskSrc",
    "maskEnabled",
    "layerRole",
    "layerColor",
    "emeresSourceId",
    "brushEnginePrograms",
    "legacyPigmentArchive",
    "pressureModel",
    "paperModel",
    "outlineStroke",
    "inkInput",
    "materialPressureModel",
    "materialMinimumDiameterRatio",
    "paintModel",
    "wetPaperEnvironment",
    "eraseWithBrush",
    "psdGroupId",
    "psdRasterSourceId",
    "psdSource",
    "psdFolderPath",
    "colorizeMask",
    "colorizeMaskEnabled",
    "linked3dCorrection",
];

fn is_material_provider_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 128
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'.' || *c == b'-')
}

fn is_material_node_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 80
        && b[0].is_ascii_lowercase()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn is_prog_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 64
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn is_valid_material_runtime(v: &YVal) -> bool {
    if is_exact_json_object(v, &["version", "fallbackPolicy", "licenseProfile", "bindings"])
        .is_none()
        || v.obj_get("version").and_then(is_safe_integer_val) != Some(1)
        || v.obj_get("fallbackPolicy").and_then(YVal::as_str) != Some("none")
        || !matches!(
            v.obj_get("licenseProfile").and_then(YVal::as_str),
            Some("permissive-only" | "source-available" | "noncommercial-full")
        )
    {
        return false;
    }
    let Some(bindings) = v.obj_get("bindings").and_then(YVal::as_array) else {
        return false;
    };
    if bindings.is_empty() || bindings.len() > 64 {
        return false;
    }
    let mut binding_keys = BTreeSet::new();
    let mut node_owners = BTreeSet::new();
    for b in bindings {
        if is_exact_json_object(
            b,
            &["providerId", "version", "license", "rights", "execution", "nodeIds"],
        )
        .is_none()
        {
            return false;
        }
        let (Some(pid), Some(ver), Some(lic), Some(rights), Some(exec), Some(nids)) = (
            b.obj_get("providerId").and_then(YVal::as_str),
            b.obj_get("version").and_then(YVal::as_str),
            b.obj_get("license").and_then(YVal::as_str),
            b.obj_get("rights").and_then(YVal::as_str),
            b.obj_get("execution").and_then(YVal::as_str),
            b.obj_get("nodeIds").and_then(YVal::as_array),
        ) else {
            return false;
        };
        if !is_material_provider_id(pid)
            || ver.trim().is_empty()
            || utf16_len(ver) > 128
            || lic.trim().is_empty()
            || utf16_len(lic) > 192
            || !matches!(
                rights,
                "internal" | "permissive" | "copyleft" | "noncommercial" | "private-grant"
            )
            || !matches!(exec, "native" | "compatibility-adapter")
            || nids.is_empty()
            || nids.len() > 64
            || !binding_keys.insert(format!("{pid}:{exec}"))
        {
            return false;
        }
        let mut local_ids = BTreeSet::new();
        for nid in nids {
            let Some(s) = nid.as_str() else {
                return false;
            };
            if !is_material_node_id(s) || !local_ids.insert(s) || !node_owners.insert(s) {
                return false;
            }
        }
    }
    true
}

fn is_canonical_material_program(v: &YVal) -> bool {
    let Some(version) = v.obj_get("version").and_then(is_safe_integer_val) else {
        return false;
    };
    let expected_keys: &[&str] = match version {
        1 => &["version", "seed", "tuning", "slots", "input"],
        2 => &["version", "seed", "tuning", "slots", "input", "runtime"],
        _ => return false,
    };
    if is_exact_json_object(v, expected_keys).is_none()
        || !v
            .obj_get("seed")
            .and_then(is_safe_integer_val)
            .is_some_and(|s| (1..=2_147_483_647).contains(&s))
    {
        return false;
    }
    const TUNING_RANGES: &[(&str, f64, f64)] = &[
        ("size", 1.0, 240.0), ("opacity", 0.0, 1.0), ("flow", 0.0, 1.0), ("spacing", 0.01, 4.0),
        ("stabilization", 0.0, 1.0), ("surfaceTooth", 0.0, 1.0), ("friction", 0.0, 1.0),
        ("absorbency", 0.0, 1.0), ("granulation", 0.0, 1.0), ("edgeDarkening", 0.0, 1.0),
        ("pickup", 0.0, 1.0), ("reservoir", 0.0, 1.0), ("wetness", 0.0, 1.0),
        ("diffusion", 0.0, 1.0), ("advection", 0.0, 1.0), ("evaporation", 0.0, 1.0),
        ("viscosity", 0.0, 1.0), ("plasticity", 0.0, 1.0), ("gravity", -1.0, 1.0),
        ("bristleStrands", 8.0, 128.0), ("bristleIterations", 1.0, 12.0),
        ("particleCount", 16.0, 4096.0), ("reactionRate", 0.0, 1.0), ("patternDensity", 0.0, 1.0),
        ("patternScale", 0.1, 4.0), ("patternJitter", 0.0, 1.0), ("relief", 0.0, 1.0),
        ("gloss", 0.0, 1.0),
    ];
    let Some(tuning) = v.obj_get("tuning") else {
        return false;
    };
    if tuning
        .as_object()
        .is_none_or(|e| e.len() != TUNING_RANGES.len() + 2)
    {
        return false;
    }
    for &(k, min, max) in TUNING_RANGES {
        let Some(n) = tuning.obj_get(k).and_then(YVal::as_f64) else {
            return false;
        };
        if !n.is_finite() || n < min || n > max || (min == 0.0 && is_negative_zero(n)) {
            return false;
        }
    }
    for ck in ["primaryColor", "secondaryColor"] {
        if !tuning
            .obj_get(ck)
            .and_then(YVal::as_str)
            .is_some_and(|c| is_hex_color_6(c, false))
        {
            return false;
        }
    }

    const SLOT_SINGLE: &[&str] = &[
        "input", "motion", "carrier", "tip", "surface", "deposition", "pickup", "pigment",
        "pattern", "output",
    ];
    let Some(slots) = v.obj_get("slots") else {
        return false;
    };
    if slots
        .as_object()
        .is_none_or(|e| e.len() != SLOT_SINGLE.len() + 2)
    {
        return false;
    }
    for &sk in SLOT_SINGLE {
        if !slots
            .obj_get(sk)
            .and_then(YVal::as_str)
            .is_some_and(is_material_node_id)
        {
            return false;
        }
    }
    for ak in ["physics", "finish"] {
        let Some(arr) = slots.obj_get(ak).and_then(YVal::as_array) else {
            return false;
        };
        if arr.len() > 16 {
            return false;
        }
        let mut seen = BTreeSet::new();
        for item in arr {
            let Some(s) = item.as_str() else {
                return false;
            };
            if !is_material_node_id(s) || !seen.insert(s) {
                return false;
            }
        }
    }

    const INPUT_BOOLS: &[&str] = &[
        "predictionPreviewOnly", "palmRejection", "hoverPreview", "tiltEnabled", "audioFeedback",
        "hapticFeedback",
    ];
    const INPUT_RANGES: &[(&str, f64, f64)] = &[
        ("pressureOnset", 0.0, 0.4), ("pressureSaturation", 0.5, 1.0), ("pressureGamma", 0.2, 3.0),
        ("pressureHysteresis", 0.0, 0.2), ("tiltDeadZoneDeg", 0.0, 20.0),
        ("tiltSmoothing", 0.0, 1.0), ("twistSmoothing", 0.0, 1.0),
    ];
    let Some(input) = v.obj_get("input") else {
        return false;
    };
    if input
        .as_object()
        .is_none_or(|e| e.len() != INPUT_BOOLS.len() + INPUT_RANGES.len() + 3)
    {
        return false;
    }
    for &bk in INPUT_BOOLS {
        if input.obj_get(bk).and_then(YVal::as_bool).is_none() {
            return false;
        }
    }
    for &(rk, min, max) in INPUT_RANGES {
        let Some(n) = input.obj_get(rk).and_then(YVal::as_f64) else {
            return false;
        };
        if !n.is_finite() || n < min || n > max || (min == 0.0 && is_negative_zero(n)) {
            return false;
        }
    }
    let opts_ok = matches!(
        input.obj_get("transport").and_then(YVal::as_str),
        Some("auto" | "raw-coalesced" | "move-coalesced" | "move-basic")
    ) && matches!(
        input.obj_get("touchPolicy").and_then(YVal::as_str),
        Some(
            "pen-only"
                | "pen-draw-finger-pan"
                | "pen-draw-two-finger-gesture"
                | "pen-ink-finger-water"
                | "touch-draw"
        )
    ) && matches!(
        input.obj_get("film").and_then(YVal::as_str),
        Some("glass" | "matte" | "paperlike-fine" | "paperlike-rough")
    );
    opts_ok && (version == 1 || v.obj_get("runtime").is_some_and(is_valid_material_runtime))
}

pub fn is_studio_brush_engine_program_wire_value(value: &YVal) -> bool {
    let Some(entries) = value.as_object() else {
        return false;
    };
    if value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
        || !has_only_json_keys(
            entries,
            &["version", "material", "oil", "watercolor", "composition"],
        )
    {
        return false;
    }
    if value
        .obj_get("material")
        .is_some_and(|m| !is_canonical_material_program(m))
    {
        return false;
    }
    if let Some(oil) = value.obj_get("oil") {
        let keys = &["bristlePhysics", "bristleLoadDynamics", "impastoRelief"];
        if is_exact_json_object(oil, keys).is_none()
            || !keys
                .iter()
                .all(|k| oil.obj_get(k).and_then(YVal::as_bool).is_some())
        {
            return false;
        }
    }
    for (key, allowed) in [
        (
            "watercolor",
            &["wetEdgeBloomProgramId", "livingInkBakeProgramId"][..],
        ),
        (
            "composition",
            &[
                "motion", "carrier", "tip", "surface", "deposition", "pigment", "pickup",
                "physics", "pattern", "feedback", "output",
            ][..],
        ),
    ] {
        if let Some(rec) = value.obj_get(key) {
            let Some(rec_entries) = rec.as_object() else {
                return false;
            };
            if rec_entries.is_empty()
                || rec_entries.iter().any(|(name, id)| {
                    !allowed.contains(&name.as_str()) || !id.as_str().is_some_and(is_prog_id)
                })
            {
                return false;
            }
        }
    }
    true
}

pub fn has_valid_studio_brush_engine_program_extension(
    version: i64,
    programs: Option<&YVal>,
) -> bool {
    match programs {
        None | Some(YVal::Undefined) => version != STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION,
        Some(p) => {
            (version == STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION
                || version == STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION)
                && is_studio_brush_engine_program_wire_value(p)
        }
    }
}

fn is_archive_id(v: &YVal) -> bool {
    v.as_str()
        .is_some_and(|s| (1..=160).contains(&utf16_len(s)) && !has_control_char(s))
}

fn is_valid_legacy_pigment_archive(v: &YVal) -> bool {
    let Some(entries) = v.as_object() else {
        return false;
    };
    has_only_json_keys(
        entries,
        &[
            "version",
            "sourceElementId",
            "sourceGroupId",
            "sourceIndex",
            "sourceHidden",
        ],
    ) && v.obj_get("version").and_then(is_safe_integer_val) == Some(1)
        && v.obj_get("sourceElementId").is_some_and(is_archive_id)
        && v.obj_get("sourceIndex")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| n >= 0)
        && v.obj_get("sourceGroupId").is_none_or(is_archive_id)
        && v.obj_get("sourceHidden")
            .is_none_or(|b| b.as_bool().is_some())
}

fn is_legacy_pigment_archive_source(
    stroke_type: Option<&str>,
    kind: Option<&str>,
    mode: Option<&str>,
    programs: Option<&YVal>,
) -> bool {
    if stroke_type != Some("draw")
        || kind.unwrap_or("freehand") != "freehand"
        || mode.unwrap_or("pen") != "pen"
    {
        return false;
    }
    let Some(mat) = programs.and_then(|p| p.obj_get("material")) else {
        return false;
    };
    match mat.obj_get("version").and_then(is_safe_integer_val) {
        Some(1) => {
            mat.obj_get("slots")
                .and_then(|s| s.obj_get("pigment"))
                .and_then(YVal::as_str)
                == Some("pigment-mixbox")
        }
        Some(2) => mat
            .obj_get("runtime")
            .and_then(|r| r.obj_get("bindings"))
            .and_then(YVal::as_array)
            .is_some_and(|bindings| {
                bindings
                    .iter()
                    .any(|b| b.obj_get("providerId").and_then(YVal::as_str) == Some("mixbox-js-v2"))
            }),
        _ => false,
    }
}

pub fn has_valid_studio_legacy_pigment_archive_stroke(
    version: i64,
    stroke_type: Option<&str>,
    kind: Option<&str>,
    mode: Option<&str>,
    extensions: Option<&YVal>,
) -> bool {
    let ext_entries = extensions.and_then(YVal::as_object);
    let archive = extensions.and_then(|e| e.obj_get("legacyPigmentArchive"));
    if let Some(a) = archive {
        if version != STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
            || !is_valid_legacy_pigment_archive(a)
        {
            return false;
        }
    }
    let preserves_fields = LEGACY_PIGMENT_ELEMENT_EXT_KEYS
        .iter()
        .any(|k| extensions.and_then(|e| e.obj_get(k)).is_some());
    if version != STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION {
        return !preserves_fields;
    }
    let Some(entries) = ext_entries else {
        return false;
    };
    (archive.is_some() || preserves_fields)
        && has_only_json_keys(entries, LEGACY_PIGMENT_STROKE_EXT_KEYS)
        && (archive.is_none()
            || (extensions
                .and_then(|e| e.obj_get("hidden"))
                .and_then(YVal::as_bool)
                == Some(true)
                && is_legacy_pigment_archive_source(
                    stroke_type,
                    kind,
                    mode,
                    extensions.and_then(|e| e.obj_get("brushEnginePrograms")),
                )))
}

pub fn is_valid_linked_3d_correction_provenance(value: &YVal) -> bool {
    let keys = &[
        "kind",
        "version",
        "bundleId",
        "pass",
        "sourcePassRevision",
        "sourceHash",
        "baseGeometryHash",
        "topologyHash",
        "objectIdentityHash",
        "basePassRootHash",
    ];
    if is_exact_json_object(value, keys).is_none() {
        return false;
    }
    let safe_id = |s: &str| {
        let b = s.as_bytes();
        !b.is_empty()
            && b.len() <= 128
            && b[0].is_ascii_alphanumeric()
            && b[1..]
                .iter()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'~' | b'-'))
            && !matches!(
                s.to_ascii_lowercase().as_str(),
                "__proto__" | "constructor" | "prototype"
            )
    };
    value.obj_get("kind").and_then(YVal::as_str) == Some("toonstudio.linked-3d-correction")
        && value.obj_get("version").and_then(is_safe_integer_val) == Some(1)
        && value.obj_get("pass").and_then(YVal::as_str) == Some("line")
        && value
            .obj_get("bundleId")
            .and_then(YVal::as_str)
            .is_some_and(safe_id)
        && value
            .obj_get("sourcePassRevision")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| n > 0)
        && [
            "sourceHash",
            "baseGeometryHash",
            "topologyHash",
            "objectIdentityHash",
            "basePassRootHash",
        ]
        .iter()
        .all(|k| {
            value
                .obj_get(k)
                .and_then(YVal::as_str)
                .is_some_and(is_sha256_prefixed)
        })
}
