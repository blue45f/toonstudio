//! `creator-analytics` 모듈 핸들러 (`GET /api/creator/analytics`).

use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};

use crate::catalog_store::CatalogStore;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::TrafficEventRecord;

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const DROP_OFF_THRESHOLD_PCT: f64 = 15.0;

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    catalog: &CatalogStore,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Get && req.method != HttpMethod::Head {
        return Ok(None);
    }
    if req.normalized_lower_path != "/api/creator/analytics" {
        return Ok(None);
    }
    if ctx.auth_user.is_none() {
        return Err(ApiError::new(
            401,
            json!({ "message": "로그인이 필요해요." }),
        ));
    }
    let period_raw = req.query_first("period").unwrap_or("");
    let Some((period, days, seed_base)) = parse_period(period_raw) else {
        return Err(ApiError::new(
            400,
            json!({ "message": "period 는 7d, 30d, 90d 중 하나여야 해요." }),
        ));
    };
    let series_id = req
        .query_first("seriesId")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let sample = matches!(req.query_first("sample"), Some("1" | "true"));
    let has_real_source = has_connected_traffic(storage, catalog);
    let body = if has_real_source {
        build_real_analytics(period, days, series_id, storage, catalog)?
    } else if sample {
        build_mock_analytics(period, days, seed_base, series_id)
    } else {
        return Err(ApiError::new(
            404,
            json!({ "message": "실제 집계가 아직 연결되지 않았어요. 작품을 발행하고 독자 반응이 쌓이면 지표가 표시돼요." }),
        ));
    };
    let mut res = HttpResponse::json(200, &body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    Ok(Some(res))
}

fn parse_period(raw: &str) -> Option<(&'static str, u64, u32)> {
    match raw {
        "7d" => Some(("7d", 7, 1107)),
        "30d" => Some(("30d", 30, 1130)),
        "90d" => Some(("90d", 90, 1190)),
        _ => None,
    }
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

fn build_real_analytics(
    period: &str,
    days: u64,
    series_id: Option<&str>,
    storage: &dyn CoreStorage,
    catalog: &CatalogStore,
) -> Result<Value, ApiError> {
    let series_list: Vec<(String, String)> = catalog.snapshot_read(None, |snap| {
        snap.titles
            .iter()
            .filter(|t| !t.slug.trim().is_empty())
            .map(|t| (t.slug.clone(), t.title.clone()))
            .collect()
    });
    let selected = match series_id {
        Some(target) => catalog
            .find_title(None, target)
            .filter(|t| !t.slug.trim().is_empty())
            .map(|t| (t.slug, t.title)),
        None => series_list.first().cloned(),
    };
    let Some((slug, _title)) = selected else {
        return Err(ApiError::new(
            404,
            json!({ "message": "이 시리즈의 실제 집계를 찾을 수 없어요. 공개된 시리즈인지 확인해 주세요." }),
        ));
    };
    let detail_path = format!("/title/{slug}");
    let read_prefix = format!("{detail_path}/read/");
    let now_ms = unix_timestamp_ms();
    let start_ms = now_ms.saturating_sub(days * DAY_MS);
    let prev_start_ms = start_ms.saturating_sub(days * DAY_MS);
    let now_i = i64::try_from(now_ms).unwrap_or(i64::MAX);
    let start_i = i64::try_from(start_ms).unwrap_or(i64::MAX);
    let prev_start_i = i64::try_from(prev_start_ms).unwrap_or(i64::MAX);
    let mut detail_views = 0_u64;
    let mut prev_detail_views = 0_u64;
    let mut ep_views: BTreeMap<u32, u64> = BTreeMap::new();
    let mut prev_ep_views: BTreeMap<u32, u64> = BTreeMap::new();
    let mut src_counts: HashMap<(String, String), u64> = HashMap::new();
    storage.with_traffic_events(&mut |events| {
        for ev in events {
            if ev.kind != "page-view" || is_bot_event(ev) {
                continue;
            }
            let Some(ts) = parse_iso8601_ms(&ev.occurred_at) else {
                continue;
            };
            let is_cur = ts >= start_i && ts < now_i;
            let is_prev = ts >= prev_start_i && ts < start_i;
            if !is_cur && !is_prev {
                continue;
            }
            let matches = ev.path == detail_path || ev.path.starts_with(&read_prefix);
            if !matches {
                continue;
            }
            if ev.path == detail_path {
                if is_cur {
                    detail_views += 1;
                } else {
                    prev_detail_views += 1;
                }
            } else if let Ok(ep) = ev.path[read_prefix.len()..].parse::<u32>() {
                if ep >= 1 {
                    let target = if is_cur {
                        &mut ep_views
                    } else {
                        &mut prev_ep_views
                    };
                    *target.entry(ep).or_insert(0) += 1;
                }
            }
            if is_cur {
                *src_counts.entry(event_source_and_medium(ev)).or_insert(0) += 1;
            }
        }
    });
    let ep_nums: Vec<u32> = ep_views.keys().copied().collect();
    let mut ret_inputs = Vec::with_capacity(ep_nums.len());
    let mut ep_rows = Vec::with_capacity(ep_nums.len());
    let mut sum_ep = 0_u64;
    for ep in ep_nums {
        let views = *ep_views.get(&ep).unwrap_or(&0);
        let label = format!("{ep}화");
        sum_ep += views;
        ret_inputs.push((ep, label.clone(), views));
        ep_rows.push(json!({
            "episode": ep, "title": label, "publishedAt": "", "views": views,
        }));
    }
    let ret_refs: Vec<(u32, &str, u64)> = ret_inputs
        .iter()
        .map(|(e, t, v)| (*e, t.as_str(), *v))
        .collect();
    let (retention, drop_off_episodes) = compute_retention(&ret_refs);
    let total_views = detail_views + sum_ep;
    let prev_total_views = prev_detail_views + prev_ep_views.values().sum::<u64>();
    let mut src_rows: Vec<((String, String), u64)> =
        src_counts.into_iter().filter(|&(_, v)| v > 0).collect();
    src_rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    src_rows.truncate(12);
    let visit_nums: Vec<f64> = src_rows.iter().map(|(_, v)| *v as f64).collect();
    let shares = normalize_shares(&visit_nums);
    let traffic_sources: Vec<Value> = src_rows
        .iter()
        .enumerate()
        .map(|(i, ((src, med), visits))| {
            let (lko, len) = source_labels(src, med);
            json!({
                "source": src, "labelKo": lko, "labelEn": len,
                "visits": visits, "sharePct": shares.get(i).copied().unwrap_or(0.0),
            })
        })
        .collect();
    let series_opts: Vec<Value> = series_list
        .iter()
        .map(|(s, t)| json!({ "id": s, "title": t, "episodeCount": 0 }))
        .collect();
    Ok(json!({
        "seriesId": slug,
        "period": period,
        "generatedAt": format_iso8601_utc(now_ms),
        "mock": false,
        "kpis": [{ "key": "views", "value": total_views, "deltaPct": compute_delta_pct(total_views as f64, prev_total_views as f64) }],
        "retention": retention,
        "trafficSources": traffic_sources,
        "episodes": ep_rows,
        "dropOffEpisodes": drop_off_episodes,
        "series": series_opts,
    }))
}
