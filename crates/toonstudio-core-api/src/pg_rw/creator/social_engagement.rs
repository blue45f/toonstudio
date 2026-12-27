#![forbid(unsafe_code)]
//! `creator_series`, `creator_challenge`, `creator_follow`, `creator_work_like`,
//! `creator_work_bookmark`, `creator_work_comment`, `creator_work_comment_like`, `creator_work_report`
//! PostgreSQL 17 직접 R/W 저장소 (`0049`, `0065`, `0089`).
//!
//! - naive UTC: `creator_series.{createdAt,updatedAt}`, `creator_challenge.{startsAt,endsAt,createdAt}`,
//!   `creator_follow."createdAt"`, `creator_work_comment.{deletedAt,createdAt,updatedAt}`, `creator_work.{createdAt,updatedAt}`.
//! - `timestamptz`: `creator_work_bookmark."createdAt"`, `creator_work_comment_like."createdAt"`, `creator_work_report.{createdAt,resolvedAt}`.

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, map_creator_pg_error, normalize_bounded_text,
    normalize_id, normalize_non_empty_text, require_active_user_for_share_tx, require_actor_id,
    CONFLICT_MSG, ERR_CODE_CONSTRAINT_VIOLATION, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
    WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_COMMENT_TEXT_CHARS: usize = 2_000;
pub const MAX_SERIES_TITLE_CHARS: usize = 160;
pub const MAX_SERIES_DESC_CHARS: usize = 2_000;
pub const MAX_REPORT_DETAILS_CHARS: usize = 1_000;

const COMMENT_NOT_FOUND_MSG: &str = "댓글을 찾을 수 없어요.";
const SELF_FOLLOW_MSG: &str = "본인은 팔로우할 수 없어요.";

// naive UTC SQL
const INSERT_SERIES_SQL: &str = r#"INSERT INTO public."creator_series" ("id", "userId", "author", "avatar", "title", "description", "cover", "tags", "status", "showcaseEnabled", "hidden", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, $9::text, $10::bool, false, timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text, "status"::text, "showcaseEnabled"::bool, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_PUBLIC_SERIES_CLIENT_SQL: &str = r#"SELECT s."id"::text, s."userId"::text, COALESCE(u."name", s."author")::text, COALESCE(u."avatar", s."avatar")::text, s."title"::text, s."description"::text, s."cover"::text, s."tags", s."status"::text, s."showcaseEnabled"::bool, to_char(s."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(s."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_series" AS s LEFT JOIN public."user" AS u ON u."id" = s."userId" WHERE s."hidden" = false AND (u."id" IS NULL OR (u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL)) AND ($1::text = '' OR s."userId" = $1::text) ORDER BY s."updatedAt" DESC, s."id" DESC LIMIT $2::int8"#;
const LIST_CHALLENGES_CLIENT_SQL: &str = r#"SELECT "id"::text, "slug"::text, "title"::text, "theme"::text, to_char("startsAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("endsAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_challenge" ORDER BY "startsAt" DESC NULLS LAST, "createdAt" DESC LIMIT $1::int8"#;
const INSERT_FOLLOW_SQL: &str = r#"INSERT INTO public."creator_follow" ("followerId", "creatorId", "createdAt") VALUES ($1::text, $2::text, timezone('UTC', now())) ON CONFLICT ("followerId", "creatorId") DO NOTHING"#;
const DELETE_FOLLOW_SQL: &str = r#"DELETE FROM public."creator_follow" WHERE "followerId" = $1::text AND "creatorId" = $2::text"#;
const LIST_WORK_COMMENTS_CLIENT_SQL: &str = r#"SELECT c."id"::text, c."workId"::text, c."userId"::text, c."parentId"::text, c."text"::text, to_char(c."deletedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(c."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(c."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text, (SELECT count(*)::int8 FROM public."creator_work_comment_like" AS l WHERE l."commentId" = c."id") FROM public."creator_work_comment" AS c INNER JOIN public."creator_work" AS w ON w."id" = c."workId" LEFT JOIN public."user" AS u ON u."id" = c."userId" WHERE c."workId" = $1::text AND w."deletedAt" IS NULL AND c."hidden" = false AND c."deletedAt" IS NULL ORDER BY c."createdAt" ASC, c."id" ASC LIMIT $2::int8"#;
const CHECK_PARENT_COMMENT_SQL: &str = r#"SELECT "id"::text FROM public."creator_work_comment" WHERE "id" = $1::text AND "workId" = $2::text AND "deletedAt" IS NULL LIMIT 1"#;
const INSERT_WORK_COMMENT_SQL: &str = r#"INSERT INTO public."creator_work_comment" ("id", "workId", "userId", "parentId", "text", "hidden", "deletedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, false, NULL, timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text, "workId"::text, "parentId"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_WORK_COMMENT_SQL: &str = r#"UPDATE public."creator_work_comment" SET "text" = $4::text, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "workId" = $2::text AND "userId" = $3::text AND "hidden" = false AND "deletedAt" IS NULL RETURNING "id"::text, "workId"::text, "userId"::text, "parentId"::text, "text"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_UPDATED_COMMENT_META_SQL: &str = r#"SELECT u."name"::text, u."avatar"::text, (SELECT count(*)::int8 FROM public."creator_work_comment_like" AS l WHERE l."commentId" = $1::text) FROM public."user" AS u WHERE u."id" = $2::text LIMIT 1"#;
const SOFT_DELETE_WORK_COMMENT_SQL: &str = r#"UPDATE public."creator_work_comment" SET "deletedAt" = timezone('UTC', now()), "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "userId" = $2::text AND "workId" = $3::text AND "deletedAt" IS NULL RETURNING "id"::text, to_char("deletedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

// no-ts & timestamptz SQL
const INSERT_WORK_LIKE_SQL: &str = r#"INSERT INTO public."creator_work_like" ("userId", "workId") VALUES ($1::text, $2::text) ON CONFLICT ("userId", "workId") DO NOTHING"#;
const DELETE_WORK_LIKE_SQL: &str = r#"DELETE FROM public."creator_work_like" WHERE "userId" = $1::text AND "workId" = $2::text"#;
const INSERT_BOOKMARK_SQL: &str = r#"INSERT INTO public."creator_work_bookmark" ("userId", "workId", "createdAt") VALUES ($1::text, $2::text, now()) ON CONFLICT ("userId", "workId") DO NOTHING"#;
const DELETE_BOOKMARK_SQL: &str = r#"DELETE FROM public."creator_work_bookmark" WHERE "userId" = $1::text AND "workId" = $2::text"#;
const LIST_BOOKMARKS_CLIENT_SQL: &str = r#"SELECT b."workId"::text, to_char((b."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), w."title"::text, w."cover"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_bookmark" AS b INNER JOIN public."creator_work" AS w ON w."id" = b."workId" WHERE b."userId" = $1::text AND w."hidden" = false AND w."deletedAt" IS NULL ORDER BY b."createdAt" DESC LIMIT $2::int8"#;
const UPSERT_REPORT_SQL: &str = r#"INSERT INTO public."creator_work_report" ("workId", "reporterId", "reason", "details", "status", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'open', now()) ON CONFLICT ("workId", "reporterId") DO UPDATE SET "reason" = EXCLUDED."reason", "details" = EXCLUDED."details" WHERE public."creator_work_report"."status" = 'open' RETURNING "workId"::text, "status"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_COMMENT_LIKE_SQL: &str = r#"INSERT INTO public."creator_work_comment_like" ("commentId", "userId", "createdAt") VALUES ($1::text, $2::text, now()) ON CONFLICT ("commentId", "userId") DO NOTHING"#;
const DELETE_COMMENT_LIKE_SQL: &str = r#"DELETE FROM public."creator_work_comment_like" WHERE "commentId" = $1::text AND "userId" = $2::text"#;

#[derive(Debug, Clone)]
pub struct SeriesCreateInput {
    pub author: String,
    pub avatar: String,
    pub title: String,
    pub description: String,
    pub cover: String,
    pub tags: Value,
    pub status: String,
    pub showcase_enabled: bool,
}

pub fn is_valid_series_status(raw: &str) -> bool {
    matches!(raw, "ongoing" | "hiatus" | "completed")
}

pub fn is_valid_report_reason(raw: &str) -> bool {
    matches!(raw, "copyright" | "unsafe" | "spam" | "misleading" | "ai_disclosure" | "other")
}

pub fn create_series(pool: &PgRwPool, actor_id: &str, input: SeriesCreateInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let title = normalize_non_empty_text(&input.title, MAX_SERIES_TITLE_CHARS, INVALID_INPUT_MSG)?;
    let desc = normalize_bounded_text(&input.description, MAX_SERIES_DESC_CHARS, INVALID_INPUT_MSG)?;
    if !is_valid_series_status(&input.status) || !input.tags.is_array() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let sid = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let r = tx.query_one(INSERT_SERIES_SQL, &[
                &sid, &actor, &input.author, &input.avatar, &title, &desc, &input.cover,
                &input.tags, &input.status, &input.showcase_enabled,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "status": r.try_get::<_, String>(1).map_err(decode_err)?,
                "showcaseEnabled": r.try_get::<_, bool>(2).map_err(decode_err)?,
                "createdAt": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_public_series(pool: &PgRwPool, creator_user_id: Option<&str>, limit: Option<i64>) -> Result<Value, PgRwError> {
    let uid = creator_user_id.map(str::trim).unwrap_or("").to_string();
    let lim = clamp_limit(limit, 24, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUBLIC_SERIES_CLIENT_SQL, &[&uid, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "author": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "avatar": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "tags": r.try_get::<_, Value>(7).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(8).map_err(decode_err)?,
                    "showcaseEnabled": r.try_get::<_, bool>(9).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, Option<String>>(10).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, Option<String>>(11).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn list_challenges(pool: &PgRwPool, limit: Option<i64>) -> Result<Value, PgRwError> {
    let lim = clamp_limit(limit, 20, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_CHALLENGES_CLIENT_SQL, &[&lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "slug": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "theme": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "startsAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                    "endsAt": r.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn set_follow(pool: &PgRwPool, actor_id: &str, creator_id: &str, follow: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let target = normalize_id(creator_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if actor == target { return Err(PgRwError::BadRequest(SELF_FOLLOW_MSG.to_string())); }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let sql = if follow { INSERT_FOLLOW_SQL } else { DELETE_FOLLOW_SQL };
            tx.execute(sql, &[&actor, &target]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "creatorId": target, "following": follow }))
        })
    })
}

pub fn set_work_like(pool: &PgRwPool, actor_id: &str, work_id: &str, liked: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let sql = if liked { INSERT_WORK_LIKE_SQL } else { DELETE_WORK_LIKE_SQL };
            tx.execute(sql, &[&actor, &wid]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "liked": liked }))
        })
    })
}

pub fn set_work_bookmark(pool: &PgRwPool, actor_id: &str, work_id: &str, bookmarked: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let sql = if bookmarked { INSERT_BOOKMARK_SQL } else { DELETE_BOOKMARK_SQL };
            tx.execute(sql, &[&actor, &wid]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "bookmarked": bookmarked }))
        })
    })
}

pub fn list_my_bookmarks(pool: &PgRwPool, actor_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lim = clamp_limit(limit, 30, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_BOOKMARKS_CLIENT_SQL, &[&actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "bookmarkedAt": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "workCreatedAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn submit_work_report(pool: &PgRwPool, actor_id: &str, work_id: &str, reason: &str, details: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if !is_valid_report_reason(reason) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let clean_details = normalize_bounded_text(details, MAX_REPORT_DETAILS_CHARS, INVALID_INPUT_MSG)?;
    let reason_owned = reason.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(r) = tx.query_opt(UPSERT_REPORT_SQL, &[&wid, &actor, &reason_owned, &clean_details]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, CONFLICT_MSG));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "status": r.try_get::<_, String>(1).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(2).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_work_comments(pool: &PgRwPool, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 50, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_WORK_COMMENTS_CLIENT_SQL, &[&wid, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "userId": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "parentId": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                    "text": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "deletedAt": r.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "authorName": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "avatar": r.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                    "likeCount": r.try_get::<_, i64>(10).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn create_work_comment(pool: &PgRwPool, actor_id: &str, work_id: &str, parent_id: Option<&str>, text: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let clean_text = normalize_non_empty_text(text, MAX_COMMENT_TEXT_CHARS, INVALID_INPUT_MSG)?;
    let parent = parent_id.map(str::trim).filter(|s| !s.is_empty()).map(|raw| normalize_id(raw, MAX_ID_UTF16_LEN, COMMENT_NOT_FOUND_MSG)).transpose()?;
    let cid = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            if let Some(ref pid) = parent {
                if tx.query_opt(CHECK_PARENT_COMMENT_SQL, &[pid, &wid]).await.map_err(map_creator_pg_error)?.is_none() {
                    return Err(PgRwError::NotFound(COMMENT_NOT_FOUND_MSG.to_string()));
                }
            }
            let r = tx.query_one(INSERT_WORK_COMMENT_SQL, &[&cid, &wid, &actor, &parent, &clean_text]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "parentId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(3).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn update_work_comment(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    comment_id: &str,
    text: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let cid = normalize_id(comment_id, MAX_ID_UTF16_LEN, COMMENT_NOT_FOUND_MSG)?;
    let clean_text = normalize_non_empty_text(text, MAX_COMMENT_TEXT_CHARS, "댓글 내용을 입력해 주세요.")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = super::lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            let Some(r) = tx
                .query_opt(UPDATE_WORK_COMMENT_SQL, &[&cid, &wid, &locked_actor.user_id, &clean_text])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound("수정할 수 있는 댓글을 찾지 못했어요.".to_string()));
            };
            let meta = tx
                .query_opt(GET_UPDATED_COMMENT_META_SQL, &[&cid, &locked_actor.user_id])
                .await
                .map_err(map_creator_pg_error)?;
            let author_name = meta.as_ref().and_then(|m| m.try_get::<_, Option<String>>(0).ok().flatten());
            let avatar = meta.as_ref().and_then(|m| m.try_get::<_, Option<String>>(1).ok().flatten());
            let like_count = meta.as_ref().and_then(|m| m.try_get::<_, i64>(2).ok()).unwrap_or(0);
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "userId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "parentId": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                "text": r.try_get::<_, String>(4).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                "authorName": author_name,
                "avatar": avatar,
                "likeCount": like_count,
            }))
        })
    })
}

pub fn soft_delete_work_comment(pool: &PgRwPool, actor_id: &str, work_id: &str, comment_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let cid = normalize_id(comment_id, MAX_ID_UTF16_LEN, COMMENT_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(r) = tx.query_opt(SOFT_DELETE_WORK_COMMENT_SQL, &[&cid, &actor, &wid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(COMMENT_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({ "id": r.try_get::<_, String>(0).map_err(decode_err)?, "deletedAt": r.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

pub fn set_comment_like(pool: &PgRwPool, actor_id: &str, comment_id: &str, liked: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let cid = normalize_id(comment_id, MAX_ID_UTF16_LEN, COMMENT_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let sql = if liked { INSERT_COMMENT_LIKE_SQL } else { DELETE_COMMENT_LIKE_SQL };
            tx.execute(sql, &[&cid, &actor]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "commentId": cid, "liked": liked }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 19] = [
        (INSERT_SERIES_SQL, 10), (LIST_PUBLIC_SERIES_CLIENT_SQL, 2), (LIST_CHALLENGES_CLIENT_SQL, 1),
        (INSERT_FOLLOW_SQL, 2), (DELETE_FOLLOW_SQL, 2), (INSERT_WORK_LIKE_SQL, 2),
        (DELETE_WORK_LIKE_SQL, 2), (INSERT_BOOKMARK_SQL, 2), (DELETE_BOOKMARK_SQL, 2),
        (LIST_BOOKMARKS_CLIENT_SQL, 2), (UPSERT_REPORT_SQL, 4), (LIST_WORK_COMMENTS_CLIENT_SQL, 2),
        (CHECK_PARENT_COMMENT_SQL, 2), (INSERT_WORK_COMMENT_SQL, 5), (UPDATE_WORK_COMMENT_SQL, 4),
        (GET_UPDATED_COMMENT_META_SQL, 2), (SOFT_DELETE_WORK_COMMENT_SQL, 3),
        (INSERT_COMMENT_LIKE_SQL, 2), (DELETE_COMMENT_LIKE_SQL, 2),
    ];

    #[test]
    fn enforces_zero_ddl_and_naive_utc_vs_timestamptz() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            LIST_PUBLIC_SERIES_CLIENT_SQL, LIST_CHALLENGES_CLIENT_SQL,
            LIST_BOOKMARKS_CLIENT_SQL, LIST_WORK_COMMENTS_CLIENT_SQL, GET_UPDATED_COMMENT_META_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        for sql in [
            INSERT_SERIES_SQL, LIST_PUBLIC_SERIES_CLIENT_SQL, LIST_CHALLENGES_CLIENT_SQL,
            INSERT_FOLLOW_SQL, LIST_WORK_COMMENTS_CLIENT_SQL, INSERT_WORK_COMMENT_SQL,
            UPDATE_WORK_COMMENT_SQL, SOFT_DELETE_WORK_COMMENT_SQL,
        ] {
            assert_naive_utc_sql(sql);
        }
        assert_tz_utc_to_char(LIST_BOOKMARKS_CLIENT_SQL, r#"b."createdAt""#);
        assert!(LIST_BOOKMARKS_CLIENT_SQL.contains(r#"to_char(w."createdAt","#));
        assert_tz_utc_to_char(UPSERT_REPORT_SQL, r#""createdAt""#);
    }
}
