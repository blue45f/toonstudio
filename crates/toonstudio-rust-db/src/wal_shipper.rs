#![forbid(unsafe_code)]
//! R2 WAL 세그먼트 스트리밍 아카이브 (`If-None-Match: *` CAS / `If-Match` 매니페스트 / 보존 장벽).

use crate::checksum_crypto::sha256_hex;
use crate::mvcc_txn::MvccStorageEngine;
use crate::pager_buffer::DbFileHeader;
use crate::storage_traits::{Lsn, PageDevice, ToonDbError, TxnId, PAGE_SIZE};
use crate::wal_journal::{
    parse_wal_frames_for_shipper, RawWalTailSlice, WalJournal, WalReadCursor, WAL_HEADER_SIZE,
};
use crate::wal_segment::{encode_wal_segment, WalSegmentFrame};
pub use crate::wal_archive_types::{
    ArchiveManifest, ArchivePutMode, ArchivePutResult, ArchiveSegmentEntry,
    InMemoryWalArchiveTransport, ShipReport, WalArchiveTransport, WalShipperState,
};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
struct PreparedSegmentPayload {
    seq: u64,
    frame_count: usize,
    first_lsn: Lsn,
    last_lsn: Lsn,
    first_txn_id: TxnId,
    last_txn_id: TxnId,
    min_clock_ms: u64,
    max_clock_ms: u64,
    payload_crc32: u32,
    seg_sha_hex: String,
    seg_bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct PreparedWalSegment {
    timeline_id_hex: String,
    floor_lsn: Lsn,
    payload: Option<PreparedSegmentPayload>,
}

/// 락 내부에서 추출한 원시 WAL 테일 조각.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapturedWalTail {
    pub timeline_id: [u8; 16],
    pub tail: RawWalTailSlice,
}

/// 재시도 멱등성을 보장하기 위해 인코딩 완료된 대기 WAL 세그먼트와 다음 읽기 커서.
#[derive(Debug, Clone)]
pub struct PendingWalSegment {
    pub prepared: PreparedWalSegment,
    pub next_cursor: WalReadCursor,
}

pub struct WalShipper {
    state_path: Option<PathBuf>,
    state: WalShipperState,
    read_cursor: WalReadCursor,
    pending_segment: Option<PendingWalSegment>,
}

impl WalShipper {
    pub fn open(state_path: Option<&Path>) -> Result<Self, ToonDbError> {
        let state = match state_path {
            Some(path) if path.exists() => {
                let raw = std::fs::read_to_string(path)?;
                serde_json::from_str::<WalShipperState>(&raw).map_err(|e| {
                    ToonDbError::Serialization(format!("WAL shipper 상태 파싱 실패: {e}"))
                })?
            }
            _ => WalShipperState {
                next_segment_seq: 1,
                ..WalShipperState::default()
            },
        };
        Ok(Self {
            state_path: state_path.map(PathBuf::from),
            state,
            read_cursor: WalReadCursor::default(),
            pending_segment: None,
        })
    }

    pub fn state(&self) -> &WalShipperState {
        &self.state
    }

    pub fn read_cursor(&self) -> WalReadCursor {
        self.read_cursor
    }

    pub fn pending_segment(&self) -> Option<&PendingWalSegment> {
        self.pending_segment.as_ref()
    }

    pub fn set_base_snapshot_anchor<T: WalArchiveTransport>(
        &mut self,
        transport: &mut T,
        prefix: &str,
        timeline_id: [u8; 16],
        snapshot_key: &str,
        snapshot_lsn: Lsn,
    ) -> Result<(), ToonDbError> {
        let tid_hex = hex_encode(&timeline_id);
        let manifest_key = manifest_object_key(prefix);
        let (mut manifest, etag) = load_or_init_manifest(transport, &manifest_key, &tid_hex)?;
        verify_timeline_match(&manifest, &tid_hex)?;
        manifest.base_snapshot_key = Some(snapshot_key.to_string());
        manifest.base_snapshot_lsn = snapshot_lsn;
        manifest.confirmed_shipped_lsn = manifest.confirmed_shipped_lsn.max(snapshot_lsn);
        let next_etag = store_manifest_cas(transport, &manifest_key, &manifest, etag)?;
        self.state.timeline_id_hex = tid_hex;
        self.state.last_snapshot_key = Some(snapshot_key.to_string());
        self.state.confirmed_shipped_lsn = self.state.confirmed_shipped_lsn.max(snapshot_lsn);
        self.state.manifest_etag = Some(next_etag);
        if self
            .pending_segment
            .as_ref()
            .and_then(|p| p.prepared.payload.as_ref())
            .is_some_and(|p| p.last_lsn <= snapshot_lsn)
        {
            self.pending_segment = None;
        }
        self.persist_state()
    }

    pub fn load_remote_floor<T: WalArchiveTransport>(
        &self,
        transport: &T,
        prefix: &str,
    ) -> Result<(Option<ArchiveManifest>, Option<String>, Lsn), ToonDbError> {
        let manifest_key = manifest_object_key(prefix);
        let (remote_manifest, etag) = match transport.get_object_with_etag(&manifest_key)? {
            Some((raw, etag)) => {
                let m: ArchiveManifest = serde_json::from_slice(&raw).map_err(|e| {
                    ToonDbError::Serialization(format!("매니페스트 디코딩 실패: {e}"))
                })?;
                (Some(m), Some(etag))
            }
            None => (None, None),
        };
        let remote_lsn = remote_manifest
            .as_ref()
            .map_or(0, |m| m.confirmed_shipped_lsn);
        let floor_lsn = remote_lsn.max(self.state.confirmed_shipped_lsn);
        Ok((remote_manifest, etag, floor_lsn))
    }

    /// 락 내부에서는 증분 WAL 원시 바이트만 복사하고 즉시 반환한다.
    pub fn capture_raw_wal_tail<D: PageDevice>(
        &self,
        engine: &mut MvccStorageEngine<D, WalJournal>,
        floor_lsn: Lsn,
    ) -> Result<CapturedWalTail, ToonDbError> {
        let timeline_id = ensure_active_timeline(engine)?;
        let wal_seed = engine.wal().frame_seed();
        let (expected_seq, start_offset) = if self.read_cursor.frame_seed == wal_seed
            && floor_lsn >= self.read_cursor.shipped_lsn
        {
            (self.read_cursor.checkpoint_seq, self.read_cursor.shipped_offset)
        } else {
            // 체크포인트 회전·시드 변경·재시도 플로어 불일치 시 헤더 직후(32)부터 전체 폴백한다.
            (0, WAL_HEADER_SIZE as u64)
        };
        let tail = engine
            .wal_mut()
            .read_raw_tail_from(expected_seq, start_offset)?;
        Ok(CapturedWalTail { timeline_id, tail })
    }

    /// 락 외부에서 원시 WAL 바이트를 파싱·압축(`ZeroRunLz`)·해싱해 전송 가능한 세그먼트를 만든다.
    pub fn encode_captured_wal_tail(
        &self,
        captured: &CapturedWalTail,
        remote_manifest: Option<&ArchiveManifest>,
        floor_lsn: Lsn,
        fallback_clock_ms: u64,
    ) -> Result<(PreparedWalSegment, WalReadCursor), ToonDbError> {
        let tid_hex = hex_encode(&captured.timeline_id);
        if let Some(manifest) = remote_manifest {
            verify_timeline_match(manifest, &tid_hex)?;
        }
        if captured.tail.raw_bytes.is_empty() {
            let next_cursor = WalReadCursor {
                checkpoint_seq: captured.tail.checkpoint_seq,
                frame_seed: captured.tail.frame_seed,
                shipped_offset: captured.tail.end_offset,
                shipped_lsn: floor_lsn,
            };
            return Ok((
                PreparedWalSegment {
                    timeline_id_hex: tid_hex,
                    floor_lsn,
                    payload: None,
                },
                next_cursor,
            ));
        }
        let parsed =
            parse_wal_frames_for_shipper(&captured.tail.raw_bytes, captured.tail.frame_seed);
        let mut next_offset = captured.tail.start_offset + parsed.valid_offset as u64;
        if let Some(&min_rel) = parsed.open_txn_first_offsets.values().min() {
            next_offset = next_offset.min(captured.tail.start_offset + min_rel as u64);
        }
        let next_cursor = WalReadCursor {
            checkpoint_seq: captured.tail.checkpoint_seq,
            frame_seed: captured.tail.frame_seed,
            shipped_offset: next_offset,
            shipped_lsn: parsed.highest_lsn.max(floor_lsn),
        };
        let frames = build_segment_frames_from_txns(parsed.committed, floor_lsn, fallback_clock_ms);
        if frames.is_empty() {
            let mut empty_cursor = next_cursor;
            empty_cursor.shipped_lsn = floor_lsn;
            return Ok((
                PreparedWalSegment {
                    timeline_id_hex: tid_hex,
                    floor_lsn,
                    payload: None,
                },
                empty_cursor,
            ));
        }
        let remote_next_seq = remote_manifest.map_or(1, |m| m.next_segment_seq);
        let seq = remote_next_seq.max(self.state.next_segment_seq).max(1);
        let (seg_hdr, seg_bytes) = encode_wal_segment(captured.timeline_id, seq, &frames)?;
        let seg_sha_hex = sha256_hex(&seg_bytes);
        Ok((
            PreparedWalSegment {
                timeline_id_hex: tid_hex,
                floor_lsn,
                payload: Some(PreparedSegmentPayload {
                    seq,
                    frame_count: frames.len(),
                    first_lsn: seg_hdr.first_lsn,
                    last_lsn: seg_hdr.last_lsn,
                    first_txn_id: seg_hdr.first_txn_id,
                    last_txn_id: seg_hdr.last_txn_id,
                    min_clock_ms: seg_hdr.min_clock_ms,
                    max_clock_ms: seg_hdr.max_clock_ms,
                    payload_crc32: seg_hdr.payload_crc32,
                    seg_sha_hex,
                    seg_bytes,
                }),
            },
            next_cursor,
        ))
    }

    pub fn prepare_pending_segment<D: PageDevice>(
        &self,
        engine: &mut MvccStorageEngine<D, WalJournal>,
        remote_manifest: Option<&ArchiveManifest>,
        floor_lsn: Lsn,
        now_ms: u64,
    ) -> Result<PreparedWalSegment, ToonDbError> {
        let captured = self.capture_raw_wal_tail(engine, floor_lsn)?;
        let (prepared, _) =
            self.encode_captured_wal_tail(&captured, remote_manifest, floor_lsn, now_ms)?;
        Ok(prepared)
    }

    /// 이전에 업로드 실패한 `PendingWalSegment`가 있으면 동일한 `seq`/바이트로 멱등 재시도한다.
    pub fn retry_pending_wal_segment<T: WalArchiveTransport>(
        &mut self,
        remote: (Option<ArchiveManifest>, Option<String>),
        transport: &mut T,
        prefix: &str,
        now_ms: u64,
    ) -> Result<Option<ShipReport>, ToonDbError> {
        let Some(pending) = self.pending_segment.clone() else {
            return Ok(None);
        };
        if let Some(ref manifest) = remote.0 {
            verify_timeline_match(manifest, &pending.prepared.timeline_id_hex)?;
            if let Some(ref p) = pending.prepared.payload {
                let seq_sha_mismatch = manifest
                    .segments
                    .iter()
                    .any(|seg| seg.seq == p.seq && seg.sha256_hex != p.seg_sha_hex);
                let partial_overlap = p.first_lsn <= manifest.confirmed_shipped_lsn
                    && manifest.confirmed_shipped_lsn < p.last_lsn;
                if seq_sha_mismatch || partial_overlap {
                    // 원격 매니페스트와 동일 seq의 내용이 다르거나 일부 LSN만 겹치면 폐기 후 재인코딩한다.
                    self.pending_segment = None;
                    self.read_cursor = WalReadCursor::default();
                    return Ok(None);
                }
                if p.last_lsn <= manifest.confirmed_shipped_lsn {
                    self.pending_segment = None;
                    self.read_cursor = pending.next_cursor;
                    return Ok(None);
                }
                if manifest.next_segment_seq > p.seq {
                    // 원격 next_segment_seq가 이미 대기 세그먼트를 앞질렀으므로 폐기 후 재인코딩한다.
                    self.pending_segment = None;
                    self.read_cursor = WalReadCursor::default();
                    return Ok(None);
                }
            }
        }
        let report = self.ship_pending_wal_segment(pending, remote, transport, prefix, now_ms)?;
        Ok(Some(report))
    }

    pub fn ship_pending_wal_segment<T: WalArchiveTransport>(
        &mut self,
        pending: PendingWalSegment,
        remote: (Option<ArchiveManifest>, Option<String>),
        transport: &mut T,
        prefix: &str,
        now_ms: u64,
    ) -> Result<ShipReport, ToonDbError> {
        let has_payload = pending.prepared.payload.is_some();
        let next_cursor = pending.next_cursor;
        if has_payload {
            self.pending_segment = Some(pending.clone());
        }
        let report = self.ship_prepared_segment(
            pending.prepared,
            remote,
            transport,
            prefix,
            now_ms,
        )?;
        self.pending_segment = None;
        self.read_cursor = next_cursor;
        Ok(report)
    }

    pub fn ship_prepared_segment<T: WalArchiveTransport>(
        &mut self,
        prepared: PreparedWalSegment,
        remote: (Option<ArchiveManifest>, Option<String>),
        transport: &mut T,
        prefix: &str,
        now_ms: u64,
    ) -> Result<ShipReport, ToonDbError> {
        let (remote_manifest, manifest_etag) = remote;
        let tid_hex = prepared.timeline_id_hex;
        let Some(payload) = prepared.payload else {
            self.state.timeline_id_hex = tid_hex;
            self.state.confirmed_shipped_lsn = self.state.confirmed_shipped_lsn.max(prepared.floor_lsn);
            self.state.manifest_etag = manifest_etag.clone();
            self.persist_state()?;
            return Ok(ShipReport {
                shipped_frames: 0,
                segment_key: None,
                confirmed_shipped_lsn: self.state.confirmed_shipped_lsn,
                manifest_etag,
            });
        };

        let mut manifest =
            remote_manifest.unwrap_or_else(|| ArchiveManifest::new(tid_hex.clone()));
        verify_timeline_match(&manifest, &tid_hex)?;
        let manifest_key = manifest_object_key(prefix);
        let seg_key = segment_object_key(prefix, &tid_hex, payload.seq);
        let put_res = upload_segment_idempotent(
            transport,
            &seg_key,
            &payload.seg_bytes,
            &payload.seg_sha_hex,
        )?;

        let entry = ArchiveSegmentEntry {
            seq: payload.seq,
            key: seg_key.clone(),
            first_lsn: payload.first_lsn,
            last_lsn: payload.last_lsn,
            first_txn_id: payload.first_txn_id,
            last_txn_id: payload.last_txn_id,
            min_clock_ms: payload.min_clock_ms,
            max_clock_ms: payload.max_clock_ms,
            sha256_hex: put_res.sha256_hex,
            crc32: payload.payload_crc32,
            byte_len: put_res.byte_len,
        };
        manifest.segments.push(entry);
        manifest.confirmed_shipped_lsn = manifest.confirmed_shipped_lsn.max(payload.last_lsn);
        manifest.next_segment_seq = manifest.next_segment_seq.max(payload.seq + 1);
        let next_etag = store_manifest_cas(transport, &manifest_key, &manifest, manifest_etag)?;

        self.state.timeline_id_hex = tid_hex;
        self.state.confirmed_shipped_lsn = manifest.confirmed_shipped_lsn;
        self.state.next_segment_seq = manifest.next_segment_seq;
        self.state.manifest_etag = Some(next_etag.clone());
        self.state.last_shipped_at_ms = now_ms;
        self.persist_state()?;

        Ok(ShipReport {
            shipped_frames: payload.frame_count,
            segment_key: Some(seg_key),
            confirmed_shipped_lsn: manifest.confirmed_shipped_lsn,
            manifest_etag: Some(next_etag),
        })
    }

    pub fn ship_pending<D: PageDevice, T: WalArchiveTransport>(
        &mut self,
        engine: &mut MvccStorageEngine<D, WalJournal>,
        transport: &mut T,
        prefix: &str,
        now_ms: u64,
    ) -> Result<ShipReport, ToonDbError> {
        let (remote_manifest, manifest_etag, floor_lsn) =
            self.load_remote_floor(transport, prefix)?;
        if self.pending_segment.is_some() {
            if let Some(report) = self.retry_pending_wal_segment(
                (remote_manifest.clone(), manifest_etag.clone()),
                transport,
                prefix,
                now_ms,
            )? {
                engine
                    .wal_mut()
                    .set_shipped_retention_lsn(Some(report.confirmed_shipped_lsn));
                return Ok(report);
            }
        }
        let captured = self.capture_raw_wal_tail(engine, floor_lsn)?;
        let (prepared, next_cursor) = self.encode_captured_wal_tail(
            &captured,
            remote_manifest.as_ref(),
            floor_lsn,
            now_ms,
        )?;
        let report = self.ship_pending_wal_segment(
            PendingWalSegment {
                prepared,
                next_cursor,
            },
            (remote_manifest, manifest_etag),
            transport,
            prefix,
            now_ms,
        )?;
        engine
            .wal_mut()
            .set_shipped_retention_lsn(Some(report.confirmed_shipped_lsn));
        Ok(report)
    }

    fn persist_state(&self) -> Result<(), ToonDbError> {
        let Some(ref path) = self.state_path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let staging_path = path.with_extension("json.staging");
        let bytes = serde_json::to_vec_pretty(&self.state)
            .map_err(|e| ToonDbError::Serialization(e.to_string()))?;
        let mut f = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&staging_path)?;
        f.write_all(&bytes)?;
        f.sync_data()?;
        std::fs::rename(&staging_path, path)?;
        Ok(())
    }
}

pub fn manifest_object_key(prefix: &str) -> String {
    let trimmed = prefix.trim_end_matches('/');
    if trimmed.is_empty() {
        "manifest.json".into()
    } else {
        format!("{trimmed}/manifest.json")
    }
}

pub fn segment_object_key(prefix: &str, timeline_hex: &str, seq: u64) -> String {
    let trimmed = prefix.trim_end_matches('/');
    if trimmed.is_empty() {
        format!("segments/{timeline_hex}/{seq:016x}.tswseg")
    } else {
        format!("{trimmed}/segments/{timeline_hex}/{seq:016x}.tswseg")
    }
}

pub fn load_manifest<T: WalArchiveTransport>(
    transport: &T,
    prefix: &str,
) -> Result<(ArchiveManifest, String), ToonDbError> {
    let key = manifest_object_key(prefix);
    let Some((raw, etag)) = transport.get_object_with_etag(&key)? else {
        return Err(ToonDbError::SnapshotIntegrity(format!(
            "WAL 아카이브 매니페스트 없음: {key}"
        )));
    };
    let manifest: ArchiveManifest = serde_json::from_slice(&raw)
        .map_err(|e| ToonDbError::Serialization(format!("매니페스트 파싱 실패: {e}")))?;
    Ok((manifest, etag))
}

pub fn store_manifest_cas<T: WalArchiveTransport>(
    transport: &mut T,
    manifest_key: &str,
    manifest: &ArchiveManifest,
    expected_etag: Option<String>,
) -> Result<String, ToonDbError> {
    let bytes = serde_json::to_vec_pretty(manifest)
        .map_err(|e| ToonDbError::Serialization(e.to_string()))?;
    let mode = match expected_etag {
        Some(etag) => ArchivePutMode::IfMatch(etag),
        None => ArchivePutMode::IfNoneMatchStar,
    };
    let res = transport.put_object(manifest_key, &bytes, mode)?;
    Ok(res.etag)
}

fn ensure_active_timeline<D: PageDevice>(
    engine: &mut MvccStorageEngine<D, WalJournal>,
) -> Result<[u8; 16], ToonDbError> {
    let mut hdr = engine.pager().header();
    if hdr.timeline_id == [0u8; 16] {
        hdr.timeline_id = crate::mvcc_txn::generate_timeline_id();
        engine.pager_mut().set_header(hdr)?;
    }
    Ok(hdr.timeline_id)
}

fn load_or_init_manifest<T: WalArchiveTransport>(
    transport: &T,
    manifest_key: &str,
    tid_hex: &str,
) -> Result<(ArchiveManifest, Option<String>), ToonDbError> {
    match transport.get_object_with_etag(manifest_key)? {
        Some((raw, etag)) => {
            let m: ArchiveManifest = serde_json::from_slice(&raw)
                .map_err(|e| ToonDbError::Serialization(format!("매니페스트 디코딩 실패: {e}")))?;
            Ok((m, Some(etag)))
        }
        None => Ok((ArchiveManifest::new(tid_hex.to_string()), None)),
    }
}

fn verify_timeline_match(manifest: &ArchiveManifest, tid_hex: &str) -> Result<(), ToonDbError> {
    if manifest.timeline_id_hex != tid_hex {
        return Err(ToonDbError::TransactionConflict(format!(
            "원격 타임라인({})과 활성 DB 타임라인({tid_hex})이 충돌합니다",
            manifest.timeline_id_hex
        )));
    }
    Ok(())
}

fn build_segment_frames_from_txns(
    txns: Vec<crate::storage_traits::WalCommittedTxn>,
    after_lsn: Lsn,
    fallback_clock_ms: u64,
) -> Vec<WalSegmentFrame> {
    let mut frames = Vec::new();
    for txn in txns {
        if txn.commit_lsn <= after_lsn {
            continue;
        }
        let mut clock_ms = fallback_clock_ms;
        for page in &txn.pages {
            if page.page_id == 0 && page.data.len() == PAGE_SIZE {
                let mut page_arr = [0u8; PAGE_SIZE];
                page_arr.copy_from_slice(&page.data);
                if let Ok(hdr) = DbFileHeader::decode_page(&page_arr) {
                    if hdr.last_clock_ms > 0 {
                        clock_ms = hdr.last_clock_ms;
                    }
                }
            }
        }
        for page in txn.pages {
            // 장기 트랜잭션의 PageImage가 after_lsn 이하 LSN을 가져도 commit_lsn > after_lsn이면 모두 포함한다.
            frames.push(WalSegmentFrame {
                kind: crate::wal_journal::WalFrameKind::PageImage,
                lsn: page.lsn,
                txn_id: txn.txn_id,
                page_id: page.page_id,
                clock_ms,
                payload: page.data,
            });
        }
        frames.push(WalSegmentFrame {
            kind: crate::wal_journal::WalFrameKind::Commit,
            lsn: txn.commit_lsn,
            txn_id: txn.txn_id,
            page_id: 0,
            clock_ms,
            payload: Vec::new(),
        });
    }
    frames
}

fn upload_segment_idempotent<T: WalArchiveTransport>(
    transport: &mut T,
    seg_key: &str,
    seg_bytes: &[u8],
    seg_sha_hex: &str,
) -> Result<ArchivePutResult, ToonDbError> {
    match transport.put_object(seg_key, seg_bytes, ArchivePutMode::IfNoneMatchStar) {
        Ok(res) => Ok(res),
        Err(ToonDbError::TransactionConflict(_)) => {
            if let Some((existing, etag)) = transport.get_object_with_etag(seg_key)? {
                if sha256_hex(&existing) == seg_sha_hex {
                    return Ok(ArchivePutResult {
                        etag,
                        sha256_hex: seg_sha_hex.to_string(),
                        byte_len: existing.len() as u64,
                    });
                }
            }
            Err(ToonDbError::TransactionConflict(format!(
                "WAL 세그먼트 CAS 충돌: {seg_key}"
            )))
        }
        Err(other) => Err(other),
    }
}

pub fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn hex_decode_16(hex_str: &str) -> Result<[u8; 16], ToonDbError> {
    if hex_str.len() != 32 {
        return Err(ToonDbError::Corrupted {
            context: "timeline_id는 32자리 hex여야 합니다".into(),
        });
    }
    let mut out = [0u8; 16];
    let bytes = hex_str.as_bytes();
    for i in 0..16 {
        let hi = from_hex(bytes[i * 2])?;
        let lo = from_hex(bytes[i * 2 + 1])?;
        out[i] = (hi << 4) | lo;
    }
    Ok(out)
}

fn from_hex(b: u8) -> Result<u8, ToonDbError> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        _ => Err(ToonDbError::Corrupted {
            context: "잘못된 hex 문자입니다".into(),
        }),
    }
}
