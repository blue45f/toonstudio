use bytes::Bytes;
use serde_json::{json, Value};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use toonstudio_core_api::crypto::{hex_encode, Sha256Hasher};
use toonstudio_core_api::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
use toonstudio_core_api::routes::shared_rate_limit::{
    bucket_key, bucket_key_for_ip, extract_raw_pathname, policy_for, RateLimitDecision,
    RateLimitGroup, RateLimitPolicy, SharedRateLimiter, DEFAULT_MAXIMUM_BUCKETS,
    IDENTITY_KIND_IPV4, IDENTITY_KIND_IPV6, IDENTITY_KIND_RAW_CLIENT, IDENTITY_KIND_UNKNOWN,
    IDENTITY_KIND_USER, RATE_LIMITED_CODE, RATE_LIMITED_MESSAGE, WINDOW_MS,
};

fn build_request(method: &str, raw_target: &str, headers: Vec<(&str, &str)>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(raw_target);
    HttpRequest {
        method: HttpMethod::parse(method),
        raw_target: raw_target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        body: Bytes::new(),
    }
}

fn header_value<'a>(res: &'a toonstudio_core_api::http_types::HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

fn body_json(res: &toonstudio_core_api::http_types::HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(bytes) => serde_json::from_slice(bytes).expect("valid JSON body"),
        _ => panic!("expected byte response body"),
    }
}

fn expected_framed_sha256_hex(group: RateLimitGroup, kind: u8, payload: &[u8]) -> String {
    let mut hasher = Sha256Hasher::new();
    hasher.update(&[group.tag(), kind]);
    hasher.update(&(payload.len() as u64).to_be_bytes());
    hasher.update(payload);
    hex_encode(&hasher.finalize())
}

#[test]
fn constants_and_bucket_key_match_length_delimited_binary_sha256_contract() {
    assert_eq!(WINDOW_MS, 60_000);
    assert_eq!(DEFAULT_MAXIMUM_BUCKETS, 20_000);

    let user_key = bucket_key(RateLimitGroup::Write, Some("creator-a"), Some("203.0.113.9"));
    assert_eq!(std::mem::size_of_val(&user_key), 32);
    assert_eq!(
        hex_encode(&user_key),
        expected_framed_sha256_hex(RateLimitGroup::Write, IDENTITY_KIND_USER, b"creator-a")
    );
    assert_eq!(
        user_key,
        bucket_key_for_ip(
            RateLimitGroup::Write,
            Some("creator-a"),
            Some(IpAddr::V4(Ipv4Addr::new(203, 0, 113, 9))),
        )
    );

    let ip_key = bucket_key(RateLimitGroup::GuestToken, None, Some("203.0.113.9"));
    let ip_v6_mapped = bucket_key(RateLimitGroup::GuestToken, None, Some("::ffff:203.0.113.9"));
    let ip_direct = bucket_key_for_ip(
        RateLimitGroup::GuestToken,
        None,
        Some(IpAddr::V4(Ipv4Addr::new(203, 0, 113, 9))),
    );
    assert_eq!(ip_key, ip_v6_mapped);
    assert_eq!(ip_key, ip_direct);
    assert_eq!(
        hex_encode(&ip_key),
        expected_framed_sha256_hex(
            RateLimitGroup::GuestToken,
            IDENTITY_KIND_IPV4,
            &[203, 0, 113, 9],
        )
    );

    let v6_addr = Ipv6Addr::new(0x2001, 0x0db8, 0, 0, 0, 0, 0, 1);
    let v6_key = bucket_key(RateLimitGroup::Read, None, Some("2001:db8::1"));
    assert_eq!(
        v6_key,
        bucket_key_for_ip(RateLimitGroup::Read, None, Some(IpAddr::V6(v6_addr)))
    );
    assert_eq!(
        hex_encode(&v6_key),
        expected_framed_sha256_hex(RateLimitGroup::Read, IDENTITY_KIND_IPV6, &v6_addr.octets())
    );

    let empty_user_fallback = bucket_key(RateLimitGroup::Read, Some(""), None);
    assert_eq!(
        hex_encode(&empty_user_fallback),
        expected_framed_sha256_hex(RateLimitGroup::Read, IDENTITY_KIND_UNKNOWN, &[])
    );

    let empty_ip_fallback = bucket_key(RateLimitGroup::StudioEcosystem, None, Some(""));
    assert_eq!(
        hex_encode(&empty_ip_fallback),
        expected_framed_sha256_hex(RateLimitGroup::StudioEcosystem, IDENTITY_KIND_UNKNOWN, &[])
    );

    let non_ip_raw = bucket_key(RateLimitGroup::Write, None, Some("edge-opaque-token"));
    assert_eq!(
        hex_encode(&non_ip_raw),
        expected_framed_sha256_hex(
            RateLimitGroup::Write,
            IDENTITY_KIND_RAW_CLIENT,
            b"edge-opaque-token",
        )
    );

    // 길이 구분 프레이밍 충돌 방지: 사용자 "a:b", "ip:203.0.113.9", 그룹/IP 경계 교차 금지
    assert_ne!(
        bucket_key(RateLimitGroup::Write, Some("a:b"), None),
        bucket_key(RateLimitGroup::Read, Some("a:b"), None)
    );
    assert_ne!(
        bucket_key(RateLimitGroup::Write, Some("203.0.113.9"), None),
        bucket_key(RateLimitGroup::Write, None, Some("203.0.113.9"))
    );
    assert_ne!(
        bucket_key(RateLimitGroup::Read, Some("ip:unknown"), None),
        bucket_key(RateLimitGroup::Read, None, None)
    );
    assert_ne!(
        bucket_key(RateLimitGroup::Write, Some("a\0b"), None),
        bucket_key(RateLimitGroup::Write, Some("a"), Some("b"))
    );
}

#[test]
fn cross_path_write_budget_shares_group_separates_read_and_resets_after_window() {
    let limiter = SharedRateLimiter::default();
    let mut at = 1_000_u64;

    for idx in 0..600 {
        let path = if idx % 2 == 0 {
            "/api/fortune/source/zodiac"
        } else {
            "/api/community/posts"
        };
        assert_eq!(
            limiter.check("POST", path, Some("creator-a"), Some("203.0.113.9"), at),
            RateLimitDecision::Allowed
        );
    }

    let blocked = limiter
        .check_request(
            &build_request("POST", "/api/fortune/source/zodiac", vec![("x-user-id", "creator-a")]),
            Some("203.0.113.9"),
            at,
        )
        .expect("601st write should be rejected");
    assert_eq!(blocked.status, 429);
    assert_eq!(header_value(&blocked, "Retry-After"), Some("60"));
    assert_eq!(
        body_json(&blocked),
        json!({
            "statusCode": 429,
            "code": RATE_LIMITED_CODE,
            "message": RATE_LIMITED_MESSAGE,
        })
    );

    // 같은 사용자의 읽기 요청과 다른 사용자의 쓰기 요청은 별도 버킷이다.
    assert_eq!(
        limiter.check(
            "GET",
            "/api/integrations/developer-manifest",
            Some("creator-a"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
    assert_eq!(
        limiter.check(
            "POST",
            "/api/fortune/source/zodiac",
            Some("creator-b"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );

    // Retry-After 올림 검증: 1,001ms 남으면 2초, 1,000ms·1ms 남으면 1초.
    assert_eq!(
        limiter.check(
            "POST",
            "/api/community/posts",
            Some("creator-a"),
            Some("203.0.113.9"),
            59_999,
        ),
        RateLimitDecision::Limited {
            retry_after_secs: 2
        }
    );
    assert_eq!(
        limiter.check(
            "POST",
            "/api/community/posts",
            Some("creator-a"),
            Some("203.0.113.9"),
            60_000,
        ),
        RateLimitDecision::Limited {
            retry_after_secs: 1
        }
    );
    at = 60_999;
    let one_sec = limiter
        .check_request(
            &build_request("POST", "/api/community/posts", vec![("x-user-id", "creator-a")]),
            Some("203.0.113.9"),
            at,
        )
        .expect("still inside window at 60_999ms");
    assert_eq!(header_value(&one_sec, "Retry-After"), Some("1"));

    // 윈도 만료 시 카운터 초기화.
    at = 61_000;
    assert_eq!(
        limiter.check(
            "POST",
            "/api/fortune/source/zodiac",
            Some("creator-a"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
}

#[test]
fn read_budget_shares_paths_includes_get_head_options_and_uses_ip_identity() {
    let limiter = SharedRateLimiter::default();
    let at = 1_000_u64;

    for idx in 0..1_800 {
        let (method, path) = match idx % 3 {
            0 => ("GET", "/api/integrations/developer-manifest"),
            1 => ("HEAD", "/api/community/posts"),
            _ => ("OPTIONS", "/api/integrations/developer-manifest"),
        };
        assert_eq!(
            limiter.check(method, path, None, Some("203.0.113.9"), at),
            RateLimitDecision::Allowed
        );
    }

    assert_eq!(
        limiter.check("get", "/api/community/posts", None, Some("203.0.113.9"), at),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
    // 중복 x-user-id 헤더는 단일 문자열이 아니므로 JS 계약과 동일하게 IP 신원으로 폴백한다.
    let dup_user_req = build_request(
        "HEAD",
        "/api/community/posts",
        vec![("x-user-id", "user-1"), ("X-User-Id", "user-2")],
    );
    let dup_blocked = limiter
        .check_request(&dup_user_req, Some("203.0.113.9"), at)
        .expect("duplicate x-user-id must fall back to limited IP bucket");
    assert_eq!(dup_blocked.status, 429);

    // 다른 IP와 같은 IP의 일반 쓰기는 분리된다.
    assert_eq!(
        limiter.check("GET", "/api/community/posts", None, Some("198.51.100.7"), at),
        RateLimitDecision::Allowed
    );
    assert_eq!(
        limiter.check(
            "POST",
            "/api/fortune/source/zodiac",
            None,
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
    // 대문자 단일 x-user-id 헤더도 정상적으로 사용자 버킷을 탄다.
    let upper_user_req = build_request(
        "GET",
        "/api/community/posts",
        vec![("X-User-Id", "creator-c")],
    );
    assert!(limiter
        .check_request(&upper_user_req, Some("203.0.113.9"), at)
        .is_none());
}

#[test]
fn guest_token_and_studio_ecosystem_groups_respect_precedence_and_limits() {
    let guest_paths = [
        "/api/creator/review/tok/feedback",
        "/api/studio-ecosystem/handoff/guest-links/pins",
        "/api/version-shares/abc",
        "/api/pinned-review-shares/abc",
        "/api/public-reviews/abc",
        "/api/rights-certificate/abc",
    ];
    for path in guest_paths {
        assert_eq!(
            policy_for("POST", path),
            Some(RateLimitPolicy {
                group: RateLimitGroup::GuestToken,
                limit: 30,
            }),
            "{path}"
        );
        assert_eq!(
            policy_for("GET", path),
            Some(RateLimitPolicy {
                group: RateLimitGroup::GuestToken,
                limit: 120,
            }),
            "{path}"
        );
    }

    assert_eq!(
        policy_for("PATCH", "/api/studio-ecosystem/projects/1"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::StudioEcosystem,
            limit: 120,
        })
    );
    assert_eq!(
        policy_for("OPTIONS", "/api/studio-ecosystem/projects/1"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::StudioEcosystem,
            limit: 600,
        })
    );

    let limiter = SharedRateLimiter::default();
    for _ in 0..30 {
        assert_eq!(
            limiter.check(
                "POST",
                "/api/studio-ecosystem/handoff/guest-links/pins",
                None,
                Some("203.0.113.9"),
                1_000,
            ),
            RateLimitDecision::Allowed
        );
    }
    assert_eq!(
        limiter.check(
            "POST",
            "/api/studio-ecosystem/handoff/guest-links/pins",
            None,
            Some("203.0.113.9"),
            1_000,
        ),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
    // 같은 IP라도 다른 사용자와 일반 studio-ecosystem 버킷은 남아 있다.
    assert_eq!(
        limiter.check(
            "POST",
            "/api/creator/review/token/feedback",
            Some("user-b"),
            Some("203.0.113.9"),
            1_000,
        ),
        RateLimitDecision::Allowed
    );
    for _ in 0..120 {
        assert_eq!(
            limiter.check(
                "POST",
                "/api/studio-ecosystem/projects/1",
                None,
                Some("203.0.113.9"),
                1_000,
            ),
            RateLimitDecision::Allowed
        );
    }
    assert_eq!(
        limiter.check(
            "POST",
            "/api/studio-ecosystem/projects/1",
            None,
            Some("203.0.113.9"),
            1_000,
        ),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
}

#[test]
fn health_and_events_stream_are_excluded_but_health_suffix_routes_are_limited() {
    let excluded = [
        "/api/health",
        "/api/health/live",
        "/api/health/ready",
        "/health",
        "/health/live",
        "/health/ready",
        "///API//Health///Live/",
        "/api/studio-ecosystem/events/stream",
        "/events/stream",
    ];
    let limiter = SharedRateLimiter::default();
    for path in excluded {
        assert_eq!(policy_for("GET", path), None, "{path}");
        for _ in 0..1_900 {
            assert_eq!(
                limiter.check("GET", path, None, Some("203.0.113.9"), 1_000),
                RateLimitDecision::Allowed
            );
        }
    }

    // trailing slash가 붙은 events/stream, 더 긴 health 하위 경로, health로 끝나는 일반 경로는 제외하지 않는다.
    assert_eq!(
        policy_for("GET", "/api/studio-ecosystem/events/stream/"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::StudioEcosystem,
            limit: 600,
        })
    );
    assert_eq!(
        policy_for("GET", "/api/health/live/extra"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::Read,
            limit: 1_800,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/community/posts/health"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::Write,
            limit: 600,
        })
    );

    for _ in 0..600 {
        assert_eq!(
            limiter.check("POST", "/api/community/posts/health", None, Some("203.0.113.9"), 1_000),
            RateLimitDecision::Allowed
        );
    }
    assert_eq!(
        limiter.check("POST", "/api/community/posts/health", None, Some("203.0.113.9"), 1_000),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
}

#[test]
fn percent_encoding_and_malformed_sequences_cannot_bypass_policy() {
    assert_eq!(
        policy_for("POST", "/api/%63reator/review/token"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::GuestToken,
            limit: 30,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/%43reator/review/token"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::GuestToken,
            limit: 30,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/studio-ecosystem/handoff%2Fguest-links/pins"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::GuestToken,
            limit: 30,
        })
    );
    assert_eq!(
        policy_for("GET", "/api/STUDIO%2DECOSYSTEM/items"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::StudioEcosystem,
            limit: 600,
        })
    );
    assert_eq!(policy_for("GET", "/api/health%2flive"), None);
    assert_eq!(
        policy_for("GET", "/api/studio-ecosystem/events%2fstream"),
        None
    );
    assert_eq!(
        policy_for("POST", "/api/health%2F..%2Fcommunity%2Fposts"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::Write,
            limit: 600,
        })
    );
    // 잘못된 퍼센트 시퀀스·잘못된 UTF-8·잘린 시퀀스는 소문자 원문으로 분류한다.
    assert_eq!(
        policy_for("POST", "/api/%ZZ/health"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::Write,
            limit: 600,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/creator/review/%E0%A4%A"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::GuestToken,
            limit: 30,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/creator/review/%2"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::GuestToken,
            limit: 30,
        })
    );
    assert_eq!(
        policy_for("POST", "/api/%63reator/review/%2"),
        Some(RateLimitPolicy {
            group: RateLimitGroup::Write,
            limit: 600,
        })
    );

    assert_eq!(
        extract_raw_pathname("/api/community/posts?tab=hot#top"),
        "/api/community/posts"
    );
    assert_eq!(
        extract_raw_pathname("https://www.toonstudio.cloud/api/health/ready?verbose=1"),
        "/api/health/ready"
    );
    assert_eq!(extract_raw_pathname(""), "/");
}

#[test]
fn maximum_buckets_protects_active_identities_and_reuses_expired_slots() {
    let mut at = 1_000_u64;
    let limiter = SharedRateLimiter::new(1);

    assert_eq!(
        limiter.check(
            "GET",
            "/api/integrations/developer-manifest",
            Some("creator-a"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
    assert_eq!(limiter.active_bucket_count(), 1);
    assert_eq!(
        limiter.check(
            "GET",
            "/api/integrations/developer-manifest",
            Some("creator-b"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
    // 기존 활성 신원은 계속 허용된다.
    assert_eq!(
        limiter.check(
            "GET",
            "/api/community/posts",
            Some("creator-a"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
    assert_eq!(limiter.active_bucket_count(), 1);

    at = 61_000;
    assert_eq!(
        limiter.check(
            "GET",
            "/api/integrations/developer-manifest",
            Some("creator-b"),
            Some("203.0.113.9"),
            at,
        ),
        RateLimitDecision::Allowed
    );
    assert_eq!(limiter.active_bucket_count(), 1);

    let zero_cap = SharedRateLimiter::new(0);
    assert_eq!(
        zero_cap.check("GET", "/api/community/posts", None, Some("203.0.113.9"), at),
        RateLimitDecision::Limited {
            retry_after_secs: 60
        }
    );
}
