#![forbid(unsafe_code)]
//! 인메모리·파일 4KiB PageDevice 구현.

use crate::pager_buffer::DbFileHeader;
use crate::storage_traits::{PageDevice, PageId, ToonDbError, PAGE_SIZE};
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::Mutex;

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
