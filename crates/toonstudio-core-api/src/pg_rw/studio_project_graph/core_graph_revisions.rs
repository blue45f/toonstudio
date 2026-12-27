#![forbid(unsafe_code)]
//! `0064` 핵심 프로젝트 그래프 리비전 쓰기 PG17 저장소 (`commit_revision_checked`,
//! `create_conflict_copy`, `restore_revision`).
//!
//! - 정규 5단계 잠금 순서(`lock_work_graph_tx`: `"user"` -> `creator_work` -> `collaborator` ->
//!   `studio_project_graph` -> `studio_artifact`)를 그대로 따른다.
//! - 충돌 사본은 `headRevisionId`와 `updatedAt`을 변경하지 않는다.

use serde_json::json;

use super::access_and_core::{
    check_receipt_tx, lock_work_graph_tx, verify_blobs_ready_tx, StudioMutationResult,
    MAX_OPERATION_JSON_BYTES, MAX_REVISION_PARENTS, MAX_SCOPE_BYTES,
    RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL,
};
use super::core_graph_routes::{
    check_compat_report_tx, revision_conflict_err, scope_contains, validate_blob_refs_local,
    verify_preview_storage_tx, CommitRevisionCheckedInput, CreateConflictCopyInput,
    RestoreRevisionInput, REVISION_KINDS,
};
use super::core_mutations::validate_command_type;
use super::{
    assert_generic_artifact_id, conflict, decode_err, json_byte_len, map_graph_pg_error,
    require_bounded_text, require_id, require_optional_id, require_sha256_hex,
    require_timestamptz_text, require_user_401, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const CONFLICT_COPY_SUFFIX: &str = ":conflict-copy";
const CONFLICT_COPY_MSG_PREFIX: &str = "[충돌 사본] ";

const SELECT_APPROVED_PARENT_BASE_SQL: &str = r#"SELECT parent."parentRevisionId"::text FROM studio_revision_parent parent JOIN studio_revision rev ON rev.id = parent."revisionId" WHERE rev.id = $1::text AND rev."artifactId" = $2::text AND rev.kind = 'review-snapshot' ORDER BY parent.ordinal ASC LIMIT 1"#;
const SELECT_REVISION_EXISTS_SQL: &str = r#"SELECT id::text, kind::text, "rootGraphHash"::text, "compatibilityReportId"::text, "provenanceManifestId"::text FROM studio_revision WHERE id = $1::text AND "artifactId" = $2::text LIMIT 1"#;
const SELECT_NEXT_OP_SEQ_SQL: &str = r#"SELECT (COALESCE(MAX(sequence), 0) + 1)::bigint FROM studio_operation WHERE "artifactId" = $1::text"#;
const INSERT_REVISION_SQL: &str = r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt", message, "compatibilityReportId", "provenanceManifestId") VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, $6::bigint, $7::text, $8::text, $9::text::timestamptz, $10::text, $11::text, $12::text)"#;
const INSERT_REV_PARENT_SQL: &str = r#"INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal) VALUES ($1::text, $2::text, $3::integer)"#;
const INSERT_REV_BLOB_SQL: &str = r#"INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal) VALUES ($1::text, $2::text, $3::text, $4::integer)"#;
const COPY_REV_BLOBS_SQL: &str = r#"INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal) SELECT $1::text, "blobHash", role, ordinal FROM studio_revision_blob WHERE "revisionId" = $2::text"#;
const INSERT_OP_SQL: &str = r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "commandType", scope, "payloadHash", operation, "issuedAt") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::jsonb, $12::text::timestamptz)"#;
const UPDATE_ARTIFACT_HEAD_APPROVED_SQL: &str = r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "approvedRevisionId" = $3::text, "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1::text"#;
const UPDATE_ARTIFACT_HEAD_ONLY_SQL: &str = r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1::text"#;
const TOUCH_PROJECT_SQL: &str = r#"UPDATE studio_project_graph SET "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1::text"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;

fn conflict_copy_command_id(raw: &str) -> String {
    let suffixed = format!("{raw}{CONFLICT_COPY_SUFFIX}");
    if suffixed.chars().count() <= MAX_IDENTIFIER_CHARS {
        return suffixed;
    }
    let keep = MAX_IDENTIFIER_CHARS - CONFLICT_COPY_SUFFIX.chars().count();
    let prefix: String = raw.chars().take(keep).collect();
    format!("{prefix}{CONFLICT_COPY_SUFFIX}")
}

fn conflict_copy_message(message: Option<&str>, conflicted_head: &str) -> String {
    format!("{CONFLICT_COPY_MSG_PREFIX}{}", message.unwrap_or(conflicted_head))
        .chars()
        .take(500)
        .collect()
}

pub fn commit_revision_checked(
    pool: &PgRwPool,
    actor_id: &str,
    input: CommitRevisionCheckedInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let exp_head = require_id(&input.expected_head_revision_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    if !REVISION_KINDS.contains(&input.revision_kind.as_str())
        || input.parent_ids.len() > MAX_REVISION_PARENTS
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut parents = Vec::with_capacity(input.parent_ids.len());
    for p in &input.parent_ids {
        let pid = require_id(p, MAX_IDENTIFIER_CHARS)?;
        if pid == rev_id || parents.contains(&pid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        parents.push(pid);
    }
    if let Some((first, last)) = input.operation_range {
        if first < 1 || last < first {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    validate_blob_refs_local(&input.blob_refs)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let issued_at = require_timestamptz_text(&input.issued_at)?;
    let message = match input.message.as_deref() {
        Some(m) => Some(require_bounded_text(m, 1, 500)?),
        None => None,
    };
    let compat_id = require_optional_id(input.compatibility_report_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let prov_id = require_optional_id(input.provenance_manifest_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let command_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let command_type = validate_command_type(&input.command_type)?;
    let payload_hash = require_sha256_hex(&input.payload_hash)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    if !input.command_scope.is_object()
        || json_byte_len(&input.command_scope) > MAX_SCOPE_BYTES
        || !input.operation_record.is_object()
        || json_byte_len(&input.operation_record) > MAX_OPERATION_JSON_BYTES
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }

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
            if artifact.head_revision_id != exp_head {
                return Err(revision_conflict_err(tx, &aid, &artifact.head_revision_id).await);
            }
            if !scope_contains(&artifact.scope, &input.command_scope) {
                return Err(conflict(
                    "scope_outside_artifact",
                    "명령 범위가 아티팩트 범위를 벗어났어요.",
                ));
            }
            if input.revision_kind != "approved" && !parents.iter().any(|p| p == &exp_head) {
                return Err(conflict(
                    "head_parent_missing",
                    "새 리비전은 현재 헤드 리비전을 부모로 포함해야 해요.",
                ));
            }
            if input.revision_kind == "approved" {
                let first_parent = parents.first().map(String::as_str).unwrap_or("");
                let base_rev = tx
                    .query_opt(SELECT_APPROVED_PARENT_BASE_SQL, &[&first_parent, &aid])
                    .await
                    .map_err(map_graph_pg_error)?
                    .and_then(|r| r.try_get::<_, Option<String>>(0).ok().flatten());
                if base_rev.as_deref() != Some(exp_head.as_str()) {
                    return Err(conflict(
                        "approval_snapshot_stale",
                        "승인 리비전은 현재 헤드의 검수 스냅샷에서 파생돼야 해요.",
                    ));
                }
            }
            verify_preview_storage_tx(tx, &work_id, &input.blob_refs).await?;
            verify_blobs_ready_tx(tx, &input.blob_refs).await?;
            if let Some(ref cid) = compat_id {
                check_compat_report_tx(tx, cid, &artifact.project_id, &aid).await?;
            }
            let seq: i64 = tx
                .query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "순번을 계산하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            let (op_first, op_last) = input.operation_range.unwrap_or((seq, seq));
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &aid, &input.revision_kind, &root_hash, &op_first, &op_last,
                    &actor, &device_id, &created_at, &message, &compat_id, &prov_id,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for (idx, pid) in parents.iter().enumerate() {
                let ord = i32::try_from(idx).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
                tx.execute(INSERT_REV_PARENT_SQL, &[&rev_id, pid, &ord])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            for b in &input.blob_refs {
                tx.execute(INSERT_REV_BLOB_SQL, &[&rev_id, &b.sha256, &b.role, &b.ordinal])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                INSERT_OP_SQL,
                &[
                    &aid, &seq, &command_id, &exp_head, &rev_id, &actor, &device_id,
                    &command_type, &input.command_scope, &payload_hash, &input.operation_record,
                    &issued_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            let advances = input.revision_kind != "review-snapshot" && input.revision_kind != "release";
            let next_head = if advances { &rev_id } else { &exp_head };
            let next_approved = if input.revision_kind == "approved" {
                Some(rev_id.clone())
            } else {
                artifact.approved_revision_id.clone()
            };
            tx.execute(UPDATE_ARTIFACT_HEAD_APPROVED_SQL, &[&aid, next_head, &next_approved])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(TOUCH_PROJECT_SQL, &[&artifact.project_id])
                .await
                .map_err(map_graph_pg_error)?;
            let response = json!({
                "artifactId": aid,
                "revisionId": rev_id,
                "headRevisionId": next_head,
                "approvedRevisionId": next_approved,
                "sequence": seq,
                "replayed": false,
            });
            tx.execute(INSERT_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &rev_id, &response])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(StudioMutationResult { response, result_revision_id: rev_id, replayed: false })
        })
    })
}

pub fn create_conflict_copy(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateConflictCopyInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let conflicted_head = require_id(&input.conflicted_head_revision_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    if !REVISION_KINDS.contains(&input.revision_kind.as_str())
        || input.parent_ids.len() > MAX_REVISION_PARENTS
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut parents = Vec::with_capacity(input.parent_ids.len());
    for p in &input.parent_ids {
        let pid = require_id(p, MAX_IDENTIFIER_CHARS)?;
        if pid == rev_id || parents.contains(&pid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        parents.push(pid);
    }
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    validate_blob_refs_local(&input.blob_refs)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let issued_at = require_timestamptz_text(&input.issued_at)?;
    let compat_id = require_optional_id(input.compatibility_report_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let prov_id = require_optional_id(input.provenance_manifest_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let raw_cmd_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let cmd_id = conflict_copy_command_id(&raw_cmd_id);
    let command_type = validate_command_type(&input.command_type)?;
    let payload_hash = require_sha256_hex(&input.payload_hash)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let copy_msg = conflict_copy_message(input.message.as_deref(), &conflicted_head);
    if !input.command_scope.is_object()
        || json_byte_len(&input.command_scope) > MAX_SCOPE_BYTES
        || !input.operation_record.is_object()
        || json_byte_len(&input.operation_record) > MAX_OPERATION_JSON_BYTES
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }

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
            if tx
                .query_opt(SELECT_REVISION_EXISTS_SQL, &[&conflicted_head, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .is_none()
            {
                return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
            }
            if !scope_contains(&artifact.scope, &input.command_scope) {
                return Err(conflict(
                    "scope_outside_artifact",
                    "명령 범위가 아티팩트 범위를 벗어났어요.",
                ));
            }
            verify_preview_storage_tx(tx, &work_id, &input.blob_refs).await?;
            verify_blobs_ready_tx(tx, &input.blob_refs).await?;
            if let Some(ref cid) = compat_id {
                check_compat_report_tx(tx, cid, &artifact.project_id, &aid).await?;
            }
            let seq: i64 = tx
                .query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "순번을 계산하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &aid, &input.revision_kind, &root_hash, &seq, &seq,
                    &actor, &device_id, &created_at, &copy_msg, &compat_id, &prov_id,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for (idx, pid) in parents.iter().enumerate() {
                let ord = i32::try_from(idx).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
                tx.execute(INSERT_REV_PARENT_SQL, &[&rev_id, pid, &ord])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            for b in &input.blob_refs {
                tx.execute(INSERT_REV_BLOB_SQL, &[&rev_id, &b.sha256, &b.role, &b.ordinal])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            let base_rev = parents.first().map(String::as_str).unwrap_or(&conflicted_head);
            tx.execute(
                INSERT_OP_SQL,
                &[
                    &aid, &seq, &cmd_id, &base_rev, &rev_id, &actor, &device_id,
                    &command_type, &input.command_scope, &payload_hash, &input.operation_record,
                    &issued_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            // 충돌 사본은 headRevisionId 및 updatedAt을 변경하지 않는다.
            let response = json!({
                "artifactId": aid,
                "revisionId": rev_id,
                "headRevisionId": artifact.head_revision_id,
                "conflictCopyId": rev_id,
                "replayed": false,
            });
            tx.execute(INSERT_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &rev_id, &response])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(StudioMutationResult { response, result_revision_id: rev_id, replayed: false })
        })
    })
}

pub fn restore_revision(
    pool: &PgRwPool,
    actor_id: &str,
    input: RestoreRevisionInput,
) -> Result<StudioMutationResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let target_id = require_id(&input.target_revision_id, MAX_IDENTIFIER_CHARS)?;
    let exp_head = require_id(&input.expected_head_revision_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let cmd_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let device_id = require_id(&input.device_id, MAX_IDENTIFIER_CHARS)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let message = match input.message.as_deref() {
        Some(m) => require_bounded_text(m, 1, 500)?,
        None => format!("Restore {target_id}"),
    };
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
            if artifact.head_revision_id != exp_head {
                return Err(revision_conflict_err(tx, &aid, &artifact.head_revision_id).await);
            }
            if target_id == exp_head {
                return Err(conflict(
                    "restore_target_is_head",
                    "현재 헤드 리비전은 다시 복원할 수 없어요.",
                ));
            }
            let target = tx
                .query_opt(SELECT_REVISION_EXISTS_SQL, &[&target_id, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let t_kind: String = target.try_get(1).map_err(decode_err)?;
            if t_kind == "release" {
                return Err(conflict(
                    "release_restore_requires_source_revision",
                    "배포 리비전은 불변 기록이므로 원본 리비전을 복원해 주세요.",
                ));
            }
            let t_hash: String = target.try_get(2).map_err(decode_err)?;
            let t_compat: Option<String> = target.try_get(3).map_err(decode_err)?;
            let t_prov: Option<String> = target.try_get(4).map_err(decode_err)?;
            let seq: i64 = tx
                .query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "순번을 계산하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &rev_id, &aid, &"checkpoint", &t_hash, &seq, &seq,
                    &actor, &device_id, &created_at, &message, &t_compat, &t_prov,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(INSERT_REV_PARENT_SQL, &[&rev_id, &target_id, &0_i32])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(COPY_REV_BLOBS_SQL, &[&rev_id, &target_id])
                .await
                .map_err(map_graph_pg_error)?;
            let op_record = json!({
                "commandId": cmd_id,
                "type": "revision.restore",
                "idempotencyKeyHash": key_hash,
                "deterministicSeed": 0,
                "payload": { "targetRevisionId": target_id },
                "patches": [],
                "inversePatches": [],
                "invalidations": ["document", "viewport", "thumbnail", "export"],
            });
            tx.execute(
                INSERT_OP_SQL,
                &[
                    &aid, &seq, &cmd_id, &exp_head, &rev_id, &actor, &device_id,
                    &"revision.restore", &artifact.scope, &payload_hash, &op_record, &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(UPDATE_ARTIFACT_HEAD_ONLY_SQL, &[&aid, &rev_id])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(TOUCH_PROJECT_SQL, &[&artifact.project_id])
                .await
                .map_err(map_graph_pg_error)?;
            let response = json!({
                "artifactId": aid,
                "revisionId": rev_id,
                "headRevisionId": rev_id,
                "approvedRevisionId": artifact.approved_revision_id,
                "sequence": seq,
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
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_core_graph_revisions_sql_hygiene_and_utf8_suffix() {
        for (sql, n) in [
            (SELECT_APPROVED_PARENT_BASE_SQL, 2),
            (SELECT_REVISION_EXISTS_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (SELECT_NEXT_OP_SEQ_SQL, 1),
            (INSERT_REVISION_SQL, 12),
            (INSERT_REV_PARENT_SQL, 3),
            (INSERT_REV_BLOB_SQL, 4),
            (COPY_REV_BLOBS_SQL, 2),
            (INSERT_OP_SQL, 12),
            (UPDATE_ARTIFACT_HEAD_APPROVED_SQL, 3),
            (UPDATE_ARTIFACT_HEAD_ONLY_SQL, 2),
            (TOUCH_PROJECT_SQL, 1),
            (INSERT_RECEIPT_SQL, 6),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(conflict_copy_command_id(&"a".repeat(200)).ends_with(CONFLICT_COPY_SUFFIX));
        assert_eq!(conflict_copy_command_id(&"a".repeat(200)).chars().count(), MAX_IDENTIFIER_CHARS);
        let hangul_long = "가".repeat(170);
        let suffixed = conflict_copy_command_id(&hangul_long);
        assert!(suffixed.ends_with(CONFLICT_COPY_SUFFIX));
        assert_eq!(suffixed.chars().count(), MAX_IDENTIFIER_CHARS);
    }
}
