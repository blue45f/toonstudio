// Native OG crawler contracts; included by integration_strangler_and_db.rs.

// 실제 HTTP 응답은 크롤러 분기 외에 압축과 CORS 미들웨어의 캐시 조건도 포함한다.
fn assert_public_og_vary(header: Option<&str>) {
    let mut fields: Vec<_> = header
        .expect("공개 OG 응답의 Vary 헤더")
        .split(',')
        .map(|field| field.trim().to_ascii_lowercase())
        .collect();
    fields.sort_unstable();
    assert_eq!(fields, ["accept-encoding", "origin", "user-agent"]);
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
        assert_public_og_vary(res.header("vary"));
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
    assert_eq!(
        both.header("x-toonstudio-og-source"),
        Some("render-core:public")
    );
    assert!(both.text().contains("툰스튜디오 통합 랭킹 · 툰스튜디오"));

    let browser = client.send(
        "GET",
        "/api/og?staticPage=ranking",
        &[("User-Agent", "Mozilla/5.0 Chrome/130.0")],
        &[],
    );
    assert_eq!(browser.status, 200);
    assert_eq!(browser.header("cache-control"), Some("no-store"));
    assert_eq!(
        browser.header("x-toonstudio-og-source"),
        Some("render-core:site")
    );
    let market = client.send(
        "GET",
        "/api/og?marketPage=home&publicPath=%2Franking&staticPage=ranking",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(
        market.header("x-toonstudio-og-source"),
        Some("render-core:market")
    );
    let other_public = client.send(
        "GET",
        "/api/og?publicPath=%2Fexplore&staticPage=ranking",
        &[("User-Agent", "Twitterbot/1.0")],
        &[],
    );
    assert_eq!(
        other_public.header("x-toonstudio-og-source"),
        Some("render-core:public")
    );
    assert!(other_public.text().contains("툰스튜디오 /explore"));
    for target in [
        "/api/og?publicPath=%2Franking%2Fmissing&staticPage=ranking",
        "/api/og?staticPage=ranking-missing",
    ] {
        let missing = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        assert_eq!(missing.status, 404);
        assert_eq!(missing.header("cache-control"), Some("no-store"));
        assert_eq!(
            missing.header("x-robots-tag"),
            Some("noindex,nofollow,noarchive")
        );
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
    ]
    .into_iter()
    .map(|value| serde_json::from_value(value).expect("indexed catalog work"))
    .collect();
    app.state().catalog.seed_for_test(titles);
    let mut client = KeepAliveClient::connect(handle.addr());
    let origin = "https://www.toonstudio.cloud";
    let cases = [
        (
            "/api/og?authorName=%EC%84%9C%EC%97%B0",
            "서연",
            "%EC%84%9C%EC%97%B0",
            2,
            "공포 · 드라마 · 로맨스 · 액션",
            "/covers/first.png",
            false,
        ),
        (
            "/api/og?authorName=%E1%84%89%E1%85%A5%E1%84%8B%E1%85%A7%E1%86%AB",
            "서연",
            "%EC%84%9C%EC%97%B0",
            2,
            "공포 · 드라마 · 로맨스 · 액션",
            "/covers/first.png",
            false,
        ),
        (
            "/api/og?publicPath=%2Fauthor%2F%25EC%2584%259C%25EC%2597%25B0",
            "서연",
            "%EC%84%9C%EC%97%B0",
            2,
            "공포 · 드라마 · 로맨스",
            "/covers/first.png",
            true,
        ),
        (
            "/api/og?publicPath=%2Fauthor%2F%EC%84%9C%EC%97%B0",
            "서연",
            "%EC%84%9C%EC%97%B0",
            2,
            "공포 · 드라마 · 로맨스",
            "/covers/first.png",
            true,
        ),
        (
            "/api/og?authorName=%EB%AF%BC%ED%98%B8%2520",
            "민호%20",
            "%EB%AF%BC%ED%98%B8%2520",
            1,
            "액션 · 코미디",
            "/brand/toonstudio-og.png",
            false,
        ),
        (
            "/api/og?publicPath=%2Fauthor%2F%25EB%25AF%25BC%25ED%2598%25B8%252520",
            "민호%20",
            "%EB%AF%BC%ED%98%B8%2520",
            1,
            "액션 · 코미디",
            "/og-web.png",
            true,
        ),
    ];
    for (target, name, encoded_name, count, genres, image_path, public) in cases {
        let res = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        let url = format!("{origin}/author/{encoded_name}");
        let title = format!("{name} 작가 · 툰스튜디오");
        let description = format!("{name} 작가의 작품 {count}편 · {genres}");
        let image = format!("{origin}{image_path}");
        let alt = if public {
            format!("{name} 작가 작품")
        } else {
            format!("{name} 작가 작품 모음")
        };
        let og_type = if public { "website" } else { "profile" };
        assert_eq!(res.status, 200, "{target}");
        assert_eq!(
            res.header("x-toonstudio-og-source"),
            Some(if public {
                "render-core:public"
            } else {
                "render-core:catalog-author"
            })
        );
        assert_eq!(
            res.header("cache-control"),
            Some("public, max-age=300, s-maxage=86400")
        );
        assert_public_og_vary(res.header("vary"));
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
            .expect("author structured data")
            .0;
        let expected = if public {
            json!({ "@context": "https://schema.org", "@type": "ProfilePage", "name": format!("{name} 작가"), "description": description, "url": url })
        } else {
            json!({ "@context": "https://schema.org", "@type": "CollectionPage", "name": alt, "description": description, "url": url,
                "about": { "@type": "Person", "name": name }, "numberOfItems": count })
        };
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(structured).expect("valid author JSON-LD"),
            expected
        );
    }
    for target in [
        "/api/og?authorName=",
        "/api/og?authorName=unknown",
        "/api/og?publicPath=%2Fauthor%2Funknown&authorName=%EC%84%9C%EC%97%B0",
    ] {
        let res = client.send("GET", target, &[("User-Agent", "Twitterbot/1.0")], &[]);
        assert_eq!(res.status, 404);
        assert_eq!(res.header("cache-control"), Some("no-store"));
        assert_eq!(
            res.header("x-robots-tag"),
            Some("noindex,nofollow,noarchive")
        );
    }
    drop(client);
    handle.shutdown();
}
