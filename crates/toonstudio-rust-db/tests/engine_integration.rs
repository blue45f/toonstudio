#![forbid(unsafe_code)]

use std::collections::hash_map::RandomState;
use std::fs::{self, OpenOptions};
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_rust_db::checksum_crypto::{bytes_to_hex, crc32_update};
use toonstudio_rust_db::wal_journal::{WAL_FRAME_HEADER_SIZE, WAL_FRAME_MAGIC, WAL_HEADER_SIZE};
use toonstudio_rust_db::{
    hash_password_pbkdf2, verify_password_pbkdf2, DbValue, HybridRagQuery,
    InMemorySnapshotTransport, ToonDb, ToonDbConfig, ToonDbError, CORE_SCHEMA_SQL,
    CORE_TABLE_NAMES, PAGE_SIZE,
};

fn random_test_bytes(len: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(len);
    let state = RandomState::new();
    while out.len() < len {
        let mut hasher = state.build_hasher();
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        hasher.write_u128(nanos);
        hasher.write_usize(out.len());
        out.extend_from_slice(&hasher.finish().to_le_bytes());
    }
    out.truncate(len);
    out
}

fn make_temp_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let dir = std::env::temp_dir().join(format!("toonstudio_rust_db_{tag}_{pid}_{nanos}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("임시 테스트 디렉터리 생성 실패");
    dir
}

fn make_vec_1024(head: [f32; 4]) -> Vec<f32> {
    let mut out = vec![0.0_f32; 1024];
    out[..4].copy_from_slice(&head);
    out
}
fn append_uncommitted_and_torn_wal(wal_path: &Path) {
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(wal_path)
        .expect("WAL 파일 열기 실패");
    let mut hdr = [0u8; WAL_HEADER_SIZE];
    file.read_exact(&mut hdr).expect("WAL 헤더 읽기 실패");
    let salt = u64::from_le_bytes(hdr[20..28].try_into().expect("8바이트 슬라이스"));
    let payload = vec![0xABu8; PAGE_SIZE];
    let mut fhdr = [0u8; WAL_FRAME_HEADER_SIZE];
    fhdr[0..4].copy_from_slice(&WAL_FRAME_MAGIC.to_le_bytes());
    fhdr[4] = 1;
    fhdr[8..16].copy_from_slice(&9_999u64.to_le_bytes());
    fhdr[16..24].copy_from_slice(&99_999u64.to_le_bytes());
    fhdr[24..28].copy_from_slice(&1u32.to_le_bytes());
    fhdr[28..32].copy_from_slice(&(PAGE_SIZE as u32).to_le_bytes());
    let mut state = crc32_update(0xFFFF_FFFF, &salt.to_le_bytes());
    state = crc32_update(state, &fhdr);
    state = crc32_update(state, &payload);
    let crc = !state;
    file.seek(SeekFrom::End(0)).expect("WAL 끝 탐색 실패");
    file.write_all(&fhdr).expect("프레임 헤더 쓰기 실패");
    file.write_all(&payload).expect("프레임 페이로드 쓰기 실패");
    file.write_all(&crc.to_le_bytes())
        .expect("프레임 CRC 쓰기 실패");
    file.write_all(&[0x55u8; 19])
        .expect("부분 손상 바이트 쓰기 실패");
    file.sync_data().expect("WAL 동기화 실패");
}
#[test]
fn core_schema_bootstraps_all_13_tables_idempotently() {
    let mut db = ToonDb::open_in_memory().expect("인메모리 DB 열기 실패");
    let tables = db.table_names();
    for required in CORE_TABLE_NAMES {
        assert!(
            tables.iter().any(|t| t.eq_ignore_ascii_case(required)),
            "핵심 테이블 '{required}' 누락"
        );
    }
    assert_eq!(CORE_TABLE_NAMES.len(), 13);

    db.execute_batch(CORE_SCHEMA_SQL)
        .expect("Core 스키마 재실행 멱등성 실패");
    let out = db
        .execute(
            "SELECT branch_name FROM agent_memory_branches WHERE branch_name = 'main'",
            &[],
        )
        .expect("기본 브랜치 조회 실패");
    assert_eq!(out.rows.len(), 1);
    assert_eq!(out.rows[0][0], DbValue::Text("main".into()));
}
#[test]
fn acid_sql_and_api_rollback_discard_all_staged_changes() {
    let mut db = ToonDb::open_in_memory().expect("DB 초기화 실패");
    db.execute(
        "INSERT INTO user (id, email, name, role) VALUES ($1, $2, $3, 'USER')",
        &[
            DbValue::Text("u-base".into()),
            DbValue::Text("base@toonstudio.cloud".into()),
            DbValue::Text("기준작가".into()),
        ],
    )
    .expect("기준 사용자 삽입 실패");

    db.execute("BEGIN", &[]).expect("SQL BEGIN 실패");
    db.execute(
        "INSERT INTO user (id, email, name, role) VALUES ('u-ghost', 'ghost@t.io', '유령', 'ADMIN')",
        &[],
    )
    .expect("트랜잭션 내 삽입 실패");
    db.execute("UPDATE user SET name = '수정됨' WHERE id = 'u-base'", &[])
        .expect("트랜잭션 내 수정 실패");
    db.execute("ROLLBACK", &[]).expect("SQL ROLLBACK 실패");

    let txn = db.begin().expect("API begin 실패");
    db.execute_in_txn(txn, "DELETE FROM user WHERE id = 'u-base'", &[])
        .expect("API 트랜잭션 삭제 실패");
    db.rollback(txn).expect("API rollback 실패");
    let res = db
        .execute("SELECT id, name FROM user ORDER BY id ASC", &[])
        .expect("사용자 조회 실패");
    assert_eq!(res.rows.len(), 1);
    assert_eq!(res.rows[0][0], DbValue::Text("u-base".into()));
    assert_eq!(res.rows[0][1], DbValue::Text("기준작가".into()));
}
#[test]
fn mvcc_snapshot_isolation_and_write_write_conflict_detection() {
    let mut db = ToonDb::open_in_memory().expect("DB 초기화 실패");
    db.execute(
        "CREATE TABLE accounts (id TEXT PRIMARY KEY, balance INTEGER NOT NULL)",
        &[],
    )
    .expect("accounts 테이블 생성 실패");
    db.execute("INSERT INTO accounts (id, balance) VALUES ('a1', 100)", &[])
        .expect("초기 잔액 삽입 실패");

    let t1 = db.begin().expect("t1 시작 실패");
    let t2 = db.begin().expect("t2 시작 실패");
    db.execute_in_txn(t1, "UPDATE accounts SET balance = 500 WHERE id = 'a1'", &[])
        .expect("t1 업데이트 실패");
    db.commit(t1).expect("t1 커밋 실패");

    let t2_read = db
        .execute_in_txn(t2, "SELECT balance FROM accounts WHERE id = 'a1'", &[])
        .expect("t2 스냅샷 읽기 실패");
    assert_eq!(t2_read.rows[0][0], DbValue::Int64(100));

    db.execute_in_txn(t2, "UPDATE accounts SET balance = 999 WHERE id = 'a1'", &[])
        .expect("t2 업데이트 스테이징 실패");
    let conflict = db.commit(t2);
    assert!(matches!(conflict, Err(ToonDbError::TransactionConflict(_))));

    let final_read = db
        .execute("SELECT balance FROM accounts WHERE id = 'a1'", &[])
        .expect("최종 잔액 조회 실패");
    assert_eq!(final_read.rows[0][0], DbValue::Int64(500));
}
#[test]
fn file_backed_wal_recovers_committed_and_discards_uncommitted_and_torn_tail() {
    let dir = make_temp_dir("wal_crash");
    let db_path = dir.join("studio.db");
    let wal_path = dir.join("studio.db-wal");
    {
        let mut db = ToonDb::open(&db_path).expect("파일 DB 열기 실패");
        db.execute(
            "CREATE TABLE IF NOT EXISTS crash_items (id TEXT PRIMARY KEY, qty INTEGER NOT NULL)",
            &[],
        )
        .expect("crash_items 생성 실패");
        db.execute("INSERT INTO crash_items VALUES ('c1', 10), ('c2', 20)", &[])
            .expect("체크포인트 전 데이터 삽입 실패");
        db.checkpoint().expect("체크포인트 실패");
        db.execute("INSERT INTO crash_items VALUES ('c3', 30)", &[])
            .expect("WAL 전용 커밋 삽입 실패");
    }
    append_uncommitted_and_torn_wal(&wal_path);
    let mut reopened = ToonDb::open(&db_path).expect("크래시 복구 재오픈 실패");
    let stats = reopened.recovery_stats();
    assert!(stats.replayed_txns >= 1);
    assert_eq!(stats.discarded_uncommitted_txns, 1);
    assert_eq!(stats.truncated_tail_bytes, 19);

    let rows = reopened
        .execute("SELECT id, qty FROM crash_items ORDER BY id ASC", &[])
        .expect("복구 행 조회 실패");
    assert_eq!(
        rows.rows,
        vec![
            vec![DbValue::Text("c1".into()), DbValue::Int64(10)],
            vec![DbValue::Text("c2".into()), DbValue::Int64(20)],
            vec![DbValue::Text("c3".into()), DbValue::Int64(30)],
        ]
    );
    let _ = fs::remove_dir_all(&dir);
}
#[test]
fn sql_dialect_crud_on_conflict_joins_json_and_vector_distance() {
    let mut db = ToonDb::open_in_memory().expect("DB 초기화 실패");
    db.execute(
        "INSERT INTO catalog_title (id, slug, title, author, genre, status, ratingAvg, metadataJson)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        &[
            DbValue::Text("t1".into()),
            DbValue::Text("midnight-sketch".into()),
            DbValue::Text("자정의 스케치".into()),
            DbValue::Text("작가A".into()),
            DbValue::Text("mystery".into()),
            DbValue::Text("ongoing".into()),
            DbValue::Float64(9.5),
            DbValue::Text(r#"{"chapters":12,"tags":["noir"]}"#.into()),
        ],
    )
    .expect("파라미터 바인딩 ? 삽입 실패");

    let check_err = db.execute(
        "INSERT INTO catalog_title (id, title, status) VALUES ('bad', '잘못된상태', 'broken')",
        &[],
    );
    assert!(matches!(
        check_err,
        Err(ToonDbError::ConstraintViolation(_))
    ));

    db.execute(
        "INSERT OR IGNORE INTO catalog_title (id, title) VALUES ('t1', '무시될제목')",
        &[],
    )
    .expect("INSERT OR IGNORE 실패");
    db.execute(
        "INSERT INTO catalog_title (id, slug, title, ratingAvg) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, ratingAvg = excluded.ratingAvg",
        &[
            DbValue::Text("t1".into()),
            DbValue::Text("midnight-sketch".into()),
            DbValue::Text("자정의 스케치 개정판".into()),
            DbValue::Float64(9.9),
        ],
    )
    .expect("ON CONFLICT DO UPDATE 실패");

    db.execute(
        "CREATE TABLE scene_vectors (id TEXT PRIMARY KEY, title_id TEXT NOT NULL, meta TEXT NOT NULL, emb F32_BLOB(4) NOT NULL)",
        &[],
    )
    .expect("scene_vectors 생성 실패");
    db.execute(
        "INSERT INTO scene_vectors (id, title_id, meta, emb) VALUES
         ('s1', 't1', '{\"ep\":1}', '[1.0, 0.0, 0.0, 0.0]'),
         ('s2', 't1', '{\"ep\":2}', '[0.0, 1.0, 0.0, 0.0]')",
        &[],
    )
    .expect("scene_vectors 삽입 실패");

    let joined = db
        .execute(
            "SELECT c.title, s.id, json_extract(c.metadataJson, '$.chapters'), vector_distance_cos(s.emb, $1) AS dist
             FROM catalog_title c
             INNER JOIN scene_vectors s ON c.id = s.title_id
             ORDER BY dist ASC LIMIT 1",
            &[DbValue::F32Vec(vec![0.95, 0.05, 0.0, 0.0])],
        )
        .expect("JOIN + json_extract + vector_distance_cos 실패");
    assert_eq!(joined.rows.len(), 1);
    assert_eq!(
        joined.rows[0][0],
        DbValue::Text("자정의 스케치 개정판".into())
    );
    assert_eq!(joined.rows[0][1], DbValue::Text("s1".into()));
    assert_eq!(joined.rows[0][2], DbValue::Int64(12));

    let cnt = db
        .execute(
            "SELECT COUNT(*) FROM scene_vectors WHERE title_id = 't1'",
            &[],
        )
        .expect("COUNT(*) 실패");
    assert_eq!(cnt.rows[0][0], DbValue::Int64(2));
}
#[test]
fn r2_snapshot_export_restore_sigv4_and_tamper_rejection() {
    let mut src = ToonDb::open_in_memory().expect("원본 DB 초기화 실패");
    let creator_pw = bytes_to_hex(&random_test_bytes(16));
    let mut wrong_bytes = random_test_bytes(16);
    let mut wrong_pw = bytes_to_hex(&wrong_bytes);
    if wrong_pw == creator_pw {
        wrong_bytes[0] ^= 0xff;
        wrong_pw = bytes_to_hex(&wrong_bytes);
    }
    let user_salt = random_test_bytes(12);
    let pw_hash = hash_password_pbkdf2(&creator_pw, &user_salt, 64).expect("해시 실패");
    src.execute(
        "INSERT INTO user (id, email, name, passwordHash, status) VALUES (?, ?, ?, ?, 'active')",
        &[
            DbValue::Text("u1".into()),
            DbValue::Text("creator@toonstudio.cloud".into()),
            DbValue::Text("김작가".into()),
            DbValue::Text(pw_hash),
        ],
    )
    .expect("사용자 삽입 실패");

    let mut transport = InMemorySnapshotTransport::new();
    transport.set_fail_next_put(true);
    let err = src.export_r2_snapshot(&mut transport, "tenants/t1/db", 1_760_000_000_000);
    assert!(matches!(err, Err(ToonDbError::Io(_))));

    let manifest = src
        .export_r2_snapshot(&mut transport, "tenants/t1/db", 1_760_000_000_000)
        .expect("R2 스냅샷 내보내기 실패");
    let sig = InMemorySnapshotTransport::build_r2_sigv4_put_headers(
        "r2.toonstudio.internal",
        "toonstudio-snapshots",
        &manifest.key,
        "20261215T080000Z",
        &manifest.sha256_hex,
        "test-access-key",
        "test-secret-key",
    )
    .expect("SigV4 서명 실패");
    assert!(sig.authorization.starts_with("AWS4-HMAC-SHA256 "));
    assert_eq!(sig.x_amz_content_sha256, manifest.sha256_hex);
    let mut dst = ToonDb::open_in_memory_with_config(ToonDbConfig {
        bootstrap_core_schema: false,
        ..ToonDbConfig::default()
    })
    .expect("복구 대상 DB 생성 실패");
    let stats = dst
        .restore_r2_snapshot(&transport, &manifest.key)
        .expect("R2 스냅샷 복원 실패");
    assert_eq!(stats.page_count, manifest.page_count);

    let out = dst
        .execute("SELECT name, passwordHash FROM user WHERE id = 'u1'", &[])
        .expect("복원 사용자 조회 실패");
    assert_eq!(out.rows[0][0], DbValue::Text("김작가".into()));
    let stored_hash = out.rows[0][1].as_str().expect("해시 문자열 누락");
    assert!(verify_password_pbkdf2(&creator_pw, stored_hash).expect("검증 오류"));
    assert!(!verify_password_pbkdf2(&wrong_pw, stored_hash).expect("검증 오류"));

    assert!(transport.tamper_stored_byte(&manifest.key, 80));
    let tampered = dst.restore_r2_snapshot(&transport, &manifest.key);
    assert!(tampered.is_err());
}
#[test]
fn hybrid_rag_bridge_isolates_rollback_and_indexes_committed_chunks_and_memory() {
    let mut db = ToonDb::open_in_memory().expect("DB 초기화 실패");
    let baseline_pending = db.hybrid_bridge().outbox_telemetry().pending_queue_len;
    let rb_txn = db.begin().expect("트랜잭션 시작 실패");
    db.execute_in_txn(
        rb_txn,
        "INSERT INTO studio_llm_knowledge_chunks
         (chunk_id, tenant_id, project_id, entity_kind, title, content_text, estimated_tokens, embedding)
         VALUES (1, 'ten-1', 'proj-1', 'character', '롤백 캐릭터', '사라져야 할 텍스트', 12, $1)",
        &[DbValue::F32Vec(make_vec_1024([0.99, 0.01, 0.0, 0.0]))],
    )
    .expect("롤백 청크 스테이징 실패");
    db.rollback(rb_txn).expect("롤백 실패");
    assert_eq!(db.hybrid_bridge().rag().document_count(), 0);
    assert_eq!(
        db.hybrid_bridge().outbox_telemetry().pending_queue_len,
        baseline_pending
    );

    let ok_txn = db.begin().expect("커밋 트랜잭션 시작 실패");
    db.execute_in_txn(
        ok_txn,
        "INSERT INTO studio_llm_knowledge_chunks
         (chunk_id, tenant_id, project_id, entity_kind, title, content_text, estimated_tokens, embedding)
         VALUES (2, 'ten-1', 'proj-1', 'scene_cut', '1화 옥상 추격', '강민우가 빗속 옥상에서 회중시계를 연다', 24, $1)",
        &[DbValue::F32Vec(make_vec_1024([0.92, 0.15, 0.0, 0.0]))],
    )
    .expect("청크 삽입 실패");
    db.execute_in_txn(
        ok_txn,
        "INSERT INTO agent_memory_facts (branch_name, fact_key, tombstone, payload_json, updated_at_ms)
         VALUES ('main', 'palette', 0, '{\"tone\":\"noir\"}', 1000)",
        &[],
    )
    .expect("에이전트 팩트 삽입 실패");
    db.commit(ok_txn).expect("커밋 실패");
    let rag_resp = db
        .query_hybrid_rag(&HybridRagQuery {
            tenant_id: "ten-1".into(),
            project_id: "proj-1".into(),
            query_text: "회중시계 옥상".into(),
            query_embedding: make_vec_1024([0.90, 0.20, 0.0, 0.0]),
            top_k: 5,
            rrf_k: 60.0,
            vector_weight: 0.6,
            bm25_weight: 0.4,
            graph_hops: 1,
            token_budget: 2048,
        })
        .expect("하이브리드 RAG 질의 실패");
    assert_eq!(rag_resp.matched_documents.len(), 1);
    assert_eq!(rag_resp.matched_documents[0].doc_id, 2);

    let fact = db
        .hybrid_bridge()
        .get_branch_fact("main", "palette")
        .expect("브랜치 팩트 조회 실패")
        .expect("커밋된 팩트가 존재해야 합니다");
    assert_eq!(fact.value_json, "{\"tone\":\"noir\"}");

    let batch = db
        .hybrid_bridge_mut()
        .lease_outbox_batch(100)
        .expect("Outbox 리스 실패")
        .expect("Outbox 이벤트가 비어있지 않아야 합니다");
    assert!(batch.events.len() >= 2);
    let _compacted = db
        .hybrid_bridge_mut()
        .ack_outbox_batch(batch.lease_epoch)
        .expect("Outbox ACK 실패");
    let telemetry = db.hybrid_bridge().outbox_telemetry();
    assert_eq!(telemetry.pending_queue_len, 0);
    assert_eq!(telemetry.committed_batches, 1);
}
