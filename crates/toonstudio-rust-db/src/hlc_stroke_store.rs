#![forbid(unsafe_code)]
//! `toonstudio-rust-db` 전용 고성능 바이너리 HLC 스트로크 WAL(Write-Ahead Log) 및 `MaterialDomain` B-Tree 저장소.
//!
//! - JSON/ORM 직렬화 없이 `TSH1` 2차 평면 `ZigZag-LEB128` 스트로크 프레임을 `TSHS` CRC-32 레코드로 영속화한다.
//! - 비정상 종료(torn tail write) 시 마지막 불완전 레코드를 자동 절단해 결정론적으로 복구한다.
//! - `(material_domain_id, fencing_epoch, creation_hlc, actor_id, stroke_id)` 복합 키 순서로 O(log N + K) 범위 스캔을 제공한다.

use std::collections::BTreeMap;
use std::ops::Bound;

use crate::checksum_crypto::crc32_ieee;

pub const TSHS_WAL_MAGIC: [u8; 4] = *b"TSHS";
pub const TSHS_WAL_VERSION: u16 = 1;
const TSHS_SEGMENT_HEADER_BYTES: usize = 8;
const TSHS_RECORD_FIXED_BYTES: usize = 32;
const TSH1_MAGIC: [u8; 4] = *b"TSH1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HlcStrokeStoreError {
    InvalidSegmentHeader,
    InvalidTsh1Frame(&'static str),
    DomainOrStrokeIdTooLong,
    InvalidUtf8Identifier,
    TruncatedRecordBody,
    CorruptRecordCrc { offset: usize, expected: u32, actual: u32 },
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

/// 순수 Rust 인메모리 B-Tree 인덱스 + `TSHS` CRC-32 바이너리 WAL 스트로크 원장.
#[derive(Debug, Clone)]
pub struct HlcStrokeWalStore {
    wal_bytes: Vec<u8>,
    ordered_index: BTreeMap<MaterialDomainOrderKey, StoredHlcStrokeRecord>,
    by_stroke_id: BTreeMap<String, MaterialDomainOrderKey>,
    committed_records: u64,
}

impl Default for HlcStrokeWalStore {
    fn default() -> Self {
        Self::new()
    }
}

impl HlcStrokeWalStore {
    pub fn new() -> Self {
        let mut wal_bytes = Vec::with_capacity(4096);
        wal_bytes.extend_from_slice(&TSHS_WAL_MAGIC);
        wal_bytes.extend_from_slice(&TSHS_WAL_VERSION.to_le_bytes());
        wal_bytes.extend_from_slice(&0u16.to_le_bytes());
        Self {
            wal_bytes,
            ordered_index: BTreeMap::new(),
            by_stroke_id: BTreeMap::new(),
            committed_records: 0,
        }
    }

    pub fn verify_tsh1_frame(frame: &[u8]) -> Result<(u16, u64, u32, u32), HlcStrokeStoreError> {
        if frame.len() < 28 || frame[0..4] != TSH1_MAGIC {
            return Err(HlcStrokeStoreError::InvalidTsh1Frame("TSH1 매직 또는 길이 오류"));
        }
        let ver = u16::from_le_bytes([frame[4], frame[5]]);
        if ver != 1 {
            return Err(HlcStrokeStoreError::InvalidTsh1Frame("지원하지 않는 TSH1 버전"));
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
            return Err(HlcStrokeStoreError::InvalidTsh1Frame("TSH1 내부 CRC-32 불일치"));
        }
        Ok((flags, hlc, actor_id, samples))
    }

    /// `TSH1` 바이너리 스트로크 청크를 CRC-32 WAL에 단일 패스 append하고 B-Tree 인덱스를 갱신한다.
    pub fn append_tsh1_stroke(
        &mut self,
        material_domain_id: &str,
        fencing_epoch: u64,
        stroke_id: &str,
        tsh1_frame: &[u8],
    ) -> Result<(), HlcStrokeStoreError> {
        let (flags, creation_hlc, actor_id, sample_count) = Self::verify_tsh1_frame(tsh1_frame)?;
        self.write_record(
            material_domain_id,
            fencing_epoch,
            creation_hlc,
            actor_id,
            stroke_id,
            flags,
            sample_count,
            Some(tsh1_frame),
        )
    }

    /// 스트로크 삭제(Undo Tombstone)를 WAL에 기록한다.
    pub fn append_tombstone(
        &mut self,
        material_domain_id: &str,
        fencing_epoch: u64,
        creation_hlc: u64,
        actor_id: u32,
        stroke_id: &str,
    ) -> Result<(), HlcStrokeStoreError> {
        self.write_record(
            material_domain_id,
            fencing_epoch,
            creation_hlc,
            actor_id,
            stroke_id,
            0,
            0,
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn write_record(
        &mut self,
        material_domain_id: &str,
        fencing_epoch: u64,
        creation_hlc: u64,
        actor_id: u32,
        stroke_id: &str,
        flags: u16,
        sample_count: u32,
        tsh1_frame: Option<&[u8]>,
    ) -> Result<(), HlcStrokeStoreError> {
        let dom_b = material_domain_id.as_bytes();
        let sid_b = stroke_id.as_bytes();
        if dom_b.len() > u16::MAX as usize || sid_b.len() > u16::MAX as usize {
            return Err(HlcStrokeStoreError::DomainOrStrokeIdTooLong);
        }
        let payload = tsh1_frame.unwrap_or(&[]);
        let body_len = TSHS_RECORD_FIXED_BYTES + dom_b.len() + sid_b.len() + payload.len();
        self.wal_bytes.reserve(4 + body_len + 4);
        self.wal_bytes
            .extend_from_slice(&(body_len as u32).to_le_bytes());
        let crc_start = self.wal_bytes.len();
        self.wal_bytes.push(if tsh1_frame.is_some() { 1 } else { 0 });
        self.wal_bytes.push(0);
        self.wal_bytes
            .extend_from_slice(&fencing_epoch.to_le_bytes());
        self.wal_bytes
            .extend_from_slice(&creation_hlc.to_le_bytes());
        self.wal_bytes.extend_from_slice(&actor_id.to_le_bytes());
        self.wal_bytes.extend_from_slice(&flags.to_le_bytes());
        self.wal_bytes
            .extend_from_slice(&sample_count.to_le_bytes());
        self.wal_bytes
            .extend_from_slice(&(dom_b.len() as u16).to_le_bytes());
        self.wal_bytes
            .extend_from_slice(&(sid_b.len() as u16).to_le_bytes());
        self.wal_bytes.extend_from_slice(dom_b);
        self.wal_bytes.extend_from_slice(sid_b);
        self.wal_bytes.extend_from_slice(payload);
        let crc = crc32_ieee(&self.wal_bytes[crc_start..]);
        self.wal_bytes.extend_from_slice(&crc.to_le_bytes());

        self.apply_in_memory_record(
            material_domain_id.to_string(),
            fencing_epoch,
            creation_hlc,
            actor_id,
            stroke_id.to_string(),
            flags,
            sample_count,
            tsh1_frame.map(|b| b.to_vec()),
        );
        self.committed_records += 1;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn apply_in_memory_record(
        &mut self,
        material_domain_id: String,
        fencing_epoch: u64,
        creation_hlc: u64,
        actor_id: u32,
        stroke_id: String,
        flags: u16,
        sample_count: u32,
        tsh1_frame: Option<Vec<u8>>,
    ) {
        if let Some(prev_key) = self.by_stroke_id.remove(&stroke_id) {
            if let Some(prev) = self.ordered_index.remove(&prev_key) {
                // 더 오래된 HLC 레코드가 역순으로 들어온 경우 최신 상태 유지
                if prev.key.creation_hlc > creation_hlc && tsh1_frame.is_some() && prev.tsh1_frame.is_none() {
                    let keep_id = prev.key.stroke_id.clone();
                    self.by_stroke_id.insert(keep_id, prev.key.clone());
                    self.ordered_index.insert(prev.key.clone(), prev);
                    return;
                }
            }
        }
        let key = MaterialDomainOrderKey {
            material_domain_id,
            fencing_epoch,
            creation_hlc,
            actor_id,
            stroke_id: stroke_id.clone(),
        };
        self.by_stroke_id.insert(stroke_id, key.clone());
        self.ordered_index.insert(
            key.clone(),
            StoredHlcStrokeRecord {
                key,
                flags,
                sample_count,
                tsh1_frame,
            },
        );
    }

    /// 크래시 후 디스크/스냅샷 WAL 바이트에서 복구한다. 마지막 레코드가 절단된 경우(torn tail) 안전하게 절단한다.
    pub fn recover_from_wal_bytes(raw: &[u8]) -> Result<(Self, usize), HlcStrokeStoreError> {
        if raw.len() < TSHS_SEGMENT_HEADER_BYTES || raw[0..4] != TSHS_WAL_MAGIC {
            return Err(HlcStrokeStoreError::InvalidSegmentHeader);
        }
        let ver = u16::from_le_bytes([raw[4], raw[5]]);
        if ver != TSHS_WAL_VERSION {
            return Err(HlcStrokeStoreError::InvalidSegmentHeader);
        }
        let mut store = Self::new();
        let mut cursor = TSHS_SEGMENT_HEADER_BYTES;
        let mut valid_end = cursor;

        while cursor + 4 <= raw.len() {
            let body_len =
                u32::from_le_bytes([raw[cursor], raw[cursor + 1], raw[cursor + 2], raw[cursor + 3]])
                    as usize;
            let rec_end = cursor + 4 + body_len + 4;
            if rec_end > raw.len() || body_len < TSHS_RECORD_FIXED_BYTES {
                // 비정상 종료로 인해 마지막 레코드가 절반만 기록된 torn tail -> 안전 절단
                break;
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
            let is_live = body[0] == 1;
            let fencing_epoch = u64::from_le_bytes([
                body[2], body[3], body[4], body[5], body[6], body[7], body[8], body[9],
            ]);
            let creation_hlc = u64::from_le_bytes([
                body[10], body[11], body[12], body[13], body[14], body[15], body[16], body[17],
            ]);
            let actor_id = u32::from_le_bytes([body[18], body[19], body[20], body[21]]);
            let flags = u16::from_le_bytes([body[22], body[23]]);
            let sample_count = u32::from_le_bytes([body[24], body[25], body[26], body[27]]);
            let dom_len = u16::from_le_bytes([body[28], body[29]]) as usize;
            let sid_len = u16::from_le_bytes([body[30], body[31]]) as usize;
            let meta_end = TSHS_RECORD_FIXED_BYTES + dom_len + sid_len;
            if meta_end > body.len() {
                return Err(HlcStrokeStoreError::TruncatedRecordBody);
            }
            let dom_str = std::str::from_utf8(&body[TSHS_RECORD_FIXED_BYTES..TSHS_RECORD_FIXED_BYTES + dom_len])
                .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
            let sid_str = std::str::from_utf8(&body[TSHS_RECORD_FIXED_BYTES + dom_len..meta_end])
                .map_err(|_| HlcStrokeStoreError::InvalidUtf8Identifier)?;
            let payload_slice = &body[meta_end..];
            let frame_opt = if is_live {
                let _ = Self::verify_tsh1_frame(payload_slice)?;
                Some(payload_slice.to_vec())
            } else {
                None
            };

            store.apply_in_memory_record(
                dom_str.to_string(),
                fencing_epoch,
                creation_hlc,
                actor_id,
                sid_str.to_string(),
                flags,
                sample_count,
                frame_opt,
            );
            store.committed_records += 1;
            valid_end = rec_end;
            cursor = rec_end;
        }

        store.wal_bytes.clear();
        store.wal_bytes.extend_from_slice(&raw[..valid_end]);
        let truncated_tail_bytes = raw.len() - valid_end;
        Ok((store, truncated_tail_bytes))
    }

    /// 지정 `MaterialDomain`의 활성 획들을 `(fencing_epoch, creation_hlc, actor_id, stroke_id)` 정본 순서로 O(log N + K) 스캔한다.
    pub fn scan_active_domain_strokes(
        &self,
        material_domain_id: &str,
    ) -> Vec<&StoredHlcStrokeRecord> {
        let lower = MaterialDomainOrderKey {
            material_domain_id: material_domain_id.to_string(),
            fencing_epoch: 0,
            creation_hlc: 0,
            actor_id: 0,
            stroke_id: String::new(),
        };
        let upper = MaterialDomainOrderKey {
            material_domain_id: material_domain_id.to_string(),
            fencing_epoch: u64::MAX,
            creation_hlc: u64::MAX,
            actor_id: u32::MAX,
            stroke_id: "\u{10FFFF}".to_string(),
        };
        self.ordered_index
            .range((Bound::Included(&lower), Bound::Included(&upper)))
            .filter_map(|(_, rec)| rec.tsh1_frame.as_ref().map(|_| rec))
            .collect()
    }

    pub fn wal_bytes(&self) -> &[u8] {
        &self.wal_bytes
    }

    pub fn committed_records(&self) -> u64 {
        self.committed_records
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_valid_tsh1(hlc: u64, actor: u32, samples: u32, body: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(28 + body.len());
        out.extend_from_slice(b"TSH1");
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&hlc.to_le_bytes());
        out.extend_from_slice(&actor.to_le_bytes());
        out.extend_from_slice(&samples.to_le_bytes());
        out.extend_from_slice(body);
        let crc = crc32_ieee(&out);
        out.extend_from_slice(&crc.to_le_bytes());
        out
    }

    #[test]
    fn wal_orders_material_domain_by_fencing_epoch_and_recovers_from_torn_tail_crash() {
        let mut store = HlcStrokeWalStore::new();
        let f_late_epoch = build_valid_tsh1((1_000_u64 << 16) | 1, 7, 12, &[1, 2, 3, 4]);
        let f_early_epoch = build_valid_tsh1(2_000_u64 << 16, 8, 9, &[5, 6, 7]);
        let f_undone = build_valid_tsh1((1_500_u64 << 16) | 2, 7, 5, &[9, 9]);

        store
            .append_tsh1_stroke("wet-oil-cut1", 2, "st-late", &f_late_epoch)
            .unwrap();
        store
            .append_tsh1_stroke("wet-oil-cut1", 1, "st-early", &f_early_epoch)
            .unwrap();
        store
            .append_tsh1_stroke("wet-oil-cut1", 1, "st-undo", &f_undone)
            .unwrap();
        store
            .append_tombstone("wet-oil-cut1", 1, (1_500_u64 << 16) | 2, 7, "st-undo")
            .unwrap();

        let active = store.scan_active_domain_strokes("wet-oil-cut1");
        assert_eq!(active.len(), 2);
        assert_eq!(active[0].key.stroke_id, "st-early");
        assert_eq!(active[1].key.stroke_id, "st-late");

        // 비정상 종료로 인해 마지막에 11바이트 쓰레기(torn write)가 붙은 WAL 시뮬레이션
        let mut crashed_wal = store.wal_bytes().to_vec();
        crashed_wal.extend_from_slice(&[0x40, 0x00, 0x00, 0x00, 0x01, 0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]);

        let (recovered, truncated) = HlcStrokeWalStore::recover_from_wal_bytes(&crashed_wal).unwrap();
        assert_eq!(truncated, 11);
        assert_eq!(recovered.committed_records(), 4);
        let rec_active = recovered.scan_active_domain_strokes("wet-oil-cut1");
        assert_eq!(rec_active.len(), 2);
        assert_eq!(rec_active[0].key.stroke_id, "st-early");
        assert_eq!(rec_active[1].key.stroke_id, "st-late");
    }
}
