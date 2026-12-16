#![forbid(unsafe_code)]
//! `TSWAL` CRC32 검증 Write-Ahead Log, group-commit(`sync_data`), 부분 프레임 복구 및 체크포인트.

use crate::checksum_crypto::crc32_ieee;
use crate::pager_buffer::PagerBufferPool;
use crate::storage_traits::{
    Lsn, PageDevice, PageId, ToonDbError, TxnId, WalCommittedTxn, WalJournalStore, WalPageImage,
    PAGE_SIZE,
};
use std::collections::BTreeMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

pub const WAL_MAGIC: &[u8; 8] = b"TSWAL_DB";
pub const WAL_FRAME_MAGIC: u32 = 0x5741_4C46;
pub const WAL_HEADER_SIZE: usize = 32;
pub const WAL_FRAME_HEADER_SIZE: usize = 32;
pub const WAL_FRAME_TRAILER_SIZE: usize = 4;
const MAX_WAL_PAYLOAD: u32 = (PAGE_SIZE as u32) * 4;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WalFrameKind {
    PageImage = 1,
    Commit = 2,
    Rollback = 3,
    Checkpoint = 4,
}
impl WalFrameKind {
    fn from_u8(raw: u8) -> Result<Self, ToonDbError> {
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
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WalHeader {
    page_size: u32,
    checkpoint_seq: u64,
    frame_seed: u64,
}

impl WalHeader {
    fn encode(&self) -> [u8; WAL_HEADER_SIZE] {
        let mut buf = [0u8; WAL_HEADER_SIZE];
        buf[0..8].copy_from_slice(WAL_MAGIC);
        buf[8..12].copy_from_slice(&self.page_size.to_le_bytes());
        buf[12..20].copy_from_slice(&self.checkpoint_seq.to_le_bytes());
        buf[20..28].copy_from_slice(&self.frame_seed.to_le_bytes());
        let crc = crc32_ieee(&buf[0..28]);
        buf[28..32].copy_from_slice(&crc.to_le_bytes());
        buf
    }

    fn decode(buf: &[u8]) -> Result<Self, ToonDbError> {
        if buf.len() < WAL_HEADER_SIZE || &buf[0..8] != WAL_MAGIC {
            return Err(ToonDbError::Corrupted {
                context: "유효하지 않은 WAL 헤더".into(),
            });
        }
        let expected_crc = u32::from_le_bytes([buf[28], buf[29], buf[30], buf[31]]);
        let actual_crc = crc32_ieee(&buf[0..28]);
        if expected_crc != actual_crc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        Ok(Self {
            page_size: u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]),
            checkpoint_seq: u64::from_le_bytes([
                buf[12], buf[13], buf[14], buf[15], buf[16], buf[17], buf[18], buf[19],
            ]),
            frame_seed: u64::from_le_bytes([
                buf[20], buf[21], buf[22], buf[23], buf[24], buf[25], buf[26], buf[27],
            ]),
        })
    }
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
            });
        }
        let mut raw = Vec::with_capacity(len as usize);
        file.seek(SeekFrom::Start(0))?;
        file.read_to_end(&mut raw)?;
        let header = WalHeader::decode(&raw[0..WAL_HEADER_SIZE])?;
        let parsed = parse_wal_frames(&raw[WAL_HEADER_SIZE..], header.frame_seed);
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
            valid_bytes_len: len,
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

    pub fn stats(&self) -> WalStats {
        WalStats {
            current_lsn: self.current_lsn,
            checkpoint_seq: self.header.checkpoint_seq,
            pending_frames: self.pending_frame_count,
            sync_count: self.sync_count,
        }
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
struct ParsedWalFrames {
    committed: Vec<WalCommittedTxn>,
    uncommitted_txns: u64,
    valid_offset: usize,
    highest_lsn: Lsn,
}

fn parse_wal_frames(raw: &[u8], frame_seed: u64) -> ParsedWalFrames {
    let mut cursor = 0usize;
    let mut pending: BTreeMap<TxnId, Vec<WalPageImage>> = BTreeMap::new();
    let mut committed = Vec::new();
    let mut highest_lsn = 0u64;

    while raw.len().saturating_sub(cursor) >= WAL_FRAME_HEADER_SIZE + WAL_FRAME_TRAILER_SIZE {
        let hdr = &raw[cursor..cursor + WAL_FRAME_HEADER_SIZE];
        let magic = u32::from_le_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]);
        if magic != WAL_FRAME_MAGIC {
            break;
        }
        let Ok(kind) = WalFrameKind::from_u8(hdr[4]) else {
            break;
        };
        let lsn = u64::from_le_bytes([
            hdr[8], hdr[9], hdr[10], hdr[11], hdr[12], hdr[13], hdr[14], hdr[15],
        ]);
        let txn_id = u64::from_le_bytes([
            hdr[16], hdr[17], hdr[18], hdr[19], hdr[20], hdr[21], hdr[22], hdr[23],
        ]);
        let page_id = u32::from_le_bytes([hdr[24], hdr[25], hdr[26], hdr[27]]);
        let payload_len = u32::from_le_bytes([hdr[28], hdr[29], hdr[30], hdr[31]]);
        if payload_len > MAX_WAL_PAYLOAD {
            break;
        }
        let total = WAL_FRAME_HEADER_SIZE + payload_len as usize + WAL_FRAME_TRAILER_SIZE;
        if raw.len().saturating_sub(cursor) < total {
            break;
        }
        let payload = &raw
            [cursor + WAL_FRAME_HEADER_SIZE..cursor + WAL_FRAME_HEADER_SIZE + payload_len as usize];
        let trailer_pos = cursor + WAL_FRAME_HEADER_SIZE + payload_len as usize;
        let expected_crc = u32::from_le_bytes([
            raw[trailer_pos],
            raw[trailer_pos + 1],
            raw[trailer_pos + 2],
            raw[trailer_pos + 3],
        ]);
        if compute_wal_frame_crc(frame_seed, hdr, payload) != expected_crc {
            break;
        }
        cursor += total;
        highest_lsn = highest_lsn.max(lsn);
        match kind {
            WalFrameKind::PageImage => {
                pending.entry(txn_id).or_default().push(WalPageImage {
                    lsn,
                    page_id,
                    data: payload.to_vec(),
                });
            }
            WalFrameKind::Commit => {
                let pages = pending.remove(&txn_id).unwrap_or_default();
                committed.push(WalCommittedTxn {
                    txn_id,
                    commit_lsn: lsn,
                    pages,
                });
            }
            WalFrameKind::Rollback => {
                pending.remove(&txn_id);
            }
            WalFrameKind::Checkpoint => {
                pending.clear();
            }
        }
    }
    ParsedWalFrames {
        committed,
        uncommitted_txns: pending.len() as u64,
        valid_offset: cursor,
        highest_lsn,
    }
}
fn compute_wal_frame_crc(frame_seed: u64, hdr: &[u8], payload: &[u8]) -> u32 {
    use crate::checksum_crypto::crc32_update;
    let mut state = crc32_update(0xFFFF_FFFF, &frame_seed.to_le_bytes());
    state = crc32_update(state, hdr);
    state = crc32_update(state, payload);
    !state
}

fn encode_raw_wal_frame(
    out: &mut Vec<u8>,
    frame_seed: u64,
    kind: WalFrameKind,
    lsn: Lsn,
    txn_id: TxnId,
    page_id: PageId,
    payload: &[u8],
) {
    let mut hdr = [0u8; WAL_FRAME_HEADER_SIZE];
    hdr[0..4].copy_from_slice(&WAL_FRAME_MAGIC.to_le_bytes());
    hdr[4] = kind as u8;
    hdr[8..16].copy_from_slice(&lsn.to_le_bytes());
    hdr[16..24].copy_from_slice(&txn_id.to_le_bytes());
    hdr[24..28].copy_from_slice(&page_id.to_le_bytes());
    hdr[28..32].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    let crc = compute_wal_frame_crc(frame_seed, &hdr, payload);
    out.extend_from_slice(&hdr);
    out.extend_from_slice(payload);
    out.extend_from_slice(&crc.to_le_bytes());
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
        encode_raw_wal_frame(
            &mut self.pending_buf,
            self.header.frame_seed,
            kind,
            lsn,
            txn_id,
            page_id,
            payload,
        );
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
                        self.pending_frame_count = 0;
                        return Err(ToonDbError::Io(err.to_string()));
                    }
                    self.valid_bytes_len += self.pending_buf.len() as u64;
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
        let mut rebuilt = Vec::with_capacity(WAL_HEADER_SIZE);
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
        match &mut self.backend {
            WalBackend::Memory(buf) => {
                *buf = rebuilt.clone();
            }
            WalBackend::File { file, .. } => {
                file.set_len(0)?;
                file.seek(SeekFrom::Start(0))?;
                file.write_all(&rebuilt)?;
                file.sync_data()?;
            }
        }
        self.valid_bytes_len = rebuilt.len() as u64;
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
}
