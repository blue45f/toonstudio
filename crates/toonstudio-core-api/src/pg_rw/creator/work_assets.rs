#![forbid(unsafe_code)]
//! `studio-work-asset` 핵심 소재·VRM 컷·고아 정리 PG17 직접 R/W 저장소 (`0007`, `0024`, `0048`, `0129`).

use std::collections::{BTreeMap, BTreeSet};

use memchr::memmem;
use serde_json::{json, Value};

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::bg3d_bundle_contract::serialize_canonical_json;
use crate::pg_rw::creator::bg3d_bundles_auth::{acquire_work_advisory_lock_tx, authorize_bg3d_tx};
use crate::pg_rw::creator::work_asset_contract::{
    is_linked_3d_pass_server_asset_id, is_vrm_cut_reserved_asset_id, manifest_json,
    plan_batch_upsert, plan_linked_3d_pass_orphan_cleanup, plan_orphan_cleanup, CleanupCandidate,
    ExistingAssetMeta, StorageObjectRef, WorkAssetWriteInput,
};
use crate::pg_rw::creator::work_assets_sql::{
    assert_same_cut_seal, conflict_msg, decode_intrinsic, decode_manifest_row, not_found_msg,
    quota_http_err, WorkAssetContent, WorkVrmCutSeal, DELETE_ASSET_UNREFERENCED_SQL,
    INSERT_VRM_CUT_SQL, INSERT_WORK_ASSET_SQL, SELECT_ASSETS_IN_SQL, SELECT_ASSET_CONTENT_SQL,
    SELECT_ASSET_FOR_CLEANUP_SQL, SELECT_ASSET_MANIFEST_SQL, SELECT_ANY_GENERATED_REF_FOR_SOURCE_SQL,
    SELECT_CRDT_SNAPSHOT_BYTES_SQL, SELECT_CRDT_UPDATES_BYTES_SQL, SELECT_TOMBSTONES_IN_SQL,
    SELECT_VRM_CUT_BY_ANCHOR_SQL, SELECT_VRM_CUT_STAGE_CHECK_SQL, SELECT_VRM_CUT_TABLE_SQL,
    SELECT_WORK_JSON_SQL, SELECT_WORK_REVISIONS_SQL, SELECT_WORK_USAGE_SQL,
    SELECT_WORK_VRM_CUT_BYTES_SQL,
};
use crate::pg_rw::creator::work_assets_storage_refs::{
    register_storage_object_tx, register_storage_ref_tx,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error, require_actor_id};
use crate::pg_rw::membership_operations::enforce_upload_quota_tx;
use crate::pg_rw::{PgRwError, PgRwPool};

pub fn has_work_vrm_cut_storage(pool: &PgRwPool) -> Result<bool, PgRwError> {
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let row = tx
                .query_one(SELECT_VRM_CUT_TABLE_SQL, &[])
                .await
                .map_err(map_creator_pg_error)?;
            row.try_get(0).map_err(decode_err)
        })
    })
}

pub fn assert_can_edit_work(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    write_context: Option<Value>,
) -> Result<(), PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = work_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, true, true, write_context.as_ref()).await?;
            Ok(())
        })
    })
}

pub fn assert_work_vrm_cut_can_stage(
    pool: &PgRwPool,
    seal: &WorkVrmCutSeal,
    descriptor: &Value,
) -> Result<(), PgRwError> {
    let wid = seal.work_id.clone();
    let aid = seal.anchor_id.clone();
    let seal = seal.clone();
    let desc = descriptor.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(SELECT_VRM_CUT_STAGE_CHECK_SQL, &[&wid, &aid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(());
            };
            let stored_desc: Value = row.try_get(0).map_err(decode_err)?;
            let page_id: Option<String> = row.try_get(1).map_err(decode_err)?;
            let scene_sha: Option<String> = row.try_get(2).map_err(decode_err)?;
            let comp_sha: Option<String> = row.try_get(3).map_err(decode_err)?;
            let bundled: Option<Value> = row.try_get(4).map_err(decode_err)?;
            let attachments: Option<Value> = row.try_get(5).map_err(decode_err)?;
            let desc_match = serialize_canonical_json(&stored_desc)
                .ok()
                .zip(serialize_canonical_json(&desc).ok())
                .is_some_and(|(a, b)| a == b);
            let (Some(p), Some(ss), Some(cs), Some(b), Some(att)) =
                (page_id, scene_sha, comp_sha, bundled, attachments)
            else {
                return Err(conflict_msg("이미 다른 레이어가 쓰고 있는 ID예요."));
            };
            if !desc_match {
                return Err(conflict_msg("이미 다른 레이어가 쓰고 있는 ID예요."));
            }
            assert_same_cut_seal(&p, &ss, &cs, &b, &att, &seal)
        })
    })
}

pub fn upsert_batch(
    pool: &PgRwPool,
    actor_id: &str,
    inputs: Vec<WorkAssetWriteInput>,
    seal: Option<WorkVrmCutSeal>,
    write_context: Option<Value>,
) -> Result<Vec<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if inputs.is_empty() {
        return Err(PgRwError::BadRequest("업로드할 소재가 없어요.".to_string()));
    }
    for input in &inputs {
        if sha256_hex(&input.payload) != input.sha256 {
            return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
        }
        let expected = StorageObjectRef::expected_source(
            &input.sha256,
            input.payload.len() as u64,
            &input.mime_type,
        );
        if !input.storage_object.matches_expected(&expected) {
            return Err(conflict_msg("작품 소재 오브젝트 참조 상태가 일치하지 않아요."));
        }
    }
    let work_id = inputs[0].work_id.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &work_id, true, true, write_context.as_ref()).await?;
            if let Some(ref s) = seal {
                if s.work_id != work_id || inputs[0].asset_id != s.anchor_id {
                    return Err(PgRwError::Forbidden(
                        "이 작품의 소재를 변경할 권한이 없어요.".to_string(),
                    ));
                }
            } else if inputs
                .iter()
                .any(|i| is_vrm_cut_reserved_asset_id(&i.asset_id))
            {
                return Err(conflict_msg(
                    "이미 동기화된 소재 ID는 변경할 수 없어요. 새 ID로 추가해 주세요.",
                ));
            }
            let asset_ids: Vec<String> = inputs
                .iter()
                .map(|i| i.asset_id.clone())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect();
            let reserved_rows = tx
                .query(SELECT_TOMBSTONES_IN_SQL, &[&work_id, &asset_ids])
                .await
                .map_err(map_creator_pg_error)?;
            let reserved_ids: BTreeSet<String> = reserved_rows
                .iter()
                .filter_map(|r| r.try_get::<_, String>(0).ok())
                .collect();
            let existing_rows = tx
                .query(SELECT_ASSETS_IN_SQL, &[&work_id, &asset_ids])
                .await
                .map_err(map_creator_pg_error)?;
            let mut existing_meta = Vec::with_capacity(existing_rows.len());
            let mut row_manifests: BTreeMap<String, Value> = BTreeMap::new();
            for row in &existing_rows {
                let (manifest, _, _, sha) = decode_manifest_row(row)?;
                let aid: String = row.try_get(0).map_err(decode_err)?;
                let etype: String = row.try_get(1).map_err(decode_err)?;
                let desc: Value = row.try_get(3).map_err(decode_err)?;
                let intrinsic = decode_intrinsic(
                    &etype,
                    row.try_get(6).map_err(decode_err)?,
                    row.try_get(7).map_err(decode_err)?,
                    row.try_get(8).map_err(decode_err)?,
                )?;
                existing_meta.push(ExistingAssetMeta {
                    asset_id: aid.clone(),
                    element_type: etype,
                    sha256: sha,
                    descriptor: desc,
                    intrinsic_image: intrinsic,
                });
                row_manifests.insert(aid, manifest);
            }
            let usage_row = tx
                .query_one(SELECT_WORK_USAGE_SQL, &[&work_id])
                .await
                .map_err(map_creator_pg_error)?;
            let asset_count = usize::try_from(usage_row.try_get::<_, i64>(0).map_err(decode_err)?)
                .unwrap_or(usize::MAX);
            let total_bytes =
                u64::try_from(usage_row.try_get::<_, i64>(1).map_err(decode_err)?).unwrap_or(0);
            let cut_table_exists: bool = tx
                .query_one(SELECT_VRM_CUT_TABLE_SQL, &[])
                .await
                .map_err(map_creator_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            let stored_scene_bytes = if cut_table_exists {
                let b: i64 = tx
                    .query_one(SELECT_WORK_VRM_CUT_BYTES_SQL, &[&work_id])
                    .await
                    .map_err(map_creator_pg_error)?
                    .try_get(0)
                    .map_err(decode_err)?;
                u64::try_from(b).unwrap_or(0)
            } else {
                0
            };
            let new_cut = seal
                .as_ref()
                .is_some_and(|s| !existing_meta.iter().any(|m| m.asset_id == s.anchor_id));
            let scene_bytes = if new_cut {
                seal.as_ref().map_or(0, |s| s.scene_text.len() as u64)
            } else {
                0
            };
            let missing = plan_batch_upsert(
                &inputs,
                &existing_meta,
                &reserved_ids,
                asset_count,
                total_bytes.saturating_add(stored_scene_bytes),
                scene_bytes,
            )?;
            if !missing.is_empty() {
                let incoming_bytes = missing
                    .iter()
                    .fold(scene_bytes, |acc, w| acc.saturating_add(w.payload.len() as u64));
                let largest = missing
                    .iter()
                    .map(|w| w.payload.len() as u64)
                    .max()
                    .unwrap_or(0)
                    .max(scene_bytes);
                let mut sorted_ids: Vec<&str> = missing.iter().map(|w| w.asset_id.as_str()).collect();
                sorted_ids.sort_unstable();
                let source_digest = sha256_hex(sorted_ids.join(",").as_bytes());
                let source_key = format!("studio-work-asset:{work_id}:{source_digest}");
                let meta = json!({ "assetCount": missing.len(), "surface": "studio-work-asset" });
                if let Err(q) = enforce_upload_quota_tx(
                    tx,
                    &work_id,
                    incoming_bytes,
                    largest,
                    &source_key,
                    &meta,
                )
                .await?
                {
                    return Err(quota_http_err(q.quota));
                }
                for w in &missing {
                    let byte_i32 =
                        i32::try_from(w.payload.len()).map_err(|_| quota_http_err("file"))?;
                    let (iw, ih, drgba) = match &w.intrinsic_image {
                        Some(img) => (
                            Some(i32::try_from(img.width).unwrap_or(0)),
                            Some(i32::try_from(img.height).unwrap_or(0)),
                            Some(i32::try_from(img.decoded_rgba_bytes).unwrap_or(0)),
                        ),
                        None => (None, None, None),
                    };
                    let ins = tx
                        .query_one(
                            INSERT_WORK_ASSET_SQL,
                            &[
                                &w.work_id,
                                &w.asset_id,
                                &w.element_type,
                                &w.mime_type,
                                &w.descriptor,
                                &w.payload,
                                &byte_i32,
                                &w.sha256,
                                &iw,
                                &ih,
                                &drgba,
                                &actor,
                            ],
                        )
                        .await
                        .map_err(map_creator_pg_error)?;
                    let updated_at: String = ins.try_get(9).map_err(decode_err)?;
                    let val = manifest_json(
                        &w.asset_id,
                        &w.element_type,
                        &w.mime_type,
                        w.payload.len() as u64,
                        &w.sha256,
                        w.intrinsic_image.as_ref(),
                        &w.descriptor,
                        &updated_at,
                    );
                    row_manifests.insert(w.asset_id.clone(), val);
                }
            }
            for w in &inputs {
                let reg_obj = register_storage_object_tx(tx, &w.storage_object, false).await?;
                let _ = register_storage_ref_tx(
                    tx,
                    &actor,
                    &w.work_id,
                    &w.asset_id,
                    &w.asset_id,
                    reg_obj,
                )
                .await?;
            }
            if let Some(s) = seal {
                if let Some(existing_cut) = tx
                    .query_opt(SELECT_VRM_CUT_BY_ANCHOR_SQL, &[&s.work_id, &s.anchor_id])
                    .await
                    .map_err(map_creator_pg_error)?
                {
                    let p: String = existing_cut.try_get(0).map_err(decode_err)?;
                    let ss: String = existing_cut.try_get(2).map_err(decode_err)?;
                    let cs: String = existing_cut.try_get(3).map_err(decode_err)?;
                    let b: Value = existing_cut.try_get(4).map_err(decode_err)?;
                    let a: Value = existing_cut.try_get(5).map_err(decode_err)?;
                    assert_same_cut_seal(&p, &ss, &cs, &b, &a, &s)?;
                } else {
                    if !new_cut {
                        return Err(conflict_msg("이전에 다른 이미지에 쓴 레이어 ID예요."));
                    }
                    tx.execute(
                        INSERT_VRM_CUT_SQL,
                        &[
                            &s.work_id,
                            &s.anchor_id,
                            &s.page_id,
                            &s.scene_text,
                            &s.scene_sha256,
                            &s.composite_sha256,
                            &s.bundled_models,
                            &s.attachments,
                            &s.rights,
                        ],
                    )
                    .await
                    .map_err(map_creator_pg_error)?;
                }
            }
            let mut out = Vec::with_capacity(inputs.len());
            for w in &inputs {
                let m = row_manifests
                    .get(&w.asset_id)
                    .cloned()
                    .ok_or_else(|| conflict_msg("소재 저장 영수증이 불완전해요."))?;
                out.push(m);
            }
            Ok(out)
        })
    })
}

pub fn get_manifest(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    element_type: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, aid, etype) = (
        work_id.to_string(),
        asset_id.to_string(),
        element_type.to_string(),
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, false, None).await?;
            let row = tx
                .query_opt(SELECT_ASSET_MANIFEST_SQL, &[&wid, &aid, &etype])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재를 찾을 수 없어요."))?;
            let (manifest, _, _, _) = decode_manifest_row(&row)?;
            Ok(manifest)
        })
    })
}

pub fn get_content(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    element_type: &str,
) -> Result<WorkAssetContent, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, aid, etype) = (
        work_id.to_string(),
        asset_id.to_string(),
        element_type.to_string(),
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, false, None).await?;
            let row = tx
                .query_opt(SELECT_ASSET_CONTENT_SQL, &[&wid, &aid, &etype])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품 소재를 찾을 수 없어요."))?;
            let (manifest, mime_type, byte_size, sha256) = decode_manifest_row(&row)?;
            let payload: Vec<u8> = row.try_get(10).map_err(decode_err)?;
            Ok(WorkAssetContent {
                manifest,
                mime_type,
                byte_size,
                sha256,
                payload,
            })
        })
    })
}

pub fn get_vrm_cut(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    anchor_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, aid) = (work_id.to_string(), anchor_id.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            authorize_bg3d_tx(tx, &actor, &wid, false, false, None).await?;
            let asset_row = tx
                .query_opt(SELECT_ASSET_MANIFEST_SQL, &[&wid, &aid, &"image"])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품에 저장한 VRM 컷을 찾을 수 없어요."))?;
            let (manifest, _, _, comp_sha) = decode_manifest_row(&asset_row)?;
            let cut_row = tx
                .query_opt(SELECT_VRM_CUT_BY_ANCHOR_SQL, &[&wid, &aid])
                .await
                .map_err(map_creator_pg_error)?
                .ok_or_else(|| not_found_msg("작품에 저장한 VRM 컷을 찾을 수 없어요."))?;
            let page_id: String = cut_row.try_get(0).map_err(decode_err)?;
            let scene_text: String = cut_row.try_get(1).map_err(decode_err)?;
            let scene_sha: String = cut_row.try_get(2).map_err(decode_err)?;
            let stored_comp_sha: String = cut_row.try_get(3).map_err(decode_err)?;
            let bundled: Value = cut_row.try_get(4).map_err(decode_err)?;
            let attachments: Value = cut_row.try_get(5).map_err(decode_err)?;
            if comp_sha != stored_comp_sha || sha256_hex(scene_text.as_bytes()) != scene_sha {
                return Err(conflict_msg("저장된 VRM 컷의 원본 정보가 달라요."));
            }
            let scene: Value = serde_json::from_str(&scene_text)
                .map_err(|_| conflict_msg("저장된 VRM 컷의 원본 정보가 달라요."))?;
            Ok(json!({
                "version": 1,
                "workId": wid,
                "anchorId": aid,
                "pageId": page_id,
                "sceneSha256": scene_sha,
                "compositeSha256": stored_comp_sha,
                "scene": scene,
                "manifest": manifest,
                "attachments": attachments,
                "bundledModels": bundled,
            }))
        })
    })
}

/// 보수적 fail-closed CRDT 참조 검사: Yjs 런타임 크레이트가 없으므로 스냅샷/업데이트 바이트에
/// `scene-element:<encoded>`, 원본 `assetId`, 또는 R8 grain 키(`brushDynamics`/`grain`)가 보이면
/// 모두 참조 중(삭제 불가)으로 판정한다.
pub fn crdt_bytes_may_reference_asset(blobs: &[&[u8]], asset_id: &str) -> bool {
    if blobs.is_empty() {
        return false;
    }
    let scene_key = format!("scene-element:{asset_id}");
    let encoded_scene_key = format!("scene-element:{}", url_encode_component(asset_id));
    let needles: [&[u8]; 5] = [
        scene_key.as_bytes(),
        encoded_scene_key.as_bytes(),
        asset_id.as_bytes(),
        b"brushDynamics",
        b"grain",
    ];
    blobs
        .iter()
        .any(|blob| needles.iter().any(|n| memmem::find(blob, n).is_some()))
}

fn url_encode_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')')
        {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn delete_unreferenced_upload(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    asset_id: &str,
    element_type: &str,
    expected_sha256: &str,
) -> Result<bool, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (wid, aid, etype, sha) = (
        work_id.to_string(),
        asset_id.to_string(),
        element_type.to_string(),
        expected_sha256.to_string(),
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_advisory_lock_tx(tx, &wid).await?;
            authorize_bg3d_tx(tx, &actor, &wid, true, true, None).await?;
            let Some(row) = tx
                .query_opt(SELECT_ASSET_FOR_CLEANUP_SQL, &[&wid, &aid])
                .await
                .map_err(map_creator_pg_error)?
            else {
                return Ok(false);
            };
            let existing = CleanupCandidate {
                element_type: row.try_get(0).map_err(decode_err)?,
                sha256: row.try_get(1).map_err(decode_err)?,
                uploaded_by: row.try_get(2).map_err(decode_err)?,
            };
            if existing.element_type != etype || existing.sha256 != sha {
                return Ok(false);
            }
            if is_vrm_cut_reserved_asset_id(&aid) {
                return Err(conflict_msg(
                    "이미 팀 문서에 기록된 작품 소재는 자동 정리할 수 없어요.",
                ));
            }
            let snap: Option<Vec<u8>> = tx
                .query_opt(SELECT_CRDT_SNAPSHOT_BYTES_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?
                .map(|r| r.try_get(0))
                .transpose()
                .map_err(decode_err)?;
            let upd_rows = tx
                .query(SELECT_CRDT_UPDATES_BYTES_SQL, &[&wid])
                .await
                .map_err(map_creator_pg_error)?;
            let mut upds: Vec<Vec<u8>> = Vec::with_capacity(upd_rows.len());
            for ur in upd_rows {
                upds.push(ur.try_get(0).map_err(decode_err)?);
            }
            let mut slices: Vec<&[u8]> =
                Vec::with_capacity(upds.len() + usize::from(snap.is_some()));
            if let Some(ref s) = snap {
                slices.push(s.as_slice());
            }
            for u in &upds {
                slices.push(u.as_slice());
            }
            let mut json_referenced = false;
            let linked = is_linked_3d_pass_server_asset_id(&aid);
            if linked {
                let cur = tx
                    .query_opt(SELECT_WORK_JSON_SQL, &[&wid])
                    .await
                    .map_err(map_creator_pg_error)?;
                let revs = tx
                    .query(SELECT_WORK_REVISIONS_SQL, &[&wid])
                    .await
                    .map_err(map_creator_pg_error)?;
                json_referenced = match cur {
                    None => true,
                    Some(c) => {
                        let needle = aid.as_str();
                        let cur_hit = (0..3).any(|idx| {
                            c.try_get::<_, Option<Value>>(idx)
                                .ok()
                                .flatten()
                                .is_some_and(|v| v.to_string().contains(needle))
                        });
                        cur_hit
                            || revs.iter().any(|r| {
                                r.try_get::<_, Option<Value>>(0)
                                    .ok()
                                    .flatten()
                                    .is_none_or(|v| v.to_string().contains(needle))
                            })
                    }
                };
            }
            let durably_referenced =
                json_referenced || crdt_bytes_may_reference_asset(&slices, &aid);
            let allowed = if linked {
                plan_linked_3d_pass_orphan_cleanup(
                    Some(&existing),
                    &actor,
                    &etype,
                    &sha,
                    durably_referenced,
                )
            } else {
                plan_orphan_cleanup(Some(&existing), &actor, &etype, &sha, durably_referenced)?
            };
            if !allowed {
                return Ok(false);
            }
            if tx
                .query_opt(SELECT_ANY_GENERATED_REF_FOR_SOURCE_SQL, &[&wid, &aid])
                .await
                .map_err(map_creator_pg_error)?
                .is_some()
            {
                if linked {
                    return Ok(false);
                }
                return Err(conflict_msg(
                    "이미 팀 문서에 기록된 작품 소재는 자동 정리할 수 없어요.",
                ));
            }
            let deleted = tx
                .query_opt(
                    DELETE_ASSET_UNREFERENCED_SQL,
                    &[&wid, &aid, &etype, &sha, &actor],
                )
                .await
                .map_err(map_creator_pg_error)?;
            Ok(deleted.is_some())
        })
    })
}
