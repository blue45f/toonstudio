#![forbid(unsafe_code)]
//! R2 WAL 세그먼트 스트리밍 아카이브 (`If-None-Match: *` CAS / `If-Match` 매니페스트 / 보존 장벽).

use crate::checksum_crypto::sha256_hex;
use crate::mvcc_txn::MvccStorageEngine;
use crate::pager_buffer::DbFileHeader;
use crate::storage_traits::{Lsn, PageDevice, ToonDbError, TxnId, WalJournalStore, PAGE_SIZE};
use crate::wal_journal::WalJournal;
use crate::wal_segment::{encode_wal_segment, WalSegmentFrame};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ArchivePutMode {
    Unconditional,
    IfNoneMatchStar,
    IfMatch(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchivePutResult {
    pub etag: String,
    pub sha256_hex: String,
    pub byte_len: u64,
}

pub trait WalArchiveTransport {
    fn put_object(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
    ) -> Result<ArchivePutResult, ToonDbError>;

    fn get_object_with_etag(&self, key: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError>;

    fn head_object_etag(&self, key: &str) -> Result<Option<String>, ToonDbError>;

    fn list_objects(&self, prefix: &str) -> Result<Vec<String>, ToonDbError>;
}

#[derive(Debug, Clone)]
struct StoredArchiveObject {
    data: Vec<u8>,
    etag: String,
}

#[derive(Debug, Default)]
pub struct InMemoryWalArchiveTransport {
    objects: BTreeMap<String, StoredArchiveObject>,
    fail_next_puts: usize,
    put_counter: u64,
}

impl InMemoryWalArchiveTransport {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_fail_next_puts(&mut self, count: usize) {
        self.fail_next_puts = count;
    }

    pub fn object_count(&self) -> usize {
        self.objects.len()
    }
}

impl WalArchiveTransport for InMemoryWalArchiveTransport {
    fn put_object(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
    ) -> Result<ArchivePutResult, ToonDbError> {
        if self.fail_next_puts > 0 {
            self.fail_next_puts -= 1;
            return Err(ToonDbError::Io("시뮬레이션된 R2 업로드 실패".into()));
        }
        match &mode {
            ArchivePutMode::Unconditional => {}
            ArchivePutMode::IfNoneMatchStar => {
                if self.objects.contains_key(key) {
                    return Err(ToonDbError::TransactionConflict(format!(
                        "R2 CAS If-None-Match 충돌: {key}"
                    )));
                }
            }
            ArchivePutMode::IfMatch(expected_etag) => match self.objects.get(key) {
                Some(existing) if &existing.etag == expected_etag => {}
                _ => {
                    return Err(ToonDbError::TransactionConflict(format!(
                        "R2 CAS If-Match ETag 불일치: {key}"
                    )));
                }
            },
        }
        self.put_counter += 1;
        let digest = sha256_hex(data);
        let etag = format!("\"{}-{}\"", &digest[..16], self.put_counter);
        let byte_len = data.len() as u64;
        self.objects.insert(
            key.to_string(),
            StoredArchiveObject {
                data: data.to_vec(),
                etag: etag.clone(),
            },
        );
        Ok(ArchivePutResult {
            etag,
            sha256_hex: digest,
            byte_len,
        })
    }

    fn get_object_with_etag(&self, key: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError> {
        Ok(self
            .objects
            .get(key)
            .map(|o| (o.data.clone(), o.etag.clone())))
    }

    fn head_object_etag(&self, key: &str) -> Result<Option<String>, ToonDbError> {
        Ok(self.objects.get(key).map(|o| o.etag.clone()))
    }

    fn list_objects(&self, prefix: &str) -> Result<Vec<String>, ToonDbError> {
        Ok(self
            .objects
            .keys()
            .filter(|k| k.starts_with(prefix))
            .cloned()
            .collect())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveSegmentEntry {
    pub seq: u64,
    pub key: String,
    pub first_lsn: Lsn,
    pub last_lsn: Lsn,
    pub first_txn_id: TxnId,
    pub last_txn_id: TxnId,
    pub min_clock_ms: u64,
    pub max_clock_ms: u64,
    pub sha256_hex: String,
    pub crc32: u32,
    pub byte_len: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveManifest {
    pub format: String,
    pub timeline_id_hex: String,
    #[serde(default)]
    pub parent_timeline_id_hex: Option<String>,
    #[serde(default)]
    pub branch_lsn: Option<Lsn>,
    #[serde(default)]
    pub base_snapshot_key: Option<String>,
    #[serde(default)]
    pub base_snapshot_lsn: Lsn,
    pub confirmed_shipped_lsn: Lsn,
    pub next_segment_seq: u64,
    pub segments: Vec<ArchiveSegmentEntry>,
}

impl ArchiveManifest {
    pub fn new(timeline_id_hex: String) -> Self {
        Self {
            format: "TSARCH_A".into(),
            timeline_id_hex,
            parent_timeline_id_hex: None,
            branch_lsn: None,
            base_snapshot_key: None,
            base_snapshot_lsn: 0,
            confirmed_shipped_lsn: 0,
            next_segment_seq: 1,
            segments: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WalShipperState {
    pub timeline_id_hex: String,
    pub confirmed_shipped_lsn: Lsn,
    pub next_segment_seq: u64,
    pub manifest_etag: Option<String>,
    pub last_snapshot_key: Option<String>,
    pub last_shipped_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShipReport {
    pub shipped_frames: usize,
    pub segment_key: Option<String>,
    pub confirmed_shipped_lsn: Lsn,
    pub manifest_etag: Option<String>,
}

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

pub struct WalShipper {
    state_path: Option<PathBuf>,
    state: WalShipperState,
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
        })
    }

    pub fn state(&self) -> &WalShipperState {
        &self.state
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

    pub fn prepare_pending_segment<D: PageDevice>(
        &self,
        engine: &mut MvccStorageEngine<D, WalJournal>,
        remote_manifest: Option<&ArchiveManifest>,
        floor_lsn: Lsn,
        now_ms: u64,
    ) -> Result<PreparedWalSegment, ToonDbError> {
        let timeline_id = ensure_active_timeline(engine)?;
        let tid_hex = hex_encode(&timeline_id);
        if let Some(manifest) = remote_manifest {
            verify_timeline_match(manifest, &tid_hex)?;
        }
        let frames = build_segment_frames(engine.wal(), floor_lsn, now_ms)?;
        if frames.is_empty() {
            return Ok(PreparedWalSegment {
                timeline_id_hex: tid_hex,
                floor_lsn,
                payload: None,
            });
        }
        let remote_next_seq = remote_manifest.map_or(1, |m| m.next_segment_seq);
        let seq = remote_next_seq.max(self.state.next_segment_seq).max(1);
        let (seg_hdr, seg_bytes) = encode_wal_segment(timeline_id, seq, &frames)?;
        let seg_sha_hex = sha256_hex(&seg_bytes);
        Ok(PreparedWalSegment {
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
        })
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
            self.state.confirmed_shipped_lsn = prepared.floor_lsn;
            self.state.manifest_etag = manifest_etag.clone();
            self.persist_state()?;
            return Ok(ShipReport {
                shipped_frames: 0,
                segment_key: None,
                confirmed_shipped_lsn: prepared.floor_lsn,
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
        manifest.confirmed_shipped_lsn = payload.last_lsn;
        manifest.next_segment_seq = payload.seq + 1;
        let next_etag = store_manifest_cas(transport, &manifest_key, &manifest, manifest_etag)?;

        self.state.timeline_id_hex = tid_hex;
        self.state.confirmed_shipped_lsn = payload.last_lsn;
        self.state.next_segment_seq = payload.seq + 1;
        self.state.manifest_etag = Some(next_etag.clone());
        self.state.last_shipped_at_ms = now_ms;
        self.persist_state()?;

        Ok(ShipReport {
            shipped_frames: payload.frame_count,
            segment_key: Some(seg_key),
            confirmed_shipped_lsn: payload.last_lsn,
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
        let prepared =
            self.prepare_pending_segment(engine, remote_manifest.as_ref(), floor_lsn, now_ms)?;
        let report = self.ship_prepared_segment(
            prepared,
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

fn build_segment_frames(
    wal: &WalJournal,
    after_lsn: Lsn,
    fallback_clock_ms: u64,
) -> Result<Vec<WalSegmentFrame>, ToonDbError> {
    let txns = wal.read_committed_txns()?;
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
            if page.lsn > after_lsn {
                frames.push(WalSegmentFrame {
                    kind: crate::wal_journal::WalFrameKind::PageImage,
                    lsn: page.lsn,
                    txn_id: txn.txn_id,
                    page_id: page.page_id,
                    clock_ms,
                    payload: page.data,
                });
            }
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
    Ok(frames)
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
