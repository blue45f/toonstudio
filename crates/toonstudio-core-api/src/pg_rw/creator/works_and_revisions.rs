#![forbid(unsafe_code)]
//! `creator_profile`, `creator_work`, `creator_work_revision` PostgreSQL 17 직접 R/W 저장소 (`0002`, `0138`).
//!
//! - naive UTC: `creator_profile.{createdAt,updatedAt}`, `creator_work.{createdAt,updatedAt}`, `"user".*`.
//! - `timestamptz`: **`creator_work."deletedAt"`**, `creator_work_revision."createdAt"`.
//! - `creator_profile."payoutHandle"`은 외부 투영 금지이며 소유자 조회에서는 `hasPayoutHandle` 불리언만 반환한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::bg3d_bundles_auth::acquire_work_advisory_lock_tx;
use crate::pg_rw::creator::works_bg3d_linked_gates::{
    assert_bg3d_rest_document_tx, assert_linked_3d_pass_assets_tx,
};
use crate::pg_rw::creator::works_document_gates::{
    assert_legacy_pigment_archive_rest_tx, insert_legacy_work_release_tx,
    validate_series_and_challenge_tx, SeriesChallengeCtx, TOUCH_SERIES_SQL,
};
use crate::pg_rw::creator::works_public_draft_guard::assert_public_draft_save_boundary;
use crate::pg_rw::creator::works_role_pipeline_guard::{
    admit_role_pipeline_full_document_tx, assert_draft_collab_status_mutation_allowed_tx,
    preserve_release_authority_tx,
};
use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, lock_user_then_work_tx, map_creator_pg_error,
    normalize_bounded_text, normalize_id, normalize_non_empty_text, optional_viewer_id,
    require_active_user_for_share_tx, require_actor_id, require_json_object,
    ERR_CODE_REVISION_CONFLICT, FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
    WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::draft_rooms::{
    get_draft_room_by_work, is_valid_draft_document_id, is_valid_draft_room_id,
    is_valid_provision_intent, promote_draft_room, provision_draft_room,
    PromoteDraftRoomInput, ProvisionDraftRoomInput, DRAFT_ROOM_TTL_HOURS_DEFAULT,
    MAX_DRAFT_SNAPSHOT_BYTES,
};

pub const MAX_WORK_TITLE_CHARS: usize = 200;
pub const MAX_WORK_DESC_CHARS: usize = 4_000;
pub const MAX_PROFILE_NAME_CHARS: usize = 80;
pub const MAX_PROFILE_BIO_CHARS: usize = 2_000;
pub const MAX_PAYOUT_CHANNEL_CHARS: usize = 60;
pub const MAX_PAYOUT_HANDLE_CHARS: usize = 160;
pub const MAX_REVISION_RETENTION: i64 = 20;

const PROFILE_NOT_FOUND_MSG: &str = "창작자 프로필을 찾을 수 없어요.";
const REVISION_NOT_FOUND_MSG: &str = "작품 버전을 찾을 수 없어요.";
pub(crate) const REVISION_CONFLICT_MSG: &str =
    "다른 곳에서 작품이 먼저 저장되었어요. 최신 버전을 불러와 주세요.";

const SELECT_PUBLIC_PROFILE_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."userId"::text, p."displayName"::text, p."profile"::text, p."isVerifiedCreator"::bool, to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(p."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_profile" AS p INNER JOIN public."user" AS u ON u."id" = p."userId" WHERE p."userId" = $1::text AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const SELECT_OWNER_PROFILE_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."userId"::text, p."displayName"::text, p."profile"::text, p."payoutChannel"::text, (length(btrim(p."payoutHandle")) > 0), p."isVerifiedCreator"::bool, to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(p."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_profile" AS p WHERE p."userId" = $1::text LIMIT 1"#;
const FIND_PROFILE_ID_TX_SQL: &str = r#"SELECT "id"::text FROM public."creator_profile" WHERE "userId" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_PROFILE_SQL: &str = r#"INSERT INTO public."creator_profile" ("id", "userId", "displayName", "profile", "payoutChannel", "payoutHandle", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text, "userId"::text, "displayName"::text, "profile"::text, "payoutChannel"::text, (length(btrim("payoutHandle")) > 0), "isVerifiedCreator"::bool, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_PROFILE_SQL: &str = r#"UPDATE public."creator_profile" SET "displayName" = $2::text, "profile" = $3::text, "payoutChannel" = $4::text, "payoutHandle" = CASE WHEN $5::bool THEN $6::text ELSE "payoutHandle" END, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text RETURNING "id"::text, "userId"::text, "displayName"::text, "profile"::text, "payoutChannel"::text, (length(btrim("payoutHandle")) > 0), "isVerifiedCreator"::bool, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

// creator_work.{createdAt,updatedAt}: naive UTC / creator_work."deletedAt": timestamptz!
const LIST_PUBLIC_WORKS_CLIENT_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, w."titleId"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."format"::text, w."status"::text, w."views"::int4, w."revision"::int4, w."seriesId"::text, w."episodeNo"::int4, w."challengeId"::text, w."remixFromId"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_work" AS w INNER JOIN public."user" AS u ON u."id" = w."userId" WHERE w."status" = 'published' AND w."hidden" = false AND w."deletedAt" IS NULL AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND ($1::text = '' OR w."userId" = $1::text) AND ($2::text = '' OR w."titleId" = $2::text) ORDER BY w."createdAt" DESC, w."id" DESC LIMIT $3::int8 OFFSET $4::int8"#;
const LIST_MY_WORKS_CLIENT_SQL: &str = r#"SELECT w."id"::text, w."titleId"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."format"::text, w."status"::text, w."hidden"::bool, w."views"::int4, w."revision"::int4, w."seriesId"::text, w."episodeNo"::int4, w."challengeId"::text, w."remixFromId"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((w."deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w WHERE w."userId" = $1::text AND ($2::bool OR w."deletedAt" IS NULL) ORDER BY w."updatedAt" DESC, w."id" DESC LIMIT $3::int8 OFFSET $4::int8"#;
const SELECT_WORK_DETAIL_CLIENT_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, w."titleId"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."format"::text, w."pages", w."doc", w."status"::text, w."hidden"::bool, w."views"::int4, w."revision"::int4, w."seriesId"::text, w."episodeNo"::int4, w."challengeId"::text, w."remixFromId"::text, to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((w."deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), EXISTS (SELECT 1 FROM public."creator_work_collaborator" AS c WHERE c."workId" = w."id" AND c."userId" = $2::text AND c."status" = 'active') FROM public."creator_work" AS w WHERE w."id" = $1::text LIMIT 1"#;
pub(crate) const INSERT_WORK_SQL: &str = r#"INSERT INTO public."creator_work" ("id", "userId", "titleId", "title", "description", "cover", "tags", "format", "pages", "doc", "status", "hidden", "revision", "seriesId", "episodeNo", "challengeId", "remixFromId", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::text, $9::jsonb, $10::jsonb, $11::text, $12::bool, 1, $13::text, $14::int4, $15::text, $16::text, timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text, "revision"::int4, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_WORK_SQL: &str = r#"UPDATE public."creator_work" SET "titleId" = $3::text, "title" = $4::text, "description" = $5::text, "cover" = $6::text, "tags" = $7::jsonb, "format" = $8::text, "pages" = $9::jsonb, "doc" = $10::jsonb, "status" = $11::text, "seriesId" = $12::text, "episodeNo" = $13::int4, "challengeId" = $14::text, "revision" = "revision" + 1, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "revision" = $2::int4 AND "revision" < 2147483647 AND "deletedAt" IS NULL RETURNING "revision"::int4, to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_LOCKED_WORK_STATE_SQL: &str = r#"SELECT "titleId"::text, "title"::text, "description"::text, "cover"::text, "tags", "format"::text, "pages", "doc", "status"::text, "hidden"::bool, "seriesId"::text, "episodeNo"::int4, "challengeId"::text, "remixFromId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;
const REVISION_LIMIT_MSG: &str = "작품 revision 상한에 도달해 더 저장할 수 없어요.";

/// `PATCH` 요청에서 실제로 전달된 필드만 담는다. 생략된 필드는 트랜잭션 내 `FOR UPDATE` 행에서 병합한다.
#[derive(Debug, Clone, Default)]
pub struct WorkUpdatePatch {
    pub title_id: Option<Option<String>>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub cover: Option<String>,
    pub tags: Option<Value>,
    pub format: Option<String>,
    pub pages: Option<Value>,
    pub doc: Option<Value>,
    pub status: Option<String>,
    pub series_id: Option<Option<String>>,
    pub challenge_id: Option<Option<String>>,
    pub reader_capabilities: Vec<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct LockedWorkRow {
    pub title_id: Option<String>,
    pub title: String,
    pub description: String,
    pub cover: String,
    pub tags: Value,
    pub format: String,
    pub pages: Value,
    pub doc: Value,
    pub status: String,
    pub hidden: bool,
    pub series_id: Option<String>,
    pub episode_no: Option<i32>,
    pub challenge_id: Option<String>,
    pub remix_from_id: Option<String>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct PatchPresence {
    pub doc_provided: bool,
    pub pages_provided: bool,
    pub status_provided: bool,
    pub series_provided: bool,
    pub challenge_provided: bool,
}

pub(crate) fn merge_patch_into_locked_payload(
    locked: &LockedWorkRow,
    patch: WorkUpdatePatch,
) -> (WorkPayload, PatchPresence, Vec<String>) {
    let presence = PatchPresence {
        doc_provided: patch.doc.is_some(),
        pages_provided: patch.pages.is_some(),
        status_provided: patch.status.is_some(),
        series_provided: patch.series_id.is_some(),
        challenge_provided: patch.challenge_id.is_some(),
    };
    let payload = WorkPayload {
        title_id: patch.title_id.unwrap_or_else(|| locked.title_id.clone()),
        title: patch.title.unwrap_or_else(|| locked.title.clone()),
        description: patch.description.unwrap_or_else(|| locked.description.clone()),
        cover: patch.cover.unwrap_or_else(|| locked.cover.clone()),
        tags: patch.tags.unwrap_or_else(|| locked.tags.clone()),
        format: patch.format.unwrap_or_else(|| locked.format.clone()),
        pages: patch.pages.unwrap_or_else(|| locked.pages.clone()),
        doc: patch.doc.unwrap_or_else(|| locked.doc.clone()),
        status: patch.status.unwrap_or_else(|| locked.status.clone()),
        series_id: patch.series_id.unwrap_or_else(|| locked.series_id.clone()),
        episode_no: locked.episode_no,
        challenge_id: patch.challenge_id.unwrap_or_else(|| locked.challenge_id.clone()),
        remix_from_id: locked.remix_from_id.clone(),
    };
    (payload, presence, patch.reader_capabilities)
}

pub(crate) const INSERT_REVISION_SQL: &str = r#"INSERT INTO public."creator_work_revision" ("workId", "revision", "snapshot", "restoredFromRevision", "createdAt") VALUES ($1::text, $2::int4, $3::jsonb, $4::int4, now())"#;
pub(crate) const PRUNE_OLD_REVISIONS_SQL: &str = r#"DELETE FROM public."creator_work_revision" WHERE "workId" = $1::text AND "revision" NOT IN (SELECT "revision" FROM public."creator_work_revision" WHERE "workId" = $1::text ORDER BY "revision" DESC LIMIT $2::int8) AND NOT EXISTS (SELECT 1 FROM public."creator_work_release" AS rel WHERE rel."workId" = "creator_work_revision"."workId" AND rel."workRevision" = "creator_work_revision"."revision")"#;
const LIST_REVISIONS_CLIENT_SQL: &str = r#"SELECT r."workId"::text, r."revision"::int4, r."restoredFromRevision"::int4, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_revision" AS r INNER JOIN public."creator_work" AS w ON w."id" = r."workId" WHERE r."workId" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL ORDER BY r."revision" DESC LIMIT $3::int8"#;
const GET_REVISION_CLIENT_SQL: &str = r#"SELECT r."workId"::text, r."revision"::int4, r."snapshot", r."restoredFromRevision"::int4, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_revision" AS r INNER JOIN public."creator_work" AS w ON w."id" = r."workId" WHERE r."workId" = $1::text AND r."revision" = $2::int4 AND w."userId" = $3::text AND w."deletedAt" IS NULL LIMIT 1"#;
const GET_REVISION_FOR_RESTORE_SQL: &str = r#"SELECT "snapshot" FROM public."creator_work_revision" WHERE "workId" = $1::text AND "revision" = $2::int4 LIMIT 1"#;

#[derive(Debug, Clone)]
pub struct UpsertProfileInput {
    pub display_name: String,
    pub profile: String,
    pub payout_channel: String,
    pub payout_handle: Option<String>,
}

#[derive(Debug, Clone)]
pub struct WorkPayload {
    pub title_id: Option<String>,
    pub title: String,
    pub description: String,
    pub cover: String,
    pub tags: Value,
    pub format: String,
    pub pages: Value,
    pub doc: Value,
    pub status: String,
    pub series_id: Option<String>,
    pub episode_no: Option<i32>,
    pub challenge_id: Option<String>,
    pub remix_from_id: Option<String>,
}

pub fn is_valid_work_format(raw: &str) -> bool {
    matches!(raw, "cuttoon" | "upload")
}

pub fn is_valid_work_status(raw: &str) -> bool {
    matches!(raw, "draft" | "published")
}

fn validate_work_payload(p: &WorkPayload) -> Result<(), PgRwError> {
    let _ = normalize_non_empty_text(&p.title, MAX_WORK_TITLE_CHARS, INVALID_INPUT_MSG)?;
    let _ = normalize_bounded_text(&p.description, MAX_WORK_DESC_CHARS, INVALID_INPUT_MSG)?;
    if !is_valid_work_format(&p.format) || !is_valid_work_status(&p.status) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    if !p.tags.is_array() || !p.pages.is_array() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    require_json_object(&p.doc, INVALID_INPUT_MSG)
}

fn build_snapshot_json(p: &WorkPayload) -> Value {
    json!({
        "titleId": p.title_id, "title": p.title.trim(), "description": p.description.trim(),
        "cover": p.cover, "tags": p.tags, "format": p.format, "pages": p.pages, "doc": p.doc,
        "status": p.status, "seriesId": p.series_id, "episodeNo": p.episode_no,
        "challengeId": p.challenge_id, "remixFromId": p.remix_from_id,
    })
}

fn decode_owner_profile_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "userId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "displayName": row.try_get::<_, String>(2).map_err(decode_err)?,
        "profile": row.try_get::<_, String>(3).map_err(decode_err)?,
        "payoutChannel": row.try_get::<_, String>(4).map_err(decode_err)?,
        "hasPayoutHandle": row.try_get::<_, bool>(5).map_err(decode_err)?,
        "isVerifiedCreator": row.try_get::<_, bool>(6).map_err(decode_err)?,
        "createdAt": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
    }))
}

pub fn get_public_creator_profile(pool: &PgRwPool, user_id: &str) -> Result<Value, PgRwError> {
    let uid = normalize_id(user_id, MAX_ID_UTF16_LEN, PROFILE_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(SELECT_PUBLIC_PROFILE_CLIENT_SQL, &[&uid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(PROFILE_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "userId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "displayName": row.try_get::<_, String>(2).map_err(decode_err)?,
                "profile": row.try_get::<_, String>(3).map_err(decode_err)?,
                "isVerifiedCreator": row.try_get::<_, bool>(4).map_err(decode_err)?,
                "createdAt": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "authorName": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "avatar": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
            }))
        })
    })
}

pub fn get_owner_creator_profile(pool: &PgRwPool, actor_id: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_OWNER_PROFILE_CLIENT_SQL, &[&actor]).await.map_err(map_creator_pg_error)?;
            row.as_ref().map(decode_owner_profile_row).transpose()
        })
    })
}

pub fn upsert_creator_profile(pool: &PgRwPool, actor_id: &str, input: UpsertProfileInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let display_name = normalize_bounded_text(&input.display_name, MAX_PROFILE_NAME_CHARS, INVALID_INPUT_MSG)?;
    let profile = normalize_bounded_text(&input.profile, MAX_PROFILE_BIO_CHARS, INVALID_INPUT_MSG)?;
    let payout_channel = normalize_bounded_text(&input.payout_channel, MAX_PAYOUT_CHANNEL_CHARS, INVALID_INPUT_MSG)?;
    let (update_handle, payout_handle) = match input.payout_handle {
        Some(raw) => (true, normalize_bounded_text(&raw, MAX_PAYOUT_HANDLE_CHARS, INVALID_INPUT_MSG)?),
        None => (false, String::new()),
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let existing = tx.query_opt(FIND_PROFILE_ID_TX_SQL, &[&actor]).await.map_err(map_creator_pg_error)?;
            let row = match existing {
                Some(found) => {
                    let id: String = found.try_get(0).map_err(decode_err)?;
                    tx.query_one(UPDATE_PROFILE_SQL, &[&id, &display_name, &profile, &payout_channel, &update_handle, &payout_handle]).await.map_err(map_creator_pg_error)?
                }
                None => {
                    let id = random_uuid_v4();
                    tx.query_one(INSERT_PROFILE_SQL, &[&id, &actor, &display_name, &profile, &payout_channel, &payout_handle]).await.map_err(map_creator_pg_error)?
                }
            };
            decode_owner_profile_row(&row)
        })
    })
}

pub fn list_public_works(
    pool: &PgRwPool,
    creator_user_id: Option<&str>,
    title_id: Option<&str>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Value, PgRwError> {
    let uid = creator_user_id.map(str::trim).unwrap_or("").to_string();
    let tid = title_id.map(str::trim).unwrap_or("").to_string();
    let lim = clamp_limit(limit, 24, 100);
    let off = offset.unwrap_or(0).max(0);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUBLIC_WORKS_CLIENT_SQL, &[&uid, &tid, &lim, &off]).await.map_err(map_creator_pg_error)?;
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
            Ok(json!({ "items": items, "limit": lim, "offset": off }))
        })
    })
}

pub fn list_my_works(
    pool: &PgRwPool,
    actor_id: &str,
    include_trashed: bool,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lim = clamp_limit(limit, 30, 100);
    let off = offset.unwrap_or(0).max(0);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_MY_WORKS_CLIENT_SQL, &[&actor, &include_trashed, &lim, &off]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "titleId": r.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    "title": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "cover": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "tags": r.try_get::<_, Value>(5).map_err(decode_err)?,
                    "format": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "hidden": r.try_get::<_, bool>(8).map_err(decode_err)?,
                    "views": r.try_get::<_, i32>(9).map_err(decode_err)?,
                    "revision": r.try_get::<_, i32>(10).map_err(decode_err)?,
                    "seriesId": r.try_get::<_, Option<String>>(11).map_err(decode_err)?,
                    "episodeNo": r.try_get::<_, Option<i32>>(12).map_err(decode_err)?,
                    "challengeId": r.try_get::<_, Option<String>>(13).map_err(decode_err)?,
                    "remixFromId": r.try_get::<_, Option<String>>(14).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, Option<String>>(15).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, Option<String>>(16).map_err(decode_err)?,
                    "deletedAt": r.try_get::<_, Option<String>>(17).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items, "limit": lim, "offset": off }))
        })
    })
}

pub fn get_work_detail(pool: &PgRwPool, work_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let viewer = optional_viewer_id(viewer_id).unwrap_or_default();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(SELECT_WORK_DETAIL_CLIENT_SQL, &[&wid, &viewer]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = r.try_get(1).map_err(decode_err)?;
            let status: String = r.try_get(10).map_err(decode_err)?;
            let hidden: bool = r.try_get(11).map_err(decode_err)?;
            let deleted_at: Option<String> = r.try_get(20).map_err(decode_err)?;
            let is_collab: bool = r.try_get(21).map_err(decode_err)?;
            let is_owner = !viewer.is_empty() && viewer == owner_id;
            let is_public = status == "published" && !hidden && deleted_at.is_none();
            if !is_public && !is_owner && !(is_collab && deleted_at.is_none()) {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?, "userId": owner_id,
                "titleId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "title": r.try_get::<_, String>(3).map_err(decode_err)?,
                "description": r.try_get::<_, String>(4).map_err(decode_err)?,
                "cover": r.try_get::<_, String>(5).map_err(decode_err)?,
                "tags": r.try_get::<_, Value>(6).map_err(decode_err)?,
                "format": r.try_get::<_, String>(7).map_err(decode_err)?,
                "pages": r.try_get::<_, Value>(8).map_err(decode_err)?,
                "doc": if is_owner || is_collab { r.try_get::<_, Value>(9).map_err(decode_err)? } else { crate::http_types::json_empty_object() },
                "status": status, "hidden": hidden,
                "views": r.try_get::<_, i32>(12).map_err(decode_err)?,
                "revision": r.try_get::<_, i32>(13).map_err(decode_err)?,
                "seriesId": r.try_get::<_, Option<String>>(14).map_err(decode_err)?,
                "episodeNo": r.try_get::<_, Option<i32>>(15).map_err(decode_err)?,
                "challengeId": r.try_get::<_, Option<String>>(16).map_err(decode_err)?,
                "remixFromId": r.try_get::<_, Option<String>>(17).map_err(decode_err)?,
                "createdAt": r.try_get::<_, Option<String>>(18).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, Option<String>>(19).map_err(decode_err)?,
                "deletedAt": deleted_at,
            }))
        })
    })
}

pub fn create_work(pool: &PgRwPool, actor_id: &str, payload: WorkPayload) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    validate_work_payload(&payload)?;
    let snapshot = build_snapshot_json(&payload);
    let title = payload.title.trim().to_string();
    let description = payload.description.trim().to_string();
    let work_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let row = tx.query_one(INSERT_WORK_SQL, &[
                &work_id, &actor, &payload.title_id, &title, &description, &payload.cover,
                &payload.tags, &payload.format, &payload.pages, &payload.doc, &payload.status,
                &false, &payload.series_id, &payload.episode_no, &payload.challenge_id, &payload.remix_from_id,
            ]).await.map_err(map_creator_pg_error)?;
            let rev: i32 = row.try_get(1).map_err(decode_err)?;
            tx.execute(INSERT_REVISION_SQL, &[&work_id, &rev, &snapshot, &Option::<i32>::None]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?, "revision": rev,
                "createdAt": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn update_work_with_revision_checked(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    expected_revision: Option<i32>,
    patch: WorkUpdatePatch,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if expected_revision.is_some_and(|r| r < 1) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            // Canonical lock order: work advisory lock -> user FOR SHARE -> creator_work FOR UPDATE.
            acquire_work_advisory_lock_tx(tx, &wid).await?;
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            if work.owner_user_id != locked_actor.user_id {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(exp) = expected_revision {
                if work.revision != exp {
                    return Err(PgRwError::Conflict {
                        code: Some(ERR_CODE_REVISION_CONFLICT.to_string()),
                        message: REVISION_CONFLICT_MSG.to_string(),
                        details: Some(json!({ "currentRevision": work.revision })),
                    });
                }
            }
            if work.revision == i32::MAX {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_LIMIT_MSG));
            }
            let r = tx
                .query_opt(SELECT_LOCKED_WORK_STATE_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()))?;
            let locked = LockedWorkRow {
                title_id: r.try_get(0).map_err(decode_err)?,
                title: r.try_get(1).map_err(decode_err)?,
                description: r.try_get(2).map_err(decode_err)?,
                cover: r.try_get(3).map_err(decode_err)?,
                tags: r.try_get(4).map_err(decode_err)?,
                format: r.try_get(5).map_err(decode_err)?,
                pages: r.try_get(6).map_err(decode_err)?,
                doc: r.try_get(7).map_err(decode_err)?,
                status: r.try_get(8).map_err(decode_err)?,
                hidden: r.try_get(9).map_err(decode_err)?,
                series_id: r.try_get(10).map_err(decode_err)?,
                episode_no: r.try_get(11).map_err(decode_err)?,
                challenge_id: r.try_get(12).map_err(decode_err)?,
                remix_from_id: r.try_get(13).map_err(decode_err)?,
            };
            let (mut payload, flags, reader_caps) = merge_patch_into_locked_payload(&locked, patch);
            validate_work_payload(&payload)?;
            let (final_series, final_episode, final_challenge, bump_series_id) =
                validate_series_and_challenge_tx(
                    tx,
                    SeriesChallengeCtx {
                        actor_user_id: &locked_actor.user_id,
                        locked_series_id: locked.series_id.as_deref(),
                        locked_episode_no: locked.episode_no,
                        next_series_id: payload.series_id.as_deref(),
                        series_provided: flags.series_provided,
                        locked_challenge_id: locked.challenge_id.as_deref(),
                        next_challenge_id: payload.challenge_id.as_deref(),
                        challenge_provided: flags.challenge_provided,
                    },
                )
                .await?;
            payload.series_id = final_series;
            payload.episode_no = final_episode;
            payload.challenge_id = final_challenge;
            preserve_release_authority_tx(
                tx,
                &wid,
                &mut payload,
                flags.doc_provided,
                flags.status_provided,
                &locked.doc,
                true,
            )
            .await?;
            assert_public_draft_save_boundary(
                &wid,
                &locked.doc,
                &payload.doc,
                &payload.pages,
                flags.pages_provided,
                flags.doc_provided,
                &payload.status,
                &locked.status,
                &reader_caps,
                true,
            )?;
            if flags.doc_provided {
                admit_role_pipeline_full_document_tx(tx, &actor, &wid, &payload.doc).await?;
                assert_legacy_pigment_archive_rest_tx(
                    tx,
                    &wid,
                    &locked.doc,
                    &payload.doc,
                    &reader_caps,
                )
                .await?;
            }
            let native_main_line = assert_bg3d_rest_document_tx(
                tx,
                &wid,
                &locked.doc,
                &payload.doc,
                &reader_caps,
            )
            .await?;
            let cover_val = Value::String(payload.cover.clone());
            assert_linked_3d_pass_assets_tx(
                tx,
                &wid,
                &cover_val,
                &payload.pages,
                &payload.doc,
                &native_main_line,
            )
            .await?;
            if flags.status_provided {
                assert_draft_collab_status_mutation_allowed_tx(
                    tx,
                    &wid,
                    locked.hidden,
                    true,
                    &payload.status,
                )
                .await?;
            }
            let title = payload.title.trim().to_string();
            let description = payload.description.trim().to_string();
            let snapshot = build_snapshot_json(&payload);
            let Some(updated) = tx.query_opt(UPDATE_WORK_SQL, &[
                &wid, &work.revision, &payload.title_id, &title, &description, &payload.cover,
                &payload.tags, &payload.format, &payload.pages, &payload.doc, &payload.status,
                &payload.series_id, &payload.episode_no, &payload.challenge_id,
            ]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::Conflict {
                    code: Some(ERR_CODE_REVISION_CONFLICT.to_string()),
                    message: REVISION_CONFLICT_MSG.to_string(),
                    details: Some(json!({ "currentRevision": work.revision })),
                });
            };
            let new_rev: i32 = updated.try_get(0).map_err(decode_err)?;
            tx.execute(INSERT_REVISION_SQL, &[&wid, &new_rev, &snapshot, &Option::<i32>::None]).await.map_err(map_creator_pg_error)?;
            if payload.status == "published" {
                insert_legacy_work_release_tx(tx, &wid, &locked_actor.user_id, new_rev, &snapshot).await?;
            }
            tx.execute(PRUNE_OLD_REVISIONS_SQL, &[&wid, &MAX_REVISION_RETENTION]).await.map_err(map_creator_pg_error)?;
            if let Some(sid) = bump_series_id {
                tx.execute(TOUCH_SERIES_SQL, &[&sid]).await.map_err(map_creator_pg_error)?;
            }
            Ok(json!({ "id": wid, "revision": new_rev, "updatedAt": updated.try_get::<_, Option<String>>(1).map_err(decode_err)? }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

pub fn list_work_revisions(pool: &PgRwPool, actor_id: &str, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, MAX_REVISION_RETENTION, 50);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_REVISIONS_CLIENT_SQL, &[&wid, &actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "revision": r.try_get::<_, i32>(1).map_err(decode_err)?,
                    "restoredFromRevision": r.try_get::<_, Option<i32>>(2).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(3).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn get_work_revision(pool: &PgRwPool, actor_id: &str, work_id: &str, revision: i32) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if revision < 1 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_REVISION_CLIENT_SQL, &[&wid, &revision, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(REVISION_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "revision": r.try_get::<_, i32>(1).map_err(decode_err)?,
                "snapshot": r.try_get::<_, Value>(2).map_err(decode_err)?,
                "restoredFromRevision": r.try_get::<_, Option<i32>>(3).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn restore_work_revision(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    expected_revision: i32,
    target_revision: i32,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if expected_revision < 1 || target_revision < 1 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            if work.revision != expected_revision { return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG)); }
            let Some(snap_row) = tx.query_opt(GET_REVISION_FOR_RESTORE_SQL, &[&wid, &target_revision]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(REVISION_NOT_FOUND_MSG.to_string()));
            };
            let snap: Value = snap_row.try_get(0).map_err(decode_err)?;
            let str_opt = |k: &str| snap.get(k).and_then(Value::as_str).map(str::to_string);
            let title = str_opt("title").unwrap_or_else(|| "제목 없음".to_string());
            let format = str_opt("format").filter(|f| is_valid_work_format(f)).unwrap_or_else(|| "cuttoon".to_string());
            let status = str_opt("status").filter(|s| is_valid_work_status(s)).unwrap_or_else(|| "draft".to_string());
            let tags = snap.get("tags").filter(|v| v.is_array()).cloned().unwrap_or_else(|| json!([]));
            let pages = snap.get("pages").filter(|v| v.is_array()).cloned().unwrap_or_else(|| json!([]));
            let doc = snap.get("doc").filter(|v| v.is_object()).cloned().unwrap_or_else(crate::http_types::json_empty_object);
            let episode_no = snap.get("episodeNo").and_then(Value::as_i64).and_then(|v| i32::try_from(v).ok());
            let updated = tx.query_one(UPDATE_WORK_SQL, &[
                &wid, &expected_revision, &str_opt("titleId"), &title, &str_opt("description").unwrap_or_default(),
                &str_opt("cover").unwrap_or_default(), &tags, &format, &pages, &doc, &status,
                &str_opt("seriesId"), &episode_no, &str_opt("challengeId"),
            ]).await.map_err(map_creator_pg_error)?;
            let new_rev: i32 = updated.try_get(0).map_err(decode_err)?;
            tx.execute(INSERT_REVISION_SQL, &[&wid, &new_rev, &snap, &Some(target_revision)]).await.map_err(map_creator_pg_error)?;
            tx.execute(PRUNE_OLD_REVISIONS_SQL, &[&wid, &MAX_REVISION_RETENTION]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "id": wid, "revision": new_rev, "restoredFromRevision": target_revision, "updatedAt": updated.try_get::<_, Option<String>>(1).map_err(decode_err)? }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_bare_for_update_on_join,
        assert_no_runtime_ddl, assert_no_secret_or_object_path_projection,
        assert_sequential_placeholders, assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 16] = [
        (SELECT_PUBLIC_PROFILE_CLIENT_SQL, 1),
        (SELECT_OWNER_PROFILE_CLIENT_SQL, 1),
        (FIND_PROFILE_ID_TX_SQL, 1),
        (INSERT_PROFILE_SQL, 6),
        (UPDATE_PROFILE_SQL, 6),
        (LIST_PUBLIC_WORKS_CLIENT_SQL, 4),
        (LIST_MY_WORKS_CLIENT_SQL, 4),
        (SELECT_WORK_DETAIL_CLIENT_SQL, 2),
        (INSERT_WORK_SQL, 16),
        (UPDATE_WORK_SQL, 14),
        (SELECT_LOCKED_WORK_STATE_SQL, 1),
        (INSERT_REVISION_SQL, 4),
        (PRUNE_OLD_REVISIONS_SQL, 2),
        (LIST_REVISIONS_CLIENT_SQL, 3),
        (GET_REVISION_CLIENT_SQL, 3),
        (GET_REVISION_FOR_RESTORE_SQL, 2),
    ];

    #[test]
    fn enforces_zero_ddl_lock_free_reads_and_deleted_at_timestamptz() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_bare_for_update_on_join(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            SELECT_PUBLIC_PROFILE_CLIENT_SQL, SELECT_OWNER_PROFILE_CLIENT_SQL,
            LIST_PUBLIC_WORKS_CLIENT_SQL, LIST_MY_WORKS_CLIENT_SQL,
            SELECT_WORK_DETAIL_CLIENT_SQL, LIST_REVISIONS_CLIENT_SQL, GET_REVISION_CLIENT_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        for sql in [
            SELECT_PUBLIC_PROFILE_CLIENT_SQL, SELECT_OWNER_PROFILE_CLIENT_SQL,
            INSERT_PROFILE_SQL, UPDATE_PROFILE_SQL, LIST_PUBLIC_WORKS_CLIENT_SQL,
            INSERT_WORK_SQL, UPDATE_WORK_SQL,
        ] {
            assert_naive_utc_sql(sql);
        }
        for sql in [LIST_MY_WORKS_CLIENT_SQL, SELECT_WORK_DETAIL_CLIENT_SQL] {
            assert_tz_utc_to_char(sql, r#"w."deletedAt""#);
            assert!(sql.contains(r#"to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
            assert!(sql.contains(r#"to_char(w."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
        }
        assert_tz_utc_to_char(LIST_REVISIONS_CLIENT_SQL, r#"r."createdAt""#);
        assert_tz_utc_to_char(GET_REVISION_CLIENT_SQL, r#"r."createdAt""#);
    }
}
