#![forbid(unsafe_code)]
//! O(1) 첫 세그먼트 라우터 디스패치 동등성(100+ 라우트, `rust_db_authoritative = true/false`) 및 우선순위 단위 테스트.

use super::native_dispatch_table::{
    first_api_segment, route_native_request, second_api_segment,
    will_definitely_handle_natively_in_mixed_mode,
};
use super::{has_sensitive_auth_headers, matches_domain};
use crate::config::ServerConfig;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
use crate::routes::{
    admin_console, admin_production_changes, admin_workspace, catalog_cover, collab_hiring,
    community, corporate_b2b, creator_intelligence, creator_marketplace, creator_studio_ext,
    customer_support, education, fortune, integration_platform, membership_operations,
    membership_wallet, messaging, oauth_unlink_webhooks, personal_cloud, production_collaboration,
    space_booking, strangler_proxy, studio_ai, studio_ai_extended, studio_ecosystem,
    studio_project_graph, studio_project_graph_captures, studio_project_persistence,
    studio_realtime_ticket, studio_scenario_node, studio_team_trash, studio_uploads, CoreState,
};
use crate::security_middleware::RequestContext;
use crate::storage::InMemoryStorage;
use bytes::Bytes;
use std::sync::Arc;

fn make_req(method: HttpMethod, target: &str, headers: &[(&str, &str)]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        body: Bytes::new(),
    }
}

fn test_state(legacy_upstream: Option<&str>) -> CoreState {
    let mut cfg = ServerConfig::from_env_map(|_| None).expect("default test config");
    cfg.legacy_api_upstream_url = legacy_upstream.map(str::to_string);
    CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test")
}

fn anon_ctx() -> RequestContext {
    RequestContext {
        request_id: "req-dispatch-test".into(),
        auth_user: None,
        auth_source: None,
    }
}

/// 기존 선형 체인 기준 구현: O(1) 첫 세그먼트 테이블과 모든 라우트·모드에서 100% 동일해야 한다.
fn reference_linear_will_handle_natively(
    req: &HttpRequest,
    state: &CoreState,
    rust_db_auth: bool,
) -> bool {
    let path = req.normalized_lower_path.as_str();
    if state.pg_read.is_some()
        && req.method == HttpMethod::Get
        && matches!(path, "/api/auth/session" | "/api/auth/accounts")
    {
        return true;
    }
    if req.method == HttpMethod::Get && req.path == "/api/kmas/references" {
        return true;
    }
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && req.normalized_lower_path.trim_end_matches('/') == "/api/kmas/book-webtoons"
    {
        return true;
    }
    if catalog_cover::will_handle_natively(req, &state.config) {
        return true;
    }
    if (state.pg_read.is_some() || rust_db_auth)
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && req
            .path
            .strip_prefix("/api/titles/")
            .and_then(|s| s.strip_suffix("/reviews"))
            .is_some_and(|id| !id.is_empty() && !id.contains('/'))
    {
        return true;
    }
    if studio_ai::matches_route(req, rust_db_auth) {
        return true;
    }
    if crate::realtime::is_native_realtime_path(path, &state.config) {
        return true;
    }
    if !rust_db_auth
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && matches!(
            path.trim_end_matches('/'),
            "/api/membership/decorations/catalog"
                | "/api/membership/growth-milestones"
                | "/api/membership/catalog"
                | "/api/studio-ecosystem/rbac/roles"
        )
    {
        return true;
    }
    if !rust_db_auth && studio_ai_extended::matches_public_stateless_route(req) {
        return true;
    }
    if rust_db_auth {
        return matches_domain(path, "/api/studio/space/access")
            || matches_domain(path, "/api/studio/space/decoration")
            || matches_domain(path, "/api/studio/space/furniture")
            || matches_domain(path, "/api/team-subscriptions")
            || matches_domain(path, "/api/marketplace/settlements")
            || matches_domain(path, "/api/admin/marketplace/settlements")
            || matches_domain(path, "/api/admin/incident-status")
            || matches_domain(path, "/api/admin/incidents")
            || matches_domain(path, "/api/admin/incident-monitor")
            || matches_domain(path, "/api/supporter-payments")
            || matches_domain(path, "/api/admin/supporter-payments")
            || matches_domain(path, "/api/admin/creator-ecosystem")
            || matches_domain(path, "/api/admin/commerce")
            || (matches_domain(path, "/api/admin/business-inquiries")
                && crate::routes::business_inquiry::matches_path(path))
            || (matches_domain(path, "/api/admin/production")
                && crate::routes::operation_policy::matches_path(path))
            || path == studio_team_trash::PURGE
            || path == studio_uploads::ADMIN_PURGE_EXPIRED_PATH
            || space_booking::matches(path)
            || collab_hiring::matches_path(path)
            || corporate_b2b::matches_path(path)
            || customer_support::matches_path(path)
            || crate::routes::creator_support::matches_path(path)
            || crate::routes::community_participation::matches_path(path)
            || crate::routes::admin_boards::matches_quality_path(path)
            || crate::routes::admin_boards::matches_final_submission_path(path)
            || messaging::matches_path(path)
            || oauth_unlink_webhooks::matches_path(path)
            || admin_production_changes::matches_path(path)
            || admin_workspace::matches_path(path)
            || studio_realtime_ticket::matches_path(path)
            || personal_cloud::matches_path(path)
            || fortune::matches_path(path)
            || membership_operations::matches_path(path)
            || education::matches_path(path)
            || membership_wallet::matches_path(path)
            || integration_platform::matches_path(path)
            || crate::routes::studio_projects::matches_library_path(req)
            || creator_intelligence::matches_path(path)
            || studio_ecosystem::matches_path(path)
            || community::matches_path(path)
            || creator_marketplace::matches_path(path)
            || admin_console::matches_path(path)
            || production_collaboration::matches_path(path)
            || req.normalized_lower_path.trim_end_matches('/') == "/api/kmas/merge-on-access"
            || studio_ai_extended::matches_standalone_path(path)
            || studio_scenario_node::matches_path(path)
            || studio_project_graph::matches_path(path)
            || studio_project_graph_captures::matches_path(path)
            || studio_project_persistence::matches_path(path)
            || creator_studio_ext::matches_path(path)
            || strangler_proxy::is_org_sso(path);
    }
    false
}

/// 120개 이상의 전 도메인 라우트 표본 (우선순위 충돌 경로·비-API·음성 경로 포함).
const ROUTE_MATRIX: &[(HttpMethod, &str)] = &[
    // Health & Catalog & KMAS
    (HttpMethod::Get, "/api/health"),
    (HttpMethod::Get, "/api/health/live"),
    (HttpMethod::Get, "/api/health/ready"),
    (HttpMethod::Get, "/api/health/capabilities"),
    (HttpMethod::Get, "/api/health/migration-ledger"),
    (HttpMethod::Get, "/api/config"),
    (HttpMethod::Get, "/api/titles"),
    (HttpMethod::Get, "/api/titles/title-1"),
    (HttpMethod::Get, "/api/titles/title-1/reviews"),
    (HttpMethod::Head, "/api/titles/title-1/reviews"),
    (HttpMethod::Post, "/api/titles/title-1/reviews"),
    (HttpMethod::Get, "/api/search"),
    (HttpMethod::Post, "/api/search"),
    (HttpMethod::Get, "/api/home"),
    (HttpMethod::Get, "/api/explore"),
    (HttpMethod::Get, "/api/tags"),
    (HttpMethod::Get, "/api/authors"),
    (HttpMethod::Get, "/api/authors/kim"),
    (HttpMethod::Get, "/api/random"),
    (HttpMethod::Get, "/api/calendar"),
    (HttpMethod::Get, "/api/insights"),
    (HttpMethod::Get, "/api/ranking"),
    (HttpMethod::Post, "/api/recommend"),
    (HttpMethod::Get, "/api/go/naver"),
    (HttpMethod::Get, "/api/cover"),
    (HttpMethod::Get, "/api/kmas/references"),
    (HttpMethod::Get, "/api/kmas/book-webtoons"),
    (HttpMethod::Head, "/api/kmas/book-webtoons"),
    (HttpMethod::Post, "/api/kmas/merge-on-access"),
    // Auth & Org SSO & Webhooks
    (HttpMethod::Get, "/api/auth/session"),
    (HttpMethod::Get, "/api/auth/providers"),
    (HttpMethod::Get, "/api/auth/accounts"),
    (HttpMethod::Get, "/api/auth/sso/discover"),
    (HttpMethod::Get, "/api/auth/sso/p1/start"),
    (HttpMethod::Post, "/api/auth/oauth/exchange"),
    (HttpMethod::Post, "/api/auth/password/reset/request"),
    (HttpMethod::Post, "/api/auth/account-merge/code"),
    (HttpMethod::Get, "/api/production/organizations/org-1/sso/providers"),
    (HttpMethod::Post, "/api/webhooks/kakao/unlink"),
    (HttpMethod::Post, "/api/webhooks/naver/unlink"),
    // Production (operation-policy & org-sso precedence over production_collaboration)
    (HttpMethod::Get, "/api/production/operation-policy"),
    (HttpMethod::Get, "/api/admin/production/operation-policy"),
    (HttpMethod::Post, "/api/admin/production/operation-policy/preview"),
    (HttpMethod::Post, "/api/admin/production/operation-policy/apply"),
    (HttpMethod::Get, "/api/production/projects"),
    (HttpMethod::Post, "/api/production/projects"),
    // Studio / Studio-AI / Studio-Music / Studio-Realtime / Project Graph
    (HttpMethod::Get, "/api/studio-ai/status"),
    (HttpMethod::Post, "/api/studio-ai/chat"),
    (HttpMethod::Post, "/api/studio-ai/chat/stream"),
    (HttpMethod::Get, "/api/studio-ai/openai-assist/status"),
    (HttpMethod::Get, "/api/studio-ai/openai-assist/free-quota-status"),
    (HttpMethod::Get, "/api/studio-ai/inference/status"),
    (HttpMethod::Get, "/api/studio-ai/media/status"),
    (HttpMethod::Get, "/api/studio-ai/motion/capabilities"),
    (HttpMethod::Get, "/api/studio-ai/3d/status"),
    (HttpMethod::Get, "/api/studio-ai/3d/smart-broker/presets"),
    (HttpMethod::Get, "/api/studio-ai/scenario-node/runtime-status"),
    (HttpMethod::Get, "/api/studio-ai/credit-cascade/status"),
    (HttpMethod::Get, "/api/studio-ai/layered-stage/status"),
    (HttpMethod::Get, "/api/studio-ai/comic-director/sessions"),
    (HttpMethod::Get, "/api/studio/ai/free-quota-status"),
    (HttpMethod::Get, "/api/studio/ai/monthly-credits/status"),
    (HttpMethod::Get, "/api/studio/ai/modes"),
    (HttpMethod::Post, "/api/studio/ai/monthly-credits/activity-reward"),
    (HttpMethod::Get, "/api/studio/space/access/space-1"),
    (HttpMethod::Get, "/api/studio/space/decoration/space-1/room"),
    (HttpMethod::Get, "/api/studio/space/furniture"),
    (HttpMethod::Get, "/api/studio/space/bookings/space-1"),
    (HttpMethod::Get, "/api/studio/space/waitlist/space-1"),
    (HttpMethod::Get, "/api/studio/space/gallery-likes/space-1"),
    (HttpMethod::Get, "/api/studio/shared-projects"),
    (HttpMethod::Get, "/api/studio/projects/p1/scene-cards"),
    (HttpMethod::Get, "/api/studio/strokes/tsh1"),
    (HttpMethod::Get, "/api/studio/strokes/ws"),
    (HttpMethod::Get, "/api/studio-music/status"),
    (HttpMethod::Post, "/api/studio-realtime/tickets"),
    (HttpMethod::Get, "/api/studio-project-library"),
    (HttpMethod::Get, "/api/studio-project-graph/approved-cut-changes"),
    (HttpMethod::Get, "/api/studio-project-graph/works/w1/world"),
    (HttpMethod::Get, "/api/studio-project-graph/projects/p1"),
    (HttpMethod::Get, "/api/studio-ecosystem/rbac/roles"),
    (HttpMethod::Get, "/api/studio-ecosystem/plaza/parties"),
    // Creator (trash / ext / captures / marketplace / uploads / analytics precedence)
    (HttpMethod::Get, "/api/creator/works"),
    (HttpMethod::Get, "/api/creator/trash"),
    (HttpMethod::Post, "/api/creator/works/w1/trash"),
    (HttpMethod::Post, "/api/creator/works/w1/restore"),
    (HttpMethod::Delete, "/api/creator/works/w1/permanent"),
    (HttpMethod::Get, "/api/creator/works/w1/production"),
    (HttpMethod::Get, "/api/creator/works/w1/pinned-review-shares"),
    (HttpMethod::Get, "/api/creator/pinned-review-shares/view"),
    (HttpMethod::Get, "/api/creator/studio/personal-kit"),
    (HttpMethod::Get, "/api/creator/marketplace/catalog"),
    (HttpMethod::Get, "/api/creator-marketplace/catalog"),
    (HttpMethod::Post, "/api/creator/uploads/sessions"),
    (HttpMethod::Get, "/api/creator/analytics"),
    (HttpMethod::Get, "/api/creator-support/projects"),
    (HttpMethod::Get, "/api/creator-ecosystem/collaboration/creators"),
    (HttpMethod::Get, "/api/creator-intelligence/status"),
    (HttpMethod::Get, "/api/creator-resources/providers"),
    // Community / Reviews / Feedback / Me / Commerce / Marketplace / Billing
    (HttpMethod::Get, "/api/community/participation/status"),
    (HttpMethod::Get, "/api/community/boards"),
    (HttpMethod::Get, "/api/community/posts"),
    (HttpMethod::Get, "/api/reviews"),
    (HttpMethod::Get, "/api/feedback/posts"),
    (HttpMethod::Get, "/api/me"),
    (HttpMethod::Get, "/api/commerce/config"),
    (HttpMethod::Get, "/api/marketplace/settlements/me"),
    (HttpMethod::Get, "/api/team-subscriptions"),
    (HttpMethod::Get, "/api/supporter-payments/config"),
    // Collaborations / B2B / Support / Messaging / Cloud / Fortune / Education / Integrations
    (HttpMethod::Get, "/api/collaborations/rooms"),
    (HttpMethod::Get, "/api/collaborations/posts"),
    (HttpMethod::Get, "/api/organizations/org-1/quotations"),
    (HttpMethod::Get, "/api/organizations/org-1/corporate-billing/report"),
    (HttpMethod::Get, "/api/customer-support/status"),
    (HttpMethod::Get, "/api/support/conversations"),
    (HttpMethod::Get, "/api/messages/threads"),
    (HttpMethod::Get, "/api/personal-cloud/status"),
    (HttpMethod::Post, "/api/fortune/source/zodiac"),
    (HttpMethod::Get, "/api/membership/catalog"),
    (HttpMethod::Get, "/api/membership/decorations/catalog"),
    (HttpMethod::Get, "/api/membership/growth-milestones"),
    (HttpMethod::Get, "/api/membership/operations/overview"),
    (HttpMethod::Get, "/api/education/lti/jwks"),
    (HttpMethod::Get, "/api/integrations/developer-manifest"),
    (HttpMethod::Get, "/api/integrations/connectors"),
    (HttpMethod::Get, "/api/promotions/posts"),
    (HttpMethod::Get, "/api/ip-governance/titles/t1/trust-seal"),
    (HttpMethod::Post, "/api/business/inquiries"),
    (HttpMethod::Get, "/api/legal/policies/terms-of-service"),
    (HttpMethod::Get, "/api/learning/youtube/search"),
    (HttpMethod::Get, "/api/research/status"),
    (HttpMethod::Post, "/api/analytics/traffic/page-view"),
    (HttpMethod::Get, "/api/og"),
    // Admin sub-domains + admin_console
    (HttpMethod::Get, "/api/admin/me"),
    (HttpMethod::Get, "/api/admin/dashboard"),
    (HttpMethod::Get, "/api/admin/audit-logs"),
    (HttpMethod::Get, "/api/admin/marketplace/settlements"),
    (HttpMethod::Get, "/api/admin/incident-status"),
    (HttpMethod::Get, "/api/admin/incidents"),
    (HttpMethod::Post, "/api/admin/incident-monitor/check"),
    (HttpMethod::Get, "/api/admin/supporter-payments/settings"),
    (HttpMethod::Get, "/api/admin/creator-support/applications"),
    (HttpMethod::Get, "/api/admin/creator-ecosystem/business-verifications"),
    (HttpMethod::Get, "/api/admin/business-plan"),
    (HttpMethod::Get, "/api/admin/quality/nestjs"),
    (HttpMethod::Get, "/api/admin/final-submission"),
    (HttpMethod::Get, "/api/admin/corporate-quotations"),
    (HttpMethod::Get, "/api/admin/corporate-billing/payments"),
    (HttpMethod::Get, "/api/admin/support/conversations"),
    (HttpMethod::Post, "/api/admin/chunked-uploads/purge-expired"),
    (HttpMethod::Get, "/api/admin/production-changes/captures"),
    (HttpMethod::Get, "/api/admin/workspaces/toonstudio"),
    (HttpMethod::Get, "/api/admin/membership/operations/policy-history"),
    (HttpMethod::Get, "/api/admin/membership/catalog"),
    (HttpMethod::Get, "/api/admin/education/licenses"),
    (HttpMethod::Get, "/api/admin/community-participation"),
    (HttpMethod::Get, "/api/admin/commerce/settings"),
    (HttpMethod::Post, "/api/admin/trash/purge-expired"),
    (HttpMethod::Get, "/api/admin/business-inquiries"),
    // Non-API realtime & negative / edge routes
    (HttpMethod::Get, "/socket.io/"),
    (HttpMethod::Get, "/studio-live/"),
    (HttpMethod::Get, "/studio-live-collab/"),
    (HttpMethod::Get, "/api/catalog/unknown"),
    (HttpMethod::Get, "/api/market/unknown"),
    (HttpMethod::Get, "/api/unknown"),
    (HttpMethod::Get, "///api//admin//me"),
    (HttpMethod::Get, "/"),
];

#[test]
fn first_and_second_segment_extraction_handles_standard_and_double_slash_paths() {
    assert_eq!(first_api_segment("/api/titles"), Some("titles"));
    assert_eq!(first_api_segment("/api/titles/123/reviews"), Some("titles"));
    assert_eq!(first_api_segment("/api/admin/me"), Some("admin"));
    assert_eq!(first_api_segment("///api//admin//me"), Some("admin"));
    assert_eq!(first_api_segment("/socket.io/"), None);
    assert_eq!(first_api_segment("/api"), None);
    assert_eq!(first_api_segment("/api/"), None);

    assert_eq!(second_api_segment("/api/admin/me"), Some("me"));
    assert_eq!(second_api_segment("///api//admin//me"), Some("me"));
    assert_eq!(second_api_segment("/api/studio/space/access"), Some("space"));
    assert_eq!(second_api_segment("/api/creator/works/w1/trash"), Some("works"));
    assert_eq!(second_api_segment("/api/admin"), None);
}

#[test]
fn first_segment_mixed_mode_predicate_matches_linear_oracle_across_all_routes_and_modes() {
    assert!(ROUTE_MATRIX.len() >= 120);
    let standalone_state = test_state(None);
    let mixed_state = test_state(Some("http://127.0.0.1:49999"));

    for (state_label, state) in [("standalone", &standalone_state), ("mixed", &mixed_state)] {
        for rust_db_auth in [true, false] {
            for auth_headers in [&[][..], &[("cookie", "toonstudio-auth-session=abc")][..]] {
                for (method, path) in ROUTE_MATRIX {
                    let req = make_req(method.clone(), path, auth_headers);
                    let actual =
                        will_definitely_handle_natively_in_mixed_mode(&req, state, rust_db_auth);
                    let expected = reference_linear_will_handle_natively(&req, state, rust_db_auth);
                    assert_eq!(
                        actual, expected,
                        "mismatch for {method:?} {path} (state={state_label}, rust_db_auth={rust_db_auth}, auth_hdrs={})",
                        !auth_headers.is_empty()
                    );
                }
            }
        }
    }
}

#[test]
fn route_precedence_and_dual_mode_native_dispatch_preserve_exact_semantics() {
    let state = test_state(None);
    let ctx = anon_ctx();

    // 1. `/api/titles/:id/reviews` beats generic `/api/titles/:id` in authoritative mode,
    //    and returns `None` (no fallback to title detail!) when `!rust_db_auth && pg_read.is_none()`.
    let reviews_req = make_req(HttpMethod::Get, "/api/titles/demo-title/reviews", &[]);
    let reviews_auth = route_native_request(&reviews_req, &ctx, None, None, None, &state, true)
        .expect("reviews ok")
        .expect("reviews handled in rust_db_auth=true");
    assert_eq!(reviews_auth.status, 200);
    if let ResponseBody::Bytes(b) = &reviews_auth.body {
        let json: serde_json::Value = serde_json::from_slice(b).unwrap();
        assert!(json.is_array(), "expected reviews JSON array: {json}");
    }
    let reviews_non_auth = route_native_request(&reviews_req, &ctx, None, None, None, &state, false)
        .expect("reviews non-auth ok");
    assert!(
        reviews_non_auth.is_none(),
        "without pg_read and rust_db_auth=false, /api/titles/:id/reviews must not fall into title detail"
    );

    // 2. `/api/production/operation-policy` & `/api/admin/production/operation-policy`
    //    beat `production_collaboration` and `admin_console` respectively
    for policy_path in [
        "/api/production/operation-policy",
        "/api/admin/production/operation-policy",
    ] {
        let op_policy_req = make_req(HttpMethod::Get, policy_path, &[]);
        let op_policy_res = route_native_request(&op_policy_req, &ctx, None, None, None, &state, true)
            .expect("operation_policy returns structured response")
            .unwrap_or_else(|| panic!("{policy_path} must be handled by operation_policy"));
        assert_eq!(op_policy_res.status, 403, "{policy_path}");
        assert!(op_policy_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store"));
        assert!(route_native_request(&op_policy_req, &ctx, None, None, None, &state, false)
            .expect("non-auth ok")
            .is_none());
    }

    // 3. `/api/production/organizations/:id/sso` beats `production_collaboration`
    let org_sso_req = make_req(
        HttpMethod::Get,
        "/api/production/organizations/org-1/sso/providers",
        &[],
    );
    let org_sso_err = route_native_request(&org_sso_req, &ctx, None, None, None, &state, true)
        .err()
        .expect("org sso requires auth via auth_extended_sso");
    assert_eq!(org_sso_err.status, 403);
    assert!(route_native_request(&org_sso_req, &ctx, None, None, None, &state, false)
        .expect("non-auth ok")
        .is_none());

    // 4. `/api/creator/works/:id/(trash|restore|permanent)` beats generic `creator_studio`
    for (method, path) in [
        (HttpMethod::Post, "/api/creator/works/w-1/trash"),
        (HttpMethod::Post, "/api/creator/works/w-1/restore"),
        (HttpMethod::Delete, "/api/creator/works/w-1/permanent"),
        (HttpMethod::Get, "/api/creator/trash"),
    ] {
        let req = make_req(method, path, &[]);
        let err = route_native_request(&req, &ctx, None, None, None, &state, true)
            .err()
            .unwrap_or_else(|| panic!("{path} handled by studio_team_trash (401/403)"));
        assert!(
            matches!(err.status, 401 | 403),
            "{path} expected 401/403, got {}",
            err.status
        );
        assert!(
            route_native_request(&req, &ctx, None, None, None, &state, false)
                .expect("non-auth ok")
                .is_none(),
            "{path} must return None when rust_db_auth=false"
        );
    }

    // 5. Public stateless catalog routes work even when `rust_db_auth = false` without auth headers
    for path in [
        "/api/membership/catalog",
        "/api/membership/decorations/catalog",
        "/api/membership/growth-milestones",
        "/api/studio-ecosystem/rbac/roles",
        "/api/studio/ai/modes",
        "/api/studio-ai/status",
        "/api/studio-ai/inference/status",
        "/api/studio-ai/3d/status",
        "/api/studio-ai/motion/capabilities",
    ] {
        let req = make_req(HttpMethod::Get, path, &[]);
        let res = route_native_request(&req, &ctx, None, None, None, &state, false)
            .expect("stateless ok")
            .unwrap_or_else(|| panic!("{path} must resolve natively when rust_db_auth=false"));
        assert_eq!(res.status, 200, "{path}");
    }

    // 6. Realtime endpoints resolve natively in both modes
    let sio = route_native_request(
        &make_req(HttpMethod::Get, "/socket.io/", &[]),
        &ctx,
        None,
        None,
        None,
        &state,
        true,
    )
    .expect("sio ok")
    .expect("sio handled");
    assert_eq!(sio.status, 400);

    let ws_http = route_native_request(
        &make_req(HttpMethod::Get, "/api/studio/strokes/ws", &[]),
        &ctx,
        None,
        None,
        None,
        &state,
        true,
    )
    .expect("ws ok")
    .expect("ws handled");
    assert_eq!(ws_http.status, 426);
}

#[test]
fn studio_project_graph_never_falls_through_to_in_memory_in_pg17_runtime() {
    let mut state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "pg17-direct",
    );
    state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
    assert!(state.rust_db_authoritative());
    assert!(state.config.is_pg17_domain_enabled("studio-project-graph"));

    let ctx = RequestContext {
        request_id: "req-pg17-graph".into(),
        auth_user: None,
        auth_source: None,
    };
    // 1) Without pg_rw: fail closed 503 DATABASE_UNAVAILABLE (never InMemoryStorage).
    let no_pool_err = route_native_request(
        &make_req(
            HttpMethod::Get,
            "/api/studio-project-graph/unported-endpoint",
            &[],
        ),
        &ctx,
        None,
        None,
        None,
        &state,
        true,
    )
    .err()
    .expect("unmatched path without pg_rw must fail closed 503");
    assert_eq!(no_pool_err.status, 503);
    assert_eq!(no_pool_err.body["code"], "DATABASE_UNAVAILABLE");
    assert!(no_pool_err
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control")
            && v == "private, no-store, max-age=0"));

    // 2) With pg_rw attached: unmatched path hits STUDIO_PROJECT_GRAPH_PG17_UNAVAILABLE,
    //    and core 18 routes enter handle_pg17_core (never studio_projects::handle(InMemoryStorage)).
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let closed_port = listener.local_addr().unwrap().port();
    drop(listener);
    let pool = crate::pg_rw::PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
        dsn: format!("postgres://app:pw@127.0.0.1:{closed_port}/app?sslmode=disable"),
        max_size: 1,
        connection_mode: crate::pg_tls::PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .unwrap();
    state.pg_rw = Some(Arc::new(pool));

    let unmatched = route_native_request(
        &make_req(
            HttpMethod::Get,
            "/api/studio-project-graph/unported-endpoint",
            &[],
        ),
        &ctx,
        None,
        None,
        None,
        &state,
        true,
    )
    .err()
    .expect("unmatched path in rust-pg17-runtime must fail closed 503");
    assert_eq!(unmatched.status, 503);
    assert_eq!(
        unmatched.body["code"],
        "STUDIO_PROJECT_GRAPH_PG17_UNAVAILABLE"
    );
    assert!(unmatched
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control")
            && v == "private, no-store, max-age=0"));

    let auth_ctx = RequestContext {
        request_id: "req-pg17-graph-auth".into(),
        auth_user: Some(crate::aes_gcm::VerifiedSession {
            user_id: "u-1".into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: Some(crate::security_middleware::AuthSource::Cookie),
    };
    let core_err = route_native_request(
        &make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1", &[]),
        &auth_ctx,
        None,
        None,
        None,
        &state,
        true,
    )
    .err()
    .expect("core route must hit handle_pg17_core and fail closed 503 against closed port");
    assert_eq!(core_err.status, 503);
    assert_eq!(core_err.body["code"], "DATABASE_UNAVAILABLE");
    assert_eq!(core_err.body["capability"], "studio-project-graph");
}

#[test]
fn health_live_responds_immediately_while_realtime_hub_mutex_is_held() {
    use std::sync::{mpsc, Arc};
    let state = Arc::new(test_state(None));
    let held = state.realtime_hub.inner.lock().unwrap();
    let state_bg = Arc::clone(&state);
    let (tx, rx) = mpsc::channel();
    let handle = std::thread::spawn(move || {
        let req = make_req(HttpMethod::Get, "/api/health/live", &[]);
        let ctx = RequestContext {
            request_id: "req-health-live".into(),
            auth_user: None,
            auth_source: None,
        };
        let status = route_native_request(&req, &ctx, None, None, None, &state_bg, true)
            .ok()
            .flatten()
            .map(|r| r.status);
        let _ = tx.send(status);
    });
    assert_eq!(rx.recv_timeout(std::time::Duration::from_millis(500)), Ok(Some(200)));
    drop(held);
    handle.join().unwrap();
}

#[test]
fn kmas_merge_on_access_handles_pg17_runtime_natively_and_preserves_mixed_proxy() {
    let mut pg17_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "pg17-direct",
    );
    pg17_state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
    let req = make_req(HttpMethod::Post, "/api/kmas/merge-on-access", &[]);
    let ctx = anon_ctx();

    // RustPg17Runtime handles POST /api/kmas/merge-on-access natively even when rust_db_auth=false
    assert!(will_definitely_handle_natively_in_mixed_mode(
        &req,
        &pg17_state,
        false
    ));
    for rust_db_auth in [false, true] {
        let res = route_native_request(&req, &ctx, None, None, None, &pg17_state, rust_db_auth)
            .expect("pg17 merge-on-access must not error with 503")
            .expect("pg17 merge-on-access must be handled natively");
        assert_eq!(res.status, 200);
        if let ResponseBody::Bytes(b) = &res.body {
            let body: serde_json::Value = serde_json::from_slice(b).unwrap();
            assert!(body.get("cacheTtlMs").is_some());
        }
    }

    // ?force=1 under RustPg17Runtime never returns 503 and fails closed on force cache bypass
    // (both with pg_read=None and with unreachable pg_read pool)
    pg17_state.kmas_merge.state.lock().unwrap().cache =
        Some(crate::routes::catalog_kmas_book::KmasMergeCacheEntry {
            completed_at_ms: crate::crypto::unix_timestamp_ms(),
            attempted: 2,
            matched: 1,
            updated: 0,
        });
    let force_req = make_req(HttpMethod::Post, "/api/kmas/merge-on-access?force=1", &[]);
    let auth_ctx = RequestContext {
        request_id: "req-kmas-force".into(),
        auth_user: Some(crate::aes_gcm::VerifiedSession {
            user_id: "u-non-admin".into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: Some(crate::security_middleware::AuthSource::Cookie),
    };
    for caller in [&ctx, &auth_ctx] {
        let res = route_native_request(&force_req, caller, None, None, None, &pg17_state, false)
            .expect("force request must not 503")
            .expect("handled natively");
        assert_eq!(res.status, 200);
        let forced_with_key = crate::routes::catalog_kmas_book::handle_merge_on_access_with_env(
            &force_req,
            caller,
            &pg17_state,
            &|k| (k == "KMAS_PRV_KEY").then(|| "test-key".into()),
        )
        .expect("no error")
        .expect("handled");
        assert_eq!(forced_with_key.status, 200);
        if let ResponseBody::Bytes(b) = &forced_with_key.body {
            let body: serde_json::Value = serde_json::from_slice(b).unwrap();
            assert_eq!(body["cached"], serde_json::json!(true));
        }
    }

    // With closed-port pg_read attached in RustPg17Runtime, ?force=1 still fails closed
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let closed_port = listener.local_addr().unwrap().port();
    drop(listener);
    let pg_read = crate::pg_read::PgReadPool::from_settings(&crate::pg_read::PgReadSettings {
        dsn: format!("postgres://app:pw@127.0.0.1:{closed_port}/app?sslmode=disable"),
        max_size: 1,
        connection_mode: crate::pg_tls::PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .unwrap();
    pg17_state.pg_read = Some(Arc::new(pg_read));
    let closed_pg_res = crate::routes::catalog_kmas_book::handle_merge_on_access_with_env(
        &force_req,
        &auth_ctx,
        &pg17_state,
        &|k| (k == "KMAS_PRV_KEY").then(|| "test-key".into()),
    )
    .expect("unreachable pg_read fails closed without 503")
    .expect("handled");
    assert_eq!(closed_pg_res.status, 200);
    if let ResponseBody::Bytes(b) = &closed_pg_res.body {
        let body: serde_json::Value = serde_json::from_slice(b).unwrap();
        assert_eq!(body["cached"], serde_json::json!(true));
    }

    // StranglerMixed mode preserves legacy proxy delegation when rust_db_auth=false
    let mixed_state = test_state(Some("http://127.0.0.1:49999"));
    assert!(!will_definitely_handle_natively_in_mixed_mode(
        &req,
        &mixed_state,
        false
    ));
    assert!(route_native_request(&req, &ctx, None, None, None, &mixed_state, false)
        .expect("mixed non-auth ok")
        .is_none());
}
