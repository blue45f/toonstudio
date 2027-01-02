#![forbid(unsafe_code)]
//! 지연 적재형 카탈로그 저장소 (`CatalogStore`) — 유휴 RSS `<40MB` 유지를 위해 첫 조회 시 1회 적재.

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::RwLock;

use crate::catalog_episodes::{
    apply_catalog_public_cache_headers_with_ttl, resolve_catalog_public_cache_ttl_secs,
};
pub use crate::catalog_intern::InternedStr;
use crate::catalog_query_cache::{CatalogQueryCache, PinnedCatalogSlot};
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::production_collaboration::gzip_response::{
    accepts_gzip, gzip_compress, MIN_GZIP_BYTES,
};

#[path = "catalog_store_snapshot.rs"]
mod snapshot;
use self::snapshot::{build_snapshot, load_catalog_from_disk};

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
#[path = "catalog_store_tests.rs"]
mod tests;
