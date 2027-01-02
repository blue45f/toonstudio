#![forbid(unsafe_code)]
//! 공유 소재(`creator_asset`, `creator_asset_report`) 쓰기·신고·검수·다운로드 증가 트랜잭션 (`0013`).

use serde_json::{json, Value};

use super::{
    format_author, PublishSharedAssetInput, ASSET_MOD_FORBIDDEN_MSG, ASSET_MOD_NOT_FOUND_MSG,
    ASSET_NOT_FOUND_MSG,
};
use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::shared_asset_media::{
    asset_license_meta, is_valid_asset_kind, is_valid_asset_license_db,
    is_valid_asset_moderation_status, is_valid_asset_report_reason, normalize_asset_tags,
    validate_asset_payload, validate_preview_payload, MAX_ASSET_ATTRIBUTION_CHARS,
    MAX_ASSET_DESC_CHARS, MAX_ASSET_MODERATION_NOTE_CHARS, MAX_ASSET_NAME_CHARS,
    MAX_ASSET_REPORT_DETAILS_CHARS,
};
use crate::pg_rw::creator::{
    conflict_with_code, decode_err, map_creator_pg_error, normalize_bounded_text, normalize_id,
    normalize_non_empty_text, require_active_user_for_share_tx, require_actor_id,
    unique_violation_constraint, ERR_CODE_CONSTRAINT_VIOLATION, ERR_CODE_DUPLICATE_CONFLICT,
    INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const ASSET_DUP_MSG: &str = "같은 소재를 이미 공유했어요.";
const ASSET_REPORT_DUP_MSG: &str = "이미 이 소재를 신고했어요.";
const ASSET_SELF_REPORT_MSG: &str = "자신이 공유한 소재는 신고할 수 없어요.";
const ASSET_DELETE_FORBIDDEN_MSG: &str = "올린 사람만 삭제할 수 있어요.";

pub(super) const SELECT_ACTOR_DISPLAY_SQL: &str = r#"SELECT "name"::text, "avatar"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;

pub(super) const INSERT_SHARED_ASSET_SQL: &str = r#"INSERT INTO public."creator_asset" ("id", "userId", "name", "description", "tags", "dataUrl", "width", "height", "kind", "mimeType", "byteSize", "contentHash", "previewDataUrl", "previewWidth", "previewHeight", "previewMimeType", "previewByteSize", "previewContentHash", "license", "attributionText", "containsAi", "rightsConfirmedAt", "moderationStatus", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::text, $7::int4, $8::int4, $9::text, $10::text, $11::int4, $12::text, $13::text, $14::int4, $15::int4, $16::text, $17::int4, $18::text, $19::text, $20::text, $21::bool, now(), 'published', timezone('UTC', now())) RETURNING to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub(super) const LOCK_ASSET_FOR_DELETE_SQL: &str = r#"SELECT "userId"::text, "reportCount"::int4, "moderationStatus"::text, ("reviewedAt" IS NOT NULL) FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
pub(super) const CHECK_OPEN_ASSET_REPORT_SQL: &str = r#"SELECT 1 FROM public."creator_asset_report" WHERE "assetId" = $1::text AND "status" = 'open' LIMIT 1"#;
pub(super) const HIDE_ASSET_ADMIN_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true, "moderationStatus" = 'rejected', "moderationNote" = '관리자가 신고 증거를 보존한 채 에셋을 비공개 처리했습니다.', "reviewedBy" = $2::text, "reviewedAt" = now() WHERE "id" = $1::text"#;
pub(super) const HIDE_ASSET_WITHDRAW_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true, "moderationStatus" = 'under_review', "moderationNote" = '소유자가 신고 검수 중 공유를 철회했습니다.' WHERE "id" = $1::text"#;
pub(super) const HIDE_ASSET_ONLY_SQL: &str = r#"UPDATE public."creator_asset" SET "hidden" = true WHERE "id" = $1::text"#;
pub(super) const DELETE_ASSET_SQL: &str = r#"DELETE FROM public."creator_asset" WHERE "id" = $1::text"#;

pub(super) const LOCK_ASSET_FOR_REPORT_SQL: &str = r#"SELECT "userId"::text, "hidden"::bool, "moderationStatus"::text FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
pub(super) const INSERT_ASSET_REPORT_SQL: &str = r#"INSERT INTO public."creator_asset_report" ("id", "assetId", "reporterId", "reason", "details", "status", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'open', now())"#;
pub(super) const INCREMENT_ASSET_REPORT_COUNT_SQL: &str = r#"UPDATE public."creator_asset" SET "reportCount" = "reportCount" + 1 WHERE "id" = $1::text RETURNING "reportCount"::int4"#;

pub(super) const LOCK_ASSET_FOR_MOD_SQL: &str = r#"SELECT ("rightsConfirmedAt" IS NOT NULL) FROM public."creator_asset" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
pub(super) const UPDATE_ASSET_MODERATION_SQL: &str = r#"UPDATE public."creator_asset" SET "moderationStatus" = $2::text, "moderationNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = now() WHERE "id" = $1::text"#;
pub(super) const RESOLVE_OPEN_ASSET_REPORTS_SQL: &str = r#"UPDATE public."creator_asset_report" SET "status" = $2::text, "resolutionNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = now() WHERE "assetId" = $1::text AND "status" = 'open'"#;

pub(super) const BUMP_ASSET_DOWNLOADS_SQL: &str = r#"UPDATE public."creator_asset" SET "downloads" = "downloads" + 1 WHERE "id" = $1::text AND "hidden" = false AND "moderationStatus" = 'published' AND "rightsConfirmedAt" IS NOT NULL AND COALESCE("userId", '') NOT LIKE 'test-user-%'"#;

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
    let description =
        normalize_bounded_text(&input.description, MAX_ASSET_DESC_CHARS, INVALID_INPUT_MSG)?;
    let tags = Value::Array(
        normalize_asset_tags(&input.tags)
            .into_iter()
            .map(Value::String)
            .collect(),
    );
    if !is_valid_asset_license_db(&input.license) {
        return Err(PgRwError::BadRequest("소재 사용권을 선택해 주세요.".to_string()));
    }
    let kind = if is_valid_asset_kind(&input.kind) {
        input.kind
    } else {
        "image".to_string()
    };
    let inspected = validate_asset_payload(&input.data_url, &kind, input.width, input.height)?;
    let preview = validate_preview_payload(
        &input.preview_data_url,
        input.preview_width,
        input.preview_height,
        inspected.width,
        inspected.height,
    )?;
    let raw_attr = normalize_bounded_text(
        &input.attribution_text,
        MAX_ASSET_ATTRIBUTION_CHARS,
        INVALID_INPUT_MSG,
    )?;
    let lic = asset_license_meta(&input.license);
    let asset_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let user_row = tx
                .query_opt(SELECT_ACTOR_DISPLAY_SQL, &[&actor])
                .await
                .map_err(map_creator_pg_error)?;
            let u_name = user_row
                .as_ref()
                .and_then(|r| r.try_get::<_, Option<String>>(0).ok().flatten());
            let u_avatar = user_row
                .as_ref()
                .and_then(|r| r.try_get::<_, Option<String>>(1).ok().flatten());
            let attribution_text = if !raw_attr.is_empty() {
                raw_attr
            } else if lic.attribution_required {
                u_name
                    .clone()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "원저작자".to_string())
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

pub fn delete_shared_asset(
    pool: &PgRwPool,
    actor_id: &str,
    asset_id: &str,
) -> Result<Value, PgRwError> {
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
    let clean_details =
        normalize_bounded_text(details, MAX_ASSET_REPORT_DETAILS_CHARS, INVALID_INPUT_MSG)?;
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
    let clean_note =
        normalize_bounded_text(note, MAX_ASSET_MODERATION_NOTE_CHARS, INVALID_INPUT_MSG)?;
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
                let resolution = if status_owned == "rejected" {
                    "resolved"
                } else {
                    "dismissed"
                };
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

pub fn use_shared_asset(
    pool: &PgRwPool,
    actor_id: &str,
    asset_id: &str,
) -> Result<Value, PgRwError> {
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
