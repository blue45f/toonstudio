#![forbid(unsafe_code)]
//! 시리즈 상세/수정/삭제/예약 목록/통계 및 팔로잉 피드 PG17 직접 R/W 저장소 (`0049`, `0065`).
//!
//! - naive UTC: `creator_series.{createdAt,updatedAt}`, `creator_work.{createdAt,updatedAt}`, `creator_follow."createdAt"`.
//! - `timestamptz`: `creator_work."deletedAt"`, `creator_work_publication.{scheduledAt,publishedAt}`.
//! - 잠금 순서: `"user" FOR SHARE`를 `creator_series FOR UPDATE`보다 먼저 획득한다.

use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::creator::social_engagement::{
    is_valid_series_status, MAX_SERIES_DESC_CHARS, MAX_SERIES_TITLE_CHARS,
};
use crate::pg_rw::creator::{
    clamp_limit, decode_err, map_creator_pg_error, normalize_bounded_text, normalize_id,
    normalize_non_empty_text, optional_viewer_id, require_active_user_for_share_tx,
    require_actor_id, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const SERIES_NOT_FOUND_MSG: &str = "시리즈를 찾을 수 없어요.";
const SERIES_UPDATE_FORBIDDEN_MSG: &str = "시리즈를 만든 사람만 수정할 수 있어요.";
const SERIES_DELETE_FORBIDDEN_MSG: &str = "시리즈를 만든 사람만 삭제할 수 있어요.";
const QA_USER_ID_PREFIX: &str = "test-user-";

const SELECT_SERIES_DETAIL_SQL: &str = r#"SELECT s."id"::text, s."userId"::text, COALESCE(u."name", s."author")::text, COALESCE(u."avatar", s."avatar")::text, s."title"::text, s."description"::text, s."cover"::text, s."tags", s."status"::text, s."showcaseEnabled"::bool, s."hidden"::bool, to_char(s."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(s."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (SELECT count(*)::int8 FROM public."creator_work" AS ew WHERE ew."seriesId" = s."id" AND ew."status" = 'published' AND ew."hidden" = false AND ew."deletedAt" IS NULL), (SELECT COALESCE(sum(ew."views"), 0)::int8 FROM public."creator_work" AS ew WHERE ew."seriesId" = s."id" AND ew."status" = 'published' AND ew."hidden" = false AND ew."deletedAt" IS NULL), (SELECT count(*)::int8 FROM public."creator_work_like" AS l INNER JOIN public."creator_work" AS ew ON ew."id" = l."workId" WHERE ew."seriesId" = s."id" AND ew."status" = 'published' AND ew."hidden" = false AND ew."deletedAt" IS NULL AND COALESCE(l."userId", '') NOT LIKE 'test-user-%'), (SELECT to_char(max(ew."createdAt"), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS ew WHERE ew."seriesId" = s."id" AND ew."status" = 'published' AND ew."hidden" = false AND ew."deletedAt" IS NULL), (SELECT ew."cover"::text FROM public."creator_work" AS ew WHERE ew."seriesId" = s."id" AND ew."status" = 'published' AND ew."hidden" = false AND ew."deletedAt" IS NULL AND ew."cover" <> '' ORDER BY ew."episodeNo" ASC NULLS LAST, ew."createdAt" ASC LIMIT 1) FROM public."creator_series" AS s LEFT JOIN public."user" AS u ON u."id" = s."userId" WHERE s."id" = $1::text AND (u."id" IS NULL OR (u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL)) LIMIT 1"#;

const SELECT_SERIES_EPISODES_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."format"::text, w."status"::text, w."views"::int4, w."episodeNo"::int4, w."revision"::int4, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (SELECT count(*)::int8 FROM public."creator_work_like" AS l WHERE l."workId" = w."id" AND COALESCE(l."userId", '') NOT LIKE 'test-user-%') FROM public."creator_work" AS w LEFT JOIN public."creator_work_publication" AS p ON p."workId" = w."id" WHERE w."seriesId" = $1::text AND w."deletedAt" IS NULL AND ($2::bool OR (w."status" = 'published' AND w."hidden" = false AND ((p."id" IS NOT NULL AND p."state" = 'published' AND p."visibility" = 'public') OR (p."id" IS NULL AND COALESCE(w."doc"->'publication'->>'visibility', 'public') = 'public')))) ORDER BY w."episodeNo" ASC NULLS LAST, w."createdAt" ASC, w."id" ASC LIMIT 200"#;

const LOCK_SERIES_FOR_UPDATE_SQL: &str = r#"SELECT "userId"::text, "title"::text, "description"::text, "cover"::text, "tags", "status"::text, "showcaseEnabled"::bool FROM public."creator_series" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;

const UPDATE_SERIES_SQL: &str = r#"UPDATE public."creator_series" SET "title" = $2::text, "description" = $3::text, "cover" = $4::text, "tags" = $5::jsonb, "status" = $6::text, "showcaseEnabled" = $7::bool, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text"#;

const DETACH_SERIES_WORKS_SQL: &str = r#"UPDATE public."creator_work" SET "seriesId" = NULL, "episodeNo" = NULL WHERE "seriesId" = $1::text"#;
const DELETE_SERIES_SQL: &str = r#"DELETE FROM public."creator_series" WHERE "id" = $1::text"#;

const SELECT_OWNED_SERIES_SQL: &str = r#"SELECT "id"::text, "userId"::text, "status"::text FROM public."creator_series" WHERE "id" = $1::text LIMIT 1"#;

const LIST_RELEASE_SCHEDULED_PUBS_SQL: &str = r#"SELECT p."workId"::text, p."releaseId"::text, r."releaseNo"::int4, w."episodeNo"::int4, w."title"::text, to_char((p."scheduledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), p."visibility"::text, p."canonicalSlug"::text FROM public."creator_work_publication" AS p INNER JOIN public."creator_work" AS w ON w."id" = p."workId" LEFT JOIN public."creator_work_release" AS r ON r."id" = p."releaseId" WHERE w."seriesId" = $1::text AND p."state" = 'scheduled' AND w."deletedAt" IS NULL"#;

const LIST_LEGACY_SCHEDULED_PUBS_SQL: &str = r#"SELECT w."id"::text, w."episodeNo"::int4, w."title"::text, (w."doc"->'publication'->>'scheduledAt')::text, COALESCE(w."doc"->'publication'->>'visibility', 'private')::text, COALESCE(w."doc"->'publication'->>'canonicalSlug', '')::text FROM public."creator_work" AS w WHERE w."seriesId" = $1::text AND w."status" = 'draft' AND w."deletedAt" IS NULL AND w."doc"->'publication'->>'mode' = 'scheduled' AND w."doc"->'publication'->>'scheduledAt' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."creator_work_publication" AS p WHERE p."workId" = w."id")"#;

const SELECT_SERIES_STATS_EPISODES_SQL: &str = r#"SELECT w."id"::text, w."episodeNo"::int4, w."title"::text, w."views"::int4, COALESCE((SELECT to_char((p."publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_publication" AS p WHERE p."workId" = w."id" LIMIT 1), to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), (SELECT count(*)::int8 FROM public."creator_work_like" AS l WHERE l."workId" = w."id" AND COALESCE(l."userId", '') NOT LIKE 'test-user-%'), (SELECT count(*)::int8 FROM public."creator_work_comment" AS c WHERE c."workId" = w."id" AND c."hidden" = false AND c."deletedAt" IS NULL), (SELECT count(*)::int8 FROM public."creator_work_bookmark" AS b WHERE b."workId" = w."id") FROM public."creator_work" AS w WHERE w."seriesId" = $1::text AND w."status" = 'published' AND w."hidden" = false AND w."deletedAt" IS NULL ORDER BY w."episodeNo" ASC NULLS LAST, w."createdAt" ASC"#;

const COUNT_CREATOR_FOLLOWERS_SQL: &str = r#"SELECT count(*)::int8 FROM public."creator_follow" WHERE "creatorId" = $1::text"#;

const LIST_FOLLOWING_FEED_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, w."titleId"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."format"::text, w."status"::text, w."views"::int4, w."revision"::int4, w."seriesId"::text, w."episodeNo"::int4, w."challengeId"::text, w."remixFromId"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_work" AS w INNER JOIN public."creator_follow" AS f ON f."creatorId" = w."userId" INNER JOIN public."user" AS u ON u."id" = w."userId" LEFT JOIN public."creator_work_publication" AS p ON p."workId" = w."id" WHERE f."followerId" = $1::text AND w."status" = 'published' AND w."hidden" = false AND w."deletedAt" IS NULL AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND COALESCE(w."userId", '') NOT LIKE 'test-user-%' AND ((p."id" IS NOT NULL AND p."state" = 'published' AND p."visibility" = 'public') OR (p."id" IS NULL AND COALESCE(w."doc"->'publication'->>'visibility', 'public') = 'public')) ORDER BY w."createdAt" DESC, w."id" DESC LIMIT $2::int8"#;

#[derive(Debug, Clone, Default)]
pub struct SeriesPatchInput {
    pub title: Option<String>,
    pub description: Option<String>,
    pub cover: Option<String>,
    pub tags: Option<Value>,
    pub status: Option<String>,
    pub showcase_enabled: Option<bool>,
}

fn decode_series_summary(row: &tokio_postgres::Row, viewer: Option<&str>) -> Result<Value, PgRwError> {
    let owner_id: String = row.try_get(1).map_err(decode_err)?;
    let author_name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let author_avatar: Option<String> = row.try_get(3).map_err(decode_err)?;
    let stored_cover: String = row.try_get(6).map_err(decode_err)?;
    let fallback_cover: Option<String> = row.try_get(17).map_err(decode_err)?;
    let status_raw: String = row.try_get(8).map_err(decode_err)?;
    let status = if is_valid_series_status(&status_raw) { status_raw } else { "ongoing".to_string() };
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "title": row.try_get::<_, String>(4).map_err(decode_err)?,
        "description": row.try_get::<_, String>(5).map_err(decode_err)?,
        "cover": if !stored_cover.is_empty() { stored_cover } else { fallback_cover.unwrap_or_default() },
        "tags": row.try_get::<_, Value>(7).map_err(decode_err)?,
        "status": status,
        "showcaseEnabled": row.try_get::<_, bool>(9).map_err(decode_err)?,
        "author": {
            "id": owner_id,
            "name": author_name.filter(|s| !s.is_empty()).unwrap_or_else(|| "익명".to_string()),
            "avatar": author_avatar.filter(|s| !s.is_empty()).unwrap_or_else(|| "#7c5cfc".to_string()),
        },
        "episodes": row.try_get::<_, i64>(13).map_err(decode_err)?,
        "views": row.try_get::<_, i64>(14).map_err(decode_err)?,
        "likes": row.try_get::<_, i64>(15).map_err(decode_err)?,
        "latestEpisodeAt": row.try_get::<_, Option<String>>(16).map_err(decode_err)?,
        "isOwner": viewer == Some(owner_id.as_str()),
        "createdAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, Option<String>>(12).map_err(decode_err)?,
    }))
}

pub fn get_series_detail(
    pool: &PgRwPool,
    series_id: &str,
    viewer_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let sid = normalize_id(series_id, MAX_ID_UTF16_LEN, SERIES_NOT_FOUND_MSG)?;
    let viewer = optional_viewer_id(viewer_id);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(SELECT_SERIES_DETAIL_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = row.try_get(1).map_err(decode_err)?;
            let hidden: bool = row.try_get(10).map_err(decode_err)?;
            let is_owner = viewer.as_deref() == Some(owner_id.as_str());
            if (owner_id.starts_with(QA_USER_ID_PREFIX) || hidden) && !is_owner {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            }
            let mut summary = decode_series_summary(&row, viewer.as_deref())?;
            let ep_rows = client
                .query(SELECT_SERIES_EPISODES_SQL, &[&sid, &is_owner])
                .await
                .map_err(map_creator_pg_error)?;
            let mut episode_list = Vec::with_capacity(ep_rows.len());
            let mut total_views = 0_i64;
            let mut total_likes = 0_i64;
            let mut latest_at: Option<String> = None;
            let mut fallback_cover = String::new();
            for er in &ep_rows {
                let cover: String = er.try_get(4).map_err(decode_err)?;
                let views: i32 = er.try_get(8).map_err(decode_err)?;
                let likes: i64 = er.try_get(13).map_err(decode_err)?;
                let created_at: Option<String> = er.try_get(11).map_err(decode_err)?;
                if fallback_cover.is_empty() && !cover.is_empty() {
                    fallback_cover = cover.clone();
                }
                if !is_owner {
                    total_views += i64::from(views);
                    total_likes += likes;
                    if let Some(ref c) = created_at {
                        if latest_at.as_ref().is_none_or(|prev| c > prev) {
                            latest_at = Some(c.clone());
                        }
                    }
                }
                episode_list.push(json!({
                    "id": er.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": er.try_get::<_, String>(1).map_err(decode_err)?,
                    "title": er.try_get::<_, String>(2).map_err(decode_err)?,
                    "description": er.try_get::<_, String>(3).map_err(decode_err)?,
                    "cover": cover,
                    "tags": er.try_get::<_, Value>(5).map_err(decode_err)?,
                    "format": er.try_get::<_, String>(6).map_err(decode_err)?,
                    "status": er.try_get::<_, String>(7).map_err(decode_err)?,
                    "views": views,
                    "episodeNo": er.try_get::<_, Option<i32>>(9).map_err(decode_err)?,
                    "revision": er.try_get::<_, i32>(10).map_err(decode_err)?,
                    "likes": likes,
                    "createdAt": created_at,
                    "updatedAt": er.try_get::<_, Option<String>>(12).map_err(decode_err)?,
                }));
            }
            if let Some(obj) = summary.as_object_mut() {
                if !is_owner {
                    obj.insert("episodes".into(), json!(episode_list.len()));
                    obj.insert("views".into(), json!(total_views));
                    obj.insert("likes".into(), json!(total_likes));
                    obj.insert("latestEpisodeAt".into(), json!(latest_at));
                    let stored_cover: String = row.try_get(6).map_err(decode_err)?;
                    if stored_cover.is_empty() && !fallback_cover.is_empty() {
                        obj.insert("cover".into(), json!(fallback_cover));
                    }
                }
                obj.insert("episodeList".into(), Value::Array(episode_list));
            }
            Ok(summary)
        })
    })
}

pub fn update_series(
    pool: &PgRwPool,
    actor_id: &str,
    series_id: &str,
    patch: SeriesPatchInput,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let sid = normalize_id(series_id, MAX_ID_UTF16_LEN, SERIES_NOT_FOUND_MSG)?;
    let next_title = patch
        .title
        .map(|t| normalize_non_empty_text(&t, MAX_SERIES_TITLE_CHARS, "시리즈 제목을 입력해 주세요."))
        .transpose()?;
    let next_desc = patch
        .description
        .map(|d| normalize_bounded_text(&d, MAX_SERIES_DESC_CHARS, INVALID_INPUT_MSG))
        .transpose()?;
    if let Some(ref tags) = patch.tags {
        if !tags.is_array() {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    if let Some(ref st) = patch.status {
        if !is_valid_series_status(st) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    let sid_read = sid.clone();
    let actor_read = actor.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_actor = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(cur) = tx
                .query_opt(LOCK_SERIES_FOR_UPDATE_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = cur.try_get(0).map_err(decode_err)?;
            if owner_id != locked_actor.user_id {
                return Err(PgRwError::Forbidden(SERIES_UPDATE_FORBIDDEN_MSG.to_string()));
            }
            let title = next_title.unwrap_or(cur.try_get::<_, String>(1).map_err(decode_err)?);
            let desc = next_desc.unwrap_or(cur.try_get::<_, String>(2).map_err(decode_err)?);
            let cover = patch.cover.unwrap_or(cur.try_get::<_, String>(3).map_err(decode_err)?);
            let tags = patch.tags.unwrap_or(cur.try_get::<_, Value>(4).map_err(decode_err)?);
            let status = patch.status.unwrap_or(cur.try_get::<_, String>(5).map_err(decode_err)?);
            let showcase = patch.showcase_enabled.unwrap_or(cur.try_get::<_, bool>(6).map_err(decode_err)?);
            tx.execute(UPDATE_SERIES_SQL, &[&sid, &title, &desc, &cover, &tags, &status, &showcase])
                .await
                .map_err(map_creator_pg_error)?;
            let updated = tx
                .query_one(SELECT_SERIES_DETAIL_SQL, &[&sid_read])
                .await
                .map_err(map_creator_pg_error)?;
            decode_series_summary(&updated, Some(&actor_read))
        })
    })
}

pub fn delete_series(pool: &PgRwPool, actor_id: &str, series_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let sid = normalize_id(series_id, MAX_ID_UTF16_LEN, SERIES_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_actor = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(cur) = tx
                .query_opt(LOCK_SERIES_FOR_UPDATE_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(crate::http_types::json_deleted(false));
            };
            let owner_id: String = cur.try_get(0).map_err(decode_err)?;
            if owner_id != locked_actor.user_id && !locked_actor.is_admin() {
                return Err(PgRwError::Forbidden(SERIES_DELETE_FORBIDDEN_MSG.to_string()));
            }
            tx.execute(DETACH_SERIES_WORKS_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?;
            tx.execute(DELETE_SERIES_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?;
            Ok(crate::http_types::json_deleted(true))
        })
    })
}

pub fn list_series_scheduled_publications(
    pool: &PgRwPool,
    actor_id: &str,
    series_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let sid = normalize_id(series_id, MAX_ID_UTF16_LEN, SERIES_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(series) = client
                .query_opt(SELECT_OWNED_SERIES_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = series.try_get(1).map_err(decode_err)?;
            let series_status: String = series.try_get(2).map_err(decode_err)?;
            if owner_id != actor {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            }
            let mut items: Vec<(String, Value)> = Vec::new();
            let rel_rows = client
                .query(LIST_RELEASE_SCHEDULED_PUBS_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?;
            for r in &rel_rows {
                let Some(scheduled_at) = r.try_get::<_, Option<String>>(5).map_err(decode_err)? else {
                    continue;
                };
                items.push((
                    scheduled_at.clone(),
                    json!({
                        "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                        "releaseId": r.try_get::<_, String>(1).map_err(decode_err)?,
                        "releaseNo": r.try_get::<_, Option<i32>>(2).map_err(decode_err)?,
                        "episodeNo": r.try_get::<_, Option<i32>>(3).map_err(decode_err)?,
                        "title": r.try_get::<_, String>(4).map_err(decode_err)?,
                        "scheduledAt": scheduled_at,
                        "visibility": r.try_get::<_, String>(6).map_err(decode_err)?,
                        "canonicalSlug": r.try_get::<_, String>(7).map_err(decode_err)?,
                        "source": "release",
                    }),
                ));
            }
            let leg_rows = client
                .query(LIST_LEGACY_SCHEDULED_PUBS_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?;
            for r in &leg_rows {
                let Some(raw_sched) = r.try_get::<_, Option<String>>(3).map_err(decode_err)? else {
                    continue;
                };
                if parse_iso8601_ms(&raw_sched).is_none() {
                    continue;
                }
                items.push((
                    raw_sched.clone(),
                    json!({
                        "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                        "releaseId": Value::Null,
                        "releaseNo": Value::Null,
                        "episodeNo": r.try_get::<_, Option<i32>>(1).map_err(decode_err)?,
                        "title": r.try_get::<_, String>(2).map_err(decode_err)?,
                        "scheduledAt": raw_sched,
                        "visibility": r.try_get::<_, String>(4).map_err(decode_err)?,
                        "canonicalSlug": r.try_get::<_, String>(5).map_err(decode_err)?,
                        "source": "legacy",
                    }),
                ));
            }
            items.sort_by(|a, b| a.0.cmp(&b.0));
            Ok(json!({
                "seriesId": sid,
                "seriesStatus": series_status,
                "items": items.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
            }))
        })
    })
}

pub fn get_series_stats(pool: &PgRwPool, actor_id: &str, series_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let sid = normalize_id(series_id, MAX_ID_UTF16_LEN, SERIES_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(series) = client
                .query_opt(SELECT_OWNED_SERIES_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = series.try_get(1).map_err(decode_err)?;
            let series_status_raw: String = series.try_get(2).map_err(decode_err)?;
            if owner_id != actor {
                return Err(PgRwError::NotFound(SERIES_NOT_FOUND_MSG.to_string()));
            }
            let ep_rows = client
                .query(SELECT_SERIES_STATS_EPISODES_SQL, &[&sid])
                .await
                .map_err(map_creator_pg_error)?;
            let followers: i64 = client
                .query_opt(COUNT_CREATOR_FOLLOWERS_SQL, &[&owner_id])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("follower count query returned no row".to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            let mut episodes = Vec::with_capacity(ep_rows.len());
            let (mut sum_views, mut sum_likes, mut sum_comments, mut sum_bookmarks) = (0_i64, 0_i64, 0_i64, 0_i64);
            for r in &ep_rows {
                let views: i32 = r.try_get(3).map_err(decode_err)?;
                let likes: i64 = r.try_get(5).map_err(decode_err)?;
                let comments: i64 = r.try_get(6).map_err(decode_err)?;
                let bookmarks: i64 = r.try_get(7).map_err(decode_err)?;
                sum_views += i64::from(views);
                sum_likes += likes;
                sum_comments += comments;
                sum_bookmarks += bookmarks;
                episodes.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "episodeNo": r.try_get::<_, Option<i32>>(1).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "publishedAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                    "bookmarks": bookmarks,
                }));
            }
            let series_status = if is_valid_series_status(&series_status_raw) {
                series_status_raw
            } else {
                "ongoing".to_string()
            };
            Ok(json!({
                "seriesId": sid,
                "seriesStatus": series_status,
                "totals": {
                    "episodes": episodes.len(),
                    "views": sum_views,
                    "likes": sum_likes,
                    "comments": sum_comments,
                    "bookmarks": sum_bookmarks,
                    "followers": followers,
                },
                "episodes": episodes,
            }))
        })
    })
}

pub fn list_following_feed(pool: &PgRwPool, actor_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lim = clamp_limit(limit, 30, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_FOLLOWING_FEED_SQL, &[&actor, &lim])
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "titleId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "tags": r.try_get::<_, Value>(6).map_err(decode_err)?,
                    "format": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(8).map_err(decode_err)?,
                    "views": r.try_get::<_, i32>(9).map_err(decode_err)?,
                    "revision": r.try_get::<_, i32>(10).map_err(decode_err)?,
                    "seriesId": r.try_get::<_, Option<String>>(11).map_err(decode_err)?,
                    "episodeNo": r.try_get::<_, Option<i32>>(12).map_err(decode_err)?,
                    "challengeId": r.try_get::<_, Option<String>>(13).map_err(decode_err)?,
                    "remixFromId": r.try_get::<_, Option<String>>(14).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, Option<String>>(15).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, Option<String>>(16).map_err(decode_err)?,
                    "authorName": r.try_get::<_, Option<String>>(17).map_err(decode_err)?,
                    "avatar": r.try_get::<_, Option<String>>(18).map_err(decode_err)?,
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
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 12] = [
        (SELECT_SERIES_DETAIL_SQL, 1),
        (SELECT_SERIES_EPISODES_SQL, 2),
        (LOCK_SERIES_FOR_UPDATE_SQL, 1),
        (UPDATE_SERIES_SQL, 7),
        (DETACH_SERIES_WORKS_SQL, 1),
        (DELETE_SERIES_SQL, 1),
        (SELECT_OWNED_SERIES_SQL, 1),
        (LIST_RELEASE_SCHEDULED_PUBS_SQL, 1),
        (LIST_LEGACY_SCHEDULED_PUBS_SQL, 1),
        (SELECT_SERIES_STATS_EPISODES_SQL, 1),
        (COUNT_CREATOR_FOLLOWERS_SQL, 1),
        (LIST_FOLLOWING_FEED_SQL, 2),
    ];

    #[test]
    fn enforces_zero_ddl_timestamp_separation_and_deleted_at_filters() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            SELECT_SERIES_DETAIL_SQL,
            SELECT_SERIES_EPISODES_SQL,
            SELECT_OWNED_SERIES_SQL,
            LIST_RELEASE_SCHEDULED_PUBS_SQL,
            LIST_LEGACY_SCHEDULED_PUBS_SQL,
            SELECT_SERIES_STATS_EPISODES_SQL,
            COUNT_CREATOR_FOLLOWERS_SQL,
            LIST_FOLLOWING_FEED_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        for sql in [
            SELECT_SERIES_DETAIL_SQL,
            SELECT_SERIES_EPISODES_SQL,
            UPDATE_SERIES_SQL,
            LIST_FOLLOWING_FEED_SQL,
        ] {
            assert_naive_utc_sql(sql);
        }
        assert_tz_utc_to_char(LIST_RELEASE_SCHEDULED_PUBS_SQL, r#"p."scheduledAt""#);
        assert_tz_utc_to_char(SELECT_SERIES_STATS_EPISODES_SQL, r#"p."publishedAt""#);
        assert!(SELECT_SERIES_DETAIL_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
        assert!(LIST_FOLLOWING_FEED_SQL.contains(r#"w."deletedAt" IS NULL"#));
        assert!(LIST_FOLLOWING_FEED_SQL.contains(r#"u."mergedIntoUserId" IS NULL"#));
        assert!(SELECT_SERIES_EPISODES_SQL.contains(r#"w."deletedAt" IS NULL"#));
    }
}
