#![forbid(unsafe_code)]
//! 멤버십 운영 개요 · 알림 읽음 · 정책 변경 이력 · 보류 회수 조회
//! (`/api/membership/operations/*`, `/api/admin/membership/operations/*`).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::domain_store::{run_ledger, Ledger};
use super::CoreState;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms, utc_day_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{membership_operations as pg_ops, PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";
const MB: u64 = 1_000_000;
const GB: u64 = 1_000 * MB;
const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
const DAY_MS: u64 = 86_400_000;
const STORAGE_GRACE_DAYS: u64 = 7;

const ACTIVITY_DAILY_LIMITS: [(&str, u64); 6] = [
    ("creator.work.created", 3),
    ("creator.work.published", 2),
    ("community.post.created", 5),
    ("community.comment.created", 10),
    ("fortune.used", 3),
    ("playground.used", 5),
];

#[derive(Debug, Clone, Copy)]
struct PlanPolicy {
    storage_bytes: u64,
    warning_ratio: f64,
    file_max_bytes: u64,
    daily_upload_max_bytes: u64,
}

fn base_plan_policy(plan_id: &str) -> PlanPolicy {
    match plan_id {
        "creator" => PlanPolicy { storage_bytes: 100 * GB, warning_ratio: 0.8, file_max_bytes: GB, daily_upload_max_bytes: 10 * GB },
        "pro" => PlanPolicy { storage_bytes: 500 * GB, warning_ratio: 0.8, file_max_bytes: 2 * GB, daily_upload_max_bytes: 30 * GB },
        "team" => PlanPolicy { storage_bytes: 1_000 * GB, warning_ratio: 0.8, file_max_bytes: 5 * GB, daily_upload_max_bytes: 100 * GB },
        _ => PlanPolicy { storage_bytes: 10 * GB, warning_ratio: 0.8, file_max_bytes: 250 * MB, daily_upload_max_bytes: 2 * GB },
    }
}

fn plan_rank(plan_id: &str) -> u8 {
    match plan_id { "creator" => 1, "pro" => 2, "team" => 3, _ => 0 }
}

fn is_valid_plan_id(plan_id: &str) -> bool {
    matches!(plan_id, "free" | "creator" | "pro" | "team")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MembershipGrantRecord {
    pub id: String,
    pub user_id: String,
    pub plan_id: String,
    pub source: String,
    pub status: String,
    pub starts_at_ms: u64,
    pub ends_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyOverrideRecord {
    pub active: bool,
    pub value: Value,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageUsageRecord {
    pub work_asset_bytes: u64,
    pub raster_asset_bytes: u64,
    pub generated_object_bytes: u64,
}

impl StorageUsageRecord {
    fn total_bytes(&self) -> u64 {
        self.work_asset_bytes
            .saturating_add(self.raster_asset_bytes)
            .saturating_add(self.generated_object_bytes)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageEventRecord {
    pub user_id: String,
    pub kind: String,
    pub source_key: String,
    pub bytes: u64,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityRewardEventRecord {
    pub user_id: String,
    pub activity: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceStateRecord {
    pub plan_id: String,
    pub status: String,
    pub over_quota_since_ms: Option<u64>,
    pub grace_ends_at_ms: Option<u64>,
    pub last_usage_bytes: u64,
    pub last_limit_bytes: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MembershipNoticeRecord {
    pub id: String,
    pub user_id: String,
    pub notice_type: String,
    pub dedupe_key: String,
    pub payload: Value,
    pub seen_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyChangeRecord {
    pub revision: u64,
    pub key: String,
    pub before_value: Value,
    pub after_value: Value,
    pub before_active: Option<bool>,
    pub after_active: bool,
    pub changed_by: String,
    pub changed_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardReversalRecord {
    pub id: String,
    pub user_id: String,
    pub activity: String,
    pub source_ref: String,
    pub reason: String,
    pub requested_amount: u64,
    pub reversed_amount: u64,
    pub pending_amount: u64,
    pub actor_user_id: Option<String>,
    pub created_at_ms: u64,
}

#[derive(Default, Serialize, Deserialize)]
pub struct MembershipOperationsLedger {
    #[serde(default)]
    pub grants: Vec<MembershipGrantRecord>,
    #[serde(default)]
    pub policy_overrides: BTreeMap<String, PolicyOverrideRecord>,
    #[serde(default)]
    pub storage_usage: BTreeMap<String, StorageUsageRecord>,
    #[serde(default)]
    pub usage_events: Vec<UsageEventRecord>,
    #[serde(default)]
    pub activity_events: Vec<ActivityRewardEventRecord>,
    #[serde(default)]
    pub resource_states: BTreeMap<String, ResourceStateRecord>,
    #[serde(default)]
    pub notices: Vec<MembershipNoticeRecord>,
    #[serde(default)]
    pub policy_changes: Vec<PolicyChangeRecord>,
    #[serde(default)]
    pub reward_reversals: Vec<RewardReversalRecord>,
}

impl Ledger for MembershipOperationsLedger {
    const NAME: &'static str = "membership_operations";

    fn valid(&self) -> bool {
        let mut keys = BTreeSet::new();
        self.grants.iter().all(|g| !g.id.is_empty() && !g.user_id.is_empty() && is_valid_plan_id(&g.plan_id))
            && self.resource_states.values().all(|r| {
                is_valid_plan_id(&r.plan_id)
                    && matches!(r.status.as_str(), "normal" | "warning" | "grace" | "read_only")
            })
            && self.notices.iter().all(|n| {
                !n.id.is_empty() && !n.user_id.is_empty() && !n.dedupe_key.is_empty()
                    && keys.insert((&n.user_id, &n.dedupe_key))
            })
    }
}

enum OpsRoute<'a> {
    Overview,
    MarkNoticeSeen(&'a str),
    PolicyHistory,
    PendingRecoveries,
}

pub(super) fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    if !segs.next().is_some_and(|s| s.eq_ignore_ascii_case("api")) {
        return false;
    }
    match segs.next() {
        Some(s) if s.eq_ignore_ascii_case("membership") => segs
            .next()
            .is_some_and(|s| s.eq_ignore_ascii_case("operations")),
        Some(s) if s.eq_ignore_ascii_case("admin") => {
            segs.next()
                .is_some_and(|s| s.eq_ignore_ascii_case("membership"))
                && segs
                    .next()
                    .is_some_and(|s| s.eq_ignore_ascii_case("operations"))
        }
        _ => false,
    }
}

fn parse_route<'a>(
    method: &HttpMethod,
    lower: &[&'a str],
    orig: &[&'a str],
) -> Option<OpsRoute<'a>> {
    match (method, lower) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "operations", "overview"]) => {
            Some(OpsRoute::Overview)
        }
        (HttpMethod::Patch, ["api", "membership", "operations", "notices", _, "seen"]) => {
            Some(OpsRoute::MarkNoticeSeen(orig.get(4).copied().unwrap_or(lower[4])))
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "admin", "membership", "operations", "policy-history"],
        ) => Some(OpsRoute::PolicyHistory),
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "admin", "membership", "operations", "pending-recoveries"],
        ) => Some(OpsRoute::PendingRecoveries),
        _ => None,
    }
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<MembershipOperationsLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let lower: Vec<&str> = req
        .normalized_lower_path
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    let Some(route) = parse_route(&req.method, lower.as_slice(), orig.as_slice()) else {
        return Ok(None);
    };
    if state.config.is_pg17_domain_enabled("membership-operations") {
        let pool = state.pg_rw.as_deref().ok_or_else(|| {
            private_no_store_err(database_unavailable_503("membership-operations"))
        })?;
        return dispatch_pg17(pool, route, req, ctx).map(Some);
    }
    let now_ms = unix_timestamp_ms();
    match route {
        OpsRoute::Overview => handle_overview(state, ledger, ctx, now_ms),
        OpsRoute::MarkNoticeSeen(nid) => handle_mark_notice_seen(state, ledger, ctx, nid, now_ms),
        OpsRoute::PolicyHistory => handle_policy_history(state, ledger, req, ctx),
        OpsRoute::PendingRecoveries => handle_pending_recoveries(state, ledger, req, ctx),
    }
    .map(Some)
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn require_pg_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| private_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(msg) | PgRwError::InvalidConfig(msg) => {
            let redacted = crate::pg_tls::redact_pg_error_text(&msg, "");
            eprintln!(
                "{}",
                json!({
                    "level": "error",
                    "event": "pg17_membership_operations_error",
                    "message": redacted,
                })
            );
            database_unavailable_503("membership-operations")
        }
    };
    private_no_store_err(mapped)
}

fn dispatch_pg17(
    pool: &PgRwPool,
    route: OpsRoute<'_>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let uid = require_pg_uid(ctx)?;
    let val = match route {
        OpsRoute::Overview => pg_ops::get_overview(pool, uid),
        OpsRoute::MarkNoticeSeen(nid) => pg_ops::mark_notice_seen(pool, uid, nid),
        OpsRoute::PolicyHistory => pg_ops::list_policy_history(pool, uid, req.query_first("limit")),
        OpsRoute::PendingRecoveries => {
            pg_ops::list_pending_recoveries(pool, uid, req.query_first("limit"))
        }
    }
    .map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(&val))
}

fn private_no_store_json(value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE);
    res
}

fn require_actor(state: &CoreState, ctx: &RequestContext) -> Result<super::domain_users::Actor, ApiError> {
    state.domain_actor(ctx)?.ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn require_admin_actor(state: &CoreState, ctx: &RequestContext) -> Result<super::domain_users::Actor, ApiError> {
    let actor = require_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(actor)
}

fn parse_admin_limit(raw: Option<&str>) -> usize {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok())
        .map_or(100, |n| n.clamp(1, 200) as usize)
}

fn kst_day_bounds(now_ms: u64) -> (u64, u64, String) {
    let shifted = now_ms.saturating_add(KST_OFFSET_MS);
    let day_key = utc_day_key(shifted);
    let start_ms = ((shifted / DAY_MS) * DAY_MS).saturating_sub(KST_OFFSET_MS);
    (start_ms, start_ms.saturating_add(DAY_MS), day_key)
}

fn derive_resource_state(
    usage_bytes: u64,
    limit_bytes: u64,
    warning_ratio: f64,
    now_ms: u64,
    existing_over_quota: Option<u64>,
    existing_grace_ends: Option<u64>,
) -> (&'static str, Option<u64>, Option<u64>, bool) {
    if usage_bytes > limit_bytes {
        let over_since = existing_over_quota.unwrap_or(now_ms);
        let grace_ends = existing_grace_ends
            .unwrap_or_else(|| over_since.saturating_add(STORAGE_GRACE_DAYS * DAY_MS));
        let status = if now_ms < grace_ends { "grace" } else { "read_only" };
        return (status, Some(over_since), Some(grace_ends), false);
    }
    let warning = limit_bytes > 0 && (usage_bytes as f64) / (limit_bytes as f64) >= warning_ratio;
    (if warning { "warning" } else { "normal" }, None, None, usage_bytes < limit_bytes)
}

fn overridden_u64(val: Option<&Value>, key: &str, fallback: u64) -> u64 {
    val.and_then(|v| v.get("entitlements"))
        .and_then(|e| e.get(key))
        .and_then(Value::as_u64)
        .unwrap_or(fallback)
}

fn overridden_ratio(val: Option<&Value>, key: &str, fallback: f64) -> f64 {
    val.and_then(|v| v.get("entitlements"))
        .and_then(|e| e.get(key))
        .and_then(Value::as_f64)
        .filter(|r| r.is_finite() && *r > 0.0 && *r <= 1.0)
        .unwrap_or(fallback)
}

impl MembershipOperationsLedger {
    fn ensure_notice(&mut self, user_id: &str, notice_type: &str, dedupe_key: String, payload: Value, now_ms: u64) {
        if self.notices.iter().any(|n| n.user_id == user_id && n.dedupe_key == dedupe_key) {
            return;
        }
        self.notices.push(MembershipNoticeRecord {
            id: random_uuid_v4(),
            user_id: user_id.into(),
            notice_type: notice_type.into(),
            dedupe_key,
            payload,
            seen_at_ms: None,
            created_at_ms: now_ms,
        });
    }

    fn compute_overview(&mut self, user_id: &str, now_ms: u64) -> Value {
        let mut active_grants: Vec<MembershipGrantRecord> = self
            .grants
            .iter()
            .filter(|g| {
                g.user_id == user_id
                    && g.status == "active"
                    && g.starts_at_ms <= now_ms
                    && g.ends_at_ms.is_none_or(|e| e > now_ms)
            })
            .cloned()
            .collect();
        active_grants.sort_by_key(|a| std::cmp::Reverse(a.starts_at_ms));
        let plan_id = active_grants
            .iter()
            .filter(|g| is_valid_plan_id(&g.plan_id))
            .map(|g| g.plan_id.as_str())
            .max_by_key(|p| plan_rank(p))
            .unwrap_or("free")
            .to_string();

        let base = base_plan_policy(&plan_id);
        let ovr = self.policy_overrides.get(&format!("plan:{plan_id}")).filter(|o| o.active).map(|o| &o.value);
        let storage_limit = overridden_u64(ovr, "storage.bytes", base.storage_bytes);
        let warning_ratio = overridden_ratio(ovr, "storage.warningRatio", base.warning_ratio);
        let file_max = overridden_u64(ovr, "upload.file.maxBytes", base.file_max_bytes);
        let daily_limit = overridden_u64(ovr, "upload.daily.maxBytes", base.daily_upload_max_bytes);

        let usage = self.storage_usage.get(user_id).cloned().unwrap_or_default();
        let total = usage.total_bytes();
        let (day_start, day_end, _) = kst_day_bounds(now_ms);
        let today_bytes: u64 = self
            .usage_events
            .iter()
            .filter(|e| e.user_id == user_id && e.kind == "upload" && e.created_at_ms >= day_start && e.created_at_ms < day_end)
            .map(|e| e.bytes)
            .fold(0_u64, u64::saturating_add);

        let prev = self.resource_states.get(user_id);
        let (status, over_since, grace_ends, can_upload) = derive_resource_state(
            total,
            storage_limit,
            warning_ratio,
            now_ms,
            prev.and_then(|s| s.over_quota_since_ms),
            prev.and_then(|s| s.grace_ends_at_ms),
        );
        self.resource_states.insert(
            user_id.into(),
            ResourceStateRecord {
                plan_id: plan_id.clone(),
                status: status.into(),
                over_quota_since_ms: over_since,
                grace_ends_at_ms: grace_ends,
                last_usage_bytes: total,
                last_limit_bytes: storage_limit,
                updated_at_ms: now_ms,
            },
        );

        let over_iso = over_since.map(format_iso8601_utc);
        let grace_iso = grace_ends.map(format_iso8601_utc);
        let state_payload = json!({
            "planId": plan_id, "status": status, "usageBytes": total, "limitBytes": storage_limit,
            "warningRatio": warning_ratio, "overQuotaSince": over_iso, "graceEndsAt": grace_iso,
        });
        match status {
            "warning" => self.ensure_notice(user_id, "storage_warning", format!("storage-warning:{plan_id}"), state_payload, now_ms),
            "grace" => if let Some(ref iso) = over_iso {
                self.ensure_notice(user_id, "storage_over_quota", format!("storage-over-quota:{iso}"), state_payload, now_ms);
            },
            "read_only" => if let Some(ref iso) = grace_iso {
                self.ensure_notice(user_id, "storage_read_only", format!("storage-read-only:{iso}"), state_payload, now_ms);
            },
            _ => {}
        }

        let plan_grants: Vec<&MembershipGrantRecord> = active_grants.iter().filter(|g| g.plan_id == plan_id).collect();
        let ends_at = if plan_grants.iter().any(|g| g.ends_at_ms.is_none()) {
            None
        } else {
            plan_grants.iter().filter_map(|g| g.ends_at_ms).max()
        };
        let days_left = ends_at.map(|e| if e <= now_ms { 0 } else { (e - now_ms).div_ceil(DAY_MS) });
        if let Some(days) = days_left.filter(|&d| d <= 7) {
            if let Some(grant) = plan_grants.iter().find(|g| g.ends_at_ms.is_some()) {
                self.ensure_notice(
                    user_id,
                    "membership_expiring",
                    format!("membership-expiring:{}", grant.id),
                    json!({ "grantId": grant.id, "planId": grant.plan_id, "endsAt": grant.ends_at_ms.map(format_iso8601_utc), "daysUntilExpiry": days }),
                    now_ms,
                );
            }
        }

        let mut rewards = serde_json::Map::new();
        for (key, def_limit) in ACTIVITY_DAILY_LIMITS {
            let limit = self
                .policy_overrides
                .get(&format!("activity:{key}"))
                .filter(|o| o.active)
                .and_then(|o| o.value.get("dailyGrantLimit"))
                .and_then(Value::as_u64)
                .unwrap_or(def_limit);
            let used = self
                .activity_events
                .iter()
                .filter(|e| e.user_id == user_id && e.activity == key && e.created_at_ms >= day_start && e.created_at_ms < day_end)
                .count() as u64;
            rewards.insert(key.into(), json!({ "used": used, "limit": limit, "remaining": limit.saturating_sub(used) }));
        }

        let mut notices: Vec<&MembershipNoticeRecord> = self.notices.iter().filter(|n| n.user_id == user_id).collect();
        notices.sort_by(|a, b| {
            b.seen_at_ms.is_none().cmp(&a.seen_at_ms.is_none()).then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
        });
        let notices_json: Vec<Value> = notices
            .into_iter()
            .take(20)
            .map(|n| json!({ "id": n.id, "type": n.notice_type, "payload": n.payload, "seenAt": n.seen_at_ms.map(format_iso8601_utc), "createdAt": format_iso8601_utc(n.created_at_ms) }))
            .collect();
        let usage_ratio = if storage_limit == 0 { if total > 0 { 1.0 } else { 0.0 } } else { (total as f64) / (storage_limit as f64) };
        json!({
            "membership": { "planId": plan_id, "endsAt": ends_at.map(format_iso8601_utc), "daysUntilExpiry": days_left },
            "storage": {
                "workAssetBytes": usage.work_asset_bytes, "rasterAssetBytes": usage.raster_asset_bytes,
                "generatedObjectBytes": usage.generated_object_bytes, "totalBytes": total,
                "limitBytes": storage_limit, "warningRatio": warning_ratio, "usageRatio": usage_ratio,
                "status": status, "canUpload": can_upload, "overQuotaSince": over_iso, "graceEndsAt": grace_iso,
            },
            "upload": { "todayBytes": today_bytes, "dailyLimitBytes": daily_limit, "remainingTodayBytes": daily_limit.saturating_sub(today_bytes), "fileMaxBytes": file_max },
            "activityRewards": Value::Object(rewards),
            "notices": notices_json,
        })
    }

    fn mark_notice_seen(&mut self, user_id: &str, notice_id: &str, now_ms: u64) -> Value {
        let Some(notice) = self.notices.iter_mut().find(|n| n.id == notice_id && n.user_id == user_id) else {
            return json!({ "updated": false, "notice": Value::Null });
        };
        let seen_ms = *notice.seen_at_ms.get_or_insert(now_ms);
        json!({ "updated": true, "notice": { "id": notice.id, "seenAt": format_iso8601_utc(seen_ms) } })
    }
}

fn handle_overview(state: &CoreState, ledger: &Mutex<MembershipOperationsLedger>, ctx: &RequestContext, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(state, ctx)?;
    let val = run_ledger(state, ledger, false, |d| Ok(d.compute_overview(&actor.id, now_ms)))?;
    Ok(private_no_store_json(&val))
}

fn handle_mark_notice_seen(
    state: &CoreState,
    ledger: &Mutex<MembershipOperationsLedger>,
    ctx: &RequestContext,
    raw_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(state, ctx)?;
    let notice_id = raw_id.trim();
    if notice_id.is_empty() || notice_id.chars().count() > 180 {
        return Err(ApiError::bad_request("알림 식별자가 올바르지 않아요."));
    }
    let val = run_ledger(state, ledger, false, |d| Ok(d.mark_notice_seen(&actor.id, notice_id, now_ms)))?;
    Ok(private_no_store_json(&val))
}

fn handle_policy_history(
    state: &CoreState,
    ledger: &Mutex<MembershipOperationsLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _admin = require_admin_actor(state, ctx)?;
    let limit = parse_admin_limit(req.query_first("limit"));
    let val = run_ledger(state, ledger, true, |d| {
        let mut sorted: Vec<&PolicyChangeRecord> = d.policy_changes.iter().collect();
        sorted.sort_by_key(|a| std::cmp::Reverse(a.revision));
        let items: Vec<Value> = sorted.into_iter().take(limit).map(|c| json!({
            "revision": c.revision, "key": c.key, "beforeValue": c.before_value, "afterValue": c.after_value,
            "beforeActive": c.before_active, "afterActive": c.after_active, "changedBy": c.changed_by,
            "changedAt": format_iso8601_utc(c.changed_at_ms),
        })).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(&val))
}

fn handle_pending_recoveries(
    state: &CoreState,
    ledger: &Mutex<MembershipOperationsLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _admin = require_admin_actor(state, ctx)?;
    let limit = parse_admin_limit(req.query_first("limit"));
    let val = run_ledger(state, ledger, true, |d| {
        let mut items: Vec<&RewardReversalRecord> = d.reward_reversals.iter().filter(|r| r.pending_amount > 0).collect();
        items.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let rows: Vec<Value> = items.into_iter().take(limit).map(|r| json!({
            "id": r.id, "userId": r.user_id, "activity": r.activity, "sourceRef": r.source_ref,
            "reason": r.reason, "requestedAmount": r.requested_amount, "reversedAmount": r.reversed_amount,
            "pendingAmount": r.pending_amount, "actorUserId": r.actor_user_id,
            "createdAt": format_iso8601_utc(r.created_at_ms),
        })).collect();
        Ok(json!({ "items": rows }))
    })?;
    Ok(private_no_store_json(&val))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::crypto::parse_iso8601_ms;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::sync::Arc;

    fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
        storage.create_user(UserRecord {
            id: id.into(), email: format!("{id}@example.test"), name: Some(id.into()), image: None,
            avatar: String::new(), role: role.into(), status: "active".into(),
            password_hash: None, email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            session_version: 1, linked_providers: Default::default(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
        }).expect("seed");
    }

    fn req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::new() }
    }

    fn body_json(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else { panic!("bytes"); };
        serde_json::from_slice(b).expect("json")
    }

    #[test]
    fn kst_day_bounds_and_quota_state_transitions_match_policy() {
        let before = parse_iso8601_ms("2026-09-20T14:59:59.000Z").unwrap() as u64;
        let (s1, e1, d1) = kst_day_bounds(before);
        assert_eq!((d1.as_str(), format_iso8601_utc(s1).as_str(), format_iso8601_utc(e1).as_str()),
            ("2026-09-20", "2026-09-19T15:00:00.000Z", "2026-09-20T15:00:00.000Z"));
        let at = parse_iso8601_ms("2026-09-20T15:00:00.000Z").unwrap() as u64;
        assert_eq!(kst_day_bounds(at).2, "2026-09-21");

        let limit = 10 * GB;
        assert_eq!(derive_resource_state(7 * GB, limit, 0.8, 1_000, None, None).0, "normal");
        assert_eq!(derive_resource_state(8 * GB, limit, 0.8, 1_000, None, None).0, "warning");
        assert!(!derive_resource_state(limit, limit, 0.8, 1_000, None, None).3);
        let (st, oq, gr, can) = derive_resource_state(limit + 1, limit, 0.8, 1_000, None, None);
        assert_eq!((st, can), ("grace", false));
        let ge = gr.unwrap();
        assert_eq!(derive_resource_state(limit + 1, limit, 0.8, ge, oq, Some(ge)).0, "read_only");
    }

    #[test]
    fn enforces_403_auth_deduped_notices_and_missing_notice_200() {
        let storage = Arc::new(InMemoryStorage::new());
        seed_user(&storage, "member-1", "user");
        seed_user(&storage, "admin-1", "admin");
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), storage, "in-memory");
        let ledger = Mutex::new(MembershipOperationsLedger::default());
        let anon = RequestContext { request_id: "r".into(), auth_user: None, auth_source: None };
        assert_eq!(handle(&state, &ledger, &req(HttpMethod::Get, "/api/membership/operations/overview"), &anon).err().expect("err").status, 403);
        assert_eq!(handle(&state, &ledger, &req(HttpMethod::Get, "/api/admin/membership/operations/policy-history"), &anon).err().expect("err").status, 403);

        let member = RequestContext {
            request_id: "r".into(),
            auth_user: Some(VerifiedSession { user_id: "member-1".into(), session_version: 1, expires_at_ms: 9_999_999_999_999 }),
            auth_source: None,
        };
        assert_eq!(handle(&state, &ledger, &req(HttpMethod::Get, "/api/admin/membership/operations/pending-recoveries"), &member).err().expect("err").status, 403);
        let miss = handle(&state, &ledger, &req(HttpMethod::Patch, "/api/membership/operations/notices/missing/seen"), &member).unwrap().unwrap();
        assert_eq!(body_json(&miss), json!({ "updated": false, "notice": null }));

        ledger.lock().unwrap().storage_usage.insert("member-1".into(), StorageUsageRecord { work_asset_bytes: 8 * GB, raster_asset_bytes: 0, generated_object_bytes: 0 });
        let b1 = body_json(&handle(&state, &ledger, &req(HttpMethod::Get, "/api/membership/operations/overview"), &member).unwrap().unwrap());
        let b2 = body_json(&handle(&state, &ledger, &req(HttpMethod::Get, "/api/membership/operations/overview"), &member).unwrap().unwrap());
        assert_eq!(b1["storage"]["status"], "warning");
        assert_eq!(b1["notices"].as_array().unwrap().len(), 1);
        assert_eq!(b2["notices"].as_array().unwrap().len(), 1);
        let nid = b1["notices"][0]["id"].as_str().unwrap();
        let seen = body_json(&handle(&state, &ledger, &req(HttpMethod::Patch, &format!("/api/membership/operations/notices/{nid}/seen")), &member).unwrap().unwrap());
        assert_eq!(seen["updated"], true);
    }
}
