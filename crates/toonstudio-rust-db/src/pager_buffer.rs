#![forbid(unsafe_code)]
//! 4KiB 고정 페이지 버퍼 풀(Clock 교체, Dirty 추적, 프리리스트 할당자, 인메모리/파일 PageDevice).

use crate::checksum_crypto::crc32_ieee;
use crate::storage_traits::{Lsn, PageDevice, PageId, ToonDbError, PAGE_SIZE};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[inline]
fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

#[inline]
fn read_u64_le(buf: &[u8], off: usize) -> u64 {
    u64::from_le_bytes([
        buf[off],
        buf[off + 1],
        buf[off + 2],
        buf[off + 3],
        buf[off + 4],
        buf[off + 5],
        buf[off + 6],
        buf[off + 7],
    ])
}

pub const DB_HEADER_MAGIC: &[u8; 8] = b"TSDB_HDR";
pub const FREELIST_TRUNK_MAGIC: u32 = 0x4652_4C54;
const MAX_FREELIST_IDS_PER_TRUNK: usize = (PAGE_SIZE - 12) / 4;

/// 파일 헤더 (Page 0) 메타데이터.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DbFileHeader {
    pub page_size: u32,
    pub page_count: u32,
    pub free_list_head: PageId,
    pub catalog_root_page: PageId,
    pub next_txn_id: u64,
    pub last_commit_ts: u64,
    pub last_clock_ms: u64,
    pub timeline_id: [u8; 16],
    pub checkpoint_seq: u64,
    pub checkpoint_lsn: Lsn,
}
impl Default for DbFileHeader {
    fn default() -> Self {
        Self {
            page_size: PAGE_SIZE as u32,
            page_count: 1,
            free_list_head: 0,
            catalog_root_page: 0,
            next_txn_id: 1,
            last_commit_ts: 0,
            last_clock_ms: 0,
            timeline_id: [0u8; 16],
            checkpoint_seq: 0,
            checkpoint_lsn: 0,
        }
    }
}

impl DbFileHeader {
    pub fn encode_page(&self) -> [u8; PAGE_SIZE] {
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..8].copy_from_slice(DB_HEADER_MAGIC);
        buf[8..12].copy_from_slice(&self.page_size.to_le_bytes());
        buf[12..16].copy_from_slice(&self.page_count.to_le_bytes());
        buf[16..20].copy_from_slice(&self.free_list_head.to_le_bytes());
        buf[20..24].copy_from_slice(&self.catalog_root_page.to_le_bytes());
        buf[24..32].copy_from_slice(&self.next_txn_id.to_le_bytes());
        buf[32..40].copy_from_slice(&self.last_commit_ts.to_le_bytes());
        buf[40..48].copy_from_slice(&self.last_clock_ms.to_le_bytes());
        let crc = crc32_ieee(&buf[0..48]);
        buf[48..52].copy_from_slice(&crc.to_le_bytes());
        buf[52..68].copy_from_slice(&self.timeline_id);
        buf[68..76].copy_from_slice(&self.checkpoint_seq.to_le_bytes());
        buf[76..84].copy_from_slice(&self.checkpoint_lsn.to_le_bytes());
        let ext_crc = crc32_ieee(&buf[52..84]);
        buf[84..88].copy_from_slice(&ext_crc.to_le_bytes());
        buf
    }

    pub fn decode_page(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        if &buf[0..8] != DB_HEADER_MAGIC {
            return Err(ToonDbError::Corrupted {
                context: "유효하지 않은 데이터베이스 헤더 매직".into(),
            });
        }
        let expected_crc = read_u32_le(buf, 48);
        let actual_crc = crc32_ieee(&buf[0..48]);
        if expected_crc != actual_crc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        let page_size = read_u32_le(buf, 8);
        if page_size as usize != PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: format!("지원하지 않는 페이지 크기: {page_size}"),
            });
        }
        let has_ext = buf[52..88].iter().any(|&b| b != 0);
        let (timeline_id, checkpoint_seq, checkpoint_lsn) = if has_ext {
            let ext_expected = read_u32_le(buf, 84);
            let ext_actual = crc32_ieee(&buf[52..84]);
            if ext_expected != ext_actual {
                return Err(ToonDbError::ChecksumMismatch {
                    expected: ext_expected,
                    actual: ext_actual,
                });
            }
            let mut tid = [0u8; 16];
            tid.copy_from_slice(&buf[52..68]);
            (tid, read_u64_le(buf, 68), read_u64_le(buf, 76))
        } else {
            ([0u8; 16], 0, 0)
        };
        Ok(Self {
            page_size,
            page_count: read_u32_le(buf, 12),
            free_list_head: read_u32_le(buf, 16),
            catalog_root_page: read_u32_le(buf, 20),
            next_txn_id: read_u64_le(buf, 24),
            last_commit_ts: read_u64_le(buf, 32),
            last_clock_ms: read_u64_le(buf, 40),
            timeline_id,
            checkpoint_seq,
            checkpoint_lsn,
        })
    }
}
/// 고정 크기 4KiB 페이지 프레임 풀 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PagerStats {
    pub capacity_frames: usize,
    pub cached_pages: usize,
    pub dirty_pages: usize,
    pub free_pages_cached: usize,
    pub cache_hits: u64,
    pub cache_misses: u64,
    pub evictions: u64,
    pub flushes: u64,
}

#[derive(Debug, Clone, Copy, Default)]
struct FrameMeta {
    page_id: Option<PageId>,
    dirty: bool,
    pin_count: u32,
    referenced: bool,
}

type SavedUndoPage = Option<(bool, Box<[u8; PAGE_SIZE]>)>;

#[derive(Debug, Clone)]
struct PagerUndoLog {
    prev_header: DbFileHeader,
    prev_freelist: Vec<PageId>,
    prev_freelist_dirty: bool,
    prev_txn_dirty_pages: BTreeSet<PageId>,
    prev_device_page_count: u32,
    saved_pages: HashMap<PageId, SavedUndoPage>,
}

/// 4KiB 고정 페이지 버퍼 풀 + 지연 프레임 할당 + O(1) 프리 스택 + O(D) 더티 셋.
#[derive(Debug)]
pub struct PagerBufferPool<D: PageDevice> {
    device: D,
    frames_meta: Vec<FrameMeta>,
    frames_data: Vec<Option<Box<[u8; PAGE_SIZE]>>>,
    free_frames: Vec<usize>,
    dirty_frames: BTreeMap<PageId, usize>,
    /// 마지막 WAL 동기화(또는 flush/reset) 이후 현재 트랜잭션이 변경한 페이지만 추적한다.
    txn_dirty_pages: BTreeSet<PageId>,
    page_table: HashMap<PageId, usize>,
    clock_hand: usize,
    free_list_cache: Vec<PageId>,
    free_list_set: HashSet<PageId>,
    freelist_dirty: bool,
    header: DbFileHeader,
    stats: PagerStats,
    commit_undo: Option<PagerUndoLog>,
}

impl<D: PageDevice> PagerBufferPool<D> {
    pub fn new(device: D, capacity_frames: usize) -> Result<Self, ToonDbError> {
        let cap = capacity_frames.max(4);
        let mut page0 = [0u8; PAGE_SIZE];
        device.read_page(0, &mut page0)?;
        let header = DbFileHeader::decode_page(&page0)?;
        let mut pool = Self {
            device,
            frames_meta: vec![FrameMeta::default(); cap],
            frames_data: (0..cap).map(|_| None).collect(),
            free_frames: (0..cap).rev().collect(),
            dirty_frames: BTreeMap::new(),
            txn_dirty_pages: BTreeSet::new(),
            page_table: HashMap::with_capacity(cap.min(256)),
            clock_hand: 0,
            free_list_cache: Vec::new(),
            free_list_set: HashSet::new(),
            freelist_dirty: false,
            header,
            stats: PagerStats {
                capacity_frames: cap,
                ..PagerStats::default()
            },
            commit_undo: None,
        };
        pool.load_freelist_from_disk()?;
        Ok(pool)
    }
}
impl<D: PageDevice> PagerBufferPool<D> {
    pub fn header(&self) -> DbFileHeader {
        self.header
    }

    pub fn set_header(&mut self, header: DbFileHeader) -> Result<(), ToonDbError> {
        self.header = header;
        self.write_page(0, &self.header.encode_page())
    }

    pub fn stats(&self) -> PagerStats {
        PagerStats {
            cached_pages: self.page_table.len(),
            dirty_pages: self.dirty_frames.len(),
            free_pages_cached: self.free_list_cache.len(),
            ..self.stats
        }
    }

    pub fn allocated_frame_buffers(&self) -> usize {
        self.frames_data.iter().filter(|d| d.is_some()).count()
    }
    pub fn device(&self) -> &D {
        &self.device
    }
    pub fn device_mut(&mut self) -> &mut D {
        &mut self.device
    }
    pub fn dirty_page_ids(&self) -> Vec<PageId> {
        self.dirty_frames.keys().copied().collect()
    }

    pub fn txn_dirty_page_count(&self) -> usize {
        self.txn_dirty_pages.len()
    }

    /// 마지막 WAL 동기화 이후 변경된 페이지만 0-복사 참조로 순회한다.
    pub fn for_each_txn_dirty_page(
        &self,
        mut f: impl FnMut(PageId, &[u8; PAGE_SIZE]) -> Result<(), ToonDbError>,
    ) -> Result<(), ToonDbError> {
        for &page_id in &self.txn_dirty_pages {
            if let Some(&idx) = self.dirty_frames.get(&page_id) {
                if let Some(buf) = self.frames_data[idx].as_deref() {
                    f(page_id, buf)?;
                }
            }
        }
        Ok(())
    }

    pub fn clear_txn_dirty_pages(&mut self) {
        self.txn_dirty_pages.clear();
    }

    pub fn with_page<R>(
        &mut self,
        page_id: PageId,
        f: impl FnOnce(&[u8; PAGE_SIZE]) -> Result<R, ToonDbError>,
    ) -> Result<R, ToonDbError> {
        let frame_idx = self.fetch_frame(page_id)?;
        let res = match self.frames_data[frame_idx].as_deref() {
            Some(buf) => f(buf),
            None => Err(ToonDbError::Corrupted {
                context: format!("버퍼 프레임 데이터 누락: frame={frame_idx}, page_id={page_id}"),
            }),
        };
        self.frames_meta[frame_idx].pin_count =
            self.frames_meta[frame_idx].pin_count.saturating_sub(1);
        res
    }

    pub fn read_page(&mut self, page_id: PageId) -> Result<[u8; PAGE_SIZE], ToonDbError> {
        self.with_page(page_id, |buf| Ok(*buf))
    }

    pub fn write_page(
        &mut self,
        page_id: PageId,
        data: &[u8; PAGE_SIZE],
    ) -> Result<(), ToonDbError> {
        let frame_idx = self.fetch_frame(page_id)?;
        self.record_undo_from_frame(page_id, frame_idx);
        let slot = self.frames_data[frame_idx].get_or_insert_with(|| Box::new([0u8; PAGE_SIZE]));
        slot.copy_from_slice(data);
        self.frames_meta[frame_idx].dirty = true;
        self.dirty_frames.insert(page_id, frame_idx);
        self.txn_dirty_pages.insert(page_id);
        self.frames_meta[frame_idx].referenced = true;
        self.frames_meta[frame_idx].pin_count =
            self.frames_meta[frame_idx].pin_count.saturating_sub(1);
        Ok(())
    }

    pub fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        let (page_id, from_freelist) = if let Some(reused) = self.free_list_cache.pop() {
            self.free_list_set.remove(&reused);
            self.freelist_dirty = true;
            (reused, true)
        } else {
            let allocated = self.device.allocate_page()?;
            self.header.page_count = self.device.page_count()?;
            (allocated, false)
        };
        if let Err(err) = self.allocate_zeroed_frame(page_id) {
            if from_freelist && self.commit_undo.is_none() && self.free_list_set.insert(page_id) {
                self.free_list_cache.push(page_id);
                self.freelist_dirty = true;
            }
            return Err(err);
        }
        Ok(page_id)
    }

    fn allocate_zeroed_frame(&mut self, page_id: PageId) -> Result<(), ToonDbError> {
        if let Some(&frame_idx) = self.page_table.get(&page_id) {
            self.record_undo_from_frame(page_id, frame_idx);
            let slot =
                self.frames_data[frame_idx].get_or_insert_with(|| Box::new([0u8; PAGE_SIZE]));
            slot.fill(0);
            self.frames_meta[frame_idx].dirty = true;
            self.frames_meta[frame_idx].referenced = true;
            self.dirty_frames.insert(page_id, frame_idx);
            self.txn_dirty_pages.insert(page_id);
            return Ok(());
        }
        let victim_idx = self.select_victim_frame()?;
        let need_undo_read = self
            .commit_undo
            .as_ref()
            .is_some_and(|undo| page_id < undo.prev_device_page_count && !undo.saved_pages.contains_key(&page_id));
        if need_undo_read {
            let mut old_data = Box::new([0u8; PAGE_SIZE]);
            if let Err(err) = self.device.read_page(page_id, &mut old_data) {
                self.frames_meta[victim_idx] = FrameMeta::default();
                self.free_frames.push(victim_idx);
                return Err(err);
            }
            if let Some(ref mut undo) = self.commit_undo {
                undo.saved_pages.insert(page_id, Some((false, old_data)));
            }
        } else if let Some(ref mut undo) = self.commit_undo {
            undo.saved_pages.entry(page_id).or_insert(None);
        }
        match self.frames_data[victim_idx].as_deref_mut() {
            Some(buf) => buf.fill(0),
            None => self.frames_data[victim_idx] = Some(Box::new([0u8; PAGE_SIZE])),
        }
        self.frames_meta[victim_idx] = FrameMeta {
            page_id: Some(page_id),
            dirty: true,
            pin_count: 0,
            referenced: true,
        };
        self.page_table.insert(page_id, victim_idx);
        self.dirty_frames.insert(page_id, victim_idx);
        self.txn_dirty_pages.insert(page_id);
        Ok(())
    }

    pub fn free_page(&mut self, page_id: PageId) -> Result<(), ToonDbError> {
        if page_id == 0 {
            return Err(ToonDbError::ConstraintViolation(
                "헤더 페이지(0)는 해제할 수 없습니다".into(),
            ));
        }
        if self.free_list_set.insert(page_id) {
            self.free_list_cache.push(page_id);
            self.freelist_dirty = true;
        }
        Ok(())
    }
    pub fn pin_page(&mut self, page_id: PageId) -> Result<usize, ToonDbError> {
        self.fetch_frame(page_id)
    }

    pub fn unpin_page(&mut self, frame_idx: usize, is_dirty: bool) -> Result<(), ToonDbError> {
        let frame_cap = self.frames_meta.len() as u32;
        let Some(meta) = self.frames_meta.get(frame_idx).copied() else {
            return Err(ToonDbError::PageOutOfBounds {
                page_id: frame_idx as u32,
                page_count: frame_cap,
            });
        };
        if is_dirty {
            if let Some(pid) = meta.page_id {
                self.record_undo_from_frame(pid, frame_idx);
                self.dirty_frames.insert(pid, frame_idx);
                self.txn_dirty_pages.insert(pid);
            }
            self.frames_meta[frame_idx].dirty = true;
        }
        self.frames_meta[frame_idx].pin_count =
            self.frames_meta[frame_idx].pin_count.saturating_sub(1);
        Ok(())
    }

    pub fn frame_bytes(&self, frame_idx: usize) -> Option<&[u8; PAGE_SIZE]> {
        self.frames_data.get(frame_idx).and_then(|d| d.as_deref())
    }

    pub fn frame_bytes_mut(&mut self, frame_idx: usize) -> Option<&mut [u8; PAGE_SIZE]> {
        if let Some(pid) = self.frames_meta.get(frame_idx).and_then(|m| m.page_id) {
            self.record_undo_from_frame(pid, frame_idx);
        }
        self.frames_data
            .get_mut(frame_idx)
            .and_then(|d| d.as_deref_mut())
    }

    pub fn apply_recovered_page(
        &mut self,
        page_id: PageId,
        data: &[u8; PAGE_SIZE],
    ) -> Result<(), ToonDbError> {
        while self.device.page_count()? <= page_id {
            self.device.allocate_page()?;
        }
        self.device.write_page(page_id, data)?;
        if let Some(&idx) = self.page_table.get(&page_id) {
            let slot = self.frames_data[idx].get_or_insert_with(|| Box::new([0u8; PAGE_SIZE]));
            slot.copy_from_slice(data);
            self.frames_meta[idx].dirty = false;
            self.dirty_frames.remove(&page_id);
            self.txn_dirty_pages.remove(&page_id);
        }
        Ok(())
    }

    pub fn finish_wal_recovery(&mut self) -> Result<(), ToonDbError> {
        self.device.sync()?;
        self.reset_cache_and_reload()
    }

    pub fn reload_header_from_page0(&mut self) -> Result<(), ToonDbError> {
        let page0 = self.read_page(0)?;
        self.header = DbFileHeader::decode_page(&page0)?;
        self.free_list_cache.clear();
        self.free_list_set.clear();
        self.freelist_dirty = false;
        self.load_freelist_from_disk()?;
        Ok(())
    }

    pub fn reset_cache_and_reload(&mut self) -> Result<(), ToonDbError> {
        let cap = self.stats.capacity_frames;
        self.frames_meta.clear();
        self.frames_meta.resize(cap, FrameMeta::default());
        self.frames_data = (0..cap).map(|_| None).collect();
        self.free_frames = (0..cap).rev().collect();
        self.dirty_frames.clear();
        self.txn_dirty_pages.clear();
        self.page_table.clear();
        self.clock_hand = 0;
        self.freelist_dirty = false;
        self.commit_undo = None;
        self.reload_header_from_page0()
    }

    pub(crate) fn begin_commit_undo(&mut self) -> Result<(), ToonDbError> {
        self.commit_undo = Some(PagerUndoLog {
            prev_header: self.header,
            prev_freelist: self.free_list_cache.clone(),
            prev_freelist_dirty: self.freelist_dirty,
            prev_txn_dirty_pages: self.txn_dirty_pages.clone(),
            prev_device_page_count: self.device.page_count()?,
            saved_pages: HashMap::new(),
        });
        Ok(())
    }

    pub(crate) fn finish_commit_undo(&mut self) {
        self.commit_undo = None;
    }

    pub(crate) fn rollback_commit_undo(&mut self) -> Result<(), ToonDbError> {
        let Some(undo) = self.commit_undo.take() else {
            return Ok(());
        };
        self.header = undo.prev_header;
        self.free_list_cache = undo.prev_freelist;
        self.free_list_set = self.free_list_cache.iter().copied().collect();
        self.freelist_dirty = undo.prev_freelist_dirty;
        self.txn_dirty_pages = undo.prev_txn_dirty_pages;
        for (pid, entry) in undo.saved_pages {
            match entry {
                None => {
                    if let Some(idx) = self.page_table.remove(&pid) {
                        self.dirty_frames.remove(&pid);
                        self.frames_meta[idx] = FrameMeta::default();
                        self.free_frames.push(idx);
                    }
                }
                Some((was_dirty, old_data)) => {
                    if let Some(&idx) = self.page_table.get(&pid) {
                        self.frames_data[idx] = Some(old_data);
                        self.frames_meta[idx].dirty = was_dirty;
                        if was_dirty {
                            self.dirty_frames.insert(pid, idx);
                        } else {
                            self.dirty_frames.remove(&pid);
                        }
                    } else if was_dirty {
                        let idx = self.select_victim_frame()?;
                        self.frames_data[idx] = Some(old_data);
                        self.frames_meta[idx] = FrameMeta {
                            page_id: Some(pid),
                            dirty: true,
                            pin_count: 0,
                            referenced: true,
                        };
                        self.page_table.insert(pid, idx);
                        self.dirty_frames.insert(pid, idx);
                    }
                }
            }
        }
        self.device.truncate_pages(undo.prev_device_page_count)?;
        Ok(())
    }

    fn record_undo_from_frame(&mut self, page_id: PageId, frame_idx: usize) {
        let Some(ref mut undo) = self.commit_undo else {
            return;
        };
        if undo.saved_pages.contains_key(&page_id) {
            return;
        }
        let val = if page_id >= undo.prev_device_page_count {
            None
        } else {
            let prev_dirty = self.frames_meta[frame_idx].dirty;
            let prev_data = self.frames_data[frame_idx]
                .as_deref()
                .map(|b| Box::new(*b))
                .unwrap_or_else(|| Box::new([0u8; PAGE_SIZE]));
            Some((prev_dirty, prev_data))
        };
        undo.saved_pages.insert(page_id, val);
    }
}
impl<D: PageDevice> PagerBufferPool<D> {
    fn fetch_frame(&mut self, page_id: PageId) -> Result<usize, ToonDbError> {
        if let Some(&frame_idx) = self.page_table.get(&page_id) {
            self.stats.cache_hits += 1;
            self.frames_meta[frame_idx].pin_count += 1;
            self.frames_meta[frame_idx].referenced = true;
            return Ok(frame_idx);
        }
        self.stats.cache_misses += 1;
        let victim_idx = self.select_victim_frame()?;
        let slot = self.frames_data[victim_idx].get_or_insert_with(|| Box::new([0u8; PAGE_SIZE]));
        if let Err(err) = self.device.read_page(page_id, slot) {
            self.frames_meta[victim_idx] = FrameMeta::default();
            self.free_frames.push(victim_idx);
            return Err(err);
        }
        self.frames_meta[victim_idx] = FrameMeta {
            page_id: Some(page_id),
            dirty: false,
            pin_count: 1,
            referenced: true,
        };
        self.page_table.insert(page_id, victim_idx);
        Ok(victim_idx)
    }

    fn select_victim_frame(&mut self) -> Result<usize, ToonDbError> {
        if let Some(empty_idx) = self.free_frames.pop() {
            return Ok(empty_idx);
        }
        let len = self.frames_meta.len();
        for _ in 0..(len * 2) {
            let idx = self.clock_hand;
            self.clock_hand = (self.clock_hand + 1) % len;
            let meta = &mut self.frames_meta[idx];
            if meta.pin_count > 0 || meta.dirty {
                continue;
            }
            if meta.referenced {
                meta.referenced = false;
                continue;
            }
            self.evict_frame_at(idx)?;
            return Ok(idx);
        }
        if !self.dirty_frames.is_empty() {
            self.frames_meta.push(FrameMeta::default());
            self.frames_data.push(None);
            return Ok(len);
        }
        Err(ToonDbError::PagePoolExhausted)
    }

    fn evict_frame_at(&mut self, idx: usize) -> Result<(), ToonDbError> {
        if self.frames_meta[idx].dirty || self.frames_meta[idx].pin_count > 0 {
            return Err(ToonDbError::PagePoolExhausted);
        }
        if let Some(old_id) = self.frames_meta[idx].page_id {
            self.page_table.remove(&old_id);
            self.dirty_frames.remove(&old_id);
            self.stats.evictions += 1;
        }
        self.frames_meta[idx] = FrameMeta::default();
        Ok(())
    }

    pub fn dirty_pages_snapshot(&self) -> Vec<(PageId, [u8; PAGE_SIZE])> {
        let mut out = Vec::with_capacity(self.dirty_frames.len());
        for (&page_id, &idx) in &self.dirty_frames {
            if let Some(buf) = self.frames_data[idx].as_deref() {
                out.push((page_id, *buf));
            }
        }
        out
    }

    pub fn flush_all(&mut self) -> Result<usize, ToonDbError> {
        self.persist_freelist_to_disk()?;
        let dirty_list: Vec<(PageId, usize)> =
            self.dirty_frames.iter().map(|(&p, &i)| (p, i)).collect();
        let mut flushed = 0usize;
        for (page_id, idx) in dirty_list {
            if let Some(buf) = self.frames_data[idx].as_deref() {
                self.device.write_page(page_id, buf)?;
            }
            self.frames_meta[idx].dirty = false;
            self.dirty_frames.remove(&page_id);
            flushed += 1;
        }
        self.device.sync()?;
        self.txn_dirty_pages.clear();
        self.stats.flushes += flushed as u64;
        let cap = self.stats.capacity_frames;
        if self.frames_meta.len() > cap
            && self.dirty_frames.is_empty()
            && self.frames_meta.iter().all(|f| f.pin_count == 0)
        {
            self.frames_meta.truncate(cap);
            self.frames_meta.shrink_to(cap);
            self.frames_data.truncate(cap);
            self.frames_data.shrink_to(cap);
            let before_cached = self.page_table.len();
            self.page_table.retain(|_, &mut idx| idx < cap);
            self.stats.evictions += before_cached.saturating_sub(self.page_table.len()) as u64;
            self.page_table.shrink_to(cap.min(256));
            self.free_frames.retain(|&idx| idx < cap);
            self.free_frames.shrink_to(cap);
            self.clock_hand = 0;
        }
        Ok(flushed)
    }

    /// 변경된 프리리스트 트렁크만 기록하고 Page 0 헤더 갱신 필요 여부를 반환한다.
    pub(crate) fn persist_freelist_trunks_if_dirty(&mut self) -> Result<bool, ToonDbError> {
        if !self.freelist_dirty {
            return Ok(false);
        }
        if self.free_list_cache.is_empty() {
            let changed = self.header.free_list_head != 0;
            self.header.free_list_head = 0;
            self.freelist_dirty = false;
            return Ok(changed);
        }
        let mut remaining = self.free_list_cache.clone();
        let mut next_trunk = 0u32;
        while let Some(trunk_id) = remaining.pop() {
            let take = remaining.len().min(MAX_FREELIST_IDS_PER_TRUNK);
            let start = remaining.len() - take;
            let ids: Vec<PageId> = remaining.drain(start..).collect();
            let mut buf = [0u8; PAGE_SIZE];
            buf[0..4].copy_from_slice(&FREELIST_TRUNK_MAGIC.to_le_bytes());
            buf[4..8].copy_from_slice(&next_trunk.to_le_bytes());
            buf[8..12].copy_from_slice(&(ids.len() as u32).to_le_bytes());
            for (i, &id) in ids.iter().enumerate() {
                let off = 12 + i * 4;
                buf[off..off + 4].copy_from_slice(&id.to_le_bytes());
            }
            self.write_page(trunk_id, &buf)?;
            next_trunk = trunk_id;
        }
        self.header.free_list_head = next_trunk;
        self.freelist_dirty = false;
        Ok(true)
    }

    pub fn persist_freelist_to_disk(&mut self) -> Result<(), ToonDbError> {
        if !self.persist_freelist_trunks_if_dirty()? {
            return Ok(());
        }
        let p0 = self.header.encode_page();
        self.write_page(0, &p0)?;
        Ok(())
    }

    pub fn is_freelist_dirty(&self) -> bool {
        self.freelist_dirty
    }
    fn load_freelist_from_disk(&mut self) -> Result<(), ToonDbError> {
        let mut cursor = self.header.free_list_head;
        let mut visited = HashSet::new();
        while cursor != 0 {
            if !visited.insert(cursor) {
                return Err(ToonDbError::Corrupted {
                    context: "프리리스트 순환 참조가 감지되었습니다".into(),
                });
            }
            let (next_trunk, ids) = self.with_page(cursor, |buf| {
                if read_u32_le(buf, 0) != FREELIST_TRUNK_MAGIC {
                    return Err(ToonDbError::Corrupted {
                        context: format!("프리리스트 트렁크 매직 불일치: page_id={cursor}"),
                    });
                }
                let next_trunk = read_u32_le(buf, 4);
                let count = read_u32_le(buf, 8) as usize;
                if count > MAX_FREELIST_IDS_PER_TRUNK {
                    return Err(ToonDbError::Corrupted {
                        context: format!("프리리스트 항목 수 초과: {count}"),
                    });
                }
                let mut ids = Vec::with_capacity(count);
                for i in 0..count {
                    ids.push(read_u32_le(buf, 12 + i * 4));
                }
                Ok((next_trunk, ids))
            })?;
            for id in ids {
                if self.free_list_set.insert(id) {
                    self.free_list_cache.push(id);
                }
            }
            if self.free_list_set.insert(cursor) {
                self.free_list_cache.push(cursor);
            }
            cursor = next_trunk;
        }
        self.header.free_list_head = 0;
        self.freelist_dirty = !self.free_list_cache.is_empty();
        Ok(())
    }
}

pub use crate::pager_page_device::{FilePageDevice, InMemoryPageDevice};
