#![forbid(unsafe_code)]
//! `creator_work_crdt_node_load` (`0012`) 클러스터 부하 하트비트 및 백프레셔 보조 모듈.
//!
//! - NestJS `StudioCrdtService`와 동일한 대기 작업 임계치(작품당 128, 노드당 512, 클러스터 2,048)와
//!   하트비트 주기(350ms)·신선도 창(1,500ms)·오래된 행 정리 주기(30,000ms)를 따른다.
//! - 대기 작업이 0이면 주기적 DB 트래픽을 발생시키지 않으며(유휴 상태 침묵), 0→1 전환 시 즉시 깨어나고
//!   1→0 전환 또는 종료 시 마지막 보고값이 양수였으면 0으로 1회 정리 보고한다.
//! - DB 오류·닫힌 풀에서도 절대 패닉하지 않고 지수 백오프로 완화하며, 신선한 클러스터 값이 없으면
//!   로컬 임계치로만 안전하게 폴백한다.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::studio_live::crdt_store::{
    read_cluster_load, report_node_load, STUDIO_CRDT_NODE_LOAD_STALE_CLEANUP_MS,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::server::RealtimeHub;

pub const DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK: usize = 128;
pub const DEFAULT_MAX_PENDING_OPERATIONS_TOTAL: usize = 512;
pub const DEFAULT_CLUSTER_LOAD_HEARTBEAT_MS: u64 = 350;
pub const DEFAULT_CLUSTER_LOAD_STALE_AFTER_MS: u64 = 1_500;
pub const DEFAULT_MAX_CLUSTER_PENDING_OPERATIONS_TOTAL: i64 = 2_048;
pub const DEFAULT_CLUSTER_LOAD_BACKOFF_MAX_MS: u64 = 5_000;

#[derive(Debug, Clone, Copy)]
pub struct CrdtNodeLoadConfig {
    pub max_pending_per_work: usize,
    pub max_pending_total: usize,
    pub max_cluster_pending_total: i64,
    pub heartbeat_ms: u64,
    pub stale_after_ms: u64,
    pub backoff_max_ms: u64,
}

impl Default for CrdtNodeLoadConfig {
    fn default() -> Self {
        Self {
            max_pending_per_work: DEFAULT_MAX_PENDING_OPERATIONS_PER_WORK,
            max_pending_total: DEFAULT_MAX_PENDING_OPERATIONS_TOTAL,
            max_cluster_pending_total: DEFAULT_MAX_CLUSTER_PENDING_OPERATIONS_TOTAL,
            heartbeat_ms: DEFAULT_CLUSTER_LOAD_HEARTBEAT_MS,
            stale_after_ms: DEFAULT_CLUSTER_LOAD_STALE_AFTER_MS,
            backoff_max_ms: DEFAULT_CLUSTER_LOAD_BACKOFF_MAX_MS,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtNodeLoadSnapshot {
    pub node_id: String,
    pub heartbeat_active: bool,
    pub active_rooms: usize,
    pub active_binary_rooms: usize,
    pub active_connections: usize,
    pub pending_operations: usize,
    pub cached_cluster_pending_operations: i64,
    pub cluster_load_fresh: bool,
    pub last_reported_pending_operations: Option<i32>,
    pub last_success_at_ms: Option<u64>,
    pub consecutive_failures: u32,
    pub backoff_until_ms: Option<u64>,
    pub degraded: bool,
}

impl CrdtNodeLoadSnapshot {
    pub fn to_json(&self) -> Value {
        json!({
            "nodeId": self.node_id,
            "heartbeatActive": self.heartbeat_active,
            "activeRooms": self.active_rooms,
            "activeBinaryRooms": self.active_binary_rooms,
            "activeConnections": self.active_connections,
            "pendingOperations": self.pending_operations,
            "cachedClusterPendingOperations": self.cached_cluster_pending_operations,
            "clusterLoadFresh": self.cluster_load_fresh,
            "lastReportedPendingOperations": self.last_reported_pending_operations,
            "lastSuccessAtMs": self.last_success_at_ms,
            "consecutiveFailures": self.consecutive_failures,
            "backoffUntilMs": self.backoff_until_ms,
            "degraded": self.degraded,
        })
    }
}

pub trait CrdtClusterLoadBackend: Send + Sync {
    fn report_node_load(
        &self,
        node_id: &str,
        pending_operations: i32,
        now_ms: u64,
        cleanup_stale: bool,
    ) -> Result<(), PgRwError>;

    fn read_cluster_load(&self, now_ms: u64, stale_after_ms: u64) -> Result<i64, PgRwError>;
}

pub struct Pg17CrdtClusterLoadBackend {
    pool: Arc<PgRwPool>,
}

impl Pg17CrdtClusterLoadBackend {
    pub fn new(pool: Arc<PgRwPool>) -> Self {
        Self { pool }
    }
}

impl CrdtClusterLoadBackend for Pg17CrdtClusterLoadBackend {
    fn report_node_load(
        &self,
        node_id: &str,
        pending_operations: i32,
        now_ms: u64,
        cleanup_stale: bool,
    ) -> Result<(), PgRwError> {
        report_node_load(&self.pool, node_id, pending_operations, now_ms, cleanup_stale)
    }

    fn read_cluster_load(&self, now_ms: u64, stale_after_ms: u64) -> Result<i64, PgRwError> {
        read_cluster_load(&self.pool, now_ms, stale_after_ms)
    }
}

#[derive(Default)]
struct LoadState {
    pending_by_work: HashMap<String, usize>,
    backend: Option<Arc<dyn CrdtClusterLoadBackend>>,
    shutdown: bool,
    last_reported_pending: Option<i32>,
    cached_cluster_pending: i64,
    last_success_at_ms: Option<u64>,
    last_cleanup_at_ms: Option<u64>,
    consecutive_failures: u32,
    backoff_until_ms: Option<u64>,
}

struct TrackerInner {
    node_id: String,
    config: CrdtNodeLoadConfig,
    active_rooms: AtomicUsize,
    active_binary_rooms: AtomicUsize,
    active_connections: AtomicUsize,
    pending_operations: AtomicUsize,
    state: Mutex<LoadState>,
    cond: Condvar,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl TrackerInner {
    fn compute_backoff_ms(&self, consecutive_failures: u32) -> u64 {
        let shift = consecutive_failures.saturating_sub(1).min(8);
        let factor = 1u64.checked_shl(shift).unwrap_or(u64::MAX);
        self.config
            .heartbeat_ms
            .saturating_mul(factor)
            .min(self.config.backoff_max_ms.max(self.config.heartbeat_ms))
    }

    fn is_cluster_load_fresh(st: &LoadState, now_ms: u64, stale_after_ms: u64) -> bool {
        st.last_success_at_ms
            .is_some_and(|at| now_ms.saturating_sub(at) <= stale_after_ms)
    }

    fn run_once(&self, now_ms: u64) -> Option<Duration> {
        let (backend, pending_ops, cleanup_stale, need_read) = {
            let st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let backend = st.backend.clone()?;
            let pending = self.pending_operations.load(Ordering::Acquire);
            let need_zero = pending == 0 && st.last_reported_pending.is_some_and(|v| v > 0);
            if pending == 0 && !need_zero {
                return None;
            }
            if let Some(until) = st.backoff_until_ms {
                if now_ms < until {
                    return Some(Duration::from_millis(
                        (until - now_ms).min(self.config.backoff_max_ms),
                    ));
                }
            }
            let pending_i32 = i32::try_from(pending).unwrap_or(i32::MAX);
            let cleanup = st.last_cleanup_at_ms.is_none_or(|prev| {
                now_ms.saturating_sub(prev) >= STUDIO_CRDT_NODE_LOAD_STALE_CLEANUP_MS
            });
            (backend, pending_i32, cleanup, pending > 0)
        };

        // DB I/O는 어떤 락도 잡지 않은 상태에서 수행한다.
        let report_res =
            backend.report_node_load(&self.node_id, pending_ops, now_ms, cleanup_stale);
        let outcome = match report_res {
            Ok(()) => {
                let cluster_res = if need_read {
                    Some(backend.read_cluster_load(now_ms, self.config.stale_after_ms))
                } else {
                    None
                };
                Ok(cluster_res)
            }
            Err(_) => Err(()),
        };

        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        match outcome {
            Ok(cluster_res) => {
                let prev_reported = st.last_reported_pending;
                st.last_reported_pending = Some(pending_ops);
                if cleanup_stale {
                    st.last_cleanup_at_ms = Some(now_ms);
                }
                match cluster_res {
                    Some(Ok(total)) => {
                        st.consecutive_failures = 0;
                        st.backoff_until_ms = None;
                        st.cached_cluster_pending = total.max(0);
                        st.last_success_at_ms = Some(now_ms);
                        Some(Duration::from_millis(self.config.heartbeat_ms))
                    }
                    Some(Err(_)) => {
                        st.consecutive_failures = st.consecutive_failures.saturating_add(1);
                        let delay = self.compute_backoff_ms(st.consecutive_failures);
                        st.backoff_until_ms = Some(now_ms.saturating_add(delay));
                        Some(Duration::from_millis(delay))
                    }
                    None => {
                        st.consecutive_failures = 0;
                        st.backoff_until_ms = None;
                        if let Some(prev) = prev_reported.filter(|&v| v > 0) {
                            st.cached_cluster_pending = st
                                .cached_cluster_pending
                                .saturating_sub(i64::from(prev))
                                .max(0);
                        }
                        None
                    }
                }
            }
            Err(()) => {
                st.consecutive_failures = st.consecutive_failures.saturating_add(1);
                let delay = self.compute_backoff_ms(st.consecutive_failures);
                st.backoff_until_ms = Some(now_ms.saturating_add(delay));
                Some(Duration::from_millis(delay))
            }
        }
    }

    fn flush_zero_on_shutdown(&self, now_ms: u64) {
        let backend = {
            let st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if !st.last_reported_pending.is_some_and(|v| v > 0) {
                return;
            }
            st.backend.clone()
        };
        if let Some(backend) = backend {
            if backend
                .report_node_load(&self.node_id, 0, now_ms, false)
                .is_ok()
            {
                let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
                let prev = st.last_reported_pending.replace(0);
                if let Some(v) = prev.filter(|&v| v > 0) {
                    st.cached_cluster_pending = st
                        .cached_cluster_pending
                        .saturating_sub(i64::from(v))
                        .max(0);
                }
            }
        }
    }

    fn shutdown_inner(&self) {
        let has_thread = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            st.shutdown = true;
            self.cond.notify_all();
            self.thread
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take()
        };
        if let Some(handle) = has_thread {
            let _ = handle.join();
        }
    }
}

pub struct PendingCrdtOpGuard {
    inner: Arc<TrackerInner>,
    work_id: String,
}

impl Drop for PendingCrdtOpGuard {
    fn drop(&mut self) {
        let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(count) = st.pending_by_work.get_mut(&self.work_id) {
            if *count <= 1 {
                st.pending_by_work.remove(&self.work_id);
            } else {
                *count -= 1;
            }
        }
        let prev = self.inner.pending_operations.fetch_sub(1, Ordering::AcqRel);
        if prev == 1 && st.last_reported_pending.is_some_and(|v| v > 0) {
            self.inner.cond.notify_all();
        }
    }
}

pub struct CrdtNodeLoadTracker {
    inner: Arc<TrackerInner>,
}

// The worker owns an inner Arc, so stop it when the last external tracker owner drops.
impl Drop for CrdtNodeLoadTracker {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl Default for CrdtNodeLoadTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl CrdtNodeLoadTracker {
    pub fn new() -> Self {
        Self::with_config(random_uuid_v4(), CrdtNodeLoadConfig::default())
    }

    pub fn with_config(node_id: String, config: CrdtNodeLoadConfig) -> Self {
        Self {
            inner: Arc::new(TrackerInner {
                node_id,
                config,
                active_rooms: AtomicUsize::new(0),
                active_binary_rooms: AtomicUsize::new(0),
                active_connections: AtomicUsize::new(0),
                pending_operations: AtomicUsize::new(0),
                state: Mutex::new(LoadState::default()),
                cond: Condvar::new(),
                thread: Mutex::new(None),
            }),
        }
    }

    pub fn set_room_and_connection_counts(
        &self,
        active_rooms: usize,
        active_binary_rooms: usize,
        active_connections: usize,
    ) {
        self.inner
            .active_rooms
            .store(active_rooms, Ordering::Release);
        self.inner
            .active_binary_rooms
            .store(active_binary_rooms, Ordering::Release);
        self.inner
            .active_connections
            .store(active_connections, Ordering::Release);
    }

    pub fn attach_backend(&self, backend: Arc<dyn CrdtClusterLoadBackend>) {
        let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        st.backend = Some(backend);
        st.shutdown = false;
        let mut thread_slot = self.inner.thread.lock().unwrap_or_else(|e| e.into_inner());
        if thread_slot.is_some() {
            self.inner.cond.notify_all();
            return;
        }
        let inner = Arc::clone(&self.inner);
        let spawned = thread::Builder::new()
            .name("studio-crdt-node-load".into())
            .spawn(move || run_heartbeat_loop(&inner));
        if let Ok(handle) = spawned {
            *thread_slot = Some(handle);
        }
    }

    pub fn shutdown(&self) {
        self.inner.shutdown_inner();
    }

    pub fn begin_operation(
        &self,
        work_id: &str,
        now_ms: u64,
    ) -> Result<PendingCrdtOpGuard, CrdtStoreError> {
        let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        let pending_for_work = st.pending_by_work.get(work_id).copied().unwrap_or(0);
        let pending_total = self.inner.pending_operations.load(Ordering::Acquire);
        let cluster_fresh =
            TrackerInner::is_cluster_load_fresh(&st, now_ms, self.inner.config.stale_after_ms);
        let cluster_over_budget = cluster_fresh
            && st.cached_cluster_pending >= self.inner.config.max_cluster_pending_total;
        if pending_for_work >= self.inner.config.max_pending_per_work
            || pending_total >= self.inner.config.max_pending_total
            || cluster_over_budget
        {
            return Err(CrdtStoreError::Backpressure);
        }
        st.pending_by_work
            .insert(work_id.to_string(), pending_for_work.saturating_add(1));
        let prev = self.inner.pending_operations.fetch_add(1, Ordering::AcqRel);
        if prev == 0 && st.backend.is_some() && !st.shutdown {
            self.inner.cond.notify_all();
        }
        Ok(PendingCrdtOpGuard {
            inner: Arc::clone(&self.inner),
            work_id: work_id.to_string(),
        })
    }

    pub fn snapshot(&self, now_ms: u64) -> CrdtNodeLoadSnapshot {
        let st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        CrdtNodeLoadSnapshot {
            node_id: self.inner.node_id.clone(),
            heartbeat_active: st.backend.is_some() && !st.shutdown,
            active_rooms: self.inner.active_rooms.load(Ordering::Acquire),
            active_binary_rooms: self.inner.active_binary_rooms.load(Ordering::Acquire),
            active_connections: self.inner.active_connections.load(Ordering::Acquire),
            pending_operations: self.inner.pending_operations.load(Ordering::Acquire),
            cached_cluster_pending_operations: st.cached_cluster_pending,
            cluster_load_fresh: TrackerInner::is_cluster_load_fresh(
                &st,
                now_ms,
                self.inner.config.stale_after_ms,
            ),
            last_reported_pending_operations: st.last_reported_pending,
            last_success_at_ms: st.last_success_at_ms,
            consecutive_failures: st.consecutive_failures,
            backoff_until_ms: st.backoff_until_ms,
            degraded: st.consecutive_failures > 0,
        }
    }

    pub fn read_cluster_load_now(
        &self,
        now_ms: u64,
        stale_after_ms: u64,
    ) -> Result<Option<i64>, PgRwError> {
        let backend = {
            let st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            st.backend.clone()
        };
        let Some(backend) = backend else {
            return Ok(None);
        };
        match backend.read_cluster_load(now_ms, stale_after_ms) {
            Ok(total) => {
                let total = total.max(0);
                let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
                st.cached_cluster_pending = total;
                st.last_success_at_ms = Some(now_ms);
                st.consecutive_failures = 0;
                st.backoff_until_ms = None;
                Ok(Some(total))
            }
            Err(err) => {
                let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
                st.consecutive_failures = st.consecutive_failures.saturating_add(1);
                let delay = self.inner.compute_backoff_ms(st.consecutive_failures);
                st.backoff_until_ms = Some(now_ms.saturating_add(delay));
                Err(err)
            }
        }
    }

    #[cfg(test)]
    pub(crate) fn set_backend_for_test(&self, backend: Arc<dyn CrdtClusterLoadBackend>) {
        let mut st = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        st.backend = Some(backend);
        st.shutdown = false;
    }

    #[cfg(test)]
    pub(crate) fn run_once_for_test(&self, now_ms: u64) -> Option<Duration> {
        self.inner.run_once(now_ms)
    }
}

fn run_heartbeat_loop(inner: &TrackerInner) {
    loop {
        let next_wait = {
            let mut st = inner.state.lock().unwrap_or_else(|e| e.into_inner());
            if st.shutdown {
                drop(st);
                inner.flush_zero_on_shutdown(unix_timestamp_ms());
                return;
            }
            if st.backend.is_none() {
                return;
            }
            let pending = inner.pending_operations.load(Ordering::Acquire);
            let need_zero = pending == 0 && st.last_reported_pending.is_some_and(|v| v > 0);
            if pending == 0 && !need_zero {
                st = inner.cond.wait(st).unwrap_or_else(|e| e.into_inner());
                drop(st);
                continue;
            }
            drop(st);
            inner.run_once(unix_timestamp_ms())
        };
        if let Some(wait) = next_wait {
            let st = inner.state.lock().unwrap_or_else(|e| e.into_inner());
            if !st.shutdown {
                let _ = inner.cond.wait_timeout(st, wait);
            }
        }
    }
}

impl RealtimeHub {
    pub fn attach_pg_crdt_node_load(&self, pool: Arc<PgRwPool>) {
        let tracker = self
            .inner
            .lock()
            .ok()
            .map(|g| Arc::clone(&g.crdt_wire.node_load));
        if let Some(tracker) = tracker {
            tracker.attach_backend(Arc::new(Pg17CrdtClusterLoadBackend::new(pool)));
        }
    }

    pub fn shutdown_crdt_node_load(&self) {
        let tracker = self
            .inner
            .lock()
            .ok()
            .map(|g| Arc::clone(&g.crdt_wire.node_load));
        if let Some(tracker) = tracker {
            tracker.shutdown();
        }
    }

    pub fn crdt_node_load_snapshot(&self, now_ms: u64) -> CrdtNodeLoadSnapshot {
        self.inner
            .lock()
            .ok()
            .map(|g| g.crdt_wire.node_load.snapshot(now_ms))
            .unwrap_or_else(|| CrdtNodeLoadTracker::new().snapshot(now_ms))
    }

    pub fn read_crdt_cluster_load_now(
        &self,
        now_ms: u64,
        stale_after_ms: u64,
    ) -> Result<Option<i64>, PgRwError> {
        let tracker = self
            .inner
            .lock()
            .map_err(|_| PgRwError::Unavailable("realtime hub unavailable".into()))
            .map(|g| Arc::clone(&g.crdt_wire.node_load))?;
        tracker.read_cluster_load_now(now_ms, stale_after_ms)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    struct MockLoadBackend {
        reports: Mutex<Vec<(String, i32, u64, bool)>>,
        reads: Mutex<Vec<(u64, u64)>>,
        fail_report: AtomicBool,
        fail_read: AtomicBool,
        cluster_total: Mutex<i64>,
    }

    impl MockLoadBackend {
        fn new(cluster_total: i64) -> Self {
            Self {
                reports: Mutex::new(Vec::new()),
                reads: Mutex::new(Vec::new()),
                fail_report: AtomicBool::new(false),
                fail_read: AtomicBool::new(false),
                cluster_total: Mutex::new(cluster_total),
            }
        }
    }

    impl CrdtClusterLoadBackend for MockLoadBackend {
        fn report_node_load(
            &self,
            node_id: &str,
            pending_operations: i32,
            now_ms: u64,
            cleanup_stale: bool,
        ) -> Result<(), PgRwError> {
            if self.fail_report.load(Ordering::Acquire) {
                return Err(PgRwError::Unavailable("db down".into()));
            }
            self.reports
                .lock()
                .unwrap()
                .push((node_id.to_string(), pending_operations, now_ms, cleanup_stale));
            Ok(())
        }

        fn read_cluster_load(&self, now_ms: u64, stale_after_ms: u64) -> Result<i64, PgRwError> {
            if self.fail_read.load(Ordering::Acquire) {
                return Err(PgRwError::Unavailable("db down".into()));
            }
            self.reads.lock().unwrap().push((now_ms, stale_after_ms));
            Ok(*self.cluster_total.lock().unwrap())
        }
    }

    #[test]
    fn idle_node_performs_no_db_io_and_tracks_stale_cleanup_cadence() {
        let tracker = CrdtNodeLoadTracker::with_config(
            "node-a".into(),
            CrdtNodeLoadConfig {
                heartbeat_ms: 100,
                stale_after_ms: 1_500,
                ..CrdtNodeLoadConfig::default()
            },
        );
        let backend = Arc::new(MockLoadBackend::new(7));
        tracker.set_backend_for_test(Arc::clone(&backend) as Arc<dyn CrdtClusterLoadBackend>);
        tracker.set_room_and_connection_counts(3, 2, 5);
        assert!(tracker.run_once_for_test(1_000).is_none());
        assert!(backend.reports.lock().unwrap().is_empty());

        let g1 = tracker.begin_operation("work-1", 1_000).unwrap();
        assert!(tracker.run_once_for_test(1_000).is_some());
        assert_eq!(backend.reports.lock().unwrap()[0], ("node-a".into(), 1, 1_000, true));
        assert_eq!(backend.reads.lock().unwrap()[0], (1_000, 1_500));

        assert!(tracker.run_once_for_test(1_500).is_some());
        assert!(!backend.reports.lock().unwrap()[1].3);

        assert!(tracker.run_once_for_test(31_000).is_some());
        assert!(backend.reports.lock().unwrap()[2].3);

        let snap = tracker.snapshot(31_100);
        assert_eq!(snap.active_rooms, 3);
        assert_eq!(snap.active_binary_rooms, 2);
        assert_eq!(snap.active_connections, 5);
        assert_eq!(snap.pending_operations, 1);
        assert_eq!(snap.cached_cluster_pending_operations, 7);
        assert!(snap.cluster_load_fresh);
        assert!(!snap.degraded);

        drop(g1);
        assert!(tracker.run_once_for_test(31_200).is_none());
        assert_eq!(backend.reports.lock().unwrap()[3], ("node-a".into(), 0, 31_200, false));
        let cleared = tracker.snapshot(31_200);
        assert_eq!(cleared.pending_operations, 0);
        assert_eq!(cleared.last_reported_pending_operations, Some(0));
        assert_eq!(cleared.cached_cluster_pending_operations, 6);
    }

    #[test]
    fn enforces_local_and_fresh_cluster_backpressure_and_backs_off_on_db_error() {
        let tracker = CrdtNodeLoadTracker::with_config(
            "node-b".into(),
            CrdtNodeLoadConfig {
                max_pending_per_work: 2,
                max_pending_total: 3,
                max_cluster_pending_total: 10,
                heartbeat_ms: 100,
                stale_after_ms: 500,
                backoff_max_ms: 400,
            },
        );
        let backend = Arc::new(MockLoadBackend::new(10));
        tracker.set_backend_for_test(Arc::clone(&backend) as Arc<dyn CrdtClusterLoadBackend>);

        let _g1 = tracker.begin_operation("work-1", 100).unwrap();
        let _g2 = tracker.begin_operation("work-1", 100).unwrap();
        assert_eq!(
            tracker.begin_operation("work-1", 100).err(),
            Some(CrdtStoreError::Backpressure)
        );
        let _g3 = tracker.begin_operation("work-2", 100).unwrap();
        assert_eq!(
            tracker.begin_operation("work-3", 100).err(),
            Some(CrdtStoreError::Backpressure)
        );
        drop(_g3);

        // Fresh cluster sum == cap -> backpressure rejects new ops.
        assert!(tracker.run_once_for_test(200).is_some());
        assert_eq!(
            tracker.begin_operation("work-2", 600).err(),
            Some(CrdtStoreError::Backpressure)
        );
        // Once stale, falls back safely to local limits.
        let _g_stale = tracker.begin_operation("work-2", 800).unwrap();

        // DB failure applies exponential backoff without panicking.
        backend.fail_report.store(true, Ordering::Release);
        let d1 = tracker.run_once_for_test(900).unwrap();
        assert_eq!(d1, Duration::from_millis(100));
        let snap1 = tracker.snapshot(900);
        assert!(snap1.degraded);
        assert_eq!(snap1.consecutive_failures, 1);
        assert_eq!(snap1.backoff_until_ms, Some(1_000));
        assert_eq!(tracker.run_once_for_test(950), Some(Duration::from_millis(50)));
        let d2 = tracker.run_once_for_test(1_000).unwrap();
        assert_eq!(d2, Duration::from_millis(200));
        let d3 = tracker.run_once_for_test(1_200).unwrap();
        assert_eq!(d3, Duration::from_millis(400));

        // Recovery clears degraded state.
        backend.fail_report.store(false, Ordering::Release);
        backend.fail_read.store(true, Ordering::Release);
        assert!(tracker.run_once_for_test(1_600).is_some());
        assert!(tracker.snapshot(1_600).degraded);
        backend.fail_read.store(false, Ordering::Release);
        assert!(tracker.run_once_for_test(2_000).is_some());
        assert!(!tracker.snapshot(2_000).degraded);
    }

    #[test]
    fn last_tracker_owner_stops_background_thread_and_releases_backend() {
        let tracker = Arc::new(CrdtNodeLoadTracker::new());
        let backend = Arc::new(MockLoadBackend::new(0));
        tracker.attach_backend(Arc::clone(&backend) as Arc<dyn CrdtClusterLoadBackend>);
        let inner = Arc::downgrade(&tracker.inner);
        let remaining = Arc::clone(&tracker);
        drop(tracker);
        assert!(remaining.snapshot(unix_timestamp_ms()).heartbeat_active);
        assert!(inner.upgrade().is_some());
        drop(remaining);
        assert!(inner.upgrade().is_none());
        assert_eq!(Arc::strong_count(&backend), 1);
        assert!(backend.reports.lock().unwrap().is_empty());
    }

    #[test]
    fn background_thread_reports_clears_on_shutdown_and_survives_closed_pg_pool() {
        let tracker = CrdtNodeLoadTracker::with_config(
            "node-thread".into(),
            CrdtNodeLoadConfig {
                heartbeat_ms: 40,
                stale_after_ms: 1_500,
                ..CrdtNodeLoadConfig::default()
            },
        );
        let backend = Arc::new(MockLoadBackend::new(4));
        tracker.attach_backend(Arc::clone(&backend) as Arc<dyn CrdtClusterLoadBackend>);
        let guard = tracker.begin_operation("work-live", unix_timestamp_ms()).unwrap();
        for _ in 0..40 {
            if !backend.reports.lock().unwrap().is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(15));
        }
        assert!(!backend.reports.lock().unwrap().is_empty());
        drop(guard);
        tracker.shutdown();
        let last = backend.reports.lock().unwrap().last().cloned().unwrap();
        assert_eq!(last.1, 0);
        assert!(!tracker.snapshot(unix_timestamp_ms()).heartbeat_active);

        // Closed PG pool: zero panics and fast shutdown while idle.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = Arc::new(
            PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
                dsn: format!("postgres://app:pw@127.0.0.1:{closed_port}/toonstudio?sslmode=disable"),
                max_size: 1,
                connection_mode: crate::pg_tls::PgConnectionMode::Direct,
                extra_ca_paths: vec![],
                cert_sha256_pin: None,
            })
            .unwrap(),
        );
        let hub = RealtimeHub::new();
        hub.attach_pg_crdt_node_load(pool);
        assert!(hub.read_crdt_cluster_load_now(unix_timestamp_ms(), 1_500).is_err());
        assert!(hub.crdt_node_load_snapshot(unix_timestamp_ms()).degraded);
        hub.shutdown_crdt_node_load();
    }
}
