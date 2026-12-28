//! 트래픽 수집 · OG 크롤러 · Strangler Fig 프록시 · `toonstudio-rust-db` 파일 WAL 복구 통합 테스트.

#![forbid(unsafe_code)]

mod common;

use common::{base_config, signup_and_login, spawn_server, KeepAliveClient};
use serde_json::json;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use toonstudio_core_api::catalog_store::CatalogTitle;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::CoreApiApp;

#[test]
fn traffic_analytics_og_and_strangler_proxy() {
    let (app, handle) = spawn_server(base_config());
    let sample_title: CatalogTitle = serde_json::from_value(json!({
        "id": "og-work-1",
        "slug": "ink-studio",
        "type": "webtoon",
        "title": "잉크 스튜디오",
        "author": "서연",
        "synopsis": "크롤러 OG 테스트 작품",
        "genres": ["드라마"],
        "tags": ["스튜디오"],
        "releaseYear": 2026
    }))
    .expect("og title");
    app.state().catalog.seed_for_test(vec![sample_title]);

    let mut client = KeepAliveClient::connect(handle.addr());
    let no_proof = client.send(
        "POST",
        "/api/analytics/traffic/page-view",
        &[],
        br#"{"path":"/explore","visitorId":"visitor_0123456789ab","sessionId":"session_0123456789ab"}"#,
    );
    assert_eq!(no_proof.status, 403);

    let dnt_res = client.send(
        "POST",
        "/api/analytics/traffic/page-view",
        &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("DNT", "1")],
        br#"{"path":"/explore","visitorId":"visitor_0123456789ab","sessionId":"session_0123456789ab"}"#,
    );
    assert_eq!(dnt_res.status, 202);
    assert_eq!(
        dnt_res.json(),
        json!({ "accepted": false, "excluded": true })
    );

    let ok_pv = client.send(
        "POST",
        "/api/analytics/traffic/page-view",
        &[
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("User-Agent", "Mozilla/5.0 Chrome/130.0"),
        ],
        br#"{"path":"/explore","visitorId":"visitor_0123456789ab","sessionId":"session_0123456789ab"}"#,
    );
    assert_eq!(ok_pv.status, 202);
    assert_eq!(ok_pv.json()["accepted"], json!(true));

    let crawler_og = client.send(
        "GET",
        "/api/og?slug=ink-studio",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(crawler_og.status, 200);
    assert_eq!(
        crawler_og.header("x-toonstudio-og-source"),
        Some("render-core:title")
    );
    assert!(crawler_og
        .header("vary")
        .is_some_and(|v| v.contains("User-Agent")));
    assert!(crawler_og.text().contains("잉크 스튜디오"));

    let browser_og = client.send(
        "GET",
        "/api/og?slug=ink-studio",
        &[("User-Agent", "Mozilla/5.0 Chrome/130.0")],
        &[],
    );
    assert_eq!(browser_og.status, 200);
    assert_eq!(browser_og.header("cache-control"), Some("no-store"));
    assert_eq!(
        browser_og.header("x-toonstudio-og-source"),
        Some("render-core:site")
    );

    let unknown_creator = client.send("GET", "/api/creator/dashboard", &[], &[]);
    assert_eq!(unknown_creator.status, 404);
    let native_reviews = client.send("GET", "/api/titles/og-work-1/reviews", &[], &[]);
    assert_eq!(native_reviews.status, 200);
    assert_eq!(native_reviews.json(), json!([]));
    let native_org_sso = client.send(
        "GET",
        "/api/production/organizations/org-1/sso/providers",
        &[],
        &[],
    );
    assert_eq!(native_org_sso.status, 403);
    let unknown_oauth_root = client.send("GET", "/api/auth/oauth/google", &[], &[]);
    assert_eq!(unknown_oauth_root.status, 404);
    let bare_socket = client.send("GET", "/socket.io/", &[], &[]);
    assert_eq!(bare_socket.status, 400);
    assert_eq!(bare_socket.json()["code"], json!(0));
    assert_eq!(bare_socket.json()["message"], json!("Transport unknown"));
    drop(client);
    handle.shutdown();

    let upstream_listener = TcpListener::bind("127.0.0.1:0").expect("bind mock upstream");
    let upstream_addr = upstream_listener.local_addr().unwrap();
    let up_thread = thread::spawn(move || {
        if let Ok((mut s, _)) = upstream_listener.accept() {
            let mut buf = [0u8; 2048];
            let _ = s.read(&mut buf);
            let body = br#"{"upstream":"nestjs-legacy","ok":true}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = s.write_all(resp.as_bytes());
            let _ = s.write_all(body);
        }
    });

    let mut proxy_cfg = base_config();
    proxy_cfg.legacy_api_upstream_url = Some(format!("http://{upstream_addr}"));
    let (_p_app, p_handle) = spawn_server(proxy_cfg);
    let mut p_client = KeepAliveClient::connect(p_handle.addr());
    let proxied = p_client.send("GET", "/api/creator/dashboard", &[], &[]);
    assert_eq!(proxied.status, 200);
    assert_eq!(
        proxied.header("x-toonstudio-proxy"),
        Some("strangler-legacy")
    );
    assert_eq!(
        proxied.json(),
        json!({ "upstream": "nestjs-legacy", "ok": true })
    );
    drop(p_client);
    p_handle.shutdown();
    let _ = up_thread.join();
}

#[test]
fn native_ranking_og_preserves_both_public_crawler_metadata_contracts() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let origin = "https://www.toonstudio.cloud";
    let canonical = format!("{origin}/ranking");
    let cases = [
        (
            "/api/og?staticPage=ranking",
            "웹툰·웹소설 랭킹",
            "지금 주목받는 웹툰과 웹소설 순위를 플랫폼과 장르별로 살펴보세요.",
            "ItemList",
            "/brand/toonstudio-og.png",
            "웹툰·웹소설 랭킹",
            "render-core:ranking",
        ),
        (
            "/api/og?publicPath=%2Franking",
            "툰스튜디오 통합 랭킹",
            "웹툰과 웹소설의 인기, 평점, 관심 흐름을 살펴보세요.",
            "CollectionPage",
            "/og-web.png",
            "툰스튜디오 통합 랭킹 공유 이미지",
            "render-core:public",
        ),
    ];
    for (target, name, desc, schema, image_path, alt, source) in cases {
        let res = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        let title = format!("{name} · 툰스튜디오");
        let image = format!("{origin}{image_path}");
        assert_eq!(res.status, 200, "{target}");
        assert_eq!(res.header("x-toonstudio-og-source"), Some(source));
        assert_eq!(
            res.header("cache-control"),
            Some("public, max-age=300, s-maxage=86400")
        );
        assert_eq!(res.header("vary"), Some("User-Agent"));
        assert_eq!(res.header("x-robots-tag"), None);
        let html = res.text();
        for expected in [
            format!("<title>{title}</title>"),
            format!(r#"<meta name="description" content="{desc}" />"#),
            format!(r#"<link rel="canonical" href="{canonical}" />"#),
            r#"<meta property="og:type" content="website" />"#.to_string(),
            format!(r#"<meta property="og:title" content="{title}" />"#),
            format!(r#"<meta property="og:description" content="{desc}" />"#),
            format!(r#"<meta property="og:url" content="{canonical}" />"#),
            format!(r#"<meta property="og:image" content="{image}" />"#),
            format!(r#"<meta property="og:image:alt" content="{alt}" />"#),
            r#"<meta name="twitter:card" content="summary_large_image" />"#.to_string(),
            format!(r#"<meta name="twitter:title" content="{title}" />"#),
            format!(r#"<meta name="twitter:description" content="{desc}" />"#),
            format!(r#"<meta name="twitter:image" content="{image}" />"#),
        ] {
            assert!(html.contains(&expected), "{target}: {expected}");
        }
        assert!(!html.contains("noindex"));
        let structured = html
            .split_once(r#"<script type="application/ld+json">"#)
            .and_then(|(_, body)| body.split_once("</script>"))
            .expect("ranking structured data")
            .0;
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(structured).expect("valid ranking JSON-LD"),
            json!({
                "@context": "https://schema.org",
                "@type": schema,
                "name": name,
                "description": desc,
                "url": canonical.as_str(),
            }),
        );
    }

    let both = client.send(
        "GET",
        "/api/og?publicPath=%2Franking&staticPage=ranking",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(both.status, 200);
    assert_eq!(both.header("x-toonstudio-og-source"), Some("render-core:public"));
    assert!(both.text().contains("툰스튜디오 통합 랭킹 · 툰스튜디오"));

    let browser = client.send(
        "GET",
        "/api/og?staticPage=ranking",
        &[("User-Agent", "Mozilla/5.0 Chrome/130.0")],
        &[],
    );
    assert_eq!(browser.status, 200);
    assert_eq!(browser.header("cache-control"), Some("no-store"));
    assert_eq!(browser.header("x-toonstudio-og-source"), Some("render-core:site"));
    let market = client.send(
        "GET",
        "/api/og?marketPage=home&publicPath=%2Franking&staticPage=ranking",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(market.header("x-toonstudio-og-source"), Some("render-core:market"));
    let other_public = client.send(
        "GET",
        "/api/og?publicPath=%2Fexplore&staticPage=ranking",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(other_public.header("x-toonstudio-og-source"), Some("render-core:public"));
    assert!(other_public.text().contains("툰스튜디오 /explore"));
    for target in [
        "/api/og?publicPath=%2Franking%2Fmissing&staticPage=ranking",
        "/api/og?staticPage=ranking-missing",
    ] {
        let missing = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        assert_eq!(missing.status, 404);
        assert_eq!(missing.header("cache-control"), Some("no-store"));
        assert_eq!(missing.header("x-robots-tag"), Some("noindex,nofollow,noarchive"));
    }
    drop(client);
    handle.shutdown();
}

#[test]
fn native_author_og_reads_real_indexed_author_and_artist_works() {
    let (app, handle) = spawn_server(base_config());
    let titles: Vec<CatalogTitle> = [
        json!({
            "id": "author-og-a", "slug": "author-og-a", "type": "webtoon", "title": "첫 작품",
            "author": "서연", "genres": ["공포", "드라마", "로맨스"],
            "coverImage": "/covers/first.png",
        }),
        json!({
            "id": "author-og-b", "slug": "author-og-b", "type": "webtoon", "title": "둘째 작품",
            "author": "서연", "artist": "민호%20", "genres": ["액션", "코미디"],
            "coverImage": "http://example.test/cover.png",
        }),
    ].into_iter().map(|value| serde_json::from_value(value).expect("indexed catalog work")).collect();
    app.state().catalog.seed_for_test(titles);
    let mut client = KeepAliveClient::connect(handle.addr());
    let origin = "https://www.toonstudio.cloud";
    let cases = [
        ("/api/og?authorName=%EC%84%9C%EC%97%B0", "서연", "%EC%84%9C%EC%97%B0", 2, "공포 · 드라마 · 로맨스 · 액션", "/covers/first.png", false),
        ("/api/og?authorName=%E1%84%89%E1%85%A5%E1%84%8B%E1%85%A7%E1%86%AB", "서연", "%EC%84%9C%EC%97%B0", 2, "공포 · 드라마 · 로맨스 · 액션", "/covers/first.png", false),
        ("/api/og?publicPath=%2Fauthor%2F%25EC%2584%259C%25EC%2597%25B0", "서연", "%EC%84%9C%EC%97%B0", 2, "공포 · 드라마 · 로맨스", "/covers/first.png", true),
        ("/api/og?publicPath=%2Fauthor%2F%EC%84%9C%EC%97%B0", "서연", "%EC%84%9C%EC%97%B0", 2, "공포 · 드라마 · 로맨스", "/covers/first.png", true),
        ("/api/og?authorName=%EB%AF%BC%ED%98%B8%2520", "민호%20", "%EB%AF%BC%ED%98%B8%2520", 1, "액션 · 코미디", "/brand/toonstudio-og.png", false),
        ("/api/og?publicPath=%2Fauthor%2F%25EB%25AF%25BC%25ED%2598%25B8%252520", "민호%20", "%EB%AF%BC%ED%98%B8%2520", 1, "액션 · 코미디", "/og-web.png", true),
    ];
    for (target, name, encoded_name, count, genres, image_path, public) in cases {
        let res = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        let url = format!("{origin}/author/{encoded_name}");
        let title = format!("{name} 작가 · 툰스튜디오");
        let description = format!("{name} 작가의 작품 {count}편 · {genres}");
        let image = format!("{origin}{image_path}");
        let alt = if public { format!("{name} 작가 작품") } else { format!("{name} 작가 작품 모음") };
        let og_type = if public { "website" } else { "profile" };
        assert_eq!(res.status, 200, "{target}");
        assert_eq!(res.header("x-toonstudio-og-source"), Some(if public { "render-core:public" } else { "render-core:catalog-author" }));
        assert_eq!(res.header("cache-control"), Some("public, max-age=300, s-maxage=86400"));
        assert_eq!(res.header("vary"), Some("User-Agent"));
        assert_eq!(res.header("x-robots-tag"), None);
        let html = res.text();
        for expected in [
            format!("<title>{title}</title>"),
            format!(r#"<link rel="canonical" href="{url}" />"#),
            format!(r#"<meta name="description" content="{description}" />"#),
            format!(r#"<meta property="og:type" content="{og_type}" />"#),
            format!(r#"<meta property="og:url" content="{url}" />"#),
            format!(r#"<meta property="og:image" content="{image}" />"#),
            format!(r#"<meta property="og:image:alt" content="{alt}" />"#),
            format!(r#"<meta name="twitter:image" content="{image}" />"#),
        ] {
            assert!(html.contains(&expected), "{target}: {expected}");
        }
        assert!(!html.contains("noindex"));
        let structured = html
            .split_once(r#"<script type="application/ld+json">"#)
            .and_then(|(_, body)| body.split_once("</script>"))
            .expect("author structured data").0;
        let expected = if public {
            json!({ "@context": "https://schema.org", "@type": "ProfilePage", "name": format!("{name} 작가"), "description": description, "url": url })
        } else {
            json!({ "@context": "https://schema.org", "@type": "CollectionPage", "name": alt, "description": description, "url": url,
                "about": { "@type": "Person", "name": name }, "numberOfItems": count })
        };
        assert_eq!(serde_json::from_str::<serde_json::Value>(structured).expect("valid author JSON-LD"), expected);
    }
    for target in [
        "/api/og?authorName=",
        "/api/og?authorName=unknown",
        "/api/og?publicPath=%2Fauthor%2Funknown&authorName=%EC%84%9C%EC%97%B0",
    ] {
        let res = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        assert_eq!(res.status, 404);
        assert_eq!(res.header("cache-control"), Some("no-store"));
        assert_eq!(res.header("x-robots-tag"), Some("noindex,nofollow,noarchive"));
    }
    drop(client);
    handle.shutdown();
}

/// 운영(혼합 모드)에서 네이티브 OG 렌더러가 요청을 가로채면 작가·랭킹처럼 그 렌더러가
/// 모르는 공개 페이지가 검색 로봇에 404로 나가고, 판본의 대표 주소도 빠진다.
#[test]
fn mixed_mode_forwards_every_crawler_page_to_the_nest_og_renderer() {
    let targets = [
        "/api/og?staticPage=ranking",
        "/api/og?publicPath=%2Franking",
        "/api/og?authorName=%EC%84%9C%EC%97%B0",
        "/api/og?publicPath=%2Fauthor%2F%EC%84%9C%EC%97%B0",
        "/api/og?creatorWorkId=work-1",
        "/api/og?communityPostId=post-1",
        "/api/og?slug=mb-C000079357",
    ];
    let upstream_listener = TcpListener::bind("127.0.0.1:0").expect("bind mock upstream");
    let upstream_addr = upstream_listener.local_addr().unwrap();
    let up_thread = thread::spawn(move || {
        let mut heads = Vec::new();
        for _ in 0..targets.len() {
            let (mut s, _) = upstream_listener.accept().expect("accept proxied request");
            let mut head = Vec::new();
            let mut buf = [0u8; 2048];
            while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = s.read(&mut buf).expect("read proxied request");
                assert!(n > 0, "upstream request ended before its headers");
                head.extend_from_slice(&buf[..n]);
            }
            heads.push(String::from_utf8(head).expect("utf-8 request head"));
            let body = "<!doctype html><title>nest</title>";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nVary: User-Agent\r\nX-ToonStudio-OG-Source: render-core:public\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            s.write_all(resp.as_bytes())
                .expect("write upstream response");
        }
        heads
    });

    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{upstream_addr}"));
    let (_app, handle) = spawn_server(cfg);
    let mut client = KeepAliveClient::connect(handle.addr());
    for target in targets {
        let res = client.send("GET", target, &[("User-Agent", "Googlebot/2.1")], &[]);
        assert_eq!(res.status, 200, "{target}");
        assert_eq!(
            res.header("x-toonstudio-proxy"),
            Some("strangler-legacy"),
            "{target}"
        );
        assert_eq!(
            res.header("x-toonstudio-og-source"),
            Some("render-core:public"),
            "{target}"
        );
        assert!(
            res.header("vary").is_some_and(|v| v.contains("User-Agent")),
            "{target}"
        );
    }
    drop(client);
    handle.shutdown();

    let heads = up_thread.join().expect("mock upstream");
    for (target, head) in targets.iter().zip(&heads) {
        assert!(
            head.starts_with(&format!("GET {target} HTTP/1.1\r\n")),
            "{head}"
        );
        assert!(
            head.to_ascii_lowercase()
                .contains("user-agent: googlebot/2.1"),
            "{head}"
        );
    }
}

#[test]
fn developer_manifest_serves_natively_in_standalone_and_keeps_unmigrated_routes_501() {
    // Standalone cutover mode owns the unified Rust SharedRateLimiter: integration-platform
    // routes now serve natively (developer-manifest public 200, catalog/runtime auth-gated 401),
    // while genuinely unmigrated NestJS modules keep returning 501 NOT_MIGRATED_YET.
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let manifest = client.send("GET", "/api/integrations/developer-manifest", &[], &[]);
    assert_eq!(manifest.status, 200);
    assert!(manifest.header("etag").is_some());
    for path in ["/api/integrations/catalog", "/api/integrations/runtime"] {
        let res = client.send("GET", path, &[], &[]);
        assert_eq!(res.status, 401, "expected native auth gate for {path}");
    }
    for path in ["/api/community/posts", "/api/studio-ecosystem/rbac/roles"] {
        let res = client.send("GET", path, &[], &[]);
        assert_eq!(res.status, 200, "expected native response for {path}");
    }
    let lti_jwks = client.send("GET", "/api/education/lti/jwks", &[], &[]);
    assert_eq!(lti_jwks.status, 503, "expected native LTI key-unset 503");
    let prod = client.send("GET", "/api/production/projects", &[], &[]);
    assert_eq!(prod.status, 403, "expected native production auth gate 403");
    let unknown_creator = client.send("GET", "/api/creator/dashboard", &[], &[]);
    assert_eq!(unknown_creator.status, 404);
    let native_reviews = client.send("GET", "/api/titles/t-none/reviews", &[], &[]);
    assert_eq!(native_reviews.status, 200);
    let native_sso = client.send(
        "GET",
        "/api/production/organizations/org-1/sso/providers",
        &[],
        &[],
    );
    assert_eq!(native_sso.status, 403);
    let bare_socket = client.send("GET", "/socket.io/", &[], &[]);
    assert_eq!(bare_socket.status, 400);
    assert_eq!(bare_socket.json()["code"], json!(0));
    assert_eq!(bare_socket.json()["message"], json!("Transport unknown"));
    handle.shutdown();
}

#[test]
fn rust_db_wal_persistence_across_server_restart() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_core_api_wal_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create temp dir");
    let db_path = dir.join("core_api.db");

    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open rust db file"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn server 1");
        let mut client = KeepAliveClient::connect(handle.addr());

        let (cookie, _uid) = signup_and_login(&mut client, "wal@toonstudio.test");
        let auth_hdrs = [
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Idempotency-Key", "idem-wal-proj-001"),
        ];
        let proj = json!({
            "projectId": "wal_proj_1",
            "workId": "wal_work_1",
            "workspaceId": "wal_ws_1",
            "artifact": { "id": "wal_art_1", "kind": "storyboard", "title": "WAL 복구 콘티" },
            "initialRevision": { "id": "wal_rev_1", "rootGraphHash": "0000000000000000000000000000000000000000000000000000000000000001", "deviceId": "mac", "createdAt": "2026-12-15T00:00:00Z" }
        })
        .to_string();
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/studio-project-graph/projects",
                    &auth_hdrs,
                    proj.as_bytes()
                )
                .status,
            201
        );

        let lib = json!({
            "projects": [{
                "id": "wal-lib-1",
                "kind": "webtoon",
                "title": "WAL 영속 원고",
                "description": "설명",
                "status": "active",
                "primaryLocale": "ko",
                "createdAt": "2026-12-15T00:00:00Z",
                "updatedAt": "2026-12-15T00:00:00Z",
                "lastOpenedAt": "2026-12-15T00:00:00Z"
            }],
            "deletedIds": []
        })
        .to_string();
        assert_eq!(
            client
                .send(
                    "PUT",
                    "/api/studio-project-library",
                    &auth_hdrs[..3],
                    lib.as_bytes()
                )
                .status,
            200
        );

        let u_cnt = db
            .execute_sql("SELECT COUNT(*) FROM \"user\"", &[])
            .expect("count user");
        assert_eq!(u_cnt.rows[0][0].as_i64(), Some(1));
        let _ = db.checkpoint();
        drop(client);
        handle.shutdown();
    }

    let db2 = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen rust db file"));
    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&db2) as _,
        db2.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("spawn server 2");
    let mut client2 = KeepAliveClient::connect(handle2.addr());

    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let login_res = client2.send(
        "POST",
        "/api/auth/login",
        &hdrs,
        br#"{"email":"wal@toonstudio.test","password":"toonstudio-passphrase-12345"}"#,
    );
    assert_eq!(
        login_res.status,
        200,
        "reopened login failed: {}",
        login_res.text()
    );
    let cookie2 = login_res
        .session_cookie_pair()
        .expect("cookie after restart");

    let lib_after = client2.send(
        "GET",
        "/api/studio-project-library",
        &[("Cookie", &cookie2)],
        &[],
    );
    assert_eq!(lib_after.status, 200);
    assert_eq!(lib_after.json()["projects"][0]["id"], json!("wal-lib-1"));

    let proj_after = client2.send(
        "GET",
        "/api/studio-project-graph/projects/wal_proj_1",
        &[("Cookie", &cookie2)],
        &[],
    );
    assert_eq!(proj_after.status, 200);

    let ledger = client2.send("GET", "/api/health/migration-ledger", &[], &[]);
    assert_eq!(
        ledger.json()["rustDbAdapter"],
        json!("toonstudio-rust-db (file-wal)")
    );

    drop(client2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn block_4_strangler_blocks_open_proxy_and_smuggled_targets() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_srv = Arc::clone(&hits);
    let upstream_listener = TcpListener::bind("127.0.0.1:0").expect("bind upstream");
    let upstream_addr = upstream_listener.local_addr().unwrap();
    let captured_req = Arc::new(std::sync::Mutex::new(String::new()));
    let cap_srv = Arc::clone(&captured_req);

    let up_thread = thread::spawn(move || {
        if let Ok((mut s, _)) = upstream_listener.accept() {
            hits_srv.fetch_add(1, Ordering::SeqCst);
            let mut buf = [0u8; 2048];
            let n = s.read(&mut buf).unwrap_or(0);
            *cap_srv.lock().unwrap() = String::from_utf8_lossy(&buf[..n]).into_owned();
            let body = br#"{"sanitized":true}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = s.write_all(resp.as_bytes());
            let _ = s.write_all(body);
        }
    });

    let mut proxy_cfg = base_config();
    proxy_cfg.legacy_api_upstream_url = Some(format!("http://{upstream_addr}"));
    let (_app, handle) = spawn_server(proxy_cfg);
    let mut client = KeepAliveClient::connect(handle.addr());

    // 1. Unknown route must NEVER proxy to upstream (returns 404 locally).
    assert_eq!(
        client
            .send("GET", "/api/not-a-wave-bc-module", &[], &[])
            .status,
        404
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);

    // 2. Absolute-URI smuggling & traversal target rejected as 400 locally.
    assert_eq!(
        client
            .send("GET", "http://evil.example/api/creator/dashboard", &[], &[])
            .status,
        400
    );
    assert_eq!(
        client
            .send("GET", "/api/creator/%2e%2e/secret", &[], &[])
            .status,
        400
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);

    // 3. Legitimate Wave B/C path forwards clean origin-form target only.
    let ok = client.send("GET", "/api/creator/dashboard?tab=1", &[], &[]);
    assert_eq!(ok.status, 200);
    assert_eq!(hits.load(Ordering::SeqCst), 1);
    let forwarded = captured_req.lock().unwrap().clone();
    assert!(forwarded.starts_with("GET /api/creator/dashboard?tab=1 HTTP/1.1\r\n"));

    drop(client);
    handle.shutdown();
    let _ = up_thread.join();
}

#[test]
fn block_6_rust_db_isolates_write_errors_and_deletes_corrupt_chunks_across_restart() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_core_api_b6_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("b6.db");
    let session_id: String;

    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn server");
        let mut client = KeepAliveClient::connect(handle.addr());
        let (cookie, _uid) = signup_and_login(&mut client, "b6@toonstudio.test");
        let auth_hdrs = [
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
            ("Idempotency-Key", "idem-b6-proj-1"),
        ];

        // Inject DB failure -> graph mutation must return masked 503 AND keep cache unpolluted!
        db.set_fail_next_writes(1);
        let proj_body = json!({
            "projectId": "b6_fail_proj",
            "workId": "b6_fail_work",
            "workspaceId": "ws_b6",
            "artifact": { "id": "b6_fail_art", "kind": "storyboard", "title": "실패 격리" },
            "initialRevision": { "id": "b6_rev_1", "rootGraphHash": "0000000000000000000000000000000000000000000000000000000000000002", "deviceId": "mac", "createdAt": "2026-12-15T00:00:00Z" }
        })
        .to_string();
        let failed = client.send(
            "POST",
            "/api/studio-project-graph/projects",
            &auth_hdrs,
            proj_body.as_bytes(),
        );
        assert_eq!(failed.status, 503);
        assert_eq!(
            failed.json()["message"],
            json!("Request could not be completed")
        );
        assert_eq!(
            client
                .send(
                    "GET",
                    "/api/studio-project-graph/projects/b6_fail_proj",
                    &[("Cookie", &cookie)],
                    &[]
                )
                .status,
            404
        );

        // Corrupt chunk during upload -> DB row must also be deleted so restart does not resurrect it!
        let payload = b"CORRUPT_PERSIST_CHECK_0123456789".to_vec();
        let sess = client.send(
            "POST",
            "/api/creator/uploads",
            &auth_hdrs[..3],
            json!({ "fileName": "c.bin", "contentType": "application/octet-stream", "totalBytes": payload.len() }).to_string().as_bytes(),
        );
        assert_eq!(sess.status, 201);
        session_id = sess.json()["sessionId"].as_str().unwrap().to_string();
        assert_eq!(
            client
                .send(
                    "PUT",
                    &format!("/api/creator/uploads/{session_id}/chunks/0"),
                    &[
                        ("Cookie", cookie.as_str()),
                        ("Origin", "http://localhost:5173"),
                        ("x-toonstudio-csrf", "1"),
                        ("Content-Type", "application/octet-stream")
                    ],
                    &payload
                )
                .status,
            200
        );
        assert!(app
            .state()
            .storage
            .corrupt_upload_chunk_bytes(&session_id, 0));
        let corrupt = client.send(
            "POST",
            &format!("/api/creator/uploads/{session_id}/complete"),
            &auth_hdrs[..3],
            b"{}",
        );
        assert_eq!(corrupt.status, 409);
        assert_eq!(corrupt.json()["code"], json!("chunk_corrupt"));

        drop(client);
        handle.shutdown();
    }

    // Restart from WAL DB -> corrupted chunk must stay deleted (chunks_missing, receivedChunkIndexes == []).
    let db2 = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen db"));
    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&db2) as _,
        db2.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("spawn server 2");
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    let l_res = client2.send(
        "POST",
        "/api/auth/login",
        &[
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        br#"{"email":"b6@toonstudio.test","password":"toonstudio-passphrase-12345"}"#,
    );
    assert_eq!(l_res.status, 200);
    let cookie2 = l_res.session_cookie_pair().unwrap();

    let sess_after = client2.send(
        "GET",
        &format!("/api/creator/uploads/{session_id}"),
        &[("Cookie", &cookie2)],
        &[],
    );
    assert_eq!(sess_after.status, 200);
    assert_eq!(sess_after.json()["receivedChunkIndexes"], json!([]));

    let missing_after = client2.send(
        "POST",
        &format!("/api/creator/uploads/{session_id}/complete"),
        &[
            ("Cookie", cookie2.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ],
        b"{}",
    );
    assert_eq!(missing_after.status, 409);
    assert_eq!(missing_after.json()["code"], json!("chunks_missing"));

    drop(client2);
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn mixed_lti_and_production_writes_preserve_legacy_authority() {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let addr = listener.local_addr().unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let captured = Arc::new(Mutex::new(Vec::new()));
    let out = captured.clone();
    let done = stop.clone();
    let server = thread::spawn(move || {
        while !done.load(Ordering::SeqCst) {
            let (mut socket, _) = match listener.accept() {
                Ok(pair) => pair,
                Err(_) => {
                    thread::sleep(Duration::from_millis(5));
                    continue;
                }
            };
            socket
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut bytes = [0_u8; 8192];
            let len = socket.read(&mut bytes).unwrap_or(0);
            if len == 0 {
                continue;
            }
            let head = String::from_utf8_lossy(&bytes[..len]).into_owned();
            out.lock().unwrap().push(head);
            // No provider or DB operation: actual proxy transport ends here.
            socket.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 2\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{}").unwrap();
        }
    });
    let mut cfg = base_config();
    cfg.legacy_api_upstream_url = Some(format!("http://{addr}"));
    let (app, handle) = spawn_server(cfg);
    assert!(!app.state().rust_db_authoritative());
    let mut client = KeepAliveClient::connect(handle.addr());
    let cases = [
        ("GET", "/api/production/operation-policy"),
        ("GET", "/api/admin/production/operation-policy"),
        ("POST", "/api/admin/production/operation-policy/preview"),
        ("POST", "/api/admin/production/operation-policy/apply"),
        ("GET", "/api/education/lti/jwks"),
        ("GET", "/api/education/lti/platforms/fixture/login"),
        ("POST", "/api/education/lti/launch"),
        ("POST", "/api/education/institutions/fixture/lti-platforms"),
        ("POST", "/api/education/submissions/fixture/lti-score"),
        ("GET", "/api/production/projects"),
        (
            "POST",
            "/api/production/projects/fixture/integrations/toss/confirm",
        ),
        (
            "POST",
            "/api/production/projects/fixture/integrations/documenso/envelopes",
        ),
    ];
    // Standalone remains native, and no unauthenticated operation-policy write is allowed.
    let (_native_app, native_handle) = spawn_server(base_config());
    let mut native = KeepAliveClient::connect(native_handle.addr());
    for (method, path) in &cases[..4] {
        let res = native.send(
            method,
            path,
            &[],
            if *method == "POST" { b"{}" } else { b"" },
        );
        assert_eq!(res.status, 403, "native policy authorization {path}");
        assert_eq!(res.header("x-toonstudio-proxy"), None);
        assert_eq!(
            toonstudio_core_api::routes::strangler_proxy::identify_remaining_module_with_mode(
                path, true
            ),
            None
        );
    }
    drop(native);
    native_handle.shutdown();
    let mut observed = Vec::new();
    for (method, path) in cases {
        let res = client.send(
            method,
            path,
            &[
                ("Authorization", "Bearer fixture-invalid"),
                ("X-User-Id", "spoof"),
            ],
            if method == "POST" { b"{}" } else { b"" },
        );
        observed.push((
            path,
            res.status,
            res.header("x-toonstudio-proxy").map(str::to_owned),
        ));
    }
    drop(client);
    handle.shutdown();
    stop.store(true, Ordering::SeqCst);
    server.join().unwrap();
    for (path, status, proxy) in observed {
        assert_eq!(status, 403, "{path} must preserve legacy refusal");
        assert_eq!(
            proxy.as_deref(),
            Some("strangler-legacy"),
            "{path} must preserve legacy authority"
        );
    }
    let requests = captured.lock().unwrap();
    assert_eq!(requests.len(), cases.len());
    for request in requests.iter() {
        // Existing Nest sessionAuth revalidates signed token, deletes forged raw IDs.
        // Proxy must preserve caller credentials for that authority, never promote them.
        assert!(request.to_ascii_lowercase().contains("x-user-id: spoof"));
        assert!(request
            .to_ascii_lowercase()
            .contains("authorization: bearer fixture-invalid"));
    }
}
