#![forbid(unsafe_code)]
//! `0064` 핵심 프로젝트 그래프 쓰기 연산 (`create_project`, `create_artifact`, `register_blob`,
//! `commit_revision`). `access_and_core` 모듈이 공개 API로 재수출한다.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::access_and_core::{
    blob_summary_from_row, check_receipt_tx, lock_work_graph_tx, verify_blobs_ready_tx,
    StudioBlobRef, StudioBlobSummary, MAX_BLOB_REFS_PER_REVISION, MAX_OPERATION_JSON_BYTES,
    MAX_REVISION_PARENTS, MAX_SCOPE_BYTES, RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL,
    RESOLVE_WORK_ID_BY_PROJECT_RO_SQL, SELECT_BLOBS_STATUS_RO_SQL,
};
use super::{
    assert_generic_artifact_id, conflict, decode_err, json_byte_len, map_graph_pg_error,
    require_bounded_text, require_id, require_optional_id, require_sha256_hex,
    require_timestamptz_text, require_user_401, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const ARTIFACT_KINDS: [&str; 10] = [
    "story", "storyboard", "canvas-2d", "scene-3d", "asset",
    "audio", "localization", "review-snapshot", "deliverable", "release",
];
const REVISION_KINDS: [&str; 6] = [
    "autosave", "checkpoint", "submission", "review-snapshot", "approved", "release",
];
const BLOB_ROLES: [&str; 9] = [
    "graph", "tile", "vector", "source", "thumbnail", "preview", "export", "license", "provenance",
];
const MALWARE_STATUSES: [&str; 4] = ["pending", "clean", "blocked", "failed"];
const FORMAT_STATUSES: [&str; 4] = ["pending", "valid", "invalid", "unsupported"];

const INSERT_PROJECT_GRAPH_SQL: &str =
    r#"INSERT INTO studio_project_graph (id, "workId", "schemaVersion", "authorityVersion", "ownerUserId") VALUES ($1::text, $2::text, 3, 'project-graph-v3', $3::text)"#;
const INSERT_ARTIFACT_SQL: &str =
    r#"INSERT INTO studio_artifact (id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::text, $7::text, $8::text::timestamptz, $8::text::timestamptz)"#;
const UPDATE_ARTIFACT_HEAD_SQL: &str =
    r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "updatedAt" = GREATEST("updatedAt", $3::text::timestamptz) WHERE id = $1::text"#;
const INSERT_REVISION_SQL: &str =
    r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt", message, "compatibilityReportId", "provenanceManifestId") VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, $6::bigint, $7::text, $8::text, $9::text::timestamptz, $10::text, $11::text, $12::text)"#;
const INSERT_REVISION_PARENT_SQL: &str =
    r#"INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal) VALUES ($1::text, $2::text, $3::integer)"#;
const INSERT_BLOB_SQL: &str =
    r#"INSERT INTO studio_blob (hash, size, "mediaType", "objectKey", "encryptionMetadata", "malwareStatus", "formatStatus") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::jsonb, $6::text, $7::text) ON CONFLICT (hash) DO NOTHING RETURNING hash::text, size::bigint, "mediaType"::text, "malwareStatus"::text, "formatStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_REVISION_BLOB_SQL: &str =
    r#"INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal) VALUES ($1::text, $2::text, $3::text, $4::integer)"#;
const SELECT_NEXT_OPERATION_SEQ_SQL: &str =
    r#"SELECT (COALESCE(MAX(sequence), 0) + 1)::bigint FROM studio_operation WHERE "artifactId" = $1::text"#;
const INSERT_OPERATION_SQL: &str =
    r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "commandType", scope, "payloadHash", operation, "issuedAt") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::jsonb, $12::text::timestamptz)"#;
const INSERT_RECEIPT_SQL: &str =
    r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;
const TOUCH_PROJECT_GRAPH_SQL: &str =
    r#"UPDATE studio_project_graph SET "updatedAt" = GREATEST("updatedAt", now()) WHERE id = $1::text"#;

pub struct CreateProjectInput {
    pub project_id: String,
    pub work_id: String,
    pub artifact_id: String,
    pub artifact_kind: String,
    pub artifact_title: String,
    pub artifact_scope: Value,
    pub workspace_id: String,
    pub initial_revision_id: String,
    pub root_graph_hash: String,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub blob_refs: Vec<StudioBlobRef>,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

pub struct CreateArtifactInput {
    pub project_id: String,
    pub artifact_id: String,
    pub artifact_kind: String,
    pub artifact_title: String,
    pub artifact_scope: Value,
    pub workspace_id: String,
    pub initial_revision_id: String,
    pub root_graph_hash: String,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub blob_refs: Vec<StudioBlobRef>,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

pub struct RegisterBlobInput {
    pub hash: String,
    pub size: i64,
    pub media_type: String,
    pub object_key: String,
    pub encryption_metadata: Option<Value>,
    pub malware_status: String,
    pub format_status: String,
}

pub struct CommitRevisionInput {
    pub artifact_id: String,
    pub expected_head_revision_id: String,
    pub revision_id: String,
    pub revision_kind: String,
    pub parent_revision_ids: Vec<String>,
    pub root_graph_hash: String,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub compatibility_report_id: Option<String>,
    pub provenance_manifest_id: Option<String>,
    pub blob_refs: Vec<StudioBlobRef>,
    pub command_id: String,
    pub command_type: String,
    pub scope: Value,
    pub payload_hash: String,
    pub operation: Value,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioMutationResult {
    pub response: Value,
    pub result_revision_id: String,
    pub replayed: bool,
}

pub fn validate_command_type(raw: &str) -> Result<String, PgRwError> {
    let valid = !raw.is_empty()
        && raw.len() <= 160
        && raw.contains('.')
        && raw.split('.').all(|seg| {
            !seg.is_empty()
                && (seg.as_bytes()[0].is_ascii_lowercase() || seg.as_bytes()[0].is_ascii_digit())
                && seg
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    if !valid {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(raw.to_string())
}

fn validate_scope_for_project(scope: &Value, project_id: &str) -> Result<(), PgRwError> {
    if scope.get("projectId").and_then(Value::as_str) != Some(project_id)
        || !scope.is_object()
        || json_byte_len(scope) > MAX_SCOPE_BYTES
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(())
}

fn validate_blob_refs(blob_refs: &[StudioBlobRef]) -> Result<(), PgRwError> {
    if blob_refs.len() > MAX_BLOB_REFS_PER_REVISION {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    for blob in blob_refs {
        require_sha256_hex(&blob.sha256)?;
        if !BLOB_ROLES.contains(&blob.role.as_str()) || blob.ordinal < 0 {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    Ok(())
}

pub fn create_project(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateProjectInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let project_id = require_id(&input.project_id, MAX_IDENTIFIER_CHARS)?;
    let work_id = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let artifact_id = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&artifact_id)?;
    if !ARTIFACT_KINDS.contains(&input.artifact_kind.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let title = require_bounded_text(&input.artifact_title, 1, 240)?;
    validate_scope_for_project(&input.artifact_scope, &project_id)?;
    let workspace_id = require_id(&input.workspace_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.initial_revision_id, MAX_IDENTIFIER_CHARS)?;
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let message = match input.message.as_deref() {
        Some(m) => Some(require_bounded_text(m, 1, 500)?),
        None => None,
    };
    validate_blob_refs(&input.blob_refs)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replay) = check_receipt_tx(tx, &artifact_id, &actor, &key_hash, &req_hash).await? {
                return Ok(replay);
            }
            if locked.project_id.is_some() {
                return Err(conflict("work_already_linked", "이미 프로젝트 그래프가 연결된 작품이에요."));
            }
            verify_blobs_ready_tx(tx, &input.blob_refs).await?;
            tx.execute(INSERT_PROJECT_GRAPH_SQL, &[&project_id, &work_id, &locked.owner_user_id])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(
                INSERT_ARTIFACT_SQL,
                &[
                    &artifact_id, &project_id, &input.artifact_kind, &title,
                    &input.artifact_scope, &rev_id, &workspace_id, &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            let none_seq: Option<i64> = None;
            let none_ref: Option<String> = None;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &artifact_id, &"checkpoint", &root_hash, &none_seq, &none_seq,
                    &actor, &device_id, &created_at, &message, &none_ref, &none_ref,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for blob in &input.blob_refs {
                tx.execute(INSERT_REVISION_BLOB_SQL, &[&rev_id, &blob.sha256, &blob.role, &blob.ordinal])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            let response = json!({
                "projectId": project_id,
                "artifactId": artifact_id,
                "revisionId": rev_id,
                "replayed": false,
            });
            tx.execute(INSERT_RECEIPT_SQL, &[&artifact_id, &actor, &key_hash, &req_hash, &rev_id, &response])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(StudioMutationResult { response, result_revision_id: rev_id, replayed: false })
        })
    })
}

pub fn create_artifact(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateArtifactInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let project_id = require_id(&input.project_id, MAX_IDENTIFIER_CHARS)?;
    let artifact_id = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&artifact_id)?;
    if !ARTIFACT_KINDS.contains(&input.artifact_kind.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let title = require_bounded_text(&input.artifact_title, 1, 240)?;
    validate_scope_for_project(&input.artifact_scope, &project_id)?;
    let workspace_id = require_id(&input.workspace_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.initial_revision_id, MAX_IDENTIFIER_CHARS)?;
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let message = match input.message.as_deref() {
        Some(m) => Some(require_bounded_text(m, 1, 500)?),
        None => None,
    };
    validate_blob_refs(&input.blob_refs)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx
                .query_opt(RESOLVE_WORK_ID_BY_PROJECT_RO_SQL, &[&project_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if locked.project_id.as_deref() != Some(project_id.as_str()) {
                return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
            }
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replay) = check_receipt_tx(tx, &artifact_id, &actor, &key_hash, &req_hash).await? {
                return Ok(replay);
            }
            verify_blobs_ready_tx(tx, &input.blob_refs).await?;
            tx.execute(
                INSERT_ARTIFACT_SQL,
                &[
                    &artifact_id, &project_id, &input.artifact_kind, &title,
                    &input.artifact_scope, &rev_id, &workspace_id, &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            let none_seq: Option<i64> = None;
            let none_ref: Option<String> = None;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &artifact_id, &"checkpoint", &root_hash, &none_seq, &none_seq,
                    &actor, &device_id, &created_at, &message, &none_ref, &none_ref,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for blob in &input.blob_refs {
                tx.execute(INSERT_REVISION_BLOB_SQL, &[&rev_id, &blob.sha256, &blob.role, &blob.ordinal])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            let response = json!({
                "projectId": project_id,
                "artifactId": artifact_id,
                "revisionId": rev_id,
                "replayed": false,
            });
            tx.execute(INSERT_RECEIPT_SQL, &[&artifact_id, &actor, &key_hash, &req_hash, &rev_id, &response])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(StudioMutationResult { response, result_revision_id: rev_id, replayed: false })
        })
    })
}

pub fn register_blob(pool: &PgRwPool, input: RegisterBlobInput) -> Result<StudioBlobSummary, PgRwError> {
    let hash = require_sha256_hex(&input.hash)?;
    if input.size < 0
        || !MALWARE_STATUSES.contains(&input.malware_status.as_str())
        || !FORMAT_STATUSES.contains(&input.format_status.as_str())
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let media_type = require_bounded_text(&input.media_type, 1, 160)?;
    let object_key = require_bounded_text(&input.object_key, 1, 2048)?;
    if let Some(ref meta) = input.encryption_metadata {
        if !meta.is_object() {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let inserted = tx
                .query_opt(
                    INSERT_BLOB_SQL,
                    &[
                        &hash, &input.size, &media_type, &object_key,
                        &input.encryption_metadata, &input.malware_status, &input.format_status,
                    ],
                )
                .await
                .map_err(map_graph_pg_error)?;
            if let Some(row) = inserted {
                return blob_summary_from_row(&row);
            }
            let single = [hash];
            let existing = tx
                .query_opt(SELECT_BLOBS_STATUS_RO_SQL, &[&single.as_slice()])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_blob_conflict", "파일 메타데이터가 충돌했어요."))?;
            blob_summary_from_row(&existing)
        })
    })
}

pub fn commit_revision(
    pool: &PgRwPool,
    actor_id: &str,
    input: CommitRevisionInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let expected_head = require_id(&input.expected_head_revision_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    if !REVISION_KINDS.contains(&input.revision_kind.as_str())
        || input.parent_revision_ids.is_empty()
        || input.parent_revision_ids.len() > MAX_REVISION_PARENTS
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut parents = Vec::with_capacity(input.parent_revision_ids.len());
    for parent in &input.parent_revision_ids {
        let pid = require_id(parent, MAX_IDENTIFIER_CHARS)?;
        if pid == rev_id {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        parents.push(pid);
    }
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let message = match input.message.as_deref() {
        Some(m) => Some(require_bounded_text(m, 1, 500)?),
        None => None,
    };
    let compat_id = require_optional_id(input.compatibility_report_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let prov_id = require_optional_id(input.provenance_manifest_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    validate_blob_refs(&input.blob_refs)?;
    let command_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let command_type = validate_command_type(&input.command_type)?;
    if !input.scope.is_object()
        || json_byte_len(&input.scope) > MAX_SCOPE_BYTES
        || !input.operation.is_object()
        || json_byte_len(&input.operation) > MAX_OPERATION_JSON_BYTES
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let payload_hash = require_sha256_hex(&input.payload_hash)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx
                .query_opt(RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            let artifact = locked
                .artifacts
                .iter()
                .find(|a| a.id == aid)
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replay) = check_receipt_tx(tx, &aid, &actor, &key_hash, &req_hash).await? {
                return Ok(replay);
            }
            if artifact.head_revision_id != expected_head {
                return Err(conflict(
                    "studio_revision_conflict",
                    "다른 편집이 먼저 저장됐어요. 최신 버전을 확인해 주세요.",
                ));
            }
            verify_blobs_ready_tx(tx, &input.blob_refs).await?;
            let sequence: i64 = tx
                .query_opt(SELECT_NEXT_OPERATION_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "연산 순번을 계산하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &aid, &input.revision_kind, &root_hash, &sequence, &sequence,
                    &actor, &device_id, &created_at, &message, &compat_id, &prov_id,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for (idx, parent_id) in parents.iter().enumerate() {
                let ord = i32::try_from(idx).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
                tx.execute(INSERT_REVISION_PARENT_SQL, &[&rev_id, parent_id, &ord])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            for blob in &input.blob_refs {
                tx.execute(INSERT_REVISION_BLOB_SQL, &[&rev_id, &blob.sha256, &blob.role, &blob.ordinal])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                INSERT_OPERATION_SQL,
                &[
                    &aid, &sequence, &command_id, &expected_head, &rev_id, &actor, &device_id,
                    &command_type, &input.scope, &payload_hash, &input.operation, &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(UPDATE_ARTIFACT_HEAD_SQL, &[&aid, &rev_id, &created_at])
                .await
                .map_err(map_graph_pg_error)?;
            if let Some(ref pid) = locked.project_id {
                tx.execute(TOUCH_PROJECT_GRAPH_SQL, &[pid]).await.map_err(map_graph_pg_error)?;
            }
            let response = json!({
                "artifactId": aid,
                "revisionId": rev_id,
                "headRevisionId": rev_id,
                "approvedRevisionId": artifact.approved_revision_id,
                "sequence": sequence,
                "replayed": false,
            });
            tx.execute(INSERT_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &rev_id, &response])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(StudioMutationResult { response, result_revision_id: rev_id, replayed: false })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_naive_utc_join_safe, assert_no_runtime_ddl, assert_no_secret_projection,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_mutation_sql_hygiene_and_command_format() {
        for (sql, params) in [
            (INSERT_PROJECT_GRAPH_SQL, 3),
            (INSERT_ARTIFACT_SQL, 8),
            (UPDATE_ARTIFACT_HEAD_SQL, 3),
            (INSERT_REVISION_SQL, 12),
            (INSERT_REVISION_PARENT_SQL, 3),
            (INSERT_BLOB_SQL, 7),
            (INSERT_REVISION_BLOB_SQL, 4),
            (SELECT_NEXT_OPERATION_SEQ_SQL, 1),
            (INSERT_OPERATION_SQL, 12),
            (INSERT_RECEIPT_SQL, 6),
            (TOUCH_PROJECT_GRAPH_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, params);
        }
        assert_no_secret_projection(INSERT_BLOB_SQL, &["objectKey", "encryptionMetadata"]);
        assert!(validate_command_type("canvas.stroke.add").is_ok());
        assert!(validate_command_type("Canvas.Bad").is_err());
        assert!(validate_command_type("single").is_err());
    }
}
