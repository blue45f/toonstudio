#![forbid(unsafe_code)]
//! `pg17_crdt_raster_guards` 및 삭제 대상 구문 검증 통합 테스트.

use serde_json::{json, Value};

use crate::pg_rw::studio_live::crdt_store::{
    CrdtHydrationState, CrdtSnapshotRecord, CrdtUpdateRecord,
};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    STUDIO_DELETION_ACKS_ROOT, STUDIO_DELETION_OPS_ROOT,
};
use crate::realtime::sio::pg17_crdt_raster_guards::parse_studio_crdt_deletion_target;
use crate::realtime::sio::pg17_crdt_raster_schema::StudioCrdtDeletionTarget;
use crate::realtime::sio::pg17_crdt_store::{
    validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{
    encode_update, ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, Lib0Any,
    YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};
use crate::routes::studio_raster_asset::crdt_refs::{
    RESERVED_OPERATIONS_ROOT, RESERVED_SURFACES_ROOT, RESERVED_UNDO_ACKS_ROOT,
    RESERVED_UNDO_OPS_ROOT,
};

const OP_ID_1: &str = "11111111-1111-4111-8111-111111111111";
const OP_ID_2: &str = "22222222-2222-4222-8222-222222222222";
const UNDO_ID_1: &str = "33333333-3333-4333-8333-333333333333";
const ACK_ID_1: &str = "44444444-4444-4444-8444-444444444444";
const DEL_ID_1: &str = "550e8400-e29b-41d4-a716-446655440000";
const SHA_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHA_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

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

fn overwrite_item(
    client: u64,
    clock: u64,
    origin: YjsId,
    content: ItemContent,
) -> YjsStruct {
    YjsStruct::Item(YjsItem {
        id: YjsId { client, clock },
        origin: Some(origin),
        right_origin: None,
        parent: None,
        parent_sub: None,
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

fn snap_hydration(snap: Vec<u8>, updates: Vec<(i64, Vec<u8>)>) -> CrdtHydrationState {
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
                update_id: DEL_ID_1.into(),
                actor_user_id: Some("u-1".into()),
                payload,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            })
            .collect(),
    }
}

fn empty_hydration() -> CrdtHydrationState {
    CrdtHydrationState {
        snapshot: None,
        updates: vec![],
    }
}

fn canonical(v: Value) -> String {
    serde_json::to_string(&v).expect("canonical json")
}

fn surface_json(id: &str, width: u64, height: u64, tile_size: u64) -> String {
    canonical(json!({
        "height": height,
        "surfaceId": id,
        "tileSize": tile_size,
        "version": 1,
        "width": width,
    }))
}

fn asset_json(id: &str, sha: &str, bytes: u64, w: u64, h: u64) -> Value {
    json!({
        "assetId": id,
        "byteLength": bytes,
        "height": h,
        "mediaType": "image/png",
        "scope": "work",
        "sha256": sha,
        "width": w,
    })
}

fn op_json(surface_id: &str, op_id: &str, actor: &str, clock: &str, intent: &str) -> String {
    let effect = match intent {
        "erase" | "clear" | "selection-clear" => json!({
            "blendMode": "destination-out",
            "kind": "composite",
            "payload": asset_json("a-1", SHA_A, 128, 64, 64),
        }),
        "filter" | "selection-filter" | "transform" | "merge" | "flatten" => json!({
            "baseTileSha256": SHA_B,
            "kind": "replace",
            "payload": asset_json("a-1", SHA_A, 128, 64, 64),
        }),
        _ => json!({
            "blendMode": "source-over",
            "kind": "composite",
            "payload": asset_json("a-1", SHA_A, 128, 64, 64),
        }),
    };
    let mut patch = json!({
        "effect": effect,
        "region": { "height": 64, "width": 64, "x": 0, "y": 0 },
        "tileX": 0,
        "tileY": 0,
    });
    if intent.starts_with("selection-") {
        patch["selectionMask"] = asset_json("m-1", SHA_B, 64, 64, 64);
    }
    canonical(json!({
        "operation": {
            "intent": intent,
            "kernel": "toonstudio-raster-v1",
            "layerId": "layer-1",
            "operationId": op_id,
            "order": { "actorId": actor, "logicalClock": clock },
            "pageId": "page-1",
            "patches": [patch],
            "semanticParametersSha256": SHA_B,
            "version": 1,
        },
        "surfaceId": surface_id,
    }))
}

fn undo_json(surface_id: &str, undo_id: &str, target_op_id: &str, actor: &str, clock: &str) -> String {
    canonical(json!({
        "surfaceId": surface_id,
        "undoOperation": {
            "order": { "actorId": actor, "logicalClock": clock },
            "targetOperationId": target_op_id,
            "undoOperationId": undo_id,
            "version": 1,
        }
    }))
}

fn ack_json(
    surface_id: &str,
    ack_id: &str,
    undo_id: &str,
    target_op_id: &str,
    actor: &str,
    clock: &str,
) -> String {
    canonical(json!({
        "acknowledgement": {
            "acknowledgementId": ack_id,
            "order": { "actorId": actor, "logicalClock": clock },
            "targetOperationId": target_op_id,
            "undoOperationId": undo_id,
            "version": 1,
        },
        "surfaceId": surface_id,
    }))
}

#[test]
fn raster_roots_enforce_monotonicity_conflict_detection_and_retransmission() {
    let surf = surface_json("surf-1", 512, 512, 256);
    let op = op_json("surf-1", OP_ID_1, "u-1", "1", "paint");
    let undo = undo_json("surf-1", UNDO_ID_1, OP_ID_1, "u-1", "2");
    let ack = ack_json("surf-1", ACK_ID_1, UNDO_ID_1, OP_ID_1, "u-1", "3");
    let base = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![
                root_map_item(20, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(20, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&op)),
                root_map_item(20, 2, RESERVED_UNDO_OPS_ROOT, UNDO_ID_1, any_str(&undo)),
                root_map_item(20, 3, RESERVED_UNDO_ACKS_ROOT, ACK_ID_1, any_str(&ack)),
            ],
        }],
        vec![],
    );
    let hydration = snap_hydration(base.clone(), vec![]);
    assert!(validate_and_merge_hydration(&hydration).is_ok());
    // 동일 (client, clock) 재전송은 타 사용자 명의로도 허용된다.
    assert!(validate_candidate_against_hydration(&hydration, &base, &[], "u-2").is_ok());

    // 4개 루트 각각 delete_set 및 Gc 삭제 차단
    for clock in 0..4u64 {
        let del = enc(vec![], vec![(20, vec![DeleteRange { clock, len: 1 }])]);
        assert_eq!(
            validate_candidate_against_hydration(&hydration, &del, &[], "u-1"),
            Err(CrdtStoreError::InvalidPayload)
        );
        let gc = enc(
            vec![ClientStructBlock {
                client: 20,
                structs: vec![YjsStruct::Gc {
                    id: YjsId { client: 20, clock },
                    len: 1,
                }],
            }],
            vec![],
        );
        assert_eq!(
            validate_candidate_against_hydration(&hydration, &gc, &[], "u-1"),
            Err(CrdtStoreError::InvalidPayload)
        );
        let ow = enc(
            vec![ClientStructBlock {
                client: 30,
                structs: vec![overwrite_item(30, 0, YjsId { client: 20, clock }, any_str(&surf))],
            }],
            vec![],
        );
        assert_eq!(
            validate_candidate_against_hydration(&hydration, &ow, &[], "u-1"),
            Err(CrdtStoreError::InvalidPayload)
        );
    }

    // 동시 충돌: 낮은 client ID(10 < 20)라 LWW에서 패배하더라도 conflictsWithStudioCrdtRasterRootSnapshot이 거부한다.
    let losing_surf = surface_json("surf-1", 1024, 512, 256);
    let losing_conflict = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                RESERVED_SURFACES_ROOT,
                "surf-1",
                any_str(&losing_surf),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &losing_conflict, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 다른 client ID에서 동일 키에 다른 값으로 undo/ack 충돌
    let losing_op = op_json("surf-1", OP_ID_1, "u-1", "1", "erase");
    let op_conflict = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                RESERVED_OPERATIONS_ROOT,
                OP_ID_1,
                any_str(&losing_op),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &op_conflict, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 중첩 Y.Map 변조 및 배열 push 변조 차단
    let nested = enc(
        vec![ClientStructBlock {
            client: 30,
            structs: vec![root_map_item(
                30,
                0,
                RESERVED_OPERATIONS_ROOT,
                OP_ID_2,
                ItemContent::Type(YjsTypeRef::Map),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &nested, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let seq_push = enc(
        vec![ClientStructBlock {
            client: 30,
            structs: vec![YjsStruct::Item(YjsItem {
                id: YjsId { client: 30, clock: 0 },
                origin: None,
                right_origin: None,
                parent: Some(ItemParent::YKey(RESERVED_UNDO_ACKS_ROOT.to_owned())),
                parent_sub: None,
                has_parent_sub_bit: false,
                content: ItemContent::String("bad".into()),
            })],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &seq_push, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 순서가 뒤바뀐 삭제가 하이드레이션에 섞이면 StorageCorruption 반환
    let del_first = enc(vec![], vec![(20, vec![DeleteRange { clock: 1, len: 1 }])]);
    let bad_hydration = CrdtHydrationState {
        snapshot: None,
        updates: vec![
            CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: 1,
                update_id: DEL_ID_1.into(),
                actor_user_id: Some("u-1".into()),
                payload: del_first,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            },
            CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: 2,
                update_id: DEL_ID_1.into(),
                actor_user_id: Some("u-1".into()),
                payload: base,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            },
        ],
    };
    assert_eq!(
        validate_and_merge_hydration(&bad_hydration),
        Err(CrdtStoreError::StorageCorruption)
    );
}

#[test]
fn raster_appended_event_admission_enforces_actor_binding_and_lamport_bounds() {
    let surf = surface_json("surf-1", 512, 512, 256);
    let op1 = op_json("surf-1", OP_ID_1, "u-1", "10", "paint");
    let base = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(10, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&op1)),
            ],
        }],
        vec![],
    );
    let hydration = snap_hydration(base, vec![]);

    // 정상 오프라인 배치: durableMax(10) + 2개 이벤트 => 11, 12 허용
    let op2_ok = op_json("surf-1", OP_ID_2, "u-2", "11", "selection-filter");
    let undo_ok = undo_json("surf-1", UNDO_ID_1, OP_ID_2, "u-2", "12");
    let batch_ok = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![
                root_map_item(20, 0, RESERVED_OPERATIONS_ROOT, OP_ID_2, any_str(&op2_ok)),
                root_map_item(20, 1, RESERVED_UNDO_OPS_ROOT, UNDO_ID_1, any_str(&undo_ok)),
            ],
        }],
        vec![],
    );
    assert!(validate_candidate_against_hydration(&hydration, &batch_ok, &[], "u-2").is_ok());

    // 다른 actorId로 신규 operation / undo / undo-ack 위조 시 Forbidden
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &batch_ok, &[], "u-3"),
        Err(CrdtStoreError::Forbidden)
    );
    let forged_undo = undo_json("surf-1", UNDO_ID_1, OP_ID_1, "u-1", "11");
    let forged_undo_upd = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                RESERVED_UNDO_OPS_ROOT,
                UNDO_ID_1,
                any_str(&forged_undo),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &forged_undo_upd, &[], "u-2"),
        Err(CrdtStoreError::Forbidden)
    );
    let with_undo = snap_hydration(
        enc(
            vec![ClientStructBlock {
                client: 10,
                structs: vec![
                    root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                    root_map_item(10, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&op1)),
                    root_map_item(10, 2, RESERVED_UNDO_OPS_ROOT, UNDO_ID_1, any_str(&forged_undo)),
                ],
            }],
            vec![],
        ),
        vec![],
    );
    let forged_ack = ack_json("surf-1", ACK_ID_1, UNDO_ID_1, OP_ID_1, "u-1", "12");
    let forged_ack_upd = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                RESERVED_UNDO_ACKS_ROOT,
                ACK_ID_1,
                any_str(&forged_ack),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&with_undo, &forged_ack_upd, &[], "u-2"),
        Err(CrdtStoreError::Forbidden)
    );
    assert!(validate_candidate_against_hydration(&with_undo, &forged_ack_upd, &[], "u-1").is_ok());

    // Lamport clock 급점프(10 + 1 < 12) 차단
    let jumped = op_json("surf-1", OP_ID_2, "u-2", "12", "paint");
    let jumped_upd = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                RESERVED_OPERATIONS_ROOT,
                OP_ID_2,
                any_str(&jumped),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &jumped_upd, &[], "u-2"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // uint64 최대치 근처 포화 덧셈 경계 확인
    let near_max = op_json("surf-1", OP_ID_1, "u-1", "18446744073709551614", "paint");
    let max_op = op_json("surf-1", OP_ID_2, "u-1", "18446744073709551615", "paint");
    let max_hydration = snap_hydration(
        enc(
            vec![ClientStructBlock {
                client: 10,
                structs: vec![
                    root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                    root_map_item(10, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&near_max)),
                ],
            }],
            vec![],
        ),
        vec![],
    );
    let max_upd = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                RESERVED_OPERATIONS_ROOT,
                OP_ID_2,
                any_str(&max_op),
            )],
        }],
        vec![],
    );
    assert!(validate_candidate_against_hydration(&max_hydration, &max_upd, &[], "u-1").is_ok());
}

#[test]
fn raster_schema_rejects_non_canonical_json_and_semantic_violations() {
    let surf = surface_json("surf-1", 512, 512, 256);
    let op = op_json("surf-1", OP_ID_1, "u-1", "1", "paint");

    // 1. 표면 없는 연산
    let missing_surf = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(10, 0, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&op))],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &missing_surf, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 2. 비정규 JSON(공백/키 순서/1.0 실수 표기) 및 2의 거듭제곱 아닌 tileSize
    for bad_surf in [
        r#"{ "height":512,"surfaceId":"surf-1","tileSize":256,"version":1,"width":512}"#,
        r#"{"width":512,"height":512,"surfaceId":"surf-1","tileSize":256,"version":1}"#,
        r#"{"height":512,"surfaceId":"surf-1","tileSize":256,"version":1.0,"width":512}"#,
        r#"{"height":512,"surfaceId":"surf-1","tileSize":300,"version":1,"width":512}"#,
    ] {
        let upd = enc(
            vec![ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    RESERVED_SURFACES_ROOT,
                    "surf-1",
                    any_str(bad_surf),
                )],
            }],
            vec![],
        );
        assert_eq!(
            validate_candidate_against_hydration(&empty_hydration(), &upd, &[], "u-1"),
            Err(CrdtStoreError::InvalidPayload),
            "should reject {bad_surf}"
        );
    }

    // 3. 대문자 UUID / 교차 루트 ID 재사용 / 잘못된 undo 순서·대상 / 잘못된 ack
    let upper_id = "11111111-1111-4111-8111-11111111111A";
    let bad_upper = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(
                    10,
                    1,
                    RESERVED_OPERATIONS_ROOT,
                    upper_id,
                    any_str(&op_json("surf-1", upper_id, "u-1", "1", "paint")),
                ),
            ],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_upper, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    let bad_undo_order = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(
                    10,
                    1,
                    RESERVED_OPERATIONS_ROOT,
                    OP_ID_1,
                    any_str(&op_json("surf-1", OP_ID_1, "u-1", "5", "paint")),
                ),
                root_map_item(
                    10,
                    2,
                    RESERVED_UNDO_OPS_ROOT,
                    UNDO_ID_1,
                    any_str(&undo_json("surf-1", UNDO_ID_1, OP_ID_1, "u-1", "5")),
                ),
            ],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_undo_order, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    let bad_ack_target = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(10, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&op)),
                root_map_item(
                    10,
                    2,
                    RESERVED_UNDO_OPS_ROOT,
                    UNDO_ID_1,
                    any_str(&undo_json("surf-1", UNDO_ID_1, OP_ID_1, "u-1", "2")),
                ),
                root_map_item(
                    10,
                    3,
                    RESERVED_UNDO_ACKS_ROOT,
                    ACK_ID_1,
                    any_str(&ack_json("surf-1", ACK_ID_1, UNDO_ID_1, OP_ID_2, "u-1", "3")),
                ),
            ],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_ack_target, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 4. intent-effect 불일치 및 selectionMask 누락
    let bad_effect = op.replace(r#""source-over""#, r#""destination-out""#);
    let bad_effect_upd = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(10, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&surf)),
                root_map_item(10, 1, RESERVED_OPERATIONS_ROOT, OP_ID_1, any_str(&bad_effect)),
            ],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_effect_upd, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}

#[test]
fn deletion_target_syntax_and_operation_uuid_checks_fail_closed() {
    assert_eq!(
        parse_studio_crdt_deletion_target(r#"["stroke","s-1"]"#),
        Some(StudioCrdtDeletionTarget::Stroke("s-1".into()))
    );
    assert_eq!(
        parse_studio_crdt_deletion_target(r#"["scene","레이어-1"]"#),
        Some(StudioCrdtDeletionTarget::Scene("레이어-1".into()))
    );
    assert_eq!(
        parse_studio_crdt_deletion_target(r#"["page","p-1"]"#),
        Some(StudioCrdtDeletionTarget::Page("p-1".into()))
    );
    assert_eq!(
        parse_studio_crdt_deletion_target(r#"["group","p-1","g-1"]"#),
        Some(StudioCrdtDeletionTarget::Group {
            page_id: "p-1".into(),
            id: "g-1".into(),
        })
    );
    let long_id = "a".repeat(161);
    let escaped_over_384 = format!(r#"["group","{}","{}"]"#, r#"\""#.repeat(160), r#"\""#.repeat(160));
    assert!(escaped_over_384.len() > 384);
    for invalid in [
        "",
        r#"["stroke", "s-1"]"#,
        r#"["stroke",""]"#,
        r#"["stroke","s\n1"]"#,
        r#"["unknown","s-1"]"#,
        r#"["group","p-1","page-root"]"#,
        r#"["stroke","s-1","extra"]"#,
        &format!(r#"["stroke","{long_id}"]"#),
        &escaped_over_384,
    ] {
        assert_eq!(parse_studio_crdt_deletion_target(invalid), None, "target={invalid}");
    }

    // 신규 studio-deletion-ops의 비-UUID 키 및 잘못된 target 문자열 거절
    let bad_uuid = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_OPS_ROOT,
                "not-a-uuid",
                any_str(r#"["stroke","s-1"]"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_uuid, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let bad_target = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_OPS_ROOT,
                DEL_ID_1,
                any_str(r#"["group","p-1","page-root"]"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &bad_target, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 대상 op 없는 고아 ack 거절
    let orphan_ack = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                DEL_ID_1,
                any_str(r#"["stroke","s-1"]"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&empty_hydration(), &orphan_ack, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}
