#![forbid(unsafe_code)]
//! 크롤러용 `/api/og` HTML · JSON-LD · 표준 주소(canonical) 렌더러 (`apps/api/src/modules/og/` 동치).
//!
//! - DB/HTTP 의존성 없이 `OgReaders` 트레이트만 받아 순수하게 렌더링한다.
//! - 비크롤러 브라우저는 저장소 조회 없이 `no-store` 앱 셸(`source: "site"`)을 반환한다.
//! - 조회 불가(`404`)와 일시 장애(`503`) 모두 `noindex,nofollow,noarchive` + `Cache-Control: no-store`를 강제하고,
//!   `503`에는 `Retry-After: 60`을 붙인다.

use serde_json::{json, Value};

use crate::http_types::{HttpRequest, HttpResponse};

use super::public::{render_public_path, resolve_query_share};

pub const DEFAULT_CANONICAL_HOST: &str = "www.toonstudio.cloud";
pub const NOINDEX_PRIVATE_ROBOTS: &str = "noindex,nofollow,noarchive";
pub(super) const CACHEABLE: &str = "public, max-age=300, s-maxage=86400";
pub(super) const MUTABLE: &str = "no-store";
pub(super) const DEFAULT_SHARE_IMAGE_PATH: &str = "/brand/toonstudio-og.png";
const SHARE_DESC_MAX_CHARS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OgReadError {
    Unavailable,
}

pub trait OgReaders {
    fn read_title(&self, identifier: &str) -> Result<Option<Value>, OgReadError>;
    fn read_market_resource(&self, identifier: &str) -> Result<Option<Value>, OgReadError>;
    fn read_catalog_author(&self, name: &str) -> Result<Option<Value>, OgReadError>;
    fn read_creator_profile(&self, user_id: &str) -> Result<Option<Value>, OgReadError>;
    fn read_creator_work(&self, id: &str) -> Result<Option<Value>, OgReadError>;
    fn read_creator_series(&self, id: &str) -> Result<Option<Value>, OgReadError>;
    fn read_community_post(&self, id: &str) -> Result<Option<Value>, OgReadError>;
    fn read_community_cafe(&self, slug: &str) -> Result<Option<Value>, OgReadError>;
    fn read_collaboration_post(&self, id: &str) -> Result<Option<Value>, OgReadError>;
    fn read_promotion_post(&self, id: &str) -> Result<Option<Value>, OgReadError>;
}

pub(super) struct PageMeta {
    pub(super) title: String,
    pub(super) description: String,
    pub(super) url: String,
    pub(super) image: String,
    pub(super) image_alt: String,
    pub(super) og_type: String,
    pub(super) robots: Option<&'static str>,
    pub(super) details: Vec<(&'static str, String)>,
}

pub(super) struct OgResult {
    pub(super) status: u16,
    pub(super) html: String,
    pub(super) cache_control: &'static str,
    pub(super) robots: Option<&'static str>,
    pub(super) source: &'static str,
}

pub fn is_crawler_ua(ua: &str) -> bool {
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

/// JS `encodeURIComponent`와 동치(`A-Z a-z 0-9 - _ . ! ~ * ' ( )` 제외 UTF-8 퍼센트 인코딩).
pub fn js_encode_uri_component(raw: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(raw.len());
    for &b in raw.as_bytes() {
        if b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')')
        {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

fn is_valid_canonical_host(candidate: &str) -> bool {
    if candidate.is_empty() || !candidate.is_ascii() {
        return false;
    }
    let labels: Vec<&str> = candidate.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    for label in &labels[..labels.len() - 1] {
        let bytes = label.as_bytes();
        if bytes.is_empty() || bytes.len() > 63 {
            return false;
        }
        if !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit() {
            return false;
        }
        if !bytes[bytes.len() - 1].is_ascii_lowercase() && !bytes[bytes.len() - 1].is_ascii_digit() {
            return false;
        }
        if !bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        {
            return false;
        }
    }
    let tld = labels[labels.len() - 1];
    (2..=63).contains(&tld.len()) && tld.bytes().all(|b| b.is_ascii_lowercase())
}

fn canonical_host_owned(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if is_valid_canonical_host(&lower) {
        lower
    } else {
        DEFAULT_CANONICAL_HOST.to_string()
    }
}

/// 2026-12-11 Search Console 표준 주소와 대조한 판본 별칭만 대표작 slug로 정규화한다.
pub fn canonical_catalog_slug(slug: &str) -> &str {
    match slug {
        "mb-C000079357" | "mb-C000079359" => "rd-505107661",
        _ => slug,
    }
}

pub(super) fn has_ascii_ctl(s: &str) -> bool {
    s.chars().any(|c| {
        let cp = c as u32;
        cp <= 0x1f || cp == 0x7f
    })
}

fn canonical_title_slug(raw: &str) -> Option<&str> {
    if raw.trim().is_empty()
        || raw == "."
        || raw == ".."
        || raw.chars().count() > 1_024
        || raw.contains('/')
        || raw.contains('\\')
        || has_ascii_ctl(raw)
    {
        return None;
    }
    Some(raw)
}

pub(super) fn query_first_present<'a>(req: &'a HttpRequest, key: &str) -> Option<&'a str> {
    req.query.get(key).map(|vals| vals.first().map(String::as_str).unwrap_or(""))
}

fn is_valid_market_resource_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && (b'1'..=b'8').contains(&b[14])
        && matches!(b[19], b'8' | b'9' | b'a' | b'b' | b'A' | b'B')
        && b.iter()
            .enumerate()
            .all(|(i, &c)| matches!(i, 8 | 13 | 18 | 23) || c.is_ascii_hexdigit())
}

fn market_kind_label(kind: &str) -> Option<&'static str> {
    match kind {
        "asset" => Some("소재"),
        "brush" => Some("브러시"),
        "filter" => Some("필터"),
        "palette" => Some("팔레트"),
        "template" => Some("템플릿"),
        "3d-preset" => Some("3D 프리셋"),
        _ => None,
    }
}

fn market_license_url(license: Option<&str>, origin: &str) -> String {
    match license {
        Some("cc0-1.0") => "https://creativecommons.org/publicdomain/zero/1.0/".to_string(),
        Some("cc-by-4.0") => "https://creativecommons.org/licenses/by/4.0/".to_string(),
        Some("cc-by-nc-4.0") => "https://creativecommons.org/licenses/by-nc/4.0/".to_string(),
        _ => format!("{origin}/terms"),
    }
}

pub(super) fn clean_text(value: Option<&Value>, max_chars: usize) -> String {
    let Some(s) = value.and_then(Value::as_str) else {
        return String::new();
    };
    clean_str(s, max_chars)
}

pub(super) fn clean_str(s: &str, max_chars: usize) -> String {
    let mut collapsed = String::with_capacity(s.len().min(max_chars.saturating_mul(4)));
    let mut count = 0usize;
    let mut prev_ws = false;
    for ch in s.chars() {
        if ch.is_whitespace() {
            if !collapsed.is_empty() {
                prev_ws = true;
            }
            continue;
        }
        if prev_ws {
            if count >= max_chars {
                break;
            }
            collapsed.push(' ');
            count += 1;
            prev_ws = false;
        }
        if count >= max_chars {
            break;
        }
        collapsed.push(ch);
        count += 1;
    }
    collapsed
}

pub(super) fn compact_desc(value: &str, fallback: &str) -> String {
    let c = clean_str(value, SHARE_DESC_MAX_CHARS);
    if !c.is_empty() {
        c
    } else {
        clean_str(fallback.trim(), SHARE_DESC_MAX_CHARS)
    }
}

fn safe_https_url(value: &str) -> Option<String> {
    let url = url::Url::parse(value).ok()?;
    if url.scheme() == "https" && url.username().is_empty() && url.password().is_none() {
        Some(url.to_string())
    } else {
        None
    }
}

pub(super) fn public_share_image_url(raw: &str, origin: &str, fallback_path: &str) -> String {
    let candidate = raw.trim();
    if candidate.starts_with('/') && !candidate.starts_with("//") && !candidate.contains('\\') {
        if let Ok(base) = url::Url::parse(origin) {
            if let Ok(joined) = base.join(candidate) {
                return joined.to_string();
            }
        }
        return format!("{origin}{candidate}");
    }
    if let Some(https) = safe_https_url(candidate) {
        return https;
    }
    format!("{origin}{fallback_path}")
}

fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

pub(super) fn render_html(meta: &PageMeta, json_ld: Option<&Value>) -> String {
    let heading = meta.title.strip_suffix(" · 툰스튜디오").unwrap_or(&meta.title);
    let details_html: String = meta
        .details
        .iter()
        .filter(|(_, v)| !v.trim().is_empty())
        .map(|(l, v)| format!("<dt>{}</dt><dd>{}</dd>", escape_html(l), escape_html(v)))
        .collect();
    let dl = if details_html.is_empty() {
        String::new()
    } else {
        format!("<dl>{details_html}</dl>")
    };
    let image = safe_https_url(&meta.image);
    let img_tag = image
        .as_deref()
        .map(|u| format!(r#"<img src="{}" alt="{}" />"#, escape_html(u), escape_html(&meta.image_alt)))
        .unwrap_or_default();
    let link_tag = if meta.url.is_empty() {
        String::new()
    } else {
        format!(r#"<p><a href="{}">툰스튜디오에서 보기</a></p>"#, escape_html(&meta.url))
    };
    let robots_meta = meta
        .robots
        .map(|r| format!(r#"<meta name="robots" content="{}" />"#, escape_html(r)))
        .unwrap_or_default();
    let canon_tag = if meta.url.is_empty() {
        String::new()
    } else {
        format!(r#"<link rel="canonical" href="{}" />"#, escape_html(&meta.url))
    };
    let og_image = image
        .as_deref()
        .map(|u| format!(r#"<meta property="og:image" content="{}" />"#, escape_html(u)))
        .unwrap_or_default();
    let og_url = if meta.url.is_empty() {
        String::new()
    } else {
        format!(r#"<meta property="og:url" content="{}" />"#, escape_html(&meta.url))
    };
    let tw_image = image
        .as_deref()
        .map(|u| format!(r#"<meta name="twitter:image" content="{}" />"#, escape_html(u)))
        .unwrap_or_default();
    let ld_tag = json_ld
        .and_then(|v| serde_json::to_string(v).ok())
        .map(|s| format!(r#"<script type="application/ld+json">{}</script>"#, s.replace('<', "\\u003c")))
        .unwrap_or_default();
    let (t, d, ot, alt) = (
        escape_html(&meta.title),
        escape_html(&meta.description),
        escape_html(&meta.og_type),
        escape_html(&meta.image_alt),
    );
    let h = escape_html(heading);
    format!(
        "<!doctype html>\n<html lang=\"ko\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n    <title>{t}</title>\n    <meta name=\"description\" content=\"{d}\" />\n    {robots_meta}\n    {canon_tag}\n    <meta property=\"og:type\" content=\"{ot}\" />\n    <meta property=\"og:site_name\" content=\"툰스튜디오\" />\n    <meta property=\"og:title\" content=\"{t}\" />\n    <meta property=\"og:description\" content=\"{d}\" />\n    {og_image}\n    <meta property=\"og:image:alt\" content=\"{alt}\" />\n    {og_url}\n    <meta property=\"og:locale\" content=\"ko_KR\" />\n    <meta name=\"twitter:card\" content=\"summary_large_image\" />\n    <meta name=\"twitter:title\" content=\"{t}\" />\n    <meta name=\"twitter:description\" content=\"{d}\" />\n    {tw_image}\n    {ld_tag}\n  </head>\n  <body><main>\n      <h1>{h}</h1>\n      <p>{d}</p>\n      {dl}\n      {img_tag}\n      {link_tag}\n    </main></body>\n</html>"
    )
}

pub(super) fn unavailable_result(status: u16) -> OgResult {
    let temporary = status == 503;
    let meta = PageMeta {
        title: if temporary {
            "페이지를 잠시 불러올 수 없어요 · 툰스튜디오"
        } else {
            "페이지를 찾을 수 없어요 · 툰스튜디오"
        }
        .into(),
        description: if temporary {
            "잠시 후 다시 확인해 주세요."
        } else {
            "요청한 공개 페이지를 찾을 수 없습니다."
        }
        .into(),
        url: String::new(),
        image: String::new(),
        image_alt: String::new(),
        og_type: "website".into(),
        robots: Some(NOINDEX_PRIVATE_ROBOTS),
        details: Vec::new(),
    };
    OgResult {
        status: if temporary { 503 } else { 404 },
        html: render_html(&meta, None),
        cache_control: MUTABLE,
        robots: Some(NOINDEX_PRIVATE_ROBOTS),
        source: "fallback",
    }
}

fn render_market_landing(origin: &str, market_page: &str) -> OgResult {
    let is_browse = market_page == "browse";
    let title = if is_browse { "마켓 탐색 · 툰스튜디오" } else { "창작 마켓 · 툰스튜디오" };
    let description = if is_browse {
        "웹툰 제작에 필요한 브러시, 팔레트, 필터, 장면 템플릿, 3D 프리셋과 소재를 종류와 사용권으로 찾아보세요."
    } else {
        "브러시, 팔레트, 필터, 장면 템플릿, 3D 프리셋과 소재를 살펴보고 ToonStudio에서 바로 활용하세요."
    };
    let url = format!("{origin}{}", if is_browse { "/market/browse" } else { "/market" });
    let meta = PageMeta {
        title: title.into(),
        description: description.into(),
        url: url.clone(),
        image: format!("{origin}/og-web.png"),
        image_alt: "툰스튜디오 창작 마켓".into(),
        og_type: "website".into(),
        robots: None,
        details: Vec::new(),
    };
    let ld = json!({
        "@context": "https://schema.org",
        "@type": if is_browse { "SearchResultsPage" } else { "CollectionPage" },
        "name": title.trim_end_matches(" · 툰스튜디오"),
        "description": description,
        "url": url,
        "isPartOf": { "@type": "WebSite", "@id": format!("{origin}/#website"), "name": "툰스튜디오", "url": format!("{origin}/") },
    });
    OgResult { status: 200, html: render_html(&meta, Some(&ld)), cache_control: CACHEABLE, robots: None, source: "market" }
}

fn render_market_resource(origin: &str, id: &str, readers: &dyn OgReaders) -> Result<OgResult, OgReadError> {
    if !is_valid_market_resource_id(id) {
        return Ok(unavailable_result(404));
    }
    let Some(res) = readers.read_market_resource(id)? else {
        return Ok(unavailable_result(404));
    };
    let (Some(name_s), Some(kind_s), Some(pub_name_s)) = (
        res.get("name").and_then(Value::as_str),
        res.get("kind").and_then(Value::as_str),
        res.get("publisher").and_then(|p| p.get("name")).and_then(Value::as_str),
    ) else {
        return Ok(unavailable_result(404));
    };
    let Some(kind_label) = market_kind_label(kind_s) else {
        return Ok(unavailable_result(404));
    };
    let name = clean_str(name_s, 80);
    let publisher = clean_str(pub_name_s, 120);
    let raw_desc = clean_text(res.get("description"), 160);
    let desc = if raw_desc.is_empty() {
        format!("{name}의 구성, 사용권, 호환성과 Studio 적용 방법을 확인하세요.")
    } else {
        raw_desc
    };
    let full_desc: String = format!("{publisher} · {kind_label} · 무료 공유 — {desc}").chars().take(200).collect();
    let url = format!("{origin}/market/resource/{}", js_encode_uri_component(id));
    let license = res.get("license").and_then(Value::as_str);
    let version = clean_text(res.get("resourceVersion"), 40);
    let tags: Vec<String> = res
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).take(8).map(str::to_string).collect())
        .unwrap_or_default();
    let mut cw = json!({
        "@type": "CreativeWork",
        "@id": format!("{url}#resource"),
        "name": name,
        "description": desc,
        "url": url,
        "author": { "@type": "Person", "name": publisher },
        "publisher": { "@type": "Person", "name": publisher },
        "license": market_license_url(license, origin),
        "isAccessibleForFree": true,
    });
    if let Some(m) = cw.as_object_mut() {
        if !version.is_empty() { m.insert("version".into(), json!(version)); }
        let ca = clean_text(res.get("createdAt"), 40);
        if !ca.is_empty() { m.insert("datePublished".into(), json!(ca)); }
        let ua = clean_text(res.get("updatedAt"), 40);
        if !ua.is_empty() { m.insert("dateModified".into(), json!(ua)); }
        if !tags.is_empty() { m.insert("keywords".into(), json!(tags.join(", "))); }
    }
    let ld = json!({
        "@context": "https://schema.org",
        "@graph": [
            cw,
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    { "@type": "ListItem", "position": 1, "name": "창작 마켓", "item": format!("{origin}/market") },
                    { "@type": "ListItem", "position": 2, "name": name, "item": url },
                ],
            },
        ],
    });
    let meta = PageMeta {
        title: format!("{name} · 툰스튜디오"),
        description: full_desc,
        url,
        image: format!("{origin}/og-web.png"),
        image_alt: format!("{name} 창작 리소스"),
        og_type: "article".into(),
        robots: None,
        details: vec![
            ("종류", kind_label.into()),
            ("제작자", publisher),
            ("사용권", clean_text(res.get("license"), 80)),
            ("버전", version),
        ],
    };
    Ok(OgResult { status: 200, html: render_html(&meta, Some(&ld)), cache_control: MUTABLE, robots: None, source: "market-resource" })
}

#[allow(clippy::too_many_arguments)]
pub(super) fn build_share_page(
    origin: &str,
    canonical_path: &str,
    source: &'static str,
    title: String,
    description: String,
    image_raw: &str,
    image_alt: String,
    og_type: &str,
    ld: Value,
    cache_control: &'static str,
) -> OgResult {
    let meta = PageMeta {
        title: format!("{title} · 툰스튜디오"),
        description,
        url: format!("{origin}{canonical_path}"),
        image: public_share_image_url(image_raw, origin, DEFAULT_SHARE_IMAGE_PATH),
        image_alt,
        og_type: og_type.into(),
        robots: None,
        details: Vec::new(),
    };
    OgResult { status: 200, html: render_html(&meta, Some(&ld)), cache_control, robots: None, source }
}

fn render_title(origin: &str, raw_slug: &str, readers: &dyn OgReaders) -> Result<OgResult, OgReadError> {
    let Some(slug) = canonical_title_slug(raw_slug) else {
        return Ok(unavailable_result(404));
    };
    let Some(title) = readers.read_title(slug)? else {
        return Ok(unavailable_result(404));
    };
    let name = title.get("title").and_then(Value::as_str).filter(|s| !s.trim().is_empty());
    let Some(name) = name else { return Ok(unavailable_result(404)); };
    let synopsis = {
        let s = clean_text(title.get("synopsis"), 160);
        if s.is_empty() { format!("툰스튜디오에서 {name}의 평점, 연재 플랫폼, 가격을 확인하세요.") } else { s }
    };
    let author = clean_text(title.get("author"), 120);
    let genres_all: Vec<String> = title.get("genres").and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
    let mut sub_parts = Vec::new();
    if !author.is_empty() { sub_parts.push(author.clone()); }
    for g in genres_all.iter().take(2) { if !g.is_empty() { sub_parts.push(g.clone()); } }
    let desc = if sub_parts.is_empty() { synopsis } else { format!("{} — {synopsis}", sub_parts.join(" · ")) };
    let resolved_slug = title.get("slug").and_then(Value::as_str).and_then(canonical_title_slug).unwrap_or(slug);
    let canon_slug = canonical_catalog_slug(resolved_slug);
    let url = format!("{origin}/title/{}", js_encode_uri_component(canon_slug));
    let robots = (title.get("ageRating").and_then(Value::as_str) == Some("19")).then_some(NOINDEX_PRIVATE_ROBOTS);
    let image = public_share_image_url(clean_text(title.get("coverImage"), 2_048).as_str(), origin, "/og-web.png");
    let rating_count = title.get("stats").and_then(|s| s.get("ratingCount")).and_then(Value::as_f64).unwrap_or(0.0);
    let rating_avg = title.get("stats").and_then(|s| s.get("ratingAvg")).and_then(Value::as_f64).unwrap_or(0.0);
    let rating_rounded = (rating_avg * 10.0).round() / 10.0;
    let release_year = title.get("releaseYear").and_then(|v| match v {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }).unwrap_or_default();
    let mut work = json!({ "@type": "Book", "@id": format!("{url}#work"), "name": name, "url": url, "inLanguage": "ko", "description": desc, "image": image });
    if let Some(m) = work.as_object_mut() {
        if !author.is_empty() { m.insert("author".into(), json!({ "@type": "Person", "name": author })); }
        if !genres_all.is_empty() { m.insert("genre".into(), json!(genres_all)); }
        if !release_year.is_empty() { m.insert("datePublished".into(), json!(release_year)); }
        if rating_count > 0.0 && rating_avg > 0.0 {
            m.insert("aggregateRating".into(), json!({ "@type": "AggregateRating", "ratingValue": rating_rounded, "ratingCount": rating_count, "bestRating": 5, "worstRating": 1 }));
        }
    }
    let ld = json!({ "@context": "https://schema.org", "@graph": [work, { "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "홈", "item": format!("{origin}/") }, { "@type": "ListItem", "position": 2, "name": name, "item": url }] }] });
    let genres_detail = genres_all.iter().take(8).map(|g| clean_str(g, 40)).collect::<Vec<_>>().join(" · ");
    let rating_detail = if rating_count > 0.0 && rating_avg > 0.0 {
        format!("{rating_rounded} / 5 ({}명 참여)", rating_count as i64)
    } else { String::new() };
    let meta = PageMeta {
        title: format!("{name} · 툰스튜디오"),
        description: desc,
        url,
        image,
        image_alt: format!("{name} 작품 표지"),
        og_type: "book".into(),
        robots,
        details: vec![("작가", author), ("장르", genres_detail), ("공개 연도", release_year), ("평점", rating_detail)],
    };
    Ok(OgResult { status: 200, html: render_html(&meta, Some(&ld)), cache_control: CACHEABLE, robots, source: "title" })
}

pub fn render_og_response(req: &HttpRequest, canonical_host_raw: &str, readers: &dyn OgReaders) -> HttpResponse {
    let host = canonical_host_owned(canonical_host_raw);
    let origin = format!("https://{host}");
    let ua = req.single_header("user-agent").unwrap_or("");
    let result = if !is_crawler_ua(ua) {
        let meta = PageMeta {
            title: "툰스튜디오 · 웹툰을 그리는 전문 작업실".into(),
            description: "한 획에서 한 편의 웹툰까지. 펜선과 채색, 컷·말풍선·페이지 구성을 연결하는 브라우저 웹툰 드로잉 툴, 툰스튜디오.".into(),
            url: format!("{origin}/"),
            image: format!("{origin}/brand/toonstudio-og.png"),
            image_alt: "툰스튜디오, 웹툰 작가의 전문 드로잉 작업실".into(),
            og_type: "website".into(),
            robots: None,
            details: Vec::new(),
        };
        OgResult { status: 200, html: render_html(&meta, None), cache_control: MUTABLE, robots: None, source: "site" }
    } else {
        let rendered = (|| -> Result<OgResult, OgReadError> {
            let mp = query_first_present(req, "marketPage").map(|s| clean_str(s, 16)).unwrap_or_default();
            if mp == "home" || mp == "browse" { return Ok(render_market_landing(&origin, &mp)); }
            if let Some(id) = query_first_present(req, "marketResourceId") { return render_market_resource(&origin, id, readers); }
            if let Some(p) = query_first_present(req, "publicPath") { return render_public_path(&origin, p, readers); }
            if let Some(shared) = resolve_query_share(&origin, req, readers)? { return Ok(shared); }
            let Some(slug) = query_first_present(req, "slug") else { return Ok(unavailable_result(404)); };
            render_title(&origin, slug, readers)
        })();
        rendered.unwrap_or_else(|OgReadError::Unavailable| unavailable_result(503))
    };
    let mut res = HttpResponse::text(result.status, "text/html; charset=utf-8", result.html.into_bytes());
    res.set_header("Cache-Control", result.cache_control);
    res.set_header("Vary", "User-Agent");
    res.set_header("X-ToonStudio-OG-Source", &format!("render-core:{}", result.source));
    if let Some(r) = result.robots { res.set_header("X-Robots-Tag", r); }
    if result.status == 503 { res.set_header("Retry-After", "60"); }
    res
}
