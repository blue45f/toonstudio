#![forbid(unsafe_code)]
//! BG3D 6패스 봉인 번들 트랜잭션 DB admission 검증(`assertStudioCrdtBg3dBundleAdmission` 1:1 포트).
//!
//! - 정본 테이블: `public."studio_bg3d_bundle_revision"`, `public."studio_bg3d_bundle_artifact"` (`0121`).
//! - 런타임 DDL 금지(`to_regclass` 존재 확인만 수행), LWW 패배 후보 revision·`pageId`/`layerId`까지 차단.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::pg_rw::creator::bg3d_bundle_contract::{
    exact_keys, hash_canonical_json, is_manifest_id, object_matches_expected,
    parse_bundle_manifest, parse_object_reference, ParsedBg3dManifest, BG3D_ARTIFACT_ROLES,
    BG3D_CAPABILITY_V1, BG3D_CAPABILITY_V2, BG3D_PASS_ROLES,
};
use crate::pg_rw::creator::is_sha256_prefixed;
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    enforce_reader_capabilities, DocIndex, STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
    STUDIO_DELETION_ACKS_ROOT, STUDIO_DELETION_OPS_ROOT,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YMapData, YVal};
use crate::realtime::sio::pg17_crdt_root_schema::primitives::{
    is_bounded_studio_crdt_id, js_decode_uri_component, js_encode_uri_component,
    STUDIO_BG3D_BUNDLE_ACTIVE_ROOT,
};
use crate::realtime::yjs_protocol_v1::{ItemContent, ItemParent, Lib0Any, YjsItem, YjsStruct, YjsUpdate};

const CHECK_BG3D_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.studio_bg3d_bundle_revision') IS NOT NULL"#;
const SELECT_BG3D_VERSIONS_SQL: &str = r#"SELECT DISTINCT ("manifest"->>'version')::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text"#;
const SELECT_BG3D_REVISION_SQL: &str = r#"SELECT "manifestHash"::text, "manifest", "state"::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text LIMIT 1"#;
const SELECT_BG3D_ARTIFACTS_SQL: &str = r#"SELECT "role"::text, "contentHash"::text, "byteSize"::int8, "objectReference" FROM public."studio_bg3d_bundle_artifact" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text"#;

const REVISION_MAX_BYTES: usize = 1_024;
const MAX_LOCATE_DEPTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Bg3dRevisionEntry {
    pub raw: String,
    pub version: u8,
    pub page_id: String,
    pub bundle_id: String,
    pub render_revision_id: String,
    pub parent_revision_id: Option<String>,
    pub manifest_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Bg3dImageRefData {
    pub bundle_id: String,
    pub render_revision_id: String,
    pub manifest_hash: String,
    pub role: String,
    pub element_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Bg3dImageSnapshot {
    pub page_id: String,
    pub layer_id: String,
    pub deleted: bool,
    pub src: Option<String>,
    pub image_ref: Bg3dImageRefData,
}

#[derive(Debug, Clone)]
pub(crate) struct VerifiedSealedBg3dRecord {
    pub manifest: ParsedBg3dManifest,
    pub manifest_hash: String,
    pub state: String,
    pub artifact_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Bg3dCandidateLocation {
    pub element_id: String,
    pub property: &'static str,
    pub value: Option<String>,
}

#[derive(Debug, Default)]
pub(crate) struct Bg3dCrdtSnapshot {
    pub revisions: BTreeMap<String, Bg3dRevisionEntry>,
    pub heads: BTreeMap<String, String>,
    pub images: BTreeMap<String, Bg3dImageSnapshot>,
    pub candidate_refs: BTreeSet<Bg3dImageRefData>,
}

fn revision_key(page_id: &str, bundle_id: &str, render_revision_id: &str) -> Option<String> {
    serde_json::to_string(&[page_id, bundle_id, render_revision_id]).ok()
}

pub(crate) fn bg3d_source_hash(src: &str) -> Option<String> {
    if let Some(hex) = src.strip_prefix("bg3d-lt-artifact://sha256/") {
        return (hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
            .then(|| format!("sha256:{hex}"));
    }
    let cas = src.strip_prefix("studio-opfs-cas:")?;
    is_sha256_prefixed(cas).then(|| cas.to_owned())
}

fn parse_revision_str(raw: &str) -> Result<Bg3dRevisionEntry, CrdtStoreError> {
    if raw.len() > REVISION_MAX_BYTES {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let val: Value = serde_json::from_str(raw).map_err(|_| CrdtStoreError::InvalidPayload)?;
    let obj = val.as_object().ok_or(CrdtStoreError::InvalidPayload)?;
    if !exact_keys(
        obj,
        &["bundleId", "manifestHash", "pageId", "parentRevisionId", "renderRevisionId", "version"],
    ) {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let version = match obj.get("version").and_then(Value::as_u64) {
        Some(1) => 1u8,
        Some(2) => 2u8,
        _ => return Err(CrdtStoreError::InvalidPayload),
    };
    let req_id = |k: &str| {
        obj.get(k)
            .and_then(Value::as_str)
            .filter(|s| is_manifest_id(s))
            .map(str::to_owned)
            .ok_or(CrdtStoreError::InvalidPayload)
    };
    let parent_revision_id = match obj.get("parentRevisionId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_manifest_id(s) => Some(s.clone()),
        _ => return Err(CrdtStoreError::InvalidPayload),
    };
    let manifest_hash = obj
        .get("manifestHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_prefixed(s))
        .ok_or(CrdtStoreError::InvalidPayload)?
        .to_owned();
    Ok(Bg3dRevisionEntry {
        raw: raw.to_owned(),
        version,
        page_id: req_id("pageId")?,
        bundle_id: req_id("bundleId")?,
        render_revision_id: req_id("renderRevisionId")?,
        parent_revision_id,
        manifest_hash,
    })
}

fn parse_image_ref_yval(val: &YVal) -> Option<Bg3dImageRefData> {
    if val.as_object()?.len() != 6 || val.obj_get("kind")?.as_str()? != "bg3d-sixpass-bundle" {
        return None;
    }
    let bundle_id = val.obj_get("bundleId")?.as_str()?;
    let render_revision_id = val.obj_get("renderRevisionId")?.as_str()?;
    let manifest_hash = val.obj_get("manifestHash")?.as_str()?;
    let role = val.obj_get("role")?.as_str()?;
    let element_id = val.obj_get("elementId")?.as_str()?;
    if !BG3D_PASS_ROLES.contains(&role)
        || !is_sha256_prefixed(manifest_hash)
        || !is_manifest_id(bundle_id)
        || !is_manifest_id(render_revision_id)
        || !is_manifest_id(element_id)
    {
        return None;
    }
    Some(Bg3dImageRefData {
        bundle_id: bundle_id.to_owned(),
        render_revision_id: render_revision_id.to_owned(),
        manifest_hash: manifest_hash.to_owned(),
        role: role.to_owned(),
        element_id: element_id.to_owned(),
    })
}

fn read_scene_props_yval(record: &YMapData) -> BTreeMap<String, YVal> {
    let mut result = BTreeMap::new();
    for prefix in ["base:", "prop:"] {
        for (k, v) in record.iter() {
            if let Some(p) = k.strip_prefix(prefix) {
                result.insert(p.to_owned(), v.clone());
            }
        }
    }
    for (k, v) in record.iter() {
        if let Some(p) = k.strip_prefix("unset:") {
            if v.as_bool() == Some(true) {
                result.remove(p);
            }
        }
    }
    result
}

fn active_deletion_targets(doc: &MaterializedDoc) -> Result<BTreeSet<String>, CrdtStoreError> {
    let get_opt = |name: &str| match doc.get_map_root(name) {
        None => Ok(None),
        Some(None) => Err(CrdtStoreError::InvalidPayload),
        Some(Some(m)) => Ok(Some(m)),
    };
    let ops = get_opt(STUDIO_DELETION_OPS_ROOT)?;
    let acks = get_opt(STUDIO_DELETION_ACKS_ROOT)?;
    let mut active = BTreeSet::new();
    if let Some(ops_map) = ops {
        for (op_id, val) in ops_map.iter() {
            if let Some(target) = val.as_str() {
                if acks.and_then(|m| m.get(op_id)).and_then(YVal::as_str) != Some(target) {
                    active.insert(target.to_owned());
                }
            }
        }
    }
    Ok(active)
}

pub(crate) fn snapshot_bg3d_crdt(doc: &MaterializedDoc) -> Result<Bg3dCrdtSnapshot, CrdtStoreError> {
    let mut snap = Bg3dCrdtSnapshot::default();
    if let Some(rev_opt) = doc.get_map_root(STUDIO_BG3D_BUNDLE_REVISIONS_ROOT) {
        for (key, val) in rev_opt.ok_or(CrdtStoreError::InvalidPayload)?.iter() {
            let entry = parse_revision_str(val.as_str().ok_or(CrdtStoreError::InvalidPayload)?)?;
            if revision_key(&entry.page_id, &entry.bundle_id, &entry.render_revision_id).as_deref() != Some(key) {
                return Err(CrdtStoreError::InvalidPayload);
            }
            snap.revisions.insert(key.to_owned(), entry);
        }
    }
    if let Some(head_opt) = doc.get_map_root(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT) {
        for (key, val) in head_opt.ok_or(CrdtStoreError::InvalidPayload)?.iter() {
            snap.heads.insert(key.to_owned(), val.as_str().ok_or(CrdtStoreError::InvalidPayload)?.to_owned());
        }
    }
    let deleted_targets = active_deletion_targets(doc)?;
    for root_name in doc.root_names().filter(|r| r.starts_with("scene-element:")) {
        let Some(Some(record)) = doc.get_map_root(root_name) else { continue; };
        if record.get("type").and_then(YVal::as_str) != Some("reference") { continue; }
        let props = read_scene_props_yval(record);
        let Some(img_ref) = props.get("bg3dLtBundleReference").and_then(parse_image_ref_yval) else {
            if props.get("src").and_then(YVal::as_str).is_some_and(|s| s.starts_with("bg3d-lt-artifact:")) {
                return Err(CrdtStoreError::InvalidPayload);
            }
            continue;
        };
        let req_str = |k: &str| {
            record.get(k).and_then(YVal::as_str).filter(|s| is_bounded_studio_crdt_id(s)).ok_or(CrdtStoreError::InvalidPayload)
        };
        let (id, page_id, layer_id) = (req_str("id")?, req_str("pageId")?, req_str("layerId")?);
        let del_target = serde_json::to_string(&["scene", id]).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let deleted = record.get("deleted").and_then(YVal::as_bool) == Some(true) || deleted_targets.contains(&del_target);
        snap.images.insert(
            id.to_owned(),
            Bg3dImageSnapshot {
                page_id: page_id.to_owned(),
                layer_id: layer_id.to_owned(),
                deleted,
                src: props.get("src").and_then(YVal::as_str).map(str::to_owned),
                image_ref: img_ref,
            },
        );
        for key in ["base:bg3dLtBundleReference", "prop:bg3dLtBundleReference"] {
            if let Some(cand_val) = record.get(key) {
                let parsed = parse_image_ref_yval(cand_val).ok_or(CrdtStoreError::InvalidPayload)?;
                if parsed.element_id != id { return Err(CrdtStoreError::InvalidPayload); }
                snap.candidate_refs.insert(parsed);
            }
        }
    }
    Ok(snap)
}

pub(crate) fn update_has_any_bg3d_signal(update: &YjsUpdate) -> bool {
    update.clients.iter().any(|b| b.structs.iter().any(|st| matches!(st, YjsStruct::Item(it) if item_has_bg3d_signal(it))))
}

fn item_has_bg3d_signal(item: &YjsItem) -> bool {
    if matches!(item.parent.as_ref(), Some(ItemParent::YKey(r)) if r.starts_with("studio-bg3d-bundle-")) {
        return true;
    }
    if let Some(sub) = item.parent_sub.as_deref() {
        let prop = sub.strip_prefix("base:").or_else(|| sub.strip_prefix("prop:")).or_else(|| sub.strip_prefix("unset:")).unwrap_or(sub);
        if matches!(prop, "bg3dLtBundleReference" | "bg3dLtBundleId" | "bg3dLtRole" | "bg3dLtRenderMode") {
            return true;
        }
    }
    match &item.content {
        ItemContent::Any(items) => items.iter().any(|v| match v {
            Lib0Any::String(s) => s.starts_with("bg3d-lt-artifact:"),
            Lib0Any::Object(entries) => entries.iter().any(|(k, val)| k == "kind" && matches!(val, Lib0Any::String(s) if s == "bg3d-sixpass-bundle")),
            _ => false,
        }),
        ItemContent::Json(items) => items.iter().any(|s| s.contains("bg3d-lt-artifact:") || s.contains("bg3d-sixpass-bundle")),
        _ => false,
    }
}

fn locate_item_root(before_idx: &DocIndex<'_>, cand_idx: &DocIndex<'_>, first: &YjsItem) -> Option<(String, Option<String>)> {
    let mut curr = first;
    let mut seen = BTreeSet::new();
    let mut key: Option<String> = curr.parent_sub.clone();
    for _ in 0..MAX_LOCATE_DEPTH {
        if !seen.insert((curr.id.client, curr.id.clock)) { return None; }
        if key.is_none() { key = curr.parent_sub.clone(); }
        match curr.parent.as_ref() {
            Some(ItemParent::YKey(root)) => return Some((root.clone(), key)),
            Some(ItemParent::Id(pid)) => curr = before_idx.find_item_covering(*pid).or_else(|| cand_idx.find_item_covering(*pid))?,
            None => {
                let ptr = curr.origin.or(curr.right_origin)?;
                curr = before_idx.find_item_covering(ptr).or_else(|| cand_idx.find_item_covering(ptr))?;
            }
        }
    }
    None
}

/// `studio-crdt-bg3d-candidate-locations.ts` 1:1 포트: incoming 후보의 `scene-element:*` `pageId`/`layerId` 추출.
pub(crate) fn read_bg3d_candidate_locations(
    before: &YjsUpdate,
    candidate: &YjsUpdate,
) -> Result<Vec<Bg3dCandidateLocation>, CrdtStoreError> {
    let (before_idx, cand_idx) = (DocIndex::build(before), DocIndex::build(candidate));
    let mut result = Vec::new();
    for block in &candidate.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else { continue; };
            let Some((root, key_opt)) = locate_item_root(&before_idx, &cand_idx, item) else { continue; };
            let Some(encoded) = root.strip_prefix("scene-element:") else { continue; };
            let property = match key_opt.as_deref() {
                Some("pageId") => "pageId",
                Some("layerId") => "layerId",
                _ => continue,
            };
            let element_id = js_decode_uri_component(encoded).ok_or(CrdtStoreError::InvalidPayload)?;
            if !is_bounded_studio_crdt_id(&element_id) || js_encode_uri_component(&element_id) != encoded {
                return Err(CrdtStoreError::InvalidPayload);
            }
            match &item.content {
                ItemContent::Any(vals) => {
                    for v in vals {
                        let s = match v { Lib0Any::String(s) => Some(s.clone()), _ => None };
                        result.push(Bg3dCandidateLocation { element_id: element_id.clone(), property, value: s });
                    }
                }
                ItemContent::Json(vals) => {
                    for raw in vals {
                        let s = serde_json::from_str::<Value>(raw).ok().and_then(|v| v.as_str().map(str::to_owned));
                        result.push(Bg3dCandidateLocation { element_id: element_id.clone(), property, value: s });
                    }
                }
                ItemContent::String(s) => result.push(Bg3dCandidateLocation { element_id, property, value: Some(s.clone()) }),
                ItemContent::Deleted(_) => {}
                _ => result.push(Bg3dCandidateLocation { element_id, property, value: None }),
            }
        }
    }
    Ok(result)
}

pub(crate) fn verify_bg3d_record_matches_revision(record: &VerifiedSealedBg3dRecord, rev: &Bg3dRevisionEntry) -> bool {
    record.state == "sealed"
        && record.artifact_count == BG3D_ARTIFACT_ROLES.len()
        && record.manifest_hash == rev.manifest_hash
        && record.manifest.version == rev.version
        && record.manifest.page_id == rev.page_id
        && record.manifest.parent_revision_id == rev.parent_revision_id
}

pub(crate) fn verify_bg3d_image_against_record(element_id: &str, image: &Bg3dImageSnapshot, record: &VerifiedSealedBg3dRecord) -> bool {
    let Some(idx) = BG3D_PASS_ROLES.iter().position(|r| *r == image.image_ref.role) else { return false; };
    image.layer_id == record.manifest.group_id
        && record.manifest.layer_element_ids[idx] == element_id
        && image.src.as_deref().and_then(bg3d_source_hash).as_deref() == Some(record.manifest.layer_artifacts[idx].content_hash.as_str())
}

pub(crate) fn verify_bg3d_head_layers(
    head: &str,
    newly_registered: bool,
    images: &BTreeMap<String, Bg3dImageSnapshot>,
    record: &VerifiedSealedBg3dRecord,
) -> bool {
    for (idx, &role) in BG3D_PASS_ROLES.iter().enumerate() {
        let image = images.get(&record.manifest.layer_element_ids[idx]);
        if !newly_registered && image.is_some_and(|i| i.deleted) { continue; }
        let Some(img) = image else { return false; };
        if (newly_registered && img.deleted)
            || img.page_id != record.manifest.page_id
            || img.layer_id != record.manifest.group_id
            || img.image_ref.bundle_id != record.manifest.bundle_id
            || img.image_ref.render_revision_id != head
            || img.image_ref.role != role
            || img.image_ref.manifest_hash != record.manifest_hash
        {
            return false;
        }
    }
    true
}

pub(crate) fn verify_bg3d_candidate_locations_against_images(
    locations: &[Bg3dCandidateLocation],
    before_images: &BTreeMap<String, Bg3dImageSnapshot>,
    merged_images: &BTreeMap<String, Bg3dImageSnapshot>,
) -> bool {
    for loc in locations {
        let Some(image) = merged_images.get(&loc.element_id).or_else(|| before_images.get(&loc.element_id)) else {
            continue;
        };
        let expected = if loc.property == "layerId" { image.layer_id.as_str() } else { image.page_id.as_str() };
        if !loc.value.as_deref().is_some_and(|v| is_bounded_studio_crdt_id(v) && v == expected) {
            return false;
        }
    }
    true
}

pub(crate) fn verify_bg3d_sealed_ref_against_record(img_ref: &Bg3dImageRefData, record: &VerifiedSealedBg3dRecord) -> bool {
    record.state == "sealed"
        && record.manifest_hash == img_ref.manifest_hash
        && record.artifact_count == BG3D_ARTIFACT_ROLES.len()
        && BG3D_PASS_ROLES.iter().position(|r| *r == img_ref.role).is_some_and(|i| record.manifest.layer_element_ids[i] == img_ref.element_id)
}

async fn load_verified_record_tx(
    tx: &Transaction<'_>,
    table_ready: bool,
    work_id: &str,
    bundle_id: &str,
    render_revision_id: &str,
    cache: &mut BTreeMap<(String, String), VerifiedSealedBg3dRecord>,
) -> Result<VerifiedSealedBg3dRecord, CrdtStoreError> {
    if !table_ready {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let cache_key = (bundle_id.to_owned(), render_revision_id.to_owned());
    if let Some(existing) = cache.get(&cache_key) {
        return Ok(existing.clone());
    }
    fn bad<T>(_: T) -> CrdtStoreError {
        CrdtStoreError::InvalidPayload
    }
    let row = tx.query_opt(SELECT_BG3D_REVISION_SQL, &[&work_id, &bundle_id, &render_revision_id]).await.map_err(bad)?
        .ok_or(CrdtStoreError::InvalidPayload)?;
    let (stored_hash, raw_manifest, state): (String, Value, String) = (row.try_get(0).map_err(bad)?, row.try_get(1).map_err(bad)?, row.try_get(2).map_err(bad)?);
    let manifest = parse_bundle_manifest(&raw_manifest).map_err(bad)?;
    let computed_hash = hash_canonical_json(&manifest.normalized).map_err(bad)?;
    if computed_hash != stored_hash || !matches!(state.as_str(), "prepared" | "sealed") {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let art_rows = tx.query(SELECT_BG3D_ARTIFACTS_SQL, &[&work_id, &bundle_id, &render_revision_id]).await.map_err(bad)?;
    let mut seen_roles = BTreeSet::new();
    for ar in &art_rows {
        let role: String = ar.try_get(0).map_err(bad)?;
        let content_hash: String = ar.try_get(1).map_err(bad)?;
        let byte_size: i64 = ar.try_get(2).map_err(bad)?;
        let obj_val: Value = ar.try_get(3).map_err(bad)?;
        let object = parse_object_reference(&obj_val).map_err(bad)?;
        let byte_u64 = u64::try_from(byte_size).map_err(bad)?;
        if !BG3D_ARTIFACT_ROLES.contains(&role.as_str())
            || !object_matches_expected(&manifest, &role, &object)
            || content_hash != object.digest
            || byte_u64 != object.byte_length
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        seen_roles.insert(role);
    }
    let rec = VerifiedSealedBg3dRecord { manifest, manifest_hash: computed_hash, state, artifact_count: seen_roles.len() };
    cache.insert(cache_key, rec.clone());
    Ok(rec)
}

fn collect_candidate_revision_entries(
    before: &YjsUpdate,
    candidate: &YjsUpdate,
) -> Result<Vec<(String, Bg3dRevisionEntry)>, CrdtStoreError> {
    let (before_idx, cand_idx) = (DocIndex::build(before), DocIndex::build(candidate));
    let mut out = Vec::new();
    for block in &candidate.clients {
        for st in &block.structs {
            let YjsStruct::Item(item) = st else { continue; };
            if matches!(item.content, ItemContent::Deleted(_)) { continue; }
            let Some((root, key_opt)) = locate_item_root(&before_idx, &cand_idx, item) else { continue; };
            if root != STUDIO_BG3D_BUNDLE_REVISIONS_ROOT { continue; }
            let key = key_opt.ok_or(CrdtStoreError::InvalidPayload)?;
            match &item.content {
                ItemContent::Any(vals) => {
                    for v in vals {
                        let Lib0Any::String(raw) = v else { return Err(CrdtStoreError::InvalidPayload); };
                        out.push((key.clone(), parse_revision_str(raw)?));
                    }
                }
                ItemContent::Json(vals) => {
                    for raw_json in vals {
                        let raw = serde_json::from_str::<Value>(raw_json).ok().and_then(|v| v.as_str().map(str::to_owned))
                            .ok_or(CrdtStoreError::InvalidPayload)?;
                        out.push((key.clone(), parse_revision_str(&raw)?));
                    }
                }
                ItemContent::String(raw) => out.push((key, parse_revision_str(raw)?)),
                _ => return Err(CrdtStoreError::InvalidPayload),
            }
        }
    }
    Ok(out)
}

/// 트랜잭션 내부 BG3D 6패스 봉인 번들 admission 검증.
pub(crate) async fn verify_bg3d_bundle_admission_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    before: &YjsUpdate,
    candidate: &YjsUpdate,
    merged: &YjsUpdate,
    reader_capabilities: &[String],
) -> Result<Vec<String>, CrdtStoreError> {
    let table_ready: bool = tx.query_one(CHECK_BG3D_TABLE_SQL, &[]).await.map_err(|_| CrdtStoreError::Internal)?
        .try_get(0).map_err(|_| CrdtStoreError::Internal)?;
    let mut db_readers = Vec::new();
    if table_ready {
        let rows = tx.query(SELECT_BG3D_VERSIONS_SQL, &[&work_id]).await.map_err(|_| CrdtStoreError::Internal)?;
        if !rows.is_empty() {
            db_readers.push(BG3D_CAPABILITY_V1.to_owned());
            let mut has_v2 = false;
            for row in &rows {
                let ver: Option<String> = row.try_get(0).map_err(|_| CrdtStoreError::Internal)?;
                if ver.as_deref() == Some("2") {
                    has_v2 = true;
                }
            }
            if has_v2 {
                db_readers.push(BG3D_CAPABILITY_V2.to_owned());
            }
        }
    }
    enforce_reader_capabilities(&db_readers, reader_capabilities)?;

    if !update_has_any_bg3d_signal(before) && !update_has_any_bg3d_signal(candidate) && !update_has_any_bg3d_signal(merged) {
        return Ok(db_readers);
    }

    let before_doc = MaterializedDoc::from_update(before).map_err(|_| CrdtStoreError::StorageCorruption)?;
    let merged_doc = MaterializedDoc::from_update(merged).map_err(|_| CrdtStoreError::InvalidPayload)?;
    let (prev, next) = (snapshot_bg3d_crdt(&before_doc)?, snapshot_bg3d_crdt(&merged_doc)?);

    if !next.revisions.is_empty() {
        let mut needed = vec![BG3D_CAPABILITY_V1.to_owned()];
        if next.revisions.values().any(|r| r.version == 2) { needed.push(BG3D_CAPABILITY_V2.to_owned()); }
        enforce_reader_capabilities(&needed, reader_capabilities)?;
        if !table_ready { return Err(CrdtStoreError::InvalidPayload); }
    }
    for (id, old) in &prev.images {
        let Some(curr) = next.images.get(id) else { return Err(CrdtStoreError::InvalidPayload); };
        if curr.page_id != old.page_id || curr.layer_id != old.layer_id
            || curr.image_ref.bundle_id != old.image_ref.bundle_id || curr.image_ref.role != old.image_ref.role
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    for (key, old) in &prev.revisions {
        if next.revisions.get(key).map(|r| r.raw.as_str()) != Some(old.raw.as_str()) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }

    let mut cache: BTreeMap<(String, String), VerifiedSealedBg3dRecord> = BTreeMap::new();
    for (key, rev) in &next.revisions {
        if !prev.revisions.contains_key(key) {
            let rec = load_verified_record_tx(tx, table_ready, work_id, &rev.bundle_id, &rev.render_revision_id, &mut cache).await?;
            if !verify_bg3d_record_matches_revision(&rec, rev) { return Err(CrdtStoreError::InvalidPayload); }
        }
    }
    for (key, rev) in collect_candidate_revision_entries(before, candidate)? {
        if revision_key(&rev.page_id, &rev.bundle_id, &rev.render_revision_id).as_deref() != Some(key.as_str())
            || prev.revisions.get(&key).is_some_and(|old| old.raw != rev.raw)
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        if next.revisions.get(&key).map(|r| r.raw.as_str()) != Some(rev.raw.as_str()) {
            let rec = load_verified_record_tx(tx, table_ready, work_id, &rev.bundle_id, &rev.render_revision_id, &mut cache).await?;
            if !verify_bg3d_record_matches_revision(&rec, &rev) { return Err(CrdtStoreError::InvalidPayload); }
        }
    }
    for (id, img) in &next.images {
        if prev.images.get(id).is_some_and(|o| o.image_ref == img.image_ref && o.src == img.src && o.layer_id == img.layer_id) {
            continue;
        }
        let rev_key = revision_key(&img.page_id, &img.image_ref.bundle_id, &img.image_ref.render_revision_id)
            .ok_or(CrdtStoreError::InvalidPayload)?;
        let rev = next.revisions.get(&rev_key).ok_or(CrdtStoreError::InvalidPayload)?;
        let rec = load_verified_record_tx(tx, table_ready, work_id, &rev.bundle_id, &rev.render_revision_id, &mut cache).await?;
        if !verify_bg3d_record_matches_revision(&rec, rev) || !verify_bg3d_image_against_record(id, img, &rec) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    for (key, head) in &next.heads {
        if head.is_empty() || prev.heads.get(key) == Some(head) { continue; }
        let ids: Vec<String> = serde_json::from_str(key).map_err(|_| CrdtStoreError::InvalidPayload)?;
        if ids.len() != 2 { return Err(CrdtStoreError::InvalidPayload); }
        let rev_key = revision_key(&ids[0], &ids[1], head).ok_or(CrdtStoreError::InvalidPayload)?;
        let rev = next.revisions.get(&rev_key).ok_or(CrdtStoreError::InvalidPayload)?;
        let rec = load_verified_record_tx(tx, table_ready, work_id, &rev.bundle_id, &rev.render_revision_id, &mut cache).await?;
        if !verify_bg3d_record_matches_revision(&rec, rev)
            || !verify_bg3d_head_layers(head, !prev.revisions.contains_key(&rev_key), &next.images, &rec)
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    if !prev.images.is_empty() || !next.images.is_empty() {
        let locations = read_bg3d_candidate_locations(before, candidate)?;
        if !verify_bg3d_candidate_locations_against_images(&locations, &prev.images, &next.images) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    for cand_ref in next.candidate_refs.difference(&prev.candidate_refs) {
        let rec = load_verified_record_tx(tx, table_ready, work_id, &cand_ref.bundle_id, &cand_ref.render_revision_id, &mut cache).await?;
        if !verify_bg3d_sealed_ref_against_record(cand_ref, &rec) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    Ok(db_readers)
}
