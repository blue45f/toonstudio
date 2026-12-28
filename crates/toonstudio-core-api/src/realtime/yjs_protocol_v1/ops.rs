#![forbid(unsafe_code)]
//! Yjs v1 업데이트 병합(`merge_updates`), 차분(`diff_update`), State Vector 추출 및 UTF-16 슬라이싱.

use std::collections::BTreeMap;

use super::codec::{decode_state_vector_strict, decode_update_strict, encode_state_vector_map, encode_update};
use super::{
    ClientStructBlock, DeleteRange, DeleteSet, ItemContent, YjsId, YjsItem, YjsStruct, YjsUpdate,
    YjsV1Error,
};

/// `yjs@13.6.33` `ContentString.splice(offset)`과 동일하게 UTF-16 코드 유닛 단위로 오른쪽 구간을 잘라낸다.
/// 서로게이트 쌍 경계 중간을 자르면 분리된 반쪽 서로게이트를 `U+FFFD`로 치환한다.
fn slice_utf16_right(s: &str, offset_utf16: u64) -> Result<String, YjsV1Error> {
    if offset_utf16 == 0 {
        return Ok(s.to_owned());
    }
    let mut acc = 0u64;
    for (byte_idx, ch) in s.char_indices() {
        if acc == offset_utf16 {
            return Ok(s[byte_idx..].to_owned());
        }
        let u16_len = ch.len_utf16() as u64;
        if acc + u16_len > offset_utf16 {
            let mut out = String::from('\u{FFFD}');
            out.push_str(&s[byte_idx + ch.len_utf8()..]);
            return Ok(out);
        }
        acc += u16_len;
    }
    Err(YjsV1Error::InvalidSliceOffset)
}

fn slice_content_right(content: &ItemContent, offset: u64) -> Result<ItemContent, YjsV1Error> {
    match content {
        ItemContent::Deleted(len) => {
            if offset >= *len {
                return Err(YjsV1Error::InvalidSliceOffset);
            }
            Ok(ItemContent::Deleted(len - offset))
        }
        ItemContent::Json(items) => {
            let idx = usize::try_from(offset).map_err(|_| YjsV1Error::InvalidSliceOffset)?;
            if idx >= items.len() {
                return Err(YjsV1Error::InvalidSliceOffset);
            }
            Ok(ItemContent::Json(items[idx..].to_vec()))
        }
        ItemContent::String(s) => Ok(ItemContent::String(slice_utf16_right(s, offset)?)),
        ItemContent::Any(items) => {
            let idx = usize::try_from(offset).map_err(|_| YjsV1Error::InvalidSliceOffset)?;
            if idx >= items.len() {
                return Err(YjsV1Error::InvalidSliceOffset);
            }
            Ok(ItemContent::Any(items[idx..].to_vec()))
        }
        ItemContent::Binary(_)
        | ItemContent::Embed(_)
        | ItemContent::Format { .. }
        | ItemContent::Type(_)
        | ItemContent::Doc { .. } => Err(YjsV1Error::InvalidSliceOffset),
    }
}

fn slice_item_right(item: &YjsItem, offset: u64) -> Result<YjsItem, YjsV1Error> {
    if offset == 0 {
        return Ok(item.clone());
    }
    if offset >= item.len() {
        return Err(YjsV1Error::InvalidSliceOffset);
    }
    let new_clock = item.id.clock.checked_add(offset).ok_or(YjsV1Error::Overflow)?;
    let content = slice_content_right(&item.content, offset)?;
    Ok(YjsItem {
        id: YjsId {
            client: item.id.client,
            clock: new_clock,
        },
        origin: Some(YjsId {
            client: item.id.client,
            clock: new_clock - 1,
        }),
        right_origin: item.right_origin,
        parent: None,
        parent_sub: None,
        has_parent_sub_bit: false,
        content,
    })
}

fn slice_struct_right(st: &YjsStruct, offset: u64) -> Result<YjsStruct, YjsV1Error> {
    if offset == 0 {
        return Ok(st.clone());
    }
    match st {
        YjsStruct::Item(item) => Ok(YjsStruct::Item(slice_item_right(item, offset)?)),
        YjsStruct::Gc { id, len } => {
            if offset >= *len {
                return Err(YjsV1Error::InvalidSliceOffset);
            }
            Ok(YjsStruct::Gc {
                id: YjsId {
                    client: id.client,
                    clock: id.clock.checked_add(offset).ok_or(YjsV1Error::Overflow)?,
                },
                len: len - offset,
            })
        }
        YjsStruct::Skip { id, len } => {
            if offset >= *len {
                return Err(YjsV1Error::InvalidSliceOffset);
            }
            Ok(YjsStruct::Skip {
                id: YjsId {
                    client: id.client,
                    clock: id.clock.checked_add(offset).ok_or(YjsV1Error::Overflow)?,
                },
                len: len - offset,
            })
        }
    }
}

/// 동일 `(client, clock)` 구간에서 손실 없는 `Item`을 `GC`보다 우선 보존하고,
/// 누락 구간은 `Skip`으로 명시해 연속 타임라인을 구성한다.
fn merge_client_structs(client: u64, raw: Vec<YjsStruct>) -> Result<Vec<YjsStruct>, YjsV1Error> {
    let mut items = Vec::new();
    let mut gcs = Vec::new();
    for st in raw {
        match st {
            YjsStruct::Item(item) => items.push(item),
            YjsStruct::Gc { id, len } => {
                let end = id.clock.checked_add(len).ok_or(YjsV1Error::Overflow)?;
                gcs.push((id.clock, end));
            }
            YjsStruct::Skip { .. } => {}
        }
    }
    // 1단계: 무손실 Item을 (clock ASC, len DESC) 순으로 겹침 없이 배치한다.
    items.sort_by(|a, b| a.id.clock.cmp(&b.id.clock).then_with(|| b.len().cmp(&a.len())));
    let mut placed: Vec<YjsStruct> = Vec::with_capacity(items.len());
    let mut item_end = 0u64;
    let mut has_item = false;
    for item in items {
        let start = item.id.clock;
        let end = start.checked_add(item.len()).ok_or(YjsV1Error::Overflow)?;
        if has_item && end <= item_end {
            continue;
        }
        let next = if has_item && start < item_end {
            slice_item_right(&item, item_end - start)?
        } else {
            item
        };
        item_end = next.id.clock.checked_add(next.len()).ok_or(YjsV1Error::Overflow)?;
        has_item = true;
        placed.push(YjsStruct::Item(next));
    }

    // 2단계: GC는 기존 Item이 덮지 않은 빈 구간에만 분할 삽입한다.
    let mut merged_gcs: Vec<(u64, u64)> = Vec::new();
    gcs.sort_by_key(|&(s, e)| (s, e));
    for (s, e) in gcs {
        if let Some(last) = merged_gcs.last_mut() {
            if last.1 >= s {
                last.1 = last.1.max(e);
                continue;
            }
        }
        merged_gcs.push((s, e));
    }

    let mut combined: Vec<YjsStruct> = Vec::with_capacity(placed.len() + merged_gcs.len());
    let mut p_idx = 0usize;
    let mut covered_end: Option<u64> = None;
    for (mut g_start, g_end) in merged_gcs {
        if let Some(ce) = covered_end {
            if g_start < ce {
                g_start = ce;
            }
        }
        if g_start >= g_end {
            continue;
        }
        while p_idx < placed.len() {
            let p_start = placed[p_idx].id().clock;
            let p_end = p_start
                .checked_add(placed[p_idx].len())
                .ok_or(YjsV1Error::Overflow)?;
            if p_end <= g_start {
                combined.push(placed[p_idx].clone());
                covered_end = Some(p_end);
                p_idx += 1;
                continue;
            }
            if p_start >= g_end {
                break;
            }
            if g_start < p_start {
                push_gc_coalesced(&mut combined, client, g_start, p_start - g_start)?;
            }
            combined.push(placed[p_idx].clone());
            covered_end = Some(p_end);
            p_idx += 1;
            g_start = p_end;
            if g_start >= g_end {
                break;
            }
        }
        if g_start < g_end {
            push_gc_coalesced(&mut combined, client, g_start, g_end - g_start)?;
        }
    }
    while p_idx < placed.len() {
        combined.push(placed[p_idx].clone());
        p_idx += 1;
    }

    // 3단계: 연속되지 않은 구간 사이에 Skip을 채워 갭을 보존한다.
    let mut out = Vec::with_capacity(combined.len());
    let mut prev_end: Option<u64> = None;
    for st in combined {
        let start = st.id().clock;
        if let Some(pe) = prev_end {
            if start > pe {
                out.push(YjsStruct::Skip {
                    id: YjsId { client, clock: pe },
                    len: start - pe,
                });
            }
        }
        prev_end = Some(start.checked_add(st.len()).ok_or(YjsV1Error::Overflow)?);
        out.push(st);
    }
    Ok(out)
}

fn push_gc_coalesced(
    out: &mut Vec<YjsStruct>,
    client: u64,
    clock: u64,
    len: u64,
) -> Result<(), YjsV1Error> {
    if len == 0 {
        return Ok(());
    }
    if let Some(YjsStruct::Gc {
        id: prev_id,
        len: prev_len,
    }) = out.last_mut()
    {
        if prev_id.clock.checked_add(*prev_len) == Some(clock) {
            *prev_len = prev_len.checked_add(len).ok_or(YjsV1Error::Overflow)?;
            return Ok(());
        }
    }
    out.push(YjsStruct::Gc {
        id: YjsId { client, clock },
        len,
    });
    Ok(())
}

fn merge_delete_sets(sets: Vec<DeleteSet>) -> Result<DeleteSet, YjsV1Error> {
    let mut by_client: BTreeMap<u64, Vec<DeleteRange>> = BTreeMap::new();
    for ds in sets {
        for (client, ranges) in ds.clients {
            by_client.entry(client).or_default().extend(ranges);
        }
    }
    let mut clients = Vec::with_capacity(by_client.len());
    for (client, mut ranges) in by_client.into_iter().rev() {
        ranges.sort_by_key(|r| (r.clock, r.len));
        let mut merged: Vec<DeleteRange> = Vec::with_capacity(ranges.len());
        for range in ranges {
            if range.len == 0 {
                continue;
            }
            let r_end = range.clock.checked_add(range.len).ok_or(YjsV1Error::Overflow)?;
            if let Some(last) = merged.last_mut() {
                let l_end = last.clock.checked_add(last.len).ok_or(YjsV1Error::Overflow)?;
                if l_end >= range.clock {
                    last.len = l_end.max(r_end) - last.clock;
                    continue;
                }
            }
            merged.push(range);
        }
        if !merged.is_empty() {
            clients.push((client, merged));
        }
    }
    Ok(DeleteSet { clients })
}

pub fn merge_updates(updates: &[&[u8]]) -> Result<Vec<u8>, YjsV1Error> {
    if updates.is_empty() {
        return Ok(vec![0, 0]);
    }
    if updates.len() == 1 {
        let _ = decode_update_strict(updates[0])?;
        return Ok(updates[0].to_vec());
    }
    let mut by_client: BTreeMap<u64, Vec<YjsStruct>> = BTreeMap::new();
    let mut delete_sets = Vec::with_capacity(updates.len());
    for raw in updates {
        let parsed = decode_update_strict(raw)?;
        for block in parsed.clients {
            by_client.entry(block.client).or_default().extend(block.structs);
        }
        delete_sets.push(parsed.delete_set);
    }
    let mut clients = Vec::with_capacity(by_client.len());
    for (client, structs) in by_client.into_iter().rev() {
        let merged = merge_client_structs(client, structs)?;
        if !merged.is_empty() {
            clients.push(ClientStructBlock {
                client,
                structs: merged,
            });
        }
    }
    let delete_set = merge_delete_sets(delete_sets)?;
    encode_update(&YjsUpdate {
        clients,
        delete_set,
    })
}

/// `yjs@13.6.33` `diffUpdate`와 동일하게 `sv` 이후 구조체만 추려 내고 `deleteSet`은 원형 보존한다.
pub fn diff_update(update: &[u8], sv_bytes: &[u8]) -> Result<Vec<u8>, YjsV1Error> {
    let parsed = decode_update_strict(update)?;
    let sv = decode_state_vector_strict(sv_bytes)?;
    let mut clients = Vec::new();
    for block in parsed.clients {
        let sv_clock = sv.get(&block.client).copied().unwrap_or(0);
        let mut out_structs = Vec::new();
        let mut emitting = false;
        for st in block.structs {
            if emitting {
                out_structs.push(st);
                continue;
            }
            if matches!(st, YjsStruct::Skip { .. }) {
                continue;
            }
            let start = st.id().clock;
            let end = start.checked_add(st.len()).ok_or(YjsV1Error::Overflow)?;
            if end > sv_clock {
                let offset = sv_clock.saturating_sub(start);
                out_structs.push(slice_struct_right(&st, offset)?);
                emitting = true;
            }
        }
        if !out_structs.is_empty() {
            clients.push(ClientStructBlock {
                client: block.client,
                structs: out_structs,
            });
        }
    }
    clients.sort_by_key(|a| std::cmp::Reverse(a.client));
    encode_update(&YjsUpdate {
        clients,
        delete_set: parsed.delete_set,
    })
}

/// `yjs@13.6.33` `encodeStateVectorFromUpdate`와 동일하게 0에서 시작하는 연속 구간만 집계하고
/// 첫 갭 또는 `Skip` 구조체에서 멈춘다.
pub fn encode_state_vector_from_update(update: &[u8]) -> Result<Vec<u8>, YjsV1Error> {
    let parsed = decode_update_strict(update)?;
    let mut sv = BTreeMap::new();
    for block in parsed.clients {
        let mut curr_clock = 0u64;
        let mut stop = false;
        for st in block.structs {
            if matches!(st, YjsStruct::Skip { .. }) {
                stop = true;
            }
            if stop {
                continue;
            }
            if st.id().clock != curr_clock {
                stop = true;
                continue;
            }
            curr_clock = st
                .id()
                .clock
                .checked_add(st.len())
                .ok_or(YjsV1Error::Overflow)?;
        }
        if curr_clock > 0 {
            sv.insert(block.client, curr_clock);
        }
    }
    Ok(encode_state_vector_map(&sv))
}
