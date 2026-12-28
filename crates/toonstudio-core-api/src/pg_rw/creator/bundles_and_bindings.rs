#![forbid(unsafe_code)]
//! `studio_bg3d_bundle_revision`, `studio_bg3d_bundle_artifact`, `creator_work_catalog_asset_binding`
//! PostgreSQL 17 직접 R/W 저장소 (`0039`~`0042`, `0044`, `0121`, `0130`).
//!
//! - BG3D 번들은 `scene` + 6개 패스 = 정확히 7개 아티팩트 존재 여부를 봉인 전에 검증한다.
//! - 카탈로그 에셋 바인딩(`0044`)은 비발행자 작품에 대해 유효·미철회 권한 그랜트를 `FOR SHARE` + `statement_timestamp()`로 확인한다.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use crate::pg_rw::creator::assets_and_bundles::ASSET_NOT_FOUND_MSG;
use crate::pg_rw::creator::{
    clamp_limit, conflict_with_code, decode_err, is_sha256_hex, is_sha256_prefixed,
    is_uuid_v4_or_v8, lock_user_then_work_tx, map_creator_pg_error, normalize_id,
    normalize_non_empty_text, require_actor_id, ERR_CODE_CONSTRAINT_VIOLATION, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const REQUIRED_BG3D_ARTIFACT_ROLES: [&str; 7] = [
    "scene", "color", "tone", "shadow", "depth", "texture-line", "main-line",
];
pub const MAX_BG3D_BUNDLE_BYTES: i64 = 402_980_864;
pub const MAX_BG3D_SCENE_BYTES: i64 = 327_680;
pub const MAX_BG3D_PASS_BYTES: i64 = 67_108_864;

const BUNDLE_NOT_FOUND_MSG: &str = "배경 번들 버전을 찾을 수 없어요.";
const BUNDLE_SEAL_INCOMPLETE_MSG: &str = "배경 번들 봉인에는 scene과 6개 패스(총 7개)가 모두 필요해요.";
const ENTITLEMENT_REQUIRED_MSG: &str = "이 카탈로그 에셋을 작품에 연결할 유효한 이용 권한이 필요해요.";
const DIGEST_MISMATCH_MSG: &str = "선택한 아티팩트의 콘텐츠 해시가 일치하지 않아요.";
const BINDING_NOT_FOUND_MSG: &str = "카탈로그 에셋 연결 정보를 찾을 수 없어요.";

const INSERT_BG3D_REVISION_SQL: &str = r#"INSERT INTO public."studio_bg3d_bundle_revision" ("workId", "bundleId", "renderRevisionId", "parentRevisionId", "manifestHash", "manifest", "reservedBytes", "state", "createdBy", "createdAt", "sealedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::int8, 'prepared', $8::text, now(), NULL) RETURNING "workId"::text, "bundleId"::text, "renderRevisionId"::text, "state"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_BG3D_ARTIFACT_SQL: &str = r#"INSERT INTO public."studio_bg3d_bundle_artifact" ("workId", "bundleId", "renderRevisionId", "role", "contentHash", "byteSize", "objectReference", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::int8, jsonb_build_object('contractVersion', 'toonspectrum.supabase-object-storage.v1', 'purpose', 'source', 'digest', $5::text, 'objectPath', 'sha256/' || substr($5::text, 8, 2) || '/' || substr($5::text, 8), 'byteLength', $6::int8, 'contentType', CASE WHEN $4::text = 'scene' THEN 'application/json' ELSE 'image/png' END), now()) RETURNING "role"::text, "contentHash"::text, "byteSize"::int8"#;
const LOCK_BG3D_REVISION_SQL: &str = r#"SELECT "state"::text FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text LIMIT 1 FOR UPDATE"#;
const LIST_BG3D_ARTIFACT_ROLES_SQL: &str = r#"SELECT "role"::text FROM public."studio_bg3d_bundle_artifact" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text ORDER BY "role" ASC"#;
const SEAL_BG3D_REVISION_SQL: &str = r#"UPDATE public."studio_bg3d_bundle_revision" SET "state" = 'sealed', "sealedAt" = now() WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text AND "state" = 'prepared' RETURNING "state"::text, to_char(("sealedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_BG3D_REVISIONS_CLIENT_SQL: &str = r#"SELECT r."bundleId"::text, r."renderRevisionId"::text, r."parentRevisionId"::text, r."manifestHash"::text, r."manifest", r."reservedBytes"::int8, r."state"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."sealedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."studio_bg3d_bundle_revision" AS r INNER JOIN public."creator_work" AS w ON w."id" = r."workId" INNER JOIN public."user" AS o ON o."id" = w."userId" WHERE r."workId" = $1::text AND w."deletedAt" IS NULL AND (w."userId" = $2::text OR (o."status" = 'active' AND o."deletedAt" IS NULL AND o."mergedIntoUserId" IS NULL AND EXISTS (SELECT 1 FROM public."creator_work_collaborator" AS c WHERE c."workId" = w."id" AND c."userId" = $2::text AND c."status" = 'active') AND EXISTS (SELECT 1 FROM public."user" AS a WHERE a."id" = $2::text AND a."status" = 'active' AND a."deletedAt" IS NULL AND a."mergedIntoUserId" IS NULL))) AND NOT EXISTS (SELECT 1 FROM public."creator_draft_collaboration_room" AS d WHERE d."workId" = w."id" AND (d."ownerUserId" <> w."userId" OR (d."status" <> 'promoted' AND (d."status" <> 'active' OR w."status" <> 'draft' OR w."hidden" IS NOT TRUE OR d."expiresAt" <= clock_timestamp())))) AND ($3::text = '' OR r."bundleId" = $3::text) ORDER BY r."createdAt" DESC LIMIT $4::int8"#;

const SELECT_RELEASE_FOR_SHARE_SQL: &str = r#"SELECT "publisherId"::text, "packageId"::text, "releaseOrdinal"::int4 FROM public."creator_marketplace_resource" WHERE "id" = $1::text LIMIT 1 FOR SHARE"#;
const SELECT_ARTIFACT_DIGEST_SQL: &str = r#"SELECT "objectDigest"::text FROM public."creator_asset_artifact" WHERE "artifactSetId" = $1::text AND "artifactId" = $2::text LIMIT 1"#;
const SELECT_ENTITLEMENT_FOR_SHARE_SQL: &str = r#"SELECT "subjectType"::text, "subjectId"::text, "publisherId"::text, "packageId"::text, "releasePolicy"::text, "releaseId"::text, "minimumOrdinal"::int4, "maximumOrdinal"::int4, ("revokedAt" IS NULL AND "validFrom" <= statement_timestamp() AND ("validUntil" IS NULL OR "validUntil" >= statement_timestamp())) FROM public."creator_marketplace_entitlement_grant" WHERE "id" = $1::text LIMIT 1 FOR SHARE"#;
const INSERT_CATALOG_BINDING_SQL: &str = r#"INSERT INTO public."creator_work_catalog_asset_binding" ("workId", "attachmentId", "assetType", "releaseId", "entryId", "artifactSetId", "selectedArtifactId", "expectedContentDigest", "licenseSnapshotId", "entitlementGrantId", "useReceiptId", "qualityProfile", "state", "insertedBy", "insertedAt", "lastResolvedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::text, $12::text, 'active', $13::text, statement_timestamp(), statement_timestamp()) RETURNING "workId"::text, "attachmentId"::text, "state"::text, to_char(("insertedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_CATALOG_BINDING_STATE_SQL: &str = r#"UPDATE public."creator_work_catalog_asset_binding" SET "state" = $3::text, "qualityProfile" = $4::text, "lastResolvedAt" = statement_timestamp() WHERE "workId" = $1::text AND "attachmentId" = $2::text RETURNING "workId"::text, "attachmentId"::text, "state"::text, "qualityProfile"::text, to_char(("lastResolvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_CATALOG_BINDINGS_CLIENT_SQL: &str = r#"SELECT b."workId"::text, b."attachmentId"::text, b."assetType"::text, b."releaseId"::text, b."entryId"::text, b."artifactSetId"::text, b."selectedArtifactId"::text, b."expectedContentDigest"::text, b."licenseSnapshotId"::text, b."entitlementGrantId"::text, b."useReceiptId"::text, b."qualityProfile"::text, b."state"::text, to_char((b."insertedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((b."lastResolvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_catalog_asset_binding" AS b INNER JOIN public."creator_work" AS w ON w."id" = b."workId" WHERE b."workId" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL ORDER BY b."insertedAt" DESC LIMIT $3::int8"#;

#[derive(Debug, Clone)]
pub struct PrepareBg3dRevisionInput {
    pub work_id: String,
    pub bundle_id: String,
    pub render_revision_id: String,
    pub parent_revision_id: Option<String>,
    pub manifest_hash: String,
    pub manifest: Value,
    pub reserved_bytes: i64,
}

#[derive(Debug, Clone)]
pub struct InsertBg3dArtifactInput {
    pub work_id: String,
    pub bundle_id: String,
    pub render_revision_id: String,
    pub role: String,
    pub content_hash: String,
    pub byte_size: i64,
}

#[derive(Debug, Clone)]
pub struct CatalogBindingInput {
    pub work_id: String,
    pub attachment_id: String,
    pub asset_type: String,
    pub release_id: String,
    pub entry_id: String,
    pub artifact_set_id: String,
    pub selected_artifact_id: String,
    pub expected_content_digest: String,
    pub license_snapshot_id: String,
    pub entitlement_grant_id: Option<String>,
    pub use_receipt_id: String,
    pub quality_profile: String,
}

pub fn has_complete_bg3d_seven_artifacts(roles: &[String]) -> bool {
    if roles.len() != REQUIRED_BG3D_ARTIFACT_ROLES.len() { return false; }
    let set: BTreeSet<&str> = roles.iter().map(String::as_str).collect();
    set.len() == REQUIRED_BG3D_ARTIFACT_ROLES.len()
        && REQUIRED_BG3D_ARTIFACT_ROLES.iter().all(|r| set.contains(r))
}

pub fn is_valid_bg3d_role(raw: &str) -> bool {
    REQUIRED_BG3D_ARTIFACT_ROLES.contains(&raw)
}

pub fn validate_bg3d_manifest(
    manifest: &Value,
    bundle_id: &str,
    render_revision_id: &str,
    parent_revision_id: Option<&str>,
) -> Result<(), PgRwError> {
    let Some(obj) = manifest.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    if obj.get("minimumProjectVersion").and_then(Value::as_i64) != Some(5)
        || obj.get("bundleId").and_then(Value::as_str) != Some(bundle_id)
        || obj.get("renderRevisionId").and_then(Value::as_str) != Some(render_revision_id)
        || obj.get("parentRevisionId").and_then(Value::as_str) != parent_revision_id
        || obj.get("layers").and_then(Value::as_array).map(Vec::len) != Some(6)
        || manifest.to_string().len() > 16_384
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    match (obj.get("contract").and_then(Value::as_str).unwrap_or(""), obj.get("version").and_then(Value::as_i64)) {
        ("toonstudio.bg3d-sixpass-bundle.v1", Some(1)) => Ok(()),
        ("toonstudio.bg3d-sixpass-bundle.v2", Some(2)) => {
            let cap_ok = obj.get("minimumReaderCapability").and_then(Value::as_str) == Some("bg3d-sixpass-bundle.v2");
            let Some(vrm) = obj.get("workVrmCut").and_then(Value::as_object) else {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            };
            let anchor_ok = vrm.get("anchorId").and_then(Value::as_str).and_then(|s| s.strip_prefix("vrmcut-")).is_some_and(is_uuid_v4_or_v8);
            let scene_ok = vrm.get("sceneSha256").and_then(Value::as_str).is_some_and(is_sha256_hex);
            let comp_ok = vrm.get("compositeSha256").and_then(Value::as_str).is_some_and(is_sha256_hex);
            if cap_ok && anchor_ok && scene_ok && comp_ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
        }
        _ => Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
    }
}

pub fn prepare_bg3d_bundle_revision(pool: &PgRwPool, actor_id: &str, input: PrepareBg3dRevisionInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let bid = normalize_id(&input.bundle_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let rev_id = normalize_id(&input.render_revision_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !is_sha256_prefixed(&input.manifest_hash)
        || !(1..=MAX_BG3D_BUNDLE_BYTES).contains(&input.reserved_bytes)
        || input.parent_revision_id.as_deref() == Some(rev_id.as_str())
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_bg3d_manifest(&input.manifest, &bid, &rev_id, input.parent_revision_id.as_deref())?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(INSERT_BG3D_REVISION_SQL, &[
                &wid, &bid, &rev_id, &input.parent_revision_id, &input.manifest_hash,
                &input.manifest, &input.reserved_bytes, &actor,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "bundleId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "renderRevisionId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "state": r.try_get::<_, String>(3).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn insert_bg3d_bundle_artifact(pool: &PgRwPool, actor_id: &str, input: InsertBg3dArtifactInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let bid = normalize_id(&input.bundle_id, MAX_ID_UTF16_LEN, BUNDLE_NOT_FOUND_MSG)?;
    let rev_id = normalize_id(&input.render_revision_id, MAX_ID_UTF16_LEN, BUNDLE_NOT_FOUND_MSG)?;
    let max_bytes = if input.role == "scene" { MAX_BG3D_SCENE_BYTES } else { MAX_BG3D_PASS_BYTES };
    if !is_valid_bg3d_role(&input.role) || !is_sha256_prefixed(&input.content_hash) || !(1..=max_bytes).contains(&input.byte_size) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let r = tx.query_one(INSERT_BG3D_ARTIFACT_SQL, &[&wid, &bid, &rev_id, &input.role, &input.content_hash, &input.byte_size]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "role": r.try_get::<_, String>(0).map_err(decode_err)?,
                "contentHash": r.try_get::<_, String>(1).map_err(decode_err)?,
                "byteSize": r.try_get::<_, i64>(2).map_err(decode_err)?,
            }))
        })
    })
}

pub fn seal_bg3d_bundle_revision(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    bundle_id: &str,
    render_revision_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let bid = normalize_id(bundle_id, MAX_ID_UTF16_LEN, BUNDLE_NOT_FOUND_MSG)?;
    let rev_id = normalize_id(render_revision_id, MAX_ID_UTF16_LEN, BUNDLE_NOT_FOUND_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(rev_row) = tx.query_opt(LOCK_BG3D_REVISION_SQL, &[&wid, &bid, &rev_id]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(BUNDLE_NOT_FOUND_MSG.to_string()));
            };
            let state: String = rev_row.try_get(0).map_err(decode_err)?;
            if state != "prepared" {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, BUNDLE_SEAL_INCOMPLETE_MSG));
            }
            let role_rows = tx.query(LIST_BG3D_ARTIFACT_ROLES_SQL, &[&wid, &bid, &rev_id]).await.map_err(map_creator_pg_error)?;
            let mut roles = Vec::with_capacity(role_rows.len());
            for rr in &role_rows { roles.push(rr.try_get::<_, String>(0).map_err(decode_err)?); }
            if !has_complete_bg3d_seven_artifacts(&roles) {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, BUNDLE_SEAL_INCOMPLETE_MSG));
            }
            let sealed = tx.query_one(SEAL_BG3D_REVISION_SQL, &[&wid, &bid, &rev_id]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": wid, "bundleId": bid, "renderRevisionId": rev_id,
                "state": sealed.try_get::<_, String>(0).map_err(decode_err)?,
                "sealedAt": sealed.try_get::<_, String>(1).map_err(decode_err)?,
                "artifactCount": REQUIRED_BG3D_ARTIFACT_ROLES.len(),
            }))
        })
    })
}

pub fn list_bg3d_bundle_revisions(pool: &PgRwPool, actor_id: &str, work_id: &str, bundle_id: Option<&str>, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let bid = bundle_id.map(str::trim).unwrap_or("").to_string();
    let lim = clamp_limit(limit, 20, 100);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_BG3D_REVISIONS_CLIENT_SQL, &[&wid, &actor, &bid, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "bundleId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "renderRevisionId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "parentRevisionId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "manifestHash": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "manifest": r.try_get::<_, Value>(4).map_err(decode_err)?,
                    "reservedBytes": r.try_get::<_, i64>(5).map_err(decode_err)?,
                    "state": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "sealedAt": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn bind_catalog_asset_to_work(pool: &PgRwPool, actor_id: &str, input: CatalogBindingInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let att_id = normalize_non_empty_text(&input.attachment_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !matches!(input.asset_type.as_str(), "raster" | "vector" | "background3d" | "scene3d")
        || !is_sha256_prefixed(&input.expected_content_digest)
        || !matches!(input.quality_profile.as_str(), "source" | "proxy" | "default" | "high" | "mobile" | "preview")
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(rel_row) = tx.query_opt(SELECT_RELEASE_FOR_SHARE_SQL, &[&input.release_id]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(ASSET_NOT_FOUND_MSG.to_string()));
            };
            let rel_pub: String = rel_row.try_get(0).map_err(decode_err)?;
            let rel_pkg: String = rel_row.try_get(1).map_err(decode_err)?;
            let rel_ord: i32 = rel_row.try_get(2).map_err(decode_err)?;
            let Some(art_row) = tx.query_opt(SELECT_ARTIFACT_DIGEST_SQL, &[&input.artifact_set_id, &input.selected_artifact_id]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, DIGEST_MISMATCH_MSG));
            };
            let actual_digest: String = art_row.try_get(0).map_err(decode_err)?;
            if actual_digest != input.expected_content_digest {
                return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, DIGEST_MISMATCH_MSG));
            }
            match input.entitlement_grant_id.as_deref() {
                None => if rel_pub != work.owner_user_id {
                    return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, ENTITLEMENT_REQUIRED_MSG));
                },
                Some(grant_id) => {
                    let Some(ent) = tx.query_opt(SELECT_ENTITLEMENT_FOR_SHARE_SQL, &[&grant_id]).await.map_err(map_creator_pg_error)? else {
                        return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, ENTITLEMENT_REQUIRED_MSG));
                    };
                    let subj_type: String = ent.try_get(0).map_err(decode_err)?;
                    let subj_id: String = ent.try_get(1).map_err(decode_err)?;
                    let ent_pub: String = ent.try_get(2).map_err(decode_err)?;
                    let ent_pkg: String = ent.try_get(3).map_err(decode_err)?;
                    let policy: String = ent.try_get(4).map_err(decode_err)?;
                    let ent_rel: Option<String> = ent.try_get(5).map_err(decode_err)?;
                    let min_ord: Option<i32> = ent.try_get(6).map_err(decode_err)?;
                    let max_ord: Option<i32> = ent.try_get(7).map_err(decode_err)?;
                    let valid_now: bool = ent.try_get(8).map_err(decode_err)?;
                    let rel_match = match policy.as_str() {
                        "exact" => ent_rel.as_deref() == Some(input.release_id.as_str()),
                        "range" => min_ord.zip(max_ord).is_some_and(|(lo, hi)| (lo..=hi).contains(&rel_ord)),
                        "package-head" => true,
                        _ => false,
                    };
                    if subj_type != "user" || subj_id != work.owner_user_id || ent_pub != rel_pub || ent_pkg != rel_pkg || !rel_match || !valid_now {
                        return Err(conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, ENTITLEMENT_REQUIRED_MSG));
                    }
                }
            }
            let r = tx.query_one(INSERT_CATALOG_BINDING_SQL, &[
                &wid, &att_id, &input.asset_type, &input.release_id, &input.entry_id, &input.artifact_set_id,
                &input.selected_artifact_id, &input.expected_content_digest, &input.license_snapshot_id,
                &input.entitlement_grant_id, &input.use_receipt_id, &input.quality_profile, &actor,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "attachmentId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "state": r.try_get::<_, String>(2).map_err(decode_err)?,
                "insertedAt": r.try_get::<_, String>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn update_catalog_asset_binding_state(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    attachment_id: &str,
    state: &str,
    quality_profile: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let att_id = normalize_id(attachment_id, MAX_ID_UTF16_LEN, BINDING_NOT_FOUND_MSG)?;
    if !matches!(state, "active" | "missing" | "revoked-warning" | "blocked")
        || !matches!(quality_profile, "source" | "proxy" | "default" | "high" | "mobile" | "preview")
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let (state_owned, qp) = (state.to_string(), quality_profile.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(r) = tx.query_opt(UPDATE_CATALOG_BINDING_STATE_SQL, &[&wid, &att_id, &state_owned, &qp]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(BINDING_NOT_FOUND_MSG.to_string()));
            };
            Ok(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "attachmentId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "state": r.try_get::<_, String>(2).map_err(decode_err)?,
                "qualityProfile": r.try_get::<_, String>(3).map_err(decode_err)?,
                "lastResolvedAt": r.try_get::<_, String>(4).map_err(decode_err)?,
            }))
        })
    })
}

pub fn list_catalog_asset_bindings(pool: &PgRwPool, actor_id: &str, work_id: &str, limit: Option<i64>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let lim = clamp_limit(limit, 50, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_CATALOG_BINDINGS_CLIENT_SQL, &[&wid, &actor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "attachmentId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "assetType": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "releaseId": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "entryId": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "artifactSetId": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "selectedArtifactId": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "expectedContentDigest": r.try_get::<_, String>(7).map_err(decode_err)?,
                    "licenseSnapshotId": r.try_get::<_, String>(8).map_err(decode_err)?,
                    "entitlementGrantId": r.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                    "useReceiptId": r.try_get::<_, String>(10).map_err(decode_err)?,
                    "qualityProfile": r.try_get::<_, String>(11).map_err(decode_err)?,
                    "state": r.try_get::<_, String>(12).map_err(decode_err)?,
                    "insertedAt": r.try_get::<_, String>(13).map_err(decode_err)?,
                    "lastResolvedAt": r.try_get::<_, Option<String>>(14).map_err(decode_err)?,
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

    const ALL_SQL: [(&str, usize); 12] = [
        (INSERT_BG3D_REVISION_SQL, 8), (INSERT_BG3D_ARTIFACT_SQL, 6), (LOCK_BG3D_REVISION_SQL, 3),
        (LIST_BG3D_ARTIFACT_ROLES_SQL, 3), (SEAL_BG3D_REVISION_SQL, 3),
        (LIST_BG3D_REVISIONS_CLIENT_SQL, 4), (SELECT_RELEASE_FOR_SHARE_SQL, 1),
        (SELECT_ARTIFACT_DIGEST_SQL, 2), (SELECT_ENTITLEMENT_FOR_SHARE_SQL, 1),
        (INSERT_CATALOG_BINDING_SQL, 13), (UPDATE_CATALOG_BINDING_STATE_SQL, 4),
        (LIST_CATALOG_BINDINGS_CLIENT_SQL, 3),
    ];

    #[test]
    fn enforces_seven_artifact_seal_and_entitlement_rules() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        assert_lock_free_read_sql(LIST_BG3D_REVISIONS_CLIENT_SQL);
        assert!(LIST_BG3D_REVISIONS_CLIENT_SQL.contains(r#"public."creator_work_collaborator""#));
        assert!(LIST_BG3D_REVISIONS_CLIENT_SQL.contains(r#"c."status" = 'active'"#));
        assert!(LIST_BG3D_REVISIONS_CLIENT_SQL.contains(r#"public."creator_draft_collaboration_room""#));
        assert!(INSERT_BG3D_ARTIFACT_SQL.contains("'contractVersion'"));
        assert!(INSERT_BG3D_ARTIFACT_SQL.contains("'objectPath'"));
        assert!(INSERT_BG3D_ARTIFACT_SQL.contains("'contentType'"));
        assert!(INSERT_BG3D_ARTIFACT_SQL.contains("toonspectrum.supabase-object-storage.v1"));
        assert_lock_free_read_sql(LIST_CATALOG_BINDINGS_CLIENT_SQL);
        assert!(SELECT_RELEASE_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(SELECT_ENTITLEMENT_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(SELECT_ENTITLEMENT_FOR_SHARE_SQL.contains("statement_timestamp()"));
        assert!(!UPDATE_CATALOG_BINDING_STATE_SQL.contains(r#""insertedAt""#));
        assert!(!UPDATE_CATALOG_BINDING_STATE_SQL.contains(r#""entitlementGrantId""#));
        assert_tz_utc_to_char(LIST_BG3D_REVISIONS_CLIENT_SQL, r#""sealedAt""#);

        let complete: Vec<String> = REQUIRED_BG3D_ARTIFACT_ROLES.iter().map(|s| (*s).to_string()).collect();
        assert!(has_complete_bg3d_seven_artifacts(&complete));
        let mut missing = complete.clone();
        missing.pop();
        assert!(!has_complete_bg3d_seven_artifacts(&missing));
        missing.push("scene".to_string());
        assert!(!has_complete_bg3d_seven_artifacts(&missing));

        let sha = "a".repeat(64);
        let v2 = json!({
            "contract": "toonstudio.bg3d-sixpass-bundle.v2", "version": 2,
            "minimumReaderCapability": "bg3d-sixpass-bundle.v2",
            "minimumProjectVersion": 5, "bundleId": "b1", "renderRevisionId": "r2",
            "parentRevisionId": "r1", "layers": [1, 2, 3, 4, 5, 6],
            "workVrmCut": { "anchorId": "vrmcut-550e8400-e29b-41d4-a716-446655440000", "sceneSha256": sha, "compositeSha256": sha }
        });
        assert!(validate_bg3d_manifest(&v2, "b1", "r2", Some("r1")).is_ok());
    }
}
