#![forbid(unsafe_code)]
//! `StudioCrdtService` 순수 Rust 래스터 루트 단조성·충돌 감지 및 actor/Lamport admission 가드.
//!
//! ## 이 슬라이스가 구현하는 범위 (`current`)
//! - 5개 예약 래스터 루트(`studio-raster-surfaces`, `studio-raster-operations`,
//!   `studio-raster-undo-operations`, `studio-raster-undo-acks`, `studio-raster-checkpoints`)의
//!   단조 증가(`preservesStudioCrdtRasterRoots`) 및 후보 충돌 감지(`conflictsWithStudioCrdtRasterRootSnapshot`).
//! - [`super::pg17_crdt_raster_schema`]를 통한 정규 JSON/스키마 검증 및 `parseStudioCrdtDeletionTarget` 재수출.
//! - 신규 래스터 이벤트(`operation`, `undo-operation`, `undo-acknowledgement`)의
//!   `actorId == actor_user_id`(`Forbidden`) 및 Lamport clock 증가 상한(`durableMax + N`, `InvalidPayload`) 검증.
//!
//! ## 후속 슬라이스 (`target`)
//! - `studio-raster-checkpoints`의 `createStudioRasterCompactionCheckpoint` 봉인 집합 및
//!   `assertStudioCrdtRasterAppendedEventsAfterCheckpointHorizon` 검증.
//! - 전체 `hasValidStudioCrdtRootSchema` 및 `studioCrdtDeletionTargetExists`.

use std::collections::{BTreeMap, BTreeSet};

use super::pg17_crdt_guards::{
    delta_delete_and_gc_ranges, extract_single_non_empty_string, ranges_overlap_any_item, DocIndex,
    RootChain,
};
use super::pg17_crdt_raster_schema::{parse_raster_document, EventKey};
pub(crate) use super::pg17_crdt_raster_schema::{
    parse_studio_crdt_deletion_target, RasterGuardError,
};
use crate::realtime::yjs_protocol_v1::{ItemParent, YjsStruct, YjsUpdate};
use crate::routes::studio_raster_asset::crdt_refs::{
    is_reserved_raster_root, RESERVED_OPERATIONS_ROOT, RESERVED_UNDO_ACKS_ROOT,
    RESERVED_UNDO_OPS_ROOT,
};

pub(crate) fn update_mentions_raster_root(update: &YjsUpdate) -> bool {
    update.clients.iter().any(|block| {
        block.structs.iter().any(|st| {
            matches!(
                st,
                YjsStruct::Item(item)
                    if matches!(item.parent.as_ref(), Some(ItemParent::YKey(k)) if is_reserved_raster_root(k))
            )
        })
    })
}

struct RasterRootSnapshot<'a> {
    entries: BTreeMap<(&'a str, &'a str), String>,
    item_spans: BTreeMap<(u64, u64), u64>,
}

pub(crate) struct RasterTransition {
    before_event_ids: BTreeSet<String>,
    events: Vec<EventKey>,
}

fn collect_raster_root_entries<'a>(
    index: &DocIndex<'a>,
) -> Result<RasterRootSnapshot<'a>, RasterGuardError> {
    let mut entries: BTreeMap<(&'a str, &'a str), String> = BTreeMap::new();
    let mut item_spans: BTreeMap<(u64, u64), u64> = BTreeMap::new();
    for item in index.items_iter() {
        let (root, key) = match index.resolve_root_chain(item) {
            RootChain::Root { root, key } if is_reserved_raster_root(root) => (root, key),
            RootChain::NestedInRoot { root, .. } | RootChain::Deeper { root }
                if is_reserved_raster_root(root) =>
            {
                return Err(RasterGuardError::Mutation);
            }
            _ => continue,
        };
        let Some(key) = key.filter(|k| !k.is_empty()) else {
            return Err(RasterGuardError::Mutation);
        };
        if index.is_item_deleted(item) {
            return Err(RasterGuardError::Mutation);
        }
        let Some(val) = extract_single_non_empty_string(&item.content) else {
            return Err(RasterGuardError::Mutation);
        };
        if let Some(existing) = entries.get(&(root, key)) {
            if existing != &val {
                return Err(RasterGuardError::Mutation);
            }
        } else {
            entries.insert((root, key), val);
        }
        item_spans.insert((item.id.client, item.id.clock), item.len());
    }
    Ok(RasterRootSnapshot {
        entries,
        item_spans,
    })
}

/// 초기 스냅샷 또는 단독 상태의 래스터 루트 구조·스키마 무결성을 검증한다.
pub(crate) fn validate_raster_root_state(state: &YjsUpdate) -> Result<(), RasterGuardError> {
    let index = DocIndex::build(state);
    let snap = collect_raster_root_entries(&index)?;
    let _ = parse_raster_document(&snap.entries)?;
    Ok(())
}

/// `before` → `delta` → `merged` 전이에서 5개 예약 래스터 루트의 충돌·삭제·덮어쓰기 차단 및
/// 스키마 무결성을 강제하고, 단일 파싱 결과([`RasterTransition`])를 반환한다.
pub(crate) fn check_raster_root_monotonicity(
    before: &YjsUpdate,
    delta: &YjsUpdate,
    merged: &YjsUpdate,
) -> Result<RasterTransition, RasterGuardError> {
    let before_idx = DocIndex::build(before);
    let candidate_idx = DocIndex::build(delta);
    let merged_idx = DocIndex::build(merged);
    let before_snap = collect_raster_root_entries(&before_idx)?;
    let merged_snap = collect_raster_root_entries(&merged_idx)?;

    let kill_ranges = delta_delete_and_gc_ranges(delta);
    if ranges_overlap_any_item(&kill_ranges, &before_snap.item_spans)
        || ranges_overlap_any_item(&kill_ranges, &merged_snap.item_spans)
    {
        return Err(RasterGuardError::Mutation);
    }
    for ((root, key), prev_val) in &before_snap.entries {
        if merged_snap.entries.get(&(*root, *key)) != Some(prev_val) {
            return Err(RasterGuardError::Mutation);
        }
    }

    for item in candidate_idx.items_iter() {
        if let Some(existing) = before_idx.find_exact_item(item.id) {
            if existing == item {
                continue;
            }
            if before_snap
                .item_spans
                .contains_key(&(item.id.client, item.id.clock))
            {
                return Err(RasterGuardError::Mutation);
            }
        }
        // conflictsWithStudioCrdtRasterRootSnapshot: 병합에서 패배하는 후보 항목도 즉시 충돌을 감지한다.
        if let RootChain::Root {
            root,
            key: Some(key),
        } = candidate_idx.resolve_root_chain(item)
        {
            if is_reserved_raster_root(root) {
                let Some(val) = extract_single_non_empty_string(&item.content) else {
                    return Err(RasterGuardError::Mutation);
                };
                if let Some(prev_val) = before_snap.entries.get(&(root, key)) {
                    if prev_val != &val {
                        return Err(RasterGuardError::Mutation);
                    }
                }
            }
        }
        let Some(merged_item) = merged_idx.find_exact_item(item.id) else {
            continue;
        };
        let (root, key) = match merged_idx.resolve_root_chain(merged_item) {
            RootChain::Root { root, key } if is_reserved_raster_root(root) => (root, key),
            RootChain::NestedInRoot { root, .. } | RootChain::Deeper { root }
                if is_reserved_raster_root(root) =>
            {
                return Err(RasterGuardError::Mutation);
            }
            _ => continue,
        };
        let Some(key) = key.filter(|k| !k.is_empty()) else {
            return Err(RasterGuardError::Mutation);
        };
        if merged_idx.is_item_deleted(merged_item) {
            return Err(RasterGuardError::Mutation);
        }
        let Some(new_val) = extract_single_non_empty_string(&merged_item.content) else {
            return Err(RasterGuardError::Mutation);
        };
        if let Some(prev_val) = before_snap.entries.get(&(root, key)) {
            if merged_item.origin.is_some()
                || merged_item.right_origin.is_some()
                || prev_val != &new_val
            {
                return Err(RasterGuardError::Mutation);
            }
        }
    }

    let events = parse_raster_document(&merged_snap.entries)?;
    let before_event_ids = before_snap
        .entries
        .keys()
        .filter(|&&(root, _)| {
            matches!(
                root,
                RESERVED_OPERATIONS_ROOT | RESERVED_UNDO_OPS_ROOT | RESERVED_UNDO_ACKS_ROOT
            )
        })
        .map(|&(_, key)| key.to_owned())
        .collect();
    Ok(RasterTransition {
        before_event_ids,
        events,
    })
}

/// `assertStudioCrdtRasterAppendedEventAdmission`:
/// 신규 래스터 이벤트(`operation`, `undo-operation`, `undo-acknowledgement`)의
/// `actorId == actor_user_id`(`Forbidden`)와 Lamport clock 상한(`durableMax + N`, `InvalidPayload`)을 강제한다.
pub(crate) fn assert_raster_appended_event_admission(
    transition: &RasterTransition,
    actor_user_id: &str,
) -> Result<(), RasterGuardError> {
    let mut durable_max_clock = 0u64;
    let mut appended: Vec<&EventKey> = Vec::new();
    for event in &transition.events {
        if transition.before_event_ids.contains(&event.event_id) {
            durable_max_clock = durable_max_clock.max(event.logical_clock);
        } else {
            appended.push(event);
        }
    }
    if appended.is_empty() {
        return Ok(());
    }
    if appended.iter().any(|ev| ev.actor_id != actor_user_id) {
        return Err(RasterGuardError::Forbidden);
    }
    let max_accepted_clock = durable_max_clock.saturating_add(appended.len() as u64);
    if appended
        .iter()
        .any(|ev| ev.logical_clock > max_accepted_clock)
    {
        return Err(RasterGuardError::InvalidPayload);
    }
    Ok(())
}
