#![forbid(unsafe_code)]
//! 관리자 Core Web Vitals(LCP/CLS/INP nearest-rank p75 및 회귀 경보) 집계 엔진.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use super::traffic_aggregation::{meta_f64, meta_str, TRAFFIC_DAY_MS};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;
use crate::storage_types::TrafficEventRecord;

const MIN_WEB_VITALS_SAMPLES: usize = 30;
const REGRESSION_RELATIVE_THRESHOLD: f64 = 0.2;

pub(super) fn parse_web_vitals_device_type(
    req: &HttpRequest,
) -> Result<Option<&'static str>, ApiError> {
    let Some(values) = req.query.get("deviceType") else {
        return Ok(None);
    };
    if values.len() > 1 {
        return Err(ApiError::bad_request("지원하지 않는 기기 조건이에요."));
    }
    match values.first().map(String::as_str) {
        None | Some("all") => Ok(None),
        Some("mobile") => Ok(Some("mobile")),
        Some("desktop") => Ok(Some("desktop")),
        Some("tablet") => Ok(Some("tablet")),
        Some(_) => Err(ApiError::bad_request("지원하지 않는 기기 조건이에요.")),
    }
}

#[derive(Clone, Copy)]
enum VitalMetric {
    Lcp,
    Cls,
    Inp,
}

impl VitalMetric {
    const ALL: [Self; 3] = [Self::Lcp, Self::Cls, Self::Inp];

    fn name(self) -> &'static str {
        match self {
            Self::Lcp => "LCP",
            Self::Cls => "CLS",
            Self::Inp => "INP",
        }
    }

    fn thresholds(self) -> (f64, f64) {
        match self {
            Self::Lcp => (2_500.0, 4_000.0),
            Self::Cls => (0.1, 0.25),
            Self::Inp => (200.0, 500.0),
        }
    }

    fn drift_floor(self) -> f64 {
        match self {
            Self::Lcp => 100.0,
            Self::Cls => 0.02,
            Self::Inp => 20.0,
        }
    }

    fn rate(self, value: f64) -> (&'static str, u8) {
        let (good, poor) = self.thresholds();
        if value <= good {
            ("good", 0)
        } else if value <= poor {
            ("needs-improvement", 1)
        } else {
            ("poor", 2)
        }
    }

    fn round(self, value: f64) -> f64 {
        match self {
            Self::Cls => (value * 10_000.0).round() / 10_000.0,
            Self::Lcp | Self::Inp => value.round(),
        }
    }

    fn format_val(self, value: f64) -> String {
        match self {
            Self::Cls => format!("{value:.2}"),
            Self::Lcp | Self::Inp => format!("{}ms", value.round() as i64),
        }
    }
}

fn nearest_rank_p75(mut values: Vec<f64>) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    values.sort_by(|a, b| a.total_cmp(b));
    let rank = ((0.75 * values.len() as f64).ceil() as usize).max(1);
    values
        .get(rank.saturating_sub(1).min(values.len() - 1))
        .copied()
}

struct MetricSummary {
    metric: VitalMetric,
    samples: usize,
    p75: Option<f64>,
    rating: Option<(&'static str, u8)>,
    status: &'static str,
}

type VitalSample<'a> = (&'a str, Option<f64>, Option<f64>, Option<f64>);

fn summarize_vitals_window(
    samples: &[VitalSample<'_>],
) -> BTreeMap<String, (Vec<MetricSummary>, &'static str)> {
    let mut by_path: BTreeMap<&str, [Vec<f64>; 3]> = BTreeMap::new();
    for &(path, lcp, cls, inp) in samples {
        let entry = by_path.entry(path).or_default();
        if let Some(v) = lcp {
            entry[0].push(v);
        }
        if let Some(v) = cls {
            entry[1].push(v);
        }
        if let Some(v) = inp {
            entry[2].push(v);
        }
    }
    let mut out = BTreeMap::new();
    for (path, [lcps, clss, inps]) in by_path {
        let buckets = [lcps, clss, inps];
        let mut metrics = Vec::with_capacity(3);
        for (m, vals) in VitalMetric::ALL.into_iter().zip(buckets) {
            let count = vals.len();
            if count < MIN_WEB_VITALS_SAMPLES {
                metrics.push(MetricSummary {
                    metric: m,
                    samples: count,
                    p75: None,
                    rating: None,
                    status: "insufficient-data",
                });
            } else {
                let p75 = m.round(nearest_rank_p75(vals).unwrap_or(0.0));
                let rating = m.rate(p75);
                let status = if rating.0 == "good" { "pass" } else { "fail" };
                metrics.push(MetricSummary {
                    metric: m,
                    samples: count,
                    p75: Some(p75),
                    rating: Some(rating),
                    status,
                });
            }
        }
        let path_status = if metrics.iter().any(|m| m.status == "fail") {
            "fail"
        } else if metrics.iter().any(|m| m.status == "insufficient-data") {
            "insufficient-data"
        } else {
            "pass"
        };
        out.insert(path.to_string(), (metrics, path_status));
    }
    out
}

pub(super) fn build_web_vitals_report(
    events: &[TrafficEventRecord],
    days: u64,
    device_type: Option<&str>,
    now_ms: u64,
) -> Value {
    let window_ms = days * TRAFFIC_DAY_MS;
    let cur_start = now_ms.saturating_sub(window_ms);
    let prev_start = now_ms.saturating_sub(window_ms.saturating_mul(2));
    let mut cur_samples = Vec::new();
    let mut prev_samples = Vec::new();

    for ev in events {
        if ev.kind != "web-vitals" || !matches!(ev.path.as_str(), "/" | "/discover") {
            continue;
        }
        if let Some(want) = device_type {
            if meta_str(&ev.metadata, "deviceType", "") != want {
                continue;
            }
        }
        let Some(ts) = parse_iso8601_ms(&ev.occurred_at).and_then(|v| u64::try_from(v).ok()) else {
            continue;
        };
        let tuple = (
            ev.path.as_str(),
            meta_f64(&ev.metadata, "lcpMs"),
            meta_f64(&ev.metadata, "cls"),
            meta_f64(&ev.metadata, "inpMs"),
        );
        if ts >= cur_start && ts <= now_ms {
            cur_samples.push(tuple);
        } else if ts >= prev_start && ts < cur_start {
            prev_samples.push(tuple);
        }
    }

    let current = summarize_vitals_window(&cur_samples);
    let previous = summarize_vitals_window(&prev_samples);
    let mut alerts: Vec<Value> = Vec::new();

    for (path, (cur_metrics, _)) in &current {
        let Some((prev_metrics, _)) = previous.get(path) else {
            continue;
        };
        for (cm, pm) in cur_metrics.iter().zip(prev_metrics.iter()) {
            let (Some(cp), Some(cr), Some(pp), Some(pr)) = (cm.p75, cm.rating, pm.p75, pm.rating)
            else {
                continue;
            };
            if cr.1 > pr.1 {
                alerts.push(json!({
                    "kind": "rating-regression",
                    "severity": if cr.0 == "poor" { "critical" } else { "warning" },
                    "path": path,
                    "metric": cm.metric.name(),
                    "currentP75": cp,
                    "previousP75": pp,
                    "currentRating": cr.0,
                    "previousRating": pr.0,
                    "message": format!(
                        "{path} {} p75가 {}에서 {}로 나빠졌어요.",
                        cm.metric.name(),
                        cm.metric.format_val(pp),
                        cm.metric.format_val(cp),
                    ),
                }));
                continue;
            }
            let growth = cp - pp;
            let rel = if pp > 0.0 { growth / pp } else { 0.0 };
            if growth >= cm.metric.drift_floor() && rel >= REGRESSION_RELATIVE_THRESHOLD {
                alerts.push(json!({
                    "kind": "p75-drift",
                    "severity": "warning",
                    "path": path,
                    "metric": cm.metric.name(),
                    "currentP75": cp,
                    "previousP75": pp,
                    "currentRating": cr.0,
                    "previousRating": pr.0,
                    "message": format!(
                        "{path} {} p75가 {}에서 {}로 {}% 느려졌어요.",
                        cm.metric.name(),
                        cm.metric.format_val(pp),
                        cm.metric.format_val(cp),
                        (rel * 100.0).round() as i64,
                    ),
                }));
            }
        }
    }

    let overall_status = if !alerts.is_empty() {
        "regressed"
    } else if current.is_empty() || current.values().all(|(_, st)| *st == "insufficient-data") {
        "insufficient-data"
    } else {
        "ok"
    };

    let paths_json: Vec<Value> = current
        .into_iter()
        .map(|(path, (metrics, st))| {
            json!({
                "path": path,
                "status": st,
                "metrics": metrics.into_iter().map(|m| json!({
                    "metric": m.metric.name(),
                    "samples": m.samples,
                    "p75": m.p75,
                    "rating": m.rating.map(|r| r.0),
                    "status": m.status,
                })).collect::<Vec<_>>(),
            })
        })
        .collect();

    json!({
        "generatedAt": format_iso8601_utc(now_ms),
        "windowDays": days,
        "deviceType": device_type.unwrap_or("all"),
        "status": overall_status,
        "paths": paths_json,
        "alerts": alerts,
    })
}
