#![forbid(unsafe_code)]
//! `PATCH /api/creator/works/:id` 밑그림 공개 경계(`studio_public_draft_save_boundary`) 순수 검증기.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::pg_rw::admin_nestjs_quality::canonical_json;
use crate::pg_rw::creator::is_sha256_hex;
use crate::pg_rw::PgRwError;
use crate::realtime::pg17_crdt_scoped_authoring::encode_uri_component;

pub const PUBLIC_DRAFT_PROJECTION_CAPABILITY: &str = "studio-public-draft-projection.v1";
pub const PUBLIC_DRAFT_PROJECTION_REQUIRED_CODE: &str = "studio_public_draft_projection_required";
pub const AUTHORING_READER_UPGRADE_REQUIRED_CODE: &str = "studio_authoring_reader_upgrade_required";
const REFRESH_MSG: &str =
    "밑그림 공개 범위를 유지하려면 최신 편집기에서 공개할 그림을 다시 확인하고 저장해 주세요.";

fn draft_conflict(msg: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(PUBLIC_DRAFT_PROJECTION_REQUIRED_CODE.to_string()),
        message: msg.to_string(),
        details: None,
    }
}

fn reader_upgrade_conflict() -> PgRwError {
    PgRwError::Conflict {
        code: Some(AUTHORING_READER_UPGRADE_REQUIRED_CODE.to_string()),
        message: REFRESH_MSG.to_string(),
        details: Some(json!({
            "requiredReaderCapabilities": [PUBLIC_DRAFT_PROJECTION_CAPABILITY]
        })),
    }
}

fn is_bounded_id(val: Option<&Value>) -> Option<&str> {
    val.and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 512)
}

fn is_draft_name(name: &str) -> bool {
    matches!(name, "밑그림 (인쇄 제외)" | "Rough (not printed)")
}

fn is_classified_draft(el: &Map<String, Value>, groups: &BTreeMap<&str, &Map<String, Value>>) -> bool {
    if el.get("type").and_then(Value::as_str) == Some("frame") {
        return false;
    }
    if let Some(role) = el.get("layerRole").and_then(Value::as_str) {
        if !role.is_empty() {
            return matches!(role, "rough" | "storyboard");
        }
    }
    if el.get("emeresSourceId").is_some_and(|v| match v {
        Value::Null | Value::Bool(false) => false,
        Value::String(s) => !s.is_empty(),
        _ => true,
    }) {
        return true;
    }
    el.get("groupId")
        .and_then(Value::as_str)
        .and_then(|gid| groups.get(gid))
        .and_then(|g| g.get("name"))
        .and_then(Value::as_str)
        .is_some_and(is_draft_name)
}

pub fn has_public_draft_projection(doc: &Value) -> bool {
    doc.as_object()
        .is_some_and(|o| o.contains_key("publicDraftProjection"))
}

pub fn has_public_draft_elements(doc: &Value) -> bool {
    let Some(root) = doc.as_object() else {
        return false;
    };
    let mut containers: Vec<&Value> = Vec::new();
    if let Some(pages) = root.get("pagesList").and_then(Value::as_array) {
        containers.extend(pages.iter());
    }
    if let Some(master) = root.get("master") {
        containers.push(master);
    }
    for container in containers {
        let Some(cobj) = container.as_object() else {
            continue;
        };
        let Some(els) = cobj.get("elements").and_then(Value::as_array) else {
            continue;
        };
        let mut groups = BTreeMap::new();
        if let Some(gs) = cobj.get("groups").and_then(Value::as_array) {
            for g in gs {
                if let Some(gobj) = g.as_object() {
                    if let Some(gid) = is_bounded_id(gobj.get("id")) {
                        groups.insert(gid, gobj);
                    }
                }
            }
        }
        if els.iter().any(|el| {
            el.as_object()
                .is_some_and(|eobj| is_classified_draft(eobj, &groups))
        }) {
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedDraftPolicy {
    choice: String,
    raster_only: bool,
    pages: Vec<(String, Vec<String>)>,
    master_excluded: Vec<String>,
}

fn parse_policy(doc: &Value) -> Result<ParsedDraftPolicy, PgRwError> {
    let raw = doc
        .as_object()
        .and_then(|o| o.get("publicDraftProjection"))
        .and_then(Value::as_object)
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    for k in raw.keys() {
        if !matches!(
            k.as_str(),
            "version" | "choice" | "pages" | "masterExcludedElementIds" | "rasterOnly"
        ) {
            return Err(draft_conflict(REFRESH_MSG));
        }
    }
    if raw.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(draft_conflict(REFRESH_MSG));
    }
    let choice = raw
        .get("choice")
        .and_then(Value::as_str)
        .filter(|c| matches!(*c, "include" | "exclude"))
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?
        .to_string();
    let raster_only = match raw.get("rasterOnly") {
        None => false,
        Some(Value::Bool(true)) if choice == "exclude" => true,
        _ => return Err(draft_conflict(REFRESH_MSG)),
    };
    let pages_arr = raw
        .get("pages")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 200)
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    let mut pages = Vec::with_capacity(pages_arr.len());
    for entry in pages_arr {
        let pobj = entry.as_object().ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        if pobj.len() != 2
            || !pobj.contains_key("pageId")
            || !pobj.contains_key("excludedElementIds")
        {
            return Err(draft_conflict(REFRESH_MSG));
        }
        let pid = is_bounded_id(pobj.get("pageId"))
            .ok_or_else(|| draft_conflict(REFRESH_MSG))?
            .to_string();
        let ex_arr = pobj
            .get("excludedElementIds")
            .and_then(Value::as_array)
            .filter(|a| a.len() <= 10_000)
            .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        let mut ex = Vec::with_capacity(ex_arr.len());
        for item in ex_arr {
            ex.push(
                is_bounded_id(Some(item))
                    .ok_or_else(|| draft_conflict(REFRESH_MSG))?
                    .to_string(),
            );
        }
        pages.push((pid, ex));
    }
    let master_arr = raw
        .get("masterExcludedElementIds")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 10_000)
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    let mut master_excluded = Vec::with_capacity(master_arr.len());
    for item in master_arr {
        master_excluded.push(
            is_bounded_id(Some(item))
                .ok_or_else(|| draft_conflict(REFRESH_MSG))?
                .to_string(),
        );
    }
    Ok(ParsedDraftPolicy {
        choice,
        raster_only,
        pages,
        master_excluded,
    })
}

type ContainerDrafts = (Vec<String>, BTreeMap<String, Vec<String>>);

fn validate_container_drafts(
    container: &Value,
    is_master: bool,
    seen_el_ids: &mut BTreeSet<String>,
) -> Result<ContainerDrafts, PgRwError> {
    let cobj = container
        .as_object()
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    let els = cobj
        .get("elements")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 10_000)
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    let mut groups = BTreeMap::new();
    if !is_master {
        if let Some(gs_val) = cobj.get("groups") {
            let gs = gs_val
                .as_array()
                .filter(|a| a.len() <= 10_000)
                .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
            for g in gs {
                let gobj = g.as_object().ok_or_else(|| draft_conflict(REFRESH_MSG))?;
                let gid = is_bounded_id(gobj.get("id")).ok_or_else(|| draft_conflict(REFRESH_MSG))?;
                if groups.insert(gid, gobj).is_some() {
                    return Err(draft_conflict(REFRESH_MSG));
                }
            }
        }
    }
    let mut draft_ids = Vec::new();
    let mut linked_fields = BTreeMap::new();
    for el in els {
        let eobj = el.as_object().ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        let eid = is_bounded_id(eobj.get("id")).ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        if !seen_el_ids.insert(eid.to_string()) {
            return Err(draft_conflict(REFRESH_MSG));
        }
        if is_classified_draft(eobj, &groups) {
            draft_ids.push(eid.to_string());
        }
        let linked: Vec<String> = ["legacyPigmentArchive", "bg3dLtBundleReference", "workAsset", "linked3dRender"]
            .into_iter()
            .filter(|k| eobj.contains_key(*k))
            .map(str::to_string)
            .collect();
        if !linked.is_empty() {
            linked_fields.insert(eid.to_string(), linked);
        }
    }
    draft_ids.sort();
    Ok((draft_ids, linked_fields))
}

fn validate_projection_matches_doc(doc: &Value, policy: &ParsedDraftPolicy) -> Result<(), PgRwError> {
    let root = doc.as_object().ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    let pages = root
        .get("pagesList")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 200)
        .ok_or_else(|| draft_conflict(REFRESH_MSG))?;
    if !matches!(policy.choice.as_str(), "include" | "exclude") || pages.len() != policy.pages.len() {
        return Err(draft_conflict(REFRESH_MSG));
    }
    let mut seen_pages = BTreeSet::new();
    let mut seen_els = BTreeSet::new();
    for (idx, pval) in pages.iter().enumerate() {
        let pid = is_bounded_id(pval.get("id")).ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        if !seen_pages.insert(pid) { return Err(draft_conflict(REFRESH_MSG)); }
        let (draft_ids, linked) = validate_container_drafts(pval, false, &mut seen_els)?;
        let (pol_pid, pol_ex) = policy.pages.get(idx).ok_or_else(|| draft_conflict(REFRESH_MSG))?;
        if pol_pid != pid { return Err(draft_conflict(REFRESH_MSG)); }
        let expected = if policy.choice == "exclude" { draft_ids.as_slice() } else { &[] };
        if pol_ex.as_slice() != expected { return Err(draft_conflict(REFRESH_MSG)); }
        if !policy.raster_only {
            for eid in pol_ex {
                if linked.contains_key(eid) { return Err(draft_conflict(REFRESH_MSG)); }
            }
        }
    }
    if let Some(master) = root.get("master") {
        let (draft_ids, linked) = validate_container_drafts(master, true, &mut seen_els)?;
        let expected = if policy.choice == "exclude" { draft_ids.as_slice() } else { &[] };
        if policy.master_excluded.as_slice() != expected { return Err(draft_conflict(REFRESH_MSG)); }
        if !policy.raster_only {
            for eid in &policy.master_excluded {
                if linked.contains_key(eid) { return Err(draft_conflict(REFRESH_MSG)); }
            }
        }
    } else if !policy.master_excluded.is_empty() {
        return Err(draft_conflict(REFRESH_MSG));
    }
    Ok(())
}

fn authoring_slice(doc: &Value) -> Value {
    match doc.as_object() {
        Some(obj) => json!({
            "pagesList": obj.get("pagesList").cloned().unwrap_or(Value::Null),
            "master": obj.get("master").cloned().unwrap_or(Value::Null),
        }),
        None => crate::http_types::json_empty_object(),
    }
}

fn is_valid_inline_data_image(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("data:") else { return false; };
    let Some((mime, payload)) = rest.split_once(";base64,") else { return false; };
    matches!(mime, "image/png" | "image/jpeg" | "image/webp")
        && crate::realtime::ws::handshake::base64_std_decode(payload).is_some_and(|b| !b.is_empty())
}

fn is_valid_work_media_page_path(work_id: &str, page_index: usize, raw: &str) -> bool {
    let prefix = format!(
        "/api/creator/works/{}/media/pages/{page_index}/",
        encode_uri_component(work_id)
    );
    raw.strip_prefix(&prefix).is_some_and(is_sha256_hex)
}

#[allow(clippy::too_many_arguments)]
pub fn assert_public_draft_save_boundary(
    work_id: &str,
    previous_doc: &Value,
    candidate_doc: &Value,
    pages: &Value,
    pages_provided: bool,
    doc_provided: bool,
    status: &str,
    previous_status: &str,
    reader_capabilities: &[String],
    owner: bool,
) -> Result<(), PgRwError> {
    if doc_provided
        && candidate_doc
            .as_object()
            .is_some_and(|o| o.contains_key("publicDraftRasterOnly"))
    {
        return Err(draft_conflict(REFRESH_MSG));
    }
    let prior = has_public_draft_projection(previous_doc);
    let next = has_public_draft_projection(candidate_doc);
    let has_cap = reader_capabilities
        .iter()
        .any(|c| c == PUBLIC_DRAFT_PROJECTION_CAPABILITY);
    if (prior || next) && !has_cap {
        return Err(reader_upgrade_conflict());
    }
    if prior && !next {
        return Err(draft_conflict(REFRESH_MSG));
    }
    if !next {
        if status != "published"
            || !has_cap
            || !(doc_provided || pages_provided || previous_status != "published")
            || candidate_doc
                .get("pagesList")
                .and_then(Value::as_array)
                .is_none()
        {
            return Ok(());
        }
        if has_public_draft_elements(candidate_doc) {
            return Err(draft_conflict(REFRESH_MSG));
        }
        return Ok(());
    }
    let policy = parse_policy(candidate_doc)?;
    let prev_policy = if prior {
        Some(parse_policy(previous_doc)?)
    } else {
        None
    };
    if !owner {
        if let Some(ref pp) = prev_policy {
            if pp.choice != policy.choice || pp.raster_only != policy.raster_only {
                return Err(draft_conflict(REFRESH_MSG));
            }
        }
    }
    validate_projection_matches_doc(candidate_doc, &policy)?;
    let source_changed =
        canonical_json(&authoring_slice(previous_doc)) != canonical_json(&authoring_slice(candidate_doc))
            || prev_policy.as_ref() != Some(&policy);
    if source_changed && !pages_provided {
        return Err(draft_conflict(REFRESH_MSG));
    }
    if policy.raster_only {
        if let Some(arr) = pages.as_array() {
            for (idx, item) in arr.iter().enumerate() {
                let Some(raw) = item.as_str() else {
                    return Err(draft_conflict(REFRESH_MSG));
                };
                if raw.is_empty() && status != "published" {
                    continue;
                }
                if is_valid_work_media_page_path(work_id, idx, raw)
                    || is_valid_inline_data_image(raw)
                {
                    continue;
                }
                return Err(draft_conflict(REFRESH_MSG));
            }
        }
    }
    if status == "published" {
        let Some(arr) = pages.as_array() else {
            return Err(draft_conflict(REFRESH_MSG));
        };
        if arr.is_empty()
            || arr.iter().any(|p| p.as_str().is_none_or(str::is_empty))
            || (!policy.raster_only && arr.len() != policy.pages.len())
        {
            return Err(draft_conflict(REFRESH_MSG));
        }
        if arr.iter().any(|p| {
            p.as_str().is_some_and(|s| {
                s.starts_with("http://") || s.starts_with("https://")
            })
        }) {
            return Err(draft_conflict(REFRESH_MSG));
        }
    }
    Ok(())
}

fn strip_map_keys(value: &Value, ids: &BTreeSet<String>) -> Value {
    match value.as_object() {
        Some(obj) => Value::Object(
            obj.iter().filter(|(k, _)| !ids.contains(k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect(),
        ),
        None => value.clone(),
    }
}

fn strip_excluded_from_container(container: &Value, excluded: &BTreeSet<String>) -> Value {
    if excluded.is_empty() { return container.clone(); }
    let Some(mut obj) = container.as_object().cloned() else { return container.clone(); };
    if let Some(els) = obj.get("elements").and_then(Value::as_array) {
        obj.insert("elements".into(), Value::Array(
            els.iter().filter(|e| e.get("id").and_then(Value::as_str).is_none_or(|id| !excluded.contains(id))).cloned().collect(),
        ));
    }
    for k in ["dialogueI18n", "dialogueReview"] {
        if let Some(v) = obj.get(k).cloned() { obj.insert(k.into(), strip_map_keys(&v, excluded)); }
    }
    if let Some(mut tl) = obj.get("animTimeline").and_then(Value::as_object).cloned() {
        if let Some(tracks) = tl.get("tracks").cloned() { tl.insert("tracks".into(), strip_map_keys(&tracks, excluded)); }
        obj.insert("animTimeline".into(), Value::Object(tl));
    }
    if let Some(comps) = obj.get("layerComps").and_then(Value::as_array) {
        let next: Vec<Value> = comps.iter().map(|c| match c.as_object().cloned() {
            Some(mut co) => {
                if let Some(ls) = co.get("layerStates").cloned() { co.insert("layerStates".into(), strip_map_keys(&ls, excluded)); }
                Value::Object(co)
            }
            None => c.clone(),
        }).collect();
        obj.insert("layerComps".into(), Value::Array(next));
    }
    Value::Object(obj)
}

fn assert_no_excluded_refs(value: &Value, excluded: &BTreeSet<String>) -> Result<(), PgRwError> {
    if excluded.is_empty() { return Ok(()); }
    let mut stack = vec![value];
    while let Some(v) = stack.pop() {
        match v {
            Value::String(s) if excluded.contains(s.as_str()) => return Err(draft_conflict(REFRESH_MSG)),
            Value::Array(items) => stack.extend(items.iter()),
            Value::Object(map) => {
                for (k, child) in map {
                    if excluded.contains(k.as_str()) { return Err(draft_conflict(REFRESH_MSG)); }
                    stack.push(child);
                }
            }
            _ => {}
        }
    }
    Ok(())
}

/// `projectStudioPublicDraftSource` (`packages/contracts/src/studio-public-draft-projection.ts:211`) 정본 이식.
pub(crate) fn project_studio_public_draft_source(doc: &Value) -> Result<Value, PgRwError> {
    let Some(obj) = doc.as_object() else { return Ok(doc.clone()); };
    let mut source: Map<String, Value> = obj
        .iter()
        .filter(|(k, _)| !matches!(k.as_str(), "publicDraftProjection" | "publicDraftRasterOnly"))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    if !has_public_draft_projection(doc) { return Ok(Value::Object(source)); }
    let policy = parse_policy(doc)?;
    validate_projection_matches_doc(doc, &policy)?;
    if policy.choice == "include" { return Ok(Value::Object(source)); }
    if policy.raster_only {
        let mut out: Map<String, Value> = source
            .into_iter()
            .filter(|(k, _)| matches!(k.as_str(), "community" | "publication" | "publicationSource" | "aiProvenance" | "publishPack"))
            .collect();
        out.insert("publicDraftRasterOnly".into(), Value::Bool(true));
        return Ok(Value::Object(out));
    }
    let mut all_excluded: BTreeSet<String> = policy.master_excluded.iter().cloned().collect();
    for (_, ids) in &policy.pages { all_excluded.extend(ids.iter().cloned()); }
    if let Some(pages) = source.get("pagesList").and_then(Value::as_array).cloned() {
        let filtered: Vec<Value> = pages.iter().enumerate().map(|(i, p)| {
            let ex: BTreeSet<String> = policy.pages.get(i).map(|(_, ids)| ids.iter().cloned().collect()).unwrap_or_default();
            strip_excluded_from_container(p, &ex)
        }).collect();
        source.insert("pagesList".into(), Value::Array(filtered));
    }
    if let Some(master) = source.get("master").cloned() {
        let ex: BTreeSet<String> = policy.master_excluded.iter().cloned().collect();
        source.insert("master".into(), strip_excluded_from_container(&master, &ex));
    }
    let public_candidate = Value::Object(
        source.iter()
            .filter(|(k, _)| !matches!(k.as_str(), "comments" | "characterBible" | "writerRoom" | "releaseSchedule" | "publicationAnalytics" | "publicationAudit"))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
    );
    assert_no_excluded_refs(&public_candidate, &all_excluded)?;
    Ok(Value::Object(source))
}

fn is_private_release_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    matches!(
        k.as_str(),
        "apikey" | "api_key" | "api-key" | "authorization" | "secret"
            | "privatenote" | "privatenotes" | "private_note" | "private_notes"
            | "private-note" | "private-notes" | "providerrequestid"
            | "provider_request_id" | "provider-request-id" | "requestid"
            | "request_id" | "request-id" | "seed" | "rawprompt" | "raw_prompt"
            | "raw-prompt" | "prompt" | "prompttext" | "prompt_text" | "prompt-text"
            | "prompthash" | "prompt_hash" | "prompt-hash" | "promptsha256"
            | "prompt_sha256" | "prompt-sha256" | "reference" | "references"
            | "referenceassets" | "reference_assets" | "reference-assets"
    )
}

fn redact_release_value(val: &Value, depth: usize) -> Value {
    if depth > 64 { return Value::Null; }
    match val {
        Value::Array(items) => Value::Array(items.iter().map(|i| redact_release_value(i, depth + 1)).collect()),
        Value::Object(map) => Value::Object(
            map.iter().filter(|(k, _)| !is_private_release_key(k)).map(|(k, v)| (k.clone(), redact_release_value(v, depth + 1))).collect(),
        ),
        other => other.clone(),
    }
}

fn project_publish_pack(val: &Value) -> Option<Value> {
    let obj = val.as_object()?;
    let mut out = Map::new();
    if let Some(p) = obj.get("profile").and_then(Value::as_str).filter(|p| matches!(*p, "generic" | "webtoon" | "tapas")) { out.insert("profile".into(), json!(p)); }
    if let Some(a) = obj.get("aiUsage").and_then(Value::as_str).filter(|a| matches!(*a, "none" | "assisted" | "generated")) { out.insert("aiUsage".into(), json!(a)); }
    if let Some(d) = obj.get("disclosure").and_then(Value::as_str) { out.insert("disclosure".into(), json!(d.chars().take(1_000).collect::<String>())); }
    (!out.is_empty()).then_some(Value::Object(out))
}

fn project_allowlisted_object(val: &Value, allowed: &[&str]) -> Option<Value> {
    let obj = val.as_object()?;
    let out: Map<String, Value> = obj
        .iter()
        .filter(|(k, _)| allowed.contains(&k.as_str()) && !is_private_release_key(k))
        .map(|(k, v)| (k.clone(), redact_release_value(v, 1)))
        .collect();
    (!out.is_empty()).then_some(Value::Object(out))
}

/// `toPublicCreatorDoc` (`apps/api/src/server/creator-doc-visibility.ts:74`) 정본 이식.
pub(crate) fn sanitize_release_doc(doc: &Value) -> Result<Value, PgRwError> {
    if !doc.is_object() { return Ok(crate::http_types::json_empty_object()); }
    let projected = project_studio_public_draft_source(doc)?;
    let Some(obj) = projected.as_object() else { return Ok(crate::http_types::json_empty_object()); };
    let mut out = Map::new();
    if obj.contains_key("story") {
        if let Some(story) = obj.get("story").and_then(|v| project_allowlisted_object(v, &["version", "format", "title", "synopsis", "chapters", "episodes", "panels", "pages", "scenes", "language", "genre", "tags"])) { out.insert("story".into(), story); }
        if let Some(comm) = obj.get("community").and_then(|v| project_allowlisted_object(v, &["kind", "provenance", "portfolio", "ageRating", "contentWarnings", "language", "tags"])) { out.insert("community".into(), comm); }
    } else {
        for (k, v) in obj {
            if matches!(k.as_str(), "comments" | "characterBible" | "writerRoom" | "releaseSchedule" | "publicationAnalytics" | "publicationAudit" | "publicationSource" | "aiProvenance" | "publication" | "publishPack" | "pagesList") || is_private_release_key(k) { continue; }
            out.insert(k.clone(), redact_release_value(v, 0));
        }
        if let Some(pages) = obj.get("pagesList").and_then(Value::as_array) {
            let clean_pages: Vec<Value> = pages.iter().map(|p| match p.as_object() {
                Some(po) => Value::Object(po.iter().filter(|(pk, _)| pk.as_str() != "review" && !is_private_release_key(pk)).map(|(pk, pv)| (pk.clone(), redact_release_value(pv, 1))).collect()),
                None => redact_release_value(p, 0),
            }).collect();
            out.insert("pagesList".into(), Value::Array(clean_pages));
        }
    }
    if let Some(ai) = obj.get("aiProvenance").and_then(|v| project_allowlisted_object(v, &["version", "mode", "disclosure", "tools", "models", "declaredAt", "assisted", "generated", "humanRatio"])) { out.insert("aiProvenance".into(), ai); }
    if let Some(pub_dir) = obj.get("publication").and_then(|v| project_allowlisted_object(v, &["visibility", "mode", "publishedAt", "canonicalSlug", "community"])) { out.insert("publication".into(), pub_dir); }
    if let Some(pub_src) = obj.get("publicationSource").and_then(|v| project_allowlisted_object(v, &["version", "kind", "workRevision", "sha256", "capturedAt", "rasterOnly"])) { out.insert("publicationSource".into(), pub_src); }
    if let Some(pack) = obj.get("publishPack").and_then(project_publish_pack) { out.insert("publishPack".into(), pack); }
    Ok(redact_release_value(&Value::Object(out), 0))
}

pub(crate) fn build_legacy_release_manifest(
    work_id: &str,
    owner_user_id: &str,
    author_name: &str,
    author_avatar: &str,
    work_revision: i32,
    snapshot: &Value,
    captured_at: &str,
) -> Result<Value, PgRwError> {
    let clean_doc = sanitize_release_doc(snapshot.get("doc").unwrap_or(&Value::Null))?;
    Ok(json!({
        "version": 1, "workId": work_id, "workRevision": work_revision,
        "title": snapshot.get("title").cloned().unwrap_or(json!("")),
        "description": snapshot.get("description").cloned().unwrap_or(json!("")),
        "cover": snapshot.get("cover").cloned().unwrap_or(json!("")),
        "tags": snapshot.get("tags").cloned().unwrap_or(json!([])),
        "format": snapshot.get("format").cloned().unwrap_or(json!("cuttoon")),
        "pages": snapshot.get("pages").cloned().unwrap_or(json!([])),
        "doc": clean_doc,
        "seriesId": snapshot.get("seriesId").cloned().unwrap_or(Value::Null),
        "episodeNo": snapshot.get("episodeNo").cloned().unwrap_or(Value::Null),
        "challengeId": snapshot.get("challengeId").cloned().unwrap_or(Value::Null),
        "remixFromId": snapshot.get("remixFromId").cloned().unwrap_or(Value::Null),
        "author": { "id": owner_user_id, "name": author_name, "avatar": author_avatar },
        "capturedAt": captured_at,
    }))
}
