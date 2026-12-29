#![forbid(unsafe_code)]
//! 제한 편집(`studio-scoped-write`) 식별자·기하 클립·합성 폴더·렌더 의존성 순수 계산기.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::pg_rw::PgRwError;

pub const RENDER_NODE_PREFIX: &str = "@render-";
const STUDIO_COMPOSITE_PATH_MAX_DEPTH: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScopedWriteDeniedCode {
    Scope,
    Context,
    Policy,
    Ambiguous,
    Unresolved,
}

impl ScopedWriteDeniedCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Scope => "scope",
            Self::Context => "context",
            Self::Policy => "policy",
            Self::Ambiguous => "ambiguous",
            Self::Unresolved => "unresolved",
        }
    }

    pub fn full_code(self) -> String {
        format!("studio_scoped_{}", self.as_str())
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Scope => "담당 범위 밖의 원고나 공용 설정은 변경할 수 없어요.",
            Self::Context => "새 요소의 담당 위치와 현재 편집 정책을 다시 확인하세요.",
            Self::Policy => "편집 배정이나 정책이 변경됐어요. 초안을 보존하고 현재 권한을 다시 확인하세요.",
            Self::Ambiguous => "원고의 명시적 귀속이나 효과 범위를 확인할 수 없어요. 제작 관리자에게 범위 연결을 요청하세요.",
            Self::Unresolved => "아직 병합되지 않은 변경이 있어요. 초안을 보존하고 최신 원고와 동기화한 뒤 다시 전송하세요.",
        }
    }

    pub fn into_pg_error(self) -> PgRwError {
        PgRwError::Forbidden(self.message().to_string())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedEntityIdentity {
    pub kind: String,
    pub id: String,
    pub page_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScopedEntityState {
    pub kind: String,
    pub id: String,
    pub page_id: String,
    pub layer_id: String,
    pub value: Value,
    pub deleted: bool,
    pub raw: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct ScopedDocumentState {
    pub entities: BTreeMap<String, ScopedEntityState>,
    pub entity_order: BTreeMap<String, Vec<String>>,
    pub page_properties: BTreeMap<String, Value>,
    pub page_order: Vec<String>,
    pub global_properties: Value,
    pub surface_references: BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone)]
pub struct ParsedScopedTarget {
    pub id: String,
    pub page_id: String,
    pub frame_id: Option<String>,
    pub layer_id: Option<String>,
    pub entities: Vec<(String, String)>,
}

impl ParsedScopedTarget {
    pub fn from_value(value: &Value) -> Option<Self> {
        let def = value.get("definition")?.as_object()?;
        let id = def.get("id")?.as_str()?.to_string();
        let page_id = def.get("pageId")?.as_str()?.to_string();
        let frame_id = match def.get("frameId") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => Some(s.clone()),
            _ => return None,
        };
        let layer_id = match def.get("layerId") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => Some(s.clone()),
            _ => return None,
        };
        let mut entities = Vec::new();
        if let Some(arr) = def.get("entities").and_then(Value::as_array) {
            for item in arr {
                let kind = item.get("kind")?.as_str()?.to_string();
                let eid = item.get("id")?.as_str()?.to_string();
                entities.push((kind, eid));
            }
        }
        Some(Self {
            id,
            page_id,
            frame_id,
            layer_id,
            entities,
        })
    }
}

pub fn is_scoped_bounded_id(value: &str) -> bool {
    let b = value.as_bytes();
    if b.is_empty() || b.len() > 160 || !b[0].is_ascii_alphanumeric() {
        return false;
    }
    b[1..]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
}

pub fn projection_group_key(page_id: &str, id: &str) -> Result<String, ScopedWriteDeniedCode> {
    if page_id.is_empty() || id.is_empty() || id == "page-root" {
        return Err(ScopedWriteDeniedCode::Context);
    }
    Ok(format!("{}:{}{}:{}", page_id.len(), page_id, id.len(), id))
}

pub fn scoped_entity_key(
    kind: &str,
    id: &str,
    page_id: Option<&str>,
) -> Result<String, ScopedWriteDeniedCode> {
    if kind != "group" {
        return Ok(format!("{kind}:{id}"));
    }
    let pid = page_id.ok_or(ScopedWriteDeniedCode::Context)?;
    Ok(format!("group:{}", projection_group_key(pid, id)?))
}

pub fn scoped_entity_identity(key: &str) -> Option<ScopedEntityIdentity> {
    let sep = key.find(':')?;
    let kind = &key[..sep];
    let encoded = &key[sep + 1..];
    if matches!(kind, "element" | "stroke" | "surface") {
        return is_scoped_bounded_id(encoded).then(|| ScopedEntityIdentity {
            kind: kind.to_string(),
            id: encoded.to_string(),
            page_id: None,
        });
    }
    if kind != "group" {
        return None;
    }
    let first = encoded.find(':')?;
    if first < 1 {
        return None;
    }
    let page_len: usize = encoded[..first].parse().ok()?;
    if !(1..=160).contains(&page_len) {
        return None;
    }
    let page_start = first + 1;
    let page_end = page_start.checked_add(page_len)?;
    if page_end > encoded.len() || !encoded.is_char_boundary(page_end) {
        return None;
    }
    let page_id = &encoded[page_start..page_end];
    let rest = &encoded[page_end..];
    let second = rest.find(':')?;
    if second < 1 {
        return None;
    }
    let id_len: usize = rest[..second].parse().ok()?;
    let id = &rest[second + 1..];
    if id_len != id.len()
        || !is_scoped_bounded_id(page_id)
        || !is_scoped_bounded_id(id)
        || id == "page-root"
    {
        return None;
    }
    let reconstructed = scoped_entity_key("group", id, Some(page_id)).ok()?;
    (reconstructed == key).then(|| ScopedEntityIdentity {
        kind: "group".to_string(),
        id: id.to_string(),
        page_id: Some(page_id.to_string()),
    })
}

pub fn is_valid_composite_folder_id(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 64
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}

fn is_valid_composite_blend_mode(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 32
        && b[0].is_ascii_lowercase()
        && b[1..].iter().all(|c| c.is_ascii_lowercase() || *c == b'-')
}

pub fn is_studio_composite_path(value: Option<&Value>) -> bool {
    let Some(arr) = value.and_then(Value::as_array) else {
        return false;
    };
    if arr.is_empty() || arr.len() > STUDIO_COMPOSITE_PATH_MAX_DEPTH {
        return false;
    }
    let mut seen = std::collections::BTreeSet::new();
    for entry in arr {
        let Some(obj) = entry.as_object() else {
            return false;
        };
        let Some(id) = obj.get("id").and_then(Value::as_str) else {
            return false;
        };
        if !is_valid_composite_folder_id(id) || !seen.insert(id) {
            return false;
        }
        for (k, v) in obj {
            let ok = match k.as_str() {
                "id" => true,
                "blendMode" => v.as_str().is_some_and(is_valid_composite_blend_mode),
                "opacity" => v.as_f64().is_some_and(|n| (0.0..=1.0).contains(&n)),
                "clipBelow" => v.is_boolean(),
                _ => false,
            };
            if !ok {
                return false;
            }
        }
    }
    true
}

#[derive(Debug, Clone, Copy)]
struct Bounds {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

fn finite_num(val: Option<&Value>) -> Option<f64> {
    val.and_then(Value::as_f64).filter(|n| n.is_finite())
}

fn element_bounds(value: &Value) -> Option<Bounds> {
    let obj = value.as_object()?;
    let ty = obj.get("type").and_then(Value::as_str)?;
    if ty == "draw" {
        let pts = obj.get("points").and_then(Value::as_array)?;
        if pts.len() < 2 || pts.len() % 2 != 0 {
            return None;
        }
        let (mut min_x, mut min_y) = (f64::INFINITY, f64::INFINITY);
        let (mut max_x, mut max_y) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        for chunk in pts.as_chunks::<2>().0 {
            let px = chunk[0].as_f64().filter(|n| n.is_finite())?;
            let py = chunk[1].as_f64().filter(|n| n.is_finite())?;
            min_x = min_x.min(px);
            min_y = min_y.min(py);
            max_x = max_x.max(px);
            max_y = max_y.max(py);
        }
        return Some(Bounds {
            x: min_x,
            y: min_y,
            w: max_x - min_x,
            h: max_y - min_y,
        });
    }
    let x = finite_num(obj.get("x"))?;
    let y = finite_num(obj.get("y"))?;
    if ty == "text" {
        let w = finite_num(obj.get("width")).filter(|n| *n >= 0.0)?;
        let fs = finite_num(obj.get("fontSize")).filter(|n| *n >= 0.0)?;
        return Some(Bounds {
            x,
            y,
            w,
            h: fs * 1.4,
        });
    }
    if ty == "sticker" {
        let fs = finite_num(obj.get("fontSize")).filter(|n| *n >= 0.0)?;
        return Some(Bounds { x, y, w: fs, h: fs });
    }
    let w = finite_num(obj.get("width")).filter(|n| *n >= 0.0)?;
    let h = finite_num(obj.get("height")).filter(|n| *n >= 0.0)?;
    Some(Bounds { x, y, w, h })
}

pub fn has_valid_frame_clip(value: &Value) -> bool {
    let Some(bounds) = element_bounds(value) else {
        return false;
    };
    if !(bounds.x.is_finite()
        && bounds.y.is_finite()
        && bounds.w.is_finite()
        && bounds.h.is_finite()
        && (bounds.x + bounds.w).is_finite()
        && (bounds.y + bounds.h).is_finite()
        && bounds.w > 0.0
        && bounds.h > 0.0)
    {
        return false;
    }
    match value.get("points") {
        None => true,
        Some(v) => {
            let Some(pts) = v.as_array() else {
                return false;
            };
            if pts.is_empty() {
                return true;
            }
            if pts.len() < 6 || pts.len() > 8192 || pts.len() % 2 != 0 {
                return false;
            }
            pts.iter().enumerate().all(|(idx, item)| {
                item.as_f64().is_some_and(|n| {
                    n.is_finite() && (n + if idx % 2 == 1 { bounds.y } else { bounds.x }).is_finite()
                })
            })
        }
    }
}

pub fn has_verified_frame_clip(
    entity: &ScopedEntityState,
    target: &ParsedScopedTarget,
    state: &ScopedDocumentState,
) -> bool {
    let obj = entity.value.as_object();
    let ty = obj.and_then(|o| o.get("type")).and_then(Value::as_str);
    let has_adj = obj.is_some_and(|o| o.contains_key("adjustmentLayer"));
    if (target.frame_id.is_some() || target.layer_id.is_some())
        && (ty == Some("adjustment") || has_adj)
    {
        return false;
    }
    let Some(frame_id) = target.frame_id.as_deref() else {
        return true;
    };
    if entity.kind == "group" {
        return true;
    }
    if entity.kind == "surface" {
        let Some(refs) = state.surface_references.get(&entity.id) else {
            return false;
        };
        return !refs.is_empty()
            && refs.iter().all(|key| {
                state.entities.get(key).is_some_and(|r| {
                    (r.kind == "element" || r.kind == "stroke")
                        && has_verified_frame_clip(r, target, state)
                })
            });
    }
    let is_hidden_no_clip = obj.is_some_and(|o| o.get("noClip").and_then(Value::as_bool) == Some(true));
    if ty == Some("frame") || is_hidden_no_clip {
        return false;
    }
    if let Some(clip_val) = obj.and_then(|o| o.get("frameClipId")) {
        if clip_val.as_str() != Some(frame_id) {
            return false;
        }
        let fkey = format!("element:{frame_id}");
        return state.entities.get(&fkey).is_some_and(|frame| {
            frame.page_id == entity.page_id
                && frame.value.get("type").and_then(Value::as_str) == Some("frame")
                && !frame.deleted
                && frame.value.get("hidden").and_then(Value::as_bool) != Some(true)
                && has_valid_frame_clip(&frame.value)
        });
    }
    let Some(bounds) = element_bounds(&entity.value) else {
        return false;
    };
    let cx = bounds.x + bounds.w / 2.0;
    let cy = bounds.y + bounds.h / 2.0;
    let mut selected: Option<&str> = None;
    let mut best_area = f64::INFINITY;
    for candidate in state.entities.values() {
        if candidate.page_id != entity.page_id
            || candidate.deleted
            || candidate.value.get("type").and_then(Value::as_str) != Some("frame")
            || candidate.value.get("hidden").and_then(Value::as_bool) == Some(true)
        {
            continue;
        }
        let Some(frame) = element_bounds(&candidate.value) else {
            continue;
        };
        if frame.w <= 0.0
            || frame.h <= 0.0
            || cx < frame.x
            || cx > frame.x + frame.w
            || cy < frame.y
            || cy > frame.y + frame.h
            || bounds.w > frame.w * 1.4
            || bounds.h > frame.h * 1.4
        {
            continue;
        }
        let area = frame.w * frame.h;
        if area < best_area {
            best_area = area;
            selected = Some(candidate.id.as_str());
        }
    }
    if selected != Some(frame_id) {
        return false;
    }
    let fkey = format!("element:{frame_id}");
    state
        .entities
        .get(&fkey)
        .is_some_and(|frame| has_valid_frame_clip(&frame.value))
}

pub fn matches_target(
    entity: &ScopedEntityState,
    target: &ParsedScopedTarget,
    state: &ScopedDocumentState,
) -> bool {
    entity.page_id == target.page_id
        && target
            .layer_id
            .as_deref()
            .is_none_or(|lid| entity.layer_id == lid)
        && has_verified_frame_clip(entity, target, state)
}

pub fn studio_scoped_entity_touches_target(
    entity: &ScopedEntityState,
    target: &ParsedScopedTarget,
    state: &ScopedDocumentState,
) -> bool {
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
    entity.kind != "group" && matches_target(entity, target, state)
}

pub fn is_clipped_to_below(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    if obj.get("type").and_then(Value::as_str) == Some("adjustment") {
        return obj.get("clipToBelow").and_then(Value::as_bool) == Some(true);
    }
    match obj.get("clipBelow") {
        Some(Value::Bool(b)) => *b,
        Some(Value::Null) | None => {
            obj.get("adjustmentLayer")
                .and_then(Value::as_object)
                .and_then(|a| a.get("scope"))
                .and_then(Value::as_str)
                == Some("clip-previous")
        }
        Some(_) => true,
    }
}

fn composite_path_of<'a>(
    state: &'a ScopedDocumentState,
    entity: &ScopedEntityState,
) -> Option<&'a [Value]> {
    if entity.layer_id == "page-root" {
        return None;
    }
    let gkey = scoped_entity_key("group", &entity.layer_id, Some(&entity.page_id)).ok()?;
    let group = state.entities.get(&gkey)?;
    if group.deleted {
        return None;
    }
    let path = group.value.get("compositePath")?;
    is_studio_composite_path(Some(path)).then(|| path.as_array().map(Vec::as_slice)).flatten()
}

#[derive(Clone)]
struct ClipNode {
    is_folder: bool,
    folder_id: String,
    folder_clip_below: bool,
    index: usize,
    first: usize,
    last: usize,
    base: Option<usize>,
    parent: Option<usize>,
}

struct ClipItemMeta {
    base: Option<usize>,
    below: Option<usize>,
    parent: Option<usize>,
}

pub fn render_dependencies(state: &ScopedDocumentState) -> BTreeMap<String, Vec<String>> {
    let mut deps: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (order_key, order) in &state.entity_order {
        if !order_key.ends_with(":elements") {
            continue;
        }
        let mut nodes: Vec<ClipNode> = Vec::new();
        let mut roots: Vec<usize> = Vec::new();
        let mut open: Vec<usize> = Vec::new();
        let mut item_metas: Vec<ClipItemMeta> = Vec::with_capacity(order.len());
        let mut item_clipped: Vec<bool> = Vec::with_capacity(order.len());
        let mut item_groups: Vec<Option<&str>> = Vec::with_capacity(order.len());

        for (index, key) in order.iter().enumerate() {
            let entity = state.entities.get(key);
            let clipped = entity.is_some_and(|e| is_clipped_to_below(&e.value));
            let group_id = entity.map(|e| e.layer_id.as_str());
            item_clipped.push(clipped);
            item_groups.push(group_id);
            let path = entity.and_then(|e| composite_path_of(state, e)).unwrap_or(&[]);

            let mut shared = 0;
            while shared < open.len() && shared < path.len() {
                let fid = path[shared].get("id").and_then(Value::as_str).unwrap_or("");
                if nodes[open[shared]].folder_id == fid {
                    shared += 1;
                } else {
                    break;
                }
            }
            open.truncate(shared);
            // Track sibling chain via `below` directly:
            for folder_val in &path[shared..] {
                let fid = folder_val
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let fclip = folder_val.get("clipBelow").and_then(Value::as_bool) == Some(true);
                let parent = open.last().copied();
                let below = last_sibling(parent, &roots, &nodes);
                let base = compute_base(fclip, None, below, &nodes, &item_clipped, &item_groups);
                let nid = nodes.len();
                nodes.push(ClipNode {
                    is_folder: true,
                    folder_id: fid,
                    folder_clip_below: fclip,
                    index,
                    first: index,
                    last: index,
                    base,
                    parent,
                });
                if parent.is_none() {
                    roots.push(nid);
                }
                open.push(nid);
            }
            let parent = open.last().copied();
            let below = last_sibling(parent, &roots, &nodes);
            let base = compute_base(
                clipped,
                Some(group_id),
                below,
                &nodes,
                &item_clipped,
                &item_groups,
            );
            let nid = nodes.len();
            nodes.push(ClipNode {
                is_folder: false,
                folder_id: String::new(),
                folder_clip_below: false,
                index,
                first: index,
                last: index,
                base,
                parent,
            });
            if parent.is_none() {
                roots.push(nid);
            }
            item_metas.push(ClipItemMeta { base, below, parent });
            for &open_id in &open {
                nodes[open_id].last = index;
            }
        }

        let node_key = |nid: Option<usize>, deps: &mut BTreeMap<String, Vec<String>>| -> Vec<String> {
            let Some(id) = nid else { return Vec::new() };
            let n = &nodes[id];
            if !n.is_folder {
                return vec![order[n.index].clone()];
            }
            let key = format!("{RENDER_NODE_PREFIX}folder:{}:{}", n.folder_id, order[n.first]);
            deps.entry(key.clone())
                .or_insert_with(|| order[n.first..=n.last].to_vec());
            vec![key]
        };

        for (index, key) in order.iter().enumerate() {
            let Some(element) = state.entities.get(key) else {
                continue;
            };
            let meta = &item_metas[index];
            let prefix = format!("{RENDER_NODE_PREFIX}prefix:{order_key}:{index}");
            let prev_prefix = format!("{RENDER_NODE_PREFIX}prefix:{order_key}:{}", index as isize - 1);
            if index > 0 {
                deps.insert(prefix, vec![prev_prefix.clone(), key.clone()]);
            } else {
                deps.insert(prefix, vec![key.clone()]);
            }
            let is_adj = element.value.get("type").and_then(Value::as_str) == Some("adjustment")
                || element
                    .value
                    .as_object()
                    .is_some_and(|o| o.contains_key("adjustmentLayer"));
            let mut read = if is_adj {
                if is_clipped_to_below(&element.value) {
                    node_key(meta.below, &mut deps)
                } else if index > 0 {
                    vec![prev_prefix]
                } else {
                    Vec::new()
                }
            } else {
                node_key(meta.base, &mut deps)
            };
            let mut cur_folder = meta.parent;
            while let Some(fid) = cur_folder {
                read.extend(node_key(nodes[fid].base, &mut deps));
                cur_folder = nodes[fid].parent;
            }
            if !read.is_empty() {
                deps.insert(key.clone(), read);
            }
        }
    }
    deps
}

fn last_sibling(parent: Option<usize>, roots: &[usize], nodes: &[ClipNode]) -> Option<usize> {
    match parent {
        None => roots.last().copied(),
        Some(p) => nodes.iter().enumerate().rev().find_map(|(i, n)| (n.parent == Some(p)).then_some(i)),
    }
}

fn compute_base(
    clipped: bool,
    group_id: Option<Option<&str>>,
    below: Option<usize>,
    nodes: &[ClipNode],
    item_clipped: &[bool],
    item_groups: &[Option<&str>],
) -> Option<usize> {
    if !clipped {
        return None;
    }
    let b_id = below?;
    let b_node = &nodes[b_id];
    let below_clipped = if b_node.is_folder {
        b_node.folder_clip_below
    } else {
        item_clipped.get(b_node.index).copied().unwrap_or(false)
    };
    let crosses_group = b_node.parent.is_none()
        && group_id.is_some()
        && !b_node.is_folder
        && item_groups.get(b_node.index).copied() != group_id;
    if below_clipped && !crosses_group {
        b_node.base
    } else {
        Some(b_id)
    }
}

pub fn register_surface_references(
    value: &Value,
    owner_key: &str,
    references: &mut BTreeMap<String, Vec<String>>,
) {
    match value {
        Value::Array(items) => {
            for child in items {
                register_surface_references(child, owner_key, references);
            }
        }
        Value::Object(map) => {
            for (name, child) in map {
                if name == "surfaceId" || name.ends_with("SurfaceId") {
                    if let Some(sid) = child.as_str().filter(|s| is_scoped_bounded_id(s)) {
                        let list = references.entry(sid.to_string()).or_default();
                        if !list.iter().any(|existing| existing == owner_key) {
                            list.push(owner_key.to_string());
                        }
                        continue;
                    }
                }
                register_surface_references(child, owner_key, references);
            }
        }
        _ => {}
    }
}

pub fn map_without_keys(obj: &Map<String, Value>, omit: &[&str]) -> Value {
    let mut out = Map::new();
    for (k, v) in obj {
        if !omit.contains(&k.as_str()) {
            out.insert(k.clone(), v.clone());
        }
    }
    Value::Object(out)
}
