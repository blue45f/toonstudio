#![forbid(unsafe_code)]
//! 창작 지능 유료 실행 승인(일일 한도·전역 예산·15분 멱등 영수증) 및 인메모리 고정 윈도 요청 제한기.

use std::collections::{BTreeMap, HashMap};
use std::net::IpAddr;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    env_trimmed, is_production_env, valid_idempotency_key_format, CreatorIntelligenceLedger,
};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::HttpRequest;
use crate::routes::domain_store::Ledger;
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError};

pub(super) const DAY_MS: u64 = 24 * 60 * 60 * 1_000;
pub(super) const RECEIPT_TTL_MS: u64 = 15 * 60 * 1_000;
pub(super) const RECEIPT_CAPACITY: usize = 40_000;
pub(super) const FREE_REF_LIMIT: u32 = 30;
pub(super) const FREE_REF_WINDOW_MS: u64 = 60_000;
pub(super) const CUSTOM_VOICE_LIMIT: u32 = 120;
pub(super) const CUSTOM_VOICE_WINDOW_MS: u64 = 60_000;
const EPHEMERAL_LIMITER_CAPACITY: usize = 10_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum PaidOperation {
    Voice,
    VoiceClone,
    SoundEffect,
    Translation,
    MeshCreate,
    SafeSearch,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct PaidPolicy {
    pub user_daily_requests: u32,
    pub global_daily_requests: u32,
    #[allow(dead_code)]
    pub cost_units: u32,
}

impl PaidOperation {
    pub(super) const fn as_str(self) -> &'static str {
        match self {
            Self::Voice => "voice",
            Self::VoiceClone => "voice-clone",
            Self::SoundEffect => "sound-effect",
            Self::Translation => "translation",
            Self::MeshCreate => "mesh-create",
            Self::SafeSearch => "safe-search",
        }
    }

    pub(super) const fn policy(self) -> PaidPolicy {
        match self {
            Self::Voice => PaidPolicy {
                user_daily_requests: 120,
                global_daily_requests: 20_000,
                cost_units: 1,
            },
            Self::VoiceClone => PaidPolicy {
                user_daily_requests: 3,
                global_daily_requests: 500,
                cost_units: 10,
            },
            Self::SoundEffect => PaidPolicy {
                user_daily_requests: 24,
                global_daily_requests: 2_000,
                cost_units: 8,
            },
            Self::Translation => PaidPolicy {
                user_daily_requests: 200,
                global_daily_requests: 50_000,
                cost_units: 1,
            },
            Self::MeshCreate => PaidPolicy {
                user_daily_requests: 8,
                global_daily_requests: 1_000,
                cost_units: 25,
            },
            Self::SafeSearch => PaidPolicy {
                user_daily_requests: 100,
                global_daily_requests: 25_000,
                cost_units: 1,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct PaidReceiptRecord {
    pub request_fingerprint: String,
    pub expires_at_ms: u64,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct DailyCounterRecord {
    pub count: u32,
    pub expires_at_ms: u64,
}

#[derive(Debug, Default)]
pub(super) struct PaidAdmissionState {
    pub(super) receipts: BTreeMap<String, PaidReceiptRecord>,
    pub(super) user_daily: BTreeMap<String, DailyCounterRecord>,
    pub(super) global_daily: BTreeMap<String, DailyCounterRecord>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct LimiterBucket {
    count: u32,
    expires_at_ms: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct FixedWindowLimiter {
    buckets: HashMap<String, LimiterBucket>,
}

impl FixedWindowLimiter {
    pub(super) fn consume(
        &mut self,
        key: &str,
        limit: u32,
        window_ms: u64,
        now_ms: u64,
    ) -> Result<(), u64> {
        if self.buckets.len() >= EPHEMERAL_LIMITER_CAPACITY {
            self.buckets.retain(|_, b| b.expires_at_ms > now_ms);
            if self.buckets.len() >= EPHEMERAL_LIMITER_CAPACITY && !self.buckets.contains_key(key) {
                return Err(window_ms);
            }
        }
        let entry = self
            .buckets
            .entry(key.to_string())
            .or_insert(LimiterBucket {
                count: 0,
                expires_at_ms: now_ms.saturating_add(window_ms),
            });
        if entry.expires_at_ms <= now_ms {
            entry.count = 0;
            entry.expires_at_ms = now_ms.saturating_add(window_ms);
        }
        if entry.count >= limit {
            return Err(entry.expires_at_ms.saturating_sub(now_ms).max(1));
        }
        entry.count = entry.count.saturating_add(1);
        Ok(())
    }
}

pub(super) fn enforce_free_reference_limit(
    state: &CoreState,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<(), ApiError> {
    let ip = resolve_rate_limit_client_ip(req, peer, &state.config)
        .unwrap_or_else(|| "unknown".to_string());
    let key = format!("creator-intelligence-free-reference:{ip}");
    let now_ms = unix_timestamp_ms();
    let mut guard = state
        .creator_intelligence_runtime
        .lock()
        .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
    if let Err(remaining_ms) = guard.free_reference_limiter.consume(
        &key,
        FREE_REF_LIMIT,
        FREE_REF_WINDOW_MS,
        now_ms,
    ) {
        let retry_secs = remaining_ms.div_ceil(1_000).max(1);
        let mut err = ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "rate_limited",
                "message": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
                "retryAfterSeconds": retry_secs,
            }),
        );
        err.headers
            .push(("Retry-After".to_string(), retry_secs.to_string()));
        return Err(err);
    }
    Ok(())
}

pub(super) fn enforce_custom_voice_user_limit(
    state: &CoreState,
    owner_id: &str,
) -> Result<(), ApiError> {
    let key = format!("custom-voice:{owner_id}");
    let now_ms = unix_timestamp_ms();
    let mut guard = state
        .creator_intelligence_runtime
        .lock()
        .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
    if let Err(remaining_ms) = guard.custom_voice_limiter.consume(
        &key,
        CUSTOM_VOICE_LIMIT,
        CUSTOM_VOICE_WINDOW_MS,
        now_ms,
    ) {
        let retry_secs = remaining_ms.div_ceil(1_000).max(1);
        let mut err = ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "rate_limited",
                "message": "잠시 뒤 다시 시도하세요.",
                "retryAfterSeconds": retry_secs,
            }),
        );
        err.headers
            .push(("Retry-After".to_string(), retry_secs.to_string()));
        return Err(err);
    }
    Ok(())
}

pub(super) fn paid_execution_enabled(state: &CoreState) -> bool {
    let configured = env_trimmed("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED");
    if configured == "true" {
        return true;
    }
    if configured == "false" {
        return false;
    }
    !is_production_env(state)
}

pub(super) fn paid_execution_status(state: &CoreState) -> Value {
    let enabled = paid_execution_enabled(state);
    let distributed = state.config.pg_write_settings.is_some();
    json!({
        "enabled": enabled,
        "distributed": distributed,
        "requiresAuthentication": true,
        "requiresIdempotencyKey": true,
        "failClosedInProduction": true,
        "reason": if enabled { "ready" } else { "disabled" },
    })
}

pub(super) fn admission_error(
    status: u16,
    code: &str,
    message: &str,
    retry_after_ms: Option<u64>,
) -> ApiError {
    let mut body = json!({
        "statusCode": status,
        "error": crate::http_types::reason_phrase(status),
        "code": code,
        "message": message,
        "retryAfterMs": retry_after_ms,
    });
    let mut err = ApiError::new(status, Value::Null);
    if let Some(ms) = retry_after_ms {
        let secs = ms.div_ceil(1_000).max(1);
        if let Value::Object(ref mut map) = body {
            map.insert("retryAfterSeconds".to_string(), json!(secs));
        }
        if status == 429 || status == 503 {
            err.headers
                .push(("Retry-After".to_string(), secs.to_string()));
        }
    }
    err.body = body;
    err
}

pub(super) enum PaidOpError {
    PreProvider(ApiError),
    PostDispatch(ApiError),
}

enum ReserveDecision {
    Reserved,
    Rejected(ApiError),
}

fn cleanup_expired_receipts(receipts: &mut BTreeMap<String, PaidReceiptRecord>, now_ms: u64) {
    receipts.retain(|_, r| r.expires_at_ms > now_ms);
    while receipts.len() >= RECEIPT_CAPACITY {
        let Some(oldest_key) = receipts
            .iter()
            .min_by_key(|(_, r)| r.expires_at_ms)
            .map(|(k, _)| k.clone())
        else {
            break;
        };
        receipts.remove(&oldest_key);
    }
}

fn cleanup_expired_counters(counters: &mut BTreeMap<String, DailyCounterRecord>, now_ms: u64) {
    counters.retain(|_, c| c.expires_at_ms > now_ms && c.count > 0);
}

fn increment_daily(
    counters: &mut BTreeMap<String, DailyCounterRecord>,
    key: String,
    now_ms: u64,
) {
    let entry = counters.entry(key).or_insert(DailyCounterRecord {
        count: 0,
        expires_at_ms: now_ms.saturating_add(DAY_MS),
    });
    if entry.expires_at_ms <= now_ms {
        entry.count = 0;
        entry.expires_at_ms = now_ms.saturating_add(DAY_MS);
    }
    entry.count = entry.count.saturating_add(1);
}

fn decrement_daily(counters: &mut BTreeMap<String, DailyCounterRecord>, key: &str) {
    let remove = if let Some(entry) = counters.get_mut(key) {
        entry.count = entry.count.saturating_sub(1);
        entry.count == 0
    } else {
        false
    };
    if remove {
        counters.remove(key);
    }
}

#[allow(clippy::too_many_arguments)]
fn reserve_paid_slot(
    receipts: &mut BTreeMap<String, PaidReceiptRecord>,
    user_daily: &mut BTreeMap<String, DailyCounterRecord>,
    global_daily: &mut BTreeMap<String, DailyCounterRecord>,
    policy: PaidPolicy,
    receipt_id: &str,
    req_fp: &str,
    user_counter_key: &str,
    global_counter_key: &str,
    now_ms: u64,
) -> ReserveDecision {
    cleanup_expired_receipts(receipts, now_ms);
    cleanup_expired_counters(user_daily, now_ms);
    cleanup_expired_counters(global_daily, now_ms);

    if let Some(existing) = receipts.get(receipt_id) {
        if existing.request_fingerprint != req_fp {
            return ReserveDecision::Rejected(admission_error(
                409,
                "creator_intelligence_idempotency_conflict",
                "같은 요청 식별자가 다른 입력에 재사용됐어요. 새 요청으로 다시 실행하세요.",
                None,
            ));
        }
        let remaining = existing.expires_at_ms.saturating_sub(now_ms);
        return ReserveDecision::Rejected(admission_error(
            409,
            "creator_intelligence_duplicate_request",
            "동일한 유료 AI 요청이 이미 처리 중이거나 완료됐어요. 자동으로 다시 보내지 않았어요.",
            Some(remaining),
        ));
    }

    if let Some(user_c) = user_daily.get(user_counter_key) {
        if user_c.expires_at_ms > now_ms && user_c.count >= policy.user_daily_requests {
            let remaining = user_c.expires_at_ms.saturating_sub(now_ms);
            return ReserveDecision::Rejected(admission_error(
                429,
                "creator_intelligence_rate_limited",
                "이 AI 기능의 오늘 사용 한도에 도달했어요.",
                Some(remaining),
            ));
        }
    }
    if let Some(global_c) = global_daily.get(global_counter_key) {
        if global_c.expires_at_ms > now_ms && global_c.count >= policy.global_daily_requests {
            let remaining = global_c.expires_at_ms.saturating_sub(now_ms);
            return ReserveDecision::Rejected(admission_error(
                503,
                "creator_intelligence_global_budget_exhausted",
                "서비스의 오늘 AI 비용 보호 한도에 도달했어요.",
                Some(remaining),
            ));
        }
    }

    receipts.insert(
        receipt_id.to_string(),
        PaidReceiptRecord {
            request_fingerprint: req_fp.to_string(),
            expires_at_ms: now_ms.saturating_add(RECEIPT_TTL_MS),
            state: "pending".to_string(),
        },
    );
    increment_daily(user_daily, user_counter_key.to_string(), now_ms);
    increment_daily(global_daily, global_counter_key.to_string(), now_ms);
    ReserveDecision::Reserved
}

fn complete_paid_slot(receipts: &mut BTreeMap<String, PaidReceiptRecord>, receipt_id: &str) {
    if let Some(receipt) = receipts.get_mut(receipt_id) {
        receipt.state = "completed".to_string();
    }
}

fn rollback_paid_slot(
    receipts: &mut BTreeMap<String, PaidReceiptRecord>,
    user_daily: &mut BTreeMap<String, DailyCounterRecord>,
    global_daily: &mut BTreeMap<String, DailyCounterRecord>,
    receipt_id: &str,
    user_counter_key: &str,
    global_counter_key: &str,
) {
    if receipts.get(receipt_id).is_some_and(|r| r.state == "pending") {
        receipts.remove(receipt_id);
        decrement_daily(user_daily, user_counter_key);
        decrement_daily(global_daily, global_counter_key);
    }
}

/// 1) 짧은 락 안에서 멱등 영수증(pending)과 일일 사용자·전역 한도를 원자 예약하고 즉시 락을 해제한다.
///    - `rust-pg17-runtime`(또는 PG17 활성 모드)에서는 NestJS `localReceipts`·`localLimiter`와 동일하게
///      단일 인스턴스 프로세스 로컬 `creator_intelligence_runtime.paid_admission`만 사용해 `journal.run`을 건드리지 않는다.
///    - `rust-standalone`에서는 기존 WAL 원장(`ledger`) 영속성을 그대로 유지한다.
/// 2) 락 밖에서 외부 공급자 호출을 실행한다.
/// 3) 성공 시 completed 확정, 공급자 호출 전 입력/설정 오류 시 영수증·한도 원복, 호출 후 오류 시 중복 과금 방지를 위해 pending 유지.
pub(super) fn execute_paid<T, F>(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    operation: PaidOperation,
    user_id: &str,
    raw_idempotency_key: Option<&str>,
    request_payload: &Value,
    run: F,
) -> Result<T, ApiError>
where
    F: FnOnce() -> Result<T, PaidOpError>,
{
    if !paid_execution_enabled(state) {
        return Err(admission_error(
            503,
            "creator_intelligence_paid_execution_disabled",
            "운영자가 이 유료 AI 기능을 아직 활성화하지 않았어요.",
            None,
        ));
    }
    let key = raw_idempotency_key.map(str::trim).unwrap_or("");
    if !valid_idempotency_key_format(key) {
        return Err(admission_error(
            400,
            "creator_intelligence_idempotency_key_required",
            "중복 과금을 막으려면 요청 식별자가 필요해요. 페이지를 새로고침한 뒤 다시 시도하세요.",
            None,
        ));
    }

    let policy = operation.policy();
    let user_fp = sha256_hex(user_id.as_bytes());
    let key_fp = sha256_hex(key.as_bytes());
    let fp_json = serde_json::to_string(&json!({
        "operation": operation.as_str(),
        "user": user_fp,
        "request": request_payload,
    }))
    .unwrap_or_default();
    let req_fp = format!("sha256:{}", sha256_hex(fp_json.as_bytes()));
    let receipt_id = format!("ci:{}:{user_fp}:{key_fp}", operation.as_str());
    let user_counter_key = format!("ci:{}:user:{user_fp}", operation.as_str());
    let global_counter_key = format!("ci:{}:global", operation.as_str());
    let now_ms = unix_timestamp_ms();
    let use_ephemeral = state.config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
        || state.config.is_pg17_domain_enabled("creator-intelligence");

    let decision = if use_ephemeral {
        let mut rt = state
            .creator_intelligence_runtime
            .lock()
            .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
        let paid = &mut rt.paid_admission;
        reserve_paid_slot(
            &mut paid.receipts,
            &mut paid.user_daily,
            &mut paid.global_daily,
            policy,
            &receipt_id,
            &req_fp,
            &user_counter_key,
            &global_counter_key,
            now_ms,
        )
    } else {
        state.journal.run(state, ledger, false, || {
            let mut data = ledger
                .lock()
                .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
            let data = &mut *data;
            Ok(reserve_paid_slot(
                &mut data.paid_receipts,
                &mut data.paid_user_daily,
                &mut data.paid_global_daily,
                policy,
                &receipt_id,
                &req_fp,
                &user_counter_key,
                &global_counter_key,
                now_ms,
            ))
        })?
    };

    if let ReserveDecision::Rejected(err) = decision {
        return Err(err);
    }

    match run() {
        Ok(result) => {
            if use_ephemeral {
                if let Ok(mut rt) = state.creator_intelligence_runtime.lock() {
                    complete_paid_slot(&mut rt.paid_admission.receipts, &receipt_id);
                }
            } else {
                let _ = state.journal.run(state, ledger, false, || {
                    let mut data = ledger
                        .lock()
                        .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
                    complete_paid_slot(&mut data.paid_receipts, &receipt_id);
                    Ok(())
                });
            }
            Ok(result)
        }
        Err(PaidOpError::PreProvider(err)) => {
            if use_ephemeral {
                if let Ok(mut rt) = state.creator_intelligence_runtime.lock() {
                    let paid = &mut rt.paid_admission;
                    rollback_paid_slot(
                        &mut paid.receipts,
                        &mut paid.user_daily,
                        &mut paid.global_daily,
                        &receipt_id,
                        &user_counter_key,
                        &global_counter_key,
                    );
                }
            } else {
                let _ = state.journal.run(state, ledger, false, || {
                    let mut data = ledger
                        .lock()
                        .map_err(|_| database_unavailable_503(CreatorIntelligenceLedger::NAME))?;
                    let data = &mut *data;
                    rollback_paid_slot(
                        &mut data.paid_receipts,
                        &mut data.paid_user_daily,
                        &mut data.paid_global_daily,
                        &receipt_id,
                        &user_counter_key,
                        &global_counter_key,
                    );
                    Ok(())
                });
            }
            Err(err)
        }
        Err(PaidOpError::PostDispatch(err)) => Err(err),
    }
}
