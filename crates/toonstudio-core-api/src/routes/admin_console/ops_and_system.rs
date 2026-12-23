#![forbid(unsafe_code)]
//! 관리자 Me·전역 설정·대시보드·감사 로그·시스템 헬스/점검/세션 무효화·벤치마크(9개) 핸들러.

use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, bad_request_with_error, collect_known_user_ids, json_no_store,
    parse_bool_lenient, parse_positive_usize, require_admin_actor, require_body_object,
    require_command_bool, resolve_effective_user, AdminAccessTier, DAY_MS,
};
use super::moderation_and_content::list_community_posts_value;
use super::plans_and_campaigns::{get_campaigns_value, get_plans_value};
use super::promos_announcements_security::{announcements_value, promos_value};
use super::revenue_ledger::{get_revenue_value, summarize_revenue_since};
use super::types::{AdminConsoleLedger, AuditLogRecord};
use super::users_and_revenue::list_users_value;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

static PROCESS_START: OnceLock<Instant> = OnceLock::new();

const CONFIG_BOOLEAN_FIELDS: [&str; 8] = [
    "monetizationEnabled",
    "authKakao",
    "authNaver",
    "showCovers",
    "showPricing",
    "showAvailability",
    "showSynopsis",
    "showRelatedInfo",
];

fn uptime_seconds() -> u64 {
    PROCESS_START.get_or_init(Instant::now).elapsed().as_secs()
}

pub(super) fn handle_get_me(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let is_full_admin = actor.role == "admin";
        Ok(json!({
            "id": actor.id,
            "name": actor.name,
            "email": actor.email,
            "role": actor.role,
            "permissions": {
                "scope": if is_full_admin { "full" } else { "moderation" },
                "canManageMonetization": is_full_admin,
                "canManageCommunity": true,
            },
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_get_config(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(serde_json::to_value(state.storage.get_app_config()).unwrap_or_else(|_| json!({})))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_set_config(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)
            .map_err(|_| bad_request_with_error("설정 변경 본문은 객체여야 해요."))?;

        let unknown: Vec<&str> = map
            .keys()
            .map(String::as_str)
            .filter(|k| !CONFIG_BOOLEAN_FIELDS.contains(k))
            .collect();
        if !unknown.is_empty() {
            return Err(bad_request_with_error(&format!(
                "지원하지 않는 설정 필드예요: {}",
                unknown.join(", ")
            )));
        }

        let mut cfg = state.storage.get_app_config();
        let mut applied = serde_json::Map::new();
        for field in CONFIG_BOOLEAN_FIELDS {
            if !map.contains_key(field) {
                continue;
            }
            let val = require_command_bool(map.get(field), field)?;
            match field {
                "monetizationEnabled" => cfg.monetization_enabled = val,
                "authKakao" => cfg.auth_kakao = val,
                "authNaver" => cfg.auth_naver = val,
                "showCovers" => cfg.show_covers = val,
                "showPricing" => cfg.show_pricing = val,
                "showAvailability" => cfg.show_availability = val,
                "showSynopsis" => cfg.show_synopsis = val,
                "showRelatedInfo" => cfg.show_related_info = val,
                _ => {}
            }
            applied.insert(field.to_string(), Value::Bool(val));
        }
        if applied.is_empty() {
            return Err(bad_request_with_error(
                "변경할 설정을 1개 이상 전달해 주세요.",
            ));
        }

        state
            .storage
            .set_app_config(cfg.clone())
            .map_err(|_| database_unavailable_503("admin.config"))?;
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "CONFIG_UPDATE",
            "config",
            None,
            Value::Object(applied),
            &now_iso,
        );
        Ok(serde_json::to_value(cfg).unwrap_or_else(|_| json!({})))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn dashboard_value(
    state: &CoreState,
    data: &AdminConsoleLedger,
    actor_id: &str,
    days_raw: Option<&str>,
) -> Value {
    let days = parse_positive_usize(days_raw, 30, 1, 365);
    let now_ms = unix_timestamp_ms();
    let active_from = now_ms.saturating_sub((days as u64) * DAY_MS) as i64;
    let active_from_7d = now_ms.saturating_sub(7 * DAY_MS) as i64;

    let known_ids = collect_known_user_ids(state, data, &[actor_id]);
    let mut total_users = 0_u64;
    let mut admins = 0_u64;
    let mut creators = 0_u64;
    for uid in &known_ids {
        if let Some(u) = resolve_effective_user(state, data, uid) {
            total_users += 1;
            if u.role == "admin" {
                admins += 1;
            } else if u.role == "creator" {
                creators += 1;
            }
        }
    }

    let mut active_7d: HashSet<&str> = HashSet::new();
    let mut active_period: HashSet<&str> = HashSet::new();
    let mut activity_count = 0_u64;
    for p in data.community_posts.values() {
        let ts = parse_iso8601_ms(&p.created_at).unwrap_or(0);
        if ts >= active_from_7d {
            active_7d.insert(p.user_id.as_str());
        }
        if ts >= active_from {
            active_period.insert(p.user_id.as_str());
            activity_count += 1;
        }
    }
    for c in data.moderation_comments.values() {
        let ts = parse_iso8601_ms(&c.created_at).unwrap_or(0);
        if ts >= active_from_7d {
            active_7d.insert(c.user_id.as_str());
        }
        if ts >= active_from {
            active_period.insert(c.user_id.as_str());
            activity_count += 1;
        }
    }
    for r in data.moderation_reviews.values() {
        let ts = parse_iso8601_ms(&r.created_at).unwrap_or(0);
        if ts >= active_from_7d {
            active_7d.insert(r.user_id.as_str());
        }
        if ts >= active_from {
            active_period.insert(r.user_id.as_str());
            activity_count += 1;
        }
    }

    let rev = summarize_revenue_since(data, active_from);
    let active_plan_count = data.plans.values().filter(|p| p.is_active).count();

    json!({
        "updatedAt": format_iso8601_utc(now_ms),
        "users": {
            "total": total_users,
            "activeLast7d": active_7d.len(),
            "activeLast30d": active_period.len(),
            "admins": admins,
            "creators": creators,
        },
        "community": {
            "fanPosts": data.community_posts.len(),
            "fanReplies": data.moderation_comments.len(),
            "reviewReplies": 0,
            "reviews": data.moderation_reviews.len(),
            "userActivity": activity_count,
        },
        "monetization": {
            "planCount": data.plans.len(),
            "activePlanCount": active_plan_count,
            "campaignCount": data.campaigns.len(),
            "revenuePendingCents": rev.pending_amount,
            "revenueApprovedCents": rev.approved_amount,
            "revenuePaidCents": rev.paid_amount,
            "revenueRejectedCents": rev.rejected_amount,
            "revenueRevokedCents": rev.revoked_amount,
            "pendingEvents": rev.pending_events,
            "approvedEvents": rev.approved_events,
            "paidEvents": rev.paid_events,
            "rejectedEvents": rev.rejected_events,
            "revokedEvents": rev.revoked_events,
            "periodDays": days,
        },
        "currency": "KRW",
    })
}

pub(super) fn handle_get_dashboard(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(dashboard_value(state, data, &actor.id, req.query_first("days")))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn audit_logs_value(data: &AdminConsoleLedger, req: Option<&HttpRequest>) -> Value {
    let limit = parse_positive_usize(req.and_then(|r| r.query_first("limit")), 50, 1, 200);
    let action_filter = req.and_then(|r| r.query_first("action")).unwrap_or("").trim();
    let admin_filter = req.and_then(|r| r.query_first("adminId")).unwrap_or("").trim();
    let search = req
        .and_then(|r| r.query_first("search"))
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    let mut rows: Vec<&AuditLogRecord> = data
        .audit_logs
        .iter()
        .rev()
        .filter(|log| {
            if !action_filter.is_empty() && log.action != action_filter {
                return false;
            }
            if !admin_filter.is_empty() && log.admin_id != admin_filter {
                return false;
            }
            if !search.is_empty() {
                let email = log.admin_email.as_deref().unwrap_or("").to_ascii_lowercase();
                if !log.action.to_ascii_lowercase().contains(&search)
                    && !email.contains(&search)
                    && !log.target_type.to_ascii_lowercase().contains(&search)
                {
                    return false;
                }
            }
            true
        })
        .take(limit)
        .collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta)
    });
    json!({ "items": rows })
}

pub(super) fn handle_get_audit_logs(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(audit_logs_value(data, Some(req)))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn system_health_value(
    state: &CoreState,
    data: &AdminConsoleLedger,
    actor_id: &str,
) -> Value {
    let start = Instant::now();
    let ready = state.storage.is_ready();
    let latency_ms = start.elapsed().as_millis() as u64;
    let config = state.storage.get_app_config();
    let user_count = collect_known_user_ids(state, data, &[actor_id]).len();
    json!({
        "status": if ready { "healthy" } else { "degraded" },
        "database": {
            "status": if ready { "ok" } else { "error" },
            "latencyMs": latency_ms,
        },
        "counts": {
            "users": user_count,
            "reviews": data.moderation_reviews.len(),
            "fanPosts": data.community_posts.len(),
            "revenueEvents": data.revenue_ledger.len(),
        },
        "maintenance": {
            "enabled": config.maintenance_mode_enabled,
            "message": config.maintenance_message,
        },
        "system": {
            "uptimeSeconds": uptime_seconds(),
            "heapUsedMb": 0,
            "heapTotalMb": 0,
            "rssMb": 0,
            "nodeVersion": "rust-core-api",
        },
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
    })
}

pub(super) fn handle_get_system_health(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(system_health_value(state, data, &actor.id))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_set_maintenance_mode(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let enabled = require_command_bool(map.get("enabled"), "enabled")?;
        let message = match map.get("message") {
            None | Some(Value::Null) => "시스템 점검 중이에요.".to_string(),
            Some(Value::String(s)) => s.chars().take(500).collect(),
            Some(_) => {
                return Err(bad_request_with_error("점검 메시지는 문자열이어야 해요."));
            }
        };

        let mut cfg = state.storage.get_app_config();
        cfg.maintenance_mode_enabled = enabled;
        cfg.maintenance_message = message.clone();
        state
            .storage
            .set_app_config(cfg.clone())
            .map_err(|_| database_unavailable_503("admin.maintenance"))?;
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "SYSTEM_MAINTENANCE",
            "system",
            None,
            json!({ "enabled": enabled, "message": message }),
            &now_iso,
        );
        Ok(serde_json::to_value(cfg).unwrap_or_else(|_| json!({})))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_revoke_all_sessions(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        data.system_session_epoch = data.system_session_epoch.saturating_add(1);
        let floor = data.system_session_epoch.saturating_add(1);
        let storage_revoked = state.storage.revoke_all_user_sessions(floor).unwrap_or(0);
        let known_ids = collect_known_user_ids(state, data, &[&actor.id]);
        let mut extra_revoked = 0usize;
        for uid in &known_ids {
            if uid.starts_with("demo-") {
                continue;
            }
            let needs_bump = state
                .storage
                .find_user_by_id(uid)
                .is_none_or(|u| u.session_version < floor);
            if needs_bump && state.storage.revoke_user_sessions(uid).is_ok() {
                extra_revoked += 1;
            }
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "SYSTEM_REVOKE_ALL_SESSIONS",
            "system",
            None,
            json!({
                "epoch": data.system_session_epoch,
                "minSessionVersion": floor,
                "revokedUsers": storage_revoked.saturating_add(extra_revoked),
            }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "message": "모든 사용자의 기존 로그인 세션이 무효화됐어요.",
        }))
    })?;
    Ok(json_no_store(201, &body))
}

fn percentile_u64(sorted: &[u64], ratio: f64) -> u64 {
    if sorted.is_empty() {
        return 0;
    }
    let idx = ((ratio * sorted.len() as f64).ceil() as usize)
        .saturating_sub(1)
        .min(sorted.len() - 1);
    sorted[idx]
}

fn run_bench_series(
    name: &str,
    iterations: usize,
    warmup: bool,
    mut op: impl FnMut() -> Value,
) -> Value {
    if warmup {
        let _ = op();
    }
    let mut durations = Vec::with_capacity(iterations);
    let mut sample_size: Option<usize> = None;
    for _ in 0..iterations {
        let start = Instant::now();
        let val = op();
        durations.push(start.elapsed().as_millis() as u64);
        if sample_size.is_none() {
            sample_size = val
                .as_array()
                .map(Vec::len)
                .or_else(|| val.get("items").and_then(Value::as_array).map(Vec::len));
        }
    }
    durations.sort_unstable();
    let sum: u64 = durations.iter().sum();
    let mean = if durations.is_empty() {
        0.0
    } else {
        sum as f64 / durations.len() as f64
    };
    let var = if durations.is_empty() {
        0.0
    } else {
        durations
            .iter()
            .map(|&v| {
                let d = v as f64 - mean;
                d * d
            })
            .sum::<f64>()
            / durations.len() as f64
    };
    let mut obj = json!({
        "name": name,
        "status": "ok",
        "iterations": iterations,
        "successCount": iterations,
        "errorCount": 0,
        "errorRate": 0,
        "durationMs": mean.round() as u64,
        "p50Ms": percentile_u64(&durations, 0.5),
        "p95Ms": percentile_u64(&durations, 0.95),
        "p99Ms": percentile_u64(&durations, 0.99),
        "stdDevMs": var.sqrt().round() as u64,
        "minMs": durations.first().copied().unwrap_or(0),
        "maxMs": durations.last().copied().unwrap_or(0),
    });
    if let (Some(sz), Some(m)) = (sample_size, obj.as_object_mut()) {
        m.insert("sampleSize".into(), json!(sz));
    }
    obj
}

pub(super) fn handle_get_benchmark(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let iterations = req
        .query_first("iterations")
        .and_then(|s| s.trim().parse::<f64>().ok())
        .filter(|v| v.is_finite())
        .map(|v| (v.floor() as isize).clamp(1, 10) as usize)
        .unwrap_or(3);
    let warmup = parse_bool_lenient(
        req.query_first("warmup")
            .map(|s| Value::String(s.to_string()))
            .as_ref(),
        false,
    );
    let started = Instant::now();
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let samples = vec![
            run_bench_series("dashboard_30", iterations, warmup, || {
                dashboard_value(state, data, &actor.id, Some("30"))
            }),
            run_bench_series("revenue_30_pending", iterations, warmup, || {
                get_revenue_value(data, Some("30"), Some("pending"))
            }),
            run_bench_series("revenue_30_all", iterations, warmup, || {
                get_revenue_value(data, Some("30"), Some("all"))
            }),
            run_bench_series("plans", iterations, warmup, || get_plans_value(data)),
            run_bench_series("campaigns", iterations, warmup, || {
                get_campaigns_value(state, data, None)
            }),
            run_bench_series("users_100", iterations, warmup, || {
                list_users_value(state, data, &actor.id, req)
                    .unwrap_or_else(|_| json!({ "items": [] }))
            }),
            run_bench_series("promos_100", iterations, warmup, || promos_value(data)),
            run_bench_series("announcements", iterations, warmup, || {
                announcements_value(data)
            }),
            run_bench_series("community_posts_100", iterations, warmup, || {
                list_community_posts_value(state, data, None)
            }),
            run_bench_series("audit_logs_100", iterations, warmup, || {
                audit_logs_value(data, None)
            }),
            run_bench_series("system_health", iterations, warmup, || {
                system_health_value(state, data, &actor.id)
            }),
            run_bench_series("config", iterations, warmup, || {
                serde_json::to_value(state.storage.get_app_config())
                    .unwrap_or_else(|_| json!({}))
            }),
        ];
        Ok(json!({
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            "metadata": {
                "iterations": iterations,
                "sampleCount": samples.len(),
                "warmup": warmup,
                "totalDurationMs": started.elapsed().as_millis() as u64,
            },
            "samples": samples,
        }))
    })?;
    Ok(json_no_store(200, &body))
}
