#![forbid(unsafe_code)]
//! `0099` 원고 스냅샷/버전 공유 및 `approved_cut_comparison` (`with_client` +
//! `IsolationLevel::RepeatableRead` RO 트랜잭션).
//! `0087`+`0168` 고정 검수 공유·피드백·결정 API는 `pinned_shares`에서 재수출한다.

use std::fmt;

use serde::{Deserialize, Serialize};
use tokio_postgres::{IsolationLevel, Row};

pub use super::pinned_shares::{
    append_pinned_decision, append_pinned_feedback, create_pinned_share,
    find_pinned_share_by_op_ro, get_pinned_share_by_id_ro, list_pinned_shares,
    list_public_showcase_shares, resolve_pinned_share_by_public_id_ro, resolve_pinned_share_ro,
    revoke_pinned_share, CreatePinnedShareInput, PinnedShareRecord, MAX_PINNED_ENTRIES_PER_MINUTE,
    MAX_PINNED_ENTRIES_PER_SHARE, MAX_PINNED_ENTRY_BYTES, MAX_PINNED_SHARES_ACTIVE,
    MAX_PINNED_SHARES_TOTAL, MAX_PINNED_SNAPSHOT_BYTES,
};
use super::access_and_core::{check_artifact_access_ro, lock_work_graph_tx};
use super::{
    assert_generic_artifact_id, conflict, decode_err, map_graph_pg_error, require_bounded_text,
    require_id, require_sha256_hex, require_timestamptz_text, require_user_401, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG, STATEMENT_TIMEOUT_LOCAL_SQL,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_MANUSCRIPT_SNAPSHOTS_PER_ARTIFACT: i64 = 60;
const SHARE_PERMISSIONS: [&str; 3] = ["view", "comment", "edit"];

// 0099 비잠금 읽기 SQL (tokenHash/passwordHash 공개 투영 금지).
const LIST_SNAPSHOTS_RO_SQL: &str =
    r#"SELECT id::text, "artifactId"::text, name::text, memo::text, "revisionId"::text, "rootGraphHash"::text, "revisionKind"::text, "revisionMessage"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_manuscript_snapshot WHERE "artifactId" = $1::text ORDER BY "createdAt" ASC, id ASC"#;
const LIST_VERSION_SHARES_RO_SQL: &str =
    r#"SELECT s.id::text, s."artifactId"::text, s."snapshotId"::text, sn.name::text, s."tokenSuffix"::text, s.permission::text, s.watermark, (s."passwordHash" IS NOT NULL), s."createdBy"::text, to_char((s."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_manuscript_version_share s JOIN studio_manuscript_snapshot sn ON sn.id = s."snapshotId" WHERE s."artifactId" = $1::text ORDER BY s."createdAt" DESC, s.id DESC"#;
const RESOLVE_VERSION_SHARE_AUTH_RO_SQL: &str =
    r#"SELECT s.id::text, s."artifactId"::text, s."snapshotId"::text, sn.name::text, s."tokenSuffix"::text, s.permission::text, s.watermark, s."passwordHash"::text, s."revokedAt" IS NOT NULL, COALESCE(s."expiresAt" <= statement_timestamp(), false), p.id::text, p."workId"::text, a.title::text, w.title::text, sn."revisionId"::text, sn."rootGraphHash"::text FROM studio_manuscript_version_share s JOIN studio_manuscript_snapshot sn ON sn.id = s."snapshotId" JOIN studio_artifact a ON a.id = s."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" WHERE s."tokenHash" = $1::text AND w."deletedAt" IS NULL LIMIT 1"#;
const RESOLVE_WORK_BY_ARTIFACT_RO_SQL: &str =
    r#"SELECT p."workId"::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE a.id = $1::text LIMIT 1"#;
pub(crate) const SELECT_SHARE_WORK_ACCESS_RO_SQL: &str =
    r#"SELECT w."userId"::text, m.role::text, m.status::text, u.status::text FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

// 0099 쓰기 SQL.
const SELECT_REV_AUTHORITATIVE_SQL: &str =
    r#"SELECT id::text, kind::text, "rootGraphHash"::text, message::text FROM studio_revision WHERE id = $1::text AND "artifactId" = $2::text LIMIT 1"#;
const COUNT_SNAPSHOTS_SQL: &str =
    r#"SELECT count(*)::bigint FROM studio_manuscript_snapshot WHERE "artifactId" = $1::text"#;
const INSERT_SNAPSHOT_SQL: &str =
    r#"INSERT INTO studio_manuscript_snapshot (id, "artifactId", name, memo, "revisionId", "rootGraphHash", "revisionKind", "revisionMessage", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text::timestamptz) RETURNING id::text, "artifactId"::text, name::text, memo::text, "revisionId"::text, "rootGraphHash"::text, "revisionKind"::text, "revisionMessage"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_SNAPSHOT_MEMO_SQL: &str =
    r#"UPDATE studio_manuscript_snapshot SET memo = $3::text WHERE id = $1::text AND "artifactId" = $2::text RETURNING id::text, "artifactId"::text, name::text, memo::text, "revisionId"::text, "rootGraphHash"::text, "revisionKind"::text, "revisionMessage"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_SNAPSHOT_NAME_SQL: &str =
    r#"SELECT name::text FROM studio_manuscript_snapshot WHERE id = $1::text AND "artifactId" = $2::text LIMIT 1"#;
const INSERT_VERSION_SHARE_SQL: &str =
    r#"INSERT INTO studio_manuscript_version_share (id, "snapshotId", "artifactId", "tokenHash", "tokenSuffix", permission, watermark, "passwordHash", "createdBy", "createdAt", "expiresAt", "revokedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::boolean, $8::text, $9::text, $10::text::timestamptz, NULLIF($11::text, '')::timestamptz, NULL) RETURNING id::text, "artifactId"::text, "snapshotId"::text, "tokenSuffix"::text, permission::text, watermark, ("passwordHash" IS NOT NULL), "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const REVOKE_VERSION_SHARE_SQL: &str =
    r#"UPDATE studio_manuscript_version_share s SET "revokedAt" = COALESCE(s."revokedAt", statement_timestamp()) FROM studio_manuscript_snapshot sn WHERE sn.id = s."snapshotId" AND s.id = $1::text AND s."artifactId" = $2::text RETURNING s.id::text, s."artifactId"::text, s."snapshotId"::text, sn.name::text, s."tokenSuffix"::text, s.permission::text, s.watermark, (s."passwordHash" IS NOT NULL), s."createdBy"::text, to_char((s."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

// `approved_cut_comparison` REPEATABLE READ READ ONLY 스냅샷 조회 SQL (비잠금).
const SELECT_APPROVED_CUT_PIN_RO_SQL: &str =
    r#"SELECT r.id::text, r."artifactId"::text, r."revisionId"::text, r.status::text, to_char((r."decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), v."rootGraphHash"::text, v.kind::text, a."projectId"::text, p."workId"::text FROM studio_review r JOIN studio_revision v ON v.id = r."revisionId" JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE r.id = $1::text AND r."artifactId" = $2::text AND a."projectId" = $3::text AND p."workId" = $4::text LIMIT 1"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManuscriptSnapshotRecord {
    pub id: String,
    pub artifact_id: String,
    pub name: String,
    pub memo: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub revision_kind: String,
    pub revision_message: Option<String>,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManuscriptVersionShareRecord {
    pub id: String,
    pub artifact_id: String,
    pub snapshot_id: String,
    pub snapshot_name: String,
    pub token_suffix: String,
    pub permission: String,
    pub watermark: bool,
    pub has_password: bool,
    pub created_by: String,
    pub created_at: String,
    pub expires_at: Option<String>,
    pub revoked_at: Option<String>,
}

/// 비밀번호 검증기 해시는 `Debug` 출력에서 가리고 직렬화하지 않는다.
pub struct VersionShareAuthChallenge {
    pub share_id: String,
    pub artifact_id: String,
    pub snapshot_id: String,
    pub snapshot_name: String,
    pub project_id: String,
    pub work_id: String,
    pub artifact_title: String,
    pub work_title: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub permission: String,
    pub watermark: bool,
    pub revoked: bool,
    pub expired: bool,
    pub password_verifier_hash: Option<String>,
}

impl fmt::Debug for VersionShareAuthChallenge {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("VersionShareAuthChallenge")
            .field("share_id", &self.share_id)
            .field("artifact_id", &self.artifact_id)
            .field("has_password", &self.password_verifier_hash.is_some())
            .field("password_verifier_hash", &"<redacted>")
            .finish()
    }
}

pub struct CreateManuscriptSnapshotInput {
    pub artifact_id: String,
    pub snapshot_id: String,
    pub revision_id: String,
    pub name: String,
    pub memo: String,
    pub created_at: String,
}

pub struct CreateVersionShareInput {
    pub id: String,
    pub artifact_id: String,
    pub snapshot_id: String,
    pub token_hash: String,
    pub token_suffix: String,
    pub permission: String,
    pub watermark: bool,
    pub password_hash: Option<String>,
    pub created_at: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedCutSubject {
    pub work_id: String,
    pub project_id: String,
    pub artifact_id: String,
    pub review_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedCutPin {
    pub review_id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub status: String,
    pub decided_at: Option<String>,
    pub root_graph_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedCutSnapshotPair {
    pub approved: ApprovedCutPin,
    pub current: ApprovedCutPin,
}

fn snapshot_from_row(row: &Row) -> Result<ManuscriptSnapshotRecord, PgRwError> {
    Ok(ManuscriptSnapshotRecord {
        id: row.try_get(0).map_err(decode_err)?,
        artifact_id: row.try_get(1).map_err(decode_err)?,
        name: row.try_get(2).map_err(decode_err)?,
        memo: row.try_get(3).map_err(decode_err)?,
        revision_id: row.try_get(4).map_err(decode_err)?,
        root_graph_hash: row.try_get(5).map_err(decode_err)?,
        revision_kind: row.try_get(6).map_err(decode_err)?,
        revision_message: row.try_get(7).map_err(decode_err)?,
        created_by: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
    })
}

fn version_share_from_row(row: &Row) -> Result<ManuscriptVersionShareRecord, PgRwError> {
    Ok(ManuscriptVersionShareRecord {
        id: row.try_get(0).map_err(decode_err)?,
        artifact_id: row.try_get(1).map_err(decode_err)?,
        snapshot_id: row.try_get(2).map_err(decode_err)?,
        snapshot_name: row.try_get(3).map_err(decode_err)?,
        token_suffix: row.try_get(4).map_err(decode_err)?,
        permission: row.try_get(5).map_err(decode_err)?,
        watermark: row.try_get(6).map_err(decode_err)?,
        has_password: row.try_get(7).map_err(decode_err)?,
        created_by: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
        expires_at: row.try_get(10).map_err(decode_err)?,
        revoked_at: row.try_get(11).map_err(decode_err)?,
    })
}

pub fn list_manuscript_snapshots(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
) -> Result<Vec<ManuscriptSnapshotRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client.query(LIST_SNAPSHOTS_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?;
            rows.iter().map(snapshot_from_row).collect()
        })
    })
}

pub fn create_manuscript_snapshot(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateManuscriptSnapshotInput,
) -> Result<ManuscriptSnapshotRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let sid = require_id(&input.snapshot_id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let clean_name = require_bounded_text(&input.name, 1, 120)?;
    let clean_memo = require_bounded_text(&input.memo, 0, 500)?;
    let ts = require_timestamptz_text(&input.created_at)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx.query_opt(RESOLVE_WORK_BY_ARTIFACT_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let total: i64 = tx.query_opt(COUNT_SNAPSHOTS_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "스냅샷 개수를 확인하지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
            if total >= MAX_MANUSCRIPT_SNAPSHOTS_PER_ARTIFACT {
                return Err(conflict("studio_snapshot_limit", "스냅샷은 아티팩트당 60개까지 만들 수 있어요."));
            }
            let rev = tx.query_opt(SELECT_REV_AUTHORITATIVE_SQL, &[&rid, &aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let rev_kind: String = rev.try_get(1).map_err(decode_err)?;
            let root_hash: String = rev.try_get(2).map_err(decode_err)?;
            let rev_msg: Option<String> = rev.try_get(3).map_err(decode_err)?;
            let inserted = tx.query_opt(
                INSERT_SNAPSHOT_SQL,
                &[&sid, &aid, &clean_name, &clean_memo, &rid, &root_hash, &rev_kind, &rev_msg, &actor, &ts],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            snapshot_from_row(&inserted)
        })
    })
}

pub fn update_manuscript_snapshot_memo(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    snapshot_id: &str,
    memo: &str,
) -> Result<ManuscriptSnapshotRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(snapshot_id, MAX_IDENTIFIER_CHARS)?;
    let clean_memo = require_bounded_text(memo, 0, 500)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx.query_opt(RESOLVE_WORK_BY_ARTIFACT_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let updated = tx.query_opt(UPDATE_SNAPSHOT_MEMO_SQL, &[&sid, &aid, &clean_memo]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            snapshot_from_row(&updated)
        })
    })
}

pub fn list_version_shares(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
) -> Result<Vec<ManuscriptVersionShareRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client.query(LIST_VERSION_SHARES_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?;
            rows.iter().map(version_share_from_row).collect()
        })
    })
}

pub fn create_version_share(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateVersionShareInput,
) -> Result<ManuscriptVersionShareRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let id = require_id(&input.id, MAX_IDENTIFIER_CHARS)?;
    let aid = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(&input.snapshot_id, MAX_IDENTIFIER_CHARS)?;
    let token_hash = require_sha256_hex(&input.token_hash)?;
    let suffix = require_bounded_text(&input.token_suffix, 1, 8)?;
    if !SHARE_PERMISSIONS.contains(&input.permission.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let created_at = require_timestamptz_text(&input.created_at)?;
    let expires_at = match input.expires_at.as_deref() {
        Some(v) => require_timestamptz_text(v)?,
        None => String::new(),
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx.query_opt(RESOLVE_WORK_BY_ARTIFACT_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let snap_name: String = tx.query_opt(SELECT_SNAPSHOT_NAME_SQL, &[&sid, &aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?
                .try_get(0).map_err(decode_err)?;
            let row = tx.query_opt(
                INSERT_VERSION_SHARE_SQL,
                &[&id, &sid, &aid, &token_hash, &suffix, &input.permission, &input.watermark, &input.password_hash, &actor, &created_at, &expires_at],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_conflict", "공유 링크를 저장하지 못했어요."))?;
            Ok(ManuscriptVersionShareRecord {
                id: row.try_get(0).map_err(decode_err)?,
                artifact_id: row.try_get(1).map_err(decode_err)?,
                snapshot_id: row.try_get(2).map_err(decode_err)?,
                snapshot_name: snap_name,
                token_suffix: row.try_get(3).map_err(decode_err)?,
                permission: row.try_get(4).map_err(decode_err)?,
                watermark: row.try_get(5).map_err(decode_err)?,
                has_password: row.try_get(6).map_err(decode_err)?,
                created_by: row.try_get(7).map_err(decode_err)?,
                created_at: row.try_get(8).map_err(decode_err)?,
                expires_at: row.try_get(9).map_err(decode_err)?,
                revoked_at: row.try_get(10).map_err(decode_err)?,
            })
        })
    })
}

pub fn revoke_version_share(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    share_id: &str,
) -> Result<ManuscriptVersionShareRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(share_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx.query_opt(RESOLVE_WORK_BY_ARTIFACT_RO_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let row = tx.query_opt(REVOKE_VERSION_SHARE_SQL, &[&sid, &aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            version_share_from_row(&row)
        })
    })
}

/// 서버 인증 계층 전용 토큰 해석(`password_verifier_hash`를 HTTP 응답에 직렬화하지 않는다).
pub fn resolve_version_share_for_auth(
    pool: &PgRwPool,
    token_hash: &str,
) -> Result<Option<VersionShareAuthChallenge>, PgRwError> {
    let hash = require_sha256_hex(token_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(RESOLVE_VERSION_SHARE_AUTH_RO_SQL, &[&hash]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            Ok(Some(VersionShareAuthChallenge {
                share_id: row.try_get(0).map_err(decode_err)?,
                artifact_id: row.try_get(1).map_err(decode_err)?,
                snapshot_id: row.try_get(2).map_err(decode_err)?,
                snapshot_name: row.try_get(3).map_err(decode_err)?,
                permission: row.try_get(5).map_err(decode_err)?,
                watermark: row.try_get(6).map_err(decode_err)?,
                password_verifier_hash: row.try_get(7).map_err(decode_err)?,
                revoked: row.try_get(8).map_err(decode_err)?,
                expired: row.try_get(9).map_err(decode_err)?,
                project_id: row.try_get(10).map_err(decode_err)?,
                work_id: row.try_get(11).map_err(decode_err)?,
                artifact_title: row.try_get(12).map_err(decode_err)?,
                work_title: row.try_get(13).map_err(decode_err)?,
                revision_id: row.try_get(14).map_err(decode_err)?,
                root_graph_hash: row.try_get(15).map_err(decode_err)?,
            }))
        })
    })
}

/// 두 고정본의 권한·승인 상태를 **동일 `REPEATABLE READ READ ONLY` 스냅샷**에서 비잠금으로 읽는다.
pub fn read_approved_cut_snapshot_pair(
    pool: &PgRwPool,
    actor_id: &str,
    approved: ApprovedCutSubject,
    current: ApprovedCutSubject,
) -> Result<ApprovedCutSnapshotPair, PgRwError> {
    let actor = require_user_401(actor_id)?;
    if approved.work_id != current.work_id
        || approved.project_id != current.project_id
        || approved.review_id == current.review_id
    {
        return Err(conflict(
            "studio_approved_cut_comparison_unavailable",
            "같은 작품·프로젝트의 서로 다른 검수 고정본이 필요해요.",
        ));
    }
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = client
            .build_transaction()
            .isolation_level(IsolationLevel::RepeatableRead)
            .read_only(true)
            .start()
            .await
            .map_err(map_graph_pg_error)?;
        if uses_tx_pooler {
            tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL).await.map_err(map_graph_pg_error)?;
        }
        let acc = tx
            .query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&approved.work_id, &actor])
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
        let owner: String = acc.try_get(0).map_err(decode_err)?;
        let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
        let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
        let user_status: String = acc.try_get(3).map_err(decode_err)?;
        if user_status != "active"
            || !super::resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref()).view
        {
            let _ = tx.rollback().await;
            return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
        }
        let before = tx
            .query_opt(
                SELECT_APPROVED_CUT_PIN_RO_SQL,
                &[&approved.review_id, &approved.artifact_id, &approved.project_id, &approved.work_id],
            )
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
        let b_status: String = before.try_get(3).map_err(decode_err)?;
        let b_decided: Option<String> = before.try_get(4).map_err(decode_err)?;
        let b_kind: String = before.try_get(6).map_err(decode_err)?;
        if b_status != "approved" || b_decided.is_none() || b_kind != "review-snapshot" {
            let _ = tx.rollback().await;
            return Err(conflict(
                "studio_approved_cut_comparison_unavailable",
                "기준 검수가 승인된 고정본이 아니에요.",
            ));
        }
        let after = tx
            .query_opt(
                SELECT_APPROVED_CUT_PIN_RO_SQL,
                &[&current.review_id, &current.artifact_id, &current.project_id, &current.work_id],
            )
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
        if after.try_get::<_, String>(6).map_err(decode_err)? != "review-snapshot" {
            let _ = tx.rollback().await;
            return Err(conflict(
                "studio_approved_cut_comparison_unavailable",
                "비교 대상이 검수 고정본이 아니에요.",
            ));
        }
        let pair = ApprovedCutSnapshotPair {
            approved: ApprovedCutPin {
                review_id: before.try_get(0).map_err(decode_err)?,
                artifact_id: before.try_get(1).map_err(decode_err)?,
                revision_id: before.try_get(2).map_err(decode_err)?,
                status: b_status,
                decided_at: b_decided,
                root_graph_hash: before.try_get(5).map_err(decode_err)?,
            },
            current: ApprovedCutPin {
                review_id: after.try_get(0).map_err(decode_err)?,
                artifact_id: after.try_get(1).map_err(decode_err)?,
                revision_id: after.try_get(2).map_err(decode_err)?,
                status: after.try_get(3).map_err(decode_err)?,
                decided_at: after.try_get(4).map_err(decode_err)?,
                root_graph_hash: after.try_get(5).map_err(decode_err)?,
            },
        };
        tx.commit().await.map_err(map_graph_pg_error)?;
        Ok(pair)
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
    fn enforces_version_share_secret_omission_and_repeatable_read_ro() {
        for (sql, n) in [
            (LIST_SNAPSHOTS_RO_SQL, 1),
            (LIST_VERSION_SHARES_RO_SQL, 1),
            (RESOLVE_VERSION_SHARE_AUTH_RO_SQL, 1),
            (RESOLVE_WORK_BY_ARTIFACT_RO_SQL, 1),
            (SELECT_SHARE_WORK_ACCESS_RO_SQL, 2),
            (SELECT_APPROVED_CUT_PIN_RO_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_secret_projection(LIST_VERSION_SHARES_RO_SQL, &["tokenHash"]);
        assert_no_secret_projection(INSERT_VERSION_SHARE_SQL, &["tokenHash"]);
        assert_no_secret_projection(REVOKE_VERSION_SHARE_SQL, &["tokenHash"]);
        for (sql, n) in [
            (INSERT_SNAPSHOT_SQL, 10),
            (UPDATE_SNAPSHOT_MEMO_SQL, 3),
            (INSERT_VERSION_SHARE_SQL, 11),
            (REVOKE_VERSION_SHARE_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let challenge = VersionShareAuthChallenge {
            share_id: "s1".into(),
            artifact_id: "a1".into(),
            snapshot_id: "sn1".into(),
            snapshot_name: "v1".into(),
            project_id: "p1".into(),
            work_id: "w1".into(),
            artifact_title: "t".into(),
            work_title: "wt".into(),
            revision_id: "r1".into(),
            root_graph_hash: "0".repeat(64),
            permission: "view".into(),
            watermark: false,
            revoked: false,
            expired: false,
            password_verifier_hash: Some("scrypt$secret$digest".into()),
        };
        let dbg = format!("{challenge:?}");
        assert!(!dbg.contains("scrypt$secret$digest"));
        assert!(dbg.contains("<redacted>"));
    }
}
