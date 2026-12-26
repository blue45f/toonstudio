#![forbid(unsafe_code)]
//! `membership_wallet` 26개 라우트 · 원장 불변식 · 캐시 · 유료화 이중 게이트 · RBAC 종합 단위 테스트.

use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::billing_and_quotas::execute_credit_pack_purchase_in_ledger;
use super::wallet_ledger::GrantLotInput;
use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::creator_studio_store::{SharedAssetRecord, WorkRecord};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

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
            created_at: "2026-01-15T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
}

fn setup_state() -> (CoreState, Mutex<MembershipWalletLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "member-1", "user");
    seed_user(&storage, "seller-1", "user");
    seed_user(&storage, "assist-1", "user");
    seed_user(&storage, "op-1", "operator");
    seed_user(&storage, "admin-1", "admin");
    let state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        storage,
        "in-memory",
    );
    (state, Mutex::new(MembershipWalletLedger::default()))
}

fn anon_ctx() -> RequestContext {
    RequestContext { request_id: "req-test".into(), auth_user: None, auth_source: None }
}

fn user_ctx(id: &str) -> RequestContext {
    RequestContext {
        request_id: "req-test".into(),
        auth_user: Some(VerifiedSession {
            user_id: id.into(),
            session_version: 1,
            expires_at_ms: 9_999_999_999_999,
        }),
        auth_source: None,
    }
}

fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let raw_body = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.into(),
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

fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("valid json")
}

fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

#[test]
fn route_boundary_never_shadows_operations_and_caches_public_catalogs() {
    assert!(!matches_path("/api/membership/operations"));
    assert!(!matches_path("/api/membership/operations/overview"));
    assert!(!matches_path("/api/membership/operations/notices/n1/seen"));
    assert!(!matches_path("/api/admin/membership/operations"));
    assert!(!matches_path("/api/admin/membership/operations/policy-history"));
    assert!(!matches_path("/api/memberships"));
    assert!(matches_path("/api/membership/catalog"));
    assert!(matches_path("/api/membership/growth-milestones"));
    assert!(matches_path("/api/membership/decorations/catalog"));
    assert!(matches_path("/api/admin/membership/paid-operations"));

    let anon = anon_ctx();
    let member = user_ctx("member-1");

    // 1. decorations/catalog: anonymous gets public shared cache; credentialed returns None from stateless fast-path (proxied in mixed mode).
    let dec_anon = handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", vec![], None),
        &anon,
    )
    .expect("stateless decorations");
    assert_eq!(dec_anon.status, 200);
    assert_eq!(header_val(&dec_anon, "Cache-Control"), Some(PUBLIC_SHARED_CACHE_CONTROL));
    assert_eq!(body_json(&dec_anon).as_array().unwrap().len(), 3);

    assert!(handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", vec![("cookie", "s=1")], None),
        &anon,
    )
    .is_none());
    assert!(handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", vec![], None),
        &member,
    )
    .is_none());
    let (dec_state, dec_ledger) = setup_state();
    let dec_standalone_auth = handle(
        &dec_state,
        &dec_ledger,
        &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", vec![("cookie", "s=1")], None),
        &member,
    )
    .unwrap()
    .expect("standalone auth decorations");
    assert_eq!(dec_standalone_auth.status, 200);
    assert_eq!(
        header_val(&dec_standalone_auth, "Cache-Control"),
        Some(PRIVATE_NO_STORE_CACHE_CONTROL)
    );

    // 2. growth-milestones & catalog: anonymous hits stateless fast-path with public shared cache; auth returns None.
    let gm_anon = handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/growth-milestones", vec![], None),
        &anon,
    )
    .expect("stateless growth milestones");
    assert_eq!(header_val(&gm_anon, "Cache-Control"), Some(PUBLIC_SHARED_CACHE_CONTROL));
    assert_eq!(body_json(&gm_anon)["authenticated"], json!(false));
    assert!(handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/growth-milestones", vec![], None),
        &member,
    )
    .is_none());
    assert!(handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/growth-milestones", vec![("authorization", "Bearer x")], None),
        &anon,
    )
    .is_none());

    let cat_anon = handle_public_stateless_catalog(
        &make_req(HttpMethod::Head, "/api/membership/catalog", vec![], None),
        &anon,
    )
    .expect("stateless catalog");
    assert_eq!(header_val(&cat_anon, "Cache-Control"), Some(PUBLIC_SHARED_CACHE_CONTROL));
    assert!(handle_public_stateless_catalog(
        &make_req(HttpMethod::Get, "/api/membership/catalog", vec![("x-user-id", "u1")], None),
        &anon,
    )
    .is_none());
}

#[test]
fn ledger_valid_serde_kst_bounds_and_lot_priority_expiry_rules() {
    let mut ledger = MembershipWalletLedger::default();
    assert!(!ledger.paid_operations_enabled);
    assert!(ledger.valid());
    assert_eq!(MembershipWalletLedger::NAME, "membership_wallet");

    let t_before = parse_iso8601_ms("2026-09-20T14:59:59.000Z").unwrap() as u64;
    let (day_key, d_start, d_end) = kst_day_bounds(t_before);
    assert_eq!(day_key, "2026-09-20");
    assert_eq!(format_iso8601_utc(d_start), "2026-09-19T15:00:00.000Z");
    assert_eq!(format_iso8601_utc(d_end), "2026-09-20T15:00:00.000Z");
    let (cycle, m_start, m_end) = kst_month_bounds(parse_iso8601_ms("2026-12-05T00:00:00.000Z").unwrap() as u64);
    assert_eq!(cycle, "2026-12");
    assert_eq!(format_iso8601_utc(m_start), "2026-11-30T15:00:00.000Z");
    assert_eq!(format_iso8601_utc(m_end), "2026-12-31T15:00:00.000Z");
    assert_eq!(
        format_iso8601_utc(add_utc_months_ms(parse_iso8601_ms("2026-01-31T00:00:00.000Z").unwrap() as u64, 6)),
        "2026-07-31T00:00:00.000Z"
    );

    assert_eq!(source_priority("promotion"), 10);
    assert_eq!(source_priority("refund"), 15);
    assert_eq!(source_priority("activity:referral.invitee"), 20);
    assert_eq!(source_priority("membership"), 30);
    assert_eq!(source_priority("admin"), 40);
    assert_eq!(source_priority("marketplace"), 100);
    assert_eq!(source_priority("purchase"), 900);

    let now = 1_760_000_000_000_u64;
    // Grant lots in reverse priority order to verify spend_priority ASC, expires_at ASC NULLS LAST, created_at ASC
    ledger.grant_lot(GrantLotInput { user_id: "u1", asset: "studio_credit", amount: 100, source: "purchase", source_key: "p1", source_ref: None, expires_at_ms: None, reason: "buy", metadata: json!({}), entry_type: None }, now);
    ledger.grant_lot(GrantLotInput { user_id: "u1", asset: "studio_credit", amount: 30, source: "activity:post", source_key: "a1", source_ref: None, expires_at_ms: Some(now + 20 * DAY_MS), reason: "act", metadata: json!({}), entry_type: None }, now);
    ledger.grant_lot(GrantLotInput { user_id: "u1", asset: "studio_credit", amount: 20, source: "promotion", source_key: "pr-late", source_ref: None, expires_at_ms: Some(now + 10 * DAY_MS), reason: "promo2", metadata: json!({}), entry_type: None }, now);
    ledger.grant_lot(GrantLotInput { user_id: "u1", asset: "studio_credit", amount: 20, source: "promotion", source_key: "pr-early", source_ref: None, expires_at_ms: Some(now + 5 * DAY_MS), reason: "promo1", metadata: json!({}), entry_type: None }, now);
    // Expiring within 10min TTL -> must not be allocatable
    ledger.grant_lot(GrantLotInput { user_id: "u1", asset: "studio_credit", amount: 50, source: "event", source_key: "ev-soon", source_ref: None, expires_at_ms: Some(now + 300_000), reason: "soon", metadata: json!({}), entry_type: None }, now);

    // Give pro plan so daily limit allows 55C
    ledger.membership_grants.push(MembershipGrantRecord {
        id: "g-pro".into(), user_id: "u1".into(), plan_id: "pro".into(), source: "admin".into(),
        grant_key: "admin:g1".into(), source_ref: None, status: "active".into(),
        starts_at_ms: now - 1_000, ends_at_ms: Some(now + 30 * DAY_MS), auto_renew: false, created_by: None, updated_at_ms: now,
    });
    let res = ledger
        .reserve_studio_credits("u1", None, "market.purchase", 55, "idem-prio", json!({}), now)
        .expect("reserve");
    let settled = ledger.settle_reservation(&res.id, None, "captured", now).expect("capture");
    assert_eq!(settled.status, "captured");
    let lot_rem = |l: &MembershipWalletLedger, key: &str| {
        l.lots.iter().find(|x| x.source_key == key).unwrap().remaining_amount
    };
    assert_eq!(lot_rem(&ledger, "ev-soon"), 50); // skipped due to TTL
    assert_eq!(lot_rem(&ledger, "pr-early"), 0); // drained first (prio 10, +5d)
    assert_eq!(lot_rem(&ledger, "pr-late"), 0);  // drained second (prio 10, +10d)
    assert_eq!(lot_rem(&ledger, "a1"), 15);      // drained 15 of 30 (prio 20)
    assert_eq!(lot_rem(&ledger, "p1"), 100);     // untouched (prio 900)

    // Test reservation expiration release + lot expiration cleanup
    let res2 = ledger
        .reserve_studio_credits("u1", None, "ai.text.generate", 1, "idem-exp", json!({}), now)
        .expect("reserve2");
    assert_eq!(res2.expires_at_ms, now + RESERVATION_TTL_MS);
    ledger.release_expired_reservations("u1", now + RESERVATION_TTL_MS);
    assert_eq!(ledger.reservations.iter().find(|r| r.id == res2.id).unwrap().status, "released");
    ledger.expire_available_lots("u1", now + 400_000);
    assert_eq!(lot_rem(&ledger, "ev-soon"), 0);

    let encoded = serde_json::to_value(&ledger).expect("serialize");
    let decoded: MembershipWalletLedger = serde_json::from_value(encoded).expect("deserialize");
    assert_eq!(decoded, ledger);
    assert!(decoded.valid());
}

#[test]
fn fortune_use_reports_result_and_grants_only_authenticated_server_reward() {
    let (state, _) = setup_state();
    let member = user_ctx("member-1");
    let anon = anon_ctx();
    let request = make_req(
        HttpMethod::Post,
        "/api/fortune/used",
        vec![],
        Some(json!({"mode":"today"})),
    );
    let fortune = |req: &HttpRequest, ctx: &RequestContext| {
        crate::routes::fortune::handle(&state, &state.fortune_snapshot, req, ctx)
            .unwrap()
            .unwrap()
    };
    assert_eq!(body_json(&fortune(&request, &anon)), json!({"ok":true}));
    assert!(state.membership_wallet.lock().unwrap().lots.is_empty());
    let response = fortune(&request, &member);
    assert_eq!(body_json(&response), json!({"ok":true}));
    let tarot = make_req(
        HttpMethod::Post,
        "/api/fortune/tarot",
        vec![],
        Some(json!({"characterId":"ara"})),
    );
    assert_eq!(
        body_json(&fortune(&tarot, &user_ctx("seller-1")))["spread"],
        "one"
    );
    let prescription = make_req(
        HttpMethod::Post,
        "/api/fortune/prescription",
        vec![],
        Some(json!({"characterId":"ara","query":"기분 전환"})),
    );
    assert_eq!(
        body_json(&fortune(&prescription, &user_ctx("assist-1")))["query"],
        "기분 전환"
    );
    let incorrect = make_req(
        HttpMethod::Post,
        "/api/fortune/used",
        vec![],
        Some(json!({"mode":"bad"})),
    );
    assert_eq!(
        crate::routes::fortune::handle(
            &state,
            &state.fortune_snapshot,
            &incorrect,
            &user_ctx("admin-1")
        )
        .err()
        .unwrap()
        .status,
        400
    );
    let spoof = make_req(
        HttpMethod::Post,
        "/api/membership/activity/claim",
        vec![],
        Some(json!({"activity":"fortune.used","sourceRef":"attempt"})),
    );
    assert_eq!(
        handle(&state, &state.membership_wallet, &spoof, &user_ctx("op-1"))
            .err()
            .unwrap()
            .status,
        403
    );
    let wallet = state.membership_wallet.lock().unwrap();
    let lots: Vec<_> = wallet
        .lots
        .iter()
        .filter(|lot| lot.source == "activity:fortune.used")
        .collect();
    assert_eq!(lots.len(), 3);
    for (id, mode) in [
        ("member-1", "today"),
        ("seller-1", "tarot"),
        ("assist-1", "prescription"),
    ] {
        assert!(lots.iter().any(|lot| lot.user_id == id
            && lot.granted_amount == 2
            && lot.asset == "reward_point"
            && lot.metadata["mode"] == mode));
    }
    assert!(wallet.valid());
}

#[test]
fn fortune_server_reward_obeys_existing_cooldown_daily_cap_and_restricted_policy() {
    let (state, _) = setup_state();
    let member = user_ctx("member-1");
    let restricted = user_ctx("seller-1");
    let now = 1_785_459_600_000;
    let (_, start, end) = kst_day_bounds(now);
    let now = start + 3_600_000;
    state
        .membership_wallet
        .lock()
        .unwrap()
        .member_levels
        .insert(
            "seller-1".into(),
            MemberLevelRecord {
                user_id: "seller-1".into(),
                creator_level: "new".into(),
                trust_level: "restricted".into(),
                seller_level: "none".into(),
                trust_score: 0,
                updated_by: None,
                updated_at_ms: now,
            },
        );
    for elapsed in [0, 1_000, 60_000, 120_000, 180_000] {
        grant_fortune_use(&state, &member, "today", now + elapsed).unwrap();
    }
    grant_fortune_use(&state, &restricted, "tarot", now).unwrap();
    grant_fortune_use(&state, &member, "zodiac", end).unwrap();
    let wallet = state.membership_wallet.lock().unwrap();
    let lots: Vec<_> = wallet
        .lots
        .iter()
        .filter(|lot| lot.source == "activity:fortune.used")
        .collect();
    assert_eq!(lots.len(), 4);
    assert_eq!(lots.iter().filter(|lot| lot.created_at_ms < end).count(), 3);
    assert!(lots
        .iter()
        .all(|lot| lot.user_id == "member-1" && lot.granted_amount == 2));
    assert!(wallet.valid());
}

#[test]
fn overview_entitlements_growth_milestones_and_activity_claim_flows() {
    let (state, ledger) = setup_state();
    let member = user_ctx("member-1");
    let anon = anon_ctx();

    // Unauthenticated overview/entitlements/claim -> 403
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/overview", vec![], None), &anon).err().unwrap().status, 403);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/entitlements", vec![], None), &anon).err().unwrap().status, 403);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({}))), &anon).err().unwrap().status, 403);

    // Seed published work + episode + asset in creator_studio for growth-milestones
    {
        let mut cs = state.creator_studio.inner.write().unwrap();
        cs.works.insert("w1".into(), WorkRecord {
            id: "w1".into(), author_id: "member-1".into(), series_id: Some("s1".into()), title: "작품".into(),
            synopsis: String::new(), format: "webtoon".into(), status: "published".into(), visibility: "public".into(),
            tags: vec![], content: json!({}), likes: Default::default(), bookmarks: Default::default(),
            current_revision: 1, scheduled_publish_at: None, created_at: "2026-01-01T00:00:00.000Z".into(), updated_at: "2026-01-01T00:00:00.000Z".into(),
        });
        cs.assets.insert("a1".into(), SharedAssetRecord {
            id: "a1".into(), author_id: "member-1".into(), name: "브러시".into(), category: "brush".into(),
            tags: vec![], content: json!({}), moderation_status: "approved".into(), uses_count: 0, reports_count: 0, created_at: "2026-01-01T00:00:00.000Z".into(),
        });
    }
    let gm_res = handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/growth-milestones", vec![], None), &member).unwrap().unwrap();
    assert_eq!(gm_res.status, 200);
    assert_eq!(header_val(&gm_res, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
    let gm = body_json(&gm_res);
    assert_eq!(gm["authenticated"], json!(true));
    assert_eq!(gm["counts"]["publishedWorkCount"], json!(1));
    assert_eq!(gm["counts"]["publishedEpisodeCount"], json!(1));
    assert_eq!(gm["counts"]["marketListingCount"], json!(1));

    // Overview grants Free monthly included 500C
    let ov_res = handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/overview", vec![], None), &member).unwrap().unwrap();
    let ov = body_json(&ov_res);
    assert_eq!(ov["membership"]["planId"], json!("free"));
    assert_eq!(ov["wallet"]["studioCredits"]["available"], json!(500));
    assert_eq!(ov["creditCycle"]["dailyLimit"], json!(150));

    let ent_res = handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/entitlements", vec![], None), &member).unwrap().unwrap();
    assert_eq!(body_json(&ent_res)["planId"], json!("free"));

    // Activity claim: server-only activity blocked with 403
    let err_srv = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({
        "activity": "creator.work.created", "sourceRef": "w-1"
    }))), &member).err().unwrap();
    assert_eq!(err_srv.status, 403);

    // playground.used succeeds & sanitizes metadata
    let claim_ok = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({
        "activity": "playground.used", "sourceRef": "ref-1",
        "metadata": { "gameId": "sketch-sprint", "nested": { "bad": 1 }, "long": "x".repeat(300) }
    }))), &member).unwrap().unwrap();
    assert_eq!(claim_ok.status, 201);
    assert_eq!(body_json(&claim_ok)["granted"], json!(true));
    assert_eq!(body_json(&claim_ok)["points"], json!(3));

    // Idempotent duplicate sourceRef
    let claim_dup = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({
        "activity": "playground.used", "sourceRef": "ref-1"
    }))), &member).unwrap().unwrap();
    assert_eq!(body_json(&claim_dup)["idempotent"], json!(true));

    // Cooldown on second distinct sourceRef right away
    let claim_cd = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({
        "activity": "playground.used", "sourceRef": "ref-2"
    }))), &member).unwrap().unwrap();
    assert_eq!(body_json(&claim_cd)["cooldown"], json!(true));

    // Restricted trustLevel checked BEFORE sourceRef
    ledger.lock().unwrap().member_levels.get_mut("member-1").unwrap().trust_level = "restricted".into();
    let claim_res = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/activity/claim", vec![], Some(json!({
        "activity": "playground.used"
    }))), &member).unwrap().unwrap();
    assert_eq!(claim_res.status, 201);
    assert_eq!(body_json(&claim_res)["restricted"], json!(true));
}

#[test]
fn admin_rbac_case_sensitive_policy_memberships_adjustments_and_levels() {
    let (state, ledger) = setup_state();
    let member = user_ctx("member-1");
    let operator = user_ctx("op-1");
    let admin = user_ctx("admin-1");

    // Non-staff blocked on admin read
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/admin/membership/policy", vec![], None), &member).err().unwrap().status, 403);
    // Operator allowed on admin read
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/admin/membership/policy", vec![], None), &operator).unwrap().unwrap().status, 200);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/admin/membership/paid-operations", vec![], None), &operator).unwrap().unwrap().status, 200);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/admin/membership/users/member-1", vec![], None), &operator).unwrap().unwrap().status, 200);

    // Operator rejected on admin mutation with exact high-risk error body
    let op_mut = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/paid-operations", vec![], Some(json!({ "enabled": true }))), &operator).err().unwrap();
    assert_eq!(op_mut.status, 403);
    assert_eq!(op_mut.body, json!({ "error": "이 고위험 변경은 관리자만 실행할 수 있어요." }));

    // Admin sets camelCase credit policy key (preserved verbatim from req.path!) & plan override
    let pol_res = handle(&state, &ledger, &make_req(
        HttpMethod::Post,
        "/api/admin/membership/policy/credit:ai.image.removeBackground",
        vec![],
        Some(json!({ "value": { "baseCredits": 5, "minimumCredits": 5, "maximumCredits": 10 }, "active": true })),
    ), &admin).unwrap().unwrap();
    assert_eq!(pol_res.status, 201);
    assert_eq!(body_json(&pol_res)["key"], json!("credit:ai.image.removeBackground"));

    let plan_pol = handle(&state, &ledger, &make_req(
        HttpMethod::Post,
        "/api/admin/membership/policy/plan:free",
        vec![],
        Some(json!({ "value": { "entitlements": { "credit.dailyLimit": 222 } }, "active": true })),
    ), &admin).unwrap().unwrap();
    assert_eq!(plan_pol.status, 201);
    let cat = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/catalog", vec![], None), &anon_ctx()).unwrap().unwrap());
    assert_eq!(cat["plans"][0]["entitlements"]["credit.dailyLimit"], json!(222));

    // Paid operations toggle validation + reflection
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/paid-operations", vec![], Some(json!({ "enabled": "yes" }))), &admin).err().unwrap().status, 400);
    let po_on = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/paid-operations", vec![], Some(json!({ "enabled": true }))), &admin).unwrap().unwrap();
    assert_eq!(po_on.status, 201);
    assert_eq!(body_json(&po_on)["paidOperationsEnabled"], json!(true));

    // Admin wallet adjustment: positive grant, negative debit, insufficient 409
    let adj_pos = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/wallet-adjustments", vec![], Some(json!({
        "asset": "reward_point", "units": 50, "requestKey": "adj-1", "reason": "이벤트 보너스"
    }))), &admin).unwrap().unwrap();
    assert_eq!(adj_pos.status, 201);
    assert_eq!(body_json(&adj_pos)["amount"], json!(50));

    let adj_neg = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/wallet-adjustments", vec![], Some(json!({
        "asset": "reward_point", "delta": -20, "requestKey": "adj-2"
    }))), &admin).unwrap().unwrap();
    assert_eq!(body_json(&adj_neg)["adjusted"], json!(true));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/wallet-adjustments", vec![], Some(json!({
        "asset": "reward_point", "delta": -999, "requestKey": "adj-3"
    }))), &admin).err().unwrap().status, 409);

    // Admin apply membership + eager creditTopUp + revoke + 404 on second revoke
    let mem_res = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/memberships", vec![], Some(json!({
        "planId": "pro", "durationDays": 30, "requestKey": "mem-1"
    }))), &admin).unwrap().unwrap();
    let mem_body = body_json(&mem_res);
    assert_eq!(mem_body["applied"], json!(true));
    assert_eq!(mem_body["creditTopUp"]["toppedUp"], json!(true));
    assert_eq!(mem_body["creditTopUp"]["monthlyIncluded"], json!(5_000));
    let mid = mem_body["id"].as_str().unwrap();

    let rev = handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/admin/membership/users/member-1/memberships/{mid}/revoke"), vec![], Some(json!({}))), &admin).unwrap().unwrap();
    assert_eq!(body_json(&rev)["revoked"], json!(true));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/admin/membership/users/member-1/memberships/{mid}/revoke"), vec![], Some(json!({}))), &admin).err().unwrap().status, 404);

    // Admin update levels
    let lvl = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/levels", vec![], Some(json!({
        "creatorLevel": "partner", "trustLevel": "trusted", "sellerLevel": "verified", "trustScore": 850
    }))), &admin).unwrap().unwrap();
    assert_eq!(lvl.status, 201);
    assert_eq!(body_json(&lvl)["trustScore"], json!(850));
}

#[test]
fn billing_mode_waitlist_referral_credit_pack_and_team_quotas() {
    let (state, ledger) = setup_state();
    let member = user_ctx("member-1");
    let assist = user_ctx("assist-1");
    let seller = user_ctx("seller-1");
    let admin = user_ctx("admin-1");

    // 15. billing-mode default OFF
    let bm = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/billing-mode", vec![], None), &anon_ctx()).unwrap().unwrap());
    assert_eq!(bm["paidOperationsEnabled"], json!(false));
    assert_eq!(bm["mode"], json!("free-activity-beta"));
    assert_eq!(bm["creditPurchasesEnabled"], json!(false));
    assert_eq!(bm["krwPerCredit"], json!(10));
    assert_eq!(bm["activityRewardExpiryDays"], json!(90));
    assert_eq!(bm["monthlyActivityCreditPoolCap"], json!(50_000));

    // 16. waitlist-intent
    let wl = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/waitlist-intent", vec![], Some(json!({
        "targetType": "plan", "targetId": "team"
    }))), &member).unwrap().unwrap());
    assert_eq!(wl["chargedKrw"], json!(0));
    assert_eq!(wl["alreadyRegistered"], json!(false));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/waitlist-intent", vec![], Some(json!({
        "targetType": "plan", "targetId": "free"
    }))), &member).err().unwrap().status, 400);

    // 17. referral-claim (strip TS-, self 400, dup 409, pool cap 409)
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/referral-claim", vec![], Some(json!({ "inviterCode": "TS-member-1" }))), &member).err().unwrap().status, 400);
    let ref_ok = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/referral-claim", vec![], Some(json!({ "inviterCode": "TS-seller-1" }))), &member).unwrap().unwrap());
    assert_eq!(ref_ok["inviterUserId"], json!("seller-1"));
    assert_eq!(ref_ok["inviteeCredits"], json!(100));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/referral-claim", vec![], Some(json!({ "inviterCode": "TS-seller-1" }))), &member).err().unwrap().status, 409);

    // Monthly pool cap 50,000 blocks another user's referral claim
    {
        let mut d = ledger.lock().unwrap();
        let now = unix_timestamp_ms();
        d.grant_lot(GrantLotInput { user_id: "seller-1", asset: "studio_credit", amount: 49_700, source: "activity:seed", source_key: "pool-fill", source_ref: None, expires_at_ms: None, reason: "fill", metadata: json!({}), entry_type: None }, now);
    }
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/referral-claim", vec![], Some(json!({ "inviterCode": "TS-seller-1" }))), &assist).err().unwrap().status, 409);

    // 18. credit-packs/purchase gates + confirmation check
    let login_err = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/credit-packs/purchase", vec![], Some(json!({ "packId": "credit-pack-100", "requestId": "r1" }))), &anon_ctx()).err().unwrap();
    assert_eq!((login_err.status, login_err.body["code"].as_str()), (403, Some("credit_purchase_login_required")));
    let master_err = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/credit-packs/purchase", vec![], Some(json!({ "packId": "credit-pack-100", "requestId": "r1" }))), &member).err().unwrap();
    assert_eq!((master_err.status, master_err.body["code"].as_str()), (403, Some("PAID_OPERATIONS_DISABLED")));

    handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/paid-operations", vec![], Some(json!({ "enabled": true }))), &admin).unwrap().unwrap();
    let legacy_err = handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/credit-packs/purchase", vec![], Some(json!({ "packId": "credit-pack-100", "requestId": "r1" }))), &member).err().unwrap();
    assert_eq!((legacy_err.status, legacy_err.body["code"].as_str()), (403, Some("credit_purchase_disabled")));
    {
        let mut d = ledger.lock().unwrap();
        let unconf = execute_credit_pack_purchase_in_ledger(&mut d, "member-1", json!({ "packId": "credit-pack-100", "requestId": "r-on-1" }).as_object().unwrap(), true, unix_timestamp_ms()).err().unwrap();
        assert_eq!((unconf.status, unconf.body["code"].as_str()), (409, Some("credit_purchase_payment_unconfirmed")));
        let bought = execute_credit_pack_purchase_in_ledger(&mut d, "member-1", json!({ "packId": "credit-pack-100", "requestId": "r-on-2", "paymentConfirmationId": "pg-ok-1" }).as_object().unwrap(), true, unix_timestamp_ms()).unwrap();
        assert_eq!(bought["granted"], json!(true));
        assert_eq!(bought["expiresAt"], Value::Null);
    }

    // 19-22. team-quotas lifecycle
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/team-quotas/allocate", vec![], Some(json!({ "assistantUserId": "member-1", "limitCredits": 100 }))), &member).err().unwrap().status, 400);
    let alloc = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/team-quotas/allocate", vec![], Some(json!({
        "workspaceId": "ep-1", "assistantUserId": "assist-1", "limitCredits": 300
    }))), &member).unwrap().unwrap());
    let aid = alloc["allocationId"].as_str().unwrap();
    let list = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/team-quotas", vec![], None), &assist).unwrap().unwrap());
    assert_eq!(list["items"].as_array().unwrap().len(), 1);

    let spent = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/spend"), vec![], Some(json!({ "amountCredits": 120 }))), &assist).unwrap().unwrap());
    assert_eq!(spent["remainingCredits"], json!(180));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/team-quotas/missing/spend", vec![], Some(json!({ "amountCredits": 10 }))), &assist).err().unwrap().status, 400);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/spend"), vec![], Some(json!({ "amountCredits": 10 }))), &seller).err().unwrap().status, 403);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/spend"), vec![], Some(json!({ "amountCredits": 200 }))), &assist).err().unwrap().status, 403);

    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/revoke"), vec![], None), &assist).err().unwrap().status, 403);
    let rev1 = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/revoke"), vec![], None), &member).unwrap().unwrap());
    assert_eq!(rev1["releasedCredits"], json!(180));
    let rev2 = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/revoke"), vec![], None), &member).unwrap().unwrap());
    assert_eq!(rev2["releasedCredits"], json!(0));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, &format!("/api/membership/team-quotas/{aid}/spend"), vec![], Some(json!({ "amountCredits": 1 }))), &assist).err().unwrap().status, 403);
}

#[test]
fn paid_gates_spend_marketplace_checkout_and_decorations_flows() {
    let (state, ledger) = setup_state();
    let buyer = user_ctx("member-1");
    let seller = user_ctx("seller-1");
    let admin = user_ctx("admin-1");
    let anon = anon_ctx();

    // Double fail-closed PAID_OPERATIONS_DISABLED BEFORE auth/body on routes 23, 24, 26
    for path in [
        "/api/membership/wallet/spend",
        "/api/membership/marketplace/credit-payment",
        "/api/membership/decorations/credit-purchase",
    ] {
        let err = handle(&state, &ledger, &make_req(HttpMethod::Post, path, vec![], None), &anon).err().unwrap();
        assert_eq!((err.status, err.body["code"].as_str()), (403, Some(PAID_OPERATIONS_DISABLED)), "{path}");
    }

    // Turn paid operations ON & grant Pro plan to buyer so daily limit is 1,500C
    handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/paid-operations", vec![], Some(json!({ "enabled": true }))), &admin).unwrap().unwrap();
    handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/admin/membership/users/member-1/memberships", vec![], Some(json!({
        "planId": "pro", "durationDays": 30, "requestKey": "pro-buyer"
    }))), &admin).unwrap().unwrap();

    // Missing auth error codes once gate is ON
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({}))), &anon).err().unwrap().body["code"], json!("spend_login_required"));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/decorations/credit-purchase", vec![], Some(json!({}))), &anon).err().unwrap().body["code"], json!("decoration_login_required"));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({}))), &anon).err().unwrap().status, 403);

    // 23. wallet/spend: rejects market.purchase, price mismatch, succeeds + idempotent, rejects released reuse
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({ "resourceId": "market.purchase", "pointPrice": 1, "requestId": "s0" }))), &buyer).err().unwrap().body["code"], json!("spend_resource_not_priced"));
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({ "resourceId": "ai.text.generate", "pointPrice": 99, "requestId": "s1" }))), &buyer).err().unwrap().body["code"], json!("spend_price_mismatch"));

    let sp1 = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({ "resourceId": "ai.image.removeBackground", "pointPrice": 2, "requestId": "s-ok-1" }))), &buyer).unwrap().unwrap());
    let sp1_dup = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({ "resourceId": "ai.image.removeBackground", "pointPrice": 2, "requestId": "s-ok-1" }))), &buyer).unwrap().unwrap());
    assert_eq!(sp1["spendEventId"], sp1_dup["spendEventId"]);
    assert_eq!(sp1["balance"]["available"], json!(4_998));
    assert_eq!(sp1_dup["balance"]["available"], json!(4_998));

    // Seed released reservation to test 409 reuse
    {
        let mut d = ledger.lock().unwrap();
        let now = unix_timestamp_ms();
        let r = d.reserve_studio_credits("member-1", None, "ai.text.generate", 1, "s-rel", json!({}), now).unwrap();
        d.settle_reservation(&r.id, Some(0), "released", now).unwrap();
    }
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/wallet/spend", vec![], Some(json!({ "resourceId": "ai.text.generate", "pointPrice": 1, "requestId": "s-rel" }))), &buyer).err().unwrap().body["code"], json!("spend_request_reused_after_release"));

    // 24. marketplace/credit-payment: server-authoritative price & seller (spoofed body ignored!), 20% fee split
    {
        let mut d = ledger.lock().unwrap();
        d.market_releases.insert("rel-paid".into(), MarketReleaseRecord {
            release_id: "rel-paid".into(), publisher_id: "seller-1".into(), package_id: "pack-1".into(),
            product_id: "seller-1/pack-1".into(), product_name: "유료 팩".into(), price_krw: 1_000,
            operation_mode: "paid".into(), active_head: true, hidden_or_delisted: false,
        });
        d.market_releases.insert("rel-free".into(), MarketReleaseRecord {
            release_id: "rel-free".into(), publisher_id: "seller-1".into(), package_id: "pack-free".into(),
            product_id: "seller-1/pack-free".into(), product_name: "무료 팩".into(), price_krw: 0,
            operation_mode: "free".into(), active_head: true, hidden_or_delisted: false,
        });
    }
    // Self-purchase blocked (400)
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-paid", "requestId": "mk-self" }))), &seller).err().unwrap().body["code"], json!("marketplace_self_purchase"));
    // Free item blocked (400)
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-free", "requestId": "mk-free" }))), &buyer).err().unwrap().body["code"], json!("marketplace_free_item"));
    // Paid item: spoofed priceCredits=1 and sellerId="attacker" in body are IGNORED!
    let mk_ok = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({
        "releaseId": "rel-paid", "requestId": "mk-ok-1", "priceCredits": 1, "sellerId": "attacker"
    }))), &buyer).unwrap().unwrap());
    assert_eq!(mk_ok["priceCredits"], json!(100));
    assert_eq!(mk_ok["platformFeeCredits"], json!(20));
    assert_eq!(mk_ok["sellerCredits"], json!(80));
    assert_eq!(mk_ok["sellerId"], json!("seller-1"));
    assert_eq!(mk_ok["entitled"], json!(true));
    assert_eq!(ledger.lock().unwrap().balance_json("seller-1", "studio_credit", unix_timestamp_ms())["available"], json!(80));
    // Already entitled blocked (409)
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-paid", "requestId": "mk-ok-2" }))), &buyer).err().unwrap().body["code"], json!("marketplace_already_entitled"));

    // Non-head release (409) & hidden release (404) & captured replay ambiguity (409)
    {
        let mut d = ledger.lock().unwrap();
        d.market_releases.insert("rel-old".into(), MarketReleaseRecord {
            release_id: "rel-old".into(), publisher_id: "seller-1".into(), package_id: "pack-2".into(),
            product_id: "seller-1/pack-2".into(), product_name: "구버전".into(), price_krw: 500,
            operation_mode: "paid".into(), active_head: false, hidden_or_delisted: false,
        });
        d.market_releases.insert("rel-hidden".into(), MarketReleaseRecord {
            release_id: "rel-hidden".into(), publisher_id: "seller-1".into(), package_id: "pack-3".into(),
            product_id: "seller-1/pack-3".into(), product_name: "숨김".into(), price_krw: 500,
            operation_mode: "paid".into(), active_head: true, hidden_or_delisted: true,
        });
        d.market_releases.insert("rel-second".into(), MarketReleaseRecord {
            release_id: "rel-second".into(), publisher_id: "seller-1".into(), package_id: "pack-4".into(),
            product_id: "seller-1/pack-4".into(), product_name: "둘째 팩".into(), price_krw: 500,
            operation_mode: "paid".into(), active_head: true, hidden_or_delisted: false,
        });
    }
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-old", "requestId": "mk-old" }))), &buyer).err().unwrap().status, 409);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-hidden", "requestId": "mk-hid" }))), &buyer).err().unwrap().status, 404);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/marketplace/credit-payment", vec![], Some(json!({ "releaseId": "rel-second", "requestId": "mk-ok-1" }))), &buyer).err().unwrap().body["code"], json!("marketplace_settlement_ambiguous"));

    // 25 & 26. decorations catalog + credit-purchase
    let dcat = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", vec![], None), &anon).unwrap().unwrap());
    assert_eq!(dcat.as_array().unwrap().len(), 3);
    assert_eq!(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/decorations/credit-purchase", vec![], Some(json!({ "itemId": "free-chair", "requestId": "d0" }))), &buyer).err().unwrap().body["code"], json!("decoration_free_item"));
    let dec1 = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/decorations/credit-purchase", vec![], Some(json!({ "itemId": "decoration.sample.potted-plant", "requestId": "d-ok-1" }))), &buyer).unwrap().unwrap());
    let dec1_dup = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/decorations/credit-purchase", vec![], Some(json!({ "itemId": "decoration.sample.potted-plant", "requestId": "d-ok-1" }))), &buyer).unwrap().unwrap());
    assert_eq!(dec1["purchaseId"], dec1_dup["purchaseId"]);
    assert_eq!(dec1["priceCredits"], json!(50));
    assert_eq!(dec1["charged"], json!(true));

    // Mixed-case userId & allocationId preserved verbatim
    let mixed_user = user_ctx("assist-1");
    let alloc_mixed = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/team-quotas/allocate", vec![], Some(json!({
        "assistantUserId": "assist-1", "limitCredits": 50
    }))), &buyer).unwrap().unwrap());
    let raw_aid = alloc_mixed["allocationId"].as_str().unwrap().to_string();
    ledger.lock().unwrap().team_quotas[0].allocation_id = "Quota-MixedCase-99".into();
    let _ = raw_aid;
    let sp_mixed = body_json(&handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/membership/team-quotas/Quota-MixedCase-99/spend", vec![], Some(json!({ "amountCredits": 10 }))), &mixed_user).unwrap().unwrap());
    assert_eq!(sp_mixed["remainingCredits"], json!(40));
}
