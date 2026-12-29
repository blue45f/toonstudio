#![forbid(unsafe_code)]
//! `PATCH /api/creator/works/:id` BG3D 6패스 번들 REST 검증(`studio-crdt-bg3d-bundle.ts`) 및
//! 연동 3D 패스 예약 locator·v2 영수증 권위 펜스(`studio-linked-3d-pass-asset-fence.ts`).

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::pg_rw::creator::bg3d_bundle_contract::{
    hash_canonical_json, parse_bundle_manifest, BG3D_CAPABILITY_V1, BG3D_CAPABILITY_V2,
    BLEND_MODES,
};
use crate::pg_rw::creator::work_asset_contract::{
    WORK_ASSET_MAX_BYTES_IMAGE, WORK_ASSET_MAX_IMAGE_AXIS, WORK_ASSET_MAX_IMAGE_DECODED_BYTES,
};
use crate::pg_rw::creator::{decode_err, is_sha256_hex, map_creator_pg_error};
use crate::pg_rw::studio_live::crdt_store::load_document_tx;
use crate::pg_rw::PgRwError;
use crate::realtime::sio::pg17_crdt_db_admission::bg3d_db::{bg3d_source_hash, snapshot_bg3d_crdt};
use crate::realtime::sio::pg17_crdt_guards::decode_yjs_v1_strict;
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::MaterializedDoc;
use crate::realtime::yjs_protocol_v1;

pub const BG3D_REF_INVALID_CODE: &str = "studio_bg3d_bundle_reference_invalid";
pub const BG3D_COMMITTED_REQUIRED_CODE: &str = "studio_bg3d_committed_registry_required";
pub const LINKED_3D_ASSET_INVALID_CODE: &str = "studio_linked_3d_pass_asset_invalid";

pub(crate) const CHECK_BG3D_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.studio_bg3d_bundle_revision') IS NOT NULL"#;
pub(crate) const SELECT_BG3D_VERSIONS_SQL: &str = r#"SELECT DISTINCT ("manifest"->>'version')::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text"#;
pub(crate) const SELECT_BG3D_REV_SQL: &str = r#"SELECT "manifestHash"::text, "manifest", "state"::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text LIMIT 1"#;
pub(crate) const COUNT_BG3D_ARTIFACTS_SQL: &str = r#"SELECT COUNT(*)::int8 FROM public."studio_bg3d_bundle_artifact" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text"#;
pub(crate) const SELECT_LINKED_3D_ASSETS_SQL: &str = r#"SELECT "workId"::text, "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4 FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[]) FOR SHARE"#;

const RESERVED_LOCATOR_PREFIX: &str = "studio-opfs-cas:";
const LOCATOR_SHA_PREFIX: &str = "studio-opfs-cas:sha256:";
const ASSET_ID_PREFIX: &str = "linked3d-pass-sha256-";
const BG3D_ARTIFACT_PREFIX: &str = "bg3d-lt-artifact://sha256/";
const LINKED_RENDER_MAX_BYTES_PER_PAGE: usize = 192 * 1024;
const LINKED_RENDER_MAX_CORRECTIONS: usize = 512;
const LINKED_RENDER_MAX_OBJECT_IDS: usize = 512;
const MAX_SCAN_DEPTH: usize = 128;
const MAX_SCAN_VALUES: usize = 1_000_000;
const LINKED_ROLES: [&str; 6] = ["color", "tone", "shadow", "depth", "texture-line", "main-line"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NativeMainLineAdmission {
    pub page_id: String,
    pub bundle_id: String,
    pub element_id: String,
    pub content_hash: String,
    pub byte_size: u64,
    pub width: u64,
    pub height: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Linked3dAssetRequirement {
    pub asset_id: String,
    pub content_hash: String,
    pub raw_sha256: String,
    pub locator: String,
    pub byte_size: u64,
    pub width: u64,
    pub height: u64,
    pub decoded_rgba_bytes: u64,
}

fn conflict(code: &str, msg: &str, details: Option<Value>) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: msg.to_string(), details }
}

pub(crate) async fn load_merged_crdt_bytes_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    err_code: &str,
) -> Result<Vec<u8>, PgRwError> {
    let hydration = load_document_tx(tx, work_id, None).await?;
    let mut parts: Vec<&[u8]> = Vec::new();
    if let Some(ref snap) = hydration.snapshot { parts.push(&snap.snapshot); }
    for upd in &hydration.updates { parts.push(&upd.payload); }
    if parts.is_empty() {
        Ok(yjs_protocol_v1::empty_update())
    } else if parts.len() == 1 {
        Ok(parts[0].to_vec())
    } else {
        yjs_protocol_v1::merge_updates(&parts)
            .map_err(|_| conflict(err_code, "원고 CRDT 기록을 병합하지 못했어요.", None))
    }
}

pub(crate) fn is_bg3d_image_blend_mode(mode: &str) -> bool {
    BLEND_MODES.contains(&mode)
}

pub(crate) fn parse_bg3d_artifact_source_uri(raw: &str) -> Option<String> {
    let hex = raw.strip_prefix(BG3D_ARTIFACT_PREFIX)?;
    is_sha256_hex(hex).then(|| format!("sha256:{hex}"))
}

fn is_safe_linked_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=128).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'~' | b'-'))
        && !matches!(raw.to_ascii_lowercase().as_str(), "__proto__" | "constructor" | "prototype")
}

fn is_object_stable_id(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("obj/") else { return false; };
    let b = rest.as_bytes();
    (1..=80).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'~' | b'-'))
}

fn is_prefixed_sha256(raw: &str) -> Option<&str> {
    raw.strip_prefix("sha256:").filter(|h| is_sha256_hex(h))
}

fn exact_keys(obj: &serde_json::Map<String, Value>, expected: &[&str]) -> bool {
    obj.len() == expected.len() && expected.iter().all(|k| obj.contains_key(*k))
}

fn bg3d_err(msg: &str) -> PgRwError {
    conflict(BG3D_REF_INVALID_CODE, msg, None)
}

pub(crate) fn retained_bg3d_manifest_hashes(doc: &Value) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let mut stack = vec![doc];
    while let Some(val) = stack.pop() {
        match val {
            Value::Array(items) => stack.extend(items.iter()),
            Value::Object(map) => {
                if let Some(bundles) = map.get("bg3dLtBundles").and_then(|s| s.get("bundles")).and_then(Value::as_array) {
                    for bundle in bundles {
                        if let Some(revs) = bundle.get("revisions").and_then(Value::as_array) {
                            for mval in revs {
                                if let (Ok(m), Ok(h)) = (parse_bundle_manifest(mval), hash_canonical_json(mval)) {
                                    if let Ok(key) = serde_json::to_string(&json!([m.page_id, m.bundle_id, m.render_revision_id])) {
                                        out.insert(key, h);
                                    }
                                }
                            }
                        }
                    }
                }
                for (k, child) in map {
                    if k != "bg3dLtBundles" { stack.push(child); }
                }
            }
            _ => {}
        }
    }
    out
}

#[derive(Debug)]
pub(crate) struct Bg3dWalkResult<'a> {
    pub bundle_pages: Vec<(&'a str, &'a Value)>,
    pub images: Vec<(&'a str, &'a Value)>,
}

/// 문서 전체 JSON 트리를 순회해 중복 없는 `pagesList` 페이지·요소 밖의 6패스 필드/URI를 모두 거부한다.
pub(crate) fn walk_bg3d_document_positions(doc: &Value) -> Result<Bg3dWalkResult<'_>, PgRwError> {
    let mut valid_pages: BTreeMap<*const Value, &str> = BTreeMap::new();
    let mut valid_elements: BTreeMap<*const Value, &str> = BTreeMap::new();
    let mut seen_pages = BTreeSet::new();
    let mut dup_pages = BTreeSet::new();
    if let Some(pages) = doc.get("pagesList").and_then(Value::as_array) {
        for page in pages {
            let (Some(pid), Some(els)) = (
                page.get("id").and_then(Value::as_str).filter(|s| is_safe_linked_id(s)),
                page.get("elements").and_then(Value::as_array),
            ) else { continue; };
            if !seen_pages.insert(pid) { dup_pages.insert(pid); }
            valid_pages.insert(page as *const Value, pid);
            for el in els {
                if el.is_object() { valid_elements.insert(el as *const Value, pid); }
            }
        }
    }
    let mut bundle_pages = Vec::new();
    let mut images = Vec::new();
    let mut seen_image_ids = BTreeSet::new();
    let mut stack: Vec<(usize, &Value)> = vec![(0, doc)];
    let mut visited = 0usize;
    while let Some((depth, val)) = stack.pop() {
        visited += 1;
        if depth > MAX_SCAN_DEPTH || visited > MAX_SCAN_VALUES {
            return Err(bg3d_err("6패스 문서 크기 또는 중첩 깊이가 허용 한도를 초과했어요."));
        }
        match val {
            Value::Array(items) => {
                for item in items { stack.push((depth + 1, item)); }
            }
            Value::Object(map) => {
                if let Some(raw_state) = map.get("bg3dLtBundles") {
                    let Some(&pid) = valid_pages.get(&(val as *const Value)) else {
                        return Err(bg3d_err("서버의 6패스 원본은 중복되지 않은 pagesList 원고 페이지에 보관해야 해요."));
                    };
                    if dup_pages.contains(pid) {
                        return Err(bg3d_err("서버의 6패스 원본은 중복되지 않은 pagesList 원고 페이지에 보관해야 해요."));
                    }
                    bundle_pages.push((pid, raw_state));
                }
                let is_image = map.get("type").and_then(Value::as_str) == Some("image");
                if is_image && map.contains_key("bg3dLtBundleReference") {
                    let ref_val = &map["bg3dLtBundleReference"];
                    let (Some(bid), Some(rid), Some(role), Some(eid), Some(rmh), Some(src)) = (
                        ref_val.get("bundleId").and_then(Value::as_str),
                        ref_val.get("renderRevisionId").and_then(Value::as_str),
                        ref_val.get("role").and_then(Value::as_str),
                        ref_val.get("elementId").and_then(Value::as_str),
                        ref_val.get("manifestHash").and_then(Value::as_str),
                        map.get("src").and_then(Value::as_str),
                    ) else {
                        return Err(bg3d_err("REST 6패스 이미지 reference가 손상됐어요."));
                    };
                    let blend_ok = map.get("blendMode").and_then(Value::as_str).is_some_and(is_bg3d_image_blend_mode);
                    let uri_ok = role == "main-line" || parse_bg3d_artifact_source_uri(src).is_some();
                    if ref_val.get("kind").and_then(Value::as_str) != Some("bg3d-sixpass-bundle")
                        || !is_safe_linked_id(bid) || !is_safe_linked_id(rid) || !is_safe_linked_id(eid)
                        || !LINKED_ROLES.contains(&role) || is_prefixed_sha256(rmh).is_none()
                        || map.get("id").and_then(Value::as_str) != Some(eid)
                        || map.get("bg3dLtBundleId").and_then(Value::as_str) != Some(bid)
                        || map.get("bg3dLtRole").and_then(Value::as_str) != Some(role)
                        || map.get("bg3dLtRenderMode").and_then(Value::as_str) != Some("separated")
                        || bg3d_source_hash(src).is_none() || !uri_ok || !blend_ok
                    {
                        return Err(bg3d_err("REST 6패스 이미지 reference가 손상됐어요."));
                    }
                    let Some(&pid) = valid_elements.get(&(val as *const Value)) else {
                        return Err(bg3d_err("6패스 이미지는 중복되지 않은 pagesList 페이지의 요소로만 저장할 수 있어요."));
                    };
                    if dup_pages.contains(pid) || !seen_image_ids.insert(eid.to_string()) {
                        return Err(bg3d_err("6패스 이미지는 중복되지 않은 pagesList 페이지의 요소로만 저장할 수 있어요."));
                    }
                    images.push((pid, val));
                } else if map.contains_key("bg3dLtBundleReference")
                    || map.get("src").and_then(Value::as_str).is_some_and(|s| s.starts_with("bg3d-lt-artifact:"))
                {
                    return Err(bg3d_err("6패스 artifact에는 봉인 reference가 필요해요."));
                }
                for (k, child) in map {
                    if k != "bg3dLtBundles" { stack.push((depth + 1, child)); }
                }
            }
            _ => {}
        }
    }
    Ok(Bg3dWalkResult { bundle_pages, images })
}

pub(crate) async fn assert_bg3d_rest_document_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    previous_doc: &Value,
    candidate_doc: &Value,
    reader_capabilities: &[String],
) -> Result<Vec<NativeMainLineAdmission>, PgRwError> {
    let table_ready: bool = tx.query_one(CHECK_BG3D_TABLE_SQL, &[]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
    let mut has_any_bundle = false;
    if table_ready {
        let rows = tx.query(SELECT_BG3D_VERSIONS_SQL, &[&work_id]).await.map_err(map_creator_pg_error)?;
        if !rows.is_empty() {
            has_any_bundle = true;
            let mut required = vec![BG3D_CAPABILITY_V1];
            if rows.iter().any(|r| r.try_get::<_, Option<String>>(0).ok().flatten().as_deref() == Some("2")) {
                required.push(BG3D_CAPABILITY_V2);
            }
            if required.iter().any(|cap| !reader_capabilities.iter().any(|r| r == cap)) {
                return Err(conflict(BG3D_REF_INVALID_CODE, "6패스 문서 reader capability가 필요해요.", Some(json!({ "requiredReaderCapabilities": required }))));
            }
        }
    }
    let walked = walk_bg3d_document_positions(candidate_doc)?;
    if !walked.bundle_pages.is_empty() && !reader_capabilities.iter().any(|r| r == BG3D_CAPABILITY_V1) {
        return Err(bg3d_err("6패스 문서 reader capability가 필요해요."));
    }
    let mut incoming_hashes: BTreeMap<String, String> = BTreeMap::new();
    let mut verified_layers: BTreeMap<(String, String, String), (String, Value)> = BTreeMap::new();
    for (page_id, raw_state) in walked.bundle_pages {
        if !table_ready { return Err(bg3d_err("이 작품의 봉인된 6패스 revision과 달라요.")); }
        let bundles = raw_state.get("bundles").and_then(Value::as_array).ok_or_else(|| bg3d_err("6패스 번들 상태가 올바르지 않아요."))?;
        for bundle in bundles {
            let revs = bundle.get("revisions").and_then(Value::as_array).ok_or_else(|| bg3d_err("6패스 revision 목록이 올바르지 않아요."))?;
            for manifest_val in revs {
                let manifest = parse_bundle_manifest(manifest_val).map_err(|_| bg3d_err("6패스 manifest가 손상됐어요."))?;
                if manifest.page_id != page_id {
                    return Err(conflict(BG3D_COMMITTED_REQUIRED_CODE, "6패스 보존 원본이 다른 페이지를 가리켜요.", None));
                }
                let mhash = hash_canonical_json(manifest_val).map_err(|_| bg3d_err("6패스 manifest 해시 계산에 실패했어요."))?;
                let row = tx.query_opt(SELECT_BG3D_REV_SQL, &[&work_id, &manifest.bundle_id, &manifest.render_revision_id])
                    .await.map_err(map_creator_pg_error)?.ok_or_else(|| bg3d_err("이 작품의 봉인된 6패스 revision과 달라요."))?;
                let db_hash: String = row.try_get(0).map_err(decode_err)?;
                let db_state: String = row.try_get(2).map_err(decode_err)?;
                let art_count: i64 = tx.query_one(COUNT_BG3D_ARTIFACTS_SQL, &[&work_id, &manifest.bundle_id, &manifest.render_revision_id])
                    .await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
                if db_state != "sealed" || art_count != 7 || db_hash != mhash {
                    return Err(bg3d_err("이 작품의 봉인된 6패스 revision과 달라요."));
                }
                let key = serde_json::to_string(&json!([manifest.page_id, manifest.bundle_id, manifest.render_revision_id])).unwrap_or_default();
                incoming_hashes.insert(key, mhash);
                verified_layers.insert((manifest.page_id, manifest.bundle_id, manifest.render_revision_id), (db_hash, manifest_val.clone()));
            }
        }
    }
    let mut admissions = Vec::new();
    for (page_id, el) in walked.images {
        let rv = &el["bg3dLtBundleReference"];
        let (bid, rid, role, eid, rmh, src) = (
            rv["bundleId"].as_str().unwrap_or(""), rv["renderRevisionId"].as_str().unwrap_or(""),
            rv["role"].as_str().unwrap_or(""), rv["elementId"].as_str().unwrap_or(""),
            rv["manifestHash"].as_str().unwrap_or(""), el["src"].as_str().unwrap_or(""),
        );
        let src_hash = bg3d_source_hash(src).unwrap_or_default();
        let Some((db_hash, mval)) = verified_layers.get(&(page_id.to_string(), bid.to_string(), rid.to_string())) else {
            return Err(bg3d_err("6패스 봉인 revision 색인이 없어요."));
        };
        let layer = mval.get("layers").and_then(Value::as_array)
            .and_then(|ls| ls.iter().find(|l| l.get("role").and_then(Value::as_str) == Some(role)));
        let art = layer.and_then(|l| l.get("artifact"));
        let expected_hash = art.and_then(|a| a.get("contentHash")).and_then(Value::as_str);
        let expected_eid = layer.and_then(|l| l.get("elementId")).and_then(Value::as_str);
        if db_hash != rmh || expected_eid != Some(eid) || el.get("groupId").and_then(Value::as_str) != mval.get("groupId").and_then(Value::as_str) || expected_hash != Some(src_hash.as_str()) {
            return Err(bg3d_err("REST 6패스 본문이 보존된 manifest와 달라요."));
        }
        if role == "main-line" {
            let (Some(bs), Some(w), Some(h)) = (
                art.and_then(|a| a.get("byteSize")).and_then(Value::as_u64),
                art.and_then(|a| a.get("width")).and_then(Value::as_u64),
                art.and_then(|a| a.get("height")).and_then(Value::as_u64),
            ) else { return Err(bg3d_err("검증한 6패스 main-line 원본이 없어요.")); };
            admissions.push(NativeMainLineAdmission {
                page_id: page_id.to_string(), bundle_id: bid.to_string(), element_id: eid.to_string(),
                content_hash: src_hash, byte_size: bs, width: w, height: h,
            });
        }
    }
    for (key, prev_hash) in retained_bg3d_manifest_hashes(previous_doc) {
        if incoming_hashes.get(&key).map(String::as_str) != Some(prev_hash.as_str()) {
            return Err(bg3d_err("보존된 6패스 revision을 제거하거나 바꿀 수 없어요."));
        }
    }
    if has_any_bundle {
        let merged_bytes = load_merged_crdt_bytes_tx(tx, work_id, BG3D_COMMITTED_REQUIRED_CODE).await?;
        let merged_upd = decode_yjs_v1_strict(&merged_bytes).map_err(|_| conflict(BG3D_COMMITTED_REQUIRED_CODE, "6패스 CRDT 기록을 읽지 못했어요.", None))?;
        let doc = MaterializedDoc::from_update(&merged_upd).map_err(|_| conflict(BG3D_COMMITTED_REQUIRED_CODE, "6패스 CRDT 기록을 읽지 못했어요.", None))?;
        let committed = snapshot_bg3d_crdt(&doc).map_err(|_| conflict(BG3D_COMMITTED_REQUIRED_CODE, "6패스 CRDT 기록을 읽지 못했어요.", None))?;
        for (key, entry) in committed.revisions {
            if incoming_hashes.get(&key).map(String::as_str) != Some(entry.manifest_hash.as_str()) {
                return Err(conflict(BG3D_COMMITTED_REQUIRED_CODE, "이미 팀 원고에 게시한 6패스 원본이 저장 문서에 없어요. 최신 원고를 동기화한 뒤 다시 저장해 주세요.", None));
            }
        }
    }
    Ok(admissions)
}

fn l3d_err(msg: &str) -> PgRwError {
    conflict(LINKED_3D_ASSET_INVALID_CODE, msg, None)
}

fn escape_ptr(seg: &str) -> String {
    seg.replace('~', "~0").replace('/', "~1")
}

fn collect_reserved_occurrences(cover: &Value, pages: &Value, doc: &Value) -> Result<Vec<(String, String)>, PgRwError> {
    let mut occ = Vec::new();
    let mut stack: Vec<(usize, String, &Value)> = vec![
        (0, "/cover".to_string(), cover),
        (0, "/pages".to_string(), pages),
        (0, "/doc".to_string(), doc),
    ];
    let mut visited = 0usize;
    while let Some((depth, path, val)) = stack.pop() {
        visited += 1;
        if depth > MAX_SCAN_DEPTH || visited > MAX_SCAN_VALUES {
            return Err(l3d_err("문서 크기 또는 중첩 깊이가 허용 한도를 초과했어요."));
        }
        match val {
            Value::String(s) if s.starts_with(RESERVED_LOCATOR_PREFIX) => occ.push((path, s.clone())),
            Value::Array(items) => {
                for (i, item) in items.iter().enumerate() {
                    stack.push((depth + 1, format!("{path}/{i}"), item));
                }
            }
            Value::Object(map) => {
                for (k, child) in map {
                    stack.push((depth + 1, format!("{path}/{}", escape_ptr(k)), child));
                }
            }
            _ => {}
        }
    }
    Ok(occ)
}

fn parse_artifact_req(val: &Value, native: Option<&NativeMainLineAdmission>) -> Result<Linked3dAssetRequirement, PgRwError> {
    let obj = val.as_object().ok_or_else(|| l3d_err("linked 3D artifact 영수증이 올바르지 않아요."))?;
    if !exact_keys(obj, &["pass", "role", "contentHash", "byteSize", "mime", "width", "height", "locator"]) {
        return Err(l3d_err("linked 3D artifact 영수증 필드가 올바르지 않아요."));
    }
    let locator = obj["locator"].as_str().ok_or_else(|| l3d_err("예약된 3D 패스 locator 형식이 올바르지 않아요."))?;
    let loc_hex = locator.strip_prefix(LOCATOR_SHA_PREFIX).filter(|h| is_sha256_hex(h)).ok_or_else(|| l3d_err("예약된 3D 패스 locator 해시가 올바르지 않아요."))?;
    let content_hash = obj["contentHash"].as_str().ok_or_else(|| l3d_err("linked 3D contentHash가 올바르지 않아요."))?;
    let ch_hex = is_prefixed_sha256(content_hash).ok_or_else(|| l3d_err("linked 3D contentHash가 올바르지 않아요."))?;
    let (Some(bs), Some(w), Some(h)) = (obj["byteSize"].as_u64(), obj["width"].as_u64(), obj["height"].as_u64()) else {
        return Err(l3d_err("linked 3D artifact 크기가 올바르지 않아요."));
    };
    let decoded_bytes = w.checked_mul(h).and_then(|px| px.checked_mul(4)).ok_or_else(|| l3d_err("linked 3D PNG 픽셀 수가 범위를 초과했어요."))?;
    let bounds_ok = if let Some(n) = native {
        content_hash == n.content_hash && bs == n.byte_size && w == n.width && h == n.height
    } else {
        bs <= WORK_ASSET_MAX_BYTES_IMAGE as u64
    };
    if obj["pass"].as_str() != Some("line") || obj["role"].as_str() != Some("main-line")
        || obj["mime"].as_str() != Some("image/png") || loc_hex != ch_hex
        || bs == 0 || !bounds_ok || w == 0 || h == 0
        || w > WORK_ASSET_MAX_IMAGE_AXIS as u64 || h > WORK_ASSET_MAX_IMAGE_AXIS as u64
        || decoded_bytes > WORK_ASSET_MAX_IMAGE_DECODED_BYTES
    {
        return Err(l3d_err("linked 3D artifact 영수증이 클라우드 PNG 제한과 일치하지 않아요."));
    }
    Ok(Linked3dAssetRequirement {
        asset_id: format!("{ASSET_ID_PREFIX}{loc_hex}"),
        content_hash: format!("sha256:{loc_hex}"),
        raw_sha256: loc_hex.to_string(),
        locator: format!("{LOCATOR_SHA_PREFIX}{loc_hex}"),
        byte_size: bs, width: w, height: h, decoded_rgba_bytes: decoded_bytes,
    })
}

fn validate_pass_revision(val: &Value, expected_source_hash: &str) -> Result<(), PgRwError> {
    let obj = val.as_object().ok_or_else(|| l3d_err("linked 3D passRevision 형식이 올바르지 않아요."))?;
    if !exact_keys(obj, &["revision", "sourceHash", "sceneHash", "cameraHash", "baseGeometryHash", "topologyHash", "objectIdentityHash", "objectStableIds", "passRootHash", "artifact"]) {
        return Err(l3d_err("linked 3D passRevision 필드가 올바르지 않아요."));
    }
    if obj["revision"].as_u64().is_none_or(|r| r == 0)
        || obj["sourceHash"].as_str() != Some(expected_source_hash)
        || ["sourceHash", "sceneHash", "cameraHash", "baseGeometryHash", "topologyHash", "objectIdentityHash", "passRootHash"]
            .iter().any(|k| obj[*k].as_str().and_then(is_prefixed_sha256).is_none())
    {
        return Err(l3d_err("linked 3D passRevision 해시 값이 올바르지 않아요."));
    }
    let ids = obj["objectStableIds"].as_array().filter(|a| a.len() <= LINKED_RENDER_MAX_OBJECT_IDS)
        .ok_or_else(|| l3d_err("linked 3D objectStableIds가 올바르지 않아요."))?;
    let mut seen = BTreeSet::new();
    for item in ids {
        let Some(s) = item.as_str().filter(|s| is_object_stable_id(s)) else { return Err(l3d_err("linked 3D objectStableIds가 올바르지 않아요.")); };
        if !seen.insert(s) { return Err(l3d_err("linked 3D objectStableIds가 중복됐어요.")); }
    }
    Ok(())
}

/// `extractStudioLinked3dPassAssetRequirements` (`packages/contracts/src/studio-linked-3d-pass-asset-fence.ts:452`) 정본 이식.
pub(crate) fn extract_linked_3d_pass_requirements(
    cover: &Value,
    pages: &Value,
    doc: &Value,
    admissions: &[NativeMainLineAdmission],
) -> Result<Vec<Linked3dAssetRequirement>, PgRwError> {
    let occurrences = collect_reserved_occurrences(cover, pages, doc)?;
    if occurrences.is_empty() { return Ok(Vec::new()); }
    let pages_arr = doc.get("pagesList").and_then(Value::as_array)
        .ok_or_else(|| l3d_err("예약된 3D 패스 locator에는 pagesList가 필요해요."))?;
    let mut allowed: BTreeMap<String, String> = BTreeMap::new();
    let mut by_asset_id: BTreeMap<String, Linked3dAssetRequirement> = BTreeMap::new();
    for (page_idx, page) in pages_arr.iter().enumerate() {
        let Some(linked) = page.get("linked3dRender") else { continue; };
        let lobj = linked.as_object().ok_or_else(|| l3d_err("linked 3D render index가 올바르지 않아요."))?;
        let serialized_len = serde_json::to_vec(linked).map(|b| b.len()).unwrap_or(usize::MAX);
        let Some(els) = page.get("elements").and_then(Value::as_array) else { return Err(l3d_err("linked 3D render index가 올바르지 않아요.")); };
        let Some(links) = lobj.get("links").and_then(Value::as_array) else { return Err(l3d_err("linked 3D render index가 올바르지 않아요.")); };
        if !exact_keys(lobj, &["kind", "version", "authority", "links"])
            || lobj["kind"].as_str() != Some("toonstudio.studio-linked-3d-render")
            || lobj["version"].as_u64() != Some(2)
            || lobj["authority"].as_str() != Some("studio-project-linked-3d-pass-index")
            || serialized_len > LINKED_RENDER_MAX_BYTES_PER_PAGE
        {
            return Err(l3d_err("linked 3D render index가 올바르지 않아요."));
        }
        let mut el_indexes: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for (ei, el) in els.iter().enumerate() {
            if let Some(eid) = el.get("id").and_then(Value::as_str) { el_indexes.entry(eid).or_default().push(ei); }
        }
        let page_id = page.get("id").and_then(Value::as_str).unwrap_or("");
        let mut claimed = BTreeSet::new();
        for (link_idx, link) in links.iter().enumerate() {
            let lo = link.as_object().ok_or_else(|| l3d_err("linked 3D link 형식이 올바르지 않아요."))?;
            if !exact_keys(lo, &["bundleId", "shotId", "sourceShotId", "stageSourceHash", "layers", "passRevision", "corrections"]) {
                return Err(l3d_err("linked 3D link 필드가 올바르지 않아요."));
            }
            let (Some(bid), Some(sid), Some(ssh)) = (
                lo["bundleId"].as_str().filter(|s| is_safe_linked_id(s)),
                lo["shotId"].as_str().filter(|s| is_safe_linked_id(s)),
                lo["stageSourceHash"].as_str().filter(|s| is_prefixed_sha256(s).is_some()),
            ) else { return Err(l3d_err("linked 3D link 식별자가 올바르지 않아요.")); };
            let _ = sid;
            if !lo["sourceShotId"].is_null() && lo["sourceShotId"].as_str().is_none_or(|s| !is_safe_linked_id(s)) {
                return Err(l3d_err("linked 3D sourceShotId가 올바르지 않아요."));
            }
            let Some(layers) = lo["layers"].as_array().filter(|a| (1..=LINKED_ROLES.len()).contains(&a.len())) else {
                return Err(l3d_err("linked 3D layers가 올바르지 않아요."));
            };
            if lo["corrections"].as_array().is_none_or(|a| a.len() > LINKED_RENDER_MAX_CORRECTIONS) {
                return Err(l3d_err("linked 3D corrections가 올바르지 않아요."));
            }
            let (mut layer_ids, mut layer_roles, mut main_eid) = (BTreeSet::new(), BTreeSet::new(), None::<&str>);
            for layer in layers {
                let lay = layer.as_object().ok_or_else(|| l3d_err("linked 3D layer가 올바르지 않아요."))?;
                let (Some(eid), Some(role)) = (
                    lay.get("elementId").and_then(Value::as_str).filter(|s| is_safe_linked_id(s)),
                    lay.get("role").and_then(Value::as_str).filter(|r| LINKED_ROLES.contains(r)),
                ) else { return Err(l3d_err("linked 3D layer가 올바르지 않아요.")); };
                if !exact_keys(lay, &["elementId", "role"]) || !layer_ids.insert(eid) || !layer_roles.insert(role) {
                    return Err(l3d_err("linked 3D layer 참조가 중복되거나 올바르지 않아요."));
                }
                if role == "main-line" { main_eid = Some(eid); }
            }
            let Some(main_line_eid) = main_eid.filter(|eid| claimed.insert(*eid)) else {
                return Err(l3d_err("linked 3D main-line 요소 소유권이 모호해요."));
            };
            validate_pass_revision(&lo["passRevision"], ssh)?;
            let native = admissions.iter().find(|a| a.page_id == page_id && a.bundle_id == bid && a.element_id == main_line_eid);
            let req = parse_artifact_req(&lo["passRevision"]["artifact"], native)?;
            let Some(idxs) = el_indexes.get(main_line_eid).filter(|v| v.len() == 1) else {
                return Err(l3d_err("linked 3D main-line 요소가 없거나 중복됐어요."));
            };
            let el_idx = idxs[0];
            let el = &els[el_idx];
            if el.get("type").and_then(Value::as_str) != Some("image") || el.get("src").and_then(Value::as_str) != Some(req.locator.as_str()) {
                return Err(l3d_err("linked 3D main-line 소스가 영수증과 달라요."));
            }
            let el_path = format!("/doc/pagesList/{page_idx}/elements/{el_idx}/src");
            let art_path = format!("/doc/pagesList/{page_idx}/linked3dRender/links/{link_idx}/passRevision/artifact/locator");
            if allowed.insert(el_path, req.locator.clone()).is_some() || allowed.insert(art_path, req.locator.clone()).is_some() {
                return Err(l3d_err("linked 3D locator 경로가 중복 소유됐어요."));
            }
            if native.is_none() {
                if let Some(prev) = by_asset_id.get(&req.asset_id) {
                    if prev != &req { return Err(l3d_err("동일한 linked 3D 해시에 충돌하는 영수증이 있어요.")); }
                } else {
                    by_asset_id.insert(req.asset_id.clone(), req);
                }
            }
        }
    }
    if occurrences.len() != allowed.len() || occurrences.iter().any(|(p, v)| allowed.get(p).map(String::as_str) != Some(v.as_str())) {
        return Err(l3d_err("예약된 3D 패스 locator가 정확한 영수증 쌍이 아니에요."));
    }
    Ok(by_asset_id.into_values().collect())
}

pub(crate) async fn assert_linked_3d_pass_assets_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    cover: &Value,
    pages: &Value,
    doc: &Value,
    admissions: &[NativeMainLineAdmission],
) -> Result<(), PgRwError> {
    let reqs = extract_linked_3d_pass_requirements(cover, pages, doc, admissions)?;
    if reqs.is_empty() { return Ok(()); }
    let ids: Vec<String> = reqs.iter().map(|r| r.asset_id.clone()).collect();
    let rows = tx.query(SELECT_LINKED_3D_ASSETS_SQL, &[&work_id, &ids]).await.map_err(map_creator_pg_error)?;
    let req_map: BTreeMap<&str, &Linked3dAssetRequirement> = reqs.iter().map(|r| (r.asset_id.as_str(), r)).collect();
    let mut found = BTreeSet::new();
    for row in rows {
        let r_work: String = row.try_get(0).map_err(decode_err)?;
        let r_asset: String = row.try_get(1).map_err(decode_err)?;
        let r_type: String = row.try_get(2).map_err(decode_err)?;
        let r_mime: String = row.try_get(3).map_err(decode_err)?;
        let descriptor: Value = row.try_get(4).map_err(decode_err)?;
        let byte_size: i32 = row.try_get(5).map_err(decode_err)?;
        let sha256: String = row.try_get(6).map_err(decode_err)?;
        let width: Option<i32> = row.try_get(7).map_err(decode_err)?;
        let height: Option<i32> = row.try_get(8).map_err(decode_err)?;
        let decoded_bytes: Option<i32> = row.try_get(9).map_err(decode_err)?;
        let Some(req) = req_map.get(r_asset.as_str()) else { return Err(l3d_err("예상치 못한 linked 3D 자산 행이 반환됐어요.")); };
        let desc_ok = descriptor.as_object().is_some_and(|d| d.len() == 2 && d.get("version").and_then(Value::as_i64) == Some(1))
            && descriptor.get("element").and_then(Value::as_object).is_some_and(|e| {
                e.len() == 7 && e.get("id").and_then(Value::as_str) == Some(req.asset_id.as_str())
                    && e.get("type").and_then(Value::as_str) == Some("image")
                    && e.get("x").and_then(Value::as_i64) == Some(0) && e.get("y").and_then(Value::as_i64) == Some(0)
                    && e.get("rotation").and_then(Value::as_i64) == Some(0)
                    && e.get("width").and_then(Value::as_u64) == Some(req.width)
                    && e.get("height").and_then(Value::as_u64) == Some(req.height)
            });
        if r_work != work_id || r_type != "image" || r_mime != "image/png"
            || u64::try_from(byte_size).ok() != Some(req.byte_size)
            || sha256 != req.raw_sha256
            || width.and_then(|v| u64::try_from(v).ok()) != Some(req.width)
            || height.and_then(|v| u64::try_from(v).ok()) != Some(req.height)
            || decoded_bytes.and_then(|v| u64::try_from(v).ok()) != Some(req.decoded_rgba_bytes)
            || !desc_ok || !found.insert(r_asset)
        {
            return Err(l3d_err("연동 3D 패스 자산 메타데이터가 영수증과 일치하지 않아요."));
        }
    }
    if found.len() != reqs.len() {
        return Err(l3d_err("연동 3D 패스 자산이 작품 저장소에 존재하지 않아요."));
    }
    Ok(())
}
