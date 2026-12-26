#![forbid(unsafe_code)]
//! 인메모리·파일 4KiB PageDevice 구현.

use crate::checksum_crypto::crc32_ieee;
use crate::storage_traits::{Lsn, PageDevice, PageId, ToonDbError, PAGE_SIZE};
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::Mutex;

#[inline]
pub(crate) fn read_u32_le(buf: &[u8], off: usize) -> u32 {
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

/// 인메모리 4KiB 블록 디바이스.
#[derive(Debug, Clone)]
pub struct InMemoryPageDevice {
    pages: Vec<[u8; PAGE_SIZE]>,
    sync_count: u64,
}

impl InMemoryPageDevice {
    pub fn new() -> Self {
        Self {
            pages: vec![DbFileHeader::default().encode_page()],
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
        let page = self
            .pages
            .get(page_id as usize)
            .ok_or(ToonDbError::PageOutOfBounds {
                page_id,
                page_count: self.pages.len() as u32,
            })?;
        buf.copy_from_slice(page);
        Ok(())
    }

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        let len = self.pages.len();
        let slot = self
            .pages
            .get_mut(page_id as usize)
            .ok_or(ToonDbError::PageOutOfBounds {
                page_id,
                page_count: len as u32,
            })?;
        slot.copy_from_slice(buf);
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
impl FilePageDevice {
    fn lock_file(&self) -> Result<std::sync::MutexGuard<'_, File>, ToonDbError> {
        self.file
            .lock()
            .map_err(|_| ToonDbError::Io("파일 디바이스 잠금이 손상되었습니다".into()))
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
        let mut guard = self.lock_file()?;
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
        let mut guard = self.lock_file()?;
        guard.seek(SeekFrom::Start(u64::from(page_id) * PAGE_SIZE as u64))?;
        guard.write_all(buf)?;
        Ok(())
    }

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        let id = self.page_count;
        let mut guard = self.lock_file()?;
        guard.seek(SeekFrom::Start(u64::from(id) * PAGE_SIZE as u64))?;
        guard.write_all(&[0u8; PAGE_SIZE])?;
        drop(guard);
        self.page_count += 1;
        Ok(id)
    }

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError> {
        let target = new_page_count.max(1);
        self.lock_file()?
            .set_len(u64::from(target) * PAGE_SIZE as u64)?;
        self.page_count = target;
        Ok(())
    }

    fn sync(&mut self) -> Result<(), ToonDbError> {
        self.lock_file()?.sync_data()?;
        Ok(())
    }
}
