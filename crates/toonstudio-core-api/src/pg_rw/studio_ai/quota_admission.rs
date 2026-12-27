#![forbid(unsafe_code)]
//! Studio AI 쿼터·사용량 원장·입장 게이트·멱등 영수증 저장소
//! (`0001`/`0014`/`0018`/`0019`/`0028`/`0056`/`0060`/`0114`/`0115`/`0135`).
//!
//! - `studio_ai_daily_quota` / `studio_ai_global_daily_quota`: `"usageDay"`는 PG `date`, 시각 컬럼은 `timestamptz`.
//! - `studio_ai_usage_ledger`: 11개 provider, 7개 task, 7개 status, `attemptCount` 1..=9, `reservedTokens >= 0`.
//! - `studio_ai_request_gate`: `leaseTokenHash`는 SHA-256 32B로만 저장하며 원본 토큰을 DTO/로그에 노출하지 않음.
//! - `studio_ai_request_receipt`: `attemptCount` 0..=9, `pg_advisory_xact_lock(hashtextextended($1, 761903441))`.
//! - 모든 트랜잭션은 외부 LLM HTTP 호출 시작 전 종료됨.

use std::fmt;

use serde::{Deserialize, Serialize};
use tokio_postgres::Row;

use crate::crypto::{base64url_encode, random_bytes, sha256};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::{
    decode_err, is_utc_day_key, map_ai_pg_error, require_non_empty_id, require_user_id,
    INVALID_INPUT_MSG,
};

pub const STUDIO_AI_PROVIDERS: [&str; 11] = [
    "gemini", "qwen", "groq", "sambanova", "zai", "mistral", "cloudflare", "openrouter",
    "siliconflow", "deepseek", "anthropic",
];
pub const STUDIO_AI_TASKS: [&str; 7] = [
    "assistant", "composition", "scenario", "translation", "dialogue", "palette", "image",
];
pub const STUDIO_AI_USAGE_STATUSES: [&str; 7] = [
    "success", "client_aborted", "timeout", "provider_rate_limited", "provider_error",
    "network_error", "content_filtered",
];
pub const STUDIO_AI_RECEIPT_STATUSES: [&str; 4] = ["admitted", "sent", "succeeded", "ambiguous"];

pub const STUDIO_AI_RECEIPT_LOCK_SEED: i64 = 761_903_441;
pub const STUDIO_AI_SHA256_BYTES: usize = 32;
pub const STUDIO_AI_MIN_LEDGER_ATTEMPT: i32 = 1;
pub const STUDIO_AI_MIN_RECEIPT_ATTEMPT: i32 = 0;
pub const STUDIO_AI_MAX_PROVIDER_ATTEMPTS: i32 = 9;
pub const STUDIO_AI_MODEL_MAX_CHARS: usize = 200;
pub const STUDIO_AI_MIN_LEASE_TOKEN_LEN: usize = 32;
pub const STUDIO_AI_MAX_REQUEST_LIMIT: i32 = 10_000;
pub const STUDIO_AI_MIN_WINDOW_MS: i32 = 1_000;
pub const STUDIO_AI_MAX_WINDOW_MS: i32 = 3_600_000;
pub const STUDIO_AI_MIN_LEASE_MS: i32 = 5_000;
pub const STUDIO_AI_MAX_LEASE_MS: i32 = 300_000;
pub const STUDIO_AI_LEASE_GRACE_MS: i32 = 15_000;
pub const STUDIO_AI_RECEIPT_RETENTION_MS: i32 = 1_800_000;
pub const STUDIO_AI_PREMIUM_PROVIDER: &str = "anthropic";
pub const STUDIO_AI_IMAGE_TASK: &str = "image";

const LOCK_USER_RECEIPTS_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 761903441))"#;
const SELECT_UTC_USAGE_DAY_SQL: &str = r#"SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date::text AS "usageDay""#;
const SELECT_GLOBAL_DAILY_QUOTA_SQL: &str = r#"SELECT "usageDay"::text, "requestCount"::integer, "tokenCount"::bigint, "reservedTokens"::bigint, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_ai_global_daily_quota WHERE "usageDay" = $1::text::date LIMIT 1"#;
const SELECT_USER_DAILY_QUOTA_SQL: &str = r#"SELECT "usageDay"::text, "requestCount"::integer, "tokenCount"::bigint, "reservedTokens"::bigint, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_ai_daily_quota WHERE "userId" = $1::text AND "usageDay" = $2::text::date LIMIT 1"#;

const SELECT_PREMIUM_BUDGET_USAGE_SQL: &str = r#"WITH day_start AS (SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'UTC' AS "startedAt"),
readiness AS (SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c WHERE c.conrelid = to_regclass('public.studio_ai_usage_ledger') AND c.conname = 'studio_ai_usage_provider_check' AND c.contype = 'c' AND c.convalidated AND position($2::text IN pg_catalog.pg_get_constraintdef(c.oid, true)) > 0)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a WHERE a.attrelid = to_regclass('public.studio_ai_usage_ledger') AND a.attname = 'reservedTokens' AND NOT a.attisdropped) AS "ledgerReady"),
usage AS (SELECT COUNT(*) FILTER (WHERE l."userId" = $1::text AND l.status <> 'provider_rate_limited')::integer AS "userRequests",
  COUNT(*) FILTER (WHERE l.status <> 'provider_rate_limited')::integer AS "globalRequests",
  COALESCE(SUM(CASE WHEN l."totalTokens" IS NOT NULL THEN l."totalTokens" WHEN l."promptTokens" IS NOT NULL OR l."completionTokens" IS NOT NULL THEN COALESCE(l."promptTokens", 0) + COALESCE(l."completionTokens", 0) WHEN l.status = 'provider_rate_limited' THEN 0 ELSE COALESCE((to_jsonb(l) ->> 'reservedTokens')::bigint, $4::bigint) END), 0)::bigint AS "globalTokens"
  FROM studio_ai_usage_ledger AS l, day_start WHERE l.provider = $3::text AND l."startedAt" >= day_start."startedAt")
SELECT readiness."ledgerReady", usage."userRequests", usage."globalRequests", usage."globalTokens" FROM readiness, usage"#;

const SELECT_IMAGE_BUDGET_USAGE_SQL: &str = r#"WITH day_start AS (SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'UTC' AS "startedAt"),
readiness AS (SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c WHERE c.conrelid = to_regclass('public.studio_ai_usage_ledger') AND c.conname = 'studio_ai_usage_task_check' AND c.contype = 'c' AND c.convalidated AND position($2::text IN pg_catalog.pg_get_constraintdef(c.oid, true)) > 0) AS "ledgerReady"),
usage AS (SELECT COUNT(*) FILTER (WHERE l."userId" = $1::text AND l.status NOT IN ('provider_rate_limited', 'content_filtered'))::integer AS "userImages",
  COALESCE(SUM(CASE WHEN l.model = ANY($4::text[]) THEN $5::integer ELSE 1 END) FILTER (WHERE l.status NOT IN ('provider_rate_limited', 'content_filtered')), 0)::integer AS "globalUnits"
  FROM studio_ai_usage_ledger AS l, day_start WHERE l.task = $3::text AND l."startedAt" >= day_start."startedAt")
SELECT readiness."ledgerReady", usage."userImages", usage."globalUnits" FROM readiness, usage"#;

const RESERVE_GLOBAL_QUOTA_SQL: &str = r#"INSERT INTO studio_ai_global_daily_quota ("usageDay", "requestCount", "tokenCount", "reservedTokens", "createdAt", "updatedAt")
SELECT $1::text::date, 1, 0, $2::bigint, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP WHERE $3::integer >= 1 AND $2::bigint <= $4::bigint
ON CONFLICT ("usageDay") DO UPDATE SET "requestCount" = studio_ai_global_daily_quota."requestCount" + 1, "reservedTokens" = studio_ai_global_daily_quota."reservedTokens" + $2::bigint, "updatedAt" = CURRENT_TIMESTAMP
WHERE studio_ai_global_daily_quota."requestCount" < $3::integer AND studio_ai_global_daily_quota."tokenCount" + studio_ai_global_daily_quota."reservedTokens" + $2::bigint <= $4::bigint
RETURNING "usageDay"::text"#;

const RESERVE_USER_QUOTA_SQL: &str = r#"INSERT INTO studio_ai_daily_quota ("userId", "usageDay", "requestCount", "tokenCount", "reservedTokens", "createdAt", "updatedAt")
SELECT $1::text, $2::text::date, 1, 0, $3::bigint, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP WHERE $4::integer >= 1 AND $3::bigint <= $5::bigint
ON CONFLICT ("userId", "usageDay") DO UPDATE SET "requestCount" = studio_ai_daily_quota."requestCount" + 1, "reservedTokens" = studio_ai_daily_quota."reservedTokens" + $3::bigint, "updatedAt" = CURRENT_TIMESTAMP
WHERE studio_ai_daily_quota."requestCount" < $4::integer AND studio_ai_daily_quota."tokenCount" + studio_ai_daily_quota."reservedTokens" + $3::bigint <= $5::bigint
RETURNING "usageDay"::text"#;

const SETTLE_GLOBAL_QUOTA_SQL: &str = r#"UPDATE studio_ai_global_daily_quota SET "reservedTokens" = "reservedTokens" - $2::bigint, "tokenCount" = "tokenCount" + $3::bigint, "updatedAt" = CURRENT_TIMESTAMP WHERE "usageDay" = $1::text::date AND "reservedTokens" >= $2::bigint RETURNING "usageDay"::text"#;
const SETTLE_USER_QUOTA_SQL: &str = r#"UPDATE studio_ai_daily_quota SET "reservedTokens" = "reservedTokens" - $3::bigint, "tokenCount" = "tokenCount" + $4::bigint, "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = $1::text AND "usageDay" = $2::text::date AND "reservedTokens" >= $3::bigint RETURNING "userId"::text"#;
const INSERT_LEDGER_SQL: &str = r#"INSERT INTO studio_ai_usage_ledger ("userId", task, provider, model, "attemptCount", status, "promptTokens", "completionTokens", "totalTokens", "reservedTokens", "startedAt", "finishedAt", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer, $6::text, $7::integer, $8::integer, $9::integer, $10::integer, $11::text::timestamptz, $12::text::timestamptz, CURRENT_TIMESTAMP)
RETURNING id::bigint"#;

const DELETE_EXPIRED_RECEIPTS_SQL: &str = r#"DELETE FROM "studio_ai_request_receipt" WHERE "userId" = $1::text AND "expiresAt" <= clock_timestamp()"#;
const FIND_RECEIPT_CONFLICT_SQL: &str = r#"SELECT ("userKeyHash" = $2::bytea) AS "sameKey", ("requestHash" = $3::bytea) AS "sameRequest", "status"::text AS "status" FROM "studio_ai_request_receipt" WHERE "userId" = $1::text AND ("userKeyHash" = $2::bytea OR "requestHash" = $3::bytea) ORDER BY ("userKeyHash" = $2::bytea) DESC LIMIT 1"#;
const CONSUME_RATE_LIMIT_SQL: &str = r#"INSERT INTO "studio_ai_request_gate" ("userId", "requestTimes", "leaseFence", "createdAt", "updatedAt")
VALUES ($1::text, ARRAY[clock_timestamp()]::timestamptz[], 0, clock_timestamp(), clock_timestamp())
ON CONFLICT ("userId") DO UPDATE SET "requestTimes" = ARRAY(SELECT r."at" FROM unnest("studio_ai_request_gate"."requestTimes" || EXCLUDED."requestTimes") AS r("at") WHERE r."at" > (EXCLUDED."requestTimes")[1] - ($2::integer * interval '1 millisecond') ORDER BY r."at"), "updatedAt" = EXCLUDED."updatedAt"
WHERE (SELECT count(*) FROM unnest("studio_ai_request_gate"."requestTimes") AS e("at") WHERE e."at" > (EXCLUDED."requestTimes")[1] - ($2::integer * interval '1 millisecond')) < $3::integer
RETURNING cardinality("requestTimes")::integer"#;

const ACQUIRE_LEASE_SQL: &str = r#"UPDATE "studio_ai_request_gate" SET "leaseTokenHash" = $2::bytea, "leaseFence" = "leaseFence" + 1, "leaseExpiresAt" = clock_timestamp() + ($3::integer * interval '1 millisecond'), "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND ("leaseTokenHash" IS NULL OR "leaseExpiresAt" <= clock_timestamp()) RETURNING "leaseFence"::bigint, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO "studio_ai_request_receipt" ("userKeyHash", "userId", "requestHash", "leaseFence", "status", "attemptCount", "expiresAt", "createdAt", "updatedAt") VALUES ($1::bytea, $2::text, $3::bytea, $4::bigint, 'admitted', 0, $5::text::timestamptz, clock_timestamp(), clock_timestamp()) RETURNING "leaseFence"::bigint"#;
const CLAIM_CREATIVE_ASSIST_RECEIPT_SQL: &str = r#"INSERT INTO "studio_ai_request_receipt" ("userId", "userKeyHash", "requestHash", "leaseFence", "status", "expiresAt") VALUES ($1::text, $2::bytea, $3::bytea, $4::bigint, 'admitted', clock_timestamp() + ($5::integer * interval '1 millisecond')) ON CONFLICT DO NOTHING RETURNING "leaseFence"::bigint"#;
const RENEW_LEASE_SQL: &str = r#"UPDATE "studio_ai_request_gate" SET "leaseExpiresAt" = clock_timestamp() + ($4::integer * interval '1 millisecond'), "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND "leaseTokenHash" = $2::bytea AND "leaseFence" = $3::bigint AND "leaseExpiresAt" > clock_timestamp() RETURNING "leaseFence"::bigint, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const RELEASE_LEASE_SQL: &str = r#"UPDATE "studio_ai_request_gate" SET "leaseTokenHash" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND "leaseTokenHash" = $2::bytea AND "leaseFence" = $3::bigint RETURNING "userId"::text"#;
const MARK_RECEIPT_SENT_SQL: &str = r#"UPDATE "studio_ai_request_receipt" SET "status" = 'sent', "attemptCount" = "attemptCount" + 1, "expiresAt" = clock_timestamp() + ($5::integer * interval '1 millisecond'), "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND "userKeyHash" = $2::bytea AND "requestHash" = $3::bytea AND "leaseFence" = $4::bigint AND "status" IN ('admitted', 'sent') AND "expiresAt" > clock_timestamp() AND "attemptCount" < 2 RETURNING "leaseFence"::bigint"#;
const MARK_RECEIPT_SUCCEEDED_SQL: &str = r#"UPDATE "studio_ai_request_receipt" SET "status" = 'succeeded', "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND "userKeyHash" = $2::bytea AND "requestHash" = $3::bytea AND "leaseFence" = $4::bigint AND "status" = 'sent' RETURNING "leaseFence"::bigint"#;
const MARK_RECEIPT_AMBIGUOUS_SQL: &str = r#"UPDATE "studio_ai_request_receipt" SET "status" = 'ambiguous', "updatedAt" = clock_timestamp() WHERE "userId" = $1::text AND "userKeyHash" = $2::bytea AND "requestHash" = $3::bytea AND "leaseFence" = $4::bigint AND "status" = 'sent' RETURNING "leaseFence"::bigint"#;
const DELETE_ADMITTED_RECEIPT_SQL: &str = r#"DELETE FROM "studio_ai_request_receipt" WHERE "userId" = $1::text AND "userKeyHash" = $2::bytea AND "requestHash" = $3::bytea AND "leaseFence" = $4::bigint AND "status" = 'admitted' RETURNING "leaseFence"::bigint"#;
const DELETE_SENT_RECEIPT_SQL: &str = r#"DELETE FROM "studio_ai_request_receipt" WHERE "userId" = $1::text AND "userKeyHash" = $2::bytea AND "requestHash" = $3::bytea AND "leaseFence" = $4::bigint AND "status" = 'sent' RETURNING "leaseFence"::bigint"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyQuotaSnapshot {
    pub usage_day: String,
    pub request_count: i32,
    pub token_count: i64,
    pub reserved_tokens: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiumBudgetUsage {
    pub ledger_ready: bool,
    pub user_requests: i32,
    pub global_requests: i32,
    pub global_tokens: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageBudgetUsage {
    pub ledger_ready: bool,
    pub user_images: i32,
    pub global_units: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuotaLimits {
    pub daily_requests: i32,
    pub daily_tokens: i64,
    pub global_daily_requests: i32,
    pub global_daily_tokens: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReserveQuotaInput {
    pub user_id: String,
    pub reserved_tokens: i64,
    pub limits: QuotaLimits,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum QuotaReservationOutcome {
    Allowed { usage_day: String },
    Denied,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinalizeQuotaInput {
    pub user_id: String,
    pub usage_day: String,
    pub reserved_tokens: i64,
    pub charged_tokens: i64,
    pub task: String,
    pub provider: String,
    pub model: String,
    pub attempt_count: i32,
    pub status: String,
    pub prompt_tokens: Option<i32>,
    pub completion_tokens: Option<i32>,
    pub total_tokens: Option<i32>,
    pub ledger_reserved_tokens: Option<i32>,
    pub started_at: String,
    pub finished_at: String,
}

/// 프로세스 내부 리스 핸들. `Serialize`를 구현하지 않으며 `Debug`에서도 토큰을 가린다.
#[derive(Clone, PartialEq, Eq)]
pub struct AdmissionLeaseSecret {
    token: String,
    pub fence: i64,
    pub expires_at: String,
}

impl AdmissionLeaseSecret {
    pub fn token(&self) -> &str {
        &self.token
    }
    pub fn view(&self) -> AdmissionLeaseView {
        AdmissionLeaseView { fence: self.fence, expires_at: self.expires_at.clone() }
    }
}

impl fmt::Debug for AdmissionLeaseSecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AdmissionLeaseSecret")
            .field("token", &"[REDACTED]")
            .field("fence", &self.fence)
            .field("expires_at", &self.expires_at)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdmissionLeaseView {
    pub fence: i64,
    pub expires_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IdempotencyConflictReason {
    KeyReusedWithDifferentRequest,
    RequestAdmitted,
    RequestSent,
    RequestAmbiguous,
    RequestSucceeded,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AcquireAdmissionInput {
    pub user_id: String,
    pub user_key_hash: [u8; STUDIO_AI_SHA256_BYTES],
    pub request_hash: [u8; STUDIO_AI_SHA256_BYTES],
    pub request_limit: i32,
    pub window_ms: i32,
    pub lease_ms: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AdmissionOutcome {
    Acquired { lease: AdmissionLeaseSecret },
    RateLimited,
    Busy,
    IdempotencyConflict { reason: IdempotencyConflictReason },
}

#[derive(Clone, PartialEq, Eq)]
pub struct LeaseIdentityInput {
    pub user_id: String,
    pub token: String,
    pub fence: i64,
}

impl fmt::Debug for LeaseIdentityInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LeaseIdentityInput")
            .field("user_id", &self.user_id)
            .field("token", &"[REDACTED]")
            .field("fence", &self.fence)
            .finish()
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct RenewLeaseInput {
    pub identity: LeaseIdentityInput,
    pub lease_ms: i32,
}

impl fmt::Debug for RenewLeaseInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RenewLeaseInput")
            .field("identity", &self.identity)
            .field("lease_ms", &self.lease_ms)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReceiptMutationInput {
    pub user_id: String,
    pub user_key_hash: [u8; STUDIO_AI_SHA256_BYTES],
    pub request_hash: [u8; STUDIO_AI_SHA256_BYTES],
    pub fence: i64,
}

pub fn is_valid_provider(value: &str) -> bool {
    STUDIO_AI_PROVIDERS.contains(&value)
}
pub fn is_valid_task(value: &str) -> bool {
    STUDIO_AI_TASKS.contains(&value)
}
pub fn is_valid_usage_status(value: &str) -> bool {
    STUDIO_AI_USAGE_STATUSES.contains(&value)
}
pub fn is_valid_receipt_status(value: &str) -> bool {
    STUDIO_AI_RECEIPT_STATUSES.contains(&value)
}

pub fn hash_lease_token(token: &str) -> Result<[u8; STUDIO_AI_SHA256_BYTES], PgRwError> {
    if token.len() < STUDIO_AI_MIN_LEASE_TOKEN_LEN || token.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(sha256(token.as_bytes()))
}

fn generate_lease_token() -> Result<String, PgRwError> {
    let raw = random_bytes(STUDIO_AI_SHA256_BYTES)
        .map_err(|_| PgRwError::Unavailable("리스 토큰을 생성하지 못했어요.".into()))?;
    Ok(base64url_encode(&raw))
}

fn validate_non_neg_i32(val: i32, label: &str) -> Result<i32, PgRwError> {
    (val >= 0).then_some(val).ok_or_else(|| PgRwError::BadRequest(format!("{label} 값은 0 이상이어야 해요.")))
}

fn validate_opt_non_neg_i32(val: Option<i32>, label: &str) -> Result<Option<i32>, PgRwError> {
    val.map(|v| validate_non_neg_i32(v, label)).transpose()
}

fn validate_non_neg_i64(val: i64, label: &str) -> Result<i64, PgRwError> {
    (val >= 0).then_some(val).ok_or_else(|| PgRwError::BadRequest(format!("{label} 값은 0 이상이어야 해요.")))
}

fn validate_bounded_i32(val: i32, min: i32, max: i32, label: &str) -> Result<i32, PgRwError> {
    (min..=max).contains(&val).then_some(val).ok_or_else(|| {
        PgRwError::BadRequest(format!("{label} 값은 {min}..={max} 범위여야 해요."))
    })
}

fn validate_model_name(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if !(1..=STUDIO_AI_MODEL_MAX_CHARS).contains(&trimmed.chars().count())
        || trimmed.chars().any(char::is_control)
    {
        return Err(PgRwError::BadRequest("model 이름이 올바르지 않아요.".into()));
    }
    Ok(trimmed.to_string())
}

fn map_conflict_reason(row: &Row) -> Result<IdempotencyConflictReason, PgRwError> {
    let same_key: bool = row.try_get(0).map_err(decode_err)?;
    let same_req: bool = row.try_get(1).map_err(decode_err)?;
    let status: String = row.try_get(2).map_err(decode_err)?;
    if same_key && !same_req {
        return Ok(IdempotencyConflictReason::KeyReusedWithDifferentRequest);
    }
    Ok(match status.as_str() {
        "admitted" => IdempotencyConflictReason::RequestAdmitted,
        "sent" => IdempotencyConflictReason::RequestSent,
        "ambiguous" => IdempotencyConflictReason::RequestAmbiguous,
        _ => IdempotencyConflictReason::RequestSucceeded,
    })
}

fn decode_quota_snapshot(row: &Row) -> Result<DailyQuotaSnapshot, PgRwError> {
    Ok(DailyQuotaSnapshot {
        usage_day: row.try_get(0).map_err(decode_err)?,
        request_count: row.try_get(1).map_err(decode_err)?,
        token_count: row.try_get(2).map_err(decode_err)?,
        reserved_tokens: row.try_get(3).map_err(decode_err)?,
        updated_at: row.try_get(4).map_err(decode_err)?,
    })
}

pub async fn read_user_daily_quota_client(
    client: &PgRwClient<'_>,
    user_id: &str,
    usage_day: &str,
) -> Result<Option<DailyQuotaSnapshot>, PgRwError> {
    let uid = require_user_id(user_id)?;
    if !is_utc_day_key(usage_day) {
        return Err(PgRwError::BadRequest("usageDay 형식이 올바르지 않아요.".into()));
    }
    let row = client
        .query_opt(SELECT_USER_DAILY_QUOTA_SQL, &[&uid, &usage_day])
        .await
        .map_err(map_ai_pg_error)?;
    row.as_ref().map(decode_quota_snapshot).transpose()
}

pub fn read_global_daily_quota(
    pool: &PgRwPool,
    usage_day: &str,
) -> Result<Option<DailyQuotaSnapshot>, PgRwError> {
    if !is_utc_day_key(usage_day) {
        return Err(PgRwError::BadRequest("usageDay 형식이 올바르지 않아요.".into()));
    }
    let day = usage_day.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_GLOBAL_DAILY_QUOTA_SQL, &[&day])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_quota_snapshot).transpose()
        })
    })
}

pub fn read_user_daily_quota(
    pool: &PgRwPool,
    user_id: &str,
    usage_day: &str,
) -> Result<Option<DailyQuotaSnapshot>, PgRwError> {
    let uid = require_user_id(user_id)?;
    if !is_utc_day_key(usage_day) {
        return Err(PgRwError::BadRequest("usageDay 형식이 올바르지 않아요.".into()));
    }
    let day = usage_day.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move { read_user_daily_quota_client(&client, &uid, &day).await })
    })
}

pub fn read_premium_budget_usage(
    pool: &PgRwPool,
    user_id: &str,
    fallback_tokens: i64,
) -> Result<PremiumBudgetUsage, PgRwError> {
    let uid = require_user_id(user_id)?;
    let fallback = validate_non_neg_i64(fallback_tokens, "fallbackTokens")?;
    let quoted_provider = format!("'{STUDIO_AI_PREMIUM_PROVIDER}'");
    let provider = STUDIO_AI_PREMIUM_PROVIDER.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_PREMIUM_BUDGET_USAGE_SQL, &[&uid, &quoted_provider, &provider, &fallback])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(INVALID_INPUT_MSG.into()))?;
            Ok(PremiumBudgetUsage {
                ledger_ready: row.try_get::<_, Option<bool>>(0).map_err(decode_err)?.unwrap_or(false),
                user_requests: row.try_get::<_, Option<i32>>(1).map_err(decode_err)?.unwrap_or(0),
                global_requests: row.try_get::<_, Option<i32>>(2).map_err(decode_err)?.unwrap_or(0),
                global_tokens: row.try_get::<_, Option<i64>>(3).map_err(decode_err)?.unwrap_or(0),
            })
        })
    })
}

pub fn read_image_budget_usage(
    pool: &PgRwPool,
    user_id: &str,
    reference_models: Vec<String>,
    reference_units: i32,
) -> Result<ImageBudgetUsage, PgRwError> {
    let uid = require_user_id(user_id)?;
    let units = validate_bounded_i32(reference_units, 1, 100, "referenceUnits")?;
    let quoted_task = format!("'{STUDIO_AI_IMAGE_TASK}'");
    let task = STUDIO_AI_IMAGE_TASK.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_IMAGE_BUDGET_USAGE_SQL, &[&uid, &quoted_task, &task, &reference_models, &units])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(INVALID_INPUT_MSG.into()))?;
            Ok(ImageBudgetUsage {
                ledger_ready: row.try_get::<_, Option<bool>>(0).map_err(decode_err)?.unwrap_or(false),
                user_images: row.try_get::<_, Option<i32>>(1).map_err(decode_err)?.unwrap_or(0),
                global_units: row.try_get::<_, Option<i32>>(2).map_err(decode_err)?.unwrap_or(0),
            })
        })
    })
}

/// 짧은 트랜잭션에서 전역 일일 한도를 먼저 예약한 뒤 사용자 한도를 예약한다.
/// 전역 거절은 `Ok(Denied)`, 사용자 거절은 `Err(RateLimited)`를 반환해 전역 예약을 즉시 롤백한다.
pub fn reserve_daily_quota(
    pool: &PgRwPool,
    input: ReserveQuotaInput,
) -> Result<QuotaReservationOutcome, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let reserved = validate_non_neg_i64(input.reserved_tokens, "reservedTokens")?;
    let daily_req = validate_non_neg_i32(input.limits.daily_requests, "dailyRequests")?;
    let daily_tok = validate_non_neg_i64(input.limits.daily_tokens, "dailyTokens")?;
    let global_req = validate_non_neg_i32(input.limits.global_daily_requests, "globalDailyRequests")?;
    let global_tok = validate_non_neg_i64(input.limits.global_daily_tokens, "globalDailyTokens")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let day_row = tx
                .query_opt(SELECT_UTC_USAGE_DAY_SQL, &[])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("UTC 기준일을 확인하지 못했어요.".into()))?;
            let usage_day: String = day_row.try_get(0).map_err(decode_err)?;
            if tx
                .query_opt(RESERVE_GLOBAL_QUOTA_SQL, &[&usage_day, &reserved, &global_req, &global_tok])
                .await
                .map_err(map_ai_pg_error)?
                .is_none()
            {
                return Ok(QuotaReservationOutcome::Denied);
            }
            if tx
                .query_opt(RESERVE_USER_QUOTA_SQL, &[&uid, &usage_day, &reserved, &daily_req, &daily_tok])
                .await
                .map_err(map_ai_pg_error)?
                .is_none()
            {
                return Err(PgRwError::RateLimited("일일 AI 사용 한도에 도달했어요.".into()));
            }
            Ok(QuotaReservationOutcome::Allowed { usage_day })
        })
    })
}

/// 짧은 트랜잭션에서 전역/사용자 예약 토큰을 정산하고 사용량 원장 행을 기록한다.
pub fn finalize_daily_quota_and_ledger(
    pool: &PgRwPool,
    input: FinalizeQuotaInput,
) -> Result<i64, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    if !is_utc_day_key(&input.usage_day) {
        return Err(PgRwError::BadRequest("usageDay 형식이 올바르지 않아요.".into()));
    }
    let reserved = validate_non_neg_i64(input.reserved_tokens, "reservedTokens")?;
    let charged = validate_non_neg_i64(input.charged_tokens, "chargedTokens")?;
    if !is_valid_task(&input.task) || !is_valid_provider(&input.provider) || !is_valid_usage_status(&input.status) {
        return Err(PgRwError::BadRequest("허용되지 않은 AI 원장 분류 값이에요.".into()));
    }
    let model = validate_model_name(&input.model)?;
    let attempts = validate_bounded_i32(input.attempt_count, STUDIO_AI_MIN_LEDGER_ATTEMPT, STUDIO_AI_MAX_PROVIDER_ATTEMPTS, "attemptCount")?;
    let prompt_tokens = validate_opt_non_neg_i32(input.prompt_tokens, "promptTokens")?;
    let completion_tokens = validate_opt_non_neg_i32(input.completion_tokens, "completionTokens")?;
    let total_tokens = validate_opt_non_neg_i32(input.total_tokens, "totalTokens")?;
    let ledger_reserved = validate_opt_non_neg_i32(input.ledger_reserved_tokens, "reservedTokens")?;
    let started_at = require_non_empty_id(&input.started_at, "startedAt")?;
    let finished_at = require_non_empty_id(&input.finished_at, "finishedAt")?;
    let (day, task, provider, status) = (input.usage_day, input.task, input.provider, input.status);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.query_opt(SETTLE_GLOBAL_QUOTA_SQL, &[&day, &reserved, &charged])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("전역 쿼터 예약을 찾지 못했어요.".into()))?;
            tx.query_opt(SETTLE_USER_QUOTA_SQL, &[&uid, &day, &reserved, &charged])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("사용자 쿼터 예약을 찾지 못했어요.".into()))?;
            let row = tx
                .query_opt(
                    INSERT_LEDGER_SQL,
                    &[&uid, &task, &provider, &model, &attempts, &status, &prompt_tokens, &completion_tokens, &total_tokens, &ledger_reserved, &started_at, &finished_at],
                )
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("사용량 원장 기록에 실패했어요.".into()))?;
            row.try_get(0).map_err(decode_err)
        })
    })
}

/// 짧은 트랜잭션에서 멱등 영수증·속도 제한·단일 실행 리스를 원자적으로 획득한다.
pub fn acquire_admission(
    pool: &PgRwPool,
    input: AcquireAdmissionInput,
) -> Result<AdmissionOutcome, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let limit = validate_bounded_i32(input.request_limit, 1, STUDIO_AI_MAX_REQUEST_LIMIT, "requestLimit")?;
    let window_ms = validate_bounded_i32(input.window_ms, STUDIO_AI_MIN_WINDOW_MS, STUDIO_AI_MAX_WINDOW_MS, "windowMs")?;
    let lease_ms = validate_bounded_i32(input.lease_ms, STUDIO_AI_MIN_LEASE_MS, STUDIO_AI_MAX_LEASE_MS, "leaseMs")?;
    let token = generate_lease_token()?;
    let token_hash = hash_lease_token(&token)?.to_vec();
    let (user_key_hash, request_hash) = (input.user_key_hash.to_vec(), input.request_hash.to_vec());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(LOCK_USER_RECEIPTS_SQL, &[&uid]).await.map_err(map_ai_pg_error)?;
            tx.execute(DELETE_EXPIRED_RECEIPTS_SQL, &[&uid]).await.map_err(map_ai_pg_error)?;
            if let Some(row) = tx
                .query_opt(FIND_RECEIPT_CONFLICT_SQL, &[&uid, &user_key_hash, &request_hash])
                .await
                .map_err(map_ai_pg_error)?
            {
                return Ok(AdmissionOutcome::IdempotencyConflict { reason: map_conflict_reason(&row)? });
            }
            if tx
                .query_opt(CONSUME_RATE_LIMIT_SQL, &[&uid, &window_ms, &limit])
                .await
                .map_err(map_ai_pg_error)?
                .is_none()
            {
                return Ok(AdmissionOutcome::RateLimited);
            }
            let Some(lease_row) = tx
                .query_opt(ACQUIRE_LEASE_SQL, &[&uid, &token_hash, &lease_ms])
                .await
                .map_err(map_ai_pg_error)?
            else {
                return Ok(AdmissionOutcome::Busy);
            };
            let fence: i64 = lease_row.try_get(0).map_err(decode_err)?;
            let expires_at: String = lease_row.try_get(1).map_err(decode_err)?;
            tx.query_opt(INSERT_RECEIPT_SQL, &[&user_key_hash, &uid, &request_hash, &fence, &expires_at])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("입장 영수증 저장에 실패했어요.".into()))?;
            Ok(AdmissionOutcome::Acquired { lease: AdmissionLeaseSecret { token, fence, expires_at } })
        })
    })
}

pub fn claim_creative_assist_receipt(
    pool: &PgRwPool,
    input: ReceiptMutationInput,
) -> Result<Option<IdempotencyConflictReason>, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let fence = validate_non_neg_i64(input.fence, "leaseFence")?;
    let (user_key_hash, request_hash) = (input.user_key_hash.to_vec(), input.request_hash.to_vec());
    let grace = STUDIO_AI_LEASE_GRACE_MS;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(LOCK_USER_RECEIPTS_SQL, &[&uid]).await.map_err(map_ai_pg_error)?;
            tx.execute(DELETE_EXPIRED_RECEIPTS_SQL, &[&uid]).await.map_err(map_ai_pg_error)?;
            if tx
                .query_opt(CLAIM_CREATIVE_ASSIST_RECEIPT_SQL, &[&uid, &user_key_hash, &request_hash, &fence, &grace])
                .await
                .map_err(map_ai_pg_error)?
                .is_some()
            {
                return Ok(None);
            }
            let row = tx
                .query_opt(FIND_RECEIPT_CONFLICT_SQL, &[&uid, &user_key_hash, &request_hash])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("창작 작업 영수증을 확인하지 못했어요.".into()))?;
            map_conflict_reason(&row).map(Some)
        })
    })
}

pub fn renew_lease(pool: &PgRwPool, input: RenewLeaseInput) -> Result<Option<AdmissionLeaseView>, PgRwError> {
    let uid = require_user_id(&input.identity.user_id)?;
    let token_hash = hash_lease_token(&input.identity.token)?.to_vec();
    let fence = validate_non_neg_i64(input.identity.fence, "leaseFence")?;
    let lease_ms = validate_bounded_i32(input.lease_ms, STUDIO_AI_MIN_LEASE_MS, STUDIO_AI_MAX_LEASE_MS, "leaseMs")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(RENEW_LEASE_SQL, &[&uid, &token_hash, &fence, &lease_ms]).await.map_err(map_ai_pg_error)?;
            match row {
                Some(r) => Ok(Some(AdmissionLeaseView { fence: r.try_get(0).map_err(decode_err)?, expires_at: r.try_get(1).map_err(decode_err)? })),
                None => Ok(None),
            }
        })
    })
}

pub fn release_lease(pool: &PgRwPool, input: LeaseIdentityInput) -> Result<bool, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let token_hash = hash_lease_token(&input.token)?.to_vec();
    let fence = validate_non_neg_i64(input.fence, "leaseFence")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            Ok(tx.query_opt(RELEASE_LEASE_SQL, &[&uid, &token_hash, &fence]).await.map_err(map_ai_pg_error)?.is_some())
        })
    })
}

fn mutate_receipt(pool: &PgRwPool, sql: &'static str, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let fence = validate_non_neg_i64(input.fence, "leaseFence")?;
    let (user_key_hash, request_hash) = (input.user_key_hash.to_vec(), input.request_hash.to_vec());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            Ok(tx.query_opt(sql, &[&uid, &user_key_hash, &request_hash, &fence]).await.map_err(map_ai_pg_error)?.is_some())
        })
    })
}

pub fn mark_receipt_sent(pool: &PgRwPool, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let fence = validate_non_neg_i64(input.fence, "leaseFence")?;
    let (user_key_hash, request_hash) = (input.user_key_hash.to_vec(), input.request_hash.to_vec());
    let retention = STUDIO_AI_RECEIPT_RETENTION_MS;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            Ok(tx.query_opt(MARK_RECEIPT_SENT_SQL, &[&uid, &user_key_hash, &request_hash, &fence, &retention]).await.map_err(map_ai_pg_error)?.is_some())
        })
    })
}

pub fn mark_receipt_succeeded(pool: &PgRwPool, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    mutate_receipt(pool, MARK_RECEIPT_SUCCEEDED_SQL, input)
}
pub fn mark_receipt_ambiguous(pool: &PgRwPool, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    mutate_receipt(pool, MARK_RECEIPT_AMBIGUOUS_SQL, input)
}
pub fn abandon_receipt_before_send(pool: &PgRwPool, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    mutate_receipt(pool, DELETE_ADMITTED_RECEIPT_SQL, input)
}
pub fn abandon_receipt_safe_rejection(pool: &PgRwPool, input: ReceiptMutationInput) -> Result<bool, PgRwError> {
    mutate_receipt(pool, DELETE_SENT_RECEIPT_SQL, input)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_column_in_projections, assert_no_runtime_ddl,
        assert_no_secret_fields_in_json, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_sql_hygiene_allowlists_and_secret_omission() {
        for (sql, params) in [
            (SELECT_UTC_USAGE_DAY_SQL, 0), (SELECT_GLOBAL_DAILY_QUOTA_SQL, 1),
            (SELECT_USER_DAILY_QUOTA_SQL, 2), (SELECT_PREMIUM_BUDGET_USAGE_SQL, 4),
            (SELECT_IMAGE_BUDGET_USAGE_SQL, 5),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["leaseTokenHash", "requestTimes"]);
        }
        for (sql, params) in [
            (LOCK_USER_RECEIPTS_SQL, 1), (RESERVE_GLOBAL_QUOTA_SQL, 4), (RESERVE_USER_QUOTA_SQL, 5),
            (SETTLE_GLOBAL_QUOTA_SQL, 3), (SETTLE_USER_QUOTA_SQL, 4), (INSERT_LEDGER_SQL, 12),
            (DELETE_EXPIRED_RECEIPTS_SQL, 1), (FIND_RECEIPT_CONFLICT_SQL, 3),
            (CONSUME_RATE_LIMIT_SQL, 3), (ACQUIRE_LEASE_SQL, 3), (INSERT_RECEIPT_SQL, 5),
            (CLAIM_CREATIVE_ASSIST_RECEIPT_SQL, 5), (RENEW_LEASE_SQL, 4), (RELEASE_LEASE_SQL, 3),
            (MARK_RECEIPT_SENT_SQL, 5), (MARK_RECEIPT_SUCCEEDED_SQL, 4),
            (MARK_RECEIPT_AMBIGUOUS_SQL, 4), (DELETE_ADMITTED_RECEIPT_SQL, 4),
            (DELETE_SENT_RECEIPT_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["leaseTokenHash"]);
        }
        assert_eq!(STUDIO_AI_PROVIDERS.len(), 11);
        assert!(is_valid_provider("anthropic") && is_valid_provider("siliconflow") && !is_valid_provider("openai"));
        assert_eq!(STUDIO_AI_TASKS.len(), 7);
        assert!(is_valid_task("image") && is_valid_task("assistant") && !is_valid_task("video"));
        const { assert!(STUDIO_AI_MIN_LEDGER_ATTEMPT == 1 && STUDIO_AI_MAX_PROVIDER_ATTEMPTS == 9 && STUDIO_AI_MIN_RECEIPT_ATTEMPT == 0); }
        assert!(LOCK_USER_RECEIPTS_SQL.contains("761903441"));
        assert!(SELECT_USER_DAILY_QUOTA_SQL.contains("::text::date") && RESERVE_GLOBAL_QUOTA_SQL.contains("::text::date"));
        let lease = AdmissionLeaseSecret { token: "a".repeat(32), fence: 7, expires_at: "2026-12-27T12:00:00.000Z".into() };
        assert!(!format!("{lease:?}").contains(&"a".repeat(16)));
        assert_no_secret_fields_in_json(&serde_json::to_value(lease.view()).unwrap(), &["token", "leaseTokenHash", "lease_token_hash"]);
        assert!(hash_lease_token("short").is_err());
        assert_eq!(hash_lease_token(&"x".repeat(32)).unwrap().len(), 32);
    }
}
