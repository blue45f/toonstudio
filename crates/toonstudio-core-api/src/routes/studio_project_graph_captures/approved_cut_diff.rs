#![forbid(unsafe_code)]
//! `POST /api/studio-project-graph/approved-cut-changes` — 승인 컷 비교 핸들러 및 결정적 diff 엔진.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::load_attested_source_snapshot;
use super::{
    canonical_json_string, check_exact_keys, err_code, parse_capture_subject, parse_json_object,
    resolve_actor, resolve_live_review_approval, resolve_work_access, with_ledger,
    StudioProjectGraphCapturesLedger, CACHE_PRIVATE_NO_STORE_SHORT,
};

const PAGE_IGNORED: &[&str] = &["id", "elements", "dialogueI18n", "review", "note", "name"];
const IMAGE_FIELDS: &[&str] = &[
    "src",
    "bg",
    "maskSrc",
    "frames",
    "activeFrameId",
    "bg3dScene",
    "vrmScene",
    "builtinRasterAssetId",
];
const IMAGE_TYPES: &[&str] = &["image", "draw", "shape", "frame"];
const GLOBAL_STYLE_FIELDS: &[&str] = &["width", "fx", "webtoonTheme", "panelGutter"];

fn unavailable() -> ApiError {
    err_code(
        409,
        "studio_approved_cut_comparison_unavailable",
        "승인본과 현재 검수본을 비교할 수 없어요.",
    )
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if sub_l != ["approved-cut-changes"] {
        return Ok(None);
    }
    if req.method != HttpMethod::Post {
        return Ok(None);
    }
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["approved", "current"])?;
    let approved = parse_capture_subject(obj.get("approved"))?;
    let current = parse_capture_subject(obj.get("current"))?;

    if approved.work_id != current.work_id
        || approved.project_id != current.project_id
        || approved.review_id == current.review_id
    {
        return Err(unavailable());
    }

    // Verify work view ACL
    let access = resolve_work_access(state, &actor, &approved.work_id)?
        .ok_or_else(|| err_code(404, "studio_review_not_found", "검수를 찾을 수 없어요."))?;
    if !access.view {
        return Err(err_code(
            403,
            "studio_project_forbidden",
            "이 프로젝트에 접근할 권한이 없어요.",
        ));
    }

    let (before_cap, after_cap) = with_ledger(state, ledger, true, |data| {
        let before = data
            .attested_captures
            .get(&approved.review_id)
            .ok_or_else(unavailable)?;
        let after = data
            .attested_captures
            .get(&current.review_id)
            .ok_or_else(unavailable)?;
        if before.subject != approved || after.subject != current {
            return Err(unavailable());
        }
        Ok((before.clone(), after.clone()))
    })?;

    // Cross-read live review approval status via CoreStorage
    let before_live = resolve_live_review_approval(state, &approved, &actor.id)?;
    let decided_at = match before_live {
        Some(live) if live.status == "approved" => live.decided_at.ok_or_else(unavailable)?,
        _ => return Err(unavailable()),
    };
    let after_live = resolve_live_review_approval(state, &current, &actor.id)?;
    if after_live.as_ref().is_some_and(|r| r.status == "cancelled") {
        return Err(unavailable());
    }
    if before_cap.source_server_revision > after_cap.source_server_revision {
        return Err(unavailable());
    }

    let before_snap = load_attested_source_snapshot(state, &before_cap).map_err(|_| unavailable())?;
    let after_snap = load_attested_source_snapshot(state, &after_cap).map_err(|_| unavailable())?;
    let changes = compare_approved_cuts(&before_snap, &after_snap).map_err(|_| unavailable())?;
    let mut res = HttpResponse::json(
        200,
        &json!({
            "approved": approved.to_json(),
            "current": current.to_json(),
            "decidedAt": decided_at,
            "changes": changes,
        }),
    );
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE_SHORT);
    Ok(Some(res))
}

struct CutPage<'a> {
    item: &'a Map<String, Value>,
    index: usize,
    element_order: Vec<&'a str>,
    elements: BTreeMap<&'a str, &'a Map<String, Value>>,
}

struct ChangeRow {
    kinds: Vec<&'static str>,
    dialogue: Vec<Value>,
}

impl ChangeRow {
    fn new() -> Self {
        Self {
            kinds: Vec::new(),
            dialogue: Vec::new(),
        }
    }

    fn add_kind(&mut self, kind: &'static str) {
        if !self.kinds.contains(&kind) {
            self.kinds.push(kind);
        }
    }
}

type IndexedObjectItems<'a> = (Vec<&'a str>, BTreeMap<&'a str, &'a Map<String, Value>>);

fn index_items(val: Option<&Value>) -> Result<IndexedObjectItems<'_>, &'static str> {
    let arr = val.and_then(Value::as_array).ok_or("not array")?;
    let mut order = Vec::with_capacity(arr.len());
    let mut map = BTreeMap::new();
    for item in arr {
        let obj = item.as_object().ok_or("not object")?;
        let id = obj
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .ok_or("missing id")?;
        if map.insert(id, obj).is_some() {
            return Err("duplicate id");
        }
        order.push(id);
    }
    Ok((order, map))
}

fn pages_of<'a>(
    doc: &'a Map<String, Value>,
) -> Result<(Vec<&'a str>, BTreeMap<&'a str, CutPage<'a>>), &'static str> {
    let (order, raw_pages) = index_items(doc.get("pagesList"))?;
    if order.is_empty() {
        return Err("empty pages");
    }
    let mut pages = BTreeMap::new();
    for (idx, &pid) in order.iter().enumerate() {
        let item = raw_pages[pid];
        let (el_order, elements) = index_items(item.get("elements"))?;
        for el in elements.values() {
            let kind = el.get("type").and_then(Value::as_str).unwrap_or("");
            if kind.is_empty() {
                return Err("missing element type");
            }
            if let Some(t) = el.get("text") {
                if !t.is_string() {
                    return Err("invalid text");
                }
            }
        }
        pages.insert(
            pid,
            CutPage {
                item,
                index: idx,
                element_order: el_order,
                elements,
            },
        );
    }
    Ok((order, pages))
}

fn different(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) => false,
        (Some(x), Some(y)) => x != y && canonical_json_string(x) != canonical_json_string(y),
        _ => true,
    }
}

fn changed_fields<'a>(
    a: Option<&'a Map<String, Value>>,
    b: Option<&'a Map<String, Value>>,
    ignored: &[&str],
) -> Vec<&'a str> {
    let mut keys: Vec<&'a str> = Vec::new();
    let mut seen: BTreeSet<&'a str> = BTreeSet::new();
    for map in [a, b].into_iter().flatten() {
        for k in map.keys() {
            if seen.insert(k.as_str()) {
                keys.push(k.as_str());
            }
        }
    }
    keys.into_iter()
        .filter(|k| {
            !ignored.contains(k)
                && different(a.and_then(|m| m.get(*k)), b.and_then(|m| m.get(*k)))
        })
        .collect()
}

fn reordered_ids<'a>(before: &[&'a str], after: &[&'a str]) -> BTreeSet<&'a str> {
    let after_set: BTreeSet<&str> = after.iter().copied().collect();
    let before_set: BTreeSet<&str> = before.iter().copied().collect();
    let prev: Vec<&str> = before.iter().copied().filter(|id| after_set.contains(id)).collect();
    let next: Vec<&str> = after.iter().copied().filter(|id| before_set.contains(id)).collect();
    next.into_iter()
        .enumerate()
        .filter_map(|(i, id)| (prev.get(i) != Some(&id)).then_some(id))
        .collect()
}

fn frame_of<'a>(page: Option<&CutPage<'a>>, item: Option<&'a Map<String, Value>>) -> Option<&'a str> {
    let obj = item?;
    if obj.get("type").and_then(Value::as_str) == Some("frame") {
        return obj.get("id").and_then(Value::as_str);
    }
    if obj.get("noClip").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let clip_id = obj.get("frameClipId").and_then(Value::as_str)?;
    let target = page?.elements.get(clip_id)?;
    if target.get("type").and_then(Value::as_str) == Some("frame") {
        Some(clip_id)
    } else {
        None
    }
}

fn row_for<'a>(
    rows: &'a mut Vec<(Option<String>, ChangeRow)>,
    frame_id: Option<&str>,
) -> &'a mut ChangeRow {
    if let Some(pos) = rows.iter().position(|(k, _)| k.as_deref() == frame_id) {
        return &mut rows[pos].1;
    }
    rows.push((frame_id.map(str::to_string), ChangeRow::new()));
    &mut rows.last_mut().expect("pushed").1
}

fn union_order<'a>(first: &[&'a str], second: &[&'a str]) -> Vec<&'a str> {
    let mut out = Vec::with_capacity(first.len() + second.len());
    let mut seen: BTreeSet<&'a str> = BTreeSet::new();
    for &id in first.iter().chain(second.iter()) {
        if seen.insert(id) {
            out.push(id);
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn apply_element_changes<'a>(
    before_order: &[&'a str],
    before: &BTreeMap<&'a str, &'a Map<String, Value>>,
    after_order: &[&'a str],
    after: &BTreeMap<&'a str, &'a Map<String, Value>>,
    left_page: Option<&CutPage<'a>>,
    right_page: Option<&CutPage<'a>>,
    rows: &mut Vec<(Option<String>, ChangeRow)>,
    master: bool,
) {
    let reordered = reordered_ids(before_order, after_order);
    for id in union_order(after_order, before_order) {
        let a = before.get(id).copied();
        let b = after.get(id).copied();
        let fields = changed_fields(a, b, &["id"]);
        if fields.is_empty() && !reordered.contains(id) {
            continue;
        }
        let target_frames: Vec<Option<&str>> = if master {
            vec![None]
        } else {
            let mut frames: Vec<Option<&str>> = Vec::new();
            if a.is_some() {
                let f = frame_of(left_page, a);
                if !frames.contains(&f) {
                    frames.push(f);
                }
            }
            if b.is_some() {
                let f = frame_of(right_page, b);
                if !frames.contains(&f) {
                    frames.push(f);
                }
            }
            if frames.is_empty() {
                frames.push(None);
            }
            frames
        };

        let has_text = fields.contains(&"text");
        let has_image = fields.iter().any(|k| IMAGE_FIELDS.contains(k))
            || (!fields.is_empty()
                && [a, b].into_iter().flatten().any(|obj| {
                    obj.get("type")
                        .and_then(Value::as_str)
                        .is_some_and(|t| IMAGE_TYPES.contains(&t))
                }));
        let has_layer = master
            || reordered.contains(id)
            || a.is_none()
            || b.is_none()
            || fields.iter().any(|k| *k != "text" && !IMAGE_FIELDS.contains(k));

        for fid in target_frames {
            let row = row_for(rows, fid);
            if has_text {
                row.add_kind("dialogue");
                let mut entry = Map::new();
                entry.insert("elementId".into(), json!(id));
                if master {
                    entry.insert("origin".into(), json!("master"));
                }
                entry.insert(
                    "before".into(),
                    a.and_then(|o| o.get("text"))
                        .and_then(Value::as_str)
                        .map(|s| json!(s))
                        .unwrap_or(Value::Null),
                );
                entry.insert(
                    "after".into(),
                    b.and_then(|o| o.get("text"))
                        .and_then(Value::as_str)
                        .map(|s| json!(s))
                        .unwrap_or(Value::Null),
                );
                row.dialogue.push(Value::Object(entry));
            }
            if has_image {
                row.add_kind("image");
            }
            if has_layer {
                row.add_kind("layer");
            }
        }
    }
}

fn apply_localized_changes<'a>(
    left: Option<&CutPage<'a>>,
    right: Option<&CutPage<'a>>,
    rows: &mut Vec<(Option<String>, ChangeRow)>,
) -> Result<(), &'static str> {
    let left_i18n = left.and_then(|p| p.item.get("dialogueI18n"));
    let right_i18n = right.and_then(|p| p.item.get("dialogueI18n"));
    if !different(left_i18n, right_i18n) {
        return Ok(());
    }
    let empty_map = Map::new();
    let before = match left_i18n {
        None => &empty_map,
        Some(v) => v.as_object().ok_or("invalid dialogueI18n")?,
    };
    let after = match right_i18n {
        None => &empty_map,
        Some(v) => v.as_object().ok_or("invalid dialogueI18n")?,
    };
    let mut el_ids: Vec<&str> = Vec::new();
    let mut seen_el: BTreeSet<&str> = BTreeSet::new();
    for k in before.keys().chain(after.keys()) {
        if seen_el.insert(k.as_str()) {
            el_ids.push(k.as_str());
        }
    }
    for id in el_ids {
        let a_map = match before.get(id) {
            None => &empty_map,
            Some(v) => v.as_object().ok_or("invalid i18n entry")?,
        };
        let b_map = match after.get(id) {
            None => &empty_map,
            Some(v) => v.as_object().ok_or("invalid i18n entry")?,
        };
        let mut locales: Vec<&str> = Vec::new();
        let mut seen_loc: BTreeSet<&str> = BTreeSet::new();
        for loc in a_map.keys().chain(b_map.keys()) {
            if seen_loc.insert(loc.as_str()) {
                locales.push(loc.as_str());
            }
        }
        for locale in locales {
            let old_t = match a_map.get(locale) {
                None => None,
                Some(v) => Some(v.as_str().ok_or("invalid localized text")?),
            };
            let new_t = match b_map.get(locale) {
                None => None,
                Some(v) => Some(v.as_str().ok_or("invalid localized text")?),
            };
            if old_t == new_t {
                continue;
            }
            let a_el = left.and_then(|p| p.elements.get(id).copied());
            let b_el = right.and_then(|p| p.elements.get(id).copied());
            let mut frames: Vec<Option<&str>> = Vec::new();
            if a_el.is_some() {
                let f = frame_of(left, a_el);
                if !frames.contains(&f) {
                    frames.push(f);
                }
            }
            if b_el.is_some() {
                let f = frame_of(right, b_el);
                if !frames.contains(&f) {
                    frames.push(f);
                }
            }
            if frames.is_empty() {
                frames.push(None);
            }
            for fid in frames {
                let row = row_for(rows, fid);
                row.add_kind("dialogue");
                row.dialogue.push(json!({
                    "elementId": id,
                    "locale": locale,
                    "before": old_t,
                    "after": new_t,
                }));
            }
        }
    }
    Ok(())
}

/// 결정적 승인 컷 비교 (`@toonstudio/studio-project-model` `compareApprovedCuts` 동등 구현).
pub(super) fn compare_approved_cuts(
    before_snapshot: &Value,
    after_snapshot: &Value,
) -> Result<Vec<Value>, &'static str> {
    let before = before_snapshot.as_object().ok_or("before not object")?;
    let after = after_snapshot.as_object().ok_or("after not object")?;
    let (prev_order, previous) = pages_of(before)?;
    let (curr_order, current) = pages_of(after)?;
    let page_order = reordered_ids(&prev_order, &curr_order);

    fn master_of(doc: &Map<String, Value>) -> Result<IndexedObjectItems<'_>, &'static str> {
        match doc.get("master") {
            None | Some(Value::Null) => Ok((Vec::new(), BTreeMap::new())),
            Some(v) => {
                let obj = v.as_object().ok_or("master not object")?;
                match obj.get("elements") {
                    None => Ok((Vec::new(), BTreeMap::new())),
                    Some(els) => index_items(Some(els)),
                }
            }
        }
    }
    let (prev_m_ord, prev_master) = master_of(before)?;
    let (curr_m_ord, curr_master) = master_of(after)?;
    let master_changed = different(before.get("master"), after.get("master"));
    let global_style_changed = GLOBAL_STYLE_FIELDS
        .iter()
        .any(|f| different(before.get(*f), after.get(*f)));

    let empty_map = BTreeMap::new();
    let mut result = Vec::new();
    for page_id in union_order(&curr_order, &prev_order) {
        let left = previous.get(page_id);
        let right = current.get(page_id);
        let mut rows: Vec<(Option<String>, ChangeRow)> = Vec::new();

        if page_order.contains(page_id) || global_style_changed {
            row_for(&mut rows, None).add_kind("page");
        }
        if let (Some(l), Some(r)) = (left, right) {
            for field in changed_fields(Some(l.item), Some(r.item), PAGE_IGNORED) {
                let kind = match field {
                    "groups" | "layerComps" => "layer",
                    "bg" | "bgGrad" => "image",
                    _ => "page",
                };
                row_for(&mut rows, None).add_kind(kind);
            }
        }

        let was_visible = left.is_some_and(|p| p.item.get("hideMaster").and_then(Value::as_bool) != Some(true));
        let is_visible = right.is_some_and(|p| p.item.get("hideMaster").and_then(Value::as_bool) != Some(true));
        if (master_changed || was_visible != is_visible) && (was_visible || is_visible) {
            let (bm_ord, bm) = if was_visible { (&prev_m_ord[..], &prev_master) } else { (&[][..], &empty_map) };
            let (am_ord, am) = if is_visible { (&curr_m_ord[..], &curr_master) } else { (&[][..], &empty_map) };
            apply_element_changes(bm_ord, bm, am_ord, am, left, right, &mut rows, true);
        }

        let (lo, lm) = left.map_or((&[][..], &empty_map), |p| (&p.element_order[..], &p.elements));
        let (ro, rm) = right.map_or((&[][..], &empty_map), |p| (&p.element_order[..], &p.elements));
        apply_element_changes(lo, lm, ro, rm, left, right, &mut rows, false);
        apply_localized_changes(left, right, &mut rows)?;

        if left.is_none() || right.is_none() {
            if rows.is_empty() {
                row_for(&mut rows, None);
            }
            for (_, row) in &mut rows {
                row.add_kind("page");
            }
        }

        for (frame_id, entry) in rows {
            result.push(json!({
                "pageId": page_id,
                "frameId": frame_id,
                "beforeIndex": left.map(|p| p.index),
                "afterIndex": right.map(|p| p.index),
                "kinds": entry.kinds,
                "dialogue": entry.dialogue,
            }));
        }
    }
    Ok(result)
}
