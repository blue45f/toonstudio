#![forbid(unsafe_code)]
//! 순수 안전 Rust Yjs v1 바이너리 업데이트/스냅샷 디코더 및 래스터 CRDT 자산 참조 판정기.
//!
//! `studioCrdtHydrationReferencesRasterAsset`과 동일한 fail-closed 규율을 따른다:
//! - 손상·절단·후행 바이트·알 수 없는 struct/any 태그·예약 루트 타입 불일치·삭제 흔적은 모두 `Err`로 거부한다.
//! - 5개 예약 루트(`studio-raster-surfaces`, `studio-raster-operations`, `studio-raster-undo-operations`,
//!   `studio-raster-undo-acks`, `studio-raster-checkpoints`) 밖의 일반 문서 내용은 건너뛰고 오탐하지 않는다.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::realtime::crdt_bridge::decode_var_uint;

const MAX_STATE_UPDATES: usize = 100_000;
const MAX_STRUCTS_PER_DOC: usize = 2_000_000;
const MAX_DELETE_CLIENTS: usize = 100_000;
const MAX_DELETE_ITEMS: usize = 2_000_000;
const MAX_ANY_NESTING: usize = 64;
const MAX_PARENT_HOPS: usize = 256;

pub const RESERVED_SURFACES_ROOT: &str = "studio-raster-surfaces";
pub const RESERVED_OPERATIONS_ROOT: &str = "studio-raster-operations";
pub const RESERVED_UNDO_OPS_ROOT: &str = "studio-raster-undo-operations";
pub const RESERVED_UNDO_ACKS_ROOT: &str = "studio-raster-undo-acks";
pub const RESERVED_CHECKPOINTS_ROOT: &str = "studio-raster-checkpoints";

pub(crate) fn is_reserved_raster_root(name: &str) -> bool {
    matches!(
        name,
        RESERVED_SURFACES_ROOT
            | RESERVED_OPERATIONS_ROOT
            | RESERVED_UNDO_OPS_ROOT
            | RESERVED_UNDO_ACKS_ROOT
            | RESERVED_CHECKPOINTS_ROOT
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct YId {
    client: u64,
    clock: u64,
}

#[derive(Debug, Clone)]
enum ItemParent {
    Root(String),
    Item(YId),
    CopyFromOrigin(YId),
    CopyFromRightOrigin(YId),
}

#[derive(Debug, Clone)]
enum ItemContentKind {
    Deleted,
    StringValue(String),
    Type,
    Other,
}

#[derive(Debug, Clone)]
struct DecodedItem {
    id: YId,
    len: u64,
    parent: ItemParent,
    parent_sub: Option<String>,
    content: ItemContentKind,
}

fn read_u8(input: &[u8], cursor: &mut usize) -> Result<u8, &'static str> {
    let b = *input.get(*cursor).ok_or("truncated yjs payload")?;
    *cursor += 1;
    Ok(b)
}

fn read_bytes<'a>(input: &'a [u8], cursor: &mut usize, len: usize) -> Result<&'a [u8], &'static str> {
    let end = cursor.checked_add(len).ok_or("yjs length overflow")?;
    let slice = input.get(*cursor..end).ok_or("truncated yjs slice")?;
    *cursor = end;
    Ok(slice)
}

fn read_var_uint(input: &[u8], cursor: &mut usize) -> Result<u64, &'static str> {
    decode_var_uint(input, cursor).map_err(|_| "malformed yjs varuint")
}

fn read_var_string(input: &[u8], cursor: &mut usize) -> Result<String, &'static str> {
    let len = usize::try_from(read_var_uint(input, cursor)?).map_err(|_| "yjs string too large")?;
    let slice = read_bytes(input, cursor, len)?;
    std::str::from_utf8(slice)
        .map(str::to_string)
        .map_err(|_| "invalid utf-8 in yjs string")
}

fn skip_var_bytes(input: &[u8], cursor: &mut usize) -> Result<(), &'static str> {
    let len = usize::try_from(read_var_uint(input, cursor)?).map_err(|_| "yjs bytes too large")?;
    let _ = read_bytes(input, cursor, len)?;
    Ok(())
}

fn skip_lib0_var_int(input: &[u8], cursor: &mut usize) -> Result<(), &'static str> {
    let first = read_u8(input, cursor)?;
    if (first & 0x80) == 0 {
        return Ok(());
    }
    for _ in 0..10 {
        let next = read_u8(input, cursor)?;
        if (next & 0x80) == 0 {
            return Ok(());
        }
    }
    Err("malformed lib0 varint")
}

#[derive(Debug)]
enum AnyValue {
    String(String),
    Other,
}

fn read_lib0_any(input: &[u8], cursor: &mut usize, depth: usize) -> Result<AnyValue, &'static str> {
    if depth > MAX_ANY_NESTING {
        return Err("yjs any nesting limit exceeded");
    }
    let tag = read_u8(input, cursor)?;
    match tag {
        127 | 126 | 121 | 120 => Ok(AnyValue::Other), // undefined, null, false, true
        125 => {
            skip_lib0_var_int(input, cursor)?;
            Ok(AnyValue::Other)
        }
        124 => {
            let _ = read_bytes(input, cursor, 4)?;
            Ok(AnyValue::Other)
        }
        123 | 122 => {
            let _ = read_bytes(input, cursor, 8)?;
            Ok(AnyValue::Other)
        }
        119 => Ok(AnyValue::String(read_var_string(input, cursor)?)),
        118 => {
            let len =
                usize::try_from(read_var_uint(input, cursor)?).map_err(|_| "yjs object too big")?;
            if len > MAX_STRUCTS_PER_DOC {
                return Err("yjs object entry limit exceeded");
            }
            for _ in 0..len {
                let _ = read_var_string(input, cursor)?;
                let _ = read_lib0_any(input, cursor, depth + 1)?;
            }
            Ok(AnyValue::Other)
        }
        117 => {
            let len =
                usize::try_from(read_var_uint(input, cursor)?).map_err(|_| "yjs array too big")?;
            if len > MAX_STRUCTS_PER_DOC {
                return Err("yjs array entry limit exceeded");
            }
            for _ in 0..len {
                let _ = read_lib0_any(input, cursor, depth + 1)?;
            }
            Ok(AnyValue::Other)
        }
        116 => {
            skip_var_bytes(input, cursor)?;
            Ok(AnyValue::Other)
        }
        _ => Err("unknown lib0 any tag"),
    }
}

fn read_id(input: &[u8], cursor: &mut usize) -> Result<YId, &'static str> {
    Ok(YId {
        client: read_var_uint(input, cursor)?,
        clock: read_var_uint(input, cursor)?,
    })
}

fn read_item_content(
    input: &[u8],
    cursor: &mut usize,
    ref_num: u8,
) -> Result<(u64, ItemContentKind), &'static str> {
    match ref_num {
        1 => Ok((read_var_uint(input, cursor)?, ItemContentKind::Deleted)),
        2 => {
            let len = read_var_uint(input, cursor)?;
            if len == 0 || len > MAX_STRUCTS_PER_DOC as u64 {
                return Err("invalid yjs json content length");
            }
            let mut single = None;
            for idx in 0..len {
                let s = read_var_string(input, cursor)?;
                if idx == 0 && len == 1 {
                    single = Some(s);
                }
            }
            Ok((
                len,
                single.map_or(ItemContentKind::Other, ItemContentKind::StringValue),
            ))
        }
        3 => {
            skip_var_bytes(input, cursor)?;
            Ok((1, ItemContentKind::Other))
        }
        4 => {
            let s = read_var_string(input, cursor)?;
            let utf16_len = s.encode_utf16().count() as u64;
            Ok((utf16_len.max(1), ItemContentKind::Other))
        }
        5 => {
            let _ = read_var_string(input, cursor)?;
            Ok((1, ItemContentKind::Other))
        }
        6 => {
            let _ = read_var_string(input, cursor)?;
            let _ = read_var_string(input, cursor)?;
            Ok((1, ItemContentKind::Other))
        }
        7 => {
            let type_ref = read_var_uint(input, cursor)?;
            match type_ref {
                0 | 1 | 2 | 4 | 6 => {}
                3 | 5 => {
                    let _ = read_var_string(input, cursor)?;
                }
                _ => return Err("unknown yjs type ref"),
            }
            Ok((1, ItemContentKind::Type))
        }
        8 => {
            let len = read_var_uint(input, cursor)?;
            if len == 0 || len > MAX_STRUCTS_PER_DOC as u64 {
                return Err("invalid yjs any content length");
            }
            let mut single = None;
            for idx in 0..len {
                let val = read_lib0_any(input, cursor, 0)?;
                if idx == 0 && len == 1 {
                    if let AnyValue::String(s) = val {
                        single = Some(s);
                    }
                }
            }
            Ok((
                len,
                single.map_or(ItemContentKind::Other, ItemContentKind::StringValue),
            ))
        }
        9 => {
            let _ = read_var_string(input, cursor)?;
            let _ = read_lib0_any(input, cursor, 0)?;
            Ok((1, ItemContentKind::Other))
        }
        _ => Err("unknown yjs item content ref"),
    }
}

fn decode_update_into(
    bytes: &[u8],
    items: &mut Vec<DecodedItem>,
    deletes: &mut BTreeMap<u64, Vec<(u64, u64)>>,
) -> Result<(), &'static str> {
    if bytes.is_empty() {
        return Err("empty yjs update payload");
    }
    let mut cursor = 0usize;
    let num_state_updates =
        usize::try_from(read_var_uint(bytes, &mut cursor)?).map_err(|_| "yjs update overflow")?;
    if num_state_updates > MAX_STATE_UPDATES {
        return Err("yjs state update limit exceeded");
    }

    for _ in 0..num_state_updates {
        let num_structs =
            usize::try_from(read_var_uint(bytes, &mut cursor)?).map_err(|_| "yjs structs overflow")?;
        if num_structs > MAX_STRUCTS_PER_DOC {
            return Err("yjs struct limit exceeded");
        }
        let client = read_var_uint(bytes, &mut cursor)?;
        let mut clock = read_var_uint(bytes, &mut cursor)?;

        for _ in 0..num_structs {
            if items.len() >= MAX_STRUCTS_PER_DOC {
                return Err("yjs total struct limit exceeded");
            }
            let info = read_u8(bytes, &mut cursor)?;
            let ref_num = info & 0x1f;
            match ref_num {
                0 | 10 => {
                    let len = read_var_uint(bytes, &mut cursor)?;
                    clock = clock.checked_add(len).ok_or("yjs clock overflow")?;
                }
                1..=9 => {
                    let has_origin = (info & 0x80) != 0;
                    let has_right_origin = (info & 0x40) != 0;
                    let has_parent_sub = (info & 0x20) != 0;
                    let origin = if has_origin {
                        Some(read_id(bytes, &mut cursor)?)
                    } else {
                        None
                    };
                    let right_origin = if has_right_origin {
                        Some(read_id(bytes, &mut cursor)?)
                    } else {
                        None
                    };
                    let (parent, parent_sub) = if !has_origin && !has_right_origin {
                        let is_root_key = read_var_uint(bytes, &mut cursor)?;
                        let parent = match is_root_key {
                            1 => ItemParent::Root(read_var_string(bytes, &mut cursor)?),
                            0 => ItemParent::Item(read_id(bytes, &mut cursor)?),
                            _ => return Err("invalid yjs parent info flag"),
                        };
                        let sub = if has_parent_sub {
                            Some(read_var_string(bytes, &mut cursor)?)
                        } else {
                            None
                        };
                        (parent, sub)
                    } else if let Some(orig) = origin {
                        (ItemParent::CopyFromOrigin(orig), None)
                    } else if let Some(right_orig) = right_origin {
                        (ItemParent::CopyFromRightOrigin(right_orig), None)
                    } else {
                        return Err("invalid yjs parent state");
                    };
                    let (len, content) = read_item_content(bytes, &mut cursor, ref_num)?;
                    items.push(DecodedItem {
                        id: YId { client, clock },
                        len,
                        parent,
                        parent_sub,
                        content,
                    });
                    clock = clock.checked_add(len).ok_or("yjs clock overflow")?;
                }
                _ => return Err("unknown yjs struct ref"),
            }
        }
    }

    let num_delete_clients =
        usize::try_from(read_var_uint(bytes, &mut cursor)?).map_err(|_| "yjs ds overflow")?;
    if num_delete_clients > MAX_DELETE_CLIENTS {
        return Err("yjs delete client limit exceeded");
    }
    let mut total_deletes = 0usize;
    for _ in 0..num_delete_clients {
        let client = read_var_uint(bytes, &mut cursor)?;
        let count =
            usize::try_from(read_var_uint(bytes, &mut cursor)?).map_err(|_| "yjs ds count overflow")?;
        total_deletes = total_deletes
            .checked_add(count)
            .filter(|&n| n <= MAX_DELETE_ITEMS)
            .ok_or("yjs delete item limit exceeded")?;
        let entries = deletes.entry(client).or_default();
        for _ in 0..count {
            let del_clock = read_var_uint(bytes, &mut cursor)?;
            let del_len = read_var_uint(bytes, &mut cursor)?;
            entries.push((del_clock, del_len));
        }
    }
    if cursor != bytes.len() {
        return Err("trailing bytes in yjs update");
    }
    Ok(())
}

fn find_item_index(by_client: &BTreeMap<u64, Vec<(u64, u64, usize)>>, id: YId) -> Option<usize> {
    let list = by_client.get(&id.client)?;
    let pos = list.partition_point(|&(start, _, _)| start <= id.clock);
    let idx = pos.checked_sub(1)?;
    let &(start, end, item_idx) = list.get(idx)?;
    (id.clock >= start && id.clock < end).then_some(item_idx)
}

fn resolve_root_and_has_sub(
    start_idx: usize,
    items: &[DecodedItem],
    by_client: &BTreeMap<u64, Vec<(u64, u64, usize)>>,
) -> Result<(Option<String>, bool), &'static str> {
    let mut cur = start_idx;
    let mut inherited_sub = false;
    for _ in 0..MAX_PARENT_HOPS {
        let item = items.get(cur).ok_or("yjs item index missing")?;
        if item.parent_sub.is_some() {
            inherited_sub = true;
        }
        match &item.parent {
            ItemParent::Root(name) => {
                return Ok((Some(name.clone()), item.parent_sub.is_some() || inherited_sub));
            }
            ItemParent::Item(parent_id) => {
                let next = find_item_index(by_client, *parent_id)
                    .ok_or("yjs parent item missing")?;
                cur = next;
                inherited_sub = false;
            }
            ItemParent::CopyFromOrigin(orig) | ItemParent::CopyFromRightOrigin(orig) => {
                let next =
                    find_item_index(by_client, *orig).ok_or("yjs origin item missing")?;
                cur = next;
            }
        }
    }
    Err("yjs parent chain exceeded limit")
}

fn is_item_deleted(item: &DecodedItem, deletes: &BTreeMap<u64, Vec<(u64, u64)>>) -> bool {
    let Some(ranges) = deletes.get(&item.id.client) else {
        return false;
    };
    let item_end = item.id.clock.saturating_add(item.len);
    ranges.iter().any(|&(d_start, d_len)| {
        let d_end = d_start.saturating_add(d_len);
        d_start < item_end && d_end > item.id.clock
    })
}

fn operation_json_references_asset(raw_json: &str, target_asset_id: &str) -> Result<bool, &'static str> {
    let val: Value = serde_json::from_str(raw_json).map_err(|_| "malformed raster operation json")?;
    let obj = val.as_object().ok_or("raster operation must be object")?;
    let op = obj
        .get("operation")
        .and_then(Value::as_object)
        .ok_or("raster operation entry missing operation")?;
    let patches = op
        .get("patches")
        .and_then(Value::as_array)
        .ok_or("raster operation missing patches")?;
    for patch in patches {
        let p_obj = patch.as_object().ok_or("raster patch must be object")?;
        let payload_asset_id = p_obj
            .get("effect")
            .and_then(Value::as_object)
            .and_then(|e| e.get("payload"))
            .and_then(Value::as_object)
            .and_then(|p| p.get("assetId"))
            .and_then(Value::as_str)
            .ok_or("raster patch payload missing assetId")?;
        if payload_asset_id == target_asset_id {
            return Ok(true);
        }
        if let Some(mask) = p_obj.get("selectionMask") {
            let mask_asset_id = mask
                .as_object()
                .and_then(|m| m.get("assetId"))
                .and_then(Value::as_str)
                .ok_or("raster patch selectionMask missing assetId")?;
            if mask_asset_id == target_asset_id {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn checkpoint_json_references_asset(raw_json: &str, target_asset_id: &str) -> Result<bool, &'static str> {
    let val: Value = serde_json::from_str(raw_json).map_err(|_| "malformed raster checkpoint json")?;
    let obj = val.as_object().ok_or("raster checkpoint must be object")?;
    let tiles = obj
        .get("tiles")
        .and_then(Value::as_array)
        .ok_or("raster checkpoint missing tiles")?;
    for tile in tiles {
        let asset_id = tile
            .as_object()
            .and_then(|t| t.get("asset"))
            .and_then(Value::as_object)
            .and_then(|a| a.get("assetId"))
            .and_then(Value::as_str)
            .ok_or("raster checkpoint tile missing assetId")?;
        if asset_id == target_asset_id {
            return Ok(true);
        }
    }
    Ok(false)
}

/// 스냅샷 및 시퀀스 순 업데이트 전체를 재생해 `asset_id`가 영구 래스터 CRDT에 참조되는지 판정한다.
/// 손상된 저장 데이터는 fail-closed(`Err`)로 돌려 고아 정리를 막는다.
pub fn hydration_references_raster_asset(
    snapshot: Option<&[u8]>,
    updates: &[&[u8]],
    target_asset_id: &str,
) -> Result<bool, &'static str> {
    let mut items: Vec<DecodedItem> = Vec::new();
    let mut deletes: BTreeMap<u64, Vec<(u64, u64)>> = BTreeMap::new();
    if let Some(snap) = snapshot {
        decode_update_into(snap, &mut items, &mut deletes)?;
    }
    for upd in updates {
        decode_update_into(upd, &mut items, &mut deletes)?;
    }

    let mut by_client: BTreeMap<u64, Vec<(u64, u64, usize)>> = BTreeMap::new();
    for (idx, item) in items.iter().enumerate() {
        by_client
            .entry(item.id.client)
            .or_default()
            .push((item.id.clock, item.id.clock.saturating_add(item.len), idx));
    }
    for list in by_client.values_mut() {
        list.sort_unstable_by_key(|&(start, _, _)| start);
    }

    for (idx, item) in items.iter().enumerate() {
        let (root_opt, is_map_entry) = resolve_root_and_has_sub(idx, &items, &by_client)?;
        let Some(root_name) = root_opt else {
            continue;
        };
        if !is_reserved_raster_root(&root_name) {
            continue;
        }
        // 예약 래스터 루트는 flat Y.Map이며 삭제·비문자열·다른 Y 타입은 fail-closed 처리한다.
        if !is_map_entry {
            return Err("reserved raster root is not a Y.Map");
        }
        if matches!(item.content, ItemContentKind::Deleted | ItemContentKind::Type)
            || is_item_deleted(item, &deletes)
        {
            return Err("reserved raster root entry was deleted or has invalid Yjs type");
        }
        let ItemContentKind::StringValue(raw_json) = &item.content else {
            return Err("reserved raster root entry is not a JSON string");
        };
        let hit = match root_name.as_str() {
            RESERVED_OPERATIONS_ROOT => operation_json_references_asset(raw_json, target_asset_id)?,
            RESERVED_CHECKPOINTS_ROOT => {
                checkpoint_json_references_asset(raw_json, target_asset_id)?
            }
            _ => {
                let parsed: Value = serde_json::from_str(raw_json)
                    .map_err(|_| "malformed reserved raster root json")?;
                if !parsed.is_object() {
                    return Err("reserved raster root value must be object");
                }
                false
            }
        };
        if hit {
            return Ok(true);
        }
    }
    Ok(false)
}
