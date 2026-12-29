#![forbid(unsafe_code)]
//! `pg17_crdt_guards` 및 `pg17_crdt_store` 통합 가드 검증 테스트.

use crate::pg_rw::studio_live::crdt_store::{
    CrdtHydrationState, CrdtSnapshotRecord, CrdtUpdateRecord,
};
use crate::realtime::sio::crdt_state::{map_store_error, CrdtStoreError};
use crate::realtime::sio::pg17_crdt_guards::{
    decode_yjs_v1_strict, extract_required_reader_capabilities, GuardDecodeError,
    STUDIO_AUTHORING_GEOMETRY_CAPABILITY, STUDIO_AUTHORING_READER_CAPABILITIES,
    STUDIO_BG3D_BUNDLE_REVISIONS_ROOT, STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY,
    STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY, STUDIO_COMPOSITE_FOLDER_CAPABILITY,
    STUDIO_CRDT_LETTERING_CAPABILITY, STUDIO_CRDT_PAGE_GRADE_CAPABILITY,
    STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY, STUDIO_CRDT_TEXT_BOX_CAPABILITY,
    STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY, STUDIO_DELETION_ACKS_ROOT, STUDIO_DELETION_OPS_ROOT,
    STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, STUDIO_PRINT_GUIDE_CAPABILITY,
    STUDIO_PROCEDURAL_SVG_CAPABILITY, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
    STUDIO_RASTER_CHECKPOINTS_ROOT, STUDIO_READER_CAPABILITIES,
};
use crate::realtime::sio::pg17_crdt_root_schema::test_builders::{
    valid_all_authoring_caps_update, valid_stroke_client_block,
};
use crate::realtime::sio::pg17_crdt_store::{
    build_sync_payload, validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{
    encode_update, ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, Lib0Any,
    YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};

const EMPTY_SV: &[u8] = &[0];
const VALID_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";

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

fn nested_map_item(
    client: u64,
    clock: u64,
    parent_id: YjsId,
    key: &str,
    content: ItemContent,
) -> YjsStruct {
    YjsStruct::Item(YjsItem {
        id: YjsId { client, clock },
        origin: None,
        right_origin: None,
        parent: Some(ItemParent::Id(parent_id)),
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
                update_id: VALID_UUID.into(),
                actor_user_id: Some("u-1".into()),
                payload,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            })
            .collect(),
    }
}

fn any_str(s: &str) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::String(s.to_owned())])
}

#[test]
fn capability_constants_match_canonical_order() {
    assert_eq!(
        STUDIO_AUTHORING_READER_CAPABILITIES,
        [
            STUDIO_PROCEDURAL_SVG_CAPABILITY,
            STUDIO_AUTHORING_GEOMETRY_CAPABILITY,
            STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY,
            STUDIO_COMPOSITE_FOLDER_CAPABILITY,
            STUDIO_CRDT_LETTERING_CAPABILITY,
            STUDIO_CRDT_TEXT_BOX_CAPABILITY,
            STUDIO_PRINT_GUIDE_CAPABILITY,
            STUDIO_CRDT_PAGE_GRADE_CAPABILITY,
            STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY,
            STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
        ]
    );
    assert_eq!(STUDIO_READER_CAPABILITIES.len(), 13);
    assert_eq!(STUDIO_READER_CAPABILITIES[0], "bg3d-sixpass-bundle.v1");
    assert_eq!(STUDIO_READER_CAPABILITIES[1], "bg3d-sixpass-bundle.v2");
    assert_eq!(STUDIO_READER_CAPABILITIES[2], "legacy-pigment-preservation.v1");
}

#[test]
fn rejects_yjs_v2_headers_fail_closed() {
    let empty_v2 = [0u8; 10];
    assert_eq!(
        decode_yjs_v1_strict(&empty_v2),
        Err(GuardDecodeError::UnsupportedYjsV2)
    );
    let empty_state = CrdtHydrationState {
        snapshot: None,
        updates: vec![],
    };
    assert_eq!(
        validate_candidate_against_hydration(&empty_state, &empty_v2, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    assert_eq!(
        validate_and_merge_hydration(&hydration_with_snap(empty_v2.to_vec(), vec![])),
        Err(CrdtStoreError::StorageCorruption)
    );
}

#[test]
fn deletion_root_monotonicity_blocks_delete_overwrite_and_malformed_mutations() {
    let target = r#"["stroke","s-1"]"#;
    let base_snap = enc(
        vec![
            valid_stroke_client_block(1, "s-1"),
            ClientStructBlock {
                client: 10,
                structs: vec![root_map_item(
                    10,
                    0,
                    STUDIO_DELETION_OPS_ROOT,
                    VALID_UUID,
                    any_str(target),
                )],
            },
        ],
        vec![],
    );
    let hydration = hydration_with_snap(base_snap.clone(), vec![]);

    // 1. 정상 재전송(동일 client/clock) 및 새 ack 추가 허용
    assert!(validate_candidate_against_hydration(&hydration, &base_snap, &[], "u-1").is_ok());
    let add_ack = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_ACKS_ROOT,
                VALID_UUID,
                any_str(target),
            )],
        }],
        vec![],
    );
    assert!(validate_candidate_against_hydration(&hydration, &add_ack, &[], "u-1").is_ok());

    // 2. delete_set 삭제 거부
    let delete_existing = enc(
        vec![],
        vec![(10, vec![DeleteRange { clock: 0, len: 1 }])],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &delete_existing, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    assert_eq!(
        validate_and_merge_hydration(&hydration_with_snap(
            base_snap.clone(),
            vec![(2, delete_existing)],
        )),
        Err(CrdtStoreError::StorageCorruption)
    );

    // 3. origin 기반 교체 거부 (동일 값이어도 차단)
    let overwrite_same = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![overwrite_item(20, 0, YjsId { client: 10, clock: 0 }, any_str(target))],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &overwrite_same, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 4. 동시 충돌 값 덮어쓰기 거부
    let conflicting = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_OPS_ROOT,
                VALID_UUID,
                any_str(r#"["stroke","s-2"]"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &conflicting, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 5. Gc 삭제 거부
    let gc_existing = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![YjsStruct::Gc {
                id: YjsId { client: 10, clock: 0 },
                len: 1,
            }],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &gc_existing, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    // 6. 비-문자열, 비-맵(parent_sub=None), 중첩 타입 변조 거부
    let non_str = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_OPS_ROOT,
                "k2",
                ItemContent::Any(vec![Lib0Any::Int {
                    negative: false,
                    magnitude: 1,
                }]),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &non_str, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let seq_push = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![YjsStruct::Item(YjsItem {
                id: YjsId { client: 20, clock: 0 },
                origin: None,
                right_origin: None,
                parent: Some(ItemParent::YKey(STUDIO_DELETION_ACKS_ROOT.to_owned())),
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
    let nested_type = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_DELETION_OPS_ROOT,
                "k3",
                ItemContent::Type(YjsTypeRef::Map),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &nested_type, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}

#[test]
fn deletion_root_out_of_order_hydration_delete_is_caught() {
    let target = r#"["stroke","s-1"]"#;
    let upd_del_first = enc(vec![], vec![(10, vec![DeleteRange { clock: 0, len: 1 }])]);
    let upd_insert_second = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_DELETION_OPS_ROOT,
                VALID_UUID,
                any_str(target),
            )],
        }],
        vec![],
    );
    let hydration = CrdtHydrationState {
        snapshot: None,
        updates: vec![
            CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: 1,
                update_id: VALID_UUID.into(),
                actor_user_id: Some("u-1".into()),
                payload: upd_del_first,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            },
            CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: 2,
                update_id: VALID_UUID.into(),
                actor_user_id: Some("u-1".into()),
                payload: upd_insert_second,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            },
        ],
    };
    assert_eq!(
        validate_and_merge_hydration(&hydration),
        Err(CrdtStoreError::StorageCorruption)
    );
}

#[test]
fn blocks_client_raster_checkpoint_writes_but_allows_retransmission() {
    use crate::crypto::sha256_hex;
    use crate::realtime::sio::pg17_crdt_raster_guards::canonical_studio_raster_json;
    use serde_json::json;
    let (cp_id, proof_id, op2_id) = (
        "660e8400-e29b-41d4-a716-446655440000",
        "770e8400-e29b-41d4-a716-446655440000",
        "880e8400-e29b-41d4-a716-446655440000",
    );
    let surf_val = json!({"height":512,"surfaceId":"surf-1","tileSize":256,"version":1,"width":512});
    let surf_json = canonical_studio_raster_json(&surf_val).unwrap();
    let op1_json = concat!(
        r#"{"operation":{"intent":"paint","kernel":"toonstudio-raster-v1","layerId":"l-1","operationId":""#,
        "550e8400-e29b-41d4-a716-446655440000",
        r#"","order":{"actorId":"u-1","logicalClock":"1"},"pageId":"p-1","patches":[{"effect":{"blendMode":"source-over","kind":"composite","payload":{"assetId":"a-1","byteLength":100,"height":64,"mediaType":"image/png","scope":"work","sha256":"0000000000000000000000000000000000000000000000000000000000000000","width":64}},"region":{"height":64,"width":64,"x":0,"y":0},"tileX":0,"tileY":0}],"semanticParametersSha256":"1111111111111111111111111111111111111111111111111111111111111111","version":1},"surfaceId":"surf-1"}"#,
    );
    let tiles_val = json!([{"asset":{"assetId":"cp-tile-0","byteLength":128,"height":256,"mediaType":"image/png","scope":"work","sha256":"2222222222222222222222222222222222222222222222222222222222222222","width":256},"tileX":0,"tileY":0}]);
    let tile_sha = sha256_hex(canonical_studio_raster_json(&tiles_val).unwrap().as_bytes());
    let cp_json = canonical_studio_raster_json(&json!({"checkpointId":cp_id,"proofId":proof_id,"sealedOperationIds":[VALID_UUID],"sealedUndoAcknowledgementIds":[],"sealedUndoOperationIds":[],"surface":surf_val,"through":{"actorId":"u-1","eventId":VALID_UUID,"logicalClock":"1"},"tileManifestSha256":tile_sha,"tiles":tiles_val,"version":1})).unwrap();
    let existing_cp = enc(vec![ClientStructBlock { client: 10, structs: vec![
        root_map_item(10, 0, STUDIO_RASTER_CHECKPOINTS_ROOT, cp_id, any_str(&cp_json)),
        root_map_item(10, 1, "studio-raster-surfaces", "surf-1", any_str(&surf_json)),
        root_map_item(10, 2, "studio-raster-operations", VALID_UUID, any_str(op1_json)),
    ] }], vec![]);
    let hydration = hydration_with_snap(existing_cp.clone(), vec![]);
    // 서버 저장본 체크포인트 로드·동일 항목 재전송 및 horizon 이후 연산 추가 허용
    assert!(validate_and_merge_hydration(&hydration).is_ok());
    assert!(validate_candidate_against_hydration(&hydration, &existing_cp, &[], "u-1").is_ok());
    let op2_json = format!(r#"{{"operation":{{"intent":"paint","kernel":"toonstudio-raster-v1","layerId":"l-1","operationId":"{op2_id}","order":{{"actorId":"u-1","logicalClock":"2"}},"pageId":"p-1","patches":[{{"effect":{{"blendMode":"source-over","kind":"composite","payload":{{"assetId":"a-2","byteLength":100,"height":64,"mediaType":"image/png","scope":"work","sha256":"3333333333333333333333333333333333333333333333333333333333333333","width":64}}}},"region":{{"height":64,"width":64,"x":0,"y":0}},"tileX":0,"tileY":0}}],"semanticParametersSha256":"1111111111111111111111111111111111111111111111111111111111111111","version":1}},"surfaceId":"surf-1"}}"#);
    let raster_op = enc(vec![ClientStructBlock { client: 20, structs: vec![root_map_item(20, 0, "studio-raster-operations", op2_id, any_str(&op2_json))] }], vec![]);
    assert!(validate_candidate_against_hydration(&hydration, &raster_op, &[], "u-1").is_ok());

    // 클라이언트 신규 체크포인트 추가·덮어쓰기·삭제 모두 거부
    let new_cp = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![root_map_item(
                20,
                0,
                STUDIO_RASTER_CHECKPOINTS_ROOT,
                "cp-2",
                any_str(r#"{"version":1}"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &new_cp, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let overwrite_cp = enc(
        vec![ClientStructBlock {
            client: 20,
            structs: vec![overwrite_item(
                20,
                0,
                YjsId { client: 10, clock: 0 },
                any_str(r#"{"version":1,"evil":true}"#),
            )],
        }],
        vec![],
    );
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &overwrite_cp, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let delete_cp = enc(vec![], vec![(10, vec![DeleteRange { clock: 0, len: 1 }])]);
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &delete_cp, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}

#[test]
fn extracts_and_enforces_reader_capabilities_on_sync_and_apply() {
    // 1. bg3d v1 + v2 구분
    let v1_bundle = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
                "rev-1",
                any_str(r#"{"version":1}"#),
            )],
        }],
        vec![],
    );
    let v1_parsed = decode_yjs_v1_strict(&v1_bundle).unwrap();
    assert_eq!(
        extract_required_reader_capabilities(&v1_parsed),
        vec![STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY.to_owned()]
    );

    let v2_bundle = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
                r#"["page-1","bundle-1","rev-2"]"#,
                any_str(r#"{"bundleId":"bundle-1","manifestHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","pageId":"page-1","parentRevisionId":null,"renderRevisionId":"rev-2","version":2}"#),
            )],
        }],
        vec![],
    );
    let v2_hydration = hydration_with_snap(v2_bundle, vec![]);
    let expected_v2 = vec![
        STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY.to_owned(),
        STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY.to_owned(),
    ];
    assert_eq!(
        build_sync_payload(&v2_hydration, EMPTY_SV, &[]),
        Err(CrdtStoreError::ReaderUpgradeRequired(expected_v2.clone()))
    );
    let sync_ok = build_sync_payload(&v2_hydration, EMPTY_SV, &expected_v2).expect("sync ok");
    assert_eq!(sync_ok.required_reader_capabilities, expected_v2);
    let ack = map_store_error(CrdtStoreError::ReaderUpgradeRequired(expected_v2.clone()));
    assert_eq!(ack["code"], "reader_upgrade_required");
    assert_eq!(ack["requiredReaderCapabilities"], serde_json::json!(expected_v2));

    // 2. legacy-pigment-preservation.v1 및 strokes fillRule (중첩 Y.Map)
    let stroke_update = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                root_map_item(
                    10,
                    0,
                    "strokes",
                    "st-1",
                    ItemContent::Type(YjsTypeRef::Map),
                ),
                nested_map_item(
                    10,
                    1,
                    YjsId { client: 10, clock: 0 },
                    "payloadVersion",
                    ItemContent::Any(vec![Lib0Any::Int {
                        negative: false,
                        magnitude: 7,
                    }]),
                ),
                nested_map_item(
                    10,
                    2,
                    YjsId { client: 10, clock: 0 },
                    "fillRule",
                    any_str("evenodd"),
                ),
            ],
        }],
        vec![],
    );
    let stroke_parsed = decode_yjs_v1_strict(&stroke_update).unwrap();
    assert_eq!(
        extract_required_reader_capabilities(&stroke_parsed),
        vec![
            STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY.to_owned(),
            STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY.to_owned(),
        ]
    );

    // 3. Authoring reader 전체(스키마 정합 CRDT 문서) + 미해결 인과(key == None) 항목
    let authoring_update = valid_all_authoring_caps_update();
    let expected_authoring = vec![
        STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY.to_owned(),
        STUDIO_PROCEDURAL_SVG_CAPABILITY.to_owned(),
        STUDIO_AUTHORING_GEOMETRY_CAPABILITY.to_owned(),
        STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY.to_owned(),
        STUDIO_COMPOSITE_FOLDER_CAPABILITY.to_owned(),
        STUDIO_CRDT_LETTERING_CAPABILITY.to_owned(),
        STUDIO_CRDT_TEXT_BOX_CAPABILITY.to_owned(),
        STUDIO_PRINT_GUIDE_CAPABILITY.to_owned(),
        STUDIO_CRDT_PAGE_GRADE_CAPABILITY.to_owned(),
        STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY.to_owned(),
    ];
    let empty_state = CrdtHydrationState {
        snapshot: None,
        updates: vec![],
    };
    assert_eq!(
        validate_candidate_against_hydration(&empty_state, &authoring_update, &[], "u-1"),
        Err(CrdtStoreError::ReaderUpgradeRequired(expected_authoring.clone()))
    );
    let ok = validate_candidate_against_hydration(
        &empty_state,
        &authoring_update,
        &expected_authoring,
        "u-1",
    )
    .expect("candidate with all caps");
    assert_eq!(ok.required_reader_capabilities, expected_authoring);
    let unresolved_caps = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![
                overwrite_item(
                    10,
                    0,
                    YjsId { client: 99, clock: 5 },
                    ItemContent::Any(vec![Lib0Any::Object(vec![(
                        "legacyPigmentArchive".into(),
                        Lib0Any::Bool(true),
                    )])]),
                ),
                overwrite_item(10, 1, YjsId { client: 99, clock: 6 }, any_str("evenodd")),
            ],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&unresolved_caps).unwrap()),
        vec![
            STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY.to_owned(),
            STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY.to_owned(),
        ]
    );

    // 4. 일반 숫자 7은 payloadVersion 키 없이는 legacy-pigment를 요구하지 않는다.
    let plain_seven = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![overwrite_item(
                10,
                0,
                YjsId { client: 99, clock: 1 },
                ItemContent::Any(vec![Lib0Any::Int {
                    negative: false,
                    magnitude: 7,
                }]),
            )],
        }],
        vec![],
    );
    assert!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&plain_seven).unwrap())
            .is_empty()
    );

    // 5. 조건부 authoring 마커(points len 8 vs 6, drawingAssist ellipse, printFrames, proceduralSvg marker, malformed bg3d JSON)
    let eight_pts = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                "scene-element:f1",
                "prop:points",
                ItemContent::Any(vec![Lib0Any::Array(
                    (0..8)
                        .map(|n| Lib0Any::Int {
                            negative: false,
                            magnitude: n,
                        })
                        .collect(),
                )]),
            )],
        }],
        vec![],
    );
    assert!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&eight_pts).unwrap())
            .is_empty()
    );
    let poly_pts = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                "scene-element:f1",
                "prop:points",
                ItemContent::Any(vec![Lib0Any::Array(
                    (0..6)
                        .map(|n| Lib0Any::Int {
                            negative: false,
                            magnitude: n,
                        })
                        .collect(),
                )]),
            )],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&poly_pts).unwrap()),
        vec![STUDIO_AUTHORING_GEOMETRY_CAPABILITY.to_owned()]
    );
    let ellipse_assist = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                "studio-page:p1",
                "prop:drawingAssist",
                ItemContent::Any(vec![Lib0Any::Object(vec![(
                    "advanced".into(),
                    Lib0Any::Object(vec![(
                        "rulers".into(),
                        Lib0Any::Array(vec![Lib0Any::Object(vec![
                            ("type".into(), Lib0Any::String("concentric".into())),
                            (
                                "ellipse".into(),
                                Lib0Any::Object(vec![
                                    (
                                        "ratio".into(),
                                        Lib0Any::Float64(0.5_f64.to_bits()),
                                    ),
                                    (
                                        "angleDeg".into(),
                                        Lib0Any::Int {
                                            negative: false,
                                            magnitude: 30,
                                        },
                                    ),
                                ]),
                            ),
                        ])]),
                    )]),
                )])]),
            )],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&ellipse_assist).unwrap()),
        vec![STUDIO_PRINT_GUIDE_CAPABILITY.to_owned()]
    );
    let bad_bg3d = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![root_map_item(
                10,
                0,
                STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
                "rev-bad",
                any_str("{not-json"),
            )],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&bad_bg3d).unwrap()),
        expected_v2
    );
    let print_frames_unresolved = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![overwrite_item(
                10,
                0,
                YjsId { client: 99, clock: 7 },
                ItemContent::Any(vec![Lib0Any::Array(vec![Lib0Any::Object(vec![
                    (
                        "trim".into(),
                        Lib0Any::Object(vec![
                            ("x".into(), Lib0Any::Int { negative: false, magnitude: 0 }),
                            ("y".into(), Lib0Any::Int { negative: false, magnitude: 0 }),
                            ("width".into(), Lib0Any::Int { negative: false, magnitude: 100 }),
                            ("height".into(), Lib0Any::Int { negative: false, magnitude: 200 }),
                        ]),
                    ),
                    ("bleed".into(), Lib0Any::Int { negative: false, magnitude: 10 }),
                    ("inner".into(), Lib0Any::Null),
                ])])]),
            )],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(
            &decode_yjs_v1_strict(&print_frames_unresolved).unwrap()
        ),
        vec![STUDIO_PRINT_GUIDE_CAPABILITY.to_owned()]
    );
    let proc_svg_unresolved = enc(
        vec![ClientStructBlock {
            client: 10,
            structs: vec![overwrite_item(
                10,
                0,
                YjsId { client: 99, clock: 8 },
                ItemContent::Any(vec![Lib0Any::Object(vec![
                    (
                        "generatorVersion".into(),
                        Lib0Any::Int {
                            negative: false,
                            magnitude: 1,
                        },
                    ),
                    ("kind".into(), Lib0Any::String("merged-bubble".into())),
                ])]),
            )],
        }],
        vec![],
    );
    assert_eq!(
        extract_required_reader_capabilities(&decode_yjs_v1_strict(&proc_svg_unresolved).unwrap()),
        vec![STUDIO_PROCEDURAL_SVG_CAPABILITY.to_owned()]
    );
}
