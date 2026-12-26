#![forbid(unsafe_code)]
//! `toonstudio-rust-db` 전용 고성능 바이너리 HLC 스트로크 WAL(Write-Ahead Log) 및 `MaterialDomain` B-Tree 저장소.
//!
//! - JSON/ORM 직렬화 없이 `TSH1` 2차 평면 `ZigZag-LEB128` 스트로크 프레임을 `TSHS` CRC-32 레코드로 영속화한다.
//! - 방/도메인별 인메모리 `(min_hlc, max_hlc, first_file_offset, frame_count)` 인덱스 + `tail_offset`을 유지해
//!   `read_since_hlc`가 방 시작 오프셋으로 직접 `seek`하고 `since_hlc >= max_hlc`일 때 O(1)로 즉시 건너뛴다.
//! - 다중 청크 배치를 단일 `Vec<u8>` 버퍼로 병합해 단일 `write_all` + `sync_data` 시스템 콜로 영속화한다.
//! - 비정상 종료(torn tail write) 시 마지막 불완전 레코드를 자동 절단하고 방 인덱스를 WAL에서 결정론적으로 재구축한다.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::ops::Bound;
use std::path::{Path, PathBuf};

use crate::hlc_stroke_codec::{
    decode_wal_record_at, encode_record_into, encoded_record_len, read_room_records_from_file,
    read_room_records_from_slice, verify_tsh1_frame as verify_tsh1_frame_codec,
    TSHS_SEGMENT_HEADER_BYTES,
};

pub use crate::hlc_stroke_codec::{
    HlcStrokeBatchItem, HlcStrokeStoreError, MaterialDomainOrderKey, RoomWalIndexEntry,
    StoredHlcStrokeRecord, TSHS_WAL_MAGIC, TSHS_WAL_VERSION,
};

/// 순수 Rust 인메모리 B-Tree 인덱스 + 방별 바이트 오프셋 인덱스 + `TSHS` CRC-32 바이너리 WAL 스트로크 원장.
#[derive(Debug)]
pub struct HlcStrokeWalStore {
    wal_bytes: Vec<u8>,
    ordered_index: BTreeMap<MaterialDomainOrderKey, StoredHlcStrokeRecord>,
    by_stroke_id: BTreeMap<String, MaterialDomainOrderKey>,
    active_by_domain: HashMap<String, usize>,
    room_index: HashMap<String, RoomWalIndexEntry>,
    tail_offset: u64,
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
            room_index: HashMap::new(),
            tail_offset: TSHS_SEGMENT_HEADER_BYTES as u64,
            active_total: 0,
            committed_records: 0,
            flushed_byte_offset: 0,
            append_file: None,
            append_path: None,
        }
    }

    pub fn verify_tsh1_frame(frame: &[u8]) -> Result<(u16, u64, u32, u32), HlcStrokeStoreError> {
        verify_tsh1_frame_codec(frame)
    }

    /// `TSH1` 바이너리 스트로크 청크를 CRC-32 WAL에 단일 패스 append하고 인덱스를 갱신한다.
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

    /// 다중 `TSH1` 스트로크 배치를 사전 전체 검증 후 단일 `Vec<u8>` 버퍼로 병합해 원자 기록한다(All-or-Nothing).
    pub fn append_tsh1_batch(
        &mut self,
        items: &[HlcStrokeBatchItem<'_>],
    ) -> Result<u32, HlcStrokeStoreError> {
        if items.is_empty() {
            return Ok(0);
        }
        let mut parsed = Vec::with_capacity(items.len());
        let mut total_bytes = 0usize;
        let mut total_samples = 0u32;

        for item in items {
            let dom_len = item.material_domain_id.len();
            let sid_len = item.stroke_id.len();
            if dom_len > u16::MAX as usize || sid_len > u16::MAX as usize {
                return Err(HlcStrokeStoreError::DomainOrStrokeIdTooLong);
            }
            let (flags, creation_hlc, actor_id, sample_count) =
                Self::verify_tsh1_frame(item.tsh1_frame)?;
            let rec_len = encoded_record_len(dom_len, sid_len, item.tsh1_frame.len());
            total_bytes = total_bytes.saturating_add(rec_len);
            total_samples = total_samples.saturating_add(sample_count);
            parsed.push((item, flags, creation_hlc, actor_id, sample_count));
        }

        // 다중 청크를 단일 연속 버퍼로 병합 인코딩해 후속 flush가 1회 write_all 시스템 콜만 수행하게 한다.
        let mut coalesced = Vec::with_capacity(total_bytes);
        let mut record_offsets = Vec::with_capacity(parsed.len());
        let mut next_offset = self.tail_offset;
        for (item, flags, creation_hlc, actor_id, sample_count) in &parsed {
            record_offsets.push(next_offset);
            let rec_len = encode_record_into(
                &mut coalesced,
                item.material_domain_id.as_bytes(),
                item.fencing_epoch,
                *creation_hlc,
                *actor_id,
                item.stroke_id.as_bytes(),
                *flags,
                *sample_count,
                Some(item.tsh1_frame),
            );
            next_offset = next_offset.saturating_add(rec_len as u64);
        }
        if self.wal_bytes.is_empty() {
            self.wal_bytes = coalesced;
        } else {
            self.wal_bytes.extend_from_slice(&coalesced);
        }
        self.tail_offset = next_offset;

        for ((item, flags, creation_hlc, actor_id, sample_count), rec_off) in
            parsed.into_iter().zip(record_offsets)
        {
            self.update_room_index(item.material_domain_id, creation_hlc, rec_off);
            self.apply_in_memory_record(
                item.material_domain_id.to_string(),
                item.fencing_epoch,
                creation_hlc,
                actor_id,
                item.stroke_id.to_string(),
                flags,
                sample_count,
                Some(item.tsh1_frame.to_vec()),
            );
            self.committed_records += 1;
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
        let rec_len = encoded_record_len(dom_b.len(), sid_b.len(), tsh1_frame.map_or(0, <[u8]>::len));
        self.wal_bytes.reserve(rec_len);
        let record_offset = self.tail_offset;
        let written = encode_record_into(
            &mut self.wal_bytes,
            dom_b,
            fencing_epoch,
            creation_hlc,
            actor_id,
            sid_b,
            flags,
            sample_count,
            tsh1_frame,
        );
        self.tail_offset = self.tail_offset.saturating_add(written as u64);
        self.update_room_index(material_domain_id, creation_hlc, record_offset);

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

    fn update_room_index(&mut self, room_id: &str, hlc: u64, record_offset: u64) {
        if let Some(entry) = self.room_index.get_mut(room_id) {
            entry.min_hlc = entry.min_hlc.min(hlc);
            entry.max_hlc = entry.max_hlc.max(hlc);
            entry.frame_count += 1;
        } else {
            self.room_index.insert(
                room_id.to_string(),
                RoomWalIndexEntry {
                    min_hlc: hlc,
                    max_hlc: hlc,
                    first_file_offset: record_offset,
                    frame_count: 1,
                },
            );
        }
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

    /// 크래시 후 WAL 바이트에서 방 오프셋 인덱스와 B-Tree를 재구축하고 torn tail을 안전 절단한다.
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

        while let Some(rec) = decode_wal_record_at(raw, cursor)? {
            store.update_room_index(rec.material_domain_id, rec.creation_hlc, cursor as u64);
            store.apply_in_memory_record(
                rec.material_domain_id.to_string(),
                rec.fencing_epoch,
                rec.creation_hlc,
                rec.actor_id,
                rec.stroke_id.to_string(),
                rec.flags,
                rec.sample_count,
                rec.tsh1_frame.map(|b| b.to_vec()),
            );
            store.committed_records += 1;
            valid_end = rec.next_cursor;
            cursor = rec.next_cursor;
        }

        store.wal_bytes.clear();
        store.wal_bytes.extend_from_slice(&raw[..valid_end]);
        store.flushed_byte_offset = valid_end;
        store.tail_offset = valid_end as u64;
        let truncated_tail_bytes = raw.len() - valid_end;
        Ok((store, truncated_tail_bytes))
    }

    /// 디스크 `.tshs` WAL 파일을 열거나 생성하고, torn tail 절단 및 방별 오프셋 인덱스 복구를 수행한다.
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
                store.tail_offset = valid_len as u64;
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
        fresh.tail_offset = fresh.flushed_byte_offset as u64;
        fresh.wal_bytes.clear();
        fresh.append_file = Some(append_file);
        fresh.append_path = Some(path.to_path_buf());
        Ok((fresh, 0))
    }

    /// 미플러시 병합 WAL 버퍼를 단일 `write_all` 호출로 지정 `Write` 대상에 기록한다.
    /// 파일 기반 저장소는 `flushed_byte_offset` 및 디스크 내구성 불일치를 막기 위해 거부하고 `flush_to_file` 사용을 강제한다.
    pub fn flush_pending_to_writer<W: Write>(
        &mut self,
        writer: &mut W,
    ) -> Result<usize, HlcStrokeStoreError> {
        if self.append_file.is_some() {
            return Err(HlcStrokeStoreError::IoError(
                "file-backed HlcStrokeWalStore는 flush_pending_to_writer 대신 flush_to_file을 사용해야 합니다"
                    .into(),
            ));
        }
        if self.flushed_byte_offset >= self.wal_bytes.len() {
            return Ok(0);
        }
        let delta = &self.wal_bytes[self.flushed_byte_offset..];
        writer
            .write_all(delta)
            .map_err(|e| HlcStrokeStoreError::IoError(e.to_string()))?;
        let written = delta.len();
        self.flushed_byte_offset = self.wal_bytes.len();
        Ok(written)
    }

    /// 마지막 디스크 플러시 이후 병합된 WAL 증분 바이트를 단일 `write_all` + `sync_data`로 영속화한다.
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

    /// 방별 인덱스로 `first_file_offset`에 직접 `seek`해 `creation_hlc > since_hlc` 프레임만 반환한다.
    ///
    /// 방이 없거나 `since_hlc >= max_hlc`이면 디스크 I/O·스캔 없이 O(1)로 빈 벡터를 반환한다.
    pub fn read_since_hlc(
        &self,
        room_id: &str,
        since_hlc: u64,
    ) -> Result<Vec<StoredHlcStrokeRecord>, HlcStrokeStoreError> {
        let Some(meta) = self.room_index.get(room_id) else {
            return Ok(Vec::new());
        };
        if since_hlc >= meta.max_hlc {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        let mut seen_room_frames = 0u64;
        if let Some(path) = self.append_path.as_deref() {
            let flushed_end = self.flushed_byte_offset as u64;
            if meta.first_file_offset < flushed_end {
                read_room_records_from_file(
                    path,
                    meta.first_file_offset,
                    flushed_end,
                    room_id,
                    since_hlc,
                    meta.frame_count,
                    &mut seen_room_frames,
                    &mut out,
                )?;
            }
            if seen_room_frames < meta.frame_count && !self.wal_bytes.is_empty() {
                let mem_start = meta.first_file_offset.saturating_sub(flushed_end) as usize;
                if mem_start < self.wal_bytes.len() {
                    read_room_records_from_slice(
                        &self.wal_bytes[mem_start..],
                        flushed_end + mem_start as u64,
                        room_id,
                        since_hlc,
                        meta.frame_count,
                        &mut seen_room_frames,
                        &mut out,
                    )?;
                }
            }
        } else {
            let start = meta.first_file_offset as usize;
            if start < self.wal_bytes.len() {
                read_room_records_from_slice(
                    &self.wal_bytes[start..],
                    meta.first_file_offset,
                    room_id,
                    since_hlc,
                    meta.frame_count,
                    &mut seen_room_frames,
                    &mut out,
                )?;
            }
        }
        Ok(out)
    }

    /// 지정 방/도메인의 인메모리 WAL 위치·HLC 범위 메타데이터를 조회한다.
    pub fn room_index_entry(&self, room_id: &str) -> Option<RoomWalIndexEntry> {
        self.room_index.get(room_id).copied()
    }

    /// 현재 WAL 스트림의 논리적 끝 바이트 오프셋을 반환한다.
    pub fn tail_offset(&self) -> u64 {
        self.tail_offset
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
#[path = "hlc_stroke_store_tests.rs"]
mod tests;
