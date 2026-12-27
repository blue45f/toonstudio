#![forbid(unsafe_code)]
//! 서버 증명 캡처의 페이지-원고 좌표 매핑(`deriveStudioReviewPageMapping`) 및 공간 앵커 검증기.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use super::{is_sha256_hex, is_studio_entity_id};

fn is_element_type(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 64
        && b[0].is_ascii_lowercase()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || *c == b'-')
}

fn collect_hidden_group_ids<'a>(raw_groups: Option<&'a Value>) -> HashSet<&'a str> {
    let mut hidden = HashSet::new();
    let Some(groups) = raw_groups.and_then(Value::as_array) else {
        return hidden;
    };
    let mut by_id: HashMap<&'a str, &'a serde_json::Map<String, Value>> = HashMap::new();
    for item in groups {
        if let Some(obj) = item.as_object() {
            if let Some(id) = obj.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                by_id.insert(id, obj);
            }
        }
    }
    let mut visible: HashSet<&'a str> = HashSet::new();
    for &id in by_id.keys() {
        let mut path: Vec<&'a str> = Vec::new();
        let mut seen: HashSet<&'a str> = HashSet::new();
        let mut cursor = Some(id);
        let mut is_hidden = false;
        while let Some(cur) = cursor {
            if !seen.insert(cur) {
                break;
            }
            if hidden.contains(cur) {
                is_hidden = true;
                break;
            }
            if visible.contains(cur) {
                break;
            }
            let Some(group) = by_id.get(cur) else {
                break;
            };
            path.push(cur);
            if group.get("hidden").and_then(Value::as_bool) == Some(true) {
                is_hidden = true;
                break;
            }
            cursor = group
                .get("parentId")
                .filter(|v| !v.is_null())
                .or_else(|| group.get("parentGroupId").filter(|v| !v.is_null()))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty());
        }
        if is_hidden {
            hidden.extend(path);
        } else {
            visible.extend(path);
        }
    }
    hidden
}

fn positive_int_dim(v: Option<&Value>) -> Option<u64> {
    let val = v?;
    if let Some(u) = val.as_u64() {
        return (1..=9_007_199_254_740_991).contains(&u).then_some(u);
    }
    let f = val.as_f64()?;
    if f.is_finite() && f >= 1.0 && f.fract() == 0.0 && f <= 9_007_199_254_740_991.0 {
        Some(f as u64)
    } else {
        None
    }
}

fn finite_num(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|n| n.is_finite())
}

fn unmapped(reason: &str) -> Value {
    json!({ "status": "unmapped", "reason": reason })
}

/// 불변 저장 원고 스냅샷에서 검수 페이지 좌표 매핑을 도출한다.
pub(super) fn derive_review_page_mapping(
    doc: &Value,
    source_server_revision: u64,
    source_content_digest: &str,
    ordinal: usize,
    render_width: u32,
    render_height: u32,
) -> Value {
    if ordinal > 99_999
        || source_server_revision == 0
        || source_server_revision > 2_147_483_647
        || !is_sha256_hex(source_content_digest)
        || render_width == 0
        || render_height == 0
    {
        return unmapped("source-unavailable");
    }
    let Some(source) = doc.as_object() else {
        return unmapped("source-unavailable");
    };
    let Some(pages) = source.get("pagesList").and_then(Value::as_array) else {
        return unmapped("source-unavailable");
    };
    let Some(page) = pages.get(ordinal).and_then(Value::as_object) else {
        return unmapped("source-identity-ambiguous");
    };
    let Some(page_id) = page.get("id").and_then(Value::as_str) else {
        return unmapped("source-identity-ambiguous");
    };
    if !is_studio_entity_id(page_id) {
        return unmapped("source-identity-ambiguous");
    }
    let id_count = pages
        .iter()
        .filter(|p| p.as_object().and_then(|o| o.get("id")).and_then(Value::as_str) == Some(page_id))
        .count();
    if id_count != 1 {
        return unmapped("source-identity-ambiguous");
    }
    let Some(page_elements) = page.get("elements").and_then(Value::as_array) else {
        return unmapped("source-identity-ambiguous");
    };
    let (Some(src_w), Some(src_h)) = (
        positive_int_dim(source.get("width")),
        positive_int_dim(page.get("canvasH")),
    ) else {
        return unmapped("source-geometry-unsupported");
    };
    let hide_master = page.get("hideMaster").and_then(Value::as_bool) == Some(true);
    let mut master_obj = None;
    let master_elements: &[Value] = if let Some(m) = source.get("master") {
        if m.is_null() {
            &[]
        } else if let Some(obj) = m.as_object() {
            let Some(arr) = obj.get("elements").and_then(Value::as_array) else {
                return unmapped("source-identity-ambiguous");
            };
            master_obj = Some(obj);
            if hide_master { &[] } else { arr.as_slice() }
        } else {
            return unmapped("source-identity-ambiguous");
        }
    } else {
        &[]
    };
    let page_hidden_groups = collect_hidden_group_ids(page.get("groups"));
    let master_hidden_groups =
        collect_hidden_group_ids(master_obj.and_then(|m| m.get("groups")));

    let mut elements = Vec::with_capacity(page_elements.len() + master_elements.len());
    let mut frames = Vec::new();
    let mut seen_ids: HashSet<&str> = HashSet::new();

    let combined = page_elements
        .iter()
        .map(|el| (el, "page"))
        .chain(master_elements.iter().map(|el| (el, "master")));

    for (raw_el, origin) in combined {
        let Some(el) = raw_el.as_object() else {
            return unmapped("source-identity-ambiguous");
        };
        let (Some(id), Some(kind)) = (
            el.get("id").and_then(Value::as_str),
            el.get("type").and_then(Value::as_str),
        ) else {
            return unmapped("source-identity-ambiguous");
        };
        if !is_studio_entity_id(id) || !is_element_type(kind) || !seen_ids.insert(id) {
            return unmapped("source-identity-ambiguous");
        }
        let hidden_groups = if origin == "page" {
            &page_hidden_groups
        } else {
            &master_hidden_groups
        };
        let is_hidden = el.get("hidden").and_then(Value::as_bool) == Some(true)
            || el
                .get("groupId")
                .and_then(Value::as_str)
                .is_some_and(|gid| hidden_groups.contains(gid));
        if is_hidden {
            continue;
        }
        elements.push(json!({ "id": id, "type": kind, "origin": origin }));
        if kind != "frame" || origin != "page" {
            continue;
        }
        let (Some(x), Some(y), Some(w), Some(h)) = (
            finite_num(el.get("x")),
            finite_num(el.get("y")),
            finite_num(el.get("width")),
            finite_num(el.get("height")),
        ) else {
            return unmapped("source-geometry-unsupported");
        };
        if w <= 0.0 || h <= 0.0 {
            return unmapped("source-geometry-unsupported");
        }
        let mut frame_obj = serde_json::Map::new();
        frame_obj.insert("id".into(), json!(id));
        frame_obj.insert("bounds".into(), json!({ "x": x, "y": y, "width": w, "height": h }));
        if let Some(pts_val) = el.get("points") {
            let Some(pts) = pts_val.as_array() else {
                return unmapped("source-geometry-unsupported");
            };
            if pts.len() < 6 || !pts.len().is_multiple_of(2) || pts.len() > 20_000 {
                return unmapped("source-geometry-unsupported");
            }
            let mut polygon = Vec::with_capacity(pts.len() / 2);
            for pair in pts.as_chunks::<2>().0 {
                let (Some(px), Some(py)) = (finite_num(Some(&pair[0])), finite_num(Some(&pair[1]))) else {
                    return unmapped("source-geometry-unsupported");
                };
                polygon.push(json!({ "x": x + px, "y": y + py }));
            }
            frame_obj.insert("polygon".into(), Value::Array(polygon));
        }
        frames.push(Value::Object(frame_obj));
    }

    if elements.len() > 100_000 || frames.len() > 100_000 {
        return unmapped("render-geometry-mismatch");
    }
    let rw = f64::from(render_width);
    let rh = f64::from(render_height);
    let sw = src_w as f64;
    let sh = src_h as f64;
    if (rw / sw - rh / sh).abs() > (1.0 / sw + 1.0 / sh) {
        return unmapped("render-geometry-mismatch");
    }

    json!({
        "status": "mapped",
        "version": 1,
        "sourceServerRevision": source_server_revision,
        "sourceContentDigest": source_content_digest,
        "page": {
            "ordinal": ordinal,
            "id": page_id,
            "width": src_w,
            "height": src_h,
            "renderWidth": render_width,
            "renderHeight": render_height,
            "frames": frames,
            "elements": elements,
        }
    })
}

fn extract_frame_polygon(frame: &Value) -> Vec<(f64, f64)> {
    if let Some(poly) = frame.get("polygon").and_then(Value::as_array) {
        let pts: Vec<(f64, f64)> = poly
            .iter()
            .filter_map(|p| Some((p.get("x")?.as_f64()?, p.get("y")?.as_f64()?)))
            .collect();
        if pts.len() >= 3 {
            return pts;
        }
    }
    let b = &frame["bounds"];
    let x = b["x"].as_f64().unwrap_or(0.0);
    let y = b["y"].as_f64().unwrap_or(0.0);
    let w = b["width"].as_f64().unwrap_or(0.0);
    let h = b["height"].as_f64().unwrap_or(0.0);
    vec![(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
}

fn contains_point(frame: &Value, x: f64, y: f64) -> bool {
    let pts = extract_frame_polygon(frame);
    let mut inside = false;
    let mut last = pts.len() - 1;
    for (idx, &(ax, ay)) in pts.iter().enumerate() {
        let (bx, by) = pts[last];
        let cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
        if cross.abs() < 1e-7
            && x >= ax.min(bx)
            && x <= ax.max(bx)
            && y >= ay.min(by)
            && y <= ay.max(by)
        {
            return true;
        }
        if (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax {
            inside = !inside;
        }
        last = idx;
    }
    inside
}

fn crosses(a: (f64, f64), b: (f64, f64), c: (f64, f64), d: (f64, f64)) -> bool {
    let side = |p: (f64, f64), q: (f64, f64), r: (f64, f64)| {
        (q.0 - p.0) * (r.1 - p.1) - (q.1 - p.1) * (r.0 - p.0)
    };
    side(a, b, c) * side(a, b, d) < 0.0 && side(c, d, a) * side(c, d, b) < 0.0
}

pub(super) fn validate_review_spatial_anchor(mapping: &Value, anchor: &Value) -> bool {
    if mapping.get("status").and_then(Value::as_str) != Some("mapped") {
        return false;
    }
    let Some(a_obj) = anchor.as_object() else { return false };
    let Some(src) = a_obj.get("source").and_then(Value::as_object) else { return false };
    if src.get("version").and_then(Value::as_u64) != Some(1) {
        return false;
    }
    let map_rev = mapping["sourceServerRevision"].as_u64();
    let map_dig = mapping["sourceContentDigest"].as_str();
    let page = &mapping["page"];
    let map_ord = page["ordinal"].as_u64();
    let map_pid = page["id"].as_str();
    if src.get("sourceServerRevision").and_then(Value::as_u64) != map_rev
        || src.get("sourceContentDigest").and_then(Value::as_str) != map_dig
        || src.get("pageOrdinal").and_then(Value::as_u64) != map_ord
        || src.get("pageId").and_then(Value::as_str) != map_pid
    {
        return false;
    }
    let frame_id = src.get("frameId").and_then(Value::as_str);
    let element_id = src.get("elementId").and_then(Value::as_str);
    if (src.contains_key("frameId") && frame_id.is_none())
        || (src.contains_key("elementId") && element_id.is_none())
        || (frame_id.is_some() && element_id.is_some())
    {
        return false;
    }
    let frame = frame_id.and_then(|fid| {
        page["frames"]
            .as_array()
            .and_then(|arr| arr.iter().find(|f| f["id"].as_str() == Some(fid)))
    });
    if frame_id.is_some() && frame.is_none() {
        return false;
    }
    if let Some(eid) = element_id {
        let exists = page["elements"]
            .as_array()
            .is_some_and(|arr| arr.iter().any(|e| e["id"].as_str() == Some(eid)));
        if !exists {
            return false;
        }
    }
    let kind = a_obj.get("kind").and_then(Value::as_str).unwrap_or("");
    if kind != "object" && a_obj.contains_key("objectId") {
        return false;
    }
    if kind != "region" && (a_obj.contains_key("width") || a_obj.contains_key("height")) {
        return false;
    }
    match kind {
        "page" => {
            frame_id.is_none()
                && element_id.is_none()
                && !a_obj.contains_key("x")
                && !a_obj.contains_key("y")
        }
        "panel" => {
            frame.is_some()
                && element_id.is_none()
                && !a_obj.contains_key("x")
                && !a_obj.contains_key("y")
        }
        "object" => {
            element_id.is_some()
                && a_obj.get("objectId").and_then(Value::as_str) == element_id
                && !a_obj.contains_key("x")
                && !a_obj.contains_key("y")
        }
        "coordinate" | "region" => {
            if element_id.is_some() {
                return false;
            }
            let (Some(x), Some(y)) = (finite_num(a_obj.get("x")), finite_num(a_obj.get("y"))) else {
                return false;
            };
            let mut pts = vec![(x, y)];
            if kind == "region" {
                let (Some(w), Some(h)) =
                    (finite_num(a_obj.get("width")), finite_num(a_obj.get("height")))
                else {
                    return false;
                };
                if w <= 0.0 || h <= 0.0 {
                    return false;
                }
                pts.push((x + w, y));
                pts.push((x, y + h));
                pts.push((x + w, y + h));
                if let Some(f) = frame {
                    if f.get("polygon").and_then(Value::as_array).is_some() {
                        let poly = extract_frame_polygon(f);
                        if poly
                            .iter()
                            .any(|&(px, py)| px > x && px < x + w && py > y && py < y + h)
                        {
                            return false;
                        }
                        let corners = [pts[0], pts[1], pts[3], pts[2]];
                        for i in 0..poly.len() {
                            let p1 = poly[i];
                            let p2 = poly[(i + 1) % poly.len()];
                            for s in 0..4 {
                                if crosses(p1, p2, corners[s], corners[(s + 1) % 4]) {
                                    return false;
                                }
                            }
                        }
                    }
                }
            }
            let pw = page["width"].as_f64().unwrap_or(0.0);
            let ph = page["height"].as_f64().unwrap_or(0.0);
            pts.iter().all(|&(px, py)| {
                px >= 0.0
                    && py >= 0.0
                    && px <= pw
                    && py <= ph
                    && frame.is_none_or(|f| contains_point(f, px, py))
            })
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_camelcase_elements_and_filters_hidden_and_nested_hidden_groups() {
        let digest = "a".repeat(64);
        let doc = json!({
            "width": 800,
            "pagesList": [{
                "id": "page-a",
                "canvasH": 1200,
                "groups": [
                    { "id": "g-hidden", "hidden": true },
                    { "id": "g-child", "parentId": "g-hidden" },
                    { "id": "g-grandchild", "parentGroupId": "g-child" },
                    { "id": "g-cycle-a", "parentId": "g-cycle-b" },
                    { "id": "g-cycle-b", "parentId": "g-cycle-a" },
                    { "id": "g-visible", "hidden": false }
                ],
                "elements": [
                    { "id": "frame-a", "type": "frame", "x": 10, "y": 20, "width": 200, "height": 100 },
                    { "id": "frame-hidden", "type": "frame", "x": 0, "y": 0, "width": 50, "height": 50, "hidden": true },
                    { "id": "frame-group-hidden", "type": "frame", "x": 0, "y": 0, "width": 50, "height": 50, "groupId": "g-child" },
                    { "id": "fx-focus", "type": "focusLines" },
                    { "id": "fx-speed", "type": "speedLines", "groupId": "g-visible" },
                    { "id": "text-hidden", "type": "text", "hidden": true },
                    { "id": "text-nested-hidden", "type": "text", "groupId": "g-grandchild" },
                    { "id": "text-cycle-visible", "type": "text", "groupId": "g-cycle-a" }
                ]
            }],
            "master": {
                "groups": [{ "id": "m-hidden", "hidden": true }],
                "elements": [
                    { "id": "master-hidden", "type": "text", "groupId": "m-hidden" },
                    { "id": "master-visible", "type": "text" }
                ]
            }
        });

        let mapping = derive_review_page_mapping(&doc, 7, &digest, 0, 1600, 2400);
        assert_eq!(mapping["status"], "mapped");
        let element_ids: Vec<&str> = mapping["page"]["elements"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|e| e["id"].as_str())
            .collect();
        assert_eq!(
            element_ids,
            vec!["frame-a", "fx-focus", "fx-speed", "text-cycle-visible", "master-visible"]
        );
        let frame_ids: Vec<&str> = mapping["page"]["frames"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|f| f["id"].as_str())
            .collect();
        assert_eq!(frame_ids, vec!["frame-a"]);

        let src_ok = json!({
            "version": 1, "sourceServerRevision": 7, "sourceContentDigest": digest,
            "pageOrdinal": 0, "pageId": "page-a", "elementId": "fx-focus"
        });
        assert!(validate_review_spatial_anchor(
            &mapping,
            &json!({ "kind": "object", "source": src_ok, "objectId": "fx-focus" })
        ));
        let src_hidden = json!({
            "version": 1, "sourceServerRevision": 7, "sourceContentDigest": digest,
            "pageOrdinal": 0, "pageId": "page-a", "elementId": "text-nested-hidden"
        });
        assert!(!validate_review_spatial_anchor(
            &mapping,
            &json!({ "kind": "object", "source": src_hidden, "objectId": "text-nested-hidden" })
        ));
    }

    #[test]
    fn matches_js_nullish_parent_group_fallback_when_parent_id_is_null() {
        let digest = "b".repeat(64);
        let doc = json!({
            "width": 800,
            "pagesList": [{
                "id": "page-a",
                "canvasH": 1200,
                "groups": [
                    { "id": "g-hidden", "hidden": true },
                    { "id": "g-null-parent", "parentId": null, "parentGroupId": "g-hidden" },
                    { "id": "g-empty-parent", "parentId": "", "parentGroupId": "g-hidden" }
                ],
                "elements": [
                    { "id": "hidden-via-fallback", "type": "text", "groupId": "g-null-parent" },
                    { "id": "visible-empty-parent", "type": "text", "groupId": "g-empty-parent" }
                ]
            }]
        });

        let mapping = derive_review_page_mapping(&doc, 1, &digest, 0, 800, 1200);
        assert_eq!(mapping["status"], "mapped");
        let element_ids: Vec<&str> = mapping["page"]["elements"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|e| e["id"].as_str())
            .collect();
        assert_eq!(element_ids, vec!["visible-empty-parent"]);
    }
}
