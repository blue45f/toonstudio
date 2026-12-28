use super::*;
use crate::http_types::{parse_request_target, HttpMethod};
use bytes::Bytes;

fn make_req(target: &str, headers: Vec<(String, String)>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Get,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers,
        body: Bytes::new(),
    }
}

#[test]
fn canonicalizes_sorted_queries_and_bypasses_search_ids_unsupported_and_overlength() {
    let a = make_req("/api/titles?sort=popular&limit=8", vec![]);
    let b = make_req("/api/titles?limit=8&sort=popular", vec![]);
    assert_eq!(
        canonicalize_titles_query(&a).as_deref(),
        Some("limit=8&sort=popular")
    );
    assert_eq!(canonicalize_titles_query(&a), canonicalize_titles_query(&b));
    assert_eq!(
        canonicalize_titles_query(&make_req("/api/titles?limit=999", vec![])).as_deref(),
        Some("limit=200")
    );
    for bypassed in [
        "/api/titles?q=alpha&limit=8",
        "/api/titles?q=",
        "/api/titles?ids=t1,t2",
        "/api/titles?ids=",
        "/api/titles?sort=unknown",
        "/api/titles?sort=popular&limit=abc",
        "/api/titles?sort=popular&utm_source=x",
        "/api/titles?limit=8&limit=12",
        "/api/titles?sort=popular&limit=8&x=12345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890",
    ] {
        assert_eq!(
            canonicalize_titles_query(&make_req(bypassed, vec![])),
            None,
            "expected bypass for {bypassed}"
        );
    }

    let ea = make_req(
        "/api/explore?sort=rating&genre=%ED%8C%90%ED%83%80%EC%A7%80,%EB%A1%9C%EB%A7%A8%EC%8A%A4&freeOnly=true",
        vec![],
    );
    let eb = make_req(
        "/api/explore?freeOnly=true&genres=%EB%A1%9C%EB%A7%A8%EC%8A%A4,%ED%8C%90%ED%83%80%EC%A7%80&sort=rating",
        vec![],
    );
    assert_eq!(canonicalize_explore_query(&ea), canonicalize_explore_query(&eb));
    assert_eq!(
        canonicalize_explore_query(&make_req("/api/explore?show=20", vec![])).as_deref(),
        Some("show=40")
    );
    for bypassed in [
        "/api/explore?q=abc",
        "/api/explore?ids=t1",
        "/api/explore?type=webtoon&types=webnovel",
        "/api/explore?show=401",
        "/api/explore?minRating=NaN",
        "/api/explore?freeOnly=yes",
        "/api/explore?genres=a%26b=c",
        "/api/explore?foo=bar",
    ] {
        assert_eq!(
            canonicalize_explore_query(&make_req(bypassed, vec![])),
            None,
            "expected explore bypass for {bypassed}"
        );
    }
    assert_eq!(
        canonicalize_home_query(&make_req("/api/home", vec![])).as_deref(),
        Some("")
    );
    assert_eq!(
        canonicalize_home_query(&make_req("/api/home?cb=1", vec![])),
        None
    );
}

#[test]
fn bounds_max_entries_value_bytes_total_bytes_ttl_and_generation() {
    let now = Instant::now();
    let ttl = Duration::from_secs(30);
    let cache = CatalogQueryCache::new();
    for i in 0..(MAX_ENTRIES + 5) {
        let key = format!("limit={}&sort=popular", i + 1);
        let payload = CachedCatalogPayload::from_json_bytes(format!(r#"{{"i":{i}}}"#).into());
        assert!(cache.insert_at(key, 1, payload, now, ttl));
    }
    assert_eq!(cache.len(), MAX_ENTRIES);
    assert_eq!(cache.evictions(), 5);
    for i in 0..5 {
        assert!(cache
            .get_at(&format!("limit={}&sort=popular", i + 1), 1, now, ttl)
            .is_none());
    }
    assert!(cache.get_at("limit=6&sort=popular", 1, now, ttl).is_some());

    // LRU: 최근 조회한 키(limit=6)는 보호되고 다음 오래된 키(limit=7)가 축출된다.
    let extra = CachedCatalogPayload::from_json_bytes(br#"{"extra":true}"#.to_vec());
    assert!(cache.insert_at("limit=200&sort=newest".into(), 1, extra, now, ttl));
    assert!(cache.get_at("limit=6&sort=popular", 1, now, ttl).is_some());
    assert!(cache.get_at("limit=7&sort=popular", 1, now, ttl).is_none());

    // TTL 만료 및 generation 변경 즉시 무효화.
    assert!(cache
        .get_at(
            "limit=6&sort=popular",
            1,
            now + Duration::from_secs(30),
            ttl
        )
        .is_none());
    assert!(cache.get_at("limit=6&sort=popular", 2, now, ttl).is_none());

    // MAX_VALUE_BYTES 초과 페이로드는 기존 캐시를 축출하지 않고 거부한다.
    let small = CatalogQueryCache::with_limits(4, 100, 220);
    assert!(small.insert_at(
        "k1".into(),
        1,
        CachedCatalogPayload::from_json_bytes(vec![b'a'; 40]),
        now,
        ttl
    ));
    assert!(!small.insert_at(
        "oversized".into(),
        1,
        CachedCatalogPayload::from_json_bytes(vec![b'b'; 120]),
        now,
        ttl
    ));
    assert_eq!(small.len(), 1);
    assert!(small.get_at("k1", 1, now, ttl).is_some());

    // MAX_TOTAL_BYTES 예산 초과 시 가장 오래된 엔트리를 순차 축출한다.
    assert!(small.insert_at(
        "k2".into(),
        1,
        CachedCatalogPayload::from_json_bytes(vec![b'c'; 60]),
        now,
        ttl
    ));
    assert!(small.insert_at(
        "k3".into(),
        1,
        CachedCatalogPayload::from_json_bytes(vec![b'd'; 60]),
        now,
        ttl
    ));
    assert!(small.total_bytes() <= 220);
    assert!(small.get_at("k1", 1, now, ttl).is_none());
    assert!(small.get_at("k3", 1, now, ttl).is_some());
}

#[test]
fn skips_insertion_for_no_store_viewer_and_zero_ttl_responses() {
    let default_slot = PinnedCatalogSlot::new();
    let query_cache = CatalogQueryCache::new();
    let req = make_req("/api/titles?sort=popular&limit=8", vec![]);
    let key = canonicalize_titles_query(&req);
    let mut builds = 0_usize;

    let res_no_ttl = serve_or_build_catalog_query(
        &req,
        true,
        false,
        1,
        0,
        key.clone(),
        &default_slot,
        &query_cache,
        || {
            builds += 1;
            br#"{"items":[]}"#.to_vec()
        },
    );
    assert!(res_no_ttl
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v.contains("no-store")));
    assert_eq!(query_cache.len(), 0);

    let res_viewer = serve_or_build_catalog_query(
        &req,
        true,
        true,
        1,
        30,
        key.clone(),
        &default_slot,
        &query_cache,
        || {
            builds += 1;
            br#"{"items":[]}"#.to_vec()
        },
    );
    assert_eq!(res_viewer.status, 200);
    assert!(res_viewer
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v.contains("no-store")));
    assert_eq!(query_cache.len(), 0);

    let cred_req = make_req(
        "/api/titles?sort=popular&limit=8",
        vec![("cookie".into(), "sid=secret".into())],
    );
    let res_cred = serve_or_build_catalog_query(
        &cred_req,
        true,
        false,
        1,
        30,
        key,
        &default_slot,
        &query_cache,
        || {
            builds += 1;
            br#"{"items":[]}"#.to_vec()
        },
    );
    assert!(res_cred
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v.contains("private")));
    assert_eq!(query_cache.len(), 0);
    assert_eq!(builds, 3);

    let mut no_store_res = HttpResponse::text(200, "application/json", b"{}".to_vec());
    no_store_res.set_header("Cache-Control", "no-store");
    assert!(!is_public_cacheable_response(&no_store_res));
    let mut err_res = HttpResponse::text(500, "application/json", b"{}".to_vec());
    err_res.set_header("Cache-Control", "public, max-age=30");
    assert!(!is_public_cacheable_response(&err_res));
}
