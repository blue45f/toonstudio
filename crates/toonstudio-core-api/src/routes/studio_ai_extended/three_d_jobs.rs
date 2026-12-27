#![forbid(unsafe_code)]
//! 3D 생성 작업 5개 라우트(`/api/studio-ai/3d/jobs*`) 및 아티팩트 다운로드(`/api/studio-ai/3d/artifacts/:revisionId`).
//! WAL에는 메타데이터와 AES-256-GCM 봉인 식별자만 저장하며, 원시 GLB 바이트는 항상 WAL 외부에 보관한다.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::three_d_broker::require_auth_and_csrf;
use super::three_d_input::{require_provider_api_key, validate_create_input, validate_glb_v2};
pub use super::three_d_jobs_ledger::{
    StoredArtifactMetadata, ThreeDArtifactRevision, ThreeDJobRecord, ThreeDJobsLedger,
};
use super::three_d_jobs_ledger::{expire_overdue_jobs, STUDIO_3D_JOB_VERSION};
use super::three_d_providers::{
    cancel_at_provider, download_from_provider, poll_provider, provider_supports_cancellation,
    submit_to_provider,
};
use super::three_d_providers_http::{
    provider_error_to_http_response, redact_sensitive_message, ProviderDownloadResult, ProviderPollState,
};
use super::three_d_storage::{
    assert_off_wal_storage_ready, load_glb_off_wal, open_provider_identity, persist_glb_off_wal,
    seal_provider_identity, PendingImport,
};
use super::{json_no_store, StudioAiLedger};
use crate::crypto::{sha256_hex, unix_timestamp_ms, utc_day_key, utc_month_key};
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::security_middleware::{ApiError, RequestContext};

#[path = "three_d_job_import.rs"]
mod model_import;

pub(super) const MAX_LIST_RESULTS: usize = 500;
pub(super) const DEFAULT_DEADLINE_MS: u64 = 20 * 60_000;

pub(super) fn parse_env_budget(var_name: &str, fallback: u64, min: u64) -> u64 {
    std::env::var(var_name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|&v| v >= min)
        .unwrap_or(fallback)
}

pub(super) fn quota_exceeded(message: &str) -> ApiError {
    ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "code": "STUDIO_3D_QUOTA_EXCEEDED",
            "message": message,
        }),
    )
}

fn project_job_for_read(
    store: &ThreeDJobsLedger,
    job: &ThreeDJobRecord,
    now_ms: u64,
) -> ThreeDJobRecord {
    let mut out = job.clone();
    if job.should_expire(now_ms, store.pending_imports.get(&job.id)) {
        out.state = "expired".into();
        out.terminal_reason = Some("deadline-exceeded".into());
        out.updated_at_ms = out.updated_at_ms.max(out.deadline_at_ms);
    }
    out
}

pub(super) fn handle_list_jobs(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_list_jobs(state, req, ctx);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, true, |g| {
        let mut items: Vec<ThreeDJobRecord> = g
            .three_d_jobs
            .jobs
            .values()
            .filter(|j| j.user_id == user_id)
            .map(|j| project_job_for_read(&g.three_d_jobs, j, now_ms))
            .collect();
        items.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms).then_with(|| a.id.cmp(&b.id)));
        items.truncate(MAX_LIST_RESULTS);
        Ok(serde_json::to_value(items).unwrap_or_else(|_| json!([])))
    })?;
    Ok(json_no_store(200, &val))
}

pub(super) fn handle_get_job(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_get_job(state, req, ctx, job_id);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let clean_id = job_id.trim();
    if clean_id.is_empty() || clean_id.len() > 240 {
        return Err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요."));
    }
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, true, |g| {
        let job = g
            .three_d_jobs
            .jobs
            .get(clean_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if job.user_id != user_id {
            return Err(ApiError::forbidden("다른 사용자의 3D 생성 작업에 접근할 수 없어요."));
        }
        let projected = project_job_for_read(&g.three_d_jobs, job, now_ms);
        Ok(serde_json::to_value(projected).unwrap_or(Value::Null))
    })?;
    Ok(json_no_store(200, &val))
}

pub(super) fn handle_create_job(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_create_job(state, req, ctx);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let idem_key = req
        .single_header("idempotency-key")
        .map(str::trim)
        .unwrap_or("");
    if idem_key.is_empty() || idem_key.len() > 200 {
        return Err(ApiError::bad_request("3D 생성 작업 식별자가 필요해요."));
    }
    let provider_key = require_provider_api_key(req)?;
    let validated = validate_create_input(&req.body, user_id, idem_key, provider_key)?;
    assert_off_wal_storage_ready(state)?;

    let idem_hash = sha256_hex(format!("{user_id}\0{idem_key}").as_bytes());
    let now_ms = unix_timestamp_ms();
    let max_concurrent = parse_env_budget("STUDIO_3D_MAX_CONCURRENT_JOBS", 2, 1);
    let daily_budget = parse_env_budget("STUDIO_3D_DAILY_CREDIT_BUDGET", 20, 0);
    let monthly_budget = parse_env_budget("STUDIO_3D_MONTHLY_CREDIT_BUDGET", 200, 0);
    let today = utc_day_key(now_ms);
    let this_month = utc_month_key(now_ms);

    let reserve_val = run_ledger(state, ledger, false, |g| {
        if expire_overdue_jobs(&mut g.three_d_jobs, now_ms) {
            g.revision = g.revision.saturating_add(1);
        }
        model_import::finish_overdue_for_owner(g, user_id, now_ms)?;
        let store = &mut g.three_d_jobs;
        if let Some(existing) = store
            .jobs
            .values()
            .find(|j| j.user_id == user_id && j.idempotency_key_hash == idem_hash)
        {
            if existing.request_hash != validated.request_hash {
                return Err(ApiError::conflict(
                    "STUDIO_3D_IDEMPOTENCY_CONFLICT",
                    "idempotency key was reused for a different 3D request.",
                    None,
                ));
            }
            return Ok(json!({ "duplicate": true, "record": existing }));
        }
        let mut concurrent: u64 = 0;
        let mut daily: u64 = 0;
        let mut monthly: u64 = 0;
        for j in store.jobs.values().filter(|j| j.user_id == user_id) {
            if !j.is_terminal() {
                concurrent = concurrent.saturating_add(1);
            }
            let credits = j.actual_credits.unwrap_or(j.estimated_credits);
            if utc_day_key(j.created_at_ms) == today {
                daily = daily.saturating_add(credits);
            }
            if utc_month_key(j.created_at_ms) == this_month {
                monthly = monthly.saturating_add(credits);
            }
        }
        if concurrent >= max_concurrent {
            return Err(quota_exceeded("3D generation concurrency limit reached."));
        }
        if daily.saturating_add(validated.estimated_credits) > daily_budget {
            return Err(quota_exceeded("daily 3D generation credit budget exceeded."));
        }
        if monthly.saturating_add(validated.estimated_credits) > monthly_budget {
            return Err(quota_exceeded("monthly 3D generation credit budget exceeded."));
        }
        if !store.evict_oldest_terminal_if_full() {
            return Err(ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "code": "STUDIO_3D_LEDGER_FULL",
                    "message": "3D 생성 작업 대기열이 가득 찼어요. 진행 중인 작업이 끝난 뒤 다시 시도해 주세요.",
                }),
            ));
        }
        let id_digest = sha256_hex(
            format!("{user_id}\0{idem_hash}\0{}", validated.request_hash).as_bytes(),
        );
        let job_id = format!("3djob_{}", &id_digest[..24]);
        let record = ThreeDJobRecord {
            version: STUDIO_3D_JOB_VERSION,
            id: job_id.clone(),
            user_id: user_id.to_string(),
            idempotency_key_hash: idem_hash,
            request_hash: validated.request_hash.clone(),
            request: validated.summary.clone(),
            state: "uploading".to_string(),
            generation: 1,
            provider_subscription_key_hash: None,
            provider_task_id: None,
            provider_request_id_hash: None,
            estimated_credits: validated.estimated_credits,
            actual_credits: None,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            deadline_at_ms: now_ms.saturating_add(DEFAULT_DEADLINE_MS),
            cancellation_requested_at_ms: None,
            terminal_reason: None,
            artifact_revision: None,
        };
        store.jobs.insert(job_id.clone(), record.clone());
        store.order.push_back(job_id);
        g.revision = g.revision.saturating_add(1);
        Ok(json!({ "duplicate": false, "record": record }))
    })?;

    if reserve_val.get("duplicate") == Some(&Value::Bool(true)) {
        return Ok(json_no_store(202, &reserve_val["record"]));
    }
    let job_id = reserve_val["record"]["id"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    let expected_gen = reserve_val["record"]["generation"].as_u64().unwrap_or(1);

    // 외부 공급자 제출은 원장 뮤텍스 밖에서 수행한다.
    let submission = match submit_to_provider(state, validated.provider_id, provider_key, &validated) {
        Ok(sub) => sub,
        Err(err) => {
            let safe_reason = redact_sensitive_message(&err.message, provider_key);
            let _ = run_ledger(state, ledger, false, |g| {
                if let Some(j) = g.three_d_jobs.jobs.get_mut(&job_id) {
                    if j.generation == expected_gen && !j.is_terminal() {
                        j.state = "failed".into();
                        // 생성 접수 전에 공급자가 명시적으로 거부한 요청은 앱 예산을 사용하지 않는다.
                        if validated.provider_id == super::three_d_input::VARCO_3D_PROVIDER_ID
                            && matches!(err.response_status, Some(400..=403 | 429))
                        {
                            j.actual_credits = Some(0);
                        }
                        j.generation = j.generation.saturating_add(1);
                        j.updated_at_ms = unix_timestamp_ms();
                        j.terminal_reason = Some(safe_reason.clone());
                        g.three_d_jobs.sealed_identities.remove(&job_id);
                        g.revision = g.revision.saturating_add(1);
                    }
                }
                Ok(Value::Null)
            });
            return Ok(provider_error_to_http_response(&err));
        }
    };

    let sealed = seal_provider_identity(state, &job_id, &submission.identity)?;
    let sub_key_hash = sha256_hex(submission.identity.subscription_key.as_bytes());
    let req_id_hash = submission
        .provider_request_id
        .as_deref()
        .map(|s| sha256_hex(s.as_bytes()));
    let task_id = submission.identity.task_uuid.clone();

    let final_val = run_ledger(state, ledger, false, |g| {
        let j = g
            .three_d_jobs
            .jobs
            .get_mut(&job_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if j.generation != expected_gen || j.is_terminal() {
            return Ok(serde_json::to_value(&*j).unwrap_or(Value::Null));
        }
        j.provider_subscription_key_hash = Some(sub_key_hash);
        j.provider_task_id = Some(task_id);
        j.provider_request_id_hash = req_id_hash;
        j.state = "generating-geometry".into();
        j.generation = j.generation.saturating_add(2);
        j.updated_at_ms = unix_timestamp_ms();
        let val = serde_json::to_value(&*j).unwrap_or(Value::Null);
        g.three_d_jobs.sealed_identities.insert(job_id.clone(), sealed);
        g.revision = g.revision.saturating_add(1);
        Ok(val)
    })?;
    Ok(json_no_store(202, &final_val))
}

pub(super) fn handle_advance_job(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_advance_job(state, req, ctx, job_id);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let provider_key = require_provider_api_key(req)?;
    let clean_id = job_id.trim();
    let now_ms = unix_timestamp_ms();

    let snap = run_ledger(state, ledger, false, |g| {
        if expire_overdue_jobs(&mut g.three_d_jobs, now_ms) {
            g.revision = g.revision.saturating_add(1);
        }
        let job = g
            .three_d_jobs
            .jobs
            .get(clean_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if job.user_id != user_id {
            return Err(ApiError::forbidden("다른 사용자의 3D 생성 작업에 접근할 수 없어요."));
        }
        let sealed = g.three_d_jobs.sealed_identities.get(clean_id).cloned();
        let receipt = g.three_d_jobs.pending_imports.get(clean_id);
        Ok(json!({ "job": job, "sealed": sealed, "receipt": receipt }))
    })?;
    let mut job: ThreeDJobRecord = serde_json::from_value(snap["job"].clone())
        .map_err(|_| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
    if job.is_terminal() {
        return Ok(json_no_store(200, &snap["job"]));
    }
    let Some(sealed_str) = snap["sealed"].as_str() else {
        return Err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "3D generation provider identity is unavailable.",
            }),
        ));
    };
    let identity = open_provider_identity(state, &job.id, sealed_str)?;
    let provider_id = job.request.provider.as_str();

    // Studio는 같은 모델을 다시 받아도 매번 월간 횟수가 줄어든다.
    // 원장에 다운로드를 선점한 요청만 파일을 받고, 다른 탭은 현재 상태를 읽는다.
    let metered = provider_id == "varco-3d" && identity.subscription_key.starts_with("studio");
    let import = |job: &ThreeDJobRecord, file| match model_import::import_download(
        state, ledger, job, file, metered,
    ) {
        Err(err) if metered && err.status == 409 => {
            handle_get_job(state, ledger, req, ctx, &job.id)
        }
        result => result,
    };
    if metered
        && matches!(
            job.state.as_str(),
            "downloading" | "validating" | "importing"
        )
    {
        let pending = if let Some(receipt) = snap.get("receipt").filter(|v| !v.is_null()) {
            let file = serde_json::from_value(receipt.clone())
                .map_err(|_| super::three_d_storage::artifact_storage_unavailable())?;
            Some(PendingImport::Stored(Box::new(file)))
        } else {
            state.three_d_artifacts.take_import(&job.id, now_ms)
        };
        let Some(file) = pending else {
            return Ok(json_no_store(200, &snap["job"]));
        };
        return import(&job, file);
    }

    // Step 1: 원격 상태 조회 (뮤텍스 밖)
    let poll = match poll_provider(state, provider_id, provider_key, &identity) {
        Ok(p) => p,
        Err(err) => {
            let provider_cancelled = provider_id == "meshy-3d"
                && err.code == "cancelled"
                && matches!(err.provider_code.as_deref(), Some("CANCELED" | "CANCELLED"));
            let provider_failed = err.code == "generation-failed";
            if provider_cancelled || provider_failed {
                let next_state = if provider_cancelled { "cancelled" } else { "failed" };
                let reason = redact_sensitive_message(&err.message, provider_key);
                let term = transition_terminal(state, ledger, &job.id, job.generation, next_state, reason)?;
                return Ok(json_no_store(200, &term));
            }
            return Ok(provider_error_to_http_response(&err));
        }
    };

    match poll.state {
        ProviderPollState::Failed => {
            let reason = redact_sensitive_message(
                poll.terminal_reason.as_deref().unwrap_or("3D generation failed."),
                provider_key,
            );
            let term = transition_terminal(state, ledger, &job.id, job.generation, "failed", reason)?;
            return Ok(json_no_store(200, &term));
        }
        ProviderPollState::Queued | ProviderPollState::Running => {
            return Ok(json_no_store(200, &snap["job"]));
        }
        ProviderPollState::RunningTexture => {
            if job.state == "generating-geometry" {
                let updated = transition_intermediate(
                    state,
                    ledger,
                    &job.id,
                    job.generation,
                    Progress::Texture,
                )?;
                return Ok(json_no_store(200, &updated));
            }
            return Ok(json_no_store(200, &snap["job"]));
        }
        ProviderPollState::Succeeded => {}
    }

    if matches!(
        job.state.as_str(),
        "generating-geometry" | "generating-texture"
    ) {
        let dl_val = match transition_intermediate(
            state,
            ledger,
            &job.id,
            job.generation,
            Progress::Download { metered },
        ) {
            Ok(value) => value,
            Err(err) if metered && err.status == 409 => {
                return handle_get_job(state, ledger, req, ctx, &job.id);
            }
            Err(err) => return Err(err),
        };
        if dl_val["state"] != "downloading" {
            return Ok(json_no_store(200, &dl_val));
        }
        job.generation = dl_val["generation"].as_u64().unwrap_or(job.generation + 1);
        job.deadline_at_ms = dl_val["deadlineAtMs"]
            .as_u64()
            .unwrap_or(job.deadline_at_ms);
        job.state = "downloading".into();
    } else if metered {
        return Ok(json_no_store(200, &snap["job"]));
    }

    // Step 2: GLB 다운로드 및 v2 헤더 검증 (뮤텍스 밖)
    let downloaded = match download_from_provider(state, provider_id, provider_key, &identity) {
        Ok(d) => d,
        Err(err) => {
            if metered {
                // 이동한 파일 서버의 통신 오류도 횟수를 소비했을 수 있어 자동 재요청하지 않는다.
                transition_terminal(
                    state, ledger, &job.id, job.generation, "failed",
                    "모델을 다시 요청하지 않았어요. VARCO 3D에서 완성한 모델과 다운로드 한도를 확인해 주세요.".into(),
                )?;
            }
            return Ok(provider_error_to_http_response(&err));
        }
    };
    validate_glb_v2(&downloaded.bytes).map_err(|msg| {
        ApiError::new(
            502,
            json!({
                "statusCode": 502,
                "error": "Bad Gateway",
                "code": "STUDIO_3D_INVALID_GLB",
                "message": msg,
            }),
        )
    })?;

    import(&job, PendingImport::Downloaded(downloaded))
}

enum Progress<'a> {
    Texture,
    Download { metered: bool },
    Validate(Option<&'a StoredArtifactMetadata>),
    Import,
}

fn transition_intermediate(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    job_id: &str,
    expected_gen: u64,
    step: Progress<'_>,
) -> Result<Value, ApiError> {
    run_ledger(state, ledger, false, |g| {
        let j = g
            .three_d_jobs
            .jobs
            .get_mut(job_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if j.generation != expected_gen || j.is_terminal() || j.cancellation_requested_at_ms.is_some() {
            return Err(ApiError::conflict(
                "STUDIO_3D_STALE_UPDATE",
                "3D 작업 상태가 변경되었어요. 다시 조회해 주세요.",
                None,
            ));
        }
        let now = unix_timestamp_ms();
        match step {
            Progress::Texture => j.state = "generating-texture".into(),
            Progress::Download { metered: false } => j.state = "downloading".into(),
            Progress::Download { metered: true } => {
                j.reserve_export(now);
                if j.is_terminal() {
                    g.three_d_jobs.sealed_identities.remove(job_id);
                }
            }
            Progress::Validate(receipt) => {
                if let Some(file) = receipt {
                    g.three_d_jobs
                        .pending_imports
                        .insert(job_id.to_string(), file.clone());
                }
                j.state = "validating".into();
            }
            Progress::Import => j.state = "importing".into(),
        }
        j.generation = j.generation.saturating_add(1);
        j.updated_at_ms = now;
        g.revision = g.revision.saturating_add(1);
        Ok(serde_json::to_value(&*j).unwrap_or(Value::Null))
    })
}

fn transition_terminal(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    job_id: &str,
    expected_gen: u64,
    next_state: &str,
    reason: String,
) -> Result<Value, ApiError> {
    run_ledger(state, ledger, false, |g| {
        let j = g
            .three_d_jobs
            .jobs
            .get_mut(job_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if j.is_terminal() {
            return Ok(serde_json::to_value(&*j).unwrap_or(Value::Null));
        }
        if j.generation != expected_gen {
            return Err(ApiError::conflict(
                "STUDIO_3D_STALE_UPDATE",
                "3D 작업 상태가 변경되었어요.",
                None,
            ));
        }
        j.state = next_state.to_string();
        j.generation = j.generation.saturating_add(1);
        j.updated_at_ms = unix_timestamp_ms();
        j.terminal_reason = Some(reason.chars().take(240).collect());
        let val = serde_json::to_value(&*j).unwrap_or(Value::Null);
        g.three_d_jobs.sealed_identities.remove(job_id);
        g.three_d_jobs.pending_imports.remove(job_id);
        g.revision = g.revision.saturating_add(1);
        Ok(val)
    })
}

pub(super) fn handle_cancel_job(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_cancel_job(state, req, ctx, job_id);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let provider_key = require_provider_api_key(req)?;
    let clean_id = job_id.trim();
    let now_ms = unix_timestamp_ms();

    let snap = run_ledger(state, ledger, false, |g| {
        if expire_overdue_jobs(&mut g.three_d_jobs, now_ms) {
            g.revision = g.revision.saturating_add(1);
        }
        let job = g
            .three_d_jobs
            .jobs
            .get(clean_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if job.user_id != user_id {
            return Err(ApiError::forbidden("다른 사용자의 3D 생성 작업에 접근할 수 없어요."));
        }
        let sealed = g.three_d_jobs.sealed_identities.get(clean_id).cloned();
        Ok(json!({ "job": job, "sealed": sealed }))
    })?;
    let job: ThreeDJobRecord = serde_json::from_value(snap["job"].clone())
        .map_err(|_| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
    if job.is_terminal() {
        return Ok(json_no_store(200, &snap["job"]));
    }

    let Some(sealed_str) = snap["sealed"].as_str() else {
        if job.state == "uploading" {
            return Err(ApiError::conflict(
                "STUDIO_3D_SUBMISSION_PENDING",
                "3D 생성 제출이 아직 확정되지 않았습니다. 원격 작업 식별자를 받은 뒤 취소해 주세요.",
                None,
            ));
        }
        return Err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.",
            }),
        ));
    };

    if !provider_supports_cancellation(&job.request.provider) {
        return Err(ApiError::conflict(
            "STUDIO_3D_REMOTE_CANCEL_UNSUPPORTED",
            "3D 공급자가 원격 취소를 지원하지 않습니다. 기존 작업 상태를 계속 확인할 수 있습니다.",
            None,
        ));
    }
    let identity = open_provider_identity(state, &job.id, sealed_str)?;
    if let Err(err) = cancel_at_provider(state, &job.request.provider, provider_key, &identity) {
        return Ok(provider_error_to_http_response(&err));
    }

    let final_val = run_ledger(state, ledger, false, |g| {
        let j = g
            .three_d_jobs
            .jobs
            .get_mut(&job.id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        // 동시 advance가 먼저 ready 등 종료 상태에 도달했다면 결과를 보존한다.
        if j.is_terminal() {
            return Ok(serde_json::to_value(&*j).unwrap_or(Value::Null));
        }
        let now = unix_timestamp_ms();
        j.cancellation_requested_at_ms = Some(now);
        j.state = "cancelled".into();
        j.generation = j.generation.saturating_add(2);
        j.updated_at_ms = now;
        j.terminal_reason = Some("user-cancelled".into());
        let val = serde_json::to_value(&*j).unwrap_or(Value::Null);
        g.three_d_jobs.sealed_identities.remove(&job.id);
        g.three_d_jobs.pending_imports.remove(&job.id);
        g.revision = g.revision.saturating_add(1);
        Ok(val)
    })?;
    Ok(json_no_store(200, &final_val))
}

pub(super) fn handle_get_artifact(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    revision_id: &str,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN) {
        return super::pg17_three_d_jobs::handle_get_artifact(state, req, ctx, revision_id);
    }
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let clean_rev = revision_id.trim();
    if clean_rev.is_empty() || clean_rev.len() > 160 {
        return Err(ApiError::not_found("3D 생성 아티팩트를 찾을 수 없어요."));
    }

    let meta_val = run_ledger(state, ledger, true, |g| {
        let stored = g
            .three_d_jobs
            .artifact_refs
            .get(clean_rev)
            .ok_or_else(|| ApiError::not_found("3D 생성 아티팩트를 찾을 수 없어요."))?;
        let job = g
            .three_d_jobs
            .jobs
            .get(&stored.revision.source_job_id)
            .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
        if job.user_id != user_id {
            return Err(ApiError::forbidden("다른 사용자의 3D 아티팩트에 접근할 수 없어요."));
        }
        if job.artifact_revision.as_ref().map(|r| r.id.as_str()) != Some(clean_rev) {
            return Err(ApiError::forbidden("3D 아티팩트 소유권이 일치하지 않아요."));
        }
        Ok(serde_json::to_value(stored).unwrap_or(Value::Null))
    })?;
    let stored: StoredArtifactMetadata = serde_json::from_value(meta_val)
        .map_err(|_| ApiError::not_found("3D 생성 아티팩트를 찾을 수 없어요."))?;
    let bytes = load_glb_off_wal(
        state,
        &stored.storage,
        &stored.revision.mime_type,
        stored.revision.byte_length,
        &stored.revision.content_hash_sha256,
    )?;

    let safe_model_id: String = stored
        .revision
        .model_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let disposition = format!("attachment; filename=\"{safe_model_id}.glb\"");
    let mut res = HttpResponse {
        status: 200,
        headers: vec![
            ("Content-Type".into(), stored.revision.mime_type.into()),
            ("Content-Disposition".into(), disposition.into()),
            ("Cache-Control".into(), "private, no-store, max-age=0".into()),
            ("X-Content-Type-Options".into(), "nosniff".into()),
            ("X-Studio-Asset-Revision".into(), stored.revision.id.into()),
        ],
        body: ResponseBody::Bytes(Bytes::from(bytes)),
    };
    res.set_header("Content-Length", &stored.revision.byte_length.to_string());
    Ok(res)
}
