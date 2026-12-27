#![forbid(unsafe_code)]
//! `0090` + `0093` + `0119` 검수 음성 메모(`studio_review_voice_note`, **RLS ON!**) 및
//! `0102` 녹음 부스 에셋(`studio_recording_booth_asset`) PostgreSQL 17 직접 R/W 저장소.
//!
//! - **RLS (`0093`):** `studio_review_voice_note`는 `studio_review_voice_note_server_only` 정책
//!   (`current_user NOT IN ('anon', 'authenticated')`)으로 보호된다. 런타임에서 `SET ROLE`이나
//!   `DISABLE ROW LEVEL SECURITY`를 실행하지 않으며, 권한 거부(`42501`)는 `PgRwError::Forbidden`으로 매핑한다.
//! - **비밀/저장소 경로 비노출:** 공개 SELECT/RETURNING(`*_PUBLIC_*`)은 `objectReference`,
//!   `objectPath`, `providerId`, `requestHash`, `operationId`, `deleteOperationId`를 절대 투영하지 않는다.
//!   다운로드/만료 정리 전용 `PrivateObjectRef`는 `Debug`에서 `provider_id`/`object_path`를 가린다.
//! - **만료 정리:** `claim_expired_voice_notes`는 `FOR UPDATE SKIP LOCKED`로 중복 선점을 방지한다.

use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use super::{
    conflict, decode_err, map_graph_pg_error, require_bounded_text, require_id,
    require_sha256_hex, require_user_401, resolve_collaboration_access, CollaborationAccess,
    FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const VOICE_NOTE_CONTENT_TYPES: [&str; 5] = [
    "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav",
];
pub const BOOTH_ASSET_CONTENT_TYPE: &str = "audio/webm";
pub const MAX_AUDIO_BYTES: i32 = 5_242_880;
pub const MAX_VOICE_DURATION_MS: i32 = 120_000;
pub const MAX_BOOTH_DURATION_MS: i32 = 300_000;
pub const MAX_VOICE_RETENTION_DAYS: i32 = 30;
pub const MAX_EXPIRY_CLAIM_LIMIT: i64 = 100;

// 접근 잠금 SQL.
const SELECT_WORK_ACCESS_RO_SQL: &str =
    r#"SELECT w."userId"::text, m.role::text, m.status::text, u.status::text FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const LOCK_USER_FOR_SHARE_SQL: &str =
    r#"SELECT status::text FROM "user" WHERE id = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
const LOCK_WORK_FOR_UPDATE_SQL: &str =
    r#"SELECT "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
const LOCK_COLLAB_FOR_SHARE_SQL: &str =
    r#"SELECT role::text, status::text FROM creator_work_collaborator WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;

// 공개 조회 SQL (`objectReference`/`objectPath`/`providerId`/`requestHash`/`operationId`/`deleteOperationId` 제외).
const LIST_VOICE_NOTES_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, subject, "authorUserId"::text, title::text, transcript::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_voice_note WHERE "workId" = $1::text AND "reviewId" = $2::text AND "revisionId" = $3::text AND "rootGraphHash" = $4::text AND "deletedAt" IS NULL AND "expiresAt" > statement_timestamp() ORDER BY "createdAt" DESC LIMIT 100"#;
const GET_VOICE_NOTE_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, subject, "authorUserId"::text, title::text, transcript::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_voice_note WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL AND "expiresAt" > statement_timestamp() LIMIT 1"#;
const LIST_BOOTH_ASSETS_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, "authorUserId"::text, name::text, "boothId"::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_recording_booth_asset WHERE "workId" = $1::text AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 100"#;
const GET_BOOTH_ASSET_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, "authorUserId"::text, name::text, "boothId"::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_recording_booth_asset WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL LIMIT 1"#;

// 내부 다운로드·만료 정리 전용 SQL (HTTP 직렬화 금지).
const SELECT_VOICE_NOTE_OBJECT_INTERNAL_SQL: &str =
    r#"SELECT id::text, "objectReference"->>'providerId', "objectReference"->>'purpose', "objectReference"->>'digest', "objectReference"->>'objectPath', "contentType"::text, "byteLength"::integer FROM studio_review_voice_note WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL AND "expiresAt" > statement_timestamp() LIMIT 1"#;
const SELECT_BOOTH_ASSET_OBJECT_INTERNAL_SQL: &str =
    r#"SELECT id::text, "objectReference"->>'providerId', "objectReference"->>'purpose', "objectReference"->>'digest', "objectReference"->>'objectPath', "contentType"::text, "byteLength"::integer FROM studio_recording_booth_asset WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL LIMIT 1"#;
const CLAIM_EXPIRED_VOICE_NOTES_SQL: &str =
    r#"SELECT id::text, "objectReference"->>'providerId', "objectReference"->>'purpose', "objectReference"->>'digest', "objectReference"->>'objectPath', "contentType"::text, "byteLength"::integer FROM studio_review_voice_note WHERE "deletedAt" IS NULL AND "expiresAt" <= statement_timestamp() ORDER BY "expiresAt" ASC LIMIT $1::bigint FOR UPDATE SKIP LOCKED"#;
const COUNT_ACTIVE_VOICE_OBJECT_REFS_SQL: &str =
    r#"SELECT count(*)::bigint FROM studio_review_voice_note WHERE "deletedAt" IS NULL AND "expiresAt" > statement_timestamp() AND "objectReference"->>'providerId' = $1::text AND "objectReference"->>'purpose' = $2::text AND "objectReference"->>'digest' = $3::text AND "objectReference"->>'objectPath' = $4::text"#;
const COUNT_ACTIVE_BOOTH_OBJECT_REFS_SQL: &str =
    r#"SELECT count(*)::bigint FROM studio_recording_booth_asset WHERE "deletedAt" IS NULL AND "objectReference"->>'providerId' = $1::text AND "objectReference"->>'purpose' = $2::text AND "objectReference"->>'digest' = $3::text AND "objectReference"->>'objectPath' = $4::text"#;

// 쓰기 SQL (`0090`/`0093`/`0119`/`0102` 불변 트리거 `P0001` 준수 — 소프트 삭제만 허용).
const CHECK_VOICE_NOTE_OP_SQL: &str =
    r#"SELECT id::text, "requestHash"::text FROM studio_review_voice_note WHERE "authorUserId" = $1::text AND "operationId" = $2::text FOR UPDATE"#;
const INSERT_VOICE_NOTE_SQL: &str =
    r#"INSERT INTO studio_review_voice_note (id, "workId", "reviewId", "revisionId", "rootGraphHash", subject, "authorUserId", title, transcript, "durationMs", "contentType", "byteLength", sha256, "objectReference", "requestHash", "operationId", "createdAt", "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text, $8::text, $9::text, $10::integer, $11::text, $12::integer, $13::text, $14::jsonb, $15::text, $16::text, statement_timestamp(), statement_timestamp() + (($17::integer)::double precision * interval '1 day')) RETURNING id::text, "workId"::text, subject, "authorUserId"::text, title::text, transcript::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_VOICE_NOTE_FOR_DELETE_SQL: &str =
    r#"SELECT "authorUserId"::text, sha256::text, to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "deleteOperationId"::text, "objectReference"->>'providerId', "objectReference"->>'purpose', "objectReference"->>'digest', "objectReference"->>'objectPath', "contentType"::text, "byteLength"::integer FROM studio_review_voice_note WHERE id = $1::text AND "workId" = $2::text FOR UPDATE"#;
const SOFT_DELETE_VOICE_NOTE_SQL: &str =
    r#"UPDATE studio_review_voice_note SET "deletedAt" = GREATEST(statement_timestamp(), "createdAt"), "deleteOperationId" = $3::text WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL RETURNING to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SOFT_DELETE_EXPIRED_VOICE_NOTE_SQL: &str =
    r#"UPDATE studio_review_voice_note SET "deletedAt" = GREATEST(statement_timestamp(), "createdAt"), "deleteOperationId" = ('retention:' || $1::text) WHERE id = $1::text AND "deletedAt" IS NULL"#;

const CHECK_BOOTH_ASSET_OP_SQL: &str =
    r#"SELECT id::text, "requestHash"::text FROM studio_recording_booth_asset WHERE "authorUserId" = $1::text AND "operationId" = $2::text FOR UPDATE"#;
const INSERT_BOOTH_ASSET_SQL: &str =
    r#"INSERT INTO studio_recording_booth_asset (id, "workId", "authorUserId", name, "boothId", "durationMs", "contentType", "byteLength", sha256, "objectReference", "requestHash", "operationId", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::integer, $7::text, $8::integer, $9::text, $10::jsonb, $11::text, $12::text, statement_timestamp()) RETURNING id::text, "workId"::text, "authorUserId"::text, name::text, "boothId"::text, "durationMs"::integer, "contentType"::text, "byteLength"::integer, sha256::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_BOOTH_ASSET_FOR_DELETE_SQL: &str =
    r#"SELECT "authorUserId"::text, sha256::text, to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "deleteOperationId"::text, "objectReference"->>'providerId', "objectReference"->>'purpose', "objectReference"->>'digest', "objectReference"->>'objectPath', "contentType"::text, "byteLength"::integer FROM studio_recording_booth_asset WHERE id = $1::text AND "workId" = $2::text FOR UPDATE"#;
const SOFT_DELETE_BOOTH_ASSET_SQL: &str =
    r#"UPDATE studio_recording_booth_asset SET "deletedAt" = GREATEST(statement_timestamp(), "createdAt"), "deleteOperationId" = $3::text WHERE id = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL RETURNING to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

/// 내부 저장소 객체 참조 (`Debug`에서 저장소 ID·경로를 가리고 `Serialize`를 구현하지 않는다).
pub struct PrivateObjectRef {
    pub provider_id: String,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub content_type: String,
    pub byte_length: i32,
}

impl fmt::Debug for PrivateObjectRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PrivateObjectRef")
            .field("provider_id", &"<redacted>")
            .field("purpose", &self.purpose)
            .field("digest", &self.digest)
            .field("object_path", &"<redacted>")
            .field("content_type", &self.content_type)
            .field("byte_length", &self.byte_length)
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceNotePublicView {
    pub id: String,
    pub work_id: String,
    pub subject: Value,
    pub author_user_id: String,
    pub title: String,
    pub transcript: String,
    pub duration_ms: i32,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub created_at: String,
    pub expires_at: String,
    pub deleted_at: Option<String>,
    pub can_delete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoothAssetPublicView {
    pub id: String,
    pub work_id: String,
    pub author_user_id: String,
    pub name: String,
    pub booth_id: String,
    pub duration_ms: i32,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub created_at: String,
    pub deleted_at: Option<String>,
    pub can_delete: bool,
}

pub struct CreateVoiceNoteInput {
    pub note_id: String,
    pub work_id: String,
    pub review_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub subject: Value,
    pub title: String,
    pub transcript: String,
    pub duration_ms: i32,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub object_reference: Value,
    pub request_hash: String,
    pub operation_id: String,
    pub retention_days: i32,
}

pub struct CreateBoothAssetInput {
    pub asset_id: String,
    pub work_id: String,
    pub name: String,
    pub booth_id: String,
    pub duration_ms: i32,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub object_reference: Value,
    pub request_hash: String,
    pub operation_id: String,
}

pub struct ClaimedExpiredVoiceNote {
    pub note_id: String,
    pub object: PrivateObjectRef,
    pub delete_object: bool,
}

pub struct SoftDeleteAssetOutcome {
    pub deleted_at: String,
    pub object: PrivateObjectRef,
    pub delete_object: bool,
    pub replayed: bool,
}

fn validate_object_reference(obj: &Value, content_type: &str, byte_length: i32, sha256: &str) -> Result<(), PgRwError> {
    let expected_digest = format!("sha256:{sha256}");
    let ok = obj.is_object()
        && obj.get("contractVersion").and_then(Value::as_str) == Some("toonspectrum.private-object-storage.v2")
        && obj.get("purpose").and_then(Value::as_str) == Some("derived")
        && obj.get("contentType").and_then(Value::as_str) == Some(content_type)
        && obj.get("byteLength").and_then(Value::as_i64) == Some(i64::from(byte_length))
        && obj.get("digest").and_then(Value::as_str) == Some(expected_digest.as_str())
        && obj.get("providerId").and_then(Value::as_str).is_some_and(|s| !s.is_empty())
        && obj.get("objectPath").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
    if !ok {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(())
}

fn voice_view_from_row(row: &Row, actor: &str, access: CollaborationAccess) -> Result<VoiceNotePublicView, PgRwError> {
    let author: String = row.try_get(3).map_err(decode_err)?;
    Ok(VoiceNotePublicView {
        id: row.try_get(0).map_err(decode_err)?,
        work_id: row.try_get(1).map_err(decode_err)?,
        subject: row.try_get(2).map_err(decode_err)?,
        can_delete: author == actor || access.manage_members,
        author_user_id: author,
        title: row.try_get(4).map_err(decode_err)?,
        transcript: row.try_get(5).map_err(decode_err)?,
        duration_ms: row.try_get(6).map_err(decode_err)?,
        content_type: row.try_get(7).map_err(decode_err)?,
        byte_length: row.try_get(8).map_err(decode_err)?,
        sha256: row.try_get(9).map_err(decode_err)?,
        created_at: row.try_get(10).map_err(decode_err)?,
        expires_at: row.try_get(11).map_err(decode_err)?,
        deleted_at: row.try_get(12).map_err(decode_err)?,
    })
}

fn booth_view_from_row(row: &Row, actor: &str, access: CollaborationAccess) -> Result<BoothAssetPublicView, PgRwError> {
    let author: String = row.try_get(2).map_err(decode_err)?;
    Ok(BoothAssetPublicView {
        id: row.try_get(0).map_err(decode_err)?,
        work_id: row.try_get(1).map_err(decode_err)?,
        can_delete: author == actor || access.manage_members,
        author_user_id: author,
        name: row.try_get(3).map_err(decode_err)?,
        booth_id: row.try_get(4).map_err(decode_err)?,
        duration_ms: row.try_get(5).map_err(decode_err)?,
        content_type: row.try_get(6).map_err(decode_err)?,
        byte_length: row.try_get(7).map_err(decode_err)?,
        sha256: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
        deleted_at: row.try_get(10).map_err(decode_err)?,
    })
}

fn private_obj_from_row(row: &Row, offset: usize) -> Result<PrivateObjectRef, PgRwError> {
    Ok(PrivateObjectRef {
        provider_id: row.try_get(offset).map_err(decode_err)?,
        purpose: row.try_get(offset + 1).map_err(decode_err)?,
        digest: row.try_get(offset + 2).map_err(decode_err)?,
        object_path: row.try_get(offset + 3).map_err(decode_err)?,
        content_type: row.try_get(offset + 4).map_err(decode_err)?,
        byte_length: row.try_get(offset + 5).map_err(decode_err)?,
    })
}

async fn check_work_access_ro(client: &PgRwClient<'_>, actor: &str, work_id: &str) -> Result<CollaborationAccess, PgRwError> {
    let row = client.query_opt(SELECT_WORK_ACCESS_RO_SQL, &[&work_id, &actor]).await.map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let role: Option<String> = row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = row.try_get(2).map_err(decode_err)?;
    let user_status: String = row.try_get(3).map_err(decode_err)?;
    let access = resolve_collaboration_access(actor, &owner, role.as_deref(), status.as_deref());
    if user_status != "active" || !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(access)
}

/// 외부 객체 업로드 전 비잠금으로 활성·미삭제·미병합 계정, 미삭제 작품, `comment` 권한을 확인한다.
pub fn check_comment_access_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = check_work_access_ro(&client, &actor, &wid).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            Ok(())
        })
    })
}

async fn lock_work_access_tx(tx: &deadpool_postgres::Transaction<'_>, actor: &str, work_id: &str) -> Result<CollaborationAccess, PgRwError> {
    let user = tx.query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor]).await.map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    if user.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let work = tx.query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    let owner: String = work.try_get(0).map_err(decode_err)?;
    let mem = tx.query_opt(LOCK_COLLAB_FOR_SHARE_SQL, &[&work_id, &actor]).await.map_err(map_graph_pg_error)?;
    let (role, status) = match mem {
        Some(r) => (Some(r.try_get::<_, String>(0).map_err(decode_err)?), Some(r.try_get::<_, String>(1).map_err(decode_err)?)),
        None => (None, None),
    };
    let access = resolve_collaboration_access(actor, &owner, role.as_deref(), status.as_deref());
    if !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(access)
}

pub fn list_voice_notes(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    review_id: &str,
    revision_id: &str,
    root_graph_hash: &str,
) -> Result<Vec<VoiceNotePublicView>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(revision_id, MAX_IDENTIFIER_CHARS)?;
    let hash = require_sha256_hex(root_graph_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = check_work_access_ro(&client, &actor, &wid).await?;
            let rows = client.query(LIST_VOICE_NOTES_RO_SQL, &[&wid, &rid, &rev_id, &hash]).await.map_err(map_graph_pg_error)?;
            rows.iter().map(|r| voice_view_from_row(r, &actor, access)).collect()
        })
    })
}

pub fn read_voice_note_object_for_download(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    note_id: &str,
) -> Result<PrivateObjectRef, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let nid = require_id(note_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_work_access_ro(&client, &actor, &wid).await?;
            let row = client.query_opt(SELECT_VOICE_NOTE_OBJECT_INTERNAL_SQL, &[&nid, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            private_obj_from_row(&row, 1)
        })
    })
}

pub fn create_voice_note(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateVoiceNoteInput,
) -> Result<(VoiceNotePublicView, bool), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let note_id = require_id(&input.note_id, MAX_IDENTIFIER_CHARS)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let root_hash = require_sha256_hex(&input.root_graph_hash)?;
    let title = require_bounded_text(&input.title, 1, 160)?;
    let transcript = require_bounded_text(&input.transcript, 1, 4_000)?;
    let sha = require_sha256_hex(&input.sha256)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    if !VOICE_NOTE_CONTENT_TYPES.contains(&input.content_type.as_str())
        || !(1..=MAX_VOICE_DURATION_MS).contains(&input.duration_ms)
        || !(1..=MAX_AUDIO_BYTES).contains(&input.byte_length)
        || !(1..=MAX_VOICE_RETENTION_DAYS).contains(&input.retention_days)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_object_reference(&input.object_reference, &input.content_type, input.byte_length, &sha)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_work_access_tx(tx, &actor, &wid).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(CHECK_VOICE_NOTE_OP_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? {
                let prev_id: String = prev.try_get(0).map_err(decode_err)?;
                let prev_hash: String = prev.try_get(1).map_err(decode_err)?;
                if prev_hash != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 음성 메모로 이미 처리됐어요."));
                }
                let row = tx.query_opt(GET_VOICE_NOTE_RO_SQL, &[&prev_id, &wid]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
                return Ok((voice_view_from_row(&row, &actor, access)?, true));
            }
            let row = tx.query_opt(
                INSERT_VOICE_NOTE_SQL,
                &[
                    &note_id, &wid, &rid, &rev_id, &root_hash, &input.subject, &actor, &title,
                    &transcript, &input.duration_ms, &input.content_type, &input.byte_length, &sha,
                    &input.object_reference, &req_hash, &op_id, &input.retention_days,
                ],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_conflict", "음성 메모를 저장하지 못했어요."))?;
            Ok((voice_view_from_row(&row, &actor, access)?, false))
        })
    })
}

pub fn soft_delete_voice_note(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    note_id: &str,
    expected_sha256: &str,
    operation_id: &str,
) -> Result<SoftDeleteAssetOutcome, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let nid = require_id(note_id, MAX_IDENTIFIER_CHARS)?;
    let expected = require_sha256_hex(expected_sha256)?;
    let op_id = require_id(operation_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_work_access_tx(tx, &actor, &wid).await?;
            let row = tx.query_opt(LOCK_VOICE_NOTE_FOR_DELETE_SQL, &[&nid, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let author: String = row.try_get(0).map_err(decode_err)?;
            let sha: String = row.try_get(1).map_err(decode_err)?;
            let existing_deleted_at: Option<String> = row.try_get(2).map_err(decode_err)?;
            let del_op: Option<String> = row.try_get(3).map_err(decode_err)?;
            if author != actor && !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if sha != expected {
                return Err(conflict("studio_conflict", "음성 메모 지문이 일치하지 않아요."));
            }
            let obj = private_obj_from_row(&row, 4)?;
            let (deleted_at, replayed) = if let Some(prev_at) = existing_deleted_at {
                if del_op.as_deref() != Some(op_id.as_str()) {
                    return Err(conflict("studio_conflict", "이미 삭제된 음성 메모예요."));
                }
                (prev_at, true)
            } else {
                let d = tx.query_opt(SOFT_DELETE_VOICE_NOTE_SQL, &[&nid, &wid, &op_id]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| conflict("studio_conflict", "음성 메모를 삭제하지 못했어요."))?;
                (d.try_get(0).map_err(decode_err)?, false)
            };
            let refs: i64 = tx.query_opt(
                COUNT_ACTIVE_VOICE_OBJECT_REFS_SQL,
                &[&obj.provider_id, &obj.purpose, &obj.digest, &obj.object_path],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_invariant_violation", "참조 수를 확인하지 못했어요."))?
            .try_get(0).map_err(decode_err)?;
            Ok(SoftDeleteAssetOutcome { deleted_at, object: obj, delete_object: refs == 0, replayed })
        })
    })
}

/// 만료된 음성 메모를 `FOR UPDATE SKIP LOCKED`로 경합 없이 선점하고 소프트 삭제한다.
pub fn claim_expired_voice_notes(
    pool: &PgRwPool,
    limit: i64,
) -> Result<Vec<ClaimedExpiredVoiceNote>, PgRwError> {
    let capped = limit.clamp(1, MAX_EXPIRY_CLAIM_LIMIT);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let rows = tx.query(CLAIM_EXPIRED_VOICE_NOTES_SQL, &[&capped]).await.map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                let note_id: String = row.try_get(0).map_err(decode_err)?;
                let obj = private_obj_from_row(row, 1)?;
                tx.execute(SOFT_DELETE_EXPIRED_VOICE_NOTE_SQL, &[&note_id]).await.map_err(map_graph_pg_error)?;
                let refs: i64 = tx.query_opt(
                    COUNT_ACTIVE_VOICE_OBJECT_REFS_SQL,
                    &[&obj.provider_id, &obj.purpose, &obj.digest, &obj.object_path],
                ).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "참조 수를 확인하지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
                out.push(ClaimedExpiredVoiceNote { note_id, object: obj, delete_object: refs == 0 });
            }
            Ok(out)
        })
    })
}

pub fn list_booth_assets(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<Vec<BoothAssetPublicView>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = check_work_access_ro(&client, &actor, &wid).await?;
            let rows = client.query(LIST_BOOTH_ASSETS_RO_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            rows.iter().map(|r| booth_view_from_row(r, &actor, access)).collect()
        })
    })
}

pub fn read_booth_asset_object_for_download(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
) -> Result<PrivateObjectRef, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = require_id(asset_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_work_access_ro(&client, &actor, &wid).await?;
            let row = client.query_opt(SELECT_BOOTH_ASSET_OBJECT_INTERNAL_SQL, &[&aid, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            private_obj_from_row(&row, 1)
        })
    })
}

pub fn create_booth_asset(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateBoothAssetInput,
) -> Result<(BoothAssetPublicView, bool), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let asset_id = require_id(&input.asset_id, MAX_IDENTIFIER_CHARS)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let name = require_bounded_text(&input.name, 1, 160)?;
    let booth_id = require_bounded_text(&input.booth_id, 1, 160)?;
    let sha = require_sha256_hex(&input.sha256)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    if input.content_type != BOOTH_ASSET_CONTENT_TYPE
        || !(1..=MAX_BOOTH_DURATION_MS).contains(&input.duration_ms)
        || !(1..=MAX_AUDIO_BYTES).contains(&input.byte_length)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_object_reference(&input.object_reference, &input.content_type, input.byte_length, &sha)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_work_access_tx(tx, &actor, &wid).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(CHECK_BOOTH_ASSET_OP_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? {
                let prev_id: String = prev.try_get(0).map_err(decode_err)?;
                let prev_hash: String = prev.try_get(1).map_err(decode_err)?;
                if prev_hash != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 녹음 파일로 이미 처리됐어요."));
                }
                let row = tx.query_opt(GET_BOOTH_ASSET_RO_SQL, &[&prev_id, &wid]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
                return Ok((booth_view_from_row(&row, &actor, access)?, true));
            }
            let row = tx.query_opt(
                INSERT_BOOTH_ASSET_SQL,
                &[
                    &asset_id, &wid, &actor, &name, &booth_id, &input.duration_ms,
                    &input.content_type, &input.byte_length, &sha, &input.object_reference,
                    &req_hash, &op_id,
                ],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_conflict", "녹음 부스 에셋을 저장하지 못했어요."))?;
            Ok((booth_view_from_row(&row, &actor, access)?, false))
        })
    })
}

pub fn soft_delete_booth_asset(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    expected_sha256: &str,
    operation_id: &str,
) -> Result<SoftDeleteAssetOutcome, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = require_id(asset_id, MAX_IDENTIFIER_CHARS)?;
    let expected = require_sha256_hex(expected_sha256)?;
    let op_id = require_id(operation_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_work_access_tx(tx, &actor, &wid).await?;
            let row = tx.query_opt(LOCK_BOOTH_ASSET_FOR_DELETE_SQL, &[&aid, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let author: String = row.try_get(0).map_err(decode_err)?;
            let sha: String = row.try_get(1).map_err(decode_err)?;
            let existing_deleted_at: Option<String> = row.try_get(2).map_err(decode_err)?;
            let del_op: Option<String> = row.try_get(3).map_err(decode_err)?;
            if author != actor && !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if sha != expected {
                return Err(conflict("studio_conflict", "녹음 파일 지문이 일치하지 않아요."));
            }
            let obj = private_obj_from_row(&row, 4)?;
            let (deleted_at, replayed) = if let Some(prev_at) = existing_deleted_at {
                if del_op.as_deref() != Some(op_id.as_str()) {
                    return Err(conflict("studio_conflict", "이미 삭제된 녹음 파일이에요."));
                }
                (prev_at, true)
            } else {
                let d = tx.query_opt(SOFT_DELETE_BOOTH_ASSET_SQL, &[&aid, &wid, &op_id]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| conflict("studio_conflict", "녹음 파일을 삭제하지 못했어요."))?;
                (d.try_get(0).map_err(decode_err)?, false)
            };
            let refs: i64 = tx.query_opt(
                COUNT_ACTIVE_BOOTH_OBJECT_REFS_SQL,
                &[&obj.provider_id, &obj.purpose, &obj.digest, &obj.object_path],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_invariant_violation", "참조 수를 확인하지 못했어요."))?
            .try_get(0).map_err(decode_err)?;
            Ok(SoftDeleteAssetOutcome { deleted_at, object: obj, delete_object: refs == 0, replayed })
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
    fn enforces_rls_skip_locked_secret_omission_and_no_ddl() {
        assert!(CLAIM_EXPIRED_VOICE_NOTES_SQL.contains("FOR UPDATE SKIP LOCKED"));
        let ro_sql = [
            (SELECT_WORK_ACCESS_RO_SQL, 2),
            (LIST_VOICE_NOTES_RO_SQL, 4),
            (GET_VOICE_NOTE_RO_SQL, 2),
            (LIST_BOOTH_ASSETS_RO_SQL, 1),
            (GET_BOOTH_ASSET_RO_SQL, 2),
        ];
        for (sql, n) in ro_sql {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let secrets = [
            "objectReference",
            "objectPath",
            "providerId",
            "requestHash",
            "operationId",
            "deleteOperationId",
        ];
        for public_sql in [
            LIST_VOICE_NOTES_RO_SQL,
            GET_VOICE_NOTE_RO_SQL,
            LIST_BOOTH_ASSETS_RO_SQL,
            GET_BOOTH_ASSET_RO_SQL,
            INSERT_VOICE_NOTE_SQL,
            INSERT_BOOTH_ASSET_SQL,
        ] {
            assert_no_secret_projection(public_sql, &secrets);
        }
        for (sql, n) in [
            (CLAIM_EXPIRED_VOICE_NOTES_SQL, 1),
            (COUNT_ACTIVE_VOICE_OBJECT_REFS_SQL, 4),
            (COUNT_ACTIVE_BOOTH_OBJECT_REFS_SQL, 4),
            (INSERT_VOICE_NOTE_SQL, 17),
            (SOFT_DELETE_VOICE_NOTE_SQL, 3),
            (SOFT_DELETE_EXPIRED_VOICE_NOTE_SQL, 1),
            (INSERT_BOOTH_ASSET_SQL, 12),
            (SOFT_DELETE_BOOTH_ASSET_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let obj = PrivateObjectRef {
            provider_id: "r2-private-secret".into(),
            purpose: "derived".into(),
            digest: "sha256:abc".into(),
            object_path: "tenant/secret/voice.webm".into(),
            content_type: "audio/webm".into(),
            byte_length: 128,
        };
        let dbg = format!("{obj:?}");
        assert!(!dbg.contains("r2-private-secret"));
        assert!(!dbg.contains("tenant/secret/voice.webm"));
        assert!(dbg.contains("<redacted>"));
    }
}
