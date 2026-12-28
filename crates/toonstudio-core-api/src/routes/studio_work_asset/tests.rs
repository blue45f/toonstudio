#![forbid(unsafe_code)]

use std::collections::BTreeSet;
use std::net::TcpListener;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::{json, Value};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use super::media_verify::{
    admit_work_asset_payload, parse_glb_json, verify_vrm_cut_png, MultipartFilePart,
};
use super::vrm_cut_verify::{hash_scene3d_cut_value, prepare_work_vrm_cut_upload};
use super::{
    handle, matches_path, require_private_storage, CACHE_PRIVATE_NO_STORE,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_read::PgReadSettings;
use crate::pg_rw::creator::work_asset_contract::{
    check_tombstone_quota, is_admission_opted_in, is_exact_asset_id,
    is_linked_3d_pass_server_asset_id, is_vrm_cut_anchor_id, is_vrm_cut_reserved_asset_id,
    parse_expected_digest, parse_expected_sha256, parse_expires_in_seconds, plan_batch_upsert,
    plan_linked_3d_pass_orphan_cleanup, plan_orphan_cleanup, CleanupCandidate, StorageObjectRef,
    WorkAssetWriteInput, PRIVATE_OBJECT_STORAGE_CONTRACT_V2, WORK_ASSET_ADMISSION_ENV,
    WORK_ASSET_ADMISSION_TOKEN, WORK_ASSET_GLB_MAX_JSON_BYTES, WORK_ASSET_MAX_ASSETS_PER_WORK,
    WORK_ASSET_MAX_BYTES_IMAGE, WORK_ASSET_MAX_BYTES_MODEL, WORK_ASSET_MAX_TOMBSTONES_PER_WORK,
    WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK,
};
use crate::pg_rw::creator::work_asset_descriptor::{
    parse_descriptor_json, parse_layer_lift_batch_metadata,
};
use crate::pg_rw::creator::work_asset_vrm_license::{
    is_archive_redistribution_authorized, parse_vrm_license_metadata, work_vrm_cut_bundled_digest,
};
use crate::pg_rw::creator::work_assets::crdt_bytes_may_reference_asset;
use crate::pg_rw::creator::work_assets_sql::sql_contract_fixtures;
use crate::pg_rw::creator::{
    assert_no_bare_for_update_on_join, assert_no_runtime_ddl, assert_sequential_placeholders,
    assert_tz_utc_to_char,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::PgConnectionMode;
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::routes::production_collaboration::gzip_response::deflate_fixed_huffman;
use crate::routes::CoreState;
use crate::security_middleware::{
    body_limit_for_path, ApiError, AuthSource, RequestContext, BODY_LIMIT_DEFAULT,
    BODY_LIMIT_WORK_LAYER_LIFT, BODY_LIMIT_WORK_VRM_CUT,
};
use crate::storage::InMemoryStorage;

fn raw_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: &[u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.to_string()))
            .collect(),
        body: Bytes::copy_from_slice(body),
    }
}

fn ctx_user(uid: &str) -> RequestContext {
    RequestContext {
        request_id: "req_wa_test".into(),
        auth_user: Some(VerifiedSession {
            user_id: uid.to_string(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: Some(AuthSource::Cookie),
    }
}

fn ctx_anon() -> RequestContext {
    RequestContext {
        request_id: "req_wa_anon".into(),
        auth_user: None,
        auth_source: None,
    }
}

fn make_state(pg_rw: Option<PgRwPool>) -> CoreState {
    let mut state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).expect("config"),
        Arc::new(InMemoryStorage::new()),
        if pg_rw.is_some() {
            "pg17-direct"
        } else {
            "in-memory"
        },
    );
    state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    state.pg_rw = pg_rw.map(Arc::new);
    state
}

fn dead_pg_pool() -> PgRwPool {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    let dsn = format!("postgres://test:test@127.0.0.1:{port}/nonexistent?sslmode=disable");
    PgRwPool::from_settings(&PgReadSettings {
        dsn,
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("pool")
}

fn expect_handle_err(res: Result<Option<crate::http_types::HttpResponse>, ApiError>) -> ApiError {
    match res {
        Err(err) => err,
        Ok(_) => panic!("expected handler error"),
    }
}

fn png_chunk(chunk_type: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + data.len());
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
    out
}

fn make_rgba_png(rgba: [u8; 4]) -> Vec<u8> {
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&1u32.to_be_bytes());
    ihdr[4..8].copy_from_slice(&1u32.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 6;
    let raw = [0u8, rgba[0], rgba[1], rgba[2], rgba[3]];
    let mut z = vec![0x78, 0x9c];
    z.extend_from_slice(&deflate_fixed_huffman(&raw));
    z.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut png = Vec::from(PNG_SIGNATURE);
    png.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
    png.extend_from_slice(&png_chunk(b"IDAT", &z));
    png.extend_from_slice(&png_chunk(b"IEND", &[]));
    png
}

fn make_glb(json_doc: &Value, extra_chunk: Option<([u8; 4], &[u8])>) -> Vec<u8> {
    let raw = serde_json::to_vec(json_doc).expect("json");
    let padded_len = (raw.len() + 3) & !3;
    let mut json_chunk = raw;
    json_chunk.resize(padded_len, b' ');
    let extra_bytes = extra_chunk.map_or(0, |(_, d)| 8 + d.len());
    let total = 12 + 8 + json_chunk.len() + extra_bytes;
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(&0x4654_6c67u32.to_le_bytes());
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4e4f_534au32.to_le_bytes());
    out.extend_from_slice(&json_chunk);
    if let Some((tag, data)) = extra_chunk {
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&tag);
        out.extend_from_slice(data);
    }
    out
}

fn make_vrm_glb(license_name: &str) -> Vec<u8> {
    make_glb(
        &json!({
            "asset": { "version": "2.0" },
            "extensionsUsed": ["VRM"],
            "extensions": {
                "VRM": {
                    "meta": {
                        "title": "Test",
                        "author": "Studio",
                        "licenseName": license_name,
                        "allowedUserName": "Everyone",
                        "commercialUssageName": "Allow",
                        "violentUssageName": "Disallow",
                        "sexualUssageName": "Disallow"
                    }
                }
            }
        }),
        None,
    )
}

#[test]
fn matches_all_13_routes_and_rejects_unrelated_paths() {
    let valid = [
        "/api/creator/works/w1/vrm-cuts/vrmcut-11111111-1111-4111-8111-111111111111",
        "/api/creator/works/w1/asset-batches/layer-lift",
        "/api/creator/works/w1/assets/a1",
        "/api/creator/works/w1/assets/a1/content",
        "/api/creator/works/w1/assets/a1/storage-reference",
        "/api/creator/works/w1/assets/a1/content-url",
        "/api/creator/works/w1/assets/a1/generated/derived/ref1",
        "/api/creator/works/w1/assets/a1/generated/export/ref1/content-url",
        "/API/CREATOR/WORKS/w1/ASSETS/a1/GENERATED/derived/ref1/CONTENT-URL",
    ];
    for p in valid {
        assert!(matches_path(p), "expected match for {p}");
    }
    let invalid = [
        "/api/creator/works/w1/bg3d-bundles/capabilities",
        "/api/creator/works/w1/asset-batches/other",
        "/api/creator/works/w1/assets/a1/extra",
        "/api/creator/works/w1/assets/a1/generated/derived/ref1/extra",
        "/api/creator/assets/catalog",
    ];
    for p in invalid {
        assert!(!matches_path(p), "expected non-match for {p}");
    }
    assert_eq!(
        body_limit_for_path("/api/creator/works/w1/vrm-cuts/vrmcut-11111111-1111-4111-8111-111111111111"),
        BODY_LIMIT_WORK_VRM_CUT
    );
    assert_eq!(
        body_limit_for_path("/api/creator/works/w1/asset-batches/layer-lift"),
        BODY_LIMIT_WORK_LAYER_LIFT
    );
    assert_eq!(
        body_limit_for_path("/api/creator/works/w1/assets/a1"),
        BODY_LIMIT_DEFAULT
    );
}

#[test]
fn unauthenticated_requests_return_403_across_all_13_routes() {
    let state = make_state(Some(dead_pg_pool()));
    let anchor = "vrmcut-11111111-1111-4111-8111-111111111111";
    let routes = [
        (HttpMethod::Put, format!("/api/creator/works/w1/vrm-cuts/{anchor}")),
        (HttpMethod::Get, format!("/api/creator/works/w1/vrm-cuts/{anchor}")),
        (HttpMethod::Head, format!("/api/creator/works/w1/vrm-cuts/{anchor}")),
        (HttpMethod::Put, "/api/creator/works/w1/asset-batches/layer-lift".into()),
        (HttpMethod::Put, "/api/creator/works/w1/assets/a1".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1?elementType=image".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1/content?elementType=image".into()),
        (HttpMethod::Delete, format!("/api/creator/works/w1/assets/a1?elementType=image&expectedSha256={}", "a".repeat(64))),
        (HttpMethod::Put, "/api/creator/works/w1/assets/a1/generated/derived/r1".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1/storage-reference?elementType=image".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1/content-url?elementType=image".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1/generated/derived/r1".into()),
        (HttpMethod::Get, "/api/creator/works/w1/assets/a1/generated/derived/r1/content-url".into()),
        (HttpMethod::Delete, format!("/api/creator/works/w1/assets/a1/generated/derived/r1?expectedDigest=sha256:{}", "a".repeat(64))),
    ];
    for (method, path) in routes {
        let req = raw_req(method, &path, vec![], &[]);
        let err = expect_handle_err(handle(&state, &req, &ctx_anon()));
        assert_eq!(err.status, 403, "expected 403 for {path}");
        assert!(err
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn admission_off_blocks_mutating_routes_with_403_and_missing_pg_returns_503() {
    let prev = std::env::var(WORK_ASSET_ADMISSION_ENV).ok();
    std::env::remove_var(WORK_ASSET_ADMISSION_ENV);
    assert!(!is_admission_opted_in(None));
    assert!(is_admission_opted_in(Some(WORK_ASSET_ADMISSION_TOKEN)));

    let state = make_state(Some(dead_pg_pool()));
    let anchor = "vrmcut-11111111-1111-4111-8111-111111111111";
    for path in [
        format!("/api/creator/works/w1/vrm-cuts/{anchor}"),
        "/api/creator/works/w1/asset-batches/layer-lift".into(),
        "/api/creator/works/w1/assets/a1".into(),
        "/api/creator/works/w1/assets/a1/generated/derived/r1".into(),
    ] {
        let req = raw_req(HttpMethod::Put, &path, vec![], &[]);
        let err = expect_handle_err(handle(&state, &req, &ctx_user("u1")));
        assert_eq!(err.status, 403);
    }

    let no_pg = make_state(None);
    let err = expect_handle_err(handle(
        &no_pg,
        &raw_req(HttpMethod::Get, "/api/creator/works/w1/assets/a1?elementType=image", vec![], &[]),
        &ctx_user("u1"),
    ));
    assert_eq!(err.status, 503);
    assert!(require_private_storage().is_err());

    if let Some(v) = prev {
        std::env::set_var(WORK_ASSET_ADMISSION_ENV, v);
    }
}

#[test]
fn validates_image_glb_vrm_magic_sizes_and_scalar_grayscale_png() {
    let png = make_rgba_png([80, 80, 80, 255]);
    let admitted = admit_work_asset_payload("image", "image/png", &png).expect("png ok");
    assert_eq!(admitted.mime_type, "image/png");
    assert_eq!(admitted.intrinsic_image.as_ref().map(|i| (i.width, i.height, i.decoded_rgba_bytes)), Some((1, 1, 4)));
    assert!(verify_vrm_cut_png(&png, 1, 1, true).is_ok());

    let non_gray = make_rgba_png([80, 100, 80, 255]);
    assert!(verify_vrm_cut_png(&non_gray, 1, 1, true).is_err());
    let translucent = make_rgba_png([80, 80, 80, 128]);
    assert!(verify_vrm_cut_png(&translucent, 1, 1, true).is_err());

    assert!(admit_work_asset_payload("image", "image/jpeg", &png).is_err());
    assert!(admit_work_asset_payload("image", "image/gif", b"GIF89a\x01\x00\x01\x00").is_err());

    let mut apng = png.clone();
    let end_pos = apng.len() - 12;
    let actl = png_chunk(b"acTL", &[0, 0, 0, 1, 0, 0, 0, 0]);
    apng.splice(end_pos..end_pos, actl);
    assert!(admit_work_asset_payload("image", "image/png", &apng).is_err());

    // Static WebP VP8L 1x1
    let mut webp = Vec::new();
    webp.extend_from_slice(b"RIFF");
    webp.extend_from_slice(&18u32.to_le_bytes());
    webp.extend_from_slice(b"WEBP");
    webp.extend_from_slice(b"VP8L");
    webp.extend_from_slice(&5u32.to_le_bytes());
    webp.extend_from_slice(&[0x2f, 0, 0, 0, 0]);
    webp.push(0); // odd-length pad
    let vp8l_adm = admit_work_asset_payload("image", "image/webp", &webp).expect("vp8l ok");
    assert_eq!(vp8l_adm.intrinsic_image.as_ref().map(|i| (i.width, i.height, i.decoded_rgba_bytes)), Some((1, 1, 4)));
    let mut webp_bad_len = webp.clone();
    webp_bad_len[4..8].copy_from_slice(&19u32.to_le_bytes());
    assert!(admit_work_asset_payload("image", "image/webp", &webp_bad_len).is_err());
    // Static WebP VP8X + animation flag rejection
    let mut vp8l_padded = vec![0u8; 30];
    vp8l_padded[0..4].copy_from_slice(b"RIFF");
    vp8l_padded[8..12].copy_from_slice(b"WEBP");
    vp8l_padded[12..16].copy_from_slice(b"VP8X");
    vp8l_padded[16..20].copy_from_slice(&10u32.to_le_bytes());
    vp8l_padded[4..8].copy_from_slice(&22u32.to_le_bytes());
    let webp_adm = admit_work_asset_payload("image", "image/webp", &vp8l_padded).expect("vp8x ok");
    assert_eq!(webp_adm.mime_type, "image/webp");
    vp8l_padded[20] = 0x02; // animation flag
    assert!(admit_work_asset_payload("image", "image/webp", &vp8l_padded).is_err());

    // Size bounds
    let big_img = vec![0u8; WORK_ASSET_MAX_BYTES_IMAGE + 1];
    assert!(admit_work_asset_payload("image", "image/png", &big_img).is_err());
    let big_glb = vec![0u8; WORK_ASSET_MAX_BYTES_MODEL + 1];
    assert!(admit_work_asset_payload("background3d", "model/gltf-binary", &big_glb).is_err());
    assert_eq!(WORK_ASSET_GLB_MAX_JSON_BYTES, 2 * 1024 * 1024);

    // GLB / VRM
    let bg_glb = make_glb(&json!({ "asset": { "version": "2.0" } }), None);
    assert!(admit_work_asset_payload("background3d", "model/gltf-binary", &bg_glb).is_ok());
    assert!(admit_work_asset_payload("vrm", "model/gltf-binary", &bg_glb).is_err());
    let ext_uri_glb = make_glb(
        &json!({ "asset": { "version": "2.0" }, "buffers": [{ "uri": "https://evil.test/a.bin" }] }),
        None,
    );
    assert!(parse_glb_json(&ext_uri_glb).is_err());
    let vrm_cc0 = make_vrm_glb("CC0");
    assert!(admit_work_asset_payload("vrm", "model/vrm", &vrm_cc0).is_ok());
    let doc_cc0 = parse_glb_json(&vrm_cc0).expect("doc");
    let rec_cc0 = parse_vrm_license_metadata(&doc_cc0).expect("lic");
    let rights = json!({
        "schema": "toonstudio.vrm-project-archive-use-context",
        "version": 1,
        "confirmedByUser": true,
        "actorIdentity": { "verification": "user-attested", "avatarPermissionBasis": "other" },
        "attribution": { "verification": "user-attested", "commitment": "retain-exact-embedded-text-unchanged", "exactTexts": [""] },
        "content": { "excessivelyViolent": "absent", "excessivelySexual": "absent", "politicalOrReligious": "absent", "antisocialOrHate": "absent" }
    });
    assert!(is_archive_redistribution_authorized(&rec_cc0, &rights, false));
    let doc_prohib = parse_glb_json(&make_vrm_glb("Redistribution_Prohibited")).expect("doc");
    let rec_prohib = parse_vrm_license_metadata(&doc_prohib).expect("lic");
    assert!(!is_archive_redistribution_authorized(&rec_prohib, &rights, false));
}

#[test]
fn validates_ids_queries_quotas_storage_contract_and_sql_hygiene() {
    assert!(is_vrm_cut_reserved_asset_id("vrmcut-anything"));
    assert!(!is_vrm_cut_reserved_asset_id("asset-1"));
    assert!(is_vrm_cut_anchor_id("vrmcut-11111111-1111-4111-8111-111111111111"));
    assert!(!is_vrm_cut_anchor_id("vrmcut-not-a-uuid"));
    assert!(is_linked_3d_pass_server_asset_id(&format!("linked3d-pass-sha256-{}", "a".repeat(64))));
    assert!(!is_exact_asset_id("bad\nid"));
    assert!(is_exact_asset_id("layer-1"));

    assert_eq!(parse_expires_in_seconds(None), Ok(120));
    assert_eq!(parse_expires_in_seconds(Some("30")), Ok(30));
    assert_eq!(parse_expires_in_seconds(Some("300")), Ok(300));
    assert!(parse_expires_in_seconds(Some("29")).is_err());
    assert!(parse_expires_in_seconds(Some("301")).is_err());
    assert!(parse_expires_in_seconds(Some("abc")).is_err());
    assert!(parse_expires_in_seconds(Some("030")).is_err());

    assert!(parse_expected_sha256(&"a".repeat(64)).is_ok());
    assert!(parse_expected_sha256(&"A".repeat(64)).is_err());
    assert!(parse_expected_digest(&format!("sha256:{}", "a".repeat(64))).is_ok());
    assert!(parse_expected_digest(&"a".repeat(64)).is_err());

    let desc_ok = json!({
        "version": 1,
        "element": { "id": "a1", "type": "image", "x": 0, "y": 0, "width": 100, "height": 100, "rotation": 0 }
    })
    .to_string();
    assert!(parse_descriptor_json(&desc_ok, "a1", "image").is_ok());
    assert!(parse_descriptor_json(&desc_ok, "a2", "image").is_err());

    let ll_meta = json!({
        "version": 1,
        "batchId": "11111111-1111-4111-8111-111111111111",
        "assets": [
            { "role": "background", "assetId": "bg-1", "descriptor": { "version": 1, "element": { "id": "bg-1", "type": "image", "x": 0, "y": 0, "width": 1, "height": 1, "rotation": 0 } }, "expectedSha256": "a".repeat(64), "byteSize": 64, "width": 1, "height": 1 },
            { "role": "foreground", "assetId": "fg-1", "descriptor": { "version": 1, "element": { "id": "fg-1", "type": "image", "x": 0, "y": 0, "width": 1, "height": 1, "rotation": 0 } }, "expectedSha256": "b".repeat(64), "byteSize": 64, "width": 1, "height": 1 }
        ]
    });
    assert!(parse_layer_lift_batch_metadata(&ll_meta.to_string()).is_ok());

    // Contract version check (0024 upgraded by 0048 to v2 + providerId)
    let sha = "c".repeat(64);
    let obj_v2 = json!({
        "contractVersion": PRIVATE_OBJECT_STORAGE_CONTRACT_V2,
        "providerId": "cloudflare-r2",
        "purpose": "source",
        "digest": format!("sha256:{sha}"),
        "objectPath": format!("sha256/{}/{sha}", &sha[..2]),
        "byteLength": 10,
        "contentType": "image/png"
    });
    let parsed_obj = StorageObjectRef::from_json(&obj_v2).expect("v2 obj");
    assert_eq!(parsed_obj.contract_version, "toonspectrum.private-object-storage.v2");

    // Quotas & cleanup guards
    let dummy_write = WorkAssetWriteInput {
        work_id: "w1".into(),
        asset_id: "a1".into(),
        element_type: "image".into(),
        mime_type: "image/png".into(),
        descriptor: json!({ "version": 1, "element": { "id": "a1", "type": "image", "x": 0, "y": 0, "width": 1, "height": 1, "rotation": 0 } }),
        payload: vec![1, 2, 3],
        sha256: sha256_hex(&[1, 2, 3]),
        intrinsic_image: None,
        storage_object: parsed_obj,
    };
    let mut reserved = BTreeSet::new();
    assert!(plan_batch_upsert(std::slice::from_ref(&dummy_write), &[], &reserved, WORK_ASSET_MAX_ASSETS_PER_WORK, 0, 0).is_err());
    assert!(plan_batch_upsert(std::slice::from_ref(&dummy_write), &[], &reserved, 0, WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK, 0).is_err());
    reserved.insert("a1".into());
    assert!(plan_batch_upsert(&[dummy_write], &[], &reserved, 0, 0, 0).is_err());
    assert!(check_tombstone_quota(WORK_ASSET_MAX_TOMBSTONES_PER_WORK).is_err());
    assert!(check_tombstone_quota(WORK_ASSET_MAX_TOMBSTONES_PER_WORK - 1).is_ok());

    let cand = CleanupCandidate {
        element_type: "image".into(),
        sha256: "a".repeat(64),
        uploaded_by: Some("u1".into()),
    };
    assert!(matches!(plan_orphan_cleanup(Some(&cand), "u2", "image", &"a".repeat(64), false), Err(PgRwError::Forbidden(_))));
    assert!(matches!(plan_orphan_cleanup(Some(&cand), "u1", "image", &"a".repeat(64), true), Err(PgRwError::Conflict { .. })));
    assert!(!plan_linked_3d_pass_orphan_cleanup(Some(&cand), "u2", "image", &"a".repeat(64), false));
    assert!(crdt_bytes_may_reference_asset(&[b"scene-element:a1"], "a1"));
    assert!(!crdt_bytes_may_reference_asset(&[], "a1"));

    // SQL contract checks
    for (sql, n) in sql_contract_fixtures() {
        assert_no_runtime_ddl(sql);
        assert_sequential_placeholders(sql, n);
        assert_no_bare_for_update_on_join(sql);
        if sql.contains("to_char(") {
            assert_tz_utc_to_char(sql, r#""updatedAt""#);
        }
    }
    assert!(work_vrm_cut_bundled_digest("sample-vrm").is_some());
    assert!(work_vrm_cut_bundled_digest("missing-model").is_none());
}

#[test]
fn vrm_cut_prepare_rejects_bad_scene_and_accepts_minimal_bundled_cut() {
    let work_id = "w1";
    let page_id = "p1";
    let anchor_id = "vrmcut-11111111-1111-4111-8111-111111111111";
    let png = make_rgba_png([10, 20, 30, 255]);
    let scope_hash = sha256_hex(
        serde_json::to_string(&json!(["studio-work-vrm-cut:v1", work_id, page_id]))
            .expect("scope")
            .as_bytes(),
    );
    let actor = json!({
        "elementId": "actor-1",
        "vrmScene": {
            "kind": "studio-vrm-scene",
            "version": 6,
            "model": { "source": "bundled", "id": "sample-vrm", "name": "루미" },
            "pose": {
                "bones": {}, "yOffset": 0, "bodyRotationY": 0, "fingerOverrides": {},
                "translations": { "version": 1, "root": [0, 0, 0], "hips": [0, 0, 0], "spine": [0, 0, 0] },
                "ikConstraints": []
            },
            "expressions": {},
            "camera": { "projection": "perspective", "position": [0, 1, 3], "up": [0, 1, 0], "target": [0, 1, 0], "fovDegrees": 45, "near": 0.1, "far": 100 },
            "appearance": {},
            "rig": { "version": 1, "jointProfile": { "version": 1, "purpose": "stylized-drawing-reference-only", "id": "neutral" }, "fullBodyIk": false, "footPlant": false, "floorHeight": 0 },
            "props": [],
            "sceneProps": [],
            "lighting": { "intensity": 1, "colorTemp": 0.5, "directionDeg": 0 },
            "lightingTone": "studio",
            "physics": { "version": 1, "stiffnessScale": 1, "gravityScale": 1, "windDirectionDeg": 0, "windStrength": 0 },
            "env": "none",
            "render": { "width": 512, "height": 512, "transparentBackground": false, "backgroundColor": "#ffffff" },
            "surfacePaint": { "version": 1, "textures": [] }
        },
        "stageTransform": { "position": [0, 0, 0], "rotationY": 0 }
    });
    let source = json!({
        "characters": {},
        "scene": { "kind": "toonstudio.scene3d", "assets": [], "coordinateSystem": { "upAxis": "Y", "handedness": "right" } },
        "linkedVrm": { "version": 1, "documentScope": format!("sha256:{scope_hash}"), "characters": [actor] }
    });
    let source_hash = hash_scene3d_cut_value(&source).expect("hash");
    let scene = json!({
        "version": 3,
        "kind": "toonstudio.bg3d-scene",
        "nodes": [],
        "attachments": [],
        "camera": {},
        "output": {},
        "pinnedVersionedCut": {
            "id": "cut-1", "name": "컷", "status": "draft", "revision": 1,
            "source": source, "sourceHash": source_hash,
            "camera": { "near": 0.1, "far": 100 },
            "corrections": [], "performances": {}
        }
    });
    let scene_bytes = serde_json::to_vec(&scene).expect("scene bytes");
    let meta = json!({
        "version": 1,
        "pageId": page_id,
        "descriptor": { "version": 1, "element": { "id": anchor_id, "type": "image", "x": 0, "y": 0, "width": 1, "height": 1, "rotation": 0 } },
        "sceneSha256": sha256_hex(&scene_bytes),
        "compositeSha256": sha256_hex(&png),
        "bundledModels": [{ "id": "sample-vrm", "sha256": work_vrm_cut_bundled_digest("sample-vrm").expect("digest") }]
    });
    let scene_part = MultipartFilePart { bytes: scene_bytes, mime: "application/json".into(), original_name: "scene.json".into() };
    let comp_part = MultipartFilePart { bytes: png, mime: "image/png".into(), original_name: "composite.png".into() };
    let ok = prepare_work_vrm_cut_upload(work_id, anchor_id, &meta.to_string(), &scene_part, &comp_part, &[]);
    assert!(ok.is_ok(), "unexpected err: {:?}", ok.err());
    let wrong_work = prepare_work_vrm_cut_upload("other-work", anchor_id, &meta.to_string(), &scene_part, &comp_part, &[]);
    assert_eq!(wrong_work.expect_err("scope mismatch").status, 400);
}

#[test]
fn hash_scene3d_cut_value_matches_js_number_serialization() {
    let cases: &[(&str, Value, &str)] = &[
        ("zero", json!(0), "sha256:03fb05088b7a899256e411c3eae901c478a9d2ad499eee6fd8079244b1c37970"),
        ("neg_zero", json!(-0.0), "sha256:03fb05088b7a899256e411c3eae901c478a9d2ad499eee6fd8079244b1c37970"),
        ("int", json!(42), "sha256:70256343fd0b85ff3a60a20e6eaeb0971763ff195335722508aa22d5cb5d801e"),
        ("one_point_zero", json!(1.0), "sha256:16a5ee6ea1e06a369d5e9385ed83ae8e7974573ca3ed74d99cf307569f2dfe5c"),
        ("hundred", json!(100.0), "sha256:dca898a8f7c0e99a88cd1f5e98af719aa63e2b29cbefc8af10cdfd339cf1bf78"),
        ("one_half", json!(1.5), "sha256:5ea204df2870a373d8589026295e0408b5b46cfb2fba46282f5ff4d4ceee8739"),
        ("micro", json!(0.000001), "sha256:648485bcf49b56a8098fe5f5fd633795ebf05db8113e32685e9bec4c71fdb399"),
        ("sub_micro", json!(1e-7), "sha256:e8359d7994a166bba6665230dcf286e178181f7c2181068f0595edf03aad2df5"),
        ("micro_123", json!(1.23e-6), "sha256:25293df8e106cc0eb3718caaef5d4bde7d32019e2d37cded75523b56b8b5186e"),
        ("sub_micro_123", json!(1.23e-7), "sha256:897e5a7073c2ea961c58e9bcffcc223cdebd590c2f781c13e9706669d750a5d8"),
        ("neg_micro", json!(-0.000001), "sha256:78dc4531818ae5b777dc7798d562a5122babd59ef363d1ebc2be3316625e48aa"),
        ("neg_sub_micro", json!(-1e-7), "sha256:5c16df1291de77739611b72c6db4972d4f9c394c3d83d1ad15321c862fae9b58"),
        ("e20", json!(1e20), "sha256:24f02462b330a3c226a0b71cc807ba5ab6a5ac7e545ae8906079a4e44a6feeeb"),
        ("e21", json!(1e21), "sha256:57afcd31a917453e11e10f61b82d5911ba0539dd9f4c5a552f44f88a95c29b1b"),
        ("neg_e21", json!(-1e21), "sha256:4ede82819a0dd7ad184fe877f2036b760bdd80c114dcfebde2b098eb9b21eebe"),
        ("e20_123", json!(1.23e20), "sha256:9062934895843f955fb2d8112a1cf016622dd7a50a37b30ad01ba4d8f280f8e2"),
        ("e21_123", json!(1.23e21), "sha256:575f92c5a91cb54c277fb7ecb8523afc62afd40a36371d9702617ead54229ad3"),
        ("sum_01_02", json!(0.1 + 0.2), "sha256:d5210e46fb5a164e61190a0bf7268a11a4119e85bb91edde95bdcf2913e3d709"),
        ("min_subnormal", json!(5e-324), "sha256:318437821dfce9a0b7213d648bb805795ce230e0a16b2d428b3511bd63526577"),
        ("max_val", json!(f64::MAX), "sha256:f677f016276e21adeb71285287e76ff51369aff21a9364511f60dda6462b9b5d"),
        ("tie_05_125", json!(0.5_f64 + 2.0_f64.powi(-17)), "sha256:bd87cc1fa12b1f4a91ae7242010e70114f8ecafe85f5d2e0e312f05a6a7b6679"),
        ("neg_tie_05_125", json!(-(0.5_f64 + 2.0_f64.powi(-17))), "sha256:47f485ff59c9ec239e2168fb5964466db999b7d834951d35a4a2b6252dc20ed3"),
        ("tie_05_03", json!(0.5_f64 + 3.0_f64 * 2.0_f64.powi(-17)), "sha256:cc49b77995a6f73ea0ffe015da0ab5a9c5de84f4831ba5eb07e46af8915ca1ca"),
        ("tie_05_05", json!(0.5_f64 + 5.0_f64 * 2.0_f64.powi(-17)), "sha256:618f3b0fea7192a3172604f46caeffbbc4595e8da2072b0322a9503a55d24a27"),
        ("tie_05_07", json!(0.5_f64 + 7.0_f64 * 2.0_f64.powi(-17)), "sha256:d42ff24b2a637d02b58c5d35953af3463773ba4db523fed9997d4b2b82a838bf"),
        ("tie_05_09", json!(0.5_f64 + 9.0_f64 * 2.0_f64.powi(-17)), "sha256:fabc17869ea32a576fe6d6ff3630b3848d80703896a530f65ea18a8c3930ba8c"),
    ];
    for (label, value, expected) in cases {
        let actual = hash_scene3d_cut_value(value).expect("hash");
        assert_eq!(actual, *expected, "mismatch for {label}");
    }
    let composite = json!({
        "pos": [0.000001, -0.0, 1e-7],
        "scale": 1e21,
        "rot": 1.23e-6,
        "exact": 1e20,
    });
    assert_eq!(
        hash_scene3d_cut_value(&composite).expect("composite hash"),
        "sha256:eaf749539594a1a3e584c4f5c5799f54758fbecb65279261d54ed5969b2b6c8c"
    );
}
