#![forbid(unsafe_code)]
//! `catalog_store` 단위 테스트.

use super::*;
use crate::gzip_inflate::inflate_gzip;

fn sample_title(id: &str, title: &str, views: f64, rating: f64, year: u32) -> CatalogTitle {
    CatalogTitle {
        id: id.into(),
        slug: id.into(),
        work_type: "webtoon".into(),
        title: title.into(),
        author: "작가A".into(),
        artist: None,
        genres: vec!["로맨스".into()],
        tags: vec!["회귀".into(), "사이다".into()],
        synopsis: "줄거리".into(),
        cover: None,
        cover_image: None,
        status: "ongoing".into(),
        age_rating: "all".into(),
        release_year: year,
        update_days: vec!["월".into()],
        availability: vec![AvailabilityEntry {
            platform_id: "naver".into(),
            pricing: "wait-free".into(),
            is_original: Some(true),
            url: None,
        }],
        stats: TitleStats {
            views,
            rating_avg: rating,
            rating_count: 200.0,
            trending_score: views * 0.5,
            ..TitleStats::default()
        },
        featured: true,
        adapted_from: None,
        total_episodes: None,
    }
}

#[test]
fn snapshot_preindexes_orders_coverage_and_serves_cached_gzip_and_304() {
    let store = CatalogStore::new();
    store.seed_for_test(vec![
        sample_title("t1", "Beta", 100.0, 4.9, 2023),
        sample_title("t2", "Alpha", 500.0, 4.1, 2025),
        sample_title("t3", "Gamma", 250.0, 4.6, 2024),
    ]);
    store.snapshot_read(None, |snap| {
        assert_eq!(snap.by_popular, vec![1, 2, 0]);
        assert_eq!(snap.by_rating, vec![0, 2, 1]);
        assert_eq!(snap.by_newest, vec![1, 2, 0]);
        assert_eq!(snap.by_title, vec![1, 0, 2]);
        assert_eq!(snap.available_platforms, vec![InternedStr::new("naver")]);
        assert_eq!(snap.static_platform_coverage["naver"], json!(3));
        assert!(snap.search_haystack(1).contains("alpha"));
        assert!(!snap.search_haystack(0).contains("alpha"));
        assert_eq!(snap.search_haystack(999), "");
        assert_eq!(snap.active_tags.len(), 2);
        assert_eq!(snap.active_tags[0].1, 3);
    });

    let pair_json = json!({"id":"p1","slug":"p1","type":"webtoon","title":"표지","cover":["oklch(0.45 0.14 35)","oklch(0.28 0.1 75)"]});
    let pair_title: CatalogTitle = serde_json::from_value(pair_json.clone()).unwrap();
    assert!(matches!(pair_title.cover, Some(TitleCover::Pair(_))));
    let ser_pair = serde_json::to_value(&pair_title).unwrap();
    assert_eq!(ser_pair["cover"], pair_json["cover"]);

    let raw_json = json!({"id":"p2","slug":"p2","type":"webtoon","title":"원본","cover":{"url":"https://example.invalid/c.png"}});
    let raw_title: CatalogTitle = serde_json::from_value(raw_json.clone()).unwrap();
    assert!(matches!(raw_title.cover, Some(TitleCover::Raw(_))));
    assert_eq!(serde_json::to_value(&raw_title).unwrap()["cover"], raw_json["cover"]);

    let raw = serde_json::to_vec(&json!({
        "items": (0..40).map(|i| json!({"id": format!("t-{i}"), "title": "웹툰 캐시 페이로드 테스트"})).collect::<Vec<_>>()
    }))
    .unwrap();
    let cached = CachedCatalogPayload::from_json_bytes(raw.clone());
    assert!(!cached.gzip.is_empty());
    assert!(cached.gzip.len() < cached.json.len());
    assert_eq!(inflate_gzip(&cached.gzip).unwrap(), raw);
    assert!(cached.etag.starts_with("W/\""));
    assert!(etag_matches(&cached.etag, &cached.etag));
    assert!(etag_matches(
        cached.etag.strip_prefix("W/").unwrap(),
        &cached.etag
    ));
    assert!(etag_matches("*", &cached.etag));

    let make_req = |headers: Vec<(String, String)>| HttpRequest {
        method: HttpMethod::Get,
        raw_target: "/api/home".into(),
        path: "/api/home".into(),
        normalized_lower_path: "/api/home".into(),
        raw_query: String::new(),
        query: HashMap::new(),
        headers,
        body: Bytes::new(),
    };
    let gz_res = serve_cached_catalog_payload(
        &make_req(vec![("accept-encoding".into(), "gzip".into())]),
        &cached,
        true,
    );
    assert_eq!(gz_res.status, 200);
    assert!(gz_res
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));

    let mut head_req = make_req(vec![("accept-encoding".into(), "gzip".into())]);
    head_req.method = HttpMethod::Head;
    let head_res = serve_cached_catalog_payload(&head_req, &cached, true);
    assert_eq!(head_res.status, 200);
    assert!(head_res
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
    assert!(head_res
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == &cached.etag));

    let not_mod = serve_cached_catalog_payload(
        &make_req(vec![("if-none-match".into(), cached.etag.clone())]),
        &cached,
        true,
    );
    assert_eq!(not_mod.status, 304);
    assert!(matches!(not_mod.body, ResponseBody::Bytes(ref b) if b.is_empty()));
}
