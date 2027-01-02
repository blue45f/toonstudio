#![forbid(unsafe_code)]
//! `StudioCrdtService` 제한 편집(`scoped-write`) CRDT Authoring 권한 투영.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use super::opaque::snapshot_opaque_roots;
use crate::pg_rw::creator::scoped_write_effects::{
    project_scoped_authoring_document, register_surface_references, scoped_entity_key,
    ScopedDocumentState, ScopedEntityState, ScopedWriteDeniedCode,
};
use crate::realtime::pg17_crdt_guards::DocIndex;
use crate::realtime::pg17_crdt_raster_guards::collect_raster_root_entries;
use crate::realtime::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::pg17_crdt_scoped_authoring::{
    decode_uri_component, deletion_target_entity_key, materialize_authoring_from_crdt,
    read_crdt_scoped_records, yval_to_json,
};
use crate::realtime::yjs_protocol_v1::YjsUpdate;
use crate::routes::studio_raster_asset::crdt_refs::{
    is_reserved_raster_root, RESERVED_CHECKPOINTS_ROOT, RESERVED_OPERATIONS_ROOT,
    RESERVED_SURFACES_ROOT, RESERVED_UNDO_ACKS_ROOT, RESERVED_UNDO_OPS_ROOT,
};

pub(crate) fn project_scoped_crdt_authority(
    update: &YjsUpdate,
    baseline: &Value,
    reference_sources: &BTreeMap<String, Value>,
) -> Result<(ScopedDocumentState, Value), ScopedWriteDeniedCode> {
    let doc = MaterializedDoc::from_update(update).map_err(|_| ScopedWriteDeniedCode::Unresolved)?;
    let authoring = materialize_authoring_from_crdt(baseline, &doc, reference_sources)?;
    let mut state = project_scoped_authoring_document(&authoring)?;
    let mut raw_map: BTreeMap<String, Map<String, Value>> = BTreeMap::new();
    let mut unassigned_surfaces: BTreeMap<String, Value> = BTreeMap::new();

    for rec in read_crdt_scoped_records(baseline, &doc, reference_sources)? {
        let key = scoped_entity_key(rec.kind, &rec.id, Some(&rec.page_id))?;
        let value = state
            .entities
            .get(&key)
            .map(|e| e.value.clone())
            .unwrap_or(rec.value);
        state.entities.insert(
            key.clone(),
            ScopedEntityState {
                kind: rec.kind.to_string(),
                id: rec.id,
                page_id: rec.page_id,
                layer_id: if rec.kind == "group" {
                    key.clone()
                } else {
                    rec.layer_id
                },
                value,
                deleted: rec.deleted,
                raw: None,
            },
        );
        // Group layer_id must equal group id (not key): fix immediately above
        if let Some(entry) = state.entities.get_mut(&key) {
            if entry.kind == "group" {
                entry.layer_id = entry.id.clone();
            }
        }
        raw_map
            .entry(key)
            .or_default()
            .insert("record".into(), rec.raw);
    }

    let snapshot_entities: Vec<(String, Value)> = state
        .entities
        .iter()
        .map(|(k, e)| (k.clone(), e.value.clone()))
        .collect();
    for (key, val) in snapshot_entities {
        register_surface_references(&val, &key, &mut state.surface_references);
    }

    let root_names: Vec<String> = doc.root_names().map(str::to_string).collect();
    for name in root_names {
        if matches!(
            name.as_str(),
            "strokes" | "scene-elements" | "layer-groups" | "studio-pages"
        ) || name.starts_with("scene-element:")
            || name.starts_with("layer-group:")
            || is_reserved_raster_root(&name)
        {
            continue;
        }
        if let Some(enc_pid) = name.strip_prefix("studio-page:") {
            let pid = decode_uri_component(enc_pid).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let map = doc
                .get_map_root(&name)
                .and_then(|o| o)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let mut obj = Map::new();
            for (k, v) in map.iter() {
                if !matches!(v, YVal::Undefined) {
                    obj.insert(k.to_string(), yval_to_json(v, &doc, 0)?);
                }
            }
            state
                .page_properties
                .entry(pid.clone())
                .or_insert_with(|| crate::http_types::json_deleted(true));
            raw_map
                .entry(format!("page:{pid}"))
                .or_default()
                .insert("record".into(), Value::Object(obj));
            continue;
        }
        if name == "stroke-order" {
            let Some(Some(arr)) = doc.get_array_root(&name) else {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            };
            let mut per_entity: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            for item in arr.items() {
                let mid = item.as_ymap().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let m = doc
                    .get_nested_map(mid)
                    .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let (kind, id) = if let Some(sid) = m.get("strokeId").and_then(YVal::as_str) {
                    ("stroke", sid)
                } else if let Some(eid) = m.get("elementId").and_then(YVal::as_str) {
                    ("element", eid)
                } else {
                    return Err(ScopedWriteDeniedCode::Ambiguous);
                };
                let mut obj = Map::new();
                for (k, v) in m.iter() {
                    if !matches!(v, YVal::Undefined) {
                        obj.insert(k.to_string(), yval_to_json(v, &doc, 0)?);
                    }
                }
                per_entity
                    .entry(scoped_entity_key(kind, id, None)?)
                    .or_default()
                    .push(Value::Object(obj));
            }
            for (k, entries) in per_entity {
                raw_map
                    .entry(k)
                    .or_default()
                    .insert("order".into(), Value::Array(entries));
            }
            continue;
        }
        if name == "page-order" {
            let Some(Some(arr)) = doc.get_array_root(&name) else {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            };
            let mut per_page: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            for item in arr.items() {
                let mid = item.as_ymap().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let m = doc
                    .get_nested_map(mid)
                    .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let pid = m
                    .get("pageId")
                    .and_then(YVal::as_str)
                    .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let mut obj = Map::new();
                for (k, v) in m.iter() {
                    if !matches!(v, YVal::Undefined) {
                        obj.insert(k.to_string(), yval_to_json(v, &doc, 0)?);
                    }
                }
                per_page
                    .entry(pid.to_string())
                    .or_default()
                    .push(Value::Object(obj));
            }
            for (pid, entries) in per_page {
                state
                    .page_properties
                    .entry(pid.clone())
                    .or_insert_with(|| crate::http_types::json_deleted(true));
                raw_map
                    .entry(format!("page:{pid}"))
                    .or_default()
                    .insert("order".into(), Value::Array(entries));
            }
            continue;
        }
        if matches!(name.as_str(), "studio-deletion-ops" | "studio-deletion-acks") {
            let Some(Some(m)) = doc.get_map_root(&name) else {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            };
            for (op_id, v) in m.iter() {
                let encoded = v.as_str().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
                let key = deletion_target_entity_key(encoded)?;
                if let Some(pid) = key.strip_prefix("page:") {
                    state
                        .page_properties
                        .entry(pid.to_string())
                        .or_insert_with(|| crate::http_types::json_deleted(true));
                }
                raw_map
                    .entry(key)
                    .or_default()
                    .insert(format!("{name}:{op_id}"), json!(encoded));
            }
        }
    }

    for (key, value) in raw_map {
        if let Some(pid) = key.strip_prefix("page:") {
            let authoring_prop = state
                .page_properties
                .get(pid)
                .cloned()
                .unwrap_or(Value::Null);
            state.page_properties.insert(
                pid.to_string(),
                json!({ "authoring": authoring_prop, "raw": value }),
            );
        } else {
            let entry = state
                .entities
                .get_mut(&key)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            entry.raw = Some(Value::Object(value));
        }
    }

    let r_idx = DocIndex::build(update);
    let r_snap =
        collect_raster_root_entries(&r_idx).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
    let mut surfaces: BTreeMap<String, Value> = BTreeMap::new();
    let mut op_logs: BTreeMap<String, Vec<(String, Value)>> = BTreeMap::new();
    let mut checkpoints: Vec<(String, Value)> = Vec::new();
    for (&(root, key), raw_json) in &r_snap.entries {
        let parsed: Value =
            serde_json::from_str(raw_json).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        match root {
            RESERVED_SURFACES_ROOT => {
                surfaces.insert(key.to_string(), parsed);
            }
            RESERVED_OPERATIONS_ROOT | RESERVED_UNDO_OPS_ROOT | RESERVED_UNDO_ACKS_ROOT => {
                if let Some(sid) = parsed.get("surfaceId").and_then(Value::as_str) {
                    op_logs
                        .entry(sid.to_string())
                        .or_default()
                        .push((format!("{root}:{key}"), parsed));
                }
            }
            RESERVED_CHECKPOINTS_ROOT => {
                if let Some(sid) = parsed
                    .pointer("/surface/surfaceId")
                    .and_then(Value::as_str)
                {
                    checkpoints.push((sid.to_string(), parsed));
                }
            }
            _ => {}
        }
    }
    for (sid, surface_val) in surfaces {
        let refs = state
            .surface_references
            .get(&sid)
            .cloned()
            .unwrap_or_default();
        let consumers: Vec<Option<&ScopedEntityState>> =
            refs.iter().map(|k| state.entities.get(k)).collect();
        let sid_ops = op_logs.remove(&sid).unwrap_or_default();
        let sid_cps: Vec<Value> = checkpoints
            .iter()
            .filter(|(s, _)| s == &sid)
            .map(|(_, v)| v.clone())
            .collect();
        let first = consumers.first().and_then(|o| *o);
        let consistent = first.is_some_and(|f| {
            consumers
                .iter()
                .all(|c| c.is_some_and(|e| e.page_id == f.page_id && e.layer_id == f.layer_id))
        });
        if !consistent {
            unassigned_surfaces.insert(
                sid,
                json!({ "surface": surface_val, "log": sid_ops, "checkpoints": sid_cps }),
            );
            continue;
        }
        let first = first.expect("checked above");
        let bad_op_owner = sid_ops.iter().any(|(rk, op)| {
            rk.starts_with(RESERVED_OPERATIONS_ROOT)
                && (op.pointer("/operation/pageId").and_then(Value::as_str)
                    != Some(first.page_id.as_str())
                    || op.pointer("/operation/layerId").and_then(Value::as_str)
                        != Some(first.layer_id.as_str()))
        });
        if bad_op_owner {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let skey = scoped_entity_key("surface", &sid, None)?;
        state.entities.insert(
            skey,
            ScopedEntityState {
                kind: "surface".into(),
                id: sid,
                page_id: first.page_id.clone(),
                layer_id: first.layer_id.clone(),
                value: surface_val.clone(),
                deleted: false,
                raw: Some(
                    json!({ "surface": surface_val, "log": sid_ops, "checkpoints": sid_cps }),
                ),
            },
        );
    }

    let unassigned_sorted: Vec<Value> = unassigned_surfaces
        .into_iter()
        .map(|(k, v)| json!([k, v]))
        .collect();
    state.global_properties = json!({
        "authoring": state.global_properties,
        "raw": {
            "opaqueRoots": snapshot_opaque_roots(update)?,
            "unassignedSurfaces": unassigned_sorted,
        }
    });
    Ok((state, authoring))
}
