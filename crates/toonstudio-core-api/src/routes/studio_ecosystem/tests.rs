#![forbid(unsafe_code)]
//! 스튜디오 생태계 RBAC·정적 카탈로그·원장 단위 테스트 및 공용 테스트 하네스.

mod plaza_and_cafes;
mod sse_runtime_stream;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use serde_json::{json, Value};

use super::sse_runtime::StudioEcosystemRuntime;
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
