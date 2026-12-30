#![forbid(unsafe_code)]
//! `StudioCrdtService` 제한 편집(`scoped-write`) 효과 admission·opaque GC 차단·참조 원본 조회.
//!
//! `studio-scoped-crdt-authority.ts`, `studio-scoped-crdt-opaque.ts`,
//! `studio-scoped-crdt-reference-sources.ts`를 순수 안전 Rust로 1:1 이식한다.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use crate::pg_rw::creator::bg3d_bundles_auth::ScopedAuthorization;
use crate::pg_rw::creator::scoped_write_effects::{
    admit_scoped_write_effects, parse_scoped_write_context_data, project_scoped_authoring_document,
    register_surface_references, scoped_entity_key, studio_scoped_entity_touches_target,
    ScopedDocumentState, ScopedEntityState, ScopedWriteDeniedCode, ScopedWriteEffectAdmission,
};
use crate::pg_rw::studio_live::crdt_store::load_document_tx;
use crate::pg_rw::PgRwError;
use crate::realtime::pg17_crdt_guards::{decode_yjs_v1_strict, DocIndex, RootChain};
use crate::realtime::pg17_crdt_raster_guards::collect_raster_root_entries;
use crate::realtime::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::pg17_crdt_root_schema::scene_work_asset::snapshot_studio_work_asset_references;
use crate::realtime::pg17_crdt_scoped_authoring::{
    decode_uri_component, deletion_target_entity_key, encode_uri_component,
    materialize_authoring_from_crdt, read_crdt_scoped_records, yval_to_json,
};
use crate::realtime::yjs_protocol_v1::{self, ItemContent, ItemParent, YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate};
use crate::routes::studio_raster_asset::crdt_refs::{
    is_reserved_raster_root, RESERVED_CHECKPOINTS_ROOT, RESERVED_OPERATIONS_ROOT,
    RESERVED_SURFACES_ROOT, RESERVED_UNDO_ACKS_ROOT, RESERVED_UNDO_OPS_ROOT,
};

const SELECT_WORK_ASSET_REF_SOURCES_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "descriptor" FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[]) FOR SHARE"#;

fn is_attributed_root(name: &str) -> bool {
    matches!(
        name,
        "strokes"
            | "scene-elements"
            | "layer-groups"
            | "studio-pages"
            | "stroke-order"
            | "page-order"
            | "studio-deletion-ops"
            | "studio-deletion-acks"
    ) || name.starts_with("scene-element:")
        || name.starts_with("layer-group:")
        || name.starts_with("studio-page:")
        || is_reserved_raster_root(name)
}

fn item_content_canonical(content: &ItemContent) -> Value {
    match content {
        ItemContent::Deleted(len) => json!(["deleted", len]),
        ItemContent::Json(items) => json!(["json", items]),
        ItemContent::Binary(bytes) => json!(["binary", bytes]),
        ItemContent::String(s) => json!(["string", s]),
        ItemContent::Embed(s) => json!(["embed", s]),
        ItemContent::Format { key, value_json } => json!(["format", key, value_json]),
        ItemContent::Type(ty) => json!(["type", format!("{ty:?}")]),
        ItemContent::Any(items) => json!(["any", format!("{items:?}")]),
        ItemContent::Doc { guid, opts } => json!(["doc", guid, format!("{opts:?}")]),
    }
}

/// 미귀속(opaque) 루트의 실제 Yjs Item wire 상태를 정규화해 비교한다.
pub(crate) fn snapshot_opaque_roots(
    update: &YjsUpdate,
) -> Result<Value, ScopedWriteDeniedCode> {
    let idx = DocIndex::build(update);
    type OpaqueRootItems = Vec<((u64, u64), Value)>;
    let mut by_root: BTreeMap<String, OpaqueRootItems> = BTreeMap::new();
    for block in &update.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else {
                continue;
            };
            let root_name = match idx.resolve_root_chain(item) {
                RootChain::Root { root, .. }
                | RootChain::NestedInRoot { root, .. }
                | RootChain::Deeper { root } => root,
                RootChain::Unresolved { .. } => return Err(ScopedWriteDeniedCode::Scope),
            };
            if is_attributed_root(root_name) {
                continue;
            }
            let parent_id = match &item.parent {
                Some(ItemParent::Id(pid)) => json!([pid.client, pid.clock]),
                _ => Value::Null,
            };
            let deleted = idx.is_item_deleted(item);
            let entry = json!({
                "id": [item.id.client, item.id.clock],
                "length": item.len(),
                "deleted": deleted,
                "parentId": parent_id,
                "parentSub": item.parent_sub,
                "origin": item.origin.map(|o| json!([o.client, o.clock])),
                "rightOrigin": item.right_origin.map(|o| json!([o.client, o.clock])),
                "content": if deleted { json!(["deleted", item.len()]) } else { item_content_canonical(&item.content) },
            });
            by_root
                .entry(root_name.to_string())
                .or_default()
                .push(((item.id.client, item.id.clock), entry));
        }
    }
    let mut out = Vec::with_capacity(by_root.len());
    for (root, mut items) in by_root {
        items.sort_by_key(|(id, _)| *id);
        let values: Vec<Value> = items.into_iter().map(|(_, v)| v).collect();
        out.push(json!([root, values]));
    }
    Ok(Value::Array(out))
}

fn max_clock_by_client(update: &YjsUpdate) -> BTreeMap<u64, u64> {
    let mut map = BTreeMap::new();
    for block in &update.clients {
        let mut max_c = 0u64;
        for st in &block.structs {
            let end = st.id().clock.saturating_add(st.len());
            if end > max_c {
                max_c = end;
            }
        }
        map.insert(block.client, max_c);
    }
    map
}

fn owned_stroke_anchor_ids(
    before_update: &YjsUpdate,
    before_doc: &MaterializedDoc,
    auth: &ScopedAuthorization,
    reference_sources: &BTreeMap<String, Value>,
) -> BTreeSet<(u64, u64)> {
    let mut anchors = BTreeSet::new();
    let idx = DocIndex::build(before_update);
    let strokes_root = before_doc.get_map_root("strokes").and_then(|o| o);
    let controlled = auth.parsed_controlled_targets();
    let proj_state = controlled.as_ref().and_then(|_| {
        materialize_authoring_from_crdt(&auth.work.work_doc, before_doc, reference_sources)
            .ok()
            .and_then(|v| project_scoped_authoring_document(&v).ok())
    });
    for block in &before_update.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else {
                continue;
            };
            let RootChain::Root { root: "strokes", key: Some(stroke_id) } =
                idx.resolve_root_chain(item)
            else {
                continue;
            };
            if idx.is_item_deleted(item) || !matches!(item.content, ItemContent::Type(YjsTypeRef::Map)) {
                continue;
            }
            let record_id_matches = strokes_root
                .and_then(|root| root.get(stroke_id))
                .and_then(YVal::as_ymap)
                .and_then(|mid| before_doc.get_nested_map(mid))
                .and_then(|rec| rec.get("id"))
                .and_then(YVal::as_str)
                == Some(stroke_id);
            if !record_id_matches {
                continue;
            }
            let skey = format!("stroke:{stroke_id}");
            let owner = auth.policy.ownership.get(&skey).map(String::as_str);
            let allowed_owner = owner.is_some_and(|tid| auth.target_ids.contains(tid));
            let unrestricted = match (controlled.as_deref(), proj_state.as_ref()) {
                (Some(ct), Some(st_state)) => {
                    let entity = st_state.entities.get(&skey);
                    !ct.iter().any(|t| {
                        owner == Some(t.id.as_str())
                            || entity.is_some_and(|e| studio_scoped_entity_touches_target(e, t, st_state))
                    })
                }
                _ => false,
            };
            if allowed_owner || unrestricted {
                anchors.insert((item.id.client, item.id.clock));
            }
        }
    }
    anchors
}

/// 신규 `GC` 범위가 기존 담당 획 anchor를 부모/origin으로 거슬러 올라가는지 fail-closed로 검사한다.
pub(crate) fn assert_scoped_opaque_gc_admission(
    before: &YjsUpdate,
    candidate: &YjsUpdate,
    merged: &YjsUpdate,
    auth: &ScopedAuthorization,
    reference_sources: &BTreeMap<String, Value>,
) -> Result<(), ScopedWriteDeniedCode> {
    let old_clocks = max_clock_by_client(before);
    let mut added_gc: Vec<(u64, u64, u64)> = Vec::new();
    for block in &merged.clients {
        let base_clock = old_clocks.get(&block.client).copied().unwrap_or(0);
        for st in &block.structs {
            if let YjsStruct::Gc { id, len } = st {
                let end = id.clock.saturating_add(*len);
                if end > base_clock {
                    added_gc.push((block.client, base_clock.max(id.clock), end));
                }
            }
        }
    }
    if added_gc.is_empty() {
        return Ok(());
    }
    let before_doc = MaterializedDoc::from_update(before).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
    let anchors = owned_stroke_anchor_ids(before, &before_doc, auth, reference_sources);
    let before_idx = DocIndex::build(before);
    let incoming_idx = DocIndex::build(candidate);

    let find_item = |id: YjsId| -> Option<&YjsItem> {
        before_idx
            .find_item_covering(id)
            .or_else(|| incoming_idx.find_item_covering(id))
    };

    let is_owned = |first: &YjsItem| -> bool {
        let mut curr = first;
        let mut seen = BTreeSet::new();
        while seen.insert((curr.id.client, curr.id.clock)) {
            if anchors.contains(&(curr.id.client, curr.id.clock)) {
                return true;
            }
            match &curr.parent {
                Some(ItemParent::YKey(k)) => {
                    if !is_attributed_root(k) {
                        return false;
                    }
                    return false;
                }
                Some(ItemParent::Id(pid)) => {
                    let Some(next) = find_item(*pid) else {
                        return false;
                    };
                    if !matches!(next.content, ItemContent::Type(_)) {
                        return false;
                    }
                    curr = next;
                }
                None => {
                    let Some(reference) = curr.origin.or(curr.right_origin) else {
                        return false;
                    };
                    let Some(next) = find_item(reference) else {
                        return false;
                    };
                    curr = next;
                }
            }
        }
        false
    };

    for (client, start, end) in added_gc {
        let mut clock = start;
        while clock < end {
            let Some(item) = incoming_idx.find_item_covering(YjsId { client, clock }) else {
                return Err(ScopedWriteDeniedCode::Scope);
            };
            if !is_owned(item) {
                return Err(ScopedWriteDeniedCode::Scope);
            }
            clock = end.min(item.id.clock.saturating_add(item.len()));
        }
    }
    Ok(())
}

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
        raw_map.entry(key).or_default().insert("record".into(), rec.raw);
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
                let m = doc.get_nested_map(mid).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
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
                raw_map.entry(k).or_default().insert("order".into(), Value::Array(entries));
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
                let m = doc.get_nested_map(mid).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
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
            let authoring_prop = state.page_properties.get(pid).cloned().unwrap_or(Value::Null);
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
    let r_snap = collect_raster_root_entries(&r_idx).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
    let mut surfaces: BTreeMap<String, Value> = BTreeMap::new();
    let mut op_logs: BTreeMap<String, Vec<(String, Value)>> = BTreeMap::new();
    let mut checkpoints: Vec<(String, Value)> = Vec::new();
    for (&(root, key), raw_json) in &r_snap.entries {
        let parsed: Value = serde_json::from_str(raw_json).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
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
                if let Some(sid) = parsed.pointer("/surface/surfaceId").and_then(Value::as_str) {
                    checkpoints.push((sid.to_string(), parsed));
                }
            }
            _ => {}
        }
    }
    for (sid, surface_val) in surfaces {
        let refs = state.surface_references.get(&sid).cloned().unwrap_or_default();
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
            consumers.iter().all(|c| {
                c.is_some_and(|e| e.page_id == f.page_id && e.layer_id == f.layer_id)
            })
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
                && (op.pointer("/operation/pageId").and_then(Value::as_str) != Some(first.page_id.as_str())
                    || op.pointer("/operation/layerId").and_then(Value::as_str) != Some(first.layer_id.as_str()))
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
                raw: Some(json!({ "surface": surface_val, "log": sid_ops, "checkpoints": sid_cps })),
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

pub(crate) async fn load_reference_sources_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    baseline: &Value,
    updates: &[&YjsUpdate],
) -> Result<BTreeMap<String, Value>, ScopedWriteDeniedCode> {
    let pages = baseline
        .get("pagesList")
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let mut present = BTreeSet::new();
    for page in pages {
        let els = page
            .get("elements")
            .and_then(Value::as_array)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        for el in els {
            if let Some(id) = el.get("id").and_then(Value::as_str) {
                present.insert(id.to_string());
            }
        }
    }
    let mut wanted: BTreeMap<String, String> = BTreeMap::new();
    for upd in updates {
        let doc = MaterializedDoc::from_update(upd).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let refs = snapshot_studio_work_asset_references(&doc);
        for (aid, r) in refs.admitted_references {
            if !present.contains(&aid) {
                wanted.insert(aid, r.element_type);
            }
        }
    }
    if wanted.is_empty() {
        return Ok(BTreeMap::new());
    }
    let ids: Vec<String> = wanted.keys().cloned().collect();
    let rows = tx
        .query(SELECT_WORK_ASSET_REF_SOURCES_SQL, &[&work_id, &ids])
        .await
        .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
    let mut result = BTreeMap::new();
    for row in rows {
        let asset_id: String = row.try_get(0).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let el_type: String = row.try_get(1).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let descriptor: Value = row.try_get(2).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let Some(expected_type) = wanted.get(&asset_id) else {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        };
        let desc_el = descriptor
            .get("element")
            .and_then(Value::as_object)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if &el_type != expected_type
            || desc_el.get("id").and_then(Value::as_str) != Some(asset_id.as_str())
            || desc_el.get("type").and_then(Value::as_str) != Some(el_type.as_str())
            || result.contains_key(&asset_id)
        {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let mut el = desc_el.clone();
        el.insert(
            "src".into(),
            json!(format!("work-asset://{el_type}/{}", encode_uri_component(&asset_id))),
        );
        result.insert(asset_id, Value::Object(el));
    }
    if result.len() != wanted.len() {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    Ok(result)
}

/// REST `PATCH /api/creator/works/:id` 역할 파이프라인 전체 문서 검사용 현재 CRDT Authoring 문서 조회.
pub(crate) async fn load_scoped_crdt_authority_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    baseline: &Value,
) -> Result<Value, PgRwError> {
    let hydration = load_document_tx(tx, work_id, None).await?;
    let mut parts: Vec<&[u8]> = Vec::new();
    if let Some(ref snap) = hydration.snapshot {
        parts.push(&snap.snapshot);
    }
    for upd in &hydration.updates {
        parts.push(&upd.payload);
    }
    let merged_bytes = if parts.is_empty() {
        yjs_protocol_v1::empty_update()
    } else if parts.len() == 1 {
        parts[0].to_vec()
    } else {
        yjs_protocol_v1::merge_updates(&parts)
            .map_err(|_| ScopedWriteDeniedCode::Unresolved.into_pg_error())?
    };
    let merged = decode_yjs_v1_strict(&merged_bytes)
        .map_err(|_| ScopedWriteDeniedCode::Ambiguous.into_pg_error())?;
    let refs = load_reference_sources_tx(tx, work_id, baseline, &[&merged])
        .await
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (_, authoring) = project_scoped_crdt_authority(&merged, baseline, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    Ok(authoring)
}

/// CRDT 후보 업데이트의 제한 편집(`scoped-write` / `mappedFull`) 효과를 트랜잭션 내부에서 승인한다.
pub(crate) async fn admit_scoped_crdt_update_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    before_update: &YjsUpdate,
    candidate_update: &YjsUpdate,
    merged_update: &YjsUpdate,
    auth: &ScopedAuthorization,
) -> Result<ScopedWriteEffectAdmission, PgRwError> {
    let refs = load_reference_sources_tx(
        tx,
        work_id,
        &auth.work.work_doc,
        &[before_update, merged_update],
    )
    .await
    .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    assert_scoped_opaque_gc_admission(before_update, candidate_update, merged_update, auth, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (before_state, _) = project_scoped_crdt_authority(before_update, &auth.work.work_doc, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (after_state, _) = project_scoped_crdt_authority(merged_update, &auth.work.work_doc, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let ctx_data = match auth.context.as_ref() {
        Some(raw) => parse_scoped_write_context_data(raw)
            .map_err(ScopedWriteDeniedCode::into_pg_error)?,
        None => crate::pg_rw::creator::scoped_write_effects::ScopedWriteContextData {
            policy_version: auth.policy.version,
            grant_ids: Vec::new(),
            creations: Vec::new(),
            restorations: Vec::new(),
        },
    };
    let targets = auth.parsed_targets();
    let controlled = auth.parsed_controlled_targets();
    admit_scoped_write_effects(
        &before_state,
        &after_state,
        &ctx_data,
        &targets,
        &auth.policy.ownership,
        controlled.as_deref(),
    )
    .map_err(ScopedWriteDeniedCode::into_pg_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };

    #[test]
    fn ref_source_sql_is_safe_and_opaque_root_detects_foreign_mutation() {
        assert_no_runtime_ddl(SELECT_WORK_ASSET_REF_SOURCES_SQL);
        assert_no_secret_or_object_path_projection(SELECT_WORK_ASSET_REF_SOURCES_SQL);
        assert_sequential_placeholders(SELECT_WORK_ASSET_REF_SOURCES_SQL, 2);
        assert_no_bare_for_update_on_join(SELECT_WORK_ASSET_REF_SOURCES_SQL);

        let empty = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::empty_update())
            .expect("empty");
        assert_eq!(snapshot_opaque_roots(&empty), Ok(json!([])));
        let custom = yjs_protocol_v1::encode_update(&YjsUpdate {
            clients: vec![yjs_protocol_v1::ClientStructBlock {
                client: 1,
                structs: vec![YjsStruct::Item(YjsItem {
                    id: YjsId { client: 1, clock: 0 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("custom-3d-root".into())),
                    parent_sub: Some("k".into()),
                    has_parent_sub_bit: true,
                    content: ItemContent::Json(vec!["\"v1\"".into()]),
                })],
            }],
            delete_set: yjs_protocol_v1::DeleteSet::default(),
        });
        let custom_upd = yjs_protocol_v1::decode_update_strict(&custom.expect("encode custom"))
            .expect("custom");
        assert_ne!(
            snapshot_opaque_roots(&empty),
            snapshot_opaque_roots(&custom_upd)
        );
    }

    #[test]
    fn opaque_gc_without_owned_stroke_anchor_is_denied() {
        let before = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::empty_update())
            .expect("empty");
        let gc_upd = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::encode_update(
            &YjsUpdate {
                clients: vec![yjs_protocol_v1::ClientStructBlock {
                    client: 9,
                    structs: vec![YjsStruct::Gc {
                        id: YjsId { client: 9, clock: 0 },
                        len: 1,
                    }],
                }],
                delete_set: yjs_protocol_v1::DeleteSet::default(),
            },
        )
        .expect("encode gc"))
        .expect("gc");
        let auth = ScopedAuthorization {
            work: crate::pg_rw::creator::bg3d_bundles_auth::ScopedWorkAccess {
                view: true,
                edit: false,
                authorization_expires_at_ms: None,
                owner_user_id: "owner".into(),
                revision: 1,
                work_doc: json!({ "pagesList": [] }),
                work_now_ms: 1000,
            },
            policy: crate::pg_rw::creator::bg3d_bundles_auth::ScopedPolicy {
                version: 1,
                targets: vec![],
                grants: vec![],
                ownership: BTreeMap::new(),
                role_pipeline: None,
            },
            targets: vec![],
            target_ids: BTreeSet::new(),
            grants: vec![],
            context: Some(json!({ "version": 1 })),
            mapped_full: None,
            now_ms: 1000,
        };
        assert_eq!(
            assert_scoped_opaque_gc_admission(&before, &gc_upd, &gc_upd, &auth, &BTreeMap::new()),
            Err(ScopedWriteDeniedCode::Scope)
        );
    }
}
