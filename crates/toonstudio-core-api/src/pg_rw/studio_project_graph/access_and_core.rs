#![forbid(unsafe_code)]
//! `0064` 핵심 프로젝트 그래프 접근·잠금·비잠금 조회 (`creator_work`, `creator_work_collaborator`,
//! `studio_project_graph`, `studio_artifact`, `studio_revision*`, `studio_blob`,
//! `studio_operation`, `studio_mutation_receipt`).
//!
//! - **정본 잠금 순서 (`lock_work_graph_tx`):**
//!   1. `"user"` `FOR SHARE`
//!   2. `creator_work` `FOR UPDATE`
//!   3. `creator_work_collaborator` `ORDER BY "userId"` `FOR SHARE`
//!   4. `studio_project_graph` `FOR UPDATE`
//!   5. `studio_artifact` `ORDER BY id` `FOR UPDATE`
//! - `with_query_client` 읽기 경로는 전면 비잠금(`SELECT` only)이다.
//! - `studio_blob."objectKey"`, `"encryptionMetadata"`는 공개 SELECT/RETURNING에서 제외한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

pub use super::core_mutations::{
    commit_revision, create_artifact, create_project, register_blob, validate_command_type,
    CommitRevisionInput, CreateArtifactInput, CreateProjectInput, RegisterBlobInput,
    StudioMutationResult,
};
use super::{
    assert_generic_artifact_id, conflict, decode_err, map_graph_pg_error, require_id,
    require_sha256_hex, require_user_401, resolve_collaboration_access, CollaborationAccess,
    FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG, STUDIO_WORK_SESSION_ARTIFACT_PREFIX,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const MAX_REVISION_PARENTS: usize = 16;
pub const MAX_BLOB_REFS_PER_REVISION: usize = 256;
pub const MAX_OPERATIONS_LIST_LIMIT: i64 = 200;
pub const MAX_SCOPE_BYTES: usize = 65_536;
pub const MAX_OPERATION_JSON_BYTES: usize = 262_144;

// 5단계 정규 잠금 순서 SQL (순서 변경 금지).
pub const LOCK_USER_FOR_SHARE_SQL: &str =
    r#"SELECT id::text, status::text, name::text, "sessionVersion"::integer FROM "user" WHERE id = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
pub const LOCK_WORK_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text, "userId"::text, ("deletedAt" IS NOT NULL) FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
pub const LOCK_COLLABORATORS_FOR_SHARE_SQL: &str =
    r#"SELECT "userId"::text, role::text, status::text, "invitationId"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_work_collaborator WHERE "workId" = $1::text ORDER BY "userId" ASC FOR SHARE"#;
pub const LOCK_PROJECT_GRAPH_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text, "workId"::text, "schemaVersion"::integer, "authorityVersion"::text, "ownerUserId"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_project_graph WHERE "workId" = $1::text FOR UPDATE"#;
pub const LOCK_ARTIFACTS_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text, "projectId"::text, kind::text, title::text, scope, "headRevisionId"::text, "approvedRevisionId"::text, "ownerWorkspaceId"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_artifact WHERE "projectId" = $1::text ORDER BY id ASC FOR UPDATE"#;

pub const GRAPH_LOCK_SEQUENCE_SQL: [&str; 5] = [
    LOCK_USER_FOR_SHARE_SQL,
    LOCK_WORK_FOR_UPDATE_SQL,
    LOCK_COLLABORATORS_FOR_SHARE_SQL,
    LOCK_PROJECT_GRAPH_FOR_UPDATE_SQL,
    LOCK_ARTIFACTS_FOR_UPDATE_SQL,
];

// 비잠금 읽기 SQL (`with_query_client` 전용).
pub(crate) const RESOLVE_WORK_ID_BY_PROJECT_RO_SQL: &str =
    r#"SELECT p."workId"::text FROM studio_project_graph p JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE p.id = $1::text LIMIT 1"#;
pub(crate) const RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL: &str =
    r#"SELECT p."workId"::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE a.id = $1::text LIMIT 1"#;
const SELECT_PROJECT_ACCESS_RO_SQL: &str =
    r#"SELECT p.id::text, p."workId"::text, p."schemaVersion"::integer, p."authorityVersion"::text, p."ownerUserId"::text, to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), w."userId"::text, m.role::text, m.status::text, u.status::text FROM studio_project_graph p JOIN creator_work w ON w.id = p."workId" JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE p.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const SELECT_ARTIFACT_ACCESS_RO_SQL: &str =
    r#"SELECT a.id::text, a."projectId"::text, a.kind::text, a.title::text, a.scope, a."headRevisionId"::text, a."approvedRevisionId"::text, a."ownerWorkspaceId"::text, to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), p."workId"::text, w."userId"::text, m.role::text, m.status::text, u.status::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE a.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const SELECT_PROJECT_ARTIFACTS_RO_SQL: &str =
    r#"SELECT id::text, "projectId"::text, kind::text, title::text, scope, "headRevisionId"::text, "approvedRevisionId"::text, "ownerWorkspaceId"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_artifact WHERE "projectId" = $1::text ORDER BY "updatedAt" DESC, id ASC"#;
const SELECT_REVISION_RO_SQL: &str =
    r#"SELECT r.id::text, r."artifactId"::text, r.kind::text, COALESCE((SELECT jsonb_agg(rp."parentRevisionId" ORDER BY rp.ordinal) FROM studio_revision_parent rp WHERE rp."revisionId" = r.id), '[]'::jsonb), r."rootGraphHash"::text, r."operationFirst"::bigint, r."operationLast"::bigint, r."createdBy"::text, r."deviceId"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r.message::text, r."compatibilityReportId"::text, r."provenanceManifestId"::text, COALESCE((SELECT jsonb_agg(jsonb_build_object('sha256', rb."blobHash", 'role', rb.role, 'ordinal', rb.ordinal) ORDER BY rb.role, rb.ordinal) FROM studio_revision_blob rb WHERE rb."revisionId" = r.id), '[]'::jsonb) FROM studio_revision r WHERE r.id = $1::text AND r."artifactId" = $2::text LIMIT 1"#;
const LIST_REVISIONS_RO_SQL: &str =
    r#"SELECT r.id::text, r."artifactId"::text, r.kind::text, COALESCE((SELECT jsonb_agg(rp."parentRevisionId" ORDER BY rp.ordinal) FROM studio_revision_parent rp WHERE rp."revisionId" = r.id), '[]'::jsonb), r."rootGraphHash"::text, r."operationFirst"::bigint, r."operationLast"::bigint, r."createdBy"::text, r."deviceId"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r.message::text, r."compatibilityReportId"::text, r."provenanceManifestId"::text, COALESCE((SELECT jsonb_agg(jsonb_build_object('sha256', rb."blobHash", 'role', rb.role, 'ordinal', rb.ordinal) ORDER BY rb.role, rb.ordinal) FROM studio_revision_blob rb WHERE rb."revisionId" = r.id), '[]'::jsonb) FROM studio_revision r WHERE r."artifactId" = $1::text ORDER BY r."createdAt" DESC, r.id ASC LIMIT $2::bigint"#;
pub(crate) const SELECT_BLOBS_STATUS_RO_SQL: &str =
    r#"SELECT hash::text, size::bigint, "mediaType"::text, "malwareStatus"::text, "formatStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_blob WHERE hash = ANY($1::text[]) ORDER BY hash ASC"#;
const LIST_OPERATIONS_RO_SQL: &str =
    r#"SELECT "artifactId"::text, sequence::bigint, "commandId"::text, "baseRevisionId"::text, "resultRevisionId"::text, "actorUserId"::text, "deviceId"::text, "commandType"::text, scope, "payloadHash"::text, operation, to_char(("issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_operation WHERE "artifactId" = $1::text AND sequence > $2::bigint ORDER BY sequence ASC LIMIT $3::bigint"#;
const SELECT_RECEIPT_SQL: &str =
    r#"SELECT "requestHash"::text, "resultRevisionId"::text, response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioBlobRef {
    pub sha256: String,
    pub role: String,
    pub ordinal: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioBlobSummary {
    pub hash: String,
    pub size: i64,
    pub media_type: String,
    pub malware_status: String,
    pub format_status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioArtifactRecord {
    pub id: String,
    pub project_id: String,
    pub kind: String,
    pub title: String,
    pub scope: Value,
    pub head_revision_id: String,
    pub approved_revision_id: Option<String>,
    pub owner_workspace_id: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectRecord {
    pub id: String,
    pub work_id: String,
    pub schema_version: i32,
    pub authority_version: String,
    pub owner_user_id: String,
    pub created_at: String,
    pub updated_at: String,
    pub access: CollaborationAccess,
    pub artifacts: Vec<StudioArtifactRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioRevisionRecord {
    pub id: String,
    pub artifact_id: String,
    pub kind: String,
    pub parent_ids: Value,
    pub root_graph_hash: String,
    pub operation_first: Option<i64>,
    pub operation_last: Option<i64>,
    pub created_by: Option<String>,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub compatibility_report_id: Option<String>,
    pub provenance_manifest_id: Option<String>,
    pub blob_refs: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioOperationRecord {
    pub artifact_id: String,
    pub sequence: i64,
    pub command_id: String,
    pub base_revision_id: String,
    pub result_revision_id: String,
    pub actor_user_id: Option<String>,
    pub device_id: String,
    pub command_type: String,
    pub scope: Value,
    pub payload_hash: String,
    pub operation: Value,
    pub issued_at: String,
    pub created_at: String,
}

pub struct LockedWorkGraph {
    pub work_id: String,
    pub owner_user_id: String,
    pub actor_name: Option<String>,
    pub actor_session_version: i32,
    pub access: CollaborationAccess,
    pub project_id: Option<String>,
    pub artifacts: Vec<StudioArtifactRecord>,
}

fn artifact_from_row(row: &Row, offset: usize) -> Result<StudioArtifactRecord, PgRwError> {
    Ok(StudioArtifactRecord {
        id: row.try_get(offset).map_err(decode_err)?,
        project_id: row.try_get(offset + 1).map_err(decode_err)?,
        kind: row.try_get(offset + 2).map_err(decode_err)?,
        title: row.try_get(offset + 3).map_err(decode_err)?,
        scope: row.try_get(offset + 4).map_err(decode_err)?,
        head_revision_id: row.try_get(offset + 5).map_err(decode_err)?,
        approved_revision_id: row.try_get(offset + 6).map_err(decode_err)?,
        owner_workspace_id: row.try_get(offset + 7).map_err(decode_err)?,
        created_at: row.try_get(offset + 8).map_err(decode_err)?,
        updated_at: row.try_get(offset + 9).map_err(decode_err)?,
    })
}

fn revision_from_row(row: &Row) -> Result<StudioRevisionRecord, PgRwError> {
    Ok(StudioRevisionRecord {
        id: row.try_get(0).map_err(decode_err)?,
        artifact_id: row.try_get(1).map_err(decode_err)?,
        kind: row.try_get(2).map_err(decode_err)?,
        parent_ids: row.try_get(3).map_err(decode_err)?,
        root_graph_hash: row.try_get(4).map_err(decode_err)?,
        operation_first: row.try_get(5).map_err(decode_err)?,
        operation_last: row.try_get(6).map_err(decode_err)?,
        created_by: row.try_get(7).map_err(decode_err)?,
        device_id: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
        message: row.try_get(10).map_err(decode_err)?,
        compatibility_report_id: row.try_get(11).map_err(decode_err)?,
        provenance_manifest_id: row.try_get(12).map_err(decode_err)?,
        blob_refs: row.try_get(13).map_err(decode_err)?,
    })
}

pub(crate) fn blob_summary_from_row(row: &Row) -> Result<StudioBlobSummary, PgRwError> {
    Ok(StudioBlobSummary {
        hash: row.try_get(0).map_err(decode_err)?,
        size: row.try_get(1).map_err(decode_err)?,
        media_type: row.try_get(2).map_err(decode_err)?,
        malware_status: row.try_get(3).map_err(decode_err)?,
        format_status: row.try_get(4).map_err(decode_err)?,
        created_at: row.try_get(5).map_err(decode_err)?,
    })
}

/// 정규 5단계 잠금 순서로 작품과 프로젝트 그래프 전체를 잠근다.
pub async fn lock_work_graph_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<LockedWorkGraph, PgRwError> {
    let user_row = tx
        .query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Unauthorized("활성 계정을 찾을 수 없어요.".to_string()))?;
    let user_status: String = user_row.try_get(1).map_err(decode_err)?;
    let actor_name: Option<String> = user_row.try_get(2).map_err(decode_err)?;
    let actor_session_version: i32 = user_row.try_get(3).map_err(decode_err)?;
    if user_status != "active" {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }

    let work_row = tx
        .query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner_user_id: String = work_row.try_get(1).map_err(decode_err)?;
    let is_deleted: bool = work_row.try_get(2).map_err(decode_err)?;
    if is_deleted {
        return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
    }

    let collab_rows = tx
        .query(LOCK_COLLABORATORS_FOR_SHARE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let (mut actor_role, mut actor_status) = (None::<String>, None::<String>);
    for row in &collab_rows {
        let uid: String = row.try_get(0).map_err(decode_err)?;
        if uid == actor_id {
            actor_role = Some(row.try_get(1).map_err(decode_err)?);
            actor_status = Some(row.try_get(2).map_err(decode_err)?);
        }
    }
    let access = resolve_collaboration_access(
        actor_id,
        &owner_user_id,
        actor_role.as_deref(),
        actor_status.as_deref(),
    );

    let project_row = tx
        .query_opt(LOCK_PROJECT_GRAPH_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let (project_id, artifacts) = match project_row {
        Some(row) => {
            let pid: String = row.try_get(0).map_err(decode_err)?;
            let art_rows = tx
                .query(LOCK_ARTIFACTS_FOR_UPDATE_SQL, &[&pid])
                .await
                .map_err(map_graph_pg_error)?;
            let mut list = Vec::with_capacity(art_rows.len());
            for art_row in &art_rows {
                list.push(artifact_from_row(art_row, 0)?);
            }
            (Some(pid), list)
        }
        None => (None, Vec::new()),
    };

    Ok(LockedWorkGraph {
        work_id: work_id.to_string(),
        owner_user_id,
        actor_name,
        actor_session_version,
        access,
        project_id,
        artifacts,
    })
}

pub(crate) async fn check_receipt_tx(
    tx: &Transaction<'_>,
    artifact_id: &str,
    actor_id: &str,
    idempotency_key_hash: &str,
    request_hash: &str,
) -> Result<Option<StudioMutationResult>, PgRwError> {
    let Some(row) = tx
        .query_opt(SELECT_RECEIPT_SQL, &[&artifact_id, &actor_id, &idempotency_key_hash])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let stored_hash: String = row.try_get(0).map_err(decode_err)?;
    if stored_hash != request_hash {
        return Err(conflict(
            "studio_idempotency_conflict",
            "같은 요청 ID가 다른 내용으로 이미 처리됐어요.",
        ));
    }
    Ok(Some(StudioMutationResult {
        result_revision_id: row.try_get(1).map_err(decode_err)?,
        response: row.try_get(2).map_err(decode_err)?,
        replayed: true,
    }))
}

pub(crate) async fn verify_blobs_ready_tx(
    tx: &Transaction<'_>,
    blob_refs: &[StudioBlobRef],
) -> Result<(), PgRwError> {
    if blob_refs.is_empty() {
        return Ok(());
    }
    let mut hashes: Vec<String> = blob_refs.iter().map(|b| b.sha256.clone()).collect();
    hashes.sort();
    hashes.dedup();
    let rows = tx
        .query(SELECT_BLOBS_STATUS_RO_SQL, &[&hashes])
        .await
        .map_err(map_graph_pg_error)?;
    let mut ready_map = std::collections::BTreeMap::new();
    for row in &rows {
        let summary = blob_summary_from_row(row)?;
        ready_map.insert(summary.hash, (summary.malware_status, summary.format_status));
    }
    for blob in blob_refs {
        let Some((malware, format)) = ready_map.get(&blob.sha256) else {
            return Err(conflict("studio_blob_not_ready", "준비되지 않은 파일이 포함돼 있어요."));
        };
        let format_ok = format == "valid" || (format == "unsupported" && blob.role == "source");
        if malware != "clean" || !format_ok {
            return Err(conflict("studio_blob_not_ready", "검사를 통과하지 않은 파일이 포함돼 있어요."));
        }
    }
    Ok(())
}

pub(crate) async fn check_artifact_access_ro(
    client: &PgRwClient<'_>,
    actor_id: &str,
    artifact_id: &str,
) -> Result<(StudioArtifactRecord, String, CollaborationAccess), PgRwError> {
    let row = client
        .query_opt(SELECT_ARTIFACT_ACCESS_RO_SQL, &[&artifact_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let artifact = artifact_from_row(&row, 0)?;
    let work_id: String = row.try_get(10).map_err(decode_err)?;
    let owner_id: String = row.try_get(11).map_err(decode_err)?;
    let role: Option<String> = row.try_get(12).map_err(decode_err)?;
    let status: Option<String> = row.try_get(13).map_err(decode_err)?;
    let user_status: String = row.try_get(14).map_err(decode_err)?;
    let access = resolve_collaboration_access(actor_id, &owner_id, role.as_deref(), status.as_deref());
    if user_status != "active" || !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok((artifact, work_id, access))
}

pub fn get_project(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
) -> Result<StudioProjectRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pid = require_id(project_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_PROJECT_ACCESS_RO_SQL, &[&pid, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner_id: String = row.try_get(7).map_err(decode_err)?;
            let role: Option<String> = row.try_get(8).map_err(decode_err)?;
            let status: Option<String> = row.try_get(9).map_err(decode_err)?;
            let user_status: String = row.try_get(10).map_err(decode_err)?;
            let access = resolve_collaboration_access(&actor, &owner_id, role.as_deref(), status.as_deref());
            if user_status != "active" || !access.view {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let art_rows = client
                .query(SELECT_PROJECT_ARTIFACTS_RO_SQL, &[&pid])
                .await
                .map_err(map_graph_pg_error)?;
            let mut artifacts = Vec::with_capacity(art_rows.len());
            for art_row in &art_rows {
                let art = artifact_from_row(art_row, 0)?;
                if !art.id.starts_with(STUDIO_WORK_SESSION_ARTIFACT_PREFIX) {
                    artifacts.push(art);
                }
            }
            Ok(StudioProjectRecord {
                id: row.try_get(0).map_err(decode_err)?,
                work_id: row.try_get(1).map_err(decode_err)?,
                schema_version: row.try_get(2).map_err(decode_err)?,
                authority_version: row.try_get(3).map_err(decode_err)?,
                owner_user_id: row.try_get(4).map_err(decode_err)?,
                created_at: row.try_get(5).map_err(decode_err)?,
                updated_at: row.try_get(6).map_err(decode_err)?,
                access,
                artifacts,
            })
        })
    })
}

pub fn get_revision(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    revision_id: &str,
) -> Result<StudioRevisionRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(revision_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let row = client
                .query_opt(SELECT_REVISION_RO_SQL, &[&rid, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            revision_from_row(&row)
        })
    })
}

pub fn list_revisions(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    limit: i64,
) -> Result<Vec<StudioRevisionRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let capped = limit.clamp(1, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client
                .query(LIST_REVISIONS_RO_SQL, &[&aid, &capped])
                .await
                .map_err(map_graph_pg_error)?;
            rows.iter().map(revision_from_row).collect()
        })
    })
}

pub fn get_blobs_status(
    pool: &PgRwPool,
    hashes: Vec<String>,
) -> Result<Vec<StudioBlobSummary>, PgRwError> {
    if hashes.is_empty() {
        return Ok(Vec::new());
    }
    let mut clean_hashes = Vec::with_capacity(hashes.len());
    for h in &hashes {
        clean_hashes.push(require_sha256_hex(h)?);
    }
    clean_hashes.sort();
    clean_hashes.dedup();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_BLOBS_STATUS_RO_SQL, &[&clean_hashes])
                .await
                .map_err(map_graph_pg_error)?;
            rows.iter().map(blob_summary_from_row).collect()
        })
    })
}

pub fn list_operations(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    after_sequence: i64,
    limit: i64,
) -> Result<Vec<StudioOperationRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let since = after_sequence.max(0);
    let capped = limit.clamp(1, MAX_OPERATIONS_LIST_LIMIT);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client
                .query(LIST_OPERATIONS_RO_SQL, &[&aid, &since, &capped])
                .await
                .map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(StudioOperationRecord {
                    artifact_id: row.try_get(0).map_err(decode_err)?,
                    sequence: row.try_get(1).map_err(decode_err)?,
                    command_id: row.try_get(2).map_err(decode_err)?,
                    base_revision_id: row.try_get(3).map_err(decode_err)?,
                    result_revision_id: row.try_get(4).map_err(decode_err)?,
                    actor_user_id: row.try_get(5).map_err(decode_err)?,
                    device_id: row.try_get(6).map_err(decode_err)?,
                    command_type: row.try_get(7).map_err(decode_err)?,
                    scope: row.try_get(8).map_err(decode_err)?,
                    payload_hash: row.try_get(9).map_err(decode_err)?,
                    operation: row.try_get(10).map_err(decode_err)?,
                    issued_at: row.try_get(11).map_err(decode_err)?,
                    created_at: row.try_get(12).map_err(decode_err)?,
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
        assert_no_secret_projection, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_five_step_lock_order_no_ddl_and_lock_free_reads() {
        assert!(GRAPH_LOCK_SEQUENCE_SQL[0].contains(r#"FROM "user""#) && GRAPH_LOCK_SEQUENCE_SQL[0].contains("FOR SHARE"));
        assert!(GRAPH_LOCK_SEQUENCE_SQL[1].contains("FROM creator_work") && GRAPH_LOCK_SEQUENCE_SQL[1].contains("FOR UPDATE"));
        assert!(GRAPH_LOCK_SEQUENCE_SQL[2].contains("FROM creator_work_collaborator") && GRAPH_LOCK_SEQUENCE_SQL[2].contains(r#"ORDER BY "userId" ASC FOR SHARE"#));
        assert!(GRAPH_LOCK_SEQUENCE_SQL[3].contains("FROM studio_project_graph") && GRAPH_LOCK_SEQUENCE_SQL[3].contains("FOR UPDATE"));
        assert!(GRAPH_LOCK_SEQUENCE_SQL[4].contains("FROM studio_artifact") && GRAPH_LOCK_SEQUENCE_SQL[4].contains("ORDER BY id ASC FOR UPDATE"));

        for (sql, params) in [
            (RESOLVE_WORK_ID_BY_PROJECT_RO_SQL, 1),
            (RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL, 1),
            (SELECT_PROJECT_ACCESS_RO_SQL, 2),
            (SELECT_ARTIFACT_ACCESS_RO_SQL, 2),
            (SELECT_PROJECT_ARTIFACTS_RO_SQL, 1),
            (SELECT_REVISION_RO_SQL, 2),
            (LIST_REVISIONS_RO_SQL, 2),
            (SELECT_BLOBS_STATUS_RO_SQL, 1),
            (LIST_OPERATIONS_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, params);
        }
        for (sql, params) in [
            (LOCK_USER_FOR_SHARE_SQL, 1),
            (LOCK_WORK_FOR_UPDATE_SQL, 1),
            (LOCK_COLLABORATORS_FOR_SHARE_SQL, 1),
            (LOCK_PROJECT_GRAPH_FOR_UPDATE_SQL, 1),
            (LOCK_ARTIFACTS_FOR_UPDATE_SQL, 1),
            (SELECT_RECEIPT_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, params);
        }
        assert_no_secret_projection(SELECT_BLOBS_STATUS_RO_SQL, &["objectKey", "encryptionMetadata"]);
    }
}
