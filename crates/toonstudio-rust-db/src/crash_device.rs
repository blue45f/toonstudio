#![forbid(unsafe_code)]
//! 5종 전원 단절·손상 모드(`CrashMode`)를 주입하는 `FaultyPageDevice<D: PageDevice>`.

use crate::storage_traits::{PageDevice, PageId, ToonDbError, PAGE_SIZE};
use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CrashMode {
    PartialHeaderWrite {
        valid_bytes: usize,
    },
    MidPageTornWrite {
        target_page: PageId,
        written_bytes: usize,
    },
    TruncatedWalTail {
        drop_tail_bytes: usize,
    },
    DroppedSync,
    FailAfterN(u64),
}

/// `storage_traits::PageDevice` 단일 트레이트 계약을 유지하는 장애 주입 블록 디바이스 래퍼.
#[derive(Debug, Clone)]
pub struct FaultyPageDevice<D: PageDevice> {
    inner: D,
    mode: Option<CrashMode>,
    writes_completed: u64,
    dropped_sync_pending: BTreeMap<PageId, [u8; PAGE_SIZE]>,
    synced_baseline: BTreeMap<PageId, [u8; PAGE_SIZE]>,
}

impl<D: PageDevice> FaultyPageDevice<D> {
    pub fn new(inner: D) -> Result<Self, ToonDbError> {
        let count = inner.page_count()?;
        let mut synced_baseline = BTreeMap::new();
        for pid in 0..count {
            let mut buf = [0u8; PAGE_SIZE];
            inner.read_page(pid, &mut buf)?;
            synced_baseline.insert(pid, buf);
        }
        Ok(Self {
            inner,
            mode: None,
            writes_completed: 0,
            dropped_sync_pending: BTreeMap::new(),
            synced_baseline,
        })
    }

    pub fn set_crash_mode(&mut self, mode: Option<CrashMode>) {
        self.mode = mode;
        self.writes_completed = 0;
    }

    pub fn inner(&self) -> &D {
        &self.inner
    }

    pub fn inner_mut(&mut self) -> &mut D {
        &mut self.inner
    }

    /// 전원 단절로 휘발성 write-back 캐시가 소실된 디스크 상태를 복원한다.
    pub fn simulate_power_loss(&mut self) -> Result<(), ToonDbError> {
        self.dropped_sync_pending.clear();
        self.mode = None;
        let target_count = self.synced_baseline.len() as u32;
        if self.inner.page_count()? > target_count && target_count > 0 {
            self.inner.truncate_pages(target_count)?;
        }
        for (&pid, buf) in &self.synced_baseline {
            if pid < self.inner.page_count()? {
                self.inner.write_page(pid, buf)?;
            }
        }
        self.inner.sync()
    }
}

impl<D: PageDevice> PageDevice for FaultyPageDevice<D> {
    fn page_count(&self) -> Result<u32, ToonDbError> {
        self.inner.page_count()
    }

    fn read_page(&self, page_id: PageId, buf: &mut [u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        if let Some(pending) = self.dropped_sync_pending.get(&page_id) {
            buf.copy_from_slice(pending);
            return Ok(());
        }
        self.inner.read_page(page_id, buf)
    }

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        match self.mode {
            Some(CrashMode::FailAfterN(limit)) if self.writes_completed >= limit => {
                return Err(ToonDbError::Io(format!(
                    "시뮬레이션된 전원 단절: FailAfterN({limit})"
                )));
            }
            Some(CrashMode::PartialHeaderWrite { valid_bytes }) if page_id == 0 => {
                let mut torn = [0u8; PAGE_SIZE];
                let mut prev = [0u8; PAGE_SIZE];
                let _ = self.inner.read_page(0, &mut prev);
                torn.copy_from_slice(&prev);
                let n = valid_bytes.min(PAGE_SIZE);
                torn[..n].copy_from_slice(&buf[..n]);
                if n < 52 {
                    torn[48] ^= 0xFF;
                } else if n < 88 {
                    torn[84] ^= 0xFF;
                }
                self.inner.write_page(0, &torn)?;
                return Err(ToonDbError::Io("시뮬레이션된 헤더 부분 기록 장애".into()));
            }
            Some(CrashMode::MidPageTornWrite {
                target_page,
                written_bytes,
            }) if page_id == target_page => {
                let mut torn = [0u8; PAGE_SIZE];
                if page_id < self.inner.page_count()? {
                    self.inner.read_page(page_id, &mut torn)?;
                }
                let n = written_bytes.min(PAGE_SIZE);
                torn[..n].copy_from_slice(&buf[..n]);
                self.inner.write_page(page_id, &torn)?;
                return Err(ToonDbError::Io(format!(
                    "시뮬레이션된 페이지 찢김(torn write): page={target_page}"
                )));
            }
            Some(CrashMode::DroppedSync) => {
                self.dropped_sync_pending.insert(page_id, *buf);
                self.writes_completed += 1;
                return Ok(());
            }
            _ => {}
        }
        self.writes_completed += 1;
        self.inner.write_page(page_id, buf)
    }

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        self.inner.allocate_page()
    }

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError> {
        self.dropped_sync_pending
            .retain(|&pid, _| pid < new_page_count);
        self.synced_baseline.retain(|&pid, _| pid < new_page_count);
        self.inner.truncate_pages(new_page_count)
    }

    fn sync(&mut self) -> Result<(), ToonDbError> {
        if matches!(self.mode, Some(CrashMode::DroppedSync)) {
            return Ok(());
        }
        for (pid, buf) in std::mem::take(&mut self.dropped_sync_pending) {
            self.inner.write_page(pid, &buf)?;
        }
        self.inner.sync()?;
        let count = self.inner.page_count()?;
        self.synced_baseline.clear();
        for pid in 0..count {
            let mut buf = [0u8; PAGE_SIZE];
            self.inner.read_page(pid, &mut buf)?;
            self.synced_baseline.insert(pid, buf);
        }
        Ok(())
    }
}

pub fn apply_truncated_wal_tail_to_file(
    wal_path: &Path,
    drop_tail_bytes: usize,
) -> Result<u64, ToonDbError> {
    let mut f = OpenOptions::new().read(true).write(true).open(wal_path)?;
    let len = f.metadata()?.len();
    let next_len = len.saturating_sub(drop_tail_bytes as u64);
    f.set_len(next_len)?;
    f.flush()?;
    f.sync_data()?;
    Ok(next_len)
}
