#![forbid(unsafe_code)]
//! `creator_work.doc` 기준선 reader capability 추출·강제 및 `legacyPigmentArchive` 보존 검증.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::pg_rw::studio_live::crdt_tx_append;
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    enforce_reader_capabilities, STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YMapData, YVal};
use crate::realtime::sio::pg17_crdt_root_schema::primitives::{
    is_bounded_studio_crdt_id, is_safe_integer_val, stringify_js_json,
};
use crate::realtime::sio::pg17_crdt_root_schema::stroke_paint::{
    STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS, STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS,
    STUDIO_CRDT_STROKE_JSON_KEYS, STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS,
};
use crate::realtime::sio::pg17_crdt_root_schema::stroke_programs::{
    has_valid_studio_legacy_pigment_archive_stroke, STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
};
use crate::realtime::yjs_protocol_v1::YjsUpdate;

pub(crate) use crdt_tx_append::extract_baseline_doc_reader_capabilities;

const SELECT_WORK_TABLE_READY_SQL: &str =
    r#"SELECT to_regclass('public.creator_work') IS NOT NULL"#;
const SELECT_WORK_DOC_SQL: &str =
    r#"SELECT "doc" FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;

/// `creator_work.doc`에 `publicDraftProjection` 키가 있는지 검사한다.
#[allow(dead_code)]
pub(crate) fn has_public_draft_projection(doc: &Value) -> bool {
    doc.as_object()
        .is_some_and(|obj| obj.contains_key("publicDraftProjection"))
}

/// `creator_work.doc`의 `pagesList[*].elements` 또는 `master.elements`에
/// `legacyPigmentArchive`를 가진 요소가 있는지 검사한다.
pub(crate) fn has_legacy_pigment_archives(doc: &Value) -> bool {
    let Some(root) = doc.as_object() else {
        return false;
    };
    let check_container = |val: &Value| {
        val.get("elements")
            .and_then(Value::as_array)
            .is_some_and(|els| {
                els.iter().any(|el| {
                    el.as_object()
                        .is_some_and(|obj| obj.contains_key("legacyPigmentArchive"))
                })
            })
    };
    let in_pages = root
        .get("pagesList")
        .and_then(Value::as_array)
        .is_some_and(|pages| pages.iter().any(check_container));
    in_pages || root.get("master").is_some_and(check_container)
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ArchivedStrokeFingerprint {
    page_id: String,
    source_element_id: String,
    archive_canonical: String,
    stroke_canonical: String,
}

fn canonicalize_yval_sorted(val: &YVal) -> Option<YVal> {
    match val {
        YVal::Object(entries) => {
            let mut sorted: Vec<(String, YVal)> = Vec::with_capacity(entries.len());
            for (k, v) in entries {
                if matches!(v, YVal::Undefined) {
                    continue;
                }
                sorted.push((k.clone(), canonicalize_yval_sorted(v)?));
            }
            sorted.sort_by(|a, b| a.0.cmp(&b.0));
            Some(YVal::Object(sorted))
        }
        YVal::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for it in items {
                out.push(canonicalize_yval_sorted(it)?);
            }
            Some(YVal::Array(out))
        }
        YVal::Undefined | YVal::YMap(_) | YVal::YArray(_) | YVal::OtherYType | YVal::NonJson => {
            None
        }
        other => Some(other.clone()),
    }
}

fn canonicalize_extensions_without_group_id(ext: &YVal) -> Option<String> {
    let entries = ext.as_object()?;
    let mut filtered: Vec<(String, YVal)> = Vec::with_capacity(entries.len());
    for (k, v) in entries {
        if k == "groupId" || matches!(v, YVal::Undefined) {
            continue;
        }
        filtered.push((k.clone(), canonicalize_yval_sorted(v)?));
    }
    filtered.sort_by(|a, b| a.0.cmp(&b.0));
    stringify_js_json(&YVal::Object(filtered))
}

fn canonicalize_json_value_sorted(val: &Value) -> Option<String> {
    let yv = YVal::from_serde_json(val);
    let sorted = canonicalize_yval_sorted(&yv)?;
    stringify_js_json(&sorted)
}

fn extract_archived_stroke_fingerprint(
    doc: &MaterializedDoc,
    stroke_id: &str,
    record: &YMapData,
) -> Result<Option<ArchivedStrokeFingerprint>, CrdtStoreError> {
    let Some(ext) = record.get("extensions") else {
        return Ok(None);
    };
    let Some(archive) = ext.obj_get("legacyPigmentArchive") else {
        return Ok(None);
    };
    let payload_version = record
        .get("payloadVersion")
        .and_then(is_safe_integer_val)
        .ok_or(CrdtStoreError::InvalidPayload)?;
    if payload_version != STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
        || !has_valid_studio_legacy_pigment_archive_stroke(
            payload_version,
            record.get("type").and_then(YVal::as_str),
            record.get("kind").and_then(YVal::as_str),
            record.get("mode").and_then(YVal::as_str),
            Some(ext),
        )
    {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let page_id = record
        .get("pageId")
        .and_then(YVal::as_str)
        .filter(|s| is_bounded_studio_crdt_id(s))
        .ok_or(CrdtStoreError::InvalidPayload)?
        .to_owned();
    let source_element_id = archive
        .obj_get("sourceElementId")
        .and_then(YVal::as_str)
        .filter(|s| *s != stroke_id)
        .ok_or(CrdtStoreError::InvalidPayload)?
        .to_owned();
    let archive_sorted =
        canonicalize_yval_sorted(archive).ok_or(CrdtStoreError::InvalidPayload)?;
    let archive_canonical =
        stringify_js_json(&archive_sorted).ok_or(CrdtStoreError::InvalidPayload)?;

    // `sameArchive`와 동일하게 `groupId`, `deleted`, `status` 외 모든 획 보존 필드를 정규화 비교한다.
    let mut fields: Vec<(String, YVal)> = Vec::new();
    for key in [
        "id",
        "pageId",
        "layerId",
        "payloadVersion",
        "type",
        "kind",
        "mode",
        "stroke",
        "strokeWidth",
        "opacity",
        "sampleSpacing",
    ] {
        if let Some(v) = record.get(key) {
            let sorted = canonicalize_yval_sorted(v).ok_or(CrdtStoreError::InvalidPayload)?;
            fields.push((key.to_owned(), sorted));
        }
    }
    for &(key, _) in STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS {
        if let Some(v) = record.get(key) {
            let sorted = canonicalize_yval_sorted(v).ok_or(CrdtStoreError::InvalidPayload)?;
            fields.push((key.to_owned(), sorted));
        }
    }
    for &key in STUDIO_CRDT_STROKE_JSON_KEYS {
        if key == "extensions" {
            let ext_canon = canonicalize_extensions_without_group_id(ext)
                .ok_or(CrdtStoreError::InvalidPayload)?;
            fields.push((key.to_owned(), YVal::String(ext_canon)));
        } else if let Some(v) = record.get(key) {
            let sorted = canonicalize_yval_sorted(v).ok_or(CrdtStoreError::InvalidPayload)?;
            fields.push((key.to_owned(), sorted));
        }
    }
    for &key in STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS
        .iter()
        .chain(STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS.iter())
    {
        if let Some(v) = record.get(key) {
            let arr_id = v.as_yarray().ok_or(CrdtStoreError::InvalidPayload)?;
            let arr = doc
                .get_nested_array(arr_id)
                .ok_or(CrdtStoreError::InvalidPayload)?;
            fields.push((key.to_owned(), YVal::Array(arr.items().to_vec())));
        }
    }
    fields.sort_by(|a, b| a.0.cmp(&b.0));
    let stroke_canonical =
        stringify_js_json(&YVal::Object(fields)).ok_or(CrdtStoreError::InvalidPayload)?;

    Ok(Some(ArchivedStrokeFingerprint {
        page_id,
        source_element_id,
        archive_canonical,
        stroke_canonical,
    }))
}

fn collect_crdt_stroke_archives(
    doc: &MaterializedDoc,
) -> Result<(BTreeSet<String>, BTreeMap<String, ArchivedStrokeFingerprint>), CrdtStoreError> {
    let mut all_stroke_ids = BTreeSet::new();
    let mut archives = BTreeMap::new();
    let Some(strokes_opt) = doc.get_map_root("strokes") else {
        return Ok((all_stroke_ids, archives));
    };
    let Some(strokes) = strokes_opt else {
        return Err(CrdtStoreError::InvalidPayload);
    };
    for (stroke_id, val) in strokes.iter() {
        all_stroke_ids.insert(stroke_id.to_owned());
        let Some(map_id) = val.as_ymap() else {
            continue;
        };
        let Some(record) = doc.get_nested_map(map_id) else {
            continue;
        };
        if let Some(fp) = extract_archived_stroke_fingerprint(doc, stroke_id, record)? {
            archives.insert(stroke_id.to_owned(), fp);
        }
    }
    Ok((all_stroke_ids, archives))
}

fn collect_baseline_archives(doc: &Value) -> BTreeMap<(String, String), String> {
    let mut out = BTreeMap::new();
    let Some(root) = doc.as_object() else {
        return out;
    };
    let mut containers: Vec<(String, &Value)> = Vec::new();
    if let Some(pages) = root.get("pagesList").and_then(Value::as_array) {
        for page in pages {
            if let Some(pid) = page.get("id").and_then(Value::as_str) {
                containers.push((pid.to_owned(), page));
            }
        }
    }
    if let Some(master) = root.get("master") {
        containers.push(("__master__".to_owned(), master));
    }
    for (page_id, container) in containers {
        let Some(elements) = container.get("elements").and_then(Value::as_array) else {
            continue;
        };
        for el in elements {
            let Some(obj) = el.as_object() else {
                continue;
            };
            let Some(id) = obj.get("id").and_then(Value::as_str) else {
                continue;
            };
            let Some(arch) = obj.get("legacyPigmentArchive") else {
                continue;
            };
            if let Some(canon) = canonicalize_json_value_sorted(arch) {
                out.insert((page_id.clone(), id.to_owned()), canon);
            }
        }
    }
    out
}

/// 순수 기준선 문서 + `before -> merged` CRDT `legacyPigmentArchive` 보존 및 reader capability 검증.
pub(crate) fn verify_legacy_pigment_crdt_preservation(
    baseline: Option<&Value>,
    before: &YjsUpdate,
    merged: &YjsUpdate,
    reader_capabilities: &[String],
) -> Result<Vec<String>, CrdtStoreError> {
    let baseline_readers = baseline
        .map(extract_baseline_doc_reader_capabilities)
        .unwrap_or_default();
    enforce_reader_capabilities(&baseline_readers, reader_capabilities)?;

    let before_doc =
        MaterializedDoc::from_update(before).map_err(|_| CrdtStoreError::StorageCorruption)?;
    let merged_doc =
        MaterializedDoc::from_update(merged).map_err(|_| CrdtStoreError::InvalidPayload)?;

    let baseline_has_archives = baseline.is_some_and(has_legacy_pigment_archives);
    let (before_ids, before_archives) = collect_crdt_stroke_archives(&before_doc)?;
    let (merged_ids, merged_archives) = collect_crdt_stroke_archives(&merged_doc)?;

    if !baseline_has_archives && before_archives.is_empty() && merged_archives.is_empty() {
        return Ok(baseline_readers);
    }

    if !before_archives.is_empty() || !merged_archives.is_empty() {
        enforce_reader_capabilities(
            &[STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY.to_owned()],
            reader_capabilities,
        )?;
    }

    // 1. 기존 CRDT `before`에 있던 `extensions.legacyPigmentArchive`는 `merged`에서 제거·변조 불가.
    for (stroke_id, prev) in &before_archives {
        let Some(curr) = merged_archives.get(stroke_id) else {
            return Err(CrdtStoreError::InvalidPayload);
        };
        if curr != prev {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }

    // 2. 신규 보관 획은 기존 일반 획 ID를 재사용할 수 없고, `baseline` 동일 ID 보관본과 일치해야 한다.
    let baseline_archives = baseline.map(collect_baseline_archives).unwrap_or_default();
    for (stroke_id, curr) in &merged_archives {
        if before_archives.contains_key(stroke_id) {
            continue;
        }
        if before_ids.contains(stroke_id) {
            return Err(CrdtStoreError::InvalidPayload);
        }
        if curr.source_element_id == *stroke_id {
            return Err(CrdtStoreError::InvalidPayload);
        }
        if let Some(expected_arch) =
            baseline_archives.get(&(curr.page_id.clone(), stroke_id.clone()))
        {
            if expected_arch != &curr.archive_canonical {
                return Err(CrdtStoreError::InvalidPayload);
            }
        }
    }

    // 3. `baseline`에 존재하던 보관 획이 `merged`의 `strokes`에 실체화된 경우 보관 메타데이터를 벗길 수 없다.
    for ((page_id, el_id), expected_arch) in &baseline_archives {
        if merged_ids.contains(el_id) {
            let Some(curr) = merged_archives.get(el_id) else {
                return Err(CrdtStoreError::InvalidPayload);
            };
            if &curr.page_id != page_id || &curr.archive_canonical != expected_arch {
                return Err(CrdtStoreError::InvalidPayload);
            }
        }
    }

    Ok(baseline_readers)
}

/// 트랜잭션 내에서 `creator_work.doc` 기준선을 읽고 reader capability 및 `legacyPigmentArchive` 보존을 검증한다.
pub(crate) async fn verify_baseline_doc_and_legacy_pigment_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    before: &YjsUpdate,
    merged: &YjsUpdate,
    reader_capabilities: &[String],
) -> Result<Vec<String>, CrdtStoreError> {
    let table_ready: bool = tx
        .query_one(SELECT_WORK_TABLE_READY_SQL, &[])
        .await
        .map_err(|_| CrdtStoreError::Internal)?
        .try_get(0)
        .map_err(|_| CrdtStoreError::Internal)?;
    let baseline_doc: Option<Value> = if table_ready {
        match tx
            .query_opt(SELECT_WORK_DOC_SQL, &[&work_id])
            .await
            .map_err(|_| CrdtStoreError::Internal)?
        {
            Some(row) => row
                .try_get::<_, Option<Value>>(0)
                .map_err(|_| CrdtStoreError::Internal)?,
            None => None,
        }
    } else {
        None
    };
    verify_legacy_pigment_crdt_preservation(
        baseline_doc.as_ref(),
        before,
        merged,
        reader_capabilities,
    )
}
