#![forbid(unsafe_code)]
//! 관리자 Me·전역 설정(`app_setting`)·대시보드·감사 로그·시스템 헬스/점검/세션 무효화·벤치마크(9개) PG 17 저장소.

use std::future::Future;
use std::sync::OnceLock;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use super::sql;
use super::{
    append_audit_utc_tx, decode_err, map_admin_pg_error, normalize_like_filter,
    parse_bool_lenient, parse_clamped_usize, require_actor_client_with_tier, require_admin_tx,
    require_staff_client, AdminAccessTier, DEFAULT_CURRENCY,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

static PROCESS_START: OnceLock<Instant> = OnceLock::new();

pub const APP_CONFIG_KEY: &str = "config";
pub const DEFAULT_MAINTENANCE_MESSAGE: &str = "시스템 점검 중이에요.";
pub const MAX_MAINTENANCE_MESSAGE_CHARS: usize = 500;
pub const CONFIG_BOOLEAN_FIELDS: [&str; 8] = [
    "monetizationEnabled", "authKakao", "authNaver", "showCovers",
    "showPricing", "showAvailability", "showSynopsis", "showRelatedInfo",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub monetization_enabled: bool,
    pub billing_mode: String,
    pub auth_kakao: bool,
    pub auth_naver: bool,
    pub show_covers: bool,
    pub show_pricing: bool,
    pub show_availability: bool,
    pub show_synopsis: bool,
    pub show_related_info: bool,
    pub maintenance_mode_enabled: bool,
    pub maintenance_message: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            monetization_enabled: false,
            billing_mode: "free".to_string(),
            auth_kakao: false,
            auth_naver: false,
            show_covers: true,
            show_pricing: true,
            show_availability: true,
            show_synopsis: true,
            show_related_info: true,
            maintenance_mode_enabled: false,
            maintenance_message: DEFAULT_MAINTENANCE_MESSAGE.to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AuditLogQuery {
    pub action: Option<String>,
    pub admin_id: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

fn uptime_seconds() -> u64 {
    PROCESS_START.get_or_init(Instant::now).elapsed().as_secs()
}

pub fn sanitize_app_config(raw: Option<&Value>) -> AppConfig {
    let mut cfg = AppConfig::default();
    let Some(obj) = raw.and_then(Value::as_object) else { return cfg; };
    let b = |k: &str, def: bool| obj.get(k).and_then(Value::as_bool).unwrap_or(def);
    cfg.monetization_enabled = b("monetizationEnabled", cfg.monetization_enabled);
    if let Some(mode @ ("free" | "paid")) = obj.get("billingMode").and_then(Value::as_str) {
        cfg.billing_mode = mode.to_string();
    }
    cfg.auth_kakao = b("authKakao", cfg.auth_kakao);
    cfg.auth_naver = b("authNaver", cfg.auth_naver);
    cfg.show_covers = b("showCovers", cfg.show_covers);
    cfg.show_pricing = b("showPricing", cfg.show_pricing);
    cfg.show_availability = b("showAvailability", cfg.show_availability);
    cfg.show_synopsis = b("showSynopsis", cfg.show_synopsis);
    cfg.show_related_info = b("showRelatedInfo", cfg.show_related_info);
    cfg.maintenance_mode_enabled = b("maintenanceModeEnabled", cfg.maintenance_mode_enabled);
    if let Some(msg) = obj.get("maintenanceMessage").and_then(Value::as_str) {
        let trimmed: String = msg.trim().chars().take(MAX_MAINTENANCE_MESSAGE_CHARS).collect();
        if !trimmed.is_empty() && !trimmed.contains('\0') {
            cfg.maintenance_message = trimmed;
        }
    }
    cfg
}

pub fn validate_config_bool_patch(body: &Value) -> Result<Map<String, Value>, PgRwError> {
    let obj = body
        .as_object()
        .ok_or_else(|| PgRwError::BadRequest("설정 변경 본문은 객체여야 해요.".to_string()))?;
    let unknown: Vec<&str> = obj
        .keys()
        .map(String::as_str)
        .filter(|k| !CONFIG_BOOLEAN_FIELDS.contains(k))
        .collect();
    if !unknown.is_empty() {
        return Err(PgRwError::BadRequest(format!(
            "지원하지 않는 설정 필드예요: {}",
            unknown.join(", ")
        )));
    }
    let mut applied = Map::new();
    for field in CONFIG_BOOLEAN_FIELDS {
        let Some(val) = obj.get(field) else { continue; };
        let b = val.as_bool().ok_or_else(|| {
            PgRwError::BadRequest(format!("{field} 값은 true 또는 false여야 해요."))
        })?;
        applied.insert(field.to_string(), Value::Bool(b));
    }
    if applied.is_empty() {
        return Err(PgRwError::BadRequest("변경할 설정을 1개 이상 전달해 주세요.".to_string()));
    }
    Ok(applied)
}

pub fn apply_config_bool_patch(base: &AppConfig, applied: &Map<String, Value>) -> AppConfig {
    let mut next = base.clone();
    for (field, val) in applied {
        let Some(b) = val.as_bool() else { continue; };
        match field.as_str() {
            "monetizationEnabled" => next.monetization_enabled = b,
            "authKakao" => next.auth_kakao = b,
            "authNaver" => next.auth_naver = b,
            "showCovers" => next.show_covers = b,
            "showPricing" => next.show_pricing = b,
            "showAvailability" => next.show_availability = b,
            "showSynopsis" => next.show_synopsis = b,
            "showRelatedInfo" => next.show_related_info = b,
            _ => {}
        }
    }
    next
}

pub fn validate_maintenance_payload(body: &Value) -> Result<(bool, String), PgRwError> {
    let obj = body
        .as_object()
        .ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let enabled = obj
        .get("enabled")
        .and_then(Value::as_bool)
        .ok_or_else(|| PgRwError::BadRequest("enabled 값은 true 또는 false여야 해요.".to_string()))?;
    let message = match obj.get("message") {
        None | Some(Value::Null) => DEFAULT_MAINTENANCE_MESSAGE.to_string(),
        Some(Value::String(s)) if !s.contains('\0') => {
            s.trim().chars().take(MAX_MAINTENANCE_MESSAGE_CHARS).collect()
        }
        Some(_) => return Err(PgRwError::BadRequest("점검 메시지는 문자열이어야 해요.".to_string())),
    };
    let final_msg = if message.is_empty() { DEFAULT_MAINTENANCE_MESSAGE.to_string() } else { message };
    Ok((enabled, final_msg))
}

async fn read_app_config_client(client: &PgRwClient<'_>) -> Result<AppConfig, PgRwError> {
    let key = APP_CONFIG_KEY;
    let row = client.query_opt(sql::SELECT_APP_SETTING_SQL, &[&key]).await.map_err(map_admin_pg_error)?;
    let raw: Option<Value> = match row { Some(r) => r.try_get(0).map_err(decode_err)?, None => None };
    Ok(sanitize_app_config(raw.as_ref()))
}

async fn update_app_config_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
    mutate: impl FnOnce(AppConfig) -> (AppConfig, &'static str, &'static str, Value),
) -> Result<AppConfig, PgRwError> {
    let actor = require_admin_tx(tx, actor_id, AdminAccessTier::AdminMutation).await?;
    let key = APP_CONFIG_KEY;
    tx.execute(sql::ADVISORY_LOCK_APP_SETTING_SQL, &[&key]).await.map_err(map_admin_pg_error)?;
    let row = tx.query_opt(sql::SELECT_APP_SETTING_SQL, &[&key]).await.map_err(map_admin_pg_error)?;
    let raw: Option<Value> = match row { Some(r) => r.try_get(0).map_err(decode_err)?, None => None };
    let (next, action, target_type, details) = mutate(sanitize_app_config(raw.as_ref()));
    let encoded = serde_json::to_value(&next)
        .map_err(|_| PgRwError::Unavailable("config serialize failed".to_string()))?;
    tx.execute(sql::UPSERT_APP_SETTING_UTC_SQL, &[&key, &encoded]).await.map_err(map_admin_pg_error)?;
    append_audit_utc_tx(tx, &actor, action, target_type, None, &details).await?;
    Ok(next)
}

/// `GET /api/admin/me` — 활성 스태프 본인 정보 및 권한 요약 (비잠금 읽기 전용).
pub fn get_admin_me(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let actor = require_staff_client(&client, &uid).await?;
            let is_full = actor.role == "admin";
            Ok(json!({
                "id": actor.id, "name": actor.name, "email": actor.email, "role": actor.role,
                "permissions": {
                    "scope": if is_full { "full" } else { "moderation" },
                    "canManageMonetization": is_full, "canManageCommunity": true,
                },
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            }))
        })
    })
}

/// `GET /api/admin/config` — 전역 `app_setting['config']` 조회 (비잠금 읽기 전용).
pub fn get_config(pool: &PgRwPool, actor_id: &str) -> Result<AppConfig, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            read_app_config_client(&client).await
        })
    })
}

/// `POST /api/admin/config` — `admin` 단독 8개 불리언 토글 갱신 + naive UTC 감사 기록.
pub fn set_config(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<AppConfig, PgRwError> {
    let uid = actor_id.to_string();
    let applied = validate_config_bool_patch(body)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            update_app_config_tx(tx, &uid, move |cur| {
                let next = apply_config_bool_patch(&cur, &applied);
                (next, "CONFIG_UPDATE", "config", Value::Object(applied))
            }).await
        })
    })
}

async fn query_i64(client: &PgRwClient<'_>, q: &str, params: &[&(dyn ToSql + Sync)]) -> Result<i64, PgRwError> {
    client.query_opt(q, params).await.map_err(map_admin_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose().map(|o| o.unwrap_or(0))
}

async fn query_dashboard_client(client: &PgRwClient<'_>, days: i32) -> Result<Value, PgRwError> {
    let counts = client.query_opt(sql::DASHBOARD_COUNTS_SQL, &[]).await.map_err(map_admin_pg_error)?
        .ok_or_else(|| PgRwError::Unavailable("dashboard counts missing".to_string()))?;
    let active_7d = query_i64(client, sql::DASHBOARD_ACTIVE_USERS_SQL, &[&7_i32]).await?;
    let active_period = query_i64(client, sql::DASHBOARD_ACTIVE_USERS_SQL, &[&days]).await?;
    let activity_count = query_i64(client, sql::DASHBOARD_ACTIVITY_COUNTS_SQL, &[&days]).await?;
    let rev = client.query_opt(sql::DASHBOARD_REVENUE_SUMMARY_SQL, &[&days]).await.map_err(map_admin_pg_error)?
        .ok_or_else(|| PgRwError::Unavailable("dashboard revenue missing".to_string()))?;
    let c = |i: usize| counts.try_get::<_, i64>(i).map_err(decode_err);
    let r = |i: usize| rev.try_get::<_, i64>(i).map_err(decode_err);
    Ok(json!({
        "updatedAt": counts.try_get::<_, String>(10).map_err(decode_err)?,
        "users": { "total": c(0)?, "activeLast7d": active_7d, "activeLast30d": active_period, "admins": c(1)?, "creators": c(2)? },
        "community": { "fanPosts": c(3)?, "fanReplies": c(4)?, "reviewReplies": c(5)?, "reviews": c(6)?, "userActivity": activity_count },
        "monetization": {
            "planCount": c(7)?, "activePlanCount": c(8)?, "campaignCount": c(9)?,
            "revenuePendingCents": r(0)?, "revenueApprovedCents": r(1)?, "revenuePaidCents": r(2)?,
            "revenueRejectedCents": r(3)?, "revenueRevokedCents": r(4)?,
            "pendingEvents": r(5)?, "approvedEvents": r(6)?, "paidEvents": r(7)?,
            "rejectedEvents": r(8)?, "revokedEvents": r(9)?, "periodDays": days,
        },
        "currency": DEFAULT_CURRENCY,
    }))
}

/// `GET /api/admin/dashboard` — 운영 지표 집계 (비잠금 읽기 전용).
pub fn get_dashboard(pool: &PgRwPool, actor_id: &str, days_raw: Option<&str>) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let days = parse_clamped_usize(days_raw, 30, 1, 365) as i32;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            query_dashboard_client(&client, days).await
        })
    })
}

fn decode_audit_log_row(row: &Row) -> Result<Value, PgRwError> {
    let details: Value = row.try_get(6).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "adminId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "adminEmail": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
        "action": row.try_get::<_, String>(3).map_err(decode_err)?,
        "targetType": row.try_get::<_, String>(4).map_err(decode_err)?,
        "targetId": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
        "details": if details.is_object() { details } else { crate::http_types::json_empty_object() },
        "createdAt": row.try_get::<_, String>(7).map_err(decode_err)?,
    }))
}

async fn query_audit_logs_client(
    client: &PgRwClient<'_>,
    action: Option<String>,
    admin_id: Option<String>,
    search: Option<String>,
    limit: i64,
) -> Result<Value, PgRwError> {
    let rows = client.query(sql::LIST_ADMIN_AUDIT_LOGS_SQL, &[&action, &admin_id, &search, &limit]).await.map_err(map_admin_pg_error)?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows { items.push(decode_audit_log_row(row)?); }
    Ok(json!({ "items": items }))
}

/// `GET /api/admin/audit-logs` — 관리자 감사 로그 조회 (비잠금 읽기 전용).
pub fn get_audit_logs(pool: &PgRwPool, actor_id: &str, query: &AuditLogQuery) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let clean = |s: Option<&str>| s.map(str::trim).filter(|v| !v.is_empty() && !v.contains('\0')).map(str::to_string);
    let action = clean(query.action.as_deref());
    let admin_id = clean(query.admin_id.as_deref());
    let search = normalize_like_filter(query.search.as_deref());
    let limit = query.limit.unwrap_or(50).clamp(1, 200) as i64;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            query_audit_logs_client(&client, action, admin_id, search, limit).await
        })
    })
}

async fn query_system_health_client(client: &PgRwClient<'_>) -> Result<Value, PgRwError> {
    let started = Instant::now();
    let ping_ok = client.query_opt(sql::HEALTH_PING_SQL, &[]).await.is_ok();
    let latency_ms = started.elapsed().as_millis() as u64;
    let counts = client.query_opt(sql::HEALTH_COUNTS_SQL, &[]).await.map_err(map_admin_pg_error)?
        .ok_or_else(|| PgRwError::Unavailable("health counts missing".to_string()))?;
    let cfg = read_app_config_client(client).await?;
    let c = |i: usize| counts.try_get::<_, i64>(i).map_err(decode_err);
    Ok(json!({
        "status": if ping_ok { "healthy" } else { "degraded" },
        "database": { "status": if ping_ok { "ok" } else { "error" }, "latencyMs": latency_ms },
        "counts": { "users": c(0)?, "reviews": c(1)?, "fanPosts": c(2)?, "revenueEvents": c(3)? },
        "maintenance": { "enabled": cfg.maintenance_mode_enabled, "message": cfg.maintenance_message },
        "system": { "uptimeSeconds": uptime_seconds(), "heapUsedMb": 0, "heapTotalMb": 0, "rssMb": 0, "nodeVersion": "rust-core-api" },
        "generatedAt": counts.try_get::<_, String>(4).map_err(decode_err)?,
    }))
}

/// `GET /api/admin/system/health` — DB 지연·핵심 카운트·점검 상태 조회 (비잠금 읽기 전용).
pub fn get_system_health(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            query_system_health_client(&client).await
        })
    })
}

/// `POST /api/admin/system/maintenance` — 점검 모드 토글 (`admin` 단독 + advisory lock + UTC 감사).
pub fn set_maintenance_mode(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<AppConfig, PgRwError> {
    let uid = actor_id.to_string();
    let (enabled, message) = validate_maintenance_payload(body)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            update_app_config_tx(tx, &uid, move |mut next| {
                next.maintenance_mode_enabled = enabled;
                next.maintenance_message = message.clone();
                (next, "SYSTEM_MAINTENANCE", "system", json!({ "enabled": enabled, "message": message }))
            }).await
        })
    })
}

/// `POST /api/admin/system/revoke-sessions` — 전 사용자 `sessionVersion` 증가 + PG `"session"` 삭제 + UTC 감사.
pub fn revoke_all_sessions(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let revoked_users = tx.execute(sql::BUMP_ALL_USERS_SESSION_VERSION_SQL, &[]).await.map_err(map_admin_pg_error)?;
            let deleted_sessions = tx.execute(sql::DELETE_ALL_SESSIONS_SQL, &[]).await.map_err(map_admin_pg_error)?;
            append_audit_utc_tx(
                tx, &actor, "SYSTEM_REVOKE_ALL_SESSIONS", "system", None,
                &json!({ "revokedUsers": revoked_users, "deletedSessions": deleted_sessions }),
            ).await?;
            Ok(json!({
                "ok": true,
                "message": "모든 사용자의 기존 로그인 세션이 무효화됐어요.",
                "revokedUsers": revoked_users,
                "deletedSessions": deleted_sessions,
            }))
        })
    })
}

pub fn percentile_u64(sorted: &[u64], ratio: f64) -> u64 {
    if sorted.is_empty() { return 0; }
    let idx = ((ratio * sorted.len() as f64).ceil() as usize).saturating_sub(1).min(sorted.len() - 1);
    sorted[idx]
}

fn summarize_bench_sample(
    name: &str, iterations: usize, durations: &mut [u64],
    error_count: usize, first_error: Option<String>, sample_size: Option<usize>,
) -> Value {
    let success_count = iterations.saturating_sub(error_count);
    let error_rate = if iterations == 0 { 0.0 } else { ((error_count as f64 / iterations as f64) * 1_000.0).round() / 1_000.0 };
    if success_count == 0 {
        return json!({
            "name": name, "status": "error", "iterations": iterations, "successCount": 0,
            "errorCount": error_count, "errorRate": error_rate, "durationMs": 0,
            "p50Ms": 0, "p95Ms": 0, "p99Ms": 0, "stdDevMs": 0, "minMs": 0, "maxMs": 0,
            "error": first_error.unwrap_or_else(|| "요청이 모두 실패했어요.".to_string()),
        });
    }
    durations.sort_unstable();
    let mean = durations.iter().sum::<u64>() as f64 / durations.len() as f64;
    let var = durations.iter().map(|&v| { let d = v as f64 - mean; d * d }).sum::<f64>() / durations.len() as f64;
    let mut out = json!({
        "name": name, "status": if error_count > 0 { "partial" } else { "ok" },
        "iterations": iterations, "successCount": success_count,
        "errorCount": error_count, "errorRate": error_rate,
        "durationMs": mean.round() as u64,
        "p50Ms": percentile_u64(durations, 0.5), "p95Ms": percentile_u64(durations, 0.95),
        "p99Ms": percentile_u64(durations, 0.99), "stdDevMs": var.sqrt().round() as u64,
        "minMs": durations.first().copied().unwrap_or(0), "maxMs": durations.last().copied().unwrap_or(0),
    });
    if let Some(obj) = out.as_object_mut() {
        if let Some(sz) = sample_size { obj.insert("sampleSize".to_string(), json!(sz)); }
        if error_count > 0 {
            obj.insert("error".to_string(), json!(first_error.unwrap_or_else(|| "일부 요청이 실패했어요.".to_string())));
        }
    }
    out
}

fn redact_bench_error(err: &PgRwError) -> String {
    match err {
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            "데이터베이스 요청을 일시적으로 처리하지 못했어요.".to_string()
        }
        PgRwError::Unauthorized(_) => "관리자 인증이 필요해요.".to_string(),
        PgRwError::Forbidden(_) => "이 항목을 측정할 권한이 없어요.".to_string(),
        PgRwError::NotFound(_) => "측정 대상을 찾지 못했어요.".to_string(),
        PgRwError::BadRequest(_) => "측정 요청 값이 올바르지 않아요.".to_string(),
        PgRwError::Conflict { .. } => "요청 상태 충돌로 측정을 완료하지 못했어요.".to_string(),
        PgRwError::RateLimited(_) => "요청이 너무 많아 측정을 잠시 보류했어요.".to_string(),
    }
}

async fn run_bench_series<F, Fut>(name: &str, iterations: usize, warmup: bool, mut op: F) -> Value
where F: FnMut() -> Fut, Fut: Future<Output = Result<Option<usize>, PgRwError>> {
    if warmup { let _ = op().await; }
    let (mut durations, mut error_count, mut first_error, mut sample_size) = (Vec::with_capacity(iterations), 0_usize, None, None);
    for _ in 0..iterations {
        let start = Instant::now();
        match op().await {
            Ok(sz) => {
                durations.push(start.elapsed().as_millis() as u64);
                if sample_size.is_none() { sample_size = sz; }
            }
            Err(err) => {
                error_count += 1;
                if first_error.is_none() { first_error = Some(redact_bench_error(&err)); }
            }
        }
    }
    summarize_bench_sample(name, iterations, &mut durations, error_count, first_error, sample_size)
}

async fn bench_row_count(client: &PgRwClient<'_>, q: &str, params: &[&(dyn ToSql + Sync)]) -> Result<Option<usize>, PgRwError> {
    Ok(Some(client.query(q, params).await.map_err(map_admin_pg_error)?.len()))
}

/// `GET /api/admin/benchmark` — 12개 관리자 읽기 경로 PG 17 지연 측정 (`admin` 단독, 비잠금).
pub fn get_benchmark(pool: &PgRwPool, actor_id: &str, iterations_raw: Option<&str>, warmup_raw: Option<&str>) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let iterations = parse_clamped_usize(iterations_raw, 3, 1, 10);
    let warmup_val = warmup_raw.map(|s| Value::String(s.to_string()));
    let warmup = parse_bool_lenient(warmup_val.as_ref(), false);
    let started = Instant::now();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_actor_client_with_tier(&client, &uid, AdminAccessTier::AdminMutation).await?;
            let (none_t, none_b, pending): (Option<String>, Option<bool>, Option<String>) = (None, None, Some("pending".to_string()));
            let samples = vec![
                run_bench_series("dashboard_30", iterations, warmup, || async { query_dashboard_client(&client, 30).await.map(|_| None) }).await,
                run_bench_series("revenue_30_pending", iterations, warmup, || async { bench_row_count(&client, sql::LIST_REVENUE_EVENTS_SQL, &[&30_i32, &pending]).await }).await,
                run_bench_series("revenue_30_all", iterations, warmup, || async { bench_row_count(&client, sql::LIST_REVENUE_EVENTS_SQL, &[&30_i32, &none_t]).await }).await,
                run_bench_series("plans", iterations, warmup, || async { bench_row_count(&client, sql::LIST_PLANS_SQL, &[]).await }).await,
                run_bench_series("campaigns", iterations, warmup, || async { bench_row_count(&client, sql::LIST_CAMPAIGNS_SQL, &[&none_t, &none_b, &none_t]).await }).await,
                run_bench_series("users_100", iterations, warmup, || async { bench_row_count(&client, sql::LIST_USERS_CREATED_DESC_SQL, &[&none_t, &none_t, &none_t, &100_i64, &0_i64]).await }).await,
                run_bench_series("promos_100", iterations, warmup, || async { bench_row_count(&client, sql::LIST_PROMOS_SQL, &[]).await }).await,
                run_bench_series("announcements", iterations, warmup, || async { bench_row_count(&client, sql::LIST_ANNOUNCEMENTS_SQL, &[]).await }).await,
                run_bench_series("community_posts_100", iterations, warmup, || async { bench_row_count(&client, sql::BENCH_COUNT_COMMUNITY_POSTS_SQL, &[]).await }).await,
                run_bench_series("audit_logs_100", iterations, warmup, || async { query_audit_logs_client(&client, None, None, None, 100).await.map(|v| v.get("items").and_then(Value::as_array).map(Vec::len)) }).await,
                run_bench_series("system_health", iterations, warmup, || async { query_system_health_client(&client).await.map(|_| None) }).await,
                run_bench_series("config", iterations, warmup, || async { read_app_config_client(&client).await.map(|_| None) }).await,
            ];
            Ok(json!({
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
                "metadata": { "iterations": iterations, "sampleCount": samples.len(), "warmup": warmup, "totalDurationMs": started.elapsed().as_millis() as u64 },
                "samples": samples,
            }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_maintenance_and_benchmark_validate_strictly() {
        let ok = validate_config_bool_patch(&json!({ "monetizationEnabled": true, "authKakao": false })).unwrap();
        let next = apply_config_bool_patch(&AppConfig::default(), &ok);
        assert!(next.monetization_enabled && !next.auth_kakao && next.billing_mode == "free");
        assert!(validate_config_bool_patch(&json!({})).is_err());
        assert!(validate_config_bool_patch(&json!({ "billingMode": "paid" })).is_err());
        assert!(validate_config_bool_patch(&json!({ "authKakao": "false" })).is_err());
        assert_eq!(validate_maintenance_payload(&json!({ "enabled": true, "message": " 점검 중 " })).unwrap(), (true, "점검 중".to_string()));
        assert!(validate_maintenance_payload(&json!({ "enabled": "true" })).is_err());
        assert!(validate_maintenance_payload(&json!({ "enabled": true, "message": "a\0b" })).is_err());

        let mut d = [50_u64, 10, 30, 20, 40];
        let s = summarize_bench_sample("plans", 5, &mut d, 0, None, Some(12));
        assert_eq!((s["status"].as_str(), s["p50Ms"].as_u64(), s["sampleSize"].as_u64()), (Some("ok"), Some(30), Some(12)));
        let err = summarize_bench_sample("plans", 2, &mut [], 2, Some("fail".into()), None);
        assert_eq!((err["status"].as_str(), err["errorRate"].as_f64()), (Some("error"), Some(1.0)));

        let cfg = sanitize_app_config(Some(&json!({ "billingMode": "invalid", "maintenanceMessage": "x".repeat(700), "showCovers": false })));
        assert_eq!((cfg.billing_mode.as_str(), cfg.show_covers, cfg.show_pricing, cfg.maintenance_message.chars().count()), ("free", false, true, MAX_MAINTENANCE_MESSAGE_CHARS));

        let leaked_dsn = format!("{}://admin:s3cr3t@db.internal:5432/toonstudio SQLSTATE 42P01", "postgres");
        let redacted_unavail = redact_bench_error(&PgRwError::Unavailable(leaked_dsn.clone()));
        let redacted_cfg = redact_bench_error(&PgRwError::InvalidConfig(leaked_dsn));
        for msg in [&redacted_unavail, &redacted_cfg] {
            for needle in ["postgres rw unavailable", "s3cr3t", "db.internal", "SQLSTATE", "42P01"] {
                assert!(!msg.contains(needle), "leaked {needle} in {msg}");
            }
        }
        let sample = summarize_bench_sample("plans", 1, &mut [], 1, Some(redacted_unavail), None);
        assert_eq!(sample["error"].as_str(), Some("데이터베이스 요청을 일시적으로 처리하지 못했어요."));
    }
}
