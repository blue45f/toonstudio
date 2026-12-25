#![forbid(unsafe_code)]
//! `catalog` 모듈 핸들러 (`/api/config`, `/api/titles`, `/api/search`, `/api/home`, `/api/explore`, `/api/tags`, `/api/authors`, `/api/random`, `/api/calendar`, `/api/insights`, `/api/ranking`).

use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};

use super::catalog_discovery::{
    get_author_detail, get_authors, get_calendar, get_insights, get_random, get_ranking, get_tags,
};
use super::catalog_reviews::{collect_standalone_title_reviews, count_standalone_public_reviews};
use super::catalog_stateless::{self, KmasCacheState};
use super::CoreState;
use crate::catalog_episodes::{
    apply_catalog_public_cache_headers, attach_title_episodes, TitleEpisodesStore,
};
use crate::catalog_store::{
    platform_coverage, CatalogSnapshot, CatalogStore, CatalogTitle, GENRES, WEEK_DAYS,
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
                None => {
                    let payload = serde_json::to_value(storage.get_app_config())
                        .unwrap_or_else(|_| json!({}));
                    HttpResponse::json(200, &payload)
                }
            };
            res.set_header("Cache-Control", "no-store");
            Ok(Some(res))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/titles") => list_titles(req, file, catalog).map(Some),
        (HttpMethod::Get | HttpMethod::Head, p) if p.starts_with("/api/titles/") => {
            if let Some(id) = p.strip_prefix("/api/titles/").and_then(|s| s.strip_suffix("/reviews")) {
                if id.is_empty() || id.contains('/') || (pg_read.is_none() && !rust_db_authoritative) {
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
            get_title_detail(req, id, viewer_id, file, catalog, episodes, pg_read, deps.state).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/search") => search_get(req, file, catalog).map(Some),
        (HttpMethod::Post, "/api/search") => search_post(req, file, catalog).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/home") => Ok(Some(get_home(req, file, catalog, pg_read, deps.state))),
        (HttpMethod::Get | HttpMethod::Head, "/api/explore") => Ok(Some(get_explore(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/tags") => Ok(Some(get_tags(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/authors") => Ok(Some(get_authors(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, p) if p.starts_with("/api/authors/") => {
            let raw = p.strip_prefix("/api/authors/").unwrap_or("");
            if raw.is_empty() {
                return Ok(None);
            }
            get_author_detail(req, raw, file, catalog).map(Some)
        }
        (HttpMethod::Get, "/api/random") => Ok(Some(get_random(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/calendar") => Ok(Some(get_calendar(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/insights") => Ok(Some(get_insights(req, file, catalog))),
        (HttpMethod::Get | HttpMethod::Head, "/api/ranking") => Ok(Some(get_ranking(req, file, catalog))),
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

pub(super) fn title_score(t: &CatalogTitle, sort: &str) -> f64 {
    match sort {
        "rating" => {
            let c = t.stats.rating_count.max(0.0);
            let r = t.stats.rating_avg;
            (c / (c + 50.0)) * r + (50.0 / (c + 50.0)) * 3.8
        }
        "trending" => t.stats.trending_score,
        "bookmarks" => t.stats.bookmarks,
        "completion" => t.stats.completion_rate,
        "newest" => f64::from(t.release_year),
        _ => t.stats.views,
    }
}

pub(super) fn sort_titles_vec(items: &mut Vec<&CatalogTitle>, sort: &str) {
    if sort == "title" {
        items.sort_by(|a, b| a.title.cmp(&b.title));
        return;
    }
    items.sort_by(|a, b| {
        title_score(b, sort)
            .partial_cmp(&title_score(a, sort))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
}
fn list_titles(
    req: &HttpRequest,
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

    let (has_titles, body) = catalog.snapshot_read(file, |snap| {
        let mut items: Vec<&CatalogTitle> = if !ids.is_empty() {
            let mut seen = BTreeSet::new();
            ids.iter()
                .filter_map(|id| snap.by_id.get(id).and_then(|&idx| snap.titles.get(idx)))
                .filter(|t| seen.insert(t.id.clone()))
                .collect()
        } else if let Some(query) = q {
            let ql = query.to_ascii_lowercase();
            let mut matched: Vec<&CatalogTitle> = snap
                .titles
                .iter()
                .filter(|t| {
                    t.title.to_ascii_lowercase().contains(&ql)
                        || t.author.to_ascii_lowercase().contains(&ql)
                        || t.tags
                            .iter()
                            .any(|tag| tag.to_ascii_lowercase().contains(&ql))
                })
                .collect();
            sort_titles_vec(&mut matched, sort);
            matched.truncate(limit);
            matched
        } else {
            let mut all: Vec<&CatalogTitle> = snap.titles.iter().collect();
            sort_titles_vec(&mut all, sort);
            all.truncate(limit);
            all
        };
        if !ids.is_empty() && items.len() > limit {
            items.truncate(limit);
        }
        let body = json!({
            "items": items,
            "meta": {
                "total": items.len(), "query": q, "ids": ids, "sort": sort,
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
                "source": "server-catalog",
            }
        });
        (!snap.titles.is_empty(), body)
    });
    let mut res = HttpResponse::json(200, &body);
    apply_catalog_public_cache_headers(req, &mut res, has_titles);
    Ok(res)
}

struct TitleDetailSnapshot {
    title: CatalogTitle,
    similar: Vec<CatalogTitle>,
    original: CatalogTitle,
    adaptations: Vec<CatalogTitle>,
    has_family: bool,
    episodes: Option<Vec<crate::catalog_episodes::TitleEpisodeItem>>,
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
        let adaptations: Vec<CatalogTitle> = snap
            .titles
            .iter()
            .filter(|cand| cand.adapted_from.as_deref() == Some(original_ref.id.as_str()))
            .cloned()
            .collect();
        let mut similar_scored: Vec<(&CatalogTitle, f64)> = snap
            .titles
            .iter()
            .filter(|cand| cand.id != title_ref.id)
            .map(|cand| (cand, super::catalog_stateless::similarity(title_ref, cand)))
            .filter(|(_, sim)| *sim > 0.05)
            .collect();
        similar_scored.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.0.stats.rating_avg.partial_cmp(&a.0.stats.rating_avg).unwrap_or(std::cmp::Ordering::Equal))
        });
        let similar: Vec<CatalogTitle> = similar_scored.into_iter().take(8).map(|(c, _)| c.clone()).collect();
        let has_family = !adaptations.is_empty();
        let mut title = title_ref.clone();
        let episodes = attach_title_episodes(episodes_store, None, &mut title);
        let original = if original_ref.id == title.id { title.clone() } else { original_ref.clone() };
        Some(TitleDetailSnapshot { title, similar, original, adaptations, has_family, episodes })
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

    let mut body = json!({
        "title": data.title,
        "reviews": reviews,
        "reviewsStatus": reviews_status,
        "similar": data.similar,
        "original": data.original,
        "adaptations": data.adaptations,
        "hasFamily": data.has_family,
        "reviewAvg": review_avg,
        "reviewCount": review_count,
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        "source": "server-catalog",
    });
    if let (Some(eps), Some(obj)) = (data.episodes, body.as_object_mut()) {
        obj.insert(
            "episodes".to_string(),
            serde_json::to_value(eps).unwrap_or_else(|_| json!([])),
        );
    }
    let mut res = HttpResponse::json(200, &body);
    if reviews_status == "unavailable" {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
        res.set_header("Vary", "Cookie, Authorization, X-User-Id");
    } else {
        apply_catalog_public_cache_headers(req, &mut res, true);
    }
    Ok(res)
}

fn get_title_reviews(id: &str, viewer_id: Option<&str>, pg_read: Option<&PgReadPool>, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let rows = match pg_read {
        Some(pg) => fetch_title_reviews(pg, id, viewer_id).map_err(|_| database_unavailable_503("catalog.reviews"))?,
        None => collect_standalone_title_reviews(state, id, viewer_id)?,
    };
    let payload = Value::Array(rows.iter().map(PgReviewRow::to_title_review_json).collect());
    Ok(private_title_res(&payload))
}
struct SearchFilterParams {
    q: Option<String>,
    page: usize,
    page_size: usize,
    ids: Option<Vec<String>>,
    sort: String,
    types: Vec<String>,
    genres: Vec<String>,
    tags: Vec<String>,
    status: Vec<String>,
    platforms: Vec<String>,
    ages: Vec<String>,
    min_rating: Option<f64>,
    year_min: Option<u32>,
    year_max: Option<u32>,
    free_only: bool,
    adapted_only: bool,
}

fn split_csv(val: Option<&str>) -> Vec<String> {
    val.unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

fn filter_catalog<'a>(snap: &'a CatalogSnapshot, p: &SearchFilterParams) -> Vec<&'a CatalogTitle> {
    let mut matches: Vec<&CatalogTitle> = snap
        .titles
        .iter()
        .filter(|t| {
            if let Some(ids) = &p.ids {
                if !ids.iter().any(|id| id == &t.id || id == &t.slug) {
                    return false;
                }
            }
            if let Some(q) = &p.q {
                let ql = q.to_ascii_lowercase();
                let hit = t.title.to_ascii_lowercase().contains(&ql)
                    || t.author.to_ascii_lowercase().contains(&ql)
                    || t.genres
                        .iter()
                        .any(|g| g.to_ascii_lowercase().contains(&ql))
                    || t.tags
                        .iter()
                        .any(|tag| tag.to_ascii_lowercase().contains(&ql));
                if !hit {
                    return false;
                }
            }
            if !p.types.is_empty() && !p.types.contains(&t.work_type) {
                return false;
            }
            if !p.genres.is_empty() && !t.genres.iter().any(|g| p.genres.contains(g)) {
                return false;
            }
            if !p.tags.is_empty() && !t.tags.iter().any(|tag| p.tags.contains(tag)) {
                return false;
            }
            if !p.status.is_empty() && !p.status.contains(&t.status) {
                return false;
            }
            if !p.ages.is_empty() && !p.ages.contains(&t.age_rating) {
                return false;
            }
            if !p.platforms.is_empty()
                && !t
                    .availability
                    .iter()
                    .any(|a| p.platforms.contains(&a.platform_id))
            {
                return false;
            }
            if p.min_rating.is_some_and(|mr| t.stats.rating_avg < mr) {
                return false;
            }
            if p.year_min.is_some_and(|ym| t.release_year < ym) {
                return false;
            }
            if p.year_max.is_some_and(|yx| t.release_year > yx) {
                return false;
            }
            if p.free_only
                && !t
                    .availability
                    .iter()
                    .any(|a| a.pricing == "free" || a.pricing == "wait-free")
            {
                return false;
            }
            if p.adapted_only && t.adapted_from.is_none() {
                return false;
            }
            true
        })
        .collect();
    sort_titles_vec(&mut matches, &p.sort);
    matches
}
fn params_from_map(get: &dyn Fn(&str) -> Option<String>) -> Result<SearchFilterParams, ApiError> {
    let q = get("q")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if q.as_deref().is_some_and(|s| s.len() > 200) {
        return Err(ApiError::bad_request("검색어는 200자 이하여야 해요."));
    }
    let page = get("page")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(1)
        .max(1);
    let page_size = get("pageSize")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(40)
        .clamp(1, 100);
    let ids = get("ids")
        .map(|raw| split_csv(Some(&raw)))
        .filter(|v| !v.is_empty());
    Ok(SearchFilterParams {
        q,
        page,
        page_size,
        ids,
        sort: get("sort").unwrap_or_else(|| "popular".into()),
        types: split_csv(get("types").as_deref()),
        genres: split_csv(get("genres").as_deref()),
        tags: split_csv(get("tags").as_deref()),
        status: split_csv(get("status").as_deref()),
        platforms: split_csv(get("platforms").as_deref()),
        ages: split_csv(get("ages").as_deref()),
        min_rating: get("minRating").and_then(|s| s.parse::<f64>().ok()),
        year_min: get("yearMin").and_then(|s| s.parse::<u32>().ok()),
        year_max: get("yearMax").and_then(|s| s.parse::<u32>().ok()),
        free_only: get("freeOnly").as_deref() == Some("true"),
        adapted_only: get("adaptedOnly").as_deref() == Some("true"),
    })
}

fn search_get(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> Result<HttpResponse, ApiError> {
    let params = params_from_map(&|k| req.query_first(k).map(str::to_string))?;
    let (has_titles, body) = execute_search(params, file, catalog);
    let mut res = HttpResponse::json(200, &body);
    apply_catalog_public_cache_headers(req, &mut res, has_titles);
    Ok(res)
}

fn search_post(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> Result<HttpResponse, ApiError> {
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("Invalid search query"))?;
    let params = params_from_map(&|k| match body.get(k) {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::Bool(b)) => Some(b.to_string()),
        Some(Value::Array(arr)) => Some(
            arr.iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(","),
        ),
        _ => None,
    })?;
    let (_, res_body) = execute_search(params, file, catalog);
    Ok(no_store_res(&res_body))
}

fn execute_search(
    p: SearchFilterParams,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> (bool, Value) {
    catalog.snapshot_read(file, |snap| {
        let matched = filter_catalog(snap, &p);
        let total = matched.len();
        let start = (p.page - 1).saturating_mul(p.page_size).min(total);
        let end = (start + p.page_size).min(total);
        let page_items = &matched[start..end];
        let total_pages = total.div_ceil(p.page_size).max(1);
        let has_more = p.page < total_pages;
        let webtoon_count = matched.iter().filter(|t| t.work_type == "webtoon").count();
        let webnovel_count = matched.iter().filter(|t| t.work_type == "webnovel").count();
        let all_refs: Vec<&CatalogTitle> = snap.titles.iter().collect();
        let top_tags: Vec<&str> = snap
            .active_tags
            .iter()
            .take(18)
            .map(|(t, _)| t.as_str())
            .collect();
        let body = json!({
            "items": page_items,
            "total": total,
            "pagination": {
                "page": p.page, "pageSize": p.page_size, "total": total,
                "totalPages": total_pages, "hasMore": has_more,
                "nextPage": if has_more { json!(p.page + 1) } else { Value::Null },
            },
            "typeCountScope": "all",
            "typeCount": { "all": total, "webtoon": webtoon_count, "webnovel": webnovel_count },
            "catalog": {
                "source": snap.source, "titleCount": snap.titles.len(), "sourceVersion": snap.source_version,
                "platformCoverage": platform_coverage(&all_refs),
                "filteredPlatformCoverage": platform_coverage(&matched),
            },
            "topTags": top_tags,
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        });
        (!snap.titles.is_empty(), body)
    })
}
fn get_home(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
    pg_read: Option<&PgReadPool>,
    state: &CoreState,
) -> HttpResponse {
    let (has_titles, mut body) = catalog.snapshot_read(file, |snap| {
        let featured: Vec<&CatalogTitle> = snap.titles.iter().filter(|t| t.featured).collect();
        let spotlight = featured
            .iter()
            .max_by(|a, b| {
                a.stats
                    .views
                    .partial_cmp(&b.stats.views)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .copied();
        let mut top_rated: Vec<&CatalogTitle> = snap.titles.iter().collect();
        sort_titles_vec(&mut top_rated, "rating");
        top_rated.truncate(12);
        let mut wait_free: Vec<&CatalogTitle> = snap
            .titles
            .iter()
            .filter(|t| {
                t.availability
                    .iter()
                    .any(|a| a.pricing == "free" || a.pricing == "wait-free")
            })
            .collect();
        sort_titles_vec(&mut wait_free, "popular");
        wait_free.truncate(12);
        let mut newest: Vec<&CatalogTitle> = snap.titles.iter().collect();
        sort_titles_vec(&mut newest, "newest");
        newest.truncate(12);
        let mut adaptations_by_original: HashMap<&str, Vec<&CatalogTitle>> = HashMap::new();
        for cand in &snap.titles {
            if let Some(orig_id) = cand.adapted_from.as_deref() {
                adaptations_by_original.entry(orig_id).or_default().push(cand);
            }
        }
        let mut family_pairs: Vec<(f64, Value)> = snap
            .titles
            .iter()
            .filter(|t| t.work_type == "webnovel")
            .filter_map(|novel| {
                let adaptations = adaptations_by_original.get(novel.id.as_str())?;
                if adaptations.is_empty() {
                    None
                } else {
                    Some((
                        novel.stats.views,
                        json!({ "original": novel, "adaptations": adaptations }),
                    ))
                }
            })
            .collect();
        family_pairs.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        family_pairs.truncate(3);
        let families: Vec<Value> = family_pairs.into_iter().map(|(_, v)| v).collect();
        let tags: Vec<Value> = snap
            .active_tags
            .iter()
            .take(14)
            .map(|(t, c)| json!({ "tag": t, "count": c }))
            .collect();
        let kst_day_idx = (((unix_timestamp_ms() / 1000 + 9 * 3600) / 86_400 + 3) % 7) as usize;
        let today_day = WEEK_DAYS[kst_day_idx];
        let mut today_releases: Vec<&CatalogTitle> = snap
            .titles
            .iter()
            .filter(|t| {
                t.work_type == "webtoon"
                    && t.status == "ongoing"
                    && t.update_days.iter().any(|d| d == today_day)
            })
            .collect();
        sort_titles_vec(&mut today_releases, "popular");
        today_releases.truncate(12);
        let has_titles = !snap.titles.is_empty();
        let val = json!({
            "featured": featured,
            "spotlight": spotlight,
            "topRated": top_rated,
            "waitFree": wait_free,
            "newest": newest,
            "families": families,
            "tags": tags,
            "todayDay": today_day,
            "todayReleases": today_releases,
            "genres": GENRES,
            "stats": { "titles": snap.titles.len(), "platforms": 20, "genres": GENRES.len(), "reviews": 0 },
            "reviewsStatus": "available",
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        });
        (has_titles, val)
    });

    let (reviews_count, reviews_status) = match pg_read {
        Some(pg) => match fetch_public_review_count(pg) {
            Ok(count) => (count, "available"),
            Err(_) => (0, "unavailable"),
        },
        None => (count_standalone_public_reviews(state), "available"),
    };
    if let Some(obj) = body.as_object_mut() {
        obj.insert("reviewsStatus".to_string(), json!(reviews_status));
        if let Some(stats_obj) = obj.get_mut("stats").and_then(Value::as_object_mut) {
            stats_obj.insert("reviews".to_string(), json!(reviews_count));
        }
    }
    let mut res = HttpResponse::json(200, &body);
    apply_catalog_public_cache_headers(req, &mut res, has_titles);
    res
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ExploreResponse<'a> {
    filters: Value,
    results: &'a [&'a CatalogTitle],
    shown: &'a [&'a CatalogTitle],
    has_more: bool,
    show_count: usize,
    page_size: usize,
    tags: Vec<Value>,
    genres: &'a [&'a str],
    catalog: Value,
    generated_at: String,
    source: &'static str,
}

fn get_explore(req: &HttpRequest, file: Option<&str>, catalog: &CatalogStore) -> HttpResponse {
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
        sort: sort.clone(),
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
        let results = filter_catalog(snap, &params);
        let shown_count = show.min(results.len());
        let shown = &results[..shown_count];
        let all_refs: Vec<&CatalogTitle> = snap.titles.iter().collect();
        let tags: Vec<Value> = snap
            .active_tags
            .iter()
            .take(18)
            .map(|(t, c)| json!({ "tag": t, "count": c }))
            .collect();
        // Encode borrowed titles directly instead of duplicating the catalog
        // in a temporary serde_json::Value tree for every explore request.
        let body = ExploreResponse {
            filters: json!({ "sort": sort }),
            results: &results,
            shown,
            has_more: results.len() > shown.len(),
            show_count: shown.len(),
            page_size: 40,
            tags,
            genres: &GENRES,
            catalog: json!({
                "platformCoverage": platform_coverage(&all_refs),
                "filteredPlatformCoverage": platform_coverage(&results),
            }),
            generated_at: format_iso8601_utc(unix_timestamp_ms()),
            source: "server-catalog",
        };
        let mut response = HttpResponse::serializable_json(200, &body);
        apply_catalog_public_cache_headers(req, &mut response, !snap.titles.is_empty());
        response
    })
}
