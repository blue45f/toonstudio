#![forbid(unsafe_code)]
//! `wal_shipper` 장기 트랜잭션 프레임 보존, 매니페스트 단조 전진, 대기 세그먼트 충돌 폐기 및 빈 프레임 커서 회귀 테스트.

use toonstudio_rust_db::mvcc_txn::MvccStorageEngine;
use toonstudio_rust_db::wal_journal::{WalFrameKind, WalJournal};
use toonstudio_rust_db::wal_segment::decode_wal_segment;
use toonstudio_rust_db::wal_shipper::{
    manifest_object_key, ArchiveManifest, ArchivePutMode, ArchiveSegmentEntry,
    InMemoryWalArchiveTransport, PendingWalSegment, WalArchiveTransport, WalShipper,
};
use toonstudio_rust_db::{InMemoryPageDevice, PagerBufferPool, WalJournalStore, PAGE_SIZE};

fn setup_engine() -> MvccStorageEngine<InMemoryPageDevice, WalJournal> {
    let pager = PagerBufferPool::new(InMemoryPageDevice::new(), 16).unwrap();
    let wal = WalJournal::open_in_memory().unwrap();
    MvccStorageEngine::open(pager, wal).unwrap()
}

fn manifest_with_etag(
    transport: &mut InMemoryWalArchiveTransport,
    prefix: &str,
    manifest: &ArchiveManifest,
) -> (ArchiveManifest, String) {
    let key = manifest_object_key(prefix);
    let raw = serde_json::to_vec_pretty(manifest).unwrap();
    let res = transport
        .put_object(&key, &raw, ArchivePutMode::Unconditional)
        .unwrap();
    (manifest.clone(), res.etag)
}

#[test]
fn long_running_txn_keeps_earlier_page_image_frames_when_commit_lsn_exceeds_floor() {
    let mut engine = setup_engine();
    // txn 2 writes PageImage at LSN 1, txn 1 writes & commits at LSN 2..3, txn 2 commits at LSN 4.
    let mut p2 = [0u8; PAGE_SIZE];
    p2[0..4].copy_from_slice(b"TXN2");
    let mut p1 = [0u8; PAGE_SIZE];
    p1[0..4].copy_from_slice(b"TXN1");

    let lsn_p2 = engine.wal_mut().append_frame(2, 2, &p2).unwrap();
    let _lsn_p1 = engine.wal_mut().append_frame(1, 1, &p1).unwrap();
    let lsn_c1 = engine.wal_mut().append_commit(1).unwrap();
    let lsn_c2 = engine.wal_mut().append_commit(2).unwrap();
    engine.wal_mut().group_commit_sync().unwrap();
    assert!(lsn_p2 < lsn_c1 && lsn_c1 < lsn_c2);

    let mut shipper = WalShipper::open(None).unwrap();
    let mut transport = InMemoryWalArchiveTransport::new();
    let captured = shipper.capture_raw_wal_tail(&mut engine, lsn_c1).unwrap();
    let (prepared, next_cursor) = shipper
        .encode_captured_wal_tail(&captured, None, lsn_c1, 1_765_000_000_000)
        .unwrap();
    let report = shipper
        .ship_pending_wal_segment(
            PendingWalSegment {
                prepared,
                next_cursor,
            },
            (None, None),
            &mut transport,
            "r2/arch",
            1_765_000_000_000,
        )
        .unwrap();
    let seg_key = report.segment_key.expect("segment uploaded");
    let (seg_bytes, _) = transport.get_object_with_etag(&seg_key).unwrap().unwrap();
    let (_hdr, frames) = decode_wal_segment(&seg_bytes).unwrap();
    let page_frames: Vec<_> = frames
        .iter()
        .filter(|f| f.kind == WalFrameKind::PageImage && f.txn_id == 2 && f.page_id == 2)
        .collect();
    assert_eq!(page_frames.len(), 1);
    assert_eq!(page_frames[0].lsn, lsn_p2);
    assert_eq!(&page_frames[0].payload[0..4], b"TXN2");
}

#[test]
fn ship_prepared_segment_is_monotonic_and_retry_discards_stale_or_conflicting_pending() {
    let mut engine = setup_engine();
    let mut page = [0u8; PAGE_SIZE];
    page[0..4].copy_from_slice(b"ABCD");
    engine.wal_mut().commit_pages_group(1, vec![(1, page)]).unwrap();
    let tid_hex = toonstudio_rust_db::wal_shipper::hex_encode(&engine.pager().header().timeline_id);

    // 1) ship_prepared_segment never regresses confirmed_shipped_lsn or next_segment_seq.
    let mut shipper = WalShipper::open(None).unwrap();
    let mut transport = InMemoryWalArchiveTransport::new();
    let mut ahead = ArchiveManifest::new(tid_hex.clone());
    ahead.confirmed_shipped_lsn = 500;
    ahead.next_segment_seq = 10;
    let (ahead_m, ahead_etag) = manifest_with_etag(&mut transport, "r2/m1", &ahead);
    let captured = shipper.capture_raw_wal_tail(&mut engine, 0).unwrap();
    let (prepared, _next_cursor) = shipper
        .encode_captured_wal_tail(&captured, None, 0, 1_000)
        .unwrap();
    let rep = shipper
        .ship_prepared_segment(
            prepared,
            (Some(ahead_m), Some(ahead_etag)),
            &mut transport,
            "r2/m1",
            1_000,
        )
        .unwrap();
    assert_eq!(rep.confirmed_shipped_lsn, 500);
    let (loaded, _) = toonstudio_rust_db::wal_shipper::load_manifest(&transport, "r2/m1").unwrap();
    assert_eq!(loaded.confirmed_shipped_lsn, 500);
    assert_eq!(loaded.next_segment_seq, 10);

    // Helper: create a pending segment with seq=1, first_lsn=1, last_lsn=2.
    let make_pending = |eng: &mut MvccStorageEngine<InMemoryPageDevice, WalJournal>| {
        let mut s = WalShipper::open(None).unwrap();
        let mut t = InMemoryWalArchiveTransport::new();
        t.set_fail_next_puts(1);
        let cap = s.capture_raw_wal_tail(eng, 0).unwrap();
        let (prep, cur) = s.encode_captured_wal_tail(&cap, None, 0, 1_000).unwrap();
        assert!(s
            .ship_pending_wal_segment(
                PendingWalSegment {
                    prepared: prep,
                    next_cursor: cur,
                },
                (None, None),
                &mut t,
                "r2/retry",
                1_000,
            )
            .is_err());
        assert!(s.pending_segment().is_some());
        s
    };

    // 2a) Different SHA for same seq -> discard pending & reset cursor.
    let mut s_sha = make_pending(&mut engine);
    let mut conflict_m = ArchiveManifest::new(tid_hex.clone());
    conflict_m.confirmed_shipped_lsn = 0;
    conflict_m.next_segment_seq = 1;
    conflict_m.segments.push(ArchiveSegmentEntry {
        seq: 1,
        key: "different".into(),
        first_lsn: 1,
        last_lsn: 2,
        first_txn_id: 1,
        last_txn_id: 1,
        min_clock_ms: 1,
        max_clock_ms: 1,
        sha256_hex: "00".repeat(32),
        crc32: 0,
        byte_len: 1,
    });
    assert!(s_sha
        .retry_pending_wal_segment((Some(conflict_m), None), &mut transport, "r2/retry", 2_000)
        .unwrap()
        .is_none());
    assert!(s_sha.pending_segment().is_none());
    assert_eq!(s_sha.read_cursor().shipped_offset, 0);

    // 2b) Remote next_segment_seq > pending seq -> discard pending & reset cursor.
    let mut s_seq = make_pending(&mut engine);
    let mut seq_m = ArchiveManifest::new(tid_hex.clone());
    seq_m.confirmed_shipped_lsn = 0;
    seq_m.next_segment_seq = 2;
    assert!(s_seq
        .retry_pending_wal_segment((Some(seq_m), None), &mut transport, "r2/retry", 2_000)
        .unwrap()
        .is_none());
    assert!(s_seq.pending_segment().is_none());
    assert_eq!(s_seq.read_cursor().shipped_offset, 0);

    // 2c) Partial overlap (first_lsn <= confirmed_shipped_lsn < last_lsn) -> discard pending.
    let mut s_ov = make_pending(&mut engine);
    let mut ov_m = ArchiveManifest::new(tid_hex);
    ov_m.confirmed_shipped_lsn = 1;
    ov_m.next_segment_seq = 1;
    assert!(s_ov
        .retry_pending_wal_segment((Some(ov_m), None), &mut transport, "r2/retry", 2_000)
        .unwrap()
        .is_none());
    assert!(s_ov.pending_segment().is_none());
    assert_eq!(s_ov.read_cursor().shipped_offset, 0);
}

#[test]
fn empty_frames_after_rollback_keep_incremental_cursor_shipped_lsn_at_floor() {
    let mut engine = setup_engine();
    let mut p = [0u8; PAGE_SIZE];
    p[0..4].copy_from_slice(b"RLBK");
    engine.wal_mut().append_frame(7, 1, &p).unwrap();
    engine.wal_mut().append_rollback(7).unwrap();
    engine.wal_mut().group_commit_sync().unwrap();

    let shipper = WalShipper::open(None).unwrap();
    let floor_lsn = 0;
    let captured = shipper.capture_raw_wal_tail(&mut engine, floor_lsn).unwrap();
    let (prepared, next_cursor) = shipper
        .encode_captured_wal_tail(&captured, None, floor_lsn, 5_000)
        .unwrap();
    assert_eq!(next_cursor.shipped_lsn, floor_lsn);
    assert!(prepared
        .payload_is_none_via_ship(&shipper)
        .is_ok());
}

trait PreparedCheck {
    fn payload_is_none_via_ship(&self, shipper: &WalShipper) -> Result<(), ()>;
}
impl PreparedCheck for toonstudio_rust_db::wal_shipper::PreparedWalSegment {
    fn payload_is_none_via_ship(&self, _shipper: &WalShipper) -> Result<(), ()> {
        let mut s = WalShipper::open(None).map_err(|_| ())?;
        let mut t = InMemoryWalArchiveTransport::new();
        let rep = s
            .ship_prepared_segment(self.clone(), (None, None), &mut t, "r2/empty", 5_000)
            .map_err(|_| ())?;
        if rep.shipped_frames == 0 && rep.segment_key.is_none() {
            Ok(())
        } else {
            Err(())
        }
    }
}
