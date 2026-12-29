#![forbid(unsafe_code)]
//! `pg17_crdt_store` 단위 테스트(하이드레이션·컴팩션 임계치·오프라인 fail-closed 검증).

use std::sync::Arc;

use super::*;
use crate::pg_read::PgReadSettings;
use crate::pg_rw::studio_live::crdt_store::{CrdtSnapshotRecord, CrdtUpdateRecord};
use crate::pg_tls::PgConnectionMode;
use crate::realtime::sio::pg17_crdt_root_schema::test_builders::{
    valid_large_stroke_update, valid_page_update,
};

const EMPTY_UPDATE: &[u8] = &[0, 0];
const EMPTY_SV: &[u8] = &[0];
const VALID_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";

fn closed_pool() -> Arc<PgRwPool> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    Arc::new(
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!(
                "{}://app:secretPw@127.0.0.1:{port}/app?sslmode=disable",
                "postgres"
            ),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .expect("pool"),
    )
}

fn mk_upd(seq: i64, payload: Vec<u8>) -> CrdtUpdateRecord {
    CrdtUpdateRecord {
        work_id: "w-1".into(),
        sequence: seq,
        update_id: VALID_UUID.into(),
        actor_user_id: Some("u-1".into()),
        payload,
        created_at: "2026-12-28T00:00:00.000Z".into(),
    }
}

#[test]
fn hydration_sync_candidate_and_compaction_thresholds() {
    let empty = CrdtHydrationState {
        snapshot: None,
        updates: vec![],
    };
    let sync_empty = build_sync_payload(&empty, EMPTY_SV, &[]).expect("empty sync");
    assert_eq!(sync_empty.diff, EMPTY_UPDATE);
    assert_eq!(sync_empty.server_state_vector, EMPTY_SV);
    assert_eq!(sync_empty.server_sequence, 0);

    let ua1 = valid_page_update(10, "p1");
    let ub1 = valid_page_update(20, "p2");
    let sv_a1 = yjs_protocol_v1::encode_state_vector_from_update(&ua1).expect("sv a1");
    let hydrated = CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: ua1.clone(),
            compacted_sequence: 3,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: vec![mk_upd(4, ub1.clone())],
    };
    let sync_from_a1 = build_sync_payload(&hydrated, &sv_a1, &[]).expect("sync from A1");
    assert_eq!(sync_from_a1.server_sequence, 4);
    assert_eq!(
        yjs_protocol_v1::decode_state_vector_strict(&sync_from_a1.server_state_vector).unwrap(),
        [(10, 7), (20, 7)].into_iter().collect()
    );
    let diff_sv = yjs_protocol_v1::decode_update_strict(&sync_from_a1.diff).expect("decode diff");
    assert!(diff_sv.clients.iter().any(|c| c.client == 20));
    assert!(diff_sv.clients.iter().all(|c| c.client != 10));

    // DB 유래 reader capability가 sync payload에 병합 및 강제된다.
    let db_caps = vec!["bg3d-sixpass-bundle.v1".to_owned()];
    assert_eq!(
        build_sync_payload_with_db_readers(&hydrated, &db_caps, &sv_a1, &[]),
        Err(CrdtStoreError::ReaderUpgradeRequired(db_caps.clone()))
    );
    let sync_with_caps =
        build_sync_payload_with_db_readers(&hydrated, &db_caps, &sv_a1, &db_caps)
            .expect("sync with db caps");
    assert_eq!(sync_with_caps.required_reader_capabilities, db_caps);

    // apply 후보 검증에서도 DB 유래 reader capability 전체 집합을 후보 스키마 오류보다 우선 강제한다.
    let multi_db_caps = vec![
        "bg3d-sixpass-bundle.v1".to_owned(),
        "studio-public-draft-projection.v1".to_owned(),
    ];
    assert_eq!(
        validate_candidate_against_hydration_with_db_readers(
            &hydrated,
            &multi_db_caps,
            &ub1,
            &["bg3d-sixpass-bundle.v1".to_owned()],
            "u-1",
        ),
        Err(CrdtStoreError::ReaderUpgradeRequired(multi_db_caps))
    );

    // 63건 -> 64번째 추가 시 컴팩션 임계치 도달
    let many: Vec<CrdtUpdateRecord> = (1..=63)
        .map(|seq| mk_upd(seq, EMPTY_UPDATE.to_vec()))
        .collect();
    let cand = validate_candidate_against_hydration(
        &CrdtHydrationState {
            snapshot: None,
            updates: many,
        },
        &ua1,
        &[],
        "u-1",
    )
    .expect("cand 64");
    assert!(cand.should_compact);

    // 2 MiB 바이트 임계치 검사 (45건 × 46 KiB 이상, 48 KiB 이하 합산)
    let big_payload = valid_large_stroke_update(30, "s-big", 660);
    assert!(big_payload.len() >= 46 * 1024 && big_payload.len() <= STUDIO_CRDT_UPDATE_MAX_BYTES);
    assert!(yjs_protocol_v1::validate_update(&big_payload).is_ok());
    let byte_updates: Vec<CrdtUpdateRecord> = (1..=45)
        .map(|seq| mk_upd(seq, big_payload.clone()))
        .collect();
    let cand_bytes = validate_candidate_against_hydration(
        &CrdtHydrationState {
            snapshot: None,
            updates: byte_updates,
        },
        &big_payload,
        &[],
        "u-1",
    )
    .expect("cand bytes");
    assert!(cand_bytes.should_compact);
}

#[test]
fn fails_closed_on_corruption_write_context_conflict_and_invalid_inputs() {
    let pool = closed_pool();
    let store = Pg17CrdtPersistenceStore::new(Arc::clone(&pool));
    assert!(store.is_durable());
    assert!(store.supports_scoped_write());

    // 잘못된 writeContext는 DB 호출 전에 forbidden으로 fail-closed 거절한다.
    let bad_scoped = CrdtApplyUpdateInput {
        work_id: "w-1".into(),
        update_id: VALID_UUID.into(),
        actor_user_id: "u-1".into(),
        payload: EMPTY_UPDATE.to_vec(),
        reader_capabilities: vec![],
        write_context: Some(serde_json::json!({ "version": 99 })),
        now_ms: 1_760_000_000_000,
    };
    assert_eq!(store.apply_update(&bad_scoped), Err(CrdtStoreError::Forbidden));

    // 유효한 writeContext는 DB 권한/효과 admission 경로로 진입해 비가용 DB에서는 Internal로 fail-closed 거절한다.
    let valid_scoped = CrdtApplyUpdateInput {
        write_context: Some(serde_json::json!({
            "version": 1,
            "policyVersion": 1,
            "grantIds": ["g-1"],
            "creations": [],
            "restorations": [],
        })),
        ..bad_scoped.clone()
    };
    assert_eq!(store.apply_update(&valid_scoped), Err(CrdtStoreError::Internal));

    // 잘못된 UUID / 페이로드 / State Vector / workId는 invalid_payload로 거절한다.
    let mut bad_uuid = bad_scoped.clone();
    bad_uuid.write_context = None;
    bad_uuid.update_id = "not-a-uuid".into();
    assert_eq!(
        store.apply_update(&bad_uuid),
        Err(CrdtStoreError::InvalidPayload)
    );
    let mut bad_payload = bad_scoped.clone();
    bad_payload.write_context = None;
    bad_payload.payload = vec![0x01, 0xff];
    assert_eq!(
        store.apply_update(&bad_payload),
        Err(CrdtStoreError::InvalidPayload)
    );
    assert_eq!(
        store.sync_bytes("w-1", &[0x01, 0x01], &[]),
        Err(CrdtStoreError::InvalidPayload)
    );
    assert_eq!(
        store.sync_bytes(" bad ", EMPTY_SV, &[]),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 손상 스냅샷 / 비단조 시퀀스 / 손상 업데이트는 StorageCorruption으로 거절한다.
    let bad_snap = CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: vec![0, 0, 99],
            compacted_sequence: 1,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: vec![],
    };
    assert_eq!(
        validate_and_merge_hydration(&bad_snap),
        Err(CrdtStoreError::StorageCorruption)
    );
    let non_mono = CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: EMPTY_UPDATE.to_vec(),
            compacted_sequence: 5,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: vec![mk_upd(5, EMPTY_UPDATE.to_vec())],
    };
    assert_eq!(
        validate_and_merge_hydration(&non_mono),
        Err(CrdtStoreError::StorageCorruption)
    );
    assert_eq!(
        map_append_pg_error(PgRwError::Conflict {
            code: Some("crdt_update_id_conflict".into()),
            message: "conflict".into(),
            details: None,
        }),
        CrdtStoreError::UpdateIdConflict
    );
    assert_eq!(
        map_append_pg_error(PgRwError::RateLimited("busy".into())),
        CrdtStoreError::Backpressure
    );
    assert!(!try_compact_best_effort(
        &pool,
        "w-1",
        EMPTY_UPDATE.to_vec(),
        1,
        "2026-12-28T00:00:00.000Z".into()
    ));
}
