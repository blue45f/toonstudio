#![forbid(unsafe_code)]
//! 실시간 CRDT 저장소 주입 경계(`CrdtPersistenceStore`), `(userId, workId)` 공유 쿼터 제한기,
//! `binary-v1` 채널 선택 상태·멱등 영수증 원장 및 인메모리 룸 동기화/적용 헬퍼.
//!
//! ## 영속성 경계 메모
//! PG17 정본 마이그레이션 `0005`(`creator_work_crdt_update`, `creator_work_crdt_update_receipt`,
//! `creator_work_crdt_snapshot`) 저장소는 `crate::realtime::sio::pg17_crdt_store::Pg17CrdtPersistenceStore`가
//! 순수 Rust Yjs v1 코덱(`crate::realtime::yjs_protocol_v1`)과 결합해 구현하며, `studio-live` PG17 도메인 활성 시
//! `CoreState::try_with_storage`에서 `RealtimeHub::set_crdt_store`로 자동 주입된다.
//! 외부 저장소가 주입되지 않으면(`RealtimeHub::has_durable_crdt_store() == false`) 인메모리
//! `CrdtRoomState`와 연결 수명 기준 멱등 영수증으로만 동작하며, `edit` 권한이 없거나 검증되지
//! 않은 `writeContext`가 실린 쓰기 요청은 모두 fail-closed(`forbidden`)로 거절한다.

use serde_json::Value;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::Arc;

use crate::crypto::{random_uuid_v4, sha256};
use crate::realtime::crdt_bridge::{
    decode_tscr_envelope, CrdtRoomState, TscrEnvelope, TscrKind, YjsStateVector,
    MAX_CRDT_SYNC_DIFF_BYTES,
};
use crate::realtime::sio::crdt_node_load::{CrdtNodeLoadTracker, PendingCrdtOpGuard};
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::sio::crdt_protocol::{
    parse_common_binary_work_id, parse_common_legacy_work_id, STUDIO_CRDT_BINARY_SYNC_EVENT,
    STUDIO_CRDT_BINARY_UPDATE_EVENT, STUDIO_CRDT_SYNC_EVENT, STUDIO_CRDT_UPDATE_EVENT,
};
use crate::realtime::sio::packet::{resolve_binary_placeholder, SioPacket, SioPacketKind};
use crate::realtime::sio::room_types::ack_err;
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::ws::handshake::base64_std_decode;

const MAX_IN_MEMORY_RECEIPTS_PER_WORK: usize = 8_192;

const CRDT_SYNC_LIMIT: usize = 30;
const CRDT_SYNC_WINDOW_MS: u64 = 60_000;
const CRDT_OPERATION_BURST: f64 = 120.0;
const CRDT_OPERATIONS_PER_SECOND: f64 = 40.0;
const CRDT_BYTE_BURST: f64 = (2 * 1_024 * 1_024) as f64;
const CRDT_BYTES_PER_SECOND: f64 = (1_024 * 1_024) as f64;
const CRDT_QUOTA_BUCKET_LIMIT: usize = 4_096;
const CRDT_QUOTA_CLEANUP_INTERVAL_MS: u64 = 30_000;
const CRDT_QUOTA_IDLE_TTL_MS: u64 = 10 * 60_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtSyncPayload {
    pub diff: Vec<u8>,
    pub server_state_vector: Vec<u8>,
    pub server_sequence: u64,
    pub required_reader_capabilities: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct CrdtApplyUpdateInput {
    pub work_id: String,
    pub update_id: String,
    pub actor_user_id: String,
    pub payload: Vec<u8>,
    pub reader_capabilities: Vec<String>,
    pub write_context: Option<Value>,
    pub now_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtApplyUpdateOutput {
    pub update_id: String,
    pub server_sequence: u64,
    pub server_state_vector: Vec<u8>,
    pub applied_payload: Vec<u8>,
    pub duplicate: bool,
    pub required_reader_capabilities: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CrdtStoreError {
    InvalidPayload,
    UpdateIdConflict,
    Forbidden,
    PolicyChanged { policy_version: Option<i32> },
    Conflict,
    ReaderUpgradeRequired(Vec<String>),
    Backpressure,
    StorageCorruption,
    Internal,
}

/// PG17 `0005`(`creator_work_crdt_update*`) 영속 저장소 연동을 위한 서버 주입 경계.
pub trait CrdtPersistenceStore: Send + Sync {
    fn is_durable(&self) -> bool;

    fn supports_scoped_write(&self) -> bool {
        false
    }

    fn sync_bytes(
        &self,
        work_id: &str,
        state_vector: &[u8],
        reader_capabilities: &[String],
    ) -> Result<CrdtSyncPayload, CrdtStoreError>;

    fn apply_update(
        &self,
        input: &CrdtApplyUpdateInput,
    ) -> Result<CrdtApplyUpdateOutput, CrdtStoreError>;
}

#[derive(Debug, Clone)]
pub(crate) struct CrdtWireSelection {
    pub(crate) work_id: String,
    pub(crate) selection_epoch: String,
    pub(crate) selected: bool,
}

#[derive(Debug, Clone)]
struct CrdtReceipt {
    payload_hash: [u8; 32],
    server_sequence: u64,
    required_reader_capabilities: Vec<String>,
}

#[derive(Debug, Default)]
struct WorkReceiptLedger {
    order: VecDeque<String>,
    by_id: HashMap<String, CrdtReceipt>,
}

impl WorkReceiptLedger {
    fn get(&self, update_id: &str) -> Option<&CrdtReceipt> {
        self.by_id.get(update_id)
    }

    fn insert(&mut self, update_id: String, receipt: CrdtReceipt) {
        if self.by_id.contains_key(&update_id) {
            return;
        }
        while self.order.len() >= MAX_IN_MEMORY_RECEIPTS_PER_WORK {
            if let Some(oldest) = self.order.pop_front() {
                self.by_id.remove(&oldest);
            }
        }
        self.order.push_back(update_id.clone());
        self.by_id.insert(update_id, receipt);
    }
}

#[derive(Debug, Clone, Copy)]
struct SyncBucket {
    count: usize,
    resets_at_ms: u64,
    updated_at_ms: u64,
}

#[derive(Debug, Clone, Copy)]
struct TokenBucket {
    operation_tokens: f64,
    byte_tokens: f64,
    updated_at_ms: u64,
}

/// NestJS `StudioLiveCrdtQuotaLimiter`와 동일한 `(userId, workId)` 공유 예산 제한기.
#[derive(Debug, Default)]
pub struct CrdtQuotaLimiter {
    sync_buckets: HashMap<(String, String), SyncBucket>,
    token_buckets: HashMap<(String, String), TokenBucket>,
    last_cleanup_ms: Option<u64>,
}

impl CrdtQuotaLimiter {
    pub fn consume_sync(&mut self, user_id: &str, work_id: &str, now_ms: u64) -> bool {
        self.cleanup(now_ms);
        let key = (user_id.to_string(), work_id.to_string());
        if !self.sync_buckets.contains_key(&key)
            && self.sync_buckets.len() >= CRDT_QUOTA_BUCKET_LIMIT
        {
            return false;
        }
        match self.sync_buckets.get_mut(&key) {
            Some(bucket) if bucket.resets_at_ms > now_ms => {
                bucket.updated_at_ms = now_ms;
                if bucket.count >= CRDT_SYNC_LIMIT {
                    return false;
                }
                bucket.count += 1;
                true
            }
            _ => {
                self.sync_buckets.insert(
                    key,
                    SyncBucket {
                        count: 1,
                        resets_at_ms: now_ms.saturating_add(CRDT_SYNC_WINDOW_MS),
                        updated_at_ms: now_ms,
                    },
                );
                true
            }
        }
    }

    pub fn consume_update(
        &mut self,
        user_id: &str,
        work_id: &str,
        decoded_bytes: usize,
        now_ms: u64,
    ) -> bool {
        self.cleanup(now_ms);
        let key = (user_id.to_string(), work_id.to_string());
        if !self.token_buckets.contains_key(&key)
            && self.token_buckets.len() >= CRDT_QUOTA_BUCKET_LIMIT
        {
            return false;
        }
        let existing = self.token_buckets.get(&key).copied();
        let elapsed_secs = existing
            .map(|b| now_ms.saturating_sub(b.updated_at_ms) as f64 / 1_000.0)
            .unwrap_or(0.0);
        let op_tokens = existing
            .map(|b| {
                (b.operation_tokens + elapsed_secs * CRDT_OPERATIONS_PER_SECOND)
                    .min(CRDT_OPERATION_BURST)
            })
            .unwrap_or(CRDT_OPERATION_BURST);
        let byte_tokens = existing
            .map(|b| {
                (b.byte_tokens + elapsed_secs * CRDT_BYTES_PER_SECOND).min(CRDT_BYTE_BURST)
            })
            .unwrap_or(CRDT_BYTE_BURST);
        let cost = decoded_bytes as f64;
        let accepted = op_tokens >= 1.0 && byte_tokens >= cost;
        self.token_buckets.insert(
            key,
            TokenBucket {
                operation_tokens: if accepted { op_tokens - 1.0 } else { op_tokens },
                byte_tokens: if accepted { byte_tokens - cost } else { byte_tokens },
                updated_at_ms: now_ms,
            },
        );
        accepted
    }

    fn cleanup(&mut self, now_ms: u64) {
        if self.last_cleanup_ms.is_some_and(|last| {
            now_ms >= last && now_ms.saturating_sub(last) < CRDT_QUOTA_CLEANUP_INTERVAL_MS
        }) {
            return;
        }
        self.last_cleanup_ms = Some(now_ms);
        self.sync_buckets.retain(|_, b| b.resets_at_ms > now_ms);
        self.token_buckets.retain(|_, b| {
            if now_ms < b.updated_at_ms {
                return false;
            }
            now_ms.saturating_sub(b.updated_at_ms) < CRDT_QUOTA_IDLE_TTL_MS
        });
    }
}

#[derive(Default)]
pub(crate) struct RemoteHashLedger {
    order: VecDeque<[u8; 32]>,
    seen: BTreeSet<[u8; 32]>,
}

impl RemoteHashLedger {
    pub(crate) fn insert_if_new(&mut self, hash: [u8; 32]) -> bool {
        if self.seen.contains(&hash) {
            return false;
        }
        while self.order.len() >= 1_024 {
            if let Some(oldest) = self.order.pop_front() {
                self.seen.remove(&oldest);
            }
        }
        self.order.push_back(hash);
        self.seen.insert(hash);
        true
    }
}

#[derive(Default)]
pub(crate) struct CrdtWireState {
    pub(crate) selections: HashMap<String, CrdtWireSelection>,
    pub(crate) binary_rooms: HashMap<String, BTreeSet<String>>,
    receipts: HashMap<String, WorkReceiptLedger>,
    pub(crate) remote_tscr_hashes: HashMap<String, RemoteHashLedger>,
    pub(crate) quota: CrdtQuotaLimiter,
    pub(crate) store: Option<Arc<dyn CrdtPersistenceStore>>,
    pub(crate) node_load: Arc<CrdtNodeLoadTracker>,
}

impl CrdtWireState {
    pub(crate) fn with_node_load(node_load: Arc<CrdtNodeLoadTracker>) -> Self {
        Self {
            node_load,
            ..Self::default()
        }
    }
}

pub(crate) fn sync_crdt_node_load_counts_locked(guard: &HubInner) {
    guard.crdt_wire.node_load.set_room_and_connection_counts(
        guard.rooms.len(),
        guard.crdt_wire.binary_rooms.len(),
        guard.connections.len(),
    );
}

impl RealtimeHub {
    /// PG17 `0005` CRDT 저장소를 주입한다. 기본값은 인메모리 룸 허브(`None`)다.
    pub fn set_crdt_store(&self, store: Arc<dyn CrdtPersistenceStore>) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.crdt_wire.store = Some(store);
        }
    }

    /// 영속 CRDT 저장소가 실제로 연결되어 있는지 honest하게 보고한다.
    pub fn has_durable_crdt_store(&self) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.crdt_wire.store.as_ref().map(|s| s.is_durable()))
            .unwrap_or(false)
    }
}

pub(crate) fn issue_join_crdt_wire_epoch_locked(
    guard: &mut HubInner,
    conn_id: &str,
    work_id: &str,
) -> String {
    cleanup_crdt_wire_connection_locked(guard, conn_id);
    let epoch = random_uuid_v4();
    guard.crdt_wire.selections.insert(
        conn_id.to_string(),
        CrdtWireSelection {
            work_id: work_id.to_string(),
            selection_epoch: epoch.clone(),
            selected: false,
        },
    );
    epoch
}

pub(crate) fn cleanup_crdt_wire_for_work_locked(
    guard: &mut HubInner,
    conn_id: &str,
    work_id: &str,
) {
    let matches_work = guard
        .crdt_wire
        .selections
        .get(conn_id)
        .is_some_and(|s| s.work_id == work_id);
    if matches_work {
        guard.crdt_wire.selections.remove(conn_id);
    }
    remove_from_binary_room(&mut guard.crdt_wire.binary_rooms, work_id, conn_id);
    sync_crdt_node_load_counts_locked(guard);
}

pub(crate) fn cleanup_crdt_wire_connection_locked(guard: &mut HubInner, conn_id: &str) {
    if let Some(prev) = guard.crdt_wire.selections.remove(conn_id) {
        remove_from_binary_room(&mut guard.crdt_wire.binary_rooms, &prev.work_id, conn_id);
    }
    sync_crdt_node_load_counts_locked(guard);
}

pub(crate) fn clear_crdt_receipts_for_empty_room_locked(guard: &mut HubInner, work_id: &str) {
    guard.crdt_wire.remote_tscr_hashes.remove(work_id);
    if guard.crdt_wire.store.is_none() {
        guard.crdt_wire.receipts.remove(work_id);
    }
}

/// 원격 인스턴스 브로드캐스트 CRDT 업데이트를 중복·루프 없이 로컬 `room.crdt`에 기록한다.
pub(crate) fn apply_remote_crdt_receipt_locked(
    guard: &mut HubInner,
    work_id: &str,
    update_id: Option<&str>,
    server_sequence: Option<u64>,
    envelope: TscrEnvelope,
    now_ms: u64,
) {
    if !matches!(envelope.kind, TscrKind::Update | TscrKind::SyncDiff) {
        return;
    }
    let room_key = room_key_for_work(work_id);
    if !guard.rooms.contains_key(&room_key) {
        return;
    }
    let payload_hash = sha256(&envelope.payload);
    if let Some(uid) = update_id {
        if guard.crdt_wire.store.is_some() {
            return;
        }
        if guard
            .crdt_wire
            .receipts
            .get(work_id)
            .and_then(|ledger| ledger.get(uid))
            .is_some()
        {
            return;
        }
    } else if !guard
        .crdt_wire
        .remote_tscr_hashes
        .entry(work_id.to_string())
        .or_default()
        .insert_if_new(payload_hash)
    {
        return;
    }
    let Some(room) = guard.rooms.get_mut(&room_key) else {
        return;
    };
    if room.crdt.record_decoded_tscr_envelope(envelope, now_ms).is_err() {
        return;
    }
    if let Some(uid) = update_id {
        let seq = server_sequence.unwrap_or(room.crdt.state_version);
        guard
            .crdt_wire
            .receipts
            .entry(work_id.to_string())
            .or_default()
            .insert(
                uid.to_string(),
                CrdtReceipt {
                    payload_hash,
                    server_sequence: seq,
                    required_reader_capabilities: Vec::new(),
                },
            );
    }
}

fn remove_from_binary_room(
    binary_rooms: &mut HashMap<String, BTreeSet<String>>,
    work_id: &str,
    conn_id: &str,
) {
    if let Some(members) = binary_rooms.get_mut(work_id) {
        members.remove(conn_id);
        if members.is_empty() {
            binary_rooms.remove(work_id);
        }
    }
}

#[cfg(test)]
pub(crate) fn execute_sync_locked(
    guard: &mut HubInner,
    work_id: &str,
    state_vector: &[u8],
    reader_capabilities: &[String],
) -> Result<CrdtSyncPayload, CrdtStoreError> {
    execute_sync_with_admission_locked(guard, work_id, state_vector, reader_capabilities, false)
}

pub(crate) fn execute_sync_with_admission_locked(
    guard: &mut HubInner,
    work_id: &str,
    state_vector: &[u8],
    reader_capabilities: &[String],
    already_admitted: bool,
) -> Result<CrdtSyncPayload, CrdtStoreError> {
    let _op_guard = if already_admitted {
        None
    } else {
        Some(
            guard
                .crdt_wire
                .node_load
                .begin_operation(work_id, crate::crypto::unix_timestamp_ms())?,
        )
    };
    if let Some(store) = guard.crdt_wire.store.clone() {
        return store.sync_bytes(work_id, state_vector, reader_capabilities);
    }
    let room_key = room_key_for_work(work_id);
    let room = guard
        .rooms
        .get_mut(&room_key)
        .ok_or(CrdtStoreError::Internal)?;
    sync_from_in_memory_room(&mut room.crdt, state_vector)
}

fn sync_from_in_memory_room(
    crdt: &mut CrdtRoomState,
    state_vector: &[u8],
) -> Result<CrdtSyncPayload, CrdtStoreError> {
    let diff_env_bytes = crdt
        .record_decoded_tscr_envelope(
            TscrEnvelope {
                kind: TscrKind::StateVector,
                payload: state_vector.to_vec(),
            },
            0,
        )
        .map_err(|_| CrdtStoreError::InvalidPayload)?
        .ok_or(CrdtStoreError::Internal)?;
    let decoded = decode_tscr_envelope(&diff_env_bytes).map_err(|_| CrdtStoreError::Internal)?;
    if decoded.payload.is_empty() || decoded.payload.len() > MAX_CRDT_SYNC_DIFF_BYTES {
        return Err(CrdtStoreError::InvalidPayload);
    }
    Ok(CrdtSyncPayload {
        diff: decoded.payload,
        server_state_vector: crdt.state_vector.encode(),
        server_sequence: crdt.state_version,
        required_reader_capabilities: Vec::new(),
    })
}

pub(crate) fn execute_apply_update_with_admission_locked(
    guard: &mut HubInner,
    input: CrdtApplyUpdateInput,
    already_admitted: bool,
) -> Result<CrdtApplyUpdateOutput, CrdtStoreError> {
    let _op_guard = if already_admitted {
        None
    } else {
        Some(
            guard
                .crdt_wire
                .node_load
                .begin_operation(&input.work_id, input.now_ms)?,
        )
    };
    if let Some(store) = guard.crdt_wire.store.clone() {
        return store.apply_update(&input);
    }
    let payload_hash = sha256(&input.payload);
    if let Some(existing) = guard
        .crdt_wire
        .receipts
        .get(&input.work_id)
        .and_then(|ledger| ledger.get(&input.update_id))
    {
        if existing.payload_hash != payload_hash {
            return Err(CrdtStoreError::UpdateIdConflict);
        }
        let room_key = room_key_for_work(&input.work_id);
        let sv = guard
            .rooms
            .get(&room_key)
            .map(|r| r.crdt.state_vector.encode())
            .unwrap_or_else(|| YjsStateVector::default().encode());
        return Ok(CrdtApplyUpdateOutput {
            update_id: input.update_id,
            server_sequence: existing.server_sequence,
            server_state_vector: sv,
            applied_payload: input.payload,
            duplicate: true,
            required_reader_capabilities: existing.required_reader_capabilities.clone(),
        });
    }
    let room_key = room_key_for_work(&input.work_id);
    let room = guard
        .rooms
        .get_mut(&room_key)
        .ok_or(CrdtStoreError::Internal)?;
    room.crdt
        .record_decoded_tscr_envelope(
            TscrEnvelope {
                kind: TscrKind::Update,
                payload: input.payload.clone(),
            },
            input.now_ms,
        )
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    let seq = room.crdt.state_version;
    let sv = room.crdt.state_vector.encode();
    guard
        .crdt_wire
        .receipts
        .entry(input.work_id.clone())
        .or_default()
        .insert(
            input.update_id.clone(),
            CrdtReceipt {
                payload_hash,
                server_sequence: seq,
                required_reader_capabilities: Vec::new(),
            },
        );
    Ok(CrdtApplyUpdateOutput {
        update_id: input.update_id,
        server_sequence: seq,
        server_state_vector: sv,
        applied_payload: input.payload,
        duplicate: false,
        required_reader_capabilities: Vec::new(),
    })
}

pub(crate) fn map_store_error(err: CrdtStoreError) -> Value {
    match err {
        CrdtStoreError::InvalidPayload | CrdtStoreError::UpdateIdConflict => {
            ack_err("invalid_payload", "CRDT 데이터가 올바르지 않거나 허용 크기를 초과했어요.")
        }
        CrdtStoreError::Forbidden | CrdtStoreError::Conflict => ack_err(
            "forbidden",
            "현재 편집 배정이나 권한을 확인할 수 없어요. 초안을 보존하고 배정을 다시 확인하세요.",
        ),
        CrdtStoreError::PolicyChanged { policy_version } => {
            let mut body = serde_json::json!({
                "ok": false,
                "code": "forbidden",
                "policyCode": "studio_scoped_policy_changed",
                "message": "편집 배정이나 정책이 변경됐어요. 초안을 보존하고 현재 권한을 다시 확인하세요.",
            });
            if let Some(ver) = policy_version {
                body["policyVersion"] = serde_json::json!(ver);
            }
            body
        }
        CrdtStoreError::ReaderUpgradeRequired(required) => serde_json::json!({
            "ok": false,
            "code": "reader_upgrade_required",
            "message": "원고의 보존된 편집 정보를 읽을 수 있는 앱으로 업데이트해 주세요.",
            "requiredReaderCapabilities": required,
        }),
        CrdtStoreError::Backpressure => ack_err(
            "rate_limited",
            "공동 편집 요청이 밀려 있어요. 잠시 후 자동으로 다시 시도해요.",
        ),
        CrdtStoreError::StorageCorruption => ack_err(
            "storage_corruption",
            "서버 원고 저장소의 무결성을 확인하지 못해 공동 편집을 중지했어요.",
        ),
        CrdtStoreError::Internal => ack_err(
            "internal_error",
            "CRDT 데이터를 안전하게 저장하거나 불러오지 못했어요.",
        ),
    }
}

pub(crate) fn extract_crdt_bytes(payload: &Value, binaries: &[Vec<u8>]) -> Option<Vec<u8>> {
    if !binaries.is_empty() {
        for val in [payload.get("data"), payload.get("envelope"), Some(payload)]
            .into_iter()
            .flatten()
        {
            if let Some(bytes) = resolve_binary_placeholder(val, binaries) {
                return Some(bytes);
            }
        }
        return binaries.first().cloned();
    }
    if let Some(b64) = payload.get("payloadBase64").and_then(Value::as_str) {
        return base64_std_decode(b64.trim());
    }
    if let Some(arr) = payload.get("bytes").and_then(Value::as_array) {
        let mut out = Vec::with_capacity(arr.len());
        for v in arr {
            out.push(u8::try_from(v.as_u64()?).ok()?);
        }
        return Some(out);
    }
    None
}

pub(crate) enum CrdtPreAdmission {
    None,
    Admitted(PendingCrdtOpGuard),
    Backpressure,
}

/// 허브 전역 뮤텍스를 기다리기 전에 대기 작업 수·백프레셔를 선제 판정해 완료 시까지 guard를 유지한다.
pub(crate) fn pre_admit_crdt_operation(
    node_load: &CrdtNodeLoadTracker,
    pkt: &SioPacket,
    now_ms: u64,
) -> CrdtPreAdmission {
    if !matches!(pkt.kind, SioPacketKind::Event | SioPacketKind::BinaryEvent) {
        return CrdtPreAdmission::None;
    }
    let Some((event_name, args)) = pkt.event_name_and_args() else {
        return CrdtPreAdmission::None;
    };
    let Some(obj) = args.first().and_then(Value::as_object) else {
        return CrdtPreAdmission::None;
    };
    let work_id = match event_name {
        STUDIO_CRDT_BINARY_SYNC_EVENT | STUDIO_CRDT_BINARY_UPDATE_EVENT => {
            parse_common_binary_work_id(obj)
        }
        STUDIO_CRDT_SYNC_EVENT | STUDIO_CRDT_UPDATE_EVENT => parse_common_legacy_work_id(obj),
        _ => None,
    };
    let Some(work_id) = work_id else {
        return CrdtPreAdmission::None;
    };
    match node_load.begin_operation(&work_id, now_ms) {
        Ok(guard) => CrdtPreAdmission::Admitted(guard),
        Err(CrdtStoreError::Backpressure) => CrdtPreAdmission::Backpressure,
        Err(_) => CrdtPreAdmission::None,
    }
}

#[cfg(test)]
mod admission_tests {
    use super::*;
    use crate::realtime::sio::crdt_node_load::{CrdtNodeLoadConfig, DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK};
    use crate::realtime::sio::crdt_protocol::STUDIO_CRDT_PROTOCOL_VERSION;
    use crate::realtime::sio::server::RoomState;
    use serde_json::json;
    use std::{sync::mpsc, thread, time::Duration};

    fn legacy_update_pkt(work_id: &str) -> SioPacket {
        SioPacket::event(
            "/studio-live",
            None,
            STUDIO_CRDT_UPDATE_EVENT,
            vec![json!({
                "protocolVersion": STUDIO_CRDT_PROTOCOL_VERSION,
                "workId": work_id,
            })],
        )
    }

    #[test]
    fn snapshot_does_not_block_when_hub_mutex_is_held() {
        let hub = Arc::new(RealtimeHub::new());
        let held = hub.inner.lock().unwrap();
        let hub_bg = Arc::clone(&hub);
        let (tx, rx) = mpsc::channel();
        let handle = thread::spawn(move || {
            let snap = hub_bg.crdt_node_load_snapshot(1_000);
            let _ = tx.send(snap.pending_operations);
        });
        assert_eq!(rx.recv_timeout(Duration::from_millis(500)), Ok(0));
        drop(held);
        handle.join().unwrap();
    }

    #[test]
    fn queued_packets_count_before_hub_lock_and_do_not_double_count() {
        let hub = Arc::new(RealtimeHub::new());
        let held = hub.inner.lock().unwrap();
        let mut workers = Vec::new();
        for _ in 0..DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK {
            let hub_bg = Arc::clone(&hub);
            workers.push(thread::spawn(move || {
                hub_bg.handle_sio_packet("missing-sid", legacy_update_pkt("w-wait"), &[]);
            }));
        }
        let mut observed = 0;
        for _ in 0..400 {
            observed = hub.crdt_node_load_snapshot(1_000).pending_operations;
            if observed == DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK {
                break;
            }
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(observed, DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK);
        assert!(matches!(
            pre_admit_crdt_operation(&hub.node_load, &legacy_update_pkt("w-wait"), 1_000),
            CrdtPreAdmission::Backpressure
        ));
        assert_eq!(
            hub.crdt_node_load_snapshot(1_000).pending_operations,
            DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK
        );
        drop(held);
        for w in workers {
            w.join().unwrap();
        }
        assert_eq!(hub.crdt_node_load_snapshot(1_000).pending_operations, 0);

        // pre_admit이 이미 1슬롯을 잡았으면 실행 단계에서 중복 증가하지 않는다.
        let single = Arc::new(CrdtNodeLoadTracker::with_config("single".into(), CrdtNodeLoadConfig {
            max_pending_per_work: 1, max_pending_total: 1, ..CrdtNodeLoadConfig::default()
        }));
        let mut guard = HubInner::default();
        guard.crdt_wire = CrdtWireState::with_node_load(Arc::clone(&single));
        let mut r = RoomState::new_for_test(1);
        r.crdt.record_decoded_tscr_envelope(TscrEnvelope { kind: TscrKind::Update, payload: vec![0, 0] }, 1).ok();
        guard.rooms.insert(room_key_for_work("w-one"), r);
        let admitted = pre_admit_crdt_operation(&single, &legacy_update_pkt("w-one"), 1_000);
        assert!(matches!(admitted, CrdtPreAdmission::Admitted(_)));
        assert_eq!(single.snapshot(1_000).pending_operations, 1);
        let sync = execute_sync_with_admission_locked(&mut guard, "w-one", &YjsStateVector::default().encode(), &[], true);
        assert!(!matches!(sync, Err(CrdtStoreError::Backpressure)));
        drop(admitted);
        assert_eq!(single.snapshot(1_000).pending_operations, 0);
    }
}
