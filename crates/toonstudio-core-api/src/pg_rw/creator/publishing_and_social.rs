#![forbid(unsafe_code)]
//! `creator_work_release`, `creator_work_release_approval`, `creator_work_publication`,
//! `creator_portfolio_entry`, `creator_external_publication` PostgreSQL 17 직접 R/W 저장소 (`0049`).
//!
//! - 모든 시각 컬럼은 `timestamptz`다(`creator_work.{createdAt,updatedAt}` 조인 시에는 naive UTC 사용).
//! - `creator_work_release` 불변 트리거(`0049`): UPDATE 시 `state`, `publishedAt`, `updatedAt`만 수정 가능하다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, is_sha256_hex, lock_user_then_work_tx,
    map_creator_pg_error, normalize_bounded_text, normalize_id, normalize_non_empty_text,
    require_active_user_for_share_tx, require_actor_id, require_iso8601_utc, require_json_object,
    ERR_CODE_CONSTRAINT_VIOLATION, FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
    WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::social_engagement::{
    create_series, create_work_comment, is_valid_report_reason, is_valid_series_status,
    list_challenges, list_my_bookmarks, list_public_series, list_work_comments, set_comment_like,
    set_follow, set_work_bookmark, set_work_like, soft_delete_work_comment, submit_work_report,
    SeriesCreateInput, MAX_COMMENT_TEXT_CHARS, MAX_REPORT_DETAILS_CHARS, MAX_SERIES_DESC_CHARS,
    MAX_SERIES_TITLE_CHARS,
};

const RELEASE_NOT_FOUND_MSG: &str = "작품 릴리스를 찾을 수 없어요.";
const PUBLICATION_NOT_FOUND_MSG: &str = "공개된 작품을 찾을 수 없어요.";
const INVALID_RELEASE_STATE_MSG: &str = "허용되지 않는 릴리스 상태 전환이에요.";

const SELECT_NEXT_RELEASE_NO_SQL: &str = r#"SELECT COALESCE(MAX("releaseNo"), 0)::int4 + 1 FROM public."creator_work_release" WHERE "workId" = $1::text"#;
const INSERT_RELEASE_SQL: &str = r#"INSERT INTO public."creator_work_release" ("id", "workId", "ownerUserId", "releaseNo", "workRevision", "fingerprint", "manifest", "state", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, $6::text, $7::jsonb, 'review', now(), now()) RETURNING "id"::text, "workId"::text, "releaseNo"::int4, "workRevision"::int4, "fingerprint"::text, "state"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_RELEASE_SQL: &str = r#"SELECT "state"::text FROM public."creator_work_release" WHERE "id" = $1::text AND "workId" = $2::text LIMIT 1 FOR UPDATE"#;
/// 불변 트리거 보호 컬럼(`workId`, `ownerUserId`, `releaseNo`, `workRevision`, `fingerprint`, `manifest`, `createdAt`) 변경 금지.
const TRANSITION_RELEASE_STATE_SQL: &str = r#"UPDATE public."creator_work_release" SET "state" = $3::text, "publishedAt" = CASE WHEN $3::text = 'published' THEN COALESCE("publishedAt", now()) ELSE "publishedAt" END, "updatedAt" = now() WHERE "id" = $1::text AND "workId" = $2::text RETURNING "id"::text, "state"::text, to_char(("publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_RELEASES_CLIENT_SQL: &str = r#"SELECT r."id"::text, r."workId"::text, r."releaseNo"::int4, r."workRevision"::int4, r."fingerprint"::text, r."manifest", r."state"::text, to_char((r."publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_release" AS r INNER JOIN public."creator_work" AS w ON w."id" = r."workId" WHERE r."workId" = $1::text AND w."deletedAt" IS NULL AND (w."userId" = $2::text OR (w."hidden" = false AND r."state" = 'published')) ORDER BY r."releaseNo" DESC LIMIT $3::int8"#;
const UPSERT_RELEASE_APPROVAL_SQL: &str = r#"INSERT INTO public."creator_work_release_approval" ("releaseId", "userId", "state", "note", "decidedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, CASE WHEN $3::text = 'pending' THEN NULL ELSE now() END, now(), now()) ON CONFLICT ("releaseId", "userId") DO UPDATE SET "state" = EXCLUDED."state", "note" = EXCLUDED."note", "decidedAt" = CASE WHEN EXCLUDED."state" = 'pending' THEN NULL ELSE now() END, "updatedAt" = now() RETURNING "releaseId"::text, "userId"::text, "state"::text, to_char(("decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPSERT_PUBLICATION_SQL: &str = r#"INSERT INTO public."creator_work_publication" ("id", "workId", "releaseId", "state", "visibility", "canonicalSlug", "scheduledAt", "publishedAt", "unpublishedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, NULLIF($7::text, '')::timestamptz, CASE WHEN $4::text = 'published' THEN now() ELSE NULL END, CASE WHEN $4::text = 'unpublished' THEN now() ELSE NULL END, now(), now()) ON CONFLICT ("workId") DO UPDATE SET "releaseId" = EXCLUDED."releaseId", "state" = EXCLUDED."state", "visibility" = EXCLUDED."visibility", "canonicalSlug" = EXCLUDED."canonicalSlug", "scheduledAt" = EXCLUDED."scheduledAt", "publishedAt" = CASE WHEN EXCLUDED."state" = 'published' THEN COALESCE(public."creator_work_publication"."publishedAt", now()) WHEN EXCLUDED."state" = 'scheduled' THEN NULL ELSE public."creator_work_publication"."publishedAt" END, "unpublishedAt" = CASE WHEN EXCLUDED."state" = 'unpublished' THEN now() ELSE NULL END, "updatedAt" = now() RETURNING "id"::text, "workId"::text, "releaseId"::text, "state"::text, "visibility"::text, "canonicalSlug"::text, to_char(("scheduledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."workId"::text, p."releaseId"::text, p."canonicalSlug"::text, to_char((p."publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), w."title"::text, w."description"::text, w."cover"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_publication" AS p INNER JOIN public."creator_work" AS w ON w."id" = p."workId" WHERE p."canonicalSlug" = $1::text AND p."state" = 'published' AND p."visibility" = 'public' AND w."hidden" = false AND w."deletedAt" IS NULL LIMIT 1"#;
const UPSERT_PORTFOLIO_ENTRY_SQL: &str = r#"INSERT INTO public."creator_portfolio_entry" ("userId", "workId", "releaseId", "position", "featured", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::bool, now(), now()) ON CONFLICT ("userId", "workId") DO UPDATE SET "releaseId" = EXCLUDED."releaseId", "position" = EXCLUDED."position", "featured" = EXCLUDED."featured", "updatedAt" = now() RETURNING "userId"::text, "workId"::text, "releaseId"::text, "position"::int4, "featured"::bool, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_PORTFOLIO_ENTRIES_CLIENT_SQL: &str = r#"SELECT e."userId"::text, e."workId"::text, e."releaseId"::text, e."position"::int4, e."featured"::bool, to_char((e."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), w."title"::text, w."cover"::text FROM public."creator_portfolio_entry" AS e INNER JOIN public."creator_work" AS w ON w."id" = e."workId" WHERE e."userId" = $1::text AND w."hidden" = false AND w."deletedAt" IS NULL ORDER BY e."featured" DESC, e."position" ASC, e."updatedAt" DESC LIMIT $2::int8"#;
const UPSERT_EXTERNAL_PUBLICATION_SQL: &str = r#"INSERT INTO public."creator_external_publication" ("id", "workId", "releaseId", "platform", "externalUrl", "status", "publishedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, NULLIF($7::text, '')::timestamptz, now(), now()) ON CONFLICT ("workId", "platform", "externalUrl") DO UPDATE SET "releaseId" = EXCLUDED."releaseId", "status" = EXCLUDED."status", "publishedAt" = COALESCE(EXCLUDED."publishedAt", public."creator_external_publication"."publishedAt"), "updatedAt" = now() RETURNING "id"::text, "workId"::text, "releaseId"::text, "platform"::text, "externalUrl"::text, "status"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_PUBLICATION_FOR_CANCEL_SQL: &str = r#"SELECT "state"::text FROM public."creator_work_publication" WHERE "workId" = $1::text LIMIT 1 FOR UPDATE"#;
const CANCEL_SCHEDULED_PUBLICATION_SQL: &str = r#"UPDATE public."creator_work_publication" SET "state" = 'unpublished', "scheduledAt" = NULL, "unpublishedAt" = now(), "updatedAt" = now() WHERE "workId" = $1::text AND "state" = 'scheduled' RETURNING "id"::text"#;
const SELECT_WORK_FOR_CANCEL_SCHEDULE_SQL: &str = r#"SELECT "titleId"::text, "title"::text, "description"::text, "cover"::text, "tags", "format"::text, "pages", "doc", "seriesId"::text, "episodeNo"::int4, "challengeId"::text, "remixFromId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;
const UPDATE_WORK_CANCEL_RELEASE_SQL: &str = r#"UPDATE public."creator_work" SET "status" = 'draft', "doc" = jsonb_set(CASE WHEN jsonb_typeof("doc") = 'object' THEN "doc" ELSE '{}'::jsonb END, '{publication}', (CASE WHEN jsonb_typeof("doc"->'publication') = 'object' THEN "doc"->'publication' ELSE '{}'::jsonb END) || '{"visibility":"private","mode":"immediate","scheduledAt":null,"publishedAt":null}'::jsonb, true), "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "deletedAt" IS NULL"#;
const UPDATE_WORK_CANCEL_LEGACY_SQL: &str = r#"UPDATE public."creator_work" SET "status" = 'draft', "doc" = $2::jsonb, "revision" = "revision" + 1, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "deletedAt" IS NULL RETURNING "revision"::int4"#;
const DELETE_PORTFOLIO_ENTRY_SQL: &str = r#"DELETE FROM public."creator_portfolio_entry" WHERE "userId" = $1::text AND "workId" = $2::text"#;
const LIST_EXTERNAL_PUBLICATIONS_CLIENT_SQL: &str = r#"SELECT ep."id"::text, ep."workId"::text, ep."releaseId"::text, ep."platform"::text, ep."externalUrl"::text, ep."status"::text, to_char((ep."publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((ep."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((ep."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_external_publication" AS ep INNER JOIN public."creator_work" AS w ON w."id" = ep."workId" WHERE ep."workId" = $1::text AND w."deletedAt" IS NULL AND ((w."userId" = $2::text) OR (w."hidden" = false AND w."status" = 'published' AND ep."status" IN ('published', 'updated'))) ORDER BY ep."updatedAt" DESC, ep."id" DESC LIMIT $3::int8"#;
const REMOVE_EXTERNAL_PUBLICATION_SQL: &str = r#"UPDATE public."creator_external_publication" SET "status" = 'removed', "updatedAt" = now() WHERE "id" = $1::text AND "workId" = $2::text RETURNING "id"::text, "workId"::text, "releaseId"::text, "platform"::text, "externalUrl"::text, "status"::text, to_char(("publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone)]
pub struct PublicationUpsertInput {
    pub work_id: String,
    pub release_id: String,
    pub state: String,
    pub visibility: String,
    pub canonical_slug: String,
    pub scheduled_at_iso: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExternalPublicationInput {
    pub work_id: String,
    pub release_id: String,
    pub platform: String,
    pub external_url: String,
    pub status: String,
    pub published_at_iso: Option<String>,
}

pub fn is_valid_release_transition(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("review", "approved" | "withdrawn")
            | ("approved", "published" | "withdrawn")
            | ("published", "superseded" | "withdrawn")
    )
}

pub fn is_valid_external_platform(raw: &str) -> bool {
    matches!(raw, "naver" | "webtoon_canvas" | "tapas" | "postype" | "pixiv" | "globalcomix" | "other")
}

pub fn is_valid_external_status(raw: &str) -> bool {
    matches!(raw, "draft" | "published" | "updated" | "removed")
}

fn decode_release_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
        "releaseNo": r.try_get::<_, i32>(2).map_err(decode_err)?,
        "workRevision": r.try_get::<_, i32>(3).map_err(decode_err)?,
        "fingerprint": r.try_get::<_, String>(4).map_err(decode_err)?,
        "manifest": r.try_get::<_, Value>(5).map_err(decode_err)?,
        "state": r.try_get::<_, String>(6).map_err(decode_err)?,
        "publishedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(8).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(9).map_err(decode_err)?,
    }))
}

pub fn create_work_release(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    work_revision: i32,
    fingerprint: &str,
    manifest: Value,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if work_revision < 1 || !is_sha256_hex(fingerprint) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    require_json_object(&manifest, INVALID_INPUT_MSG)?;
    let fp = fingerprint.to_string();
    let release_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let next_no: i32 = tx.query_one(SELECT_NEXT_RELEASE_NO_SQL, &[&wid]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?;
            let r = tx.query_one(INSERT_RELEASE_SQL, &[&release_id, &wid, &actor, &next_no, &work_revision, &fp, &manifest]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseNo": r.try_get::<_, i32>(2).map_err(decode_err)?,
                "workRevision": r.try_get::<_, i32>(3).map_err(decode_err)?,
                "fingerprint": r.try_get::<_, String>(4).map_err(decode_err)?,
                "state": r.try_get::<_, String>(5).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(6).map_err(decode_err)?,
            }))
        })
    })
}

pub fn transition_work_release_state(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    release_id: &str,
    next_state: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let rid = normalize_id(release_id, MAX_ID_UTF16_LEN, RELEASE_NOT_FOUND_MSG)?;
    let target = next_state.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(cur) = tx.query_opt(LOCK_RELEASE_SQL, &[&rid, &wid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(RELEASE_NOT_FOUND_MSG.to_string()));
            };
            let current_state: String = cur.try_get(0).map_err(decode_err)?;
            if !is_valid_release_transition(&current_state, &target) {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, INVALID_RELEASE_STATE_MSG));
            }
            let r = tx.query_one(TRANSITION_RELEASE_STATE_SQL, &[&rid, &wid, &target]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "state": r.try_get::<_, String>(1).map_err(decode_err)?,
                "publishedAt": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_work_releases(pool: &PgRwPool, work_id: &str, viewer_id: Option<&str>, limit: Option<i64>) -> Result<Value, PgRwError> {
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let viewer = viewer_id.map(str::trim).unwrap_or("").to_string();
    let lim = clamp_limit(limit, 20, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_RELEASES_CLIENT_SQL, &[&wid, &viewer, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows { items.push(decode_release_row(row)?); }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn decide_release_approval(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    release_id: &str,
    state: &str,
    note: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let rid = normalize_id(release_id, MAX_ID_UTF16_LEN, RELEASE_NOT_FOUND_MSG)?;
    if !matches!(state, "pending" | "approved" | "rejected") { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let clean_note = normalize_bounded_text(note, 1_000, INVALID_INPUT_MSG)?;
    let state_owned = state.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(super::collaborators::LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let is_deleted: bool = access.try_get(1).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if is_deleted {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            if !super::collaborators::can_manage_team(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if tx.query_opt(LOCK_RELEASE_SQL, &[&rid, &wid]).await.map_err(map_creator_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(RELEASE_NOT_FOUND_MSG.to_string()));
            }
            let r = tx.query_one(UPSERT_RELEASE_APPROVAL_SQL, &[&rid, &actor, &state_owned, &clean_note]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "releaseId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "userId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "state": r.try_get::<_, String>(2).map_err(decode_err)?,
                "decidedAt": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn upsert_work_publication(pool: &PgRwPool, actor_id: &str, input: PublicationUpsertInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let rid = normalize_id(&input.release_id, MAX_ID_UTF16_LEN, RELEASE_NOT_FOUND_MSG)?;
    if !matches!(input.state.as_str(), "scheduled" | "published" | "unpublished")
        || !matches!(input.visibility.as_str(), "public" | "unlisted" | "private")
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let slug = normalize_bounded_text(&input.canonical_slug, 160, INVALID_INPUT_MSG)?;
    let scheduled_at = match input.scheduled_at_iso {
        Some(ref raw) if !raw.trim().is_empty() => require_iso8601_utc(raw, INVALID_INPUT_MSG)?,
        _ if input.state == "scheduled" => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
        _ => String::new(),
    };
    let pub_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(UPSERT_PUBLICATION_SQL, &[&pub_id, &wid, &rid, &input.state, &input.visibility, &slug, &scheduled_at]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "state": r.try_get::<_, String>(3).map_err(decode_err)?,
                "visibility": r.try_get::<_, String>(4).map_err(decode_err)?,
                "canonicalSlug": r.try_get::<_, String>(5).map_err(decode_err)?,
                "scheduledAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "publishedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
            }))
        })
    })
}

pub fn get_public_publication_by_slug(pool: &PgRwPool, slug: &str) -> Result<Value, PgRwError> {
    let s = normalize_id(slug, 160, PUBLICATION_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL, &[&s]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(PUBLICATION_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "canonicalSlug": r.try_get::<_, String>(3).map_err(decode_err)?,
                "publishedAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                "title": r.try_get::<_, String>(5).map_err(decode_err)?,
                "description": r.try_get::<_, String>(6).map_err(decode_err)?,
                "cover": r.try_get::<_, String>(7).map_err(decode_err)?,
                "createdAt": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, Option<String>>(9).map_err(decode_err)?,
            }))
        })
    })
}

pub fn upsert_portfolio_entry(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    release_id: &str,
    position: i32,
    featured: bool,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let rid = normalize_id(release_id, MAX_ID_UTF16_LEN, RELEASE_NOT_FOUND_MSG)?;
    if !(0..=10_000).contains(&position) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(UPSERT_PORTFOLIO_ENTRY_SQL, &[&actor, &wid, &rid, &position, &featured]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "userId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "position": r.try_get::<_, i32>(3).map_err(decode_err)?,
                "featured": r.try_get::<_, bool>(4).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_portfolio_entries(pool: &PgRwPool, creator_user_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let uid = normalize_id(creator_user_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let lim = clamp_limit(limit, 24, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_PORTFOLIO_ENTRIES_CLIENT_SQL, &[&uid, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "userId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "position": r.try_get::<_, i32>(3).map_err(decode_err)?,
                    "featured": r.try_get::<_, bool>(4).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(7).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn upsert_external_publication(pool: &PgRwPool, actor_id: &str, input: ExternalPublicationInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let rid = normalize_id(&input.release_id, MAX_ID_UTF16_LEN, RELEASE_NOT_FOUND_MSG)?;
    let url = normalize_non_empty_text(&input.external_url, 1_000, INVALID_INPUT_MSG)?;
    if !is_valid_external_platform(&input.platform) || !is_valid_external_status(&input.status) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let published_at = match input.published_at_iso.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => require_iso8601_utc(raw, INVALID_INPUT_MSG)?,
        None => String::new(),
    };
    let ext_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(UPSERT_EXTERNAL_PUBLICATION_SQL, &[&ext_id, &wid, &rid, &input.platform, &url, &input.status, &published_at]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "platform": r.try_get::<_, String>(3).map_err(decode_err)?,
                "externalUrl": r.try_get::<_, String>(4).map_err(decode_err)?,
                "status": r.try_get::<_, String>(5).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(6).map_err(decode_err)?,
            }))
        })
    })
}

pub fn cancel_scheduled_publication(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            if work.owner_user_id != locked_actor.user_id {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let pub_row = tx
                .query_opt(LOCK_PUBLICATION_FOR_CANCEL_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?;
            if let Some(pr) = pub_row {
                let state: String = pr.try_get(0).map_err(decode_err)?;
                if state != "scheduled" {
                    return Err(PgRwError::BadRequest("예약된 공개가 없어요.".to_string()));
                }
                if tx
                    .query_opt(CANCEL_SCHEDULED_PUBLICATION_SQL, &[&wid])
                    .await
                    .map_err(map_creator_pg_error)?
                    .is_none()
                {
                    return Err(PgRwError::BadRequest("예약된 공개가 없어요.".to_string()));
                }
                tx.execute(UPDATE_WORK_CANCEL_RELEASE_SQL, &[&wid])
                    .await
                    .map_err(map_creator_pg_error)?;
                tx.execute(DELETE_PORTFOLIO_ENTRY_SQL, &[&locked_actor.user_id, &wid])
                    .await
                    .map_err(map_creator_pg_error)?;
                return Ok(json!({ "workId": wid, "source": "release", "state": "unpublished" }));
            }
            let Some(wr) = tx
                .query_opt(SELECT_WORK_FOR_CANCEL_SCHEDULE_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let mut doc: Value = wr.try_get(7).map_err(decode_err)?;
            let is_legacy_scheduled = doc
                .pointer("/publication/mode")
                .and_then(Value::as_str)
                == Some("scheduled");
            if !is_legacy_scheduled {
                return Err(PgRwError::BadRequest("예약된 공개가 없어요.".to_string()));
            }
            if let Some(doc_obj) = doc.as_object_mut() {
                let mut pub_obj = doc_obj
                    .get("publication")
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();
                pub_obj.insert("visibility".into(), json!("private"));
                pub_obj.insert("mode".into(), json!("immediate"));
                pub_obj.insert("scheduledAt".into(), Value::Null);
                pub_obj.insert("publishedAt".into(), Value::Null);
                doc_obj.insert("publication".into(), Value::Object(pub_obj));
            }
            let updated = tx
                .query_one(UPDATE_WORK_CANCEL_LEGACY_SQL, &[&wid, &doc])
                .await
                .map_err(map_creator_pg_error)?;
            let next_rev: i32 = updated.try_get(0).map_err(decode_err)?;
            let snapshot = json!({
                "titleId": wr.try_get::<_, Option<String>>(0).map_err(decode_err)?,
                "title": wr.try_get::<_, String>(1).map_err(decode_err)?,
                "description": wr.try_get::<_, String>(2).map_err(decode_err)?,
                "cover": wr.try_get::<_, String>(3).map_err(decode_err)?,
                "tags": wr.try_get::<_, Value>(4).map_err(decode_err)?,
                "format": wr.try_get::<_, String>(5).map_err(decode_err)?,
                "pages": wr.try_get::<_, Value>(6).map_err(decode_err)?,
                "doc": doc,
                "status": "draft",
                "seriesId": wr.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                "episodeNo": wr.try_get::<_, Option<i32>>(9).map_err(decode_err)?,
                "challengeId": wr.try_get::<_, Option<String>>(10).map_err(decode_err)?,
                "remixFromId": wr.try_get::<_, Option<String>>(11).map_err(decode_err)?,
            });
            tx.execute(
                super::works_and_revisions::INSERT_REVISION_SQL,
                &[&wid, &next_rev, &snapshot, &Option::<i32>::None],
            )
            .await
            .map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "source": "legacy", "state": "unpublished" }))
        })
    });
    if let Ok(ref val) = res {
        if let Some(wid) = val.get("workId").and_then(Value::as_str) {
            crate::routes::studio_stroke_access::invalidate_work_access(wid);
        }
    }
    res
}

pub fn list_external_publications(
    pool: &PgRwPool,
    work_id: &str,
    viewer_id: Option<&str>,
    limit: Option<i64>,
) -> Result<Value, PgRwError> {
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let viewer = viewer_id.map(str::trim).unwrap_or("").to_string();
    let lim = clamp_limit(limit, 50, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_EXTERNAL_PUBLICATIONS_CLIENT_SQL, &[&wid, &viewer, &lim])
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "platform": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "externalUrl": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "publishedAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

pub fn remove_external_publication(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    publication_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let pid = normalize_id(publication_id, MAX_ID_UTF16_LEN, "외부 게시 기록을 찾을 수 없어요.")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            if work.owner_user_id != locked_actor.user_id {
                return Err(PgRwError::Forbidden(
                    "작품 소유자만 외부 게시 기록을 관리할 수 있어요.".to_string(),
                ));
            }
            let Some(r) = tx
                .query_opt(REMOVE_EXTERNAL_PUBLICATION_SQL, &[&pid, &wid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound("외부 게시 기록을 찾을 수 없어요.".to_string()));
            };
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "releaseId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "platform": r.try_get::<_, String>(3).map_err(decode_err)?,
                "externalUrl": r.try_get::<_, String>(4).map_err(decode_err)?,
                "status": r.try_get::<_, String>(5).map_err(decode_err)?,
                "publishedAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
            }))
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

    const ALL_SQL: [(&str, usize); 19] = [
        (SELECT_NEXT_RELEASE_NO_SQL, 1), (INSERT_RELEASE_SQL, 7), (LOCK_RELEASE_SQL, 2),
        (TRANSITION_RELEASE_STATE_SQL, 3), (LIST_RELEASES_CLIENT_SQL, 3),
        (UPSERT_RELEASE_APPROVAL_SQL, 4), (UPSERT_PUBLICATION_SQL, 7),
        (GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL, 1), (UPSERT_PORTFOLIO_ENTRY_SQL, 5),
        (LIST_PORTFOLIO_ENTRIES_CLIENT_SQL, 2), (UPSERT_EXTERNAL_PUBLICATION_SQL, 7),
        (LOCK_PUBLICATION_FOR_CANCEL_SQL, 1), (CANCEL_SCHEDULED_PUBLICATION_SQL, 1),
        (SELECT_WORK_FOR_CANCEL_SCHEDULE_SQL, 1), (UPDATE_WORK_CANCEL_RELEASE_SQL, 1),
        (UPDATE_WORK_CANCEL_LEGACY_SQL, 2), (DELETE_PORTFOLIO_ENTRY_SQL, 2),
        (LIST_EXTERNAL_PUBLICATIONS_CLIENT_SQL, 3), (REMOVE_EXTERNAL_PUBLICATION_SQL, 2),
    ];

    #[test]
    fn enforces_zero_ddl_and_release_immutable_trigger_contract() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            LIST_RELEASES_CLIENT_SQL, GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL,
            LIST_PORTFOLIO_ENTRIES_CLIENT_SQL, SELECT_WORK_FOR_CANCEL_SCHEDULE_SQL,
            LIST_EXTERNAL_PUBLICATIONS_CLIENT_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        assert_tz_utc_to_char(LIST_EXTERNAL_PUBLICATIONS_CLIENT_SQL, r#"ep."updatedAt""#);
        assert_tz_utc_to_char(REMOVE_EXTERNAL_PUBLICATION_SQL, r#"updatedAt"#);
        let set_clause = TRANSITION_RELEASE_STATE_SQL.split("WHERE ").next().unwrap();
        for immutable in [
            r#""workId" ="#, r#""ownerUserId" ="#, r#""releaseNo" ="#,
            r#""workRevision" ="#, r#""fingerprint" ="#, r#""manifest" ="#, r#""createdAt" ="#,
        ] {
            assert!(!set_clause.contains(immutable), "mutated immutable release column: {immutable}");
        }
        assert_tz_utc_to_char(LIST_RELEASES_CLIENT_SQL, r#"r."publishedAt""#);
        assert_tz_utc_to_char(GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL, r#"p."publishedAt""#);
        assert!(GET_PUBLIC_PUBLICATION_BY_SLUG_CLIENT_SQL.contains(r#"to_char(w."createdAt","#));
        assert!(is_valid_release_transition("review", "approved"));
        assert!(!is_valid_release_transition("withdrawn", "published"));
    }
}
