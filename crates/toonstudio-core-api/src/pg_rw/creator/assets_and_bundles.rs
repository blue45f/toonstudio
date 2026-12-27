#![forbid(unsafe_code)]
//! `creator_work_asset`, `creator_work_asset_tombstone`, `creator_asset_storage_object`,
//! `creator_work_asset_storage_reference`, `creator_work_raster_asset`, `creator_work_publication_media`,
//! `studio_work_vrm_cut` PostgreSQL 17 직접 R/W 저장소 (`0007`, `0008`, `0024`, `0048`, `0091`, `0129`).
//!
//! - `objectPath`, `deleteToken`, `providerId`는 어떠한 `SELECT`/`RETURNING` 투영에도 포함하지 않는다.

use serde_json::{json, Value};

use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, is_sha256_hex, is_sha256_prefixed,
    lock_user_then_work_tx, map_creator_pg_error, normalize_id, require_actor_id,
    require_json_object, ERR_CODE_RESOURCE_IN_USE, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::bundles_and_bindings::{
    bind_catalog_asset_to_work, has_complete_bg3d_seven_artifacts, insert_bg3d_bundle_artifact,
    is_valid_bg3d_role, list_bg3d_bundle_revisions, list_catalog_asset_bindings,
    prepare_bg3d_bundle_revision, seal_bg3d_bundle_revision, update_catalog_asset_binding_state,
    validate_bg3d_manifest, CatalogBindingInput, InsertBg3dArtifactInput,
    PrepareBg3dRevisionInput, MAX_BG3D_BUNDLE_BYTES, MAX_BG3D_PASS_BYTES, MAX_BG3D_SCENE_BYTES,
    REQUIRED_BG3D_ARTIFACT_ROLES,
};

pub const MAX_IMAGE_ASSET_BYTES: i32 = 8_388_608;
pub const MAX_MODEL_ASSET_BYTES: i32 = 12_582_912;
pub const MAX_RASTER_ASSET_BYTES: i32 = 16_777_216;
pub const MAX_PUB_MEDIA_BYTES: i64 = 33_554_432;
pub const MAX_VRM_CUT_SCENE_BYTES: usize = 2_097_152;
pub const MAX_VRM_CUT_LIST_ITEMS: usize = 12;

pub(crate) const ASSET_NOT_FOUND_MSG: &str = "작품 에셋을 찾을 수 없어요.";
const TOMBSTONED_ASSET_MSG: &str = "이미 삭제된 에셋 식별자는 다시 사용할 수 없어요.";

const CHECK_TOMBSTONE_SQL: &str = r#"SELECT 1 FROM public."creator_work_asset_tombstone" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
const UPSERT_WORK_ASSET_SQL: &str = r#"INSERT INTO public."creator_work_asset" ("workId", "assetId", "elementType", "mimeType", "descriptor", "payload", "byteSize", "sha256", "intrinsicWidth", "intrinsicHeight", "decodedRgbaBytes", "uploadedBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::bytea, $7::int4, $8::text, $9::int4, $10::int4, $11::int4, $12::text, now(), now()) ON CONFLICT ("workId", "assetId") DO UPDATE SET "elementType" = EXCLUDED."elementType", "mimeType" = EXCLUDED."mimeType", "descriptor" = EXCLUDED."descriptor", "payload" = EXCLUDED."payload", "byteSize" = EXCLUDED."byteSize", "sha256" = EXCLUDED."sha256", "intrinsicWidth" = EXCLUDED."intrinsicWidth", "intrinsicHeight" = EXCLUDED."intrinsicHeight", "decodedRgbaBytes" = EXCLUDED."decodedRgbaBytes", "uploadedBy" = EXCLUDED."uploadedBy", "updatedAt" = now() RETURNING "workId"::text, "assetId"::text, "elementType"::text, "mimeType"::text, "byteSize"::int4, "sha256"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_WORK_ASSET_META_CLIENT_SQL: &str = r#"SELECT a."workId"::text, a."assetId"::text, a."elementType"::text, a."mimeType"::text, a."descriptor", a."byteSize"::int4, a."sha256"::text, a."intrinsicWidth"::int4, a."intrinsicHeight"::int4, a."decodedRgbaBytes"::int4, to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_asset" AS a INNER JOIN public."creator_work" AS w ON w."id" = a."workId" WHERE a."workId" = $1::text AND a."assetId" = $2::text AND w."userId" = $3::text AND w."deletedAt" IS NULL LIMIT 1"#;
const DELETE_WORK_ASSET_SQL: &str = r#"DELETE FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text RETURNING "elementType"::text"#;
const INSERT_TOMBSTONE_SQL: &str = r#"INSERT INTO public."creator_work_asset_tombstone" ("workId", "assetId", "elementType", "deletedBy", "deletedAt") VALUES ($1::text, $2::text, $3::text, $4::text, now()) ON CONFLICT ("workId", "assetId") DO NOTHING"#;
const GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL: &str = r#"SELECT "purpose"::text, "digest"::text, "contractVersion"::text, "byteLength"::int8, "contentType"::text, "state"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_asset_storage_object" WHERE "purpose" = $1::text AND "digest" = $2::text AND "deletedAt" IS NULL LIMIT 1"#;
const LIST_STORAGE_REFS_CLIENT_SQL: &str = r#"SELECT r."workId"::text, r."purpose"::text, r."referenceId"::text, r."objectDigest"::text, r."sourceAssetId"::text, r."state"::text, o."contentType"::text, o."byteLength"::int8, to_char((r."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_asset_storage_reference" AS r INNER JOIN public."creator_asset_storage_object" AS o ON o."purpose" = r."purpose" AND o."digest" = r."objectDigest" INNER JOIN public."creator_work" AS w ON w."id" = r."workId" WHERE r."workId" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL ORDER BY r."updatedAt" DESC LIMIT $3::int8"#;
const INSERT_RASTER_ASSET_SQL: &str = r#"INSERT INTO public."creator_work_raster_asset" ("workId", "assetId", "mediaType", "width", "height", "payload", "byteLength", "sha256", "uploadedBy", "createdAt") VALUES ($1::text, $2::text, 'image/png', $3::int4, $4::int4, $5::bytea, $6::int4, $7::text, $8::text, now()) ON CONFLICT ("workId", "assetId") DO NOTHING"#;
const GET_RASTER_ASSET_META_CLIENT_SQL: &str = r#"SELECT r."workId"::text, r."assetId"::text, r."mediaType"::text, r."width"::int4, r."height"::int4, r."byteLength"::int4, r."sha256"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_raster_asset" AS r INNER JOIN public."creator_work" AS w ON w."id" = r."workId" WHERE r."workId" = $1::text AND r."assetId" = $2::text AND w."userId" = $3::text AND w."deletedAt" IS NULL LIMIT 1"#;
const INSERT_PUBLICATION_MEDIA_SQL: &str = r#"INSERT INTO public."creator_work_publication_media" ("workId", "slot", "pageIndex", "purpose", "objectDigest", "mediaType", "byteLength", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::int4, 'export', $4::text, $5::text, $6::int8, $7::text, now()) ON CONFLICT ("workId", "slot", "objectDigest") DO NOTHING RETURNING "workId"::text, "slot"::text, "objectDigest"::text, "mediaType"::text, "byteLength"::int8, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_PUBLICATION_MEDIA_CLIENT_SQL: &str = r#"SELECT m."workId"::text, m."slot"::text, m."pageIndex"::int4, m."purpose"::text, m."objectDigest"::text, m."mediaType"::text, m."byteLength"::int8, to_char((m."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_publication_media" AS m INNER JOIN public."creator_work" AS w ON w."id" = m."workId" WHERE m."workId" = $1::text AND w."deletedAt" IS NULL ORDER BY m."slot" ASC, m."createdAt" DESC LIMIT $2::int8"#;
const UPSERT_VRM_CUT_SQL: &str = r#"INSERT INTO public."studio_work_vrm_cut" ("workId", "anchorId", "pageId", "sceneText", "sceneSha256", "compositeSha256", "bundledModels", "attachments", "rights") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::jsonb, $9::jsonb) ON CONFLICT ("workId", "anchorId") DO UPDATE SET "pageId" = EXCLUDED."pageId", "sceneText" = EXCLUDED."sceneText", "sceneSha256" = EXCLUDED."sceneSha256", "compositeSha256" = EXCLUDED."compositeSha256", "bundledModels" = EXCLUDED."bundledModels", "attachments" = EXCLUDED."attachments", "rights" = EXCLUDED."rights" RETURNING "workId"::text, "anchorId"::text, "pageId"::text, "sceneSha256"::text, "compositeSha256"::text"#;
const GET_VRM_CUT_CLIENT_SQL: &str = r#"SELECT c."workId"::text, c."anchorId"::text, c."pageId"::text, c."sceneText"::text, c."sceneSha256"::text, c."compositeSha256"::text, c."bundledModels", c."attachments", c."rights" FROM public."studio_work_vrm_cut" AS c INNER JOIN public."creator_work" AS w ON w."id" = c."workId" WHERE c."workId" = $1::text AND c."anchorId" = $2::text AND w."userId" = $3::text AND w."deletedAt" IS NULL LIMIT 1"#;

#[derive(Debug, Clone)]
pub struct WorkAssetInput {
    pub work_id: String,
    pub asset_id: String,
    pub element_type: String,
    pub mime_type: String,
    pub descriptor: Value,
    pub payload: Vec<u8>,
    pub sha256: String,
    pub intrinsic_width: Option<i32>,
    pub intrinsic_height: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct RegisterPublicationMediaInput {
    pub work_id: String,
    pub slot: String,
    pub page_index: Option<i32>,
    pub object_digest: String,
    pub media_type: String,
    pub byte_length: i64,
}

#[derive(Debug, Clone)]
pub struct VrmCutInput {
    pub work_id: String,
    pub anchor_id: String,
    pub page_id: String,
    pub scene_text: String,
    pub scene_sha256: String,
    pub composite_sha256: String,
    pub bundled_models: Value,
    pub attachments: Value,
    pub rights: Option<Value>,
}

pub fn validate_publication_media_slot(slot: &str, page_index: Option<i32>) -> bool {
    if slot == "cover" { return page_index.is_none(); }
    let Some(num_str) = slot.strip_prefix("page:") else { return false; };
    let Some(idx) = page_index else { return false; };
    (0..=9_999).contains(&idx) && num_str == idx.to_string()
}

pub fn is_valid_storage_purpose(raw: &str) -> bool {
    matches!(raw, "source" | "derived" | "export")
}

pub fn upsert_work_asset(pool: &PgRwPool, actor_id: &str, input: WorkAssetInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let aid = normalize_id(&input.asset_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let byte_size = i32::try_from(input.payload.len()).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
    if byte_size < 1 || !is_sha256_hex(&input.sha256) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    require_json_object(&input.descriptor, INVALID_INPUT_MSG)?;
    let decoded_rgba: Option<i32> = match input.element_type.as_str() {
        "image" => {
            if !matches!(input.mime_type.as_str(), "image/png" | "image/jpeg" | "image/webp") || byte_size > MAX_IMAGE_ASSET_BYTES {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            let (Some(w), Some(h)) = (input.intrinsic_width, input.intrinsic_height) else {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            };
            if !(1..=16_384).contains(&w) || !(1..=16_384).contains(&h) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
            let bytes = i64::from(w) * i64::from(h) * 4;
            if !(4..=67_108_864).contains(&bytes) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
            i32::try_from(bytes).ok()
        }
        "vrm" | "background3d" => {
            if input.mime_type != "model/gltf-binary" || byte_size > MAX_MODEL_ASSET_BYTES || input.intrinsic_width.is_some() || input.intrinsic_height.is_some() {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            None
        }
        _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            if tx.query_opt(CHECK_TOMBSTONE_SQL, &[&wid, &aid]).await.map_err(map_creator_pg_error)?.is_some() {
                return Err(conflict_with_code(ERR_CODE_RESOURCE_IN_USE, TOMBSTONED_ASSET_MSG));
            }
            let r = tx.query_one(UPSERT_WORK_ASSET_SQL, &[
                &wid, &aid, &input.element_type, &input.mime_type, &input.descriptor, &input.payload,
                &byte_size, &input.sha256, &input.intrinsic_width, &input.intrinsic_height, &decoded_rgba, &actor,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "assetId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "elementType": r.try_get::<_, String>(2).map_err(decode_err)?,
                "mimeType": r.try_get::<_, String>(3).map_err(decode_err)?,
                "byteSize": r.try_get::<_, i32>(4).map_err(decode_err)?,
                "sha256": r.try_get::<_, String>(5).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(6).map_err(decode_err)?,
            }))
        })
    })
}

pub fn get_work_asset_metadata(pool: &PgRwPool, actor_id: &str, work_id: &str, asset_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_WORK_ASSET_META_CLIENT_SQL, &[&wid, &aid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "assetId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "elementType": r.try_get::<_, String>(2).map_err(decode_err)?,
                "mimeType": r.try_get::<_, String>(3).map_err(decode_err)?,
                "descriptor": r.try_get::<_, Value>(4).map_err(decode_err)?,
                "byteSize": r.try_get::<_, i32>(5).map_err(decode_err)?,
                "sha256": r.try_get::<_, String>(6).map_err(decode_err)?,
                "intrinsicWidth": r.try_get::<_, Option<i32>>(7).map_err(decode_err)?,
                "intrinsicHeight": r.try_get::<_, Option<i32>>(8).map_err(decode_err)?,
                "decodedRgbaBytes": r.try_get::<_, Option<i32>>(9).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(10).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(11).map_err(decode_err)?,
            }))
        })
    })
}

pub fn delete_work_asset_with_tombstone(pool: &PgRwPool, actor_id: &str, work_id: &str, asset_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let aid = normalize_id(asset_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(del) = tx.query_opt(DELETE_WORK_ASSET_SQL, &[&wid, &aid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            let el_type: String = del.try_get(0).map_err(decode_err)?;
            tx.execute(INSERT_TOMBSTONE_SQL, &[&wid, &aid, &el_type, &actor]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "assetId": aid, "tombstoned": true }))
        })
    })
}

pub fn get_storage_object_summary(pool: &PgRwPool, purpose: &str, digest: &str) -> Result<Value, PgRwError> {
    if !is_valid_storage_purpose(purpose) || !is_sha256_prefixed(digest) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let (p, d) = (purpose.to_string(), digest.to_string());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL, &[&p, &d]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "purpose": r.try_get::<_, String>(0).map_err(decode_err)?,
                "digest": r.try_get::<_, String>(1).map_err(decode_err)?,
                "contractVersion": r.try_get::<_, String>(2).map_err(decode_err)?,
                "byteLength": r.try_get::<_, i64>(3).map_err(decode_err)?,
                "contentType": r.try_get::<_, String>(4).map_err(decode_err)?,
                "state": r.try_get::<_, String>(5).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(7).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_work_storage_references(pool: &PgRwPool, actor_id: &str, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 50, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_STORAGE_REFS_CLIENT_SQL, &[&wid, &actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "purpose": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "referenceId": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "objectDigest": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "sourceAssetId": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "state": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "contentType": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "byteLength": r.try_get::<_, i64>(7).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn insert_raster_asset(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    sha256: &str,
    width: i32,
    height: i32,
    payload: Vec<u8>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let byte_len = i32::try_from(payload.len()).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
    if !is_sha256_hex(sha256) || !(1..=1_024).contains(&width) || !(1..=1_024).contains(&height) || !(1..=MAX_RASTER_ASSET_BYTES).contains(&byte_len) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let hash = sha256.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            tx.execute(INSERT_RASTER_ASSET_SQL, &[&wid, &hash, &width, &height, &payload, &byte_len, &hash, &actor]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "assetId": hash, "byteLength": byte_len }))
        })
    })
}

pub fn get_raster_asset_metadata(pool: &PgRwPool, actor_id: &str, work_id: &str, asset_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if !is_sha256_hex(asset_id) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let aid = asset_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_RASTER_ASSET_META_CLIENT_SQL, &[&wid, &aid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "assetId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "mediaType": r.try_get::<_, String>(2).map_err(decode_err)?,
                "width": r.try_get::<_, i32>(3).map_err(decode_err)?,
                "height": r.try_get::<_, i32>(4).map_err(decode_err)?,
                "byteLength": r.try_get::<_, i32>(5).map_err(decode_err)?,
                "sha256": r.try_get::<_, String>(6).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
            }))
        })
    })
}

pub fn register_publication_media(pool: &PgRwPool, actor_id: &str, input: RegisterPublicationMediaInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if !validate_publication_media_slot(&input.slot, input.page_index)
        || !is_sha256_prefixed(&input.object_digest)
        || !matches!(input.media_type.as_str(), "image/avif" | "image/gif" | "image/jpeg" | "image/png" | "image/webp")
        || !(1..=MAX_PUB_MEDIA_BYTES).contains(&input.byte_length)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let row = tx.query_opt(INSERT_PUBLICATION_MEDIA_SQL, &[&wid, &input.slot, &input.page_index, &input.object_digest, &input.media_type, &input.byte_length, &actor]).await.map_err(map_creator_pg_error)?;
            match row {
                Some(r) => Ok(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "slot": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "objectDigest": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "mediaType": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "byteLength": r.try_get::<_, i64>(4).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                })),
                None => Ok(json!({ "workId": wid, "slot": input.slot, "objectDigest": input.object_digest, "duplicate": true })),
            }
        })
    })
}

pub fn list_publication_media(pool: &PgRwPool, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 50, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUBLICATION_MEDIA_CLIENT_SQL, &[&wid, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "slot": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "pageIndex": r.try_get::<_, Option<i32>>(2).map_err(decode_err)?,
                    "purpose": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "objectDigest": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "mediaType": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "byteLength": r.try_get::<_, i64>(6).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn upsert_vrm_cut(pool: &PgRwPool, actor_id: &str, input: VrmCutInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let aid = normalize_id(&input.anchor_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let pid = normalize_id(&input.page_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !(2..=MAX_VRM_CUT_SCENE_BYTES).contains(&input.scene_text.len())
        || !is_sha256_hex(&input.scene_sha256)
        || !is_sha256_hex(&input.composite_sha256)
        || input.bundled_models.as_array().is_none_or(|a| a.len() > MAX_VRM_CUT_LIST_ITEMS)
        || input.attachments.as_array().is_none_or(|a| a.len() > MAX_VRM_CUT_LIST_ITEMS)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(UPSERT_VRM_CUT_SQL, &[
                &wid, &aid, &pid, &input.scene_text, &input.scene_sha256,
                &input.composite_sha256, &input.bundled_models, &input.attachments, &input.rights,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "anchorId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "pageId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "sceneSha256": r.try_get::<_, String>(3).map_err(decode_err)?,
                "compositeSha256": r.try_get::<_, String>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn get_vrm_cut(pool: &PgRwPool, actor_id: &str, work_id: &str, anchor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let aid = normalize_id(anchor_id, MAX_ID_UTF16_LEN, ASSET_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_VRM_CUT_CLIENT_SQL, &[&wid, &aid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "anchorId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "pageId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "sceneText": r.try_get::<_, String>(3).map_err(decode_err)?,
                "sceneSha256": r.try_get::<_, String>(4).map_err(decode_err)?,
                "compositeSha256": r.try_get::<_, String>(5).map_err(decode_err)?,
                "bundledModels": r.try_get::<_, Value>(6).map_err(decode_err)?,
                "attachments": r.try_get::<_, Value>(7).map_err(decode_err)?,
                "rights": r.try_get::<_, Option<Value>>(8).map_err(decode_err)?,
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

    const ALL_SQL: [(&str, usize); 13] = [
        (CHECK_TOMBSTONE_SQL, 2), (UPSERT_WORK_ASSET_SQL, 12), (GET_WORK_ASSET_META_CLIENT_SQL, 3),
        (DELETE_WORK_ASSET_SQL, 2), (INSERT_TOMBSTONE_SQL, 4),
        (GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL, 2), (LIST_STORAGE_REFS_CLIENT_SQL, 3),
        (INSERT_RASTER_ASSET_SQL, 8), (GET_RASTER_ASSET_META_CLIENT_SQL, 3),
        (INSERT_PUBLICATION_MEDIA_SQL, 7), (LIST_PUBLICATION_MEDIA_CLIENT_SQL, 2),
        (UPSERT_VRM_CUT_SQL, 9), (GET_VRM_CUT_CLIENT_SQL, 3),
    ];

    #[test]
    fn enforces_zero_ddl_and_zero_object_path_or_token_leak() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            GET_WORK_ASSET_META_CLIENT_SQL, GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL,
            LIST_STORAGE_REFS_CLIENT_SQL, GET_RASTER_ASSET_META_CLIENT_SQL,
            LIST_PUBLICATION_MEDIA_CLIENT_SQL, GET_VRM_CUT_CLIENT_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        assert_tz_utc_to_char(GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL, r#""updatedAt""#);
        assert!(GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL.contains(r#""deletedAt" IS NULL"#));
        assert!(!GET_STORAGE_OBJECT_SUMMARY_CLIENT_SQL.contains("providerId"));
        assert!(!LIST_STORAGE_REFS_CLIENT_SQL.contains("providerId"));
        assert!(LIST_STORAGE_REFS_CLIENT_SQL.contains(r#"w."deletedAt" IS NULL"#));
        assert!(validate_publication_media_slot("cover", None));
        assert!(validate_publication_media_slot("page:0", Some(0)));
        assert!(!validate_publication_media_slot("page:01", Some(1)));
    }
}
