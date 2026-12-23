#![forbid(unsafe_code)]
//! CollaborationController 14개 엔드포인트(공고·지원·북마크·신고·모더레이션·쿼터·커서) 계약 테스트.

use serde_json::json;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;

use super::handle;
use super::tests::{body_json, build_state, header_val, mk_ctx, mk_req, sample_post_body};

#[test]
fn collaboration_board_full_lifecycle_and_moderation() {
    let (state, ledger) = build_state(&[
        ("owner", "user"),
        ("applicant", "user"),
        ("mod1", "operator"),
    ]);

    // 1) POST /posts + GET /posts + view auth gate
    let created = handle(
        &state, &ledger,
        &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&sample_post_body()).unwrap()),
        &mk_ctx(Some("owner")),
    ).unwrap().unwrap();
    assert_eq!(created.status, 201);
    assert_eq!(header_val(&created, "Cache-Control"), Some("private, no-store, max-age=0"));
    let post_id = body_json(&created)["id"].as_str().unwrap().to_string();

    let list_res = handle(
        &state, &ledger,
        &mk_req(HttpMethod::Get, "/api/collaborations/posts?q=%EC%84%A0%ED%99%94", vec![]),
        &mk_ctx(None),
    ).unwrap().unwrap();
    let list_json = body_json(&list_res);
    assert_eq!(list_json["items"].as_array().unwrap().len(), 1);
    assert_eq!(list_json["canModerate"], false);
    assert_eq!(list_json["hasMore"], false);

    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/posts?view=mine", vec![]), &mk_ctx(None))
            .err().unwrap().status,
        401
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/posts?cursor=bad", vec![]), &mk_ctx(None))
            .err().unwrap().status,
        400
    );

    // 2) PATCH /posts/:id optimistic lock + PATCH /posts/:id/status expired reopen 409
    let mut patch_body = sample_post_body();
    patch_body["version"] = json!(1);
    patch_body["title"] = json!("웹툰 선화 작업자(수정) 모집합니다");
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}"), serde_json::to_vec(&patch_body).unwrap()), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}"), serde_json::to_vec(&patch_body).unwrap()), &mk_ctx(Some("owner")))
            .err().unwrap().status,
        409
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/status"), serde_json::to_vec(&json!({ "status": "closed", "version": 2 })).unwrap()), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );
    // Simulate expired deadline -> reopening fails with 409
    ledger.lock().unwrap().collab_posts.get_mut(&post_id).unwrap().deadline_at_ms = Some(unix_timestamp_ms() - 10_000);
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/status"), serde_json::to_vec(&json!({ "status": "open", "version": 3 })).unwrap()), &mk_ctx(Some("owner")))
            .err().unwrap().status,
        409
    );
    ledger.lock().unwrap().collab_posts.get_mut(&post_id).unwrap().deadline_at_ms = None;
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/status"), serde_json::to_vec(&json!({ "status": "open", "version": 3 })).unwrap()), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );

    // 3) Bookmark, report upsert, moderator queue & visibility
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/bookmark"), serde_json::to_vec(&json!({ "saved": true })).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/reports"), serde_json::to_vec(&json!({ "reason": "보수 조건이 모호하여 확인이 필요합니다." })).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    // Upsert same (postId, userId) report keeps count at 1
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/reports"), serde_json::to_vec(&json!({ "reason": "보수 조건이 명확하지 않아 재신고합니다." })).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/reports", vec![]), &mk_ctx(Some("applicant")))
            .err().unwrap().status,
        403
    );
    let reps = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/reports", vec![]), &mk_ctx(Some("mod1"))).unwrap().unwrap());
    assert_eq!(reps.as_array().unwrap().len(), 1);

    // Moderator hides post -> non-author gets 404 on detail & bookmark(true), bookmark(false) still works
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/visibility"), serde_json::to_vec(&json!({ "hidden": true })).unwrap()), &mk_ctx(Some("mod1")))
            .unwrap().unwrap().status,
        200
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/posts/{post_id}"), vec![]), &mk_ctx(Some("applicant")))
            .err().unwrap().status,
        404
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/bookmark"), serde_json::to_vec(&json!({ "saved": true })).unwrap()), &mk_ctx(Some("applicant")))
            .err().unwrap().status,
        404
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/bookmark"), serde_json::to_vec(&json!({ "saved": false })).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/posts/{post_id}"), vec![]), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );

    // Unhide + apply -> withdraw on hidden post -> reapply -> review -> delete post
    handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/visibility"), serde_json::to_vec(&json!({ "hidden": false })).unwrap()), &mk_ctx(Some("mod1"))).unwrap().unwrap();
    let app_body = json!({
        "message": "주간 10컷 선화 작업이 가능하며 기존 연재 경험이 풍부합니다.",
        "contact": "artist@example.com",
        "portfolioUrl": "https://example.com/portfolio"
    });
    // Self-apply rejected 403
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/applications"), serde_json::to_vec(&app_body).unwrap()), &mk_ctx(Some("owner")))
            .err().unwrap().status,
        403
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/applications"), serde_json::to_vec(&app_body).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    // Non-author cannot list applications (403)
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/posts/{post_id}/applications"), vec![]), &mk_ctx(Some("applicant")))
            .err().unwrap().status,
        403
    );
    // Withdraw works even on hidden post
    handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/visibility"), serde_json::to_vec(&json!({ "hidden": true })).unwrap()), &mk_ctx(Some("mod1"))).unwrap().unwrap();
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/collaborations/posts/{post_id}/applications/me"), vec![]), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        200
    );
    handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/visibility"), serde_json::to_vec(&json!({ "hidden": false })).unwrap()), &mk_ctx(Some("mod1"))).unwrap().unwrap();
    let apps = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/posts/{post_id}/applications"), vec![]), &mk_ctx(Some("owner"))).unwrap().unwrap());
    let app_id = apps[0]["id"].as_str().unwrap().to_string();
    assert_eq!(apps[0]["status"], "withdrawn");
    assert_eq!(apps[0]["message"], "");
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/applications/{app_id}"), serde_json::to_vec(&json!({ "status": "shortlisted" })).unwrap()), &mk_ctx(Some("owner")))
            .err().unwrap().status,
        409
    );
    // Re-apply + shortlist + delete post
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/posts/{post_id}/applications"), serde_json::to_vec(&app_body).unwrap()), &mk_ctx(Some("applicant")))
            .unwrap().unwrap().status,
        201
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/posts/{post_id}/applications/{app_id}"), serde_json::to_vec(&json!({ "status": "shortlisted" })).unwrap()), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/collaborations/posts/{post_id}"), vec![]), &mk_ctx(Some("owner")))
            .unwrap().unwrap().status,
        200
    );
    assert!(ledger.lock().unwrap().collab_bookmarks.is_empty());
    assert_eq!(ledger.lock().unwrap().collab_applications[&app_id].status, "withdrawn");
    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn collaboration_post_daily_quota_and_pagination_cursor() {
    let (state, ledger) = build_state(&[("author", "user")]);
    // Create 5 posts -> 6th fails with 429 daily quota (even if one is deleted)
    let mut ids = Vec::new();
    for i in 0..5 {
        let mut body = sample_post_body();
        body["title"] = json!(format!("웹툰 선화 작업자 모집 공고 {i}"));
        let res = handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&body).unwrap()), &mk_ctx(Some("author"))).unwrap().unwrap();
        assert_eq!(res.status, 201);
        ids.push(body_json(&res)["id"].as_str().unwrap().to_string());
    }
    handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/collaborations/posts/{}", ids[0]), vec![]), &mk_ctx(Some("author"))).unwrap().unwrap();
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&sample_post_body()).unwrap()), &mk_ctx(Some("author")))
            .err().unwrap().status,
        429
    );

    // Seed 26 posts across users to verify limit=24, hasMore=true, and <ISO>|<uuid> cursor paging
    let (state2, ledger2) = build_state(&[("u1", "user"), ("u2", "user"), ("u3", "user"), ("u4", "user"), ("u5", "user"), ("u6", "user")]);
    let base_ms = unix_timestamp_ms() - 60_000;
    {
        let mut ws = ledger2.lock().unwrap();
        for i in 0..26u64 {
            let pid = crate::crypto::random_uuid_v4();
            let details = super::records::CollabPostDetails {
                description: "주간 연재 웹툰의 선화를 함께 완성할 작가님을 찾고 있습니다. 작업 일정과 분량을 협의합니다.".into(),
                deliverables: "주 10컷 PSD 납품".into(),
                terms: "저작권 협의".into(),
                compensation: "납품 후 7일 이내 지급".into(),
                budget_min: Some(100_000),
                budget_max: Some(200_000),
                budget_unit: "episode".into(),
                deadline: String::new(),
                location: String::new(),
                genre: "판타지".into(),
                tools: vec![],
                portfolio_url: String::new(),
            };
            ws.collab_posts.insert(pid.clone(), super::records::CollabPostRecord {
                id: pid, user_id: "u1".into(), post_type: "team".into(), role: "ink".into(),
                title: format!("선화 모집 공고 번호 {i:02}"), pay_type: "paid".into(), work_mode: "remote".into(),
                status: "open".into(), details, deadline_at_ms: None, version: 1, hidden: false,
                deleted_at_ms: None, created_at_ms: base_ms + i * 1000, updated_at_ms: base_ms + i * 1000,
            });
        }
    }
    let p1 = body_json(&handle(&state2, &ledger2, &mk_req(HttpMethod::Get, "/api/collaborations/posts", vec![]), &mk_ctx(None)).unwrap().unwrap());
    assert_eq!(p1["items"].as_array().unwrap().len(), 24);
    assert_eq!(p1["hasMore"], true);
    let cursor = p1["nextCursor"].as_str().unwrap();
    let encoded = cursor.replace('|', "%7C").replace(':', "%3A");
    let p2 = body_json(&handle(&state2, &ledger2, &mk_req(HttpMethod::Get, &format!("/api/collaborations/posts?cursor={encoded}"), vec![]), &mk_ctx(None)).unwrap().unwrap());
    assert_eq!(p2["items"].as_array().unwrap().len(), 2);
    assert_eq!(p2["hasMore"], false);
    assert!(p2["nextCursor"].is_null());
}
