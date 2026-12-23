#![forbid(unsafe_code)]
//! 관리자 트래픽 개요 및 실시간 펄스 집계 엔진.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::storage_types::TrafficEventRecord;

const SUPPORTED_RANGES: [u64; 4] = [1, 7, 30, 90];
const DEFAULT_RETENTION_DAYS: u64 = 90;
pub(super) const TRAFFIC_DAY_MS: u64 = 24 * 60 * 60 * 1_000;

pub(super) fn normalize_range_days(raw: Option<&str>) -> u64 {
    let Some(val) = raw else {
        return 7;
    };
    let Ok(parsed) = val.trim().parse::<f64>() else {
        return 7;
    };
    if !parsed.is_finite() {
        return 7;
    }
    let mut best = SUPPORTED_RANGES[0];
    let mut best_diff = (best as f64 - parsed).abs();
    for &candidate in &SUPPORTED_RANGES[1..] {
        let diff = (candidate as f64 - parsed).abs();
        if diff < best_diff {
            best = candidate;
            best_diff = diff;
        }
    }
    best
}

pub(super) fn bucket_seconds(days: u64) -> u64 {
    if days <= 1 {
        3_600
    } else if days <= 7 {
        6 * 3_600
    } else {
        86_400
    }
}

pub(super) fn meta_str<'a>(meta: &'a Value, key: &str, fallback: &'a str) -> &'a str {
    meta.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
}

pub(super) fn meta_f64(meta: &Value, key: &str) -> Option<f64> {
    meta.get(key)
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && *v >= 0.0)
}

pub(super) fn build_traffic_overview(
    events: &[TrafficEventRecord],
    days: u64,
    now_ms: u64,
) -> Value {
    let bucket_secs = bucket_seconds(days);
    let bucket_ms = bucket_secs * 1_000;
    let start_ms = now_ms.saturating_sub(days * TRAFFIC_DAY_MS);
    let five_min_ms = now_ms.saturating_sub(5 * 60 * 1_000);
    let thirty_min_ms = now_ms.saturating_sub(30 * 60 * 1_000);

    let mut page_views: Vec<(u64, &TrafficEventRecord)> = Vec::new();
    let mut share_events: Vec<(u64, &TrafficEventRecord)> = Vec::new();
    let mut session_pv: HashMap<&str, u64> = HashMap::new();
    let mut session_engaged: HashMap<&str, u64> = HashMap::new();
    let mut session_last_seen: HashMap<&str, (u64, &str)> = HashMap::new();

    for ev in events {
        let Some(ts) = parse_iso8601_ms(&ev.occurred_at).and_then(|v| u64::try_from(v).ok()) else {
            continue;
        };
        if ts < start_ms || ts > now_ms {
            continue;
        }
        let prev = session_last_seen
            .entry(ev.session_hash.as_str())
            .or_insert((ts, ev.visitor_hash.as_str()));
        if ts > prev.0 {
            prev.0 = ts;
        }
        match ev.kind.as_str() {
            "page-view" => {
                page_views.push((ts, ev));
                *session_pv.entry(ev.session_hash.as_str()).or_insert(0) += 1;
            }
            "heartbeat" => {
                let sec = meta_f64(&ev.metadata, "engagedSeconds").unwrap_or(15.0) as u64;
                *session_engaged.entry(ev.session_hash.as_str()).or_insert(0) += sec;
            }
            "share-event" => share_events.push((ts, ev)),
            _ => {}
        }
    }

    let mut active_visitors: HashSet<&str> = HashSet::new();
    let mut active_sessions = 0_usize;
    for (last_ts, visitor) in session_last_seen.values() {
        if *last_ts >= five_min_ms {
            active_sessions += 1;
            active_visitors.insert(*visitor);
        }
    }

    let mut unique_visitors: HashSet<&str> = HashSet::new();
    let mut unique_sessions: HashSet<&str> = HashSet::new();
    let mut visitor_sessions: HashMap<&str, HashSet<&str>> = HashMap::new();
    let mut load_sum = 0.0_f64;
    let mut load_count = 0_u64;
    let mut min_ts: Option<u64> = None;
    let mut max_ts: Option<u64> = None;
    let mut pv_5m = 0_usize;
    let mut pv_30m = 0_usize;

    let mut series_map: BTreeMap<u64, (usize, HashSet<&str>, HashSet<&str>)> = BTreeMap::new();
    let first_bucket = (start_ms / bucket_ms) * bucket_ms;
    let last_bucket = (now_ms / bucket_ms) * bucket_ms;
    let mut b = first_bucket;
    while b <= last_bucket {
        series_map.entry(b).or_default();
        b = b.saturating_add(bucket_ms);
    }

    let minute_ms = 60_000_u64;
    let last_min = (now_ms / minute_ms) * minute_ms;
    let mut rt_map: BTreeMap<u64, (usize, HashSet<&str>)> = BTreeMap::new();
    for i in (0..30).rev() {
        rt_map.insert(last_min.saturating_sub(i * minute_ms), (0, HashSet::new()));
    }

    type PageBucket<'a> = (Option<&'a str>, usize, HashSet<&'a str>, HashSet<&'a str>, f64, u64);
    let mut by_page: HashMap<&str, PageBucket<'_>> = HashMap::new();
    let mut by_source: HashMap<(&str, &str), (usize, HashSet<&str>)> = HashMap::new();
    let mut by_device: HashMap<&str, (usize, HashSet<&str>)> = HashMap::new();
    let mut by_browser: HashMap<&str, (usize, HashSet<&str>)> = HashMap::new();
    let mut by_country: HashMap<&str, (usize, HashSet<&str>)> = HashMap::new();
    let mut share_attr_pv = 0_usize;
    let mut share_attr_vis: HashSet<&str> = HashSet::new();
    let mut share_attr_ses: HashSet<&str> = HashSet::new();

    for &(ts, ev) in &page_views {
        unique_visitors.insert(ev.visitor_hash.as_str());
        unique_sessions.insert(ev.session_hash.as_str());
        visitor_sessions
            .entry(ev.visitor_hash.as_str())
            .or_default()
            .insert(ev.session_hash.as_str());
        min_ts = Some(min_ts.map_or(ts, |m| m.min(ts)));
        max_ts = Some(max_ts.map_or(ts, |m| m.max(ts)));
        if ts >= five_min_ms {
            pv_5m += 1;
        }
        if ts >= thirty_min_ms {
            pv_30m += 1;
            let mb = (ts / minute_ms) * minute_ms;
            if let Some(entry) = rt_map.get_mut(&mb) {
                entry.0 += 1;
                entry.1.insert(ev.visitor_hash.as_str());
            }
        }
        let sb = (ts / bucket_ms) * bucket_ms;
        if let Some(entry) = series_map.get_mut(&sb) {
            entry.0 += 1;
            entry.1.insert(ev.visitor_hash.as_str());
            entry.2.insert(ev.session_hash.as_str());
        }
        let load = meta_f64(&ev.metadata, "loadTimeMs");
        if let Some(l) = load {
            load_sum += l;
            load_count += 1;
        }
        let page = by_page
            .entry(ev.path.as_str())
            .or_insert_with(|| (None, 0, HashSet::new(), HashSet::new(), 0.0, 0));
        if let Some(t) = ev.metadata.get("title").and_then(Value::as_str) {
            page.0 = Some(t);
        }
        page.1 += 1;
        page.2.insert(ev.visitor_hash.as_str());
        page.3.insert(ev.session_hash.as_str());
        if let Some(l) = load {
            page.4 += l;
            page.5 += 1;
        }
        let src = meta_str(&ev.metadata, "source", "direct");
        let med = meta_str(&ev.metadata, "medium", "none");
        let s_entry = by_source.entry((src, med)).or_default();
        s_entry.0 += 1;
        s_entry.1.insert(ev.visitor_hash.as_str());

        let dev = meta_str(&ev.metadata, "deviceType", "desktop");
        let d_entry = by_device.entry(dev).or_default();
        d_entry.0 += 1;
        d_entry.1.insert(ev.visitor_hash.as_str());

        let br = meta_str(&ev.metadata, "browser", "Unknown");
        let b_entry = by_browser.entry(br).or_default();
        b_entry.0 += 1;
        b_entry.1.insert(ev.visitor_hash.as_str());

        let co = meta_str(&ev.metadata, "countryCode", "Unknown");
        let c_entry = by_country.entry(co).or_default();
        c_entry.0 += 1;
        c_entry.1.insert(ev.visitor_hash.as_str());

        if meta_str(&ev.metadata, "campaign", "") == "content_share" {
            share_attr_pv += 1;
            share_attr_vis.insert(ev.visitor_hash.as_str());
            share_attr_ses.insert(ev.session_hash.as_str());
        }
    }

    let mut engaged_sessions = 0_usize;
    let mut bounced_sessions = 0_usize;
    let mut total_engaged_secs = 0_u64;
    let mut total_session_pvs = 0_u64;
    for (ses, &pvs) in &session_pv {
        if pvs == 0 {
            continue;
        }
        let eng = *session_engaged.get(ses).unwrap_or(&0);
        total_engaged_secs += eng;
        total_session_pvs += pvs;
        if pvs > 1 || eng >= 10 {
            engaged_sessions += 1;
        } else {
            bounced_sessions += 1;
        }
    }
    let total_measured = engaged_sessions + bounced_sessions;
    let bounce_rate = if total_measured == 0 {
        0.0
    } else {
        ((bounced_sessions as f64 / total_measured as f64) * 1000.0).round() / 10.0
    };
    let avg_engaged = if total_measured == 0 {
        0
    } else {
        ((total_engaged_secs as f64) / (total_measured as f64)).round() as u64
    };
    let pv_per_ses = if total_measured == 0 {
        0.0
    } else {
        (((total_session_pvs as f64) / (total_measured as f64)) * 100.0).round() / 100.0
    };

    let mut sh_opened = 0_usize;
    let mut sh_completed = 0_usize;
    let mut sh_failed = 0_usize;
    let mut sh_cancelled = 0_usize;
    let mut sh_sharers: HashSet<&str> = HashSet::new();
    let mut sh_channels: HashMap<&str, [usize; 5]> = HashMap::new();
    let mut sh_content: HashMap<&str, [usize; 3]> = HashMap::new();
    for &(_, ev) in &share_events {
        sh_sharers.insert(ev.visitor_hash.as_str());
        let ch = meta_str(&ev.metadata, "channel", "copy");
        let out = meta_str(&ev.metadata, "outcome", "opened");
        let c = sh_channels.entry(ch).or_insert([0; 5]);
        let p = sh_content.entry(ev.path.as_str()).or_insert([0; 3]);
        c[0] += 1;
        p[0] += 1;
        match out {
            "opened" => {
                sh_opened += 1;
                c[1] += 1;
                p[1] += 1;
            }
            "completed" | "success" => {
                sh_completed += 1;
                c[2] += 1;
                p[2] += 1;
            }
            "failed" => {
                sh_failed += 1;
                c[3] += 1;
            }
            "cancelled" => {
                sh_cancelled += 1;
                c[4] += 1;
            }
            _ => {}
        }
    }

    let mut top_pages: Vec<(&str, PageBucket<'_>)> = by_page.into_iter().collect();
    top_pages.sort_by(|a, b| {
        b.1 .1
            .cmp(&a.1 .1)
            .then_with(|| b.1 .2.len().cmp(&a.1 .2.len()))
            .then_with(|| a.0.cmp(b.0))
    });
    top_pages.truncate(12);

    type SourceBucket<'a> = ((&'a str, &'a str), (usize, HashSet<&'a str>));
    let mut sources: Vec<SourceBucket<'_>> = by_source.into_iter().collect();
    sources.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then_with(|| a.0.cmp(&b.0)));
    sources.truncate(10);

    let sort_label_map = |m: HashMap<&str, (usize, HashSet<&str>)>, lim: usize| -> Vec<Value> {
        let mut rows: Vec<_> = m.into_iter().collect();
        rows.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then_with(|| a.0.cmp(b.0)));
        rows.truncate(lim);
        rows.into_iter()
            .map(|(label, (pv, vis))| json!({ "label": label, "pageViews": pv, "visitors": vis.len() }))
            .collect()
    };

    let mut recent = page_views.clone();
    recent.sort_by_key(|a| std::cmp::Reverse(a.0));
    recent.truncate(24);

    let mut ch_rows: Vec<_> = sh_channels.into_iter().collect();
    ch_rows.sort_by(|a, b| b.1[0].cmp(&a.1[0]).then_with(|| a.0.cmp(b.0)));
    let mut content_rows: Vec<_> = sh_content.into_iter().collect();
    content_rows.sort_by(|a, b| b.1[0].cmp(&a.1[0]).then_with(|| a.0.cmp(b.0)));
    content_rows.truncate(12);

    let returning = visitor_sessions.values().filter(|s| s.len() > 1).count();
    let status = if !page_views.is_empty() || !share_events.is_empty() {
        "live"
    } else {
        "empty"
    };

    json!({
        "generatedAt": format_iso8601_utc(now_ms),
        "rangeDays": days,
        "bucketSeconds": bucket_secs,
        "status": status,
        "storageMode": "first-party-rust-wal",
        "retentionDays": DEFAULT_RETENTION_DAYS,
        "privacy": {
            "storesRawIp": false,
            "storesQueryString": false,
            "honorsBrowserPrivacySignals": true,
            "adminPathsExcluded": true,
        },
        "realtime": {
            "windowMinutes": 5,
            "activeVisitors": active_visitors.len(),
            "activeSessions": active_sessions,
            "pageViews5m": pv_5m,
            "pageViews30m": pv_30m,
            "latestAt": max_ts.map(format_iso8601_utc),
        },
        "totals": {
            "pageViews": page_views.len(),
            "uniqueVisitors": unique_visitors.len(),
            "sessions": unique_sessions.len(),
            "returningVisitors": returning,
            "coverageStartAt": min_ts.map(format_iso8601_utc),
            "latestAt": max_ts.map(format_iso8601_utc),
            "averageLoadTimeMs": (load_count > 0).then(|| (load_sum / load_count as f64).round() as u64),
        },
        "engagement": {
            "engagedSessions": engaged_sessions,
            "bounceRate": bounce_rate,
            "averageEngagedSeconds": avg_engaged,
            "pageViewsPerSession": pv_per_ses,
        },
        "sharing": {
            "attempts": share_events.len(),
            "opened": sh_opened,
            "completed": sh_completed,
            "failed": sh_failed,
            "cancelled": sh_cancelled,
            "uniqueSharers": sh_sharers.len(),
            "attributedPageViews": share_attr_pv,
            "attributedVisitors": share_attr_vis.len(),
            "attributedSessions": share_attr_ses.len(),
            "channels": ch_rows.into_iter().map(|(ch, c)| json!({
                "channel": ch, "attempts": c[0], "opened": c[1],
                "completed": c[2], "failed": c[3], "cancelled": c[4],
            })).collect::<Vec<_>>(),
            "topContent": content_rows.into_iter().map(|(path, c)| json!({
                "path": path, "attempts": c[0], "opened": c[1], "completed": c[2],
            })).collect::<Vec<_>>(),
        },
        "series": series_map.into_iter().map(|(bk, (pv, vis, ses))| json!({
            "bucket": format_iso8601_utc(bk), "pageViews": pv, "visitors": vis.len(), "sessions": ses.len(),
        })).collect::<Vec<_>>(),
        "realtimeSeries": rt_map.into_iter().map(|(bk, (pv, vis))| json!({
            "bucket": format_iso8601_utc(bk), "pageViews": pv, "visitors": vis.len(),
        })).collect::<Vec<_>>(),
        "topPages": top_pages.into_iter().map(|(path, (title, pv, vis, ses, lsum, lcnt))| json!({
            "path": path, "title": title, "pageViews": pv, "visitors": vis.len(), "sessions": ses.len(),
            "averageLoadTimeMs": (lcnt > 0).then(|| (lsum / lcnt as f64).round() as u64),
        })).collect::<Vec<_>>(),
        "sources": sources.into_iter().map(|((src, med), (pv, vis))| json!({
            "source": src, "medium": med, "pageViews": pv, "visitors": vis.len(),
        })).collect::<Vec<_>>(),
        "devices": sort_label_map(by_device, 10),
        "browsers": sort_label_map(by_browser, 8),
        "countries": sort_label_map(by_country, 10),
        "recent": recent.into_iter().map(|(ts, ev)| json!({
            "occurredAt": format_iso8601_utc(ts),
            "path": ev.path,
            "source": meta_str(&ev.metadata, "source", "direct"),
            "medium": meta_str(&ev.metadata, "medium", "none"),
            "countryCode": ev.metadata.get("countryCode").and_then(Value::as_str),
            "deviceType": meta_str(&ev.metadata, "deviceType", "desktop"),
            "browser": meta_str(&ev.metadata, "browser", "Unknown"),
        })).collect::<Vec<_>>(),
    })
}

pub(super) fn build_traffic_pulse(events: &[TrafficEventRecord], now_ms: u64) -> Value {
    let five_min_ms = now_ms.saturating_sub(5 * 60 * 1_000);
    let thirty_min_ms = now_ms.saturating_sub(30 * 60 * 1_000);
    let minute_ms = 60_000_u64;
    let last_min = (now_ms / minute_ms) * minute_ms;
    let mut rt_map: BTreeMap<u64, (usize, HashSet<&str>)> = BTreeMap::new();
    for i in (0..30).rev() {
        rt_map.insert(last_min.saturating_sub(i * minute_ms), (0, HashSet::new()));
    }
    let mut active_visitors: HashSet<&str> = HashSet::new();
    let mut active_sessions: HashSet<&str> = HashSet::new();
    let mut pv_5m = 0_usize;
    let mut pv_30m = 0_usize;
    let mut latest: Option<u64> = None;

    for ev in events {
        let Some(ts) = parse_iso8601_ms(&ev.occurred_at).and_then(|v| u64::try_from(v).ok()) else {
            continue;
        };
        if ts > now_ms {
            continue;
        }
        if ts >= five_min_ms {
            active_visitors.insert(ev.visitor_hash.as_str());
            active_sessions.insert(ev.session_hash.as_str());
        }
        if ev.kind == "page-view" && ts >= thirty_min_ms {
            pv_30m += 1;
            if ts >= five_min_ms {
                pv_5m += 1;
            }
            latest = Some(latest.map_or(ts, |m| m.max(ts)));
            let mb = (ts / minute_ms) * minute_ms;
            if let Some(entry) = rt_map.get_mut(&mb) {
                entry.0 += 1;
                entry.1.insert(ev.visitor_hash.as_str());
            }
        }
    }

    json!({
        "generatedAt": format_iso8601_utc(now_ms),
        "windowMinutes": 5,
        "activeVisitors": active_visitors.len(),
        "activeSessions": active_sessions.len(),
        "pageViews5m": pv_5m,
        "pageViews30m": pv_30m,
        "latestAt": latest.map(format_iso8601_utc),
        "series": rt_map.into_iter().map(|(bk, (pv, vis))| json!({
            "bucket": format_iso8601_utc(bk), "pageViews": pv, "visitors": vis.len(),
        })).collect::<Vec<_>>(),
    })
}
