#![forbid(unsafe_code)]
//! `creator_work` 휴지통 및 `creator_work_asset_storage_reference`/`creator_asset_storage_object`
//! PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `studio-team-trash` + `deleteGeneratedObjectsForWork` 패리티).
//! `FOR SHARE`/`FOR UPDATE` 쿼리는 `READ ONLY` 트랜잭션에서 `25006`으로 실패하므로 `with_rw_tx`를 사용한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const TRASH_RETENTION_DAYS: i64 = 30;
pub const MS_PER_DAY: i64 = 86_400_000;
pub const TRASH_RETENTION_MS: i64 = TRASH_RETENTION_DAYS * MS_PER_DAY;
pub const WORK_ID_MAX_LENGTH: usize = 160;
pub const REF_ID_MAX_LENGTH: usize = 160;
pub const GENERATED_REFS_PAGE_LIMIT: i64 = 100;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const ADMIN_REQUIRED_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
const WORK_NOT_FOUND_MSG: &str = "작품을 찾을 수 없습니다.";
const WORK_FORBIDDEN_MSG: &str = "본인의 작품만 휴지통으로 관리할 수 있어요.";
const ALREADY_TRASHED_MSG: &str = "이미 휴지통에 있는 작품이에요.";
const NOT_TRASHED_RESTORE_MSG: &str = "휴지통에 없는 작품은 복원할 수 없어요.";
const NOT_TRASHED_DELETE_MSG: &str = "휴지통에 있는 작품만 완전히 삭제할 수 있어요. 먼저 휴지통으로 옮겨주세요.";
const RESTORED_DELETE_MSG: &str = "복원된 작품은 완전히 삭제할 수 없어요.";
const GENERATED_REFS_REMAIN_MSG: &str = "생성 소재 정리가 완료된 뒤 작품을 삭제할 수 있어요.";
const SOURCE_PROTECTED_MSG: &str = "원본(source) 객체는 삭제할 수 없어요.";
const INVALID_WORK_ID_MSG: &str = "작품 ID를 확인해 주세요.";
const INVALID_REF_ID_MSG: &str = "참조 ID를 확인해 주세요.";
const INVALID_DELETE_TOKEN_MSG: &str = "삭제 토큰이 올바르지 않아요.";
const REF_NOT_FOUND_MSG: &str = "저장소 참조를 찾을 수 없어요.";
const REF_CONFLICT_MSG: &str = "저장소 삭제 상태가 일치하지 않아요.";

const REQUIRE_ADMIN_FOR_SHARE_SQL: &str = r#"SELECT "role"::text FROM "user" WHERE "id" = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_WORK_OWNER_SQL: &str = r#"SELECT "userId"::text FROM "creator_work" WHERE "id" = $1::text LIMIT 1"#;
const LOCK_WORK_FOR_UPDATE_SQL: &str = r#"SELECT "userId"::text, ("deletedAt" IS NOT NULL) FROM "creator_work" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const LIST_TRASH_SQL: &str = r#"SELECT "id"::text, "title"::text, "deletedBy"::text, (extract(epoch FROM date_trunc('milliseconds', "deletedAt")) * 1000)::bigint FROM "creator_work" WHERE "userId" = $1::text AND "deletedAt" IS NOT NULL ORDER BY "deletedAt" DESC, "id" ASC"#;
const MOVE_TO_TRASH_SQL: &str = r#"UPDATE "creator_work" SET "deletedAt" = date_trunc('milliseconds', now()), "deletedBy" = $2::text, "updatedAt" = now() WHERE "id" = $1::text AND "userId" = $2::text AND "deletedAt" IS NULL RETURNING "id"::text, "title"::text, "deletedBy"::text, (extract(epoch FROM "deletedAt") * 1000)::bigint"#;
const RESTORE_WORK_SQL: &str = r#"UPDATE "creator_work" SET "deletedAt" = NULL, "deletedBy" = NULL, "updatedAt" = now() WHERE "id" = $1::text AND "userId" = $2::text AND "deletedAt" IS NOT NULL RETURNING "id"::text, "title"::text"#;
const LIST_EXPIRED_TRASH_IDS_SQL: &str = r#"SELECT "id"::text FROM "creator_work" WHERE "deletedAt" IS NOT NULL AND "deletedAt" <= now() - interval '30 days' ORDER BY "deletedAt" DESC, "id" ASC"#;
const LIST_DERIVED_EXPORT_REFS_SQL: &str = r#"SELECT r."workId"::text, r."sourceAssetId"::text, r."referenceId"::text, o."providerId"::text, o."contractVersion"::text, o."purpose"::text, o."digest"::text, o."objectPath"::text, o."byteLength"::bigint, o."contentType"::text, r."state"::text, r."deleteToken"::text FROM "creator_work_asset_storage_reference" r INNER JOIN "creator_asset_storage_object" o ON o."purpose" = r."purpose" AND o."digest" = r."objectDigest" WHERE r."workId" = $1::text AND r."purpose" IN ('derived', 'export') AND r."state" IN ('active', 'deleting') AND o."state" IN ('active', 'deleting') ORDER BY r."purpose" ASC, r."objectDigest" ASC, r."referenceId" ASC LIMIT $2::bigint"#;
const FIND_REFS_BY_WORK_AND_REF_ID_SQL: &str = r#"SELECT "purpose"::text, "objectDigest"::text, "sourceAssetId"::text, "deleteToken"::text FROM "creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "referenceId" = $2::text ORDER BY "purpose" ASC"#;
const FIND_ANY_GENERATED_REF_FOR_WORK_SQL: &str = r#"SELECT "referenceId"::text FROM "creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" IN ('derived', 'export') LIMIT 1"#;
const LOCK_STORAGE_OBJECT_FOR_UPDATE_SQL: &str = r#"SELECT "providerId"::text, "contractVersion"::text, "purpose"::text, "digest"::text, "objectPath"::text, "byteLength"::bigint, "contentType"::text, "state"::text, "deleteToken"::text FROM "creator_asset_storage_object" WHERE "purpose" = $1::text AND "digest" = $2::text AND "purpose" IN ('derived', 'export') LIMIT 1 FOR UPDATE"#;
const LOCK_STORAGE_REF_FOR_UPDATE_SQL: &str = r#"SELECT "sourceAssetId"::text, "objectDigest"::text, "state"::text, "deleteToken"::text FROM "creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "purpose" IN ('derived', 'export') LIMIT 1 FOR UPDATE"#;
const FIND_OTHER_STORAGE_REF_SQL: &str = r#"SELECT "referenceId"::text FROM "creator_work_asset_storage_reference" WHERE "purpose" = $1::text AND "objectDigest" = $2::text AND ("workId" <> $3::text OR "referenceId" <> $4::text) LIMIT 1"#;
const DELETE_ACTIVE_REF_SQL: &str = r#"DELETE FROM "creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "purpose" IN ('derived', 'export') AND "state" = 'active' AND "deleteToken" IS NULL"#;
const MARK_OBJECT_DELETING_SQL: &str = r#"UPDATE "creator_asset_storage_object" SET "state" = 'deleting', "deleteToken" = $3::text, "updatedAt" = now() WHERE "purpose" = $1::text AND "digest" = $2::text AND "purpose" IN ('derived', 'export') AND "state" = 'active' AND "deleteToken" IS NULL"#;
const MARK_REF_DELETING_SQL: &str = r#"UPDATE "creator_work_asset_storage_reference" SET "state" = 'deleting', "deleteToken" = $4::text, "updatedAt" = now() WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "purpose" IN ('derived', 'export') AND "state" = 'active' AND "deleteToken" IS NULL"#;
const DELETE_DELETING_REF_SQL: &str = r#"DELETE FROM "creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "purpose" IN ('derived', 'export') AND "state" = 'deleting' AND "deleteToken" = $4::text"#;
const MARK_OBJECT_DELETED_SQL: &str = r#"UPDATE "creator_asset_storage_object" SET "state" = 'deleted', "deleteToken" = NULL, "deletedAt" = now(), "updatedAt" = now() WHERE "purpose" = $1::text AND "digest" = $2::text AND "purpose" IN ('derived', 'export') AND "state" = 'deleting' AND "deleteToken" = $3::text"#;

// `works-studio-graph-deletion.ts`와 동일한 잠금·삭제 순서(데드락 및 RESTRICT FK 방지).
const LOCK_STUDIO_ARTIFACTS_FOR_UPDATE_SQL: &str = r#"SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text ORDER BY artifact.id FOR UPDATE OF artifact"#;
const LOCK_STUDIO_PROJECT_GRAPH_FOR_UPDATE_SQL: &str = r#"SELECT id FROM studio_project_graph WHERE "workId" = $1::text FOR UPDATE"#;
const DELETE_STUDIO_REVIEWS_SQL: &str = r#"DELETE FROM studio_review WHERE "artifactId" IN (SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text)"#;
const DELETE_STUDIO_OPERATIONS_SQL: &str = r#"DELETE FROM studio_operation WHERE "artifactId" IN (SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text)"#;
const DELETE_STUDIO_MUTATION_RECEIPTS_SQL: &str = r#"DELETE FROM studio_mutation_receipt WHERE "artifactId" IN (SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text)"#;
const DELETE_STUDIO_REVISION_PARENTS_SQL: &str = r#"DELETE FROM studio_revision_parent WHERE "revisionId" IN (SELECT id FROM studio_revision WHERE "artifactId" IN (SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text))"#;
const DELETE_STUDIO_PROJECT_GRAPH_SQL: &str = r#"DELETE FROM studio_project_graph WHERE "workId" = $1::text"#;
const DELETE_TRASHED_WORK_SQL: &str = r#"DELETE FROM "creator_work" WHERE "id" = $1::text AND "deletedAt" IS NOT NULL"#;

const GRAPH_LOCK_AND_DELETE_SEQUENCE: [&str; 8] = [
    LOCK_STUDIO_ARTIFACTS_FOR_UPDATE_SQL,
    LOCK_STUDIO_PROJECT_GRAPH_FOR_UPDATE_SQL,
    DELETE_STUDIO_REVIEWS_SQL,
    DELETE_STUDIO_OPERATIONS_SQL,
    DELETE_STUDIO_MUTATION_RECEIPTS_SQL,
    DELETE_STUDIO_REVISION_PARENTS_SQL,
    DELETE_STUDIO_PROJECT_GRAPH_SQL,
    DELETE_TRASHED_WORK_SQL,
];

struct RefCandidate {
    purpose: String,
    digest: String,
    source_asset_id: String,
    delete_token: Option<String>,
}

struct LockedStorageObject {
    provider_id: String,
    contract_version: String,
    purpose: String,
    digest: String,
    object_path: String,
    byte_length: i64,
    content_type: String,
    state: String,
    delete_token: Option<String>,
}

impl LockedStorageObject {
    fn from_row(row: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            provider_id: row.try_get(0).map_err(decode_err)?,
            contract_version: row.try_get(1).map_err(decode_err)?,
            purpose: row.try_get(2).map_err(decode_err)?,
            digest: row.try_get(3).map_err(decode_err)?,
            object_path: row.try_get(4).map_err(decode_err)?,
            byte_length: row.try_get(5).map_err(decode_err)?,
            content_type: row.try_get(6).map_err(decode_err)?,
            state: row.try_get(7).map_err(decode_err)?,
            delete_token: row.try_get(8).map_err(decode_err)?,
        })
    }

    fn to_json(&self) -> Value {
        json!({
            "providerId": self.provider_id, "contractVersion": self.contract_version,
            "purpose": self.purpose, "digest": self.digest, "objectPath": self.object_path,
            "byteLength": self.byte_length, "contentType": self.content_type,
        })
    }
}

fn utf16_len(s: &str) -> usize { s.encode_utf16().count() }
fn conflict_err(message: &str) -> PgRwError { PgRwError::Conflict { code: None, message: message.to_string(), details: None } }
fn conflict_with_code(code: &str, message: &str) -> PgRwError { PgRwError::Conflict { code: Some(code.to_string()), message: message.to_string(), details: None } }
fn is_generated_purpose(purpose: &str) -> bool { matches!(purpose, "derived" | "export") }
fn is_lower_hex(bytes: &[u8]) -> bool { bytes.iter().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b)) }
fn retention_purge_ms(deleted_ms: i64) -> i64 { deleted_ms.saturating_add(TRASH_RETENTION_MS) }

fn require_actor_id(actor_id: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || trimmed.contains('\u{0000}') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn normalize_work_id(raw: &str) -> Result<String, PgRwError> {
    if raw.contains('\u{0000}') { return Err(PgRwError::BadRequest(INVALID_WORK_ID_MSG.into())); }
    let trimmed = raw.trim();
    if trimmed.is_empty() || utf16_len(trimmed) > WORK_ID_MAX_LENGTH {
        return Err(PgRwError::BadRequest(INVALID_WORK_ID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn normalize_ref_id(raw: &str) -> Result<String, PgRwError> {
    if raw.chars().any(char::is_control) { return Err(PgRwError::BadRequest(INVALID_REF_ID_MSG.into())); }
    let trimmed = raw.trim();
    if trimmed.is_empty() || utf16_len(trimmed) > REF_ID_MAX_LENGTH {
        return Err(PgRwError::BadRequest(INVALID_REF_ID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn is_valid_delete_token_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b[8] == b'-' && b[13] == b'-' && b[18] == b'-' && b[23] == b'-'
        && (b'1'..=b'8').contains(&b[14]) && matches!(b[19], b'8' | b'9' | b'a' | b'b')
        && is_lower_hex(&b[0..8]) && is_lower_hex(&b[9..13]) && is_lower_hex(&b[15..18])
        && is_lower_hex(&b[20..23]) && is_lower_hex(&b[24..36])
}

fn retention_days_left(deleted_ms: i64, now_ms: i64) -> i64 {
    let remaining = retention_purge_ms(deleted_ms).saturating_sub(now_ms);
    if remaining <= 0 { 0 } else { (remaining as u64).div_ceil(MS_PER_DAY as u64) as i64 }
}

fn build_trash_item(work_id: &str, title: &str, deleted_by: Option<&str>, deleted_ms: i64, now_ms: i64) -> Value {
    let purge_ms = retention_purge_ms(deleted_ms);
    json!({
        "workId": work_id, "title": title, "deletedBy": deleted_by,
        "deletedAt": format_iso8601_utc(u64::try_from(deleted_ms).unwrap_or(0)),
        "purgeAt": format_iso8601_utc(u64::try_from(purge_ms).unwrap_or(0)),
        "daysLeft": retention_days_left(deleted_ms, now_ms),
    })
}

fn decode_trash_row(row: &Row, now_ms: Option<i64>) -> Result<Value, PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let title: String = row.try_get(1).map_err(decode_err)?;
    let deleted_by: Option<String> = row.try_get(2).map_err(decode_err)?;
    let deleted_ms: i64 = row.try_get(3).map_err(decode_err)?;
    Ok(build_trash_item(&id, &title, deleted_by.as_deref(), deleted_ms, now_ms.unwrap_or(deleted_ms)))
}

fn deletion_plan_json(work_id: &str, source_asset_id: &str, ref_id: &str, object: &LockedStorageObject, token: Option<&str>, remote_required: bool, skipped_shared: bool) -> Value {
    json!({
        "workId": work_id, "sourceAssetId": source_asset_id, "referenceId": ref_id,
        "object": object.to_json(), "deleteToken": token,
        "remoteDeleteRequired": remote_required, "skippedShared": skipped_shared,
    })
}

pub const ERR_CODE_RESOURCE_IN_USE: &str = "RESOURCE_IN_USE";
pub const ERR_CODE_DUPLICATE_CONFLICT: &str = "DUPLICATE_CONFLICT";
pub const ERR_CODE_CONSTRAINT_VIOLATION: &str = "CONSTRAINT_VIOLATION";
pub const ERR_CODE_CONCURRENT_MODIFICATION: &str = "CONCURRENT_MODIFICATION";

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => conflict_with_code(ERR_CODE_RESOURCE_IN_USE, REF_CONFLICT_MSG),
        "23505" => conflict_with_code(ERR_CODE_DUPLICATE_CONFLICT, REF_CONFLICT_MSG),
        "23514" => conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, REF_CONFLICT_MSG),
        "40P01" | "40001" | "55P03" => conflict_with_code(ERR_CODE_CONCURRENT_MODIFICATION, REF_CONFLICT_MSG),
        "22P02" | "22P05" | "22021" => PgRwError::BadRequest(INVALID_WORK_ID_MSG.into()),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(db_err) => map_pg_sqlstate(db_err.code().code(), redacted),
        None => PgRwError::Unavailable(redacted),
    }
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

async fn require_admin_tx(tx: &Transaction<'_>, actor_id: &str) -> Result<(), PgRwError> {
    let Some(row) = tx.query_opt(REQUIRE_ADMIN_FOR_SHARE_SQL, &[&actor_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if !role.as_deref().is_some_and(|r| r.trim().eq_ignore_ascii_case("admin")) {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn lock_owned_work_tx(tx: &Transaction<'_>, actor_id: &str, work_id: &str) -> Result<bool, PgRwError> {
    let Some(locked) = tx.query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.into()));
    };
    if locked.try_get::<_, String>(0).map_err(decode_err)? != actor_id {
        return Err(PgRwError::Forbidden(WORK_FORBIDDEN_MSG.into()));
    }
    locked.try_get(1).map_err(decode_err)
}

/// `"user" FOR SHARE`를 `creator_work FOR UPDATE`보다 먼저 획득해 데드락을 방지한다.
async fn lock_work_for_delete_tx(tx: &Transaction<'_>, actor_id: &str, work_id: &str, allow_admin: bool) -> Result<bool, PgRwError> {
    let Some(initial) = tx.query_opt(SELECT_WORK_OWNER_SQL, &[&work_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.into()));
    };
    let mut admin_verified = false;
    if initial.try_get::<_, String>(0).map_err(decode_err)? != actor_id {
        if !allow_admin { return Err(PgRwError::Forbidden(WORK_FORBIDDEN_MSG.into())); }
        require_admin_tx(tx, actor_id).await?;
        admin_verified = true;
    }
    let Some(locked) = tx.query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.into()));
    };
    let owner: String = locked.try_get(0).map_err(decode_err)?;
    let is_trashed: bool = locked.try_get(1).map_err(decode_err)?;
    if owner != actor_id && !admin_verified {
        return if !allow_admin { Err(PgRwError::Forbidden(WORK_FORBIDDEN_MSG.into())) } else { Err(conflict_err(REF_CONFLICT_MSG)) };
    }
    Ok(is_trashed)
}

async fn load_ref_candidates(tx: &Transaction<'_>, work_id: &str, ref_id: &str) -> Result<Vec<RefCandidate>, PgRwError> {
    let rows = tx.query(FIND_REFS_BY_WORK_AND_REF_ID_SQL, &[&work_id, &ref_id]).await.map_err(map_pg_error)?;
    if rows.is_empty() { return Err(PgRwError::NotFound(REF_NOT_FOUND_MSG.into())); }
    let mut generated = Vec::new();
    for row in rows {
        let purpose: String = row.try_get(0).map_err(decode_err)?;
        if is_generated_purpose(&purpose) {
            generated.push(RefCandidate {
                purpose,
                digest: row.try_get(1).map_err(decode_err)?,
                source_asset_id: row.try_get(2).map_err(decode_err)?,
                delete_token: row.try_get(3).map_err(decode_err)?,
            });
        }
    }
    if generated.is_empty() { return Err(conflict_err(SOURCE_PROTECTED_MSG)); }
    Ok(generated)
}

async fn lock_object_and_ref(tx: &Transaction<'_>, work_id: &str, ref_id: &str, candidate: &RefCandidate) -> Result<(LockedStorageObject, String, Option<String>), PgRwError> {
    if !is_generated_purpose(&candidate.purpose) { return Err(conflict_err(SOURCE_PROTECTED_MSG)); }
    let Some(obj_row) = tx.query_opt(LOCK_STORAGE_OBJECT_FOR_UPDATE_SQL, &[&candidate.purpose, &candidate.digest]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(REF_NOT_FOUND_MSG.into()));
    };
    let object = LockedStorageObject::from_row(&obj_row)?;
    let Some(ref_row) = tx.query_opt(LOCK_STORAGE_REF_FOR_UPDATE_SQL, &[&work_id, &candidate.purpose, &ref_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(REF_NOT_FOUND_MSG.into()));
    };
    let ref_source_asset_id: String = ref_row.try_get(0).map_err(decode_err)?;
    let ref_digest: String = ref_row.try_get(1).map_err(decode_err)?;
    let ref_state: String = ref_row.try_get(2).map_err(decode_err)?;
    let ref_token: Option<String> = ref_row.try_get(3).map_err(decode_err)?;
    if !is_generated_purpose(&object.purpose) || ref_digest != object.digest || ref_source_asset_id != candidate.source_asset_id {
        return Err(conflict_err(REF_CONFLICT_MSG));
    }
    Ok((object, ref_state, ref_token))
}

pub fn list_trash(pool: &PgRwPool, actor_id: &str, now_ms: i64) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_query_client(move |client| Box::pin(async move {
        let rows = client.query(LIST_TRASH_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(decode_trash_row(row, Some(now_ms))?); }
        Ok(json!({ "items": items, "retentionDays": TRASH_RETENTION_DAYS }))
    }))
}

pub fn trash_work(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_work_id(work_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        if lock_owned_work_tx(tx, &actor, &wid).await? { return Err(conflict_err(ALREADY_TRASHED_MSG)); }
        let Some(row) = tx.query_opt(MOVE_TO_TRASH_SQL, &[&wid, &actor]).await.map_err(map_pg_error)? else {
            return Err(conflict_err(ALREADY_TRASHED_MSG));
        };
        decode_trash_row(&row, None)
    }))
}

pub fn restore_work(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_work_id(work_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        if !lock_owned_work_tx(tx, &actor, &wid).await? { return Err(conflict_err(NOT_TRASHED_RESTORE_MSG)); }
        let Some(row) = tx.query_opt(RESTORE_WORK_SQL, &[&wid, &actor]).await.map_err(map_pg_error)? else {
            return Err(conflict_err(NOT_TRASHED_RESTORE_MSG));
        };
        Ok(json!({ "workId": row.try_get::<_, String>(0).map_err(decode_err)?, "title": row.try_get::<_, String>(1).map_err(decode_err)?, "restored": true }))
    }))
}

pub fn list_expired_trash_ids(pool: &PgRwPool, admin_actor_id: &str) -> Result<Vec<String>, PgRwError> {
    let admin = require_actor_id(admin_actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_admin_tx(tx, &admin).await?;
        let rows = tx.query(LIST_EXPIRED_TRASH_IDS_SQL, &[]).await.map_err(map_pg_error)?;
        let mut ids = Vec::with_capacity(rows.len());
        for row in rows { ids.push(row.try_get::<_, String>(0).map_err(decode_err)?); }
        Ok(ids)
    }))
}

pub fn list_derived_export_refs(pool: &PgRwPool, actor_id: &str, work_id: &str, allow_admin: bool) -> Result<Vec<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_work_id(work_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _ = lock_work_for_delete_tx(tx, &actor, &wid, allow_admin).await?;
        let rows = tx.query(LIST_DERIVED_EXPORT_REFS_SQL, &[&wid, &GENERATED_REFS_PAGE_LIMIT]).await.map_err(map_pg_error)?;
        let mut refs = Vec::with_capacity(rows.len());
        for row in rows {
            let purpose: String = row.try_get(5).map_err(decode_err)?;
            if !is_generated_purpose(&purpose) { return Err(conflict_err(SOURCE_PROTECTED_MSG)); }
            refs.push(json!({
                "workId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "sourceAssetId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "referenceId": row.try_get::<_, String>(2).map_err(decode_err)?,
                "providerId": row.try_get::<_, String>(3).map_err(decode_err)?,
                "contractVersion": row.try_get::<_, String>(4).map_err(decode_err)?,
                "purpose": purpose,
                "digest": row.try_get::<_, String>(6).map_err(decode_err)?,
                "objectPath": row.try_get::<_, String>(7).map_err(decode_err)?,
                "byteLength": row.try_get::<_, i64>(8).map_err(decode_err)?,
                "contentType": row.try_get::<_, String>(9).map_err(decode_err)?,
                "state": row.try_get::<_, String>(10).map_err(decode_err)?,
                "deleteToken": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
            }));
        }
        Ok(refs)
    }))
}

pub fn begin_object_deletion(pool: &PgRwPool, actor_id: &str, work_id: &str, ref_id: &str, allow_admin: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_work_id(work_id)?;
    let rid = normalize_ref_id(ref_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _ = lock_work_for_delete_tx(tx, &actor, &wid, allow_admin).await?;
        let generated = load_ref_candidates(tx, &wid, &rid).await?;
        if generated.len() != 1 { return Err(conflict_err(REF_CONFLICT_MSG)); }
        let candidate = &generated[0];
        let (object, ref_state, ref_token) = lock_object_and_ref(tx, &wid, &rid, candidate).await?;

        if ref_state == "deleting" {
            let Some(token) = ref_token.as_deref() else { return Err(conflict_err(REF_CONFLICT_MSG)); };
            if object.state != "deleting" || object.delete_token.as_deref() != Some(token) {
                return Err(conflict_err(REF_CONFLICT_MSG));
            }
            return Ok(deletion_plan_json(&wid, &candidate.source_asset_id, &rid, &object, Some(token), true, false));
        }
        if ref_state != "active" || ref_token.is_some() || object.state != "active" || object.delete_token.is_some() {
            return Err(conflict_err(REF_CONFLICT_MSG));
        }
        if tx.query_opt(FIND_OTHER_STORAGE_REF_SQL, &[&object.purpose, &object.digest, &wid, &rid]).await.map_err(map_pg_error)?.is_some() {
            if tx.execute(DELETE_ACTIVE_REF_SQL, &[&wid, &object.purpose, &rid]).await.map_err(map_pg_error)? != 1 {
                return Err(conflict_err(REF_CONFLICT_MSG));
            }
            return Ok(deletion_plan_json(&wid, &candidate.source_asset_id, &rid, &object, None, false, true));
        }
        let token = random_uuid_v4();
        let obj_updated = tx.execute(MARK_OBJECT_DELETING_SQL, &[&object.purpose, &object.digest, &token]).await.map_err(map_pg_error)?;
        let ref_updated = tx.execute(MARK_REF_DELETING_SQL, &[&wid, &object.purpose, &rid, &token]).await.map_err(map_pg_error)?;
        if obj_updated != 1 || ref_updated != 1 { return Err(conflict_err(REF_CONFLICT_MSG)); }
        Ok(deletion_plan_json(&wid, &candidate.source_asset_id, &rid, &object, Some(&token), true, false))
    }))
}

pub fn complete_object_deletion(pool: &PgRwPool, work_id: &str, ref_id: &str, delete_token: &str) -> Result<Value, PgRwError> {
    let wid = normalize_work_id(work_id)?;
    let rid = normalize_ref_id(ref_id)?;
    let token = delete_token.trim();
    if !is_valid_delete_token_uuid(token) { return Err(PgRwError::BadRequest(INVALID_DELETE_TOKEN_MSG.into())); }
    let token_owned = token.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let generated = load_ref_candidates(tx, &wid, &rid).await?;
        let matched: Vec<&RefCandidate> = generated.iter().filter(|c| c.delete_token.as_deref() == Some(token_owned.as_str())).collect();
        if matched.len() != 1 { return Err(conflict_err(REF_CONFLICT_MSG)); }
        let candidate = matched[0];
        let (object, ref_state, ref_token) = lock_object_and_ref(tx, &wid, &rid, candidate).await?;
        if object.state != "deleting" || ref_state != "deleting"
            || object.delete_token.as_deref() != Some(token_owned.as_str())
            || ref_token.as_deref() != Some(token_owned.as_str())
        {
            return Err(conflict_err(REF_CONFLICT_MSG));
        }
        if tx.query_opt(FIND_OTHER_STORAGE_REF_SQL, &[&object.purpose, &object.digest, &wid, &rid]).await.map_err(map_pg_error)?.is_some() {
            return Err(conflict_err(REF_CONFLICT_MSG));
        }
        let ref_deleted = tx.execute(DELETE_DELETING_REF_SQL, &[&wid, &object.purpose, &rid, &token_owned]).await.map_err(map_pg_error)?;
        let obj_updated = tx.execute(MARK_OBJECT_DELETED_SQL, &[&object.purpose, &object.digest, &token_owned]).await.map_err(map_pg_error)?;
        if ref_deleted != 1 || obj_updated != 1 { return Err(conflict_err(REF_CONFLICT_MSG)); }
        Ok(json!({ "workId": wid, "referenceId": rid, "purpose": object.purpose, "digest": object.digest, "deleted": true, "objectState": "deleted" }))
    }))
}

pub fn delete_trashed_work_permanently(pool: &PgRwPool, actor_id: &str, work_id: &str, allow_admin: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_work_id(work_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        if !lock_work_for_delete_tx(tx, &actor, &wid, allow_admin).await? {
            return Err(conflict_err(NOT_TRASHED_DELETE_MSG));
        }
        if tx.query_opt(FIND_ANY_GENERATED_REF_FOR_WORK_SQL, &[&wid]).await.map_err(map_pg_error)?.is_some() {
            return Err(conflict_err(GENERATED_REFS_REMAIN_MSG));
        }
        let _ = tx.query(LOCK_STUDIO_ARTIFACTS_FOR_UPDATE_SQL, &[&wid]).await.map_err(map_pg_error)?;
        let _ = tx.query(LOCK_STUDIO_PROJECT_GRAPH_FOR_UPDATE_SQL, &[&wid]).await.map_err(map_pg_error)?;
        for sql in &GRAPH_LOCK_AND_DELETE_SEQUENCE[2..7] {
            tx.execute(*sql, &[&wid]).await.map_err(map_pg_error)?;
        }
        if tx.execute(DELETE_TRASHED_WORK_SQL, &[&wid]).await.map_err(map_pg_error)? != 1 {
            return Err(conflict_err(RESTORED_DELETE_MSG));
        }
        Ok(json!({ "workId": wid, "deleted": true }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 26] = [
        REQUIRE_ADMIN_FOR_SHARE_SQL, SELECT_WORK_OWNER_SQL, LOCK_WORK_FOR_UPDATE_SQL,
        LIST_TRASH_SQL, MOVE_TO_TRASH_SQL, RESTORE_WORK_SQL, LIST_EXPIRED_TRASH_IDS_SQL,
        LIST_DERIVED_EXPORT_REFS_SQL, FIND_REFS_BY_WORK_AND_REF_ID_SQL,
        FIND_ANY_GENERATED_REF_FOR_WORK_SQL, LOCK_STORAGE_OBJECT_FOR_UPDATE_SQL,
        LOCK_STORAGE_REF_FOR_UPDATE_SQL, FIND_OTHER_STORAGE_REF_SQL, DELETE_ACTIVE_REF_SQL,
        MARK_OBJECT_DELETING_SQL, MARK_REF_DELETING_SQL, DELETE_DELETING_REF_SQL,
        MARK_OBJECT_DELETED_SQL, LOCK_STUDIO_ARTIFACTS_FOR_UPDATE_SQL,
        LOCK_STUDIO_PROJECT_GRAPH_FOR_UPDATE_SQL, DELETE_STUDIO_REVIEWS_SQL,
        DELETE_STUDIO_OPERATIONS_SQL, DELETE_STUDIO_MUTATION_RECEIPTS_SQL,
        DELETE_STUDIO_REVISION_PARENTS_SQL, DELETE_STUDIO_PROJECT_GRAPH_SQL, DELETE_TRASHED_WORK_SQL,
    ];

    #[test]
    fn sql_constants_contain_zero_ddl_and_guard_source_objects() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            for kw in ["CREATE TABLE", "ALTER TABLE", "DROP TABLE", "CREATE INDEX", "DROP INDEX", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!u.contains(kw), "unexpected DDL {kw} in {sql}");
            }
        }
        for sql in [
            LIST_DERIVED_EXPORT_REFS_SQL, FIND_ANY_GENERATED_REF_FOR_WORK_SQL,
            LOCK_STORAGE_OBJECT_FOR_UPDATE_SQL, LOCK_STORAGE_REF_FOR_UPDATE_SQL,
            DELETE_ACTIVE_REF_SQL, MARK_OBJECT_DELETING_SQL, MARK_REF_DELETING_SQL,
            DELETE_DELETING_REF_SQL, MARK_OBJECT_DELETED_SQL,
        ] {
            assert!(sql.contains("IN ('derived', 'export')"), "missing generated filter: {sql}");
            assert!(!sql.contains("'source'"), "must never target source objects: {sql}");
        }
        assert!(REQUIRE_ADMIN_FOR_SHARE_SQL.contains("status = 'active' FOR SHARE"));
        assert!(LIST_EXPIRED_TRASH_IDS_SQL.contains(r#""deletedAt" <= now() - interval '30 days'"#));
        assert!(MARK_OBJECT_DELETED_SQL.contains(r#""state" = 'deleted'"#) && MARK_OBJECT_DELETED_SQL.contains(r#""deleteToken" = NULL"#));
    }

    #[test]
    fn enforces_exact_graph_deletion_lock_order() {
        assert_eq!(GRAPH_LOCK_AND_DELETE_SEQUENCE.len(), 8);
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[0].contains("ORDER BY artifact.id FOR UPDATE OF artifact"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[1].contains(r#"FROM studio_project_graph WHERE "workId" = $1::text FOR UPDATE"#));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[2].contains("DELETE FROM studio_review"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[3].contains("DELETE FROM studio_operation"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[4].contains("DELETE FROM studio_mutation_receipt"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[5].contains("DELETE FROM studio_revision_parent"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[6].contains("DELETE FROM studio_project_graph"));
        assert!(GRAPH_LOCK_AND_DELETE_SEQUENCE[7].contains(r#"DELETE FROM "creator_work" WHERE "id" = $1::text AND "deletedAt" IS NOT NULL"#));
        assert!(LOCK_WORK_FOR_UPDATE_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn computes_retention_purge_at_and_days_left_matching_ts() {
        assert_eq!((TRASH_RETENTION_DAYS, TRASH_RETENTION_MS), (30, 30 * 86_400_000));
        let now = 1_800_000_000_000_i64;
        assert_eq!(retention_days_left(now, now), 30);
        // 29일 + 1초 남음 -> 올림으로 30일.
        assert_eq!(retention_days_left(now - MS_PER_DAY + 1_000, now), 30);
        assert_eq!(retention_days_left(now - MS_PER_DAY, now), 29);
        assert_eq!(retention_days_left(now - TRASH_RETENTION_MS + 1, now), 1);
        assert_eq!(retention_days_left(now - TRASH_RETENTION_MS, now), 0);
        assert_eq!(retention_days_left(now - TRASH_RETENTION_MS - 5_000, now), 0);
        let item = build_trash_item("work-1", "첫 작품", Some("user-1"), now, now);
        assert_eq!((item["workId"].as_str(), item["daysLeft"].as_i64()), (Some("work-1"), Some(30)));
        assert_eq!(item["purgeAt"], format_iso8601_utc((now + TRASH_RETENTION_MS) as u64));
        assert_eq!(retention_purge_ms(i64::MAX), i64::MAX);
    }

    #[test]
    fn validates_ids_purposes_delete_tokens_sqlstate_and_redaction() {
        assert!(is_generated_purpose("derived") && is_generated_purpose("export"));
        assert!(!is_generated_purpose("source") && !is_generated_purpose(""));
        assert!(is_valid_delete_token_uuid(&random_uuid_v4()));
        assert!(!is_valid_delete_token_uuid("550E8400-E29B-41D4-A716-446655440000"));
        assert!(!is_valid_delete_token_uuid("550e8400-e29b-01d4-a716-446655440000"));
        assert!(!is_valid_delete_token_uuid("550e8400-e29b-41d4-0716-446655440000"));
        assert!(matches!(require_actor_id("  "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(normalize_work_id("w\u{0000}1"), Err(PgRwError::BadRequest(_))));
        assert!(normalize_work_id(&"가".repeat(WORK_ID_MAX_LENGTH)).is_ok());
        assert!(matches!(normalize_work_id(&"가".repeat(WORK_ID_MAX_LENGTH + 1)), Err(PgRwError::BadRequest(_))));
        assert!(matches!(normalize_ref_id("ref\nbad"), Err(PgRwError::BadRequest(_))));
        for (sqlstate, expected_code) in [
            ("23503", ERR_CODE_RESOURCE_IN_USE),
            ("23505", ERR_CODE_DUPLICATE_CONFLICT),
            ("23514", ERR_CODE_CONSTRAINT_VIOLATION),
            ("40P01", ERR_CODE_CONCURRENT_MODIFICATION),
            ("40001", ERR_CODE_CONCURRENT_MODIFICATION),
            ("55P03", ERR_CODE_CONCURRENT_MODIFICATION),
        ] {
            assert!(
                matches!(map_pg_sqlstate(sqlstate, "x".into()), PgRwError::Conflict { code: Some(ref c), .. } if c == expected_code),
                "unexpected conflict code for {sqlstate}"
            );
        }
        assert!(matches!(map_pg_sqlstate("22P02", "x".into()), PgRwError::BadRequest(_)));
        let redacted = redact_pg_error_text(concat!("postgres", "://", "u:s3cr3tPw@127.0.0.1:5432/db err"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3tPw")));
        let redacted_25006 = redact_pg_error_text(concat!("read-only transaction postgres", "://", "u:tok99@host/db"), "");
        assert!(matches!(map_pg_sqlstate("25006", redacted_25006), PgRwError::Unavailable(ref m) if !m.contains("tok99")));
    }
}
