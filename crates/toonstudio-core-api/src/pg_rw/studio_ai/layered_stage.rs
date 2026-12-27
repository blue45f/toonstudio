#![forbid(unsafe_code)]
//! 영역·캐릭터 단계별 생성 작업 저널 저장소 (`0155`: `public.studio_layered_stage_job`).
//!
//! - `key_hash` / `request_hash`: SHA-256 소문자 64자리 hex (`^[0-9a-f]{64}$`).
//! - `claim_token` / `claim_until`: 항상 쌍으로 NULL 또는 값 설정 (`CHECK ((claim_token IS NULL) = (claim_until IS NULL))`).
//! - advisory lock: `pg_advisory_xact_lock(hashtext('layered-stage:' || userId))`.
//! - **절대 `claim_token`을 `SELECT`/`RETURNING`/DTO에 노출하지 않음.**
//! - 모든 트랜잭션은 외부 이미지 생성 HTTP 호출 시작 전 종료됨.

use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::{
    conflict_err, decode_err, is_lower_hex_sha256, map_ai_pg_error, require_json_object,
    require_non_empty_id, require_user_id,
};

pub const LAYERED_STAGE_LOCK_PREFIX: &str = "layered-stage:";
pub const LAYERED_STAGE_CLAIM_SECONDS: i32 = 90;
pub const LAYERED_STAGE_MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
pub const LAYERED_STAGE_LIST_LIMIT_MAX: i64 = 100;

const ADVISORY_LOCK_USER_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext($1::text))"#;

const CHECK_READY_SQL: &str =
    r#"SELECT to_regclass('public.studio_layered_stage_job')::text AS "relation""#;

const INSERT_JOB_IF_ABSENT_SQL: &str = r#"INSERT INTO public.studio_layered_stage_job (id, user_id, key_hash, request_hash, payload)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)
ON CONFLICT (user_id, key_hash) DO NOTHING"#;

const LOCK_JOB_BY_KEY_SQL: &str = r#"SELECT id::text, user_id::text, request_hash::text, payload,
  COALESCE(claim_until > clock_timestamp(), false) AS active,
  to_char((claim_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_layered_stage_job
WHERE user_id = $1::text AND key_hash = $2::text
FOR UPDATE"#;

const SELECT_OTHER_ACTIVE_JOB_SQL: &str = r#"SELECT id::text
FROM public.studio_layered_stage_job
WHERE user_id = $1::text AND id <> $2::text AND claim_until > clock_timestamp()
LIMIT 1"#;

const CLEAR_STALE_CLAIM_SQL: &str = r#"UPDATE public.studio_layered_stage_job
SET payload = $3::jsonb, claim_token = NULL, claim_until = NULL, updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text"#;

const ACQUIRE_CLAIM_SQL: &str = r#"UPDATE public.studio_layered_stage_job
SET claim_token = $3::text,
    claim_until = clock_timestamp() + make_interval(secs => $4::integer),
    payload = $5::jsonb,
    updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text
RETURNING to_char((claim_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const RENEW_CLAIM_SQL: &str = r#"UPDATE public.studio_layered_stage_job
SET claim_until = clock_timestamp() + make_interval(secs => $4::integer),
    updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text AND claim_token = $3::text
  AND claim_until > clock_timestamp()"#;

const CHECKPOINT_CLAIM_SQL: &str = r#"UPDATE public.studio_layered_stage_job
SET payload = $4::jsonb,
    claim_until = clock_timestamp() + make_interval(secs => $5::integer),
    updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text AND claim_token = $3::text
  AND claim_until > clock_timestamp()"#;

const RELEASE_CLAIM_SQL: &str = r#"UPDATE public.studio_layered_stage_job
SET payload = $4::jsonb, claim_token = NULL, claim_until = NULL, updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text AND claim_token = $3::text
  AND claim_until > clock_timestamp()"#;

const GET_JOB_SQL: &str = r#"SELECT id::text, user_id::text, request_hash::text, payload,
  COALESCE(claim_until > clock_timestamp(), false) AS active,
  to_char((claim_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_layered_stage_job
WHERE user_id = $1::text AND id = $2::text
LIMIT 1"#;

const LIST_JOBS_SQL: &str = r#"SELECT id::text, user_id::text, request_hash::text, payload,
  COALESCE(claim_until > clock_timestamp(), false) AS active,
  to_char((claim_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_layered_stage_job
WHERE user_id = $1::text
ORDER BY updated_at DESC
LIMIT $2::bigint"#;

/// 외부 응답 DTO: `claim_token` 필드를 절대 포함하지 않는다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayeredStageJobRecord {
    pub id: String,
    pub user_id: String,
    pub request_hash: String,
    pub payload: Value,
    pub active: bool,
    pub claim_until: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// 프로세스 내부 fenced claim 토큰. `Serialize`를 구현하지 않으며 `Debug`에서 마스킹한다.
#[derive(Clone, PartialEq, Eq)]
pub struct LayeredStageLeaseSecret(String);

impl LayeredStageLeaseSecret {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for LayeredStageLeaseSecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LayeredStageLeaseSecret([REDACTED])")
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ClaimLayeredStageInput {
    pub id: String,
    pub user_id: String,
    pub key_hash: String,
    pub request_hash: String,
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub enum LayeredStageClaimOutcome {
    Acquired {
        job: LayeredStageJobRecord,
        lease_secret: LayeredStageLeaseSecret,
    },
    Busy {
        job: LayeredStageJobRecord,
    },
    Replay {
        job: LayeredStageJobRecord,
    },
}

#[derive(Clone, PartialEq)]
pub struct CheckpointLayeredStageInput {
    pub user_id: String,
    pub job_id: String,
    pub claim_secret: String,
    pub payload: Value,
}

impl fmt::Debug for CheckpointLayeredStageInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CheckpointLayeredStageInput")
            .field("user_id", &self.user_id)
            .field("job_id", &self.job_id)
            .field("claim_secret", &"[REDACTED]")
            .finish()
    }
}

fn require_sha256_hex(raw: &str, label: &str) -> Result<String, PgRwError> {
    if !is_lower_hex_sha256(raw) {
        return Err(PgRwError::BadRequest(format!(
            "{label} 값은 소문자 SHA-256 64자리 hex여야 해요."
        )));
    }
    Ok(raw.to_string())
}

fn require_claim_secret(raw: &str) -> Result<String, PgRwError> {
    require_non_empty_id(raw, "claimToken")
}

/// 만료된 `running` 단계를 재전송 금지(`ambiguous`) 상태로 복구한다.
pub fn recover_abandoned_steps(payload: &mut Value) {
    let Some(steps) = payload.get_mut("steps").and_then(Value::as_array_mut) else {
        return;
    };
    for step in steps {
        let Some(obj) = step.as_object_mut() else {
            continue;
        };
        if obj.get("state").and_then(Value::as_str) != Some("running") {
            continue;
        }
        obj.insert("state".into(), json!("ambiguous"));
        let mut failure = serde_json::Map::new();
        if let Some(stage) = obj.get("stage").cloned() {
            failure.insert("stage".into(), stage);
        }
        if let Some(view) = obj.get("view").cloned() {
            failure.insert("view".into(), view);
        }
        if let Some(modality) = obj.get("modality").cloned() {
            failure.insert("modality".into(), modality);
        }
        failure.insert("code".into(), json!("GENERATION_OUTCOME_UNKNOWN"));
        failure.insert("retryable".into(), json!(false));
        failure.insert(
            "message".into(),
            json!("이전 요청의 제공자 처리 결과를 확인할 수 없어 자동으로 다시 생성하지 않았어요."),
        );
        obj.insert("failure".into(), Value::Object(failure));
    }
}

pub fn has_retryable_steps(payload: &Value) -> bool {
    let Some(steps) = payload.get("steps").and_then(Value::as_array) else {
        return false;
    };
    steps.iter().any(|step| match step.get("state").and_then(Value::as_str) {
        Some("pending") => true,
        Some("failed") => step
            .get("failure")
            .and_then(|f| f.get("retryable"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
        _ => false,
    })
}

fn decode_job_row(row: &Row) -> Result<LayeredStageJobRecord, PgRwError> {
    Ok(LayeredStageJobRecord {
        id: row.try_get(0).map_err(decode_err)?,
        user_id: row.try_get(1).map_err(decode_err)?,
        request_hash: row.try_get(2).map_err(decode_err)?,
        payload: row.try_get(3).map_err(decode_err)?,
        active: row.try_get(4).map_err(decode_err)?,
        claim_until: row.try_get(5).map_err(decode_err)?,
        created_at: row.try_get(6).map_err(decode_err)?,
        updated_at: row.try_get(7).map_err(decode_err)?,
    })
}

pub fn check_ready(pool: &PgRwPool) -> Result<bool, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(CHECK_READY_SQL, &[])
                .await
                .map_err(map_ai_pg_error)?;
            let relation = row
                .map(|r| r.try_get::<_, Option<String>>(0).map_err(decode_err))
                .transpose()?
                .flatten();
            Ok(relation.is_some())
        })
    })
}

pub fn claim_job(
    pool: &PgRwPool,
    input: ClaimLayeredStageInput,
) -> Result<LayeredStageClaimOutcome, PgRwError> {
    let id = require_non_empty_id(&input.id, "jobId")?;
    let uid = require_user_id(&input.user_id)?;
    let key_hash = require_sha256_hex(&input.key_hash, "keyHash")?;
    let req_hash = require_sha256_hex(&input.request_hash, "requestHash")?;
    let payload = require_json_object(&input.payload, LAYERED_STAGE_MAX_PAYLOAD_BYTES, "payload")?;
    let lock_key = format!("{LAYERED_STAGE_LOCK_PREFIX}{uid}");
    let new_secret = random_uuid_v4();
    let claim_secs = LAYERED_STAGE_CLAIM_SECONDS;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key])
                .await
                .map_err(map_ai_pg_error)?;
            tx.execute(
                INSERT_JOB_IF_ABSENT_SQL,
                &[&id, &uid, &key_hash, &req_hash, &payload],
            )
            .await
            .map_err(map_ai_pg_error)?;
            let row = tx
                .query_opt(LOCK_JOB_BY_KEY_SQL, &[&uid, &key_hash])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("layered-stage-job-unavailable".into()))?;
            let mut job = decode_job_row(&row)?;
            if job.request_hash != req_hash {
                return Err(conflict_err(
                    Some("key-reused"),
                    "같은 요청 키가 다른 작업 입력에 이미 사용됐어요.",
                ));
            }
            if job.active {
                return Ok(LayeredStageClaimOutcome::Busy { job });
            }
            recover_abandoned_steps(&mut job.payload);
            if !has_retryable_steps(&job.payload) {
                tx.execute(CLEAR_STALE_CLAIM_SQL, &[&uid, &job.id, &job.payload])
                    .await
                    .map_err(map_ai_pg_error)?;
                job.claim_until = None;
                return Ok(LayeredStageClaimOutcome::Replay { job });
            }
            if tx
                .query_opt(SELECT_OTHER_ACTIVE_JOB_SQL, &[&uid, &job.id])
                .await
                .map_err(map_ai_pg_error)?
                .is_some()
            {
                return Err(conflict_err(
                    Some("user-busy"),
                    "진행 중인 다른 레이어 생성 작업이 있어요.",
                ));
            }
            let updated = tx
                .query_opt(
                    ACQUIRE_CLAIM_SQL,
                    &[&uid, &job.id, &new_secret, &claim_secs, &job.payload],
                )
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("layered-stage-claim-failed".into()))?;
            job.active = true;
            job.claim_until = updated.try_get(0).map_err(decode_err)?;
            job.updated_at = updated.try_get(1).map_err(decode_err)?;
            Ok(LayeredStageClaimOutcome::Acquired {
                job,
                lease_secret: LayeredStageLeaseSecret(new_secret),
            })
        })
    })
}

pub fn renew_claim(
    pool: &PgRwPool,
    user_id: &str,
    job_id: &str,
    claim_secret: &str,
) -> Result<(), PgRwError> {
    let uid = require_user_id(user_id)?;
    let jid = require_non_empty_id(job_id, "jobId")?;
    let secret = require_claim_secret(claim_secret)?;
    let claim_secs = LAYERED_STAGE_CLAIM_SECONDS;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx
                .execute(RENEW_CLAIM_SQL, &[&uid, &jid, &secret, &claim_secs])
                .await
                .map_err(map_ai_pg_error)?;
            if count != 1 {
                return Err(conflict_err(
                    Some("lease-lost"),
                    "작업 실행 권한이 만료되었거나 교체됐어요.",
                ));
            }
            Ok(())
        })
    })
}

pub fn checkpoint_job(
    pool: &PgRwPool,
    input: CheckpointLayeredStageInput,
) -> Result<(), PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let jid = require_non_empty_id(&input.job_id, "jobId")?;
    let secret = require_claim_secret(&input.claim_secret)?;
    let payload = require_json_object(&input.payload, LAYERED_STAGE_MAX_PAYLOAD_BYTES, "payload")?;
    let claim_secs = LAYERED_STAGE_CLAIM_SECONDS;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx
                .execute(
                    CHECKPOINT_CLAIM_SQL,
                    &[&uid, &jid, &secret, &payload, &claim_secs],
                )
                .await
                .map_err(map_ai_pg_error)?;
            if count != 1 {
                return Err(conflict_err(
                    Some("lease-lost"),
                    "작업 실행 권한이 만료되었거나 교체됐어요.",
                ));
            }
            Ok(())
        })
    })
}

pub fn release_claim(
    pool: &PgRwPool,
    input: CheckpointLayeredStageInput,
) -> Result<(), PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let jid = require_non_empty_id(&input.job_id, "jobId")?;
    let secret = require_claim_secret(&input.claim_secret)?;
    let payload = require_json_object(&input.payload, LAYERED_STAGE_MAX_PAYLOAD_BYTES, "payload")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let count = tx
                .execute(RELEASE_CLAIM_SQL, &[&uid, &jid, &secret, &payload])
                .await
                .map_err(map_ai_pg_error)?;
            if count != 1 {
                return Err(conflict_err(
                    Some("lease-lost"),
                    "작업 실행 권한이 만료되었거나 교체됐어요.",
                ));
            }
            Ok(())
        })
    })
}

pub fn get_job(
    pool: &PgRwPool,
    user_id: &str,
    job_id: &str,
) -> Result<Option<LayeredStageJobRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let jid = require_non_empty_id(job_id, "jobId")?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_JOB_SQL, &[&uid, &jid])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(row) = row else {
                return Ok(None);
            };
            let mut job = decode_job_row(&row)?;
            if !job.active {
                recover_abandoned_steps(&mut job.payload);
            }
            Ok(Some(job))
        })
    })
}

pub fn list_jobs(
    pool: &PgRwPool,
    user_id: &str,
    limit: i64,
) -> Result<Vec<LayeredStageJobRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let clamped = limit.clamp(1, LAYERED_STAGE_LIST_LIMIT_MAX);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_JOBS_SQL, &[&uid, &clamped])
                .await
                .map_err(map_ai_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                let mut job = decode_job_row(row)?;
                if !job.active {
                    recover_abandoned_steps(&mut job.payload);
                }
                out.push(job);
            }
            Ok(out)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_column_in_projections, assert_no_runtime_ddl,
        assert_no_secret_fields_in_json, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_claim_token_omission_pairing_and_recovery() {
        for (sql, params) in [
            (CHECK_READY_SQL, 0),
            (GET_JOB_SQL, 2),
            (LIST_JOBS_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["claim_token", "claimToken"]);
        }
        for (sql, params) in [
            (ADVISORY_LOCK_USER_SQL, 1),
            (INSERT_JOB_IF_ABSENT_SQL, 5),
            (LOCK_JOB_BY_KEY_SQL, 2),
            (SELECT_OTHER_ACTIVE_JOB_SQL, 2),
            (CLEAR_STALE_CLAIM_SQL, 3),
            (ACQUIRE_CLAIM_SQL, 5),
            (RENEW_CLAIM_SQL, 4),
            (CHECKPOINT_CLAIM_SQL, 5),
            (RELEASE_CLAIM_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["claim_token", "claimToken"]);
        }
        assert!(CLEAR_STALE_CLAIM_SQL.contains("claim_token = NULL, claim_until = NULL"));
        assert!(RELEASE_CLAIM_SQL.contains("claim_token = NULL, claim_until = NULL"));
        assert!(ACQUIRE_CLAIM_SQL.contains("claim_token = $3::text") && ACQUIRE_CLAIM_SQL.contains("claim_until = clock_timestamp()"));

        let secret = LayeredStageLeaseSecret("super-secret-token".into());
        assert!(!format!("{secret:?}").contains("super-secret-token"));
        let dto = LayeredStageJobRecord {
            id: "j1".into(),
            user_id: "u1".into(),
            request_hash: "a".repeat(64),
            payload: json!({ "steps": [] }),
            active: true,
            claim_until: Some("2026-12-27T12:00:00.000Z".into()),
            created_at: "2026-12-27T11:58:30.000Z".into(),
            updated_at: "2026-12-27T11:58:30.000Z".into(),
        };
        assert_no_secret_fields_in_json(&serde_json::to_value(dto).unwrap(), &["claim_token", "claimToken"]);

        let mut payload = json!({
            "steps": [
                { "id": "s1", "stage": "lineart", "state": "running" },
                { "id": "s2", "stage": "color", "state": "pending" }
            ]
        });
        recover_abandoned_steps(&mut payload);
        assert_eq!(payload["steps"][0]["state"], json!("ambiguous"));
        assert_eq!(payload["steps"][0]["failure"]["retryable"], json!(false));
        assert!(has_retryable_steps(&payload));
        assert!(require_sha256_hex(&"0".repeat(64), "keyHash").is_ok());
        assert!(require_sha256_hex("bad", "keyHash").is_err());
    }
}
