#![forbid(unsafe_code)]
//! 보안·정합성 감사 항목(H-5b, H-6b, M-5) 회귀 방지 단위 테스트.

use std::sync::Arc;

use serde_json::json;

use super::image_sanitizer::{crc32_ieee, validate_and_sanitize_image, UploadedReviewFile};
use super::tests::{
    asset_manifest, body_json, header_val, make_req, publish_one, setup_env, user_ctx,
    HandleResultExt,
};
use super::tests_review_attachments::{build_png, multipart_req};
use super::types::{
    MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES, MARKET_ATTACHMENT_RUNTIME_MAX_BYTES,
};
use super::*;
use crate::config::ServerConfig;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::HttpMethod;
use crate::routes::CoreState;
use crate::rust_db_adapter::RustDbStorage;
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

fn png_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + 12);
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
    out
}

fn build_png_with_chunks(w: u32, h: u32, extras: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&w.to_be_bytes());
    ihdr[4..8].copy_from_slice(&h.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 6;
    out.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
    for (k, d) in extras {
        out.extend_from_slice(&png_chunk(k, d));
    }
    out.extend_from_slice(&png_chunk(b"IDAT", &[0x78, 0x9c, 0x63, 0, 0, 0, 1, 0, 1]));
    out.extend_from_slice(&png_chunk(b"IEND", &[]));
    out
}

fn jpeg_seg(marker: u8, payload: &[u8]) -> Vec<u8> {
    let len = (payload.len() + 2) as u16;
    let mut out = Vec::with_capacity(payload.len() + 4);
    out.extend_from_slice(&[0xff, marker]);
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(payload);
    out
}

pub(super) fn seed_rust_db_user(db: &RustDbStorage, id: &str, role: &str, status: &str) {
    db.create_user(UserRecord {
        id: id.into(),
        email: format!("{id}@example.test"),
        name: Some(format!("작가-{id}")),
        image: None,
        avatar: String::new(),
        role: role.into(),
        status: status.into(),
        password_hash: None,
        email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
        session_version: 1,
        linked_providers: Default::default(),
        created_at: "2026-01-15T00:00:00.000Z".into(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    })
    .expect("seed rust_db user");
}

#[test]
fn h5b_reserved_social_id_case_insensitive_and_trimmed() {
    assert!(is_market_social_reserved_id(
        "  TOONSPECTRUM:MARKET-PACKAGE:abc123  "
    ));
    assert!(is_market_social_reserved_id("\tMarket-Comment:999\n"));
    assert!(is_market_social_reserved_id("  MARKET-REVIEW:rev-42 "));
    assert!(is_market_social_reserved_id("  Market-Review "));
    assert!(is_market_social_reserved_id("MARKET-REVIEW-xyz"));
    assert!(!is_market_social_reserved_id("  title-123  "));
    assert!(!is_market_social_reserved_id(""));
}

#[test]
fn h6b_runtime_expiry_sweep_caps_and_attach_quota_release() {
    let rt = CreatorMarketplaceAttachmentRuntime::new();
    let five_mib = 5 * 1024 * 1024;
    let four_mib = 4 * 1024 * 1024;

    // 1) 만료 스윕 검증
    rt.put_bytes("exp-1", vec![1u8; four_mib], Some(1_000), "user-a", 500)
        .expect("put exp-1");
    assert_eq!(rt.total_bytes(), four_mib);
    assert_eq!(rt.user_draft_bytes("user-a"), four_mib);
    assert_eq!(rt.sweep_expired(999), 0);
    assert_eq!(rt.sweep_expired(1_000), 1);
    assert_eq!(rt.total_bytes(), 0);
    assert_eq!(rt.user_draft_bytes("user-a"), 0);
    assert!(rt.get_bytes("exp-1", 1_000).is_none());

    // 2) 사용자당 미첨부 임시 저장 상한(20 MiB) 검증
    for i in 0..4 {
        rt.put_bytes(
            &format!("ua-{i}"),
            vec![2u8; five_mib],
            Some(10_000),
            "user-a",
            1_000,
        )
        .expect("within 20 MiB");
    }
    assert_eq!(
        rt.user_draft_bytes("user-a"),
        MARKET_ATTACHMENT_PER_USER_DRAFT_MAX_BYTES
    );
    let over_user = rt
        .put_bytes("ua-over", vec![3u8; 1], Some(10_000), "user-a", 1_000)
        .expect_err("over 20 MiB draft cap");
    assert_eq!(over_user.status, 429);
    assert_eq!(over_user.body["code"], "review_attachment_draft_quota_exceeded");

    // 3) 후기 첨부 시 expires_at_ms=None 전환 + 사용자 임시 쿼터 해제 + 만료 스윕 보호
    rt.mark_attached("ua-0");
    assert_eq!(rt.user_draft_bytes("user-a"), 15 * 1024 * 1024);
    assert_eq!(rt.total_bytes(), 20 * 1024 * 1024);
    rt.put_bytes("ua-4", vec![4u8; five_mib], Some(10_000), "user-a", 1_000)
        .expect("quota released after attach");
    assert_eq!(rt.total_bytes(), 25 * 1024 * 1024);

    // 만료 시점 이후 스윕: 미첨부 4건만 회수되고 첨부 완료된 ua-0은 유지
    assert_eq!(rt.sweep_expired(10_000), 4);
    assert_eq!(rt.user_draft_bytes("user-a"), 0);
    assert_eq!(rt.total_bytes(), five_mib);
    assert!(rt.get_bytes("ua-0", 999_999).is_some());
    rt.remove_bytes("ua-0");
    assert_eq!(rt.total_bytes(), 0);

    // 4) 전역 상한(64 MiB) 초과 시 503 및 만료 스윕 후 자동 회복
    for (uid, count, size) in [
        ("u1", 4, five_mib),
        ("u2", 4, five_mib),
        ("u3", 4, five_mib),
        ("u4", 1, four_mib),
    ] {
        for i in 0..count {
            rt.put_bytes(
                &format!("{uid}-{i}"),
                vec![7u8; size],
                Some(5_000),
                uid,
                1_000,
            )
            .expect("fill global 64 MiB");
        }
    }
    assert_eq!(rt.total_bytes(), MARKET_ATTACHMENT_RUNTIME_MAX_BYTES);
    let full_err = rt
        .put_bytes("u5-0", vec![9u8; 1], Some(9_000), "u5", 1_000)
        .expect_err("global cap 503");
    assert_eq!(full_err.status, 503);
    assert_eq!(full_err.body["code"], "review_attachment_storage_full");

    // 만료 시점(5_000)에 u5 업로드 시 만료 초안 자동 정리 후 성공
    rt.put_bytes("u5-0", vec![9u8; 1], Some(9_000), "u5", 5_000)
        .expect("reclaimed after sweep");
    assert_eq!(rt.total_bytes(), 1);
}

#[test]
fn h6b_http_review_bind_and_delete_updates_runtime_quota_and_ram() {
    let (state, ledger, rt) = setup_env();
    rt.set_enabled_override(Some(true));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    let asset = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/rt-life", "수명 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("id").to_string();
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{aid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acq");

    let intent = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"),
            vec![],
            Some(json!({ "operationId": random_uuid_v4() })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("intent")
    .expect("matched");
    let att_id = body_json(&intent)["attachmentId"]
        .as_str()
        .expect("att id")
        .to_string();

    handle(
        &state,
        &ledger,
        &rt,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            "image/png",
            &build_png(32, 32, None),
        ),
        &user_ctx(buyer_id),
    )
    .expect("upload");
    assert!(rt.user_draft_bytes(buyer_id) > 0);
    let stored_len = rt.total_bytes();
    assert!(stored_len > 0);

    // 리뷰 등록 -> 임시 쿼터 해제, 바이트는 유지
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "첨부 유지",
                "content": "리뷰에 첨부된 사진입니다.",
                "attachmentIds": [att_id],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("review upsert");
    assert_eq!(rt.user_draft_bytes(buyer_id), 0);
    assert_eq!(rt.total_bytes(), stored_len);
    assert_eq!(rt.sweep_expired(u64::MAX), 0);

    // 리뷰 삭제 -> 런타임 바이트 즉시 회수
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("review delete");
    assert_eq!(rt.total_bytes(), 0);
}

#[test]
fn m5_strict_allowlist_for_png_jpeg_and_download_integrity_headers() {
    // 1) PNG: 허용 청크(sRGB, gAMA, pHYs) 유지 + 금지 메타(tEXt, zTXt, iTXt, eXIf, tIME, iCCP, pRIV) 제거
    let png = build_png_with_chunks(
        64,
        48,
        &[
            (b"sRGB", &[0]),
            (b"gAMA", &45_455u32.to_be_bytes()),
            (b"pHYs", &[0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1]),
            (b"tIME", &[0x07, 0xea, 12, 23, 10, 0, 0]),
            (b"iCCP", b"icc\0\0\x78\x9c\x03\x00\x00\x00\x00\x01"),
            (b"tEXt", b"Author\0secret"),
            (b"zTXt", b"Desc\0\0\x78\x9c\x03\x00\x00\x00\x00\x01"),
            (b"iTXt", b"Note\0\0\0\0\0hi"),
            (b"eXIf", b"MM\0*\0\0\0\x08"),
            (b"pRIV", b"private-payload"),
        ],
    );
    let clean_png = validate_and_sanitize_image(&UploadedReviewFile {
        bytes: png,
        mime: "image/png".into(),
    })
    .expect("png sanitized");
    assert!(clean_png.bytes.windows(4).any(|w| w == b"sRGB"));
    assert!(clean_png.bytes.windows(4).any(|w| w == b"gAMA"));
    assert!(clean_png.bytes.windows(4).any(|w| w == b"pHYs"));
    for forbidden in [
        b"tIME", b"iCCP", b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"pRIV",
    ] {
        assert!(!clean_png.bytes.windows(4).any(|w| w == forbidden));
    }

    // PNG CRC 손상 시 거부
    let mut bad_crc_png = build_png(16, 16, Some((b"sRGB", &[0])));
    let last_idx = bad_crc_png.len() - 1;
    bad_crc_png[last_idx] ^= 0xff;
    assert_eq!(
        validate_and_sanitize_image(&UploadedReviewFile {
            bytes: bad_crc_png,
            mime: "image/png".into(),
        })
        .expect_err("corrupt crc 400")
        .status,
        400
    );

    // 2) JPEG: JFIF APP0/DQT/DHT/DRI/SOF0/SOS(+0xFF00,+RST0)/EOI만 유지, APP1/APP13/COM/비JFIF APP0 제거
    let mut jpeg = vec![0xff, 0xd8];
    let jfif_payload = [b'J', b'F', b'I', b'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
    jpeg.extend_from_slice(&jpeg_seg(0xe0, &jfif_payload));
    jpeg.extend_from_slice(&jpeg_seg(0xe0, b"JFXX\0\x10non-jfif"));
    jpeg.extend_from_slice(&jpeg_seg(0xe1, b"Exif\0\0secret-gps"));
    jpeg.extend_from_slice(&jpeg_seg(0xed, b"Photoshop 3.0\08BIM-IPTC"));
    jpeg.extend_from_slice(&jpeg_seg(0xfe, b"comment-secret"));
    jpeg.extend_from_slice(&jpeg_seg(0xdb, &[0, 16, 11, 10]));
    jpeg.extend_from_slice(&jpeg_seg(0xc4, &[0, 0, 1, 0]));
    jpeg.extend_from_slice(&jpeg_seg(0xdd, &[0, 4]));
    jpeg.extend_from_slice(&jpeg_seg(0xc0, &[8, 0, 120, 0, 160, 1, 1, 0x11, 0]));
    jpeg.extend_from_slice(&jpeg_seg(0xda, &[1, 1, 0, 0, 63, 0]));
    jpeg.extend_from_slice(&[0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd9]);

    let clean_jpg = validate_and_sanitize_image(&UploadedReviewFile {
        bytes: jpeg,
        mime: "image/jpeg".into(),
    })
    .expect("jpeg sanitized");
    assert_eq!((clean_jpg.width, clean_jpg.height), (160, 120));
    assert!(clean_jpg.bytes.windows(5).any(|w| w == b"JFIF\0"));
    assert!(clean_jpg.bytes.windows(2).any(|w| w == [0xff, 0x00]));
    assert!(clean_jpg.bytes.windows(2).any(|w| w == [0xff, 0xd0]));
    for stripped in [
        b"JFXX".as_slice(),
        b"Exif".as_slice(),
        b"Photoshop".as_slice(),
        b"comment-secret".as_slice(),
    ] {
        assert!(!clean_jpg.bytes.windows(stripped.len()).any(|w| w == stripped));
    }

    // 비허용 SOF3(무손실 0xC3) 거부
    let mut sof3 = vec![0xff, 0xd8];
    sof3.extend_from_slice(&jpeg_seg(0xc3, &[8, 0, 16, 0, 16, 1, 1, 0x11, 0]));
    sof3.extend_from_slice(&jpeg_seg(0xda, &[1, 1, 0, 0, 63, 0]));
    sof3.extend_from_slice(&[0x12, 0xff, 0xd9]);
    assert_eq!(
        validate_and_sanitize_image(&UploadedReviewFile {
            bytes: sof3,
            mime: "image/jpeg".into(),
        })
        .expect_err("sof3 rejected 400")
        .status,
        400
    );

    // 3) 쓰기 실패 롤백(고아 바이트 0건) + 다운로드 샌드박스 헤더 + 다이제스트 변조 fail-closed 500
    let db = Arc::new(RustDbStorage::open_in_memory().expect("mem db"));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    seed_rust_db_user(&db, pub_id, "user", "active");
    seed_rust_db_user(&db, buyer_id, "user", "active");
    let state = CoreState::try_with_storage(
        ServerConfig::from_env_map(|_| None).expect("cfg"),
        db.clone(),
        db.backend_label(),
    )
    .expect("state");
    state
        .creator_marketplace_attachments
        .set_enabled_override(Some(true));

    let asset = publish_one(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        pub_id,
        asset_manifest("pub/m5", "무결성 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("id").to_string();
    handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{aid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acq");

    let intent = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"),
            vec![],
            Some(json!({ "operationId": random_uuid_v4() })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("intent")
    .expect("matched");
    let att_id = body_json(&intent)["attachmentId"]
        .as_str()
        .expect("att id")
        .to_string();

    db.set_fail_next_writes(1);
    let commit_fail = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            "image/png",
            &build_png(32, 32, None),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("wal write failure 503");
    assert_eq!(commit_fail.status, 503);
    assert_eq!(state.creator_marketplace_attachments.total_bytes(), 0);

    handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            "image/png",
            &build_png(32, 32, None),
        ),
        &user_ctx(buyer_id),
    )
    .expect("upload ok");

    let dl = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("download ok")
    .expect("matched");
    assert_eq!(dl.status, 200);
    assert_eq!(
        header_val(&dl, "Content-Security-Policy"),
        Some("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox")
    );
    assert_eq!(
        header_val(&dl, "Cross-Origin-Resource-Policy"),
        Some("same-origin")
    );
    assert_eq!(header_val(&dl, "X-Content-Type-Options"), Some("nosniff"));

    state
        .creator_marketplace_attachments
        .put_bytes(
            &att_id,
            b"tampered-bytes".to_vec(),
            Some(unix_timestamp_ms() + 60_000),
            buyer_id,
            unix_timestamp_ms(),
        )
        .expect("tamper bytes");
    let tampered = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("tampered digest fail-closed");
    assert_eq!(tampered.status, 500);
    assert_eq!(tampered.body["code"], "review_attachment_integrity_failed");
}
