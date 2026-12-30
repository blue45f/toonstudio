#![forbid(unsafe_code)]
//! `StudioCrdtService` 순수 Rust admission & safety 가드 슬라이스.
//!
//! ## 이 슬라이스가 구현하는 범위 (`current`)
//! 1. **Yjs v1 엄격 디코드 및 Yjs v2 헤더 fail-closed 거부:**
//!    `yjs_protocol_v1::decode_update_strict`로만 파싱하며, `[0, 0, ...]`(길이 > 2) 같은
//!    Yjs v2 헤더와 모든 손상/절단/후행 바이트를 조용히 건너뛰지 않고 fail-closed로 거절한다.
//! 2. **삭제 루트 단조 증가 및 대상 형식 검증(`studio-deletion-ops`, `studio-deletion-acks`):**
//!    스냅샷 및 누적 업데이트 전반에서 유효한 `operationId -> target` 매핑 보존을 기준으로
//!    삭제·값 덮어쓰기/충돌·`origin`/`right_origin` 기반 교체·비-맵(`parent_sub == None`)·
//!    비-문자열/빈 값/중첩 타입 변조를 차단한다. 같은 값의 동시 복원으로 패배한 중복 내부
//!    항목이 Yjs 충돌 정리(delete set/GC/Deleted)로 지워진 경우는 살아있는 동일 매핑이
//!    보존되면 허용하고, `operationId` RFC UUID 형식·`parseStudioCrdtDeletionTarget`
//!    정규 JSON 구문·`studio-deletion-acks`의 대상 `studio-deletion-ops` 일치를 검증한다.
//! 3. **클라이언트 래스터 체크포인트 쓰기 차단(`studio-raster-checkpoints`):**
//!    `appendsStudioCrdtRasterCheckpoint`와 동일하게 저장본에 이미 있던 `(client, clock)`
//!    재전송은 허용하되, 클라이언트 후보 업데이트의 신규 키 추가·덮어쓰기·삭제·형식 오류는
//!    `InvalidPayload`로 거절한다.
//! 4. **래스터 루트 단조성·스키마·actor/Lamport admission([`super::pg17_crdt_raster_guards`]):**
//!    `studio-raster-surfaces`, `operations`, `undo-operations`, `undo-acks` (+ `checkpoints` 보존)의
//!    충돌·삭제·덮어쓰기 차단, 정규 JSON/계약 검증, 신규 이벤트 `actorId` 및 clock 증가 상한 검증.
//! 5. **`requiredReaderCapabilities` 추출 및 강제:**
//!    [`super::pg17_crdt_reader_caps`]에서 `bg3d-sixpass-bundle.v1`, `bg3d-sixpass-bundle.v2`,
//!    `legacy-pigment-preservation.v1`과 `STUDIO_AUTHORING_READER_CAPABILITIES`(13종 정본 순서)를
//!    Yjs v1 구조체(삭제 이력 및 미해결 인과 항목 `key == None` 포함)에서 추출·강제한다.
//! 6. **전체 CRDT 루트 스키마·삭제 대상 실존·워크 에셋 불변성([`super::pg17_crdt_root_schema`]):**
//!    17개 고정 루트 + 5개 동적 접두사 화이트리스트, 페이지·레이어 그룹·장면 요소·워크 에셋·
//!    필터 마스크·PSD·획 상세 스키마, 컬렉션/바이트 예산, `studioCrdtDeletionTargetExists`를 강제한다.
//! 7. **공유 3D 스테이지·BG3D 6패스 형상·R8 그레인 불변성([`super::pg17_crdt_shared3d_guards`]):**
//!    공유 3D 세대 이벤트 보존/admission, BG3D revision DAG·active head·이미지 결박, R8 그레인
//!    참조 충돌 차단 및 `before -> merged` 불변성을 강제한다.
//!
//! ## 아직 이 슬라이스에 포함되지 않은 가드 (`target` / 후속 슬라이스)
//! - `studio-raster-checkpoints`의 `createStudioRasterCompactionCheckpoint` 봉인 집합 및
//!   `assertStudioCrdtRasterAppendedEventsAfterCheckpointHorizon` 검사.
//! - PG17 DB 테이블 조회가 필요한 검사(`bg3d-sixpass-bundle` 봉인 참조, `legacy-pigment-archive`
//!   기준선, `studio-public-draft-projection.v1`의 `creator_works.doc` 키, work-asset/R8 grain 실존 확인).
//! - `writeContext` 기반 스코프 쓰기 허용 검사(`admitStudioScopedCrdtProbe`).
//! - 완전한 Yjs v2 / `pendingStructs` 디코더(`bytes[0] == 0 && bytes[1] >= 1`로 우연히 유효한
//!   V1 delete-only 형식과 완전히 겹치는 특수 입력은 헤더 바이트만으로 구분 불가; 그 외 V2 입력은
//!   모두 V1 디코드 실패로 fail-closed 거절).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

pub use super::pg17_crdt_reader_caps::{
    STUDIO_AUTHORING_GEOMETRY_CAPABILITY, STUDIO_AUTHORING_READER_CAPABILITIES,
    STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY,
    STUDIO_COMPOSITE_FOLDER_CAPABILITY, STUDIO_CRDT_LETTERING_CAPABILITY,
    STUDIO_CRDT_PAGE_GRADE_CAPABILITY, STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY,
    STUDIO_CRDT_TEXT_BOX_CAPABILITY, STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY,
    STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, STUDIO_PRINT_GUIDE_CAPABILITY,
    STUDIO_PROCEDURAL_SVG_CAPABILITY, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
    STUDIO_READER_CAPABILITIES,
};
pub(crate) use super::pg17_crdt_reader_caps::{
    enforce_reader_capabilities, extract_required_reader_capabilities,
};
use super::pg17_crdt_raster_guards::parse_studio_crdt_deletion_target;
use super::room_types::is_valid_rfc_uuid;
use crate::realtime::yjs_protocol_v1::{
    self, ItemContent, ItemParent, Lib0Any, YjsId, YjsItem, YjsStruct, YjsUpdate,
};
pub use crate::routes::studio_raster_asset::crdt_refs::RESERVED_CHECKPOINTS_ROOT as STUDIO_RASTER_CHECKPOINTS_ROOT;

pub const STUDIO_DELETION_OPS_ROOT: &str = "studio-deletion-ops";
pub const STUDIO_DELETION_ACKS_ROOT: &str = "studio-deletion-acks";
pub const STUDIO_BG3D_BUNDLE_REVISIONS_ROOT: &str = "studio-bg3d-bundle-revisions-v1";

const MAX_PARENT_RESOLUTION_DEPTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GuardDecodeError {
    UnsupportedYjsV2,
    InvalidYjsV1,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GuardViolation {
    DeletionRootMutation,
    DeletionTargetInvalid,
    RasterCheckpointWrite,
}

/// Yjs v1 업데이트만 허용하고 `[0, 0, ...]` 등 Yjs v2 헤더·손상 입력을 fail-closed로 거절한다.
pub(crate) fn decode_yjs_v1_strict(bytes: &[u8]) -> Result<YjsUpdate, GuardDecodeError> {
    if bytes.is_empty() {
        return Err(GuardDecodeError::InvalidYjsV1);
    }
    if bytes.len() > 2 && bytes[0] == 0 && bytes[1] == 0 {
        return Err(GuardDecodeError::UnsupportedYjsV2);
    }
    yjs_protocol_v1::decode_update_strict(bytes).map_err(|_| GuardDecodeError::InvalidYjsV1)
}

pub(crate) fn is_deletion_root(name: &str) -> bool {
    name == STUDIO_DELETION_OPS_ROOT || name == STUDIO_DELETION_ACKS_ROOT
}

pub(crate) fn update_mentions_deletion_root(update: &YjsUpdate) -> bool {
    update.clients.iter().any(|block| {
        block.structs.iter().any(|st| {
            matches!(
                st,
                YjsStruct::Item(item)
                    if matches!(item.parent.as_ref(), Some(ItemParent::YKey(k)) if is_deletion_root(k))
            )
        })
    })
}

pub(super) enum RootChain<'a> {
    Root {
        root: &'a str,
        key: Option<&'a str>,
    },
    NestedInRoot {
        root: &'a str,
        key: Option<&'a str>,
    },
    Deeper {
        root: &'a str,
    },
    Unresolved {
        key: Option<&'a str>,
    },
}

pub(super) struct DocIndex<'a> {
    items_by_client: BTreeMap<u64, Vec<&'a YjsItem>>,
    deleted_ranges: BTreeMap<u64, Vec<(u64, u64)>>,
}

impl<'a> DocIndex<'a> {
    pub(super) fn build(update: &'a YjsUpdate) -> Self {
        let mut items_by_client: BTreeMap<u64, Vec<&'a YjsItem>> = BTreeMap::new();
        let mut raw_deleted: BTreeMap<u64, Vec<(u64, u64)>> = BTreeMap::new();
        for (client, ranges) in &update.delete_set.clients {
            for range in ranges {
                let end = range.clock.saturating_add(range.len);
                raw_deleted.entry(*client).or_default().push((range.clock, end));
            }
        }
        for block in &update.clients {
            for st in &block.structs {
                match st {
                    YjsStruct::Item(item) => {
                        if let ItemContent::Deleted(len) = item.content {
                            let end = item.id.clock.saturating_add(len);
                            raw_deleted
                                .entry(item.id.client)
                                .or_default()
                                .push((item.id.clock, end));
                        }
                        items_by_client.entry(block.client).or_default().push(item);
                    }
                    YjsStruct::Gc { id, len } => {
                        let end = id.clock.saturating_add(*len);
                        raw_deleted.entry(id.client).or_default().push((id.clock, end));
                    }
                    YjsStruct::Skip { .. } => {}
                }
            }
        }
        for items in items_by_client.values_mut() {
            items.sort_by_key(|it| it.id.clock);
        }
        let mut deleted_ranges = BTreeMap::new();
        for (client, mut ranges) in raw_deleted {
            ranges.sort_by_key(|&(s, e)| (s, e));
            let mut merged: Vec<(u64, u64)> = Vec::with_capacity(ranges.len());
            for (s, e) in ranges {
                if s >= e {
                    continue;
                }
                if let Some(last) = merged.last_mut() {
                    if last.1 >= s {
                        last.1 = last.1.max(e);
                        continue;
                    }
                }
                merged.push((s, e));
            }
            deleted_ranges.insert(client, merged);
        }
        Self {
            items_by_client,
            deleted_ranges,
        }
    }

    pub(super) fn find_item_covering(&self, id: YjsId) -> Option<&'a YjsItem> {
        let items = self.items_by_client.get(&id.client)?;
        let idx = items.partition_point(|it| it.id.clock <= id.clock);
        let item = *items.get(idx.checked_sub(1)?)?;
        let end = item.id.clock.saturating_add(item.len());
        (id.clock < end).then_some(item)
    }

    pub(super) fn find_exact_item(&self, id: YjsId) -> Option<&'a YjsItem> {
        let item = self.find_item_covering(id)?;
        (item.id == id).then_some(item)
    }

    fn is_range_deleted(&self, client: u64, start: u64, len: u64) -> bool {
        let Some(ranges) = self.deleted_ranges.get(&client) else {
            return false;
        };
        let end = start.saturating_add(len);
        let idx = ranges.partition_point(|&(rs, _)| rs < end);
        idx > 0 && ranges[idx - 1].1 > start
    }

    pub(super) fn is_item_deleted(&self, item: &YjsItem) -> bool {
        matches!(item.content, ItemContent::Deleted(_))
            || self.is_range_deleted(item.id.client, item.id.clock, item.len())
    }

    fn resolve_direct_parent(
        &self,
        start: &'a YjsItem,
    ) -> Option<(&'a ItemParent, Option<&'a str>)> {
        let mut curr = start;
        let mut visited = BTreeSet::new();
        let mut inherit_sub = true;
        for _ in 0..MAX_PARENT_RESOLUTION_DEPTH {
            if !visited.insert((curr.id.client, curr.id.clock)) {
                return None;
            }
            if let Some(parent) = curr.parent.as_ref() {
                let key = if inherit_sub {
                    curr.parent_sub.as_deref()
                } else {
                    None
                };
                return Some((parent, key));
            }
            let neighbor_id = curr.origin.or(curr.right_origin)?;
            let neighbor = self.find_item_covering(neighbor_id)?;
            let is_slice_cont = curr.origin.is_some_and(|o| {
                o.client == curr.id.client
                    && neighbor.id.client == curr.id.client
                    && o.clock < curr.id.clock
            });
            if !curr.has_parent_sub_bit && !is_slice_cont {
                inherit_sub = false;
            }
            curr = neighbor;
        }
        None
    }

    pub(super) fn resolve_root_chain(&self, item: &'a YjsItem) -> RootChain<'a> {
        let Some((mut parent, direct_key)) = self.resolve_direct_parent(item) else {
            return RootChain::Unresolved {
                key: item.parent_sub.as_deref(),
            };
        };
        let mut depth = 0usize;
        while depth < MAX_PARENT_RESOLUTION_DEPTH {
            match parent {
                ItemParent::YKey(root) => {
                    return match depth {
                        0 => RootChain::Root {
                            root,
                            key: direct_key,
                        },
                        1 => RootChain::NestedInRoot {
                            root,
                            key: direct_key,
                        },
                        _ => RootChain::Deeper { root },
                    };
                }
                ItemParent::Id(pid) => {
                    let Some(parent_item) = self.find_item_covering(*pid) else {
                        return RootChain::Unresolved { key: direct_key };
                    };
                    let Some((next_parent, _)) = self.resolve_direct_parent(parent_item) else {
                        return RootChain::Unresolved { key: direct_key };
                    };
                    parent = next_parent;
                    depth += 1;
                }
            }
        }
        RootChain::Unresolved { key: direct_key }
    }

    pub(super) fn items_iter<'b>(&'b self) -> impl Iterator<Item = &'a YjsItem> + 'b {
        self.items_by_client.values().flat_map(|v| v.iter().copied())
    }
}

pub(super) fn extract_single_non_empty_string(content: &ItemContent) -> Option<String> {
    match content {
        ItemContent::Any(items) if items.len() == 1 => match &items[0] {
            Lib0Any::String(s) if !s.is_empty() => Some(s.clone()),
            _ => None,
        },
        ItemContent::Json(items) if items.len() == 1 => {
            match serde_json::from_str::<Value>(&items[0]) {
                Ok(Value::String(s)) if !s.is_empty() => Some(s),
                _ => None,
            }
        }
        _ => None,
    }
}

type DeletionLiveItemMap<'a> = BTreeMap<(&'a str, &'a str), Vec<(u64, u64, u64)>>;

struct DeletionRootSnapshot<'a> {
    entries: BTreeMap<(&'a str, &'a str), String>,
    item_keys: BTreeMap<(u64, u64), (&'a str, &'a str)>,
    live_items_by_key: DeletionLiveItemMap<'a>,
}

fn collect_deletion_root_entries<'a>(
    index: &DocIndex<'a>,
) -> Result<DeletionRootSnapshot<'a>, GuardViolation> {
    let mut entries: BTreeMap<(&'a str, &'a str), String> = BTreeMap::new();
    let mut item_keys: BTreeMap<(u64, u64), (&'a str, &'a str)> = BTreeMap::new();
    let mut live_items_by_key: DeletionLiveItemMap<'a> = BTreeMap::new();
    let mut deleted_entries: Vec<(&'a str, &'a str, Option<String>)> = Vec::new();
    for item in index.items_iter() {
        let (root, key) = match index.resolve_root_chain(item) {
            RootChain::Root { root, key } if is_deletion_root(root) => (root, key),
            RootChain::NestedInRoot { root, .. } | RootChain::Deeper { root }
                if is_deletion_root(root) =>
            {
                return Err(GuardViolation::DeletionRootMutation);
            }
            _ => continue,
        };
        let Some(key) = key.filter(|k| !k.is_empty()) else {
            return Err(GuardViolation::DeletionRootMutation);
        };
        item_keys.insert((item.id.client, item.id.clock), (root, key));
        if index.is_item_deleted(item) {
            // 동시 동일 값 복원으로 패배한 내부 항목은 Yjs가 삭제/GC 처리할 수 있으므로,
            // 전체 스캔 후 살아있는 동일 (root, key) -> value 매핑이 보존되는지 검증한다.
            let deleted_val = if matches!(item.content, ItemContent::Deleted(_)) {
                None
            } else {
                Some(
                    extract_single_non_empty_string(&item.content)
                        .ok_or(GuardViolation::DeletionRootMutation)?,
                )
            };
            deleted_entries.push((root, key, deleted_val));
            continue;
        }
        let Some(val) = extract_single_non_empty_string(&item.content) else {
            return Err(GuardViolation::DeletionRootMutation);
        };
        if let Some(existing) = entries.get(&(root, key)) {
            if existing != &val {
                return Err(GuardViolation::DeletionRootMutation);
            }
        } else {
            entries.insert((root, key), val);
        }
        live_items_by_key
            .entry((root, key))
            .or_default()
            .push((item.id.client, item.id.clock, item.len()));
    }
    for (root, key, deleted_val) in deleted_entries {
        let Some(live_val) = entries.get(&(root, key)) else {
            return Err(GuardViolation::DeletionRootMutation);
        };
        if let Some(val) = deleted_val {
            if &val != live_val {
                return Err(GuardViolation::DeletionRootMutation);
            }
        }
    }
    Ok(DeletionRootSnapshot {
        entries,
        item_keys,
        live_items_by_key,
    })
}

fn item_overlaps_ranges(
    client: u64,
    start: u64,
    len: u64,
    ranges: &[(u64, Vec<(u64, u64)>)],
) -> bool {
    let iend = start.saturating_add(len);
    ranges.iter().any(|(rc, list)| {
        *rc == client && list.iter().any(|&(rs, re)| rs < iend && re > start)
    })
}

pub(super) fn ranges_overlap_any_item(
    ranges: &[(u64, Vec<(u64, u64)>)],
    items: &BTreeMap<(u64, u64), u64>,
) -> bool {
    for (client, list) in ranges {
        for &(start, end) in list {
            for (&(ic, is), &ilen) in items {
                if ic == *client {
                    let iend = is.saturating_add(ilen);
                    if start < iend && end > is {
                        return true;
                    }
                }
            }
        }
    }
    false
}

pub(super) fn delta_delete_and_gc_ranges(delta: &YjsUpdate) -> Vec<(u64, Vec<(u64, u64)>)> {
    let mut out: BTreeMap<u64, Vec<(u64, u64)>> = BTreeMap::new();
    for (client, ranges) in &delta.delete_set.clients {
        for range in ranges {
            out.entry(*client)
                .or_default()
                .push((range.clock, range.clock.saturating_add(range.len)));
        }
    }
    for block in &delta.clients {
        for st in &block.structs {
            if let YjsStruct::Gc { id, len } = st {
                out.entry(id.client)
                    .or_default()
                    .push((id.clock, id.clock.saturating_add(*len)));
            }
        }
    }
    out.into_iter().collect()
}

fn validate_deletion_entry(
    root: &str,
    operation_id: &str,
    encoded_target: &str,
    entries: &BTreeMap<(&str, &str), String>,
) -> Result<(), GuardViolation> {
    if !is_valid_rfc_uuid(operation_id) || parse_studio_crdt_deletion_target(encoded_target).is_none()
    {
        return Err(GuardViolation::DeletionTargetInvalid);
    }
    if root == STUDIO_DELETION_ACKS_ROOT
        && entries
            .get(&(STUDIO_DELETION_OPS_ROOT, operation_id))
            .map(String::as_str)
            != Some(encoded_target)
    {
        return Err(GuardViolation::DeletionTargetInvalid);
    }
    Ok(())
}

/// 초기 스냅샷 또는 단독 상태의 삭제 루트 무결성을 검증한다.
pub(crate) fn validate_deletion_root_state(state: &YjsUpdate) -> Result<(), GuardViolation> {
    let index = DocIndex::build(state);
    let snap = collect_deletion_root_entries(&index)?;
    for (&(root, key), val) in &snap.entries {
        validate_deletion_entry(root, key, val, &snap.entries)?;
    }
    Ok(())
}

/// `before` → `delta` → `merged` 전이에서 `studio-deletion-ops`/`studio-deletion-acks`의
/// 유효 `operationId -> target` 매핑 단조 보존을 강제한다(동일 값 동시 복원 패배 항목 정리 허용).
pub(crate) fn check_deletion_root_monotonicity(
    before: &YjsUpdate,
    delta: &YjsUpdate,
    merged: &YjsUpdate,
) -> Result<(), GuardViolation> {
    let before_idx = DocIndex::build(before);
    let merged_idx = DocIndex::build(merged);
    let before_snap = collect_deletion_root_entries(&before_idx)?;
    let merged_snap = collect_deletion_root_entries(&merged_idx)?;
    let (before_entries, before_item_keys) = (before_snap.entries, before_snap.item_keys);
    let merged_entries = merged_snap.entries;
    let kill_ranges = delta_delete_and_gc_ranges(delta);

    for ((root, key), prev_val) in &before_entries {
        let has_surviving_live = merged_snap
            .live_items_by_key
            .get(&(*root, *key))
            .is_some_and(|spans| {
                spans
                    .iter()
                    .any(|&(c, s, len)| !item_overlaps_ranges(c, s, len, &kill_ranges))
            });
        if !has_surviving_live || merged_entries.get(&(*root, *key)) != Some(prev_val) {
            return Err(GuardViolation::DeletionRootMutation);
        }
    }

    for block in &delta.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else {
                continue;
            };
            if let Some(existing) = before_idx.find_exact_item(item.id) {
                if existing == item {
                    continue;
                }
                if let Some(&(root, key)) = before_item_keys.get(&(item.id.client, item.id.clock)) {
                    let same_metadata = existing.len() == item.len()
                        && existing.parent == item.parent
                        && existing.parent_sub == item.parent_sub
                        && existing.origin == item.origin
                        && existing.right_origin == item.right_origin;
                    let mapping_preserved = before_entries
                        .get(&(root, key))
                        .is_some_and(|prev_val| merged_entries.get(&(root, key)) == Some(prev_val));
                    let incoming_deleted_loser = matches!(item.content, ItemContent::Deleted(_));
                    let replay_of_stored_tombstone =
                        matches!(existing.content, ItemContent::Deleted(_))
                            && before_entries.get(&(root, key)).is_some_and(|live_val| {
                                extract_single_non_empty_string(&item.content).as_ref()
                                    == Some(live_val)
                            });
                    if !(same_metadata
                        && mapping_preserved
                        && (incoming_deleted_loser || replay_of_stored_tombstone))
                    {
                        return Err(GuardViolation::DeletionRootMutation);
                    }
                    continue;
                }
            }
            let Some(merged_item) = merged_idx.find_exact_item(item.id) else {
                continue;
            };
            let (root, key) = match merged_idx.resolve_root_chain(merged_item) {
                RootChain::Root { root, key } if is_deletion_root(root) => (root, key),
                RootChain::NestedInRoot { root, .. } | RootChain::Deeper { root }
                    if is_deletion_root(root) =>
                {
                    return Err(GuardViolation::DeletionRootMutation);
                }
                _ => continue,
            };
            let Some(key) = key.filter(|k| !k.is_empty()) else {
                return Err(GuardViolation::DeletionRootMutation);
            };
            if merged_idx.is_item_deleted(merged_item) {
                let Some(live_val) = merged_entries.get(&(root, key)) else {
                    return Err(GuardViolation::DeletionRootMutation);
                };
                if merged_item.origin.is_some() || merged_item.right_origin.is_some() {
                    return Err(GuardViolation::DeletionRootMutation);
                }
                if !matches!(merged_item.content, ItemContent::Deleted(_))
                    && extract_single_non_empty_string(&merged_item.content).as_ref()
                        != Some(live_val)
                {
                    return Err(GuardViolation::DeletionRootMutation);
                }
                continue;
            }
            let Some(new_val) = extract_single_non_empty_string(&merged_item.content) else {
                return Err(GuardViolation::DeletionRootMutation);
            };
            if let Some(prev_val) = before_entries.get(&(root, key)) {
                if merged_item.origin.is_some()
                    || merged_item.right_origin.is_some()
                    || prev_val != &new_val
                {
                    return Err(GuardViolation::DeletionRootMutation);
                }
            } else {
                validate_deletion_entry(root, key, &new_val, &merged_entries)?;
            }
        }
    }
    Ok(())
}

/// 클라이언트 후보 업데이트의 `studio-raster-checkpoints` 추가·덮어쓰기·삭제·변조를 차단한다.
/// 기존 저장본에 이미 존재하던 동일 `(client, clock)` 재전송만 허용한다.
pub(crate) fn check_no_client_raster_checkpoint_write(
    before: &YjsUpdate,
    candidate: &YjsUpdate,
    merged: &YjsUpdate,
) -> Result<(), GuardViolation> {
    let before_idx = DocIndex::build(before);
    let merged_idx = DocIndex::build(merged);

    let mut before_cp_items: BTreeMap<(u64, u64), u64> = BTreeMap::new();
    for item in before_idx.items_iter() {
        match before_idx.resolve_root_chain(item) {
            RootChain::Root { root, .. }
            | RootChain::NestedInRoot { root, .. }
            | RootChain::Deeper { root }
                if root == STUDIO_RASTER_CHECKPOINTS_ROOT =>
            {
                before_cp_items.insert((item.id.client, item.id.clock), item.len());
            }
            _ => {}
        }
    }

    let kill_ranges = delta_delete_and_gc_ranges(candidate);
    if ranges_overlap_any_item(&kill_ranges, &before_cp_items) {
        return Err(GuardViolation::RasterCheckpointWrite);
    }

    for block in &candidate.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else {
                continue;
            };
            if let Some(existing) = before_idx.find_exact_item(item.id) {
                if existing == item {
                    continue;
                }
                if before_cp_items.contains_key(&(item.id.client, item.id.clock)) {
                    return Err(GuardViolation::RasterCheckpointWrite);
                }
            }
            let Some(merged_item) = merged_idx.find_exact_item(item.id) else {
                continue;
            };
            match merged_idx.resolve_root_chain(merged_item) {
                RootChain::Root { root, .. }
                | RootChain::NestedInRoot { root, .. }
                | RootChain::Deeper { root }
                    if root == STUDIO_RASTER_CHECKPOINTS_ROOT =>
                {
                    return Err(GuardViolation::RasterCheckpointWrite);
                }
                _ => {}
            }
        }
    }
    Ok(())
}
