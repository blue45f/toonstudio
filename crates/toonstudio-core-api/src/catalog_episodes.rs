#![forbid(unsafe_code)]
//! 지연 적재형 회차 데이터(`title-episodes.json`) 로더 및 공개 카탈로그 캐시 헤더 정책.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use crate::catalog_store::CatalogTitle;
use crate::gzip_inflate::inflate_gzip;
use crate::http_types::{HttpRequest, HttpResponse};

const EPISODE_CANDIDATE_FILES: [&str; 6] = [
    "data/catalog/title-episodes.json",
    "data/catalog/title-episodes.json.gz",
    "data/title-episodes.json",
    "data/title-episodes.json.gz",
    "title-episodes.json",
    "title-episodes.json.gz",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleEpisodeItem {
    pub number: u32,
    pub title: String,
    pub published_at: String,
    pub thumbnail_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub likes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

#[derive(Debug, Clone)]
pub struct TitleEpisodeEntry {
    pub episodes: Vec<TitleEpisodeItem>,
    pub total_episodes: Option<u32>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
enum EpisodesSource {
    DefaultSearch,
    Env(String),
    Explicit(String),
}

#[derive(Default)]
struct CachedEpisodes {
    source: Option<EpisodesSource>,
    entries: HashMap<String, TitleEpisodeEntry>,
}

#[derive(Default)]
pub struct TitleEpisodesStore {
    inner: RwLock<CachedEpisodes>,
}

impl TitleEpisodesStore {
    pub fn lookup(&self, explicit_file: Option<&str>, title_id: &str) -> Option<TitleEpisodeEntry> {
        let env_val = if explicit_file.map(str::trim).is_some_and(|s| !s.is_empty()) {
            None
        } else {
            std::env::var("WEBDEX_EPISODES_FILE").ok()
        };
        self.lookup_with(
            explicit_file,
            title_id,
            env_val.as_deref(),
            resolve_default_episodes_path,
        )
    }

    fn lookup_with(
        &self,
        explicit_file: Option<&str>,
        title_id: &str,
        env_override: Option<&str>,
        resolve_default: impl FnOnce() -> Option<PathBuf>,
    ) -> Option<TitleEpisodeEntry> {
        let source = resolve_episodes_source(explicit_file, env_override);
        if let Ok(g) = self.inner.read() {
            if g.source.as_ref() == Some(&source) {
                return g.entries.get(title_id).cloned();
            }
        }
        let mut g = self.inner.write().ok()?;
        if g.source.as_ref() != Some(&source) {
            let target = resolve_path_for_source(&source, resolve_default);
            let entries = target
                .as_deref()
                .and_then(load_episodes_file)
                .unwrap_or_default();
            g.source = Some(source);
            g.entries = entries;
        }
        g.entries.get(title_id).cloned()
    }
}

pub fn attach_title_episodes(
    store: &TitleEpisodesStore,
    explicit_file: Option<&str>,
    title: &mut CatalogTitle,
) -> Option<Vec<TitleEpisodeItem>> {
    let entry = store.lookup(explicit_file, &title.id)?;
    if let Some(ep_total) = entry.total_episodes {
        let merged = title.total_episodes.unwrap_or(0).max(ep_total);
        if merged > 0 {
            title.total_episodes = Some(merged);
        }
    }
    Some(entry.episodes)
}

fn resolve_episodes_source(
    explicit_file: Option<&str>,
    env_override: Option<&str>,
) -> EpisodesSource {
    if let Some(raw) = explicit_file.map(str::trim).filter(|s| !s.is_empty()) {
        return EpisodesSource::Explicit(raw.to_string());
    }
    if let Some(raw) = env_override.map(str::trim).filter(|s| !s.is_empty()) {
        return EpisodesSource::Env(raw.to_string());
    }
    EpisodesSource::DefaultSearch
}

fn resolve_default_episodes_path() -> Option<PathBuf> {
    let mut dir = std::env::current_dir().ok()?;
    for _ in 0..8 {
        for rel in EPISODE_CANDIDATE_FILES {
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

fn resolve_path_for_source(
    source: &EpisodesSource,
    resolve_default: impl FnOnce() -> Option<PathBuf>,
) -> Option<PathBuf> {
    match source {
        EpisodesSource::Explicit(raw) | EpisodesSource::Env(raw) => {
            let pb = PathBuf::from(raw);
            pb.exists().then_some(pb)
        }
        EpisodesSource::DefaultSearch => resolve_default(),
    }
}

fn load_episodes_file(path: &Path) -> Option<HashMap<String, TitleEpisodeEntry>> {
    let raw = std::fs::read(path).ok()?;
    let is_gz = path.extension().and_then(|s| s.to_str()) == Some("gz");
    let bytes = if is_gz { inflate_gzip(&raw).ok()? } else { raw };
    parse_episodes_json(&bytes)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEpisode {
    number: Option<f64>,
    title: Option<String>,
    published_at: Option<String>,
    thumbnail_url: Option<String>,
    likes: Option<f64>,
    status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTitleEntry {
    #[serde(default)]
    episodes: Vec<RawEpisode>,
    total_episodes: Option<f64>,
}

fn validate_episode(raw: RawEpisode) -> Option<TitleEpisodeItem> {
    let num_f = raw.number?;
    if !num_f.is_finite() || num_f.fract() != 0.0 || num_f < 1.0 || num_f > f64::from(u32::MAX) {
        return None;
    }
    let title = raw.title?.trim().to_string();
    let published_at = raw.published_at?.trim().to_string();
    let thumbnail_url = raw.thumbnail_url?.trim().to_string();
    if title.is_empty() || published_at.is_empty() || thumbnail_url.is_empty() {
        return None;
    }
    let likes = raw
        .likes
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| v.round() as u64);
    let status = match raw.status.as_deref().map(str::trim) {
        Some("published") => Some("published".to_string()),
        Some("scheduled") => Some("scheduled".to_string()),
        _ => None,
    };
    Some(TitleEpisodeItem {
        number: num_f as u32,
        title,
        published_at,
        thumbnail_url,
        likes,
        status,
    })
}
pub fn parse_episodes_json(bytes: &[u8]) -> Option<HashMap<String, TitleEpisodeEntry>> {
    let val: Value = serde_json::from_slice(bytes).ok()?;
    let map_obj = val
        .get("titles")
        .and_then(Value::as_object)
        .or_else(|| val.as_object())?;
    let mut out = HashMap::new();
    for (title_id, entry_val) in map_obj {
        let Ok(raw_entry) = serde_json::from_value::<RawTitleEntry>(entry_val.clone()) else {
            continue;
        };
        let mut episodes: Vec<TitleEpisodeItem> = raw_entry
            .episodes
            .into_iter()
            .filter_map(validate_episode)
            .collect();
        if episodes.is_empty() {
            continue;
        }
        episodes.sort_by_key(|ep| ep.number);
        let total_episodes = raw_entry
            .total_episodes
            .filter(|n| n.is_finite() && n.fract() == 0.0 && *n >= 1.0 && *n <= f64::from(u32::MAX))
            .map(|n| n as u32);
        out.insert(
            title_id.clone(),
            TitleEpisodeEntry {
                episodes,
                total_episodes,
            },
        );
    }
    Some(out)
}
const CATALOG_PUBLIC_VARY: &str = "Accept-Encoding, Authorization, Cookie, X-User-Id";

pub fn apply_catalog_public_cache_headers(
    req: &HttpRequest,
    res: &mut HttpResponse,
    has_catalog_titles: bool,
) {
    apply_catalog_public_cache_headers_with_env(req, res, has_catalog_titles, &|k| {
        std::env::var(k).ok()
    });
}

pub fn resolve_catalog_public_cache_ttl_secs() -> u32 {
    resolve_catalog_public_cache_ttl_secs_with_env(&|k| std::env::var(k).ok())
}

pub fn resolve_catalog_public_cache_ttl_secs_with_env(env: &dyn Fn(&str) -> Option<String>) -> u32 {
    let kmas_merge_on_access = env("KMAS_PRV_KEY")
        .as_deref()
        .map(str::trim)
        .is_some_and(|v| !v.is_empty())
        && env("KMAS_MERGE_ON_ACCESS").as_deref().map(str::trim) != Some("0");
    if kmas_merge_on_access {
        0
    } else {
        env("CATALOG_PUBLIC_CACHE_SECONDS")
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(30)
            .clamp(0, 300)
    }
}

pub fn apply_catalog_public_cache_headers_with_ttl(
    req: &HttpRequest,
    res: &mut HttpResponse,
    has_catalog_titles: bool,
    ttl: u32,
) {
    let ttl = ttl.clamp(0, 300);
    if crate::routes::native_dispatch::has_sensitive_auth_headers(req)
        || !has_catalog_titles
        || ttl == 0
    {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
        res.set_header("Vary", CATALOG_PUBLIC_VARY);
        return;
    }
    let s_max = (ttl * 4).min(300);
    res.set_header(
        "Cache-Control",
        &format!(
            "public, max-age={ttl}, s-maxage={s_max}, stale-while-revalidate=600, stale-if-error=86400"
        ),
    );
    res.set_header("Vary", CATALOG_PUBLIC_VARY);
}

pub fn apply_catalog_public_cache_headers_with_env(
    req: &HttpRequest,
    res: &mut HttpResponse,
    has_catalog_titles: bool,
    env: &dyn Fn(&str) -> Option<String>,
) {
    let ttl = resolve_catalog_public_cache_ttl_secs_with_env(env);
    apply_catalog_public_cache_headers_with_ttl(req, res, has_catalog_titles, ttl);
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use serde_json::json;

    #[test]
    fn parses_filters_sorts_episodes_and_merges_total_episodes() {
        let raw = serde_json::to_vec(&json!({
            "t1": {
                "totalEpisodes": 120,
                "episodes": [
                    { "number": 2, "title": "2화", "publishedAt": "2026-01-02", "thumbnailUrl": "/api/cover?u=https%3A%2F%2Fexample.com%2F2.jpg", "likes": 12, "status": "published" },
                    { "number": 0, "title": "bad", "publishedAt": "2026-01-01", "thumbnailUrl": "/a.jpg" },
                    { "number": 1, "title": " 1화 ", "publishedAt": "2026-01-01", "thumbnailUrl": "/api/cover?u=https%3A%2F%2Fexample.com%2F1.jpg" }
                ]
            },
            "empty-title": {
                "episodes": [
                    { "number": 1, "title": "   ", "publishedAt": "2026-01-01", "thumbnailUrl": "/a.jpg" }
                ]
            }
        }))
        .unwrap();
        let parsed = parse_episodes_json(&raw).unwrap();
        assert!(!parsed.contains_key("empty-title"));
        let entry = &parsed["t1"];
        assert_eq!(entry.total_episodes, Some(120));
        assert_eq!(entry.episodes.len(), 2);
        assert_eq!(entry.episodes[0].number, 1);
        assert_eq!(entry.episodes[0].title, "1화");
        assert_eq!(entry.episodes[1].number, 2);
        assert_eq!(entry.episodes[1].likes, Some(12));
    }

    #[test]
    fn applies_public_cache_headers_for_anonymous_and_private_no_store_for_credentialed() {
        let make_req = |headers: Vec<(String, String)>| HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/home".into(),
            path: "/api/home".into(),
            normalized_lower_path: "/api/home".into(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers,
            body: Default::default(),
        };
        let mut anon_res = HttpResponse::json(200, &json!({}));
        apply_catalog_public_cache_headers_with_env(
            &make_req(vec![]),
            &mut anon_res,
            true,
            &|_| None,
        );
        assert!(anon_res.headers.iter().any(|(k, v)| k == "Cache-Control" && v == "public, max-age=30, s-maxage=120, stale-while-revalidate=600, stale-if-error=86400"));
        assert!(anon_res.headers.iter().any(|(k, v)| {
            k == "Vary" && v == "Accept-Encoding, Authorization, Cookie, X-User-Id"
        }));

        for (hk, hv) in [
            ("cookie", "sid=abc"),
            ("Authorization", "Bearer tok"),
            ("CF-Access-Jwt-Assertion", "jwt"),
            ("X-Id-Token", "idtok"),
        ] {
            let mut cred_res = HttpResponse::json(200, &json!({}));
            apply_catalog_public_cache_headers_with_env(
                &make_req(vec![(hk.into(), hv.into())]),
                &mut cred_res,
                true,
                &|_| None,
            );
            assert!(
                cred_res
                    .headers
                    .iter()
                    .any(|(k, v)| k == "Cache-Control" && v == "private, no-store, max-age=0"),
                "expected private no-store for {hk}"
            );
            assert!(
                cred_res.headers.iter().any(|(k, v)| {
                    k == "Vary" && v == "Accept-Encoding, Authorization, Cookie, X-User-Id"
                }),
                "expected full Vary header for {hk}"
            );
        }
    }

    #[test]
    fn caches_default_episodes_source_without_rescanning_and_reloads_on_override_change() {
        let base_dir = std::env::temp_dir().join(format!(
            "toonstudio-episodes-cache-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base_dir);
        std::fs::create_dir_all(&base_dir).unwrap();

        let default_path = base_dir.join("default.json");
        let override_path = base_dir.join("override.json");
        std::fs::write(
            &default_path,
            serde_json::to_vec(&json!({
                "t1": {
                    "episodes": [
                        { "number": 1, "title": "기본 1화", "publishedAt": "2026-01-01", "thumbnailUrl": "/d1.jpg" }
                    ]
                }
            }))
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &override_path,
            serde_json::to_vec(&json!({
                "t1": {
                    "episodes": [
                        { "number": 2, "title": "오버라이드 2화", "publishedAt": "2026-01-02", "thumbnailUrl": "/o2.jpg" }
                    ]
                }
            }))
            .unwrap(),
        )
        .unwrap();

        let store = TitleEpisodesStore::default();
        let mut default_resolves = 0_usize;
        let first = store
            .lookup_with(None, "t1", None, || {
                default_resolves += 1;
                Some(default_path.clone())
            })
            .unwrap();
        assert_eq!(first.episodes[0].title, "기본 1화");
        assert_eq!(default_resolves, 1);

        // Subsequent default lookups must hit the read cache without calling default resolver again.
        let second = store
            .lookup_with(None, "t1", None, || {
                default_resolves += 1;
                Some(default_path.clone())
            })
            .unwrap();
        assert_eq!(second.episodes[0].title, "기본 1화");
        assert!(store
            .lookup_with(None, "missing", None, || {
                default_resolves += 1;
                Some(default_path.clone())
            })
            .is_none());
        assert_eq!(default_resolves, 1);

        // Env override invalidates cache cleanly without running default directory scan.
        let env_str = override_path.to_string_lossy().into_owned();
        let overridden = store
            .lookup_with(None, "t1", Some(&env_str), || {
                default_resolves += 1;
                Some(default_path.clone())
            })
            .unwrap();
        assert_eq!(overridden.episodes[0].title, "오버라이드 2화");
        assert_eq!(default_resolves, 1);

        // Explicit file override takes precedence and updates cache again.
        let explicit_str = default_path.to_string_lossy().into_owned();
        let explicit = store
            .lookup_with(Some(&explicit_str), "t1", Some(&env_str), || {
                default_resolves += 1;
                Some(default_path.clone())
            })
            .unwrap();
        assert_eq!(explicit.episodes[0].title, "기본 1화");
        assert_eq!(default_resolves, 1);

        let _ = std::fs::remove_dir_all(&base_dir);
    }
}
