#![forbid(unsafe_code)]
//! 카탈로그 스냅샷 적재 및 역색인 생성 보조 모듈 (`catalog_store` 전용).

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use super::{title_score, CatalogSnapshot, CatalogTitle, InternedStr};
use crate::catalog_intern::StringInterner;
use crate::catalog_query_cache::{next_catalog_generation, CatalogQueryCache, PinnedCatalogSlot};
use crate::gzip_inflate::GzipStreamReader;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogWrapper {
    titles: Vec<CatalogTitle>,
    #[serde(default)]
    source_version: Option<String>,
}

fn compact_posting_map(
    raw: HashMap<InternedStr, Vec<u32>>,
) -> HashMap<InternedStr, Box<[u32]>> {
    raw.into_iter()
        .map(|(k, v)| (k, v.into_boxed_slice()))
        .collect()
}

pub(super) fn build_snapshot(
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

pub(super) fn load_catalog_from_disk(explicit_file: Option<&str>) -> Option<(Vec<CatalogTitle>, String, Option<String>)> {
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
