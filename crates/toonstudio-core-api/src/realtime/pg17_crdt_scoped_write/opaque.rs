#![forbid(unsafe_code)]
//! `StudioCrdtService` 제한 편집(`scoped-write`) 미귀속(opaque) 루트 스냅샷 및 opaque GC 차단.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use crate::pg_rw::creator::bg3d_bundles_auth::ScopedAuthorization;
use crate::pg_rw::creator::scoped_write_effects::{
    project_scoped_authoring_document, studio_scoped_entity_touches_target, ScopedWriteDeniedCode,
};
use crate::realtime::pg17_crdt_guards::{DocIndex, RootChain};
use crate::realtime::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::pg17_crdt_scoped_authoring::materialize_authoring_from_crdt;
use crate::realtime::yjs_protocol_v1::{
    ItemContent, ItemParent, YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};
use crate::routes::studio_raster_asset::crdt_refs::is_reserved_raster_root;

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
pub(super) fn snapshot_opaque_roots(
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
            let RootChain::Root {
                root: "strokes",
                key: Some(stroke_id),
            } = idx.resolve_root_chain(item)
            else {
                continue;
            };
            if idx.is_item_deleted(item)
                || !matches!(item.content, ItemContent::Type(YjsTypeRef::Map))
            {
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
                            || entity.is_some_and(|e| {
                                studio_scoped_entity_touches_target(e, t, st_state)
                            })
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
    let before_doc =
        MaterializedDoc::from_update(before).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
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
