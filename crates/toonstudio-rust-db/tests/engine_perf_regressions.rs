#![forbid(unsafe_code)]
//! 스토리지 엔진 핵심 성능 경로·불변식 회귀 테스트 (CRC32, Lazy Pager, B+Tree, MVCC, HLC WAL).

use std::collections::BTreeSet;
use std::fs;
use toonstudio_rust_db::checksum_crypto::{crc32_ieee, crc32_update};
use toonstudio_rust_db::hlc_stroke_store::{HlcStrokeBatchItem, HlcStrokeWalStore};
use toonstudio_rust_db::mvcc_version::{
    decode_mvcc_versions, encode_mvcc_versions, select_visible_row_slice, select_visible_version,
    MvccSnapshot, MvccVersionEntry,
};
use toonstudio_rust_db::{
    BTreeCursor, ColumnType, DbValue, InMemoryPageDevice, MvccStorageEngine, PageBTreeCursor,
    PagedBTree, PagerBufferPool, TableColumnSchema, TableSchema, WalJournal, PAGE_SIZE,
};

fn make_tsh1(hlc: u64, actor: u32, samples: u32, body: &[u8]) -> Vec<u8> {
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
fn lazy_pager_cold_boot_avoids_eager_32mib_allocation_and_tracks_dirty_set_and_with_page() {
    let dev = InMemoryPageDevice::new();
    let mut pager = PagerBufferPool::new(dev, 8192).unwrap();
    // 8192 프레임 용량이어도 콜드 부팅 시 실제 4KiB 버퍼 할당은 0개(페이지 0을 아직 캐시하지 않음)여야 한다.
    assert_eq!(pager.allocated_frame_buffers(), 0);
    assert_eq!(pager.stats().dirty_pages, 0);

    let mut page_ids = Vec::new();
    for i in 0..12u32 {
        let pid = pager.allocate_page().unwrap();
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..4].copy_from_slice(&i.to_le_bytes());
        buf[PAGE_SIZE - 4..].copy_from_slice(&i.to_le_bytes());
        pager.write_page(pid, &buf).unwrap();
        page_ids.push(pid);
    }
    assert_eq!(pager.allocated_frame_buffers(), 12);
    assert_eq!(pager.stats().dirty_pages, 12);
    assert_eq!(pager.dirty_page_ids(), page_ids);

    // with_page 제로-복사 조회 검증
    for (idx, &pid) in page_ids.iter().enumerate() {
        let (head, tail) = pager
            .with_page(pid, |buf| {
                Ok((
                    u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]),
                    u32::from_le_bytes([
                        buf[PAGE_SIZE - 4],
                        buf[PAGE_SIZE - 3],
                        buf[PAGE_SIZE - 2],
                        buf[PAGE_SIZE - 1],
                    ]),
                ))
            })
            .unwrap();
        assert_eq!(head, idx as u32);
        assert_eq!(tail, idx as u32);
    }

    // free_page O(1) 중복 차단 검증
    pager.free_page(page_ids[0]).unwrap();
    pager.free_page(page_ids[0]).unwrap();
    assert_eq!(pager.stats().free_pages_cached, 1);

    let flushed = pager.flush_all().unwrap();
    assert!(flushed >= 12);
    assert_eq!(pager.stats().dirty_pages, 0);
    assert!(pager.dirty_page_ids().is_empty());
    assert!(pager.dirty_pages_snapshot().is_empty());

    // reset_cache_and_reload 이후 지연 프레임 해제 및 프리리스트 복원 검증
    pager.reset_cache_and_reload().unwrap();
    assert!(pager.allocated_frame_buffers() <= 2);
    assert_eq!(pager.stats().free_pages_cached, 1);
}

#[test]
fn inplace_btree_get_and_partition_point_cursor_match_across_splits_and_overflows() {
    let dev = InMemoryPageDevice::new();
    let mut pager = PagerBufferPool::new(dev, 64).unwrap();
    let mut root = PagedBTree::create_empty(&mut pager).unwrap();

    for i in 0..320u32 {
        let key = format!("row:{i:05}").into_bytes();
        let val = if i % 40 == 0 {
            vec![(i & 0xFF) as u8; 5_400]
        } else {
            format!("payload-{i}-{}", "z".repeat(24)).into_bytes()
        };
        root = PagedBTree::put(&mut pager, root, key, &val).unwrap();
    }

    for i in 0..320u32 {
        let key = format!("row:{i:05}").into_bytes();
        let got = PagedBTree::get(&mut pager, root, &key).unwrap().unwrap();
        if i % 40 == 0 {
            assert_eq!(got.len(), 5_400);
            assert!(got.iter().all(|&b| b == (i & 0xFF) as u8));
        } else {
            assert_eq!(got, format!("payload-{i}-{}", "z".repeat(24)).into_bytes());
        }
    }
    assert!(PagedBTree::get(&mut pager, root, b"row:99999")
        .unwrap()
        .is_none());
    assert!(PagedBTree::get(&mut pager, root, b"row:00000a")
        .unwrap()
        .is_none());

    let mut cur =
        PageBTreeCursor::open_range(&mut pager, root, b"row:00125", Some(b"row:00155")).unwrap();
    let mut keys = Vec::new();
    if cur.seek_first().unwrap() {
        loop {
            let (k, _) = cur.current().unwrap();
            keys.push(String::from_utf8(k.to_vec()).unwrap());
            if !cur.next().unwrap() {
                break;
            }
        }
    }
    assert_eq!(keys.len(), 30);
    assert_eq!(keys.first().unwrap(), "row:00125");
    assert_eq!(keys.last().unwrap(), "row:00154");
}

#[test]
fn mvcc_zero_copy_visibility_read_scan_fastpath_and_commit_ts_gc_preserve_isolation() {
    let dev = InMemoryPageDevice::new();
    let pager = PagerBufferPool::new(dev, 64).unwrap();
    let wal = WalJournal::open_in_memory().unwrap();
    let mut eng = MvccStorageEngine::open(pager, wal).unwrap();

    let schema = TableSchema {
        name: "items".into(),
        columns: vec![
            TableColumnSchema {
                name: "id".into(),
                col_type: ColumnType::Integer,
                not_null: true,
                unique: true,
                default_expr: None,
                check_exprs: Vec::new(),
            },
            TableColumnSchema {
                name: "label".into(),
                col_type: ColumnType::Text,
                not_null: true,
                unique: false,
                default_expr: None,
                check_exprs: Vec::new(),
            },
        ],
        primary_key: vec!["id".into()],
        unique_sets: Vec::new(),
        table_checks: Vec::new(),
        foreign_keys: Vec::new(),
        indexes: Vec::new(),
        root_page: 0,
        next_rowid: 1,
    };

    let t0 = eng.begin_txn().unwrap();
    eng.put_table(t0, schema).unwrap();
    for id in 0..30i64 {
        eng.stage_row_write(
            t0,
            "items",
            format!("{id:04}").into_bytes(),
            vec![DbValue::Int64(id), DbValue::Text(format!("init-{id}"))],
        )
        .unwrap();
    }
    eng.commit_txn(t0).unwrap();

    // 스냅샷 리더를 열어둔 상태에서 다수의 커밋이 발생해도 격리 유지
    let reader = eng.begin_txn().unwrap();
    for round in 1..=20i64 {
        let w = eng.begin_txn().unwrap();
        eng.stage_row_write(
            w,
            "items",
            b"0005".to_vec(),
            vec![DbValue::Int64(5), DbValue::Text(format!("v-{round}"))],
        )
        .unwrap();
        eng.commit_txn(w).unwrap();
    }

    // reader 스냅샷은 여전히 초기값("init-5")을 봐야 한다.
    let reader_row = eng
        .get_row(Some(reader), "items", b"0005")
        .unwrap()
        .unwrap();
    assert_eq!(reader_row[1], DbValue::Text("init-5".into()));
    let reader_scan = eng.scan_table_rows(Some(reader), "items").unwrap();
    assert_eq!(reader_scan.len(), 30);
    assert_eq!(reader_scan[5].1[1], DbValue::Text("init-5".into()));

    // 최신 오토커밋 스캔은 "v-20"을 보고 PK 정렬 순서가 유지되어야 한다.
    let latest_scan = eng.scan_table_rows(None, "items").unwrap();
    assert_eq!(latest_scan.len(), 30);
    assert_eq!(latest_scan[5].1[1], DbValue::Text("v-20".into()));
    assert!(latest_scan.windows(2).all(|w| w[0].0 < w[1].0));

    eng.rollback_txn(reader).unwrap();

    // 롤백으로 active_txns가 비워진 이후에도 과거/최신 가시성이 일관되어야 한다.
    let after_gc = eng.get_row(None, "items", b"0005").unwrap().unwrap();
    assert_eq!(after_gc[1], DbValue::Text("v-20".into()));

    // 직접 MVCC 슬라이스 선택이 삭제 버전(tombstone)에서도 select_visible_version과 일치하는지 검증
    let versions = vec![
        MvccVersionEntry {
            xmin: 1,
            xmax: Some(2),
            deleted: false,
            row_bytes: b"alive".to_vec(),
        },
        MvccVersionEntry {
            xmin: 2,
            xmax: None,
            deleted: true,
            row_bytes: Vec::new(),
        },
    ];
    let raw = encode_mvcc_versions(&versions).unwrap();
    let decoded = decode_mvcc_versions(&raw).unwrap();
    let snap = MvccSnapshot {
        txn_id: 5,
        read_ts: 10,
        active_txns: BTreeSet::new(),
    };
    let resolve = |tid: u64| Some(tid);
    assert_eq!(
        select_visible_version(&decoded, &snap, &resolve).map(|v| v.row_bytes.as_slice()),
        select_visible_row_slice(&raw, &snap, &resolve).unwrap()
    );
}

#[test]
fn hlc_stroke_wal_file_handle_reuses_buffer_and_maintains_o1_domain_counters() {
    let tmp_path = std::env::temp_dir().join(format!(
        "toonstudio-hlc-perf-reg-{}.tshs",
        std::process::id()
    ));
    let _ = fs::remove_file(&tmp_path);

    let (mut store, _) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    assert_eq!(store.active_stroke_count(), 0);
    assert_eq!(store.active_domain_stroke_count("room1:ink"), 0);

    for i in 0..25u64 {
        let frame = make_tsh1((1000 + i) << 16, 1, 8, &[1, 2, 3, 4]);
        let sid = format!("s-{i}");
        store
            .append_tsh1_batch(&[HlcStrokeBatchItem {
                material_domain_id: "room1:ink",
                fencing_epoch: 1,
                stroke_id: &sid,
                tsh1_frame: &frame,
            }])
            .unwrap();
        let written = store.flush_to_file(&tmp_path).unwrap();
        assert!(written > 0);
        // 파일 백업 모드에서는 플러시 후 메모리 wal_bytes가 비워져 중복 상주를 방지해야 한다.
        assert_eq!(store.wal_bytes().len(), 0);
    }
    assert_eq!(store.active_stroke_count(), 25);
    assert_eq!(store.active_domain_stroke_count("room1:ink"), 25);
    assert_eq!(store.scan_active_domain_strokes("room1:ink").len(), 25);

    // 동일 stroke_id 덮어쓰기는 카운트를 중복 증가시키지 않아야 한다.
    let overwrite = make_tsh1(2000 << 16, 1, 10, &[9, 9]);
    store
        .append_tsh1_stroke("room1:ink", 1, "s-3", &overwrite)
        .unwrap();
    assert_eq!(store.active_domain_stroke_count("room1:ink"), 25);

    // 삭제(Tombstone) 및 구형 재도착 거절 시에도 카운터가 정확해야 한다.
    store
        .append_tombstone("room1:ink", 1, 3000 << 16, 1, "s-3")
        .unwrap();
    assert_eq!(store.active_domain_stroke_count("room1:ink"), 24);
    assert_eq!(store.active_stroke_count(), 24);

    let stale = make_tsh1(1500 << 16, 1, 4, &[7]);
    store
        .append_tsh1_stroke("room1:ink", 1, "s-3", &stale)
        .unwrap();
    assert_eq!(store.active_domain_stroke_count("room1:ink"), 24);
    assert_eq!(store.scan_active_domain_strokes("room1:ink").len(), 24);

    store.flush_to_file(&tmp_path).unwrap();
    // 파일 백업 저장소에 다른 경로로 flush하면 조용히 누락·손상시키지 않고 오류를 반환해야 한다.
    let other_path = tmp_path.with_extension("other.wal");
    assert!(store.flush_to_file(&other_path).is_err());

    let (reopened, trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    assert_eq!(trunc, 0);
    assert_eq!(reopened.active_domain_stroke_count("room1:ink"), 24);
    assert_eq!(reopened.active_stroke_count(), 24);
    assert_eq!(reopened.wal_bytes().len(), 0);

    // crc32_update 연속 분할 검증
    let data = vec![0xA5u8; 4096];
    let whole = crc32_ieee(&data);
    let split = !crc32_update(crc32_update(0xFFFF_FFFF, &data[..1337]), &data[1337..]);
    assert_eq!(whole, split);

    let _ = fs::remove_file(&tmp_path);
}
