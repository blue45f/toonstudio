#![forbid(unsafe_code)]
//! PG17 3D 생성 작업 `advance`·`cancel` 상태 전이 및 원격 공급자 호출 액션 (`0171`).
//!
//! - 모든 외부 공급자 HTTP 호출(폴링·다운로드·취소)은 DB 트랜잭션 밖에서 실행한다.
//! - `sealed_identity`는 크레이트 내부 소유자·활성 계정 검증 헬퍼로만 읽어 복호화하며 응답 JSON에 절대 노출하지 않는다.

use serde_json::{json, Value};

use super::super::three_d_input::validate_glb_v2;
use super::super::three_d_jobs_ledger::ThreeDArtifactRevision;
use super::super::three_d_providers::{cancel_at_provider, download_from_provider, poll_provider};
use super::super::three_d_providers_http::ProviderPollState;
use super::super::three_d_storage::open_provider_identity;
use super::{
    get_job_by_id, map_pg_rw_err, pg17_feature_unavailable, private_no_store_json,
    provider_error_to_http_response, provider_supports_cancellation, put_job_with_identity,
    record_json_sanitized, redact_sensitive_message, require_auth_and_csrf, require_pg_pool,
    require_provider_api_key, sha256_hex, strip_forbidden_keys, to_i64_ms, unix_timestamp_ms,
    with_no_store_err, ApiError, CoreState, HttpRequest, HttpResponse, PgThreeDJobRecord,
    PutThreeDJobInput, RequestContext, ThreeDIdentityWrite, ThreeDJobRecord, FORBIDDEN_3D_KEYS,
    STUDIO_AI_DOMAIN, VARCO_3D_PROVIDER_ID,
};
use crate::pg_rw::studio_ai::three_d_jobs::{
    complete_job_with_artifact, read_sealed_provider_identity_for_owner, PutThreeDArtifactInput,
    MAX_ARTIFACT_BYTES as PG17_MAX_ARTIFACT_BYTES, MIN_ARTIFACT_BYTES as PG17_MIN_ARTIFACT_BYTES,
};

fn validate_job_id_param(job_id: &str) -> Result<&str, ApiError> {
    let clean_id = job_id.trim();
    if clean_id.is_empty() || clean_id.len() > 240 {
        return Err(with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")));
    }
    Ok(clean_id)
}

fn stale_job_conflict() -> ApiError {
    with_no_store_err(ApiError::conflict(
        "STUDIO_3D_STALE_UPDATE",
        "3D 작업 상태가 변경되었어요. 다시 조회해 주세요.",
        None,
    ))
}

fn serialize_job_sanitized(record: &ThreeDJobRecord) -> Result<Value, ApiError> {
    let mut val = serde_json::to_value(record)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 작업 직렬화에 실패했어요.")))?;
    strip_forbidden_keys(&mut val, &FORBIDDEN_3D_KEYS);
    Ok(val)
}

fn next_job_gen_i32(current: i32) -> Result<i32, ApiError> {
    current
        .checked_add(1)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("3D 작업 세대 범위를 초과했어요.")))
}

fn safe_updated_ms(row: &PgThreeDJobRecord, now_ms: u64) -> Result<(u64, i64), ApiError> {
    let floor = row.updated_at_ms.max(row.created_at_ms).max(0) as u64;
    let ms = now_ms.max(floor);
    Ok((ms, to_i64_ms(ms)?))
}

fn parse_raw_job_record(row: &PgThreeDJobRecord) -> Result<ThreeDJobRecord, ApiError> {
    let mut val = row.record_json.clone();
    strip_forbidden_keys(&mut val, &FORBIDDEN_3D_KEYS);
    serde_json::from_value(val)
        .map_err(|_| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))
}

fn put_job_state_pg17(
    pool: &crate::pg_rw::PgRwPool,
    user_id: &str,
    row: &PgThreeDJobRecord,
    job: &ThreeDJobRecord,
    gen_i32: i32,
    updated_i64: i64,
    identity: ThreeDIdentityWrite,
) -> Result<Option<PgThreeDJobRecord>, ApiError> {
    let payload = serialize_job_sanitized(job)?;
    put_job_with_identity(
        pool,
        PutThreeDJobInput {
            job_id: row.job_id.clone(),
            user_id: user_id.to_string(),
            idempotency_key_hash: row.idempotency_key_hash.clone(),
            generation: gen_i32,
            state: job.state.clone(),
            created_at_ms: row.created_at_ms,
            updated_at_ms: updated_i64,
            record_json: payload,
        },
        identity,
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))
}

fn transition_terminal_pg17(
    pool: &crate::pg_rw::PgRwPool,
    user_id: &str,
    row: &PgThreeDJobRecord,
    mut job: ThreeDJobRecord,
    next_state: &str,
    reason: String,
    now_ms: u64,
) -> Result<Value, ApiError> {
    let next_gen = next_job_gen_i32(row.generation)?;
    let (updated_u64, updated_i64) = safe_updated_ms(row, now_ms)?;
    job.state = next_state.to_string();
    job.generation = next_gen as u64;
    job.updated_at_ms = updated_u64;
    job.terminal_reason = Some(reason.chars().take(240).collect());
    if let Some(saved) = put_job_state_pg17(
        pool,
        user_id,
        row,
        &job,
        next_gen,
        updated_i64,
        ThreeDIdentityWrite::Delete,
    )? {
        return Ok(record_json_sanitized(&saved, updated_u64));
    }
    let fresh = get_job_by_id(pool, user_id, &row.job_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    let projected = record_json_sanitized(&fresh, updated_u64);
    if serde_json::from_value::<ThreeDJobRecord>(projected.clone()).is_ok_and(|j| j.is_terminal()) {
        return Ok(projected);
    }
    Err(stale_job_conflict())
}

fn expire_if_overdue_pg17(
    pool: &crate::pg_rw::PgRwPool,
    user_id: &str,
    row: &PgThreeDJobRecord,
    job: &ThreeDJobRecord,
    now_ms: u64,
) -> Result<Option<Value>, ApiError> {
    if !job.should_expire(now_ms, None) {
        return Ok(None);
    }
    transition_terminal_pg17(
        pool,
        user_id,
        row,
        job.clone(),
        "expired",
        "deadline-exceeded".into(),
        now_ms,
    )
    .map(Some)
}

pub(super) fn handle_advance_job(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let provider_key = require_provider_api_key(req).map_err(with_no_store_err)?;
    let clean_id = validate_job_id_param(job_id)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let mut row = get_job_by_id(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    let mut job = parse_raw_job_record(&row)?;
    if job.is_terminal() {
        return Ok(private_no_store_json(200, &record_json_sanitized(&row, now_ms)));
    }
    if let Some(expired) = expire_if_overdue_pg17(pool, user_id, &row, &job, now_ms)? {
        return Ok(private_no_store_json(200, &expired));
    }
    let sealed = read_sealed_provider_identity_for_owner(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| {
            pg17_feature_unavailable(
                "STUDIO_3D_PROVIDER_IDENTITY_UNAVAILABLE",
                "3D 공급자 작업 식별자를 찾을 수 없어요.",
            )
        })?;
    let identity =
        open_provider_identity(state, &job.id, sealed.as_str()).map_err(with_no_store_err)?;
    let provider_id = job.request.provider.clone();
    let metered =
        provider_id == VARCO_3D_PROVIDER_ID && identity.subscription_key.starts_with("studio");
    if metered && matches!(job.state.as_str(), "downloading" | "validating" | "importing") {
        return Ok(private_no_store_json(200, &record_json_sanitized(&row, now_ms)));
    }

    let poll = match poll_provider(state, &provider_id, provider_key, &identity) {
        Ok(p) => p,
        Err(err) => {
            let provider_cancelled = provider_id == "meshy-3d"
                && err.code == "cancelled"
                && matches!(err.provider_code.as_deref(), Some("CANCELED" | "CANCELLED"));
            if provider_cancelled || err.code == "generation-failed" {
                let next_state = if provider_cancelled { "cancelled" } else { "failed" };
                let reason = redact_sensitive_message(&err.message, provider_key);
                let term = transition_terminal_pg17(
                    pool, user_id, &row, job, next_state, reason, unix_timestamp_ms(),
                )?;
                return Ok(private_no_store_json(200, &term));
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
            let term = transition_terminal_pg17(
                pool, user_id, &row, job, "failed", reason, unix_timestamp_ms(),
            )?;
            return Ok(private_no_store_json(200, &term));
        }
        ProviderPollState::Queued | ProviderPollState::Running => {
            return Ok(private_no_store_json(
                200,
                &record_json_sanitized(&row, unix_timestamp_ms()),
            ));
        }
        ProviderPollState::RunningTexture => {
            if job.state == "generating-geometry" {
                let next_gen = next_job_gen_i32(row.generation)?;
                let (updated_u64, updated_i64) = safe_updated_ms(&row, unix_timestamp_ms())?;
                job.state = "generating-texture".into();
                job.generation = next_gen as u64;
                job.updated_at_ms = updated_u64;
                if let Some(saved) = put_job_state_pg17(
                    pool, user_id, &row, &job, next_gen, updated_i64, ThreeDIdentityWrite::Keep,
                )? {
                    return Ok(private_no_store_json(
                        200,
                        &record_json_sanitized(&saved, updated_u64),
                    ));
                }
                let fresh = get_job_by_id(pool, user_id, clean_id)
                    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
                return match fresh {
                    Some(f) => Ok(private_no_store_json(
                        200,
                        &record_json_sanitized(&f, updated_u64),
                    )),
                    None => Err(stale_job_conflict()),
                };
            }
            return Ok(private_no_store_json(
                200,
                &record_json_sanitized(&row, unix_timestamp_ms()),
            ));
        }
        ProviderPollState::Succeeded => {}
    }

    if matches!(job.state.as_str(), "generating-geometry" | "generating-texture") {
        let dl_now = unix_timestamp_ms();
        if metered {
            job.reserve_export(dl_now);
            if job.is_terminal() {
                let exp = transition_terminal_pg17(
                    pool, user_id, &row, job, "expired", "deadline-exceeded".into(), dl_now,
                )?;
                return Ok(private_no_store_json(200, &exp));
            }
        } else {
            job.state = "downloading".into();
        }
        let next_gen = next_job_gen_i32(row.generation)?;
        let (updated_u64, updated_i64) = safe_updated_ms(&row, dl_now)?;
        job.generation = next_gen as u64;
        job.updated_at_ms = updated_u64;
        match put_job_state_pg17(
            pool, user_id, &row, &job, next_gen, updated_i64, ThreeDIdentityWrite::Keep,
        )? {
            Some(saved) => row = saved,
            None => {
                if let Some(fresh) = get_job_by_id(pool, user_id, clean_id)
                    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
                {
                    let projected = record_json_sanitized(&fresh, updated_u64);
                    if metered
                        || serde_json::from_value::<ThreeDJobRecord>(projected.clone())
                            .is_ok_and(|j| j.is_terminal())
                    {
                        return Ok(private_no_store_json(200, &projected));
                    }
                }
                return Err(stale_job_conflict());
            }
        }
    } else if metered {
        return Ok(private_no_store_json(
            200,
            &record_json_sanitized(&row, unix_timestamp_ms()),
        ));
    }

    let downloaded = match download_from_provider(state, &provider_id, provider_key, &identity) {
        Ok(d) => d,
        Err(err) => {
            if metered {
                let _ = transition_terminal_pg17(
                    pool,
                    user_id,
                    &row,
                    job,
                    "failed",
                    "모델을 다시 요청하지 않았어요. VARCO 3D에서 완성한 모델과 다운로드 한도를 확인해 주세요.".into(),
                    unix_timestamp_ms(),
                );
            }
            return Ok(provider_error_to_http_response(&err));
        }
    };
    validate_glb_v2(&downloaded.bytes).map_err(|msg| {
        with_no_store_err(ApiError::new(
            502,
            json!({ "statusCode": 502, "error": "Bad Gateway", "code": "STUDIO_3D_INVALID_GLB", "message": msg }),
        ))
    })?;
    if !(PG17_MIN_ARTIFACT_BYTES..=PG17_MAX_ARTIFACT_BYTES).contains(&downloaded.bytes.len()) {
        if metered {
            let _ = transition_terminal_pg17(
                pool,
                user_id,
                &row,
                job,
                "failed",
                "생성된 3D 아티팩트 크기가 저장 한도(64 MiB)를 초과했어요.".into(),
                unix_timestamp_ms(),
            );
        }
        return Err(with_no_store_err(ApiError::new(
            502,
            json!({ "statusCode": 502, "error": "Bad Gateway", "code": "STUDIO_3D_ARTIFACT_TOO_LARGE", "message": "생성된 3D 아티팩트 크기가 저장 한도(64 MiB)를 초과했어요." }),
        )));
    }

    let content_hash = sha256_hex(&downloaded.bytes);
    let rev_digest = sha256_hex(format!("{}\0{}", job.id, content_hash).as_bytes());
    let (done_u64, done_i64) = safe_updated_ms(&row, unix_timestamp_ms())?;
    let next_gen = next_job_gen_i32(row.generation)?;
    let revision = ThreeDArtifactRevision {
        id: format!("3drev_{}", &rev_digest[..24]),
        model_id: format!("model_{}", &content_hash[..24]),
        content_hash_sha256: content_hash.clone(),
        byte_length: downloaded.bytes.len(),
        mime_type: downloaded.mime_type.to_ascii_lowercase(),
        object_key: format!("studio-3d/{user_id}/{}/{content_hash}.glb", job.id),
        validation_version: "glb-v2-header-v1".into(),
        created_at_ms: done_u64,
        source_job_id: job.id.clone(),
    };
    let revision_json = serde_json::to_value(&revision)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 아티팩트 직렬화에 실패했어요.")))?;
    job.state = "ready".into();
    job.generation = next_gen as u64;
    job.updated_at_ms = done_u64;
    job.actual_credits = Some(job.estimated_credits);
    job.artifact_revision = Some(revision.clone());
    let ready_payload = serialize_job_sanitized(&job)?;
    let completed = complete_job_with_artifact(
        pool,
        PutThreeDJobInput {
            job_id: row.job_id.clone(),
            user_id: user_id.to_string(),
            idempotency_key_hash: row.idempotency_key_hash.clone(),
            generation: next_gen,
            state: "ready".into(),
            created_at_ms: row.created_at_ms,
            updated_at_ms: done_i64,
            record_json: ready_payload,
        },
        PutThreeDArtifactInput {
            owner_user_id: user_id.to_string(),
            revision_id: revision.id,
            source_job_id: row.job_id.clone(),
            content_hash_sha256: content_hash,
            byte_length: downloaded.bytes.len() as i64,
            mime_type: revision.mime_type,
            object_key: revision.object_key,
            revision_json,
            artifact_bytes: downloaded.bytes,
            created_at_ms: done_i64,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    if let Some(saved) = completed {
        return Ok(private_no_store_json(
            200,
            &record_json_sanitized(&saved, done_u64),
        ));
    }
    let fresh =
        get_job_by_id(pool, user_id, clean_id).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    if let Some(f) = fresh {
        let projected = record_json_sanitized(&f, done_u64);
        if serde_json::from_value::<ThreeDJobRecord>(projected.clone()).is_ok_and(|j| j.is_terminal())
        {
            return Ok(private_no_store_json(200, &projected));
        }
    }
    Err(stale_job_conflict())
}

pub(super) fn handle_cancel_job(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let provider_key = require_provider_api_key(req).map_err(with_no_store_err)?;
    let clean_id = validate_job_id_param(job_id)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let row = get_job_by_id(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    let job = parse_raw_job_record(&row)?;
    if job.is_terminal() {
        return Ok(private_no_store_json(200, &record_json_sanitized(&row, now_ms)));
    }
    if let Some(expired) = expire_if_overdue_pg17(pool, user_id, &row, &job, now_ms)? {
        return Ok(private_no_store_json(200, &expired));
    }
    if job.state == "uploading" {
        return Err(with_no_store_err(ApiError::conflict(
            "STUDIO_3D_SUBMISSION_PENDING",
            "3D 생성 제출이 아직 확정되지 않았습니다. 원격 작업 식별자를 받은 뒤 취소해 주세요.",
            None,
        )));
    }
    if !provider_supports_cancellation(&job.request.provider) {
        return Err(with_no_store_err(ApiError::conflict(
            "STUDIO_3D_REMOTE_CANCEL_UNSUPPORTED",
            "3D 공급자가 원격 취소를 지원하지 않습니다. 기존 작업 상태를 계속 확인할 수 있습니다.",
            None,
        )));
    }
    let sealed = read_sealed_provider_identity_for_owner(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| {
            pg17_feature_unavailable(
                "STUDIO_3D_PROVIDER_IDENTITY_UNAVAILABLE",
                "3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.",
            )
        })?;
    let identity =
        open_provider_identity(state, &job.id, sealed.as_str()).map_err(with_no_store_err)?;
    if let Err(err) = cancel_at_provider(state, &job.request.provider, provider_key, &identity) {
        return Ok(provider_error_to_http_response(&err));
    }

    // 원격 취소 완료 후 최대 3회 낙관적 세대 재시도 (동시 advance가 먼저 종료 상태에 도달했으면 보존).
    for _ in 0..3 {
        let fresh_row = get_job_by_id(pool, user_id, clean_id)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(|| {
                with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))
            })?;
        let mut fresh_job = parse_raw_job_record(&fresh_row)?;
        let cancel_now = unix_timestamp_ms();
        if fresh_job.is_terminal() {
            return Ok(private_no_store_json(
                200,
                &record_json_sanitized(&fresh_row, cancel_now),
            ));
        }
        let next_gen = next_job_gen_i32(fresh_row.generation)?;
        let (updated_u64, updated_i64) = safe_updated_ms(&fresh_row, cancel_now)?;
        fresh_job.cancellation_requested_at_ms = Some(updated_u64);
        fresh_job.state = "cancelled".into();
        fresh_job.generation = next_gen as u64;
        fresh_job.updated_at_ms = updated_u64;
        fresh_job.terminal_reason = Some("user-cancelled".into());
        if let Some(saved) = put_job_state_pg17(
            pool, user_id, &fresh_row, &fresh_job, next_gen, updated_i64, ThreeDIdentityWrite::Delete,
        )? {
            return Ok(private_no_store_json(
                200,
                &record_json_sanitized(&saved, updated_u64),
            ));
        }
    }
    Err(stale_job_conflict())
}
