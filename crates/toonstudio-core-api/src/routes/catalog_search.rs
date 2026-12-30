#![forbid(unsafe_code)]
//! 카탈로그 역인덱스 검색·필터·유사 작품 선정 보조 모듈.

use serde_json::{json, Value};

use super::catalog_stateless::similarity;
use super::super::native_dispatch::has_sensitive_auth_headers;
use super::title_score;
use crate::catalog_episodes::apply_catalog_public_cache_headers;
use crate::catalog_store::{
    platform_coverage_indexed, serve_cached_catalog_payload, CachedCatalogPayload, CatalogSnapshot,
    CatalogStore, CatalogTitle, InternedStr,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::ApiError;

pub(super) struct SearchFilterParams {
    pub(super) q: Option<String>,
    pub(super) page: usize,
    pub(super) page_size: usize,
    pub(super) ids: Option<Vec<String>>,
    pub(super) sort: String,
    pub(super) types: Vec<String>,
    pub(super) genres: Vec<String>,
    pub(super) tags: Vec<String>,
    pub(super) status: Vec<String>,
    pub(super) platforms: Vec<String>,
    pub(super) ages: Vec<String>,
    pub(super) min_rating: Option<f64>,
    pub(super) year_min: Option<u32>,
    pub(super) year_max: Option<u32>,
    pub(super) free_only: bool,
    pub(super) adapted_only: bool,
}

pub(super) fn split_csv(val: Option<&str>) -> Vec<String> {
    val.unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

fn union_posting_lists(
    index: &std::collections::HashMap<InternedStr, Box<[u32]>>,
    keys: &[String],
    total_titles: usize,
) -> Vec<u64> {
    let mut bits = vec![0_u64; total_titles.div_ceil(64)];
    for k in keys {
        if let Some(list) = index.get(k.as_str()) {
            for &idx in list {
                let i = idx as usize;
                bits[i >> 6] |= 1_u64 << (i & 63);
            }
        }
    }
    bits
}

fn intersect_bits(acc: &mut Option<Vec<u64>>, next: Vec<u64>) {
    match acc {
        None => *acc = Some(next),
        Some(existing) => {
            for (a, b) in existing.iter_mut().zip(next.iter()) {
                *a &= *b;
            }
        }
    }
}

fn title_matches_filter(
    snap: &CatalogSnapshot,
    idx: usize,
    p: &SearchFilterParams,
    ql: Option<&str>,
) -> bool {
    let t = &snap.titles[idx];
    if let Some(ids) = &p.ids {
        if !ids.iter().any(|id| id == &t.id || id == &t.slug) {
            return false;
        }
    }
    if let Some(q_lower) = ql {
        if !snap.search_haystack(idx).contains(q_lower) {
            return false;
        }
    }
    if !p.types.is_empty() && !p.types.iter().any(|x| x.as_str() == t.work_type.as_str()) {
        return false;
    }
    if !p.genres.is_empty() && !t.genres.iter().any(|g| p.genres.iter().any(|x| x.as_str() == g.as_str())) {
        return false;
    }
    if !p.tags.is_empty() && !t.tags.iter().any(|tag| p.tags.iter().any(|x| x.as_str() == tag.as_str())) {
        return false;
    }
    if !p.status.is_empty() && !p.status.iter().any(|x| x.as_str() == t.status.as_str()) {
        return false;
    }
    if !p.ages.is_empty() && !p.ages.iter().any(|x| x.as_str() == t.age_rating.as_str()) {
        return false;
    }
    if !p.platforms.is_empty()
        && !t
            .availability
            .iter()
            .any(|a| p.platforms.iter().any(|x| x.as_str() == a.platform_id.as_str()))
    {
        return false;
    }
    if p.min_rating.is_some_and(|mr| t.stats.rating_avg < mr)
        || p.year_min.is_some_and(|ym| t.release_year < ym)
        || p.year_max.is_some_and(|yx| t.release_year > yx)
    {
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
}

fn build_candidate_mask(snap: &CatalogSnapshot, p: &SearchFilterParams) -> Option<Vec<u64>> {
    let n = snap.titles.len();
    let mut mask: Option<Vec<u64>> = None;
    if let Some(ids) = &p.ids {
        let mut bits = vec![0_u64; n.div_ceil(64)];
        for id in ids {
            if let Some(&idx) = snap.by_id.get(id.as_str()) {
                bits[idx >> 6] |= 1_u64 << (idx & 63);
            }
        }
        intersect_bits(&mut mask, bits);
    }
    if !p.types.is_empty() {
        intersect_bits(&mut mask, union_posting_lists(&snap.by_work_type, &p.types, n));
    }
    if !p.genres.is_empty() {
        intersect_bits(&mut mask, union_posting_lists(&snap.by_genre, &p.genres, n));
    }
    if !p.tags.is_empty() {
        intersect_bits(&mut mask, union_posting_lists(&snap.by_tag, &p.tags, n));
    }
    if !p.status.is_empty() {
        intersect_bits(&mut mask, union_posting_lists(&snap.by_status, &p.status, n));
    }
    if !p.ages.is_empty() {
        intersect_bits(&mut mask, union_posting_lists(&snap.by_age, &p.ages, n));
    }
    if !p.platforms.is_empty() {
        intersect_bits(
            &mut mask,
            union_posting_lists(&snap.by_platform, &p.platforms, n),
        );
    }
    mask
}

pub(super) fn filter_catalog_indices(snap: &CatalogSnapshot, p: &SearchFilterParams) -> Vec<usize> {
    let ql = p.q.as_deref().map(str::to_ascii_lowercase);
    if let Some(bits) = build_candidate_mask(snap, p) {
        let mut matched = Vec::new();
        for (word_idx, mut word) in bits.into_iter().enumerate() {
            while word != 0 {
                let bit = word.trailing_zeros() as usize;
                let idx = (word_idx << 6) | bit;
                if idx < snap.titles.len() && title_matches_filter(snap, idx, p, ql.as_deref()) {
                    matched.push(idx);
                }
                word &= word - 1;
            }
        }
        if p.sort == "title" {
            matched.sort_by(|&a, &b| snap.titles[a].title.cmp(&snap.titles[b].title));
        } else {
            matched.sort_by(|&a, &b| {
                title_score(&snap.titles[b], &p.sort)
                    .partial_cmp(&title_score(&snap.titles[a], &p.sort))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        return matched;
    }
    if let Some(order) = snap.sorted_indices(&p.sort) {
        return order
            .iter()
            .copied()
            .filter(|&idx| title_matches_filter(snap, idx, p, ql.as_deref()))
            .collect();
    }
    let mut matched: Vec<usize> = (0..snap.titles.len())
        .filter(|&idx| title_matches_filter(snap, idx, p, ql.as_deref()))
        .collect();
    matched.sort_by(|&a, &b| {
        title_score(&snap.titles[b], &p.sort)
            .partial_cmp(&title_score(&snap.titles[a], &p.sort))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    matched
}

/// 역인덱스 후보 제한 + `select_nth_unstable_by(8)` 기반 상위 8개 유사 작품 인덱스 선정.
pub(super) fn resolve_detail_indices(
    snap: &CatalogSnapshot,
    idx: usize,
    title_ref: &CatalogTitle,
    original_id: &str,
) -> (Vec<u32>, Vec<u32>) {
    if let Ok(cache) = snap.cached_title_details.read() {
        if let Some(entry) = cache.get(title_ref.id.as_str()) {
            return entry.clone();
        }
    }
    let adaptations: Vec<u32> = snap
        .adaptations_by_original
        .get(original_id)
        .map(|s| s.to_vec())
        .unwrap_or_default();

    let n = snap.titles.len();
    let mut seen = vec![0_u64; n.div_ceil(64)];
    let mut candidates: Vec<usize> = Vec::new();
    let mut mark = |cand_idx: usize| {
        if cand_idx == idx || cand_idx >= n {
            return;
        }
        let word = cand_idx >> 6;
        let bit = 1_u64 << (cand_idx & 63);
        if (seen[word] & bit) == 0 {
            seen[word] |= bit;
            candidates.push(cand_idx);
        }
    };
    for g in &title_ref.genres {
        if let Some(list) = snap.by_genre.get(g) {
            for &c in list {
                mark(c as usize);
            }
        }
    }
    for tag in &title_ref.tags {
        if let Some(list) = snap.by_tag.get(tag) {
            for &c in list {
                mark(c as usize);
            }
        }
    }
    if let Some(aid) = title_ref.adapted_from.as_deref() {
        if let Some(&o_idx) = snap.by_id.get(aid) {
            mark(o_idx);
        }
        if let Some(siblings) = snap.adaptations_by_original.get(aid) {
            for &c in siblings {
                mark(c as usize);
            }
        }
    }
    for &c in &adaptations {
        mark(c as usize);
    }

    let mut scored: Vec<(usize, f64)> = candidates
        .iter()
        .filter_map(|&cand_idx| {
            let sim = similarity(title_ref, &snap.titles[cand_idx]);
            (sim > 0.05).then_some((cand_idx, sim))
        })
        .collect();
    // 장르/태그/원작 겹침이 전혀 없는 작품의 최대 점수는 0.08(type + age)이다.
    // 0.08 초과 후보가 8개 이상이면 비후보군은 절대 상위 8위에 진입할 수 없다.
    let strong_count = scored.iter().filter(|(_, s)| *s > 0.08).count();
    if strong_count < 8 {
        for cand_idx in 0..n {
            if cand_idx == idx || (seen[cand_idx >> 6] & (1_u64 << (cand_idx & 63))) != 0 {
                continue;
            }
            let sim = similarity(title_ref, &snap.titles[cand_idx]);
            if sim > 0.05 {
                scored.push((cand_idx, sim));
            }
        }
    }
    let cmp = |a: &(usize, f64), b: &(usize, f64)| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                snap.titles[b.0]
                    .stats
                    .rating_avg
                    .partial_cmp(&snap.titles[a.0].stats.rating_avg)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    };
    if scored.len() > 8 {
        scored.select_nth_unstable_by(8, cmp);
        scored.truncate(8);
    }
    scored.sort_by(cmp);
    let similar: Vec<u32> = scored.into_iter().map(|(i, _)| i as u32).collect();
    let entry = (adaptations, similar);
    if let Ok(mut cache) = snap.cached_title_details.write() {
        if cache.len() >= 512 {
            cache.clear();
        }
        cache.insert(title_ref.id.to_string(), entry.clone());
    }
    entry
}

pub(super) fn params_from_map(
    get: &dyn Fn(&str) -> Option<String>,
) -> Result<SearchFilterParams, ApiError> {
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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResponse<'a> {
    items: Vec<&'a CatalogTitle>,
    total: usize,
    pagination: Value,
    type_count_scope: &'static str,
    type_count: Value,
    catalog: Value,
    top_tags: Vec<&'a str>,
    generated_at: String,
}

fn build_search_bytes(snap: &CatalogSnapshot, p: &SearchFilterParams) -> Vec<u8> {
    let matched = filter_catalog_indices(snap, p);
    let total = matched.len();
    let start = (p.page - 1).saturating_mul(p.page_size).min(total);
    let end = (start + p.page_size).min(total);
    let page_items: Vec<&CatalogTitle> = matched[start..end]
        .iter()
        .map(|&i| &snap.titles[i])
        .collect();
    let total_pages = total.div_ceil(p.page_size).max(1);
    let has_more = p.page < total_pages;
    let mut webtoon_count = 0_usize;
    let mut webnovel_count = 0_usize;
    for &i in &matched {
        match snap.titles[i].work_type.as_str() {
            "webtoon" => webtoon_count += 1,
            "webnovel" => webnovel_count += 1,
            _ => {}
        }
    }
    let filtered_cov = if total == snap.titles.len() {
        snap.static_platform_coverage.clone()
    } else {
        platform_coverage_indexed(snap, &matched)
    };
    let body = SearchResponse {
        items: page_items,
        total,
        pagination: json!({
            "page": p.page, "pageSize": p.page_size, "total": total,
            "totalPages": total_pages, "hasMore": has_more,
            "nextPage": if has_more { json!(p.page + 1) } else { Value::Null },
        }),
        type_count_scope: "all",
        type_count: json!({ "all": total, "webtoon": webtoon_count, "webnovel": webnovel_count }),
        catalog: json!({
            "source": snap.source, "titleCount": snap.titles.len(), "sourceVersion": snap.source_version,
            "platformCoverage": &snap.static_platform_coverage,
            "filteredPlatformCoverage": filtered_cov,
        }),
        top_tags: snap
            .active_tags
            .iter()
            .take(18)
            .map(|(t, _)| t.as_str())
            .collect(),
        generated_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec())
}

pub(super) fn search_get(
    req: &HttpRequest,
    file: Option<&str>,
    catalog: &CatalogStore,
) -> Result<HttpResponse, ApiError> {
    let cache_eligible = !has_sensitive_auth_headers(req) && req.query.is_empty();
    let params = params_from_map(&|k| req.query_first(k).map(str::to_string))?;
    Ok(catalog.snapshot_read(file, |snap| {
        let has_titles = !snap.titles.is_empty();
        if cache_eligible {
            if let Ok(guard) = snap.cached_search_default.read() {
                if let Some(ref payload) = *guard {
                    return serve_cached_catalog_payload(req, payload, has_titles);
                }
            }
            let payload = CachedCatalogPayload::from_json_bytes(build_search_bytes(snap, &params));
            let res = serve_cached_catalog_payload(req, &payload, has_titles);
            if let Ok(mut guard) = snap.cached_search_default.write() {
                *guard = Some(payload);
            }
            return res;
        }
        let bytes = build_search_bytes(snap, &params);
        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", bytes);
        apply_catalog_public_cache_headers(req, &mut res, has_titles);
        res
    }))
}

pub(super) fn search_post(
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
    let payload = catalog.snapshot_read(file, |snap| build_search_bytes(snap, &params));
    let mut res = HttpResponse::text(200, "application/json; charset=utf-8", payload);
    res.set_header("Cache-Control", "no-store, max-age=0");
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog_store::{platform_coverage, AvailabilityEntry, TitleStats};

    #[allow(clippy::too_many_arguments)]
    fn make_title(
        id: &str,
        slug: &str,
        work_type: &str,
        genres: &[&str],
        tags: &[&str],
        status: &str,
        age_rating: &str,
        platforms: &[(&str, &str)],
        year: u32,
        views: f64,
        rating: f64,
        adapted_from: Option<&str>,
    ) -> CatalogTitle {
        CatalogTitle {
            id: id.into(),
            slug: slug.into(),
            work_type: work_type.into(),
            title: format!("작품-{id}"),
            author: "작가A".into(),
            artist: None,
            genres: genres.iter().map(|s| InternedStr::new(s)).collect(),
            tags: tags.iter().map(|s| InternedStr::new(s)).collect(),
            synopsis: "줄거리".into(),
            cover: None,
            cover_image: None,
            status: status.into(),
            age_rating: age_rating.into(),
            release_year: year,
            update_days: vec!["월".into()],
            availability: platforms
                .iter()
                .map(|(p, pricing)| AvailabilityEntry {
                    platform_id: InternedStr::new(p),
                    pricing: InternedStr::new(pricing),
                    is_original: Some(true),
                    url: None,
                })
                .collect(),
            stats: TitleStats {
                views,
                rating_avg: rating,
                rating_count: 100.0,
                trending_score: views * 0.5,
                ..TitleStats::default()
            },
            featured: false,
            adapted_from: adapted_from.map(InternedStr::new),
            total_episodes: None,
        }
    }

    fn base_params() -> SearchFilterParams {
        SearchFilterParams {
            q: None,
            page: 1,
            page_size: 40,
            ids: None,
            sort: "popular".into(),
            types: Vec::new(),
            genres: Vec::new(),
            tags: Vec::new(),
            status: Vec::new(),
            platforms: Vec::new(),
            ages: Vec::new(),
            min_rating: None,
            year_min: None,
            year_max: None,
            free_only: false,
            adapted_only: false,
        }
    }

    fn brute_filter(snap: &CatalogSnapshot, p: &SearchFilterParams) -> Vec<usize> {
        let ql = p.q.as_deref().map(str::to_ascii_lowercase);
        let mut out: Vec<usize> = (0..snap.titles.len())
            .filter(|&i| title_matches_filter(snap, i, p, ql.as_deref()))
            .collect();
        if p.sort == "title" {
            out.sort_by(|&a, &b| snap.titles[a].title.cmp(&snap.titles[b].title));
        } else {
            out.sort_by(|&a, &b| {
                title_score(&snap.titles[b], &p.sort)
                    .partial_cmp(&title_score(&snap.titles[a], &p.sort))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        out
    }

    fn brute_similar(snap: &CatalogSnapshot, idx: usize) -> Vec<u32> {
        let target = &snap.titles[idx];
        let mut scored: Vec<(usize, f64)> = (0..snap.titles.len())
            .filter(|&i| i != idx)
            .filter_map(|i| {
                let s = similarity(target, &snap.titles[i]);
                (s > 0.05).then_some((i, s))
            })
            .collect();
        scored.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| {
                    snap.titles[b.0]
                        .stats
                        .rating_avg
                        .partial_cmp(&snap.titles[a.0].stats.rating_avg)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        });
        scored.truncate(8);
        scored.into_iter().map(|(i, _)| i as u32).collect()
    }

    #[test]
    fn inverted_index_bitmask_coverage_and_top8_match_linear_reference() {
        let mut titles = vec![
            make_title(
                "orig-1", "orig-slug-1", "webnovel", &["판타지"], &["회귀"], "completed",
                "15", &[("naver", "wait-free"), ("naver", "paid")], 2021, 900.0, 4.8, None,
            ),
            make_title(
                "rare-0", "rare-slug-0", "webtoon", &["다큐"], &["기록"], "ongoing",
                "all", &[("ridi", "paid")], 2024, 150.0, 4.3, None,
            ),
        ];
        // 장르·태그 겹침은 없지만 work_type+age_rating 일치로 0.08 점수를 받는 후보들(<8 강한 후보 fallback 검증).
        for i in 0..10 {
            let is_strong = i < 1;
            let genres: &[&str] = if is_strong { &["판타지", "액션"] } else { &["로맨스"] };
            let tags: &[&str] = if is_strong { &["회귀", "성장"] } else { &["일상"] };
            titles.push(make_title(
                &format!("t-{i}"), &format!("slug-{i}"), "webtoon", genres, tags,
                if i % 2 == 0 { "ongoing" } else { "completed" },
                "all", &[("kakao", "free"), ("kakao", "paid")], 2020 + i as u32,
                200.0 + f64::from(i) * 10.0, 4.0 + f64::from(i) * 0.05,
                (i == 0).then_some("orig-1"),
            ));
        }
        // 강한 유사 후보(>=8) 경로 검증용 동일 장르·태그 작품군.
        for i in 10..22 {
            titles.push(make_title(
                &format!("sim-{i}"), &format!("sim-slug-{i}"), "webtoon",
                &["판타지", "액션"], &["회귀", "성장"], "ongoing", "15",
                &[("naver", "wait-free"), ("kakao", "free")], 2022,
                50.0 + f64::from(i), 3.5 + f64::from(i - 10) * 0.1, None,
            ));
        }

        let store = CatalogStore::new();
        store.seed_for_test(titles);
        store.snapshot_read(None, |snap| {
            let mut p1 = base_params();
            p1.genres = vec!["판타지".into()];
            p1.tags = vec!["회귀".into()];
            p1.platforms = vec!["naver".into()];
            p1.sort = "rating".into();
            assert_eq!(filter_catalog_indices(snap, &p1), brute_filter(snap, &p1));

            let mut p2 = base_params();
            p2.ids = Some(vec!["orig-slug-1".into(), "slug-0".into()]);
            p2.adapted_only = true;
            assert_eq!(filter_catalog_indices(snap, &p2), brute_filter(snap, &p2));

            let mut p3 = base_params();
            p3.types = vec!["webtoon".into()];
            p3.status = vec!["ongoing".into()];
            p3.ages = vec!["all".into()];
            p3.free_only = true;
            p3.year_min = Some(2022);
            p3.year_max = Some(2026);
            p3.sort = "title".into();
            assert_eq!(filter_catalog_indices(snap, &p3), brute_filter(snap, &p3));

            let subset: Vec<usize> = (0..snap.titles.len()).filter(|i| i % 2 == 0).collect();
            let refs: Vec<&CatalogTitle> = subset.iter().map(|&i| &snap.titles[i]).collect();
            assert_eq!(platform_coverage_indexed(snap, &subset), platform_coverage(&refs));
            assert_eq!(platform_coverage_indexed(snap, &[]), platform_coverage(&[]));

            // < 8 강한 후보 fallback 경로 + 동일 타입/연령(0.08) 후보 포함 검증
            let (_, sim_rare) = resolve_detail_indices(snap, 1, &snap.titles[1], "rare-0");
            assert_eq!(sim_rare, brute_similar(snap, 1));
            assert_eq!(sim_rare.len(), 8);

            // >= 8 강한 후보 경로 + select_nth_unstable_by(8) 동점/정렬 검증
            let (adapt_strong, sim_strong) =
                resolve_detail_indices(snap, 12, &snap.titles[12], "sim-10");
            assert!(adapt_strong.is_empty());
            assert_eq!(sim_strong, brute_similar(snap, 12));
            assert_eq!(sim_strong.len(), 8);
        });
    }
}
