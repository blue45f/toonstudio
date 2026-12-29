#![forbid(unsafe_code)]
//! `rolePipeline` 활성 전체 편집(`mappedFull`)의 효과 admission 규칙.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use super::scoped_write_effects::{
    admit_scoped_only_write_effects, json_eq, opt_json_eq, ScopedEntityDecl,
    ScopedWriteContextData, ScopedWriteEffectAdmission,
};
use super::scoped_write_geometry::{
    scoped_entity_key, studio_scoped_entity_touches_target, ParsedScopedTarget,
    ScopedDocumentState, ScopedWriteDeniedCode,
};

const METADATA_ONLY_KEYS: [&str; 14] = [
    "title",
    "description",
    "tagsText",
    "currentPageId",
    "savedAt",
    "writerRoom",
    "characterBible",
    "aiProvenance",
    "aiImageReferences",
    "comments",
    "releaseSchedule",
    "publicationAnalytics",
    "referenceBoard",
    "publishPack",
];

fn render_globals(value: &Value) -> Value {
    let Some(obj) = value.as_object() else {
        return value.clone();
    };
    let mut out = Map::new();
    for (k, v) in obj {
        if METADATA_ONLY_KEYS.contains(&k.as_str()) {
            continue;
        }
        if k == "authoring" {
            out.insert(k.clone(), render_globals(v));
        } else {
            out.insert(k.clone(), v.clone());
        }
    }
    Value::Object(out)
}

pub(super) fn admit_mapped_full_write_effects(
    before: &ScopedDocumentState,
    after: &ScopedDocumentState,
    context: &ScopedWriteContextData,
    targets: &[ParsedScopedTarget],
    input_ownership: &BTreeMap<String, String>,
    controlled: &[ParsedScopedTarget],
) -> Result<ScopedWriteEffectAdmission, ScopedWriteDeniedCode> {
    if controlled.is_empty() {
        return Ok(ScopedWriteEffectAdmission {
            created: Vec::new(),
            target_ids: Vec::new(),
            changed_entity_keys: Vec::new(),
        });
    }
    let controlled_ids: BTreeSet<&str> = controlled.iter().map(|t| t.id.as_str()).collect();
    let allowed_ids: BTreeSet<&str> = targets.iter().map(|t| t.id.as_str()).collect();
    let restricted: Vec<&ParsedScopedTarget> = controlled
        .iter()
        .filter(|t| !allowed_ids.contains(t.id.as_str()))
        .collect();

    if !restricted.is_empty()
        && !json_eq(
            &render_globals(&before.global_properties),
            &render_globals(&after.global_properties),
        )
    {
        return Err(ScopedWriteDeniedCode::Scope);
    }
    let restricted_pages: BTreeSet<&str> =
        restricted.iter().map(|t| t.page_id.as_str()).collect();
    let before_rp: Vec<&str> = before
        .page_order
        .iter()
        .map(String::as_str)
        .filter(|id| restricted_pages.contains(id))
        .collect();
    let after_rp: Vec<&str> = after
        .page_order
        .iter()
        .map(String::as_str)
        .filter(|id| restricted_pages.contains(id))
        .collect();
    if before_rp != after_rp {
        return Err(ScopedWriteDeniedCode::Scope);
    }
    for page_id in &restricted_pages {
        if !opt_json_eq(
            before.page_properties.get(*page_id),
            after.page_properties.get(*page_id),
        ) {
            return Err(ScopedWriteDeniedCode::Scope);
        }
    }

    for target in controlled {
        if let Some(lid) = target.layer_id.as_deref() {
            let key = scoped_entity_key("group", lid, Some(&target.page_id))?;
            let (Some(prev), Some(next)) = (before.entities.get(&key), after.entities.get(&key))
            else {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            };
            if next.deleted || prev.page_id != next.page_id || next.id != lid {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
        }
        if let Some(fid) = target.frame_id.as_deref() {
            let key = scoped_entity_key("element", fid, None)?;
            let (Some(prev), Some(next)) = (before.entities.get(&key), after.entities.get(&key))
            else {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            };
            if next.deleted || prev.page_id != next.page_id || !json_eq(&prev.value, &next.value) {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
        }
    }

    let declared_keys: BTreeSet<String> = context
        .creations
        .iter()
        .chain(context.restorations.iter())
        .filter_map(|entry| {
            let page = controlled
                .iter()
                .find(|t| t.id == entry.target_id)
                .map(|t| t.page_id.as_str());
            scoped_entity_key(&entry.kind, &entry.id, page).ok()
        })
        .collect();

    let mapped_owner = |key: &str| -> Result<Option<String>, ScopedWriteDeniedCode> {
        if let Some(reg) = input_ownership.get(key) {
            if controlled_ids.contains(reg.as_str()) {
                return Ok(Some(reg.clone()));
            }
        }
        for entry in context.creations.iter().chain(context.restorations.iter()) {
            if let Some(target) = controlled.iter().find(|t| t.id == entry.target_id) {
                if scoped_entity_key(&entry.kind, &entry.id, Some(&target.page_id))? == key {
                    return Ok(Some(target.id.clone()));
                }
            }
        }
        let prev = before.entities.get(key);
        let next = after.entities.get(key);
        let mut matched: Vec<&str> = Vec::new();
        for target in controlled {
            let listed = target.entities.iter().any(|(k, id)| {
                scoped_entity_key(k, id, Some(&target.page_id)).ok().as_deref() == Some(key)
            });
            let touches_prev = prev.is_some_and(|e| studio_scoped_entity_touches_target(e, target, before));
            let touches_next = next.is_some_and(|e| studio_scoped_entity_touches_target(e, target, after));
            let fallback_touch = [prev, next].into_iter().flatten().any(|entity| {
                if entity.page_id != target.page_id {
                    return false;
                }
                if target.layer_id.is_none() && target.frame_id.is_none() {
                    return true;
                }
                if let Some(lid) = target.layer_id.as_deref() {
                    if entity.layer_id == lid || (entity.kind == "group" && entity.id == lid) {
                        return true;
                    }
                }
                if let Some(fid) = target.frame_id.as_deref() {
                    if entity.value.get("frameClipId").and_then(Value::as_str) == Some(fid)
                        && target.layer_id.as_deref().is_none_or(|lid| entity.layer_id == lid)
                    {
                        return true;
                    }
                }
                false
            });
            if listed || touches_prev || touches_next || fallback_touch {
                matched.push(target.id.as_str());
            }
        }
        if matched.len() > 1 {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        Ok(matched.first().map(|s| (*s).to_string()))
    };

    let mut unregistered_id = "unregistered-mapped-entity".to_string();
    while controlled_ids.contains(unregistered_id.as_str())
        || allowed_ids.contains(unregistered_id.as_str())
    {
        unregistered_id.insert(0, '_');
    }

    let mut ownership: BTreeMap<String, String> = BTreeMap::new();
    let mut synthetic_targets: BTreeMap<String, ParsedScopedTarget> = BTreeMap::new();
    let mut expanded_ctx = context.clone();
    let mut owner_for: BTreeMap<String, String> = BTreeMap::new();

    let all_keys: BTreeSet<&str> = before
        .entities
        .keys()
        .chain(after.entities.keys())
        .map(String::as_str)
        .collect();
    for key in all_keys {
        let prev = before.entities.get(key);
        let next = after.entities.get(key);
        let entity = prev.or(next).ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if let Some(mapped) = mapped_owner(key)? {
            owner_for.insert(key.to_string(), mapped.clone());
            if prev.is_some() && input_ownership.get(key).map(String::as_str) != Some(mapped.as_str())
            {
                ownership.insert(key.to_string(), unregistered_id.clone());
            } else if prev.is_some() || input_ownership.contains_key(key) {
                ownership.insert(key.to_string(), mapped);
            }
            continue;
        }
        let target_id = if let Some(existing) = synthetic_targets.get(&entity.page_id) {
            existing.id.clone()
        } else {
            let mut id = format!("unmapped:{}", synthetic_targets.len());
            while controlled_ids.contains(id.as_str()) || allowed_ids.contains(id.as_str()) {
                id.insert(0, '_');
            }
            synthetic_targets.insert(
                entity.page_id.clone(),
                ParsedScopedTarget {
                    id: id.clone(),
                    page_id: entity.page_id.clone(),
                    frame_id: None,
                    layer_id: None,
                    entities: Vec::new(),
                },
            );
            id
        };
        owner_for.insert(key.to_string(), target_id.clone());
        if prev.is_some() {
            ownership.insert(key.to_string(), target_id.clone());
        }
        if declared_keys.contains(key) {
            return Err(ScopedWriteDeniedCode::Context);
        }
        if prev.is_none() {
            if let Some(n) = next {
                expanded_ctx.creations.push(ScopedEntityDecl {
                    kind: n.kind.clone(),
                    id: n.id.clone(),
                    target_id,
                });
            }
        } else if let (Some(p), Some(n)) = (prev, next) {
            if p.deleted && !n.deleted {
                expanded_ctx.restorations.push(ScopedEntityDecl {
                    kind: n.kind.clone(),
                    id: n.id.clone(),
                    target_id,
                });
            }
        }
    }

    let all_surfaces: BTreeSet<&str> = before
        .surface_references
        .keys()
        .chain(after.surface_references.keys())
        .map(String::as_str)
        .collect();
    for sid in all_surfaces {
        let key = scoped_entity_key("surface", sid, None)?;
        let has_controlled_ref = before
            .surface_references
            .get(sid)
            .into_iter()
            .flatten()
            .chain(after.surface_references.get(sid).into_iter().flatten())
            .any(|r| {
                owner_for
                    .get(r)
                    .is_some_and(|o| controlled_ids.contains(o.as_str()))
            });
        let surface_owned_by_controlled = input_ownership
            .get(&key)
            .is_some_and(|o| controlled_ids.contains(o.as_str()));
        if has_controlled_ref && !surface_owned_by_controlled {
            let prev = before.entities.get(&key);
            let next = after.entities.get(&key);
            let same_entity = match (prev, next) {
                (None, None) => true,
                (Some(p), Some(n)) => {
                    p.kind == n.kind
                        && p.id == n.id
                        && p.page_id == n.page_id
                        && p.layer_id == n.layer_id
                        && p.deleted == n.deleted
                        && json_eq(&p.value, &n.value)
                        && opt_json_eq(p.raw.as_ref(), n.raw.as_ref())
                }
                _ => false,
            };
            let same_refs = before.surface_references.get(sid) == after.surface_references.get(sid);
            if !same_entity || !same_refs {
                return Err(ScopedWriteDeniedCode::Ambiguous);
            }
        }
    }

    let mut combined_targets = targets.to_vec();
    combined_targets.extend(synthetic_targets.into_values());
    let mut after_scoped = after.clone();
    after_scoped.global_properties = before.global_properties.clone();
    after_scoped.page_properties = before.page_properties.clone();
    after_scoped.page_order = before.page_order.clone();
    after_scoped.surface_references = after
        .surface_references
        .iter()
        .filter(|(sid, _)| {
            scoped_entity_key("surface", sid, None)
                .ok()
                .and_then(|k| ownership.get(&k))
                .is_some_and(|o| controlled_ids.contains(o.as_str()))
        })
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();

    let admitted = admit_scoped_only_write_effects(
        before,
        &after_scoped,
        &expanded_ctx,
        &combined_targets,
        &ownership,
    )?;
    Ok(ScopedWriteEffectAdmission {
        created: admitted
            .created
            .into_iter()
            .filter(|e| controlled_ids.contains(e.target_id.as_str()))
            .collect(),
        target_ids: admitted
            .target_ids
            .into_iter()
            .filter(|id| controlled_ids.contains(id.as_str()))
            .collect(),
        changed_entity_keys: admitted.changed_entity_keys,
    })
}

