#![forbid(unsafe_code)]
//! Cloudflare R2 WAL 스트리밍·스냅샷 내구성 컨트롤러 및 콜드 스타트 자동 복원 모듈.

use std::ffi::OsString;
use std::fmt;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use toonstudio_rust_db::r2_https_transport::{R2HttpsConfig, R2HttpsTransport};
use toonstudio_rust_db::txn_clock::current_wall_epoch_ms;
use toonstudio_rust_db::wal_pitr::{restore_file_db_latest_for_continuation, PitrRestoreReport};
use toonstudio_rust_db::wal_shipper::{
    manifest_object_key, PendingWalSegment, WalArchiveTransport, WalShipper, WalShipperState,
};
use toonstudio_rust_db::{
    encode_raw_snapshot, FilePageDevice, Lsn, SnapshotTransport, ToonDb, ToonDbConfig, ToonDbError,
    WalJournal, PAGE_SIZE,
};

const ENV_ENDPOINT: &str = "TOONSTUDIO_RUST_DB_R2_ENDPOINT";
const ENV_BUCKET: &str = "TOONSTUDIO_RUST_DB_R2_BUCKET";
const ENV_ACCESS_KEY_ID: &str = "TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID";
const ENV_SECRET_ACCESS_KEY: &str = "TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY";
const ENV_PREFIX: &str = "TOONSTUDIO_RUST_DB_R2_PREFIX";
const ENV_REGION: &str = "TOONSTUDIO_RUST_DB_R2_REGION";
const ENV_WAL_INTERVAL_SECS: &str = "TOONSTUDIO_RUST_DB_R2_WAL_INTERVAL_SECS";
const ENV_SNAPSHOT_INTERVAL_SECS: &str = "TOONSTUDIO_RUST_DB_R2_SNAPSHOT_INTERVAL_SECS";
const ENV_MAX_DIRTY_BYTES: &str = "TOONSTUDIO_RUST_DB_R2_MAX_DIRTY_BYTES";
const ENV_PAGER_CACHE_PAGES: &str = "TOONSTUDIO_RUST_DB_PAGER_CACHE_PAGES";

const DEFAULT_PREFIX: &str = "toonstudio-rust-db";
const DEFAULT_REGION: &str = "auto";
const DEFAULT_WAL_INTERVAL_SECS: u64 = 30;
const MIN_WAL_INTERVAL_SECS: u64 = 5;
const DEFAULT_SNAPSHOT_INTERVAL_SECS: u64 = 300;
const MIN_SNAPSHOT_INTERVAL_SECS: u64 = 60;
const DEFAULT_MAX_DIRTY_BYTES: u64 = 4 * 1024 * 1024;
const MIN_MAX_DIRTY_BYTES: u64 = 64 * 1024;

// PAGE_SIZE = 4 KiB: 기본 32 MiB(8,192p), 상한 64 MiB(16,384p), 하한 256 KiB(64p).
pub const MIN_PAGER_CACHE_PAGES: usize = 64;
pub const DEFAULT_PAGER_CACHE_PAGES: usize = (32 * 1024 * 1024) / PAGE_SIZE;
pub const MAX_PAGER_CACHE_PAGES: usize = (64 * 1024 * 1024) / PAGE_SIZE;

type WorkerResult = Result<R2FlushStats, String>;

#[derive(Clone, PartialEq, Eq)]
pub struct R2DurabilityConfig {
    pub endpoint_url: String,
    pub bucket: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub prefix: String,
    pub region: String,
    pub wal_interval_secs: u64,
    pub snapshot_interval_secs: u64,
    pub max_dirty_bytes: u64,
    pub pager_cache_pages: usize,
}

impl fmt::Debug for R2DurabilityConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2DurabilityConfig")
            .field("endpoint_url", &self.endpoint_url).field("bucket", &self.bucket)
            .field("access_key_id", &"[REDACTED]").field("secret_access_key", &"[REDACTED]")
            .field("prefix", &self.prefix).field("region", &self.region)
            .field("wal_interval_secs", &self.wal_interval_secs)
            .field("snapshot_interval_secs", &self.snapshot_interval_secs)
            .field("max_dirty_bytes", &self.max_dirty_bytes)
            .field("pager_cache_pages", &self.pager_cache_pages)
            .finish()
    }
}

impl R2DurabilityConfig {
    pub fn from_env() -> Result<Option<Self>, String> { Self::from_lookup(|k| std::env::var(k).ok()) }

    pub fn from_lookup<F: Fn(&str) -> Option<String>>(lookup: F) -> Result<Option<Self>, String> {
        let req = [
            (ENV_ENDPOINT, non_empty_env(&lookup, ENV_ENDPOINT)),
            (ENV_BUCKET, non_empty_env(&lookup, ENV_BUCKET)),
            (ENV_ACCESS_KEY_ID, non_empty_env(&lookup, ENV_ACCESS_KEY_ID)),
            (ENV_SECRET_ACCESS_KEY, non_empty_env(&lookup, ENV_SECRET_ACCESS_KEY)),
        ];
        let missing: Vec<&str> = req.iter().filter_map(|(k, v)| v.is_none().then_some(*k)).collect();
        if missing.len() == req.len() { return Ok(None); }
        if !missing.is_empty() {
            return Err(format!("R2 내구성 설정이 불완전합니다(fail-closed). 누락된 환경변수: {}", missing.join(", ")));
        }
        let [(_, ep), (_, bk), (_, ak), (_, sk)] = req;
        let endpoint_url = ep.unwrap_or_default();
        if !endpoint_url.starts_with("https://") {
            return Err(format!("{ENV_ENDPOINT}는 https:// URL이어야 합니다"));
        }
        let raw_prefix = non_empty_env(&lookup, ENV_PREFIX).unwrap_or_else(|| DEFAULT_PREFIX.into());
        let trimmed = raw_prefix.trim_matches('/');
        Ok(Some(Self {
            endpoint_url, bucket: bk.unwrap_or_default(), access_key_id: ak.unwrap_or_default(),
            secret_access_key: sk.unwrap_or_default(),
            prefix: if trimmed.is_empty() { DEFAULT_PREFIX.into() } else { trimmed.to_string() },
            region: non_empty_env(&lookup, ENV_REGION).unwrap_or_else(|| DEFAULT_REGION.into()),
            wal_interval_secs: parse_u64_env(&lookup, ENV_WAL_INTERVAL_SECS, DEFAULT_WAL_INTERVAL_SECS, MIN_WAL_INTERVAL_SECS)?,
            snapshot_interval_secs: parse_u64_env(&lookup, ENV_SNAPSHOT_INTERVAL_SECS, DEFAULT_SNAPSHOT_INTERVAL_SECS, MIN_SNAPSHOT_INTERVAL_SECS)?,
            max_dirty_bytes: parse_u64_env(&lookup, ENV_MAX_DIRTY_BYTES, DEFAULT_MAX_DIRTY_BYTES, MIN_MAX_DIRTY_BYTES)?,
            pager_cache_pages: cache_budget_pages_from_lookup(&lookup),
        }))
    }

    pub fn to_https_config(&self) -> R2HttpsConfig {
        let mut cfg = R2HttpsConfig::new(
            self.endpoint_url.clone(), self.bucket.clone(),
            self.access_key_id.clone(), self.secret_access_key.clone(),
        );
        cfg.region = self.region.clone();
        cfg
    }
}

pub fn cache_budget_pages_from_env() -> usize { cache_budget_pages_from_lookup(|k| std::env::var(k).ok()) }

pub fn cache_budget_pages_from_lookup<F: Fn(&str) -> Option<String>>(lookup: F) -> usize {
    non_empty_env(&lookup, ENV_PAGER_CACHE_PAGES)
        .and_then(|raw| raw.parse::<usize>().ok())
        .unwrap_or(DEFAULT_PAGER_CACHE_PAGES)
        .clamp(MIN_PAGER_CACHE_PAGES, MAX_PAGER_CACHE_PAGES)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum R2RestoreOutcome { AlreadyLocal, FreshStart, Restored(PitrRestoreReport) }

pub fn wal_path_for_db(db_path: &Path) -> PathBuf { append_path_suffix(db_path, "-wal") }
pub fn shipper_state_path_for_db(db_path: &Path) -> PathBuf { append_path_suffix(db_path, ".r2-shipper.json") }

fn append_path_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut os: OsString = path.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

pub fn restore_from_r2_if_missing(db_path: &Path, cfg: &R2DurabilityConfig) -> Result<R2RestoreOutcome, String> {
    let transport = R2HttpsTransport::new(cfg.to_https_config())
        .map_err(|e| format!("R2 HTTPS 전송기 초기화 실패: {e}"))?;
    restore_from_r2_if_missing_with_transport(db_path, cfg, &transport)
}

pub fn restore_from_r2_if_missing_with_transport<T: SnapshotTransport + WalArchiveTransport>(
    db_path: &Path,
    cfg: &R2DurabilityConfig,
    transport: &T,
) -> Result<R2RestoreOutcome, String> {
    if std::fs::metadata(db_path).is_ok_and(|meta| meta.len() > 0) {
        return Ok(R2RestoreOutcome::AlreadyLocal);
    }
    if let Some(parent) = db_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).map_err(|e| format!("DB 상위 디렉터리 생성 실패: {e}"))?;
    }
    let manifest_key = manifest_object_key(&cfg.prefix);
    if transport.get_object_with_etag(&manifest_key)
        .map_err(|e| format!("R2 매니페스트 조회 실패: {e}"))?.is_none()
    {
        return Ok(R2RestoreOutcome::FreshStart);
    }
    let staging_db = append_path_suffix(db_path, ".restore-staging");
    let staging_wal = wal_path_for_db(&staging_db);
    let _ = std::fs::remove_file(&staging_db);
    let _ = std::fs::remove_file(&staging_wal);
    let restore_cfg = ToonDbConfig {
        buffer_frames: cfg.pager_cache_pages,
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    };
    let (db, report, manifest) = match restore_file_db_latest_for_continuation(
        &staging_db, &staging_wal, transport, transport, &cfg.prefix, restore_cfg,
    ) {
        Ok(tuple) => tuple,
        Err(err) => {
            let _ = std::fs::remove_file(&staging_db);
            let _ = std::fs::remove_file(&staging_wal);
            return Err(format!("R2 콜드 스타트 복원 실패: {err}"));
        }
    };
    drop(db);
    std::fs::rename(&staging_db, db_path).map_err(|e| format!("복원된 DB 파일 반영 실패: {e}"))?;
    if staging_wal.exists() {
        std::fs::rename(&staging_wal, wal_path_for_db(db_path))
            .map_err(|e| format!("복원된 WAL 파일 반영 실패: {e}"))?;
    }
    let seed = WalShipperState {
        timeline_id_hex: manifest.timeline_id_hex,
        confirmed_shipped_lsn: report.restored_lsn,
        next_segment_seq: manifest.next_segment_seq.max(1),
        manifest_etag: None,
        last_snapshot_key: manifest.base_snapshot_key,
        last_shipped_at_ms: current_wall_epoch_ms(),
    };
    persist_shipper_seed(&shipper_state_path_for_db(db_path), &seed)?;
    Ok(R2RestoreOutcome::Restored(report))
}

pub trait R2DurabilityTarget: Send + 'static {
    fn with_file_db<R>(
        &self,
        f: impl FnOnce(&mut ToonDb<FilePageDevice, WalJournal>) -> Result<R, ToonDbError>,
    ) -> Result<Option<R>, ToonDbError>;
}

impl R2DurabilityTarget for Arc<Mutex<ToonDb<FilePageDevice, WalJournal>>> {
    fn with_file_db<R>(
        &self,
        f: impl FnOnce(&mut ToonDb<FilePageDevice, WalJournal>) -> Result<R, ToonDbError>,
    ) -> Result<Option<R>, ToonDbError> {
        let mut guard = self.lock().map_err(|_| ToonDbError::Io("db lock poisoned".into()))?;
        Ok(Some(f(&mut guard)?))
    }
}

impl R2DurabilityTarget for Arc<Mutex<crate::rust_db_hydration::DbHandle>> {
    fn with_file_db<R>(
        &self,
        f: impl FnOnce(&mut ToonDb<FilePageDevice, WalJournal>) -> Result<R, ToonDbError>,
    ) -> Result<Option<R>, ToonDbError> {
        let mut guard = self.lock().map_err(|_| ToonDbError::Io("db lock poisoned".into()))?;
        match &mut *guard {
            crate::rust_db_hydration::DbHandle::File(db) => Ok(Some(f(db)?)),
            crate::rust_db_hydration::DbHandle::InMemory(_) => Ok(None),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct R2FlushStats {
    pub wal_segments_shipped: u64,
    pub snapshots_uploaded: u64,
    pub idle_skips: u64,
    pub last_shipped_lsn: Lsn,
    pub last_snapshot_lsn: Lsn,
}

struct DurabilityWorker<D, T> {
    db: D, wal_path: PathBuf, cfg: R2DurabilityConfig, transport: T, shipper: WalShipper,
    has_base_snapshot: bool, last_shipped_lsn: Lsn, last_snapshot_lsn: Lsn,
    last_wal_at_ms: u64, last_snapshot_at_ms: u64, stats: R2FlushStats,
}

impl<D: R2DurabilityTarget, T: SnapshotTransport + WalArchiveTransport> DurabilityWorker<D, T> {
    fn init_at(db: D, db_path: &Path, cfg: R2DurabilityConfig, transport: T, now_ms: u64) -> Result<Self, String> {
        let shipper = WalShipper::open(Some(&shipper_state_path_for_db(db_path)))
            .map_err(|e| format!("WAL shipper 상태 초기화 실패: {e}"))?;
        let st = shipper.state();
        let has_base = st.last_snapshot_key.is_some();
        let shipped = st.confirmed_shipped_lsn;
        let snap_lsn = if has_base { shipped } else { 0 };
        Ok(Self {
            db, wal_path: wal_path_for_db(db_path), cfg, transport, shipper,
            has_base_snapshot: has_base, last_shipped_lsn: shipped, last_snapshot_lsn: snap_lsn,
            last_wal_at_ms: now_ms, last_snapshot_at_ms: if has_base { now_ms } else { 0 },
            stats: R2FlushStats { last_shipped_lsn: shipped, last_snapshot_lsn: snap_lsn, ..R2FlushStats::default() },
        })
    }

    fn sync_at(&mut self, now_ms: u64, force_flush: bool) -> Result<(), String> {
        let Some(current_lsn) = self.db.with_file_db(|db| Ok(db.wal_stats()))
            .map_err(|e| format!("WAL LSN 조회 실패: {e}"))? else { return Ok(()); };
        let wal_bytes = std::fs::metadata(&self.wal_path).map(|m| m.len()).unwrap_or(0);
        let has_unshipped = current_lsn > self.last_shipped_lsn;
        let init_snap = !self.has_base_snapshot && current_lsn > 0;
        let snap_due = self.has_base_snapshot && current_lsn > self.last_snapshot_lsn
            && now_ms.saturating_sub(self.last_snapshot_at_ms) >= self.cfg.snapshot_interval_secs.saturating_mul(1_000);
        if !has_unshipped && !init_snap && !snap_due {
            self.stats.idle_skips += 1;
            return Ok(());
        }
        let wal_due = now_ms.saturating_sub(self.last_wal_at_ms) >= self.cfg.wal_interval_secs.saturating_mul(1_000);
        if !force_flush && !init_snap && !snap_due && wal_bytes < self.cfg.max_dirty_bytes && !wal_due {
            return Ok(());
        }
        if init_snap || snap_due {
            let snap_prefix = format!("{}/snapshots", self.cfg.prefix.trim_end_matches('/'));
            // 1) 락 안에서는 일관 원시 페이지 바이트만 캡처하고 즉시 뮤텍스를 해제한다.
            let raw_snap = self.db.with_file_db(|db| db.capture_r2_snapshot(now_ms))
                .map_err(|e| format!("R2 스냅샷 준비 실패: {e}"))?
                .ok_or_else(|| "인메모리 DB는 R2 스냅샷 대상이 아닙니다".to_string())?;
            let (snap_lsn, tid) = (raw_snap.snapshot_lsn, raw_snap.timeline_id);
            // 2) CRC32 / SHA-256 인코딩과 R2 업로드는 락 밖에서 수행한다.
            let (snap_manifest, snap_bytes) = encode_raw_snapshot(&raw_snap, &snap_prefix)
                .map_err(|e| format!("R2 스냅샷 아카이브 인코딩 실패: {e}"))?;
            drop(raw_snap);
            self.transport
                .put_snapshot(
                    &snap_manifest.key,
                    &snap_bytes,
                    &snap_manifest.sha256_hex,
                    snap_manifest.payload_crc32,
                    snap_manifest.created_at_ms,
                )
                .map_err(|e| format!("R2 스냅샷 적재 실패: {e}"))?;
            self.shipper
                .set_base_snapshot_anchor(&mut self.transport, &self.cfg.prefix, tid, &snap_manifest.key, snap_lsn)
                .map_err(|e| format!("R2 스냅샷 앵커 갱신 실패: {e}"))?;
            let _ = self.db.with_file_db(|db| {
                db.storage_mut().wal_mut().set_shipped_retention_lsn(Some(snap_lsn));
                Ok(())
            }).map_err(|e| format!("WAL 보존 LSN 갱신 실패: {e}"))?;
            self.has_base_snapshot = true;
            self.last_snapshot_lsn = snap_lsn;
            self.last_snapshot_at_ms = now_ms;
            self.last_shipped_lsn = self.last_shipped_lsn.max(snap_lsn);
            self.last_wal_at_ms = now_ms;
            self.stats.snapshots_uploaded += 1;
            self.stats.last_snapshot_lsn = self.last_snapshot_lsn;
            self.stats.last_shipped_lsn = self.last_shipped_lsn;
            return Ok(());
        }
        let (remote_manifest, manifest_etag, floor_lsn) = self
            .shipper
            .load_remote_floor(&self.transport, &self.cfg.prefix)
            .map_err(|e| format!("R2 원격 매니페스트 조회 실패: {e}"))?;
        let report = if self.shipper.pending_segment().is_some() {
            match self.shipper.retry_pending_wal_segment(
                (remote_manifest.clone(), manifest_etag.clone()),
                &mut self.transport,
                &self.cfg.prefix,
                now_ms,
            ).map_err(|e| format!("R2 대기 WAL 세그먼트 재시도 실패: {e}"))? {
                Some(rep) => rep,
                None => self.capture_encode_and_ship_wal(remote_manifest, manifest_etag, floor_lsn, now_ms)?,
            }
        } else {
            self.capture_encode_and_ship_wal(remote_manifest, manifest_etag, floor_lsn, now_ms)?
        };
        let _ = self.db.with_file_db(|db| {
            db.storage_mut()
                .wal_mut()
                .set_shipped_retention_lsn(Some(report.confirmed_shipped_lsn));
            Ok(())
        }).map_err(|e| format!("WAL 보존 LSN 갱신 실패: {e}"))?;
        if report.shipped_frames > 0 { self.stats.wal_segments_shipped += 1; }
        self.last_shipped_lsn = self.last_shipped_lsn.max(report.confirmed_shipped_lsn);
        self.last_wal_at_ms = now_ms;
        self.stats.last_shipped_lsn = self.last_shipped_lsn;
        Ok(())
    }

    fn capture_encode_and_ship_wal(
        &mut self,
        remote_manifest: Option<toonstudio_rust_db::wal_shipper::ArchiveManifest>,
        manifest_etag: Option<String>,
        floor_lsn: Lsn,
        now_ms: u64,
    ) -> Result<toonstudio_rust_db::wal_shipper::ShipReport, String> {
        // 1) 락 안에서는 증분 WAL 원시 바이트만 복사하고 즉시 뮤텍스를 해제한다.
        let captured = self.db.with_file_db(|db| {
            self.shipper.capture_raw_wal_tail(db.storage_mut(), floor_lsn)
        }).map_err(|e| format!("R2 WAL 테일 캡처 실패: {e}"))?
          .ok_or_else(|| "인메모리 DB는 R2 WAL 적재 대상이 아닙니다".to_string())?;
        // 2) 프레임 파싱·ZeroRunLz 압축·CRC32/SHA-256·R2 업로드는 모두 락 밖에서 수행한다.
        let (prepared, next_cursor) = self
            .shipper
            .encode_captured_wal_tail(&captured, remote_manifest.as_ref(), floor_lsn, now_ms)
            .map_err(|e| format!("R2 WAL 세그먼트 인코딩 실패: {e}"))?;
        drop(captured);
        self.shipper
            .ship_pending_wal_segment(
                PendingWalSegment { prepared, next_cursor },
                (remote_manifest, manifest_etag),
                &mut self.transport,
                &self.cfg.prefix,
                now_ms,
            )
            .map_err(|e| format!("R2 WAL 세그먼트 적재 실패: {e}"))
    }
}

pub struct R2DurabilityHandle {
    stop: Arc<AtomicBool>,
    wakeup: Arc<(Mutex<u64>, Condvar)>,
    worker: Mutex<Option<JoinHandle<WorkerResult>>>,
    cached_result: Mutex<Option<WorkerResult>>,
}

impl R2DurabilityHandle {
    pub fn spawn<D: R2DurabilityTarget>(db: D, db_path: PathBuf, cfg: R2DurabilityConfig) -> Result<Self, String> {
        let transport = R2HttpsTransport::new(cfg.to_https_config())
            .map_err(|e| format!("R2 HTTPS 전송기 초기화 실패: {e}"))?;
        Self::spawn_with_transport(db, db_path, cfg, transport)
    }

    pub fn spawn_with_transport<D, T>(db: D, db_path: PathBuf, cfg: R2DurabilityConfig, transport: T) -> Result<Self, String>
    where
        D: R2DurabilityTarget,
        T: SnapshotTransport + WalArchiveTransport + Send + 'static,
    {
        let mut engine = DurabilityWorker::init_at(db, &db_path, cfg.clone(), transport, current_wall_epoch_ms())?;
        let stop = Arc::new(AtomicBool::new(false));
        let wakeup = Arc::new((Mutex::new(0u64), Condvar::new()));
        let (stop_bg, wake_bg) = (Arc::clone(&stop), Arc::clone(&wakeup));
        let tick = Duration::from_secs(cfg.wal_interval_secs.max(MIN_WAL_INTERVAL_SECS));
        let handle = thread::Builder::new()
            .name("toonstudio-r2-durability".into())
            .spawn(move || -> WorkerResult {
                let mut seen = 0u64;
                while !stop_bg.load(Ordering::SeqCst) {
                    if let Err(err) = engine.sync_at(current_wall_epoch_ms(), false) {
                        eprintln!(
                            "{}",
                            serde_json::json!({
                                "level": "warn",
                                "event": "r2_durability_background_sync_failed",
                                "message": err,
                            })
                        );
                    }
                    if stop_bg.load(Ordering::SeqCst) { break; }
                    let (lock, cond) = &*wake_bg;
                    if let Ok(guard) = lock.lock() {
                        if *guard == seen && !stop_bg.load(Ordering::SeqCst) {
                            let (after, _) = cond.wait_timeout(guard, tick).unwrap_or_else(|e| e.into_inner());
                            seen = *after;
                        } else { seen = *guard; }
                    }
                }
                engine.sync_at(current_wall_epoch_ms(), true)?;
                Ok(engine.stats)
            })
            .map_err(|e| format!("R2 내구성 워커 스레드 시작 실패: {e}"))?;
        Ok(Self { stop, wakeup, worker: Mutex::new(Some(handle)), cached_result: Mutex::new(None) })
    }

    pub fn notify_dirty(&self) {
        let (lock, cond) = &*self.wakeup;
        if let Ok(mut token) = lock.lock() { *token = token.wrapping_add(1); cond.notify_all(); }
    }

    pub fn flush_and_stop(&self) -> Result<R2FlushStats, String> {
        self.stop.store(true, Ordering::SeqCst);
        self.notify_dirty();
        let maybe_handle = self.worker.lock().map_err(|_| "R2 워커 핸들 잠금이 손상되었습니다".to_string())?.take();
        if let Some(handle) = maybe_handle {
            let outcome = handle.join().map_err(|_| "R2 내구성 워커 스레드가 비정상 종료되었습니다".to_string())?;
            if let Ok(mut cached) = self.cached_result.lock() { *cached = Some(outcome.clone()); }
            return outcome;
        }
        if let Ok(cached) = self.cached_result.lock() {
            if let Some(ref outcome) = *cached { return outcome.clone(); }
        }
        Ok(R2FlushStats::default())
    }
}

impl Drop for R2DurabilityHandle {
    fn drop(&mut self) { let _ = self.flush_and_stop(); }
}

fn non_empty_env<F: Fn(&str) -> Option<String>>(lookup: &F, key: &str) -> Option<String> {
    lookup(key).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn parse_u64_env<F: Fn(&str) -> Option<String>>(lookup: &F, key: &str, def: u64, min: u64) -> Result<u64, String> {
    let Some(raw) = non_empty_env(lookup, key) else { return Ok(def); };
    Ok(raw.parse::<u64>().map_err(|_| format!("{key}는 정수여야 합니다"))?.max(min))
}

fn persist_shipper_seed(path: &Path, state: &WalShipperState) -> Result<(), String> {
    let staging = path.with_extension("json.staging");
    let bytes = serde_json::to_vec_pretty(state).map_err(|e| format!("R2 shipper 시드 직렬화 실패: {e}"))?;
    let mut f = OpenOptions::new().create(true).write(true).truncate(true).open(&staging)
        .map_err(|e| format!("R2 shipper 시드 파일 열기 실패: {e}"))?;
    f.write_all(&bytes).and_then(|()| f.sync_data()).map_err(|e| format!("R2 shipper 시드 기록 실패: {e}"))?;
    std::fs::rename(&staging, path).map_err(|e| format!("R2 shipper 시드 반영 실패: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::sync::atomic::AtomicUsize;
    use std::time::{SystemTime, UNIX_EPOCH};
    use toonstudio_rust_db::wal_shipper::{ArchivePutMode, ArchivePutResult, InMemoryWalArchiveTransport};
    use toonstudio_rust_db::{InMemorySnapshotTransport, SnapshotObjectMeta};

    struct SharedMemoryR2 {
        snaps: Arc<Mutex<InMemorySnapshotTransport>>,
        wals: Arc<Mutex<InMemoryWalArchiveTransport>>,
        put_ops: Arc<AtomicUsize>,
    }
    impl SharedMemoryR2 {
        fn build() -> Self {
            Self { snaps: Arc::default(), wals: Arc::default(), put_ops: Arc::default() }
        }
        fn share(&self) -> Self {
            Self { snaps: Arc::clone(&self.snaps), wals: Arc::clone(&self.wals), put_ops: Arc::clone(&self.put_ops) }
        }
        fn put_count(&self) -> usize { self.put_ops.load(Ordering::SeqCst) }
    }
    impl SnapshotTransport for SharedMemoryR2 {
        fn put_snapshot(&mut self, k: &str, d: &[u8], sha: &str, crc: u32, ts: u64) -> Result<SnapshotObjectMeta, ToonDbError> {
            self.put_ops.fetch_add(1, Ordering::SeqCst);
            self.snaps.lock().expect("snap").put_snapshot(k, d, sha, crc, ts)
        }
        fn get_snapshot(&self, k: &str) -> Result<Option<Vec<u8>>, ToonDbError> { self.snaps.lock().expect("snap").get_snapshot(k) }
        fn head_snapshot(&self, k: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError> { self.snaps.lock().expect("snap").head_snapshot(k) }
        fn list_snapshots(&self, p: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError> { self.snaps.lock().expect("snap").list_snapshots(p) }
    }
    impl WalArchiveTransport for SharedMemoryR2 {
        fn put_object(&mut self, k: &str, d: &[u8], m: ArchivePutMode) -> Result<ArchivePutResult, ToonDbError> {
            self.put_ops.fetch_add(1, Ordering::SeqCst);
            self.wals.lock().expect("wal").put_object(k, d, m)
        }
        fn get_object_with_etag(&self, k: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError> { self.wals.lock().expect("wal").get_object_with_etag(k) }
        fn head_object_etag(&self, k: &str) -> Result<Option<String>, ToonDbError> { self.wals.lock().expect("wal").head_object_etag(k) }
        fn list_objects(&self, p: &str) -> Result<Vec<String>, ToonDbError> { self.wals.lock().expect("wal").list_objects(p) }
    }

    fn scratch_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("toonstudio_r2_dur_{tag}_{}_{nanos}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create dir");
        dir
    }

    fn sample_cfg() -> R2DurabilityConfig {
        let map = BTreeMap::from([
            (ENV_ENDPOINT, "https://acct.r2.cloudflarestorage.com"), (ENV_BUCKET, "toonstudio-prod"),
            (ENV_ACCESS_KEY_ID, "AKIA_SAMPLE"), (ENV_SECRET_ACCESS_KEY, "SECRET_SAMPLE_DO_NOT_LEAK"),
        ]);
        R2DurabilityConfig::from_lookup(|k| map.get(k).map(|v| (*v).to_string())).unwrap().unwrap()
    }

    fn open_test_db(path: &Path) -> Arc<Mutex<ToonDb<FilePageDevice, WalJournal>>> {
        Arc::new(Mutex::new(ToonDb::open_with_config(
            path, ToonDbConfig { buffer_frames: 64, bootstrap_core_schema: false, ..ToonDbConfig::default() },
        ).expect("open db")))
    }

    #[test]
    fn config_parsing_enforces_fail_closed_partial_and_secret_redaction() {
        assert_eq!(R2DurabilityConfig::from_lookup(|_| None).unwrap(), None);
        let partial = BTreeMap::from([(ENV_ENDPOINT, "https://acct.r2.cloudflarestorage.com"), (ENV_ACCESS_KEY_ID, "TOP_SECRET_AKIA")]);
        let err = R2DurabilityConfig::from_lookup(|k| partial.get(k).map(|v| (*v).to_string())).unwrap_err();
        assert!(err.contains(ENV_BUCKET) && err.contains(ENV_SECRET_ACCESS_KEY) && !err.contains("TOP_SECRET_AKIA"));
        let cfg = sample_cfg();
        let dbg = format!("{cfg:?}");
        assert!(!dbg.contains("AKIA_SAMPLE") && !dbg.contains("SECRET_SAMPLE_DO_NOT_LEAK"));
        assert_eq!(cfg.pager_cache_pages, DEFAULT_PAGER_CACHE_PAGES);
        assert_eq!(cache_budget_pages_from_lookup(|_| Some("4".into())), MIN_PAGER_CACHE_PAGES);
        assert_eq!(cache_budget_pages_from_lookup(|_| Some("999999".into())), MAX_PAGER_CACHE_PAGES);
    }

    #[test]
    fn idle_db_performs_zero_r2_uploads_and_fresh_bucket_starts_cleanly() {
        let dir = scratch_dir("idle");
        let db_path = dir.join("core.db");
        let (cfg, store) = (sample_cfg(), SharedMemoryR2::build());
        assert_eq!(restore_from_r2_if_missing_with_transport(&db_path, &cfg, &store).unwrap(), R2RestoreOutcome::FreshStart);
        assert!(!db_path.exists());
        let db = open_test_db(&db_path);
        let handle = R2DurabilityHandle::spawn_with_transport(Arc::clone(&db), db_path, cfg, store.share()).unwrap();
        let stats = handle.flush_and_stop().unwrap();
        assert_eq!((store.put_count(), stats.wal_segments_shipped, stats.snapshots_uploaded), (0, 0, 0));
        assert!(stats.idle_skips >= 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dirty_wal_ship_snapshot_compaction_and_cold_start_restore_roundtrip() {
        let dir = scratch_dir("roundtrip");
        let db1_path = dir.join("node1.db");
        let (cfg, store) = (sample_cfg(), SharedMemoryR2::build());
        let db1 = open_test_db(&db1_path);
        {
            let mut g = db1.lock().unwrap();
            g.execute("CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT)", &[]).unwrap();
            g.execute("INSERT INTO notes VALUES ('n1', 'alpha')", &[]).unwrap();
        }
        let t0 = 1_765_000_000_000u64;
        let mut worker = DurabilityWorker::init_at(Arc::clone(&db1), &db1_path, cfg.clone(), store.share(), t0).unwrap();
        worker.sync_at(t0, false).unwrap();
        assert_eq!(worker.stats.snapshots_uploaded, 1);
        let puts_after_snap1 = store.put_count();
        worker.sync_at(t0 + 35_000, false).unwrap();
        assert_eq!((store.put_count(), worker.stats.idle_skips), (puts_after_snap1, 1));
        db1.lock().unwrap().execute("INSERT INTO notes VALUES ('n2', 'beta')", &[]).unwrap();
        worker.sync_at(t0 + 40_000, false).unwrap();
        assert_eq!((worker.stats.wal_segments_shipped, worker.stats.snapshots_uploaded), (1, 1));
        db1.lock().unwrap().execute("INSERT INTO notes VALUES ('n3', 'gamma')", &[]).unwrap();
        worker.sync_at(t0 + 310_000, false).unwrap();
        assert_eq!(worker.stats.snapshots_uploaded, 2);
        drop(worker);

        let handle = R2DurabilityHandle::spawn_with_transport(Arc::clone(&db1), db1_path, cfg.clone(), store.share()).unwrap();
        db1.lock().unwrap().execute("INSERT INTO notes VALUES ('n4', 'delta')", &[]).unwrap();
        assert_eq!(handle.flush_and_stop().unwrap().wal_segments_shipped, 1);
        drop(db1);

        let db2_path = dir.join("cold/node2.db");
        let R2RestoreOutcome::Restored(report) =
            restore_from_r2_if_missing_with_transport(&db2_path, &cfg, &store).unwrap()
        else { panic!("expected Restored"); };
        assert_eq!(report.source_timeline_id, report.new_timeline_id);
        assert_eq!(restore_from_r2_if_missing_with_transport(&db2_path, &cfg, &store).unwrap(), R2RestoreOutcome::AlreadyLocal);
        let db2 = open_test_db(&db2_path);
        let rows = db2.lock().unwrap().execute("SELECT id, body FROM notes ORDER BY id", &[]).unwrap();
        let vals: Vec<_> = rows.rows.iter().map(|r| r[1].as_str().unwrap_or("")).collect();
        assert_eq!(vals, vec!["alpha", "beta", "gamma", "delta"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn r2_uploads_never_hold_db_lock_during_snapshot_or_wal_transport() {
        struct LockAssertingR2 {
            db: Arc<Mutex<ToonDb<FilePageDevice, WalJournal>>>,
            inner: SharedMemoryR2,
            snap_checks: Arc<AtomicUsize>,
            wal_checks: Arc<AtomicUsize>,
        }
        impl SnapshotTransport for LockAssertingR2 {
            fn put_snapshot(&mut self, k: &str, d: &[u8], sha: &str, crc: u32, ts: u64) -> Result<SnapshotObjectMeta, ToonDbError> {
                assert!(self.db.try_lock().is_ok(), "DB lock must NOT be held during put_snapshot");
                self.snap_checks.fetch_add(1, Ordering::SeqCst);
                self.inner.put_snapshot(k, d, sha, crc, ts)
            }
            fn get_snapshot(&self, k: &str) -> Result<Option<Vec<u8>>, ToonDbError> { self.inner.get_snapshot(k) }
            fn head_snapshot(&self, k: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError> { self.inner.head_snapshot(k) }
            fn list_snapshots(&self, p: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError> { self.inner.list_snapshots(p) }
        }
        impl WalArchiveTransport for LockAssertingR2 {
            fn put_object(&mut self, k: &str, d: &[u8], m: ArchivePutMode) -> Result<ArchivePutResult, ToonDbError> {
                assert!(self.db.try_lock().is_ok(), "DB lock must NOT be held during put_object");
                self.wal_checks.fetch_add(1, Ordering::SeqCst);
                self.inner.put_object(k, d, m)
            }
            fn get_object_with_etag(&self, k: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError> {
                assert!(self.db.try_lock().is_ok(), "DB lock must NOT be held during get_object_with_etag");
                self.inner.get_object_with_etag(k)
            }
            fn head_object_etag(&self, k: &str) -> Result<Option<String>, ToonDbError> { self.inner.head_object_etag(k) }
            fn list_objects(&self, p: &str) -> Result<Vec<String>, ToonDbError> { self.inner.list_objects(p) }
        }

        let dir = scratch_dir("lockfree");
        let db_path = dir.join("lockfree.db");
        let cfg = sample_cfg();
        let db = open_test_db(&db_path);
        {
            let mut g = db.lock().unwrap();
            g.execute("CREATE TABLE items (id TEXT PRIMARY KEY)", &[]).unwrap();
            g.execute("INSERT INTO items VALUES ('i1')", &[]).unwrap();
        }
        let snap_checks = Arc::new(AtomicUsize::new(0));
        let wal_checks = Arc::new(AtomicUsize::new(0));
        let transport = LockAssertingR2 {
            db: Arc::clone(&db),
            inner: SharedMemoryR2::build(),
            snap_checks: Arc::clone(&snap_checks),
            wal_checks: Arc::clone(&wal_checks),
        };
        let t0 = 1_765_000_000_000u64;
        let mut worker = DurabilityWorker::init_at(Arc::clone(&db), &db_path, cfg, transport, t0).unwrap();
        worker.sync_at(t0, false).unwrap();
        assert_eq!(snap_checks.load(Ordering::SeqCst), 1);
        assert!(wal_checks.load(Ordering::SeqCst) >= 1);

        let wal_before = wal_checks.load(Ordering::SeqCst);
        db.lock().unwrap().execute("INSERT INTO items VALUES ('i2')", &[]).unwrap();
        worker.sync_at(t0 + 40_000, false).unwrap();
        assert!(wal_checks.load(Ordering::SeqCst) > wal_before);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pending_wal_segment_retries_idempotently_and_fails_closed_on_timeline_mismatch() {
        let dir = scratch_dir("retry_mismatch");
        let db_path = dir.join("retry.db");
        let (cfg, store) = (sample_cfg(), SharedMemoryR2::build());
        let db = open_test_db(&db_path);
        {
            let mut g = db.lock().unwrap();
            g.execute("CREATE TABLE logs (id INTEGER PRIMARY KEY, msg TEXT)", &[]).unwrap();
            g.execute("INSERT INTO logs VALUES (1, 'boot')", &[]).unwrap();
        }
        let t0 = 1_765_000_000_000u64;
        let mut worker = DurabilityWorker::init_at(Arc::clone(&db), &db_path, cfg.clone(), store.share(), t0).unwrap();
        worker.sync_at(t0, false).unwrap();
        assert_eq!(worker.stats.snapshots_uploaded, 1);

        // 1회성 WAL 업로드 실패 유도 -> PendingWalSegment 보존 후 재시도 시 동일 seq/바이트로 성공
        db.lock().unwrap().execute("INSERT INTO logs VALUES (2, 'retry-me')", &[]).unwrap();
        store.wals.lock().unwrap().set_fail_next_puts(1);
        assert!(worker.sync_at(t0 + 40_000, false).is_err());
        let pending_seq = worker.shipper.pending_segment().expect("pending segment kept");
        let _ = pending_seq;
        worker.sync_at(t0 + 45_000, false).unwrap();
        assert!(worker.shipper.pending_segment().is_none());
        assert_eq!(worker.stats.wal_segments_shipped, 1);

        // 다른 타임라인 매니페스트가 원격에 존재하면 fail-closed 거절
        let other_dir = scratch_dir("other_tl");
        let other_db_path = other_dir.join("other.db");
        let other_db = open_test_db(&other_db_path);
        other_db.lock().unwrap().execute("CREATE TABLE x (id INTEGER PRIMARY KEY)", &[]).unwrap();
        other_db.lock().unwrap().execute("INSERT INTO x VALUES (1)", &[]).unwrap();
        let mut other_worker = DurabilityWorker::init_at(other_db, &other_db_path, cfg, store.share(), t0).unwrap();
        let err = other_worker.sync_at(t0, false).unwrap_err();
        assert!(err.contains("타임라인") || err.contains("충돌"), "unexpected err: {err}");

        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&other_dir);
    }
}
