#![forbid(unsafe_code)]
//! `Pg17CrdtPersistenceStore::apply_update` 제한 편집 권한·효과 admission·영수증 트랜잭션 오케스트레이터.

use std::sync::{Arc, Mutex};

use serde_json::json;

use crate::crypto::format_iso8601_utc;
use crate::pg_rw::creator::bg3d_bundle_chain::parse_scoped_write_context;
use crate::pg_rw::creator::bg3d_bundles_auth::{
    authorize_locked_scoped_write_tx, lock_active_actor_for_share_tx, lock_scoped_work_tx,
    ScopedAuthorization,
};
use crate::pg_rw::creator::scoped_write_effects::ScopedWriteEffectAdmission;
use crate::pg_rw::creator::scoped_write_receipts::{
    assert_scoped_write_replay, load_scoped_receipt_tx, persist_scoped_creations_tx,
    record_scoped_receipt_tx, scoped_request_hash, ScopedReceipt,
};
use crate::pg_rw::studio_live::crdt_store::{AppendCrdtUpdateInput, STUDIO_CRDT_UPDATE_MAX_BYTES};
use crate::pg_rw::studio_live::crdt_tx_append::{
    append_update_with_auth_tx, load_hydration_and_db_readers_ro, query_work_db_readers_tx,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::sio::crdt_state::{
    CrdtApplyUpdateInput, CrdtApplyUpdateOutput, CrdtStoreError,
};
use crate::realtime::sio::pg17_crdt_db_admission::{
    merge_canonical_readers, verify_crdt_candidate_db_admissions_tx, CrdtDbAdmissionInput,
};
use crate::realtime::sio::pg17_crdt_guards::{decode_yjs_v1_strict, enforce_reader_capabilities};
use crate::realtime::sio::pg17_crdt_raster_guards::RasterCheckpointScheduler;
use crate::realtime::sio::pg17_crdt_scoped_write::admit_scoped_crdt_update_tx;
use crate::realtime::sio::pg17_crdt_store::{
    is_valid_bounded_id, map_append_pg_error, map_read_pg_error, try_compact_best_effort,
    validate_and_merge_hydration, validate_candidate_against_hydration_with_db_readers,
    CandidateValidation, MAX_ACTOR_ID_CHARS,
};
use crate::realtime::sio::room_types::{is_valid_rfc_uuid, MAX_WORK_ID_LEN};

pub(super) fn apply_update_pg17(
    pool: &Arc<PgRwPool>,
    checkpoint_scheduler: &RasterCheckpointScheduler,
    input: &CrdtApplyUpdateInput,
) -> Result<CrdtApplyUpdateOutput, CrdtStoreError> {
        let validated_write_context = match input.write_context.as_ref() {
            None => None,
            Some(raw) => Some(parse_scoped_write_context(raw).map_err(|_| CrdtStoreError::Forbidden)?),
        };
        if !is_valid_bounded_id(&input.work_id, MAX_WORK_ID_LEN)
            || !is_valid_rfc_uuid(&input.update_id)
            || !is_valid_bounded_id(&input.actor_user_id, MAX_ACTOR_ID_CHARS)
            || input.payload.is_empty()
            || input.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES
            || decode_yjs_v1_strict(&input.payload).is_err()
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        struct AuthState {
            auth: ScopedAuthorization,
            request_hash: String,
            scoped_receipt: Option<ScopedReceipt>,
        }
        struct ValidatedWithScope {
            validation: CandidateValidation,
            scoped_admission: Option<ScopedWriteEffectAdmission>,
        }
        let created_at = format_iso8601_utc(input.now_ms);
        let work_id_auth = input.work_id.clone();
        let actor_auth = input.actor_user_id.clone();
        let update_id_auth = input.update_id.clone();
        let wc_auth = validated_write_context;
        let actor_replay = input.actor_user_id.clone();
        let work_id_val = input.work_id.clone();
        let payload_val = input.payload.clone();
        let readers_val = input.reader_capabilities.clone();
        let actor_val = input.actor_user_id.clone();
        let work_id_after = input.work_id.clone();
        let actor_after = input.actor_user_id.clone();
        let update_id_after = input.update_id.clone();
        let captured_err: Arc<Mutex<Option<CrdtStoreError>>> = Arc::new(Mutex::new(None));
        let err_auth = Arc::clone(&captured_err);
        let err_replay = Arc::clone(&captured_err);
        let err_val = Arc::clone(&captured_err);
        let err_after = Arc::clone(&captured_err);
        let map_auth_err = |pg_err: PgRwError| match pg_err {
            PgRwError::Forbidden(_) => CrdtStoreError::Forbidden,
            PgRwError::Conflict {
                code: Some(ref c),
                ref details,
                ..
            } if c == "studio_scoped_policy_changed" => CrdtStoreError::PolicyChanged {
                policy_version: details
                    .as_ref()
                    .and_then(|d| d.get("policyVersion"))
                    .and_then(|v| v.as_i64())
                    .and_then(|v| i32::try_from(v).ok()),
            },
            PgRwError::Conflict { .. } => CrdtStoreError::Conflict,
            other => map_append_pg_error(other),
        };
        let res = append_update_with_auth_tx(
            pool,
            AppendCrdtUpdateInput {
                work_id: input.work_id.clone(),
                update_id: input.update_id.clone(),
                actor_user_id: Some(input.actor_user_id.clone()),
                payload: input.payload.clone(),
                created_at: created_at.clone(),
            },
            move |tx, payload_hash_hex| {
                Box::pin(async move {
                    // Canonical lock order: advisory lock -> user FOR SHARE -> creator_work FOR SHARE.
                    // Blocks soft-deleted or merged accounts even if an older WS session remained open.
                    if let Err(e) = lock_active_actor_for_share_tx(tx, &actor_auth).await {
                        if let Ok(mut g) = err_auth.lock() {
                            *g = Some(map_auth_err(e));
                        }
                        return Err(PgRwError::Unavailable("crdt actor lock denied".into()));
                    }
                    let work = match lock_scoped_work_tx(tx, &actor_auth, &work_id_auth, false).await {
                        Ok(w) => w,
                        Err(e) => {
                            if let Ok(mut g) = err_auth.lock() {
                                *g = Some(map_auth_err(e));
                            }
                            return Err(PgRwError::Unavailable("crdt auth lock failed".into()));
                        }
                    };
                    let auth = match authorize_locked_scoped_write_tx(
                        tx,
                        &actor_auth,
                        &work_id_auth,
                        work,
                        wc_auth.as_ref(),
                        true,
                    )
                    .await
                    {
                        Ok(a) => a,
                        Err(e) => {
                            if let Ok(mut g) = err_auth.lock() {
                                *g = Some(map_auth_err(e));
                            }
                            return Err(PgRwError::Unavailable("crdt scoped auth denied".into()));
                        }
                    };
                    let request_hash = scoped_request_hash(&json!({
                        "payloadHash": payload_hash_hex,
                        "writeContext": wc_auth.as_ref(),
                    }));
                    let scoped_receipt = if auth.requires_effect_admission() {
                        match load_scoped_receipt_tx(
                            tx,
                            &work_id_auth,
                            &actor_auth,
                            "crdt",
                            &update_id_auth,
                            &request_hash,
                        )
                        .await
                        {
                            Ok(r) => r,
                            Err(e) => {
                                if let Ok(mut g) = err_auth.lock() {
                                    *g = Some(map_auth_err(e));
                                }
                                return Err(PgRwError::Unavailable("crdt scoped receipt failed".into()));
                            }
                        }
                    } else {
                        None
                    };
                    Ok(AuthState {
                        auth,
                        request_hash,
                        scoped_receipt,
                    })
                })
            },
            move |_tx, auth_state, _receipt| {
                Box::pin(async move {
                    if assert_scoped_write_replay(
                        &auth_state.auth,
                        &actor_replay,
                        auth_state.scoped_receipt.as_ref(),
                    )
                    .is_err()
                    {
                        if let Ok(mut g) = err_replay.lock() {
                            *g = Some(CrdtStoreError::Forbidden);
                        }
                        return Err(PgRwError::Unavailable("crdt scoped replay denied".into()));
                    }
                    Ok(())
                })
            },
            move |tx, hydration, auth_state| {
                Box::pin(async move {
                    let initial_db_readers =
                        match query_work_db_readers_tx(tx, &work_id_val).await {
                            Ok(readers) => readers,
                            Err(pg_err) => {
                                if let Ok(mut guard) = err_val.lock() {
                                    *guard = Some(map_read_pg_error(pg_err));
                                }
                                return Err(PgRwError::Unavailable(
                                    "crdt initial db reader query failed".into(),
                                ));
                            }
                        };
                    let mut validated = match validate_candidate_against_hydration_with_db_readers(
                        hydration,
                        &initial_db_readers,
                        &payload_val,
                        &readers_val,
                        &actor_val,
                    ) {
                        Ok(val) => val,
                        Err(err) => {
                            if let Ok(mut guard) = err_val.lock() {
                                *guard = Some(err);
                            }
                            return Err(PgRwError::Unavailable("crdt validation rejected".into()));
                        }
                    };
                    // Run scope effect admission before DB asset existence checks and R8 PNG decoding
                    // to prevent unauthorized actors from probing same-work asset IDs or spending CPU.
                    let scoped_admission = if auth_state.auth.requires_effect_admission() {
                        match admit_scoped_crdt_update_tx(
                            tx,
                            &work_id_val,
                            &validated.before_update,
                            &validated.candidate_update,
                            &validated.merged_update,
                            &auth_state.auth,
                        )
                        .await
                        {
                            Ok(adm) => Some(adm),
                            Err(pg_err) => {
                                if let Ok(mut guard) = err_val.lock() {
                                    *guard = Some(map_auth_err(pg_err));
                                }
                                return Err(PgRwError::Unavailable(
                                    "crdt scoped effect denied".into(),
                                ));
                            }
                        }
                    } else {
                        None
                    };
                    let db_readers = match verify_crdt_candidate_db_admissions_tx(
                        tx,
                        &CrdtDbAdmissionInput {
                            work_id: &work_id_val,
                            actor_user_id: &actor_val,
                            before_update: &validated.before_update,
                            candidate_update: &validated.candidate_update,
                            merged_update: &validated.merged_update,
                            reader_capabilities: &readers_val,
                            appended_raster_assets: &validated.appended_raster_assets,
                            allow_scoped_view: auth_state.auth.context.is_some(),
                        },
                    )
                    .await
                    {
                        Ok(readers) => readers,
                        Err(err) => {
                            if let Ok(mut guard) = err_val.lock() {
                                *guard = Some(err);
                            }
                            return Err(PgRwError::Unavailable(
                                "crdt db admission rejected".into(),
                            ));
                        }
                    };
                    let merged_required = merge_canonical_readers(&[
                        &validated.required_reader_capabilities,
                        &db_readers,
                    ]);
                    if let Err(err) =
                        enforce_reader_capabilities(&merged_required, &readers_val)
                    {
                        if let Ok(mut guard) = err_val.lock() {
                            *guard = Some(err);
                        }
                        return Err(PgRwError::Unavailable(
                            "crdt reader capability rejected".into(),
                        ));
                    }
                    validated.required_reader_capabilities = merged_required;
                    Ok(ValidatedWithScope {
                        validation: validated,
                        scoped_admission,
                    })
                })
            },
            move |tx, auth_state, receipt, val_out| {
                Box::pin(async move {
                    if let Some(ref admission) = val_out.scoped_admission {
                        if let Err(pg_err) = persist_scoped_creations_tx(
                            tx,
                            &work_id_after,
                            &auth_state.auth,
                            &admission.created,
                        )
                        .await
                        {
                            if let Ok(mut guard) = err_after.lock() {
                                *guard = Some(map_auth_err(pg_err));
                            }
                            return Err(PgRwError::Unavailable(
                                "crdt scoped creation persist failed".into(),
                            ));
                        }
                        let resp = json!({ "sequence": receipt.sequence.to_string() });
                        if let Err(pg_err) = record_scoped_receipt_tx(
                            tx,
                            &work_id_after,
                            &actor_after,
                            &auth_state.auth,
                            "crdt",
                            &update_id_after,
                            &auth_state.request_hash,
                            &admission.target_ids,
                            &resp,
                        )
                        .await
                        {
                            if let Ok(mut guard) = err_after.lock() {
                                *guard = Some(map_auth_err(pg_err));
                            }
                            return Err(PgRwError::Unavailable(
                                "crdt scoped receipt insert failed".into(),
                            ));
                        }
                    }
                    Ok(())
                })
            },
        );
        let (appended, validated_opt) = match res {
            Ok(out) => out,
            Err(pg_err) => {
                if let Some(err) = captured_err.lock().ok().and_then(|mut g| g.take()) {
                    return Err(err);
                }
                return Err(map_append_pg_error(pg_err));
            }
        };
        let server_sequence =
            u64::try_from(appended.receipt.sequence).map_err(|_| CrdtStoreError::StorageCorruption)?;
        if appended.inserted {
            let validation = validated_opt
                .map(|v| v.validation)
                .ok_or(CrdtStoreError::Internal)?;
            if validation.should_compact {
                let _ = try_compact_best_effort(
                    pool,
                    &input.work_id,
                    validation.merged_state,
                    appended.receipt.sequence,
                    created_at,
                );
            }
            let _ = checkpoint_scheduler.maybe_enqueue(
                pool,
                &input.work_id,
                &validation.merged_update,
                appended.receipt.sequence,
                input.now_ms,
            );
            Ok(CrdtApplyUpdateOutput {
                update_id: input.update_id.clone(),
                server_sequence,
                server_state_vector: validation.server_state_vector,
                applied_payload: input.payload.clone(),
                duplicate: false,
                required_reader_capabilities: validation.required_reader_capabilities,
            })
        } else {
            let (hydration, db_readers) = load_hydration_and_db_readers_ro(pool, &input.work_id)
                .map_err(map_read_pg_error)?;
            let validated = validate_and_merge_hydration(&hydration)?;
            let required_reader_capabilities = merge_canonical_readers(&[
                &validated.required_reader_capabilities,
                &db_readers,
            ]);
            enforce_reader_capabilities(
                &required_reader_capabilities,
                &input.reader_capabilities,
            )?;
            Ok(CrdtApplyUpdateOutput {
                update_id: input.update_id.clone(),
                server_sequence,
                server_state_vector: validated.server_state_vector,
                applied_payload: input.payload.clone(),
                duplicate: true,
                required_reader_capabilities,
            })
        }
    }
