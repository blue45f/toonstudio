#![forbid(unsafe_code)]
//! `studio-crdt-root-schema-page-metadata.ts` + `studio-composite-folder.ts` +
//! `studio-print-frame.ts` + `studio-authoring-geometry.ts`(`canvasW`) 1:1 Rust 포트.

use std::collections::BTreeSet;

use crate::realtime::sio::room_types::utf16_len;

use super::doc_model::{MaterializedDoc, YMapData, YVal};
use super::page_rulers::{is_valid_drawing_assist, is_valid_drawing_practice};
use super::primitives::{
    bounded_exact_text, bounded_string, encoded_json_byte_length, finite_number_in_range,
    has_only_json_keys, is_bounded_studio_crdt_id, is_exact_json_object, is_hex_color_6,
    is_lowercase_hex, is_safe_integer_val, js_decode_uri_component, js_encode_uri_component,
    parse_utf16_composite_key, props_map_to_yval, read_reserved_properties, MAX_SAFE_INTEGER_F64,
    STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT, STUDIO_CRDT_LAYER_GROUP_MAX_ENTRIES,
    STUDIO_CRDT_LAYER_GROUP_PAYLOAD_MAX_BYTES, STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
    STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES,
};

pub const STUDIO_CRDT_PAGE_KEYS: &[&str] = &[
    "bg",
    "bgGrad",
    "canvasH",
    "canvasW",
    "name",
    "note",
    "hideMaster",
    "shotType",
    "cameraAngle",
    "drawingAssist",
    "drawingPractice",
    "paperSurface",
    "paperGrainVisible",
    "guideColor",
    "guideLattice",
    "guideAxis",
    "printFrames",
    "layerComps",
    "colorProof",
    "grade",
];

pub const STUDIO_CRDT_LAYER_GROUP_KEYS: &[&str] = &["name", "hidden", "locked", "compositePath"];

const STUDIO_CANVAS_MIN_WIDTH: i64 = 100;
const STUDIO_CANVAS_MAX_WIDTH: i64 = 4_000;
const STUDIO_COMPOSITE_PATH_MAX_DEPTH: usize = 8;
const STUDIO_PRINT_FRAME_MAX_COUNT: usize = 2;
const STUDIO_PRINT_FRAME_MAX_PIXELS: f64 = 100_000.0;

const STUDIO_CRDT_PAPER_GRAIN_KINDS: &[&str] = &[
    "hot-press",
    "cold-press",
    "rough",
    "bristol",
    "washi",
    "kraft",
    "canvas",
    "charcoal",
    "newsprint",
    "pastel-board",
    "cotton-rag",
    "watercolor-block",
    "linen-canvas",
    "marker-pad",
    "manga-paper",
    "toned-tan",
    "toned-gray",
    "sanded-pastel",
    "rice-paper",
    "mulberry",
    "vellum",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StudioCrdtLayerGroupIdentity {
    pub key: String,
    pub page_id: String,
    pub group_id: String,
}

pub fn is_studio_canvas_width(value: &YVal) -> bool {
    is_safe_integer_val(value)
        .is_some_and(|w| (STUDIO_CANVAS_MIN_WIDTH..=STUDIO_CANVAS_MAX_WIDTH).contains(&w))
}

fn is_composite_folder_id(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn is_composite_blend_mode(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 32
        && bytes[0].is_ascii_lowercase()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || *b == b'-')
}

pub fn is_studio_composite_path(value: &YVal) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    if items.is_empty() || items.len() > STUDIO_COMPOSITE_PATH_MAX_DEPTH {
        return false;
    }
    let mut ids = BTreeSet::new();
    for item in items {
        let Some(entries) = item.as_object() else {
            return false;
        };
        let Some(id) = item.obj_get("id").and_then(YVal::as_str) else {
            return false;
        };
        if !is_composite_folder_id(id) || !ids.insert(id) {
            return false;
        }
        for (k, v) in entries {
            let ok = match k.as_str() {
                "id" => true,
                "blendMode" => v.as_str().is_some_and(is_composite_blend_mode),
                "opacity" => finite_number_in_range(v, 0.0, 1.0),
                "clipBelow" => v.as_bool().is_some(),
                _ => false,
            };
            if !ok {
                return false;
            }
        }
    }
    true
}

pub fn is_valid_studio_crdt_layer_group_property(property: &str, value: &YVal) -> bool {
    match property {
        "name" => bounded_exact_text(value, 512).is_some(),
        "hidden" | "locked" => value.as_bool().is_some(),
        "compositePath" => is_studio_composite_path(value),
        _ => true,
    }
}

fn is_valid_paper_surface(value: &YVal) -> bool {
    if is_exact_json_object(value, &["kind", "seed"]).is_none() {
        return false;
    }
    let Some(kind) = value.obj_get("kind").and_then(YVal::as_str) else {
        return false;
    };
    let Some(seed) = value.obj_get("seed").and_then(is_safe_integer_val) else {
        return false;
    };
    STUDIO_CRDT_PAPER_GRAIN_KINDS.contains(&kind) && (0..=0xffff_ffff_i64).contains(&seed)
}

fn is_layer_comp_text(v: &YVal) -> Option<&str> {
    let s = bounded_string(v, 160)?;
    (!s.is_empty()).then_some(s)
}

fn is_valid_layer_comp_states(value: &YVal, is_layer: bool) -> bool {
    let Some(entries) = value.as_object() else {
        return false;
    };
    if entries.len() > 10_000 {
        return false;
    }
    let allowed: &[&str] = if is_layer {
        &["layerId", "visible", "opacity", "blendMode", "groupId"]
    } else {
        &["groupId", "visible"]
    };
    let id_field = if is_layer { "layerId" } else { "groupId" };
    entries.iter().all(|(id, state)| {
        let Some(state_entries) = state.as_object() else {
            return false;
        };
        if id.is_empty()
            || utf16_len(id) > 160
            || id.contains('\0')
            || !has_only_json_keys(state_entries, allowed)
            || state.obj_get(id_field).and_then(YVal::as_str) != Some(id.as_str())
            || state.obj_get("visible").and_then(YVal::as_bool).is_none()
        {
            return false;
        }
        if !is_layer {
            return true;
        }
        state
            .obj_get("opacity")
            .is_some_and(|o| finite_number_in_range(o, 0.0, 1.0))
            && state
                .obj_get("blendMode")
                .is_none_or(|b| bounded_string(b, 80).is_some())
            && state
                .obj_get("groupId")
                .is_none_or(|g| is_layer_comp_text(g).is_some())
    })
}

fn is_valid_layer_comps(value: &YVal) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    if items.len() > 64 {
        return false;
    }
    let allowed = &["id", "name", "createdAt", "notes", "layerStates", "groupStates"];
    let mut ids = BTreeSet::new();
    for comp in items {
        let Some(entries) = comp.as_object() else {
            return false;
        };
        if !has_only_json_keys(entries, allowed) {
            return false;
        }
        let Some(id) = comp.obj_get("id").and_then(is_layer_comp_text) else {
            return false;
        };
        if !ids.insert(id)
            || comp.obj_get("name").and_then(is_layer_comp_text).is_none()
            || comp
                .obj_get("createdAt")
                .and_then(is_safe_integer_val)
                .is_none_or(|n| n < 0 || (n as f64) > MAX_SAFE_INTEGER_F64)
            || comp
                .obj_get("notes")
                .is_some_and(|n| bounded_string(n, 8_192).is_none())
            || !comp
                .obj_get("layerStates")
                .is_some_and(|s| is_valid_layer_comp_states(s, true))
            || comp
                .obj_get("groupStates")
                .is_some_and(|s| !is_valid_layer_comp_states(s, false))
        {
            return false;
        }
    }
    encoded_json_byte_length(value).is_some_and(|n| n <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES)
}

fn is_valid_base64_pattern(s: &str) -> bool {
    let bytes = s.as_bytes();
    if !bytes.len().is_multiple_of(4) {
        return false;
    }
    let pad = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let body = &bytes[..bytes.len() - pad];
    body.iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b'+' || *b == b'/')
}

fn is_valid_color_proof(value: &YVal) -> bool {
    if is_exact_json_object(value, &["version", "sourceSpace", "intent", "profile"]).is_none()
        || value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
        || value.obj_get("sourceSpace").and_then(YVal::as_str) != Some("srgb")
        || value.obj_get("intent").and_then(YVal::as_str) != Some("media-relative")
    {
        return false;
    }
    let Some(profile) = value.obj_get("profile") else {
        return false;
    };
    if is_exact_json_object(profile, &["name", "base64", "sha256", "embeddingAuthorized"]).is_none()
    {
        return false;
    }
    profile
        .obj_get("name")
        .and_then(|n| bounded_string(n, 128))
        .is_some_and(|s| !s.is_empty())
        && profile
            .obj_get("base64")
            .and_then(YVal::as_str)
            .is_some_and(|s| (176..=5_464).contains(&s.len()) && is_valid_base64_pattern(s))
        && profile
            .obj_get("sha256")
            .and_then(YVal::as_str)
            .is_some_and(|s| is_lowercase_hex(s, 64))
        && profile.obj_get("embeddingAuthorized").and_then(YVal::as_bool) == Some(true)
}

fn is_valid_page_grade(value: &YVal) -> bool {
    let keys = &[
        "brightness",
        "contrast",
        "saturation",
        "hue",
        "sepia",
        "grayscale",
        "vignette",
    ];
    if is_exact_json_object(value, keys).is_none() {
        return false;
    }
    value.obj_get("brightness").is_some_and(|v| finite_number_in_range(v, 0.2, 2.0))
        && value.obj_get("contrast").is_some_and(|v| finite_number_in_range(v, 0.2, 2.0))
        && value.obj_get("saturation").is_some_and(|v| finite_number_in_range(v, 0.0, 3.0))
        && value.obj_get("hue").is_some_and(|v| finite_number_in_range(v, -180.0, 180.0))
        && value.obj_get("sepia").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
        && value.obj_get("grayscale").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
        && value.obj_get("vignette").is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
}

fn is_print_frame_box(v: &YVal) -> bool {
    if is_exact_json_object(v, &["x", "y", "width", "height"]).is_none() {
        return false;
    }
    let pos_ok = |key: &str| {
        v.obj_get(key).is_some_and(|n| {
            finite_number_in_range(n, -STUDIO_PRINT_FRAME_MAX_PIXELS, STUDIO_PRINT_FRAME_MAX_PIXELS)
        })
    };
    let dim_ok = |key: &str| {
        v.obj_get(key)
            .and_then(YVal::as_f64)
            .is_some_and(|n| n.is_finite() && n > 0.0 && n <= STUDIO_PRINT_FRAME_MAX_PIXELS)
    };
    pos_ok("x") && pos_ok("y") && dim_ok("width") && dim_ok("height")
}

pub fn is_studio_print_frames(value: &YVal) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    if items.is_empty() || items.len() > STUDIO_PRINT_FRAME_MAX_COUNT {
        return false;
    }
    items.iter().all(|item| {
        if is_exact_json_object(item, &["trim", "bleed", "inner"]).is_none() {
            return false;
        }
        let trim_ok = item.obj_get("trim").is_some_and(is_print_frame_box);
        let bleed_ok = item
            .obj_get("bleed")
            .is_some_and(|b| finite_number_in_range(b, 0.0, STUDIO_PRINT_FRAME_MAX_PIXELS));
        let inner_ok = match item.obj_get("inner") {
            Some(YVal::Null) => true,
            Some(other) => is_print_frame_box(other),
            None => false,
        };
        trim_ok && bleed_ok && inner_ok
    })
}

pub fn is_valid_studio_crdt_page_setting(property: &str, value: &YVal) -> bool {
    match property {
        "drawingAssist" => is_valid_drawing_assist(value),
        "drawingPractice" => is_valid_drawing_practice(value),
        "paperSurface" => is_valid_paper_surface(value),
        "paperGrainVisible" => value.as_bool().is_some(),
        "guideColor" => value.as_str().is_some_and(|s| is_hex_color_6(s, false)),
        "guideLattice" => matches!(value.as_str(), Some("isometric" | "hex")),
        "guideAxis" => matches!(value.as_str(), Some("both" | "horizontal" | "vertical")),
        "printFrames" => is_studio_print_frames(value),
        "layerComps" => is_valid_layer_comps(value),
        "colorProof" => is_valid_color_proof(value),
        "grade" => is_valid_page_grade(value),
        _ => true,
    }
}

pub fn parse_studio_crdt_layer_group_key(key: &str) -> Option<StudioCrdtLayerGroupIdentity> {
    let (page_id, group_id) = parse_utf16_composite_key(key)?;
    if !is_bounded_studio_crdt_id(&page_id)
        || !is_bounded_studio_crdt_id(&group_id)
        || group_id == "page-root"
    {
        return None;
    }
    Some(StudioCrdtLayerGroupIdentity {
        key: key.to_owned(),
        page_id,
        group_id,
    })
}

pub fn canonical_reserved_layer_group_key(
    root_name: &str,
) -> Option<StudioCrdtLayerGroupIdentity> {
    let encoded = root_name.strip_prefix(STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX)?;
    if encoded.is_empty() {
        return None;
    }
    let key = js_decode_uri_component(encoded)?;
    if js_encode_uri_component(&key) != encoded {
        return None;
    }
    parse_studio_crdt_layer_group_key(&key)
}

pub fn validate_page_root(id: &str, record: &YMapData) -> bool {
    const METADATA_KEYS: &[&str] = &["id", "payloadVersion", "deleted"];
    if record.get("id").and_then(YVal::as_str) != Some(id)
        || record.get("payloadVersion").and_then(is_safe_integer_val) != Some(1)
        || (record.has("deleted") && record.get("deleted").and_then(YVal::as_bool).is_none())
    {
        return false;
    }
    let Some(props) = read_reserved_properties(record, STUDIO_CRDT_PAGE_KEYS, METADATA_KEYS) else {
        return false;
    };
    if props.get("bg").and_then(|v| bounded_string(v, 512)).is_none()
        || !props
            .get("canvasH")
            .is_some_and(|v| finite_number_in_range(v, 1.0, STUDIO_CRDT_MAX_COORDINATE))
        || props.get("canvasW").is_some_and(|cw| !is_studio_canvas_width(cw))
    {
        return false;
    }
    match props.get("bgGrad") {
        Some(YVal::Null) => {}
        Some(YVal::Array(colors))
            if colors.len() <= 32 && colors.iter().all(|c| bounded_string(c, 512).is_some()) => {}
        _ => return false,
    }
    for (key, limit) in [
        ("name", 512),
        ("note", 8_192),
        ("shotType", 512),
        ("cameraAngle", 512),
    ] {
        if props
            .get(key)
            .is_some_and(|val| bounded_string(val, limit).is_none())
        {
            return false;
        }
    }
    if props
        .get("hideMaster")
        .is_some_and(|hm| hm.as_bool().is_none())
    {
        return false;
    }
    for (key, value) in record.iter() {
        if !key.starts_with("unset:") {
            let prop_name = key.split_once(':').map_or(key, |(_, rest)| rest);
            if !is_valid_studio_crdt_page_setting(prop_name, value) {
                return false;
            }
        }
    }
    let envelope = YVal::Object(vec![
        ("version".to_owned(), YVal::Number(1.0)),
        ("props".to_owned(), props_map_to_yval(&props)),
    ]);
    encoded_json_byte_length(&envelope).is_some_and(|n| n <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES)
}

pub fn validate_layer_group_root(
    identity: &StudioCrdtLayerGroupIdentity,
    record: &YMapData,
) -> bool {
    const METADATA_KEYS: &[&str] = &["id", "pageId", "payloadVersion", "deleted"];
    if record.get("id").and_then(YVal::as_str) != Some(identity.group_id.as_str())
        || record.get("pageId").and_then(YVal::as_str) != Some(identity.page_id.as_str())
        || record.get("payloadVersion").and_then(is_safe_integer_val) != Some(1)
        || (record.has("deleted") && record.get("deleted").and_then(YVal::as_bool).is_none())
        || record.get("unset:name").and_then(YVal::as_bool) == Some(true)
    {
        return false;
    }
    for (key, value) in record.iter() {
        if METADATA_KEYS.contains(&key) || key.starts_with("unset:") {
            continue;
        }
        let prop_name = key.split_once(':').map_or(key, |(_, rest)| rest);
        if !is_valid_studio_crdt_layer_group_property(prop_name, value) {
            return false;
        }
    }
    let Some(props) =
        read_reserved_properties(record, STUDIO_CRDT_LAYER_GROUP_KEYS, METADATA_KEYS)
    else {
        return false;
    };
    if props.get("name").and_then(|v| bounded_exact_text(v, 512)).is_none() {
        return false;
    }
    let envelope = YVal::Object(vec![
        ("version".to_owned(), YVal::Number(1.0)),
        ("props".to_owned(), props_map_to_yval(&props)),
    ]);
    encoded_json_byte_length(&envelope)
        .is_some_and(|n| n <= STUDIO_CRDT_LAYER_GROUP_PAYLOAD_MAX_BYTES)
}

pub fn validate_tracked_layer_group_roots(doc: &MaterializedDoc) -> bool {
    let mut tracked_keys = BTreeSet::new();
    if let Some(root_opt) = doc.get_map_root(STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT) {
        let Some(root) = root_opt else {
            return false;
        };
        if root.len() > STUDIO_CRDT_LAYER_GROUP_MAX_ENTRIES {
            return false;
        }
        for (key, active) in root.iter() {
            let Some(identity) = parse_studio_crdt_layer_group_key(key) else {
                return false;
            };
            if active.as_bool() != Some(true) {
                return false;
            }
            let root_name = format!(
                "{}{}",
                STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
                js_encode_uri_component(key)
            );
            let Some(Some(record)) = doc.get_map_root(&root_name) else {
                return false;
            };
            if !validate_layer_group_root(&identity, record) {
                return false;
            }
            tracked_keys.insert(key.to_owned());
        }
    }
    let mut dynamic_count = 0usize;
    for root_name in doc.root_names() {
        if !root_name.starts_with(STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX) {
            continue;
        }
        dynamic_count += 1;
        if dynamic_count > STUDIO_CRDT_LAYER_GROUP_MAX_ENTRIES {
            return false;
        }
        let Some(identity) = canonical_reserved_layer_group_key(root_name) else {
            return false;
        };
        if !tracked_keys.contains(&identity.key) {
            return false;
        }
        let Some(Some(record)) = doc.get_map_root(root_name) else {
            return false;
        };
        if !validate_layer_group_root(&identity, record) {
            return false;
        }
    }
    true
}
