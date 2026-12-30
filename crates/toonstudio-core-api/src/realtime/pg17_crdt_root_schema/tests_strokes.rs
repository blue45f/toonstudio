#![forbid(unsafe_code)]
//! 획(`strokes`, `stroke-order`) · 페인트 계약 · 브러시 프로그램 · 레거시 안료 아카이브 ·
//! R8 질감 · 잉크 입력 v2 · 지우개 · 동시 재부모화 단위 테스트.

use serde_json::json;

use crate::realtime::yjs_protocol_v1::{
    ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, Lib0Any, YjsId, YjsItem,
    YjsStruct, YjsTypeRef, YjsUpdate,
};

use super::doc_model::MaterializedDoc;
use super::has_valid_studio_crdt_root_schema;
use super::test_builders::{f64_any, i_any, json_to_any, s_any, DocBuilder, HASH_A, HASH_B};

fn ink_input_v2_json() -> serde_json::Value {
    json!({
        "kind": "studio-ink-input-contract",
        "version": 2,
        "transport": "pointer-events-level-3-v1",
        "authoritativeSamples": "coalesced-or-dispatched-v1",
        "predictedSamples": "preview-only-never-persisted-v1",
        "privacy": "no-device-identifier-v1",
        "pointerType": "pen",
        "pressureSource": "device-or-browser",
        "channels": {
            "position": "studio-document-px",
            "pressure": "normalized-0-1",
            "tilt": "pointer-event-degrees-or-neutral",
            "altitudeAngle": "pointer-event-radians-0-pi-over-2-or-neutral",
            "azimuthAngle": "pointer-event-radians-0-2pi-or-neutral",
            "twist": "pointer-event-degrees-0-360-or-neutral",
            "contactGeometry": "pointer-event-css-px-or-neutral",
            "speed": "client-css-px-per-ms-derived",
            "tangentialPressure": "normalized-minus1-to1-or-neutral",
            "timestamps": "authoritative-gesture-relative-ms-v1"
        }
    })
}

fn canonical_material_v1(pigment: &str) -> serde_json::Value {
    json!({
        "version": 1,
        "seed": 7,
        "tuning": {
            "size": 12, "opacity": 1, "flow": 0.8, "spacing": 0.1,
            "stabilization": 0.2, "surfaceTooth": 0.3, "friction": 0.2,
            "absorbency": 0.4, "granulation": 0.1, "edgeDarkening": 0.1,
            "pickup": 0.2, "reservoir": 0.5, "wetness": 0.3, "diffusion": 0.2,
            "advection": 0.1, "evaporation": 0.2, "viscosity": 0.5, "plasticity": 0.3,
            "gravity": 0, "bristleStrands": 16, "bristleIterations": 2,
            "particleCount": 64, "reactionRate": 0.2, "patternDensity": 0.5,
            "patternScale": 1, "patternJitter": 0.1, "relief": 0.2, "gloss": 0.1,
            "primaryColor": "#112233", "secondaryColor": "#abcdef"
        },
        "slots": {
            "input": "input-pen", "motion": "motion-smooth", "carrier": "carrier-oil",
            "tip": "tip-round", "surface": "surface-canvas", "deposition": "dep-thick",
            "pickup": "pickup-mix", "pigment": pigment, "pattern": "pat-none",
            "output": "out-rgba", "physics": ["phys-bristle"], "finish": ["fin-matte"]
        },
        "input": {
            "predictionPreviewOnly": true, "palmRejection": true, "hoverPreview": true,
            "tiltEnabled": true, "audioFeedback": false, "hapticFeedback": false,
            "pressureOnset": 0.05, "pressureSaturation": 0.95, "pressureGamma": 1.0,
            "pressureHysteresis": 0.02, "tiltDeadZoneDeg": 5, "tiltSmoothing": 0.2,
            "twistSmoothing": 0.2, "transport": "auto", "touchPolicy": "pen-only", "film": "glass"
        }
    })
}

#[test]
fn accepts_brush_erase_marker_and_rejects_top_level_paint_model_on_eraser() {
    let make = |extensions: serde_json::Value, version: i64| {
        let mut b = DocBuilder::new(1);
        let st = b.root_map_type("strokes", "erase", YjsTypeRef::Map);
        b.nested_map(st, "id", s_any("erase"));
        b.nested_map(st, "pageId", s_any("page"));
        b.nested_map(st, "layerId", s_any("page-root"));
        b.nested_map(st, "status", s_any("finalized"));
        b.nested_map(st, "deleted", Lib0Any::Bool(false));
        b.nested_map(st, "payloadVersion", i_any(version));
        b.nested_map(st, "type", s_any("draw"));
        b.nested_map(st, "kind", s_any("freehand"));
        b.nested_map(st, "mode", s_any("eraser"));
        b.nested_map(st, "brush", s_any("watercolor"));
        b.nested_map(st, "stroke", s_any("#123456"));
        b.nested_map(st, "strokeWidth", i_any(12));
        b.nested_map(st, "extensions", json_to_any(&extensions));
        for (k, vals) in [
            ("points", &[1.0, 2.0, 10.0, 20.0][..]),
            ("pressures", &[0.3, 0.8][..]),
            ("tiltXs", &[10.0, 12.0][..]),
            ("tiltYs", &[-5.0, -8.0][..]),
            ("twists", &[30.0, 60.0][..]),
            ("speeds", &[0.0, 1.5][..]),
            ("tangentialPressures", &[-0.2, 0.3][..]),
        ] {
            let a = b.nested_map_type(st, k, YjsTypeRef::Array);
            b.nested_array_nums(a, vals);
        }
        let ord = b.root_array_push_type("stroke-order", None, YjsTypeRef::Map);
        b.nested_map(ord, "strokeId", s_any("erase"));
        b.nested_map(ord, "pageId", s_any("page"));
        b.nested_map(ord, "layerId", s_any("page-root"));
        b.nested_map(ord, "active", Lib0Any::Bool(true));
        b.build()
    };

    assert!(has_valid_studio_crdt_root_schema(&make(
        json!({ "eraseWithBrush": { "version": 1, "paintModel": "bounded-flow-v2" } }),
        1
    )));
    assert!(has_valid_studio_crdt_root_schema(&make(
        json!({ "colorizeMaskEnabled": false, "eraseWithBrush": { "version": 1 } }),
        7
    )));
    assert!(!has_valid_studio_crdt_root_schema(&make(
        json!({ "paintModel": "bounded-flow-v2", "eraseWithBrush": { "version": 1 } }),
        1
    )));
}

#[test]
fn enforces_layered_flow_and_bounded_flow_paint_contracts_and_symmetry() {
    // Valid layered-flow-v1 on gpen--causal-round (only allowed `--` lane on layered-flow-v1)
    let mut b_ok = DocBuilder::new(1);
    let st = b_ok.add_basic_stroke("s1", "p1", "page-root", 2);
    b_ok.nested_map(st, "brush", s_any("gpen--causal-round"));
    b_ok.nested_map(st, "sampleSpacing", f64_any(0.5));
    b_ok.nested_map(
        st,
        "extensions",
        json_to_any(&json!({ "paintModel": "layered-flow-v1" })),
    );
    assert!(has_valid_studio_crdt_root_schema(&b_ok.build()));

    // Unknown `--` engine lane fails closed on layered-flow-v1
    let mut b_bad_lane = DocBuilder::new(1);
    let st2 = b_bad_lane.add_basic_stroke("s1", "p1", "page-root", 2);
    b_bad_lane.nested_map(st2, "brush", s_any("oil--tube-extrude"));
    b_bad_lane.nested_map(st2, "sampleSpacing", f64_any(0.5));
    b_bad_lane.nested_map(
        st2,
        "extensions",
        json_to_any(&json!({ "paintModel": "layered-flow-v1" })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&b_bad_lane.build()));

    // Non-identity symmetry rejected on layered-flow-v1
    let mut b_bad_sym = DocBuilder::new(1);
    let st3 = b_bad_sym.add_basic_stroke("s1", "p1", "page-root", 2);
    b_bad_sym.nested_map(st3, "brush", s_any("pen"));
    b_bad_sym.nested_map(st3, "sampleSpacing", f64_any(0.5));
    b_bad_sym.nested_map(
        st3,
        "symmetry",
        json_to_any(&json!({ "type": "vertical", "centerX": 100, "centerY": 100 })),
    );
    b_bad_sym.nested_map(
        st3,
        "extensions",
        json_to_any(&json!({ "paintModel": "layered-flow-v1" })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&b_bad_sym.build()));

    // Valid bounded-flow-v2 with radial symmetry + dynamic brush + v4 segmented causal deposit
    let mut b_bf = DocBuilder::new(1);
    let st4 = b_bf.add_basic_stroke("s1", "p1", "page-root", 4);
    b_bf.nested_map(st4, "brush", s_any("oil-pastel--wgm-mix"));
    b_bf.nested_map(st4, "sampleSpacing", f64_any(0.25));
    b_bf.nested_map(
        st4,
        "brushDynamics",
        json_to_any(&json!({ "depositPipeline": "causal-deposit-v3-segmented", "minimumDiameterRatio": 0.2 })),
    );
    b_bf.nested_map(
        st4,
        "symmetry",
        json_to_any(&json!({ "type": "radial", "centerX": 100, "centerY": 100, "radialCount": 6 })),
    );
    b_bf.nested_map(
        st4,
        "extensions",
        json_to_any(&json!({
            "paintModel": "bounded-flow-v2",
            "materialPressureModel": "canonical-material-v1",
            "materialMinimumDiameterRatio": 0.2
        })),
    );
    assert!(has_valid_studio_crdt_root_schema(&b_bf.build()));

    // causal-deposit-v4-taper-spacing rejected on v4, accepted on v5
    let mut b_taper_v4 = DocBuilder::new(1);
    let st5 = b_taper_v4.add_basic_stroke("s1", "p1", "page-root", 4);
    b_taper_v4.nested_map(
        st5,
        "brushDynamics",
        json_to_any(&json!({ "depositPipeline": "causal-deposit-v4-taper-spacing" })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&b_taper_v4.build()));

    let mut b_taper_v5 = DocBuilder::new(1);
    let st6 = b_taper_v5.add_basic_stroke("s1", "p1", "page-root", 5);
    b_taper_v5.nested_map(
        st6,
        "brushDynamics",
        json_to_any(&json!({ "depositPipeline": "causal-deposit-v4-taper-spacing" })),
    );
    assert!(has_valid_studio_crdt_root_schema(&b_taper_v5.build()));
}

#[test]
fn validates_r8_grain_canonical_form_and_allows_inline_grain_tiles_on_v3() {
    // Grain tile (builtin) passes on v3 without R8 source
    let mut tile_b = DocBuilder::new(1);
    let st = tile_b.add_basic_stroke("tile", "p1", "page-root", 3);
    tile_b.nested_map(
        st,
        "brushDynamics",
        json_to_any(&json!({ "grain": { "tile": { "kind": "builtin", "id": "pattern:canvas-weave" } } })),
    );
    assert!(has_valid_studio_crdt_root_schema(&tile_b.build()));

    // Canonical R8 grain source in exact field order passes on v4, fails on v3
    let r8_canonical = Lib0Any::Object(vec![(
        "grain".into(),
        Lib0Any::Object(vec![(
            "source".into(),
            Lib0Any::Object(vec![
                ("kind".into(), s_any("r8-texture-v1")),
                (
                    "asset".into(),
                    Lib0Any::Object(vec![
                        ("assetId".into(), s_any("grain-1")),
                        ("encodedSha256".into(), s_any(HASH_A)),
                        ("decodedSha256".into(), s_any(HASH_B)),
                        ("byteLength".into(), i_any(4096)),
                        ("mediaType".into(), s_any("image/png")),
                        ("width".into(), i_any(128)),
                        ("height".into(), i_any(128)),
                        ("channel".into(), s_any("luminance")),
                        ("encoding".into(), s_any("r8-unorm")),
                    ]),
                ),
            ]),
        )]),
    )]);
    let mut r8_v4 = DocBuilder::new(1);
    let st4 = r8_v4.add_basic_stroke("s4", "p1", "page-root", 4);
    r8_v4.nested_map(st4, "brushDynamics", r8_canonical.clone());
    assert!(has_valid_studio_crdt_root_schema(&r8_v4.build()));

    let mut r8_v3 = DocBuilder::new(1);
    let st3 = r8_v3.add_basic_stroke("s3", "p1", "page-root", 3);
    r8_v3.nested_map(st3, "brushDynamics", r8_canonical);
    assert!(!has_valid_studio_crdt_root_schema(&r8_v3.build()));

    // Non-canonical field order in R8 source fails
    let r8_reordered = Lib0Any::Object(vec![(
        "grain".into(),
        Lib0Any::Object(vec![(
            "source".into(),
            Lib0Any::Object(vec![
                (
                    "asset".into(),
                    Lib0Any::Object(vec![
                        ("assetId".into(), s_any("grain-1")),
                        ("encodedSha256".into(), s_any(HASH_A)),
                        ("decodedSha256".into(), s_any(HASH_B)),
                        ("byteLength".into(), i_any(4096)),
                        ("mediaType".into(), s_any("image/png")),
                        ("width".into(), i_any(128)),
                        ("height".into(), i_any(128)),
                        ("channel".into(), s_any("luminance")),
                        ("encoding".into(), s_any("r8-unorm")),
                    ]),
                ),
                ("kind".into(), s_any("r8-texture-v1")),
            ]),
        )]),
    )]);
    let mut r8_bad = DocBuilder::new(1);
    let st_bad = r8_bad.add_basic_stroke("sb", "p1", "page-root", 4);
    r8_bad.nested_map(st_bad, "brushDynamics", r8_reordered);
    assert!(!has_valid_studio_crdt_root_schema(&r8_bad.build()));
}

#[test]
fn validates_ink_input_v2_extended_channels_and_monotonic_time_offsets() {
    let mut ok = DocBuilder::new(1);
    let st = ok.add_basic_stroke("s1", "p1", "page-root", 4);
    ok.nested_map(st, "fillRule", s_any("evenodd"));
    ok.nested_map(
        st,
        "extensions",
        json_to_any(&json!({ "inkInput": ink_input_v2_json() })),
    );
    for (key, vals) in [
        ("altitudeAngles", &[0.5, 1.0][..]),
        ("azimuthAngles", &[0.0, std::f64::consts::PI][..]),
        ("contactWidths", &[1.0, 2.0][..]),
        ("contactHeights", &[1.0, 2.0][..]),
        ("sampleTimeOffsets", &[0.0, 16.0][..]),
    ] {
        let a = ok.nested_map_type(st, key, YjsTypeRef::Array);
        ok.nested_array_nums(a, vals);
    }
    assert!(has_valid_studio_crdt_root_schema(&ok.build()));

    // Missing extended ink arrays fails when inkInput v2 is present
    let mut missing = DocBuilder::new(1);
    let st_m = missing.add_basic_stroke("s1", "p1", "page-root", 4);
    missing.nested_map(
        st_m,
        "extensions",
        json_to_any(&json!({ "inkInput": ink_input_v2_json() })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&missing.build()));

    // Non-monotonic sampleTimeOffsets or non-zero first offset rejected
    let mut bad_time = DocBuilder::new(1);
    let st_t = bad_time.add_basic_stroke("s1", "p1", "page-root", 4);
    bad_time.nested_map(
        st_t,
        "extensions",
        json_to_any(&json!({ "inkInput": ink_input_v2_json() })),
    );
    for (key, vals) in [
        ("altitudeAngles", &[0.5, 1.0][..]),
        ("azimuthAngles", &[0.0, std::f64::consts::PI][..]),
        ("contactWidths", &[1.0, 2.0][..]),
        ("contactHeights", &[1.0, 2.0][..]),
        ("sampleTimeOffsets", &[0.0, 10.0][..]),
    ] {
        let a = bad_time.nested_map_type(st_t, key, YjsTypeRef::Array);
        let override_vals = if key == "sampleTimeOffsets" {
            &[5.0, 10.0][..]
        } else {
            vals
        };
        bad_time.nested_array_nums(a, override_vals);
    }
    assert!(!has_valid_studio_crdt_root_schema(&bad_time.build()));

    // fillRule != "evenodd" rejected
    let mut bad_fr = DocBuilder::new(1);
    let st_f = bad_fr.add_basic_stroke("s1", "p1", "page-root", 1);
    bad_fr.nested_map(st_f, "fillRule", s_any("nonzero"));
    assert!(!has_valid_studio_crdt_root_schema(&bad_fr.build()));
}

#[test]
fn validates_v6_brush_programs_and_v7_legacy_pigment_archive_and_linked_3d() {
    // v6 requires brushEnginePrograms
    let mut v6_missing = DocBuilder::new(1);
    v6_missing.add_basic_stroke("s1", "p1", "page-root", 6);
    assert!(!has_valid_studio_crdt_root_schema(&v6_missing.build()));

    let mut v6_ok = DocBuilder::new(1);
    let st6 = v6_ok.add_basic_stroke("s1", "p1", "page-root", 6);
    v6_ok.nested_map(
        st6,
        "extensions",
        json_to_any(&json!({
            "brushEnginePrograms": {
                "version": 1,
                "oil": { "bristlePhysics": true, "bristleLoadDynamics": true, "impastoRelief": false },
                "material": canonical_material_v1("pigment-kubelka")
            }
        })),
    );
    assert!(has_valid_studio_crdt_root_schema(&v6_ok.build()));

    // v7 legacyPigmentArchive with mixbox + hidden: true + omitted mode/kind/non-points arrays
    let mut v7_arch = DocBuilder::new(1);
    let st7 = v7_arch.root_map_type("strokes", "arch-1", YjsTypeRef::Map);
    v7_arch.nested_map(st7, "id", s_any("arch-1"));
    v7_arch.nested_map(st7, "pageId", s_any("p1"));
    v7_arch.nested_map(st7, "layerId", s_any("page-root"));
    v7_arch.nested_map(st7, "status", s_any("finalized"));
    v7_arch.nested_map(st7, "payloadVersion", i_any(7));
    v7_arch.nested_map(st7, "type", s_any("draw"));
    v7_arch.nested_map(st7, "stroke", s_any("#123456"));
    v7_arch.nested_map(st7, "strokeWidth", i_any(5));
    v7_arch.nested_map(
        st7,
        "extensions",
        json_to_any(&json!({
            "hidden": true,
            "legacyPigmentArchive": { "version": 1, "sourceElementId": "orig-1", "sourceIndex": 0 },
            "brushEnginePrograms": { "version": 1, "material": canonical_material_v1("pigment-mixbox") },
            "linked3dCorrection": {
                "kind": "toonstudio.linked-3d-correction",
                "version": 1,
                "bundleId": "bundle-1",
                "pass": "line",
                "sourcePassRevision": 1,
                "sourceHash": HASH_A,
                "baseGeometryHash": HASH_A,
                "topologyHash": HASH_A,
                "objectIdentityHash": HASH_A,
                "basePassRootHash": HASH_A
            }
        })),
    );
    let pts = v7_arch.nested_map_type(st7, "points", YjsTypeRef::Array);
    v7_arch.nested_array_nums(pts, &[0.0, 0.0, 10.0, 10.0]);
    assert!(has_valid_studio_crdt_root_schema(&v7_arch.build()));
}

#[test]
fn stroke_order_enforces_active_caps_and_concurrent_reparent_winning_coordinates() {
    // Concurrent reparent: two active entries, one matching winning (p1, layer-b), one stale (p1, layer-a)
    let mut b = DocBuilder::new(1);
    b.add_basic_stroke("s1", "p1", "layer-b", 1);
    let o1 = b.root_array_push_type("stroke-order", None, YjsTypeRef::Map);
    b.nested_map(o1, "strokeId", s_any("s1"));
    b.nested_map(o1, "pageId", s_any("p1"));
    b.nested_map(o1, "layerId", s_any("layer-a"));
    b.nested_map(o1, "active", Lib0Any::Bool(true));
    let o2 = b.root_array_push_type("stroke-order", Some(o1), YjsTypeRef::Map);
    b.nested_map(o2, "strokeId", s_any("s1"));
    b.nested_map(o2, "pageId", s_any("p1"));
    b.nested_map(o2, "layerId", s_any("layer-b"));
    b.nested_map(o2, "active", Lib0Any::Bool(true));
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Neither active entry matches winning coordinate -> rejected
    let mut mismatch = DocBuilder::new(1);
    mismatch.add_basic_stroke("s1", "p1", "layer-c", 1);
    let om = mismatch.root_array_push_type("stroke-order", None, YjsTypeRef::Map);
    mismatch.nested_map(om, "strokeId", s_any("s1"));
    mismatch.nested_map(om, "pageId", s_any("p1"));
    mismatch.nested_map(om, "layerId", s_any("layer-a"));
    mismatch.nested_map(om, "active", Lib0Any::Bool(true));
    assert!(!has_valid_studio_crdt_root_schema(&mismatch.build()));

    // Active order entries > 256 for same stroke -> rejected
    let mut over_active = DocBuilder::new(1);
    over_active.add_basic_stroke("s1", "p1", "page-root", 1);
    let mut prev = None;
    for _ in 0..257 {
        let oid = over_active.root_array_push_type("stroke-order", prev, YjsTypeRef::Map);
        over_active.nested_map(oid, "strokeId", s_any("s1"));
        over_active.nested_map(oid, "pageId", s_any("p1"));
        over_active.nested_map(oid, "layerId", s_any("page-root"));
        over_active.nested_map(oid, "active", Lib0Any::Bool(true));
        prev = Some(oid);
    }
    assert!(!has_valid_studio_crdt_root_schema(&over_active.build()));
}

#[test]
fn rejects_stroke_sample_mismatch_azimuth_tau_and_metadata_over_16kib() {
    // 1. Sample array length mismatch (points has 2 pairs, pressures has 1)
    let mut mismatch = DocBuilder::new(1);
    let st = mismatch.root_map_type("strokes", "s-mm", YjsTypeRef::Map);
    mismatch.nested_map(st, "id", s_any("s-mm"));
    mismatch.nested_map(st, "pageId", s_any("p1"));
    mismatch.nested_map(st, "layerId", s_any("page-root"));
    mismatch.nested_map(st, "status", s_any("finalized"));
    mismatch.nested_map(st, "payloadVersion", i_any(1));
    mismatch.nested_map(st, "type", s_any("draw"));
    mismatch.nested_map(st, "kind", s_any("freehand"));
    mismatch.nested_map(st, "mode", s_any("pen"));
    mismatch.nested_map(st, "stroke", s_any("#000000"));
    mismatch.nested_map(st, "strokeWidth", i_any(4));
    for (k, vals) in [
        ("points", &[0.0, 0.0, 10.0, 10.0][..]),
        ("pressures", &[0.5][..]),
        ("tiltXs", &[0.0, 0.0][..]),
        ("tiltYs", &[0.0, 0.0][..]),
        ("twists", &[0.0, 0.0][..]),
        ("speeds", &[0.0, 1.0][..]),
        ("tangentialPressures", &[0.0, 0.0][..]),
    ] {
        let a = mismatch.nested_map_type(st, k, YjsTypeRef::Array);
        mismatch.nested_array_nums(a, vals);
    }
    assert!(!has_valid_studio_crdt_root_schema(&mismatch.build()));

    // 2. azimuthAngles == TAU fails strict `< TAU` check
    let mut tau_bad = DocBuilder::new(1);
    let st2 = tau_bad.add_basic_stroke("s-tau", "p1", "page-root", 4);
    tau_bad.nested_map(st2, "extensions", json_to_any(&json!({ "inkInput": ink_input_v2_json() })));
    for (k, vals) in [
        ("altitudeAngles", &[0.5, 1.0][..]),
        ("azimuthAngles", &[0.0, std::f64::consts::TAU][..]),
        ("contactWidths", &[1.0, 1.0][..]),
        ("contactHeights", &[1.0, 1.0][..]),
        ("sampleTimeOffsets", &[0.0, 8.0][..]),
    ] {
        let a = tau_bad.nested_map_type(st2, k, YjsTypeRef::Array);
        tau_bad.nested_array_nums(a, vals);
    }
    assert!(!has_valid_studio_crdt_root_schema(&tau_bad.build()));

    // 3. Stroke metadata > 16 KiB rejected
    let mut big_meta = DocBuilder::new(1);
    let st3 = big_meta.add_basic_stroke("s-big-meta", "p1", "page-root", 1);
    big_meta.nested_map(
        st3,
        "extensions",
        json_to_any(&json!({ "blob": "a".repeat(16_400) })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&big_meta.build()));
}

#[test]
fn validates_ink_input_v1_and_v6_material_v2_runtime_bindings() {
    let mut v1_ok = DocBuilder::new(1);
    let st1 = v1_ok.add_basic_stroke("s-ink1", "p1", "page-root", 3);
    v1_ok.nested_map(
        st1,
        "extensions",
        json_to_any(&json!({
            "inkInput": {
                "kind": "studio-ink-input-contract",
                "version": 1,
                "transport": "pointer-events-level-3-v1",
                "authoritativeSamples": "coalesced-or-dispatched-v1",
                "predictedSamples": "preview-only-never-persisted-v1",
                "privacy": "no-device-identifier-v1",
                "pointerType": "pen",
                "pressureSource": "device-or-browser",
                "channels": {
                    "position": "studio-document-px",
                    "pressure": "normalized-0-1",
                    "orientation": "pointer-event-degrees-or-neutral",
                    "speed": "client-css-px-per-ms-derived",
                    "tangentialPressure": "normalized-minus1-to1-or-neutral",
                    "timestamps": "not-persisted-v1"
                }
            }
        })),
    );
    assert!(has_valid_studio_crdt_root_schema(&v1_ok.build()));

    // v6 canonical material v2 with runtime bindings accepted
    let mut mat2 = canonical_material_v1("pigment-kubelka");
    mat2["version"] = json!(2);
    mat2["runtime"] = json!({
        "version": 1,
        "fallbackPolicy": "none",
        "licenseProfile": "permissive-only",
        "bindings": [{
            "providerId": "toonstudio-cpu",
            "version": "1.0.0",
            "license": "MIT",
            "rights": "permissive",
            "execution": "native",
            "nodeIds": ["input-pen"]
        }]
    });
    let mut v6_v2 = DocBuilder::new(1);
    let st2 = v6_v2.add_basic_stroke("s-mat2", "p1", "page-root", 6);
    v6_v2.nested_map(
        st2,
        "extensions",
        json_to_any(&json!({ "brushEnginePrograms": { "version": 1, "material": mat2 } })),
    );
    assert!(has_valid_studio_crdt_root_schema(&v6_v2.build()));

    // Non-canonical extra key inside runtime bindings rejected
    let mut bad_rt = mat2.clone();
    bad_rt["runtime"]["rogueField"] = json!(1);
    let mut v6_bad = DocBuilder::new(1);
    let st3 = v6_bad.add_basic_stroke("s-mat2-bad", "p1", "page-root", 6);
    v6_bad.nested_map(
        st3,
        "extensions",
        json_to_any(&json!({ "brushEnginePrograms": { "version": 1, "material": bad_rt } })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&v6_bad.build()));
}

#[test]
fn yata_materializer_handles_concurrent_lww_map_and_partial_array_deletes() {
    // Concurrent map write on same key: higher client ID (20) wins over client 10
    let upd = YjsUpdate {
        clients: vec![
            ClientStructBlock {
                client: 10,
                structs: vec![
                    YjsStruct::Item(YjsItem {
                        id: YjsId { client: 10, clock: 0 },
                        origin: None,
                        right_origin: None,
                        parent: Some(ItemParent::YKey("studio-pages".into())),
                        parent_sub: Some("p1".into()),
                        has_parent_sub_bit: true,
                        content: ItemContent::Any(vec![Lib0Any::Bool(false)]),
                    }),
                    YjsStruct::Item(YjsItem {
                        id: YjsId { client: 10, clock: 1 },
                        origin: None,
                        right_origin: None,
                        parent: Some(ItemParent::YKey("page-order".into())),
                        parent_sub: None,
                        has_parent_sub_bit: false,
                        content: ItemContent::Any(vec![i_any(1), i_any(2), i_any(3)]),
                    }),
                ],
            },
            ClientStructBlock {
                client: 20,
                structs: vec![YjsStruct::Item(YjsItem {
                    id: YjsId { client: 20, clock: 0 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("studio-pages".into())),
                    parent_sub: Some("p1".into()),
                    has_parent_sub_bit: true,
                    content: ItemContent::Any(vec![Lib0Any::Bool(true)]),
                })],
            },
        ],
        delete_set: DeleteSet {
            // Delete middle element (clock 2) of the 3-item array at (10, 1..4)
            clients: vec![(10, vec![DeleteRange { clock: 2, len: 1 }])],
        },
    };
    let doc = MaterializedDoc::from_update(&upd).expect("materialize");
    let pages = doc.get_map_root("studio-pages").flatten().expect("pages");
    assert_eq!(pages.get("p1").and_then(|v| v.as_bool()), Some(true));
    let arr = doc.get_array_root("page-order").flatten().expect("arr");
    let nums: Vec<f64> = arr.items.iter().filter_map(|v| v.as_f64()).collect();
    assert_eq!(nums, vec![1.0, 3.0]);
}
