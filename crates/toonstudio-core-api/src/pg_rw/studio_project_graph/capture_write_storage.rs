#![forbid(unsafe_code)]
//! 검수 캡처 PG17 에셋·오브젝트 저장소(`0007`, `0024`, `0048`) 등록·보상 삭제 트랜잭션 헬퍼.
//!
//! - `creator_asset_storage_object`는 `0048` v2 계약(`toonspectrum.private-object-storage.v2` + `providerId`)만 쓴다.
//! - `purpose='source'` 오브젝트는 불변이며 삭제 상태(`deleting`/`deleted`)로 전이하지 않는다.
//! - `purpose='derived'` 보상 삭제는 `deleteToken`(UUID v4) 2단계 상태 머신으로 DB 트랜잭션 밖 원격 삭제와 분리한다.

use deadpool_postgres::Transaction;
use serde_json::Value;

use super::capture_attestation::canonical_sha256_pg;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_sha256_hex, require_user_401,
    resolve_collaboration_access, FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::crypto::random_uuid_v4;
use crate::pg_rw::studio_live::ADVISORY_LOCK_CRDT_SQL;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::storage_graph::canonicalize_json;

const CONTRACT_PRIVATE_OBJECT_V2: &str = "toonspectrum.private-object-storage.v2";

pub(super) const MAX_ASSETS_PER_WORK: i64 = 250;
pub(super) const MAX_TOTAL_BYTES_PER_WORK: i64 = 256 * 1024 * 1024;
pub(super) const MAX_IMAGE_BYTES: i32 = 8 * 1024 * 1024;

pub(super) const SELECT_TOMBSTONE_SQL: &str = r#"SELECT 1 FROM creator_work_asset_tombstone WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(super) const SELECT_WORK_ASSET_SQL: &str = r#"SELECT "elementType"::text, "mimeType"::text, sha256::text, "intrinsicWidth"::integer, "intrinsicHeight"::integer, "decodedRgbaBytes"::integer, descriptor, "uploadedBy"::text FROM creator_work_asset WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(super) const SELECT_WORK_ASSET_USAGE_SQL: &str = r#"SELECT count(*)::bigint, COALESCE(sum("byteSize"), 0)::bigint FROM creator_work_asset WHERE "workId" = $1::text"#;
pub(super) const INSERT_WORK_ASSET_SQL: &str = r#"INSERT INTO creator_work_asset ("workId", "assetId", "elementType", "mimeType", descriptor, payload, "byteSize", sha256, "intrinsicWidth", "intrinsicHeight", "decodedRgbaBytes", "uploadedBy", "updatedAt") VALUES ($1::text, $2::text, 'image', 'image/png', $3::jsonb, $4::bytea, $5::integer, $6::text, $7::integer, $8::integer, $9::integer, $10::text, now())"#;
pub(super) const INSERT_STORAGE_OBJECT_SQL: &str = r#"INSERT INTO creator_asset_storage_object (purpose, digest, "contractVersion", "providerId", "objectPath", "byteLength", "contentType") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::bigint, $7::text) ON CONFLICT DO NOTHING"#;
pub(super) const LOCK_STORAGE_OBJECT_SQL: &str = r#"SELECT "contractVersion"::text, "providerId"::text, purpose::text, digest::text, "objectPath"::text, "byteLength"::bigint, "contentType"::text, state::text, "deleteToken"::text FROM creator_asset_storage_object WHERE purpose = $1::text AND digest = $2::text LIMIT 1 FOR UPDATE"#;
pub(super) const REACTIVATE_STORAGE_OBJECT_SQL: &str = r#"UPDATE creator_asset_storage_object SET state = 'active', "deleteToken" = NULL, "deletedAt" = NULL, "updatedAt" = now() WHERE purpose = $1::text AND digest = $2::text AND state = 'deleted' RETURNING state::text, "deleteToken"::text"#;
pub(super) const INSERT_STORAGE_REF_SQL: &str = r#"INSERT INTO creator_work_asset_storage_reference ("workId", purpose, "referenceId", "objectDigest", "sourceAssetId", "createdBy") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text) ON CONFLICT DO NOTHING"#;
pub(super) const LOCK_STORAGE_REF_SQL: &str = r#"SELECT "sourceAssetId"::text, "objectDigest"::text, state::text, "deleteToken"::text FROM creator_work_asset_storage_reference WHERE "workId" = $1::text AND purpose = $2::text AND "referenceId" = $3::text LIMIT 1 FOR UPDATE"#;
pub(super) const CHECK_OWNED_DERIVED_REF_SQL: &str = r#"SELECT 1 FROM creator_work_asset_storage_reference r JOIN creator_work_asset a ON a."workId" = r."workId" AND a."assetId" = r."sourceAssetId" WHERE r."workId" = $1::text AND r.purpose = 'derived' AND r."objectDigest" = $2::text AND r.state = 'active' AND r."deleteToken" IS NULL AND r."sourceAssetId" = $3::text AND r."referenceId" = $4::text LIMIT 1"#;
pub(super) const SELECT_DELETE_CANDIDATE_REF_SQL: &str = r#"SELECT "objectDigest"::text FROM creator_work_asset_storage_reference WHERE "workId" = $1::text AND purpose = 'derived' AND "referenceId" = $2::text AND "sourceAssetId" = $3::text LIMIT 1"#;
pub(super) const CHECK_PREVIEW_PINNED_SQL: &str = r#"SELECT 1 FROM studio_revision_blob pinned JOIN studio_revision rev ON rev.id = pinned."revisionId" JOIN studio_artifact art ON art.id = rev."artifactId" JOIN studio_project_graph proj ON proj.id = art."projectId" WHERE proj."workId" = $1::text AND pinned.role = 'preview' AND pinned."blobHash" = $2::text LIMIT 1"#;
pub(super) const SELECT_OTHER_ACTIVE_REF_SQL: &str = r#"SELECT "referenceId"::text FROM creator_work_asset_storage_reference WHERE purpose = 'derived' AND "objectDigest" = $1::text AND state = 'active' AND ("workId" <> $2::text OR "referenceId" <> $3::text) LIMIT 1"#;
pub(super) const DELETE_ACTIVE_REF_SQL: &str = r#"DELETE FROM creator_work_asset_storage_reference WHERE "workId" = $1::text AND purpose = 'derived' AND "referenceId" = $2::text AND state = 'active' RETURNING "referenceId"::text"#;
pub(super) const MARK_OBJECT_DELETING_SQL: &str = r#"UPDATE creator_asset_storage_object SET state = 'deleting', "deleteToken" = $2::text, "updatedAt" = now() WHERE purpose = 'derived' AND digest = $1::text AND state = 'active' RETURNING digest::text"#;
pub(super) const MARK_REF_DELETING_SQL: &str = r#"UPDATE creator_work_asset_storage_reference SET state = 'deleting', "deleteToken" = $4::text, "updatedAt" = now() WHERE "workId" = $1::text AND purpose = 'derived' AND "referenceId" = $2::text AND "sourceAssetId" = $3::text AND state = 'active' RETURNING "referenceId"::text"#;
pub(super) const SELECT_ANY_OTHER_REF_SQL: &str = r#"SELECT "referenceId"::text FROM creator_work_asset_storage_reference WHERE purpose = 'derived' AND "objectDigest" = $1::text AND ("workId" <> $2::text OR "referenceId" <> $3::text) LIMIT 1"#;
pub(super) const DELETE_DELETING_REF_SQL: &str = r#"DELETE FROM creator_work_asset_storage_reference WHERE "workId" = $1::text AND purpose = 'derived' AND "referenceId" = $2::text AND "deleteToken" = $3::text RETURNING "referenceId"::text"#;
pub(super) const MARK_OBJECT_DELETED_SQL: &str = r#"UPDATE creator_asset_storage_object SET state = 'deleted', "deleteToken" = NULL, "deletedAt" = now(), "updatedAt" = now() WHERE purpose = 'derived' AND digest = $1::text AND state = 'deleting' AND "deleteToken" = $2::text RETURNING digest::text"#;
pub(super) const CHECK_NON_SOURCE_REF_SQL: &str = r#"SELECT 1 FROM creator_work_asset_storage_reference WHERE "workId" = $1::text AND "sourceAssetId" = $2::text AND purpose <> 'source' LIMIT 1"#;
pub(super) const DELETE_UNREFERENCED_ASSET_SQL: &str = r#"DELETE FROM creator_work_asset WHERE "workId" = $1::text AND "assetId" = $2::text AND "elementType" = 'image' AND sha256 = $3::text AND "uploadedBy" = $4::text RETURNING "assetId"::text"#;
pub(super) const LOCK_WORK_ACCESS_SQL: &str = r#"SELECT w."userId"::text FROM creator_work w WHERE w.id = $1::text AND w."deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;
pub(super) const SELECT_USER_COLLAB_SQL: &str = r#"SELECT u.status::text, m.role::text, m.status::text FROM "user" u LEFT JOIN creator_work_collaborator m ON m."workId" = $1::text AND m."userId" = $2::text WHERE u.id = $2::text AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

#[derive(Debug, Clone)]
pub struct StorageObjectSpec {
    pub contract_version: String,
    pub provider_id: String,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub byte_length: i64,
    pub content_type: String,
}

#[derive(Debug, Clone)]
pub struct GeneratedDeletePlan {
    pub work_id: String,
    pub source_asset_id: String,
    pub reference_id: String,
    pub object: StorageObjectSpec,
    pub delete_token: Option<String>,
    pub remote_delete_required: bool,
}

pub(super) fn canonical_json_str(value: &Value) -> String {
    serde_json::to_string(&canonicalize_json(value)).unwrap_or_default()
}

pub fn parse_storage_object_spec(value: &Value, expected_purpose: &str) -> Result<StorageObjectSpec, PgRwError> {
    let o = value
        .as_object()
        .ok_or_else(|| conflict("preview-storage-mismatch", "저장소 참조 형식이 올바르지 않아요."))?;
    let cv = o.get("contractVersion").and_then(Value::as_str).unwrap_or("");
    let pid = o.get("providerId").and_then(Value::as_str).unwrap_or("");
    let purpose = o.get("purpose").and_then(Value::as_str).unwrap_or("");
    let digest = o.get("digest").and_then(Value::as_str).unwrap_or("");
    let path = o.get("objectPath").and_then(Value::as_str).unwrap_or("");
    let byte_len = o.get("byteLength").and_then(Value::as_i64).unwrap_or(0);
    let ct = o.get("contentType").and_then(Value::as_str).unwrap_or("");
    let Some(hex) = digest.strip_prefix("sha256:") else {
        return Err(conflict("preview-storage-mismatch", "저장소 해시 형식이 올바르지 않아요."));
    };
    if cv != CONTRACT_PRIVATE_OBJECT_V2
        || !matches!(pid, "supabase" | "cloudflare-r2" | "backblaze-b2")
        || purpose != expected_purpose
        || require_sha256_hex(hex).is_err()
        || path != format!("sha256/{}/{}", &hex[..2], hex)
        || byte_len <= 0
        || byte_len > i64::from(MAX_IMAGE_BYTES)
        || ct != "image/png"
    {
        return Err(conflict("preview-storage-mismatch", "저장소 객체 메타데이터가 일치하지 않아요."));
    }
    Ok(StorageObjectSpec {
        contract_version: cv.to_string(),
        provider_id: pid.to_string(),
        purpose: purpose.to_string(),
        digest: digest.to_string(),
        object_path: path.to_string(),
        byte_length: byte_len,
        content_type: ct.to_string(),
    })
}

pub(super) fn spec_to_json(s: &StorageObjectSpec) -> Value {
    serde_json::json!({
        "contractVersion": s.contract_version,
        "providerId": s.provider_id,
        "purpose": s.purpose,
        "digest": s.digest,
        "objectPath": s.object_path,
        "byteLength": s.byte_length,
        "contentType": s.content_type,
    })
}

pub(super) async fn require_work_edit_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
) -> Result<String, PgRwError> {
    tx.execute(ADVISORY_LOCK_CRDT_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let work_row = tx
        .query_opt(LOCK_WORK_ACCESS_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner_id: String = work_row.try_get(0).map_err(decode_err)?;
    let user_row = tx
        .query_opt(SELECT_USER_COLLAB_SQL, &[&work_id, &actor])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    let user_status: String = user_row.try_get(0).map_err(decode_err)?;
    let role: Option<String> = user_row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = user_row.try_get(2).map_err(decode_err)?;
    if user_status != "active"
        || !resolve_collaboration_access(actor, &owner_id, role.as_deref(), status.as_deref()).edit
    {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(owner_id)
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn upsert_capture_source_asset_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    asset_id: &str,
    descriptor: &Value,
    bytes: &[u8],
    sha256: &str,
    width: i32,
    height: i32,
) -> Result<(), PgRwError> {
    if tx
        .query_opt(SELECT_TOMBSTONE_SQL, &[&work_id, &asset_id])
        .await
        .map_err(map_graph_pg_error)?
        .is_some()
    {
        return Err(conflict("preview-asset-tombstoned", "이미 삭제 예약된 에셋 ID예요."));
    }
    let decoded_rgba = i64::from(width)
        .checked_mul(i64::from(height))
        .and_then(|p| p.checked_mul(4))
        .and_then(|b| i32::try_from(b).ok())
        .ok_or_else(|| conflict("preview-pixel-budget-exceeded", "이미지 픽셀 한도를 초과했어요."))?;
    let byte_size = i32::try_from(bytes.len())
        .ok()
        .filter(|&n| n > 0 && n <= MAX_IMAGE_BYTES)
        .ok_or_else(|| conflict("preview-byte-budget-exceeded", "이미지 바이트 한도를 초과했어요."))?;

    if let Some(existing) = tx
        .query_opt(SELECT_WORK_ASSET_SQL, &[&work_id, &asset_id])
        .await
        .map_err(map_graph_pg_error)?
    {
        let e_type: String = existing.try_get(0).map_err(decode_err)?;
        let e_mime: String = existing.try_get(1).map_err(decode_err)?;
        let e_sha: String = existing.try_get(2).map_err(decode_err)?;
        let e_w: Option<i32> = existing.try_get(3).map_err(decode_err)?;
        let e_h: Option<i32> = existing.try_get(4).map_err(decode_err)?;
        let e_rgba: Option<i32> = existing.try_get(5).map_err(decode_err)?;
        let e_desc: Value = existing.try_get(6).map_err(decode_err)?;
        let e_by: Option<String> = existing.try_get(7).map_err(decode_err)?;
        if e_type != "image"
            || e_mime != "image/png"
            || e_sha != sha256
            || e_w != Some(width)
            || e_h != Some(height)
            || e_rgba != Some(decoded_rgba)
            || canonical_sha256_pg(&e_desc) != canonical_sha256_pg(descriptor)
            || e_by.as_deref() != Some(actor)
        {
            return Err(conflict(
                "preview-idempotency-conflict",
                "같은 에셋 ID가 다른 이미지로 이미 등록됐어요.",
            ));
        }
        return Ok(());
    }

    let usage = tx
        .query_one(SELECT_WORK_ASSET_USAGE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let count: i64 = usage.try_get(0).map_err(decode_err)?;
    let total_bytes: i64 = usage.try_get(1).map_err(decode_err)?;
    if count >= MAX_ASSETS_PER_WORK || total_bytes.saturating_add(i64::from(byte_size)) > MAX_TOTAL_BYTES_PER_WORK {
        return Err(conflict("preview-quota-exceeded", "작품 에셋 저장 한도를 초과했어요."));
    }
    tx.execute(
        INSERT_WORK_ASSET_SQL,
        &[&work_id, &asset_id, descriptor, &bytes, &byte_size, &sha256, &width, &height, &decoded_rgba, &actor],
    )
    .await
    .map_err(map_graph_pg_error)?;
    Ok(())
}

pub(super) async fn register_storage_object_and_ref_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    asset_id: &str,
    obj: &StorageObjectSpec,
    reactivate_deleted: bool,
) -> Result<(), PgRwError> {
    tx.execute(
        INSERT_STORAGE_OBJECT_SQL,
        &[
            &obj.purpose,
            &obj.digest,
            &obj.contract_version,
            &obj.provider_id,
            &obj.object_path,
            &obj.byte_length,
            &obj.content_type,
        ],
    )
    .await
    .map_err(map_graph_pg_error)?;
    let row = tx
        .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&obj.purpose, &obj.digest])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("preview-storage-unavailable", "저장소 객체를 확인할 수 없어요."))?;
    let cv: String = row.try_get(0).map_err(decode_err)?;
    let pid: String = row.try_get(1).map_err(decode_err)?;
    let purpose: String = row.try_get(2).map_err(decode_err)?;
    let digest: String = row.try_get(3).map_err(decode_err)?;
    let path: String = row.try_get(4).map_err(decode_err)?;
    let blen: i64 = row.try_get(5).map_err(decode_err)?;
    let ct: String = row.try_get(6).map_err(decode_err)?;
    let mut state: String = row.try_get(7).map_err(decode_err)?;
    let mut del_tok: Option<String> = row.try_get(8).map_err(decode_err)?;
    if cv != obj.contract_version
        || pid != obj.provider_id
        || purpose != obj.purpose
        || digest != obj.digest
        || path != obj.object_path
        || blen != obj.byte_length
        || ct != obj.content_type
    {
        return Err(conflict("preview-storage-mismatch", "저장소 객체 메타데이터가 충돌했어요."));
    }
    if state == "deleted" && reactivate_deleted {
        let react = tx
            .query_opt(REACTIVATE_STORAGE_OBJECT_SQL, &[&obj.purpose, &obj.digest])
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("preview-storage-unavailable", "삭제된 객체 복구에 실패했어요."))?;
        state = react.try_get(0).map_err(decode_err)?;
        del_tok = react.try_get(1).map_err(decode_err)?;
    }
    if state != "active" || del_tok.is_some() {
        return Err(conflict("preview-storage-unavailable", "저장소 객체가 활성 상태가 아니에요."));
    }
    tx.execute(
        INSERT_STORAGE_REF_SQL,
        &[&work_id, &obj.purpose, &asset_id, &obj.digest, &asset_id, &actor],
    )
    .await
    .map_err(map_graph_pg_error)?;
    let ref_row = tx
        .query_opt(LOCK_STORAGE_REF_SQL, &[&work_id, &obj.purpose, &asset_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("preview-storage-mismatch", "저장소 참조를 확인할 수 없어요."))?;
    let r_src: String = ref_row.try_get(0).map_err(decode_err)?;
    let r_dig: String = ref_row.try_get(1).map_err(decode_err)?;
    let r_state: String = ref_row.try_get(2).map_err(decode_err)?;
    let r_tok: Option<String> = ref_row.try_get(3).map_err(decode_err)?;
    if r_src != asset_id || r_dig != obj.digest || r_state != "active" || r_tok.is_some() {
        return Err(conflict("preview-storage-mismatch", "저장소 참조가 충돌했어요."));
    }
    Ok(())
}

pub(super) async fn lock_owned_derived_storage_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    asset_id: &str,
    sha256: &str,
    expected: Option<&StorageObjectSpec>,
) -> Result<StorageObjectSpec, PgRwError> {
    let digest = format!("sha256:{sha256}");
    let row = tx
        .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&"derived", &digest])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("preview-storage-unavailable", "파생 프리뷰 객체를 찾을 수 없어요."))?;
    let state: String = row.try_get(7).map_err(decode_err)?;
    let del_tok: Option<String> = row.try_get(8).map_err(decode_err)?;
    if state != "active" || del_tok.is_some() {
        return Err(conflict("preview-storage-unavailable", "파생 프리뷰 객체가 활성 상태가 아니에요."));
    }
    let spec = StorageObjectSpec {
        contract_version: row.try_get(0).map_err(decode_err)?,
        provider_id: row.try_get(1).map_err(decode_err)?,
        purpose: row.try_get(2).map_err(decode_err)?,
        digest: row.try_get(3).map_err(decode_err)?,
        object_path: row.try_get(4).map_err(decode_err)?,
        byte_length: row.try_get(5).map_err(decode_err)?,
        content_type: row.try_get(6).map_err(decode_err)?,
    };
    if spec.contract_version != CONTRACT_PRIVATE_OBJECT_V2
        || spec.digest != digest
        || spec.object_path != format!("sha256/{}/{}", &sha256[..2], sha256)
        || !matches!(spec.content_type.as_str(), "image/png" | "image/jpeg" | "image/webp")
        || expected.is_some_and(|e| {
            e.contract_version != spec.contract_version
                || e.provider_id != spec.provider_id
                || e.digest != spec.digest
                || e.object_path != spec.object_path
                || e.byte_length != spec.byte_length
                || e.content_type != spec.content_type
        })
    {
        return Err(conflict("preview-storage-mismatch", "파생 프리뷰 메타데이터가 일치하지 않아요."));
    }
    if tx
        .query_opt(CHECK_OWNED_DERIVED_REF_SQL, &[&work_id, &digest, &asset_id, &asset_id])
        .await
        .map_err(map_graph_pg_error)?
        .is_none()
    {
        return Err(conflict("preview-storage-unowned", "파생 프리뷰 소유권을 확인할 수 없어요."));
    }
    Ok(spec)
}

pub fn begin_delete_generated_ref_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    expected_sha256: &str,
    write_context: Option<Value>,
) -> Result<GeneratedDeletePlan, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = require_id(asset_id, MAX_IDENTIFIER_CHARS)?;
    let sha = require_sha256_hex(expected_sha256)?;
    let expected_digest = format!("sha256:{sha}");

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if write_context.is_some() {
                let _ = super::capture_scoped_write::load_and_authorize_capture_source_tx(
                    tx,
                    &actor,
                    &wid,
                    write_context.as_ref(),
                )
                .await?;
            } else {
                let _ = require_work_edit_tx(tx, &actor, &wid).await?;
            }
            let cand = tx
                .query_opt(SELECT_DELETE_CANDIDATE_REF_SQL, &[&wid, &aid, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let dig: String = cand.try_get(0).map_err(decode_err)?;
            if dig != expected_digest {
                return Err(conflict("preview-storage-mismatch", "삭제 대상 해시가 일치하지 않아요."));
            }
            let obj_row = tx
                .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&"derived", &expected_digest])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let ref_row = tx
                .query_opt(LOCK_STORAGE_REF_SQL, &[&wid, &"derived", &aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            if tx
                .query_opt(CHECK_PREVIEW_PINNED_SQL, &[&wid, &sha])
                .await
                .map_err(map_graph_pg_error)?
                .is_some()
            {
                return Err(conflict("preview-asset-referenced", "완료된 검수가 참조 중인 프리뷰예요."));
            }
            let obj = StorageObjectSpec {
                contract_version: obj_row.try_get(0).map_err(decode_err)?,
                provider_id: obj_row.try_get(1).map_err(decode_err)?,
                purpose: obj_row.try_get(2).map_err(decode_err)?,
                digest: obj_row.try_get(3).map_err(decode_err)?,
                object_path: obj_row.try_get(4).map_err(decode_err)?,
                byte_length: obj_row.try_get(5).map_err(decode_err)?,
                content_type: obj_row.try_get(6).map_err(decode_err)?,
            };
            let o_state: String = obj_row.try_get(7).map_err(decode_err)?;
            let o_tok: Option<String> = obj_row.try_get(8).map_err(decode_err)?;
            let r_state: String = ref_row.try_get(2).map_err(decode_err)?;
            let r_tok: Option<String> = ref_row.try_get(3).map_err(decode_err)?;
            if r_state == "deleting" {
                if o_state != "deleting" || r_tok.is_none() || r_tok != o_tok {
                    return Err(conflict("preview-storage-mismatch", "삭제 상태 토큰이 충돌했어요."));
                }
                return Ok(GeneratedDeletePlan {
                    work_id: wid,
                    source_asset_id: aid.clone(),
                    reference_id: aid,
                    object: obj,
                    delete_token: r_tok,
                    remote_delete_required: true,
                });
            }
            if r_state != "active" || r_tok.is_some() || o_state != "active" || o_tok.is_some() {
                return Err(conflict("preview-storage-mismatch", "저장소 참조 상태가 충돌했어요."));
            }
            if tx
                .query_opt(SELECT_OTHER_ACTIVE_REF_SQL, &[&expected_digest, &wid, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .is_some()
            {
                let _ = tx
                    .query_opt(DELETE_ACTIVE_REF_SQL, &[&wid, &aid])
                    .await
                    .map_err(map_graph_pg_error)?
                    .ok_or_else(|| conflict("preview-storage-mismatch", "참조 삭제에 실패했어요."))?;
                return Ok(GeneratedDeletePlan {
                    work_id: wid,
                    source_asset_id: aid.clone(),
                    reference_id: aid,
                    object: obj,
                    delete_token: None,
                    remote_delete_required: false,
                });
            }
            let del_tok = random_uuid_v4();
            tx.query_opt(MARK_OBJECT_DELETING_SQL, &[&expected_digest, &del_tok])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "객체 삭제 전이에 실패했어요."))?;
            tx.query_opt(MARK_REF_DELETING_SQL, &[&wid, &aid, &aid, &del_tok])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "참조 삭제 전이에 실패했어요."))?;
            Ok(GeneratedDeletePlan {
                work_id: wid,
                source_asset_id: aid.clone(),
                reference_id: aid,
                object: obj,
                delete_token: Some(del_tok),
                remote_delete_required: true,
            })
        })
    })
}

pub fn complete_delete_generated_ref_pg17(
    pool: &PgRwPool,
    plan: GeneratedDeletePlan,
) -> Result<(), PgRwError> {
    if !plan.remote_delete_required {
        return Err(conflict("preview-storage-mismatch", "원격 삭제가 필요하지 않은 계획이에요."));
    }
    let del_tok = plan
        .delete_token
        .ok_or_else(|| conflict("preview-storage-mismatch", "삭제 토큰이 누락됐어요."))?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let obj_row = tx
                .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&"derived", &plan.object.digest])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "삭제 대상 객체가 없어요."))?;
            let ref_row = tx
                .query_opt(LOCK_STORAGE_REF_SQL, &[&plan.work_id, &"derived", &plan.reference_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "삭제 대상 참조가 없어요."))?;
            let o_state: String = obj_row.try_get(7).map_err(decode_err)?;
            let o_tok: Option<String> = obj_row.try_get(8).map_err(decode_err)?;
            let r_src: String = ref_row.try_get(0).map_err(decode_err)?;
            let r_dig: String = ref_row.try_get(1).map_err(decode_err)?;
            let r_state: String = ref_row.try_get(2).map_err(decode_err)?;
            let r_tok: Option<String> = ref_row.try_get(3).map_err(decode_err)?;
            if o_state != "deleting"
                || r_state != "deleting"
                || o_tok.as_deref() != Some(del_tok.as_str())
                || r_tok.as_deref() != Some(del_tok.as_str())
                || r_dig != plan.object.digest
                || r_src != plan.source_asset_id
            {
                return Err(conflict("preview-storage-mismatch", "삭제 완료 상태가 일치하지 않아요."));
            }
            if tx
                .query_opt(SELECT_ANY_OTHER_REF_SQL, &[&plan.object.digest, &plan.work_id, &plan.reference_id])
                .await
                .map_err(map_graph_pg_error)?
                .is_some()
            {
                return Err(conflict("preview-storage-mismatch", "다른 참조가 남아 있어요."));
            }
            tx.query_opt(DELETE_DELETING_REF_SQL, &[&plan.work_id, &plan.reference_id, &del_tok])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "참조 삭제 완료에 실패했어요."))?;
            tx.query_opt(MARK_OBJECT_DELETED_SQL, &[&plan.object.digest, &del_tok])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("preview-storage-mismatch", "객체 삭제 완료에 실패했어요."))?;
            Ok(())
        })
    })
}

pub fn delete_unreferenced_capture_asset_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    expected_sha256: &str,
    write_context: Option<Value>,
) -> Result<bool, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = require_id(asset_id, MAX_IDENTIFIER_CHARS)?;
    let sha = require_sha256_hex(expected_sha256)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if write_context.is_some() {
                let _ = super::capture_scoped_write::load_and_authorize_capture_source_tx(
                    tx,
                    &actor,
                    &wid,
                    write_context.as_ref(),
                )
                .await?;
            } else {
                let _ = require_work_edit_tx(tx, &actor, &wid).await?;
            }
            let Some(row) = tx
                .query_opt(SELECT_WORK_ASSET_SQL, &[&wid, &aid])
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(false);
            };
            let e_type: String = row.try_get(0).map_err(decode_err)?;
            let e_sha: String = row.try_get(2).map_err(decode_err)?;
            let e_by: Option<String> = row.try_get(7).map_err(decode_err)?;
            if e_type != "image" || e_sha != sha {
                return Ok(false);
            }
            if e_by.as_deref() != Some(actor.as_str()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if tx
                .query_opt(CHECK_NON_SOURCE_REF_SQL, &[&wid, &aid])
                .await
                .map_err(map_graph_pg_error)?
                .is_some()
                || tx
                    .query_opt(CHECK_PREVIEW_PINNED_SQL, &[&wid, &sha])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some()
            {
                return Err(conflict("preview-asset-referenced", "아직 참조 중인 프리뷰 에셋이에요."));
            }
            // 미참조 보상 삭제는 tombstone을 남기지 않는다(studio-work-asset.repository.ts:1792 동치).
            let deleted = tx
                .query_opt(DELETE_UNREFERENCED_ASSET_SQL, &[&wid, &aid, &sha, &actor])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(deleted.is_some())
        })
    })
}

const CHECK_DERIVED_OBJECT_EXISTS_SQL: &str = r#"SELECT 1 FROM creator_asset_storage_object WHERE purpose = 'derived' AND digest = $1::text LIMIT 1"#;
const CHECK_ANY_DERIVED_REF_SQL: &str = r#"SELECT 1 FROM creator_work_asset_storage_reference WHERE purpose = 'derived' AND "objectDigest" = $1::text LIMIT 1"#;
const CHECK_ANY_PREVIEW_BLOB_SQL: &str = r#"SELECT 1 FROM studio_revision_blob WHERE role = 'preview' AND "blobHash" = $1::text LIMIT 1"#;

/// DB 커밋 롤백 직후 방금 올린 파생 오브젝트가 DB 어디에도 등록·참조되지 않았는지 확인한다.
pub fn is_derived_object_unregistered_pg17(
    pool: &PgRwPool,
    expected_sha256: &str,
) -> Result<bool, PgRwError> {
    let sha = require_sha256_hex(expected_sha256)?;
    let digest = format!("sha256:{sha}");
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if client.query_opt(CHECK_DERIVED_OBJECT_EXISTS_SQL, &[&digest]).await.map_err(map_graph_pg_error)?.is_some()
                || client.query_opt(CHECK_ANY_DERIVED_REF_SQL, &[&digest]).await.map_err(map_graph_pg_error)?.is_some()
                || client.query_opt(CHECK_ANY_PREVIEW_BLOB_SQL, &[&sha]).await.map_err(map_graph_pg_error)?.is_some()
            {
                return Ok(false);
            }
            Ok(true)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_naive_utc_join_safe, assert_no_runtime_ddl, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_capture_write_storage_sql_hygiene() {
        for (sql, n) in [
            (SELECT_TOMBSTONE_SQL, 2),
            (SELECT_WORK_ASSET_SQL, 2),
            (SELECT_WORK_ASSET_USAGE_SQL, 1),
            (INSERT_WORK_ASSET_SQL, 10),
            (INSERT_STORAGE_OBJECT_SQL, 7),
            (LOCK_STORAGE_OBJECT_SQL, 2),
            (REACTIVATE_STORAGE_OBJECT_SQL, 2),
            (INSERT_STORAGE_REF_SQL, 6),
            (LOCK_STORAGE_REF_SQL, 3),
            (CHECK_OWNED_DERIVED_REF_SQL, 4),
            (SELECT_DELETE_CANDIDATE_REF_SQL, 3),
            (CHECK_PREVIEW_PINNED_SQL, 2),
            (SELECT_OTHER_ACTIVE_REF_SQL, 3),
            (DELETE_ACTIVE_REF_SQL, 2),
            (MARK_OBJECT_DELETING_SQL, 2),
            (MARK_REF_DELETING_SQL, 4),
            (SELECT_ANY_OTHER_REF_SQL, 3),
            (DELETE_DELETING_REF_SQL, 3),
            (MARK_OBJECT_DELETED_SQL, 2),
            (CHECK_NON_SOURCE_REF_SQL, 2),
            (DELETE_UNREFERENCED_ASSET_SQL, 4),
            (LOCK_WORK_ACCESS_SQL, 1),
            (SELECT_USER_COLLAB_SQL, 2),
            (CHECK_DERIVED_OBJECT_EXISTS_SQL, 1),
            (CHECK_ANY_DERIVED_REF_SQL, 1),
            (CHECK_ANY_PREVIEW_BLOB_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(INSERT_STORAGE_OBJECT_SQL.contains(r#""providerId""#));
        assert!(CHECK_NON_SOURCE_REF_SQL.contains("purpose <> 'source'"));
        assert!(!DELETE_UNREFERENCED_ASSET_SQL.contains("tombstone"));
    }
}
