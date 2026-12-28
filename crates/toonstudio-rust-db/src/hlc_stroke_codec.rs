#![forbid(unsafe_code)]
//! `TSHS` HLC 스트로크 WAL 레코드 코덱, 방/도메인 인덱스 메타데이터 및 바이트 오프셋 직행 스트리밍 리더.

use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use crate::checksum_crypto::{crc32_ieee, crc32_update};

pub const TSHS_WAL_MAGIC: [u8; 4] = *b"TSHS";
pub const TSHS_WAL_VERSION: u16 = 1;
pub(crate) const TSHS_SEGMENT_HEADER_BYTES: usize = 8;
pub(crate) const TSHS_RECORD_FIXED_BYTES: usize = 32;
const TSH1_MAGIC: [u8; 4] = *b"TSH1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HlcStrokeStoreError {
    InvalidSegmentHeader,
    InvalidTsh1Frame(&'static str),
    DomainOrStrokeIdTooLong,
    InvalidUtf8Identifier,
    TruncatedRecordBody,
    CorruptRecordCrc {
        offset: usize,
        expected: u32,
        actual: u32,
    },
    IoError(String),
}

impl std::fmt::Display for HlcStrokeStoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidSegmentHeader => write!(f, "유효하지 않은 TSHS WAL 세그먼트 헤더입니다."),
            Self::InvalidTsh1Frame(msg) => write!(f, "유효하지 않은 TSH1 프레임: {msg}"),
            Self::DomainOrStrokeIdTooLong => {
                write!(f, "도메인 또는 스트로크 식별자가 65,535바이트를 초과했습니다.")
            }
            Self::InvalidUtf8Identifier => write!(f, "식별자가 유효한 UTF-8이 아닙니다."),
            Self::TruncatedRecordBody => write!(f, "TSHS WAL 레코드 본문이 절단되었습니다."),
            Self::CorruptRecordCrc {
                offset,
                expected,
                actual,
            } => write!(
                f,
                "TSHS WAL 레코드 CRC-32 불일치(offset={offset}, expected=0x{expected:08x}, actual=0x{actual:08x})"
            ),
            Self::IoError(msg) => write!(f, "TSHS WAL 파일 I/O 오류: {msg}"),
        }
    }
}

impl std::error::Error for HlcStrokeStoreError {}

#[derive(Debug, Clone, Copy)]
pub struct HlcStrokeBatchItem<'a> {
    pub material_domain_id: &'a str,
    pub fencing_epoch: u64,
    pub stroke_id: &'a str,
    pub tsh1_frame: &'a [u8],
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct MaterialDomainOrderKey {
    pub material_domain_id: String,
    pub fencing_epoch: u64,
    pub creation_hlc: u64,
    pub actor_id: u32,
    pub stroke_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredHlcStrokeRecord {
    pub key: MaterialDomainOrderKey,
    pub flags: u16,
    pub sample_count: u32,
    /// `None` = Tombstone (Undo 취소 레코드), `Some(tsh1_bytes)` = 활성 `TSH1` 바이너리 청크.
    pub tsh1_frame: Option<Vec<u8>>,
}

/// 방/도메인별 인메모리 WAL 위치 및 HLC 범위 메타데이터 인덱스.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RoomWalIndexEntry {
    pub min_hlc: u64,
    pub max_hlc: u64,
    pub first_file_offset: u64,
    pub frame_count: u64,
}

pub(crate) struct DecodedWalRecord<'a> {
    pub material_domain_id: &'a str,
    pub fencing_epoch: u64,
    pub creation_hlc: u64,
    pub actor_id: u32,
    pub stroke_id: &'a str,
    pub flags: u16,
    pub sample_count: u32,
    pub tsh1_frame: Option<&'a [u8]>,
    pub next_cursor: usize,
}

pub fn verify_tsh1_frame(frame: &[u8]) -> Result<(u16, u64, u32, u32), HlcStrokeStoreError> {
    if frame.len() < 28 || frame[0..4] != TSH1_MAGIC {
        return Err(HlcStrokeStoreError::InvalidTsh1Frame(
            "TSH1 매직 또는 길이 오류",
        ));
    }
    let ver = u16::from_le_bytes([frame[4], frame[5]]);
    if ver != 1 {
        return Err(HlcStrokeStoreError::InvalidTsh1Frame(
            "지원하지 않는 TSH1 버전",
        ));
    }
    let flags = u16::from_le_bytes([frame[6], frame[7]]);
    let hlc = u64::from_le_bytes([
        frame[8], frame[9], frame[10], frame[11], frame[12], frame[13], frame[14], frame[15],
    ]);
    let actor_id = u32::from_le_bytes([frame[16], frame[17], frame[18], frame[19]]);
    let samples = u32::from_le_bytes([frame[20], frame[21], frame[22], frame[23]]);
    let body_end = frame.len() - 4;
    let expected_crc = u32::from_le_bytes([
        frame[body_end],
        frame[body_end + 1],
        frame[body_end + 2],
        frame[body_end + 3],
    ]);
    if crc32_ieee(&frame[..body_end]) != expected_crc {
        return Err(HlcStrokeStoreError::InvalidTsh1Frame(
            "TSH1 내부 CRC-32 불일치",
        ));
    }
    Ok((flags, hlc, actor_id, samples))
}

#[inline]
pub(crate) fn encoded_record_len(dom_len: usize, sid_len: usize, payload_len: usize) -> usize {
    4 + TSHS_RECORD_FIXED_BYTES + dom_len + sid_len + payload_len + 4
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn encode_record_into(
    out: &mut Vec<u8>,
    dom_b: &[u8],
    fencing_epoch: u64,
    creation_hlc: u64,
    actor_id: u32,
    sid_b: &[u8],
    flags: u16,
    sample_count: u32,
    tsh1_frame: Option<&[u8]>,
) -> usize {
    let payload = tsh1_frame.unwrap_or(&[]);
    let body_len = TSHS_RECORD_FIXED_BYTES + dom_b.len() + sid_b.len() + payload.len();
    out.extend_from_slice(&(body_len as u32).to_le_bytes());
    let crc_start = out.len();
    out.push(u8::from(tsh1_frame.is_some()));
    out.push(0);
    out.extend_from_slice(&fencing_epoch.to_le_bytes());
    out.extend_from_slice(&creation_hlc.to_le_bytes());
    out.extend_from_slice(&actor_id.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&sample_count.to_le_bytes());
    out.extend_from_slice(&(dom_b.len() as u16).to_le_bytes());
    out.extend_from_slice(&(sid_b.len() as u16).to_le_bytes());
    out.extend_from_slice(dom_b);
    out.extend_from_slice(sid_b);
    out.extend_from_slice(payload);
    let crc = crc32_ieee(&out[crc_start..]);
    out.extend_from_slice(&crc.to_le_bytes());
    4 + body_len + 4
}

pub(crate) fn decode_wal_record_at(
    raw: &[u8],
    cursor: usize,
) -> Result<Option<DecodedWalRecord<'_>>, HlcStrokeStoreError> {
    if cursor + 4 > raw.len() {
        return Ok(None);
    }
    let body_len = u32::from_le_bytes([
        raw[cursor],
        raw[cursor + 1],
        raw[cursor + 2],
        raw[cursor + 3],
    ]) as usize;
    let Some(rec_end) = cursor
        .checked_add(4)
        .and_then(|v| v.checked_add(body_len))
        .and_then(|v| v.checked_add(4))
    else {
        return Ok(None);
    };
    if rec_end > raw.len() || body_len < TSHS_RECORD_FIXED_BYTES {
        return Ok(None);
    }
    let body = &raw[cursor + 4..cursor + 4 + body_len];
    let expected_crc = u32::from_le_bytes([
        raw[cursor + 4 + body_len],
        raw[cursor + 4 + body_len + 1],
        raw[cursor + 4 + body_len + 2],
        raw[cursor + 4 + body_len + 3],
    ]);
    let actual_crc = crc32_ieee(body);
    if actual_crc != expected_crc {
        return Err(HlcStrokeStoreError::CorruptRecordCrc {
            offset: cursor,
            expected: expected_crc,
            actual: actual_crc,
        });
    }
    let (is_live, fencing_epoch, creation_hlc, actor_id, flags, sample_count, dom_len, sid_len) =
        parse_fixed_header(&body[..TSHS_RECORD_FIXED_BYTES]);
    let meta_end = TSHS_RECORD_FIXED_BYTES + dom_len + sid_len;
    if meta_end > body.len() {
        return Err(HlcStrokeStoreError::TruncatedRecordBody);
    }
    let dom_str = std::str::from_utf8(
        &body[TSHS_RECORD_FIXED_BYTES..TSHS_RECORD_FIXED_BYTES + dom_len],
    )
    .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
    let sid_str = std::str::from_utf8(&body[TSHS_RECORD_FIXED_BYTES + dom_len..meta_end])
        .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
    let payload_slice = &body[meta_end..];
    let frame_opt = if is_live {
        let _ = verify_tsh1_frame(payload_slice)?;
        Some(payload_slice)
    } else {
        None
    };
    Ok(Some(DecodedWalRecord {
        material_domain_id: dom_str,
        fencing_epoch,
        creation_hlc,
        actor_id,
        stroke_id: sid_str,
        flags,
        sample_count,
        tsh1_frame: frame_opt,
        next_cursor: rec_end,
    }))
}

#[inline]
fn parse_fixed_header(hdr: &[u8]) -> (bool, u64, u64, u32, u16, u32, usize, usize) {
    let is_live = hdr[0] == 1;
    let fencing_epoch = u64::from_le_bytes([
        hdr[2], hdr[3], hdr[4], hdr[5], hdr[6], hdr[7], hdr[8], hdr[9],
    ]);
    let creation_hlc = u64::from_le_bytes([
        hdr[10], hdr[11], hdr[12], hdr[13], hdr[14], hdr[15], hdr[16], hdr[17],
    ]);
    let actor_id = u32::from_le_bytes([hdr[18], hdr[19], hdr[20], hdr[21]]);
    let flags = u16::from_le_bytes([hdr[22], hdr[23]]);
    let sample_count = u32::from_le_bytes([hdr[24], hdr[25], hdr[26], hdr[27]]);
    let dom_len = u16::from_le_bytes([hdr[28], hdr[29]]) as usize;
    let sid_len = u16::from_le_bytes([hdr[30], hdr[31]]) as usize;
    (
        is_live,
        fencing_epoch,
        creation_hlc,
        actor_id,
        flags,
        sample_count,
        dom_len,
        sid_len,
    )
}

/// 인메모리 WAL 슬라이스의 지정 방 시작 오프셋부터 `creation_hlc > since_hlc` 레코드만 선별 디코딩한다.
pub(crate) fn read_room_records_from_slice(
    raw: &[u8],
    base_offset: u64,
    room_id: &str,
    since_hlc: u64,
    max_room_frames: u64,
    seen_room_frames: &mut u64,
    out: &mut Vec<StoredHlcStrokeRecord>,
) -> Result<(), HlcStrokeStoreError> {
    let room_bytes = room_id.as_bytes();
    let mut cursor = 0usize;
    while cursor + 4 <= raw.len() && *seen_room_frames < max_room_frames {
        let body_len = u32::from_le_bytes([
            raw[cursor],
            raw[cursor + 1],
            raw[cursor + 2],
            raw[cursor + 3],
        ]) as usize;
        let Some(rec_end) = cursor
            .checked_add(4)
            .and_then(|v| v.checked_add(body_len))
            .and_then(|v| v.checked_add(4))
        else {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        };
        if rec_end > raw.len() || body_len < TSHS_RECORD_FIXED_BYTES {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        }
        let body = &raw[cursor + 4..cursor + 4 + body_len];
        let (is_live, fencing_epoch, creation_hlc, actor_id, flags, sample_count, dom_len, sid_len) =
            parse_fixed_header(&body[..TSHS_RECORD_FIXED_BYTES]);
        let meta_end = TSHS_RECORD_FIXED_BYTES + dom_len + sid_len;
        if meta_end > body.len() {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        }
        let dom_slice = &body[TSHS_RECORD_FIXED_BYTES..TSHS_RECORD_FIXED_BYTES + dom_len];
        if dom_slice != room_bytes {
            cursor = rec_end;
            continue;
        }
        *seen_room_frames += 1;
        if creation_hlc <= since_hlc {
            cursor = rec_end;
            continue;
        }
        let expected_crc = u32::from_le_bytes([
            raw[cursor + 4 + body_len],
            raw[cursor + 4 + body_len + 1],
            raw[cursor + 4 + body_len + 2],
            raw[cursor + 4 + body_len + 3],
        ]);
        let actual_crc = crc32_ieee(body);
        if actual_crc != expected_crc {
            return Err(HlcStrokeStoreError::CorruptRecordCrc {
                offset: base_offset as usize + cursor,
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        let sid_str = std::str::from_utf8(&body[TSHS_RECORD_FIXED_BYTES + dom_len..meta_end])
            .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
        let payload = &body[meta_end..];
        let frame_opt = if is_live {
            let _ = verify_tsh1_frame(payload)?;
            Some(payload.to_vec())
        } else {
            None
        };
        out.push(StoredHlcStrokeRecord {
            key: MaterialDomainOrderKey {
                material_domain_id: room_id.to_string(),
                fencing_epoch,
                creation_hlc,
                actor_id,
                stroke_id: sid_str.to_string(),
            },
            flags,
            sample_count,
            tsh1_frame: frame_opt,
        });
        cursor = rec_end;
    }
    Ok(())
}

/// 디스크 WAL 파일에서 `start_offset`으로 직접 `seek`해 해당 방의 `creation_hlc > since_hlc` 프레임만 읽는다.
#[allow(clippy::too_many_arguments)]
pub(crate) fn read_room_records_from_file(
    path: &Path,
    start_offset: u64,
    end_offset: u64,
    room_id: &str,
    since_hlc: u64,
    max_room_frames: u64,
    seen_room_frames: &mut u64,
    out: &mut Vec<StoredHlcStrokeRecord>,
) -> Result<(), HlcStrokeStoreError> {
    let mut file = File::open(path).map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
    file.seek(SeekFrom::Start(start_offset))
        .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
    let mut reader = BufReader::new(file);
    let room_bytes = room_id.as_bytes();
    let mut pos = start_offset;
    let mut dom_buf = Vec::new();
    let mut rest_buf = Vec::new();

    while pos < end_offset && *seen_room_frames < max_room_frames {
        if pos + 4 > end_offset {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        }
        let mut len_buf = [0u8; 4];
        reader
            .read_exact(&mut len_buf)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let body_len = u32::from_le_bytes(len_buf) as usize;
        let Some(rec_end) = pos
            .checked_add(4)
            .and_then(|v| v.checked_add(body_len as u64))
            .and_then(|v| v.checked_add(4))
        else {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        };
        if body_len < TSHS_RECORD_FIXED_BYTES || rec_end > end_offset {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        }
        let mut fixed_hdr = [0u8; TSHS_RECORD_FIXED_BYTES];
        reader
            .read_exact(&mut fixed_hdr)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let (is_live, fencing_epoch, creation_hlc, actor_id, flags, sample_count, dom_len, sid_len) =
            parse_fixed_header(&fixed_hdr);
        let meta_end = TSHS_RECORD_FIXED_BYTES + dom_len + sid_len;
        if meta_end > body_len {
            return Err(HlcStrokeStoreError::TruncatedRecordBody);
        }
        dom_buf.resize(dom_len, 0);
        reader
            .read_exact(&mut dom_buf)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let rest_len = body_len - TSHS_RECORD_FIXED_BYTES - dom_len;
        if dom_buf.as_slice() != room_bytes {
            reader
                .seek_relative((rest_len + 4) as i64)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            pos = rec_end;
            continue;
        }
        *seen_room_frames += 1;
        if creation_hlc <= since_hlc {
            reader
                .seek_relative((rest_len + 4) as i64)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            pos = rec_end;
            continue;
        }
        rest_buf.resize(rest_len, 0);
        reader
            .read_exact(&mut rest_buf)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let mut crc_buf = [0u8; 4];
        reader
            .read_exact(&mut crc_buf)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let expected_crc = u32::from_le_bytes(crc_buf);
        let crc_state = crc32_update(0xFFFF_FFFF, &fixed_hdr);
        let crc_state = crc32_update(crc_state, &dom_buf);
        let actual_crc = !crc32_update(crc_state, &rest_buf);
        if actual_crc != expected_crc {
            return Err(HlcStrokeStoreError::CorruptRecordCrc {
                offset: pos as usize,
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        let sid_str = std::str::from_utf8(&rest_buf[..sid_len])
            .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
        let payload = &rest_buf[sid_len..];
        let frame_opt = if is_live {
            let _ = verify_tsh1_frame(payload)?;
            Some(payload.to_vec())
        } else {
            None
        };
        out.push(StoredHlcStrokeRecord {
            key: MaterialDomainOrderKey {
                material_domain_id: room_id.to_string(),
                fencing_epoch,
                creation_hlc,
                actor_id,
                stroke_id: sid_str.to_string(),
            },
            flags,
            sample_count,
            tsh1_frame: frame_opt,
        });
        pos = rec_end;
    }
    Ok(())
}
