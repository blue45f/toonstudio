#![forbid(unsafe_code)]
//! 4KiB 고정 페이지 버퍼 풀(Clock 교체, Dirty 추적, 프리리스트 할당자, 인메모리/파일 PageDevice).

use crate::checksum_crypto::crc32_ieee;
use crate::storage_traits::{Lsn, PageDevice, PageId, ToonDbError, PAGE_SIZE};
use std::collections::{HashMap, HashSet};
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::Mutex;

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
        let expected_crc = u32::from_le_bytes([buf[48], buf[49], buf[50], buf[51]]);
        let actual_crc = crc32_ieee(&buf[0..48]);
        if expected_crc != actual_crc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        let page_size = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]);
        if page_size as usize != PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: format!("지원하지 않는 페이지 크기: {page_size}"),
            });
        }
        let has_ext = buf[52..88].iter().any(|&b| b != 0);
        let (timeline_id, checkpoint_seq, checkpoint_lsn) = if has_ext {
            let ext_expected = u32::from_le_bytes([buf[84], buf[85], buf[86], buf[87]]);
            let ext_actual = crc32_ieee(&buf[52..84]);
            if ext_expected != ext_actual {
                return Err(ToonDbError::ChecksumMismatch {
                    expected: ext_expected,
                    actual: ext_actual,
                });
            }
            let mut tid = [0u8; 16];
            tid.copy_from_slice(&buf[52..68]);
            (
                tid,
                u64::from_le_bytes([
                    buf[68], buf[69], buf[70], buf[71], buf[72], buf[73], buf[74], buf[75],
                ]),
                u64::from_le_bytes([
                    buf[76], buf[77], buf[78], buf[79], buf[80], buf[81], buf[82], buf[83],
                ]),
            )
        } else {
            ([0u8; 16], 0, 0)
        };
        Ok(Self {
            page_size,
            page_count: u32::from_le_bytes([buf[12], buf[13], buf[14], buf[15]]),
            free_list_head: u32::from_le_bytes([buf[16], buf[17], buf[18], buf[19]]),
            catalog_root_page: u32::from_le_bytes([buf[20], buf[21], buf[22], buf[23]]),
            next_txn_id: u64::from_le_bytes([
                buf[24], buf[25], buf[26], buf[27], buf[28], buf[29], buf[30], buf[31],
            ]),
            last_commit_ts: u64::from_le_bytes([
                buf[32], buf[33], buf[34], buf[35], buf[36], buf[37], buf[38], buf[39],
            ]),
            last_clock_ms: u64::from_le_bytes([
                buf[40], buf[41], buf[42], buf[43], buf[44], buf[45], buf[46], buf[47],
            ]),
            timeline_id,
            checkpoint_seq,
            checkpoint_lsn,
        })
    }
}
/// 인메모리 4KiB 블록 디바이스.
#[derive(Debug, Clone)]
pub struct InMemoryPageDevice {
    pages: Vec<[u8; PAGE_SIZE]>,
    sync_count: u64,
}

impl InMemoryPageDevice {
    pub fn new() -> Self {
        let header = DbFileHeader::default().encode_page();
        Self {
            pages: vec![header],
            sync_count: 0,
        }
    }

    pub fn sync_count(&self) -> u64 {
        self.sync_count
    }

    pub fn raw_pages(&self) -> &[[u8; PAGE_SIZE]] {
        &self.pages
    }
}

impl Default for InMemoryPageDevice {
    fn default() -> Self {
        Self::new()
    }
}
impl PageDevice for InMemoryPageDevice {
    fn page_count(&self) -> Result<u32, ToonDbError> {
        Ok(self.pages.len() as u32)
    }

    fn read_page(&self, page_id: PageId, buf: &mut [u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        let idx = page_id as usize;
        let page = self.pages.get(idx).ok_or(ToonDbError::PageOutOfBounds {
            page_id,
            page_count: self.pages.len() as u32,
        })?;
        buf.copy_from_slice(page);
        Ok(())
    }

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        let idx = page_id as usize;
        if idx >= self.pages.len() {
            return Err(ToonDbError::PageOutOfBounds {
                page_id,
                page_count: self.pages.len() as u32,
            });
        }
        self.pages[idx].copy_from_slice(buf);
        Ok(())
    }

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        let id = self.pages.len() as PageId;
        self.pages.push([0u8; PAGE_SIZE]);
        Ok(id)
    }

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError> {
        self.pages
            .resize(new_page_count.max(1) as usize, [0u8; PAGE_SIZE]);
        Ok(())
    }

    fn sync(&mut self) -> Result<(), ToonDbError> {
        self.sync_count += 1;
        Ok(())
    }
}
/// 파일 기반 4KiB 블록 디바이스 (`std::fs::File` + `sync_data`).
pub struct FilePageDevice {
    file: Mutex<File>,
    page_count: u32,
}

impl FilePageDevice {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, ToonDbError> {
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)?;
        let len = file.metadata()?.len();
        if len == 0 {
            let header = DbFileHeader::default().encode_page();
            file.write_all(&header)?;
            file.sync_data()?;
            return Ok(Self {
                file: Mutex::new(file),
                page_count: 1,
            });
        }
        if len % (PAGE_SIZE as u64) != 0 {
            return Err(ToonDbError::Corrupted {
                context: format!("파일 크기({len})가 4096바이트의 배수가 아닙니다"),
            });
        }
        let page_count = (len / (PAGE_SIZE as u64)) as u32;
        Ok(Self {
            file: Mutex::new(file),
            page_count: page_count.max(1),
        })
    }
}
impl PageDevice for FilePageDevice {
    fn page_count(&self) -> Result<u32, ToonDbError> {
        Ok(self.page_count)
    }

    fn read_page(&self, page_id: PageId, buf: &mut [u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        if page_id >= self.page_count {
            return Err(ToonDbError::PageOutOfBounds {
                page_id,
                page_count: self.page_count,
            });
        }
        let mut guard = self
            .file
            .lock()
            .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))?;
        guard.seek(SeekFrom::Start(u64::from(page_id) * PAGE_SIZE as u64))?;
        guard.read_exact(buf)?;
        Ok(())
    }

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        if page_id >= self.page_count {
            return Err(ToonDbError::PageOutOfBounds {
                page_id,
                page_count: self.page_count,
            });
        }
        let mut guard = self
            .file
            .lock()
            .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))?;
        guard.seek(SeekFrom::Start(u64::from(page_id) * PAGE_SIZE as u64))?;
        guard.write_all(buf)?;
        Ok(())
    }

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        let id = self.page_count;
        let zeros = [0u8; PAGE_SIZE];
        {
            let mut guard = self
                .file
                .lock()
                .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))?;
            guard.seek(SeekFrom::Start(u64::from(id) * PAGE_SIZE as u64))?;
            guard.write_all(&zeros)?;
        }
        self.page_count += 1;
        Ok(id)
    }

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError> {
        let target = new_page_count.max(1);
        let guard = self
            .file
            .lock()
            .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))?;
        guard.set_len(u64::from(target) * PAGE_SIZE as u64)?;
        self.page_count = target;
        Ok(())
    }

    fn sync(&mut self) -> Result<(), ToonDbError> {
        let guard = self
            .file
            .lock()
            .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))?;
        guard.sync_data()?;
        Ok(())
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

#[derive(Debug, Clone)]
struct BufferFrame {
    page_id: Option<PageId>,
    data: [u8; PAGE_SIZE],
    dirty: bool,
    pin_count: u32,
    referenced: bool,
}

impl BufferFrame {
    fn empty() -> Self {
        Self {
            page_id: None,
            data: [0u8; PAGE_SIZE],
            dirty: false,
            pin_count: 0,
            referenced: false,
        }
    }
}
#[derive(Debug, Clone)]
struct PagerUndoLog {
    prev_header: DbFileHeader,
    prev_freelist: Vec<PageId>,
    prev_device_page_count: u32,
    saved_pages: HashMap<PageId, Option<(bool, [u8; PAGE_SIZE])>>,
}

/// 4KiB 고정 페이지 버퍼 풀 + Clock 교체 + 프리리스트 할당자.
#[derive(Debug)]
pub struct PagerBufferPool<D: PageDevice> {
    device: D,
    frames: Vec<BufferFrame>,
    page_table: HashMap<PageId, usize>,
    clock_hand: usize,
    free_list_cache: Vec<PageId>,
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
            frames: vec![BufferFrame::empty(); cap],
            page_table: HashMap::with_capacity(cap),
            clock_hand: 0,
            free_list_cache: Vec::new(),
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
        let encoded = self.header.encode_page();
        self.write_page(0, &encoded)
    }

    pub fn stats(&self) -> PagerStats {
        let mut s = self.stats;
        s.cached_pages = self.page_table.len();
        s.dirty_pages = self
            .frames
            .iter()
            .filter(|f| f.page_id.is_some() && f.dirty)
            .count();
        s.free_pages_cached = self.free_list_cache.len();
        s
    }

    pub fn device(&self) -> &D {
        &self.device
    }

    pub fn device_mut(&mut self) -> &mut D {
        &mut self.device
    }

    pub fn dirty_page_ids(&self) -> Vec<PageId> {
        let mut ids: Vec<PageId> = self
            .frames
            .iter()
            .filter(|f| f.dirty)
            .filter_map(|f| f.page_id)
            .collect();
        ids.sort_unstable();
        ids
    }

    pub fn read_page(&mut self, page_id: PageId) -> Result<[u8; PAGE_SIZE], ToonDbError> {
        let frame_idx = self.fetch_frame(page_id)?;
        let data = self.frames[frame_idx].data;
        self.frames[frame_idx].pin_count = self.frames[frame_idx].pin_count.saturating_sub(1);
        Ok(data)
    }

    pub fn write_page(
        &mut self,
        page_id: PageId,
        data: &[u8; PAGE_SIZE],
    ) -> Result<(), ToonDbError> {
        let frame_idx = self.fetch_frame(page_id)?;
        let prev_dirty = self.frames[frame_idx].dirty;
        let prev_data = self.frames[frame_idx].data;
        self.record_undo_for_page(page_id, prev_dirty, prev_data);
        self.frames[frame_idx].data.copy_from_slice(data);
        self.frames[frame_idx].dirty = true;
        self.frames[frame_idx].referenced = true;
        self.frames[frame_idx].pin_count = self.frames[frame_idx].pin_count.saturating_sub(1);
        Ok(())
    }

    pub fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        let page_id = if let Some(reused) = self.free_list_cache.pop() {
            reused
        } else {
            let allocated = self.device.allocate_page()?;
            self.header.page_count = self.device.page_count()?;
            allocated
        };
        let zeros = [0u8; PAGE_SIZE];
        self.write_page(page_id, &zeros)?;
        Ok(page_id)
    }

    pub fn free_page(&mut self, page_id: PageId) -> Result<(), ToonDbError> {
        if page_id == 0 {
            return Err(ToonDbError::ConstraintViolation(
                "헤더 페이지(0)는 해제할 수 없습니다".into(),
            ));
        }
        if !self.free_list_cache.contains(&page_id) {
            self.free_list_cache.push(page_id);
        }
        Ok(())
    }
    pub fn pin_page(&mut self, page_id: PageId) -> Result<usize, ToonDbError> {
        self.fetch_frame(page_id)
    }

    pub fn unpin_page(&mut self, frame_idx: usize, is_dirty: bool) -> Result<(), ToonDbError> {
        let frame_cap = self.frames.len() as u32;
        let Some(frame) = self.frames.get(frame_idx) else {
            return Err(ToonDbError::PageOutOfBounds {
                page_id: frame_idx as u32,
                page_count: frame_cap,
            });
        };
        if is_dirty {
            if let Some(pid) = frame.page_id {
                let (prev_dirty, prev_data) = (frame.dirty, frame.data);
                self.record_undo_for_page(pid, prev_dirty, prev_data);
            }
        }
        let frame_mut = &mut self.frames[frame_idx];
        if is_dirty {
            frame_mut.dirty = true;
        }
        frame_mut.pin_count = frame_mut.pin_count.saturating_sub(1);
        Ok(())
    }

    pub fn frame_bytes(&self, frame_idx: usize) -> Option<&[u8; PAGE_SIZE]> {
        self.frames.get(frame_idx).map(|f| &f.data)
    }

    pub fn frame_bytes_mut(&mut self, frame_idx: usize) -> Option<&mut [u8; PAGE_SIZE]> {
        if let Some(frame) = self.frames.get(frame_idx) {
            if let Some(pid) = frame.page_id {
                let (prev_dirty, prev_data) = (frame.dirty, frame.data);
                self.record_undo_for_page(pid, prev_dirty, prev_data);
            }
        }
        self.frames.get_mut(frame_idx).map(|f| &mut f.data)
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
            self.frames[idx].data.copy_from_slice(data);
            self.frames[idx].dirty = false;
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
        self.load_freelist_from_disk()?;
        Ok(())
    }

    pub fn reset_cache_and_reload(&mut self) -> Result<(), ToonDbError> {
        self.frames
            .resize(self.stats.capacity_frames, BufferFrame::empty());
        for frame in &mut self.frames {
            *frame = BufferFrame::empty();
        }
        self.page_table.clear();
        self.clock_hand = 0;
        self.commit_undo = None;
        self.reload_header_from_page0()
    }

    pub(crate) fn begin_commit_undo(&mut self) -> Result<(), ToonDbError> {
        self.commit_undo = Some(PagerUndoLog {
            prev_header: self.header,
            prev_freelist: self.free_list_cache.clone(),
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
        for (pid, entry) in undo.saved_pages {
            match entry {
                None => {
                    if let Some(idx) = self.page_table.remove(&pid) {
                        self.frames[idx] = BufferFrame::empty();
                    }
                }
                Some((was_dirty, old_data)) => {
                    if let Some(&idx) = self.page_table.get(&pid) {
                        self.frames[idx].data = old_data;
                        self.frames[idx].dirty = was_dirty;
                    } else if was_dirty {
                        let idx = self.select_victim_frame()?;
                        self.frames[idx] = BufferFrame {
                            page_id: Some(pid),
                            data: old_data,
                            dirty: true,
                            pin_count: 0,
                            referenced: true,
                        };
                        self.page_table.insert(pid, idx);
                    }
                }
            }
        }
        self.device.truncate_pages(undo.prev_device_page_count)?;
        Ok(())
    }

    fn record_undo_for_page(
        &mut self,
        page_id: PageId,
        prev_dirty: bool,
        prev_data: [u8; PAGE_SIZE],
    ) {
        if let Some(ref mut undo) = self.commit_undo {
            undo.saved_pages.entry(page_id).or_insert_with(|| {
                if page_id >= undo.prev_device_page_count {
                    None
                } else {
                    Some((prev_dirty, prev_data))
                }
            });
        }
    }
}
impl<D: PageDevice> PagerBufferPool<D> {
    fn fetch_frame(&mut self, page_id: PageId) -> Result<usize, ToonDbError> {
        if let Some(&frame_idx) = self.page_table.get(&page_id) {
            self.stats.cache_hits += 1;
            self.frames[frame_idx].pin_count += 1;
            self.frames[frame_idx].referenced = true;
            return Ok(frame_idx);
        }
        self.stats.cache_misses += 1;
        let victim_idx = self.select_victim_frame()?;
        let mut page_buf = [0u8; PAGE_SIZE];
        self.device.read_page(page_id, &mut page_buf)?;
        self.frames[victim_idx] = BufferFrame {
            page_id: Some(page_id),
            data: page_buf,
            dirty: false,
            pin_count: 1,
            referenced: true,
        };
        self.page_table.insert(page_id, victim_idx);
        Ok(victim_idx)
    }

    fn select_victim_frame(&mut self) -> Result<usize, ToonDbError> {
        let len = self.frames.len();
        if let Some(empty_idx) = self.frames.iter().position(|f| f.page_id.is_none()) {
            return Ok(empty_idx);
        }
        for _ in 0..(len * 2) {
            let idx = self.clock_hand;
            self.clock_hand = (self.clock_hand + 1) % len;
            if self.frames[idx].pin_count > 0 || self.frames[idx].dirty {
                continue;
            }
            if self.frames[idx].referenced {
                self.frames[idx].referenced = false;
                continue;
            }
            self.evict_frame_at(idx)?;
            return Ok(idx);
        }
        if self.frames.iter().any(|f| f.dirty) {
            self.frames.push(BufferFrame::empty());
            return Ok(len);
        }
        Err(ToonDbError::PagePoolExhausted)
    }

    fn evict_frame_at(&mut self, idx: usize) -> Result<(), ToonDbError> {
        if self.frames[idx].dirty || self.frames[idx].pin_count > 0 {
            return Err(ToonDbError::PagePoolExhausted);
        }
        if let Some(old_id) = self.frames[idx].page_id {
            self.page_table.remove(&old_id);
            self.stats.evictions += 1;
        }
        self.frames[idx] = BufferFrame::empty();
        Ok(())
    }

    pub fn dirty_pages_snapshot(&self) -> Vec<(PageId, [u8; PAGE_SIZE])> {
        let mut out: Vec<(PageId, [u8; PAGE_SIZE])> = self
            .frames
            .iter()
            .filter(|f| f.dirty)
            .filter_map(|f| f.page_id.map(|id| (id, f.data)))
            .collect();
        out.sort_by_key(|(id, _)| *id);
        out
    }

    pub fn flush_all(&mut self) -> Result<usize, ToonDbError> {
        self.persist_freelist_to_disk()?;
        let mut flushed = 0usize;
        for frame in &mut self.frames {
            if let Some(page_id) = frame.page_id {
                if frame.dirty {
                    self.device.write_page(page_id, &frame.data)?;
                    frame.dirty = false;
                    flushed += 1;
                }
            }
        }
        self.device.sync()?;
        self.stats.flushes += flushed as u64;
        let cap = self.stats.capacity_frames;
        if self.frames.len() > cap && self.frames.iter().all(|f| f.pin_count == 0 && !f.dirty) {
            self.frames.truncate(cap);
            self.page_table.retain(|_, &mut idx| idx < cap);
            self.clock_hand = 0;
        }
        Ok(flushed)
    }

    pub fn persist_freelist_to_disk(&mut self) -> Result<(), ToonDbError> {
        if self.free_list_cache.is_empty() {
            if self.header.free_list_head != 0 {
                self.header.free_list_head = 0;
                let p0 = self.header.encode_page();
                self.write_page(0, &p0)?;
            }
            return Ok(());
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
        let p0 = self.header.encode_page();
        self.write_page(0, &p0)?;
        Ok(())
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
            let buf = self.read_page(cursor)?;
            let magic = u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]);
            if magic != FREELIST_TRUNK_MAGIC {
                return Err(ToonDbError::Corrupted {
                    context: format!("프리리스트 트렁크 매직 불일치: page_id={cursor}"),
                });
            }
            let next_trunk = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]);
            let count = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]) as usize;
            if count > MAX_FREELIST_IDS_PER_TRUNK {
                return Err(ToonDbError::Corrupted {
                    context: format!("프리리스트 항목 수 초과: {count}"),
                });
            }
            for i in 0..count {
                let off = 12 + i * 4;
                let id = u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]]);
                self.free_list_cache.push(id);
            }
            self.free_list_cache.push(cursor);
            cursor = next_trunk;
        }
        self.header.free_list_head = 0;
        Ok(())
    }
}
