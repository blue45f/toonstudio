#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 속도 제한·매니페스트 크기 게이트·식별/이력 경계 단위 테스트.

use serde_json::json;

use super::tests::{
    anon_ctx, asset_manifest, body_json, brush_manifest, make_req, publish_one, setup_env,
    user_ctx, HandleResultExt,
};
use super::*;
use crate::crypto::random_uuid_v4;
use crate::http_types::HttpMethod;

#[test]
fn publish_and_report_rate_limits_and_manifest_size_gates() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    // SHA-256 불일치 매니페스트 거부 (400)
    let mut bad_sha = brush_manifest("pub/badsha", "해시 오류", "1.0.0");
    bad_sha["entries"][0]["delivery"]["sha256"] = json!("0".repeat(64));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources",
                vec![],
                Some(bad_sha),
            ),
            &user_ctx(pub_id),
        )
        .expect_api_err("sha mismatch")
        .status,
        400
    );

    // 16 KiB 초과 엔트리 거부 (400)
    let mut huge_entry = brush_manifest("pub/huge", "초대형 엔트리", "1.0.0");
    huge_entry["entries"][0]["delivery"]["payload"]["definition"]["snapshot"]["pad"] =
        json!("a".repeat(17_000));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources",
                vec![],
                Some(huge_entry),
            ),
            &user_ctx(pub_id),
        )
        .expect_api_err("oversized entry")
        .status,
        400
    );

    // 1시간 20회 발행 후 21번째 발행 429 차단
    let mut ids = Vec::new();
    for i in 0..20 {
        let rec = publish_one(
            &state,
            &ledger,
            &rt,
            pub_id,
            asset_manifest(&format!("pub/rl-{i}"), &format!("속도 에셋 {i}"), "1.0.0"),
        );
        ids.push(rec["id"].as_str().expect("id").to_string());
    }
    let pub_rl = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(asset_manifest("pub/rl-over", "초과 발행", "1.0.0")),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("publish rate limit 429");
    assert_eq!(pub_rl.status, 429);

    // 다른 발행자로 21번째 리소스 발행 (신고 속도 제한 대상)
    let other_pub = "33333333-3333-4333-8333-333333333333";
    let extra = publish_one(
        &state,
        &ledger,
        &rt,
        other_pub,
        asset_manifest("other/rl-extra", "추가 대상", "1.0.0"),
    );
    let extra_id = extra["id"].as_str().expect("id").to_string();

    // 24시간 20건 신고 후 21번째 신고 429 + 자동 숨김 없음 검증
    for rid in &ids {
        let rep = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/resources/{rid}/report"),
                vec![],
                Some(json!({ "reason": "copyright", "details": "검토 요청" })),
            ),
            &user_ctx(buyer_id),
        )
        .expect("report ok")
        .expect("matched");
        assert_eq!(rep.status, 201);
    }
    let still_public = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{}", ids[0]),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("still visible")
    .expect("matched");
    assert_eq!(still_public.status, 200);

    let rep_rl = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{extra_id}/report"),
            vec![],
            Some(json!({ "reason": "spam", "details": "21번째 신고" })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("report rate limit 429");
    assert_eq!(rep_rl.status, 429);
    assert_eq!(rep_rl.body["code"], "creator_marketplace_report_rate_limited");
}

#[test]
fn identity_all_four_states_history_cursors_and_owned_views() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let staff_id = "44444444-4444-4444-8444-444444444444";
    let susp_id = "66666666-6666-4666-8666-666666666666";

    let r1 = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/hist", "이력 브러시", "1.0.0"),
    );
    let _r2 = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/hist", "이력 브러시", "1.1.0"),
    );
    let r3 = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/hist", "이력 브러시", "1.2.0"),
    );
    let id1 = r1["id"].as_str().expect("id1").to_string();
    let id3 = r3["id"].as_str().expect("id3").to_string();

    // 1) listed
    let ident_listed = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{id3}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("listed")
    .expect("matched");
    assert_eq!(body_json(&ident_listed)["availability"], "listed");

    // 공개 릴리스 히스토리 커서 페이지네이션 (limit=1)
    let h1 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{id3}?limit=1"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("h1")
    .expect("matched");
    let h1j = body_json(&h1);
    assert_eq!(h1j["items"].as_array().expect("arr").len(), 1);
    assert_eq!(h1j["hasMore"], true);
    let cur = h1j["nextCursor"].as_u64().expect("ordinal cursor");
    let h2 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{id3}?limit=5&cursor={cur}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("h2")
    .expect("matched");
    assert_eq!(body_json(&h2)["items"].as_array().expect("arr").len(), 2);

    // mine / mine/heads / mine/history
    let mine = handle(
        &state,
        &ledger,
        &rt,
        &make_req(HttpMethod::Get, "/api/creator/marketplace/resources/mine", vec![], None),
        &user_ctx(pub_id),
    )
    .expect("mine")
    .expect("matched");
    assert_eq!(body_json(&mine)["items"].as_array().expect("arr").len(), 1);
    let heads = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/mine/heads",
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("heads")
    .expect("matched");
    assert_eq!(body_json(&heads)["items"][0]["resource"]["id"], r3["id"]);
    let mhist = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/mine/history?packageId=pub/hist&limit=2",
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("mine hist")
    .expect("matched");
    assert_eq!(body_json(&mhist)["items"].as_array().expect("arr").len(), 2);
    assert_eq!(body_json(&mhist)["hasMore"], true);

    // 2) owner-delisted
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{id3}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("delist");
    let ident_delisted = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{id1}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("delisted ident")
    .expect("matched");
    assert_eq!(body_json(&ident_delisted)["availability"], "owner-delisted");

    // 3) moderator-hidden
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{id3}/moderation"),
            vec![],
            Some(json!({ "action": "hide", "note": "정책 위반 숨김" })),
        ),
        &user_ctx(staff_id),
    )
    .expect("mod hide");
    let ident_hidden = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{id3}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("hidden ident")
    .expect("matched");
    assert_eq!(body_json(&ident_hidden)["availability"], "moderator-hidden");

    // 4) publisher-unavailable (정지 계정 발행 레코드 시드)
    let orphan_rec_id = random_uuid_v4();
    if let Ok(mut g) = ledger.lock() {
        let mut cloned = g.resources.get(&id3).expect("r3").clone();
        cloned.id = orphan_rec_id.clone();
        cloned.publisher_id = susp_id.into();
        cloned.package_id = "susp/pkg".into();
        cloned.delisted_at_ms = None;
        g.resources.insert(orphan_rec_id.clone(), cloned);
    }
    let ident_unavail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{orphan_rec_id}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("unavail ident")
    .expect("matched");
    assert_eq!(
        body_json(&ident_unavail)["availability"],
        "publisher-unavailable"
    );

    // 미존재 UUID 404
    let missing_id = random_uuid_v4();
    assert_eq!(
        handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/identity/{missing_id}"),
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .expect_api_err("missing identity")
        .status,
        404
    );
}
