#![forbid(unsafe_code)]
//! `GET /api/creator/works/:workId/work-sessions/:sessionId/evidence` — 불변 캡처 소재 출처·AI 이력 투영.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::load_attested_source_snapshot;
use super::source_map::{derive_review_page_mapping, validate_review_spatial_anchor};
use super::work_session_reducer::session_err;
use super::work_sessions::{load_session_for_actor, parse_offset_query};
use super::{
    is_sha256_hex, no_store_json, parse_capture_subject, resolve_actor, with_ledger,
    StudioProjectGraphCapturesLedger,
};

fn trim_bounded(v: Option<&Value>, max: usize) -> Option<String> {
    let s = v?.as_str()?;
    let t = s.trim();
    if t.is_empty() || s.chars().count() > max {
        return None;
    }
    Some(t.to_string())
}

fn commercial_str(v: Option<&Value>) -> &'static str {
    match v {
        Some(Value::Bool(true)) => "allowed",
        Some(Value::String(s)) if s == "allowed" => "allowed",
        Some(Value::Bool(false)) => "prohibited",
        Some(Value::String(s)) if s == "prohibited" => "prohibited",
        _ => "unknown",
    }
}

fn index_unique_elements<'a>(elements: &'a [Value]) -> HashMap<&'a str, Option<&'a Map<String, Value>>> {
    let mut map: HashMap<&'a str, Option<&'a Map<String, Value>>> = HashMap::new();
    for raw in elements {
        let Some(obj) = raw.as_object() else { continue };
        let Some(id) = obj.get("id").and_then(Value::as_str) else { continue };
        if map.contains_key(id) {
            map.insert(id, None);
        } else {
            map.insert(id, Some(obj));
        }
    }
    map
}

fn non_neg_count(v: Option<&Value>) -> Option<u64> {
    v.and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000)
}

/// 불변 증명 캡처의 `sourceSnapshot` + `pageRasters`에서 소재 출처·AI 이력을 투영한다.
pub(super) fn project_session_evidence(
    snapshot: &Value,
    mappings: &[(usize, Value)],
    source_content_digest: &str,
    source_server_revision: u64,
) -> Value {
    let doc = snapshot.as_object();
    let empty_vec = Vec::new();
    let pages = doc
        .and_then(|d| d.get("pagesList"))
        .and_then(Value::as_array)
        .unwrap_or(&empty_vec);
    let master_els = doc
        .and_then(|d| d.get("master"))
        .and_then(Value::as_object)
        .and_then(|m| m.get("elements"))
        .and_then(Value::as_array)
        .unwrap_or(&empty_vec);
    let master_idx = index_unique_elements(master_els);

    let known_pages: HashSet<&str> = pages
        .iter()
        .filter_map(|p| p.as_object()?.get("id")?.as_str())
        .collect();

    let mut assets: Vec<Value> = Vec::new();
    let mut ai_operations: Vec<Value> = Vec::new();
    let mut omitted_assets: u64 = 0;
    let mut omitted_ai: u64 = 0;
    let mut invalid_entries: u64 = 0;

    for (_, mapping) in mappings {
        if mapping["status"].as_str() != Some("mapped")
            || mapping["sourceContentDigest"].as_str() != Some(source_content_digest)
            || mapping["sourceServerRevision"].as_u64() != Some(source_server_revision)
        {
            continue;
        }
        let page_ord = mapping["page"]["ordinal"].as_u64().unwrap_or(usize::MAX as u64) as usize;
        let page_id = mapping["page"]["id"].as_str().unwrap_or("");
        let Some(page) = pages.get(page_ord).and_then(Value::as_object) else {
            invalid_entries += 1;
            continue;
        };
        if page.get("id").and_then(Value::as_str) != Some(page_id) {
            invalid_entries += 1;
            continue;
        }
        let own_els = page
            .get("elements")
            .and_then(Value::as_array)
            .unwrap_or(&empty_vec);
        let own_idx = index_unique_elements(own_els);
        let hide_master = page.get("hideMaster").and_then(Value::as_bool) == Some(true);

        let Some(mapped_els) = mapping["page"]["elements"].as_array() else {
            continue;
        };
        for item in mapped_els {
            if item["type"].as_str() != Some("image") {
                continue;
            }
            let eid = item["id"].as_str().unwrap_or("");
            let origin = item["origin"].as_str().unwrap_or("page");
            let found = if origin == "master" {
                if hide_master {
                    None
                } else {
                    master_idx.get(eid).and_then(|o| *o)
                }
            } else {
                own_idx.get(eid).and_then(|o| *o)
            };
            let Some(el) = found.filter(|e| e.get("type").and_then(Value::as_str) == Some("image")) else {
                invalid_entries += 1;
                continue;
            };
            if assets.len() >= 250 {
                omitted_assets += 1;
                continue;
            }
            let community = el.get("communityAssetCredit").and_then(Value::as_object);
            let stock = el.get("stockImageCredit").and_then(Value::as_object);
            let builtin = trim_bounded(el.get("builtinRasterAssetId"), 240);
            let native_scene_kind = if el.get("bg3dScene").and_then(Value::as_object).is_some() {
                Some("background3d")
            } else if el.get("vrmScene").and_then(Value::as_object).is_some() {
                Some("vrm")
            } else {
                None
            };
            let kind = if community.is_some() {
                "community"
            } else if builtin.is_some() {
                "builtin"
            } else if stock.is_some() {
                "stock"
            } else if el.get("aiProvenance").and_then(Value::as_object).is_some() {
                "ai-generated"
            } else if native_scene_kind.is_some() {
                "native-3d"
            } else {
                "local"
            };
            let name = trim_bounded(el.get("name"), 180).unwrap_or_else(|| eid.to_string());
            if name.chars().count() > 180 {
                invalid_entries += 1;
                continue;
            }
            let asset_id = if let Some(c) = community {
                trim_bounded(c.get("assetId"), 240)
            } else if kind == "builtin" {
                builtin
            } else {
                None
            };
            let license_label = community
                .and_then(|c| trim_bounded(c.get("licenseLabel"), 240).or_else(|| trim_bounded(c.get("licenseId"), 240)));
            let attribution = community
                .and_then(|c| trim_bounded(c.get("attributionText"), 500).or_else(|| trim_bounded(c.get("authorName"), 500)))
                .or_else(|| stock.and_then(|s| trim_bounded(s.get("photographerName"), 500)));
            let comm_use = commercial_str(community.and_then(|c| c.get("commercialUse")));
            assets.push(json!({
                "source": {
                    "version": 1,
                    "sourceServerRevision": source_server_revision,
                    "sourceContentDigest": source_content_digest,
                    "pageOrdinal": page_ord,
                    "pageId": page_id,
                    "elementId": eid,
                },
                "name": name,
                "kind": kind,
                "assetId": asset_id,
                "licenseLabel": license_label,
                "attribution": attribution,
                "commercialUse": comm_use,
                "nativeSceneKind": native_scene_kind,
            }));
        }
    }

    let prov = doc.and_then(|d| d.get("aiProvenance")).and_then(Value::as_object);
    let raw_ops = if prov.and_then(|p| p.get("version")).and_then(Value::as_u64) == Some(1) {
        prov.and_then(|p| p.get("operations"))
            .and_then(Value::as_array)
            .unwrap_or(&empty_vec)
    } else {
        &empty_vec
    };
    let candidates: &[Value] = if raw_ops.len() <= 2_000 { raw_ops } else { &[] };
    let op_idx = index_unique_elements(candidates);
    for raw in candidates {
        let Some(op) = raw.as_object() else {
            invalid_entries += 1;
            continue;
        };
        let Some(oid) = op.get("id").and_then(Value::as_str).filter(|s| !s.is_empty() && s.len() <= 120) else {
            invalid_entries += 1;
            continue;
        };
        if !matches!(op_idx.get(oid), Some(Some(_))) {
            invalid_entries += 1;
            continue;
        }
        let kind = match op.get("kind").and_then(Value::as_str) {
            Some(k @ ("text" | "image")) => k,
            _ => {
                invalid_entries += 1;
                continue;
            }
        };
        let status = match op.get("status").and_then(Value::as_str) {
            Some(s @ ("pending" | "succeeded" | "failed" | "cancelled")) => s,
            _ => {
                invalid_entries += 1;
                continue;
            }
        };
        let Some(provider) = trim_bounded(op.get("provider"), 180) else {
            invalid_entries += 1;
            continue;
        };
        let Some(model) = trim_bounded(op.get("model"), 180) else {
            invalid_entries += 1;
            continue;
        };
        let transport = match op.get("transport").and_then(Value::as_str) {
            Some(t @ ("server" | "byok" | "local" | "other")) => t,
            _ => {
                invalid_entries += 1;
                continue;
            }
        };
        let Some(created_at) = op
            .get("createdAt")
            .and_then(Value::as_str)
            .filter(|s| parse_iso8601_ms(s).is_some())
        else {
            invalid_entries += 1;
            continue;
        };

        let raw_target = op.get("target").and_then(Value::as_object);
        let mut target_val = Value::Null;
        let mut target_status = if raw_target.is_some() { "unmapped" } else { "missing" };
        if let Some(rt) = raw_target {
            let t_pid = rt.get("pageId").and_then(Value::as_str);
            let matched_map = mappings.iter().find_map(|(_, m)| {
                (m["status"].as_str() == Some("mapped") && m["page"]["id"].as_str() == t_pid).then_some(m)
            });
            if matched_map.is_none() && t_pid.is_some_and(|p| known_pages.contains(p)) {
                target_status = "outside-page-window";
            } else if let Some(m) = matched_map {
                let bad_shape = (rt.contains_key("frameId") && !rt["frameId"].is_string())
                    || (rt.contains_key("elementId") && !rt["elementId"].is_string());
                if !bad_shape {
                    let mut cand_src = Map::new();
                    cand_src.insert("version".into(), json!(1));
                    cand_src.insert("sourceServerRevision".into(), json!(source_server_revision));
                    cand_src.insert("sourceContentDigest".into(), json!(source_content_digest));
                    cand_src.insert("pageOrdinal".into(), m["page"]["ordinal"].clone());
                    cand_src.insert("pageId".into(), m["page"]["id"].clone());
                    let fid = rt.get("frameId").and_then(Value::as_str);
                    let eid = rt.get("elementId").and_then(Value::as_str);
                    if let Some(f) = fid {
                        cand_src.insert("frameId".into(), json!(f));
                    }
                    if let Some(e) = eid {
                        cand_src.insert("elementId".into(), json!(e));
                    }
                    let src_v = Value::Object(cand_src);
                    let mut anchor = Map::new();
                    anchor.insert(
                        "kind".into(),
                        json!(if fid.is_some() {
                            "panel"
                        } else if eid.is_some() {
                            "object"
                        } else {
                            "page"
                        }),
                    );
                    anchor.insert("source".into(), src_v.clone());
                    if let Some(e) = eid {
                        anchor.insert("objectId".into(), json!(e));
                    }
                    if validate_review_spatial_anchor(m, &Value::Object(anchor)) {
                        target_val = src_v;
                        target_status = "mapped";
                    }
                }
            }
        }

        let prompt_digest = op
            .get("prompt")
            .and_then(|p| p.get("sha256"))
            .and_then(Value::as_str)
            .filter(|s| is_sha256_hex(s))
            .map(|s| json!(s))
            .unwrap_or(Value::Null);
        let usage_val = if let Some(u) = op.get("usage").and_then(Value::as_object) {
            let mut umap = Map::new();
            let mut usage_ok = true;
            for key in ["promptTokens", "completionTokens", "totalTokens"] {
                if let Some(raw_n) = u.get(key) {
                    if let Some(n) = non_neg_count(Some(raw_n)) {
                        umap.insert(key.into(), json!(n));
                    } else {
                        usage_ok = false;
                    }
                }
            }
            if !usage_ok {
                invalid_entries += 1;
                continue;
            }
            if umap.is_empty() { Value::Null } else { Value::Object(umap) }
        } else {
            Value::Null
        };

        if ai_operations.len() >= 100 {
            omitted_ai += 1;
            continue;
        }
        ai_operations.push(json!({
            "id": oid,
            "kind": kind,
            "status": status,
            "provider": provider,
            "model": model,
            "transport": transport,
            "createdAt": created_at,
            "promptDigest": prompt_digest,
            "target": target_val,
            "targetStatus": target_status,
            "usage": usage_val,
        }));
    }
    if raw_ops.len() > 2_000 {
        omitted_ai += raw_ops.len() as u64;
    }

    json!({
        "version": 1,
        "sourceContentDigest": source_content_digest,
        "sourceServerRevision": source_server_revision,
        "assets": assets,
        "aiOperations": ai_operations,
        "omittedAssets": omitted_assets,
        "omittedAiOperations": omitted_ai,
        "invalidEntries": invalid_entries,
    })
}

pub(super) fn get_session_evidence(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    session_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let offset = parse_offset_query(req)?;
    let (session, _) = load_session_for_actor(state, ledger, &actor, work_id, session_id)?;
    let pin = parse_capture_subject(session.get("input")).map_err(|_| session_err("invalid-target"))?;

    let cap = with_ledger(state, ledger, true, |data| {
        Ok(data
            .attested_captures
            .get(&pin.review_id)
            .filter(|c| c.subject == pin)
            .cloned())
    })?;
    let (evidence, next_offset) = if let Some(cap) = cap {
        let snapshot =
            load_attested_source_snapshot(state, &cap).map_err(|_| session_err("unavailable"))?;
        let slice = cap
            .page_rasters
            .get(offset..cap.page_rasters.len().min(offset + 25))
            .unwrap_or(&[]);
        let mappings: Vec<(usize, Value)> = slice
            .iter()
            .map(|r| {
                let m = derive_review_page_mapping(
                    &snapshot,
                    cap.source_server_revision,
                    &pin.root_graph_hash,
                    r.ordinal,
                    r.width,
                    r.height,
                );
                (r.ordinal, m)
            })
            .collect();
        let proj = project_session_evidence(
            &snapshot,
            &mappings,
            &pin.root_graph_hash,
            cap.source_server_revision,
        );
        let next = (offset + 25 < cap.page_rasters.len()).then_some(offset + 25);
        (proj, next)
    } else {
        (Value::Null, None)
    };

    // Re-check current membership/pin after read
    let (current, _) = load_session_for_actor(state, ledger, &actor, work_id, session_id)?;
    if current["input"] != session["input"] {
        return Err(session_err("invalid-target"));
    }

    let mut res = no_store_json(
        200,
        &json!({
            "workId": work_id,
            "sessionId": session_id,
            "inputDigest": pin.root_graph_hash,
            "offset": offset,
            "expiresAt": format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000)),
            "evidence": evidence,
            "nextOffset": next_offset,
        }),
    );
    res.set_header("Referrer-Policy", "no-referrer");
    Ok(res)
}
