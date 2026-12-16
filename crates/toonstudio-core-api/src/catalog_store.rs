//! 지연 적재형 카탈로그 저장소 (`CatalogStore`) — 유휴 RSS `<40MB` 유지를 위해 첫 조회 시 1회 적재.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use crate::gzip_inflate::inflate_gzip;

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
    pub platform_id: String,
    pub pricing: String,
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
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTitle {
    pub id: String,
    pub slug: String,
    #[serde(rename = "type")]
    pub work_type: String,
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub artist: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub synopsis: String,
    #[serde(default)]
    pub cover: Option<Value>,
    #[serde(default)]
    pub cover_image: Option<String>,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default = "default_age")]
    pub age_rating: String,
    #[serde(default)]
    pub release_year: u32,
    #[serde(default)]
    pub update_days: Vec<String>,
    #[serde(default)]
    pub availability: Vec<AvailabilityEntry>,
    #[serde(default)]
    pub stats: TitleStats,
    #[serde(default)]
    pub featured: bool,
    #[serde(default)]
    pub adapted_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_episodes: Option<u32>,
}

fn default_status() -> String {
    "ongoing".into()
}
fn default_age() -> String {
    "all".into()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogWrapper {
    titles: Vec<CatalogTitle>,
    #[serde(default)]
    source_version: Option<String>,
}
#[derive(Debug, Default)]
pub struct CatalogSnapshot {
    pub loaded: bool,
    pub source: String,
    pub source_version: Option<String>,
    pub titles: Vec<CatalogTitle>,
    pub by_id: HashMap<String, usize>,
    pub active_tags: Vec<(String, usize)>,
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
fn build_snapshot(
    titles: Vec<CatalogTitle>,
    source: String,
    source_version: Option<String>,
) -> CatalogSnapshot {
    let mut by_id = HashMap::with_capacity(titles.len() * 2);
    let mut tag_counts: HashMap<String, usize> = HashMap::new();
    for (idx, t) in titles.iter().enumerate() {
        by_id.insert(t.id.clone(), idx);
        if t.slug != t.id {
            by_id.insert(t.slug.clone(), idx);
        }
        for tag in &t.tags {
            *tag_counts.entry(tag.clone()).or_insert(0) += 1;
        }
    }
    let mut active_tags: Vec<(String, usize)> = tag_counts.into_iter().collect();
    active_tags.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    CatalogSnapshot {
        loaded: true,
        source,
        source_version,
        titles,
        by_id,
        active_tags,
    }
}

fn resolve_catalog_path(explicit_file: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = explicit_file {
        let pb = PathBuf::from(p);
        return pb.exists().then_some(pb);
    }
    let candidates = [
        "apps/api/data/catalog.json.gz",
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

fn load_catalog_from_disk(
    explicit_file: Option<&str>,
) -> Option<(Vec<CatalogTitle>, String, Option<String>)> {
    let path = resolve_catalog_path(explicit_file)?;
    let raw = std::fs::read(&path).ok()?;
    let is_gz = Path::new(&path).extension().and_then(|s| s.to_str()) == Some("gz");
    let json_bytes = if is_gz { inflate_gzip(&raw).ok()? } else { raw };
    if let Ok(wrapper) = serde_json::from_slice::<CatalogWrapper>(&json_bytes) {
        return Some((
            wrapper.titles,
            "file-snapshot".into(),
            wrapper.source_version,
        ));
    }
    if let Ok(titles) = serde_json::from_slice::<Vec<CatalogTitle>>(&json_bytes) {
        return Some((titles, "file-snapshot".into(), None));
    }
    None
}

pub fn platform_coverage(titles: &[&CatalogTitle]) -> Value {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for t in titles {
        let mut seen = std::collections::BTreeSet::new();
        for av in &t.availability {
            if seen.insert(av.platform_id.as_str()) {
                *counts.entry(av.platform_id.as_str()).or_insert(0) += 1;
            }
        }
    }
    json!(counts)
}
