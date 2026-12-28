#![forbid(unsafe_code)]
//! Yjs v1 업데이트에서 루트·중첩 `Y.Map`을 YATA LWW 규칙으로 구체화하는 내부 뷰.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::MAX_SAFE_INT_F64;
use crate::realtime::sio::pg17_crdt_guards::DocIndex;
use crate::realtime::sio::room_types::utf16_len;
use crate::realtime::yjs_protocol_v1::{
    ItemContent, ItemParent, Lib0Any, YjsId, YjsItem, YjsTypeRef,
};

const MAX_PARENT_RESOLUTION_DEPTH: usize = 64;
const STUDIO_CRDT_JSON_MAX_DEPTH: usize = 10;
const STUDIO_CRDT_JSON_MAX_ENTRIES: usize = 4_096;
const STUDIO_CRDT_JSON_MAX_STRING_UTF16: usize = 64 * 1_024;

/// Yjs `ItemContent`에서 변환된 값. `Undefined`/`-0.0`/`NaN`/객체 키 순서를 손실 없이 유지한다.
#[derive(Debug, Clone)]
pub(super) enum YVal {
    Undefined,
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<YVal>),
    Obj(Vec<(String, YVal)>),
    NonJson,
}

impl YVal {
    pub(super) fn from_item_content(content: &ItemContent) -> Self {
        match content {
            ItemContent::Any(items) if items.len() == 1 => Self::from_any(&items[0]),
            ItemContent::Json(items) if items.len() == 1 => {
                if items[0] == "undefined" {
                    Self::Undefined
                } else {
                    match serde_json::from_str::<Value>(&items[0]) {
                        Ok(val) => Self::from_json(val),
                        Err(_) => Self::NonJson,
                    }
                }
            }
            _ => Self::NonJson,
        }
    }

    pub(super) fn from_any(val: &Lib0Any) -> Self {
        match val {
            Lib0Any::Undefined => Self::Undefined,
            Lib0Any::Null => Self::Null,
            Lib0Any::Bool(b) => Self::Bool(*b),
            Lib0Any::Int {
                negative,
                magnitude,
            } => {
                let n = *magnitude as f64;
                Self::Num(if *negative { -n } else { n })
            }
            Lib0Any::Float32(bits) => Self::Num(f64::from(f32::from_bits(*bits))),
            Lib0Any::Float64(bits) => Self::Num(f64::from_bits(*bits)),
            Lib0Any::String(s) => Self::Str(s.clone()),
            Lib0Any::Array(items) => Self::Arr(items.iter().map(Self::from_any).collect()),
            Lib0Any::Object(entries) => {
                let mut deduped: Vec<(String, YVal)> = Vec::with_capacity(entries.len());
                for (k, v) in entries {
                    let converted = Self::from_any(v);
                    if let Some((_, existing)) = deduped.iter_mut().find(|(ek, _)| ek == k) {
                        *existing = converted;
                    } else {
                        deduped.push((k.clone(), converted));
                    }
                }
                Self::Obj(deduped)
            }
            Lib0Any::BigInt64(_) | Lib0Any::Bytes(_) => Self::NonJson,
        }
    }

    pub(super) fn from_json(val: Value) -> Self {
        match val {
            Value::Null => Self::Null,
            Value::Bool(b) => Self::Bool(b),
            Value::Number(n) => n.as_f64().map_or(Self::NonJson, Self::Num),
            Value::String(s) => Self::Str(s),
            Value::Array(items) => Self::Arr(items.into_iter().map(Self::from_json).collect()),
            Value::Object(map) => Self::Obj(
                map.into_iter()
                    .map(|(k, v)| (k, Self::from_json(v)))
                    .collect(),
            ),
        }
    }

    pub(super) fn as_str(&self) -> Option<&str> {
        match self {
            Self::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub(super) fn as_bool(&self) -> Option<bool> {
        match self {
            Self::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub(super) fn as_finite_f64(&self) -> Option<f64> {
        match self {
            Self::Num(f) if f.is_finite() => Some(*f),
            _ => None,
        }
    }

    pub(super) fn as_safe_u64(&self) -> Option<u64> {
        let f = self.as_finite_f64()?;
        if f >= 0.0 && f.fract() == 0.0 && f <= MAX_SAFE_INT_F64 {
            Some(f as u64)
        } else {
            None
        }
    }

    pub(super) fn as_safe_i64(&self) -> Option<i64> {
        let f = self.as_finite_f64()?;
        if f.fract() == 0.0 && f.abs() <= MAX_SAFE_INT_F64 {
            Some(f as i64)
        } else {
            None
        }
    }

    pub(super) fn as_obj(&self) -> Option<&[(String, YVal)]> {
        match self {
            Self::Obj(entries) => Some(entries.as_slice()),
            _ => None,
        }
    }

    pub(super) fn obj_get(&self, key: &str) -> Option<&YVal> {
        self.as_obj()?
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v)
    }

    pub(super) fn js_strict_eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Undefined, Self::Undefined) | (Self::Null, Self::Null) => true,
            (Self::Bool(a), Self::Bool(b)) => a == b,
            (Self::Num(a), Self::Num(b)) => a == b,
            (Self::Str(a), Self::Str(b)) => a == b,
            _ => false,
        }
    }

    pub(super) fn to_json_value(&self) -> Option<Value> {
        match self {
            Self::Null => Some(Value::Null),
            Self::Bool(b) => Some(Value::Bool(*b)),
            Self::Num(f) => {
                if !f.is_finite() {
                    return None;
                }
                if *f == 0.0 {
                    Some(Value::Number(serde_json::Number::from(0u64)))
                } else if f.fract() == 0.0 && f.abs() <= MAX_SAFE_INT_F64 {
                    if *f >= 0.0 {
                        Some(Value::Number(serde_json::Number::from(*f as u64)))
                    } else {
                        Some(Value::Number(serde_json::Number::from(*f as i64)))
                    }
                } else {
                    serde_json::Number::from_f64(*f).map(Value::Number)
                }
            }
            Self::Str(s) => Some(Value::String(s.clone())),
            Self::Arr(items) => {
                let mut out = Vec::with_capacity(items.len());
                for item in items {
                    out.push(item.to_json_value()?);
                }
                Some(Value::Array(out))
            }
            Self::Obj(entries) => {
                let mut map = serde_json::Map::with_capacity(entries.len());
                for (k, v) in entries {
                    map.insert(k.clone(), v.to_json_value()?);
                }
                Some(Value::Object(map))
            }
            Self::Undefined | Self::NonJson => None,
        }
    }

    pub(super) fn is_bounded_json(&self) -> bool {
        let mut entries = 0usize;
        self.check_bounded_json(0, &mut entries)
    }

    fn check_bounded_json(&self, depth: usize, entries: &mut usize) -> bool {
        *entries += 1;
        if depth > STUDIO_CRDT_JSON_MAX_DEPTH || *entries > STUDIO_CRDT_JSON_MAX_ENTRIES {
            return false;
        }
        match self {
            Self::Null | Self::Bool(_) => true,
            Self::Num(f) => f.is_finite(),
            Self::Str(s) => utf16_len(s) <= STUDIO_CRDT_JSON_MAX_STRING_UTF16 && !s.contains('\0'),
            Self::Arr(items) => items
                .iter()
                .all(|item| item.check_bounded_json(depth + 1, entries)),
            Self::Obj(pairs) => pairs.iter().all(|(k, v)| {
                let klen = utf16_len(k);
                (1..=512).contains(&klen)
                    && !k.contains('\0')
                    && v.check_bounded_json(depth + 1, entries)
            }),
            Self::Undefined | Self::NonJson => false,
        }
    }
}

pub(super) enum RootMapState<'a> {
    Absent,
    WrongType,
    Map(BTreeMap<&'a str, &'a YjsItem>),
}

pub(super) struct YDocMaps<'a> {
    roots: BTreeMap<&'a str, RootBucket<'a>>,
    nested_maps: BTreeMap<(u64, u64), BTreeMap<&'a str, &'a YjsItem>>,
}

struct RootBucket<'a> {
    has_non_map_item: bool,
    live_entries: BTreeMap<&'a str, &'a YjsItem>,
    all_live_by_key: BTreeMap<&'a str, Vec<&'a YjsItem>>,
}

impl<'a> YDocMaps<'a> {
    pub(super) fn build(index: &DocIndex<'a>) -> Self {
        let mut root_raw: BTreeMap<&'a str, (bool, BTreeMap<&'a str, Vec<&'a YjsItem>>)> =
            BTreeMap::new();
        let mut nested_raw: BTreeMap<(u64, u64), BTreeMap<&'a str, Vec<&'a YjsItem>>> =
            BTreeMap::new();

        for item in index.items_iter() {
            let Some((parent, key)) = resolve_direct_parent(index, item) else {
                continue;
            };
            match parent {
                ItemParent::YKey(root) => {
                    let entry = root_raw
                        .entry(root.as_str())
                        .or_insert_with(|| (false, BTreeMap::new()));
                    match key {
                        Some(k) => entry.1.entry(k).or_default().push(item),
                        None => entry.0 = true,
                    }
                }
                ItemParent::Id(pid) => {
                    if let Some(k) = key {
                        nested_raw
                            .entry((pid.client, pid.clock))
                            .or_default()
                            .entry(k)
                            .or_default()
                            .push(item);
                    }
                }
            }
        }

        let mut roots = BTreeMap::new();
        for (root, (has_non_map_item, keys)) in root_raw {
            let mut live_entries = BTreeMap::new();
            let mut all_live_by_key = BTreeMap::new();
            for (k, items) in keys {
                let live: Vec<&'a YjsItem> = items
                    .iter()
                    .copied()
                    .filter(|it| !index.is_item_deleted(it))
                    .collect();
                if !live.is_empty() {
                    all_live_by_key.insert(k, live);
                }
                if let Some(winner) = resolve_yata_map_winner(index, &items) {
                    live_entries.insert(k, winner);
                }
            }
            roots.insert(
                root,
                RootBucket {
                    has_non_map_item,
                    live_entries,
                    all_live_by_key,
                },
            );
        }

        let mut nested_maps = BTreeMap::new();
        for (pid, keys) in nested_raw {
            let mut live_entries = BTreeMap::new();
            for (k, items) in keys {
                if let Some(winner) = resolve_yata_map_winner(index, &items) {
                    live_entries.insert(k, winner);
                }
            }
            nested_maps.insert(pid, live_entries);
        }

        Self { roots, nested_maps }
    }

    pub(super) fn root_names(&self) -> impl Iterator<Item = &'a str> + '_ {
        self.roots.keys().copied()
    }

    pub(super) fn materialize_map_root(&self, name: &str) -> RootMapState<'a> {
        let Some(bucket) = self.roots.get(name) else {
            return RootMapState::Absent;
        };
        if bucket.has_non_map_item {
            return RootMapState::WrongType;
        }
        RootMapState::Map(bucket.live_entries.clone())
    }

    pub(super) fn root_has_live_conflict_values(
        &self,
        name: &str,
        extract: impl Fn(&ItemContent) -> Option<String>,
    ) -> bool {
        let Some(bucket) = self.roots.get(name) else {
            return false;
        };
        for items in bucket.all_live_by_key.values() {
            if items.len() <= 1 {
                continue;
            }
            let Some(first) = extract(&items[0].content) else {
                return true;
            };
            if items[1..]
                .iter()
                .any(|it| extract(&it.content).as_ref() != Some(&first))
            {
                return true;
            }
        }
        false
    }

    pub(super) fn nested_map_for_item(
        &self,
        item: &'a YjsItem,
    ) -> Option<&BTreeMap<&'a str, &'a YjsItem>> {
        if !matches!(item.content, ItemContent::Type(YjsTypeRef::Map)) {
            return None;
        }
        self.nested_maps.get(&(item.id.client, item.id.clock))
    }
}

fn resolve_direct_parent<'a>(
    index: &DocIndex<'a>,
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
        let neighbor = index.find_item_covering(neighbor_id)?;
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

/// `yjs@13.6.33` `Item.integrate` YATA 순서에 따라 단일 `Y.Map` 키의 최종 우측 승리 항목을 결정한다.
fn resolve_yata_map_winner<'a>(
    index: &DocIndex<'a>,
    items: &[&'a YjsItem],
) -> Option<&'a YjsItem> {
    if items.is_empty() {
        return None;
    }
    if items.len() == 1 {
        let item = items[0];
        return (!index.is_item_deleted(item)).then_some(item);
    }

    let id_set: BTreeSet<(u64, u64)> = items.iter().map(|it| (it.id.client, it.id.clock)).collect();
    let mut pending: Vec<&'a YjsItem> = items.to_vec();
    pending.sort_by_key(|it| (it.id.client, it.id.clock));
    let mut list: Vec<&'a YjsItem> = Vec::with_capacity(items.len());
    let mut placed: BTreeSet<(u64, u64)> = BTreeSet::new();

    while !pending.is_empty() {
        let ready_idx = pending
            .iter()
            .position(|it| {
                let left_ready = it.origin.is_none_or(|o| {
                    !id_set.contains(&(o.client, o.clock)) || placed.contains(&(o.client, o.clock))
                });
                let right_ready = it.right_origin.is_none_or(|r| {
                    !id_set.contains(&(r.client, r.clock)) || placed.contains(&(r.client, r.clock))
                });
                left_ready && right_ready
            })
            .unwrap_or(0);
        let item = pending.remove(ready_idx);
        insert_yata(&mut list, item);
        placed.insert((item.id.client, item.id.clock));
    }

    let rightmost = *list.last()?;
    (!index.is_item_deleted(rightmost)).then_some(rightmost)
}

fn pos_in_list(list: &[&YjsItem], id: YjsId) -> Option<usize> {
    list.iter().position(|it| it.id == id)
}

fn insert_yata<'a>(list: &mut Vec<&'a YjsItem>, item: &'a YjsItem) {
    let left_origin_idx = item.origin.and_then(|id| pos_in_list(list, id));
    let right_origin_opt = item.right_origin.and_then(|id| pos_in_list(list, id));
    let right_bound = right_origin_opt.unwrap_or(list.len());

    let mut left = left_origin_idx;
    let mut o_idx = left.map_or(0, |i| i + 1);
    let mut conflicting: BTreeSet<(u64, u64)> = BTreeSet::new();
    let mut items_before_origin: BTreeSet<(u64, u64)> = BTreeSet::new();

    while o_idx < right_bound {
        let o = list[o_idx];
        items_before_origin.insert((o.id.client, o.id.clock));
        conflicting.insert((o.id.client, o.id.clock));
        let o_origin = o.origin.and_then(|id| pos_in_list(list, id));
        let o_right_origin = o.right_origin.and_then(|id| pos_in_list(list, id));
        if o_origin == left_origin_idx {
            if o.id.client < item.id.client
                || (o.id.client == item.id.client && o.id.clock < item.id.clock)
            {
                left = Some(o_idx);
                conflicting.clear();
            } else if o_right_origin == right_origin_opt {
                break;
            }
        } else if o_origin
            .is_some_and(|oid| items_before_origin.contains(&(list[oid].id.client, list[oid].id.clock)))
        {
            if !o_origin
                .is_some_and(|oid| conflicting.contains(&(list[oid].id.client, list[oid].id.clock)))
            {
                left = Some(o_idx);
                conflicting.clear();
            }
        } else {
            break;
        }
        o_idx += 1;
    }
    let insert_at = left.map_or(0, |i| i + 1);
    list.insert(insert_at, item);
}
