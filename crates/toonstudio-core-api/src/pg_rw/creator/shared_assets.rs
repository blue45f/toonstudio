#![forbid(unsafe_code)]
//! 공유 소재(`creator_asset`, `creator_asset_report`) PostgreSQL 17 직접 R/W 저장소 (`0013`).
//!
//! - naive UTC: `creator_asset."createdAt"`, `"user"."createdAt"`.
//! - `timestamptz`: `creator_asset.{rightsConfirmedAt,reviewedAt}`, `creator_asset_report.{createdAt,reviewedAt}`.
//! - 잠금 순서: `"user" FOR SHARE`를 `creator_asset FOR UPDATE`보다 먼저 획득한다.

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::shared_asset_media::{
    assert_response_budget, asset_license_meta, escape_like_pattern, is_valid_asset_kind,
    is_valid_asset_license_db, is_valid_asset_moderation_status, is_valid_asset_report_reason,
    is_valid_asset_report_status, is_valid_asset_sort, normalize_asset_tags,
    resolve_preview_projection, validate_asset_payload, validate_preview_payload,
    CATALOG_MAX_PAGE_SIZE, LEGACY_FULL_MAX_PAGE_SIZE, MAX_ASSET_ATTRIBUTION_CHARS,
    MAX_ASSET_DESC_CHARS, MAX_ASSET_MODERATION_NOTE_CHARS, MAX_ASSET_NAME_CHARS,
    MAX_ASSET_REPORT_DETAILS_CHARS, MODERATION_MAX_PAGE_SIZE, QA_USER_ID_PREFIX,
};
use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, map_creator_pg_error, normalize_bounded_text,
    normalize_id, normalize_non_empty_text, optional_viewer_id, require_active_user_for_share_tx,
    require_actor_id, unique_violation_constraint, ERR_CODE_CONSTRAINT_VIOLATION,
    ERR_CODE_DUPLICATE_CONFLICT, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const ASSET_NOT_FOUND_MSG: &str = "사용할 수 있는 공개 소재를 찾지 못했어요.";
const ASSET_MOD_FORBIDDEN_MSG: &str = "관리자만 소재 신고를 검수할 수 있어요.";
const ASSET_DUP_MSG: &str = "같은 소재를 이미 공유했어요.";
const ASSET_REPORT_DUP_MSG: &str = "이미 이 소재를 신고했어요.";
const ASSET_SELF_REPORT_MSG: &str = "자신이 공유한 소재는 신고할 수 없어요.";
const ASSET_DELETE_FORBIDDEN_MSG: &str = "올린 사람만 삭제할 수 있어요.";
const ASSET_MOD_NOT_FOUND_MSG: &str = "검수할 소재를 찾지 못했어요.";

const CHECK_ACTIVE_STAFF_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;

const SELECT_SHARED_ASSETS_FULL_SQL: &str = r#"SELECT a."id"::text, a."userId"::text, a."name"::text, a."description"::text, a."tags", a."dataUrl"::text, a."width"::int4, a."height"::int4, a."kind"::text, a."license"::text, a."attributionText"::text, a."containsAi"::bool, a."moderationStatus"::text, a."reportCount"::int4, a."downloads"::int4, to_char(a."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_asset" AS a LEFT JOIN public."user" AS u ON u."id" = a."userId" WHERE a."hidden" = false AND ($1::text = '' OR a."userId" = $1::text) AND ($2::bool OR (a."moderationStatus" = 'published' AND a."rightsConfirmedAt" IS NOT NULL AND COALESCE(a."userId", '') NOT LIKE 'test-user-%' AND (u."id" IS NULL OR (u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL)))) AND ($3::text = '' OR a."name" ILIKE '%' || $3::text || '%' ESCAPE '\' OR a."description" ILIKE '%' || $3::text || '%' ESCAPE '\' OR COALESCE(u."name", '') ILIKE '%' || $3::text || '%' ESCAPE '\' OR a."tags"::text ILIKE '%' || $3::text || '%' ESCAPE '\') AND ($4::text = '' OR a."tags" @> jsonb_build_array($4::text)) AND ($5::text = '' OR a."license" = $5::text) AND ($6::text = '' OR a."kind" = $6::text) ORDER BY CASE WHEN $7::text = 'popular' THEN a."downloads" ELSE 0 END DESC, CASE WHEN $7::text = 'name' THEN a."name" ELSE '' END ASC, a."createdAt" DESC NULLS LAST, a."id" DESC LIMIT $8::int8 OFFSET $9::int8"#;

const SELECT_SHARED_ASSET_CATALOG_SQL: &str = r#"SELECT a."id"::text, a."userId"::text, a."name"::text, a."description"::text, a."tags", CASE WHEN octet_length(a."previewDataUrl") BETWEEN 1 AND 180000 THEN a."previewDataUrl" ELSE NULL END::text, a."previewWidth"::int4, a."previewHeight"::int4, a."previewMimeType"::text, a."previewByteSize"::int4, a."previewContentHash"::text, a."width"::int4, a."height"::int4, a."kind"::text, a."license"::text, a."attributionText"::text, a."containsAi"::bool, a."moderationStatus"::text, a."reportCount"::int4, a."downloads"::int4, to_char(a."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_asset" AS a LEFT JOIN public."user" AS u ON u."id" = a."userId" WHERE a."hidden" = false AND ($1::text = '' OR a."userId" = $1::text) AND ($2::bool OR (a."moderationStatus" = 'published' AND a."rightsConfirmedAt" IS NOT NULL AND COALESCE(a."userId", '') NOT LIKE 'test-user-%' AND (u."id" IS NULL OR (u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL)))) AND ($3::text = '' OR a."name" ILIKE '%' || $3::text || '%' ESCAPE '\' OR a."description" ILIKE '%' || $3::text || '%' ESCAPE '\' OR COALESCE(u."name", '') ILIKE '%' || $3::text || '%' ESCAPE '\' OR a."tags"::text ILIKE '%' || $3::text || '%' ESCAPE '\') AND ($4::text = '' OR a."tags" @> jsonb_build_array($4::text)) AND ($5::text = '' OR a."license" = $5::text) AND ($6::text = '' OR a."kind" = $6::text) ORDER BY CASE WHEN $7::text = 'popular' THEN a."downloads" ELSE 0 END DESC, CASE WHEN $7::text = 'name' THEN a."name" ELSE '' END ASC, a."createdAt" DESC NULLS LAST, a."id" DESC LIMIT $8::int8 OFFSET $9::int8"#;

const SELECT_ASSET_CONTENT_SQL: &str = r#"SELECT a."id"::text, a."userId"::text, a."dataUrl"::text, a."width"::int4, a."height"::int4, a."kind"::text, a."mimeType"::text, a."byteSize"::int4, a."contentHash"::text, a."hidden"::bool, a."moderationStatus"::text, (a."rightsConfirmedAt" IS NOT NULL) FROM public."creator_asset" AS a WHERE a."id" = $1::text LIMIT 1"#;

const LIST_ASSET_MODERATION_QUEUE_SQL: &str = r#"SELECT r."id"::text, r."reason"::text, r."details"::text, r."status"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r."reporterId"::text, a."id"::text, a."userId"::text, a."name"::text, a."description"::text, a."tags", CASE WHEN octet_length(a."previewDataUrl") BETWEEN 1 AND 180000 THEN a."previewDataUrl" ELSE NULL END::text, a."previewWidth"::int4, a."previewHeight"::int4, a."previewMimeType"::text, a."previewByteSize"::int4, a."previewContentHash"::text, a."width"::int4, a."height"::int4, a."kind"::text, a."license"::text, a."attributionText"::text, a."containsAi"::bool, a."moderationStatus"::text, a."reportCount"::int4, a."downloads"::int4, to_char(a."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_asset_report" AS r INNER JOIN public."creator_asset" AS a ON a."id" = r."assetId" LEFT JOIN public."user" AS u ON u."id" = a."userId" WHERE r."status" = $1::text ORDER BY r."createdAt" DESC, r."id" DESC LIMIT $2::int8 OFFSET $3::int8"#;

const SELECT_ACTOR_DISPLAY_SQL: &str = r#"SELECT "name"::text, "avatar"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;

const INSERT_SHARED_ASSET_SQL: &str = r#"INSERT INTO public."creator_asset" ("id", "userId", "name", "description", "tags", "dataUrl", "width", "height", "kind", "mimeType", "byteSize", "contentHash", "previewDataUrl", "previewWidth", "previewHeight", "previewMimeType", "previewByteSize", "previewContentHash", "license", "attributionText", "containsAi", "rightsConfirmedAt", "moderationStatus", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::text, $7::int4, $8::int4, $9::text, $10::text, $11::int4, $12::text, $13::text, $14::int4, $15::int4, $16::text, $17::int4, $18::text, $19::text, $20::text, $21::bool, now(), 'published', timezone('UTC', now())) RETURNING to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const LOCK_ASSET_FOR_DELETE_SQL: &str = r#"SELECT "userId"::text, "reportCount"::int4, "moderationStatus"::text, ("reviewedAt" IS NOT NULL) FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const CHECK_OPEN_ASSET_REPORT_SQL: &str = r#"SELECT 1 FROM public."creator_asset_report" WHERE "assetId" = $1::text AND "status" = 'open' LIMIT 1"#;
const HIDE_ASSET_ADMIN_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true, "moderationStatus" = 'rejected', "moderationNote" = '관리자가 신고 증거를 보존한 채 에셋을 비공개 처리했습니다.', "reviewedBy" = $2::text, "reviewedAt" = now() WHERE "id" = $1::text"#;
const HIDE_ASSET_WITHDRAW_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true, "moderationStatus" = 'under_review', "moderationNote" = '소유자가 신고 검수 중 공유를 철회했습니다.' WHERE "id" = $1::text"#;
const HIDE_ASSET_ONLY_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true WHERE "id" = $1::text"#;
const DELETE_ASSET_SQL: &str = r#"DELETE FROM public."creator_asset" WHERE "id" = $1::text"#;

const LOCK_ASSET_FOR_REPORT_SQL: &str = r#"SELECT "userId"::text, "hidden"::bool, "moderationStatus"::text FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_ASSET_REPORT_SQL: &str = r#"INSERT INTO public."creator_asset_report" ("id", "assetId", "reporterId", "reason", "details", "status", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'open', now())"#;
const INCREMENT_ASSET_REPORT_COUNT_SQL: &str = r#"UPDATE public."creator_asset" SET "reportCount" = "reportCount" + 1 WHERE "id" = $1::text RETURNING "reportCount"::int4"#;

const LOCK_ASSET_FOR_MOD_SQL: &str = r#"SELECT ("rightsConfirmedAt" IS NOT NULL) FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const UPDATE_ASSET_MODERATION_SQL: &str = r#"UPDATE public."creator_asset" SET "moderationStatus" = $2::text, "moderationNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = now() WHERE "id" = $1::text"#;
const RESOLVE_OPEN_ASSET_REPORTS_SQL: &str = r#"UPDATE public."creator_asset_report" SET "status" = $2::text, "resolutionNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = now() WHERE "assetId" = $1::text AND "status" = 'open'"#;

const BUMP_ASSET_DOWNLOADS_SQL: &str = r#"UPDATE public."creator_asset" SET "downloads" = "downloads" + 1 WHERE "id" = $1::text AND "hidden" = false AND "moderationStatus" = 'published' AND "rightsConfirmedAt" IS NOT NULL AND COALESCE("userId", '') NOT LIKE 'test-user-%'"#;

#[derive(Debug, Clone, Default)]
pub struct SharedAssetListFilter {
    pub mine: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub search: Option<String>,
    pub tag: Option<String>,
    pub license: Option<String>,
    pub kind: Option<String>,
    pub sort: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PublishSharedAssetInput {
    pub name: String,
    pub description: String,
    pub tags: Value,
    pub data_url: String,
    pub width: i32,
    pub height: i32,
    pub preview_data_url: String,
    pub preview_width: i32,
    pub preview_height: i32,
    pub kind: String,
    pub license: String,
    pub attribution_text: String,
    pub contains_ai: bool,
    pub rights_confirmed: bool,
}

struct CleanAssetListFilter {
    mine_uid: String, owner_view: bool, search: String, tag: String,
    license: String, kind: String, sort: String, offset: i64,
}

fn clean_list_filter(
    viewer_id: Option<&str>,
    f: SharedAssetListFilter,
) -> Result<CleanAssetListFilter, PgRwError> {
    let viewer = optional_viewer_id(viewer_id);
    let mine_uid = if f.mine {
        viewer.clone().unwrap_or_default()
    } else {
        String::new()
    };
    let owner_view = f.mine && !mine_uid.is_empty();
    let search = f
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| escape_like_pattern(&s.chars().take(80).collect::<String>()))
        .unwrap_or_default();
    let tag = f
        .tag
        .as_deref()
        .map(|t| normalize_asset_tags(&Value::String(t.to_string())).into_iter().next().unwrap_or_default())
        .unwrap_or_default();
    let license = match f.license.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(l) if is_valid_asset_license_db(l) => l.to_string(),
        Some(_) => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
        None => String::new(),
    };
    let kind = match f.kind.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(k) if is_valid_asset_kind(k) => k.to_string(),
        Some(_) => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
        None => String::new(),
    };
    let sort = match f.sort.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) if is_valid_asset_sort(s) => s.to_string(),
        Some(_) => "newest".to_string(),
        None => "newest".to_string(),
    };
    let offset = f.offset.unwrap_or(0).clamp(0, 1_000_000);
    Ok(CleanAssetListFilter { mine_uid, owner_view, search, tag, license, kind, sort, offset })
}

fn format_author(user_id: &str, name: Option<&str>, avatar: Option<&str>) -> Value {
    json!({
        "id": user_id,
        "name": name.filter(|s| !s.is_empty()).unwrap_or("익명"),
        "avatar": avatar.filter(|s| !s.is_empty()).unwrap_or("#7c5cfc"),
    })
}

pub fn list_shared_assets(
    pool: &PgRwPool,
    viewer_id: Option<&str>,
    filter: SharedAssetListFilter,
) -> Result<Value, PgRwError> {
    let viewer = optional_viewer_id(viewer_id);
    let lim = clamp_limit(filter.limit, LEGACY_FULL_MAX_PAGE_SIZE, LEGACY_FULL_MAX_PAGE_SIZE);
    let CleanAssetListFilter { mine_uid, owner_view, search, tag, license, kind, sort, offset } =
        clean_list_filter(viewer_id, filter)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    SELECT_SHARED_ASSETS_FULL_SQL,
                    &[&mine_uid, &owner_view, &search, &tag, &license, &kind, &sort, &lim, &offset],
                )
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                let uid: String = r.try_get(1).map_err(decode_err)?;
                let lic = asset_license_meta(&r.try_get::<_, String>(9).map_err(decode_err)?);
                let mod_status = r.try_get::<_, String>(12).map_err(decode_err)?;
                let mod_norm = if is_valid_asset_moderation_status(&mod_status) { mod_status } else { "under_review".to_string() };
                let u_name: Option<String> = r.try_get(16).map_err(decode_err)?;
                let u_avatar: Option<String> = r.try_get(17).map_err(decode_err)?;
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "name": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "tags": r.try_get::<_, Value>(4).map_err(decode_err)?,
                    "dataUrl": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "width": r.try_get::<_, i32>(6).map_err(decode_err)?,
                    "height": r.try_get::<_, i32>(7).map_err(decode_err)?,
                    "kind": r.try_get::<_, String>(8).map_err(decode_err)?,
                    "license": lic.id,
                    "licenseLabel": lic.short_label,
                    "licenseUrl": lic.url,
                    "attributionRequired": lic.attribution_required,
                    "commercialUse": lic.commercial_use,
                    "attributionText": r.try_get::<_, String>(10).map_err(decode_err)?,
                    "containsAi": r.try_get::<_, bool>(11).map_err(decode_err)?,
                    "moderationStatus": mod_norm,
                    "reportCount": r.try_get::<_, i32>(13).map_err(decode_err)?,
                    "downloads": r.try_get::<_, i32>(14).map_err(decode_err)?,
                    "author": format_author(&uid, u_name.as_deref(), u_avatar.as_deref()),
                    "isOwner": viewer.as_deref() == Some(uid.as_str()),
                    "createdAt": r.try_get::<_, Option<String>>(15).map_err(decode_err)?,
                }));
            }
            let out = Value::Array(items);
            assert_response_budget(&out)?;
            Ok(out)
        })
    })
}

pub fn list_shared_asset_catalog(
    pool: &PgRwPool,
    viewer_id: Option<&str>,
    filter: SharedAssetListFilter,
) -> Result<Value, PgRwError> {
    let viewer = optional_viewer_id(viewer_id);
    let lim = clamp_limit(filter.limit, CATALOG_MAX_PAGE_SIZE, CATALOG_MAX_PAGE_SIZE);
    let fetch_lim = lim + 1;
    let CleanAssetListFilter { mine_uid, owner_view, search, tag, license, kind, sort, offset } =
        clean_list_filter(viewer_id, filter)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    SELECT_SHARED_ASSET_CATALOG_SQL,
                    &[&mine_uid, &owner_view, &search, &tag, &license, &kind, &sort, &fetch_lim, &offset],
                )
                .await
                .map_err(map_creator_pg_error)?;
            let has_more = (rows.len() as i64) > lim;
            let mut items = Vec::with_capacity(rows.len().min(lim as usize));
            for r in rows.iter().take(lim as usize) {
                let uid: String = r.try_get(1).map_err(decode_err)?;
                let lic = asset_license_meta(&r.try_get::<_, String>(14).map_err(decode_err)?);
                let prev = resolve_preview_projection(
                    r.try_get::<_, Option<String>>(5).map_err(decode_err)?.as_deref(),
                    r.try_get::<_, Option<i32>>(6).map_err(decode_err)?,
                    r.try_get::<_, Option<i32>>(7).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(8).map_err(decode_err)?.as_deref(),
                    r.try_get::<_, Option<i32>>(9).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(10).map_err(decode_err)?.as_deref(),
                );
                let mod_status = r.try_get::<_, String>(17).map_err(decode_err)?;
                let mod_norm = if is_valid_asset_moderation_status(&mod_status) { mod_status } else { "under_review".to_string() };
                let u_name: Option<String> = r.try_get(21).map_err(decode_err)?;
                let u_avatar: Option<String> = r.try_get(22).map_err(decode_err)?;
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "name": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "description": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "tags": r.try_get::<_, Value>(4).map_err(decode_err)?,
                    "previewDataUrl": prev["previewDataUrl"],
                    "previewWidth": prev["previewWidth"],
                    "previewHeight": prev["previewHeight"],
                    "previewAvailable": prev["previewAvailable"],
                    "width": r.try_get::<_, i32>(11).map_err(decode_err)?,
                    "height": r.try_get::<_, i32>(12).map_err(decode_err)?,
                    "kind": r.try_get::<_, String>(13).map_err(decode_err)?,
                    "license": lic.id,
                    "licenseLabel": lic.short_label,
                    "licenseUrl": lic.url,
                    "attributionRequired": lic.attribution_required,
                    "commercialUse": lic.commercial_use,
                    "attributionText": r.try_get::<_, String>(15).map_err(decode_err)?,
                    "containsAi": r.try_get::<_, bool>(16).map_err(decode_err)?,
                    "moderationStatus": mod_norm,
                    "reportCount": r.try_get::<_, i32>(18).map_err(decode_err)?,
                    "downloads": r.try_get::<_, i32>(19).map_err(decode_err)?,
                    "author": format_author(&uid, u_name.as_deref(), u_avatar.as_deref()),
                    "isOwner": viewer.as_deref() == Some(uid.as_str()),
                    "createdAt": r.try_get::<_, Option<String>>(20).map_err(decode_err)?,
                }));
            }
            let out = json!({
                "items": items,
                "limit": lim,
                "offset": offset,
                "hasMore": has_more,
                "nextOffset": if has_more { json!(offset + lim) } else { Value::Null },
            });
            assert_response_budget(&out)?;
            Ok(out)
        })
    })
}

pub fn get_shared_asset_content(
    pool: &PgRwPool,
    viewer_id: Option<&str>,
    asset_id: &str,
) -> Result<Value, PgRwError> {
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    let viewer = optional_viewer_id(viewer_id);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let is_staff = match viewer.as_deref() {
                Some(uid) => client
                    .query_opt(CHECK_ACTIVE_STAFF_CLIENT_SQL, &[&uid])
                    .await
                    .map_err(map_creator_pg_error)?
                    .and_then(|r| r.try_get::<_, Option<String>>(0).ok().flatten())
                    .is_some_and(|role| matches!(role.as_str(), "admin" | "operator")),
                None => false,
            };
            let Some(r) = client.query_opt(SELECT_ASSET_CONTENT_SQL, &[&aid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = r.try_get(1).map_err(decode_err)?;
            let hidden: bool = r.try_get(9).map_err(decode_err)?;
            let mod_status: String = r.try_get(10).map_err(decode_err)?;
            let rights_confirmed: bool = r.try_get(11).map_err(decode_err)?;
            let owner_access = viewer.as_deref() == Some(owner_id.as_str());
            let public_access = !hidden
                && mod_status == "published"
                && rights_confirmed
                && !owner_id.starts_with(QA_USER_ID_PREFIX);
            if !owner_access && !is_staff && !public_access {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            }
            let data_url: String = r.try_get(2).map_err(decode_err)?;
            let width: i32 = r.try_get(3).map_err(decode_err)?;
            let height: i32 = r.try_get(4).map_err(decode_err)?;
            let kind: String = r.try_get(5).map_err(decode_err)?;
            let stored_mime: Option<String> = r.try_get(6).map_err(decode_err)?;
            let stored_bytes: Option<i32> = r.try_get(7).map_err(decode_err)?;
            let stored_hash: Option<String> = r.try_get(8).map_err(decode_err)?;
            let inspected = validate_asset_payload(&data_url, &kind, width, height)
                .map_err(|_| PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()))?;
            if stored_mime.as_deref().is_some_and(|m| m != inspected.mime_type)
                || stored_bytes.is_some_and(|b| b != inspected.byte_size)
                || stored_hash.as_deref().is_some_and(|h| h != inspected.sha256)
            {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            }
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "dataUrl": inspected.data_url,
                "width": inspected.width,
                "height": inspected.height,
                "kind": kind,
                "mimeType": inspected.mime_type,
                "byteSize": inspected.byte_size,
                "contentHash": inspected.sha256,
            }))
        })
    })
}

pub fn list_asset_moderation_queue(
    pool: &PgRwPool,
    actor_id: &str,
    status: Option<&str>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let st = status.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("open");
    if !is_valid_asset_report_status(st) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let st_owned = st.to_string();
    let lim = clamp_limit(limit, MODERATION_MAX_PAGE_SIZE, MODERATION_MAX_PAGE_SIZE);
    let off = offset.unwrap_or(0).clamp(0, 1_000_000);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let is_staff = client
                .query_opt(CHECK_ACTIVE_STAFF_CLIENT_SQL, &[&actor])
                .await
                .map_err(map_creator_pg_error)?
                .and_then(|r| r.try_get::<_, Option<String>>(0).ok().flatten())
                .is_some_and(|role| matches!(role.as_str(), "admin" | "operator"));
            if !is_staff {
                return Err(PgRwError::Forbidden(ASSET_MOD_FORBIDDEN_MSG.to_string()));
            }
            let rows = client
                .query(LIST_ASSET_MODERATION_QUEUE_SQL, &[&st_owned, &lim, &off])
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                let reason = r.try_get::<_, String>(1).map_err(decode_err)?;
                let report_status = r.try_get::<_, String>(3).map_err(decode_err)?;
                let asset_uid: String = r.try_get(7).map_err(decode_err)?;
                let lic = asset_license_meta(&r.try_get::<_, String>(20).map_err(decode_err)?);
                let prev = resolve_preview_projection(
                    r.try_get::<_, Option<String>>(11).map_err(decode_err)?.as_deref(),
                    r.try_get::<_, Option<i32>>(12).map_err(decode_err)?,
                    r.try_get::<_, Option<i32>>(13).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(14).map_err(decode_err)?.as_deref(),
                    r.try_get::<_, Option<i32>>(15).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(16).map_err(decode_err)?.as_deref(),
                );
                let mod_status = r.try_get::<_, String>(23).map_err(decode_err)?;
                let mod_norm = if is_valid_asset_moderation_status(&mod_status) { mod_status } else { "under_review".to_string() };
                let u_name: Option<String> = r.try_get(27).map_err(decode_err)?;
                let u_avatar: Option<String> = r.try_get(28).map_err(decode_err)?;
                items.push(json!({
                    "reportId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "reason": if is_valid_asset_report_reason(&reason) { reason } else { "other".to_string() },
                    "details": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "reportStatus": if is_valid_asset_report_status(&report_status) { report_status } else { "open".to_string() },
                    "reportedAt": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "reporter": {
                        "id": r.try_get::<_, String>(5).map_err(decode_err)?,
                        "name": "신고 회원",
                        "avatar": "#64748b",
                    },
                    "asset": {
                        "id": r.try_get::<_, String>(6).map_err(decode_err)?,
                        "name": r.try_get::<_, String>(8).map_err(decode_err)?,
                        "description": r.try_get::<_, String>(9).map_err(decode_err)?,
                        "tags": r.try_get::<_, Value>(10).map_err(decode_err)?,
                        "previewDataUrl": prev["previewDataUrl"],
                        "previewWidth": prev["previewWidth"],
                        "previewHeight": prev["previewHeight"],
                        "previewAvailable": prev["previewAvailable"],
                        "width": r.try_get::<_, i32>(17).map_err(decode_err)?,
                        "height": r.try_get::<_, i32>(18).map_err(decode_err)?,
                        "kind": r.try_get::<_, String>(19).map_err(decode_err)?,
                        "license": lic.id,
                        "licenseLabel": lic.short_label,
                        "licenseUrl": lic.url,
                        "attributionRequired": lic.attribution_required,
                        "commercialUse": lic.commercial_use,
                        "attributionText": r.try_get::<_, String>(21).map_err(decode_err)?,
                        "containsAi": r.try_get::<_, bool>(22).map_err(decode_err)?,
                        "moderationStatus": mod_norm,
                        "reportCount": r.try_get::<_, i32>(24).map_err(decode_err)?,
                        "downloads": r.try_get::<_, i32>(25).map_err(decode_err)?,
                        "author": format_author(&asset_uid, u_name.as_deref(), u_avatar.as_deref()),
                        "isOwner": false,
                        "createdAt": r.try_get::<_, Option<String>>(26).map_err(decode_err)?,
                    },
                }));
            }
            let out = Value::Array(items);
            assert_response_budget(&out)?;
            Ok(out)
        })
    })
}

pub fn publish_shared_asset(
    pool: &PgRwPool,
    actor_id: &str,
    input: PublishSharedAssetInput,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if !input.rights_confirmed {
        return Err(PgRwError::BadRequest(
            "직접 제작했거나 공유 권한을 가진 소재인지 확인해 주세요.".to_string(),
        ));
    }
    let name = normalize_non_empty_text(&input.name, MAX_ASSET_NAME_CHARS, INVALID_INPUT_MSG)?;
    let description = normalize_bounded_text(&input.description, MAX_ASSET_DESC_CHARS, INVALID_INPUT_MSG)?;
    let tags = Value::Array(
        normalize_asset_tags(&input.tags)
            .into_iter()
            .map(Value::String)
            .collect(),
    );
    if !is_valid_asset_license_db(&input.license) {
        return Err(PgRwError::BadRequest("소재 사용권을 선택해 주세요.".to_string()));
    }
    let kind = if is_valid_asset_kind(&input.kind) { input.kind } else { "image".to_string() };
    let inspected = validate_asset_payload(&input.data_url, &kind, input.width, input.height)?;
    let preview = validate_preview_payload(
        &input.preview_data_url,
        input.preview_width,
        input.preview_height,
        inspected.width,
        inspected.height,
    )?;
    let raw_attr = normalize_bounded_text(&input.attribution_text, MAX_ASSET_ATTRIBUTION_CHARS, INVALID_INPUT_MSG)?;
    let lic = asset_license_meta(&input.license);
    let asset_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let user_row = tx
                .query_opt(SELECT_ACTOR_DISPLAY_SQL, &[&actor])
                .await
                .map_err(map_creator_pg_error)?;
            let u_name = user_row.as_ref().and_then(|r| r.try_get::<_, Option<String>>(0).ok().flatten());
            let u_avatar = user_row.as_ref().and_then(|r| r.try_get::<_, Option<String>>(1).ok().flatten());
            let attribution_text = if !raw_attr.is_empty() {
                raw_attr
            } else if lic.attribution_required {
                u_name.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "원저작자".to_string())
            } else {
                String::new()
            };
            let row = tx
                .query_one(
                    INSERT_SHARED_ASSET_SQL,
                    &[
                        &asset_id,
                        &actor,
                        &name,
                        &description,
                        &tags,
                        &inspected.data_url,
                        &inspected.width,
                        &inspected.height,
                        &kind,
                        &inspected.mime_type,
                        &inspected.byte_size,
                        &inspected.sha256,
                        &preview.data_url,
                        &preview.width,
                        &preview.height,
                        &preview.mime_type,
                        &preview.byte_size,
                        &preview.sha256,
                        &input.license,
                        &attribution_text,
                        &input.contains_ai,
                    ],
                )
                .await
                .map_err(|err| {
                    if unique_violation_constraint(&err).is_some() {
                        conflict_with_code(ERR_CODE_DUPLICATE_CONFLICT, ASSET_DUP_MSG)
                    } else {
                        map_creator_pg_error(err)
                    }
                })?;
            let created_at: Option<String> = row.try_get(0).map_err(decode_err)?;
            Ok(json!({
                "id": asset_id,
                "name": name,
                "description": description,
                "tags": tags,
                "dataUrl": inspected.data_url,
                "width": inspected.width,
                "height": inspected.height,
                "kind": kind,
                "license": lic.id,
                "licenseLabel": lic.short_label,
                "licenseUrl": lic.url,
                "attributionRequired": lic.attribution_required,
                "commercialUse": lic.commercial_use,
                "attributionText": attribution_text,
                "containsAi": input.contains_ai,
                "moderationStatus": "published",
                "reportCount": 0,
                "downloads": 0,
                "author": format_author(&actor, u_name.as_deref(), u_avatar.as_deref()),
                "isOwner": true,
                "createdAt": created_at,
            }))
        })
    })
}

pub fn delete_shared_asset(pool: &PgRwPool, actor_id: &str, asset_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_actor = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(row) = tx
                .query_opt(LOCK_ASSET_FOR_DELETE_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(crate::http_types::json_deleted(false));
            };
            let owner_id: String = row.try_get(0).map_err(decode_err)?;
            let report_count: i32 = row.try_get(1).map_err(decode_err)?;
            let mod_status: String = row.try_get(2).map_err(decode_err)?;
            let has_reviewed_at: bool = row.try_get(3).map_err(decode_err)?;
            let is_admin = locked_actor.is_admin();
            if owner_id != locked_actor.user_id && !is_admin {
                return Err(PgRwError::Forbidden(ASSET_DELETE_FORBIDDEN_MSG.to_string()));
            }
            if report_count > 0 {
                if is_admin {
                    tx.execute(HIDE_ASSET_ADMIN_SQL, &[&aid, &locked_actor.user_id])
                        .await
                        .map_err(map_creator_pg_error)?;
                } else {
                    let has_open_report = if mod_status == "published" && has_reviewed_at {
                        tx.query_opt(CHECK_OPEN_ASSET_REPORT_SQL, &[&aid])
                            .await
                            .map_err(map_creator_pg_error)?
                            .is_some()
                    } else {
                        false
                    };
                    let preserve_final = mod_status == "rejected"
                        || (mod_status == "published" && has_reviewed_at && !has_open_report);
                    if preserve_final {
                        tx.execute(HIDE_ASSET_ONLY_SQL, &[&aid])
                            .await
                            .map_err(map_creator_pg_error)?;
                    } else {
                        tx.execute(HIDE_ASSET_WITHDRAW_SQL, &[&aid])
                            .await
                            .map_err(map_creator_pg_error)?;
                    }
                }
                return Ok(crate::http_types::json_deleted(true));
            }
            tx.execute(DELETE_ASSET_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?;
            Ok(crate::http_types::json_deleted(true))
        })
    })
}

pub fn report_shared_asset(
    pool: &PgRwPool,
    actor_id: &str,
    asset_id: &str,
    reason: &str,
    details: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    if !is_valid_asset_report_reason(reason) {
        return Err(PgRwError::BadRequest("신고 사유를 선택해 주세요.".to_string()));
    }
    let clean_details = normalize_bounded_text(details, MAX_ASSET_REPORT_DETAILS_CHARS, INVALID_INPUT_MSG)?;
    let reason_owned = reason.to_string();
    let report_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_actor = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(asset) = tx
                .query_opt(LOCK_ASSET_FOR_REPORT_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            let owner_id: String = asset.try_get(0).map_err(decode_err)?;
            let hidden: bool = asset.try_get(1).map_err(decode_err)?;
            let mod_status: String = asset.try_get(2).map_err(decode_err)?;
            if hidden || mod_status != "published" {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            }
            if owner_id == locked_actor.user_id {
                return Err(PgRwError::BadRequest(ASSET_SELF_REPORT_MSG.to_string()));
            }
            tx.execute(
                INSERT_ASSET_REPORT_SQL,
                &[&report_id, &aid, &locked_actor.user_id, &reason_owned, &clean_details],
            )
            .await
            .map_err(|err| {
                if unique_violation_constraint(&err).is_some() {
                    conflict_with_code(ERR_CODE_DUPLICATE_CONFLICT, ASSET_REPORT_DUP_MSG)
                } else {
                    map_creator_pg_error(err)
                }
            })?;
            let updated = tx
                .query_one(INCREMENT_ASSET_REPORT_COUNT_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?;
            let report_count: i32 = updated.try_get(0).map_err(decode_err)?;
            Ok(json!({ "reported": true, "reportCount": report_count }))
        })
    })
}

pub fn moderate_shared_asset(
    pool: &PgRwPool,
    actor_id: &str,
    asset_id: &str,
    status: &str,
    note: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_MOD_NOT_FOUND_MSG)?;
    if !is_valid_asset_moderation_status(status) {
        return Err(PgRwError::BadRequest("검수 상태가 올바르지 않아요.".to_string()));
    }
    let clean_note = normalize_bounded_text(note, MAX_ASSET_MODERATION_NOTE_CHARS, INVALID_INPUT_MSG)?;
    let status_owned = status.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked_actor = require_active_user_for_share_tx(tx, &actor).await?;
            if !locked_actor.is_admin() {
                return Err(PgRwError::Forbidden(ASSET_MOD_FORBIDDEN_MSG.to_string()));
            }
            let Some(row) = tx
                .query_opt(LOCK_ASSET_FOR_MOD_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Err(PgRwError::NotFound(ASSET_MOD_NOT_FOUND_MSG.to_string()));
            };
            let rights_confirmed: bool = row.try_get(0).map_err(decode_err)?;
            if status_owned == "published" && !rights_confirmed {
                return Err(conflict_with_code(
                    ERR_CODE_CONSTRAINT_VIOLATION,
                    "권리 확인 기록이 없는 소재는 공개할 수 없어요.",
                ));
            }
            tx.execute(
                UPDATE_ASSET_MODERATION_SQL,
                &[&aid, &status_owned, &clean_note, &locked_actor.user_id],
            )
            .await
            .map_err(map_creator_pg_error)?;
            if status_owned != "under_review" {
                let resolution = if status_owned == "rejected" { "resolved" } else { "dismissed" };
                tx.execute(
                    RESOLVE_OPEN_ASSET_REPORTS_SQL,
                    &[&aid, &resolution, &clean_note, &locked_actor.user_id],
                )
                .await
                .map_err(map_creator_pg_error)?;
            }
            Ok(json!({ "updated": true, "status": status_owned }))
        })
    })
}

pub fn use_shared_asset(pool: &PgRwPool, actor_id: &str, asset_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            tx.execute(BUMP_ASSET_DOWNLOADS_SQL, &[&aid])
                .await
                .map_err(map_creator_pg_error)?;
            Ok(crate::http_types::json_ok())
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

    const ALL_SQL: [(&str, usize); 17] = [
        (CHECK_ACTIVE_STAFF_CLIENT_SQL, 1),
        (SELECT_SHARED_ASSETS_FULL_SQL, 9),
        (SELECT_SHARED_ASSET_CATALOG_SQL, 9),
        (SELECT_ASSET_CONTENT_SQL, 1),
        (LIST_ASSET_MODERATION_QUEUE_SQL, 3),
        (SELECT_ACTOR_DISPLAY_SQL, 1),
        (INSERT_SHARED_ASSET_SQL, 21),
        (LOCK_ASSET_FOR_DELETE_SQL, 1),
        (CHECK_OPEN_ASSET_REPORT_SQL, 1),
        (HIDE_ASSET_ADMIN_SQL, 2),
        (HIDE_ASSET_WITHDRAW_SQL, 1),
        (HIDE_ASSET_ONLY_SQL, 1),
        (DELETE_ASSET_SQL, 1),
        (LOCK_ASSET_FOR_REPORT_SQL, 1),
        (INSERT_ASSET_REPORT_SQL, 5),
        (INCREMENT_ASSET_REPORT_COUNT_SQL, 1),
        (LOCK_ASSET_FOR_MOD_SQL, 1),
    ];

    #[test]
    fn enforces_zero_ddl_and_timestamp_separation_for_shared_assets() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for (sql, count) in [
            (UPDATE_ASSET_MODERATION_SQL, 4),
            (RESOLVE_OPEN_ASSET_REPORTS_SQL, 4),
            (BUMP_ASSET_DOWNLOADS_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            CHECK_ACTIVE_STAFF_CLIENT_SQL,
            SELECT_SHARED_ASSETS_FULL_SQL,
            SELECT_SHARED_ASSET_CATALOG_SQL,
            SELECT_ASSET_CONTENT_SQL,
            LIST_ASSET_MODERATION_QUEUE_SQL,
            SELECT_ACTOR_DISPLAY_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        assert_naive_utc_sql(SELECT_SHARED_ASSETS_FULL_SQL);
        assert_naive_utc_sql(SELECT_SHARED_ASSET_CATALOG_SQL);
        assert_tz_utc_to_char(LIST_ASSET_MODERATION_QUEUE_SQL, r#"r."createdAt""#);
        assert!(LIST_ASSET_MODERATION_QUEUE_SQL.contains(r#"to_char(a."createdAt","#));
        assert!(SELECT_SHARED_ASSET_CATALOG_SQL.contains("octet_length("));
        assert!(!SELECT_SHARED_ASSET_CATALOG_SQL.contains(r#"a."dataUrl""#));
        assert!(CHECK_ACTIVE_STAFF_CLIENT_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
    }
}
