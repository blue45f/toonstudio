#![forbid(unsafe_code)]
//! `/api/og` 공개 공유 경로(`publicPath` · 쿼리 파라미터 공유) 파서 및 렌더러.

use serde_json::{json, Value};

use unicode_normalization::UnicodeNormalization;

use super::render::{
    build_share_page, clean_str, clean_text, compact_desc, has_ascii_ctl,
    js_encode_uri_component, public_share_image_url, query_first_present, render_html,
    unavailable_result, OgReadError, OgReaders, OgResult, PageMeta, CACHEABLE,
    DEFAULT_SHARE_IMAGE_PATH, MUTABLE,
};
use crate::http_types::{percent_decode_str, HttpRequest};

const MAX_PUBLIC_PATH_CHARS: usize = 512;
const MAX_PUBLIC_SEGMENT_CHARS: usize = 160;

#[derive(Debug, PartialEq, Eq)]
pub enum PublicShareRoute {
    Ranking,
    Play,
    Hub { canonical_path: String },
    Author { name: String, canonical_path: String },
    Profile { user_id: String, canonical_path: String },
    CreatorWork { id: String, canonical_path: String },
    CreatorSeries { id: String, canonical_path: String },
    CommunityPost { id: String, canonical_path: String },
    CommunityCafe { slug: String, canonical_path: String },
    Pencafe { name: String, canonical_path: String },
    Collaboration { id: String, canonical_path: String },
    Promotion { id: String, canonical_path: String },
}

fn collaboration_role_label(role: &str) -> &'static str {
    match role {
        "story" => "스토리·콘티",
        "sketch" => "러프·스케치",
        "ink" => "선화",
        "flat" => "밑색",
        "color" => "채색·명암",
        "background" => "배경",
        "model3d" => "3D 모델·소재",
        "lettering" => "식자·편집",
        "animation" => "모션·영상",
        "other" => "기타·복합 작업",
        _ => "웹툰 제작 협업",
    }
}

fn decode_path_segment(value: &str) -> Option<String> {
    if value.is_empty() || value.encode_utf16().count() > MAX_PUBLIC_SEGMENT_CHARS * 3 {
        return None;
    }
    let bytes = value.as_bytes();
    if bytes.iter().enumerate().any(|(index, byte)| {
        *byte == b'%'
            && !bytes
                .get(index + 1..index + 3)
                .is_some_and(|digits| digits.iter().all(u8::is_ascii_hexdigit))
    }) {
        return None;
    }
    let decoded = percent_decode_str(value)?;
    if decoded.is_empty()
        || decoded.encode_utf16().count() > MAX_PUBLIC_SEGMENT_CHARS
        || decoded.contains('/')
        || decoded.contains('\\')
        || has_ascii_ctl(&decoded)
    {
        return None;
    }
    Some(decoded)
}

pub fn parse_public_share_path(pathname: &str) -> Option<PublicShareRoute> {
    if pathname.is_empty()
        || pathname.encode_utf16().count() > MAX_PUBLIC_PATH_CHARS
        || pathname.contains('?')
        || pathname.contains('#')
        || pathname.contains('\\')
        || has_ascii_ctl(pathname)
    {
        return None;
    }
    let trimmed = pathname.trim();
    if trimmed == "/ranking" {
        return Some(PublicShareRoute::Ranking);
    }
    if trimmed == "/play" {
        return Some(PublicShareRoute::Play);
    }
    if matches!(
        trimmed,
        "/" | "/explore"
            | "/calendar"
            | "/insights"
            | "/create"
            | "/discover"
            | "/market"
            | "/community"
            | "/learn"
    ) {
        return Some(PublicShareRoute::Hub {
            canonical_path: trimmed.to_string(),
        });
    }
    if !pathname.starts_with('/') || pathname.contains("//") {
        return None;
    }
    let mut segs = Vec::new();
    for s in pathname[1..].split('/') {
        segs.push(decode_path_segment(s)?);
    }
    let enc = |v: &str| js_encode_uri_component(v);
    match segs.as_slice() {
        [a, leaf] if a == "author" => Some(PublicShareRoute::Author {
            canonical_path: format!("/author/{}", enc(leaf)),
            name: leaf.clone(),
        }),
        [a, leaf] if a == "u" => Some(PublicShareRoute::Profile {
            canonical_path: format!("/u/{}", enc(leaf)),
            user_id: leaf.clone(),
        }),
        [a, leaf] if a == "create" && !matches!(leaf.as_str(), "challenges" | "promo" | "series") => {
            Some(PublicShareRoute::CreatorWork {
                canonical_path: format!("/create/{}", enc(leaf)),
                id: leaf.clone(),
            })
        }
        [a, b, leaf] if (a == "create" || a == "showcase") && b == "series" => {
            Some(PublicShareRoute::CreatorSeries {
                canonical_path: format!("/create/series/{}", enc(leaf)),
                id: leaf.clone(),
            })
        }
        [a, b, leaf] if a == "showcase" && b == "work" => Some(PublicShareRoute::CreatorWork {
            canonical_path: format!("/create/{}", enc(leaf)),
            id: leaf.clone(),
        }),
        [a, b, leaf] if a == "community" && b == "post" => Some(PublicShareRoute::CommunityPost {
            canonical_path: format!("/community/post/{}", enc(leaf)),
            id: leaf.clone(),
        }),
        [a, b, leaf] if a == "community" && b == "cafes" => Some(PublicShareRoute::CommunityCafe {
            canonical_path: format!("/community/cafes/{}", enc(leaf)),
            slug: leaf.clone(),
        }),
        [a, b, leaf]
            if a == "community" && b == "promote" && !matches!(leaf.as_str(), "new" | "moderation") =>
        {
            Some(PublicShareRoute::Promotion {
                canonical_path: format!("/community/promote/{}", enc(leaf)),
                id: leaf.clone(),
            })
        }
        [a, leaf] if a == "pencafe" => Some(PublicShareRoute::Pencafe {
            canonical_path: format!("/pencafe/{}", enc(leaf)),
            name: leaf.clone(),
        }),
        [a, leaf]
            if a == "collaborate"
                && !matches!(
                    leaf.as_str(),
                    "new" | "moderation" | "positions" | "gallery" | "workspace"
                ) =>
        {
            Some(PublicShareRoute::Collaboration {
                canonical_path: format!("/collaborate/{}", enc(leaf)),
                id: leaf.clone(),
            })
        }
        _ => None,
    }
}

fn legacy_author_name(raw: &str) -> Option<String> {
    // HTTP query 파싱이 한 번만 디코딩하므로 이름 안의 리터럴 '%'는 그대로 보존한다.
    let normalized: String = raw.trim().nfc().collect();
    let name = normalized.trim();
    if name.is_empty()
        || name.encode_utf16().count() > 180
        || name.contains('/')
        || name.contains('\\')
        || has_ascii_ctl(name)
    {
        return None;
    }
    Some(name.to_string())
}

fn author_name_of(v: Option<&Value>, fallback: &str) -> String {
    let s = clean_text(v.and_then(|x| x.get("name")), 120);
    if s.is_empty() { fallback.into() } else { s }
}

fn publication_directive(doc: Option<&Value>) -> Option<&serde_json::Map<String, Value>> {
    let obj = doc?.as_object()?;
    if !obj.contains_key("publication") {
        return None;
    }
    obj.get("publication").and_then(Value::as_object)
}

#[allow(clippy::too_many_arguments)]
fn build_public_page(
    origin: &str,
    canonical_path: &str,
    title_raw: &str,
    desc_raw: &str,
    image_raw: Option<&str>,
    image_alt_raw: &str,
    og_type: &str,
    schema_type: &str,
    cache_control: &'static str,
) -> OgResult {
    let name = {
        let c = clean_str(title_raw, 120);
        if c.is_empty() { "툰스튜디오".into() } else { c }
    };
    let description = compact_desc(
        desc_raw,
        "웹툰 기획부터 제작, 협업과 공개까지 툰스튜디오에서 이어가세요.",
    );
    let url = format!("{origin}{canonical_path}");
    let title = if name.ends_with("· 툰스튜디오") { name.clone() } else { format!("{name} · 툰스튜디오") };
    let image = public_share_image_url(image_raw.unwrap_or(""), origin, "/og-web.png");
    let image_alt = {
        let c = clean_str(image_alt_raw, 160);
        if c.is_empty() { format!("{name} 공유 이미지") } else { c }
    };
    let ld = json!({
        "@context": "https://schema.org",
        "@type": schema_type,
        "name": name,
        "description": description,
        "url": url,
    });
    let meta = PageMeta {
        title,
        description,
        url,
        image,
        image_alt,
        og_type: og_type.into(),
        robots: None,
        details: Vec::new(),
    };
    OgResult { status: 200, html: render_html(&meta, Some(&ld)), cache_control, robots: None, source: "public" }
}

pub(super) fn render_public_path(origin: &str, raw_path: &str, readers: &dyn OgReaders) -> Result<OgResult, OgReadError> {
    let Some(route) = parse_public_share_path(raw_path) else {
        return Ok(unavailable_result(404));
    };
    let out = match route {
        PublicShareRoute::Ranking => Some(build_public_page(origin, "/ranking", "툰스튜디오 통합 랭킹", "웹툰과 웹소설의 인기, 평점, 관심 흐름을 살펴보세요.", None, "", "website", "CollectionPage", CACHEABLE)),
        PublicShareRoute::Play => Some(build_public_page(origin, "/play", "ToonStudio 창작 놀이터", "드로잉, 색감, 이야기와 웹툰 표현을 가볍게 실험하는 창작 놀이터예요.", None, "", "website", "CollectionPage", CACHEABLE)),
        PublicShareRoute::Hub { canonical_path } => Some(build_public_page(
            origin,
            &canonical_path,
            &format!("툰스튜디오 {canonical_path}"),
            "툰스튜디오 공개 아틀리에 허브.",
            None,
            "",
            "website",
            "CollectionPage",
            CACHEABLE,
        )),
        PublicShareRoute::Pencafe { name, canonical_path } => {
            let t = format!("{name} 펜카페");
            let d = format!("{name} 독자와 창작자가 대화, 번역 소식과 창작 노하우를 나누는 공개 펜카페예요.");
            Some(build_public_page(origin, &canonical_path, &t, &d, None, &t, "website", "CollectionPage", CACHEABLE))
        }
        PublicShareRoute::Author { name, canonical_path } => readers.read_catalog_author(&name)?.and_then(|data| {
            let ws = data.get("works").and_then(Value::as_array).filter(|w| !w.is_empty())?;
            let author = { let c = clean_text(data.get("author"), 120); if c.is_empty() { name.clone() } else { c } };
            let genres: Vec<String> = data.get("genres").and_then(Value::as_array)
                .map(|a| a.iter().filter_map(|g| { let s = clean_str(g.as_str()?, 40); (!s.is_empty()).then_some(s) }).take(3).collect())
                .unwrap_or_default();
            let desc = if genres.is_empty() { format!("{author} 작가의 작품 {}편", ws.len()) } else { format!("{author} 작가의 작품 {}편 · {}", ws.len(), genres.join(" · ")) };
            let img = ws.first().and_then(|w| w.get("coverImage")).and_then(Value::as_str);
            Some(build_public_page(origin, &canonical_path, &format!("{author} 작가"), &desc, img, &format!("{author} 작가 작품"), "website", "ProfilePage", CACHEABLE))
        }),
        PublicShareRoute::Profile { user_id, canonical_path } => readers.read_creator_profile(&user_id)?.map(|p| {
            let name = { let c = clean_text(p.get("name"), 120); if c.is_empty() { "창작자".into() } else { c } };
            let bio = compact_desc(&clean_text(p.get("bio"), 200), &format!("{name} 창작자의 작품, 시리즈와 커뮤니티 활동을 확인해 보세요."));
            build_public_page(origin, &canonical_path, &format!("{name} 창작자 프로필"), &bio, p.get("avatar").and_then(Value::as_str), &format!("{name} 창작자 프로필"), "website", "ProfilePage", MUTABLE)
        }),
        PublicShareRoute::CreatorWork { id, canonical_path } => readers.read_creator_work(&id)?.and_then(|w| {
            let dir = publication_directive(w.get("doc"));
            let vis = dir.and_then(|d| d.get("visibility")).and_then(Value::as_str).unwrap_or("public");
            if w.get("status").and_then(Value::as_str) != Some("published") || vis == "private" { return None; }
            let st = dir.and_then(|d| d.get("socialTitle")).and_then(Value::as_str).map(|s| clean_str(s, 120)).unwrap_or_default();
            let title = if !st.is_empty() { st } else { let wt = clean_text(w.get("title"), 120); if wt.is_empty() { "창작 작품".into() } else { wt } };
            let sd = dir.and_then(|d| d.get("socialDescription")).and_then(Value::as_str).map(|s| clean_str(s, 200)).unwrap_or_default();
            let author = author_name_of(w.get("author"), "창작자");
            let desc_src = if !sd.is_empty() { sd } else { clean_text(w.get("description"), 200) };
            let desc = compact_desc(&desc_src, &format!("{author} 창작자의 {title} 작품을 감상해 보세요."));
            Some(build_public_page(origin, &canonical_path, &title, &desc, w.get("cover").and_then(Value::as_str), &format!("{title} 작품"), "article", "CreativeWork", MUTABLE))
        }),
        PublicShareRoute::CreatorSeries { id, canonical_path } => readers.read_creator_series(&id)?.and_then(|s| {
            let has_pub = s.get("episodeList").and_then(Value::as_array)
                .is_some_and(|eps| eps.iter().any(|e| e.get("status").and_then(Value::as_str) == Some("published")));
            if !has_pub { return None; }
            let title = { let c = clean_text(s.get("title"), 120); if c.is_empty() { "연재 시리즈".into() } else { c } };
            let author = author_name_of(s.get("author"), "창작자");
            let desc = compact_desc(&clean_text(s.get("description"), 200), &format!("{author} 창작자의 {title} 연재 시리즈를 감상해 보세요."));
            Some(build_public_page(origin, &canonical_path, &title, &desc, s.get("cover").and_then(Value::as_str), &format!("{title} 연재 시리즈"), "article", "CreativeWorkSeries", MUTABLE))
        }),
        PublicShareRoute::CommunityPost { id, canonical_path } => readers.read_community_post(&id)?.and_then(|p| {
            if p.get("scope").and_then(Value::as_str) == Some("cafe") { return None; }
            let title = { let c = clean_text(p.get("title"), 120); if c.is_empty() { "커뮤니티 글".into() } else { c } };
            let img = p.get("images").and_then(Value::as_array).and_then(|a| a.iter().find_map(Value::as_str));
            let desc = compact_desc(&clean_text(p.get("text"), 200), "웹툰 독자와 창작자가 나눈 이야기를 확인해 보세요.");
            Some(build_public_page(origin, &canonical_path, &title, &desc, img, &format!("{title} 커뮤니티 글"), "article", "DiscussionForumPosting", MUTABLE))
        }),
        PublicShareRoute::CommunityCafe { slug, canonical_path } => readers.read_community_cafe(&slug)?.and_then(|c| {
            if c.get("visibility").and_then(Value::as_str) != Some("public") || c.get("status").and_then(Value::as_str) != Some("active") { return None; }
            let name = { let cn = clean_text(c.get("name"), 120); if cn.is_empty() { "회원 커뮤니티".into() } else { cn } };
            let desc = compact_desc(&clean_text(c.get("description"), 200), &format!("{name} 회원들과 웹툰 창작 이야기를 나눠 보세요."));
            Some(build_public_page(origin, &canonical_path, &name, &desc, None, &format!("{name} 커뮤니티"), "website", "CollectionPage", MUTABLE))
        }),
        PublicShareRoute::Collaboration { id, canonical_path } => readers.read_collaboration_post(&id)?.and_then(|p| {
            if p.get("hidden").and_then(Value::as_bool) == Some(true) || p.get("status").and_then(Value::as_str) != Some("open") || p.get("expired").and_then(Value::as_bool) == Some(true) { return None; }
            let title = { let c = clean_text(p.get("title"), 120); if c.is_empty() { "구인·의뢰 공고".into() } else { c } };
            let joined = [clean_text(p.get("role"), 80), clean_text(p.get("details").and_then(|d| d.get("description")), 180)]
                .into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
            let desc = compact_desc(&joined, "웹툰 제작을 함께할 창작자와 작업 의뢰를 확인해 보세요.");
            Some(build_public_page(origin, &canonical_path, &title, &desc, None, &format!("{title} 구인·의뢰 공고"), "article", "JobPosting", MUTABLE))
        }),
        PublicShareRoute::Promotion { id, canonical_path } => readers.read_promotion_post(&id)?.and_then(|res| {
            let post = res.get("post").unwrap_or(&res);
            if post.get("hidden").and_then(Value::as_bool) == Some(true) || post.get("archived").and_then(Value::as_bool) == Some(true) { return None; }
            let pt = { let c = clean_text(post.get("title"), 120); if c.is_empty() { "작가 홍보".into() } else { c } };
            let st = clean_text(post.get("seriesTitle"), 120);
            let title = if st.is_empty() { pt.clone() } else { format!("{pt} · {st}") };
            let warn = clean_text(post.get("contentWarning"), 160);
            let desc = if !warn.is_empty() { format!("{} · 콘텐츠 안내: {warn}", if st.is_empty() { &pt } else { &st }) } else { compact_desc(&clean_text(post.get("description"), 200), "웹툰 신작과 창작자의 작업 이야기를 확인해 보세요.") };
            Some(build_public_page(origin, &canonical_path, &title, &desc, post.get("cover").and_then(Value::as_str), &format!("{pt} 홍보 이미지"), "article", "CreativeWork", MUTABLE))
        }),
    };
    Ok(out.unwrap_or_else(|| unavailable_result(404)))
}

pub(super) fn resolve_query_share(origin: &str, req: &HttpRequest, readers: &dyn OgReaders) -> Result<Option<OgResult>, OgReadError> {
    if let Some(raw) = query_first_present(req, "creatorWorkId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(w) = readers.read_creator_work(&id)? else { return Ok(Some(unavailable_result(404))); };
        let dir = publication_directive(w.get("doc"));
        if clean_text(w.get("id"), 180).is_empty() || w.get("status").and_then(Value::as_str) != Some("published") || dir.and_then(|d| d.get("visibility")).and_then(Value::as_str) == Some("private") { return Ok(Some(unavailable_result(404))); }
        let st = clean_text(dir.and_then(|d| d.get("socialTitle")), 120);
        let title = if !st.is_empty() { st } else { clean_text(w.get("title"), 120) };
        if title.is_empty() { return Ok(Some(unavailable_result(404))); }
        let author = author_name_of(w.get("author"), "툰스튜디오 창작자");
        let sd = clean_text(dir.and_then(|d| d.get("socialDescription")), 200);
        let desc_src = if !sd.is_empty() { sd } else { clean_text(w.get("description"), 200) };
        let desc = compact_desc(&desc_src, &format!("{author} 창작자의 {title} 작품을 감상해 보세요."));
        let path = format!("/create/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let img = public_share_image_url(w.get("cover").and_then(Value::as_str).unwrap_or(""), origin, DEFAULT_SHARE_IMAGE_PATH);
        let tags: Vec<String> = w.get("tags").and_then(Value::as_array).map(|a| a.iter().filter_map(|t| { let c = clean_str(t.as_str()?, 40); (!c.is_empty()).then_some(c) }).take(12).collect()).unwrap_or_default();
        let mut ld = json!({ "@context": "https://schema.org", "@type": "CreativeWork", "@id": format!("{url}#work"), "name": title, "description": desc, "image": img, "url": url, "author": { "@type": "Person", "name": author }, "inLanguage": "ko" });
        if let Some(m) = ld.as_object_mut() {
            let ca = clean_text(w.get("createdAt"), 40); if !ca.is_empty() { m.insert("datePublished".into(), json!(ca)); }
            if !tags.is_empty() { m.insert("keywords".into(), json!(tags.join(", "))); }
        }
        return Ok(Some(build_share_page(origin, &path, "creator-work", title, desc, &img, format!("{} 작품 표지", w.get("title").and_then(Value::as_str).unwrap_or("")), "article", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "creatorSeriesId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(s) = readers.read_creator_series(&id)? else { return Ok(Some(unavailable_result(404))); };
        let Some(eps) = s.get("episodeList").and_then(Value::as_array).filter(|e| !e.is_empty()) else { return Ok(Some(unavailable_result(404))); };
        let title = clean_text(s.get("title"), 120);
        if clean_text(s.get("id"), 180).is_empty() || title.is_empty() { return Ok(Some(unavailable_result(404))); }
        let author = author_name_of(s.get("author"), "툰스튜디오 창작자");
        let desc = compact_desc(&clean_text(s.get("description"), 200), &format!("{author} 창작자의 {title} 연재 작품을 회차별로 감상해 보세요."));
        let path = format!("/create/series/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let img = public_share_image_url(s.get("cover").and_then(Value::as_str).unwrap_or(""), origin, DEFAULT_SHARE_IMAGE_PATH);
        let ld = json!({ "@context": "https://schema.org", "@type": "CreativeWorkSeries", "@id": format!("{url}#series"), "name": title, "description": desc, "image": img, "url": url, "author": { "@type": "Person", "name": author }, "numberOfItems": eps.len(), "inLanguage": "ko" });
        return Ok(Some(build_share_page(origin, &path, "creator-series", title.clone(), desc, &img, format!("{title} 연재 표지"), "article", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "profileUserId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(p) = readers.read_creator_profile(&id)? else { return Ok(Some(unavailable_result(404))); };
        if clean_text(p.get("id"), 180).is_empty() { return Ok(Some(unavailable_result(404))); }
        let name = { let c = clean_text(p.get("name"), 120); if c.is_empty() { "창작자".into() } else { c } };
        let desc = compact_desc(&clean_text(p.get("bio"), 200), &format!("{name} 창작자의 공개 작품과 연재 시리즈를 확인해 보세요."));
        let path = format!("/u/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let img = public_share_image_url(p.get("avatar").and_then(Value::as_str).unwrap_or(""), origin, DEFAULT_SHARE_IMAGE_PATH);
        let ld = json!({ "@context": "https://schema.org", "@graph": [{ "@type": "ProfilePage", "@id": format!("{url}#profile"), "name": format!("{name} 창작자 프로필"), "description": desc, "url": url, "mainEntity": { "@id": format!("{url}#person") } }, { "@type": "Person", "@id": format!("{url}#person"), "name": name, "image": img, "url": url }] });
        return Ok(Some(build_share_page(origin, &path, "creator-profile", format!("{name} 창작자 프로필"), desc, &img, format!("{name} 창작자 프로필"), "profile", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "authorName") {
        let Some(name_q) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(a) = readers.read_catalog_author(&name_q)? else { return Ok(Some(unavailable_result(404))); };
        let name = clean_text(a.get("author"), 120);
        let Some(ws) = a.get("works").and_then(Value::as_array).filter(|w| !w.is_empty()) else { return Ok(Some(unavailable_result(404))); };
        if name.is_empty() { return Ok(Some(unavailable_result(404))); }
        let genres: Vec<String> = a.get("genres").and_then(Value::as_array).map(|g| g.iter().filter_map(|v| { let c = clean_str(v.as_str()?, 40); (!c.is_empty()).then_some(c) }).take(4).collect()).unwrap_or_default();
        let desc = if genres.is_empty() { format!("{name} 작가의 작품 {}편", ws.len()) } else { format!("{name} 작가의 작품 {}편 · {}", ws.len(), genres.join(" · ")) };
        let path = format!("/author/{}", js_encode_uri_component(&name_q));
        let img = ws.first().and_then(|w| w.get("coverImage")).and_then(Value::as_str).unwrap_or("");
        let ld = json!({ "@context": "https://schema.org", "@type": "CollectionPage", "name": format!("{name} 작가 작품 모음"), "description": desc, "url": format!("{origin}{path}"), "about": { "@type": "Person", "name": name }, "numberOfItems": ws.len() });
        return Ok(Some(build_share_page(origin, &path, "catalog-author", format!("{name} 작가"), desc, img, format!("{name} 작가 작품 모음"), "profile", ld, CACHEABLE)));
    }
    if let Some(raw) = query_first_present(req, "communityPostId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(p) = readers.read_community_post(&id)? else { return Ok(Some(unavailable_result(404))); };
        let title = clean_text(p.get("title"), 120);
        if clean_text(p.get("id"), 180).is_empty() || p.get("scope").and_then(Value::as_str) == Some("cafe") || title.is_empty() { return Ok(Some(unavailable_result(404))); }
        let author = author_name_of(p.get("author"), "커뮤니티 회원");
        let target = clean_text(p.get("targetLabel"), 100);
        let text = clean_text(p.get("text"), 180);
        let desc = compact_desc(&if target.is_empty() { text } else { format!("{target} · {text}") }, "웹툰 작품과 작가를 주제로 나누는 커뮤니티 토론이에요.");
        let path = format!("/community/post/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let mut ld = json!({ "@context": "https://schema.org", "@type": "DiscussionForumPosting", "headline": title, "articleBody": clean_text(p.get("text"), 4_000), "description": desc, "url": url, "author": { "@type": "Person", "name": author }, "inLanguage": "ko" });
        let ca = clean_text(p.get("createdAt"), 40); if !ca.is_empty() { if let Some(m) = ld.as_object_mut() { m.insert("datePublished".into(), json!(ca)); } }
        return Ok(Some(build_share_page(origin, &path, "community-post", title.clone(), desc, "", format!("{title} 커뮤니티 글"), "article", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "communityCafeSlug") {
        let Some(slug) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(c) = readers.read_community_cafe(&slug)? else { return Ok(Some(unavailable_result(404))); };
        let name = clean_text(c.get("name"), 120);
        if clean_text(c.get("id"), 180).is_empty() || c.get("visibility").and_then(Value::as_str) != Some("public") || c.get("status").and_then(Value::as_str) != Some("active") || name.is_empty() { return Ok(Some(unavailable_result(404))); }
        let desc = compact_desc(&clean_text(c.get("description"), 200), &format!("{name}에서 웹툰 창작자와 독자가 함께 이야기해요."));
        let path = format!("/community/cafes/{}", js_encode_uri_component(&slug));
        let ld = json!({ "@context": "https://schema.org", "@type": "OnlineCommunity", "name": name, "description": desc, "url": format!("{origin}{path}") });
        return Ok(Some(build_share_page(origin, &path, "community-cafe", name.clone(), desc, "", format!("{name} 커뮤니티"), "website", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "pencafeName") {
        let Some(name) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let title = format!("{name} 펜카페");
        let desc = format!("{name} 독자와 창작자가 대화, 번역 소식과 창작 노하우를 나누는 공개 펜카페예요.");
        let path = format!("/pencafe/{}", js_encode_uri_component(&name));
        let ld = json!({ "@context": "https://schema.org", "@type": "OnlineCommunity", "name": title, "description": desc, "url": format!("{origin}{path}") });
        return Ok(Some(build_share_page(origin, &path, "pencafe", title.clone(), desc, "", title, "website", ld, CACHEABLE)));
    }
    if let Some(raw) = query_first_present(req, "collaborationPostId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(p) = readers.read_collaboration_post(&id)? else { return Ok(Some(unavailable_result(404))); };
        let title = clean_text(p.get("title"), 120);
        if clean_text(p.get("id"), 180).is_empty() || p.get("hidden").and_then(Value::as_bool) == Some(true) || p.get("status").and_then(Value::as_str) != Some("open") || p.get("expired").and_then(Value::as_bool) == Some(true) || title.is_empty() { return Ok(Some(unavailable_result(404))); }
        let role_label = collaboration_role_label(&clean_text(p.get("role"), 40));
        let details = p.get("details");
        let raw_d = clean_text(details.and_then(|d| d.get("description")), 180);
        let desc = compact_desc(&format!("{role_label} · {raw_d}"), "웹툰 제작을 함께할 창작자와 작업 의뢰를 찾아보세요.");
        let path = format!("/collaborate/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let mut ld = json!({ "@context": "https://schema.org", "@type": "JobPosting", "title": title, "description": clean_text(details.and_then(|d| d.get("description")), 4_000), "url": url, "hiringOrganization": { "@type": "Person", "name": author_name_of(p.get("author"), "툰스튜디오 창작자") }, "employmentType": role_label });
        if let Some(m) = ld.as_object_mut() {
            let ca = clean_text(p.get("createdAt"), 40); if !ca.is_empty() { m.insert("datePosted".into(), json!(ca)); }
            let dl = clean_text(details.and_then(|d| d.get("deadline")), 40); if !dl.is_empty() { m.insert("validThrough".into(), json!(dl)); }
        }
        return Ok(Some(build_share_page(origin, &path, "collaboration", title.clone(), desc, "", format!("{title} 협업 공고"), "article", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "promotionPostId") {
        let Some(id) = legacy_author_name(raw) else { return Ok(Some(unavailable_result(404))); };
        let Some(p) = readers.read_promotion_post(&id)? else { return Ok(Some(unavailable_result(404))); };
        let title = clean_text(p.get("title"), 120);
        if clean_text(p.get("id"), 180).is_empty() || p.get("hidden").and_then(Value::as_bool) == Some(true) || p.get("archived").and_then(Value::as_bool) == Some(true) || title.is_empty() { return Ok(Some(unavailable_result(404))); }
        let author = author_name_of(p.get("author"), "툰스튜디오 창작자");
        let desc = compact_desc(&format!("{} · {} · {}", clean_text(p.get("seriesTitle"), 100), clean_text(p.get("genre"), 40), clean_text(p.get("description"), 180)), &format!("{author} 창작자의 작품 홍보 게시물이에요."));
        let path = format!("/community/promote/{}", js_encode_uri_component(&id));
        let url = format!("{origin}{path}");
        let img = public_share_image_url(p.get("cover").and_then(Value::as_str).unwrap_or(""), origin, DEFAULT_SHARE_IMAGE_PATH);
        let mut ld = json!({ "@context": "https://schema.org", "@type": "Article", "headline": title, "description": desc, "image": img, "url": url, "author": { "@type": "Person", "name": author }, "inLanguage": "ko" });
        if let Some(m) = ld.as_object_mut() {
            let ca = clean_text(p.get("createdAt"), 40); if !ca.is_empty() { m.insert("datePublished".into(), json!(ca)); }
            let ua = clean_text(p.get("updatedAt"), 40); if !ua.is_empty() { m.insert("dateModified".into(), json!(ua)); }
        }
        return Ok(Some(build_share_page(origin, &path, "promotion", title.clone(), desc, &img, format!("{title} 작품 홍보"), "article", ld, MUTABLE)));
    }
    if let Some(raw) = query_first_present(req, "staticPage") {
        let key = clean_str(raw, 40);
        return Ok(Some(match key.as_str() {
            "ranking" => build_share_page(origin, "/ranking", "ranking", "웹툰·웹소설 랭킹".into(), "지금 주목받는 웹툰과 웹소설 순위를 플랫폼과 장르별로 살펴보세요.".into(), "", "웹툰·웹소설 랭킹".into(), "website", json!({ "@context": "https://schema.org", "@type": "ItemList", "name": "웹툰·웹소설 랭킹", "description": "지금 주목받는 웹툰과 웹소설 순위를 플랫폼과 장르별로 살펴보세요.", "url": format!("{origin}/ranking") }), CACHEABLE),
            "play" => build_share_page(origin, "/play", "play", "웹툰 플레이그라운드".into(), "웹툰 취향과 작품 세계를 가볍게 탐색하는 인터랙티브 콘텐츠를 즐겨 보세요.".into(), "", "웹툰 플레이그라운드".into(), "website", json!({ "@context": "https://schema.org", "@type": "WebPage", "name": "웹툰 플레이그라운드", "description": "웹툰 취향과 작품 세계를 가볍게 탐색하는 인터랙티브 콘텐츠를 즐겨 보세요.", "url": format!("{origin}/play") }), CACHEABLE),
            _ => unavailable_result(404),
        }));
    }
    Ok(None)
}
