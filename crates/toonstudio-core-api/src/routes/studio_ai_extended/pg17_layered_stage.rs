#![forbid(unsafe_code)]
//! 4단계 작화·영역 생성·캐릭터 시트 PG17 어댑터 (`0155`: `public.studio_layered_stage_job`).
//!
//! 핵심 불변식:
//! - 어떤 응답에서도 `claim_token` / `claimToken`을 절대 직렬화·반환하지 않는다.
//! - `claim_job`과 `release_claim`은 짧은 트랜잭션으로 분리한다.

use serde_json::{json, Value};

use super::super::CoreState;
use super::layered_stage::{
    check_cookie_csrf, commercial_rights_json, extract_tail_segment, is_valid_job_id,
    parse_character_sheet_request, parse_region_generate_request, require_user,
    resolve_user_daily_limit, LayeredStageFailureRecord,
};
use super::pg17_common::{
    map_pg_rw_err, private_no_store_json, require_pg_pool, strip_forbidden_keys,
    with_no_store_err, STUDIO_AI_DOMAIN,
};
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_ai::layered_stage::{
    claim_job, get_job, release_claim, CheckpointLayeredStageInput, ClaimLayeredStageInput,
    LayeredStageClaimOutcome, LayeredStageJobRecord as PgLayeredStageJobRecord,
};
use crate::security_middleware::{ApiError, RequestContext};

const FORBIDDEN_SECRET_KEYS: [&str; 2] = ["claim_token", "claimToken"];

fn to_public_json(rec: &PgLayeredStageJobRecord) -> Value {
    let request_id = rec
        .payload
        .get("requestId")
        .and_then(Value::as_str)
        .unwrap_or(&rec.id);
    let plan_id = rec
        .payload
        .get("planAtGeneration")
        .and_then(Value::as_str)
        .unwrap_or("free");
    let requested_quality = rec
        .payload
        .get("requestedQuality")
        .and_then(Value::as_str)
        .unwrap_or("high");
    let failures = rec
        .payload
        .get("failures")
        .cloned()
        .unwrap_or_else(|| json!([]));
    let status = if rec.active {
        "running"
    } else if rec
        .payload
        .get("steps")
        .and_then(Value::as_array)
        .is_some_and(|steps| {
            steps
                .iter()
                .any(|s| s.get("state").and_then(Value::as_str) == Some("ambiguous"))
        })
    {
        "ambiguous"
    } else {
        "failed"
    };
    let mut out = json!({
        "jobId": rec.id,
        "requestId": request_id,
        "status": status,
        "assets": [],
        "failures": failures,
        "commercialRights": commercial_rights_json(plan_id),
        "settlement": {
            "billingMode": "free-pool",
            "quotedCredits": 0,
            "reservedCredits": 0,
            "committedCredits": 0,
            "releasedCredits": 0,
            "deliveredSheets": 0,
        },
        "quality": {
            "requested": requested_quality,
            "applied": "provider-default",
            "selectable": false,
        },
    });
    strip_forbidden_keys(&mut out, &FORBIDDEN_SECRET_KEYS);
    out
}

fn handle_status(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let _user_id = require_user(ctx).map_err(with_no_store_err)?;
    let _pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    // PG17 읽기 전용 상태 조회: 지갑 원장에 부작용(`with_rw_tx`)을 일으키지 않고 무료 기본 플랜으로 고정한다.
    let (plan_id, available, reserved) = ("free", 0_u64, 0_u64);
    Ok(private_no_store_json(
        200,
        &json!({
            "configured": false,
            "provider": "none",
            "model": "",
            "width": 1024,
            "height": 1024,
            "userDailyLimit": resolve_user_daily_limit(),
            "references": {
                "configured": false,
                "model": "",
                "maxReferences": 4,
                "maxEdge": 512,
            },
            "account": {
                "planId": plan_id,
                "credits": { "available": available, "reserved": reserved },
            },
            "commercialRights": commercial_rights_json(plan_id),
            "billing": {
                "mode": "free-pool",
                "creditsPerImage": 0,
                "externalPaidFallback": false,
            },
            "quality": {
                "applied": "provider-default",
                "selectable": false,
            },
        }),
    ))
}

fn handle_get_job(
    state: &CoreState,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user(ctx).map_err(with_no_store_err)?;
    if !is_valid_job_id(job_id) {
        return Err(with_no_store_err(ApiError::bad_request(
            "작업 식별자를 확인해 주세요.",
        )));
    }
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let job = get_job(pool, user_id, job_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("내 생성 작업을 찾을 수 없어요.")))?;
    Ok(private_no_store_json(200, &to_public_json(&job)))
}

#[allow(clippy::too_many_arguments)]
fn claim_and_finalize(
    state: &CoreState,
    user_id: &str,
    key: &str,
    request_id: &str,
    operation: &str,
    requested_quality: &str,
    canonical_input: &Value,
    failure: LayeredStageFailureRecord,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let key_hash = sha256_hex(
        serde_json::to_string(&json!(["layered-stage", user_id, key]))
            .unwrap_or_default()
            .as_bytes(),
    );
    let job_id = format!("ls_{key_hash}");
    let request_hash =
        sha256_hex(serde_json::to_string(canonical_input).unwrap_or_default().as_bytes());
    let failure_json = serde_json::to_value(&failure).unwrap_or_else(|_| crate::http_types::json_empty_object());

    let initial_payload = json!({
        "requestId": request_id,
        "operation": operation,
        "requestedQuality": requested_quality,
        "planAtGeneration": "free",
        "failures": [],
        "steps": [{
            "stage": failure.stage,
            "view": failure.view,
            "modality": failure.modality,
            "state": "pending",
        }],
    });

    // 짧은 tx 1: claim 획득 (중복·타 입력·동시 실행은 PG17 advisory lock으로 원자 판정).
    let outcome = claim_job(
        pool,
        ClaimLayeredStageInput {
            id: job_id.clone(),
            user_id: user_id.to_string(),
            key_hash,
            request_hash,
            payload: initial_payload,
        },
    )
    .map_err(|e| match e {
        crate::pg_rw::PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "key-reused" => with_no_store_err(ApiError::conflict(
            "LAYERED_STAGE_CONFLICT",
            "같은 요청 식별자의 입력을 바꿀 수 없어요.",
            None,
        )),
        other => map_pg_rw_err(STUDIO_AI_DOMAIN, other),
    })?;

    match outcome {
        LayeredStageClaimOutcome::Busy { job } => {
            Err(with_no_store_err(ApiError::conflict(
                "LAYERED_STAGE_BUSY",
                "같은 레이어 생성 작업이 이미 진행 중이에요.",
                Some(to_public_json(&job)),
            )))
        }
        LayeredStageClaimOutcome::Replay { job } => {
            Ok(private_no_store_json(200, &to_public_json(&job)))
        }
        LayeredStageClaimOutcome::Acquired { mut job, lease_secret } => {
            // 현재 운영 유료 이미지 미구성 계약(zero-operator-image): 외부 HTTP 호출 없이 실패 기록 후 즉시 해제한다.
            if let Some(obj) = job.payload.as_object_mut() {
                obj.insert("failures".into(), json!([failure_json.clone()]));
                obj.insert(
                    "steps".into(),
                    json!([{
                        "stage": failure.stage,
                        "view": failure.view,
                        "modality": failure.modality,
                        "state": "failed",
                        "failure": failure_json,
                    }]),
                );
            }
            // 짧은 tx 2: claim 해제 및 최종 상태 저장 (claim_token 절대 응답 미포함).
            release_claim(
                pool,
                CheckpointLayeredStageInput {
                    user_id: user_id.to_string(),
                    job_id: job.id.clone(),
                    claim_secret: lease_secret.as_str().to_string(),
                    payload: job.payload.clone(),
                },
            )
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            job.active = false;
            job.claim_until = None;
            Ok(private_no_store_json(200, &to_public_json(&job)))
        }
    }
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if lower == "/api/studio-ai/layered-stage/status" && req.method == HttpMethod::Get {
        return handle_status(state, ctx).map(Some);
    }
    if lower == "/api/studio-ai/layered-stage/region-generate" && req.method == HttpMethod::Post {
        let user_id = require_user(ctx).map_err(with_no_store_err)?;
        if let Some(csrf) = check_cookie_csrf(state, req, ctx) {
            return Ok(Some(csrf));
        }
        let _pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
        let parsed = parse_region_generate_request(req).map_err(with_no_store_err)?;
        return claim_and_finalize(
            state,
            user_id,
            &parsed.key,
            &parsed.request_id,
            "region",
            &parsed.effective_quality,
            &parsed.canonical_input,
            parsed.failure,
        )
        .map(Some);
    }
    if lower == "/api/studio-ai/layered-stage/character-sheet" && req.method == HttpMethod::Post {
        let user_id = require_user(ctx).map_err(with_no_store_err)?;
        if let Some(csrf) = check_cookie_csrf(state, req, ctx) {
            return Ok(Some(csrf));
        }
        let _pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
        let parsed = parse_character_sheet_request(req).map_err(with_no_store_err)?;
        return claim_and_finalize(
            state,
            user_id,
            &parsed.key,
            &parsed.request_id,
            "character-sheet",
            "high",
            &parsed.canonical_input,
            parsed.failure,
        )
        .map(Some);
    }
    if req.method == HttpMethod::Get {
        if let Some(job_id) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "layered-stage", "jobs"],
        ) {
            return handle_get_job(state, ctx, job_id).map(Some);
        }
    }
    Ok(None)
}
