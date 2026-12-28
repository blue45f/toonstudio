//! Public OG rendering for the traffic/OG route dispatcher.

use serde_json::{json, Value};
use std::collections::BTreeSet;
use unicode_normalization::UnicodeNormalization;

use crate::catalog_store::CatalogStore;
use crate::config::ServerConfig;
use crate::http_types::{percent_decode_str, percent_encode_component, HttpRequest, HttpResponse};

fn is_crawler_ua(ua: &str) -> bool {
    let lower = ua.to_ascii_lowercase();
    [
        "bot",
        "crawl",
        "spider",
        "google-inspectiontool",
        "facebookexternalhit",
        "kakaotalk",
        "slack",
        "twitter",
        "discord",
        "whatsapp",
        "telegram",
        "line",
        "pinterest",
        "embedly",
        "preview",
        "naver",
        "daum",
        "skype",
        "vkshare",
    ]
    .iter()
    .any(|tok| lower.contains(tok))
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn render_og_html(
    title: &str,
    desc: &str,
    url: &str,
    og_type: &str,
    robots: Option<&str>,
    json_ld: Option<&Value>,
) -> String {
    render_og_html_with_presentation(title, desc, url, og_type, robots, json_ld, None)
}

fn render_og_html_with_presentation(
    title: &str,
    desc: &str,
    url: &str,
    og_type: &str,
    robots: Option<&str>,
    json_ld: Option<&Value>,
    presentation: Option<(&str, &str)>,
) -> String {
    let robots_meta = robots
        .map(|r| format!(r#"<meta name="robots" content="{}" />"#, escape_html(r)))
        .unwrap_or_default();
    let canon = if url.is_empty() {
        String::new()
    } else {
        format!(r#"<link rel="canonical" href="{}" />"#, escape_html(url))
    };
    let ld_tag = json_ld
        .map(|v| {
            let s = serde_json::to_string(v)
                .unwrap_or_default()
                .replace('<', "\\u003c");
            format!(r#"<script type="application/ld+json">{s}</script>"#)
        })
        .unwrap_or_default();
    let presentation_meta = presentation
        .map(|(image, alt)| {
            format!(
                "<meta property=\"og:image\" content=\"{image}\" />\n<meta property=\"og:image:alt\" content=\"{alt}\" />\n<meta property=\"og:url\" content=\"{url}\" />\n<meta name=\"twitter:card\" content=\"summary_large_image\" />\n<meta name=\"twitter:title\" content=\"{title}\" />\n<meta name=\"twitter:description\" content=\"{desc}\" />\n<meta name=\"twitter:image\" content=\"{image}\" />\n",
                image = escape_html(image),
                alt = escape_html(alt),
                url = escape_html(url),
                title = escape_html(title),
                desc = escape_html(desc),
            )
        })
        .unwrap_or_default();
    format!(
        "<!doctype html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"UTF-8\" />\n<title>{t}</title>\n<meta name=\"description\" content=\"{d}\" />\n{robots_meta}\n{canon}\n<meta property=\"og:type\" content=\"{ot}\" />\n<meta property=\"og:site_name\" content=\"툰스튜디오\" />\n<meta property=\"og:title\" content=\"{t}\" />\n<meta property=\"og:description\" content=\"{d}\" />\n<meta property=\"og:locale\" content=\"ko_KR\" />\n{presentation_meta}{ld_tag}\n</head>\n<body><main><h1>{t}</h1><p>{d}</p></main></body>\n</html>",
        t = escape_html(title),
        d = escape_html(desc),
        ot = escape_html(og_type),
    )
}
fn render_ranking_og(origin: &str, public_path: bool) -> HttpResponse {
    let (name, description, schema_type, image_path, image_alt, source) = if public_path {
        (
            "툰스튜디오 통합 랭킹",
            "웹툰과 웹소설의 인기, 평점, 관심 흐름을 살펴보세요.",
            "CollectionPage",
            "/og-web.png",
            "툰스튜디오 통합 랭킹 공유 이미지",
            "public",
        )
    } else {
        (
            "웹툰·웹소설 랭킹",
            "지금 주목받는 웹툰과 웹소설 순위를 플랫폼과 장르별로 살펴보세요.",
            "ItemList",
            "/brand/toonstudio-og.png",
            "웹툰·웹소설 랭킹",
            "ranking",
        )
    };
    let title = format!("{name} · 툰스튜디오");
    let url = format!("{origin}/ranking");
    let image = format!("{origin}{image_path}");
    let structured = json!({
        "@context": "https://schema.org",
        "@type": schema_type,
        "name": name,
        "description": description,
        "url": url.as_str(),
    });
    let html = render_og_html_with_presentation(
        &title,
        description,
        &url,
        "website",
        None,
        Some(&structured),
        Some((&image, image_alt)),
    );
    build_og_response(
        200,
        html,
        "public, max-age=300, s-maxage=86400",
        source,
        None,
    )
}

fn valid_author_segment(name: &str, maximum: usize) -> bool {
    !name.is_empty()
        && name.encode_utf16().count() <= maximum
        && !name.chars().any(|ch| matches!(ch, '/' | '\\') || ch <= '\u{1f}' || ch == '\u{7f}')
}

fn legacy_author_name(raw: &str) -> Option<String> {
    // HTTP query parsing has already decoded the name once; preserve any literal '%' in it.
    let normalized: String = raw.trim().nfc().collect();
    let name = normalized.trim();
    valid_author_segment(name, 180).then(|| name.to_string())
}

fn decode_public_author_segment(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.encode_utf16().count() > 480 {
        return None;
    }
    let bytes = raw.as_bytes();
    if bytes.iter().enumerate().any(|(index, byte)| {
        *byte == b'%' && !bytes.get(index + 1..index + 3).is_some_and(|digits| digits.iter().all(u8::is_ascii_hexdigit))
    }) {
        return None;
    }
    let name = percent_decode_str(raw)?;
    valid_author_segment(&name, 160).then_some(name)
}

fn public_author_name(path: &str) -> Option<String> {
    if path.encode_utf16().count() > 512
        || path.contains(['?', '#', '\\'])
        || path.chars().any(|ch| ch <= '\u{1f}' || ch == '\u{7f}')
    {
        return None;
    }
    let mut segments = path.strip_prefix('/')?.split('/');
    if decode_public_author_segment(segments.next()?)? != "author" {
        return None;
    }
    let name = decode_public_author_segment(segments.next()?)?;
    segments.next().is_none().then_some(name)
}

fn encode_author_component(name: &str) -> String {
    // The public share contract uses encodeURIComponent, including its unescaped punctuation.
    percent_encode_component(name)
        .replace("%21", "!")
        .replace("%27", "'")
        .replace("%28", "(")
        .replace("%29", ")")
        .replace("%2A", "*")
}

fn compact_author_text(raw: &str, maximum: usize) -> String {
    let compact = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut units = 0;
    compact.chars().take_while(|ch| {
        units += ch.len_utf16();
        units <= maximum
    }).collect()
}

fn author_cover_image(origin: &str, cover: Option<&str>, public_path: bool) -> String {
    let fallback_path = if public_path { "/og-web.png" } else { "/brand/toonstudio-og.png" };
    let candidate = if public_path {
        cover.unwrap_or_default().trim().to_string()
    } else {
        compact_author_text(cover.unwrap_or_default(), 2048)
    };
    let absolute = if candidate.starts_with('/') && !candidate.starts_with("//") && !candidate.contains('\\') {
        format!("{origin}{candidate}")
    } else {
        candidate
    };
    url::Url::parse(&absolute).ok()
        .filter(|image| image.scheme() == "https" && image.username().is_empty() && image.password().is_none())
        .map(|image| image.to_string())
        .unwrap_or_else(|| format!("{origin}{fallback_path}"))
}

fn render_author_og(
    origin: &str,
    name: &str,
    public_path: bool,
    config: &ServerConfig,
    catalog: &CatalogStore,
) -> Option<HttpResponse> {
    let author = compact_author_text(name, 120);
    if author.is_empty() {
        return None;
    }
    // Match the actual catalog author detail: exact indexed author/artist, first work, sorted genres.
    let (count, genres, cover) = catalog.snapshot_read(config.catalog_file.as_deref(), |snap| {
        let indices = snap.by_author.get(name)?;
        let first = snap.titles.get(*indices.first()? as usize)?;
        let mut genres = BTreeSet::new();
        for index in indices {
            let work = snap.titles.get(*index as usize)?;
            genres.extend(work.genres.iter().map(String::as_str));
        }
        let genres = genres.into_iter().take(6)
            .map(|genre| compact_author_text(genre, 40))
            .filter(|genre| !genre.is_empty())
            .take(if public_path { 3 } else { 4 })
            .collect::<Vec<_>>();
        Some((indices.len(), genres, first.cover_image.clone()))
    })?;
    let description = compact_author_text(&format!(
        "{author} 작가의 작품 {count}편{}",
        if genres.is_empty() { String::new() } else { format!(" · {}", genres.join(" · ")) }
    ), 200);
    let url = format!("{origin}/author/{}", encode_author_component(name));
    let title_name = format!("{author} 작가");
    let title = format!("{title_name} · 툰스튜디오");
    let image = author_cover_image(origin, cover.as_deref(), public_path);
    let image_alt = if public_path { format!("{author} 작가 작품") } else { format!("{author} 작가 작품 모음") };
    let (structured, og_type, source) = if public_path {
        (json!({
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            "name": title_name,
            "description": description,
            "url": url,
        }), "website", "public")
    } else {
        (json!({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": image_alt,
            "description": description,
            "url": url,
            "about": { "@type": "Person", "name": author },
            "numberOfItems": count,
        }), "profile", "catalog-author")
    };
    let html = render_og_html_with_presentation(
        &title, &description, &url, og_type, None, Some(&structured), Some((&image, &image_alt)),
    );
    Some(build_og_response(
        200, html, "public, max-age=300, s-maxage=86400", source, None,
    ))
}

pub(super) fn render_og(req: &HttpRequest, config: &ServerConfig, catalog: &CatalogStore) -> HttpResponse {
    let origin = format!("https://{}", config.canonical_host);
    let ua = req.single_header("user-agent").unwrap_or("");
    if !is_crawler_ua(ua) {
        let html = render_og_html(
            "툰스튜디오 · 살아있는 웹툰 아틀리에",
            "기획·콘티·3D/VRM·2D 작화·분업·출시까지 웹툰 제작을 한 흐름으로 연결합니다.",
            &format!("{origin}/"),
            "website",
            None,
            None,
        );
        return build_og_response(200, html, "no-store", "site", None);
    }

    if let Some(market_page) = req
        .query_first("marketPage")
        .filter(|m| *m == "home" || *m == "browse")
    {
        let html = render_og_html(
            "툰스튜디오 창작 마켓 · 툰스튜디오",
            "웹툰 제작용 브러시·소재·3D 프리셋·템플릿 마켓플레이스.",
            &format!("{origin}/market/{market_page}"),
            "website",
            None,
            None,
        );
        return build_og_response(
            200,
            html,
            "public, max-age=300, s-maxage=86400",
            "market",
            None,
        );
    }

    if let Some(public_path) = req.query_first("publicPath") {
        let clean = public_path.trim();
        if clean == "/ranking" {
            return render_ranking_og(&origin, true);
        }
        if let Some(name) = public_author_name(public_path) {
            return render_author_og(&origin, &name, true, config, catalog)
                .unwrap_or_else(og_not_found);
        }
        if matches!(
            clean,
            "/" | "/explore"
                | "/calendar"
                | "/insights"
                | "/create"
                | "/discover"
                | "/market"
                | "/community"
                | "/learn"
        ) {
            let html = render_og_html(
                &format!("툰스튜디오 {clean}"),
                "툰스튜디오 공개 아틀리에 허브.",
                &format!("{origin}{clean}"),
                "website",
                None,
                None,
            );
            return build_og_response(
                200,
                html,
                "public, max-age=300, s-maxage=86400",
                "public",
                None,
            );
        }
        return og_not_found();
    }

    if let Some(raw_name) = req.query_first("authorName") {
        return legacy_author_name(raw_name)
            .and_then(|name| render_author_og(&origin, &name, false, config, catalog))
            .unwrap_or_else(og_not_found);
    }

    if req.query_first("staticPage") == Some("ranking") {
        return render_ranking_og(&origin, false);
    }

    if let Some(slug) = req
        .query_first("slug")
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains('/'))
    {
        if let Some(title) = catalog.find_title(config.catalog_file.as_deref(), slug) {
            let page_title = format!("{} · 툰스튜디오", title.title);
            let url = format!("{origin}/title/{}", percent_encode_component(&title.slug));
            let ld = json!({
                "@context": "https://schema.org",
                "@type": "CreativeWork",
                "name": title.title,
                "url": url,
                "author": { "@type": "Person", "name": title.author },
            });
            let html = render_og_html(
                &page_title,
                &title.synopsis,
                &url,
                "article",
                None,
                Some(&ld),
            );
            return build_og_response(
                200,
                html,
                "public, max-age=300, s-maxage=86400",
                "title",
                None,
            );
        }
    }

    og_not_found()
}

fn og_not_found() -> HttpResponse {
    let robots = "noindex,nofollow,noarchive";
    let html = render_og_html(
        "페이지를 찾을 수 없어요 · 툰스튜디오",
        "요청한 공개 페이지를 찾을 수 없습니다.",
        "",
        "website",
        Some(robots),
        None,
    );
    build_og_response(404, html, "no-store", "fallback", Some(robots))
}

fn build_og_response(
    status: u16,
    html: String,
    cache_control: &str,
    source: &str,
    robots: Option<&str>,
) -> HttpResponse {
    let mut res = HttpResponse::text(status, "text/html; charset=utf-8", html.into_bytes());
    res.set_header("Cache-Control", cache_control);
    res.set_header("Vary", "User-Agent");
    res.set_header("X-ToonStudio-OG-Source", &format!("render-core:{source}"));
    if let Some(r) = robots {
        res.set_header("X-Robots-Tag", r);
    }
    res
}
