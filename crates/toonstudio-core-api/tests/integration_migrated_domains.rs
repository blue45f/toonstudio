//! 신규 이관 7개 도메인(`legal`, `me`, `feedback`, `community-participation`, `creator-analytics`, `operation-policy`, `business-inquiry`)
//! HTTP/1.1 계약 · RBAC/CSRF/CAS 보안 · `toonstudio-rust-db` WAL 복구 및 장애 격리 통합 테스트.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, signup_and_login, spawn_server, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::sync::{Arc, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_core_api::catalog_store::CatalogTitle;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_domain_types::{
    BusinessInquiryRecord, FeedbackPostRecord, ParticipationRecord,
};
use toonstudio_core_api::storage_types::UserRecord;
use toonstudio_core_api::CoreApiApp;
use toonstudio_rust_db::DbValue;

fn test_user_password() -> &'static str {
    static PASSWORD: OnceLock<String> = OnceLock::new();
    PASSWORD.get_or_init(|| {
        let bytes =
            toonstudio_core_api::crypto::random_bytes(16).expect("test password random bytes");
        toonstudio_core_api::crypto::hex_encode(&bytes)
    })
}

fn seed_role_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    let created = storage
        .create_user(UserRecord {
            id: id.into(),
            email: email.into(),
            name: Some(format!("{role}유저")),
            image: None,
            avatar: "#1f4435".into(),
            role: role.into(),
            password_hash: Some(
                toonstudio_core_api::crypto::hash_password(test_user_password()).unwrap(),
            ),
            email_verified_at: Some("2026-12-01T00:00:00Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2026-12-01T00:00:00Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
    assert!(created);
}

fn login_cookie(client: &mut KeepAliveClient, email: &str) -> String {
    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let body = json!({ "email": email, "password": test_user_password() }).to_string();
    let res = client.send("POST", "/api/auth/login", &hdrs, body.as_bytes());
    assert_eq!(res.status, 200, "login failed: {}", res.text());
    res.session_cookie_pair().expect("cookie")
}

#[test]
fn legal_policy_endpoints_and_caching() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    let tos = client.send("GET", "/api/legal/policies/terms-of-service", &[], &[]);
    assert_eq!(tos.status, 200);
    assert_eq!(
        tos.header("cache-control"),
        Some("public, max-age=300, s-maxage=86400")
    );
    let tj = tos.json();
    assert_eq!(tj["policySlug"], json!("terms-of-service"));
    assert_eq!(tj["source"], json!("static"));
    assert!(tj["body"]
        .as_str()
        .unwrap_or("")
        .contains("AI 기본법 제31조"));

    let priv_res = client.send("GET", "/api/legal/policies/privacy-policy", &[], &[]);
    assert_eq!(priv_res.status, 200);
    assert_eq!(priv_res.json()["name"], json!("개인정보처리방침"));

    let missing = client.send("GET", "/api/legal/policies/unknown-slug", &[], &[]);
    assert_eq!(missing.status, 404);
    assert_eq!(missing.json()["error"], json!("policy_not_found"));
    handle.shutdown();
}
#[test]
fn me_profile_collections_canon_world_and_account_delete() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    assert_eq!(client.send("GET", "/api/me", &[], &[]).status, 401);

    let (cookie, uid) = signup_and_login(&mut client, "me1@toonstudio.test");
    let (other_cookie, _other_uid) = signup_and_login(&mut client, "me2@toonstudio.test");
    let csrf = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let other_csrf = [
        ("Cookie", other_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    assert_eq!(
        client
            .send("PATCH", "/api/me/profile", &csrf, br#"{}"#)
            .status,
        400
    );
    assert_eq!(
        client
            .send(
                "PATCH",
                "/api/me/profile",
                &csrf,
                br#"{"creatorRoleProfile":{"secondaryRoles":["color"]}}"#
            )
            .status,
        400
    );
    let prof_body = json!({
        "name": "필명수정",
        "bio": "웹툰 작가 소개",
        "creatorRoleProfile": { "version": 1, "primaryRole": "story", "secondaryRoles": ["line-art"] },
        "regionSettings": { "version": 1, "country": "KR", "language": "ko", "currency": "KRW", "timezone": "Asia/Seoul", "updatedAt": "2026-12-01T00:00:00Z" }
    })
    .to_string();
    let prof_res = client.send("PATCH", "/api/me/profile", &csrf, prof_body.as_bytes());
    assert_eq!(prof_res.status, 200);
    assert_eq!(prof_res.json()["profile"]["name"], json!("필명수정"));
    assert_eq!(
        prof_res.json()["profile"]["creatorRoleProfile"]["primaryRole"],
        json!("story")
    );

    // Strict collection schema rejects unknown field
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/collection",
                &csrf,
                r#"{"action":"create","name":"찜","userId":"evil"}"#.as_bytes()
            )
            .status,
        400
    );
    let col_uuid = "11111111-2222-4333-8444-555555555555";
    let create_col =
        json!({ "action": "create", "id": col_uuid, "name": "인생작", "emoji": "⭐" }).to_string();
    let c1 = client.send("POST", "/api/me/collection", &csrf, create_col.as_bytes());
    assert_eq!(c1.status, 201);
    assert_eq!(c1.json()["created"], json!(true));
    let c2 = client.send("POST", "/api/me/collection", &csrf, create_col.as_bytes());
    assert_eq!(c2.json()["created"], json!(false));
    assert_eq!(
        client.send("POST", "/api/me/collection", &csrf, r#"{"action":"create","id":"11111111-2222-4333-8444-555555555555","name":"다른이름"}"#.as_bytes()).status,
        409
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/collection",
                &other_csrf,
                create_col.as_bytes()
            )
            .status,
        409
    );
    assert_eq!(
        client.send("POST", "/api/me/collection", &csrf, br#"{"action":"set-item","id":"11111111-2222-4333-8444-555555555555","titleId":"t1","included":true}"#).status,
        201
    );

    // Review, like visibility check, rating, read, subscription, merge
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/review",
                &csrf,
                r#"{"titleId":"t1","rating":4.5,"text":"좋아요","tags":["감성"],"spoiler":false}"#
                    .as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/read",
                &csrf,
                br#"{"titleId":"t1","state":"reading"}"#
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/read",
                &csrf,
                br#"{"titleId":"t1","state":"bogus"}"#
            )
            .status,
        400
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/subscription",
                &csrf,
                br#"{"titleId":"t1"}"#
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/review-like",
                &csrf,
                br#"{"reviewId":"missing-rev"}"#
            )
            .status,
        404
    );
    let merge_res = client.send("POST", "/api/me/merge", &csrf, r#"{"ratings":{"t2":5},"reads":{"t2":"done"},"collections":[{"id":"99999999-aaaa-4bbb-8ccc-dddddddddddd","name":"병합목록","titleIds":["t2"]}]}"#.as_bytes());
    assert_eq!(merge_res.status, 201);
    assert_eq!(
        merge_res.json()["collectionIdMap"]["99999999-aaaa-4bbb-8ccc-dddddddddddd"],
        json!("99999999-aaaa-4bbb-8ccc-dddddddddddd")
    );

    let me_state = client
        .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
        .json();
    assert_eq!(me_state["ratings"]["t1"], json!(4.5));
    assert_eq!(me_state["reads"]["t1"], json!("reading"));
    assert_eq!(me_state["subscriptions"]["t1"], json!(true));
    assert_eq!(me_state["collections"][0]["titleIds"], json!(["t1"]));

    // Canon & Comic World CAS + blob rejection + rights constraint
    assert_eq!(
        client.send("PUT", "/api/me/canon-characters", &csrf, json!({
            "expectedOwnerId": uid,
            "baseRevision": 0,
            "document": {
                "version": 1,
                "sheets": [{
                    "id": "ch1", "name": "주인공", "appearance": "검은 단발", "outfit": "교복",
                    "tags": [], "referenceImage": "blob:https://example.com/123",
                    "referenceSource": "upload", "referenceLabel": null,
                    "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z"
                }],
                "usage": []
            }
        }).to_string().as_bytes()).status,
        400
    );
    let valid_canon = json!({
        "expectedOwnerId": uid,
        "baseRevision": 0,
        "document": {
            "version": 1,
            "sheets": [{
                "id": "ch1", "name": "주인공", "appearance": "검은 단발", "outfit": "교복",
                "tags": ["여주"], "referenceImage": "/assets/ch1.png",
                "referenceSource": "upload", "referenceLabel": "정면",
                "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z"
            }],
            "usage": []
        }
    })
    .to_string();
    let canon_ok = client.send(
        "PUT",
        "/api/me/canon-characters",
        &csrf,
        valid_canon.as_bytes(),
    );
    assert_eq!(canon_ok.status, 200);
    assert_eq!(canon_ok.json()["revision"], json!(1));
    let canon_cas = client.send(
        "PUT",
        "/api/me/canon-characters",
        &csrf,
        valid_canon.as_bytes(),
    );
    assert_eq!(canon_cas.status, 409);
    assert_eq!(canon_cas.json()["code"], json!("canon_revision_conflict"));
    assert_eq!(canon_cas.json()["latest"]["revision"], json!(1));

    let bad_world = json!({
        "expectedOwnerId": uid,
        "baseRevision": 0,
        "document": {
            "version": 1,
            "places": [{
                "id": "pl1", "instanceId": "i1", "name": "옥상", "aliases": [], "description": "",
                "visualAnchors": [], "referenceImage": null,
                "rightsStatus": "review_required", "canSendToExternalProvider": true,
                "active": true, "locked": false, "revision": 1,
                "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z"
            }],
            "rules": []
        }
    })
    .to_string();
    assert_eq!(
        client
            .send("PUT", "/api/me/comic-world", &csrf, bad_world.as_bytes())
            .status,
        400
    );
    let good_world = json!({
        "expectedOwnerId": uid,
        "baseRevision": 0,
        "document": {
            "version": 1,
            "places": [{
                "id": "pl1", "instanceId": "client-ignored", "name": "옥상", "aliases": ["학교 옥상"], "description": "해질녘 배경",
                "visualAnchors": ["철망"], "referenceImage": null,
                "rightsStatus": "allowed", "canSendToExternalProvider": true,
                "active": true, "locked": false, "revision": 1,
                "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z"
            }],
            "rules": [{ "id": "r1", "text": "항상 역광", "active": true }]
        }
    }).to_string();
    let w_ok = client.send("PUT", "/api/me/comic-world", &csrf, good_world.as_bytes());
    assert_eq!(w_ok.status, 200);
    assert_eq!(w_ok.json()["revision"], json!(1));
    assert_ne!(
        w_ok.json()["document"]["places"][0]["instanceId"],
        json!("client-ignored")
    );
    assert_eq!(
        client
            .send("PUT", "/api/me/comic-world", &csrf, good_world.as_bytes())
            .status,
        409
    );

    assert_eq!(
        client
            .send(
                "POST",
                "/api/me/collection",
                &csrf,
                r#"{"action":"rename","id":"11111111-2222-4333-8444-555555555555","name":"개명"}"#
                    .as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send("DELETE", "/api/me/review", &csrf, br#"{"titleId":"t1"}"#)
            .status,
        200
    );

    // Self-service account delete revokes session immediately
    let del = client.send("DELETE", "/api/me/account", &csrf, &[]);
    assert_eq!(del.status, 200);
    assert_eq!(del.json()["ok"], json!(true));
    assert_eq!(
        client
            .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
            .status,
        401
    );
    handle.shutdown();
}

#[test]
fn feedback_posts_replies_vote_progress_and_rbac() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_op_1",
        "op@toonstudio.test",
        "operator",
    );
    let mut client = KeepAliveClient::connect(handle.addr());

    assert_eq!(
        client
            .send("GET", "/api/feedback/posts?mine=true", &[], &[])
            .status,
        401
    );
    let (user_cookie, _) = signup_and_login(&mut client, "fbuser@toonstudio.test");
    let op_cookie = login_cookie(&mut client, "op@toonstudio.test");
    let user_csrf = [
        ("Cookie", user_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let op_csrf = [
        ("Cookie", op_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    let created = client.send(
        "POST",
        "/api/feedback/posts",
        &user_csrf,
        r##"{"category":"bug","title":"브러시 필압 끊김","text":"iPad 펜슬 입력 시 선이 끊깁니다.","tags":["#brush","Pencil"],"metadata":{"area":"drawing","path":"/studio"}}"##.as_bytes(),
    );
    assert_eq!(created.status, 201);
    let post = created.json();
    let post_id = post["id"].as_str().expect("post id").to_string();
    assert_eq!(post["status"], json!("open"));
    assert_eq!(post["progress"], json!("received"));

    // Regular user cannot update progress
    let forbid = client.send(
        "POST",
        &format!("/api/feedback/posts/{post_id}/progress"),
        &user_csrf,
        r#"{"progress":"in_progress","expectedProgress":"received","note":"무단 변경 시도"}"#
            .as_bytes(),
    );
    assert_eq!(forbid.status, 403);

    // Vote toggle
    let v1 = client.send(
        "POST",
        &format!("/api/feedback/posts/{post_id}/vote"),
        &user_csrf,
        br#"{"voted":true}"#,
    );
    assert_eq!(v1.status, 201);
    assert_eq!(v1.json(), json!({ "voted": true, "voteCount": 1 }));

    // Operator updates progress with CAS
    let stale = client.send(
        "POST",
        &format!("/api/feedback/posts/{post_id}/progress"),
        &op_csrf,
        r#"{"progress":"in_progress","expectedProgress":"completed","note":"잘못된 이전 상태"}"#
            .as_bytes(),
    );
    assert_eq!(stale.status, 409);

    let prog_ok = client.send(
        "POST",
        &format!("/api/feedback/posts/{post_id}/progress"),
        &op_csrf,
        r#"{"progress":"in_progress","expectedProgress":"received","note":"재현 확인 후 패치 중입니다."}"#.as_bytes(),
    );
    assert_eq!(prog_ok.status, 201);
    assert_eq!(prog_ok.json()["status"], json!("answered"));
    assert_eq!(prog_ok.json()["progress"], json!("in_progress"));

    let list_res = client.send(
        "GET",
        "/api/feedback/posts?status=answered",
        &[("Cookie", op_cookie.as_str())],
        &[],
    );
    assert_eq!(list_res.status, 200);
    assert_eq!(list_res.json()["contractVersion"], json!(2));
    assert_eq!(list_res.json()["canManage"], json!(true));

    let replies = client.send(
        "GET",
        &format!("/api/feedback/posts/{post_id}/replies"),
        &[],
        &[],
    );
    assert_eq!(replies.status, 200);
    assert_eq!(replies.json()[0]["isOfficial"], json!(true));

    // Nested reply depth limit (max 4 ancestors -> 6th nested reply rejected)
    let mut parent: Option<String> = None;
    for depth in 1..=6 {
        let payload = json!({ "text": format!("depth {depth}"), "parentId": parent }).to_string();
        let rep = client.send(
            "POST",
            &format!("/api/feedback/posts/{post_id}/replies"),
            &user_csrf,
            payload.as_bytes(),
        );
        if depth == 6 {
            assert_eq!(rep.status, 400);
        } else {
            assert_eq!(rep.status, 201);
            parent = Some(rep.json()["id"].as_str().unwrap().to_string());
        }
    }
    handle.shutdown();
}
#[test]
fn community_participation_csrf_idempotency_cohort_withdraw_and_admin() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_admin_p",
        "adm_p@toonstudio.test",
        "admin",
    );
    let mut client = KeepAliveClient::connect(handle.addr());
    let (user_cookie, _) = signup_and_login(&mut client, "part_user@toonstudio.test");
    let admin_cookie = login_cookie(&mut client, "adm_p@toonstudio.test");

    assert_eq!(
        client
            .send("GET", "/api/community/participation/status", &[], &[])
            .json()["privacyVersion"],
        json!("2026-12-09")
    );

    let csrf = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let tok = "a".repeat(64);
    let sub_uuid = "22222222-3333-4444-8555-666666666666";
    let payload_creator = |sid: &str, team: &str| {
        json!({
            "role": "creator",
            "ageGroup": "18-29",
            "consent": { "storage": true, "contact": false, "version": "2026-12-09" },
            "answers": {
                "teamSize": team,
                "collaborationTools": ["chat", "shared-drive"],
                "collaborationPain": "version-confusion",
                "handoffWait": "same-day",
                "collaborationIntent": "yes"
            },
            "submissionId": sid,
            "withdrawalToken": tok
        })
        .to_string()
    };

    // Missing CSRF rejected with 403
    assert_eq!(
        client
            .send(
                "POST",
                "/api/community/participation",
                &[],
                payload_creator(sub_uuid, "2-3").as_bytes()
            )
            .status,
        403
    );

    let first = client.send(
        "POST",
        "/api/community/participation",
        &csrf,
        payload_creator(sub_uuid, "2-3").as_bytes(),
    );
    assert_eq!(first.status, 200);
    assert_eq!(
        first.json(),
        json!({ "accepted": true, "receiptId": sub_uuid })
    );

    // Idempotent replay succeeds; conflicting payload returns 409
    let replay = client.send(
        "POST",
        "/api/community/participation",
        &csrf,
        payload_creator(sub_uuid, "2-3").as_bytes(),
    );
    assert_eq!(replay.status, 200);
    let conflict = client.send(
        "POST",
        "/api/community/participation",
        &csrf,
        payload_creator(sub_uuid, "4-6").as_bytes(),
    );
    assert_eq!(conflict.status, 409);

    // Cohort below 5 hides breakdown counts
    let sum_small = client
        .send("GET", "/api/community/participation/summary", &[], &[])
        .json();
    assert_eq!(sum_small["breakdownAvailable"], json!(false));
    assert_eq!(sum_small["teamSizeCounts"], Value::Null);

    // Reach cohort 5
    for idx in 2..=5 {
        let sid = format!("22222222-3333-4444-8555-66666666660{idx}");
        let res = client.send(
            "POST",
            "/api/community/participation",
            &csrf,
            payload_creator(&sid, "2-3").as_bytes(),
        );
        assert_eq!(res.status, 200);
    }
    let sum_full = client
        .send("GET", "/api/community/participation/summary", &[], &[])
        .json();
    assert_eq!(sum_full["breakdownAvailable"], json!(true));
    assert_eq!(sum_full["totalResponses"], json!(5));
    assert_eq!(sum_full["teamSizeCounts"]["2-3"], json!(5));

    // Admin list RBAC + withdraw
    assert_eq!(
        client
            .send(
                "GET",
                "/api/admin/community-participation",
                &[("Cookie", &user_cookie)],
                &[]
            )
            .status,
        403
    );
    let adm_list = client.send(
        "GET",
        "/api/admin/community-participation?limit=10",
        &[("Cookie", &admin_cookie)],
        &[],
    );
    assert_eq!(adm_list.status, 200);
    assert_eq!(adm_list.json()["items"].as_array().unwrap().len(), 5);

    let w_ok = client.send(
        "POST",
        "/api/community/participation/withdraw",
        &csrf,
        json!({ "submissionId": sub_uuid, "withdrawalToken": tok })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(w_ok.status, 200);
    assert_eq!(w_ok.json()["withdrawn"], json!(true));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/community/participation/withdraw",
                &csrf,
                json!({ "submissionId": sub_uuid, "withdrawalToken": tok })
                    .to_string()
                    .as_bytes(),
            )
            .status,
        404
    );
    handle.shutdown();
}

#[test]
fn creator_analytics_honest_404_sample_and_real_traffic() {
    let (app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    assert_eq!(
        client
            .send("GET", "/api/creator/analytics?period=30d", &[], &[])
            .status,
        401
    );

    let (cookie, _) = signup_and_login(&mut client, "creator_a@toonstudio.test");
    assert_eq!(
        client
            .send("GET", "/api/creator/analytics", &[("Cookie", &cookie)], &[])
            .status,
        400
    );

    // Before real traffic, normal request returns 404; sample=1 returns mock: true
    let pre = client.send(
        "GET",
        "/api/creator/analytics?period=30d&seriesId=series-starfall",
        &[("Cookie", &cookie)],
        &[],
    );
    assert_eq!(pre.status, 404);
    assert!(pre.json().get("kpis").is_none());

    let sample = client.send(
        "GET",
        "/api/creator/analytics?period=30d&seriesId=series-starfall&sample=1",
        &[("Cookie", &cookie)],
        &[],
    );
    assert_eq!(sample.status, 200);
    assert_eq!(sample.json()["mock"], json!(true));
    assert_eq!(sample.json()["seriesId"], json!("series-starfall"));

    // Seed catalog + record real traffic views -> returns 200 mock: false
    let title: CatalogTitle = serde_json::from_value(json!({
        "id": "w1", "slug": "ink-studio", "type": "webtoon", "title": "잉크 스튜디오",
        "author": "서연", "genres": ["드라마"], "tags": [], "releaseYear": 2026
    }))
    .expect("title");
    app.state().catalog.seed_for_test(vec![title]);

    let pv_hdr = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("User-Agent", "Mozilla/5.0 Chrome/130.0"),
    ];
    for p in [
        "/title/ink-studio",
        "/title/ink-studio/read/1",
        "/title/ink-studio/read/1",
        "/title/ink-studio/read/2",
    ] {
        let body = json!({ "path": p, "visitorId": "visitor_0123456789ab", "sessionId": "session_0123456789ab" }).to_string();
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/analytics/traffic/page-view",
                    &pv_hdr,
                    body.as_bytes()
                )
                .status,
            202
        );
    }
    let real = client.send(
        "GET",
        "/api/creator/analytics?period=30d&seriesId=ink-studio",
        &[("Cookie", &cookie)],
        &[],
    );
    assert_eq!(real.status, 200);
    let rj = real.json();
    assert_eq!(rj["mock"], json!(false));
    assert_eq!(rj["kpis"][0]["value"], json!(4));
    assert_eq!(rj["episodes"].as_array().unwrap().len(), 2);
    handle.shutdown();
}

#[test]
fn operation_policy_and_business_inquiry_workflows_and_rbac() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_admin_op",
        "adm_op@toonstudio.test",
        "admin",
    );
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_op_op",
        "op_op@toonstudio.test",
        "operator",
    );
    let mut client = KeepAliveClient::connect(handle.addr());
    let (user_cookie, _) = signup_and_login(&mut client, "user_op@toonstudio.test");
    let adm_cookie = login_cookie(&mut client, "adm_op@toonstudio.test");
    let op_cookie = login_cookie(&mut client, "op_op@toonstudio.test");
    let adm_csrf = [
        ("Cookie", adm_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let op_csrf = [
        ("Cookie", op_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    assert_eq!(
        client
            .send("GET", "/api/production/operation-policy", &[], &[])
            .status,
        403
    );
    let pub_pol = client.send(
        "GET",
        "/api/production/operation-policy",
        &[("Cookie", &user_cookie)],
        &[],
    );
    assert_eq!(pub_pol.status, 200);
    assert_eq!(pub_pol.json()["mode"], json!("free"));
    assert!(pub_pol.json().get("releaseReview").is_none());

    // Operator cannot manage operation policy (admin only)
    assert_eq!(
        client
            .send(
                "GET",
                "/api/admin/production/operation-policy",
                &[("Cookie", &op_cookie)],
                &[]
            )
            .status,
        403
    );
    let adm_view = client.send(
        "GET",
        "/api/admin/production/operation-policy",
        &[("Cookie", &adm_cookie)],
        &[],
    );
    assert_eq!(adm_view.status, 200);
    let mut draft = adm_view.json()["policy"]["draft"].clone();

    // Paid switch without fingerprint/evidence fails closed with 409
    let mut paid_draft = draft.clone();
    paid_draft["mode"] = json!("paid");
    let prev_paid = client.send(
        "POST",
        "/api/admin/production/operation-policy/preview",
        &adm_csrf,
        json!({ "expectedRevision": 0, "draft": paid_draft })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(prev_paid.status, 201);
    let paid_digest = prev_paid.json()["digest"].as_str().unwrap().to_string();
    assert!(!prev_paid.json()["blockedReasons"]
        .as_array()
        .unwrap()
        .is_empty());
    assert_eq!(
        client
            .send(
                "POST",
                "/api/admin/production/operation-policy/apply",
                &adm_csrf,
                json!({
                    "expectedRevision": 0, "draft": paid_draft,
                    "mutationId": "33333333-4444-4555-8666-777777777777",
                    "previewDigest": paid_digest, "reason": "유료 전환 시도"
                })
                .to_string()
                .as_bytes()
            )
            .status,
        409
    );

    // Valid free profile limit update + idempotent replay
    draft["profiles"]["free"]["limits"]["ownedWorkspaces"] = json!(5);
    let prev_ok = client.send(
        "POST",
        "/api/admin/production/operation-policy/preview",
        &adm_csrf,
        json!({ "expectedRevision": 0, "draft": draft })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(prev_ok.status, 201);
    let digest = prev_ok.json()["digest"].as_str().unwrap().to_string();
    let apply_body = json!({
        "expectedRevision": 0,
        "draft": draft,
        "mutationId": "33333333-4444-4555-8666-777777777788",
        "previewDigest": digest,
        "reason": "무료 한도 상향 조정"
    })
    .to_string();
    let app1 = client.send(
        "POST",
        "/api/admin/production/operation-policy/apply",
        &adm_csrf,
        apply_body.as_bytes(),
    );
    assert_eq!(app1.status, 201);
    assert_eq!(app1.json()["acceptedRevision"], json!(1));
    let app_replay = client.send(
        "POST",
        "/api/admin/production/operation-policy/apply",
        &adm_csrf,
        apply_body.as_bytes(),
    );
    assert_eq!(app_replay.status, 201);
    assert_eq!(app_replay.json()["acceptedRevision"], json!(1));

    // Business inquiry honeypot + deduplication + admin operator status transition
    let spam = json!({
        "type": "partnership", "organization": "스팸", "contactName": "봇봇",
        "email": "bot@example.com", "website": "", "message": "자동 스팸 테스트 문구입니다.",
        "sourcePath": "/business", "consentAccepted": true, "faxNumber": "123-456"
    })
    .to_string();
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], spam.as_bytes())
            .status,
        201
    );
    let real_inq = json!({
        "type": "investment", "organization": "벤처스", "contactName": "홍길동",
        "email": "ir@ventures.example", "website": "https://ventures.example",
        "message": "ToonStudio 시리즈 A 투자 미팅을 요청합니다.",
        "sourcePath": "/business", "consentAccepted": true
    })
    .to_string();
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], real_inq.as_bytes())
            .status,
        201
    );
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], real_inq.as_bytes())
            .status,
        201
    );

    assert_eq!(
        client
            .send(
                "GET",
                "/api/admin/business-inquiries",
                &[("Cookie", &user_cookie)],
                &[]
            )
            .status,
        403
    );
    let inq_list = client
        .send(
            "GET",
            "/api/admin/business-inquiries",
            &[("Cookie", &op_cookie)],
            &[],
        )
        .json();
    assert_eq!(inq_list["total"], json!(1));
    let inq_id = inq_list["items"][0]["id"].as_str().unwrap();
    let updated = client.send(
        "POST",
        &format!("/api/admin/business-inquiries/{inq_id}/status"),
        &op_csrf,
        br#"{"status":"reviewing"}"#,
    );
    assert_eq!(updated.status, 201);
    assert_eq!(updated.json()["status"], json!("reviewing"));
    handle.shutdown();
}

#[test]
fn rust_db_wal_recovery_and_failure_isolation_for_expanded_domains() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_domains_wal_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("domains.db");
    let cookie_saved: String;
    let feedback_id: String;

    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn server");
        let mut client = KeepAliveClient::connect(handle.addr());
        let (cookie, _) = signup_and_login(&mut client, "wal@toonstudio.test");
        cookie_saved = cookie.clone();
        let csrf = [
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ];

        // Injected DB failure isolates cache on collection & feedback post
        db.set_fail_next_writes(1);
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/me/collection",
                    &csrf,
                    r#"{"action":"create","name":"실패롤백"}"#.as_bytes()
                )
                .status,
            503
        );
        assert_eq!(
            client
                .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
                .json()["collections"],
            json!([])
        );

        // Successful writes persisted to WAL + SQL tables
        assert_eq!(
            client.send("POST", "/api/me/collection", &csrf, r#"{"action":"create","id":"44444444-5555-4666-8777-888888888888","name":"영속컬렉션","emoji":"📌"}"#.as_bytes()).status,
            201
        );
        let fb = client.send(
            "POST",
            "/api/feedback/posts",
            &csrf,
            r#"{"category":"idea","title":"WAL 지속성 테스트","text":"서버 재시작 후에도 유지되어야 합니다."}"#.as_bytes(),
        );
        assert_eq!(fb.status, 201);
        feedback_id = fb.json()["id"].as_str().unwrap().to_string();
        assert_eq!(
            client.send(
                "POST",
                "/api/business/inquiries",
                &[],
                r#"{"type":"partnership","organization":"WAL랩","contactName":"김철수","email":"wal@corp.test","website":"https://wal.example","message":"WAL 복구 검증 문의입니다.","sourcePath":"/contact","consentAccepted":true}"#.as_bytes(),
            ).status,
            201
        );
        handle.shutdown();
    }

    // Reopen file-backed RustDB from disk -> verify WAL hydration + relational SQL tables
    let reopened = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen db"));
    let col_rows = reopened
        .execute_sql("SELECT name FROM me_collection", &[])
        .expect("sql me_collection");
    assert_eq!(col_rows.rows.len(), 1);
    let inq_rows = reopened
        .execute_sql("SELECT organization FROM business_inquiry", &[])
        .expect("sql business_inquiry");
    assert_eq!(inq_rows.rows.len(), 1);

    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&reopened) as _,
        reopened.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("respawn server");
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    assert_eq!(
        client2
            .send("GET", "/api/me", &[("Cookie", &cookie_saved)], &[])
            .json()["collections"][0]["name"],
        json!("영속컬렉션")
    );
    assert_eq!(
        client2
            .send(
                "GET",
                &format!("/api/feedback/posts/{feedback_id}"),
                &[],
                &[]
            )
            .json()["title"],
        json!("WAL 지속성 테스트")
    );
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn expired_participation_replacement_persists_across_wal_restart() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_part_exp_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("part_exp.db");
    let sub_id = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
    let tok = "b".repeat(64);
    let admin_cookie: String;
    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
        seed_role_user(
            db.as_ref(),
            "part_admin",
            "part_admin@toonstudio.test",
            "admin",
        );
        assert!(db.accept_participation(ParticipationRecord {
            receipt_id: sub_id.into(),
            role: "creator".into(),
            age_group: "18-29".into(),
            request_hash: "0".repeat(64),
            withdrawal_hash: "1".repeat(64),
            payload: json!({ "role": "creator", "ageGroup": "18-29", "answers": { "teamSize": "2-3" } }),
            created_at: "2020-01-01T00:00:00Z".into(),
            created_at_ms: 0,
            expires_at: "2020-01-01T00:00:01Z".into(),
            expires_at_ms: 1,
        }).expect("seed expired"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn");
        let mut client = KeepAliveClient::connect(handle.addr());
        admin_cookie = login_cookie(&mut client, "part_admin@toonstudio.test");
        let csrf = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ];
        let body = |team: &str| {
            json!({
            "role": "creator", "ageGroup": "18-29",
            "consent": { "storage": true, "contact": false, "version": "2026-12-09" },
            "answers": { "teamSize": team, "collaborationTools": ["chat"], "collaborationPain": "none", "handoffWait": "same-day", "collaborationIntent": "yes" },
            "submissionId": sub_id, "withdrawalToken": tok
        }).to_string()
        };
        let res = client.send(
            "POST",
            "/api/community/participation",
            &csrf,
            body("7-10").as_bytes(),
        );
        assert_eq!(res.status, 200);
        assert_eq!(res.json(), json!({ "accepted": true, "receiptId": sub_id }));
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/community/participation",
                    &csrf,
                    body("7-10").as_bytes()
                )
                .status,
            200
        );
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/community/participation",
                    &csrf,
                    body("4-6").as_bytes()
                )
                .status,
            409
        );
        handle.shutdown();
    }
    let reopened = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen"));
    let sql = reopened.execute_sql(
        "SELECT payloadJson, expiresAt FROM community_participation_receipt WHERE receiptId = $1",
        &[DbValue::Text(sub_id.into())],
    ).expect("sql part");
    assert_eq!(sql.rows.len(), 1);
    let stored: Value =
        serde_json::from_str(sql.rows[0].first().and_then(DbValue::as_str).unwrap()).unwrap();
    assert_eq!(stored["answers"]["teamSize"], json!("7-10"));
    assert_ne!(
        sql.rows[0].get(1).and_then(DbValue::as_str),
        Some("2020-01-01T00:00:01Z")
    );
    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&reopened) as _,
        reopened.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("respawn");
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    let list = client2.send(
        "GET",
        "/api/admin/community-participation?limit=10",
        &[("Cookie", &admin_cookie)],
        &[],
    );
    assert_eq!(list.status, 200);
    let found = list.json()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["receiptId"] == sub_id)
        .cloned()
        .expect("hydrated");
    assert_eq!(found["payload"]["answers"]["teamSize"], json!("7-10"));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn me_review_validation_enforces_types_and_lengths() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let (cookie, _) = signup_and_login(&mut client, "me_review_val@toonstudio.test");
    let csrf = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let bad_payloads = vec![
        json!({ "titleId": 123, "rating": 4.5, "text": "ok" }),
        json!({ "titleId": "t".repeat(161), "rating": 4.5, "text": "ok" }),
        json!({ "titleId": "t1", "rating": 4.5, "text": 999 }),
        json!({ "titleId": "t1", "rating": 4.5, "text": { "nested": true } }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "가".repeat(2001) }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": "tag" }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": ["1", "2", "3", "4", "5", "6"] }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": [42] }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": ["z".repeat(33)] }),
    ];
    for bad in bad_payloads {
        assert_eq!(
            client
                .send("POST", "/api/me/review", &csrf, bad.to_string().as_bytes())
                .status,
            400
        );
    }
    let max_title = "a".repeat(160);
    let max_text = "한".repeat(2000);
    let max_tag = "x".repeat(32);
    let ok = client.send(
        "POST",
        "/api/me/review",
        &csrf,
        json!({ "titleId": max_title, "rating": 5.0, "text": max_text, "tags": [max_tag, "2", "3", "4", "5"] }).to_string().as_bytes(),
    );
    assert_eq!(ok.status, 201);
    let me = client
        .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
        .json();
    assert_eq!(me["reviews"][&max_title]["text"], json!(max_text));
    assert_eq!(me["reviews"][&max_title]["tags"][0], json!(max_tag));
    handle.shutdown();
}

#[test]
fn business_inquiry_csrf_and_case_insensitive_routes() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_case_csrf_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("case_csrf.db");
    {
        let db0 = RustDbStorage::open_file(&db_path).expect("open db0");
        let post = FeedbackPostRecord {
            id: "CasePost_Mixed_1".into(),
            user_id: "fb_user".into(),
            category: "idea".into(),
            title: "MixedCase Post".into(),
            text: "Case preserved post body".into(),
            tags: vec![],
            hidden: false,
            progress: "received".into(),
            metadata: json!({}),
            status: "open".into(),
            answered_at: None,
            created_at: "2026-12-01T00:00:00Z".into(),
        };
        let inq = BusinessInquiryRecord {
            id: "CaseInq_Mixed_9".into(),
            inquiry_type: "partnership".into(),
            organization: "CaseOrg".into(),
            contact_name: "홍길동".into(),
            email: "case@corp.test".into(),
            website: "".into(),
            message: "Mixed case inquiry id check".into(),
            source_path: "/contact".into(),
            consent_version: "2026-12-09".into(),
            fingerprint: "f".repeat(64),
            status: "new".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            created_at_ms: 1_700_000_000_000,
            updated_at: "2026-12-01T00:00:00Z".into(),
        };
        db0.execute_sql(
            "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
            &[
                DbValue::Text("feedback_post".into()),
                DbValue::Text(post.id.clone()),
                DbValue::Text(serde_json::to_string(&post).unwrap()),
            ],
        )
        .unwrap();
        db0.execute_sql(
            "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
            &[
                DbValue::Text("business_inquiry".into()),
                DbValue::Text(inq.id.clone()),
                DbValue::Text(serde_json::to_string(&inq).unwrap()),
            ],
        )
        .unwrap();
    }
    let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
    seed_role_user(db.as_ref(), "fb_admin", "case_adm@toonstudio.test", "admin");
    seed_role_user(db.as_ref(), "fb_user", "case_usr@toonstudio.test", "user");
    let app = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&db) as _,
        db.backend_label(),
    ));
    let handle = app.spawn_ephemeral().expect("spawn");
    let mut client = KeepAliveClient::connect(handle.addr());
    let admin_cookie = login_cookie(&mut client, "case_adm@toonstudio.test");
    let user_cookie = login_cookie(&mut client, "case_usr@toonstudio.test");
    let user_csrf = [
        ("Cookie", user_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let admin_csrf = [
        ("Cookie", admin_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let mk_inq = |mail: &str| {
        json!({
            "type": "partnership", "organization": "Lab", "contactName": "홍길동",
            "email": mail, "message": "CSRF parity inquiry message body.", "consentAccepted": true
        })
        .to_string()
    };
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &[],
                mk_inq("anon@corp.test").as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &[("Cookie", &user_cookie)],
                mk_inq("no-csrf@corp.test").as_bytes()
            )
            .status,
        403
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &user_csrf,
                mk_inq("with-csrf@corp.test").as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send("GET", "/API/Legal/Policies/terms-of-service", &[], &[])
            .status,
        200
    );
    assert_eq!(
        client
            .send("GET", "/API/Legal/Policies/Terms-Of-Service", &[], &[])
            .status,
        404
    );
    assert_eq!(
        client
            .send("GET", "/API/Feedback/Posts/CasePost_Mixed_1", &[], &[])
            .status,
        200
    );
    assert_eq!(
        client
            .send("GET", "/API/Feedback/Posts/casepost_mixed_1", &[], &[])
            .status,
        404
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Feedback/Posts/CasePost_Mixed_1/VOTE",
                &user_csrf,
                br#"{"voted":true}"#
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Feedback/Posts/CasePost_Mixed_1/REPLIES",
                &user_csrf,
                r#"{"text":"대소문자 답변 테스트"}"#.as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "GET",
                "/API/Feedback/Posts/CasePost_Mixed_1/REPLIES",
                &[],
                &[]
            )
            .json()
            .as_array()
            .map(|a| a.len()),
        Some(1)
    );
    let upd = client.send(
        "POST",
        "/API/Admin/Business-Inquiries/CaseInq_Mixed_9/STATUS",
        &admin_csrf,
        br#"{"status":"reviewing"}"#,
    );
    assert_eq!(upd.status, 201);
    assert_eq!(upd.json()["status"], json!("reviewing"));
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Admin/Business-Inquiries/caseinq_mixed_9/STATUS",
                &admin_csrf,
                br#"{"status":"reviewing"}"#
            )
            .status,
        404
    );
    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}
