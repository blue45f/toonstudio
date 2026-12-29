#![forbid(unsafe_code)]
//! `RealtimeHub`와 PostgreSQL 17 `creator_work_crdt_*`(`0005`, `0012`, `0015`)를 연결하는
//! 순수 Rust Yjs v1 영속 저장소 어댑터.

use std::sync::{Arc, Mutex};

use crate::crypto::format_iso8601_utc;
use crate::pg_rw::studio_live::crdt_store::{
    compact, AppendCrdtUpdateInput, CompactCrdtInput, CrdtHydrationState,
    STUDIO_CRDT_SNAPSHOT_MAX_BYTES, STUDIO_CRDT_UPDATE_MAX_BYTES,
};
use crate::pg_rw::studio_live::crdt_tx_append::{
    append_update_tx, load_hydration_and_db_readers_ro, query_work_db_readers_tx,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::crdt_bridge::{MAX_CRDT_STATE_VECTOR_BYTES, MAX_CRDT_SYNC_DIFF_BYTES};
use crate::realtime::sio::crdt_state::{
    CrdtApplyUpdateInput, CrdtApplyUpdateOutput, CrdtPersistenceStore, CrdtStoreError,
    CrdtSyncPayload,
};
use crate::realtime::sio::pg17_crdt_db_admission::{
    merge_canonical_readers, verify_crdt_candidate_db_admissions_tx, AppendedRasterAssetCheck,
    CrdtDbAdmissionInput,
};
use crate::realtime::sio::pg17_crdt_guards::{
    check_deletion_root_monotonicity, check_no_client_raster_checkpoint_write,
    decode_yjs_v1_strict, enforce_reader_capabilities, extract_required_reader_capabilities,
    update_mentions_deletion_root, validate_deletion_root_state,
};
use crate::realtime::sio::pg17_crdt_raster_guards::{
    assert_appended_raster_layers_writable, assert_raster_appended_event_admission,
    assert_raster_appended_events_after_checkpoint_horizon, check_raster_root_monotonicity,
    update_mentions_raster_root, validate_raster_root_state, RasterCheckpointScheduler,
    RasterGuardError,
};
use crate::realtime::sio::pg17_crdt_root_schema::{
    check_work_asset_identity_preservation, has_valid_studio_crdt_root_schema,
};
use crate::realtime::sio::pg17_crdt_shared3d_guards::{
    check_shared3d_bg3d_r8_transition, update_mentions_shared3d_bg3d_r8,
    validate_shared3d_bg3d_r8_state,
};
use crate::realtime::sio::room_types::{has_control_char, is_valid_rfc_uuid, MAX_WORK_ID_LEN};
use crate::realtime::yjs_protocol_v1;

/// 스냅샷 컴팩션 트리거 임계치: 미압축 업데이트 64건 또는 누적 2 MiB 이상.
pub const CRDT_COMPACT_UPDATE_THRESHOLD: usize = 64;
pub const CRDT_COMPACT_BYTES_THRESHOLD: usize = 2 * 1024 * 1024;
const MAX_ACTOR_ID_CHARS: usize = 160;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ValidatedHydration {
    pub(crate) merged_state: Vec<u8>,
    pub(crate) server_state_vector: Vec<u8>,
    pub(crate) server_sequence: i64,
    pub(crate) update_count: usize,
    pub(crate) total_update_bytes: usize,
    pub(crate) required_reader_capabilities: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct CandidateValidation {
    pub(crate) merged_state: Vec<u8>,
    pub(crate) before_update: yjs_protocol_v1::YjsUpdate,
    pub(crate) candidate_update: yjs_protocol_v1::YjsUpdate,
    pub(crate) merged_update: yjs_protocol_v1::YjsUpdate,
    pub(crate) appended_raster_assets: Vec<AppendedRasterAssetCheck>,
    pub(crate) server_state_vector: Vec<u8>,
    pub(crate) should_compact: bool,
    pub(crate) required_reader_capabilities: Vec<String>,
}

pub struct Pg17CrdtPersistenceStore {
    pool: Arc<PgRwPool>,
    checkpoint_scheduler: RasterCheckpointScheduler,
}

impl Pg17CrdtPersistenceStore {
    pub fn new(pool: Arc<PgRwPool>) -> Self {
        Self {
            pool,
            checkpoint_scheduler: RasterCheckpointScheduler::new(),
        }
    }
}

fn is_valid_bounded_id(raw: &str, max_chars: usize) -> bool {
    let trimmed = raw.trim();
    !trimmed.is_empty()
        && trimmed == raw
        && trimmed.chars().count() <= max_chars
        && !has_control_char(trimmed)
}

pub(crate) fn validate_and_merge_hydration(
    hydration: &CrdtHydrationState,
) -> Result<ValidatedHydration, CrdtStoreError> {
    let mut slices: Vec<&[u8]> = Vec::with_capacity(
        hydration.updates.len() + usize::from(hydration.snapshot.is_some()),
    );
    let mut prev_seq = 0i64;
    let mut deletion_root_seen = false;
    let mut raster_root_seen = false;
    let mut shared3d_bg3d_r8_seen = false;
    let mut rolling_state: Option<(Vec<u8>, yjs_protocol_v1::YjsUpdate)> = None;
    if let Some(snap) = hydration.snapshot.as_ref() {
        if snap.compacted_sequence < 0
            || snap.snapshot.is_empty()
            || snap.snapshot.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES
        {
            return Err(CrdtStoreError::StorageCorruption);
        }
        let parsed_snap =
            decode_yjs_v1_strict(&snap.snapshot).map_err(|_| CrdtStoreError::StorageCorruption)?;
        if !has_valid_studio_crdt_root_schema(&parsed_snap) {
            return Err(CrdtStoreError::StorageCorruption);
        }
        if update_mentions_deletion_root(&parsed_snap) {
            validate_deletion_root_state(&parsed_snap)
                .map_err(|_| CrdtStoreError::StorageCorruption)?;
            deletion_root_seen = true;
        }
        if update_mentions_raster_root(&parsed_snap) {
            validate_raster_root_state(&parsed_snap)
                .map_err(|_| CrdtStoreError::StorageCorruption)?;
            raster_root_seen = true;
        }
        if update_mentions_shared3d_bg3d_r8(&parsed_snap) {
            validate_shared3d_bg3d_r8_state(&parsed_snap)
                .map_err(|_| CrdtStoreError::StorageCorruption)?;
            shared3d_bg3d_r8_seen = true;
        }
        if deletion_root_seen || raster_root_seen || shared3d_bg3d_r8_seen {
            rolling_state = Some((snap.snapshot.clone(), parsed_snap));
        }
        prev_seq = snap.compacted_sequence;
        slices.push(snap.snapshot.as_slice());
    }
    let mut total_update_bytes = 0usize;
    for upd in &hydration.updates {
        if upd.sequence <= prev_seq
            || upd.payload.is_empty()
            || upd.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES
        {
            return Err(CrdtStoreError::StorageCorruption);
        }
        let parsed_upd =
            decode_yjs_v1_strict(&upd.payload).map_err(|_| CrdtStoreError::StorageCorruption)?;
        let touches_deletion = update_mentions_deletion_root(&parsed_upd);
        let touches_raster = update_mentions_raster_root(&parsed_upd);
        let touches_shared3d_bg3d_r8 = update_mentions_shared3d_bg3d_r8(&parsed_upd);
        if deletion_root_seen
            || touches_deletion
            || raster_root_seen
            || touches_raster
            || shared3d_bg3d_r8_seen
            || touches_shared3d_bg3d_r8
        {
            let (prev_bytes, prev_parsed) = if let Some(state) = rolling_state.take() {
                state
            } else if slices.is_empty() {
                let empty = yjs_protocol_v1::empty_update();
                let parsed_empty =
                    decode_yjs_v1_strict(&empty).map_err(|_| CrdtStoreError::StorageCorruption)?;
                (empty, parsed_empty)
            } else {
                let prev_bytes = yjs_protocol_v1::merge_updates(&slices)
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
                let parsed_prev = decode_yjs_v1_strict(&prev_bytes)
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
                (prev_bytes, parsed_prev)
            };
            let next_bytes =
                yjs_protocol_v1::merge_updates(&[prev_bytes.as_slice(), upd.payload.as_slice()])
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
            if next_bytes.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES {
                return Err(CrdtStoreError::StorageCorruption);
            }
            let next_parsed =
                decode_yjs_v1_strict(&next_bytes).map_err(|_| CrdtStoreError::StorageCorruption)?;
            if deletion_root_seen || touches_deletion {
                check_deletion_root_monotonicity(&prev_parsed, &parsed_upd, &next_parsed)
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
                deletion_root_seen = true;
            }
            if raster_root_seen || touches_raster {
                check_raster_root_monotonicity(&prev_parsed, &parsed_upd, &next_parsed)
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
                raster_root_seen = true;
            }
            if shared3d_bg3d_r8_seen || touches_shared3d_bg3d_r8 {
                check_shared3d_bg3d_r8_transition(&prev_parsed, &next_parsed)
                    .map_err(|_| CrdtStoreError::StorageCorruption)?;
                shared3d_bg3d_r8_seen = true;
            }
            rolling_state = Some((next_bytes, next_parsed));
        }
        prev_seq = upd.sequence;
        total_update_bytes = total_update_bytes
            .checked_add(upd.payload.len())
            .ok_or(CrdtStoreError::StorageCorruption)?;
        slices.push(upd.payload.as_slice());
    }
    let (merged_state, merged_update) = if let Some(state) = rolling_state {
        state
    } else if slices.is_empty() {
        let empty = yjs_protocol_v1::empty_update();
        let parsed = decode_yjs_v1_strict(&empty).map_err(|_| CrdtStoreError::StorageCorruption)?;
        (empty, parsed)
    } else {
        let merged = yjs_protocol_v1::merge_updates(&slices)
            .map_err(|_| CrdtStoreError::StorageCorruption)?;
        let parsed = decode_yjs_v1_strict(&merged).map_err(|_| CrdtStoreError::StorageCorruption)?;
        (merged, parsed)
    };
    if merged_state.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES
        || !has_valid_studio_crdt_root_schema(&merged_update)
    {
        return Err(CrdtStoreError::StorageCorruption);
    }
    let server_state_vector = yjs_protocol_v1::encode_state_vector_from_update(&merged_state)
        .map_err(|_| CrdtStoreError::StorageCorruption)?;
    if server_state_vector.len() > MAX_CRDT_STATE_VECTOR_BYTES {
        return Err(CrdtStoreError::StorageCorruption);
    }
    let required_reader_capabilities = extract_required_reader_capabilities(&merged_update);
    Ok(ValidatedHydration {
        merged_state,
        server_state_vector,
        server_sequence: prev_seq,
        update_count: hydration.updates.len(),
        total_update_bytes,
        required_reader_capabilities,
    })
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn build_sync_payload(
    hydration: &CrdtHydrationState,
    state_vector: &[u8],
    reader_capabilities: &[String],
) -> Result<CrdtSyncPayload, CrdtStoreError> {
    build_sync_payload_with_db_readers(hydration, &[], state_vector, reader_capabilities)
}

pub(crate) fn build_sync_payload_with_db_readers(
    hydration: &CrdtHydrationState,
    db_required_readers: &[String],
    state_vector: &[u8],
    reader_capabilities: &[String],
) -> Result<CrdtSyncPayload, CrdtStoreError> {
    if state_vector.is_empty()
        || state_vector.len() > MAX_CRDT_STATE_VECTOR_BYTES
        || yjs_protocol_v1::decode_state_vector_strict(state_vector).is_err()
    {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let validated = validate_and_merge_hydration(hydration)?;
    let required_reader_capabilities = merge_canonical_readers(&[
        &validated.required_reader_capabilities,
        db_required_readers,
    ]);
    enforce_reader_capabilities(&required_reader_capabilities, reader_capabilities)?;
    let diff = yjs_protocol_v1::diff_update(&validated.merged_state, state_vector)
        .map_err(|_| CrdtStoreError::StorageCorruption)?;
    if diff.len() > MAX_CRDT_SYNC_DIFF_BYTES {
        return Err(CrdtStoreError::StorageCorruption);
    }
    let server_sequence =
        u64::try_from(validated.server_sequence).map_err(|_| CrdtStoreError::StorageCorruption)?;
    Ok(CrdtSyncPayload {
        diff,
        server_state_vector: validated.server_state_vector,
        server_sequence,
        required_reader_capabilities,
    })
}

fn map_raster_guard_error(err: RasterGuardError) -> CrdtStoreError {
    match err {
        RasterGuardError::Forbidden => CrdtStoreError::Forbidden,
        RasterGuardError::Mutation | RasterGuardError::InvalidPayload => {
            CrdtStoreError::InvalidPayload
        }
    }
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn validate_candidate_against_hydration(
    hydration: &CrdtHydrationState,
    candidate_payload: &[u8],
    reader_capabilities: &[String],
    actor_user_id: &str,
) -> Result<CandidateValidation, CrdtStoreError> {
    validate_candidate_against_hydration_with_db_readers(
        hydration,
        &[],
        candidate_payload,
        reader_capabilities,
        actor_user_id,
    )
}

pub(crate) fn validate_candidate_against_hydration_with_db_readers(
    hydration: &CrdtHydrationState,
    db_required_readers: &[String],
    candidate_payload: &[u8],
    reader_capabilities: &[String],
    actor_user_id: &str,
) -> Result<CandidateValidation, CrdtStoreError> {
    if candidate_payload.is_empty() || candidate_payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let candidate_update =
        decode_yjs_v1_strict(candidate_payload).map_err(|_| CrdtStoreError::InvalidPayload)?;
    let validated = validate_and_merge_hydration(hydration)?;
    let before_required = merge_canonical_readers(&[
        &validated.required_reader_capabilities,
        db_required_readers,
    ]);
    enforce_reader_capabilities(&before_required, reader_capabilities)?;
    let before_update = decode_yjs_v1_strict(&validated.merged_state)
        .map_err(|_| CrdtStoreError::StorageCorruption)?;
    let merged_state =
        yjs_protocol_v1::merge_updates(&[validated.merged_state.as_slice(), candidate_payload])
            .map_err(|_| CrdtStoreError::InvalidPayload)?;
    if merged_state.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES {
        return Err(CrdtStoreError::Backpressure);
    }
    let merged_update =
        decode_yjs_v1_strict(&merged_state).map_err(|_| CrdtStoreError::InvalidPayload)?;
    if !has_valid_studio_crdt_root_schema(&merged_update) {
        return Err(CrdtStoreError::InvalidPayload);
    }
    check_deletion_root_monotonicity(&before_update, &candidate_update, &merged_update)
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    check_no_client_raster_checkpoint_write(&before_update, &candidate_update, &merged_update)
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    let mut appended_raster_assets = Vec::new();
    if update_mentions_raster_root(&before_update)
        || update_mentions_raster_root(&candidate_update)
        || update_mentions_raster_root(&merged_update)
    {
        let transition =
            check_raster_root_monotonicity(&before_update, &candidate_update, &merged_update)
                .map_err(map_raster_guard_error)?;
        assert_raster_appended_event_admission(&transition, actor_user_id)
            .map_err(map_raster_guard_error)?;
        assert_raster_appended_events_after_checkpoint_horizon(&transition)
            .map_err(map_raster_guard_error)?;
        assert_appended_raster_layers_writable(&transition, &merged_update)
            .map_err(map_raster_guard_error)?;
        appended_raster_assets = transition
            .appended_raster_assets()
            .iter()
            .map(|r| AppendedRasterAssetCheck {
                asset_id: r.asset_id.clone(),
                sha256: r.sha256.clone(),
                byte_length: r.byte_length,
                media_type: r.media_type.clone(),
                width: r.width,
                height: r.height,
            })
            .collect();
    }
    check_work_asset_identity_preservation(&before_update, &merged_update)
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    if update_mentions_shared3d_bg3d_r8(&before_update)
        || update_mentions_shared3d_bg3d_r8(&candidate_update)
        || update_mentions_shared3d_bg3d_r8(&merged_update)
    {
        check_shared3d_bg3d_r8_transition(&before_update, &merged_update)
            .map_err(|_| CrdtStoreError::InvalidPayload)?;
    }
    let required_reader_capabilities = extract_required_reader_capabilities(&merged_update);
    enforce_reader_capabilities(&required_reader_capabilities, reader_capabilities)?;
    let server_state_vector = yjs_protocol_v1::encode_state_vector_from_update(&merged_state)
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    if server_state_vector.len() > MAX_CRDT_STATE_VECTOR_BYTES {
        return Err(CrdtStoreError::Backpressure);
    }
    let next_count = validated.update_count.saturating_add(1);
    let next_bytes = validated
        .total_update_bytes
        .saturating_add(candidate_payload.len());
    let should_compact =
        next_count >= CRDT_COMPACT_UPDATE_THRESHOLD || next_bytes >= CRDT_COMPACT_BYTES_THRESHOLD;
    Ok(CandidateValidation {
        merged_state,
        before_update,
        candidate_update,
        merged_update,
        appended_raster_assets,
        server_state_vector,
        should_compact,
        required_reader_capabilities,
    })
}

pub(crate) fn try_compact_best_effort(
    pool: &PgRwPool,
    work_id: &str,
    snapshot: Vec<u8>,
    through_sequence: i64,
    updated_at: String,
) -> bool {
    if through_sequence <= 0
        || snapshot.is_empty()
        || snapshot.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES
    {
        return false;
    }
    compact(
        pool,
        CompactCrdtInput {
            work_id: work_id.to_owned(),
            snapshot,
            through_sequence,
            updated_at,
        },
    )
    .unwrap_or(false)
}

fn map_read_pg_error(err: PgRwError) -> CrdtStoreError {
    match err {
        PgRwError::BadRequest(_) => CrdtStoreError::InvalidPayload,
        PgRwError::Forbidden(_) | PgRwError::Unauthorized(_) | PgRwError::NotFound(_) => {
            CrdtStoreError::Forbidden
        }
        PgRwError::RateLimited(_) => CrdtStoreError::Backpressure,
        PgRwError::Conflict { .. } => CrdtStoreError::UpdateIdConflict,
        PgRwError::InvalidConfig(_) | PgRwError::Unavailable(_) => CrdtStoreError::Internal,
    }
}

fn map_append_pg_error(err: PgRwError) -> CrdtStoreError {
    match err {
        PgRwError::Conflict { .. } => CrdtStoreError::UpdateIdConflict,
        other => map_read_pg_error(other),
    }
}

impl CrdtPersistenceStore for Pg17CrdtPersistenceStore {
    fn is_durable(&self) -> bool {
        true
    }

    fn supports_scoped_write(&self) -> bool {
        false
    }

    fn sync_bytes(
        &self,
        work_id: &str,
        state_vector: &[u8],
        reader_capabilities: &[String],
    ) -> Result<CrdtSyncPayload, CrdtStoreError> {
        if !is_valid_bounded_id(work_id, MAX_WORK_ID_LEN)
            || state_vector.is_empty()
            || state_vector.len() > MAX_CRDT_STATE_VECTOR_BYTES
            || yjs_protocol_v1::decode_state_vector_strict(state_vector).is_err()
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        let (hydration, db_readers) =
            load_hydration_and_db_readers_ro(&self.pool, work_id).map_err(map_read_pg_error)?;
        build_sync_payload_with_db_readers(
            &hydration,
            &db_readers,
            state_vector,
            reader_capabilities,
        )
    }

    fn apply_update(
        &self,
        input: &CrdtApplyUpdateInput,
    ) -> Result<CrdtApplyUpdateOutput, CrdtStoreError> {
        if input.has_write_context {
            return Err(CrdtStoreError::Forbidden);
        }
        if !is_valid_bounded_id(&input.work_id, MAX_WORK_ID_LEN)
            || !is_valid_rfc_uuid(&input.update_id)
            || !is_valid_bounded_id(&input.actor_user_id, MAX_ACTOR_ID_CHARS)
            || input.payload.is_empty()
            || input.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES
            || decode_yjs_v1_strict(&input.payload).is_err()
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        let created_at = format_iso8601_utc(input.now_ms);
        let work_id_for_validate = input.work_id.clone();
        let payload_for_validate = input.payload.clone();
        let readers_for_validate = input.reader_capabilities.clone();
        let actor_for_validate = input.actor_user_id.clone();
        let captured_err: Arc<Mutex<Option<CrdtStoreError>>> = Arc::new(Mutex::new(None));
        let captured_val: Arc<Mutex<Option<CandidateValidation>>> = Arc::new(Mutex::new(None));
        let err_slot = Arc::clone(&captured_err);
        let val_slot = Arc::clone(&captured_val);
        let res = append_update_tx(
            &self.pool,
            AppendCrdtUpdateInput {
                work_id: input.work_id.clone(),
                update_id: input.update_id.clone(),
                actor_user_id: Some(input.actor_user_id.clone()),
                payload: input.payload.clone(),
                created_at: created_at.clone(),
            },
            move |tx, hydration| {
                Box::pin(async move {
                    let initial_db_readers =
                        match query_work_db_readers_tx(tx, &work_id_for_validate).await {
                            Ok(readers) => readers,
                            Err(pg_err) => {
                                if let Ok(mut guard) = err_slot.lock() {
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
                        &payload_for_validate,
                        &readers_for_validate,
                        &actor_for_validate,
                    ) {
                        Ok(val) => val,
                        Err(err) => {
                            if let Ok(mut guard) = err_slot.lock() {
                                *guard = Some(err);
                            }
                            return Err(PgRwError::Unavailable("crdt validation rejected".into()));
                        }
                    };
                    let db_readers = match verify_crdt_candidate_db_admissions_tx(
                        tx,
                        &CrdtDbAdmissionInput {
                            work_id: &work_id_for_validate,
                            actor_user_id: &actor_for_validate,
                            before_update: &validated.before_update,
                            candidate_update: &validated.candidate_update,
                            merged_update: &validated.merged_update,
                            reader_capabilities: &readers_for_validate,
                            appended_raster_assets: &validated.appended_raster_assets,
                        },
                    )
                    .await
                    {
                        Ok(readers) => readers,
                        Err(err) => {
                            if let Ok(mut guard) = err_slot.lock() {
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
                        enforce_reader_capabilities(&merged_required, &readers_for_validate)
                    {
                        if let Ok(mut guard) = err_slot.lock() {
                            *guard = Some(err);
                        }
                        return Err(PgRwError::Unavailable(
                            "crdt reader capability rejected".into(),
                        ));
                    }
                    validated.required_reader_capabilities = merged_required;
                    if let Ok(mut guard) = val_slot.lock() {
                        *guard = Some(validated);
                    }
                    Ok(())
                })
            },
        );
        let appended = match res {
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
            let validation = captured_val
                .lock()
                .ok()
                .and_then(|mut g| g.take())
                .ok_or(CrdtStoreError::Internal)?;
            if validation.should_compact {
                let _ = try_compact_best_effort(
                    &self.pool,
                    &input.work_id,
                    validation.merged_state,
                    appended.receipt.sequence,
                    created_at,
                );
            }
            let _ = self.checkpoint_scheduler.maybe_enqueue(
                &self.pool,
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
            let (hydration, db_readers) = load_hydration_and_db_readers_ro(&self.pool, &input.work_id)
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
}

#[cfg(test)]
#[path = "pg17_crdt_store_tests.rs"]
mod tests;
