#![forbid(unsafe_code)]
//! `studio-project-graph` 검수 캡처 4종(`prepare`, `pages/:ordinal`, `complete`, `cancel`) PG17 쓰기 저장소.
//!
//! - 일반 편집 권한(`edit`)과 제한 편집(`writeContext`, `capture_scoped_write`)을 함께 처리한다.
//! - 잠금 순서: `ADVISORY_LOCK_CRDT_SQL` -> `creator_work FOR UPDATE` -> `creator_work_collaborator`
//!   -> `creator_draft_collaboration_room` -> `production_project FOR SHARE`
//!   -> `creator_work_scoped_write_policy FOR UPDATE` -> `studio_artifact FOR UPDATE`
//!   -> `creator_asset_storage_object FOR UPDATE`(오름차순 `sha256` 정렬).

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::capture_scoped_write::{
    bootstrap_capture_graph_pg17, load_and_authorize_capture_source_tx,
};
pub use super::capture_write_commit::{
    cancel_capture_pg17, complete_capture_pg17, find_prepared_capture_pg17,
    list_capture_assets_pg17,
};
pub use super::capture_write_storage::{
    begin_delete_generated_ref_pg17, complete_delete_generated_ref_pg17,
    delete_unreferenced_capture_asset_pg17, is_derived_object_unregistered_pg17,
    parse_storage_object_spec, GeneratedDeletePlan, StorageObjectSpec,
};
use super::capture_write_storage::{
    canonical_json_str, lock_owned_derived_storage_tx, register_storage_object_and_ref_tx,
    spec_to_json, upsert_capture_source_asset_tx,
};
use super::core_graph_routes::get_project_by_work;
use super::core_mutations::{create_artifact, create_project, CreateArtifactInput, CreateProjectInput};
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401, FORBIDDEN_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub(super) const LOCK_WORK_EXISTS_SQL: &str = r#"SELECT id::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;
const SELECT_TARGET_ARTIFACT_LOCK_SQL: &str = r#"SELECT a."projectId"::text, p."workId"::text, a.kind::text, a."headRevisionId"::text, r."rootGraphHash"::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN studio_revision r ON r.id = a."headRevisionId" AND r."artifactId" = a.id WHERE a.id = $1::text LIMIT 1 FOR UPDATE OF a"#;
const SELECT_SOURCE_REV_LOCK_SQL: &str = r#"SELECT a."projectId"::text, p."workId"::text, r."rootGraphHash"::text, a.scope FROM studio_revision r JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" WHERE r.id = $1::text AND a.id = $2::text LIMIT 1 FOR SHARE OF r, a FOR KEY SHARE OF p"#;
pub(super) const SELECT_RECEIPT_SQL: &str = r#"SELECT response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;
pub(super) const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;
const INSERT_RECEIPT_IGNORE_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb) ON CONFLICT ("artifactId", "actorUserId", "idempotencyKeyHash") DO NOTHING"#;
const SELECT_REVIEWER_ACCESS_SQL: &str = r#"SELECT c.id::text FROM unnest($1::text[]) AS c(id) WHERE c.id = $2::text OR EXISTS (SELECT 1 FROM creator_work_collaborator m WHERE m."workId" = $3::text AND m."userId" = c.id AND m.status = 'active')"#;
const INSERT_BLOB_CLEAN_SQL: &str = r#"INSERT INTO studio_blob (hash, size, "mediaType", "objectKey", "encryptionMetadata", "malwareStatus", "formatStatus") VALUES ($1::text, $2::bigint, 'image/png', $3::text, NULL, 'clean', 'valid') ON CONFLICT (hash) DO NOTHING"#;
pub(super) const SELECT_BLOB_CLEAN_EXACT_SQL: &str = r#"SELECT hash::text FROM studio_blob WHERE hash = $1::text AND size = $2::bigint AND "mediaType" = 'image/png' AND "objectKey" = $3::text AND "encryptionMetadata" IS NULL AND "malwareStatus" = 'clean' AND "formatStatus" = 'valid' LIMIT 1"#;

#[derive(Debug, Clone)]
pub enum CaptureTerminalStatus {
    Cancelled,
    Completed(Value),
}

#[derive(Debug, Clone)]
pub struct CaptureAssetRow {
    pub asset_id: String,
    pub sha256: String,
    pub generated: bool,
}

pub struct RegisterCapturePageInput {
    pub intent: Value,
    pub ordinal: usize,
    pub asset_id: String,
    pub bytes: Vec<u8>,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
    pub source_object: StorageObjectSpec,
    pub derived_object: StorageObjectSpec,
}

pub fn artifact_id_for_work(work_id: &str) -> String {
    format!("review-manuscript-{}", canonical_sha256_pg(&json!(work_id)))
}

pub fn capture_intent_key(actor: &str, work_id: &str, intent_id: &str) -> String {
    canonical_sha256_pg(&json!({ "actorUserId": actor, "workId": work_id, "intentId": intent_id }))
}

pub(super) fn prepare_key(actor: &str, work_id: &str, intent_id: &str) -> String {
    canonical_sha256_pg(&json!({ "phase": "prepare", "actor": actor, "workId": work_id, "intentId": intent_id }))
}

pub(super) fn page_geometry_key(actor: &str, work_id: &str, intent_id: &str, ordinal: usize) -> String {
    canonical_sha256_pg(&json!({ "phase": "page-geometry", "actor": actor, "workId": work_id, "intentId": intent_id, "ordinal": ordinal }))
}

pub fn capture_page_asset_id(intent_key: &str, ordinal: usize) -> String {
    format!("review-preview-{intent_key}-{ordinal}")
}

pub(super) fn strip_intent_fields(intent: &Value) -> Value {
    let mut map: Map<String, Value> = intent.as_object().cloned().unwrap_or_default();
    for k in [
        "projectId", "artifactId", "expectedHeadRevisionId",
        "expectedHeadRootGraphHash", "sourceRevisionScope",
    ] {
        map.remove(k);
    }
    Value::Object(map)
}

pub(super) fn str_field<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

pub(super) fn verify_work_source(rev: i32, doc: &Value, capture: &Value) -> Result<(), PgRwError> {
    let expected_rev = capture.get("sourceServerRevision").and_then(Value::as_u64).unwrap_or(0);
    let expected_digest = str_field(capture, "sourceContentDigest");
    let expected_pages = capture.get("pageCount").and_then(Value::as_u64).unwrap_or(0) as usize;
    let pages_len = doc.get("pagesList").and_then(Value::as_array).map(Vec::len);
    if i64::from(rev) != expected_rev as i64
        || canonical_sha256_pg(doc) != expected_digest
        || pages_len != Some(expected_pages)
    {
        return Err(conflict(
            "preview-source-version-mismatch",
            "저장 원고 버전 또는 내용 해시가 일치하지 않아요.",
        ));
    }
    Ok(())
}

pub(super) async fn lock_work_source_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    write_context: Option<&Value>,
) -> Result<(String, i32, Value, bool), PgRwError> {
    let source = load_and_authorize_capture_source_tx(tx, actor, work_id, write_context).await?;
    Ok((source.owner_user_id, source.revision, source.doc, source.access.manage_members))
}

pub(super) async fn lock_target_artifact_tx(
    tx: &Transaction<'_>,
    intent: &Value,
    check_head: bool,
) -> Result<String, PgRwError> {
    let work_id = str_field(intent, "workId");
    let project_id = str_field(intent, "projectId");
    let artifact_id = str_field(intent, "artifactId");
    if artifact_id != artifact_id_for_work(work_id) {
        return Err(conflict("preview-target-mismatch", "검수 스냅샷 아티팩트가 일치하지 않아요."));
    }
    let row = tx
        .query_opt(SELECT_TARGET_ARTIFACT_LOCK_SQL, &[&artifact_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let t_pid: String = row.try_get(0).map_err(decode_err)?;
    let t_wid: String = row.try_get(1).map_err(decode_err)?;
    let a_kind: String = row.try_get(2).map_err(decode_err)?;
    let head_id: String = row.try_get(3).map_err(decode_err)?;
    let head_hash: String = row.try_get(4).map_err(decode_err)?;
    if t_pid != project_id || t_wid != work_id || a_kind != "review-snapshot" {
        return Err(conflict("preview-target-mismatch", "검수 스냅샷 아티팩트가 아니에요."));
    }
    if check_head
        && (head_id != str_field(intent, "expectedHeadRevisionId")
            || head_hash != str_field(intent, "expectedHeadRootGraphHash"))
    {
        return Err(conflict("preview-head-version-mismatch", "헤드 리비전이 변경됐어요."));
    }
    Ok(head_id)
}

pub(super) async fn assert_source_revision_tx(
    tx: &Transaction<'_>,
    capture: &Value,
    expected_project: Option<&str>,
    expected_scope: Option<&Value>,
) -> Result<Option<Value>, PgRwError> {
    let Some(sr) = capture.get("sourceRevision") else {
        return Ok(None);
    };
    let sr_aid = str_field(sr, "artifactId");
    let sr_rid = str_field(sr, "revisionId");
    let sr_hash = str_field(sr, "rootGraphHash");
    if sr_hash != str_field(capture, "sourceContentDigest") {
        return Err(conflict("preview-source-revision-mismatch", "원본 리비전 해시가 일치하지 않아요."));
    }
    let row = tx
        .query_opt(SELECT_SOURCE_REV_LOCK_SQL, &[&sr_rid, &sr_aid])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("preview-source-revision-mismatch", "원본 리비전을 찾을 수 없어요."))?;
    let r_pid: String = row.try_get(0).map_err(decode_err)?;
    let r_wid: String = row.try_get(1).map_err(decode_err)?;
    let r_hash: String = row.try_get(2).map_err(decode_err)?;
    let r_scope: Value = row.try_get(3).map_err(decode_err)?;
    if r_wid != str_field(capture, "workId")
        || r_hash != sr_hash
        || r_scope.get("projectId").and_then(Value::as_str) != Some(r_pid.as_str())
        || expected_project.is_some_and(|p| p != r_pid)
        || expected_scope.is_some_and(|s| canonical_sha256_pg(s) != canonical_sha256_pg(&r_scope))
    {
        return Err(conflict("preview-source-revision-mismatch", "원본 리비전 범위가 일치하지 않아요."));
    }
    Ok(Some(r_scope))
}

async fn prepared_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    capture: &Value,
) -> Result<Option<Value>, PgRwError> {
    let wid = str_field(capture, "workId");
    let aid = artifact_id_for_work(wid);
    let pk = prepare_key(actor, wid, str_field(capture, "intentId"));
    let Some(row) = tx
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
    if canonical_sha256_pg(&strip_intent_fields(&intent)) != canonical_sha256_pg(capture) {
        return Err(conflict("preview-idempotency-conflict", "같은 intentId가 다른 캡처 요청에 이미 사용됐어요."));
    }
    Ok(Some(intent))
}

pub(super) async fn assert_prepared_tx(tx: &Transaction<'_>, actor: &str, intent: &Value) -> Result<(), PgRwError> {
    let capture = strip_intent_fields(intent);
    let Some(prior) = prepared_receipt_tx(tx, actor, &capture).await? else {
        return Err(conflict("preview-intent-unprepared", "준비되지 않은 캡처 요청이에요."));
    };
    if canonical_sha256_pg(&prior) != canonical_sha256_pg(intent) {
        return Err(conflict("preview-intent-unprepared", "준비되지 않은 캡처 요청이에요."));
    }
    Ok(())
}

pub(super) async fn terminal_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    intent: &Value,
) -> Result<Option<CaptureTerminalStatus>, PgRwError> {
    let aid = str_field(intent, "artifactId");
    let key = capture_intent_key(actor, str_field(intent, "workId"), str_field(intent, "intentId"));
    let Some(row) = tx
        .query_opt(SELECT_RECEIPT_SQL, &[&aid, &actor, &key])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let resp: Value = row.try_get(0).map_err(decode_err)?;
    let expected_fp = canonical_sha256_pg(intent);
    if str_field(&resp, "fingerprint") != expected_fp {
        return Err(conflict("preview-idempotency-conflict", "같은 intentId가 다른 내용으로 이미 종료됐어요."));
    }
    match resp.get("status").and_then(Value::as_str) {
        Some("cancelled") => Ok(Some(CaptureTerminalStatus::Cancelled)),
        Some("completed") => Ok(Some(CaptureTerminalStatus::Completed(
            resp.get("subject")
                .cloned()
                .ok_or_else(|| conflict("studio_invariant_violation", "완료 대상이 없어요."))?,
        ))),
        _ => Err(conflict("studio_invariant_violation", "캡처 영수증 상태가 올바르지 않아요.")),
    }
}

pub(super) async fn verify_reviewers_tx(
    tx: &Transaction<'_>,
    owner_id: &str,
    work_id: &str,
    can_manage: bool,
    intent: &Value,
) -> Result<Vec<String>, PgRwError> {
    let Some(arr) = intent.get("reviewerIds").and_then(Value::as_array) else {
        return Ok(vec![owner_id.to_string()]);
    };
    if arr.is_empty() {
        return Ok(vec![owner_id.to_string()]);
    }
    if !can_manage {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let ids: Vec<String> = arr.iter().filter_map(Value::as_str).map(str::to_string).collect();
    if ids.len() != arr.len() {
        return Err(conflict("reviewer_access_missing", "작품 멤버가 아닌 검수자가 포함됐어요."));
    }
    let rows = tx
        .query(SELECT_REVIEWER_ACCESS_SQL, &[&ids, &owner_id, &work_id])
        .await
        .map_err(map_graph_pg_error)?;
    if rows.len() != ids.len() {
        return Err(conflict("reviewer_access_missing", "작품 멤버가 아닌 검수자가 포함됐어요."));
    }
    Ok(ids)
}

pub fn prepare_capture_pg17(pool: &PgRwPool, actor_id: &str, capture: Value) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let work_id = require_id(str_field(&capture, "workId"), MAX_IDENTIFIER_CHARS)?;
    let intent_id = require_id(str_field(&capture, "intentId"), MAX_IDENTIFIER_CHARS)?;
    let work_digest = canonical_sha256_pg(&json!(work_id));
    let artifact_id = format!("review-manuscript-{work_digest}");
    let initial_id = format!("review-initial-{work_digest}");
    let workspace_id = format!("review-workspace-{work_digest}");
    let default_pid = format!("review-project-{work_digest}");
    let digest = str_field(&capture, "sourceContentDigest").to_string();
    let device_id = str_field(&capture, "deviceId").to_string();
    let created_at = str_field(&capture, "createdAt").to_string();

    // 1단계: 사전 검증 및 멱등 재응답
    let (pre_actor, pre_wid, pre_cap) = (actor.clone(), work_id.clone(), capture.clone());
    let prior = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (_, rev, doc, _) =
                lock_work_source_tx(tx, &pre_actor, &pre_wid, pre_cap.get("writeContext")).await?;
            if let Some(p) = prepared_receipt_tx(tx, &pre_actor, &pre_cap).await? {
                let p_pid = str_field(&p, "projectId").to_string();
                let p_scope = p.get("sourceRevisionScope").cloned();
                assert_source_revision_tx(tx, &p, Some(&p_pid), p_scope.as_ref()).await?;
                return Ok(Some(p));
            }
            verify_work_source(rev, &doc, &pre_cap)?;
            assert_source_revision_tx(tx, &pre_cap, None, None).await?;
            Ok(None)
        })
    })?;
    if let Some(intent) = prior {
        return Ok(intent);
    }

    // 2단계: 프로젝트/검수 스냅샷 아티팩트 부트스트랩 (동시 생성 경합 시 재조회)
    let has_wc = capture.get("writeContext").is_some();
    let mut project = match get_project_by_work(pool, &actor, &work_id) {
        Ok(p) => p,
        Err(PgRwError::NotFound(_)) => {
            let key_hash = canonical_sha256_pg(&json!(format!("review-prepare:{intent_id}")));
            let req_hash = canonical_sha256_pg(&capture);
            let res = if has_wc {
                bootstrap_capture_graph_pg17(
                    pool,
                    &actor,
                    capture.clone(),
                    true,
                    default_pid.clone(),
                    workspace_id.clone(),
                    artifact_id.clone(),
                    initial_id.clone(),
                    key_hash,
                    req_hash,
                )
            } else {
                create_project(
                    pool,
                    &actor,
                    CreateProjectInput {
                        project_id: default_pid.clone(),
                        work_id: work_id.clone(),
                        artifact_id: artifact_id.clone(),
                        artifact_kind: "review-snapshot".into(),
                        artifact_title: "Review manuscript".into(),
                        artifact_scope: json!({ "projectId": default_pid }),
                        workspace_id: workspace_id.clone(),
                        initial_revision_id: initial_id.clone(),
                        root_graph_hash: digest.clone(),
                        device_id: device_id.clone(),
                        created_at: created_at.clone(),
                        message: None,
                        blob_refs: Vec::new(),
                        idempotency_key_hash: key_hash,
                        request_hash: req_hash,
                    },
                )
                .map(|_| ())
            };
            match res {
                Ok(()) => get_project_by_work(pool, &actor, &work_id)?,
                Err(cause) => get_project_by_work(pool, &actor, &work_id).map_err(|_| cause)?,
            }
        }
        Err(e) => return Err(e),
    };
    if !project.artifacts.iter().any(|a| a.id == artifact_id) {
        let key_hash = canonical_sha256_pg(&json!(format!("review-artifact:{intent_id}")));
        let req_hash = canonical_sha256_pg(&capture);
        let res = if has_wc {
            bootstrap_capture_graph_pg17(
                pool,
                &actor,
                capture.clone(),
                false,
                project.id.clone(),
                workspace_id,
                artifact_id.clone(),
                initial_id,
                key_hash,
                req_hash,
            )
        } else {
            create_artifact(
                pool,
                &actor,
                CreateArtifactInput {
                    project_id: project.id.clone(),
                    artifact_id: artifact_id.clone(),
                    artifact_kind: "review-snapshot".into(),
                    artifact_title: "Review manuscript".into(),
                    artifact_scope: json!({ "projectId": project.id }),
                    workspace_id,
                    initial_revision_id: initial_id,
                    root_graph_hash: digest,
                    device_id,
                    created_at,
                    message: None,
                    blob_refs: Vec::new(),
                    idempotency_key_hash: key_hash,
                    request_hash: req_hash,
                },
            )
            .map(|_| ())
        };
        project = get_project_by_work(pool, &actor, &work_id)?;
        if !project.artifacts.iter().any(|a| a.id == artifact_id) {
            res?;
        }
    }
    let artifact = project
        .artifacts
        .iter()
        .find(|a| a.id == artifact_id)
        .ok_or_else(|| conflict("preview-target-mismatch", "검수 아티팩트를 찾을 수 없어요."))?;
    if artifact.kind != "review-snapshot" {
        return Err(conflict("preview-target-mismatch", "검수 스냅샷 아티팩트가 아니에요."));
    }
    let project_id = project.id;
    let head_rev_id = artifact.head_revision_id.clone();

    // 3단계: 잠금 하에 영수증 기록
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (owner, rev, doc, can_manage) =
                lock_work_source_tx(tx, &actor, &work_id, capture.get("writeContext")).await?;
            if let Some(p) = prepared_receipt_tx(tx, &actor, &capture).await? {
                let p_pid = str_field(&p, "projectId").to_string();
                let p_scope = p.get("sourceRevisionScope").cloned();
                assert_source_revision_tx(tx, &p, Some(&p_pid), p_scope.as_ref()).await?;
                return Ok(p);
            }
            let sr_scope = assert_source_revision_tx(tx, &capture, Some(&project_id), None).await?;
            let head_row = tx
                .query_opt(SELECT_TARGET_ARTIFACT_LOCK_SQL, &[&artifact_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let head_hash: String = head_row.try_get(4).map_err(decode_err)?;
            let mut intent = capture.clone();
            if let Some(m) = intent.as_object_mut() {
                m.insert("projectId".into(), json!(project_id));
                m.insert("artifactId".into(), json!(artifact_id));
                m.insert("expectedHeadRevisionId".into(), json!(head_rev_id));
                m.insert("expectedHeadRootGraphHash".into(), json!(head_hash));
                if let Some(scope) = sr_scope {
                    m.insert("sourceRevisionScope".into(), scope);
                }
            }
            let _ = verify_reviewers_tx(tx, &owner, &work_id, can_manage, &intent).await?;
            verify_work_source(rev, &doc, &intent)?;
            let _ = lock_target_artifact_tx(tx, &intent, true).await?;
            let pk = prepare_key(&actor, &work_id, &intent_id);
            let req_hash = canonical_sha256_pg(&capture);
            let resp = json!({ "status": "prepared", "intent": intent });
            tx.execute(INSERT_RECEIPT_SQL, &[&artifact_id, &actor, &pk, &req_hash, &head_rev_id, &resp])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(intent)
        })
    })
}

pub fn assert_pending_capture_pg17(pool: &PgRwPool, actor_id: &str, intent: Value) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&intent, "workId"), MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (_, rev, doc, _) =
                lock_work_source_tx(tx, &actor, &wid, intent.get("writeContext")).await?;
            verify_work_source(rev, &doc, &intent)?;
            let pid = str_field(&intent, "projectId").to_string();
            let scope = intent.get("sourceRevisionScope").cloned();
            assert_source_revision_tx(tx, &intent, Some(&pid), scope.as_ref()).await?;
            let _ = lock_target_artifact_tx(tx, &intent, true).await?;
            assert_prepared_tx(tx, &actor, &intent).await?;
            if terminal_receipt_tx(tx, &actor, &intent).await?.is_some() {
                return Err(conflict("preview-intent-terminal", "이미 종료된 캡처 요청이에요."));
            }
            Ok(())
        })
    })
}

pub fn register_capture_page_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    input: RegisterCapturePageInput,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(str_field(&input.intent, "workId"), MAX_IDENTIFIER_CHARS)?;
    let expected_dig = format!("sha256:{}", input.sha256);
    if input.source_object.digest != expected_dig
        || input.derived_object.digest != expected_dig
        || input.source_object.byte_length != input.bytes.len() as i64
        || input.derived_object.byte_length != input.bytes.len() as i64
    {
        return Err(conflict("preview-validation-mismatch", "프리뷰 검증 메타데이터가 일치하지 않아요."));
    }
    let descriptor = json!({
        "version": 1,
        "element": {
            "id": input.asset_id, "type": "image",
            "x": 0, "y": 0, "width": input.width, "height": input.height, "rotation": 0,
        }
    });
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (_, rev, doc, _) =
                lock_work_source_tx(tx, &actor, &wid, input.intent.get("writeContext")).await?;
            verify_work_source(rev, &doc, &input.intent)?;
            let pid = str_field(&input.intent, "projectId").to_string();
            let scope = input.intent.get("sourceRevisionScope").cloned();
            assert_source_revision_tx(tx, &input.intent, Some(&pid), scope.as_ref()).await?;
            let _ = lock_target_artifact_tx(tx, &input.intent, true).await?;
            assert_prepared_tx(tx, &actor, &input.intent).await?;
            if terminal_receipt_tx(tx, &actor, &input.intent).await?.is_some() {
                return Err(conflict("preview-intent-terminal", "이미 종료된 캡처 요청이에요."));
            }
            upsert_capture_source_asset_tx(
                tx,
                &actor,
                &wid,
                &input.asset_id,
                &descriptor,
                &input.bytes,
                &input.sha256,
                i32::try_from(input.width).map_err(|_| conflict("preview-pixel-budget-exceeded", "이미지 폭 초과"))?,
                i32::try_from(input.height).map_err(|_| conflict("preview-pixel-budget-exceeded", "이미지 높이 초과"))?,
            )
            .await?;
            register_storage_object_and_ref_tx(tx, &actor, &wid, &input.asset_id, &input.source_object, false).await?;
            register_storage_object_and_ref_tx(tx, &actor, &wid, &input.asset_id, &input.derived_object, true).await?;
            let verified = lock_owned_derived_storage_tx(
                tx, &wid, &input.asset_id, &input.sha256, Some(&input.derived_object),
            )
            .await?;
            let object_key = canonical_json_str(&spec_to_json(&verified));
            tx.execute(INSERT_BLOB_CLEAN_SQL, &[&input.sha256, &verified.byte_length, &object_key])
                .await
                .map_err(map_graph_pg_error)?;
            if tx
                .query_opt(SELECT_BLOB_CLEAN_EXACT_SQL, &[&input.sha256, &verified.byte_length, &object_key])
                .await
                .map_err(map_graph_pg_error)?
                .is_none()
            {
                return Err(conflict("preview-blob-metadata-conflict", "기존 블롭 메타데이터와 충돌했어요."));
            }
            let aid = str_field(&input.intent, "artifactId").to_string();
            let iid = str_field(&input.intent, "intentId").to_string();
            let head = str_field(&input.intent, "expectedHeadRevisionId").to_string();
            let gkey = page_geometry_key(&actor, &wid, &iid, input.ordinal);
            let raster = json!({
                "ordinal": input.ordinal, "sha256": input.sha256,
                "width": input.width, "height": input.height,
            });
            let resp = json!({ "intentDigest": canonical_sha256_pg(&input.intent), "raster": raster });
            let rhash = canonical_sha256_pg(&resp);
            tx.execute(INSERT_RECEIPT_IGNORE_SQL, &[&aid, &actor, &gkey, &rhash, &head, &resp])
                .await
                .map_err(map_graph_pg_error)?;
            let stored: Value = tx
                .query_opt(SELECT_RECEIPT_SQL, &[&aid, &actor, &gkey])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-idempotency-conflict", "페이지 메타데이터 기록을 확인할 수 없어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            if canonical_sha256_pg(&stored) != rhash {
                return Err(conflict("preview-idempotency-conflict", "같은 페이지 ordinal에 다른 이미지가 등록됐어요."));
            }
            Ok(())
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
    fn enforces_capture_write_sql_hygiene_and_deterministic_keys() {
        for (sql, n) in [
            (SELECT_RECEIPT_SQL, 3),
            (SELECT_REVIEWER_ACCESS_SQL, 3),
            (SELECT_BLOB_CLEAN_EXACT_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (LOCK_WORK_EXISTS_SQL, 1),
            (SELECT_TARGET_ARTIFACT_LOCK_SQL, 1),
            (SELECT_SOURCE_REV_LOCK_SQL, 2),
            (INSERT_RECEIPT_SQL, 6),
            (INSERT_RECEIPT_IGNORE_SQL, 6),
            (INSERT_BLOB_CLEAN_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(INSERT_BLOB_CLEAN_SQL.contains("DO NOTHING"));
        assert!(!INSERT_BLOB_CLEAN_SQL.to_ascii_uppercase().contains("UPDATE "));
        let k1 = capture_intent_key("u1", "w1", "i1");
        let k2 = capture_intent_key("u1", "w1", "i1");
        assert_eq!(k1, k2);
        assert_eq!(k1.len(), 64);
        assert!(artifact_id_for_work("w1").starts_with("review-manuscript-"));
        assert_eq!(capture_page_asset_id(&k1, 2), format!("review-preview-{k1}-2"));
    }
}
