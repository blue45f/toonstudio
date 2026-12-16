#![forbid(unsafe_code)]
//! `key_codec`, `txn_clock`(`now()`/`DEFAULT (now())`), B+Tree 보조 인덱스(`CREATE [UNIQUE] INDEX`),
//! 플래너(`EXPLAIN`), MVCC 격리 및 파일 기반 WAL 크래시/재시작 복구 통합 테스트.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_rust_db::key_codec::{
    decode_uuid_key, encode_db_value_key, encode_index_prefix, encode_uuid_key, parse_uuid_bytes,
    prefix_upper_bound,
};
use toonstudio_rust_db::txn_clock::{format_utc_iso8601_ms, parse_utc_iso8601_ms, TxnClock};
use toonstudio_rust_db::{DbValue, ToonDb, ToonDbConfig, ToonDbError};

fn temp_db_path(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("toonstudio_rustdb_{label}_{nanos}"));
    let _ = fs::create_dir_all(&dir);
    dir.join("engine.db")
}

fn no_bootstrap_mem(
) -> ToonDb<toonstudio_rust_db::pager_buffer::InMemoryPageDevice, toonstudio_rust_db::WalJournal> {
    let cfg = ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    };
    ToonDb::open_in_memory_with_config(cfg).expect("open in-memory db")
}

#[test]
fn key_codec_preserves_order_for_null_signed_float_text_blob_uuid_and_desc() {
    let asc_values = vec![
        DbValue::Null,
        DbValue::Int64(i64::MIN),
        DbValue::Int64(-10_000),
        DbValue::Int64(-1),
        DbValue::Int64(0),
        DbValue::Int64(1),
        DbValue::Int64(i64::MAX),
        DbValue::Float64(f64::NEG_INFINITY),
        DbValue::Float64(-1.5),
        DbValue::Float64(0.0),
        DbValue::Float64(1.5),
        DbValue::Float64(f64::INFINITY),
        DbValue::Text(String::new()),
        DbValue::Text("a".into()),
        DbValue::Text("a\0".into()),
        DbValue::Text("a\0a".into()),
        DbValue::Text("ab".into()),
        DbValue::Text("가나다".into()),
        DbValue::Blob(vec![]),
        DbValue::Blob(vec![0x00]),
        DbValue::Blob(vec![0x00, 0x00]),
        DbValue::Blob(vec![0x00, 0x01]),
        DbValue::Blob(vec![0x01]),
    ];
    let mut prev_asc: Option<Vec<u8>> = None;
    for v in &asc_values {
        let mut buf = Vec::new();
        encode_db_value_key(v, false, &mut buf).unwrap();
        if let Some(prev) = &prev_asc {
            assert!(prev < &buf, "ASC order failed near {v:?}");
        }
        prev_asc = Some(buf);
    }

    let mut prev_desc: Option<Vec<u8>> = None;
    for v in asc_values.iter().rev() {
        let mut buf = Vec::new();
        encode_db_value_key(v, true, &mut buf).unwrap();
        if let Some(prev) = &prev_desc {
            assert!(prev < &buf, "DESC order failed near {v:?}");
        }
        prev_desc = Some(buf);
    }

    let mut neg_zero = Vec::new();
    let mut pos_zero = Vec::new();
    encode_db_value_key(&DbValue::Float64(-0.0), false, &mut neg_zero).unwrap();
    encode_db_value_key(&DbValue::Float64(0.0), false, &mut pos_zero).unwrap();
    assert_eq!(neg_zero, pos_zero);

    let u1 = parse_uuid_bytes("00000000-0000-4000-8000-000000000001").unwrap();
    let u2 = parse_uuid_bytes("550e8400-e29b-41d4-a716-446655440000").unwrap();
    let u3 = parse_uuid_bytes("ffffffff-ffff-4fff-bfff-ffffffffffff").unwrap();
    let (mut k1, mut k2, mut k3) = (Vec::new(), Vec::new(), Vec::new());
    encode_uuid_key(&u1, false, &mut k1);
    encode_uuid_key(&u2, false, &mut k2);
    encode_uuid_key(&u3, false, &mut k3);
    assert!(k1 < k2 && k2 < k3);
    assert_eq!(decode_uuid_key(&k2, false), Some(u2));

    let mut kd1 = Vec::new();
    let mut kd3 = Vec::new();
    encode_uuid_key(&u1, true, &mut kd1);
    encode_uuid_key(&u3, true, &mut kd3);
    assert!(kd3 < kd1);
    assert_eq!(decode_uuid_key(&kd3, true), Some(u3));

    // 복합 키 (col1 DESC, col2 ASC) 및 prefix_upper_bound 검증
    let p_a_1 = encode_index_prefix(
        &[DbValue::Text("b".into()), DbValue::Int64(1)],
        &[true, false],
    )
    .unwrap();
    let p_a_2 = encode_index_prefix(
        &[DbValue::Text("b".into()), DbValue::Int64(2)],
        &[true, false],
    )
    .unwrap();
    let p_low = encode_index_prefix(
        &[DbValue::Text("a".into()), DbValue::Int64(9)],
        &[true, false],
    )
    .unwrap();
    assert!(p_a_1 < p_a_2 && p_a_2 < p_low);
    let prefix_b = encode_index_prefix(&[DbValue::Text("b".into())], &[true]).unwrap();
    let upper_b = prefix_upper_bound(&prefix_b).unwrap();
    assert!(p_a_1 >= prefix_b && p_a_2 < upper_b && upper_b <= p_low);
}

#[test]
fn txn_clock_pins_now_per_txn_and_stays_monotonic_across_wal_restart() {
    let mut clock = TxnClock::new(100);
    clock.set_override_wall_ms(Some(50));
    assert_eq!(clock.next_begin_ts_ms(), 101);
    assert_eq!(clock.next_begin_ts_ms(), 102);

    let db_path = temp_db_path("clock_wal");
    let cfg = ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    };

    let t1_iso: String;
    {
        let mut db = ToonDb::open_with_config(&db_path, cfg).unwrap();
        db.storage_mut()
            .set_clock_override_ms(Some(2_000_000_000_000));
        db.execute(
            "CREATE TABLE events (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (now()), checked_at TEXT);",
            &[],
        )
        .unwrap();

        let tx = db.begin().unwrap();
        let n1 = db.execute_in_txn(tx, "SELECT now()", &[]).unwrap();
        db.execute_in_txn(
            tx,
            "INSERT INTO events (id, checked_at) VALUES (1, now()), (2, CURRENT_TIMESTAMP)",
            &[],
        )
        .unwrap();
        let n2 = db
            .execute_in_txn(tx, "SELECT strftime('%Y-%m-%d', now())", &[])
            .unwrap();
        db.commit(tx).unwrap();

        t1_iso = n1.rows[0][0].as_str().unwrap().to_string();
        assert_eq!(n2.rows[0][0].as_str().unwrap(), &t1_iso[..10]);

        let rows = db
            .execute(
                "SELECT id, created_at, checked_at FROM events ORDER BY id ASC",
                &[],
            )
            .unwrap();
        assert_eq!(rows.rows[0][1].as_str().unwrap(), t1_iso);
        assert_eq!(rows.rows[0][2].as_str().unwrap(), t1_iso);
        assert_eq!(rows.rows[1][1].as_str().unwrap(), t1_iso);
        assert_eq!(rows.rows[1][2].as_str().unwrap(), t1_iso);
        // 체크포인트 없이 드롭하여 WAL 크래시 복구 시나리오 시뮬레이션
    }

    {
        let mut reopened = ToonDb::open_with_config(&db_path, cfg).unwrap();
        // OS 시계가 5억 초 과거로 역행해도 WAL에 기록된 last_clock_ms + 1 이상 보장
        reopened
            .storage_mut()
            .set_clock_override_ms(Some(1_500_000_000_000));
        reopened
            .execute("INSERT INTO events (id) VALUES (3)", &[])
            .unwrap();
        let rows = reopened
            .execute("SELECT created_at FROM events WHERE id = 3", &[])
            .unwrap();
        let t2_iso = rows.rows[0][0].as_str().unwrap().to_string();
        let ms1 = parse_utc_iso8601_ms(&t1_iso).unwrap();
        let ms2 = parse_utc_iso8601_ms(&t2_iso).unwrap();
        assert!(ms2 > ms1, "expected {t2_iso} > {t1_iso}");
        assert_eq!(format_utc_iso8601_ms(ms2), t2_iso);
    }

    let _ = fs::remove_dir_all(db_path.parent().unwrap());
}

#[test]
fn secondary_index_unique_nulls_dml_mvcc_and_rollback_work_end_to_end() {
    let mut db = no_bootstrap_mem();
    db.execute_batch(
        "CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, tag TEXT);
         INSERT INTO users VALUES (1, 'a@toon.kr', 'v1'), (2, NULL, 'v2'), (3, NULL, 'v3');
         CREATE UNIQUE INDEX idx_users_email ON users (email);",
    )
    .unwrap();

    // 기존 데이터 중복 시 CREATE UNIQUE INDEX 실패 검증
    let dup_idx = db.execute("CREATE UNIQUE INDEX idx_dup ON users (email)", &[]);
    assert!(dup_idx.is_ok()); // email은 NULL만 중복이므로 허용
    db.execute(
        "INSERT INTO users VALUES (4, 'dup@toon.kr', 'same'), (5, 'other@toon.kr', 'same')",
        &[],
    )
    .unwrap();
    let fail_backfill = db.execute("CREATE UNIQUE INDEX idx_tag_uniq ON users (tag)", &[]);
    assert!(matches!(
        fail_backfill,
        Err(ToonDbError::ConstraintViolation(_))
    ));

    // UNIQUE 위반 INSERT / UPDATE 차단
    let dup_ins = db.execute("INSERT INTO users VALUES (6, 'a@toon.kr', 'x')", &[]);
    assert!(matches!(dup_ins, Err(ToonDbError::ConstraintViolation(_))));
    let dup_upd = db.execute("UPDATE users SET email = 'dup@toon.kr' WHERE id = 1", &[]);
    assert!(matches!(dup_upd, Err(ToonDbError::ConstraintViolation(_))));

    // 복수 NULL 허용 및 UPDATE 후 기존 키 재사용
    db.execute("INSERT INTO users VALUES (7, NULL, 'null-ok')", &[])
        .unwrap();
    db.execute("UPDATE users SET email = 'a2@toon.kr' WHERE id = 1", &[])
        .unwrap();
    assert_eq!(
        db.execute("SELECT id FROM users WHERE email = 'a@toon.kr'", &[])
            .unwrap()
            .rows
            .len(),
        0
    );
    db.execute("INSERT INTO users VALUES (8, 'a@toon.kr', 'reused')", &[])
        .unwrap();

    // 트랜잭션 내 값 교환(swap) 및 ROLLBACK 격리
    let tx_swap = db.begin().unwrap();
    db.execute_in_txn(
        tx_swap,
        "UPDATE users SET email = 'temp@toon.kr' WHERE id = 1",
        &[],
    )
    .unwrap();
    db.execute_in_txn(
        tx_swap,
        "UPDATE users SET email = 'a2@toon.kr' WHERE id = 8",
        &[],
    )
    .unwrap();
    db.execute_in_txn(
        tx_swap,
        "UPDATE users SET email = 'a@toon.kr' WHERE id = 1",
        &[],
    )
    .unwrap();
    db.commit(tx_swap).unwrap();
    assert_eq!(
        db.execute("SELECT id FROM users WHERE email = 'a@toon.kr'", &[])
            .unwrap()
            .rows[0][0],
        DbValue::Int64(1)
    );

    // MVCC 스냅샷 격리: tx_reader는 tx_writer 커밋 전 값 유지
    let tx_reader = db.begin().unwrap();
    let tx_writer = db.begin().unwrap();
    db.execute_in_txn(
        tx_writer,
        "UPDATE users SET email = 'moved@toon.kr' WHERE id = 1",
        &[],
    )
    .unwrap();
    // tx_writer 내부에서는 uncommitted 변경이 인덱스로 즉시 조회됨
    let writer_view = db
        .execute_in_txn(
            tx_writer,
            "SELECT id FROM users WHERE email = 'moved@toon.kr'",
            &[],
        )
        .unwrap();
    assert_eq!(writer_view.rows, vec![vec![DbValue::Int64(1)]]);
    db.commit(tx_writer).unwrap();

    // tx_reader는 여전히 이전 값으로 조회 가능해야 함
    let reader_old = db
        .execute_in_txn(
            tx_reader,
            "SELECT id FROM users WHERE email = 'a@toon.kr'",
            &[],
        )
        .unwrap();
    assert_eq!(reader_old.rows, vec![vec![DbValue::Int64(1)]]);
    let reader_new = db
        .execute_in_txn(
            tx_reader,
            "SELECT id FROM users WHERE email = 'moved@toon.kr'",
            &[],
        )
        .unwrap();
    assert!(reader_new.rows.is_empty());
    db.commit(tx_reader).unwrap();

    // 동시 트랜잭션 간 UNIQUE 충돌 (PK는 다르지만 같은 email 커밋)
    let tx_c1 = db.begin().unwrap();
    let tx_c2 = db.begin().unwrap();
    db.execute_in_txn(
        tx_c1,
        "INSERT INTO users VALUES (20, 'race@toon.kr', 'c1')",
        &[],
    )
    .unwrap();
    db.execute_in_txn(
        tx_c2,
        "INSERT INTO users VALUES (21, 'race@toon.kr', 'c2')",
        &[],
    )
    .unwrap();
    db.commit(tx_c1).unwrap();
    let c2_err = db.commit(tx_c2);
    assert!(matches!(c2_err, Err(ToonDbError::ConstraintViolation(_))));

    // ROLLBACK 시 보조 인덱스 상태 무변화 검증
    let tx_rb = db.begin().unwrap();
    db.execute_in_txn(
        tx_rb,
        "INSERT INTO users VALUES (30, 'ghost@toon.kr', 'rb')",
        &[],
    )
    .unwrap();
    db.execute_in_txn(tx_rb, "DELETE FROM users WHERE id = 8", &[])
        .unwrap();
    db.rollback(tx_rb).unwrap();
    assert!(db
        .execute("SELECT id FROM users WHERE email = 'ghost@toon.kr'", &[])
        .unwrap()
        .rows
        .is_empty());
    assert_eq!(
        db.execute("SELECT id FROM users WHERE email = 'a2@toon.kr'", &[])
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(8)]]
    );
}

#[test]
fn planner_explain_and_index_scan_match_full_scan_across_mixed_asc_desc() {
    let mut db = no_bootstrap_mem();
    db.execute_batch(
        "CREATE TABLE items_idx (id INTEGER PRIMARY KEY, grp TEXT, score INTEGER, label TEXT);
         CREATE TABLE items_raw (id INTEGER PRIMARY KEY, grp TEXT, score INTEGER, label TEXT);
         CREATE UNIQUE INDEX idx_items_label ON items_idx (label);
         CREATE INDEX idx_items_grp_score ON items_idx (grp ASC, score DESC);",
    )
    .unwrap();

    for i in 0..90i64 {
        let grp = match i % 3 {
            0 => DbValue::Text("alpha".into()),
            1 => DbValue::Text("beta".into()),
            _ => DbValue::Null,
        };
        let score = if i % 7 == 0 {
            DbValue::Null
        } else {
            DbValue::Int64((i * 13) % 70 - 25)
        };
        let label = if i % 5 == 0 {
            DbValue::Null
        } else {
            DbValue::Text(format!("item-{i:03}"))
        };
        let params = [DbValue::Int64(i + 1), grp, score, label];
        db.execute("INSERT INTO items_idx VALUES ($1, $2, $3, $4)", &params)
            .unwrap();
        db.execute("INSERT INTO items_raw VALUES ($1, $2, $3, $4)", &params)
            .unwrap();
    }
    db.execute("UPDATE items_idx SET score = 99 WHERE id = 4", &[])
        .unwrap();
    db.execute("UPDATE items_raw SET score = 99 WHERE id = 4", &[])
        .unwrap();
    db.execute("DELETE FROM items_idx WHERE id = 11", &[])
        .unwrap();
    db.execute("DELETE FROM items_raw WHERE id = 11", &[])
        .unwrap();

    // EXPLAIN 검증
    let exp_uniq = db
        .execute(
            "EXPLAIN SELECT * FROM items_idx WHERE label = 'item-012'",
            &[],
        )
        .unwrap();
    assert!(exp_uniq.rows[0][2]
        .as_str()
        .unwrap()
        .contains("SEARCH TABLE items_idx USING UNIQUE INDEX idx_items_label"));

    let exp_range = db
        .execute(
            "EXPLAIN SELECT * FROM items_idx WHERE grp = 'alpha' AND score >= -10 AND score < 30",
            &[],
        )
        .unwrap();
    assert!(exp_range.rows[0][2]
        .as_str()
        .unwrap()
        .contains("SEARCH TABLE items_idx USING INDEX idx_items_grp_score"));

    let exp_full = db
        .execute(
            "EXPLAIN SELECT * FROM items_idx WHERE grp = 'alpha' OR score = 10",
            &[],
        )
        .unwrap();
    assert_eq!(
        exp_full.rows[0][2].as_str().unwrap(),
        "SCAN TABLE items_idx"
    );

    let queries = [
        "SELECT id, grp, score, label FROM items_{T} WHERE label = 'item-012' ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'alpha' ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'alpha' AND score >= 0 ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'beta' AND score < 10 ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'alpha' AND score BETWEEN -15 AND 25 ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'alpha' AND score > 50 AND score < 10 ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE grp = 'beta' AND label LIKE 'item-%' ORDER BY id",
        "SELECT id, grp, score, label FROM items_{T} WHERE score IS NULL ORDER BY id",
    ];
    for tmpl in queries {
        let idx_res = db.execute(&tmpl.replace("{T}", "idx"), &[]).unwrap();
        let raw_res = db.execute(&tmpl.replace("{T}", "raw"), &[]).unwrap();
        assert_eq!(
            idx_res.rows, raw_res.rows,
            "index_scan != full_scan for query: {tmpl}"
        );
    }
}

#[test]
fn secondary_indexes_survive_wal_crash_recovery_without_checkpoint() {
    let db_path = temp_db_path("sec_idx_wal");
    let cfg = ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    };

    {
        let mut db = ToonDb::open_with_config(&db_path, cfg).unwrap();
        db.execute_batch(
            "CREATE TABLE orders (id INTEGER PRIMARY KEY, code TEXT NOT NULL, priority INTEGER NOT NULL);
             CREATE UNIQUE INDEX idx_orders_code ON orders (code);
             CREATE INDEX idx_orders_priority_desc ON orders (priority DESC);
             INSERT INTO orders VALUES (1, 'ORD-01', 10), (2, 'ORD-02', 50), (3, 'ORD-03', 30);
             UPDATE orders SET priority = 90 WHERE id = 1;
             DELETE FROM orders WHERE id = 3;",
        )
        .unwrap();

        let uncommitted = db.begin().unwrap();
        db.execute_in_txn(
            uncommitted,
            "INSERT INTO orders VALUES (4, 'ORD-GHOST', 99)",
            &[],
        )
        .unwrap();
        // 커밋하지 않고 크래시 시뮬레이션
    }

    {
        let mut reopened = ToonDb::open_with_config(&db_path, cfg).unwrap();
        let exp = reopened
            .execute("EXPLAIN SELECT id FROM orders WHERE code = 'ORD-01'", &[])
            .unwrap();
        assert!(exp.rows[0][2]
            .as_str()
            .unwrap()
            .contains("USING UNIQUE INDEX idx_orders_code"));

        let q1 = reopened
            .execute("SELECT id, priority FROM orders WHERE code = 'ORD-01'", &[])
            .unwrap();
        assert_eq!(q1.rows, vec![vec![DbValue::Int64(1), DbValue::Int64(90)]]);

        let q_range = reopened
            .execute(
                "SELECT id FROM orders WHERE priority >= 40 ORDER BY id ASC",
                &[],
            )
            .unwrap();
        assert_eq!(
            q_range.rows,
            vec![vec![DbValue::Int64(1)], vec![DbValue::Int64(2)]]
        );

        let ghost = reopened
            .execute("SELECT id FROM orders WHERE code = 'ORD-GHOST'", &[])
            .unwrap();
        assert!(ghost.rows.is_empty());

        let dup = reopened.execute("INSERT INTO orders VALUES (5, 'ORD-02', 1)", &[]);
        assert!(matches!(dup, Err(ToonDbError::ConstraintViolation(_))));
    }

    let _ = fs::remove_dir_all(db_path.parent().unwrap());
}

#[test]
fn concurrent_pre_index_snapshot_sees_pre_update_rows_while_newer_txns_use_index() {
    let mut db = no_bootstrap_mem();
    db.execute_batch(
        "CREATE TABLE docs (id INTEGER PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL);
         INSERT INTO docs VALUES (1, 'sketch', 'first'), (2, 'color', 'second');",
    )
    .unwrap();

    // 스냅샷 1: UPDATE 및 CREATE INDEX 커밋 이전에 시작된 동시 읽기 트랜잭션
    let tx_before = db.begin().unwrap();

    // 기존 행을 수정·삽입 후 커밋한 뒤 보조 인덱스를 생성
    let tx_writer = db.begin().unwrap();
    db.execute_in_txn(
        tx_writer,
        "UPDATE docs SET category = 'ink' WHERE id = 1",
        &[],
    )
    .unwrap();
    db.execute_in_txn(
        tx_writer,
        "INSERT INTO docs VALUES (3, 'sketch', 'third')",
        &[],
    )
    .unwrap();
    db.commit(tx_writer).unwrap();

    db.execute("CREATE INDEX idx_docs_cat ON docs (category)", &[])
        .unwrap();

    // 스냅샷 2: CREATE INDEX 트랜잭션(tx_ddl2)이 아직 미커밋 상태일 때 시작된 트랜잭션
    let tx_ddl2 = db.begin().unwrap();
    let tx_mid = db.begin().unwrap();
    db.execute_in_txn(
        tx_ddl2,
        "UPDATE docs SET title = 'second-v2' WHERE id = 2",
        &[],
    )
    .unwrap();
    db.execute_in_txn(tx_ddl2, "CREATE INDEX idx_docs_title ON docs (title)", &[])
        .unwrap();
    db.commit(tx_ddl2).unwrap();

    // tx_before는 idx_docs_cat 생성 이전 스냅샷이므로 순차 스캔으로 폴백해 수정 전 행(id=1)을 온전히 봐야 한다.
    let exp_before = db
        .execute_in_txn(
            tx_before,
            "EXPLAIN SELECT id FROM docs WHERE category = 'sketch'",
            &[],
        )
        .unwrap();
    assert_eq!(exp_before.rows[0][2].as_str().unwrap(), "SCAN TABLE docs");

    let rows_before = db
        .execute_in_txn(
            tx_before,
            "SELECT id, title FROM docs WHERE category = 'sketch' ORDER BY id",
            &[],
        )
        .unwrap();
    assert_eq!(
        rows_before.rows,
        vec![vec![DbValue::Int64(1), DbValue::Text("first".into())]]
    );
    let ink_before = db
        .execute_in_txn(tx_before, "SELECT id FROM docs WHERE category = 'ink'", &[])
        .unwrap();
    assert!(ink_before.rows.is_empty());
    db.commit(tx_before).unwrap();

    // tx_mid 역시 tx_ddl2 커밋 전에 시작했으므로 idx_docs_title을 타지 않고 'second' 행을 그대로 조회해야 한다.
    let exp_mid = db
        .execute_in_txn(
            tx_mid,
            "EXPLAIN SELECT id FROM docs WHERE title = 'second'",
            &[],
        )
        .unwrap();
    assert_eq!(exp_mid.rows[0][2].as_str().unwrap(), "SCAN TABLE docs");
    let rows_mid = db
        .execute_in_txn(
            tx_mid,
            "SELECT id, category FROM docs WHERE title = 'second'",
            &[],
        )
        .unwrap();
    assert_eq!(
        rows_mid.rows,
        vec![vec![DbValue::Int64(2), DbValue::Text("color".into())]]
    );
    let new_title_mid = db
        .execute_in_txn(tx_mid, "SELECT id FROM docs WHERE title = 'second-v2'", &[])
        .unwrap();
    assert!(new_title_mid.rows.is_empty());
    db.commit(tx_mid).unwrap();

    // 신규 트랜잭션은 커밋 완료된 두 인덱스를 정상 사용해 최신 행을 조회한다.
    let exp_new_cat = db
        .execute("EXPLAIN SELECT id FROM docs WHERE category = 'ink'", &[])
        .unwrap();
    assert!(exp_new_cat.rows[0][2]
        .as_str()
        .unwrap()
        .contains("SEARCH TABLE docs USING INDEX idx_docs_cat"));
    assert_eq!(
        db.execute("SELECT id, title FROM docs WHERE category = 'ink'", &[],)
            .unwrap()
            .rows,
        vec![vec![DbValue::Int64(1), DbValue::Text("first".into())]]
    );
    assert_eq!(
        db.execute(
            "SELECT id FROM docs WHERE category = 'sketch' ORDER BY id",
            &[],
        )
        .unwrap()
        .rows,
        vec![vec![DbValue::Int64(3)]]
    );

    let exp_new_title = db
        .execute("EXPLAIN SELECT id FROM docs WHERE title = 'second-v2'", &[])
        .unwrap();
    assert!(exp_new_title.rows[0][2]
        .as_str()
        .unwrap()
        .contains("SEARCH TABLE docs USING INDEX idx_docs_title"));
    assert_eq!(
        db.execute(
            "SELECT id, category FROM docs WHERE title = 'second-v2'",
            &[],
        )
        .unwrap()
        .rows,
        vec![vec![DbValue::Int64(2), DbValue::Text("color".into())]]
    );
}
