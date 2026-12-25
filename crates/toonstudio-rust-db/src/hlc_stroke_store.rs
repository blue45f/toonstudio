#![forbid(unsafe_code)]
//! `toonstudio-rust-db` 전용 고성능 바이너리 HLC 스트로크 WAL(Write-Ahead Log) 및 `MaterialDomain` B-Tree 저장소.
//!
//! - JSON/ORM 직렬화 없이 `TSH1` 2차 평면 `ZigZag-LEB128` 스트로크 프레임을 `TSHS` CRC-32 레코드로 영속화한다.
//! - `append_tsh1_batch` 그룹 커밋(Group Commit)과 증분 파일 플러시(`flush_to_file`)로 다중 획 배치를 단일 `write_all` + `sync_data`로 영속화한다.
//! - 비정상 종료(torn tail write) 시 마지막 불완전 레코드를 디스크와 메모리에서 자동 절단해 결정론적으로 복구한다.
//! - `(material_domain_id, fencing_epoch, creation_hlc, actor_id, stroke_id)` 복합 키 순서로 O(log N + K) 범위 스캔을 제공한다.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::ops::Bound;
use std::path::{Path, PathBuf};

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

/// 순수 Rust 인메모리 B-Tree 인덱스 + `TSHS` CRC-32 바이너리 WAL 스트로크 원장.
#[derive(Debug)]
pub struct HlcStrokeWalStore {
    wal_bytes: Vec<u8>,
    ordered_index: BTreeMap<MaterialDomainOrderKey, StoredHlcStrokeRecord>,
    by_stroke_id: BTreeMap<String, MaterialDomainOrderKey>,
    active_by_domain: HashMap<String, usize>,
    active_total: usize,
    committed_records: u64,
    flushed_byte_offset: usize,
    append_file: Option<File>,
    append_path: Option<PathBuf>,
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
            active_by_domain: HashMap::new(),
            active_total: 0,
            committed_records: 0,
            flushed_byte_offset: 0,
            append_file: None,
            append_path: None,
        }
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

    /// 다중 `TSH1` 스트로크 배치를 사전 전체 검증 후 단일 메모리 예약(O(1) Group Commit)으로 원자 기록한다.
    /// 배치 내 단 1개 프레임이라도 손상되었으면 WAL 바이트를 단 1바이트도 변경하지 않는다(All-or-Nothing).
    pub fn append_tsh1_batch(
        &mut self,
        items: &[HlcStrokeBatchItem<'_>],
    ) -> Result<u32, HlcStrokeStoreError> {
        if items.is_empty() {
            return Ok(0);
        }
        let mut parsed = Vec::with_capacity(items.len());
        let mut total_reserve = 0usize;
        let mut total_samples = 0u32;

        for item in items {
            let dom_len = item.material_domain_id.len();
            let sid_len = item.stroke_id.len();
            if dom_len > u16::MAX as usize || sid_len > u16::MAX as usize {
                return Err(HlcStrokeStoreError::DomainOrStrokeIdTooLong);
            }
            let (flags, creation_hlc, actor_id, sample_count) =
                Self::verify_tsh1_frame(item.tsh1_frame)?;
            let body_len = TSHS_RECORD_FIXED_BYTES + dom_len + sid_len + item.tsh1_frame.len();
            total_reserve = total_reserve.saturating_add(4 + body_len + 4);
            total_samples = total_samples.saturating_add(sample_count);
            parsed.push((item, flags, creation_hlc, actor_id, sample_count));
        }

        self.wal_bytes.reserve(total_reserve);
        for (item, flags, creation_hlc, actor_id, sample_count) in parsed {
            self.write_record(
                item.material_domain_id,
                item.fencing_epoch,
                creation_hlc,
                actor_id,
                item.stroke_id,
                flags,
                sample_count,
                Some(item.tsh1_frame),
            )?;
        }
        Ok(total_samples)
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
        self.wal_bytes
            .push(if tsh1_frame.is_some() { 1 } else { 0 });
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

    fn inc_active_count(&mut self, domain: &str) {
        self.active_total += 1;
        if let Some(cnt) = self.active_by_domain.get_mut(domain) {
            *cnt += 1;
        } else {
            self.active_by_domain.insert(domain.to_string(), 1);
        }
    }

    fn dec_active_count(&mut self, domain: &str) {
        self.active_total = self.active_total.saturating_sub(1);
        if let Some(cnt) = self.active_by_domain.get_mut(domain) {
            *cnt = cnt.saturating_sub(1);
            if *cnt == 0 {
                self.active_by_domain.remove(domain);
            }
        }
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
                if prev.key.creation_hlc > creation_hlc
                    && tsh1_frame.is_some()
                    && prev.tsh1_frame.is_none()
                {
                    let keep_id = prev.key.stroke_id.clone();
                    self.by_stroke_id.insert(keep_id, prev.key.clone());
                    self.ordered_index.insert(prev.key.clone(), prev);
                    return;
                }
                if prev.tsh1_frame.is_some() {
                    self.dec_active_count(&prev.key.material_domain_id);
                }
            }
        }
        if tsh1_frame.is_some() {
            self.inc_active_count(&material_domain_id);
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
            let body_len = u32::from_le_bytes([
                raw[cursor],
                raw[cursor + 1],
                raw[cursor + 2],
                raw[cursor + 3],
            ]) as usize;
            let rec_end = cursor + 4 + body_len + 4;
            if rec_end > raw.len() || body_len < TSHS_RECORD_FIXED_BYTES {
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
            let dom_str = std::str::from_utf8(
                &body[TSHS_RECORD_FIXED_BYTES..TSHS_RECORD_FIXED_BYTES + dom_len],
            )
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
        store.flushed_byte_offset = valid_end;
        let truncated_tail_bytes = raw.len() - valid_end;
        Ok((store, truncated_tail_bytes))
    }

    /// 디스크 상의 `.tshs` WAL 파일을 열거나 생성하고, 비정상 종료 torn tail이 있으면 디스크에서도 안전 절단해 복구한다.
    pub fn open_or_recover_file(path: &Path) -> Result<(Self, usize), HlcStrokeStoreError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            }
        }
        if path.exists() {
            let raw = fs::read(path).map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            if !raw.is_empty() {
                let (mut store, truncated) = Self::recover_from_wal_bytes(&raw)?;
                let valid_len = store.wal_bytes.len();
                if truncated > 0 {
                    let file = OpenOptions::new()
                        .write(true)
                        .open(path)
                        .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                    file.set_len(valid_len as u64)
                        .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                    file.sync_all()
                        .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                }
                let append_file = OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(path)
                    .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                store.wal_bytes.clear();
                store.wal_bytes.shrink_to(4096);
                store.flushed_byte_offset = valid_len;
                store.append_file = Some(append_file);
                store.append_path = Some(path.to_path_buf());
                return Ok((store, truncated));
            }
        }
        let mut fresh = Self::new();
        {
            let mut init_file = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(path)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            init_file
                .write_all(&fresh.wal_bytes)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            init_file
                .sync_data()
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        }
        let append_file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        fresh.flushed_byte_offset = fresh.wal_bytes.len();
        fresh.wal_bytes.clear();
        fresh.append_file = Some(append_file);
        fresh.append_path = Some(path.to_path_buf());
        Ok((fresh, 0))
    }

    /// 마지막 디스크 플러시 이후 새로 추가된 WAL 증분 바이트만 단일 `write_all` + `sync_data`로 영속화한다.
    pub fn flush_to_file(&mut self, path: &Path) -> Result<usize, HlcStrokeStoreError> {
        if self.append_file.is_some() {
            if self.append_path.as_deref() != Some(path) {
                return Err(HlcStrokeStoreError::IoError(
                    "file-backed HlcStrokeWalStore flush path mismatch".into(),
                ));
            }
            if let Some(ref mut file) = self.append_file {
                if self.wal_bytes.is_empty() {
                    return Ok(0);
                }
                file.write_all(&self.wal_bytes)
                    .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                file.sync_data()
                    .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
                let written = self.wal_bytes.len();
                self.flushed_byte_offset = self.flushed_byte_offset.saturating_add(written);
                self.wal_bytes.clear();
                return Ok(written);
            }
        }
        if self.flushed_byte_offset >= self.wal_bytes.len() && path.exists() {
            return Ok(0);
        }
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
            }
        }
        let write_from = if path.exists() && self.flushed_byte_offset > 0 {
            self.flushed_byte_offset
        } else {
            0
        };
        let delta = &self.wal_bytes[write_from..];
        let mut file = if write_from == 0 {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(path)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?
        } else {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
                .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?
        };
        file.write_all(delta)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        file.sync_data()
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let written = delta.len();
        self.flushed_byte_offset = self.wal_bytes.len();
        Ok(written)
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

    pub fn active_domain_stroke_count(&self, scoped_domain: &str) -> usize {
        self.active_by_domain
            .get(scoped_domain)
            .copied()
            .unwrap_or(0)
    }

    pub fn active_stroke_count(&self) -> usize {
        self.active_total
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

        let mut crashed_wal = store.wal_bytes().to_vec();
        crashed_wal.extend_from_slice(&[
            0x40, 0x00, 0x00, 0x00, 0x01, 0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF,
        ]);

        let (recovered, truncated) =
            HlcStrokeWalStore::recover_from_wal_bytes(&crashed_wal).unwrap();
        assert_eq!(truncated, 11);
        assert_eq!(recovered.committed_records(), 4);
        let rec_active = recovered.scan_active_domain_strokes("wet-oil-cut1");
        assert_eq!(rec_active.len(), 2);
        assert_eq!(rec_active[0].key.stroke_id, "st-early");
        assert_eq!(rec_active[1].key.stroke_id, "st-late");
    }

    #[test]
    fn group_commit_batch_and_incremental_file_flush_survive_disk_torn_tail_restart() {
        let tmp_path = std::env::temp_dir().join(format!(
            "toonstudio-hlc-wal-test-{}.tshs",
            std::process::id()
        ));
        let _ = fs::remove_file(&tmp_path);

        let (mut store, init_trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
        assert_eq!(init_trunc, 0);

        let f1 = build_valid_tsh1((5_000_u64 << 16) | 1, 11, 10, &[10, 20, 30]);
        let f2 = build_valid_tsh1((5_010_u64 << 16) | 2, 11, 20, &[40, 50]);

        // 손상 프레임이 섞인 배치는 원자적으로 거부되어야 한다.
        let mut bad_f2 = f2.clone();
        bad_f2[24] ^= 0x55;
        let len_before = store.wal_bytes().len();
        assert!(store
            .append_tsh1_batch(&[
                HlcStrokeBatchItem {
                    material_domain_id: "cut-99:ink",
                    fencing_epoch: 1,
                    stroke_id: "s-ok",
                    tsh1_frame: &f1,
                },
                HlcStrokeBatchItem {
                    material_domain_id: "cut-99:ink",
                    fencing_epoch: 1,
                    stroke_id: "s-bad",
                    tsh1_frame: &bad_f2,
                },
            ])
            .is_err());
        assert_eq!(store.wal_bytes().len(), len_before);

        let samples = store
            .append_tsh1_batch(&[
                HlcStrokeBatchItem {
                    material_domain_id: "cut-99:ink",
                    fencing_epoch: 2,
                    stroke_id: "s-2",
                    tsh1_frame: &f2,
                },
                HlcStrokeBatchItem {
                    material_domain_id: "cut-99:ink",
                    fencing_epoch: 1,
                    stroke_id: "s-1",
                    tsh1_frame: &f1,
                },
            ])
            .unwrap();
        assert_eq!(samples, 30);
        let written = store.flush_to_file(&tmp_path).unwrap();
        assert!(written > 60);
        assert_eq!(store.flush_to_file(&tmp_path).unwrap(), 0);

        // 디스크 파일 끝에 9바이트 torn tail 강제 주입 후 재오픈 복구 검증
        {
            let mut file = OpenOptions::new().append(true).open(&tmp_path).unwrap();
            file.write_all(&[0x99, 0x00, 0x00, 0x00, 1, 2, 3, 4, 5])
                .unwrap();
            file.sync_all().unwrap();
        }
        let (reopened, disk_trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
        assert_eq!(disk_trunc, 9);
        let active = reopened.scan_active_domain_strokes("cut-99:ink");
        assert_eq!(active.len(), 2);
        assert_eq!(active[0].key.stroke_id, "s-1");
        assert_eq!(active[1].key.stroke_id, "s-2");

        let _ = fs::remove_file(&tmp_path);
    }
}
