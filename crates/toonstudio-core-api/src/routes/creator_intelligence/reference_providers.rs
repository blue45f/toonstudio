#![forbid(unsafe_code)]
//! 무료 창작 참고 자료 검색(Openverse · Pexels · Pixabay · Open-Meteo/Nominatim · AniList · Freesound) 및 단기 응답 캐시.

use std::collections::HashMap;

use serde_json::{json, Map, Value};

use super::provider_transport::{
    build_query, clean_page, clean_query, clean_text, configured_endpoint, finite_i64,
    finite_json_number, finite_num, safe_https, upstream_502, upstream_json, MAX_JSON_BYTES,
    REQUEST_TIMEOUT_MS,
};
use super::{env_enabled, env_trimmed, CreatorIntelligenceLedger};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError};

const PAGE_SIZE: usize = 12;
const HOUR_MS: u64 = 60 * 60 * 1_000;
const PEXELS_CACHE_TTL_MS: u64 = 6 * HOUR_MS;
const PIXABAY_CACHE_TTL_MS: u64 = 24 * HOUR_MS;
const MAX_CACHE_ENTRIES: usize = 120;

#[derive(Debug, Clone, PartialEq)]
struct CachedSearchEntry {
    expires_at_ms: u64,
    value: Value,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct ReferenceSearchCache {
    entries: HashMap<String, CachedSearchEntry>,
}

impl ReferenceSearchCache {
    fn get(&mut self, key: &str, now_ms: u64) -> Option<Value> {
        if let Some(entry) = self.entries.get(key) {
            if entry.expires_at_ms > now_ms {
                return Some(entry.value.clone());
            }
        }
        self.entries.remove(key);
        None
    }

    fn insert(&mut self, key: String, value: Value, expires_at_ms: u64, now_ms: u64) {
        self.entries.retain(|_, e| e.expires_at_ms > now_ms);
        if self.entries.len() >= MAX_CACHE_ENTRIES && !self.entries.contains_key(&key) {
            if let Some(oldest) = self
                .entries
                .iter()
                .min_by_key(|(_, e)| e.expires_at_ms)
                .map(|(k, _)| k.clone())
            {
                self.entries.remove(&oldest);
            }
        }
        self.entries.insert(
            key,
            CachedSearchEntry {
                expires_at_ms,
                value,
            },
        );
    }
}

fn with_cache_meta(mut val: Value, hit: bool, ttl_ms: u64) -> Value {
    if let Value::Object(ref mut map) = val {
        map.insert("cache".to_string(), json!({ "hit": hit, "ttlSeconds": ttl_ms / 1_000 }));
    }
    val
}

fn cached_reference_search(
    state: &CoreState,
    cache_key: String,
    ttl_ms: u64,
    load: impl FnOnce() -> Result<Value, ApiError>,
) -> Result<Value, ApiError> {
    let now_ms = unix_timestamp_ms();
    {
        let mut guard = state
            .creator_intelligence_runtime
            .lock()
            .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
        if let Some(hit) = guard.reference_cache.get(&cache_key, now_ms) {
            return Ok(with_cache_meta(hit, true, ttl_ms));
        }
    }
    let loaded = load()?;
    if loaded.get("status").and_then(Value::as_str) == Some("ready") {
        let mut cacheable = loaded.clone();
        if let Value::Object(ref mut map) = cacheable {
            map.remove("cache");
        }
        if let Ok(mut guard) = state.creator_intelligence_runtime.lock() {
            let store_now = unix_timestamp_ms();
            guard
                .reference_cache
                .insert(cache_key, cacheable, store_now.saturating_add(ttl_ms), store_now);
        }
    }
    Ok(with_cache_meta(loaded, false, ttl_ms))
}

pub(super) fn search_references(
    state: &CoreState,
    provider_raw: Option<&str>,
    query_raw: Option<&str>,
    page_raw: Option<&str>,
    media_raw: Option<&str>,
) -> Result<Value, ApiError> {
    let provider = match provider_raw.unwrap_or("") {
        "openverse" => "openverse",
        "pexels" => "pexels",
        "pixabay" => "pixabay",
        _ => return Err(ApiError::bad_request("지원하지 않는 레퍼런스 제공처예요.")),
    };
    let query = clean_query(query_raw, "검색어", 120)?;
    let page = clean_page(page_raw)?;
    let media_type = match media_raw.filter(|s| !s.is_empty()) {
        None | Some("image") => "image",
        Some("video") => "video",
        _ => return Err(ApiError::bad_request("레퍼런스 미디어 유형은 image 또는 video여야 해요.")),
    };
    let pexels_key = env_trimmed("PEXELS_API_KEY");
    let pixabay_key = env_trimmed("PIXABAY_API_KEY");
    if provider == "pexels" && pexels_key.is_empty() {
        return Ok(json!({ "provider": provider, "mediaType": media_type, "status": "not_configured", "page": page, "items": [], "hasMore": false }));
    }
    if provider == "pixabay" && pixabay_key.is_empty() {
        return Ok(json!({ "provider": provider, "mediaType": media_type, "status": "not_configured", "page": page, "items": [], "hasMore": false }));
    }

    match provider {
        "openverse" => search_openverse(state, &query, page, media_type),
        "pexels" => {
            let cache_id = format!("pexels:{media_type}:{}:{page}", query.to_lowercase());
            cached_reference_search(state, cache_id, PEXELS_CACHE_TTL_MS, || {
                search_pexels(state, &pexels_key, &query, page, media_type)
            })
        }
        _ => {
            let cache_id = format!("pixabay:{media_type}:{}:{page}", query.to_lowercase());
            cached_reference_search(state, cache_id, PIXABAY_CACHE_TTL_MS, || {
                search_pixabay(state, &pixabay_key, &query, page, media_type)
            })
        }
    }
}

fn search_openverse(state: &CoreState, query: &str, page: usize, media_type: &str) -> Result<Value, ApiError> {
    if media_type == "video" {
        return Ok(json!({
            "provider": "openverse", "mediaType": "video", "status": "disabled", "page": page, "items": [], "hasMore": false,
            "notice": "Openverse video search is unavailable. Choose Pexels or Pixabay for motion references.",
        }));
    }
    let page_s = page.to_string();
    let size_s = PAGE_SIZE.to_string();
    let qs = build_query(&[
        ("q", query), ("page", &page_s), ("page_size", &size_s),
        ("license", "cc0,pdm"), ("license_type", "commercial"), ("mature", "false"),
    ]);
    let payload = upstream_json(state, "GET", format!("https://api.openverse.org/v1/images/?{qs}"), vec![], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    let fetched_at = format_iso8601_utc(unix_timestamp_ms());
    let total_pages = (((finite_num(payload.get("result_count")).unwrap_or(0.0)) / PAGE_SIZE as f64).ceil() as usize).max(1);
    let items: Vec<Value> = payload.get("results").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
        let id = clean_text(v.get("id"), 160, None);
        let source_url = safe_https(v.get("foreign_landing_url"));
        if id.is_empty() || source_url.is_empty() { return None; }
        let title = { let t = clean_text(v.get("title"), 300, None); if t.is_empty() { "Untitled reference".into() } else { t } };
        let lic = [clean_text(v.get("license"), 40, None).to_uppercase(), clean_text(v.get("license_version"), 20, None)]
            .into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
        let preview = { let t = safe_https(v.get("thumbnail")); if t.is_empty() { safe_https(v.get("url")) } else { t } };
        Some(json!({
            "id": format!("openverse:{id}"), "provider": "openverse", "mediaType": "image", "title": title,
            "creator": clean_text(v.get("creator"), 200, None), "sourceUrl": source_url, "previewUrl": preview,
            "license": lic, "licenseUrl": safe_https(v.get("license_url")),
            "width": finite_json_number(v.get("width")), "height": finite_json_number(v.get("height")),
            "rightsStatus": "verify-source", "importable": false, "fetchedAt": fetched_at,
        }))
    }).collect();
    Ok(json!({
        "provider": "openverse", "mediaType": "image", "status": "ready", "page": page, "items": items,
        "hasMore": page < total_pages.min(20),
        "notice": "Openverse is discovery-only. Verify the original source and current license before reuse.",
    }))
}

fn search_pexels(state: &CoreState, api_key: &str, query: &str, page: usize, media_type: &str) -> Result<Value, ApiError> {
    let page_s = page.to_string();
    let size_s = PAGE_SIZE.to_string();
    let qs = build_query(&[("query", query), ("page", &page_s), ("per_page", &size_s)]);
    let base = if media_type == "video" { "https://api.pexels.com/v1/videos/search" } else { "https://api.pexels.com/v1/search" };
    let payload = upstream_json(state, "GET", format!("{base}?{qs}"), vec![("Authorization".into(), api_key.into())], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    let fetched_at = format_iso8601_utc(unix_timestamp_ms());
    let total = finite_num(payload.get("total_results")).unwrap_or(0.0);
    let items: Vec<Value> = if media_type == "video" {
        payload.get("videos").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
            let id = finite_i64(v.get("id"))?;
            let source_url = safe_https(v.get("url"));
            if source_url.is_empty() { return None; }
            let user = v.get("user").and_then(Value::as_object);
            let pic = v.get("video_pictures").and_then(Value::as_array).and_then(|arr| {
                arr.iter().map(|e| safe_https(e.get("picture"))).find(|s| !s.is_empty())
            }).unwrap_or_default();
            let preview = { let img = safe_https(v.get("image")); if img.is_empty() { pic } else { img } };
            let title = { let a = clean_text(v.get("alt"), 300, None); if a.is_empty() { format!("{query} · Pexels motion reference") } else { a } };
            Some(json!({
                "id": format!("pexels-video:{id}"), "provider": "pexels", "mediaType": "video", "title": title,
                "creator": clean_text(user.and_then(|u| u.get("name")), 200, None), "sourceUrl": source_url,
                "creatorUrl": safe_https(user.and_then(|u| u.get("url"))), "previewUrl": preview,
                "license": "Pexels License", "licenseUrl": "https://www.pexels.com/license/",
                "width": finite_json_number(v.get("width")), "height": finite_json_number(v.get("height")),
                "durationSeconds": finite_json_number(v.get("duration")),
                "rightsStatus": "provider-license", "importable": false, "fetchedAt": fetched_at,
            }))
        }).collect()
    } else {
        payload.get("photos").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
            let id = finite_i64(v.get("id"))?;
            let source_url = safe_https(v.get("url"));
            if source_url.is_empty() { return None; }
            let src = v.get("src").and_then(Value::as_object);
            let preview = {
                let med = safe_https(src.and_then(|s| s.get("medium")));
                if med.is_empty() { safe_https(src.and_then(|s| s.get("small"))) } else { med }
            };
            let title = { let a = clean_text(v.get("alt"), 300, None); if a.is_empty() { "Pexels photo".into() } else { a } };
            Some(json!({
                "id": format!("pexels:{id}"), "provider": "pexels", "mediaType": "image", "title": title,
                "creator": clean_text(v.get("photographer"), 200, None), "sourceUrl": source_url,
                "creatorUrl": safe_https(v.get("photographer_url")), "previewUrl": preview,
                "license": "Pexels License", "licenseUrl": "https://www.pexels.com/license/",
                "width": finite_json_number(v.get("width")), "height": finite_json_number(v.get("height")),
                "rightsStatus": "provider-license", "importable": false, "fetchedAt": fetched_at,
            }))
        }).collect()
    };
    let notice = if media_type == "video" {
        "Motion references open on Pexels. Keep Pexels and creator attribution, and re-check provider terms before publishing."
    } else {
        "Keep photographer/Pexels attribution metadata and re-check current provider terms before publishing."
    };
    Ok(json!({ "provider": "pexels", "mediaType": media_type, "status": "ready", "page": page, "items": items, "hasMore": total > (page * PAGE_SIZE) as f64, "notice": notice }))
}

fn search_pixabay(state: &CoreState, api_key: &str, query: &str, page: usize, media_type: &str) -> Result<Value, ApiError> {
    let page_s = page.to_string();
    let size_s = PAGE_SIZE.to_string();
    let mut params = vec![("key", api_key), ("q", query), ("page", &page_s), ("per_page", &size_s), ("safesearch", "true")];
    if media_type == "image" {
        params.push(("image_type", "all"));
    }
    let base = if media_type == "video" { "https://pixabay.com/api/videos/" } else { "https://pixabay.com/api/" };
    let payload = upstream_json(state, "GET", format!("{base}?{}", build_query(&params)), vec![], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    let fetched_at = format_iso8601_utc(unix_timestamp_ms());
    let total = finite_num(payload.get("totalHits")).unwrap_or(0.0);
    let items: Vec<Value> = if media_type == "video" {
        payload.get("hits").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
            let id = finite_i64(v.get("id"))?;
            let source_url = safe_https(v.get("pageURL"));
            if source_url.is_empty() { return None; }
            let empty = Map::new();
            let videos = v.get("videos").and_then(Value::as_object).unwrap_or(&empty);
            let preferred = ["medium", "small", "tiny", "large"]
                .iter().filter_map(|k| videos.get(*k)).find(|var| !safe_https(var.get("thumbnail")).is_empty());
            let title = { let t = clean_text(v.get("tags"), 300, None); if t.is_empty() { "Pixabay motion reference".into() } else { t } };
            Some(json!({
                "id": format!("pixabay-video:{id}"), "provider": "pixabay", "mediaType": "video", "title": title,
                "creator": clean_text(v.get("user"), 200, None), "sourceUrl": source_url,
                "previewUrl": safe_https(preferred.and_then(|p| p.get("thumbnail"))),
                "license": "Pixabay Content License", "licenseUrl": "https://pixabay.com/service/license-summary/",
                "width": finite_json_number(preferred.and_then(|p| p.get("width"))),
                "height": finite_json_number(preferred.and_then(|p| p.get("height"))),
                "durationSeconds": finite_json_number(v.get("duration")),
                "rightsStatus": "provider-license", "importable": false, "fetchedAt": fetched_at,
            }))
        }).collect()
    } else {
        payload.get("hits").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
            let id = finite_i64(v.get("id"))?;
            let source_url = safe_https(v.get("pageURL"));
            if source_url.is_empty() { return None; }
            let preview = { let w = safe_https(v.get("webformatURL")); if w.is_empty() { safe_https(v.get("previewURL")) } else { w } };
            let title = { let t = clean_text(v.get("tags"), 300, None); if t.is_empty() { "Pixabay image".into() } else { t } };
            Some(json!({
                "id": format!("pixabay:{id}"), "provider": "pixabay", "mediaType": "image", "title": title,
                "creator": clean_text(v.get("user"), 200, None), "sourceUrl": source_url, "previewUrl": preview,
                "license": "Pixabay Content License", "licenseUrl": "https://pixabay.com/service/license-summary/",
                "width": finite_json_number(v.get("imageWidth")), "height": finite_json_number(v.get("imageHeight")),
                "rightsStatus": "provider-license", "importable": false, "fetchedAt": fetched_at,
            }))
        }).collect()
    };
    let notice = if media_type == "video" {
        "Motion references open on Pixabay. Verify the current Content License and third-party rights before reuse."
    } else {
        "Treat search results as references; verify the current Pixabay Content License and third-party rights before reuse."
    };
    Ok(json!({ "provider": "pixabay", "mediaType": media_type, "status": "ready", "page": page, "items": items, "hasMore": total > (page * PAGE_SIZE) as f64, "notice": notice }))
}

fn is_valid_calendar_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    if !(b[0..4].iter().all(u8::is_ascii_digit)
        && b[5..7].iter().all(u8::is_ascii_digit)
        && b[8..10].iter().all(u8::is_ascii_digit))
    {
        return false;
    }
    let Some(ms) = parse_iso8601_ms(&format!("{date}T00:00:00.000Z")) else {
        return false;
    };
    ms >= 0 && format_iso8601_utc(ms as u64).starts_with(date)
}

fn geocode_place(state: &CoreState, place: &str) -> Result<Option<(f64, f64, String)>, ApiError> {
    if let Some(mut url) = configured_endpoint(&env_trimmed("NOMINATIM_BASE_URL"), "") {
        if url.path() == "/" {
            url.set_path("/search");
        }
        url.set_query(Some(&build_query(&[("q", place), ("format", "jsonv2"), ("limit", "1")])));
        let payload = upstream_json(state, "GET", url.into(), vec![], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
        let Some(first) = payload.as_array().and_then(|a| a.first()) else { return Ok(None); };
        let parse_coord = |v: Option<&Value>| -> Option<f64> {
            match v? {
                Value::Number(n) => n.as_f64().filter(|f| f.is_finite()),
                Value::String(s) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()),
                _ => None,
            }
        };
        let (Some(lat), Some(lon)) = (parse_coord(first.get("lat")), parse_coord(first.get("lon"))) else {
            return Ok(None);
        };
        let label = { let d = clean_text(first.get("display_name"), 500, None); if d.is_empty() { place.into() } else { d } };
        return Ok(Some((lat, lon, label)));
    }
    let Some(mut url) = configured_endpoint(&env_trimmed("OPEN_METEO_GEOCODING_BASE_URL"), "") else {
        return Ok(None);
    };
    {
        let mut qp = url.query_pairs_mut();
        qp.append_pair("name", place)
            .append_pair("count", "1")
            .append_pair("language", "ko")
            .append_pair("format", "json");
        let api_key = env_trimmed("OPEN_METEO_API_KEY");
        if !api_key.is_empty() {
            qp.append_pair("apikey", &api_key);
        }
    }
    let payload = upstream_json(state, "GET", url.into(), vec![], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    let Some(first) = payload.get("results").and_then(Value::as_array).and_then(|a| a.first()) else {
        return Ok(None);
    };
    let (Some(lat), Some(lon)) = (finite_num(first.get("latitude")), finite_num(first.get("longitude"))) else {
        return Ok(None);
    };
    let label_parts: Vec<String> = ["name", "admin1", "country"]
        .iter().map(|k| clean_text(first.get(*k), 100, None)).filter(|s| !s.is_empty()).collect();
    let label = if label_parts.is_empty() { place.into() } else { label_parts.join(", ") };
    Ok(Some((lat, lon, label)))
}

pub(super) fn scene_reference(state: &CoreState, place_raw: Option<&str>, date_raw: Option<&str>) -> Result<Value, ApiError> {
    if !env_enabled("CREATOR_INTELLIGENCE_OPEN_METEO_ENABLED") {
        return Ok(json!({ "status": "disabled" }));
    }
    let Some(mut archive) = configured_endpoint(&env_trimmed("OPEN_METEO_ARCHIVE_BASE_URL"), "") else {
        return Ok(json!({ "status": "not_configured" }));
    };
    let place = clean_query(place_raw, "장소", 160)?;
    let date_val = Value::String(date_raw.unwrap_or("").to_string());
    let date = clean_text(Some(&date_val), 20, None);
    if !is_valid_calendar_date(&date) {
        return Err(ApiError::bad_request("날짜는 YYYY-MM-DD 형식이어야 해요."));
    }
    let Some((latitude, longitude, label)) = geocode_place(state, &place)? else {
        return Ok(json!({ "status": "ready", "location": null, "weather": null, "message": "장소를 찾지 못했어요." }));
    };
    {
        let mut qp = archive.query_pairs_mut();
        qp.append_pair("latitude", &latitude.to_string())
            .append_pair("longitude", &longitude.to_string())
            .append_pair("start_date", &date)
            .append_pair("end_date", &date)
            .append_pair("timezone", "auto")
            .append_pair("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset,daylight_duration,sunshine_duration");
        let api_key = env_trimmed("OPEN_METEO_API_KEY");
        if !api_key.is_empty() {
            qp.append_pair("apikey", &api_key);
        }
    }
    let payload = upstream_json(state, "GET", archive.into(), vec![], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    let daily = payload.get("daily");
    let first_of = |name: &str| daily.and_then(|d| d.get(name)).and_then(Value::as_array).and_then(|a| a.first());
    Ok(json!({
        "status": "ready",
        "location": { "latitude": latitude, "longitude": longitude, "label": label },
        "date": date,
        "timezone": clean_text(payload.get("timezone"), 80, None),
        "weather": {
            "weatherCode": finite_json_number(first_of("weather_code")),
            "temperatureMaxC": finite_json_number(first_of("temperature_2m_max")),
            "temperatureMinC": finite_json_number(first_of("temperature_2m_min")),
            "precipitationMm": finite_json_number(first_of("precipitation_sum")),
            "sunrise": clean_text(first_of("sunrise"), 80, None),
            "sunset": clean_text(first_of("sunset"), 80, None),
            "daylightSeconds": finite_json_number(first_of("daylight_duration")),
            "sunshineSeconds": finite_json_number(first_of("sunshine_duration")),
        },
        "fetchedAt": format_iso8601_utc(unix_timestamp_ms()),
        "attribution": "Weather: Open-Meteo configured commercial endpoint. Geocoding attribution depends on the configured provider.",
    }))
}

pub(super) fn search_anilist(state: &CoreState, query_raw: Option<&str>, type_raw: Option<&str>) -> Result<Value, ApiError> {
    if !env_enabled("CREATOR_INTELLIGENCE_ANILIST_ENABLED") {
        return Ok(json!({ "status": "disabled", "items": [] }));
    }
    let query_text = clean_query(query_raw, "검색어", 120)?;
    let media_type = if type_raw == Some("ANIME") { "ANIME" } else { "MANGA" };
    let gql = "query($search:String!,$type:MediaType!){Page(page:1,perPage:12){media(search:$search,type:$type,sort:SEARCH_MATCH){id type format status siteUrl seasonYear startDate{year month day} title{romaji english native} genres description(asHtml:false)}}}";
    let body = serde_json::to_vec(&json!({ "query": gql, "variables": { "search": query_text, "type": media_type } })).map_err(|_| upstream_502())?;
    let payload = upstream_json(state, "POST", "https://graphql.anilist.co".into(), vec![("Content-Type".into(), "application/json".into())], Some(body), REQUEST_TIMEOUT_MS, MAX_JSON_BYTES)?;
    if payload.get("errors").and_then(Value::as_array).is_some_and(|e| !e.is_empty()) {
        return Err(upstream_502());
    }
    let items: Vec<Value> = payload.get("data").and_then(|d| d.get("Page")).and_then(|p| p.get("media")).and_then(Value::as_array)
        .into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
            let id = finite_i64(v.get("id"))?;
            let source_url = safe_https(v.get("siteUrl"));
            if source_url.is_empty() { return None; }
            let title_obj = v.get("title");
            let title = [
                clean_text(title_obj.and_then(|t| t.get("english")), 300, None),
                clean_text(title_obj.and_then(|t| t.get("romaji")), 300, None),
                clean_text(title_obj.and_then(|t| t.get("native")), 300, None),
            ].into_iter().find(|s| !s.is_empty()).unwrap_or_default();
            let year = {
                let sy = finite_json_number(v.get("seasonYear"));
                if sy.is_null() { finite_json_number(v.get("startDate").and_then(|d| d.get("year"))) } else { sy }
            };
            let genres: Vec<String> = v.get("genres").and_then(Value::as_array).into_iter().flatten()
                .map(|g| clean_text(Some(g), 60, None)).filter(|s| !s.is_empty()).take(12).collect();
            Some(json!({
                "id": format!("anilist:{id}"), "type": clean_text(v.get("type"), 20, None),
                "format": clean_text(v.get("format"), 30, None), "status": clean_text(v.get("status"), 30, None),
                "title": title, "nativeTitle": clean_text(title_obj.and_then(|t| t.get("native")), 300, None),
                "year": year, "genres": genres, "description": clean_text(v.get("description"), 1_000, None),
                "sourceUrl": source_url, "rightsStatus": "metadata-only",
            }))
        }).collect();
    Ok(json!({ "status": "ready", "items": items, "notice": "Metadata reference only. Do not treat AniList metadata or artwork as reuse permission." }))
}

pub(super) fn search_sound_effects(state: &CoreState, query_raw: Option<&str>, page_raw: Option<&str>) -> Result<Value, ApiError> {
    let api_key = env_trimmed("FREESOUND_API_KEY");
    if !env_enabled("CREATOR_INTELLIGENCE_FREESOUND_ENABLED") || api_key.is_empty() {
        return Ok(json!({ "status": "disabled", "items": [] }));
    }
    let query = clean_query(query_raw, "검색어", 120)?;
    let page = clean_page(page_raw)?;
    let page_s = page.to_string();
    let size_s = PAGE_SIZE.to_string();
    let qs = build_query(&[
        ("query", &query), ("page", &page_s), ("page_size", &size_s),
        ("fields", "id,name,url,username,license,duration,previews,tags"),
    ]);
    let payload = upstream_json(
        state, "GET", format!("https://freesound.org/apiv2/search/?{qs}"),
        vec![("Authorization".into(), format!("Token {api_key}"))], None, REQUEST_TIMEOUT_MS, MAX_JSON_BYTES,
    )?;
    let items: Vec<Value> = payload.get("results").and_then(Value::as_array).into_iter().flatten().take(PAGE_SIZE).filter_map(|v| {
        let id = finite_i64(v.get("id"))?;
        let source_url = safe_https(v.get("url"));
        if source_url.is_empty() { return None; }
        let previews = v.get("previews");
        let preview = {
            let hq = safe_https(previews.and_then(|p| p.get("preview-hq-mp3")));
            if hq.is_empty() { safe_https(previews.and_then(|p| p.get("preview-lq-mp3"))) } else { hq }
        };
        let lic = {
            let url_lic = safe_https(v.get("license"));
            if url_lic.is_empty() { clean_text(v.get("license"), 500, None) } else { url_lic }
        };
        let tags: Vec<String> = v.get("tags").and_then(Value::as_array).into_iter().flatten()
            .map(|t| clean_text(Some(t), 60, None)).filter(|s| !s.is_empty()).take(20).collect();
        Some(json!({
            "id": format!("freesound:{id}"), "title": clean_text(v.get("name"), 300, None),
            "creator": clean_text(v.get("username"), 200, None), "sourceUrl": source_url,
            "previewUrl": preview, "license": lic, "durationSeconds": finite_json_number(v.get("duration")),
            "tags": tags, "rightsStatus": "verify-item-license",
        }))
    }).collect();
    let has_more = payload.get("next").is_some_and(|v| !v.is_null() && v != &Value::Bool(false) && v.as_str() != Some(""));
    Ok(json!({
        "status": "ready", "page": page, "items": items, "hasMore": has_more,
        "notice": "Preview/search only. Verify the individual sound license before project inclusion.",
    }))
}
