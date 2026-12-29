#![forbid(unsafe_code)]
//! `creator_work_crdt_*` 트랜잭션 검증·적재(`append_update_tx`) 및
//! `READ ONLY` + `REPEATABLE READ` 하이드레이션·DB reader capability 일괄 조회 헬퍼.

use std::collections::BTreeSet;
use std::future::Future;
use std::pin::Pin;

use deadpool_postgres::Transaction;
use serde_json::Value;
use tokio_postgres::IsolationLevel;

use super::crdt_store::{
    assert_receipt_matches, decode_receipt, load_document_tx, persist_receipt_and_update_tx,
    AppendCrdtUpdateInput, AppendCrdtUpdateResult, CrdtHydrationState, CRDT_UNAVAILABLE_MSG,
    INVALID_INPUT_MSG, SELECT_RECEIPT_SQL, STUDIO_CRDT_UPDATE_ID_MAX_CHARS,
    STUDIO_CRDT_UPDATE_MAX_BYTES,
};
use super::{
    acquire_work_lock, begin_tx, finish_tx, map_pg_unavailable, parse_iso_utc_ms, unavailable,
    validate_bounded_id, validate_work_id, ADVISORY_LOCK_CRDT_SQL,
};
use crate::crypto::sha256;
use crate::pg_rw::{PgRwError, PgRwPool};

const SELECT_BG3D_TABLE_READY_SQL: &str =
    r#"SELECT to_regclass('public.studio_bg3d_bundle_revision') IS NOT NULL"#;
const SELECT_BG3D_VERSIONS_SQL: &str = r#"SELECT DISTINCT ("manifest"->>'version')::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text"#;
const SELECT_WORK_TABLE_READY_SQL: &str =
    r#"SELECT to_regclass('public.creator_work') IS NOT NULL"#;
const SELECT_WORK_DOC_SQL: &str =
    r#"SELECT "doc" FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;

const CANONICAL_READER_ORDER: [&str; 13] = [
    "bg3d-sixpass-bundle.v1",
    "bg3d-sixpass-bundle.v2",
    "legacy-pigment-preservation.v1",
    "procedural-svg.v1",
    "authoring-geometry.v1",
    "studio-crdt-text-layout-v1",
    "layer-composite-folder.v1",
    "studio-crdt-lettering-v1",
    "studio-crdt-text-box-v1",
    "print-guide.v1",
    "studio-crdt-page-grade-v1",
    "studio-crdt-stroke-fill-rule-v1",
    "studio-public-draft-projection.v1",
];
const PRESERVED_DRAW_FIELDS: [&str; 8] = [
    "legacyPigmentArchive", "psdGroupId", "psdRasterSourceId", "psdSource",
    "psdFolderPath", "colorizeMask", "colorizeMaskEnabled", "linked3dCorrection",
];
const TEXT_BOX_FIELDS: [&str; 7] = [
    "textBackgroundEnabled", "textBackgroundColor", "textBackgroundAlpha",
    "textBackgroundPaddingPx", "textHorizontalRatio", "textVerticalRatio", "dynamicText",
];

fn has_preserved_draw_doc(doc: &Value) -> bool {
    let Some(root) = doc.as_object() else { return false; };
    let has_in = |c: &Value| {
        c.get("elements").and_then(Value::as_array).is_some_and(|els| {
            els.iter().any(|el| {
                el.as_object().is_some_and(|o| {
                    o.get("type").and_then(Value::as_str) == Some("draw")
                        && PRESERVED_DRAW_FIELDS.iter().any(|k| o.contains_key(*k))
                })
            })
        })
    };
    root.get("pagesList").and_then(Value::as_array).is_some_and(|p| p.iter().any(has_in))
        || root.get("master").is_some_and(has_in)
}

/// `creator_work.doc` JSONB에서 필수 reader capability를 정본 순서로 추출한다.
pub fn extract_baseline_doc_reader_capabilities(doc: &Value) -> Vec<String> {
    let Some(root) = doc.as_object() else { return Vec::new(); };
    let mut found: BTreeSet<&'static str> = BTreeSet::new();
    if root.contains_key("publicDraftProjection") {
        found.insert("studio-public-draft-projection.v1");
    }
    if has_preserved_draw_doc(doc) {
        found.insert("legacy-pigment-preservation.v1");
    }
    let mut stack = vec![doc];
    while let Some(curr) = stack.pop() {
        match curr {
            Value::Object(map) => {
                let ty = map.get("type").and_then(Value::as_str);
                let has_el = map.get("elements").is_some_and(Value::is_array);
                if ty == Some("image") && map.contains_key("proceduralSvg") {
                    found.insert("procedural-svg.v1");
                }
                if (has_el && map.contains_key("canvasW"))
                    || (ty == Some("frame")
                        && (map.contains_key("editableFrame")
                            || map.get("points").and_then(Value::as_array).is_some_and(|p| p.len() != 8)))
                {
                    found.insert("authoring-geometry.v1");
                }
                if map.contains_key("compositePath") {
                    found.insert("layer-composite-folder.v1");
                }
                if matches!(ty, Some("text" | "bubble")) && TEXT_BOX_FIELDS.iter().any(|k| map.contains_key(*k)) {
                    found.insert("studio-crdt-text-box-v1");
                }
                let has_ellipse = map.get("drawingAssist").and_then(|a| a.pointer("/advanced/rulers")).and_then(Value::as_array)
                    .is_some_and(|rs| rs.iter().any(|r| r.as_object().is_some_and(|o| o.get("type").and_then(Value::as_str) == Some("concentric") && o.contains_key("ellipse"))));
                if has_el && (map.contains_key("printFrames") || has_ellipse) {
                    found.insert("print-guide.v1");
                }
                if ty == Some("draw") && map.get("fillRule").and_then(Value::as_str) == Some("evenodd") {
                    found.insert("studio-crdt-stroke-fill-rule-v1");
                }
                stack.extend(map.values().filter(|v| v.is_object() || v.is_array()));
            }
            Value::Array(items) => stack.extend(items.iter().filter(|v| v.is_object() || v.is_array())),
            _ => {}
        }
    }
    CANONICAL_READER_ORDER.iter().filter(|c| found.contains(*c)).map(|c| (*c).to_owned()).collect()
}

pub async fn query_work_db_readers_tx(tx: &Transaction<'_>, work_id: &str) -> Result<Vec<String>, PgRwError> {
    let mut found: BTreeSet<String> = BTreeSet::new();
    let map_u = |e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG);
    let bg3d_ready: bool = tx.query_one(SELECT_BG3D_TABLE_READY_SQL, &[]).await.map_err(map_u)?
        .try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    if bg3d_ready {
        let rows = tx.query(SELECT_BG3D_VERSIONS_SQL, &[&work_id]).await.map_err(map_u)?;
        if !rows.is_empty() {
            found.insert("bg3d-sixpass-bundle.v1".to_owned());
            for row in &rows {
                if row.try_get::<_, Option<String>>(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?.as_deref() == Some("2") {
                    found.insert("bg3d-sixpass-bundle.v2".to_owned());
                }
            }
        }
    }
    let work_ready: bool = tx.query_one(SELECT_WORK_TABLE_READY_SQL, &[]).await.map_err(map_u)?
        .try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    if work_ready {
        if let Some(row) = tx.query_opt(SELECT_WORK_DOC_SQL, &[&work_id]).await.map_err(map_u)? {
            if let Some(doc) = row.try_get::<_, Option<Value>>(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))? {
                found.extend(extract_baseline_doc_reader_capabilities(&doc));
            }
        }
    }
    Ok(CANONICAL_READER_ORDER.iter().filter(|c| found.contains(**c)).map(|c| (*c).to_owned()).collect())
}

/// 스냅샷·업데이트와 DB 유래 필수 reader capability를 `READ ONLY` + `REPEATABLE READ` 단일 스냅샷으로 조회한다.
pub fn load_hydration_and_db_readers_ro(
    pool: &PgRwPool,
    work_id: &str,
) -> Result<(CrdtHydrationState, Vec<String>), PgRwError> {
    let work = validate_work_id(work_id, INVALID_INPUT_MSG)?;
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(move |mut client| async move {
        let tx = begin_tx(&mut client, Some(IsolationLevel::RepeatableRead), true, uses_tx_pooler, CRDT_UNAVAILABLE_MSG).await?;
        let outcome = async {
            let hydration = load_document_tx(&tx, &work, None).await?;
            let db_readers = query_work_db_readers_tx(&tx, &work).await?;
            Ok((hydration, db_readers))
        }.await;
        finish_tx(tx, outcome, CRDT_UNAVAILABLE_MSG).await
    })
}

/// 작품별 CRDT advisory lock 아래 멱등 영수증 선점, 트랜잭션 내부 검증(`validate_tx`), 업데이트 적재를 수행한다.
pub fn append_update_tx<F>(
    pool: &PgRwPool,
    input: AppendCrdtUpdateInput,
    validate_tx: F,
) -> Result<AppendCrdtUpdateResult, PgRwError>
where
    F: for<'a> FnOnce(&'a Transaction<'_>, &'a CrdtHydrationState) -> Pin<Box<dyn Future<Output = Result<(), PgRwError>> + Send + 'a>>
        + Send
        + 'static,
{
    let work = validate_work_id(&input.work_id, INVALID_INPUT_MSG)?;
    let update_id = validate_bounded_id(&input.update_id, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?;
    parse_iso_utc_ms(&input.created_at, INVALID_INPUT_MSG)?;
    if input.payload.is_empty() || input.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let actor = match input.actor_user_id.as_deref() {
        Some(a) => Some(validate_bounded_id(a, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?),
        None => None,
    };
    let expected_hash = sha256(&input.payload);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, CRDT_UNAVAILABLE_MSG).await?;
            let map_u = |e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG);
            if let Some(existing) = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id]).await.map_err(map_u)? {
                let receipt = decode_receipt(&existing)?;
                assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
                return Ok(AppendCrdtUpdateResult { inserted: false, receipt });
            }
            let current = load_document_tx(tx, &work, None).await?;
            validate_tx(tx, &current).await?;
            if let Some(receipt) = persist_receipt_and_update_tx(tx, &work, &update_id, actor.as_deref(), &input.payload, &input.created_at).await? {
                return Ok(AppendCrdtUpdateResult { inserted: true, receipt });
            }
            let conflicting = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id]).await.map_err(map_u)?
                .ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?;
            let receipt = decode_receipt(&conflicting)?;
            assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
            Ok(AppendCrdtUpdateResult { inserted: false, receipt })
        })
    })
}

/// 작품별 CRDT advisory lock 아래에서 권한 검사(재전송 포함)·검증·영수증/귀속 기록을 단일 트랜잭션으로 수행한다.
pub fn append_update_with_auth_tx<A, V, FA, FR, FV, FI>(
    pool: &PgRwPool,
    input: AppendCrdtUpdateInput,
    authorize_tx: FA,
    on_replay_tx: FR,
    validate_tx: FV,
    after_insert_tx: FI,
) -> Result<(AppendCrdtUpdateResult, Option<V>), PgRwError>
where
    A: Send + 'static,
    V: Send + 'static,
    FA: for<'a> FnOnce(
            &'a Transaction<'_>,
            &'a str,
        ) -> Pin<Box<dyn Future<Output = Result<A, PgRwError>> + Send + 'a>>
        + Send
        + 'static,
    FR: for<'a> FnOnce(
            &'a Transaction<'_>,
            &'a A,
            &'a super::crdt_store::CrdtUpdateReceiptRecord,
        ) -> Pin<Box<dyn Future<Output = Result<(), PgRwError>> + Send + 'a>>
        + Send
        + 'static,
    FV: for<'a> FnOnce(
            &'a Transaction<'_>,
            &'a CrdtHydrationState,
            &'a A,
        ) -> Pin<Box<dyn Future<Output = Result<V, PgRwError>> + Send + 'a>>
        + Send
        + 'static,
    FI: for<'a> FnOnce(
            &'a Transaction<'_>,
            &'a A,
            &'a super::crdt_store::CrdtUpdateReceiptRecord,
            &'a V,
        ) -> Pin<Box<dyn Future<Output = Result<(), PgRwError>> + Send + 'a>>
        + Send
        + 'static,
{
    let work = validate_work_id(&input.work_id, INVALID_INPUT_MSG)?;
    let update_id = validate_bounded_id(&input.update_id, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?;
    parse_iso_utc_ms(&input.created_at, INVALID_INPUT_MSG)?;
    if input.payload.is_empty() || input.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let actor = match input.actor_user_id.as_deref() {
        Some(a) => Some(validate_bounded_id(a, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?),
        None => None,
    };
    let expected_hash = sha256(&input.payload);
    let expected_hash_hex = crate::crypto::sha256_hex(&input.payload);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, CRDT_UNAVAILABLE_MSG).await?;
            let auth = authorize_tx(tx, &expected_hash_hex).await?;
            let map_u = |e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG);
            if let Some(existing) = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id]).await.map_err(map_u)? {
                let receipt = decode_receipt(&existing)?;
                assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
                on_replay_tx(tx, &auth, &receipt).await?;
                return Ok((AppendCrdtUpdateResult { inserted: false, receipt }, None));
            }
            let current = load_document_tx(tx, &work, None).await?;
            let validated = validate_tx(tx, &current, &auth).await?;
            if let Some(receipt) = persist_receipt_and_update_tx(tx, &work, &update_id, actor.as_deref(), &input.payload, &input.created_at).await? {
                after_insert_tx(tx, &auth, &receipt, &validated).await?;
                return Ok((AppendCrdtUpdateResult { inserted: true, receipt }, Some(validated)));
            }
            let conflicting = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id]).await.map_err(map_u)?
                .ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?;
            let receipt = decode_receipt(&conflicting)?;
            assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
            on_replay_tx(tx, &auth, &receipt).await?;
            Ok((AppendCrdtUpdateResult { inserted: false, receipt }, None))
        })
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use super::super::test_support::*;
    use super::*;

    #[test]
    fn sql_contracts_zero_ddl_ro_lock_free_and_baseline_readers() {
        let sqls = [SELECT_BG3D_TABLE_READY_SQL, SELECT_BG3D_VERSIONS_SQL, SELECT_WORK_TABLE_READY_SQL, SELECT_WORK_DOC_SQL];
        assert_ro_lock_free(&sqls);
        for sql in sqls { assert_sequential_placeholders(sql); }
        let doc = json!({
            "publicDraftProjection": { "version": 1, "choice": "exclude", "pages": [], "masterExcludedElementIds": [] },
            "pagesList": [{ "id": "p1", "elements": [{ "id": "s1", "type": "draw", "legacyPigmentArchive": { "version": 1, "sourceElementId": "src-1", "sourceIndex": 0 } }] }]
        });
        assert_eq!(extract_baseline_doc_reader_capabilities(&doc), vec!["legacy-pigment-preservation.v1", "studio-public-draft-projection.v1"]);
    }
}
