#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 첨부 쿼터·원자적 리뷰 바인딩·커서·AI 응답 검증 단위 테스트.

use serde_json::json;

use super::recommendations::{execute_recommendation_with, AiRecommendationCompletion};
use super::tests::{
    anon_ctx, asset_manifest, body_json, make_req, publish_one, setup_env, user_ctx,
    HandleResultExt,
};
use super::tests_review_attachments::{build_jpeg, build_png, multipart_req};
use super::types::REVIEW_CURATION_MEDIA_TYPE;
use super::*;
use crate::crypto::random_uuid_v4;
use crate::http_types::HttpMethod;

#[test]
fn attachment_quotas_size_dimensions_jpeg_and_atomic_review_binding() {
    let (state, ledger, rt) = setup_env();
    rt.set_enabled_override(Some(true));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let other_id = "33333333-3333-4333-8333-333333333333";

    let asset = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/q1", "쿼터 에셋", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("id").to_string();
    for uid in [buyer_id, other_id] {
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
            &user_ctx(uid),
        )
        .expect("acq");
    }

    // pending 10건 생성 후 11번째 429
    let mut created_atts = Vec::new();
    for _ in 0..10 {
        let res = handle(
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
        assert_eq!(res.status, 201);
        created_atts.push(
            body_json(&res)["attachmentId"]
                .as_str()
                .expect("att id")
                .to_string(),
        );
    }
    let q_err = handle(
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
    .expect_api_err("pending quota 429");
    assert_eq!(q_err.status, 429);

    let att0 = &created_atts[0];
    // 5 MiB 초과 413
    let too_big = vec![0u8; 5 * 1024 * 1024 + 64];
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att0}/content"
                ),
                "image/png",
                &too_big,
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("oversize 413")
        .status,
        413
    );

    // 4MP 초과 (3000x2000 = 6MP) 400 거부
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att0}/content"
                ),
                "image/png",
                &build_png(3000, 2000, None),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("over 4MP 400")
        .status,
        400
    );

    // 다중 SOF 손상 JPEG 400 거부
    let mut bad_jpg = build_jpeg(64, 64, false);
    bad_jpg.splice(2..2, [0xff, 0xc0, 0x00, 0x0b, 8, 0, 64, 0, 64, 1, 1, 0x11, 0]);
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att0}/content"
                ),
                "image/jpeg",
                &bad_jpg,
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("multi SOF 400")
        .status,
        400
    );

    // 미업로드(reserved) 첨부 ID로 PUT /review 시도 시 원자적 거부 (리뷰 생성 안 됨)
    let atom_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{aid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "원자성 확인",
                "content": "업로드 전 첨부 ID는 실패해야 합니다.",
                "tags": [],
                "attachmentIds": [att0],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("unready attachment conflict");
    assert_eq!(atom_err.status, 409);
    let social_after = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{aid}/social"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("social")
    .expect("matched");
    assert!(body_json(&social_after)["viewer"]["myReviewId"].is_null());

    // buyer + other 각각 사진 업로드 후 리뷰 등록 -> photo-reviews 커서(기본/큐레이션) 왕복 검증
    let other_att = {
        let ir = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/resources/{aid}/review-attachments/intents"),
                vec![],
                Some(json!({ "operationId": random_uuid_v4() })),
            ),
            &user_ctx(other_id),
        )
        .expect("other intent")
        .expect("matched");
        body_json(&ir)["attachmentId"]
            .as_str()
            .expect("id")
            .to_string()
    };
    for (uid, att) in [(buyer_id, att0.clone()), (other_id, other_att)] {
        handle(
            &state,
            &ledger,
            &rt,
            &multipart_req(
                &format!(
                    "/api/creator/marketplace/resources/{aid}/review-attachments/{att}/content"
                ),
                "image/png",
                &build_png(80, 60, None),
            ),
            &user_ctx(uid),
        )
        .expect("upload ok");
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
                    "title": "포토 리뷰",
                    "content": "커서 페이지네이션 검증용 후기입니다.",
                    "tags": [],
                    "attachmentIds": [att],
                })),
            ),
            &user_ctx(uid),
        )
        .expect("review ok");
    }

    for accept_hdr in [vec![], vec![("accept", REVIEW_CURATION_MEDIA_TYPE)]] {
        let p1 = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/{aid}/photo-reviews?limit=1"),
                accept_hdr.clone(),
                None,
            ),
            &anon_ctx(),
        )
        .expect("p1")
        .expect("matched");
        let p1j = body_json(&p1);
        assert_eq!(p1j["items"].as_array().expect("arr").len(), 1);
        assert_eq!(p1j["totalCount"], 2);
        let cur = p1j["nextCursor"].as_str().expect("next cursor");
        let p2 = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!(
                    "/api/creator/marketplace/resources/{aid}/photo-reviews?limit=1&cursor={cur}"
                ),
                accept_hdr,
                None,
            ),
            &anon_ctx(),
        )
        .expect("p2")
        .expect("matched");
        let p2j = body_json(&p2);
        assert_eq!(p2j["items"].as_array().expect("arr").len(), 1);
        assert!(p2j["nextCursor"].is_null());
    }

    // 잘못된 포토 커서 400
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/{aid}/photo-reviews?cursor=not-valid"),
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .expect_api_err("bad photo cursor")
        .status,
        400
    );
}

#[test]
fn library_cursor_filters_and_ai_recommendation_strict_validation() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    for i in 0..3 {
        let rec = publish_one(
            &state,
            &ledger,
            &rt,
            pub_id,
            asset_manifest(&format!("pub/lib-{i}"), &format!("서재 에셋 {i}"), "1.0.0"),
        );
        let id = rec["id"].as_str().expect("id").to_string();
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/library/acquisitions/{id}"),
                vec![],
                None,
            ),
            &user_ctx(buyer_id),
        )
        .expect("acq");
    }

    // GET /library 커서 왕복 + view 불일치 커서 400
    let l1 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/library?limit=2",
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("lib1")
    .expect("matched");
    let l1j = body_json(&l1);
    assert_eq!(l1j["items"].as_array().expect("arr").len(), 2);
    assert_eq!(l1j["hasMore"], true);
    let lcur = l1j["nextCursor"].as_str().expect("cursor");
    let l2 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library?limit=2&cursor={lcur}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("lib2")
    .expect("matched");
    assert_eq!(body_json(&l2)["items"].as_array().expect("arr").len(), 1);
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/library?view=archived&cursor={lcur}"),
                vec![],
                None,
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("library cursor view mismatch")
        .status,
        400
    );

    // PATCH /library/:id 미존재 404
    let fake = random_uuid_v4();
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Patch,
                &format!("/api/creator/marketplace/library/{fake}"),
                vec![],
                Some(json!({ "archived": true })),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("missing lib item 404")
        .status,
        404
    );

    // AI 추천: transmissionConfirmed=false -> 400
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources/recommendations",
                vec![("idempotency-key", &random_uuid_v4())],
                Some(json!({
                    "brief": "추천 테스트",
                    "filters": {},
                    "dataClass": "public",
                    "transmissionConfirmed": false,
                })),
            ),
            &user_ctx(buyer_id),
        )
        .expect_api_err("transmission false 400")
        .status,
        400
    );

    // AI 추천: reason에 링크 포함 시 502 거부
    let bad_req = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources/recommendations",
        vec![("idempotency-key", &random_uuid_v4())],
        Some(json!({
            "brief": "서재 에셋 추천",
            "filters": {},
            "dataClass": "public",
            "transmissionConfirmed": true,
        })),
    );
    let bad_reason = execute_recommendation_with(
        &state,
        &ledger,
        &bad_req,
        &user_ctx(buyer_id),
        |_b, cands| {
            Ok(AiRecommendationCompletion {
                provider: "mock".into(),
                model: "mock".into(),
                content: json!({
                    "items": [{
                        "id": cands[0].id,
                        "reason": "자세한 내용은 https://example.invalid 참고"
                    }]
                })
                .to_string(),
            })
        },
    )
    .expect_api_err("link in reason 502");
    assert_eq!(bad_reason.status, 502);
    assert_eq!(bad_reason.body["code"], "MARKET_AI_INVALID_RESPONSE");
}

#[test]
fn ai_recommendations_sanitizes_bracket_and_scheme_tags_and_normalizes_uppercase_publisher() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    let mut manifest = asset_manifest("pub/bracket-tags", "www.펜선 [브러시] data:ink", "1.0.0");
    manifest["tags"] = json!(["[선화]", "data:ink", "https:test"]);
    let published = publish_one(&state, &ledger, &rt, pub_id, manifest);
    let published_id = published["id"].as_str().expect("id").to_string();

    let rec_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources/recommendations",
            vec![("idempotency-key", &random_uuid_v4())],
            Some(json!({
                "brief": "선화 펜선 브러시 추천",
                "filters": { "publisher": pub_id.to_ascii_uppercase() },
                "dataClass": "public",
                "transmissionConfirmed": true,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("recommendations 200 OK")
    .expect("matched");
    assert_eq!(rec_res.status, 200);
    let body = body_json(&rec_res);
    let items = body["items"].as_array().expect("items");
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["id"], json!(published_id));
    let reason = items[0]["reason"].as_str().expect("reason");
    assert!(super::recommendations::is_safe_ai_reason(reason));
}

#[test]
fn list_public_normalizes_uppercase_publisher_and_equates_standard_licenses() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";

    let mut studio_std = asset_manifest("pub/std-studio", "스튜디오 표준 소재", "1.0.0");
    studio_std["license"] = json!("toonstudio-standard");
    studio_std["attributionText"] = json!("");
    let r_studio = publish_one(&state, &ledger, &rt, pub_id, studio_std);

    let mut spectrum_std = asset_manifest("pub/std-spectrum", "스펙트럼 표준 소재", "1.0.0");
    spectrum_std["license"] = json!("toonspectrum-standard");
    spectrum_std["attributionText"] = json!("");
    let r_spectrum = publish_one(&state, &ledger, &rt, pub_id, spectrum_std);

    let mut cc0 = asset_manifest("pub/std-cc0", "CC0 소재", "1.0.0");
    cc0["license"] = json!("cc0-1.0");
    cc0["attributionText"] = json!("");
    let r_cc0 = publish_one(&state, &ledger, &rt, pub_id, cc0);

    // 대문자 publisher UUID 정규화
    let upper_pub = pub_id.to_ascii_uppercase();
    let pub_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources?publisher={upper_pub}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("uppercase publisher filter")
    .expect("matched");
    assert_eq!(body_json(&pub_res)["items"].as_array().expect("arr").len(), 3);

    // toonstudio-standard / toonspectrum-standard 양방향 동치 필터링
    for license in ["toonstudio-standard", "toonspectrum-standard"] {
        let lic_res = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources?license={license}"),
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .expect("standard license filter")
        .expect("matched");
        let ids: Vec<String> = body_json(&lic_res)["items"]
            .as_array()
            .expect("items")
            .iter()
            .map(|item| item["id"].as_str().expect("id").to_string())
            .collect();
        assert_eq!(ids.len(), 2);
        assert!(ids.contains(&r_studio["id"].as_str().unwrap().to_string()));
        assert!(ids.contains(&r_spectrum["id"].as_str().unwrap().to_string()));
        assert!(!ids.contains(&r_cc0["id"].as_str().unwrap().to_string()));
    }
}
