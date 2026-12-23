#![forbid(unsafe_code)]

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::{
    build_direct_message_key, contains_external_url, handle, matches_path, normalize_text,
    MessagingLedger,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

fn seed_user(
    storage: &InMemoryStorage,
    id: &str,
    status: &str,
    verified: bool,
    created_at: &str,
) {
    storage
        .create_user(UserRecord {
            id: id.into(),
            email: format!("{id}@example.test"),
            name: Some(format!("회원 {id}")),
            image: None,
            avatar: String::new(),
            role: "user".into(),
            status: status.into(),
            password_hash: None,
            email_verified_at: verified.then(|| "2026-01-01T00:00:00.000Z".into()),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: created_at.into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
}

fn make_state() -> (CoreState, Mutex<MessagingLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "member-a", "active", true, "2025-01-01T00:00:00.000Z");
    seed_user(&storage, "member-b", "active", true, "2025-01-01T00:00:00.000Z");
    seed_user(&storage, "member-c", "active", true, "2025-01-01T00:00:00.000Z");
    seed_user(&storage, "unverified", "active", false, "2025-01-01T00:00:00.000Z");
    seed_user(&storage, "suspended", "suspended", true, "2025-01-01T00:00:00.000Z");
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let state = CoreState::with_storage(cfg, storage, "in-memory");
    (state, Mutex::new(MessagingLedger::default()))
}

fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-msg".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: None,
    }
}

fn req(method: HttpMethod, target: &str, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: bytes,
    }
}

fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("json")
}

#[test]
fn dm_key_url_filter_and_text_normalization_match_contract() {
    assert!(matches_path("/api/messages/threads"));
    assert!(matches_path("/api/messages/m1/report"));
    assert!(!matches_path("/api/messages-extra"));

    let k1 = build_direct_message_key("member-a", "member-b");
    let k2 = build_direct_message_key("member-b", "member-a");
    assert_eq!(k1, k2);
    assert_eq!(k1.len(), 64);
    assert!(k1.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
    assert_ne!(
        build_direct_message_key("ab", "c"),
        build_direct_message_key("a", "bc")
    );

    assert_eq!(normalize_text("  첫 줄\r\n둘째 줄  ", 300).unwrap(), "첫 줄\n둘째 줄");
    assert_eq!(normalize_text("정상\u{0000}아님", 300).err().unwrap().status, 400);
    assert!(contains_external_url("HTTPS://example.com"));
    assert!(contains_external_url("확인 www.example.com"));
    assert!(contains_external_url("링크http://a.test"));
    assert!(!contains_external_url("안녕하세요 반갑습니다"));
}

#[test]
fn auth_verification_url_and_preferences_guards_work() {
    let (state, ledger) = make_state();

    // 401 unauthenticated, 404 unknown user, 403 inactive user.
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/threads", None), &ctx_for(None))
            .err()
            .unwrap()
            .status,
        401
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/threads", None), &ctx_for(Some("ghost")))
            .err()
            .unwrap()
            .status,
        404
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/threads", None), &ctx_for(Some("suspended")))
            .err()
            .unwrap()
            .status,
        403
    );

    // Self request -> 409; URL in first message -> 400; unverified -> 403.
    let a = ctx_for(Some("member-a"));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-a", "text": "안녕" }))),
            &a,
        )
        .err()
        .unwrap()
        .status,
        409
    );
    let url_err = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-b", "text": "봐주세요 https://example.com" }))),
        &a,
    )
    .err()
    .unwrap();
    assert_eq!(url_err.status, 400);
    assert_eq!(url_err.body["message"], "첫 메시지에는 외부 링크를 넣을 수 없어요.");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-b", "text": "안녕" }))),
            &ctx_for(Some("unverified")),
        )
        .err()
        .unwrap()
        .status,
        403
    );

    // Preferences: PATCH empty -> 400; set mutuals -> blocks non-mutuals until both follow.
    let b = ctx_for(Some("member-b"));
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Patch, "/api/messages/preferences", Some(json!({}))), &b)
            .err()
            .unwrap()
            .status,
        400
    );
    let pref = handle(
        &state,
        &ledger,
        &req(HttpMethod::Patch, "/api/messages/preferences", Some(json!({ "receiveFrom": "mutuals" }))),
        &b,
    )
    .unwrap()
    .unwrap();
    assert_eq!(pref.status, 200);
    assert_eq!(body_json(&pref)["receiveFrom"], "mutuals");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-b", "text": "안녕하세요" }))),
            &a,
        )
        .err()
        .unwrap()
        .status,
        403
    );
    {
        let mut cs = state.creator_studio.inner.write().unwrap();
        cs.follows.insert(("member-a".into(), "member-b".into()));
        cs.follows.insert(("member-b".into(), "member-a".into()));
    }
    let ok = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-b", "text": "맞팔 확인했습니다" }))),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(ok.status, 201);
}

#[test]
fn full_thread_lifecycle_pagination_blocks_and_report_work() {
    let (state, ledger) = make_state();
    let a = ctx_for(Some("member-a"));
    let b = ctx_for(Some("member-b"));
    let c = ctx_for(Some("member-c"));

    // Seed a published work & collaborator project in creator_studio.
    {
        let mut cs = state.creator_studio.inner.write().unwrap();
        cs.works.insert(
            "work-1".into(),
            WorkRecord {
                id: "work-1".into(),
                author_id: "member-a".into(),
                series_id: None,
                title: "테스트 웹툰".into(),
                synopsis: String::new(),
                format: "webtoon".into(),
                status: "published".into(),
                visibility: "public".into(),
                tags: vec![],
                content: json!({}),
                likes: BTreeSet::new(),
                bookmarks: BTreeSet::new(),
                current_revision: 1,
                scheduled_publish_at: None,
                created_at: "2026-01-01T00:00:00.000Z".into(),
                updated_at: "2026-01-01T00:00:00.000Z".into(),
            },
        );
        cs.team_members.insert(
            "work-1".into(),
            vec![TeamMemberRecord {
                work_id: "work-1".into(),
                user_id: "member-b".into(),
                role: "editor".into(),
                status: "accepted".into(),
                invited_by: "member-a".into(),
                invited_at: "2026-01-01T00:00:00.000Z".into(),
                responded_at: Some("2026-01-01T00:00:00.000Z".into()),
            }],
        );
    }

    // Create request with work context -> 201; duplicate dmKey -> 409.
    let created = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/messages/requests",
            Some(json!({
                "recipientId": "member-b",
                "category": "collaboration",
                "text": "작품 협업 제안드려요",
                "contextType": "work",
                "contextId": "work-1"
            })),
        ),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(created.status, 201);
    let created_json = body_json(&created);
    let tid = created_json["thread"]["id"].as_str().unwrap().to_string();
    assert_eq!(created_json["messages"][0]["type"], "work_card");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-b", "text": "중복 요청" }))),
            &a,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    // Non-participant -> 403; sender cannot accept -> 403; unread count for recipient shows 1 request.
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, &format!("/api/messages/threads/{tid}"), None), &c)
            .err()
            .unwrap()
            .status,
        403
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Post, &format!("/api/messages/requests/{tid}/accept"), None), &a)
            .err()
            .unwrap()
            .status,
        403
    );
    let unread_b = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/unread-count", None), &b)
            .unwrap()
            .unwrap(),
    );
    assert_eq!(unread_b, json!({ "messages": 0, "requests": 1, "total": 1 }));

    // Recipient accepts -> 200.
    let accepted = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/requests/{tid}/accept"), None),
        &b,
    )
    .unwrap()
    .unwrap();
    assert_eq!(accepted.status, 200);
    assert_eq!(body_json(&accepted)["thread"]["state"], "active");

    // Send 2 messages (one text, one project_card) -> 201.
    let m1 = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/threads/{tid}/messages"), Some(json!({ "text": "좋아요 진행해 봐요" }))),
        &b,
    )
    .unwrap()
    .unwrap();
    assert_eq!(m1.status, 201);
    let m1_id = body_json(&m1)["id"].as_str().unwrap().to_string();

    let m2 = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/messages/threads/{tid}/messages"),
            Some(json!({ "text": "프로젝트 공유합니다", "type": "project_card", "contextId": "work-1" })),
        ),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(m2.status, 201);
    assert_eq!(body_json(&m2)["type"], "project_card");

    // Keyset pagination: limit=2 returns 2 newest (oldest->newest) + nextBefore.
    let page1 = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, &format!("/api/messages/threads/{tid}?limit=2"), None), &a)
            .unwrap()
            .unwrap(),
    );
    assert_eq!(page1["messages"].as_array().unwrap().len(), 2);
    let before = page1["nextBefore"].as_str().unwrap().to_string();
    let page2 = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, &format!("/api/messages/threads/{tid}?limit=2&before={before}"), None), &a)
            .unwrap()
            .unwrap(),
    );
    assert_eq!(page2["messages"].as_array().unwrap().len(), 1);
    assert!(page2["nextBefore"].is_null());

    // Mark read -> 200; mute invalid past -> 409, valid future -> 200; archive -> 200.
    let read_res = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/threads/{tid}/read"), Some(json!({}))),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(read_res.status, 200);
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/messages/threads/{tid}/mute"), Some(json!({ "until": "2020-01-01T00:00:00.000Z" }))),
            &a,
        )
        .err()
        .unwrap()
        .status,
        409
    );
    let future = format_iso8601_utc(unix_timestamp_ms() + 3_600_000);
    let muted = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/threads/{tid}/mute"), Some(json!({ "until": future }))),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(muted.status, 200);
    let archived = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/threads/{tid}/archive"), Some(json!({ "archived": true }))),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(archived.status, 200);

    // Report other's message -> 201, duplicate -> 409, own message -> 403.
    let rep = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/{m1_id}/report"), Some(json!({ "reason": "spam", "details": "테스트 신고" }))),
        &a,
    )
    .unwrap()
    .unwrap();
    assert_eq!(rep.status, 201);
    assert_eq!(body_json(&rep)["status"], "open");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/messages/{m1_id}/report"), Some(json!({ "reason": "spam" }))),
            &a,
        )
        .err()
        .unwrap()
        .status,
        409
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/messages/{m1_id}/report"), Some(json!({ "reason": "spam" }))),
            &b,
        )
        .err()
        .unwrap()
        .status,
        403
    );

    // Block -> 200, list blocks -> 1, unblock -> 200.
    let blk = handle(&state, &ledger, &req(HttpMethod::Post, "/api/messages/blocks/member-b", None), &a)
        .unwrap()
        .unwrap();
    assert_eq!(blk.status, 200);
    assert_eq!(body_json(&blk), json!({ "blocked": true, "userId": "member-b" }));
    let blks = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/blocks", None), &a)
            .unwrap()
            .unwrap(),
    );
    assert_eq!(blks["items"].as_array().unwrap().len(), 1);
    let unblk = handle(&state, &ledger, &req(HttpMethod::Delete, "/api/messages/blocks/member-b", None), &a)
        .unwrap()
        .unwrap();
    assert_eq!(unblk.status, 200);
    assert_eq!(body_json(&unblk), json!({ "blocked": false, "userId": "member-b" }));

    // Decline flow on a separate thread between member-a and member-c.
    let req_c = body_json(
        &handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, "/api/messages/requests", Some(json!({ "recipientId": "member-c", "text": "문의드립니다" }))),
            &a,
        )
        .unwrap()
        .unwrap(),
    );
    let tid_c = req_c["thread"]["id"].as_str().unwrap().to_string();
    let dec = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/messages/requests/{tid_c}/decline"), None),
        &c,
    )
    .unwrap()
    .unwrap();
    assert_eq!(dec.status, 200);
    assert_eq!(body_json(&dec), json!({ "ok": true, "threadId": tid_c }));

    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn new_account_thread_rate_limit_and_tabs_work() {
    let storage = Arc::new(InMemoryStorage::new());
    let fresh_iso = format_iso8601_utc(unix_timestamp_ms().saturating_sub(60_000));
    seed_user(&storage, "new-u", "active", true, &fresh_iso);
    for idx in 1..=4 {
        seed_user(&storage, &format!("target-{idx}"), "active", true, "2025-01-01T00:00:00.000Z");
    }
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let state = CoreState::with_storage(cfg, storage, "in-memory");
    let ledger = Mutex::new(MessagingLedger::default());
    let actor = ctx_for(Some("new-u"));

    // New account (< 7d) is capped at 3 new threads in 24h; 4th -> 429 new_threads.
    for idx in 1..=3 {
        let res = handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/api/messages/requests",
                Some(json!({ "recipientId": format!("target-{idx}"), "text": format!("안녕하세요 {idx}번 문의") })),
            ),
            &actor,
        )
        .unwrap()
        .unwrap();
        assert_eq!(res.status, 201);
    }
    let lim = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/messages/requests",
            Some(json!({ "recipientId": "target-4", "text": "네 번째 요청" })),
        ),
        &actor,
    )
    .err()
    .unwrap();
    assert_eq!(lim.status, 429);
    assert_eq!(lim.body["reason"], "new_threads");

    // Recipient sees pending request in tab=requests; sender sees all 3 in tab=active.
    let t1_reqs = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/threads?tab=requests", None), &ctx_for(Some("target-1")))
            .unwrap()
            .unwrap(),
    );
    assert_eq!(t1_reqs["items"].as_array().unwrap().len(), 1);
    let sender_active = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, "/api/messages/threads?tab=active", None), &actor)
            .unwrap()
            .unwrap(),
    );
    assert_eq!(sender_active["items"].as_array().unwrap().len(), 3);
}

#[test]
fn mixed_case_routes_and_deleted_last_message_masking_work() {
    let (state, ledger) = make_state();
    let a = ctx_for(Some("member-a"));
    let created = body_json(
        &handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/API/MESSAGES/Requests",
                Some(json!({ "recipientId": "member-b", "text": "민감한 삭제 예정 메시지" })),
            ),
            &a,
        )
        .unwrap()
        .unwrap(),
    );
    let tid = created["thread"]["id"].as_str().unwrap().to_string();

    // Mark latest message deleted and verify list summary masks `lastMessage.body`.
    {
        let mut g = ledger.lock().unwrap();
        g.messages
            .iter_mut()
            .find(|m| m.thread_id == tid)
            .unwrap()
            .deleted_at_ms = Some(unix_timestamp_ms());
    }
    let listed = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Get, "/API/MESSAGES/Threads?tab=active", None), &a)
            .unwrap()
            .unwrap(),
    );
    let last = &listed["items"][0]["lastMessage"];
    assert_eq!(last["body"], "삭제된 메시지예요.");
    assert!(last["deletedAt"].is_string());

    // Mixed-case block path preserves dynamic user ID case.
    let blk = handle(&state, &ledger, &req(HttpMethod::Post, "/API/MESSAGES/Blocks/member-b", None), &a)
        .unwrap()
        .unwrap();
    assert_eq!(blk.status, 200);
    assert_eq!(body_json(&blk)["userId"], "member-b");
}
