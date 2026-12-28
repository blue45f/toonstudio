#![forbid(unsafe_code)]
//! 공개 카탈로그 응답(`/api/titles`, `/api/home`, `/api/explore`)용 제한형 사전 직렬화 캐시.
//!
//! - 엔트리 수(`MAX_ENTRIES = 64`), 단일 페이로드(`MAX_VALUE_BYTES`), 총 바이트(`MAX_TOTAL_BYTES`),
//!   정규화 쿼리 길이(`MAX_QUERY_LEN = 128`)를 모두 제한해 공격성 쿼리·메모리 팽창을 막는다.
//! - 비로그인 공개 `200` 응답만 저장하며, `private`/`no-store`/뷰어 요청·검색(`q`)·임의 `ids`·
//!   미지원/중복/초과 길이 쿼리는 캐시를 우회한다.
//! - `CatalogSnapshot` 세대(`generation`) 및 `CATALOG_PUBLIC_CACHE_SECONDS` TTL과 동일하게 무효화된다.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::RwLock;
use std::time::{Duration, Instant};

use crate::catalog_store::{serve_cached_catalog_payload_with_ttl, CachedCatalogPayload};
use crate::http_types::{HttpRequest, HttpResponse};

pub const MAX_ENTRIES: usize = 64;
pub const MAX_QUERY_LEN: usize = 128;
pub const MAX_VALUE_BYTES: usize = 1024 * 1024;
pub const MAX_TOTAL_BYTES: usize = 8 * 1024 * 1024;
const MAX_EXPLORE_CACHEABLE_SHOW: usize = 400;

static NEXT_CATALOG_GENERATION: AtomicU64 = AtomicU64::new(1);

pub fn next_catalog_generation() -> u64 {
    NEXT_CATALOG_GENERATION.fetch_add(1, Ordering::Relaxed)
}

#[derive(Debug)]
struct CachedEntry {
    generation: u64,
    inserted_at: Instant,
    last_used: AtomicU64,
    bytes: usize,
    payload: CachedCatalogPayload,
}

#[derive(Debug, Default)]
struct QueryCacheInner {
    entries: HashMap<String, CachedEntry>,
    total_bytes: usize,
}

#[derive(Debug)]
pub struct CatalogQueryCache {
    max_entries: usize,
    max_value_bytes: usize,
    max_total_bytes: usize,
    inner: RwLock<QueryCacheInner>,
    access_seq: AtomicU64,
    hits: AtomicUsize,
    misses: AtomicUsize,
    evictions: AtomicUsize,
}

impl Default for CatalogQueryCache {
    fn default() -> Self {
        Self::new()
    }
}

impl CatalogQueryCache {
    pub fn new() -> Self {
        Self::with_limits(MAX_ENTRIES, MAX_VALUE_BYTES, MAX_TOTAL_BYTES)
    }

    pub fn with_limits(max_entries: usize, max_value_bytes: usize, max_total_bytes: usize) -> Self {
        Self {
            max_entries,
            max_value_bytes,
            max_total_bytes,
            inner: RwLock::new(QueryCacheInner::default()),
            access_seq: AtomicU64::new(1),
            hits: AtomicUsize::new(0),
            misses: AtomicUsize::new(0),
            evictions: AtomicUsize::new(0),
        }
    }

    pub fn len(&self) -> usize {
        self.inner.read().map(|g| g.entries.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn total_bytes(&self) -> usize {
        self.inner.read().map(|g| g.total_bytes).unwrap_or(0)
    }

    pub fn hits(&self) -> usize {
        self.hits.load(Ordering::Relaxed)
    }

    pub fn misses(&self) -> usize {
        self.misses.load(Ordering::Relaxed)
    }

    pub fn evictions(&self) -> usize {
        self.evictions.load(Ordering::Relaxed)
    }

    pub fn get_at(
        &self,
        key: &str,
        generation: u64,
        now: Instant,
        ttl: Duration,
    ) -> Option<CachedCatalogPayload> {
        if ttl.is_zero() || key.len() > MAX_QUERY_LEN {
            return None;
        }
        let guard = self.inner.read().ok()?;
        let Some(entry) = guard.entries.get(key) else {
            self.misses.fetch_add(1, Ordering::Relaxed);
            return None;
        };
        if entry.generation != generation || now.saturating_duration_since(entry.inserted_at) >= ttl
        {
            self.misses.fetch_add(1, Ordering::Relaxed);
            return None;
        }
        let seq = self.access_seq.fetch_add(1, Ordering::Relaxed);
        entry.last_used.store(seq, Ordering::Relaxed);
        self.hits.fetch_add(1, Ordering::Relaxed);
        Some(entry.payload.clone())
    }

    pub fn insert_at(
        &self,
        key: String,
        generation: u64,
        payload: CachedCatalogPayload,
        now: Instant,
        ttl: Duration,
    ) -> bool {
        if ttl.is_zero() || self.max_entries == 0 || key.len() > MAX_QUERY_LEN {
            return false;
        }
        let payload_bytes = payload_byte_len(&payload);
        let entry_bytes = payload_bytes.saturating_add(key.len());
        if payload_bytes > self.max_value_bytes || entry_bytes > self.max_total_bytes {
            return false;
        }
        let Ok(mut guard) = self.inner.write() else {
            return false;
        };

        let stale_keys: Vec<String> = guard
            .entries
            .iter()
            .filter(|(_, e)| {
                e.generation != generation || now.saturating_duration_since(e.inserted_at) >= ttl
            })
            .map(|(k, _)| k.clone())
            .collect();
        for stale in stale_keys {
            if let Some(removed) = guard.entries.remove(&stale) {
                guard.total_bytes = guard.total_bytes.saturating_sub(removed.bytes);
                self.evictions.fetch_add(1, Ordering::Relaxed);
            }
        }

        if let Some(existing) = guard.entries.remove(&key) {
            guard.total_bytes = guard.total_bytes.saturating_sub(existing.bytes);
        }

        while guard.entries.len() >= self.max_entries
            || guard.total_bytes.saturating_add(entry_bytes) > self.max_total_bytes
        {
            let Some(victim_key) = guard
                .entries
                .iter()
                .min_by_key(|(_, e)| e.last_used.load(Ordering::Relaxed))
                .map(|(k, _)| k.clone())
            else {
                break;
            };
            if let Some(removed) = guard.entries.remove(&victim_key) {
                guard.total_bytes = guard.total_bytes.saturating_sub(removed.bytes);
                self.evictions.fetch_add(1, Ordering::Relaxed);
            }
        }

        let seq = self.access_seq.fetch_add(1, Ordering::Relaxed);
        guard.total_bytes = guard.total_bytes.saturating_add(entry_bytes);
        guard.entries.insert(
            key,
            CachedEntry {
                generation,
                inserted_at: now,
                last_used: AtomicU64::new(seq),
                bytes: entry_bytes,
                payload,
            },
        );
        true
    }
}

#[derive(Debug)]
struct PinnedEntry<K> {
    key: K,
    generation: u64,
    inserted_at: Instant,
    payload: CachedCatalogPayload,
}

#[derive(Debug)]
pub struct PinnedCatalogSlot<K> {
    inner: RwLock<Option<PinnedEntry<K>>>,
    hits: AtomicUsize,
    misses: AtomicUsize,
}

impl<K> Default for PinnedCatalogSlot<K> {
    fn default() -> Self {
        Self::new()
    }
}

impl<K> PinnedCatalogSlot<K> {
    pub fn new() -> Self {
        Self {
            inner: RwLock::new(None),
            hits: AtomicUsize::new(0),
            misses: AtomicUsize::new(0),
        }
    }
}

impl<K: PartialEq> PinnedCatalogSlot<K> {
    pub fn is_empty(&self) -> bool {
        self.inner.read().map(|g| g.is_none()).unwrap_or(true)
    }

    pub fn hits(&self) -> usize {
        self.hits.load(Ordering::Relaxed)
    }

    pub fn misses(&self) -> usize {
        self.misses.load(Ordering::Relaxed)
    }

    pub fn get_at(
        &self,
        key: &K,
        generation: u64,
        now: Instant,
        ttl: Duration,
    ) -> Option<CachedCatalogPayload> {
        if ttl.is_zero() {
            return None;
        }
        let guard = self.inner.read().ok()?;
        let Some(ref entry) = *guard else {
            self.misses.fetch_add(1, Ordering::Relaxed);
            return None;
        };
        if &entry.key != key
            || entry.generation != generation
            || now.saturating_duration_since(entry.inserted_at) >= ttl
        {
            self.misses.fetch_add(1, Ordering::Relaxed);
            return None;
        }
        self.hits.fetch_add(1, Ordering::Relaxed);
        Some(entry.payload.clone())
    }

    pub fn insert_at(
        &self,
        key: K,
        generation: u64,
        payload: CachedCatalogPayload,
        now: Instant,
        ttl: Duration,
    ) -> bool {
        if ttl.is_zero() {
            return false;
        }
        let Ok(mut guard) = self.inner.write() else {
            return false;
        };
        *guard = Some(PinnedEntry {
            key,
            generation,
            inserted_at: now,
            payload,
        });
        true
    }
}

fn payload_byte_len(payload: &CachedCatalogPayload) -> usize {
    payload
        .json
        .len()
        .saturating_add(payload.gzip.len())
        .saturating_add(payload.etag.len())
}

pub fn is_public_cacheable_response(res: &HttpResponse) -> bool {
    if res.status != 200 {
        return false;
    }
    let mut saw_public = false;
    for (k, v) in &res.headers {
        if k.eq_ignore_ascii_case("cache-control") {
            let lower = v.to_ascii_lowercase();
            if lower.contains("no-store") || lower.contains("private") {
                return false;
            }
            if lower.contains("public") {
                saw_public = true;
            }
        }
    }
    saw_public
}

#[allow(clippy::too_many_arguments)]
pub fn serve_or_build_catalog_query(
    req: &HttpRequest,
    has_titles: bool,
    viewer_present: bool,
    generation: u64,
    ttl_secs: u32,
    canonical_key: Option<String>,
    default_slot: &PinnedCatalogSlot<()>,
    query_cache: &CatalogQueryCache,
    build_json: impl FnOnce() -> Vec<u8>,
) -> HttpResponse {
    let cacheable = !viewer_present
        && has_titles
        && ttl_secs > 0
        && !crate::routes::native_dispatch::has_sensitive_auth_headers(req);
    let ttl = Duration::from_secs(u64::from(ttl_secs));
    let now = Instant::now();

    if cacheable {
        if let Some(ref key) = canonical_key {
            let hit = if key.is_empty() {
                default_slot.get_at(&(), generation, now, ttl)
            } else {
                query_cache.get_at(key, generation, now, ttl)
            };
            if let Some(payload) = hit {
                return serve_cached_catalog_payload_with_ttl(req, &payload, has_titles, ttl_secs);
            }
        }
    }

    let bytes = build_json();
    if cacheable {
        if let Some(key) = canonical_key {
            if key.is_empty() || bytes.len() <= query_cache.max_value_bytes {
                let payload = CachedCatalogPayload::from_json_bytes(bytes);
                let res =
                    serve_cached_catalog_payload_with_ttl(req, &payload, has_titles, ttl_secs);
                if is_public_cacheable_response(&res) {
                    if key.is_empty() {
                        default_slot.insert_at((), generation, payload, now, ttl);
                    } else {
                        query_cache.insert_at(key, generation, payload, now, ttl);
                    }
                }
                return res;
            }
        }
    }

    let mut res = HttpResponse::text(200, "application/json; charset=utf-8", bytes);
    crate::catalog_episodes::apply_catalog_public_cache_headers_with_ttl(
        req,
        &mut res,
        has_titles,
        if viewer_present { 0 } else { ttl_secs },
    );
    res
}

fn is_valid_sort(s: &str) -> bool {
    matches!(
        s,
        "popular" | "rating" | "trending" | "bookmarks" | "completion" | "newest" | "title"
    )
}

fn parse_ascii_usize(s: &str) -> Option<usize> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<usize>().ok()
}

fn parse_ascii_u32(s: &str) -> Option<u32> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u32>().ok()
}

fn normalize_csv_param(raw: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for piece in raw.split(',') {
        let trimmed = piece.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed
            .bytes()
            .any(|b| b == b'&' || b == b'=' || b < 0x20 || b == 0x7f)
        {
            return None;
        }
        parts.push(trimmed);
    }
    if parts.is_empty() {
        return Some(String::new());
    }
    parts.sort_unstable();
    parts.dedup();
    Some(parts.join(","))
}

fn format_canonical_pairs(mut pairs: Vec<(&'static str, String)>) -> Option<String> {
    pairs.sort_unstable_by(|a, b| a.0.cmp(b.0));
    let mut out = String::new();
    for (idx, (k, v)) in pairs.into_iter().enumerate() {
        if idx > 0 {
            out.push('&');
        }
        out.push_str(k);
        out.push('=');
        out.push_str(&v);
        if out.len() > MAX_QUERY_LEN {
            return None;
        }
    }
    Some(out)
}

/// `/api/titles` 캐시 허용 쿼리 정규화 (`sort`, `limit`만 허용; `q`, `ids`, 미지원/중복/초과 길이는 우회).
pub fn canonicalize_titles_query(req: &HttpRequest) -> Option<String> {
    if req.raw_query.len() > MAX_QUERY_LEN {
        return None;
    }
    if req.query.is_empty() {
        return Some(String::new());
    }
    let mut pairs = Vec::with_capacity(req.query.len());
    for (k, vals) in &req.query {
        if vals.len() != 1 {
            return None;
        }
        let v = vals[0].as_str();
        match k.as_str() {
            "sort" => {
                if !is_valid_sort(v) {
                    return None;
                }
                pairs.push(("sort", v.to_string()));
            }
            "limit" => {
                let n = parse_ascii_usize(v)?;
                pairs.push(("limit", n.clamp(1, 200).to_string()));
            }
            _ => return None,
        }
    }
    format_canonical_pairs(pairs)
}

/// `/api/home` 캐시 허용 쿼리 정규화 (쿼리 파라미터 미지원 -> 빈 쿼리만 캐시).
pub fn canonicalize_home_query(req: &HttpRequest) -> Option<String> {
    if req.raw_query.len() > MAX_QUERY_LEN || !req.query.is_empty() {
        return None;
    }
    Some(String::new())
}

/// `/api/explore` 캐시 허용 쿼리 정규화 (`sort`, `show`, 필터 CSV/수치/불리언만 허용; 중복·별칭 충돌·검색·초과 길이는 우회).
pub fn canonicalize_explore_query(req: &HttpRequest) -> Option<String> {
    if req.raw_query.len() > MAX_QUERY_LEN {
        return None;
    }
    if req.query.is_empty() {
        return Some(String::new());
    }
    if (req.query.contains_key("types") && req.query.contains_key("type"))
        || (req.query.contains_key("genres") && req.query.contains_key("genre"))
        || (req.query.contains_key("tags") && req.query.contains_key("tag"))
    {
        return None;
    }
    let mut pairs = Vec::with_capacity(req.query.len());
    for (k, vals) in &req.query {
        if vals.len() != 1 {
            return None;
        }
        let v = vals[0].as_str();
        match k.as_str() {
            "sort" => {
                if !is_valid_sort(v) {
                    return None;
                }
                pairs.push(("sort", v.to_string()));
            }
            "show" => {
                let n = parse_ascii_usize(v)?;
                if n > MAX_EXPLORE_CACHEABLE_SHOW {
                    return None;
                }
                pairs.push(("show", n.max(40).to_string()));
            }
            "types" | "type" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("types", norm));
                }
            }
            "genres" | "genre" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("genres", norm));
                }
            }
            "tags" | "tag" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("tags", norm));
                }
            }
            "status" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("status", norm));
                }
            }
            "platforms" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("platforms", norm));
                }
            }
            "ages" => {
                let norm = normalize_csv_param(v)?;
                if !norm.is_empty() {
                    pairs.push(("ages", norm));
                }
            }
            "minRating" => {
                let parsed = v.parse::<f64>().ok()?;
                if !parsed.is_finite() || !(0.0..=5.0).contains(&parsed) {
                    return None;
                }
                let normalized = if parsed == 0.0 { 0.0 } else { parsed };
                pairs.push(("minRating", normalized.to_string()));
            }
            "yearMin" => pairs.push(("yearMin", parse_ascii_u32(v)?.to_string())),
            "yearMax" => pairs.push(("yearMax", parse_ascii_u32(v)?.to_string())),
            "freeOnly" => {
                if v != "true" && v != "false" {
                    return None;
                }
                pairs.push(("freeOnly", v.to_string()));
            }
            "adaptedOnly" => {
                if v != "true" && v != "false" {
                    return None;
                }
                pairs.push(("adaptedOnly", v.to_string()));
            }
            _ => return None,
        }
    }
    format_canonical_pairs(pairs)
}

#[cfg(test)]
#[path = "catalog_query_cache_tests.rs"]
mod tests;
