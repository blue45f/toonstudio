#![forbid(unsafe_code)]
//! 디코드된 CRDT Authoring 레코드의 요소·획·레이어 그룹·공유 3D 오버레이 투영.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::scoped_write_effects::{
    is_studio_composite_path, ScopedWriteDeniedCode,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YMapData, YVal};
use super::pg17_crdt_scoped_decode::{
    encode_uri_component, map_root_opt, DecodedGroup, STAGE_INDEX_ROOT, STAGE_PREFIX, STAGE_RECEIPT_INDEX_ROOT, STAGE_RECEIPT_PREFIX, DecodedScene, DecodedStroke,
    FILTER_MASK_EDIT_KEYS, LEGACY_ARCHIVE_EXT_KEYS, SCENE_TYPES, STROKE_EXT_KEYS,
    STROKE_SAMPLE_KEYS, STROKE_SCALAR_KEYS, WORK_ASSET_EDIT_KEYS,
};

pub(super) fn project_draw_stroke(stroke: &DecodedStroke) -> Value {
    let payload = &stroke.payload;
    let mut out = Map::new();
    out.insert("id".into(), json!(stroke.id));
    out.insert("type".into(), json!("draw"));
    if let Some(pts) = payload.get("points") {
        out.insert("points".into(), pts.clone());
    }
    if let Some(st) = payload.get("stroke") {
        out.insert("stroke".into(), st.clone());
    }
    if let Some(sw) = payload.get("strokeWidth") {
        out.insert("strokeWidth".into(), sw.clone());
    }
    for key in STROKE_SAMPLE_KEYS.iter().chain(STROKE_SCALAR_KEYS.iter()) {
        if let Some(v) = payload.get(*key) {
            out.insert((*key).to_string(), v.clone());
        }
    }
    if let Some(ext) = payload.get("extensions").and_then(Value::as_object) {
        let is_archive = payload.get("version").and_then(Value::as_i64) == Some(7)
            && ext.contains_key("legacyPigmentArchive");
        for key in STROKE_EXT_KEYS {
            if let Some(v) = ext.get(key) {
                out.insert(key.to_string(), v.clone());
            }
        }
        if is_archive {
            for key in LEGACY_ARCHIVE_EXT_KEYS {
                if let Some(v) = ext.get(key) {
                    out.insert(key.to_string(), v.clone());
                }
            }
        }
        for key in ["brushEnginePrograms", "outlineStroke", "inkInput"] {
            if let Some(v) = ext.get(key) {
                out.insert(key.to_string(), v.clone());
            }
        }
        if let Some(pm) = ext.get("pressureModel").and_then(Value::as_str) {
            if matches!(
                pm,
                "linear-full-v1" | "linear-residual-v2" | "linear-residual-path-v3"
            ) {
                out.insert("pressureModel".into(), json!(pm));
            }
        }
        if let Some(pm) = ext.get("paperModel").and_then(Value::as_str) {
            if matches!(pm, "contact-tooth-v2" | "contact-tooth-v3") {
                out.insert("paperModel".into(), json!(pm));
            }
        }
        if let Some(wpe) = ext.get("wetPaperEnvironment") {
            out.insert("wetPaperEnvironment".into(), wpe.clone());
        }
        if let Some(v) = ext.get("materialPressureModel") {
            out.insert("materialPressureModel".into(), v.clone());
        }
        if let Some(v) = ext.get("materialMinimumDiameterRatio") {
            out.insert("materialMinimumDiameterRatio".into(), v.clone());
        }
        if let Some(pm) = ext.get("paintModel").and_then(Value::as_str) {
            if matches!(pm, "layered-flow-v1" | "bounded-flow-v2") {
                out.insert("paintModel".into(), json!(pm));
            }
        }
        if let Some(ewb) = ext.get("eraseWithBrush") {
            if payload.get("mode").and_then(Value::as_str) == Some("eraser") {
                out.insert("eraseWithBrush".into(), ewb.clone());
            }
        }
    }
    if !out.contains_key("groupId") && stroke.layer_id != "page-root" {
        out.insert("groupId".into(), json!(stroke.layer_id));
    }
    Value::Object(out)
}

pub(super) fn is_topology_ref(payload_type: &str, props: &Map<String, Value>) -> bool {
    if payload_type != "reference" {
        return false;
    }
    let Some(el_type) = props.get("elementType").and_then(Value::as_str) else {
        return false;
    };
    if props.len() == 1
        && el_type != "draw"
        && !SCENE_TYPES.contains(&el_type)
    {
        return true;
    }
    el_type == "image"
        && props.len() > 1
        && props.keys().all(|k| {
            matches!(k.as_str(), "elementType" | "hidden" | "frameClipId")
                || FILTER_MASK_EDIT_KEYS.contains(&k.as_str())
        })
}

pub(super) fn is_procedural_svg_ref(props: &Map<String, Value>, element_id: &str) -> bool {
    let expected_uri = format!("procedural-svg://{element_id}");
    props.get("elementType").and_then(Value::as_str) == Some("image")
        && props.get("src").and_then(Value::as_str) == Some(expected_uri.as_str())
        && props.get("proceduralSvg").is_some_and(Value::is_object)
        && !["bg3dLtBundleReference", "bg3dLtBundleId", "bg3dLtRole", "bg3dLtRenderMode"]
            .iter()
            .any(|k| props.contains_key(*k))
}

fn is_work_asset_type(ty: &str) -> bool {
    matches!(ty, "image" | "vrm" | "background3d")
}

pub(super) fn is_admitted_work_asset_element(el: &Value) -> bool {
    let Some(obj) = el.as_object() else {
        return false;
    };
    let (Some(id), Some(ty), Some(src)) = (
        obj.get("id").and_then(Value::as_str),
        obj.get("type").and_then(Value::as_str),
        obj.get("src").and_then(Value::as_str),
    ) else {
        return false;
    };
    is_work_asset_type(ty)
        && src == format!("work-asset://{ty}/{}", encode_uri_component(id))
}

pub(super) fn project_scene_element(scene: &DecodedScene, ref_source: Option<&Value>) -> Result<Value, ScopedWriteDeniedCode> {
    if scene.payload_type != "reference" {
        let mut out = scene.props.clone();
        out.insert("id".into(), json!(scene.id));
        out.insert("type".into(), json!(scene.payload_type));
        if !out.contains_key("groupId") && scene.layer_id != "page-root" {
            out.insert("groupId".into(), json!(scene.layer_id));
        }
        return Ok(Value::Object(out));
    }
    let el_type = scene
        .props
        .get("elementType")
        .and_then(Value::as_str)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let procedural = is_procedural_svg_ref(&scene.props, &scene.id);
    let fallback_proc = json!({ "id": scene.id, "type": "image" });
    let src_obj = if let Some(s) = ref_source {
        s.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?
    } else if procedural {
        fallback_proc.as_object().expect("static object")
    } else {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    };
    if src_obj.get("id").and_then(Value::as_str) != Some(scene.id.as_str())
        || src_obj.get("type").and_then(Value::as_str) != Some(el_type)
    {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    let mut out = src_obj.clone();
    for (k, v) in &scene.props {
        if matches!(k.as_str(), "elementType" | "bundleSourceCredit") {
            continue;
        }
        out.insert(k.clone(), v.clone());
    }
    out.insert("id".into(), json!(scene.id));
    out.insert("type".into(), json!(el_type));
    if !is_topology_ref(&scene.payload_type, &scene.props) {
        if procedural {
            let psvg = scene
                .props
                .get("proceduralSvg")
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let encoded = encode_uri_component(&serde_json::to_string(psvg).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?);
            out.insert("src".into(), json!(format!("procedural-svg:render/{encoded}")));
        } else if !scene.props.contains_key("bg3dLtBundleReference") {
            if !is_work_asset_type(el_type) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            out.insert(
                "src".into(),
                json!(format!("work-asset://{el_type}/{}", encode_uri_component(&scene.id))),
            );
        }
        for key in WORK_ASSET_EDIT_KEYS {
            if !scene.props.contains_key(key) {
                out.remove(key);
            }
        }
    }
    if scene.layer_id == "page-root" {
        out.remove("groupId");
    } else {
        out.insert("groupId".into(), json!(scene.layer_id));
    }
    Ok(Value::Object(out))
}

pub(super) fn project_layer_group(group: &DecodedGroup) -> Result<Value, ScopedWriteDeniedCode> {
    let name = group
        .props
        .get("name")
        .and_then(Value::as_str)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let mut out = Map::new();
    out.insert("id".into(), json!(group.id));
    out.insert("name".into(), json!(name));
    if let Some(h) = group.props.get("hidden").and_then(Value::as_bool) {
        out.insert("hidden".into(), json!(h));
    }
    if let Some(l) = group.props.get("locked").and_then(Value::as_bool) {
        out.insert("locked".into(), json!(l));
    }
    if let Some(cp) = group.props.get("compositePath") {
        if is_studio_composite_path(Some(cp)) {
            out.insert("compositePath".into(), cp.clone());
        }
    }
    Ok(Value::Object(out))
}


pub(super) fn shared_stage_overlay_ids(stage_val: &Value, elements: &[Value]) -> BTreeSet<String> {
    let mut overlay = BTreeSet::new();
    let Some(receipts) = stage_val.get("visibilityReceipts").and_then(Value::as_array) else {
        return overlay;
    };
    for receipt in receipts {
        let (Some(eid), Some(runtime_key)) = (
            receipt.get("elementId").and_then(Value::as_str),
            receipt.get("modelRuntimeKey").and_then(Value::as_str),
        ) else {
            continue;
        };
        let matches: Vec<&Value> = elements
            .iter()
            .filter(|el| el.get("id").and_then(Value::as_str) == Some(eid))
            .collect();
        if matches.len() != 1 || matches[0].get("type").and_then(Value::as_str) != Some("image") {
            continue;
        }
        let Some(model) = matches[0].pointer("/vrmScene/model") else {
            continue;
        };
        if let Ok(serialized) = serde_json::to_string(model) {
            if format!("{eid}:sha256:{}", sha256_hex(serialized.as_bytes())) == runtime_key {
                overlay.insert(eid.to_string());
            }
        }
    }
    overlay
}


pub(super) fn decode_shared_stage_pages(doc: &MaterializedDoc) -> Result<BTreeMap<String, Option<Value>>, ScopedWriteDeniedCode> {
    let (Some(stage_idx), Some(receipt_idx)) = (
        map_root_opt(doc, STAGE_INDEX_ROOT)?,
        map_root_opt(doc, STAGE_RECEIPT_INDEX_ROOT)?,
    ) else {
        return Ok(BTreeMap::new());
    };
    let mut stages_by_page: BTreeMap<String, Vec<(f64, String, bool, Value)>> = BTreeMap::new();
    let mut receipts_by_page: BTreeMap<String, Vec<(bool, Value)>> = BTreeMap::new();
    let parse_composite = |k: &str| -> Option<(String, String)> {
        let colon = k.find(':')?;
        let flen: usize = k[..colon].parse().ok()?;
        let start1 = colon + 1;
        let end1 = start1.checked_add(flen)?;
        let rest = k.get(end1..)?;
        let colon2 = rest.find(':')?;
        let nlen: usize = rest[..colon2].parse().ok()?;
        let entry_id = rest.get(colon2 + 1..)?;
        if entry_id.len() != nlen {
            return None;
        }
        let page_id = k.get(start1..end1)?;
        (format!("{}:{}{}:{}", page_id.len(), page_id, entry_id.len(), entry_id) == k)
            .then(|| (page_id.to_string(), entry_id.to_string()))
    };
    let is_active = |rec: &YMapData| -> bool {
        let mut act: Option<i64> = None;
        let mut deact: Option<i64> = None;
        for (k, v) in rec.iter() {
            if v.as_bool() != Some(true) {
                continue;
            }
            if let Some(g) = k.strip_prefix("activate:").and_then(|s| s.parse::<i64>().ok()) {
                act = Some(act.unwrap_or(-1).max(g));
            } else if let Some(g) = k.strip_prefix("deactivate:").and_then(|s| s.parse::<i64>().ok()) {
                deact = Some(deact.unwrap_or(-1).max(g));
            }
        }
        act.is_some_and(|a| a > deact.unwrap_or(-1))
    };

    for (k, v) in stage_idx.iter() {
        if v.as_bool() != Some(true) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let (page_id, entry_id) = parse_composite(k).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let rec = map_root_opt(doc, &format!("{STAGE_PREFIX}{}", encode_uri_component(k)))?
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let payload = rec.get("payload").and_then(YVal::as_str).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let order = rec.get("order").and_then(YVal::as_f64).filter(|n| n.is_finite()).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let parsed: Value = serde_json::from_str(payload).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        stages_by_page
            .entry(page_id)
            .or_default()
            .push((order, entry_id, is_active(rec), parsed));
    }
    for (k, v) in receipt_idx.iter() {
        if v.as_bool() != Some(true) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let (page_id, entry_id) = parse_composite(k).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let rec = map_root_opt(doc, &format!("{STAGE_RECEIPT_PREFIX}{}", encode_uri_component(k)))?
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let runtime = rec
            .get("modelRuntimeKey")
            .and_then(YVal::as_str)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        receipts_by_page.entry(page_id).or_default().push((
            is_active(rec),
            json!({ "elementId": entry_id, "modelRuntimeKey": runtime }),
        ));
    }
    let mut out = BTreeMap::new();
    let page_ids: BTreeSet<String> = stages_by_page
        .keys()
        .chain(receipts_by_page.keys())
        .cloned()
        .collect();
    for page_id in page_ids {
        let mut active_stages: Vec<(f64, String, Value)> = stages_by_page
            .remove(&page_id)
            .unwrap_or_default()
            .into_iter()
            .filter_map(|(o, id, a, v)| a.then_some((o, id, v)))
            .collect();
        active_stages.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
        let authorities: BTreeSet<String> = active_stages
            .iter()
            .flat_map(|(_, _, s)| {
                s.get("characters")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|c| {
                        Some(format!(
                            "{}\0{}",
                            c.get("elementId")?.as_str()?,
                            c.get("modelRuntimeKey")?.as_str()?
                        ))
                    })
            })
            .collect();
        let mut receipts: Vec<Value> = receipts_by_page
            .remove(&page_id)
            .unwrap_or_default()
            .into_iter()
            .filter(|(a, r)| {
                *a && r
                    .get("elementId")
                    .and_then(Value::as_str)
                    .zip(r.get("modelRuntimeKey").and_then(Value::as_str))
                    .is_some_and(|(eid, mk)| authorities.contains(&format!("{eid}\0{mk}")))
            })
            .map(|(_, r)| r)
            .collect();
        receipts.sort_by(|a, b| {
            a.get("elementId")
                .and_then(Value::as_str)
                .cmp(&b.get("elementId").and_then(Value::as_str))
        });
        if active_stages.is_empty() {
            out.insert(page_id, None);
        } else {
            let stages: Vec<Value> = active_stages.into_iter().map(|(_, _, v)| v).collect();
            out.insert(
                page_id,
                Some(json!({
                    "kind": "toonstudio.studio-shared-3d-stage-collection",
                    "version": 3,
                    "authority": "page-shared-3d-stage-collection",
                    "stages": stages,
                    "visibilityReceipts": receipts,
                })),
            );
        }
    }
    Ok(out)
}


