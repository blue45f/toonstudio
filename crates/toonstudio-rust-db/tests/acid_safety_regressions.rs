#![forbid(unsafe_code)]

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_rust_db::btree_table_engine::PagedBTree;
use toonstudio_rust_db::pager_buffer::{DbFileHeader, FilePageDevice, FREELIST_TRUNK_MAGIC};
use toonstudio_rust_db::storage_traits::WalCommittedTxn;
use toonstudio_rust_db::wal_journal::WalJournal;
use toonstudio_rust_db::{
    crc32_ieee, decode_row, decode_snapshot_archive, json_extract_path, json_is_valid, DbValue,
    InMemoryPageDevice, Lsn, MvccStorageEngine, PageId, PagerBufferPool, ToonDb, ToonDbError,
    TxnId, WalJournalStore, BTREE_PAGE_FORMAT_VERSION, PAGE_SIZE,
};

fn make_temp_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_safety_{tag}_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("임시 디렉터리 생성 실패");
    dir
}
struct FailOnceWal<W> {
    inner: W,
    fail_next_sync: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

impl<W: WalJournalStore> WalJournalStore for FailOnceWal<W> {
    fn append_frame(
        &mut self,
        tid: TxnId,
        pid: PageId,
        data: &[u8; PAGE_SIZE],
    ) -> Result<Lsn, ToonDbError> {
        self.inner.append_frame(tid, pid, data)
    }
    fn append_commit(&mut self, tid: TxnId) -> Result<Lsn, ToonDbError> {
        self.inner.append_commit(tid)
    }
    fn append_rollback(&mut self, tid: TxnId) -> Result<Lsn, ToonDbError> {
        self.inner.append_rollback(tid)
    }
    fn group_commit_sync(&mut self) -> Result<Lsn, ToonDbError> {
        if self
            .fail_next_sync
            .swap(false, std::sync::atomic::Ordering::SeqCst)
        {
            return Err(ToonDbError::Io(
                "시뮬레이션된 WAL group_commit_sync 오류".into(),
            ));
        }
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
#[test]
fn wal_recovery_preserves_page0_and_reallocated_freelist_page() {
    let dir = make_temp_dir("freelist_wal");
    let db_path = dir.join("store.db");
    let wal_path = dir.join("store.db-wal");

    let freed_pid = {
        let dev = FilePageDevice::open(&db_path).unwrap();
        let mut pager = PagerBufferPool::new(dev, 8).unwrap();
        let p1 = pager.allocate_page().unwrap();
        let _p2 = pager.allocate_page().unwrap();
        let p3 = pager.allocate_page().unwrap();
        pager.free_page(p3).unwrap();
        let mut hdr = pager.header();
        hdr.catalog_root_page = p1;
        hdr.next_txn_id = 10;
        pager.set_header(hdr).unwrap();
        pager.flush_all().unwrap();
        p3
    };
    {
        let dev = FilePageDevice::open(&db_path).unwrap();
        let mut pager = PagerBufferPool::new(dev, 8).unwrap();
        let mut wal = WalJournal::open_file(&wal_path).unwrap();
        let reused = pager.allocate_page().unwrap();
        assert_eq!(reused, freed_pid);
        pager.write_page(reused, &[0x77u8; PAGE_SIZE]).unwrap();
        let mut hdr = DbFileHeader {
            next_txn_id: 99,
            free_list_head: 0,
            ..pager.header()
        };
        hdr.last_commit_ts = 55;
        pager.set_header(hdr).unwrap();
        pager.persist_freelist_to_disk().unwrap();
        for (pid, data) in pager.dirty_pages_snapshot() {
            wal.append_frame(99, pid, &data).unwrap();
        }
        wal.append_commit(99).unwrap();
        wal.group_commit_sync().unwrap();
    }

    let dev = FilePageDevice::open(&db_path).unwrap();
    let mut pager = PagerBufferPool::new(dev, 8).unwrap();
    let mut wal = WalJournal::open_file(&wal_path).unwrap();
    let stats = wal.recover_into_pager(&mut pager).unwrap();
    assert!(stats.replayed_pages >= 2);
    assert_eq!(pager.header().next_txn_id, 99);
    assert_eq!(pager.header().free_list_head, 0);
    assert_eq!(pager.stats().free_pages_cached, 0);
    let live = pager.read_page(freed_pid).unwrap();
    assert_eq!(live, [0x77u8; PAGE_SIZE]);
    assert_ne!(
        u32::from_le_bytes([live[0], live[1], live[2], live[3]]),
        FREELIST_TRUNK_MAGIC
    );
    let _ = fs::remove_dir_all(&dir);
}
#[test]
fn large_txn_over_256_pages_commits_no_steal_and_recovers_from_wal() {
    let dir = make_temp_dir("large_no_steal");
    let db_path = dir.join("big.db");
    let expected_blob = vec![0xCDu8; 300 * PAGE_SIZE];
    {
        let mut db = ToonDb::open(&db_path).unwrap();
        db.execute(
            "CREATE TABLE IF NOT EXISTS big_blobs (id TEXT PRIMARY KEY, payload BLOB NOT NULL)",
            &[],
        )
        .unwrap();
        db.checkpoint().unwrap();
        let before = db.pager_stats();

        db.execute(
            "INSERT INTO big_blobs (id, payload) VALUES ($1, $2)",
            &[
                DbValue::Text("b1".into()),
                DbValue::Blob(expected_blob.clone()),
            ],
        )
        .unwrap();
        let stats = db.pager_stats();
        assert!(stats.dirty_pages > 256);
        assert_eq!(stats.flushes, before.flushes);
    }

    let mut reopened = ToonDb::open(&db_path).unwrap();
    assert!(reopened.recovery_stats().replayed_pages > 256);
    let out = reopened
        .execute("SELECT payload FROM big_blobs WHERE id = 'b1'", &[])
        .unwrap();
    assert_eq!(out.rows.len(), 1);
    assert_eq!(out.rows[0][0], DbValue::Blob(expected_blob));
    reopened.checkpoint().unwrap();
    let _ = fs::remove_dir_all(&dir);
}
#[test]
fn failed_commit_txn_rolls_back_pager_wal_and_isolates_next_txn() {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use toonstudio_rust_db::{SqlDialectEngine, SqlExecutor};

    let fail_flag = Arc::new(AtomicBool::new(false));
    let dev = InMemoryPageDevice::new();
    let pager = PagerBufferPool::new(dev, 16).unwrap();
    let wal = FailOnceWal {
        inner: WalJournal::open_in_memory().unwrap(),
        fail_next_sync: Arc::clone(&fail_flag),
    };
    let engine = MvccStorageEngine::open(pager, wal).unwrap();
    let mut exec = SqlExecutor::new(engine);
    exec.execute_sql(
        "CREATE TABLE items (id TEXT PRIMARY KEY, val INTEGER NOT NULL)",
        &[],
    )
    .unwrap();
    exec.execute_sql("INSERT INTO items VALUES ('k1', 100)", &[])
        .unwrap();

    let hdr_before = exec.storage().pager().header();
    let dirty_before = exec.storage().pager().dirty_pages_snapshot();
    fail_flag.store(true, Ordering::SeqCst);
    exec.execute_sql("BEGIN", &[]).unwrap();
    exec.execute_sql("CREATE TABLE ghost_tbl (id TEXT PRIMARY KEY)", &[])
        .unwrap();
    exec.execute_sql("UPDATE items SET val = 999 WHERE id = 'k1'", &[])
        .unwrap();
    exec.execute_sql("INSERT INTO items VALUES ('k2', 200)", &[])
        .unwrap();
    let commit_err = exec.execute_sql("COMMIT", &[]);
    assert!(matches!(commit_err, Err(ToonDbError::Io(_))));
    assert!(exec.storage().get_table(None, "ghost_tbl").is_none());
    assert_eq!(exec.storage().pager().header(), hdr_before);
    assert_eq!(exec.storage().pager().dirty_pages_snapshot(), dirty_before);

    exec.execute_sql("INSERT INTO items VALUES ('k3', 300)", &[])
        .unwrap();
    assert_eq!(
        exec.storage().pager().header().last_commit_ts,
        hdr_before.last_commit_ts + 1
    );
    let rows = exec
        .execute_sql("SELECT id, val FROM items ORDER BY id ASC", &[])
        .unwrap();
    assert_eq!(
        rows.rows,
        vec![
            vec![DbValue::Text("k1".into()), DbValue::Int64(100)],
            vec![DbValue::Text("k3".into()), DbValue::Int64(300)],
        ]
    );
}
#[test]
fn sql_integer_overflow_and_divide_min_return_errors_instead_of_panic() {
    let mut db = ToonDb::open_in_memory().unwrap();
    db.execute(
        "CREATE TABLE nums (id INTEGER PRIMARY KEY, v INTEGER NOT NULL)",
        &[],
    )
    .unwrap();
    db.execute(
        "INSERT INTO nums (id, v) VALUES (1, $1), (2, $2), (3, 1)",
        &[DbValue::Int64(i64::MIN), DbValue::Int64(i64::MAX)],
    )
    .unwrap();

    for sql in [
        "SELECT -v FROM nums WHERE id = 1",
        "SELECT v / -1 FROM nums WHERE id = 1",
        "SELECT ABS(v) FROM nums WHERE id = 1",
        "SELECT v - 1 FROM nums WHERE id = 1",
        "SELECT v + 1 FROM nums WHERE id = 2",
        "SELECT v * 2 FROM nums WHERE id = 2",
    ] {
        let err = db.execute(sql, &[]);
        assert!(
            matches!(err, Err(ToonDbError::ConstraintViolation(_))),
            "{sql}: {err:?}"
        );
    }

    let sum_err = db.execute("SELECT SUM(v) FROM nums WHERE id >= 2", &[]);
    assert!(matches!(sum_err, Err(ToonDbError::ConstraintViolation(_))));
}
#[test]
fn corrupted_btree_row_and_snapshot_counts_fail_without_oom() {
    let dev = InMemoryPageDevice::new();
    let mut pager = PagerBufferPool::new(dev, 8).unwrap();

    for kind in [1u8, 2u8] {
        let pid = pager.allocate_page().unwrap();
        let mut page = [0u8; PAGE_SIZE];
        page[0..2].copy_from_slice(&0x4254u16.to_le_bytes());
        page[2] = kind;
        page[3] = BTREE_PAGE_FORMAT_VERSION;
        page[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
        pager.write_page(pid, &page).unwrap();
        assert!(matches!(
            PagedBTree::get(&mut pager, pid, b"k"),
            Err(ToonDbError::Corrupted { .. })
        ));
    }

    let ovf_pid = pager.allocate_page().unwrap();
    let mut ovf_leaf = [0u8; PAGE_SIZE];
    ovf_leaf[0..2].copy_from_slice(&0x4254u16.to_le_bytes());
    ovf_leaf[2] = 1;
    ovf_leaf[3] = BTREE_PAGE_FORMAT_VERSION;
    ovf_leaf[4..8].copy_from_slice(&1u32.to_le_bytes());
    ovf_leaf[24..26].copy_from_slice(&26u16.to_le_bytes());
    ovf_leaf[26..28].copy_from_slice(&1u16.to_le_bytes());
    ovf_leaf[28..32].copy_from_slice(&u32::MAX.to_le_bytes());
    ovf_leaf[34..38].copy_from_slice(&2u32.to_le_bytes());
    ovf_leaf[38] = b'k';
    pager.write_page(ovf_pid, &ovf_leaf).unwrap();
    assert!(matches!(
        PagedBTree::get(&mut pager, ovf_pid, b"k"),
        Err(ToonDbError::Corrupted { .. })
    ));
    assert!(matches!(
        decode_row(&[0xFF, 0xFF, 0x00]),
        Err(ToonDbError::Serialization(_))
    ));

    let mut snap = vec![0u8; 96];
    snap[0..8].copy_from_slice(b"TSSNAP_A");
    snap[8..12].copy_from_slice(&1u32.to_le_bytes());
    snap[12..16].copy_from_slice(&(PAGE_SIZE as u32).to_le_bytes());
    snap[16..20].copy_from_slice(&u32::MAX.to_le_bytes());
    let hcrc = crc32_ieee(&snap[0..44]);
    snap[44..48].copy_from_slice(&hcrc.to_le_bytes());
    assert!(matches!(
        decode_snapshot_archive(&snap),
        Err(ToonDbError::SnapshotIntegrity(_))
    ));
}
#[test]
fn deeply_nested_json_and_sql_expressions_hit_depth_limit() {
    let mut deep_json = String::new();
    for _ in 0..100 {
        deep_json.push('[');
    }
    deep_json.push('1');
    for _ in 0..100 {
        deep_json.push(']');
    }
    assert!(!json_is_valid(&deep_json));
    assert!(matches!(
        json_extract_path(&deep_json, "$"),
        Err(ToonDbError::Serialization(_))
    ));

    let mut db = ToonDb::open_in_memory().unwrap();
    db.execute("CREATE TABLE t (x INTEGER)", &[]).unwrap();

    let parens = format!("SELECT {}x{} FROM t", "(".repeat(90), ")".repeat(90));
    assert!(matches!(
        db.execute(&parens, &[]),
        Err(ToonDbError::SqlSyntax(_))
    ));

    let nots = format!("SELECT {}x FROM t", "NOT ".repeat(90));
    assert!(matches!(
        db.execute(&nots, &[]),
        Err(ToonDbError::SqlSyntax(_))
    ));

    let negs = format!("SELECT {}x FROM t", "-".repeat(90));
    assert!(matches!(
        db.execute(&negs, &[]),
        Err(ToonDbError::SqlSyntax(_))
    ));
}

#[test]
fn no_steal_keeps_dirty_pages_until_flush_and_clock_evicts_clean() {
    let dev = InMemoryPageDevice::new();
    let mut pool = PagerBufferPool::new(dev, 4).unwrap();
    let mut pages = Vec::new();
    for i in 1..=6u32 {
        let pid = pool.allocate_page().unwrap();
        let mut buf = [0u8; PAGE_SIZE];
        buf[0] = i as u8;
        pool.write_page(pid, &buf).unwrap();
        pages.push(pid);
    }
    assert_eq!(pool.stats().flushes, 0);
    assert_eq!(pool.dirty_pages_snapshot().len(), 6);
    assert_eq!(pool.device().raw_pages()[1][0], 0);
    pool.flush_all().unwrap();
    for (idx, pid) in pages.iter().enumerate() {
        let got = pool.read_page(*pid).unwrap();
        assert_eq!(got[0], (idx + 1) as u8);
    }
    assert!(pool.stats().evictions >= 2);
}

#[test]
fn freelist_reuses_freed_pages_and_persists() {
    let dev = InMemoryPageDevice::new();
    let mut pool = PagerBufferPool::new(dev, 8).unwrap();
    let p1 = pool.allocate_page().unwrap();
    let p2 = pool.allocate_page().unwrap();
    pool.free_page(p1).unwrap();
    pool.flush_all().unwrap();

    let dev_after = pool.device().clone();
    let mut reopened = PagerBufferPool::new(dev_after, 8).unwrap();
    let reused = reopened.allocate_page().unwrap();
    assert_eq!(reused, p1);
    assert_ne!(reused, p2);
}

#[test]
fn db_header_extension_roundtrip_and_crc_tamper_detection() {
    let hdr = DbFileHeader {
        timeline_id: [0xA5u8; 16],
        checkpoint_seq: 42,
        checkpoint_lsn: 9_001,
        ..DbFileHeader::default()
    };
    let mut page = hdr.encode_page();
    let decoded = DbFileHeader::decode_page(&page).unwrap();
    assert_eq!(decoded, hdr);

    page[60] ^= 0x01;
    assert!(matches!(
        DbFileHeader::decode_page(&page),
        Err(ToonDbError::ChecksumMismatch { .. })
    ));
}
