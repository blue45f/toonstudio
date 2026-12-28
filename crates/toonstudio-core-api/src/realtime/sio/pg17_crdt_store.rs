#![forbid(unsafe_code)]
//! `RealtimeHub`와 PostgreSQL 17 `creator_work_crdt_*`(`0005`, `0012`, `0015`)를 연결하는
//! 순수 Rust Yjs v1 영속 저장소 어댑터.

use std::sync::{Arc, Mutex};

use crate::crypto::format_iso8601_utc;
use crate::pg_rw::studio_live::crdt_store::{
    append_update, compact, load_document, AppendCrdtUpdateInput, CompactCrdtInput,
    CrdtHydrationState, STUDIO_CRDT_SNAPSHOT_MAX_BYTES, STUDIO_CRDT_UPDATE_MAX_BYTES,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::crdt_bridge::{MAX_CRDT_STATE_VECTOR_BYTES, MAX_CRDT_SYNC_DIFF_BYTES};
use crate::realtime::sio::crdt_state::{
    CrdtApplyUpdateInput, CrdtApplyUpdateOutput, CrdtPersistenceStore, CrdtStoreError,
    CrdtSyncPayload,
};
use crate::realtime::sio::pg17_crdt_guards::{
    check_deletion_root_monotonicity, check_no_client_raster_checkpoint_write,
    decode_yjs_v1_strict, enforce_reader_capabilities, extract_required_reader_capabilities,
    update_mentions_deletion_root, validate_deletion_root_state,
};
use crate::realtime::sio::pg17_crdt_raster_guards::{
    assert_raster_appended_event_admission, check_raster_root_monotonicity,
    update_mentions_raster_root, validate_raster_root_state, RasterGuardError,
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CandidateValidation {
    pub(crate) merged_state: Vec<u8>,
    pub(crate) server_state_vector: Vec<u8>,
    pub(crate) should_compact: bool,
    pub(crate) required_reader_capabilities: Vec<String>,
}

pub struct Pg17CrdtPersistenceStore {
    pool: Arc<PgRwPool>,
}

impl Pg17CrdtPersistenceStore {
    pub fn new(pool: Arc<PgRwPool>) -> Self {
        Self { pool }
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

pub(crate) fn build_sync_payload(
    hydration: &CrdtHydrationState,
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
    enforce_reader_capabilities(&validated.required_reader_capabilities, reader_capabilities)?;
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
        required_reader_capabilities: validated.required_reader_capabilities,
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

pub(crate) fn validate_candidate_against_hydration(
    hydration: &CrdtHydrationState,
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
    enforce_reader_capabilities(&validated.required_reader_capabilities, reader_capabilities)?;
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
    if update_mentions_raster_root(&before_update)
        || update_mentions_raster_root(&candidate_update)
        || update_mentions_raster_root(&merged_update)
    {
        let transition =
            check_raster_root_monotonicity(&before_update, &candidate_update, &merged_update)
                .map_err(map_raster_guard_error)?;
        assert_raster_appended_event_admission(&transition, actor_user_id)
            .map_err(map_raster_guard_error)?;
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
        let hydration = load_document(&self.pool, work_id).map_err(map_read_pg_error)?;
        build_sync_payload(&hydration, state_vector, reader_capabilities)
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
        let payload_for_validate = input.payload.clone();
        let readers_for_validate = input.reader_capabilities.clone();
        let actor_for_validate = input.actor_user_id.clone();
        let captured_err: Arc<Mutex<Option<CrdtStoreError>>> = Arc::new(Mutex::new(None));
        let captured_val: Arc<Mutex<Option<CandidateValidation>>> = Arc::new(Mutex::new(None));
        let err_slot = Arc::clone(&captured_err);
        let val_slot = Arc::clone(&captured_val);
        let res = append_update(
            &self.pool,
            AppendCrdtUpdateInput {
                work_id: input.work_id.clone(),
                update_id: input.update_id.clone(),
                actor_user_id: Some(input.actor_user_id.clone()),
                payload: input.payload.clone(),
                created_at: created_at.clone(),
            },
            move |hydration| match validate_candidate_against_hydration(
                hydration,
                &payload_for_validate,
                &readers_for_validate,
                &actor_for_validate,
            ) {
                Ok(validated) => {
                    if let Ok(mut guard) = val_slot.lock() {
                        *guard = Some(validated);
                    }
                    Ok(())
                }
                Err(err) => {
                    if let Ok(mut guard) = err_slot.lock() {
                        *guard = Some(err);
                    }
                    Err(PgRwError::Unavailable("crdt validation rejected".into()))
                }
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
            Ok(CrdtApplyUpdateOutput {
                update_id: input.update_id.clone(),
                server_sequence,
                server_state_vector: validation.server_state_vector,
                applied_payload: input.payload.clone(),
                duplicate: false,
                required_reader_capabilities: validation.required_reader_capabilities,
            })
        } else {
            let hydration = load_document(&self.pool, &input.work_id).map_err(map_read_pg_error)?;
            let validated = validate_and_merge_hydration(&hydration)?;
            enforce_reader_capabilities(
                &validated.required_reader_capabilities,
                &input.reader_capabilities,
            )?;
            Ok(CrdtApplyUpdateOutput {
                update_id: input.update_id.clone(),
                server_sequence,
                server_state_vector: validated.server_state_vector,
                applied_payload: input.payload.clone(),
                duplicate: true,
                required_reader_capabilities: validated.required_reader_capabilities,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_read::PgReadSettings;
    use crate::pg_rw::studio_live::crdt_store::{CrdtSnapshotRecord, CrdtUpdateRecord};
    use crate::pg_tls::PgConnectionMode;
    use crate::realtime::sio::pg17_crdt_root_schema::test_builders::{
        valid_large_stroke_update, valid_page_update,
    };

    const EMPTY_UPDATE: &[u8] = &[0, 0];
    const EMPTY_SV: &[u8] = &[0];
    const VALID_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";

    fn closed_pool() -> Arc<PgRwPool> {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        Arc::new(
            PgRwPool::from_settings(&PgReadSettings {
                dsn: format!("{}://app:secretPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
                max_size: 1,
                connection_mode: PgConnectionMode::Direct,
                extra_ca_paths: vec![],
                cert_sha256_pin: None,
            })
            .expect("pool"),
        )
    }

    fn mk_upd(seq: i64, payload: Vec<u8>) -> CrdtUpdateRecord {
        CrdtUpdateRecord {
            work_id: "w-1".into(),
            sequence: seq,
            update_id: VALID_UUID.into(),
            actor_user_id: Some("u-1".into()),
            payload,
            created_at: "2026-12-28T00:00:00.000Z".into(),
        }
    }

    #[test]
    fn hydration_sync_candidate_and_compaction_thresholds() {
        let empty = CrdtHydrationState {
            snapshot: None,
            updates: vec![],
        };
        let sync_empty = build_sync_payload(&empty, EMPTY_SV, &[]).expect("empty sync");
        assert_eq!(sync_empty.diff, EMPTY_UPDATE);
        assert_eq!(sync_empty.server_state_vector, EMPTY_SV);
        assert_eq!(sync_empty.server_sequence, 0);

        let ua1 = valid_page_update(10, "p1");
        let ub1 = valid_page_update(20, "p2");
        let sv_a1 = yjs_protocol_v1::encode_state_vector_from_update(&ua1).expect("sv a1");
        let hydrated = CrdtHydrationState {
            snapshot: Some(CrdtSnapshotRecord {
                work_id: "w-1".into(),
                snapshot: ua1.clone(),
                compacted_sequence: 3,
                updated_at: "2026-12-28T00:00:00.000Z".into(),
            }),
            updates: vec![mk_upd(4, ub1.clone())],
        };
        let sync_from_a1 =
            build_sync_payload(&hydrated, &sv_a1, &[]).expect("sync from A1");
        assert_eq!(sync_from_a1.server_sequence, 4);
        assert_eq!(
            yjs_protocol_v1::decode_state_vector_strict(&sync_from_a1.server_state_vector).unwrap(),
            [(10, 7), (20, 7)].into_iter().collect()
        );
        let diff_sv = yjs_protocol_v1::decode_update_strict(&sync_from_a1.diff).expect("decode diff");
        assert!(diff_sv.clients.iter().any(|c| c.client == 20));
        assert!(diff_sv.clients.iter().all(|c| c.client != 10));

        // 63건 -> 64번째 추가 시 컴팩션 임계치 도달
        let many: Vec<CrdtUpdateRecord> = (1..=63)
            .map(|seq| mk_upd(seq, EMPTY_UPDATE.to_vec()))
            .collect();
        let cand = validate_candidate_against_hydration(
            &CrdtHydrationState {
                snapshot: None,
                updates: many,
            },
            &ua1,
            &[],
            "u-1",
        )
        .expect("cand 64");
        assert!(cand.should_compact);

        // 2 MiB 바이트 임계치 검사 (45건 × 46 KiB 이상, 48 KiB 이하 합산)
        let big_payload = valid_large_stroke_update(30, "s-big", 660);
        assert!(big_payload.len() >= 46 * 1024 && big_payload.len() <= STUDIO_CRDT_UPDATE_MAX_BYTES);
        assert!(yjs_protocol_v1::validate_update(&big_payload).is_ok());
        let byte_updates: Vec<CrdtUpdateRecord> = (1..=45)
            .map(|seq| mk_upd(seq, big_payload.clone()))
            .collect();
        let cand_bytes = validate_candidate_against_hydration(
            &CrdtHydrationState {
                snapshot: None,
                updates: byte_updates,
            },
            &big_payload,
            &[],
            "u-1",
        )
        .expect("cand bytes");
        assert!(cand_bytes.should_compact);
    }

    #[test]
    fn fails_closed_on_corruption_write_context_conflict_and_invalid_inputs() {
        let pool = closed_pool();
        let store = Pg17CrdtPersistenceStore::new(Arc::clone(&pool));
        assert!(store.is_durable());
        assert!(!store.supports_scoped_write());

        // writeContext가 실린 요청은 DB 호출 전에 forbidden으로 거절한다.
        let scoped = CrdtApplyUpdateInput {
            work_id: "w-1".into(),
            update_id: VALID_UUID.into(),
            actor_user_id: "u-1".into(),
            payload: EMPTY_UPDATE.to_vec(),
            reader_capabilities: vec![],
            has_write_context: true,
            now_ms: 1_760_000_000_000,
        };
        assert_eq!(store.apply_update(&scoped), Err(CrdtStoreError::Forbidden));

        // 잘못된 UUID / 페이로드 / State Vector / workId는 invalid_payload로 거절한다.
        let mut bad_uuid = scoped.clone();
        bad_uuid.has_write_context = false;
        bad_uuid.update_id = "not-a-uuid".into();
        assert_eq!(
            store.apply_update(&bad_uuid),
            Err(CrdtStoreError::InvalidPayload)
        );
        let mut bad_payload = scoped.clone();
        bad_payload.has_write_context = false;
        bad_payload.payload = vec![0x01, 0xff];
        assert_eq!(
            store.apply_update(&bad_payload),
            Err(CrdtStoreError::InvalidPayload)
        );
        assert_eq!(
            store.sync_bytes("w-1", &[0x01, 0x01], &[]),
            Err(CrdtStoreError::InvalidPayload)
        );
        assert_eq!(
            store.sync_bytes(" bad ", EMPTY_SV, &[]),
            Err(CrdtStoreError::InvalidPayload)
        );

        // 손상 스냅샷 / 비단조 시퀀스 / 손상 업데이트는 StorageCorruption으로 거절한다.
        let bad_snap = CrdtHydrationState {
            snapshot: Some(CrdtSnapshotRecord {
                work_id: "w-1".into(),
                snapshot: vec![0, 0, 99],
                compacted_sequence: 1,
                updated_at: "2026-12-28T00:00:00.000Z".into(),
            }),
            updates: vec![],
        };
        assert_eq!(
            validate_and_merge_hydration(&bad_snap),
            Err(CrdtStoreError::StorageCorruption)
        );
        let non_mono = CrdtHydrationState {
            snapshot: Some(CrdtSnapshotRecord {
                work_id: "w-1".into(),
                snapshot: EMPTY_UPDATE.to_vec(),
                compacted_sequence: 5,
                updated_at: "2026-12-28T00:00:00.000Z".into(),
            }),
            updates: vec![mk_upd(5, EMPTY_UPDATE.to_vec())],
        };
        assert_eq!(
            validate_and_merge_hydration(&non_mono),
            Err(CrdtStoreError::StorageCorruption)
        );
        assert_eq!(
            map_append_pg_error(PgRwError::Conflict {
                code: Some("crdt_update_id_conflict".into()),
                message: "conflict".into(),
                details: None,
            }),
            CrdtStoreError::UpdateIdConflict
        );
        assert_eq!(
            map_append_pg_error(PgRwError::RateLimited("busy".into())),
            CrdtStoreError::Backpressure
        );
        assert!(!try_compact_best_effort(
            &pool,
            "w-1",
            EMPTY_UPDATE.to_vec(),
            1,
            "2026-12-28T00:00:00.000Z".into()
        ));
    }
}
