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

struct ReplayOutcome {
    manifest: ArchiveManifest,
    source_timeline_id: [u8; 16],
    restored_lsn: Lsn,
    replayed_txns: usize,
    replayed_frames: usize,
    last_commit_clock_ms: u64,
}

fn replay_manifest_into_pager<D: PageDevice, S: SnapshotTransport, W: WalArchiveTransport>(
    pager: &mut PagerBufferPool<D>,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
    target: &PitrTarget,
) -> Result<ReplayOutcome, ToonDbError> {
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
        if entry.last_lsn <= manifest.base_snapshot_lsn {
            continue;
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
                    if frame.lsn <= manifest.base_snapshot_lsn {
                        continue;
                    }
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

    Ok(ReplayOutcome {
        manifest,
        source_timeline_id,
        restored_lsn,
        replayed_txns,
        replayed_frames,
        last_commit_clock_ms,
    })
}

pub fn restore_pager_to_target<D: PageDevice, S: SnapshotTransport, W: WalArchiveTransport>(
    pager: &mut PagerBufferPool<D>,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
    target: &PitrTarget,
) -> Result<(PitrRestoreReport, ArchiveManifest), ToonDbError> {
    let outcome = replay_manifest_into_pager(
        pager,
        snapshot_transport,
        wal_transport,
        archive_prefix,
        target,
    )?;

    let forked_timeline_id = generate_timeline_id();
    let forked_manifest = fork_timeline(
        pager,
        &outcome.manifest.timeline_id_hex,
        forked_timeline_id,
        outcome.restored_lsn,
        outcome.manifest.base_snapshot_key.clone(),
        outcome.manifest.base_snapshot_lsn,
    )?;

    let report = PitrRestoreReport {
        source_timeline_id: outcome.source_timeline_id,
        new_timeline_id: forked_timeline_id,
        base_snapshot_lsn: outcome.manifest.base_snapshot_lsn,
        restored_lsn: outcome.restored_lsn,
        replayed_txns: outcome.replayed_txns,
        replayed_frames: outcome.replayed_frames,
        last_commit_clock_ms: outcome.last_commit_clock_ms,
    };
    Ok((report, forked_manifest))
}

pub fn restore_pager_latest_for_continuation<
    D: PageDevice,
    S: SnapshotTransport,
    W: WalArchiveTransport,
>(
    pager: &mut PagerBufferPool<D>,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
) -> Result<(PitrRestoreReport, ArchiveManifest), ToonDbError> {
    let outcome = replay_manifest_into_pager(
        pager,
        snapshot_transport,
        wal_transport,
        archive_prefix,
        &PitrTarget::Latest,
    )?;
    let restored_lsn = outcome
        .restored_lsn
        .max(outcome.manifest.confirmed_shipped_lsn);

    let mut hdr = pager.header();
    hdr.timeline_id = outcome.source_timeline_id;
    hdr.checkpoint_seq = hdr.checkpoint_seq.saturating_add(1);
    hdr.checkpoint_lsn = restored_lsn;
    pager.set_header(hdr)?;
    pager.flush_all()?;

    let report = PitrRestoreReport {
        source_timeline_id: outcome.source_timeline_id,
        new_timeline_id: outcome.source_timeline_id,
        base_snapshot_lsn: outcome.manifest.base_snapshot_lsn,
        restored_lsn,
        replayed_txns: outcome.replayed_txns,
        replayed_frames: outcome.replayed_frames,
        last_commit_clock_ms: outcome.last_commit_clock_ms,
    };
    Ok((report, outcome.manifest))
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

fn open_restored_file_db(
    pager: PagerBufferPool<FilePageDevice>,
    wal_path: &Path,
    report: &PitrRestoreReport,
    config: ToonDbConfig,
) -> Result<ToonDb<FilePageDevice, WalJournal>, ToonDbError> {
    if wal_path.exists() {
        std::fs::remove_file(wal_path)?;
    }
    let mut wal = WalJournal::open_file_with_lsn_floor(wal_path, report.restored_lsn)?;
    wal.set_shipped_retention_lsn(Some(report.restored_lsn));
    ToonDb::from_parts(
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
    )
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
    let db = open_restored_file_db(pager, wal_path, &report, config)?;
    Ok((db, report, manifest))
}

pub fn restore_file_db_latest_for_continuation<S: SnapshotTransport, W: WalArchiveTransport>(
    db_path: &Path,
    wal_path: &Path,
    snapshot_transport: &S,
    wal_transport: &W,
    archive_prefix: &str,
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
    let (report, manifest) = restore_pager_latest_for_continuation(
        &mut pager,
        snapshot_transport,
        wal_transport,
        archive_prefix,
    )?;
    let db = open_restored_file_db(pager, wal_path, &report, config)?;
    Ok((db, report, manifest))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::object_snapshot_sync::InMemorySnapshotTransport;
    use crate::wal_shipper::{InMemoryWalArchiveTransport, WalShipper};
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn pitr_test_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "toonstudio_pitr_{tag}_{}_{nanos}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create test dir");
        dir
    }

    #[test]
    fn restore_skips_stale_wal_segments_before_base_snapshot() {
        let dir = pitr_test_dir("stale_wal");
        let db_path = dir.join("primary.db");
        let mut snap_t = InMemorySnapshotTransport::new();
        let mut wal_t = InMemoryWalArchiveTransport::new();
        let mut shipper = WalShipper::open(None).expect("open shipper");

        let mut db = ToonDb::open_with_config(
            &db_path,
            ToonDbConfig {
                bootstrap_core_schema: false,
                ..ToonDbConfig::default()
            },
        )
        .expect("open db");
        db.execute("CREATE TABLE docs (id TEXT PRIMARY KEY, val TEXT)", &[])
            .expect("create table");
        db.execute("INSERT INTO docs VALUES ('k1', 'alpha')", &[])
            .expect("insert alpha");

        let snap0 = db
            .export_r2_snapshot(&mut snap_t, "r2/snaps", 1_765_000_000_000)
            .expect("snap0");
        let tid = db.storage_mut().pager().header().timeline_id;
        shipper
            .set_base_snapshot_anchor(&mut wal_t, "r2/arch", tid, &snap0.key, snap0.snapshot_lsn)
            .expect("anchor snap0");

        // Segment 1 updates k1 -> beta (will become stale after snap1).
        db.execute("UPDATE docs SET val = 'beta' WHERE id = 'k1'", &[])
            .expect("update beta");
        let seg1 = shipper
            .ship_pending(db.storage_mut(), &mut wal_t, "r2/arch", 1_765_000_010_000)
            .expect("ship seg1");
        assert!(seg1.shipped_frames > 0);

        // Update k1 -> gamma and advance base snapshot past seg1.
        db.execute("UPDATE docs SET val = 'gamma' WHERE id = 'k1'", &[])
            .expect("update gamma");
        let snap1 = db
            .export_r2_snapshot(&mut snap_t, "r2/snaps", 1_765_000_020_000)
            .expect("snap1");
        shipper
            .set_base_snapshot_anchor(&mut wal_t, "r2/arch", tid, &snap1.key, snap1.snapshot_lsn)
            .expect("anchor snap1");

        // Segment 2 inserts k2 -> delta strictly after snap1.
        db.execute("INSERT INTO docs VALUES ('k2', 'delta')", &[])
            .expect("insert delta");
        let seg2 = shipper
            .ship_pending(db.storage_mut(), &mut wal_t, "r2/arch", 1_765_000_030_000)
            .expect("ship seg2");
        assert!(seg2.confirmed_shipped_lsn > snap1.snapshot_lsn);
        drop(db);

        let restore_db = dir.join("restored.db");
        let restore_wal = dir.join("restored.db-wal");
        let (mut restored, report, _) = restore_file_db_to_target(
            &restore_db,
            &restore_wal,
            &snap_t,
            &wal_t,
            "r2/arch",
            &PitrTarget::Latest,
            ToonDbConfig::default(),
        )
        .expect("restore latest");

        assert_eq!(report.base_snapshot_lsn, snap1.snapshot_lsn);
        assert_eq!(report.replayed_txns, 1);
        let rows = restored
            .execute("SELECT id, val FROM docs ORDER BY id", &[])
            .expect("query restored");
        assert_eq!(rows.rows.len(), 2);
        assert_eq!(rows.rows[0][0].as_str(), Some("k1"));
        assert_eq!(rows.rows[0][1].as_str(), Some("gamma"));
        assert_eq!(rows.rows[1][0].as_str(), Some("k2"));
        assert_eq!(rows.rows[1][1].as_str(), Some("delta"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn restore_file_db_latest_for_continuation_preserves_timeline_and_resumes_shipping() {
        let dir = pitr_test_dir("continuation");
        let db1_path = dir.join("node1.db");
        let mut snap_t = InMemorySnapshotTransport::new();
        let mut wal_t = InMemoryWalArchiveTransport::new();
        let mut shipper1 = WalShipper::open(None).expect("shipper1");

        let mut db1 = ToonDb::open_with_config(
            &db1_path,
            ToonDbConfig {
                bootstrap_core_schema: false,
                ..ToonDbConfig::default()
            },
        )
        .expect("open db1");
        db1.execute("CREATE TABLE items (id TEXT PRIMARY KEY, label TEXT)", &[])
            .expect("create items");
        db1.execute("INSERT INTO items VALUES ('r1', 'first')", &[])
            .expect("insert r1");
        let snap = db1
            .export_r2_snapshot(&mut snap_t, "r2/snaps", 1_765_000_000_000)
            .expect("export snap");
        let orig_tid = db1.storage_mut().pager().header().timeline_id;
        shipper1
            .set_base_snapshot_anchor(&mut wal_t, "r2/arch", orig_tid, &snap.key, snap.snapshot_lsn)
            .expect("anchor");
        db1.execute("INSERT INTO items VALUES ('r2', 'second')", &[])
            .expect("insert r2");
        shipper1
            .ship_pending(db1.storage_mut(), &mut wal_t, "r2/arch", 1_765_000_010_000)
            .expect("ship r2");
        drop(db1);

        // Cold restart on a fresh container disk: resume the same timeline.
        let db2_path = dir.join("node2.db");
        let db2_wal = dir.join("node2.db-wal");
        let (mut db2, rep2, manifest2) = restore_file_db_latest_for_continuation(
            &db2_path,
            &db2_wal,
            &snap_t,
            &wal_t,
            "r2/arch",
            ToonDbConfig::default(),
        )
        .expect("continuation restore");
        assert_eq!(rep2.source_timeline_id, orig_tid);
        assert_eq!(rep2.new_timeline_id, orig_tid);
        assert_eq!(db2.storage_mut().pager().header().timeline_id, orig_tid);
        assert_eq!(manifest2.timeline_id_hex, hex_encode(&orig_tid));

        // Write after restart and continue shipping to the exact same prefix/timeline.
        db2.execute("INSERT INTO items VALUES ('r3', 'third')", &[])
            .expect("insert r3");
        let mut shipper2 = WalShipper::open(None).expect("shipper2");
        let ship3 = shipper2
            .ship_pending(db2.storage_mut(), &mut wal_t, "r2/arch", 1_765_000_020_000)
            .expect("ship r3 on resumed timeline");
        assert!(ship3.shipped_frames > 0);
        drop(db2);

        // Third container cold restore sees r1, r2, and r3 on the same timeline.
        let db3_path = dir.join("node3.db");
        let db3_wal = dir.join("node3.db-wal");
        let (mut db3, rep3, _) = restore_file_db_latest_for_continuation(
            &db3_path,
            &db3_wal,
            &snap_t,
            &wal_t,
            "r2/arch",
            ToonDbConfig::default(),
        )
        .expect("second continuation restore");
        assert_eq!(rep3.source_timeline_id, orig_tid);
        assert_eq!(rep3.new_timeline_id, orig_tid);
        let rows = db3
            .execute("SELECT id, label FROM items ORDER BY id", &[])
            .expect("query db3");
        assert_eq!(rows.rows.len(), 3);
        assert_eq!(rows.rows[0][1].as_str(), Some("first"));
        assert_eq!(rows.rows[1][1].as_str(), Some("second"));
        assert_eq!(rows.rows[2][1].as_str(), Some("third"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
