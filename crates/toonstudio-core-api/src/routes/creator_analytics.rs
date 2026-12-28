//! `creator-analytics` 모듈 핸들러 (`GET /api/creator/analytics`).

use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};

use crate::catalog_episodes::{TitleEpisodeItem, TitleEpisodesStore};
use crate::catalog_store::CatalogStore;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator_analytics as pg_ca;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::TrafficEventRecord;

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const DROP_OFF_THRESHOLD_PCT: f64 = 15.0;
const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
const SERIES_NOT_FOUND_MESSAGE: &str =
    "이 시리즈의 실제 집계를 찾을 수 없어요. 공개된 시리즈인지 확인해 주세요.";

pub(super) fn matches_path(path: &str) -> bool {
    path.trim_end_matches('/') == "/api/creator/analytics"
}

fn should_intercept_pg17_for_mode(
    state: &CoreState,
    store_mode: pg_ca::TrafficAnalyticsStoreMode,
) -> bool {
    state.config.is_pg17_domain_enabled("creator-analytics")
        && store_mode == pg_ca::TrafficAnalyticsStoreMode::Postgres
}

pub(super) fn should_intercept_pg17(state: &CoreState) -> bool {
    let store_mode =
        pg_ca::resolve_store_mode(std::env::var("TRAFFIC_ANALYTICS_STORE").ok().as_deref());
    should_intercept_pg17_for_mode(state, store_mode)
}

fn handle_with_state_for_mode(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    store_mode: pg_ca::TrafficAnalyticsStoreMode,
) -> Result<Option<HttpResponse>, ApiError> {
    if (req.method != HttpMethod::Get && req.method != HttpMethod::Head)
        || !matches_path(&req.normalized_lower_path)
    {
        return Ok(None);
    }
    if !state.config.is_pg17_domain_enabled("creator-analytics") {
        return handle(req, ctx, state.storage.as_ref(), &state.catalog);
    }
    if store_mode == pg_ca::TrafficAnalyticsStoreMode::D1
        && state.config.legacy_api_upstream_url.is_some()
    {
        return Ok(None);
    }
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(database_unavailable_503("creator-analytics"));
    };
    handle_pg17(req, ctx, pool, &state.catalog, &state.episodes, store_mode).map(Some)
}

pub(super) fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let store_mode =
        pg_ca::resolve_store_mode(std::env::var("TRAFFIC_ANALYTICS_STORE").ok().as_deref());
    handle_with_state_for_mode(req, ctx, state, store_mode)
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    catalog: &CatalogStore,
) -> Result<Option<HttpResponse>, ApiError> {
    if (req.method != HttpMethod::Get && req.method != HttpMethod::Head)
        || !matches_path(&req.normalized_lower_path)
    {
        return Ok(None);
    }
    if ctx.auth_user.is_none() {
        return Err(private_no_store_err(ApiError::new(
            401,
            json!({ "message": LOGIN_REQUIRED_MESSAGE }),
        )));
    }
    let Some((period, days, seed_base)) = parse_period(req.query_first("period").unwrap_or(""))
    else {
        return Err(private_no_store_err(ApiError::new(
            400,
            json!({ "message": pg_ca::INVALID_PERIOD_MESSAGE }),
        )));
    };
    let series_id = req.query_first("seriesId").map(str::trim).filter(|s| !s.is_empty());
    let sample = matches!(req.query_first("sample"), Some("1" | "true"));
    let body = if has_connected_traffic(storage, catalog) {
        build_real_analytics(period, days, series_id, storage, catalog)?
    } else {
        not_connected_or_sample(sample, period, days, seed_base, series_id)?
    };
    Ok(Some(no_store_json(body)))
}

fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
    catalog: &CatalogStore,
    episodes: &TitleEpisodesStore,
    store_mode: pg_ca::TrafficAnalyticsStoreMode,
) -> Result<HttpResponse, ApiError> {
    if ctx.auth_user.is_none() {
        return Err(private_no_store_err(ApiError::new(
            401,
            json!({ "message": LOGIN_REQUIRED_MESSAGE }),
        )));
    }
    let (period, days_i64) = pg_ca::parse_period_days(req.query_first("period")).map_err(map_pg_rw_error)?;
    let days = u64::try_from(days_i64).unwrap_or(0);
    let seed_base = period_seed_base(period);
    let series_id = req.query_first("seriesId").map(str::trim).filter(|s| !s.is_empty());
    let sample = matches!(req.query_first("sample"), Some("1" | "true"));
    let body = match store_mode {
        pg_ca::TrafficAnalyticsStoreMode::D1 | pg_ca::TrafficAnalyticsStoreMode::Unsupported => {
            not_connected_or_sample(sample, period, days, seed_base, series_id)?
        }
        pg_ca::TrafficAnalyticsStoreMode::Postgres => match pg_ca::check_table_ready(pool) {
            Ok(true) => {
                let (series_list, selected_id, slug) = resolve_catalog_series(catalog, series_id)?;
                let now_ms = unix_timestamp_ms();
                match fetch_pg17_stats(pool, &slug, days, now_ms)? {
                    Some(stats) => build_pg17_response(period, now_ms, &slug, &selected_id, &series_list, stats, episodes),
                    None => not_connected_or_sample(sample, period, days, seed_base, series_id)?,
                }
            }
            Ok(false) | Err(PgRwError::NotFound(_)) => not_connected_or_sample(sample, period, days, seed_base, series_id)?,
            Err(err) => return Err(map_pg_rw_error(err)),
        },
    };
    Ok(no_store_json(body))
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    if (400..500).contains(&err.status)
        && !err
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
    {
        err.headers
            .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    }
    err
}

fn no_store_json(body: Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, &body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

fn not_connected_or_sample(sample: bool, period: &str, days: u64, seed_base: u32, series_id: Option<&str>) -> Result<Value, ApiError> {
    if sample {
        Ok(build_mock_analytics(period, days, seed_base, series_id))
    } else {
        Err(private_no_store_err(ApiError::new(
            404,
            json!({ "message": pg_ca::NOT_CONNECTED_MESSAGE }),
        )))
    }
}

fn period_seed_base(period: &str) -> u32 {
    match period { "7d" => 1107, "90d" => 1190, _ => 1130 }
}

fn parse_period(raw: &str) -> Option<(&'static str, u64, u32)> {
    match raw { "7d" => Some(("7d", 7, 1107)), "30d" => Some(("30d", 30, 1130)), "90d" => Some(("90d", 90, 1190)), _ => None }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_creator_analytics_error", "kind": kind, "message": redacted }));
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::new(404, json!({ "message": m })),
        PgRwError::BadRequest(m) => ApiError::new(400, json!({ "message": m })),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": m })),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); database_unavailable_503("creator-analytics") }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); database_unavailable_503("creator-analytics") }
    };
    private_no_store_err(mapped)
}

fn has_connected_traffic(storage: &dyn CoreStorage, catalog: &CatalogStore) -> bool {
    if storage.traffic_event_count() == 0 {
        return false;
    }
    catalog.snapshot_read(None, |snap| {
        snap.titles.iter().any(|t| !t.slug.trim().is_empty())
    })
}

fn round1(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn compute_delta_pct(current: f64, previous: f64) -> f64 {
    if previous <= 0.0 {
        return if current > 0.0 { 100.0 } else { 0.0 };
    }
    round1(((current - previous) / previous) * 100.0)
}

fn normalize_shares(values: &[f64]) -> Vec<f64> {
    let total: f64 = values.iter().sum();
    if total <= 0.0 {
        return vec![0.0; values.len()];
    }
    let raw: Vec<f64> = values.iter().map(|v| (v / total) * 100.0).collect();
    let floored: Vec<f64> = raw.iter().map(|v| (v * 10.0).floor() / 10.0).collect();
    let mut remainder = ((100.0 - floored.iter().sum::<f64>()) * 10.0).round() as i64;
    let mut order: Vec<(usize, f64)> = raw
        .iter()
        .enumerate()
        .map(|(i, v)| (i, v * 10.0 - (v * 10.0).floor()))
        .collect();
    order.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let mut result = floored;
    for (idx, _) in order {
        if remainder <= 0 {
            break;
        }
        result[idx] = round1(result[idx] + 0.1);
        remainder -= 1;
    }
    result
}

fn compute_retention(episodes: &[(u32, &str, u64)]) -> (Vec<Value>, Vec<u32>) {
    let first_views = episodes.first().map(|e| e.2 as f64).unwrap_or(0.0);
    let mut points = Vec::with_capacity(episodes.len());
    let mut drop_offs = Vec::new();
    for (idx, &(ep, title, views)) in episodes.iter().enumerate() {
        let prev_views = if idx == 0 { views } else { episodes[idx - 1].2 } as f64;
        let ret_pct = if first_views > 0.0 {
            (views as f64 / first_views) * 100.0
        } else {
            0.0
        };
        let drop_pct = if idx == 0 || prev_views <= 0.0 {
            0.0
        } else {
            ((prev_views - views as f64) / prev_views) * 100.0
        };
        let is_drop = drop_pct >= DROP_OFF_THRESHOLD_PCT;
        if is_drop {
            drop_offs.push(ep);
        }
        points.push(json!({
            "episode": ep,
            "title": title,
            "views": views,
            "retentionPct": round1(ret_pct),
            "dropOffPct": round1(drop_pct),
            "isDropOff": is_drop,
        }));
    }
    (points, drop_offs)
}

fn mulberry32(seed: u32) -> impl FnMut() -> f64 {
    let mut state = seed;
    move || {
        state = state.wrapping_add(0x6d2b_79f5);
        let mut t = (state ^ (state >> 15)).wrapping_mul(1 | state);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

fn build_mock_analytics(period: &str, days: u64, seed_base: u32, series_id: Option<&str>) -> Value {
    let resolved_id = match series_id {
        Some("series-starfall") => "series-starfall",
        _ => "series-midnight-diner",
    };
    let ep_count: u32 = if resolved_id == "series-starfall" {
        8
    } else {
        12
    };
    let mut rand = mulberry32(seed_base + (resolved_id.len() as u32) * 131);
    let now_ms = unix_timestamp_ms();
    let scale = (days as f64) / 30.0;
    let mut ep_rows = Vec::with_capacity(ep_count as usize);
    let mut ret_inputs: Vec<(u32, String, u64)> = Vec::with_capacity(ep_count as usize);
    let mut total_views = 0_u64;
    let mut total_likes = 0_u64;
    let mut total_comments = 0_u64;
    let mut total_subs = 0_u64;
    for ep in 1..=ep_count {
        let base = 42_000.0 * (-0.055 * f64::from(ep - 1)).exp();
        let cliff = if ep == 7 { 0.62 } else { 1.0 };
        let rebound = if ep > 7 {
            1.0 + 0.04 * f64::from(ep - 7)
        } else {
            1.0
        };
        let noise = 0.94 + rand() * 0.12;
        let views = ((base * cliff * rebound * noise).round() * scale)
            .round()
            .max(120.0) as u64;
        let likes = ((views as f64) * (0.055 + rand() * 0.02)).round() as u64;
        let comments = ((views as f64) * (0.006 + rand() * 0.004)).round() as u64;
        let new_subs = ((views as f64) * (0.004 + rand() * 0.003)).round() as u64;
        let pub_ms = now_ms.saturating_sub(u64::from(ep_count - ep) * 7 * DAY_MS);
        let pub_date = format_iso8601_utc(pub_ms)[..10].to_string();
        let ep_title = format!("{ep}화");
        total_views += views;
        total_likes += likes;
        total_comments += comments;
        total_subs += new_subs;
        ret_inputs.push((ep, ep_title.clone(), views));
        ep_rows.push(json!({
            "episode": ep, "title": ep_title, "publishedAt": pub_date,
            "views": views, "likes": likes, "comments": comments, "newSubscribers": new_subs,
        }));
    }
    let ret_refs: Vec<(u32, &str, u64)> = ret_inputs
        .iter()
        .map(|(e, t, v)| (*e, t.as_str(), *v))
        .collect();
    let (retention, drop_off_episodes) = compute_retention(&ret_refs);
    let conv_val = if total_views > 0 {
        round1(((total_subs as f64) / (total_views as f64)) * 100.0)
    } else {
        0.0
    };
    let mut with_delta = |val: f64| -> (i64, f64) {
        let prev = val * (0.82 + rand() * 0.26);
        (val.round() as i64, compute_delta_pct(val, prev))
    };
    let (v_val, v_delta) = with_delta(total_views as f64);
    let (l_val, l_delta) = with_delta(total_likes as f64);
    let (c_val, c_delta) = with_delta(total_comments as f64);
    let (s_val, s_delta) = with_delta(conv_val);
    let src_defs = [
        ("home", "홈 추천", "Home recommendations", 34.0),
        ("ranking", "랭킹", "Rankings", 22.0),
        ("search", "검색", "Search", 16.0),
        ("subscriptions", "구독함", "Subscriptions", 14.0),
        ("external", "외부 유입", "External", 9.0),
        ("community", "커뮤니티", "Community", 5.0),
    ];
    let jittered: Vec<f64> = src_defs
        .iter()
        .map(|d| d.3 * (0.9 + rand() * 0.2))
        .collect();
    let shares = normalize_shares(&jittered);
    let traffic_sources: Vec<Value> = src_defs
        .iter()
        .enumerate()
        .map(|(idx, d)| {
            json!({
                "source": d.0, "labelKo": d.1, "labelEn": d.2,
                "visits": (((total_views as f64) * shares[idx]) / 100.0).round() as u64,
                "sharePct": shares[idx],
            })
        })
        .collect();
    json!({
        "seriesId": resolved_id,
        "period": period,
        "generatedAt": format_iso8601_utc(now_ms),
        "mock": true,
        "kpis": [
            { "key": "views", "value": v_val, "deltaPct": v_delta },
            { "key": "likes", "value": l_val, "deltaPct": l_delta },
            { "key": "comments", "value": c_val, "deltaPct": c_delta },
            { "key": "subscribeConversion", "value": s_val, "deltaPct": s_delta },
        ],
        "retention": retention,
        "trafficSources": traffic_sources,
        "episodes": ep_rows,
        "dropOffEpisodes": drop_off_episodes,
        "series": [
            { "id": "series-midnight-diner", "title": "심야식당 괴담", "episodeCount": 12 },
            { "id": "series-starfall", "title": "별이 떨어지는 밤", "episodeCount": 8 },
        ],
    })
}

fn is_bot_event(ev: &TrafficEventRecord) -> bool {
    ev.metadata
        .get("isBot")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

fn event_source_and_medium(ev: &TrafficEventRecord) -> (String, String) {
    let source = ev
        .metadata
        .get("source")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("direct")
        .to_string();
    let medium = ev
        .metadata
        .get("medium")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("direct")
        .to_string();
    (source, medium)
}

fn source_labels(source: &str, medium: &str) -> (String, String) {
    if source == "direct" {
        return ("직접 방문".into(), "Direct".into());
    }
    if medium == "organic" {
        return (format!("{source} 검색"), format!("{source} (search)"));
    }
    if medium == "social" {
        return (format!("{source} 소셜"), format!("{source} (social)"));
    }
    (source.to_string(), source.to_string())
}

type ResolvedCatalogSeries = (Vec<(String, String, String)>, String, String);

fn resolve_catalog_series(catalog: &CatalogStore, series_id: Option<&str>) -> Result<ResolvedCatalogSeries, ApiError> {
    let series_list: Vec<(String, String, String)> = catalog.snapshot_read(None, |snap| {
        snap.titles.iter().filter(|t| !t.slug.trim().is_empty()).map(|t| (t.id.clone(), t.slug.clone(), t.title.clone())).collect()
    });
    let selected = match series_id {
        Some(target) => catalog.find_title(None, target).filter(|t| !t.slug.trim().is_empty()).map(|t| (t.id, t.slug)),
        None => series_list.first().map(|(id, slug, _)| (id.clone(), slug.clone())),
    };
    let Some((selected_id, slug)) = selected else {
        return Err(private_no_store_err(ApiError::new(
            404,
            json!({ "message": SERIES_NOT_FOUND_MESSAGE }),
        )));
    };
    Ok((series_list, selected_id, slug))
}

fn format_traffic_sources(mut src_rows: Vec<((String, String), u64)>) -> Vec<Value> {
    src_rows.retain(|&(_, v)| v > 0);
    src_rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    src_rows.truncate(12);
    let visit_nums: Vec<f64> = src_rows.iter().map(|(_, v)| *v as f64).collect();
    let shares = normalize_shares(&visit_nums);
    src_rows.iter().enumerate().map(|(i, ((src, med), visits))| {
        let (lko, len) = source_labels(src, med);
        json!({ "source": src, "labelKo": lko, "labelEn": len, "visits": visits, "sharePct": shares.get(i).copied().unwrap_or(0.0) })
    }).collect()
}

struct Pg17WindowStats {
    detail_views: u64,
    prev_detail_views: u64,
    ep_views: BTreeMap<u32, u64>,
    prev_ep_views: BTreeMap<u32, u64>,
    src_rows: Vec<((String, String), u64)>,
}

fn to_non_neg_u64(v: i64) -> u64 { u64::try_from(v.max(0)).unwrap_or(0) }

fn fetch_pg17_stats(pool: &PgRwPool, slug: &str, days: u64, now_ms: u64) -> Result<Option<Pg17WindowStats>, ApiError> {
    let detail_path = format!("/title/{slug}");
    let start_ms = now_ms.saturating_sub(days * DAY_MS);
    let prev_start_ms = start_ms.saturating_sub(days * DAY_MS);
    let (end_iso, start_iso, prev_start_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(start_ms), format_iso8601_utc(prev_start_ms));
    let (cur_detail, cur_eps) = match pg_ca::fetch_window_views(pool, &start_iso, &end_iso, &detail_path) {
        Ok(v) => v, Err(PgRwError::NotFound(_)) => return Ok(None), Err(err) => return Err(map_pg_rw_error(err)),
    };
    let (prev_detail, prev_eps) = match pg_ca::fetch_window_views(pool, &prev_start_iso, &start_iso, &detail_path) {
        Ok(v) => v, Err(PgRwError::NotFound(_)) => return Ok(None), Err(err) => return Err(map_pg_rw_error(err)),
    };
    let raw_sources = match pg_ca::fetch_source_visits(pool, &start_iso, &end_iso, &detail_path) {
        Ok(v) => v, Err(PgRwError::NotFound(_)) => return Ok(None), Err(err) => return Err(map_pg_rw_error(err)),
    };
    Ok(Some(Pg17WindowStats {
        detail_views: to_non_neg_u64(cur_detail),
        prev_detail_views: to_non_neg_u64(prev_detail),
        ep_views: cur_eps.into_iter().map(|(k, v)| (k, to_non_neg_u64(v))).collect(),
        prev_ep_views: prev_eps.into_iter().map(|(k, v)| (k, to_non_neg_u64(v))).collect(),
        src_rows: raw_sources.into_iter().map(|(s, m, v)| ((s, m), to_non_neg_u64(v))).collect(),
    }))
}

fn build_pg17_response(period: &str, now_ms: u64, slug: &str, selected_id: &str, series_list: &[(String, String, String)], stats: Pg17WindowStats, episodes: &TitleEpisodesStore) -> Value {
    let selected_eps = episodes.lookup(None, selected_id).map(|e| e.episodes).unwrap_or_default();
    let series_opts: Vec<Value> = series_list.iter().map(|(id, s, t)| {
        let ep_count = if id == selected_id { selected_eps.len() } else { episodes.lookup(None, id).map_or(0, |e| e.episodes.len()) };
        json!({ "id": s, "title": t, "episodeCount": ep_count })
    }).collect();
    build_pg17_payload(period, now_ms, slug, &selected_eps, series_opts, stats)
}

fn build_pg17_payload(period: &str, now_ms: u64, slug: &str, selected_eps: &[TitleEpisodeItem], series_opts: Vec<Value>, stats: Pg17WindowStats) -> Value {
    let (mut ret_inputs, mut ep_rows, mut sum_ep) = (Vec::with_capacity(selected_eps.len()), Vec::with_capacity(selected_eps.len()), 0_u64);
    for ep in selected_eps {
        let views = stats.ep_views.get(&ep.number).copied().unwrap_or(0);
        sum_ep = sum_ep.saturating_add(views);
        ret_inputs.push((ep.number, ep.title.as_str(), views));
        ep_rows.push(json!({ "episode": ep.number, "title": ep.title, "publishedAt": ep.published_at, "views": views }));
    }
    let (retention, drop_off_episodes) = compute_retention(&ret_inputs);
    let total_views = stats.detail_views.saturating_add(sum_ep);
    let prev_total_views = stats.prev_detail_views.saturating_add(stats.prev_ep_views.values().copied().fold(0_u64, u64::saturating_add));
    json!({
        "seriesId": slug, "period": period, "generatedAt": format_iso8601_utc(now_ms), "mock": false,
        "kpis": [{ "key": "views", "value": total_views, "deltaPct": compute_delta_pct(total_views as f64, prev_total_views as f64) }],
        "retention": retention, "trafficSources": format_traffic_sources(stats.src_rows),
        "episodes": ep_rows, "dropOffEpisodes": drop_off_episodes, "series": series_opts,
    })
}

fn build_real_analytics(period: &str, days: u64, series_id: Option<&str>, storage: &dyn CoreStorage, catalog: &CatalogStore) -> Result<Value, ApiError> {
    let (series_list, _selected_id, slug) = resolve_catalog_series(catalog, series_id)?;
    let (detail_path, read_prefix) = (format!("/title/{slug}"), format!("/title/{slug}/read/"));
    let now_ms = unix_timestamp_ms();
    let start_ms = now_ms.saturating_sub(days * DAY_MS);
    let prev_start_ms = start_ms.saturating_sub(days * DAY_MS);
    let (now_i, start_i, prev_start_i) = (i64::try_from(now_ms).unwrap_or(i64::MAX), i64::try_from(start_ms).unwrap_or(i64::MAX), i64::try_from(prev_start_ms).unwrap_or(i64::MAX));
    let (mut detail_views, mut prev_detail_views) = (0_u64, 0_u64);
    let (mut ep_views, mut prev_ep_views): (BTreeMap<u32, u64>, BTreeMap<u32, u64>) = (BTreeMap::new(), BTreeMap::new());
    let mut src_counts: HashMap<(String, String), u64> = HashMap::new();
    storage.with_traffic_events(&mut |events| {
        for ev in events {
            if ev.kind != "page-view" || is_bot_event(ev) { continue; }
            let Some(ts) = parse_iso8601_ms(&ev.occurred_at) else { continue; };
            let (is_cur, is_prev) = (ts >= start_i && ts < now_i, ts >= prev_start_i && ts < start_i);
            if (!is_cur && !is_prev) || (ev.path != detail_path && !ev.path.starts_with(&read_prefix)) { continue; }
            if ev.path == detail_path {
                if is_cur { detail_views += 1; } else { prev_detail_views += 1; }
            } else if let Ok(ep) = ev.path[read_prefix.len()..].parse::<u32>() {
                if ep >= 1 {
                    let target = if is_cur { &mut ep_views } else { &mut prev_ep_views };
                    *target.entry(ep).or_insert(0) += 1;
                }
            }
            if is_cur { *src_counts.entry(event_source_and_medium(ev)).or_insert(0) += 1; }
        }
    });
    let ep_nums: Vec<u32> = ep_views.keys().copied().collect();
    let (mut ret_inputs, mut ep_rows, mut sum_ep) = (Vec::with_capacity(ep_nums.len()), Vec::with_capacity(ep_nums.len()), 0_u64);
    for ep in ep_nums {
        let (views, label) = (*ep_views.get(&ep).unwrap_or(&0), format!("{ep}화"));
        sum_ep += views;
        ret_inputs.push((ep, label.clone(), views));
        ep_rows.push(json!({ "episode": ep, "title": label, "publishedAt": "", "views": views }));
    }
    let ret_refs: Vec<(u32, &str, u64)> = ret_inputs.iter().map(|(e, t, v)| (*e, t.as_str(), *v)).collect();
    let (retention, drop_off_episodes) = compute_retention(&ret_refs);
    let (total_views, prev_total_views) = (detail_views + sum_ep, prev_detail_views + prev_ep_views.values().sum::<u64>());
    let series_opts: Vec<Value> = series_list.iter().map(|(_, s, t)| json!({ "id": s, "title": t, "episodeCount": 0 })).collect();
    Ok(json!({
        "seriesId": slug, "period": period, "generatedAt": format_iso8601_utc(now_ms), "mock": false,
        "kpis": [{ "key": "views", "value": total_views, "deltaPct": compute_delta_pct(total_views as f64, prev_total_views as f64) }],
        "retention": retention, "trafficSources": format_traffic_sources(src_counts.into_iter().collect()),
        "episodes": ep_rows, "dropOffEpisodes": drop_off_episodes, "series": series_opts,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::catalog_store::CatalogTitle;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use std::sync::Arc;

    fn has_private_no_store(err: &ApiError) -> bool {
        err.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
        })
    }

    fn make_req(target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method: HttpMethod::Get,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: bytes::Bytes::new(),
        }
    }

    fn make_ctx(user_id: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-ca".into(),
            auth_user: user_id.map(|id| VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    #[test]
    fn matches_path_accepts_optional_trailing_slash_only() {
        assert!(matches_path("/api/creator/analytics"));
        assert!(matches_path("/api/creator/analytics/"));
        assert!(!matches_path("/api/creator/analytics/summary"));
        assert!(!matches_path("/api/creator/analytics2"));
    }

    #[test]
    fn not_connected_and_error_mapping_preserve_status_and_redaction() {
        let err = not_connected_or_sample(false, "30d", 30, 1130, None).unwrap_err();
        assert_eq!((err.status, err.body["message"].as_str()), (404, Some(pg_ca::NOT_CONNECTED_MESSAGE)));
        assert!(has_private_no_store(&err));
        let mock = not_connected_or_sample(true, "7d", 7, 1107, Some("series-starfall")).unwrap();
        assert_eq!((mock["mock"].as_bool(), mock["period"].as_str()), (Some(true), Some("7d")));
        let bad = map_pg_rw_error(PgRwError::BadRequest(pg_ca::INVALID_PERIOD_MESSAGE.into()));
        assert_eq!(bad.status, 400);
        assert!(has_private_no_store(&bad));
        let nf = map_pg_rw_error(PgRwError::NotFound(pg_ca::NOT_CONNECTED_MESSAGE.into()));
        assert_eq!(nf.status, 404);
        assert!(has_private_no_store(&nf));
        let unavail = map_pg_rw_error(PgRwError::Unavailable("conn failed".into()));
        assert_eq!((unavail.status, unavail.body["capability"].as_str()), (503, Some("creator-analytics")));
    }

    #[test]
    fn resolves_catalog_series_and_builds_zero_view_real_episode_payload() {
        let catalog = CatalogStore::new();
        catalog.seed_for_test(vec![]);
        let missing_err = resolve_catalog_series(&catalog, None).unwrap_err();
        assert_eq!(missing_err.status, 404);
        assert!(has_private_no_store(&missing_err));
        let title: CatalogTitle = serde_json::from_value(json!({ "id": "t-1", "slug": "midnight-diner", "type": "webtoon", "title": "심야식당" })).unwrap();
        catalog.seed_for_test(vec![title]);
        let (_, id, slug) = resolve_catalog_series(&catalog, Some("midnight-diner")).unwrap();
        assert_eq!((id.as_str(), slug.as_str()), ("t-1", "midnight-diner"));
        let not_found_err = resolve_catalog_series(&catalog, Some("missing")).unwrap_err();
        assert_eq!(not_found_err.status, 404);
        assert!(has_private_no_store(&not_found_err));
        let eps = vec![
            TitleEpisodeItem { number: 1, title: "첫 손님".into(), published_at: "2026-09-01".into(), thumbnail_url: "/ep1.jpg".into(), likes: None, status: Some("published".into()) },
            TitleEpisodeItem { number: 2, title: "두 번째 손님".into(), published_at: "2026-09-08".into(), thumbnail_url: "/ep2.jpg".into(), likes: None, status: Some("published".into()) },
        ];
        let payload = build_pg17_payload("30d", 1_700_000_000_000, &slug, &eps, vec![json!({ "id": "midnight-diner", "title": "심야식당", "episodeCount": 2 })], Pg17WindowStats { detail_views: 0, prev_detail_views: 0, ep_views: BTreeMap::new(), prev_ep_views: BTreeMap::new(), src_rows: vec![] });
        assert_eq!((payload["mock"].as_bool(), payload["kpis"][0]["value"].as_u64()), (Some(false), Some(0)));
        assert_eq!(payload["episodes"].as_array().unwrap().len(), 2);
        assert_eq!((payload["episodes"][0]["title"].as_str(), payload["episodes"][0]["publishedAt"].as_str(), payload["episodes"][0]["views"].as_u64()), (Some("첫 손님"), Some("2026-09-01"), Some(0)));
        assert_eq!(payload["series"][0]["episodeCount"], 2);
    }

    #[test]
    fn pg17_intercept_gate_fail_closed_and_d1_proxy_passthrough() {
        let disabled = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        assert!(!should_intercept_pg17(&disabled));
        let req = make_req("/api/creator/analytics?period=30d");
        let anon = make_ctx(None);
        let unauth_err = handle_with_state_for_mode(&req, &anon, &disabled, pg_ca::TrafficAnalyticsStoreMode::Postgres)
            .err()
            .expect("expected 401");
        assert_eq!(unauth_err.status, 401);
        assert!(has_private_no_store(&unauth_err));

        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.rust_pg17_domains.insert("creator-analytics".into());
        let mut enabled_no_pool =
            CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        assert!(should_intercept_pg17_for_mode(&enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::Postgres));
        assert!(!should_intercept_pg17_for_mode(&enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::D1));
        assert!(!should_intercept_pg17_for_mode(&enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::Unsupported));

        let err_pg = handle_with_state_for_mode(&req, &anon, &enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::Postgres)
            .err()
            .expect("expected 503");
        assert_eq!(err_pg.status, 503);
        let err_d1_no_upstream = handle_with_state_for_mode(&req, &anon, &enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::D1)
            .err()
            .expect("expected 503");
        assert_eq!(err_d1_no_upstream.status, 503);

        enabled_no_pool.config.legacy_api_upstream_url = Some("http://127.0.0.1:3001".into());
        match handle_with_state_for_mode(&req, &anon, &enabled_no_pool, pg_ca::TrafficAnalyticsStoreMode::D1) {
            Ok(None) => {}
            Ok(Some(res)) => panic!("expected Ok(None) passthrough, got {}", res.status),
            Err(err) => panic!("expected Ok(None) passthrough, got err {}", err.status),
        }

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://op:caPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        let mut pure_d1 = enabled_no_pool;
        pure_d1.config.legacy_api_upstream_url = None;
        pure_d1.pg_rw = Some(Arc::new(pool));
        let user = make_ctx(Some("creator-1"));
        let d1_404 = handle_with_state_for_mode(&req, &user, &pure_d1, pg_ca::TrafficAnalyticsStoreMode::D1)
            .err()
            .expect("expected 404");
        assert_eq!(d1_404.status, 404);
        assert!(has_private_no_store(&d1_404));
        let sample_req = make_req("/api/creator/analytics?period=30d&sample=1");
        match handle_with_state_for_mode(&sample_req, &user, &pure_d1, pg_ca::TrafficAnalyticsStoreMode::D1) {
            Ok(Some(res)) => {
                assert_eq!(res.status, 200);
                let ResponseBody::Bytes(bytes) = res.body else { panic!("expected bytes body"); };
                let val: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(val["mock"].as_bool(), Some(true));
            }
            Ok(None) => panic!("expected mock 200"),
            Err(err) => panic!("expected mock 200, got err {}", err.status),
        }
    }
}
