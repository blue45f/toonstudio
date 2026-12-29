#![forbid(unsafe_code)]
//! `studio-raster-asset` 단위 테스트(가드·경로·멀티파트·엄격 PNG·Yjs v1 참조·삭제 규칙·SQL 위생·503 fail-closed).

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::thread;

use bytes::Bytes;
use serde_json::json;
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use super::crdt_refs::hydration_references_raster_asset;
use super::multipart::{
    parse_and_validate_write_context, parse_raster_upload_multipart,
    STUDIO_RASTER_ASSET_MAX_BYTES, STUDIO_RASTER_ASSET_MAX_WRITE_CONTEXT_BYTES,
};
use super::pg17_repo::{
    check_work_raster_quota, decode_tx_err, plan_orphan_cleanup, resolve_access,
    RasterCleanupCandidate, RasterCleanupReceipt, RasterRepoError,
    DELETE_RASTER_ASSET_EXACT_SQL, INSERT_RASTER_ASSET_RETURNING_SQL,
    LOCK_WORK_OWNER_FOR_UPDATE_SQL, SELECT_COLLAB_FOR_SHARE_SQL, SELECT_COLLAB_RO_SQL,
    SELECT_CRDT_SNAPSHOT_BYTES_SQL, SELECT_CRDT_UPDATE_BYTES_SQL,
    SELECT_RASTER_CLEANUP_CANDIDATE_SQL, SELECT_RASTER_CONTENT_SQL, SELECT_RASTER_META_SQL,
    SELECT_RASTER_USAGE_SQL, SELECT_WORK_OWNER_RO_SQL,
    STUDIO_RASTER_ASSET_MAX_ASSETS_PER_WORK, STUDIO_RASTER_ASSET_MAX_TOTAL_BYTES_PER_WORK,
};
use super::png_validate::{admit_raster_payload, verify_stored_png_integrity};
use super::{
    handle, is_admission_opted_in, is_raster_asset_item_path, map_repo_err, matches_path,
    ADMISSION_DISABLED_MSG, LOGIN_REQUIRED_MSG, STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_server_read::{read_http_request_with_guard, ReadOutcome};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_rw::studio_live::test_support::{assert_ro_lock_free, assert_zero_ddl};
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::routes::CoreState;
use crate::security_middleware::{
    body_limit_for_path, AuthSource, RequestContext, BODY_LIMIT_STUDIO_RASTER_ASSET,
};
use crate::storage::InMemoryStorage;

const ASSET_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ASSET_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

// Real Yjs 13.6.33 binary updates generated via `Y.encodeStateAsUpdate`.
const YJS_EMPTY: &str = "0000";
const YJS_UNRELATED: &str = "0103b8ab90bb0d00270108656c656d656e747304656c2d31012800b8ab90bb0d00046e6f7465017740616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161610801057061676573027702703176010372656677406161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616100";
const YJS_OP_PAYLOAD: &str = "01018ad9d0eb0d0028011873747564696f2d7261737465722d6f7065726174696f6e732431313131313131312d313131312d343131312d383131312d3131313131313131313131310177f6027b22737572666163654964223a22737572662d31222c226f7065726174696f6e223a7b226f7065726174696f6e4964223a2231313131313131312d313131312d343131312d383131312d313131313131313131313131222c2270617463686573223a5b7b22656666656374223a7b226b696e64223a22636f6d706f73697465222c227061796c6f6164223a7b2273636f7065223a22776f726b222c2261737365744964223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22736861323536223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22627974654c656e677468223a36382c226d6564696154797065223a22696d6167652f706e67222c227769647468223a312c22686569676874223a317d7d7d5d7d7d00";
const YJS_SNAP: &str = "010195b382f9050028011673747564696f2d7261737465722d737572666163657306737572662d3101774a7b2276657273696f6e223a312c22737572666163654964223a22737572662d31222c227769647468223a3132382c22686569676874223a3132382c2274696c6553697a65223a3132387d00";
const YJS_UPD_MASK: &str = "01019e9cfda50a0028011873747564696f2d7261737465722d6f7065726174696f6e732432323232323232322d323232322d343232322d383232322d3232323232323232323232320177ed047b22737572666163654964223a22737572662d31222c226f7065726174696f6e223a7b226f7065726174696f6e4964223a2232323232323232322d323232322d343232322d383232322d323232323232323232323232222c2270617463686573223a5b7b22656666656374223a7b226b696e64223a22636f6d706f73697465222c227061796c6f6164223a7b2273636f7065223a22776f726b222c2261737365744964223a2262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262222c22736861323536223a2262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262222c22627974654c656e677468223a36382c226d6564696154797065223a22696d6167652f706e67222c227769647468223a312c22686569676874223a317d7d2c2273656c656374696f6e4d61736b223a7b2273636f7065223a22776f726b222c2261737365744964223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22736861323536223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22627974654c656e677468223a36382c226d6564696154797065223a22696d6167652f706e67222c227769647468223a312c22686569676874223a317d7d5d7d7d00";
const YJS_CHECKPOINT: &str = "010194ae8ae4060028011973747564696f2d7261737465722d636865636b706f696e74732433333333333333332d333333332d343333332d383333332d3333333333333333333333330177c6027b22636865636b706f696e744964223a2233333333333333332d333333332d343333332d383333332d333333333333333333333333222c2274696c6573223a5b7b2274696c6558223a302c2274696c6559223a302c226173736574223a7b2273636f7065223a22776f726b222c2261737365744964223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22736861323536223a2261616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161616161222c22627974654c656e677468223a36382c226d6564696154797065223a22696d6167652f706e67222c227769647468223a312c22686569676874223a317d7d5d7d00";
const YJS_OP_DELETED: &str = "0101de95e4ce060028011873747564696f2d7261737465722d6f7065726174696f6e732434343434343434342d343434342d343434342d383434342d34343434343434343434343401772c7b22737572666163654964223a2273222c226f7065726174696f6e223a7b2270617463686573223a5b5d7d7d01de95e4ce06010001";
const YJS_WRONG_ROOT_TYPE: &str = "0101e6c38b980f0008011873747564696f2d7261737465722d6f7065726174696f6e730177017800";
const YJS_OP_OTHER: &str = "0101f1969ac30b0028011873747564696f2d7261737465722d6f7065726174696f6e732435353535353535352d353535352d343535352d383535352d3535353535353535353535350177f6027b22737572666163654964223a22737572662d31222c226f7065726174696f6e223a7b226f7065726174696f6e4964223a2235353535353535352d353535352d343535352d383535352d353535353535353535353535222c2270617463686573223a5b7b22656666656374223a7b226b696e64223a22636f6d706f73697465222c227061796c6f6164223a7b2273636f7065223a22776f726b222c2261737365744964223a2262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262222c22736861323536223a2262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262626262222c22627974654c656e677468223a36382c226d6564696154797065223a22696d6167652f706e67222c227769647468223a312c22686569676874223a317d7d7d5d7d7d00";

fn hex_decode(raw: &str) -> Vec<u8> {
    (0..raw.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&raw[i..i + 2], 16).expect("valid hex"))
        .collect()
}

fn push_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&out[start..]).to_be_bytes());
}

fn stored_zlib(raw: &[u8], trailing: &[u8]) -> Vec<u8> {
    assert!(raw.len() <= 65_535);
    let mut z = vec![0x78, 0x01, 0x01];
    let len = raw.len() as u16;
    z.extend_from_slice(&len.to_le_bytes());
    z.extend_from_slice(&(!len).to_le_bytes());
    z.extend_from_slice(raw);
    z.extend_from_slice(trailing);
    z.extend_from_slice(&adler32(raw).to_be_bytes());
    z
}

struct PngSpec<'a> {
    width: u32,
    height: u32,
    color_type: u8,
    interlace: u8,
    filter_byte: u8,
    extra_chunks: &'a [(&'a [u8; 4], &'a [u8])],
    trailing_zlib: &'a [u8],
}

fn build_png_custom(spec: PngSpec<'_>) -> Vec<u8> {
    let mut out = PNG_SIGNATURE.to_vec();
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&spec.width.to_be_bytes());
    ihdr.extend_from_slice(&spec.height.to_be_bytes());
    ihdr.extend_from_slice(&[8, spec.color_type, 0, 0, spec.interlace]);
    push_chunk(&mut out, b"IHDR", &ihdr);
    for (kind, data) in spec.extra_chunks {
        push_chunk(&mut out, kind, data);
    }
    let row_bytes = (spec.width as usize) * 4;
    let mut raw = Vec::with_capacity((row_bytes + 1) * (spec.height as usize));
    for _ in 0..spec.height {
        raw.push(spec.filter_byte);
        raw.resize(raw.len() + row_bytes, 0x7f);
    }
    let z = stored_zlib(&raw, spec.trailing_zlib);
    push_chunk(&mut out, b"IDAT", &z);
    push_chunk(&mut out, b"IEND", &[]);
    out
}

fn valid_rgba_png(width: u32, height: u32) -> Vec<u8> {
    build_png_custom(PngSpec {
        width,
        height,
        color_type: 6,
        interlace: 0,
        filter_byte: 0,
        extra_chunks: &[],
        trailing_zlib: &[],
    })
}

fn mk_state(admission: Option<&str>) -> CoreState {
    let cfg = ServerConfig::from_env_map(|k| {
        if k == "STUDIO_RASTER_ASSET_ADMISSION" {
            admission.map(str::to_string)
        } else {
            None
        }
    })
    .expect("config");
    CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory")
}

fn mk_ctx(user: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req_raster_test".into(),
        auth_user: user.map(|uid| VerifiedSession {
            user_id: uid.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: user.map(|_| AuthSource::Cookie),
    }
}

fn mk_req(
    method: HttpMethod,
    target: &str,
    headers: Vec<(&str, &str)>,
    body: Vec<u8>,
) -> HttpRequest {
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
        body: Bytes::from(body),
    }
}

type MultipartPart<'a> = (&'a str, Option<&'a str>, Option<&'a str>, &'a [u8]);

fn multipart_body(boundary: &str, parts: &[MultipartPart<'_>]) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, filename, mime, data) in parts {
        out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        match filename {
            Some(fname) => out.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{name}\"; filename=\"{fname}\"\r\n")
                    .as_bytes(),
            ),
            None => out.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{name}\"\r\n").as_bytes(),
            ),
        }
        if let Some(m) = mime {
            out.extend_from_slice(format!("Content-Type: {m}\r\n").as_bytes());
        }
        out.extend_from_slice(b"\r\n");
        out.extend_from_slice(data);
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    out
}

fn valid_write_context_json() -> String {
    json!({
        "version": 1,
        "policyVersion": 2,
        "grantIds": ["grant-1"],
        "creations": [],
        "restorations": []
    })
    .to_string()
}

#[test]
fn route_matching_and_body_limits_preserve_ids_and_collapse_slashes() {
    let manifest = format!("/API//creator//works/Work_AbC//raster-assets/{ASSET_A}/");
    let content = format!("/api/creator/works/w1/raster-assets/{ASSET_A}/content");
    assert!(matches_path(&manifest));
    assert!(is_raster_asset_item_path(&manifest));
    assert!(matches_path(&content));
    assert!(!is_raster_asset_item_path(&content));
    assert!(!matches_path("/api/creator/works/w1/raster-assets"));
    assert!(!matches_path(&format!("{content}/extra")));
    assert_eq!(
        body_limit_for_path(&format!("/api/creator/works/w1/raster-assets/{ASSET_A}")),
        BODY_LIMIT_STUDIO_RASTER_ASSET
    );
}

#[test]
fn admission_guard_fails_closed_before_handler_and_before_body_buffering() {
    assert!(!is_admission_opted_in(None));
    assert!(!is_admission_opted_in(Some("true")));
    assert!(!is_admission_opted_in(Some("VERIFIED-RENDERER-HANDOFF-V1")));
    assert!(is_admission_opted_in(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN)));

    let png = valid_rgba_png(2, 2);
    let sha = sha256_hex(&png);
    let path = format!("/api/creator/works/w1/raster-assets/{sha}");
    let body = multipart_body("BND", &[("file", Some("t.png"), Some("image/png"), &png)]);
    let req = mk_req(
        HttpMethod::Put,
        &path,
        vec![("content-type", "multipart/form-data; boundary=BND")],
        body,
    );

    // Raw x-user-id without ctx.auth_user must be rejected 403.
    let unauth_req = mk_req(
        HttpMethod::Put,
        &path,
        vec![
            ("content-type", "multipart/form-data; boundary=BND"),
            ("x-user-id", "spoofed-user"),
        ],
        vec![],
    );
    let err = handle(&mk_state(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN)), &unauth_req, &mk_ctx(None))
        .err()
        .expect("expected 403");
    assert_eq!(err.status, 403);
    assert_eq!(err.body["message"], LOGIN_REQUIRED_MSG);

    let err = handle(&mk_state(None), &req, &mk_ctx(Some("u1")))
        .err()
        .expect("expected 403");
    assert_eq!(err.status, 403);
    assert_eq!(err.body["message"], ADMISSION_DISABLED_MSG);

    // Verify HTTP reader rejects PUT before reading a single body byte when admission is off or unauthenticated.
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().expect("addr");
    let raw_off = format!(
        "PUT {path} HTTP/1.1\r\nHost: localhost\r\nCookie: sid=abc\r\nContent-Length: 99999999\r\n\r\n"
    );
    let raw_no_auth = format!(
        "PUT {path} HTTP/1.1\r\nHost: localhost\r\nX-User-Id: spoof\r\nContent-Length: 99999999\r\n\r\n"
    );
    for (raw, expected_msg) in [
        (raw_off, ADMISSION_DISABLED_MSG),
        (raw_no_auth, LOGIN_REQUIRED_MSG),
    ] {
        let sender = thread::spawn(move || {
            if let Ok(mut sock) = std::net::TcpStream::connect(addr) {
                let _ = sock.write_all(raw.as_bytes());
                let mut sink = [0u8; 8];
                let _ = sock.read(&mut sink);
            }
        });
        let (stream, _) = listener.accept().expect("accept");
        let mut reader = std::io::BufReader::new(stream);
        let mut scratch = Vec::new();
        let mut timeout = None;
        let stop = AtomicBool::new(false);
        let outcome =
            read_http_request_with_guard(&mut reader, &stop, &mut scratch, &mut timeout, false);
        drop(reader);
        let _ = sender.join();
        match outcome {
            ReadOutcome::Forbidden { message, .. } => assert_eq!(message, expected_msg),
            _ => panic!("expected pre-buffer ReadOutcome::Forbidden"),
        }
    }
}

#[test]
fn strict_png_validation_and_read_integrity_enforce_all_constraints() {
    let valid = valid_rgba_png(4, 3);
    let admitted = admit_raster_payload("image/png", &valid).expect("valid RGBA PNG");
    assert_eq!((admitted.width, admitted.height), (4, 3));
    assert_eq!(admitted.media_type, "image/png");
    assert!(admit_raster_payload("application/octet-stream", &valid).is_ok());
    assert!(admit_raster_payload("image/jpeg", &valid).is_err());

    assert!(verify_stored_png_integrity(
        &admitted.sha256,
        &admitted.sha256,
        &admitted.sha256,
        valid.len(),
        4,
        3,
        &valid
    ));
    assert!(!verify_stored_png_integrity(
        &admitted.sha256,
        &admitted.sha256,
        &admitted.sha256,
        valid.len(),
        5,
        3,
        &valid
    ));
    let mut tampered = valid.clone();
    let last_idx = tampered.len() - 1;
    tampered[last_idx] ^= 0xff;
    assert!(!verify_stored_png_integrity(
        &admitted.sha256,
        &admitted.sha256,
        &admitted.sha256,
        valid.len(),
        4,
        3,
        &tampered
    ));

    // Reject APNG chunks, interlaced, non-RGBA, bad filter byte, trailing zlib, bad CRC, dim 1025, reserved chunk bit.
    let apng = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[(b"acTL", &[0, 0, 0, 1, 0, 0, 0, 0])], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &apng).is_err());
    let fctl = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[(b"fcTL", &[0; 26])], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &fctl).is_err());
    let fdat = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[(b"fdAT", &[0; 8])], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &fdat).is_err());
    let interlaced = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 1, filter_byte: 0,
        extra_chunks: &[], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &interlaced).is_err());
    let rgb = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 2, interlace: 0, filter_byte: 0,
        extra_chunks: &[], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &rgb).is_err());
    let bad_filter = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 5,
        extra_chunks: &[], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &bad_filter).is_err());
    let bad_zlib_trail = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[], trailing_zlib: &[0xde, 0xad],
    });
    assert!(admit_raster_payload("image/png", &bad_zlib_trail).is_err());
    let too_wide = build_png_custom(PngSpec {
        width: 1025, height: 1, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &too_wide).is_err());
    let unknown_critical = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[(b"AbCD", &[1])], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &unknown_critical).is_err());
    let bad_reserved = build_png_custom(PngSpec {
        width: 2, height: 2, color_type: 6, interlace: 0, filter_byte: 0,
        extra_chunks: &[(b"tesT", &[1])], trailing_zlib: &[],
    });
    assert!(admit_raster_payload("image/png", &bad_reserved).is_err());

    let mut bad_crc = valid.clone();
    bad_crc[29] ^= 0x01;
    assert!(admit_raster_payload("image/png", &bad_crc).is_err());

    // Mismatched assetId must return 400 when admission is enabled.
    let path = format!("/api/creator/works/w1/raster-assets/{ASSET_B}");
    let body = multipart_body("BND", &[("file", Some("t.png"), Some("image/png"), &valid)]);
    let req = mk_req(
        HttpMethod::Put,
        &path,
        vec![("content-type", "multipart/form-data; boundary=BND")],
        body,
    );
    let err = handle(
        &mk_state(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN)),
        &req,
        &mk_ctx(Some("u1")),
    )
    .err()
    .expect("expected 400");
    assert_eq!(err.status, 400);
}

#[test]
fn multipart_enforces_limits_optional_write_context_and_binary_boundary() {
    let mut payload = valid_rgba_png(2, 2);
    payload.extend_from_slice(b"--BND-inside");
    let body = multipart_body(
        "BND",
        &[
            ("writeContext", None, None, valid_write_context_json().as_bytes()),
            ("file", Some("a.png"), Some("image/png"), &payload),
        ],
    );
    let req = mk_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", "multipart/form-data; boundary=BND")],
        body,
    );
    let parsed = parse_raster_upload_multipart(&req).expect("valid 2-part upload");
    assert_eq!(parsed.file_bytes, payload);
    assert!(parsed.write_context.is_some());

    // Oversized file -> 413
    let big = vec![0u8; STUDIO_RASTER_ASSET_MAX_BYTES + 1];
    let big_req = mk_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body("BND", &[("file", Some("big.png"), Some("image/png"), &big)]),
    );
    assert_eq!(parse_raster_upload_multipart(&big_req).unwrap_err().status, 413);

    // Oversized writeContext (> 48 KiB) -> 400
    let big_wc = "x".repeat(STUDIO_RASTER_ASSET_MAX_WRITE_CONTEXT_BYTES + 1);
    let wc_req = mk_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body(
            "BND",
            &[
                ("writeContext", None, None, big_wc.as_bytes()),
                ("file", Some("a.png"), Some("image/png"), b"png"),
            ],
        ),
    );
    assert_eq!(parse_raster_upload_multipart(&wc_req).unwrap_err().status, 400);

    // Extra field / >2 parts -> 400
    let extra_req = mk_req(
        HttpMethod::Put,
        "/upload",
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body(
            "BND",
            &[
                ("other", None, None, b"nope"),
                ("file", Some("a.png"), Some("image/png"), b"png"),
            ],
        ),
    );
    assert_eq!(parse_raster_upload_multipart(&extra_req).unwrap_err().status, 400);
    assert!(parse_and_validate_write_context("{bad").is_err());
    assert!(parse_and_validate_write_context(&json!({
        "version": 1, "policyVersion": 1, "grantIds": [], "creations": [], "restorations": []
    }).to_string()).is_err());
}

#[test]
fn yjs_v1_hydration_checker_matches_real_yjs_fixtures_and_fails_closed() {
    let empty = hex_decode(YJS_EMPTY);
    let unrelated = hex_decode(YJS_UNRELATED);
    let op_payload = hex_decode(YJS_OP_PAYLOAD);
    let snap = hex_decode(YJS_SNAP);
    let upd_mask = hex_decode(YJS_UPD_MASK);
    let checkpoint = hex_decode(YJS_CHECKPOINT);
    let op_deleted = hex_decode(YJS_OP_DELETED);
    let wrong_root = hex_decode(YJS_WRONG_ROOT_TYPE);
    let op_other = hex_decode(YJS_OP_OTHER);

    assert_eq!(hydration_references_raster_asset(Some(&empty), &[], ASSET_A), Ok(false));
    assert_eq!(hydration_references_raster_asset(Some(&unrelated), &[], ASSET_A), Ok(false));
    assert_eq!(hydration_references_raster_asset(Some(&op_other), &[], ASSET_A), Ok(false));
    assert_eq!(hydration_references_raster_asset(Some(&op_other), &[], ASSET_B), Ok(true));
    assert_eq!(hydration_references_raster_asset(Some(&op_payload), &[], ASSET_A), Ok(true));
    assert_eq!(
        hydration_references_raster_asset(Some(&snap), &[upd_mask.as_slice()], ASSET_A),
        Ok(true)
    );
    assert_eq!(hydration_references_raster_asset(Some(&checkpoint), &[], ASSET_A), Ok(true));

    // Malformed / deleted / wrong root type / trailing garbage must fail-closed.
    assert!(hydration_references_raster_asset(Some(&op_deleted), &[], ASSET_A).is_err());
    assert!(hydration_references_raster_asset(Some(&wrong_root), &[], ASSET_A).is_err());
    assert!(hydration_references_raster_asset(Some(b"\x01\xff"), &[], ASSET_A).is_err());
    let mut trailing = empty.clone();
    trailing.push(0x99);
    assert!(hydration_references_raster_asset(Some(&trailing), &[], ASSET_A).is_err());
}

#[test]
fn cleanup_rules_quotas_acl_fail_closed_503_and_sql_hygiene() {
    assert_eq!(resolve_access("o", "o", None, None, None), (true, true));
    assert_eq!(resolve_access("e", "o", Some("e"), Some("editor"), Some("active")), (true, true));
    assert_eq!(resolve_access("v", "o", Some("v"), Some("viewer"), Some("active")), (true, false));
    assert_eq!(resolve_access("p", "o", Some("p"), Some("editor"), Some("pending")), (false, false));

    assert!(check_work_raster_quota(STUDIO_RASTER_ASSET_MAX_ASSETS_PER_WORK - 1, 0, 1).is_ok());
    assert!(check_work_raster_quota(STUDIO_RASTER_ASSET_MAX_ASSETS_PER_WORK, 0, 1).is_err());
    assert!(check_work_raster_quota(0, STUDIO_RASTER_ASSET_MAX_TOTAL_BYTES_PER_WORK, 1).is_err());
    assert!(check_work_raster_quota(0, STUDIO_RASTER_ASSET_MAX_TOTAL_BYTES_PER_WORK - 1, 1).is_ok());

    let receipt = RasterCleanupReceipt {
        work_id: "w1".into(),
        asset_id: ASSET_A.into(),
        sha256: ASSET_A.into(),
        media_type: "image/png".into(),
        byte_length: 68,
        width: 2,
        height: 2,
    };
    let cand = RasterCleanupCandidate {
        asset_id: ASSET_A.into(),
        sha256: ASSET_A.into(),
        media_type: "image/png".into(),
        width: 2,
        height: 2,
        byte_length: 68,
        uploaded_by: Some("u1".into()),
    };
    assert_eq!(plan_orphan_cleanup(None, "u1", &receipt, false), Ok(false));
    let mut mismatch = cand.clone();
    mismatch.width = 3;
    assert_eq!(plan_orphan_cleanup(Some(&mismatch), "u1", &receipt, false), Ok(false));
    assert!(matches!(
        plan_orphan_cleanup(Some(&cand), "u2", &receipt, false),
        Err(RasterRepoError::Forbidden(_))
    ));
    let mut null_uploader = cand.clone();
    null_uploader.uploaded_by = None;
    assert!(matches!(
        plan_orphan_cleanup(Some(&null_uploader), "u1", &receipt, false),
        Err(RasterRepoError::Forbidden(_))
    ));
    assert!(matches!(
        plan_orphan_cleanup(Some(&cand), "u1", &receipt, true),
        Err(RasterRepoError::Conflict(_))
    ));
    assert_eq!(plan_orphan_cleanup(Some(&cand), "u1", &receipt, false), Ok(true));

    // 제한 편집자는 원래 업로드의 보상 정리만 할 수 있고 일반 편집 권한은 그대로 없다.
    for role in ["viewer", "commenter"] {
        assert_eq!(resolve_access("u1", "owner", Some("u1"), Some(role), Some("active")), (true, false));
        assert_eq!(plan_orphan_cleanup(Some(&cand), "u1", &receipt, false), Ok(true));
    }
    let source = include_str!("pg17_repo.rs");
    let cleanup = source.split("pub fn delete_unreferenced_raster_asset(").nth(1).unwrap();
    assert!(cleanup.contains("lock_scoped_work_tx(&tx, &actor, &receipt.work_id, true)"));
    assert!(cleanup.contains("plan_orphan_cleanup(existing.as_ref(), &actor, &receipt, durably_referenced)"));
    assert!(cleanup.contains("DELETE_RASTER_ASSET_EXACT_SQL"));

    // Fail-closed 503 when PG17 pool is absent.
    let state = mk_state(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN));
    let png = valid_rgba_png(2, 2);
    let sha = sha256_hex(&png);
    let base = format!("/api/creator/works/w1/raster-assets/{sha}");
    let put_req = mk_req(
        HttpMethod::Put,
        &base,
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body("BND", &[("file", Some("t.png"), Some("image/png"), &png)]),
    );
    let del_target = format!(
        "{base}?expectedSha256={sha}&mediaType=image%2Fpng&byteLength={}&width=2&height=2",
        png.len()
    );
    for req in [
        put_req,
        mk_req(HttpMethod::Get, &base, vec![], vec![]),
        mk_req(HttpMethod::Get, &format!("{base}/content"), vec![], vec![]),
        mk_req(HttpMethod::Delete, &del_target, vec![], vec![]),
    ] {
        let err = handle(&state, &req, &mk_ctx(Some("u1")))
            .err()
            .expect("expected 503");
        assert_eq!(err.status, 503);
    }
    // Strict delete query rejects extra param with 400.
    let bad_del = mk_req(HttpMethod::Delete, &format!("{del_target}&extra=1"), vec![], vec![]);
    assert_eq!(
        handle(&state, &bad_del, &mk_ctx(Some("u1")))
            .err()
            .expect("expected 400")
            .status,
        400
    );

    // SQL hygiene: zero DDL, lock-free READ ONLY selects, UTC ISO formatting.
    assert_zero_ddl(&[
        LOCK_WORK_OWNER_FOR_UPDATE_SQL,
        SELECT_WORK_OWNER_RO_SQL,
        SELECT_COLLAB_FOR_SHARE_SQL,
        SELECT_COLLAB_RO_SQL,
        SELECT_RASTER_META_SQL,
        SELECT_RASTER_CONTENT_SQL,
        SELECT_RASTER_USAGE_SQL,
        INSERT_RASTER_ASSET_RETURNING_SQL,
        SELECT_RASTER_CLEANUP_CANDIDATE_SQL,
        SELECT_CRDT_SNAPSHOT_BYTES_SQL,
        SELECT_CRDT_UPDATE_BYTES_SQL,
        DELETE_RASTER_ASSET_EXACT_SQL,
    ]);
    assert_ro_lock_free(&[
        SELECT_WORK_OWNER_RO_SQL,
        SELECT_COLLAB_RO_SQL,
        SELECT_RASTER_META_SQL,
        SELECT_RASTER_CONTENT_SQL,
    ]);
}

#[test]
fn scoped_write_context_maps_policy_conflict_409_forbidden_403_and_reaches_pg17_pool() {
    use crate::pg_rw::PgRwError;

    // PgRwError::Conflict(studio_scoped_policy_changed) -> HTTP 409 with code & policyVersion preserved.
    let conflict_err = map_repo_err(decode_tx_err(PgRwError::Conflict {
        code: Some("studio_scoped_policy_changed".into()),
        message: "policy changed".into(),
        details: Some(json!({ "policyVersion": 7 })),
    }));
    assert_eq!(conflict_err.status, 409);
    assert_eq!(conflict_err.body["code"], "studio_scoped_policy_changed");
    assert_eq!(conflict_err.body["policyVersion"], 7);

    // PgRwError::Forbidden -> HTTP 403.
    let forbidden_err = map_repo_err(decode_tx_err(PgRwError::Forbidden("denied".into())));
    assert_eq!(forbidden_err.status, 403);

    // Valid writeContext with empty creations/restorations bypasses the removed 503 stub and hits PG17 pool gate.
    let state = mk_state(Some(STUDIO_RASTER_ASSET_ADMISSION_OPT_IN_TOKEN));
    let png = valid_rgba_png(2, 2);
    let sha = sha256_hex(&png);
    let path = format!("/api/creator/works/w1/raster-assets/{sha}");
    let wc_ok_req = mk_req(
        HttpMethod::Put,
        &path,
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body(
            "BND",
            &[
                ("writeContext", None, None, valid_write_context_json().as_bytes()),
                ("file", Some("t.png"), Some("image/png"), &png),
            ],
        ),
    );
    let err = handle(&state, &wc_ok_req, &mk_ctx(Some("u1")))
        .err()
        .expect("expected pool-absent 503");
    assert_eq!(err.status, 503);
    assert_ne!(
        err.body.get("code").and_then(serde_json::Value::as_str),
        Some("studio_raster_scoped_write_unavailable")
    );

    // Non-empty creations/restorations must still reject with 403.
    let non_empty_wc = json!({
        "version": 1,
        "policyVersion": 2,
        "grantIds": ["grant-1"],
        "creations": [{ "kind": "surface", "id": "s1", "targetId": "t1" }],
        "restorations": []
    })
    .to_string();
    let wc_denied_req = mk_req(
        HttpMethod::Put,
        &path,
        vec![("content-type", "multipart/form-data; boundary=BND")],
        multipart_body(
            "BND",
            &[
                ("writeContext", None, None, non_empty_wc.as_bytes()),
                ("file", Some("t.png"), Some("image/png"), &png),
            ],
        ),
    );
    assert_eq!(
        handle(&state, &wc_denied_req, &mk_ctx(Some("u1")))
            .err()
            .expect("expected 403")
            .status,
        403
    );
}

#[test]
fn orphan_cleanup_preserves_original_uploader_compensation_and_denies_foreign_or_referenced() {
    let receipt = RasterCleanupReceipt {
        work_id: "w1".into(),
        asset_id: ASSET_A.into(),
        sha256: ASSET_A.into(),
        media_type: "image/png".into(),
        width: 2,
        height: 2,
        byte_length: 68,
    };
    let candidate = |uploaded_by: Option<&str>| RasterCleanupCandidate {
        asset_id: ASSET_A.into(),
        sha256: ASSET_A.into(),
        media_type: "image/png".into(),
        width: 2,
        height: 2,
        byte_length: 68,
        uploaded_by: uploaded_by.map(str::to_string),
    };
    // 원래 업로더(제한 편집 viewer/commenter 포함) + 미참조 -> 삭제 허용.
    assert_eq!(
        plan_orphan_cleanup(Some(&candidate(Some("viewer-uploader"))), "viewer-uploader", &receipt, false),
        Ok(true)
    );
    // 다른 계정·업로더 미기록(null) -> 403 거부.
    assert!(matches!(
        plan_orphan_cleanup(Some(&candidate(Some("viewer-uploader"))), "foreign-user", &receipt, false),
        Err(RasterRepoError::Forbidden(_))
    ));
    assert!(matches!(
        plan_orphan_cleanup(Some(&candidate(None)), "viewer-uploader", &receipt, false),
        Err(RasterRepoError::Forbidden(_))
    ));
    // CRDT 내구 참조가 남아 있으면 원래 업로더여도 409 충돌.
    assert!(matches!(
        plan_orphan_cleanup(Some(&candidate(Some("viewer-uploader"))), "viewer-uploader", &receipt, true),
        Err(RasterRepoError::Conflict(_))
    ));
    // SQL은 정확한 uploadedBy = $8::text 바인딩을 유지한다.
    assert!(DELETE_RASTER_ASSET_EXACT_SQL.contains(r#""uploadedBy" = $8::text"#));
}
