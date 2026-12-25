#![forbid(unsafe_code)]
//! 3D 상태·스마트 브로커·교차 MCP 플래너·Rights BOM 증적·3D 생성 작업·아티팩트 12개 라우트(`/api/studio-ai/3d/*`).

use serde_json::{json, Map, Value};
use std::sync::Mutex;

use super::super::native_dispatch::has_sensitive_auth_headers;
use super::super::CoreState;
use super::three_d_broker_catalog::{
    find_cross_mcp_def, intent_defaults, intent_to_cross_mcp, presets_catalog_json,
    resolve_cross_mcp_steps, CROSS_MCP_PIPELINE_SCHEMA_VERSION,
    DEFAULT_SINGLE_USER_MONOPOLY_CAP_RATIO, MESHY_3D_PROVIDER_ID, SMART_3D_BROKER_SCHEMA_VERSION,
    TRIPO_3D_PROVIDER_ID,
};
use super::three_d_jobs::{
    handle_advance_job, handle_cancel_job, handle_create_job, handle_get_artifact, handle_get_job,
    handle_list_jobs,
};
use super::three_d_rights_bom::{handle_rights_bom_attest, handle_rights_bom_verify};
use super::{json_no_store, parse_json_object, require_session_user_id, StudioAiLedger};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{check_csrf_protection, ApiError, AuthSource, RequestContext};

const MAX_INLINE_INPUT_BYTES: u64 = 10_485_760;

const PUBLIC_3D_PRESETS_CACHE: &str =
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400";
const PUBLIC_3D_STATUS_CACHE: &str =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const VARY_AUTH_HEADERS: &str = "Authorization, Cookie, X-User-Id";
const VARY_3D_STATUS_HEADERS: &str = "Authorization, Cookie, X-User-Id, X-Studio-3D-Provider-Key";

pub(super) fn matches_public_stateless_route(req: &HttpRequest) -> bool {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) || has_sensitive_auth_headers(req)
    {
        return false;
    }
    match req.normalized_lower_path.trim_end_matches('/') {
        "/api/studio-ai/3d/smart-broker/presets" => true,
        "/api/studio-ai/3d/status" => !req.has_header("x-studio-3d-provider-key"),
        _ => false,
    }
}

pub(super) fn handle_public_stateless(req: &HttpRequest) -> Option<HttpResponse> {
    if !matches_public_stateless_route(req) {
        return None;
    }
    match req.normalized_lower_path.trim_end_matches('/') {
        "/api/studio-ai/3d/status" => Some(build_status_response(req, None)),
        "/api/studio-ai/3d/smart-broker/presets" => Some(build_presets_response(req, None)),
        _ => None,
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    let p = path.trim_end_matches('/');
    if matches!(
        p,
        "/api/studio-ai/3d/status"
            | "/api/studio-ai/3d/smart-broker/presets"
            | "/api/studio-ai/3d/smart-broker/plan-route"
            | "/api/studio-ai/3d/smart-broker/plan-cross-mcp"
            | "/api/studio-ai/3d/rights-bom/attest"
            | "/api/studio-ai/3d/rights-bom/verify"
            | "/api/studio-ai/3d/jobs"
    ) {
        return true;
    }
    if let Some(rest) = p.strip_prefix("/api/studio-ai/3d/jobs/") {
        if rest.is_empty() {
            return false;
        }
        let mut parts = rest.split('/');
        let first = parts.next().unwrap_or("");
        if first.is_empty() {
            return false;
        }
        return matches!(
            (parts.next(), parts.next()),
            (None, _) | (Some("advance" | "cancel"), None)
        );
    }
    if let Some(rest) = p.strip_prefix("/api/studio-ai/3d/artifacts/") {
        return !rest.is_empty() && !rest.contains('/');
    }
    false
}

fn split_raw_segments<'a>(lower: &'a str, raw: &'a str) -> Vec<(&'a str, &'a str)> {
    let l_segs: Vec<&str> = lower.trim_end_matches('/').strip_prefix('/').unwrap_or("").split('/').collect();
    let r_segs: Vec<&str> = raw.trim_end_matches('/').strip_prefix('/').unwrap_or("").split('/').collect();
    if l_segs.len() == r_segs.len() {
        l_segs.into_iter().zip(r_segs).collect()
    } else {
        l_segs.into_iter().map(|s| (s, s)).collect()
    }
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.trim_end_matches('/');
    match (req.method.clone(), path) {
        (HttpMethod::Get | HttpMethod::Head, "/api/studio-ai/3d/status") => {
            return Ok(Some(build_status_response(req, Some(ctx))));
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/studio-ai/3d/smart-broker/presets") => {
            return Ok(Some(build_presets_response(req, Some(ctx))));
        }
        (HttpMethod::Post, "/api/studio-ai/3d/smart-broker/plan-route") => {
            return handle_plan_route(state, req, ctx).map(Some);
        }
        (HttpMethod::Post, "/api/studio-ai/3d/smart-broker/plan-cross-mcp") => {
            return handle_plan_cross_mcp(state, req, ctx).map(Some);
        }
        (HttpMethod::Post, "/api/studio-ai/3d/rights-bom/attest") => {
            return handle_rights_bom_attest(state, ledger, req, ctx).map(Some);
        }
        (HttpMethod::Post, "/api/studio-ai/3d/rights-bom/verify") => {
            return handle_rights_bom_verify(state, req, ctx).map(Some);
        }
        (HttpMethod::Get, "/api/studio-ai/3d/jobs") => {
            return handle_list_jobs(state, ledger, req, ctx).map(Some);
        }
        (HttpMethod::Post, "/api/studio-ai/3d/jobs") => {
            return handle_create_job(state, ledger, req, ctx).map(Some);
        }
        _ => {}
    }

    let segs = split_raw_segments(&req.normalized_lower_path, &req.path);
    match (req.method.clone(), segs.as_slice()) {
        (
            HttpMethod::Get,
            [("api", _), ("studio-ai", _), ("3d", _), ("jobs", _), (job_l, job_r)],
        ) if !job_l.is_empty() => handle_get_job(state, ledger, req, ctx, job_r).map(Some),
        (
            HttpMethod::Post,
            [("api", _), ("studio-ai", _), ("3d", _), ("jobs", _), (job_l, job_r), ("advance", _)],
        ) if !job_l.is_empty() => handle_advance_job(state, ledger, req, ctx, job_r).map(Some),
        (
            HttpMethod::Post,
            [("api", _), ("studio-ai", _), ("3d", _), ("jobs", _), (job_l, job_r), ("cancel", _)],
        ) if !job_l.is_empty() => handle_cancel_job(state, ledger, req, ctx, job_r).map(Some),
        (
            HttpMethod::Get,
            [("api", _), ("studio-ai", _), ("3d", _), ("artifacts", _), (rev_l, rev_r)],
        ) if !rev_l.is_empty() => handle_get_artifact(state, ledger, req, ctx, rev_r).map(Some),
        _ => Ok(None),
    }
}

fn build_presets_response(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    let mut res = HttpResponse::json(200, &presets_catalog_json());
    let is_public = ctx.is_none_or(|c| c.auth_user.is_none()) && !has_sensitive_auth_headers(req);
    res.set_header(
        "Cache-Control",
        if is_public { PUBLIC_3D_PRESETS_CACHE } else { PRIVATE_NO_STORE },
    );
    res.set_header("Vary", VARY_AUTH_HEADERS);
    res
}

fn build_status_response(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    let has_key_header = req.has_header("x-studio-3d-provider-key");
    let configured = req
        .single_header("x-studio-3d-provider-key")
        .is_some_and(|v| !v.trim().is_empty());
    let mut res = HttpResponse::json(
        200,
        &json!({
            "configured": configured,
            "durable": true,
            "provider": "hyper3d-rodin",
            "supportedProviders": ["hyper3d-rodin", "varco-3d", "tripo-3d", "meshy-3d"],
            "modes": ["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"],
            "apiKeyExposedToClient": false,
            "inputTransport": "inline-json",
            "maxInlineInputBytes": MAX_INLINE_INPUT_BYTES,
            "largerInputsRequireObjectStorage": true,
            "operatorFunded": false,
            "requiresUserProviderKey": true,
            "settingsHref": "/settings/ai",
        }),
    );
    let is_public = !has_key_header
        && !configured
        && ctx.is_none_or(|c| c.auth_user.is_none())
        && !has_sensitive_auth_headers(req);
    res.set_header(
        "Cache-Control",
        if is_public { PUBLIC_3D_STATUS_CACHE } else { PRIVATE_NO_STORE },
    );
    res.set_header("Vary", VARY_3D_STATUS_HEADERS);
    res
}

pub(super) fn require_auth_and_csrf<'a>(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &'a RequestContext,
) -> Result<Result<&'a str, HttpResponse>, ApiError> {
    let uid = require_session_user_id(ctx, None, "3D 생성 기능을 사용하려면 로그인이 필요해요.")?;
    if req.method.is_csrf_protected() && ctx.auth_source == Some(AuthSource::Cookie) {
        if let Some(res) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
            return Ok(Err(res));
        }
    }
    Ok(Ok(uid))
}

fn num_json(v: f64) -> Value {
    if v >= 0.0 && v.fract() == 0.0 && v <= u64::MAX as f64 {
        json!(v as u64)
    } else {
        json!(v)
    }
}

fn req_nonneg_f64(obj: &Map<String, Value>, field: &str) -> Result<f64, ApiError> {
    let Some(v) = obj.get(field).and_then(Value::as_f64) else {
        return Err(ApiError::bad_request(&format!("{field}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).")));
    };
    if !v.is_finite() || v < 0.0 {
        return Err(ApiError::bad_request(&format!("{field}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).")));
    }
    Ok(v)
}

fn opt_nonneg_f64(obj: &Map<String, Value>, field: &str) -> Result<Option<f64>, ApiError> {
    let Some(raw) = obj.get(field) else { return Ok(None); };
    let Some(v) = raw.as_f64() else {
        return Err(ApiError::bad_request(&format!("{field}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).")));
    };
    if !v.is_finite() || v < 0.0 {
        return Err(ApiError::bad_request(&format!("{field}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).")));
    }
    Ok(Some(v))
}

fn parse_share_ratio(obj: &Map<String, Value>) -> Result<f64, ApiError> {
    let Some(raw) = obj.get("maxSingleUserShareRatio") else {
        return Ok(DEFAULT_SINGLE_USER_MONOPOLY_CAP_RATIO);
    };
    let Some(r) = raw.as_f64() else {
        return Err(ApiError::bad_request("maxSingleUserShareRatio는 0 초과 1 이하의 유한한 숫자여야 합니다(Fail-Closed)."));
    };
    if !r.is_finite() || r <= 0.0 || r > 1.0 {
        return Err(ApiError::bad_request("maxSingleUserShareRatio는 0 초과 1 이하의 유한한 숫자여야 합니다(Fail-Closed)."));
    }
    Ok(r)
}

struct CloudProviderState {
    available: bool,
    credits_exhausted: bool,
    estimated_credits: Option<f64>,
}

fn parse_cloud_provider(providers: &Map<String, Value>, key: &str) -> Result<CloudProviderState, ApiError> {
    let Some(p) = providers.get(key).and_then(Value::as_object) else {
        return Err(ApiError::bad_request("3D 스마트 브로커 경로 계획 입력이 올바르지 않아요."));
    };
    let available = p.get("available").and_then(Value::as_bool).unwrap_or(false);
    let credits_exhausted = p.get("creditsExhausted").and_then(Value::as_bool).unwrap_or(false);
    let estimated_credits = opt_nonneg_f64(p, "estimatedCredits")?;
    Ok(CloudProviderState { available, credits_exhausted, estimated_credits })
}

fn handle_plan_route(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if let Err(csrf) = require_auth_and_csrf(state, req, ctx)? {
        return Ok(csrf);
    }
    let body = parse_json_object(&req.body, "3D 스마트 브로커 경로 계획 입력이 올바르지 않아요.")?;
    let providers = body
        .get("providers")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("3D 스마트 브로커 경로 계획 입력이 올바르지 않아요."))?;
    let intent = body
        .get("intent")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 3D 작업 의도입니다."))?;
    let defaults = intent_defaults(intent)
        .ok_or_else(|| ApiError::bad_request(&format!("지원하지 않는 3D 작업 의도입니다: {intent}")))?;
    let monthly_rem = req_nonneg_f64(&body, "monthlyBaseCreditsRemaining")?;
    let pool_total = req_nonneg_f64(&body, "monthlyPoolTotalCredits")?;
    let user_consumed = req_nonneg_f64(&body, "userMonthlyConsumedCredits")?;
    let share_ratio = parse_share_ratio(&body)?;
    let override_cr = opt_nonneg_f64(&body, "estimatedCreditsOverride")?;
    let meshy = parse_cloud_provider(providers, "meshy")?;
    let tripo = parse_cloud_provider(providers, "tripo")?;
    let local_avail = providers
        .get("localParametric")
        .and_then(Value::as_object)
        .and_then(|o| o.get("available"))
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("3D 스마트 브로커 경로 계획 입력이 올바르지 않아요."))?;

    let meshy_cost = override_cr.or(meshy.estimated_credits).unwrap_or(defaults.meshy as f64);
    let tripo_cost = override_cr.or(tripo.estimated_credits).unwrap_or(defaults.tripo as f64);
    let cap_limit = (pool_total * share_ratio).floor();
    let user_rem_cap = (cap_limit - user_consumed).max(0.0);
    let eff_budget = monthly_rem.min(user_rem_cap);
    let byok_meshy = body.get("byok").and_then(|b| b.get("meshy")).and_then(Value::as_bool).unwrap_or(false);
    let byok_tripo = body.get("byok").and_then(|b| b.get("tripo")).and_then(Value::as_bool).unwrap_or(false);
    let cache_hit = body.get("r2SemanticCacheHit").and_then(Value::as_bool).unwrap_or(false);
    let cached_key = body.get("cachedAssetKey").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());

    let mut attempted: Vec<&str> = vec!["r2-semantic-cache"];
    if cache_hit {
        return Ok(json_no_store(200, &json!({
            "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION,
            "intent": intent,
            "allowed": true,
            "target": "r2-semantic-cache",
            "providerId": Value::Null,
            "billingMode": "zero-cost-cache",
            "estimatedCredits": 0,
            "serverCreditsCharged": 0,
            "monopolyCapLimitCredits": num_json(cap_limit),
            "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
            "monopolyCapTriggered": false,
            "fallbackUsed": false,
            "recommendedModel": "r2-shared-catalog",
            "attemptedOrder": attempted,
            "cachedAssetKey": cached_key,
            "reasonKo": "R2 공용 시맨틱 캐시가 적중해 외부 3D 호출 없이 0크레딧으로 즉시 제공합니다.",
        })));
    }

    if intent == "simple-parametric-furniture" {
        attempted.push("local-parametric");
        return Ok(json_no_store(200, &if local_avail {
            json!({
                "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": true,
                "target": "local-parametric", "providerId": "local-parametric", "billingMode": "zero-cost-local",
                "estimatedCredits": 0, "serverCreditsCharged": 0,
                "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
                "monopolyCapTriggered": false, "fallbackUsed": false, "recommendedModel": "blender-parametric",
                "attemptedOrder": attempted, "cachedAssetKey": Value::Null,
                "reasonKo": "단순 가구·기본 골조 작업으로 로컬 파라메트릭 Blender(0크레딧)에 바로 배정했습니다.",
            })
        } else {
            json!({
                "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": false,
                "target": "blocked", "providerId": Value::Null, "billingMode": "blocked",
                "estimatedCredits": 0, "serverCreditsCharged": 0,
                "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
                "monopolyCapTriggered": false, "fallbackUsed": false, "recommendedModel": Value::Null,
                "attemptedOrder": attempted, "cachedAssetKey": Value::Null,
                "reasonKo": "로컬 파라메트릭 Blender 엔진을 사용할 수 없어 단순 가구 생성을 차단했습니다(Fail-Closed).",
            })
        }));
    }

    let mut monopoly_triggered = false;
    let try_order: Vec<(&str, bool)> = if intent == "quad-hero-architecture" {
        vec![("tripo", false), ("meshy", true)]
    } else if matches!(intent, "part-prop-background" | "skin-retexture") {
        vec![("meshy", false), ("tripo", true)]
    } else {
        vec![("meshy", false)]
    };

    for (pkey, is_fb) in try_order {
        let (pid, pstate, has_byok, cost, model) = if pkey == "meshy" {
            (MESHY_3D_PROVIDER_ID, &meshy, byok_meshy, meshy_cost, defaults.meshy_model)
        } else {
            (TRIPO_3D_PROVIDER_ID, &tripo, byok_tripo, tripo_cost, defaults.tripo_model)
        };
        attempted.push(pid);
        if !pstate.available || pstate.credits_exhausted {
            continue;
        }
        if has_byok {
            let reason = if is_fb {
                format!("1순위 공급자를 사용할 수 없어 사용자 BYOK 키로 {pid} 대체 경로를 선택했습니다.")
            } else {
                format!("사용자 BYOK 키를 우선 적용해 {pid}({model}) 경로로 배정했습니다.")
            };
            return Ok(json_no_store(200, &json!({
                "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": true,
                "target": pid, "providerId": pid, "billingMode": "byok",
                "estimatedCredits": num_json(cost), "serverCreditsCharged": 0,
                "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
                "monopolyCapTriggered": false, "fallbackUsed": is_fb, "recommendedModel": model,
                "attemptedOrder": attempted, "cachedAssetKey": Value::Null, "reasonKo": reason,
            })));
        }
        if cost > user_rem_cap && cost <= monthly_rem {
            monopoly_triggered = true;
            continue;
        }
        if cost <= eff_budget {
            let reason = if is_fb {
                format!("1순위 공급자 한도·장애로 서버 월 기본 크레딧({}cr)을 사용해 {pid}로 대체했습니다.", num_json(cost))
            } else {
                format!("서버 월 기본 크레딧({}cr, 1인 5% 독점 방지 캡 이내)으로 {pid}({model}) 경로에 배정했습니다.", num_json(cost))
            };
            return Ok(json_no_store(200, &json!({
                "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": true,
                "target": pid, "providerId": pid, "billingMode": "server-monthly-credit",
                "estimatedCredits": num_json(cost), "serverCreditsCharged": num_json(cost),
                "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
                "monopolyCapTriggered": false, "fallbackUsed": is_fb, "recommendedModel": model,
                "attemptedOrder": attempted, "cachedAssetKey": Value::Null, "reasonKo": reason,
            })));
        }
        if cost > user_rem_cap {
            monopoly_triggered = true;
        }
    }

    attempted.push("local-parametric");
    if local_avail {
        let reason = if monopoly_triggered {
            "1인 월 풀 5% 독점 방지 캡 또는 서버 잔액 한도에 도달해 0크레딧 로컬 파라메트릭 Blender로 안전 전환했습니다."
        } else {
            "클라우드 크레딧 잔액이 0원이거나 402 소진 상태여서 0크레딧 로컬 파라메트릭 Blender로 안전 전환했습니다."
        };
        return Ok(json_no_store(200, &json!({
            "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": true,
            "target": "local-parametric", "providerId": "local-parametric", "billingMode": "zero-cost-local",
            "estimatedCredits": 0, "serverCreditsCharged": 0,
            "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
            "monopolyCapTriggered": monopoly_triggered, "fallbackUsed": true, "recommendedModel": "blender-parametric",
            "attemptedOrder": attempted, "cachedAssetKey": Value::Null, "reasonKo": reason,
        })));
    }
    Ok(json_no_store(200, &json!({
        "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION, "intent": intent, "allowed": false,
        "target": "blocked", "providerId": Value::Null, "billingMode": "blocked",
        "estimatedCredits": 0, "serverCreditsCharged": 0,
        "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
        "monopolyCapTriggered": monopoly_triggered, "fallbackUsed": false, "recommendedModel": Value::Null,
        "recommendedCrossMcpPipelineId": intent_to_cross_mcp(intent),
        "attemptedOrder": attempted, "cachedAssetKey": Value::Null,
        "reasonKo": "가용 클라우드 크레딧·BYOK 키 및 로컬 파라메트릭 폴백 경로가 모두 없어 생성을 차단했습니다(Fail-Closed).",
    })))
}

fn handle_plan_cross_mcp(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if let Err(csrf) = require_auth_and_csrf(state, req, ctx)? {
        return Ok(csrf);
    }
    let body = parse_json_object(&req.body, "교차 MCP 2단계 파이프라인 계획 입력이 올바르지 않아요.")?;
    let providers = body
        .get("providers")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("교차 MCP 2단계 파이프라인 계획 입력이 올바르지 않아요."))?;
    let pipeline_id = body
        .get("pipelineId")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 교차 MCP 2단계 파이프라인입니다."))?;
    let def = find_cross_mcp_def(pipeline_id)
        .ok_or_else(|| ApiError::bad_request(&format!("지원하지 않는 교차 MCP 2단계 파이프라인입니다: {pipeline_id}")))?;
    let monthly_rem = req_nonneg_f64(&body, "monthlyBaseCreditsRemaining")?;
    let pool_total = req_nonneg_f64(&body, "monthlyPoolTotalCredits")?;
    let user_consumed = req_nonneg_f64(&body, "userMonthlyConsumedCredits")?;
    let share_ratio = parse_share_ratio(&body)?;
    let meshy = parse_cloud_provider(providers, "meshy")?;
    let tripo = parse_cloud_provider(providers, "tripo")?;
    let local_avail = providers
        .get("localParametric")
        .and_then(Value::as_object)
        .and_then(|o| o.get("available"))
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("교차 MCP 2단계 파이프라인 계획 입력이 올바르지 않아요."))?;
    let options = body.get("options").and_then(Value::as_object);
    let steps = resolve_cross_mcp_steps(def, options).map_err(ApiError::bad_request)?;
    let zero_count = steps.iter().filter(|s| s.zero_credit).count();
    let cap_limit = (pool_total * share_ratio).floor();
    let user_rem_cap = (cap_limit - user_consumed).max(0.0);
    let eff_budget = monthly_rem.min(user_rem_cap);

    if body.get("r2SemanticCacheHit").and_then(Value::as_bool).unwrap_or(false) {
        let cached_key = body.get("cachedAssetKey").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
        return Ok(json_no_store(200, &json!({
            "schemaVersion": CROSS_MCP_PIPELINE_SCHEMA_VERSION, "pipelineId": def.id, "titleKo": def.title_ko,
            "intent": def.intent, "allowed": true, "status": "cached", "billingMode": "zero-cost-cache",
            "steps": [], "zeroCreditStepsCount": zero_count, "totalEstimatedCredits": 0, "serverCreditsCharged": 0,
            "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
            "monopolyCapTriggered": false, "fallbackUsed": false, "cachedAssetKey": cached_key,
            "reasonKo": "R2 공용 시맨틱 캐시가 적중해 교차 MCP 2단계 호출 없이 0크레딧으로 즉시 제공합니다.",
        })));
    }

    let byok_meshy = body.get("byok").and_then(|b| b.get("meshy")).and_then(Value::as_bool).unwrap_or(false);
    let byok_tripo = body.get("byok").and_then(|b| b.get("tripo")).and_then(Value::as_bool).unwrap_or(false);
    let mut ready = true;
    let mut server_needed: u64 = 0;
    let mut total_est: u64 = 0;
    let mut any_byok = false;
    let mut any_server = false;
    let mut planned = Vec::with_capacity(steps.len());
    for step in &steps {
        let (pstate, has_byok) = if step.provider_id == TRIPO_3D_PROVIDER_ID {
            (&tripo, byok_tripo)
        } else {
            (&meshy, byok_meshy)
        };
        if !pstate.available || (!step.zero_credit && pstate.credits_exhausted) {
            ready = false;
            break;
        }
        total_est = total_est.saturating_add(step.estimated_credits);
        let (bmode, charged) = if step.zero_credit {
            ("zero-cost-local", 0)
        } else if has_byok {
            any_byok = true;
            ("byok", 0)
        } else {
            any_server = true;
            server_needed = server_needed.saturating_add(step.estimated_credits);
            ("server-monthly-credit", step.estimated_credits)
        };
        planned.push(json!({
            "stage": step.stage, "providerId": step.provider_id, "mcpTool": step.mcp_tool,
            "zeroCredit": step.zero_credit, "estimatedCredits": step.estimated_credits,
            "outputArtifact": step.output_artifact, "roleKo": step.role_ko,
            "billingMode": bmode, "serverCreditsCharged": charged,
        }));
    }

    let monopoly_triggered = ready && (server_needed as f64) > user_rem_cap;
    if ready && (server_needed as f64) <= eff_budget {
        let bmode = if any_server { "server-monthly-credit" } else if any_byok { "byok" } else { "zero-cost-local" };
        return Ok(json_no_store(200, &json!({
            "schemaVersion": CROSS_MCP_PIPELINE_SCHEMA_VERSION, "pipelineId": def.id, "titleKo": def.title_ko,
            "intent": def.intent, "allowed": true, "status": "planned", "billingMode": bmode,
            "steps": planned, "zeroCreditStepsCount": zero_count,
            "totalEstimatedCredits": total_est, "serverCreditsCharged": server_needed,
            "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
            "monopolyCapTriggered": false, "fallbackUsed": false, "cachedAssetKey": Value::Null,
            "reasonKo": format!("{} 2단계 교차 MCP 경로를 확정했습니다(0크레딧 단계 {}건 포함, 서버 차감 {}cr).", def.title_ko, zero_count, server_needed),
        })));
    }

    if local_avail {
        let reason = if monopoly_triggered {
            "교차 MCP 2단계 파이프라인이 1인 5% 독점 방지 캡을 초과해 0크레딧 로컬 파라메트릭 Blender로 전환했습니다."
        } else {
            "클라우드 공급자 미가용·402 소진 또는 잔액 부족으로 0크레딧 로컬 파라메트릭 Blender로 전환했습니다."
        };
        return Ok(json_no_store(200, &json!({
            "schemaVersion": CROSS_MCP_PIPELINE_SCHEMA_VERSION, "pipelineId": def.id, "titleKo": def.title_ko,
            "intent": def.intent, "allowed": true, "status": "fallback-local", "billingMode": "zero-cost-local",
            "steps": [], "zeroCreditStepsCount": zero_count, "totalEstimatedCredits": 0, "serverCreditsCharged": 0,
            "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
            "monopolyCapTriggered": monopoly_triggered, "fallbackUsed": true, "cachedAssetKey": Value::Null,
            "reasonKo": reason,
        })));
    }
    Ok(json_no_store(200, &json!({
        "schemaVersion": CROSS_MCP_PIPELINE_SCHEMA_VERSION, "pipelineId": def.id, "titleKo": def.title_ko,
        "intent": def.intent, "allowed": false, "status": "blocked", "billingMode": "blocked",
        "steps": [], "zeroCreditStepsCount": zero_count, "totalEstimatedCredits": 0, "serverCreditsCharged": 0,
        "monopolyCapLimitCredits": num_json(cap_limit), "userRemainingUnderMonopolyCap": num_json(user_rem_cap),
        "monopolyCapTriggered": monopoly_triggered, "fallbackUsed": false, "cachedAssetKey": Value::Null,
        "reasonKo": "교차 MCP 2단계 파이프라인의 클라우드 조건과 로컬 폴백 경로를 모두 충족하지 못해 차단했습니다(Fail-Closed).",
    })))
}
