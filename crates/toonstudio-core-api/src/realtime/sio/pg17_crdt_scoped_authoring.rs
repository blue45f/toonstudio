#![forbid(unsafe_code)]
//! `MaterializedDoc`에서 Authoring 원고 및 제한 편집 이력 레코드를 재구성한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::pg_rw::creator::scoped_write_effects::{projection_group_key, ScopedWriteDeniedCode};
use crate::realtime::sio::pg17_crdt_raster_guards::parse_studio_crdt_deletion_target;
use crate::realtime::sio::pg17_crdt_raster_schema::StudioCrdtDeletionTarget;
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};

pub(crate) use super::pg17_crdt_scoped_decode::{decode_uri_component, encode_uri_component, yval_to_json};
use super::pg17_crdt_scoped_decode::{authoring_id, decode_authoring, OPTIONAL_PAGE_PROPERTIES};
use super::pg17_crdt_scoped_projection::{
    is_admitted_work_asset_element, is_procedural_svg_ref, is_topology_ref,
    project_draw_stroke, project_layer_group, project_scene_element, shared_stage_overlay_ids,
};

pub(crate) struct CrdtScopedRecord {
    pub kind: &'static str,
    pub id: String,
    pub page_id: String,
    pub layer_id: String,
    pub deleted: bool,
    pub value: Value,
    pub raw: Value,
}


type BaselinePages = (Map<String, Value>, Vec<Map<String, Value>>, BTreeMap<String, Value>);

fn baseline_pages(baseline: &Value) -> Result<BaselinePages, ScopedWriteDeniedCode> {
    let doc = baseline.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let pages_arr = doc
        .get("pagesList")
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let mut page_ids = BTreeSet::new();
    let mut sources = BTreeMap::new();
    let mut pages = Vec::with_capacity(pages_arr.len());
    for raw in pages_arr {
        let page = raw.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let pid = authoring_id(page.get("id").and_then(Value::as_str).map(|s| YVal::String(s.to_string())).as_ref())?;
        let els = page
            .get("elements")
            .and_then(Value::as_array)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if !page_ids.insert(pid.clone())
            || page.get("groups").is_some_and(|g| !g.is_array())
        {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        for el_val in els {
            let el = el_val.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let eid = authoring_id(el.get("id").and_then(Value::as_str).map(|s| YVal::String(s.to_string())).as_ref())?;
            if el.get("type").and_then(Value::as_str).is_none_or(str::is_empty)
                || sources.contains_key(&eid)
            {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            sources.insert(eid, el_val.clone());
        }
        pages.push(page.clone());
    }
    Ok((doc.clone(), pages, sources))
}

fn entity_raw_bundle(
    record_json: Value,
    order_entries: &[Value],
    id_key: &str,
    id: &str,
    target_json: &str,
    deletions: &[(String, String)],
    acknowledgements: &[(String, String)],
) -> Value {
    let order: Vec<Value> = if id_key.is_empty() {
        Vec::new()
    } else {
        order_entries
            .iter()
            .filter(|entry| entry.get(id_key).and_then(Value::as_str) == Some(id))
            .cloned()
            .collect()
    };
    let dels: Vec<Value> = deletions
        .iter()
        .filter(|(_, v)| v == target_json)
        .map(|(k, v)| json!([k, v]))
        .collect();
    let acks: Vec<Value> = acknowledgements
        .iter()
        .filter(|(_, v)| v == target_json)
        .map(|(k, v)| json!([k, v]))
        .collect();
    json!({
        "record": record_json,
        "order": order,
        "deletions": dels,
        "acknowledgements": acks,
    })
}

pub(crate) fn materialize_authoring_from_crdt(
    baseline: &Value,
    doc: &MaterializedDoc,
    reference_sources: &BTreeMap<String, Value>,
) -> Result<Value, ScopedWriteDeniedCode> {
    let (mut doc_obj, base_pages, sources) = baseline_pages(baseline)?;
    let decoded = decode_authoring(doc)?;

    for scene in &decoded.scene_elements {
        if scene.deleted || scene.payload_type != "reference" {
            continue;
        }
        let el_type = scene
            .props
            .get("elementType")
            .and_then(Value::as_str)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let src = reference_sources.get(&scene.id).or_else(|| sources.get(&scene.id));
        let procedural = is_procedural_svg_ref(&scene.props, &scene.id);
        if procedural && src.is_none() {
            continue;
        }
        let Some(src_val) = src else {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        };
        if src_val.get("type").and_then(Value::as_str) != Some(el_type) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        if !procedural && !is_topology_ref(&scene.payload_type, &scene.props) && !is_admitted_work_asset_element(src_val) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
    }

    let source_page_by_id: BTreeMap<String, &Map<String, Value>> = base_pages
        .iter()
        .filter_map(|p| Some((p.get("id")?.as_str()?.to_string(), p)))
        .collect();
    let mut managed_page_ids = BTreeSet::new();
    let mut active_pages: Vec<(usize, String, Map<String, Value>)> = Vec::new();
    for rec in &decoded.pages {
        managed_page_ids.insert(rec.id.clone());
        if rec.deleted {
            continue;
        }
        let mut mat = source_page_by_id
            .get(&rec.id)
            .map(|s| (*s).clone())
            .unwrap_or_else(|| {
                let mut m = Map::new();
                m.insert("id".into(), json!(rec.id));
                m.insert("elements".into(), json!([]));
                m
            });
        for (k, v) in &rec.props {
            mat.insert(k.clone(), v.clone());
        }
        mat.insert("id".into(), json!(rec.id));
        for key in &rec.unset_props {
            if OPTIONAL_PAGE_PROPERTIES.contains(&key.as_str()) {
                mat.remove(key);
            }
        }
        if rec.shared3d_managed {
            match &rec.shared3d_stage {
                None => {
                    mat.remove("shared3dStage");
                }
                Some(v) => {
                    mat.insert("shared3dStage".into(), v.clone());
                }
            }
        }
        active_pages.push((rec.order_index, rec.id.clone(), mat));
    }
    active_pages.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

    let mut page_cursor = 0usize;
    let mut ordered_pages = Vec::new();
    for page in &base_pages {
        let pid = page.get("id").and_then(Value::as_str).unwrap_or("");
        if !managed_page_ids.contains(pid) {
            ordered_pages.push(page.clone());
        } else if page_cursor < active_pages.len() {
            ordered_pages.push(active_pages[page_cursor].2.clone());
            page_cursor += 1;
        }
    }
    while page_cursor < active_pages.len() {
        ordered_pages.push(active_pages[page_cursor].2.clone());
        page_cursor += 1;
    }

    let page_id_set: BTreeSet<String> = ordered_pages
        .iter()
        .filter_map(|p| p.get("id").and_then(Value::as_str).map(str::to_string))
        .collect();
    let mut source_groups: BTreeMap<String, (String, Value)> = BTreeMap::new();
    for page in &ordered_pages {
        let pid = page.get("id").and_then(Value::as_str).unwrap_or("");
        if let Some(gs) = page.get("groups").and_then(Value::as_array) {
            for g in gs {
                if let Some(gid) = g.get("id").and_then(Value::as_str) {
                    if let Ok(key) = projection_group_key(pid, gid) {
                        source_groups.entry(key).or_insert_with(|| (pid.to_string(), g.clone()));
                    }
                }
            }
        }
    }
    let mut managed_groups = BTreeSet::new();
    let mut active_groups_by_page: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for g in &decoded.groups {
        let Ok(key) = projection_group_key(&g.page_id, &g.id) else {
            continue;
        };
        managed_groups.insert(key.clone());
        if g.deleted || !page_id_set.contains(&g.page_id) {
            continue;
        }
        let mut projected = project_layer_group(g)?;
        if let (Some(obj), Some((_, src_g))) = (projected.as_object_mut(), source_groups.get(&key)) {
            if let Some(collapsed) = src_g.get("collapsed") {
                obj.insert("collapsed".into(), collapsed.clone());
            }
        }
        active_groups_by_page.entry(g.page_id.clone()).or_default().push(projected);
    }
    let mut available_group_keys = BTreeSet::new();
    for k in source_groups.keys() {
        if !managed_groups.contains(k) {
            available_group_keys.insert(k.clone());
        }
    }
    for (pid, gs) in &active_groups_by_page {
        for g in gs {
            if let Some(gid) = g.get("id").and_then(Value::as_str) {
                if let Ok(k) = projection_group_key(pid, gid) {
                    available_group_keys.insert(k);
                }
            }
        }
    }

    let mut managed_el_ids = BTreeSet::new();
    let mut active_by_page: BTreeMap<String, Vec<(usize, String, Value)>> = BTreeMap::new();
    for stroke in &decoded.strokes {
        managed_el_ids.insert(stroke.id.clone());
        if stroke.deleted {
            continue;
        }
        let mut el = project_draw_stroke(stroke);
        if let Some(obj) = el.as_object_mut() {
            let keep_group = stroke.layer_id != "page-root"
                && projection_group_key(&stroke.page_id, &stroke.layer_id)
                    .ok()
                    .is_some_and(|k| available_group_keys.contains(&k));
            if keep_group {
                obj.insert("groupId".into(), json!(stroke.layer_id));
            } else {
                obj.remove("groupId");
            }
        }
        active_by_page
            .entry(stroke.page_id.clone())
            .or_default()
            .push((stroke.order_index, stroke.id.clone(), el));
    }
    for scene in &decoded.scene_elements {
        managed_el_ids.insert(scene.id.clone());
        if scene.deleted {
            continue;
        }
        let src_val = if scene.payload_type != "reference" {
            sources.get(&scene.id).cloned()
        } else {
            let el_type = scene.props.get("elementType").and_then(Value::as_str);
            let local = sources.get(&scene.id).filter(|s| s.get("type").and_then(Value::as_str) == el_type);
            let hydrated = (!is_topology_ref(&scene.payload_type, &scene.props))
                .then(|| reference_sources.get(&scene.id))
                .flatten()
                .filter(|s| s.get("type").and_then(Value::as_str) == el_type);
            match (hydrated, local) {
                (Some(h), Some(l)) => {
                    let mut merged = h.as_object().cloned().unwrap_or_default();
                    if let Some(lo) = l.as_object() {
                        for (k, v) in lo {
                            merged.insert(k.clone(), v.clone());
                        }
                    }
                    Some(Value::Object(merged))
                }
                (Some(h), None) => Some(h.clone()),
                (None, Some(l)) => Some(l.clone()),
                (None, None) => None,
            }
        };
        if scene.payload_type == "reference"
            && !is_procedural_svg_ref(&scene.props, &scene.id)
            && src_val.is_none()
        {
            continue;
        }
        let mut el = project_scene_element(scene, src_val.as_ref())?;
        if let Some(obj) = el.as_object_mut() {
            let keep_group = scene.layer_id != "page-root"
                && projection_group_key(&scene.page_id, &scene.layer_id)
                    .ok()
                    .is_some_and(|k| available_group_keys.contains(&k));
            if keep_group {
                obj.insert("groupId".into(), json!(scene.layer_id));
            } else {
                obj.remove("groupId");
            }
        }
        active_by_page
            .entry(scene.page_id.clone())
            .or_default()
            .push((scene.order_index, scene.id.clone(), el));
    }
    for bucket in active_by_page.values_mut() {
        bucket.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    }

    let mut final_pages = Vec::with_capacity(ordered_pages.len());
    for mut page in ordered_pages {
        let pid = page.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        let active = active_by_page.remove(&pid).unwrap_or_default();
        let orig_els = page.get("elements").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut cursor = 0usize;
        let mut next_els = Vec::with_capacity(orig_els.len().max(active.len()));
        for el in orig_els {
            let eid = el.get("id").and_then(Value::as_str).unwrap_or("");
            if !managed_el_ids.contains(eid) {
                next_els.push(el);
            } else if cursor < active.len() {
                next_els.push(active[cursor].2.clone());
                cursor += 1;
            }
        }
        while cursor < active.len() {
            next_els.push(active[cursor].2.clone());
            cursor += 1;
        }
        for el in &mut next_els {
            if let Some(obj) = el.as_object_mut() {
                if let Some(gid) = obj.get("groupId").and_then(Value::as_str).map(str::to_string) {
                    if !projection_group_key(&pid, &gid).ok().is_some_and(|k| available_group_keys.contains(&k)) {
                        obj.remove("groupId");
                    }
                }
            }
        }
        if let Some(stage_val) = page.get("shared3dStage") {
            let overlay = shared_stage_overlay_ids(stage_val, &next_els);
            if !overlay.is_empty() {
                for el in &mut next_els {
                    if let Some(obj) = el.as_object_mut() {
                        if obj.get("id").and_then(Value::as_str).is_some_and(|id| overlay.contains(id)) {
                            obj.insert("hidden".into(), json!(true));
                        }
                    }
                }
            }
        }
        let mut first_member: BTreeMap<String, usize> = BTreeMap::new();
        for (idx, el) in next_els.iter().enumerate() {
            if let Some(gid) = el.get("groupId").and_then(Value::as_str) {
                first_member.entry(gid.to_string()).or_insert(idx);
            }
        }
        let mut legacy_groups: Vec<Value> = page
            .get("groups")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|g| {
                g.get("id")
                    .and_then(Value::as_str)
                    .and_then(|gid| projection_group_key(&pid, gid).ok())
                    .is_some_and(|k| !managed_groups.contains(&k))
            })
            .collect();
        let mut managed_g = active_groups_by_page.remove(&pid).unwrap_or_default();
        managed_g.sort_by(|a, b| {
            let aid = a.get("id").and_then(Value::as_str).unwrap_or("");
            let bid = b.get("id").and_then(Value::as_str).unwrap_or("");
            first_member
                .get(aid)
                .copied()
                .unwrap_or(usize::MAX)
                .cmp(&first_member.get(bid).copied().unwrap_or(usize::MAX))
                .then_with(|| aid.cmp(bid))
        });
        legacy_groups.extend(managed_g);
        page.insert("elements".into(), Value::Array(next_els));
        if !legacy_groups.is_empty() || page.contains_key("groups") {
            page.insert("groups".into(), Value::Array(legacy_groups));
        }
        final_pages.push(Value::Object(page));
    }
    doc_obj.insert("pagesList".into(), Value::Array(final_pages));
    Ok(Value::Object(doc_obj))
}

pub(crate) fn read_crdt_scoped_records(
    baseline: &Value,
    doc: &MaterializedDoc,
    reference_sources: &BTreeMap<String, Value>,
) -> Result<Vec<CrdtScopedRecord>, ScopedWriteDeniedCode> {
    let (_, _, sources) = baseline_pages(baseline)?;
    let decoded = decode_authoring(doc)?;
    let mut result = Vec::new();
    for stroke in decoded.strokes {
        let target = serde_json::to_string(&json!(["stroke", stroke.id]))
            .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let value = project_draw_stroke(&stroke);
        let raw = entity_raw_bundle(
            stroke.raw_record,
            &decoded.mixed_order,
            "strokeId",
            &stroke.id,
            &target,
            &decoded.deletions,
            &decoded.acknowledgements,
        );
        result.push(CrdtScopedRecord {
            kind: "stroke",
            id: stroke.id,
            page_id: stroke.page_id,
            layer_id: stroke.layer_id,
            deleted: stroke.deleted,
            value,
            raw,
        });
    }
    for scene in decoded.scene_elements {
        let src = reference_sources.get(&scene.id).or_else(|| sources.get(&scene.id));
        let is_ref = scene.payload_type == "reference";
        let procedural = is_ref && is_procedural_svg_ref(&scene.props, &scene.id);
        let el_type = scene.props.get("elementType").and_then(Value::as_str);
        let unresolved = is_ref
            && !procedural
            && src.is_none_or(|s| s.get("type").and_then(Value::as_str) != el_type);
        let value = if unresolved {
            let mut out = scene.props.clone();
            out.insert("id".into(), json!(scene.id));
            if let Some(t) = el_type {
                out.insert("type".into(), json!(t));
            }
            if scene.layer_id != "page-root" {
                out.insert("groupId".into(), json!(scene.layer_id));
            }
            Value::Object(out)
        } else {
            project_scene_element(&scene, src)?
        };
        let target = serde_json::to_string(&json!(["scene", scene.id]))
            .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let raw = entity_raw_bundle(
            scene.raw_record,
            &decoded.mixed_order,
            "elementId",
            &scene.id,
            &target,
            &decoded.deletions,
            &decoded.acknowledgements,
        );
        result.push(CrdtScopedRecord {
            kind: "element",
            id: scene.id,
            page_id: scene.page_id,
            layer_id: scene.layer_id,
            deleted: scene.deleted,
            value,
            raw,
        });
    }
    for group in decoded.groups {
        let target = serde_json::to_string(&json!(["group", group.page_id, group.id]))
            .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let value = project_layer_group(&group)?;
        let raw = entity_raw_bundle(
            group.raw_record,
            &[],
            "",
            "",
            &target,
            &decoded.deletions,
            &decoded.acknowledgements,
        );
        result.push(CrdtScopedRecord {
            kind: "group",
            id: group.id,
            page_id: group.page_id,
            layer_id: String::new(),
            deleted: group.deleted,
            value,
            raw,
        });
    }
    Ok(result)
}

pub(crate) fn deletion_target_entity_key(encoded: &str) -> Result<String, ScopedWriteDeniedCode> {
    let target = parse_studio_crdt_deletion_target(encoded).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    match target {
        StudioCrdtDeletionTarget::Page(id) => Ok(format!("page:{id}")),
        StudioCrdtDeletionTarget::Stroke(id) => Ok(format!("stroke:{id}")),
        StudioCrdtDeletionTarget::Scene(id) => Ok(format!("element:{id}")),
        StudioCrdtDeletionTarget::Group { page_id, id } => {
            Ok(format!("group:{}", projection_group_key(&page_id, &id)?))
        }
    }
}
