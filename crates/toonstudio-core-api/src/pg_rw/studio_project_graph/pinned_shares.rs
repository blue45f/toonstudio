#![forbid(unsafe_code)]
//! `0087`+`0168` 고정 검수 공유(`studio_pinned_review_{share,feedback,decision}`) 저장소.
//! `shares` 모듈이 공개 API로 재수출한다. 불변 트리거(`P0001`)는 `map_graph_pg_error`가 매핑한다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use super::access_and_core::lock_work_graph_tx;
use super::shares::SELECT_SHARE_WORK_ACCESS_RO_SQL;
use super::{
    conflict, decode_err, json_byte_len, map_graph_pg_error, require_id, require_optional_id,
    require_sha256_hex, require_timestamptz_text, require_user_401, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_PINNED_SHARES_TOTAL: i64 = 1_000;
pub const MAX_PINNED_SHARES_ACTIVE: i64 = 50;
pub const MAX_PINNED_ENTRIES_PER_SHARE: i64 = 100;
pub const MAX_PINNED_ENTRIES_PER_MINUTE: i64 = 10;
pub const MAX_PINNED_SNAPSHOT_BYTES: usize = 128_000;
pub const MAX_PINNED_ENTRY_BYTES: usize = 24_000;

const LIST_PINNED_SHARES_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, "reviewId"::text, "createdBy"::text, snapshot, "snapshotHash"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_pinned_review_share WHERE "workId" = $1::text AND ($2::text IS NULL OR id > $2::text) ORDER BY id ASC LIMIT 26"#;
const GET_PINNED_SHARE_BY_TOKEN_RO_SQL: &str =
    r#"SELECT s.id::text, s."workId"::text, s."reviewId"::text, s."createdBy"::text, s.snapshot, s."snapshotHash"::text, to_char((s."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE(s."expiresAt" <= statement_timestamp(), false) FROM studio_pinned_review_share s JOIN creator_work w ON w.id = s."workId" AND w."deletedAt" IS NULL WHERE s."tokenHash" = $1::text LIMIT 1"#;
const GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL: &str =
    r#"SELECT s.id::text, s."workId"::text, s."reviewId"::text, s."createdBy"::text, s.snapshot, s."snapshotHash"::text, to_char((s."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((s."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE(s."expiresAt" <= statement_timestamp(), false) FROM studio_pinned_review_share s JOIN creator_work w ON w.id = s."workId" AND w."deletedAt" IS NULL WHERE s.id = $1::text AND s.snapshot->'input'->>'purpose' = 'showcase' LIMIT 1"#;
const GET_PINNED_SHARE_FOR_OWNER_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, "reviewId"::text, "createdBy"::text, snapshot, "snapshotHash"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_pinned_review_share WHERE id = $1::text AND "workId" = $2::text LIMIT 1"#;
const CHECK_PINNED_SUPERSEDED_RO_SQL: &str =
    r#"SELECT 1 FROM studio_pinned_review_share WHERE "workId" = $1::text AND "reviewId" = $2::text AND id <> $3::text AND "createdAt" > $4::text::timestamptz LIMIT 1"#;
const CHECK_PINNED_SUPERSEDED_BY_ID_SQL: &str =
    r#"SELECT 1 FROM studio_pinned_review_share cur JOIN studio_pinned_review_share newer ON newer."workId" = cur."workId" AND newer."reviewId" = cur."reviewId" AND newer.id <> cur.id AND newer."createdAt" > cur."createdAt" WHERE cur.id = $1::text LIMIT 1"#;
const LIST_PUBLIC_SHOWCASE_RO_SQL: &str =
    r#"SELECT s.id::text, s.snapshot->'input'->>'title', to_char((s."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_pinned_review_share s JOIN creator_work w ON w.id = s."workId" AND w."deletedAt" IS NULL WHERE s.snapshot->'input'->>'purpose' = 'showcase' AND s."revokedAt" IS NULL AND s."expiresAt" > statement_timestamp() AND ($1::text IS NULL OR s.id > $1::text) ORDER BY s.id ASC LIMIT 11"#;

const CHECK_PINNED_OP_SQL: &str =
    r#"SELECT id::text, "workId"::text, "requestHash"::text FROM studio_pinned_review_share WHERE "createdBy" = $1::text AND "operationId" = $2::text LIMIT 1"#;
const COUNT_PINNED_SHARES_SQL: &str =
    r#"SELECT count(*)::bigint, count(*) FILTER (WHERE "revokedAt" IS NULL AND "expiresAt" > statement_timestamp())::bigint FROM studio_pinned_review_share WHERE "workId" = $1::text"#;
const INSERT_PINNED_SHARE_SQL: &str =
    r#"INSERT INTO studio_pinned_review_share (id, "workId", "reviewId", "createdBy", "operationId", "requestHash", "tokenHash", snapshot, "snapshotHash", "createdAt", "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, $9::text, $10::text::timestamptz, $11::text::timestamptz)"#;
const REVOKE_PINNED_SHARE_SQL: &str =
    r#"UPDATE studio_pinned_review_share SET "revokedAt" = GREATEST(statement_timestamp(), "createdAt") WHERE id = $1::text AND "workId" = $2::text AND "revokedAt" IS NULL RETURNING to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_PINNED_SHARE_BY_TOKEN_SQL: &str =
    r#"SELECT s.id::text, s."workId"::text, s."reviewId"::text, s.snapshot, s."revokedAt" IS NOT NULL, COALESCE(s."expiresAt" <= statement_timestamp(), false) FROM studio_pinned_review_share s JOIN creator_work w ON w.id = s."workId" AND w."deletedAt" IS NULL WHERE s."tokenHash" = $1::text FOR UPDATE OF s"#;
const SELECT_PINNED_FEEDBACK_BY_ID_SQL: &str =
    r#"SELECT "requestHash"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_pinned_review_feedback WHERE "shareId" = $1::text AND id = $2::text LIMIT 1"#;
const COUNT_PINNED_FEEDBACK_QUOTA_SQL: &str =
    r#"SELECT count(*)::bigint, count(*) FILTER (WHERE "createdAt" >= statement_timestamp() - interval '1 minute')::bigint FROM studio_pinned_review_feedback WHERE "shareId" = $1::text"#;
const INSERT_PINNED_FEEDBACK_SQL: &str =
    r#"INSERT INTO studio_pinned_review_feedback ("shareId", id, "requestHash", content, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::jsonb, statement_timestamp()) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_PINNED_DECISION_BY_ID_SQL: &str =
    r#"SELECT "requestHash"::text, "revisionFingerprint"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_pinned_review_decision WHERE "shareId" = $1::text AND id = $2::text LIMIT 1"#;
const COUNT_PINNED_DECISION_QUOTA_SQL: &str =
    r#"SELECT count(*)::bigint, count(*) FILTER (WHERE "createdAt" >= statement_timestamp() - interval '1 minute')::bigint FROM studio_pinned_review_decision WHERE "shareId" = $1::text"#;
const INSERT_PINNED_DECISION_SQL: &str =
    r#"INSERT INTO studio_pinned_review_decision ("shareId", id, "requestHash", content, "revisionFingerprint", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::jsonb, $5::text, statement_timestamp()) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedShareRecord {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub created_by: String,
    pub snapshot: Value,
    pub snapshot_hash: String,
    pub created_at: String,
    pub expires_at: String,
    pub revoked_at: Option<String>,
}

pub struct CreatePinnedShareInput {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub operation_id: String,
    pub request_hash: String,
    pub token_hash: String,
    pub snapshot: Value,
    pub snapshot_hash: String,
    pub created_at: String,
    pub expires_at: String,
}

fn pinned_from_row(row: &Row) -> Result<PinnedShareRecord, PgRwError> {
    Ok(PinnedShareRecord {
        id: row.try_get(0).map_err(decode_err)?,
        work_id: row.try_get(1).map_err(decode_err)?,
        review_id: row.try_get(2).map_err(decode_err)?,
        created_by: row.try_get(3).map_err(decode_err)?,
        snapshot: row.try_get(4).map_err(decode_err)?,
        snapshot_hash: row.try_get(5).map_err(decode_err)?,
        created_at: row.try_get(6).map_err(decode_err)?,
        expires_at: row.try_get(7).map_err(decode_err)?,
        revoked_at: row.try_get(8).map_err(decode_err)?,
    })
}

fn validate_existing_pinned_op(
    prev_work: &str,
    prev_hash: &str,
    expected_work: &str,
    expected_hash: &str,
) -> Result<(), PgRwError> {
    if prev_work != expected_work || prev_hash != expected_hash {
        return Err(conflict(
            "studio_idempotency_conflict",
            "같은 요청 ID가 다른 내용으로 이미 처리됐어요.",
        ));
    }
    Ok(())
}

pub fn find_pinned_share_by_op_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    operation_id: &str,
    request_hash: &str,
) -> Result<Option<PinnedShareRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let op_id = require_id(operation_id, MAX_IDENTIFIER_CHARS)?;
    let req_hash = require_sha256_hex(request_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client
                .query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&wid, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !super::resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref())
                    .manage_members
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let Some(prev) = client
                .query_opt(CHECK_PINNED_OP_SQL, &[&actor, &op_id])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(None);
            };
            let prev_id: String = prev.try_get(0).map_err(decode_err)?;
            let prev_work: String = prev.try_get(1).map_err(decode_err)?;
            let prev_hash: String = prev.try_get(2).map_err(decode_err)?;
            validate_existing_pinned_op(&prev_work, &prev_hash, &wid, &req_hash)?;
            let Some(row) = client
                .query_opt(GET_PINNED_SHARE_FOR_OWNER_RO_SQL, &[&prev_id, &wid])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(None);
            };
            pinned_from_row(&row).map(Some)
        })
    })
}

pub fn create_pinned_share(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreatePinnedShareInput,
) -> Result<bool, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let id = require_id(&input.id, MAX_IDENTIFIER_CHARS)?;
    let work_id = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let review_id = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let token_hash = require_sha256_hex(&input.token_hash)?;
    let snap_hash = require_sha256_hex(&input.snapshot_hash)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let expires_at = require_timestamptz_text(&input.expires_at)?;
    if !input.snapshot.is_object() || json_byte_len(&input.snapshot) > MAX_PINNED_SNAPSHOT_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked = lock_work_graph_tx(tx, &actor, &work_id).await?;
            if !locked.access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(CHECK_PINNED_OP_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? {
                let prev_work: String = prev.try_get(1).map_err(decode_err)?;
                let prev_hash: String = prev.try_get(2).map_err(decode_err)?;
                validate_existing_pinned_op(&prev_work, &prev_hash, &work_id, &req_hash)?;
                return Ok(true);
            }
            let counts = tx.query_opt(COUNT_PINNED_SHARES_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "공유 한도를 확인하지 못했어요."))?;
            let total: i64 = counts.try_get(0).map_err(decode_err)?;
            let active: i64 = counts.try_get(1).map_err(decode_err)?;
            if total >= MAX_PINNED_SHARES_TOTAL || active >= MAX_PINNED_SHARES_ACTIVE {
                return Err(conflict("studio_share_quota", "공유 링크 발급 한도를 초과했어요."));
            }
            tx.execute(
                INSERT_PINNED_SHARE_SQL,
                &[&id, &work_id, &review_id, &actor, &op_id, &req_hash, &token_hash, &input.snapshot, &snap_hash, &created_at, &expires_at],
            ).await.map_err(map_graph_pg_error)?;
            Ok(false)
        })
    })
}

pub fn list_pinned_shares(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    cursor: Option<&str>,
) -> Result<(Vec<PinnedShareRecord>, Option<String>), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let cur = require_optional_id(cursor, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client.query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&wid, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !super::resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref()).manage_members
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rows = client.query(LIST_PINNED_SHARES_RO_SQL, &[&wid, &cur]).await.map_err(map_graph_pg_error)?;
            let has_more = rows.len() > 25;
            let mut items = Vec::with_capacity(rows.len().min(25));
            for row in rows.iter().take(25) {
                items.push(pinned_from_row(row)?);
            }
            let next_cursor = if has_more { items.last().map(|r| r.id.clone()) } else { None };
            Ok((items, next_cursor))
        })
    })
}

pub type ShowcaseShareItem = (String, Option<String>, String);
pub type ShowcaseSharePage = (Vec<ShowcaseShareItem>, Option<String>);

pub fn list_public_showcase_shares(
    pool: &PgRwPool,
    cursor: Option<&str>,
) -> Result<ShowcaseSharePage, PgRwError> {
    let cur = require_optional_id(cursor, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUBLIC_SHOWCASE_RO_SQL, &[&cur]).await.map_err(map_graph_pg_error)?;
            let has_more = rows.len() > 10;
            let mut items = Vec::with_capacity(rows.len().min(10));
            for row in rows.iter().take(10) {
                items.push((
                    row.try_get::<_, String>(0).map_err(decode_err)?,
                    row.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    row.try_get::<_, String>(2).map_err(decode_err)?,
                ));
            }
            let next = if has_more { items.last().map(|i| i.0.clone()) } else { None };
            Ok((items, next))
        })
    })
}

pub fn revoke_pinned_share(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    share_id: &str,
) -> Result<Option<String>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(share_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked = lock_work_graph_tx(tx, &actor, &wid).await?;
            if !locked.access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let row = tx.query_opt(REVOKE_PINNED_SHARE_SQL, &[&sid, &wid]).await.map_err(map_graph_pg_error)?;
            match row {
                Some(r) => r.try_get(0).map_err(decode_err).map(Some),
                None => Ok(None),
            }
        })
    })
}

pub fn get_pinned_share_by_id_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    share_id: &str,
) -> Result<Option<PinnedShareRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(share_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client
                .query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&wid, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !super::resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref())
                    .manage_members
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let Some(row) = client
                .query_opt(GET_PINNED_SHARE_FOR_OWNER_RO_SQL, &[&sid, &wid])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(None);
            };
            pinned_from_row(&row).map(Some)
        })
    })
}

pub fn resolve_pinned_share_ro(
    pool: &PgRwPool,
    token_hash: &str,
) -> Result<Option<(PinnedShareRecord, bool, bool)>, PgRwError> {
    let hash = require_sha256_hex(token_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(GET_PINNED_SHARE_BY_TOKEN_RO_SQL, &[&hash]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            let record = pinned_from_row(&row)?;
            let expired: bool = row.try_get(9).map_err(decode_err)?;
            let latest_only = record
                .snapshot
                .get("input")
                .and_then(|v| v.get("versionPolicy"))
                .and_then(Value::as_str)
                == Some("latest-only");
            let superseded = if latest_only {
                client
                    .query_opt(CHECK_PINNED_SUPERSEDED_RO_SQL, &[&record.work_id, &record.review_id, &record.id, &record.created_at])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some()
            } else {
                false
            };
            Ok(Some((record, expired, superseded)))
        })
    })
}

pub fn resolve_pinned_share_by_public_id_ro(
    pool: &PgRwPool,
    public_id: &str,
) -> Result<Option<(PinnedShareRecord, bool, bool)>, PgRwError> {
    let pid = require_id(public_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL, &[&pid])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(None);
            };
            let record = pinned_from_row(&row)?;
            let is_showcase = record
                .snapshot
                .get("input")
                .and_then(|v| v.get("purpose"))
                .and_then(Value::as_str)
                == Some("showcase");
            if !is_showcase {
                return Ok(None);
            }
            let expired: bool = row.try_get(9).map_err(decode_err)?;
            let superseded = if is_latest_only_snapshot(&record.snapshot) {
                client
                    .query_opt(
                        CHECK_PINNED_SUPERSEDED_RO_SQL,
                        &[&record.work_id, &record.review_id, &record.id, &record.created_at],
                    )
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some()
            } else {
                false
            };
            Ok(Some((record, expired, superseded)))
        })
    })
}

fn is_latest_only_snapshot(snapshot: &Value) -> bool {
    snapshot
        .get("input")
        .and_then(|v| v.get("versionPolicy"))
        .and_then(Value::as_str)
        == Some("latest-only")
}

fn snapshot_has_page_ordinal(snapshot: &Value, ordinal: u64) -> bool {
    snapshot
        .get("pages")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            arr.iter()
                .any(|p| p.get("ordinal").and_then(Value::as_u64) == Some(ordinal))
        })
}

pub fn append_pinned_feedback(
    pool: &PgRwPool,
    token_hash: &str,
    entry_id: &str,
    request_hash: &str,
    content: Value,
) -> Result<(String, bool), PgRwError> {
    let t_hash = require_sha256_hex(token_hash)?;
    let eid = require_id(entry_id, MAX_IDENTIFIER_CHARS)?;
    let r_hash = require_sha256_hex(request_hash)?;
    if !content.is_object() || json_byte_len(&content) > MAX_PINNED_ENTRY_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let share = tx.query_opt(LOCK_PINNED_SHARE_BY_TOKEN_SQL, &[&t_hash]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            if share.try_get::<_, bool>(4).map_err(decode_err)? || share.try_get::<_, bool>(5).map_err(decode_err)? {
                return Err(conflict("studio_share_inactive", "만료됐거나 회수된 공유 링크예요."));
            }
            let sid: String = share.try_get(0).map_err(decode_err)?;
            let snapshot: Value = share.try_get(3).map_err(decode_err)?;
            if is_latest_only_snapshot(&snapshot)
                && tx
                    .query_opt(CHECK_PINNED_SUPERSEDED_BY_ID_SQL, &[&sid])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some()
            {
                return Err(conflict("studio_share_superseded", "새 공유본으로 대체된 링크예요."));
            }
            let input = snapshot.get("input").unwrap_or(&Value::Null);
            let Some(page_ordinal) = content.get("pageOrdinal").and_then(Value::as_u64) else {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            };
            if input.get("role").and_then(Value::as_str) != Some("commenter")
                || input.get("purpose").and_then(Value::as_str) == Some("showcase")
                || !snapshot_has_page_ordinal(&snapshot, page_ordinal)
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(SELECT_PINNED_FEEDBACK_BY_ID_SQL, &[&sid, &eid]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != r_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 의견 ID가 다른 내용으로 이미 등록됐어요."));
                }
                return Ok((prev.try_get(1).map_err(decode_err)?, true));
            }
            let q = tx.query_opt(COUNT_PINNED_FEEDBACK_QUOTA_SQL, &[&sid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "의견 한도를 확인하지 못했어요."))?;
            if q.try_get::<_, i64>(0).map_err(decode_err)? >= MAX_PINNED_ENTRIES_PER_SHARE
                || q.try_get::<_, i64>(1).map_err(decode_err)? >= MAX_PINNED_ENTRIES_PER_MINUTE
            {
                return Err(PgRwError::RateLimited("잠시 뒤 다시 의견을 남겨 주세요.".to_string()));
            }
            let created = tx.query_opt(INSERT_PINNED_FEEDBACK_SQL, &[&sid, &eid, &r_hash, &content]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_conflict", "의견을 저장하지 못했어요."))?;
            Ok((created.try_get(0).map_err(decode_err)?, false))
        })
    })
}

pub fn append_pinned_decision(
    pool: &PgRwPool,
    token_hash: &str,
    entry_id: &str,
    request_hash: &str,
    revision_fingerprint: &str,
    content: Value,
) -> Result<(String, bool), PgRwError> {
    let t_hash = require_sha256_hex(token_hash)?;
    let eid = require_id(entry_id, MAX_IDENTIFIER_CHARS)?;
    let r_hash = require_sha256_hex(request_hash)?;
    let fp = require_sha256_hex(revision_fingerprint)?;
    if !content.is_object() || json_byte_len(&content) > MAX_PINNED_ENTRY_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let share = tx.query_opt(LOCK_PINNED_SHARE_BY_TOKEN_SQL, &[&t_hash]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            if share.try_get::<_, bool>(4).map_err(decode_err)? || share.try_get::<_, bool>(5).map_err(decode_err)? {
                return Err(conflict("studio_share_inactive", "만료됐거나 회수된 공유 링크예요."));
            }
            let sid: String = share.try_get(0).map_err(decode_err)?;
            let snapshot: Value = share.try_get(3).map_err(decode_err)?;
            if is_latest_only_snapshot(&snapshot)
                && tx
                    .query_opt(CHECK_PINNED_SUPERSEDED_BY_ID_SQL, &[&sid])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some()
            {
                return Err(conflict("studio_share_superseded", "새 공유본으로 대체된 링크예요."));
            }
            let input = snapshot.get("input").unwrap_or(&Value::Null);
            if input.get("role").and_then(Value::as_str) != Some("commenter")
                || input.get("purpose").and_then(Value::as_str) == Some("showcase")
                || input.get("guestDecision").and_then(Value::as_str) != Some("approve-or-request-changes")
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let expected_fp = input
                .get("subject")
                .and_then(|s| s.get("rootGraphHash"))
                .and_then(Value::as_str);
            if expected_fp != Some(fp.as_str()) {
                return Err(conflict(
                    "studio_pinned_share_invalid_source",
                    "결정 대상 리비전 지문이 공유본과 일치하지 않아요.",
                ));
            }
            if let Some(prev) = tx.query_opt(SELECT_PINNED_DECISION_BY_ID_SQL, &[&sid, &eid]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != r_hash
                    || prev.try_get::<_, String>(1).map_err(decode_err)? != fp
                {
                    return Err(conflict("studio_idempotency_conflict", "같은 결정 ID가 다른 내용으로 이미 등록됐어요."));
                }
                return Ok((prev.try_get(2).map_err(decode_err)?, true));
            }
            let q = tx.query_opt(COUNT_PINNED_DECISION_QUOTA_SQL, &[&sid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "결정 한도를 확인하지 못했어요."))?;
            if q.try_get::<_, i64>(0).map_err(decode_err)? >= MAX_PINNED_ENTRIES_PER_SHARE
                || q.try_get::<_, i64>(1).map_err(decode_err)? >= MAX_PINNED_ENTRIES_PER_MINUTE
            {
                return Err(PgRwError::RateLimited("잠시 뒤 다시 결정을 남겨 주세요.".to_string()));
            }
            let created = tx.query_opt(INSERT_PINNED_DECISION_SQL, &[&sid, &eid, &r_hash, &content, &fp]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_conflict", "결정을 저장하지 못했어요."))?;
            Ok((created.try_get(0).map_err(decode_err)?, false))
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
    fn enforces_pinned_share_secret_omission_and_no_ddl() {
        for (sql, n) in [
            (LIST_PINNED_SHARES_RO_SQL, 2),
            (GET_PINNED_SHARE_BY_TOKEN_RO_SQL, 1),
            (GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL, 1),
            (GET_PINNED_SHARE_FOR_OWNER_RO_SQL, 2),
            (CHECK_PINNED_OP_SQL, 2),
            (CHECK_PINNED_SUPERSEDED_RO_SQL, 4),
            (CHECK_PINNED_SUPERSEDED_BY_ID_SQL, 1),
            (LIST_PUBLIC_SHOWCASE_RO_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(LIST_PUBLIC_SHOWCASE_RO_SQL.contains("snapshot->'input'->>'title'"));
        assert!(GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL.contains("snapshot->'input'->>'purpose' = 'showcase'"));
        for sql in [
            GET_PINNED_SHARE_BY_TOKEN_RO_SQL,
            GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL,
            LIST_PUBLIC_SHOWCASE_RO_SQL,
            LOCK_PINNED_SHARE_BY_TOKEN_SQL,
        ] {
            assert!(sql.contains(r#"JOIN creator_work w ON w.id = s."workId" AND w."deletedAt" IS NULL"#));
        }
        assert_no_secret_projection(LIST_PINNED_SHARES_RO_SQL, &["tokenHash", "passwordHash", "operationId", "requestHash"]);
        assert_no_secret_projection(GET_PINNED_SHARE_BY_TOKEN_RO_SQL, &["tokenHash", "passwordHash", "operationId", "requestHash"]);
        assert_no_secret_projection(GET_PINNED_SHARE_BY_PUBLIC_ID_RO_SQL, &["tokenHash", "passwordHash", "operationId", "requestHash"]);
        assert_no_secret_projection(GET_PINNED_SHARE_FOR_OWNER_RO_SQL, &["tokenHash", "passwordHash", "operationId", "requestHash"]);
        for (sql, n) in [
            (LOCK_PINNED_SHARE_BY_TOKEN_SQL, 1),
            (INSERT_PINNED_SHARE_SQL, 11),
            (REVOKE_PINNED_SHARE_SQL, 2),
            (INSERT_PINNED_FEEDBACK_SQL, 4),
            (INSERT_PINNED_DECISION_SQL, 5),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }

    #[test]
    fn validate_existing_pinned_op_replays_matching_and_conflicts_on_mismatch() {
        let h1 = "a".repeat(64);
        let h2 = "b".repeat(64);
        assert!(validate_existing_pinned_op("w1", &h1, "w1", &h1).is_ok());
        assert!(matches!(
            validate_existing_pinned_op("w2", &h1, "w1", &h1),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_idempotency_conflict"
        ));
        assert!(matches!(
            validate_existing_pinned_op("w1", &h2, "w1", &h1),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_idempotency_conflict"
        ));
    }
}
