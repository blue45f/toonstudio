#![forbid(unsafe_code)]
//! 3D 생성 작업·아티팩트·외부 제공자 식별자 저장소 (`0171`).
//!
//! - **모든 시각 컬럼은 `bigint` epoch ms (`i64 >= 0`) 정본이다 (`timestamptz`·`clock_timestamp()`·`now()` 금지).**
//! - `studio_3d_generation_artifacts.artifact_bytes`는 바이트 상한(`20..=64 MiB`)을 검증하며 목록/메타 조회에서 항상 제외.
//! - `studio_3d_generation_provider_identities.sealed_identity`는 목록/메타 조회에서 항상 제외하며, 크레이트 내부 소유자·활성 계정 검증 헬퍼(`read_sealed_provider_identity_for_owner`)만 `Serialize` 미구현·`Debug` 마스킹 래퍼로 읽는다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use crate::crypto::sha256_hex;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::{
    decode_err, is_lower_hex_sha256, map_ai_pg_error, require_json_object, require_non_empty_id,
    require_user_id,
};

pub const MIN_ARTIFACT_BYTES: usize = 20;
pub const MAX_ARTIFACT_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_SEALED_IDENTITY_BYTES: usize = 16 * 1024;
pub const MAX_RECORD_JSON_BYTES: usize = 1024 * 1024;
pub const LIST_JOBS_LIMIT_MAX: i64 = 500;
pub const LIST_ARTIFACTS_LIMIT_MAX: i64 = 100;

pub const ALLOWED_3D_JOB_STATES: [&str; 11] = [
    "queued",
    "uploading",
    "generating-geometry",
    "generating-texture",
    "downloading",
    "validating",
    "importing",
    "ready",
    "failed",
    "cancelled",
    "expired",
];

const ADVISORY_LOCK_USER_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext($1::text))"#;
const LOCK_PREFIX: &str = "studio-3d-jobs:";

const AGGREGATE_USER_QUOTA_SQL: &str = r#"WITH scoped AS (
  SELECT
    (state NOT IN ('ready', 'failed', 'cancelled', 'expired')
      AND CASE WHEN jsonb_typeof(record_json->'deadlineAtMs') = 'number'
        THEN (record_json->>'deadlineAtMs')::numeric > $2::bigint ELSE true END) AS is_active,
    created_at_ms,
    CASE
      WHEN jsonb_typeof(record_json->'actualCredits') = 'number'
        THEN ceil(GREATEST(0::numeric, (record_json->>'actualCredits')::numeric))
      WHEN jsonb_typeof(record_json->'estimatedCredits') = 'number'
        THEN ceil(GREATEST(0::numeric, (record_json->>'estimatedCredits')::numeric))
      ELSE 0::numeric
    END AS credits
  FROM public.studio_3d_generation_jobs WHERE user_id = $1::text
)
SELECT
  COUNT(*) FILTER (WHERE is_active)::bigint,
  LEAST(9223372036854775807::numeric, COALESCE(SUM(credits) FILTER (WHERE created_at_ms >= $3::bigint AND created_at_ms < $4::bigint), 0::numeric))::bigint,
  LEAST(9223372036854775807::numeric, COALESCE(SUM(credits) FILTER (WHERE created_at_ms >= $5::bigint AND created_at_ms < $6::bigint), 0::numeric))::bigint
FROM scoped"#;

const INSERT_JOB_RESERVE_SQL: &str = r#"INSERT INTO public.studio_3d_generation_jobs (
  job_id, user_id, idempotency_key_hash, generation, state,
  created_at_ms, updated_at_ms, record_json
)
VALUES ($1::text, $2::text, $3::text, $4::integer, $5::text, $6::bigint, $7::bigint, $8::jsonb)
ON CONFLICT DO NOTHING
RETURNING job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json"#;

const CHECK_READY_SQL: &str = r#"SELECT
  to_regclass('public.studio_3d_generation_jobs')::text,
  to_regclass('public.studio_3d_generation_artifacts')::text,
  to_regclass('public.studio_3d_generation_provider_identities')::text"#;

const GET_JOB_BY_ID_SQL: &str = r#"SELECT job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json
FROM public.studio_3d_generation_jobs
WHERE user_id = $1::text AND job_id = $2::text
LIMIT 1"#;

const GET_JOB_BY_IDEMPOTENCY_SQL: &str = r#"SELECT job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json
FROM public.studio_3d_generation_jobs
WHERE user_id = $1::text AND idempotency_key_hash = $2::text
LIMIT 1"#;

const LIST_JOBS_BY_USER_SQL: &str = r#"SELECT job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json
FROM public.studio_3d_generation_jobs
WHERE user_id = $1::text
ORDER BY created_at_ms DESC
LIMIT $2::bigint"#;

const UPSERT_JOB_SQL: &str = r#"INSERT INTO public.studio_3d_generation_jobs (
  job_id, user_id, idempotency_key_hash, generation, state,
  created_at_ms, updated_at_ms, record_json
)
VALUES ($1::text, $2::text, $3::text, $4::integer, $5::text, $6::bigint, $7::bigint, $8::jsonb)
ON CONFLICT (job_id) DO UPDATE SET
  generation = EXCLUDED.generation,
  state = EXCLUDED.state,
  updated_at_ms = EXCLUDED.updated_at_ms,
  record_json = EXCLUDED.record_json
WHERE public.studio_3d_generation_jobs.user_id = EXCLUDED.user_id
  AND public.studio_3d_generation_jobs.generation < EXCLUDED.generation
  AND public.studio_3d_generation_jobs.state NOT IN ('ready', 'failed', 'cancelled', 'expired')
RETURNING job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json"#;

const UPSERT_JOB_READY_SQL: &str = r#"INSERT INTO public.studio_3d_generation_jobs (
  job_id, user_id, idempotency_key_hash, generation, state,
  created_at_ms, updated_at_ms, record_json
)
VALUES ($1::text, $2::text, $3::text, $4::integer, $5::text, $6::bigint, $7::bigint, $8::jsonb)
ON CONFLICT (job_id) DO UPDATE SET
  generation = EXCLUDED.generation, state = EXCLUDED.state,
  updated_at_ms = EXCLUDED.updated_at_ms, record_json = EXCLUDED.record_json
WHERE public.studio_3d_generation_jobs.user_id = EXCLUDED.user_id
  AND public.studio_3d_generation_jobs.generation < EXCLUDED.generation
  AND public.studio_3d_generation_jobs.state NOT IN ('ready', 'failed', 'cancelled', 'expired')
  AND COALESCE(jsonb_typeof(public.studio_3d_generation_jobs.record_json->'cancellationRequestedAtMs'), 'null') = 'null'
RETURNING job_id::text, user_id::text, idempotency_key_hash::text,
  generation::integer, state::text, created_at_ms::bigint, updated_at_ms::bigint, record_json"#;

const READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL: &str = r#"SELECT i.sealed_identity::text
FROM public.studio_3d_generation_provider_identities AS i
JOIN public.studio_3d_generation_jobs AS j ON j.job_id = i.job_id
JOIN public."user" AS u ON u.id = j.user_id
WHERE j.user_id = $1::text AND i.job_id = $2::text
  AND u."status" = 'active' AND u."mergedIntoUserId" IS NULL AND u."deletedAt" IS NULL
LIMIT 1"#;

const INSERT_ARTIFACT_SQL: &str = r#"INSERT INTO public.studio_3d_generation_artifacts (
  revision_id, source_job_id, content_hash_sha256, byte_length,
  mime_type, object_key, revision_json, artifact_bytes, created_at_ms
)
SELECT $1::text, j.job_id, $3::text, $4::bigint, $5::text, $6::text, $7::jsonb, $8::bytea, $9::bigint
FROM public.studio_3d_generation_jobs AS j
WHERE j.job_id = $2::text AND j.user_id = $10::text
ON CONFLICT (revision_id) DO NOTHING"#;

const LIST_ARTIFACT_META_BY_JOB_SQL: &str = r#"SELECT a.revision_id::text, a.source_job_id::text,
  a.content_hash_sha256::text, a.byte_length::bigint, a.mime_type::text,
  a.object_key::text, a.revision_json, a.created_at_ms::bigint
FROM public.studio_3d_generation_artifacts AS a
JOIN public.studio_3d_generation_jobs AS j ON j.job_id = a.source_job_id
WHERE j.user_id = $1::text AND a.source_job_id = $2::text
ORDER BY a.created_at_ms DESC
LIMIT $3::bigint"#;

const GET_ARTIFACT_META_SQL: &str = r#"SELECT a.revision_id::text, a.source_job_id::text,
  a.content_hash_sha256::text, a.byte_length::bigint, a.mime_type::text,
  a.object_key::text, a.revision_json, a.created_at_ms::bigint
FROM public.studio_3d_generation_artifacts AS a
JOIN public.studio_3d_generation_jobs AS j ON j.job_id = a.source_job_id
WHERE j.user_id = $1::text AND a.revision_id = $2::text
LIMIT 1"#;

const GET_ARTIFACT_BYTES_SQL: &str = r#"SELECT a.revision_id::text, a.source_job_id::text,
  a.content_hash_sha256::text, a.byte_length::bigint, a.mime_type::text,
  a.object_key::text, a.revision_json, a.created_at_ms::bigint, a.artifact_bytes
FROM public.studio_3d_generation_artifacts AS a
JOIN public.studio_3d_generation_jobs AS j ON j.job_id = a.source_job_id
WHERE j.user_id = $1::text AND a.revision_id = $2::text AND a.byte_length <= $3::bigint
LIMIT 1"#;

const UPSERT_PROVIDER_IDENTITY_SQL: &str = r#"INSERT INTO public.studio_3d_generation_provider_identities (
  job_id, sealed_identity, updated_at_ms
)
SELECT j.job_id, $3::text, $4::bigint
FROM public.studio_3d_generation_jobs AS j
WHERE j.user_id = $1::text AND j.job_id = $2::text
ON CONFLICT (job_id) DO UPDATE SET
  sealed_identity = EXCLUDED.sealed_identity,
  updated_at_ms = EXCLUDED.updated_at_ms"#;

const CHECK_PROVIDER_IDENTITY_SQL: &str = r#"SELECT i.updated_at_ms::bigint
FROM public.studio_3d_generation_provider_identities AS i
JOIN public.studio_3d_generation_jobs AS j ON j.job_id = i.job_id
WHERE j.user_id = $1::text AND i.job_id = $2::text
LIMIT 1"#;

const DELETE_PROVIDER_IDENTITY_SQL: &str = r#"DELETE FROM public.studio_3d_generation_provider_identities AS i
USING public.studio_3d_generation_jobs AS j
WHERE i.job_id = j.job_id
  AND j.user_id = $1::text
  AND i.job_id = $2::text"#;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDJobRecord {
    pub job_id: String, pub user_id: String, pub idempotency_key_hash: String,
    pub generation: i32, pub state: String, pub created_at_ms: i64,
    pub updated_at_ms: i64, pub record_json: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDArtifactMeta {
    pub revision_id: String, pub source_job_id: String, pub content_hash_sha256: String,
    pub byte_length: i64, pub mime_type: String, pub object_key: String,
    pub revision_json: Value, pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ThreeDArtifactPayload {
    pub meta: ThreeDArtifactMeta,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PutThreeDJobInput {
    pub job_id: String, pub user_id: String, pub idempotency_key_hash: String,
    pub generation: i32, pub state: String, pub created_at_ms: i64,
    pub updated_at_ms: i64, pub record_json: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PutThreeDArtifactInput {
    pub owner_user_id: String, pub revision_id: String, pub source_job_id: String,
    pub content_hash_sha256: String, pub byte_length: i64, pub mime_type: String,
    pub object_key: String, pub revision_json: Value, pub artifact_bytes: Vec<u8>,
    pub created_at_ms: i64,
}

pub fn is_valid_3d_job_state(state: &str) -> bool {
    ALLOWED_3D_JOB_STATES.contains(&state)
}

fn require_epoch_ms(val: i64, label: &str) -> Result<i64, PgRwError> {
    if val < 0 {
        return Err(PgRwError::BadRequest(format!("{label} 값은 0 이상이어야 해요.")));
    }
    Ok(val)
}

fn decode_job(row: &Row) -> Result<ThreeDJobRecord, PgRwError> {
    Ok(ThreeDJobRecord {
        job_id: row.try_get(0).map_err(decode_err)?,
        user_id: row.try_get(1).map_err(decode_err)?,
        idempotency_key_hash: row.try_get(2).map_err(decode_err)?,
        generation: row.try_get(3).map_err(decode_err)?,
        state: row.try_get(4).map_err(decode_err)?,
        created_at_ms: row.try_get(5).map_err(decode_err)?,
        updated_at_ms: row.try_get(6).map_err(decode_err)?,
        record_json: row.try_get(7).map_err(decode_err)?,
    })
}

fn decode_artifact_meta(row: &Row) -> Result<ThreeDArtifactMeta, PgRwError> {
    Ok(ThreeDArtifactMeta {
        revision_id: row.try_get(0).map_err(decode_err)?,
        source_job_id: row.try_get(1).map_err(decode_err)?,
        content_hash_sha256: row.try_get(2).map_err(decode_err)?,
        byte_length: row.try_get(3).map_err(decode_err)?,
        mime_type: row.try_get(4).map_err(decode_err)?,
        object_key: row.try_get(5).map_err(decode_err)?,
        revision_json: row.try_get(6).map_err(decode_err)?,
        created_at_ms: row.try_get(7).map_err(decode_err)?,
    })
}

pub fn check_ready(pool: &PgRwPool) -> Result<bool, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(CHECK_READY_SQL, &[])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(row) = row else {
                return Ok(false);
            };
            let jobs: Option<String> = row.try_get(0).map_err(decode_err)?;
            let artifacts: Option<String> = row.try_get(1).map_err(decode_err)?;
            let identities: Option<String> = row.try_get(2).map_err(decode_err)?;
            Ok(jobs.is_some() && artifacts.is_some() && identities.is_some())
        })
    })
}

pub fn get_job_by_id(
    pool: &PgRwPool,
    user_id: &str,
    job_id: &str,
) -> Result<Option<ThreeDJobRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let jid = require_non_empty_id(job_id, "jobId")?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_JOB_BY_ID_SQL, &[&uid, &jid])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_job).transpose()
        })
    })
}

pub fn get_job_by_idempotency_hash(
    pool: &PgRwPool,
    user_id: &str,
    idempotency_key_hash: &str,
) -> Result<Option<ThreeDJobRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    if !is_lower_hex_sha256(idempotency_key_hash) {
        return Err(PgRwError::BadRequest(
            "idempotencyKeyHash 값은 소문자 SHA-256 64자리 hex여야 해요.".into(),
        ));
    }
    let hash = idempotency_key_hash.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_JOB_BY_IDEMPOTENCY_SQL, &[&uid, &hash])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_job).transpose()
        })
    })
}

pub fn list_jobs_by_user(
    pool: &PgRwPool,
    user_id: &str,
    limit: i64,
) -> Result<Vec<ThreeDJobRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let clamped = limit.clamp(1, LIST_JOBS_LIMIT_MAX);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_JOBS_BY_USER_SQL, &[&uid, &clamped])
                .await
                .map_err(map_ai_pg_error)?;
            rows.iter().map(decode_job).collect()
        })
    })
}

#[derive(Debug, Clone, PartialEq)]
pub struct ReserveThreeDJobInput {
    pub job: PutThreeDJobInput, pub now_ms: i64, pub day_start_ms: i64, pub day_end_ms: i64,
    pub month_start_ms: i64, pub month_end_ms: i64, pub max_concurrent: u64,
    pub daily_budget: u64, pub monthly_budget: u64, pub estimated_credits: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThreeDQuotaLimit { Concurrency, Daily, Monthly }

#[derive(Debug, Clone, PartialEq)]
pub enum ReserveThreeDJobOutcome {
    Reserved(ThreeDJobRecord),
    Existing(ThreeDJobRecord),
    QuotaExceeded(ThreeDQuotaLimit),
}

/// 크레이트 내부 전용 봉인 공급자 식별자 래퍼 (`Serialize` 미구현, `Debug` 마스킹).
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct SealedProviderIdentity(String);

impl SealedProviderIdentity {
    pub(crate) fn as_str(&self) -> &str { &self.0 }
}

impl std::fmt::Debug for SealedProviderIdentity {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SealedProviderIdentity([REDACTED])")
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ThreeDIdentityWrite {
    Keep,
    Upsert { sealed_identity: String, updated_at_ms: i64 },
    Delete,
}

fn validate_sealed_identity(sealed_identity: &str) -> Result<String, PgRwError> {
    let sealed = sealed_identity.trim();
    if sealed.is_empty() || sealed.len() > MAX_SEALED_IDENTITY_BYTES || sealed.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest("봉인된 제공자 식별자 형식이 올바르지 않아요.".into()));
    }
    Ok(sealed.to_string())
}

type ValidatedJobInput = (String, String, String, String, i64, i64, Value);

fn validate_job_input(input: &PutThreeDJobInput) -> Result<ValidatedJobInput, PgRwError> {
    let job_id = require_non_empty_id(&input.job_id, "jobId")?;
    let uid = require_user_id(&input.user_id)?;
    if !is_lower_hex_sha256(&input.idempotency_key_hash) {
        return Err(PgRwError::BadRequest("idempotencyKeyHash 값은 소문자 SHA-256 64자리 hex여야 해요.".into()));
    }
    if input.generation < 0 {
        return Err(PgRwError::BadRequest("generation 값은 0 이상이어야 해요.".into()));
    }
    if !is_valid_3d_job_state(&input.state) {
        return Err(PgRwError::BadRequest("허용되지 않은 3D 작업 상태예요.".into()));
    }
    let (created, updated) = (require_epoch_ms(input.created_at_ms, "createdAtMs")?, require_epoch_ms(input.updated_at_ms, "updatedAtMs")?);
    if updated < created {
        return Err(PgRwError::BadRequest("updatedAtMs는 createdAtMs보다 빠를 수 없어요.".into()));
    }
    let record_json = require_json_object(&input.record_json, MAX_RECORD_JSON_BYTES, "recordJson")?;
    Ok((job_id, uid, input.idempotency_key_hash.clone(), input.state.clone(), created, updated, record_json))
}

/// 멱등 조회 + 상한 없는 SQL 집계 쿼터 검사 + `ON CONFLICT DO NOTHING` 예약을 단일 트랜잭션으로 수행한다.
pub fn reserve_job(pool: &PgRwPool, input: ReserveThreeDJobInput) -> Result<ReserveThreeDJobOutcome, PgRwError> {
    let (job_id, uid, hash, state, created, updated, record_json) = validate_job_input(&input.job)?;
    let (now_ms, day_start, day_end) = (require_epoch_ms(input.now_ms, "nowMs")?, require_epoch_ms(input.day_start_ms, "dayStartMs")?, require_epoch_ms(input.day_end_ms, "dayEndMs")?);
    let (month_start, month_end) = (require_epoch_ms(input.month_start_ms, "monthStartMs")?, require_epoch_ms(input.month_end_ms, "monthEndMs")?);
    if day_end <= day_start || month_end <= month_start {
        return Err(PgRwError::BadRequest("쿼터 집계 시간 범위가 올바르지 않아요.".into()));
    }
    let (lock_key, generation) = (format!("{LOCK_PREFIX}{uid}"), input.job.generation);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key]).await.map_err(map_ai_pg_error)?;
            if let Some(existing) = tx.query_opt(GET_JOB_BY_IDEMPOTENCY_SQL, &[&uid, &hash]).await.map_err(map_ai_pg_error)? {
                return decode_job(&existing).map(ReserveThreeDJobOutcome::Existing);
            }
            let agg = tx.query_one(AGGREGATE_USER_QUOTA_SQL, &[&uid, &now_ms, &day_start, &day_end, &month_start, &month_end]).await.map_err(map_ai_pg_error)?;
            let concurrent = agg.try_get::<_, i64>(0).map_err(decode_err)?.max(0) as u64;
            let daily = agg.try_get::<_, i64>(1).map_err(decode_err)?.max(0) as u64;
            let monthly = agg.try_get::<_, i64>(2).map_err(decode_err)?.max(0) as u64;
            if concurrent >= input.max_concurrent {
                return Ok(ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Concurrency));
            }
            if daily.saturating_add(input.estimated_credits) > input.daily_budget {
                return Ok(ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Daily));
            }
            if monthly.saturating_add(input.estimated_credits) > input.monthly_budget {
                return Ok(ReserveThreeDJobOutcome::QuotaExceeded(ThreeDQuotaLimit::Monthly));
            }
            if let Some(row) = tx.query_opt(INSERT_JOB_RESERVE_SQL, &[&job_id, &uid, &hash, &generation, &state, &created, &updated, &record_json]).await.map_err(map_ai_pg_error)? {
                return decode_job(&row).map(ReserveThreeDJobOutcome::Reserved);
            }
            if let Some(existing) = tx.query_opt(GET_JOB_BY_IDEMPOTENCY_SQL, &[&uid, &hash]).await.map_err(map_ai_pg_error)? {
                return decode_job(&existing).map(ReserveThreeDJobOutcome::Existing);
            }
            Err(PgRwError::Conflict { code: Some("STUDIO_3D_IDEMPOTENCY_CONFLICT".into()), message: "3D 작업 식별자가 충돌했어요.".into(), details: None })
        })
    })
}

/// 작업 상태와 `sealed_identity`를 단일 트랜잭션에서 갱신한다(`RETURNING` 매치 시에만 식별자 쓰기/삭제).
pub fn put_job_with_identity(pool: &PgRwPool, input: PutThreeDJobInput, identity: ThreeDIdentityWrite) -> Result<Option<ThreeDJobRecord>, PgRwError> {
    let (job_id, uid, hash, state, created, updated, record_json) = validate_job_input(&input)?;
    let validated_id = match identity {
        ThreeDIdentityWrite::Keep => ThreeDIdentityWrite::Keep,
        ThreeDIdentityWrite::Delete => ThreeDIdentityWrite::Delete,
        ThreeDIdentityWrite::Upsert { sealed_identity, updated_at_ms } => ThreeDIdentityWrite::Upsert {
            sealed_identity: validate_sealed_identity(&sealed_identity)?,
            updated_at_ms: require_epoch_ms(updated_at_ms, "updatedAtMs")?,
        },
    };
    let (lock_key, generation) = (format!("{LOCK_PREFIX}{uid}"), input.generation);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key]).await.map_err(map_ai_pg_error)?;
            let Some(row) = tx.query_opt(UPSERT_JOB_SQL, &[&job_id, &uid, &hash, &generation, &state, &created, &updated, &record_json]).await.map_err(map_ai_pg_error)? else {
                return Ok(None);
            };
            match validated_id {
                ThreeDIdentityWrite::Keep => {}
                ThreeDIdentityWrite::Upsert { sealed_identity, updated_at_ms } => {
                    let count = tx.execute(UPSERT_PROVIDER_IDENTITY_SQL, &[&uid, &job_id, &sealed_identity, &updated_at_ms]).await.map_err(map_ai_pg_error)?;
                    if count != 1 { return Err(PgRwError::Unavailable("3D 공급자 식별자를 저장할 수 없어요.".into())); }
                }
                ThreeDIdentityWrite::Delete => {
                    tx.execute(DELETE_PROVIDER_IDENTITY_SQL, &[&uid, &job_id]).await.map_err(map_ai_pg_error)?;
                }
            }
            decode_job(&row).map(Some)
        })
    })
}

pub fn put_job(pool: &PgRwPool, input: PutThreeDJobInput) -> Result<Option<ThreeDJobRecord>, PgRwError> {
    put_job_with_identity(pool, input, ThreeDIdentityWrite::Keep)
}

type ValidatedArtifactInput = (String, String, String, String, String, String, Value, Vec<u8>, i64, i64);

fn validate_artifact_input(input: PutThreeDArtifactInput) -> Result<ValidatedArtifactInput, PgRwError> {
    let (owner_uid, rev_id, job_id) = (require_user_id(&input.owner_user_id)?, require_non_empty_id(&input.revision_id, "revisionId")?, require_non_empty_id(&input.source_job_id, "sourceJobId")?);
    if !is_lower_hex_sha256(&input.content_hash_sha256) {
        return Err(PgRwError::BadRequest("contentHashSha256 값은 소문자 SHA-256 64자리 hex여야 해요.".into()));
    }
    let len = input.artifact_bytes.len();
    if !(MIN_ARTIFACT_BYTES..=MAX_ARTIFACT_BYTES).contains(&len) {
        return Err(PgRwError::BadRequest(format!("3D 아티팩트 크기는 {MIN_ARTIFACT_BYTES}..={MAX_ARTIFACT_BYTES} bytes 범위여야 해요.")));
    }
    if input.byte_length != len as i64 {
        return Err(PgRwError::BadRequest("byteLength와 실제 아티팩트 바이트 길이가 일치하지 않아요.".into()));
    }
    if sha256_hex(&input.artifact_bytes) != input.content_hash_sha256 {
        return Err(PgRwError::BadRequest("contentHashSha256 무결성 검증에 실패했어요.".into()));
    }
    let (mime, object_key) = (require_non_empty_id(&input.mime_type, "mimeType")?, require_non_empty_id(&input.object_key, "objectKey")?);
    let revision_json = require_json_object(&input.revision_json, MAX_RECORD_JSON_BYTES, "revisionJson")?;
    let created = require_epoch_ms(input.created_at_ms, "createdAtMs")?;
    Ok((owner_uid, rev_id, job_id, input.content_hash_sha256, mime, object_key, revision_json, input.artifact_bytes, input.byte_length, created))
}

pub fn put_artifact(pool: &PgRwPool, input: PutThreeDArtifactInput) -> Result<bool, PgRwError> {
    let (owner_uid, rev_id, job_id, hash, mime, object_key, revision_json, bytes, byte_len, created) = validate_artifact_input(input)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx.execute(INSERT_ARTIFACT_SQL, &[&rev_id, &job_id, &hash, &byte_len, &mime, &object_key, &revision_json, &bytes, &created, &owner_uid]).await.map_err(map_ai_pg_error)?;
            Ok(count == 1)
        })
    })
}

/// 작업 `ready` 확정, 아티팩트 저장, 봉인 공급자 식별자 삭제를 단일 트랜잭션으로 원자 수행한다.
pub fn complete_job_with_artifact(pool: &PgRwPool, job: PutThreeDJobInput, artifact: PutThreeDArtifactInput) -> Result<Option<ThreeDJobRecord>, PgRwError> {
    let (job_id, uid, hash, state, created, updated, record_json) = validate_job_input(&job)?;
    if state != "ready" {
        return Err(PgRwError::BadRequest("완료 확정 상태는 ready여야 해요.".into()));
    }
    let (a_uid, rev_id, a_job_id, a_hash, mime, object_key, revision_json, bytes, byte_len, a_created) = validate_artifact_input(artifact)?;
    if a_uid != uid || a_job_id != job_id {
        return Err(PgRwError::BadRequest("아티팩트 소유자 또는 원본 작업이 일치하지 않아요.".into()));
    }
    let (lock_key, generation) = (format!("{LOCK_PREFIX}{uid}"), job.generation);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key]).await.map_err(map_ai_pg_error)?;
            let Some(row) = tx.query_opt(UPSERT_JOB_READY_SQL, &[&job_id, &uid, &hash, &generation, &state, &created, &updated, &record_json]).await.map_err(map_ai_pg_error)? else {
                return Ok(None);
            };
            let count = tx.execute(INSERT_ARTIFACT_SQL, &[&rev_id, &job_id, &a_hash, &byte_len, &mime, &object_key, &revision_json, &bytes, &a_created, &uid]).await.map_err(map_ai_pg_error)?;
            if count != 1 {
                let existing = tx.query_opt(GET_ARTIFACT_META_SQL, &[&uid, &rev_id]).await.map_err(map_ai_pg_error)?;
                let matches = existing.as_ref().map(decode_artifact_meta).transpose()?.is_some_and(|m| m.source_job_id == job_id && m.content_hash_sha256 == a_hash);
                if !matches {
                    return Err(super::conflict_err(Some("STUDIO_3D_ARTIFACT_CONFLICT"), "3D 아티팩트 저장 중 충돌이 발생했어요."));
                }
            }
            tx.execute(DELETE_PROVIDER_IDENTITY_SQL, &[&uid, &job_id]).await.map_err(map_ai_pg_error)?;
            decode_job(&row).map(Some)
        })
    })
}

pub fn list_artifacts_for_job(
    pool: &PgRwPool,
    user_id: &str,
    source_job_id: &str,
    limit: i64,
) -> Result<Vec<ThreeDArtifactMeta>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let jid = require_non_empty_id(source_job_id, "sourceJobId")?;
    let clamped = limit.clamp(1, LIST_ARTIFACTS_LIMIT_MAX);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_ARTIFACT_META_BY_JOB_SQL, &[&uid, &jid, &clamped])
                .await
                .map_err(map_ai_pg_error)?;
            rows.iter().map(decode_artifact_meta).collect()
        })
    })
}

pub fn get_artifact_metadata(
    pool: &PgRwPool,
    user_id: &str,
    revision_id: &str,
) -> Result<Option<ThreeDArtifactMeta>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let rid = require_non_empty_id(revision_id, "revisionId")?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_ARTIFACT_META_SQL, &[&uid, &rid])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_artifact_meta).transpose()
        })
    })
}

pub fn get_artifact_with_bytes(
    pool: &PgRwPool,
    user_id: &str,
    revision_id: &str,
) -> Result<Option<ThreeDArtifactPayload>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let rid = require_non_empty_id(revision_id, "revisionId")?;
    let max_bytes = MAX_ARTIFACT_BYTES as i64;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_ARTIFACT_BYTES_SQL, &[&uid, &rid, &max_bytes])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(row) = row else {
                return Ok(None);
            };
            let meta = decode_artifact_meta(&row)?;
            let bytes: Vec<u8> = row.try_get(8).map_err(decode_err)?;
            if bytes.len() > MAX_ARTIFACT_BYTES || bytes.len() as i64 != meta.byte_length {
                return Err(PgRwError::Unavailable(
                    "저장된 3D 아티팩트 크기가 유효하지 않아요.".into(),
                ));
            }
            Ok(Some(ThreeDArtifactPayload { meta, bytes }))
        })
    })
}

/// 이미 AES-GCM으로 봉인된 `sealed_identity`만 소유자 검증 후 단방향으로 기록한다(조회·복호화 API 없음).
pub fn put_provider_identity(pool: &PgRwPool, user_id: &str, job_id: &str, sealed_identity: &str, updated_at_ms: i64) -> Result<bool, PgRwError> {
    let (uid, jid, sealed_owned, updated) = (
        require_user_id(user_id)?, require_non_empty_id(job_id, "jobId")?,
        validate_sealed_identity(sealed_identity)?, require_epoch_ms(updated_at_ms, "updatedAtMs")?,
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx.execute(UPSERT_PROVIDER_IDENTITY_SQL, &[&uid, &jid, &sealed_owned, &updated]).await.map_err(map_ai_pg_error)?;
            Ok(count == 1)
        })
    })
}

/// `sealed_identity`를 크레이트 내부 전용으로 읽는다(소유자 및 활성·미삭제·미병합 계정 강제).
pub(crate) fn read_sealed_provider_identity_for_owner(
    pool: &PgRwPool,
    user_id: &str,
    job_id: &str,
) -> Result<Option<SealedProviderIdentity>, PgRwError> {
    let (uid, jid) = (require_user_id(user_id)?, require_non_empty_id(job_id, "jobId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL, &[&uid, &jid])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(row) = row else { return Ok(None); };
            let raw: String = row.try_get(0).map_err(decode_err)?;
            let sealed = validate_sealed_identity(&raw)
                .map_err(|_| PgRwError::Unavailable("저장된 3D 공급자 식별자 형식이 유효하지 않아요.".into()))?;
            Ok(Some(SealedProviderIdentity(sealed)))
        })
    })
}

/// `sealed_identity` 본문을 반환하지 않고 소유자 검증 후 존재 여부(`updated_at_ms`)만 확인한다.
pub fn check_provider_identity_exists(pool: &PgRwPool, user_id: &str, job_id: &str) -> Result<Option<i64>, PgRwError> {
    let (uid, jid) = (require_user_id(user_id)?, require_non_empty_id(job_id, "jobId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(CHECK_PROVIDER_IDENTITY_SQL, &[&uid, &jid]).await.map_err(map_ai_pg_error)?;
            row.map(|r| r.try_get(0).map_err(decode_err)).transpose()
        })
    })
}

pub fn delete_provider_identity(pool: &PgRwPool, user_id: &str, job_id: &str) -> Result<bool, PgRwError> {
    let (uid, jid) = (require_user_id(user_id)?, require_non_empty_id(job_id, "jobId")?);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx.execute(DELETE_PROVIDER_IDENTITY_SQL, &[&uid, &jid]).await.map_err(map_ai_pg_error)?;
            Ok(count == 1)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_column_in_projections, assert_no_runtime_ddl,
        assert_no_secret_fields_in_json, assert_sequential_placeholders, normalize_sql_upper,
    };
    use serde_json::json;

    #[test]
    fn enforces_epoch_ms_bytea_cap_and_sealed_identity_omission() {
        let reads = [
            (CHECK_READY_SQL, 0),
            (GET_JOB_BY_ID_SQL, 2),
            (GET_JOB_BY_IDEMPOTENCY_SQL, 2),
            (LIST_JOBS_BY_USER_SQL, 2),
            (LIST_ARTIFACT_META_BY_JOB_SQL, 3),
            (GET_ARTIFACT_META_SQL, 2),
            (GET_ARTIFACT_BYTES_SQL, 3),
            (CHECK_PROVIDER_IDENTITY_SQL, 2),
            (AGGREGATE_USER_QUOTA_SQL, 6),
        ];
        for (sql, params) in reads {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["sealed_identity", "sealedIdentity"]);
        }
        let writes = [
            (ADVISORY_LOCK_USER_SQL, 1),
            (INSERT_JOB_RESERVE_SQL, 8),
            (UPSERT_JOB_SQL, 8),
            (UPSERT_JOB_READY_SQL, 8),
            (INSERT_ARTIFACT_SQL, 10),
            (UPSERT_PROVIDER_IDENTITY_SQL, 4),
            (DELETE_PROVIDER_IDENTITY_SQL, 2),
        ];
        for (sql, params) in writes {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["sealed_identity", "sealedIdentity"]);
        }
        assert_no_runtime_ddl(READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL);
        assert_lock_free_read_sql(READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL);
        assert_sequential_placeholders(READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL, 2);
        assert!(READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL.contains("j.user_id = $1::text")
            && READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL.contains(r#"u."status" = 'active'"#)
            && READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL.contains(r#"u."mergedIntoUserId" IS NULL"#)
            && READ_SEALED_PROVIDER_IDENTITY_FOR_OWNER_SQL.contains(r#"u."deletedAt" IS NULL"#));
        assert!(UPSERT_JOB_READY_SQL.contains("cancellationRequestedAtMs"));
        let wrapped = SealedProviderIdentity("top-secret-sealed".into());
        assert_eq!(format!("{wrapped:?}"), "SealedProviderIdentity([REDACTED])");
        assert!(!format!("{wrapped:?}").contains("top-secret-sealed"));
        assert!(UPSERT_JOB_SQL.contains("generation < EXCLUDED.generation"));
        assert!(UPSERT_JOB_SQL.contains("state NOT IN ('ready', 'failed', 'cancelled', 'expired')"));
        assert!(INSERT_JOB_RESERVE_SQL.contains("ON CONFLICT DO NOTHING"));
        for sql in [
            UPSERT_PROVIDER_IDENTITY_SQL,
            CHECK_PROVIDER_IDENTITY_SQL,
            DELETE_PROVIDER_IDENTITY_SQL,
        ] {
            assert!(sql.contains("studio_3d_generation_jobs") && sql.contains("j.user_id = $1::text"));
        }

        // 목록/메타 조회는 artifact_bytes를 절대 포함하지 않는다.
        for meta_sql in [
            LIST_JOBS_BY_USER_SQL,
            LIST_ARTIFACT_META_BY_JOB_SQL,
            GET_ARTIFACT_META_SQL,
        ] {
            assert_no_column_in_projections(meta_sql, &["artifact_bytes"]);
        }

        // 마이그레이션 0171은 bigint epoch ms 전용이다.
        for (sql, _) in reads.into_iter().chain(writes) {
            let upper = normalize_sql_upper(sql);
            for forbidden in ["TIMESTAMPTZ", "CLOCK_TIMESTAMP", "CURRENT_TIMESTAMP", "NOW(", "TO_CHAR("] {
                assert!(
                    !upper.contains(forbidden),
                    "0171 SQL must use bigint epoch ms, found {forbidden}: {sql}"
                );
            }
        }

        let job = ThreeDJobRecord {
            job_id: "j1".into(),
            user_id: "u1".into(),
            idempotency_key_hash: "b".repeat(64),
            generation: 1,
            state: "ready".into(),
            created_at_ms: 1_766_835_000_000,
            updated_at_ms: 1_766_835_001_000,
            record_json: json!({}),
        };
        assert_no_secret_fields_in_json(
            &serde_json::to_value(job).unwrap(),
            &["sealed_identity", "sealedIdentity", "artifact_bytes", "artifactBytes"],
        );
        assert_eq!(ALLOWED_3D_JOB_STATES.len(), 11);
        assert!(is_valid_3d_job_state("generating-geometry"));
        assert!(!is_valid_3d_job_state("running"));
        assert!(require_epoch_ms(-1, "createdAtMs").is_err());
        assert!(require_epoch_ms(0, "createdAtMs").is_ok());
    }
}
