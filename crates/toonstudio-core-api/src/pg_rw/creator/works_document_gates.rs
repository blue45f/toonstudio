#![forbid(unsafe_code)]
//! `PATCH /api/creator/works/:id` 혼색 원본 보존 게이트(`legacyPigmentArchive`),
//! 시리즈·챌린지 검증, 레거시 출시 스냅샷 생성 트랜잭션 헬퍼.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::admin_nestjs_quality::canonical_json;
use crate::pg_rw::creator::works_bg3d_linked_gates::load_merged_crdt_bytes_tx;
use crate::pg_rw::creator::works_public_draft_guard::{
    build_legacy_release_manifest, AUTHORING_READER_UPGRADE_REQUIRED_CODE,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error};
use crate::pg_rw::studio_live::crdt_tx_append::extract_baseline_doc_reader_capabilities;
use crate::pg_rw::PgRwError;
use crate::realtime::sio::pg17_crdt_db_admission::baseline_doc::has_legacy_pigment_archives;
use crate::realtime::sio::pg17_crdt_guards::{
    decode_yjs_v1_strict, extract_required_reader_capabilities,
    STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::sio::pg17_crdt_scoped_authoring::{
    materialize_authoring_from_crdt, read_crdt_scoped_records, CrdtScopedRecord,
};
use crate::realtime::sio::pg17_crdt_scoped_write::load_reference_sources_tx;

pub const LEGACY_ARCHIVE_INVALID_CODE: &str = "studio_legacy_pigment_archive_invalid";
pub const LEGACY_ARCHIVE_READER_CODE: &str = "studio_legacy_pigment_archive_reader_upgrade_required";

pub(crate) const SELECT_OWNED_SERIES_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text, "userId"::text FROM public."creator_series" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
pub(crate) const NEXT_EPISODE_NO_SQL: &str =
    r#"SELECT COALESCE(MAX("episodeNo")::int8, 0) + 1 FROM public."creator_work" WHERE "seriesId" = $1::text"#;
pub(crate) const TOUCH_SERIES_SQL: &str =
    r#"UPDATE public."creator_series" SET "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text"#;
pub(crate) const SELECT_CHALLENGE_JOIN_SQL: &str = r#"SELECT "id"::text, COALESCE((timezone('UTC', now()) < "startsAt"), false) AS upcoming, COALESCE((timezone('UTC', now()) > "endsAt"), false) AS ended FROM public."creator_challenge" WHERE "id" = $1::text LIMIT 1"#;

pub(crate) const CHECK_RELEASE_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.creator_work_release') IS NOT NULL"#;
pub(crate) const SELECT_AUTHOR_FOR_RELEASE_SQL: &str =
    r#"SELECT "name"::text, "avatar"::text FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
pub(crate) const SELECT_PUB_RELEASE_ID_SQL: &str =
    r#"SELECT "releaseId"::text FROM public."creator_work_publication" WHERE "workId" = $1::text LIMIT 1"#;
pub(crate) const SELECT_EXISTING_RELEASE_SQL: &str =
    r#"SELECT "id"::text FROM public."creator_work_release" WHERE "workId" = $1::text AND ("workRevision" = $2::int4 OR "fingerprint" = $3::text) LIMIT 1"#;
pub(crate) const SELECT_NEXT_RELEASE_NO_SQL: &str =
    r#"SELECT COALESCE(MAX("releaseNo"), 0)::int4 + 1 FROM public."creator_work_release" WHERE "workId" = $1::text"#;
pub(crate) const INSERT_WORK_RELEASE_SQL: &str = r#"INSERT INTO public."creator_work_release" ("id", "workId", "ownerUserId", "releaseNo", "workRevision", "fingerprint", "manifest", "state", "publishedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, $6::text, $7::jsonb, 'published', now(), now(), now())"#;

const EXT_KEYS: [&str; 7] = [
    "psdGroupId", "psdRasterSourceId", "psdSource", "psdFolderPath",
    "colorizeMask", "colorizeMaskEnabled", "linked3dCorrection",
];

fn arch_err(msg: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(LEGACY_ARCHIVE_INVALID_CODE.to_string()), message: msg.to_string(), details: None }
}

fn is_archive_id(raw: &str) -> bool {
    !raw.is_empty() && raw.encode_utf16().count() <= 160 && !raw.chars().any(char::is_control)
}

#[derive(Debug, Clone)]
struct ArchiveMeta {
    source_element_id: String,
    source_group_id: Option<String>,
    has_source_group_id: bool,
    source_index: usize,
    source_hidden: Option<bool>,
    has_source_hidden: bool,
}

fn parse_archive_meta(val: &Value) -> Option<ArchiveMeta> {
    let obj = val.as_object()?;
    if obj.keys().any(|k| !matches!(k.as_str(), "version" | "sourceElementId" | "sourceGroupId" | "sourceIndex" | "sourceHidden")) {
        return None;
    }
    if obj.get("version").and_then(Value::as_u64) != Some(1) { return None; }
    let source_element_id = obj.get("sourceElementId").and_then(Value::as_str).filter(|s| is_archive_id(s))?.to_string();
    let source_index = usize::try_from(obj.get("sourceIndex").and_then(Value::as_u64)?).ok()?;
    let has_source_group_id = obj.contains_key("sourceGroupId");
    let source_group_id = if has_source_group_id {
        Some(obj.get("sourceGroupId").and_then(Value::as_str).filter(|s| is_archive_id(s))?.to_string())
    } else { None };
    let has_source_hidden = obj.contains_key("sourceHidden");
    let source_hidden = if has_source_hidden {
        Some(obj.get("sourceHidden").and_then(Value::as_bool)?)
    } else { None };
    Some(ArchiveMeta { source_element_id, source_group_id, has_source_group_id, source_index, source_hidden, has_source_hidden })
}

fn is_archive_source(el: &Map<String, Value>) -> bool {
    let kind = el.get("kind").and_then(Value::as_str).unwrap_or("freehand");
    let mode = el.get("mode").and_then(Value::as_str).unwrap_or("pen");
    if el.get("type").and_then(Value::as_str) != Some("draw") || kind != "freehand" || mode != "pen" {
        return false;
    }
    let Some(mat) = el.get("brushEnginePrograms").and_then(|p| p.get("material")).and_then(Value::as_object) else {
        return false;
    };
    match mat.get("version").and_then(Value::as_u64) {
        Some(1) => mat.get("slots").and_then(|s| s.get("pigment")).and_then(Value::as_str) == Some("pigment-mixbox"),
        Some(2) => mat.get("runtime").and_then(|r| r.get("bindings")).and_then(Value::as_array)
            .is_some_and(|bs| bs.iter().any(|b| b.get("providerId").and_then(Value::as_str) == Some("mixbox-js-v2"))),
        _ => false,
    }
}

fn same_archive_element(left: &Map<String, Value>, right: &Map<String, Value>) -> bool {
    let strip = |m: &Map<String, Value>| -> Value {
        Value::Object(m.iter().filter(|(k, _)| k.as_str() != "groupId").map(|(k, v)| (k.clone(), v.clone())).collect())
    };
    canonical_json(&strip(left)) == canonical_json(&strip(right))
}

fn restored_element(el: &Map<String, Value>, meta: &ArchiveMeta) -> Value {
    let mut out: Map<String, Value> = el
        .iter()
        .filter(|(k, _)| !matches!(k.as_str(), "legacyPigmentArchive" | "groupId" | "hidden"))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    out.insert("id".into(), Value::String(meta.source_element_id.clone()));
    if meta.has_source_group_id {
        if let Some(ref gid) = meta.source_group_id { out.insert("groupId".into(), Value::String(gid.clone())); }
    }
    if meta.has_source_hidden {
        if let Some(h) = meta.source_hidden { out.insert("hidden".into(), Value::Bool(h)); }
    }
    Value::Object(out)
}

fn canonical_v6_source(src: &Map<String, Value>) -> Value {
    let mut out: Map<String, Value> = src.iter().filter(|(k, _)| !EXT_KEYS.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect();
    let Some(pts) = src.get("points").and_then(Value::as_array).filter(|a| a.len() % 2 == 0) else { return Value::Object(out); };
    let count = pts.len() / 2;
    out.entry("kind").or_insert_with(|| json!("freehand"));
    out.entry("mode").or_insert_with(|| json!("pen"));
    if !out.contains_key("pressures") {
        let fill = if matches!(src.get("pressureModel").and_then(Value::as_str), Some("linear-full-v1" | "linear-residual-v2" | "linear-residual-path-v3")) { 1.0 } else { 0.5 };
        out.insert("pressures".into(), Value::Array(vec![json!(fill); count]));
    }
    for k in ["tiltXs", "tiltYs", "twists", "speeds", "tangentialPressures"] {
        if !out.contains_key(k) { out.insert(k.into(), Value::Array(vec![json!(0); count])); }
    }
    Value::Object(out)
}

#[derive(Clone)]
struct ArchiveContainer {
    elements: Vec<Map<String, Value>>,
    by_id: BTreeMap<String, (usize, Map<String, Value>)>,
    archives: BTreeMap<String, (Map<String, Value>, ArchiveMeta)>,
    groups: BTreeMap<String, Map<String, Value>>,
}

fn extract_containers(doc: &Value) -> Result<BTreeMap<String, ArchiveContainer>, PgRwError> {
    let obj = doc.as_object();
    let mut values: Vec<(String, &Value, bool)> = Vec::new();
    if let Some(pages) = obj.and_then(|o| o.get("pagesList")).and_then(Value::as_array) {
        for raw in pages {
            let pid = raw.get("id").and_then(Value::as_str).filter(|s| !s.is_empty())
                .ok_or_else(|| arch_err("이전 혼색 원본의 페이지 식별자를 확인할 수 없어요."))?;
            values.push((format!("page:{pid}"), raw, false));
        }
    }
    if let Some(master) = obj.and_then(|o| o.get("master")) {
        values.push(("master".to_string(), master, true));
    }
    let mut out = BTreeMap::new();
    let mut identities = BTreeSet::new();
    for (key, raw, is_master) in values {
        let Some(els) = raw.get("elements").and_then(Value::as_array) else {
            return Err(arch_err("이전 혼색 원본의 요소 목록이 올바르지 않아요."));
        };
        if out.contains_key(&key) { return Err(arch_err("이전 혼색 원본의 요소 목록이 올바르지 않아요.")); }
        let mut groups = BTreeMap::new();
        if let Some(gs) = raw.get("groups").and_then(Value::as_array) {
            for g in gs {
                if let (Some(go), Some(gid)) = (g.as_object(), g.get("id").and_then(Value::as_str)) {
                    groups.insert(gid.to_string(), go.clone());
                }
            }
        }
        let (mut elements, mut by_id, mut archives) = (Vec::new(), BTreeMap::new(), BTreeMap::new());
        for (idx, raw_el) in els.iter().enumerate() {
            let Some(el) = raw_el.as_object() else { return Err(arch_err("이전 혼색 원본의 요소 식별자가 중복되거나 올바르지 않아요.")); };
            let Some(eid) = el.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
                return Err(arch_err("이전 혼색 원본의 요소 식별자가 중복되거나 올바르지 않아요."));
            };
            if !identities.insert(eid.to_string()) { return Err(arch_err("이전 혼색 원본의 요소 식별자가 중복되거나 올바르지 않아요.")); }
            elements.push(el.clone());
            by_id.insert(eid.to_string(), (idx, el.clone()));
            if let Some(raw_arch) = el.get("legacyPigmentArchive") {
                let Some(meta) = parse_archive_meta(raw_arch) else { return Err(arch_err("이전 혼색 원본의 복원 정보가 손상됐어요.")); };
                if eid == meta.source_element_id || el.get("hidden").and_then(Value::as_bool) != Some(true) || !is_archive_source(el) {
                    return Err(arch_err("이전 혼색 원본의 복원 정보가 손상됐어요."));
                }
                if is_master && (el.contains_key("groupId") || meta.has_source_group_id) {
                    return Err(arch_err("마스터 원본에는 페이지 그룹 관계를 기록할 수 없어요."));
                }
                archives.insert(eid.to_string(), (el.clone(), meta));
            }
        }
        out.insert(key, ArchiveContainer { elements, by_id, archives, groups });
    }
    Ok(out)
}

fn assert_new_archive_context(key: &str, c: &ArchiveContainer, el: &Map<String, Value>) -> Result<(), PgRwError> {
    if key == "master" { return Ok(()); }
    let gid = el.get("groupId").and_then(Value::as_str);
    let grp = gid.and_then(|g| c.groups.get(g));
    if grp.is_none_or(|g| g.get("hidden").and_then(Value::as_bool) != Some(true) || g.get("locked").and_then(Value::as_bool) != Some(true)) {
        return Err(arch_err("새 이전 혼색 원본은 숨김·잠금 보관 그룹에 만들어야 해요."));
    }
    if c.elements.iter().any(|cand| cand.get("groupId").and_then(Value::as_str) == gid && cand.get("id").and_then(Value::as_str).is_none_or(|id| !c.archives.contains_key(id))) {
        return Err(arch_err("새 이전 혼색 보관 그룹에는 보관 원본만 포함할 수 있어요."));
    }
    Ok(())
}

fn assert_imported_archive_context(key: &str, c: &ArchiveContainer, el: &Map<String, Value>) -> Result<(), PgRwError> {
    if key != "master" && el.contains_key("groupId") {
        let ok = el.get("groupId").and_then(Value::as_str).is_some_and(|g| c.groups.contains_key(g));
        if !ok { return Err(arch_err("가져온 이전 혼색 보관 원본의 현재 그룹 참조가 올바르지 않아요.")); }
    }
    Ok(())
}

pub(crate) fn has_crdt_legacy_pigment_archives(doc: &MaterializedDoc) -> bool {
    let Some(Some(strokes)) = doc.get_map_root("strokes") else { return false; };
    for (_, val) in strokes.iter() {
        let YVal::YMap(id) = val else { continue; };
        let Some(stroke) = doc.get_nested_map(*id) else { continue; };
        match stroke.get("extensions") {
            Some(YVal::YMap(ext_id)) => {
                if doc.get_nested_map(*ext_id).is_some_and(|m| m.has("legacyPigmentArchive")) { return true; }
            }
            Some(YVal::Object(entries))
                if entries.iter().any(|(k, _)| k == "legacyPigmentArchive") => { return true; }
            _ => {}
        }
    }
    false
}

fn records_to_document(records: &[CrdtScopedRecord]) -> Value {
    let mut pages: BTreeMap<&str, (Vec<Value>, Vec<Value>)> = BTreeMap::new();
    for r in records {
        if r.kind != "stroke" && r.kind != "group" { continue; }
        let entry = pages.entry(r.page_id.as_str()).or_default();
        if r.kind == "stroke" { entry.0.push(r.value.clone()); } else { entry.1.push(r.value.clone()); }
    }
    Value::Object(Map::from_iter([(
        "pagesList".into(),
        Value::Array(pages.into_iter().map(|(pid, (els, gs))| json!({ "id": pid, "elements": els, "groups": gs })).collect()),
    )]))
}

pub(crate) fn assert_legacy_pigment_archive_transition(
    before: &Value,
    after: &Value,
    represented_ids: &BTreeSet<String>,
) -> Result<(), PgRwError> {
    if !has_legacy_pigment_archives(before) && !has_legacy_pigment_archives(after) { return Ok(()); }
    let previous = extract_containers(before)?;
    let next = extract_containers(after)?;
    let prev_el_ids: BTreeSet<String> = previous.values().flat_map(|c| c.by_id.keys().cloned()).collect();
    for (key, container) in &previous {
        let candidate = next.get(key);
        if candidate.is_none() && key.starts_with("page:") { continue; }
        for (id, (prev_el, _)) in &container.archives {
            if represented_ids.contains(id) { continue; }
            if let Some((cur_el, _)) = candidate.and_then(|c| c.archives.get(id)) {
                if !same_archive_element(cur_el, prev_el) { return Err(arch_err("이미 보관한 이전 혼색 원본을 바꿀 수 없어요.")); }
                continue;
            }
            if candidate.is_some_and(|c| c.by_id.contains_key(id)) {
                return Err(arch_err("이전 혼색 원본이 누락되거나 복원 정보가 제거됐어요. 최신 버전에서 동기화한 뒤 저장해 주세요."));
            }
        }
    }
    for (key, container) in &next {
        let old = previous.get(key);
        for (id, (el, meta)) in &container.archives {
            if old.is_some_and(|o| o.archives.contains_key(id)) { continue; }
            if prev_el_ids.contains(id) { return Err(arch_err("기존 요소 식별자를 이전 혼색 보관본에 재사용할 수 없어요.")); }
            let src_entry = old.and_then(|o| o.by_id.get(&meta.source_element_id));
            let is_restorable = src_entry.is_some_and(|(_, s)| !s.contains_key("legacyPigmentArchive") && s.get("type").and_then(Value::as_str) == Some("draw") && !is_archive_source(s));
            if src_entry.is_none() || is_restorable {
                if src_entry.is_none() && prev_el_ids.contains(&meta.source_element_id) {
                    return Err(arch_err("다른 페이지의 요소를 이전 혼색 원본으로 바꿀 수 없어요."));
                }
                assert_imported_archive_context(key, container, el)?;
                continue;
            }
            let (src_idx, src_el) = src_entry.unwrap();
            assert_new_archive_context(key, container, el)?;
            if src_el.contains_key("legacyPigmentArchive")
                || *src_idx != meta.source_index
                || !is_archive_source(src_el)
                || canonical_json(&Value::Object(src_el.clone())) != canonical_json(&restored_element(el, meta))
            {
                return Err(arch_err("보관본이 실제 이전 혼색 원본과 일치하지 않아요."));
            }
        }
    }
    Ok(())
}

fn source_authority(baseline: &Value, before_doc: &Value, after_doc: &Value) -> Result<Value, PgRwError> {
    let original = extract_containers(baseline)?;
    let before = extract_containers(before_doc)?;
    let after = extract_containers(after_doc)?;
    let before_ids: BTreeSet<String> = before.values().flat_map(|c| c.by_id.keys().cloned()).collect();
    let mut replacements: BTreeMap<String, Value> = BTreeMap::new();
    let mut restored_archives: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for (key, container) in &after {
        for (id, (el, meta)) in &container.archives {
            if let Some((known_el, _)) = original.get(key).and_then(|c| c.archives.get(id)) {
                if !before_ids.contains(id) && before.contains_key(key) {
                    restored_archives.entry(key.clone()).or_default().push(Value::Object(known_el.clone()));
                }
            }
            if let (Some((_, src)), Some((_, cur))) = (
                original.get(key).and_then(|c| c.by_id.get(&meta.source_element_id)),
                before.get(key).and_then(|c| c.by_id.get(&meta.source_element_id)),
            ) {
                if !src.contains_key("legacyPigmentArchive") {
                    let src_val = Value::Object(src.clone());
                    let cur_json = canonical_json(&Value::Object(cur.clone()));
                    if canonical_json(&restored_element(el, meta)) == canonical_json(&src_val)
                        && (cur_json == canonical_json(&src_val) || cur_json == canonical_json(&canonical_v6_source(src)))
                    {
                        replacements.insert(meta.source_element_id.clone(), src_val);
                    }
                }
            }
        }
    }
    if replacements.is_empty() && restored_archives.is_empty() { return Ok(before_doc.clone()); }
    let Some(mut root) = before_doc.as_object().cloned() else { return Ok(before_doc.clone()); };
    let patch_container = |val: &Value, key: &str| -> Value {
        let Some(mut co) = val.as_object().cloned() else { return val.clone(); };
        if let Some(els) = co.get("elements").and_then(Value::as_array) {
            let mut next: Vec<Value> = els.iter().map(|e| e.get("id").and_then(Value::as_str).and_then(|id| replacements.get(id)).cloned().unwrap_or_else(|| e.clone())).collect();
            if let Some(extra) = restored_archives.get(key) { next.extend(extra.iter().cloned()); }
            co.insert("elements".into(), Value::Array(next));
        }
        Value::Object(co)
    };
    if let Some(pages) = root.get("pagesList").and_then(Value::as_array).cloned() {
        root.insert("pagesList".into(), Value::Array(pages.iter().map(|p| match p.get("id").and_then(Value::as_str) {
            Some(pid) => patch_container(p, &format!("page:{pid}")),
            None => p.clone(),
        }).collect()));
    }
    if let Some(master) = root.get("master").cloned() { root.insert("master".into(), patch_container(&master, "master")); }
    Ok(Value::Object(root))
}

fn check_doc_reader_caps(doc: &Value, reader_capabilities: &[String]) -> Result<(), PgRwError> {
    let req = extract_baseline_doc_reader_capabilities(doc);
    let missing: Vec<&String> = req.iter().filter(|c| !reader_capabilities.iter().any(|r| r == *c)).collect();
    if missing.is_empty() { return Ok(()); }
    if missing.iter().any(|c| c.as_str() == STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY) {
        return Err(PgRwError::Conflict { code: Some(LEGACY_ARCHIVE_READER_CODE.into()), message: "획의 원본·편집 정보를 유지하려면 최신 버전에서 원고를 동기화한 뒤 저장해 주세요.".into(), details: None });
    }
    Err(PgRwError::Conflict { code: Some(AUTHORING_READER_UPGRADE_REQUIRED_CODE.into()), message: "편집 정보를 모두 유지하려면 최신 버전에서 원고를 다시 열어 주세요.".into(), details: Some(json!({ "requiredReaderCapabilities": missing })) })
}

pub(crate) async fn assert_legacy_pigment_archive_rest_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    previous_doc: &Value,
    candidate_doc: &Value,
    reader_capabilities: &[String],
) -> Result<(), PgRwError> {
    check_doc_reader_caps(previous_doc, reader_capabilities)?;
    check_doc_reader_caps(candidate_doc, reader_capabilities)?;
    let merged_bytes = load_merged_crdt_bytes_tx(tx, work_id, LEGACY_ARCHIVE_INVALID_CODE).await?;
    let merged_update = decode_yjs_v1_strict(&merged_bytes).map_err(|_| arch_err("원고 CRDT 기록을 읽지 못했어요."))?;
    let crdt_readers = extract_required_reader_capabilities(&merged_update);
    let missing_crdt: Vec<&String> = crdt_readers.iter().filter(|c| !reader_capabilities.iter().any(|r| r == *c)).collect();
    if !missing_crdt.is_empty() {
        if missing_crdt.iter().any(|c| c.as_str() == STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY) {
            return Err(PgRwError::Conflict { code: Some(LEGACY_ARCHIVE_READER_CODE.into()), message: "획의 원본·편집 정보를 유지하려면 최신 버전에서 원고를 동기화한 뒤 저장해 주세요.".into(), details: None });
        }
        return Err(PgRwError::Conflict { code: Some(AUTHORING_READER_UPGRADE_REQUIRED_CODE.into()), message: "편집 정보를 모두 유지하려면 최신 버전에서 원고를 다시 열어 주세요.".into(), details: Some(json!({ "requiredReaderCapabilities": missing_crdt })) });
    }
    let crdt_doc = MaterializedDoc::from_update(&merged_update).map_err(|_| arch_err("원고 CRDT 기록을 읽지 못했어요."))?;
    if !has_legacy_pigment_archives(previous_doc) && !has_legacy_pigment_archives(candidate_doc) && !has_crdt_legacy_pigment_archives(&crdt_doc) {
        return Ok(());
    }
    let ref_sources = load_reference_sources_tx(tx, work_id, previous_doc, &[&merged_update])
        .await.map_err(|_| arch_err("원고 CRDT 참조 원본을 확인하지 못했어요."))?;
    let authoritative = materialize_authoring_from_crdt(previous_doc, &crdt_doc, &ref_sources)
        .map_err(|_| arch_err("원고 CRDT 상태를 재구성하지 못했어요."))?;
    let records = read_crdt_scoped_records(previous_doc, &crdt_doc, &ref_sources)
        .map_err(|_| arch_err("원고 CRDT 기록을 읽지 못했어요."))?;
    check_doc_reader_caps(previous_doc, reader_capabilities)?;
    check_doc_reader_caps(&authoritative, reader_capabilities)?;
    let represented = extract_containers(&records_to_document(&records))?;
    let mut represented_ids = BTreeSet::new();
    for (key, c) in extract_containers(previous_doc)? {
        for (id, (prev_el, _)) in c.archives {
            if let Some((rec_el, _)) = represented.get(&key).and_then(|rc| rc.archives.get(&id)) {
                if !same_archive_element(&prev_el, rec_el) { return Err(arch_err("저장한 이전 혼색 원본과 팀 편집 원본이 일치하지 않아요.")); }
                represented_ids.insert(id);
            }
        }
    }
    assert_legacy_pigment_archive_transition(previous_doc, &authoritative, &represented_ids)?;
    let authority = source_authority(previous_doc, &authoritative, candidate_doc)?;
    assert_legacy_pigment_archive_transition(&authority, candidate_doc, &BTreeSet::new())
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct SeriesChallengeCtx<'a> {
    pub actor_user_id: &'a str,
    pub locked_series_id: Option<&'a str>,
    pub locked_episode_no: Option<i32>,
    pub next_series_id: Option<&'a str>,
    pub series_provided: bool,
    pub locked_challenge_id: Option<&'a str>,
    pub next_challenge_id: Option<&'a str>,
    pub challenge_provided: bool,
}

pub(crate) async fn validate_series_and_challenge_tx(
    tx: &Transaction<'_>,
    ctx: SeriesChallengeCtx<'_>,
) -> Result<(Option<String>, Option<i32>, Option<String>, Option<String>), PgRwError> {
    let mut final_series = ctx.locked_series_id.map(str::to_string);
    let mut final_episode = ctx.locked_episode_no;
    let mut bump_series_id = None;
    if ctx.series_provided && ctx.next_series_id != ctx.locked_series_id {
        match ctx.next_series_id {
            Some(sid) => {
                let Some(row) = tx.query_opt(SELECT_OWNED_SERIES_FOR_UPDATE_SQL, &[&sid]).await.map_err(map_creator_pg_error)? else {
                    return Err(PgRwError::NotFound("시리즈를 찾을 수 없어요.".into()));
                };
                if row.try_get::<_, String>(1).map_err(decode_err)? != ctx.actor_user_id {
                    return Err(PgRwError::Forbidden("내 시리즈에만 회차를 추가할 수 있어요.".into()));
                }
                let next_ep_i64: i64 = tx.query_one(NEXT_EPISODE_NO_SQL, &[&sid]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
                let next_ep = i32::try_from(next_ep_i64).map_err(|_| PgRwError::Conflict { code: None, message: "시리즈 회차 번호 상한에 도달했어요.".into(), details: None })?;
                final_series = Some(sid.to_string());
                final_episode = Some(next_ep);
                bump_series_id = Some(sid.to_string());
            }
            None => { final_series = None; final_episode = None; }
        }
    }
    let mut final_challenge = ctx.locked_challenge_id.map(str::to_string);
    if ctx.challenge_provided && ctx.next_challenge_id != ctx.locked_challenge_id {
        if let Some(cid) = ctx.next_challenge_id {
            let Some(row) = tx.query_opt(SELECT_CHALLENGE_JOIN_SQL, &[&cid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound("챌린지를 찾을 수 없어요.".into()));
            };
            let upcoming = row.try_get::<_, Option<bool>>(1).map_err(decode_err)?.unwrap_or(false);
            let ended = row.try_get::<_, Option<bool>>(2).map_err(decode_err)?.unwrap_or(false);
            if ended { return Err(PgRwError::BadRequest("이미 마감된 챌린지예요.".into())); }
            if upcoming { return Err(PgRwError::BadRequest("아직 시작 전인 챌린지예요.".into())); }
            final_challenge = Some(cid.to_string());
        } else { final_challenge = None; }
    }
    Ok((final_series, final_episode, final_challenge, bump_series_id))
}

pub(crate) async fn insert_legacy_work_release_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    owner_user_id: &str,
    work_revision: i32,
    snapshot: &Value,
) -> Result<(), PgRwError> {
    let has_table: bool = tx.query_one(CHECK_RELEASE_TABLE_SQL, &[]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
    if !has_table { return Ok(()); }
    if tx.query_opt(SELECT_PUB_RELEASE_ID_SQL, &[&work_id]).await.map_err(map_creator_pg_error)?.is_some() { return Ok(()); }
    let author_row = tx.query_opt(SELECT_AUTHOR_FOR_RELEASE_SQL, &[&owner_user_id]).await.map_err(map_creator_pg_error)?;
    let (author_name, author_avatar) = match author_row {
        Some(r) => (
            r.try_get::<_, Option<String>>(0).map_err(decode_err)?.unwrap_or_else(|| "익명".into()),
            r.try_get::<_, Option<String>>(1).map_err(decode_err)?.unwrap_or_else(|| "#7c5cfc".into()),
        ),
        None => ("익명".into(), "#7c5cfc".into()),
    };
    let captured_at = crate::crypto::format_iso8601_utc(crate::crypto::unix_timestamp_ms());
    let manifest = build_legacy_release_manifest(work_id, owner_user_id, &author_name, &author_avatar, work_revision, snapshot, &captured_at)?;
    let fingerprint = sha256_hex(canonical_json(&manifest).as_bytes());
    if tx.query_opt(SELECT_EXISTING_RELEASE_SQL, &[&work_id, &work_revision, &fingerprint]).await.map_err(map_creator_pg_error)?.is_some() { return Ok(()); }
    let release_no: i32 = tx.query_one(SELECT_NEXT_RELEASE_NO_SQL, &[&work_id]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
    let rid = random_uuid_v4();
    tx.execute(INSERT_WORK_RELEASE_SQL, &[&rid, &work_id, &owner_user_id, &release_no, &work_revision, &fingerprint, &manifest]).await.map_err(map_creator_pg_error)?;
    Ok(())
}

#[cfg(test)]
#[path = "works_document_gates_tests.rs"]
mod tests;
