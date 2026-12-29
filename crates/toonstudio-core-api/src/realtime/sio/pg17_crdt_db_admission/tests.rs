#![forbid(unsafe_code)]
//! `pg17_crdt_db_admission` 단위 테스트 스위트.

use std::collections::BTreeMap;

use serde_json::{json, Value};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::bg3d_bundle_contract::{
    hash_canonical_json, parse_bundle_manifest, BG3D_ARTIFACT_ROLES, BG3D_PASS_ROLES,
};
use crate::pg_rw::creator::work_asset_contract::WORK_ASSET_ADMISSION_TOKEN;
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::{
    STUDIO_AUTHORING_GEOMETRY_CAPABILITY, STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY,
    STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::MaterializedDoc;
use crate::realtime::sio::pg17_crdt_root_schema::test_builders::DocBuilder;
use crate::realtime::yjs_protocol_v1::{
    decode_update_strict, encode_update, merge_updates, ClientStructBlock, DeleteSet, ItemContent,
    ItemParent, Lib0Any, YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};
use crate::routes::production_collaboration::cover_png_codec::{
    adler32, encode_png_rgba, RgbaImage, PNG_SIGNATURE,
};
use crate::routes::studio_raster_asset::STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN;

use super::asset_db::{
    is_raster_asset_admission_enabled, is_work_asset_admission_enabled, validate_r8_source_budget,
    R8GrainSourceSpec,
};
use super::baseline_doc::{
    has_legacy_pigment_archives, has_public_draft_projection,
    verify_legacy_pigment_crdt_preservation,
};
use super::bg3d_db::{
    read_bg3d_candidate_locations, snapshot_bg3d_crdt,
    verify_bg3d_candidate_locations_against_images, verify_bg3d_head_layers,
    verify_bg3d_image_against_record, verify_bg3d_record_matches_revision,
    verify_bg3d_sealed_ref_against_record, Bg3dImageRefData, Bg3dRevisionEntry,
    VerifiedSealedBg3dRecord,
};
use super::extract_baseline_doc_reader_capabilities;
use super::r8_png_decode::{
    decode_r8_grain_png, verify_r8_grain_png_hash, R8Channel, R8PngDecodeError,
};

fn push_png_chunk(out: &mut Vec<u8>, ctype: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(ctype);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&out[crc_start..]).to_be_bytes());
}

fn zlib_stored(raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len() + 16);
    out.extend_from_slice(&[0x78, 0x01]);
    let chunks: Vec<&[u8]> = if raw.is_empty() { vec![&[][..]] } else { raw.chunks(65_535).collect() };
    for (idx, chunk) in chunks.iter().enumerate() {
        out.push(if idx + 1 == chunks.len() { 0x01 } else { 0x00 });
        let len = chunk.len() as u16;
        out.extend_from_slice(&len.to_le_bytes());
        out.extend_from_slice(&(!len).to_le_bytes());
        out.extend_from_slice(chunk);
    }
    out.extend_from_slice(&adler32(raw).to_be_bytes());
    out
}

fn build_png(
    width: u32,
    height: u32,
    bit_depth: u8,
    color_type: u8,
    interlace: u8,
    extra: &[(&[u8; 4], &[u8])],
    raw: &[u8],
) -> Vec<u8> {
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = bit_depth;
    ihdr[9] = color_type;
    ihdr[12] = interlace;
    let zlib = zlib_stored(raw);
    let mut out = Vec::new();
    out.extend_from_slice(&PNG_SIGNATURE);
    push_png_chunk(&mut out, b"IHDR", &ihdr);
    for (ct, data) in extra {
        push_png_chunk(&mut out, ct, data);
    }
    push_png_chunk(&mut out, b"IDAT", &zlib);
    push_png_chunk(&mut out, b"IEND", &[]);
    out
}

#[test]
fn r8_png_decodes_rgba_rgb_grey_greya_plte_and_adam7_with_exact_sha256() {
    // 1. RGBA alpha & SHA-256 parity
    let rgba_png = encode_png_rgba(&RgbaImage {
        width: 2,
        height: 2,
        data: vec![10, 20, 30, 11, 100, 150, 200, 77, 255, 0, 128, 200, 0, 255, 0, 255],
    });
    let alpha = decode_r8_grain_png(&rgba_png, 2, 2, R8Channel::Alpha).expect("rgba alpha");
    assert_eq!(alpha.as_slice(), &[11, 77, 200, 255]);
    let alpha_hash = sha256_hex(alpha.as_slice());
    assert!(verify_r8_grain_png_hash(&rgba_png, 2, 2, R8Channel::Alpha, &alpha_hash).is_ok());
    assert_eq!(
        verify_r8_grain_png_hash(&rgba_png, 2, 2, R8Channel::Alpha, &"0".repeat(64)),
        Err(R8PngDecodeError::DecodedHashMismatch)
    );

    // 2. RGB BT.709 luminance: ((54*r + 183*g + 19*b + 128) >> 8)
    let expected_luma: Vec<u8> = [(10u32, 20u32, 30u32), (100, 150, 200), (255, 0, 128), (0, 255, 0)]
        .iter()
        .map(|&(r, g, b)| ((54 * r + 183 * g + 19 * b + 128) >> 8) as u8)
        .collect();
    let rgb_png = build_png(2, 2, 8, 2, 0, &[], &[0, 10, 20, 30, 100, 150, 200, 0, 255, 0, 128, 0, 255, 0]);
    assert_eq!(
        decode_r8_grain_png(&rgb_png, 2, 2, R8Channel::Luminance).expect("rgb").as_slice(),
        expected_luma.as_slice()
    );
    assert_eq!(
        decode_r8_grain_png(&rgb_png, 2, 2, R8Channel::Alpha).unwrap_err(),
        R8PngDecodeError::MissingAlphaChannel
    );

    // 3. GREY luminance (None + Sub filter)
    let grey_png = build_png(2, 2, 8, 0, 0, &[], &[0, 40, 90, 1, 10, 20]);
    assert_eq!(
        decode_r8_grain_png(&grey_png, 2, 2, R8Channel::Luminance).expect("grey").as_slice(),
        &[40, 90, 10, 30]
    );
    assert_eq!(
        decode_r8_grain_png(&grey_png, 2, 2, R8Channel::Alpha).unwrap_err(),
        R8PngDecodeError::MissingAlphaChannel
    );

    // 4. GREYA alpha & luminance
    let greya_png = build_png(2, 2, 8, 4, 0, &[], &[0, 12, 200, 34, 210, 0, 56, 220, 78, 230]);
    assert_eq!(decode_r8_grain_png(&greya_png, 2, 2, R8Channel::Alpha).expect("ga").as_slice(), &[200, 210, 220, 230]);
    assert_eq!(decode_r8_grain_png(&greya_png, 2, 2, R8Channel::Luminance).expect("gl").as_slice(), &[12, 34, 56, 78]);

    // 5. PLTE + tRNS alpha & luminance
    let plte = [255, 0, 0, 0, 255, 0, 0, 0, 255];
    let trns = [64, 192];
    let plte_png = build_png(2, 2, 8, 3, 0, &[(b"PLTE", &plte), (b"tRNS", &trns)], &[0, 0, 1, 0, 2, 0]);
    assert_eq!(decode_r8_grain_png(&plte_png, 2, 2, R8Channel::Alpha).expect("pa").as_slice(), &[64, 192, 255, 64]);
    assert_eq!(
        decode_r8_grain_png(&plte_png, 2, 2, R8Channel::Luminance).expect("pl").as_slice(),
        &[
            ((54u32 * 255 + 128) >> 8) as u8,
            ((183u32 * 255 + 128) >> 8) as u8,
            ((19u32 * 255 + 128) >> 8) as u8,
            ((54u32 * 255 + 128) >> 8) as u8,
        ]
    );

    // 6. Adam7 interlaced 2×2 GREY (Pass 1=(0,0):11, Pass 6=(1,0):22, Pass 7=(0,1):33,(1,1):44)
    let adam7_png = build_png(2, 2, 8, 0, 1, &[], &[0, 11, 0, 22, 0, 33, 44]);
    assert_eq!(
        decode_r8_grain_png(&adam7_png, 2, 2, R8Channel::Luminance).expect("adam7").as_slice(),
        &[11, 22, 33, 44]
    );
}

#[test]
fn r8_png_rejects_animation_duplicate_ihdr_oversized_plte_and_budget_overflow() {
    let apng = build_png(1, 1, 8, 0, 0, &[(b"acTL", &[0, 0, 0, 2, 0, 0, 0, 0])], &[0, 42]);
    assert_eq!(decode_r8_grain_png(&apng, 1, 1, R8Channel::Luminance).unwrap_err(), R8PngDecodeError::AnimationChunkRejected);

    let dup = build_png(1, 1, 8, 0, 0, &[(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])], &[0, 42]);
    assert_eq!(decode_r8_grain_png(&dup, 1, 1, R8Channel::Luminance).unwrap_err(), R8PngDecodeError::DuplicateIhdr);

    let big_plte = vec![0u8; 257 * 3];
    let bad_plte = build_png(1, 1, 8, 3, 0, &[(b"PLTE", &big_plte)], &[0, 42]);
    assert_eq!(decode_r8_grain_png(&bad_plte, 1, 1, R8Channel::Luminance).unwrap_err(), R8PngDecodeError::InvalidChunkStructure);

    let spec = R8GrainSourceSpec {
        asset_id: "grain-1".into(),
        encoded_sha256_hex: "a".repeat(64),
        decoded_sha256_hex: "b".repeat(64),
        byte_length: 1_024,
        width: 128,
        height: 128,
        channel: R8Channel::Alpha,
    };
    assert!(validate_r8_source_budget(std::slice::from_ref(&spec), 2_048, 32_768).is_ok());
    assert_eq!(validate_r8_source_budget(std::slice::from_ref(&spec), 512, 32_768), Err(CrdtStoreError::InvalidPayload));
    assert_eq!(validate_r8_source_budget(std::slice::from_ref(&spec), 2_048, 1_000), Err(CrdtStoreError::InvalidPayload));
}

#[test]
fn opt_in_env_gates_enforce_exact_contract_tokens() {
    assert!(!is_raster_asset_admission_enabled(None));
    assert!(!is_raster_asset_admission_enabled(Some("1")));
    assert!(!is_raster_asset_admission_enabled(Some("true")));
    assert!(!is_raster_asset_admission_enabled(Some("VERIFIED-RENDERER-HANDOFF-V1")));
    assert!(is_raster_asset_admission_enabled(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN)));

    assert!(!is_work_asset_admission_enabled(None));
    assert!(!is_work_asset_admission_enabled(Some("1")));
    assert!(!is_work_asset_admission_enabled(Some("true")));
    assert!(is_work_asset_admission_enabled(Some(WORK_ASSET_ADMISSION_TOKEN)));
}

fn mixbox_material_program_lib0() -> Lib0Any {
    let f = |n: f64| Lib0Any::Float64(n.to_bits());
    let mut tuning: Vec<(String, Lib0Any)> = [
        ("size", 10.0), ("opacity", 1.0), ("flow", 1.0), ("spacing", 0.1), ("stabilization", 0.0),
        ("surfaceTooth", 0.0), ("friction", 0.0), ("absorbency", 0.0), ("granulation", 0.0),
        ("edgeDarkening", 0.0), ("pickup", 0.0), ("reservoir", 0.0), ("wetness", 0.0),
        ("diffusion", 0.0), ("advection", 0.0), ("evaporation", 0.0), ("viscosity", 0.0),
        ("plasticity", 0.0), ("gravity", 0.0), ("bristleStrands", 16.0), ("bristleIterations", 2.0),
        ("particleCount", 32.0), ("reactionRate", 0.0), ("patternDensity", 0.0),
        ("patternScale", 1.0), ("patternJitter", 0.0), ("relief", 0.0), ("gloss", 0.0),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), f(v)))
    .collect();
    tuning.push(("primaryColor".into(), Lib0Any::String("#112233".into())));
    tuning.push(("secondaryColor".into(), Lib0Any::String("#445566".into())));

    let mut slots: Vec<(String, Lib0Any)> = [
        ("input", "in-a"), ("motion", "mo-a"), ("carrier", "ca-a"), ("tip", "ti-a"),
        ("surface", "su-a"), ("deposition", "de-a"), ("pickup", "pi-a"),
        ("pigment", "pigment-mixbox"), ("pattern", "pa-a"), ("output", "ou-a"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), Lib0Any::String(v.to_owned())))
    .collect();
    slots.push(("physics".into(), Lib0Any::Array(vec![])));
    slots.push(("finish".into(), Lib0Any::Array(vec![])));

    let mut input: Vec<(String, Lib0Any)> = [
        ("predictionPreviewOnly", true), ("palmRejection", true), ("hoverPreview", false),
        ("tiltEnabled", false), ("audioFeedback", false), ("hapticFeedback", false),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), Lib0Any::Bool(v)))
    .collect();
    for (k, v) in [
        ("pressureOnset", 0.0), ("pressureSaturation", 1.0), ("pressureGamma", 1.0),
        ("pressureHysteresis", 0.0), ("tiltDeadZoneDeg", 0.0), ("tiltSmoothing", 0.0), ("twistSmoothing", 0.0),
    ] {
        input.push((k.to_owned(), f(v)));
    }
    for (k, v) in [("transport", "auto"), ("touchPolicy", "pen-only"), ("film", "glass")] {
        input.push((k.to_owned(), Lib0Any::String(v.to_owned())));
    }
    Lib0Any::Object(vec![
        ("version".into(), Lib0Any::Int { negative: false, magnitude: 1 }),
        (
            "material".into(),
            Lib0Any::Object(vec![
                ("version".into(), Lib0Any::Int { negative: false, magnitude: 1 }),
                ("seed".into(), Lib0Any::Int { negative: false, magnitude: 7 }),
                ("tuning".into(), Lib0Any::Object(tuning)),
                ("slots".into(), Lib0Any::Object(slots)),
                ("input".into(), Lib0Any::Object(input)),
            ]),
        ),
    ])
}

fn build_archived_stroke_update(
    client: u64,
    stroke_id: &str,
    source_id: &str,
    group_id: Option<&str>,
    include_archive: bool,
) -> YjsUpdate {
    let mut b = DocBuilder::new(client);
    let smap = b.root_map_type("strokes", stroke_id, YjsTypeRef::Map);
    b.nested_map(smap, "id", Lib0Any::String(stroke_id.into()));
    b.nested_map(smap, "pageId", Lib0Any::String("page-1".into()));
    b.nested_map(smap, "layerId", Lib0Any::String("layer-1".into()));
    b.nested_map(smap, "status", Lib0Any::String("finalized".into()));
    b.nested_map(smap, "payloadVersion", Lib0Any::Int { negative: false, magnitude: 7 });
    b.nested_map(smap, "type", Lib0Any::String("draw".into()));
    b.nested_map(smap, "stroke", Lib0Any::String("#000000".into()));
    b.nested_map(smap, "strokeWidth", Lib0Any::Float64(4.0_f64.to_bits()));
    let mut ext = vec![
        ("hidden".into(), Lib0Any::Bool(true)),
        ("brushEnginePrograms".into(), mixbox_material_program_lib0()),
    ];
    if let Some(gid) = group_id {
        ext.push(("groupId".into(), Lib0Any::String(gid.into())));
    }
    if include_archive {
        ext.push((
            "legacyPigmentArchive".into(),
            Lib0Any::Object(vec![
                ("version".into(), Lib0Any::Int { negative: false, magnitude: 1 }),
                ("sourceElementId".into(), Lib0Any::String(source_id.into())),
                ("sourceIndex".into(), Lib0Any::Int { negative: false, magnitude: 0 }),
            ]),
        ));
    }
    b.nested_map(smap, "extensions", Lib0Any::Object(ext));
    let pts = b.nested_map_type(smap, "points", YjsTypeRef::Array);
    b.nested_array_nums(pts, &[10.0, 20.0, 30.0, 40.0]);
    decode_update_strict(&b.encode()).expect("decode archived stroke")
}

#[test]
fn baseline_doc_readers_and_legacy_pigment_preservation() {
    let baseline = json!({
        "publicDraftProjection": { "version": 1, "choice": "exclude", "pages": [], "masterExcludedElementIds": [] },
        "pagesList": [{
            "id": "page-1",
            "canvasW": 800,
            "elements": [{
                "id": "arch-1",
                "type": "draw",
                "legacyPigmentArchive": { "version": 1, "sourceElementId": "orig-1", "sourceIndex": 0 }
            }]
        }]
    });
    assert!(has_legacy_pigment_archives(&baseline));
    assert!(has_public_draft_projection(&baseline));
    let caps = extract_baseline_doc_reader_capabilities(&baseline);
    assert_eq!(
        caps,
        vec![
            STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY.to_owned(),
            STUDIO_AUTHORING_GEOMETRY_CAPABILITY.to_owned(),
            STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY.to_owned(),
        ]
    );

    let before = build_archived_stroke_update(10, "arch-1", "orig-1", Some("grp-a"), true);
    let same = build_archived_stroke_update(10, "arch-1", "orig-1", Some("grp-b"), true);
    let mutated = build_archived_stroke_update(10, "arch-1", "orig-2", Some("grp-a"), true);
    let stripped = build_archived_stroke_update(10, "arch-1", "orig-1", Some("grp-a"), false);

    assert!(matches!(
        verify_legacy_pigment_crdt_preservation(Some(&baseline), &before, &same, &[]),
        Err(CrdtStoreError::ReaderUpgradeRequired(_))
    ));
    assert_eq!(verify_legacy_pigment_crdt_preservation(Some(&baseline), &before, &same, &caps), Ok(caps.clone()));
    assert_eq!(verify_legacy_pigment_crdt_preservation(Some(&baseline), &before, &mutated, &caps), Err(CrdtStoreError::InvalidPayload));
    assert_eq!(verify_legacy_pigment_crdt_preservation(Some(&baseline), &before, &stripped, &caps), Err(CrdtStoreError::InvalidPayload));
}

fn sample_bg3d_manifest_json() -> Value {
    let h = |ch: char| format!("sha256:{}", std::iter::repeat_n(ch, 64).collect::<String>());
    let layers: Vec<Value> = BG3D_PASS_ROLES
        .iter()
        .enumerate()
        .map(|(i, role)| {
            json!({
                "role": role,
                "elementId": format!("el-{role}"),
                "artifact": { "contentHash": h((b'1' + i as u8) as char), "byteSize": 1024, "mimeType": "image/png", "width": 64, "height": 64 },
                "blendMode": "normal", "opacity": 1, "visible": true
            })
        })
        .collect();
    json!({
        "contract": "toonstudio.bg3d-sixpass-bundle.v1", "version": 1,
        "minimumReaderCapability": "bg3d-sixpass-bundle.v1", "minimumProjectVersion": 5,
        "bundleId": "bundle-1", "renderRevisionId": "rev-1", "parentRevisionId": null,
        "pageId": "page-1", "groupId": "group-1", "anchorElementId": "el-color",
        "width": 64, "height": 64, "cameraHash": h('a'), "outputSettingsHash": h('b'),
        "scene": { "documentVersion": 4, "contentHash": h('c'), "byteSize": 512, "mimeType": "application/json", "activeShotId": null },
        "layers": layers
    })
}

fn build_bg3d_doc_update(client: u64, manifest_hash: &str, group_id: &str) -> Vec<u8> {
    let mut b = DocBuilder::new(client);
    let rev_json = json!({
        "version": 1, "pageId": "page-1", "bundleId": "bundle-1",
        "renderRevisionId": "rev-1", "parentRevisionId": null, "manifestHash": manifest_hash
    })
    .to_string();
    b.root_map("studio-bg3d-bundle-revisions-v1", r#"["page-1","bundle-1","rev-1"]"#, Lib0Any::String(rev_json));
    b.root_map("studio-bg3d-bundle-active-v1", r#"["page-1","bundle-1"]"#, Lib0Any::String("rev-1".into()));
    for (i, role) in BG3D_PASS_ROLES.iter().enumerate() {
        let el_id = format!("el-{role}");
        let root = format!("scene-element:{el_id}");
        let hex: String = std::iter::repeat_n((b'1' + i as u8) as char, 64).collect();
        let src = if *role == "main-line" { format!("studio-opfs-cas:sha256:{hex}") } else { format!("bg3d-lt-artifact://sha256/{hex}") };
        b.root_map("scene-elements", &el_id, Lib0Any::Bool(true));
        b.root_map(&root, "id", Lib0Any::String(el_id.clone()));
        b.root_map(&root, "pageId", Lib0Any::String("page-1".into()));
        b.root_map(&root, "layerId", Lib0Any::String(group_id.into()));
        b.root_map(&root, "payloadVersion", Lib0Any::Int { negative: false, magnitude: 1 });
        b.root_map(&root, "type", Lib0Any::String("reference".into()));
        b.root_map(&root, "deleted", Lib0Any::Bool(false));
        b.root_map(&root, "prop:elementType", Lib0Any::String("image".into()));
        b.root_map(&root, "prop:src", Lib0Any::String(src));
        b.root_map(&root, "prop:bg3dLtBundleId", Lib0Any::String("bundle-1".into()));
        b.root_map(&root, "prop:bg3dLtRole", Lib0Any::String((*role).into()));
        b.root_map(&root, "prop:bg3dLtRenderMode", Lib0Any::String("separated".into()));
        b.root_map(&root, "prop:blendMode", Lib0Any::String("normal".into()));
        b.root_map(
            &root,
            "prop:bg3dLtBundleReference",
            Lib0Any::Object(vec![
                ("kind".into(), Lib0Any::String("bg3d-sixpass-bundle".into())),
                ("bundleId".into(), Lib0Any::String("bundle-1".into())),
                ("renderRevisionId".into(), Lib0Any::String("rev-1".into())),
                ("manifestHash".into(), Lib0Any::String(manifest_hash.into())),
                ("role".into(), Lib0Any::String((*role).into())),
                ("elementId".into(), Lib0Any::String(el_id)),
            ]),
        );
    }
    b.encode()
}

#[test]
fn bg3d_sealed_record_layer_binding_and_losing_candidate_location_checks() {
    let manifest = parse_bundle_manifest(&sample_bg3d_manifest_json()).expect("parse manifest");
    let manifest_hash = hash_canonical_json(&manifest.normalized).expect("hash manifest");
    let sealed = VerifiedSealedBg3dRecord {
        manifest,
        manifest_hash: manifest_hash.clone(),
        state: "sealed".into(),
        artifact_count: BG3D_ARTIFACT_ROLES.len(),
    };
    let prepared = VerifiedSealedBg3dRecord { state: "prepared".into(), ..sealed.clone() };

    let base_bytes = build_bg3d_doc_update(10, &manifest_hash, "group-1");
    let base_upd = decode_update_strict(&base_bytes).expect("decode base");
    let snap = snapshot_bg3d_crdt(&MaterializedDoc::from_update(&base_upd).expect("mat")).expect("snap");
    assert_eq!((snap.images.len(), snap.revisions.len()), (6, 1));

    let rev = snap.revisions.values().next().expect("rev");
    assert!(verify_bg3d_record_matches_revision(&sealed, rev));
    assert!(!verify_bg3d_record_matches_revision(&prepared, rev));
    assert!(!verify_bg3d_record_matches_revision(&sealed, &Bg3dRevisionEntry { page_id: "page-2".into(), ..rev.clone() }));

    for (el_id, img) in &snap.images {
        assert!(verify_bg3d_image_against_record(el_id, img, &sealed));
    }
    assert!(verify_bg3d_head_layers("rev-1", true, &snap.images, &sealed));
    let mut missing = snap.images.clone();
    missing.remove("el-tone");
    assert!(!verify_bg3d_head_layers("rev-1", true, &missing, &sealed));

    let good_ref = Bg3dImageRefData {
        bundle_id: "bundle-1".into(), render_revision_id: "rev-1".into(),
        manifest_hash: manifest_hash.clone(), role: "color".into(), element_id: "el-color".into(),
    };
    assert!(verify_bg3d_sealed_ref_against_record(&good_ref, &sealed));
    assert!(!verify_bg3d_sealed_ref_against_record(&good_ref, &prepared));

    let mk_layer_cand = |client: u64, val: &str| YjsUpdate {
        clients: vec![ClientStructBlock {
            client,
            structs: vec![YjsStruct::Item(YjsItem {
                id: YjsId { client, clock: 0 },
                origin: None,
                right_origin: None,
                parent: Some(ItemParent::YKey("scene-element:el-tone".into())),
                parent_sub: Some("layerId".into()),
                has_parent_sub_bit: true,
                content: ItemContent::Any(vec![Lib0Any::String(val.into())]),
            })],
        }],
        delete_set: DeleteSet::default(),
    };

    let losing = mk_layer_cand(1, "other-group");
    let merged_bytes = merge_updates(&[&base_bytes, &encode_update(&losing).expect("enc")]).expect("merge");
    let merged_snap = snapshot_bg3d_crdt(&MaterializedDoc::from_update(&decode_update_strict(&merged_bytes).unwrap()).unwrap()).unwrap();
    assert_eq!(merged_snap.images["el-tone"].layer_id, "group-1");
    let locs = read_bg3d_candidate_locations(&base_upd, &losing).expect("locs");
    assert_eq!((locs.len(), locs[0].property, locs[0].value.as_deref()), (1, "layerId", Some("other-group")));
    assert!(!verify_bg3d_candidate_locations_against_images(&locs, &snap.images, &merged_snap.images));

    let ok_locs = read_bg3d_candidate_locations(&base_upd, &mk_layer_cand(2, "group-1")).expect("ok locs");
    assert!(verify_bg3d_candidate_locations_against_images(&ok_locs, &BTreeMap::new(), &merged_snap.images));
}
