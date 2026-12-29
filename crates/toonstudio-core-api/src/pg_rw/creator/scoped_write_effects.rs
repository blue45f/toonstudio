#![forbid(unsafe_code)]
//! 제한 편집(`studio-scoped-write`) 정본 문서 투영 및 전후 효과 admission 엔진.
//!
//! `packages/contracts/src/studio-scoped-write-effects.ts`와 1:1 동등한 fail-closed 규칙을 제공한다.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use serde_json::Value;

use crate::pg_rw::admin_nestjs_quality::canonical_json;
use crate::pg_rw::creator::bg3d_bundle_chain::parse_scoped_write_context;
pub use crate::pg_rw::creator::scoped_write_geometry::{
    is_scoped_bounded_id, is_studio_composite_path, map_without_keys, matches_target,
    projection_group_key, register_surface_references, render_dependencies,
    scoped_entity_identity, scoped_entity_key, studio_scoped_entity_touches_target,
    ParsedScopedTarget, ScopedDocumentState, ScopedEntityState, ScopedWriteDeniedCode,
    RENDER_NODE_PREFIX,
};


#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedEntityDecl {
    pub kind: String,
    pub id: String,
    pub target_id: String,
}

#[derive(Debug, Clone)]
pub struct ScopedWriteContextData {
    pub policy_version: i32,
    pub grant_ids: Vec<String>,
    pub creations: Vec<ScopedEntityDecl>,
    pub restorations: Vec<ScopedEntityDecl>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedWriteEffectAdmission {
    pub created: Vec<ScopedEntityDecl>,
    pub target_ids: Vec<String>,
    pub changed_entity_keys: Vec<String>,
}

pub(super) fn json_eq(left: &Value, right: &Value) -> bool {
    canonical_json(left) == canonical_json(right)
}

pub(super) fn opt_json_eq(left: Option<&Value>, right: Option<&Value>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(a), Some(b)) => json_eq(a, b),
        _ => false,
    }
}

fn str_vec_eq(left: &[String], right: &[String]) -> bool {
    left == right
}

fn parse_decl_list(val: Option<&Value>) -> Result<Vec<ScopedEntityDecl>, ScopedWriteDeniedCode> {
    let arr = val
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Context)?;
    let mut out = Vec::with_capacity(arr.len());
    for entry in arr {
        let kind = entry
            .get("kind")
            .and_then(Value::as_str)
            .ok_or(ScopedWriteDeniedCode::Context)?;
        let id = entry
            .get("id")
            .and_then(Value::as_str)
            .ok_or(ScopedWriteDeniedCode::Context)?;
        let target_id = entry
            .get("targetId")
            .and_then(Value::as_str)
            .ok_or(ScopedWriteDeniedCode::Context)?;
        out.push(ScopedEntityDecl {
            kind: kind.to_string(),
            id: id.to_string(),
            target_id: target_id.to_string(),
        });
    }
    Ok(out)
}

pub fn parse_scoped_write_context_data(
    value: &Value,
) -> Result<ScopedWriteContextData, ScopedWriteDeniedCode> {
    let parsed = parse_scoped_write_context(value).map_err(|_| ScopedWriteDeniedCode::Context)?;
    let policy_version = parsed
        .get("policyVersion")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .filter(|v| *v >= 1)
        .ok_or(ScopedWriteDeniedCode::Context)?;
    let grant_ids = parsed
        .get("grantIds")
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Context)?
        .iter()
        .map(|g| g.as_str().map(str::to_string))
        .collect::<Option<Vec<_>>>()
        .ok_or(ScopedWriteDeniedCode::Context)?;
    Ok(ScopedWriteContextData {
        policy_version,
        grant_ids,
        creations: parse_decl_list(parsed.get("creations"))?,
        restorations: parse_decl_list(parsed.get("restorations"))?,
    })
}

pub fn project_scoped_authoring_document(
    value: &Value,
) -> Result<ScopedDocumentState, ScopedWriteDeniedCode> {
    let doc = value.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let pages_list = doc
        .get("pagesList")
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let global_properties = map_without_keys(doc, &["pagesList"]);
    let mut entities: BTreeMap<String, ScopedEntityState> = BTreeMap::new();
    let mut entity_order: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut page_properties: BTreeMap<String, Value> = BTreeMap::new();
    let mut page_order: Vec<String> = Vec::with_capacity(pages_list.len());
    let mut surface_references: BTreeMap<String, Vec<String>> = BTreeMap::new();
    register_surface_references(&global_properties, "global", &mut surface_references);
    let mut authoring_ids: BTreeSet<String> = BTreeSet::new();

    for page_val in pages_list {
        let page = page_val
            .as_object()
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let page_id = page
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_scoped_bounded_id(s))
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        let elements = page
            .get("elements")
            .and_then(Value::as_array)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if page_properties.contains_key(page_id) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let groups: &[Value] = match page.get("groups") {
            None => &[],
            Some(Value::Array(arr)) => arr.as_slice(),
            Some(_) => return Err(ScopedWriteDeniedCode::Ambiguous),
        };
        let props = map_without_keys(page, &["elements", "groups"]);
        register_surface_references(&props, &format!("page:{page_id}"), &mut surface_references);
        page_order.push(page_id.to_string());
        page_properties.insert(page_id.to_string(), props);

        let mut group_ids: BTreeSet<String> = BTreeSet::new();
        let mut group_order: Vec<String> = Vec::with_capacity(groups.len());
        for gval in groups {
            let group = gval.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let gid = group
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_scoped_bounded_id(s))
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            if !group_ids.insert(gid.to_string()) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            let key = scoped_entity_key("group", gid, Some(page_id))?;
            if entities.contains_key(&key) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            register_surface_references(gval, &key, &mut surface_references);
            entities.insert(
                key.clone(),
                ScopedEntityState {
                    kind: "group".to_string(),
                    id: gid.to_string(),
                    page_id: page_id.to_string(),
                    layer_id: gid.to_string(),
                    value: gval.clone(),
                    deleted: false,
                    raw: None,
                },
            );
            group_order.push(key);
        }

        let mut el_order: Vec<String> = Vec::with_capacity(elements.len());
        for eval in elements {
            let el = eval.as_object().ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let eid = el
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_scoped_bounded_id(s))
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let ty = el
                .get("type")
                .and_then(Value::as_str)
                .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
            let kind = if ty == "draw" { "stroke" } else { "element" };
            let layer_id = el
                .get("groupId")
                .and_then(Value::as_str)
                .filter(|gid| is_scoped_bounded_id(gid) && group_ids.contains(*gid))
                .unwrap_or("page-root");
            let key = scoped_entity_key(kind, eid, Some(page_id))?;
            if entities.contains_key(&key) || !authoring_ids.insert(eid.to_string()) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
            register_surface_references(eval, &key, &mut surface_references);
            entities.insert(
                key.clone(),
                ScopedEntityState {
                    kind: kind.to_string(),
                    id: eid.to_string(),
                    page_id: page_id.to_string(),
                    layer_id: layer_id.to_string(),
                    value: eval.clone(),
                    deleted: false,
                    raw: None,
                },
            );
            el_order.push(key);
        }
        entity_order.insert(format!("{page_id}:groups"), group_order);
        entity_order.insert(format!("{page_id}:elements"), el_order);
    }

    Ok(ScopedDocumentState {
        entities,
        entity_order,
        page_properties,
        page_order,
        global_properties,
        surface_references,
    })
}


fn members_by_layer(state: &ScopedDocumentState) -> BTreeMap<(String, String), Vec<String>> {
    let mut result: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    for entity in state.entities.values() {
        if entity.kind == "group" {
            continue;
        }
        if let Ok(key) = scoped_entity_key(&entity.kind, &entity.id, Some(&entity.page_id)) {
            result
                .entry((entity.page_id.clone(), entity.layer_id.clone()))
                .or_default()
                .push(key);
        }
    }
    result
}

pub fn admit_scoped_write_effects(
    before: &ScopedDocumentState,
    after: &ScopedDocumentState,
    context: &ScopedWriteContextData,
    targets: &[ParsedScopedTarget],
    ownership: &BTreeMap<String, String>,
    mapped_full_controlled: Option<&[ParsedScopedTarget]>,
) -> Result<ScopedWriteEffectAdmission, ScopedWriteDeniedCode> {
    match mapped_full_controlled {
        Some(controlled) => {
            super::scoped_write_mapped_full::admit_mapped_full_write_effects(before, after, context, targets, ownership, controlled)
        }
        None => admit_scoped_only_write_effects(before, after, context, targets, ownership),
    }
}

pub(super) fn admit_scoped_only_write_effects(
    before: &ScopedDocumentState,
    after: &ScopedDocumentState,
    context: &ScopedWriteContextData,
    target_slice: &[ParsedScopedTarget],
    ownership: &BTreeMap<String, String>,
) -> Result<ScopedWriteEffectAdmission, ScopedWriteDeniedCode> {
    if !json_eq(&before.global_properties, &after.global_properties)
        || !str_vec_eq(&before.page_order, &after.page_order)
    {
        return Err(ScopedWriteDeniedCode::Scope);
    }
    let targets: BTreeMap<&str, &ParsedScopedTarget> =
        target_slice.iter().map(|t| (t.id.as_str(), t)).collect();
    let creation_key = |entry: &ScopedEntityDecl| -> Result<String, ScopedWriteDeniedCode> {
        let pid = targets.get(entry.target_id.as_str()).map(|t| t.page_id.as_str());
        scoped_entity_key(&entry.kind, &entry.id, pid)
    };
    let mut creations: BTreeMap<String, &ScopedEntityDecl> = BTreeMap::new();
    for entry in &context.creations {
        let key = creation_key(entry)?;
        if creations.insert(key, entry).is_some() {
            return Err(ScopedWriteDeniedCode::Context);
        }
    }
    let requested_creations = creations.clone();
    let mut restorations: BTreeMap<String, &ScopedEntityDecl> = BTreeMap::new();
    for entry in &context.restorations {
        let key = creation_key(entry)?;
        if restorations.insert(key, entry).is_some() {
            return Err(ScopedWriteDeniedCode::Context);
        }
    }
    let old_members = members_by_layer(before);
    let new_members = members_by_layer(after);
    let owner_for = |key: &str| -> Option<&str> {
        ownership.get(key).map(String::as_str).or_else(|| {
            if !before.entities.contains_key(key) {
                requested_creations.get(key).map(|e| e.target_id.as_str())
            } else {
                None
            }
        })
    };

    let mut created: Vec<ScopedEntityDecl> = Vec::new();
    let mut changed_entity_keys: Vec<String> = Vec::new();
    let mut touched: BTreeSet<String> = BTreeSet::new();

    for (page_id, props) in &before.page_properties {
        if opt_json_eq(Some(props), after.page_properties.get(page_id)) {
            continue;
        }
        let target = target_slice
            .iter()
            .find(|t| t.page_id == *page_id && t.frame_id.is_none() && t.layer_id.is_none())
            .ok_or(ScopedWriteDeniedCode::Scope)?;
        touched.insert(target.id.clone());
    }
    if before.page_properties.len() != after.page_properties.len() {
        return Err(ScopedWriteDeniedCode::Scope);
    }

    let all_keys: BTreeSet<&str> = before
        .entities
        .keys()
        .chain(after.entities.keys())
        .map(String::as_str)
        .collect();
    for key in all_keys {
        let prev = before.entities.get(key);
        let next = after.entities.get(key);
        if let (Some(p), Some(n)) = (prev, next) {
            if p.page_id == n.page_id
                && p.layer_id == n.layer_id
                && p.deleted == n.deleted
                && json_eq(&p.value, &n.value)
                && opt_json_eq(p.raw.as_ref(), n.raw.as_ref())
            {
                continue;
            }
        }
        changed_entity_keys.push(key.to_string());
        let mut target_id = ownership.get(key).map(String::as_str);
        if let Some(n) = next {
            if let Some(tid) = target_id {
                if prev.is_none() || (prev.is_some_and(|p| p.deleted) && !n.deleted) {
                    let restoration = restorations
                        .remove(key)
                        .ok_or(ScopedWriteDeniedCode::Context)?;
                    if restoration.target_id != tid || creations.contains_key(key) {
                        return Err(ScopedWriteDeniedCode::Context);
                    }
                } else if creations.contains_key(key) || restorations.contains_key(key) {
                    return Err(ScopedWriteDeniedCode::Context);
                }
            } else if prev.is_none() {
                let creation = creations
                    .remove(key)
                    .ok_or(ScopedWriteDeniedCode::Context)?;
                if matches!(n.kind.as_str(), "element" | "stroke") {
                    let collides = ownership.keys().any(|known| {
                        known != key
                            && known.find(':').is_some_and(|sep| {
                                let k = &known[..sep];
                                let rest = &known[sep + 1..];
                                matches!(k, "element" | "stroke") && rest == n.id
                            })
                    });
                    if collides {
                        return Err(ScopedWriteDeniedCode::Context);
                    }
                }
                target_id = Some(creation.target_id.as_str());
                created.push(creation.clone());
            } else if creations.contains_key(key) || restorations.contains_key(key) {
                return Err(ScopedWriteDeniedCode::Context);
            }
        } else if creations.contains_key(key) || restorations.contains_key(key) {
            return Err(ScopedWriteDeniedCode::Context);
        }

        let target = target_id
            .and_then(|tid| targets.get(tid).copied())
            .ok_or(ScopedWriteDeniedCode::Scope)?;
        if prev.is_some_and(|p| !matches_target(p, target, before))
            || next.is_some_and(|n| !matches_target(n, target, after))
        {
            return Err(ScopedWriteDeniedCode::Scope);
        }
        if prev.map(|p| p.id.as_str()) == target.frame_id.as_deref() && prev.is_some()
            || next.map(|n| n.id.as_str()) == target.frame_id.as_deref() && next.is_some()
        {
            return Err(ScopedWriteDeniedCode::Scope);
        }
        let kind = prev.or(next).map(|e| e.kind.as_str()).unwrap_or("");
        if kind == "group" {
            let gid = prev.or(next).map(|e| e.id.as_str()).unwrap_or("");
            let lk = (target.page_id.clone(), gid.to_string());
            let members: BTreeSet<&str> = old_members
                .get(&lk)
                .into_iter()
                .flatten()
                .chain(new_members.get(&lk).into_iter().flatten())
                .map(String::as_str)
                .collect();
            for mkey in members {
                if owner_for(mkey) != Some(target.id.as_str())
                    || before
                        .entities
                        .get(mkey)
                        .is_some_and(|m| !matches_target(m, target, before))
                    || after
                        .entities
                        .get(mkey)
                        .is_some_and(|m| !matches_target(m, target, after))
                {
                    return Err(ScopedWriteDeniedCode::Ambiguous);
                }
                changed_entity_keys.push(mkey.to_string());
            }
        }
        touched.insert(target.id.clone());
    }
    if !creations.is_empty() || !restorations.is_empty() {
        return Err(ScopedWriteDeniedCode::Context);
    }

    let order_keys: BTreeSet<&str> = before
        .entity_order
        .keys()
        .chain(after.entity_order.keys())
        .map(String::as_str)
        .collect();
    for okey in order_keys {
        let old_o = before.entity_order.get(okey).map(Vec::as_slice).unwrap_or(&[]);
        let new_o = after.entity_order.get(okey).map(Vec::as_slice).unwrap_or(&[]);
        let is_outside = |k: &str| owner_for(k).is_none_or(|tid| !targets.contains_key(tid));
        let old_out: Vec<&str> = old_o.iter().map(String::as_str).filter(|k| is_outside(k)).collect();
        let new_out: Vec<&str> = new_o.iter().map(String::as_str).filter(|k| is_outside(k)).collect();
        if old_out != new_out {
            return Err(ScopedWriteDeniedCode::Scope);
        }
        if old_o != new_o {
            let union_keys: BTreeSet<&str> =
                old_o.iter().chain(new_o.iter()).map(String::as_str).collect();
            for key in union_keys {
                if is_outside(key) {
                    continue;
                }
                let (entity, st) = if let Some(n) = after.entities.get(key) {
                    (n, after)
                } else if let Some(p) = before.entities.get(key) {
                    (p, before)
                } else {
                    return Err(ScopedWriteDeniedCode::Scope);
                };
                let target = owner_for(key)
                    .and_then(|tid| targets.get(tid).copied())
                    .ok_or(ScopedWriteDeniedCode::Scope)?;
                if !matches_target(entity, target, st) {
                    return Err(ScopedWriteDeniedCode::Scope);
                }
                touched.insert(target.id.clone());
            }
        }
    }

    for target in target_slice {
        let Some(fid) = target.frame_id.as_deref() else {
            continue;
        };
        let key = scoped_entity_key("element", fid, None)?;
        let (Some(old_f), Some(new_f)) = (before.entities.get(&key), after.entities.get(&key))
        else {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        };
        if old_f.deleted || new_f.deleted || !json_eq(&old_f.value, &new_f.value) {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
    }
    for (sid, refs) in &after.surface_references {
        let skey = scoped_entity_key("surface", sid, None)?;
        if let Some(tid) = owner_for(&skey) {
            if refs.iter().any(|r| owner_for(r) != Some(tid)) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
        }
    }

    let old_deps = render_dependencies(before);
    let new_deps = render_dependencies(after);
    let mut affected: BTreeSet<String> = changed_entity_keys.iter().cloned().collect();
    for key in old_deps.keys().chain(new_deps.keys()) {
        let l = old_deps.get(key).map(Vec::as_slice).unwrap_or(&[]);
        let r = new_deps.get(key).map(Vec::as_slice).unwrap_or(&[]);
        if l != r {
            affected.insert(key.clone());
        }
    }
    let mut consumers: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    for (k, deps) in old_deps.iter().chain(new_deps.iter()) {
        for dep in deps {
            consumers.entry(dep.as_str()).or_default().insert(k.as_str());
        }
    }
    let mut queue: VecDeque<String> = affected.iter().cloned().collect();
    while let Some(cur) = queue.pop_front() {
        if let Some(cs) = consumers.get(cur.as_str()) {
            for c in cs {
                if affected.insert((*c).to_string()) {
                    queue.push_back((*c).to_string());
                }
            }
        }
    }
    for key in &affected {
        if key.starts_with(RENDER_NODE_PREFIX) {
            continue;
        }
        let target = owner_for(key)
            .and_then(|tid| targets.get(tid).copied())
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if before
            .entities
            .get(key)
            .is_some_and(|p| !matches_target(p, target, before))
            || after
                .entities
                .get(key)
                .is_some_and(|n| !matches_target(n, target, after))
        {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        touched.insert(target.id.clone());
    }

    Ok(ScopedWriteEffectAdmission {
        created,
        target_ids: touched.into_iter().collect(),
        changed_entity_keys,
    })
}


#[cfg(test)]
#[path = "scoped_write_effects_tests.rs"]
mod tests;
