#![forbid(unsafe_code)]
//! 스튜디오 생태계 RBAC·광장·카페·SSE·정적 카탈로그·원장 단위 테스트.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use serde_json::{json, Value};

use super::sse_runtime::{
    STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR, StudioEcosystemRuntime,
};
use super::types::RoleAssignmentRecord;
use super::{
    handle, handle_public_stateless_catalog, has_auth_headers, matches_path,
    StudioEcosystemLedger,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::InMemoryStorage;

pub(super) fn make_harness() -> (CoreState, Mutex<StudioEcosystemLedger>, StudioEcosystemRuntime) {
    let storage = Arc::new(InMemoryStorage::new());
    let cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    let state = CoreState::with_storage(cfg, storage, "in-memory");
    (
        state,
        Mutex::new(StudioEcosystemLedger::default()),
        StudioEcosystemRuntime::with_heartbeat_interval(Duration::from_millis(60)),
    )
}

pub(super) fn make_ctx(user_id: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req_test_eco".to_string(),
        auth_user: user_id.map(|uid| VerifiedSession {
            user_id: uid.to_string(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: None,
    }
}

pub(super) fn make_req(
    method: HttpMethod,
    target: &str,
    headers: Vec<(&str, &str)>,
    body: Option<Value>,
) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let raw_body = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).expect("serialize body")))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.to_string()))
            .collect(),
        body: raw_body,
    }
}

pub(super) fn body_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).expect("json body"),
        _ => panic!("expected bytes response body"),
    }
}

pub(super) fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

#[test]
fn matches_path_and_public_stateless_catalog_headers() {
    assert!(matches_path("/api/studio-ecosystem"));
    assert!(matches_path("/api/studio-ecosystem/"));
    assert!(matches_path("/api/studio-ecosystem/rbac/roles"));
    assert!(matches_path("/API/Studio-Ecosystem/events/stream"));
    assert!(!matches_path("/api/studio-ecosystem-other"));
    assert!(!matches_path("/api/education"));

    let anon_get = make_req(HttpMethod::Get, "/api/studio-ecosystem/rbac/roles", vec![], None);
    assert!(!has_auth_headers(&anon_get));
    let fast = handle_public_stateless_catalog(&anon_get).expect("public fastpath");
    assert_eq!(fast.status, 200);
    assert_eq!(
        header_val(&fast, "cache-control"),
        Some("public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400")
    );
    assert_eq!(header_val(&fast, "vary"), Some("Authorization, Cookie"));
    let roles = body_json(&fast)["roles"].as_array().cloned().unwrap_or_default();
    assert_eq!(roles.len(), 12);

    let head_req = make_req(HttpMethod::Head, "/api/studio-ecosystem/rbac/roles/", vec![], None);
    assert!(handle_public_stateless_catalog(&head_req).is_some());

    for (hdr_k, hdr_v) in [
        ("cookie", "toonstudio-auth-session=abc"),
        ("authorization", "Bearer tok"),
        ("proxy-authorization", "Basic abc"),
        ("proxy-cookie", "sid=1"),
        ("x-user-id", "u-1"),
        ("x-user-role", "creator"),
        ("x-api-key", "key-123"),
        ("x-id-token", "id-tok"),
        ("cf-access-jwt-assertion", "jwt.val"),
        ("x-admin-token", "adm"),
        ("x-csrf-token", "1"),
        ("x-session-id", "sess-1"),
        ("x-auth-mode", "cookie"),
    ] {
        let req = make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/rbac/roles",
            vec![(hdr_k, hdr_v)],
            None,
        );
        assert!(has_auth_headers(&req), "expected auth header: {hdr_k}");
        assert!(
            handle_public_stateless_catalog(&req).is_none(),
            "must bypass public cache for {hdr_k}"
        );
    }

    let authed_req = make_req(
        HttpMethod::Get,
        "/api/studio-ecosystem/rbac/roles",
        vec![("cookie", "toonstudio-auth-session=abc")],
        None,
    );

    let (state, ledger, runtime) = make_harness();
    let res = handle(&state, &ledger, &runtime, &authed_req, &make_ctx(Some("user-1")))
        .expect("ok")
        .expect("handled");
    assert_eq!(res.status, 200);
    assert_eq!(header_val(&res, "cache-control"), Some("private, no-store"));
    runtime.shutdown();
}

#[test]
fn rbac_fail_closed_seed_filter_and_audit_logs() {
    let (state, ledger, runtime) = make_harness();

    // 시드 가짜 데이터는 역직렬화 시 자동 제거되고 valid()가 이를 거부한다.
    let seeded_json = json!({
        "assignments": [
            { "userId": "u-owner", "displayName": "스튜디오 대표", "roleId": "studio_owner", "scopeType": "studio", "scopeId": "studio-chronicle" },
            { "userId": "real-owner", "displayName": "실제 대표", "roleId": "studio_owner", "scopeType": "studio", "scopeId": "studio-real" }
        ],
        "plazaParties": [
            { "partyId": "party-gate-01", "title": "시드", "studioName": "x", "genre": "g", "slots": [{ "slotId": "s1", "roleCode": "001", "requiredCount": 1, "filledAvatarIds": [], "budgetPerCutKrw": 10000, "urgent": false }] }
        ],
        "plazaMessages": [
            { "id": "plaza-msg-seed-1", "partyId": null, "senderName": "a", "roleLabel": "b", "text": "시드", "createdAt": "2026-11-26T00:00:00.000Z" }
        ]
    });
    let restored: StudioEcosystemLedger = serde_json::from_value(seeded_json).expect("deserialize");
    assert!(restored.valid());
    assert!(!restored.assignments.contains_key("u-owner"));
    assert!(restored.assignments.contains_key("real-owner"));
    assert!(restored.plaza_parties.is_empty());
    assert!(restored.plaza_messages.is_empty());

    // 미프로비저닝 u-owner는 역할 부여 불가(fail-closed 403).
    let assign_req = make_req(
        HttpMethod::Post,
        "/api/studio-ecosystem/rbac/assign",
        vec![],
        Some(json!({
            "targetUserId": "attacker",
            "roleId": "color_assistant",
            "scopeType": "team",
            "scopeId": "team-1"
        })),
    );
    let err = handle(&state, &ledger, &runtime, &assign_req, &make_ctx(Some("u-owner")))
        .map(|_| ()).expect_err("must forbid unprovisioned actor");
    assert_eq!(err.status, 403);

    // 실제 대표 프로비저닝 + IP 제한 배정 테스트.
    {
        let mut guard = ledger.lock().expect("lock");
        guard.provision_assignment(RoleAssignmentRecord {
            user_id: "real-owner".into(),
            display_name: "실제 대표".into(),
            role_id: "studio_owner".into(),
            scope_type: "studio".into(),
            scope_id: "studio-real".into(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: None,
        });
        guard.provision_assignment(RoleAssignmentRecord {
            user_id: "ip-locked".into(),
            display_name: "IP제한".into(),
            role_id: "executive_pd".into(),
            scope_type: "studio".into(),
            scope_id: "studio-real".into(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: Some(vec!["192.0.2.10".into()]),
        });
    }

    // IP 제한 배정은 실제 IP 검증 불가 시 fail-closed 거부.
    let ip_eval = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/rbac/evaluate",
            vec![],
            Some(json!({ "permission": "manuscript:read", "clientIp": "192.0.2.10" })),
        ),
        &make_ctx(Some("ip-locked")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(ip_eval.status, 201);
    assert_eq!(body_json(&ip_eval)["allowed"], json!(false));

    // 다른 워크스페이스/팀으로의 교차 범위 역할 부여는 403 차단 (H-4).
    let cross_scope_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/rbac/assign",
            vec![],
            Some(json!({
                "targetUserId": "assistant-1",
                "displayName": "채색 어시",
                "roleId": "color_assistant",
                "scopeType": "team",
                "scopeId": "team-other"
            })),
        ),
        &make_ctx(Some("real-owner")),
    )
    .map(|_| ())
    .expect_err("cross-workspace rbac assign must be forbidden");
    assert_eq!(cross_scope_err.status, 403);

    // 대표가 동일 scope_id 내 타인 역할 부여 -> 201 + 감사 로그 + SSE 발행.
    let ok_assign = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/rbac/assign",
            vec![],
            Some(json!({
                "targetUserId": "assistant-1",
                "displayName": "채색 어시",
                "roleId": "color_assistant",
                "scopeType": "team",
                "scopeId": "studio-real"
            })),
        ),
        &make_ctx(Some("real-owner")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(ok_assign.status, 201);
    assert_eq!(body_json(&ok_assign)["assignment"]["roleId"], json!("color_assistant"));

    // 전역 와일드카드("*") studio_owner는 타 범위 역할 부여 허용.
    ledger.lock().expect("lock").provision_assignment(RoleAssignmentRecord {
        user_id: "global-owner".into(),
        display_name: "전역 대표".into(),
        role_id: "studio_owner".into(),
        scope_type: "studio".into(),
        scope_id: "*".into(),
        extra_granted: None,
        explicitly_revoked: None,
        allowed_ip_cidrs: None,
    });
    let wildcard_assign = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/rbac/assign",
            vec![],
            Some(json!({
                "targetUserId": "assistant-2",
                "displayName": "선화 어시",
                "roleId": "line_assistant",
                "scopeType": "team",
                "scopeId": "team-alpha"
            })),
        ),
        &make_ctx(Some("global-owner")),
    )
    .expect("wildcard assign ok")
    .expect("res");
    assert_eq!(wildcard_assign.status, 201);

    // 자기 승격 차단 403.
    let self_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/rbac/assign",
            vec![],
            Some(json!({
                "targetUserId": "real-owner",
                "roleId": "studio_owner",
                "scopeType": "studio",
                "scopeId": "studio-real"
            })),
        ),
        &make_ctx(Some("real-owner")),
    )
    .map(|_| ()).expect_err("self assign blocked");
    assert_eq!(self_err.status, 403);

    // 감사 로그는 권한자만 200, 어시스턴트는 403.
    let audit_ok = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/rbac/audit-logs", vec![], None),
        &make_ctx(Some("real-owner")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(audit_ok.status, 200);
    assert_eq!(body_json(&audit_ok)["items"].as_array().map(Vec::len), Some(2));

    let audit_denied = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/rbac/audit-logs", vec![], None),
        &make_ctx(Some("assistant-1")),
    )
    .map(|_| ()).expect_err("audit denied");
    assert_eq!(audit_denied.status, 403);
    runtime.shutdown();
}

#[test]
fn plaza_parties_messages_presence_lru_emotes_and_cafes() {
    let (state, ledger, runtime) = make_harness();

    // 파티 생성 및 슬롯 배정 (생성자만 허용, 정원 마감 400).
    let created = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/parties",
            vec![],
            Some(json!({
                "title": "로판 원꾸 긴급 파티",
                "studioName": "스튜디오 루미에르",
                "genre": "romance-fantasy",
                "roleCode": "001.019",
                "budgetPerCutKrw": 20000,
                "urgent": true,
                "collaborationPostId": "collab-99"
            })),
        ),
        &make_ctx(Some("creator-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(created.status, 201);
    let party_json = body_json(&created);
    let party_id = party_json["partyId"].as_str().expect("partyId").to_string();
    let slot_id = party_json["slots"][0]["slotId"].as_str().expect("slotId").to_string();

    let slot_path = format!("/api/studio-ecosystem/plaza/parties/{party_id}/slots/{slot_id}/assign");
    let forbid_slot = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Post, &slot_path, vec![], Some(json!({ "avatarId": "av-1" }))),
        &make_ctx(Some("other-user")),
    )
    .map(|_| ()).expect_err("non-creator forbidden");
    assert_eq!(forbid_slot.status, 403);

    let ok_slot = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Post, &slot_path, vec![], Some(json!({ "avatarId": "av-1" }))),
        &make_ctx(Some("creator-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(ok_slot.status, 201);
    assert_eq!(body_json(&ok_slot)["brokerageFeeRate"], json!(0));

    let full_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Post, &slot_path, vec![], Some(json!({ "avatarId": "av-2" }))),
        &make_ctx(Some("creator-1")),
    )
    .map(|_| ()).expect_err("slot full");
    assert_eq!(full_err.status, 400);

    // 메시지: actor 강제 + partyId 필터 + 공개 조회.
    let msg_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/messages",
            vec![],
            Some(json!({ "partyId": party_id, "senderId": "spoof", "text": "오늘 10컷 가능해요" })),
        ),
        &make_ctx(Some("author-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&msg_res)["senderId"], json!("author-1"));

    let list_msg = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            &format!("/api/studio-ecosystem/plaza/messages?partyId={party_id}"),
            vec![],
            None,
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&list_msg)["items"].as_array().map(Vec::len), Some(1));

    // 프레즌스 LRU 200 상한.
    for i in 0..205 {
        let _ = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/plaza/presence",
                vec![],
                Some(json!({ "nickname": format!("유저{i}"), "floorX": 100, "facing": "right" })),
            ),
            &make_ctx(Some(&format!("u-{i}"))),
        )
        .expect("presence ok");
    }
    let pres_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/plaza/presence", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    let pres_items = body_json(&pres_list)["items"].as_array().cloned().unwrap_or_default();
    assert_eq!(pres_items.len(), 200);
    assert!(!pres_items.iter().any(|p| p["userId"] == json!("u-0")));
    assert!(pres_items.iter().any(|p| p["userId"] == json!("u-204")));

    // 이모트.
    let emote_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/emotes",
            vec![],
            Some(json!({ "emoteId": "coffee-cheers", "shoutoutText": "배경 3D 가능!" })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(emote_res.status, 201);
    let emotes_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/plaza/emotes", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&emotes_list)["items"].as_array().map(Vec::len), Some(1));

    // 카페 글: 9장 첨부 400, 20M 누적 dataUrl 트림 검증.
    let too_many_atts: Vec<Value> = (0..9)
        .map(|_| {
            json!({
                "fileName": "a.png",
                "mimeType": "image/png",
                "sizeBytes": 16,
                "dataUrl": "data:image/png;base64,AA=="
            })
        })
        .collect();
    let att_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/cafes/cafe-1/posts",
            vec![],
            Some(json!({ "scope": "studio", "title": "제목", "body": "본문", "attachments": too_many_atts })),
        ),
        &make_ctx(Some("u-1")),
    )
    .map(|_| ()).expect_err("9 attachments blocked");
    assert_eq!(att_err.status, 400);

    let big_data = format!("data:image/png;base64,{}", "A".repeat(11_000_000));
    for idx in 0..2 {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/cafes/cafe-1/posts",
                vec![],
                Some(json!({
                    "scope": "studio",
                    "title": format!("대용량 글 {idx}"),
                    "body": "참고",
                    "attachments": [{
                        "fileName": "big.png",
                        "mimeType": "image/png",
                        "sizeBytes": 8_000_000,
                        "dataUrl": big_data
                    }]
                })),
            ),
            &make_ctx(Some("u-1")),
        )
        .expect("post ok")
        .expect("res");
        assert_eq!(r.status, 201);
    }
    let cafe_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/cafes/posts?scope=studio", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    let cafe_items = body_json(&cafe_list)["items"].as_array().cloned().unwrap_or_default();
    assert_eq!(cafe_items.len(), 2);
    assert!(!cafe_items[0]["attachments"][0]["dataUrl"].as_str().unwrap_or("").is_empty());
    assert_eq!(cafe_items[1]["attachments"][0]["dataUrl"], json!(""));
    runtime.shutdown();
}

#[test]
fn sse_stream_framing_replay_filter_limits_and_shutdown() {
    let (state, ledger, runtime) = make_harness();

    // 비인증 SSE 401.
    let unauth = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/events/stream", vec![], None),
        &make_ctx(None),
    )
    .map(|_| ()).expect_err("unauth sse");
    assert_eq!(unauth.status, 401);

    let e1 = runtime.emit("plaza.message_posted", json!({ "partyId": null, "text": "첫째" }));
    let _private_party_msg = runtime.emit(
        "plaza.message_posted",
        json!({ "partyId": "party-secret", "text": "비공개" }),
    );
    let _other_rbac = runtime.emit(
        "rbac.role_assigned",
        json!({ "targetUserId": "user-2", "roleId": "line_assistant" }),
    );
    let e2 = runtime.emit(
        "rbac.role_assigned",
        json!({ "targetUserId": "user-1", "roleId": "color_assistant" }),
    );
    let _blocked_type = runtime.emit("plaza.slot_assigned", json!({ "partyId": "p1" }));

    // Last-Event-ID 리플레이: e1 이후 user-1 수신 가능 이벤트(e2)만 리플레이 후 초기 하트비트.
    let stream_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/events/stream",
            vec![("last-event-id", &e1.id)],
            None,
        ),
        &make_ctx(Some("user-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(stream_res.status, 200);
    assert_eq!(
        header_val(&stream_res, "content-type"),
        Some("text/event-stream; charset=utf-8")
    );
    assert_eq!(header_val(&stream_res, "cache-control"), Some("no-store, max-age=0"));
    assert_eq!(header_val(&stream_res, "x-accel-buffering"), Some("no"));
    assert_eq!(header_val(&stream_res, "connection"), Some("close"));

    let ResponseBody::SseChannel(rx, sse_guard) = stream_res.body else {
        panic!("expected SseChannel");
    };
    let replay_frame = rx.recv_timeout(Duration::from_secs(1)).expect("replay frame");
    assert!(replay_frame.starts_with(&format!("id: {}\ndata: ", e2.id)));
    assert!(!replay_frame.contains("event:"));

    let hb_frame = rx.recv_timeout(Duration::from_secs(1)).expect("initial heartbeat");
    assert!(hb_frame.starts_with("event: heartbeat\ndata: "));
    assert!(!hb_frame.contains("id:"));

    // 라이브 이벤트 전달 확인.
    let e3 = runtime.emit("plaza.emote_triggered", json!({ "emoteId": "wave" }));
    let live_frame = rx.recv_timeout(Duration::from_secs(1)).expect("live frame");
    assert!(live_frame.starts_with(&format!("id: {}\ndata: ", e3.id)));

    // recent 엔드포인트도 actor 권한 필터 적용.
    let recent = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/events/recent", vec![], None),
        &make_ctx(Some("user-1")),
    )
    .expect("ok")
    .expect("res");
    let recent_ids: Vec<String> = body_json(&recent)["items"]
        .as_array()
        .expect("array")
        .iter()
        .filter_map(|v| v["id"].as_str().map(str::to_string))
        .collect();
    assert_eq!(recent_ids, vec![e3.id.clone(), e2.id.clone(), e1.id.clone()]);

    // 액터당 5연결 상한 (이미 1개 열려 있으므로 4개 추가 후 6번째는 503).
    let mut guards = vec![rx];
    for _ in 1..STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR {
        let (_, r) = runtime.open_stream("user-1", None).expect("within per-actor cap");
        guards.push(r);
    }
    let cap_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/events/stream", vec![], None),
        &make_ctx(Some("user-1")),
    )
    .map(|_| ()).expect_err("6th connection rejected");
    assert_eq!(cap_err.status, 503);

    // 다른 액터는 정상 구독 가능.
    let other_stream = runtime.open_stream("user-2", None);
    assert!(other_stream.is_some());

    runtime.shutdown();
    assert_eq!(runtime.subscriber_count(), 0);
    drop((guards, sse_guard));
}

#[test]
fn sse_stream_guard_drop_unsubscribes_immediately_without_heartbeat_wait() {
    let (state, ledger, _fast_rt) = make_harness();
    let runtime = StudioEcosystemRuntime::default();
    let req = make_req(HttpMethod::Get, "/api/studio-ecosystem/events/stream", vec![], None);
    let ctx = make_ctx(Some("user-seq"));

    // 25초 하트비트를 기다리지 않고 드롭 즉시 슬롯이 회수되어 6회 연속 연결 모두 성공해야 한다.
    for _ in 0..6 {
        let res = handle(&state, &ledger, &runtime, &req, &ctx)
            .expect("sequential sse ok")
            .expect("handled");
        assert_eq!(res.status, 200);
        assert_eq!(runtime.subscriber_count(), 1);
        drop(res);
        assert_eq!(runtime.subscriber_count(), 0);
    }

    // 동시 5연결 포화 -> 6번째 503 -> 1개 드롭 즉시 4개로 감소 -> 재연결 200 성공.
    let mut open = Vec::new();
    for _ in 0..STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR {
        open.push(
            handle(&state, &ledger, &runtime, &req, &ctx)
                .expect("within cap")
                .expect("handled"),
        );
    }
    assert_eq!(runtime.subscriber_count(), STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR);
    assert_eq!(
        handle(&state, &ledger, &runtime, &req, &ctx)
            .map(|_| ())
            .expect_err("6th concurrent 503")
            .status,
        503
    );
    drop(open.pop());
    assert_eq!(runtime.subscriber_count(), STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR - 1);
    let reopened = handle(&state, &ledger, &runtime, &req, &ctx)
        .expect("reopen immediately after drop")
        .expect("handled");
    assert_eq!(reopened.status, 200);
    drop(reopened);
    drop(open);
    assert_eq!(runtime.subscriber_count(), 0);
    runtime.shutdown();
}

#[test]
fn plaza_parties_and_trust_badges_public_read_cache_headers() {
    let (state, ledger, runtime) = make_harness();
    let expected_pub =
        "public, max-age=15, s-maxage=60, stale-while-revalidate=300, stale-if-error=3600";

    for path in [
        "/api/studio-ecosystem/plaza/parties",
        "/api/studio-ecosystem/plaza/trust-badges",
    ] {
        for method in [HttpMethod::Get, HttpMethod::Head] {
            let res = handle(
                &state,
                &ledger,
                &runtime,
                &make_req(method, path, vec![], None),
                &make_ctx(None),
            )
            .expect("anon ok")
            .expect("handled");
            assert_eq!(res.status, 200);
            assert_eq!(header_val(&res, "cache-control"), Some(expected_pub));
            assert_eq!(header_val(&res, "vary"), Some("Authorization, Cookie, X-User-Id"));
        }

        for (hdr_k, hdr_v) in [
            ("authorization", "Bearer tok"),
            ("cookie", "sid=1"),
            ("x-user-id", "u-1"),
        ] {
            let res = handle(
                &state,
                &ledger,
                &runtime,
                &make_req(HttpMethod::Get, path, vec![(hdr_k, hdr_v)], None),
                &make_ctx(None),
            )
            .expect("hdr bypass ok")
            .expect("handled");
            assert_eq!(header_val(&res, "cache-control"), Some("private, no-store, max-age=0"));
            assert_eq!(header_val(&res, "vary"), Some("Authorization, Cookie, X-User-Id"));
        }
    }
    runtime.shutdown();
}
