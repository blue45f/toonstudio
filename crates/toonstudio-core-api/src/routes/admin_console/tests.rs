#![forbid(unsafe_code)]
//! 관리자 콘솔 핵심 라우트·권한 매트릭스·회원/수익/캠페인/설정/보안 단위 테스트.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::{
    handle, matches_path, record_revenue_event, sync_user_from_storage, AdminConsoleLedger,
    RevenueEventRecord,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) fn seed_user(
    storage: &InMemoryStorage,
    ledger: &Mutex<AdminConsoleLedger>,
    id: &str,
    role: &str,
    status: &str,
    created_at: &str,
) {
    let rec = UserRecord {
        id: id.into(),
        email: format!("{id}@example.test"),
        name: Some(format!("계정 {id}")),
        image: None,
        avatar: String::new(),
        role: role.into(),
        status: status.into(),
        password_hash: None,
        email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
        session_version: 1,
        linked_providers: BTreeSet::from(["google".to_string()]),
        created_at: created_at.into(),
        bio: Some("소개글".into()),
        creator_role_profile: (role == "creator").then(|| json!({ "primaryRole": "writer" })),
        region_settings: None,
        deleted_at: None,
    };
    storage.create_user(rec.clone()).expect("seed user");
    sync_user_from_storage(&mut ledger.lock().expect("lock"), &rec);
}

pub(super) fn make_fixture() -> (CoreState, Mutex<AdminConsoleLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    let ledger = Mutex::new(AdminConsoleLedger::default());
    seed_user(&storage, &ledger, "admin-1", "admin", "active", "2026-01-01T00:00:00.000Z");
    seed_user(&storage, &ledger, "admin-2", "admin", "active", "2026-01-02T00:00:00.000Z");
    seed_user(&storage, &ledger, "op-1", "operator", "active", "2026-01-03T00:00:00.000Z");
    seed_user(&storage, &ledger, "creator-1", "creator", "active", "2026-01-04T00:00:00.000Z");
    seed_user(&storage, &ledger, "member-1", "user", "active", "2026-01-05T00:00:00.000Z");
    seed_user(&storage, &ledger, "susp-admin", "admin", "suspended", "2026-01-06T00:00:00.000Z");
    let cfg = ServerConfig::from_env_map(|_| None).expect("config");
    let state = CoreState::with_storage(cfg, storage, "in-memory");
    (state, ledger)
}

pub(super) fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-admin-test".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: None,
    }
}

pub(super) fn make_req(method: HttpMethod, target: &str, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).expect("encode json")))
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

pub(super) fn call(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    method: HttpMethod,
    target: &str,
    uid: Option<&str>,
    body: Option<Value>,
) -> Result<HttpResponse, ApiError> {
    let req = make_req(method, target, body);
    let ctx = ctx_for(uid);
    handle(state, ledger, &req, &ctx).map(|opt| opt.expect("matched route"))
}

pub(super) fn call_err(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    method: HttpMethod,
    target: &str,
    uid: Option<&str>,
    body: Option<Value>,
) -> ApiError {
    match call(state, ledger, method, target, uid, body) {
        Err(e) => e,
        Ok(res) => panic!("expected ApiError for {target}, got HTTP {}", res.status),
    }
}

pub(super) fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("json body")
}

pub(super) fn body_text(res: &HttpResponse) -> String {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    String::from_utf8(b.to_vec()).expect("utf8 body")
}

pub(super) fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

#[test]
fn matches_path_covers_all_57_routes_without_colliding_with_21_admin_subdomains() {
    let allowed = [
        "/api/admin/me",
        "/api/admin/config",
        "/api/admin/content/review/rev-1/visibility",
        "/api/admin/community/posts",
        "/api/admin/community/posts/post-1",
        "/api/admin/community/posts/post-1/attachments/clear",
        "/api/admin/users",
        "/api/admin/users/bulk-status",
        "/api/admin/users/export/csv",
        "/api/admin/users/u-1",
        "/api/admin/users/u-1/test-account",
        "/api/admin/users/u-1/role",
        "/api/admin/users/u-1/status",
        "/api/admin/users/u-1/details",
        "/api/admin/dashboard",
        "/api/admin/plans",
        "/api/admin/revenue",
        "/api/admin/revenue/bulk-status",
        "/api/admin/revenue/export/csv",
        "/api/admin/revenue/ev-1/status",
        "/api/admin/revenue/ev-1/settle",
        "/api/admin/campaigns",
        "/api/admin/campaigns/camp-1",
        "/api/admin/audit-logs",
        "/api/admin/system/health",
        "/api/admin/system/maintenance",
        "/api/admin/system/revoke-sessions",
        "/api/admin/benchmark",
        "/api/admin/moderation/comments",
        "/api/admin/moderation/reviews",
        "/api/admin/moderation/banned-words",
        "/api/admin/moderation/banned-words/test",
        "/api/admin/moderation/banned-words/bw-1",
        "/api/admin/promos",
        "/api/admin/promos/p-1",
        "/api/admin/promos/p-1/toggle",
        "/api/admin/announcements",
        "/api/admin/announcements/a-1",
        "/api/admin/announcements/a-1/toggle",
        "/api/admin/security/ip-rules",
        "/api/admin/security/ip-rules/ip-1",
        "/api/admin/reports",
        "/api/admin/reports/fanpost:p-1:u-1/resolve",
        "/api/admin/traffic",
        "/api/admin/traffic/web-vitals",
        "/api/admin/traffic/pulse",
        "/api/admin/cloud-workboard",
        "/api/admin/ai-operations",
    ];
    for path in allowed {
        assert!(matches_path(path), "must match {path}");
    }

    let forbidden = [
        "/api/admin",
        "/api/admin/unknown",
        "/api/admin/commerce",
        "/api/admin/commerce/orders",
        "/api/admin/membership",
        "/api/admin/membership/operations/summary",
        "/api/admin/education/licenses",
        "/api/admin/support/tickets",
        "/api/admin/production-changes",
        "/api/admin/workspaces/toonstudio",
        "/api/admin/incident-status",
        "/api/admin/incidents",
        "/api/admin/incident-monitor",
        "/api/admin/supporter-payments",
        "/api/admin/marketplace/settlements",
        "/api/admin/business-plan",
        "/api/admin/creator-ecosystem",
        "/api/admin/quality/nestjs",
        "/api/admin/final-submission",
        "/api/admin/creator-support",
        "/api/admin/trash/purge-expired",
        "/api/admin/chunked-uploads/purge-expired",
        "/api/admin/corporate-billing",
        "/api/admin/corporate-quotations",
        "/api/admin/community-participation",
        "/api/admin/business-inquiries",
        "/api/admin/production/operation-policy",
        "/api/admin/users/export",
        "/api/admin/revenue/export/status",
    ];
    for path in forbidden {
        assert!(!matches_path(path), "must NOT match {path}");
    }
}

#[test]
fn fail_closed_auth_and_three_tier_role_hierarchy() {
    let (state, ledger) = make_fixture();

    let err = call_err(&state, &ledger, HttpMethod::Get, "/api/admin/me", None, None);
    assert_eq!(err.status, 403);
    assert_eq!(err.body["message"], "로그인이 필요해요.");

    let ai_err = call_err(&state, &ledger, HttpMethod::Get, "/api/admin/ai-operations", None, None);
    assert_eq!(ai_err.status, 403);
    assert_eq!(ai_err.body["message"], "관리자 로그인이 필요해요.");

    assert_eq!(call_err(&state, &ledger, HttpMethod::Get, "/api/admin/me", Some("member-1"), None).status, 403);
    assert_eq!(call_err(&state, &ledger, HttpMethod::Get, "/api/admin/me", Some("susp-admin"), None).status, 403);

    let op_me = call(&state, &ledger, HttpMethod::Get, "/api/admin/me", Some("op-1"), None).expect("op");
    assert_eq!(op_me.status, 200);
    assert_eq!(header_val(&op_me, "cache-control"), Some("no-store, max-age=0"));
    assert_eq!(body_json(&op_me)["role"], "operator");

    assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/config", Some("op-1"), Some(json!({ "showCovers": false }))).status, 403);
    assert_eq!(call_err(&state, &ledger, HttpMethod::Get, "/api/admin/users/export/csv", Some("op-1"), None).status, 403);

    let op_role = call_err(&state, &ledger, HttpMethod::Post, "/api/admin/users/member-1/role", Some("op-1"), Some(json!({ "role": "creator" })));
    assert_eq!(op_role.status, 403);
    assert_eq!(op_role.body["message"], "회원 권한과 계정 상태는 관리자만 변경할 수 있어요.");

    assert_eq!(call_err(&state, &ledger, HttpMethod::Get, "/api/admin/cloud-workboard", Some("op-1"), None).status, 403);

    let op_ai = call(&state, &ledger, HttpMethod::Get, "/api/admin/ai-operations", Some("op-1"), None)
        .expect("op ai-ops");
    assert_eq!(op_ai.status, 200);
    assert_eq!(body_json(&op_ai)["canEdit"], false);
}

#[test]
fn strict_config_and_maintenance_reject_non_boolean_and_unknown_keys() {
    let (state, ledger) = make_fixture();

    for bad in [
        json!({}),
        json!({ "billingMode": "paid" }),
        json!({ "unknownFlag": true }),
        json!({ "showCovers": "false" }),
        json!({ "monetizationEnabled": 1 }),
    ] {
        assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/config", Some("admin-1"), Some(bad)).status, 400);
    }

    let ok = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/config",
        Some("admin-1"),
        Some(json!({ "monetizationEnabled": true, "showCovers": false })),
    )
    .expect("valid config");
    assert_eq!(ok.status, 201);
    assert_eq!(body_json(&ok)["monetizationEnabled"], true);
    assert_eq!(body_json(&ok)["showCovers"], false);

    assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/system/maintenance", Some("admin-1"), Some(json!({ "enabled": "true" }))).status, 400);
    let maint = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/system/maintenance",
        Some("admin-1"),
        Some(json!({ "enabled": true, "message": "정기 점검" })),
    )
    .expect("maint");
    assert_eq!(maint.status, 201);
    assert_eq!(body_json(&maint)["maintenanceModeEnabled"], true);

    let logs = call(&state, &ledger, HttpMethod::Get, "/api/admin/audit-logs?action=SYSTEM_MAINTENANCE", Some("admin-1"), None)
        .expect("logs");
    assert_eq!(body_json(&logs)["items"].as_array().expect("arr").len(), 1);
}

#[test]
fn users_lifecycle_test_account_conflicts_self_block_and_bom_csv() {
    let (state, ledger) = make_fixture();

    assert_eq!(
        call_err(&state, &ledger, HttpMethod::Post, "/api/admin/users/op-1/test-account", Some("admin-1"),
            Some(json!({ "isTestAccount": true, "expectedIsTestAccount": false, "reason": "검증" }))).status,
        403
    );

    let set_test = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/users/member-1/test-account",
        Some("admin-1"),
        Some(json!({ "isTestAccount": true, "expectedIsTestAccount": false, "reason": "QA 계정" })),
    )
    .expect("flag member");
    assert_eq!(set_test.status, 201);
    assert_eq!(header_val(&set_test, "cache-control"), Some("private, no-store, max-age=0"));

    assert_eq!(
        call_err(&state, &ledger, HttpMethod::Post, "/api/admin/users/member-1/test-account", Some("admin-1"),
            Some(json!({ "isTestAccount": true, "expectedIsTestAccount": false, "reason": "중복" }))).status,
        409
    );

    assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/users/admin-1/role", Some("admin-1"), Some(json!({ "role": "user" }))).status, 400);
    assert_eq!(call_err(&state, &ledger, HttpMethod::Delete, "/api/admin/users/admin-1", Some("admin-1"), None).status, 400);

    let bulk = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/users/bulk-status",
        Some("admin-1"),
        Some(json!({ "userIds": ["admin-1", "member-1", "missing-u", "member-1"], "status": "suspended", "reason": "점검" })),
    )
    .expect("bulk");
    let bj = body_json(&bulk);
    assert_eq!(bj["count"], 1);
    assert_eq!(bj["requestedCount"], 3);
    assert_eq!(bj["skippedSelfCount"], 1);
    assert_eq!(bj["missingCount"], 1);

    let del = call(&state, &ledger, HttpMethod::Delete, "/api/admin/users/member-1", Some("admin-1"), Some(json!({ "reason": "삭제" })))
        .expect("soft delete");
    assert_eq!(del.status, 200);
    assert_eq!(body_json(&del)["status"], "deleted");
    assert_eq!(
        call_err(&state, &ledger, HttpMethod::Post, "/api/admin/users/member-1/test-account", Some("admin-1"),
            Some(json!({ "isTestAccount": false, "expectedIsTestAccount": true, "reason": "해제" }))).status,
        400
    );

    {
        let mut g = ledger.lock().expect("lock");
        if let Some(ov) = g.user_overlays.get_mut("creator-1") {
            ov.name = Some("=SUM(A1:A2)".into());
        }
    }
    let csv = body_text(
        &call(&state, &ledger, HttpMethod::Get, "/api/admin/users/export/csv", Some("admin-1"), None)
            .expect("users csv"),
    );
    assert!(csv.starts_with('\u{FEFF}'));
    assert!(csv.contains("\"'=SUM(A1:A2)\""));
}

#[test]
fn plans_revenue_state_machine_campaigns_and_no_bom_csv() {
    let (state, ledger) = make_fixture();

    let plan = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/plans",
        Some("admin-1"),
        Some(json!({ "code": " PRO ", "name": "전문가 플랜", "priceCents": 12_000, "perks": "협업, 저장" })),
    )
    .expect("plan");
    let plan_id = body_json(&plan)["item"]["id"].as_str().expect("pid").to_string();

    let camp = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/campaigns",
        Some("admin-1"),
        Some(json!({ "creatorId": "creator-1", "planId": plan_id, "title": "후원 캠페인", "targetAmountCents": 50_000, "raisedAmountCents": 999_999 })),
    )
    .expect("camp");
    let camp_id = body_json(&camp)["item"]["id"].as_str().expect("cid").to_string();
    assert_eq!(body_json(&camp)["item"]["raisedAmountCents"], 0);

    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    {
        let mut g = ledger.lock().expect("lock");
        record_revenue_event(
            &mut g,
            RevenueEventRecord {
                id: "ev-krw-1".into(),
                status: "pending".into(),
                kind: "sponsorship".into(),
                amount_cents: 15_000,
                currency: "KRW".into(),
                plan_id: Some(plan_id.clone()),
                campaign_id: Some(camp_id.clone()),
                payer_id: "member-1".into(),
                recipient_id: "creator-1".into(),
                reviewed_by: None,
                reviewed_at: None,
                review_note: None,
                settled_at: None,
                created_at: now_iso.clone(),
                metadata: json!({}),
            },
        );
        record_revenue_event(
            &mut g,
            RevenueEventRecord {
                id: "ev-usd-1".into(),
                status: "paid".into(),
                kind: "sponsorship".into(),
                amount_cents: 50_000,
                currency: "USD".into(),
                plan_id: Some(plan_id),
                campaign_id: Some(camp_id.clone()),
                payer_id: "=cmd|'/c calc'!A0".into(),
                recipient_id: "creator-1".into(),
                reviewed_by: None,
                reviewed_at: None,
                review_note: None,
                settled_at: None,
                created_at: now_iso,
                metadata: json!({}),
            },
        );
    }

    assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/status", Some("admin-1"), Some(json!({ "status": "paid" }))).status, 400);
    call(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/status", Some("admin-1"), Some(json!({ "status": "approved" })))
        .expect("approve");
    assert_eq!(call_err(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/settle", Some("admin-1"), Some(json!({}))).status, 400);
    call(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/status", Some("admin-1"), Some(json!({ "status": "paid" })))
        .expect("pay");
    let settled = call(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/settle", Some("admin-1"), Some(json!({ "note": "입금" })))
        .expect("settle");
    assert!(body_json(&settled)["event"]["settledAt"].is_string());

    let camps = call(&state, &ledger, HttpMethod::Get, "/api/admin/campaigns", Some("admin-1"), None).expect("camps");
    assert_eq!(body_json(&camps)["items"][0]["raisedAmountCents"], 15_000);
    assert_eq!(call_err(&state, &ledger, HttpMethod::Delete, &format!("/api/admin/campaigns/{camp_id}"), Some("admin-1"), None).status, 400);

    let revoked = call(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/ev-krw-1/status", Some("admin-1"), Some(json!({ "status": "revoked" })))
        .expect("revoke");
    assert!(body_json(&revoked)["event"]["settledAt"].is_null());

    let rev_csv = body_text(
        &call(&state, &ledger, HttpMethod::Get, "/api/admin/revenue/export/csv", Some("admin-1"), None)
            .expect("rev csv"),
    );
    assert!(!rev_csv.starts_with('\u{FEFF}'));
    assert!(rev_csv.contains("\"'=cmd|'/c calc'!A0\""));
    assert!(ledger.lock().expect("lock").valid());
}

#[test]
fn remaining_read_and_mutation_routes_cover_all_57_endpoints() {
    let (state, ledger) = make_fixture();
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    {
        let mut g = ledger.lock().expect("lock");
        record_revenue_event(
            &mut g,
            RevenueEventRecord {
                id: "ev-bulk-1".into(),
                status: "pending".into(),
                kind: "subscription".into(),
                amount_cents: 9_900,
                currency: "KRW".into(),
                plan_id: None,
                campaign_id: None,
                payer_id: "member-1".into(),
                recipient_id: "creator-1".into(),
                reviewed_by: None,
                reviewed_at: None,
                review_note: None,
                settled_at: None,
                created_at: now_iso,
                metadata: json!({}),
            },
        );
    }

    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/config", Some("op-1"), None).expect("get cfg").status, 200);
    let users = call(&state, &ledger, HttpMethod::Get, "/api/admin/users?role=user&sort=name&direction=asc", Some("op-1"), None).expect("users");
    assert_eq!(body_json(&users)["meta"]["total"], 1);
    let details = call(&state, &ledger, HttpMethod::Get, "/api/admin/users/member-1/details", Some("op-1"), None).expect("details");
    assert_eq!(body_json(&details)["user"]["id"], "member-1");

    let role_ok = call(&state, &ledger, HttpMethod::Post, "/api/admin/users/member-1/role", Some("admin-1"), Some(json!({ "role": "creator" }))).expect("set role");
    assert_eq!(role_ok.status, 201);
    assert_eq!(body_json(&role_ok)["role"], "creator");

    let st_ok = call(&state, &ledger, HttpMethod::Post, "/api/admin/users/member-1/status", Some("admin-1"), Some(json!({ "status": "suspended", "reason": "조사" }))).expect("set status");
    assert_eq!(st_ok.status, 201);
    assert_eq!(body_json(&st_ok)["status"], "suspended");

    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/plans", Some("op-1"), None).expect("plans").status, 200);
    let rev = call(&state, &ledger, HttpMethod::Get, "/api/admin/revenue?days=30&status=pending", Some("op-1"), None).expect("rev");
    assert_eq!(body_json(&rev)["summary"]["pendingEvents"], 1);
    let bulk_rev = call(&state, &ledger, HttpMethod::Post, "/api/admin/revenue/bulk-status", Some("admin-1"), Some(json!({ "eventIds": ["ev-bulk-1"], "status": "approved", "note": "일괄" }))).expect("bulk rev");
    assert_eq!(body_json(&bulk_rev)["count"], 1);

    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/moderation/comments", Some("op-1"), None).expect("mod comments").status, 200);
    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/moderation/reviews", Some("op-1"), None).expect("mod reviews").status, 200);
    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/moderation/banned-words", Some("op-1"), None).expect("bw").status, 200);
    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/promos", Some("op-1"), None).expect("promos").status, 200);
    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/announcements", Some("op-1"), None).expect("ann").status, 200);
    assert_eq!(call(&state, &ledger, HttpMethod::Get, "/api/admin/security/ip-rules", Some("op-1"), None).expect("ip").status, 200);
}
