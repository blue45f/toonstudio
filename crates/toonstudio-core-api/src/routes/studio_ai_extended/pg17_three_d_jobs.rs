#![forbid(unsafe_code)]
//! 3D 생성 작업·아티팩트·Rights BOM 조회 PG17 어댑터 (`0171`).
//!
//! 핵심 불변식 및 알려진 공백:
//! - 모든 시각 컬럼은 `bigint` epoch ms (`i64 >= 0`).
//! - 목록·메타 조회(`list_jobs_by_user`, `get_job_by_id`)는 `artifact_bytes`와 `sealed_identity`를 절대 읽지 않는다.
//! - 외부 공급자 제출(`submit_to_provider`)은 DB 트랜잭션 밖에서 실행하며 단일 tx 예약(`reserve_job`)과
//!   소유권·세대 가드 확정(`put_job_with_identity`)만 사용한다.
//! - **`pg_rw::studio_ai::three_d_jobs`는 `sealed_identity` 읽기/복호화 헬퍼를 제공하지 않으므로**,
//!   `advance`와 원격 취소가 필요한 `cancel`은 메모리 폴백 없이 `503`으로 fail-closed 한다.

use bytes::Bytes;
use serde_json::{json, Value};

use super::super::CoreState;
use super::pg17_common::{
    map_pg_rw_err, pg17_feature_unavailable, private_no_store_json, require_pg_pool,
    strip_forbidden_keys, with_no_store_err, STUDIO_AI_DOMAIN,
};
use super::three_d_broker::require_auth_and_csrf;
use super::three_d_input::{require_provider_api_key, validate_create_input, VARCO_3D_PROVIDER_ID};
use super::three_d_jobs::{parse_env_budget, quota_exceeded, DEFAULT_DEADLINE_MS, MAX_LIST_RESULTS};
use super::three_d_jobs_ledger::{ThreeDJobRecord, STUDIO_3D_JOB_VERSION};
use super::three_d_providers::{provider_supports_cancellation, submit_to_provider};
use super::three_d_providers_http::{provider_error_to_http_response, redact_sensitive_message};
use super::three_d_storage::{assert_off_wal_storage_ready, seal_provider_identity};
use crate::crypto::{next_utc_midnight_ms, parse_iso8601_ms, sha256_hex, unix_timestamp_ms, utc_month_key};
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::pg_rw::studio_ai::three_d_jobs::{
    check_provider_identity_exists, get_artifact_with_bytes, get_job_by_id, list_jobs_by_user,
    put_job_with_identity, reserve_job, PutThreeDJobInput, ReserveThreeDJobInput,
    ReserveThreeDJobOutcome, ThreeDIdentityWrite, ThreeDJobRecord as PgThreeDJobRecord,
    ThreeDQuotaLimit,
};
use crate::security_middleware::{ApiError, RequestContext};

const FORBIDDEN_3D_KEYS: [&str; 4] = [
    "sealed_identity",
    "sealedIdentity",
    "artifact_bytes",
    "artifactBytes",
];

fn to_i64_ms(ms: u64) -> Result<i64, ApiError> {
    i64::try_from(ms)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 작업 시각 범위를 초과했어요.")))
}

fn to_i32_gen(gen: u64) -> Result<i32, ApiError> {
    i32::try_from(gen)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 작업 세대 범위를 초과했어요.")))
}

fn utc_month_bounds_ms(now_ms: u64) -> Result<(i64, i64), ApiError> {
    let month_key = utc_month_key(now_ms);
    let year: i32 = month_key
        .get(0..4)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("UTC 월 범위를 계산할 수 없어요.")))?;
    let month: u32 = month_key
        .get(5..7)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("UTC 월 범위를 계산할 수 없어요.")))?;
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let start = parse_iso8601_ms(&format!("{year:04}-{month:02}-01T00:00:00.000Z"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("UTC 월 시작 시각이 유효하지 않아요.")))?;
    let end = parse_iso8601_ms(&format!("{next_year:04}-{next_month:02}-01T00:00:00.000Z"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("UTC 월 종료 시각이 유효하지 않아요.")))?;
    Ok((start, end))
}

fn record_json_sanitized(row: &PgThreeDJobRecord, now_ms: u64) -> Value {
    let mut val = row.record_json.clone();
    strip_forbidden_keys(&mut val, &FORBIDDEN_3D_KEYS);
    if let Ok(mut parsed) = serde_json::from_value::<ThreeDJobRecord>(val.clone()) {
        if parsed.should_expire(now_ms, None) {
            parsed.state = "expired".into();
            parsed.terminal_reason = Some("deadline-exceeded".into());
            parsed.updated_at_ms = parsed.updated_at_ms.max(parsed.deadline_at_ms);
            if let Ok(mut projected) = serde_json::to_value(parsed) {
                strip_forbidden_keys(&mut projected, &FORBIDDEN_3D_KEYS);
                return projected;
            }
        }
    }
    val
}

pub(super) fn handle_list_jobs(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let rows = list_jobs_by_user(pool, user_id, MAX_LIST_RESULTS as i64)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    let items: Vec<Value> = rows
        .iter()
        .map(|row| record_json_sanitized(row, now_ms))
        .collect();
    Ok(private_no_store_json(200, &json!(items)))
}

pub(super) fn handle_get_job(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let clean_id = job_id.trim();
    if clean_id.is_empty() || clean_id.len() > 240 {
        return Err(with_no_store_err(ApiError::not_found(
            "3D 생성 작업을 찾을 수 없어요.",
        )));
    }
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let now_ms = unix_timestamp_ms();
    let row = get_job_by_id(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    Ok(private_no_store_json(
        200,
        &record_json_sanitized(&row, now_ms),
    ))
}

pub(super) fn handle_create_job(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let idem_key = req
        .single_header("idempotency-key")
        .map(str::trim)
        .unwrap_or("");
    if idem_key.is_empty() || idem_key.len() > 200 {
        return Err(with_no_store_err(ApiError::bad_request(
            "3D 생성 작업 식별자가 필요해요.",
        )));
    }
    let provider_key = require_provider_api_key(req).map_err(with_no_store_err)?;
    let validated =
        validate_create_input(&req.body, user_id, idem_key, provider_key).map_err(with_no_store_err)?;
    assert_off_wal_storage_ready(state).map_err(with_no_store_err)?;

    let idem_hash = sha256_hex(format!("{user_id}\0{idem_key}").as_bytes());
    let now_ms = unix_timestamp_ms();
    let max_concurrent = parse_env_budget("STUDIO_3D_MAX_CONCURRENT_JOBS", 2, 1);
    let daily_budget = parse_env_budget("STUDIO_3D_DAILY_CREDIT_BUDGET", 20, 0);
    let monthly_budget = parse_env_budget("STUDIO_3D_MONTHLY_CREDIT_BUDGET", 200, 0);
    let created_ms_i64 = to_i64_ms(now_ms)?;
    let day_start_ms = to_i64_ms((now_ms / 86_400_000) * 86_400_000)?;
    let day_end_ms = to_i64_ms(next_utc_midnight_ms(now_ms))?;
    let (month_start_ms, month_end_ms) = utc_month_bounds_ms(now_ms)?;

    let id_digest = sha256_hex(
        format!("{user_id}\0{idem_hash}\0{}", validated.request_hash).as_bytes(),
    );
    let job_id = format!("3djob_{}", &id_digest[..24]);
    let mut record = ThreeDJobRecord {
        version: STUDIO_3D_JOB_VERSION,
        id: job_id.clone(),
        user_id: user_id.to_string(),
        idempotency_key_hash: idem_hash.clone(),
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
    let mut reserve_json = serde_json::to_value(&record)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 작업 직렬화에 실패했어요.")))?;
    strip_forbidden_keys(&mut reserve_json, &FORBIDDEN_3D_KEYS);

    // 단일 트랜잭션: 멱등 조회 + 상한 없는 SQL 집계 쿼터 검사 + ON CONFLICT DO NOTHING 예약.
    let reservation = reserve_job(
        pool,
        ReserveThreeDJobInput {
            job: PutThreeDJobInput {
                job_id: job_id.clone(),
                user_id: user_id.to_string(),
                idempotency_key_hash: idem_hash.clone(),
                generation: 1,
                state: "uploading".into(),
                created_at_ms: created_ms_i64,
                updated_at_ms: created_ms_i64,
                record_json: reserve_json,
            },
            now_ms: created_ms_i64,
            day_start_ms,
            day_end_ms,
            month_start_ms,
            month_end_ms,
            max_concurrent,
            daily_budget,
            monthly_budget,
            estimated_credits: validated.estimated_credits,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    match reservation {
        ReserveThreeDJobOutcome::Reserved(_) => {}
        ReserveThreeDJobOutcome::Existing(existing_row) => {
            let existing_hash = existing_row
                .record_json
                .get("requestHash")
                .and_then(Value::as_str)
                .unwrap_or("");
            if existing_hash != validated.request_hash {
                return Err(with_no_store_err(ApiError::conflict(
                    "STUDIO_3D_IDEMPOTENCY_CONFLICT",
                    "idempotency key was reused for a different 3D request.",
                    None,
                )));
            }
            return Ok(private_no_store_json(
                202,
                &record_json_sanitized(&existing_row, now_ms),
            ));
        }
        ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Concurrency) => {
            return Err(with_no_store_err(quota_exceeded(
                "3D generation concurrency limit reached.",
            )));
        }
        ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Daily) => {
            return Err(with_no_store_err(quota_exceeded(
                "daily 3D generation credit budget exceeded.",
            )));
        }
        ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Monthly) => {
            return Err(with_no_store_err(quota_exceeded(
                "monthly 3D generation credit budget exceeded.",
            )));
        }
    }

    // 외부 공급자 제출은 예약이 실제로 삽입된 경우에만 DB 트랜잭션 밖에서 실행한다.
    let submission = match submit_to_provider(state, validated.provider_id, provider_key, &validated) {
        Ok(sub) => sub,
        Err(err) => {
            let safe_reason = redact_sensitive_message(&err.message, provider_key);
            let fail_ms = unix_timestamp_ms().max(now_ms);
            record.state = "failed".into();
            if validated.provider_id == VARCO_3D_PROVIDER_ID
                && matches!(err.response_status, Some(400..=403 | 429))
            {
                record.actual_credits = Some(0);
            }
            record.generation = 2;
            record.updated_at_ms = fail_ms;
            record.terminal_reason = Some(safe_reason);
            if let Ok(mut fail_json) = serde_json::to_value(&record) {
                strip_forbidden_keys(&mut fail_json, &FORBIDDEN_3D_KEYS);
                let fail_ms_i64 = fail_ms.min(i64::MAX as u64) as i64;
                let _ = put_job_with_identity(
                    pool,
                    PutThreeDJobInput {
                        job_id: job_id.clone(),
                        user_id: user_id.to_string(),
                        idempotency_key_hash: idem_hash,
                        generation: 2,
                        state: "failed".into(),
                        created_at_ms: created_ms_i64,
                        updated_at_ms: fail_ms_i64,
                        record_json: fail_json,
                    },
                    ThreeDIdentityWrite::Delete,
                );
            }
            return Ok(provider_error_to_http_response(&err));
        }
    };

    let sealed = seal_provider_identity(state, &job_id, &submission.identity)
        .map_err(with_no_store_err)?;
    let done_ms = unix_timestamp_ms().max(now_ms);
    let done_ms_i64 = to_i64_ms(done_ms)?;
    record.provider_subscription_key_hash =
        Some(sha256_hex(submission.identity.subscription_key.as_bytes()));
    record.provider_task_id = Some(submission.identity.task_uuid);
    record.provider_request_id_hash = submission
        .provider_request_id
        .as_deref()
        .map(|s| sha256_hex(s.as_bytes()));
    record.state = "generating-geometry".into();
    record.generation = 3;
    record.updated_at_ms = done_ms;

    let mut final_json = serde_json::to_value(&record)
        .map_err(|_| with_no_store_err(ApiError::bad_request("3D 작업 직렬화에 실패했어요.")))?;
    strip_forbidden_keys(&mut final_json, &FORBIDDEN_3D_KEYS);

    // 단일 확정 tx: 소유권과 generation < EXCLUDED.generation RETURNING 매치 시에만 sealed_identity를 기록한다.
    let updated = put_job_with_identity(
        pool,
        PutThreeDJobInput {
            job_id: job_id.clone(),
            user_id: user_id.to_string(),
            idempotency_key_hash: idem_hash,
            generation: to_i32_gen(record.generation)?,
            state: "generating-geometry".into(),
            created_at_ms: created_ms_i64,
            updated_at_ms: done_ms_i64,
            record_json: final_json,
        },
        ThreeDIdentityWrite::Upsert {
            sealed_identity: sealed,
            updated_at_ms: done_ms_i64,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    let authoritative = match updated {
        Some(row) => row,
        None => get_job_by_id(pool, user_id, &job_id)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(|| {
                with_no_store_err(ApiError::conflict(
                    "STUDIO_3D_STALE_UPDATE",
                    "3D 작업 상태가 변경되었어요. 다시 조회해 주세요.",
                    None,
                ))
            })?,
    };
    Ok(private_no_store_json(
        202,
        &record_json_sanitized(&authoritative, done_ms),
    ))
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
    let _provider_key = require_provider_api_key(req).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let clean_id = job_id.trim();
    let now_ms = unix_timestamp_ms();
    let row = get_job_by_id(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    let projected = record_json_sanitized(&row, now_ms);
    if let Ok(rec) = serde_json::from_value::<ThreeDJobRecord>(projected.clone()) {
        if rec.is_terminal() {
            return Ok(private_no_store_json(200, &projected));
        }
    }
    let has_identity = check_provider_identity_exists(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .is_some();
    if !has_identity {
        return Err(pg17_feature_unavailable(
            "STUDIO_3D_PROVIDER_IDENTITY_UNAVAILABLE",
            "3D 공급자 작업 식별자를 찾을 수 없어요.",
        ));
    }
    // `pg_rw::studio_ai::three_d_jobs`는 `sealed_identity` 복호화용 읽기 헬퍼를 제공하지 않는다.
    Err(pg17_feature_unavailable(
        "STUDIO_3D_IDENTITY_READ_UNSUPPORTED",
        "PostgreSQL 직접 연결 모드에서는 봉인된 3D 공급자 식별자 복호화 조회가 아직 연결되지 않았어요.",
    ))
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
    let _provider_key = require_provider_api_key(req).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let clean_id = job_id.trim();
    let now_ms = unix_timestamp_ms();
    let row = get_job_by_id(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    let projected = record_json_sanitized(&row, now_ms);
    let job: ThreeDJobRecord = serde_json::from_value(projected.clone())
        .map_err(|_| with_no_store_err(ApiError::not_found("3D 생성 작업을 찾을 수 없어요.")))?;
    if job.is_terminal() {
        return Ok(private_no_store_json(200, &projected));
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
    let has_identity = check_provider_identity_exists(pool, user_id, clean_id)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .is_some();
    if !has_identity {
        return Err(pg17_feature_unavailable(
            "STUDIO_3D_PROVIDER_IDENTITY_UNAVAILABLE",
            "3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.",
        ));
    }
    Err(pg17_feature_unavailable(
        "STUDIO_3D_IDENTITY_READ_UNSUPPORTED",
        "PostgreSQL 직접 연결 모드에서는 원격 취소에 필요한 공급자 식별자 복호화 조회가 아직 연결되지 않았어요.",
    ))
}

pub(super) fn handle_get_artifact(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    revision_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx).map_err(with_no_store_err)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let clean_rev = revision_id.trim();
    if clean_rev.is_empty() || clean_rev.len() > 160 {
        return Err(with_no_store_err(ApiError::not_found(
            "3D 생성 아티팩트를 찾을 수 없어요.",
        )));
    }
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    let artifact = get_artifact_with_bytes(pool, user_id, clean_rev)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("3D 생성 아티팩트를 찾을 수 없어요.")))?;
    if sha256_hex(&artifact.bytes) != artifact.meta.content_hash_sha256 {
        return Err(pg17_feature_unavailable(
            "STUDIO_3D_ARTIFACT_STORAGE_UNAVAILABLE",
            "저장된 3D 아티팩트 무결성을 확인할 수 없어요.",
        ));
    }
    let raw_model_id = artifact
        .meta
        .revision_json
        .get("modelId")
        .and_then(Value::as_str)
        .unwrap_or("model");
    let safe_model_id: String = raw_model_id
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
    let safe_mime = match artifact.meta.mime_type.as_str() {
        "model/gltf-binary" => "model/gltf-binary",
        _ => "application/octet-stream",
    };
    let mut res = HttpResponse {
        status: 200,
        headers: vec![
            ("Content-Type".into(), safe_mime.into()),
            ("Content-Disposition".into(), disposition.into()),
            ("Cache-Control".into(), "private, no-store, max-age=0".into()),
            ("X-Content-Type-Options".into(), "nosniff".into()),
            ("X-Studio-Asset-Revision".into(), artifact.meta.revision_id.into()),
        ],
        body: ResponseBody::Bytes(Bytes::from(artifact.bytes)),
    };
    res.set_header("Content-Length", &artifact.meta.byte_length.to_string());
    Ok(res)
}

/// Rights BOM 발급 시 PG17에서 소유자 완료(`ready`) 작업을 메타만 조회한다(`artifact_bytes`/`sealed_identity` 미조회).
pub(super) fn find_ready_job_for_rights_bom(
    state: &CoreState,
    user_id: &str,
    requested_job_id: &str,
    normalized_out_hint: &str,
    raw_asset_id: &str,
) -> Result<Option<ThreeDJobRecord>, ApiError> {
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if !requested_job_id.is_empty() {
        let row = get_job_by_id(pool, user_id, requested_job_id)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(|| {
                with_no_store_err(ApiError::bad_request("요청한 3D 생성 작업을 찾을 수 없어요."))
            })?;
        let job: ThreeDJobRecord = serde_json::from_value(row.record_json).map_err(|_| {
            with_no_store_err(ApiError::bad_request("3D 생성 작업 정보를 읽을 수 없어요."))
        })?;
        if job.state != "ready" || job.artifact_revision.is_none() {
            return Err(with_no_store_err(ApiError::bad_request(
                "완료(ready) 상태이며 내부 아티팩트가 확정된 3D 작업만 증명할 수 있어요.",
            )));
        }
        return Ok(Some(job));
    }
    let rows = list_jobs_by_user(pool, user_id, MAX_LIST_RESULTS as i64)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    for row in rows {
        let Ok(job) = serde_json::from_value::<ThreeDJobRecord>(row.record_json) else {
            continue;
        };
        if job.state != "ready" {
            continue;
        }
        let Some(rev) = job.artifact_revision.as_ref() else {
            continue;
        };
        if (!normalized_out_hint.is_empty() && rev.content_hash_sha256 == normalized_out_hint)
            || (!raw_asset_id.is_empty() && (job.id == raw_asset_id || rev.id == raw_asset_id))
        {
            return Ok(Some(job));
        }
    }
    Err(with_no_store_err(ApiError::bad_request(
        "외부 AI 3D 에셋의 Rights BOM 증적은 본인 계정의 완료된 3D 생성 작업 원장(jobId)이 확인된 경우에만 발급할 수 있어요(Fail-Closed).",
    )))
}
