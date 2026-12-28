#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 7개 API용 PostgreSQL 17 직접 R/W 저장소 (`0121`, `0129`, `0130`).

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::bg3d_bundle_chain::{
    assert_bundle_transition, assert_chain_byte_count, build_sealed_chain, quota_exceeded_error,
};
use crate::pg_rw::creator::bg3d_bundle_contract::{
    hash_canonical_json, object_matches_expected, parse_bundle_manifest, parse_object_reference,
    serialize_canonical_json, Bg3dObjectReference, ParsedBg3dManifest, BG3D_ARTIFACT_ROLES,
    BG3D_CHAIN_INVALID_CODE,
};
use crate::pg_rw::creator::bg3d_bundles_auth::authorize_bg3d_tx;
use crate::pg_rw::creator::{decode_err, map_creator_pg_error, require_actor_id};
use crate::pg_rw::membership_operations::{
    enforce_upload_quota_tx, read_daily_upload_bytes_tx, read_storage_usage_total_tx,
    resolve_effective_resource_policy_tx,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const SEALED_CHAIN_BATCH_SIZE: i64 = 128;

const SELECT_WORK_OWNER_SQL: &str =
    r#"SELECT "userId"::text FROM public."creator_work" WHERE "id" = $1::text LIMIT 1"#;
const CHECK_SCHEMA_READY_V1_SQL: &str = r#"SELECT coalesce(has_table_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'SELECT') AND has_any_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'INSERT'),false) AND coalesce(has_table_privilege(current_user,to_regclass('public.studio_bg3d_bundle_artifact'),'SELECT') AND has_any_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_artifact'),'INSERT'),false) AND coalesce(has_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'state','UPDATE'),false) AND coalesce(has_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'sealedAt','UPDATE'),false) AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid IN (to_regclass('public.studio_bg3d_bundle_revision'),to_regclass('public.studio_bg3d_bundle_artifact')) AND attnum>0 AND NOT attisdropped AND NOT has_column_privilege(current_user,attrelid,attname,'INSERT')) AS ready"#;
const CHECK_SCHEMA_READY_V2_SQL: &str = r#"SELECT coalesce(has_table_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'SELECT') AND has_any_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'INSERT'),false) AND coalesce(has_table_privilege(current_user,to_regclass('public.studio_bg3d_bundle_artifact'),'SELECT') AND has_any_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_artifact'),'INSERT'),false) AND coalesce(has_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'state','UPDATE'),false) AND coalesce(has_column_privilege(current_user,to_regclass('public.studio_bg3d_bundle_revision'),'sealedAt','UPDATE'),false) AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid IN (to_regclass('public.studio_bg3d_bundle_revision'),to_regclass('public.studio_bg3d_bundle_artifact')) AND attnum>0 AND NOT attisdropped AND NOT has_column_privilege(current_user,attrelid,attname,'INSERT')) AND coalesce(has_table_privilege(current_user,to_regclass('public.studio_work_vrm_cut'),'SELECT'),false) AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.studio_bg3d_bundle_revision') AND conname='studio_bg3d_bundle_manifest_check' AND convalidated AND position('toonstudio.bg3d-sixpass-bundle.v2' in pg_get_constraintdef(oid)) > 0) AS ready"#;
const CHECK_VRM_SCHEMA_ONLY_SQL: &str = r#"SELECT coalesce(has_table_privilege(current_user,to_regclass('public.studio_work_vrm_cut'),'SELECT'),false) AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.studio_bg3d_bundle_revision') AND conname='studio_bg3d_bundle_manifest_check' AND convalidated AND position('toonstudio.bg3d-sixpass-bundle.v2' in pg_get_constraintdef(oid)) > 0) AS ready"#;
const SELECT_VRM_CUT_SCENE_SQL: &str = r#"SELECT "sceneText"::text FROM public."studio_work_vrm_cut" WHERE "workId" = $1::text AND "anchorId" = $2::text AND "pageId" = $3::text AND "sceneSha256" = $4::text AND "compositeSha256" = $5::text LIMIT 1"#;
const SELECT_REVISION_SQL: &str = r#"SELECT "manifestHash"::text, "manifest", "state"::text, to_char(("sealedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text LIMIT 1"#;
const SELECT_ARTIFACTS_SQL: &str = r#"SELECT "role"::text, "contentHash"::text, "byteSize"::int8, "objectReference" FROM public."studio_bg3d_bundle_artifact" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text"#;
const SELECT_SEALED_CHAIN_HEAD_SQL: &str = r#"SELECT "renderRevisionId"::text, "parentRevisionId"::text, "manifestHash"::text, "manifest" FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "state" = 'sealed' ORDER BY "renderRevisionId" ASC LIMIT $3::int8"#;
const SELECT_SEALED_CHAIN_AFTER_SQL: &str = r#"SELECT "renderRevisionId"::text, "parentRevisionId"::text, "manifestHash"::text, "manifest" FROM public."studio_bg3d_bundle_revision" WHERE "workId" = $1::text AND "bundleId" = $2::text AND "state" = 'sealed' AND "renderRevisionId" > $3::text ORDER BY "renderRevisionId" ASC LIMIT $4::int8"#;
const INSERT_REVISION_SQL: &str = r#"INSERT INTO public."studio_bg3d_bundle_revision" ("workId", "bundleId", "renderRevisionId", "parentRevisionId", "manifestHash", "manifest", "reservedBytes", "state", "createdBy", "createdAt", "sealedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::int8, 'prepared', $8::text, now(), NULL)"#;
const INSERT_ARTIFACT_SQL: &str = r#"INSERT INTO public."studio_bg3d_bundle_artifact" ("workId", "bundleId", "renderRevisionId", "role", "contentHash", "byteSize", "objectReference", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::int8, $7::jsonb, now())"#;
const SEAL_REVISION_SQL: &str = r#"UPDATE public."studio_bg3d_bundle_revision" SET "state" = 'sealed', "sealedAt" = now() WHERE "workId" = $1::text AND "bundleId" = $2::text AND "renderRevisionId" = $3::text"#;

#[derive(Debug, Clone)]
pub struct Bg3dBundleKey {
    pub work_id: String,
    pub bundle_id: String,
    pub render_revision_id: String,
}

#[derive(Debug, Clone)]
pub struct Bg3dArtifactEntry {
    pub role: &'static str,
    pub object: Bg3dObjectReference,
}

#[derive(Debug, Clone)]
pub struct Bg3dBundleRecord {
    pub manifest: ParsedBg3dManifest,
    pub manifest_hash: String,
    pub state: String,
    pub sealed_at: Option<String>,
    pub linked_vrm_hash: Option<String>,
    pub artifacts: Vec<Bg3dArtifactEntry>,
}

impl Bg3dBundleRecord {
    pub fn uploaded_roles(&self) -> Vec<&'static str> {
        BG3D_ARTIFACT_ROLES
            .iter()
            .copied()
            .filter(|role| self.artifacts.iter().any(|a| a.role == *role))
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bg3dCapabilitiesRecord {
    pub schema_ready: bool,
    pub file_max_bytes: u64,
    pub remaining_storage_bytes: u64,
    pub remaining_daily_upload_bytes: u64,
}

fn conflict_msg(msg: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: msg.to_string(),
        details: None,
    }
}

fn canonical_role(raw: &str) -> Option<&'static str> {
    BG3D_ARTIFACT_ROLES.iter().copied().find(|r| *r == raw)
}

async fn read_work_vrm_cut_actor_hash_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    manifest: &ParsedBg3dManifest,
) -> Result<Option<String>, PgRwError> {
    if manifest.version == 1 {
        return Ok(None);
    }
    let Some(ref cut) = manifest.work_vrm_cut else {
        return Err(conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."));
    };
    let row = tx
        .query_opt(
            SELECT_VRM_CUT_SCENE_SQL,
            &[
                &work_id,
                &cut.anchor_id,
                &manifest.page_id,
                &cut.scene_sha256,
                &cut.composite_sha256,
            ],
        )
        .await
        .map_err(map_creator_pg_error)?
        .ok_or_else(|| conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."))?;
    let scene_text: String = row.try_get(0).map_err(decode_err)?;
    if sha256_hex(scene_text.as_bytes()) != cut.scene_sha256 {
        return Err(conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."));
    }
    let scene_val: Value = serde_json::from_str(&scene_text)
        .map_err(|_| conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."))?;
    let linked = scene_val
        .pointer("/pinnedVersionedCut/source/linkedVrm")
        .ok_or_else(|| conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."))?;
    let digest = hash_canonical_json(linked)
        .map_err(|_| conflict_msg("이 작품과 페이지에서 봉인한 원본 컷을 확인해 주세요."))?;
    Ok(Some(digest))
}

async fn read_bundle_record_tx(
    tx: &Transaction<'_>,
    key: &Bg3dBundleKey,
) -> Result<Bg3dBundleRecord, PgRwError> {
    let row = tx
        .query_opt(
            SELECT_REVISION_SQL,
            &[&key.work_id, &key.bundle_id, &key.render_revision_id],
        )
        .await
        .map_err(map_creator_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("6패스 revision을 찾지 못했어요.".to_string()))?;
    let stored_hash: String = row.try_get(0).map_err(decode_err)?;
    let raw_manifest: Value = row.try_get(1).map_err(decode_err)?;
    let state: String = row.try_get(2).map_err(decode_err)?;
    let sealed_at: Option<String> = row.try_get(3).map_err(decode_err)?;
    let manifest = parse_bundle_manifest(&raw_manifest)
        .map_err(|_| conflict_msg("6패스 revision 저장 영수증이 손상됐어요."))?;
    let manifest_hash = hash_canonical_json(&manifest.normalized)
        .map_err(|_| conflict_msg("6패스 revision 저장 영수증이 손상됐어요."))?;
    if manifest_hash != stored_hash || !matches!(state.as_str(), "prepared" | "sealed") {
        return Err(conflict_msg("6패스 revision 저장 영수증이 손상됐어요."));
    }
    let art_rows = tx
        .query(
            SELECT_ARTIFACTS_SQL,
            &[&key.work_id, &key.bundle_id, &key.render_revision_id],
        )
        .await
        .map_err(map_creator_pg_error)?;
    let mut artifacts = Vec::with_capacity(art_rows.len());
    for ar in &art_rows {
        let role_raw: String = ar.try_get(0).map_err(decode_err)?;
        let content_hash: String = ar.try_get(1).map_err(decode_err)?;
        let byte_size: i64 = ar.try_get(2).map_err(decode_err)?;
        let obj_val: Value = ar.try_get(3).map_err(decode_err)?;
        let role = canonical_role(&role_raw)
            .ok_or_else(|| conflict_msg("6패스 출력 역할이 손상됐어요."))?;
        let object = parse_object_reference(&obj_val)
            .map_err(|_| conflict_msg("6패스 출력 영수증이 manifest와 달라요."))?;
        let byte_u64 = u64::try_from(byte_size)
            .map_err(|_| conflict_msg("6패스 출력 영수증이 manifest와 달라요."))?;
        if !object_matches_expected(&manifest, role, &object)
            || content_hash != object.digest
            || byte_u64 != object.byte_length
        {
            return Err(conflict_msg("6패스 출력 영수증이 manifest와 달라요."));
        }
        artifacts.push(Bg3dArtifactEntry { role, object });
    }
    Ok(Bg3dBundleRecord {
        manifest,
        manifest_hash,
        state,
        sealed_at,
        linked_vrm_hash: None,
        artifacts,
    })
}

async fn read_sealed_chain_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    bundle_id: &str,
) -> Result<(Vec<ParsedBg3dManifest>, Option<String>, Value), PgRwError> {
    let mut manifests = Vec::new();
    let mut cursor: Option<String> = None;
    let mut byte_count: usize = 2;
    loop {
        let rows = match cursor.as_deref() {
            None => tx
                .query(
                    SELECT_SEALED_CHAIN_HEAD_SQL,
                    &[&work_id, &bundle_id, &SEALED_CHAIN_BATCH_SIZE],
                )
                .await
                .map_err(map_creator_pg_error)?,
            Some(c) => tx
                .query(
                    SELECT_SEALED_CHAIN_AFTER_SQL,
                    &[&work_id, &bundle_id, &c, &SEALED_CHAIN_BATCH_SIZE],
                )
                .await
                .map_err(map_creator_pg_error)?,
        };
        for row in &rows {
            let rev_id: String = row.try_get(0).map_err(decode_err)?;
            let parent_id: Option<String> = row.try_get(1).map_err(decode_err)?;
            let stored_hash: String = row.try_get(2).map_err(decode_err)?;
            let raw_manifest: Value = row.try_get(3).map_err(decode_err)?;
            let manifest = parse_bundle_manifest(&raw_manifest).map_err(|_| PgRwError::Conflict {
                code: Some(BG3D_CHAIN_INVALID_CODE.to_string()),
                message: "봉인된 6패스 이력의 식별자·manifest hash가 손상됐어요.".to_string(),
                details: None,
            })?;
            let computed_hash = hash_canonical_json(&manifest.normalized).map_err(|_| {
                PgRwError::Conflict {
                    code: Some(BG3D_CHAIN_INVALID_CODE.to_string()),
                    message: "봉인된 6패스 이력의 식별자·manifest hash가 손상됐어요.".to_string(),
                    details: None,
                }
            })?;
            if manifest.bundle_id != bundle_id
                || manifest.render_revision_id != rev_id
                || manifest.parent_revision_id != parent_id
                || computed_hash != stored_hash
            {
                return Err(PgRwError::Conflict {
                    code: Some(BG3D_CHAIN_INVALID_CODE.to_string()),
                    message: "봉인된 6패스 이력의 식별자·manifest hash가 손상됐어요.".to_string(),
                    details: None,
                });
            }
            let manifest_len = serialize_canonical_json(&manifest.normalized)
                .map_err(|_| conflict_msg("6패스 이력 직렬화에 실패했어요."))?
                .len();
            byte_count = byte_count.saturating_add(manifest_len).saturating_add(1);
            assert_chain_byte_count(byte_count)?;
            manifests.push(manifest);
        }
        if (rows.len() as i64) < SEALED_CHAIN_BATCH_SIZE {
            break;
        }
        cursor = rows
            .last()
            .and_then(|r| r.try_get::<_, String>(0).ok());
        if cursor.is_none() {
            break;
        }
    }
    let (tip, value) = build_sealed_chain(work_id, bundle_id, &manifests)?;
    Ok((manifests, tip, value))
}

async fn verify_parent_record_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    manifest: &ParsedBg3dManifest,
) -> Result<(), PgRwError> {
    let (revisions, tip, _) = read_sealed_chain_tx(tx, work_id, &manifest.bundle_id).await?;
    if tip != manifest.parent_revision_id {
        return Err(conflict_msg(
            "6패스 부모 revision이 현재 봉인된 revision과 달라요. 최신 원고를 다시 확인하세요.",
        ));
    }
    assert_bundle_transition(revisions.last(), manifest)
        .map_err(|_| conflict_msg("6패스 revision의 부모·레이어·그룹 식별자가 기존 원본과 달라요."))?;
    let mut candidate = revisions;
    candidate.push(manifest.clone());
    let _ = build_sealed_chain(work_id, &manifest.bundle_id, &candidate)?;
    Ok(())
}

pub fn read_capabilities(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    manifest_version: u8,
    now_ms: u64,
) -> Result<Bg3dCapabilitiesRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = work_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, false, None).await?;
            let owner_row = tx
                .query_opt(SELECT_WORK_OWNER_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("원고를 찾지 못했어요.".to_string()))?;
            let owner: String = owner_row.try_get(0).map_err(decode_err)?;
            let ready_sql = if manifest_version == 2 {
                CHECK_SCHEMA_READY_V2_SQL
            } else {
                CHECK_SCHEMA_READY_V1_SQL
            };
            let ready_row = tx
                .query_one(ready_sql, &[])
                .await
                .map_err(map_creator_pg_error)?;
            let schema_ready: bool = ready_row.try_get(0).map_err(decode_err)?;
            let policy = resolve_effective_resource_policy_tx(tx, &owner).await?;
            let usage_total = read_storage_usage_total_tx(tx, &owner).await?;
            let daily = read_daily_upload_bytes_tx(tx, &owner, now_ms).await?;
            Ok(Bg3dCapabilitiesRecord {
                schema_ready,
                file_max_bytes: policy.file_max_bytes,
                remaining_storage_bytes: policy.storage_bytes.saturating_sub(usage_total),
                remaining_daily_upload_bytes: policy.daily_upload_max_bytes.saturating_sub(daily),
            })
        })
    })
}

pub fn read_sealed_chain(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    bundle_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = work_id.to_string();
    let bid = bundle_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, true, None).await?;
            let (_, _, value) = read_sealed_chain_tx(tx, &wid, &bid).await?;
            Ok(value)
        })
    })
}

pub fn read_bundle(
    pool: &PgRwPool,
    actor_id: &str,
    key: Bg3dBundleKey,
    for_edit: bool,
    write_context: Option<Value>,
    check_vrm: bool,
) -> Result<Bg3dBundleRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(
                tx,
                &actor,
                &key.work_id,
                for_edit,
                for_edit,
                write_context.as_ref(),
            )
            .await?;
            let mut record = read_bundle_record_tx(tx, &key).await?;
            if check_vrm && for_edit && record.manifest.version == 2 {
                record.linked_vrm_hash =
                    read_work_vrm_cut_actor_hash_tx(tx, &key.work_id, &record.manifest).await?;
            }
            Ok(record)
        })
    })
}

pub fn prepare_bundle(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    manifest: ParsedBg3dManifest,
    write_context: Option<Value>,
) -> Result<Bg3dBundleRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = work_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, true, true, write_context.as_ref()).await?;
            if manifest.version == 2 {
                let row = tx
                    .query_one(CHECK_VRM_SCHEMA_ONLY_SQL, &[])
                    .await
                    .map_err(map_creator_pg_error)?;
                let ready: bool = row.try_get(0).map_err(decode_err)?;
                if !ready {
                    return Err(conflict_msg("팀 캐릭터 6패스 저장소가 아직 준비되지 않았어요."));
                }
                let _ = read_work_vrm_cut_actor_hash_tx(tx, &wid, &manifest).await?;
            }
            let key = Bg3dBundleKey {
                work_id: wid.clone(),
                bundle_id: manifest.bundle_id.clone(),
                render_revision_id: manifest.render_revision_id.clone(),
            };
            let manifest_hash = hash_canonical_json(&manifest.normalized)
                .map_err(|_| conflict_msg("6패스 manifest hash 계산에 실패했어요."))?;
            if let Some(existing) = tx
                .query_opt(
                    SELECT_REVISION_SQL,
                    &[&key.work_id, &key.bundle_id, &key.render_revision_id],
                )
                .await
                .map_err(map_creator_pg_error)?
            {
                let existing_hash: String = existing.try_get(0).map_err(decode_err)?;
                if existing_hash != manifest_hash {
                    return Err(conflict_msg(
                        "이미 사용한 6패스 revision ID의 원본을 바꿀 수 없어요.",
                    ));
                }
                return read_bundle_record_tx(tx, &key).await;
            }
            verify_parent_record_tx(tx, &wid, &manifest).await?;
            let source_key = format!(
                "studio-bg3d-bundle:{}:{}:{}",
                wid, manifest.bundle_id, manifest.render_revision_id
            );
            let meta = json!({
                "surface": "studio-bg3d-bundle",
                "manifestHash": manifest_hash,
                "artifacts": 7,
            });
            if let Err(q) = enforce_upload_quota_tx(
                tx,
                &wid,
                manifest.reserved_bytes,
                manifest.largest_file_bytes,
                &source_key,
                &meta,
            )
            .await?
            {
                return Err(quota_exceeded_error(q.quota));
            }
            let reserved_i64 = i64::try_from(manifest.reserved_bytes)
                .map_err(|_| quota_exceeded_error("file"))?;
            tx.execute(
                INSERT_REVISION_SQL,
                &[
                    &key.work_id,
                    &key.bundle_id,
                    &key.render_revision_id,
                    &manifest.parent_revision_id,
                    &manifest_hash,
                    &manifest.normalized,
                    &reserved_i64,
                    &actor,
                ],
            )
            .await
            .map_err(map_creator_pg_error)?;
            read_bundle_record_tx(tx, &key).await
        })
    })
}

pub fn store_artifact(
    pool: &PgRwPool,
    actor_id: &str,
    key: Bg3dBundleKey,
    role: &'static str,
    object: Bg3dObjectReference,
    write_context: Option<Value>,
) -> Result<Bg3dBundleRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(
                tx,
                &actor,
                &key.work_id,
                true,
                true,
                write_context.as_ref(),
            )
            .await?;
            let record = read_bundle_record_tx(tx, &key).await?;
            if !object_matches_expected(&record.manifest, role, &object) {
                return Err(conflict_msg("업로드 객체가 6패스 manifest와 달라요."));
            }
            if let Some(prev) = record.artifacts.iter().find(|a| a.role == role) {
                if prev.object != object {
                    return Err(conflict_msg(
                        "이미 저장한 6패스 객체 위치를 바꿀 수 없어요.",
                    ));
                }
                return Ok(record);
            }
            if record.state != "prepared" {
                return Err(conflict_msg("봉인한 6패스 revision을 변경할 수 없어요."));
            }
            let byte_i64 = i64::try_from(object.byte_length)
                .map_err(|_| conflict_msg("업로드 객체 크기가 허용 범위를 벗어났어요."))?;
            let obj_json = object.to_internal_json();
            tx.execute(
                INSERT_ARTIFACT_SQL,
                &[
                    &key.work_id,
                    &key.bundle_id,
                    &key.render_revision_id,
                    &role,
                    &object.digest,
                    &byte_i64,
                    &obj_json,
                ],
            )
            .await
            .map_err(map_creator_pg_error)?;
            read_bundle_record_tx(tx, &key).await
        })
    })
}

pub fn seal_bundle(
    pool: &PgRwPool,
    actor_id: &str,
    key: Bg3dBundleKey,
    write_context: Option<Value>,
) -> Result<Bg3dBundleRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(
                tx,
                &actor,
                &key.work_id,
                true,
                true,
                write_context.as_ref(),
            )
            .await?;
            let record = read_bundle_record_tx(tx, &key).await?;
            if record.state == "sealed" {
                return Ok(record);
            }
            let _ = read_work_vrm_cut_actor_hash_tx(tx, &key.work_id, &record.manifest).await?;
            verify_parent_record_tx(tx, &key.work_id, &record.manifest).await?;
            let complete = record.artifacts.len() == BG3D_ARTIFACT_ROLES.len()
                && BG3D_ARTIFACT_ROLES
                    .iter()
                    .all(|role| record.artifacts.iter().any(|a| a.role == *role));
            if !complete {
                return Err(conflict_msg(
                    "장면과 여섯 PNG가 모두 저장된 뒤에만 6패스를 봉인할 수 있어요.",
                ));
            }
            let owner_row = tx
                .query_opt(SELECT_WORK_OWNER_SQL, &[&key.work_id])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("원고를 찾지 못했어요.".to_string()))?;
            let owner: String = owner_row.try_get(0).map_err(decode_err)?;
            let policy = resolve_effective_resource_policy_tx(tx, &owner).await?;
            let usage_total = read_storage_usage_total_tx(tx, &owner).await?;
            if usage_total > policy.storage_bytes {
                return Err(quota_exceeded_error("storage"));
            }
            tx.execute(
                SEAL_REVISION_SQL,
                &[&key.work_id, &key.bundle_id, &key.render_revision_id],
            )
            .await
            .map_err(map_creator_pg_error)?;
            read_bundle_record_tx(tx, &key).await
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_no_runtime_ddl, assert_no_secret_or_object_path_projection,
        assert_sequential_placeholders, assert_tz_utc_to_char,
    };

    #[test]
    fn bg3d_store_sql_enforces_zero_ddl_utc_and_privilege_checks() {
        let sqls = [
            (SELECT_WORK_OWNER_SQL, 1),
            (CHECK_SCHEMA_READY_V1_SQL, 0),
            (CHECK_SCHEMA_READY_V2_SQL, 0),
            (CHECK_VRM_SCHEMA_ONLY_SQL, 0),
            (SELECT_VRM_CUT_SCENE_SQL, 5),
            (SELECT_REVISION_SQL, 3),
            (SELECT_ARTIFACTS_SQL, 3),
            (SELECT_SEALED_CHAIN_HEAD_SQL, 3),
            (SELECT_SEALED_CHAIN_AFTER_SQL, 4),
            (INSERT_REVISION_SQL, 8),
            (INSERT_ARTIFACT_SQL, 7),
            (SEAL_REVISION_SQL, 3),
        ];
        for (sql, n) in sqls {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_tz_utc_to_char(SELECT_REVISION_SQL, r#""sealedAt""#);
        assert!(CHECK_SCHEMA_READY_V2_SQL.contains("studio_bg3d_bundle_manifest_check"));
        assert!(CHECK_SCHEMA_READY_V2_SQL.contains("toonstudio.bg3d-sixpass-bundle.v2"));
        assert!(CHECK_SCHEMA_READY_V2_SQL.contains("convalidated"));
        assert!(CHECK_SCHEMA_READY_V2_SQL.contains("studio_work_vrm_cut"));
        assert!(CHECK_SCHEMA_READY_V1_SQL.contains("has_any_column_privilege"));
        assert!(CHECK_SCHEMA_READY_V1_SQL.contains("has_column_privilege"));
        assert_eq!(SEALED_CHAIN_BATCH_SIZE, 128);
    }
}
