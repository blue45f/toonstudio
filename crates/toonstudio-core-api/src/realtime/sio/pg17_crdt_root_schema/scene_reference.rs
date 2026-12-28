#![forbid(unsafe_code)]
//! `reference` 장면 요소(소재 참조, BG3D 이미지 참조, 필터 마스크 교차 검증, PSD 메타데이터,
//! `snapshot_studio_work_asset_references`) 1:1 Rust 포트.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use crate::realtime::sio::room_types::is_valid_rfc_uuid;
use crate::routes::studio_raster_asset::crdt_refs::RESERVED_SURFACES_ROOT;

use super::doc_model::{MaterializedDoc, YVal};
use super::primitives::{
    bounded_exact_text, bounded_string, finite_number_in_range, has_only_json_keys,
    is_bounded_studio_crdt_id, is_bounded_studio_crdt_id_val, is_exact_json_object,
    is_lowercase_hex, is_safe_integer_val, is_sha256_prefixed, js_encode_uri_component,
    read_reserved_properties, STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_SCENE_INDEX_ROOT,
    STUDIO_CRDT_SCENE_ROOT_PREFIX,
};
use super::procedural_lettering::{is_valid_procedural_svg_source, parse_procedural_svg_source_uri};
use super::work_asset_filters::{
    is_valid_studio_work_asset_element, is_valid_work_asset_structured_edit, scalar_filter_range,
    STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS, STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES,
    STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS, STUDIO_WORK_ASSET_TYPES,
};

const STUDIO_FILTER_MASK_SURFACE_ID_PREFIX: &str = "filter-mask:v1:";
const STUDIO_FILTER_MASK_SURFACE_TILE_SIZE: i64 = 1_024;
const STUDIO_FILTER_MASK_SURFACE_MAX_EDGE: i64 = 4_096;

pub const SCENE_METADATA_KEYS: &[&str] =
    &["id", "pageId", "layerId", "payloadVersion", "type", "deleted"];

pub const STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS: &[&str] =
    &["filterMaskSurfaceId", "filterMaskEnabled"];

pub const STUDIO_BG3D_IMAGE_PROPERTIES: &[&str] = &[
    "src",
    "bg3dLtBundleReference",
    "bg3dLtBundleId",
    "bg3dLtRole",
    "bg3dLtRenderMode",
    "blendMode",
];

const STUDIO_BG3D_SIX_PASS_ROLES: &[&str] = &[
    "color",
    "tone",
    "shadow",
    "depth",
    "texture-line",
    "main-line",
];

const STUDIO_BG3D_SIX_PASS_IMAGE_BLEND_MODES: &[&str] = &[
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

pub fn reference_allowed_keys() -> Vec<&'static str> {
    let mut v = vec![
        "elementType",
        "x",
        "y",
        "width",
        "height",
        "rotation",
        "frameClipId",
        "opacity",
    ];
    v.extend_from_slice(STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS);
    v.extend_from_slice(STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS);
    for &(k, _, _) in STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES {
        v.push(k);
    }
    v.extend_from_slice(STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS);
    v.extend_from_slice(STUDIO_BG3D_IMAGE_PROPERTIES);
    v.push("proceduralSvg");
    v
}

pub fn is_studio_crdt_scene_type(value: &str) -> bool {
    matches!(
        value,
        "text" | "bubble" | "sticker" | "frame" | "focusLines" | "speedLines" | "reference"
    )
}

pub fn is_valid_legacy_studio_crdt_reference_type(value: &YVal) -> Option<&str> {
    let s = bounded_exact_text(value, 160)?;
    (s != "draw" && !is_studio_crdt_scene_type(s)).then_some(s)
}

pub fn is_studio_filter_mask_surface_id_str(s: &str) -> bool {
    let Some(uuid) = s.strip_prefix(STUDIO_FILTER_MASK_SURFACE_ID_PREFIX) else {
        return false;
    };
    is_valid_rfc_uuid(uuid) && uuid.bytes().all(|b| !b.is_ascii_uppercase())
}

pub fn is_studio_filter_mask_surface_id(value: &YVal) -> Option<&str> {
    let s = value.as_str()?;
    is_studio_filter_mask_surface_id_str(s).then_some(s)
}

fn is_studio_filter_mask_reference_props(props: &BTreeMap<String, YVal>) -> bool {
    let mut found_id = false;
    for (k, v) in props {
        match k.as_str() {
            "filterMaskSurfaceId" => {
                if is_studio_filter_mask_surface_id(v).is_none() {
                    return false;
                }
                found_id = true;
            }
            "filterMaskEnabled" => {
                if v.as_bool().is_none() {
                    return false;
                }
            }
            _ => return false,
        }
    }
    found_id
}

fn is_studio_bg3d_safe_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 128
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'~' | b'-'))
}

fn parse_bg3d_artifact_uri(s: &str) -> Option<String> {
    let hex = s.strip_prefix("bg3d-lt-artifact://sha256/")?;
    is_lowercase_hex(hex, 64).then(|| format!("sha256:{hex}"))
}

fn bg3d_source_hash(v: &YVal) -> Option<String> {
    let s = v.as_str()?;
    if let Some(h) = parse_bg3d_artifact_uri(s) {
        return Some(h);
    }
    let cas = s.strip_prefix("studio-opfs-cas:")?;
    is_sha256_prefixed(cas).then(|| cas.to_owned())
}

struct Bg3dImageRef<'a> {
    bundle_id: &'a str,
    role: &'a str,
    element_id: &'a str,
}

fn parse_bg3d_image_ref(v: &YVal) -> Option<Bg3dImageRef<'_>> {
    let keys = &[
        "kind",
        "bundleId",
        "renderRevisionId",
        "manifestHash",
        "role",
        "elementId",
    ];
    is_exact_json_object(v, keys)?;
    if v.obj_get("kind")?.as_str() != Some("bg3d-sixpass-bundle") {
        return None;
    }
    let role = v.obj_get("role")?.as_str()?;
    if !STUDIO_BG3D_SIX_PASS_ROLES.contains(&role)
        || !v
            .obj_get("manifestHash")?
            .as_str()
            .is_some_and(is_sha256_prefixed)
    {
        return None;
    }
    let bundle_id = v.obj_get("bundleId")?.as_str()?;
    let rev_id = v.obj_get("renderRevisionId")?.as_str()?;
    let element_id = v.obj_get("elementId")?.as_str()?;
    (is_studio_bg3d_safe_id(bundle_id)
        && is_studio_bg3d_safe_id(rev_id)
        && is_studio_bg3d_safe_id(element_id))
    .then_some(Bg3dImageRef {
        bundle_id,
        role,
        element_id,
    })
}

fn is_valid_bg3d_image_reference_candidate(property: &str, value: &YVal) -> Option<bool> {
    match property {
        "bg3dLtBundleReference" => Some(parse_bg3d_image_ref(value).is_some()),
        "bg3dLtBundleId" => Some(value.as_str().is_some_and(is_studio_bg3d_safe_id)),
        "bg3dLtRole" => Some(
            value
                .as_str()
                .is_some_and(|r| STUDIO_BG3D_SIX_PASS_ROLES.contains(&r)),
        ),
        "bg3dLtRenderMode" => Some(value.as_str() == Some("separated")),
        "blendMode" => Some(
            value
                .as_str()
                .is_some_and(|m| STUDIO_BG3D_SIX_PASS_IMAGE_BLEND_MODES.contains(&m)),
        ),
        "src" => Some(bg3d_source_hash(value).is_some()),
        _ => None,
    }
}

fn has_valid_bg3d_image_reference_props(
    id: &str,
    props: &BTreeMap<String, YVal>,
) -> Option<bool> {
    let has_marker = [
        "bg3dLtBundleReference",
        "bg3dLtBundleId",
        "bg3dLtRole",
        "bg3dLtRenderMode",
    ]
    .iter()
    .any(|k| props.contains_key(*k))
        || props
            .get("src")
            .and_then(YVal::as_str)
            .is_some_and(|s| s.starts_with("bg3d-lt-artifact:"));
    if !has_marker {
        return None;
    }
    let Some(r) = props
        .get("bg3dLtBundleReference")
        .and_then(parse_bg3d_image_ref)
    else {
        return Some(false);
    };
    let src_val = props.get("src");
    let src_ok = src_val.and_then(bg3d_source_hash).is_some()
        && (r.role == "main-line"
            || src_val
                .and_then(YVal::as_str)
                .and_then(parse_bg3d_artifact_uri)
                .is_some());
    if r.element_id != id
        || props.get("elementType").and_then(YVal::as_str) != Some("image")
        || props.get("bg3dLtBundleId").and_then(YVal::as_str) != Some(r.bundle_id)
        || props.get("bg3dLtRole").and_then(YVal::as_str) != Some(r.role)
        || props.get("bg3dLtRenderMode").and_then(YVal::as_str) != Some("separated")
        || !src_ok
        || !props
            .get("blendMode")
            .and_then(YVal::as_str)
            .is_some_and(|m| STUDIO_BG3D_SIX_PASS_IMAGE_BLEND_MODES.contains(&m))
    {
        return Some(false);
    }
    let mut edit = BTreeMap::new();
    let mut mask = BTreeMap::new();
    for (k, v) in props {
        if k == "elementType" || STUDIO_BG3D_IMAGE_PROPERTIES.contains(&k.as_str()) {
            continue;
        }
        if STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS.contains(&k.as_str()) {
            mask.insert(k.clone(), v.clone());
            continue;
        }
        edit.insert(k.clone(), v.clone());
    }
    let mask_ok = mask.is_empty() || is_studio_filter_mask_reference_props(&mask);
    Some(mask_ok && is_valid_studio_work_asset_element(id, "image", &edit))
}

fn filter_mask_props(props: &BTreeMap<String, YVal>) -> BTreeMap<String, YVal> {
    let mut out = BTreeMap::new();
    for &k in STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS {
        if let Some(v) = props.get(k) {
            out.insert(k.to_owned(), v.clone());
        }
    }
    out
}

pub fn has_topology_studio_crdt_reference_props(props: &BTreeMap<String, YVal>) -> bool {
    if props.len() == 1
        && props
            .get("elementType")
            .and_then(is_valid_legacy_studio_crdt_reference_type)
            .is_some()
    {
        return true;
    }
    if props.get("elementType").and_then(YVal::as_str) != Some("image") || props.len() <= 1 {
        return false;
    }
    if props.keys().any(|k| {
        k != "elementType"
            && k != "hidden"
            && k != "frameClipId"
            && !STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS.contains(&k.as_str())
    }) || props.get("hidden").is_some_and(|h| h.as_bool().is_none())
    {
        return false;
    }
    let mask = filter_mask_props(props);
    mask.is_empty() || is_studio_filter_mask_reference_props(&mask)
}

fn is_studio_procedural_svg_reference(props: &BTreeMap<String, YVal>, element_id: &str) -> bool {
    let Some(uri_id) = props.get("src").and_then(parse_procedural_svg_source_uri) else {
        return false;
    };
    props.get("elementType").and_then(YVal::as_str) == Some("image")
        && uri_id == element_id
        && props
            .get("proceduralSvg")
            .is_some_and(is_valid_procedural_svg_source)
        && ![
            "bg3dLtBundleReference",
            "bg3dLtBundleId",
            "bg3dLtRole",
            "bg3dLtRenderMode",
        ]
        .iter()
        .any(|k| props.contains_key(*k))
}

pub fn is_valid_work_asset_reference_candidate(property: &str, value: &YVal) -> bool {
    if property == "proceduralSvg" {
        return is_valid_procedural_svg_source(value);
    }
    if property == "src" && parse_procedural_svg_source_uri(value).is_some() {
        return true;
    }
    if let Some(bg3d) = is_valid_bg3d_image_reference_candidate(property, value) {
        return bg3d;
    }
    match property {
        "elementType" => is_valid_legacy_studio_crdt_reference_type(value).is_some(),
        "x" | "y" => {
            finite_number_in_range(value, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
        }
        "width" | "height" => value
            .as_f64()
            .is_some_and(|n| n.is_finite() && n > 0.0 && n <= STUDIO_CRDT_MAX_COORDINATE),
        "rotation" => finite_number_in_range(value, -360_000.0, 360_000.0),
        "opacity" => finite_number_in_range(value, 0.0, 1.0),
        "filterMaskSurfaceId" => is_studio_filter_mask_surface_id(value).is_some(),
        "frameClipId" => is_bounded_studio_crdt_id_val(value).is_some(),
        "filterMaskEnabled" => value.as_bool().is_some(),
        p if STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS.contains(&p) => value.as_bool().is_some(),
        p if STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS.contains(&p) => {
            is_valid_work_asset_structured_edit(p, value)
        }
        p => scalar_filter_range(p)
            .is_some_and(|(min, max)| finite_number_in_range(value, min, max)),
    }
}

pub fn has_valid_work_asset_reference_props(id: &str, props: &BTreeMap<String, YVal>) -> bool {
    let procedural = props.contains_key("proceduralSvg");
    if procedural && !is_studio_procedural_svg_reference(props, id) {
        return false;
    }
    if let Some(bg3d) = has_valid_bg3d_image_reference_props(id, props) {
        return bg3d;
    }
    if has_topology_studio_crdt_reference_props(props) {
        return true;
    }
    let Some(element_type) = props.get("elementType").and_then(YVal::as_str) else {
        return false;
    };
    let mask = filter_mask_props(props);
    if !mask.is_empty() && (element_type != "image" || !is_studio_filter_mask_reference_props(&mask))
    {
        return false;
    }
    let mut edit = props.clone();
    edit.remove("elementType");
    if procedural {
        edit.remove("proceduralSvg");
        edit.remove("src");
        edit.remove("blendMode");
    }
    for &k in STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS {
        edit.remove(k);
    }
    STUDIO_WORK_ASSET_TYPES.contains(&element_type)
        && is_valid_studio_work_asset_element(id, element_type, &edit)
}

pub fn has_valid_studio_psd_element_metadata(props: &BTreeMap<String, YVal>) -> bool {
    if let Some(val) = props.get("psdSource") {
        let Some(entries) = val.as_object() else {
            return false;
        };
        if !has_only_json_keys(entries, &["version", "hash", "name", "bytes"])
            || val.obj_get("version").and_then(is_safe_integer_val) != Some(1)
            || !val
                .obj_get("hash")
                .and_then(YVal::as_str)
                .is_some_and(is_sha256_prefixed)
            || val
                .obj_get("name")
                .and_then(|n| bounded_exact_text(n, 512))
                .is_none()
            || !val
                .obj_get("bytes")
                .and_then(is_safe_integer_val)
                .is_some_and(|b| (26..=(128 * 1024 * 1024)).contains(&b))
        {
            return false;
        }
    }
    for key in ["psdGroupId", "psdRasterSourceId"] {
        if props
            .get(key)
            .is_some_and(|v| bounded_exact_text(v, 160).is_none())
        {
            return false;
        }
    }
    if let Some(path_val) = props.get("psdFolderPath") {
        let Some(path) = path_val.as_array() else {
            return false;
        };
        if path.len() > 64 {
            return false;
        }
        for entry in path {
            let Some(fields) = entry.as_object() else {
                return false;
            };
            if !has_only_json_keys(fields, &["id", "name"])
                || entry
                    .obj_get("id")
                    .and_then(|v| bounded_exact_text(v, 160))
                    .is_none()
                || entry
                    .obj_get("name")
                    .and_then(|v| bounded_string(v, 512))
                    .is_none()
            {
                return false;
            }
        }
    }
    true
}

pub fn has_valid_studio_psd_metadata_entries(entries: &[(String, YVal)]) -> bool {
    let mut map = BTreeMap::new();
    for (k, v) in entries {
        if matches!(
            k.as_str(),
            "psdSource" | "psdGroupId" | "psdRasterSourceId" | "psdFolderPath"
        ) {
            map.insert(k.clone(), v.clone());
        }
    }
    has_valid_studio_psd_element_metadata(&map)
}

fn is_valid_filter_mask_surface_json(surface_id: &str, raw_json: &str) -> bool {
    if !is_studio_filter_mask_surface_id_str(surface_id) {
        return false;
    }
    let Ok(val) = serde_json::from_str::<Value>(raw_json) else {
        return false;
    };
    let Some(obj) = val.as_object() else {
        return false;
    };
    if obj.len() != 5 {
        return false;
    }
    let int_in = |k: &str, min: i64, max: i64| -> bool {
        obj.get(k)
            .filter(|v| !v.is_f64())
            .and_then(Value::as_i64)
            .is_some_and(|n| (min..=max).contains(&n))
    };
    int_in("version", 1, 1)
        && obj.get("surfaceId").and_then(Value::as_str) == Some(surface_id)
        && int_in("width", 1, STUDIO_FILTER_MASK_SURFACE_MAX_EDGE)
        && int_in("height", 1, STUDIO_FILTER_MASK_SURFACE_MAX_EDGE)
        && int_in(
            "tileSize",
            STUDIO_FILTER_MASK_SURFACE_TILE_SIZE,
            STUDIO_FILTER_MASK_SURFACE_TILE_SIZE,
        )
}

pub fn has_valid_studio_filter_mask_surface_references(doc: &MaterializedDoc) -> bool {
    let Some(index_opt) = doc.get_map_root(STUDIO_CRDT_SCENE_INDEX_ROOT) else {
        return true;
    };
    let Some(index) = index_opt else {
        return false;
    };
    let surfaces_root = match doc.get_map_root(RESERVED_SURFACES_ROOT) {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    let allowed = reference_allowed_keys();
    for (id, tracked) in index.iter() {
        if tracked.as_bool() != Some(true) || !is_bounded_studio_crdt_id(id) {
            return false;
        }
        let root_name = format!(
            "{}{}",
            STUDIO_CRDT_SCENE_ROOT_PREFIX,
            js_encode_uri_component(id)
        );
        let Some(Some(record)) = doc.get_map_root(&root_name) else {
            continue;
        };
        if record.get("type").and_then(YVal::as_str) != Some("reference") {
            continue;
        }
        let Some(props) = read_reserved_properties(record, &allowed, SCENE_METADATA_KEYS) else {
            return false;
        };
        let mut candidates: Vec<&YVal> = Vec::new();
        if let Some(v) = props.get("filterMaskSurfaceId") {
            candidates.push(v);
        }
        for (k, v) in record.iter() {
            if k == "base:filterMaskSurfaceId" || k == "prop:filterMaskSurfaceId" {
                candidates.push(v);
            }
        }
        for cand in candidates {
            let Some(surface_id) = is_studio_filter_mask_surface_id(cand) else {
                return false;
            };
            let Some(raw_json) = surfaces_root
                .and_then(|s| s.get(surface_id))
                .and_then(YVal::as_str)
            else {
                return false;
            };
            if !is_valid_filter_mask_surface_json(surface_id, raw_json) {
                return false;
            }
        }
    }
    true
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StudioWorkAssetReference {
    pub asset_id: String,
    pub element_type: String,
}

#[derive(Debug, Clone, Default)]
pub struct StudioCrdtWorkAssetReferenceSnapshot {
    pub identities: BTreeMap<String, String>,
    pub admitted_references: BTreeMap<String, StudioWorkAssetReference>,
    pub active_count: usize,
}

pub fn studio_work_asset_reference_key(asset_id: &str, element_type: &str) -> String {
    serde_json::to_string(&json!([asset_id, element_type])).unwrap_or_default()
}

pub fn snapshot_studio_work_asset_references(
    doc: &MaterializedDoc,
) -> StudioCrdtWorkAssetReferenceSnapshot {
    let mut snapshot = StudioCrdtWorkAssetReferenceSnapshot::default();
    let Some(Some(index)) = doc.get_map_root(STUDIO_CRDT_SCENE_INDEX_ROOT) else {
        return snapshot;
    };
    let allowed = reference_allowed_keys();
    for (id, tracked) in index.iter() {
        if tracked.as_bool() != Some(true) {
            continue;
        }
        let root_name = format!(
            "{}{}",
            STUDIO_CRDT_SCENE_ROOT_PREFIX,
            js_encode_uri_component(id)
        );
        let Some(Some(record)) = doc.get_map_root(&root_name) else {
            continue;
        };
        if record.get("type").and_then(YVal::as_str) != Some("reference") {
            continue;
        }
        let Some(props) = read_reserved_properties(record, &allowed, SCENE_METADATA_KEYS) else {
            continue;
        };
        let Some(element_type) = props
            .get("elementType")
            .and_then(is_valid_legacy_studio_crdt_reference_type)
        else {
            continue;
        };
        snapshot
            .identities
            .insert(id.to_owned(), element_type.to_owned());
        if has_topology_studio_crdt_reference_props(&props)
            || props.contains_key("bg3dLtBundleReference")
            || props.contains_key("proceduralSvg")
            || !STUDIO_WORK_ASSET_TYPES.contains(&element_type)
        {
            continue;
        }
        let ref_key = studio_work_asset_reference_key(id, element_type);
        snapshot.admitted_references.insert(
            ref_key,
            StudioWorkAssetReference {
                asset_id: id.to_owned(),
                element_type: element_type.to_owned(),
            },
        );
        if record.get("deleted").and_then(YVal::as_bool) != Some(true) {
            snapshot.active_count += 1;
        }
    }
    snapshot
}
