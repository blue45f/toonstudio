#![forbid(unsafe_code)]
//! 이벤트 기반 래스터 CRDT 체크포인트 플래너 및 스케줄러 (`studio-crdt-raster-checkpoint.coordinator.ts` 1:1 포트).

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::checkpoint::canonical_studio_raster_json;
use super::{collect_raster_root_entries, update_mentions_raster_root};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex};
use crate::pg_rw::studio_live::crdt_store::{
    enqueue_checkpoint_job, CheckpointFrontier, EnqueueCheckpointJobInput,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::sio::pg17_crdt_guards::DocIndex;
use crate::realtime::sio::pg17_crdt_raster_schema::{
    is_lowercase_rfc_uuid, is_safe_id, parse_decimal_u64_clock, parse_raster_document, EventKey,
    ParsedRasterDocument, RasterGuardError, RASTER_CRDT_VERSION,
};
use crate::realtime::yjs_protocol_v1::YjsUpdate;
use crate::routes::studio_raster_asset::crdt_refs::{
    RESERVED_OPERATIONS_ROOT, RESERVED_SURFACES_ROOT, RESERVED_UNDO_ACKS_ROOT,
    RESERVED_UNDO_OPS_ROOT,
};

#[allow(dead_code)]
pub(crate) const DEFAULT_OPERATION_THRESHOLD: usize = 256;
pub(crate) const STUDIO_CRDT_RASTER_CHECKPOINT_MAX_PER_SURFACE: usize = 8;
pub(crate) const MAX_SCHEDULING_GATES: usize = 4_096;
const MAX_OPERATION_THRESHOLD: usize = 4_096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RasterCheckpointPlan {
    pub surface_id: String,
    pub through: CheckpointFrontier,
    pub request_hash: String,
    pub operation_count: usize,
}

fn extract_nested_field(raw: &str, field: &str) -> Option<Value> {
    let mut parsed: Value = serde_json::from_str(raw).ok()?;
    parsed.as_object_mut()?.remove(field)
}

fn request_hash_from_entries(
    entries: &BTreeMap<(&str, &str), String>,
    doc: &ParsedRasterDocument,
    surface_id: &str,
    through: &EventKey,
) -> Option<String> {
    let surface_raw = entries.get(&(RESERVED_SURFACES_ROOT, surface_id))?;
    let surface_val: Value = serde_json::from_str(surface_raw).ok()?;

    let mut ops: Vec<(&EventKey, &str)> = doc
        .operations
        .iter()
        .filter(|(_, op)| op.surface_id == surface_id && op.order <= *through)
        .map(|(id, op)| (&op.order, id.as_str()))
        .collect();
    ops.sort_unstable_by(|a, b| a.0.cmp(b.0));
    let mut op_vals = Vec::with_capacity(ops.len());
    for (_, id) in ops {
        let raw = entries.get(&(RESERVED_OPERATIONS_ROOT, id))?;
        op_vals.push(extract_nested_field(raw, "operation")?);
    }

    let mut undos: Vec<(&EventKey, &str)> = doc
        .undos
        .iter()
        .filter(|(_, u)| u.surface_id == surface_id && u.order <= *through)
        .map(|(id, u)| (&u.order, id.as_str()))
        .collect();
    undos.sort_unstable_by(|a, b| a.0.cmp(b.0));
    let mut undo_vals = Vec::with_capacity(undos.len());
    for (_, id) in undos {
        let raw = entries.get(&(RESERVED_UNDO_OPS_ROOT, id))?;
        undo_vals.push(extract_nested_field(raw, "undoOperation")?);
    }

    let mut acks: Vec<(&EventKey, &str)> = doc
        .acks
        .iter()
        .filter(|(_, a)| a.surface_id == surface_id && a.order <= *through)
        .map(|(id, a)| (&a.order, id.as_str()))
        .collect();
    acks.sort_unstable_by(|a, b| a.0.cmp(b.0));
    let mut ack_vals = Vec::with_capacity(acks.len());
    for (_, id) in acks {
        let raw = entries.get(&(RESERVED_UNDO_ACKS_ROOT, id))?;
        ack_vals.push(extract_nested_field(raw, "acknowledgement")?);
    }

    let payload = json!({
        "log": {
            "version": RASTER_CRDT_VERSION,
            "surface": surface_val,
            "operations": op_vals,
            "undoOperations": undo_vals,
            "undoAcknowledgements": ack_vals,
        },
        "through": {
            "logicalClock": through.logical_clock.to_string(),
            "actorId": through.actor_id,
            "eventId": through.event_id,
        },
    });
    let canonical = canonical_studio_raster_json(&payload)?;
    Some(sha256_hex(canonical.as_bytes()))
}

/// `studioCrdtRasterCheckpointRequestHash` 1:1 구현:
/// `through` 이하 안정 prefix 로그와 `through` 키의 정규 JSON에 대한 결정적 SHA-256 해시를 산출한다.
#[allow(dead_code)]
pub(crate) fn studio_crdt_raster_checkpoint_request_hash(
    update: &YjsUpdate,
    surface_id: &str,
    through: &CheckpointFrontier,
) -> Result<String, RasterGuardError> {
    let logical_clock = parse_decimal_u64_clock(&through.logical_clock)
        .ok_or(RasterGuardError::InvalidPayload)?;
    if !is_safe_id(surface_id)
        || !is_safe_id(&through.actor_id)
        || !is_lowercase_rfc_uuid(&through.event_id)
    {
        return Err(RasterGuardError::InvalidPayload);
    }
    let index = DocIndex::build(update);
    let snap = collect_raster_root_entries(&index)?;
    let doc = parse_raster_document(&snap.entries)?;
    let through_key = EventKey {
        logical_clock,
        actor_id: through.actor_id.clone(),
        event_id: through.event_id.clone(),
    };
    request_hash_from_entries(&snap.entries, &doc, surface_id, &through_key)
        .ok_or(RasterGuardError::InvalidPayload)
}

fn plan_raster_checkpoint_from_entries(
    entries: &BTreeMap<(&str, &str), String>,
    doc: &ParsedRasterDocument,
    operation_threshold: usize,
    surface_filter: Option<&str>,
) -> Result<Option<RasterCheckpointPlan>, RasterGuardError> {
    let mut candidates: Vec<RasterCheckpointPlan> = Vec::new();
    for surface_id in doc.surfaces.keys() {
        if surface_filter.is_some_and(|want| want != surface_id.as_str()) {
            continue;
        }
        let surface_checkpoints: Vec<_> = doc
            .checkpoints
            .iter()
            .filter(|cp| cp.surface_id == *surface_id)
            .collect();
        if surface_checkpoints.len() >= STUDIO_CRDT_RASTER_CHECKPOINT_MAX_PER_SURFACE {
            continue;
        }
        let previous = surface_checkpoints.iter().copied().max_by(|lhs, rhs| {
            lhs.through
                .cmp(&rhs.through)
                .then_with(|| lhs.checkpoint_id.cmp(&rhs.checkpoint_id))
        });

        let surface_ops: Vec<_> = doc
            .operations
            .values()
            .filter(|op| op.surface_id == *surface_id)
            .collect();
        let ops_after_previous = match previous {
            Some(cp) => surface_ops.iter().filter(|op| op.order > cp.through).count(),
            None => surface_ops.len(),
        };
        if ops_after_previous < operation_threshold {
            continue;
        }

        let max_through = surface_ops
            .iter()
            .map(|op| &op.order)
            .chain(
                doc.undos
                    .values()
                    .filter(|u| u.surface_id == *surface_id)
                    .map(|u| &u.order),
            )
            .chain(
                doc.acks
                    .values()
                    .filter(|a| a.surface_id == *surface_id)
                    .map(|a| &a.order),
            )
            .max();
        let Some(through) = max_through else {
            continue;
        };

        let request_hash = request_hash_from_entries(entries, doc, surface_id, through)
            .ok_or(RasterGuardError::InvalidPayload)?;
        candidates.push(RasterCheckpointPlan {
            surface_id: surface_id.clone(),
            through: CheckpointFrontier {
                logical_clock: through.logical_clock.to_string(),
                actor_id: through.actor_id.clone(),
                event_id: through.event_id.clone(),
            },
            request_hash,
            operation_count: surface_ops.len(),
        });
    }

    candidates.sort_by(|lhs, rhs| {
        rhs.operation_count
            .cmp(&lhs.operation_count)
            .then_with(|| lhs.surface_id.cmp(&rhs.surface_id))
    });
    Ok(candidates.into_iter().next())
}

/// `planStudioCrdtRasterCheckpoint` 1:1 구현:
/// 표면당 체크포인트 상한(8) 미만이며 직전 체크포인트 이후 작업 수가 `operation_threshold` 이상인
/// 표면 중 전체 작업 수가 가장 많은 표면(동률 시 `surface_id` 오름차순)을 선택한다.
#[allow(dead_code)]
pub(crate) fn plan_raster_checkpoint(
    update: &YjsUpdate,
    operation_threshold: usize,
    surface_id: Option<&str>,
) -> Result<Option<RasterCheckpointPlan>, RasterGuardError> {
    let index = DocIndex::build(update);
    let snap = collect_raster_root_entries(&index)?;
    let doc = parse_raster_document(&snap.entries)?;
    plan_raster_checkpoint_from_entries(&snap.entries, &doc, operation_threshold, surface_id)
}

/// 커밋 완료 후 이벤트 기반으로만 래스터 체크포인트 작업을 적재하는 비폴링 스케줄러.
#[derive(Debug)]
#[allow(dead_code)]
pub(crate) struct RasterCheckpointScheduler {
    operation_threshold: usize,
    next_op_gates: Mutex<BTreeMap<String, usize>>,
}

impl Default for RasterCheckpointScheduler {
    fn default() -> Self {
        Self::new()
    }
}

#[allow(dead_code)]
impl RasterCheckpointScheduler {
    pub(crate) fn new() -> Self {
        Self {
            operation_threshold: DEFAULT_OPERATION_THRESHOLD,
            next_op_gates: Mutex::new(BTreeMap::new()),
        }
    }

    pub(crate) fn with_threshold(operation_threshold: usize) -> Self {
        Self {
            operation_threshold: operation_threshold.clamp(1, MAX_OPERATION_THRESHOLD),
            next_op_gates: Mutex::new(BTreeMap::new()),
        }
    }

    pub(crate) fn maybe_enqueue(
        &self,
        pool: &PgRwPool,
        work_id: &str,
        merged_update: &YjsUpdate,
        source_sequence: i64,
        now_ms: u64,
    ) -> bool {
        self.maybe_enqueue_with(work_id, merged_update, source_sequence, now_ms, |input| {
            enqueue_checkpoint_job(pool, input)
        })
    }

    pub(super) fn maybe_enqueue_with<F>(
        &self,
        work_id: &str,
        merged_update: &YjsUpdate,
        source_sequence: i64,
        now_ms: u64,
        enqueue_fn: F,
    ) -> bool
    where
        F: FnOnce(EnqueueCheckpointJobInput) -> Result<bool, PgRwError>,
    {
        if !update_mentions_raster_root(merged_update) || source_sequence <= 0 {
            return false;
        }
        let index = DocIndex::build(merged_update);
        let Ok(snap) = collect_raster_root_entries(&index) else {
            return false;
        };
        let op_count = snap
            .entries
            .keys()
            .filter(|&&(root, _)| root == RESERVED_OPERATIONS_ROOT)
            .count();
        if op_count == 0 {
            return false;
        }
        let next_count = self
            .next_op_gates
            .lock()
            .ok()
            .and_then(|gates| gates.get(work_id).copied())
            .unwrap_or(self.operation_threshold);
        if op_count < next_count {
            return false;
        }

        let Ok(doc) = parse_raster_document(&snap.entries) else {
            return false;
        };
        let Ok(plan_opt) = plan_raster_checkpoint_from_entries(
            &snap.entries,
            &doc,
            self.operation_threshold,
            None,
        ) else {
            return false;
        };
        let Some(plan) = plan_opt else {
            self.remember_next_operation_count(
                work_id,
                op_count.saturating_add(self.operation_threshold),
            );
            return false;
        };

        let input = EnqueueCheckpointJobInput {
            work_id: work_id.to_owned(),
            surface_id: plan.surface_id,
            job_id: random_uuid_v4(),
            proof_id: random_uuid_v4(),
            request_hash: plan.request_hash,
            source_sequence,
            through: plan.through,
            now_iso: format_iso8601_utc(now_ms),
        };
        match enqueue_fn(input) {
            Ok(enqueued) => {
                // 영속 저장소가 응답한 뒤에만 게이트를 전진시켜 일시적 DB 장애가 재시도를 막지 않게 한다.
                self.remember_next_operation_count(
                    work_id,
                    op_count.saturating_add(self.operation_threshold),
                );
                enqueued
            }
            Err(_) => false,
        }
    }

    fn remember_next_operation_count(&self, work_id: &str, next_count: usize) {
        let Ok(mut gates) = self.next_op_gates.lock() else {
            return;
        };
        if !gates.contains_key(work_id) {
            while gates.len() >= MAX_SCHEDULING_GATES {
                gates.pop_first();
            }
        }
        gates.insert(work_id.to_owned(), next_count);
    }

    #[cfg(test)]
    pub(super) fn gate_count(&self) -> usize {
        self.next_op_gates.lock().map(|g| g.len()).unwrap_or(0)
    }

    #[cfg(test)]
    pub(super) fn gate_for(&self, work_id: &str) -> Option<usize> {
        self.next_op_gates
            .lock()
            .ok()
            .and_then(|g| g.get(work_id).copied())
    }
}
