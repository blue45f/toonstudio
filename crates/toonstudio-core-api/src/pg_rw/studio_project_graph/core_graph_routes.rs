#![forbid(unsafe_code)]
//! `0064` 핵심 프로젝트 그래프 미연결 라우트용 PG17 저장소 (`get_project_by_work`,
//! `register_blob_for_project`, `get_revision_conflict` 및 `core_graph_revisions` 재수출).
//!
//! - 정규 5단계 잠금 순서(`lock_work_graph_tx`: `"user"` -> `creator_work` -> `collaborator` ->
//!   `studio_project_graph` -> `studio_artifact`)를 그대로 따른다.
//! - `"objectKey"`/`"encryptionMetadata"`는 공개 응답이나 오류에 절대 투영하지 않는다.

use serde_json::{json, Value};

use super::access_and_core::{
    check_artifact_access_ro, get_project, lock_work_graph_tx, StudioBlobRef, StudioProjectRecord,
    MAX_BLOB_REFS_PER_REVISION, RESOLVE_WORK_ID_BY_PROJECT_RO_SQL,
};
pub use super::core_graph_revisions::{
    commit_revision_checked, create_conflict_copy, restore_revision,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_bounded_text, require_id, require_sha256_hex,
    require_user_401, FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub(super) const REVISION_KINDS: [&str; 6] = [
    "autosave", "checkpoint", "submission", "review-snapshot", "approved", "release",
];
const BLOB_ROLES: [&str; 9] = [
    "graph", "tile", "vector", "source", "thumbnail", "preview", "export", "license", "provenance",
];
const UNKNOWN_AUTHOR_NAME: &str = "창작자";

const SELECT_PROJECT_ID_BY_WORK_RO_SQL: &str = r#"SELECT p.id::text FROM studio_project_graph p JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE p."workId" = $1::text LIMIT 1"#;

// 내부 중복·충돌 비교 전용(HTTP 응답·오류에 objectKey 절대 미노출).
const SELECT_BLOB_FOR_REGISTER_SQL: &str = r#"SELECT hash::text, size::bigint, "mediaType"::text, "objectKey"::text, "malwareStatus"::text, "formatStatus"::text FROM studio_blob WHERE hash = $1::text LIMIT 1"#;
const INSERT_BLOB_PENDING_SQL: &str = r#"INSERT INTO studio_blob (hash, size, "mediaType", "objectKey", "encryptionMetadata") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::jsonb) RETURNING hash::text, "malwareStatus"::text, "formatStatus"::text"#;

const CHECK_PREVIEW_OWNERSHIP_TX_SQL: &str = r#"SELECT obj.digest::text FROM creator_work_asset_storage_reference own JOIN creator_asset_storage_object obj ON obj.purpose = own.purpose AND obj.digest = own."objectDigest" WHERE own."workId" = $1::text AND own.purpose = 'derived' AND own."objectDigest" = ('sha256:' || $2::text) AND own.state = 'active' AND obj.state = 'active' LIMIT 1 FOR SHARE OF own, obj"#;

const SELECT_COMPAT_CHECK_SQL: &str = r#"SELECT "projectId"::text, "artifactId"::text, "requiresApproval", "approvedBy"::text FROM studio_compatibility_report WHERE id = $1::text LIMIT 1"#;
const SELECT_HEAD_CONFLICT_CURRENT_SQL: &str = r#"SELECT r.id::text, r.kind::text, r."createdBy"::text, u.name::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r.message::text FROM studio_revision r LEFT JOIN "user" u ON u.id = r."createdBy" WHERE r.id = $1::text AND r."artifactId" = $2::text LIMIT 1"#;
const SELECT_CONFLICT_ENTRY_RO_SQL: &str = r#"SELECT r.id::text, r.kind::text, r."createdBy"::text, u.name::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r.message::text, r."rootGraphHash"::text, r."operationLast"::bigint FROM studio_revision r LEFT JOIN "user" u ON u.id = r."createdBy" WHERE r.id = $1::text AND r."artifactId" = $2::text LIMIT 1"#;
const SELECT_CONFLICT_CHANGES_RO_SQL: &str = r#"SELECT o.sequence::bigint, o."commandType"::text, o."actorUserId"::text, u.name::text, to_char((o."issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_operation o LEFT JOIN "user" u ON u.id = o."actorUserId" WHERE o."artifactId" = $1::text AND o.sequence > $2::bigint AND o.sequence <= $3::bigint ORDER BY o.sequence ASC LIMIT 500"#;

pub struct RegisterProjectBlobInput {
    pub project_id: String,
    pub hash: String,
    pub size: i64,
    pub media_type: String,
    pub object_key: String,
    pub encryption_metadata: Option<Value>,
}

pub struct RegisterProjectBlobResult {
    pub hash: String,
    pub malware_status: String,
    pub format_status: String,
    pub existing: bool,
}

pub struct CommitRevisionCheckedInput {
    pub artifact_id: String,
    pub expected_head_revision_id: String,
    pub revision_id: String,
    pub revision_kind: String,
    pub parent_ids: Vec<String>,
    pub root_graph_hash: String,
    pub operation_range: Option<(i64, i64)>,
    pub blob_refs: Vec<StudioBlobRef>,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub compatibility_report_id: Option<String>,
    pub provenance_manifest_id: Option<String>,
    pub command_id: String,
    pub command_type: String,
    pub command_scope: Value,
    pub payload_hash: String,
    pub issued_at: String,
    pub operation_record: Value,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

pub struct CreateConflictCopyInput {
    pub artifact_id: String,
    pub conflicted_head_revision_id: String,
    pub revision_id: String,
    pub revision_kind: String,
    pub parent_ids: Vec<String>,
    pub root_graph_hash: String,
    pub blob_refs: Vec<StudioBlobRef>,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub compatibility_report_id: Option<String>,
    pub provenance_manifest_id: Option<String>,
    pub command_id: String,
    pub command_type: String,
    pub command_scope: Value,
    pub payload_hash: String,
    pub issued_at: String,
    pub operation_record: Value,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

pub struct RestoreRevisionInput {
    pub artifact_id: String,
    pub target_revision_id: String,
    pub expected_head_revision_id: String,
    pub revision_id: String,
    pub command_id: String,
    pub device_id: String,
    pub created_at: String,
    pub message: Option<String>,
    pub payload_hash: String,
    pub idempotency_key_hash: String,
    pub request_hash: String,
}

fn display_name(raw: Option<String>) -> String {
    raw.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| UNKNOWN_AUTHOR_NAME.to_string())
}

pub(crate) fn scope_contains(parent: &Value, child: &Value) -> bool {
    let (Some(p_proj), Some(c_proj)) = (
        parent.get("projectId").and_then(Value::as_str),
        child.get("projectId").and_then(Value::as_str),
    ) else {
        return false;
    };
    if p_proj != c_proj {
        return false;
    }
    let (Some(p_kind), Some(p_id)) = (
        parent.get("kind").and_then(Value::as_str),
        parent.get("id").and_then(Value::as_str),
    ) else {
        return false;
    };
    if child.get("kind").and_then(Value::as_str) == Some(p_kind)
        && child.get("id").and_then(Value::as_str) == Some(p_id)
    {
        return true;
    }
    child
        .get("ancestors")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            arr.iter().any(|anc| {
                anc.get("kind").and_then(Value::as_str) == Some(p_kind)
                    && anc.get("id").and_then(Value::as_str) == Some(p_id)
            })
        })
}

pub(super) fn validate_blob_refs_local(blob_refs: &[StudioBlobRef]) -> Result<(), PgRwError> {
    if blob_refs.len() > MAX_BLOB_REFS_PER_REVISION {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    for b in blob_refs {
        require_sha256_hex(&b.sha256)?;
        if !BLOB_ROLES.contains(&b.role.as_str()) || b.ordinal < 0 {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    Ok(())
}

pub(super) async fn verify_preview_storage_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    work_id: &str,
    blob_refs: &[StudioBlobRef],
) -> Result<(), PgRwError> {
    let mut hashes: Vec<String> = blob_refs
        .iter()
        .filter(|b| b.role == "preview")
        .map(|b| b.sha256.clone())
        .collect();
    hashes.sort();
    hashes.dedup();
    for hash in &hashes {
        let found = tx
            .query_opt(CHECK_PREVIEW_OWNERSHIP_TX_SQL, &[&work_id, hash])
            .await
            .map_err(map_graph_pg_error)?;
        if found.is_none() {
            return Err(conflict(
                "studio_blob_not_ready",
                "검수 미리보기 저장소 소유권을 확인할 수 없어요.",
            ));
        }
    }
    Ok(())
}

pub(super) async fn check_compat_report_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    compat_id: &str,
    project_id: &str,
    artifact_id: &str,
) -> Result<(), PgRwError> {
    let row = tx
        .query_opt(SELECT_COMPAT_CHECK_SQL, &[&compat_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let r_proj: String = row.try_get(0).map_err(decode_err)?;
    let r_art: Option<String> = row.try_get(1).map_err(decode_err)?;
    let req_app: bool = row.try_get(2).map_err(decode_err)?;
    let approved_by: Option<String> = row.try_get(3).map_err(decode_err)?;
    if r_proj != project_id || r_art.as_deref().is_some_and(|a| a != artifact_id) {
        return Err(conflict(
            "compatibility_report_scope_mismatch",
            "호환성 리포트가 대상 아티팩트에 속하지 않아요.",
        ));
    }
    if req_app && approved_by.is_none() {
        return Err(PgRwError::Conflict {
            code: Some("studio_compatibility_approval_required".to_string()),
            message: "호환성 리포트 승인이 먼저 필요해요.".to_string(),
            details: Some(json!({ "reportId": compat_id })),
        });
    }
    Ok(())
}

pub(super) async fn revision_conflict_err(
    tx: &deadpool_postgres::Transaction<'_>,
    artifact_id: &str,
    head_rev_id: &str,
) -> PgRwError {
    let current = match tx
        .query_opt(SELECT_HEAD_CONFLICT_CURRENT_SQL, &[&head_rev_id, &artifact_id])
        .await
    {
        Ok(Some(r)) => Some(json!({
            "revisionId": r.try_get::<_, String>(0).unwrap_or_default(),
            "kind": r.try_get::<_, String>(1).unwrap_or_default(),
            "createdBy": r.try_get::<_, Option<String>>(2).unwrap_or(None),
            "createdByName": display_name(r.try_get::<_, Option<String>>(3).unwrap_or(None)),
            "createdAt": r.try_get::<_, String>(4).unwrap_or_default(),
            "message": r.try_get::<_, Option<String>>(5).unwrap_or(None),
        })),
        _ => None,
    };
    let mut details = serde_json::Map::new();
    details.insert("currentRevisionId".into(), json!(head_rev_id));
    if let Some(c) = current {
        details.insert("current".into(), c);
    }
    PgRwError::Conflict {
        code: Some("studio_revision_conflict".to_string()),
        message: "다른 편집이 먼저 저장됐어요. 최신 버전을 확인해 주세요.".to_string(),
        details: Some(Value::Object(details)),
    }
}

pub fn get_project_by_work(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<StudioProjectRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let project_id = pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_PROJECT_ID_BY_WORK_RO_SQL, &[&wid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            row.try_get::<_, String>(0).map_err(decode_err)
        })
    })?;
    get_project(pool, &actor, &project_id)
}

pub fn register_blob_for_project(
    pool: &PgRwPool,
    actor_id: &str,
    input: RegisterProjectBlobInput,
) -> Result<RegisterProjectBlobResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let project_id = require_id(&input.project_id, MAX_IDENTIFIER_CHARS)?;
    let hash = require_sha256_hex(&input.hash)?;
    if input.size < 0 {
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
            if let Some(existing) = tx
                .query_opt(SELECT_BLOB_FOR_REGISTER_SQL, &[&hash])
                .await
                .map_err(map_graph_pg_error)?
            {
                let e_size: i64 = existing.try_get(1).map_err(decode_err)?;
                let e_mime: String = existing.try_get(2).map_err(decode_err)?;
                let e_key: String = existing.try_get(3).map_err(decode_err)?;
                if e_size != input.size || e_mime != media_type || e_key != object_key {
                    return Err(PgRwError::Conflict {
                        code: Some("studio_blob_metadata_conflict".to_string()),
                        message: "이미 등록된 파일 메타데이터와 일치하지 않아요.".to_string(),
                        details: Some(json!({ "hash": hash })),
                    });
                }
                return Ok(RegisterProjectBlobResult {
                    hash: existing.try_get(0).map_err(decode_err)?,
                    malware_status: existing.try_get(4).map_err(decode_err)?,
                    format_status: existing.try_get(5).map_err(decode_err)?,
                    existing: true,
                });
            }
            let inserted = tx
                .query_opt(
                    INSERT_BLOB_PENDING_SQL,
                    &[&hash, &input.size, &media_type, &object_key, &input.encryption_metadata],
                )
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_blob_metadata_conflict", "파일 등록에 실패했어요."))?;
            Ok(RegisterProjectBlobResult {
                hash: inserted.try_get(0).map_err(decode_err)?,
                malware_status: inserted.try_get(1).map_err(decode_err)?,
                format_status: inserted.try_get(2).map_err(decode_err)?,
                existing: false,
            })
        })
    })
}

pub fn get_revision_conflict(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    base_revision_id: &str,
    current_revision_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    let base_id = require_id(base_revision_id, MAX_IDENTIFIER_CHARS)?;
    let cur_id = require_id(current_revision_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let (artifact, _, _) = check_artifact_access_ro(&client, &actor, &aid).await?;
            let base_row = client
                .query_opt(SELECT_CONFLICT_ENTRY_RO_SQL, &[&base_id, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let cur_row = client
                .query_opt(SELECT_CONFLICT_ENTRY_RO_SQL, &[&cur_id, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let base_op_last: Option<i64> = base_row.try_get(7).map_err(decode_err)?;
            let cur_op_last: Option<i64> = cur_row.try_get(7).map_err(decode_err)?;
            let mut changes = Vec::new();
            if let (Some(b_seq), Some(c_seq)) = (base_op_last, cur_op_last) {
                let rows = client
                    .query(SELECT_CONFLICT_CHANGES_RO_SQL, &[&aid, &b_seq, &c_seq])
                    .await
                    .map_err(map_graph_pg_error)?;
                for r in &rows {
                    changes.push(json!({
                        "sequence": r.try_get::<_, i64>(0).map_err(decode_err)?,
                        "commandType": r.try_get::<_, String>(1).map_err(decode_err)?,
                        "actorUserId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                        "actorName": display_name(r.try_get::<_, Option<String>>(3).map_err(decode_err)?),
                        "issuedAt": r.try_get::<_, String>(4).map_err(decode_err)?,
                    }));
                }
            }
            let entry = |r: &tokio_postgres::Row| -> Result<Value, PgRwError> {
                Ok(json!({
                    "revisionId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "kind": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "createdBy": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "createdByName": display_name(r.try_get::<_, Option<String>>(3).map_err(decode_err)?),
                    "createdAt": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "message": r.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "rootGraphHash": r.try_get::<_, String>(6).map_err(decode_err)?,
                }))
            };
            Ok(json!({
                "artifactId": aid,
                "headRevisionId": artifact.head_revision_id,
                "base": entry(&base_row)?,
                "current": entry(&cur_row)?,
                "changesSinceBase": changes,
            }))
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
    fn enforces_core_graph_routes_sql_hygiene_and_scope_contains() {
        for (sql, n) in [
            (SELECT_PROJECT_ID_BY_WORK_RO_SQL, 1),
            (SELECT_BLOB_FOR_REGISTER_SQL, 1),
            (SELECT_COMPAT_CHECK_SQL, 1),
            (SELECT_HEAD_CONFLICT_CURRENT_SQL, 2),
            (SELECT_CONFLICT_ENTRY_RO_SQL, 2),
            (SELECT_CONFLICT_CHANGES_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (CHECK_PREVIEW_OWNERSHIP_TX_SQL, 2),
            (INSERT_BLOB_PENDING_SQL, 5),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let parent = json!({ "projectId": "p1", "kind": "project", "id": "p1", "ancestors": [] });
        let child = json!({ "projectId": "p1", "kind": "page", "id": "pg1", "ancestors": [{ "kind": "project", "id": "p1" }] });
        let other = json!({ "projectId": "p2", "kind": "project", "id": "p1", "ancestors": [] });
        assert!(scope_contains(&parent, &parent));
        assert!(scope_contains(&parent, &child));
        assert!(!scope_contains(&parent, &other));
    }
}
