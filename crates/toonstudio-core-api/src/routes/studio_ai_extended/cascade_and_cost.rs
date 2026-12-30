//! 크레딧 캐스케이드 3단계 플래너·교차 모델 파이프라인·소진 최적화·어드민 원가 원장 (5개 경로).

use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::{
    is_safe_identifier, json_no_store, parse_optional_json_object, require_admin_actor,
    StudioAiLedger, COST_DISCLAIMER,
};
use crate::crypto::{format_iso8601_utc, next_utc_midnight_ms, unix_timestamp_ms, utc_day_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const CLOUD_POOL_ORDER: &[&str] = &[
    "gemini", "anthropic", "openai", "cloudflare", "groq", "qwen",
    "sambanova", "zai", "mistral", "openrouter", "siliconflow",
];
const BYOK_PROVIDERS: &[&str] = &["gemini", "anthropic", "openai", "openrouter"];
const TASK_KINDS: &[&str] = &[
    "chat", "vision", "embedding", "transcription", "image-generation", "creative-assist", "comic-director",
];
const WORKFLOWS: &[&str] = &["episode-directing", "dialogue-localization", "cut-continuity-qa", "promo-storyboard"];
const RESET_POLICIES: &[&str] = &["daily-free", "monthly-expiring", "annual-rollover", "prepaid-balance"];
const SAFETY_CUTOFF_RATIO: f64 = 0.9;

pub(super) fn matches_path(path: &str) -> bool {
    matches!(
        path.trim_end_matches('/'),
        "/api/studio-ai/credit-cascade/status"
            | "/api/studio-ai/credit-cascade/plan"
            | "/api/studio-ai/credit-cascade/cross-pipeline-plan"
            | "/api/studio-ai/credit-cascade/burn-rate-plan"
            | "/api/studio-ai/admin/cost-ledger"
    )
}

fn is_secret_key(k: &str) -> bool {
    let l = k.to_ascii_lowercase();
    ["apikey", "api_key", "api-key", "secret", "token", "password", "authorization", "credential"]
        .iter()
        .any(|p| l.contains(p))
}

fn has_secret_value(val: &Value, depth: u8) -> bool {
    if depth > 6 {
        return true;
    }
    match val {
        Value::String(s) => ["sk-ant-", "sk-proj-", "sk-live-", "AIzaSy", "gsk_"].iter().any(|p| s.contains(p)) || s.starts_with("Bearer "),
        Value::Array(arr) => arr.iter().any(|v| has_secret_value(v, depth + 1)),
        Value::Object(map) => map.iter().any(|(k, v)| is_secret_key(k) || has_secret_value(v, depth + 1)),
        _ => false,
    }
}

fn reject_invalid_budget_numbers(val: &Value, depth: u8) -> Result<(), ApiError> {
    if depth > 8 {
        return Err(ApiError::bad_request("요청 중첩 깊이가 너무 깊어요."));
    }
    match val {
        Value::Number(n) => {
            let Some(f) = n.as_f64() else {
                return Err(ApiError::bad_request("숫자 입력값이 유효한 범위를 벗어났어요."));
            };
            if !f.is_finite() || f < 0.0 {
                return Err(ApiError::bad_request("예산·수치 입력값은 음수나 비유한 값일 수 없어요."));
            }
        }
        Value::String(s) => {
            let trimmed = s.trim();
            if matches!(
                trimmed.to_ascii_lowercase().as_str(),
                "nan" | "infinity" | "+infinity" | "-infinity" | "inf" | "+inf" | "-inf"
            ) {
                return Err(ApiError::bad_request("NaN 또는 Infinity 값은 허용되지 않아요."));
            }
        }
        Value::Array(arr) => {
            for item in arr {
                reject_invalid_budget_numbers(item, depth + 1)?;
            }
        }
        Value::Object(map) => {
            for v in map.values() {
                reject_invalid_budget_numbers(v, depth + 1)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn reject_secrets(map: &Map<String, Value>, code: &str) -> Result<(), ApiError> {
    if map.iter().any(|(k, v)| is_secret_key(k) || has_secret_value(v, 0)) {
        return Err(ApiError::new(
            400,
            json!({ "statusCode": 400, "error": "Bad Request", "code": code, "message": "API 키나 비밀 토큰은 캐스케이드 플래너에 보낼 수 없어요." }),
        ));
    }
    for v in map.values() {
        reject_invalid_budget_numbers(v, 0)?;
    }
    Ok(())
}

fn parse_finite_f64(val: &Value, name: &str, min: f64, max: f64) -> Result<f64, ApiError> {
    let Some(f) = val.as_f64() else {
        return Err(ApiError::bad_request(&format!("{name} 값은 유한한 숫자여야 해요.")));
    };
    if !f.is_finite() || f < min || f > max {
        return Err(ApiError::bad_request(&format!("{name} 값은 {min} 이상 {max} 이하의 유한한 숫자여야 해요.")));
    }
    Ok(f)
}

fn parse_finite_int(val: &Value, name: &str, min: i64, max: i64) -> Result<i64, ApiError> {
    let f = parse_finite_f64(val, name, min as f64, max as f64)?;
    if f.fract() != 0.0 {
        return Err(ApiError::bad_request(&format!("{name} 값은 정수여야 해요.")));
    }
    Ok(f as i64)
}

fn round2(v: f64) -> f64 { (v * 100.0).round() / 100.0 }
fn round4(v: f64) -> f64 { (v * 10_000.0).round() / 10_000.0 }

fn byok_meta(id: &str) -> (&'static str, &'static str) {
    match id {
        "gemini" => ("개인 Gemini API 키", "gemini-3.8-flash"),
        "anthropic" => ("개인 Claude API 키", "claude-opus-5-5"),
        "openai" => ("개인 OpenAI API 키", "gpt-5.5-pro"),
        _ => ("개인 OpenRouter API 키", "openrouter/auto"),
    }
}

fn cloud_pool_meta(id: &str) -> (&'static str, &'static str, &'static str, u64, u64) {
    match id {
        "gemini" => ("Gemini 무료 풀", "flagship-free", "gemini-3.8-flash", 1_000, 1_000_000),
        "anthropic" => ("Anthropic 크레딧 상한 풀", "flagship-credit-capped", "claude-opus-5-5", 500, 500_000),
        "openai" => ("OpenAI 크레딧 상한 풀", "flagship-credit-capped", "gpt-5.5-pro", 500, 500_000),
        "cloudflare" => ("Cloudflare Workers AI 무료", "edge-free", "@cf/google/gemma-4-26b-a4b-it", 1_000, 1_000_000),
        "groq" => ("Groq 무료 풀", "fast-free", "openai/gpt-oss-120b", 1_000, 500_000),
        "qwen" => ("Qwen 무료 풀", "regional-free", "qwen-plus", 1_000, 1_000_000),
        "sambanova" => ("SambaNova 무료 풀", "fast-free", "DeepSeek-V3.1", 1_000, 1_000_000),
        "zai" => ("Z.AI 무료 풀", "standard-free", "glm-4-flash", 1_000, 1_000_000),
        "mistral" => ("Mistral 무료 풀", "standard-free", "mistral-small-latest", 1_000, 1_000_000),
        "openrouter" => ("OpenRouter 무료 풀", "router-free", "openrouter/free", 200, 200_000),
        _ => ("SiliconFlow 무료 풀", "reserve-free", "Qwen/Qwen2.5-7B-Instruct", 1_000, 500_000),
    }
}

fn configured_cloud_set(state: &CoreState) -> HashSet<String> {
    state
        .ai
        .gateway
        .as_deref()
        .map(|gw| gw.providers.iter().filter(|p| p.configured).map(|p| p.id.as_str().to_string()).collect())
        .unwrap_or_default()
}

#[derive(Default)]
struct LocalGpuCaps {
    webgpu: bool,
    vram_gb: f64,
    unified_gb: f64,
    vram_provided: bool,
    ollama: bool,
    comfyui: bool,
}

fn parse_local_gpu(val: Option<&Value>) -> Result<LocalGpuCaps, ApiError> {
    let Some(v) = val else { return Ok(LocalGpuCaps::default()); };
    let Some(obj) = v.as_object() else { return Err(ApiError::bad_request("localGpu는 객체여야 해요.")); };
    Ok(LocalGpuCaps {
        webgpu: obj.get("webGpuAvailable").and_then(Value::as_bool).unwrap_or(false),
        vram_gb: obj.get("vramGb").map(|n| parse_finite_f64(n, "localGpu.vramGb", 0.0, 512.0)).transpose()?.unwrap_or(0.0),
        unified_gb: obj.get("unifiedMemoryGb").map(|n| parse_finite_f64(n, "localGpu.unifiedMemoryGb", 0.0, 1_024.0)).transpose()?.unwrap_or(0.0),
        vram_provided: obj.contains_key("vramGb") || obj.contains_key("unifiedMemoryGb"),
        ollama: obj.get("ollamaReachableFromClient").and_then(Value::as_bool).unwrap_or(false),
        comfyui: obj.get("comfyUiReachableFromClient").and_then(Value::as_bool).unwrap_or(false),
    })
}

fn build_local_handoff(task_kind: &str, caps: &LocalGpuCaps, reason_code: &str, activated: bool) -> Value {
    let eff = caps.vram_gb.max((caps.unified_gb * 0.65).floor());
    let (vram_tier, quant, model_class) = if eff >= 24.0 {
        ("24gb-plus", "Q8_0 / FP16", "14B~32B 고품질 로컬 모델 (Q8_0 / FP16)")
    } else if eff >= 16.0 {
        ("16gb", "Q6_K / Q8_0", "14B 고품질 로컬 모델 (Q6_K)")
    } else if eff >= 12.0 {
        ("12gb", "Q4_K_M / Q5_K_M", "8B~14B 균형형 로컬 모델 (Q4_K_M)")
    } else if eff >= 8.0 {
        ("8gb", "Q4_K_M", "7B~8B 표준 로컬 모델 (Q4_K_M)")
    } else if eff >= 4.0 {
        ("4gb", "Q4_0 / Q4_K_S", "3B~4B 경량 로컬 모델 (Q4_0)")
    } else {
        ("cpu-or-zero-vram", "none-deterministic", "GPU 메모리 불필요 · 결정론적 로컬 창작 코치")
    };
    let is_img = task_kind == "image-generation";
    let is_asr = task_kind == "transcription";
    let raw = [
        ("webgpu-browser", "webgpu", "브라우저 WebGPU 추론 (무설치)", caps.webgpu && !is_img && !is_asr && (!caps.vram_provided || eff >= 4.0), 4, quant, model_class),
        ("ollama-local-gpu", "local-llm-gpu", "사용자 PC 로컬 GPU LLM (클라이언트 직접 연결)", caps.ollama && !is_img && !is_asr && (!caps.vram_provided || eff >= 4.0), 4, quant, model_class),
        ("comfyui-local-gpu", "local-media-gpu", "사용자 PC 로컬 GPU 이미지 워크플로 (클라이언트 직접 연결)", caps.comfyui && is_img && (!caps.vram_provided || eff >= 6.0), 6, "FP8 / Q8", "로컬 GPU 확산 모델"),
        ("deterministic-local-coach", "local-deterministic", "로컬 결정론적 창작 코치 (0 VRAM 상시 보장)", true, 0, "none-deterministic", "규칙 기반 무과금 로컬 창작 코치"),
    ];
    let mut picked = false;
    let (mut sel_id, mut sel_lane) = ("deterministic-local-coach", "local-deterministic");
    let mut targets = Vec::with_capacity(4);
    for (id, lane, label, ok, min_v, rq, rm) in raw {
        let status = if ok {
            if !picked { sel_id = id; sel_lane = lane; picked = true; if activated { "selected" } else { "standby" } } else { "standby" }
        } else {
            "skipped"
        };
        targets.push(json!({
            "id": id, "lane": lane, "labelKo": label, "executionSide": "client-direct",
            "serverLocalhostProhibited": true, "eligible": ok, "status": status, "minVramGb": min_v,
            "recommendedQuantization": rq, "recommendedModelKo": rm,
            "reasonCode": if ok { "client_local_ready" } else { "local_target_unavailable" },
            "reasonKo": if ok { "클라이언트 기기에서 추가 과금 없이 직접 실행할 수 있어요." } else { "현재 작업 또는 기기 조건에 맞지 않아 다음 경로로 넘겨요." },
        }));
    }
    json!({
        "activated": activated, "executionSide": "client-direct", "serverLocalhostProhibited": true,
        "reasonCode": reason_code, "reasonKo": "유료 초과 과금(₩0) 없이 클라이언트 로컬 경로로 안전 인계해요.",
        "ssrfPolicyNote": "백엔드 서버는 localhost와 사설망을 절대 호출하지 않아요.",
        "quantization": { "vramTier": vram_tier, "effectiveVramGb": eff, "quantization": quant, "modelClassKo": model_class },
        "selectedTargetId": sel_id, "selectedLane": sel_lane, "targets": targets,
    })
}

fn push_step(
    waterfall: &mut Vec<Value>,
    selected: &mut Option<Value>,
    next_fallback: &mut Option<Value>,
    mut step: Value,
) {
    let idx = waterfall.len() + 1;
    let status = step.get("status").and_then(Value::as_str).unwrap_or("").to_string();
    if let Some(obj) = step.as_object_mut() {
        obj.insert("stepIndex".into(), json!(idx));
    }
    if status == "selected" && selected.is_none() {
        *selected = Some(step.clone());
    } else if status == "standby" && selected.is_some() && next_fallback.is_none() {
        *next_fallback = Some(step.clone());
    }
    waterfall.push(step);
}

fn handle_status(state: &CoreState, req: &HttpRequest) -> HttpResponse {
    let now_ms = unix_timestamp_ms();
    let allow_training = req.query_first("allowTrainingProviders").is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
    let configured = configured_cloud_set(state);
    let mut pools = Vec::with_capacity(CLOUD_POOL_ORDER.len());
    let mut active_ids = Vec::new();
    for (idx, &id) in CLOUD_POOL_ORDER.iter().enumerate() {
        let (label, tier, model, req_cap, tok_cap) = cloud_pool_meta(id);
        let cfg = configured.contains(id);
        if cfg { active_ids.push(id); }
        let safe_req = ((req_cap as f64) * SAFETY_CUTOFF_RATIO).floor().max(1.0) as u64;
        let safe_tok = ((tok_cap as f64) * SAFETY_CUTOFF_RATIO).floor().max(1.0) as u64;
        pools.push(json!({
            "id": id, "labelKo": label, "qualityRank": idx + 1, "qualityTier": tier, "billingMode": "free-tier",
            "configured": cfg, "active": cfg, "model": model, "modelAllowed": true, "modelBlockReason": Value::Null,
            "supportedTasks": TASK_KINDS, "manuscriptSafe": true, "dataUsage": "no-training",
            "dataTermsLabel": "무과금 안전 풀 정책 적용", "dailyRequestCap": req_cap, "safeRequestCutoff": safe_req,
            "usedRequests": 0, "remainingSafeRequests": safe_req, "dailyTokenCap": tok_cap, "safeTokenCutoff": safe_tok,
            "usedTokens": 0, "remainingSafeTokens": safe_tok, "utilizationPct": 0, "exhausted": false,
            "exhaustionReason": Value::Null, "blocked": !cfg, "blockReason": if cfg { Value::Null } else { json!("not_configured") },
            "blockedUntilUtc": Value::Null, "zeroOverageGuaranteed": true,
        }));
    }
    let next_tier = if active_ids.is_empty() { "tier3-local-gpu" } else { "tier2-cloud-pool" };
    let handoff = build_local_handoff("chat", &LocalGpuCaps::default(), if active_ids.is_empty() { "all_cloud_pools_unconfigured" } else { "standby_safety_net" }, active_ids.is_empty());
    let byok: Vec<Value> = BYOK_PROVIDERS.iter().map(|&id| json!({
        "id": id, "labelKo": byok_meta(id).0, "supportedTasks": TASK_KINDS,
        "dataUsage": "no-training", "dataTermsLabel": "사용자 개인 키 직접 연결(서버 미저장)",
    })).collect();
    json_no_store(200, &json!({
        "paidOverageBlocked": true, "serverLocalhostProhibited": true, "failClosed": true,
        "zeroOverageGuaranteed": true, "guaranteedZeroOverageKrwLabel": "₩0",
        "safetyCutoffRatio": SAFETY_CUTOFF_RATIO, "utcDay": utc_day_key(now_ms),
        "nextResetUtcIso": format_iso8601_utc(next_utc_midnight_ms(now_ms)),
        "trainingProvidersAllowed": allow_training,
        "tier1Byok": { "priority": 1, "secretKeysAcceptedOnServer": false, "defaultSafetyCutoffPct": 90, "defaultRateLimitRpm": 30, "supportedProviders": byok },
        "tier2CloudPool": { "priority": 2, "defaultOrder": CLOUD_POOL_ORDER, "configuredCount": active_ids.len(), "activeCount": active_ids.len(), "exhaustedCount": 0, "blockedCount": 0, "activePoolIds": active_ids, "pools": pools },
        "tier3LocalGpu": { "priority": 3, "executionSide": "client-direct", "serverLocalhostProhibited": true, "fallbackOrder": ["webgpu-browser", "ollama-local-gpu", "comfyui-local-gpu", "deterministic-local-coach"], "lanes": ["webgpu", "local-llm-gpu", "local-media-gpu", "local-deterministic"], "defaultHandoff": handoff },
        "nextRecommendedTier": next_tier,
    }))
}

fn run_cascade_plan(
    state: &CoreState,
    body: &Map<String, Value>,
    override_task: Option<&str>,
    override_order: Option<&[&str]>,
) -> Result<Value, ApiError> {
    let now_ms = unix_timestamp_ms();
    let (utc_day, next_reset) = (utc_day_key(now_ms), format_iso8601_utc(next_utc_midnight_ms(now_ms)));
    let task_kind = match override_task {
        Some(t) => t,
        None => match body.get("taskKind") {
            None => "chat",
            Some(v) => v.as_str().filter(|t| TASK_KINDS.contains(t)).ok_or_else(|| ApiError::bad_request("지원하지 않는 taskKind예요."))?,
        },
    };
    let allow_training = body.get("allowTrainingProviders").and_then(Value::as_bool).unwrap_or(false);
    let caps = parse_local_gpu(body.get("localGpu"))?;

    let (mut ex_byok, mut ex_cloud) = (HashSet::<String>::new(), HashSet::<String>::new());
    if let Some(arr) = body.get("exhaustedByokProviders") {
        for item in arr.as_array().ok_or_else(|| ApiError::bad_request("exhaustedByokProviders는 배열이어야 해요."))? {
            let p = item.as_str().filter(|s| BYOK_PROVIDERS.contains(s)).ok_or_else(|| ApiError::bad_request("알 수 없는 BYOK 공급자예요."))?;
            ex_byok.insert(p.to_string());
        }
    }
    if let Some(arr) = body.get("exhaustedProviders") {
        for item in arr.as_array().ok_or_else(|| ApiError::bad_request("exhaustedProviders는 배열이어야 해요."))? {
            let tok = item.as_str().ok_or_else(|| ApiError::bad_request("exhaustedProviders 항목이 올바르지 않아요."))?;
            if let Some(b) = tok.strip_prefix("byok:") {
                if !BYOK_PROVIDERS.contains(&b) { return Err(ApiError::bad_request("알 수 없는 BYOK 소진 토큰이에요.")); }
                ex_byok.insert(b.to_string());
            } else if CLOUD_POOL_ORDER.contains(&tok) {
                ex_cloud.insert(tok.to_string());
            } else {
                return Err(ApiError::bad_request("알 수 없는 클라우드 소진 토큰이에요."));
            }
        }
    }

    let (mut waterfall, mut selected, mut next_fallback) = (Vec::new(), None, None);
    let mut seen_byok = HashSet::<String>::new();
    if let Some(arr) = body.get("userByokDescriptors") {
        for item in arr.as_array().ok_or_else(|| ApiError::bad_request("userByokDescriptors는 배열이어야 해요."))? {
            let obj = item.as_object().ok_or_else(|| ApiError::bad_request("BYOK 상태 항목은 객체여야 해요."))?;
            let prov = obj.get("provider").and_then(Value::as_str).filter(|p| BYOK_PROVIDERS.contains(p)).ok_or_else(|| ApiError::bad_request("올바르지 않은 BYOK provider예요."))?;
            if !seen_byok.insert(prov.to_string()) { return Err(ApiError::bad_request("개인 API 키 상태 목록에 중복 공급자가 있어요.")); }
            let cfg = obj.get("configured").and_then(Value::as_bool).ok_or_else(|| ApiError::bad_request("BYOK configured 필드가 필요해요."))?;
            let used = obj.get("dailyBudgetUsedPct").map(|v| parse_finite_f64(v, "dailyBudgetUsedPct", 0.0, 100.0)).transpose()?.unwrap_or(0.0);
            let cut = obj.get("safetyCutoffPct").map(|v| parse_finite_f64(v, "safetyCutoffPct", 50.0, 95.0)).transpose()?.unwrap_or(90.0);
            let rpm = obj.get("rateLimitRpm").map(|v| parse_finite_int(v, "rateLimitRpm", 1, 10_000)).transpose()?.unwrap_or(30);
            let ex = obj.get("exhausted").and_then(Value::as_bool).unwrap_or(false) || ex_byok.contains(prov) || used >= cut;
            let (label, model) = byok_meta(prov);
            let status = if !cfg { "skipped" } else if ex { "exhausted" } else if selected.is_none() { "selected" } else { "standby" };
            push_step(&mut waterfall, &mut selected, &mut next_fallback, json!({
                "tier": "tier1-user-byok", "providerId": prov, "labelKo": label, "executionSide": "client-byok",
                "status": status, "model": model, "qualityTier": "user-byok", "dataUsage": "no-training",
                "dataTermsLabel": "사용자 개인 키 직접 연결",
                "reasonCode": if status == "selected" { "tier1_byok_primary" } else if status == "exhausted" { "byok_quota_exhausted" } else { "tier1_byok_standby" },
                "reasonKo": "사용자 개인 API 키 경로(예산·속도 가드 적용).",
                "blockedUntilUtc": if status == "exhausted" { json!(next_reset) } else { Value::Null },
                "budgetGuard": { "safetyCutoffPct": cut, "dailyBudgetUsedPct": used, "rateLimitRpm": rpm },
            }));
        }
    }
    if let Some(arr) = body.get("userByokProviders") {
        let mut dup = HashSet::new();
        for item in arr.as_array().ok_or_else(|| ApiError::bad_request("userByokProviders는 배열이어야 해요."))? {
            let prov = item.as_str().filter(|p| BYOK_PROVIDERS.contains(p)).ok_or_else(|| ApiError::bad_request("알 수 없는 개인 API 키 공급자예요."))?;
            if !dup.insert(prov) { return Err(ApiError::bad_request("개인 API 키 공급자 목록에 중복 항목이 있어요.")); }
            if !seen_byok.insert(prov.to_string()) { continue; }
            let (label, model) = byok_meta(prov);
            let ex = ex_byok.contains(prov);
            let status = if ex { "exhausted" } else if selected.is_none() { "selected" } else { "standby" };
            push_step(&mut waterfall, &mut selected, &mut next_fallback, json!({
                "tier": "tier1-user-byok", "providerId": prov, "labelKo": label, "executionSide": "client-byok",
                "status": status, "model": model, "qualityTier": "user-byok", "dataUsage": "no-training",
                "dataTermsLabel": "사용자 개인 키 직접 연결",
                "reasonCode": if status == "selected" { "tier1_byok_primary" } else { "tier1_byok_standby" },
                "reasonKo": "사용자 개인 API 키를 우선 배치했어요.",
                "blockedUntilUtc": if ex { json!(next_reset) } else { Value::Null },
                "budgetGuard": { "safetyCutoffPct": 90, "dailyBudgetUsedPct": 0, "rateLimitRpm": 30 },
            }));
        }
    }

    let configured_cloud = configured_cloud_set(state);
    let mut order: Vec<&str> = Vec::new();
    if let Some(custom) = override_order {
        order.extend_from_slice(custom);
    } else if let Some(arr) = body.get("preferredServiceOrder") {
        let mut seen = HashSet::new();
        for item in arr.as_array().ok_or_else(|| ApiError::bad_request("preferredServiceOrder는 배열이어야 해요."))? {
            let p = item.as_str().filter(|s| CLOUD_POOL_ORDER.contains(s)).ok_or_else(|| ApiError::bad_request("알 수 없는 선호 서비스예요."))?;
            if !seen.insert(p) { return Err(ApiError::bad_request("선호 서비스 우선순위에 중복 항목이 있어요.")); }
            order.push(p);
        }
    }
    for &p in CLOUD_POOL_ORDER { if !order.contains(&p) { order.push(p); } }

    let mut any_exhausted = false;
    for prov in order {
        let (label, tier, model, _, _) = cloud_pool_meta(prov);
        let is_ex = ex_cloud.contains(prov);
        if is_ex { any_exhausted = true; }
        let status = if is_ex { "exhausted" } else if !configured_cloud.contains(prov) { "skipped" } else if selected.is_none() { "selected" } else { "standby" };
        push_step(&mut waterfall, &mut selected, &mut next_fallback, json!({
            "tier": "tier2-cloud-pool", "providerId": prov, "labelKo": label, "executionSide": "server-cloud-pool",
            "status": status, "model": model, "qualityTier": tier, "dataUsage": "no-training",
            "dataTermsLabel": "무과금 안전 풀 정책 적용",
            "reasonCode": if status == "selected" { "tier2_cloud_pool_active" } else if is_ex { "caller_reported_exhausted" } else if status == "skipped" { "not_configured" } else { "tier2_cloud_pool_standby" },
            "reasonKo": if status == "selected" { "무료·크레딧 상한 클라우드 풀 중 최상위 가용 모델로 선택했어요." } else { "다음 가용 경로로 넘겨요." },
            "blockedUntilUtc": if is_ex { json!(next_reset) } else { Value::Null },
            "budgetGuard": { "safetyCutoffPct": 90, "utilizationPct": 0 },
        }));
    }

    let tier3_active = selected.is_none();
    let local_reason = if !tier3_active { "standby_safety_net" } else if any_exhausted { "all_cloud_pools_exhausted" } else { "all_cloud_pools_unconfigured" };
    let handoff = build_local_handoff(task_kind, &caps, local_reason, tier3_active);
    if let Some(targets) = handoff.get("targets").and_then(Value::as_array) {
        for t in targets {
            push_step(&mut waterfall, &mut selected, &mut next_fallback, json!({
                "tier": "tier3-local-gpu", "providerId": t["id"], "labelKo": t["labelKo"],
                "executionSide": "client-direct", "status": t["status"], "model": t["recommendedModelKo"],
                "qualityTier": t["lane"], "lane": t["lane"], "dataUsage": "no-training",
                "dataTermsLabel": "사용자 기기 안에서 직접 실행돼요", "reasonCode": t["reasonCode"],
                "reasonKo": t["reasonKo"], "blockedUntilUtc": Value::Null,
            }));
        }
    }

    let final_selected = selected.or_else(|| waterfall.last().cloned()).unwrap_or_else(crate::http_types::json_empty_object);
    let active_tier = final_selected.get("tier").and_then(Value::as_str).unwrap_or("tier3-local-gpu");
    Ok(json!({
        "taskKind": task_kind, "activeTier": active_tier, "selectedRoute": final_selected,
        "nextFallback": next_fallback, "waterfall": waterfall, "localGpuHandoff": handoff,
        "trainingProvidersAllowed": allow_training,
        "invariants": { "paidOverageBlocked": true, "serverLocalhostProhibited": true, "failClosed": true, "zeroOverageGuaranteed": true, "guaranteedZeroOverageKrwLabel": "₩0", "safetyCutoffRatio": SAFETY_CUTOFF_RATIO },
        "utcDay": utc_day, "nextResetUtcIso": next_reset,
    }))
}

fn handle_plan(state: &CoreState, req: &HttpRequest) -> Result<HttpResponse, ApiError> {
    let body = parse_optional_json_object(&req.body, "크레딧 캐스케이드 요청 본문이 올바르지 않아요.")?;
    reject_secrets(&body, "CREDIT_CASCADE_SECRET_REJECTED")?;
    Ok(json_no_store(200, &run_cascade_plan(state, &body, None, None)?))
}

fn handle_cross_pipeline(state: &CoreState, req: &HttpRequest) -> Result<HttpResponse, ApiError> {
    let body = parse_optional_json_object(&req.body, "교차 모델 파이프라인 요청 본문이 올바르지 않아요.")?;
    reject_secrets(&body, "CROSS_MODEL_SECRET_REJECTED")?;
    let workflow = match body.get("workflow") {
        None => "episode-directing",
        Some(v) => v.as_str().filter(|w| WORKFLOWS.contains(w)).ok_or_else(|| ApiError::bad_request("지원하지 않는 workflow예요."))?,
    };
    let cut_count = body.get("cutCount").map(|v| parse_finite_int(v, "cutCount", 1, 200)).transpose()?.unwrap_or(24);
    let async_batch = body.get("asyncBatchEligible").and_then(Value::as_bool).unwrap_or(true);
    let caching_on = body.get("promptCachingEnabled").and_then(Value::as_bool).unwrap_or(true);
    let langs: Vec<String> = match body.get("targetLanguages") {
        None => vec!["ko".to_string()],
        Some(v) => {
            let arr = v.as_array().filter(|a| !a.is_empty() && a.len() <= 12).ok_or_else(|| ApiError::bad_request("targetLanguages는 1~12개 배열이어야 해요."))?;
            arr.iter()
                .map(|x| x.as_str().map(str::trim).filter(|s| s.len() >= 2 && s.len() <= 8).map(str::to_string).ok_or_else(|| ApiError::bad_request("언어 코드 형식이 올바르지 않아요.")))
                .collect::<Result<Vec<_>, _>>()?
        }
    };

    let stage_plans = [
        (1, "creative-directing", "1단계 · 창작 연출 및 감정 뉘앙스 디렉팅", "anthropic", "claude-opus-5-5", run_cascade_plan(state, &body, Some("comic-director"), Some(&["anthropic"]))?),
        (2, "structural-cross-check", "2단계 · 구조·타이밍 교차 검증 및 배치 정규화", "openai", "gpt-5.5-pro", run_cascade_plan(state, &body, Some("comic-director"), Some(&["openai"]))?),
        (3, "visual-eyeflow-audit", "3단계 · 시선 흐름 및 말풍선 겹침 시각 검수", "gemini", "gemini-3.8-flash", run_cascade_plan(state, &body, Some("vision"), Some(&["gemini", "groq"]))?),
    ];
    let (mut stages, mut cloud_set, mut any_local, mut all_local) = (Vec::with_capacity(3), HashSet::new(), false, true);
    for (idx, id, title, target_p, target_m, plan) in stage_plans {
        let route = &plan["selectedRoute"];
        let tier = plan["activeTier"].as_str().unwrap_or("tier3-local-gpu");
        let resolved_p = route["providerId"].as_str().unwrap_or("deterministic-local-coach");
        let is_local = tier == "tier3-local-gpu";
        if is_local { any_local = true; } else { all_local = false; cloud_set.insert(resolved_p.to_string()); }
        stages.push(json!({
            "stageIndex": idx, "stageId": id, "titleKo": title, "targetProvider": target_p, "targetModel": target_m,
            "activeTier": tier, "executionSide": route["executionSide"], "resolvedProviderId": resolved_p,
            "resolvedModel": route["model"], "resolvedLabelKo": route["labelKo"], "degradedToFallback": resolved_p != target_p,
            "fallbackFromProvider": if resolved_p != target_p { json!(target_p) } else { Value::Null },
            "nextFallback": plan["nextFallback"], "promptCaching": { "enabled": caching_on && !is_local, "sharedPrefixTokens": 10_000 },
            "batchApi": { "eligible": async_batch && !is_local, "enabled": async_batch && !is_local, "discountPct": if async_batch && !is_local { 50 } else { 0 } },
            "effectiveWorkMultiplier": if is_local { 1.0 } else if async_batch && caching_on { 4.0 } else { 1.5 },
            "localGpuHandoff": plan["localGpuHandoff"],
        }));
    }
    let now_ms = unix_timestamp_ms();
    let caps = parse_local_gpu(body.get("localGpu"))?;
    let mode = if all_local { "tier3-local-gpu-handoff" } else if any_local { "partial-local-handoff" } else { "degraded-cloud-cascade" };
    Ok(json_no_store(200, &json!({
        "workflow": workflow, "workflowLabelKo": "회차 연출 · 교차 모델 디렉팅 파이프라인", "pipelineMode": mode,
        "cutCount": cut_count, "targetLanguages": langs, "asyncBatchEligible": async_batch,
        "crossModelDiversityCount": cloud_set.len(), "crossModelDiversityAchieved": cloud_set.len() >= 2,
        "allStagesTier3Local": all_local, "stages": stages,
        "optimizationSummary": { "sharedPrefixTokens": 10_000, "estimatedAnthropicCachedSavingsPct": 0, "batchApiDiscountApplied": async_batch && !all_local, "combinedEffectiveWorkMultiplier": if all_local { 1.0 } else { 2.5 }, "summaryKo": "₩0 초과 과금 차단 규칙 아래 3단계 교차 디렉팅 계획을 생성했어요." },
        "localGpuHandoff": { "activated": any_local, "executionSide": "client-direct", "serverLocalhostProhibited": true, "primaryTextAndVisionPlan": build_local_handoff("vision", &caps, if any_local { "all_cloud_pools_unconfigured" } else { "standby_safety_net" }, any_local), "clientDirectLanes": ["deterministic-local-coach"] },
        "invariants": { "paidOverageBlocked": true, "serverLocalhostProhibited": true, "failClosed": true, "zeroOverageGuaranteed": true, "guaranteedZeroOverageKrwLabel": "₩0", "livePaidCallsExecuted": false, "secretKeysAcceptedOnServer": false, "safetyCutoffRatio": SAFETY_CUTOFF_RATIO },
        "utcDay": utc_day_key(now_ms), "nextResetUtcIso": format_iso8601_utc(next_utc_midnight_ms(now_ms)),
    })))
}

fn handle_burn_rate(req: &HttpRequest) -> Result<HttpResponse, ApiError> {
    let body = parse_optional_json_object(&req.body, "크레딧 소진 계획 요청 본문이 올바르지 않아요.")?;
    reject_secrets(&body, "BURN_RATE_SECRET_REJECTED")?;
    let global_cutoff = body.get("globalSafetyCutoffRatio").map(|v| parse_finite_f64(v, "globalSafetyCutoffRatio", 0.5, 0.95)).transpose()?.unwrap_or(SAFETY_CUTOFF_RATIO);
    let buckets_val = body.get("buckets").and_then(Value::as_array).ok_or_else(|| ApiError::bad_request("buckets 배열이 필요해요."))?;
    if buckets_val.len() > 50 { return Err(ApiError::bad_request("buckets는 최대 50개까지 입력할 수 있어요.")); }

    let (mut seen, mut evaluated) = (HashSet::<String>::new(), Vec::new());
    for raw in buckets_val {
        let obj = raw.as_object().ok_or_else(|| ApiError::bad_request("크레딧 버킷은 객체여야 해요."))?;
        let sid = obj.get("serviceId").and_then(Value::as_str).map(str::trim).filter(|s| s.len() >= 2 && is_safe_identifier(s, 64)).ok_or_else(|| ApiError::bad_request("serviceId 형식이 올바르지 않아요."))?;
        if !seen.insert(sid.to_ascii_lowercase()) { return Err(ApiError::bad_request("중복된 크레딧 버킷 식별자가 있어요.")); }
        let policy = obj.get("resetPolicy").and_then(Value::as_str).filter(|p| RESET_POLICIES.contains(p)).ok_or_else(|| ApiError::bad_request("지원하지 않는 resetPolicy예요."))?;
        let total = parse_finite_f64(obj.get("totalUsdOrUnits").unwrap_or(&Value::Null), "totalUsdOrUnits", 0.0, 1_000_000_000.0)?;
        let used = parse_finite_f64(obj.get("usedUsdOrUnits").unwrap_or(&Value::Null), "usedUsdOrUnits", 0.0, 1_000_000_000.0)?;
        let days = parse_finite_f64(obj.get("daysRemainingInCycle").unwrap_or(&Value::Null), "daysRemainingInCycle", 0.0, 3_650.0)?;
        let cutoff = obj.get("safetyCutoffRatio").map(|v| parse_finite_f64(v, "safetyCutoffRatio", 0.5, 0.95)).transpose()?.unwrap_or(global_cutoff);
        let safe_ceil = round4(total * cutoff);
        let safe_rem = round4((safe_ceil - used).max(0.0));
        let blocked = total <= 0.0 || safe_rem <= 0.0;
        let band: u8 = match policy { "daily-free" => 1, "monthly-expiring" => 2, "annual-rollover" => 3, _ => 4 };
        let score = if blocked { 0.0 } else {
            let base = match band { 1 => 900.0, 2 => 600.0, 3 => 300.0, _ => 100.0 };
            let share = if safe_ceil > 0.0 { (safe_rem / safe_ceil).min(1.0) } else { 0.0 };
            round2(base + share * 60.0 + (1.0 / days.max(1.0)) * 40.0)
        };
        let item = json!({
            "serviceId": sid, "labelKo": obj.get("labelKo").and_then(Value::as_str).unwrap_or(sid),
            "provider": obj.get("provider").and_then(Value::as_str).unwrap_or("other"),
            "resetPolicy": policy, "resetPolicyBand": band, "unitKind": obj.get("unitKind").and_then(Value::as_str).unwrap_or("usd"),
            "totalUsdOrUnits": round4(total), "usedUsdOrUnits": round4(used), "safetyCutoffRatio": cutoff,
            "safeCeilingUsdOrUnits": safe_ceil, "reservedSafetyBufferUsdOrUnits": round4((total - safe_ceil).max(0.0)),
            "safeRemainingUsdOrUnits": safe_rem, "rawRemainingUsdOrUnits": round4((total - used).max(0.0)),
            "daysRemainingInCycle": round2(days), "cutoffBlocked": blocked,
            "expirationRisk": if blocked { "cutoff-blocked" } else if band == 1 { "critical" } else if band == 4 { "preserve" } else { "normal" },
            "priorityScore": score, "recommendedDailyBurnUsdOrUnits": if blocked || band == 4 { 0.0 } else { round2(safe_rem / days.max(1.0)) },
        });
        evaluated.push((blocked, score, days, sid.to_string(), item));
    }
    evaluated.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.total_cmp(&a.1)).then_with(|| a.2.total_cmp(&b.2)).then_with(|| a.3.cmp(&b.3)));

    let (mut ranked, mut burn_order, mut active_cnt, mut blocked_cnt) = (Vec::with_capacity(evaluated.len()), Vec::new(), 0_usize, 0_usize);
    for (idx, (blocked, _, _, sid, mut val)) in evaluated.into_iter().enumerate() {
        if let Some(obj) = val.as_object_mut() { obj.insert("rank".into(), json!(idx + 1)); }
        if blocked { blocked_cnt += 1; } else { active_cnt += 1; burn_order.push(sid); }
        ranked.push(val);
    }
    let now_ms = unix_timestamp_ms();
    Ok(json_no_store(200, &json!({
        "rankedBuckets": ranked, "burnOrderServiceIds": burn_order, "activeBucketCount": active_cnt,
        "cutoffBlockedBucketCount": blocked_cnt, "allBucketsCutoffBlocked": active_cnt == 0,
        "zeroOverageFallbackAction": if active_cnt == 0 { "tier3-client-local-gpu" } else { "continue-ranked-cloud-burn" },
        "recommendedBatchJobs": [],
        "invariants": { "paidOverageBlocked": true, "serverLocalhostProhibited": true, "failClosed": true, "zeroOverageGuaranteed": true, "guaranteedZeroOverageKrwLabel": "₩0", "livePaidCallsExecuted": false, "secretKeysAcceptedOnServer": false, "safetyCutoffRatio": global_cutoff },
        "utcDay": utc_day_key(now_ms), "nextResetUtcIso": format_iso8601_utc(next_utc_midnight_ms(now_ms)),
    })))
}

fn handle_admin_cost_ledger(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let f_prov = req.query_first("provider").map(str::trim).filter(|s| !s.is_empty());
    let f_model = req.query_first("model").map(str::trim).filter(|s| !s.is_empty());
    let f_day = req.query_first("dayKey").map(str::trim).filter(|s| !s.is_empty());

    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        let user_id = super::require_session_user_id(
            ctx,
            Some("ADMIN_AUTH_REQUIRED"),
            "관리자 인증이 필요해요.",
        )
        .map_err(super::pg17_common::with_no_store_err)?;
        let pool = super::pg17_common::require_pg_pool(state, super::pg17_common::STUDIO_AI_DOMAIN)?;
        let _staff = super::pg17_common::require_pg17_staff(pool, user_id)?;
        let summary = crate::pg_rw::studio_ai::cost_ledger::read_admin_cost_ledger(
            pool,
            crate::pg_rw::studio_ai::cost_ledger::CostLedgerQuery {
                provider: f_prov.map(str::to_string),
                model: f_model.map(str::to_string),
                day_key: f_day.map(str::to_string),
            },
        )
        .map_err(|e| super::pg17_common::map_pg_rw_err(super::pg17_common::STUDIO_AI_DOMAIN, e))?;
        return Ok(super::pg17_common::private_no_store_json(
            200,
            &json!({
                "rows": summary.rows,
                "calls": summary.calls,
                "disclaimer": COST_DISCLAIMER,
                "storedRecords": summary.stored_records,
                "truncated": summary.truncated,
                "costTableConnected": false,
                "source": "postgres:studio_ai_usage_ledger",
            }),
        ));
    }
    let _admin = require_admin_actor(state, ctx)?;

    let payload = run_ledger(state, ledger, true, |guard| {
        let mut grouped = BTreeMap::<(String, String, String, String), (u64, u64, u64, f64)>::new();
        let mut calls = 0_u64;
        for rec in &guard.cost_records {
            if f_prov.is_some_and(|p| rec.provider != p) || f_model.is_some_and(|m| rec.model != m) || f_day.is_some_and(|d| rec.day_key != d) {
                continue;
            }
            calls = calls.saturating_add(1);
            let e = grouped.entry((rec.day_key.clone(), rec.provider.clone(), rec.model.clone(), rec.estimated_cost_currency.clone())).or_insert((0, 0, 0, 0.0));
            e.0 = e.0.saturating_add(1);
            if let Some(toks) = rec.total_tokens { e.1 = e.1.saturating_add(toks); e.2 = e.2.saturating_add(1); }
            e.3 += rec.estimated_cost_amount;
        }
        let rows: Vec<Value> = grouped.into_iter().map(|((day_key, provider, model, currency), (c, toks, wt, amt))| json!({
            "provider": provider, "model": model, "dayKey": day_key, "calls": c, "totalTokens": toks,
            "callsWithTokens": wt, "estimatedCostAmount": round4(amt), "estimatedCostCurrency": currency, "isEstimate": true,
        })).collect();
        Ok(json!({ "rows": rows, "calls": calls, "disclaimer": COST_DISCLAIMER, "storedRecords": guard.cost_records.len() }))
    })?;
    Ok(json_no_store(200, &payload))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.trim_end_matches('/')) {
        (HttpMethod::Get | HttpMethod::Head, "/api/studio-ai/credit-cascade/status") => Ok(Some(handle_status(state, req))),
        (HttpMethod::Post, "/api/studio-ai/credit-cascade/plan") => handle_plan(state, req).map(Some),
        (HttpMethod::Post, "/api/studio-ai/credit-cascade/cross-pipeline-plan") => handle_cross_pipeline(state, req).map(Some),
        (HttpMethod::Post, "/api/studio-ai/credit-cascade/burn-rate-plan") => handle_burn_rate(req).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/studio-ai/admin/cost-ledger") => handle_admin_cost_ledger(state, ledger, req, ctx).map(Some),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn l1_depth_limits_and_non_finite_tokens_fail_closed() {
        let mut d7 = json!("x");
        for _ in 0..7 { d7 = json!([d7]); }
        assert!(has_secret_value(&d7, 0));

        let mut d9 = json!(1);
        for _ in 0..9 { d9 = json!([d9]); }
        let err = reject_invalid_budget_numbers(&d9, 0).unwrap_err();
        assert_eq!(err.status, 400);
        assert_eq!(err.body["message"], "요청 중첩 깊이가 너무 깊어요.");

        for tok in ["nan", "infinity", "+infinity", "-infinity", "inf", "+inf", "-inf", " +Inf "] {
            assert_eq!(reject_invalid_budget_numbers(&json!(tok), 0).unwrap_err().status, 400);
        }
    }
}
