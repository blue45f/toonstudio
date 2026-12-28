#![forbid(unsafe_code)]
//! `apps/api/src/modules/og/og-page.test.ts` 동치성 검증 테스트.

use std::sync::atomic::{AtomicUsize, Ordering};

use bytes::Bytes;
use serde_json::{json, Value};

use super::public::{parse_public_share_path, PublicShareRoute};
use super::render::{
    canonical_catalog_slug, js_encode_uri_component, render_og_response,
    OgReadError, OgReaders, NOINDEX_PRIVATE_ROBOTS,
};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};

const CRAWLER: &str = "Googlebot/2.1";
const RESOURCE_ID: &str = "123e4567-e89b-42d3-a456-426614174000";

#[derive(Default)]
struct StubReaders {
    calls: AtomicUsize,
    title: Option<Result<Option<Value>, OgReadError>>,
    market: Option<Result<Option<Value>, OgReadError>>,
    author: Option<Result<Option<Value>, OgReadError>>,
    profile: Option<Result<Option<Value>, OgReadError>>,
    work: Option<Result<Option<Value>, OgReadError>>,
    series: Option<Result<Option<Value>, OgReadError>>,
    post: Option<Result<Option<Value>, OgReadError>>,
    cafe: Option<Result<Option<Value>, OgReadError>>,
    collab: Option<Result<Option<Value>, OgReadError>>,
    promo: Option<Result<Option<Value>, OgReadError>>,
}

impl StubReaders {
    fn take(&self, slot: &Option<Result<Option<Value>, OgReadError>>) -> Result<Option<Value>, OgReadError> {
        self.calls.fetch_add(1, Ordering::Relaxed);
        slot.clone().unwrap_or(Ok(None))
    }
}

impl OgReaders for StubReaders {
    fn read_title(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.title) }
    fn read_market_resource(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.market) }
    fn read_catalog_author(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.author) }
    fn read_creator_profile(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.profile) }
    fn read_creator_work(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.work) }
    fn read_creator_series(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.series) }
    fn read_community_post(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.post) }
    fn read_community_cafe(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.cafe) }
    fn read_collaboration_post(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.collab) }
    fn read_promotion_post(&self, _: &str) -> Result<Option<Value>, OgReadError> { self.take(&self.promo) }
}

fn og_req(target: &str, ua: &str) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Get,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![("user-agent".into(), ua.into())],
        body: Bytes::new(),
    }
}

fn header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
}

fn body_str(res: &HttpResponse) -> String {
    let ResponseBody::Bytes(ref b) = res.body else { panic!("expected bytes"); };
    String::from_utf8(b.to_vec()).unwrap()
}

#[test]
fn browser_shell_skips_readers_and_disables_cache() {
    let readers = StubReaders { title: Some(Ok(Some(json!({ "title": "unused" })))), ..Default::default() };
    let res = render_og_response(&og_req("/api/og?slug=test", "Mozilla/5.0"), "www.toonstudio.cloud", &readers);
    assert_eq!(res.status, 200);
    assert_eq!(header(&res, "cache-control"), Some("no-store"));
    assert_eq!(header(&res, "vary"), Some("User-Agent"));
    assert_eq!(header(&res, "x-toonstudio-og-source"), Some("render-core:site"));
    assert_eq!(readers.calls.load(Ordering::Relaxed), 0);
}

#[test]
fn title_canonicalizes_editions_handles_adult_robots_and_escapes_html() {
    assert_eq!(canonical_catalog_slug("mb-C000079357"), "rd-505107661");
    assert_eq!(canonical_catalog_slug("mb-C000079359"), "rd-505107661");
    assert_eq!(canonical_catalog_slug("other"), "other");
    assert_eq!(js_encode_uri_component("작품%20원문"), "%EC%9E%91%ED%92%88%2520%EC%9B%90%EB%AC%B8");

    let ed = StubReaders {
        title: Some(Ok(Some(json!({
            "slug": "mb-C000079357", "title": "선택한 판본", "synopsis": "이 판본의 소개",
            "author": "김 & 별", "genres": ["일상", "드라마"], "releaseYear": 2026,
            "coverImage": "/covers/public-work.png", "stats": { "ratingAvg": 4.8, "ratingCount": 120 },
        })))),
        ..Default::default()
    };
    let res = render_og_response(&og_req("/api/og?slug=mb-C000079357", CRAWLER), "https://attacker.invalid/p", &ed);
    let html = body_str(&res);
    assert_eq!(res.status, 200);
    assert_eq!(header(&res, "cache-control"), Some("public, max-age=300, s-maxage=86400"));
    assert_eq!(header(&res, "x-robots-tag"), None);
    assert!(html.contains(r#"rel="canonical" href="https://www.toonstudio.cloud/title/rd-505107661""#));
    assert!(html.contains(r#""@id":"https://www.toonstudio.cloud/title/rd-505107661#work""#));
    assert!(html.contains("<dt>작가</dt><dd>김 &amp; 별</dd>"));
    assert!(html.contains("<dt>평점</dt><dd>4.8 / 5 (120명 참여)</dd>"));
    assert!(html.contains(r#"src="https://www.toonstudio.cloud/covers/public-work.png""#));
    assert!(!html.contains("attacker.invalid"));

    let adult = StubReaders {
        title: Some(Ok(Some(json!({
            "title": "<img src=x onerror=\"alert(1)\">", "ageRating": "19",
            "synopsis": "</p><script>alert(2)</script>", "coverImage": "javascript:alert(1)",
        })))),
        ..Default::default()
    };
    let ares = render_og_response(&og_req("/api/og?slug=adult-title", CRAWLER), "www.toonstudio.cloud", &adult);
    let ahtml = body_str(&ares);
    assert_eq!(header(&ares, "x-robots-tag"), Some(NOINDEX_PRIVATE_ROBOTS));
    assert!(ahtml.contains(&format!(r#"<meta name="robots" content="{NOINDEX_PRIVATE_ROBOTS}" />"#)));
    assert!(ahtml.contains("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
    assert!(ahtml.contains(r#"src="https://www.toonstudio.cloud/og-web.png""#));
    assert!(!ahtml.contains("<script>alert(2)"));
    assert!(!ahtml.contains("javascript:alert(1)"));
}

#[test]
fn public_path_and_query_share_cover_creator_ranking_community_collab_promo() {
    assert_eq!(parse_public_share_path("/collaborate/new"), None);
    assert_eq!(parse_public_share_path("/collaborate/moderation"), None);
    assert_eq!(parse_public_share_path("/community/promote/new"), None);
    assert_eq!(parse_public_share_path("/create/series"), None);
    assert!(matches!(parse_public_share_path("/showcase/work/w1"), Some(PublicShareRoute::CreatorWork { canonical_path, .. }) if canonical_path == "/create/w1"));

    let cases: Vec<(&str, &str, &str, &str, StubReaders)> = vec![
        ("/api/og?publicPath=%2Franking", "public", "툰스튜디오 통합 랭킹", "https://test-canonical.com/ranking", StubReaders::default()),
        ("/api/og?publicPath=%2Fpencafe%2F%EB%B2%88%EC%97%AD%EC%9E%90", "public", "번역자 펜카페", "https://test-canonical.com/pencafe/%EB%B2%88%EC%97%AD%EC%9E%90", StubReaders::default()),
        ("/api/og?publicPath=%2Fshowcase%2Fwork%2Fwork-1", "public", "공유 제목 · 툰스튜디오", "https://test-canonical.com/create/work-1", StubReaders {
            work: Some(Ok(Some(json!({ "id": "work-1", "title": "공개 작품", "status": "published", "cover": "/covers/w.png", "author": { "name": "김작가" }, "doc": { "publication": { "visibility": "unlisted", "socialTitle": "공유 제목" } } })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fauthor%2F%EA%B9%80%EC%9E%91%EA%B0%80", "public", "김작가 작가", "https://test-canonical.com/author/%EA%B9%80%EC%9E%91%EA%B0%80", StubReaders {
            author: Some(Ok(Some(json!({ "author": "김작가", "genres": ["판타지"], "works": [{ "coverImage": "/covers/a.png" }] })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fu%2Fcreator-1", "public", "희준 창작자 프로필", "https://test-canonical.com/u/creator-1", StubReaders {
            profile: Some(Ok(Some(json!({ "id": "creator-1", "name": "희준", "bio": "웹툰 창작자", "avatar": "/a.png" })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fcreate%2Fseries%2Fseries-1", "public", "연재 작품", "https://test-canonical.com/create/series/series-1", StubReaders {
            series: Some(Ok(Some(json!({ "id": "series-1", "title": "연재 작품", "author": { "name": "시리즈 작가" }, "episodeList": [{ "status": "published" }] })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fcommunity%2Fpost%2Fpost-1", "public", "공개 토론", "https://test-canonical.com/community/post/post-1", StubReaders {
            post: Some(Ok(Some(json!({ "id": "post-1", "title": "공개 토론", "text": "함께 이야기해요", "scope": "title" })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fcommunity%2Fcafes%2Fopen-cafe", "public", "공개 카페", "https://test-canonical.com/community/cafes/open-cafe", StubReaders {
            cafe: Some(Ok(Some(json!({ "id": "cafe-1", "name": "공개 카페", "visibility": "public", "status": "active" })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fcollaborate%2Fjob-1", "public", "배경 작가 모집", "https://test-canonical.com/collaborate/job-1", StubReaders {
            collab: Some(Ok(Some(json!({ "id": "job-1", "title": "배경 작가 모집", "role": "background", "hidden": false, "status": "open", "expired": false, "details": { "description": "함께 제작해요" } })))),
            ..Default::default()
        }),
        ("/api/og?publicPath=%2Fcommunity%2Fpromote%2Fpromo-1", "public", "신작 소개 · 별의 거리", "https://test-canonical.com/community/promote/promo-1", StubReaders {
            promo: Some(Ok(Some(json!({ "post": { "id": "promo-1", "title": "신작 소개", "seriesTitle": "별의 거리", "hidden": false, "archived": false, "cover": "/c.png" } })))),
            ..Default::default()
        }),
        ("/api/og?staticPage=ranking", "ranking", "웹툰·웹소설 랭킹", "https://test-canonical.com/ranking", StubReaders::default()),
        ("/api/og?staticPage=play", "play", "웹툰 플레이그라운드", "https://test-canonical.com/play", StubReaders::default()),
        ("/api/og?creatorWorkId=work-1", "creator-work", "공개 작품", "https://test-canonical.com/create/work-1", StubReaders {
            work: Some(Ok(Some(json!({ "id": "work-1", "title": "공개 작품", "status": "published", "author": { "name": "김작가" } })))),
            ..Default::default()
        }),
        ("/api/og?authorName=%EC%84%9C%EC%97%B0", "catalog-author", "서연 작가", "https://test-canonical.com/author/%EC%84%9C%EC%97%B0", StubReaders {
            author: Some(Ok(Some(json!({ "author": "서연", "works": [{ "title": "작품" }] })))),
            ..Default::default()
        }),
        ("/api/og?communityPostId=post-1", "community-post", "토론 글", "https://test-canonical.com/community/post/post-1", StubReaders {
            post: Some(Ok(Some(json!({ "id": "post-1", "title": "토론 글", "scope": "title", "text": "내용" })))),
            ..Default::default()
        }),
    ];
    for (target, expected_source, expected_text, expected_url, readers) in cases {
        let res = render_og_response(&og_req(target, CRAWLER), "test-canonical.com", &readers);
        let html = body_str(&res);
        assert_eq!(res.status, 200, "{target}");
        let expected_hdr = format!("render-core:{expected_source}");
        assert_eq!(header(&res, "x-toonstudio-og-source"), Some(expected_hdr.as_str()), "{target}");
        assert!(html.contains(expected_text), "{target} missing {expected_text}");
        assert!(html.contains(&format!(r#"href="{expected_url}""#)), "{target} missing {expected_url}");
    }
}

#[test]
fn market_resource_and_private_or_error_states_match_nest_contract() {
    let market = StubReaders {
        market: Some(Ok(Some(json!({
            "id": RESOURCE_ID, "name": "먹선 </script><script>alert(1)</script>",
            "kind": "brush", "license": "cc-by-4.0", "resourceVersion": "1.2.0",
            "publisher": { "name": "김작가" }, "tags": ["잉크"],
        })))),
        ..Default::default()
    };
    let mres = render_og_response(&og_req(&format!("/api/og?marketResourceId={RESOURCE_ID}"), "Twitterbot"), "test-canonical.com", &market);
    let mhtml = body_str(&mres);
    assert_eq!(mres.status, 200);
    assert_eq!(header(&mres, "cache-control"), Some("no-store"));
    assert!(mhtml.contains("먹선 &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert!(mhtml.contains("https://creativecommons.org/licenses/by/4.0/"));

    let bad_market = StubReaders::default();
    assert_eq!(render_og_response(&og_req("/api/og?marketResourceId=../../metadata", CRAWLER), "www.toonstudio.cloud", &bad_market).status, 404);
    assert_eq!(bad_market.calls.load(Ordering::Relaxed), 0);

    let private_cases = vec![
        ("/api/og?publicPath=%2Fcreate%2Fprivate-work", StubReaders { work: Some(Ok(Some(json!({ "title": "비공개 작품", "status": "published", "doc": { "publication": { "visibility": "private" } } })))), ..Default::default() }),
        ("/api/og?publicPath=%2Fcommunity%2Fpost%2Fcafe-post", StubReaders { post: Some(Ok(Some(json!({ "title": "카페 전용 글", "scope": "cafe" })))), ..Default::default() }),
        ("/api/og?publicPath=%2Fcommunity%2Fcafes%2Fprivate-cafe", StubReaders { cafe: Some(Ok(Some(json!({ "name": "비공개 카페", "visibility": "private", "status": "active" })))), ..Default::default() }),
        ("/api/og?publicPath=%2Fcollaborate%2Fclosed", StubReaders { collab: Some(Ok(Some(json!({ "title": "마감 공고", "hidden": false, "status": "closed", "expired": false })))), ..Default::default() }),
        ("/api/og?publicPath=%2Fcommunity%2Fpromote%2Fhidden", StubReaders { promo: Some(Ok(Some(json!({ "post": { "title": "숨김 홍보", "hidden": true, "archived": false } })))), ..Default::default() }),
        ("/api/og?slug=..", StubReaders::default()),
    ];
    for (target, readers) in private_cases {
        let res = render_og_response(&og_req(target, CRAWLER), "www.toonstudio.cloud", &readers);
        assert_eq!(res.status, 404, "{target}");
        assert_eq!(header(&res, "x-robots-tag"), Some(NOINDEX_PRIVATE_ROBOTS));
        assert_eq!(header(&res, "cache-control"), Some("no-store"));
        assert_eq!(header(&res, "retry-after"), None);
        assert!(!body_str(&res).contains(r#"rel="canonical""#));
    }

    let down = StubReaders { title: Some(Err(OgReadError::Unavailable)), ..Default::default() };
    let res503 = render_og_response(&og_req("/api/og?slug=missing", CRAWLER), "www.toonstudio.cloud", &down);
    assert_eq!(res503.status, 503);
    assert_eq!(header(&res503, "retry-after"), Some("60"));
    assert_eq!(header(&res503, "cache-control"), Some("no-store"));
    assert_eq!(header(&res503, "x-robots-tag"), Some(NOINDEX_PRIVATE_ROBOTS));
    assert!(body_str(&res503).contains("잠시 후 다시 확인해 주세요."));
}
