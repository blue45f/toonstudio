#![forbid(unsafe_code)]
//! 카탈로그 탐색·태그·작가·달력·인사이트·랭킹 핸들러 보조 모듈.

use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};

use super::catalog::no_store_res;
use super::native_dispatch::has_sensitive_auth_headers;
use crate::catalog_episodes::apply_catalog_public_cache_headers;
use crate::catalog_store::{
    platform_coverage_indexed, serve_cached_catalog_payload, sort_titles_vec, title_score,
    CachedCatalogPayload, CatalogSnapshot, CatalogStore, CatalogTitle, GENRES, WEEK_DAYS,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{percent_decode_str, HttpRequest, HttpResponse};
use crate::security_middleware::ApiError;

#[derive(serde::Serialize)]
pub(super) struct TagCount<'a> {
    pub(super) tag: &'a str,
    pub(super) count: usize,
}

#[derive(serde::Serialize)]
struct HomeFamily<'a> {
    original: &'a CatalogTitle,
    adaptations: Vec<&'a CatalogTitle>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct HomeResponse<'a> {
    featured: Vec<&'a CatalogTitle>,
    spotlight: Option<&'a CatalogTitle>,
    top_rated: Vec<&'a CatalogTitle>,
    wait_free: Vec<&'a CatalogTitle>,
    newest: Vec<&'a CatalogTitle>,
    families: Vec<HomeFamily<'a>>,
    tags: Vec<TagCount<'a>>,
    today_day: &'static str,
    today_releases: Vec<&'a CatalogTitle>,
    genres: &'static [&'static str],
    stats: Value,
    reviews_status: &'static str,
    generated_at: String,
}

pub(super) fn build_home_json_bytes(
    snap: &CatalogSnapshot,
    kst_day_idx: usize,
    reviews_count: u64,
    reviews_status: &'static str,
) -> Vec<u8> {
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
    let top_rated: Vec<&CatalogTitle> = snap
        .by_rating
        .iter()
        .take(12)
        .map(|&i| &snap.titles[i])
        .collect();
    let wait_free: Vec<&CatalogTitle> = snap
        .by_popular
        .iter()
        .map(|&i| &snap.titles[i])
        .filter(|t| {
            t.availability
                .iter()
                .any(|a| a.pricing == "free" || a.pricing == "wait-free")
        })
        .take(12)
        .collect();
    let newest: Vec<&CatalogTitle> = snap
        .by_newest
        .iter()
        .take(12)
        .map(|&i| &snap.titles[i])
        .collect();
    let mut adaptations_by_original: HashMap<&str, Vec<&CatalogTitle>> = HashMap::new();
    for cand in &snap.titles {
        if let Some(orig_id) = cand.adapted_from.as_deref() {
            adaptations_by_original
                .entry(orig_id)
                .or_default()
                .push(cand);
        }
    }
    let mut family_pairs: Vec<(f64, HomeFamily<'_>)> = snap
        .titles
        .iter()
        .filter(|t| t.work_type == "webnovel")
        .filter_map(|novel| {
            let adaptations = adaptations_by_original.remove(novel.id.as_str())?;
            if adaptations.is_empty() {
                None
            } else {
                Some((
                    novel.stats.views,
                    HomeFamily {
                        original: novel,
                        adaptations,
                    },
                ))
            }
        })
        .collect();
    family_pairs.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    family_pairs.truncate(3);
    let families: Vec<HomeFamily<'_>> = family_pairs.into_iter().map(|(_, f)| f).collect();
    let tags: Vec<TagCount<'_>> = snap
        .active_tags
        .iter()
        .take(14)
        .map(|(t, c)| TagCount {
            tag: t.as_str(),
            count: *c,
        })
        .collect();
    let today_day = WEEK_DAYS[kst_day_idx];
    let today_releases: Vec<&CatalogTitle> = snap
        .by_popular
        .iter()
        .map(|&i| &snap.titles[i])
        .filter(|t| {
            t.work_type == "webtoon"
                && t.status == "ongoing"
                && t.update_days.iter().any(|d| d == today_day)
        })
        .take(12)
        .collect();
    let body = HomeResponse {
        featured,
        spotlight,
        top_rated,
        wait_free,
        newest,
        families,
        tags,
        today_day,
        today_releases,
        genres: &GENRES,
        stats: json!({
            "titles": snap.titles.len(),
            "platforms": 20,
            "genres": GENRES.len(),
            "reviews": reviews_count,
        }),
        reviews_status,
        generated_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
}

pub(super) fn get_tags(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    #[derive(serde::Serialize)]
    struct TagRow<'a> {
        tag: &'a str,
        count: usize,
    }
    #[derive(serde::Serialize)]
    struct TagsResponse<'a> {
        tags: Vec<TagRow<'a>>,
    }
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        let build_bytes = || {
            let body = TagsResponse {
                tags: snap
                    .active_tags
                    .iter()
                    .map(|(t, c)| TagRow {
                        tag: t.as_str(),
                        count: *c,
                    })
                    .collect(),
            };
            serde_json::to_vec(&body).unwrap_or_else(|_| b"{\"tags\":[]}".to_vec())
        };
        if cache_eligible {
            if let Ok(guard) = snap.cached_tags.read() {
                if let Some(ref payload) = *guard {
                    return serve_cached_catalog_payload(req, payload, has_titles);
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_bytes());
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_tags.write() {
                *guard = Some(payload);
            }
            return res;
        }
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", build_bytes());
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    })
}

pub(super) fn get_authors(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct AuthorDirRow<'a> {
        author: &'a str,
        count: usize,
        total_views: f64,
        avg_rating: f64,
    }
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    let build_bytes = |snap: &CatalogSnapshot| -> Vec<u8> {
        let mut by_author: HashMap<&str, (usize, f64, f64)> = HashMap::new();
        for t in &snap.titles {
            if !t.author.is_empty() {
                let entry = by_author.entry(t.author.as_str()).or_insert((0, 0.0, 0.0));
                entry.0 += 1;
                entry.1 += t.stats.views;
                entry.2 += t.stats.rating_avg;
            }
        }
        let mut dir: Vec<AuthorDirRow<'_>> = by_author
            .into_iter()
            .map(|(author, (count, total_views, rating_sum))| AuthorDirRow {
                author,
                count,
                total_views,
                avg_rating: rating_sum / (count as f64),
            })
            .collect();
        dir.sort_by(|a, b| {
            b.total_views
                .partial_cmp(&a.total_views)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        serde_json::to_vec(&dir).unwrap_or_else(|_| b"[]".to_vec())
    };
    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible {
            if let Ok(guard) = snap.cached_authors.read() {
                if let Some(ref payload) = *guard {
                    return serve_cached_catalog_payload(req, payload, has_titles);
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_bytes(snap));
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_authors.write() {
                *guard = Some(payload);
            }
            return res;
        }
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", build_bytes(snap));
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    })
}

pub(super) fn get_author_detail(
    req: &HttpRequest,
    raw_name: &str,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> Result<HttpResponse, ApiError> {
    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct AuthorDetailResponse<'a> {
        author: &'a str,
        works: Vec<&'a CatalogTitle>,
        total_views: f64,
        avg: f64,
        genres: Vec<&'a str>,
        generated_at: String,
        source: &'static str,
    }
    let name = percent_decode_str(raw_name).unwrap_or_else(|| raw_name.to_string());
    let bytes = catalog.snapshot_read(file, |snap| {
        let idxs = snap.by_author.get(name.as_str())?;
        if idxs.is_empty() {
            return None;
        }
        let works: Vec<&CatalogTitle> = idxs.iter().map(|&i| &snap.titles[i as usize]).collect();
        let total_views: f64 = works.iter().map(|w| w.stats.views).sum();
        let avg = works.iter().map(|w| w.stats.rating_avg).sum::<f64>() / (works.len() as f64);
        let mut genres = BTreeSet::new();
        for w in &works {
            for g in &w.genres {
                genres.insert(g.as_str());
            }
        }
        let body = AuthorDetailResponse {
            author: &name,
            works,
            total_views,
            avg,
            genres: genres.into_iter().take(6).collect(),
            generated_at: format_iso8601_utc(unix_timestamp_ms()),
            source: "server-catalog",
        };
        Some(serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec()))
    });
    let Some(data) = bytes else {
        return Err(ApiError::not_found("not_found"));
    };
    let mut res = HttpResponse::text(200, "application/json; charset=utf-8", data);
    apply_catalog_public_cache_headers(req, &mut res, true);
    Ok(res)
}
pub(super) fn get_random(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    let allow_adult = matches!(req.query_first("adult"), Some("true" | "1"));
    let req_type = req.query_first("type");
    let req_genre = req.query_first("genre");
    let body = catalog.snapshot_read(file, |snap| {
        let eligible: Vec<&CatalogTitle> = snap
            .titles
            .iter()
            .filter(|t| allow_adult || t.age_rating != "19")
            .collect();
        let mut pool: Vec<&CatalogTitle> = eligible
            .iter()
            .copied()
            .filter(|t| t.cover_image.is_some() && t.stats.rating_count > 0.0)
            .filter(|t| req_type.is_none_or(|ty| t.work_type == ty))
            .filter(|t| req_genre.is_none_or(|g| t.genres.iter().any(|tg| tg == g)))
            .collect();
        if pool.is_empty() {
            pool = eligible;
        }
        let pick = if pool.is_empty() {
            None
        } else {
            let idx = (unix_timestamp_ms() as usize) % pool.len();
            Some(pool[idx])
        };
        json!({
            "slug": pick.map(|p| p.slug.as_str()),
            "id": pick.map(|p| p.id.as_str()),
            "title": pick.map(|p| p.title.as_str()),
            "poolSize": pool.len(),
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        })
    });
    no_store_res(&body)
}

pub(super) fn get_calendar(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    #[derive(serde::Serialize)]
    struct CalendarDay<'a> {
        day: &'static str,
        items: Vec<&'a CatalogTitle>,
    }
    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CalendarResponse<'a> {
        today_idx: usize,
        today_day: &'static str,
        today_count: usize,
        days: Vec<CalendarDay<'a>>,
        total_scheduled: usize,
        platform_coverage: Value,
        generated_at: String,
    }
    let today_idx = (((unix_timestamp_ms() / 1000 + 9 * 3600) / 86_400 + 3) % 7) as usize;
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    let build_bytes = |snap: &CatalogSnapshot| -> Vec<u8> {
        let ongoing_idxs: Vec<usize> = snap
            .titles
            .iter()
            .enumerate()
            .filter_map(|(i, t)| {
                (t.work_type == "webtoon" && t.status == "ongoing" && !t.update_days.is_empty())
                    .then_some(i)
            })
            .collect();
        let days: Vec<CalendarDay<'_>> = WEEK_DAYS
            .iter()
            .map(|&day| {
                let items: Vec<&CatalogTitle> = ongoing_idxs
                    .iter()
                    .map(|&i| &snap.titles[i])
                    .filter(|t| t.update_days.iter().any(|d| d == day))
                    .collect();
                CalendarDay { day, items }
            })
            .collect();
        let today_count = days.get(today_idx).map(|d| d.items.len()).unwrap_or(0);
        let body = CalendarResponse {
            today_idx,
            today_day: WEEK_DAYS[today_idx],
            today_count,
            days,
            total_scheduled: ongoing_idxs.len(),
            platform_coverage: platform_coverage_indexed(snap, &ongoing_idxs),
            generated_at: format_iso8601_utc(unix_timestamp_ms()),
        };
        serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
    };
    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible {
            if let Ok(guard) = snap.cached_calendar.read() {
                if let Some((cached_day, ref payload)) = *guard {
                    if cached_day == today_idx {
                        return serve_cached_catalog_payload(req, payload, has_titles);
                    }
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_bytes(snap));
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_calendar.write() {
                *guard = Some((today_idx, payload));
            }
            return res;
        }
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", build_bytes(snap));
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    })
}

pub(super) fn get_insights(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    #[derive(serde::Serialize)]
    struct GenreRow<'a> {
        genre: &'a str,
        count: usize,
        rating: f64,
    }
    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct InsightsResponse<'a> {
        total: usize,
        genre_rows: &'a [GenreRow<'a>],
        top_genre: Option<&'a GenreRow<'a>>,
        dist_total: [f64; 5],
        tags: Vec<TagCount<'a>>,
        generated_at: String,
        source: &'static str,
    }
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    let build_bytes = |snap: &CatalogSnapshot| -> Vec<u8> {
        let total = snap.titles.len();
        let mut genre_agg: HashMap<&str, (usize, f64)> = HashMap::new();
        let mut dist_total = [0.0_f64; 5];
        for t in &snap.titles {
            for g in &t.genres {
                let entry = genre_agg.entry(g.as_str()).or_insert((0, 0.0));
                entry.0 += 1;
                entry.1 += t.stats.rating_avg;
            }
            for (i, v) in t.stats.rating_dist.iter().take(5).enumerate() {
                if v.is_finite() && *v > 0.0 {
                    dist_total[i] += *v;
                }
            }
        }
        let mut genre_rows: Vec<GenreRow<'_>> = genre_agg
            .into_iter()
            .map(|(genre, (count, sum))| GenreRow {
                genre,
                count,
                rating: if count > 0 { sum / count as f64 } else { 0.0 },
            })
            .collect();
        genre_rows.sort_by_key(|a| std::cmp::Reverse(a.count));
        let tags: Vec<TagCount<'_>> = snap
            .active_tags
            .iter()
            .map(|(t, c)| TagCount {
                tag: t.as_str(),
                count: *c,
            })
            .collect();
        let body = InsightsResponse {
            total,
            genre_rows: &genre_rows,
            top_genre: genre_rows.first(),
            dist_total,
            tags,
            generated_at: format_iso8601_utc(unix_timestamp_ms()),
            source: "server-catalog",
        };
        serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
    };
    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible {
            if let Ok(guard) = snap.cached_insights.read() {
                if let Some(ref payload) = *guard {
                    return serve_cached_catalog_payload(req, payload, has_titles);
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_bytes(snap));
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_insights.write() {
                *guard = Some(payload);
            }
            return res;
        }
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", build_bytes(snap));
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    })
}

#[derive(serde::Serialize)]
struct RankingEvidence {
    source: &'static str,
}

#[derive(serde::Serialize)]
struct RankingItem<'a> {
    rank: usize,
    score: f64,
    delta: f64,
    title: &'a CatalogTitle,
    evidence: RankingEvidence,
}

#[derive(serde::Serialize)]
struct RankingResponse<'a> {
    items: Vec<RankingItem<'a>>,
    meta: Value,
    insights: Value,
}

#[allow(clippy::too_many_arguments)]
fn build_ranking_bytes(
    snap: &CatalogSnapshot,
    axis: &str,
    period: &str,
    work_type: &str,
    genre: &str,
    platform: &str,
    status: &str,
    pricing: &str,
    min_rating: f64,
    only_rising: bool,
    limit: usize,
) -> Vec<u8> {
    let matches_pred = |t: &CatalogTitle| {
        (work_type == "all" || t.work_type == work_type)
            && (genre == "all" || t.genres.iter().any(|g| g == genre))
            && (platform == "all" || t.availability.iter().any(|a| a.platform_id == platform))
            && (status == "all" || t.status == status)
            && (pricing == "all" || t.availability.iter().any(|a| a.pricing == pricing))
            && t.stats.rating_avg >= min_rating
            && (!only_rising || t.stats.rank_delta > 0.0)
    };
    let pool: Vec<&CatalogTitle> = if let Some(order) = snap.sorted_indices(axis) {
        order
            .iter()
            .map(|&idx| &snap.titles[idx])
            .filter(|t| matches_pred(t))
            .collect()
    } else {
        let mut p: Vec<&CatalogTitle> = snap.titles.iter().filter(|t| matches_pred(t)).collect();
        sort_titles_vec(&mut p, axis);
        p
    };
    let total = pool.len();
    let items: Vec<RankingItem<'_>> = pool
        .iter()
        .take(limit)
        .enumerate()
        .map(|(idx, &t)| RankingItem {
            rank: idx + 1,
            score: title_score(t, axis),
            delta: t.stats.rank_delta,
            title: t,
            evidence: RankingEvidence { source: "formula" },
        })
        .collect();
    let body = RankingResponse {
        items,
        meta: json!({
            "axis": axis,
            "period": period,
            "type": work_type,
            "genre": genre,
            "platform": platform,
            "status": status,
            "pricing": pricing,
            "minRating": min_rating,
            "onlyRising": only_rising,
            "limit": limit,
            "total": total,
            "refreshSeconds": 60,
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            "availablePlatforms": &snap.available_platforms,
            "reliability": {
                "confidence": 82,
                "level": "high",
                "label": "신뢰 높음",
                "fallbackReason": "현재 랭킹 경로는 스냅샷 산식 운영 모드라 외부 실시간 보정을 호출하지 않아요.",
            },
        }),
        insights: json!({
            "leader": pool.first().map(|t| json!({
                "title": t.title,
                "rank": 1,
                "score": title_score(t, axis),
            })),
        }),
    };
    serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
}

pub(super) fn get_ranking(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> HttpResponse {
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    let axis = req.query_first("axis").unwrap_or("popular");
    let period = req.query_first("period").unwrap_or("weekly");
    let work_type = req.query_first("type").unwrap_or("all");
    let genre = req.query_first("genre").unwrap_or("all");
    let platform = req.query_first("platform").unwrap_or("all");
    let status = req.query_first("status").unwrap_or("all");
    let pricing = req.query_first("pricing").unwrap_or("all");
    let min_rating = req
        .query_first("minRating")
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    let only_rising = req.query_first("rising") == Some("true");
    let limit = req
        .query_first("limit")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(200)
        .clamp(1, 200);

    catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible {
            if let Ok(guard) = snap.cached_ranking_default.read() {
                if let Some(ref payload) = *guard {
                    return serve_cached_catalog_payload(req, payload, has_titles);
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_ranking_bytes(
                snap,
                axis,
                period,
                work_type,
                genre,
                platform,
                status,
                pricing,
                min_rating,
                only_rising,
                limit,
            ));
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_ranking_default.write() {
                *guard = Some(payload);
            }
            return res;
        }
        let bytes = build_ranking_bytes(
            snap,
            axis,
            period,
            work_type,
            genre,
            platform,
            status,
            pricing,
            min_rating,
            only_rising,
            limit,
        );
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", bytes);
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    })
}
