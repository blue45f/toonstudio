#![forbid(unsafe_code)]

use std::net::IpAddr;
use std::sync::Mutex;

use bytes::Bytes;
use serde_json::json;

use super::attachment_validators::{validate_attachment_bytes, validate_mp4, validate_webm};
use super::tests::{ctx_for, make_state, req_json, resp_header, resp_json};
use super::types::{
    CommunityAttachmentRuntime, CommunityLedger, ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES,
    ATTACHMENT_VIDEO_MAX_BYTES,
};
use super::handle;
use crate::crypto::random_uuid_v4;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
use crate::routes::messaging::MessageBlockRecord;

type MultipartPartSpec<'a> = (&'a str, Option<&'a str>, Option<&'a str>, &'a [u8]);

fn multipart_req(target: &str, boundary: &str, parts: &[MultipartPartSpec<'_>]) -> HttpRequest {
    let mut body = Vec::new();
    for &(name, filename, content_type, data) in parts {
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        if let Some(fname) = filename {
            body.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{name}\"; filename=\"{fname}\"\r\n")
                    .as_bytes(),
            );
        } else {
            body.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{name}\"\r\n").as_bytes(),
            );
        }
        if let Some(ct) = content_type {
            body.extend_from_slice(format!("Content-Type: {ct}\r\n").as_bytes());
        }
        body.extend_from_slice(b"\r\n");
        body.extend_from_slice(data);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Put,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![(
            "content-type".to_string(),
            format!("multipart/form-data; boundary={boundary}"),
        )],
        body: Bytes::from(body),
    }
}

fn mp4_box(box_type: &[u8; 4], payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + payload.len());
    out.extend_from_slice(&((8 + payload.len()) as u32).to_be_bytes());
    out.extend_from_slice(box_type);
    out.extend_from_slice(payload);
    out
}

fn ebml_elem(id: &[u8], payload: &[u8]) -> Vec<u8> {
    assert!(payload.len() < 127);
    let mut out = Vec::with_capacity(id.len() + 1 + payload.len());
    out.extend_from_slice(id);
    out.push(0x80 | (payload.len() as u8));
    out.extend_from_slice(payload);
    out
}

#[test]
fn attachment_five_mime_byte_validators_enforced() {
    // UTF-8 텍스트/마크다운 허용 + 비 UTF-8/제어문자 거부
    let md = "# 원고\n한글\t<script>예시</script>\n".as_bytes();
    assert!(validate_attachment_bytes("text/markdown", md).is_ok());
    assert!(validate_attachment_bytes("text/plain", &[0xff, 0xfe, 0x41]).is_err());
    assert!(validate_attachment_bytes("text/plain", &[65, 0, 66]).is_err());
    assert!(validate_attachment_bytes("text/plain", &[0x1b, 91]).is_err());

    // PDF 정상 + 금지 이름(/JavaScript, /J#53, /OpenAction, /EmbeddedFile, /Encrypt, /ObjStm) 거부
    let pdf_doc = |extra: &str| {
        format!(
            "%PDF-1.7\n1 0 obj <</Type /Catalog /Pages 2 0 R {extra}>> endobj\n2 0 obj <</Type /Pages /Count 0>> endobj\nstartxref\n9\n%%EOF\n"
        )
        .into_bytes()
    };
    assert!(validate_attachment_bytes("application/pdf", &pdf_doc("")).is_ok());
    for bad in [
        "/JavaScript",
        "/J#53",
        "/OpenAction",
        "/AA",
        "/Launch",
        "/EmbeddedFile",
        "/Encrypt",
        "/ObjStm",
    ] {
        assert_eq!(
            validate_attachment_bytes("application/pdf", &pdf_doc(bad))
                .expect_err("forbidden pdf token")
                .status,
            400
        );
    }
    assert!(validate_attachment_bytes("application/pdf", b"<html>not pdf</html>").is_err());

    // MP4 컨테이너 검증
    let mut mp4 = Vec::new();
    mp4.extend_from_slice(&mp4_box(b"ftyp", b"isom0000isom"));
    mp4.extend_from_slice(&mp4_box(b"moov", b"0000mvhd0000trak"));
    mp4.extend_from_slice(&mp4_box(b"mdat", &[0, 1]));
    assert!(validate_mp4(&mp4).is_ok());
    assert!(validate_mp4(&mp4[..mp4.len() - 1]).is_err());
    assert!(validate_mp4(&mp4_box(b"ftyp", b"xxxx0000xxxx")).is_err());

    // WebM EBML 검증
    let mut seg_body = Vec::new();
    seg_body.extend_from_slice(&ebml_elem(&[0x16, 0x54, 0xae, 0x6b], b"V_VP9"));
    seg_body.extend_from_slice(&ebml_elem(&[0x1f, 0x43, 0xb6, 0x75], &[1]));
    let mut webm = Vec::new();
    webm.extend_from_slice(&ebml_elem(
        &[0x1a, 0x45, 0xdf, 0xa3],
        &ebml_elem(&[0x42, 0x82], b"webm"),
    ));
    webm.extend_from_slice(&ebml_elem(&[0x18, 0x53, 0x80, 0x67], &seg_body));
    assert!(validate_webm(&webm).is_ok());
    assert!(validate_webm(&webm[..webm.len() - 1]).is_err());
    let mut bad_webm = webm.clone();
    if let Some(pos) = bad_webm.windows(4).position(|w| w == b"webm") {
        bad_webm[pos..pos + 4].copy_from_slice(b"nope");
    }
    assert!(validate_webm(&bad_webm).is_err());
}

#[test]
fn attachments_auth_403_strict_intent_upload_bind_download_and_isolation() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("127.0.0.1".parse().expect("ip"));

    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes",
            &[],
            Some(json!({ "name": "학급 보드", "slug": "학급-보드", "description": "첨부 테스트 그룹" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create cafe");

    // 미인증 -> 403 Forbidden (policy, intent, upload, cancel 모두)
    let fake_att = random_uuid_v4();
    for (method, path) in [
        (HttpMethod::Get, "/api/community/cafes/학급-보드/attachment-policy".to_string()),
        (HttpMethod::Post, "/api/community/cafes/학급-보드/attachments/intents".to_string()),
        (
            HttpMethod::Put,
            format!("/api/community/cafes/학급-보드/attachments/{fake_att}/content"),
        ),
        (
            HttpMethod::Delete,
            format!("/api/community/cafes/학급-보드/attachments/{fake_att}"),
        ),
    ] {
        let err = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(method, &path, &[], None),
            &ctx_for(None),
            peer,
        )
        .map(|_| ())
        .expect_err("unauth attachment 403");
        assert_eq!(err.status, 403);
    }

    // 정책 조회
    let pol = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Get,
            "/api/community/cafes/학급-보드/attachment-policy",
            &[],
            None,
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("policy")
    .expect("matched");
    assert_eq!(resp_json(&pol), json!({ "available": true }));

    // 악성 파일명·확장자 불일치·추가 키 거부(400)
    let op_id = random_uuid_v4();
    for bad_body in [
        json!({ "fileName": "../a.txt", "contentType": "text/plain", "byteLength": 5, "operationId": op_id }),
        json!({ "fileName": "a\u{202e}.txt", "contentType": "text/plain", "byteLength": 5, "operationId": op_id }),
        json!({ "fileName": ".secret.txt", "contentType": "text/plain", "byteLength": 5, "operationId": op_id }),
        json!({ "fileName": "a.pdf", "contentType": "text/plain", "byteLength": 5, "operationId": op_id }),
        json!({ "fileName": "a.txt", "contentType": "text/plain", "byteLength": 5, "operationId": op_id, "bucket": "evil" }),
    ] {
        assert_eq!(
            handle(
                &state,
                &ledger,
                &runtime,
                &req_json(
                    HttpMethod::Post,
                    "/api/community/cafes/학급-보드/attachments/intents",
                    &[],
                    Some(bad_body),
                ),
                &ctx_for(Some("u-owner")),
                peer,
            )
            .map(|_| ())
            .expect_err("bad intent 400")
            .status,
            400
        );
    }

    // 정상 인텐트 + 멱등 재시도 + 파라미터 불일치 409
    let payload = b"hello world";
    let intent_body = json!({
        "fileName": "수업.txt",
        "contentType": "text/plain",
        "byteLength": payload.len(),
        "operationId": op_id,
    });
    let int1 = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/학급-보드/attachments/intents",
            &[],
            Some(intent_body.clone()),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("intent 1")
    .expect("matched");
    assert_eq!(int1.status, 201);
    let att_id = resp_json(&int1)["attachmentId"]
        .as_str()
        .expect("att id")
        .to_string();

    let int_replay = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/학급-보드/attachments/intents",
            &[],
            Some(intent_body),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("replay")
    .expect("matched");
    assert_eq!(resp_json(&int_replay)["attachmentId"], att_id);

    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/학급-보드/attachments/intents",
                &[],
                Some(json!({
                    "fileName": "다른.txt",
                    "contentType": "text/plain",
                    "byteLength": payload.len(),
                    "operationId": op_id,
                })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("retry mismatch 409")
        .status,
        409
    );

    // 파싱 전 권한/미존재 404 (broken multipart를 보내도 먼저 404)
    let broken_req = HttpRequest {
        method: HttpMethod::Put,
        raw_target: format!("/api/community/cafes/학급-보드/attachments/{}/content", random_uuid_v4()),
        path: format!("/api/community/cafes/학급-보드/attachments/{}/content", random_uuid_v4()),
        normalized_lower_path: format!(
            "/api/community/cafes/학급-보드/attachments/{}/content",
            random_uuid_v4()
        ),
        raw_query: String::new(),
        query: Default::default(),
        headers: vec![(
            "content-type".into(),
            "multipart/form-data; boundary=broken".into(),
        )],
        body: Bytes::from_static(b"broken"),
    };
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &broken_req,
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("unknown att 404 before parse")
        .status,
        404
    );

    // 추가 필드 포함 multipart -> 400
    let target_up = format!("/api/community/cafes/학급-보드/attachments/{att_id}/content");
    let extra_field = multipart_req(
        &target_up,
        "B1",
        &[
            ("file", Some("수업.txt"), Some("text/plain"), payload),
            ("bucket", None, None, b"other"),
        ],
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &extra_field,
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("extra field 400")
        .status,
        400
    );

    // 16MiB 초과 -> 413
    let oversize = vec![b'a'; ATTACHMENT_VIDEO_MAX_BYTES + 2];
    let oversize_req = multipart_req(
        &target_up,
        "B2",
        &[("file", Some("수업.txt"), Some("text/plain"), &oversize)],
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &oversize_req,
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("oversize 413")
        .status,
        413
    );

    // 동시 업로드 2건 슬롯 포화 -> 429
    {
        let _s1 = runtime.try_acquire_upload_slot().expect("slot 1");
        let _s2 = runtime.try_acquire_upload_slot().expect("slot 2");
        let ok_req = multipart_req(
            &target_up,
            "B3",
            &[("file", Some("수업.txt"), Some("text/plain"), payload)],
        );
        assert_eq!(
            handle(
                &state,
                &ledger,
                &runtime,
                &ok_req,
                &ctx_for(Some("u-owner")),
                peer,
            )
            .map(|_| ())
            .expect_err("busy 429")
            .status,
            429
        );
    }

    // 정상 업로드 -> 내부 필드(bucket/objectPath/digest) 비노출
    let ok_req = multipart_req(
        &target_up,
        "B4",
        &[("file", Some("수업.txt"), Some("text/plain"), payload)],
    );
    let up_res = handle(
        &state,
        &ledger,
        &runtime,
        &ok_req,
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("upload ok")
    .expect("matched");
    assert_eq!(up_res.status, 200);
    let up_json = resp_json(&up_res);
    assert_eq!(up_json["id"], att_id);
    assert!(up_json.get("bucket").is_none());
    assert!(up_json.get("objectPath").is_none());
    assert!(up_json.get("digest").is_none());

    // 게시글 결합 -> 첨부 투영 확인 -> 결합된 첨부 DELETE 시 409
    let post_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/posts",
            &[],
            Some(json!({
                "scope": "cafe",
                "targetId": "학급-보드",
                "targetLabel": "학급 보드",
                "title": "자료 공유",
                "text": "오늘 수업 자료를 첨부합니다.",
                "attachmentIds": [att_id],
            })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create post with attachment")
    .expect("matched");
    assert_eq!(post_res.status, 201);
    let post_json = resp_json(&post_res);
    let post_id = post_json["id"].as_str().expect("post id").to_string();
    assert_eq!(post_json["attachmentsAvailable"], true);
    assert_eq!(post_json["attachments"][0]["id"], att_id);
    assert!(post_json["attachments"][0].get("digest").is_none());

    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Delete,
                &format!("/api/community/cafes/학급-보드/attachments/{att_id}"),
                &[],
                None,
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("bound cancel 409")
        .status,
        409
    );

    // 안전 다운로드 헤더 검증
    let dl_path = format!("/api/community/posts/{post_id}/attachments/{att_id}/content");
    let dl_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Get, &dl_path, &[], None),
        &ctx_for(None),
        peer,
    )
    .expect("download")
    .expect("matched");
    assert_eq!(dl_res.status, 200);
    assert_eq!(resp_header(&dl_res, "X-Content-Type-Options"), Some("nosniff"));
    assert_eq!(
        resp_header(&dl_res, "Content-Security-Policy"),
        Some("default-src 'none'; frame-ancestors 'none'; sandbox")
    );
    assert_eq!(
        resp_header(&dl_res, "Cross-Origin-Resource-Policy"),
        Some("same-origin")
    );
    assert_eq!(
        resp_header(&dl_res, "Cache-Control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(resp_header(&dl_res, "Vary"), Some("Origin, Cookie, X-User-Id"));
    assert!(resp_header(&dl_res, "Content-Disposition")
        .is_some_and(|v| v.starts_with("attachment; filename=\"attachment\"; filename*=UTF-8''")));
    match &dl_res.body {
        ResponseBody::Bytes(b) => assert_eq!(b.as_ref(), payload),
        _ => panic!("expected bytes"),
    }

    // 차단된 열람자는 다운로드 404
    {
        let mut msg = state.messaging.lock().expect("msg lock");
        msg.blocks.push(MessageBlockRecord {
            blocker_id: "u-owner".into(),
            blocked_user_id: "u-blocked".into(),
            created_at_ms: 1,
        });
    }
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(HttpMethod::Get, &dl_path, &[], None),
            &ctx_for(Some("u-blocked")),
            peer,
        )
        .map(|_| ())
        .expect_err("blocked download 404")
        .status,
        404
    );

    // 대기 첨부 6건 한도(429) 검증
    let mut pending_ids = Vec::new();
    for i in 0..6 {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/학급-보드/attachments/intents",
                &[],
                Some(json!({
                    "fileName": format!("file-{i}.txt"),
                    "contentType": "text/plain",
                    "byteLength": 4,
                    "operationId": random_uuid_v4(),
                })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .expect("pending slot")
        .expect("matched");
        assert_eq!(r.status, 201);
        pending_ids.push(resp_json(&r)["attachmentId"].as_str().expect("id").to_string());
    }
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/학급-보드/attachments/intents",
                &[],
                Some(json!({
                    "fileName": "file-7.txt",
                    "contentType": "text/plain",
                    "byteLength": 4,
                    "operationId": random_uuid_v4(),
                })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("pending quota 429")
        .status,
        429
    );

    // 미완료(pending) 첨부 결합 시도 -> 원자적 실패(409) & 게시글 수 변동 없음
    let before_posts = ledger.lock().expect("lock").posts.len();
    let bad_post_req = req_json(
        HttpMethod::Post,
        "/api/community/posts",
        &[],
        Some(json!({
            "scope": "cafe", "targetId": "학급-보드", "targetLabel": "학급 보드",
            "title": "미완료 첨부 테스트", "text": "아직 업로드 안 된 첨부 결합 시도",
            "attachmentIds": [pending_ids[0]],
        })),
    );
    let atomic_err = handle(&state, &ledger, &runtime, &bad_post_req, &ctx_for(Some("u-owner")), peer)
        .map(|_| ())
        .expect_err("unready attachment 409");
    assert_eq!(atomic_err.status, 409);
    assert_eq!(ledger.lock().expect("lock").posts.len(), before_posts);

    // 임시 첨부 취소 -> 200
    let cancel_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/cafes/학급-보드/attachments/{}", pending_ids[0]),
            &[],
            None,
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("cancel temp")
    .expect("matched");
    assert_eq!(resp_json(&cancel_res), json!({ "deleted": true }));
}

#[test]
fn attachment_runtime_sweeps_expired_payloads_and_enforces_per_user_pending_cap() {
    let runtime = CommunityAttachmentRuntime::default();
    let chunk_16m = vec![0x41_u8; 16 * 1024 * 1024];
    let now = 1_000_000_u64;

    // 단일 사용자는 미결합 32 MiB(2 * 16 MiB)까지 허용, 3번째 1바이트라도 429 차단.
    runtime
        .store_payload("att-u1-a", "u-1", Some(now + 1_000), chunk_16m.clone(), now)
        .expect("16 MiB ok");
    runtime
        .store_payload("att-u1-b", "u-1", Some(now + 1_000), chunk_16m.clone(), now)
        .expect("32 MiB ok");
    assert_eq!(
        runtime.user_pending_bytes("u-1"),
        ATTACHMENT_RUNTIME_USER_PENDING_MAX_BYTES
    );
    let cap_err = runtime
        .store_payload("att-u1-c", "u-1", Some(now + 1_000), vec![1_u8; 1024], now)
        .expect_err("over 32 MiB per-user pending cap");
    assert_eq!(cap_err.status, 429);

    // 다른 사용자는 남은 전역 32 MiB 풀을 정상 사용 가능.
    runtime
        .store_payload("att-u2-a", "u-2", Some(now + 5_000), chunk_16m.clone(), now)
        .expect("second user unaffected by u-1 cap");
    assert_eq!(runtime.total_bytes(), 48 * 1024 * 1024);

    // 게시글 결합(mark_attached) 시 미결합 바이트가 감소하고 만료 스윕 대상에서 제외됨.
    runtime.mark_attached("att-u1-a");
    assert_eq!(runtime.user_pending_bytes("u-1"), 16 * 1024 * 1024);

    // 만료 시각 경과 후 스윕: 미결합 만료 항목(att-u1-b)만 제거되고 결합된 att-u1-a는 유지.
    let swept = runtime.sweep_expired(now + 2_000);
    assert_eq!(swept, 1);
    assert!(runtime.read_payload("att-u1-b").is_none());
    assert!(runtime.read_payload("att-u1-a").is_some());
    assert_eq!(runtime.user_pending_bytes("u-1"), 0);
    assert_eq!(runtime.total_bytes(), 32 * 1024 * 1024);

    // u-2 만료 후 새 업로드 시 자동 스윕으로 전역 64 MiB 풀을 회수.
    runtime
        .store_payload("att-u1-fresh", "u-1", Some(now + 9_000), chunk_16m, now + 6_000)
        .expect("expired u-2 swept before capacity check");
    assert!(runtime.read_payload("att-u2-a").is_none());
    assert_eq!(runtime.total_bytes(), 32 * 1024 * 1024);

    // 삭제 시 런타임 바이트 회수.
    runtime.remove_payload("att-u1-a");
    runtime.remove_payload("att-u1-fresh");
    assert_eq!(runtime.total_bytes(), 0);
    assert_eq!(runtime.user_pending_bytes("u-1"), 0);
}
