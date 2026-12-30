#![forbid(unsafe_code)]

use super::super::strangler_proxy_upstream::UpstreamHost;
use super::*;
use std::io::Cursor;
use std::net::{IpAddr, Ipv6Addr};

fn decode_chunked_for_test(raw: &[u8]) -> Result<Bytes, ApiError> {
    let mut buf = BytesMut::new();
    let mut full = Vec::from(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n" as &[u8]);
    full.extend_from_slice(raw);
    let mut rdr = Cursor::new(full);
    let head = read_upstream_head(&mut rdr, &mut buf, MAX_HTTP_HEAD_BYTES)?;
    read_upstream_body(&mut rdr, &mut buf, &head, false)
}

#[test]
fn decode_chunked_http_body_rejects_overflow_and_truncated_chunks() {
    assert!(decode_chunked_for_test(b"ffffffffffffffff\r\nabc\r\n").is_err());
    assert!(decode_chunked_for_test(b"5\r\nabc").is_err());
    assert!(decode_chunked_for_test(b"3\r\nabc\r\n").is_err());
    assert!(decode_chunked_for_test(b"5\r\nabcdeXX0\r\n\r\n").is_err());
    assert_eq!(
        decode_chunked_for_test(b"3\r\nabc\r\n0\r\n\r\n")
            .unwrap()
            .as_ref(),
        b"abc"
    );
}

#[test]
fn upstream_origin_parses_ipv6_trailing_slash_and_https_cleanly() {
    let v6_default = UpstreamOrigin::parse("http://[::1]").unwrap();
    assert!(!v6_default.is_https);
    assert_eq!(v6_default.port, 80);
    assert_eq!(v6_default.host_header, "[::1]");
    assert_eq!(
        v6_default.host,
        UpstreamHost::Ip(IpAddr::V6(Ipv6Addr::LOCALHOST))
    );

    let v6_slash = UpstreamOrigin::parse("http://[::1]:4000/").unwrap();
    assert_eq!(v6_slash.port, 4000);
    assert_eq!(v6_slash.host_header, "[::1]:4000");

    let https_v6 = UpstreamOrigin::parse("https://[::1]/").unwrap();
    assert!(https_v6.is_https);
    assert_eq!(https_v6.port, 443);
    assert_eq!(https_v6.host_header, "[::1]");

    let https_dom = UpstreamOrigin::parse("https://legacy.example:8443/").unwrap();
    assert!(https_dom.is_https);
    assert_eq!(https_dom.port, 8443);
    assert_eq!(https_dom.host_header, "legacy.example:8443");

    let userinfo_url = format!(
        "{}://{}:{}@127.0.0.1:4000",
        "http", "sample_name", "sample_cred"
    );
    for bad in [
        "ftp://127.0.0.1:4000",
        userinfo_url.as_str(),
        "http://127.0.0.1:4000/extra",
        "http://127.0.0.1:4000?a=1",
        "not-a-url",
    ] {
        assert!(UpstreamOrigin::parse(bad).is_err(), "must reject {bad}");
    }
}

#[test]
fn sanitize_proxy_target_allows_urls_in_query_and_blocks_traversal() {
    let ok_req = HttpRequest {
        method: HttpMethod::Get,
        raw_target: "/api/cover?u=https://cdn.example/cover.jpg&w=480".into(),
        path: "/api/cover".into(),
        normalized_lower_path: "/api/cover".into(),
        raw_query: "u=https://cdn.example/cover.jpg&w=480".into(),
        query: Default::default(),
        headers: vec![],
        body: Vec::new().into(),
    };
    assert_eq!(
        sanitize_upstream_origin_target(&ok_req).unwrap(),
        "/api/cover?u=https://cdn.example/cover.jpg&w=480"
    );
    let ok_space = HttpRequest {
        raw_target: "/api/creator/file%20v1.2.png".into(),
        path: "/api/creator/file v1.2.png".into(),
        normalized_lower_path: "/api/creator/file v1.2.png".into(),
        raw_query: String::new(),
        ..ok_req.clone()
    };
    assert_eq!(
        sanitize_upstream_origin_target(&ok_space).unwrap(),
        "/api/creator/file%20v1.2.png"
    );

    for bad_target in [
        "//evil.example/steal",
        "http://evil.example/api/creator/x",
        "/api/creator/%2e./secret",
        "/api/creator/.%2e/secret",
        "/api/creator/%2E%2E/secret",
        "/api/creator/%252e./secret",
        "/api/creator/.%252e/secret",
        "/api/creator/..\\secret",
        "/api/creator/%5c..%5csecret",
        "/api/creator/..%5Csecret",
        "/api/creator/%2e/secret",
        "/api/creator/./secret",
        "/api/creator/%ff%2e%2e/secret",
        "/api/creator/%00/secret",
    ] {
        let bad_req = HttpRequest {
            raw_target: bad_target.into(),
            path: bad_target.into(),
            ..ok_req.clone()
        };
        assert!(
            sanitize_upstream_origin_target(&bad_req).is_err(),
            "must reject traversal/smuggling target {bad_target}"
        );
    }
}

#[test]
fn title_reviews_and_module_prefixes_fail_closed() {
    assert_eq!(
        identify_remaining_module("/api/titles/title-01/reviews"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/titles/title-01/reviews", false),
        Some("catalog-reviews")
    );
    assert_eq!(identify_remaining_module("/api/titles/reviews"), None);
    assert_eq!(identify_remaining_module("/api/titles//reviews"), None);
    assert_eq!(
        identify_remaining_module("/api/production/organizations/id/sso/providers"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode(
            "/api/production/organizations/id/sso/providers",
            false
        ),
        Some("organization-sso")
    );
    assert_eq!(identify_remaining_module("/api/auth/oauth/google"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/auth/oauth/google", false),
        Some("auth-oauth")
    );
    assert_eq!(identify_remaining_module("/api/unknown-module"), None);
    assert_eq!(identify_remaining_module("/studio-live"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/studio-live", false),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/studio-live-collab", false),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/socket.io", false),
        Some("studio-live")
    );
    assert_eq!(
        identify_remaining_module("/api/studio/projects/p1/scene-cards"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/studio/projects/p1/scene-cards", false),
        Some("studio-project-persistence")
    );
    assert_eq!(
        identify_remaining_module("/api/studio/shared-projects"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/studio/shared-projects", false),
        Some("studio-project-persistence")
    );
    assert_eq!(
        identify_remaining_module("/api/collaborations/hiring"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/collaborations/hiring", false),
        Some("collaboration")
    );
    assert_eq!(identify_remaining_module("/api/og"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/og", false),
        Some("og")
    );
    assert_eq!(identify_remaining_module("/api/auth/login"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/auth/login", false),
        Some("auth")
    );
}

#[test]
fn migrated_stateless_prefixes_are_absent_and_partial_prefixes_remain() {
    for removed in [
        "/api/go/ridi",
        "/api/cover",
        "/api/recommend",
        "/api/creator-resources/providers",
        "/api/learning/youtube/search",
        "/api/research/status",
        "/api/studio-music/status",
    ] {
        assert_eq!(
            identify_remaining_module_with_mode(removed, false),
            None,
            "{removed} must not fall through to strangler proxy"
        );
    }
    assert_eq!(identify_remaining_module("/api/cover"), None);
    assert_eq!(identify_remaining_module("/api/kmas/book-webtoons"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/kmas/book-webtoons", false),
        Some("catalog-kmas")
    );
    assert_eq!(
        identify_remaining_module("/api/admin/commerce/settings"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/commerce/settings", false),
        Some("commerce")
    );
    assert_eq!(
        identify_remaining_module("/api/studio-ai/layered-stage"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/studio-ai/layered-stage", false),
        Some("studio-ai")
    );
    assert_eq!(
        identify_remaining_module("/api/studio/ai/monthly-credits/status"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/studio/ai/monthly-credits/status", false),
        Some("studio-ai")
    );
    assert_eq!(
        identify_remaining_module("/api/studio-ai/scenario-node/projects"),
        None
    );
    for graduated_studio_ai in [
        "/api/studio-ai/motion/artifacts/123",
        "/api/studio-ai/3d/jobs",
        "/api/studio-ai/3d/artifacts/rev-1",
    ] {
        assert_eq!(identify_remaining_module(graduated_studio_ai), None);
        assert_eq!(
            identify_remaining_module_with_mode(graduated_studio_ai, false),
            Some("studio-ai")
        );
    }
    assert_eq!(
        identify_remaining_module("/api/studio-project-graph/acoustic"),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode("/api/studio-project-graph/acoustic", false),
        Some("studio-project-graph")
    );
}

#[test]
fn nest_controller_paths_take_precedence_over_generic_prefixes() {
    for (path, domain) in [
        ("/api/admin/quality/nestjs/status", "admin-nestjs-quality"),
        ("/api/admin/workspaces/toonstudio", "admin-workspace"),
        ("/api/admin/business-plan", "business-plan"),
        ("/api/admin/final-submission", "submission-review"),
        ("/api/admin/incident-monitor/check", "incident-alerts"),
        ("/api/admin/incident-status", "incident-alerts"),
        ("/api/admin/incidents/1/acknowledge", "incident-alerts"),
        ("/api/collaborations/rooms/42", "meeting"),
        ("/api/collaborations/career", "recruitment"),
        ("/api/collaborations/career-confirmations", "recruitment"),
        ("/api/collaborations/teams", "recruitment"),
        ("/api/creator/trash", "studio-team-trash"),
        (
            "/api/production/organizations/id/sso/providers",
            "organization-sso",
        ),
        (
            "/api/production/organizations/id/ssother",
            "production-collaboration",
        ),
        ("/api/collaborations/roomservice", "collaboration"),
    ] {
        assert_eq!(
            identify_remaining_module_with_mode(path, false),
            Some(domain),
            "{path}"
        );
    }
}

#[test]
fn native_ledgers_never_fall_through_to_broad_admin_proxy() {
    for (path, module) in [
        (
            "/api/admin/quality/nestjs/history/1",
            "admin-nestjs-quality",
        ),
        ("/api/admin/final-submission/save", "submission-review"),
        ("/api/creator-support/projects", "creator-support"),
        ("/api/admin/creator-support/applications", "creator-support"),
        ("/api/ip-governance/titles/x/trust-seal", "ip-governance"),
        ("/api/admin/business-plan/claim", "business-plan"),
        ("/api/creator-ecosystem/library/me", "creator-ecosystem"),
        (
            "/api/admin/creator-ecosystem/business-verifications",
            "creator-ecosystem",
        ),
        (
            "/api/studio/space/bookings/key",
            "studio-virtual-space-booking",
        ),
        (
            "/api/studio/space/waitlist/key",
            "studio-virtual-space-booking",
        ),
        (
            "/api/studio/space/gallery-likes/key",
            "studio-virtual-space-booking",
        ),
        ("/api/promotions/posts", "promotion"),
        ("/api/admin/trash/purge-expired", "studio-team-trash"),
        ("/api/creator/works/abc/trash", "studio-team-trash"),
        ("/api/creator/works/abc/restore", "studio-team-trash"),
        ("/api/creator/works/abc/permanent", "studio-team-trash"),
        (
            "/api/admin/production-changes/captures",
            "admin-production-changes",
        ),
        ("/api/admin/workspaces/toonstudio", "admin-workspace"),
        (
            "/api/admin/membership/operations/policy-history",
            "membership-operations",
        ),
        (
            "/api/membership/operations/overview",
            "membership-operations",
        ),
        ("/api/collaborations/rooms/42", "meeting"),
        ("/api/collaborations/career", "recruitment"),
        ("/api/collaborations/career-confirmations", "recruitment"),
        ("/api/collaborations/teams", "recruitment"),
        ("/api/collaborations/posts", "collaboration"),
        ("/api/collaborations/hiring/positions", "collaboration"),
        ("/api/organizations/org-1/quotations", "corporate-quotation"),
        ("/api/admin/corporate-quotations", "corporate-quotation"),
        (
            "/api/organizations/org-1/corporate-billing/report",
            "corporate-billing",
        ),
        ("/api/organizations/org-1/tax-invoices", "corporate-billing"),
        (
            "/api/organizations/org-1/corporate-payments",
            "corporate-billing",
        ),
        ("/api/admin/corporate-billing/payments", "corporate-billing"),
        ("/api/customer-support/ai-chat", "customer-support"),
        ("/api/support/conversations", "customer-support"),
        ("/api/admin/support/conversations", "customer-support"),
        ("/api/messages/threads", "messaging"),
        ("/api/webhooks/kakao/unlink", "webhooks"),
        ("/api/webhooks/naver/unlink", "webhooks"),
        (
            "/api/admin/chunked-uploads/purge-expired",
            "studio-chunked-upload",
        ),
        ("/api/fortune/tarot", "fortune"),
        ("/api/personal-cloud/status", "personal-cloud"),
        ("/api/studio-realtime/tickets", "studio-realtime-ticket"),
    ] {
        assert_eq!(identify_remaining_module(path), None, "{path}");
        assert_eq!(
            identify_remaining_module_with_mode(path, false),
            Some(module),
            "{path}"
        );
    }
    assert_eq!(identify_remaining_module("/api/admin/audit-logs"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/admin/audit-logs", false),
        Some("admin")
    );
    for path in [
        "/api/production/operation-policy",
        "/api/admin/production/operation-policy",
        "/api/admin/production/operation-policy/preview",
        "/api/admin/production/operation-policy/apply",
    ] {
        assert_eq!(
            identify_remaining_module_with_mode(path, true),
            None,
            "{path}"
        );
        assert_eq!(
            identify_remaining_module_with_mode(path, false),
            Some("operation-policy"),
            "{path}"
        );
    }
    assert_eq!(
        identify_remaining_module_with_mode("/api/production/operation-policy/not-a-route", false),
        None
    );
    assert_eq!(
        identify_remaining_module_with_mode(
            "/api/admin/production/operation-policy/not-a-route",
            false
        ),
        None
    );
    assert_eq!(identify_remaining_module("/api/production/projects"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/production/projects", false),
        Some("production-collaboration")
    );
    assert_eq!(identify_remaining_module("/api/education/lti/jwks"), None);
    assert_eq!(
        identify_remaining_module_with_mode("/api/education/lti/jwks", false),
        Some("education-lti")
    );
    for empty_org_path in [
        "/api/organizations//quotations",
        "/api/organizations//corporate-billing/report",
        "/api/organizations//tax-invoices",
        "/api/organizations//corporate-payments",
    ] {
        assert_eq!(
            identify_remaining_module(empty_org_path),
            None,
            "{empty_org_path}"
        );
        assert_eq!(
            identify_remaining_module_with_mode(empty_org_path, false),
            None,
            "{empty_org_path}"
        );
    }
}

#[test]
fn hybrid_mode_without_upstream_returns_501_not_migrated_yet() {
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    assert!(cfg.legacy_api_upstream_url.is_none());
    let ctx = RequestContext {
        request_id: "req_hybrid_test".into(),
        auth_user: None,
        auth_source: None,
    };
    for (target, expected_module) in [
        ("/socket.io", "studio-live"),
        (
            "/api/studio/projects/p1/scene-cards",
            "studio-project-persistence",
        ),
        ("/api/studio/shared-projects", "studio-project-persistence"),
    ] {
        let (path, normalized_lower_path, raw_query, query) =
            crate::http_types::parse_request_target(target);
        let req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: Bytes::new(),
        };
        let err = handle_with_mode(&req, &ctx, &cfg, false)
            .err()
            .expect("hybrid mode without upstream must return 501");
        assert_eq!(err.status, 501, "{target}");
        assert_eq!(err.body["code"], json!("NOT_MIGRATED_YET"), "{target}");
        assert_eq!(err.body["module"], json!(expected_module), "{target}");
    }
}

#[test]
fn pg17_domain_flag_bypasses_strangler_proxy_only_for_enabled_modules() {
    let dsn = "postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable";
    let canary_cfg = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
        "RUST_PG17_DOMAINS" => Some("business-inquiry".into()),
        "DATABASE_URL" => Some(dsn.into()),
        "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:3001".into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(
        identify_remaining_module_for_config("/api/business/inquiries", false, &canary_cfg),
        None
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/admin/business-inquiries", false, &canary_cfg),
        None
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/commerce/config", false, &canary_cfg),
        Some("commerce")
    );

    let default_mixed = ServerConfig::from_env_map(|_| None).unwrap();
    assert_eq!(
        identify_remaining_module_for_config("/api/business/inquiries", false, &default_mixed),
        Some("business-inquiry")
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/admin/business-inquiries", false, &default_mixed),
        Some("business-inquiry")
    );
    assert_eq!(
        identify_remaining_module_for_config(
            "/api/admin/business-inquiries/inq-1/status",
            false,
            &default_mixed
        ),
        Some("business-inquiry")
    );

    let all_pg17 = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
        "DATABASE_URL" => Some(dsn.into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(
        identify_remaining_module_for_config("/api/admin/dashboard", false, &all_pg17),
        None
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/commerce/config", false, &all_pg17),
        None
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/business/inquiries", false, &all_pg17),
        None
    );
    assert_eq!(
        identify_remaining_module_for_config("/api/admin/business-inquiries", false, &all_pg17),
        None
    );
}
