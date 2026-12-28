#![forbid(unsafe_code)]
//! BG3D 6패스 번들 형상 및 R8 텍스처 그레인 참조 단위·통합 테스트.

use std::collections::BTreeMap;

use serde_json::json;

use super::bg3d_image_edits::{
    has_valid_bg3d_image_reference_props, is_valid_bg3d_image_reference_candidate,
};
use super::bg3d_shape::STUDIO_BG3D_BUNDLE_ACTIVE_ROOT;
use super::r8_grain::{
    normalize_r8_texture_grain_source, renderer_significant_r8_grain_admission, R8GrainAdmission,
};
use super::tests::{
    any_bool, any_int, any_str, hydration_from, merge_decoded, Builder, HASH_A, HASH_B, HASH_C,
    HEX_A, HEX_B, OP_UUID,
};
use super::ymap_view::YVal;
use super::{
    check_shared3d_bg3d_r8_transition, validate_shared3d_bg3d_r8_state, Shared3dGuardError,
};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    STUDIO_BG3D_BUNDLE_REVISIONS_ROOT, STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY,
    STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY, STUDIO_DELETION_ACKS_ROOT, STUDIO_DELETION_OPS_ROOT,
};
use crate::realtime::sio::pg17_crdt_root_schema::test_builders::DocBuilder;
use crate::realtime::sio::pg17_crdt_store::{
    validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{ItemContent, Lib0Any, YjsId, YjsTypeRef};

fn bg3d_ref_any(bundle_id: &str, rev_id: &str, role: &str, element_id: &str) -> Lib0Any {
    Lib0Any::Object(vec![
        ("kind".into(), Lib0Any::String("bg3d-sixpass-bundle".into())),
        ("bundleId".into(), Lib0Any::String(bundle_id.into())),
        ("renderRevisionId".into(), Lib0Any::String(rev_id.into())),
        ("manifestHash".into(), Lib0Any::String(HASH_A.into())),
        ("role".into(), Lib0Any::String(role.into())),
        ("elementId".into(), Lib0Any::String(element_id.into())),
    ])
}

fn bg3d_revision_json(
    version: u8,
    page_id: &str,
    bundle_id: &str,
    rev_id: &str,
    parent_rev: Option<&str>,
) -> String {
    serde_json::to_string(&json!({
        "version": version,
        "pageId": page_id,
        "bundleId": bundle_id,
        "renderRevisionId": rev_id,
        "parentRevisionId": parent_rev,
        "manifestHash": HASH_A,
    }))
    .unwrap()
}

fn add_bg3d_layer(
    b: &mut Builder,
    page_id: &str,
    group_id: &str,
    bundle_id: &str,
    rev_id: &str,
    role: &str,
    element_id: &str,
) -> BTreeMap<String, YjsId> {
    let root = format!("scene-element:{element_id}");
    let mut ids = BTreeMap::new();
    b.set("scene-elements", element_id, any_bool(true));
    ids.insert("id".into(), b.set(&root, "id", any_str(element_id)));
    ids.insert("pageId".into(), b.set(&root, "pageId", any_str(page_id)));
    ids.insert("layerId".into(), b.set(&root, "layerId", any_str(group_id)));
    ids.insert("payloadVersion".into(), b.set(&root, "payloadVersion", any_int(1)));
    ids.insert("type".into(), b.set(&root, "type", any_str("reference")));
    ids.insert("deleted".into(), b.set(&root, "deleted", any_bool(false)));
    ids.insert("prop:elementType".into(), b.set(&root, "prop:elementType", any_str("image")));
    ids.insert("prop:x".into(), b.set(&root, "prop:x", any_int(0)));
    ids.insert("prop:y".into(), b.set(&root, "prop:y", any_int(0)));
    ids.insert("prop:width".into(), b.set(&root, "prop:width", any_int(100)));
    ids.insert("prop:height".into(), b.set(&root, "prop:height", any_int(100)));
    ids.insert("prop:rotation".into(), b.set(&root, "prop:rotation", any_int(0)));
    ids.insert("prop:opacity".into(), b.set(&root, "prop:opacity", any_int(1)));
    ids.insert("prop:blendMode".into(), b.set(&root, "prop:blendMode", any_str("normal")));
    let src = if role == "main-line" {
        format!("studio-opfs-cas:{HASH_A}")
    } else {
        format!("bg3d-lt-artifact://sha256/{HEX_A}")
    };
    ids.insert("prop:src".into(), b.set(&root, "prop:src", any_str(&src)));
    ids.insert("prop:bg3dLtBundleId".into(), b.set(&root, "prop:bg3dLtBundleId", any_str(bundle_id)));
    ids.insert("prop:bg3dLtRole".into(), b.set(&root, "prop:bg3dLtRole", any_str(role)));
    ids.insert(
        "prop:bg3dLtRenderMode".into(),
        b.set(&root, "prop:bg3dLtRenderMode", any_str("separated")),
    );
    ids.insert(
        "prop:bg3dLtBundleReference".into(),
        b.set(
            &root,
            "prop:bg3dLtBundleReference",
            ItemContent::Any(vec![bg3d_ref_any(bundle_id, rev_id, role, element_id)]),
        ),
    );
    ids
}

fn build_valid_bg3d_doc(version: u8) -> (Builder, BTreeMap<String, YjsId>) {
    let mut b = Builder::new(10);
    let rev_id = b.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-1"]"#,
        any_str(&bg3d_revision_json(version, "page-1", "bundle-1", "rev-1", None)),
    );
    let head_id = b.set(
        STUDIO_BG3D_BUNDLE_ACTIVE_ROOT,
        r#"["page-1","bundle-1"]"#,
        any_str("rev-1"),
    );
    let mut tracked = add_bg3d_layer(
        &mut b,
        "page-1",
        "group-1",
        "bundle-1",
        "rev-1",
        "color",
        "el-color",
    );
    add_bg3d_layer(
        &mut b,
        "page-1",
        "group-1",
        "bundle-1",
        "rev-1",
        "main-line",
        "el-main-line",
    );
    tracked.insert("rev".into(), rev_id);
    tracked.insert("head".into(), head_id);
    (b, tracked)
}

fn r8_source_any(asset_id: &str, encoded: &str, decoded: &str, channel: &str) -> Lib0Any {
    Lib0Any::Object(vec![
        ("kind".into(), Lib0Any::String("r8-texture-v1".into())),
        (
            "asset".into(),
            Lib0Any::Object(vec![
                ("assetId".into(), Lib0Any::String(asset_id.into())),
                ("encodedSha256".into(), Lib0Any::String(encoded.into())),
                ("decodedSha256".into(), Lib0Any::String(decoded.into())),
                ("byteLength".into(), Lib0Any::Int { negative: false, magnitude: 4096 }),
                ("mediaType".into(), Lib0Any::String("image/png".into())),
                ("width".into(), Lib0Any::Int { negative: false, magnitude: 256 }),
                ("height".into(), Lib0Any::Int { negative: false, magnitude: 256 }),
                ("channel".into(), Lib0Any::String(channel.into())),
                ("encoding".into(), Lib0Any::String("r8-unorm".into())),
            ]),
        ),
    ])
}

fn add_r8_stroke(
    b: &mut Builder,
    stroke_id: &str,
    payload_version: i64,
    grain_obj: Lib0Any,
) -> (YjsId, YjsId) {
    let st_id = b.set("strokes", stroke_id, ItemContent::Type(YjsTypeRef::Map));
    b.set_nested(st_id, "id", any_str(stroke_id));
    b.set_nested(st_id, "payloadVersion", any_int(payload_version));
    let bd_id = b.set_nested(
        st_id,
        "brushDynamics",
        ItemContent::Any(vec![Lib0Any::Object(vec![("grain".into(), grain_obj)])]),
    );
    (st_id, bd_id)
}

#[test]
fn bg3d_accepts_v1_v2_revisions_filter_mask_and_structured_edits() {
    for version in [1u8, 2u8] {
        let (mut b, _) = build_valid_bg3d_doc(version);
        b.set(
            "scene-element:el-color",
            "prop:filterMaskSurfaceId",
            any_str("filter-mask:v1:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
        );
        b.set("scene-element:el-color", "prop:filterMaskEnabled", any_bool(true));
        b.set(
            "scene-element:el-color",
            "prop:blurFx",
            ItemContent::Any(vec![Lib0Any::Object(vec![
                ("type".into(), Lib0Any::String("gaussian".into())),
                ("strength".into(), Lib0Any::Int { negative: false, magnitude: 50 }),
                ("radius".into(), Lib0Any::Int { negative: false, magnitude: 8 }),
                ("angle".into(), Lib0Any::Int { negative: false, magnitude: 0 }),
            ])]),
        );
        assert_eq!(validate_shared3d_bg3d_r8_state(&b.build_update()), Ok(()));
    }
}

#[test]
fn bg3d_rejects_bad_revision_version_syntax_budget_and_key_mismatch() {
    let base = bg3d_revision_json(1, "page-1", "bundle-1", "rev-1", None);
    let bad_revs = [
        "{".to_owned(),
        "x".repeat(1025),
        "{}".to_owned(),
        base.replace(r#""version":1"#, r#""version":0"#),
        base.replace(r#""version":1"#, r#""version":3"#),
        base.replace(r#""version":1"#, r#""version":"1""#),
    ];
    for raw in bad_revs {
        let mut b = Builder::new(10);
        b.set(
            STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
            r#"["page-1","bundle-1","rev-1"]"#,
            any_str(&raw),
        );
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::InvalidBg3dBundleShape)
        );
    }

    let mut mismatch = Builder::new(10);
    mismatch.set(STUDIO_BG3D_BUNDLE_REVISIONS_ROOT, "invalid-key", any_str(&base));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&mismatch.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );
}

#[test]
fn bg3d_rejects_missing_parent_cyclic_parent_and_unknown_bg3d_root() {
    let mut missing_parent = Builder::new(10);
    missing_parent.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-1"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-1", Some("missing"))),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&missing_parent.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    let mut self_cycle = Builder::new(10);
    self_cycle.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-1"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-1", Some("rev-1"))),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&self_cycle.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    let mut two_cycle = Builder::new(10);
    two_cycle.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-a"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-a", Some("rev-b"))),
    );
    two_cycle.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-b"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-b", Some("rev-a"))),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&two_cycle.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    let mut unknown = Builder::new(10);
    unknown.set("studio-bg3d-bundle-unknown", "unexpected", any_bool(true));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&unknown.build_update()),
        Err(Shared3dGuardError::UnknownBg3dRoot)
    );
}

#[test]
fn bg3d_rejects_invalid_heads_and_active_head_mismatch() {
    let mut bad_head_json = Builder::new(10);
    bad_head_json.set(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT, "{", any_str("rev-1"));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&bad_head_json.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    let mut missing_head_rev = Builder::new(10);
    missing_head_rev.set(
        STUDIO_BG3D_BUNDLE_ACTIVE_ROOT,
        r#"["page-1","bundle-1"]"#,
        any_str("missing"),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&missing_head_rev.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    // 빈 head("")는 해당 번들의 살아있는 이미지가 있으면 거부된다.
    let (mut cleared, ids) = build_valid_bg3d_doc(1);
    cleared.overwrite(ids["head"], any_str(""));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&cleared.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );
}

#[test]
fn bg3d_honors_deleted_flag_and_active_deletion_ops_with_ack_restore() {
    let mut b_del = Builder::new(10);
    b_del.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-1"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-1", None)),
    );
    b_del.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-2"]"#,
        any_str(&bg3d_revision_json(1, "page-1", "bundle-1", "rev-2", Some("rev-1"))),
    );
    b_del.set(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT, r#"["page-1","bundle-1"]"#, any_str("rev-2"));
    add_bg3d_layer(&mut b_del, "page-1", "group-1", "bundle-1", "rev-1", "color", "el-color");
    let main_ids = add_bg3d_layer(
        &mut b_del,
        "page-1",
        "group-1",
        "bundle-1",
        "rev-1",
        "main-line",
        "el-main-line",
    );
    b_del.overwrite(main_ids["deleted"], any_bool(true));
    b_del.set(STUDIO_DELETION_OPS_ROOT, OP_UUID, any_str(r#"["scene","el-color"]"#));
    assert_eq!(validate_shared3d_bg3d_r8_state(&b_del.build_update()), Ok(()));

    b_del.set(STUDIO_DELETION_ACKS_ROOT, OP_UUID, any_str(r#"["scene","el-color"]"#));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&b_del.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );
}

#[test]
fn bg3d_validates_image_props_filter_mask_candidates_and_base_prop_refs() {
    let legacy = BTreeMap::new();
    assert_eq!(has_valid_bg3d_image_reference_props("legacy", &legacy), None);
    assert_eq!(is_valid_bg3d_image_reference_candidate("unknown", &YVal::Bool(true)), None);
    assert_eq!(
        is_valid_bg3d_image_reference_candidate("bg3dLtRole", &YVal::Str("invalid".into())),
        Some(false)
    );

    let (mut bad_src, ids) = build_valid_bg3d_doc(1);
    bad_src.overwrite(ids["prop:src"], any_str(&format!("studio-opfs-cas:{HASH_A}")));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&bad_src.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );

    for (k, v) in [
        ("prop:filterMaskEnabled", any_bool(true)),
        (
            "prop:filterMaskSurfaceId",
            any_str("filter-mask:v1:AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"),
        ),
        ("prop:width", any_int(0)),
        ("prop:unexpected", any_bool(true)),
    ] {
        let (mut b, ids) = build_valid_bg3d_doc(1);
        if let Some(&orig) = ids.get(k) {
            b.overwrite(orig, v);
        } else {
            b.set("scene-element:el-color", k, v);
        }
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::InvalidBg3dBundleShape),
            "key={k}"
        );
    }

    let (mut poisoned_base, _) = build_valid_bg3d_doc(1);
    poisoned_base.set(
        "scene-element:el-color",
        "base:bg3dLtBundleReference",
        ItemContent::Any(vec![bg3d_ref_any("bundle-1", "rev-1", "color", "other-el")]),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&poisoned_base.build_update()),
        Err(Shared3dGuardError::InvalidBg3dBundleShape)
    );
}

#[test]
fn bg3d_transition_blocks_revision_mutation_losing_lww_conflict_and_role_rewrite() {
    let (base, ids) = build_valid_bg3d_doc(1);
    let base_bytes = base.encode();
    let base_upd = base.build_update();

    let mut del_rev = Builder::new(20);
    del_rev.delete(ids["rev"]);
    assert!(
        check_shared3d_bg3d_r8_transition(&base_upd, &merge_decoded(&[&base_bytes, &del_rev.encode()]))
            .is_err()
    );

    let mut losing_conflict = Builder::new(5);
    losing_conflict.set(
        STUDIO_BG3D_BUNDLE_REVISIONS_ROOT,
        r#"["page-1","bundle-1","rev-1"]"#,
        any_str(&bg3d_revision_json(2, "page-1", "bundle-1", "rev-1", None)),
    );
    assert_eq!(
        check_shared3d_bg3d_r8_transition(
            &base_upd,
            &merge_decoded(&[&base_bytes, &losing_conflict.encode()])
        ),
        Err(Shared3dGuardError::Bg3dHistoryMutation)
    );

    let mut bad_role = Builder::new(20);
    bad_role.overwrite(ids["prop:bg3dLtRole"], any_str("shadow"));
    bad_role.overwrite(
        ids["prop:bg3dLtBundleReference"],
        ItemContent::Any(vec![bg3d_ref_any("bundle-1", "rev-1", "shadow", "el-color")]),
    );
    assert_eq!(
        check_shared3d_bg3d_r8_transition(&base_upd, &merge_decoded(&[&base_bytes, &bad_role.encode()])),
        Err(Shared3dGuardError::Bg3dHistoryMutation)
    );
}

#[test]
fn r8_grain_accepts_canonical_source_on_continuation_versions_and_allows_tiles() {
    for ver in [4i64, 5, 6, 7] {
        let mut b = Builder::new(10);
        let grain = Lib0Any::Object(vec![(
            "source".into(),
            r8_source_any("grain-paper-1", HASH_A, HASH_B, "alpha"),
        )]);
        add_r8_stroke(&mut b, "st-1", ver, grain);
        assert_eq!(validate_shared3d_bg3d_r8_state(&b.build_update()), Ok(()));
    }

    let mut tile_doc = Builder::new(10);
    let tile_grain = Lib0Any::Object(vec![(
        "tile".into(),
        Lib0Any::Object(vec![
            ("kind".into(), Lib0Any::String("builtin".into())),
            ("id".into(), Lib0Any::String("pattern:canvas-weave".into())),
        ]),
    )]);
    add_r8_stroke(&mut tile_doc, "tile-1", 3, tile_grain);
    assert_eq!(validate_shared3d_bg3d_r8_state(&tile_doc.build_update()), Ok(()));

    let raw = YVal::from_any(&r8_source_any("g1", &HEX_A.to_uppercase(), HEX_B, "luminance"));
    let norm = normalize_r8_texture_grain_source(&raw).expect("normalized");
    assert_eq!(norm.asset.encoded_sha256, HASH_A);
    assert_eq!(norm.asset.decoded_sha256, HASH_B);
    let bd = YVal::from_any(&Lib0Any::Object(vec![(
        "grain".into(),
        Lib0Any::Object(vec![(
            "source".into(),
            r8_source_any("g1", &HEX_A.to_uppercase(), HASH_B, "luminance"),
        )]),
    )]));
    assert_eq!(
        renderer_significant_r8_grain_admission(&bd),
        R8GrainAdmission::Invalid
    );
}

#[test]
fn r8_grain_rejects_bad_key_order_bad_fields_and_legacy_payload_version() {
    let mut legacy = Builder::new(10);
    add_r8_stroke(
        &mut legacy,
        "st-1",
        3,
        Lib0Any::Object(vec![(
            "source".into(),
            r8_source_any("grain-1", HASH_A, HASH_B, "alpha"),
        )]),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&legacy.build_update()),
        Err(Shared3dGuardError::InvalidR8GrainReference)
    );

    let mut bad_order = Builder::new(10);
    let swapped = Lib0Any::Object(vec![
        (
            "asset".into(),
            Lib0Any::Object(vec![
                ("assetId".into(), Lib0Any::String("grain-1".into())),
                ("encodedSha256".into(), Lib0Any::String(HASH_A.into())),
                ("decodedSha256".into(), Lib0Any::String(HASH_B.into())),
                ("byteLength".into(), Lib0Any::Int { negative: false, magnitude: 1024 }),
                ("mediaType".into(), Lib0Any::String("image/png".into())),
                ("width".into(), Lib0Any::Int { negative: false, magnitude: 64 }),
                ("height".into(), Lib0Any::Int { negative: false, magnitude: 64 }),
                ("channel".into(), Lib0Any::String("alpha".into())),
                ("encoding".into(), Lib0Any::String("r8-unorm".into())),
            ]),
        ),
        ("kind".into(), Lib0Any::String("r8-texture-v1".into())),
    ]);
    add_r8_stroke(
        &mut bad_order,
        "st-1",
        4,
        Lib0Any::Object(vec![("source".into(), swapped)]),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&bad_order.build_update()),
        Err(Shared3dGuardError::InvalidR8GrainReference)
    );

    for (aid, enc) in [("__proto__", HASH_A), ("grain-1", "sha256:short")] {
        let mut b = Builder::new(10);
        let g = Lib0Any::Object(vec![("source".into(), r8_source_any(aid, enc, HASH_B, "alpha"))]);
        add_r8_stroke(&mut b, "st-1", 4, g);
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::InvalidR8GrainReference)
        );
    }
}

#[test]
fn r8_grain_detects_intra_doc_conflict_and_blocks_before_after_mutation() {
    let mut same_ok = Builder::new(10);
    let src_a = r8_source_any("grain-1", HASH_A, HASH_B, "alpha");
    add_r8_stroke(
        &mut same_ok,
        "st-1",
        4,
        Lib0Any::Object(vec![("source".into(), src_a.clone())]),
    );
    add_r8_stroke(
        &mut same_ok,
        "st-2",
        4,
        Lib0Any::Object(vec![("source".into(), src_a.clone())]),
    );
    assert_eq!(validate_shared3d_bg3d_r8_state(&same_ok.build_update()), Ok(()));

    let mut conflict = Builder::new(10);
    add_r8_stroke(
        &mut conflict,
        "st-1",
        4,
        Lib0Any::Object(vec![("source".into(), src_a.clone())]),
    );
    add_r8_stroke(
        &mut conflict,
        "st-2",
        4,
        Lib0Any::Object(vec![(
            "source".into(),
            r8_source_any("grain-1", HASH_A, HASH_C, "alpha"),
        )]),
    );
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&conflict.build_update()),
        Err(Shared3dGuardError::R8GrainAssetConflict)
    );

    let mut before = Builder::new(10);
    let (st_id, bd_id) = add_r8_stroke(
        &mut before,
        "st-1",
        4,
        Lib0Any::Object(vec![("source".into(), src_a)]),
    );
    let before_bytes = before.encode();
    let before_upd = before.build_update();

    let mut mutate = Builder::new(20);
    mutate.overwrite(
        bd_id,
        ItemContent::Any(vec![Lib0Any::Object(vec![(
            "grain".into(),
            Lib0Any::Object(vec![(
                "source".into(),
                r8_source_any("grain-2", HASH_B, HASH_C, "alpha"),
            )]),
        )])]),
    );
    assert_eq!(
        check_shared3d_bg3d_r8_transition(&before_upd, &merge_decoded(&[&before_bytes, &mutate.encode()])),
        Err(Shared3dGuardError::R8GrainMutation)
    );

    let mut del_stroke = Builder::new(20);
    del_stroke.delete(st_id);
    assert_eq!(
        check_shared3d_bg3d_r8_transition(
            &before_upd,
            &merge_decoded(&[&before_bytes, &del_stroke.encode()])
        ),
        Err(Shared3dGuardError::R8GrainMutation)
    );
}

#[test]
fn r8_grain_rejects_wrong_type_strokes_root_and_over_250_assets() {
    let mut wrong_type = Builder::new(10);
    wrong_type.push_array("strokes", any_str("bad"));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&wrong_type.build_update()),
        Err(Shared3dGuardError::InvalidR8GrainReference)
    );

    let mut over_cap = Builder::new(10);
    for i in 0..251 {
        let src = r8_source_any(&format!("grain-{i}"), HASH_A, HASH_B, "alpha");
        add_r8_stroke(
            &mut over_cap,
            &format!("st-{i}"),
            4,
            Lib0Any::Object(vec![("source".into(), src)]),
        );
    }
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&over_cap.build_update()),
        Err(Shared3dGuardError::InvalidR8GrainReference)
    );
}

#[test]
fn bg3d_and_r8_end_to_end_pg17_store_integration() {
    let (bg_base, _) = build_valid_bg3d_doc(2);
    let bg_hyd = hydration_from(bg_base.encode(), vec![]);
    let caps = vec![
        STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY.to_owned(),
        STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY.to_owned(),
    ];
    assert!(validate_and_merge_hydration(&bg_hyd).is_ok());
    let mut bad_unknown = Builder::new(20);
    bad_unknown.set("studio-bg3d-bundle-rogue", "k", any_str("v"));
    assert_eq!(
        validate_candidate_against_hydration(&bg_hyd, &bad_unknown.encode(), &caps, "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );

    let mut r8_base = DocBuilder::new(10);
    let st1 = r8_base.add_basic_stroke("st-1", "page-1", "layer-1", 4);
    r8_base.nested_map(
        st1,
        "brushDynamics",
        Lib0Any::Object(vec![(
            "grain".into(),
            Lib0Any::Object(vec![(
                "source".into(),
                r8_source_any("grain-1", HASH_A, HASH_B, "alpha"),
            )]),
        )]),
    );
    let r8_hyd = hydration_from(r8_base.encode(), vec![]);
    assert!(validate_and_merge_hydration(&r8_hyd).is_ok());

    let mut r8_conflict = DocBuilder::new(20);
    let st2 = r8_conflict.add_basic_stroke("st-2", "page-1", "layer-1", 4);
    r8_conflict.nested_map(
        st2,
        "brushDynamics",
        Lib0Any::Object(vec![(
            "grain".into(),
            Lib0Any::Object(vec![(
                "source".into(),
                r8_source_any("grain-1", HASH_A, HASH_C, "alpha"),
            )]),
        )]),
    );
    assert_eq!(
        validate_candidate_against_hydration(&r8_hyd, &r8_conflict.encode(), &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
}
