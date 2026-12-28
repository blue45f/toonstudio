#![forbid(unsafe_code)]
//! 동일 값의 동시 삭제 복원 ack가 Yjs 충돌 정리(delete set/GC/Deleted)로 수렴할 때의 회귀 테스트.

use crate::pg_rw::studio_live::crdt_store::{
    CrdtHydrationState, CrdtSnapshotRecord, CrdtUpdateRecord,
};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    decode_yjs_v1_strict, validate_deletion_root_state, GuardViolation, STUDIO_DELETION_ACKS_ROOT,
    STUDIO_DELETION_OPS_ROOT,
};
use crate::realtime::sio::pg17_crdt_root_schema::test_builders::valid_stroke_client_block;
use crate::realtime::sio::pg17_crdt_store::{
    validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{
    encode_update, ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, Lib0Any,
    YjsId, YjsItem, YjsStruct, YjsUpdate,
};

const OP_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";
const TARGET: &str = r#"["stroke","s-1"]"#;
const OTHER_TARGET: &str = r#"["stroke","s-2"]"#;

fn root_map_item(
    client: u64,
    clock: u64,
    root: &str,
    key: &str,
    content: ItemContent,
) -> YjsStruct {
    YjsStruct::Item(YjsItem {
        id: YjsId { client, clock },
        origin: None,
        right_origin: None,
        parent: Some(ItemParent::YKey(root.to_owned())),
        parent_sub: Some(key.to_owned()),
        has_parent_sub_bit: true,
        content,
    })
}

fn any_str(s: &str) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::String(s.to_owned())])
}

fn enc(clients: Vec<ClientStructBlock>, ds: Vec<(u64, Vec<DeleteRange>)>) -> Vec<u8> {
    encode_update(&YjsUpdate {
        clients,
        delete_set: DeleteSet { clients: ds },
    })
    .expect("encode update")
}

fn hydration_with_snap(snap: Vec<u8>, updates: Vec<(i64, Vec<u8>)>) -> CrdtHydrationState {
    CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: snap,
            compacted_sequence: 1,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: updates
            .into_iter()
            .map(|(seq, payload)| CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: seq,
                update_id: OP_UUID.into(),
                actor_user_id: Some("u-1".into()),
                payload,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            })
            .collect(),
    }
}

fn op_only_snapshot() -> Vec<u8> {
    enc(
        vec![
            ClientStructBlock {
                client: 1,
                structs: vec![root_map_item(
                    1,
                    0,
                    STUDIO_DELETION_OPS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
            valid_stroke_client_block(2, "s-1"),
        ],
        vec![],
    )
}

#[test]
fn concurrent_same_value_ack_convergence_and_retransmission_succeed() {
    let base_snap = op_only_snapshot();
    let base_hydration = hydration_with_snap(base_snap.clone(), vec![]);

    // 1. 두 편집자(client 10, 20)가 같은 삭제를 동시 복원해 패배 항목 (10, 0)이 delete set으로 정리된 업데이트
    let converged_ack = enc(
        vec![
            ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
            ClientStructBlock {
                client: 20,
                structs: vec![root_map_item(
                    20,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
        ],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    let converged_snapshot = enc(
        vec![
            ClientStructBlock {
                client: 1,
                structs: vec![root_map_item(
                    1,
                    0,
                    STUDIO_DELETION_OPS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
            valid_stroke_client_block(2, "s-1"),
            ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
            ClientStructBlock {
                client: 20,
                structs: vec![root_map_item(
                    20,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
        ],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    let parsed_converged = decode_yjs_v1_strict(&converged_snapshot).expect("decode converged snap");
    assert!(validate_deletion_root_state(&parsed_converged).is_ok());
    assert!(validate_candidate_against_hydration(&base_hydration, &converged_ack, &[], "u-1").is_ok());

    // 2. 순차 도착: (10, 0) 먼저 저장된 뒤, (20, 0) + (10, 0) delete set이 도착하는 경우
    let ack_from_10 = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                any_str(TARGET),
            )],
        }],
        vec![],
    );
    let ack_20_deletes_10 = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                any_str(TARGET),
            )],
        }],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    let after_10 = hydration_with_snap(base_snap.clone(), vec![(2, ack_from_10.clone())]);
    assert!(validate_candidate_against_hydration(&after_10, &ack_20_deletes_10, &[], "u-2").is_ok());

    // 3. 재연결/재전송: 이미 수렴된 상태에서 패배 항목의 delete_set, Gc, Deleted(1) 재수신 허용
    let after_converged = hydration_with_snap(
        base_snap.clone(),
        vec![(2, ack_from_10.clone()), (3, ack_20_deletes_10)],
    );
    assert!(validate_and_merge_hydration(&after_converged).is_ok());

    let loser_delete_only = enc(vec![], vec![(10, vec![DeleteRange { clock: 0, len: 1 }])]);
    assert!(
        validate_candidate_against_hydration(&after_converged, &loser_delete_only, &[], "u-2")
            .is_ok()
    );
    let loser_gc = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![YjsStruct::Gc {
                id: YjsId { client: 10, clock: 0 },
                len: 1,
            }],
        }],
        vec![],
    );
    assert!(validate_candidate_against_hydration(&after_converged, &loser_gc, &[], "u-2").is_ok());

    let loser_deleted_tombstone = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                ItemContent::Deleted(1),
            )],
        }],
        vec![],
    );
    assert!(validate_candidate_against_hydration(
        &after_converged,
        &loser_deleted_tombstone,
        &[],
        "u-1"
    )
    .is_ok());

    // 4. 단독 스냅샷에서 패배 항목이 이미 ItemContent::Deleted(1)로 압축된 경우에도 유효 ack가 살아있으면 허용
    let compacted_converged = enc(
        vec![
            ClientStructBlock {
                client: 1,
                structs: vec![root_map_item(
                    1,
                    0,
                    STUDIO_DELETION_OPS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
            valid_stroke_client_block(2, "s-1"),
            ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    ItemContent::Deleted(1),
                )],
            },
            ClientStructBlock {
                client: 20,
                structs: vec![root_map_item(
                    20,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
        ],
        vec![],
    );
    let compacted_hydration = hydration_with_snap(compacted_converged, vec![]);
    assert!(validate_and_merge_hydration(&compacted_hydration).is_ok());

    // 5. 역방향 재전송: Deleted(1) tombstone 저장 뒤 동일 (client, clock)·값의 원본 ack_from_10 재수신 허용
    assert!(
        validate_candidate_against_hydration(&compacted_hydration, &ack_from_10, &[], "u-1")
            .is_ok()
    );
    // 단, 동일 tombstone 식별자에 다른 target 값을 실어 보내면 계속 거절
    let conflicting_replay_of_tombstone = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                any_str(OTHER_TARGET),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(
            &compacted_hydration,
            &conflicting_replay_of_tombstone,
            &[],
            "u-1"
        ),
        Err(CrdtStoreError::InvalidPayload)
    );
}

#[test]
fn deletion_root_still_rejects_losing_conflict_last_copy_delete_and_origin_overwrite() {
    let base_snap = op_only_snapshot();
    let ack_10 = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                any_str(TARGET),
            )],
        }],
        vec![],
    );
    let ack_20_deletes_10 = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                any_str(TARGET),
            )],
        }],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    let converged = hydration_with_snap(base_snap.clone(), vec![(2, ack_10), (3, ack_20_deletes_10)]);

    // 1. 마지막으로 살아있는 승리 항목 (20, 0)까지 삭제하거나 GC하면 거절
    let delete_winner = enc(vec![], vec![(20, vec![DeleteRange { clock: 0, len: 1 }])]);
    assert_eq!(
        validate_candidate_against_hydration(&converged, &delete_winner, &[], "u-2"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let gc_winner = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![YjsStruct::Gc {
                id: YjsId { client: 20, clock: 0 },
                len: 1,
            }],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&converged, &gc_winner, &[], "u-2"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 2. 살아있는 항목 없이 Deleted 항목만 단독으로 남으면 거절
    let orphan_deleted = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                OP_UUID,
                ItemContent::Deleted(1),
            )],
        }],
        vec![],
    );
    let parsed_orphan = decode_yjs_v1_strict(&orphan_deleted).expect("decode orphan");
    assert_eq!(
        validate_deletion_root_state(&parsed_orphan),
        Err(GuardViolation::DeletionRootMutation)
    );

    // 3. 패배 항목이 서로 다른 target 값을 갖고 있었다면 거절
    let conflicting_deleted_loser = enc(
        vec![
            ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(OTHER_TARGET),
                )],
            },
            ClientStructBlock {
                client: 20,
                structs: vec![root_map_item(
                    20,
                    0,
                    STUDIO_DELETION_ACKS_ROOT,
                    OP_UUID,
                    any_str(TARGET),
                )],
            },
        ],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    let base_hydration = hydration_with_snap(base_snap, vec![]);
    assert_eq!(
        validate_candidate_against_hydration(&base_hydration, &conflicting_deleted_loser, &[], "u-2"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 4. origin이 붙은 명시적 덮어쓰기(같은 값이어도) + 기존 삭제 조합은 계속 거절
    let origin_overwrite = enc(
        vec![ClientStructBlock {
            client: 30,
            structs: vec![YjsStruct::Item(YjsItem {
                id: YjsId { client: 30, clock: 0 },
                origin: Some(YjsId { client: 20, clock: 0 }),
                right_origin: None,
                parent: None,
                parent_sub: None,
                has_parent_sub_bit: true,
                content: any_str(TARGET),
            })],
        }],
        vec![(20, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    assert_eq!(
        validate_candidate_against_hydration(&converged, &origin_overwrite, &[], "u-3"),
        Err(CrdtStoreError::InvalidPayload)
    );
}
