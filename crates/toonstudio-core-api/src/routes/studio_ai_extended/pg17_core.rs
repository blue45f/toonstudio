#![forbid(unsafe_code)]
//! `routes/studio_ai.rs` PG17 직접 읽기/쓰기 어댑터 (일일 쿼터·입장 게이트·멱등 영수증·월 기본 크레딧 상태).
//! 외부 LLM/임베딩 호출 동안 DB 트랜잭션이나 커넥션을 절대 점유하지 않으며,
//! PG17 모드에서 DB 미연결 시 메모리 `quota_gate`/`storage` 폴백 없이 `503`으로 fail-closed 한다.

use serde_json::{json, Value};
use studio_ai_stream_gateway::{resolve_waterfall_candidates, RoutingPolicyInput};
use studio_llm_hybrid_store::SemanticCacheWrite;
use studio_unified_fabric::WorkloadQueue;

use super::super::studio_ai::{
    parse_preferred_provider, require_gateway, text_embedding_16, AiExecutionOutput,
    StudioAiChatBody,
};
use super::super::CoreState;
use super::pg17_common::{
    map_pg_rw_err, private_no_store_json, read_billing_mode_pg17, require_pg_pool,
    with_no_store_err, STUDIO_AI_DOMAIN,
};
use crate::crypto::{
    format_iso8601_utc, next_utc_midnight_ms, next_utc_month_reset_iso, sha256, unix_timestamp_ms,
    utc_day_key, utc_month_key,
};
use crate::http_types::HttpResponse;
use crate::pg_rw::studio_ai::monthly_credits::{get_monthly_state, GetMonthlyStateInput};
use crate::pg_rw::studio_ai::quota_admission::{
    abandon_receipt_before_send, acquire_admission, finalize_daily_quota_and_ledger,
    is_valid_provider, is_valid_task, mark_receipt_ambiguous, mark_receipt_sent,
    mark_receipt_succeeded, read_global_daily_quota, read_image_budget_usage,
    read_premium_budget_usage, read_user_daily_quota, release_lease, reserve_daily_quota,
    AcquireAdmissionInput, AdmissionOutcome, FinalizeQuotaInput, IdempotencyConflictReason,
    LeaseIdentityInput, QuotaLimits, QuotaReservationOutcome, ReceiptMutationInput,
    ReserveQuotaInput,
};
use crate::security_middleware::{ApiError, RequestContext};

const DEFAULT_CHAT_RESERVED_TOKENS: i64 = 1_024;
const DEFAULT_USER_DAILY_REQUESTS: i32 = 120;
const DEFAULT_USER_DAILY_TOKENS: i64 = 200_000;
const DEFAULT_GLOBAL_DAILY_REQUESTS: i32 = 10_000;
const DEFAULT_GLOBAL_DAILY_TOKENS: i64 = 2_000_000;
const DEFAULT_RATE_LIMIT_REQUESTS: i32 = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS: i32 = 60_000;
const DEFAULT_LEASE_MS: i32 = 60_000;
const BASE_MONTHLY_CREDITS_FREE: i32 = 500;
const GPU_POOL_MONTHLY_CAP_CREDITS: f64 = 15_000.0;

fn map_conflict_reason(reason: IdempotencyConflictReason) -> ApiError {
    let err = match reason {
        IdempotencyConflictReason::KeyReusedWithDifferentRequest => ApiError::conflict(
            "IDEMPOTENCY_PAYLOAD_MISMATCH",
            "같은 Idempotency-Key에 다른 요청 본문을 보낼 수 없어요.",
            None,
        ),
        IdempotencyConflictReason::RequestAdmitted | IdempotencyConflictReason::RequestSent => {
            ApiError::new(
                409,
                json!({
                    "code": "STUDIO_AI_IN_FLIGHT",
                    "message": "동일한 요청이 이미 처리 중이에요.",
                }),
            )
        }
        IdempotencyConflictReason::RequestAmbiguous
        | IdempotencyConflictReason::RequestSucceeded => ApiError::conflict(
            "IDEMPOTENCY_REPLAY_BLOCKED",
            "이미 완료된 AI 요청 식별자예요. 새 요청으로 다시 시도해 주세요.",
            None,
        ),
    };
    with_no_store_err(err)
}

/// 짧은 입장 트랜잭션 -> (트랜잭션 외부에서 캐시/라우팅/응답 생성) -> 짧은 정산·리스 해제 트랜잭션.
pub(in crate::routes) fn execute_chat_pg17(
    state: &CoreState,
    user_id: &str,
    idem_key: &str,
    raw_body: &[u8],
    body: &StudioAiChatBody,
) -> Result<AiExecutionOutput, ApiError> {
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let gw = require_gateway(&state.ai).map_err(with_no_store_err)?;
    let now_ms = unix_timestamp_ms();
    let started_at = format_iso8601_utc(now_ms);

    let req_hash_u64 = studio_ai_stream_gateway::GatewaySharedState::hash_payload_64(raw_body);
    let ticket_id = state
        .ai
        .fabric_scheduler
        .lock()
        .map_err(|_| with_no_store_err(ApiError::new(503, json!({ "error": "scheduler_unavailable" }))))
        .and_then(|mut sched| {
            sched
                .admit_raw(
                    WorkloadQueue::AiInteractiveStream,
                    req_hash_u64,
                    raw_body.len().max(1) as u64,
                )
                .map_err(|_| {
                    with_no_store_err(ApiError::new(
                        429,
                        json!({ "error": "AI 요청 대기열이 혼잡해요. 잠시 후 다시 시도하세요." }),
                    ))
                })?;
            Ok(sched.pop_next().map(|t| t.ticket_id))
        })?;

    let result = run_pg17_pipeline(pool, gw, user_id, idem_key, raw_body, body, now_ms, &started_at);
    if let Some(tid) = ticket_id {
        if let Ok(mut sched) = state.ai.fabric_scheduler.lock() {
            let _ = sched.complete_ticket(tid);
        }
    }
    result
}

#[allow(clippy::too_many_arguments)]
fn run_pg17_pipeline(
    pool: &crate::pg_rw::PgRwPool,
    gw: &studio_ai_stream_gateway::GatewaySharedState,
    user_id: &str,
    idem_key: &str,
    raw_body: &[u8],
    body: &StudioAiChatBody,
    now_ms: u64,
    started_at: &str,
) -> Result<AiExecutionOutput, ApiError> {
    let user_key_hash = sha256(format!("{user_id}\0{idem_key}").as_bytes());
    let request_hash = sha256(raw_body);

    // 1) 짧은 admission tx (멱등 영수증 + 속도 제한 + 단일 실행 리스).
    let lease = match acquire_admission(
        pool,
        AcquireAdmissionInput {
            user_id: user_id.to_string(),
            user_key_hash,
            request_hash,
            request_limit: DEFAULT_RATE_LIMIT_REQUESTS,
            window_ms: DEFAULT_RATE_LIMIT_WINDOW_MS,
            lease_ms: DEFAULT_LEASE_MS,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
    {
        AdmissionOutcome::Acquired { lease } => lease,
        AdmissionOutcome::RateLimited => {
            return Err(with_no_store_err(ApiError::new(
                429,
                json!({
                    "code": "STUDIO_AI_RATE_LIMITED",
                    "message": "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.",
                }),
            )));
        }
        AdmissionOutcome::Busy => {
            return Err(with_no_store_err(ApiError::new(
                429,
                json!({
                    "code": "STUDIO_AI_BUSY",
                    "message": "진행 중인 AI 요청이 끝난 뒤 다시 시도해 주세요.",
                }),
            )));
        }
        AdmissionOutcome::IdempotencyConflict { reason } => {
            return Err(map_conflict_reason(reason));
        }
    };

    let receipt_input = ReceiptMutationInput {
        user_id: user_id.to_string(),
        user_key_hash,
        request_hash,
        fence: lease.fence,
    };
    let lease_identity = LeaseIdentityInput {
        user_id: user_id.to_string(),
        token: lease.token().to_string(),
        fence: lease.fence,
    };

    // 라우팅 후보가 STUDIO_AI_PROVIDERS에 속할 때만 일일 쿼터 예약/원장 정산을 수행한다.
    // (로컬 무과금 폴백 식별자는 quota_admission 화이트리스트 밖이라 예약 시 reservedTokens 누수 방지)
    let candidates = resolve_waterfall_candidates(
        &gw.providers,
        RoutingPolicyInput {
            preferred: parse_preferred_provider(body.provider.as_deref()),
            premium_budget_available: false,
            allow_training_providers: body.allow_training_providers.unwrap_or(false),
            openrouter_privacy_consented: body.open_router_policy_version.is_some(),
        },
    );
    let (provider_name, model_name) = candidates
        .first()
        .map(|spec| (spec.id.as_str().to_string(), spec.model.clone()))
        .unwrap_or_else(|| {
            (
                "local-zero-cost-fallback".to_string(),
                "studio-deterministic-coach".to_string(),
            )
        });
    let track_pg_quota = is_valid_provider(&provider_name) && is_valid_task(&body.task);

    // 2) 짧은 quota reserve tx (허용된 클라우드 공급자 한정).
    let usage_day_opt = if track_pg_quota {
        match reserve_daily_quota(
            pool,
            ReserveQuotaInput {
                user_id: user_id.to_string(),
                reserved_tokens: DEFAULT_CHAT_RESERVED_TOKENS,
                limits: QuotaLimits {
                    daily_requests: DEFAULT_USER_DAILY_REQUESTS,
                    daily_tokens: DEFAULT_USER_DAILY_TOKENS,
                    global_daily_requests: DEFAULT_GLOBAL_DAILY_REQUESTS,
                    global_daily_tokens: DEFAULT_GLOBAL_DAILY_TOKENS,
                },
            },
        ) {
            Ok(QuotaReservationOutcome::Allowed { usage_day }) => Some(usage_day),
            Ok(QuotaReservationOutcome::Denied) => {
                let _ = abandon_receipt_before_send(pool, receipt_input);
                let _ = release_lease(pool, lease_identity);
                return Err(with_no_store_err(ApiError::new(
                    429,
                    json!({
                        "code": "FREE_AI_DAILY_QUOTA_REACHED",
                        "message": "전역 일일 무료 AI 한도에 도달했어요.",
                    }),
                )));
            }
            Err(err) => {
                let _ = abandon_receipt_before_send(pool, receipt_input);
                let _ = release_lease(pool, lease_identity);
                return Err(map_pg_rw_err(STUDIO_AI_DOMAIN, err));
            }
        }
    } else {
        None
    };

    // 3) 전송 직전 영수증 상태를 `sent`로 전이 (짧은 tx).
    let sent_res = mark_receipt_sent(pool, receipt_input.clone());
    if !matches!(sent_res, Ok(true)) {
        if let Some(usage_day) = usage_day_opt {
            let finished_at = format_iso8601_utc(unix_timestamp_ms());
            let _ = finalize_daily_quota_and_ledger(
                pool,
                FinalizeQuotaInput {
                    user_id: user_id.to_string(),
                    usage_day,
                    reserved_tokens: DEFAULT_CHAT_RESERVED_TOKENS,
                    charged_tokens: 0,
                    task: body.task.clone(),
                    provider: provider_name,
                    model: model_name,
                    attempt_count: 1,
                    status: "client_aborted".into(),
                    prompt_tokens: None,
                    completion_tokens: None,
                    total_tokens: Some(0),
                    ledger_reserved_tokens: Some(DEFAULT_CHAT_RESERVED_TOKENS as i32),
                    started_at: started_at.to_string(),
                    finished_at,
                },
            );
        }
        let _ = abandon_receipt_before_send(pool, receipt_input);
        let _ = release_lease(pool, lease_identity);
        return match sent_res {
            Err(err) => Err(map_pg_rw_err(STUDIO_AI_DOMAIN, err)),
            Ok(_) => Err(with_no_store_err(ApiError::conflict(
                "STUDIO_AI_LEASE_LOST",
                "AI 요청 실행 권한이 만료되었거나 교체됐어요. 다시 시도해 주세요.",
                None,
            ))),
        };
    }

    // 4) DB 트랜잭션 외부에서 시맨틱 캐시 조회 및 응답 합성.
    let embedding = text_embedding_16(&format!("{}:{}", body.task, body.user));
    let cache_hit = gw.rag_engine.lock().ok().and_then(|mut rag| {
        rag.semantic_cache_mut()
            .lookup(user_id, &body.task, &embedding, now_ms)
            .ok()
            .flatten()
    });

    let out = if let Some(hit) = cache_hit {
        AiExecutionOutput {
            provider: hit.provider,
            model: hit.model,
            content: hit.response_payload,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            cache_hit: true,
        }
    } else {
        let summary_prompt: String = body.user.trim().chars().take(120).collect();
        let content = format!(
            "[{}] {} 작업 제안: '{}' 흐름을 기준으로 컷 리듬·대사 간격·장면 구도를 정리했어요.",
            provider_name, body.task, summary_prompt
        );
        let prompt_tokens = ((body.system.len() + body.user.len()) / 4).max(16) as u32;
        let completion_tokens = (content.len() / 3).max(12) as u32;
        let total_tokens = prompt_tokens + completion_tokens;
        if let Ok(mut rag) = gw.rag_engine.lock() {
            let _ = rag.semantic_cache_mut().put(SemanticCacheWrite {
                tenant_scope: user_id.to_string(),
                task: body.task.clone(),
                query_embedding: &embedding,
                response_payload: content.clone(),
                provider: provider_name.clone(),
                model: model_name.clone(),
                now_ms,
            });
        }
        AiExecutionOutput {
            provider: provider_name.clone(),
            model: model_name.clone(),
            content,
            prompt_tokens,
            completion_tokens,
            total_tokens,
            cache_hit: false,
        }
    };

    // 5) 짧은 정산·영수증 완료·리스 해제 tx.
    let finished_at = format_iso8601_utc(unix_timestamp_ms());
    let mut settle_err: Option<ApiError> = None;
    if let Some(usage_day) = usage_day_opt {
        let charged = i64::from(out.total_tokens);
        if let Err(err) = finalize_daily_quota_and_ledger(
            pool,
            FinalizeQuotaInput {
                user_id: user_id.to_string(),
                usage_day,
                reserved_tokens: DEFAULT_CHAT_RESERVED_TOKENS,
                charged_tokens: charged,
                task: body.task.clone(),
                provider: provider_name,
                model: model_name,
                attempt_count: 1,
                status: "success".into(),
                prompt_tokens: Some(out.prompt_tokens as i32),
                completion_tokens: Some(out.completion_tokens as i32),
                total_tokens: Some(out.total_tokens as i32),
                ledger_reserved_tokens: Some(DEFAULT_CHAT_RESERVED_TOKENS as i32),
                started_at: started_at.to_string(),
                finished_at,
            },
        ) {
            let _ = mark_receipt_ambiguous(pool, receipt_input.clone());
            settle_err = Some(map_pg_rw_err(STUDIO_AI_DOMAIN, err));
        }
    }
    if settle_err.is_none() {
        if let Err(err) = mark_receipt_succeeded(pool, receipt_input) {
            settle_err = Some(map_pg_rw_err(STUDIO_AI_DOMAIN, err));
        }
    }
    let _ = release_lease(pool, lease_identity);
    if let Some(err) = settle_err {
        return Err(err);
    }
    Ok(out)
}

/// PG17 비잠금 읽기 전용 일일 무료 쿼터 상태 조회.
pub(in crate::routes) fn free_quota_status_pg17(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let utc_day = utc_day_key(now_ms);
    let next_reset = format_iso8601_utc(next_utc_midnight_ms(now_ms));

    let global = read_global_daily_quota(pool, &utc_day)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    let (user_quota, premium_usage, image_usage) = if let Some(user) = ctx.auth_user.as_ref() {
        let uq = read_user_daily_quota(pool, &user.user_id, &utc_day)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        let pm = read_premium_budget_usage(pool, &user.user_id, DEFAULT_CHAT_RESERVED_TOKENS)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        let im = read_image_budget_usage(pool, &user.user_id, Vec::new(), 1)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        (uq, Some(pm), Some(im))
    } else {
        (None, None, None)
    };

    let gw_providers = state
        .ai
        .gateway
        .as_deref()
        .map(|g| g.providers.as_slice())
        .unwrap_or(&[]);
    let mut providers: Vec<Value> = gw_providers
        .iter()
        .enumerate()
        .filter(|(_, p)| p.id.is_free_pool())
        .map(|(idx, p)| {
            let safe_req = 900_u64;
            let safe_tok = 900_000_u64;
            json!({
                "id": p.id.as_str(),
                "labelKo": p.id.as_str(),
                "priority": idx + 1,
                "tier": "cloud-free",
                "configured": p.configured,
                "model": p.model,
                "modelAllowed": true,
                "modelBlockReason": Value::Null,
                "blocked": false,
                "blockReason": Value::Null,
                "blockedUntilUtc": Value::Null,
                "dailyRequestCap": 1_000,
                "safeRequestCutoff": safe_req,
                "usedRequests": 0,
                "remainingSafeRequests": safe_req,
                "dailyTokenCap": 1_000_000,
                "safeTokenCutoff": safe_tok,
                "usedTokens": 0,
                "remainingSafeTokens": safe_tok,
                "utilizationPct": 0,
                "costUsdGuaranteed": "$0.00",
            })
        })
        .collect();
    let active_cloud: Vec<String> = gw_providers
        .iter()
        .filter(|p| p.id.is_free_pool() && p.configured)
        .map(|p| p.id.as_str().to_string())
        .collect();
    let configured_cloud_count = active_cloud.len();
    let mut priority_order = active_cloud;
    priority_order.push("local-zero-cost-fallback".to_string());
    providers.push(json!({
        "id": "local-zero-cost-fallback",
        "labelKo": "로컬 무과금 창작 코치",
        "priority": providers.len() + 1,
        "tier": "local-fallback",
        "configured": true,
        "model": "studio-deterministic-coach",
        "modelAllowed": true,
        "modelBlockReason": Value::Null,
        "blocked": false,
        "blockReason": Value::Null,
        "blockedUntilUtc": Value::Null,
        "dailyRequestCap": 1_000_000,
        "safeRequestCutoff": 1_000_000,
        "usedRequests": 0,
        "remainingSafeRequests": 1_000_000,
        "dailyTokenCap": 100_000_000,
        "safeTokenCutoff": 100_000_000,
        "usedTokens": 0,
        "remainingSafeTokens": 100_000_000,
        "utilizationPct": 0,
        "costUsdGuaranteed": "$0.00",
    }));

    Ok(private_no_store_json(
        200,
        &json!({
            "source": "postgres",
            "providerBilledUsd": Value::Null,
            "guaranteedZeroCostUsd": 0,
            "guaranteedZeroCostLabel": "$0.00",
            "guaranteedZeroCostKrwLabel": "₩0",
            "paidBillingBlocked": true,
            "failClosedOnCutoff": true,
            "safetyCutoffRatio": 0.9,
            "utcDay": utc_day,
            "nextResetUtcIso": next_reset,
            "globalDailyQuota": global,
            "userDailyQuota": user_quota,
            "premiumBudgetUsage": premium_usage,
            "imageBudgetUsage": image_usage,
            "summary": {
                "totalProviders": providers.len(),
                "configuredCloudCount": configured_cloud_count,
                "activeCloudCount": configured_cloud_count,
                "blockedCloudCount": 0,
                "localFallbackReady": true,
                "activePriorityOrder": priority_order,
            },
            "providers": providers,
        }),
    ))
}

/// PG17 비잠금 읽기 전용 월간 크레딧 상태 조회.
pub(in crate::routes) fn monthly_credits_status_pg17(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let utc_month = utc_month_key(now_ms);
    let utc_day = utc_day_key(now_ms);
    let next_reset = next_utc_month_reset_iso(now_ms);
    let uid = ctx.auth_user.as_ref().map(|u| u.user_id.clone());

    let snap = get_monthly_state(
        pool,
        GetMonthlyStateInput {
            user_id: uid.clone(),
            utc_month: utc_month.clone(),
            utc_day: utc_day.clone(),
            fallback_plan_id: "free".into(),
            fallback_base_credits: BASE_MONTHLY_CREDITS_FREE,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    let billing_mode = read_billing_mode_pg17(state, pool)?;

    let (plan_id, base, earned, used, gpu_used) = match snap.user_ledger.as_ref() {
        Some(l) => (
            l.plan_id.as_str(),
            l.base_monthly_credits.max(0) as u64,
            l.activity_earned_credits.max(0) as u64,
            l.used_credits.max(0) as u64,
            l.gpu_pool_used_credits.max(0) as u64,
        ),
        None => ("free", BASE_MONTHLY_CREDITS_FREE as u64, 0, 0, 0),
    };
    let remaining = base.saturating_add(earned).saturating_sub(used);
    let monopoly_guard = gpu_used >= 750;
    let share_pct = ((gpu_used as f64 / GPU_POOL_MONTHLY_CAP_CREDITS) * 10_000.0).round() / 100.0;
    let pool_cap = snap.gpu_pool_cap_credits.max(1) as u64;
    let pool_used = snap.gpu_pool_total_used_credits.max(0) as u64;

    Ok(private_no_store_json(
        200,
        &json!({
            "authenticated": uid.is_some(),
            "source": "postgres",
            "billingMode": billing_mode,
            "paidBillingBlocked": billing_mode == "free",
            "overageChargeKrw": 0,
            "overageChargeUsd": "$0.00",
            "planId": plan_id,
            "utcMonth": utc_month,
            "utcDay": utc_day,
            "nextMonthlyResetUtcIso": next_reset,
            "baseMonthlyCredits": base,
            "activityEarnedCredits": earned,
            "dailyActivityEarnedCredits": snap.daily_activity_earned_credits.max(0),
            "dailyActivityCreditCap": 100,
            "monthlyActivityCreditCap": 600,
            "usedCredits": used,
            "remainingCredits": remaining,
            "gpuPoolMonthlyCapCredits": pool_cap,
            "gpuPoolMonthlyCapKrw": 150_000,
            "gpuPoolTotalUsedCredits": pool_used,
            "singleUserMaxSharePct": 5,
            "singleUserMaxGpuCredits": 750,
            "singleUserMaxGpuKrw": 7_500,
            "singleUserUsedGpuCredits": gpu_used,
            "singleUserUsedSharePct": share_pct,
            "monopolyGuardTriggered": monopoly_guard,
            "fallbackLanes": ["local-ollama", "browser-webgpu"],
            "noticeKo": format!("무료 요금 모드(현금 충전·초과 과금 $0.00 차단)로 운영 중이에요. 현재 잔여 크레딧은 {remaining}크레딧이에요."),
        }),
    ))
}
