#![forbid(unsafe_code)]

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_rust_db::checksum_crypto::{sha256_hex, sign_r2_sigv4_headers, SigV4Request};
use toonstudio_rust_db::crash_device::{
    apply_truncated_wal_tail_to_file, CrashMode, FaultyPageDevice,
};
use toonstudio_rust_db::fk_constraint::{build_sorted_parent_keys, validate_sorted_references};
use toonstudio_rust_db::mvcc_txn::MvccStorageEngine;
use toonstudio_rust_db::object_snapshot_sync::export_pager_snapshot;
use toonstudio_rust_db::pager_buffer::DbFileHeader;
use toonstudio_rust_db::storage_traits::SnapshotTransport;
use toonstudio_rust_db::wal_journal::WalJournal;
use toonstudio_rust_db::wal_pitr::{restore_pager_to_target, PitrTarget};
use toonstudio_rust_db::wal_shipper::{
    ArchivePutMode, InMemoryWalArchiveTransport, WalArchiveTransport, WalShipper,
};
use toonstudio_rust_db::{
    DbValue, InMemoryPageDevice, InMemorySnapshotTransport, PageDevice, PagerBufferPool,
    SqlDialectEngine, SqlExecutor, ToonDb, ToonDbConfig, ToonDbError, PAGE_SIZE,
};

fn test_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let p = std::env::temp_dir().join(format!(
        "toonstudio_l3_db_{tag}_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&p);
    fs::create_dir_all(&p).expect("create test dir");
    p
}

#[test]
fn crash_modes_recover_committed_state_and_reject_partial_writes() {
    // 1. DroppedSync: flushed page before fsync reverts on power loss, WAL restores committed txn!
    let dir = test_dir("crash_modes");
    let wal_path = dir.join("dropped.wal");
    let dev = FaultyPageDevice::new(InMemoryPageDevice::new()).unwrap();
    {
        let pager = PagerBufferPool::new(dev, 8).unwrap();
        let wal = WalJournal::open_file(&wal_path).unwrap();
        let engine = MvccStorageEngine::open(pager, wal).unwrap();
        let mut exec = SqlExecutor::new(engine);
        exec.execute_sql("CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT)", &[])
            .unwrap();
        let _ = exec.storage_mut().checkpoint().unwrap();

        let mut engine = exec.into_inner();
        engine
            .pager_mut()
            .device_mut()
            .set_crash_mode(Some(CrashMode::DroppedSync));
        let mut exec = SqlExecutor::new(engine);
        exec.execute_sql("INSERT INTO notes VALUES ('n1', 'durable')", &[])
            .unwrap();
        // Flush dirty pages into volatile cache without durable sync, then lose power before checkpoint truncates WAL!
        let mut engine = exec.into_inner();
        let _ = engine.pager_mut().flush_all();
        engine
            .pager_mut()
            .device_mut()
            .simulate_power_loss()
            .unwrap();
        let recovered_dev = engine.pager().device().clone();
        let mut rec_pager = PagerBufferPool::new(recovered_dev, 8).unwrap();
        let mut rec_wal =
            WalJournal::open_file_with_lsn_floor(&wal_path, rec_pager.header().checkpoint_lsn)
                .unwrap();
        let _ = rec_wal.recover_into_pager(&mut rec_pager).unwrap();
        let mut rec_exec = SqlExecutor::new(MvccStorageEngine::open(rec_pager, rec_wal).unwrap());
        let out = rec_exec
            .execute_sql("SELECT body FROM notes WHERE id = 'n1'", &[])
            .unwrap();
        assert_eq!(out.rows[0][0].as_str(), Some("durable"));
    }

    // 2. PartialHeaderWrite + MidPageTornWrite + FailAfterN return I/O errors and reject torn Page 0.
    let mut faulty = FaultyPageDevice::new(InMemoryPageDevice::new()).unwrap();
    faulty.set_crash_mode(Some(CrashMode::PartialHeaderWrite { valid_bytes: 20 }));
    let hdr_page = DbFileHeader::default().encode_page();
    assert!(faulty.write_page(0, &hdr_page).is_err());
    let mut disk0 = [0u8; PAGE_SIZE];
    faulty.read_page(0, &mut disk0).unwrap();
    assert!(DbFileHeader::decode_page(&disk0).is_err());

    let mut torn_dev = FaultyPageDevice::new(InMemoryPageDevice::new()).unwrap();
    let p1 = torn_dev.allocate_page().unwrap();
    torn_dev.sync().unwrap();
    torn_dev.set_crash_mode(Some(CrashMode::MidPageTornWrite {
        target_page: p1,
        written_bytes: 128,
    }));
    assert!(torn_dev.write_page(p1, &[0xBBu8; PAGE_SIZE]).is_err());
    let mut got_p1 = [0u8; PAGE_SIZE];
    torn_dev.read_page(p1, &mut got_p1).unwrap();
    assert_eq!(&got_p1[..128], &[0xBBu8; 128]);
    assert_eq!(&got_p1[128..], &[0u8; PAGE_SIZE - 128]);

    let mut limit_dev = FaultyPageDevice::new(InMemoryPageDevice::new()).unwrap();
    limit_dev.set_crash_mode(Some(CrashMode::FailAfterN(1)));
    assert!(limit_dev.write_page(0, &hdr_page).is_ok());
    assert!(limit_dev.write_page(0, &hdr_page).is_err());

    // 3. TruncatedWalTail strips torn tail on reopen without losing prior committed txns.
    let db_path = dir.join("tail.db");
    {
        let mut db = ToonDb::open(&db_path).unwrap();
        db.execute("CREATE TABLE items (id TEXT PRIMARY KEY, qty INTEGER)", &[])
            .unwrap();
        db.execute("INSERT INTO items VALUES ('i1', 10)", &[])
            .unwrap();
    }
    let tail_wal = dir.join("tail.db-wal");
    fs::OpenOptions::new()
        .append(true)
        .open(&tail_wal)
        .unwrap()
        .write_all(&[0x46, 0x4C, 0x41, 0x57, 1, 2, 3, 4])
        .unwrap();
    apply_truncated_wal_tail_to_file(&tail_wal, 3).unwrap();
    let mut reopened = ToonDb::open(&db_path).unwrap();
    assert!(reopened.recovery_stats().truncated_tail_bytes > 0);
    let q = reopened
        .execute("SELECT qty FROM items WHERE id = 'i1'", &[])
        .unwrap();
    assert_eq!(q.rows[0][0].as_i64(), Some(10));

    let _ = fs::remove_dir_all(&dir);
}

use std::io::Write;

#[test]
fn wal_shipper_cas_retention_barrier_and_pitr_timeline_fork() {
    let dir = test_dir("shipper_pitr");
    let db_path = dir.join("main.db");
    let state_path = dir.join(".wal-shipper-state.json");
    let mut snap_transport = InMemorySnapshotTransport::new();
    let mut wal_transport = InMemoryWalArchiveTransport::new();
    let mut shipper = WalShipper::open(Some(&state_path)).unwrap();

    let mut db = ToonDb::open_with_config(
        &db_path,
        ToonDbConfig {
            bootstrap_core_schema: false,
            ..ToonDbConfig::default()
        },
    )
    .unwrap();
    db.storage_mut()
        .set_clock_override_ms(Some(1_765_000_000_000));
    db.execute(
        "CREATE TABLE ledger (id TEXT PRIMARY KEY, bal NUMERIC(12, 2))",
        &[],
    )
    .unwrap();
    let snap_lsn = db.wal_stats();
    let snap_manifest = export_pager_snapshot(
        db.storage_mut().pager_mut(),
        &mut snap_transport,
        "r2/base",
        snap_lsn,
        1_765_000_000_000,
        "{}",
    )
    .unwrap();
    let tid = db.storage_mut().pager().header().timeline_id;
    shipper
        .set_base_snapshot_anchor(
            &mut wal_transport,
            "r2/archive",
            tid,
            &snap_manifest.key,
            snap_manifest.snapshot_lsn,
        )
        .unwrap();

    // Commit txn A at t1 and ship it.
    db.storage_mut()
        .set_clock_override_ms(Some(1_765_000_010_000));
    db.execute("INSERT INTO ledger VALUES ('a1', '100.50')", &[])
        .unwrap();
    let ship1 = shipper
        .ship_pending(
            db.storage_mut(),
            &mut wal_transport,
            "r2/archive",
            1_765_000_010_000,
        )
        .unwrap();
    assert!(ship1.shipped_frames > 0);
    let lsn_after_a1 = ship1.confirmed_shipped_lsn;

    // Commit txn B at t2 while R2 upload fails -> retention barrier keeps WAL frames after lsn_after_a1!
    db.storage_mut()
        .set_clock_override_ms(Some(1_765_000_020_000));
    db.execute("INSERT INTO ledger VALUES ('a2', '250.00')", &[])
        .unwrap();
    wal_transport.set_fail_next_puts(1);
    assert!(shipper
        .ship_pending(
            db.storage_mut(),
            &mut wal_transport,
            "r2/archive",
            1_765_000_020_000
        )
        .is_err());

    let ckpt = db.checkpoint().unwrap();
    assert_eq!(
        db.storage_mut().pager().header().checkpoint_lsn,
        db.wal_stats()
    );
    assert!(ckpt.checkpoint_seq >= 2);
    // Unshipped txn B frames MUST remain in WAL until shipped!
    let retained = db
        .storage_mut()
        .wal_mut()
        .read_committed_frames_after(lsn_after_a1)
        .unwrap();
    assert!(!retained.is_empty());

    // Now shipping succeeds -> ship B at t2 and reopen DB verifying monotonic LSN floor!
    let ship2 = shipper
        .ship_pending(
            db.storage_mut(),
            &mut wal_transport,
            "r2/archive",
            1_765_000_020_000,
        )
        .unwrap();
    assert!(ship2.confirmed_shipped_lsn > lsn_after_a1);
    assert!(state_path.exists());
    let lsn_before_reopen = db.wal_stats();
    drop(db);

    let reopened = ToonDb::open_with_config(
        &db_path,
        ToonDbConfig {
            bootstrap_core_schema: false,
            ..ToonDbConfig::default()
        },
    )
    .unwrap();
    assert!(reopened.wal_stats() >= lsn_before_reopen);

    // CAS mismatch + timeline divergence checks:
    assert!(wal_transport
        .put_object(
            &ship1.segment_key.unwrap(),
            b"overwrite",
            ArchivePutMode::IfNoneMatchStar,
        )
        .is_err());

    // PITR back to LSN of txn A (`lsn_after_a1`): excludes txn B and forks a new timeline!
    let pitr_dev = InMemoryPageDevice::new();
    let mut pitr_pager = PagerBufferPool::new(pitr_dev, 16).unwrap();
    let (pitr_rep, forked_manifest) = restore_pager_to_target(
        &mut pitr_pager,
        &snap_transport,
        &wal_transport,
        "r2/archive",
        &PitrTarget::Lsn(lsn_after_a1),
    )
    .unwrap();
    assert_ne!(pitr_rep.source_timeline_id, pitr_rep.new_timeline_id);
    assert_eq!(pitr_rep.restored_lsn, lsn_after_a1);
    assert_eq!(forked_manifest.branch_lsn, Some(lsn_after_a1));

    let pitr_wal =
        WalJournal::open_file_with_lsn_floor(dir.join("pitr.wal"), pitr_rep.restored_lsn).unwrap();
    let mut pitr_exec = SqlExecutor::new(MvccStorageEngine::open(pitr_pager, pitr_wal).unwrap());
    let rows = pitr_exec
        .execute_sql("SELECT id, bal FROM ledger ORDER BY id", &[])
        .unwrap();
    assert_eq!(rows.rows.len(), 1);
    assert_eq!(rows.rows[0][0].as_str(), Some("a1"));
    assert_eq!(rows.rows[0][1].as_str(), Some("100.5"));

    // ISO-UTC PITR target parses cleanly too!
    let mut iso_pager = PagerBufferPool::new(InMemoryPageDevice::new(), 16).unwrap();
    let (iso_rep, _) = restore_pager_to_target(
        &mut iso_pager,
        &snap_transport,
        &wal_transport,
        "r2/archive",
        &PitrTarget::IsoUtc("2025-12-06T03:06:55.000Z".into()),
    )
    .unwrap();
    assert!(iso_rep.restored_lsn <= ship2.confirmed_shipped_lsn);
    assert!(!snap_transport.list_snapshots("r2/").unwrap().is_empty());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn fk_cascade_set_null_restrict_and_self_cycle_plus_decimal_jsonb_builtins() {
    let mut db = ToonDb::open_with_config(
        std::env::temp_dir().join(format!("toonstudio_fk_sql_{}.db", std::process::id())),
        ToonDbConfig {
            bootstrap_core_schema: false,
            ..ToonDbConfig::default()
        },
    )
    .unwrap();
    let cleanup_dir = db.storage_mut().wal().wal_path().unwrap().to_path_buf();

    db.execute_batch(
        r#"
        CREATE TABLE dept (
            id TEXT PRIMARY KEY,
            budget NUMERIC(10, 2) NOT NULL,
            meta JSONB NOT NULL
        );
        CREATE TABLE emp (
            id TEXT PRIMARY KEY,
            dept_id TEXT REFERENCES dept(id) ON DELETE CASCADE ON UPDATE CASCADE,
            manager_id TEXT REFERENCES emp(id) ON DELETE CASCADE,
            badge_id TEXT
        );
        CREATE TABLE audit (
            id TEXT PRIMARY KEY,
            emp_id TEXT REFERENCES emp(id) ON DELETE SET NULL
        );
        CREATE TABLE lock_ref (
            id TEXT PRIMARY KEY,
            dept_id TEXT NOT NULL REFERENCES dept(id) ON DELETE RESTRICT
        );
        "#,
    )
    .unwrap();

    // Decimal precision & canonical JSONB + ::cast + gen_random_uuid + now
    db.execute(
        "INSERT INTO dept VALUES ('d1', ('1234.500')::numeric, ('{ \"z\": 2, \"a\": 1.0 }')::jsonb)",
        &[],
    )
    .unwrap();
    let dept_res = db
        .execute(
            "SELECT id, budget, meta, jsonb_typeof(meta), char_length(gen_random_uuid()), now() FROM dept",
            &[],
        )
        .unwrap();
    assert_eq!(dept_res.rows[0][1].as_str(), Some("1234.5"));
    assert_eq!(dept_res.rows[0][2].as_str(), Some(r#"{"a":1,"z":2}"#));
    assert_eq!(dept_res.rows[0][3].as_str(), Some("object"));
    assert_eq!(dept_res.rows[0][4].as_i64(), Some(36));
    assert!(dept_res.rows[0][5].as_str().unwrap().ends_with('Z'));

    // Self-ref + missing parent rejection
    assert!(matches!(
        db.execute(
            "INSERT INTO emp VALUES ('e1', 'missing_dept', NULL, 'b1')",
            &[]
        ),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    db.execute("INSERT INTO emp VALUES ('e1', 'd1', 'e1', 'b1')", &[])
        .unwrap();
    db.execute("INSERT INTO emp VALUES ('e2', 'd1', 'e1', 'b2')", &[])
        .unwrap();
    // Create mutual self cycle e1.manager_id = e2
    db.execute("UPDATE emp SET manager_id = 'e2' WHERE id = 'e1'", &[])
        .unwrap();
    db.execute("INSERT INTO audit VALUES ('aud1', 'e2')", &[])
        .unwrap();

    // Update parent PK ON UPDATE CASCADE updates child dept_id
    db.execute("UPDATE dept SET id = 'd1_renamed' WHERE id = 'd1'", &[])
        .unwrap();
    let emp_d = db
        .execute("SELECT dept_id FROM emp WHERE id = 'e1'", &[])
        .unwrap();
    assert_eq!(emp_d.rows[0][0].as_str(), Some("d1_renamed"));

    // Restrict prevents delete when lock_ref exists
    db.execute("INSERT INTO lock_ref VALUES ('lr1', 'd1_renamed')", &[])
        .unwrap();
    assert!(matches!(
        db.execute("DELETE FROM dept WHERE id = 'd1_renamed'", &[]),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    db.execute("DELETE FROM lock_ref WHERE id = 'lr1'", &[])
        .unwrap();

    // Delete parent cascades emp cycle (e1 <-> e2) without infinite loop and SET NULLs audit.emp_id!
    db.execute("DELETE FROM dept WHERE id = 'd1_renamed'", &[])
        .unwrap();
    assert_eq!(db.execute("SELECT id FROM emp", &[]).unwrap().rows.len(), 0);
    let aud = db
        .execute("SELECT emp_id FROM audit WHERE id = 'aud1'", &[])
        .unwrap();
    assert!(aud.rows[0][0].is_null());

    // validate_sorted_references fast path
    let parents = vec![(vec![], vec![DbValue::Text("p1".into())])];
    let sorted = build_sorted_parent_keys(&parents, &[0]).unwrap();
    let ok_child = vec![(vec![], vec![DbValue::Text("p1".into())])];
    assert_eq!(
        validate_sorted_references(&sorted, &ok_child, &[0], "fk").unwrap(),
        1
    );
    let bad_child = vec![(vec![], vec![DbValue::Text("p2".into())])];
    assert!(validate_sorted_references(&sorted, &bad_child, &[0], "fk").is_err());

    let db_main = cleanup_dir.with_file_name(
        cleanup_dir
            .file_name()
            .unwrap()
            .to_string_lossy()
            .trim_end_matches("-wal"),
    );
    drop(db);
    let _ = fs::remove_file(&cleanup_dir);
    let _ = fs::remove_file(&db_main);
}

#[test]
fn sigv4_extra_headers_signs_cas_headers_deterministically() {
    let body = b"segment-bytes";
    let sha = sha256_hex(body);
    let bundle = sign_r2_sigv4_headers(
        &SigV4Request {
            method: "PUT",
            host: "account.r2.cloudflarestorage.com",
            canonical_uri: "/toonstudio/segments/01.tswseg",
            canonical_query: "",
            region: "auto",
            service: "s3",
            amz_date: "20261216T000000Z",
            payload_sha256_hex: &sha,
            access_key_id: "AKIAEXAMPLE",
            secret_access_key: "secret-key",
        },
        &[
            ("If-None-Match", "*"),
            ("Content-Type", "application/octet-stream"),
        ],
    )
    .unwrap();
    assert_eq!(
        bundle.signed_headers,
        "content-type;host;if-none-match;x-amz-content-sha256;x-amz-date"
    );
    assert!(bundle
        .authorization
        .contains("SignedHeaders=content-type;host;if-none-match;x-amz-content-sha256;x-amz-date"));
}

#[test]
fn fk_pk_update_cascades_child_composite_pk_and_keeps_self_ref_consistent() {
    let mut db = ToonDb::open_in_memory_with_config(ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    })
    .unwrap();
    db.execute_batch(
        r#"
        CREATE TABLE parent (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
        CREATE TABLE child_pk (
            parent_id INTEGER NOT NULL REFERENCES parent(id) ON UPDATE CASCADE,
            seq INTEGER NOT NULL,
            note TEXT,
            PRIMARY KEY (parent_id, seq)
        );
        CREATE TABLE self_cascade (
            id INTEGER PRIMARY KEY,
            pid INTEGER REFERENCES self_cascade(id) ON UPDATE CASCADE
        );
        CREATE TABLE self_restrict (
            id INTEGER PRIMARY KEY,
            pid INTEGER REFERENCES self_restrict(id) ON UPDATE RESTRICT
        );
        "#,
    )
    .unwrap();

    db.execute("INSERT INTO parent VALUES (1, 'one'), (2, 'two')", &[])
        .unwrap();
    db.execute("INSERT INTO child_pk VALUES (1, 10, 'first')", &[])
        .unwrap();
    // Updating parent PK cascades child's composite PK (deletes old (1,10), inserts new (3,10)).
    db.execute("UPDATE parent SET id = 3 WHERE id = 1", &[])
        .unwrap();
    assert!(db
        .execute("SELECT note FROM child_pk WHERE parent_id = 1 AND seq = 10", &[])
        .unwrap()
        .rows
        .is_empty());
    assert_eq!(
        db.execute("SELECT note FROM child_pk WHERE parent_id = 3 AND seq = 10", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Text("first".into())]]
    );
    // Cascading into an existing child composite PK must fail with ConstraintViolation.
    db.execute("INSERT INTO child_pk VALUES (2, 10, 'existing')", &[])
        .unwrap();
    assert!(matches!(
        db.execute("UPDATE parent SET id = 2 WHERE id = 3", &[]),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    // Verify rollback left parent 3 and child (3, 10) intact.
    assert_eq!(
        db.execute("SELECT parent_id FROM child_pk WHERE note = 'first'", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(3)]]
    );

    // Self-referencing CASCADE: updating (1, 1) to id = 2 updates pid to 2 as well (no dangling pid=1).
    db.execute("INSERT INTO self_cascade VALUES (1, 1)", &[])
        .unwrap();
    db.execute("UPDATE self_cascade SET id = 2 WHERE id = 1", &[])
        .unwrap();
    assert_eq!(
        db.execute("SELECT id, pid FROM self_cascade", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(2), DbValue::Int64(2)]]
    );

    // Self-referencing RESTRICT: updating (1, 1) to id = 2 without changing pid must be rejected.
    db.execute("INSERT INTO self_restrict VALUES (1, 1)", &[])
        .unwrap();
    assert!(matches!(
        db.execute("UPDATE self_restrict SET id = 2 WHERE id = 1", &[]),
        Err(ToonDbError::ConstraintViolation(_))
    ));
    assert_eq!(
        db.execute("SELECT id, pid FROM self_restrict", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(1), DbValue::Int64(1)]]
    );
    // ON CONFLICT DO UPDATE PK change on self-referencing CASCADE also cascades pid cleanly.
    db.execute(
        "INSERT INTO self_cascade VALUES (2, 2) ON CONFLICT(id) DO UPDATE SET id = 5",
        &[],
    )
    .unwrap();
    assert_eq!(
        db.execute("SELECT id, pid FROM self_cascade", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(5), DbValue::Int64(5)]]
    );
}
