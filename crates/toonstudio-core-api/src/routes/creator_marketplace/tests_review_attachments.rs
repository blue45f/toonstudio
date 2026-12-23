#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 첨부(fail-closed 503·PNG/JPEG 정제·동시성 429) 및 포토 후기 단위 테스트.

use bytes::Bytes;
use serde_json::json;

use super::image_sanitizer::crc32_ieee;
use super::tests::{
    anon_ctx, asset_manifest, body_json, header_val, make_req, publish_one, setup_env, user_ctx,
    HandleResultExt,
};
use super::types::REVIEW_CURATION_MEDIA_TYPE;
use super::*;
use crate::crypto::random_uuid_v4;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};

fn png_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + 12);
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
    out
}

pub(super) fn build_png(w: u32, h: u32, extra: Option<(&[u8; 4], &[u8])>) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&w.to_be_bytes());
    ihdr[4..8].copy_from_slice(&h.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 6;
    out.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
    if let Some((k, d)) = extra {
        out.extend_from_slice(&png_chunk(k, d));
    }
    out.extend_from_slice(&png_chunk(b"IDAT", &[0x78, 0x9c, 0x63, 0, 0, 0, 1, 0, 1]));
    out.extend_from_slice(&png_chunk(b"IEND", &[]));
    out
}

pub(super) fn build_jpeg(w: u16, h: u16, with_meta: bool) -> Vec<u8> {
    let mut out = vec![0xff, 0xd8];
    if with_meta {
        out.extend_from_slice(&[0xff, 0xe1, 0x00, 0x08, b'E', b'x', b'i', b'f', 0, 0]);
        out.extend_from_slice(&[0xff, 0xfe, 0x00, 0x06, b'n', b'o', b't', b'e']);
    }
    out.extend_from_slice(&[0xff, 0xc0, 0x00, 0x0b, 8]);
    out.extend_from_slice(&h.to_be_bytes());
    out.extend_from_slice(&w.to_be_bytes());
    out.extend_from_slice(&[
        1, 1, 0x11, 0, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 63, 0, 0x12, 0xff, 0xd9,
    ]);
    out
}

pub(super) fn multipart_req(target: &str, mime: &str, file_bytes: &[u8]) -> HttpRequest {
    let boundary = "MKTBND99";
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"pic.img\"\r\nContent-Type: {mime}\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(file_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Put,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![(
            "content-type".into(),
            format!("multipart/form-data; boundary={boundary}"),
        )],
        body: Bytes::from(body),
    }
}

#[test]
fn review_attachments_fail_closed_sanitization_concurrency_and_photo_reviews() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let other_id = "33333333-3333-4333-8333-333333333333";

    let asset = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/pa", "포토 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("id").to_string();
    let _ = handle(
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
    .expect("acquire");

    let disabled_err = handle(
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
    .expect_api_err("fail closed 503");
    assert_eq!(disabled_err.status, 503);
    assert_eq!(disabled_err.body["code"], "review_photos_unavailable");

    rt.set_enabled_override(Some(true));

    let op_id = random_uuid_v4();
    let intent_req = make_req(
        HttpMethod::Post,
        &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"),
        vec![],
        Some(json!({ "operationId": op_id })),
    );
    let i1 = handle(&state, &ledger, &rt, &intent_req, &user_ctx(buyer_id))
        .expect("intent 1")
        .expect("matched");
    assert_eq!(i1.status, 201);
    let att_id = body_json(&i1)["attachmentId"]
        .as_str()
        .expect("att id")
        .to_string();
    let i2 = handle(&state, &ledger, &rt, &intent_req, &user_ctx(buyer_id))
        .expect("intent replay")
        .expect("matched");
    assert_eq!(body_json(&i2)["attachmentId"], att_id);

    let _s1 = rt.acquire_upload_slot().expect("s1");
    let _s2 = rt.acquire_upload_slot().expect("s2");
    let _s3 = rt.acquire_upload_slot().expect("s3");
    let _s4 = rt.acquire_upload_slot().expect("s4");
    let busy_err = handle(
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
    .expect_api_err("concurrency > 4");
    assert_eq!(busy_err.status, 429);
    assert_eq!(busy_err.body["code"], "review_attachment_upload_busy");
    drop((_s1, _s2, _s3, _s4));

    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"
                ),
                "image/svg+xml",
                b"<svg/>",
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("svg 415")
        .status,
        415
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"
                ),
                "image/png",
                &build_png(64, 64, Some((b"acTL", &[0, 0, 0, 2, 0, 0, 0, 0]))),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("apng 400")
        .status,
        400
    );

    let png_with_meta = build_png(128, 96, Some((b"tEXt", b"Comment\0sample-meta-tag")));
    let up_png = handle(
        &state,
        &ledger,
        &rt,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"),
            "image/png",
            &png_with_meta,
        ),
        &user_ctx(buyer_id),
    )
    .expect("upload png")
    .expect("matched");
    assert_eq!(up_png.status, 200);
    let up_json = body_json(&up_png);
    assert_eq!(up_json["width"], 128);
    assert_eq!(up_json["height"], 96);

    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"
                ),
                vec![],
                None,
            ),
            &user_ctx(other_id),
        )
        .expect_api_err("draft hidden from others")
        .status,
        404
    );
    let draft_get = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"
            ),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("own draft")
    .expect("matched");
    assert_eq!(header_val(&draft_get, "X-Content-Type-Options"), Some("nosniff"));
    let ResponseBody::Bytes(ref served_png) = draft_get.body else {
        panic!("bytes");
    };
    assert!(!served_png.windows(4).any(|w| w == b"tEXt"));

    let j_intent = handle(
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
    .expect("jpeg intent")
    .expect("matched");
    let j_id = body_json(&j_intent)["attachmentId"]
        .as_str()
        .expect("jid")
        .to_string();
    let up_jpeg = handle(
        &state,
        &ledger,
        &rt,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{j_id}/content"),
            "image/jpeg",
            &build_jpeg(320, 240, true),
        ),
        &user_ctx(buyer_id),
    )
    .expect("upload jpeg")
    .expect("matched");
    assert_eq!(up_jpeg.status, 200);
    let stored_jpeg = rt
        .get_bytes(&j_id, crate::crypto::unix_timestamp_ms())
        .expect("stored jpeg");
    assert!(!stored_jpeg.windows(4).any(|w| w == b"Exif"));
    let del_j = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{j_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("delete unbound")
    .expect("matched");
    assert_eq!(body_json(&del_j)["deleted"], true);

    let _ = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "실제 적용 샷",
                "content": "배경에 바로 적용했습니다.",
                "attachmentIds": [att_id],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("bind review");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Delete,
                &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}"),
                vec![],
                None,
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("bound delete 409")
        .status,
        409
    );

    let pub_content = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources/{aid}/review-attachments/{att_id}/content"
            ),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("public content")
    .expect("matched");
    assert_eq!(pub_content.status, 200);

    let photo_page = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{aid}/photo-reviews?limit=12"),
            vec![("accept", REVIEW_CURATION_MEDIA_TYPE)],
            None,
        ),
        &anon_ctx(),
    )
    .expect("photo reviews")
    .expect("matched");
    assert_eq!(header_val(&photo_page, "Vary"), Some("Accept"));
    let pj = body_json(&photo_page);
    assert_eq!(pj["totalCount"], 1);
    assert_eq!(pj["items"][0]["attachments"][0]["id"], att_id);
}
