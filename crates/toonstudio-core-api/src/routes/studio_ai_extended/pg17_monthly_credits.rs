#![forbid(unsafe_code)]
//! 월간 활동 크레딧·공용 GPU 풀 5% 독점 방지 예산 심사 PG17 어댑터 (`0153`).
//!
//! 활동 적립(`activity-reward`)의 `referenceId`는 `grant_activity_reward` 트랜잭션 안에서
//! 정본 PG17 테이블(`fan_post` / `fan_post_reply`+`fan_post` / `review` / `feedback_post` with `progress='completed'`)로
//! 존재·소유자·비공개/삭제 여부를 검증한다.

use serde_json::{json, Value};

use super::super::CoreState;
use super::monthly_credits::{
    gpu_budget_json, parse_non_neg_finite, resolve_activity_rule, reward_response_json,
    share_pct, BASE_MONTHLY_CREDITS_FREE, DAILY_ACTIVITY_CREDIT_CAP, GPU_POOL_MONTHLY_CAP_CREDITS,
    GPU_POOL_MONTHLY_CAP_KRW, KRW_PER_STUDIO_CREDIT, MONTHLY_ACTIVITY_CREDIT_CAP,
    SINGLE_USER_MAX_GPU_SHARE_PCT, SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
    SINGLE_USER_MAX_MONTHLY_GPU_KRW,
};
use super::pg17_common::{
    map_pg_rw_err, private_no_store_json, read_billing_mode_pg17, require_pg_pool,
    with_no_store_err, STUDIO_AI_DOMAIN,
};
use super::{is_safe_token, parse_json_object, require_session_user_id};
use crate::crypto::{next_utc_month_reset_iso, unix_timestamp_ms, utc_day_key, utc_month_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_ai::monthly_credits::{
    evaluate_gpu_budget, grant_activity_reward, ActivityRewardReason, EvaluateGpuBudgetInput,
    GpuBudgetReason, GrantActivityRewardInput, MonthlyCreditsSnapshot,
};
use crate::security_middleware::{ApiError, RequestContext};

fn build_pg_status_json(
    billing_mode: &str,
    snap: &MonthlyCreditsSnapshot,
    utc_month: &str,
    utc_day: &str,
    next_reset: &str,
) -> (Value, u64) {
    let (plan_id, base, earned, used, gpu_used) = match snap.user_ledger.as_ref() {
        Some(l) => (
            l.plan_id.as_str(),
            l.base_monthly_credits.max(0) as u64,
            l.activity_earned_credits.max(0) as u64,
            l.used_credits.max(0) as u64,
            l.gpu_pool_used_credits.max(0) as u64,
        ),
        None => ("free", BASE_MONTHLY_CREDITS_FREE, 0, 0, 0),
    };
    let daily_earned = snap.daily_activity_earned_credits.max(0) as u64;
    let pool_cap = snap.gpu_pool_cap_credits.max(1) as u64;
    let pool_used = snap.gpu_pool_total_used_credits.max(0) as u64;
    let remaining = base.saturating_add(earned).saturating_sub(used);
    let used_share = share_pct(gpu_used);
    let monopoly = gpu_used >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS;
    let paid_blocked = billing_mode != "paid";
    let notice = if monopoly {
        format!("이번 달({utc_month}) 공용 GPU 풀 1인 최대 점유 한도({SINGLE_USER_MAX_GPU_SHARE_PCT}% · {SINGLE_USER_MAX_MONTHLY_GPU_CREDITS}크레딧)에 도달해 차단했어요.")
    } else if paid_blocked {
        format!("무료 요금 모드(현금 충전·초과 과금 $0.00 차단)로 운영 중이에요. 현재 잔여 크레딧은 {remaining}크레딧이에요.")
    } else {
        format!("유료 요금 모드에서도 공용 GPU 풀은 1인 월 {SINGLE_USER_MAX_GPU_SHARE_PCT}% 독점 방지 상한을 유지해요.")
    };
    let status = json!({
        "authenticated": snap.user_ledger.is_some(),
        "source": "postgres",
        "billingMode": billing_mode,
        "paidBillingBlocked": paid_blocked,
        "overageChargeKrw": 0,
        "overageChargeUsd": "$0.00",
        "planId": plan_id,
        "utcMonth": utc_month,
        "utcDay": utc_day,
        "nextMonthlyResetUtcIso": next_reset,
        "baseMonthlyCredits": base,
        "activityEarnedCredits": earned,
        "dailyActivityEarnedCredits": daily_earned,
        "dailyActivityCreditCap": DAILY_ACTIVITY_CREDIT_CAP,
        "monthlyActivityCreditCap": MONTHLY_ACTIVITY_CREDIT_CAP,
        "usedCredits": used,
        "remainingCredits": remaining,
        "gpuPoolMonthlyCapCredits": pool_cap,
        "gpuPoolMonthlyCapKrw": GPU_POOL_MONTHLY_CAP_KRW,
        "gpuPoolTotalUsedCredits": pool_used,
        "singleUserMaxSharePct": SINGLE_USER_MAX_GPU_SHARE_PCT,
        "singleUserMaxGpuCredits": SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
        "singleUserMaxGpuKrw": SINGLE_USER_MAX_MONTHLY_GPU_KRW,
        "singleUserUsedGpuCredits": gpu_used,
        "singleUserUsedSharePct": used_share,
        "monopolyGuardTriggered": monopoly,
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

fn handle_activity_reward(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_session_user_id(
        ctx,
        Some("MONTHLY_CREDITS_LOGIN_REQUIRED"),
        "커뮤니티 활동 크레딧 적립은 로그인한 사용자만 이용할 수 있어요.",
    )
    .map_err(with_no_store_err)?
    .to_string();
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let body = parse_json_object(&req.body, "활동 크레딧 적립 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;

    let raw_action = body.get("action").and_then(Value::as_str).map(str::trim);
    let raw_type = body.get("activityType").and_then(Value::as_str).map(str::trim);
    if let (Some(a), Some(t)) = (raw_action, raw_type) {
        if a != t {
            return Err(with_no_store_err(ApiError::bad_request(
                "action과 activityType 값이 서로 달라요.",
            )));
        }
    }
    let action_str = raw_action.or(raw_type).ok_or_else(|| {
        with_no_store_err(ApiError::bad_request(
            "활동 유형(action 또는 activityType)이 필요해요.",
        ))
    })?;
    let rule = resolve_activity_rule(action_str).ok_or_else(|| {
        with_no_store_err(ApiError::bad_request("지원하지 않는 활동 적립 유형이에요."))
    })?;

    for field in ["idempotencyKey", "referenceId"] {
        if let Some(v) = body.get(field) {
            if !v.is_string() {
                return Err(with_no_store_err(ApiError::bad_request(&format!(
                    "{field}는 문자열이어야 해요."
                ))));
            }
        }
    }
    let header_idem = req
        .single_header("idempotency-key")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let body_idem = body
        .get("idempotencyKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let body_ref = body
        .get("referenceId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let explicit_idem = header_idem.or(body_idem);
    if explicit_idem.is_some_and(|k| !is_safe_token(k, 1, 128, true)) {
        return Err(with_no_store_err(ApiError::bad_request(
            "idempotencyKey 형식이 올바르지 않아요.",
        )));
    }
    if body_ref.is_some_and(|r| !is_safe_token(r, 1, 128, true)) {
        return Err(with_no_store_err(ApiError::bad_request(
            "referenceId 형식이 올바르지 않아요.",
        )));
    }
    let reference_id = body_ref
        .or(explicit_idem)
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "활동 참조 식별자(referenceId) 또는 idempotencyKey를 입력해 주세요.",
            ))
        })?
        .to_string();
    let idempotency_key = explicit_idem
        .map(str::to_string)
        .unwrap_or_else(|| format!("activity:{}:{reference_id}", rule.action));

    let now_ms = unix_timestamp_ms();
    let (utc_month, utc_day, next_reset) = (
        utc_month_key(now_ms),
        utc_day_key(now_ms),
        next_utc_month_reset_iso(now_ms),
    );
    let outcome = grant_activity_reward(
        pool,
        GrantActivityRewardInput {
            user_id,
            utc_month: utc_month.clone(),
            utc_day: utc_day.clone(),
            plan_id: "free".into(),
            base_monthly_credits: BASE_MONTHLY_CREDITS_FREE as i32,
            action: rule.action.into(),
            reference_id: reference_id.clone(),
            idempotency_key: idempotency_key.clone(),
            reward_credits: rule.credits as i32,
            action_daily_grant_limit: rule.daily_grant_limit as i32,
            daily_activity_credit_cap: DAILY_ACTIVITY_CREDIT_CAP as i32,
            monthly_activity_credit_cap: MONTHLY_ACTIVITY_CREDIT_CAP as i32,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    let billing_mode = read_billing_mode_pg17(state, pool)?;

    let (status, remaining) =
        build_pg_status_json(billing_mode, &outcome.snapshot, &utc_month, &utc_day, &next_reset);
    let daily_after = outcome.snapshot.daily_activity_earned_credits.max(0) as u64;
    let awarded = outcome.credits_awarded.max(0) as u64;
    let orig = outcome.original_credits_awarded.max(0) as u64;
    let (reason_code, msg) = match outcome.reason_code {
        ActivityRewardReason::RewardGranted => (
            "REWARD_GRANTED",
            format!(
                "{} 활동으로 보너스 {awarded}크레딧을 적립했어요(오늘 누적 {daily_after}/{DAILY_ACTIVITY_CREDIT_CAP}크레딧).",
                rule.label_ko
            ),
        ),
        ActivityRewardReason::IdempotentReplay => (
            "IDEMPOTENT_REPLAY",
            "이미 적립 처리된 활동 요청이라 중복 지급하지 않았어요.".to_string(),
        ),
        ActivityRewardReason::ActionDailyLimitReached => (
            "ACTION_DAILY_LIMIT_REACHED",
            format!(
                "{} 활동 적립은 하루 최대 {}회까지만 가능해요.",
                rule.label_ko, rule.daily_grant_limit
            ),
        ),
        ActivityRewardReason::DailyActivityCreditCapReached => (
            "DAILY_ACTIVITY_CREDIT_CAP_REACHED",
            format!("오늘의 커뮤니티 활동 적립 상한({DAILY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요."),
        ),
        ActivityRewardReason::MonthlyActivityCreditCapReached => (
            "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED",
            format!("이번 달({utc_month}) 커뮤니티 활동 적립 상한({MONTHLY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요."),
        ),
    };
    let payload = reward_response_json(
        outcome.granted,
        outcome.idempotent_replay,
        reason_code,
        rule.action,
        &reference_id,
        &idempotency_key,
        awarded,
        orig,
        remaining,
        daily_after,
        status,
        msg,
    );
    Ok(private_no_store_json(200, &payload))
}

fn handle_check_gpu_budget(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_session_user_id(
        ctx,
        Some("MONTHLY_CREDITS_LOGIN_REQUIRED"),
        "공용 GPU 예산 확인은 로그인한 사용자만 이용할 수 있어요.",
    )
    .map_err(with_no_store_err)?
    .to_string();
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let body = parse_json_object(&req.body, "GPU 예산 심사 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;

    let workload = match body.get("workload") {
        None => "general-gpu-ai",
        Some(v) => match v.as_str() {
            Some(
                w @ ("blender-cycles-batch"
                | "lora-finetune"
                | "depth-relight-batch"
                | "image-generation"
                | "general-gpu-ai"),
            ) => w,
            _ => {
                return Err(with_no_store_err(ApiError::bad_request(
                    "지원하지 않는 GPU workload 유형이에요.",
                )))
            }
        },
    };
    if let Some(m) = body.get("mode") {
        if m.as_str()
            .map(str::trim)
            .is_none_or(|s| s.is_empty() || s.len() > 64)
        {
            return Err(with_no_store_err(ApiError::bad_request(
                "mode는 1~64자 문자열이어야 해요.",
            )));
        }
    }
    let consume = match body.get("consume") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => {
            return Err(with_no_store_err(ApiError::bad_request(
                "consume은 불리언 값이어야 해요.",
            )))
        }
    };
    let req_units_opt = match body.get("requestedUnits") {
        None => None,
        Some(v) => {
            let f = parse_non_neg_finite(v, "requestedUnits", GPU_POOL_MONTHLY_CAP_CREDITS as f64)
                .map_err(with_no_store_err)?;
            if f.fract() != 0.0 || f < 1.0 {
                return Err(with_no_store_err(ApiError::bad_request(
                    "requestedUnits는 1 이상의 정수여야 해요.",
                )));
            }
            Some(f as u64)
        }
    };
    let est_krw = body
        .get("estimatedCostKrw")
        .map(|v| parse_non_neg_finite(v, "estimatedCostKrw", 1_500_000.0))
        .transpose()
        .map_err(with_no_store_err)?;
    let gpu_sec = body
        .get("gpuSeconds")
        .map(|v| parse_non_neg_finite(v, "gpuSeconds", 86_400.0))
        .transpose()
        .map_err(with_no_store_err)?;
    let requested_units = if let Some(u) = req_units_opt {
        u
    } else if est_krw.is_some() || gpu_sec.is_some() {
        let from_krw = est_krw
            .map(|k| (k / KRW_PER_STUDIO_CREDIT as f64).ceil() as u64)
            .unwrap_or(0);
        let from_sec = gpu_sec.map(|s| (s / 10.0).ceil() as u64).unwrap_or(0);
        from_krw.max(from_sec)
    } else {
        return Err(with_no_store_err(ApiError::bad_request(
            "requestedUnits, estimatedCostKrw, gpuSeconds 중 하나 이상을 입력해 주세요.",
        )));
    };
    let requested_i32 = i32::try_from(requested_units).map_err(|_| {
        with_no_store_err(ApiError::bad_request("requestedUnits 범위를 초과했어요."))
    })?;

    let now_ms = unix_timestamp_ms();
    let (utc_month, utc_day, next_reset) = (
        utc_month_key(now_ms),
        utc_day_key(now_ms),
        next_utc_month_reset_iso(now_ms),
    );
    let billing_mode = read_billing_mode_pg17(state, pool)?;
    let outcome = evaluate_gpu_budget(
        pool,
        EvaluateGpuBudgetInput {
            user_id,
            utc_month: utc_month.clone(),
            utc_day: utc_day.clone(),
            plan_id: "free".into(),
            base_monthly_credits: BASE_MONTHLY_CREDITS_FREE as i32,
            requested_units: requested_i32,
            pool_cap_credits: GPU_POOL_MONTHLY_CAP_CREDITS as i32,
            single_user_max_gpu_credits: SINGLE_USER_MAX_MONTHLY_GPU_CREDITS as i32,
            consume,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;

    let (st_before, rem_before) = build_pg_status_json(
        billing_mode,
        &outcome.snapshot_before,
        &utc_month,
        &utc_day,
        &next_reset,
    );
    let (st_after, rem_after_raw) = build_pg_status_json(
        billing_mode,
        &outcome.snapshot_after,
        &utc_month,
        &utc_day,
        &next_reset,
    );
    let before_gpu = outcome
        .snapshot_before
        .user_ledger
        .as_ref()
        .map_or(0_u64, |l| l.gpu_pool_used_credits.max(0) as u64);
    let after_gpu = outcome
        .snapshot_after
        .user_ledger
        .as_ref()
        .map_or(0_u64, |l| l.gpu_pool_used_credits.max(0) as u64);
    let proj_share = share_pct(before_gpu.saturating_add(requested_units));
    let used_share = share_pct(after_gpu);
    let mono = after_gpu >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS
        || matches!(outcome.reason_code, GpuBudgetReason::SingleUserGpuMonopolyCapReached);
    let (reason_code, fallback, rem_after, st_out, msg) = match outcome.reason_code {
        GpuBudgetReason::Allowed => {
            let rem_after = if outcome.consumed {
                rem_after_raw
            } else {
                rem_before.saturating_sub(requested_units)
            };
            (
                "ALLOWED",
                None,
                rem_after,
                if outcome.consumed { st_after } else { st_before },
                format!("{requested_units}크레딧 요청은 월 기본 크레딧 및 1인 {SINGLE_USER_MAX_GPU_SHARE_PCT}% 한도 안에서 실행할 수 있어요."),
            )
        }
        GpuBudgetReason::SingleUserGpuMonopolyCapReached => (
            "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
            Some("local-ollama"),
            rem_before,
            st_before,
            format!("단일 사용자 월간 공용 GPU 풀 독점 방지 상한({SINGLE_USER_MAX_GPU_SHARE_PCT}% · {SINGLE_USER_MAX_MONTHLY_GPU_CREDITS}크레딧)을 초과해 차단했어요."),
        ),
        GpuBudgetReason::SharedGpuPoolExhausted => (
            "SHARED_GPU_POOL_EXHAUSTED",
            Some("local-ollama"),
            rem_before,
            st_before,
            format!("이번 달({utc_month}) 전체 공용 GPU 풀 안전 예산({GPU_POOL_MONTHLY_CAP_CREDITS}크레딧)에 도달해 차단했어요."),
        ),
        GpuBudgetReason::MonthlyCreditsExhausted => (
            "MONTHLY_CREDITS_EXHAUSTED",
            Some("browser-webgpu"),
            rem_before,
            st_before,
            format!("이번 달({utc_month}) 잔여 크레딧({rem_before}크레딧)이 요청량({requested_units}크레딧)보다 부족해요."),
        ),
    };
    let payload = gpu_budget_json(
        outcome.allowed,
        outcome.consumed,
        reason_code,
        workload,
        requested_units,
        billing_mode,
        mono,
        used_share,
        proj_share,
        rem_before,
        rem_after,
        fallback,
        st_out,
        msg,
    );
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.trim_end_matches('/')) {
        (HttpMethod::Post, "/api/studio/ai/monthly-credits/activity-reward") => {
            handle_activity_reward(state, req, ctx).map(Some)
        }
        (HttpMethod::Post, "/api/studio/ai/monthly-credits/check-gpu-budget") => {
            handle_check_gpu_budget(state, req, ctx).map(Some)
        }
        _ => Ok(None),
    }
}
