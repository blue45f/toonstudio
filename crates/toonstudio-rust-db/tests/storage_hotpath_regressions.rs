#![forbid(unsafe_code)]
//! 핫패스 스토리지 엔진 최적화 회귀 테스트:
//! - `SmallRowKey` 인라인(<=128B) 및 힙 오버플로(>128B) 동등성 + MVCC/인덱스 조회
//! - B+Tree 슬롯 오프셋 `partition_point` 이진 탐색(다중 분할·오버플로·범위 하한 탐색·손상 방어)
//! - `HlcStrokeWalStore` 방별 오프셋 직행 `read_since_hlc`·O(1) 스킵·재오픈 복구·단일 write 병합
//! - `record_codec` 정확한 길이 사전 계산 기반 단일 할당 직렬화 왕복
//! - `PagerBufferPool` 전체 페이지 덮어쓰기 시 불필요한 디스크 읽기/0-채우기 생략

use std::fs::{self, OpenOptions};
use std::io::{self, Seek, SeekFrom, Write};
use std::sync::atomic::{AtomicUsize, Ordering};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;
use toonstudio_rust_db::hlc_stroke_store::{
    HlcStrokeBatchItem, HlcStrokeWalStore, RoomWalIndexEntry,
};
use toonstudio_rust_db::mvcc_row_key::{SmallRowKey, ROW_KEY_PREFIX, SMALL_ROW_KEY_INLINE_CAP};
use toonstudio_rust_db::{
    decode_row, encode_row, encoded_row_len, DbValue, InMemoryPageDevice, PageDevice, PageId,
    PagedBTree, PagerBufferPool, ToonDb, ToonDbConfig, ToonDbError, BTREE_PAGE_FORMAT_VERSION,
    PAGE_SIZE,
};

fn build_tsh1(hlc: u64, actor: u32, samples: u32, body: &[u8]) -> Vec<u8> {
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

#[derive(Default)]
struct CountingWriter {
    write_calls: usize,
    buf: Vec<u8>,
}

impl Write for CountingWriter {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.write_calls += 1;
        self.buf.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

struct ReadCountingDevice {
    inner: InMemoryPageDevice,
    reads: AtomicUsize,
}

impl PageDevice for ReadCountingDevice {
    fn page_count(&self) -> Result<u32, ToonDbError> {
        self.inner.page_count()
    }

    fn read_page(&self, page_id: PageId, buf: &mut [u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.inner.read_page(page_id, buf)
    }

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
        self.inner.write_page(page_id, buf)
    }

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError> {
        self.inner.allocate_page()
    }

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError> {
        self.inner.truncate_pages(new_page_count)
    }

    fn sync(&mut self) -> Result<(), ToonDbError> {
        self.inner.sync()
    }
}

#[test]
fn small_row_key_inline_and_overflow_match_and_work_in_mvcc_point_and_index_lookups() {
    for pk_len in [0usize, 1, 32, 125, 126, 127, 128, 192, 384] {
        let pk: Vec<u8> = (0..pk_len).map(|i| ((i * 17 + 3) & 0xFF) as u8).collect();
        let small = SmallRowKey::for_pk(&pk);
        let mut expected = Vec::with_capacity(ROW_KEY_PREFIX.len() + pk.len());
        expected.extend_from_slice(ROW_KEY_PREFIX);
        expected.extend_from_slice(&pk);

        assert_eq!(small.as_slice(), expected.as_slice());
        assert_eq!(small.is_inline(), 2 + pk_len <= SMALL_ROW_KEY_INLINE_CAP);
        assert_eq!(small.into_vec(), expected);
    }

    let mut db = ToonDb::open_in_memory_with_config(ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    })
    .unwrap();
    db.execute_batch(
        "CREATE TABLE docs (id TEXT PRIMARY KEY, group_tag TEXT NOT NULL, score INTEGER NOT NULL);
         CREATE INDEX idx_docs_group ON docs (group_tag);",
    )
    .unwrap();

    let short_id = "short-pk-001".to_string();
    let boundary_id = "b".repeat(120);
    let overflow_id = "x".repeat(220);

    for (idx, (id, tag, score)) in [
        (&short_id, "g-inline", 10i64),
        (&boundary_id, "g-inline", 20i64),
        (&overflow_id, "g-overflow", 30i64),
    ]
    .into_iter()
    .enumerate()
    {
        db.execute(
            "INSERT INTO docs (id, group_tag, score) VALUES ($1, $2, $3)",
            &[
                DbValue::Text(id.clone()),
                DbValue::Text(tag.into()),
                DbValue::Int64(score + idx as i64),
            ],
        )
        .unwrap();
    }

    // 포인트 PK 조회 (인라인·경계·>128B 오버플로 모두 정확 일치)
    for (id, expected_score) in [(&short_id, 10i64), (&boundary_id, 21i64), (&overflow_id, 32i64)]
    {
        let res = db
            .execute("SELECT score FROM docs WHERE id = $1", &[DbValue::Text(id.clone())])
            .unwrap();
        assert_eq!(res.rows, vec![vec![DbValue::Int64(expected_score)]]);
    }

    // 보조 인덱스 프로브 경로에서도 인라인·오버플로 PK 행이 정상 복원되어야 한다.
    let by_overflow_idx = db
        .execute(
            "SELECT id, score FROM docs WHERE group_tag = 'g-overflow'",
            &[],
        )
        .unwrap();
    assert_eq!(
        by_overflow_idx.rows,
        vec![vec![DbValue::Text(overflow_id), DbValue::Int64(32)]]
    );
}

#[test]
fn btree_slotted_partition_point_binary_search_across_splits_overflows_and_corruption() {
    let dev = InMemoryPageDevice::new();
    let mut pager = PagerBufferPool::new(dev, 64).unwrap();
    let mut root = PagedBTree::create_empty(&mut pager).unwrap();

    // 리프 및 내부 노드가 다중 분할되도록 520개 항목(오버플로 값 포함)을 비순차 삽입
    for step in 0..520u32 {
        let i = (step * 73) % 520;
        let key = format!("entry:{i:05}").into_bytes();
        let val = if i % 37 == 0 {
            vec![(i & 0xFF) as u8; 5_300]
        } else {
            format!("val-{i:05}-{}", "q".repeat((i % 32) as usize + 8)).into_bytes()
        };
        root = PagedBTree::put(&mut pager, root, key, &val).unwrap();
    }

    // 모든 키 포인트 get 및 경계 미존재 키 검증
    for i in 0..520u32 {
        let key = format!("entry:{i:05}").into_bytes();
        let got = PagedBTree::get(&mut pager, root, &key).unwrap().unwrap();
        if i % 37 == 0 {
            assert_eq!(got.len(), 5_300);
            assert!(got.iter().all(|&b| b == (i & 0xFF) as u8));
        } else {
            assert_eq!(
                got,
                format!("val-{i:05}-{}", "q".repeat((i % 32) as usize + 8)).into_bytes()
            );
        }
    }
    for missing in [
        b"entry:00000!".as_slice(),
        b"entry:00259a",
        b"entry:00520",
        b"a",
        b"z",
    ] {
        assert!(PagedBTree::get(&mut pager, root, missing).unwrap().is_none());
    }

    // 다중 리프를 가로지르는 범위 하한(lower-bound) 탐색 검증
    let mut range_keys = Vec::new();
    PagedBTree::scan_range_lazy(
        &mut pager,
        root,
        b"entry:00110a",
        Some(b"entry:00190"),
        None,
        |k, v| {
            let s = String::from_utf8(k.to_vec()).unwrap();
            if s == "entry:00111" || s == "entry:00148" || s == "entry:00185" {
                assert_eq!(v.len(), 5_300);
            }
            range_keys.push(s);
            Ok(true)
        },
    )
    .unwrap();
    assert_eq!(range_keys.len(), 79);
    assert_eq!(range_keys.first().unwrap(), "entry:00111");
    assert_eq!(range_keys.last().unwrap(), "entry:00189");

    // 손상된 슬롯 오프셋(< data_start 또는 >= PAGE_SIZE)이 패닉 대신 Corrupted 오류를 반환하는지 확인
    let mut bad_leaf = [0u8; PAGE_SIZE];
    bad_leaf[0..2].copy_from_slice(&0x4254u16.to_le_bytes());
    bad_leaf[2] = 1;
    bad_leaf[3] = BTREE_PAGE_FORMAT_VERSION;
    bad_leaf[4..8].copy_from_slice(&1u32.to_le_bytes());
    bad_leaf[24..26].copy_from_slice(&8u16.to_le_bytes()); // data_start(26) 미만
    let bad_pid = pager.allocate_page_with_data(&bad_leaf).unwrap();
    assert!(matches!(
        PagedBTree::get(&mut pager, bad_pid, b"any"),
        Err(ToonDbError::Corrupted { .. })
    ));
}

#[test]
fn hlc_stroke_wal_room_offset_seek_skip_reopen_recovery_and_single_write_coalescing() {
    let tmp_path = std::env::temp_dir().join(format!(
        "toonstudio-hlc-hotpath-reg-{}.tshs",
        std::process::id()
    ));
    let _ = fs::remove_file(&tmp_path);

    let (mut store, trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    assert_eq!(trunc, 0);
    assert_eq!(store.tail_offset(), 8);

    // 1) 다중 청크 배치가 단일 write() 시스템 콜로 병합되는지 CountingWriter로 검증
    let mut mem_store = HlcStrokeWalStore::new();
    let batch_frames: Vec<Vec<u8>> = (1..=8u64)
        .map(|i| build_tsh1((1_000 + i) << 16, 1, i as u32, &[i as u8; 16]))
        .collect();
    let batch_sids: Vec<String> = (1..=8u64).map(|i| format!("coalesce-{i}")).collect();
    let batch_items: Vec<HlcStrokeBatchItem<'_>> = (0..8)
        .map(|i| HlcStrokeBatchItem {
            material_domain_id: "room-batch",
            fencing_epoch: 1,
            stroke_id: &batch_sids[i],
            tsh1_frame: &batch_frames[i],
        })
        .collect();
    mem_store.append_tsh1_batch(&batch_items).unwrap();
    let mut sink = CountingWriter::default();
    let written = mem_store.flush_pending_to_writer(&mut sink).unwrap();
    assert!(written > 400);
    assert_eq!(
        sink.write_calls, 1,
        "다중 청크 배치는 단일 write 호출로 병합되어야 한다"
    );

    // 2) 파일 기반 저장소에 room-alpha(앞쪽) + room-beta(뒤쪽) 기록 및 플러시
    let a1 = build_tsh1(100, 1, 4, &[1, 2, 3]);
    let a2 = build_tsh1(200, 1, 5, &[4, 5, 6]);
    store
        .append_tsh1_batch(&[
            HlcStrokeBatchItem {
                material_domain_id: "room-alpha",
                fencing_epoch: 1,
                stroke_id: "a-1",
                tsh1_frame: &a1,
            },
            HlcStrokeBatchItem {
                material_domain_id: "room-alpha",
                fencing_epoch: 1,
                stroke_id: "a-2",
                tsh1_frame: &a2,
            },
        ])
        .unwrap();
    let alpha_tail = store.tail_offset();
    assert!(alpha_tail > 8);

    let b1 = build_tsh1(300, 2, 7, &[7, 8, 9, 10]);
    let b2 = build_tsh1(450, 2, 8, &[11, 12, 13, 14]);
    let b3 = build_tsh1(600, 2, 9, &[15, 16, 17, 18]);
    store
        .append_tsh1_batch(&[
            HlcStrokeBatchItem {
                material_domain_id: "room-beta",
                fencing_epoch: 1,
                stroke_id: "b-1",
                tsh1_frame: &b1,
            },
            HlcStrokeBatchItem {
                material_domain_id: "room-beta",
                fencing_epoch: 1,
                stroke_id: "b-2",
                tsh1_frame: &b2,
            },
            HlcStrokeBatchItem {
                material_domain_id: "room-beta",
                fencing_epoch: 1,
                stroke_id: "b-3",
                tsh1_frame: &b3,
            },
        ])
        .unwrap();
    store.flush_to_file(&tmp_path).unwrap();

    let expected_alpha_idx = RoomWalIndexEntry {
        min_hlc: 100,
        max_hlc: 200,
        first_file_offset: 8,
        frame_count: 2,
    };
    let expected_beta_idx = RoomWalIndexEntry {
        min_hlc: 300,
        max_hlc: 600,
        first_file_offset: alpha_tail,
        frame_count: 3,
    };
    assert_eq!(store.room_index_entry("room-alpha"), Some(expected_alpha_idx));
    assert_eq!(store.room_index_entry("room-beta"), Some(expected_beta_idx));

    // 미플러시 메모리 테일 + 디스크 혼합 조회 검증
    let b4 = build_tsh1(750, 2, 10, &[19, 20]);
    store
        .append_tsh1_stroke("room-beta", 1, "b-4", &b4)
        .unwrap();
    let hybrid = store.read_since_hlc("room-beta", 300).unwrap();
    let hybrid_ids: Vec<&str> = hybrid.iter().map(|r| r.key.stroke_id.as_str()).collect();
    assert_eq!(hybrid_ids, vec!["b-2", "b-3", "b-4"]);
    store.flush_to_file(&tmp_path).unwrap();

    // 3) 디스크 끝에 torn tail 주입 후 재오픈 복구 시 방 인덱스와 tail_offset이 정확히 재구축되어야 한다.
    {
        let mut f = OpenOptions::new().append(true).open(&tmp_path).unwrap();
        f.write_all(&[0x77, 0x00, 0x00, 0x00, 0xAA, 0xBB]).unwrap();
        f.sync_all().unwrap();
    }
    let (reopened, disk_trunc) = HlcStrokeWalStore::open_or_recover_file(&tmp_path).unwrap();
    assert_eq!(disk_trunc, 6);
    assert_eq!(
        reopened.room_index_entry("room-alpha"),
        Some(expected_alpha_idx)
    );
    assert_eq!(
        reopened.room_index_entry("room-beta"),
        Some(RoomWalIndexEntry {
            min_hlc: 300,
            max_hlc: 750,
            first_file_offset: alpha_tail,
            frame_count: 4,
        })
    );
    assert_eq!(reopened.tail_offset(), store.tail_offset());

    // 4) O(1) max_hlc 스킵 + first_file_offset 직행 seek 증명:
    // room-alpha 영역 바이트를 디스크에서 고의 손상시켜도 room-beta seek과 room-alpha O(1) 스킵이 모두 성공해야 한다!
    {
        let mut f = OpenOptions::new().write(true).open(&tmp_path).unwrap();
        f.seek(SeekFrom::Start(12)).unwrap();
        f.write_all(&[0xFF; 20]).unwrap();
        f.sync_all().unwrap();
    }
    assert!(
        reopened.read_since_hlc("room-alpha", 200).unwrap().is_empty(),
        "since_hlc >= max_hlc는 디스크를 읽지 않고 O(1)로 빈 결과를 반환해야 한다"
    );
    assert!(reopened.read_since_hlc("room-missing", 0).unwrap().is_empty());
    let beta_delta = reopened.read_since_hlc("room-beta", 450).unwrap();
    let beta_ids: Vec<&str> = beta_delta.iter().map(|r| r.key.stroke_id.as_str()).collect();
    assert_eq!(beta_ids, vec!["b-3", "b-4"]);

    let _ = fs::remove_file(&tmp_path);
}

#[test]
fn record_codec_precomputes_exact_length_for_single_allocation_roundtrip() {
    let rows: Vec<Vec<DbValue>> = vec![
        vec![],
        vec![DbValue::Null, DbValue::Int64(i64::MIN), DbValue::Float64(-0.5)],
        vec![
            DbValue::Text("웹툰 스튜디오 고성능 단일 할당 테스트 ".repeat(120)),
            DbValue::Blob((0..4_096).map(|i| (i & 0xFF) as u8).collect()),
            DbValue::F32Vec((0..256).map(|i| (i as f32) * 0.125).collect()),
        ],
    ];

    for row in &rows {
        let exact = encoded_row_len(row).unwrap();
        let encoded = encode_row(row).unwrap();
        assert_eq!(encoded.len(), exact);
        assert_eq!(
            encoded.capacity(),
            exact,
            "encode_row는 재할당 없는 단일 정확 크기 할당이어야 한다"
        );
        let decoded = decode_row(&encoded).unwrap();
        assert_eq!(&decoded, row);
    }

    // 허용 벡터 차원 초과 시 할당 전에 오류를 반환해야 한다.
    let huge_vec = vec![DbValue::F32Vec(vec![0.0; 65_537])];
    assert!(encoded_row_len(&huge_vec).is_err());
    assert!(encode_row(&huge_vec).is_err());
}

#[test]
fn pager_full_page_overwrite_and_allocate_with_data_skip_redundant_reads_and_zero_fills() {
    let dev = ReadCountingDevice {
        inner: InMemoryPageDevice::new(),
        reads: AtomicUsize::new(0),
    };
    let mut pager = PagerBufferPool::new(dev, 4).unwrap();
    let p1 = pager.allocate_page_with_data(&[0x11u8; PAGE_SIZE]).unwrap();
    let p2 = pager.allocate_page_with_data(&[0x22u8; PAGE_SIZE]).unwrap();
    let p3 = pager.allocate_page_with_data(&[0x33u8; PAGE_SIZE]).unwrap();
    let p4 = pager.allocate_page_with_data(&[0x44u8; PAGE_SIZE]).unwrap();
    pager.flush_all().unwrap();

    // 캐시를 비운 뒤 전체 페이지 덮어쓰기(write_page)가 불필요한 device.read_page 없이 동작하는지 확인
    pager.reset_cache_and_reload().unwrap();
    pager.device().reads.store(0, Ordering::SeqCst);

    pager.write_page(p2, &[0xABu8; PAGE_SIZE]).unwrap();
    assert_eq!(
        pager.device().reads.load(Ordering::SeqCst),
        0,
        "캐시 미스 전체 페이지 덮어쓰기는 불필요한 디스크 읽기를 생략해야 한다"
    );
    assert_eq!(pager.read_page(p2).unwrap(), [0xABu8; PAGE_SIZE]);
    assert_eq!(pager.read_page(p1).unwrap(), [0x11u8; PAGE_SIZE]);
    assert_eq!(pager.read_page(p3).unwrap(), [0x33u8; PAGE_SIZE]);
    assert_eq!(pager.read_page(p4).unwrap(), [0x44u8; PAGE_SIZE]);

    // 범위 밖 페이지 ID 덮어쓰기는 여전히 PageOutOfBounds 오류를 반환해야 한다.
    assert!(matches!(
        pager.write_page(999, &[0xFFu8; PAGE_SIZE]),
        Err(ToonDbError::PageOutOfBounds { .. })
    ));

    // 프리리스트 재사용 + allocate_page_with_data 검증
    pager.free_page(p3).unwrap();
    let reused = pager.allocate_page_with_data(&[0xCDu8; PAGE_SIZE]).unwrap();
    assert_eq!(reused, p3);
    assert_eq!(pager.read_page(reused).unwrap(), [0xCDu8; PAGE_SIZE]);
}
