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

struct TempDirGuard(std::path::PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn review_attachment_off_wal_persists_across_restart_and_cleans_up_lifecycle() {
    use std::sync::Arc;

    use super::tests_security_audit::seed_rust_db_user;
    use crate::config::ServerConfig;
    use crate::crypto::sha256_hex;
    use crate::routes::CoreState;
    use crate::rust_db_adapter::RustDbStorage;

    let tmp_root = std::env::temp_dir().join(format!("ts-review-att-{}", random_uuid_v4()));
    let _guard = TempDirGuard(tmp_root.clone());
    std::fs::create_dir_all(&tmp_root).expect("mkdir tmp");
    let wal_path = tmp_root.join("market.wal");
    let att_dir = tmp_root.join("review-attachments");

    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let cfg = ServerConfig::from_env_map(|_| None).expect("cfg");

    let db1 = Arc::new(RustDbStorage::open_file(&wal_path).expect("open wal 1"));
    seed_rust_db_user(&db1, pub_id, "user", "active");
    seed_rust_db_user(&db1, buyer_id, "user", "active");
    let state1 =
        CoreState::try_with_storage(cfg.clone(), db1.clone(), db1.backend_label()).expect("s1");
    state1
        .creator_marketplace
        .lock()
        .expect("lock")
        .disable_starter_catalog = true;
    state1
        .creator_marketplace_attachments
        .set_enabled_override(Some(true));
    state1
        .creator_marketplace_attachments
        .set_local_dir_override(Some(att_dir.clone()));

    let asset = publish_one(
        &state1,
        &state1.creator_marketplace,
        &state1.creator_marketplace_attachments,
        pub_id,
        asset_manifest("pub/offwal", "영속 사진 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("aid").to_string();
    let call_st = |st: &CoreState, req: &HttpRequest, ctx: &crate::security_middleware::RequestContext| {
        handle(st, &st.creator_marketplace, &st.creator_marketplace_attachments, req, ctx)
    };
    call_st(
        &state1,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{aid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acq");

    let create_intent = |st: &CoreState| -> String {
        let res = call_st(
            st,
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
        assert_eq!(res.status, 201);
        body_json(&res)["attachmentId"].as_str().expect("att id").to_string()
    };

    let png_id = create_intent(&state1);
    let jpg_id = create_intent(&state1);
    let png_input = build_png(120, 90, Some((b"tEXt", b"Comment\0strip-me")));
    let jpg_input = build_jpeg(160, 120, true);

    let up_png = call_st(
        &state1,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{png_id}/content"),
            "image/png",
            &png_input,
        ),
        &user_ctx(buyer_id),
    )
    .expect("up png")
    .expect("matched");
    assert_eq!(up_png.status, 200);

    let up_jpg = call_st(
        &state1,
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{jpg_id}/content"),
            "image/jpeg",
            &jpg_input,
        ),
        &user_ctx(buyer_id),
    )
    .expect("up jpg")
    .expect("matched");
    assert_eq!(up_jpg.status, 200);

    // 디스크 영속 저장소는 64 MiB 휘발성 RAM 캐시를 점유하지 않아야 한다.
    assert_eq!(state1.creator_marketplace_attachments.total_bytes(), 0);
    let png_disk_path = att_dir.join(&png_id[..2]).join(format!("{png_id}.bin"));
    let jpg_disk_path = att_dir.join(&jpg_id[..2]).join(format!("{jpg_id}.bin"));
    let saved_png = std::fs::read(&png_disk_path).expect("png file on disk");
    let saved_jpg = std::fs::read(&jpg_disk_path).expect("jpg file on disk");
    let saved_png_sha = sha256_hex(&saved_png);
    let saved_jpg_sha = sha256_hex(&saved_jpg);

    // WAL 파일 본문에 원시 PNG/JPEG 이미지 바이트가 저장되지 않았는지 확인한다.
    let wal_bytes = std::fs::read(&wal_path).expect("wal file");
    assert!(!wal_bytes.windows(saved_png.len()).any(|w| w == saved_png.as_slice()));
    assert!(!wal_bytes.windows(saved_jpg.len()).any(|w| w == saved_jpg.as_slice()));

    // 대문자 UUID attachmentIds 정규화 및 리뷰 바인딩 검증
    let bind_res = call_st(
        &state1,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "재시작 생존 테스트",
                "content": "PNG와 JPEG 모두 재시작 후 정상 조회되어야 해요.",
                "attachmentIds": [png_id.to_ascii_uppercase(), jpg_id.to_ascii_uppercase()],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("bind review with uppercase UUIDs")
    .expect("matched");
    assert_eq!(bind_res.status, 200);

    // WAL 쓰기 실패 시 롤백되어 디스크에 고아 파일이 남지 않아야 한다.
    let rollback_id = create_intent(&state1);
    let rollback_path = att_dir.join(&rollback_id[..2]).join(format!("{rollback_id}.bin"));
    db1.set_fail_next_writes(1);
    let fail_up = call_st(
        &state1,
        &multipart_req(
            &format!(
                "/api/creator/marketplace/resources/{aid}/review-attachments/{rollback_id}/content"
            ),
            "image/png",
            &build_png(32, 32, None),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("wal write failure 503");
    assert_eq!(fail_up.status, 503);
    assert!(!rollback_path.exists());

    // 서버 재시작 시뮬레이션: 기존 CoreState·런타임 드롭 후 WAL에서 새 CoreState 재수화
    drop(state1);
    drop(db1);

    let db2 = Arc::new(RustDbStorage::open_file(&wal_path).expect("reopen wal 2"));
    let state2 =
        CoreState::try_with_storage(cfg.clone(), db2.clone(), db2.backend_label()).expect("s2");
    state2
        .creator_marketplace_attachments
        .set_enabled_override(Some(true));
    state2
        .creator_marketplace_attachments
        .set_local_dir_override(Some(att_dir.clone()));
    assert_eq!(state2.creator_marketplace_attachments.total_bytes(), 0);

    for (att_id, expected_bytes, expected_sha, expected_ct) in [
        (&png_id, &saved_png, &saved_png_sha, "image/png"),
        (&jpg_id, &saved_jpg, &saved_jpg_sha, "image/jpeg"),
    ] {
        let fetched = handle(
            &state2,
            &state2.creator_marketplace,
            &state2.creator_marketplace_attachments,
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
        .expect("fetch after restart")
        .expect("matched");
        assert_eq!(fetched.status, 200);
        assert_eq!(header_val(&fetched, "Content-Type"), Some(expected_ct));
        let ResponseBody::Bytes(ref body) = fetched.body else {
            panic!("expected bytes body");
        };
        assert_eq!(body.as_ref(), expected_bytes.as_slice());
        assert_eq!(sha256_hex(body), *expected_sha);
    }

    // 멱등 재업로드 시 디스크 파일이 유실되어 있으면 자동 재영속화
    let call_s2 = |req: &HttpRequest, ctx: &crate::security_middleware::RequestContext| {
        handle(
            &state2,
            &state2.creator_marketplace,
            &state2.creator_marketplace_attachments,
            req,
            ctx,
        )
    };
    let retry_id = create_intent(&state2);
    let retry_png = build_png(48, 48, None);
    let retry_path = att_dir.join(&retry_id[..2]).join(format!("{retry_id}.bin"));
    let retry_req = || {
        multipart_req(
            &format!(
                "/api/creator/marketplace/resources/{aid}/review-attachments/{retry_id}/content"
            ),
            "image/png",
            &retry_png,
        )
    };
    call_s2(&retry_req(), &user_ctx(buyer_id)).expect("first upload");
    assert!(retry_path.exists());
    std::fs::remove_file(&retry_path).expect("simulate missing backing file");
    assert!(!retry_path.exists());
    let repersisted = call_s2(&retry_req(), &user_ctx(buyer_id))
        .expect("idempotent retry re-persists")
        .expect("matched");
    assert_eq!(repersisted.status, 200);
    assert!(retry_path.exists());

    // 이미 ready인 첨부에 같은 storage_ref로 멱등 재업로드 중 WAL 커밋이 실패해도 기존 파일은 보존되어야 한다.
    let committed_retry_bytes = std::fs::read(&retry_path).expect("committed bytes");
    std::fs::write(&retry_path, b"corrupted-temp").expect("trigger re-persist");
    state2
        .journal
        .run(&state2, &state2.creator_marketplace, false, || {
            let mut g = state2.creator_marketplace.lock().expect("lock");
            if let Some(att) = g.review_attachments.get_mut(&retry_id) {
                att.updated_at_ms = att.updated_at_ms.saturating_sub(1_000);
            }
            Ok(())
        })
        .expect("persist older attachment timestamp");
    db2.set_fail_next_writes(1);
    let ready_rollback_err = call_s2(&retry_req(), &user_ctx(buyer_id))
        .expect_api_err("ready retry wal write failure 503");
    assert_eq!(ready_rollback_err.status, 503);
    assert!(retry_path.exists(), "committed file must survive rollback");
    assert_eq!(
        std::fs::read(&retry_path).expect("preserved bytes"),
        committed_retry_bytes
    );
    let fetched_after_rollback = call_s2(
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources/{aid}/review-attachments/{retry_id}/content"
            ),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("download preserved committed file")
    .expect("matched");
    assert_eq!(fetched_after_rollback.status, 200);
    assert!(matches!(
        fetched_after_rollback.body,
        ResponseBody::Bytes(ref b) if b.as_ref() == committed_retry_bytes.as_slice()
    ));

    // 미첨부 삭제 -> 디스크 파일 정리
    call_s2(
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{retry_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("delete draft");
    assert!(!retry_path.exists());

    // 리뷰 수정으로 jpg 분리 -> jpg 디스크 파일 삭제, png 유지
    call_s2(
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "수정 리뷰",
                "content": "JPEG 첨부를 제거했어요.",
                "attachmentIds": [png_id],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("detach jpg");
    assert!(!jpg_disk_path.exists());
    assert!(png_disk_path.exists());

    // 리뷰 삭제 -> 남은 png 디스크 파일 삭제
    call_s2(
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("delete review");
    assert!(!png_disk_path.exists());

    // 만료 초안 스윕 -> 디스크 파일 삭제 확인
    let exp_id = create_intent(&state2);
    let exp_path = att_dir.join(&exp_id[..2]).join(format!("{exp_id}.bin"));
    call_s2(
        &multipart_req(
            &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{exp_id}/content"),
            "image/png",
            &build_png(32, 32, None),
        ),
        &user_ctx(buyer_id),
    )
    .expect("upload expiring draft");
    assert!(exp_path.exists());
    {
        let mut g = state2.creator_marketplace.lock().expect("lock");
        if let Some(att) = g.review_attachments.get_mut(&exp_id) {
            att.expires_at_ms = 1;
        }
    }
    let _ = create_intent(&state2);
    assert!(!exp_path.exists());
}

#[test]
fn review_attachment_same_storage_ref_distinguishes_committed_vs_new_targets() {
    use super::review_attachments::same_storage_ref;
    use super::types::ReviewAttachmentStorageRef::{InMemory, LocalFile, PrivateObject};

    let lf_a = LocalFile { relative_path: "aa/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.bin".into() };
    let lf_b = LocalFile { relative_path: "bb/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.bin".into() };
    let r2_a = PrivateObject { reference: json!({ "objectPath": "derived/hash-a", "digest": "a" }) };
    let r2_a_same_path =
        PrivateObject { reference: json!({ "objectPath": "derived/hash-a", "digest": "b" }) };
    let r2_b = PrivateObject { reference: json!({ "objectPath": "derived/hash-b", "digest": "b" }) };
    assert!(same_storage_ref(Some(&lf_a), &lf_a));
    assert!(!same_storage_ref(Some(&lf_a), &lf_b));
    assert!(!same_storage_ref(None, &lf_a));
    assert!(same_storage_ref(Some(&r2_a), &r2_a_same_path));
    assert!(!same_storage_ref(Some(&r2_a), &r2_b));
    assert!(same_storage_ref(Some(&InMemory), &InMemory));
    assert!(!same_storage_ref(Some(&lf_a), &r2_a));
}

#[test]
fn review_attachment_production_fails_closed_without_durable_storage() {
    let (mut state, ledger, rt) = setup_env();
    state.config.node_env = "production".into();
    rt.set_enabled_override(Some(true));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let asset = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/prod-fc", "운영 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("aid").to_string();
    let err = handle(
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
    .expect_api_err("production without durable store 503");
    assert_eq!(err.status, 503);
    assert_eq!(err.body["code"], "review_attachment_storage_unavailable");
}
