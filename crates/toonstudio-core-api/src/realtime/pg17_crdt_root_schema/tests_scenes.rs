#![forbid(unsafe_code)]
//! 장면 요소(text/bubble/sticker/frame/focusLines/speedLines/reference)·레터링·PSD·
//! 소재 필터 22종·조명·BG3D 6패스 참조·절차적 SVG·필터 마스크 교차 검증 테스트.

use serde_json::json;

use crate::realtime::yjs_protocol_v1::Lib0Any;

use super::test_builders::{
    f64_any, i_any, json_to_any, s_any, valid_bubble_procedural_svg, DocBuilder, HASH_A,
    MASK_UUID_1,
};
use super::{
    check_work_asset_identity_preservation, has_valid_studio_crdt_root_schema, RootSchemaError,
};

fn add_image_ref(b: &mut DocBuilder, id: &str) -> String {
    let r = b.add_scene_header(id, "p1", "page-root", "reference");
    b.root_map(&r, "prop:elementType", s_any("image"));
    b.root_map(&r, "prop:x", i_any(0));
    b.root_map(&r, "prop:y", i_any(0));
    b.root_map(&r, "prop:width", i_any(500));
    b.root_map(&r, "prop:height", i_any(500));
    b.root_map(&r, "prop:rotation", i_any(0));
    r
}

#[test]
fn validates_text_lettering_psd_and_sticky_notes() {
    let mut b = DocBuilder::new(1);
    b.add_page("p1");
    let t = b.add_scene_header("t1", "p1", "page-root", "text");
    b.root_map(&t, "prop:text", s_any("안녕하세요"));
    b.root_map(&t, "prop:x", i_any(10));
    b.root_map(&t, "prop:y", i_any(20));
    b.root_map(&t, "prop:width", i_any(200));
    b.root_map(&t, "prop:fontSize", i_any(18));
    b.root_map(&t, "prop:fill", s_any("#111111"));
    b.root_map(&t, "prop:rotation", i_any(0));
    b.root_map(&t, "prop:stickyNotePresetId", s_any("mint"));
    b.root_map(&t, "prop:stickyNoteFill", s_any("#bbf7d0"));
    b.root_map(&t, "prop:wrapInBox", Lib0Any::Bool(true));
    b.root_map(&t, "prop:paintOrder", s_any("stroke"));
    b.root_map(
        &t,
        "prop:rangeFormats",
        json_to_any(&json!([{ "start": 0, "end": 2, "fontStyle": "bold", "fontSize": 20 }])),
    );
    b.root_map(
        &t,
        "prop:rubySpans",
        json_to_any(&json!([{ "start": 0, "end": 1, "ruby": "안" }])),
    );
    b.root_map(
        &t,
        "prop:glyphOffsets",
        json_to_any(&json!([{ "dx": 1.5, "dy": -1.0 }])),
    );
    b.root_map(
        &t,
        "prop:psdSource",
        json_to_any(&json!({ "version": 1, "hash": HASH_A, "name": "src.psd", "bytes": 128 })),
    );
    b.root_map(
        &t,
        "prop:psdFolderPath",
        json_to_any(&json!([{ "id": "f1", "name": "폴더" }])),
    );
    b.root_map(&t, "prop:psdGroupId", s_any("f1"));
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // PSD inline bytes injection rejected
    let mut bad_psd = DocBuilder::new(1);
    let t2 = bad_psd.add_scene_header("t2", "p1", "page-root", "text");
    bad_psd.root_map(&t2, "prop:text", s_any("x"));
    bad_psd.root_map(&t2, "prop:x", i_any(0));
    bad_psd.root_map(&t2, "prop:y", i_any(0));
    bad_psd.root_map(&t2, "prop:width", i_any(100));
    bad_psd.root_map(&t2, "prop:fontSize", i_any(14));
    bad_psd.root_map(&t2, "prop:fill", s_any("#000"));
    bad_psd.root_map(&t2, "prop:rotation", i_any(0));
    bad_psd.root_map(
        &t2,
        "prop:psdSource",
        json_to_any(&json!({ "version": 1, "hash": HASH_A, "name": "a.psd", "bytes": 100, "data": "inline" })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_psd.build()));
}

#[test]
fn validates_bubble_sticker_focus_lines_speed_lines_and_custom_shape_points() {
    let mut b = DocBuilder::new(1);
    b.add_page("p1");
    let bub = b.add_scene_header("b1", "p1", "page-root", "bubble");
    b.root_map(&bub, "prop:variant", s_any("normal"));
    b.root_map(&bub, "prop:text", s_any("말풍선"));
    b.root_map(&bub, "prop:x", i_any(10));
    b.root_map(&bub, "prop:y", i_any(20));
    b.root_map(&bub, "prop:width", i_any(240));
    b.root_map(&bub, "prop:height", i_any(120));
    b.root_map(&bub, "prop:fill", s_any("#ffffff"));
    b.root_map(&bub, "prop:textFill", s_any("#111111"));
    b.root_map(&bub, "prop:rotation", i_any(0));
    b.root_map(&bub, "prop:extraTailAnchorIds", json_to_any(&json!(["a-1"])));
    b.root_map(&bub, "prop:extraTailAnchorPoints", json_to_any(&json!([{ "x": 10, "y": 20 }])));
    b.root_map(&bub, "prop:customShapePoints", json_to_any(&json!([0, 0, 100, 0, 50, 80])));

    let st = b.add_scene_header("st1", "p1", "page-root", "sticker");
    b.root_map(&st, "prop:text", s_any("★"));
    b.root_map(&st, "prop:x", i_any(0));
    b.root_map(&st, "prop:y", i_any(0));
    b.root_map(&st, "prop:fontSize", i_any(24));
    b.root_map(&st, "prop:rotation", i_any(0));

    let fl = b.add_scene_header("fl1", "p1", "page-root", "focusLines");
    b.root_map(&fl, "prop:x", i_any(100));
    b.root_map(&fl, "prop:y", i_any(100));
    b.root_map(&fl, "prop:width", i_any(400));
    b.root_map(&fl, "prop:height", i_any(400));
    b.root_map(&fl, "prop:lineCount", i_any(48));
    b.root_map(&fl, "prop:innerRadius", i_any(40));
    b.root_map(&fl, "prop:outerRadius", i_any(200));
    b.root_map(&fl, "prop:stroke", s_any("#000000"));
    b.root_map(&fl, "prop:strokeWidth", i_any(2));
    b.root_map(&fl, "prop:noise", f64_any(0.2));
    b.root_map(&fl, "prop:rotation", i_any(0));

    let sl = b.add_scene_header("sl1", "p1", "page-root", "speedLines");
    b.root_map(&sl, "prop:x", i_any(0));
    b.root_map(&sl, "prop:y", i_any(0));
    b.root_map(&sl, "prop:width", i_any(300));
    b.root_map(&sl, "prop:height", i_any(400));
    b.root_map(&sl, "prop:lineCount", i_any(32));
    b.root_map(&sl, "prop:direction", s_any("horizontal"));
    b.root_map(&sl, "prop:stroke", s_any("#000000"));
    b.root_map(&sl, "prop:strokeWidth", i_any(2));
    b.root_map(&sl, "prop:rotation", i_any(0));
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Non-integer lineCount rejected
    let mut bad_lc = DocBuilder::new(1);
    let fl2 = bad_lc.add_scene_header("fl2", "p1", "page-root", "focusLines");
    bad_lc.root_map(&fl2, "prop:x", i_any(0));
    bad_lc.root_map(&fl2, "prop:y", i_any(0));
    bad_lc.root_map(&fl2, "prop:width", i_any(200));
    bad_lc.root_map(&fl2, "prop:height", i_any(200));
    bad_lc.root_map(&fl2, "prop:lineCount", f64_any(12.5));
    bad_lc.root_map(&fl2, "prop:innerRadius", i_any(20));
    bad_lc.root_map(&fl2, "prop:outerRadius", i_any(100));
    bad_lc.root_map(&fl2, "prop:stroke", s_any("#000"));
    bad_lc.root_map(&fl2, "prop:strokeWidth", i_any(2));
    bad_lc.root_map(&fl2, "prop:noise", f64_any(0.1));
    bad_lc.root_map(&fl2, "prop:rotation", i_any(0));
    assert!(!has_valid_studio_crdt_root_schema(&bad_lc.build()));

    // Odd-length customShapePoints rejected
    let mut bad_csp = DocBuilder::new(1);
    let b2 = bad_csp.add_scene_header("b2", "p1", "page-root", "bubble");
    bad_csp.root_map(&b2, "prop:variant", s_any("normal"));
    bad_csp.root_map(&b2, "prop:text", s_any("a"));
    bad_csp.root_map(&b2, "prop:x", i_any(0));
    bad_csp.root_map(&b2, "prop:y", i_any(0));
    bad_csp.root_map(&b2, "prop:width", i_any(100));
    bad_csp.root_map(&b2, "prop:height", i_any(100));
    bad_csp.root_map(&b2, "prop:fill", s_any("#ffffff"));
    bad_csp.root_map(&b2, "prop:textFill", s_any("#111111"));
    bad_csp.root_map(&b2, "prop:rotation", i_any(0));
    bad_csp.root_map(&b2, "prop:customShapePoints", json_to_any(&json!([0, 0, 10, 0, 5])));
    assert!(!has_valid_studio_crdt_root_schema(&bad_csp.build()));

    // Sticky note property on sticker rejected
    let mut bad_sticker = DocBuilder::new(1);
    let st2 = bad_sticker.add_scene_header("s1", "p1", "page-root", "sticker");
    bad_sticker.root_map(&st2, "prop:text", s_any("★"));
    bad_sticker.root_map(&st2, "prop:x", i_any(0));
    bad_sticker.root_map(&st2, "prop:y", i_any(0));
    bad_sticker.root_map(&st2, "prop:fontSize", i_any(24));
    bad_sticker.root_map(&st2, "prop:rotation", i_any(0));
    bad_sticker.root_map(&st2, "prop:stickyNotePresetId", s_any("mint"));
    assert!(!has_valid_studio_crdt_root_schema(&bad_sticker.build()));
}

#[test]
fn validates_frame_editable_frame_and_polygon_points() {
    let mut ok = DocBuilder::new(1);
    let f = ok.add_scene_header("f1", "p1", "page-root", "frame");
    ok.root_map(&f, "prop:x", i_any(0));
    ok.root_map(&f, "prop:y", i_any(0));
    ok.root_map(&f, "prop:width", i_any(300));
    ok.root_map(&f, "prop:height", i_any(200));
    ok.root_map(&f, "prop:points", json_to_any(&json!([0, 0, 300, 0, 280, 200, 10, 190, 0, 90])));
    ok.root_map(
        &f,
        "prop:editableFrame",
        json_to_any(&json!({
            "version": 1,
            "vertices": [
                { "x": 0, "y": 0, "cornerRadius": 4 },
                { "x": 300, "y": 0, "cornerRadius": 4 },
                { "x": 280, "y": 200, "cornerRadius": 4 }
            ]
        })),
    );
    assert!(has_valid_studio_crdt_root_schema(&ok.build()));

    // editableFrame without points rejected
    let mut no_pts = DocBuilder::new(1);
    let f2 = no_pts.add_scene_header("f2", "p1", "page-root", "frame");
    no_pts.root_map(&f2, "prop:x", i_any(0));
    no_pts.root_map(&f2, "prop:y", i_any(0));
    no_pts.root_map(&f2, "prop:width", i_any(100));
    no_pts.root_map(&f2, "prop:height", i_any(100));
    no_pts.root_map(
        &f2,
        "prop:editableFrame",
        json_to_any(&json!({
            "version": 1,
            "vertices": [{ "x": 0, "y": 0 }, { "x": 100, "y": 0 }, { "x": 50, "y": 100 }]
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&no_pts.build()));

    // editableFrame with > 256 vertices rejected
    let mut too_many = DocBuilder::new(1);
    let f3 = too_many.add_scene_header("f3", "p1", "page-root", "frame");
    too_many.root_map(&f3, "prop:x", i_any(0));
    too_many.root_map(&f3, "prop:y", i_any(0));
    too_many.root_map(&f3, "prop:width", i_any(100));
    too_many.root_map(&f3, "prop:height", i_any(100));
    too_many.root_map(&f3, "prop:points", json_to_any(&json!([0, 0, 100, 0, 50, 100])));
    let verts: Vec<_> = (0..257).map(|i| json!({ "x": i, "y": 0 })).collect();
    too_many.root_map(
        &f3,
        "prop:editableFrame",
        json_to_any(&json!({ "version": 1, "vertices": verts })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&too_many.build()));
}

#[test]
fn validates_bundle_source_credit_url_render_path_and_license_rules() {
    let base_credit = || {
        json!({
            "schema": "toonstudio.bundle-source-credit.v1",
            "assetId": "cafe-room",
            "ledgerPackId": "cbv1-001-cafe-pack",
            "contentHash": HASH_A,
            "renderPath": "/assets/studio/bundle-scenes-v1/cafe-room.webp",
            "sourceUrl": "https://artist.itch.io/cafe-pack",
            "provider": "itch.io",
            "licenseId": "CC0-1.0",
            "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            "licenseName": "CC0 1.0",
            "serve": "allow",
            "status": "public-domain",
            "commercialUse": true,
            "attributionRequired": false
        })
    };
    let check = |credit: serde_json::Value| {
        let mut b = DocBuilder::new(1);
        let f = b.add_scene_header("f1", "p1", "page-root", "frame");
        b.root_map(&f, "prop:x", i_any(0));
        b.root_map(&f, "prop:y", i_any(0));
        b.root_map(&f, "prop:width", i_any(100));
        b.root_map(&f, "prop:height", i_any(100));
        b.root_map(&f, "prop:bundleSourceCredit", json_to_any(&credit));
        has_valid_studio_crdt_root_schema(&b.build())
    };
    assert!(check(base_credit()));

    let mut bad_host = base_credit();
    bad_host["sourceUrl"] = json!("https://evil.example/cafe-pack");
    assert!(!check(bad_host));

    let mut bad_path = base_credit();
    bad_path["renderPath"] = json!("/assets/studio/bundle-scenes-v1/../secret.webp");
    assert!(!check(bad_path));

    let mut bad_cc0 = base_credit();
    bad_cc0["licenseUrl"] = json!("https://creativecommons.org/licenses/by/4.0/");
    assert!(!check(bad_cc0));
}

#[test]
fn validates_blur_denoise_cleanup_and_color_structured_work_asset_filters() {
    let mut b = DocBuilder::new(1);
    let r = add_image_ref(&mut b, "img-fx-1");
    b.root_map(&r, "prop:lensBlur", json_to_any(&json!({ "radius": 8, "sampleCount": 16, "apertureBlades": 6, "apertureRotationRadians": 0.5 })));
    b.root_map(&r, "prop:fieldIrisBlur", json_to_any(&json!({ "focusCenterX": 0.5, "focusCenterY": 0.5, "focusRadius": 0.25, "feather": 0.2, "maximumBlurRadius": 8, "sampleCount": 16, "apertureBlades": 6 })));
    b.root_map(&r, "prop:tiltShiftBlur", json_to_any(&json!({ "axisRadians": 0, "focusWidth": 0.3, "feather": 0.2, "maximumBlurRadius": 8, "sampleCount": 16 })));
    b.root_map(&r, "prop:selectiveGaussianBlur", json_to_any(&json!({ "radius": 4, "spatialSigma": 2.0, "edgeThreshold": 24, "edgeSoftness": 0.5 })));
    b.root_map(&r, "prop:tileableBlur", json_to_any(&json!({ "radius": 4, "sigma": 2.0, "strength": 0.8 })));
    b.root_map(&r, "prop:differenceOfGaussians", json_to_any(&json!({ "smallSigma": 1.0, "largeSigma": 3.0, "threshold": 10, "strength": 2.0 })));
    b.root_map(&r, "prop:dustScratches", json_to_any(&json!({ "radius": 3, "threshold": 12, "strength": 0.8 })));
    b.root_map(&r, "prop:colorToAlpha", json_to_any(&json!({ "keyColor": "#ffffff", "strength": 50 })));
    b.root_map(&r, "prop:edgeAwareDenoise", json_to_any(&json!({ "radius": 2, "strength": 0.5, "rangeThreshold": 32 })));
    b.root_map(&r, "prop:jpegArtifactReduction", json_to_any(&json!({ "deblockStrength": 0.5, "deringStrength": 0.4, "boundaryThreshold": 12, "protectedEdgeThreshold": 128, "ringingThreshold": 24, "inkLumaThreshold": 80 })));
    b.root_map(&r, "prop:lineCleanup", json_to_any(&json!({ "threshold": 0.5, "strength": 0.7 })));
    b.root_map(&r, "prop:screentoneRemoval", json_to_any(&json!({ "radius": 2, "strength": 0.6, "inkLumaThreshold": 80 })));
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Invalid lensBlur apertureBlades (out of 3..=12) rejected
    let mut bad = DocBuilder::new(1);
    let r2 = add_image_ref(&mut bad, "img-fx-bad");
    bad.root_map(&r2, "prop:lensBlur", json_to_any(&json!({ "radius": 8, "sampleCount": 16, "apertureBlades": 2, "apertureRotationRadians": 0 })));
    assert!(!has_valid_studio_crdt_root_schema(&bad.build()));
}

#[test]
fn validates_smart_filters_and_adjustment_layer_engines() {
    let mut b = DocBuilder::new(1);
    let r = add_image_ref(&mut b, "img-adj");
    b.root_map(
        &r,
        "prop:smartFilters",
        json_to_any(&json!({
            "version": 1,
            "entries": [{
                "id": "sf-1", "engine": "gaussian-blur", "enabled": true,
                "opacity": 0.8, "params": { "radius": 4 }
            }, {
                "id": "sf-2", "engine": "color-balance", "enabled": true,
                "opacity": 1.0, "params": { "cyanRed": 10 }
            }]
        })),
    );
    b.root_map(
        &r,
        "prop:adjustmentLayer",
        json_to_any(&json!({ "version": 1, "scope": "composite-below" })),
    );
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    let mut bad_engine = DocBuilder::new(1);
    let r2 = add_image_ref(&mut bad_engine, "img-adj-bad");
    bad_engine.root_map(
        &r2,
        "prop:smartFilters",
        json_to_any(&json!({
            "version": 1,
            "entries": [{ "id": "sf-bad", "engine": "evil-shader", "enabled": true, "params": {} }]
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&bad_engine.build()));
}

#[test]
fn validates_normal_lighting_and_auto_color_layer_pair_matching() {
    let mut b = DocBuilder::new(1);
    let r = add_image_ref(&mut b, "img-lit");
    b.root_map(
        &r,
        "prop:normalLighting",
        json_to_any(&json!({
            "kind": "studio-normal-lighting",
            "version": 1,
            "settings": {
                "lights": [{
                    "id": "l-1", "kind": "directional", "enabled": true,
                    "color": "#fff4e0", "intensity": 1.2, "azimuth": 45, "elevation": 30,
                    "x": 50, "y": 50, "height": 40, "targetX": 50, "targetY": 50,
                    "range": 100, "cone": 45
                }],
                "ambient": 0.25,
                "ambientColor": "#202030",
                "convention": "opengl",
                "cel": {
                    "enabled": true, "shadowThreshold": 0.3, "highlightThreshold": 0.8,
                    "smoothness": 0.1, "cleanup": 2, "shadowColor": "#112233",
                    "highlightColor": "#ffffff", "gamma": 1.0, "gain": 1.0, "mix": 0.5
                }
            },
            "sourceLayerId": "src-1",
            "normalLayerId": "norm-1",
            "outputLayerIds": [],
            "output": "bake"
        })),
    );
    b.root_map(
        &r,
        "prop:autoColorLayerPair",
        json_to_any(&json!({
            "kind": "studio-auto-color-layer-pair",
            "version": 1,
            "sourceLayerId": "src-1",
            "baseLayerId": "img-lit",
            "lineartLayerId": "line-1",
            "role": "color"
        })),
    );
    assert!(has_valid_studio_crdt_root_schema(&b.build()));

    // Mismatched baseLayerId != element id rejected
    let mut mismatch = DocBuilder::new(1);
    let r2 = add_image_ref(&mut mismatch, "img-lit");
    mismatch.root_map(
        &r2,
        "prop:autoColorLayerPair",
        json_to_any(&json!({
            "kind": "studio-auto-color-layer-pair",
            "version": 1,
            "sourceLayerId": "src-1",
            "baseLayerId": "wrong-id",
            "lineartLayerId": "line-1",
            "role": "color"
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&mismatch.build()));
}

#[test]
fn validates_bg3d_six_pass_image_references_and_hidden_base_candidates() {
    let hex64 = "a".repeat(64);
    let mut ok = DocBuilder::new(1);
    let r = add_image_ref(&mut ok, "bg3d-line");
    ok.root_map(
        &r,
        "prop:bg3dLtBundleReference",
        json_to_any(&json!({
            "kind": "bg3d-sixpass-bundle",
            "bundleId": "bundle-1",
            "renderRevisionId": "rev-1",
            "manifestHash": HASH_A,
            "role": "main-line",
            "elementId": "bg3d-line"
        })),
    );
    ok.root_map(&r, "prop:bg3dLtBundleId", s_any("bundle-1"));
    ok.root_map(&r, "prop:bg3dLtRole", s_any("main-line"));
    ok.root_map(&r, "prop:bg3dLtRenderMode", s_any("separated"));
    ok.root_map(&r, "prop:blendMode", s_any("normal"));
    ok.root_map(&r, "prop:src", s_any(&format!("studio-opfs-cas:{HASH_A}")));
    assert!(has_valid_studio_crdt_root_schema(&ok.build()));

    let mut non_main = DocBuilder::new(1);
    let r2 = add_image_ref(&mut non_main, "bg3d-shadow");
    non_main.root_map(
        &r2,
        "prop:bg3dLtBundleReference",
        json_to_any(&json!({
            "kind": "bg3d-sixpass-bundle",
            "bundleId": "bundle-1",
            "renderRevisionId": "rev-1",
            "manifestHash": HASH_A,
            "role": "shadow",
            "elementId": "bg3d-shadow"
        })),
    );
    non_main.root_map(&r2, "prop:bg3dLtBundleId", s_any("bundle-1"));
    non_main.root_map(&r2, "prop:bg3dLtRole", s_any("shadow"));
    non_main.root_map(&r2, "prop:bg3dLtRenderMode", s_any("separated"));
    non_main.root_map(&r2, "prop:blendMode", s_any("multiply"));
    non_main.root_map(&r2, "prop:src", s_any(&format!("bg3d-lt-artifact://sha256/{hex64}")));
    assert!(has_valid_studio_crdt_root_schema(&non_main.build()));

    // Non-main-line using studio-opfs-cas rejected (only main-line may use CAS)
    let mut bad_cas = DocBuilder::new(1);
    let r_bad = add_image_ref(&mut bad_cas, "bg3d-shadow");
    bad_cas.root_map(
        &r_bad,
        "prop:bg3dLtBundleReference",
        json_to_any(&json!({
            "kind": "bg3d-sixpass-bundle",
            "bundleId": "bundle-1",
            "renderRevisionId": "rev-1",
            "manifestHash": HASH_A,
            "role": "shadow",
            "elementId": "bg3d-shadow"
        })),
    );
    bad_cas.root_map(&r_bad, "prop:bg3dLtBundleId", s_any("bundle-1"));
    bad_cas.root_map(&r_bad, "prop:bg3dLtRole", s_any("shadow"));
    bad_cas.root_map(&r_bad, "prop:bg3dLtRenderMode", s_any("separated"));
    bad_cas.root_map(&r_bad, "prop:blendMode", s_any("multiply"));
    bad_cas.root_map(&r_bad, "prop:src", s_any(&format!("studio-opfs-cas:{HASH_A}")));
    assert!(!has_valid_studio_crdt_root_schema(&bad_cas.build()));

    // Hidden invalid `base:blurFx` on reference rejected even when `prop:blurFx` is valid
    let mut hidden_bad = DocBuilder::new(1);
    let r3 = add_image_ref(&mut hidden_bad, "img-h");
    hidden_bad.root_map(&r3, "base:blurFx", json_to_any(&json!({ "type": "unknown", "strength": 1, "radius": 1, "angle": 0 })));
    hidden_bad.root_map(&r3, "prop:blurFx", json_to_any(&json!({ "type": "gaussian", "strength": 10, "radius": 2, "angle": 0 })));
    assert!(!has_valid_studio_crdt_root_schema(&hidden_bad.build()));
}

#[test]
fn validates_procedural_svg_bubble_merged_matrix_and_character_slots() {
    let proc_svg = valid_bubble_procedural_svg();
    let mut psvg_ok = DocBuilder::new(1);
    let r = add_image_ref(&mut psvg_ok, "shape-a");
    psvg_ok.root_map(&r, "prop:src", s_any("procedural-svg://shape-a"));
    psvg_ok.root_map(&r, "prop:proceduralSvg", json_to_any(&proc_svg));
    assert!(has_valid_studio_crdt_root_schema(&psvg_ok.build()));

    // URI mismatch rejected
    let mut psvg_bad = DocBuilder::new(1);
    let r2 = add_image_ref(&mut psvg_bad, "shape-a");
    psvg_bad.root_map(&r2, "prop:src", s_any("procedural-svg://other-id"));
    psvg_bad.root_map(&r2, "prop:proceduralSvg", json_to_any(&proc_svg));
    assert!(!has_valid_studio_crdt_root_schema(&psvg_bad.build()));

    // merged-bubble with singular matrix (det == 0) rejected
    let mut singular = DocBuilder::new(1);
    let r3 = add_image_ref(&mut singular, "shape-m");
    singular.root_map(&r3, "prop:src", s_any("procedural-svg://shape-m"));
    singular.root_map(
        &r3,
        "prop:proceduralSvg",
        json_to_any(&json!({
            "version": 1, "generatorVersion": 1, "kind": "merged-bubble",
            "parts": [
                { "kind": "bubble", "params": proc_svg["params"], "matrix": [0, 0, 0, 0, 0, 0] },
                { "kind": "bubble", "params": proc_svg["params"], "matrix": [1, 0, 0, 1, 10, 0] }
            ]
        })),
    );
    assert!(!has_valid_studio_crdt_root_schema(&singular.build()));
}

#[test]
fn validates_filter_mask_surface_cross_check_and_work_asset_identity_preservation() {
    let surface_id = format!("filter-mask:v1:{MASK_UUID_1}");
    let surf_json = serde_json::to_string(&json!({
        "height": 1024, "surfaceId": surface_id, "tileSize": 1024, "version": 1, "width": 1024
    }))
    .unwrap();

    let mut before_b = DocBuilder::new(1);
    before_b.add_page("p1");
    before_b.root_map("studio-raster-surfaces", &surface_id, s_any(&surf_json));
    let img = add_image_ref(&mut before_b, "img-1");
    before_b.root_map(&img, "prop:filterMaskSurfaceId", s_any(&surface_id));
    before_b.root_map(&img, "prop:filterMaskEnabled", Lib0Any::Bool(true));
    before_b.root_map(&img, "prop:blurFx", json_to_any(&json!({ "type": "gaussian", "strength": 50, "radius": 8, "angle": 0 })));
    before_b.root_map(&img, "prop:borderEffect", json_to_any(&json!({ "enabled": true, "thickness": 2, "color": "rgba(10, 20, 30, 0.5)", "type": "outer" })));
    before_b.root_map(&img, "prop:curve", json_to_any(&json!([{ "x": 0, "y": 0 }, { "x": 128, "y": 140 }, { "x": 255, "y": 255 }])));
    let before = before_b.build();
    assert!(has_valid_studio_crdt_root_schema(&before));
    assert_eq!(check_work_asset_identity_preservation(&before, &before), Ok(()));

    // Missing filter-mask surface in studio-raster-surfaces rejected
    let mut no_surf = DocBuilder::new(1);
    let img2 = add_image_ref(&mut no_surf, "img-2");
    no_surf.root_map(&img2, "prop:filterMaskSurfaceId", s_any(&surface_id));
    assert!(!has_valid_studio_crdt_root_schema(&no_surf.build()));

    // Wrong tileSize (512 != 1024) rejected
    let mut wrong_tile = DocBuilder::new(1);
    let bad_surf = serde_json::to_string(&json!({
        "height": 1024, "surfaceId": surface_id, "tileSize": 512, "version": 1, "width": 1024
    }))
    .unwrap();
    wrong_tile.root_map("studio-raster-surfaces", &surface_id, s_any(&bad_surf));
    let img3 = add_image_ref(&mut wrong_tile, "img-3");
    wrong_tile.root_map(&img3, "prop:filterMaskSurfaceId", s_any(&surface_id));
    assert!(!has_valid_studio_crdt_root_schema(&wrong_tile.build()));

    // Downgrade to topology-only & identity mutation caught
    let mut downgraded = DocBuilder::new(1);
    let d_img = downgraded.add_scene_header("img-1", "p1", "page-root", "reference");
    downgraded.root_map(&d_img, "prop:elementType", s_any("image"));
    assert_eq!(
        check_work_asset_identity_preservation(&before, &downgraded.build()),
        Err(RootSchemaError::WorkAssetReferenceDowngraded)
    );
    let mut mutated = DocBuilder::new(1);
    let m_img = mutated.add_scene_header("img-1", "p1", "page-root", "reference");
    mutated.root_map(&m_img, "prop:elementType", s_any("vrm"));
    assert_eq!(
        check_work_asset_identity_preservation(&before, &mutated.build()),
        Err(RootSchemaError::WorkAssetIdentityMutated)
    );

    // Structured filter on vrm reference rejected
    let mut vrm_filter = DocBuilder::new(1);
    let v = vrm_filter.add_scene_header("vrm-1", "p1", "page-root", "reference");
    vrm_filter.root_map(&v, "prop:elementType", s_any("vrm"));
    vrm_filter.root_map(&v, "prop:x", i_any(0));
    vrm_filter.root_map(&v, "prop:y", i_any(0));
    vrm_filter.root_map(&v, "prop:width", i_any(100));
    vrm_filter.root_map(&v, "prop:height", i_any(100));
    vrm_filter.root_map(&v, "prop:rotation", i_any(0));
    vrm_filter.root_map(&v, "prop:blurFx", json_to_any(&json!({ "type": "gaussian", "strength": 10, "radius": 2, "angle": 0 })));
    assert!(!has_valid_studio_crdt_root_schema(&vrm_filter.build()));
}
