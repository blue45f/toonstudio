#![forbid(unsafe_code)]
//! `TSWAL` 프레임 헤더·페이로드 CRC32 검증 코덱 및 오프셋 추적 파서.

use crate::checksum_crypto::{crc32_ieee, crc32_update};
use crate::storage_traits::{Lsn, PageId, ToonDbError, TxnId, WalCommittedTxn, WalPageImage, PAGE_SIZE};
use crate::wal_journal::{WalFrameKind, WAL_FRAME_HEADER_SIZE, WAL_FRAME_MAGIC, WAL_FRAME_TRAILER_SIZE, WAL_HEADER_SIZE, WAL_MAGIC};
use std::collections::BTreeMap;

pub(crate) const MAX_WAL_PAYLOAD: u32 = (PAGE_SIZE as u32) * 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct WalHeader {
    pub(crate) page_size: u32,
    pub(crate) checkpoint_seq: u64,
    pub(crate) frame_seed: u64,
}

impl WalHeader {
    pub(crate) fn encode(&self) -> [u8; WAL_HEADER_SIZE] {
        let mut buf = [0u8; WAL_HEADER_SIZE];
        buf[0..8].copy_from_slice(WAL_MAGIC);
        buf[8..12].copy_from_slice(&self.page_size.to_le_bytes());
        buf[12..20].copy_from_slice(&self.checkpoint_seq.to_le_bytes());
        buf[20..28].copy_from_slice(&self.frame_seed.to_le_bytes());
        let crc = crc32_ieee(&buf[0..28]);
        buf[28..32].copy_from_slice(&crc.to_le_bytes());
        buf
    }

    pub(crate) fn decode(buf: &[u8]) -> Result<Self, ToonDbError> {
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

pub(crate) struct ParsedWalFrames {
    pub(crate) committed: Vec<WalCommittedTxn>,
    pub(crate) uncommitted_txns: u64,
    pub(crate) valid_offset: usize,
    pub(crate) highest_lsn: Lsn,
    pub(crate) open_txn_first_offsets: BTreeMap<TxnId, usize>,
}

pub(crate) fn parse_wal_frames(raw: &[u8], frame_seed: u64) -> ParsedWalFrames {
    let mut cursor = 0usize;
    let mut pending: BTreeMap<TxnId, (usize, Vec<WalPageImage>)> = BTreeMap::new();
    let mut committed = Vec::new();
    let mut highest_lsn = 0u64;

    while raw.len().saturating_sub(cursor) >= WAL_FRAME_HEADER_SIZE + WAL_FRAME_TRAILER_SIZE {
        let frame_start = cursor;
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
                pending
                    .entry(txn_id)
                    .or_insert_with(|| (frame_start, Vec::new()))
                    .1
                    .push(WalPageImage {
                        lsn,
                        page_id,
                        data: payload.to_vec(),
                    });
            }
            WalFrameKind::Commit => {
                let pages = pending.remove(&txn_id).map(|(_, p)| p).unwrap_or_default();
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
    let uncommitted_txns = pending.len() as u64;
    let open_txn_first_offsets = pending
        .into_iter()
        .map(|(tid, (off, _))| (tid, off))
        .collect();
    ParsedWalFrames {
        committed,
        uncommitted_txns,
        valid_offset: cursor,
        highest_lsn,
        open_txn_first_offsets,
    }
}

pub(crate) fn compute_wal_frame_crc(frame_seed: u64, hdr: &[u8], payload: &[u8]) -> u32 {
    let mut state = crc32_update(0xFFFF_FFFF, &frame_seed.to_le_bytes());
    state = crc32_update(state, hdr);
    state = crc32_update(state, payload);
    !state
}

pub(crate) fn encode_raw_wal_frame(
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
