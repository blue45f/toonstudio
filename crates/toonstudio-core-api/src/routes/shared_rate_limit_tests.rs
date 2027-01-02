use super::*;
use crate::http_types::{parse_request_target, HttpMethod};
use bytes::Bytes;

fn test_config(edge_secret: Option<&str>) -> ServerConfig {
    ServerConfig::from_env_map(|key| match key {
        "CLOUDFLARE_EDGE_ORIGIN_SECRET" => edge_secret.map(str::to_string),
        _ => None,
    })
    .expect("valid test config")
}

fn req_with_headers(headers: &[(&str, &str)]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target("/api/titles");
    HttpRequest {
        method: HttpMethod::Get,
        raw_target: "/api/titles".to_string(),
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

#[test]
fn untrusted_clients_cannot_spoof_forwarded_headers() {
    let cfg = test_config(None);
    let peer = Some("127.0.0.1".parse::<IpAddr>().unwrap());
    let req = req_with_headers(&[
        ("cf-connecting-ip", "203.0.113.10"),
        ("x-forwarded-for", "198.51.100.20"),
        ("x-toonstudio-client-ip", "198.51.100.30"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip_with_env(&req, peer, &cfg, |_| String::new()),
        Some("127.0.0.1".to_string())
    );

    let secret = "edge-secret-0123456789abcdef0123456789";
    let secret_cfg = test_config(Some(secret));
    let wrong_secret_req = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, "wrong-secret-0123456789abcdef01234567"),
        ("cf-connecting-ip", "203.0.113.10"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip_with_env(&wrong_secret_req, peer, &secret_cfg, |_| {
            String::new()
        }),
        Some("127.0.0.1".to_string())
    );
}

#[test]
fn edge_authenticated_requests_require_flag_and_dedicated_client_ip_header() {
    let secret = "edge-secret-0123456789abcdef0123456789";
    let cfg = test_config(Some(secret));
    let peer = Some("10.0.0.2".parse::<IpAddr>().unwrap());

    // AUTH_EDGE_CLIENT_IP_ENABLED가 꺼져 있으면 cf-connecting-ip·최좌측 XFF를 신뢰하지 않는다.
    let cf_req = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, secret),
        ("cf-connecting-ip", "::ffff:203.0.113.42"),
        ("x-forwarded-for", "198.51.100.1, 10.0.0.1"),
        ("x-toonstudio-client-ip", "198.51.100.88"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip_with_env(&cf_req, peer, &cfg, |_| String::new()),
        Some("10.0.0.2".to_string())
    );

    // 플래그가 켜져 있어도 x-toonstudio-client-ip가 없으면 최좌측 XFF/CF 헤더로 폴백하지 않는다.
    let xff_only_req = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, secret),
        ("cf-connecting-ip", "203.0.113.42"),
        ("x-forwarded-for", "198.51.100.77, 172.70.0.1"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip_with_env(&xff_only_req, peer, &cfg, |key| {
            if key == "AUTH_EDGE_CLIENT_IP_ENABLED" {
                "true".to_string()
            } else {
                String::new()
            }
        }),
        Some("10.0.0.2".to_string())
    );

    let dedicated_req = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, secret),
        ("x-toonstudio-client-ip", "::ffff:198.51.100.88"),
        ("cf-connecting-ip", "172.70.0.9"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip_with_env(&dedicated_req, peer, &cfg, |key| {
            if key == "AUTH_EDGE_CLIENT_IP_ENABLED" {
                "true".to_string()
            } else {
                String::new()
            }
        }),
        Some("198.51.100.88".to_string())
    );
}

#[test]
fn authenticated_request_check_ignores_raw_x_user_id_header_and_peek_does_not_mutate() {
    let limiter = SharedRateLimiter::default();
    let req_spoof = req_with_headers(&[("x-user-id", "spoofed-attacker")]);
    assert!(limiter
        .peek_authenticated_request_now(&req_spoof, None, Some("198.51.100.1"))
        .is_none());
    assert_eq!(limiter.active_bucket_count(), 0);

    let now = unix_timestamp_ms();
    for idx in 0..30 {
        let spoof_header = format!("spoof-{idx}");
        let mut post_req = req_with_headers(&[("x-user-id", &spoof_header)]);
        post_req.method = HttpMethod::Post;
        post_req.raw_target = "/api/creator/review/test".to_string();
        assert!(limiter
            .check_authenticated_request(&post_req, None, Some("198.51.100.1"), now)
            .is_none());
    }
    assert_eq!(limiter.active_bucket_count(), 1);

    let mut blocked_req = req_with_headers(&[("x-user-id", "spoof-new")]);
    blocked_req.method = HttpMethod::Post;
    blocked_req.raw_target = "/api/creator/review/test".to_string();
    assert_eq!(
        limiter
            .peek_authenticated_request_now(&blocked_req, None, Some("198.51.100.1"))
            .map(|r| r.status),
        Some(429)
    );
    assert_eq!(
        limiter
            .check_authenticated_request(&blocked_req, None, Some("198.51.100.1"), now)
            .map(|r| r.status),
        Some(429)
    );
    // 검증된 세션 사용자 ID가 전달되면 별도 사용자 버킷으로 정상 허용된다.
    assert!(limiter
        .check_authenticated_request(&blocked_req, Some("verified-u1"), Some("198.51.100.1"), now)
        .is_none());
    assert_eq!(limiter.active_bucket_count(), 2);
}

#[test]
fn trusted_proxy_allowlist_walks_xff_right_to_left() {
    let cfg = test_config(None);
    let peer = Some("10.0.0.5".parse::<IpAddr>().unwrap());
    let req = req_with_headers(&[("x-forwarded-for", "198.51.100.1, 203.0.113.9, 10.0.0.5")]);
    let resolved = resolve_rate_limit_client_ip_with_env(&req, peer, &cfg, |key| match key {
        "AUTH_TRUSTED_PROXY_ENABLED" => "true".to_string(),
        "AUTH_TRUSTED_PROXY_IPS" => "10.0.0.5".to_string(),
        "AUTH_TRUSTED_CLIENT_IP_HEADER" => "x-forwarded-for".to_string(),
        _ => String::new(),
    });
    assert_eq!(resolved, Some("203.0.113.9".to_string()));
}

#[test]
fn sharded_rate_limiter_enforces_exact_global_cap_across_all_16_shards() {
    let limiter = SharedRateLimiter::new(5);
    let now = unix_timestamp_ms();
    for idx in 0..5 {
        let uid = format!("user-{idx}");
        assert_eq!(
            limiter.check("GET", "/api/titles", Some(&uid), None, now),
            RateLimitDecision::Allowed
        );
    }
    assert_eq!(limiter.active_bucket_count(), 5);
    assert!(matches!(
        limiter.check("GET", "/api/titles", Some("user-overflow"), None, now),
        RateLimitDecision::Limited { .. }
    ));
    assert_eq!(
        limiter.check("GET", "/api/titles", Some("user-0"), None, now),
        RateLimitDecision::Allowed
    );
    assert_eq!(
        limiter.check("GET", "/api/titles", Some("user-after"), None, now + WINDOW_MS + 1),
        RateLimitDecision::Allowed
    );
    let cached_cfg = ServerConfig::from_env_map(|k| match k {
        "AUTH_TRUSTED_PROXY_ENABLED" => Some("true".into()),
        "AUTH_TRUSTED_PROXY_IPS" => Some("10.0.0.5".into()),
        "AUTH_TRUSTED_CLIENT_IP_HEADER" => Some("x-forwarded-for".into()),
        _ => None,
    })
    .unwrap();
    let peer = Some("10.0.0.5".parse::<IpAddr>().unwrap());
    let req = req_with_headers(&[("x-forwarded-for", "198.51.100.1, 203.0.113.9, 10.0.0.5")]);
    assert_eq!(
        resolve_rate_limit_client_ip(&req, peer, &cached_cfg),
        Some("203.0.113.9".to_string())
    );
}

#[test]
fn production_ip_resolution_honors_edge_auth_max_hops_and_ipv6_mapped() {
    let secret = "edge-secret-0123456789abcdef0123456789";
    let cfg = ServerConfig::from_env_map(|k| match k {
        "CLOUDFLARE_EDGE_ORIGIN_SECRET" => Some(secret.into()),
        "AUTH_EDGE_CLIENT_IP_ENABLED" => Some("true".into()),
        "AUTH_TRUSTED_PROXY_ENABLED" => Some("true".into()),
        "AUTH_TRUSTED_PROXY_IPS" => Some("::ffff:10.0.0.5".into()),
        "AUTH_TRUSTED_CLIENT_IP_HEADER" => Some("x-forwarded-for".into()),
        "AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS" => Some("2".into()),
        _ => None,
    })
    .unwrap();
    let peer_v4 = Some("10.0.0.5".parse::<IpAddr>().unwrap());
    let peer_v6_mapped = Some("::ffff:10.0.0.5".parse::<IpAddr>().unwrap());
    let edge_req = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, secret),
        ("x-toonstudio-client-ip", "::ffff:198.51.100.88"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip(&edge_req, peer_v4, &cfg),
        Some("198.51.100.88".into())
    );
    let bad_edge = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, "wrong-secret-0123456789abcdef01234567"),
        ("x-toonstudio-client-ip", "198.51.100.88"),
    ]);
    assert_eq!(
        resolve_rate_limit_client_ip(&bad_edge, peer_v6_mapped, &cfg),
        Some("10.0.0.5".into())
    );
    let xff_ok = req_with_headers(&[("x-forwarded-for", "203.0.113.7, 10.0.0.5")]);
    assert_eq!(
        resolve_rate_limit_client_ip(&xff_ok, peer_v6_mapped, &cfg),
        Some("203.0.113.7".into())
    );
    let xff_too_many = req_with_headers(&[("x-forwarded-for", "198.51.100.1, 203.0.113.7, 10.0.0.5")]);
    assert_eq!(
        resolve_rate_limit_client_ip(&xff_too_many, peer_v4, &cfg),
        Some("10.0.0.5".into())
    );
    let invalid_hops_cfg = ServerConfig::from_env_map(|k| match k {
        "AUTH_TRUSTED_PROXY_ENABLED" => Some("true".into()),
        "AUTH_TRUSTED_PROXY_IPS" => Some("10.0.0.5".into()),
        "AUTH_TRUSTED_CLIENT_IP_HEADER" => Some("x-forwarded-for".into()),
        "AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS" => Some("0".into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(
        resolve_rate_limit_client_ip(&xff_ok, peer_v4, &invalid_hops_cfg),
        Some("10.0.0.5".into())
    );
}

#[test]
fn extract_client_ip_ignores_spoofed_headers_and_trusts_authenticated_edge() {
    use crate::security_middleware::extract_client_ip;
    let secret = "0123456789abcdef0123456789abcdef";
    let cfg = ServerConfig::from_env_map(|k| match k {
        "CLOUDFLARE_EDGE_ORIGIN_SECRET" => Some(secret.into()),
        _ => None,
    })
    .unwrap();
    let peer = "198.51.100.9".parse::<IpAddr>().ok();
    let spoofed = req_with_headers(&[
        ("cf-connecting-ip", "203.0.113.1"),
        ("x-forwarded-for", "203.0.113.2"),
        ("x-real-ip", "203.0.113.3"),
    ]);
    assert_eq!(extract_client_ip(&spoofed, peer, &cfg), "198.51.100.9");
    let bad_secret = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, "wrong-secret-0123456789abcdef0123"),
        ("cf-connecting-ip", "203.0.113.1"),
    ]);
    assert_eq!(extract_client_ip(&bad_secret, peer, &cfg), "198.51.100.9");
    let no_secret_cfg = ServerConfig::from_env_map(|_| None).unwrap();
    assert_eq!(extract_client_ip(&spoofed, peer, &no_secret_cfg), "198.51.100.9");
    assert_eq!(extract_client_ip(&spoofed, None, &no_secret_cfg), "unknown");
    let valid_edge = req_with_headers(&[
        (EDGE_ORIGIN_AUTH_HEADER, secret),
        ("cf-connecting-ip", "203.0.113.77"),
    ]);
    assert_eq!(extract_client_ip(&valid_edge, peer, &cfg), "203.0.113.77");
}

#[test]
fn concurrent_global_cap_and_single_flight_sweep_stay_consistent() {
    use std::sync::Arc;
    let limiter = Arc::new(SharedRateLimiter::new(12));
    let now = unix_timestamp_ms();
    let handles: Vec<_> = (0..8)
        .map(|t| {
            let lim = Arc::clone(&limiter);
            std::thread::spawn(move || {
                let mut ok = 0_usize;
                for i in 0..40 {
                    let uid = format!("t{t}-u{i}");
                    if lim.check("GET", "/api/titles", Some(&uid), None, now)
                        == RateLimitDecision::Allowed
                    {
                        ok += 1;
                    }
                }
                ok
            })
        })
        .collect();
    let admitted: usize = handles.into_iter().map(|h| h.join().unwrap()).sum();
    assert_eq!(admitted, 12);
    assert_eq!(limiter.active_bucket_count(), 12);
    assert_eq!(limiter.total_buckets.load(Ordering::Acquire), 12);

    let read_policy = RateLimitPolicy {
        group: RateLimitGroup::Read,
        limit: 1_800,
    };
    let new_key = bucket_key(RateLimitGroup::Read, Some("new-user"), None);
    // While all 12 buckets are active, peek reports 429 for a brand-new key.
    assert_eq!(limiter.peek_prepared(read_policy, new_key, now).map(|r| r.status), Some(429));
    // Once buckets expire, peek returns None without mutating total_buckets.
    assert!(limiter.peek_prepared(read_policy, new_key, now + WINDOW_MS + 1).is_none());
    assert_eq!(limiter.total_buckets.load(Ordering::Acquire), 12);

    assert_eq!(
        limiter.check("GET", "/api/titles", Some("after-exp"), None, now + WINDOW_MS + 1),
        RateLimitDecision::Allowed
    );
    assert!(!limiter.sweep_in_progress.load(Ordering::Acquire));
    assert_eq!(
        limiter.total_buckets.load(Ordering::Acquire),
        limiter.active_bucket_count()
    );
    // Zero-capacity limiter rejects cleanly in both check and peek.
    let zero = SharedRateLimiter::new(0);
    assert_eq!(zero.peek_prepared(read_policy, new_key, now).map(|r| r.status), Some(429));
    assert!(matches!(
        zero.check_prepared(read_policy, new_key, now),
        RateLimitDecision::Limited { .. }
    ));
}
