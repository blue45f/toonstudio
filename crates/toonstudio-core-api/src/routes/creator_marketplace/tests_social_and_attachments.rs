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
