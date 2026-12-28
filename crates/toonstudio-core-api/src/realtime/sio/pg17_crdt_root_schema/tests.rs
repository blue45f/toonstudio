#![forbid(unsafe_code)]
//! 최상위 루트 화이트리스트·페이지·레이어 그룹·페이지 순서·삭제 대상 실존·저장소 통합 테스트.

use serde_json::json;

use crate::pg_rw::studio_live::crdt_store::{CrdtHydrationState, CrdtSnapshotRecord};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_raster_schema::StudioCrdtDeletionTarget;
use crate::realtime::sio::pg17_crdt_store::{
    validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{decode_update_strict, Lib0Any, YjsTypeRef, YjsUpdate};

use super::page_metadata::parse_studio_crdt_layer_group_key;
use super::primitives::{js_decode_uri_component, js_encode_uri_component};
use super::test_builders::{f64_any, i_any, json_to_any, s_any, DocBuilder, HASH_A, OP_UUID_1};
use super::{
    has_valid_studio_crdt_root_schema, is_allowed_studio_crdt_root,
    studio_crdt_deletion_target_exists_in_update,
};

#[test]
fn top_level_whitelist_accepts_known_roots_and_rejects_unknown_fail_closed() {
    assert!(has_valid_studio_crdt_root_schema(&YjsUpdate::default()));
    for allowed in [
        "strokes",
        "stroke-order",
        "scene-elements",
        "scene-element:e1",
        "studio-pages",
        "studio-page:p1",
        "page-order",
        "layer-groups",
        "layer-group:2:p12:g1",
        "studio-deletion-ops",
        "studio-deletion-acks",
        "studio-raster-surfaces",
        "studio-raster-operations",
        "studio-raster-undo-operations",
        "studio-raster-undo-acks",
        "studio-raster-checkpoints",
        "studio-bg3d-bundle-revisions-v1",
        "studio-bg3d-bundle-active-v1",
        "studio-shared-3d-stage-records-v1",
        "studio-shared-3d-stage-visibility-receipts-v1",
        "studio-shared-3d-stage-record:2:p12:s1",
        "studio-shared-3d-stage-visibility-receipt:2:p12:e1",
    ] {
        assert!(is_allowed_studio_crdt_root(allowed), "should allow {allowed}");
    }
    for unknown in [
        "meta",
        "body",
        "k",
        "metadata",
        "stroke:s1",
        "scene-index",
        "page-index",
        "page:p1",
        "layer-group-index",
        "studio-bg3d-bundle-unknown",
        "shared-3d-stage:x",
    ] {
        assert!(!is_allowed_studio_crdt_root(unknown), "should reject {unknown}");
        let mut b = DocBuilder::new(1);
        b.root_map(unknown, "a", Lib0Any::Bool(true));
        assert!(
            !has_valid_studio_crdt_root_schema(&b.build()),
            "schema should reject unknown root {unknown}"
        );
    }
}

#[test]
fn rejects_wrong_root_types_and_non_canonical_dynamic_root_encoding() {
    let mut wrong_map_as_array = DocBuilder::new(1);
    wrong_map_as_array.root_array_push_any("studio-pages", vec![s_any("p1")]);
    assert!(!has_valid_studio_crdt_root_schema(&wrong_map_as_array.build()));

    let mut wrong_array_as_map = DocBuilder::new(1);
    wrong_array_as_map.root_map("page-order", "k", s_any("bad"));
    assert!(!has_valid_studio_crdt_root_schema(&wrong_array_as_map.build()));

    assert_eq!(js_encode_uri_component("page-가🙂"), "page-%EA%B0%80%F0%9F%99%82");
    assert_eq!(
        js_decode_uri_component("page-%EA%B0%80%F0%9F%99%82").as_deref(),
        Some("page-가🙂")
    );
    let mut non_canon = DocBuilder::new(1);
    non_canon.root_map("studio-pages", "p1", Lib0Any::Bool(true));
    non_canon.root_map("studio-page:%701", "id", s_any("p1"));
    non_canon.root_map("studio-page:%701", "payloadVersion", i_any(1));
    non_canon.root_map("studio-page:%701", "prop:bg", s_any("#fff"));
    non_canon.root_map("studio-page:%701", "prop:bgGrad", Lib0Any::Null);
    non_canon.root_map("studio-page:%701", "prop:canvasH", i_any(800));
    assert!(!has_valid_studio_crdt_root_schema(&non_canon.build()));

    let mut bad_s3d = DocBuilder::new(1);
    bad_s3d.root_map("studio-shared-3d-stage-record:garbage", "x", Lib0Any::Bool(true));
    assert!(!has_valid_studio_crdt_root_schema(&bad_s3d.build()));
}

#[test]
fn validates_page_metadata_settings_and_hidden_base_candidates() {
    let mut b = DocBuilder::new(1);
    let root = b.add_page("page-1");
    b.root_map(&root, "prop:canvasW", i_any(1920));
    b.root_map(
        &root,
        "prop:paperSurface",
        json_to_any(&json!({ "kind": "cold-press", "seed": 42 })),
    );
    b.root_map(&root, "prop:paperGrainVisible", Lib0Any::Bool(true));
    b.root_map(&root, "prop:guideColor", s_any("#1a2b3c"));
    b.root_map(&root, "prop:guideLattice", s_any("hex"));
    b.root_map(&root, "prop:guideAxis", s_any("both"));
    b.root_map(
        &root,
        "prop:printFrames",
        json_to_any(&json!([{
            "trim": { "x": 0, "y": 0, "width": 800, "height": 1200 },
            "bleed": 24,
            "inner": { "x": 40, "y": 40, "width": 720, "height": 1120 }
        }])),
    );
    b.root_map(
        &root,
        "prop:grade",
        json_to_any(&json!({
            "brightness": 1.0, "contrast": 1.1, "saturation": 1.0,
            "hue": 0, "sepia": 0.0, "grayscale": 0.0, "vignette": 0.2
        })),
    );
    b.root_map(
        &root,
        "prop:drawingAssist",
        json_to_any(&json!({
            "version": 2,
            "perspective": { "active": false, "points": [{ "id": "vp-1", "x": 100, "y": 200 }], "eyeLevelY": 200, "lockHorizon": true },
            "isometric": { "active": false, "angleDeg": 30, "cellSize": 32, "originX": 0, "originY": 0 },
            "advanced": {
                "version": 1,
                "rulers": [{
                    "id": "r-1", "type": "concentric", "name": "원형 자",
                    "enabled": true, "visible": true,
                    "scope": { "kind": "page", "groupId": null },
                    "centerX": 400, "centerY": 400, "guideSpacing": 64,
                    "ellipse": { "ratio": 0.5, "angleDeg": 45 }
                }, {
                    "id": "r-2", "type": "curve", "name": "곡선 자",
                    "enabled": true, "visible": true,
                    "scope": { "kind": "page", "groupId": null },
                    "snapMode": "on-curve", "fixedOffset": 0,
                    "p0": { "x": 0, "y": 0 }, "p1": { "x": 10, "y": 20 },
                    "p2": { "x": 30, "y": 20 }, "p3": { "x": 40, "y": 0 }
                }],
                "activeSnapRulerId": "r-1",
                "selectedRulerId": "r-2"
            }
        })),
    );
    b.root_map(
        &root,
        "prop:drawingPractice",
        json_to_any(&json!({
            "version": 1, "attemptId": "att-1", "attemptIndex": 1,
            "purpose": "practice", "status": "active",
            "source": { "sha256": HASH_A, "width": 512, "height": 512, "mimeType": "image/png" },
            "view": {
                "mode": "overlay", "centerX": 100, "centerY": 100, "width": 200, "height": 200,
                "rotationDeg": 0, "opacity": 0.5, "grayscale": false,
                "flipX": false, "flipY": false, "visible": true, "locked": false,
                "placement": "below-artwork"
            }
        })),
    );
    let po = b.root_array_push_type("page-order", None, YjsTypeRef::Map);
    b.nested_map(po, "pageId", s_any("page-1"));
    b.nested_map(po, "active", Lib0Any::Bool(true));
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Hidden invalid `base:grade` fails even when `prop:grade` is valid
    let mut bad_base = DocBuilder::new(1);
    let root = bad_base.add_page("page-1");
    bad_base.root_map(&root, "base:grade", json_to_any(&json!({ "brightness": 99 })));
    bad_base.root_map(
        &root,
        "prop:grade",
        json_to_any(&json!({
            "brightness": 1, "contrast": 1, "saturation": 1,
            "hue": 0, "sepia": 0, "grayscale": 0, "vignette": 0
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_base.build()));
}

#[test]
fn rejects_negative_zero_and_unpaired_dimensions_in_drawing_practice() {
    let mut neg_zero = DocBuilder::new(1);
    let root = neg_zero.add_page("page-1");
    neg_zero.root_map(
        &root,
        "prop:drawingPractice",
        Lib0Any::Object(vec![
            ("version".into(), i_any(1)),
            ("attemptId".into(), s_any("att-1")),
            ("attemptIndex".into(), i_any(1)),
            ("purpose".into(), s_any("practice")),
            ("status".into(), s_any("active")),
            ("source".into(), Lib0Any::Object(vec![("sha256".into(), s_any(HASH_A))])),
            (
                "view".into(),
                Lib0Any::Object(vec![
                    ("mode".into(), s_any("overlay")),
                    ("centerX".into(), i_any(0)),
                    ("centerY".into(), i_any(0)),
                    ("width".into(), i_any(100)),
                    ("height".into(), i_any(100)),
                    ("rotationDeg".into(), f64_any(-0.0)),
                    ("opacity".into(), f64_any(0.5)),
                    ("grayscale".into(), Lib0Any::Bool(false)),
                    ("flipX".into(), Lib0Any::Bool(false)),
                    ("flipY".into(), Lib0Any::Bool(false)),
                    ("visible".into(), Lib0Any::Bool(true)),
                    ("locked".into(), Lib0Any::Bool(false)),
                    ("placement".into(), s_any("below-artwork")),
                ]),
            ),
        ]),
    );
    assert!(!has_valid_studio_crdt_root_schema(&neg_zero.build()));

    // Unpaired width without height in source rejected
    let mut unpaired = DocBuilder::new(1);
    let r2 = unpaired.add_page("page-1");
    unpaired.root_map(
        &r2,
        "prop:drawingPractice",
        json_to_any(&json!({
            "version": 1, "attemptId": "att-1", "attemptIndex": 1,
            "purpose": "practice", "status": "active",
            "source": { "sha256": HASH_A, "width": 512 },
            "view": {
                "mode": "overlay", "centerX": 0, "centerY": 0, "width": 100, "height": 100,
                "rotationDeg": 0, "opacity": 0.5, "grayscale": false,
                "flipX": false, "flipY": false, "visible": true, "locked": false,
                "placement": "below-artwork"
            }
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&unpaired.build()));
}

#[test]
fn validates_color_proof_and_layer_comps_on_page_settings() {
    let mut ok = DocBuilder::new(1);
    let root = ok.add_page("p1");
    ok.root_map(
        &root,
        "prop:colorProof",
        json_to_any(&json!({
            "version": 1,
            "sourceSpace": "srgb",
            "intent": "media-relative",
            "profile": {
                "name": "Japan Color 2001 Coated",
                "base64": "A".repeat(176),
                "sha256": "a".repeat(64),
                "embeddingAuthorized": true
            }
        })),
    );
    ok.root_map(
        &root,
        "prop:layerComps",
        json_to_any(&json!([{
            "id": "comp-1",
            "name": "선화만",
            "createdAt": 1700000000,
            "layerStates": {
                "page-root": { "layerId": "page-root", "visible": true, "opacity": 1.0 }
            },
            "groupStates": {
                "g1": { "groupId": "g1", "visible": false }
            }
        }])),
    );
    assert!(has_valid_studio_crdt_root_schema(&ok.build()));

    let mut bad_cp = DocBuilder::new(1);
    let r2 = bad_cp.add_page("p1");
    bad_cp.root_map(
        &r2,
        "prop:colorProof",
        json_to_any(&json!({
            "version": 1,
            "sourceSpace": "srgb",
            "intent": "media-relative",
            "profile": {
                "name": "Bad",
                "base64": "A".repeat(176),
                "sha256": "a".repeat(64),
                "embeddingAuthorized": false
            }
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_cp.build()));

    let mut bad_lc = DocBuilder::new(1);
    let r3 = bad_lc.add_page("p1");
    bad_lc.root_map(
        &r3,
        "prop:layerComps",
        json_to_any(&json!([{
            "id": "comp-1", "name": "dup", "createdAt": 1, "layerStates": {}
        }, {
            "id": "comp-1", "name": "dup2", "createdAt": 1, "layerStates": {}
        }])),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_lc.build()));
}

#[test]
fn rejects_invalid_canvas_widths_and_drawing_assist_invariants() {
    for bad_w in [
        i_any(0),
        i_any(99),
        i_any(4001),
        f64_any(1920.5),
        f64_any(f64::NAN),
        f64_any(f64::INFINITY),
    ] {
        let mut b = DocBuilder::new(1);
        let root = b.add_page("p1");
        b.root_map(&root, "prop:canvasW", bad_w);
        assert!(!has_valid_studio_crdt_root_schema(&b.build()));
    }

    let mut b = DocBuilder::new(1);
    let root = b.add_page("p1");
    b.root_map(
        &root,
        "prop:drawingAssist",
        json_to_any(&json!({
            "version": 1,
            "perspective": { "active": true, "points": [] },
            "isometric": { "active": true, "angleDeg": 30, "cellSize": 32, "originX": 0, "originY": 0 }
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&b.build()));

    let mut b2 = DocBuilder::new(1);
    let root2 = b2.add_page("p1");
    b2.root_map(
        &root2,
        "prop:drawingAssist",
        json_to_any(&json!({
            "version": 2,
            "perspective": { "active": false, "points": [] },
            "isometric": { "active": false, "angleDeg": 30, "cellSize": 32, "originX": 0, "originY": 0 },
            "advanced": {
                "version": 1,
                "rulers": [{
                    "id": "r-c", "type": "curve", "name": "점곡선",
                    "enabled": true, "visible": true,
                    "scope": { "kind": "page", "groupId": null },
                    "snapMode": "on-curve", "fixedOffset": 0,
                    "p0": { "x": 5, "y": 5 }, "p1": { "x": 5, "y": 5 },
                    "p2": { "x": 5, "y": 5 }, "p3": { "x": 5, "y": 5 }
                }],
                "activeSnapRulerId": null,
                "selectedRulerId": null
            }
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&b2.build()));
}

#[test]
fn page_order_rejects_missing_page_and_excessive_active_entries() {
    let mut missing = DocBuilder::new(1);
    missing.add_page("p1");
    let po = missing.root_array_push_type("page-order", None, YjsTypeRef::Map);
    missing.nested_map(po, "pageId", s_any("p-missing"));
    missing.nested_map(po, "active", Lib0Any::Bool(true));
    assert!(!has_valid_studio_crdt_root_schema(&missing.build()));

    let mut over_cap = DocBuilder::new(1);
    over_cap.add_page("p1");
    let mut prev = None;
    for _ in 0..257 {
        let oid = over_cap.root_array_push_type("page-order", prev, YjsTypeRef::Map);
        over_cap.nested_map(oid, "pageId", s_any("p1"));
        over_cap.nested_map(oid, "active", Lib0Any::Bool(true));
        prev = Some(oid);
    }
    assert!(!has_valid_studio_crdt_root_schema(&over_cap.build()));
}

#[test]
fn validates_layer_group_utf16_composite_keys_composite_path_and_byte_budget() {
    let page_id = "page-가🙂";
    let key = format!("{}:{page_id}3:g-1", page_id.encode_utf16().count());
    let parsed = parse_studio_crdt_layer_group_key(&key).expect("utf16 key");
    assert_eq!(parsed.page_id, page_id);
    assert_eq!(parsed.group_id, "g-1");
    assert!(parse_studio_crdt_layer_group_key("2:p19:page-root").is_none());

    let mut b = DocBuilder::new(1);
    b.add_page(page_id);
    let grp_root = b.add_layer_group(page_id, "g-1", "선화 폴더");
    b.root_map(
        &grp_root,
        "prop:compositePath",
        json_to_any(&json!([{ "id": "folder-1", "blendMode": "multiply", "opacity": 0.8, "clipBelow": true }])),
    );
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Hidden invalid `base:compositePath` rejected even when `prop:compositePath` is valid
    let mut bad_base_cp = DocBuilder::new(1);
    let g_cp = bad_base_cp.add_layer_group("p1", "g-1", "선화");
    bad_base_cp.root_map(&g_cp, "base:compositePath", s_any("not-an-array"));
    bad_base_cp.root_map(
        &g_cp,
        "prop:compositePath",
        json_to_any(&json!([{ "id": "f1", "blendMode": "normal", "opacity": 1, "clipBelow": false }])),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_base_cp.build()));

    let mut unset_name = DocBuilder::new(1);
    let g2 = unset_name.add_layer_group("p1", "g-1", "선화");
    unset_name.root_map(&g2, "unset:name", Lib0Any::Bool(true));
    assert!(!has_valid_studio_crdt_root_schema(&unset_name.build()));

    let mut orphan = DocBuilder::new(1);
    orphan.root_map("layer-group:2:p13:g-1", "id", s_any("g-1"));
    orphan.root_map("layer-group:2:p13:g-1", "pageId", s_any("p1"));
    orphan.root_map("layer-group:2:p13:g-1", "payloadVersion", i_any(1));
    orphan.root_map("layer-group:2:p13:g-1", "prop:name", s_any("orphan"));
    assert!(!has_valid_studio_crdt_root_schema(&orphan.build()));

    let mut big_page = DocBuilder::new(1);
    let pr = big_page.add_page("p1");
    big_page.root_map(&pr, "prop:note", s_any(&"x".repeat(8_192)));
    assert!(!has_valid_studio_crdt_root_schema(&big_page.build()));
}

#[test]
fn deletion_target_exists_accepts_materialized_entities_and_rejects_phantoms() {
    let mut b = DocBuilder::new(1);
    b.add_page("p1");
    b.add_layer_group("p1", "g1", "그룹");
    let sc = b.add_scene_header("e1", "p1", "page-root", "frame");
    b.root_map(&sc, "prop:x", i_any(0));
    b.root_map(&sc, "prop:y", i_any(0));
    b.root_map(&sc, "prop:width", i_any(100));
    b.root_map(&sc, "prop:height", i_any(100));
    b.add_basic_stroke("s1", "p1", "page-root", 1);

    let u1 = "11111111-1111-4111-8111-111111111111";
    let u2 = "22222222-2222-4222-8222-222222222222";
    let u3 = "33333333-3333-4333-8333-333333333333";
    let u4 = "44444444-4444-4444-8444-444444444444";
    b.root_map("studio-deletion-ops", u1, s_any(r#"["stroke","s1"]"#));
    b.root_map("studio-deletion-ops", u2, s_any(r#"["scene","e1"]"#));
    b.root_map("studio-deletion-ops", u3, s_any(r#"["page","p1"]"#));
    b.root_map("studio-deletion-ops", u4, s_any(r#"["group","p1","g1"]"#));
    b.root_map("studio-deletion-acks", u1, s_any(r#"["stroke","s1"]"#));
    let full = b.build();
    assert!(has_valid_studio_crdt_root_schema(&full));
    assert!(studio_crdt_deletion_target_exists_in_update(
        &full,
        &StudioCrdtDeletionTarget::Stroke("s1".into())
    ));
    assert!(studio_crdt_deletion_target_exists_in_update(
        &full,
        &StudioCrdtDeletionTarget::Scene("e1".into())
    ));
    assert!(studio_crdt_deletion_target_exists_in_update(
        &full,
        &StudioCrdtDeletionTarget::Page("p1".into())
    ));
    assert!(studio_crdt_deletion_target_exists_in_update(
        &full,
        &StudioCrdtDeletionTarget::Group {
            page_id: "p1".into(),
            id: "g1".into(),
        }
    ));
    assert!(!studio_crdt_deletion_target_exists_in_update(
        &full,
        &StudioCrdtDeletionTarget::Stroke("missing".into())
    ));

    for phantom in [
        r#"["stroke","ghost"]"#,
        r#"["scene","ghost"]"#,
        r#"["page","ghost"]"#,
        r#"["group","p1","ghost"]"#,
    ] {
        let mut pb = DocBuilder::new(2);
        pb.add_page("p1");
        pb.root_map("studio-deletion-ops", OP_UUID_1, s_any(phantom));
        assert!(
            !has_valid_studio_crdt_root_schema(&pb.build()),
            "phantom tombstone {phantom} must be rejected"
        );
    }

    // Ack without matching op rejected
    let mut orphan_ack = DocBuilder::new(2);
    orphan_ack.add_basic_stroke("s1", "p1", "page-root", 1);
    orphan_ack.root_map("studio-deletion-acks", OP_UUID_1, s_any(r#"["stroke","s1"]"#));
    assert!(!has_valid_studio_crdt_root_schema(&orphan_ack.build()));
}

#[test]
fn store_wiring_enforces_root_schema_and_work_asset_preservation() {
    let mut bad_root = DocBuilder::new(1);
    bad_root.root_map("unknown-root", "k", s_any("v"));
    let bad_bytes = bad_root.encode();
    let empty = CrdtHydrationState {
        snapshot: None,
        updates: vec![],
    };
    assert_eq!(
        validate_candidate_against_hydration(&empty, &bad_bytes, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    let corrupt = CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: bad_bytes,
            compacted_sequence: 1,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: vec![],
    };
    assert_eq!(
        validate_and_merge_hydration(&corrupt),
        Err(CrdtStoreError::StorageCorruption)
    );

    let mut valid_snap_b = DocBuilder::new(1);
    valid_snap_b.add_page("p1");
    let hydration = CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: valid_snap_b.encode(),
            compacted_sequence: 1,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: vec![],
    };
    let mut phantom_del = DocBuilder::new(2);
    phantom_del.root_map("studio-deletion-ops", OP_UUID_1, s_any(r#"["stroke","nonexistent"]"#));
    assert_eq!(
        validate_candidate_against_hydration(&hydration, &phantom_del.encode(), &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    let mut over_cap = DocBuilder::new(1);
    over_cap.add_page("p1");
    for i in 0..251 {
        let id = format!("asset-{i}");
        let r = over_cap.add_scene_header(&id, "p1", "page-root", "reference");
        over_cap.root_map(&r, "prop:elementType", s_any("image"));
        over_cap.root_map(&r, "prop:x", i_any(0));
        over_cap.root_map(&r, "prop:y", i_any(0));
        over_cap.root_map(&r, "prop:width", i_any(10));
        over_cap.root_map(&r, "prop:height", i_any(10));
        over_cap.root_map(&r, "prop:rotation", i_any(0));
    }
    let over_bytes = over_cap.encode();
    let over_parsed = decode_update_strict(&over_bytes).unwrap();
    assert!(has_valid_studio_crdt_root_schema(&over_parsed));
    assert_eq!(
        validate_candidate_against_hydration(&empty, &over_bytes, &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}

#[test]
fn read_reserved_properties_rejects_excessive_json_depth_and_entry_counts() {
    // Nested depth > 10 rejected
    let mut deep = Lib0Any::Int {
        negative: false,
        magnitude: 1,
    };
    for _ in 0..12 {
        deep = Lib0Any::Array(vec![deep]);
    }
    let mut b_deep = DocBuilder::new(1);
    let r = b_deep.add_page("p1");
    b_deep.root_map(&r, "prop:guideColor", deep);
    assert!(!has_valid_studio_crdt_root_schema(&b_deep.build()));

    // Array with > 4096 JSON entries rejected
    let huge = Lib0Any::Array(vec![i_any(0); 4_097]);
    let mut b_huge = DocBuilder::new(1);
    let r2 = b_huge.add_scene_header("f1", "p1", "page-root", "frame");
    b_huge.root_map(&r2, "prop:x", i_any(0));
    b_huge.root_map(&r2, "prop:y", i_any(0));
    b_huge.root_map(&r2, "prop:width", i_any(100));
    b_huge.root_map(&r2, "prop:height", i_any(100));
    b_huge.root_map(&r2, "prop:points", huge);
    assert!(!has_valid_studio_crdt_root_schema(&b_huge.build()));
}
