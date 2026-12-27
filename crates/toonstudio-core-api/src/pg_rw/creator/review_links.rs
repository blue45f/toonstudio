#![forbid(unsafe_code)]
//! 외부 검토 링크(`creator_work_review_link`) 및 피드백(`creator_work_review_feedback`)
//! PostgreSQL 17 직접 R/W 저장소 (`0050`).
//!
//! - `tokenHash`는 어떠한 `SELECT`/`RETURNING` 투영에도 포함하지 않으며 SHA-256 해시로만 저장/조회한다.
//! - 잠금 순서: `"user" FOR SHARE`를 `creator_work FOR UPDATE`보다 먼저 획득한다.

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::creator::{
    clamp_limit, decode_err, lock_user_then_work_tx, map_creator_pg_error, normalize_bounded_text,
    normalize_id, normalize_non_empty_text, require_actor_id, require_iso8601_utc, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_REVIEW_LINK_PAGES: usize = 500;
pub const MAX_FEEDBACK_NAME_CHARS: usize = 120;
pub const MAX_FEEDBACK_BODY_CHARS: usize = 4_000;

const REVIEW_LINK_NOT_FOUND_MSG: &str = "유효한 검토 링크를 찾을 수 없어요.";

const INSERT_REVIEW_LINK_SQL: &str = r#"INSERT INTO public."creator_work_review_link" ("id", "workId", "tokenHash", "role", "pageIds", "watermark", "allowDownload", "expiresAt", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::bool, $7::bool, $8::text::timestamptz, $9::text, now(), now()) RETURNING "id"::text, "workId"::text, "role"::text, "pageIds", "watermark"::bool, "allowDownload"::bool, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_REVIEW_LINKS_CLIENT_SQL: &str = r#"SELECT rl."id"::text, rl."workId"::text, rl."role"::text, rl."pageIds", rl."watermark"::bool, rl."allowDownload"::bool, to_char((rl."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((rl."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), rl."createdBy"::text, to_char((rl."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_review_link" AS rl INNER JOIN public."creator_work" AS w ON w."id" = rl."workId" WHERE rl."workId" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL ORDER BY rl."createdAt" DESC LIMIT $3::int8"#;
const REVOKE_REVIEW_LINK_SQL: &str = r#"UPDATE public."creator_work_review_link" SET "revokedAt" = now(), "updatedAt" = now() WHERE "id" = $1::text AND "workId" = $2::text AND "revokedAt" IS NULL RETURNING "id"::text, to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const FIND_ACTIVE_REVIEW_LINK_BY_HASH_SQL: &str = r#"SELECT rl."id"::text, rl."workId"::text, rl."role"::text, rl."pageIds" FROM public."creator_work_review_link" AS rl INNER JOIN public."creator_work" AS w ON w."id" = rl."workId" WHERE rl."tokenHash" = $1::text AND rl."revokedAt" IS NULL AND rl."expiresAt" > now() AND w."deletedAt" IS NULL LIMIT 1"#;
const GET_EXTERNAL_REVIEW_BY_HASH_CLIENT_SQL: &str = r#"SELECT rl."id"::text, rl."workId"::text, rl."role"::text, rl."pageIds", rl."watermark"::bool, rl."allowDownload"::bool, to_char((rl."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (rl."revokedAt" IS NOT NULL), (rl."expiresAt" <= now()), w."title"::text, w."description"::text, w."cover"::text, w."pages", w."doc" FROM public."creator_work_review_link" AS rl INNER JOIN public."creator_work" AS w ON w."id" = rl."workId" WHERE rl."tokenHash" = $1::text AND w."deletedAt" IS NULL LIMIT 1"#;
const INSERT_REVIEW_FEEDBACK_SQL: &str = r#"INSERT INTO public."creator_work_review_feedback" ("id", "reviewLinkId", "kind", "reviewerName", "reviewerUserId", "anchor", "body", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text, now()) RETURNING "id"::text, "kind"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_REVIEW_FEEDBACK_CLIENT_SQL: &str = r#"SELECT f."id"::text, f."reviewLinkId"::text, f."kind"::text, f."reviewerName"::text, f."reviewerUserId"::text, f."anchor", f."body"::text, to_char((f."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_review_feedback" AS f INNER JOIN public."creator_work_review_link" AS rl ON rl."id" = f."reviewLinkId" INNER JOIN public."creator_work" AS w ON w."id" = rl."workId" WHERE rl."id" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL ORDER BY f."createdAt" ASC, f."id" ASC LIMIT $3::int8"#;

#[derive(Debug, Clone)]
pub struct CreateReviewLinkInput {
    pub work_id: String,
    pub role: String,
    pub page_ids: Value,
    pub watermark: bool,
    pub allow_download: bool,
    pub expires_at_iso: String,
}

#[derive(Debug, Clone)]
pub struct ReviewFeedbackInput {
    pub raw_token: String,
    pub kind: String,
    pub reviewer_name: String,
    pub reviewer_user_id: Option<String>,
    pub anchor: Option<Value>,
    pub body: String,
}

fn validate_feedback_anchor(anchor: Option<&Value>) -> Result<(), PgRwError> {
    let Some(val) = anchor else { return Ok(()); };
    let Some(obj) = val.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    let page_ok = obj.get("pageId").and_then(Value::as_str).is_some_and(|s| (1..=160).contains(&s.len()));
    let (has_x, has_y) = (obj.contains_key("x"), obj.contains_key("y"));
    let coords_ok = if !has_x && !has_y {
        true
    } else if has_x && has_y {
        obj.get("x").and_then(Value::as_f64).is_some_and(|n| n.is_finite() && (0.0..=1.0).contains(&n))
            && obj.get("y").and_then(Value::as_f64).is_some_and(|n| n.is_finite() && (0.0..=1.0).contains(&n))
    } else {
        false
    };
    if page_ok && coords_ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

pub fn create_review_link(pool: &PgRwPool, actor_id: &str, input: CreateReviewLinkInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let expires_at = require_iso8601_utc(&input.expires_at_iso, INVALID_INPUT_MSG)?;
    if !matches!(input.role.as_str(), "viewer" | "commenter")
        || input.page_ids.as_array().is_none_or(|a| a.len() > MAX_REVIEW_LINK_PAGES)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let link_id = random_uuid_v4();
    let raw_token = format!("{}{}", random_uuid_v4(), random_uuid_v4());
    let token_hash = sha256_hex(raw_token.as_bytes());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(INSERT_REVIEW_LINK_SQL, &[
                &link_id, &wid, &token_hash, &input.role, &input.page_ids,
                &input.watermark, &input.allow_download, &expires_at, &actor,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "role": r.try_get::<_, String>(2).map_err(decode_err)?,
                "pageIds": r.try_get::<_, Value>(3).map_err(decode_err)?,
                "watermark": r.try_get::<_, bool>(4).map_err(decode_err)?,
                "allowDownload": r.try_get::<_, bool>(5).map_err(decode_err)?,
                "expiresAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                "reviewToken": raw_token,
            }))
        })
    })
}

pub fn list_work_review_links(pool: &PgRwPool, actor_id: &str, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 30, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_REVIEW_LINKS_CLIENT_SQL, &[&wid, &actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "role": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "pageIds": r.try_get::<_, Value>(3).map_err(decode_err)?,
                    "watermark": r.try_get::<_, bool>(4).map_err(decode_err)?,
                    "allowDownload": r.try_get::<_, bool>(5).map_err(decode_err)?,
                    "expiresAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "revokedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                    "createdBy": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(9).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn revoke_review_link(pool: &PgRwPool, actor_id: &str, work_id: &str, link_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lid = normalize_id(link_id, MAX_ID_UTF16_LEN, REVIEW_LINK_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(r) = tx.query_opt(REVOKE_REVIEW_LINK_SQL, &[&lid, &wid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(REVIEW_LINK_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({ "id": r.try_get::<_, String>(0).map_err(decode_err)?, "revokedAt": r.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

#[derive(Debug, Clone)]
pub enum ExternalReviewLookup {
    Active(Value),
    NotFound,
    Revoked,
    Expired,
}

pub fn get_external_review_by_token(
    pool: &PgRwPool,
    raw_token: &str,
) -> Result<ExternalReviewLookup, PgRwError> {
    let trimmed = raw_token.trim();
    if trimmed.is_empty() {
        return Ok(ExternalReviewLookup::NotFound);
    }
    let token_hash = sha256_hex(trimmed.as_bytes());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client
                .query_opt(GET_EXTERNAL_REVIEW_BY_HASH_CLIENT_SQL, &[&token_hash])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(ExternalReviewLookup::NotFound);
            };
            if r.try_get::<_, bool>(7).map_err(decode_err)? {
                return Ok(ExternalReviewLookup::Revoked);
            }
            if r.try_get::<_, bool>(8).map_err(decode_err)? {
                return Ok(ExternalReviewLookup::Expired);
            }
            Ok(ExternalReviewLookup::Active(json!({
                "link": {
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "role": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "pageIds": r.try_get::<_, Value>(3).map_err(decode_err)?,
                    "watermark": r.try_get::<_, bool>(4).map_err(decode_err)?,
                    "allowDownload": r.try_get::<_, bool>(5).map_err(decode_err)?,
                    "expiresAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                },
                "work": {
                    "id": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(9).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(10).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(11).map_err(decode_err)?,
                    "pages": r.try_get::<_, Value>(12).map_err(decode_err)?,
                    "doc": r.try_get::<_, Value>(13).map_err(decode_err)?,
                },
            })))
        })
    })
}

pub fn submit_review_feedback(pool: &PgRwPool, input: ReviewFeedbackInput) -> Result<Value, PgRwError> {
    let reviewer_name = normalize_non_empty_text(&input.reviewer_name, MAX_FEEDBACK_NAME_CHARS, INVALID_INPUT_MSG)?;
    let body = normalize_bounded_text(&input.body, MAX_FEEDBACK_BODY_CHARS, INVALID_INPUT_MSG)?;
    if !matches!(input.kind.as_str(), "comment" | "approve" | "reject")
        || (input.kind != "approve" && body.is_empty())
        || input.raw_token.trim().is_empty()
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_feedback_anchor(input.anchor.as_ref())?;
    let token_hash = sha256_hex(input.raw_token.trim().as_bytes());
    let fid = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(link) = tx.query_opt(FIND_ACTIVE_REVIEW_LINK_BY_HASH_SQL, &[&token_hash]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(REVIEW_LINK_NOT_FOUND_MSG.to_string()));
            };
            if link.try_get::<_, String>(2).map_err(decode_err)? != "commenter" {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let link_id: String = link.try_get(0).map_err(decode_err)?;
            let r = tx.query_one(INSERT_REVIEW_FEEDBACK_SQL, &[&fid, &link_id, &input.kind, &reviewer_name, &input.reviewer_user_id, &input.anchor, &body]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "id": r.try_get::<_, String>(0).map_err(decode_err)?, "kind": r.try_get::<_, String>(1).map_err(decode_err)?, "createdAt": r.try_get::<_, String>(2).map_err(decode_err)? }))
        })
    })
}

pub fn list_review_feedback(pool: &PgRwPool, actor_id: &str, link_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lid = normalize_id(link_id, MAX_ID_UTF16_LEN, REVIEW_LINK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 100, 300);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_REVIEW_FEEDBACK_CLIENT_SQL, &[&lid, &actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "reviewLinkId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "kind": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "reviewerName": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "reviewerUserId": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                    "anchor": r.try_get::<_, Option<Value>>(5).map_err(decode_err)?,
                    "body": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 7] = [
        (INSERT_REVIEW_LINK_SQL, 9), (LIST_REVIEW_LINKS_CLIENT_SQL, 3),
        (REVOKE_REVIEW_LINK_SQL, 2), (FIND_ACTIVE_REVIEW_LINK_BY_HASH_SQL, 1),
        (GET_EXTERNAL_REVIEW_BY_HASH_CLIENT_SQL, 1),
        (INSERT_REVIEW_FEEDBACK_SQL, 7), (LIST_REVIEW_FEEDBACK_CLIENT_SQL, 3),
    ];

    #[test]
    fn enforces_zero_ddl_no_token_hash_projection_and_anchor_rules() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        assert_lock_free_read_sql(LIST_REVIEW_LINKS_CLIENT_SQL);
        assert_lock_free_read_sql(GET_EXTERNAL_REVIEW_BY_HASH_CLIENT_SQL);
        assert_lock_free_read_sql(LIST_REVIEW_FEEDBACK_CLIENT_SQL);
        assert_tz_utc_to_char(GET_EXTERNAL_REVIEW_BY_HASH_CLIENT_SQL, r#"rl."expiresAt""#);
        assert_tz_utc_to_char(LIST_REVIEW_LINKS_CLIENT_SQL, r#"rl."revokedAt""#);
        assert!(validate_feedback_anchor(Some(&json!({ "pageId": "p1", "x": 0.5, "y": 0.5 }))).is_ok());
        assert!(validate_feedback_anchor(Some(&json!({ "pageId": "p1", "x": 0.5 }))).is_err());
    }
}
