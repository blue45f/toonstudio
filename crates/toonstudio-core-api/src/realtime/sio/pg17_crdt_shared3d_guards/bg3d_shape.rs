#![forbid(unsafe_code)]
//! BG3D 6패스 번들 CRDT 형상·활성 헤드·삭제 대상 정합 검증 가드.
//!
//! TS 정본 `studio-crdt-bg3d-shape.ts`와 1:1 동등 계약을 구현한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::bg3d_image_edits::{
    has_valid_bg3d_image_reference_props, is_valid_bg3d_image_reference_candidate,
    parse_bundle_image_reference, Bg3dBundleImageRef, BG3D_MARKER_PROPS,
};
use super::ymap_view::{RootMapState, YDocMaps, YVal};
use super::{is_bounded_studio_crdt_id, Shared3dGuardError};
use crate::pg_rw::creator::bg3d_bundle_contract::{exact_keys, is_manifest_id};
use crate::pg_rw::creator::is_sha256_prefixed;
use crate::realtime::sio::pg17_crdt_guards::{
    STUDIO_BG3D_BUNDLE_REVISIONS_ROOT, STUDIO_DELETION_ACKS_ROOT, STUDIO_DELETION_OPS_ROOT,
};
use crate::realtime::yjs_protocol_v1::YjsItem;

pub const STUDIO_BG3D_BUNDLE_ACTIVE_ROOT: &str = "studio-bg3d-bundle-active-v1";
const REVISION_MAX_BYTES: usize = 1_024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Bg3dRevisionRef {
    pub(super) version: u8,
    pub(super) page_id: String,
    pub(super) bundle_id: String,
    pub(super) render_revision_id: String,
    pub(super) parent_revision_id: Option<String>,
    pub(super) manifest_hash: String,
}

#[derive(Debug, Clone)]
pub(super) struct Bg3dImageEntry {
    pub(super) page_id: String,
    pub(super) layer_id: String,
    pub(super) deleted: bool,
    pub(super) image_ref: Bg3dBundleImageRef,
}

pub(super) struct Bg3dBundleSnapshot {
    pub(super) revisions: BTreeMap<String, (String, Bg3dRevisionRef)>,
    pub(super) heads: BTreeMap<String, YVal>,
    pub(super) images: BTreeMap<String, Bg3dImageEntry>,
}

pub(super) fn is_any_bg3d_root_prefix(name: &str) -> bool {
    name.starts_with("studio-bg3d-bundle-")
}

pub(super) fn is_bg3d_marker_sub_key(sub: &str) -> bool {
    let prop = sub
        .strip_prefix("base:")
        .or_else(|| sub.strip_prefix("prop:"))
        .or_else(|| sub.strip_prefix("unset:"))
        .unwrap_or(sub);
    BG3D_MARKER_PROPS.contains(&prop)
}

fn parse_bg3d_revision(val: &YVal) -> Option<(String, Bg3dRevisionRef)> {
    let raw = val.as_str()?;
    if raw.len() > REVISION_MAX_BYTES {
        return None;
    }
    let parsed: Value = serde_json::from_str(raw).ok()?;
    let obj = parsed.as_object()?;
    if !exact_keys(
        obj,
        &[
            "bundleId",
            "manifestHash",
            "pageId",
            "parentRevisionId",
            "renderRevisionId",
            "version",
        ],
    ) {
        return None;
    }
    let version = match obj.get("version")? {
        Value::Number(n) if n.as_u64() == Some(1) || n.as_f64() == Some(1.0) => 1u8,
        Value::Number(n) if n.as_u64() == Some(2) || n.as_f64() == Some(2.0) => 2u8,
        _ => return None,
    };
    let manifest_hash = obj.get("manifestHash")?.as_str()?;
    let page_id = obj.get("pageId")?.as_str()?;
    let bundle_id = obj.get("bundleId")?.as_str()?;
    let render_revision_id = obj.get("renderRevisionId")?.as_str()?;
    let parent_revision_id = match obj.get("parentRevisionId")? {
        Value::Null => None,
        Value::String(s) if is_manifest_id(s) => Some(s.clone()),
        _ => return None,
    };
    if !is_sha256_prefixed(manifest_hash)
        || !is_manifest_id(page_id)
        || !is_manifest_id(bundle_id)
        || !is_manifest_id(render_revision_id)
    {
        return None;
    }
    Some((
        raw.to_owned(),
        Bg3dRevisionRef {
            version,
            page_id: page_id.to_owned(),
            bundle_id: bundle_id.to_owned(),
            render_revision_id: render_revision_id.to_owned(),
            parent_revision_id,
            manifest_hash: manifest_hash.to_owned(),
        },
    ))
}

fn read_scene_props(record: &BTreeMap<&str, &YjsItem>) -> BTreeMap<String, YVal> {
    let mut base: BTreeMap<String, YVal> = BTreeMap::new();
    let mut current: BTreeMap<String, YVal> = BTreeMap::new();
    for (&k, &item) in record {
        if let Some(p) = k.strip_prefix("base:") {
            base.insert(p.to_owned(), YVal::from_item_content(&item.content));
        } else if let Some(p) = k.strip_prefix("prop:") {
            current.insert(p.to_owned(), YVal::from_item_content(&item.content));
        }
    }
    let mut result = base;
    for (k, v) in current {
        result.insert(k, v);
    }
    for (&k, &item) in record {
        if let Some(p) = k.strip_prefix("unset:") {
            if YVal::from_item_content(&item.content).as_bool() == Some(true) {
                result.remove(p);
            }
        }
    }
    result
}

fn active_deletion_targets(maps: &YDocMaps<'_>) -> Option<BTreeSet<String>> {
    let ops = match maps.materialize_map_root(STUDIO_DELETION_OPS_ROOT) {
        RootMapState::WrongType => return None,
        RootMapState::Absent => None,
        RootMapState::Map(m) => Some(m),
    };
    let acks = match maps.materialize_map_root(STUDIO_DELETION_ACKS_ROOT) {
        RootMapState::WrongType => return None,
        RootMapState::Absent => None,
        RootMapState::Map(m) => Some(m),
    };
    let mut active = BTreeSet::new();
    if let Some(ops_map) = ops {
        for (&op_id, &op_item) in &ops_map {
            let op_val = YVal::from_item_content(&op_item.content);
            let Some(target) = op_val.as_str() else {
                continue;
            };
            let acked = acks.as_ref().and_then(|m| m.get(op_id)).is_some_and(|ack| {
                YVal::from_item_content(&ack.content).as_str() == Some(target)
            });
            if !acked {
                active.insert(target.to_owned());
            }
        }
    }
    Some(active)
}

fn revision_key(page_id: &str, bundle_id: &str, render_revision_id: &str) -> Option<String> {
    serde_json::to_string(&[page_id, bundle_id, render_revision_id]).ok()
}

fn head_key(page_id: &str, bundle_id: &str) -> Option<String> {
    serde_json::to_string(&[page_id, bundle_id]).ok()
}

pub(super) fn snapshot_bg3d_shape(
    maps: &YDocMaps<'_>,
) -> Result<Bg3dBundleSnapshot, Shared3dGuardError> {
    let mut revisions = BTreeMap::new();
    match maps.materialize_map_root(STUDIO_BG3D_BUNDLE_REVISIONS_ROOT) {
        RootMapState::WrongType => return Err(Shared3dGuardError::InvalidBg3dBundleShape),
        RootMapState::Absent => {}
        RootMapState::Map(rev_map) => {
            if maps.root_has_live_conflict_values(STUDIO_BG3D_BUNDLE_REVISIONS_ROOT, |c| {
                YVal::from_item_content(c).as_str().map(str::to_owned)
            }) {
                return Err(Shared3dGuardError::Bg3dHistoryMutation);
            }
            for (&key, &item) in &rev_map {
                let val = YVal::from_item_content(&item.content);
                let (raw, rev) =
                    parse_bg3d_revision(&val).ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
                if revision_key(&rev.page_id, &rev.bundle_id, &rev.render_revision_id).as_deref()
                    != Some(key)
                {
                    return Err(Shared3dGuardError::InvalidBg3dBundleShape);
                }
                revisions.insert(key.to_owned(), (raw, rev));
            }
        }
    }

    let mut heads = BTreeMap::new();
    match maps.materialize_map_root(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT) {
        RootMapState::WrongType => return Err(Shared3dGuardError::InvalidBg3dBundleShape),
        RootMapState::Absent => {}
        RootMapState::Map(active_map) => {
            for (&key, &item) in &active_map {
                heads.insert(key.to_owned(), YVal::from_item_content(&item.content));
            }
        }
    }

    let deleted_targets =
        active_deletion_targets(maps).ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
    let mut images = BTreeMap::new();

    for root_name in maps.root_names() {
        if !root_name.starts_with("scene-element:") {
            continue;
        }
        let RootMapState::Map(record) = maps.materialize_map_root(root_name) else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        let is_ref = record
            .get("type")
            .is_some_and(|it| YVal::from_item_content(&it.content).as_str() == Some("reference"));
        if !is_ref {
            continue;
        }
        let props = read_scene_props(&record);
        let id_val = record
            .get("id")
            .map(|it| YVal::from_item_content(&it.content));
        let Some(img_ref) = props
            .get("bg3dLtBundleReference")
            .and_then(parse_bundle_image_reference)
        else {
            let id_str = id_val.as_ref().and_then(YVal::as_str).unwrap_or("");
            if has_valid_bg3d_image_reference_props(id_str, &props) == Some(false) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
            continue;
        };
        let Some(id) = id_val
            .as_ref()
            .and_then(YVal::as_str)
            .filter(|s| is_bounded_studio_crdt_id(s))
        else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        let Some(page_id) = record
            .get("pageId")
            .map(|it| YVal::from_item_content(&it.content))
            .and_then(|v| v.as_str().map(str::to_owned))
            .filter(|s| is_bounded_studio_crdt_id(s))
        else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        let Some(layer_id) = record
            .get("layerId")
            .map(|it| YVal::from_item_content(&it.content))
            .and_then(|v| v.as_str().map(str::to_owned))
            .filter(|s| is_bounded_studio_crdt_id(s))
        else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        if has_valid_bg3d_image_reference_props(id, &props) != Some(true) {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        }
        // 패배한 `base:` / `prop:` BG3D 후보도 후속 `unset:` 시 드러날 수 있으므로 함께 검증한다.
        for (&k, &item) in &record {
            let Some(prop) = k.strip_prefix("base:").or_else(|| k.strip_prefix("prop:")) else {
                continue;
            };
            let val = YVal::from_item_content(&item.content);
            if is_valid_bg3d_image_reference_candidate(prop, &val) == Some(false) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
            if prop == "bg3dLtBundleReference" {
                let parsed = parse_bundle_image_reference(&val)
                    .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
                if parsed.element_id != id {
                    return Err(Shared3dGuardError::InvalidBg3dBundleShape);
                }
            }
        }

        let del_flag = record
            .get("deleted")
            .is_some_and(|it| YVal::from_item_content(&it.content).as_bool() == Some(true));
        let scene_target = serde_json::to_string(&["scene", id])
            .map_err(|_| Shared3dGuardError::InvalidBg3dBundleShape)?;
        let deleted = del_flag || deleted_targets.contains(&scene_target);
        images.insert(
            id.to_owned(),
            Bg3dImageEntry {
                page_id,
                layer_id,
                deleted,
                image_ref: img_ref,
            },
        );
    }

    Ok(Bg3dBundleSnapshot {
        revisions,
        heads,
        images,
    })
}

pub(super) fn validate_bg3d_bundle_roots(
    maps: &YDocMaps<'_>,
) -> Result<Bg3dBundleSnapshot, Shared3dGuardError> {
    for root_name in maps.root_names() {
        if is_any_bg3d_root_prefix(root_name)
            && root_name != STUDIO_BG3D_BUNDLE_REVISIONS_ROOT
            && root_name != STUDIO_BG3D_BUNDLE_ACTIVE_ROOT
        {
            return Err(Shared3dGuardError::UnknownBg3dRoot);
        }
    }
    let state = snapshot_bg3d_shape(maps)?;

    for (_, rev) in state.revisions.values() {
        if let Some(parent_id) = &rev.parent_revision_id {
            let parent_key = revision_key(&rev.page_id, &rev.bundle_id, parent_id)
                .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
            if !state.revisions.contains_key(&parent_key) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
        }
        let mut seen = BTreeSet::new();
        let mut current = Some(rev);
        while let Some(r) = current {
            if !seen.insert(r.render_revision_id.as_str()) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
            current = match &r.parent_revision_id {
                None => None,
                Some(pid) => {
                    let pkey = revision_key(&rev.page_id, &rev.bundle_id, pid)
                        .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
                    state.revisions.get(&pkey).map(|(_, pr)| pr)
                }
            };
        }
    }

    for (key, val) in &state.heads {
        let parsed_key: Value =
            serde_json::from_str(key).map_err(|_| Shared3dGuardError::InvalidBg3dBundleShape)?;
        let Some(arr) = parsed_key.as_array() else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        if arr.len() != 2 {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        }
        let (Some(p_id), Some(b_id)) = (arr[0].as_str(), arr[1].as_str()) else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        if !is_manifest_id(p_id)
            || !is_manifest_id(b_id)
            || head_key(p_id, b_id).as_deref() != Some(key.as_str())
        {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        }
        let Some(head_rev) = val.as_str() else {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        };
        if !head_rev.is_empty() {
            let rkey = revision_key(p_id, b_id, head_rev)
                .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
            if !state.revisions.contains_key(&rkey) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
        }
    }

    for image in state.images.values() {
        let rkey = revision_key(
            &image.page_id,
            &image.image_ref.bundle_id,
            &image.image_ref.render_revision_id,
        )
        .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
        if !state.revisions.contains_key(&rkey) {
            return Err(Shared3dGuardError::InvalidBg3dBundleShape);
        }
        if !image.deleted {
            let hkey = head_key(&image.page_id, &image.image_ref.bundle_id)
                .ok_or(Shared3dGuardError::InvalidBg3dBundleShape)?;
            let active = state.heads.get(&hkey).and_then(YVal::as_str);
            if active != Some(image.image_ref.render_revision_id.as_str()) {
                return Err(Shared3dGuardError::InvalidBg3dBundleShape);
            }
        }
    }

    Ok(state)
}

pub(super) fn check_bg3d_transition(
    before: &YDocMaps<'_>,
    merged: &YDocMaps<'_>,
) -> Result<(), Shared3dGuardError> {
    let prev = snapshot_bg3d_shape(before)?;
    let next = validate_bg3d_bundle_roots(merged)?;

    for (key, (old_raw, _)) in &prev.revisions {
        if next.revisions.get(key).map(|(r, _)| r) != Some(old_raw) {
            return Err(Shared3dGuardError::Bg3dHistoryMutation);
        }
    }
    for (id, old) in &prev.images {
        let Some(curr) = next.images.get(id) else {
            return Err(Shared3dGuardError::Bg3dHistoryMutation);
        };
        if curr.page_id != old.page_id
            || curr.layer_id != old.layer_id
            || curr.image_ref.bundle_id != old.image_ref.bundle_id
            || curr.image_ref.role != old.image_ref.role
        {
            return Err(Shared3dGuardError::Bg3dHistoryMutation);
        }
    }
    Ok(())
}
