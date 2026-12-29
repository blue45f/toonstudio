#![forbid(unsafe_code)]
//! `creator_work_raster_asset` 순수 PG17 저장소(오브젝트 스토리지 0 · 신규 테이블 0 · 런타임 DDL 0).

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::{IsolationLevel, Row};

use crate::pg_rw::creator::bg3d_bundles_auth::{authorize_bg3d_tx, lock_scoped_work_tx};
use crate::pg_rw::creator::LOCK_ACTIVE_USER_FOR_SHARE_SQL;
use crate::pg_rw::membership_operations::{enforce_owner_upload_quota_tx, UploadQuotaViolation};
use crate::pg_rw::studio_live::{
    acquire_work_lock, begin_tx, finish_tx, ADVISORY_LOCK_CRDT_SQL,
};
use crate::pg_rw::{PgRwError, PgRwPool};

use super::crdt_refs::hydration_references_raster_asset;
use super::png_validate::{
    verify_stored_png_integrity, STUDIO_RASTER_ASSET_MAX_AXIS, STUDIO_RASTER_ASSET_MEDIA_TYPE,
};
use super::multipart::STUDIO_RASTER_ASSET_MAX_BYTES;

pub const STUDIO_RASTER_ASSET_CONTRACT_VERSION: i64 = 1;
pub const STUDIO_RASTER_ASSET_MAX_ASSETS_PER_WORK: i64 = 250_000;
pub const STUDIO_RASTER_ASSET_MAX_TOTAL_BYTES_PER_WORK: i64 = 2 * 1_024 * 1_024 * 1_024;

const UNAVAILABLE_MSG: &str = "래스터 타일 저장소를 일시적으로 사용할 수 없어요.";
const NOT_FOUND_MSG: &str = "래스터 타일 자산을 찾을 수 없어요.";
const EDIT_FORBIDDEN_MSG: &str = "이 작품에 래스터 타일을 추가할 권한이 없어요.";
const VIEW_FORBIDDEN_MSG: &str = "이 작품의 래스터 타일을 볼 권한이 없어요.";
const CLEANUP_OWNER_MSG: &str = "직접 업로드한 미사용 래스터 타일만 정리할 수 있어요.";
const REFERENCED_MSG: &str = "이미 팀 문서에 기록된 래스터 타일은 자동 정리할 수 없어요.";
const IMMUTABLE_CONFLICT_MSG: &str = "내용 주소가 같은 래스터 자산의 불변 메타데이터가 달라요.";
const SCOPED_POLICY_CHANGED_CODE: &str = "studio_scoped_policy_changed";
const SCOPED_POLICY_CHANGED_MSG: &str =
    "편집 배정이나 정책이 변경됐어요. 초안을 보존하고 현재 권한을 다시 확인하세요.";
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const QUOTA_COUNT_MSG: &str = "작품의 래스터 타일 자산 수 한도를 넘었어요.";
const QUOTA_BYTES_MSG: &str = "작품의 래스터 타일 저장 용량 2GiB 한도를 넘었어요.";
const QUOTA_FILE_MSG: &str = "현재 멤버십의 파일 1개 업로드 한도를 초과했어요.";
const QUOTA_DAILY_MSG: &str = "오늘 업로드할 수 있는 멤버십 용량을 모두 사용했어요.";
const QUOTA_STORAGE_MSG: &str =
    "현재 멤버십의 계정 저장공간 한도를 초과했어요. 기존 파일을 정리하거나 멤버십을 확인해 주세요.";

pub(crate) const LOCK_WORK_OWNER_FOR_UPDATE_SQL: &str = r#"SELECT "userId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;
pub(crate) const SELECT_WORK_OWNER_RO_SQL: &str = r#"SELECT "userId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;
pub(crate) const SELECT_COLLAB_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text, "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1 FOR SHARE"#;
pub(crate) const SELECT_COLLAB_RO_SQL: &str = r#"SELECT "userId"::text, "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1"#;
pub(crate) const CHECK_SCOPED_POLICY_TABLE_SQL: &str = r#"SELECT (to_regclass('public.creator_work_scoped_write_policy') IS NOT NULL)"#;
pub(crate) const SELECT_ROLE_PIPELINE_ENABLED_SQL: &str = r#"SELECT COALESCE((to_jsonb(policy)->'rolePipeline'->>'enabled') = 'true', false) FROM public."creator_work_scoped_write_policy" AS policy WHERE "workId" = $1::text LIMIT 1"#;
pub(crate) const SELECT_RASTER_META_SQL: &str = r#"SELECT "assetId"::text, "sha256"::text, "byteLength"::int4, "mediaType"::text, "width"::int4, "height"::int4, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_raster_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(crate) const SELECT_RASTER_CONTENT_SQL: &str = r#"SELECT "assetId"::text, "sha256"::text, "byteLength"::int4, "mediaType"::text, "width"::int4, "height"::int4, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "payload" FROM public."creator_work_raster_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(crate) const SELECT_RASTER_USAGE_SQL: &str = r#"SELECT COUNT(*)::bigint, COALESCE(SUM("byteLength"), 0)::bigint FROM public."creator_work_raster_asset" WHERE "workId" = $1::text"#;
pub(crate) const INSERT_RASTER_ASSET_RETURNING_SQL: &str = r#"INSERT INTO public."creator_work_raster_asset" ("workId", "assetId", "mediaType", "width", "height", "payload", "byteLength", "sha256", "uploadedBy") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, $6::bytea, $7::int4, $8::text, $9::text) RETURNING "assetId"::text, "sha256"::text, "byteLength"::int4, "mediaType"::text, "width"::int4, "height"::int4, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub(crate) const SELECT_RASTER_CLEANUP_CANDIDATE_SQL: &str = r#"SELECT "assetId"::text, "sha256"::text, "mediaType"::text, "width"::int4, "height"::int4, "byteLength"::int4, "uploadedBy"::text FROM public."creator_work_raster_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;
pub(crate) const SELECT_CRDT_SNAPSHOT_BYTES_SQL: &str = r#"SELECT "snapshot", "compactedSequence"::bigint FROM public."creator_work_crdt_snapshot" WHERE "workId" = $1::text LIMIT 1"#;
pub(crate) const SELECT_CRDT_UPDATE_BYTES_SQL: &str = r#"SELECT "payload" FROM public."creator_work_crdt_update" WHERE "workId" = $1::text AND "sequence" > $2::bigint ORDER BY "sequence" ASC"#;
pub(crate) const DELETE_RASTER_ASSET_EXACT_SQL: &str = r#"DELETE FROM public."creator_work_raster_asset" WHERE "workId" = $1::text AND "assetId" = $2::text AND "sha256" = $3::text AND "mediaType" = $4::text AND "width" = $5::int4 AND "height" = $6::int4 AND "byteLength" = $7::int4 AND "uploadedBy" = $8::text RETURNING "assetId"::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RasterManifest {
    pub asset_id: String,
    pub sha256: String,
    pub byte_length: i32,
    pub media_type: String,
    pub width: i32,
    pub height: i32,
    pub created_at: String,
}

impl RasterManifest {
    pub fn to_json(&self) -> Value {
        json!({
            "version": STUDIO_RASTER_ASSET_CONTRACT_VERSION,
            "scope": "work",
            "assetId": self.asset_id,
            "sha256": self.sha256,
            "byteLength": self.byte_length,
            "mediaType": self.media_type,
            "width": self.width,
            "height": self.height,
            "createdAt": self.created_at,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RasterContent {
    pub manifest: RasterManifest,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct RasterPutInput {
    pub work_id: String,
    pub asset_id: String,
    pub sha256: String,
    pub media_type: &'static str,
    pub width: u32,
    pub height: u32,
    pub payload: Vec<u8>,
    pub write_context: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RasterCleanupReceipt {
    pub work_id: String,
    pub asset_id: String,
    pub sha256: String,
    pub media_type: String,
    pub byte_length: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RasterCleanupCandidate {
    pub asset_id: String,
    pub sha256: String,
    pub media_type: String,
    pub width: i32,
    pub height: i32,
    pub byte_length: i32,
    pub uploaded_by: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccessOp {
    View,
    Edit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RasterRepoError {
    NotFound(&'static str),
    Forbidden(&'static str),
    Conflict(&'static str),
    ScopedPolicyChanged {
        message: &'static str,
        policy_version: Option<i64>,
    },
    PayloadTooLarge(&'static str),
    IntegrityMismatch,
    Unavailable(&'static str),
}

fn map_pg_err(_err: tokio_postgres::Error) -> RasterRepoError {
    RasterRepoError::Unavailable(UNAVAILABLE_MSG)
}

fn map_pg_err_rw(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

pub fn resolve_access(
    actor_user_id: &str,
    owner_user_id: &str,
    member_user_id: Option<&str>,
    member_role: Option<&str>,
    member_status: Option<&str>,
) -> (bool, bool) {
    if actor_user_id.is_empty() || owner_user_id.is_empty() {
        return (false, false);
    }
    if actor_user_id == owner_user_id {
        return (true, true);
    }
    if member_user_id != Some(actor_user_id) || member_status != Some("active") {
        return (false, false);
    }
    match member_role {
        Some("admin" | "editor") => (true, true),
        Some("commenter" | "viewer") => (true, false),
        _ => (false, false),
    }
}

pub fn check_work_raster_quota(
    asset_count: i64,
    total_bytes: i64,
    incoming_bytes: i64,
) -> Result<(), &'static str> {
    if !(0..STUDIO_RASTER_ASSET_MAX_ASSETS_PER_WORK).contains(&asset_count) {
        return Err(QUOTA_COUNT_MSG);
    }
    if total_bytes < 0
        || incoming_bytes < 1
        || total_bytes
            .checked_add(incoming_bytes)
            .is_none_or(|next| next > STUDIO_RASTER_ASSET_MAX_TOTAL_BYTES_PER_WORK)
    {
        return Err(QUOTA_BYTES_MSG);
    }
    Ok(())
}

pub fn metadata_matches_candidate(
    existing: &RasterCleanupCandidate,
    receipt: &RasterCleanupReceipt,
) -> bool {
    existing.asset_id == receipt.asset_id
        && existing.sha256 == receipt.sha256
        && existing.media_type == receipt.media_type
        && existing.width == receipt.width
        && existing.height == receipt.height
        && existing.byte_length == receipt.byte_length
}

pub fn plan_orphan_cleanup(
    existing: Option<&RasterCleanupCandidate>,
    actor_user_id: &str,
    receipt: &RasterCleanupReceipt,
    durably_referenced: bool,
) -> Result<bool, RasterRepoError> {
    let Some(row) = existing else {
        return Ok(false);
    };
    if !metadata_matches_candidate(row, receipt) {
        return Ok(false);
    }
    if row.uploaded_by.as_deref() != Some(actor_user_id) {
        return Err(RasterRepoError::Forbidden(CLEANUP_OWNER_MSG));
    }
    if durably_referenced {
        return Err(RasterRepoError::Conflict(REFERENCED_MSG));
    }
    Ok(true)
}

fn decode_manifest(row: &Row) -> Result<RasterManifest, RasterRepoError> {
    let asset_id: String = row.try_get(0).map_err(map_pg_err)?;
    let sha256: String = row.try_get(1).map_err(map_pg_err)?;
    let byte_length: i32 = row.try_get(2).map_err(map_pg_err)?;
    let media_type: String = row.try_get(3).map_err(map_pg_err)?;
    let width: i32 = row.try_get(4).map_err(map_pg_err)?;
    let height: i32 = row.try_get(5).map_err(map_pg_err)?;
    let created_at: String = row.try_get(6).map_err(map_pg_err)?;
    if asset_id != sha256
        || media_type != STUDIO_RASTER_ASSET_MEDIA_TYPE
        || !(1..=STUDIO_RASTER_ASSET_MAX_BYTES as i32).contains(&byte_length)
        || !(1..=STUDIO_RASTER_ASSET_MAX_AXIS as i32).contains(&width)
        || !(1..=STUDIO_RASTER_ASSET_MAX_AXIS as i32).contains(&height)
    {
        return Err(RasterRepoError::IntegrityMismatch);
    }
    Ok(RasterManifest {
        asset_id,
        sha256,
        byte_length,
        media_type,
        width,
        height,
        created_at,
    })
}

async fn require_access_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    work_id: &str,
    op: AccessOp,
    lock_for_update: bool,
) -> Result<String, RasterRepoError> {
    let work_sql = if lock_for_update {
        LOCK_WORK_OWNER_FOR_UPDATE_SQL
    } else {
        SELECT_WORK_OWNER_RO_SQL
    };
    let Some(work_row) = tx.query_opt(work_sql, &[&work_id]).await.map_err(map_pg_err)? else {
        return Err(RasterRepoError::NotFound(NOT_FOUND_MSG));
    };
    let owner_user_id: String = work_row.try_get(0).map_err(map_pg_err)?;
    let (can_view, can_edit) = if actor_user_id == owner_user_id {
        (true, true)
    } else {
        let collab_sql = if lock_for_update {
            SELECT_COLLAB_FOR_SHARE_SQL
        } else {
            SELECT_COLLAB_RO_SQL
        };
        match tx
            .query_opt(collab_sql, &[&work_id, &actor_user_id])
            .await
            .map_err(map_pg_err)?
        {
            Some(r) => {
                let m_uid: String = r.try_get(0).map_err(map_pg_err)?;
                let m_role: String = r.try_get(1).map_err(map_pg_err)?;
                let m_status: String = r.try_get(2).map_err(map_pg_err)?;
                resolve_access(
                    actor_user_id,
                    &owner_user_id,
                    Some(&m_uid),
                    Some(&m_role),
                    Some(&m_status),
                )
            }
            None => (false, false),
        }
    };
    let allowed = match op {
        AccessOp::View => can_view,
        AccessOp::Edit => can_edit,
    };
    if !allowed {
        return Err(RasterRepoError::Forbidden(match op {
            AccessOp::View => VIEW_FORBIDDEN_MSG,
            AccessOp::Edit => EDIT_FORBIDDEN_MSG,
        }));
    }
    Ok(owner_user_id)
}

async fn lock_actor_for_share_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
) -> Result<(), RasterRepoError> {
    if tx
        .query_opt(LOCK_ACTIVE_USER_FOR_SHARE_SQL, &[&actor_user_id])
        .await
        .map_err(map_pg_err)?
        .is_none()
    {
        return Err(RasterRepoError::Forbidden(LOGIN_REQUIRED_MSG));
    }
    Ok(())
}

async fn reject_if_role_pipeline_enabled_tx(
    tx: &Transaction<'_>,
    work_id: &str,
) -> Result<(), RasterRepoError> {
    let has_table = tx
        .query_opt(CHECK_SCOPED_POLICY_TABLE_SQL, &[])
        .await
        .map_err(map_pg_err)?
        .map(|r| r.try_get::<_, bool>(0))
        .transpose()
        .map_err(map_pg_err)?
        .unwrap_or(false);
    if !has_table {
        return Ok(());
    }
    let enabled = tx
        .query_opt(SELECT_ROLE_PIPELINE_ENABLED_SQL, &[&work_id])
        .await
        .map_err(map_pg_err)?
        .map(|r| r.try_get::<_, bool>(0))
        .transpose()
        .map_err(map_pg_err)?
        .unwrap_or(false);
    if enabled {
        return Err(RasterRepoError::Unavailable(
            "역할 파이프라인이 활성화된 작품의 래스터 업로드 권한 검증이 준비 중이에요.",
        ));
    }
    Ok(())
}

fn encode_tx_err(err: RasterRepoError) -> PgRwError {
    match err {
        RasterRepoError::NotFound(m) => PgRwError::NotFound(m.into()),
        RasterRepoError::Forbidden(m) => PgRwError::Forbidden(m.into()),
        RasterRepoError::Conflict(m) => PgRwError::Conflict {
            code: Some("RASTER_CONFLICT".into()),
            message: m.into(),
            details: None,
        },
        RasterRepoError::ScopedPolicyChanged {
            message,
            policy_version,
        } => PgRwError::Conflict {
            code: Some(SCOPED_POLICY_CHANGED_CODE.into()),
            message: message.into(),
            details: policy_version.map(|v| json!({ "policyVersion": v })),
        },
        RasterRepoError::PayloadTooLarge(m) => PgRwError::Conflict {
            code: Some("RASTER_QUOTA".into()),
            message: m.into(),
            details: None,
        },
        RasterRepoError::IntegrityMismatch => PgRwError::Unavailable("RASTER_INTEGRITY".into()),
        RasterRepoError::Unavailable(m) => PgRwError::Unavailable(m.into()),
    }
}

pub(super) fn decode_tx_err(err: PgRwError) -> RasterRepoError {
    match err {
        PgRwError::NotFound(_) => RasterRepoError::NotFound(NOT_FOUND_MSG),
        PgRwError::Forbidden(m) => {
            if m == LOGIN_REQUIRED_MSG {
                RasterRepoError::Forbidden(LOGIN_REQUIRED_MSG)
            } else if m == VIEW_FORBIDDEN_MSG {
                RasterRepoError::Forbidden(VIEW_FORBIDDEN_MSG)
            } else if m == CLEANUP_OWNER_MSG {
                RasterRepoError::Forbidden(CLEANUP_OWNER_MSG)
            } else {
                RasterRepoError::Forbidden(EDIT_FORBIDDEN_MSG)
            }
        }
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            if code.as_deref() == Some("RASTER_QUOTA") {
                let msg = match message.as_str() {
                    QUOTA_COUNT_MSG => QUOTA_COUNT_MSG,
                    QUOTA_BYTES_MSG => QUOTA_BYTES_MSG,
                    QUOTA_FILE_MSG => QUOTA_FILE_MSG,
                    QUOTA_DAILY_MSG => QUOTA_DAILY_MSG,
                    QUOTA_STORAGE_MSG => QUOTA_STORAGE_MSG,
                    _ => QUOTA_BYTES_MSG,
                };
                RasterRepoError::PayloadTooLarge(msg)
            } else if code.as_deref() == Some(SCOPED_POLICY_CHANGED_CODE) {
                let policy_version = details
                    .as_ref()
                    .and_then(|d| d.get("policyVersion"))
                    .and_then(Value::as_i64);
                RasterRepoError::ScopedPolicyChanged {
                    message: SCOPED_POLICY_CHANGED_MSG,
                    policy_version,
                }
            } else if message == REFERENCED_MSG {
                RasterRepoError::Conflict(REFERENCED_MSG)
            } else {
                RasterRepoError::Conflict(IMMUTABLE_CONFLICT_MSG)
            }
        }
        PgRwError::Unavailable(m) if m == "RASTER_INTEGRITY" => RasterRepoError::IntegrityMismatch,
        _ => RasterRepoError::Unavailable(UNAVAILABLE_MSG),
    }
}

pub fn put_raster_asset(
    pool: &PgRwPool,
    actor_user_id: &str,
    input: RasterPutInput,
) -> Result<RasterManifest, RasterRepoError> {
    let actor = actor_user_id.to_string();
    let incoming_len_i32 =
        i32::try_from(input.payload.len()).map_err(|_| RasterRepoError::PayloadTooLarge(QUOTA_FILE_MSG))?;
    let width_i32 = i32::try_from(input.width).map_err(|_| RasterRepoError::Unavailable(UNAVAILABLE_MSG))?;
    let height_i32 =
        i32::try_from(input.height).map_err(|_| RasterRepoError::Unavailable(UNAVAILABLE_MSG))?;
    let uses_pooler = pool.parsed_dsn().uses_transaction_pooler;

    pool.with_client(move |mut client| async move {
        let tx = begin_tx(&mut client, None, false, uses_pooler, UNAVAILABLE_MSG).await?;
        let outcome = async {
            acquire_work_lock(&tx, ADVISORY_LOCK_CRDT_SQL, &input.work_id, UNAVAILABLE_MSG).await?;
            lock_actor_for_share_tx(&tx, &actor).await.map_err(encode_tx_err)?;
            let owner_id = if input.write_context.is_some() {
                // Canonical lock order already holds advisory lock + actor FOR SHARE;
                // authorize_bg3d_tx re-enters the same advisory lock and locks work FOR UPDATE.
                authorize_bg3d_tx(
                    &tx,
                    &actor,
                    &input.work_id,
                    true,
                    false,
                    input.write_context.as_ref(),
                )
                .await?;
                let owner_row = tx
                    .query_opt(SELECT_WORK_OWNER_RO_SQL, &[&input.work_id])
                    .await
                    .map_err(map_pg_err_rw)?
                    .ok_or_else(|| encode_tx_err(RasterRepoError::NotFound(NOT_FOUND_MSG)))?;
                owner_row.try_get::<_, String>(0).map_err(map_pg_err_rw)?
            } else {
                let owner_id = require_access_tx(&tx, &actor, &input.work_id, AccessOp::Edit, true)
                    .await
                    .map_err(encode_tx_err)?;
                reject_if_role_pipeline_enabled_tx(&tx, &input.work_id)
                    .await
                    .map_err(encode_tx_err)?;
                owner_id
            };

            if let Some(existing_row) = tx
                .query_opt(SELECT_RASTER_META_SQL, &[&input.work_id, &input.asset_id])
                .await
                .map_err(map_pg_err_rw)?
            {
                let manifest = decode_manifest(&existing_row).map_err(encode_tx_err)?;
                let exact_match = manifest.asset_id == input.asset_id
                    && manifest.sha256 == input.sha256
                    && manifest.media_type == input.media_type
                    && manifest.width == width_i32
                    && manifest.height == height_i32
                    && manifest.byte_length == incoming_len_i32;
                if !exact_match {
                    return Err(encode_tx_err(RasterRepoError::Conflict(IMMUTABLE_CONFLICT_MSG)));
                }
                return Ok(manifest);
            }

            let usage_row = tx
                .query_opt(SELECT_RASTER_USAGE_SQL, &[&input.work_id])
                .await
                .map_err(map_pg_err_rw)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?;
            let asset_count: i64 = usage_row.try_get(0).map_err(map_pg_err_rw)?;
            let total_bytes: i64 = usage_row.try_get(1).map_err(map_pg_err_rw)?;
            check_work_raster_quota(asset_count, total_bytes, i64::from(incoming_len_i32))
                .map_err(|msg| encode_tx_err(RasterRepoError::PayloadTooLarge(msg)))?;

            let source_key = format!("studio-raster-asset:{}:{}", input.work_id, input.asset_id);
            let meta = json!({
                "surface": "studio-raster-asset",
                "assetId": input.asset_id,
            });
            match enforce_owner_upload_quota_tx(
                &tx,
                &owner_id,
                input.payload.len() as u64,
                &source_key,
                &meta,
            )
            .await?
            {
                Ok(()) => {}
                Err(UploadQuotaViolation::File) => {
                    return Err(encode_tx_err(RasterRepoError::PayloadTooLarge(QUOTA_FILE_MSG)));
                }
                Err(UploadQuotaViolation::DailyUpload) => {
                    return Err(encode_tx_err(RasterRepoError::PayloadTooLarge(QUOTA_DAILY_MSG)));
                }
                Err(UploadQuotaViolation::Storage) => {
                    return Err(encode_tx_err(RasterRepoError::PayloadTooLarge(QUOTA_STORAGE_MSG)));
                }
            }

            let payload_slice = input.payload.as_slice();
            let inserted = tx
                .query_opt(
                    INSERT_RASTER_ASSET_RETURNING_SQL,
                    &[
                        &input.work_id,
                        &input.asset_id,
                        &input.media_type,
                        &width_i32,
                        &height_i32,
                        &payload_slice,
                        &incoming_len_i32,
                        &input.sha256,
                        &actor,
                    ],
                )
                .await
                .map_err(map_pg_err_rw)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?;
            decode_manifest(&inserted).map_err(encode_tx_err)
        }
        .await;
        finish_tx(tx, outcome, UNAVAILABLE_MSG).await
    })
    .map_err(decode_tx_err)
}

pub fn get_raster_manifest(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
    asset_id: &str,
) -> Result<RasterManifest, RasterRepoError> {
    let (actor, wid, aid) = (actor_user_id.to_string(), work_id.to_string(), asset_id.to_string());
    let uses_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(move |mut client| async move {
        let tx = begin_tx(
            &mut client,
            Some(IsolationLevel::RepeatableRead),
            true,
            uses_pooler,
            UNAVAILABLE_MSG,
        )
        .await?;
        let outcome = async {
            require_access_tx(&tx, &actor, &wid, AccessOp::View, false)
                .await
                .map_err(encode_tx_err)?;
            let Some(row) = tx
                .query_opt(SELECT_RASTER_META_SQL, &[&wid, &aid])
                .await
                .map_err(map_pg_err_rw)?
            else {
                return Err(encode_tx_err(RasterRepoError::NotFound(NOT_FOUND_MSG)));
            };
            decode_manifest(&row).map_err(encode_tx_err)
        }
        .await;
        finish_tx(tx, outcome, UNAVAILABLE_MSG).await
    })
    .map_err(decode_tx_err)
}

pub fn get_raster_content(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
    asset_id: &str,
) -> Result<RasterContent, RasterRepoError> {
    let (actor, wid, aid) = (actor_user_id.to_string(), work_id.to_string(), asset_id.to_string());
    let uses_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(move |mut client| async move {
        let tx = begin_tx(
            &mut client,
            Some(IsolationLevel::RepeatableRead),
            true,
            uses_pooler,
            UNAVAILABLE_MSG,
        )
        .await?;
        let outcome = async {
            require_access_tx(&tx, &actor, &wid, AccessOp::View, false)
                .await
                .map_err(encode_tx_err)?;
            let Some(row) = tx
                .query_opt(SELECT_RASTER_CONTENT_SQL, &[&wid, &aid])
                .await
                .map_err(map_pg_err_rw)?
            else {
                return Err(encode_tx_err(RasterRepoError::NotFound(NOT_FOUND_MSG)));
            };
            let manifest = decode_manifest(&row).map_err(encode_tx_err)?;
            let payload: Vec<u8> = row.try_get(7).map_err(map_pg_err_rw)?;
            let ok = verify_stored_png_integrity(
                &aid,
                &manifest.asset_id,
                &manifest.sha256,
                manifest.byte_length as usize,
                manifest.width as u32,
                manifest.height as u32,
                &payload,
            );
            if !ok {
                return Err(encode_tx_err(RasterRepoError::IntegrityMismatch));
            }
            Ok(RasterContent { manifest, payload })
        }
        .await;
        finish_tx(tx, outcome, UNAVAILABLE_MSG).await
    })
    .map_err(decode_tx_err)
}

pub fn delete_unreferenced_raster_asset(
    pool: &PgRwPool,
    actor_user_id: &str,
    receipt: RasterCleanupReceipt,
) -> Result<bool, RasterRepoError> {
    let actor = actor_user_id.to_string();
    let uses_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(move |mut client| async move {
        let tx = begin_tx(&mut client, None, false, uses_pooler, UNAVAILABLE_MSG).await?;
        let outcome = async {
            acquire_work_lock(&tx, ADVISORY_LOCK_CRDT_SQL, &receipt.work_id, UNAVAILABLE_MSG)
                .await?;
            lock_actor_for_share_tx(&tx, &actor).await.map_err(encode_tx_err)?;
            // 보상 삭제는 일반 편집이 아니다. 활성 원고 접근과 업로더의 정확한 영수증으로만 허용하고,
            // 같은 원고 잠금 아래 CRDT 참조를 확인한다. 새 편집 권한이나 다른 업로더 삭제 권한은 부여하지 않는다.
            lock_scoped_work_tx(&tx, &actor, &receipt.work_id, true).await?;

            let existing = match tx
                .query_opt(
                    SELECT_RASTER_CLEANUP_CANDIDATE_SQL,
                    &[&receipt.work_id, &receipt.asset_id],
                )
                .await
                .map_err(map_pg_err_rw)?
            {
                Some(row) => Some(RasterCleanupCandidate {
                    asset_id: row.try_get(0).map_err(map_pg_err_rw)?,
                    sha256: row.try_get(1).map_err(map_pg_err_rw)?,
                    media_type: row.try_get(2).map_err(map_pg_err_rw)?,
                    width: row.try_get(3).map_err(map_pg_err_rw)?,
                    height: row.try_get(4).map_err(map_pg_err_rw)?,
                    byte_length: row.try_get(5).map_err(map_pg_err_rw)?,
                    uploaded_by: row.try_get(6).map_err(map_pg_err_rw)?,
                }),
                None => None,
            };

            let snap_row = tx
                .query_opt(SELECT_CRDT_SNAPSHOT_BYTES_SQL, &[&receipt.work_id])
                .await
                .map_err(map_pg_err_rw)?;
            let (snapshot_bytes, compacted_seq) = match snap_row {
                Some(r) => (
                    Some(r.try_get::<_, Vec<u8>>(0).map_err(map_pg_err_rw)?),
                    r.try_get::<_, i64>(1).map_err(map_pg_err_rw)?,
                ),
                None => (None, 0),
            };
            let update_rows = tx
                .query(
                    SELECT_CRDT_UPDATE_BYTES_SQL,
                    &[&receipt.work_id, &compacted_seq],
                )
                .await
                .map_err(map_pg_err_rw)?;
            let mut update_payloads = Vec::with_capacity(update_rows.len());
            for row in &update_rows {
                update_payloads.push(row.try_get::<_, Vec<u8>>(0).map_err(map_pg_err_rw)?);
            }
            let update_slices: Vec<&[u8]> = update_payloads.iter().map(Vec::as_slice).collect();
            let durably_referenced = hydration_references_raster_asset(
                snapshot_bytes.as_deref(),
                &update_slices,
                &receipt.asset_id,
            )
            .map_err(|_| encode_tx_err(RasterRepoError::Unavailable(UNAVAILABLE_MSG)))?;

            let should_delete =
                plan_orphan_cleanup(existing.as_ref(), &actor, &receipt, durably_referenced)
                    .map_err(encode_tx_err)?;
            if !should_delete {
                return Ok(false);
            }

            let deleted = tx
                .query_opt(
                    DELETE_RASTER_ASSET_EXACT_SQL,
                    &[
                        &receipt.work_id,
                        &receipt.asset_id,
                        &receipt.sha256,
                        &receipt.media_type,
                        &receipt.width,
                        &receipt.height,
                        &receipt.byte_length,
                        &actor,
                    ],
                )
                .await
                .map_err(map_pg_err_rw)?;
            Ok(deleted.is_some())
        }
        .await;
        finish_tx(tx, outcome, UNAVAILABLE_MSG).await
    })
    .map_err(decode_tx_err)
}
