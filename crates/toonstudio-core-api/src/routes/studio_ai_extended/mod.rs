#![forbid(unsafe_code)]
//! 스튜디오 AI 확장 도메인 순수 Rust 핸들러 (추론 비활성 계약, 월간 활동 크레딧, 캐스케이드, 보조, 코믹 디렉터, 모션 BYOK, 3D 브로커, 4단계 작화).

mod cascade_and_cost;
mod comic_director;
mod creative_assist;
mod inference_disabled;
mod layered_stage;
mod monthly_credits;
mod motion_byok;
mod motion_byok_artifacts;
mod motion_byok_contracts;
mod motion_byok_media;
mod pg17_comic_director;
pub(in crate::routes) mod pg17_common;
pub(in crate::routes) mod pg17_core;
mod pg17_layered_stage;
mod pg17_monthly_credits;
mod pg17_three_d_jobs;
mod three_d_broker;
mod three_d_broker_catalog;
mod three_d_input;
mod three_d_model_views;
mod three_d_jobs;
mod three_d_jobs_ledger;
mod three_d_providers;
mod three_d_providers_http;
mod three_d_providers_rodin_varco;
mod three_d_providers_tripo;
mod three_d_rights_bom;
mod three_d_storage;

pub use motion_byok_artifacts::MotionArtifactRuntime;
pub use three_d_storage::ThreeDArtifactRuntime;

#[cfg(test)]
mod tests_audit_regressions;
#[cfg(test)]
mod tests_extended;
#[cfg(test)]
mod tests_final_three;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::sync::Mutex;

use super::domain_store::Ledger;
use super::domain_users::Actor;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, utc_day_key};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const MAX_COST_RECORDS: usize = 10_000;
pub(super) const COST_DISCLAIMER: &str =
    "표시 금액은 추정치이며 실제 청구·결제 금액이 아니에요.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CostLedgerRecord {
    pub call_id: String,
    pub provider: String,
    pub model: String,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub estimated_cost_amount: f64,
    pub estimated_cost_currency: String,
    pub estimate_basis: String,
    pub is_estimate: bool,
    pub day_key: String,
    pub occurred_at: String,
}

impl CostLedgerRecord {
    fn valid(&self) -> bool {
        !self.call_id.is_empty()
            && self.call_id.len() <= 160
            && !self.provider.is_empty()
            && self.provider.len() <= 80
            && !self.model.is_empty()
            && self.model.len() <= 160
            && self.estimated_cost_amount.is_finite()
            && self.estimated_cost_amount >= 0.0
            && !self.estimated_cost_currency.is_empty()
            && self.estimated_cost_currency.len() <= 8
            && !self.estimate_basis.is_empty()
            && self.estimate_basis.len() <= 240
            && self.is_estimate
            && self.day_key.len() == 10
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioAiLedger {
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub monthly_credits: monthly_credits::MonthlyCreditsLedger,
    #[serde(default)]
    pub cost_records: Vec<CostLedgerRecord>,
    #[serde(default)]
    pub lora_guard: creative_assist::LoraGuardLedger,
    #[serde(default)]
    pub comic_director: comic_director::ComicDirectorLedger,
    #[serde(default)]
    pub layered_stage: layered_stage::LayeredStageLedger,
    #[serde(default)]
    pub three_d_jobs: three_d_jobs::ThreeDJobsLedger,
}

impl Ledger for StudioAiLedger {
    const NAME: &'static str = "studio_ai_extended";

    fn valid(&self) -> bool {
        self.cost_records.len() <= MAX_COST_RECORDS
            && self.cost_records.iter().all(CostLedgerRecord::valid)
            && self.monthly_credits.valid()
            && self.lora_guard.valid()
            && self.comic_director.valid()
            && self.layered_stage.valid()
            && self.three_d_jobs.valid()
    }
}

pub fn matches_public_stateless_route(req: &HttpRequest) -> bool {
    inference_disabled::matches_public_stateless_route(req)
        || creative_assist::matches_public_stateless_route(req)
        || motion_byok::matches_public_stateless_route(req)
        || three_d_broker::matches_public_stateless_route(req)
}

pub fn handle_public_stateless(req: &HttpRequest) -> Option<HttpResponse> {
    inference_disabled::handle_public_stateless(req)
        .or_else(|| creative_assist::handle_public_stateless(req))
        .or_else(|| motion_byok::handle_public_stateless(req))
        .or_else(|| three_d_broker::handle_public_stateless(req))
}

pub fn matches_standalone_path(path: &str) -> bool {
    inference_disabled::matches_path(path)
        || monthly_credits::matches_path(path)
        || cascade_and_cost::matches_path(path)
        || creative_assist::matches_path(path)
        || comic_director::matches_path(path)
        || motion_byok::matches_path(path)
        || three_d_broker::matches_path(path)
        || layered_stage::matches_path(path)
}

pub fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = inference_disabled::handle(req, Some(ctx)) {
        return Ok(Some(res));
    }
    if let Some(res) = monthly_credits::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = cascade_and_cost::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = creative_assist::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = comic_director::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = motion_byok::handle(state, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = three_d_broker::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    if let Some(res) = layered_stage::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    Ok(None)
}

pub(super) fn json_no_store(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

pub(super) fn parse_json_object(body: &[u8], msg: &str) -> Result<Map<String, Value>, ApiError> {
    let parsed: Value = serde_json::from_slice(body).map_err(|_| ApiError::bad_request(msg))?;
    match parsed {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request(msg)),
    }
}

pub(super) fn parse_optional_json_object(
    body: &[u8],
    msg: &str,
) -> Result<Map<String, Value>, ApiError> {
    if body.is_empty() || body.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(Map::new());
    }
    parse_json_object(body, msg)
}

pub(super) fn require_session_user_id<'a>(
    ctx: &'a RequestContext,
    code: Option<&str>,
    msg: &str,
) -> Result<&'a str, ApiError> {
    let user_id = ctx
        .auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|s| !s.is_empty());
    user_id.ok_or_else(|| ApiError::unauthorized(code, msg))
}

pub(super) fn require_admin_actor(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<Actor, ApiError> {
    if ctx.auth_user.is_none() {
        return Err(ApiError::unauthorized(
            Some("ADMIN_AUTH_REQUIRED"),
            "관리자 인증이 필요해요.",
        ));
    }
    let actor = state.domain_actor(ctx)?.ok_or_else(|| {
        ApiError::unauthorized(
            Some("ADMIN_AUTH_REQUIRED"),
            "유효한 관리자 로그인이 필요해요.",
        )
    })?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(actor)
}

pub(super) fn is_staff_actor(state: &CoreState, ctx: &RequestContext) -> bool {
    if ctx.auth_user.is_none() {
        return false;
    }
    state
        .domain_actor(ctx)
        .ok()
        .flatten()
        .is_some_and(|a| a.staff())
}

pub(super) fn is_safe_token(raw: &str, min_len: usize, max_len: usize, allow_slash: bool) -> bool {
    let len = raw.len();
    if len < min_len || len > max_len {
        return false;
    }
    raw.bytes().all(|b| {
        b.is_ascii_alphanumeric()
            || matches!(b, b'_' | b'.' | b':' | b'-')
            || (allow_slash && b == b'/')
    })
}

pub(super) fn is_safe_identifier(raw: &str, max_len: usize) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > max_len || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

pub(super) fn record_zero_cost_audit(
    ledger: &mut StudioAiLedger,
    call_id: String,
    provider: &str,
    model: &str,
    tokens: (Option<u64>, Option<u64>),
    estimate_basis: &str,
    now_ms: u64,
) {
    let (prompt_tokens, completion_tokens) = tokens;
    if ledger.cost_records.len() >= MAX_COST_RECORDS {
        return;
    }
    let total_tokens = match (prompt_tokens, completion_tokens) {
        (Some(p), Some(c)) => p.checked_add(c),
        (Some(p), None) => Some(p),
        (None, Some(c)) => Some(c),
        (None, None) => None,
    };
    ledger.cost_records.push(CostLedgerRecord {
        call_id: call_id.chars().take(160).collect(),
        provider: provider.chars().take(80).collect(),
        model: model.chars().take(160).collect(),
        prompt_tokens,
        completion_tokens,
        total_tokens,
        estimated_cost_amount: 0.0,
        estimated_cost_currency: "USD".to_string(),
        estimate_basis: estimate_basis.chars().take(240).collect(),
        is_estimate: true,
        day_key: utc_day_key(now_ms),
        occurred_at: format_iso8601_utc(now_ms),
    });
    ledger.revision = ledger.revision.saturating_add(1);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, HttpMethod, ResponseBody};
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use serde_json::json;
    use std::collections::BTreeSet;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: Option<Value>) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        let bytes = body.map(|v| Bytes::from(serde_json::to_vec(&v).unwrap())).unwrap_or_default();
        HttpRequest {
            method,
            raw_target: target.to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: headers.into_iter().map(|(k, v)| (k.to_ascii_lowercase(), v.to_string())).collect(),
            body: bytes,
        }
    }

    fn make_ctx(user_id: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req_test".into(),
            auth_user: user_id.map(|uid| VerifiedSession {
                user_id: uid.to_string(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn body_json(res: &HttpResponse) -> Value {
        match &res.body {
            ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
            _ => Value::Null,
        }
    }

    fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }

    fn err_status(res: Result<Option<HttpResponse>, ApiError>) -> u16 {
        res.err().expect("expected ApiError").status
    }

    fn make_state() -> CoreState {
        let storage = Arc::new(InMemoryStorage::new());
        for (id, role) in [("u1", "user"), ("u2", "user"), ("adm", "admin")] {
            let _ = storage.create_user(UserRecord {
                id: id.into(), email: format!("{id}@example.com"), name: Some(id.into()),
                image: None, avatar: String::new(), role: role.into(), password_hash: None,
                email_verified_at: Some("2026-01-01T00:00:00Z".into()), status: "active".into(),
                session_version: 1, linked_providers: BTreeSet::new(),
                created_at: "2026-01-01T00:00:00Z".into(), bio: None,
                creator_role_profile: None, region_settings: None, deleted_at: None,
            });
        }
        let cfg = ServerConfig::from_env_map(|_| None).expect("default config");
        CoreState::with_storage(cfg, storage, "in-memory-test")
    }

    #[test]
    fn path_matching_excludes_unmigrated_and_studio_ai_routes() {
        assert!(!matches_standalone_path("/api/studio-ai/layered-stage"));
        assert!(!matches_standalone_path("/api/studio-ai/chat"));
        assert!(!matches_standalone_path("/api/studio-ai/status"));
        assert!(!matches_standalone_path("/api/studio/ai/monthly-credits/status"));
        assert!(matches_standalone_path("/api/studio-ai/inference/status"));
        assert!(matches_standalone_path("/api/studio-ai/media/jobs/abc/cancel"));
        assert!(matches_standalone_path("/api/studio/ai/monthly-credits/activity-reward"));
        assert!(matches_standalone_path("/api/studio-ai/credit-cascade/plan"));
        assert!(matches_standalone_path("/api/studio/ai/modes"));
        assert!(matches_standalone_path("/api/studio-ai/comic-director/sessions/s1/approve"));
    }

    #[test]
    fn public_stateless_cache_and_modes_contract() {
        let anon_modes = make_req(HttpMethod::Get, "/api/studio/ai/modes", vec![], None);
        assert!(matches_public_stateless_route(&anon_modes));
        let res = handle_public_stateless(&anon_modes).unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(header_val(&res, "cache-control"), Some("public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400"));
        assert_eq!(header_val(&res, "vary"), Some("Authorization, Cookie, X-User-Id"));
        assert_eq!(body_json(&res)["totalModes"], 14);

        let authed_status = make_req(HttpMethod::Get, "/api/studio-ai/openai-assist/status", vec![("authorization", "Bearer x")], None);
        assert!(!matches_public_stateless_route(&authed_status));
        let state = make_state();
        let res2 = handle(&state, &state.studio_ai_ledger, &authed_status, &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(header_val(&res2, "cache-control"), Some("private, no-store, max-age=0"));
        assert_eq!(header_val(&res2, "vary"), Some("Authorization, Cookie, X-User-Id"));
    }

    #[test]
    fn inference_disabled_monthly_credits_cascade_assist_and_comic_director_flow() {
        let state = make_state();
        // 1. Inference disabled
        let inf_st = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Get, "/api/studio-ai/inference/status", vec![], None), &make_ctx(None)).unwrap().unwrap();
        assert_eq!(inf_st.status, 200);
        assert_eq!(body_json(&inf_st)["enabled"], false);
        assert_eq!(body_json(&inf_st)["directBrowserConnection"], true);
        let inf = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/inference/jobs", vec![], Some(json!({}))), &make_ctx(None)).unwrap().unwrap();
        assert_eq!(inf.status, 503);
        assert_eq!(body_json(&inf)["code"], "PERSONAL_CREATOR_RUNTIME_REQUIRED");

        // 2. Monthly credits idempotency & negative rejection
        let rew_req = make_req(HttpMethod::Post, "/api/studio/ai/monthly-credits/activity-reward", vec![], Some(json!({ "activityType": "post", "idempotencyKey": "k-1" })));
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &rew_req, &make_ctx(None))), 401);
        let r1 = handle(&state, &state.studio_ai_ledger, &rew_req, &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(body_json(&r1)["grantedCredits"], 15);
        assert_eq!(body_json(&r1)["duplicate"], false);
        let r2 = handle(&state, &state.studio_ai_ledger, &rew_req, &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(body_json(&r2)["grantedCredits"], 0);
        assert_eq!(body_json(&r2)["duplicate"], true);
        let bad_gpu = make_req(HttpMethod::Post, "/api/studio/ai/monthly-credits/check-gpu-budget", vec![], Some(json!({ "estimatedCostKrw": -10 })));
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &bad_gpu, &make_ctx(Some("u1")))), 400);
        let ok_gpu = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio/ai/monthly-credits/check-gpu-budget", vec![], Some(json!({ "estimatedCostKrw": 100 }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(body_json(&ok_gpu)["allowed"], true);
        assert_eq!(body_json(&ok_gpu)["zeroOperatorBilling"], true);

        // 3. Cascade & Admin cost ledger
        let bad_burn = make_req(HttpMethod::Post, "/api/studio-ai/credit-cascade/burn-rate-plan", vec![], Some(json!({ "buckets": [{ "serviceId": "s1", "resetPolicy": "daily-free", "totalUsdOrUnits": -1, "usedUsdOrUnits": 0, "daysRemainingInCycle": 1 }] })));
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &bad_burn, &make_ctx(None))), 400);
        let cost_req = make_req(HttpMethod::Get, "/api/studio-ai/admin/cost-ledger", vec![], None);
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &cost_req, &make_ctx(None))), 401);
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &cost_req, &make_ctx(Some("u1")))), 403);
        let msg_req = make_req(HttpMethod::Post, "/api/studio-ai/messages", vec![], Some(json!({ "max_tokens": 128, "messages": [{ "role": "user", "content": "첫 컷 연출 조언" }] })));
        let msg_res = handle(&state, &state.studio_ai_ledger, &msg_req, &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(msg_res.status, 200);
        assert_eq!(body_json(&msg_res)["message"]["type"], "message");
        let img_res = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/images", vec![], Some(json!({ "prompt": "해질녘 옥상" }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(img_res.status, 503);
        assert_eq!(body_json(&img_res)["code"], "PERSONAL_CREATOR_RUNTIME_REQUIRED");
        let adm_cost = handle(&state, &state.studio_ai_ledger, &cost_req, &make_ctx(Some("adm"))).unwrap().unwrap();
        assert_eq!(adm_cost.status, 200);
        assert_eq!(body_json(&adm_cost)["calls"], 2);

        // 4. Comic Director CRUD + owner isolation + jobs/events/artifacts/visual-bible/approve
        let create = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/comic-director/sessions", vec![], Some(json!({ "title": "1화 콘티" }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(create.status, 201);
        let sid = body_json(&create)["id"].as_str().unwrap().to_string();
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Get, &format!("/api/studio-ai/comic-director/sessions/{sid}"), vec![], None), &make_ctx(Some("u2")))), 403);
        let adm_read = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Get, &format!("/api/studio-ai/comic-director/sessions/{sid}"), vec![], None), &make_ctx(Some("adm"))).unwrap().unwrap();
        assert_eq!(adm_read.status, 200);
        let vb = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Put, &format!("/api/studio-ai/comic-director/sessions/{sid}/visual-bible"), vec![], Some(json!({ "payload": { "palette": "warm" } }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(vb.status, 200);
        let job = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, &format!("/api/studio-ai/comic-director/sessions/{sid}/jobs"), vec![], Some(json!({ "kind": "generation" }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(job.status, 201);
        let jid = body_json(&job)["id"].as_str().unwrap().to_string();
        let evs = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Get, &format!("/api/studio-ai/comic-director/sessions/{sid}/jobs/{jid}/events"), vec![], None), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(body_json(&evs).as_array().unwrap().len(), 1);
        let art = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, &format!("/api/studio-ai/comic-director/sessions/{sid}/artifacts"), vec![], Some(json!({ "kind": "candidate" }))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(art.status, 201);
        let app = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, &format!("/api/studio-ai/comic-director/sessions/{sid}/approve"), vec![], Some(json!({}))), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(app.status, 200);
        let del = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Delete, &format!("/api/studio-ai/comic-director/sessions/{sid}"), vec![], None), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(del.status, 200);
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Get, &format!("/api/studio-ai/comic-director/sessions/{sid}"), vec![], None), &make_ctx(Some("u1")))), 404);
        assert!(state.studio_ai_ledger.lock().unwrap().valid());
    }

    #[test]
    fn m4_lora_counter_pruning_fail_closed_and_fifo_idempotency_eviction() {
        use crate::crypto::{unix_timestamp_ms, utc_day_key};
        use creative_assist::LoraIdempotencyReceipt;
        let state = make_state();
        let today = utc_day_key(unix_timestamp_ms());
        let elig_req = |key: &str| {
            make_req(
                HttpMethod::Post,
                "/api/studio/ai/lora-eligibility",
                vec![],
                Some(json!({
                    "workloadKind": "standard_gpu_queue",
                    "idempotencyKey": key,
                    "estimatedCostUsdCents": 1,
                    "estimatedCostKrw": 10
                })),
            )
        };
        // 1. Stale date entries (< today) are pruned before cap check
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            for i in 0..4_096 {
                g.lora_guard.user_daily_standard_counts.insert(format!("old-{i}:2020-01-01"), 1);
            }
        }
        let r_pruned = handle(&state, &state.studio_ai_ledger, &elig_req("lora-idem-pruned-1"), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(r_pruned.status, 202);
        assert_eq!(state.studio_ai_ledger.lock().unwrap().lora_guard.user_daily_standard_counts.len(), 1);

        // 2. If still >= MAX_LORA_DAILY_COUNTERS for TODAY, fail closed with 503 (never grant unlimited free quota)
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.lora_guard.user_daily_standard_counts.clear();
            for i in 0..4_096 {
                g.lora_guard.user_daily_standard_counts.insert(format!("busy-{i}:{today}"), 1);
            }
        }
        let r_full = handle(&state, &state.studio_ai_ledger, &elig_req("lora-idem-full-1"), &make_ctx(Some("u2"))).unwrap().unwrap();
        assert_eq!(r_full.status, 503);
        assert_eq!(body_json(&r_full)["code"], "LORA_DAILY_COUNTER_LEDGER_FULL");
        assert!(!state.studio_ai_ledger.lock().unwrap().lora_guard.user_daily_standard_counts.contains_key(&format!("u2:{today}")));

        // 3. True FIFO eviction of idempotency_cache via idempotency_order (oldest evicted, not alphabetically first)
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.lora_guard.user_daily_standard_counts.clear();
            g.lora_guard.idempotency_cache.clear();
            g.lora_guard.idempotency_order.clear();
            let oldest = "zzz-oldest::key-0001".to_string();
            let newer_alpha_first = "aaa-newer::key-0002".to_string();
            for k in [&oldest, &newer_alpha_first] {
                g.lora_guard.idempotency_cache.insert(k.clone(), LoraIdempotencyReceipt { fingerprint: "fp".into(), receipt: json!({"ok": true}) });
                g.lora_guard.idempotency_order.push_back(k.clone());
            }
            for i in 2..2_048 {
                let k = format!("mid-{i:04}::key-0000");
                g.lora_guard.idempotency_cache.insert(k.clone(), LoraIdempotencyReceipt { fingerprint: "fp".into(), receipt: json!({"ok": true}) });
                g.lora_guard.idempotency_order.push_back(k);
            }
            assert!(g.valid());
        }
        let r_fifo = handle(&state, &state.studio_ai_ledger, &elig_req("lora-idem-fifo-new"), &make_ctx(Some("u2"))).unwrap().unwrap();
        assert_eq!(r_fifo.status, 202);
        let g = state.studio_ai_ledger.lock().unwrap();
        assert!(!g.lora_guard.idempotency_cache.contains_key("zzz-oldest::key-0001"), "oldest key must be evicted first");
        assert!(g.lora_guard.idempotency_cache.contains_key("aaa-newer::key-0002"), "alphabetically-first newer key must survive");
        assert!(g.valid());
    }

    #[test]
    fn m5_monthly_credits_user_days_reward_log_and_pool_months_fail_closed() {
        use crate::crypto::{unix_timestamp_ms, utc_day_key, utc_month_key};
        use monthly_credits::{ActivityRewardEvent, DailyUserActivity};
        let state = make_state();
        let now = unix_timestamp_ms();
        let (month, day) = (utc_month_key(now), utc_day_key(now));
        let rew_req = |key: &str| {
            make_req(
                HttpMethod::Post,
                "/api/studio/ai/monthly-credits/activity-reward",
                vec![],
                Some(json!({ "action": "post", "referenceId": key, "idempotencyKey": key })),
            )
        };
        // 1. user_days enforces daily cap even if reward_events has no matching entries, and prunes stale days
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.monthly_credits.user_days.insert("stale-user::2020-01-01".into(), DailyUserActivity { earned_credits: 50, action_counts: Default::default() });
            g.monthly_credits.user_days.insert(format!("u1::{day}"), DailyUserActivity { earned_credits: 100, action_counts: Default::default() });
        }
        let capped = handle(&state, &state.studio_ai_ledger, &rew_req("ref-capped-1"), &make_ctx(Some("u1"))).unwrap().unwrap();
        assert_eq!(body_json(&capped)["granted"], false);
        assert_eq!(body_json(&capped)["reasonCode"], "DAILY_ACTIVITY_CREDIT_CAP_REACHED");
        let ok_u2 = handle(&state, &state.studio_ai_ledger, &rew_req("ref-u2-1"), &make_ctx(Some("u2"))).unwrap().unwrap();
        assert_eq!(body_json(&ok_u2)["granted"], true);
        assert!(!state.studio_ai_ledger.lock().unwrap().monthly_credits.user_days.contains_key("stale-user::2020-01-01"));

        // 2. reward_events prunes previous-month events first; if still full with active-month events, fails closed 503
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.monthly_credits.reward_events.clear();
            for i in 0..8_192 {
                g.monthly_credits.reward_events.push(ActivityRewardEvent {
                    user_id: "u1".into(), utc_month: "2020-01".into(), utc_day: "2020-01-01".into(),
                    action: "post".into(), reference_id: format!("old-{i}"), idempotency_key: format!("old-{i}"), credits_awarded: 1,
                });
            }
        }
        let pruned_ev = handle(&state, &state.studio_ai_ledger, &rew_req("ref-u2-after-prune"), &make_ctx(Some("u2"))).unwrap().unwrap();
        assert_eq!(pruned_ev.status, 200);
        assert_eq!(body_json(&pruned_ev)["granted"], true);
        assert_eq!(state.studio_ai_ledger.lock().unwrap().monthly_credits.reward_events.len(), 1);
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.monthly_credits.reward_events.clear();
            for i in 0..8_192 {
                g.monthly_credits.reward_events.push(ActivityRewardEvent {
                    user_id: "other".into(), utc_month: month.clone(), utc_day: day.clone(),
                    action: "post".into(), reference_id: format!("cur-{i}"), idempotency_key: format!("cur-{i}"), credits_awarded: 1,
                });
            }
        }
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &rew_req("ref-u2-full"), &make_ctx(Some("u2")))), 503);
        assert_eq!(state.studio_ai_ledger.lock().unwrap().monthly_credits.reward_events.len(), 8_192);

        // 3. pool_months prunes oldest < utc_month; if still full (>= MAX_POOL_MONTHS), fails closed 503
        let gpu_consume = make_req(HttpMethod::Post, "/api/studio/ai/monthly-credits/check-gpu-budget", vec![], Some(json!({ "requestedUnits": 10, "consume": true })));
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.monthly_credits.pool_months.clear();
            for yr in 2010..2020 {
                for mo in 1..=12 {
                    g.monthly_credits.pool_months.insert(format!("{yr:04}-{mo:02}"), 5);
                }
            }
        }
        let gpu_ok = handle(&state, &state.studio_ai_ledger, &gpu_consume, &make_ctx(Some("u2"))).unwrap().unwrap();
        assert_eq!(gpu_ok.status, 200);
        assert_eq!(body_json(&gpu_ok)["consumed"], true);
        assert_eq!(state.studio_ai_ledger.lock().unwrap().monthly_credits.pool_months.get(&month), Some(&10));
        {
            let mut g = state.studio_ai_ledger.lock().unwrap();
            g.monthly_credits.pool_months.clear();
            for yr in 2040..2050 {
                for mo in 1..=12 {
                    g.monthly_credits.pool_months.insert(format!("{yr:04}-{mo:02}"), 5);
                }
            }
        }
        assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &gpu_consume, &make_ctx(Some("u2")))), 503);
        assert!(state.studio_ai_ledger.lock().unwrap().valid());
    }

    #[test]
    fn m6_comic_director_job_patch_progress_and_lease_and_l1_depth_inf_and_ctx_cache() {
        let state = make_state();
        let u1 = make_ctx(Some("u1"));
        // M6: PATCH /jobs/:jid progressDone <= progressTotal & strict leaseMs validation
        let sess = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/comic-director/sessions", vec![], Some(json!({ "title": "M6" }))), &u1).unwrap().unwrap();
        let sid = body_json(&sess)["id"].as_str().unwrap().to_string();
        let job = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, &format!("/api/studio-ai/comic-director/sessions/{sid}/jobs"), vec![], Some(json!({ "kind": "generation", "progressTotal": 5 }))), &u1).unwrap().unwrap();
        let jid = body_json(&job)["id"].as_str().unwrap().to_string();
        let orig_lease = body_json(&job)["leaseExpiresAt"].as_str().unwrap().to_string();
        let jpath = format!("/api/studio-ai/comic-director/sessions/{sid}/jobs/{jid}");
        // Only progressDone > existing progressTotal -> 409
        let e1 = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "progressDone": 6 }))), &u1).err().unwrap();
        assert_eq!(e1.status, 409);
        assert_eq!(e1.body["code"], "JOB_PROGRESS_INVALID");
        // Valid progressDone=4 (leaseMs omitted -> unchanged)
        let ok_p = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "progressDone": 4 }))), &u1).unwrap().unwrap();
        assert_eq!(body_json(&ok_p)["leaseExpiresAt"], orig_lease);
        // Only progressTotal < existing progressDone -> 409
        let e2 = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "progressTotal": 3 }))), &u1).err().unwrap();
        assert_eq!(e2.status, 409);
        assert_eq!(e2.body["code"], "JOB_PROGRESS_INVALID");
        // Invalid leaseMs types & out-of-range -> 400
        for bad_lease in [json!("abc"), json!(100), json!(300_001), json!(-5), json!(true)] {
            assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "leaseMs": bad_lease }))), &u1)), 400);
        }
        // Valid leaseMs -> updated; null -> cleared
        let upd_l = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "leaseMs": 60_000 }))), &u1).unwrap().unwrap();
        assert!(body_json(&upd_l)["leaseExpiresAt"].is_string());
        let clr_l = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Patch, &jpath, vec![], Some(json!({ "leaseMs": null }))), &u1).unwrap().unwrap();
        assert!(body_json(&clr_l)["leaseExpiresAt"].is_null());

        // L1-part: cascade_and_cost depth > 6 fail-closed & +infinity/inf/+inf/-inf rejection
        let mut deep = json!("ok");
        for _ in 0..8 { deep = json!([deep]); }
        let e_deep = handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/credit-cascade/plan", vec![], Some(json!({ "extra": deep }))), &make_ctx(None)).err().unwrap();
        assert_eq!(e_deep.status, 400);
        assert_eq!(e_deep.body["code"], "CREDIT_CASCADE_SECRET_REJECTED");
        for bad_num in ["+infinity", "inf", "+inf", "-inf", "NaN", "-Infinity"] {
            assert_eq!(err_status(handle(&state, &state.studio_ai_ledger, &make_req(HttpMethod::Post, "/api/studio-ai/credit-cascade/plan", vec![], Some(json!({ "label": bad_num }))), &make_ctx(None))), 400);
        }

        // L1-part: creative_assist never emits public Cache-Control when ctx.auth_user is Some even without auth headers
        for path in ["/api/studio/ai/modes", "/api/studio-ai/openai-assist/status"] {
            let no_hdr_req = make_req(HttpMethod::Get, path, vec![], None);
            let res_authed = handle(&state, &state.studio_ai_ledger, &no_hdr_req, &u1).unwrap().unwrap();
            assert_eq!(header_val(&res_authed, "cache-control"), Some("private, no-store, max-age=0"));
            let res_anon = handle(&state, &state.studio_ai_ledger, &no_hdr_req, &make_ctx(None)).unwrap().unwrap();
            assert!(header_val(&res_anon, "cache-control").unwrap().starts_with("public,"));
        }
    }
}
