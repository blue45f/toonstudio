#![forbid(unsafe_code)]
//! `TSWSEG_A` R2 WAL 세그먼트 컨테이너 직렬화 및 무결성 검증.

use crate::checksum_crypto::{crc32_ieee, sha256};
use crate::storage_traits::{Lsn, PageId, ToonDbError, TxnId, PAGE_SIZE};
use crate::wal_codec::ZeroRunLz;
use crate::wal_journal::WalFrameKind;

pub const WAL_SEGMENT_MAGIC: &[u8; 8] = b"TSWSEG_A";
pub const WAL_SEGMENT_HEADER_SIZE: usize = 132;
const MAX_SEGMENT_RAW_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalSegmentFrame {
    pub kind: WalFrameKind,
    pub lsn: Lsn,
    pub txn_id: TxnId,
    pub page_id: PageId,
    pub clock_ms: u64,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalSegmentHeader {
    pub timeline_id: [u8; 16],
    pub segment_seq: u64,
    pub first_lsn: Lsn,
    pub last_lsn: Lsn,
    pub first_txn_id: TxnId,
    pub last_txn_id: TxnId,
    pub min_clock_ms: u64,
    pub max_clock_ms: u64,
    pub frame_count: u32,
    pub uncompressed_len: u32,
    pub compressed_len: u32,
    pub payload_crc32: u32,
    pub payload_sha256: [u8; 32],
}

impl WalSegmentHeader {
    pub fn encode(&self) -> [u8; WAL_SEGMENT_HEADER_SIZE] {
        let mut buf = [0u8; WAL_SEGMENT_HEADER_SIZE];
        buf[0..8].copy_from_slice(WAL_SEGMENT_MAGIC);
        buf[8..24].copy_from_slice(&self.timeline_id);
        buf[24..32].copy_from_slice(&self.segment_seq.to_le_bytes());
        buf[32..40].copy_from_slice(&self.first_lsn.to_le_bytes());
        buf[40..48].copy_from_slice(&self.last_lsn.to_le_bytes());
        buf[48..56].copy_from_slice(&self.first_txn_id.to_le_bytes());
        buf[56..64].copy_from_slice(&self.last_txn_id.to_le_bytes());
        buf[64..72].copy_from_slice(&self.min_clock_ms.to_le_bytes());
        buf[72..80].copy_from_slice(&self.max_clock_ms.to_le_bytes());
        buf[80..84].copy_from_slice(&self.frame_count.to_le_bytes());
        buf[84..88].copy_from_slice(&self.uncompressed_len.to_le_bytes());
        buf[88..92].copy_from_slice(&self.compressed_len.to_le_bytes());
        buf[92..96].copy_from_slice(&self.payload_crc32.to_le_bytes());
        buf[96..128].copy_from_slice(&self.payload_sha256);
        let hcrc = crc32_ieee(&buf[0..128]);
        buf[128..132].copy_from_slice(&hcrc.to_le_bytes());
        buf
    }

    pub fn decode(buf: &[u8]) -> Result<Self, ToonDbError> {
        if buf.len() < WAL_SEGMENT_HEADER_SIZE || &buf[0..8] != WAL_SEGMENT_MAGIC {
            return Err(ToonDbError::Corrupted {
                context: "유효하지 않은 WAL 세그먼트 매직입니다".into(),
            });
        }
        let expected_hcrc = u32::from_le_bytes([buf[128], buf[129], buf[130], buf[131]]);
        let actual_hcrc = crc32_ieee(&buf[0..128]);
        if expected_hcrc != actual_hcrc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: expected_hcrc,
                actual: actual_hcrc,
            });
        }
        let mut timeline_id = [0u8; 16];
        timeline_id.copy_from_slice(&buf[8..24]);
        let mut payload_sha256 = [0u8; 32];
        payload_sha256.copy_from_slice(&buf[96..128]);
        Ok(Self {
            timeline_id,
            segment_seq: u64::from_le_bytes(slice8(&buf[24..32])),
            first_lsn: u64::from_le_bytes(slice8(&buf[32..40])),
            last_lsn: u64::from_le_bytes(slice8(&buf[40..48])),
            first_txn_id: u64::from_le_bytes(slice8(&buf[48..56])),
            last_txn_id: u64::from_le_bytes(slice8(&buf[56..64])),
            min_clock_ms: u64::from_le_bytes(slice8(&buf[64..72])),
            max_clock_ms: u64::from_le_bytes(slice8(&buf[72..80])),
            frame_count: u32::from_le_bytes(slice4(&buf[80..84])),
            uncompressed_len: u32::from_le_bytes(slice4(&buf[84..88])),
            compressed_len: u32::from_le_bytes(slice4(&buf[88..92])),
            payload_crc32: u32::from_le_bytes(slice4(&buf[92..96])),
            payload_sha256,
        })
    }
}

pub fn encode_wal_segment(
    timeline_id: [u8; 16],
    segment_seq: u64,
    frames: &[WalSegmentFrame],
) -> Result<(WalSegmentHeader, Vec<u8>), ToonDbError> {
    if frames.is_empty() {
        return Err(ToonDbError::ConstraintViolation(
            "빈 프레임 목록으로 WAL 세그먼트를 생성할 수 없습니다".into(),
        ));
    }
    let mut raw = Vec::with_capacity(frames.len() * (32 + PAGE_SIZE));
    let mut first_lsn = u64::MAX;
    let mut last_lsn = 0u64;
    let mut first_txn_id = u64::MAX;
    let mut last_txn_id = 0u64;
    let mut min_clock_ms = u64::MAX;
    let mut max_clock_ms = 0u64;

    for f in frames {
        let payload_len = u32::try_from(f.payload.len()).map_err(|_| {
            ToonDbError::Serialization("WAL 세그먼트 프레임 페이로드 길이 초과".into())
        })?;
        first_lsn = first_lsn.min(f.lsn);
        last_lsn = last_lsn.max(f.lsn);
        first_txn_id = first_txn_id.min(f.txn_id);
        last_txn_id = last_txn_id.max(f.txn_id);
        min_clock_ms = min_clock_ms.min(f.clock_ms);
        max_clock_ms = max_clock_ms.max(f.clock_ms);
        raw.push(f.kind as u8);
        raw.extend_from_slice(&f.lsn.to_le_bytes());
        raw.extend_from_slice(&f.txn_id.to_le_bytes());
        raw.extend_from_slice(&f.page_id.to_le_bytes());
        raw.extend_from_slice(&f.clock_ms.to_le_bytes());
        raw.extend_from_slice(&payload_len.to_le_bytes());
        raw.extend_from_slice(&f.payload);
    }
    if raw.len() > MAX_SEGMENT_RAW_BYTES {
        return Err(ToonDbError::Serialization(
            "WAL 세그먼트 최대 비압축 크기 초과".into(),
        ));
    }
    let payload_crc32 = crc32_ieee(&raw);
    let compressed = ZeroRunLz::compress_with_crc(&raw, payload_crc32)?;
    let header = WalSegmentHeader {
        timeline_id,
        segment_seq,
        first_lsn,
        last_lsn,
        first_txn_id,
        last_txn_id,
        min_clock_ms,
        max_clock_ms,
        frame_count: frames.len() as u32,
        uncompressed_len: raw.len() as u32,
        compressed_len: compressed.len() as u32,
        payload_crc32,
        payload_sha256: sha256(&raw),
    };
    let mut out = Vec::with_capacity(WAL_SEGMENT_HEADER_SIZE + compressed.len());
    out.extend_from_slice(&header.encode());
    out.extend_from_slice(&compressed);
    Ok((header, out))
}

pub fn decode_wal_segment(
    bytes: &[u8],
) -> Result<(WalSegmentHeader, Vec<WalSegmentFrame>), ToonDbError> {
    let hdr = WalSegmentHeader::decode(bytes)?;
    let payload_end = WAL_SEGMENT_HEADER_SIZE + hdr.compressed_len as usize;
    if bytes.len() != payload_end {
        return Err(ToonDbError::Corrupted {
            context: format!("WAL 세그먼트 길이 불일치: {} != {payload_end}", bytes.len()),
        });
    }
    let (raw, actual_crc) = ZeroRunLz::decompress_with_crc(
        &bytes[WAL_SEGMENT_HEADER_SIZE..payload_end],
        (hdr.uncompressed_len as usize).min(MAX_SEGMENT_RAW_BYTES),
        None,
    )?;
    if raw.len() != hdr.uncompressed_len as usize {
        return Err(ToonDbError::Corrupted {
            context: "WAL 세그먼트 비압축 길이가 헤더와 다릅니다".into(),
        });
    }
    if actual_crc != hdr.payload_crc32 {
        return Err(ToonDbError::ChecksumMismatch {
            expected: hdr.payload_crc32,
            actual: actual_crc,
        });
    }
    if sha256(&raw) != hdr.payload_sha256 {
        return Err(ToonDbError::Corrupted {
            context: "WAL 세그먼트 SHA-256 검증 실패".into(),
        });
    }
    let frames = decode_segment_frames(&raw, hdr.frame_count as usize)?;
    Ok((hdr, frames))
}

fn decode_segment_frames(
    raw: &[u8],
    expected_count: usize,
) -> Result<Vec<WalSegmentFrame>, ToonDbError> {
    let mut pos = 0usize;
    let mut frames = Vec::with_capacity(expected_count);
    for _ in 0..expected_count {
        if raw.len().saturating_sub(pos) < 33 {
            return Err(ToonDbError::Corrupted {
                context: "WAL 세그먼트 프레임 헤더가 잘렸습니다".into(),
            });
        }
        let kind = match raw[pos] {
            1 => WalFrameKind::PageImage,
            2 => WalFrameKind::Commit,
            3 => WalFrameKind::Rollback,
            4 => WalFrameKind::Checkpoint,
            other => {
                return Err(ToonDbError::Corrupted {
                    context: format!("알 수 없는 세그먼트 프레임 종류: {other}"),
                });
            }
        };
        let lsn = u64::from_le_bytes(slice8(&raw[pos + 1..pos + 9]));
        let txn_id = u64::from_le_bytes(slice8(&raw[pos + 9..pos + 17]));
        let page_id = u32::from_le_bytes(slice4(&raw[pos + 17..pos + 21]));
        let clock_ms = u64::from_le_bytes(slice8(&raw[pos + 21..pos + 29]));
        let plen = u32::from_le_bytes(slice4(&raw[pos + 29..pos + 33])) as usize;
        pos += 33;
        if raw.len().saturating_sub(pos) < plen {
            return Err(ToonDbError::Corrupted {
                context: "WAL 세그먼트 프레임 페이로드가 잘렸습니다".into(),
            });
        }
        let payload = raw[pos..pos + plen].to_vec();
        pos += plen;
        frames.push(WalSegmentFrame {
            kind,
            lsn,
            txn_id,
            page_id,
            clock_ms,
            payload,
        });
    }
    if pos != raw.len() {
        return Err(ToonDbError::Corrupted {
            context: "WAL 세그먼트 프레임 스트림에 잔여 바이트가 있습니다".into(),
        });
    }
    Ok(frames)
}

fn slice4(b: &[u8]) -> [u8; 4] {
    [b[0], b[1], b[2], b[3]]
}

fn slice8(b: &[u8]) -> [u8; 8] {
    [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]
}
