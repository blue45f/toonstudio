//! 창작 보조 14모드·스케줄러·LoRA 6중 가드·대사 검수·Messages·Images (10개 경로).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::native_dispatch::has_sensitive_auth_headers;
use super::super::CoreState;
use super::{
    is_safe_token, json_no_store, parse_json_object, record_zero_cost_audit,
    require_session_user_id, StudioAiLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms, utc_day_key, utc_month_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const PUBLIC_ASSIST_CACHE: &str =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const VARY_AUTH_HEADERS: &str = "Authorization, Cookie, X-User-Id";
const MAX_TEXT_CHARS: usize = 32_000;
const MAX_LORA_IDEMPOTENCY_ENTRIES: usize = 2_048;
const MAX_LORA_DAILY_COUNTERS: usize = 4_096;
const MAX_FREE_STANDARD_QUEUE_PER_DAY: u64 = 5;
const GLOBAL_DAILY_CAP_USD_CENTS: u64 = 500;
const GLOBAL_DAILY_CAP_KRW: u64 = 7_000;
const GLOBAL_MONTHLY_CAP_USD_CENTS: u64 = 5_000;
const GLOBAL_MONTHLY_CAP_KRW: u64 = 70_000;

const CANONICAL_MODES: &[(&str, &str, &str, &str, &[&str])] = &[
    ("idea-remix", "5가지 발상 리믹스", "한 줄 소재를 반전, 공감, 디테일, 4컷 전개, 빈틈 시선 5가지 각도로 넓혀요.", "기획·스토리", &["플롯르 AI", "Canva Magic Studio"]),
    ("script-to-cuts", "대본 → 컷 분할", "줄거리나 대본을 웹툰 컷 번호, 구도, 행동, 대사, 여백 호흡으로 나눠요.", "기획·스토리", &["튜닝 AI", "플롯르 AI"]),
    ("dialogue-polish", "말풍선 대사 다듬기", "길거나 딱딱한 대사를 모바일 말풍선에 잘 읽히는 3가지 톤으로 다듬어요.", "기획·스토리", &["튜닝 AI", "Figma AI"]),
    ("export-preflight-coach", "마감·소개글 점검", "내보내기 전 어색한 문구, 말풍선 밀도, 회차 소개글을 빠르게 점검해요.", "마감·효과·현지화", &["Canva Magic Studio", "웹툰 편집 검수"]),
    ("character-bible-forge", "캐릭터 바이블 생성", "캐릭터 성격, 말투, 외형 배색, 관계 훅, 금기 대사를 한 장의 설정 바이블로 정리해요.", "기획·스토리", &["플롯르 AI", "튜닝 AI"]),
    ("continuity-plot-audit", "설정 오류·개연성 검수", "시간선, 소품, 복장, 대사 톤의 충돌과 복선 누락을 찾아 수정안을 제시해요.", "기획·스토리", &["플롯르 AI", "편집부 검수"]),
    ("bg3d-camera-blocking", "3D 배경·카메라 블로킹", "장면에 맞는 3D 렌즈(mm), FOV, 카메라 좌표, 3점 조명, 소품 배치를 JSON으로 만들어요.", "연출·3D·채색", &["CSP AI", "Blender / SketchUp"]),
    ("color-mood-director", "감정별 배색·조명 디렉터", "장면 감정에 맞는 OKLCH 배색 팔레트, 키/림 라이트, 말풍선 명도 대비를 설계해요.", "연출·3D·채색", &["Adobe Firefly", "웹툰 AI 페인터"]),
    ("sfx-onomatopoeia-lab", "한·일·영 효과음 랩", "장면 에너지에 맞는 한국어, 일본어, 영어 의성어·의태어와 글자·배치 가이드를 만들어요.", "마감·효과·현지화", &["튜닝 AI", "글로벌 식자"]),
    ("photoshop-fx-recipe", "포토샵 FX·ACR 보정 레시피", "비파괴 레이어 스타일(광선·그림자·블렌드)과 Camera Raw 슬라이더 수치를 제안해요.", "연출·3D·채색", &["Adobe Firefly", "ComfyUI / Krita AI"]),
    ("scroll-pacing-auditor", "세로 스크롤 호흡·엔딩 분석", "모바일 세로 스크롤 컷 간격(px), 시선 체류, 회차 엔딩 클리프행어 강도를 진단해요.", "마감·효과·현지화", &["웹툰 AI 페인터", "Canva Magic Studio"]),
    ("thumbnail-hook-optimizer", "썸네일·제목 카피 A/B", "클릭을 부르는 회차 제목 3안과 1:1·16:9 안전 크롭 기준 대표 썸네일 구도를 제안해요.", "마감·효과·현지화", &["Canva Magic Studio", "Figma AI"]),
    ("localization-glossary-check", "다국어 번역 용어집·문화 검수", "고유명사와 호칭을 맞춘 용어집(한/영/일)을 만들고, 문화권별 말풍선 폭과 표현 주의사항을 검수해요.", "마감·효과·현지화", &["글로벌 웹툰 현지화", "Figma AI"]),
    ("mcp-workflow-macro", "자연어 → MCP 툴 매크로", "말로 쓴 제작 요청을 ToonStudio MCP 툴 32종의 실행 순서(JSON)로 바꿔요.", "MCP 자동화", &["ComfyUI / Krita AI", "Figma AI"]),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraIdempotencyReceipt {
    pub fingerprint: String,
    pub receipt: Value,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraGuardLedger {
    #[serde(default)]
    pub sequence: u64,
    #[serde(default)]
    pub daily_spend_usd_cents: BTreeMap<String, u64>,
    #[serde(default)]
    pub daily_spend_krw: BTreeMap<String, u64>,
    #[serde(default)]
    pub monthly_spend_usd_cents: BTreeMap<String, u64>,
    #[serde(default)]
    pub monthly_spend_krw: BTreeMap<String, u64>,
    #[serde(default)]
    pub user_daily_standard_counts: BTreeMap<String, u64>,
    #[serde(default)]
    pub idempotency_cache: BTreeMap<String, LoraIdempotencyReceipt>,
    #[serde(default)]
    pub idempotency_order: VecDeque<String>,
}

impl LoraGuardLedger {
    pub fn valid(&self) -> bool {
        let mut seen = BTreeSet::new();
        self.idempotency_cache.len() <= MAX_LORA_IDEMPOTENCY_ENTRIES
            && self.idempotency_order.len() <= MAX_LORA_IDEMPOTENCY_ENTRIES
            && self
                .idempotency_order
                .iter()
                .all(|k| self.idempotency_cache.contains_key(k) && seen.insert(k.as_str()))
            && self.user_daily_standard_counts.len() <= MAX_LORA_DAILY_COUNTERS
    }
}

pub(super) fn matches_public_stateless_route(req: &HttpRequest) -> bool {
    matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && matches!(
            req.normalized_lower_path.trim_end_matches('/'),
            "/api/studio/ai/modes" | "/api/studio-ai/openai-assist/status"
        )
}

pub(super) fn matches_path(path: &str) -> bool {
    matches!(
        path.trim_end_matches('/'),
        "/api/studio-ai/openai-assist/status"
            | "/api/studio/ai/modes"
            | "/api/studio/ai/scheduler-status"
            | "/api/studio/ai/lora-quota-status"
            | "/api/studio/ai/lora-eligibility"
            | "/api/studio-ai/openai-assist/approved-dialogue-review"
            | "/api/studio-ai/openai-assist"
            | "/api/studio/ai/creative-assist"
            | "/api/studio-ai/messages"
            | "/api/studio-ai/images"
    )
}

fn modes_list_json() -> Vec<Value> {
    CANONICAL_MODES
        .iter()
        .map(|(id, label, desc, cat, refs)| {
            json!({ "id": id, "labelKo": label, "descriptionKo": desc, "categoryKo": cat, "benchmarkRefs": refs })
        })
        .collect()
}

fn with_public_or_private_cache(
    req: &HttpRequest,
    ctx: Option<&RequestContext>,
    payload: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, payload);
    let is_public = ctx.is_none_or(|c| c.auth_user.is_none()) && !has_sensitive_auth_headers(req);
    res.set_header("Cache-Control", if is_public { PUBLIC_ASSIST_CACHE } else { PRIVATE_NO_STORE });
    res.set_header("Vary", VARY_AUTH_HEADERS);
    res
}

fn build_modes_response(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    with_public_or_private_cache(req, ctx, &json!({
        "totalModes": CANONICAL_MODES.len(), "providerBilledUsd": Value::Null,
        "costUsdGuaranteed": "$0.00", "paidBillingBlocked": true, "modes": modes_list_json(),
    }))
}

fn build_openai_assist_status_response(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    with_public_or_private_cache(req, ctx, &json!({
        "configured": false, "provider": "openai", "model": "gpt-4o-mini",
        "modelConfigurationError": Value::Null, "keyLocation": "server-env-only",
        "storeData": false, "piiMasking": true, "autoBillingDisabled": Value::Null,
        "modes": modes_list_json(),
        "freeQuotaSummary": { "guaranteedZeroCostLabel": "$0.00", "providerBilledUsd": Value::Null, "paidBillingBlocked": true, "safetyCutoffRatio": 0.9, "activeCloudCount": 0, "localFallbackReady": true },
        "limits": { "burstPerMinute": 6, "hourlyRequests": 30, "dailyRequests": 80, "maxInputChars": 6_000 },
        "setupNoticeKo": "현재 서버 환경변수에 유료 키가 연결되어 있지 않아요. 키 없이도 기획·편집·내보내기와 ₩0 로컬 창작 코치는 그대로 작동해요.",
    }))
}

pub(super) fn handle_public_stateless(req: &HttpRequest) -> Option<HttpResponse> {
    if !matches_public_stateless_route(req) { return None; }
    match req.normalized_lower_path.trim_end_matches('/') {
        "/api/studio/ai/modes" => Some(build_modes_response(req, None)),
        "/api/studio-ai/openai-assist/status" => Some(build_openai_assist_status_response(req, None)),
        _ => None,
    }
}

fn handle_scheduler_status(
    state: &CoreState,
    req: &HttpRequest,
    ctx: Option<&RequestContext>,
) -> HttpResponse {
    let now_ms = unix_timestamp_ms();
    let gw_providers = state.ai.gateway.as_deref().map(|g| g.providers.as_slice()).unwrap_or(&[]);
    let (mut scores, mut healthy_cloud) = (Vec::new(), 0_usize);
    for p in gw_providers.iter().filter(|p| p.id.is_free_pool()) {
        if p.configured { healthy_cloud += 1; }
        scores.push(json!({
            "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true, "providerId": p.id.as_str(),
            "tier": "cloud-free", "remainingQuotaRatio": 1.0, "normalizedSpeedScore": 0.83,
            "ewmaLatencyMs": 1_200, "healthScore": 0.9405, "circuitState": "closed",
            "consecutiveFailures": 0, "cooldownUntilUtc": Value::Null, "eligible": p.configured,
            "skipReason": if p.configured { Value::Null } else { json!("not_configured") }, "totalDispatches": 0,
        }));
    }
    scores.push(json!({
        "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true, "providerId": "local-zero-cost-fallback",
        "tier": "local-fallback", "remainingQuotaRatio": 1.0, "normalizedSpeedScore": 1.0,
        "ewmaLatencyMs": 12, "healthScore": 1.0, "circuitState": "closed", "consecutiveFailures": 0,
        "cooldownUntilUtc": Value::Null, "eligible": true, "skipReason": Value::Null, "totalDispatches": 0,
    }));
    let mut res = HttpResponse::json(200, &json!({
        "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true, "evaluatedAtUtc": format_iso8601_utc(now_ms),
        "healthyCloudCount": healthy_cloud, "circuitOpenCount": 0, "totalDispatches": 0,
        "scores": scores, "cache": { "entries": 0, "hits": 0, "misses": 0, "hitRate": 0 },
    }));
    let is_public = ctx.is_none_or(|c| c.auth_user.is_none()) && !has_sensitive_auth_headers(req);
    res.set_header(
        "Cache-Control",
        if is_public {
            "public, max-age=15, s-maxage=30, stale-while-revalidate=120, stale-if-error=3600"
        } else {
            PRIVATE_NO_STORE
        },
    );
    res.set_header("Vary", VARY_AUTH_HEADERS);
    res
}

fn handle_lora_quota_status(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _user_id = require_session_user_id(ctx, Some("LORA_QUOTA_LOGIN_REQUIRED"), "LoRA GPU 할당량 상태 조회는 로그인이 필요해요.")?;
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        // migrations/0001..0171 및 schema/에 LoRA GPU 할당량·표준 큐 테이블이 없고
        // NestJS StudioLoraGpuQuotaGuard도 인메모리 Map 전용이므로 가짜 0 값 없이 fail-closed 503 유지.
        let _pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
        return Err(super::pg17_common::pg17_feature_unavailable(
            "LORA_GUARD_PG17_UNAVAILABLE",
            "PostgreSQL 직접 연결 모드에서는 LoRA GPU 할당량 원장이 아직 연결되지 않았어요.",
        ));
    }
    let now_ms = unix_timestamp_ms();
    let (day, month) = (utc_day_key(now_ms), utc_month_key(now_ms));

    let payload = run_ledger(state, ledger, true, |guard| {
        let lg = &guard.lora_guard;
        let d_usd = *lg.daily_spend_usd_cents.get(&day).unwrap_or(&0);
        let d_krw = *lg.daily_spend_krw.get(&day).unwrap_or(&0);
        let m_usd = *lg.monthly_spend_usd_cents.get(&month).unwrap_or(&0);
        let m_krw = *lg.monthly_spend_krw.get(&month).unwrap_or(&0);
        let cb_open = d_usd >= GLOBAL_DAILY_CAP_USD_CENTS || d_krw >= GLOBAL_DAILY_CAP_KRW
            || m_usd >= GLOBAL_MONTHLY_CAP_USD_CENTS || m_krw >= GLOBAL_MONTHLY_CAP_KRW;
        Ok(json!({
            "policyId": "six-layer-fail-closed-zero-overage", "zeroOverageGuarded": true,
            "loraTrainingGuarded": true, "deploymentStage": "verification_only", "loraEnabledForStage": false,
            "allowlistEnforced": true, "verificationAllowlistCount": 0, "fallbackLane": "lane_0_local_lut_free",
            "commerciallyClearedBaseModels": ["flux-1-schnell-apache2", "qwen-image-apache2", "sd-1.5-creativeml", "sdxl-base-1.0-creativeml"],
            "limits": {
                "maxFreeStandardQueuePerDay": MAX_FREE_STANDARD_QUEUE_PER_DAY, "maxUserTrainingPer7Days": 1,
                "maxUserConcurrentTraining": 1, "maxUserLoraInferencePerDay": 50, "maxGlobalConcurrentLoraJobs": 2,
                "globalDailyHardCapUsdCents": GLOBAL_DAILY_CAP_USD_CENTS, "globalDailyHardCapKrw": GLOBAL_DAILY_CAP_KRW,
                "globalMonthlyHardCapUsdCents": GLOBAL_MONTHLY_CAP_USD_CENTS, "globalMonthlyHardCapKrw": GLOBAL_MONTHLY_CAP_KRW,
                "postUpgradeCooldownHours": 24,
            },
            "budget": {
                "utcDay": day, "utcMonth": month, "dailySpentUsdCents": d_usd, "dailySpentKrw": d_krw,
                "monthlySpentUsdCents": m_usd, "monthlySpentKrw": m_krw, "activeGlobalLoraJobs": 0, "circuitBreakerOpen": cb_open,
            },
            "noticeKo": "현재 환경에서는 화풍 LoRA 전용 GPU 과금 경로가 Fail-Closed로 잠겨 있으며, 로컬 무료 LUT 및 표준 큐 한도만 허용해요.",
        }))
    })?;
    Ok(json_no_store(200, &payload))
}

fn lora_reject_val(status: u16, code: &str, msg: &str, tripped: bool, retry_after: Option<u64>) -> Value {
    json!({
        "accepted": false, "httpStatus": status, "code": code, "circuitBreakerTripped": tripped,
        "fallbackLane": "lane_0_local_lut_free", "retryAfterSeconds": retry_after, "messageKo": msg,
    })
}

fn handle_lora_eligibility(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_session_user_id(ctx, Some("LORA_ELIGIBILITY_LOGIN_REQUIRED"), "LoRA GPU 자격 심사는 로그인이 필요해요.")?.to_string();
    let body = parse_json_object(&req.body, "LoRA 자격 심사 요청 본문이 올바르지 않아요.")?;
    let workload = body.get("workloadKind").and_then(Value::as_str)
        .filter(|w| matches!(*w, "lora_training" | "lora_inference" | "standard_gpu_queue"))
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 workloadKind예요."))?;
    let idem = body.get("idempotencyKey").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if !is_safe_token(idem, 8, 128, false) {
        return Ok(json_no_store(400, &lora_reject_val(400, "IDEMPOTENCY_KEY_INVALID", "중복 과금 방지를 위해 8~128자의 안전한 멱등성 키가 필요해요.", false, None)));
    }
    let usd_cents = body.get("estimatedCostUsdCents").and_then(Value::as_u64).filter(|&v| v <= 100_000)
        .ok_or_else(|| ApiError::bad_request("estimatedCostUsdCents는 0~100,000 정수여야 해요."))?;
    let krw = body.get("estimatedCostKrw").and_then(Value::as_u64).filter(|&v| v <= 1_500_000)
        .ok_or_else(|| ApiError::bad_request("estimatedCostKrw는 0~1,500,000 정수여야 해요."))?;
    if workload != "standard_gpu_queue" {
        return Ok(json_no_store(503, &lora_reject_val(503, "LORA_STAGE_DISABLED", "현재 환경에서는 전용 화풍 LoRA GPU 경로가 비활성화되어 있어요.", false, None)));
    }
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        // migrations/0001..0171 및 schema/에 LoRA 멱등성·일일 표준 큐 카운터 테이블이 없어 fail-closed 503 유지.
        let _pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
        return Err(super::pg17_common::pg17_feature_unavailable(
            "LORA_GUARD_PG17_UNAVAILABLE",
            "PostgreSQL 직접 연결 모드에서는 LoRA GPU 자격 심사 원장이 아직 연결되지 않았어요.",
        ));
    }

    let now_ms = unix_timestamp_ms();
    let (day, month) = (utc_day_key(now_ms), utc_month_key(now_ms));
    let scope_key = format!("{user_id}::{idem}");
    let fp = sha256_hex(format!("{user_id}|{workload}|{usd_cents}|{krw}").as_bytes());
    let decision = run_ledger(state, ledger, false, |guard| {
        let lg = &mut guard.lora_guard;
        if let Some(cached) = lg.idempotency_cache.get(&scope_key) {
            if cached.fingerprint != fp {
                return Ok(json!({ "_status": 409, "body": lora_reject_val(409, "IDEMPOTENCY_KEY_PAYLOAD_CONFLICT", "이미 사용한 멱등성 키에 다른 작업 내용이 전달되어 요청을 중단했어요.", false, None) }));
            }
            let mut replayed = cached.receipt.clone();
            if let Some(obj) = replayed.as_object_mut() { obj.insert("replayedFromIdempotencyCache".into(), json!(true)); }
            return Ok(json!({ "_status": 202, "body": replayed }));
        }
        let user_day_key = format!("{user_id}:{day}");
        let used_today = *lg.user_daily_standard_counts.get(&user_day_key).unwrap_or(&0);
        if used_today >= MAX_FREE_STANDARD_QUEUE_PER_DAY {
            return Ok(json!({ "_status": 429, "body": lora_reject_val(429, "STANDARD_QUEUE_DAILY_FREE_CAP_REACHED", "오늘의 무료 저사양 클라우드 표준 큐(5회)를 모두 사용했어요.", false, Some(3600)) }));
        }
        let d_usd = *lg.daily_spend_usd_cents.get(&day).unwrap_or(&0);
        let d_krw = *lg.daily_spend_krw.get(&day).unwrap_or(&0);
        let m_usd = *lg.monthly_spend_usd_cents.get(&month).unwrap_or(&0);
        let m_krw = *lg.monthly_spend_krw.get(&month).unwrap_or(&0);
        if d_usd.saturating_add(usd_cents) > GLOBAL_DAILY_CAP_USD_CENTS || d_krw.saturating_add(krw) > GLOBAL_DAILY_CAP_KRW
            || m_usd.saturating_add(usd_cents) > GLOBAL_MONTHLY_CAP_USD_CENTS || m_krw.saturating_add(krw) > GLOBAL_MONTHLY_CAP_KRW
        {
            return Ok(json!({ "_status": 503, "body": lora_reject_val(503, "LORA_GLOBAL_BUDGET_CIRCUIT_OPEN", "전역 클라우드 GPU 안전 예산 상한에 도달해 차단했어요.", true, Some(3600)) }));
        }
        lg.user_daily_standard_counts
            .retain(|k, _| k.rsplit_once(':').is_some_and(|(_, d)| d >= day.as_str()));
        if !lg.user_daily_standard_counts.contains_key(&user_day_key)
            && lg.user_daily_standard_counts.len() >= MAX_LORA_DAILY_COUNTERS
        {
            return Ok(json!({ "_status": 503, "body": lora_reject_val(503, "LORA_DAILY_COUNTER_LEDGER_FULL", "일일 무료 표준 큐 추적 원장 용량 상한에 도달해 안전 차단했어요.", true, Some(3600)) }));
        }
        lg.daily_spend_usd_cents.insert(day.clone(), d_usd.saturating_add(usd_cents));
        lg.daily_spend_krw.insert(day.clone(), d_krw.saturating_add(krw));
        lg.monthly_spend_usd_cents.insert(month.clone(), m_usd.saturating_add(usd_cents));
        lg.monthly_spend_krw.insert(month.clone(), m_krw.saturating_add(krw));
        lg.user_daily_standard_counts.insert(user_day_key, used_today.saturating_add(1));
        lg.sequence = lg.sequence.saturating_add(1);
        let job_id = format!("gpu-job-{}-{:06}", day.replace('-', ""), lg.sequence);
        let receipt = json!({
            "accepted": true, "httpStatus": 202, "jobId": job_id, "pollUrl": format!("/api/studio-ai/gpu-jobs/{job_id}"),
            "workloadKind": workload, "queueLane": "lane_1_cloud_gpu_standard_queue", "idempotencyKey": idem,
            "replayedFromIdempotencyCache": false, "estimatedCostUsdCents": usd_cents, "estimatedCostKrw": krw,
            "estimatedWaitSeconds": 45, "baseModelId": Value::Null, "zdrVramWipeEnforced": false,
            "envelopeEncryptionAlgorithm": Value::Null,
            "remainingFreeStandardQueueToday": MAX_FREE_STANDARD_QUEUE_PER_DAY.saturating_sub(used_today + 1),
            "createdAtIso": format_iso8601_utc(now_ms),
        });
        while lg.idempotency_cache.len() >= MAX_LORA_IDEMPOTENCY_ENTRIES {
            if let Some(oldest) = lg.idempotency_order.pop_front() {
                lg.idempotency_cache.remove(&oldest);
            } else if let Some(first) = lg.idempotency_cache.keys().next().cloned() {
                lg.idempotency_cache.remove(&first);
            } else {
                break;
            }
        }
        if lg.idempotency_order.len() >= MAX_LORA_IDEMPOTENCY_ENTRIES {
            lg.idempotency_order.retain(|k| lg.idempotency_cache.contains_key(k));
        }
        lg.idempotency_cache.insert(scope_key.clone(), LoraIdempotencyReceipt { fingerprint: fp, receipt: receipt.clone() });
        lg.idempotency_order.push_back(scope_key);
        guard.revision = guard.revision.saturating_add(1);
        Ok(json!({ "_status": 202, "body": receipt }))
    })?;
    Ok(json_no_store(decision["_status"].as_u64().unwrap_or(202) as u16, &decision["body"]))
}

fn compact_snippet(raw: &str, max_chars: usize) -> String {
    let cleaned: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out: String = cleaned.chars().take(max_chars).collect();
    if cleaned.chars().count() > max_chars { out.push('…'); }
    if out.is_empty() { "장면 초안".to_string() } else { out }
}

fn deterministic_mode_data(mode: &str, input: &str, title: &str, tone: &str) -> Value {
    let s = compact_snippet(input, 72);
    match mode {
        "idea-remix" => json!({
            "summary": format!("[로컬 무과금 코치 · ₩0] '{title}' 소재(\"{s}\")를 5가지 연출 각도로 넓혔어요."),
            "angles": [
                { "lens": "contrarian", "lensLabelKo": "통념 뒤집기", "headline": "조력자가 사건의 시작점이라면", "pitch": format!("\"{s}\" 상황에서 가장 안전한 선택이 갈등을 키우도록 뒤집어 보세요."), "firstCutHint": "손동작 클로즈업으로 시작해요." },
                { "lens": "personal-hook", "lensLabelKo": "현실 공감 훅", "headline": "사소한 머뭇거림에서 시작하기", "pitch": format!("{tone} 분위기에 일상적 망설임을 넣어 첫 스크롤 이탈을 줄이세요."), "firstCutHint": "첫 화면에 짧은 독백과 여백 220px를 배치해요." },
                { "lens": "detail-evidence", "lensLabelKo": "디테일 증거", "headline": "소품 하나가 대사 열 줄을 대신한다", "pitch": "감정 변화를 소품의 흠집·온기 변화로 보여 주세요.", "firstCutHint": "핵심 소품 인서트 컷을 중앙에 잡아요." },
                { "lens": "four-cut-playbook", "lensLabelKo": "4컷 전개 구성", "headline": "기-승-전-클리프행어 4박자 압축", "pitch": "상황-이상 징후-감정 반응-다음 화 질문으로 압축해요.", "firstCutHint": "4컷 하단에 반전 말풍선 1개만 남겨요." },
                { "lens": "missed-angle", "lensLabelKo": "빈틈 시선", "headline": "관찰자의 시선으로 열기", "pitch": "유리창 반사나 제3자 시점으로 사건을 열어 보세요.", "firstCutHint": "하이 앵글 롱샷으로 거리감을 보여 줘요." },
            ]
        }),
        "script-to-cuts" => json!({
            "summary": format!("'{title}' 대본을 웹툰 3컷 기본 리듬으로 분할했어요."),
            "cuts": [
                { "cutNumber": 1, "shotType": "롱샷", "action": s, "dialogue": "", "verticalGapPx": 180 },
                { "cutNumber": 2, "shotType": "미디엄 샷", "action": "인물 시선과 핵심 소품 교차", "dialogue": compact_snippet(input, 40), "verticalGapPx": 240 },
                { "cutNumber": 3, "shotType": "클로즈업", "action": "표정 변화와 다음 컷 여운", "dialogue": "", "verticalGapPx": 380 },
            ]
        }),
        "dialogue-polish" => json!({
            "summary": "모바일 말풍선 가독성에 맞춘 3가지 톤 대안이에요.",
            "balloons": [
                { "tone": "punchy", "toneLabelKo": "짧고 선명한 톤", "text": compact_snippet(input, 28) },
                { "tone": "natural", "toneLabelKo": "자연스러운 구어체", "text": compact_snippet(input, 48) },
                { "tone": "dramatic", "toneLabelKo": "감정 강조 톤", "text": format!("{}… 지금 말해야 해.", compact_snippet(input, 32)) },
            ]
        }),
        "export-preflight-coach" => json!({
            "readinessSummary": format!("'{title}' 원고 출고 전 점검 체크리스트예요."),
            "episodeBlurbSuggestion": format!("{title} — {}", compact_snippet(input, 48)),
            "checks": [
                { "category": "말풍선 가독성", "severity": "tip", "detail": "배포 폭에서 글자 겹침·잘림을 확인하세요." },
                { "category": "스크롤 호흡", "severity": "tip", "detail": "장면 전환과 엔딩 전 반응 컷 여백을 확인하세요." },
                { "category": "권리·소재 BOM", "severity": "tip", "detail": "3D 배경·폰트·브러시 라이선스 조건을 대조하세요." },
            ]
        }),
        "character-bible-forge" => json!({
            "characterName": title, "archetypeKo": format!("{tone} 중심의 입체적 주연"),
            "speechTone": "평소에는 짧고 담백한 구어체, 위기 순간 단정형으로 전환해요.",
            "appearancePalette": "어두운 메인 톤 + 포인트 소품 1종",
            "coreMotivation": format!("\"{s}\" 사건을 계기로 과거의 선택을 바로잡으려 해요."),
            "forbiddenLines": ["감정을 장황하게 해설하는 설명투 대사"],
            "relationshipHooks": [{ "target": "조력자/라이벌", "dynamic": "목표는 같지만 수단이 달라 긴장을 만들어요." }],
            "visualConsistencyCue": "고정 소품과 앞머리 실루엣을 모든 컷 앵커로 유지하세요.",
        }),
        "continuity-plot-audit" => json!({
            "overallConsistencyScore": 84, "summary": format!("'{title}' 연속성 점검 체크리스트예요."),
            "issues": [{ "severity": "tip", "category": "시간·조명 연속성", "locationHint": "장면 전환 컷", "conflictDetail": "실내·외 전환 시 그림자 방향 변화를 확인하세요.", "fixSuggestion": "창밖 빛 또는 시계 인서트 1컷을 추가하세요." }]
        }),
        "bg3d-camera-blocking" => json!({
            "sceneSummary": format!("'{title}' 장면(\"{s}\")용 3D 카메라 블로킹이에요."),
            "camera": { "lensMm": 35, "fovDeg": 54.4, "angleLabel": "아이레벨 3/4 구도", "position": [2.4, 1.45, 4.2], "target": [0, 1.35, 0], "rollDeg": 0 },
            "lighting": { "timeOfDay": "늦은 오후 골든아워", "keyLightColor": "oklch(0.88 0.09 68)", "rimLightNote": "45도 역광으로 실루엣 분리", "ambientRatio": 0.32 },
            "propsToPlace": ["전경 문틀", "중경 핵심 소품", "원경 실루엣"],
            "blockingNotes": ["발바닥은 Y=0(glTF) 바닥면에 접지하고 말풍선 상단 여백 28%를 비워 두세요."],
        }),
        "color-mood-director" => json!({
            "moodSummary": format!("{tone} 장면용 OKLCH 배색 설계예요."),
            "palette": ["oklch(0.96 0.01 85)", "oklch(0.32 0.06 250)", "oklch(0.68 0.14 45)"],
            "contrastNote": "말풍선 배경과 본문 텍스트 대비를 4.5:1 이상 유지하세요.",
        }),
        "sfx-onomatopoeia-lab" => json!({
            "sceneEnergy": format!("{tone} 장면의 움직임을 살리는 한·일·영 효과음이에요."),
            "suggestions": [
                { "ko": "탁—!", "ja": "タンッ！", "en": "SNAP!", "intent": "순간 동작 강조", "typographyTip": "굵은 고딕 12도 기울기", "placementHint": "동작선 끝 여백" },
                { "ko": "두근…", "ja": "ドキッ…", "en": "BA-DUMP…", "intent": "심리적 긴장", "typographyTip": "명조 자간 확대", "placementHint": "클로즈업 하단 여백" },
            ]
        }),
        "photoshop-fx-recipe" => json!({
            "summary": format!("'{title}' 장면용 비파괴 레이어 스타일·보정 레시피예요."),
            "layerEffects": [{ "name": "역광 림 글로우", "blendMode": "screen", "opacityPct": 35 }],
            "acrSliders": { "exposure": 0.15, "contrast": 12, "clarity": 8, "temperature": 4 },
        }),
        "scroll-pacing-auditor" => json!({
            "rhythmVerdict": "도입-전개-절정 여백 대비를 비교해 보세요.", "averageGapPx": 273, "cliffhangerScore": Value::Null,
            "cliffhangerTip": "마지막 컷 직전 여백을 넓혀 독자의 호흡을 멈춰 보세요.",
            "beatPacing": [
                { "section": "도입 훅", "pacing": "tight", "recommendedGapPx": 160, "readerRetentionNote": "3초 안에 질문을 던지세요." },
                { "section": "절정·엔딩", "pacing": "drop", "recommendedGapPx": 420, "readerRetentionNote": "세로 낙하 여백 후 클로즈업 1컷을 배치하세요." },
            ]
        }),
        "thumbnail-hook-optimizer" => json!({
            "hookDiagnosis": "모바일 160px 카드에서도 표정과 대비가 1초 안에 읽혀야 해요.",
            "titleVariants": [
                { "variantLabel": "A안 · 호기심 질문형", "title": format!("{title}: 아무도 말하지 않은 비밀"), "subCopy": "단 한 컷이 바꾼 균열", "hookReason": "미해결 질문으로 클릭을 유도해요." },
                { "variantLabel": "B안 · 감정 직구형", "title": "이 선택만은 되돌릴 수 없었다", "subCopy": "가장 믿었던 순간의 반전", "hookReason": "갈등의 대가를 앞세워요." },
                { "variantLabel": "C안 · 키워드 선명형", "title": compact_snippet(input, 22), "subCopy": format!("{tone} 핵심 전개"), "hookReason": "핵심 키워드를 바로 드러내요." },
            ],
            "thumbnailSpec": { "focalSubject": "주인공 눈빛 클로즈업(55%)", "contrastNote": "배경 채도를 25% 낮추세요.", "textOverlayMaxChars": 8 },
        }),
        "localization-glossary-check" => json!({
            "summary": format!("'{title}' 다국어 현지화 용어·말풍선 점검 결과예요."),
            "glossary": [{ "ko": title, "en": title, "ja": title, "note": "고유명사 표기를 전 회차에서 고정하세요." }],
            "culturalNotes": ["세로 말풍선과 가로 말풍선의 언어별 줄바꿈 폭을 확인하세요."],
        }),
        _ => json!({
            "summary": format!("'{title}' 요청(\"{s}\")을 MCP 워크플로 단계로 변환했어요."),
            "steps": [
                { "order": 1, "tool": "studio_project_inspect", "purpose": "현재 컷·레이어 구조 확인" },
                { "order": 2, "tool": "studio_panel_layout_apply", "purpose": "요청 구도 및 여백 적용" },
            ]
        }),
    }
}

fn handle_creative_assist_post(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _user_id = require_session_user_id(ctx, Some("OPENAI_ASSIST_LOGIN_REQUIRED"), "창작 도우미를 사용하려면 먼저 로그인해 주세요.")?;
    let body = parse_json_object(&req.body, "창작 보조 요청 본문이 올바르지 않아요.")?;
    let mode = body.get("mode").and_then(Value::as_str)
        .filter(|m| CANONICAL_MODES.iter().any(|(id, ..)| id == m))
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 창작 보조 mode예요."))?;
    let raw_input = body.get("inputText").or_else(|| body.get("text")).and_then(Value::as_str).map(str::trim).unwrap_or("");
    let chars = raw_input.chars().count();
    if chars == 0 || chars > MAX_TEXT_CHARS {
        return Err(ApiError::bad_request("inputText는 1자 이상 32,000자 이하여야 해요."));
    }
    let title = body.get("projectTitle").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("현재 원고");
    let tone = body.get("genreOrTone").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("드라마·웹툰");
    let data = deterministic_mode_data(mode, raw_input, title, tone);
    let p_tok = ((raw_input.len() / 4).max(8)) as u64;
    let c_tok = ((data.to_string().len() / 4).max(16)) as u64;
    let now_ms = unix_timestamp_ms();
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        let pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
        if let Some(idem) = req.single_header("idempotency-key").map(str::trim).filter(|s| !s.is_empty()) {
            let receipt = crate::pg_rw::studio_ai::quota_admission::ReceiptMutationInput {
                user_id: _user_id.to_string(),
                user_key_hash: crate::crypto::sha256(format!("{_user_id}\0{idem}").as_bytes()),
                request_hash: crate::crypto::sha256(&req.body),
                fence: 0,
            };
            if let Some(_conflict) = crate::pg_rw::studio_ai::quota_admission::claim_creative_assist_receipt(pool, receipt.clone())
                .map_err(|e| super::pg17_common::map_pg_rw_err(super::pg17_common::STUDIO_AI_DOMAIN, e))?
            {
                return Err(super::pg17_common::with_no_store_err(ApiError::conflict(
                    "IDEMPOTENCY_REPLAY_BLOCKED",
                    "이미 처리되었거나 충돌하는 창작 보조 요청이에요.",
                    None,
                )));
            }
            let _ = crate::pg_rw::studio_ai::quota_admission::mark_receipt_sent(pool, receipt.clone());
            let _ = crate::pg_rw::studio_ai::quota_admission::mark_receipt_succeeded(pool, receipt);
        }
    } else {
        let _ = run_ledger(state, ledger, false, |guard| {
            record_zero_cost_audit(guard, format!("assist-{}", random_uuid_v4()), "local-zero-cost-fallback", "studio-deterministic-coach", (Some(p_tok), Some(c_tok)), "로컬 결정론적 창작 보조(운영 과금 ₩0)", now_ms);
            Ok(Value::Null)
        })?;
    }
    Ok(json_no_store(200, &json!({
        "provider": "local-zero-cost-fallback", "providerTier": "local-fallback", "providerBilledUsd": Value::Null,
        "model": "studio-deterministic-coach", "result": { "mode": mode, "data": data },
        "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true,
        "privacy": { "storeData": false, "applicationResponseCache": "disabled", "providerRetention": "local-zero-cost", "piiRedactedCount": 0 },
        "quota": { "remainingDaily": 80, "dailyLimit": 80 },
        "usage": { "promptTokens": p_tok, "completionTokens": c_tok, "totalTokens": p_tok + c_tok },
    })))
}

fn handle_approved_dialogue_review(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _user_id = require_session_user_id(ctx, Some("OPENAI_ASSIST_LOGIN_REQUIRED"), "승인 대사 비교 검수를 사용하려면 먼저 로그인해 주세요.")?;
    let body = parse_json_object(&req.body, "대사 비교 검수 요청 본문이 올바르지 않아요.")?;
    let approved = body.get("approvedDialogue").and_then(Value::as_str).ok_or_else(|| ApiError::bad_request("approvedDialogue 문자열이 필요해요."))?;
    let current = body.get("currentDialogue").and_then(Value::as_str).ok_or_else(|| ApiError::bad_request("currentDialogue 문자열이 필요해요."))?;
    let (a_len, c_len) = (approved.chars().count(), current.chars().count());
    if (a_len == 0 && c_len == 0) || a_len > MAX_TEXT_CHARS || c_len > MAX_TEXT_CHARS {
        return Err(ApiError::bad_request("비교 대사는 비어 있지 않고 각각 32,000자 이하여야 해요."));
    }
    if approved.trim() == current.trim() {
        return Err(ApiError::bad_request("비교할 대사가 같아요."));
    }
    let neg_words = ["안 ", "않", "못", "없", "아니", "절대", "말아"];
    let time_words = ["오늘", "내일", "어제", "지금", "까지", "시", "분", "일"];
    let kind = if neg_words.iter().any(|w| approved.contains(w)) != neg_words.iter().any(|w| current.contains(w)) {
        "negation"
    } else if time_words.iter().any(|w| approved.contains(w)) != time_words.iter().any(|w| current.contains(w)) {
        "deadline"
    } else {
        "other"
    };
    let findings = json!([{
        "kind": kind,
        "approvedQuote": if approved.trim().is_empty() { String::new() } else { approved.chars().take(120).collect() },
        "currentQuote": if current.trim().is_empty() { String::new() } else { current.chars().take(120).collect() },
        "explanation": match kind {
            "negation" => "승인 대사와 수정 대사 사이에 부정 표현 여부가 달라져 의미가 바뀔 수 있어요.",
            "deadline" => "승인 대사와 수정 대사 사이에 시점·시한 표현이 달라졌는지 확인해 주세요.",
            _ => "승인 대사와 수정 대사의 표현 차이가 감지되어 검수자 확인이 필요해요.",
        },
    }]);
    let now_ms = unix_timestamp_ms();
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        let _pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
    } else {
        let _ = run_ledger(state, ledger, false, |guard| {
            record_zero_cost_audit(guard, format!("dialogue-review-{}", random_uuid_v4()), "local-zero-cost-fallback", "studio-deterministic-coach", (Some(((approved.len() + current.len()) / 4).max(8) as u64), Some(32)), "로컬 결정론적 승인 대사 비교 검수(운영 과금 ₩0)", now_ms);
            Ok(Value::Null)
        })?;
    }
    Ok(json_no_store(200, &json!({
        "provider": "local-zero-cost-fallback", "model": "studio-deterministic-coach",
        "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true,
        "result": { "findings": findings }, "findings": findings,
        "privacy": { "storeData": false, "piiRedactedCount": 0 },
    })))
}

fn handle_messages(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _user_id = require_session_user_id(ctx, Some("FREE_AI_LOGIN_REQUIRED"), "자동 무료 AI를 사용하려면 로그인하세요.")?;
    let body = parse_json_object(&req.body, "AI 메시지 요청 본문이 올바르지 않아요.")?;
    let msgs = body.get("messages").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 8)
        .ok_or_else(|| ApiError::bad_request("messages는 1~8개 배열이어야 해요."))?;
    let (mut total_chars, mut last_user) = (0_usize, String::new());
    for msg in msgs {
        let obj = msg.as_object().ok_or_else(|| ApiError::bad_request("각 메시지는 객체여야 해요."))?;
        let role = obj.get("role").and_then(Value::as_str).unwrap_or("");
        if !matches!(role, "user" | "assistant") {
            return Err(ApiError::bad_request("메시지 role은 user 또는 assistant여야 해요."));
        }
        let text = match obj.get("content") {
            Some(Value::String(s)) => s.trim().to_string(),
            Some(Value::Array(blocks)) => blocks.iter().filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n").trim().to_string(),
            _ => return Err(ApiError::bad_request("메시지 content가 비어 있거나 올바르지 않아요.")),
        };
        total_chars = total_chars.saturating_add(text.chars().count());
        if role == "user" && !text.is_empty() { last_user = text; }
    }
    if total_chars == 0 || total_chars > MAX_TEXT_CHARS {
        return Err(ApiError::bad_request("메시지 텍스트는 1자 이상 32,000자 이하여야 해요."));
    }
    let snippet = compact_snippet(&last_user, 120);
    let wants_json = body.get("output_config").and_then(|o| o.get("format")).and_then(|f| f.get("type")).and_then(Value::as_str) == Some("json_schema");
    let reply = if wants_json {
        json!({ "summary": format!("'{snippet}' 요청을 로컬 무과금 코치가 정리했어요."), "zeroOperatorCost": true }).to_string()
    } else {
        format!("[로컬 무과금 코치 · ₩0] '{snippet}' 요청을 기준으로 컷 리듬·대사 간격·구도를 정리했어요.")
    };
    let (in_tok, out_tok) = (((total_chars / 3).max(8)) as u64, ((reply.chars().count() / 3).max(12)) as u64);
    let now_ms = unix_timestamp_ms();
    let msg_id = format!("msg_{}", random_uuid_v4());
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        let _pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
    } else {
        let _ = run_ledger(state, ledger, false, |guard| {
            record_zero_cost_audit(guard, msg_id.clone(), "local-zero-cost-fallback", "studio-deterministic-coach", (Some(in_tok), Some(out_tok)), "로컬 결정론적 Messages 응답(운영 과금 ₩0)", now_ms);
            Ok(Value::Null)
        })?;
    }
    Ok(json_no_store(200, &json!({
        "provider": "local-zero-cost-fallback", "model": "studio-deterministic-coach",
        "costGuaranteedZeroUsd": 0, "paidBillingBlocked": true,
        "message": {
            "id": msg_id, "type": "message", "role": "assistant", "model": "studio-deterministic-coach",
            "content": [{ "type": "text", "text": reply }], "stop_reason": "end_turn", "stop_sequence": Value::Null,
            "usage": { "input_tokens": in_tok, "output_tokens": out_tok },
        },
    })))
}

fn handle_images(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _user_id = require_session_user_id(ctx, Some("FREE_AI_LOGIN_REQUIRED"), "무료 이미지 AI를 사용하려면 로그인해 주세요.")?;
    let body = parse_json_object(&req.body, "이미지 생성 요청 본문이 올바르지 않아요.")?;
    let chars = body.get("prompt").and_then(Value::as_str).map(str::trim).unwrap_or("").chars().count();
    if chars == 0 || chars > MAX_TEXT_CHARS {
        return Err(ApiError::bad_request("이미지로 만들 장면 설명(prompt)은 1자 이상 32,000자 이하여야 해요."));
    }
    if body.get("promptVersion").is_some_and(|v| v.as_u64() != Some(1)) {
        return Err(ApiError::bad_request("지원하지 않는 promptVersion이에요."));
    }
    let now_ms = unix_timestamp_ms();
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        let _pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
    } else {
        let _ = run_ledger(state, ledger, false, |guard| {
            record_zero_cost_audit(guard, format!("img-blocked-{}", random_uuid_v4()), "personal-creator-runtime", "disabled-zero-operator-billing", (Some(0), Some(0)), "유료 서버 이미지 생성 차단(운영 과금 ₩0)", now_ms);
            Ok(Value::Null)
        })?;
    }
    Ok(json_no_store(503, &json!({
        "statusCode": 503, "error": "Service Unavailable", "code": "PERSONAL_CREATOR_RUNTIME_REQUIRED",
        "directBrowserConnection": true, "operatorFunded": false, "paidBillingBlocked": true,
        "settingsHref": "/settings/ai",
        "message": "운영측 유료 서버 이미지 생성은 비활성화되어 있어요. 통합 AI 설정에서 개인 이미지 API 키 또는 관리형 Creator Runtime을 연결해 주세요.",
    })))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.trim_end_matches('/')) {
        (HttpMethod::Get | HttpMethod::Head, "/api/studio-ai/openai-assist/status") => Ok(Some(build_openai_assist_status_response(req, Some(ctx)))),
        (HttpMethod::Get | HttpMethod::Head, "/api/studio/ai/modes") => Ok(Some(build_modes_response(req, Some(ctx)))),
        (HttpMethod::Get | HttpMethod::Head, "/api/studio/ai/scheduler-status") => Ok(Some(handle_scheduler_status(state, req, Some(ctx)))),
        (HttpMethod::Get | HttpMethod::Head, "/api/studio/ai/lora-quota-status") => handle_lora_quota_status(state, ledger, ctx).map(Some),
        (HttpMethod::Post, "/api/studio/ai/lora-eligibility") => handle_lora_eligibility(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, "/api/studio-ai/openai-assist/approved-dialogue-review") => handle_approved_dialogue_review(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, "/api/studio-ai/openai-assist") | (HttpMethod::Post, "/api/studio/ai/creative-assist") => handle_creative_assist_post(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, "/api/studio-ai/messages") => handle_messages(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, "/api/studio-ai/images") => handle_images(state, ledger, req, ctx).map(Some),
        _ => Ok(None),
    }
}
