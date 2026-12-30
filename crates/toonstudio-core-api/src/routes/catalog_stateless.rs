#![forbid(unsafe_code)]
//! `catalog` 무상태 엔드포인트 (`/api/go/:platformId`, `/api/recommend`, `/api/kmas/references`, `/api/cover`).

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::catalog::title_score;
use super::catalog_kmas::handle_kmas_references;
pub use super::catalog_kmas::KmasCacheState;
use crate::catalog_store::{CatalogStore, CatalogTitle};
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundHttpClient;
use crate::security_middleware::ApiError;

pub(super) const COVER_ORIGINS: &[&str] = &[
    "https://image-comic.pstatic.net",
    "https://comicthumb-phinf.pstatic.net",
    "https://series-phinf.pstatic.net",
    "https://bookthumb-phinf.pstatic.net",
    "https://ssl.pstatic.net",
    "https://kr-a.kakaopagecdn.com",
    "https://kr-a2.kakaopagecdn.com",
    "https://t1.kakaocdn.net",
    "https://t2.kakaocdn.net",
    "https://t3.kakaocdn.net",
    "https://ccdn.lezhin.com",
    "https://img.ridicdn.net",
    "https://dn-img-page.kakao.com",
    "https://cdn1.munpia.com",
    "https://cf-image.joara.com",
    "https://d3mcojo3jv0dbr.cloudfront.net",
    "https://img.mrblue.com",
    "https://bookimg.bookcube.com",
    "https://img-books.onestore.co.kr",
    "https://image.yes24.com",
    "https://images.novelpia.com",
    "https://novelpia.com",
    "https://image.balcony.studio",
    "https://cdn.balcony.studio",
    "https://toptoon.com",
    "https://cdn.toptoon.com",
    "https://smurfs.toptoon.com",
    "https://toomics.com",
    "https://cdn.toomics.com",
    "https://thumb.toomics.com",
    "https://contents.kyobobook.co.kr",
    "https://www.comico.kr",
    "https://www.kmas.or.kr",
];

const PLATFORM_ORIGINS: &[(&str, &[&str])] = &[
    (
        "naver",
        &["https://series.naver.com", "https://comic.naver.com"],
    ),
    (
        "naver-webtoon",
        &["https://comic.naver.com", "https://m.comic.naver.com"],
    ),
    (
        "naver-series",
        &["https://series.naver.com", "https://m.series.naver.com"],
    ),
    ("kakao-page", &["https://page.kakao.com"]),
    ("kakao-webtoon", &["https://webtoon.kakao.com"]),
    (
        "ridi",
        &["https://ridibooks.com", "https://www.ridibooks.com"],
    ),
    (
        "munpia",
        &[
            "https://novel.munpia.com",
            "https://www.munpia.com",
            "https://m.munpia.com",
        ],
    ),
    ("joara", &["https://www.joara.com", "https://m.joara.com"]),
    (
        "novelpia",
        &["https://novelpia.com", "https://www.novelpia.com"],
    ),
    (
        "lezhin",
        &["https://www.lezhin.com", "https://www.lezhinus.com"],
    ),
    (
        "bomtoon",
        &["https://www.bomtoon.com", "https://bomtoon.com"],
    ),
    (
        "toptoon",
        &["https://toptoon.com", "https://www.toptoon.com"],
    ),
    ("postype", &["https://www.postype.com"]),
    (
        "mrblue",
        &["https://www.mrblue.com", "https://m.mrblue.com"],
    ),
    ("comico", &["https://www.comico.kr"]),
    (
        "toomics",
        &["https://toomics.com", "https://www.toomics.com"],
    ),
    (
        "bookcube",
        &["https://www.bookcube.com", "https://m.bookcube.com"],
    ),
    (
        "onestory",
        &["https://onestory.co.kr", "https://www.onestory.co.kr"],
    ),
    (
        "kyobo",
        &[
            "https://ebook-product.kyobobook.co.kr",
            "https://product.kyobobook.co.kr",
            "https://www.kyobobook.co.kr",
        ],
    ),
    ("yes24", &["https://www.yes24.com", "https://m.yes24.com"]),
    ("kmas", &["https://www.kmas.or.kr"]),
];

const AFFILIATES: &[(&str, &str, &str)] = &[
    ("ridi", "ridi_affiliate", "toonstudio"),
    ("yes24", "yes_aff", "toonstudio"),
    ("kyobo", "kb_aff", "toonstudio"),
    ("munpia", "munpia_aff", "toonstudio"),
    ("novelpia", "novelpia_aff", "toonstudio"),
];

pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    catalog: &CatalogStore,
    kmas: &KmasCacheState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_env(req, config, catalog, kmas, outbound, &|k| {
        std::env::var(k).ok()
    })
}

pub fn handle_with_env(
    req: &HttpRequest,
    config: &ServerConfig,
    catalog: &CatalogStore,
    kmas: &KmasCacheState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method.is_read_only() && req.path == "/api/cover" {
        if let Some(res) = super::catalog_cover::handle(req, config, outbound, env) {
            return Ok(Some(res));
        }
    }
    if req.method == HttpMethod::Get {
        if let Some(pid) = req.path.strip_prefix("/api/go/") {
            if !pid.is_empty() && !pid.contains('/') {
                return Ok(Some(handle_affiliate_redirect(pid, req)));
            }
        }
        if req.path == "/api/kmas/references" {
            return handle_kmas_references(req, kmas, outbound, env).map(Some);
        }
    }
    if req.method == HttpMethod::Post && req.path == "/api/recommend" {
        return Ok(Some(handle_recommend(req, config, catalog)));
    }
    Ok(None)
}

pub(super) fn split_https_allowlisted<'a>(
    raw: &str,
    allowed_origins: &[&'a str],
) -> Option<(&'a str, String)> {
    split_https_allowlisted_inner(raw, allowed_origins, false)
}

fn split_https_allowlisted_inner<'a>(
    raw: &str,
    allowed_origins: &[&'a str],
    keep_fragment: bool,
) -> Option<(&'a str, String)> {
    if raw.len() > 8192 || raw.chars().any(char::is_control) {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
    {
        return None;
    }
    let host_str = parsed.host_str()?;
    let candidate_origin = format!("https://{}", host_str.to_ascii_lowercase());
    let matched_origin = allowed_origins
        .iter()
        .copied()
        .find(|allowed| *allowed == candidate_origin)?;
    let query_part = match parsed.query() {
        Some(q) if !q.is_empty() => format!("?{q}"),
        _ => String::new(),
    };
    let frag_part = match parsed.fragment() {
        Some(f) if keep_fragment && !f.is_empty() => format!("#{f}"),
        _ => String::new(),
    };
    Some((
        matched_origin,
        format!("{matched_origin}{}{}{}", parsed.path(), query_part, frag_part),
    ))
}

fn handle_affiliate_redirect(platform_id: &str, req: &HttpRequest) -> HttpResponse {
    let Some(to_url) = req.query_first("to") else {
        return text_res(400, "missing destination url ('to')");
    };
    let Some((_, origins)) = PLATFORM_ORIGINS.iter().find(|(id, _)| *id == platform_id) else {
        return text_res(400, "unsupported destination url");
    };
    let Some((_, sanitized)) = split_https_allowlisted_inner(to_url, origins, true) else {
        return text_res(400, "unsupported destination url");
    };
    let final_url = build_affiliate_url(platform_id, &sanitized);
    let mut res = HttpResponse::empty(302);
    res.set_header("Location", &final_url);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn build_affiliate_url(platform_id: &str, clean_url: &str) -> String {
    let Some((_, param, val)) = AFFILIATES.iter().find(|(id, _, _)| *id == platform_id) else {
        return clean_url.to_string();
    };
    let (base_with_q, frag) = match clean_url.find('#') {
        Some(idx) => (&clean_url[..idx], &clean_url[idx..]),
        None => (clean_url, ""),
    };
    let (base, existing_q) = match base_with_q.find('?') {
        Some(idx) => (&base_with_q[..idx], Some(&base_with_q[idx + 1..])),
        None => (base_with_q, None),
    };
    let mut pairs: Vec<String> = existing_q
        .unwrap_or("")
        .split('&')
        .filter(|kv| !kv.is_empty())
        .filter(|kv| {
            kv.split_once('=')
                .map(|(k, _)| k != *param)
                .unwrap_or(*kv != *param)
        })
        .map(str::to_string)
        .collect();
    pairs.push(format!("{param}={val}"));
    format!("{base}?{}{frag}", pairs.join("&"))
}

pub(super) fn text_res(status: u16, msg: &str) -> HttpResponse {
    let mut res = HttpResponse {
        status,
        headers: vec![("Content-Type".into(), "text/plain; charset=utf-8".into())],
        body: crate::http_types::ResponseBody::Bytes(bytes::Bytes::copy_from_slice(msg.as_bytes())),
    };
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecommendBody {
    #[serde(default)]
    picked: Vec<String>,
    #[serde(default)]
    seed_id: Option<String>,
    #[serde(default)]
    ratings: HashMap<String, Value>,
    #[serde(default)]
    reads: HashMap<String, Value>,
}

pub(super) fn similarity(a: &CatalogTitle, b: &CatalogTitle) -> f64 {
    if a.id == b.id {
        return 0.0;
    }
    let g_inter = a.genres.iter().filter(|g| b.genres.contains(g)).count();
    let g_union = (a.genres.len() + b.genres.len() - g_inter).max(1);
    let t_inter = a.tags.iter().filter(|t| b.tags.contains(t)).count();
    let t_union = (a.tags.len() + b.tags.len() - t_inter).max(1);
    let mut score =
        (g_inter as f64 / g_union as f64) * 0.55 + (t_inter as f64 / t_union as f64) * 0.35;
    if a.work_type == b.work_type {
        score += 0.06;
    }
    if a.age_rating == b.age_rating {
        score += 0.02;
    }
    let adapted = a.adapted_from.as_deref();
    if adapted.is_some_and(|x| x == b.id || Some(x) == b.adapted_from.as_deref())
        || b.adapted_from.as_deref() == Some(a.id.as_str())
    {
        score += 0.4;
    }
    score
}

fn handle_recommend(
    req: &HttpRequest,
    config: &ServerConfig,
    catalog: &CatalogStore,
) -> HttpResponse {
    let body: RecommendBody = serde_json::from_slice(&req.body).unwrap_or(RecommendBody {
        picked: Vec::new(),
        seed_id: None,
        ratings: HashMap::new(),
        reads: HashMap::new(),
    });
    let ratings: HashMap<String, f64> = body
        .ratings
        .into_iter()
        .filter_map(|(k, v)| v.as_f64().filter(|n| n.is_finite()).map(|n| (k, n)))
        .collect();
    let reads: HashMap<String, String> = body
        .reads
        .into_iter()
        .filter_map(|(k, v)| match v.as_str() {
            Some("done" | "reading" | "want") => Some((k, v.as_str().unwrap_or("").to_string())),
            _ => None,
        })
        .collect();
    let mut seen: HashSet<&str> = ratings.keys().map(String::as_str).collect();
    seen.extend(reads.keys().map(String::as_str));

    catalog.snapshot_read(config.catalog_file.as_deref(), |snap| {
        let mut genre_w: HashMap<&str, f64> = HashMap::new();
        let mut tag_w: HashMap<&str, f64> = HashMap::new();
        let (mut sum, mut rated_count) = (0.0_f64, 0usize);
        for t in &snap.titles {
            let weight = if let Some(&r) = ratings.get(t.id.as_str()) {
                sum += r;
                rated_count += 1;
                Some(r - 3.0)
            } else {
                match reads.get(t.id.as_str()).map(String::as_str) {
                    Some("done" | "reading") => Some(1.0),
                    Some("want") => Some(0.5),
                    _ => None,
                }
            };
            if let Some(w) = weight {
                for g in &t.genres {
                    *genre_w.entry(g.as_str()).or_default() += w;
                }
                for tag in &t.tags {
                    *tag_w.entry(tag.as_str()).or_default() += w * 0.7;
                }
            }
        }
        let mut top_genres: Vec<(String, f64)> = genre_w
            .into_iter()
            .filter(|(_, w)| *w > 0.0)
            .map(|(k, w)| (k.to_string(), w))
            .collect();
        top_genres.sort_by(|a, b| b.1.total_cmp(&a.1));
        top_genres.truncate(6);
        let mut top_tags: Vec<(String, f64)> = tag_w
            .into_iter()
            .filter(|(_, w)| *w > 0.0)
            .map(|(k, w)| (k.to_string(), w))
            .collect();
        top_tags.sort_by(|a, b| b.1.total_cmp(&a.1));
        top_tags.truncate(6);

        let genres: Vec<String> = if body.picked.is_empty() {
            top_genres.iter().take(3).map(|(n, _)| n.clone()).collect()
        } else {
            body.picked
        };
        let reading: Vec<&CatalogTitle> = reads
            .iter()
            .filter(|(_, s)| matches!(s.as_str(), "reading" | "want"))
            .filter_map(|(id, _)| snap.by_id.get(id.as_str()).map(|&idx| &snap.titles[idx]))
            .collect();

        let mut picked_recs: Vec<&CatalogTitle> = if genres.is_empty() {
            snap.titles.iter().filter(|t| t.featured).take(12).collect()
        } else {
            let mut matched: Vec<&CatalogTitle> = snap
                .titles
                .iter()
                .filter(|t| {
                    !seen.contains(t.id.as_str())
                        && t.genres
                            .iter()
                            .any(|g| genres.iter().any(|x| x.as_str() == g.as_str()))
                })
                .collect();
            matched.sort_by(|a, b| title_score(b, "rating").total_cmp(&title_score(a, "rating")));
            matched.truncate(15);
            matched
        };
        if picked_recs.is_empty() && !genres.is_empty() {
            picked_recs = Vec::new();
        }

        let taste_recs = build_taste_recs(&snap.titles, &seen, &top_genres, &top_tags);

        let mut popular: Vec<&CatalogTitle> = snap.titles.iter().collect();
        popular.sort_by(|a, b| b.stats.views.total_cmp(&a.stats.views));
        popular.truncate(12);

        let seed = body
            .seed_id
            .as_deref()
            .and_then(|id| snap.by_id.get(id).map(|&i| &snap.titles[i]))
            .or_else(|| popular.first().copied());
        let similar: Vec<&CatalogTitle> = if let Some(s) = seed {
            let mut scored: Vec<(&CatalogTitle, f64)> = snap
                .titles
                .iter()
                .filter_map(|t| {
                    let sim = similarity(s, t);
                    (sim > 0.05).then_some((t, sim))
                })
                .collect();
            scored.sort_by(|a, b| {
                b.1.total_cmp(&a.1)
                    .then_with(|| b.0.stats.rating_avg.total_cmp(&a.0.stats.rating_avg))
            });
            scored.into_iter().take(12).map(|(t, _)| t).collect()
        } else {
            Vec::new()
        };

        let top_genres_json: Vec<Value> = top_genres
            .into_iter()
            .map(|(name, weight)| json!({ "name": name, "weight": weight }))
            .collect();
        let _avg_rating = if rated_count > 0 {
            sum / rated_count as f64
        } else {
            0.0
        };
        let mut res = HttpResponse::json(
            200,
            &json!({
                "pickedRecs": picked_recs,
                "pickedLabelGenres": genres,
                "tasteRecs": taste_recs,
                "reading": reading,
                "popular": popular,
                "seed": seed,
                "similar": similar,
                "profile": {
                    "ratedCount": rated_count,
                    "readCount": reads.len(),
                    "topGenres": top_genres_json,
                },
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            }),
        );
        res.set_header("Cache-Control", "no-store, max-age=0");
        res
    })
}

fn build_taste_recs(
    titles: &[CatalogTitle],
    seen: &HashSet<&str>,
    top_genres: &[(String, f64)],
    top_tags: &[(String, f64)],
) -> Vec<Value> {
    if top_genres.is_empty() && top_tags.is_empty() {
        return Vec::new();
    }
    let gw: HashMap<&str, f64> = top_genres.iter().map(|(k, v)| (k.as_str(), *v)).collect();
    let tw: HashMap<&str, f64> = top_tags.iter().map(|(k, v)| (k.as_str(), *v)).collect();
    let mut scored: Vec<(&CatalogTitle, f64, String)> = Vec::new();
    for t in titles {
        if seen.contains(t.id.as_str()) {
            continue;
        }
        let (mut score, mut mg, mut mt) = (0.0_f64, None, None);
        for g in &t.genres {
            if let Some(&w) = gw.get(g.as_str()) {
                score += w;
                mg.get_or_insert(g.as_str());
            }
        }
        for tag in &t.tags {
            if let Some(&w) = tw.get(tag.as_str()) {
                score += w * 0.6;
                mt.get_or_insert(tag.as_str());
            }
        }
        if mg.is_some() || mt.is_some() {
            score += (t.stats.rating_avg - 3.5) * 2.0;
            let reason = match (mg, mt) {
                (Some(g), Some(tag)) => format!("'{g}' 취향 + {tag} 코드"),
                (Some(g), None) => format!("즐겨보는 '{g}' 장르"),
                (None, Some(tag)) => format!("{tag} 코드 일치"),
                _ => "평점 높은 추천작".into(),
            };
            scored.push((t, score, reason));
        }
    }
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    scored.truncate(12);
    scored
        .into_iter()
        .map(|(title, _, reason)| json!({ "title": title, "reason": reason }))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundError, OutboundRequest, OutboundResponse};

    struct StubOutbound;
    impl OutboundHttpClient for StubOutbound {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            Err(OutboundError::Network)
        }
    }

    fn test_req(method: HttpMethod, path: &str, raw_query: &str, body: &[u8]) -> HttpRequest {
        let mut query = HashMap::new();
        for pair in raw_query.split('&').filter(|p| !p.is_empty()) {
            if let Some((k, v)) = pair.split_once('=') {
                query
                    .entry(k.to_string())
                    .or_insert_with(Vec::new)
                    .push(v.to_string());
            }
        }
        HttpRequest {
            method,
            raw_target: if raw_query.is_empty() {
                path.into()
            } else {
                format!("{path}?{raw_query}")
            },
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: raw_query.into(),
            query,
            headers: Vec::new(),
            body: body.to_vec().into(),
        }
    }

    #[test]
    fn go_redirect_enforces_allowlist_and_appends_affiliate_tag() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let catalog = CatalogStore::new();
        let kmas = KmasCacheState::new();
        let bad_p = test_req(
            HttpMethod::Get,
            "/api/go/unknown",
            "to=https%3A%2F%2Fexample.com",
            b"",
        );
        let r = handle(&bad_p, &cfg, &catalog, &kmas, &StubOutbound)
            .unwrap()
            .unwrap();
        assert_eq!(r.status, 400);

        let ssrf = test_req(
            HttpMethod::Get,
            "/api/go/naver",
            "to=https://evil.example.com/comic",
            b"",
        );
        let r2 = handle(&ssrf, &cfg, &catalog, &kmas, &StubOutbound)
            .unwrap()
            .unwrap();
        assert_eq!(r2.status, 400);

        let mut ok = test_req(HttpMethod::Get, "/api/go/ridi", "", b"");
        ok.query.insert(
            "to".into(),
            vec!["https://ridibooks.com/books/1?ridi_affiliate=old#top".into()],
        );
        let r3 = handle(&ok, &cfg, &catalog, &kmas, &StubOutbound)
            .unwrap()
            .unwrap();
        assert_eq!(r3.status, 302);
        let loc = r3
            .headers
            .iter()
            .find(|(k, _)| k == "Location")
            .map(|(_, v)| v.as_ref())
            .unwrap();
        assert_eq!(
            loc,
            "https://ridibooks.com/books/1?ridi_affiliate=toonstudio#top"
        );

        let mut naver = test_req(HttpMethod::Get, "/api/go/naver", "", b"");
        naver.query.insert(
            "to".into(),
            vec!["https://comic.naver.com/webtoon/list?titleId=1".into()],
        );
        let r4 = handle(&naver, &cfg, &catalog, &kmas, &StubOutbound)
            .unwrap()
            .unwrap();
        assert_eq!(r4.status, 302);
        let loc4 = r4
            .headers
            .iter()
            .find(|(k, _)| k == "Location")
            .map(|(_, v)| v.as_ref())
            .unwrap();
        assert_eq!(loc4, "https://comic.naver.com/webtoon/list?titleId=1");
    }

    #[test]
    fn recommend_computes_taste_profile_and_similar_titles() {
        let dir = std::env::temp_dir().join("toonstudio_test_recommend.json");
        let sample = r#"{"titles":[
          {"id":"t1","slug":"s1","type":"webtoon","title":"회귀 검사","genres":["판타지","액션"],"tags":["회귀"],"stats":{"views":1000,"ratingAvg":4.9,"ratingCount":100}},
          {"id":"t2","slug":"s2","type":"webtoon","title":"전생 마법사","genres":["판타지"],"tags":["회귀","마법"],"stats":{"views":800,"ratingAvg":4.5,"ratingCount":50}},
          {"id":"t3","slug":"s3","type":"webnovel","title":"로맨스 카페","genres":["로맨스"],"tags":["일상"],"stats":{"views":500,"ratingAvg":4.2,"ratingCount":20}}
        ]}"#;
        std::fs::write(&dir, sample).unwrap();
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.catalog_file = Some(dir.to_string_lossy().into_owned());
        let catalog = CatalogStore::new();
        let kmas = KmasCacheState::new();
        let req = test_req(
            HttpMethod::Post,
            "/api/recommend",
            "",
            "{\"picked\":[\"판타지\"],\"seedId\":\"t1\",\"ratings\":{\"t1\":5},\"reads\":{\"t3\":\"reading\"}}".as_bytes(),
        );
        let res = handle(&req, &cfg, &catalog, &kmas, &StubOutbound)
            .unwrap()
            .unwrap();
        let _ = std::fs::remove_file(&dir);
        assert_eq!(res.status, 200);
        let v: Value = match &res.body {
            crate::http_types::ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap(),
            _ => panic!("expected bytes"),
        };
        assert_eq!(v["seed"]["id"], "t1");
        assert_eq!(v["pickedRecs"].as_array().unwrap().len(), 1);
        assert_eq!(v["pickedRecs"][0]["id"], "t2");
        assert_eq!(v["tasteRecs"][0]["title"]["id"], "t2");
        assert_eq!(v["profile"]["ratedCount"], 1);
        assert_eq!(v["similar"][0]["id"], "t2");
    }

    #[test]
    fn split_https_allowlisted_handles_default_port_uppercase_scheme_and_strips_fragment() {
        let (orig, url) = split_https_allowlisted(
            "https://www.kmas.or.kr:443/common/file/atchmnflDownload.ajax?fileImageId=58ff2761#ignored",
            COVER_ORIGINS,
        )
        .expect("explicit :443 should normalize");
        assert_eq!(orig, "https://www.kmas.or.kr");
        assert_eq!(
            url,
            "https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=58ff2761"
        );

        let (orig2, url2) = split_https_allowlisted(
            "HTTPS://IMAGE-COMIC.PSTATIC.NET//evil.test/a.png?size=200#frag",
            COVER_ORIGINS,
        )
        .expect("uppercase scheme/host should normalize");
        assert_eq!(orig2, "https://image-comic.pstatic.net");
        assert_eq!(url2, "https://image-comic.pstatic.net//evil.test/a.png?size=200");

        assert!(split_https_allowlisted("https://www.kmas.or.kr:8443/a.png", COVER_ORIGINS).is_none());
        assert!(split_https_allowlisted("https://user@image-comic.pstatic.net/a.png", COVER_ORIGINS).is_none());
        assert!(split_https_allowlisted("https://:pass@image-comic.pstatic.net/a.png", COVER_ORIGINS).is_none());
        assert!(split_https_allowlisted("http://image-comic.pstatic.net/a.png", COVER_ORIGINS).is_none());
    }
}
