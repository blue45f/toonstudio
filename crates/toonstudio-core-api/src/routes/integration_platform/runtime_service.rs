#![forbid(unsafe_code)]
//! 외부 런타임 커넥터 서비스: 일일 UTC 할당량, 멱등성 영수증 펜스, 락 해제 상태의 외부 HTTP 실행.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::access_policy::{
    require_operator_credential_access, require_project_access, require_project_access_for_mode,
};
use super::runtime_action_types::RuntimeExecuteInput;
use super::runtime_connectors::{connector_status, connector_statuses, is_runtime_provider_id};
use super::runtime_providers::execute_provider;
use super::runtime_schema::{parse_execute_input, parse_receipt_query};
use super::runtime_transport::{ProviderError, ProviderExecutionResult};
use super::{
    env_non_empty, is_pg17_enabled, map_pg_rw_error, private_no_store_err, private_no_store_json,
    require_auth_user, require_pg_rw, sha256_canonical, unavailable, EnvLookup,
    IntegrationPlatformLedger, RuntimeReceiptRecord,
};
use crate::crypto::format_iso8601_utc;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{integration_platform as pg_ip, PgRwPool};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const DAILY_LIMIT_ENV: &str = "INTEGRATION_RUNTIME_DAILY_EXECUTIONS_PER_ACTOR";
pub(super) const DEFAULT_DAILY_LIMIT: usize = 100;
const MAXIMUM_DAILY_LIMIT: usize = 1_000;
const UTC_DAY_MS: u64 = 86_400_000;

pub(super) fn integration_runtime_digest(value: &Value) -> String {
    format!("sha256:{}", sha256_canonical(value))
}

pub(super) fn resolve_daily_limit(env: EnvLookup<'_>) -> Result<usize, ApiError> {
    let Some(raw) = env_non_empty(env, DAILY_LIMIT_ENV) else {
        return Ok(DEFAULT_DAILY_LIMIT);
    };
    let invalid = || {
        ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "integration_runtime_daily_limit_invalid",
                "message": "외부 연동 일일 실행 한도 설정이 올바르지 않아요.",
            }),
        )
    };
    if !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid());
    }
    let parsed = raw.parse::<usize>().map_err(|_| invalid())?;
    if !(1..=MAXIMUM_DAILY_LIMIT).contains(&parsed) {
        return Err(invalid());
    }
    Ok(parsed)
}

pub(super) fn utc_day_window(now_ms: u64) -> (u64, u64) {
    let start = (now_ms / UTC_DAY_MS) * UTC_DAY_MS;
    (start, start.saturating_add(UTC_DAY_MS))
}

pub(super) fn handle_connectors(
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let connectors: Vec<Value> = connector_statuses(env)
        .iter()
        .map(|item| item.to_json())
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "generatedAt": format_iso8601_utc(now_ms),
            "durability": "database-receipt",
            "connectors": connectors,
            "safety": {
                "explicitConfirmation": true,
                "idempotencyReceipt": true,
                "unofficialBrowserAutomation": false,
                "providerPasswordsAccepted": false,
            },
        }),
    ))
}

pub(super) fn receipt_record_to_json(rec: &pg_ip::IntegrationReceiptRecord) -> Value {
    json!({
        "projectId": rec.project_id,
        "mutationId": rec.mutation_id,
        "provider": rec.provider,
        "operation": rec.operation,
        "state": rec.state,
        "externalId": rec.external_id,
        "errorCode": rec.error_code,
        "response": rec.response,
        "createdAt": rec.created_at_iso,
        "updatedAt": rec.updated_at_iso,
    })
}

pub(super) fn handle_list_receipts_with_pool(
    state: &CoreState,
    pool: Option<&PgRwPool>,
    ledger: &Mutex<IntegrationPlatformLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_user_id = require_auth_user(ctx)?;
    let Some(pool) = pool else {
        return Err(unavailable());
    };
    let query = parse_receipt_query(req).map_err(private_no_store_err)?;
    require_project_access_for_mode(state, ledger, actor_user_id, &query.project_id, false, true)?;
    let items: Vec<Value> = pg_ip::list_receipts_for_actor(
        pool,
        &query.project_id,
        actor_user_id,
        query.limit,
    )
    .map_err(map_pg_rw_error)?
    .iter()
    .map(receipt_record_to_json)
    .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "generatedAt": format_iso8601_utc(now_ms),
            "receipts": items,
        }),
    ))
}

pub(super) fn handle_list_receipts(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    if is_pg17_enabled(state) {
        return handle_list_receipts_with_pool(
            state,
            state.pg_rw.as_deref(),
            ledger,
            req,
            ctx,
            now_ms,
        );
    }
    let actor_user_id = require_auth_user(ctx)?;
    let query = parse_receipt_query(req).map_err(private_no_store_err)?;
    require_project_access(state, ledger, actor_user_id, &query.project_id, false)?;

    let receipts = run_ledger(state, ledger, true, |data| {
        let mut matched: Vec<&RuntimeReceiptRecord> = data
            .receipts
            .values()
            .filter(|rec| {
                rec.project_id == query.project_id
                    && rec.actor_user_id == actor_user_id
                    && is_runtime_provider_id(&rec.provider)
            })
            .collect();
        matched.sort_by(|left, right| {
            right
                .updated_at_ms
                .cmp(&left.updated_at_ms)
                .then_with(|| right.created_at_ms.cmp(&left.created_at_ms))
                .then_with(|| left.mutation_id.cmp(&right.mutation_id))
        });
        let items: Vec<Value> = matched
            .into_iter()
            .take(query.limit)
            .map(|rec| {
                json!({
                    "projectId": rec.project_id,
                    "mutationId": rec.mutation_id,
                    "provider": rec.provider,
                    "operation": rec.operation,
                    "state": rec.state,
                    "externalId": rec.external_id,
                    "errorCode": rec.error_code,
                    "response": rec.response,
                    "createdAt": format_iso8601_utc(rec.created_at_ms),
                    "updatedAt": format_iso8601_utc(rec.updated_at_ms),
                })
            })
            .collect();
        Ok(Value::Array(items))
    })
    .map_err(private_no_store_err)?;

    Ok(private_no_store_json(
        200,
        &json!({
            "generatedAt": format_iso8601_utc(now_ms),
            "receipts": receipts,
        }),
    ))
}

fn not_configured_error(provider_id: &str) -> ApiError {
    private_no_store_err(ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": format!("{provider_id}_not_configured"),
            "message": "외부 공급자 실행 설정이 완료되지 않았어요.",
        }),
    ))
}

pub(super) fn daily_quota_exceeded_429(code: &str, limit: usize, reset_at_iso: &str) -> ApiError {
    private_no_store_err(ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "code": code,
            "message": "오늘 실행 가능한 외부 연동 횟수를 모두 사용했어요.",
            "limit": limit,
            "resetAt": reset_at_iso,
        }),
    ))
}

fn persistence_uncertain_502() -> ApiError {
    private_no_store_err(ApiError::new(
        502,
        json!({
            "statusCode": 502,
            "error": "Bad Gateway",
            "code": "external_receipt_persistence_failed",
            "state": "uncertain",
            "providerStatus": Value::Null,
            "message": "외부 서비스 결과가 불확실해요. 자동 재실행하지 말고 공급자 상태를 확인해 주세요.",
        }),
    ))
}

fn external_provider_error(code: String, status: Option<u16>, uncertain: bool) -> ApiError {
    let final_state = if uncertain { "uncertain" } else { "failed" };
    let message = if uncertain {
        "외부 서비스 결과가 불확실해요. 자동 재실행하지 말고 공급자 상태를 확인해 주세요."
    } else {
        "외부 서비스가 요청을 거부했어요. 입력과 공급자 권한을 확인해 주세요."
    };
    private_no_store_err(ApiError::new(
        502,
        json!({
            "statusCode": 502,
            "error": "Bad Gateway",
            "code": code,
            "state": final_state,
            "providerStatus": status,
            "message": message,
        }),
    ))
}

fn build_receipt_responses(
    input: &RuntimeExecuteInput,
    request_digest: &str,
    provider_id: &str,
    action_name: &str,
    now_ms: u64,
    provider_result: ProviderExecutionResult,
) -> (Value, Value, Option<String>) {
    let completed_iso = format_iso8601_utc(now_ms);
    let transient_result = provider_result.receipt_response.is_some();
    let live_response = json!({
        "schema": "toonstudio.integration-runtime-receipt/1",
        "state": "succeeded",
        "replayed": false,
        "completedAt": completed_iso,
        "projectId": input.project_id,
        "mutationId": input.mutation_id,
        "requestDigest": request_digest,
        "providerId": provider_id,
        "action": action_name,
        "externalId": provider_result.external_id,
        "transientResult": transient_result,
        "result": provider_result.response,
    });
    let durable_response = match provider_result.receipt_response {
        Some(redacted) => {
            let mut cloned = live_response.as_object().cloned().unwrap_or_default();
            cloned.insert("result".into(), redacted);
            Value::Object(cloned)
        }
        None => live_response.clone(),
    };
    (live_response, durable_response, provider_result.external_id)
}

fn truncate_error_code(code: &str) -> String {
    code.chars().take(160).collect()
}

pub(super) struct Pg17ExecuteParams<'a> {
    pub actor_user_id: &'a str,
    pub input: &'a RuntimeExecuteInput,
    pub request_digest: &'a str,
    pub provider_id: &'a str,
    pub action_name: &'a str,
    pub daily_limit: usize,
    pub window_start_ms: u64,
    pub env: EnvLookup<'a>,
    pub now_ms: u64,
}

pub(super) fn execute_with_pg17(
    state: &CoreState,
    pool: &PgRwPool,
    params: &Pg17ExecuteParams<'_>,
) -> Result<HttpResponse, ApiError> {
    // 1단계: 외부 HTTP 호출 전에 PG17 pending 영수증과 일일 할당량 펜스를 커밋한다.
    match pg_ip::begin_mutation(
        pool,
        &params.input.project_id,
        params.actor_user_id,
        &params.input.mutation_id,
        params.provider_id,
        params.action_name,
        params.request_digest,
        params.daily_limit,
        params.window_start_ms,
    )
    .map_err(map_pg_rw_error)?
    {
        pg_ip::BeginMutationOutcome::Proceed => {}
        pg_ip::BeginMutationOutcome::Replay { mut response, .. } => {
            if let Value::Object(ref mut map) = response {
                map.insert("replayed".into(), json!(true));
                return Ok(private_no_store_json(201, &response));
            }
            return Err(unavailable());
        }
        pg_ip::BeginMutationOutcome::DailyQuotaExceeded {
            code,
            limit,
            reset_at_iso,
        } => {
            return Err(daily_quota_exceeded_429(code, limit, &reset_at_iso));
        }
    }

    // 2단계: DB 트랜잭션·락이 완전히 해제된 상태에서 외부 HTTP 실행.
    let execution = execute_provider(&params.input.request, params.env, state.outbound.as_ref());

    // 3단계: WHERE state = 'pending' 펜스로 영수증을 최종 확정한다.
    match execution {
        Ok(provider_result) => {
            let (live_response, durable_response, ext_id) = build_receipt_responses(
                params.input,
                params.request_digest,
                params.provider_id,
                params.action_name,
                params.now_ms,
                provider_result,
            );
            let persisted = pg_ip::finalize_mutation(
                pool,
                &params.input.project_id,
                params.actor_user_id,
                &params.input.mutation_id,
                pg_ip::FinalizeMutationOutcome::Succeeded {
                    external_id: ext_id.clone(),
                    response: durable_response,
                },
            );
            if !matches!(persisted, Ok(true)) {
                let _ = pg_ip::finalize_mutation(
                    pool,
                    &params.input.project_id,
                    params.actor_user_id,
                    &params.input.mutation_id,
                    pg_ip::FinalizeMutationOutcome::Uncertain {
                        external_id: ext_id,
                        error_code: "external_receipt_persistence_failed".into(),
                    },
                );
                return Err(persistence_uncertain_502());
            }
            Ok(private_no_store_json(201, &live_response))
        }
        Err(ProviderError::Configuration {
            provider_id: missing_id,
        }) => {
            let code = format!("{missing_id}_not_configured");
            let _ = pg_ip::finalize_mutation(
                pool,
                &params.input.project_id,
                params.actor_user_id,
                &params.input.mutation_id,
                pg_ip::FinalizeMutationOutcome::Failed {
                    external_id: None,
                    error_code: truncate_error_code(&code),
                },
            );
            Err(not_configured_error(missing_id))
        }
        Err(ProviderError::External {
            code,
            status,
            uncertain,
        }) => {
            let outcome = if uncertain {
                pg_ip::FinalizeMutationOutcome::Uncertain {
                    external_id: None,
                    error_code: truncate_error_code(&code),
                }
            } else {
                pg_ip::FinalizeMutationOutcome::Failed {
                    external_id: None,
                    error_code: truncate_error_code(&code),
                }
            };
            let _ = pg_ip::finalize_mutation(
                pool,
                &params.input.project_id,
                params.actor_user_id,
                &params.input.mutation_id,
                outcome,
            );
            Err(external_provider_error(code, status, uncertain))
        }
    }
}

pub(super) fn handle_execute(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_user_id = require_auth_user(ctx)?;
    let pg17_enabled = is_pg17_enabled(state);
    if pg17_enabled {
        let _ = require_pg_rw(state)?;
    }
    let input = parse_execute_input(req).map_err(private_no_store_err)?;
    let provider_id = input.request.provider_id();
    let action_name = input.request.action_name();
    let connector =
        connector_status(provider_id, env).ok_or_else(|| not_configured_error(provider_id))?;

    require_project_access(
        state,
        ledger,
        actor_user_id,
        &input.project_id,
        connector.writes_external_state,
    )?;
    require_operator_credential_access(
        state,
        ctx,
        env,
        &input.project_id,
        &input.request,
        &connector,
    )?;

    let request_digest = integration_runtime_digest(&json!({
        "projectId": input.project_id,
        "request": input.request.to_canonical_value(),
    }));

    if input.dry_run {
        let notice = if connector.configured {
            "Dry run only. No external request was sent and no receipt was written."
        } else {
            "Dry run only. Operator configuration is incomplete, so live execution remains closed."
        };
        return Ok(private_no_store_json(
            201,
            &json!({
                "schema": "toonstudio.integration-runtime-plan/1",
                "state": "planned",
                "generatedAt": format_iso8601_utc(now_ms),
                "projectId": input.project_id,
                "mutationId": input.mutation_id,
                "requestDigest": request_digest,
                "providerId": provider_id,
                "action": action_name,
                "configured": connector.configured,
                "executable": connector.configured,
                "writesExternalState": connector.writes_external_state,
                "executionMode": connector.execution_mode,
                "missingConfigurationCount": connector.missing_configuration_count,
                "notice": notice,
            }),
        ));
    }

    if !connector.configured {
        return Err(not_configured_error(provider_id));
    }

    let daily_limit = resolve_daily_limit(env).map_err(private_no_store_err)?;
    let (window_start_ms, window_reset_ms) = utc_day_window(now_ms);

    if pg17_enabled {
        let pool = require_pg_rw(state)?;
        return execute_with_pg17(
            state,
            pool,
            &Pg17ExecuteParams {
                actor_user_id,
                input: &input,
                request_digest: &request_digest,
                provider_id,
                action_name,
                daily_limit,
                window_start_ms,
                env,
                now_ms,
            },
        );
    }

    let receipt_key = IntegrationPlatformLedger::receipt_key(
        &input.project_id,
        actor_user_id,
        &input.mutation_id,
    );

    // 1단계: 멱등성·할당량 펜스를 확인하고 pending 영수증을 커밋한 뒤 즉시 락을 해제한다.
    let begin_out = run_ledger(state, ledger, false, |data| {
        if let Some(existing) = data.receipts.get_mut(&receipt_key) {
            if existing.request_digest != request_digest {
                return Err(ApiError::conflict(
                    "idempotency_key_reuse",
                    "같은 외부 연동 요청 ID가 다른 내용에 사용됐어요.",
                    None,
                ));
            }
            match existing.state.as_str() {
                "succeeded" => {
                    let Some(replay) = existing.response.clone() else {
                        return Err(unavailable());
                    };
                    return Ok(json!({ "replay": replay }));
                }
                "pending" | "uncertain" => {
                    let state_name = existing.state.clone();
                    let msg = if state_name == "uncertain" {
                        "외부 서비스 처리 결과가 불확실해요. 공급자 상태를 확인한 뒤 새 요청 ID로 재조정해 주세요."
                    } else {
                        "같은 외부 연동 요청이 아직 처리 중이에요."
                    };
                    return Err(ApiError::conflict(
                        &format!("integration_{state_name}"),
                        msg,
                        Some(json!({
                            "state": state_name,
                            "externalId": existing.external_id,
                        })),
                    ));
                }
                _ => {
                    // failed 상태는 동일 mutationId·동일 requestDigest로 재시도를 허용한다.
                    existing.state = "pending".to_string();
                    existing.external_id = None;
                    existing.response = None;
                    existing.error_code = None;
                    existing.updated_at_ms = now_ms;
                    return Ok(json!({ "replay": Value::Null }));
                }
            }
        }

        let usage = data
            .receipts
            .values()
            .filter(|rec| {
                rec.actor_user_id == actor_user_id
                    && is_runtime_provider_id(&rec.provider)
                    && rec.created_at_ms >= window_start_ms
            })
            .count();
        if usage >= daily_limit {
            return Err(daily_quota_exceeded_429(
                pg_ip::DAILY_QUOTA_EXCEEDED_CODE,
                daily_limit,
                &format_iso8601_utc(window_reset_ms),
            ));
        }

        data.receipts.insert(
            receipt_key.clone(),
            RuntimeReceiptRecord {
                project_id: input.project_id.clone(),
                actor_user_id: actor_user_id.to_string(),
                mutation_id: input.mutation_id.clone(),
                provider: provider_id.to_string(),
                operation: action_name.to_string(),
                request_digest: request_digest.clone(),
                state: "pending".to_string(),
                external_id: None,
                error_code: None,
                response: None,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
        );
        Ok(json!({ "replay": Value::Null }))
    })
    .map_err(private_no_store_err)?;

    if let Some(Value::Object(mut replay)) = begin_out.get("replay").cloned() {
        replay.insert("replayed".into(), json!(true));
        return Ok(private_no_store_json(201, &Value::Object(replay)));
    }

    // 2단계: Mutex<IntegrationPlatformLedger> 및 저널 락이 완전히 해제된 상태에서 외부 HTTP 실행.
    let execution = execute_provider(&input.request, env, state.outbound.as_ref());

    // 3단계: 실행 결과에 따라 영수증을 succeeded / failed / uncertain으로 확정한다.
    match execution {
        Ok(provider_result) => {
            let (live_response, durable_response, ext_id) = build_receipt_responses(
                &input,
                &request_digest,
                provider_id,
                action_name,
                now_ms,
                provider_result,
            );
            let persisted = run_ledger(state, ledger, false, |data| {
                let Some(rec) = data.receipts.get_mut(&receipt_key) else {
                    return Err(unavailable());
                };
                if rec.state != "pending" {
                    return Err(unavailable());
                }
                rec.state = "succeeded".to_string();
                rec.external_id = ext_id.clone();
                rec.response = Some(durable_response.clone());
                rec.error_code = None;
                rec.updated_at_ms = now_ms;
                Ok(Value::Null)
            });
            if persisted.is_err() {
                let _ = run_ledger(state, ledger, false, |data| {
                    if let Some(rec) = data.receipts.get_mut(&receipt_key) {
                        if rec.state == "pending" {
                            rec.state = "uncertain".to_string();
                            rec.external_id = ext_id.clone();
                            rec.response = None;
                            rec.error_code = Some("external_receipt_persistence_failed".into());
                            rec.updated_at_ms = now_ms;
                        }
                    }
                    Ok(Value::Null)
                });
                return Err(persistence_uncertain_502());
            }
            Ok(private_no_store_json(201, &live_response))
        }
        Err(ProviderError::Configuration {
            provider_id: missing_id,
        }) => {
            let code = format!("{missing_id}_not_configured");
            let _ = run_ledger(state, ledger, false, |data| {
                if let Some(rec) = data.receipts.get_mut(&receipt_key) {
                    if rec.state == "pending" {
                        rec.state = "failed".to_string();
                        rec.external_id = None;
                        rec.response = None;
                        rec.error_code = Some(truncate_error_code(&code));
                        rec.updated_at_ms = now_ms;
                    }
                }
                Ok(Value::Null)
            });
            Err(not_configured_error(missing_id))
        }
        Err(ProviderError::External {
            code,
            status,
            uncertain,
        }) => {
            let final_state = if uncertain { "uncertain" } else { "failed" };
            let _ = run_ledger(state, ledger, false, |data| {
                if let Some(rec) = data.receipts.get_mut(&receipt_key) {
                    if rec.state == "pending" {
                        rec.state = final_state.to_string();
                        rec.external_id = None;
                        rec.response = None;
                        rec.error_code = Some(truncate_error_code(&code));
                        rec.updated_at_ms = now_ms;
                    }
                }
                Ok(Value::Null)
            });
            Err(external_provider_error(code, status, uncertain))
        }
    }
}
