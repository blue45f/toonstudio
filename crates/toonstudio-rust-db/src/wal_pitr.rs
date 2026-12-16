#![forbid(unsafe_code)]
//! R2 스냅샷 + WAL 세그먼트 시점 복구(PITR) 및 타임라인 포크 (`fork_timeline`).

use crate::mvcc_txn::generate_timeline_id;
use crate::object_snapshot_sync::restore_pager_snapshot;
use crate::pager_buffer::{FilePageDevice, PagerBufferPool};
use crate::storage_traits::{Lsn, PageDevice, SnapshotTransport, ToonDbError, PAGE_SIZE};
use crate::txn_clock::parse_utc_iso8601_ms;
use crate::wal_journal::{WalFrameKind, WalJournal};
use crate::wal_segment::{decode_wal_segment, WalSegmentFrame};
use crate::wal_shipper::{
    hex_decode_16, hex_encode, load_manifest, manifest_object_key, store_manifest_cas,
    ArchiveManifest, WalArchiveTransport,
};
use crate::{ToonDb, ToonDbConfig, WalRecoveryStats};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PitrTarget {
    Latest,
    Lsn(Lsn),
    CommitTimestampMs(u64),
    IsoUtc(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PitrRestoreReport {
    pub source_timeline_id: [u8; 16],
    pub new_timeline_id: [u8; 16],
    pub base_snapshot_lsn: Lsn,
    pub restored_lsn: Lsn,
    pub replayed_txns: usize,
    pub replayed_frames: usize,
    pub last_commit_clock_ms: u64,
}

pub fn parse_pitr_target(target: &PitrTarget) -> Result<(Lsn, u64), ToonDbError> {
    match target {
        PitrTarget::Latest => Ok((u64::MAX, u64::MAX)),
        PitrTarget::Lsn(lsn) => Ok((*lsn, u64::MAX)),
        PitrTarget::CommitTimestampMs(ms) => Ok((u64::MAX, *ms)),
        PitrTarget::IsoUtc(iso) => {
            let ms = parse_utc_iso8601_ms(iso).ok_or_else(|| {
                ToonDbError::ConstraintViolation(format!(
                    "유효하지 않은 UTC ISO-8601 PITR 시각입니다: {iso}"
                ))
            })?;
            Ok((u64::MAX, ms))
        }
    }
}

pub fn restore_pager_to_target<D: PageDevice, S: SnapshotTransport, W: WalArchiveTransport>(
    pager: &mut PagerBufferPool<D>,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
    target: &PitrTarget,
) -> Result<(PitrRestoreReport, ArchiveManifest), ToonDbError> {
    let (max_lsn, max_clock_ms) = parse_pitr_target(target)?;
    let (manifest, _) = load_manifest(wal_transport, archive_prefix)?;
    let source_timeline_id = hex_decode_16(&manifest.timeline_id_hex)?;

    if let Some(ref snap_key) = manifest.base_snapshot_key {
        if manifest.base_snapshot_lsn > max_lsn {
            return Err(ToonDbError::ConstraintViolation(format!(
                "지정된 PITR LSN({max_lsn})이 베이스 스냅샷 LSN({})보다 이전입니다",
                manifest.base_snapshot_lsn
            )));
        }
        restore_pager_snapshot(pager, snapshot_transport, snap_key)?;
    }

    let mut restored_lsn = manifest.base_snapshot_lsn;
    let mut replayed_txns = 0usize;
    let mut replayed_frames = 0usize;
    let mut last_commit_clock_ms = pager.header().last_clock_ms;

    let mut pending: BTreeMap<u64, Vec<WalSegmentFrame>> = BTreeMap::new();
    let mut stop_replay = false;

    for entry in &manifest.segments {
        if stop_replay || entry.first_lsn > max_lsn {
            break;
        }
        let Some((seg_bytes, _)) = wal_transport.get_object_with_etag(&entry.key)? else {
            return Err(ToonDbError::SnapshotIntegrity(format!(
                "아카이브 세그먼트를 찾을 수 없습니다: {}",
                entry.key
            )));
        };
        let (hdr, frames) = decode_wal_segment(&seg_bytes)?;
        if hdr.timeline_id != source_timeline_id {
            return Err(ToonDbError::Corrupted {
                context: "세그먼트 timeline_id가 매니페스트와 다릅니다".into(),
            });
        }
        for frame in frames {
            match frame.kind {
                WalFrameKind::PageImage => {
                    pending.entry(frame.txn_id).or_default().push(frame);
                }
                WalFrameKind::Commit => {
                    let pages = pending.remove(&frame.txn_id).unwrap_or_default();
                    if frame.lsn > max_lsn || frame.clock_ms > max_clock_ms {
                        stop_replay = true;
                        break;
                    }
                    for p in &pages {
                        if p.payload.len() == PAGE_SIZE {
                            let mut buf = [0u8; PAGE_SIZE];
                            buf.copy_from_slice(&p.payload);
                            pager.apply_recovered_page(p.page_id, &buf)?;
                            replayed_frames += 1;
                        }
                    }
                    replayed_txns += 1;
                    restored_lsn = restored_lsn.max(frame.lsn);
                    last_commit_clock_ms = last_commit_clock_ms.max(frame.clock_ms);
                }
                WalFrameKind::Rollback => {
                    pending.remove(&frame.txn_id);
                }
                WalFrameKind::Checkpoint => {
                    pending.clear();
                }
            }
        }
    }

    if replayed_frames > 0 {
        pager.finish_wal_recovery()?;
    }

    let new_timeline_id = generate_timeline_id();
    let forked_manifest = fork_timeline(
        pager,
        &manifest.timeline_id_hex,
        new_timeline_id,
        restored_lsn,
        manifest.base_snapshot_key.clone(),
        manifest.base_snapshot_lsn,
    )?;

    let report = PitrRestoreReport {
        source_timeline_id,
        new_timeline_id,
        base_snapshot_lsn: manifest.base_snapshot_lsn,
        restored_lsn,
        replayed_txns,
        replayed_frames,
        last_commit_clock_ms,
    };
    Ok((report, forked_manifest))
}

pub fn fork_timeline<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    parent_timeline_hex: &str,
    new_timeline_id: [u8; 16],
    branch_lsn: Lsn,
    base_snapshot_key: Option<String>,
    base_snapshot_lsn: Lsn,
) -> Result<ArchiveManifest, ToonDbError> {
    let mut hdr = pager.header();
    hdr.timeline_id = new_timeline_id;
    hdr.checkpoint_seq = hdr.checkpoint_seq.saturating_add(1);
    hdr.checkpoint_lsn = branch_lsn;
    pager.set_header(hdr)?;
    pager.flush_all()?;

    let mut forked = ArchiveManifest::new(hex_encode(&new_timeline_id));
    forked.parent_timeline_id_hex = Some(parent_timeline_hex.to_string());
    forked.branch_lsn = Some(branch_lsn);
    forked.base_snapshot_key = base_snapshot_key;
    forked.base_snapshot_lsn = base_snapshot_lsn;
    forked.confirmed_shipped_lsn = branch_lsn;
    forked.next_segment_seq = 1;
    Ok(forked)
}

pub fn publish_forked_manifest<W: WalArchiveTransport>(
    wal_transport: &mut W,
    new_archive_prefix: &str,
    manifest: &ArchiveManifest,
) -> Result<String, ToonDbError> {
    let key = manifest_object_key(new_archive_prefix);
    store_manifest_cas(wal_transport, &key, manifest, None)
}

pub fn restore_file_db_to_target<S: SnapshotTransport, W: WalArchiveTransport>(
    db_path: &Path,
    wal_path: &Path,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
    target: &PitrTarget,
    config: ToonDbConfig,
) -> Result<
    (
        ToonDb<FilePageDevice, WalJournal>,
        PitrRestoreReport,
        ArchiveManifest,
    ),
    ToonDbError,
> {
    let device = FilePageDevice::open(db_path)?;
    let mut pager = PagerBufferPool::new(device, config.buffer_frames)?;
    let (report, manifest) = restore_pager_to_target(
        &mut pager,
        snapshot_transport,
        wal_transport,
        archive_prefix,
        target,
    )?;
    if wal_path.exists() {
        std::fs::remove_file(wal_path)?;
    }
    let mut wal = WalJournal::open_file_with_lsn_floor(wal_path, report.restored_lsn)?;
    wal.set_shipped_retention_lsn(Some(report.restored_lsn));
    let db = ToonDb::from_parts(
        pager,
        wal,
        WalRecoveryStats {
            replayed_txns: report.replayed_txns as u64,
            replayed_pages: report.replayed_frames as u64,
            highest_lsn: report.restored_lsn,
            ..WalRecoveryStats::default()
        },
        ToonDbConfig {
            bootstrap_core_schema: false,
            ..config
        },
    )?;
    Ok((db, report, manifest))
}
