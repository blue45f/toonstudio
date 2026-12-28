#![forbid(unsafe_code)]
//! `studio-project-graph` 검수 캡처 완료·취소·조회(`complete`, `cancel`, `findPrepared`, `listAssets`) PG17 트랜잭션.

use serde_json::{json, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::capture_write::{
    artifact_id_for_work, assert_prepared_tx, assert_source_revision_tx, capture_intent_key,
    capture_page_asset_id, lock_target_artifact_tx, lock_work_source_tx, page_geometry_key,
    prepare_key, str_field, strip_intent_fields, terminal_receipt_tx, verify_reviewers_tx,
    verify_work_source, CaptureAssetRow, CaptureTerminalStatus, INSERT_RECEIPT_SQL,
    LOCK_WORK_EXISTS_SQL, SELECT_BLOB_CLEAN_EXACT_SQL, SELECT_RECEIPT_SQL,
};
use super::capture_write_storage::{
    canonical_json_str, lock_owned_derived_storage_tx, spec_to_json,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401, MAX_IDENTIFIER_CHARS,
    NOT_FOUND_MSG,
};
use crate::pg_rw::studio_live::ADVISORY_LOCK_CRDT_SQL;
use crate::pg_rw::{PgRwError, PgRwPool};

const SELECT_COMPLETED_PREVIEWS_SQL: &str = r#"SELECT "blobHash"::text, ordinal::integer FROM studio_revision_blob WHERE "revisionId" = $1::text AND role = 'preview' ORDER BY ordinal ASC"#;
const SELECT_NEXT_OP_SEQ_SQL: &str = r#"SELECT (COALESCE(MAX(sequence), 0) + 1)::bigint FROM studio_operation WHERE "artifactId" = $1::text"#;
const INSERT_REV_SQL: &str = r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt", message) VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, $5::bigint, $6::text, $7::text, $8::text::timestamptz, $9::text)"#;
const INSERT_REV_PARENT_SQL: &str = r#"INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal) VALUES ($1::text, $2::text, 0)"#;
const INSERT_REV_BLOB_SQL: &str = r#"INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal) VALUES ($1::text, $2::text, 'preview', $3::integer)"#;
const INSERT_OP_SQL: &str = r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "commandType", scope, "payloadHash", operation, "issuedAt") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::text, $6::text, $7::text, 'review.snapshot-create', $8::jsonb, $9::text, $10::jsonb, $11::text::timestamptz)"#;
const INSERT_REVIEW_SQL: &str = r#"INSERT INTO studio_review (id, "artifactId", "revisionId", "requestedBy", title, status) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'open')"#;
const INSERT_REVIEWER_SQL: &str = r#"INSERT INTO studio_review_reviewer ("reviewId", "reviewerUserId") VALUES ($1::text, $2::text) ON CONFLICT DO NOTHING"#;
const UPDATE_ARTIFACT_HEAD_SQL: &str = r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1::text"#;
const LIST_CAPTURE_ASSETS_RO_SQL: &str = r#"SELECT a."assetId"::text, a.sha256::text, EXISTS(SELECT 1 FROM creator_work_asset_storage_reference r WHERE r."workId" = a."workId" AND r."sourceAssetId" = a."assetId" AND r.purpose = 'derived') FROM creator_work_asset a WHERE a."workId" = $1::text AND a."uploadedBy" = $2::text AND a."assetId" LIKE $3::text"#;

pub fn complete_capture_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    intent: Value,
    pages: Vec<(usize, String)>,
    validator: &'static str,
) -> Result<CaptureTerminalStatus, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&intent, "workId"), MAX_IDENTIFIER_CHARS)?;
    let iid = require_id(str_field(&intent, "intentId"), MAX_IDENTIFIER_CHARS)?;
    let pages_json: Vec<Value> = pages.iter().map(|(o, s)| json!({ "ordinal": o, "sha256": s })).collect();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (owner, rev, doc, can_manage) =
                lock_work_source_tx(tx, &actor, &wid, intent.get("writeContext")).await?;
            let pid = str_field(&intent, "projectId").to_string();
            let aid = str_field(&intent, "artifactId").to_string();
            let scope = intent.get("sourceRevisionScope").cloned();
            assert_source_revision_tx(tx, &intent, Some(&pid), scope.as_ref()).await?;
            let _ = lock_target_artifact_tx(tx, &intent, false).await?;
            assert_prepared_tx(tx, &actor, &intent).await?;
            if let Some(prior) = terminal_receipt_tx(tx, &actor, &intent).await? {
                if let CaptureTerminalStatus::Completed(ref subj) = prior {
                    let rev_id = str_field(subj, "revisionId");
                    let rows = tx
                        .query(SELECT_COMPLETED_PREVIEWS_SQL, &[&rev_id])
                        .await
                        .map_err(map_graph_pg_error)?;
                    let existing: Vec<Value> = rows
                        .iter()
                        .map(|r| {
                            let h: String = r.try_get(0).unwrap_or_default();
                            let o: i32 = r.try_get(1).unwrap_or(-1);
                            json!({ "ordinal": o, "sha256": h })
                        })
                        .collect();
                    if canonical_sha256_pg(&json!(existing)) != canonical_sha256_pg(&json!(pages_json)) {
                        return Err(conflict("preview-idempotency-conflict", "이미 다른 페이지 목록으로 완료된 캡처예요."));
                    }
                }
                return Ok(prior);
            }
            verify_work_source(rev, &doc, &intent)?;
            let expected_head = lock_target_artifact_tx(tx, &intent, true).await?;
            let key = capture_intent_key(&actor, &wid, &iid);
            let intent_digest = canonical_sha256_pg(&intent);
            let mut sorted_pages = pages.clone();
            sorted_pages.sort_by(|a, b| a.1.cmp(&b.1));
            let mut rasters = Vec::with_capacity(pages.len());
            for (ord, sha) in &sorted_pages {
                let asset_id = capture_page_asset_id(&key, *ord);
                let obj = lock_owned_derived_storage_tx(tx, &wid, &asset_id, sha, None).await?;
                let object_key = canonical_json_str(&spec_to_json(&obj));
                if tx
                    .query_opt(SELECT_BLOB_CLEAN_EXACT_SQL, &[sha, &obj.byte_length, &object_key])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_none()
                {
                    return Err(conflict("preview-blob-unready", "프리뷰 블롭이 준비되지 않았어요."));
                }
                let gkey = page_geometry_key(&actor, &wid, &iid, *ord);
                if let Some(grow) = tx
                    .query_opt(SELECT_RECEIPT_SQL, &[&aid, &actor, &gkey])
                    .await
                    .map_err(map_graph_pg_error)?
                {
                    let gresp: Value = grow.try_get(0).map_err(decode_err)?;
                    let r = gresp.get("raster").cloned().unwrap_or(Value::Null);
                    let r_ord = r.get("ordinal").and_then(Value::as_u64);
                    let r_sha = r.get("sha256").and_then(Value::as_str);
                    let r_w = r.get("width").and_then(Value::as_u64).unwrap_or(0);
                    let r_h = r.get("height").and_then(Value::as_u64).unwrap_or(0);
                    if str_field(&gresp, "intentDigest") != intent_digest
                        || r_ord != Some(*ord as u64)
                        || r_sha != Some(sha.as_str())
                        || r_w == 0
                        || r_h == 0
                    {
                        return Err(conflict("preview-page-geometry-mismatch", "페이지 크기 증빙이 일치하지 않아요."));
                    }
                    rasters.push((*ord, r));
                }
            }
            rasters.sort_by_key(|(o, _)| *o);
            let checkpoint_id = format!("review-checkpoint-{key}");
            let submission_id = format!("review-submission-{key}");
            let revision_id = format!("review-snapshot-{key}");
            let review_id = format!("review-{key}");
            let seq: i64 = tx
                .query_one(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            let digest = str_field(&intent, "sourceContentDigest").to_string();
            let device_id = str_field(&intent, "deviceId").to_string();
            let created_at = str_field(&intent, "createdAt").to_string();
            let title = str_field(&intent, "title").to_string();
            for (rid, kind, parent) in [
                (&checkpoint_id, "checkpoint", expected_head.as_str()),
                (&submission_id, "submission", checkpoint_id.as_str()),
                (&revision_id, "review-snapshot", submission_id.as_str()),
            ] {
                tx.execute(
                    INSERT_REV_SQL,
                    &[rid, &aid, &kind, &digest, &seq, &actor, &device_id, &created_at, &title],
                )
                .await
                .map_err(map_graph_pg_error)?;
                tx.execute(INSERT_REV_PARENT_SQL, &[rid, &parent])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            for (ord, sha) in &pages {
                let ord_i32 = i32::try_from(*ord)
                    .map_err(|_| PgRwError::BadRequest("ordinal overflow".to_string()))?;
                tx.execute(INSERT_REV_BLOB_SQL, &[&revision_id, sha, &ord_i32])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            let mut payload = json!({
                "intent": intent,
                "sourceSnapshot": doc,
                "previews": pages_json,
                "validation": validator,
            });
            if rasters.len() == pages.len() {
                if let Some(m) = payload.as_object_mut() {
                    m.insert("sourceMapVersion".into(), json!(1));
                    m.insert("pageRasters".into(), Value::Array(rasters.into_iter().map(|(_, r)| r).collect()));
                }
            }
            let cmd_id = format!("review-capture-{key}");
            let op = json!({
                "commandId": cmd_id, "type": "review.snapshot-create",
                "payload": payload, "patches": [], "inversePatches": [], "invalidations": [],
            });
            let op_scope = json!({ "projectId": pid });
            let payload_hash = canonical_sha256_pg(&payload);
            tx.execute(
                INSERT_OP_SQL,
                &[&aid, &seq, &cmd_id, &expected_head, &revision_id, &actor, &device_id, &op_scope, &payload_hash, &op, &created_at],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(INSERT_REVIEW_SQL, &[&review_id, &aid, &revision_id, &actor, &title])
                .await
                .map_err(map_graph_pg_error)?;
            let reviewers = verify_reviewers_tx(tx, &owner, &wid, can_manage, &intent).await?;
            for ruid in &reviewers {
                tx.execute(INSERT_REVIEWER_SQL, &[&review_id, ruid])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            tx.execute(UPDATE_ARTIFACT_HEAD_SQL, &[&aid, &submission_id])
                .await
                .map_err(map_graph_pg_error)?;
            let subject = json!({
                "schemaVersion": 1, "workId": wid, "projectId": pid, "artifactId": aid,
                "reviewId": review_id, "revisionId": revision_id, "rootGraphHash": digest,
            });
            let req_hash = canonical_sha256_pg(&json!({ "intent": intent, "pages": pages_json }));
            let receipt = json!({ "status": "completed", "fingerprint": intent_digest, "subject": subject });
            tx.execute(INSERT_RECEIPT_SQL, &[&aid, &actor, &key, &req_hash, &revision_id, &receipt])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(CaptureTerminalStatus::Completed(subject))
        })
    })
}

pub fn find_prepared_capture_pg17(pool: &PgRwPool, actor_id: &str, capture: Value) -> Result<Option<Value>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&capture, "workId"), MAX_IDENTIFIER_CHARS)?;
    let iid = require_id(str_field(&capture, "intentId"), MAX_IDENTIFIER_CHARS)?;
    let aid = artifact_id_for_work(&wid);
    let pk = prepare_key(&actor, &wid, &iid);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(SELECT_RECEIPT_SQL, &[&aid, &actor, &pk])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(None);
            };
            let resp: Value = row.try_get(0).map_err(decode_err)?;
            let Some(intent) = resp.get("intent").cloned() else {
                return Ok(None);
            };
            if canonical_sha256_pg(&strip_intent_fields(&intent)) != canonical_sha256_pg(&capture) {
                return Err(conflict("preview-idempotency-conflict", "같은 intentId가 다른 캡처 요청에 이미 사용됐어요."));
            }
            Ok(Some(intent))
        })
    })
}

pub fn cancel_capture_pg17(pool: &PgRwPool, actor_id: &str, intent: Value) -> Result<CaptureTerminalStatus, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&intent, "workId"), MAX_IDENTIFIER_CHARS)?;
    let iid = require_id(str_field(&intent, "intentId"), MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            // 제한 편집 취소도 현재 배정을 먼저 검증한 뒤 대상과 영수증을 잠근다.
            // 일반 편집자의 미완료 취소 경로는 기존처럼 회수 후에도 정리할 수 있다.
            if let Some(wc) = intent.get("writeContext") {
                let _ = lock_work_source_tx(tx, &actor, &wid, Some(wc)).await?;
            }
            tx.execute(ADVISORY_LOCK_CRDT_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            let _ = tx
                .query_opt(LOCK_WORK_EXISTS_SQL, &[&wid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let head_id = lock_target_artifact_tx(tx, &intent, false).await?;
            assert_prepared_tx(tx, &actor, &intent).await?;
            if let Some(prior) = terminal_receipt_tx(tx, &actor, &intent).await? {
                return Ok(prior);
            }
            let aid = str_field(&intent, "artifactId").to_string();
            let key = capture_intent_key(&actor, &wid, &iid);
            let fp = canonical_sha256_pg(&intent);
            let resp = json!({ "status": "cancelled", "fingerprint": fp });
            tx.execute(INSERT_RECEIPT_SQL, &[&aid, &actor, &key, &fp, &head_id, &resp])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(CaptureTerminalStatus::Cancelled)
        })
    })
}

pub fn list_capture_assets_pg17(pool: &PgRwPool, actor_id: &str, intent: Value) -> Result<Vec<CaptureAssetRow>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&intent, "workId"), MAX_IDENTIFIER_CHARS)?;
    let iid = require_id(str_field(&intent, "intentId"), MAX_IDENTIFIER_CHARS)?;
    let pattern = format!("review-preview-{}-%", capture_intent_key(&actor, &wid, &iid));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            assert_prepared_tx(tx, &actor, &intent).await?;
            let rows = tx
                .query(LIST_CAPTURE_ASSETS_RO_SQL, &[&wid, &actor, &pattern])
                .await
                .map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for r in rows {
                out.push(CaptureAssetRow {
                    asset_id: r.try_get(0).map_err(decode_err)?,
                    sha256: r.try_get(1).map_err(decode_err)?,
                    generated: r.try_get(2).map_err(decode_err)?,
                });
            }
            Ok(out)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_capture_write_commit_sql_hygiene() {
        for (sql, n) in [
            (SELECT_COMPLETED_PREVIEWS_SQL, 1),
            (SELECT_NEXT_OP_SEQ_SQL, 1),
            (LIST_CAPTURE_ASSETS_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (INSERT_REV_SQL, 9),
            (INSERT_REV_PARENT_SQL, 2),
            (INSERT_REV_BLOB_SQL, 3),
            (INSERT_OP_SQL, 11),
            (INSERT_REVIEW_SQL, 5),
            (INSERT_REVIEWER_SQL, 2),
            (UPDATE_ARTIFACT_HEAD_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(UPDATE_ARTIFACT_HEAD_SQL.contains("GREATEST("));
    }
}
