#![forbid(unsafe_code)]
//! 공유 3D 스테이지 CRDT 사이드카 루트 검증·보존·이벤트 승인 가드.
//!
//! TS 정본 `studio-crdt-root-schema-shared-3d-roots.ts`와 1:1 동등 계약을 구현한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::shared3d_entry::{
    has_valid_aggregate, is_shared3d_runtime_key, parse_canonical_stage_payload,
    parse_dynamic_root_identity, parse_shared3d_composite_key, shared3d_dynamic_root_name,
    Shared3dIdentity, StageEntry,
};
#[cfg(test)]
pub(super) use super::shared3d_entry::{
    encode_shared3d_composite_key, parse_shared3d_composite_key as parse_composite_key_for_test,
    shared3d_dynamic_root_name as dynamic_root_name_for_test,
};
use super::ymap_view::{RootMapState, YDocMaps, YVal};
use super::{encode_uri_component, Shared3dGuardError};
use crate::realtime::sio::room_types::utf16_len;
use crate::realtime::yjs_protocol_v1::YjsItem;

pub const STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT: &str = "studio-shared-3d-stage-records-v1";
pub const STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT: &str =
    "studio-shared-3d-stage-visibility-receipts-v1";
pub const STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX: &str = "studio-shared-3d-stage-record:";
pub const STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX: &str =
    "studio-shared-3d-stage-visibility-receipt:";

const STUDIO_CRDT_PAGE_INDEX_ROOT: &str = "studio-pages";
const STUDIO_CRDT_PAGE_ROOT_PREFIX: &str = "studio-page:";
const STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES: usize = 8 * 1_024;
const STUDIO_CRDT_MAX_COORDINATE: f64 = 10_000_000.0;
const STUDIO_CRDT_COLLECTION_MAX_ENTRIES: usize = 100_000;

const STAGE_PAYLOAD_VERSION: u64 = 1;
const EVENT_MAX_PER_RECORD: usize = 256;
const EVENT_MAX_GENERATION: u32 = 255;
const EVENT_MAX_TOTAL: usize = STUDIO_CRDT_COLLECTION_MAX_ENTRIES;

const STAGE_RECORD_KEYS: [&str; 5] = ["pageId", "stageId", "payloadVersion", "order", "payload"];
const RECEIPT_RECORD_KEYS: [&str; 4] = ["pageId", "elementId", "payloadVersion", "modelRuntimeKey"];
const PAGE_METADATA_KEYS: [&str; 3] = ["id", "payloadVersion", "deleted"];
const PAGE_ALLOWED_PROPS: [&str; 20] = [
    "bg",
    "bgGrad",
    "canvasH",
    "canvasW",
    "name",
    "note",
    "hideMaster",
    "shotType",
    "cameraAngle",
    "drawingAssist",
    "drawingPractice",
    "paperSurface",
    "paperGrainVisible",
    "guideColor",
    "guideLattice",
    "guideAxis",
    "printFrames",
    "layerComps",
    "colorProof",
    "grade",
];

#[derive(Debug, Clone)]
struct StageEvents {
    event_keys: BTreeSet<String>,
    max_activate: i32,
    max_deactivate: i32,
}

struct ValidatedStageRecord {
    identity: Shared3dIdentity,
    order: u64,
    entry: StageEntry,
    events: StageEvents,
}

struct ValidatedReceiptRecord {
    identity: Shared3dIdentity,
    model_runtime_key: String,
    events: StageEvents,
}

struct ImmutableRecordSnapshot {
    page_id: YVal,
    id: YVal,
    payload_version: YVal,
    events: StageEvents,
}

pub(super) struct Shared3dRootSnapshot {
    stage_root_existed: bool,
    receipt_root_existed: bool,
    stages: BTreeMap<String, ImmutableRecordSnapshot>,
    receipts: BTreeMap<String, ImmutableRecordSnapshot>,
}

pub(super) fn is_any_shared3d_root_prefix(name: &str) -> bool {
    name.starts_with("studio-shared-3d-") || name.starts_with("shared-3d-")
}

fn is_known_shared3d_root(name: &str) -> bool {
    name == STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT
        || name == STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT
        || name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX)
        || name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX)
}

fn parse_event_key(key: &str) -> Option<(bool, u32)> {
    let (is_activate, rest) = if let Some(r) = key.strip_prefix("activate:") {
        (true, r)
    } else {
        (false, key.strip_prefix("deactivate:")?)
    };
    if rest.is_empty()
        || (rest.len() > 1 && rest.starts_with('0'))
        || !rest.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let gen: u32 = rest.parse().ok()?;
    (gen <= EVENT_MAX_GENERATION).then_some((is_activate, gen))
}

fn read_stage_events(
    record: &BTreeMap<&str, &YjsItem>,
    fixed_keys: &[&str],
) -> Option<StageEvents> {
    let mut event_keys = BTreeSet::new();
    let mut max_activate = -1i32;
    let mut max_deactivate = -1i32;

    for (&key, &item) in record {
        if fixed_keys.contains(&key) {
            continue;
        }
        let (is_activate, generation) = parse_event_key(key)?;
        if YVal::from_item_content(&item.content).as_bool() != Some(true) {
            return None;
        }
        event_keys.insert(key.to_owned());
        if event_keys.len() > EVENT_MAX_PER_RECORD {
            return None;
        }
        let g = generation as i32;
        if is_activate {
            max_activate = max_activate.max(g);
        } else {
            max_deactivate = max_deactivate.max(g);
        }
    }
    if event_keys.is_empty() {
        return None;
    }
    for key in &event_keys {
        let (is_activate, generation) = parse_event_key(key)?;
        if is_activate && generation > 0 {
            if !event_keys.contains(&format!("deactivate:{}", generation - 1)) {
                return None;
            }
        } else if !is_activate
            && generation > 0
            && !event_keys.contains(&format!("activate:{generation}"))
        {
            return None;
        }
    }
    if event_keys.len() == EVENT_MAX_PER_RECORD && max_activate > max_deactivate {
        return None;
    }
    Some(StageEvents {
        event_keys,
        max_activate,
        max_deactivate,
    })
}

fn is_record_active(events: &StageEvents) -> bool {
    events.max_activate > events.max_deactivate
}

fn validate_stage_record(
    identity: Shared3dIdentity,
    record: &BTreeMap<&str, &YjsItem>,
) -> Option<ValidatedStageRecord> {
    if !STAGE_RECORD_KEYS.iter().all(|k| record.contains_key(k)) {
        return None;
    }
    let events = read_stage_events(record, &STAGE_RECORD_KEYS)?;
    let page_id = YVal::from_item_content(&record.get("pageId")?.content);
    let stage_id = YVal::from_item_content(&record.get("stageId")?.content);
    let payload_ver = YVal::from_item_content(&record.get("payloadVersion")?.content);
    let order = YVal::from_item_content(&record.get("order")?.content).as_safe_u64()?;
    let payload = YVal::from_item_content(&record.get("payload")?.content);
    if page_id.as_str() != Some(identity.page_id.as_str())
        || stage_id.as_str() != Some(identity.id.as_str())
        || payload_ver.as_safe_u64() != Some(STAGE_PAYLOAD_VERSION)
    {
        return None;
    }
    let entry = parse_canonical_stage_payload(payload.as_str()?, &identity.id)?;
    Some(ValidatedStageRecord {
        identity,
        order,
        entry,
        events,
    })
}

fn validate_receipt_record(
    identity: Shared3dIdentity,
    record: &BTreeMap<&str, &YjsItem>,
) -> Option<ValidatedReceiptRecord> {
    if !RECEIPT_RECORD_KEYS.iter().all(|k| record.contains_key(k)) {
        return None;
    }
    let events = read_stage_events(record, &RECEIPT_RECORD_KEYS)?;
    let page_id = YVal::from_item_content(&record.get("pageId")?.content);
    let element_id = YVal::from_item_content(&record.get("elementId")?.content);
    let payload_ver = YVal::from_item_content(&record.get("payloadVersion")?.content);
    let runtime_key = YVal::from_item_content(&record.get("modelRuntimeKey")?.content);
    let model_runtime_key = runtime_key.as_str()?;
    if page_id.as_str() != Some(identity.page_id.as_str())
        || element_id.as_str() != Some(identity.id.as_str())
        || payload_ver.as_safe_u64() != Some(STAGE_PAYLOAD_VERSION)
        || !is_shared3d_runtime_key(model_runtime_key, &identity.id)
    {
        return None;
    }
    Some(ValidatedReceiptRecord {
        identity,
        model_runtime_key: model_runtime_key.to_owned(),
        events,
    })
}

fn bounded_str(val: &YVal, max_u16: usize) -> bool {
    val.as_str()
        .is_some_and(|s| utf16_len(s) <= max_u16 && !s.contains('\0'))
}

fn validate_page_root(page_id: &str, record: &BTreeMap<&str, &YjsItem>) -> bool {
    let (Some(id_item), Some(ver_item)) = (record.get("id"), record.get("payloadVersion")) else {
        return false;
    };
    if YVal::from_item_content(&id_item.content).as_str() != Some(page_id)
        || YVal::from_item_content(&ver_item.content).as_safe_u64() != Some(1)
    {
        return false;
    }
    if record
        .get("deleted")
        .is_some_and(|it| YVal::from_item_content(&it.content).as_bool().is_none())
    {
        return false;
    }
    let mut base: BTreeMap<&str, YVal> = BTreeMap::new();
    let mut prop: BTreeMap<&str, YVal> = BTreeMap::new();
    let mut unset: BTreeSet<&str> = BTreeSet::new();
    for (&key, &item) in record {
        if PAGE_METADATA_KEYS.contains(&key) {
            continue;
        }
        let val = YVal::from_item_content(&item.content);
        if let Some(p) = key.strip_prefix("unset:") {
            if !PAGE_ALLOWED_PROPS.contains(&p) {
                return false;
            }
            match val.as_bool() {
                Some(true) => {
                    unset.insert(p);
                }
                Some(false) => {}
                None => return false,
            }
            continue;
        }
        let (is_base, p) = if let Some(p) = key.strip_prefix("base:") {
            (true, p)
        } else if let Some(p) = key.strip_prefix("prop:") {
            (false, p)
        } else {
            return false;
        };
        if !PAGE_ALLOWED_PROPS.contains(&p) || !val.is_bounded_json() {
            return false;
        }
        if is_base {
            base.insert(p, val);
        } else {
            prop.insert(p, val);
        }
    }
    let mut effective = base;
    for (k, v) in prop {
        effective.insert(k, v);
    }
    for k in unset {
        effective.remove(k);
    }
    let (Some(bg), Some(canvas_h), Some(bg_grad)) = (
        effective.get("bg"),
        effective.get("canvasH"),
        effective.get("bgGrad"),
    ) else {
        return false;
    };
    if !bounded_str(bg, 512)
        || canvas_h
            .as_finite_f64()
            .is_none_or(|h| !(1.0..=STUDIO_CRDT_MAX_COORDINATE).contains(&h))
    {
        return false;
    }
    match bg_grad {
        YVal::Null => {}
        YVal::Arr(items) if items.len() <= 32 && items.iter().all(|v| bounded_str(v, 512)) => {}
        _ => return false,
    }
    if effective
        .get("canvasW")
        .is_some_and(|cw| cw.as_safe_u64().is_none_or(|w| !(100..=4_000).contains(&w)))
        || effective
            .get("hideMaster")
            .is_some_and(|hm| hm.as_bool().is_none())
    {
        return false;
    }
    for key in ["name", "note", "shotType", "cameraAngle"] {
        let max = if key == "note" { 8_192 } else { 512 };
        if effective.get(key).is_some_and(|v| !bounded_str(v, max)) {
            return false;
        }
    }
    let mut props_json = serde_json::Map::with_capacity(effective.len());
    for (k, v) in &effective {
        let Some(jv) = v.to_json_value() else {
            return false;
        };
        props_json.insert((*k).to_owned(), jv);
    }
    let payload = serde_json::json!({ "version": 1, "props": Value::Object(props_json) });
    serde_json::to_string(&payload).is_ok_and(|s| s.len() <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES)
}

fn page_exists(maps: &YDocMaps<'_>, page_id: &str) -> bool {
    let RootMapState::Map(index) = maps.materialize_map_root(STUDIO_CRDT_PAGE_INDEX_ROOT) else {
        return false;
    };
    if !index
        .get(page_id)
        .is_some_and(|item| YVal::from_item_content(&item.content).as_bool() == Some(true))
    {
        return false;
    }
    let page_root = format!(
        "{STUDIO_CRDT_PAGE_ROOT_PREFIX}{}",
        encode_uri_component(page_id)
    );
    let RootMapState::Map(page) = maps.materialize_map_root(&page_root) else {
        return false;
    };
    validate_page_root(page_id, &page)
}

pub(super) fn validate_shared3d_stage_roots(
    maps: &YDocMaps<'_>,
) -> Result<(), Shared3dGuardError> {
    for root_name in maps.root_names() {
        if is_any_shared3d_root_prefix(root_name) && !is_known_shared3d_root(root_name) {
            return Err(Shared3dGuardError::UnknownShared3dRoot);
        }
    }
    let stage_index = match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT) {
        RootMapState::WrongType => return Err(Shared3dGuardError::InvalidShared3dStageRoot),
        RootMapState::Absent => None,
        RootMapState::Map(m) if m.len() <= STUDIO_CRDT_COLLECTION_MAX_ENTRIES => Some(m),
        RootMapState::Map(_) => return Err(Shared3dGuardError::InvalidShared3dStageRoot),
    };
    let receipt_index =
        match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT) {
            RootMapState::WrongType => return Err(Shared3dGuardError::InvalidShared3dStageRoot),
            RootMapState::Absent => None,
            RootMapState::Map(m) if m.len() <= STUDIO_CRDT_COLLECTION_MAX_ENTRIES => Some(m),
            RootMapState::Map(_) => return Err(Shared3dGuardError::InvalidShared3dStageRoot),
        };

    let mut stages_by_page: BTreeMap<String, Vec<(u64, StageEntry)>> = BTreeMap::new();
    let mut receipts_by_page: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    let mut tracked_stage_keys: BTreeSet<String> = BTreeSet::new();
    let mut tracked_receipt_keys: BTreeSet<String> = BTreeSet::new();
    let mut managed_pages: BTreeSet<String> = BTreeSet::new();
    let mut total_event_count = 0usize;

    if let Some(ref index) = stage_index {
        for (&key, &tracked_item) in index {
            if YVal::from_item_content(&tracked_item.content).as_bool() != Some(true) {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
            let identity = parse_shared3d_composite_key(key)
                .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            let dyn_name =
                shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, key);
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            };
            let validated = validate_stage_record(identity, &record)
                .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            total_event_count = total_event_count.saturating_add(validated.events.event_keys.len());
            if total_event_count > EVENT_MAX_TOTAL {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
            tracked_stage_keys.insert(key.to_owned());
            managed_pages.insert(validated.identity.page_id.clone());
            if is_record_active(&validated.events) {
                stages_by_page
                    .entry(validated.identity.page_id)
                    .or_default()
                    .push((validated.order, validated.entry));
            }
        }
    }

    if let Some(ref index) = receipt_index {
        for (&key, &tracked_item) in index {
            if YVal::from_item_content(&tracked_item.content).as_bool() != Some(true) {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
            let identity = parse_shared3d_composite_key(key)
                .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            let dyn_name = shared3d_dynamic_root_name(
                STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
                key,
            );
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            };
            let validated = validate_receipt_record(identity, &record)
                .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            if !managed_pages.contains(&validated.identity.page_id) {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
            total_event_count = total_event_count.saturating_add(validated.events.event_keys.len());
            if total_event_count > EVENT_MAX_TOTAL {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
            tracked_receipt_keys.insert(key.to_owned());
            if is_record_active(&validated.events) {
                receipts_by_page
                    .entry(validated.identity.page_id)
                    .or_default()
                    .push((validated.identity.id, validated.model_runtime_key));
            }
        }
    }

    let mut dynamic_stage_count = 0usize;
    let mut dynamic_receipt_count = 0usize;
    for root_name in maps.root_names() {
        if root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX) {
            dynamic_stage_count += 1;
            let identity = parse_dynamic_root_identity(
                root_name,
                STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX,
            )
            .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            let RootMapState::Map(record) = maps.materialize_map_root(root_name) else {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            };
            if dynamic_stage_count > STUDIO_CRDT_COLLECTION_MAX_ENTRIES
                || !tracked_stage_keys.contains(&identity.key)
                || validate_stage_record(identity, &record).is_none()
            {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
        } else if root_name.starts_with(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX) {
            dynamic_receipt_count += 1;
            let identity = parse_dynamic_root_identity(
                root_name,
                STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
            )
            .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
            let RootMapState::Map(record) = maps.materialize_map_root(root_name) else {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            };
            if dynamic_receipt_count > STUDIO_CRDT_COLLECTION_MAX_ENTRIES
                || !tracked_receipt_keys.contains(&identity.key)
                || validate_receipt_record(identity, &record).is_none()
            {
                return Err(Shared3dGuardError::InvalidShared3dStageRoot);
            }
        }
    }
    if dynamic_stage_count != tracked_stage_keys.len()
        || dynamic_receipt_count != tracked_receipt_keys.len()
    {
        return Err(Shared3dGuardError::InvalidShared3dStageRoot);
    }

    for page_id in &managed_pages {
        if !page_exists(maps, page_id) {
            return Err(Shared3dGuardError::InvalidShared3dStageRoot);
        }
        let page_stages = stages_by_page.get(page_id).map(Vec::as_slice).unwrap_or(&[]);
        let page_receipts = receipts_by_page
            .get(page_id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if !has_valid_aggregate(page_stages, page_receipts) {
            return Err(Shared3dGuardError::InvalidShared3dStageRoot);
        }
    }
    Ok(())
}

fn snapshot_record(
    record: &BTreeMap<&str, &YjsItem>,
    id_key: &str,
    fixed_keys: &[&str],
) -> Option<ImmutableRecordSnapshot> {
    let events = read_stage_events(record, fixed_keys)?;
    let get = |k: &str| {
        record
            .get(k)
            .map_or(YVal::Undefined, |it| YVal::from_item_content(&it.content))
    };
    Some(ImmutableRecordSnapshot {
        page_id: get("pageId"),
        id: get(id_key),
        payload_version: get("payloadVersion"),
        events,
    })
}

pub(super) fn snapshot_shared3d_stage_roots(maps: &YDocMaps<'_>) -> Option<Shared3dRootSnapshot> {
    let (stage_root_existed, stage_index) =
        match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT) {
            RootMapState::WrongType => return None,
            RootMapState::Absent => (false, None),
            RootMapState::Map(m) => (true, Some(m)),
        };
    let (receipt_root_existed, receipt_index) =
        match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT) {
            RootMapState::WrongType => return None,
            RootMapState::Absent => (false, None),
            RootMapState::Map(m) => (true, Some(m)),
        };

    let mut stages = BTreeMap::new();
    if let Some(index) = stage_index {
        for (&key, &tracked) in &index {
            if YVal::from_item_content(&tracked.content).as_bool() != Some(true) {
                return None;
            }
            let dyn_name =
                shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, key);
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return None;
            };
            stages.insert(
                key.to_owned(),
                snapshot_record(&record, "stageId", &STAGE_RECORD_KEYS)?,
            );
        }
    }

    let mut receipts = BTreeMap::new();
    if let Some(index) = receipt_index {
        for (&key, &tracked) in &index {
            if YVal::from_item_content(&tracked.content).as_bool() != Some(true) {
                return None;
            }
            let dyn_name = shared3d_dynamic_root_name(
                STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
                key,
            );
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return None;
            };
            receipts.insert(
                key.to_owned(),
                snapshot_record(&record, "elementId", &RECEIPT_RECORD_KEYS)?,
            );
        }
    }

    Some(Shared3dRootSnapshot {
        stage_root_existed,
        receipt_root_existed,
        stages,
        receipts,
    })
}

fn preserves_record(
    previous: &ImmutableRecordSnapshot,
    current: &BTreeMap<&str, &YjsItem>,
    id_key: &str,
) -> bool {
    let get = |k: &str| {
        current
            .get(k)
            .map_or(YVal::Undefined, |it| YVal::from_item_content(&it.content))
    };
    get("pageId").js_strict_eq(&previous.page_id)
        && get(id_key).js_strict_eq(&previous.id)
        && get("payloadVersion").js_strict_eq(&previous.payload_version)
        && previous.events.event_keys.iter().all(|k| {
            current
                .get(k.as_str())
                .is_some_and(|it| YVal::from_item_content(&it.content).as_bool() == Some(true))
        })
}

pub(super) fn preserves_shared3d_stage_roots(
    snapshot: &Shared3dRootSnapshot,
    maps: &YDocMaps<'_>,
) -> bool {
    let stage_index = match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT) {
        RootMapState::WrongType => return false,
        RootMapState::Absent if snapshot.stage_root_existed => return false,
        RootMapState::Absent => None,
        RootMapState::Map(m) => Some(m),
    };
    let receipt_index =
        match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT) {
            RootMapState::WrongType => return false,
            RootMapState::Absent if snapshot.receipt_root_existed => return false,
            RootMapState::Absent => None,
            RootMapState::Map(m) => Some(m),
        };

    for (key, prev) in &snapshot.stages {
        let tracked = stage_index
            .as_ref()
            .and_then(|m| m.get(key.as_str()))
            .is_some_and(|it| YVal::from_item_content(&it.content).as_bool() == Some(true));
        let dyn_name =
            shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, key);
        let RootMapState::Map(curr) = maps.materialize_map_root(&dyn_name) else {
            return false;
        };
        if !tracked || !preserves_record(prev, &curr, "stageId") {
            return false;
        }
    }
    for (key, prev) in &snapshot.receipts {
        let tracked = receipt_index
            .as_ref()
            .and_then(|m| m.get(key.as_str()))
            .is_some_and(|it| YVal::from_item_content(&it.content).as_bool() == Some(true));
        let dyn_name = shared3d_dynamic_root_name(
            STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
            key,
        );
        let RootMapState::Map(curr) = maps.materialize_map_root(&dyn_name) else {
            return false;
        };
        if !tracked || !preserves_record(prev, &curr, "elementId") {
            return false;
        }
    }
    true
}

fn admits_record_events(
    previous: Option<&ImmutableRecordSnapshot>,
    current: &StageEvents,
) -> bool {
    let Some(prev) = previous else {
        return !current.event_keys.is_empty();
    };
    let max_before = prev.events.max_activate.max(prev.events.max_deactivate);
    for key in &current.event_keys {
        if prev.events.event_keys.contains(key) {
            continue;
        }
        let Some((is_activate, generation)) = parse_event_key(key) else {
            return false;
        };
        if (generation as i32) <= max_before {
            continue;
        }
        let predecessor = if is_activate {
            (generation > 0).then(|| format!("deactivate:{}", generation - 1))
        } else {
            (generation > 0).then(|| format!("activate:{generation}"))
        };
        if let Some(pred) = predecessor {
            if !current.event_keys.contains(&pred) {
                return false;
            }
        }
    }
    true
}

pub(super) fn admits_shared3d_stage_events(
    snapshot: &Shared3dRootSnapshot,
    maps: &YDocMaps<'_>,
) -> bool {
    if !preserves_shared3d_stage_roots(snapshot, maps) {
        return false;
    }
    let stage_index = match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT) {
        RootMapState::WrongType => return false,
        RootMapState::Absent => None,
        RootMapState::Map(m) => Some(m),
    };
    let receipt_index =
        match maps.materialize_map_root(STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT) {
            RootMapState::WrongType => return false,
            RootMapState::Absent => None,
            RootMapState::Map(m) => Some(m),
        };

    if let Some(index) = stage_index {
        for (&key, &tracked) in &index {
            if YVal::from_item_content(&tracked.content).as_bool() != Some(true) {
                return false;
            }
            let dyn_name =
                shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, key);
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return false;
            };
            let Some(current) = read_stage_events(&record, &STAGE_RECORD_KEYS) else {
                return false;
            };
            if !admits_record_events(snapshot.stages.get(key), &current) {
                return false;
            }
        }
    }
    if let Some(index) = receipt_index {
        for (&key, &tracked) in &index {
            if YVal::from_item_content(&tracked.content).as_bool() != Some(true) {
                return false;
            }
            let dyn_name = shared3d_dynamic_root_name(
                STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
                key,
            );
            let RootMapState::Map(record) = maps.materialize_map_root(&dyn_name) else {
                return false;
            };
            let Some(current) = read_stage_events(&record, &RECEIPT_RECORD_KEYS) else {
                return false;
            };
            if !admits_record_events(snapshot.receipts.get(key), &current) {
                return false;
            }
        }
    }
    true
}

pub(super) fn check_shared3d_transition(
    before: &YDocMaps<'_>,
    merged: &YDocMaps<'_>,
) -> Result<(), Shared3dGuardError> {
    let before_snap = snapshot_shared3d_stage_roots(before)
        .ok_or(Shared3dGuardError::InvalidShared3dStageRoot)?;
    validate_shared3d_stage_roots(merged)?;
    if !preserves_shared3d_stage_roots(&before_snap, merged) {
        return Err(Shared3dGuardError::Shared3dHistoryMutation);
    }
    if !admits_shared3d_stage_events(&before_snap, merged) {
        return Err(Shared3dGuardError::Shared3dEventGap);
    }
    Ok(())
}
