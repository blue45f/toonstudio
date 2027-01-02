#![forbid(unsafe_code)]

use super::*;
use crate::http_types::parse_request_target;
use bytes::Bytes;
use std::net::{IpAddr, Ipv4Addr};

fn make_req(method: HttpMethod, target: &str, headers: &[(&str, &str)]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let headers = headers.iter().map(|(k, v)| ((*k).to_string(), (*v).to_string())).collect();
    HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers, body: Bytes::new() }
}

#[test]
fn body_limit_normalizes_trailing_slashes() {
    assert_eq!(
        body_limit_for_path("/api/community/cafes/c1/attachments/a1/content/"),
        BODY_LIMIT_COMMUNITY_ATTACHMENT
    );
    assert_eq!(
        body_limit_for_path("/api/community/cafes/c1/attachments/a1/content///"),
        BODY_LIMIT_COMMUNITY_ATTACHMENT
    );
    assert_eq!(
        body_limit_for_path("/api/admin/ai-operations/"),
        BODY_LIMIT_ADMIN_AI_OPS
    );
    assert_eq!(
        body_limit_for_path("/api/community/participation/"),
        BODY_LIMIT_COMMUNITY_PARTICIPATION
    );
    assert_eq!(body_limit_for_path("/"), BODY_LIMIT_DEFAULT);
}

#[test]
fn format_exception_response_preserves_caller_no_store_cache_control_on_5xx() {
    let config = ServerConfig::from_env_map(|_| None).expect("config");
    let ctx = RequestContext {
        request_id: "req-cc".into(),
        auth_user: None,
        auth_source: None,
    };
    let cache_header = |res: &HttpResponse| {
        res.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
            .map(|(_, v)| v.as_ref().to_string())
    };

    let mut custom = database_unavailable_503("me");
    custom
        .headers
        .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    let res_custom = format_exception_response(custom, "/api/me", &ctx, &config);
    assert_eq!(
        cache_header(&res_custom).as_deref(),
        Some("private, no-store, max-age=0")
    );

    let mut upper = database_unavailable_503("me");
    upper
        .headers
        .push(("cache-control".into(), "private, NO-STORE".into()));
    let res_upper = format_exception_response(upper, "/api/me", &ctx, &config);
    assert_eq!(cache_header(&res_upper).as_deref(), Some("private, NO-STORE"));

    let res_default =
        format_exception_response(database_unavailable_503("me"), "/api/me", &ctx, &config);
    assert_eq!(cache_header(&res_default).as_deref(), Some("no-store"));

    let mut public = database_unavailable_503("me");
    public
        .headers
        .push(("Cache-Control".into(), "public, max-age=60".into()));
    let res_public = format_exception_response(public, "/api/me", &ctx, &config);
    assert_eq!(cache_header(&res_public).as_deref(), Some("no-store"));
}

#[test]
fn extract_client_ip_trusts_edge_headers_only_with_valid_edge_secret() {
    let secret = "edge-origin-secret-0123456789abcdef";
    let mut cfg = ServerConfig::from_env_map(|_| None).expect("config");
    cfg.edge_origin_secret = Some(secret.as_bytes().to_vec());
    let peer = Some(IpAddr::V4(Ipv4Addr::new(192, 0, 2, 55)));

    let trusted_cf = make_req(
        HttpMethod::Get,
        "/api/me",
        &[
            (EDGE_ORIGIN_AUTH_HEADER, secret),
            ("cf-connecting-ip", "::ffff:203.0.113.10"),
        ],
    );
    assert_eq!(extract_client_ip(&trusted_cf, peer, &cfg), "203.0.113.10");

    let spoofed = make_req(
        HttpMethod::Get,
        "/api/me",
        &[
            (EDGE_ORIGIN_AUTH_HEADER, "wrong-secret"),
            ("cf-connecting-ip", "203.0.113.10"),
            ("x-toonstudio-client-ip", "198.51.100.7"),
        ],
    );
    assert_eq!(extract_client_ip(&spoofed, peer, &cfg), "192.0.2.55");
    assert_eq!(extract_client_ip(&spoofed, None, &cfg), "unknown");

    cfg.rate_limit_env.edge_client_ip_enabled = true;
    let trusted_edge_ip = make_req(
        HttpMethod::Get,
        "/api/me",
        &[
            (EDGE_ORIGIN_AUTH_HEADER, secret),
            ("x-toonstudio-client-ip", "198.51.100.7"),
            ("cf-connecting-ip", "203.0.113.10"),
        ],
    );
    assert_eq!(extract_client_ip(&trusted_edge_ip, peer, &cfg), "198.51.100.7");
}

#[test]
fn csrf_protection_enforces_header_origin_fetch_metadata_and_form_callbacks() {
    let cfg = ServerConfig::from_env_map(|_| None).expect("config");

    let get_req = make_req(HttpMethod::Get, "/api/creator/works", &[]);
    assert!(check_csrf_protection(&get_req, Some(AuthSource::Cookie), &cfg, "r1").is_none());

    let hdr_req = make_req(HttpMethod::Post, "/api/creator/works", &[]);
    assert!(check_csrf_protection(&hdr_req, Some(AuthSource::Header), &cfg, "r2").is_none());

    let missing_hdr = make_req(HttpMethod::Post, "/api/auth/login", &[]);
    let rejected = check_csrf_protection(&missing_hdr, None, &cfg, "r3").expect("reject 403");
    assert_eq!(rejected.status, 403);
    assert!(rejected
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "no-store"));

    let bad_origin = make_req(HttpMethod::Post, "/api/creator/works", &[
        (CSRF_HEADER, CSRF_HEADER_VALUE), ("host", "app.example.test"), ("origin", "https://evil.example"),
    ]);
    assert_eq!(check_csrf_protection(&bad_origin, Some(AuthSource::Cookie), &cfg, "r4").expect("reject cross-origin").status, 403);

    let same_origin = make_req(HttpMethod::Post, "/api/creator/works", &[
        (CSRF_HEADER, CSRF_HEADER_VALUE), ("host", "app.example.test"), ("origin", "https://app.example.test"),
    ]);
    assert!(check_csrf_protection(&same_origin, Some(AuthSource::Cookie), &cfg, "r5").is_none());

    let fetch_meta_ok = make_req(HttpMethod::Post, "/api/creator/works", &[
        (CSRF_HEADER, CSRF_HEADER_VALUE), ("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "cors"),
    ]);
    assert!(check_csrf_protection(&fetch_meta_ok, Some(AuthSource::Cookie), &cfg, "r6").is_none());

    let auth_without_origin = make_req(HttpMethod::Post, "/api/auth/logout", &[
        (CSRF_HEADER, CSRF_HEADER_VALUE), ("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "cors"),
    ]);
    assert_eq!(check_csrf_protection(&auth_without_origin, Some(AuthSource::Cookie), &cfg, "r7").expect("auth mut requires origin").status, 403);

    let sso_cb = make_req(HttpMethod::Post, "/api/auth/sso/acme/callback", &[("content-type", "application/x-www-form-urlencoded; charset=utf-8")]);
    assert!(check_csrf_protection(&sso_cb, None, &cfg, "r8").is_none());

    let nested_sso_cb = make_req(HttpMethod::Post, "/api/auth/sso/a/b/callback", &[("content-type", "application/x-www-form-urlencoded")]);
    assert_eq!(check_csrf_protection(&nested_sso_cb, None, &cfg, "r9").expect("nested callback rejected").status, 403);
}
