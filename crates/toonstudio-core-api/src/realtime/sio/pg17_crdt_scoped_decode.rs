#![forbid(unsafe_code)]
//! `MaterializedDoc` 원시 Authoring 레코드(획·장면·페이지·그룹·공유 3D 스테이지) 디코더.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::pg_rw::creator::scoped_write_effects::{projection_group_key, ScopedWriteDeniedCode};
use super::pg17_crdt_scoped_projection::decode_shared_stage_pages;
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{
    MaterializedDoc, YArrayData, YMapData, YVal,
};

const MAX_RAW_DEPTH: usize = 32;
const MAX_AUTHORING_ID_UTF16: usize = 160;
pub(super) const SCENE_TYPES: [&str; 7] = [
    "text",
    "bubble",
    "sticker",
    "frame",
    "focusLines",
    "speedLines",
    "reference",
];
pub(super) const OPTIONAL_PAGE_PROPERTIES: [&str; 17] = [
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
pub(super) const STROKE_SAMPLE_KEYS: [&str; 12] = [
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
];
pub(super) const STROKE_SCALAR_KEYS: [&str; 18] = [
    "kind",
    "mode",
    "opacity",
    "fill",
    "fillRule",
    "gradient",
    "pattern",
    "brush",
    "brushCatalogId",
    "brushCatalogName",
    "sampleSpacing",
    "brushDynamics",
    "brushTip",
    "strokeStyle",
    "shapeParams",
    "sketch",
    "symmetry",
    "blendMode",
];
const STROKE_STRING_KEYS: [&str; 6] = [
    "fill",
    "fillRule",
    "brush",
    "blendMode",
    "brushCatalogId",
    "brushCatalogName",
];
const STROKE_JSON_KEYS: [&str; 9] = [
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
pub(super) const STROKE_EXT_KEYS: [&str; 18] = [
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
];
pub(super) const LEGACY_ARCHIVE_EXT_KEYS: [&str; 11] = [
    "legacyPigmentArchive",
    "psdGroupId",
    "psdRasterSourceId",
    "psdSource",
    "psdFolderPath",
    "colorizeMask",
    "colorizeMaskEnabled",
    "linked3dCorrection",
    "x",
    "y",
    "rotation",
];
pub(super) const WORK_ASSET_EDIT_KEYS: [&str; 12] = [
    "x",
    "y",
    "width",
    "height",
    "rotation",
    "opacity",
    "hidden",
    "locked",
    "noClip",
    "frameClipId",
    "lockAspect",
    "blendMode",
];
pub(super) const FILTER_MASK_EDIT_KEYS: [&str; 4] = [
    "filterStack",
    "filterMask",
    "smartFilters",
    "filterEffects",
];
pub(super) const STAGE_INDEX_ROOT: &str = "studio-shared-3d-stage-records-v1";
pub(super) const STAGE_RECEIPT_INDEX_ROOT: &str = "studio-shared-3d-stage-visibility-receipts-v1";
pub(super) const STAGE_PREFIX: &str = "studio-shared-3d-stage-record:";
pub(super) const STAGE_RECEIPT_PREFIX: &str = "studio-shared-3d-stage-visibility-receipt:";


pub(super) struct DecodedStroke {
    pub(super) id: String,
    pub(super) page_id: String,
    pub(super) layer_id: String,
    pub(super) deleted: bool,
    pub(super) order_index: usize,
    pub(super) payload: Map<String, Value>,
    pub(super) raw_record: Value,
}

pub(super) struct DecodedScene {
    pub(super) id: String,
    pub(super) page_id: String,
    pub(super) layer_id: String,
    pub(super) deleted: bool,
    pub(super) order_index: usize,
    pub(super) payload_type: String,
    pub(super) props: Map<String, Value>,
    pub(super) raw_record: Value,
}

pub(super) struct DecodedPage {
    pub(super) id: String,
    pub(super) deleted: bool,
    pub(super) order_index: usize,
    pub(super) props: Map<String, Value>,
    pub(super) unset_props: Vec<String>,
    pub(super) shared3d_managed: bool,
    pub(super) shared3d_stage: Option<Value>,
}

pub(super) struct DecodedGroup {
    pub(super) id: String,
    pub(super) page_id: String,
    pub(super) deleted: bool,
    pub(super) props: Map<String, Value>,
    pub(super) raw_record: Value,
}

pub(super) struct DecodedAuthoring {
    pub(super) strokes: Vec<DecodedStroke>,
    pub(super) scene_elements: Vec<DecodedScene>,
    pub(super) pages: Vec<DecodedPage>,
    pub(super) groups: Vec<DecodedGroup>,
    pub(super) mixed_order: Vec<Value>,
    pub(super) deletions: Vec<(String, String)>,
    pub(super) acknowledgements: Vec<(String, String)>,
}


pub(crate) fn encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')')
        {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(hex_upper(b >> 4));
            out.push(hex_upper(b & 0x0f));
        }
    }
    out
}

fn hex_upper(n: u8) -> char {
    match n {
        0..=9 => (b'0' + n) as char,
        _ => (b'A' + (n - 10)) as char,
    }
}

pub(crate) fn decode_uri_component(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_val(bytes[i + 1])?;
            let lo = hex_val(bytes[i + 2])?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(10 + b - b'a'),
        b'A'..=b'F' => Some(10 + b - b'A'),
        _ => None,
    }
}

pub(super) fn authoring_id(val: Option<&YVal>) -> Result<String, ScopedWriteDeniedCode> {
    let s = val.and_then(YVal::as_str).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    if s.is_empty()
        || s.encode_utf16().count() > MAX_AUTHORING_ID_UTF16
        || s.chars().any(char::is_control)
    {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    Ok(s.to_string())
}

fn json_number(n: f64) -> Result<Value, ScopedWriteDeniedCode> {
    if !n.is_finite() {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    if n.fract() == 0.0 && n >= i64::MIN as f64 && n <= i64::MAX as f64 && n.abs() <= 9_007_199_254_740_991.0 {
        Ok(json!(n as i64))
    } else {
        serde_json::Number::from_f64(n)
            .map(Value::Number)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)
    }
}

pub(crate) fn yval_to_json(
    val: &YVal,
    doc: &MaterializedDoc,
    depth: usize,
) -> Result<Value, ScopedWriteDeniedCode> {
    if depth > MAX_RAW_DEPTH {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    match val {
        YVal::Null | YVal::Undefined => Ok(Value::Null),
        YVal::Bool(b) => Ok(Value::Bool(*b)),
        YVal::Number(n) => json_number(*n),
        YVal::String(s) => Ok(Value::String(s.clone())),
        YVal::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                out.push(yval_to_json(item, doc, depth + 1)?);
            }
            Ok(Value::Array(out))
        }
        YVal::Object(entries) => {
            let mut map = Map::new();
            for (k, v) in entries {
                if matches!(v, YVal::Undefined) {
                    continue;
                }
                map.insert(k.clone(), yval_to_json(v, doc, depth + 1)?);
            }
            Ok(Value::Object(map))
        }
        YVal::YMap(id) => {
            let m = doc
                .get_nested_map(*id)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            ymap_to_json(m, doc, depth + 1)
        }
        YVal::YArray(id) => {
            let a = doc
                .get_nested_array(*id)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            yarray_to_json(a, doc, depth + 1)
        }
        YVal::OtherYType | YVal::NonJson => Err(ScopedWriteDeniedCode::Ambiguous),
    }
}

fn ymap_to_json(
    map: &YMapData,
    doc: &MaterializedDoc,
    depth: usize,
) -> Result<Value, ScopedWriteDeniedCode> {
    let mut out = Map::new();
    for (k, v) in map.iter() {
        if matches!(v, YVal::Undefined) {
            continue;
        }
        out.insert(k.to_string(), yval_to_json(v, doc, depth)?);
    }
    Ok(Value::Object(out))
}

fn yarray_to_json(
    arr: &YArrayData,
    doc: &MaterializedDoc,
    depth: usize,
) -> Result<Value, ScopedWriteDeniedCode> {
    let mut out = Vec::with_capacity(arr.len());
    for v in arr.items() {
        out.push(yval_to_json(v, doc, depth)?);
    }
    Ok(Value::Array(out))
}

pub(super) fn map_root_opt<'a>(
    doc: &'a MaterializedDoc,
    name: &str,
) -> Result<Option<&'a YMapData>, ScopedWriteDeniedCode> {
    match doc.get_map_root(name) {
        None => Ok(None),
        Some(Some(m)) => Ok(Some(m)),
        Some(None) => Err(ScopedWriteDeniedCode::Ambiguous),
    }
}

fn array_root_opt<'a>(
    doc: &'a MaterializedDoc,
    name: &str,
) -> Result<Option<&'a YArrayData>, ScopedWriteDeniedCode> {
    match doc.get_array_root(name) {
        None => Ok(None),
        Some(Some(a)) => Ok(Some(a)),
        Some(None) => Err(ScopedWriteDeniedCode::Ambiguous),
    }
}

fn extract_props(
    map: &YMapData,
    doc: &MaterializedDoc,
) -> Result<(Map<String, Value>, Vec<String>), ScopedWriteDeniedCode> {
    let mut encoded = 0usize;
    let mut unset = Vec::new();
    for (k, v) in map.iter() {
        if k.starts_with("base:") || k.starts_with("prop:") || k.starts_with("unset:") {
            encoded += 1;
            if encoded > 256 {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
        }
        if let Some(name) = k.strip_prefix("unset:") {
            if v.as_bool() == Some(true) {
                unset.push(name.to_string());
            }
        }
    }
    let mut props = Map::new();
    for prefix in ["base:", "prop:"] {
        for (k, v) in map.iter() {
            if let Some(name) = k.strip_prefix(prefix) {
                if !matches!(v, YVal::Undefined) {
                    props.insert(name.to_string(), yval_to_json(v, doc, 0)?);
                }
            }
        }
    }
    for name in &unset {
        props.remove(name);
    }
    Ok((props, unset))
}

fn read_order_entries(
    doc: &MaterializedDoc,
    root_name: &str,
    id_key: &str,
) -> Result<(Vec<Value>, BTreeMap<String, usize>), ScopedWriteDeniedCode> {
    let Some(arr) = array_root_opt(doc, root_name)? else {
        return Ok((Vec::new(), BTreeMap::new()));
    };
    let mut raw_entries = Vec::with_capacity(arr.len());
    let mut active = BTreeMap::new();
    for (idx, item) in arr.items().iter().enumerate() {
        let mid = item.as_ymap().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let m = doc
            .get_nested_map(mid)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if m.get("active").and_then(YVal::as_bool) == Some(true) {
            if let Some(id_val) = m.get(id_key).and_then(YVal::as_str) {
                if !id_val.is_empty() && id_val.encode_utf16().count() <= MAX_AUTHORING_ID_UTF16 {
                    active.insert(id_val.to_string(), idx);
                }
            }
        }
        raw_entries.push(ymap_to_json(m, doc, 0)?);
    }
    Ok((raw_entries, active))
}

fn read_stroke_payload(
    rec: &YMapData,
    doc: &MaterializedDoc,
) -> Result<Map<String, Value>, ScopedWriteDeniedCode> {
    let version = rec
        .get("payloadVersion")
        .and_then(YVal::as_f64)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let ver_int = version as i64;
    if !(1..=7).contains(&ver_int) || version.fract() != 0.0 {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    if rec.get("type").and_then(YVal::as_str) != Some("draw") {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    let ext_json = match rec.get("extensions") {
        Some(v) => Some(yval_to_json(v, doc, 0)?),
        None => None,
    };
    let is_archive = ver_int == 7
        && ext_json
            .as_ref()
            .and_then(Value::as_object)
            .is_some_and(|o| o.contains_key("legacyPigmentArchive"));
    let mode = rec.get("mode").and_then(YVal::as_str);
    if !(is_archive && rec.get("mode").is_none()) && !matches!(mode, Some("pen" | "eraser")) {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    let stroke_width = rec
        .get("strokeWidth")
        .and_then(YVal::as_f64)
        .filter(|n| n.is_finite())
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let stroke = rec
        .get("stroke")
        .and_then(YVal::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 256)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let pts_id = rec
        .get("points")
        .and_then(YVal::as_yarray)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let pts_arr = doc
        .get_nested_array(pts_id)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    if pts_arr.len() % 2 != 0 || pts_arr.len() > 200_000 {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    let pts_json = yarray_to_json(pts_arr, doc, 0)?;

    let mut payload = Map::new();
    payload.insert("version".into(), json!(ver_int));
    payload.insert("type".into(), json!("draw"));
    if !(is_archive && !rec.has("kind")) {
        let kind = rec
            .get("kind")
            .and_then(YVal::as_str)
            .filter(|s| !s.is_empty() && s.len() <= 80)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        payload.insert("kind".into(), json!(kind));
    }
    if let Some(m) = mode {
        payload.insert("mode".into(), json!(m));
    }
    payload.insert("stroke".into(), json!(stroke));
    payload.insert("strokeWidth".into(), json_number(stroke_width)?);
    payload.insert("points".into(), pts_json);

    let pt_pairs = pts_arr.len() / 2;
    for (idx, key) in STROKE_SAMPLE_KEYS.iter().enumerate() {
        let Some(v) = rec.get(key) else {
            if idx >= 7 || (is_archive && idx > 0) {
                continue;
            }
            return Err(ScopedWriteDeniedCode::Ambiguous);
        };
        let aid = v.as_yarray().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let ch = doc
            .get_nested_array(aid)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let expected_len = if idx == 0 { pts_arr.len() } else { pt_pairs };
        if ch.len() != expected_len {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        payload.insert((*key).to_string(), yarray_to_json(ch, doc, 0)?);
    }
    for key in ["opacity", "sampleSpacing"] {
        if let Some(v) = rec.get(key) {
            let n = v.as_f64().filter(|n| n.is_finite()).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            payload.insert(key.to_string(), json_number(n)?);
        }
    }
    for key in STROKE_STRING_KEYS {
        if let Some(v) = rec.get(key) {
            let s = v.as_str().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if key == "fillRule" && s != "evenodd" {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            payload.insert(key.to_string(), json!(s));
        }
    }
    for key in STROKE_JSON_KEYS {
        if let Some(v) = rec.get(key) {
            let val = yval_to_json(v, doc, 0)?;
            if !val.is_object() {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            payload.insert(key.to_string(), val);
        }
    }
    Ok(payload)
}


pub(super) fn decode_authoring(doc: &MaterializedDoc) -> Result<DecodedAuthoring, ScopedWriteDeniedCode> {
    let ops_map = map_root_opt(doc, "studio-deletion-ops")?;
    let acks_map = map_root_opt(doc, "studio-deletion-acks")?;
    let mut deletions = Vec::new();
    let mut acknowledgements = Vec::new();
    let mut ack_lookup = BTreeMap::new();
    if let Some(m) = acks_map {
        for (k, v) in m.iter() {
            let s = v.as_str().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            ack_lookup.insert(k.to_string(), s.to_string());
            acknowledgements.push((k.to_string(), s.to_string()));
        }
    }
    let mut active_deletions = BTreeSet::new();
    if let Some(m) = ops_map {
        for (k, v) in m.iter() {
            let s = v.as_str().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if ack_lookup.get(k).map(String::as_str) != Some(s) {
                active_deletions.insert(s.to_string());
            }
            deletions.push((k.to_string(), s.to_string()));
        }
    }
    let (mixed_order, stroke_order) = read_order_entries(doc, "stroke-order", "strokeId")?;
    let (_, scene_order) = read_order_entries(doc, "stroke-order", "elementId")?;
    let (_, page_order) = read_order_entries(doc, "page-order", "pageId")?;

    let mut strokes = Vec::new();
    if let Some(st_root) = map_root_opt(doc, "strokes")? {
        for (key, val) in st_root.iter() {
            let id = authoring_id(Some(&YVal::String(key.to_string())))?;
            let mid = val.as_ymap().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let rec = doc
                .get_nested_map(mid)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if authoring_id(rec.get("id"))? != id {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let status = rec.get("status").and_then(YVal::as_str);
            if !matches!(status, Some("drawing" | "finalized")) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let target = serde_json::to_string(&json!(["stroke", id]))
                .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
            strokes.push(DecodedStroke {
                page_id: authoring_id(rec.get("pageId"))?,
                layer_id: authoring_id(rec.get("layerId"))?,
                deleted: rec.get("deleted").and_then(YVal::as_bool) == Some(true)
                    || active_deletions.contains(&target),
                order_index: stroke_order.get(&id).copied().unwrap_or(usize::MAX),
                payload: read_stroke_payload(rec, doc)?,
                raw_record: ymap_to_json(rec, doc, 0)?,
                id,
            });
        }
    }

    let mut scene_elements = Vec::new();
    if let Some(idx_root) = map_root_opt(doc, "scene-elements")? {
        for (key, val) in idx_root.iter() {
            let id = authoring_id(Some(&YVal::String(key.to_string())))?;
            if val.as_bool() != Some(true) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let rec = map_root_opt(doc, &format!("scene-element:{}", encode_uri_component(&id)))?
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let ptype = rec
                .get("type")
                .and_then(YVal::as_str)
                .filter(|t| SCENE_TYPES.contains(t))
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if authoring_id(rec.get("id"))? != id
                || rec.get("payloadVersion").and_then(YVal::as_f64) != Some(1.0)
            {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let target = serde_json::to_string(&json!(["scene", id]))
                .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
            let (props, _) = extract_props(rec, doc)?;
            scene_elements.push(DecodedScene {
                page_id: authoring_id(rec.get("pageId"))?,
                layer_id: authoring_id(rec.get("layerId"))?,
                deleted: rec.get("deleted").and_then(YVal::as_bool) == Some(true)
                    || active_deletions.contains(&target),
                order_index: scene_order.get(&id).copied().unwrap_or(usize::MAX),
                payload_type: ptype.to_string(),
                props,
                raw_record: ymap_to_json(rec, doc, 0)?,
                id,
            });
        }
    }

    let stages = decode_shared_stage_pages(doc)?;
    let mut pages = Vec::new();
    if let Some(idx_root) = map_root_opt(doc, "studio-pages")? {
        for (key, val) in idx_root.iter() {
            let id = authoring_id(Some(&YVal::String(key.to_string())))?;
            if val.as_bool() != Some(true) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let rec = map_root_opt(doc, &format!("studio-page:{}", encode_uri_component(&id)))?
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if authoring_id(rec.get("id"))? != id
                || rec.get("payloadVersion").and_then(YVal::as_f64) != Some(1.0)
            {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let target = serde_json::to_string(&json!(["page", id]))
                .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
            let (props, unset_props) = extract_props(rec, doc)?;
            let (shared3d_managed, shared3d_stage) = match stages.get(&id) {
                Some(v) => (true, v.clone()),
                None => (false, None),
            };
            pages.push(DecodedPage {
                deleted: rec.get("deleted").and_then(YVal::as_bool) == Some(true)
                    || active_deletions.contains(&target),
                order_index: page_order.get(&id).copied().unwrap_or(usize::MAX),
                props,
                unset_props,
                shared3d_managed,
                shared3d_stage,
                id,
            });
        }
    }

    let mut groups = Vec::new();
    if let Some(idx_root) = map_root_opt(doc, "layer-groups")? {
        for (key, val) in idx_root.iter() {
            if val.as_bool() != Some(true) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let rec = map_root_opt(doc, &format!("layer-group:{}", encode_uri_component(key)))?
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let id = authoring_id(rec.get("id"))?;
            let page_id = authoring_id(rec.get("pageId"))?;
            if projection_group_key(&page_id, &id)? != key
                || rec.get("payloadVersion").and_then(YVal::as_f64) != Some(1.0)
            {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let target = serde_json::to_string(&json!(["group", page_id, id]))
                .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
            let (props, _) = extract_props(rec, doc)?;
            groups.push(DecodedGroup {
                id,
                page_id,
                deleted: rec.get("deleted").and_then(YVal::as_bool) == Some(true)
                    || active_deletions.contains(&target),
                props,
                raw_record: ymap_to_json(rec, doc, 0)?,
            });
        }
    }

    Ok(DecodedAuthoring {
        strokes,
        scene_elements,
        pages,
        groups,
        mixed_order,
        deletions,
        acknowledgements,
    })
}

