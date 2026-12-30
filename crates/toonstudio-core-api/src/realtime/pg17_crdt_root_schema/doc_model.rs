#![forbid(unsafe_code)]
//! `yjs@13.6.33` v1 업데이트를 YATA 규칙으로 실체화하는 순수 안전 Rust 엔진.

use std::collections::{BTreeMap, BTreeSet};

use crate::realtime::yjs_protocol_v1::{
    ItemContent, ItemParent, YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};

pub use super::doc_values::{RootKind, YArrayData, YMapData, YVal};

const MAX_PARENT_RESOLUTION_DEPTH: usize = 64;
const MAX_MATERIALIZED_ITEMS: usize = 2_000_000;

#[inline]
fn id_key(id: YjsId) -> (u64, u64) {
    (id.client, id.clock)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MaterializeError;

#[derive(Debug, Clone)]
pub struct MaterializedDoc {
    roots: BTreeMap<String, RootKind>,
    nested_maps: BTreeMap<(u64, u64), YMapData>,
    nested_arrays: BTreeMap<(u64, u64), YArrayData>,
    invalid_nested: BTreeSet<(u64, u64)>,
}

impl MaterializedDoc {
    pub fn root_names(&self) -> impl Iterator<Item = &str> {
        self.roots.keys().map(String::as_str)
    }

    /// `materializeExistingMapRoot`과 동일:
    /// - `None`: 루트 없음(`undefined`)
    /// - `Some(None)`: 루트 존재하나 유효한 `Y.Map` 아님(`null`)
    /// - `Some(Some(map))`: 유효한 `Y.Map`
    pub fn get_map_root(&self, name: &str) -> Option<Option<&YMapData>> {
        match self.roots.get(name)? {
            RootKind::Map(m) => Some(Some(m)),
            RootKind::Array(_) | RootKind::MixedOrInvalid => Some(None),
        }
    }

    /// `materializeExistingArrayRoot`과 동일:
    /// - `None`: 루트 없음(`undefined`)
    /// - `Some(None)`: 루트 존재하나 유효한 `Y.Array` 아님(`null`)
    /// - `Some(Some(arr))`: 유효한 `Y.Array`
    pub fn get_array_root(&self, name: &str) -> Option<Option<&YArrayData>> {
        match self.roots.get(name)? {
            RootKind::Array(a) => Some(Some(a)),
            RootKind::Map(_) | RootKind::MixedOrInvalid => Some(None),
        }
    }

    pub fn get_nested_map(&self, id: YjsId) -> Option<&YMapData> {
        let k = id_key(id);
        if self.invalid_nested.contains(&k) {
            return None;
        }
        self.nested_maps.get(&k)
    }

    pub fn get_nested_array(&self, id: YjsId) -> Option<&YArrayData> {
        let k = id_key(id);
        if self.invalid_nested.contains(&k) {
            return None;
        }
        self.nested_arrays.get(&k)
    }

    /// `YjsUpdate`를 YATA 규칙으로 실체화한다.
    /// 미해결 부모/origin 순환·누락·구조 한도 초과 시 fail-closed(`Err`)를 반환한다.
    pub fn from_update(update: &YjsUpdate) -> Result<Self, MaterializeError> {
        let idx = RawUpdateIndex::build(update).map_err(|()| MaterializeError)?;
        idx.materialize().map_err(|()| MaterializeError)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
enum ContainerRef {
    Root(String),
    Nested((u64, u64)),
}

#[derive(Debug, Clone)]
struct SeqNode {
    id: YjsId,
    len: u64,
    origin: Option<YjsId>,
    right_origin: Option<YjsId>,
    values: Vec<YVal>,
    deleted: bool,
}

impl SeqNode {
    fn last_id(&self) -> YjsId {
        YjsId {
            client: self.id.client,
            clock: self.id.clock.saturating_add(self.len.saturating_sub(1)),
        }
    }
}

struct RawUpdateIndex<'a> {
    items_by_client: BTreeMap<u64, Vec<&'a YjsItem>>,
    deleted_ranges: BTreeMap<u64, Vec<(u64, u64)>>,
    nested_kinds: BTreeMap<(u64, u64), YjsTypeRef>,
}

impl<'a> RawUpdateIndex<'a> {
    fn build(update: &'a YjsUpdate) -> Result<Self, ()> {
        let mut items_by_client: BTreeMap<u64, Vec<&'a YjsItem>> = BTreeMap::new();
        let mut raw_deleted: BTreeMap<u64, Vec<(u64, u64)>> = BTreeMap::new();
        let mut nested_kinds: BTreeMap<(u64, u64), YjsTypeRef> = BTreeMap::new();
        let mut total_items = 0usize;

        for (client, ranges) in &update.delete_set.clients {
            for range in ranges {
                let end = range.clock.checked_add(range.len).ok_or(())?;
                raw_deleted.entry(*client).or_default().push((range.clock, end));
            }
        }
        for block in &update.clients {
            for st in &block.structs {
                match st {
                    YjsStruct::Item(item) => {
                        total_items += 1;
                        if total_items > MAX_MATERIALIZED_ITEMS {
                            return Err(());
                        }
                        if let ItemContent::Deleted(len) = item.content {
                            let end = item.id.clock.checked_add(len).ok_or(())?;
                            raw_deleted
                                .entry(item.id.client)
                                .or_default()
                                .push((item.id.clock, end));
                        }
                        if let ItemContent::Type(ty) = &item.content {
                            nested_kinds.insert(id_key(item.id), ty.clone());
                        }
                        items_by_client.entry(block.client).or_default().push(item);
                    }
                    YjsStruct::Gc { id, len } => {
                        let end = id.clock.checked_add(*len).ok_or(())?;
                        raw_deleted.entry(id.client).or_default().push((id.clock, end));
                    }
                    YjsStruct::Skip { .. } => {}
                }
            }
        }
        for list in items_by_client.values_mut() {
            list.sort_by_key(|it| it.id.clock);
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
        Ok(Self {
            items_by_client,
            deleted_ranges,
            nested_kinds,
        })
    }

    fn find_item_covering(&self, id: YjsId) -> Option<&'a YjsItem> {
        let items = self.items_by_client.get(&id.client)?;
        let pos = items.partition_point(|it| it.id.clock <= id.clock);
        let item = *items.get(pos.checked_sub(1)?)?;
        let end = item.id.clock.saturating_add(item.len());
        (id.clock < end).then_some(item)
    }

    fn is_clock_deleted(&self, client: u64, clock: u64) -> bool {
        let Some(ranges) = self.deleted_ranges.get(&client) else {
            return false;
        };
        let pos = ranges.partition_point(|&(rs, _)| rs <= clock);
        pos > 0 && ranges[pos - 1].1 > clock
    }

    fn is_range_fully_deleted(&self, client: u64, start: u64, len: u64) -> bool {
        let Some(ranges) = self.deleted_ranges.get(&client) else {
            return false;
        };
        let end = start.saturating_add(len);
        let pos = ranges.partition_point(|&(rs, _)| rs <= start);
        pos > 0 && ranges[pos - 1].1 >= end
    }

    fn range_has_any_delete(&self, client: u64, start: u64, len: u64) -> bool {
        let Some(ranges) = self.deleted_ranges.get(&client) else {
            return false;
        };
        let end = start.saturating_add(len);
        let pos = ranges.partition_point(|&(rs, _)| rs < end);
        pos > 0 && ranges[pos - 1].1 > start
    }

    fn resolve_direct_parent(&self, start: &'a YjsItem) -> Option<(ContainerRef, Option<&'a str>)> {
        let mut curr = start;
        let mut visited = BTreeSet::new();
        let mut inherit_sub = true;
        for _ in 0..MAX_PARENT_RESOLUTION_DEPTH {
            if !visited.insert((curr.id.client, curr.id.clock)) {
                return None;
            }
            if let Some(parent) = curr.parent.as_ref() {
                let container = match parent {
                    ItemParent::YKey(root) => ContainerRef::Root(root.clone()),
                    ItemParent::Id(pid) => ContainerRef::Nested(id_key(*pid)),
                };
                let key = if inherit_sub {
                    curr.parent_sub.as_deref()
                } else {
                    None
                };
                return Some((container, key));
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

    fn item_values(&self, item: &YjsItem) -> Result<Vec<YVal>, ()> {
        match &item.content {
            ItemContent::Deleted(_) => Ok(Vec::new()),
            ItemContent::Any(items) => Ok(items.iter().map(YVal::from_lib0).collect()),
            ItemContent::Json(items) => {
                let mut out = Vec::with_capacity(items.len());
                for raw in items {
                    out.push(YVal::from_json_str(raw).ok_or(())?);
                }
                Ok(out)
            }
            ItemContent::Type(YjsTypeRef::Map) => Ok(vec![YVal::YMap(item.id)]),
            ItemContent::Type(YjsTypeRef::Array) => Ok(vec![YVal::YArray(item.id)]),
            ItemContent::Type(_) => Ok(vec![YVal::OtherYType]),
            ItemContent::String(_)
            | ItemContent::Binary(_)
            | ItemContent::Embed(_)
            | ItemContent::Format { .. }
            | ItemContent::Doc { .. } => Ok(vec![YVal::NonJson]),
        }
    }

    fn materialize(&self) -> Result<MaterializedDoc, ()> {
        let mut map_groups: BTreeMap<(ContainerRef, String), Vec<&'a YjsItem>> = BTreeMap::new();
        let mut seq_groups: BTreeMap<ContainerRef, Vec<&'a YjsItem>> = BTreeMap::new();
        let mut root_has_map: BTreeSet<String> = BTreeSet::new();
        let mut root_has_seq: BTreeSet<String> = BTreeSet::new();
        let mut all_roots: BTreeSet<String> = BTreeSet::new();
        let mut invalid_nested: BTreeSet<(u64, u64)> = BTreeSet::new();

        for list in self.items_by_client.values() {
            for &item in list {
                let Some((container, key_opt)) = self.resolve_direct_parent(item) else {
                    return Err(());
                };
                match &container {
                    ContainerRef::Root(root_name) => {
                        all_roots.insert(root_name.clone());
                        if let Some(key) = key_opt {
                            root_has_map.insert(root_name.clone());
                            map_groups
                                .entry((container, key.to_owned()))
                                .or_default()
                                .push(item);
                        } else {
                            root_has_seq.insert(root_name.clone());
                            seq_groups.entry(container).or_default().push(item);
                        }
                    }
                    ContainerRef::Nested(pid) => {
                        let Some(ty) = self.nested_kinds.get(pid) else {
                            return Err(());
                        };
                        match (ty, key_opt) {
                            (YjsTypeRef::Map, Some(key)) => {
                                map_groups
                                    .entry((container, key.to_owned()))
                                    .or_default()
                                    .push(item);
                            }
                            (YjsTypeRef::Array, None) => {
                                seq_groups.entry(container).or_default().push(item);
                            }
                            _ => {
                                invalid_nested.insert(*pid);
                            }
                        }
                    }
                }
            }
        }

        let mut root_maps: BTreeMap<String, YMapData> = BTreeMap::new();
        let mut root_arrays: BTreeMap<String, YArrayData> = BTreeMap::new();
        let mut nested_maps: BTreeMap<(u64, u64), YMapData> = BTreeMap::new();
        let mut nested_arrays: BTreeMap<(u64, u64), YArrayData> = BTreeMap::new();

        for (&pid, ty) in &self.nested_kinds {
            match ty {
                YjsTypeRef::Map => {
                    nested_maps.entry(pid).or_default();
                }
                YjsTypeRef::Array => {
                    nested_arrays.entry(pid).or_default();
                }
                _ => {}
            }
        }

        for ((container, key), items) in map_groups {
            let nodes = self.build_nodes(&items, false)?;
            let ordered = yata_integrate(nodes)?;
            if let Some(winner) = ordered.last() {
                if !winner.deleted {
                    let Some(val) = winner.values.last().cloned() else {
                        return Err(());
                    };
                    match container {
                        ContainerRef::Root(root) => {
                            root_maps.entry(root).or_default().entries.insert(key, val);
                        }
                        ContainerRef::Nested(pid) => {
                            nested_maps.entry(pid).or_default().entries.insert(key, val);
                        }
                    }
                }
            }
        }

        for (container, items) in seq_groups {
            let nodes = self.build_nodes(&items, true)?;
            let ordered = yata_integrate(nodes)?;
            let mut live_items = Vec::new();
            for node in ordered {
                if !node.deleted {
                    live_items.extend(node.values);
                }
            }
            match container {
                ContainerRef::Root(root) => {
                    root_arrays.insert(root, YArrayData { items: live_items });
                }
                ContainerRef::Nested(pid) => {
                    nested_arrays.insert(pid, YArrayData { items: live_items });
                }
            }
        }

        let mut roots: BTreeMap<String, RootKind> = BTreeMap::new();
        for name in all_roots {
            let kind = match (root_has_map.contains(&name), root_has_seq.contains(&name)) {
                (true, false) => RootKind::Map(root_maps.remove(&name).unwrap_or_default()),
                (false, true) => RootKind::Array(root_arrays.remove(&name).unwrap_or_default()),
                _ => RootKind::MixedOrInvalid,
            };
            roots.insert(name, kind);
        }

        Ok(MaterializedDoc {
            roots,
            nested_maps,
            nested_arrays,
            invalid_nested,
        })
    }

    fn build_nodes(&self, items: &[&'a YjsItem], split_interior: bool) -> Result<Vec<SeqNode>, ()> {
        let mut split_clocks: BTreeMap<u64, BTreeSet<u64>> = BTreeMap::new();
        if split_interior {
            for &item in items {
                if let Some(orig) = item.origin {
                    split_clocks
                        .entry(orig.client)
                        .or_default()
                        .insert(orig.clock.saturating_add(1));
                }
                if let Some(rorig) = item.right_origin {
                    split_clocks
                        .entry(rorig.client)
                        .or_default()
                        .insert(rorig.clock);
                }
            }
        }

        let mut nodes = Vec::with_capacity(items.len());
        for &item in items {
            let len = item.len();
            let start = item.id.clock;
            let end = start.checked_add(len).ok_or(())?;
            let is_deleted_content = matches!(item.content, ItemContent::Deleted(_));
            let fully_deleted =
                is_deleted_content || self.is_range_fully_deleted(item.id.client, start, len);
            let partially_deleted = !fully_deleted
                && len > 1
                && self.range_has_any_delete(item.id.client, start, len);
            let has_interior_split = split_interior
                && len > 1
                && split_clocks
                    .get(&item.id.client)
                    .is_some_and(|set| set.range((start + 1)..end).next().is_some());

            if !partially_deleted && !has_interior_split {
                let values = if fully_deleted {
                    Vec::new()
                } else {
                    self.item_values(item)?
                };
                nodes.push(SeqNode {
                    id: item.id,
                    len,
                    origin: item.origin,
                    right_origin: item.right_origin,
                    values,
                    deleted: fully_deleted,
                });
                continue;
            }

            let values = if is_deleted_content {
                Vec::new()
            } else {
                self.item_values(item)?
            };
            if !is_deleted_content && values.len() as u64 != len {
                return Err(());
            }
            for offset in 0..len {
                let clock = start + offset;
                let deleted = is_deleted_content || self.is_clock_deleted(item.id.client, clock);
                let origin = if offset == 0 {
                    item.origin
                } else {
                    Some(YjsId {
                        client: item.id.client,
                        clock: clock - 1,
                    })
                };
                let right_origin = if offset + 1 == len {
                    item.right_origin
                } else {
                    None
                };
                nodes.push(SeqNode {
                    id: YjsId {
                        client: item.id.client,
                        clock,
                    },
                    len: 1,
                    origin,
                    right_origin,
                    values: if deleted {
                        Vec::new()
                    } else {
                        vec![values[offset as usize].clone()]
                    },
                    deleted,
                });
            }
        }
        Ok(nodes)
    }
}

/// `yjs@13.6.33` `Item.integrate`와 동등한 YATA 시퀀스 통합기.
fn yata_integrate(mut nodes: Vec<SeqNode>) -> Result<Vec<SeqNode>, ()> {
    if nodes.len() <= 1 {
        return Ok(nodes);
    }
    nodes.sort_by_key(|n| (n.id.client, n.id.clock));
    let mut is_pure_chain = nodes[0].origin.is_none() && nodes[0].right_origin.is_none();
    if is_pure_chain {
        for pair in nodes.windows(2) {
            if pair[1].origin != Some(pair[0].last_id()) || pair[1].right_origin.is_some() {
                is_pure_chain = false;
                break;
            }
        }
    }
    if is_pure_chain {
        return Ok(nodes);
    }

    let mut by_client: BTreeMap<u64, Vec<(u64, u64, YjsId)>> = BTreeMap::new();
    for node in &nodes {
        by_client.entry(node.id.client).or_default().push((
            node.id.clock,
            node.id.clock.saturating_add(node.len),
            node.id,
        ));
    }
    for list in by_client.values_mut() {
        list.sort_by_key(|&(s, _, _)| s);
    }
    let resolve_start = |target: YjsId| -> Option<YjsId> {
        let list = by_client.get(&target.client)?;
        let pos = list.partition_point(|&(s, _, _)| s <= target.clock);
        let &(s, e, start_id) = list.get(pos.checked_sub(1)?)?;
        (target.clock >= s && target.clock < e).then_some(start_id)
    };
    for node in &mut nodes {
        if let Some(orig) = node.origin {
            node.origin = Some(resolve_start(orig).ok_or(())?);
        }
        if let Some(rorig) = node.right_origin {
            node.right_origin = Some(resolve_start(rorig).ok_or(())?);
        }
    }

    let mut integrated: BTreeSet<(u64, u64)> = BTreeSet::new();
    let mut seq: Vec<SeqNode> = Vec::with_capacity(nodes.len());
    let mut remaining = nodes;
    while !remaining.is_empty() {
        let mut next_remaining = Vec::new();
        let mut progressed = false;
        for node in remaining {
            let orig_ready = node
                .origin
                .is_none_or(|o| integrated.contains(&(o.client, o.clock)));
            let rorig_ready = node
                .right_origin
                .is_none_or(|o| integrated.contains(&(o.client, o.clock)));
            if !orig_ready || !rorig_ready {
                next_remaining.push(node);
                continue;
            }
            progressed = true;
            let node_key = (node.id.client, node.id.clock);
            let left_idx = node
                .origin
                .and_then(|o| seq.iter().position(|s| s.id == o));
            let right_idx = node
                .right_origin
                .and_then(|r| seq.iter().position(|s| s.id == r));

            let mut insert_pos = left_idx.map(|i| i + 1).unwrap_or(0);
            let mut scan = insert_pos;
            let mut conflicting: BTreeSet<(u64, u64)> = BTreeSet::new();
            let mut before_origin: BTreeSet<(u64, u64)> = BTreeSet::new();
            while scan < seq.len() && Some(scan) != right_idx {
                let other = &seq[scan];
                let o_key = (other.id.client, other.id.clock);
                before_origin.insert(o_key);
                conflicting.insert(o_key);
                if other.origin == node.origin {
                    if other.id.client < node.id.client {
                        insert_pos = scan + 1;
                        conflicting.clear();
                    } else if other.right_origin == node.right_origin {
                        break;
                    }
                } else if let Some(o_orig) = other.origin {
                    let oo_key = (o_orig.client, o_orig.clock);
                    if before_origin.contains(&oo_key) {
                        if !conflicting.contains(&oo_key) {
                            insert_pos = scan + 1;
                            conflicting.clear();
                        }
                    } else {
                        break;
                    }
                } else {
                    break;
                }
                scan += 1;
            }
            seq.insert(insert_pos, node);
            integrated.insert(node_key);
        }
        if !progressed {
            return Err(());
        }
        remaining = next_remaining;
    }
    Ok(seq)
}
