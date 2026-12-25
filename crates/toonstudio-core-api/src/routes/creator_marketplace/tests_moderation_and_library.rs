#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 신고·모더레이션·고아 신고·라이브러리·AI 추천 단위 테스트.

use serde_json::json;

use super::recommendations::{execute_recommendation_with, AiRecommendationCompletion};
use super::tests::{
    anon_ctx, asset_manifest, body_json, brush_manifest, header_val, make_req, publish_one,
    setup_env, user_ctx, HandleResultExt,
};
use super::*;
use crate::crypto::random_uuid_v4;
use crate::http_types::HttpMethod;
use crate::storage_types::AppConfigRecord;

#[test]
fn reports_moderation_orphan_dismiss_and_rate_limits() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let staff_id = "44444444-4444-4444-8444-444444444444";

    let rec = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/mod", "검수 대상", "1.0.0"),
    );
    let rid = rec["id"].as_str().expect("id").to_string();

    let self_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{rid}/report"),
            vec![],
            Some(json!({ "reason": "spam", "details": "self" })),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("self report");
    assert_eq!(self_err.status, 400);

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
    .expect("report")
    .expect("matched");
    assert_eq!(rep.status, 201);
    let rep_id = body_json(&rep)["reportId"]
        .as_str()
        .expect("rep id")
        .to_string();

    // 자동 숨김 없음 확인
    let still_public = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{rid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("still visible")
    .expect("matched");
    assert_eq!(still_public.status, 200);

    let dup = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{rid}/report"),
            vec![],
            Some(json!({ "reason": "spam" })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("dup report");
    assert_eq!(dup.status, 409);

    let non_staff = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/moderation",
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("non staff");
    assert_eq!(non_staff.status, 403);

    let queue = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/moderation",
            vec![],
            None,
        ),
        &user_ctx(staff_id),
    )
    .expect("staff queue")
    .expect("matched");
    assert_eq!(body_json(&queue)["items"].as_array().expect("arr").len(), 1);

    let attached_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/moderation/reports/{rep_id}"),
            vec![],
            Some(json!({ "action": "dismiss", "note": "orphan check" })),
        ),
        &user_ctx(staff_id),
    )
    .expect_api_err("still attached");
    assert_eq!(attached_err.status, 409);

    let hide = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{rid}/moderation"),
            vec![],
            Some(json!({ "action": "hide", "sourceReportId": rep_id, "note": "권리 검토 숨김" })),
        ),
        &user_ctx(staff_id),
    )
    .expect("hide")
    .expect("matched");
    let hj = body_json(&hide);
    assert_eq!(hj["hidden"], true);
    assert_eq!(hj["reviewedReportCount"], 1);
    assert!(hj["decisionId"].as_str().is_some());

    let _ = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{rid}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("delist while hidden");
    let restore = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{rid}/moderation"),
            vec![],
            Some(json!({ "action": "restore", "note": "검토 완료 복구" })),
        ),
        &user_ctx(staff_id),
    )
    .expect("restore")
    .expect("matched");
    assert_eq!(body_json(&restore)["hidden"], false);
    assert_eq!(body_json(&restore)["delisted"], true);

    let orphan_rep_id = random_uuid_v4();
    let orphan_snap = random_uuid_v4();
    {
        let mut guard = ledger.lock().expect("lock");
        guard.reports.insert(
            orphan_rep_id.clone(),
            types::ResourceReportRecord {
                id: orphan_rep_id.clone(),
                resource_id: None,
                resource_snapshot_id: orphan_snap,
                package_publisher_id: pub_id.into(),
                package_id: "pub/deleted".into(),
                package_moderation_revision: 0,
                package_report_epoch: 1,
                reporter_id: Some(buyer_id.into()),
                reporter_key_hash: "a".repeat(64),
                reason: "spam".into(),
                details: "orphan".into(),
                status: "open".into(),
                resolution_note: String::new(),
                reviewed_by: None,
                reviewed_at_ms: None,
                created_at_ms: 1_700_000_000_000,
                evidence: json!({
                    "schemaVersion": 3,
                    "resourceId": random_uuid_v4(),
                    "publisherId": pub_id,
                    "packageId": "pub/deleted",
                    "packageModerationRevision": 0,
                    "packageReportEpoch": 1,
                    "name": "삭제됨",
                    "kind": "brush",
                    "resourceVersion": "1.0.0",
                    "license": "cc0-1.0",
                    "manifestHash": "b".repeat(64),
                    "manifestByteSize": 100,
                    "releaseCreatedAt": "2026-01-01T00:00:00.000Z",
                }),
            },
        );
    }
    let dismiss_orphan = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/moderation/reports/{orphan_rep_id}"),
            vec![],
            Some(json!({ "action": "dismiss", "note": "고아 신고 정리" })),
        ),
        &user_ctx(staff_id),
    )
    .expect("dismiss orphan")
    .expect("matched");
    assert_eq!(body_json(&dismiss_orphan)["dismissedReportCount"], 1);
}

#[test]
fn library_acquisitions_payment_required_confirmations_and_recommendations() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    let brush = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/b1", "수묵 선화 브러시", "1.0.0"),
    );
    let bid = brush["id"].as_str().expect("id").to_string();
    let bhash = brush["manifestHash"].as_str().expect("hash").to_string();
    let asset = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/a1", "학원 배경", "1.0.0"),
    );
    let aid = asset["id"].as_str().expect("id").to_string();

    state
        .storage
        .set_app_config(AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..AppConfigRecord::default()
        })
        .expect("set paid");
    let pay_err = handle(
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
    .expect_api_err("402 expected");
    assert_eq!(pay_err.status, 402);
    assert_eq!(pay_err.body["code"], "commerce_payment_required");
    assert_eq!(pay_err.body["currency"], "KRW");

    state
        .storage
        .set_app_config(AppConfigRecord::default())
        .expect("set free");

    let target = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("target")
    .expect("matched");
    assert_eq!(
        header_val(&target, "Cache-Control"),
        Some("private, no-store, max-age=0")
    );
    let lpid = body_json(&target)["logicalPackId"]
        .as_str()
        .expect("lpid")
        .to_string();

    let acq = handle(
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
    .expect("acquire")
    .expect("matched");
    assert_eq!(acq.status, 200);
    let lib_item_id = body_json(&acq)["libraryItemId"]
        .as_str()
        .expect("item id")
        .to_string();

    let arch = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/library/{lib_item_id}"),
            vec![],
            Some(json!({ "archived": true })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("archive")
    .expect("matched");
    assert_eq!(body_json(&arch)["membership"], "archived");

    let re_acq = handle(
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
    .expect("unarchive via acquire")
    .expect("matched");
    assert_eq!(body_json(&re_acq)["membership"], "active");
    assert_eq!(body_json(&re_acq)["changed"], true);

    let bad_kind = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/install-confirmations/{aid}"),
            vec![],
            Some(json!({
                "schemaVersion": 1,
                "logicalPackId": logical_pack_id(pub_id, "pub/a1"),
                "packageFingerprint": asset["manifestHash"],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("asset not confirmable");
    assert_eq!(bad_kind.status, 400);

    let conf = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/install-confirmations/{bid}"),
            vec![],
            Some(json!({
                "schemaVersion": 1,
                "logicalPackId": lpid,
                "packageFingerprint": bhash,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("confirm")
    .expect("matched");
    assert_eq!(conf.status, 200);
    assert_eq!(body_json(&conf)["confirmation"]["releaseOrdinal"], 1);

    let list_lib = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/library?view=active",
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("list library")
    .expect("matched");
    assert_eq!(
        body_json(&list_lib)["items"][0]["updateState"],
        "account-confirmed-current-head"
    );

    let unauth_ai = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources/recommendations",
            vec![],
            Some(json!({
                "brief": "선화 브러시 추천",
                "filters": {},
                "dataClass": "public",
                "transmissionConfirmed": true,
            })),
        ),
        &anon_ctx(),
    )
    .expect_api_err("401 login required");
    assert_eq!(unauth_ai.status, 401);
    assert_eq!(unauth_ai.body["code"], "MARKET_AI_LOGIN_REQUIRED");

    let no_idem = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources/recommendations",
            vec![],
            Some(json!({
                "brief": "선화 브러시 추천",
                "filters": {},
                "dataClass": "public",
                "transmissionConfirmed": true,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("400 idempotency required");
    assert_eq!(no_idem.status, 400);
    assert_eq!(no_idem.body["code"], "MARKET_AI_IDEMPOTENCY_REQUIRED");

    let op_id = random_uuid_v4();
    let rec_req = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources/recommendations",
        vec![("idempotency-key", &op_id)],
        Some(json!({
            "brief": "선화 잉크 브러시",
            "filters": {},
            "dataClass": "public",
            "transmissionConfirmed": true,
        })),
    );
    let ai_ok = handle(&state, &ledger, &rt, &rec_req, &user_ctx(buyer_id))
        .expect("ai ok")
        .expect("matched");
    assert_eq!(ai_ok.status, 200);
    assert_eq!(body_json(&ai_ok)["source"], "ai");

    let ai_replay = handle(&state, &ledger, &rt, &rec_req, &user_ctx(buyer_id))
        .expect("ai replay")
        .expect("matched");
    assert_eq!(body_json(&ai_replay), body_json(&ai_ok));

    let op_id2 = random_uuid_v4();
    let req2 = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources/recommendations",
        vec![("idempotency-key", &op_id2)],
        Some(json!({
            "brief": "교실 배경",
            "filters": {},
            "dataClass": "public",
            "transmissionConfirmed": true,
        })),
    );
    let changed_err = execute_recommendation_with(
        &state,
        &ledger,
        &req2,
        &user_ctx(buyer_id),
        |_brief, cands| {
            let picked = cands[0].id.clone();
            if let Ok(mut g) = ledger.lock() {
                if let Some(r) = g.resources.get_mut(&picked) {
                    r.manifest_hash = "f".repeat(64);
                }
            }
            Ok(AiRecommendationCompletion {
                provider: "mock_ranker".into(),
                model: "test-model".into(),
                content: json!({
                    "items": [{ "id": picked, "reason": "배경 연출에 잘 맞아요." }]
                })
                .to_string(),
            })
        },
    )
    .expect_api_err("catalog changed 409");
    assert_eq!(changed_err.status, 409);
    assert_eq!(changed_err.body["code"], "MARKET_AI_CATALOG_CHANGED");
}

#[test]
fn guest_acquisition_target_allows_public_and_hides_unpublished_unless_owner_or_staff() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let other_id = "22222222-2222-4222-8222-222222222222";
    let staff_id = "44444444-4444-4444-8444-444444444444";

    let brush = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/guest-cart", "게스트 장바구니 브러시", "1.0.0"),
    );
    let bid = brush["id"].as_str().expect("id").to_string();

    // Unauthenticated guest resolves a public listed resource with 200.
    let guest_ok = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("guest acquisition target")
    .expect("matched");
    assert_eq!(guest_ok.status, 200);
    let gj = body_json(&guest_ok);
    assert_eq!(gj["state"], "available");
    assert_eq!(gj["requestReleaseId"], bid);
    assert_eq!(gj["currentHead"]["id"], bid);

    // Delist the resource: guest and non-owner get 404, owner and staff get 200 unavailable.
    handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("delist");

    let guest_404 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect_api_err("guest delisted 404");
    assert_eq!(guest_404.status, 404);

    let other_404 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(other_id),
    )
    .expect_api_err("non-owner delisted 404");
    assert_eq!(other_404.status, 404);

    let owner_unavail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("owner sees delisted unavailable")
    .expect("matched");
    assert_eq!(owner_unavail.status, 200);
    assert_eq!(body_json(&owner_unavail)["state"], "unavailable");
    assert_eq!(body_json(&owner_unavail)["reason"], "owner-delisted");

    let staff_unavail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(staff_id),
    )
    .expect("staff sees delisted unavailable")
    .expect("matched");
    assert_eq!(staff_unavail.status, 200);
    assert_eq!(body_json(&staff_unavail)["state"], "unavailable");
}

#[test]
fn publish_rejects_kind_change_on_same_package_and_normalizes_uppercase_uuid_params() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";

    let published = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest("pub/immutable-kind", "원래 브러시", "1.0.0"),
    );
    let rid = published["id"].as_str().expect("id").to_string();

    // Same packageId bump attempting to change kind from "brush" -> "asset" fails with 400.
    let kind_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(asset_manifest("pub/immutable-kind", "종류 변경 시도", "1.1.0")),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("kind change rejected with 400");
    assert_eq!(kind_err.status, 400);
    assert_eq!(
        kind_err.body["code"],
        "creator_marketplace_resource_kind_immutable"
    );
    assert_eq!(
        kind_err.body["message"],
        "같은 패키지의 판올림에서는 소재 종류를 바꿀 수 없어요."
    );

    // Uppercase UUID path params normalize to lowercase and match lowercase ledger keys.
    let upper_id = rid.to_ascii_uppercase();
    let detail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{upper_id}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("uppercase resource detail")
    .expect("matched");
    assert_eq!(detail.status, 200);
    assert_eq!(body_json(&detail)["id"], rid);
    assert_eq!(body_json(&detail)["isOwner"], true);

    let target = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{upper_id}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("uppercase acquisition target")
    .expect("matched");
    assert_eq!(target.status, 200);
    assert_eq!(body_json(&target)["requestReleaseId"], rid);
    assert_eq!(body_json(&target)["currentHead"]["id"], rid);
}
