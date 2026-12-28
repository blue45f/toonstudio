#![forbid(unsafe_code)]
//! 실시간 편집 잠금 v2 임대 프로토콜(`studio:lock:request`, `studio:lock:release`, `studio:lock:update`).
//!
//! ## 영속성 경계 메모
//! PG17 정본 마이그레이션 `0006`+`0017`(`creator_work_live_lock`, `creator_work_live_lock_clock`)
//! SQL 계층과 계층 충돌 규칙은 `crate::pg_rw::studio_live::locks_and_ops`에 이미 구현되어 있다.
//! 현재 단일 인스턴스 `RealtimeHub` 기본 생성자에는 외부 DB 저장소가 아직 주입되지 않았으므로,
//! [`InMemoryLiveLockStore`]로 동일한 CAS 갱신·임대 회전·단조 revision·만료 정리·이탈 해제를
//! 수행하며 [`RealtimeHub::set_lock_store`] 경계로 PG17 저장소를 연결할 수 있다.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::studio_live::locks_and_ops::{
    create_acquisition_id, is_generic_resource, live_lock_resources_conflict,
    request_id_from_acquisition_id, AcquireLiveLockInput, AcquireLiveLockResult, LiveLockRecord,
    LiveLockSnapshot, ReleaseLiveLockInput, STUDIO_LIVE_LOCK_LIMIT_PER_WORK,
};
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::room_types::{
    is_valid_rfc_uuid, parse_bounded_identifier, require_strict_object, MAX_WORK_ID_LEN,
};
use crate::realtime::sio::screen_voice::{consume_user_rate_limit, room_members};
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};

pub const STUDIO_LIVE_LOCK_PROTOCOL_VERSION: u64 = 2;
pub const STUDIO_LIVE_LOCK_REVISION_VERSION: u64 = 1;
pub const STUDIO_LIVE_LOCK_REQUEST_EVENT: &str = "studio:lock:request";
pub const STUDIO_LIVE_LOCK_RELEASE_EVENT: &str = "studio:lock:release";
pub const STUDIO_LIVE_LOCK_UPDATE_EVENT: &str = "studio:lock:update";

const MAX_RESOURCE_ID_LEN: usize = 200;
const MAX_LEASE_ID_LEN: usize = 80;
const MIN_LEASE_MS: u64 = 5_000;
const MAX_LEASE_MS: u64 = 30_000;
const DEFAULT_LEASE_MS: u64 = 15_000;
const LOCK_REQUEST_RATE_LIMIT: usize = 60;
const MINUTE_WINDOW_MS: u64 = 60_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LockStoreError {
    InvalidResource,
    Internal,
}

/// PG17 `0006`+`0017`(`creator_work_live_lock*`) 저장소 연동을 위한 서버 주입 경계.
pub trait LiveLockStore: Send + Sync {
    fn is_durable(&self) -> bool;

    fn acquire(
        &self,
        input: &AcquireLiveLockInput,
        now_ms: u64,
    ) -> Result<AcquireLiveLockResult, LockStoreError>;

    fn release(
        &self,
        input: &ReleaseLiveLockInput,
        now_ms: u64,
    ) -> Result<Option<LiveLockRecord>, LockStoreError>;

    fn release_connection(
        &self,
        work_id: &str,
        owner_connection_id: &str,
        now_ms: u64,
    ) -> Result<Vec<LiveLockRecord>, LockStoreError>;

    fn snapshot(&self, work_id: &str, now_ms: u64) -> Result<LiveLockSnapshot, LockStoreError>;
}

struct StoredLock {
    record: LiveLockRecord,
    expires_at_ms: u64,
}

#[derive(Default)]
struct InMemoryLockInner {
    clocks: HashMap<String, i64>,
    locks: HashMap<String, HashMap<String, StoredLock>>,
}

impl InMemoryLockInner {
    fn next_revision(&mut self, work_id: &str) -> i64 {
        let entry = self.clocks.entry(work_id.to_string()).or_insert(0);
        *entry = entry.saturating_add(1);
        *entry
    }

    fn purge_expired_for_work(&mut self, work_id: &str, now_ms: u64) -> bool {
        let Some(work_locks) = self.locks.get_mut(work_id) else {
            return false;
        };
        let before = work_locks.len();
        work_locks.retain(|_, stored| stored.expires_at_ms > now_ms);
        let removed = work_locks.len() < before;
        if work_locks.is_empty() {
            self.locks.remove(work_id);
        }
        if removed {
            self.next_revision(work_id);
        }
        removed
    }
}

/// 단일 인스턴스용 인메모리 잠금 임대 저장소(`pg_rw::studio_live::locks_and_ops`와 동일 규칙).
#[derive(Default)]
pub struct InMemoryLiveLockStore {
    inner: Mutex<InMemoryLockInner>,
}

impl LiveLockStore for InMemoryLiveLockStore {
    fn is_durable(&self) -> bool {
        false
    }

    fn acquire(
        &self,
        input: &AcquireLiveLockInput,
        now_ms: u64,
    ) -> Result<AcquireLiveLockResult, LockStoreError> {
        if !is_generic_resource(&input.resource_id) {
            return Err(LockStoreError::InvalidResource);
        }
        let mut guard = self.inner.lock().map_err(|_| LockStoreError::Internal)?;
        guard.purge_expired_for_work(&input.work_id, now_ms);

        let (existing, conflicting, active_count) = match guard.locks.get(&input.work_id) {
            Some(work_locks) => {
                let existing = work_locks.get(&input.resource_id).map(|s| s.record.clone());
                let conflicting = work_locks
                    .values()
                    .find(|s| {
                        s.record.owner_connection_id != input.owner_connection_id
                            && live_lock_resources_conflict(
                                &s.record.resource_id,
                                &input.resource_id,
                            )
                    })
                    .map(|s| s.record.clone());
                (existing, conflicting, work_locks.len())
            }
            None => (None, None, 0),
        };

        if let Some(renew_lease_id) = input.renew_lease_id.as_deref() {
            let owned_match = existing.as_ref().is_some_and(|row| {
                row.owner_connection_id == input.owner_connection_id
                    && row.lease_id == renew_lease_id
            });
            if !owned_match {
                return Ok(AcquireLiveLockResult::Stale {
                    lock: existing.or(conflicting),
                });
            }
        }
        if let Some(conflict) = conflicting {
            return Ok(AcquireLiveLockResult::Conflict { lock: conflict });
        }
        if input.rotate_lease && input.renew_lease_id.is_none() {
            if let Some(row) = existing {
                return Ok(AcquireLiveLockResult::Stale { lock: Some(row) });
            }
        }
        if existing.is_none() && active_count >= STUDIO_LIVE_LOCK_LIMIT_PER_WORK {
            return Ok(AcquireLiveLockResult::Limit);
        }

        let created = existing.is_none();
        let lease_id = match existing.as_ref() {
            Some(row) if !input.rotate_lease => row.lease_id.clone(),
            _ => input.requested_lease_id.clone(),
        };
        let revision = guard.next_revision(&input.work_id);
        let lease_ms_u64 = u64::try_from(input.lease_ms.max(0)).unwrap_or(DEFAULT_LEASE_MS);
        let expires_at_ms = now_ms.saturating_add(lease_ms_u64);
        let record = LiveLockRecord {
            work_id: input.work_id.clone(),
            resource_id: input.resource_id.clone(),
            lease_id,
            acquisition_id: input.acquisition_id.clone(),
            owner_connection_id: input.owner_connection_id.clone(),
            owner_name: input.owner_name.clone(),
            revision,
            expires_at: format_iso8601_utc(expires_at_ms),
        };
        guard
            .locks
            .entry(input.work_id.clone())
            .or_default()
            .insert(
                input.resource_id.clone(),
                StoredLock {
                    record: record.clone(),
                    expires_at_ms,
                },
            );
        Ok(AcquireLiveLockResult::Acquired {
            lock: record,
            created,
        })
    }

    fn release(
        &self,
        input: &ReleaseLiveLockInput,
        now_ms: u64,
    ) -> Result<Option<LiveLockRecord>, LockStoreError> {
        if !is_generic_resource(&input.resource_id) {
            return Err(LockStoreError::InvalidResource);
        }
        let mut guard = self.inner.lock().map_err(|_| LockStoreError::Internal)?;
        guard.purge_expired_for_work(&input.work_id, now_ms);
        let matches = guard
            .locks
            .get(&input.work_id)
            .and_then(|work| work.get(&input.resource_id))
            .is_some_and(|s| {
                s.record.owner_connection_id == input.owner_connection_id
                    && s.record.lease_id == input.lease_id
            });
        if !matches {
            return Ok(None);
        }
        let removed = guard
            .locks
            .get_mut(&input.work_id)
            .and_then(|work| work.remove(&input.resource_id));
        if guard
            .locks
            .get(&input.work_id)
            .is_some_and(HashMap::is_empty)
        {
            guard.locks.remove(&input.work_id);
        }
        let Some(stored) = removed else {
            return Ok(None);
        };
        let revision = guard.next_revision(&input.work_id);
        Ok(Some(LiveLockRecord {
            revision,
            ..stored.record
        }))
    }

    fn release_connection(
        &self,
        work_id: &str,
        owner_connection_id: &str,
        now_ms: u64,
    ) -> Result<Vec<LiveLockRecord>, LockStoreError> {
        let mut guard = self.inner.lock().map_err(|_| LockStoreError::Internal)?;
        guard.purge_expired_for_work(work_id, now_ms);
        let keys: Vec<String> = guard
            .locks
            .get(work_id)
            .map(|work| {
                work.iter()
                    .filter(|(_, s)| s.record.owner_connection_id == owner_connection_id)
                    .map(|(k, _)| k.clone())
                    .collect()
            })
            .unwrap_or_default();
        if keys.is_empty() {
            return Ok(Vec::new());
        }
        let mut removed = Vec::with_capacity(keys.len());
        if let Some(work) = guard.locks.get_mut(work_id) {
            for key in keys {
                if let Some(stored) = work.remove(&key) {
                    if is_generic_resource(&stored.record.resource_id) {
                        removed.push(stored.record);
                    }
                }
            }
        }
        if guard.locks.get(work_id).is_some_and(HashMap::is_empty) {
            guard.locks.remove(work_id);
        }
        if removed.is_empty() {
            return Ok(Vec::new());
        }
        let revision = guard.next_revision(work_id);
        for rec in &mut removed {
            rec.revision = revision;
        }
        Ok(removed)
    }

    fn snapshot(&self, work_id: &str, now_ms: u64) -> Result<LiveLockSnapshot, LockStoreError> {
        let mut guard = self.inner.lock().map_err(|_| LockStoreError::Internal)?;
        guard.purge_expired_for_work(work_id, now_ms);
        let revision = guard.clocks.get(work_id).copied().unwrap_or(0);
        let mut locks: Vec<LiveLockRecord> = guard
            .locks
            .get(work_id)
            .map(|work| {
                work.values()
                    .filter(|s| is_generic_resource(&s.record.resource_id))
                    .map(|s| s.record.clone())
                    .collect()
            })
            .unwrap_or_default();
        locks.sort_by(|a, b| a.resource_id.cmp(&b.resource_id));
        Ok(LiveLockSnapshot { revision, locks })
    }
}

pub(crate) struct LockLeaseState {
    store: Arc<dyn LiveLockStore>,
}

impl Default for LockLeaseState {
    fn default() -> Self {
        Self {
            store: Arc::new(InMemoryLiveLockStore::default()),
        }
    }
}

pub fn is_lock_lease_event(event_name: &str) -> bool {
    matches!(
        event_name,
        STUDIO_LIVE_LOCK_REQUEST_EVENT | STUDIO_LIVE_LOCK_RELEASE_EVENT
    )
}

impl RealtimeHub {
    /// PG17 `0006`+`0017` 잠금 저장소를 주입한다. 기본값은 인메모리 임대 저장소다.
    pub fn set_lock_store(&self, store: Arc<dyn LiveLockStore>) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.lock_leases.store = store;
        }
    }

    /// 영속 잠금 저장소가 실제로 연결되어 있는지 honest하게 보고한다.
    pub fn has_durable_lock_store(&self) -> bool {
        self.inner
            .lock()
            .ok()
            .is_some_and(|g| g.lock_leases.store.is_durable())
    }
}

pub(crate) fn lock_snapshot_json_locked(
    guard: &HubInner,
    work_id: &str,
    now_ms: u64,
) -> (Value, String) {
    match guard.lock_leases.store.snapshot(work_id, now_ms) {
        Ok(snapshot) => {
            let locks = snapshot.locks.iter().map(public_lock_json).collect();
            (Value::Array(locks), snapshot.revision.to_string())
        }
        Err(_) => (Value::Array(Vec::new()), "0".to_string()),
    }
}

pub(crate) fn dispatch_lock_lease_event_at_ms(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    match event_name {
        STUDIO_LIVE_LOCK_REQUEST_EVENT => {
            handle_lock_request_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        STUDIO_LIVE_LOCK_RELEASE_EVENT => {
            handle_lock_release_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        _ => lock_release_failure(
            &random_uuid_v4(),
            "invalid_payload",
            "편집 잠금 요청이 올바르지 않아요.",
        ),
    }
}

pub(crate) fn release_connection_locks_locked(
    guard: &HubInner,
    conn_id: &str,
    nsp: &str,
    work_id: &str,
    members: &[String],
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let Ok(released) = guard
        .lock_leases
        .store
        .release_connection(work_id, conn_id, now_ms)
    else {
        return;
    };
    for lock in released {
        let update = json!({
            "action": "released",
            "requestId": request_id_from_acquisition_id(&lock.acquisition_id),
            "resourceId": lock.resource_id,
            "leaseId": lock.lease_id,
            "revision": lock.revision.to_string(),
        });
        let ev = SioPacket::event(nsp, None, STUDIO_LIVE_LOCK_UPDATE_EVENT, vec![update]);
        RealtimeHub::queue_room_broadcast(guard, &room_key_for_work(work_id), members, None, ev, outgoing);
    }
}

fn handle_lock_request_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let request_id = extract_optional_request_id(payload);
    let Some(obj) = require_strict_object(
        payload,
        &[
            "workId",
            "resourceId",
            "protocolVersion",
            "requestId",
            "renewLeaseId",
            "leaseMs",
        ],
    ) else {
        return lock_request_failure(
            &request_id,
            "denied",
            "invalid_payload",
            "편집 잠금 정보가 올바르지 않아요.",
            None,
        );
    };
    let Some(parsed) = parse_lock_request(obj) else {
        return lock_request_failure(
            &request_id,
            "denied",
            "invalid_payload",
            "편집 잠금 정보가 올바르지 않아요.",
            None,
        );
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "lock",
        LOCK_REQUEST_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return lock_request_failure(
            &request_id,
            "denied",
            "rate_limited",
            "편집 잠금 요청이 너무 많아요.",
            None,
        );
    }
    let room_key = room_key_for_work(&parsed.work_id);
    let Some((nsp, owner_name)) = guard.connections.get(conn_id).and_then(|c| {
        if c.rooms.contains(&room_key) && c.meta.capabilities.edit {
            Some((c.nsp.clone(), c.display_name.clone()))
        } else {
            None
        }
    }) else {
        return lock_request_failure(
            &request_id,
            "denied",
            "forbidden",
            "이 원고를 편집할 권한이 없어요.",
            None,
        );
    };
    let input = AcquireLiveLockInput {
        work_id: parsed.work_id.clone(),
        resource_id: parsed.resource_id,
        requested_lease_id: random_uuid_v4(),
        rotate_lease: parsed.rotate_lease,
        renew_lease_id: parsed.renew_lease_id,
        acquisition_id: create_acquisition_id(&request_id, &random_uuid_v4()),
        owner_connection_id: conn_id.to_string(),
        owner_name,
        lease_ms: parsed.lease_ms as i64,
    };
    let acquired = match guard.lock_leases.store.acquire(&input, now_ms) {
        Ok(res) => res,
        Err(_) => {
            return lock_request_failure(
                &request_id,
                "denied",
                "internal_error",
                "편집 잠금을 확인하지 못했어요.",
                None,
            );
        }
    };
    match acquired {
        AcquireLiveLockResult::Conflict { lock } => lock_request_failure(
            &request_id,
            "denied",
            "lock_conflict",
            &format!("{}님이 이 항목을 편집하고 있어요.", lock.owner_name),
            Some(public_lock_json(&lock)),
        ),
        AcquireLiveLockResult::Stale { lock } => lock_request_failure(
            &request_id,
            "denied",
            "lock_stale",
            "편집 잠금 임대가 이미 변경되었거나 해제됐어요.",
            lock.as_ref().map(public_lock_json),
        ),
        AcquireLiveLockResult::Limit => lock_request_failure(
            &request_id,
            "denied",
            "lock_limit",
            "동시에 잠글 수 있는 편집 항목 수를 초과했어요.",
            None,
        ),
        AcquireLiveLockResult::Acquired { lock, .. } => {
            let public = public_lock_json(&lock);
            let update = json!({
                "action": "acquired",
                "requestId": request_id,
                "lock": public,
                "revision": lock.revision.to_string(),
            });
            let members = room_members(guard, &room_key);
            let ev = SioPacket::event(&nsp, None, STUDIO_LIVE_LOCK_UPDATE_EVENT, vec![update]);
            RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, ev, outgoing);
            json!({
                "ok": true,
                "data": {
                    "decision": "acquired",
                    "requestId": request_id,
                    "lock": public,
                }
            })
        }
    }
}

fn handle_lock_release_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let request_id = extract_optional_request_id(payload);
    let Some(obj) = require_strict_object(payload, &["workId", "resourceId", "leaseId", "requestId"])
    else {
        return lock_release_failure(
            &request_id,
            "invalid_payload",
            "편집 잠금 해제 정보가 올바르지 않아요.",
        );
    };
    let (Some(work_id), Some(resource_id), Some(lease_id)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("resourceId"), MAX_RESOURCE_ID_LEN)
            .filter(|id| is_generic_resource(id)),
        parse_bounded_identifier(obj.get("leaseId"), MAX_LEASE_ID_LEN),
    ) else {
        return lock_release_failure(
            &request_id,
            "invalid_payload",
            "편집 잠금 해제 정보가 올바르지 않아요.",
        );
    };
    if obj
        .get("requestId")
        .is_some_and(|v| v.as_str().is_none_or(|s| !is_valid_rfc_uuid(s)))
    {
        return lock_release_failure(
            &request_id,
            "invalid_payload",
            "편집 잠금 해제 정보가 올바르지 않아요.",
        );
    }
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "lock-release",
        STUDIO_LIVE_LOCK_LIMIT_PER_WORK,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return lock_release_failure(
            &request_id,
            "rate_limited",
            "편집 잠금 해제 요청이 너무 많아요.",
        );
    }
    let room_key = room_key_for_work(&work_id);
    let Some(nsp) = guard.connections.get(conn_id).and_then(|c| {
        if c.rooms.contains(&room_key) && c.meta.capabilities.edit {
            Some(c.nsp.clone())
        } else {
            None
        }
    }) else {
        return lock_release_failure(&request_id, "forbidden", "이 원고를 편집할 권한이 없어요.");
    };
    let input = ReleaseLiveLockInput {
        work_id: work_id.clone(),
        resource_id: resource_id.clone(),
        lease_id: lease_id.clone(),
        owner_connection_id: conn_id.to_string(),
    };
    let released = match guard.lock_leases.store.release(&input, now_ms) {
        Ok(res) => res,
        Err(_) => {
            return lock_release_failure(
                &request_id,
                "internal_error",
                "편집 잠금을 해제하지 못했어요.",
            );
        }
    };
    let mut data = serde_json::Map::new();
    data.insert("requestId".into(), json!(request_id));
    data.insert("resourceId".into(), json!(resource_id));
    data.insert("leaseId".into(), json!(lease_id));
    data.insert("released".into(), json!(released.is_some()));
    if let Some(record) = released {
        let rev = record.revision.to_string();
        let update = json!({
            "action": "released",
            "requestId": request_id_from_acquisition_id(&record.acquisition_id),
            "releaseRequestId": request_id,
            "resourceId": record.resource_id,
            "leaseId": record.lease_id,
            "revision": rev,
        });
        let members = room_members(guard, &room_key);
        let ev = SioPacket::event(&nsp, None, STUDIO_LIVE_LOCK_UPDATE_EVENT, vec![update]);
        RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, ev, outgoing);
        data.insert("revision".into(), json!(rev));
    }
    json!({ "ok": true, "data": Value::Object(data) })
}

struct ParsedLockRequest {
    work_id: String,
    resource_id: String,
    rotate_lease: bool,
    renew_lease_id: Option<String>,
    lease_ms: u64,
}

fn parse_lock_request(obj: &serde_json::Map<String, Value>) -> Option<ParsedLockRequest> {
    let work_id = parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN)?;
    let resource_id = parse_bounded_identifier(obj.get("resourceId"), MAX_RESOURCE_ID_LEN)
        .filter(|id| is_generic_resource(id))?;
    let rotate_lease = match obj.get("protocolVersion") {
        None => false,
        Some(v) if v.as_u64() == Some(STUDIO_LIVE_LOCK_PROTOCOL_VERSION) => true,
        Some(_) => return None,
    };
    let has_request_id = match obj.get("requestId") {
        None => false,
        Some(v) => v.as_str().is_some_and(is_valid_rfc_uuid),
    };
    if obj.contains_key("requestId") && !has_request_id {
        return None;
    }
    let renew_lease_id = match obj.get("renewLeaseId") {
        None => None,
        Some(v) => Some(parse_bounded_identifier(Some(v), MAX_LEASE_ID_LEN)?),
    };
    if renew_lease_id.is_some() && !rotate_lease {
        return None;
    }
    if rotate_lease && !has_request_id {
        return None;
    }
    let lease_ms = match obj.get("leaseMs") {
        None => DEFAULT_LEASE_MS,
        Some(v) => {
            let ms = v.as_u64()?;
            if !(MIN_LEASE_MS..=MAX_LEASE_MS).contains(&ms) {
                return None;
            }
            ms
        }
    };
    Some(ParsedLockRequest {
        work_id,
        resource_id,
        rotate_lease,
        renew_lease_id,
        lease_ms,
    })
}

fn extract_optional_request_id(payload: &Value) -> String {
    payload
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_rfc_uuid(s))
        .map(str::to_string)
        .unwrap_or_else(random_uuid_v4)
}

fn public_lock_json(lock: &LiveLockRecord) -> Value {
    json!({
        "resourceId": lock.resource_id,
        "leaseId": lock.lease_id,
        "ownerConnectionId": lock.owner_connection_id,
        "ownerName": lock.owner_name,
        "expiresAt": lock.expires_at,
        "revision": lock.revision.to_string(),
    })
}

fn lock_request_failure(
    request_id: &str,
    decision: &'static str,
    code: &'static str,
    message: &str,
    lock: Option<Value>,
) -> Value {
    let mut obj = serde_json::Map::new();
    obj.insert("ok".into(), json!(false));
    obj.insert("code".into(), json!(code));
    obj.insert("message".into(), json!(message));
    obj.insert("decision".into(), json!(decision));
    obj.insert("requestId".into(), json!(request_id));
    if let Some(lock_val) = lock {
        obj.insert("lock".into(), lock_val);
    }
    Value::Object(obj)
}

fn lock_release_failure(request_id: &str, code: &'static str, message: &str) -> Value {
    json!({
        "ok": false,
        "code": code,
        "message": message,
        "requestId": request_id,
    })
}
