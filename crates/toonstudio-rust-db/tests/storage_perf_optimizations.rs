#![forbid(unsafe_code)]
//! `toonstudio-rust-db` 저장소·WAL·PK 인덱스·프리리스트·지연 커서 성능 회귀 테스트.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use toonstudio_rust_db::storage_traits::WalCommittedTxn;
use toonstudio_rust_db::{
    DbValue, InMemoryPageDevice, Lsn, MvccStorageEngine, PageDevice, PageId, PagedBTree,
    PagerBufferPool, SqlDialectEngine, SqlExecutor, ToonDb, ToonDbConfig, ToonDbError, TxnId,
    WalJournal, WalJournalStore, PAGE_SIZE,
};

#[derive(Default)]
struct WalCounters {
    append_frames: AtomicUsize,
    append_commits: AtomicUsize,
    append_rollbacks: AtomicUsize,
    syncs: AtomicUsize,
}

impl WalCounters {
    fn reset(&self) {
        self.append_frames.store(0, Ordering::SeqCst);
        self.append_commits.store(0, Ordering::SeqCst);
        self.append_rollbacks.store(0, Ordering::SeqCst);
        self.syncs.store(0, Ordering::SeqCst);
    }
}

struct CountingWal {
    inner: WalJournal,
    counts: Arc<WalCounters>,
}

impl WalJournalStore for CountingWal {
    fn append_frame(
        &mut self,
        tid: TxnId,
        pid: PageId,
        data: &[u8; PAGE_SIZE],
    ) -> Result<Lsn, ToonDbError> {
        self.counts.append_frames.fetch_add(1, Ordering::SeqCst);
        self.inner.append_frame(tid, pid, data)
    }

    fn append_commit(&mut self, tid: TxnId) -> Result<Lsn, ToonDbError> {
        self.counts.append_commits.fetch_add(1, Ordering::SeqCst);
        self.inner.append_commit(tid)
    }

    fn append_rollback(&mut self, tid: TxnId) -> Result<Lsn, ToonDbError> {
        self.counts.append_rollbacks.fetch_add(1, Ordering::SeqCst);
        self.inner.append_rollback(tid)
    }

    fn group_commit_sync(&mut self) -> Result<Lsn, ToonDbError> {
        self.counts.syncs.fetch_add(1, Ordering::SeqCst);
        self.inner.group_commit_sync()
    }

    fn read_committed_txns(&self) -> Result<Vec<WalCommittedTxn>, ToonDbError> {
        self.inner.read_committed_txns()
    }

    fn truncate_checkpoint(&mut self, seq: u64) -> Result<(), ToonDbError> {
        self.inner.truncate_checkpoint(seq)
    }

    fn discard_pending(&mut self) {
        self.inner.discard_pending();
    }

    fn current_lsn(&self) -> Lsn {
        self.inner.current_lsn()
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
fn txn_dirty_pages_writes_delta_frames_while_preserving_dirty_snapshot_acid() {
    let counts = Arc::new(WalCounters::default());
    let dev = InMemoryPageDevice::new();
    let pager = PagerBufferPool::new(dev, 64).unwrap();
    let wal = CountingWal {
        inner: WalJournal::open_in_memory().unwrap(),
        counts: Arc::clone(&counts),
    };
    let engine = MvccStorageEngine::open(pager, wal).unwrap();
    let mut exec = SqlExecutor::new(engine);

    exec.execute_sql(
        "CREATE TABLE kv (ns TEXT NOT NULL, k TEXT NOT NULL, v BLOB NOT NULL, PRIMARY KEY (ns, k))",
        &[],
    )
    .unwrap();

    // 체크포인트 없이 20회 커밋하면서 매번 오버플로 페이지(>4KiB)를 추가해 dirty_pages_snapshot을 키운다.
    let mut prev_dirty_len = exec.storage().pager().dirty_pages_snapshot().len();
    for i in 0..20u32 {
        counts.reset();
        let payload = vec![(i & 0xFF) as u8; 5_000];
        exec.execute_sql(
            "INSERT OR REPLACE INTO kv (ns, k, v) VALUES ($1, $2, $3)",
            &[
                DbValue::Text("doc".into()),
                DbValue::Text(format!("k{i:03}")),
                DbValue::Blob(payload),
            ],
        )
        .unwrap();
        let frames = counts.append_frames.load(Ordering::SeqCst);
        let cur_dirty = exec.storage().pager().dirty_pages_snapshot().len();
        assert!(cur_dirty > prev_dirty_len, "dirty_frames는 체크포인트 전까지 유지되어야 함");
        prev_dirty_len = cur_dirty;
        assert!(
            frames <= 6,
            "i={i}: WAL 프레임({frames})이 누적 dirty({cur_dirty})가 아닌 delta(O(1)) 수준이어야 함"
        );
        assert_eq!(exec.storage().pager().txn_dirty_page_count(), 0);
    }

    // 동일 체크포인트 미실행 상태에서 새 페이지 0개만 변경하는 UPDATE가 Page 0 + 리프 1~2장만 WAL에 쓰는지 확인
    counts.reset();
    exec.execute_sql(
        "UPDATE kv SET v = $1 WHERE ns = 'doc' AND k = 'k000'",
        &[DbValue::Blob(vec![0x5Au8; 5_000])],
    )
    .unwrap();
    let upd_frames = counts.append_frames.load(Ordering::SeqCst);
    assert!(
        upd_frames < prev_dirty_len / 4 && upd_frames <= 6,
        "upd_frames={upd_frames}, total_dirty={prev_dirty_len}"
    );
}

#[test]
fn standalone_select_explain_and_readonly_txn_skip_wal_and_fsync() {
    let counts = Arc::new(WalCounters::default());
    let dev = InMemoryPageDevice::new();
    let pager = PagerBufferPool::new(dev, 32).unwrap();
    let wal = CountingWal {
        inner: WalJournal::open_in_memory().unwrap(),
        counts: Arc::clone(&counts),
    };
    let engine = MvccStorageEngine::open(pager, wal).unwrap();
    let mut exec = SqlExecutor::new(engine);

    exec.execute_sql(
        "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
        &[],
    )
    .unwrap();
    exec.execute_sql("INSERT INTO notes VALUES (1, 'hello')", &[])
        .unwrap();
    let ts_before = exec.storage().pager().header().last_commit_ts;
    counts.reset();

    for sql in [
        "SELECT id, body FROM notes WHERE id = 1",
        "SELECT COUNT(*) FROM notes",
        "EXPLAIN SELECT id FROM notes WHERE id = 1",
        "EXPLAIN UPDATE notes SET body = 'x' WHERE id = 1",
        "EXPLAIN DELETE FROM notes WHERE id = 1",
    ] {
        let _ = exec.execute_sql(sql, &[]).unwrap();
    }
    exec.execute_sql("BEGIN", &[]).unwrap();
    let r = exec.execute_sql("SELECT body FROM notes WHERE id = 1", &[]).unwrap();
    assert_eq!(r.rows, vec![vec![DbValue::Text("hello".into())]]);
    exec.execute_sql("COMMIT", &[]).unwrap();

    assert_eq!(counts.append_frames.load(Ordering::SeqCst), 0);
    assert_eq!(counts.append_commits.load(Ordering::SeqCst), 0);
    assert_eq!(counts.syncs.load(Ordering::SeqCst), 0);
    assert_eq!(exec.storage().pager().header().last_commit_ts, ts_before);
}

#[test]
fn pk_lookup_matches_full_scan_with_overflow_missing_ranges_and_dml() {
    let cfg = ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    };
    let mut db = ToonDb::open_in_memory_with_config(cfg).unwrap();
    db.execute_batch(
        "CREATE TABLE kv (ns TEXT NOT NULL, k TEXT NOT NULL, payload BLOB NOT NULL, tag TEXT, PRIMARY KEY (ns, k));
         CREATE TABLE chk (id INTEGER PRIMARY KEY, v INTEGER NOT NULL CHECK (v >= 0));",
    )
    .unwrap();

    for ns in ["alpha", "beta"] {
        for i in 0..60u32 {
            let blob = if i % 10 == 0 {
                vec![(i & 0xFF) as u8; 5_200]
            } else {
                format!("{ns}:{i:03}").into_bytes()
            };
            db.execute(
                "INSERT INTO kv (ns, k, payload, tag) VALUES ($1, $2, $3, $4)",
                &[
                    DbValue::Text(ns.into()),
                    DbValue::Text(format!("k{i:03}")),
                    DbValue::Blob(blob),
                    DbValue::Text(if i % 2 == 0 { "even" } else { "odd" }.into()),
                ],
            )
            .unwrap();
        }
    }

    // EXPLAIN이 PK 포인트/범위 계획을 선택하는지 확인
    let exp_pt = db
        .execute("EXPLAIN SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k010'", &[])
        .unwrap();
    assert!(
        exp_pt.rows[0][2].as_str().unwrap().contains("USING PRIMARY KEY ("),
        "unexpected explain: {:?}",
        exp_pt.rows[0][2]
    );
    let exp_rng = db
        .execute("EXPLAIN SELECT k FROM kv WHERE ns = 'alpha' AND k >= 'k010' AND k < 'k015'", &[])
        .unwrap();
    assert!(
        exp_rng.rows[0][2]
            .as_str()
            .unwrap()
            .contains("USING PRIMARY KEY RANGE"),
        "unexpected explain: {:?}",
        exp_rng.rows[0][2]
    );
    let exp_scan = db
        .execute("EXPLAIN SELECT k FROM kv WHERE ns = 'alpha' OR k = 'k010'", &[])
        .unwrap();
    assert_eq!(exp_scan.rows[0][2].as_str().unwrap(), "SCAN TABLE kv");

    // PK 포인트/범위/모순/미존재 키 결과가 풀 스캔(OR 0=1 강제)과 정확히 일치해야 함
    for where_sql in [
        "ns = 'alpha' AND k = 'k010'",
        "ns = 'alpha' AND k = 'missing'",
        "ns = 'alpha' AND k = 'k010' AND k = 'k011'",
        "ns = 'alpha' AND k >= 'k010' AND k <= 'k014'",
        "ns = 'beta' AND k > 'k055'",
        "ns = 'beta' AND tag = 'even'",
    ] {
        let fast = db
            .execute(&format!("SELECT ns, k, payload, tag FROM kv WHERE {where_sql} ORDER BY ns, k"), &[])
            .unwrap();
        let full = db
            .execute(
                &format!("SELECT ns, k, payload, tag FROM kv WHERE ({where_sql}) OR 1 = 0 ORDER BY ns, k"),
                &[],
            )
            .unwrap();
        assert_eq!(fast.rows, full.rows, "mismatch for WHERE {where_sql}");
    }

    // INSERT OR REPLACE / OR IGNORE / ON CONFLICT DO UPDATE / UPDATE / DELETE 검증
    db.execute(
        "INSERT OR IGNORE INTO kv (ns, k, payload, tag) VALUES ('alpha', 'k010', $1, 'ignored')",
        &[DbValue::Blob(vec![1])],
    )
    .unwrap();
    assert_eq!(
        db.execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k010'", &[]).unwrap().rows,
        vec![vec![DbValue::Text("even".into())]]
    );
    db.execute(
        "INSERT OR REPLACE INTO kv (ns, k, payload, tag) VALUES ('alpha', 'k010', $1, 'replaced')",
        &[DbValue::Blob(vec![9u8; 4_500])],
    )
    .unwrap();
    db.execute(
        "INSERT INTO kv (ns, k, payload, tag) VALUES ('alpha', 'k010', $1, 'new')
         ON CONFLICT(ns, k) DO UPDATE SET tag = 'upserted'",
        &[DbValue::Blob(vec![2])],
    )
    .unwrap();
    assert_eq!(
        db.execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k010'", &[]).unwrap().rows,
        vec![vec![DbValue::Text("upserted".into())]]
    );
    db.execute("UPDATE kv SET tag = 'edited' WHERE ns = 'alpha' AND k = 'k012'", &[])
        .unwrap();
    assert_eq!(
        db.execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k012'", &[]).unwrap().rows,
        vec![vec![DbValue::Text("edited".into())]]
    );
    db.execute("UPDATE kv SET k = 'k012_moved' WHERE ns = 'alpha' AND k = 'k012'", &[])
        .unwrap();
    assert!(db
        .execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k012'", &[])
        .unwrap()
        .rows
        .is_empty());
    assert_eq!(
        db.execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k012_moved'", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Text("edited".into())]]
    );
    db.execute("DELETE FROM kv WHERE ns = 'alpha' AND k = 'k012_moved'", &[])
        .unwrap();
    assert!(db
        .execute("SELECT tag FROM kv WHERE ns = 'alpha' AND k = 'k012_moved'", &[])
        .unwrap()
        .rows
        .is_empty());

    // CHECK 없는 테이블 NOT NULL 및 CHECK 있는 테이블 CHECK 위반 검증
    assert!(matches!(
        db.execute("INSERT INTO kv (ns, k, payload, tag) VALUES ('alpha', 'n1', NULL, 'x')", &[]),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    assert!(matches!(
        db.execute("INSERT INTO chk (id, v) VALUES (1, -5)", &[]),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    db.execute("INSERT INTO chk (id, v) VALUES (1, 10)", &[]).unwrap();
}

#[test]
fn allocate_zeroed_frame_skips_disk_read_and_freelist_dirty_skips_redundant_writes() {
    let dev = ReadCountingDevice {
        inner: InMemoryPageDevice::new(),
        reads: AtomicUsize::new(0),
    };
    let mut pager = PagerBufferPool::new(dev, 16).unwrap();
    pager.device().reads.store(0, Ordering::SeqCst);

    let p1 = pager.allocate_page().unwrap();
    let p2 = pager.allocate_page().unwrap();
    assert_eq!(pager.device().reads.load(Ordering::SeqCst), 0);
    assert!(!pager.is_freelist_dirty());

    pager.persist_freelist_to_disk().unwrap();
    assert!(!pager.dirty_page_ids().contains(&0));

    pager.free_page(p1).unwrap();
    assert!(pager.is_freelist_dirty());
    pager.persist_freelist_to_disk().unwrap();
    assert!(!pager.is_freelist_dirty());
    assert_eq!(pager.header().free_list_head, p1);

    let reused = pager.allocate_page().unwrap();
    assert_eq!(reused, p1);
    assert!(pager.is_freelist_dirty());
    pager.persist_freelist_to_disk().unwrap();
    assert!(!pager.is_freelist_dirty());
    assert_eq!(pager.header().free_list_head, 0);
    assert_ne!(reused, p2);
}

#[test]
fn btree_scan_range_lazy_streams_overflows_and_short_circuits() {
    let dev = InMemoryPageDevice::new();
    let mut pager = PagerBufferPool::new(dev, 32).unwrap();
    let mut root = PagedBTree::create_empty(&mut pager).unwrap();
    for i in 0..80u32 {
        let k = format!("row:{i:04}").into_bytes();
        let v = if i % 10 == 0 {
            vec![(i & 0xFF) as u8; 4_600]
        } else {
            format!("v-{i}").into_bytes()
        };
        root = PagedBTree::put(&mut pager, root, k, &v).unwrap();
    }
    let mut visited = Vec::new();
    PagedBTree::scan_range_lazy(
        &mut pager,
        root,
        b"row:0018",
        Some(b"row:0042"),
        None,
        |k, v| {
            let key_s = String::from_utf8(k.to_vec()).unwrap();
            if key_s == "row:0020" {
                assert_eq!(v.len(), 4_600);
            }
            visited.push(key_s);
            Ok(visited.len() < 5)
        },
    )
    .unwrap();
    assert_eq!(
        visited,
        vec!["row:0018", "row:0019", "row:0020", "row:0021", "row:0022"]
    );
}
