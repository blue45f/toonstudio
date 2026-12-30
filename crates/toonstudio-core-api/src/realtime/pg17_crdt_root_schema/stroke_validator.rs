#![forbid(unsafe_code)]
//! `studio-crdt-stroke-root-validator.ts` 및 `strokes`/`stroke-order` 루트 검증 1:1 Rust 포트.

use std::collections::{BTreeMap, BTreeSet};

use super::doc_model::{MaterializedDoc, YMapData, YVal};
use super::primitives::{
    bounded_exact_text, encoded_json_byte_length, finite_number_in_range, has_only_map_keys,
    is_bounded_json_value, is_bounded_studio_crdt_id, is_bounded_studio_crdt_id_val,
    is_safe_integer_val, js_encode_uri_component, STUDIO_CRDT_ACTIVE_ORDER_ENTRY_MAX_COUNT,
    STUDIO_CRDT_COLLECTION_MAX_ENTRIES, STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_SCENE_INDEX_ROOT,
    STUDIO_CRDT_SCENE_ROOT_PREFIX,
};
use super::scene_work_asset::has_valid_studio_psd_metadata_entries;
use super::stroke_paint::{
    has_valid_studio_brush_engine_program_extension, has_valid_studio_crdt_stroke_paint_contract,
    has_valid_studio_legacy_pigment_archive_stroke, is_valid_linked_3d_correction_provenance,
    normalize_studio_ink_input_contract, renderer_significant_r8_grain_admission,
    stroke_payload_supports_continuation, InkInputVersion, R8GrainAdmission,
    StrokePaintContractInput, STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION,
    STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION, STUDIO_CRDT_LEGACY_STROKE_PAYLOAD_VERSION,
    STUDIO_CRDT_MATERIAL_PRESSURE_MODEL, STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION,
    STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES, STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS,
    STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS, STUDIO_CRDT_STROKE_JSON_KEYS,
    STUDIO_CRDT_STROKE_METADATA_MAX_BYTES, STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS,
    STUDIO_CRDT_STROKE_RECORD_KEYS, STUDIO_CRDT_STROKE_SAMPLE_MAX_COUNT,
    STUDIO_CRDT_STROKE_WIDTH_MAX, STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION,
    STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION, STUDIO_INK_INPUT_V2_MAX_TIME_OFFSET_MS,
    STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
};

pub fn validate_stroke_record_root(doc: &MaterializedDoc, id: &str, record: &YMapData) -> bool {
    let Some(payload_version) = record.get("payloadVersion").and_then(is_safe_integer_val) else {
        return false;
    };
    let raw_extensions = record.get("extensions");
    let archive = payload_version == STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
        && raw_extensions
            .and_then(|e| e.obj_get("legacyPigmentArchive"))
            .is_some();

    let version_ok = payload_version == STUDIO_CRDT_LEGACY_STROKE_PAYLOAD_VERSION
        || payload_version == STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION
        || payload_version == STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
        || stroke_payload_supports_continuation(payload_version);
    let mode_ok = (archive && !record.has("mode"))
        || matches!(record.get("mode").and_then(YVal::as_str), Some("pen" | "eraser"));
    let kind_ok = (archive && !record.has("kind"))
        || record
            .get("kind")
            .and_then(|k| bounded_exact_text(k, 80))
            .is_some();
    let Some(stroke_width_val) = record.get("strokeWidth") else {
        return false;
    };
    if !has_only_map_keys(record, STUDIO_CRDT_STROKE_RECORD_KEYS)
        || record.get("id").and_then(YVal::as_str) != Some(id)
        || record
            .get("pageId")
            .and_then(is_bounded_studio_crdt_id_val)
            .is_none()
        || record
            .get("layerId")
            .and_then(is_bounded_studio_crdt_id_val)
            .is_none()
        || !matches!(
            record.get("status").and_then(YVal::as_str),
            Some("drawing" | "finalized")
        )
        || (record.has("deleted") && record.get("deleted").and_then(YVal::as_bool).is_none())
        || !version_ok
        || record.get("type").and_then(YVal::as_str) != Some("draw")
        || !mode_ok
        || !kind_ok
        || record
            .get("stroke")
            .and_then(|s| bounded_exact_text(s, 256))
            .is_none()
        || !finite_number_in_range(stroke_width_val, 0.01, STUDIO_CRDT_STROKE_WIDTH_MAX)
    {
        return false;
    }

    if let Some(op) = record.get("opacity") {
        if !finite_number_in_range(op, 0.0, 1.0) {
            return false;
        }
    }
    if let Some(sp) = record.get("sampleSpacing") {
        if !finite_number_in_range(sp, 0.0, STUDIO_CRDT_STROKE_WIDTH_MAX) {
            return false;
        }
    }
    for &(key, limit) in STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS {
        if let Some(val) = record.get(key) {
            let Some(s) = bounded_exact_text(val, limit) else {
                return false;
            };
            if key == "fillRule" && s != "evenodd" {
                return false;
            }
            if (key == "brushCatalogId" || key == "brushCatalogName") && s.trim() != s {
                return false;
            }
        }
    }
    for &key in STUDIO_CRDT_STROKE_JSON_KEYS {
        if let Some(val) = record.get(key) {
            if val.as_object().is_none() || !is_bounded_json_value(val) {
                return false;
            }
        }
    }

    let extensions = raw_extensions.filter(|v| v.as_object().is_some());
    if let Some(fc) = extensions.and_then(|e| e.obj_get("frameClipId")) {
        if is_bounded_studio_crdt_id_val(fc).is_none() {
            return false;
        }
    }
    let brush_dynamics_val = record.get("brushDynamics");
    let brush_dynamics = brush_dynamics_val.filter(|v| v.as_object().is_some());

    if !has_valid_studio_brush_engine_program_extension(
        payload_version,
        extensions.and_then(|e| e.obj_get("brushEnginePrograms")),
    ) {
        return false;
    }
    if !has_valid_studio_legacy_pigment_archive_stroke(
        payload_version,
        record.get("type").and_then(YVal::as_str),
        record.get("kind").and_then(YVal::as_str),
        record.get("mode").and_then(YVal::as_str),
        extensions,
    ) {
        return false;
    }
    if payload_version == STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION {
        let ext_entries = extensions.and_then(YVal::as_object).unwrap_or(&[]);
        if !has_valid_studio_psd_metadata_entries(ext_entries) {
            return false;
        }
        if let Some(cme) = extensions.and_then(|e| e.obj_get("colorizeMaskEnabled")) {
            if cme.as_bool().is_none() {
                return false;
            }
        }
        if let Some(cm) = extensions.and_then(|e| e.obj_get("colorizeMask")) {
            if cm.as_object().is_none() {
                return false;
            }
        }
        if let Some(l3d) = extensions.and_then(|e| e.obj_get("linked3dCorrection")) {
            if !is_valid_linked_3d_correction_provenance(l3d) {
                return false;
            }
        }
    }

    let has_mat_pressure = extensions
        .and_then(|e| e.obj_get("materialPressureModel"))
        .is_some();
    let has_mat_min_diam = extensions
        .and_then(|e| e.obj_get("materialMinimumDiameterRatio"))
        .is_some();
    let has_dyn_min_diam = brush_dynamics
        .and_then(|bd| bd.obj_get("minimumDiameterRatio"))
        .is_some();
    let deposit_pipeline = brush_dynamics
        .and_then(|bd| bd.obj_get("depositPipeline"))
        .and_then(YVal::as_str);

    if deposit_pipeline == Some("causal-deposit-v4-taper-spacing")
        && payload_version != STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION
        && payload_version != STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION
        && payload_version != STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
    {
        return false;
    }
    let has_segmented = deposit_pipeline
        .is_some_and(|dp| STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES.contains(&dp));
    let r8_admission = renderer_significant_r8_grain_admission(brush_dynamics_val);

    if payload_version != STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
        && !stroke_payload_supports_continuation(payload_version)
        && (has_mat_pressure || has_mat_min_diam || has_dyn_min_diam)
    {
        return false;
    }
    if (payload_version == STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
        || stroke_payload_supports_continuation(payload_version))
        && (has_mat_pressure != has_mat_min_diam
            || (has_mat_pressure
                && extensions
                    .and_then(|e| e.obj_get("materialPressureModel"))
                    .and_then(YVal::as_str)
                    != Some(STUDIO_CRDT_MATERIAL_PRESSURE_MODEL))
            || (has_mat_min_diam
                && !extensions
                    .and_then(|e| e.obj_get("materialMinimumDiameterRatio"))
                    .is_some_and(|v| finite_number_in_range(v, 0.0, 1.0)))
            || (has_dyn_min_diam
                && !brush_dynamics
                    .and_then(|bd| bd.obj_get("minimumDiameterRatio"))
                    .is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))))
    {
        return false;
    }
    if has_segmented && !stroke_payload_supports_continuation(payload_version) {
        return false;
    }
    if r8_admission == R8GrainAdmission::Invalid
        || (r8_admission == R8GrainAdmission::Valid
            && !stroke_payload_supports_continuation(payload_version))
    {
        return false;
    }

    if let Some(paint_model) = extensions.and_then(|e| e.obj_get("paintModel")) {
        if !has_valid_studio_crdt_stroke_paint_contract(&StrokePaintContractInput {
            brush_engine_programs: extensions.and_then(|e| e.obj_get("brushEnginePrograms")),
            payload_version,
            paint_model,
            kind: record.get("kind"),
            mode: record.get("mode"),
            brush: record.get("brush"),
            sample_spacing: record.get("sampleSpacing"),
            pressure_model: extensions.and_then(|e| e.obj_get("pressureModel")),
            fill: record.get("fill"),
            brush_dynamics: brush_dynamics_val,
            stamp_pipeline: extensions.and_then(|e| e.obj_get("stampPipeline")),
            watercolor_pipeline: extensions.and_then(|e| e.obj_get("watercolorPipeline")),
            symmetry: record.get("symmetry"),
        }) {
            return false;
        }
    }

    let ink_input_version = match extensions.and_then(|e| e.obj_get("inkInput")) {
        None | Some(YVal::Undefined) => None,
        Some(raw_ink) => {
            let Some(v) = normalize_studio_ink_input_contract(raw_ink) else {
                return false;
            };
            Some(v)
        }
    };
    let requires_extended_ink = !archive && ink_input_version == Some(InkInputVersion::V2);

    // 메타데이터 바이트 예산(16 KiB) 검증.
    let mut meta_entries: Vec<(String, YVal)> = vec![
        ("version".to_owned(), YVal::Number(payload_version as f64)),
        ("type".to_owned(), YVal::String("draw".to_owned())),
    ];
    if let Some(k) = record.get("kind") {
        meta_entries.push(("kind".to_owned(), k.clone()));
    }
    if let Some(m) = record.get("mode") {
        meta_entries.push(("mode".to_owned(), m.clone()));
    }
    if let Some(s) = record.get("stroke") {
        meta_entries.push(("stroke".to_owned(), s.clone()));
    }
    meta_entries.push(("strokeWidth".to_owned(), stroke_width_val.clone()));
    for key in ["opacity", "sampleSpacing"] {
        if let Some(v) = record.get(key) {
            meta_entries.push((key.to_owned(), v.clone()));
        }
    }
    for &(key, _) in STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS {
        if let Some(v) = record.get(key) {
            meta_entries.push((key.to_owned(), v.clone()));
        }
    }
    for &key in STUDIO_CRDT_STROKE_JSON_KEYS {
        if let Some(v) = record.get(key) {
            meta_entries.push((key.to_owned(), v.clone()));
        }
    }
    let metadata_val = YVal::Object(meta_entries);
    if !encoded_json_byte_length(&metadata_val)
        .is_some_and(|n| n <= STUDIO_CRDT_STROKE_METADATA_MAX_BYTES)
    {
        return false;
    }

    // 샘플 채널 Y.Array 검증.
    let mut sample_arrays: BTreeMap<&str, &[YVal]> = BTreeMap::new();
    for &key in STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS {
        match record.get(key) {
            None if archive && key != "points" => {}
            Some(val) => {
                let Some(arr) = val.as_yarray().and_then(|aid| doc.get_nested_array(aid)) else {
                    return false;
                };
                sample_arrays.insert(key, arr.items());
            }
            None => return false,
        }
    }
    for &key in STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS {
        match record.get(key) {
            None => {
                if requires_extended_ink {
                    return false;
                }
            }
            Some(val) => {
                let Some(arr) = val.as_yarray().and_then(|aid| doc.get_nested_array(aid)) else {
                    return false;
                };
                sample_arrays.insert(key, arr.items());
            }
        }
    }

    let Some(points) = sample_arrays.get("points") else {
        return false;
    };
    if points.len() % 2 != 0 || points.len() / 2 > STUDIO_CRDT_STROKE_SAMPLE_MAX_COUNT {
        return false;
    }
    let sample_count = points.len() / 2;
    for (&key, values) in &sample_arrays {
        if key != "points" && values.len() != sample_count {
            return false;
        }
        let (min, max) = match key {
            "points" => (-STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE),
            "pressures" => (0.0, 1.0),
            "tiltXs" | "tiltYs" => (-90.0, 90.0),
            "twists" => (0.0, 359.0),
            "speeds" => (0.0, 1_000_000.0),
            "tangentialPressures" => (-1.0, 1.0),
            "altitudeAngles" => (0.0, std::f64::consts::FRAC_PI_2),
            "azimuthAngles" => (0.0, std::f64::consts::TAU),
            "contactWidths" | "contactHeights" => (0.0, STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION),
            "sampleTimeOffsets" => (0.0, STUDIO_INK_INPUT_V2_MAX_TIME_OFFSET_MS),
            _ => return false,
        };
        for val in *values {
            if !finite_number_in_range(val, min, max) {
                return false;
            }
            if key == "azimuthAngles" && val.as_f64() == Some(max) {
                return false;
            }
        }
    }
    if let Some(offsets) = sample_arrays.get("sampleTimeOffsets") {
        if requires_extended_ink && sample_count > 0 && offsets[0].as_f64() != Some(0.0) {
            return false;
        }
        for pair in offsets.windows(2) {
            let (Some(a), Some(b)) = (pair[0].as_f64(), pair[1].as_f64()) else {
                return false;
            };
            if b < a {
                return false;
            }
        }
    }
    true
}

pub fn validate_strokes_and_order_roots(doc: &MaterializedDoc) -> bool {
    let strokes_root = match doc.get_map_root("strokes") {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    if let Some(strokes) = strokes_root {
        if strokes.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
            return false;
        }
        for (id, value) in strokes.iter() {
            if !is_bounded_studio_crdt_id(id) {
                return false;
            }
            let Some(record) = value.as_ymap().and_then(|mid| doc.get_nested_map(mid)) else {
                return false;
            };
            if !validate_stroke_record_root(doc, id, record) {
                return false;
            }
        }
    }

    let Some(order_opt) = doc.get_array_root("stroke-order") else {
        return true;
    };
    let Some(order_root) = order_opt else {
        return false;
    };
    if order_root.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
        return false;
    }

    let scene_index_root = match doc.get_map_root(STUDIO_CRDT_SCENE_INDEX_ROOT) {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    let mut active_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut matching_active_coords: BTreeSet<String> = BTreeSet::new();

    for entry_val in order_root.items() {
        let Some(entry) = entry_val.as_ymap().and_then(|mid| doc.get_nested_map(mid)) else {
            return false;
        };
        let stroke_id = entry.get("strokeId");
        let element_id = entry.get("elementId");
        let is_stroke =
            stroke_id.and_then(is_bounded_studio_crdt_id_val).is_some() && element_id.is_none();
        let is_scene =
            element_id.and_then(is_bounded_studio_crdt_id_val).is_some() && stroke_id.is_none();
        if !is_stroke && !is_scene {
            return false;
        }
        let allowed_keys: &[&str] = if is_stroke {
            &["strokeId", "pageId", "layerId", "active"]
        } else {
            &["elementId", "pageId", "layerId", "kind", "active"]
        };
        let Some(entry_page_id) = entry.get("pageId").and_then(is_bounded_studio_crdt_id_val)
        else {
            return false;
        };
        let Some(entry_layer_id) = entry.get("layerId").and_then(is_bounded_studio_crdt_id_val)
        else {
            return false;
        };
        let Some(active) = entry.get("active").and_then(YVal::as_bool) else {
            return false;
        };
        if !has_only_map_keys(entry, allowed_keys)
            || (is_scene && entry.get("kind").and_then(YVal::as_str) != Some("scene"))
        {
            return false;
        }
        let target_id = if is_stroke {
            stroke_id.and_then(YVal::as_str).unwrap_or("")
        } else {
            element_id.and_then(YVal::as_str).unwrap_or("")
        };
        let target_map = if is_stroke {
            strokes_root
                .and_then(|s| s.get(target_id))
                .and_then(YVal::as_ymap)
                .and_then(|mid| doc.get_nested_map(mid))
        } else {
            if !scene_index_root
                .and_then(|idx| idx.get(target_id))
                .and_then(YVal::as_bool)
                .is_some_and(|b| b)
            {
                return false;
            }
            let root_name = format!(
                "{}{}",
                STUDIO_CRDT_SCENE_ROOT_PREFIX,
                js_encode_uri_component(target_id)
            );
            doc.get_map_root(&root_name).flatten()
        };
        let Some(target) = target_map else {
            return false;
        };
        if target.get("id").and_then(YVal::as_str) != Some(target_id) {
            return false;
        }
        if active {
            let count_key = format!("{}:{target_id}", if is_stroke { "stroke" } else { "scene" });
            let count = active_counts.entry(count_key.clone()).or_insert(0);
            *count += 1;
            if *count > STUDIO_CRDT_ACTIVE_ORDER_ENTRY_MAX_COUNT {
                return false;
            }
            if target.get("pageId").and_then(YVal::as_str) == Some(entry_page_id)
                && target.get("layerId").and_then(YVal::as_str) == Some(entry_layer_id)
            {
                matching_active_coords.insert(count_key);
            }
        }
    }

    for count_key in active_counts.keys() {
        if !matching_active_coords.contains(count_key) {
            return false;
        }
    }
    true
}
