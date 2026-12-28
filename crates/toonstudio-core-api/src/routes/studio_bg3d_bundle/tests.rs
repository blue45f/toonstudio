#![forbid(unsafe_code)]

use std::net::TcpListener;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::{json, Value};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use super::media_verify::{parse_bg3d_artifact_multipart, verify_png_bytes, verify_scene_bytes};
use super::{
    handle, is_admission_opted_in, map_pg_err, matches_path, parse_and_verify_uploaded_object,
    require_role_param, verify_signed_read_url, ADMISSION_TOKEN, CACHE_PRIVATE_NO_STORE,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_read::PgReadSettings;
use crate::pg_rw::creator::bg3d_bundle_chain::{
    assert_chain_byte_count, build_bundle_receipt, build_sealed_chain, parse_scoped_write_context,
    quota_exceeded_error,
};
use crate::pg_rw::creator::bg3d_bundle_contract::{
    hash_canonical_json, parse_bundle_manifest, parse_object_reference, serialize_canonical_json,
    BG3D_ARTIFACT_ROLES, BG3D_PASS_ROLES, BG3D_PNG_MAX_BYTES, BG3D_SCENE_MAX_BYTES,
    BG3D_STATE_MAX_BYTES,
};
use crate::pg_rw::creator::bg3d_bundles::Bg3dBundleRecord;
use crate::pg_rw::PgRwPool;
use crate::pg_tls::PgConnectionMode;
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::routes::production_collaboration::gzip_response::deflate_fixed_huffman;
use crate::routes::CoreState;
use crate::security_middleware::{
    body_limit_for_path, ApiError, AuthSource, RequestContext, BODY_LIMIT_BG3D_BUNDLE_ARTIFACT,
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
        request_id: "req_bg3d_test".into(),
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
        request_id: "req_bg3d_anon".into(),
        auth_user: None,
        auth_source: None,
    }
}

fn png_chunk(chunk_type: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + data.len());
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let crc = crc32_ieee(&out[4..]);
    out.extend_from_slice(&crc.to_be_bytes());
    out
}

fn make_rgba_1x1_png(interlaced: bool) -> Vec<u8> {
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&1u32.to_be_bytes());
    ihdr[4..8].copy_from_slice(&1u32.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 6;
    ihdr[12] = u8::from(interlaced);
    let raw = [0u8, 10, 20, 30, 255];
    let mut zlib = vec![0x78, 0x9c];
    zlib.extend_from_slice(&deflate_fixed_huffman(&raw));
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut png = Vec::new();
    png.extend_from_slice(&PNG_SIGNATURE);
    png.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
    png.extend_from_slice(&png_chunk(b"IDAT", &zlib));
    png.extend_from_slice(&png_chunk(b"IEND", &[]));
    png
}

fn make_fixture(
    rev: &str,
    parent: Option<&str>,
    line_rev: u64,
    v2: bool,
    with_linked_vrm: bool,
) -> (Value, Vec<u8>, Vec<u8>) {
    let png = make_rgba_1x1_png(false);
    let png_hash = format!("sha256:{}", sha256_hex(&png));
    let camera = json!({ "position": [0, 1, 5], "target": [0, 1, 0], "fovDegrees": 50 });
    let output = json!({
        "sixPassLt": {
            "version": 1,
            "shadowOpacity": 0.68,
            "depthFogOpacity": 0.32,
            "fogNearMeters": 4,
            "fogFarMeters": 25,
            "fogTintHex": "#fed7aa"
        }
    });
    let mut scene_val = json!({
        "kind": "toonstudio.bg3d-scene",
        "version": 4,
        "camera": camera,
        "output": output,
        "nodes": [],
        "shots": [{ "id": "shot-one" }],
        "activeShotId": "shot-one",
        "attachments": [],
    });
    if with_linked_vrm {
        scene_val["pinnedVersionedCut"] = json!({
            "source": { "linkedVrm": { "version": 1, "characters": [{ "elementId": "actor-a" }] } }
        });
    }
    let scene_bytes = serde_json::to_vec(&scene_val).expect("serialize scene");
    let scene_hash = format!("sha256:{}", sha256_hex(&scene_bytes));
    let artifact = json!({
        "contentHash": png_hash,
        "byteSize": png.len(),
        "mimeType": "image/png",
        "width": 1,
        "height": 1,
    });
    let layers: Vec<Value> = BG3D_PASS_ROLES
        .iter()
        .map(|role| {
            json!({
                "role": role,
                "elementId": format!("element-{role}"),
                "artifact": artifact,
                "blendMode": "normal",
                "opacity": 1,
                "visible": true,
            })
        })
        .collect();
    let mut manifest = json!({
        "contract": if v2 { "toonstudio.bg3d-sixpass-bundle.v2" } else { "toonstudio.bg3d-sixpass-bundle.v1" },
        "version": if v2 { 2 } else { 1 },
        "minimumReaderCapability": if v2 { "bg3d-sixpass-bundle.v2" } else { "bg3d-sixpass-bundle.v1" },
        "minimumProjectVersion": 5,
        "bundleId": "bundle-one",
        "renderRevisionId": rev,
        "parentRevisionId": parent,
        "linePassRevision": line_rev,
        "pageId": "page-one",
        "groupId": "group-one",
        "anchorElementId": "element-main-line",
        "width": 1,
        "height": 1,
        "cameraHash": hash_canonical_json(&camera).expect("camera hash"),
        "outputSettingsHash": hash_canonical_json(&output).expect("output hash"),
        "scene": {
            "documentVersion": 4,
            "contentHash": scene_hash,
            "byteSize": scene_bytes.len(),
            "mimeType": "application/json",
            "activeShotId": "shot-one",
        },
        "layers": layers,
    });
    if v2 {
        manifest["workVrmCut"] = json!({
            "anchorId": "vrmcut-550e8400-e29b-41d4-a716-446655440000",
            "sceneSha256": "a".repeat(64),
            "compositeSha256": "b".repeat(64),
        });
    }
    (manifest, png, scene_bytes)
}

fn unreachable_pool_with_secret() -> PgRwPool {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let port = listener.local_addr().expect("local addr").port();
    drop(listener);
    let dsn = format!("{}://bg3d_u:S3cr3tBg3dPw@127.0.0.1:{port}/toonstudio?sslmode=disable", "postgres");
    PgRwPool::from_settings(&PgReadSettings {
        dsn,
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("build pool")
}

fn assert_no_store_err(err: &ApiError) {
    assert!(err.headers.iter().any(|(k, v)| {
        k.eq_ignore_ascii_case("cache-control") && v == CACHE_PRIVATE_NO_STORE
    }));
}

fn multipart_body(boundary: &str, file_bytes: &[u8], mime: &str, write_ctx: Option<&str>) -> Vec<u8> {
    let mut out = Vec::new();
    if let Some(wc) = write_ctx {
        out.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"writeContext\"\r\n\r\n{wc}\r\n")
                .as_bytes(),
        );
    }
    out.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"pass.bin\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    out.extend_from_slice(file_bytes);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}

#[test]
fn route_matching_and_body_limit_cover_all_seven_endpoints() {
    for target in [
        "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1",
        "/api//creator//works/WorkA//bg3d-bundles/BunB//revisions/RevC//artifacts/main-line",
        "/API/creator/works/w1/BG3D-BUNDLES/b1/revisions/r1/seal",
        "/api/creator/works/w1/bg3d-bundles/b1/sealed-chain",
        "/api/creator/works/w1/bg3d-bundles/capabilities",
    ] {
        assert!(matches_path(target), "should match {target}");
    }
    assert!(!matches_path("/api/creator/works/w1/bg3d-bundles"));
    assert!(!matches_path("/api/creator/works/w1/bg3d-bundles/b1/other"));
    assert_eq!(
        body_limit_for_path("/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color"),
        BODY_LIMIT_BG3D_BUNDLE_ARTIFACT
    );
    assert!(BODY_LIMIT_BG3D_BUNDLE_ARTIFACT > BG3D_PNG_MAX_BYTES as usize);
    for role in BG3D_ARTIFACT_ROLES {
        assert_eq!(require_role_param(role).unwrap(), role);
    }
    assert_eq!(require_role_param("invalid").unwrap_err().status, 400);
    assert_eq!(require_role_param("MAIN-LINE").unwrap_err().status, 400);
}

#[test]
fn canonical_json_and_manifest_v1_v2_validation() {
    let sample = json!({ "z": 1.0, "a": -0.0, "m": [2, 1.0, { "b": true, "a": null }] });
    assert_eq!(
        serialize_canonical_json(&sample).unwrap(),
        r#"{"a":0,"m":[2,1,{"a":null,"b":true}],"z":1}"#
    );
    let (v1_val, _, _) = make_fixture("rev-1", None, 1, false, false);
    let mut v1_no_line_rev = v1_val.clone();
    v1_no_line_rev.as_object_mut().unwrap().remove("linePassRevision");
    let parsed_v1 = parse_bundle_manifest(&v1_no_line_rev).expect("default linePassRevision=1");
    assert_eq!(parsed_v1.line_pass_revision, 1);
    assert_eq!(parsed_v1.version, 1);

    let (v2_val, _, _) = make_fixture("rev-2", None, 1, true, true);
    assert_eq!(parse_bundle_manifest(&v2_val).unwrap().version, 2);

    let mut bad_layers = v1_val.clone();
    bad_layers["layers"].as_array_mut().unwrap().pop();
    assert!(parse_bundle_manifest(&bad_layers).is_err());

    let mut bad_anchor = v1_val.clone();
    bad_anchor["anchorElementId"] = json!("missing-el");
    assert!(parse_bundle_manifest(&bad_anchor).is_err());

    let mut bad_self_parent = v1_val.clone();
    bad_self_parent["parentRevisionId"] = json!("rev-1");
    assert!(parse_bundle_manifest(&bad_self_parent).is_err());

    let mut bad_v2 = v2_val;
    bad_v2.as_object_mut().unwrap().remove("workVrmCut");
    assert!(parse_bundle_manifest(&bad_v2).is_err());
}

#[test]
fn png_and_scene_verification_catch_tampering_and_vrm_rules() {
    let png = make_rgba_1x1_png(false);
    assert!(verify_png_bytes(&png, 1, 1).is_ok());
    let interlaced = make_rgba_1x1_png(true);
    assert!(verify_png_bytes(&interlaced, 1, 1).is_ok());
    assert!(verify_png_bytes(&png, 2, 1).is_err());

    let mut bad_crc = png.clone();
    let last = bad_crc.len() - 1;
    bad_crc[last] ^= 1;
    assert!(verify_png_bytes(&bad_crc, 1, 1).is_err());

    let mut apng = Vec::new();
    apng.extend_from_slice(&PNG_SIGNATURE);
    let ihdr = &png[16..29];
    apng.extend_from_slice(&png_chunk(b"IHDR", ihdr));
    apng.extend_from_slice(&png_chunk(b"acTL", &[0, 0, 0, 1, 0, 0, 0, 0]));
    apng.extend_from_slice(&png[33..]);
    assert!(verify_png_bytes(&apng, 1, 1).is_err());

    let (v1_manifest, _, v1_scene) = make_fixture("r1", None, 1, false, false);
    let m1 = parse_bundle_manifest(&v1_manifest).unwrap();
    assert_eq!(verify_scene_bytes(&m1, &v1_scene, true).unwrap(), None);

    let (v1_with_vrm, _, v1_vrm_scene) = make_fixture("r1", None, 1, false, true);
    let m1_vrm = parse_bundle_manifest(&v1_with_vrm).unwrap();
    assert!(verify_scene_bytes(&m1_vrm, &v1_vrm_scene, true).is_err());

    let (v2_manifest, _, v2_scene) = make_fixture("r1", None, 1, true, true);
    let m2 = parse_bundle_manifest(&v2_manifest).unwrap();
    let linked_hash = verify_scene_bytes(&m2, &v2_scene, true).unwrap();
    assert!(linked_hash.as_deref().is_some_and(|h| h.starts_with("sha256:")));

    let mut bad_cam = v1_manifest;
    bad_cam["cameraHash"] = json!(format!("sha256:{}", "0".repeat(64)));
    let m_bad = parse_bundle_manifest(&bad_cam).unwrap();
    assert!(verify_scene_bytes(&m_bad, &v1_scene, true).is_err());
}

#[test]
fn sealed_chain_validates_order_forks_cycles_and_receipt_hides_locators() {
    let (v1, _, _) = make_fixture("rev-1", None, 1, false, false);
    let (v2, _, _) = make_fixture("rev-2", Some("rev-1"), 1, false, false);
    let (v2_fork, _, _) = make_fixture("rev-2b", Some("rev-1"), 1, false, false);
    let (v2_bad_line, _, _) = make_fixture("rev-2", Some("rev-1"), 2, false, false);
    let m1 = parse_bundle_manifest(&v1).unwrap();
    let m2 = parse_bundle_manifest(&v2).unwrap();
    let m2_fork = parse_bundle_manifest(&v2_fork).unwrap();
    let m2_bad = parse_bundle_manifest(&v2_bad_line).unwrap();

    let (empty_tip, empty_chain) = build_sealed_chain("w1", "bundle-one", &[]).unwrap();
    assert_eq!(empty_tip, None);
    assert_eq!(empty_chain["sealedTipRevisionId"], Value::Null);

    let (tip, chain) = build_sealed_chain("w1", "bundle-one", &[m2.clone(), m1.clone()]).unwrap();
    assert_eq!(tip.as_deref(), Some("rev-2"));
    assert_eq!(chain["revisions"][0]["renderRevisionId"], json!("rev-1"));
    assert_eq!(chain["revisions"][1]["renderRevisionId"], json!("rev-2"));

    assert!(build_sealed_chain("w1", "bundle-one", &[m1.clone(), m1.clone()]).is_err());
    assert!(build_sealed_chain("w1", "bundle-one", &[m1.clone(), m2.clone(), m2_fork]).is_err());
    assert!(build_sealed_chain("w1", "bundle-one", &[m2]).is_err());
    assert!(build_sealed_chain("w1", "bundle-one", &[m1.clone(), m2_bad]).is_err());

    let m_hash = hash_canonical_json(&m1.normalized).unwrap();
    let receipt = build_bundle_receipt(
        "w1",
        "sealed",
        &m1,
        &m_hash,
        Some("2026-12-28T00:00:00.000Z"),
        BG3D_ARTIFACT_ROLES.to_vec(),
    );
    let serialized = receipt.to_string();
    assert!(!serialized.contains("objectPath"));
    assert!(!serialized.contains("providerId"));
    assert!(!serialized.contains("bucket"));
    assert!(!serialized.contains("signedRead"));
    assert_eq!(receipt["receipt"]["scope"], json!("work"));

    let q_err = map_pg_err(quota_exceeded_error("storage"));
    assert_eq!(q_err.status, 413);
    assert_eq!(q_err.body["code"], json!("studio_bg3d_bundle_quota"));
    assert_eq!(q_err.body["quota"], json!("storage"));
    assert!(q_err.body.get("__httpStatus").is_none());

    let too_big = map_pg_err(assert_chain_byte_count(BG3D_STATE_MAX_BYTES + 1).unwrap_err());
    assert_eq!(too_big.status, 413);
    assert_eq!(too_big.body["code"], json!("studio_bg3d_bundle_chain_too_large"));
}

#[test]
fn multipart_parser_and_storage_helpers_enforce_bounds_and_locators() {
    let boundary = "----Bg3dBoundary";
    let mut payload = make_rgba_1x1_png(false);
    payload.extend_from_slice(b"--");
    payload.extend_from_slice(boundary.as_bytes());
    let wc = json!({
        "version": 1,
        "policyVersion": 2,
        "grantIds": ["grant-1"],
        "creations": [],
        "restorations": [],
    });
    assert!(parse_scoped_write_context(&wc).is_ok());
    let raw_no_wc = multipart_body(boundary, &payload, "image/png", None);
    let req = raw_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", &format!("multipart/form-data; boundary={boundary}"))],
        &raw_no_wc,
    );
    let parsed = parse_bg3d_artifact_multipart(&req, "color").expect("optional writeContext ok");
    assert_eq!(parsed.file_bytes, payload);
    assert!(parsed.write_context_raw.is_none());

    let wc_str = wc.to_string();
    let raw_with_wc = multipart_body(boundary, &payload, "image/png", Some(&wc_str));
    let req_wc = raw_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", &format!("multipart/form-data; boundary={boundary}"))],
        &raw_with_wc,
    );
    assert!(parse_bg3d_artifact_multipart(&req_wc, "color").unwrap().write_context_raw.is_some());

    let oversize_scene = vec![b'x'; (BG3D_SCENE_MAX_BYTES as usize) + 1];
    let raw_big_scene = multipart_body(boundary, &oversize_scene, "application/json", None);
    let req_big = raw_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", &format!("multipart/form-data; boundary={boundary}"))],
        &raw_big_scene,
    );
    assert_eq!(parse_bg3d_artifact_multipart(&req_big, "scene").unwrap_err().status, 413);

    let (v1, png, _) = make_fixture("r1", None, 1, false, false);
    let manifest = parse_bundle_manifest(&v1).unwrap();
    let manifest_hash = hash_canonical_json(&manifest.normalized).unwrap();
    let record = Bg3dBundleRecord {
        manifest,
        manifest_hash,
        state: "prepared".into(),
        sealed_at: None,
        linked_vrm_hash: None,
        artifacts: vec![],
    };
    let hex = sha256_hex(&png);
    let good_obj = json!({
        "contractVersion": "toonspectrum.private-object-storage.v2",
        "providerId": "cloudflare-r2",
        "purpose": "source",
        "digest": format!("sha256:{hex}"),
        "objectPath": format!("sha256/{}/{hex}", &hex[..2]),
        "byteLength": png.len(),
        "contentType": "image/png",
    });
    assert!(parse_and_verify_uploaded_object(&good_obj, &record, "color").is_ok());
    assert!(parse_object_reference(&json!({
        "contractVersion": "toonspectrum.supabase-object-storage.v1",
        "purpose": "source",
        "digest": format!("sha256:{hex}"),
        "objectPath": format!("sha256/{}/{hex}", &hex[..2]),
        "byteLength": png.len(),
        "contentType": "image/png",
    }))
    .is_ok());
    let mut bad_obj = good_obj;
    bad_obj["purpose"] = json!("derived");
    assert_eq!(parse_and_verify_uploaded_object(&bad_obj, &record, "color").unwrap_err().status, 503);

    let now = unix_timestamp_ms();
    assert!(verify_signed_read_url("https://r2.example/x?sig=1", now + 120_000, now));
    assert!(!verify_signed_read_url("http://r2.example/x?sig=1", now + 60_000, now));
    assert!(!verify_signed_read_url("https://user:pass@r2.example/x", now + 60_000, now));
    assert!(!verify_signed_read_url("https://r2.example/x", now + 120_001, now));
    assert!(!verify_signed_read_url("https://r2.example/x", now, now));
}

fn expect_handle_err(res: Result<Option<crate::http_types::HttpResponse>, ApiError>) -> ApiError {
    match res {
        Err(err) => err,
        Ok(_) => panic!("expected handler error"),
    }
}

#[test]
fn auth_admission_guard_and_fail_closed_503_before_io() {
    assert!(is_admission_opted_in(Some(ADMISSION_TOKEN)));
    assert!(!is_admission_opted_in(Some("true")));
    assert!(!is_admission_opted_in(None));

    // PG17 풀 미연결 -> 모든 7개 경로 503 fail-closed
    let no_pg_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "in-memory",
    );
    for (method, target) in [
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1"),
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color"),
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/seal"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/sealed-chain"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/capabilities"),
    ] {
        let err = expect_handle_err(handle(
            &no_pg_state,
            &raw_req(method, target, vec![], b""),
            &ctx_user("u1"),
        ));
        assert_eq!(err.status, 503, "expected 503 for {target}");
        assert_no_store_err(&err);
    }

    // PG17 풀 연결(unreachable): 익명 요청은 본문 파싱 전에 403
    let mut pg_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "pg17-direct",
    );
    pg_state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    pg_state.pg_rw = Some(Arc::new(unreachable_pool_with_secret()));

    for (method, target) in [
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1"),
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color"),
        (HttpMethod::Put, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/seal"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/b1/sealed-chain"),
        (HttpMethod::Get, "/api/creator/works/w1/bg3d-bundles/capabilities"),
    ] {
        let err = expect_handle_err(handle(
            &pg_state,
            &raw_req(method, target, vec![], b"{broken"),
            &ctx_anon(),
        ));
        assert_eq!(err.status, 403, "expected 403 for anon {target}");
        assert_no_store_err(&err);
    }

    // admission 비활성 -> 3개 PUT 경로는 본문/multipart 파싱 전에 403
    for target in [
        "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1",
        "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/artifacts/color",
        "/api/creator/works/w1/bg3d-bundles/b1/revisions/r1/seal",
    ] {
        let err = expect_handle_err(handle(
            &pg_state,
            &raw_req(HttpMethod::Put, target, vec![], b"{broken"),
            &ctx_user("u1"),
        ));
        assert_eq!(err.status, 403, "expected 403 with admission off on {target}");
        assert_no_store_err(&err);
    }

    // PG unreachable -> 503이며 DSN 비밀번호가 응답에 새지 않아야 함
    let err = expect_handle_err(handle(
        &pg_state,
        &raw_req(
            HttpMethod::Get,
            "/api/creator/works/w1/bg3d-bundles/capabilities?manifestVersion=2",
            vec![],
            b"",
        ),
        &ctx_user("u1"),
    ));
    assert_eq!(err.status, 503);
    assert_no_store_err(&err);
    assert!(!err.body.to_string().contains("S3cr3tBg3dPw"));
}
