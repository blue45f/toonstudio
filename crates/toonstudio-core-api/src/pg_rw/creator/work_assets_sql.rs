#![forbid(unsafe_code)]
//! `studio-work-asset` PG17 SQL 정본 상수, 공용 타입 및 행 디코더.

use serde_json::{json, Value};

use crate::pg_rw::creator::bg3d_bundle_contract::serialize_canonical_json;
use crate::pg_rw::creator::decode_err;
use crate::pg_rw::creator::work_asset_contract::{
    has_bundle_credit_mismatch, manifest_json, quota_error, IntrinsicImage, StorageObjectRef,
};
use crate::pg_rw::PgRwError;

pub(super) const SELECT_VRM_CUT_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.studio_work_vrm_cut') IS NOT NULL"#;
pub(super) const SELECT_WORK_VRM_CUT_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(octet_length("sceneText")), 0)::bigint FROM public."studio_work_vrm_cut" WHERE "workId" = $1::text"#;
pub(super) const SELECT_VRM_CUT_BY_ANCHOR_SQL: &str = r#"SELECT "pageId"::text, "sceneText"::text, "sceneSha256"::text, "compositeSha256"::text, "bundledModels", "attachments" FROM public."studio_work_vrm_cut" WHERE "workId" = $1::text AND "anchorId" = $2::text LIMIT 1"#;
pub(super) const SELECT_VRM_CUT_STAGE_CHECK_SQL: &str = r#"SELECT a."descriptor", c."pageId"::text, c."sceneSha256"::text, c."compositeSha256"::text, c."bundledModels", c."attachments" FROM public."creator_work_asset" AS a LEFT JOIN public."studio_work_vrm_cut" AS c ON c."workId" = a."workId" AND c."anchorId" = a."assetId" WHERE a."workId" = $1::text AND a."assetId" = $2::text LIMIT 1"#;
pub(super) const INSERT_VRM_CUT_SQL: &str = r#"INSERT INTO public."studio_work_vrm_cut" ("workId", "anchorId", "pageId", "sceneText", "sceneSha256", "compositeSha256", "bundledModels", "attachments", "rights") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::jsonb, $9::jsonb)"#;

pub(super) const SELECT_SOURCE_ASSET_EXISTS_SQL: &str = r#"SELECT "assetId"::text FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(super) const SELECT_TOMBSTONES_IN_SQL: &str = r#"SELECT "assetId"::text FROM public."creator_work_asset_tombstone" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[])"#;
pub(super) const SELECT_ASSETS_IN_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[])"#;
pub(super) const SELECT_WORK_USAGE_SQL: &str = r#"SELECT COUNT(*)::int8, COALESCE(SUM("byteSize"), 0)::int8 FROM public."creator_work_asset" WHERE "workId" = $1::text"#;
pub(super) const INSERT_WORK_ASSET_SQL: &str = r#"INSERT INTO public."creator_work_asset" ("workId", "assetId", "elementType", "mimeType", "descriptor", "payload", "byteSize", "sha256", "intrinsicWidth", "intrinsicHeight", "decodedRgbaBytes", "uploadedBy", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::bytea, $7::int4, $8::text, $9::int4, $10::int4, $11::int4, $12::text, now()) RETURNING "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub(super) const SELECT_ASSET_MANIFEST_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text AND "elementType" = $3::text LIMIT 1"#;
pub(super) const SELECT_ASSET_CONTENT_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "payload" FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text AND "elementType" = $3::text LIMIT 1"#;
pub(super) const SELECT_ASSET_FOR_CLEANUP_SQL: &str = r#"SELECT "elementType"::text, "sha256"::text, "uploadedBy"::text FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(super) const DELETE_ASSET_UNREFERENCED_SQL: &str = r#"DELETE FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text AND "elementType" = $3::text AND "sha256" = $4::text AND "uploadedBy" = $5::text RETURNING "assetId"::text"#;

// `0024` + `0048` 스토리지 객체·참조 (제한된 runtime ACL 호환: 허용 열만 INSERT, ON CONFLICT DO NOTHING).
pub(super) const SELECT_STORAGE_OBJECT_SQL: &str = r#"SELECT "contractVersion"::text, "providerId"::text, "purpose"::text, "digest"::text, "objectPath"::text, "byteLength"::int8, "contentType"::text, "state"::text, "deleteToken"::text FROM public."creator_asset_storage_object" WHERE "purpose" = $1::text AND "digest" = $2::text LIMIT 1"#;
pub(super) const LOCK_STORAGE_OBJECT_SQL: &str = r#"SELECT "contractVersion"::text, "providerId"::text, "purpose"::text, "digest"::text, "objectPath"::text, "byteLength"::int8, "contentType"::text, "state"::text, "deleteToken"::text FROM public."creator_asset_storage_object" WHERE "purpose" = $1::text AND "digest" = $2::text LIMIT 1 FOR UPDATE"#;
pub(super) const INSERT_STORAGE_OBJECT_SQL: &str = r#"INSERT INTO public."creator_asset_storage_object" ("purpose","digest","contractVersion","providerId","objectPath","byteLength","contentType") VALUES ($1::text,$2::text,$3::text,$4::text,$5::text,$6::int8,$7::text) ON CONFLICT DO NOTHING"#;
pub(super) const REACTIVATE_STORAGE_OBJECT_SQL: &str = r#"UPDATE public."creator_asset_storage_object" SET "state" = 'active', "deleteToken" = NULL, "deletedAt" = NULL, "updatedAt" = now() WHERE "purpose" = $1::text AND "digest" = $2::text AND "state" = 'deleted' RETURNING "contractVersion"::text, "providerId"::text, "purpose"::text, "digest"::text, "objectPath"::text, "byteLength"::int8, "contentType"::text, "state"::text, "deleteToken"::text"#;
pub(super) const INSERT_STORAGE_REF_SQL: &str = r#"INSERT INTO public."creator_work_asset_storage_reference" ("workId","purpose","referenceId","objectDigest","sourceAssetId","createdBy") VALUES ($1::text,$2::text,$3::text,$4::text,$5::text,$6::text) ON CONFLICT DO NOTHING"#;
pub(super) const LOCK_STORAGE_REF_SQL: &str = r#"SELECT "workId"::text, "sourceAssetId"::text, "referenceId"::text, "objectDigest"::text, "state"::text, "deleteToken"::text FROM public."creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text LIMIT 1 FOR UPDATE"#;
pub(super) const SELECT_STORAGE_REF_CANDIDATE_SQL: &str = r#"SELECT "objectDigest"::text FROM public."creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "sourceAssetId" = $4::text LIMIT 1"#;
pub(super) const SELECT_ACTIVE_STORAGE_REF_JOIN_SQL: &str = r#"SELECT r."workId"::text, r."sourceAssetId"::text, r."referenceId"::text, o."contractVersion"::text, o."providerId"::text, o."purpose"::text, o."digest"::text, o."objectPath"::text, o."byteLength"::int8, o."contentType"::text, a."elementType"::text, a."sha256"::text, a."byteSize"::int4, a."mimeType"::text FROM public."creator_work_asset_storage_reference" AS r INNER JOIN public."creator_asset_storage_object" AS o ON o."purpose" = r."purpose" AND o."digest" = r."objectDigest" INNER JOIN public."creator_work_asset" AS a ON a."workId" = r."workId" AND a."assetId" = r."sourceAssetId" WHERE r."workId" = $1::text AND r."purpose" = $2::text AND r."referenceId" = $3::text AND r."sourceAssetId" = $4::text AND r."state" = 'active' AND o."state" = 'active' LIMIT 1"#;
pub(super) const SELECT_ANY_GENERATED_REF_FOR_SOURCE_SQL: &str = r#"SELECT "referenceId"::text FROM public."creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "sourceAssetId" = $2::text AND "purpose" <> 'source' LIMIT 1"#;
pub(super) const CHECK_PREVIEW_PINNED_SQL: &str = r#"SELECT 1 FROM public.studio_revision_blob AS pinned INNER JOIN public.studio_revision AS revision ON revision.id = pinned."revisionId" INNER JOIN public.studio_artifact AS artifact ON artifact.id = revision."artifactId" INNER JOIN public.studio_project_graph AS project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND pinned.role = 'preview' AND pinned."blobHash" = $2::text LIMIT 1"#;
pub(super) const SELECT_OTHER_ACTIVE_REF_SQL: &str = r#"SELECT "referenceId"::text FROM public."creator_work_asset_storage_reference" WHERE "purpose" = $1::text AND "objectDigest" = $2::text AND "state" = 'active' AND ("workId" <> $3::text OR "referenceId" <> $4::text) LIMIT 1"#;
pub(super) const SELECT_OTHER_ANY_REF_SQL: &str = r#"SELECT "referenceId"::text FROM public."creator_work_asset_storage_reference" WHERE "purpose" = $1::text AND "objectDigest" = $2::text AND ("workId" <> $3::text OR "referenceId" <> $4::text) LIMIT 1"#;
pub(super) const DELETE_ACTIVE_REF_SQL: &str = r#"DELETE FROM public."creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "state" = 'active' RETURNING "referenceId"::text"#;
pub(super) const MARK_OBJECT_DELETING_SQL: &str = r#"UPDATE public."creator_asset_storage_object" SET "state" = 'deleting', "deleteToken" = $3::text, "updatedAt" = now() WHERE "purpose" = $1::text AND "digest" = $2::text AND "state" = 'active' RETURNING "digest"::text"#;
pub(super) const MARK_REF_DELETING_SQL: &str = r#"UPDATE public."creator_work_asset_storage_reference" SET "state" = 'deleting', "deleteToken" = $4::text, "updatedAt" = now() WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "state" = 'active' RETURNING "referenceId"::text"#;
pub(super) const DELETE_DELETING_REF_SQL: &str = r#"DELETE FROM public."creator_work_asset_storage_reference" WHERE "workId" = $1::text AND "purpose" = $2::text AND "referenceId" = $3::text AND "deleteToken" = $4::text RETURNING "referenceId"::text"#;
pub(super) const MARK_OBJECT_DELETED_SQL: &str = r#"UPDATE public."creator_asset_storage_object" SET "state" = 'deleted', "deleteToken" = NULL, "deletedAt" = now(), "updatedAt" = now() WHERE "purpose" = $1::text AND "digest" = $2::text AND "state" = 'deleting' AND "deleteToken" = $3::text RETURNING "digest"::text"#;

pub(super) const SELECT_CRDT_SNAPSHOT_BYTES_SQL: &str =
    r#"SELECT "snapshot" FROM public."creator_work_crdt_snapshot" WHERE "workId" = $1::text LIMIT 1"#;
pub(super) const SELECT_CRDT_UPDATES_BYTES_SQL: &str =
    r#"SELECT "payload" FROM public."creator_work_crdt_update" WHERE "workId" = $1::text"#;
pub(super) const SELECT_WORK_JSON_SQL: &str =
    r#"SELECT "cover", "pages", "doc" FROM public."creator_work" WHERE "id" = $1::text LIMIT 1"#;
pub(super) const SELECT_WORK_REVISIONS_SQL: &str =
    r#"SELECT "snapshot" FROM public."creator_work_revision" WHERE "workId" = $1::text"#;

#[derive(Debug, Clone)]
pub struct WorkVrmCutSeal {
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

#[derive(Debug, Clone)]
pub struct WorkAssetStorageReference {
    pub work_id: String,
    pub source_asset_id: String,
    pub reference_id: String,
    pub object: StorageObjectRef,
}

impl WorkAssetStorageReference {
    pub fn to_json(&self) -> Value {
        json!({
            "workId": self.work_id,
            "sourceAssetId": self.source_asset_id,
            "referenceId": self.reference_id,
            "object": self.object.to_json(),
        })
    }
}

#[derive(Debug, Clone)]
pub struct GeneratedDeletePlan {
    pub reference: WorkAssetStorageReference,
    pub delete_token: Option<String>,
    pub remote_delete_required: bool,
}

#[derive(Debug, Clone)]
pub struct WorkAssetContent {
    pub manifest: Value,
    pub mime_type: String,
    pub byte_size: u64,
    pub sha256: String,
    pub payload: Vec<u8>,
}

pub(super) fn conflict_msg(msg: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: msg.to_string(),
        details: None,
    }
}

pub(super) fn not_found_msg(msg: &str) -> PgRwError {
    PgRwError::NotFound(msg.to_string())
}

pub(super) fn quota_http_err(quota: &str) -> PgRwError {
    let msg = match quota {
        "file" => "현재 멤버십의 파일 1개 업로드 한도를 초과했어요.",
        "daily-upload" => "오늘 업로드할 수 있는 멤버십 용량을 모두 사용했어요.",
        _ => "현재 멤버십의 계정 저장공간 한도를 초과했어요. 기존 파일을 정리하거나 멤버십을 확인해 주세요.",
    };
    quota_error(quota, msg)
}

pub(super) fn decode_intrinsic(
    element_type: &str,
    w: Option<i32>,
    h: Option<i32>,
    rgba: Option<i32>,
) -> Result<Option<IntrinsicImage>, PgRwError> {
    if element_type != "image" {
        return Ok(None);
    }
    let (Some(w), Some(h), Some(rgba)) = (w, h, rgba) else {
        return Err(conflict_msg("이미지 소재 메타데이터가 손상됐어요."));
    };
    let (Ok(wu), Ok(hu), Ok(ru)) = (u32::try_from(w), u32::try_from(h), u64::try_from(rgba)) else {
        return Err(conflict_msg("이미지 소재 메타데이터가 손상됐어요."));
    };
    Ok(Some(IntrinsicImage {
        width: wu,
        height: hu,
        decoded_rgba_bytes: ru,
    }))
}

pub(super) fn decode_manifest_row(
    row: &tokio_postgres::Row,
) -> Result<(Value, String, u64, String), PgRwError> {
    let asset_id: String = row.try_get(0).map_err(decode_err)?;
    let element_type: String = row.try_get(1).map_err(decode_err)?;
    let mime_type: String = row.try_get(2).map_err(decode_err)?;
    let descriptor: Value = row.try_get(3).map_err(decode_err)?;
    let byte_size: i32 = row.try_get(4).map_err(decode_err)?;
    let sha256: String = row.try_get(5).map_err(decode_err)?;
    let intrinsic = decode_intrinsic(
        &element_type,
        row.try_get(6).map_err(decode_err)?,
        row.try_get(7).map_err(decode_err)?,
        row.try_get(8).map_err(decode_err)?,
    )?;
    let updated_at: String = row.try_get(9).map_err(decode_err)?;
    let byte_u64 = u64::try_from(byte_size).map_err(|_| conflict_msg("소재 크기가 손상됐어요."))?;
    if has_bundle_credit_mismatch(&descriptor, &sha256) {
        return Err(conflict_msg(
            "번들 출처와 manifest 이미지 바이트의 콘텐츠 해시가 달라요.",
        ));
    }
    let val = manifest_json(
        &asset_id,
        &element_type,
        &mime_type,
        byte_u64,
        &sha256,
        intrinsic.as_ref(),
        &descriptor,
        &updated_at,
    );
    Ok((val, mime_type, byte_u64, sha256))
}

pub(super) fn decode_storage_object_row(
    row: &tokio_postgres::Row,
) -> Result<(StorageObjectRef, String, Option<String>), PgRwError> {
    let byte_len: i64 = row.try_get(5).map_err(decode_err)?;
    let byte_u64 = u64::try_from(byte_len)
        .map_err(|_| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
    let obj = StorageObjectRef {
        contract_version: row.try_get(0).map_err(decode_err)?,
        provider_id: row.try_get(1).map_err(decode_err)?,
        purpose: row.try_get(2).map_err(decode_err)?,
        digest: row.try_get(3).map_err(decode_err)?,
        object_path: row.try_get(4).map_err(decode_err)?,
        byte_length: byte_u64,
        content_type: row.try_get(6).map_err(decode_err)?,
    };
    let state: String = row.try_get(7).map_err(decode_err)?;
    let delete_token: Option<String> = row.try_get(8).map_err(decode_err)?;
    Ok((obj, state, delete_token))
}

pub(super) fn assert_same_cut_seal(
    stored_page: &str,
    stored_scene_sha: &str,
    stored_comp_sha: &str,
    stored_bundled: &Value,
    stored_attachments: &Value,
    incoming: &WorkVrmCutSeal,
) -> Result<(), PgRwError> {
    let same_bundled = serialize_canonical_json(stored_bundled)
        .ok()
        .zip(serialize_canonical_json(&incoming.bundled_models).ok())
        .is_some_and(|(a, b)| a == b);
    let same_att = serialize_canonical_json(stored_attachments)
        .ok()
        .zip(serialize_canonical_json(&incoming.attachments).ok())
        .is_some_and(|(a, b)| a == b);
    if stored_page != incoming.page_id
        || stored_scene_sha != incoming.scene_sha256
        || stored_comp_sha != incoming.composite_sha256
        || !same_bundled
        || !same_att
    {
        return Err(conflict_msg(
            "이 레이어에 이미 다른 컷이 저장됐어요. 새 컷 레이어로 저장해 주세요.",
        ));
    }
    Ok(())
}

#[cfg(test)]
pub(crate) fn sql_contract_fixtures() -> Vec<(&'static str, usize)> {
    vec![
        (SELECT_VRM_CUT_TABLE_SQL, 0),
        (SELECT_WORK_VRM_CUT_BYTES_SQL, 1),
        (SELECT_VRM_CUT_BY_ANCHOR_SQL, 2),
        (SELECT_VRM_CUT_STAGE_CHECK_SQL, 2),
        (INSERT_VRM_CUT_SQL, 9),
        (SELECT_SOURCE_ASSET_EXISTS_SQL, 2),
        (SELECT_TOMBSTONES_IN_SQL, 2),
        (SELECT_ASSETS_IN_SQL, 2),
        (SELECT_WORK_USAGE_SQL, 1),
        (INSERT_WORK_ASSET_SQL, 12),
        (SELECT_ASSET_MANIFEST_SQL, 3),
        (SELECT_ASSET_CONTENT_SQL, 3),
        (SELECT_ASSET_FOR_CLEANUP_SQL, 2),
        (DELETE_ASSET_UNREFERENCED_SQL, 5),
        (SELECT_STORAGE_OBJECT_SQL, 2),
        (LOCK_STORAGE_OBJECT_SQL, 2),
        (INSERT_STORAGE_OBJECT_SQL, 7),
        (REACTIVATE_STORAGE_OBJECT_SQL, 2),
        (INSERT_STORAGE_REF_SQL, 6),
        (LOCK_STORAGE_REF_SQL, 3),
        (SELECT_STORAGE_REF_CANDIDATE_SQL, 4),
        (SELECT_ACTIVE_STORAGE_REF_JOIN_SQL, 4),
        (SELECT_ANY_GENERATED_REF_FOR_SOURCE_SQL, 2),
        (CHECK_PREVIEW_PINNED_SQL, 2),
        (SELECT_OTHER_ACTIVE_REF_SQL, 4),
        (SELECT_OTHER_ANY_REF_SQL, 4),
        (DELETE_ACTIVE_REF_SQL, 3),
        (MARK_OBJECT_DELETING_SQL, 3),
        (MARK_REF_DELETING_SQL, 4),
        (DELETE_DELETING_REF_SQL, 4),
        (MARK_OBJECT_DELETED_SQL, 3),
        (SELECT_CRDT_SNAPSHOT_BYTES_SQL, 1),
        (SELECT_CRDT_UPDATES_BYTES_SQL, 1),
        (SELECT_WORK_JSON_SQL, 1),
        (SELECT_WORK_REVISIONS_SQL, 1),
    ]
}
