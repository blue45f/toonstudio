#![forbid(unsafe_code)]
//! 래스터 체크포인트 스키마·horizon·잠긴 레이어 그룹·신규 자산 추출·코디네이터 단위 테스트.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use super::checkpoint::{
    assert_appended_raster_layers_writable, assert_raster_appended_events_after_checkpoint_horizon,
    canonical_studio_raster_json, layer_group_root_name, ParsedCheckpoint,
};
use super::coordinator::{
    plan_raster_checkpoint, studio_crdt_raster_checkpoint_request_hash, RasterCheckpointScheduler,
    MAX_SCHEDULING_GATES, STUDIO_CRDT_RASTER_CHECKPOINT_MAX_PER_SURFACE,
};
use super::{
    check_raster_root_monotonicity, validate_raster_root_state, RasterAssetRef, RasterGuardError,
    RasterTransition,
};
use crate::crypto::sha256_hex;
use crate::pg_read::PgReadSettings;
use crate::pg_rw::studio_live::crdt_store::CheckpointFrontier;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::PgConnectionMode;
use crate::realtime::sio::pg17_crdt_raster_schema::{
    EventKey, ParsedOperation, ParsedRasterDocument, ParsedUndo, ParsedUndoAck, SurfaceSpec,
};
use crate::realtime::sio::room_types::is_valid_rfc_uuid;
use crate::realtime::yjs_protocol_v1::{
    decode_update_strict, encode_update, merge_updates, ClientStructBlock, DeleteSet, ItemContent,
    ItemParent, Lib0Any, YjsId, YjsItem, YjsStruct, YjsUpdate,
};
use crate::routes::studio_raster_asset::crdt_refs::{
    RESERVED_CHECKPOINTS_ROOT, RESERVED_OPERATIONS_ROOT, RESERVED_SURFACES_ROOT,
    RESERVED_UNDO_ACKS_ROOT, RESERVED_UNDO_OPS_ROOT,
};

const SHA_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHA_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SHA_C: &str = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const PROOF_1: &str = "99999999-9999-4999-8999-999999999991";

fn uuid_n(prefix: &str, n: usize) -> String {
    format!("{prefix:0>8}-1111-4111-8111-{n:012x}")
}

fn map_item(client: u64, clock: u64, root: &str, key: &str, content: ItemContent) -> YjsStruct {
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

fn any_bool(b: bool) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::Bool(b)])
}

fn doc_single(client: u64, structs: Vec<YjsStruct>) -> YjsUpdate {
    YjsUpdate {
        clients: vec![ClientStructBlock { client, structs }],
        delete_set: DeleteSet { clients: vec![] },
    }
}

fn merge_yjs(before: &YjsUpdate, delta: &YjsUpdate) -> YjsUpdate {
    let b = encode_update(before).expect("encode before");
    let d = encode_update(delta).expect("encode delta");
    let m = merge_updates(&[b.as_slice(), d.as_slice()]).expect("merge");
    decode_update_strict(&m).expect("decode merged")
}

fn canon(v: &Value) -> String {
    canonical_studio_raster_json(v).expect("canonical json")
}

fn surface_val(id: &str, width: u64, height: u64, tile_size: u64) -> Value {
    json!({"version": 1, "surfaceId": id, "width": width, "height": height, "tileSize": tile_size})
}

fn asset_val(id: &str, sha: &str, bytes: u64, w: u64, h: u64) -> Value {
    json!({
        "scope": "work", "assetId": id, "sha256": sha,
        "byteLength": bytes, "mediaType": "image/png", "width": w, "height": h,
    })
}

#[allow(clippy::too_many_arguments)]
fn op_json(
    sid: &str,
    oid: &str,
    actor: &str,
    clock: u64,
    page: &str,
    layer: &str,
    intent: &str,
    payload: Value,
    mask: Option<Value>,
) -> String {
    let (w, h) = (payload["width"].as_u64().unwrap(), payload["height"].as_u64().unwrap());
    let mut patch = json!({
        "tileX": 0, "tileY": 0,
        "region": {"x": 0, "y": 0, "width": w, "height": h},
        "effect": {"kind": "composite", "blendMode": "source-over", "payload": payload},
    });
    if let Some(m) = mask {
        patch["selectionMask"] = m;
    }
    canon(&json!({
        "surfaceId": sid,
        "operation": {
            "version": 1, "operationId": oid,
            "order": {"logicalClock": clock.to_string(), "actorId": actor},
            "pageId": page, "layerId": layer, "intent": intent,
            "kernel": "toonstudio-raster-v1", "semanticParametersSha256": SHA_B,
            "patches": [patch],
        }
    }))
}

fn paint_item(c: u64, k: u64, sid: &str, oid: &str, lc: u64, aid: &str, sha: &str) -> YjsStruct {
    let raw = op_json(sid, oid, "u-1", lc, "p-1", "l-1", "paint", asset_val(aid, sha, 64, 32, 32), None);
    map_item(c, k, RESERVED_OPERATIONS_ROOT, oid, any_str(&raw))
}

fn undo_json(sid: &str, uid: &str, target: &str, actor: &str, clock: u64) -> String {
    canon(&json!({
        "surfaceId": sid,
        "undoOperation": {
            "version": 1, "undoOperationId": uid, "targetOperationId": target,
            "order": {"logicalClock": clock.to_string(), "actorId": actor},
        }
    }))
}

fn ack_json(sid: &str, aid: &str, uid: &str, target: &str, actor: &str, clock: u64) -> String {
    canon(&json!({
        "surfaceId": sid,
        "acknowledgement": {
            "version": 1, "acknowledgementId": aid, "undoOperationId": uid,
            "targetOperationId": target,
            "order": {"logicalClock": clock.to_string(), "actorId": actor},
        }
    }))
}

#[allow(clippy::too_many_arguments)]
fn checkpoint_val(
    cp_id: &str,
    surface: Value,
    through_clock: u64,
    through_actor: &str,
    through_event_id: &str,
    tiles: Vec<Value>,
    mut sealed_ops: Vec<&str>,
    mut sealed_undos: Vec<&str>,
    mut sealed_acks: Vec<&str>,
) -> Value {
    let manifest_sha = sha256_hex(canon(&Value::Array(tiles.clone())).as_bytes());
    sealed_ops.sort_unstable();
    sealed_undos.sort_unstable();
    sealed_acks.sort_unstable();
    json!({
        "version": 1, "checkpointId": cp_id, "proofId": PROOF_1, "surface": surface,
        "through": {"logicalClock": through_clock.to_string(), "actorId": through_actor, "eventId": through_event_id},
        "tileManifestSha256": manifest_sha, "tiles": tiles,
        "sealedOperationIds": sealed_ops, "sealedUndoOperationIds": sealed_undos,
        "sealedUndoAcknowledgementIds": sealed_acks,
    })
}

fn with_cp(base: &[YjsStruct], cp_id: &str, cp: &Value) -> YjsUpdate {
    let mut s = base.to_vec();
    s.push(map_item(1, 99, RESERVED_CHECKPOINTS_ROOT, cp_id, any_str(&canon(cp))));
    doc_single(1, s)
}

fn closed_pool() -> PgRwPool {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    PgRwPool::from_settings(&PgReadSettings {
        dsn: format!("postgres://app:pw@127.0.0.1:{port}/app?sslmode=disable"),
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("pool")
}

#[test]
fn canonical_json_matches_utf16_key_order_and_js_numbers() {
    let (bmp_pua, emoji) = ("\u{E000}", "\u{1F3A8}"); // UTF-16 0xD83C < 0xE000, UTF-8 0xF0 > 0xEE
    let mut map = serde_json::Map::new();
    map.insert(bmp_pua.into(), json!(1));
    map.insert(emoji.into(), json!(2));
    map.insert("z".into(), json!([null, true, false, -0.0, 1.0, 2.5]));
    map.insert("a".into(), json!({"b": 1, "a": 0}));
    let expected = format!(
        r#"{{"a":{{"a":0,"b":1}},"z":[null,true,false,0,1,2.5],"{emoji}":2,"{bmp_pua}":1}}"#
    );
    assert_eq!(canon(&Value::Object(map)), expected);
}

#[test]
fn checkpoint_schema_manifest_edge_tiles_budget_and_rejections() {
    // 300x500, tileSize=256 => (0,0)=256x256, (1,0)=44x256, (0,1)=256x244, (1,1)=44x244
    let surf = surface_val("surf-1", 300, 500, 256);
    let (op1, undo1, ack1, cp1) = (
        uuid_n("10000001", 1),
        uuid_n("20000001", 2),
        uuid_n("30000001", 3),
        uuid_n("40000001", 4),
    );
    let tiles = vec![
        json!({"tileX": 0, "tileY": 0, "asset": asset_val("t-00", SHA_A, 1024, 256, 256)}),
        json!({"tileX": 1, "tileY": 0, "asset": asset_val("t-10", SHA_B, 512, 44, 256)}),
        json!({"tileX": 1, "tileY": 1, "asset": asset_val("t-11", SHA_C, 256, 44, 244)}),
    ];
    let cp = checkpoint_val(&cp1, surf.clone(), 3, "u-1", &ack1, tiles.clone(), vec![&op1], vec![&undo1], vec![&ack1]);
    let base = vec![
        map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&canon(&surf))),
        paint_item(1, 1, "surf-1", &op1, 1, "a-1", SHA_A),
        map_item(1, 2, RESERVED_UNDO_OPS_ROOT, &undo1, any_str(&undo_json("surf-1", &undo1, &op1, "u-1", 2))),
        map_item(1, 3, RESERVED_UNDO_ACKS_ROOT, &ack1, any_str(&ack_json("surf-1", &ack1, &undo1, &op1, "u-1", 3))),
    ];
    assert!(validate_raster_root_state(&with_cp(&base, &cp1, &cp)).is_ok());

    // 빈 tiles 체크포인트도 sha256("[]")가 일치하면 허용
    let empty_cp = checkpoint_val(&cp1, surf.clone(), 3, "u-1", &ack1, vec![], vec![&op1], vec![&undo1], vec![&ack1]);
    assert!(validate_raster_root_state(&with_cp(&base, &cp1, &empty_cp)).is_ok());

    // 1. 잘못된 tileManifestSha256 / 2. surface 불일치 / 3. 가장자리 타일 치수·정렬 역전
    let mut bad_sha = cp.clone();
    bad_sha["tileManifestSha256"] = json!(SHA_C);
    let bad_surf = checkpoint_val(&cp1, surface_val("surf-1", 512, 512, 256), 3, "u-1", &ack1, vec![], vec![&op1], vec![&undo1], vec![&ack1]);
    let bad_edge = checkpoint_val(&cp1, surf.clone(), 3, "u-1", &ack1, vec![json!({"tileX": 1, "tileY": 1, "asset": asset_val("t-bad", SHA_A, 128, 256, 256)})], vec![&op1], vec![&undo1], vec![&ack1]);
    let bad_order = checkpoint_val(&cp1, surf.clone(), 3, "u-1", &ack1, vec![tiles[2].clone(), tiles[0].clone()], vec![&op1], vec![&undo1], vec![&ack1]);
    // 4. 닫히지 않은 undo horizon (through=op1 이후 undo1가 op1 대상) / 5. 중복 이벤트 ID
    let unclosed = checkpoint_val(&cp1, surf.clone(), 1, "u-1", &op1, vec![], vec![&op1], vec![], vec![]);
    let dup_id = checkpoint_val(&op1, surf.clone(), 3, "u-1", &ack1, vec![], vec![&op1], vec![&undo1], vec![&ack1]);
    // 6. 자산 충돌 (op의 a-1과 다른 sha256)
    let conflict_tile = checkpoint_val(&cp1, surf.clone(), 3, "u-1", &ack1, vec![json!({"tileX": 0, "tileY": 0, "asset": asset_val("a-1", SHA_C, 1024, 256, 256)})], vec![&op1], vec![&undo1], vec![&ack1]);
    for (label, cid, val) in [
        ("bad_sha", cp1.as_str(), bad_sha),
        ("bad_surf", cp1.as_str(), bad_surf),
        ("bad_edge", cp1.as_str(), bad_edge),
        ("bad_order", cp1.as_str(), bad_order),
        ("unclosed", cp1.as_str(), unclosed),
        ("dup_id", op1.as_str(), dup_id),
        ("conflict_tile", cp1.as_str(), conflict_tile),
    ] {
        assert_eq!(validate_raster_root_state(&with_cp(&base, cid, &val)), Err(RasterGuardError::InvalidPayload), "{label}");
    }

    // 7. 체크포인트 타일 자산 포함 전역 2 GiB 예산 초과 (129 * 16 MiB > 2 GiB) 거절
    let big_surf = surface_val("surf-big", 128 * 130, 128, 128);
    let (op_big, cp_big_id) = (uuid_n("10000099", 99), uuid_n("40000099", 100));
    let big_tiles: Vec<Value> = (0..129u64)
        .map(|x| json!({"tileX": x, "tileY": 0, "asset": asset_val(&format!("big-{x}"), SHA_A, 16 * 1_024 * 1_024, 128, 128)}))
        .collect();
    let cp_big = checkpoint_val(&cp_big_id, big_surf.clone(), 1, "u-1", &op_big, big_tiles, vec![&op_big], vec![], vec![]);
    let budget_state = doc_single(1, vec![
        map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-big", any_str(&canon(&big_surf))),
        paint_item(1, 1, "surf-big", &op_big, 1, "a-small", SHA_A),
        map_item(1, 2, RESERVED_CHECKPOINTS_ROOT, &cp_big_id, any_str(&canon(&cp_big))),
    ]);
    assert_eq!(validate_raster_root_state(&budget_state), Err(RasterGuardError::InvalidPayload));
}

#[test]
fn checkpoint_horizon_allows_after_and_rejects_violations() {
    let surf = surface_val("surf-1", 256, 256, 128);
    let (op1, op2, undo2, ack2, cp1) = (
        uuid_n("10000001", 1),
        uuid_n("10000002", 2),
        uuid_n("20000002", 3),
        uuid_n("30000002", 4),
        uuid_n("40000001", 5),
    );
    let cp = checkpoint_val(&cp1, surf.clone(), 10, "u-1", &op1, vec![], vec![&op1], vec![], vec![]);
    let before = doc_single(1, vec![
        map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&canon(&surf))),
        paint_item(1, 1, "surf-1", &op1, 10, "a-1", SHA_A),
        map_item(1, 2, RESERVED_CHECKPOINTS_ROOT, &cp1, any_str(&canon(&cp))),
    ]);

    // 경계(10) 이후 op2(11) -> undo2(12, target=op2) -> ack2(13, target=undo2) 허용
    let delta_ok = doc_single(2, vec![
        paint_item(2, 0, "surf-1", &op2, 11, "a-2", SHA_B),
        map_item(2, 1, RESERVED_UNDO_OPS_ROOT, &undo2, any_str(&undo_json("surf-1", &undo2, &op2, "u-1", 12))),
        map_item(2, 2, RESERVED_UNDO_ACKS_ROOT, &ack2, any_str(&ack_json("surf-1", &ack2, &undo2, &op2, "u-1", 13))),
    ]);
    let merged_ok = merge_yjs(&before, &delta_ok);
    let tr_ok = check_raster_root_monotonicity(&before, &delta_ok, &merged_ok).expect("valid");
    assert!(assert_raster_appended_events_after_checkpoint_horizon(&tr_ok).is_ok());

    // 각 horizon 위반 분기 직접 검증 (op <= through, undo targeting sealed op, ack targeting sealed undo)
    let sealed_u = uuid_n("20000010", 10);
    let synth = |before_cp: bool, ops: Vec<(String, u64)>, undos: Vec<(String, String, u64)>, acks: Vec<(String, String, u64)>| {
        let mut op_map = BTreeMap::new();
        for (id, clk) in ops {
            op_map.insert(id.clone(), ParsedOperation {
                surface_id: "surf-1".into(), page_id: "p-1".into(), layer_id: "l-1".into(),
                order: EventKey { logical_clock: clk, actor_id: "u-1".into(), event_id: id },
                patch_count: 1, assets: vec![],
            });
        }
        let mut u_map = BTreeMap::new();
        for (id, tgt, clk) in undos {
            u_map.insert(id.clone(), ParsedUndo {
                surface_id: "surf-1".into(), target_operation_id: tgt,
                order: EventKey { logical_clock: clk, actor_id: "u-1".into(), event_id: id },
            });
        }
        let mut a_map = BTreeMap::new();
        for (id, uid, clk) in acks {
            a_map.insert(id.clone(), ParsedUndoAck {
                surface_id: "surf-1".into(), undo_operation_id: uid, target_operation_id: op1.clone(),
                order: EventKey { logical_clock: clk, actor_id: "u-1".into(), event_id: id },
            });
        }
        RasterTransition {
            before_event_ids: BTreeSet::from([op1.clone(), sealed_u.clone()]),
            before_has_checkpoints: before_cp,
            document: ParsedRasterDocument {
                surfaces: BTreeMap::from([("surf-1".into(), SurfaceSpec { width: 256, height: 256, tile_size: 128 })]),
                operations: op_map, undos: u_map, acks: a_map,
                checkpoints: vec![ParsedCheckpoint {
                    checkpoint_id: cp1.clone(), proof_id: PROOF_1.into(), surface_id: "surf-1".into(),
                    through: EventKey { logical_clock: 10, actor_id: "u-1".into(), event_id: sealed_u.clone() },
                    tile_manifest_sha256: SHA_A.into(), tile_assets: vec![],
                    sealed_operation_ids: vec![op1.clone()],
                    sealed_undo_operation_ids: vec![sealed_u.clone()],
                    sealed_undo_acknowledgement_ids: vec![],
                }],
            },
            appended_assets: vec![],
        }
    };
    assert!(assert_raster_appended_events_after_checkpoint_horizon(&synth(false, vec![(op2.clone(), 5)], vec![], vec![])).is_ok());
    assert_eq!(assert_raster_appended_events_after_checkpoint_horizon(&synth(true, vec![(op2.clone(), 10)], vec![], vec![])), Err(RasterGuardError::InvalidPayload));
    assert_eq!(assert_raster_appended_events_after_checkpoint_horizon(&synth(true, vec![], vec![(undo2.clone(), op1.clone(), 15)], vec![])), Err(RasterGuardError::InvalidPayload));
    assert_eq!(assert_raster_appended_events_after_checkpoint_horizon(&synth(true, vec![], vec![], vec![(ack2.clone(), sealed_u.clone(), 16)])), Err(RasterGuardError::InvalidPayload));
}

#[test]
fn locked_layer_group_guard_enforces_exact_lock_rules_and_unicode_keys() {
    let surf = surface_val("surf-1", 256, 256, 128);
    let (op_old, op_new) = (uuid_n("10000001", 1), uuid_n("10000002", 2));
    let run = |page: &str, layer: &str, props: &[(&str, bool)], retransmit: bool| -> Result<(), RasterGuardError> {
        let lg_root = layer_group_root_name(page, layer);
        let mut structs = vec![map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&canon(&surf)))];
        for (idx, &(k, v)) in props.iter().enumerate() {
            structs.push(map_item(1, (idx + 1) as u64, &lg_root, k, any_bool(v)));
        }
        let old_raw = op_json("surf-1", &op_old, "u-1", 1, page, layer, "paint", asset_val("a-1", SHA_A, 64, 32, 32), None);
        structs.push(map_item(1, 20, RESERVED_OPERATIONS_ROOT, &op_old, any_str(&old_raw)));
        let before = doc_single(1, structs);
        let delta = if retransmit {
            before.clone()
        } else {
            let new_raw = op_json("surf-1", &op_new, "u-1", 2, page, layer, "paint", asset_val("a-2", SHA_B, 64, 32, 32), None);
            doc_single(2, vec![map_item(2, 0, RESERVED_OPERATIONS_ROOT, &op_new, any_str(&new_raw))])
        };
        let merged = merge_yjs(&before, &delta);
        let tr = check_raster_root_monotonicity(&before, &delta, &merged)?;
        assert_appended_raster_layers_writable(&tr, &merged)
    };

    assert!(run("p-1", "page-root", &[("base:locked", true)], false).is_ok());
    assert!(run("p-1", "l-1", &[("base:locked", false)], false).is_ok());
    assert!(run("p-1", "l-1", &[("base:locked", true), ("prop:locked", false)], false).is_ok());
    assert!(run("p-1", "l-1", &[("prop:locked", true), ("unset:locked", true)], false).is_ok());
    assert!(run("p-1", "l-1", &[("base:locked", true), ("deleted", true)], false).is_ok());
    assert!(run("p-1", "l-1", &[("base:locked", true)], true).is_ok());
    assert_eq!(run("p-1", "l-1", &[("base:locked", true)], false), Err(RasterGuardError::InvalidPayload));
    assert_eq!(run("p-1", "l-1", &[("base:locked", false), ("prop:locked", true)], false), Err(RasterGuardError::InvalidPayload));
    assert_eq!(run("page:1", "layer@a:b", &[("base:locked", true)], false), Err(RasterGuardError::InvalidPayload));
}

#[test]
fn appended_raster_assets_excludes_retransmitted_and_deduplicates_sorted() {
    let surf = surface_val("surf-1", 256, 256, 128);
    let (op1, op2, op3) = (uuid_n("10000001", 1), uuid_n("10000002", 2), uuid_n("10000003", 3));
    let before = doc_single(1, vec![
        map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-1", any_str(&canon(&surf))),
        paint_item(1, 1, "surf-1", &op1, 1, "a-old", SHA_A),
    ]);
    assert!(check_raster_root_monotonicity(&before, &before, &before).unwrap().appended_raster_assets().is_empty());

    let op2_raw = op_json("surf-1", &op2, "u-1", 2, "p-1", "l-1", "selection-fill", asset_val("z-payload", SHA_B, 200, 64, 64), Some(asset_val("b-mask", SHA_C, 80, 64, 64)));
    let op3_raw = op_json("surf-1", &op3, "u-1", 3, "p-1", "l-1", "paint", asset_val("z-payload", SHA_B, 200, 64, 64), None);
    let delta = doc_single(2, vec![
        map_item(2, 0, RESERVED_OPERATIONS_ROOT, &op2, any_str(&op2_raw)),
        map_item(2, 1, RESERVED_OPERATIONS_ROOT, &op3, any_str(&op3_raw)),
    ]);
    let merged = merge_yjs(&before, &delta);
    let tr = check_raster_root_monotonicity(&before, &delta, &merged).expect("append");
    assert_eq!(
        tr.appended_raster_assets(),
        &[
            RasterAssetRef { asset_id: "b-mask".into(), sha256: SHA_C.into(), byte_length: 80, media_type: "image/png".into(), width: 64, height: 64 },
            RasterAssetRef { asset_id: "z-payload".into(), sha256: SHA_B.into(), byte_length: 200, media_type: "image/png".into(), width: 64, height: 64 },
        ]
    );
}

#[test]
fn checkpoint_planner_request_hash_and_scheduler_gates() {
    let (surf_a, surf_b) = (surface_val("surf-a", 256, 256, 128), surface_val("surf-b", 256, 256, 128));
    let (op_a1, op_a2, op_b1, op_b2, op_b3) = (
        uuid_n("10000001", 1),
        uuid_n("10000002", 2),
        uuid_n("10000003", 3),
        uuid_n("10000004", 4),
        uuid_n("10000005", 5),
    );
    let two_surf = doc_single(1, vec![
        map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-a", any_str(&canon(&surf_a))),
        map_item(1, 1, RESERVED_SURFACES_ROOT, "surf-b", any_str(&canon(&surf_b))),
        paint_item(1, 2, "surf-a", &op_a1, 1, "a-1", SHA_A),
        paint_item(1, 3, "surf-a", &op_a2, 2, "a-2", SHA_A),
        paint_item(1, 4, "surf-b", &op_b1, 3, "a-3", SHA_A),
        paint_item(1, 5, "surf-b", &op_b2, 4, "a-4", SHA_A),
    ]);

    assert_eq!(plan_raster_checkpoint(&two_surf, 3, None).unwrap(), None);
    let tie = plan_raster_checkpoint(&two_surf, 2, None).unwrap().expect("tie plan");
    assert_eq!((tie.surface_id.as_str(), tie.operation_count, tie.through.event_id.as_str()), ("surf-a", 2, op_a2.as_str()));
    assert_eq!(tie.request_hash, studio_crdt_raster_checkpoint_request_hash(&two_surf, "surf-a", &tie.through).unwrap());

    // prefix 절단 독립 SHA-256 결정성 검증
    let p_front = CheckpointFrontier { logical_clock: "1".into(), actor_id: "u-1".into(), event_id: op_a1.clone() };
    let p_hash = studio_crdt_raster_checkpoint_request_hash(&two_surf, "surf-a", &p_front).unwrap();
    let op_a1_val: Value = serde_json::from_str(&op_json("surf-a", &op_a1, "u-1", 1, "p-1", "l-1", "paint", asset_val("a-1", SHA_A, 64, 32, 32), None)).unwrap();
    let expected_p = sha256_hex(canon(&json!({
        "through": {"logicalClock": "1", "actorId": "u-1", "eventId": op_a1},
        "log": {"version": 1, "surface": surf_a, "operations": [op_a1_val["operation"]], "undoOperations": [], "undoAcknowledgements": []},
    })).as_bytes());
    assert_eq!(p_hash, expected_p);
    assert_ne!(p_hash, tie.request_hash);

    // surf-b가 더 많은 작업(3건)을 가지면 surf-b 선택
    let more_b = merge_yjs(&two_surf, &doc_single(2, vec![paint_item(2, 0, "surf-b", &op_b3, 5, "a-5", SHA_A)]));
    let top = plan_raster_checkpoint(&more_b, 2, None).unwrap().expect("top plan");
    assert_eq!((top.surface_id.as_str(), top.operation_count, top.through.event_id.as_str()), ("surf-b", 3, op_b3.as_str()));

    // 표면당 체크포인트 8개 도달 시 해당 표면 제외
    let cap_surf = surface_val("surf-cap", 256, 256, 128);
    let mut cap_structs = vec![map_item(1, 0, RESERVED_SURFACES_ROOT, "surf-cap", any_str(&canon(&cap_surf)))];
    let mut oids = Vec::new();
    let mut clk = 1u64;
    for i in 1..=10usize {
        let oid = uuid_n("50000001", i);
        cap_structs.push(paint_item(1, clk, "surf-cap", &oid, i as u64, &format!("c-{i}"), SHA_A));
        oids.push(oid);
        clk += 1;
    }
    for i in 0..STUDIO_CRDT_RASTER_CHECKPOINT_MAX_PER_SURFACE {
        let cid = uuid_n("60000001", i + 1);
        let sealed: Vec<&str> = oids[..=i].iter().map(String::as_str).collect();
        let cp_v = checkpoint_val(&cid, cap_surf.clone(), (i + 1) as u64, "u-1", &oids[i], vec![], sealed, vec![], vec![]);
        cap_structs.push(map_item(1, clk, RESERVED_CHECKPOINTS_ROOT, &cid, any_str(&canon(&cp_v))));
        clk += 1;
    }
    let capped = doc_single(1, cap_structs);
    assert!(validate_raster_root_state(&capped).is_ok());
    assert_eq!(plan_raster_checkpoint(&capped, 1, None).unwrap(), None);

    // 스케줄러: source_sequence<=0 fast-path, 일시 장애 시 게이트 미전진, 성공 시 게이트 전진, 4_096 상한
    let scheduler = RasterCheckpointScheduler::with_threshold(2);
    assert!(!scheduler.maybe_enqueue_with("w-1", &more_b, 0, 1_760_000_000_000, |_| panic!("fast-path")));
    assert!(!scheduler.maybe_enqueue(&closed_pool(), "w-1", &more_b, 10, 1_760_000_000_000));
    assert_eq!(scheduler.gate_for("w-1"), None);

    let mut captured = None;
    assert!(scheduler.maybe_enqueue_with("w-1", &more_b, 10, 1_760_000_000_000, |inp| {
        captured = Some(inp);
        Ok(true)
    }));
    let job = captured.expect("job");
    assert_eq!((job.surface_id.as_str(), job.request_hash.as_str()), ("surf-b", top.request_hash.as_str()));
    assert!(is_valid_rfc_uuid(&job.job_id) && job.job_id == job.job_id.to_ascii_lowercase());
    assert!(is_valid_rfc_uuid(&job.proof_id) && job.proof_id == job.proof_id.to_ascii_lowercase());
    assert_ne!(job.job_id, job.proof_id);
    assert_eq!(scheduler.gate_for("w-1"), Some(7));
    assert!(!scheduler.maybe_enqueue_with("w-1", &more_b, 11, 1_760_000_001_000, |_| Err(PgRwError::Unavailable("gated".into()))));

    for i in 0..(MAX_SCHEDULING_GATES + 10) {
        let _ = scheduler.maybe_enqueue_with(&format!("work-{i:05}"), &more_b, 1, 1_760_000_000_000, |_| Ok(false));
    }
    assert_eq!(scheduler.gate_count(), MAX_SCHEDULING_GATES);
}
