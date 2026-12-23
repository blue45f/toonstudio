#![forbid(unsafe_code)]
//! 공식·CC0·GPT25·절차형 스타터 카탈로그(394건) 병합·폴백·실체화·소셜·공개 캐시 헤더 단위 테스트.

use serde_json::json;

use super::tests::{
    anon_ctx, body_json, header_val, make_req, setup_env, user_ctx, HandleResultExt,
};
use super::*;
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;

#[test]
fn starter_catalog_parity_fallback_materialization_social_and_public_cache() {
    let (state, ledger, rt) = setup_env();
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let starters = starter_catalog::all_starters();
    assert!(starters.len() >= 380);
    for kind in types::RESOURCE_KINDS {
        assert!(
            starters.iter().any(|s| s.kind == kind),
            "missing starter kind {kind}"
        );
    }

    // 공개 목록: 익명 요청은 Cloudflare 엣지 공개 캐시 헤더, 인증 헤더 포함 시 private, no-store
    let anon_list = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources?limit=5",
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("anon list")
    .expect("matched");
    assert_eq!(anon_list.status, 200);
    assert_eq!(
        header_val(&anon_list, "Cache-Control"),
        Some("public, max-age=30, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400")
    );
    assert_eq!(
        header_val(&anon_list, "Vary"),
        Some("Authorization, Cookie, X-User-Id")
    );
    assert_eq!(body_json(&anon_list)["items"].as_array().expect("arr").len(), 5);

    for (hdr_k, hdr_v) in [
        ("authorization", "Bearer secret"),
        ("cookie", "sid=abc"),
        ("x-user-id", buyer_id),
    ] {
        let authed_list = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                "/api/creator/marketplace/resources?limit=2",
                vec![(hdr_k, hdr_v)],
                None,
            ),
            &anon_ctx(),
        )
        .expect("authed list")
        .expect("matched");
        assert_eq!(
            header_val(&authed_list, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );
    }

    // 스타터 단건 상세·식별자·이력(cursor=1 빈 페이지 포함)·획득 대상 조회
    let brush_starter = starters
        .iter()
        .find(|s| s.kind == "brush")
        .expect("brush starter");
    let sid = brush_starter.id.as_str();

    let detail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{sid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("starter detail")
    .expect("matched");
    assert_eq!(body_json(&detail)["id"], sid);
    assert_eq!(body_json(&detail)["publisher"]["name"], "ToonStudio 공식");

    let ident = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{sid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("starter ident")
    .expect("matched");
    assert_eq!(body_json(&ident)["availability"], "listed");

    let hist = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{sid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("starter hist")
    .expect("matched");
    let hj = body_json(&hist);
    assert_eq!(hj["anchor"]["listed"], true);
    assert_eq!(hj["hasMore"], false);
    assert!(hj["nextCursor"].is_null());
    assert_eq!(hj["items"][0]["releaseOrdinal"], 1);
    assert_eq!(hj["items"][0]["selected"], true);

    let hist_cur1 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{sid}?cursor=1"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("starter hist cursor=1")
    .expect("matched");
    assert!(body_json(&hist_cur1)["items"].as_array().expect("arr").is_empty());

    // 미실체화 스타터에도 댓글 작성 및 소셜 조회 가능
    let comment = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{sid}/comments"),
            vec![],
            Some(json!({ "content": "공식 스타터 브러시 잘 쓰겠습니다!" })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("starter comment")
    .expect("matched");
    assert_eq!(comment.status, 201);
    assert_eq!(body_json(&comment)["totalCommentCount"], 1);

    let target = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{sid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("starter acq target")
    .expect("matched");
    assert_eq!(body_json(&target)["state"], "available");
    let lpid = body_json(&target)["logicalPackId"]
        .as_str()
        .expect("lpid")
        .to_string();

    // 획득 + 설치 확인 -> 원장·저장소 실체화 및 중복 목록 제거·리뷰 검증
    let acq = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{sid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("starter acquire")
    .expect("matched");
    assert_eq!(acq.status, 200);
    assert!(state.storage.find_user_by_id(&brush_starter.publisher_id).is_some());
    assert!(ledger.lock().expect("lock").valid());
    assert!(ledger.lock().expect("lock").resources.contains_key(sid));

    // 실체화 후에도 브러시 목록에서 동일 스타터가 중복되지 않아야 함
    let brush_list = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources?kind=brush&limit=20",
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("brush list")
    .expect("matched");
    let brush_items = body_json(&brush_list)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert_eq!(
        brush_items.iter().filter(|i| i["id"] == json!(sid)).count(),
        1
    );

    let conf = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/install-confirmations/{sid}"),
            vec![],
            Some(json!({
                "schemaVersion": 1,
                "logicalPackId": lpid,
                "packageFingerprint": brush_starter.manifest_hash,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("starter install confirm")
    .expect("matched");
    assert_eq!(conf.status, 200);

    let rev = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Put,
            &format!("/api/creator/marketplace/resources/{sid}/review"),
            vec![],
            Some(json!({
                "rating": 5,
                "title": "공식 스타터 만족",
                "content": "바로 스튜디오에서 설치해 잘 쓰고 있어요.",
                "tags": ["공식"],
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("starter review")
    .expect("matched");
    assert_eq!(rev.status, 200);
    assert_eq!(body_json(&rev)["stats"]["totalCount"], 1);
}

fn collect_all_public_ids_for_kind(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    rt: &CreatorMarketplaceAttachmentRuntime,
    kind: &str,
) -> Vec<String> {
    let mut ids = Vec::new();
    let mut cursor: Option<String> = None;
    loop {
        let target = match &cursor {
            Some(c) => format!("/api/creator/marketplace/resources?kind={kind}&limit=20&cursor={c}"),
            None => format!("/api/creator/marketplace/resources?kind={kind}&limit=20"),
        };
        let res = handle(
            state,
            ledger,
            rt,
            &make_req(HttpMethod::Get, &target, vec![], None),
            &anon_ctx(),
        )
        .expect("list kind")
        .expect("matched");
        assert_eq!(res.status, 200);
        let body = body_json(&res);
        for item in body["items"].as_array().expect("items") {
            if let Some(id) = item["id"].as_str() {
                ids.push(id.to_string());
            }
        }
        if body["hasMore"].as_bool() == Some(true) {
            cursor = body["nextCursor"].as_str().map(str::to_string);
            assert!(cursor.is_some());
        } else {
            break;
        }
    }
    ids
}

#[test]
fn unmaterialized_starter_report_and_staff_moderation_hide_without_reappearing() {
    let (state, ledger, rt) = setup_env();
    let reporter_id = "22222222-2222-4222-8222-222222222222";
    let staff_id = "44444444-4444-4444-8444-444444444444";

    let brush_starters: Vec<_> = starter_catalog::all_starters()
        .iter()
        .filter(|s| s.kind == "brush")
        .collect();
    assert!(brush_starters.len() >= 2);
    let reported_starter = brush_starters[0];
    let direct_mod_starter = brush_starters[1];

    // 1) 미실체화 스타터 신고 -> 201 성공 + 원장 실체화 + 운영 검수 큐 노출
    assert!(!ledger.lock().expect("lock").resources.contains_key(&reported_starter.id));
    let report_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{}/report", reported_starter.id),
            vec![],
            Some(json!({ "reason": "copyright", "details": "공식 스타터 권리 검토 요청" })),
        ),
        &user_ctx(reporter_id),
    )
    .expect("unmaterialized starter report")
    .expect("matched");
    assert_eq!(report_res.status, 201);
    let report_id = body_json(&report_res)["reportId"]
        .as_str()
        .expect("reportId")
        .to_string();
    assert!(ledger.lock().expect("lock").valid());
    assert!(ledger.lock().expect("lock").resources.contains_key(&reported_starter.id));

    let queue = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/moderation?status=open",
            vec![],
            None,
        ),
        &user_ctx(staff_id),
    )
    .expect("moderation queue")
    .expect("matched");
    assert_eq!(queue.status, 200);
    let queue_items = body_json(&queue)["items"].as_array().cloned().unwrap_or_default();
    assert_eq!(queue_items.len(), 1);
    assert_eq!(queue_items[0]["reportId"], json!(report_id));
    assert_eq!(queue_items[0]["currentResource"]["id"], json!(reported_starter.id));

    let hide_reported = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{}/moderation", reported_starter.id),
            vec![],
            Some(json!({
                "action": "hide",
                "sourceReportId": report_id,
                "note": "신고 기반 스타터 숨김",
            })),
        ),
        &user_ctx(staff_id),
    )
    .expect("hide reported starter")
    .expect("matched");
    assert_eq!(hide_reported.status, 200);
    assert_eq!(body_json(&hide_reported)["hidden"], json!(true));
    assert_eq!(body_json(&hide_reported)["reviewedReportCount"], json!(1));

    // 2) 미실체화·미신고 스타터에 운영자 직접 PATCH .../moderation 숨김 -> 200 성공
    assert!(!ledger.lock().expect("lock").resources.contains_key(&direct_mod_starter.id));
    let direct_hide = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{}/moderation", direct_mod_starter.id),
            vec![],
            Some(json!({
                "action": "hide",
                "note": "선제 운영 숨김",
            })),
        ),
        &user_ctx(staff_id),
    )
    .expect("direct moderate unmaterialized starter")
    .expect("matched");
    assert_eq!(direct_hide.status, 200);
    assert_eq!(body_json(&direct_hide)["hidden"], json!(true));
    assert_eq!(body_json(&direct_hide)["changed"], json!(true));
    assert!(ledger.lock().expect("lock").valid());

    // 3) 숨긴 스타터 2건 모두 공개 목록 전체 페이지와 단건 상세에서 사라지고 starter_catalog에서 재노출되지 않음
    let public_brush_ids = collect_all_public_ids_for_kind(&state, &ledger, &rt, "brush");
    assert!(!public_brush_ids.contains(&reported_starter.id));
    assert!(!public_brush_ids.contains(&direct_mod_starter.id));

    for hidden_id in [&reported_starter.id, &direct_mod_starter.id] {
        let detail_err = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/{hidden_id}"),
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .expect_api_err("hidden starter detail must 404");
        assert_eq!(detail_err.status, 404);
    }

    // 복구 시 중복 없이 1건만 재노출
    let restore = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Patch,
            &format!("/api/creator/marketplace/resources/{}/moderation", direct_mod_starter.id),
            vec![],
            Some(json!({ "action": "restore", "note": "검토 완료 복구" })),
        ),
        &user_ctx(staff_id),
    )
    .expect("restore starter")
    .expect("matched");
    assert_eq!(restore.status, 200);
    assert_eq!(body_json(&restore)["hidden"], json!(false));
    let restored_ids = collect_all_public_ids_for_kind(&state, &ledger, &rt, "brush");
    assert_eq!(
        restored_ids.iter().filter(|id| *id == &direct_mod_starter.id).count(),
        1
    );
}

#[test]
fn starter_uppercase_uuid_acquisition_succeeds_without_superseded_error() {
    let (state, ledger, rt) = setup_env();
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let starter = starter_catalog::all_starters()
        .iter()
        .find(|s| s.kind == "brush")
        .expect("brush starter");
    let upper_id = starter.id.to_ascii_uppercase();
    assert_ne!(upper_id, starter.id);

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
        &user_ctx(buyer_id),
    )
    .expect("uppercase acquisition target")
    .expect("matched");
    assert_eq!(target.status, 200);
    assert_eq!(body_json(&target)["state"], json!("available"));

    let acq = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{upper_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("uppercase starter acquire")
    .expect("matched");
    assert_eq!(acq.status, 200);
    assert_eq!(body_json(&acq)["changed"], json!(true));
    assert_eq!(body_json(&acq)["membership"], json!("active"));
    assert!(ledger.lock().expect("lock").valid());
    assert!(ledger.lock().expect("lock").resources.contains_key(&starter.id));

    // 동일 대문자 UUID 재획득도 멱등 200(changed: false)
    let acq_again = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{upper_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("uppercase starter re-acquire")
    .expect("matched");
    assert_eq!(acq_again.status, 200);
    assert_eq!(body_json(&acq_again)["changed"], json!(false));
}
