#![forbid(unsafe_code)]
//! `TSWAL` CRC32 검증 Write-Ahead Log, group-commit(`sync_data`), 부분 프레임 복구 및 체크포인트.

use crate::pager_buffer::PagerBufferPool;
use crate::storage_traits::{
    Lsn, PageDevice, PageId, ToonDbError, TxnId, WalCommittedTxn, WalJournalStore, PAGE_SIZE,
};
use crate::wal_frame_codec::{
    encode_raw_wal_frame, parse_wal_frames, WalHeader, MAX_WAL_PAYLOAD,
};
pub(crate) use crate::wal_frame_codec::parse_wal_frames as parse_wal_frames_for_shipper;
use std::collections::BTreeMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

pub const WAL_MAGIC: &[u8; 8] = b"TSWAL_DB";
pub const WAL_FRAME_MAGIC: u32 = 0x5741_4C46;
pub const WAL_HEADER_SIZE: usize = 32;
pub const WAL_FRAME_HEADER_SIZE: usize = 32;
pub const WAL_FRAME_TRAILER_SIZE: usize = 4;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WalFrameKind {
    PageImage = 1,
    Commit = 2,
    Rollback = 3,
    Checkpoint = 4,
}
impl WalFrameKind {
    pub(crate) fn from_u8(raw: u8) -> Result<Self, ToonDbError> {
        match raw {
            1 => Ok(Self::PageImage),
            2 => Ok(Self::Commit),
            3 => Ok(Self::Rollback),
            4 => Ok(Self::Checkpoint),
            _ => Err(ToonDbError::Corrupted {
                context: format!("알 수 없는 WAL 프레임 종류: {raw}"),
            }),
        }
    }
}

/// WAL 복구 결과 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct WalRecoveryStats {
    pub replayed_txns: u64,
    pub replayed_pages: u64,
    pub discarded_uncommitted_txns: u64,
    pub truncated_tail_bytes: usize,
    pub highest_lsn: Lsn,
    pub checkpoint_seq: u64,
}

/// WAL 런타임 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct WalStats {
    pub current_lsn: Lsn,
    pub checkpoint_seq: u64,
    pub pending_frames: usize,
    pub sync_count: u64,
}

fn generate_wal_frame_seed() -> u64 {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEED_SEQ: AtomicU64 = AtomicU64::new(1);
    let seq = SEED_SEQ.fetch_add(1, Ordering::Relaxed);
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u64(seq);
    hasher.finish()
}
#[derive(Debug)]
enum WalBackend {
    Memory(Vec<u8>),
    File { file: File, path: PathBuf },
}

/// 증분 WAL 테일 읽기 커서 (체크포인트 세대·시드·마지막 검증 오프셋 추적).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct WalReadCursor {
    pub checkpoint_seq: u64,
    pub frame_seed: u64,
    pub shipped_offset: u64,
    pub shipped_lsn: Lsn,
}

/// 락 외부 파싱·압축·해싱을 위한 WAL 원시 바이트 슬라이스.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawWalTailSlice {
    pub checkpoint_seq: u64,
    pub frame_seed: u64,
    pub start_offset: u64,
    pub end_offset: u64,
    pub raw_bytes: Vec<u8>,
    pub rotated_or_reset: bool,
}

/// WAL 세그먼트 적재용 복호화된 WAL 프레임.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalDecodedFrame {
    pub kind: WalFrameKind,
    pub lsn: Lsn,
    pub txn_id: TxnId,
    pub page_id: PageId,
    pub payload: Vec<u8>,
}

/// CRC32 검증 Write-Ahead Log 저장소.
#[derive(Debug)]
pub struct WalJournal {
    backend: WalBackend,
    header: WalHeader,
    current_lsn: Lsn,
    shipped_retention_lsn: Option<Lsn>,
    pending_buf: Vec<u8>,
    pending_frame_count: usize,
    sync_count: u64,
    valid_bytes_len: u64,
    open_txn_first_offsets: BTreeMap<TxnId, u64>,
    pending_frame_meta: Vec<(TxnId, WalFrameKind, usize)>,
}

impl WalJournal {
    pub fn open_in_memory() -> Result<Self, ToonDbError> {
        let header = WalHeader {
            page_size: PAGE_SIZE as u32,
            checkpoint_seq: 1,
            frame_seed: generate_wal_frame_seed(),
        };
        let buf = header.encode().to_vec();
        let valid_bytes_len = buf.len() as u64;
        Ok(Self {
            backend: WalBackend::Memory(buf),
            header,
            current_lsn: 0,
            shipped_retention_lsn: None,
            pending_buf: Vec::new(),
            pending_frame_count: 0,
            sync_count: 0,
            valid_bytes_len,
            open_txn_first_offsets: BTreeMap::new(),
            pending_frame_meta: Vec::new(),
        })
    }

    pub fn open_file(path: impl AsRef<Path>) -> Result<Self, ToonDbError> {
        Self::open_file_with_lsn_floor(path, 0)
    }

    pub fn open_file_with_lsn_floor(
        path: impl AsRef<Path>,
        lsn_floor: Lsn,
    ) -> Result<Self, ToonDbError> {
        let path_buf = path.as_ref().to_path_buf();
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&path_buf)?;
        let len = file.metadata()?.len();
        if len < WAL_HEADER_SIZE as u64 {
            let header = WalHeader {
                page_size: PAGE_SIZE as u32,
                checkpoint_seq: 1,
                frame_seed: generate_wal_frame_seed(),
            };
            file.set_len(0)?;
            file.seek(SeekFrom::Start(0))?;
            file.write_all(&header.encode())?;
            file.sync_data()?;
            return Ok(Self {
                backend: WalBackend::File {
                    file,
                    path: path_buf,
                },
                header,
                current_lsn: lsn_floor,
                shipped_retention_lsn: None,
                pending_buf: Vec::new(),
                pending_frame_count: 0,
                sync_count: 1,
                valid_bytes_len: WAL_HEADER_SIZE as u64,
                open_txn_first_offsets: BTreeMap::new(),
                pending_frame_meta: Vec::new(),
            });
        }
        let mut raw = Vec::with_capacity(len as usize);
        file.seek(SeekFrom::Start(0))?;
        file.read_to_end(&mut raw)?;
        let header = WalHeader::decode(&raw[0..WAL_HEADER_SIZE])?;
        let parsed = parse_wal_frames(&raw[WAL_HEADER_SIZE..], header.frame_seed);
        let open_txn_first_offsets = parsed
            .open_txn_first_offsets
            .into_iter()
            .map(|(tid, rel)| (tid, WAL_HEADER_SIZE as u64 + rel as u64))
            .collect();
        let seeded_lsn = parsed.highest_lsn.max(lsn_floor);
        Ok(Self {
            backend: WalBackend::File {
                file,
                path: path_buf,
            },
            header,
            current_lsn: seeded_lsn,
            shipped_retention_lsn: None,
            pending_buf: Vec::new(),
            pending_frame_count: 0,
            sync_count: 0,
            valid_bytes_len: (WAL_HEADER_SIZE + parsed.valid_offset) as u64,
            open_txn_first_offsets,
            pending_frame_meta: Vec::new(),
        })
    }
}
impl WalJournal {
    pub fn seed_lsn_floor(&mut self, floor_lsn: Lsn) {
        self.current_lsn = self.current_lsn.max(floor_lsn);
    }

    pub fn set_shipped_retention_lsn(&mut self, shipped_lsn: Option<Lsn>) {
        self.shipped_retention_lsn = shipped_lsn;
    }

    pub fn shipped_retention_lsn(&self) -> Option<Lsn> {
        self.shipped_retention_lsn
    }

    pub fn wal_path(&self) -> Option<&Path> {
        match &self.backend {
            WalBackend::Memory(_) => None,
            WalBackend::File { path, .. } => Some(path.as_path()),
        }
    }

    pub fn frame_seed(&self) -> u64 {
        self.header.frame_seed
    }

    pub fn stats(&self) -> WalStats {
        WalStats {
            current_lsn: self.current_lsn,
            checkpoint_seq: self.header.checkpoint_seq,
            pending_frames: self.pending_frame_count,
            sync_count: self.sync_count,
        }
    }

    /// `start_offset` 이후의 원시 WAL 바이트만 증분 조회한다.
    /// - 변경 없음(`start_offset == valid_bytes_len` 및 체크포인트 세대 일치): O(1) 0-syscall.
    /// - 미커밋 프레임이 `start_offset` 앞에 남아 있으면 해당 프레임 시작 오프셋으로 보정한다.
    /// - 체크포인트 회전·범위 이탈 시 `WAL_HEADER_SIZE`(32)부터 전체 폴백한다.
    pub fn read_raw_tail_from(
        &mut self,
        expected_checkpoint_seq: u64,
        start_offset: u64,
    ) -> Result<RawWalTailSlice, ToonDbError> {
        let hdr_len = WAL_HEADER_SIZE as u64;
        let (mut effective_start, rotated_or_reset) =
            if expected_checkpoint_seq == self.header.checkpoint_seq
                && start_offset >= hdr_len
                && start_offset <= self.valid_bytes_len
            {
                (start_offset, false)
            } else {
                (hdr_len, true)
            };
        if !rotated_or_reset {
            if let Some(&min_uncommitted) = self.open_txn_first_offsets.values().min() {
                if min_uncommitted >= hdr_len && min_uncommitted < effective_start {
                    effective_start = min_uncommitted;
                }
            }
        }
        if effective_start == self.valid_bytes_len {
            return Ok(RawWalTailSlice {
                checkpoint_seq: self.header.checkpoint_seq,
                frame_seed: self.header.frame_seed,
                start_offset: effective_start,
                end_offset: self.valid_bytes_len,
                raw_bytes: Vec::new(),
                rotated_or_reset,
            });
        }
        let read_len = (self.valid_bytes_len - effective_start) as usize;
        let raw_bytes = match &mut self.backend {
            WalBackend::Memory(buf) => {
                buf[effective_start as usize..self.valid_bytes_len as usize].to_vec()
            }
            WalBackend::File { file, .. } => {
                let mut out = vec![0u8; read_len];
                file.seek(SeekFrom::Start(effective_start))?;
                file.read_exact(&mut out)?;
                out
            }
        };
        Ok(RawWalTailSlice {
            checkpoint_seq: self.header.checkpoint_seq,
            frame_seed: self.header.frame_seed,
            start_offset: effective_start,
            end_offset: self.valid_bytes_len,
            raw_bytes,
            rotated_or_reset,
        })
    }

    pub fn read_committed_frames_after(
        &self,
        after_lsn: Lsn,
    ) -> Result<Vec<WalDecodedFrame>, ToonDbError> {
        let txns = self.read_committed_txns()?;
        let mut out = Vec::new();
        for txn in txns {
            if txn.commit_lsn <= after_lsn {
                continue;
            }
            for page in txn.pages {
                if page.lsn > after_lsn {
                    out.push(WalDecodedFrame {
                        kind: WalFrameKind::PageImage,
                        lsn: page.lsn,
                        txn_id: txn.txn_id,
                        page_id: page.page_id,
                        payload: page.data,
                    });
                }
            }
            out.push(WalDecodedFrame {
                kind: WalFrameKind::Commit,
                lsn: txn.commit_lsn,
                txn_id: txn.txn_id,
                page_id: 0,
                payload: Vec::new(),
            });
        }
        Ok(out)
    }

    pub fn recover_into_pager<D: PageDevice>(
        &mut self,
        pager: &mut PagerBufferPool<D>,
    ) -> Result<WalRecoveryStats, ToonDbError> {
        let header_floor = pager.header().checkpoint_lsn;
        let bytes = self.read_all_bytes()?;
        if bytes.len() <= WAL_HEADER_SIZE {
            self.current_lsn = self.current_lsn.max(header_floor);
            return Ok(WalRecoveryStats {
                highest_lsn: self.current_lsn,
                checkpoint_seq: self.header.checkpoint_seq,
                ..WalRecoveryStats::default()
            });
        }
        let header = WalHeader::decode(&bytes[0..WAL_HEADER_SIZE])?;
        if header.page_size as usize != PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: format!("WAL 페이지 크기 불일치: {}", header.page_size),
            });
        }
        self.header = header;
        let parsed = parse_wal_frames(&bytes[WAL_HEADER_SIZE..], header.frame_seed);
        let seeded = parsed.highest_lsn.max(header_floor);
        let mut stats = WalRecoveryStats {
            highest_lsn: seeded,
            checkpoint_seq: header.checkpoint_seq,
            discarded_uncommitted_txns: parsed.uncommitted_txns,
            truncated_tail_bytes: bytes
                .len()
                .saturating_sub(WAL_HEADER_SIZE + parsed.valid_offset),
            ..WalRecoveryStats::default()
        };
        self.current_lsn = self.current_lsn.max(seeded);
        self.valid_bytes_len = (WAL_HEADER_SIZE + parsed.valid_offset) as u64;
        self.open_txn_first_offsets = parsed
            .open_txn_first_offsets
            .into_iter()
            .map(|(tid, rel)| (tid, WAL_HEADER_SIZE as u64 + rel as u64))
            .collect();
        if stats.truncated_tail_bytes > 0 {
            self.truncate_to_valid_len(self.valid_bytes_len)?;
        }
        for txn in parsed.committed {
            stats.replayed_txns += 1;
            for img in txn.pages {
                if img.data.len() == PAGE_SIZE {
                    let mut buf = [0u8; PAGE_SIZE];
                    buf.copy_from_slice(&img.data);
                    pager.apply_recovered_page(img.page_id, &buf)?;
                    stats.replayed_pages += 1;
                }
            }
        }
        if stats.replayed_pages > 0 {
            pager.finish_wal_recovery()?;
        }
        Ok(stats)
    }
}
impl WalJournal {
    fn read_all_bytes(&self) -> Result<Vec<u8>, ToonDbError> {
        match &self.backend {
            WalBackend::Memory(buf) => Ok(buf.clone()),
            WalBackend::File { file, .. } => {
                let mut cloned = file.try_clone()?;
                cloned.seek(SeekFrom::Start(0))?;
                let mut buf = Vec::new();
                cloned.read_to_end(&mut buf)?;
                Ok(buf)
            }
        }
    }

    fn truncate_to_valid_len(&mut self, valid_len: u64) -> Result<(), ToonDbError> {
        match &mut self.backend {
            WalBackend::Memory(buf) => {
                buf.truncate(valid_len as usize);
                Ok(())
            }
            WalBackend::File { file, .. } => {
                file.set_len(valid_len)?;
                file.sync_data()?;
                Ok(())
            }
        }
    }

    fn append_raw_frame(
        &mut self,
        kind: WalFrameKind,
        txn_id: TxnId,
        page_id: PageId,
        payload: &[u8],
    ) -> Result<Lsn, ToonDbError> {
        if payload.len() > MAX_WAL_PAYLOAD as usize {
            return Err(ToonDbError::Serialization(
                "WAL 프레임 페이로드 크기 초과".into(),
            ));
        }
        self.current_lsn += 1;
        let lsn = self.current_lsn;
        let rel_off = self.pending_buf.len();
        encode_raw_wal_frame(
            &mut self.pending_buf,
            self.header.frame_seed,
            kind,
            lsn,
            txn_id,
            page_id,
            payload,
        );
        self.pending_frame_meta.push((txn_id, kind, rel_off));
        self.pending_frame_count += 1;
        Ok(lsn)
    }

    pub fn commit_pages_group<I>(&mut self, txn_id: TxnId, pages: I) -> Result<Lsn, ToonDbError>
    where
        I: IntoIterator<Item = (PageId, [u8; PAGE_SIZE])>,
    {
        for (page_id, data) in pages {
            self.append_frame(txn_id, page_id, &data)?;
        }
        self.append_commit(txn_id)?;
        self.group_commit_sync()
    }
}
impl WalJournalStore for WalJournal {
    fn append_frame(
        &mut self,
        txn_id: TxnId,
        page_id: PageId,
        page_data: &[u8; PAGE_SIZE],
    ) -> Result<Lsn, ToonDbError> {
        self.append_raw_frame(WalFrameKind::PageImage, txn_id, page_id, page_data)
    }

    fn append_commit(&mut self, txn_id: TxnId) -> Result<Lsn, ToonDbError> {
        self.append_raw_frame(WalFrameKind::Commit, txn_id, 0, &[])
    }

    fn append_rollback(&mut self, txn_id: TxnId) -> Result<Lsn, ToonDbError> {
        self.append_raw_frame(WalFrameKind::Rollback, txn_id, 0, &[])
    }

    fn group_commit_sync(&mut self) -> Result<Lsn, ToonDbError> {
        if !self.pending_buf.is_empty() {
            let base_offset = self.valid_bytes_len;
            match &mut self.backend {
                WalBackend::Memory(buf) => {
                    buf.extend_from_slice(&self.pending_buf);
                    self.valid_bytes_len = buf.len() as u64;
                }
                WalBackend::File { file, .. } => {
                    file.seek(SeekFrom::Start(self.valid_bytes_len))?;
                    if let Err(err) = file
                        .write_all(&self.pending_buf)
                        .and_then(|()| file.sync_data())
                    {
                        let _ = file.set_len(self.valid_bytes_len);
                        self.pending_buf.clear();
                        self.pending_frame_meta.clear();
                        self.pending_frame_count = 0;
                        return Err(ToonDbError::Io(err.to_string()));
                    }
                    self.valid_bytes_len += self.pending_buf.len() as u64;
                }
            }
            for (tid, kind, rel_off) in self.pending_frame_meta.drain(..) {
                match kind {
                    WalFrameKind::PageImage => {
                        self.open_txn_first_offsets
                            .entry(tid)
                            .or_insert(base_offset + rel_off as u64);
                    }
                    WalFrameKind::Commit | WalFrameKind::Rollback => {
                        self.open_txn_first_offsets.remove(&tid);
                    }
                    WalFrameKind::Checkpoint => {
                        self.open_txn_first_offsets.clear();
                    }
                }
            }
            self.pending_buf.clear();
            self.pending_frame_count = 0;
            self.sync_count += 1;
        }
        Ok(self.current_lsn)
    }

    fn discard_pending(&mut self) {
        self.pending_buf.clear();
        self.pending_frame_meta.clear();
        self.pending_frame_count = 0;
    }

    fn read_committed_txns(&self) -> Result<Vec<WalCommittedTxn>, ToonDbError> {
        let bytes = self.read_all_bytes()?;
        if bytes.len() <= WAL_HEADER_SIZE {
            return Ok(Vec::new());
        }
        let header = WalHeader::decode(&bytes[0..WAL_HEADER_SIZE])?;
        Ok(parse_wal_frames(&bytes[WAL_HEADER_SIZE..], header.frame_seed).committed)
    }

    fn truncate_checkpoint(&mut self, checkpoint_seq: u64) -> Result<(), ToonDbError> {
        self.pending_buf.clear();
        self.pending_frame_meta.clear();
        self.open_txn_first_offsets.clear();
        self.pending_frame_count = 0;
        let retained_txns = if let Some(shipped_lsn) = self.shipped_retention_lsn {
            self.read_committed_txns()?
                .into_iter()
                .filter(|txn| txn.commit_lsn > shipped_lsn)
                .collect::<Vec<_>>()
        } else {
            Vec::new()
        };
        self.header.checkpoint_seq = checkpoint_seq;
        self.header.frame_seed = self.header.frame_seed.wrapping_add(1);
        let hdr = self.header.encode();
        let retained_bytes: usize = retained_txns
            .iter()
            .map(|t| {
                t.pages
                    .iter()
                    .map(|p| WAL_FRAME_HEADER_SIZE + p.data.len() + WAL_FRAME_TRAILER_SIZE)
                    .sum::<usize>()
                    + WAL_FRAME_HEADER_SIZE
                    + WAL_FRAME_TRAILER_SIZE
            })
            .sum();
        let mut rebuilt = Vec::with_capacity(WAL_HEADER_SIZE + retained_bytes);
        rebuilt.extend_from_slice(&hdr);
        for txn in retained_txns {
            for page in txn.pages {
                encode_raw_wal_frame(
                    &mut rebuilt,
                    self.header.frame_seed,
                    WalFrameKind::PageImage,
                    page.lsn,
                    txn.txn_id,
                    page.page_id,
                    &page.data,
                );
            }
            encode_raw_wal_frame(
                &mut rebuilt,
                self.header.frame_seed,
                WalFrameKind::Commit,
                txn.commit_lsn,
                txn.txn_id,
                0,
                &[],
            );
        }
        let rebuilt_len = rebuilt.len() as u64;
        match &mut self.backend {
            WalBackend::Memory(buf) => {
                *buf = rebuilt;
            }
            WalBackend::File { file, .. } => {
                file.set_len(0)?;
                file.seek(SeekFrom::Start(0))?;
                file.write_all(&rebuilt)?;
                file.sync_data()?;
            }
        }
        self.valid_bytes_len = rebuilt_len;
        self.sync_count += 1;
        Ok(())
    }

    fn current_lsn(&self) -> Lsn {
        self.current_lsn
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::pager_buffer::InMemoryPageDevice;

    #[test]
    fn wal_recovers_committed_txns_and_truncates_torn_tail() {
        let mut wal = WalJournal::open_in_memory().unwrap();
        let mut page1 = [0u8; PAGE_SIZE];
        page1[0..5].copy_from_slice(b"HELLO");

        wal.append_frame(1, 1, &page1).unwrap();
        wal.append_commit(1).unwrap();
        wal.group_commit_sync().unwrap();

        let mut page2 = [0u8; PAGE_SIZE];
        page2[0..5].copy_from_slice(b"UNCMT");
        wal.append_frame(2, 2, &page2).unwrap();
        wal.group_commit_sync().unwrap();

        if let WalBackend::Memory(ref mut raw) = wal.backend {
            raw.extend_from_slice(&[0x46, 0x4C, 0x41, 0x57, 0x01, 0x00, 0x00, 0x00, 0x99]);
        }

        let dev = InMemoryPageDevice::new();
        let mut pager = PagerBufferPool::new(dev, 8).unwrap();
        let stats = wal.recover_into_pager(&mut pager).unwrap();
        assert_eq!(stats.replayed_txns, 1);
        assert_eq!(stats.replayed_pages, 1);
        assert_eq!(stats.discarded_uncommitted_txns, 1);
        assert_eq!(stats.truncated_tail_bytes, 9);

        let recovered = pager.read_page(1).unwrap();
        assert_eq!(&recovered[0..5], b"HELLO");
    }

    #[test]
    fn wal_checkpoint_truncates_and_rotates_salt() {
        let mut wal = WalJournal::open_in_memory().unwrap();
        let initial_seed = wal.header.frame_seed;
        let page = [0xABu8; PAGE_SIZE];
        wal.commit_pages_group(10, vec![(1, page)]).unwrap();
        assert_eq!(wal.read_committed_txns().unwrap().len(), 1);

        wal.truncate_checkpoint(2).unwrap();
        assert_eq!(wal.stats().checkpoint_seq, 2);
        assert_ne!(wal.header.frame_seed, initial_seed);
        assert!(wal.read_committed_txns().unwrap().is_empty());
    }

    #[test]
    fn open_file_with_lsn_floor_sets_valid_bytes_len_to_parsed_offset() {
        let path = std::env::temp_dir().join(format!(
            "toonstudio_wal_valid_len_{}.wal",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        {
            let mut wal = WalJournal::open_file(&path).unwrap();
            wal.commit_pages_group(1, vec![(1, [0x42u8; PAGE_SIZE])])
                .unwrap();
        }
        let valid_len = std::fs::metadata(&path).unwrap().len();
        std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap()
            .write_all(&[0xDE, 0xAD, 0xBE, 0xEF, 0x01, 0x02, 0x03])
            .unwrap();
        let reopened = WalJournal::open_file_with_lsn_floor(&path, 0).unwrap();
        assert_eq!(reopened.valid_bytes_len, valid_len);
        let _ = std::fs::remove_file(&path);
    }
}
