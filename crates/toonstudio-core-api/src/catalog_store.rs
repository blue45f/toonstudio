//! 지연 적재형 카탈로그 저장소 (`CatalogStore`) — 유휴 RSS `<40MB` 유지를 위해 첫 조회 시 1회 적재.

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use crate::catalog_episodes::{
    apply_catalog_public_cache_headers_with_ttl, resolve_catalog_public_cache_ttl_secs,
};
pub use crate::catalog_intern::InternedStr;
use crate::catalog_intern::StringInterner;
use crate::catalog_query_cache::{next_catalog_generation, CatalogQueryCache, PinnedCatalogSlot};
use crate::crypto::sha256_hex;
use crate::gzip_inflate::GzipStreamReader;
#[cfg(test)]
use crate::gzip_inflate::inflate_gzip;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::production_collaboration::gzip_response::{
    accepts_gzip, gzip_compress, MIN_GZIP_BYTES,
};

pub const GENRES: [&str; 18] = [
    "로맨스",
    "로판",
    "판타지",
    "현판",
    "무협",
    "액션",
    "스릴러",
    "미스터리",
    "드라마",
    "일상",
    "코미디",
    "학원",
    "스포츠",
    "공포",
    "SF",
    "역사",
    "BL",
    "게임판타지",
];
pub const WEEK_DAYS: [&str; 7] = ["월", "화", "수", "목", "금", "토", "일"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailabilityEntry {
    pub platform_id: InternedStr,
    pub pricing: InternedStr,
    #[serde(default)]
    pub is_original: Option<bool>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleStats {
    #[serde(default)]
    pub views: f64,
    #[serde(default)]
    pub likes: f64,
    #[serde(default)]
    pub bookmarks: f64,
    #[serde(default)]
    pub rating_avg: f64,
    #[serde(default)]
    pub rating_count: f64,
    #[serde(default)]
    pub rating_dist: Vec<f64>,
    #[serde(default)]
    pub rank_delta: f64,
    #[serde(default)]
    pub trending_score: f64,
    #[serde(default)]
    pub completion_rate: f64,
    #[serde(default)]
    pub binge_index: f64,
    #[serde(default)]
    pub popularity_rank: Option<u32>,
}
/// 작품 표지 표현 — 실측 60,234건 전량이 `[String; 2]` 그라데이션 쌍이므로 `Value::Array` 힙 할당을 제거한다.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TitleCover {
    Pair([Box<str>; 2]),
    Raw(Box<Value>),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTitle {
    pub id: InternedStr,
    pub slug: InternedStr,
    #[serde(rename = "type")]
    pub work_type: InternedStr,
    pub title: String,
    #[serde(default)]
    pub author: InternedStr,
    #[serde(default)]
    pub artist: Option<InternedStr>,
    #[serde(default)]
    pub genres: Vec<InternedStr>,
    #[serde(default)]
    pub tags: Vec<InternedStr>,
    #[serde(default)]
    pub synopsis: String,
    #[serde(default)]
    pub cover: Option<TitleCover>,
    #[serde(default)]
    pub cover_image: Option<String>,
    #[serde(default = "default_status")]
    pub status: InternedStr,
    #[serde(default = "default_age")]
    pub age_rating: InternedStr,
    #[serde(default)]
    pub release_year: u32,
    #[serde(default)]
    pub update_days: Vec<InternedStr>,
    #[serde(default)]
    pub availability: Vec<AvailabilityEntry>,
    #[serde(default)]
    pub stats: TitleStats,
    #[serde(default)]
    pub featured: bool,
    #[serde(default)]
    pub adapted_from: Option<InternedStr>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_episodes: Option<u32>,
}

fn default_status() -> InternedStr {
    InternedStr::new("ongoing")
}
fn default_age() -> InternedStr {
    InternedStr::new("all")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogWrapper {
    titles: Vec<CatalogTitle>,
    #[serde(default)]
    source_version: Option<String>,
}
#[derive(Debug, Clone)]
pub struct CachedCatalogPayload {
    pub json: Bytes,
    pub gzip: Bytes,
    pub etag: String,
}

impl CachedCatalogPayload {
    pub fn from_json_bytes(json_bytes: Vec<u8>) -> Self {
        let digest = sha256_hex(&json_bytes);
        let etag = format!("W/\"{}\"", &digest[..24]);
        let gzip = if json_bytes.len() >= MIN_GZIP_BYTES {
            let gz = gzip_compress(&json_bytes);
            if gz.len() < json_bytes.len() {
                Bytes::from(gz)
            } else {
                Bytes::new()
            }
        } else {
            Bytes::new()
        };
        Self {
            json: Bytes::from(json_bytes),
            gzip,
            etag,
        }
    }
}

pub fn etag_matches(if_none_match: &str, etag: &str) -> bool {
    let target = etag.trim().strip_prefix("W/").unwrap_or(etag.trim());
    if_none_match.split(',').any(|part| {
        let p = part.trim();
        p == "*" || p.strip_prefix("W/").unwrap_or(p) == target
    })
}

pub fn serve_cached_catalog_payload(
    req: &HttpRequest,
    payload: &CachedCatalogPayload,
    has_titles: bool,
) -> HttpResponse {
    serve_cached_catalog_payload_with_ttl(
        req,
        payload,
        has_titles,
        resolve_catalog_public_cache_ttl_secs(),
    )
}

pub fn serve_cached_catalog_payload_with_ttl(
    req: &HttpRequest,
    payload: &CachedCatalogPayload,
    has_titles: bool,
    ttl_secs: u32,
) -> HttpResponse {
    if req
        .single_header("if-none-match")
        .is_some_and(|inm| etag_matches(inm, &payload.etag))
    {
        let mut res = HttpResponse::empty(304);
        res.set_header("ETag", &payload.etag);
        apply_catalog_public_cache_headers_with_ttl(req, &mut res, has_titles, ttl_secs);
        return res;
    }
    let use_gzip = matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !payload.gzip.is_empty()
        && accepts_gzip(req);
    let mut headers = Vec::with_capacity(14);
    headers.push((
        std::borrow::Cow::Borrowed("Content-Type"),
        std::borrow::Cow::Borrowed("application/json; charset=utf-8"),
    ));
    if use_gzip {
        headers.push((
            std::borrow::Cow::Borrowed("Content-Encoding"),
            std::borrow::Cow::Borrowed("gzip"),
        ));
    }
    headers.push((
        std::borrow::Cow::Borrowed("ETag"),
        std::borrow::Cow::Owned(payload.etag.clone()),
    ));
    let mut res = HttpResponse {
        status: 200,
        headers,
        body: ResponseBody::Bytes(if use_gzip {
            payload.gzip.clone()
        } else {
            payload.json.clone()
        }),
    };
    apply_catalog_public_cache_headers_with_ttl(req, &mut res, has_titles, ttl_secs);
    res
}

pub fn title_score(t: &CatalogTitle, sort: &str) -> f64 {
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

pub fn sort_titles_vec(items: &mut [&CatalogTitle], sort: &str) {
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

pub type HomeCacheKey = (usize, u64, &'static str);
pub type CachedDetailEntry = (Vec<u32>, Vec<u32>);

#[derive(Debug, Default)]
pub struct CatalogSnapshot {
    pub loaded: bool,
    pub source: String,
    pub source_version: Option<String>,
    pub titles: Vec<CatalogTitle>,
    pub by_id: HashMap<InternedStr, usize>,
    pub adaptations_by_original: HashMap<InternedStr, Box<[u32]>>,
    pub by_author: HashMap<InternedStr, Box<[u32]>>,
    pub by_genre: HashMap<InternedStr, Box<[u32]>>,
    pub by_tag: HashMap<InternedStr, Box<[u32]>>,
    pub by_platform: HashMap<InternedStr, Box<[u32]>>,
    pub by_work_type: HashMap<InternedStr, Box<[u32]>>,
    pub by_status: HashMap<InternedStr, Box<[u32]>>,
    pub by_age: HashMap<InternedStr, Box<[u32]>>,
    pub title_platform_masks: Vec<u64>,
    pub active_tags: Vec<(InternedStr, usize)>,
    pub by_popular: Vec<usize>,
    pub by_rating: Vec<usize>,
    pub by_trending: Vec<usize>,
    pub by_newest: Vec<usize>,
    pub by_title: Vec<usize>,
    pub static_platform_coverage: Value,
    pub available_platforms: Vec<InternedStr>,
    pub search_haystack_data: String,
    pub search_haystack_offsets: Vec<u32>,
    pub generation: u64,
    pub cached_home: PinnedCatalogSlot<HomeCacheKey>,
    pub cached_explore_default: PinnedCatalogSlot<()>,
    pub cached_explore_queries: CatalogQueryCache,
    pub cached_ranking_default: RwLock<Option<CachedCatalogPayload>>,
    pub cached_tags: RwLock<Option<CachedCatalogPayload>>,
    pub cached_titles_default: PinnedCatalogSlot<()>,
    pub cached_titles_queries: CatalogQueryCache,
    pub cached_search_default: RwLock<Option<CachedCatalogPayload>>,
    pub cached_authors: RwLock<Option<CachedCatalogPayload>>,
    pub cached_calendar: RwLock<Option<(usize, CachedCatalogPayload)>>,
    pub cached_insights: RwLock<Option<CachedCatalogPayload>>,
    pub cached_title_details: RwLock<HashMap<String, CachedDetailEntry>>,
}

impl CatalogSnapshot {
    pub fn search_haystack(&self, idx: usize) -> &str {
        let (Some(&start), Some(&end)) = (
            self.search_haystack_offsets.get(idx),
            self.search_haystack_offsets.get(idx + 1),
        ) else {
            return "";
        };
        self.search_haystack_data
            .get(start as usize..end as usize)
            .unwrap_or("")
    }

    pub fn sorted_indices(&self, sort: &str) -> Option<&[usize]> {
        match sort {
            "rating" => Some(&self.by_rating),
            "trending" => Some(&self.by_trending),
            "newest" => Some(&self.by_newest),
            "title" => Some(&self.by_title),
            "bookmarks" | "completion" => None,
            _ => Some(&self.by_popular),
        }
    }
}

#[derive(Debug, Default)]
pub struct CatalogStore {
    inner: RwLock<CatalogSnapshot>,
}

impl CatalogStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn ensure_loaded(&self, explicit_file: Option<&str>) {
        if self.inner.read().map(|g| g.loaded).unwrap_or(false) {
            return;
        }
        let mut g = match self.inner.write() {
            Ok(g) => g,
            Err(_) => return,
        };
        if g.loaded {
            return;
        }
        if let Some((titles, source, ver)) = load_catalog_from_disk(explicit_file) {
            *g = build_snapshot(titles, source, ver);
        } else {
            *g = build_snapshot(Vec::new(), "empty".into(), None);
        }
    }

    pub fn seed_for_test(&self, titles: Vec<CatalogTitle>) {
        if let Ok(mut g) = self.inner.write() {
            *g = build_snapshot(titles, "test-seed".into(), Some("test".into()));
        }
    }

    pub fn find_title(
        &self,
        explicit_file: Option<&str>,
        identifier: &str,
    ) -> Option<CatalogTitle> {
        self.ensure_loaded(explicit_file);
        let g = self.inner.read().ok()?;
        let idx = *g.by_id.get(identifier)?;
        g.titles.get(idx).cloned()
    }

    pub fn snapshot_read<R>(
        &self,
        explicit_file: Option<&str>,
        f: impl FnOnce(&CatalogSnapshot) -> R,
    ) -> R {
        self.ensure_loaded(explicit_file);
        let g = self.inner.read().unwrap_or_else(|e| e.into_inner());
        f(&g)
    }
}
fn compact_posting_map(
    raw: HashMap<InternedStr, Vec<u32>>,
) -> HashMap<InternedStr, Box<[u32]>> {
    raw.into_iter()
        .map(|(k, v)| (k, v.into_boxed_slice()))
        .collect()
}

fn build_snapshot(
    mut titles: Vec<CatalogTitle>,
    source: String,
    source_version: Option<String>,
) -> CatalogSnapshot {
    let mut interner = StringInterner::with_capacity(titles.len().min(32_768));
    let mut by_id: HashMap<InternedStr, usize> =
        HashMap::with_capacity(titles.len() + titles.len() / 20);
    let mut adaptations_by_original: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_author: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_genre: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_tag: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_platform: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_work_type: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_status: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut by_age: HashMap<InternedStr, Vec<u32>> = HashMap::new();
    let mut search_haystack_data = String::new();
    let mut search_haystack_offsets = Vec::with_capacity(titles.len() + 1);
    search_haystack_offsets.push(0);
    let mut seen_plat: Vec<&str> = Vec::with_capacity(8);

    for (idx, t) in titles.iter_mut().enumerate() {
        interner.intern_title(t);
        let idx_u32 = idx as u32;
        by_id.insert(t.id.clone(), idx);
        if t.slug != t.id {
            by_id.insert(t.slug.clone(), idx);
        }
        if let Some(orig) = t.adapted_from.as_ref() {
            adaptations_by_original.entry(orig.clone()).or_default().push(idx_u32);
        }
        if !t.author.is_empty() {
            by_author.entry(t.author.clone()).or_default().push(idx_u32);
        }
        if let Some(artist) = t.artist.as_ref() {
            if !artist.is_empty() && artist != &t.author {
                by_author.entry(artist.clone()).or_default().push(idx_u32);
            }
        }
        by_work_type.entry(t.work_type.clone()).or_default().push(idx_u32);
        by_status.entry(t.status.clone()).or_default().push(idx_u32);
        by_age.entry(t.age_rating.clone()).or_default().push(idx_u32);
        for g in &t.genres {
            by_genre.entry(g.clone()).or_default().push(idx_u32);
        }
        for tag in &t.tags {
            by_tag.entry(tag.clone()).or_default().push(idx_u32);
        }
        seen_plat.clear();
        for av in &t.availability {
            if !seen_plat.contains(&av.platform_id.as_str()) {
                seen_plat.push(av.platform_id.as_str());
                by_platform.entry(av.platform_id.clone()).or_default().push(idx_u32);
            }
        }
        search_haystack_data.push_str(&t.title.to_ascii_lowercase());
        search_haystack_data.push('\x1f');
        search_haystack_data.push_str(&t.author.to_ascii_lowercase());
        for g in &t.genres {
            search_haystack_data.push('\x1f');
            search_haystack_data.push_str(&g.to_ascii_lowercase());
        }
        for tag in &t.tags {
            search_haystack_data.push('\x1f');
            search_haystack_data.push_str(&tag.to_ascii_lowercase());
        }
        let end = u32::try_from(search_haystack_data.len()).expect("카탈로그 검색 색인 u32 범위 초과");
        search_haystack_offsets.push(end);
    }
    drop(interner);
    search_haystack_data.shrink_to_fit();
    let mut available_platforms: Vec<InternedStr> = by_platform.keys().cloned().collect();
    available_platforms.sort();
    let title_platform_masks = if available_platforms.len() <= 64 {
        let slot_map: HashMap<&str, u32> = available_platforms
            .iter()
            .enumerate()
            .map(|(i, p)| (p.as_str(), i as u32))
            .collect();
        titles
            .iter()
            .map(|t| {
                let mut mask = 0_u64;
                for av in &t.availability {
                    if let Some(&slot) = slot_map.get(av.platform_id.as_str()) {
                        mask |= 1_u64 << slot;
                    }
                }
                mask
            })
            .collect()
    } else {
        Vec::new()
    };
    let mut active_tags: Vec<(InternedStr, usize)> = by_tag
        .iter()
        .map(|(tag, idxs)| (tag.clone(), idxs.len()))
        .collect();
    active_tags.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let static_platform_coverage = Value::Object(
        by_platform
            .iter()
            .map(|(plat, idxs)| (plat.to_string(), json!(idxs.len())))
            .collect(),
    );
    let adaptations_by_original = compact_posting_map(adaptations_by_original);
    let by_author = compact_posting_map(by_author);
    let by_genre = compact_posting_map(by_genre);
    let by_tag = compact_posting_map(by_tag);
    let by_platform = compact_posting_map(by_platform);
    let by_work_type = compact_posting_map(by_work_type);
    let by_status = compact_posting_map(by_status);
    let by_age = compact_posting_map(by_age);

    let sort_indices = |sort_key: &str| -> Vec<usize> {
        let mut idxs: Vec<usize> = (0..titles.len()).collect();
        if sort_key == "title" {
            idxs.sort_by(|&a, &b| titles[a].title.cmp(&titles[b].title));
        } else {
            idxs.sort_by(|&a, &b| {
                title_score(&titles[b], sort_key)
                    .partial_cmp(&title_score(&titles[a], sort_key))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        idxs
    };
    let by_popular = sort_indices("popular");
    let by_rating = sort_indices("rating");
    let by_trending = sort_indices("trending");
    let by_newest = sort_indices("newest");
    let by_title = sort_indices("title");

    CatalogSnapshot {
        loaded: true,
        source,
        source_version,
        titles,
        by_id,
        adaptations_by_original,
        by_author,
        by_genre,
        by_tag,
        by_platform,
        by_work_type,
        by_status,
        by_age,
        title_platform_masks,
        active_tags,
        by_popular,
        by_rating,
        by_trending,
        by_newest,
        by_title,
        static_platform_coverage,
        available_platforms,
        search_haystack_data,
        search_haystack_offsets,
        generation: next_catalog_generation(),
        cached_home: PinnedCatalogSlot::new(),
        cached_explore_default: PinnedCatalogSlot::new(),
        cached_explore_queries: CatalogQueryCache::new(),
        cached_ranking_default: RwLock::new(None),
        cached_tags: RwLock::new(None),
        cached_titles_default: PinnedCatalogSlot::new(),
        cached_titles_queries: CatalogQueryCache::new(),
        cached_search_default: RwLock::new(None),
        cached_authors: RwLock::new(None),
        cached_calendar: RwLock::new(None),
        cached_insights: RwLock::new(None),
        cached_title_details: RwLock::new(HashMap::new()),
    }
}

fn resolve_catalog_path(explicit_file: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = explicit_file {
        let pb = PathBuf::from(p);
        return pb.exists().then_some(pb);
    }
    let candidates = [
        "data/catalog/catalog.json.gz",
        "data/catalog.json.gz",
        "catalog.json.gz",
    ];
    let mut dir = std::env::current_dir().ok()?;
    for _ in 0..8 {
        for rel in candidates {
            let cand = dir.join(rel);
            if cand.exists() {
                return Some(cand);
            }
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

fn parse_catalog_file<T: serde::de::DeserializeOwned>(path: &Path, is_gz: bool) -> Result<T, serde_json::Error> {
    let file = std::fs::File::open(path).map_err(serde_json::Error::io)?;
    if is_gz {
        let mut gz = GzipStreamReader::new(file);
        let value = serde_json::from_reader(std::io::BufReader::with_capacity(65_536, &mut gz))?;
        gz.verify_eof().map_err(serde_json::Error::io)?;
        Ok(value)
    } else {
        serde_json::from_reader(std::io::BufReader::new(file))
    }
}

fn load_catalog_from_disk(explicit_file: Option<&str>) -> Option<(Vec<CatalogTitle>, String, Option<String>)> {
    let path = resolve_catalog_path(explicit_file)?;
    let is_gz = Path::new(&path).extension().and_then(|s| s.to_str()) == Some("gz");
    match parse_catalog_file::<CatalogWrapper>(&path, is_gz) {
        Ok(w) => return Some((w.titles, "file-snapshot".into(), w.source_version)),
        Err(e) if e.is_io() => return None,
        Err(_) => {}
    }
    let titles = parse_catalog_file::<Vec<CatalogTitle>>(&path, is_gz).ok()?;
    Some((titles, "file-snapshot".into(), None))
}

pub fn platform_coverage(titles: &[&CatalogTitle]) -> Value {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    let mut seen: Vec<&str> = Vec::with_capacity(8);
    for t in titles {
        seen.clear();
        for av in &t.availability {
            if !seen.contains(&av.platform_id.as_str()) {
                seen.push(av.platform_id.as_str());
                *counts.entry(av.platform_id.as_str()).or_insert(0) += 1;
            }
        }
    }
    json!(counts)
}

/// 64비트 플랫폼 비트마스크 기반 무할당(0 `BTreeSet`) 플랫폼 집계.
pub fn platform_coverage_indexed(snap: &CatalogSnapshot, indices: &[usize]) -> Value {
    if snap.available_platforms.len() <= 64 && snap.title_platform_masks.len() == snap.titles.len() {
        let mut counts = [0_usize; 64];
        for &idx in indices {
            let mut mask = snap.title_platform_masks[idx];
            while mask != 0 {
                let bit = mask.trailing_zeros() as usize;
                counts[bit] += 1;
                mask &= mask - 1;
            }
        }
        let mut map = serde_json::Map::new();
        for (bit, plat) in snap.available_platforms.iter().enumerate() {
            if counts[bit] > 0 {
                map.insert(plat.to_string(), json!(counts[bit]));
            }
        }
        return Value::Object(map);
    }
    let refs: Vec<&CatalogTitle> = indices.iter().map(|&i| &snap.titles[i]).collect();
    platform_coverage(&refs)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_title(id: &str, title: &str, views: f64, rating: f64, year: u32) -> CatalogTitle {
        CatalogTitle {
            id: id.into(),
            slug: id.into(),
            work_type: "webtoon".into(),
            title: title.into(),
            author: "작가A".into(),
            artist: None,
            genres: vec!["로맨스".into()],
            tags: vec!["회귀".into(), "사이다".into()],
            synopsis: "줄거리".into(),
            cover: None,
            cover_image: None,
            status: "ongoing".into(),
            age_rating: "all".into(),
            release_year: year,
            update_days: vec!["월".into()],
            availability: vec![AvailabilityEntry {
                platform_id: "naver".into(),
                pricing: "wait-free".into(),
                is_original: Some(true),
                url: None,
            }],
            stats: TitleStats {
                views,
                rating_avg: rating,
                rating_count: 200.0,
                trending_score: views * 0.5,
                ..TitleStats::default()
            },
            featured: true,
            adapted_from: None,
            total_episodes: None,
        }
    }

    #[test]
    fn snapshot_preindexes_orders_coverage_and_serves_cached_gzip_and_304() {
        let store = CatalogStore::new();
        store.seed_for_test(vec![
            sample_title("t1", "Beta", 100.0, 4.9, 2023),
            sample_title("t2", "Alpha", 500.0, 4.1, 2025),
            sample_title("t3", "Gamma", 250.0, 4.6, 2024),
        ]);
        store.snapshot_read(None, |snap| {
            assert_eq!(snap.by_popular, vec![1, 2, 0]);
            assert_eq!(snap.by_rating, vec![0, 2, 1]);
            assert_eq!(snap.by_newest, vec![1, 2, 0]);
            assert_eq!(snap.by_title, vec![1, 0, 2]);
            assert_eq!(snap.available_platforms, vec![InternedStr::new("naver")]);
            assert_eq!(snap.static_platform_coverage["naver"], json!(3));
            assert!(snap.search_haystack(1).contains("alpha"));
            assert!(!snap.search_haystack(0).contains("alpha"));
            assert_eq!(snap.search_haystack(999), "");
            assert_eq!(snap.active_tags.len(), 2);
            assert_eq!(snap.active_tags[0].1, 3);
        });

        let pair_json = json!({"id":"p1","slug":"p1","type":"webtoon","title":"표지","cover":["oklch(0.45 0.14 35)","oklch(0.28 0.1 75)"]});
        let pair_title: CatalogTitle = serde_json::from_value(pair_json.clone()).unwrap();
        assert!(matches!(pair_title.cover, Some(TitleCover::Pair(_))));
        let ser_pair = serde_json::to_value(&pair_title).unwrap();
        assert_eq!(ser_pair["cover"], pair_json["cover"]);

        let raw_json = json!({"id":"p2","slug":"p2","type":"webtoon","title":"원본","cover":{"url":"https://example.invalid/c.png"}});
        let raw_title: CatalogTitle = serde_json::from_value(raw_json.clone()).unwrap();
        assert!(matches!(raw_title.cover, Some(TitleCover::Raw(_))));
        assert_eq!(serde_json::to_value(&raw_title).unwrap()["cover"], raw_json["cover"]);

        let raw = serde_json::to_vec(&json!({
            "items": (0..40).map(|i| json!({"id": format!("t-{i}"), "title": "웹툰 캐시 페이로드 테스트"})).collect::<Vec<_>>()
        }))
        .unwrap();
        let cached = CachedCatalogPayload::from_json_bytes(raw.clone());
        assert!(!cached.gzip.is_empty());
        assert!(cached.gzip.len() < cached.json.len());
        assert_eq!(inflate_gzip(&cached.gzip).unwrap(), raw);
        assert!(cached.etag.starts_with("W/\""));
        assert!(etag_matches(&cached.etag, &cached.etag));
        assert!(etag_matches(
            cached.etag.strip_prefix("W/").unwrap(),
            &cached.etag
        ));
        assert!(etag_matches("*", &cached.etag));

        let make_req = |headers: Vec<(String, String)>| HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/home".into(),
            path: "/api/home".into(),
            normalized_lower_path: "/api/home".into(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers,
            body: Bytes::new(),
        };
        let gz_res = serve_cached_catalog_payload(
            &make_req(vec![("accept-encoding".into(), "gzip".into())]),
            &cached,
            true,
        );
        assert_eq!(gz_res.status, 200);
        assert!(gz_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));

        let mut head_req = make_req(vec![("accept-encoding".into(), "gzip".into())]);
        head_req.method = HttpMethod::Head;
        let head_res = serve_cached_catalog_payload(&head_req, &cached, true);
        assert_eq!(head_res.status, 200);
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == &cached.etag));

        let not_mod = serve_cached_catalog_payload(
            &make_req(vec![("if-none-match".into(), cached.etag.clone())]),
            &cached,
            true,
        );
        assert_eq!(not_mod.status, 304);
        assert!(matches!(not_mod.body, ResponseBody::Bytes(ref b) if b.is_empty()));
    }
}
