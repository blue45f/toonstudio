#![forbid(unsafe_code)]

use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::kb::{classify_support_topic, SupportChatTopicId, SupportTicketUrgency};
use super::pii_mask::mask_sensitive_support_text;
use super::{handle, matches_path, CustomerSupportLedger};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

struct FailingOutbound;
impl OutboundHttpClient for FailingOutbound {
    fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        Err(OutboundError::Network)
    }
}

fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
    storage
        .create_user(UserRecord {
            id: id.into(),
            email: format!("{id}@example.test"),
            name: Some(id.into()),
            image: None,
            avatar: String::new(),
            role: role.into(),
            status: "active".into(),
            password_hash: None,
            email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            session_version: 1,
            linked_providers: Default::default(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
}

fn make_state(outbound: Option<Arc<dyn OutboundHttpClient>>) -> (CoreState, Mutex<CustomerSupportLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "owner-1", "user");
    seed_user(&storage, "other-1", "user");
    seed_user(&storage, "op-1", "operator");
    seed_user(&storage, "admin-1", "admin");
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let mut state = CoreState::with_storage(cfg, storage, "in-memory");
    if let Some(client) = outbound {
        state = state.with_outbound(client);
    }
    (state, Mutex::new(CustomerSupportLedger::default()))
}

fn auth_ctx(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-test".into(),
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
    serde_json::from_slice(b).expect("json body")
}

fn assert_no_store(res: &HttpResponse) {
    let hdr = res
        .headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
        .map(|(_, v)| v.as_ref());
    assert_eq!(hdr, Some("no-store, max-age=0"));
}

#[test]
fn matches_path_covers_support_prefixes_only() {
    assert!(matches_path("/api/customer-support/ai-chat"));
    assert!(matches_path("/api/support/status"));
    assert!(matches_path("/api/admin/support/conversations"));
    assert!(!matches_path("/api/support-other"));
    assert!(!matches_path("/api/messages/threads"));
}

#[test]
fn pii_masker_redacts_all_eight_sensitive_categories() {
    let sk = format!("{}-{}-{}", "sk", "proj", "demoToken1234567890abcdef");
    let bearer = format!("Bearer {}", "sampleTokenValue_9876543210");
    let jwt = "eyJaaaaaaaa.bbbbbbbb.cccccccc";
    let email = format!("{}@{}", "creator", "example.test");
    let phone = format!("{}-{}-{}", "010", "4567", "8901");
    let rrn = format!("{}-{}", "900101", "1234567");
    let card = format!("{}-{}-{}-{}", "4111", "2222", "3333", "4444");
    let pw = format!("{}={}", "password", "superPass99!");
    let raw = format!("키={sk} 토큰={bearer} jwt={jwt} 메일={email}. 번호={phone} 주민={rrn} 카드={card} {pw}");

    let masked = mask_sensitive_support_text(&raw);
    assert!(masked.pii_masked);
    for kind in [
        "api_key",
        "auth_token",
        "jwt_token",
        "resident_id",
        "card_number",
        "email",
        "phone",
        "password",
    ] {
        assert!(
            masked.masked_kinds.iter().any(|k| k == kind),
            "missing kind {kind} in {:?}",
            masked.masked_kinds
        );
    }
    assert!(!masked.masked.contains(&sk));
    assert!(!masked.masked.contains("sampleTokenValue_9876543210"));
    assert!(!masked.masked.contains(jwt));
    assert!(!masked.masked.contains(&email));
    assert!(!masked.masked.contains(&phone));
    assert!(!masked.masked.contains(&rrn));
    assert!(!masked.masked.contains(&card));
    assert!(!masked.masked.contains("superPass99!"));
    assert!(masked.masked.contains("[이메일 마스킹됨]."));
}

#[test]
fn topic_classifier_maps_all_domains_and_follow_up_continuity() {
    let cases = [
        ("작업하던 파일이 사라졌어요. OPFS 로컬 백업 복구 알려주세요.", SupportChatTopicId::LocalBackupOpfs),
        ("브러시가 느려요. WebGPU랑 Wasm64 성능 점검을 하고 싶어요.", SupportChatTopicId::WasmWebgpuPerf),
        ("3D 배경과 VRM 캐릭터 포즈를 합성하고 싶어요.", SupportChatTopicId::Bg3dVrmComposite),
        ("포토샵 PSD 레이어 마스크와 브러시 랩 필압이 이상해요.", SupportChatTopicId::PhotoshopProLab),
        ("분업 OS에서 컷 슬라이스 잠금이 안 풀려요.", SupportChatTopicId::CollabOsLocks),
        ("무료 AI ₩0 한도가 90% 넘으면 자동 유료 결제되나요?", SupportChatTopicId::FreeAiZeroBill),
        ("상업 연재 전에 Rights BOM 라이선스와 폰트 출처 확인하고 싶어요.", SupportChatTopicId::RightsBomLicense),
        ("웹툰 세로 이미지와 PDF 내보내기 오류가 나고 결제 확인도 필요해요.", SupportChatTopicId::ExportBilling),
    ];
    for (prompt, expected) in cases {
        assert_eq!(classify_support_topic(prompt, None).topic_id, expected);
    }
    let follow = classify_support_topic("그래도 안 돼요", Some(SupportChatTopicId::LocalBackupOpfs));
    assert_eq!(follow.topic_id, SupportChatTopicId::LocalBackupOpfs);
    assert!(follow.is_follow_up);
    assert!(follow.needs_human_escalation);

    let refund = classify_support_topic("결제 취소하고 환불받고 싶어요", None);
    assert_eq!(refund.topic_id, SupportChatTopicId::ExportBilling);
    assert_eq!(refund.urgency, SupportTicketUrgency::High);
    assert!(refund.needs_human_escalation);
}

#[test]
fn ai_chat_start_reply_autofill_and_rate_limit_work() {
    let (state, ledger) = make_state(Some(Arc::new(FailingOutbound)));
    let peer = Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 10)));
    let guest = auth_ctx(None);

    let start = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat",
            Some(json!({ "action": "start", "currentPath": "/studio/bg3d" })),
        ),
        &guest,
        peer,
    )
    .unwrap()
    .unwrap();
    assert_eq!(start.status, 201);
    assert_no_store(&start);
    let start_body = body_json(&start);
    assert_eq!(start_body["costKrw"], 0);
    assert_eq!(start_body["paidBillingBlocked"], true);
    assert_eq!(start_body["quickPrompts"].as_array().unwrap().len(), 6);
    assert!(start_body["greeting"]["content"]
        .as_str()
        .unwrap()
        .contains("/studio/bg3d"));

    let session_id = start_body["sessionId"].as_str().unwrap().to_string();
    let reply = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat",
            Some(json!({
                "sessionId": session_id,
                "message": "작업 파일 복구가 필요해요. 제 번호는 010-1234-5678 입니다.",
                "useFreeAi": false
            })),
        ),
        &guest,
        peer,
    )
    .unwrap()
    .unwrap();
    assert_eq!(reply.status, 201);
    assert_no_store(&reply);
    let reply_body = body_json(&reply);
    assert_eq!(reply_body["topicId"], "local-backup-opfs");
    assert_eq!(reply_body["piiMasked"], true);
    assert_eq!(reply_body["costKrw"], 0);
    assert_eq!(reply_body["paidBillingBlocked"], true);
    assert!(!reply_body["userTurn"]["content"]
        .as_str()
        .unwrap()
        .contains("010-1234-5678"));

    let autofill = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat/autofill-ticket",
            Some(json!({ "sessionId": session_id })),
        ),
        &guest,
        peer,
    )
    .unwrap()
    .unwrap();
    assert_eq!(autofill.status, 201);
    assert_no_store(&autofill);
    let auto_body = body_json(&autofill);
    assert_eq!(auto_body["category"], "local-backup-opfs");
    assert_eq!(auto_body["requiredFieldCount"], 1);
    assert_eq!(auto_body["costKrw"], 0);

    // Empty autofill input rejected with 400.
    let bad = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat/autofill-ticket",
            Some(json!({})),
        ),
        &guest,
        peer,
    );
    assert_eq!(bad.err().unwrap().status, 400);

    // Guest rate limit (20/min): we already spent 4 requests (start, reply, autofill, bad autofill);
    // 16 more allowed, 21st -> 429.
    for _ in 0..16 {
        let ok = handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/api/customer-support/ai-chat",
                Some(json!({ "message": "무료 AI 한도 알려주세요", "useFreeAi": false })),
            ),
            &guest,
            peer,
        );
        assert!(ok.is_ok());
    }
    let limited = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat",
            Some(json!({ "message": "초과 요청", "useFreeAi": false })),
        ),
        &guest,
        peer,
    )
    .err()
    .unwrap();
    assert_eq!(limited.status, 429);
    assert_eq!(limited.body["code"], "SUPPORT_CHAT_RATE_LIMITED");
}

#[test]
fn tickets_lifecycle_auth_idempotency_and_free_fallback_work() {
    let (state, ledger) = make_state(Some(Arc::new(FailingOutbound)));
    let anon = auth_ctx(None);
    let owner = auth_ctx(Some("owner-1"));
    let other = auth_ctx(Some("other-1"));
    let op = auth_ctx(Some("op-1"));

    // Unauthenticated -> 401; non-operator admin -> 403.
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/support/status", None), &anon, None)
            .err()
            .unwrap()
            .status,
        401
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/admin/support/ai-status", None), &owner, None)
            .err()
            .unwrap()
            .status,
        403
    );

    let st = handle(&state, &ledger, &req(HttpMethod::Get, "/api/support/status", None), &owner, None)
        .unwrap()
        .unwrap();
    assert_eq!(st.status, 200);
    assert_no_store(&st);
    assert!(body_json(&st)["ai"]["reason"].is_string());

    let admin_st = handle(&state, &ledger, &req(HttpMethod::Get, "/api/admin/support/ai-status", None), &op, None)
        .unwrap()
        .unwrap();
    assert_eq!(admin_st.status, 200);
    assert_no_store(&admin_st);
    assert_eq!(body_json(&admin_st)["freeChat"]["localFallbackReady"], true);

    // Create AI conversation.
    let created = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/support/conversations",
            Some(json!({ "subject": "저장 및 복구 문의", "mode": "ai" })),
        ),
        &owner,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(created.status, 201);
    assert_no_store(&created);
    let cid = body_json(&created)["conversation"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    // Non-owner -> 404, bad UUID -> 400.
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Get, &format!("/api/support/conversations/{cid}"), None),
            &other,
            None,
        )
        .err()
        .unwrap()
        .status,
        404
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/api/support/conversations/not-a-uuid", None), &owner, None)
            .err()
            .unwrap()
            .status,
        400
    );

    // Send user message with idempotency.
    let mid = random_uuid_v4();
    let send_res = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/support/conversations/{cid}/messages"),
            Some(json!({ "content": "작업 파일이 사라졌어요 복구 방법 알려주세요", "clientMessageId": mid })),
        ),
        &owner,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(send_res.status, 201);
    assert_no_store(&send_res);
    let msgs = body_json(&send_res)["messages"].as_array().unwrap().clone();
    assert!(!msgs.is_empty());
    // Same clientMessageId + same content -> idempotent (no duplicate).
    let dup_ok = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/support/conversations/{cid}/messages"),
            Some(json!({ "content": "작업 파일이 사라졌어요 복구 방법 알려주세요", "clientMessageId": mid })),
        ),
        &owner,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&dup_ok)["messages"].as_array().unwrap().len(), msgs.len());
    // Same clientMessageId + different content -> 409.
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/support/conversations/{cid}/messages"),
                Some(json!({ "content": "다른 내용", "clientMessageId": mid })),
            ),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    // Escalate -> waiting, then retry -> 409 (not ai).
    let esc = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/support/conversations/{cid}/escalate"), None),
        &owner,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&esc)["conversation"]["status"], "waiting");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/support/conversations/{cid}/retry"), None),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    // Admin send sets status open.
    let admin_msg = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/admin/support/conversations/{cid}/messages"),
            Some(json!({ "content": "담당자가 확인했습니다.", "clientMessageId": random_uuid_v4() })),
        ),
        &op,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&admin_msg)["conversation"]["status"], "open");

    // User close -> closed, escalate after closed -> 409, admin status can reopen -> open.
    let closed = handle(
        &state,
        &ledger,
        &req(HttpMethod::Post, &format!("/api/support/conversations/{cid}/close"), None),
        &owner,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&closed)["conversation"]["status"], "closed");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/support/conversations/{cid}/escalate"), None),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        409
    );
    let reopened = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/admin/support/conversations/{cid}/status"),
            Some(json!({ "status": "open" })),
        ),
        &op,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&reopened)["conversation"]["status"], "open");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/admin/support/conversations/{cid}/status"),
                Some(json!({ "status": "waiting" })),
            ),
            &op,
            None,
        )
        .err()
        .unwrap()
        .status,
        400
    );

    // List conversations + strict query check.
    let listed = handle(
        &state,
        &ledger,
        &req(HttpMethod::Get, "/api/admin/support/conversations?status=open&limit=10", None),
        &op,
        None,
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&listed)["total"], 1);
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Get, "/api/support/conversations?ownerId=other-1", None),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        400
    );

    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn tickets_enforce_create_rate_limit_active_lease_and_retry_last_msg_guard() {
    let (state, ledger) = make_state(Some(Arc::new(FailingOutbound)));
    let owner = auth_ctx(Some("owner-1"));

    // 10 conversations allowed per hour; 11th returns 429 SUPPORT_RATE_LIMIT.
    let mut first_id = String::new();
    for idx in 0..10 {
        let res = handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/api/support/conversations",
                Some(json!({ "subject": format!("문의 제목 {idx}"), "mode": "ai" })),
            ),
            &owner,
            None,
        )
        .unwrap()
        .unwrap();
        if idx == 0 {
            first_id = body_json(&res)["conversation"]["id"]
                .as_str()
                .unwrap()
                .to_string();
        }
    }
    let lim = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/support/conversations",
            Some(json!({ "subject": "초과 문의 제목", "mode": "ai" })),
        ),
        &owner,
        None,
    )
    .err()
    .unwrap();
    assert_eq!(lim.status, 429);
    assert_eq!(lim.body["code"], "SUPPORT_RATE_LIMIT");

    // Empty conversation retry -> 409 (last message is not user).
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(HttpMethod::Post, &format!("/api/support/conversations/{first_id}/retry"), None),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    // Active AI lease blocks user send with 409.
    {
        let mut g = ledger.lock().unwrap();
        let c = g.conversations.iter_mut().find(|c| c.id == first_id).unwrap();
        c.ai_lease = Some(random_uuid_v4());
        c.ai_lease_until_ms = Some(unix_timestamp_ms() + 30_000);
    }
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/support/conversations/{first_id}/messages"),
                Some(json!({ "content": "대기 중 메시지", "clientMessageId": random_uuid_v4() })),
            ),
            &owner,
            None,
        )
        .err()
        .unwrap()
        .status,
        409
    );
}

#[test]
fn ai_chat_sessions_are_isolated_by_owner_key_and_budget_reservations_prevent_overshoot() {
    use super::chat_state::ChatEphemeralState;
    use super::PremiumLimits;

    let (state, ledger) = make_state(Some(Arc::new(FailingOutbound)));
    let owner = auth_ctx(Some("owner-1"));
    let other = auth_ctx(Some("other-1"));
    let guest_a = Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 11)));
    let guest_b = Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 22)));

    // Owner creates session and sends an OPFS backup question.
    let s1 = body_json(
        &handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/API/CUSTOMER-SUPPORT/Ai-Chat",
                Some(json!({ "message": "작업 파일 OPFS 로컬 백업 복구가 필요해요", "useFreeAi": false })),
            ),
            &owner,
            guest_a,
        )
        .unwrap()
        .unwrap(),
    );
    let sid = s1["sessionId"].as_str().unwrap().to_string();
    assert_eq!(s1["topicId"], "local-backup-opfs");

    // Cross-actor autofill using owner's sessionId must ignore stored turns (fail closed -> 400).
    let cross_auto = handle(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            "/api/customer-support/ai-chat/autofill-ticket",
            Some(json!({ "sessionId": sid })),
        ),
        &other,
        guest_a,
    )
    .err()
    .unwrap();
    assert_eq!(cross_auto.status, 400);

    // Cross-actor ai-chat with owner's sessionId gets a fresh session and does not inherit topic or mutate owner's turns.
    let cross_chat = body_json(
        &handle(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                "/api/customer-support/ai-chat",
                Some(json!({ "sessionId": sid, "message": "그래도 안 돼요", "useFreeAi": false })),
            ),
            &other,
            guest_b,
        )
        .unwrap()
        .unwrap(),
    );
    assert_ne!(cross_chat["sessionId"].as_str().unwrap(), sid);
    assert_eq!(cross_chat["topicId"], "general");
    assert_eq!(ledger.lock().unwrap().chat.sessions[&sid].turns.len(), 2);

    // Suspended operator is rejected (L1), and mixed-case static paths work (L3).
    state.storage.soft_delete_user("op-1", "2026-06-01T00:00:00Z").expect("deactivate op");
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/API/ADMIN/SUPPORT/Ai-Status", None), &auth_ctx(Some("op-1")), None)
            .err()
            .unwrap()
            .status,
        403
    );
    assert_eq!(
        handle(&state, &ledger, &req(HttpMethod::Get, "/API/SUPPORT/Status", None), &owner, None)
            .unwrap()
            .unwrap()
            .status,
        200
    );

    // Concurrent Claude budget reservations cannot overshoot caps, and release frees the slot (M3).
    let mut chat = ChatEphemeralState::default();
    let limits = PremiumLimits {
        user_daily_requests: 1,
        global_daily_requests: 2,
        global_daily_tokens: 1_000,
        user_monthly_requests: 5,
        global_monthly_requests: 5,
        global_monthly_tokens: 5_000,
    };
    let now = unix_timestamp_ms();
    let r1 = chat.reserve_claude_budget("user:a", &limits, 450, now).expect("slot 1");
    assert!(chat.reserve_claude_budget("user:a", &limits, 450, now).is_none());
    chat.release_claude_budget(r1);
    let r2 = chat.reserve_claude_budget("user:a", &limits, 450, now).expect("re-acquired");
    chat.finalize_claude_budget(r2, 800);
    assert!(chat.reserve_claude_budget("user:b", &limits, 450, now).is_none());

    // L2: concurrent free-fallback call after assistant reply must not append a duplicate.
    let created = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Post, "/api/support/conversations", Some(json!({ "subject": "중복 방지 문의", "mode": "ai" }))), &owner, None).unwrap().unwrap(),
    );
    let cid = created["conversation"]["id"].as_str().unwrap().to_string();
    let sent = body_json(
        &handle(&state, &ledger, &req(HttpMethod::Post, &format!("/api/support/conversations/{cid}/messages"), Some(json!({ "content": "작업 파일 복구가 필요해요", "clientMessageId": random_uuid_v4() }))), &owner, None).unwrap().unwrap(),
    );
    let count_after_first = sent["messages"].as_array().unwrap().len();
    let second = super::tickets_ai::answer_conversation(&state, &ledger, &cid, "owner-1").unwrap();
    assert_eq!(second["messages"].as_array().unwrap().len(), count_after_first);
}
