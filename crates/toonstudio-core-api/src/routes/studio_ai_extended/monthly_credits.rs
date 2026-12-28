//! 월간 활동 크레딧 적립 및 공용 GPU 풀 5% 독점 방지 예산 심사 (2개 경로).
//! `studio-ai-monthly-credits.controller.ts` & `studio-ai-monthly-credits.service.ts` 계약 일치.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::{
    is_safe_token, json_no_store, parse_json_object, require_session_user_id, StudioAiLedger,
};
use crate::crypto::{next_utc_month_reset_iso, unix_timestamp_ms, utc_day_key, utc_month_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const BASE_MONTHLY_CREDITS_FREE: u64 = 500;
pub(super) const DAILY_ACTIVITY_CREDIT_CAP: u64 = 100;
pub(super) const MONTHLY_ACTIVITY_CREDIT_CAP: u64 = 600;
pub(super) const GPU_POOL_MONTHLY_CAP_KRW: u64 = 150_000;
pub(super) const KRW_PER_STUDIO_CREDIT: u64 = 10;
pub(super) const GPU_POOL_MONTHLY_CAP_CREDITS: u64 = GPU_POOL_MONTHLY_CAP_KRW / KRW_PER_STUDIO_CREDIT;
pub(super) const SINGLE_USER_MAX_GPU_SHARE_PCT: u64 = 5;
pub(super) const SINGLE_USER_MAX_MONTHLY_GPU_CREDITS: u64 = 750;
pub(super) const SINGLE_USER_MAX_MONTHLY_GPU_KRW: u64 = 7_500;
const MAX_USER_MONTH_BUCKETS: usize = 4_096;
const MAX_USER_DAY_BUCKETS: usize = 8_192;
const MAX_POOL_MONTHS: usize = 120;
const MAX_REWARD_EVENTS: usize = 8_192;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyUserActivity {
    #[serde(default)]
    pub earned_credits: u64,
    #[serde(default)]
    pub action_counts: BTreeMap<String, u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyUserBucket {
    pub plan_id: String,
    pub base_monthly_credits: u64,
    pub activity_earned_credits: u64,
    pub used_credits: u64,
    pub gpu_pool_used_credits: u64,
}

impl Default for MonthlyUserBucket {
    fn default() -> Self {
        Self {
            plan_id: "free".to_string(),
            base_monthly_credits: BASE_MONTHLY_CREDITS_FREE,
            activity_earned_credits: 0,
            used_credits: 0,
            gpu_pool_used_credits: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityRewardEvent {
    pub user_id: String,
    pub utc_month: String,
    pub utc_day: String,
    pub action: String,
    pub reference_id: String,
    pub idempotency_key: String,
    pub credits_awarded: u64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyCreditsLedger {
    #[serde(default)]
    pub user_months: BTreeMap<String, MonthlyUserBucket>,
    #[serde(default)]
    pub user_days: BTreeMap<String, DailyUserActivity>,
    #[serde(default)]
    pub pool_months: BTreeMap<String, u64>,
    #[serde(default)]
    pub reward_events: Vec<ActivityRewardEvent>,
}

impl MonthlyCreditsLedger {
    pub fn valid(&self) -> bool {
        self.user_months.len() <= MAX_USER_MONTH_BUCKETS
            && self.user_days.len() <= MAX_USER_DAY_BUCKETS
            && self.pool_months.len() <= MAX_POOL_MONTHS
            && self.reward_events.len() <= MAX_REWARD_EVENTS
            && self.user_months.values().all(|b| {
                !b.plan_id.is_empty()
                    && b.activity_earned_credits <= MONTHLY_ACTIVITY_CREDIT_CAP
                    && b.gpu_pool_used_credits <= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS
            })
            && self.user_days.values().all(|d| d.earned_credits <= DAILY_ACTIVITY_CREDIT_CAP)
            && self.pool_months.values().all(|&u| u <= GPU_POOL_MONTHLY_CAP_CREDITS)
            && self.reward_events.iter().all(|e| !e.user_id.is_empty() && !e.idempotency_key.is_empty())
    }
}

pub(super) struct ActivityRule {
    pub action: &'static str,
    pub label_ko: &'static str,
    pub credits: u64,
    pub daily_grant_limit: u64,
}

pub(super) fn resolve_activity_rule(raw: &str) -> Option<ActivityRule> {
    match raw {
        "post" => Some(ActivityRule { action: "post", label_ko: "커뮤니티 게시글 작성", credits: 15, daily_grant_limit: 5 }),
        "comment" => Some(ActivityRule { action: "comment", label_ko: "커뮤니티 댓글 작성", credits: 3, daily_grant_limit: 10 }),
        "review" => Some(ActivityRule { action: "review", label_ko: "작품 리뷰 작성", credits: 10, daily_grant_limit: 3 }),
        "helpful-feedback" => Some(ActivityRule { action: "helpful-feedback", label_ko: "도움이 된 피드백 채택", credits: 20, daily_grant_limit: 2 }),
        _ => None,
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    matches!(
        path.trim_end_matches('/'),
        "/api/studio/ai/monthly-credits/activity-reward"
            | "/api/studio/ai/monthly-credits/check-gpu-budget"
    )
}

pub(super) fn share_pct(used: u64) -> f64 {
    if used == 0 { 0.0 } else { ((used as f64 / GPU_POOL_MONTHLY_CAP_CREDITS as f64) * 10_000.0).round() / 100.0 }
}

fn build_status_json(
    billing_mode: &str,
    b: &MonthlyUserBucket,
    daily_earned: u64,
    pool_used: u64,
    utc_month: &str,
    utc_day: &str,
    next_reset: &str,
) -> (Value, u64) {
    let remaining = b.base_monthly_credits.saturating_add(b.activity_earned_credits).saturating_sub(b.used_credits);
    let used_share = share_pct(b.gpu_pool_used_credits);
    let monopoly = b.gpu_pool_used_credits >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS;
    let paid_blocked = billing_mode != "paid";
    let notice = if monopoly {
        format!("이번 달({utc_month}) 공용 GPU 풀 1인 최대 점유 한도({SINGLE_USER_MAX_GPU_SHARE_PCT}% · {SINGLE_USER_MAX_MONTHLY_GPU_CREDITS}크레딧)에 도달해 차단했어요.")
    } else if paid_blocked {
        format!("무료 요금 모드(현금 충전·초과 과금 $0.00 차단)로 운영 중이에요. 현재 잔여 크레딧은 {remaining}크레딧이에요.")
    } else {
        format!("유료 요금 모드에서도 공용 GPU 풀은 1인 월 {SINGLE_USER_MAX_GPU_SHARE_PCT}% 독점 방지 상한을 유지해요.")
    };
    let status = json!({
        "authenticated": true, "source": "memory-fallback", "billingMode": billing_mode,
        "paidBillingBlocked": paid_blocked, "overageChargeKrw": 0, "overageChargeUsd": "$0.00",
        "planId": b.plan_id, "utcMonth": utc_month, "utcDay": utc_day, "nextMonthlyResetUtcIso": next_reset,
        "baseMonthlyCredits": b.base_monthly_credits, "activityEarnedCredits": b.activity_earned_credits,
        "dailyActivityEarnedCredits": daily_earned, "dailyActivityCreditCap": DAILY_ACTIVITY_CREDIT_CAP,
        "monthlyActivityCreditCap": MONTHLY_ACTIVITY_CREDIT_CAP, "usedCredits": b.used_credits,
        "remainingCredits": remaining, "gpuPoolMonthlyCapCredits": GPU_POOL_MONTHLY_CAP_CREDITS,
        "gpuPoolMonthlyCapKrw": GPU_POOL_MONTHLY_CAP_KRW, "gpuPoolTotalUsedCredits": pool_used,
        "singleUserMaxSharePct": SINGLE_USER_MAX_GPU_SHARE_PCT, "singleUserMaxGpuCredits": SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
        "singleUserMaxGpuKrw": SINGLE_USER_MAX_MONTHLY_GPU_KRW, "singleUserUsedGpuCredits": b.gpu_pool_used_credits,
        "singleUserUsedSharePct": used_share, "monopolyGuardTriggered": monopoly,
        "fallbackLanes": ["local-ollama", "browser-webgpu"],
        "activityRewardPolicy": {
            "post": { "action": "post", "labelKo": "커뮤니티 게시글 작성", "credits": 15, "dailyGrantLimit": 5 },
            "comment": { "action": "comment", "labelKo": "커뮤니티 댓글 작성", "credits": 3, "dailyGrantLimit": 10 },
            "review": { "action": "review", "labelKo": "작품 리뷰 작성", "credits": 10, "dailyGrantLimit": 3 },
            "helpful-feedback": { "action": "helpful-feedback", "labelKo": "도움이 된 피드백 채택", "credits": 20, "dailyGrantLimit": 2 },
        },
        "noticeKo": notice,
    });
    (status, remaining)
}

fn daily_stats(mc: &MonthlyCreditsLedger, user_id: &str, utc_day: &str, action: &str) -> (u64, u64) {
    let day_key = format!("{user_id}::{utc_day}");
    if let Some(rec) = mc.user_days.get(&day_key) {
        return (rec.earned_credits, *rec.action_counts.get(action).unwrap_or(&0));
    }
    let mut earned = 0_u64;
    let mut count = 0_u64;
    for ev in &mc.reward_events {
        if ev.user_id == user_id && ev.utc_day == utc_day {
            earned = earned.saturating_add(ev.credits_awarded);
            if ev.action == action {
                count = count.saturating_add(1);
            }
        }
    }
    (earned, count)
}

fn prune_stale_user_days(user_days: &mut BTreeMap<String, DailyUserActivity>, utc_day: &str) {
    user_days.retain(|k, _| k.rsplit_once("::").is_some_and(|(_, d)| d >= utc_day));
}

fn record_daily_activity(
    mc: &mut MonthlyCreditsLedger,
    user_id: &str,
    utc_day: &str,
    action: &str,
    credits: u64,
) {
    let day_key = format!("{user_id}::{utc_day}");
    if let Some(rec) = mc.user_days.get_mut(&day_key) {
        rec.earned_credits = rec.earned_credits.saturating_add(credits);
        *rec.action_counts.entry(action.to_string()).or_insert(0) += 1;
        return;
    }
    let mut rec = DailyUserActivity::default();
    for ev in &mc.reward_events {
        if ev.user_id == user_id && ev.utc_day == utc_day {
            rec.earned_credits = rec.earned_credits.saturating_add(ev.credits_awarded);
            *rec.action_counts.entry(ev.action.clone()).or_insert(0) += 1;
        }
    }
    rec.earned_credits = rec.earned_credits.saturating_add(credits);
    *rec.action_counts.entry(action.to_string()).or_insert(0) += 1;
    mc.user_days.insert(day_key, rec);
}

#[allow(clippy::too_many_arguments)]
pub(super) fn reward_response_json(
    granted: bool,
    duplicate: bool,
    reason_code: &str,
    action: &str,
    reference_id: &str,
    idempotency_key: &str,
    awarded: u64,
    orig_awarded: u64,
    remaining: u64,
    daily_earned: u64,
    status: Value,
    message_ko: String,
) -> Value {
    json!({
        "granted": granted, "idempotentReplay": duplicate, "duplicate": duplicate,
        "reasonCode": reason_code, "action": action, "activityType": action,
        "referenceId": reference_id, "idempotencyKey": idempotency_key,
        "creditsAwarded": awarded, "grantedCredits": awarded, "originalCreditsAwarded": orig_awarded,
        "remainingCredits": remaining, "balance": remaining,
        "dailyActivityEarnedCredits": daily_earned, "dailyActivityCreditCap": DAILY_ACTIVITY_CREDIT_CAP,
        "remainingDailyActivityCredits": DAILY_ACTIVITY_CREDIT_CAP.saturating_sub(daily_earned),
        "status": status, "messageKo": message_ko,
    })
}

fn handle_activity_reward(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_session_user_id(
        ctx,
        Some("MONTHLY_CREDITS_LOGIN_REQUIRED"),
        "커뮤니티 활동 크레딧 적립은 로그인한 사용자만 이용할 수 있어요.",
    )?
    .to_string();
    let body = parse_json_object(&req.body, "활동 크레딧 적립 요청 본문이 올바르지 않아요.")?;

    let raw_action = body.get("action").and_then(Value::as_str).map(str::trim);
    let raw_type = body.get("activityType").and_then(Value::as_str).map(str::trim);
    if let (Some(a), Some(t)) = (raw_action, raw_type) {
        if a != t {
            return Err(ApiError::bad_request("action과 activityType 값이 서로 달라요."));
        }
    }
    let action_str = raw_action
        .or(raw_type)
        .ok_or_else(|| ApiError::bad_request("활동 유형(action 또는 activityType)이 필요해요."))?;
    let rule = resolve_activity_rule(action_str)
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 활동 적립 유형이에요."))?;

    for field in ["idempotencyKey", "referenceId"] {
        if let Some(v) = body.get(field) {
            if !v.is_string() {
                return Err(ApiError::bad_request(&format!("{field}는 문자열이어야 해요.")));
            }
        }
    }
    let header_idem = req.single_header("idempotency-key").map(str::trim).filter(|s| !s.is_empty());
    let body_idem = body.get("idempotencyKey").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    let body_ref = body.get("referenceId").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    let explicit_idem = header_idem.or(body_idem);
    if explicit_idem.is_some_and(|k| !is_safe_token(k, 1, 128, true)) {
        return Err(ApiError::bad_request("idempotencyKey 형식이 올바르지 않아요."));
    }
    if body_ref.is_some_and(|r| !is_safe_token(r, 1, 128, true)) {
        return Err(ApiError::bad_request("referenceId 형식이 올바르지 않아요."));
    }
    let reference_id = body_ref
        .or(explicit_idem)
        .ok_or_else(|| ApiError::bad_request("활동 참조 식별자(referenceId) 또는 idempotencyKey를 입력해 주세요."))?
        .to_string();
    let idempotency_key = explicit_idem
        .map(str::to_string)
        .unwrap_or_else(|| format!("activity:{}:{reference_id}", rule.action));

    let now_ms = unix_timestamp_ms();
    let (utc_month, utc_day, next_reset) = (utc_month_key(now_ms), utc_day_key(now_ms), next_utc_month_reset_iso(now_ms));
    let billing_mode = if state.storage.get_app_config().billing_mode == "paid" { "paid" } else { "free" };

    let payload = run_ledger(state, ledger, false, |guard| {
        let mc = &mut guard.monthly_credits;
        let bucket_key = format!("{user_id}::{utc_month}");
        let pool_used = *mc.pool_months.get(&utc_month).unwrap_or(&0);

        if let Some(existing) = mc.reward_events.iter().find(|ev| {
            ev.user_id == user_id
                && (ev.idempotency_key == idempotency_key || (ev.action == rule.action && ev.reference_id == reference_id))
        }) {
            let orig = existing.credits_awarded;
            let bucket = mc.user_months.get(&bucket_key).cloned().unwrap_or_default();
            let (daily_earned, _) = daily_stats(mc, &user_id, &utc_day, rule.action);
            let (status, remaining) = build_status_json(billing_mode, &bucket, daily_earned, pool_used, &utc_month, &utc_day, &next_reset);
            return Ok(reward_response_json(
                false, true, "IDEMPOTENT_REPLAY", rule.action, &reference_id, &idempotency_key,
                0, orig, remaining, daily_earned, status,
                "이미 적립 처리된 활동 요청이라 중복 지급하지 않았어요.".to_string(),
            ));
        }

        let (daily_before, action_count) = daily_stats(mc, &user_id, &utc_day, rule.action);
        let bucket_before = mc.user_months.get(&bucket_key).cloned().unwrap_or_default();
        let (granted, reason_code, awarded, msg, snap) = if action_count >= rule.daily_grant_limit {
            (false, "ACTION_DAILY_LIMIT_REACHED", 0, format!("{} 활동 적립은 하루 최대 {}회까지만 가능해요.", rule.label_ko, rule.daily_grant_limit), bucket_before)
        } else if daily_before >= DAILY_ACTIVITY_CREDIT_CAP {
            (false, "DAILY_ACTIVITY_CREDIT_CAP_REACHED", 0, format!("오늘의 커뮤니티 활동 적립 상한({DAILY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요."), bucket_before)
        } else if bucket_before.activity_earned_credits >= MONTHLY_ACTIVITY_CREDIT_CAP {
            (false, "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED", 0, format!("이번 달({utc_month}) 커뮤니티 활동 적립 상한({MONTHLY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요."), bucket_before)
        } else {
            let grant = rule
                .credits
                .min(DAILY_ACTIVITY_CREDIT_CAP.saturating_sub(daily_before))
                .min(MONTHLY_ACTIVITY_CREDIT_CAP.saturating_sub(bucket_before.activity_earned_credits));
            let next_monthly = bucket_before.activity_earned_credits.checked_add(grant)
                .ok_or_else(|| ApiError::bad_request("크레딧 합산 범위를 초과했어요."))?;
            let next_daily = daily_before.checked_add(grant)
                .ok_or_else(|| ApiError::bad_request("일일 크레딧 합산 범위를 초과했어요."))?;
            if !mc.user_months.contains_key(&bucket_key) && mc.user_months.len() >= MAX_USER_MONTH_BUCKETS {
                return Err(ApiError::new(503, json!({ "code": "MONTHLY_CREDITS_LEDGER_FULL", "message": "월간 크레딧 원장 용량 상한에 도달했어요." })));
            }
            prune_stale_user_days(&mut mc.user_days, &utc_day);
            let day_key = format!("{user_id}::{utc_day}");
            if !mc.user_days.contains_key(&day_key) && mc.user_days.len() >= MAX_USER_DAY_BUCKETS {
                return Err(ApiError::new(503, json!({ "code": "MONTHLY_CREDITS_DAILY_LEDGER_FULL", "message": "일일 활동 크레딧 원장 용량 상한에 도달했어요." })));
            }
            if mc.reward_events.len() >= MAX_REWARD_EVENTS {
                mc.reward_events.retain(|e| e.utc_month >= utc_month);
            }
            if mc.reward_events.len() >= MAX_REWARD_EVENTS {
                return Err(ApiError::new(503, json!({ "code": "MONTHLY_CREDITS_REWARD_LOG_FULL", "message": "이번 달 활동 크레딧 멱등성 원장 용량 상한에 도달해 안전 차단했어요." })));
            }
            let bucket = mc.user_months.entry(bucket_key).or_default();
            bucket.activity_earned_credits = next_monthly;
            let next_snap = bucket.clone();
            record_daily_activity(mc, &user_id, &utc_day, rule.action, grant);
            mc.reward_events.push(ActivityRewardEvent {
                user_id: user_id.clone(), utc_month: utc_month.clone(), utc_day: utc_day.clone(),
                action: rule.action.to_string(), reference_id: reference_id.clone(),
                idempotency_key: idempotency_key.clone(), credits_awarded: grant,
            });
            guard.revision = guard.revision.saturating_add(1);
            (true, "REWARD_GRANTED", grant, format!("{} 활동으로 보너스 {grant}크레딧을 적립했어요(오늘 누적 {next_daily}/{DAILY_ACTIVITY_CREDIT_CAP}크레딧).", rule.label_ko), next_snap)
        };
        let (daily_after, _) = daily_stats(mc, &user_id, &utc_day, rule.action);
        let (status, remaining) = build_status_json(billing_mode, &snap, daily_after, pool_used, &utc_month, &utc_day, &next_reset);
        Ok(reward_response_json(
            granted, false, reason_code, rule.action, &reference_id, &idempotency_key,
            awarded, awarded, remaining, daily_after, status, msg,
        ))
    })?;
    Ok(json_no_store(200, &payload))
}

pub(super) fn parse_non_neg_finite(val: &Value, name: &str, max: f64) -> Result<f64, ApiError> {
    let Some(f) = val.as_f64() else {
        return Err(ApiError::bad_request(&format!("{name} 값은 유한한 숫자여야 해요.")));
    };
    if !f.is_finite() || f < 0.0 || f > max {
        return Err(ApiError::bad_request(&format!("{name} 값은 0 이상 {max} 이하의 유한한 숫자여야 해요.")));
    }
    Ok(f)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn gpu_budget_json(
    allowed: bool,
    consumed: bool,
    reason_code: &str,
    workload: &str,
    requested_units: u64,
    billing_mode: &str,
    monopoly: bool,
    used_share: f64,
    proj_share: f64,
    rem_before: u64,
    rem_after: u64,
    fallback: Option<&str>,
    status: Value,
    message_ko: String,
) -> Value {
    json!({
        "allowed": allowed, "consumed": consumed, "reasonCode": reason_code, "reason": reason_code,
        "workload": workload, "requestedUnits": requested_units, "billingMode": billing_mode,
        "paidBillingBlocked": billing_mode != "paid", "zeroOperatorBilling": true,
        "overageChargeKrw": 0, "overageChargeUsd": "$0.00", "monopolyGuardTriggered": monopoly,
        "singleUserMaxSharePct": SINGLE_USER_MAX_GPU_SHARE_PCT, "singleUserUsedSharePct": used_share,
        "projectedSingleUserSharePct": proj_share, "remainingCreditsBefore": rem_before,
        "remainingCreditsAfter": rem_after, "remainingCredits": rem_after,
        "fallbackLane": fallback, "fallbackLanes": ["local-ollama", "browser-webgpu"],
        "status": status, "messageKo": message_ko,
    })
}

fn handle_check_gpu_budget(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_session_user_id(
        ctx,
        Some("MONTHLY_CREDITS_LOGIN_REQUIRED"),
        "공용 GPU 예산 확인은 로그인한 사용자만 이용할 수 있어요.",
    )?
    .to_string();
    let body = parse_json_object(&req.body, "GPU 예산 심사 요청 본문이 올바르지 않아요.")?;

    let workload = match body.get("workload") {
        None => "general-gpu-ai",
        Some(v) => match v.as_str() {
            Some(w @ ("blender-cycles-batch" | "lora-finetune" | "depth-relight-batch" | "image-generation" | "general-gpu-ai")) => w,
            _ => return Err(ApiError::bad_request("지원하지 않는 GPU workload 유형이에요.")),
        },
    };
    if let Some(m) = body.get("mode") {
        if m.as_str().map(str::trim).is_none_or(|s| s.is_empty() || s.len() > 64) {
            return Err(ApiError::bad_request("mode는 1~64자 문자열이어야 해요."));
        }
    }
    let consume = match body.get("consume") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err(ApiError::bad_request("consume은 불리언 값이어야 해요.")),
    };
    let req_units_opt = match body.get("requestedUnits") {
        None => None,
        Some(v) => {
            let f = parse_non_neg_finite(v, "requestedUnits", GPU_POOL_MONTHLY_CAP_CREDITS as f64)?;
            if f.fract() != 0.0 || f < 1.0 {
                return Err(ApiError::bad_request("requestedUnits는 1 이상의 정수여야 해요."));
            }
            Some(f as u64)
        }
    };
    let est_krw = body.get("estimatedCostKrw").map(|v| parse_non_neg_finite(v, "estimatedCostKrw", 1_500_000.0)).transpose()?;
    let gpu_sec = body.get("gpuSeconds").map(|v| parse_non_neg_finite(v, "gpuSeconds", 86_400.0)).transpose()?;
    let requested_units = if let Some(u) = req_units_opt {
        u
    } else if est_krw.is_some() || gpu_sec.is_some() {
        let from_krw = est_krw.map(|k| (k / KRW_PER_STUDIO_CREDIT as f64).ceil() as u64).unwrap_or(0);
        let from_sec = gpu_sec.map(|s| (s / 10.0).ceil() as u64).unwrap_or(0);
        from_krw.max(from_sec)
    } else {
        return Err(ApiError::bad_request("requestedUnits, estimatedCostKrw, gpuSeconds 중 하나 이상을 입력해 주세요."));
    };

    let now_ms = unix_timestamp_ms();
    let (utc_month, utc_day, next_reset) = (utc_month_key(now_ms), utc_day_key(now_ms), next_utc_month_reset_iso(now_ms));
    let billing_mode = if state.storage.get_app_config().billing_mode == "paid" { "paid" } else { "free" };

    let payload = run_ledger(state, ledger, !consume, |guard| {
        let mc = &mut guard.monthly_credits;
        let bucket_key = format!("{user_id}::{utc_month}");
        let before = mc.user_months.get(&bucket_key).cloned().unwrap_or_default();
        let pool_before = *mc.pool_months.get(&utc_month).unwrap_or(&0);
        let (daily_earned, _) = daily_stats(mc, &user_id, &utc_day, "post");
        let (st_before, rem_before) = build_status_json(billing_mode, &before, daily_earned, pool_before, &utc_month, &utc_day, &next_reset);

        let proj_gpu = before.gpu_pool_used_credits.saturating_add(requested_units);
        let proj_share = share_pct(proj_gpu);
        let used_share_before = share_pct(before.gpu_pool_used_credits);
        let mono_before = before.gpu_pool_used_credits >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS;
        let total = before.base_monthly_credits.saturating_add(before.activity_earned_credits);

        if proj_gpu > SINGLE_USER_MAX_MONTHLY_GPU_CREDITS {
            return Ok(gpu_budget_json(
                false, false, "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED", workload, requested_units,
                billing_mode, true, used_share_before, proj_share, rem_before, rem_before,
                Some("local-ollama"), st_before,
                format!("단일 사용자 월간 공용 GPU 풀 독점 방지 상한({SINGLE_USER_MAX_GPU_SHARE_PCT}% · {SINGLE_USER_MAX_MONTHLY_GPU_CREDITS}크레딧)을 초과해 차단했어요."),
            ));
        }
        if pool_before.saturating_add(requested_units) > GPU_POOL_MONTHLY_CAP_CREDITS {
            return Ok(gpu_budget_json(
                false, false, "SHARED_GPU_POOL_EXHAUSTED", workload, requested_units,
                billing_mode, mono_before, used_share_before, proj_share, rem_before, rem_before,
                Some("local-ollama"), st_before,
                format!("이번 달({utc_month}) 전체 공용 GPU 풀 안전 예산({GPU_POOL_MONTHLY_CAP_CREDITS}크레딧)에 도달해 차단했어요."),
            ));
        }
        if before.used_credits.saturating_add(requested_units) > total {
            return Ok(gpu_budget_json(
                false, false, "MONTHLY_CREDITS_EXHAUSTED", workload, requested_units,
                billing_mode, mono_before, used_share_before, proj_share, rem_before, rem_before,
                Some("browser-webgpu"), st_before,
                format!("이번 달({utc_month}) 잔여 크레딧({rem_before}크레딧)이 요청량({requested_units}크레딧)보다 부족해요."),
            ));
        }

        let (consumed, st_after, rem_after, share_after, mono_after) = if consume && requested_units > 0 {
            if !mc.user_months.contains_key(&bucket_key) && mc.user_months.len() >= MAX_USER_MONTH_BUCKETS {
                return Err(ApiError::new(503, json!({ "code": "MONTHLY_CREDITS_LEDGER_FULL", "message": "월간 크레딧 원장 용량 상한에 도달했어요." })));
            }
            if !mc.pool_months.contains_key(&utc_month) && mc.pool_months.len() >= MAX_POOL_MONTHS {
                while mc.pool_months.len() >= MAX_POOL_MONTHS {
                    let oldest_stale = mc
                        .pool_months
                        .keys()
                        .next()
                        .filter(|k| k.as_str() < utc_month.as_str())
                        .cloned();
                    match oldest_stale {
                        Some(old_k) => { mc.pool_months.remove(&old_k); }
                        None => break,
                    }
                }
                if mc.pool_months.len() >= MAX_POOL_MONTHS {
                    return Err(ApiError::new(503, json!({
                        "code": "GPU_POOL_LEDGER_FULL",
                        "message": "공용 GPU 풀 월간 원장 용량 상한에 도달해 안전 차단했어요.",
                    })));
                }
            }
            let next_used = before.used_credits.checked_add(requested_units).ok_or_else(|| ApiError::bad_request("크레딧 차감 오버플로"))?;
            let next_gpu = before.gpu_pool_used_credits.checked_add(requested_units).ok_or_else(|| ApiError::bad_request("GPU 사용량 오버플로"))?;
            let next_pool = pool_before.checked_add(requested_units).ok_or_else(|| ApiError::bad_request("공용 풀 오버플로"))?;
            let entry = mc.user_months.entry(bucket_key).or_default();
            entry.used_credits = next_used;
            entry.gpu_pool_used_credits = next_gpu;
            mc.pool_months.insert(utc_month.clone(), next_pool);
            guard.revision = guard.revision.saturating_add(1);
            let snap = entry.clone();
            let (st, rem) = build_status_json(billing_mode, &snap, daily_earned, next_pool, &utc_month, &utc_day, &next_reset);
            (true, st, rem, share_pct(snap.gpu_pool_used_credits), snap.gpu_pool_used_credits >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS)
        } else {
            (false, st_before, rem_before.saturating_sub(requested_units), used_share_before, mono_before)
        };

        Ok(gpu_budget_json(
            true, consumed, "ALLOWED", workload, requested_units, billing_mode, mono_after,
            share_after, proj_share, rem_before, rem_after, None, st_after,
            format!("{requested_units}크레딧 요청은 월 기본 크레딧 및 1인 {SINGLE_USER_MAX_GPU_SHARE_PCT}% 한도 안에서 실행할 수 있어요."),
        ))
    })?;
    Ok(json_no_store(200, &payload))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        return super::pg17_monthly_credits::handle(state, req, ctx);
    }
    match (&req.method, req.normalized_lower_path.trim_end_matches('/')) {
        (HttpMethod::Post, "/api/studio/ai/monthly-credits/activity-reward") => {
            handle_activity_reward(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, "/api/studio/ai/monthly-credits/check-gpu-budget") => {
            handle_check_gpu_budget(state, ledger, req, ctx).map(Some)
        }
        _ => Ok(None),
    }
}
