#![forbid(unsafe_code)]
//! `studio-crdt-root-schema.ts` 순수 Rust 1:1 포트.
//!
//! - 허용된 최상위 Yjs 루트 화이트리스트(알 수 없는 루트 fail-closed 거절)
//! - 페이지·레이어 그룹·장면 요소·소재 참조·필터 마스크·PSD·획 상세 스키마 및 컬렉션/바이트 예산
//! - `studio_crdt_deletion_target_exists`: `studio-deletion-ops` 대상 엔티티 실존 검증
//! - `check_work_asset_identity_preservation`: 소재 참조 정체성·다운그레이드 차단 및 250건 상한

pub mod doc_model;
pub mod doc_values;
pub mod page_metadata;
pub mod page_rulers;
pub mod primitives;
pub mod procedural_lettering;
pub mod scene_reference;
pub mod scene_work_asset;
pub mod stroke_paint;
pub mod stroke_programs;
pub mod stroke_validator;
pub mod work_asset_filters;
pub mod work_asset_lighting;

#[cfg(test)]
pub(crate) mod test_builders;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_scenes;
#[cfg(test)]
mod tests_strokes;

use std::collections::{BTreeMap, BTreeSet};

use crate::realtime::sio::pg17_crdt_raster_schema::{
    parse_studio_crdt_deletion_target, StudioCrdtDeletionTarget,
};
use crate::realtime::sio::room_types::{is_valid_rfc_uuid, utf16_len};
use crate::realtime::yjs_protocol_v1::YjsUpdate;
use crate::routes::studio_raster_asset::crdt_refs::{
    RESERVED_CHECKPOINTS_ROOT, RESERVED_OPERATIONS_ROOT, RESERVED_SURFACES_ROOT,
    RESERVED_UNDO_ACKS_ROOT, RESERVED_UNDO_OPS_ROOT,
};

use doc_model::{MaterializedDoc, YMapData, YVal};
use page_metadata::{validate_page_root, validate_tracked_layer_group_roots};
use primitives::{
    canonical_reserved_root_id, has_only_map_keys, is_bounded_studio_crdt_id,
    is_bounded_studio_crdt_id_val, js_decode_uri_component, js_encode_uri_component,
    parse_utf16_composite_key, STUDIO_BG3D_BUNDLE_ACTIVE_ROOT, STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
    STUDIO_CRDT_ACTIVE_ORDER_ENTRY_MAX_COUNT, STUDIO_CRDT_COLLECTION_MAX_ENTRIES,
    STUDIO_CRDT_DELETION_ACKS_ROOT, STUDIO_CRDT_DELETION_OPS_ROOT,
    STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT, STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
    STUDIO_CRDT_PAGE_INDEX_ROOT, STUDIO_CRDT_PAGE_ORDER_ROOT, STUDIO_CRDT_PAGE_ROOT_PREFIX,
    STUDIO_CRDT_SCENE_INDEX_ROOT, STUDIO_CRDT_SCENE_ROOT_PREFIX,
    STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT, STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX,
    STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT,
    STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
};
use scene_work_asset::{
    has_valid_studio_filter_mask_surface_references, snapshot_studio_work_asset_references,
    validate_scene_element_root,
};
use stroke_validator::validate_strokes_and_order_roots;
use work_asset_filters::STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RootSchemaError {
    MalformedDocument,
    WorkAssetIdentityMutated,
    WorkAssetReferenceDowngraded,
    WorkAssetLimitExceeded,
}

/// `studio-crdt-root-schema.ts`가 인식하는 합법 최상위 Yjs 루트 이름 화이트리스트.
/// 여기에 없는 루트는 모두 fail-closed로 거절한다.
pub fn is_allowed_studio_crdt_root(root_name: &str) -> bool {
    matches!(
        root_name,
        "strokes"
            | "stroke-order"
            | STUDIO_CRDT_SCENE_INDEX_ROOT
            | STUDIO_CRDT_PAGE_INDEX_ROOT
            | STUDIO_CRDT_PAGE_ORDER_ROOT
            | STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT
            | STUDIO_CRDT_DELETION_OPS_ROOT
            | STUDIO_CRDT_DELETION_ACKS_ROOT
            | RESERVED_SURFACES_ROOT
            | RESERVED_OPERATIONS_ROOT
            | RESERVED_UNDO_OPS_ROOT
            | RESERVED_UNDO_ACKS_ROOT
            | RESERVED_CHECKPOINTS_ROOT
            | STUDIO_BG3D_BUNDLE_REVISIONS_ROOT
            | STUDIO_BG3D_BUNDLE_ACTIVE_ROOT
            | STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT
            | STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT
    ) || root_name.starts_with(STUDIO_CRDT_SCENE_ROOT_PREFIX)
        || root_name.starts_with(STUDIO_CRDT_PAGE_ROOT_PREFIX)
        || root_name.starts_with(STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX)
        || root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX)
        || root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX)
}

fn is_shared_3d_safe_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 128
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'~' | b'-'))
        && !matches!(
            s.to_ascii_lowercase().as_str(),
            "__proto__" | "constructor" | "prototype"
        )
}

fn has_valid_shared_3d_dynamic_root_name(root_name: &str, prefix: &str) -> bool {
    let Some(encoded) = root_name.strip_prefix(prefix) else {
        return false;
    };
    if encoded.is_empty() {
        return false;
    }
    let Some(key) = js_decode_uri_component(encoded) else {
        return false;
    };
    if js_encode_uri_component(&key) != encoded {
        return false;
    }
    parse_utf16_composite_key(&key)
        .is_some_and(|(page_id, id)| is_bounded_studio_crdt_id(&page_id) && is_shared_3d_safe_id(&id))
}

fn validate_top_level_whitelist_and_reserved_shapes(doc: &MaterializedDoc) -> bool {
    let mut shared_3d_stage_count = 0usize;
    let mut shared_3d_receipt_count = 0usize;
    for root_name in doc.root_names() {
        if !is_allowed_studio_crdt_root(root_name) {
            return false;
        }
        if matches!(
            root_name,
            STUDIO_BG3D_BUNDLE_REVISIONS_ROOT
                | STUDIO_BG3D_BUNDLE_ACTIVE_ROOT
                | STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT
                | STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT
                | RESERVED_SURFACES_ROOT
                | RESERVED_OPERATIONS_ROOT
                | RESERVED_UNDO_OPS_ROOT
                | RESERVED_UNDO_ACKS_ROOT
                | RESERVED_CHECKPOINTS_ROOT
        ) {
            let Some(Some(map)) = doc.get_map_root(root_name) else {
                return false;
            };
            if map.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
                return false;
            }
        } else if root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX) {
            shared_3d_stage_count += 1;
            if shared_3d_stage_count > STUDIO_CRDT_COLLECTION_MAX_ENTRIES
                || !has_valid_shared_3d_dynamic_root_name(
                    root_name,
                    STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX,
                )
                || !matches!(doc.get_map_root(root_name), Some(Some(_)))
            {
                return false;
            }
        } else if root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX)
        {
            shared_3d_receipt_count += 1;
            if shared_3d_receipt_count > STUDIO_CRDT_COLLECTION_MAX_ENTRIES
                || !has_valid_shared_3d_dynamic_root_name(
                    root_name,
                    STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
                )
                || !matches!(doc.get_map_root(root_name), Some(Some(_)))
            {
                return false;
            }
        }
    }
    true
}

/// `studioCrdtDeletionTargetExists` 1:1 Rust 포트.
pub(crate) fn studio_crdt_deletion_target_exists(
    doc: &MaterializedDoc,
    target: &StudioCrdtDeletionTarget,
) -> bool {
    match target {
        StudioCrdtDeletionTarget::Stroke(id) => doc
            .get_map_root("strokes")
            .flatten()
            .and_then(|strokes| strokes.get(id))
            .and_then(YVal::as_ymap)
            .and_then(|mid| doc.get_nested_map(mid))
            .is_some(),
        StudioCrdtDeletionTarget::Scene(id) => {
            let indexed = doc
                .get_map_root(STUDIO_CRDT_SCENE_INDEX_ROOT)
                .flatten()
                .and_then(|idx| idx.get(id))
                .and_then(YVal::as_bool)
                == Some(true);
            let root_name = format!("{}{}", STUDIO_CRDT_SCENE_ROOT_PREFIX, js_encode_uri_component(id));
            indexed && doc.get_map_root(&root_name).flatten().is_some()
        }
        StudioCrdtDeletionTarget::Page(id) => {
            let indexed = doc
                .get_map_root(STUDIO_CRDT_PAGE_INDEX_ROOT)
                .flatten()
                .and_then(|idx| idx.get(id))
                .and_then(YVal::as_bool)
                == Some(true);
            let root_name = format!("{}{}", STUDIO_CRDT_PAGE_ROOT_PREFIX, js_encode_uri_component(id));
            indexed && doc.get_map_root(&root_name).flatten().is_some()
        }
        StudioCrdtDeletionTarget::Group { page_id, id } => {
            let key = format!("{}:{}{}:{}", utf16_len(page_id), page_id, utf16_len(id), id);
            let indexed = doc
                .get_map_root(STUDIO_CRDT_LAYER_GROUP_INDEX_ROOT)
                .flatten()
                .and_then(|idx| idx.get(&key))
                .and_then(YVal::as_bool)
                == Some(true);
            let root_name = format!(
                "{}{}",
                STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
                js_encode_uri_component(&key)
            );
            indexed && doc.get_map_root(&root_name).flatten().is_some()
        }
    }
}

#[cfg(test)]
pub(crate) fn studio_crdt_deletion_target_exists_in_update(
    update: &YjsUpdate,
    target: &StudioCrdtDeletionTarget,
) -> bool {
    let Ok(doc) = MaterializedDoc::from_update(update) else {
        return false;
    };
    studio_crdt_deletion_target_exists(&doc, target)
}

fn validate_deletion_roots(doc: &MaterializedDoc) -> bool {
    let ops = match doc.get_map_root(STUDIO_CRDT_DELETION_OPS_ROOT) {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    let acks = match doc.get_map_root(STUDIO_CRDT_DELETION_ACKS_ROOT) {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    if ops.is_some_and(|m| m.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES)
        || acks.is_some_and(|m| m.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES)
    {
        return false;
    }
    if let Some(ops_map) = ops {
        for (op_id, encoded_val) in ops_map.iter() {
            let Some(encoded) = encoded_val.as_str() else {
                return false;
            };
            let Some(target) = parse_studio_crdt_deletion_target(encoded) else {
                return false;
            };
            if !is_valid_rfc_uuid(op_id) || !studio_crdt_deletion_target_exists(doc, &target) {
                return false;
            }
        }
    }
    if let Some(acks_map) = acks {
        for (op_id, encoded_val) in acks_map.iter() {
            let Some(encoded) = encoded_val.as_str() else {
                return false;
            };
            if !is_valid_rfc_uuid(op_id)
                || parse_studio_crdt_deletion_target(encoded).is_none()
                || ops
                    .and_then(|m| m.get(op_id))
                    .and_then(YVal::as_str)
                    != Some(encoded)
            {
                return false;
            }
        }
    }
    true
}

fn validate_tracked_dynamic_roots(
    doc: &MaterializedDoc,
    index_root_name: &str,
    dynamic_prefix: &str,
    validate_record: fn(&str, &YMapData) -> bool,
) -> bool {
    let mut tracked_ids = BTreeSet::new();
    if let Some(root_opt) = doc.get_map_root(index_root_name) {
        let Some(root) = root_opt else {
            return false;
        };
        if root.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
            return false;
        }
        for (id, active) in root.iter() {
            if !is_bounded_studio_crdt_id(id) || active.as_bool() != Some(true) {
                return false;
            }
            let root_name = format!("{dynamic_prefix}{}", js_encode_uri_component(id));
            let Some(Some(record)) = doc.get_map_root(&root_name) else {
                return false;
            };
            if !validate_record(id, record) {
                return false;
            }
            tracked_ids.insert(id.to_owned());
        }
    }
    let mut dynamic_count = 0usize;
    for root_name in doc.root_names() {
        if !root_name.starts_with(dynamic_prefix) {
            continue;
        }
        dynamic_count += 1;
        if dynamic_count > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
            return false;
        }
        let Some(id) = canonical_reserved_root_id(root_name, dynamic_prefix) else {
            return false;
        };
        if !tracked_ids.contains(&id) {
            return false;
        }
        let Some(Some(record)) = doc.get_map_root(root_name) else {
            return false;
        };
        if !validate_record(&id, record) {
            return false;
        }
    }
    true
}

fn validate_page_order_root(doc: &MaterializedDoc) -> bool {
    let Some(order_opt) = doc.get_array_root(STUDIO_CRDT_PAGE_ORDER_ROOT) else {
        return true;
    };
    let Some(order_root) = order_opt else {
        return false;
    };
    if order_root.len() > STUDIO_CRDT_COLLECTION_MAX_ENTRIES {
        return false;
    }
    let page_index_root = match doc.get_map_root(STUDIO_CRDT_PAGE_INDEX_ROOT) {
        None => None,
        Some(None) => return false,
        Some(Some(m)) => Some(m),
    };
    let mut active_counts: BTreeMap<String, usize> = BTreeMap::new();
    for entry_val in order_root.items() {
        let Some(entry) = entry_val.as_ymap().and_then(|mid| doc.get_nested_map(mid)) else {
            return false;
        };
        let Some(page_id) = entry.get("pageId").and_then(is_bounded_studio_crdt_id_val) else {
            return false;
        };
        let Some(active) = entry.get("active").and_then(YVal::as_bool) else {
            return false;
        };
        if !has_only_map_keys(entry, &["pageId", "active"]) {
            return false;
        }
        if page_index_root
            .and_then(|idx| idx.get(page_id))
            .and_then(YVal::as_bool)
            != Some(true)
        {
            return false;
        }
        let root_name = format!(
            "{}{}",
            STUDIO_CRDT_PAGE_ROOT_PREFIX,
            js_encode_uri_component(page_id)
        );
        let Some(page_record) = doc.get_map_root(&root_name).flatten() else {
            return false;
        };
        if page_record.get("id").and_then(YVal::as_str) != Some(page_id) {
            return false;
        }
        if active {
            let count = active_counts.entry(page_id.to_owned()).or_insert(0);
            *count += 1;
            if *count > STUDIO_CRDT_ACTIVE_ORDER_ENTRY_MAX_COUNT {
                return false;
            }
        }
    }
    true
}

/// `hasValidStudioCrdtRootSchema` 1:1 Rust 포트(+ 최상위 루트 화이트리스트 fail-closed 강제).
pub fn has_valid_studio_crdt_root_schema(update: &YjsUpdate) -> bool {
    let Ok(doc) = MaterializedDoc::from_update(update) else {
        return false;
    };
    validate_materialized_root_schema(&doc)
}

pub fn validate_materialized_root_schema(doc: &MaterializedDoc) -> bool {
    validate_top_level_whitelist_and_reserved_shapes(doc)
        && validate_strokes_and_order_roots(doc)
        && validate_tracked_dynamic_roots(
            doc,
            STUDIO_CRDT_SCENE_INDEX_ROOT,
            STUDIO_CRDT_SCENE_ROOT_PREFIX,
            validate_scene_element_root,
        )
        && validate_tracked_dynamic_roots(
            doc,
            STUDIO_CRDT_PAGE_INDEX_ROOT,
            STUDIO_CRDT_PAGE_ROOT_PREFIX,
            validate_page_root,
        )
        && validate_tracked_layer_group_roots(doc)
        && validate_page_order_root(doc)
        && validate_deletion_roots(doc)
        && has_valid_studio_filter_mask_surface_references(doc)
}

/// `before -> after` 전이에서 `snapshotStudioWorkAssetReferences` 정체성 보존·다운그레이드 금지·
/// 활성 참조 상한(250건)을 강제한다.
pub fn check_work_asset_identity_preservation(
    before: &YjsUpdate,
    after: &YjsUpdate,
) -> Result<(), RootSchemaError> {
    let before_doc =
        MaterializedDoc::from_update(before).map_err(|_| RootSchemaError::MalformedDocument)?;
    let after_doc =
        MaterializedDoc::from_update(after).map_err(|_| RootSchemaError::MalformedDocument)?;
    let before_snap = snapshot_studio_work_asset_references(&before_doc);
    let after_snap = snapshot_studio_work_asset_references(&after_doc);

    for (id, element_type) in &before_snap.identities {
        if after_snap.identities.get(id) != Some(element_type) {
            return Err(RootSchemaError::WorkAssetIdentityMutated);
        }
    }
    for key in before_snap.admitted_references.keys() {
        if !after_snap.admitted_references.contains_key(key) {
            return Err(RootSchemaError::WorkAssetReferenceDowngraded);
        }
    }
    if after_snap.active_count > STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(RootSchemaError::WorkAssetLimitExceeded);
    }
    Ok(())
}
