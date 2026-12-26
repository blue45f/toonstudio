#![forbid(unsafe_code)]

use super::*;
use crate::checksum_crypto::crc32_ieee;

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

    let (recovered, truncated) = HlcStrokeWalStore::recover_from_wal_bytes(&crashed_wal).unwrap();
    assert_eq!(truncated, 11);
    assert_eq!(recovered.committed_records(), 4);
    assert_eq!(
        recovered.room_index_entry("wet-oil-cut1"),
        store.room_index_entry("wet-oil-cut1")
    );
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

#[test]
fn file_backed_flush_pending_to_writer_fails_closed_and_preserves_flush_to_file_durability() {
    let tmp_path = std::env::temp_dir().join(format!(
        "toonstudio-hlc-wal-failclosed-{}.tshs",
        std::process::id()
    ));
    let _ = fs::remove_file(&tmp_path);

    let (mut store, _) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    let f1 = build_valid_tsh1((7_000_u64 << 16) | 1, 21, 8, &[1, 2, 3, 4]);
    store
        .append_tsh1_stroke("cut-fc:ink", 1, "s-durable", &f1)
        .unwrap();
    let pending_snapshot = store.wal_bytes().to_vec();
    assert!(!pending_snapshot.is_empty());

    // 파일 기반 저장소에 임의 writer 플러시를 시도하면 fail-closed로 거부되고 wal_bytes가 보존되어야 한다.
    let mut external_sink = Vec::new();
    let err = store
        .flush_pending_to_writer(&mut external_sink)
        .unwrap_err();
    assert!(matches!(err, HlcStrokeStoreError::IoError(ref msg) if msg.contains("flush_to_file")));
    assert!(external_sink.is_empty());
    assert_eq!(store.wal_bytes(), pending_snapshot.as_slice());

    // 후속 flush_to_file은 보존된 미플러시 버퍼 전체를 디스크에 영속화해야 한다.
    let flushed = store.flush_to_file(&tmp_path).unwrap();
    assert_eq!(flushed, pending_snapshot.len());
    assert!(store.wal_bytes().is_empty());

    // 빈 버퍼 상태에서도 파일 기반 저장소는 flush_pending_to_writer를 일관되게 거부한다.
    assert!(matches!(
        store.flush_pending_to_writer(&mut external_sink),
        Err(HlcStrokeStoreError::IoError(_))
    ));

    let (reopened, trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    assert_eq!(trunc, 0);
    let active = reopened.scan_active_domain_strokes("cut-fc:ink");
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].key.stroke_id, "s-durable");

    let _ = fs::remove_file(&tmp_path);
}
