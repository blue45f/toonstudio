#![forbid(unsafe_code)]
//! `catalog` 모듈 핸들러 (`/api/config`, `/api/titles`, `/api/search`, `/api/home`, `/api/explore`, `/api/tags`, `/api/authors`, `/api/random`, `/api/calendar`, `/api/insights`, `/api/ranking`).

use serde_json::{json, Value};
use std::collections::BTreeSet;

#[path = "catalog_search.rs"]
mod catalog_search;

use catalog_search::{
    filter_catalog_indices, resolve_detail_indices, search_get, search_post, split_csv,
    SearchFilterParams,
};
use super::catalog_discovery::{
    build_home_json_bytes, get_author_detail, get_authors, get_calendar, get_insights, get_random,
    get_ranking, get_tags, TagCount,
};
use super::catalog_reviews::{collect_standalone_title_reviews, count_standalone_public_reviews};
use super::catalog_stateless::{self, KmasCacheState};
use super::native_dispatch::has_sensitive_auth_headers;
use super::CoreState;
use crate::catalog_episodes::{
    apply_catalog_public_cache_headers, apply_catalog_public_cache_headers_with_ttl,
    attach_title_episodes, resolve_catalog_public_cache_ttl_secs, TitleEpisodesStore,
};
use crate::catalog_query_cache::{
    canonicalize_explore_query, canonicalize_home_query, canonicalize_titles_query,
    is_public_cacheable_response, serve_or_build_catalog_query,
};
pub(super) use crate::catalog_store::title_score;
use crate::catalog_store::{
    platform_coverage_indexed, serve_cached_catalog_payload_with_ttl, sort_titles_vec,
    CachedCatalogPayload, CatalogSnapshot, CatalogStore, CatalogTitle, GENRES,
};
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundHttpClient;
use crate::pg_read::PgReadPool;
use crate::pg_read_queries::{
    fetch_app_config, fetch_public_review_count, fetch_title_reviews, sanitize_app_config,
    summarize_title_reviews, PgReviewRow,
};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;

pub struct CatalogDeps<'a> {
    pub ctx: &'a RequestContext,
    pub config: &'a ServerConfig,
    pub storage: &'a dyn CoreStorage,
    pub catalog: &'a CatalogStore,
    pub episodes: &'a TitleEpisodesStore,
    pub kmas: &'a KmasCacheState,
    pub pg_read: Option<&'a PgReadPool>,
    pub outbound: &'a dyn OutboundHttpClient,
    pub rust_db_authoritative: bool,
    pub state: &'a CoreState,
}

pub fn handle(req: &HttpRequest, deps: &CatalogDeps<'_>) -> Result<Option<HttpResponse>, ApiError> {
    let config = deps.config;
    let storage = deps.storage;
    let catalog = deps.catalog;
    let episodes = deps.episodes;
    let pg_read = deps.pg_read;
    let rust_db_authoritative = deps.rust_db_authoritative;
    if let Some(res) = catalog_stateless::handle(req, config, catalog, deps.kmas, deps.outbound)? {
        return Ok(Some(res));
    }
    let file = config.catalog_file.as_deref();
    let viewer_id = deps.ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/config") if pg_read.is_some() || rust_db_authoritative => {
            let mut res = match pg_read {
                Some(pg) => match fetch_app_config(pg) {
                    Ok(payload) => HttpResponse::json(200, &payload),
                    Err(_) if config.legacy_api_upstream_url.is_some() => return Ok(None),
                    Err(_) => {
                        let mut fallback = HttpResponse::json(200, &sanitize_app_config(None));
                        fallback.set_header("X-ToonStudio-Config-Fallback", "degraded");
                        fallback
                    }
                },
                None => HttpResponse::serializable_json(200, &storage.get_app_config()),
            };
            res.set_header("Cache-Control", "no-store");
            Ok(Some(res))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/titles") => {
            list_titles(req, viewer_id.is_some(), file, catalog).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, p) if p.starts_with("/api/titles/") => {
            if let Some(id) = p
                .strip_prefix("/api/titles/")
                .and_then(|s| s.strip_suffix("/reviews"))
            {
                if id.is_empty()
                    || id.contains('/')
                    || (pg_read.is_none() && !rust_db_authoritative)
                {
                    return Ok(None);
                }
                return get_title_reviews(id, viewer_id, pg_read, deps.state).map(Some);
            }
            if req.method != HttpMethod::Get {
                return Ok(None);
            }
            let id = p.strip_prefix("/api/titles/").unwrap_or("");
            if id.is_empty() || id.contains('/') {
                return Ok(None);
            }
            get_title_detail(
                req, id, viewer_id, file, catalog, episodes, pg_read, deps.state,
            )
            .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/search") => {
            search_get(req, file, catalog).map(Some)
        }
        (HttpMethod::Post, "/api/search") => search_post(req, file, catalog).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/home") => Ok(Some(get_home(
            req,
            viewer_id.is_some(),
            file,
            catalog,
            pg_read,
            deps.state,
        ))),
        (HttpMethod::Get | HttpMethod::Head, "/api/explore") => {
            Ok(Some(get_explore(req, viewer_id.is_some(), file, catalog)))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/tags") => Ok(Some(get_tags(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/authors") => {
            Ok(Some(get_authors(req, file, catalog)))
        }
        (HttpMethod::Get | HttpMethod::Head, p) if p.starts_with("/api/authors/") => {
            let raw = p.strip_prefix("/api/authors/").unwrap_or("");
            if raw.is_empty() {
                return Ok(None);
            }
            get_author_detail(req, raw, file, catalog).map(Some)
        }
        (HttpMethod::Get, "/api/random") => Ok(Some(get_random(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/calendar") => {
            Ok(Some(get_calendar(req, file, catalog)))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/insights") => {
            Ok(Some(get_insights(req, file, catalog)))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/ranking") => {
            Ok(Some(get_ranking(req, file, catalog)))
        }
        _ => Ok(None),
    }
}
pub(super) fn no_store_res(body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn private_title_res(body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Vary", "Cookie, X-User-Id");
    res
}

fn contains_ascii_icase(haystack: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return true;
    }
    let hb = haystack.as_bytes();
    let nb = needle_lower.as_bytes();
    if nb.len() > hb.len() {
        return false;
    }
    hb.windows(nb.len())
        .any(|w| w.iter().zip(nb).all(|(&a, &b)| a.to_ascii_lowercase() == b))
}

fn list_titles(
    req: &HttpRequest,
    viewer_present: bool,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> Result<HttpResponse, ApiError> {
    let q = req
        .query_first("q")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if q.is_some_and(|s| s.len() > 200) {
        return Err(ApiError::bad_request("검색어는 200자 이하여야 해요."));
    }
    let canonical_key = canonicalize_titles_query(req);
    let ttl_secs = resolve_catalog_public_cache_ttl_secs();
    let sort = req.query_first("sort").unwrap_or("popular");
    let limit = req
        .query_first("limit")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(20)
        .clamp(1, 200);
    let ids: Vec<String> = req
        .query_first("ids")
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();

    #[derive(serde::Serialize)]
    struct ListTitlesResponse<'a> {
        items: &'a [&'a CatalogTitle],
        meta: Value,
    }

    let build_bytes = |snap: &CatalogSnapshot| -> Vec<u8> {
        let mut items: Vec<&CatalogTitle> = if !ids.is_empty() {
            let mut seen = BTreeSet::new();
            ids.iter()
                .filter_map(|id| snap.by_id.get(id.as_str()).and_then(|&idx| snap.titles.get(idx)))
                .filter(|t| seen.insert(t.id.as_str()))
                .take(limit)
                .collect()
        } else if let Some(query) = q {
            let ql = query.to_ascii_lowercase();
            let matches_q = |idx: usize, t: &CatalogTitle| {
                snap.search_haystack(idx).contains(&ql)
                    && (contains_ascii_icase(&t.title, &ql)
                        || contains_ascii_icase(&t.author, &ql)
                        || t.tags.iter().any(|tag| contains_ascii_icase(tag, &ql)))
            };
            if let Some(order) = snap.sorted_indices(sort) {
                order
                    .iter()
                    .filter_map(|&idx| {
                        let t = &snap.titles[idx];
                        matches_q(idx, t).then_some(t)
                    })
                    .take(limit)
                    .collect()
            } else {
                let mut matched: Vec<&CatalogTitle> = snap
                    .titles
                    .iter()
                    .enumerate()
                    .filter_map(|(idx, t)| matches_q(idx, t).then_some(t))
                    .collect();
                sort_titles_vec(&mut matched, sort);
                matched.truncate(limit);
                matched
            }
        } else if let Some(order) = snap.sorted_indices(sort) {
            order
                .iter()
                .take(limit)
                .map(|&idx| &snap.titles[idx])
                .collect()
        } else {
            let mut all: Vec<&CatalogTitle> = snap.titles.iter().collect();
            sort_titles_vec(&mut all, sort);
            all.truncate(limit);
            all
        };
        if !ids.is_empty() && items.len() > limit {
            items.truncate(limit);
        }
        let body = ListTitlesResponse {
            items: &items,
            meta: json!({
                "total": items.len(), "query": q, "ids": ids, "sort": sort,
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
                "source": "server-catalog",
            }),
        };
        serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
    };

    Ok(catalog.snapshot_read(file, |snap| {
        serve_or_build_catalog_query(
            req,
            !snap.titles.is_empty(),
            viewer_present,
            snap.generation,
            ttl_secs,
            canonical_key,
            &snap.cached_titles_default,
            &snap.cached_titles_queries,
            || build_bytes(snap),
        )
    }))
}

struct TitleDetailSnapshot {
    title: CatalogTitle,
    similar: Vec<CatalogTitle>,
    original: CatalogTitle,
    adaptations: Vec<CatalogTitle>,
    has_family: bool,
    episodes: Option<Vec<crate::catalog_episodes::TitleEpisodeItem>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TitleDetailResponse<'a> {
    title: &'a CatalogTitle,
    reviews: &'a [Value],
    reviews_status: &'static str,
    similar: &'a [CatalogTitle],
    original: &'a CatalogTitle,
    adaptations: &'a [CatalogTitle],
    has_family: bool,
    review_avg: f64,
    review_count: usize,
    generated_at: String,
    source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    episodes: Option<&'a [crate::catalog_episodes::TitleEpisodeItem]>,
}

#[allow(clippy::too_many_arguments)]
fn get_title_detail(
    req: &HttpRequest,
    id: &str,
    viewer_id: Option<&str>,
    file: Option<&str>,
    catalog: &CatalogStore,
    episodes_store: &TitleEpisodesStore,
    pg_read: Option<&PgReadPool>,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let snap_data = catalog.snapshot_read(file, |snap| {
        let idx = *snap.by_id.get(id)?;
        let title_ref = snap.titles.get(idx)?;
        let original_ref = title_ref
            .adapted_from
            .as_deref()
            .and_then(|aid| snap.by_id.get(aid).and_then(|&i| snap.titles.get(i)))
            .unwrap_or(title_ref);
        let (adapt_idxs, similar_idxs) =
            resolve_detail_indices(snap, idx, title_ref, &original_ref.id);
        let adaptations: Vec<CatalogTitle> = adapt_idxs
            .into_iter()
            .filter_map(|i| snap.titles.get(i as usize).cloned())
            .collect();
        let similar: Vec<CatalogTitle> = similar_idxs
            .into_iter()
            .filter_map(|i| snap.titles.get(i as usize).cloned())
            .collect();
        let has_family = !adaptations.is_empty();
        let mut title = title_ref.clone();
        let episodes = attach_title_episodes(episodes_store, None, &mut title);
        let original = if original_ref.id == title.id {
            title.clone()
        } else {
            original_ref.clone()
        };
        Some(TitleDetailSnapshot {
            title,
            similar,
            original,
            adaptations,
            has_family,
            episodes,
        })
    });
    let Some(data) = snap_data else {
        return Err(ApiError::not_found("not_found"));
    };

    let (reviews, review_count, review_avg, reviews_status) = match pg_read {
        Some(pg) => match fetch_title_reviews(pg, &data.title.id, viewer_id) {
            Ok(rows) => {
                let (items, count, avg) = summarize_title_reviews(&data.title.id, &rows);
                (items, count, avg, "available")
            }
            Err(_) => (Vec::new(), 0, 0.0, "unavailable"),
        },
        None => match collect_standalone_title_reviews(state, &data.title.id, viewer_id) {
            Ok(rows) if !rows.is_empty() => {
                let (items, count, avg) = summarize_title_reviews(&data.title.id, &rows);
                (items, count, avg, "available")
            }
            Ok(_) => (Vec::new(), 0, data.title.stats.rating_avg, "available"),
            Err(_) => (Vec::new(), 0, 0.0, "unavailable"),
        },
    };

    let body = TitleDetailResponse {
        title: &data.title,
        reviews: &reviews,
        reviews_status,
        similar: &data.similar,
        original: &data.original,
        adaptations: &data.adaptations,
        has_family: data.has_family,
        review_avg,
        review_count,
        generated_at: format_iso8601_utc(unix_timestamp_ms()),
        source: "server-catalog",
        episodes: data.episodes.as_deref(),
    };
    let mut res = HttpResponse::serializable_json(200, &body);
    if reviews_status == "unavailable" {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
        res.set_header("Vary", "Cookie, Authorization, X-User-Id");
    } else {
        apply_catalog_public_cache_headers(req, &mut res, true);
    }
    Ok(res)
}

fn get_title_reviews(
    id: &str,
    viewer_id: Option<&str>,
    pg_read: Option<&PgReadPool>,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let rows = match pg_read {
        Some(pg) => fetch_title_reviews(pg, id, viewer_id)
            .map_err(|_| database_unavailable_503("catalog.reviews"))?,
        None => collect_standalone_title_reviews(state, id, viewer_id)?,
    };
    let payload = Value::Array(rows.iter().map(PgReviewRow::to_title_review_json).collect());
    Ok(private_title_res(&payload))
}
fn get_home(
    req: &HttpRequest,
    viewer_present: bool,
    file: Option<&str>,
    catalog: &CatalogStore,
    pg_read: Option<&PgReadPool>,
    state: &CoreState,
) -> HttpResponse {
    let (reviews_count, reviews_status) = match pg_read {
        Some(pg) => match fetch_public_review_count(pg) {
            Ok(count) => (count, "available"),
            Err(_) => (0_u64, "unavailable"),
        },
        None => (count_standalone_public_reviews(state), "available"),
    };
    let kst_day_idx = (((unix_timestamp_ms() / 1000 + 9 * 3600) / 86_400 + 3) % 7) as usize;
    let ttl_secs = resolve_catalog_public_cache_ttl_secs();
    let cache_eligible = !viewer_present
        && !has_sensitive_auth_headers(req)
        && reviews_status == "available"
        && ttl_secs > 0
        && canonicalize_home_query(req).is_some();
    let cache_key = (kst_day_idx, reviews_count, reviews_status);
    let ttl = std::time::Duration::from_secs(u64::from(ttl_secs));
    let now = std::time::Instant::now();

    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible && has_titles {
            if let Some(payload) = snap.cached_home.get_at(&cache_key, snap.generation, now, ttl) {
                return serve_cached_catalog_payload_with_ttl(req, &payload, has_titles, ttl_secs);
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_home_json_bytes(
                snap,
                kst_day_idx,
                reviews_count,
                reviews_status,
            ));
            let res = serve_cached_catalog_payload_with_ttl(req, &payload, has_titles, ttl_secs);
            if is_public_cacheable_response(&res) {
                snap.cached_home
                    .insert_at(cache_key, snap.generation, payload, now, ttl);
            }
            return res;
        }
        let bytes = build_home_json_bytes(snap, kst_day_idx, reviews_count, reviews_status);
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", bytes);
        apply_catalog_public_cache_headers_with_ttl(
            req,
            &mut res,
            has_titles,
            if viewer_present { 0 } else { ttl_secs },
        );
        res
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ExploreResponse<'a> {
    filters: Value,
    results: Vec<&'a CatalogTitle>,
    shown: Vec<&'a CatalogTitle>,
    has_more: bool,
    show_count: usize,
    page_size: usize,
    tags: Vec<TagCount<'a>>,
    genres: &'a [&'a str],
    catalog: Value,
    generated_at: String,
    source: &'static str,
}

fn build_explore_bytes(
    snap: &CatalogSnapshot,
    params: &SearchFilterParams,
    show: usize,
) -> Vec<u8> {
    let matched_idxs = filter_catalog_indices(snap, params);
    let results: Vec<&CatalogTitle> = matched_idxs.iter().map(|&i| &snap.titles[i]).collect();
    let shown_len = show.min(results.len());
    let shown = results[..shown_len].to_vec();
    let filtered_cov = if matched_idxs.len() == snap.titles.len() {
        snap.static_platform_coverage.clone()
    } else {
        platform_coverage_indexed(snap, &matched_idxs)
    };
    let tags: Vec<TagCount<'_>> = snap
        .active_tags
        .iter()
        .take(18)
        .map(|(t, c)| TagCount {
            tag: t.as_str(),
            count: *c,
        })
        .collect();
    let body = ExploreResponse {
        filters: json!({ "sort": &params.sort }),
        has_more: results.len() > shown.len(),
        show_count: shown.len(),
        results,
        shown,
        page_size: 40,
        tags,
        genres: &GENRES,
        catalog: json!({
            "platformCoverage": &snap.static_platform_coverage,
            "filteredPlatformCoverage": filtered_cov,
        }),
        generated_at: format_iso8601_utc(unix_timestamp_ms()),
        source: "server-catalog",
    };
    serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
}

fn get_explore(
    req: &HttpRequest,
    viewer_present: bool,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    let canonical_key = canonicalize_explore_query(req);
    let ttl_secs = resolve_catalog_public_cache_ttl_secs();
    let sort = req.query_first("sort").unwrap_or("popular").to_string();
    let show = req
        .query_first("show")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(40)
        .max(40);
    let params = SearchFilterParams {
        q: None,
        page: 1,
        page_size: show,
        ids: None,
        sort,
        types: split_csv(req.query_first("types").or_else(|| req.query_first("type"))),
        genres: split_csv(
            req.query_first("genres")
                .or_else(|| req.query_first("genre")),
        ),
        tags: split_csv(req.query_first("tags").or_else(|| req.query_first("tag"))),
        status: split_csv(req.query_first("status")),
        platforms: split_csv(req.query_first("platforms")),
        ages: split_csv(req.query_first("ages")),
        min_rating: req
            .query_first("minRating")
            .and_then(|s| s.parse::<f64>().ok()),
        year_min: req
            .query_first("yearMin")
            .and_then(|s| s.parse::<u32>().ok()),
        year_max: req
            .query_first("yearMax")
            .and_then(|s| s.parse::<u32>().ok()),
        free_only: req.query_first("freeOnly") == Some("true"),
        adapted_only: req.query_first("adaptedOnly") == Some("true"),
    };
    catalog.snapshot_read(file, |snap| {
        serve_or_build_catalog_query(
            req,
            !snap.titles.is_empty(),
            viewer_present,
            snap.generation,
            ttl_secs,
            canonical_key,
            &snap.cached_explore_default,
            &snap.cached_explore_queries,
            || build_explore_bytes(snap, &params, show),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gzip_inflate::inflate_gzip;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    fn sample_state() -> CoreState {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let titles: Vec<CatalogTitle> = serde_json::from_value(json!((0..30)
            .map(|i| json!({
                "id": format!("t-{i}"),
                "slug": format!("t-{i}"),
                "type": "webtoon",
                "title": format!("작품 {i}"),
                "author": format!("작가 {i}"),
                "genres": [if i % 2 == 0 { "로맨스" } else { "판타지" }],
                "tags": ["회귀", "사이다"],
                "synopsis": "공개 카탈로그 캐시 테스트용 줄거리입니다.",
                "stats": { "views": (1000 - i * 10) as f64, "ratingAvg": 4.5, "ratingCount": 100.0 },
                "availability": [{ "platformId": "naver", "pricing": "free" }],
                "featured": i == 0
            }))
            .collect::<Vec<_>>()))
        .unwrap();
        state.catalog.seed_for_test(titles);
        state
    }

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

    fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_ref())
    }

    fn json_body(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else {
            return Value::Null;
        };
        if header_val(res, "content-encoding") == Some("gzip") {
            let inflated = inflate_gzip(b).unwrap();
            serde_json::from_slice(&inflated).unwrap()
        } else {
            serde_json::from_slice(b).unwrap()
        }
    }

    #[test]
    fn list_titles_shares_canonical_entry_handles_gzip_and_bypasses_non_cacheable() {
        let state = sample_state();
        let req_a = make_req("/api/titles?sort=popular&limit=8", vec![]);
        let res_a = list_titles(&req_a, false, None, &state.catalog).unwrap();
        let etag_a = header_val(&res_a, "etag").unwrap().to_string();
        assert_eq!(res_a.status, 200);
        assert_eq!(json_body(&res_a)["items"].as_array().unwrap().len(), 8);

        let req_b = make_req(
            "/api/titles?limit=8&sort=popular",
            vec![("accept-encoding".into(), "gzip".into())],
        );
        let res_b = list_titles(&req_b, false, None, &state.catalog).unwrap();
        assert_eq!(header_val(&res_b, "etag"), Some(etag_a.as_str()));
        assert_eq!(header_val(&res_b, "content-encoding"), Some("gzip"));
        assert_eq!(json_body(&res_b)["items"].as_array().unwrap().len(), 8);
        assert_eq!(
            json_body(&res_b)["meta"]["generatedAt"],
            json_body(&res_a)["meta"]["generatedAt"]
        );

        let req_304 = make_req(
            "/api/titles?limit=8&sort=popular",
            vec![("if-none-match".into(), etag_a.clone())],
        );
        assert_eq!(
            list_titles(&req_304, false, None, &state.catalog)
                .unwrap()
                .status,
            304
        );

        state.catalog.snapshot_read(None, |snap| {
            assert_eq!(snap.cached_titles_queries.len(), 1);
            assert_eq!(snap.cached_titles_queries.misses(), 1);
            assert_eq!(snap.cached_titles_queries.hits(), 2);
        });

        for bypassed in [
            "/api/titles?q=작품&limit=8",
            "/api/titles?ids=t-0,t-1",
            "/api/titles?sort=popular&limit=8&extra=1",
            "/api/titles?sort=popular&limit=8&pad=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        ] {
            let res = list_titles(&make_req(bypassed, vec![]), false, None, &state.catalog).unwrap();
            assert_eq!(res.status, 200);
        }
        let viewer_res = list_titles(
            &make_req("/api/titles?sort=rating&limit=12", vec![]),
            true,
            None,
            &state.catalog,
        )
        .unwrap();
        assert!(header_val(&viewer_res, "cache-control").unwrap().contains("no-store"));

        state.catalog.snapshot_read(None, |snap| {
            assert_eq!(snap.cached_titles_queries.len(), 1);
            assert_eq!(snap.cached_titles_queries.misses(), 1);
            assert_eq!(snap.cached_titles_queries.hits(), 2);
        });
    }

    #[test]
    fn explore_and_home_cache_canonical_public_entries_and_invalidate_on_reload() {
        let state = sample_state();
        let ex_a = get_explore(
            &make_req("/api/explore?sort=popular&genre=%EB%A1%9C%EB%A7%A8%EC%8A%A4", vec![]),
            false,
            None,
            &state.catalog,
        );
        let ex_b = get_explore(
            &make_req(
                "/api/explore?genres=%EB%A1%9C%EB%A7%A8%EC%8A%A4&sort=popular",
                vec![("accept-encoding".into(), "gzip".into())],
            ),
            false,
            None,
            &state.catalog,
        );
        assert_eq!(header_val(&ex_a, "etag"), header_val(&ex_b, "etag"));
        assert_eq!(header_val(&ex_b, "content-encoding"), Some("gzip"));
        state.catalog.snapshot_read(None, |snap| {
            assert_eq!(snap.cached_explore_queries.len(), 1);
            assert_eq!(snap.cached_explore_queries.hits(), 1);
        });

        let home_a = get_home(&make_req("/api/home", vec![]), false, None, &state.catalog, None, &state);
        let home_b = get_home(
            &make_req("/api/home", vec![("accept-encoding".into(), "gzip".into())]),
            false,
            None,
            &state.catalog,
            None,
            &state,
        );
        assert_eq!(header_val(&home_a, "etag"), header_val(&home_b, "etag"));
        assert_eq!(header_val(&home_b, "content-encoding"), Some("gzip"));
        let _home_q = get_home(&make_req("/api/home?bust=1", vec![]), false, None, &state.catalog, None, &state);
        state.catalog.snapshot_read(None, |snap| {
            assert_eq!(snap.cached_home.hits(), 1);
            assert_eq!(snap.cached_home.misses(), 1);
        });

        let prev_gen = state.catalog.snapshot_read(None, |snap| snap.generation);
        state.catalog.seed_for_test(vec![]);
        state.catalog.snapshot_read(None, |snap| {
            assert_ne!(snap.generation, prev_gen);
            assert_eq!(snap.cached_explore_queries.len(), 0);
            assert!(snap.cached_home.is_empty());
        });
    }
}
