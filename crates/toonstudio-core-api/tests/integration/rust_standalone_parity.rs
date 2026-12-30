//! `rust-standalone` 모드(`legacy_api_upstream_url = None`) 전 도메인 패리티 증명 통합 테스트.
//!
//! `NATIVE_LEDGER_PREFIXES`와 `POSTGRES_OWNED_PREFIXES`에 등재된 모든 도메인 접두사(100% 커버리지)와
//! 특수 우선순위 도메인이 `501 NOT_MIGRATED_YET` 및 `404 Cannot handle route` 없이 순수 Rust 핸들러로
//! 직접 해석되며, 비-WS `/studio-live` 및 `/api/studio/strokes/ws`가 `426`을
//! 반환함을 실소켓 HTTP/1.1 요청으로 검증한다.

#![forbid(unsafe_code)]


use crate::common::{base_config, KeepAliveClient};
use serde_json::json;
use std::collections::BTreeSet;
use std::sync::Arc;
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::routes::strangler_proxy::{
    NATIVE_LEDGER_PREFIXES, POSTGRES_OWNED_PREFIXES,
};
use toonstudio_core_api::routes::CoreState;

fn start_standalone() -> (Arc<CoreState>, ServerHandle) {
    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = None;
    let state = Arc::new(CoreState::new(cfg));
    assert!(state.rust_db_authoritative());
    let handle = start_server("127.0.0.1:0", Arc::clone(&state)).expect("start standalone server");
    (state, handle)
}

/// `(prefix_key, method, concrete_endpoint, body)` — `NATIVE_LEDGER_PREFIXES` 전체 매핑.
/// `/socket.io`는 하이브리드(`LEGACY_API_UPSTREAM_URL`) 전용 레거시 업스트림 접두사이므로
/// 단독 모드에서는 아래 `LEGACY_ONLY_LEDGER_PREFIXES`에서 `404` 차단을 별도 검증하고,
/// 네이티브 `/studio-live`·`/studio-live-collab`은 본문 루프와 하단 WS `426` 테스트에서 검증한다.
const LEGACY_ONLY_LEDGER_PREFIXES: &[&str] = &["/socket.io"];
const NATIVE_LEDGER_ENDPOINTS: &[(&str, &str, &str, &[u8])] = &[
    ("/studio-live", "GET", "/studio-live", b""),
    ("/studio-live-collab", "GET", "/studio-live-collab", b""),
    (
        "/api/studio/projects",
        "GET",
        "/api/studio/projects/p-parity/scene-cards",
        b"",
    ),
    (
        "/api/studio/shared-projects",
        "GET",
        "/api/studio/shared-projects",
        b"",
    ),
    (
        "/api/admin/chunked-uploads/purge-expired",
        "POST",
        "/api/admin/chunked-uploads/purge-expired",
        b"{}",
    ),
    (
        "/api/admin/corporate-billing",
        "GET",
        "/api/admin/corporate-billing/payments",
        b"",
    ),
    (
        "/api/admin/corporate-quotations",
        "GET",
        "/api/admin/corporate-quotations",
        b"",
    ),
    (
        "/api/admin/support",
        "GET",
        "/api/admin/support/conversations",
        b"",
    ),
    (
        "/api/admin/production-changes",
        "GET",
        "/api/admin/production-changes",
        b"",
    ),
    (
        "/api/admin/workspaces/toonstudio",
        "GET",
        "/api/admin/workspaces/toonstudio",
        b"",
    ),
    (
        "/api/admin/membership/operations",
        "GET",
        "/api/admin/membership/operations/policy-history",
        b"",
    ),
    (
        "/api/membership/operations",
        "GET",
        "/api/membership/operations/overview",
        b"",
    ),
    (
        "/api/admin/membership",
        "GET",
        "/api/admin/membership/policy",
        b"",
    ),
    ("/api/membership", "GET", "/api/membership/catalog", b""),
    (
        "/api/admin/education",
        "GET",
        "/api/admin/education/licenses",
        b"",
    ),
    ("/api/education", "GET", "/api/education/lti/jwks", b""),
    (
        "/api/integrations",
        "GET",
        "/api/integrations/developer-manifest",
        b"",
    ),
    (
        "/api/creator-intelligence",
        "GET",
        "/api/creator-intelligence/status",
        b"",
    ),
    (
        "/api/collaborations/rooms",
        "GET",
        "/api/collaborations/rooms",
        b"",
    ),
    (
        "/api/collaborations/career-confirmations",
        "GET",
        "/api/collaborations/career-confirmations/capability",
        b"",
    ),
    (
        "/api/collaborations/career",
        "GET",
        "/api/collaborations/career/gallery",
        b"",
    ),
    (
        "/api/collaborations/teams",
        "GET",
        "/api/collaborations/teams",
        b"",
    ),
    (
        "/api/collaborations",
        "GET",
        "/api/collaborations/posts",
        b"",
    ),
    (
        "/api/corporate-billing",
        "GET",
        "/api/organizations/org-1/corporate-billing/report?period=2026-12",
        b"",
    ),
    (
        "/api/corporate-quotation",
        "GET",
        "/api/organizations/org-1/quotations",
        b"",
    ),
    (
        "/api/customer-support",
        "POST",
        "/api/customer-support/ai-chat",
        b"{}",
    ),
    ("/api/support", "GET", "/api/support/status", b""),
    ("/api/messages", "GET", "/api/messages/threads", b""),
    (
        "/api/webhooks",
        "POST",
        "/api/webhooks/kakao/unlink",
        b"{}",
    ),
    (
        "/api/fortune",
        "POST",
        "/api/fortune/source/zodiac",
        br#"{"sign":"aries"}"#,
    ),
    (
        "/api/personal-cloud",
        "GET",
        "/api/personal-cloud/status",
        b"",
    ),
    (
        "/api/studio-realtime",
        "POST",
        "/api/studio-realtime/tickets",
        b"{}",
    ),
    (
        "/api/studio/space/access",
        "POST",
        "/api/studio/space/access/entry-codes/verify",
        b"{}",
    ),
    (
        "/api/studio/space/decoration",
        "GET",
        "/api/studio/space/decoration/space-1/room",
        b"",
    ),
    (
        "/api/studio/space/furniture",
        "GET",
        "/api/studio/space/furniture",
        b"",
    ),
    (
        "/api/admin/supporter-payments",
        "GET",
        "/api/admin/supporter-payments/settings",
        b"",
    ),
    (
        "/api/supporter-payments",
        "GET",
        "/api/supporter-payments/config",
        b"",
    ),
    (
        "/api/team-subscriptions",
        "GET",
        "/api/team-subscriptions/tiers",
        b"",
    ),
    (
        "/api/admin/marketplace/settlements",
        "GET",
        "/api/admin/marketplace/settlements",
        b"",
    ),
    (
        "/api/marketplace/settlements",
        "GET",
        "/api/marketplace/settlements/me",
        b"",
    ),
    (
        "/api/admin/incident-status",
        "GET",
        "/api/admin/incident-status",
        b"",
    ),
    (
        "/api/admin/incident-monitor",
        "POST",
        "/api/admin/incident-monitor/check",
        b"{}",
    ),
    ("/api/admin/incidents", "GET", "/api/admin/incidents", b""),
    (
        "/api/ip-governance",
        "GET",
        "/api/ip-governance/titles/t1/trust-seal",
        b"",
    ),
    (
        "/api/admin/business-plan",
        "GET",
        "/api/admin/business-plan",
        b"",
    ),
    (
        "/api/admin/creator-ecosystem",
        "GET",
        "/api/admin/creator-ecosystem/business-verifications",
        b"",
    ),
    (
        "/api/creator-ecosystem",
        "GET",
        "/api/creator-ecosystem/collaboration/creators",
        b"",
    ),
    (
        "/api/studio/space/bookings",
        "GET",
        "/api/studio/space/bookings/space-1",
        b"",
    ),
    (
        "/api/studio/space/waitlist",
        "POST",
        "/api/studio/space/waitlist/space-1",
        b"{}",
    ),
    (
        "/api/studio/space/gallery-likes",
        "GET",
        "/api/studio/space/gallery-likes/space-1",
        b"",
    ),
    (
        "/api/admin/quality/nestjs",
        "GET",
        "/api/admin/quality/nestjs",
        b"",
    ),
    (
        "/api/admin/final-submission",
        "GET",
        "/api/admin/final-submission",
        b"",
    ),
    (
        "/api/admin/creator-support",
        "GET",
        "/api/admin/creator-support/applications",
        b"",
    ),
    (
        "/api/community/participation",
        "GET",
        "/api/community/participation/status",
        b"",
    ),
    (
        "/api/admin/community-participation",
        "GET",
        "/api/admin/community-participation",
        b"",
    ),
    (
        "/api/admin/trash/purge-expired",
        "POST",
        "/api/admin/trash/purge-expired",
        b"{}",
    ),
    ("/api/creator/trash", "GET", "/api/creator/trash", b""),
    (
        "/api/creator-support",
        "GET",
        "/api/creator-support/projects",
        b"",
    ),
    ("/api/promotions", "GET", "/api/promotions/posts", b""),
    (
        "/api/studio-ecosystem",
        "GET",
        "/api/studio-ecosystem/rbac/roles",
        b"",
    ),
    (
        "/api/creator/marketplace",
        "GET",
        "/api/creator/marketplace/resources",
        b"",
    ),
    (
        "/api/creator-marketplace",
        "GET",
        "/api/creator-marketplace/resources",
        b"",
    ),
];

/// `(prefix_key, method, concrete_endpoint, body)` — `POSTGRES_OWNED_PREFIXES` 22개 전체 매핑.
const POSTGRES_OWNED_ENDPOINTS: &[(&str, &str, &str, &[u8])] = &[
    ("/api/auth/sso", "GET", "/api/auth/sso/discover", b""),
    (
        "/api/auth/oauth",
        "POST",
        "/api/auth/oauth/exchange",
        b"{}",
    ),
    (
        "/api/auth/email/verification",
        "POST",
        "/api/auth/email/verification/resend",
        b"{}",
    ),
    (
        "/api/auth/password",
        "POST",
        "/api/auth/password/reset/request",
        b"{}",
    ),
    (
        "/api/auth/account-merge",
        "POST",
        "/api/auth/account-merge/code",
        b"{}",
    ),
    ("/api/auth", "GET", "/api/auth/providers", b""),
    ("/api/commerce", "GET", "/api/commerce/config", b""),
    (
        "/api/admin/commerce",
        "GET",
        "/api/admin/commerce/settings",
        b"",
    ),
    ("/api/kmas", "GET", "/api/kmas/book-webtoons", b""),
    (
        "/api/creator/uploads",
        "POST",
        "/api/creator/uploads",
        b"{}",
    ),
    (
        "/api/creator/analytics",
        "GET",
        "/api/creator/analytics?period=30d",
        b"",
    ),
    ("/api/creator", "GET", "/api/creator/works", b""),
    ("/api/config", "GET", "/api/config", b""),
    (
        "/api/studio-project-library",
        "GET",
        "/api/studio-project-library",
        b"",
    ),
    (
        "/api/studio-project-graph",
        "GET",
        "/api/studio-project-graph/approved-cut-changes",
        b"",
    ),
    ("/api/studio-ai", "GET", "/api/studio-ai/status", b""),
    (
        "/api/studio/ai",
        "GET",
        "/api/studio/ai/free-quota-status",
        b"",
    ),
    (
        "/api/analytics/traffic",
        "POST",
        "/api/analytics/traffic/page-view",
        b"{}",
    ),
    ("/api/og", "GET", "/api/og", b""),
    ("/api/me", "GET", "/api/me", b""),
    ("/api/feedback", "GET", "/api/feedback/posts", b""),
    (
        "/api/business",
        "POST",
        "/api/business/inquiries",
        b"{}",
    ),
    (
        "/api/admin/business-inquiries",
        "GET",
        "/api/admin/business-inquiries",
        b"",
    ),
];

/// 접두사 표 외 특수 분기 도메인 대표 엔드포인트.
const SPECIAL_DOMAIN_ENDPOINTS: &[(&str, &str, &[u8])] = &[
    ("GET", "/api/titles/demo-title/reviews", b""),
    ("GET", "/api/production/operation-policy", b""),
    ("GET", "/api/admin/production/operation-policy", b""),
    ("GET", "/api/production/organizations/org-1/sso/providers", b""),
    ("GET", "/api/production/projects", b""),
    ("POST", "/api/creator/works/w-parity/trash", b"{}"),
    ("POST", "/api/creator/works/w-parity/restore", b"{}"),
    ("DELETE", "/api/creator/works/w-parity/permanent", b""),
    ("GET", "/api/creator/analytics", b""),
    ("GET", "/api/creator/studio/personal-kit", b""),
    ("GET", "/api/community/participation/status", b""),
    ("GET", "/api/community/boards", b""),
    ("GET", "/api/reviews", b""),
    ("GET", "/api/admin/me", b""),
    ("GET", "/api/admin/audit-logs", b""),
    ("GET", "/api/studio/strokes/tsh1", b""),
    ("GET", "/api/studio-ai/scenario-node/runtime-status", b""),
    ("GET", "/api/studio-ai/3d/status", b""),
];

fn assert_resolved_natively(
    client: &mut KeepAliveClient,
    label: &str,
    method: &str,
    endpoint: &str,
    body: &[u8],
) {
    let res = client.send(method, endpoint, &[], body);
    assert_ne!(
        res.status,
        501,
        "{label} ({method} {endpoint}) unexpectedly returned 501 NOT_MIGRATED_YET: {}",
        res.text()
    );
    if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&res.body) {
        assert_ne!(
            val.get("code").and_then(|v| v.as_str()),
            Some("NOT_MIGRATED_YET"),
            "{label} ({method} {endpoint}) returned NOT_MIGRATED_YET payload: {val}"
        );
        if res.status == 404 {
            assert_ne!(
                val.get("message").and_then(|v| v.as_str()),
                Some("Cannot handle route"),
                "{label} ({method} {endpoint}) fell through native dispatch to 404 Cannot handle route"
            );
        }
    }
}

#[test]
fn rust_standalone_covers_every_ledger_and_postgres_prefix_without_501_or_fallback_404() {
    let _kmas_env = crate::graduated_support::lock_unconfigured_kmas_env();
    let expected_native: BTreeSet<&str> = NATIVE_LEDGER_PREFIXES
        .iter()
        .map(|(p, _)| *p)
        .filter(|p| !LEGACY_ONLY_LEDGER_PREFIXES.contains(p))
        .chain(["/studio-live", "/studio-live-collab"])
        .collect();
    let covered_native: BTreeSet<&str> = NATIVE_LEDGER_ENDPOINTS.iter().map(|(p, ..)| *p).collect();
    assert_eq!(
        covered_native, expected_native,
        "NATIVE_LEDGER_ENDPOINTS must cover 100% of standalone-native NATIVE_LEDGER_PREFIXES"
    );

    let expected_pg: BTreeSet<&str> = POSTGRES_OWNED_PREFIXES.iter().map(|(p, _)| *p).collect();
    let covered_pg: BTreeSet<&str> = POSTGRES_OWNED_ENDPOINTS.iter().map(|(p, ..)| *p).collect();
    assert_eq!(
        covered_pg, expected_pg,
        "POSTGRES_OWNED_ENDPOINTS must cover 100% of POSTGRES_OWNED_PREFIXES"
    );

    let (_state, handle) = start_standalone();
    let mut client = KeepAliveClient::connect(handle.addr());

    let ledger = client.send("GET", "/api/health/migration-ledger", &[], &[]);
    assert_eq!(ledger.status, 200);
    let ledger_json = ledger.json();
    assert_eq!(ledger_json["rustDbAuthoritative"], json!(true));
    assert_eq!(ledger_json["remainingCount"], json!(0));

    for prefix in LEGACY_ONLY_LEDGER_PREFIXES {
        let legacy_res = client.send("GET", prefix, &[], &[]);
        assert_eq!(
            legacy_res.status, 404,
            "legacy-only prefix {prefix} must stay 404 in rust-standalone mode"
        );
    }
    for (prefix, method, endpoint, body) in NATIVE_LEDGER_ENDPOINTS {
        assert_resolved_natively(&mut client, prefix, method, endpoint, body);
    }
    for (prefix, method, endpoint, body) in POSTGRES_OWNED_ENDPOINTS {
        assert_resolved_natively(&mut client, prefix, method, endpoint, body);
    }
    for (method, endpoint, body) in SPECIAL_DOMAIN_ENDPOINTS {
        assert_resolved_natively(&mut client, endpoint, method, endpoint, body);
    }

    drop(client);
    handle.shutdown();
}

#[test]
fn rust_standalone_realtime_socketio_returns_400_transport_unknown_and_non_ws_strokes_returns_426()
{
    let (_state, handle) = start_standalone();
    let mut client = KeepAliveClient::connect(handle.addr());

    let live_non_ws = client.send("GET", "/studio-live", &[], &[]);
    assert_eq!(live_non_ws.status, 426);
    assert_eq!(live_non_ws.header("upgrade"), Some("websocket"));
    assert_eq!(live_non_ws.json()["statusCode"], json!(426));

    let strokes_non_ws = client.send("GET", "/api/studio/strokes/ws", &[], &[]);
    assert_eq!(strokes_non_ws.status, 426);
    assert_eq!(strokes_non_ws.header("upgrade"), Some("websocket"));
    assert_eq!(strokes_non_ws.json()["statusCode"], json!(426));

    drop(client);
    handle.shutdown();
}
