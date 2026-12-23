#![forbid(unsafe_code)]

use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::json;

use super::tests::{ctx_for, make_state, req_json, resp_header, resp_json};
use super::types::{
    CommunityAttachmentRuntime, CommunityLedger, CommunityReviewLikeRecord, CommunityReviewRecord,
};
use super::{
    admin_clear_post_attachments, admin_delete_post, admin_list_moderation_comments,
    admin_list_moderation_reviews, admin_list_posts, admin_list_reports, admin_resolve_report,
    admin_set_content_visibility, handle, handle_public_boards_cacheable, has_auth_headers,
    matches_path,
};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;
use crate::routes::messaging::MessageBlockRecord;

#[test]
fn matches_path_boundaries_and_public_boards_cache_isolation() {
    assert!(matches_path("/api/community/boards"));
    assert!(matches_path("/api/community/cafes/fantasy-club"));
    assert!(matches_path("/api/community/posts"));
    assert!(matches_path("/api/reviews"));
    assert!(matches_path("/api/reviews/rev-1/replies"));
    assert!(!matches_path("/api/community/participation"));
    assert!(!matches_path("/api/community/participation/status"));
    assert!(!matches_path("/api/titles/t-1/reviews"));
    assert!(!matches_path("/api/community-other"));
    assert!(!matches_path("/api/reviews-other"));

    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("127.0.0.1".parse().expect("ip"));

    for body in [
        json!({ "name": "공개 판타지", "slug": "pub-cafe", "description": "공개 모임입니다.", "genre": "판타지" }),
        json!({ "name": "비밀 작업실", "slug": "priv-cafe", "description": "비공개 모임입니다.", "visibility": "private", "joinPolicy": "invite" }),
    ] {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(HttpMethod::Post, "/api/community/cafes", &[], Some(body)),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .expect("create cafe")
        .expect("matched");
        assert_eq!(r.status, 201);
    }
    for (slug, label) in [("pub-cafe", "공개 판타지"), ("priv-cafe", "비밀 작업실")] {
        let p = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/posts",
                &[],
                Some(json!({ "scope": "cafe", "targetId": slug, "targetLabel": label, "title": "인사글", "text": "반가워요 모두들" })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .expect("post")
        .expect("matched");
        assert_eq!(p.status, 201);
    }

    let anon_req = req_json(HttpMethod::Get, "/api/community/boards", &[], None);
    assert!(!has_auth_headers(&anon_req));
    let pub_res = handle_public_boards_cacheable(&state, &ledger, &anon_req)
        .expect("public boards")
        .expect("cacheable");
    assert_eq!(pub_res.status, 200);
    assert_eq!(
        resp_header(&pub_res, "Cache-Control"),
        Some("public, max-age=120, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400")
    );
    assert_eq!(
        resp_header(&pub_res, "Vary"),
        Some("Authorization, Cookie, X-User-Id")
    );
    let pub_items = resp_json(&pub_res)["items"].as_array().cloned().unwrap_or_default();
    assert_eq!(pub_items.len(), 1);
    assert_eq!(pub_items[0]["targetId"], "pub-cafe");

    for (hdr_k, hdr_v) in [
        ("cookie", "sid=abc"),
        ("authorization", "Bearer tok"),
        ("proxy-authorization", "Basic xyz"),
        ("proxy-cookie", "p=1"),
        ("x-user-id", "u-owner"),
        ("x-user-tier", "pro"),
        ("x-api-key", "api-secret"),
        ("x-id-token", "id-tok"),
        ("cf-access-jwt-assertion", "jwt.val"),
        ("x-admin-role", "admin"),
        ("x-csrf-token", "1"),
        ("x-session-id", "sess"),
        ("x-auth-user", "u-1"),
    ] {
        let req = req_json(HttpMethod::Get, "/api/community/boards", &[(hdr_k, hdr_v)], None);
        assert!(has_auth_headers(&req), "must treat {hdr_k} as auth header");
        assert!(
            handle_public_boards_cacheable(&state, &ledger, &req)
                .expect("skip public")
                .is_none(),
            "must bypass public cache for {hdr_k}"
        );
    }

    let auth_req = req_json(
        HttpMethod::Get,
        "/api/community/boards",
        &[("cookie", "sid=abc")],
        None,
    );
    let member_res = handle(
        &state,
        &ledger,
        &runtime,
        &auth_req,
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("member boards")
    .expect("matched");
    assert_eq!(
        resp_header(&member_res, "Cache-Control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(resp_header(&member_res, "Vary"), Some("Cookie, X-User-Id"));
    assert_eq!(
        resp_json(&member_res)["items"].as_array().map(Vec::len),
        Some(2)
    );
}

#[test]
fn posts_reactions_reports_reply_tree_and_bidirectional_block() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("127.0.0.1".parse().expect("ip"));

    let p_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/posts",
            &[],
            Some(json!({
                "scope": "title",
                "targetId": "t-1",
                "targetLabel": "첫 번째 작품",
                "kind": "theory",
                "title": "엔딩 해석 정리",
                "text": "복선 회수 포인트가 아주 좋습니다.",
                "tags": ["해석", "결말"]
            })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create post")
    .expect("matched");
    assert_eq!(p_res.status, 201);
    let post_id = resp_json(&p_res)["id"].as_str().expect("post id").to_string();

    // 좋아요 토글
    let like1 = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            &format!("/api/community/posts/{post_id}/like"),
            &[],
            None,
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("like")
    .expect("matched");
    assert_eq!(like1.status, 201);
    assert_eq!(resp_json(&like1), json!({ "liked": true, "likeCount": 1 }));

    // 신고 길이 검증 + 멱등 신고
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                &format!("/api/community/posts/{post_id}/reports"),
                &[],
                Some(json!({ "reason": "짧음" })),
            ),
            &ctx_for(Some("u-member")),
            peer,
        )
        .map(|_| ())
        .expect_err("short report 400")
        .status,
        400
    );
    let rep = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            &format!("/api/community/posts/{post_id}/reports"),
            &[],
            Some(json!({ "reason": "스팸성 도배 게시물이라 확인을 요청합니다." })),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("report")
    .expect("matched");
    assert_eq!(rep.status, 201);
    assert_eq!(resp_json(&rep), json!({ "reported": true }));

    // 답글 트리 깊이 4 제한(루트 0 + 답글 1..4 허용, 5단계 400) + 소프트 삭제 마스킹 + 차단 부모 고아 승격
    let mut parent: Option<String> = None;
    let mut reply_ids = Vec::new();
    for (idx, uid) in ["u-blocked", "u-member", "u-owner", "u-outsider", "u-member"]
        .into_iter()
        .enumerate()
    {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                &format!("/api/community/posts/{post_id}/replies"),
                &[],
                Some(json!({ "text": format!("댓글 {idx}"), "parentId": parent })),
            ),
            &ctx_for(Some(uid)),
            peer,
        )
        .expect("create reply")
        .expect("matched");
        assert_eq!(r.status, 201);
        let rid = resp_json(&r)["id"].as_str().expect("rid").to_string();
        parent = Some(rid.clone());
        reply_ids.push(rid);
    }
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                &format!("/api/community/posts/{post_id}/replies"),
                &[],
                Some(json!({ "text": "깊이 초과", "parentId": parent })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("depth exceed 400")
        .status,
        400
    );

    // 자식 있는 댓글 삭제 -> 소프트 삭제 마스킹
    let del_soft = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/posts/{post_id}/replies/{}", reply_ids[1]),
            &[],
            None,
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("soft delete")
    .expect("matched");
    assert_eq!(resp_json(&del_soft), json!({ "deleted": true, "soft": true }));

    // 양방향 차단: u-owner가 u-blocked를 차단 -> reply_ids[0] 제외, reply_ids[1] 루트 승격 + 마스킹
    {
        let mut msg = state.messaging.lock().expect("messaging lock");
        msg.blocks.push(MessageBlockRecord {
            blocker_id: "u-owner".into(),
            blocked_user_id: "u-blocked".into(),
            created_at_ms: unix_timestamp_ms(),
        });
    }
    let tree_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Get,
            &format!("/api/community/posts/{post_id}/replies"),
            &[],
            None,
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("list replies")
    .expect("matched");
    let roots = resp_json(&tree_res).as_array().cloned().unwrap_or_default();
    assert_eq!(roots.len(), 1);
    assert_eq!(roots[0]["id"], reply_ids[1]);
    assert_eq!(roots[0]["deleted"], true);
    assert_eq!(roots[0]["text"], "");
    assert_eq!(roots[0]["author"]["name"], "삭제됨");
    assert_eq!(roots[0]["author"]["avatar"], "#5b5751");
    assert!(roots[0]["author"].get("id").is_none());

    // 반대 방향 차단: u-blocked는 u-owner의 글을 404로 봐야 함
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Get,
                &format!("/api/community/posts/{post_id}"),
                &[],
                None
            ),
            &ctx_for(Some("u-blocked")),
            peer,
        )
        .map(|_| ())
        .expect_err("blocked viewer 404")
        .status,
        404
    );

    // Admin 브리지 검증 (목록·신고 해결·중복 해결 409·첨부 정리·숨김·삭제)
    let admin_posts = admin_list_posts(&state, &ledger, None, None, None, Some(10)).expect("list");
    assert_eq!(admin_posts["items"].as_array().map(Vec::len), Some(1));
    let reports = admin_list_reports(&state, &ledger, Some("pending"), Some(10)).expect("reports");
    let report_id = reports["items"][0]["id"].as_str().expect("rid").to_string();
    let resolved =
        admin_resolve_report(&state, &ledger, "u-admin", &report_id, "resolve", Some("확인"))
            .expect("resolve");
    assert_eq!(resolved["status"], "resolved");
    assert_eq!(
        admin_resolve_report(&state, &ledger, "u-admin", &report_id, "dismiss", None)
            .expect_err("already resolved 409")
            .status,
        409
    );
    let _ = admin_list_moderation_comments(&state, &ledger, None, Some(10)).expect("comments");
    let _ = admin_clear_post_attachments(&state, &ledger, &runtime, &post_id).expect("clear");
    let _ =
        admin_set_content_visibility(&state, &ledger, "fan_post", &post_id, true).expect("hide");
    let _ = admin_delete_post(&state, &ledger, &runtime, &post_id).expect("admin delete");
}

#[test]
fn reviews_feed_normalization_filters_and_review_replies() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("127.0.0.1".parse().expect("ip"));
    let now = unix_timestamp_ms();
    {
        let mut data = ledger.lock().expect("lock");
        data.reviews.push(CommunityReviewRecord {
            id: "rev-1".into(),
            user_id: "u-owner".into(),
            title_id: "t-1".into(),
            rating_x10: 45,
            text: "정말 명작입니다".into(),
            tags: vec!["명작".into()],
            spoiler: false,
            hidden: false,
            created_at_ms: now - 2_000,
        });
        data.reviews.push(CommunityReviewRecord {
            id: "rev-2".into(),
            user_id: "u-member".into(),
            title_id: "t-2".into(),
            rating_x10: 25,
            text: "스포일러 포함 결말".into(),
            tags: vec![],
            spoiler: true,
            hidden: false,
            created_at_ms: now - 1_000,
        });
        data.reviews.push(CommunityReviewRecord {
            id: "rev-market".into(),
            user_id: "u-owner".into(),
            title_id: "toonspectrum:market-package:pkg-1".into(),
            rating_x10: 50,
            text: "마켓 리뷰".into(),
            tags: vec![],
            spoiler: false,
            hidden: false,
            created_at_ms: now,
        });
        data.reviews.push(CommunityReviewRecord {
            id: "rev-hidden".into(),
            user_id: "u-owner".into(),
            title_id: "t-1".into(),
            rating_x10: 50,
            text: "숨김 리뷰".into(),
            tags: vec![],
            spoiler: false,
            hidden: true,
            created_at_ms: now,
        });
        data.review_likes.push(CommunityReviewLikeRecord {
            review_id: "rev-1".into(),
            user_id: "u-member".into(),
            created_at_ms: now,
        });
    }

    let feed = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Get,
            "/api/reviews?limit=abc&sort=likes",
            &[],
            None,
        ),
        &ctx_for(None),
        peer,
    )
    .expect("reviews")
    .expect("matched");
    assert_eq!(feed.status, 200);
    let fj = resp_json(&feed);
    assert_eq!(fj["stats"]["total"], 2);
    assert_eq!(fj["feed"][0]["id"], "rev-1");
    assert_eq!(fj["feed"][0]["title"]["title"], "첫 번째 작품");

    // L-6: 마켓 예약 titleId를 가진 리뷰(rev-market)의 답글 조회·작성은 404 차단.
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(HttpMethod::Get, "/api/reviews/rev-market/replies", &[], None),
            &ctx_for(Some("u-member")),
            peer,
        )
        .map(|_| ())
        .expect_err("reserved market review replies GET 404")
        .status,
        404
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/reviews/rev-market/replies",
                &[],
                Some(json!({ "text": "우회 답글" })),
            ),
            &ctx_for(Some("u-member")),
            peer,
        )
        .map(|_| ())
        .expect_err("reserved market review replies POST 404")
        .status,
        404
    );

    let filtered = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Get,
            "/api/reviews?spoiler=hide&rating=high&limit=1.9&offset=0",
            &[],
            None,
        ),
        &ctx_for(None),
        peer,
    )
    .expect("filtered reviews")
    .expect("matched");
    assert_eq!(
        resp_json(&filtered)["feed"].as_array().map(Vec::len),
        Some(1)
    );

    let r1 = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/reviews/rev-1/replies",
            &[],
            Some(json!({ "text": "공감합니다", "spoiler": false })),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("review reply 1")
    .expect("matched");
    assert_eq!(r1.status, 201);
    let r1_id = resp_json(&r1)["id"].as_str().expect("r1").to_string();

    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/reviews/rev-1/replies",
            &[],
            Some(json!({ "text": "저도요", "parentId": r1_id })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("review reply 2");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Delete,
                &format!("/api/reviews/rev-1/replies/{r1_id}"),
                &[],
                None,
            ),
            &ctx_for(Some("u-outsider")),
            peer,
        )
        .map(|_| ())
        .expect_err("wrong author 403")
        .status,
        403
    );

    let soft = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/reviews/rev-1/replies/{r1_id}"),
            &[],
            None,
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("soft delete review reply")
    .expect("matched");
    assert_eq!(resp_json(&soft), json!({ "deleted": true, "soft": true }));

    let mod_reviews = admin_list_moderation_reviews(&state, &ledger, Some("명작"), Some(10))
        .expect("admin reviews");
    assert_eq!(mod_reviews["items"].as_array().map(Vec::len), Some(1));

    let snap = {
        let guard = ledger.lock().expect("lock");
        assert!(guard.valid());
        serde_json::to_value(&*guard).expect("serialize ledger")
    };
    let restored: CommunityLedger = serde_json::from_value(snap).expect("deserialize ledger");
    assert!(restored.valid());

    // limit 정규화 경계(0, -5, 0.5, 1000, NaN) 검증
    for q in [
        "/api/reviews?limit=0",
        "/api/reviews?limit=-5",
        "/api/reviews?limit=0.5",
        "/api/reviews?limit=1000&offset=-3",
        "/api/reviews?limit=NaN",
    ] {
        let req = req_json(HttpMethod::Get, q, &[], None);
        let r = handle(&state, &ledger, &runtime, &req, &ctx_for(None), peer)
            .expect("edge review query")
            .expect("matched");
        assert_eq!(r.status, 200);
        assert_eq!(resp_json(&r)["stats"]["total"], 2);
    }
}

#[test]
fn cursor_pagination_and_cafe_rate_limit_spoof_resistance() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("198.51.100.44".parse().expect("ip"));
    let owner = ctx_for(Some("u-owner"));
    let anon = ctx_for(None);

    for i in 0..3 {
        let body = json!({
            "scope": "title", "targetId": "t-1", "targetLabel": "첫 번째 작품",
            "title": format!("커서 글 {i}"), "text": "커서 페이지네이션 검증용 본문입니다.",
        });
        let req = req_json(HttpMethod::Post, "/api/community/posts", &[], Some(body));
        assert_eq!(handle(&state, &ledger, &runtime, &req, &owner, peer).expect("post").expect("m").status, 201);
    }
    let req1 = req_json(HttpMethod::Get, "/api/community/posts?scope=title&targetId=t-1&sort=recent&limit=2", &[], None);
    let p1 = resp_json(&handle(&state, &ledger, &runtime, &req1, &anon, peer).expect("p1").expect("m"));
    assert_eq!(p1["items"].as_array().map(Vec::len), Some(2));
    assert_eq!(p1["hasMore"], true);
    let cursor = p1["nextCursor"].as_str().expect("next cursor");
    let q2 = format!("/api/community/posts?scope=title&targetId=t-1&sort=recent&limit=2&cursor={cursor}");
    let req2 = req_json(HttpMethod::Get, &q2, &[], None);
    let p2 = resp_json(&handle(&state, &ledger, &runtime, &req2, &anon, peer).expect("p2").expect("m"));
    assert_eq!(p2["items"].as_array().map(Vec::len), Some(1));
    assert_eq!(p2["hasMore"], false);

    // 카페 생성 RL 4/60m: X-Forwarded-For 스푸핑해도 동일 peer + userId면 5번째에서 429 차단
    for i in 0..4 {
        let xff = format!("203.0.113.{}", 10 + i);
        let body = json!({ "name": format!("RL 테스트 {i}"), "description": "설명입니다." });
        let req = req_json(HttpMethod::Post, "/api/community/cafes", &[("X-Forwarded-For", &xff)], Some(body));
        assert_eq!(handle(&state, &ledger, &runtime, &req, &owner, peer).expect("rl").expect("m").status, 201);
    }
    let body5 = json!({ "name": "RL 초과 카페", "description": "설명입니다." });
    let req5 = req_json(HttpMethod::Post, "/api/community/cafes", &[("X-Forwarded-For", "203.0.113.99")], Some(body5));
    let blocked_rl = handle(&state, &ledger, &runtime, &req5, &owner, peer)
        .map(|_| ())
        .expect_err("cafe create rl 429");
    assert_eq!(blocked_rl.status, 429);
}
