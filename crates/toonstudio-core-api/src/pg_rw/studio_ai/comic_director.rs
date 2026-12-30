#![forbid(unsafe_code)]
//! AI 코믹 디렉터 6테이블 PostgreSQL 17 직접 읽기/쓰기 저장소 (`0052`).
//!
//! - 테이블: session, visual_bible_revision, job, job_event, artifact, approval.
//! - advisory lock 시드: visual-bible 게시 `845011213`, job-event 시퀀스 `845011214`.
//! - `list_jobs`는 비잠금 읽기 전용(`CASE WHEN`으로 만료된 `running`을 `'unknown'`으로 투영).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::{
    decode_err, map_ai_pg_error, require_json_object, require_non_empty_id, require_user_id,
};

pub const VISUAL_BIBLE_LOCK_SEED: i64 = 845_011_213;
pub const JOB_EVENT_LOCK_SEED: i64 = 845_011_214;
pub const MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
pub const DEFAULT_JOB_LEASE_MS: i32 = 120_000;
pub const MIN_JOB_LEASE_MS: i32 = 5_000;
pub const MAX_JOB_LEASE_MS: i32 = 300_000;
pub const MAX_LIST_EVENTS: usize = 500;

pub const COMIC_STAGES: [&str; 4] = ["brief", "direction", "production", "finish"];
pub const COMIC_SESSION_STATUSES: [&str; 9] = [
    "draft", "planning", "ready", "generating", "review", "applying", "applied", "cancelled", "failed",
];
pub const COMIC_VB_STATUSES: [&str; 4] = ["draft", "recommended", "approved", "deprecated"];
pub const COMIC_JOB_KINDS: [&str; 5] = ["generation", "repair", "quality", "decomposition", "apply"];
pub const COMIC_JOB_STATUSES: [&str; 6] = ["queued", "running", "succeeded", "failed", "cancelled", "unknown"];
pub const COMIC_ARTIFACT_KINDS: [&str; 6] = [
    "candidate", "repair", "mask", "quality-report", "layer-manifest", "apply-receipt",
];
pub const COMIC_APPROVAL_STATUSES: [&str; 2] = ["active", "superseded"];

const LOCK_VISUAL_BIBLE_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 845011213))"#;
const LOCK_JOB_EVENT_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 845011214))"#;

const INSERT_SESSION_SQL: &str = r#"INSERT INTO "studio_ai_comic_director_session" ("id", "userId", "workId", "remixSourceWorkId", "title", "stage", "status", "baseDocumentRevision", "payload", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, clock_timestamp(), clock_timestamp())
RETURNING "id"::text, "userId"::text, "workId"::text, "remixSourceWorkId"::text, "title"::text, "stage"::text, "status"::text, "revision"::integer, "baseDocumentRevision"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const SELECT_SESSION_SQL: &str = r#"SELECT "id"::text, "userId"::text, "workId"::text, "remixSourceWorkId"::text, "title"::text, "stage"::text, "status"::text, "revision"::integer, "baseDocumentRevision"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_session" WHERE "userId" = $1::text AND "id" = $2::text LIMIT 1"#;

const DELETE_SESSION_SQL: &str = r#"DELETE FROM "studio_ai_comic_director_session" AS s
USING public."user" AS u
WHERE s."userId" = $1::text AND s."id" = $2::text
  AND u."id" = s."userId" AND u."status" = 'active'
  AND u."mergedIntoUserId" IS NULL AND u."deletedAt" IS NULL
RETURNING s."id"::text"#;

const LIST_SESSIONS_SQL: &str = r#"SELECT "id"::text, "userId"::text, "workId"::text, "remixSourceWorkId"::text, "title"::text, "stage"::text, "status"::text, "revision"::integer, "baseDocumentRevision"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_session" WHERE "userId" = $1::text ORDER BY "updatedAt" DESC LIMIT $2::bigint"#;

const UPDATE_SESSION_SQL: &str = r#"UPDATE "studio_ai_comic_director_session"
SET "title" = CASE WHEN $4::boolean THEN $5::text ELSE "title" END, "stage" = CASE WHEN $6::boolean THEN $7::text ELSE "stage" END,
    "status" = CASE WHEN $8::boolean THEN $9::text ELSE "status" END, "baseDocumentRevision" = CASE WHEN $10::boolean THEN $11::text ELSE "baseDocumentRevision" END,
    "payload" = CASE WHEN $12::boolean THEN $13::jsonb ELSE "payload" END, "revision" = "revision" + 1, "updatedAt" = clock_timestamp()
WHERE "userId" = $1::text AND "id" = $2::text AND "revision" = $3::integer
RETURNING "id"::text, "userId"::text, "workId"::text, "remixSourceWorkId"::text, "title"::text, "stage"::text, "status"::text, "revision"::integer, "baseDocumentRevision"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const LOCK_SESSION_PAYLOAD_SQL: &str = r#"SELECT "payload" FROM "studio_ai_comic_director_session" WHERE "userId" = $1::text AND "id" = $2::text AND "revision" = $3::integer FOR UPDATE"#;
const LOCK_SESSION_ID_SQL: &str = r#"SELECT "id"::text FROM "studio_ai_comic_director_session" WHERE "id" = $1::text AND "userId" = $2::text AND "revision" = $3::integer FOR UPDATE"#;
const NEXT_VB_META_SQL: &str = r#"SELECT (COALESCE(MAX("revision"), 0) + 1)::integer, to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "studio_ai_visual_bible_revision" WHERE "sessionId" = $1::text"#;

const INSERT_VB_SQL: &str = r#"INSERT INTO "studio_ai_visual_bible_revision" ("id", "sessionId", "userId", "revision", "status", "sourceDigest", "payload", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::integer, $5::text, $6::text, $7::jsonb, $8::text::timestamptz)
RETURNING "id"::text, "sessionId"::text, "revision"::integer, "status"::text, "sourceDigest"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const UPDATE_SESSION_VB_SQL: &str = r#"UPDATE "studio_ai_comic_director_session" SET "payload" = $4::jsonb, "revision" = "revision" + 1, "updatedAt" = clock_timestamp()
WHERE "userId" = $1::text AND "id" = $2::text AND "revision" = $3::integer
RETURNING "id"::text, "userId"::text, "workId"::text, "remixSourceWorkId"::text, "title"::text, "stage"::text, "status"::text, "revision"::integer, "baseDocumentRevision"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const LIST_VB_SQL: &str = r#"SELECT b."id"::text, b."sessionId"::text, b."revision"::integer, b."status"::text, b."sourceDigest"::text, b."payload", to_char((b."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_visual_bible_revision" AS b JOIN "studio_ai_comic_director_session" AS s ON s."id" = b."sessionId"
WHERE s."userId" = $1::text AND b."sessionId" = $2::text ORDER BY b."revision" DESC"#;

const SUPERSEDE_APPROVALS_SQL: &str = r#"UPDATE "studio_ai_comic_director_approval" SET "status" = 'superseded', "supersededAt" = clock_timestamp() WHERE "sessionId" = $1::text AND "userId" = $2::text AND "status" = 'active'"#;

const INSERT_JOB_SQL: &str = r#"INSERT INTO "studio_ai_comic_director_job" ("id", "sessionId", "userId", "operationId", "kind", "status", "progressDone", "progressTotal", "payload", "leaseExpiresAt", "createdAt", "updatedAt")
SELECT $1::text, s."id", $2::text, $4::text, $5::text, 'queued', 0, $6::integer, $7::jsonb, clock_timestamp() + ($8::integer * interval '1 millisecond'), clock_timestamp(), clock_timestamp()
FROM "studio_ai_comic_director_session" AS s WHERE s."id" = $3::text AND s."userId" = $2::text
ON CONFLICT ("sessionId", "operationId") DO UPDATE SET "updatedAt" = "studio_ai_comic_director_job"."updatedAt"
RETURNING "id"::text, "sessionId"::text, "operationId"::text, "kind"::text, "status"::text, "progressDone"::integer, "progressTotal"::integer, "payload", "result", "error"::text, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const UPDATE_JOB_SQL: &str = r#"UPDATE "studio_ai_comic_director_job"
SET "status" = COALESCE($4::text, "status"), "progressDone" = COALESCE($5::integer, "progressDone"), "progressTotal" = COALESCE($6::integer, "progressTotal"),
    "result" = CASE WHEN $7::boolean THEN $8::jsonb ELSE "result" END, "error" = CASE WHEN $9::boolean THEN $10::text ELSE "error" END,
    "leaseExpiresAt" = CASE WHEN $11::boolean AND $12::integer IS NULL THEN NULL WHEN $11::boolean THEN clock_timestamp() + ($12::integer * interval '1 millisecond') ELSE "leaseExpiresAt" END,
    "updatedAt" = clock_timestamp()
WHERE "userId" = $1::text AND "sessionId" = $2::text AND "id" = $3::text
RETURNING "id"::text, "sessionId"::text, "operationId"::text, "kind"::text, "status"::text, "progressDone"::integer, "progressTotal"::integer, "payload", "result", "error"::text, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const INSERT_JOB_EVENT_SQL: &str = r#"INSERT INTO "studio_ai_comic_director_job_event" ("id", "jobId", "sessionId", "sequence", "type", "payload", "createdAt")
VALUES ($1::text, $2::text, $3::text, COALESCE((SELECT MAX("sequence") + 1 FROM "studio_ai_comic_director_job_event" WHERE "jobId" = $2::text), 1), $4::text, $5::jsonb, clock_timestamp())"#;

const MARK_EXPIRED_JOBS_UNKNOWN_SQL: &str = r#"UPDATE "studio_ai_comic_director_job" SET "status" = 'unknown', "updatedAt" = clock_timestamp()
WHERE "userId" = $1::text AND "sessionId" = $2::text AND "status" = 'running' AND "leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" <= clock_timestamp()"#;

const LIST_JOBS_SQL: &str = r#"SELECT "id"::text, "sessionId"::text, "operationId"::text, "kind"::text,
  CASE WHEN "status" = 'running' AND "leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" <= clock_timestamp() THEN 'unknown' ELSE "status" END::text AS "status",
  "progressDone"::integer, "progressTotal"::integer, "payload", "result", "error"::text, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_job" WHERE "userId" = $1::text AND "sessionId" = $2::text ORDER BY "createdAt" DESC"#;

const LIST_JOB_EVENTS_SQL: &str = r#"SELECT e."id"::text, e."jobId"::text, e."sessionId"::text, e."sequence"::integer, e."type"::text, e."payload", to_char((e."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_job_event" AS e JOIN "studio_ai_comic_director_job" AS j ON j."id" = e."jobId"
WHERE j."userId" = $1::text AND e."sessionId" = $2::text AND e."sequence" > $3::integer AND ($4::text IS NULL OR e."jobId" = $4::text) ORDER BY e."createdAt" ASC, e."sequence" ASC LIMIT $5::bigint"#;

const INSERT_ARTIFACT_SQL: &str = r#"INSERT INTO "studio_ai_comic_director_artifact" ("id", "sessionId", "userId", "panelId", "parentArtifactId", "kind", "assetId", "payload", "createdAt")
SELECT $1::text, s."id", $2::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, clock_timestamp()
FROM "studio_ai_comic_director_session" AS s WHERE s."id" = $3::text AND s."userId" = $2::text
RETURNING "id"::text, "sessionId"::text, "panelId"::text, "parentArtifactId"::text, "kind"::text, "assetId"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const LIST_ARTIFACTS_SQL: &str = r#"SELECT a."id"::text, a."sessionId"::text, a."panelId"::text, a."parentArtifactId"::text, a."kind"::text, a."assetId"::text, a."payload", to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_artifact" AS a JOIN "studio_ai_comic_director_session" AS s ON s."id" = a."sessionId"
WHERE s."userId" = $1::text AND a."sessionId" = $2::text ORDER BY a."createdAt" ASC"#;

const UPSERT_APPROVAL_SQL: &str = r#"INSERT INTO "studio_ai_comic_director_approval" ("id", "sessionId", "userId", "sessionRevision", "candidateDigest", "status", "payload", "createdAt")
SELECT $1::text, s."id", $2::text, s."revision", $5::text, 'active', $6::jsonb, clock_timestamp()
FROM "studio_ai_comic_director_session" AS s WHERE s."id" = $3::text AND s."userId" = $2::text AND s."revision" = $4::integer
ON CONFLICT ("sessionId", "sessionRevision", "candidateDigest") DO UPDATE SET "status" = 'active', "supersededAt" = NULL, "payload" = EXCLUDED."payload"
RETURNING "id"::text, "sessionId"::text, "sessionRevision"::integer, "candidateDigest"::text, "status"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("supersededAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const SELECT_CURRENT_APPROVAL_SQL: &str = r#"SELECT a."id"::text, a."sessionId"::text, a."sessionRevision"::integer, a."candidateDigest"::text, a."status"::text, a."payload", to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a."supersededAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_comic_director_approval" AS a JOIN "studio_ai_comic_director_session" AS s ON s."id" = a."sessionId"
WHERE s."userId" = $1::text AND a."sessionId" = $2::text AND a."status" = 'active' AND a."sessionRevision" = s."revision" ORDER BY a."createdAt" DESC LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorSession {
    pub id: String, pub user_id: String, pub work_id: Option<String>,
    pub remix_source_work_id: Option<String>, pub title: String, pub stage: String,
    pub status: String, pub revision: i32, pub base_document_revision: Option<String>,
    pub payload: Value, pub created_at: String, pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualBibleRevision {
    pub id: String, pub session_id: String, pub revision: i32, pub status: String,
    pub source_digest: String, pub payload: Value, pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualBiblePublication {
    pub revision: VisualBibleRevision,
    pub session: ComicDirectorSession,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorJob {
    pub id: String, pub session_id: String, pub operation_id: String, pub kind: String,
    pub status: String, pub progress_done: i32, pub progress_total: i32, pub payload: Value,
    pub result: Option<Value>, pub error: Option<String>, pub lease_expires_at: Option<String>,
    pub created_at: String, pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorJobEvent {
    pub id: String, pub job_id: String, pub session_id: String, pub sequence: i32,
    pub event_type: String, pub payload: Value, pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorArtifact {
    pub id: String, pub session_id: String, pub panel_id: Option<String>,
    pub parent_artifact_id: Option<String>, pub kind: String, pub asset_id: Option<String>,
    pub payload: Value, pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorApproval {
    pub id: String, pub session_id: String, pub session_revision: i32,
    pub candidate_digest: String, pub status: String, pub payload: Value,
    pub created_at: String, pub superseded_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CreateSessionInput {
    pub id: Option<String>, pub work_id: Option<String>, pub remix_source_work_id: Option<String>,
    pub title: Option<String>, pub stage: Option<String>, pub status: Option<String>,
    pub base_document_revision: Option<String>, pub payload: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct UpdateSessionInput {
    pub expected_revision: i32, pub title: Option<String>, pub stage: Option<String>,
    pub status: Option<String>, pub base_document_revision: Option<Option<String>>,
    pub payload: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PublishVisualBibleInput {
    pub expected_session_revision: i32, pub status: Option<String>,
    pub source_digest: String, pub payload: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CreateJobInput {
    pub operation_id: String, pub kind: String, pub progress_total: i32,
    pub payload: Value, pub lease_ms: Option<i32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct UpdateJobInput {
    pub status: Option<String>, pub progress_done: Option<i32>, pub progress_total: Option<i32>,
    pub result: Option<Option<Value>>, pub error: Option<Option<String>>,
    pub lease_ms: Option<Option<i32>>, pub event_type: Option<String>,
    pub event_payload: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CreateArtifactInput {
    pub panel_id: Option<String>, pub parent_artifact_id: Option<String>,
    pub kind: String, pub asset_id: Option<String>, pub payload: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CreateApprovalInput {
    pub expected_revision: i32, pub candidate_digest: String, pub payload: Value,
}

fn require_enum(val: &str, allowed: &[&str], label: &str) -> Result<String, PgRwError> {
    allowed.contains(&val).then(|| val.to_string()).ok_or_else(|| {
        PgRwError::BadRequest(format!("허용되지 않은 {label} 값이에요."))
    })
}

fn require_positive(val: i32, label: &str) -> Result<i32, PgRwError> {
    (val >= 1).then_some(val).ok_or_else(|| PgRwError::BadRequest(format!("{label} 값은 1 이상이어야 해요.")))
}

fn validate_lease_ms(val: i32) -> Result<i32, PgRwError> {
    (MIN_JOB_LEASE_MS..=MAX_JOB_LEASE_MS)
        .contains(&val)
        .then_some(val)
        .ok_or_else(|| {
            PgRwError::BadRequest(format!(
                "leaseMs 값은 {MIN_JOB_LEASE_MS}..={MAX_JOB_LEASE_MS} 범위여야 해요."
            ))
        })
}

fn decode_session(r: &Row) -> Result<ComicDirectorSession, PgRwError> {
    Ok(ComicDirectorSession {
        id: r.try_get(0).map_err(decode_err)?, user_id: r.try_get(1).map_err(decode_err)?,
        work_id: r.try_get(2).map_err(decode_err)?, remix_source_work_id: r.try_get(3).map_err(decode_err)?,
        title: r.try_get(4).map_err(decode_err)?, stage: r.try_get(5).map_err(decode_err)?,
        status: r.try_get(6).map_err(decode_err)?, revision: r.try_get(7).map_err(decode_err)?,
        base_document_revision: r.try_get(8).map_err(decode_err)?, payload: r.try_get(9).map_err(decode_err)?,
        created_at: r.try_get(10).map_err(decode_err)?, updated_at: r.try_get(11).map_err(decode_err)?,
    })
}

fn decode_vb(r: &Row) -> Result<VisualBibleRevision, PgRwError> {
    Ok(VisualBibleRevision {
        id: r.try_get(0).map_err(decode_err)?, session_id: r.try_get(1).map_err(decode_err)?,
        revision: r.try_get(2).map_err(decode_err)?, status: r.try_get(3).map_err(decode_err)?,
        source_digest: r.try_get(4).map_err(decode_err)?, payload: r.try_get(5).map_err(decode_err)?,
        created_at: r.try_get(6).map_err(decode_err)?,
    })
}

fn decode_job(r: &Row) -> Result<ComicDirectorJob, PgRwError> {
    Ok(ComicDirectorJob {
        id: r.try_get(0).map_err(decode_err)?, session_id: r.try_get(1).map_err(decode_err)?,
        operation_id: r.try_get(2).map_err(decode_err)?, kind: r.try_get(3).map_err(decode_err)?,
        status: r.try_get(4).map_err(decode_err)?, progress_done: r.try_get(5).map_err(decode_err)?,
        progress_total: r.try_get(6).map_err(decode_err)?, payload: r.try_get(7).map_err(decode_err)?,
        result: r.try_get(8).map_err(decode_err)?, error: r.try_get(9).map_err(decode_err)?,
        lease_expires_at: r.try_get(10).map_err(decode_err)?, created_at: r.try_get(11).map_err(decode_err)?,
        updated_at: r.try_get(12).map_err(decode_err)?,
    })
}

fn decode_event(r: &Row) -> Result<ComicDirectorJobEvent, PgRwError> {
    Ok(ComicDirectorJobEvent {
        id: r.try_get(0).map_err(decode_err)?, job_id: r.try_get(1).map_err(decode_err)?,
        session_id: r.try_get(2).map_err(decode_err)?, sequence: r.try_get(3).map_err(decode_err)?,
        event_type: r.try_get(4).map_err(decode_err)?, payload: r.try_get(5).map_err(decode_err)?,
        created_at: r.try_get(6).map_err(decode_err)?,
    })
}

fn decode_artifact(r: &Row) -> Result<ComicDirectorArtifact, PgRwError> {
    Ok(ComicDirectorArtifact {
        id: r.try_get(0).map_err(decode_err)?, session_id: r.try_get(1).map_err(decode_err)?,
        panel_id: r.try_get(2).map_err(decode_err)?, parent_artifact_id: r.try_get(3).map_err(decode_err)?,
        kind: r.try_get(4).map_err(decode_err)?, asset_id: r.try_get(5).map_err(decode_err)?,
        payload: r.try_get(6).map_err(decode_err)?, created_at: r.try_get(7).map_err(decode_err)?,
    })
}

fn decode_approval(r: &Row) -> Result<ComicDirectorApproval, PgRwError> {
    Ok(ComicDirectorApproval {
        id: r.try_get(0).map_err(decode_err)?, session_id: r.try_get(1).map_err(decode_err)?,
        session_revision: r.try_get(2).map_err(decode_err)?, candidate_digest: r.try_get(3).map_err(decode_err)?,
        status: r.try_get(4).map_err(decode_err)?, payload: r.try_get(5).map_err(decode_err)?,
        created_at: r.try_get(6).map_err(decode_err)?, superseded_at: r.try_get(7).map_err(decode_err)?,
    })
}

pub fn create_session(pool: &PgRwPool, user_id: &str, input: CreateSessionInput) -> Result<ComicDirectorSession, PgRwError> {
    let uid = require_user_id(user_id)?;
    if input.work_id.is_some() && input.remix_source_work_id.is_some() {
        return Err(PgRwError::BadRequest("workId와 remixSourceWorkId는 동시에 지정할 수 없어요.".into()));
    }
    let id = match input.id { Some(raw) => require_non_empty_id(&raw, "sessionId")?, None => random_uuid_v4() };
    let stage = require_enum(input.stage.as_deref().unwrap_or("brief"), &COMIC_STAGES, "stage")?;
    let status = require_enum(input.status.as_deref().unwrap_or("draft"), &COMIC_SESSION_STATUSES, "status")?;
    let title = input.title.unwrap_or_else(|| "AI 코믹 디렉터 세션".into());
    let payload = require_json_object(&input.payload, MAX_PAYLOAD_BYTES, "session payload")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(INSERT_SESSION_SQL, &[&id, &uid, &input.work_id, &input.remix_source_work_id, &title, &stage, &status, &input.base_document_revision, &payload])
                .await.map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("세션 생성에 실패했어요.".into()))?;
            decode_session(&row)
        })
    })
}

pub fn get_session(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<Option<ComicDirectorSession>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_SESSION_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_session).transpose()
        })
    })
}

pub fn list_sessions(pool: &PgRwPool, user_id: &str, limit: i64) -> Result<Vec<ComicDirectorSession>, PgRwError> {
    let (uid, clamped) = (require_user_id(user_id)?, limit.clamp(1, 100));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_SESSIONS_SQL, &[&uid, &clamped]).await.map_err(map_ai_pg_error)?;
            rows.iter().map(decode_session).collect()
        })
    })
}

/// 소유자·활성 계정 검증 후 세션을 삭제한다(`0052` FK `ON DELETE CASCADE`로 하위 5개 테이블 함께 정리).
pub fn delete_session(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<bool, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(DELETE_SESSION_SQL, &[&uid, &sid])
                .await
                .map_err(map_ai_pg_error)?;
            Ok(row.is_some())
        })
    })
}

pub fn update_session(pool: &PgRwPool, user_id: &str, session_id: &str, input: UpdateSessionInput) -> Result<Option<ComicDirectorSession>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    let expected = require_positive(input.expected_revision, "expectedRevision")?;
    let (set_title, title) = (input.title.is_some(), input.title.unwrap_or_default());
    let set_stage = input.stage.is_some();
    let stage = match input.stage { Some(s) => require_enum(&s, &COMIC_STAGES, "stage")?, None => "brief".into() };
    let set_status = input.status.is_some();
    let status = match input.status { Some(s) => require_enum(&s, &COMIC_SESSION_STATUSES, "status")?, None => "draft".into() };
    let (set_base, base_rev) = (input.base_document_revision.is_some(), input.base_document_revision.flatten());
    let set_payload = input.payload.is_some();
    let payload = match input.payload { Some(p) => require_json_object(&p, MAX_PAYLOAD_BYTES, "session payload")?, None => crate::http_types::json_empty_object() };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(UPDATE_SESSION_SQL, &[&uid, &sid, &expected, &set_title, &title, &set_stage, &stage, &set_status, &status, &set_base, &base_rev, &set_payload, &payload])
                .await.map_err(map_ai_pg_error)?
            else { return Ok(None); };
            tx.execute(SUPERSEDE_APPROVALS_SQL, &[&sid, &uid]).await.map_err(map_ai_pg_error)?;
            decode_session(&row).map(Some)
        })
    })
}

pub fn append_visual_bible_revision(pool: &PgRwPool, user_id: &str, session_id: &str, input: PublishVisualBibleInput) -> Result<Option<VisualBiblePublication>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    let expected = require_positive(input.expected_session_revision, "expectedSessionRevision")?;
    let digest = require_non_empty_id(&input.source_digest, "sourceDigest")?;
    let status = require_enum(input.status.as_deref().unwrap_or("draft"), &COMIC_VB_STATUSES, "status")?;
    let vb_input = require_json_object(&input.payload, MAX_PAYLOAD_BYTES, "visualBible")?;
    let vb_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(LOCK_VISUAL_BIBLE_SQL, &[&sid]).await.map_err(map_ai_pg_error)?;
            let Some(cur_row) = tx.query_opt(LOCK_SESSION_PAYLOAD_SQL, &[&uid, &sid, &expected]).await.map_err(map_ai_pg_error)? else { return Ok(None); };
            let meta = tx.query_opt(NEXT_VB_META_SQL, &[&sid]).await.map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("작품 기준 버전을 확인하지 못했어요.".into()))?;
            let next_rev: i32 = meta.try_get(0).map_err(decode_err)?;
            let created_at: String = meta.try_get(1).map_err(decode_err)?;
            let mut vb_obj = vb_input.as_object().cloned().unwrap_or_default();
            vb_obj.insert("revision".into(), json!(next_rev));
            vb_obj.insert("status".into(), json!(status.as_str()));
            vb_obj.insert("updatedAt".into(), json!(created_at.as_str()));
            let bible = require_json_object(&Value::Object(vb_obj), MAX_PAYLOAD_BYTES, "visualBible")?;
            let prior: Value = cur_row.try_get(0).map_err(decode_err)?;
            let mut sess_obj = prior.as_object().cloned().unwrap_or_default();
            sess_obj.insert("visualBible".into(), bible.clone());
            sess_obj.insert("approval".into(), Value::Null);
            let merged = require_json_object(&Value::Object(sess_obj), MAX_PAYLOAD_BYTES, "session payload")?;
            let vb_row = tx.query_opt(INSERT_VB_SQL, &[&vb_id, &sid, &uid, &next_rev, &status, &digest, &bible, &created_at]).await.map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("작품 기준 저장에 실패했어요.".into()))?;
            let sess_row = tx.query_opt(UPDATE_SESSION_VB_SQL, &[&uid, &sid, &expected, &merged]).await.map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("세션 갱신에 실패했어요.".into()))?;
            tx.execute(SUPERSEDE_APPROVALS_SQL, &[&sid, &uid]).await.map_err(map_ai_pg_error)?;
            Ok(Some(VisualBiblePublication { revision: decode_vb(&vb_row)?, session: decode_session(&sess_row)? }))
        })
    })
}

pub fn list_visual_bible_revisions(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<Vec<VisualBibleRevision>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_VB_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error)?;
            rows.iter().map(decode_vb).collect()
        })
    })
}

pub fn create_job(pool: &PgRwPool, user_id: &str, session_id: &str, input: CreateJobInput) -> Result<Option<ComicDirectorJob>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    let op_id = require_non_empty_id(&input.operation_id, "operationId")?;
    let kind = require_enum(&input.kind, &COMIC_JOB_KINDS, "job kind")?;
    if input.progress_total < 0 {
        return Err(PgRwError::BadRequest("progressTotal 값은 0 이상이어야 해요.".into()));
    }
    let payload = require_json_object(&input.payload, MAX_PAYLOAD_BYTES, "job payload")?;
    let (id, lease_ms) = (random_uuid_v4(), input.lease_ms.unwrap_or(DEFAULT_JOB_LEASE_MS).max(1_000));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(INSERT_JOB_SQL, &[&id, &uid, &sid, &op_id, &kind, &input.progress_total, &payload, &lease_ms]).await.map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_job).transpose()
        })
    })
}

pub fn update_job(pool: &PgRwPool, user_id: &str, session_id: &str, job_id: &str, input: UpdateJobInput) -> Result<Option<ComicDirectorJob>, PgRwError> {
    let (uid, sid, jid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?, require_non_empty_id(job_id, "jobId")?);
    if input.progress_done.is_some_and(|v| v < 0) || input.progress_total.is_some_and(|v| v < 0) {
        return Err(PgRwError::BadRequest("작업 진행 값은 0 이상이어야 해요.".into()));
    }
    if let (Some(done), Some(total)) = (input.progress_done, input.progress_total) {
        if done > total {
            return Err(PgRwError::BadRequest("progressDone은 progressTotal보다 클 수 없어요.".into()));
        }
    }
    let status = input.status.map(|s| require_enum(&s, &COMIC_JOB_STATUSES, "job status")).transpose()?;
    let (set_result, result_val) = (input.result.is_some(), input.result.flatten());
    let (set_error, error_val) = (input.error.is_some(), input.error.flatten());
    let (set_lease, lease_ms) = (input.lease_ms.is_some(), input.lease_ms.flatten());
    if let Some(ms) = lease_ms {
        validate_lease_ms(ms)?;
    }
    let event_payload = match input.event_payload { Some(v) => require_json_object(&v, MAX_PAYLOAD_BYTES, "event payload")?, None => crate::http_types::json_empty_object() };
    let event_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(UPDATE_JOB_SQL, &[&uid, &sid, &jid, &status, &input.progress_done, &input.progress_total, &set_result, &result_val, &set_error, &error_val, &set_lease, &lease_ms])
                .await.map_err(map_ai_pg_error)?
            else { return Ok(None); };
            if let Some(ev_type) = input.event_type {
                tx.execute(LOCK_JOB_EVENT_SQL, &[&jid]).await.map_err(map_ai_pg_error)?;
                tx.execute(INSERT_JOB_EVENT_SQL, &[&event_id, &jid, &sid, &ev_type, &event_payload]).await.map_err(map_ai_pg_error)?;
            }
            decode_job(&row).map(Some)
        })
    })
}

pub fn mark_expired_jobs_unknown(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<u64, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { tx.execute(MARK_EXPIRED_JOBS_UNKNOWN_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error) })
    })
}

pub fn list_jobs(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<Vec<ComicDirectorJob>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_JOBS_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error)?;
            rows.iter().map(decode_job).collect()
        })
    })
}

pub fn list_job_events(pool: &PgRwPool, user_id: &str, session_id: &str, job_id: Option<&str>, after_sequence: i32) -> Result<Vec<ComicDirectorJobEvent>, PgRwError> {
    let (uid, sid, limit) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?, MAX_LIST_EVENTS as i64);
    let jid = job_id.map(|raw| require_non_empty_id(raw, "jobId")).transpose()?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_JOB_EVENTS_SQL, &[&uid, &sid, &after_sequence, &jid, &limit]).await.map_err(map_ai_pg_error)?;
            rows.iter().map(decode_event).collect()
        })
    })
}

pub fn create_artifact(pool: &PgRwPool, user_id: &str, session_id: &str, input: CreateArtifactInput) -> Result<Option<ComicDirectorArtifact>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    let kind = require_enum(&input.kind, &COMIC_ARTIFACT_KINDS, "artifact kind")?;
    let payload = require_json_object(&input.payload, MAX_PAYLOAD_BYTES, "artifact payload")?;
    let id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(INSERT_ARTIFACT_SQL, &[&id, &uid, &sid, &input.panel_id, &input.parent_artifact_id, &kind, &input.asset_id, &payload]).await.map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_artifact).transpose()
        })
    })
}

pub fn list_artifacts(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<Vec<ComicDirectorArtifact>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_ARTIFACTS_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error)?;
            rows.iter().map(decode_artifact).collect()
        })
    })
}

pub fn create_approval(pool: &PgRwPool, user_id: &str, session_id: &str, input: CreateApprovalInput) -> Result<Option<ComicDirectorApproval>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    let expected = require_positive(input.expected_revision, "expectedRevision")?;
    let digest = require_non_empty_id(&input.candidate_digest, "candidateDigest")?;
    let payload = require_json_object(&input.payload, MAX_PAYLOAD_BYTES, "approval payload")?;
    let id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if tx.query_opt(LOCK_SESSION_ID_SQL, &[&sid, &uid, &expected]).await.map_err(map_ai_pg_error)?.is_none() { return Ok(None); }
            tx.execute(SUPERSEDE_APPROVALS_SQL, &[&sid, &uid]).await.map_err(map_ai_pg_error)?;
            let row = tx.query_opt(UPSERT_APPROVAL_SQL, &[&id, &uid, &sid, &expected, &digest, &payload]).await.map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_approval).transpose()
        })
    })
}

pub fn current_approval(pool: &PgRwPool, user_id: &str, session_id: &str) -> Result<Option<ComicDirectorApproval>, PgRwError> {
    let (uid, sid) = (require_user_id(user_id)?, require_non_empty_id(session_id, "sessionId")?);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_CURRENT_APPROVAL_SQL, &[&uid, &sid]).await.map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_approval).transpose()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_runtime_ddl, assert_sequential_placeholders,
    };

    #[test]
    fn validates_comic_director_sql_and_lock_seeds() {
        for (sql, params) in [
            (SELECT_SESSION_SQL, 2), (LIST_SESSIONS_SQL, 2), (LIST_VB_SQL, 2),
            (LIST_JOBS_SQL, 2), (LIST_JOB_EVENTS_SQL, 5), (LIST_ARTIFACTS_SQL, 2),
            (SELECT_CURRENT_APPROVAL_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
        }
        for (sql, params) in [
            (LOCK_VISUAL_BIBLE_SQL, 1), (LOCK_JOB_EVENT_SQL, 1), (INSERT_SESSION_SQL, 9),
            (UPDATE_SESSION_SQL, 13), (DELETE_SESSION_SQL, 2), (LOCK_SESSION_PAYLOAD_SQL, 3), (LOCK_SESSION_ID_SQL, 3),
            (NEXT_VB_META_SQL, 1), (INSERT_VB_SQL, 8), (UPDATE_SESSION_VB_SQL, 4),
            (SUPERSEDE_APPROVALS_SQL, 2), (INSERT_JOB_SQL, 8), (UPDATE_JOB_SQL, 12),
            (INSERT_JOB_EVENT_SQL, 5), (MARK_EXPIRED_JOBS_UNKNOWN_SQL, 2),
            (INSERT_ARTIFACT_SQL, 8), (UPSERT_APPROVAL_SQL, 6),
        ] {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
        }
        assert!(LOCK_VISUAL_BIBLE_SQL.contains("845011213") && LOCK_JOB_EVENT_SQL.contains("845011214"));
        assert!(DELETE_SESSION_SQL.contains(r#"s."userId" = $1::text"#)
            && DELETE_SESSION_SQL.contains(r#"u."status" = 'active'"#)
            && DELETE_SESSION_SQL.contains(r#"u."mergedIntoUserId" IS NULL"#)
            && DELETE_SESSION_SQL.contains(r#"u."deletedAt" IS NULL"#));
        let filter_pos = LIST_JOB_EVENTS_SQL.find(r#"($4::text IS NULL OR e."jobId" = $4::text)"#);
        let limit_pos = LIST_JOB_EVENTS_SQL.find("LIMIT $5::bigint");
        assert!(filter_pos.is_some() && limit_pos.is_some() && filter_pos < limit_pos);
        assert!(validate_lease_ms(MIN_JOB_LEASE_MS - 1).is_err());
        assert!(validate_lease_ms(MIN_JOB_LEASE_MS).is_ok());
        assert!(validate_lease_ms(MAX_JOB_LEASE_MS).is_ok());
        assert!(validate_lease_ms(MAX_JOB_LEASE_MS + 1).is_err());
        assert_eq!(COMIC_STAGES.len(), 4);
        assert_eq!(COMIC_SESSION_STATUSES.len(), 9);
        assert_eq!(COMIC_JOB_KINDS.len(), 5);
        assert_eq!(COMIC_ARTIFACT_KINDS.len(), 6);
        assert_eq!(COMIC_APPROVAL_STATUSES, ["active", "superseded"]);
    }
}
