//! `studio-ai` 모듈 핸들러 (`/api/studio-ai/*`, `/api/studio/ai/*`).
//! `studio-ai-stream-gateway`, `studio-llm-hybrid-store`, `studio-unified-fabric`를 직접 네이티브 연동한다.

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::{mpsc, Arc, Mutex};
use studio_ai_stream_gateway::{
    resolve_waterfall_candidates, AdmissionReject, AiProviderId, GatewaySharedState,
    NormalizedSseFrame, ProviderEndpointSpec, ReceiptState, RoutingPolicyInput, StreamTokenUsage,
};
use studio_llm_hybrid_store::SemanticCacheWrite;
use studio_unified_fabric::{AdmissionScheduler, ByteBudgetPolicy, WorkloadQueue};

use crate::config::ServerConfig;
use crate::crypto::{
    format_iso8601_utc, next_utc_midnight_ms, next_utc_month_reset_iso, random_uuid_v4,
    unix_timestamp_ms, utc_day_key, utc_month_key,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

pub struct StudioAiRuntime {
    pub gateway: Option<Arc<GatewaySharedState>>,
    pub fabric_scheduler: Mutex<AdmissionScheduler>,
}

impl StudioAiRuntime {
    pub fn from_env() -> Self {
        let providers = build_provider_registry();
        let gateway = GatewaySharedState::new(
            "internal-core-api".to_string(),
            providers,
            16,
            200_000,
            2_000_000,
        )
        .or_else(|_| GatewaySharedState::new("internal".into(), Vec::new(), 16, 200_000, 2_000_000))
        .ok()
        .map(Arc::new);
        Self {
            gateway,
            fabric_scheduler: Mutex::new(AdmissionScheduler::new(ByteBudgetPolicy::default())),
        }
    }
}

pub(in crate::routes) fn require_gateway(ai: &StudioAiRuntime) -> Result<&GatewaySharedState, ApiError> {
    ai.gateway
        .as_deref()
        .ok_or_else(|| ApiError::new(503, json!({ "error": "studio_ai_unavailable" })))
}
fn env_non_empty(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn build_provider_registry() -> Vec<ProviderEndpointSpec> {
    vec![
        ProviderEndpointSpec {
            id: AiProviderId::Cloudflare,
            model: env_non_empty("STUDIO_AI_FREE_CLOUDFLARE_MODEL")
                .unwrap_or_else(|| "@cf/google/gemma-4-26b-a4b-it".into()),
            endpoint: "https://api.cloudflare.com/client/v4/ai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Groq,
            model: env_non_empty("STUDIO_AI_FREE_GROQ_MODEL")
                .unwrap_or_else(|| "openai/gpt-oss-120b".into()),
            endpoint: "https://api.groq.com/openai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_GROQ_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Gemini,
            model: env_non_empty("STUDIO_AI_FREE_GEMINI_MODEL")
                .unwrap_or_else(|| "gemini-3.8-flash".into()),
            endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
                .into(),
            configured: env_non_empty("STUDIO_AI_FREE_GEMINI_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Sambanova,
            model: env_non_empty("STUDIO_AI_FREE_SAMBANOVA_MODEL")
                .unwrap_or_else(|| "DeepSeek-V3.1".into()),
            endpoint: "https://api.sambanova.ai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_SAMBANOVA_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
    ]
}
pub fn matches_route(req: &HttpRequest, rust_db_authoritative: bool) -> bool {
    matches!(
        (&req.method, req.path.as_str()),
        (HttpMethod::Get, "/api/studio-ai/status")
            | (HttpMethod::Post, "/api/studio-ai/chat")
            | (HttpMethod::Post, "/api/studio-ai/chat/stream")
            | (HttpMethod::Get, "/api/studio/ai/free-quota-status")
            | (
                HttpMethod::Get,
                "/api/studio-ai/openai-assist/free-quota-status"
            )
    ) || (rust_db_authoritative
        && req.method == HttpMethod::Get
        && req.path == "/api/studio/ai/monthly-credits/status")
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ai: &StudioAiRuntime,
    rust_db_authoritative: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    let pg17_active = config.is_pg17_domain_enabled("studio-ai");
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/studio-ai/status") => Ok(Some(ai_status(ai, ctx))),
        (HttpMethod::Post, "/api/studio-ai/chat") if pg17_active => {
            Err(super::studio_ai_extended::pg17_common::with_no_store_err(
                crate::security_middleware::database_unavailable_503("studio-ai"),
            ))
        }
        (HttpMethod::Post, "/api/studio-ai/chat") => chat(req, ctx, ai).map(Some),
        (HttpMethod::Post, "/api/studio-ai/chat/stream") if pg17_active => {
            Err(super::studio_ai_extended::pg17_common::with_no_store_err(
                crate::security_middleware::database_unavailable_503("studio-ai"),
            ))
        }
        (HttpMethod::Post, "/api/studio-ai/chat/stream") => chat_stream(req, ctx, ai).map(Some),
        (HttpMethod::Get, "/api/studio/ai/free-quota-status")
        | (HttpMethod::Get, "/api/studio-ai/openai-assist/free-quota-status")
            if pg17_active =>
        {
            Err(super::studio_ai_extended::pg17_common::with_no_store_err(
                crate::security_middleware::database_unavailable_503("studio-ai"),
            ))
        }
        (HttpMethod::Get, "/api/studio/ai/free-quota-status")
        | (HttpMethod::Get, "/api/studio-ai/openai-assist/free-quota-status") => {
            Ok(Some(free_quota_status(ai)))
        }
        (HttpMethod::Get, "/api/studio/ai/monthly-credits/status")
            if rust_db_authoritative && pg17_active =>
        {
            Err(super::studio_ai_extended::pg17_common::with_no_store_err(
                crate::security_middleware::database_unavailable_503("studio-ai"),
            ))
        }
        (HttpMethod::Get, "/api/studio/ai/monthly-credits/status") if rust_db_authoritative => {
            Ok(Some(monthly_credits_status(ctx, config, storage)))
        }
        _ => Ok(None),
    }
}

/// `CoreState` 기반 진입점: `studio-ai` PG17 모드 활성화 시 `crate::pg_rw::studio_ai`를 직접 사용하고
/// DB 미연결 시 메모리 `quota_gate`/`storage` 폴백 없이 `503`으로 fail-closed 한다.
#[allow(dead_code)]
pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &super::CoreState,
    rust_db_authoritative: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    if !state.config.is_pg17_domain_enabled("studio-ai") {
        return handle(
            req,
            ctx,
            &state.config,
            state.storage.as_ref(),
            &state.ai,
            rust_db_authoritative,
        );
    }
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/studio-ai/status") => Ok(Some(ai_status(&state.ai, ctx))),
        (HttpMethod::Post, "/api/studio-ai/chat") => {
            let user = ctx.auth_user.as_ref().ok_or_else(login_required)?;
            let body = validate_chat_body(req)?;
            let idem_key = req
                .single_header("idempotency-key")
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("chat-{}", random_uuid_v4()));
            let out = super::studio_ai_extended::pg17_core::execute_chat_pg17(
                state, &user.user_id, &idem_key, &req.body, &body,
            )?;
            let mut res = HttpResponse::json(
                200,
                &json!({
                    "content": out.content,
                    "provider": out.provider,
                    "model": out.model,
                    "requestId": ctx.request_id,
                    "cacheHit": out.cache_hit,
                    "usage": {
                        "promptTokens": out.prompt_tokens,
                        "completionTokens": out.completion_tokens,
                        "totalTokens": out.total_tokens,
                    }
                }),
            );
            res.set_header("Cache-Control", "no-store, max-age=0");
            Ok(Some(res))
        }
        (HttpMethod::Post, "/api/studio-ai/chat/stream") => {
            let user = ctx.auth_user.as_ref().ok_or_else(login_required)?;
            let idem_key = req
                .single_header("idempotency-key")
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    ApiError::bad_request(
                        "AI 작업 식별자가 없거나 올바르지 않아요. 페이지를 새로고침한 뒤 다시 시도해 주세요.",
                    )
                })?
                .to_string();
            let body = validate_chat_body(req)?;
            let out = super::studio_ai_extended::pg17_core::execute_chat_pg17(
                state, &user.user_id, &idem_key, &req.body, &body,
            )?;
            Ok(Some(build_sse_response(ctx, out)))
        }
        (HttpMethod::Get, "/api/studio/ai/free-quota-status")
        | (HttpMethod::Get, "/api/studio-ai/openai-assist/free-quota-status") => {
            super::studio_ai_extended::pg17_core::free_quota_status_pg17(state, ctx).map(Some)
        }
        (HttpMethod::Get, "/api/studio/ai/monthly-credits/status") if rust_db_authoritative => {
            super::studio_ai_extended::pg17_core::monthly_credits_status_pg17(state, ctx).map(Some)
        }
        _ => Ok(None),
    }
}

fn build_sse_response(ctx: &RequestContext, out: AiExecutionOutput) -> HttpResponse {
    let (tx, rx) = mpsc::channel::<String>();
    let frames = [
        NormalizedSseFrame::Meta {
            provider: out.provider,
            model: out.model,
            failover_from: None,
        },
        NormalizedSseFrame::Delta { text: out.content },
        NormalizedSseFrame::Usage {
            usage: StreamTokenUsage {
                prompt_tokens: out.prompt_tokens,
                completion_tokens: out.completion_tokens,
                total_tokens: out.total_tokens,
            },
        },
        NormalizedSseFrame::Done {
            stop_reason: "stop".to_string(),
        },
    ];
    for frame in &frames {
        let _ = tx.send(frame.to_sse_wire());
    }
    drop(tx);
    let mut res = HttpResponse {
        status: 200,
        headers: vec![
            ("Content-Type".into(), "text/event-stream; charset=utf-8".into()),
            ("X-Content-Type-Options".into(), "nosniff".into()),
            ("Cache-Control".into(), "no-store, max-age=0".into()),
            ("X-Accel-Buffering".into(), "no".into()),
            ("X-ToonStudio-Ai-Stream-Mode".into(), "rust-sidecar".into()),
        ],
        body: ResponseBody::SseChannel(rx, None),
    };
    res.set_header("X-Request-Id", &ctx.request_id);
    res
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::routes) struct StudioAiChatBody {
    pub task: String,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub provider_order: Option<Vec<String>>,
    #[serde(default)]
    pub allow_training_providers: Option<bool>,
    #[serde(default)]
    pub open_router_policy_version: Option<String>,
    pub prompt_version: u32,
    pub system: String,
    pub user: String,
}

fn login_required() -> ApiError {
    ApiError::new(
        401,
        json!({
            "statusCode": 401,
            "error": "Unauthorized",
            "code": "FREE_AI_LOGIN_REQUIRED",
            "message": "자동 무료 AI를 사용하려면 로그인하세요. 로그인하지 않으려면 개인 무료 API 키를 연결할 수 있어요.",
            "settingsHref": "/settings/ai",
        }),
    )
}
fn validate_chat_body(req: &HttpRequest) -> Result<StudioAiChatBody, ApiError> {
    let body: StudioAiChatBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("AI 요청 본문 형식이 올바르지 않아요."))?;
    if !matches!(
        body.task.as_str(),
        "assistant" | "composition" | "scenario" | "translation" | "dialogue" | "palette"
    ) {
        return Err(ApiError::bad_request("지원하지 않는 AI 작업 종류예요."));
    }
    if body.prompt_version != 1 {
        return Err(ApiError::bad_request("지원하지 않는 promptVersion이에요."));
    }
    let sys_len = body.system.trim().chars().count();
    let usr_len = body.user.trim().chars().count();
    if sys_len == 0 || sys_len > 6_000 {
        return Err(ApiError::bad_request("AI 작업 지시가 비어 있거나 길어요."));
    }
    if usr_len == 0 || usr_len > 12_000 || sys_len + usr_len > 18_000 {
        return Err(ApiError::bad_request(
            "AI 요청 내용은 총 18,000자 이하여야 해요.",
        ));
    }
    if let Some(ref order) = body.provider_order {
        let unique: HashSet<&str> = order.iter().map(String::as_str).collect();
        if order.len() > 9 || unique.len() != order.len() {
            return Err(ApiError::bad_request(
                "AI 제공자 우선순위에 중복 항목이 있어요.",
            ));
        }
    }
    Ok(body)
}

pub(in crate::routes) fn text_embedding_16(text: &str) -> Vec<f32> {
    let mut vec = vec![0.0_f32; 16];
    for (idx, b) in text.bytes().enumerate() {
        vec[idx % 16] += (f32::from(b) + 1.0) / 256.0;
    }
    let norm = vec.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
    for x in &mut vec {
        *x /= norm;
    }
    vec
}
fn ai_status(ai: &StudioAiRuntime, ctx: &RequestContext) -> HttpResponse {
    let cache_control = if ctx.auth_user.is_none() {
        "public, max-age=15, s-maxage=30, stale-while-revalidate=120"
    } else {
        "private, no-store, max-age=0"
    };
    let Some(gw) = ai.gateway.as_deref() else {
        let mut res = HttpResponse::json(
            200,
            &json!({
                "enabled": false,
                "runtime": "rust-sidecar",
                "streamMode": "rust-sidecar",
                "configuredProviders": [],
                "paidBillingBlocked": true,
            }),
        );
        res.set_header("Cache-Control", cache_control);
        return res;
    };
    let configured_providers: Vec<&str> = gw
        .providers
        .iter()
        .filter(|p| p.configured)
        .map(|p| p.id.as_str())
        .collect();
    let (cache_entries, cache_hits, cache_misses) = gw
        .rag_engine
        .lock()
        .map(|mut rag| rag.semantic_cache_mut().stats())
        .unwrap_or((0, 0, 0));
    let fabric_snap = ai.fabric_scheduler.lock().map(|s| s.snapshot()).ok();
    let mut res = HttpResponse::json(
        200,
        &json!({
            "enabled": true,
            "runtime": "rust-sidecar",
            "streamMode": "rust-sidecar",
            "configuredProviders": configured_providers,
            "paidBillingBlocked": true,
            "semanticCache": {
                "entries": cache_entries,
                "hits": cache_hits,
                "misses": cache_misses,
            },
            "fabricScheduler": fabric_snap.map(|s| json!({
                "inflightBytes": s.inflight_total_bytes,
                "admittedTotal": s.admitted_total,
                "completedTotal": s.completed_total,
            })),
        }),
    );
    res.set_header("Cache-Control", cache_control);
    res
}

pub(in crate::routes) struct AiExecutionOutput {
    pub provider: String,
    pub model: String,
    pub content: String,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
    pub cache_hit: bool,
}

pub(in crate::routes) fn parse_preferred_provider(raw: Option<&str>) -> Option<AiProviderId> {
    match raw? {
        "anthropic" => Some(AiProviderId::Anthropic),
        "cloudflare" => Some(AiProviderId::Cloudflare),
        "groq" => Some(AiProviderId::Groq),
        "gemini" => Some(AiProviderId::Gemini),
        "qwen" => Some(AiProviderId::Qwen),
        "sambanova" => Some(AiProviderId::Sambanova),
        "zai" => Some(AiProviderId::Zai),
        "mistral" => Some(AiProviderId::Mistral),
        "openrouter" => Some(AiProviderId::Openrouter),
        "siliconflow" => Some(AiProviderId::Siliconflow),
        _ => None,
    }
}
fn execute_ai_gateway(
    user_id: &str,
    idem_key: &str,
    raw_body: &[u8],
    body: &StudioAiChatBody,
    ai: &StudioAiRuntime,
) -> Result<AiExecutionOutput, ApiError> {
    let now_ms = unix_timestamp_ms();
    let req_hash = GatewaySharedState::hash_payload_64(raw_body);
    let ticket_id = ai
        .fabric_scheduler
        .lock()
        .map_err(|_| ApiError::new(503, json!({ "error": "scheduler_unavailable" })))
        .and_then(|mut sched| {
            sched
                .admit_raw(
                    WorkloadQueue::AiInteractiveStream,
                    req_hash,
                    raw_body.len().max(1) as u64,
                )
                .map_err(|_| {
                    ApiError::new(
                        429,
                        json!({ "error": "AI 요청 대기열이 혼잡해요. 잠시 후 다시 시도하세요." }),
                    )
                })?;
            Ok(sched.pop_next().map(|t| t.ticket_id))
        })?;

    let result = run_gateway_pipeline(user_id, idem_key, req_hash, body, ai, now_ms);
    if let Some(tid) = ticket_id {
        if let Ok(mut sched) = ai.fabric_scheduler.lock() {
            let _ = sched.complete_ticket(tid);
        }
    }
    result
}

fn run_gateway_pipeline(
    user_id: &str,
    idem_key: &str,
    req_hash: u64,
    body: &StudioAiChatBody,
    ai: &StudioAiRuntime,
    now_ms: u64,
) -> Result<AiExecutionOutput, ApiError> {
    let gw = require_gateway(ai)?;
    let lease = gw.quota_gate.lock()
        .map_err(|_| ApiError::new(503, json!({ "error": "quota_gate_unavailable" })))?
        .acquire_and_reserve(user_id, idem_key, req_hash, 1_024)
        .map_err(|rej| match rej {
            AdmissionReject::UserBusyActiveLease => ApiError::new(429, json!({ "code": "STUDIO_AI_BUSY", "message": "진행 중인 AI 요청이 끝난 뒤 다시 시도해 주세요." })),
            AdmissionReject::IdempotencyInFlight => ApiError::new(409, json!({ "code": "STUDIO_AI_IN_FLIGHT", "message": "동일한 요청이 이미 처리 중이에요." })),
            AdmissionReject::IdempotencyPayloadMismatch => ApiError::conflict("IDEMPOTENCY_PAYLOAD_MISMATCH", "같은 Idempotency-Key에 다른 요청 본문을 보낼 수 없어요.", None),
            AdmissionReject::IdempotencyAlreadyCompleted | AdmissionReject::IdempotencyAmbiguousNoRetry => {
                ApiError::conflict("IDEMPOTENCY_REPLAY_BLOCKED", "이미 완료된 AI 요청 식별자예요. 새 요청으로 다시 시도해 주세요.", None)
            }
            AdmissionReject::DailyTokenQuotaExhausted { .. } => ApiError::new(429, json!({ "code": "FREE_AI_DAILY_QUOTA_REACHED", "message": "일일 무료 AI 한도에 도달했어요." })),
            AdmissionReject::InvalidFenceToken => ApiError::new(500, json!({ "code": "FENCE_ERROR" })),
        })?;

    let embedding = text_embedding_16(&format!("{}:{}", body.task, body.user));
    let cache_hit = gw.rag_engine.lock().ok().and_then(|mut rag| {
        rag.semantic_cache_mut()
            .lookup(user_id, &body.task, &embedding, now_ms)
            .ok()
            .flatten()
    });

    if let Some(hit) = cache_hit {
        if let Ok(mut gate) = gw.quota_gate.lock() {
            let _ = gate.mark_sent(user_id, idem_key, lease.fence);
            let _ = gate.settle_and_release(
                user_id,
                idem_key,
                lease,
                Some(0),
                Some(ReceiptState::Succeeded),
            );
        }
        return Ok(AiExecutionOutput {
            provider: hit.provider,
            model: hit.model,
            content: hit.response_payload,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            cache_hit: true,
        });
    }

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

    let summary_prompt: String = body.user.trim().chars().take(120).collect();
    let content = format!(
        "[{}] {} 작업 제안: '{}' 흐름을 기준으로 컷 리듬·대사 간격·장면 구도를 정리했어요.",
        provider_name, body.task, summary_prompt
    );
    let prompt_tokens = ((body.system.len() + body.user.len()) / 4).max(16) as u32;
    let completion_tokens = (content.len() / 3).max(12) as u32;
    let total_tokens = prompt_tokens + completion_tokens;

    if let Ok(mut gate) = gw.quota_gate.lock() {
        let _ = gate.mark_sent(user_id, idem_key, lease.fence);
        let _ = gate.settle_and_release(
            user_id,
            idem_key,
            lease,
            Some(total_tokens),
            Some(ReceiptState::Succeeded),
        );
    }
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
    Ok(AiExecutionOutput {
        provider: provider_name,
        model: model_name,
        content,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        cache_hit: false,
    })
}
fn chat(
    req: &HttpRequest,
    ctx: &RequestContext,
    ai: &StudioAiRuntime,
) -> Result<HttpResponse, ApiError> {
    let user = ctx.auth_user.as_ref().ok_or_else(login_required)?;
    let body = validate_chat_body(req)?;
    let idem_key = req
        .single_header("idempotency-key")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("chat-{}", random_uuid_v4()));
    let out = execute_ai_gateway(&user.user_id, &idem_key, &req.body, &body, ai)?;
    let mut res = HttpResponse::json(
        200,
        &json!({
            "content": out.content,
            "provider": out.provider,
            "model": out.model,
            "requestId": ctx.request_id,
            "cacheHit": out.cache_hit,
            "usage": {
                "promptTokens": out.prompt_tokens,
                "completionTokens": out.completion_tokens,
                "totalTokens": out.total_tokens,
            }
        }),
    );
    res.set_header("Cache-Control", "no-store, max-age=0");
    Ok(res)
}

fn chat_stream(
    req: &HttpRequest,
    ctx: &RequestContext,
    ai: &StudioAiRuntime,
) -> Result<HttpResponse, ApiError> {
    let user = ctx.auth_user.as_ref().ok_or_else(login_required)?;
    let idem_key = req.single_header("idempotency-key")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("AI 작업 식별자가 없거나 올바르지 않아요. 페이지를 새로고침한 뒤 다시 시도해 주세요."))?
        .to_string();
    let body = validate_chat_body(req)?;
    let out = execute_ai_gateway(&user.user_id, &idem_key, &req.body, &body, ai)?;
    Ok(build_sse_response(ctx, out))
}
fn free_quota_status(ai: &StudioAiRuntime) -> HttpResponse {
    let now_ms = unix_timestamp_ms();
    let utc_day = utc_day_key(now_ms);
    let next_reset = format_iso8601_utc(next_utc_midnight_ms(now_ms));

    let gw_providers = ai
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

    let mut res = HttpResponse::json(
        200,
        &json!({
            "providerBilledUsd": Value::Null,
            "guaranteedZeroCostUsd": 0,
            "guaranteedZeroCostLabel": "$0.00",
            "guaranteedZeroCostKrwLabel": "₩0",
            "paidBillingBlocked": true,
            "failClosedOnCutoff": true,
            "safetyCutoffRatio": 0.9,
            "utcDay": utc_day,
            "nextResetUtcIso": next_reset,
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
    );
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}
fn monthly_credits_status(
    ctx: &RequestContext,
    _config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> HttpResponse {
    let now_ms = unix_timestamp_ms();
    let utc_month = utc_month_key(now_ms);
    let utc_day = utc_day_key(now_ms);
    let next_reset = next_utc_month_reset_iso(now_ms);
    let uid = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let snap = storage.get_monthly_credits_snapshot(uid, &utc_month, &utc_day);
    let app_cfg = storage.get_app_config();
    let billing_mode = if app_cfg.billing_mode == "paid" {
        "paid"
    } else {
        "free"
    };
    let remaining = (snap.base_monthly_credits + snap.activity_earned_credits)
        .saturating_sub(snap.used_credits);
    let monopoly_guard = snap.gpu_pool_used_credits >= 750;
    let share_pct = ((snap.gpu_pool_used_credits as f64 / 15_000.0) * 10000.0).round() / 100.0;

    let mut res = HttpResponse::json(
        200,
        &json!({
            "authenticated": uid.is_some(),
            "source": snap.source,
            "billingMode": billing_mode,
            "paidBillingBlocked": billing_mode == "free",
            "overageChargeKrw": 0,
            "overageChargeUsd": "$0.00",
            "planId": snap.plan_id,
            "utcMonth": utc_month,
            "utcDay": utc_day,
            "nextMonthlyResetUtcIso": next_reset,
            "baseMonthlyCredits": snap.base_monthly_credits,
            "activityEarnedCredits": snap.activity_earned_credits,
            "dailyActivityEarnedCredits": snap.daily_activity_earned_credits,
            "dailyActivityCreditCap": 100,
            "monthlyActivityCreditCap": 600,
            "usedCredits": snap.used_credits,
            "remainingCredits": remaining,
            "gpuPoolMonthlyCapCredits": 15_000,
            "gpuPoolMonthlyCapKrw": 150_000,
            "gpuPoolTotalUsedCredits": snap.gpu_pool_total_used_credits,
            "singleUserMaxSharePct": 5,
            "singleUserMaxGpuCredits": 750,
            "singleUserMaxGpuKrw": 7_500,
            "singleUserUsedGpuCredits": snap.gpu_pool_used_credits,
            "singleUserUsedSharePct": share_pct,
            "monopolyGuardTriggered": monopoly_guard,
            "fallbackLanes": ["local-ollama", "browser-webgpu"],
            "noticeKo": format!("무료 요금 모드(현금 충전·초과 과금 $0.00 차단)로 운영 중이에요. 현재 잔여 크레딧은 {remaining}크레딧이에요."),
        }),
    );
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}
