#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 소셜(7개) 및 스태프 후기 큐레이션(2개) 단위 테스트.

use serde_json::json;

use super::tests::{
    anon_ctx, body_json, brush_manifest, header_val, make_req, publish_one, setup_env, user_ctx,
    HandleResultExt,
};
use super::types::{
    PURCHASE_VERIFICATION_MEDIA_TYPE, REVIEW_CURATION_MEDIA_TYPE, REVIEW_PHOTO_MEDIA_TYPE,
};
use super::*;
use crate::http_types::HttpMethod;

#[test]
fn social_comments_reviews_eligibility_helpful_and_curation() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let other_id = "33333333-3333-4333-8333-333333333333";
    let admin_id = "55555555-5555-4555-8555-555555555555";

    let brush = publish_one(&state, &ledger, &rt, pub_id, brush_manifest("pub/sb", "소셜 브러시", "1.0.0"));
    let bid = brush["id"].as_str().expect("id").to_string();
    let bhash = brush["manifestHash"].as_str().expect("hash").to_string();

    // 익명 소셜 조회 + Vary: Accept 협상
    let accept = format!(
        "{PURCHASE_VERIFICATION_MEDIA_TYPE}, {REVIEW_PHOTO_MEDIA_TYPE}, {REVIEW_CURATION_MEDIA_TYPE}"
    );
    let social_anon = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{bid}/social"),
            vec![("accept", &accept)],
            None,
        ),
        &anon_ctx(),
    )
    .expect("social anon")
    .expect("matched");
    assert_eq!(header_val(&social_anon, "Vary"), Some("Accept"));
    let sj = body_json(&social_anon);
    assert_eq!(sj["viewer"]["reviewRequirement"], "login");
    assert_eq!(sj["reviewPhotos"]["enabled"], false);

    // 댓글 생성 -> 답글 생성 -> 답글의 답글 400
    let c1 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments"),
            vec![],
            Some(json!({ "content": "첫 번째 댓글" })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("c1")
    .expect("matched");
    assert_eq!(c1.status, 201);
    let c1_id = body_json(&c1)["comments"][0]["id"].as_str().expect("cid").to_string();

    let c2 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments"),
            vec![],
            Some(json!({ "parentId": c1_id, "content": "대댓글" })),
        ),
        &user_ctx(pub_id),
    )
    .expect("c2")
    .expect("matched");
    assert_eq!(c2.status, 201);
    let c2_id = body_json(&c2)["comments"]
        .as_array()
        .expect("arr")
        .iter()
        .find(|c| c["parentId"] == c1_id)
        .expect("reply")["id"]
        .as_str()
        .expect("id")
        .to_string();

    let too_deep = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments"),
            vec![],
            Some(json!({ "parentId": c2_id, "content": "깊이 초과" })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("depth > 1");
    assert_eq!(too_deep.status, 400);

    // 댓글 좋아요 토글 -> 201
    let liked = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments/{c1_id}/like"),
            vec![],
            None,
        ),
        &user_ctx(other_id),
    )
    .expect("like")
    .expect("matched");
    assert_eq!(liked.status, 201);
    assert_eq!(body_json(&liked)["comments"][0]["likeCount"], 1);

    // 답글 있는 댓글 삭제 -> tombstone (deleted: true, content: ""), 삭제 댓글에 답글 -> 400
    let del_parent = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{bid}/comments/{c1_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("tombstone")
    .expect("matched");
    assert_eq!(body_json(&del_parent)["comments"][0]["deleted"], true);
    assert_eq!(body_json(&del_parent)["comments"][0]["content"], "");

    let reply_deleted = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments"),
            vec![],
            Some(json!({ "parentId": c1_id, "content": "삭제된 부모 답글" })),
        ),
        &user_ctx(other_id),
    )
    .expect_api_err("reply to deleted");
    assert_eq!(reply_deleted.status, 400);

    // 답글 없는 대댓글 삭제 -> 물리 삭제
    let del_leaf = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{bid}/comments/{c2_id}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("physical delete")
    .expect("matched");
    assert_eq!(body_json(&del_leaf)["totalCommentCount"], 1);

    // 리뷰 자격: 본인 발행 403 -> 미보유 403 -> 브러시 미설치 403 -> 설치 후 200
    let rev_body = json!({
        "rating": 5,
        "title": "필압이 부드러워요",
        "content": "웹툰 펜선 작업에 바로 적용했습니다.",
        "tags": ["선화", "추천"],
    });
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Put,
                &format!("/api/creator/marketplace/resources/{bid}/review"),
                vec![],
                Some(rev_body.clone()),
            ),
            &user_ctx(pub_id),
        )
        .expect_api_err("publisher cannot review")
        .status,
        403
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Put,
                &format!("/api/creator/marketplace/resources/{bid}/review"),
                vec![],
                Some(rev_body.clone()),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("library required")
        .status,
        403
    );
    let _ = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acquire");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Put,
                &format!("/api/creator/marketplace/resources/{bid}/review"),
                vec![],
                Some(rev_body.clone()),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("studio install required for brush")
        .status,
        403
    );
    let _ = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/install-confirmations/{bid}"),
            vec![],
            Some(json!({
                "schemaVersion": 1,
                "logicalPackId": logical_pack_id(pub_id, "pub/sb"),
                "packageFingerprint": bhash,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("confirm studio");
    let rev_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{bid}/review"),
            vec![],
            Some(rev_body),
        ),
        &user_ctx(buyer_id),
    )
    .expect("review upsert")
    .expect("matched");
    assert_eq!(rev_res.status, 200);
    let rev_id = body_json(&rev_res)["reviews"][0]["id"]
        .as_str()
        .expect("rid")
        .to_string();

    // 도움됨: 본인 403, 타인 201
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/resources/{bid}/reviews/{rev_id}/helpful"),
                vec![],
                None,
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("self helpful 403")
        .status,
        403
    );
    let help = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/reviews/{rev_id}/helpful"),
            vec![],
            None,
        ),
        &user_ctx(other_id),
    )
    .expect("helpful")
    .expect("matched");
    assert_eq!(help.status, 201);
    assert_eq!(body_json(&help)["reviews"][0]["helpfulCount"], 1);

    // ── Group D: Review Curation ──
    let non_staff_cur = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/reviews/{rev_id}/curation"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("non staff curation");
    assert_eq!(non_staff_cur.status, 403);
    assert_eq!(non_staff_cur.body["code"], "market_review_curation_forbidden");

    let cur_get = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/reviews/{rev_id}/curation"),
            vec![],
            None,
        ),
        &user_ctx(admin_id),
    )
    .expect("curation get")
    .expect("matched");
    assert_eq!(body_json(&cur_get)["revision"], 0);

    let cur_set = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/reviews/{rev_id}/curation"),
            vec![],
            Some(json!({
                "placement": "featured",
                "expectedRevision": 0,
                "reason": "상세한 브러시 후기 선정",
            })),
        ),
        &user_ctx(admin_id),
    )
    .expect("curation set")
    .expect("matched");
    assert_eq!(body_json(&cur_set)["revision"], 1);
    assert_eq!(body_json(&cur_set)["placement"], "featured");

    // 낙관적 락 충돌 -> 409 currentRevision: 1
    let cur_conflict = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/reviews/{rev_id}/curation"),
            vec![],
            Some(json!({
                "placement": "normal",
                "expectedRevision": 0,
                "reason": "오래된 버전",
            })),
        ),
        &user_ctx(admin_id),
    )
    .expect_api_err("curation conflict");
    assert_eq!(cur_conflict.status, 409);
    assert_eq!(cur_conflict.body["code"], "market_review_curation_conflict");
    assert_eq!(cur_conflict.body["currentRevision"], 1);

    // 리뷰 삭제 -> 200
    let del_rev = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{bid}/review"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("delete review")
    .expect("matched");
    assert_eq!(body_json(&del_rev)["stats"]["totalCount"], 0);
}

#[test]
fn review_attachment_preserves_sandbox_csp_corp_and_blocks_uploading_r2_delete_race() {
    use super::review_attachment_storage::has_other_private_object_ref;
    use super::tests::asset_manifest;
    use super::tests_review_attachments::{build_png, multipart_req};
    use super::types::{ReviewAttachmentMetaRecord, ReviewAttachmentStorageRef};
    use crate::crypto::{random_uuid_v4, sha256_hex, unix_timestamp_ms};
    use crate::security_middleware::apply_security_headers;

    let (state, ledger, rt) = setup_env();
    rt.set_enabled_override(Some(true));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let asset = publish_one(&state, &ledger, &rt, pub_id, asset_manifest("pub/csp-race", "CSP 테스트 에셋", "1.0.0"));
    let aid = asset["id"].as_str().expect("aid").to_string();
    let _ = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/library/acquisitions/{aid}"), vec![], None),
        &user_ctx(buyer_id),
    ).expect("acquire");

    let create_intent = || -> String {
        let res = handle(
            &state, &ledger, &rt,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"),
                vec![],
                Some(json!({ "operationId": random_uuid_v4() })),
            ),
            &user_ctx(buyer_id),
        ).expect("intent").expect("matched");
        body_json(&res)["attachmentId"].as_str().expect("att").to_string()
    };

    let att1 = create_intent();
    let att2 = create_intent();
    let png = build_png(64, 64, None);
    let up1 = handle(
        &state, &ledger, &rt,
        &multipart_req(&format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att1}/content"), "image/png", &png),
        &user_ctx(buyer_id),
    ).expect("up1").expect("matched");
    assert_eq!(up1.status, 200);

    // 1) Draft content serves sandbox CSP (preserved across apply_security_headers) and same-origin CORP.
    let mut draft_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Get, &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att1}/content"), vec![], None),
        &user_ctx(buyer_id),
    ).expect("draft get").expect("matched");
    apply_security_headers(&mut draft_res, &state.config, "req-csp-test");
    assert_eq!(
        header_val(&draft_res, "Content-Security-Policy"),
        Some("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox")
    );
    assert_eq!(header_val(&draft_res, "Cross-Origin-Resource-Policy"), Some("same-origin"));

    // 2) After binding to public review, content serves cross-origin CORP + preserved sandbox CSP.
    let _ = handle(
        &state, &ledger, &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({ "rating": 5, "title": "공개 첨부", "content": "크로스 오리진 이미지 로드 확인", "attachmentIds": [att1] })),
        ),
        &user_ctx(buyer_id),
    ).expect("bind");
    let mut pub_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Get, &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att1}/content"), vec![], None),
        &anon_ctx(),
    ).expect("pub get").expect("matched");
    apply_security_headers(&mut pub_res, &state.config, "req-csp-pub");
    assert_eq!(
        header_val(&pub_res, "Content-Security-Policy"),
        Some("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox")
    );
    assert_eq!(header_val(&pub_res, "Cross-Origin-Resource-Policy"), Some("cross-origin"));

    // 3) Deleting unbound draft transitions state from "deleting" -> "deleted" after cleanup finishes.
    let del_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Delete, &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att2}"), vec![], None),
        &user_ctx(buyer_id),
    ).expect("delete draft").expect("matched");
    assert_eq!(del_res.status, 200);
    assert_eq!(ledger.lock().unwrap().review_attachments.get(&att2).unwrap().state, "deleted");

    // 4) R2 upload/delete race protection: an in-flight "uploading" attachment with matching digest protects shared PrivateObject.
    let hex_digest = sha256_hex(b"shared-image-bytes");
    let r2_ref = ReviewAttachmentStorageRef::PrivateObject {
        reference: json!({
            "objectPath": format!("sha256/{}/{}", &hex_digest[..2], hex_digest),
            "digest": format!("sha256:{hex_digest}"),
        }),
    };
    let inflight_id = random_uuid_v4();
    let deleting_id = random_uuid_v4();
    let now_ms = unix_timestamp_ms();
    {
        let mut g = ledger.lock().unwrap();
        g.review_attachments.insert(
            inflight_id.clone(),
            ReviewAttachmentMetaRecord {
                id: inflight_id.clone(), owner_id: buyer_id.into(), operation_id: random_uuid_v4(),
                thread_id: "toonspectrum:market-package:test".into(), resource_id: aid.clone(),
                review_id: None, review_key: None, position: None, state: "uploading".into(),
                content_type: None, width: None, height: None, byte_length: None,
                digest: Some(hex_digest.clone()), storage_ref: None,
                expires_at_ms: now_ms + 60_000, created_at_ms: now_ms, updated_at_ms: now_ms,
            },
        );
        assert!(has_other_private_object_ref(&g, &deleting_id, Some(&r2_ref)));
        g.review_attachments.get_mut(&inflight_id).unwrap().digest = Some(sha256_hex(b"other"));
        assert!(!has_other_private_object_ref(&g, &deleting_id, Some(&r2_ref)));
    }
}

#[test]
fn social_mutations_negotiate_accept_and_failed_blob_delete_keeps_deleting_state() {
    use super::tests::asset_manifest;
    use super::tests_review_attachments::{build_png, multipart_req};
    use crate::crypto::random_uuid_v4;

    let (state, ledger, rt) = setup_env();
    let tmp_dir = std::env::temp_dir().join(format!("ts-att-hardening-{}", random_uuid_v4()));
    std::fs::create_dir_all(&tmp_dir).expect("mkdir tmp");
    rt.set_enabled_override(Some(true));
    rt.set_local_dir_override(Some(tmp_dir.clone()));

    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let other_id = "33333333-3333-4333-8333-333333333333";
    let asset = publish_one(&state, &ledger, &rt, pub_id, asset_manifest("pub/neg-test", "협상 테스트 에셋", "1.0.0"));
    let aid = asset["id"].as_str().expect("aid").to_string();
    handle(&state, &ledger, &rt, &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/library/acquisitions/{aid}"), vec![], None), &user_ctx(buyer_id)).expect("acquire");

    let accept = format!("{PURCHASE_VERIFICATION_MEDIA_TYPE}, {REVIEW_PHOTO_MEDIA_TYPE}, {REVIEW_CURATION_MEDIA_TYPE}");
    let hdrs = || vec![("accept", accept.as_str())];

    let mk_att = || -> String {
        let r = handle(
            &state, &ledger, &rt,
            &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"), vec![], Some(json!({ "operationId": random_uuid_v4() }))),
            &user_ctx(buyer_id),
        ).expect("intent").expect("matched");
        let id = body_json(&r)["attachmentId"].as_str().expect("att").to_string();
        let up = handle(&state, &ledger, &rt, &multipart_req(&format!("/api/creator/marketplace/resources/{aid}/review-attachments/{id}/content"), "image/png", &build_png(32, 32, None)), &user_ctx(buyer_id)).expect("up").expect("matched");
        assert_eq!(up.status, 200);
        id
    };
    let att_bound = mk_att();
    let att_stuck = mk_att();

    // P1-2: All social mutations negotiate Accept & set Vary: Accept so negotiated fields stay authoritative.
    let rev_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Put, &format!("/api/creator/marketplace/resources/{aid}/review"), hdrs(), Some(json!({ "rating": 5, "title": "협상 검증", "content": "사진과 배지 확인", "attachmentIds": [&att_bound] }))),
        &user_ctx(buyer_id),
    ).expect("upsert").expect("matched");
    assert_eq!(header_val(&rev_res, "Vary"), Some("Accept"));
    let rj = body_json(&rev_res);
    assert_eq!(rj["reviewPhotos"]["enabled"], true);
    assert_eq!(rj["reviews"][0]["attachments"][0]["id"], att_bound);
    assert!(rj["reviews"][0]["verifiedPurchase"].is_boolean());
    assert_eq!(rj["reviews"][0]["curation"]["placement"], "normal");
    let rid = rj["reviews"][0]["id"].as_str().expect("rid").to_string();

    let help_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/resources/{aid}/reviews/{rid}/helpful"), hdrs(), None),
        &user_ctx(other_id),
    ).expect("helpful").expect("matched");
    assert_eq!(header_val(&help_res, "Vary"), Some("Accept"));
    let hj = body_json(&help_res);
    assert_eq!(hj["reviewPhotos"]["enabled"], true);
    assert_eq!(hj["reviews"][0]["attachments"][0]["id"], att_bound);
    assert_eq!(hj["reviews"][0]["curation"]["placement"], "normal");
    assert!(hj["reviews"][0]["verifiedPurchase"].is_boolean());

    let c_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/resources/{aid}/comments"), hdrs(), Some(json!({ "content": "협상 댓글" }))),
        &user_ctx(other_id),
    ).expect("comment").expect("matched");
    assert_eq!(header_val(&c_res, "Vary"), Some("Accept"));
    let cj = body_json(&c_res);
    assert_eq!(cj["reviews"][0]["attachments"][0]["id"], att_bound);
    let cid = cj["comments"][0]["id"].as_str().expect("cid").to_string();

    let like_res = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Post, &format!("/api/creator/marketplace/resources/{aid}/comments/{cid}/like"), hdrs(), None),
        &user_ctx(buyer_id),
    ).expect("like").expect("matched");
    assert_eq!(header_val(&like_res, "Vary"), Some("Accept"));
    assert_eq!(body_json(&like_res)["reviews"][0]["attachments"][0]["id"], att_bound);

    let del_c = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Delete, &format!("/api/creator/marketplace/resources/{aid}/comments/{cid}"), hdrs(), None),
        &user_ctx(other_id),
    ).expect("del comment").expect("matched");
    assert_eq!(header_val(&del_c, "Vary"), Some("Accept"));
    assert_eq!(body_json(&del_c)["reviews"][0]["attachments"][0]["id"], att_bound);

    let del_r = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Delete, &format!("/api/creator/marketplace/resources/{aid}/review"), hdrs(), None),
        &user_ctx(buyer_id),
    ).expect("del review").expect("matched");
    assert_eq!(header_val(&del_r, "Vary"), Some("Accept"));
    assert_eq!(body_json(&del_r)["reviewPhotos"]["enabled"], true);
    // Bound attachment retired by handle_delete_review must finalize in the injected `ledger`!
    assert_eq!(ledger.lock().unwrap().review_attachments.get(&att_bound).unwrap().state, "deleted");

    // P1-3: When disk deletion fails (target replaced by a directory), state MUST stay "deleting" rather than "deleted".
    let stuck_path = tmp_dir.join(&att_stuck[..2]).join(format!("{att_stuck}.bin"));
    std::fs::remove_file(&stuck_path).expect("rm file");
    std::fs::create_dir(&stuck_path).expect("replace with dir to force remove_file error");
    let del_fail = handle(
        &state, &ledger, &rt,
        &make_req(HttpMethod::Delete, &format!("/api/creator/marketplace/resources/{aid}/review-attachments/{att_stuck}"), vec![], None),
        &user_ctx(buyer_id),
    ).expect("delete attempt").expect("matched");
    assert_eq!(del_fail.status, 200);
    assert_eq!(ledger.lock().unwrap().review_attachments.get(&att_stuck).unwrap().state, "deleting");

    let _ = std::fs::remove_dir_all(&tmp_dir);
}
