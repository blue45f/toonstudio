#![forbid(unsafe_code)]
//! `studio-work-asset` 비공개 오브젝트 참조·생성물 등록·2단계 삭제 PG17 저장소 (`0024`, `0048`).

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::bg3d_bundles_auth::authorize_bg3d_tx;
use crate::pg_rw::creator::work_asset_contract::StorageObjectRef;
use crate::pg_rw::creator::work_assets_sql::{
    conflict_msg, decode_storage_object_row, not_found_msg, quota_http_err, GeneratedDeletePlan,
    WorkAssetStorageReference, CHECK_PREVIEW_PINNED_SQL, DELETE_ACTIVE_REF_SQL,
    DELETE_DELETING_REF_SQL, INSERT_STORAGE_OBJECT_SQL, INSERT_STORAGE_REF_SQL,
    LOCK_STORAGE_OBJECT_SQL, LOCK_STORAGE_REF_SQL, MARK_OBJECT_DELETED_SQL,
    MARK_OBJECT_DELETING_SQL, MARK_REF_DELETING_SQL, REACTIVATE_STORAGE_OBJECT_SQL,
    SELECT_ACTIVE_STORAGE_REF_JOIN_SQL, SELECT_OTHER_ACTIVE_REF_SQL, SELECT_OTHER_ANY_REF_SQL,
    SELECT_SOURCE_ASSET_EXISTS_SQL, SELECT_STORAGE_OBJECT_SQL, SELECT_STORAGE_REF_CANDIDATE_SQL,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error, require_actor_id};
use crate::pg_rw::membership_operations::enforce_generated_storage_quota_tx;
use crate::pg_rw::{PgRwError, PgRwPool};

pub(super) async fn register_storage_object_tx(
    tx: &Transaction<'_>,
    object: &StorageObjectRef,
    reactivate_deleted: bool,
) -> Result<StorageObjectRef, PgRwError> {
    if object.provider_id.is_empty() {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    let byte_i64 = i64::try_from(object.byte_length)
        .map_err(|_| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
    tx.execute(
        INSERT_STORAGE_OBJECT_SQL,
        &[
            &object.purpose,
            &object.digest,
            &object.contract_version,
            &object.provider_id,
            &object.object_path,
            &byte_i64,
            &object.content_type,
        ],
    )
    .await
    .map_err(map_creator_pg_error)?;
    let row = tx
        .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&object.purpose, &object.digest])
        .await
        .map_err(map_creator_pg_error)?
        .ok_or_else(|| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
    let (mut stored, mut state, mut delete_token) = decode_storage_object_row(&row)?;
    if !stored.matches_expected(object) {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    if state == "deleted" && reactivate_deleted {
        if let Some(updated) = tx
            .query_opt(
                REACTIVATE_STORAGE_OBJECT_SQL,
                &[&object.purpose, &object.digest],
            )
            .await
            .map_err(map_creator_pg_error)?
        {
            (stored, state, delete_token) = decode_storage_object_row(&updated)?;
        }
    }
    if state != "active" || delete_token.is_some() {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    Ok(stored)
}

pub(super) async fn register_storage_ref_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    source_asset_id: &str,
    reference_id: &str,
    object: StorageObjectRef,
) -> Result<WorkAssetStorageReference, PgRwError> {
    tx.execute(
        INSERT_STORAGE_REF_SQL,
        &[
            &work_id,
            &object.purpose,
            &reference_id,
            &object.digest,
            &source_asset_id,
            &actor_id,
        ],
    )
    .await
    .map_err(map_creator_pg_error)?;
    let row = tx
        .query_opt(
            LOCK_STORAGE_REF_SQL,
            &[&work_id, &object.purpose, &reference_id],
        )
        .await
        .map_err(map_creator_pg_error)?
        .ok_or_else(|| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
    let got_source: String = row.try_get(1).map_err(decode_err)?;
    let got_digest: String = row.try_get(3).map_err(decode_err)?;
    let got_state: String = row.try_get(4).map_err(decode_err)?;
    let got_token: Option<String> = row.try_get(5).map_err(decode_err)?;
    if got_source != source_asset_id
        || got_digest != object.digest
        || got_state != "active"
        || got_token.is_some()
    {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    Ok(WorkAssetStorageReference {
        work_id: work_id.to_string(),
        source_asset_id: source_asset_id.to_string(),
        reference_id: reference_id.to_string(),
        object,
    })
}

pub fn assert_can_store_generated_object(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    source_asset_id: &str,
    write_context: Option<Value>,
) -> Result<(), PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = work_id.to_string();
    let sid = source_asset_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, true, true, write_context.as_ref()).await?;
            if tx
                .query_opt(SELECT_SOURCE_ASSET_EXISTS_SQL, &[&wid, &sid])
                .await
                .map_err(map_creator_pg_error)?
                .is_none()
            {
                return Err(not_found_msg("작품 소재를 찾을 수 없어요."));
            }
            Ok(())
        })
    })
}

pub fn find_reusable_storage_object(
    pool: &PgRwPool,
    expected: &StorageObjectRef,
) -> Result<Option<StorageObjectRef>, PgRwError> {
    let purpose = expected.purpose.clone();
    let digest = expected.digest.clone();
    let expected = expected.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(SELECT_STORAGE_OBJECT_SQL, &[&purpose, &digest])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(None);
            };
            let (stored, state, _) = decode_storage_object_row(&row)?;
            if !stored.matches_expected(&expected) || state == "deleting" {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            Ok((state == "active").then_some(stored))
        })
    })
}

pub fn get_storage_reference(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    source_asset_id: &str,
    purpose: &str,
    reference_id: &str,
    source_element_type: Option<&str>,
) -> Result<WorkAssetStorageReference, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, sid, p, rid) = (
        work_id.to_string(),
        source_asset_id.to_string(),
        purpose.to_string(),
        reference_id.to_string(),
    );
    let src_type = source_element_type.map(str::to_string);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, false, None).await?;
            let row = tx
                .query_opt(SELECT_ACTIVE_STORAGE_REF_JOIN_SQL, &[&wid, &p, &rid, &sid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재 오브젝트 참조를 찾을 수 없어요."))?;
            let byte_len: i64 = row.try_get(8).map_err(decode_err)?;
            let byte_u64 = u64::try_from(byte_len)
                .map_err(|_| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
            let object = StorageObjectRef {
                contract_version: row.try_get(3).map_err(decode_err)?,
                provider_id: row.try_get(4).map_err(decode_err)?,
                purpose: row.try_get(5).map_err(decode_err)?,
                digest: row.try_get(6).map_err(decode_err)?,
                object_path: row.try_get(7).map_err(decode_err)?,
                byte_length: byte_u64,
                content_type: row.try_get(9).map_err(decode_err)?,
            };
            if p == "source" {
                let s_type: String = row.try_get(10).map_err(decode_err)?;
                let s_sha: String = row.try_get(11).map_err(decode_err)?;
                let s_size: i32 = row.try_get(12).map_err(decode_err)?;
                let s_mime: String = row.try_get(13).map_err(decode_err)?;
                if rid != sid
                    || src_type.as_deref() != Some(s_type.as_str())
                    || object.digest != format!("sha256:{s_sha}")
                    || object.byte_length != u64::try_from(s_size).unwrap_or(0)
                    || object.content_type != s_mime
                {
                    return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
                }
            }
            Ok(WorkAssetStorageReference {
                work_id: row.try_get(0).map_err(decode_err)?,
                source_asset_id: row.try_get(1).map_err(decode_err)?,
                reference_id: row.try_get(2).map_err(decode_err)?,
                object,
            })
        })
    })
}

pub fn register_generated_storage_reference(
    pool: &PgRwPool,
    actor_id: &str,
    input: WorkAssetStorageReference,
    reactivate_deleted: bool,
    write_context: Option<Value>,
) -> Result<WorkAssetStorageReference, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if input.object.purpose == "source" {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &input.work_id, true, true, write_context.as_ref())
                .await?;
            if tx
                .query_opt(
                    SELECT_SOURCE_ASSET_EXISTS_SQL,
                    &[&input.work_id, &input.source_asset_id],
                )
                .await
                .map_err(map_creator_pg_error)?
                .is_none()
            {
                return Err(not_found_msg("작품 소재를 찾을 수 없어요."));
            }
            let source_key = format!(
                "studio-generated:{}:{}:{}",
                input.work_id, input.object.purpose, input.object.digest
            );
            let meta = json!({
                "surface": "studio-work-asset-generated",
                "sourceAssetId": input.source_asset_id,
                "referenceId": input.reference_id,
            });
            if let Err(q) = enforce_generated_storage_quota_tx(
                tx,
                &input.work_id,
                &input.object.purpose,
                &input.object.digest,
                input.object.byte_length,
                &source_key,
                &meta,
            )
            .await?
            {
                return Err(quota_http_err(q.quota));
            }
            let reg_obj =
                register_storage_object_tx(tx, &input.object, reactivate_deleted).await?;
            register_storage_ref_tx(
                tx,
                &actor,
                &input.work_id,
                &input.source_asset_id,
                &input.reference_id,
                reg_obj,
            )
            .await
        })
    })
}

pub fn begin_generated_storage_reference_delete(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    source_asset_id: &str,
    purpose: &str,
    reference_id: &str,
    expected_digest: &str,
) -> Result<GeneratedDeletePlan, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, sid, p, rid, digest) = (
        work_id.to_string(),
        source_asset_id.to_string(),
        purpose.to_string(),
        reference_id.to_string(),
        expected_digest.to_string(),
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, true, true, None).await?;
            let cand = tx
                .query_opt(SELECT_STORAGE_REF_CANDIDATE_SQL, &[&wid, &p, &rid, &sid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재 오브젝트 참조를 찾을 수 없어요."))?;
            let cand_digest: String = cand.try_get(0).map_err(decode_err)?;
            if cand_digest != digest {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            let obj_row = tx
                .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&p, &cand_digest])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재 오브젝트 참조를 찾을 수 없어요."))?;
            let ref_row = tx
                .query_opt(LOCK_STORAGE_REF_SQL, &[&wid, &p, &rid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재 오브젝트 참조를 찾을 수 없어요."))?;
            if p == "derived" {
                let blob_hash = cand_digest.strip_prefix("sha256:").unwrap_or(&cand_digest);
                if tx
                    .query_opt(CHECK_PREVIEW_PINNED_SQL, &[&wid, &blob_hash])
                    .await
                    .map_err(map_creator_pg_error)?
                    .is_some()
                {
                    return Err(conflict_msg(
                        "이미 팀 문서에 기록된 작품 소재는 자동 정리할 수 없어요.",
                    ));
                }
            }
            let (obj, obj_state, obj_tok) = decode_storage_object_row(&obj_row)?;
            let ref_state: String = ref_row.try_get(4).map_err(decode_err)?;
            let ref_tok: Option<String> = ref_row.try_get(5).map_err(decode_err)?;
            let reference = WorkAssetStorageReference {
                work_id: wid.clone(),
                source_asset_id: sid.clone(),
                reference_id: rid.clone(),
                object: obj,
            };
            if ref_state == "deleting" {
                if obj_state != "deleting" || ref_tok.is_none() || ref_tok != obj_tok {
                    return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
                }
                return Ok(GeneratedDeletePlan {
                    reference,
                    delete_token: ref_tok,
                    remote_delete_required: true,
                });
            }
            if ref_state != "active"
                || ref_tok.is_some()
                || obj_state != "active"
                || obj_tok.is_some()
            {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            let other = tx
                .query_opt(SELECT_OTHER_ACTIVE_REF_SQL, &[&p, &cand_digest, &wid, &rid])
                .await
                .map_err(map_creator_pg_error)?;
            if other.is_some() {
                if tx
                    .query_opt(DELETE_ACTIVE_REF_SQL, &[&wid, &p, &rid])
                    .await
                    .map_err(map_creator_pg_error)?
                    .is_none()
                {
                    return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
                }
                return Ok(GeneratedDeletePlan {
                    reference,
                    delete_token: None,
                    remote_delete_required: false,
                });
            }
            let token = random_uuid_v4();
            let o_upd = tx
                .query_opt(MARK_OBJECT_DELETING_SQL, &[&p, &cand_digest, &token])
                .await
                .map_err(map_creator_pg_error)?;
            let r_upd = tx
                .query_opt(MARK_REF_DELETING_SQL, &[&wid, &p, &rid, &token])
                .await
                .map_err(map_creator_pg_error)?;
            if o_upd.is_none() || r_upd.is_none() {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            Ok(GeneratedDeletePlan {
                reference,
                delete_token: Some(token),
                remote_delete_required: true,
            })
        })
    })
}

pub fn complete_generated_storage_reference_delete(
    pool: &PgRwPool,
    plan: &GeneratedDeletePlan,
) -> Result<(), PgRwError> {
    let Some(ref token) = plan.delete_token else {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    };
    if !plan.remote_delete_required || plan.reference.object.purpose == "source" {
        return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
    }
    let plan = plan.clone();
    let token = token.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let obj = &plan.reference.object;
            let obj_row = tx
                .query_opt(LOCK_STORAGE_OBJECT_SQL, &[&obj.purpose, &obj.digest])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
            let ref_row = tx
                .query_opt(
                    LOCK_STORAGE_REF_SQL,
                    &[&plan.reference.work_id, &obj.purpose, &plan.reference.reference_id],
                )
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."))?;
            let (_, o_state, o_tok) = decode_storage_object_row(&obj_row)?;
            let r_source: String = ref_row.try_get(1).map_err(decode_err)?;
            let r_digest: String = ref_row.try_get(3).map_err(decode_err)?;
            let r_state: String = ref_row.try_get(4).map_err(decode_err)?;
            let r_tok: Option<String> = ref_row.try_get(5).map_err(decode_err)?;
            if o_state != "deleting"
                || r_state != "deleting"
                || o_tok.as_deref() != Some(token.as_str())
                || r_tok.as_deref() != Some(token.as_str())
                || r_digest != obj.digest
                || r_source != plan.reference.source_asset_id
            {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            if tx
                .query_opt(
                    SELECT_OTHER_ANY_REF_SQL,
                    &[
                        &obj.purpose,
                        &obj.digest,
                        &plan.reference.work_id,
                        &plan.reference.reference_id,
                    ],
                )
                .await
                .map_err(map_creator_pg_error)?
                .is_some()
            {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            let dr = tx
                .query_opt(
                    DELETE_DELETING_REF_SQL,
                    &[
                        &plan.reference.work_id,
                        &obj.purpose,
                        &plan.reference.reference_id,
                        &token,
                    ],
                )
                .await
                .map_err(map_creator_pg_error)?;
            let do_upd = tx
                .query_opt(MARK_OBJECT_DELETED_SQL, &[&obj.purpose, &obj.digest, &token])
                .await
                .map_err(map_creator_pg_error)?;
            if dr.is_none() || do_upd.is_none() {
                return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
            }
            Ok(())
        })
    })
}
