#![forbid(unsafe_code)]
//! `creator_work_crdt_*` 5종 테이블 PostgreSQL 17 직접 R/W 저장소 (`0005`, `0012`, `0015`).
//!
//! - 모든 변경은 `pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-crdt:v1:' || workId, 0))`로
//!   작품 단위 직렬화하고, 하이드레이션 조회(`load_document`, `load_catch_up`)는 `READ ONLY` +
//!   `IsolationLevel::RepeatableRead` 트랜잭션으로 잠금 없이 일관된 스냅샷을 읽는다.
//! - 런타임 DDL 금지, DB 오류 원문 비식별화.

use deadpool_postgres::Transaction;
use tokio_postgres::types::ToSql;
use tokio_postgres::{IsolationLevel, Row};

use super::{
    acquire_work_lock, begin_tx, finish_tx, is_logical_clock, is_lowercase_hex_64, is_pg_rfc_uuid,
    is_safe_scope_id, map_pg_unavailable, parse_iso_utc_ms, pg_sqlstate, unavailable,
    validate_bounded_id, validate_work_id, ADVISORY_LOCK_CRDT_SQL, SQLSTATE_CHECK_VIOLATION,
    SQLSTATE_FOREIGN_KEY_VIOLATION, SQLSTATE_UNIQUE_VIOLATION,
};
use crate::crypto::{constant_time_eq, format_iso8601_utc, sha256};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const STUDIO_CRDT_UPDATE_MAX_BYTES: usize = 48 * 1_024;
pub const STUDIO_CRDT_SNAPSHOT_MAX_BYTES: usize = 16 * 1_024 * 1_024;
pub const STUDIO_CRDT_UPDATE_ID_MAX_CHARS: usize = 160;
pub const STUDIO_CRDT_PAYLOAD_HASH_LEN: usize = 32;
pub const STUDIO_CRDT_NODE_LOAD_STALE_CLEANUP_MS: u64 = 30_000;
pub const STUDIO_CRDT_CHECKPOINT_MAX_ATTEMPT: i32 = 32;

pub(super) const CRDT_UNAVAILABLE_MSG: &str = "실시간 작업 상태 저장소를 사용할 수 없어요.";
pub(super) const INVALID_INPUT_MSG: &str = "실시간 작업 요청 값을 확인해 주세요.";
const WORK_NOT_FOUND_MSG: &str = "작업을 찾을 수 없어요.";
const CHECKPOINT_LEASE_STALE_MSG: &str = "래스터 체크포인트 임대가 만료되었거나 일치하지 않아요.";
const CHECKPOINT_STORAGE_INVALID_MSG: &str = "저장된 래스터 체크포인트 작업 상태가 올바르지 않아요.";
const UPDATE_IDEMPOTENCY_CONFLICT_MSG: &str = "같은 updateId가 다른 내용 또는 작성자로 이미 기록되어 있어요.";

const SELECT_SNAPSHOT_SQL: &str = r#"SELECT "workId"::text, "snapshot", "compactedSequence"::bigint, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_crdt_snapshot" WHERE "workId" = $1::text LIMIT 1"#;
const SELECT_UPDATES_AFTER_SQL: &str = r#"SELECT "workId"::text, "sequence"::bigint, "updateId"::text, "actorUserId"::text, "payload", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_crdt_update" WHERE "workId" = $1::text AND "sequence" > $2::bigint ORDER BY "sequence" ASC"#;
pub(super) const SELECT_RECEIPT_SQL: &str = r#"SELECT "workId"::text, "updateId"::text, "sequence"::bigint, "actorUserId"::text, "payloadHash", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_crdt_update_receipt" WHERE "workId" = $1::text AND "updateId" = $2::text LIMIT 1"#;
const INSERT_RECEIPT_DO_NOTHING_SQL: &str = r#"INSERT INTO "creator_work_crdt_update_receipt" ("workId", "updateId", "actorUserId", "payloadHash", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::bytea, $5::text::timestamptz) ON CONFLICT ("workId", "updateId") DO NOTHING RETURNING "workId"::text"#;
const INSERT_UPDATE_DO_NOTHING_SQL: &str = r#"INSERT INTO "creator_work_crdt_update" ("workId", "updateId", "actorUserId", "payload", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::bytea, $5::text::timestamptz) ON CONFLICT ("workId", "updateId") DO NOTHING RETURNING "sequence"::bigint"#;
const COMPLETE_RECEIPT_SQL: &str = r#"UPDATE "creator_work_crdt_update_receipt" SET "sequence" = $3::bigint WHERE "workId" = $1::text AND "updateId" = $2::text AND "sequence" IS NULL RETURNING "workId"::text, "updateId"::text, "sequence"::bigint, "actorUserId"::text, "payloadHash", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPSERT_SNAPSHOT_COMPACT_SQL: &str = r#"INSERT INTO "creator_work_crdt_snapshot" ("workId", "snapshot", "compactedSequence", "updatedAt") VALUES ($1::text, $2::bytea, $3::bigint, $4::text::timestamptz) ON CONFLICT ("workId") DO UPDATE SET "snapshot" = EXCLUDED."snapshot", "compactedSequence" = EXCLUDED."compactedSequence", "updatedAt" = EXCLUDED."updatedAt" WHERE "creator_work_crdt_snapshot"."compactedSequence" < EXCLUDED."compactedSequence" RETURNING "compactedSequence"::bigint"#;
const DELETE_UPDATES_THROUGH_SQL: &str = r#"DELETE FROM "creator_work_crdt_update" WHERE "workId" = $1::text AND "sequence" <= $2::bigint"#;
const UPSERT_NODE_LOAD_SQL: &str = r#"INSERT INTO "creator_work_crdt_node_load" ("nodeId", "pendingOperations", "reportedAt") VALUES ($1::text, $2::integer, $3::text::timestamptz) ON CONFLICT ("nodeId") DO UPDATE SET "pendingOperations" = EXCLUDED."pendingOperations", "reportedAt" = EXCLUDED."reportedAt""#;
const DELETE_STALE_NODE_LOAD_SQL: &str = r#"DELETE FROM "creator_work_crdt_node_load" WHERE "reportedAt" < $1::text::timestamptz"#;
const SELECT_CLUSTER_LOAD_SQL: &str = r#"SELECT COALESCE(SUM("pendingOperations"), 0)::bigint FROM "creator_work_crdt_node_load" WHERE "reportedAt" > $1::text::timestamptz"#;

const SELECT_CHECKPOINT_JOB_SQL: &str = r#"SELECT "workId"::text, "surfaceId"::text, "jobId"::text, "proofId"::text, "requestHash"::text, "sourceSequence"::bigint, "throughLogicalClock"::text, "throughActorId"::text, "throughEventId"::text, "status"::text, "attempt"::integer, to_char(("notBefore" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "leaseOwner"::text, "leaseTokenHash", to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "resultHash"::text, "resultCheckpointId"::text, "resultSequence"::bigint, to_char(("completedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_crdt_raster_checkpoint_job" WHERE "workId" = $1::text AND "surfaceId" = $2::text LIMIT 1"#;
const INSERT_CHECKPOINT_JOB_SQL: &str = r#"INSERT INTO "creator_work_crdt_raster_checkpoint_job" ("workId", "surfaceId", "jobId", "proofId", "requestHash", "sourceSequence", "throughLogicalClock", "throughActorId", "throughEventId", "status", "attempt", "notBefore", "leaseOwner", "leaseTokenHash", "leaseExpiresAt", "resultHash", "resultCheckpointId", "resultSequence", "completedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::bigint, $7::text, $8::text, $9::text, 'pending', 0, $10::text::timestamptz, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $10::text::timestamptz, $10::text::timestamptz)"#;
const REQUEUE_CHECKPOINT_JOB_SQL: &str = r#"UPDATE "creator_work_crdt_raster_checkpoint_job" SET "jobId" = $3::text, "proofId" = $4::text, "requestHash" = $5::text, "sourceSequence" = $6::bigint, "throughLogicalClock" = $7::text, "throughActorId" = $8::text, "throughEventId" = $9::text, "status" = 'pending', "attempt" = 0, "notBefore" = $10::text::timestamptz, "leaseOwner" = NULL, "leaseTokenHash" = NULL, "leaseExpiresAt" = NULL, "resultHash" = NULL, "resultCheckpointId" = NULL, "resultSequence" = NULL, "completedAt" = NULL, "createdAt" = $10::text::timestamptz, "updatedAt" = $10::text::timestamptz WHERE "workId" = $1::text AND "surfaceId" = $2::text AND "status" = 'completed' RETURNING "jobId"::text"#;
const CLAIM_CHECKPOINT_JOB_SQL: &str = r#"UPDATE "creator_work_crdt_raster_checkpoint_job" SET "status" = 'leased', "attempt" = LEAST(32, "attempt" + 1), "leaseOwner" = $5::text, "leaseTokenHash" = $6::bytea, "leaseExpiresAt" = $7::text::timestamptz, "updatedAt" = $8::text::timestamptz WHERE "workId" = $1::text AND "surfaceId" = $2::text AND "jobId" = $3::text AND "status" = $4::text RETURNING "workId"::text, "surfaceId"::text, "jobId"::text, "proofId"::text, "requestHash"::text, "sourceSequence"::bigint, "throughLogicalClock"::text, "throughActorId"::text, "throughEventId"::text, "status"::text, "attempt"::integer, to_char(("notBefore" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "leaseOwner"::text, "leaseTokenHash", to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "resultHash"::text, "resultCheckpointId"::text, "resultSequence"::bigint, to_char(("completedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DEFER_CHECKPOINT_JOB_SQL: &str = r#"UPDATE "creator_work_crdt_raster_checkpoint_job" SET "status" = 'pending', "notBefore" = $4::text::timestamptz, "leaseOwner" = NULL, "leaseTokenHash" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = $5::text::timestamptz WHERE "workId" = $1::text AND "surfaceId" = $2::text AND "jobId" = $3::text AND "status" = 'leased' RETURNING "jobId"::text"#;
const SUPERSEDE_CHECKPOINT_JOB_SQL: &str = r#"UPDATE "creator_work_crdt_raster_checkpoint_job" SET "jobId" = $4::text, "proofId" = $5::text, "requestHash" = $6::text, "sourceSequence" = $7::bigint, "throughLogicalClock" = $8::text, "throughActorId" = $9::text, "throughEventId" = $10::text, "status" = 'pending', "notBefore" = $11::text::timestamptz, "leaseOwner" = NULL, "leaseTokenHash" = NULL, "leaseExpiresAt" = NULL, "resultHash" = NULL, "resultCheckpointId" = NULL, "resultSequence" = NULL, "completedAt" = NULL, "createdAt" = $12::text::timestamptz, "updatedAt" = $12::text::timestamptz WHERE "workId" = $1::text AND "surfaceId" = $2::text AND "jobId" = $3::text AND "status" = 'leased' RETURNING "jobId"::text"#;
const COMPLETE_CHECKPOINT_JOB_SQL: &str = r#"UPDATE "creator_work_crdt_raster_checkpoint_job" SET "status" = 'completed', "resultHash" = $4::text, "resultCheckpointId" = "jobId", "resultSequence" = $5::bigint, "completedAt" = $6::text::timestamptz, "updatedAt" = $6::text::timestamptz WHERE "workId" = $1::text AND "surfaceId" = $2::text AND "jobId" = $3::text AND "status" = 'leased' RETURNING "jobId"::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtSnapshotRecord {
    pub work_id: String,
    pub snapshot: Vec<u8>,
    pub compacted_sequence: i64,
    pub updated_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtUpdateRecord {
    pub work_id: String,
    pub sequence: i64,
    pub update_id: String,
    pub actor_user_id: Option<String>,
    pub payload: Vec<u8>,
    pub created_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtUpdateReceiptRecord {
    pub work_id: String,
    pub update_id: String,
    pub sequence: i64,
    pub actor_user_id: Option<String>,
    pub payload_hash: [u8; STUDIO_CRDT_PAYLOAD_HASH_LEN],
    pub created_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtHydrationState {
    pub snapshot: Option<CrdtSnapshotRecord>,
    pub updates: Vec<CrdtUpdateRecord>,
}
#[derive(Debug, Clone)]
pub struct AppendCrdtUpdateInput {
    pub work_id: String,
    pub update_id: String,
    pub actor_user_id: Option<String>,
    pub payload: Vec<u8>,
    pub created_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppendCrdtUpdateResult {
    pub inserted: bool,
    pub receipt: CrdtUpdateReceiptRecord,
}
#[derive(Debug, Clone)]
pub struct CompactCrdtInput {
    pub work_id: String,
    pub snapshot: Vec<u8>,
    pub through_sequence: i64,
    pub updated_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckpointFrontier {
    pub logical_clock: String,
    pub actor_id: String,
    pub event_id: String,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckpointJobStatus {
    Pending,
    Leased,
    Completed,
}
impl CheckpointJobStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Leased => "leased",
            Self::Completed => "completed",
        }
    }
    fn parse(raw: &str) -> Option<Self> {
        match raw {
            "pending" => Some(Self::Pending),
            "leased" => Some(Self::Leased),
            "completed" => Some(Self::Completed),
            _ => None,
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CrdtCheckpointJobRecord {
    pub work_id: String,
    pub surface_id: String,
    pub job_id: String,
    pub proof_id: String,
    pub request_hash: String,
    pub source_sequence: i64,
    pub through: CheckpointFrontier,
    pub status: CheckpointJobStatus,
    pub attempt: i32,
    pub not_before: String,
    pub lease_owner: Option<String>,
    pub lease_expires_at: Option<String>,
    pub result_hash: Option<String>,
    pub result_checkpoint_id: Option<String>,
    pub result_sequence: Option<i64>,
    pub completed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Clone)]
pub struct EnqueueCheckpointJobInput {
    pub work_id: String,
    pub surface_id: String,
    pub job_id: String,
    pub proof_id: String,
    pub request_hash: String,
    pub source_sequence: i64,
    pub through: CheckpointFrontier,
    pub now_iso: String,
}
#[derive(Debug, Clone)]
pub struct ClaimCheckpointJobInput {
    pub work_id: String,
    pub surface_id: String,
    pub coordinator_id: String,
    pub lease_token: String,
    pub now_iso: String,
    pub lease_expires_at: String,
}
#[derive(Debug, Clone)]
pub struct CheckpointLeaseProof {
    pub work_id: String,
    pub surface_id: String,
    pub job_id: String,
    pub coordinator_id: String,
    pub lease_token: String,
    pub now_iso: String,
}
#[derive(Debug, Clone)]
pub struct SupersedeCheckpointJobInput {
    pub proof: CheckpointLeaseProof,
    pub replacement_job_id: String,
    pub replacement_proof_id: String,
    pub replacement_request_hash: String,
    pub replacement_source_sequence: i64,
    pub replacement_through: CheckpointFrontier,
    pub not_before: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinalizeCheckpointJobResult {
    pub inserted: bool,
    pub checkpoint_id: String,
    pub sequence: i64,
}
struct StoredCheckpointJob {
    record: CrdtCheckpointJobRecord,
    lease_token_hash: Option<[u8; 32]>,
    not_before_ms: i64,
    lease_expires_at_ms: Option<i64>,
}

fn stale_lease_err(code: &'static str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(code.into()),
        message: CHECKPOINT_LEASE_STALE_MSG.into(),
        details: None,
    }
}
fn map_write_err(err: tokio_postgres::Error) -> PgRwError {
    match pg_sqlstate(&err) {
        Some(SQLSTATE_FOREIGN_KEY_VIOLATION) => PgRwError::NotFound(WORK_NOT_FOUND_MSG.into()),
        Some(SQLSTATE_CHECK_VIOLATION) => PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
        Some(SQLSTATE_UNIQUE_VIOLATION) => PgRwError::Conflict {
            code: Some("crdt_conflict".into()),
            message: INVALID_INPUT_MSG.into(),
            details: None,
        },
        _ => map_pg_unavailable(err, CRDT_UNAVAILABLE_MSG),
    }
}
fn decode_hash_32(bytes: Vec<u8>) -> Result<[u8; 32], PgRwError> {
    bytes.try_into().map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))
}
fn decode_snapshot(row: &Row) -> Result<CrdtSnapshotRecord, PgRwError> {
    let compacted_sequence: i64 = row.try_get(2).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    let snapshot: Vec<u8> = row.try_get(1).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    if compacted_sequence < 0 || snapshot.is_empty() || snapshot.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES {
        return Err(unavailable(CRDT_UNAVAILABLE_MSG));
    }
    Ok(CrdtSnapshotRecord {
        work_id: row.try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        snapshot,
        compacted_sequence,
        updated_at: row.try_get(3).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
    })
}
fn decode_update(row: &Row) -> Result<CrdtUpdateRecord, PgRwError> {
    let payload: Vec<u8> = row.try_get(4).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    if payload.is_empty() || payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
        return Err(unavailable(CRDT_UNAVAILABLE_MSG));
    }
    Ok(CrdtUpdateRecord {
        work_id: row.try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        sequence: row.try_get(1).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        update_id: row.try_get(2).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        actor_user_id: row.try_get(3).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        payload,
        created_at: row.try_get(5).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
    })
}
pub(super) fn decode_receipt(row: &Row) -> Result<CrdtUpdateReceiptRecord, PgRwError> {
    let seq: Option<i64> = row.try_get(2).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    let Some(sequence) = seq.filter(|&s| s > 0) else {
        return Err(unavailable(CRDT_UNAVAILABLE_MSG));
    };
    let raw_hash: Vec<u8> = row.try_get(4).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    Ok(CrdtUpdateReceiptRecord {
        work_id: row.try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        update_id: row.try_get(1).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        sequence,
        actor_user_id: row.try_get(3).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
        payload_hash: decode_hash_32(raw_hash)?,
        created_at: row.try_get(5).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?,
    })
}
fn validate_checkpoint_job_fields(
    work_id: &str,
    surface_id: &str,
    job_id: &str,
    proof_id: &str,
    request_hash: &str,
    source_sequence: i64,
    through: &CheckpointFrontier,
) -> Result<(), PgRwError> {
    validate_work_id(work_id, INVALID_INPUT_MSG)?;
    let ok = is_safe_scope_id(surface_id)
        && is_pg_rfc_uuid(job_id)
        && is_pg_rfc_uuid(proof_id)
        && is_lowercase_hex_64(request_hash)
        && source_sequence > 0
        && is_logical_clock(&through.logical_clock)
        && is_safe_scope_id(&through.actor_id)
        && is_pg_rfc_uuid(&through.event_id);
    if !ok {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(())
}
fn validate_lease_proof(proof: &CheckpointLeaseProof) -> Result<i64, PgRwError> {
    validate_work_id(&proof.work_id, INVALID_INPUT_MSG)?;
    if !is_safe_scope_id(&proof.surface_id)
        || !is_pg_rfc_uuid(&proof.job_id)
        || !is_safe_scope_id(&proof.coordinator_id)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    parse_iso_utc_ms(&proof.now_iso, INVALID_INPUT_MSG)
}
fn decode_checkpoint_job(row: &Row) -> Result<StoredCheckpointJob, PgRwError> {
    let bad = || unavailable(CHECKPOINT_STORAGE_INVALID_MSG);
    let get = |i: usize| row.try_get::<_, String>(i).map_err(|_| bad());
    let work_id = get(0)?;
    let surface_id = get(1)?;
    let job_id = get(2)?;
    let proof_id = get(3)?;
    let request_hash = get(4)?;
    let source_sequence: i64 = row.try_get(5).map_err(|_| bad())?;
    let through_clock = get(6)?;
    let through_actor_id = get(7)?;
    let through_event_id = get(8)?;
    let status = CheckpointJobStatus::parse(&get(9)?).ok_or_else(bad)?;
    let attempt: i32 = row.try_get(10).map_err(|_| bad())?;
    let not_before = get(11)?;
    let lease_owner: Option<String> = row.try_get(12).map_err(|_| bad())?;
    let lease_token_hash = match row.try_get::<_, Option<Vec<u8>>>(13).map_err(|_| bad())? {
        Some(bytes) => Some(decode_hash_32(bytes).map_err(|_| bad())?),
        None => None,
    };
    let lease_expires_at: Option<String> = row.try_get(14).map_err(|_| bad())?;
    let result_hash: Option<String> = row.try_get(15).map_err(|_| bad())?;
    let result_checkpoint_id: Option<String> = row.try_get(16).map_err(|_| bad())?;
    let result_sequence: Option<i64> = row.try_get(17).map_err(|_| bad())?;
    let completed_at: Option<String> = row.try_get(18).map_err(|_| bad())?;
    let created_at = get(19)?;
    let updated_at = get(20)?;
    let not_before_ms = parse_iso_utc_ms(&not_before, CHECKPOINT_STORAGE_INVALID_MSG).map_err(|_| bad())?;
    let lease_expires_at_ms = match lease_expires_at.as_deref() {
        Some(raw) => Some(parse_iso_utc_ms(raw, CHECKPOINT_STORAGE_INVALID_MSG).map_err(|_| bad())?),
        None => None,
    };
    let base_ok = is_pg_rfc_uuid(&job_id) && is_pg_rfc_uuid(&proof_id) && is_lowercase_hex_64(&request_hash)
        && is_safe_scope_id(&surface_id) && is_safe_scope_id(&through_actor_id)
        && is_logical_clock(&through_clock) && is_pg_rfc_uuid(&through_event_id)
        && source_sequence > 0 && (0..=STUDIO_CRDT_CHECKPOINT_MAX_ATTEMPT).contains(&attempt);
    let lease_ok = lease_owner.as_deref().is_some_and(is_safe_scope_id)
        && lease_token_hash.is_some()
        && lease_expires_at_ms.is_some();
    let state_ok = match status {
        CheckpointJobStatus::Pending => {
            lease_owner.is_none() && lease_token_hash.is_none() && lease_expires_at.is_none()
                && result_hash.is_none() && result_checkpoint_id.is_none()
                && result_sequence.is_none() && completed_at.is_none()
        }
        CheckpointJobStatus::Leased => {
            lease_ok && result_hash.is_none() && result_checkpoint_id.is_none()
                && result_sequence.is_none() && completed_at.is_none()
        }
        CheckpointJobStatus::Completed => {
            lease_ok && result_hash.as_deref().is_some_and(is_lowercase_hex_64)
                && result_checkpoint_id.as_deref() == Some(job_id.as_str())
                && result_sequence.is_some_and(|s| s > 0) && completed_at.is_some()
        }
    };
    if !base_ok || !state_ok {
        return Err(bad());
    }
    Ok(StoredCheckpointJob {
        record: CrdtCheckpointJobRecord {
            work_id, surface_id, job_id, proof_id, request_hash, source_sequence,
            through: CheckpointFrontier { logical_clock: through_clock, actor_id: through_actor_id, event_id: through_event_id },
            status, attempt, not_before, lease_owner, lease_expires_at,
            result_hash, result_checkpoint_id, result_sequence, completed_at, created_at, updated_at,
        },
        lease_token_hash, not_before_ms, lease_expires_at_ms,
    })
}
pub(super) fn assert_receipt_matches(
    receipt: &CrdtUpdateReceiptRecord,
    expected_hash: &[u8; STUDIO_CRDT_PAYLOAD_HASH_LEN],
    expected_actor: Option<&str>,
) -> Result<(), PgRwError> {
    if !constant_time_eq(&receipt.payload_hash, expected_hash)
        || receipt.actor_user_id.as_deref() != expected_actor
    {
        return Err(PgRwError::Conflict {
            code: Some("crdt_update_id_conflict".into()),
            message: UPDATE_IDEMPOTENCY_CONFLICT_MSG.into(),
            details: None,
        });
    }
    Ok(())
}
fn assert_checkpoint_lease(stored: &StoredCheckpointJob, proof: &CheckpointLeaseProof, now_ms: i64, require_unexpired: bool) -> Result<(), PgRwError> {
    let expected = sha256(proof.lease_token.as_bytes());
    let token_ok = stored.lease_token_hash.as_ref().is_some_and(|h| constant_time_eq(h, &expected));
    let expired = require_unexpired && stored.lease_expires_at_ms.is_none_or(|ms| ms <= now_ms);
    if stored.record.job_id != proof.job_id
        || stored.record.lease_owner.as_deref() != Some(proof.coordinator_id.as_str())
        || !token_ok
        || expired
    {
        return Err(stale_lease_err("raster_checkpoint_lease_stale"));
    }
    Ok(())
}
pub(crate) async fn load_document_tx(tx: &Transaction<'_>, work_id: &str, after_sequence: Option<i64>) -> Result<CrdtHydrationState, PgRwError> {
    let snap_row = tx.query_opt(SELECT_SNAPSHOT_SQL, &[&work_id]).await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?;
    let stored = match snap_row.as_ref() {
        Some(row) => Some(decode_snapshot(row)?),
        None => None,
    };
    let (use_snap, eff_seq) = match (stored.as_ref(), after_sequence) {
        (Some(s), None) => (true, s.compacted_sequence),
        (Some(s), Some(after)) if s.compacted_sequence > after => (true, s.compacted_sequence),
        (_, Some(after)) => (false, after),
        (None, None) => (false, 0),
    };
    let rows = tx.query(SELECT_UPDATES_AFTER_SQL, &[&work_id, &eff_seq]).await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?;
    let mut updates = Vec::with_capacity(rows.len());
    for row in &rows {
        updates.push(decode_update(row)?);
    }
    Ok(CrdtHydrationState { snapshot: if use_snap { stored } else { None }, updates })
}
fn load_rr_snapshot(pool: &PgRwPool, work_id: &str, after_sequence: Option<i64>) -> Result<CrdtHydrationState, PgRwError> {
    let work = validate_work_id(work_id, INVALID_INPUT_MSG)?;
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(move |mut client| async move {
        let tx = begin_tx(&mut client, Some(IsolationLevel::RepeatableRead), true, uses_tx_pooler, CRDT_UNAVAILABLE_MSG).await?;
        let outcome = load_document_tx(&tx, &work, after_sequence).await;
        finish_tx(tx, outcome, CRDT_UNAVAILABLE_MSG).await
    })
}
async fn select_checkpoint_job_tx(tx: &Transaction<'_>, work_id: &str, surface_id: &str) -> Result<Option<StoredCheckpointJob>, PgRwError> {
    let row = tx.query_opt(SELECT_CHECKPOINT_JOB_SQL, &[&work_id, &surface_id]).await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?;
    match row.as_ref() {
        Some(r) => decode_checkpoint_job(r).map(Some),
        None => Ok(None),
    }
}
pub(super) async fn persist_receipt_and_update_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    update_id: &str,
    actor_user_id: Option<&str>,
    payload: &[u8],
    created_at: &str,
) -> Result<Option<CrdtUpdateReceiptRecord>, PgRwError> {
    let hash = sha256(payload);
    let hash_slice = hash.as_slice();
    if tx.query_opt(INSERT_RECEIPT_DO_NOTHING_SQL, &[&work_id, &update_id, &actor_user_id, &hash_slice, &created_at]).await.map_err(map_write_err)?.is_none() {
        return Ok(None);
    }
    let inserted = tx.query_opt(INSERT_UPDATE_DO_NOTHING_SQL, &[&work_id, &update_id, &actor_user_id, &payload, &created_at])
        .await.map_err(map_write_err)?.ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?;
    let seq: i64 = inserted.try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))?;
    let completed = tx.query_opt(COMPLETE_RECEIPT_SQL, &[&work_id, &update_id, &seq])
        .await.map_err(map_write_err)?.ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?;
    decode_receipt(&completed).map(Some)
}

/// 스냅샷 + 이후 업데이트를 `READ ONLY` + `REPEATABLE READ` 단일 스냅샷으로 조회한다(잠금 없음).
pub fn load_document(pool: &PgRwPool, work_id: &str) -> Result<CrdtHydrationState, PgRwError> {
    load_rr_snapshot(pool, work_id, None)
}
/// `after_sequence` 이후 catch-up 상태를 `READ ONLY` + `REPEATABLE READ`로 조회한다(잠금 없음).
pub fn load_catch_up(pool: &PgRwPool, work_id: &str, after_sequence: i64) -> Result<CrdtHydrationState, PgRwError> {
    if after_sequence < 0 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    load_rr_snapshot(pool, work_id, Some(after_sequence))
}
/// 단일 순수 `SELECT`로 `after_sequence` 이후 업데이트 목록을 조회한다(잠금 없음).
pub fn list_updates_after(pool: &PgRwPool, work_id: &str, after_sequence: i64) -> Result<Vec<CrdtUpdateRecord>, PgRwError> {
    let work = validate_work_id(work_id, INVALID_INPUT_MSG)?;
    if after_sequence < 0 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(SELECT_UPDATES_AFTER_SQL, &[&work, &after_sequence]).await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?;
            let mut updates = Vec::with_capacity(rows.len());
            for row in &rows {
                updates.push(decode_update(row)?);
            }
            Ok(updates)
        })
    })
}
/// 작품별 advisory lock 아래 멱등 영수증 선점 + 업데이트 적재 + 시퀀스 완결을 수행한다.
pub fn append_update<F>(pool: &PgRwPool, input: AppendCrdtUpdateInput, validate: F) -> Result<AppendCrdtUpdateResult, PgRwError>
where
    F: FnOnce(&CrdtHydrationState) -> Result<(), PgRwError> + 'static,
{
    let work = validate_work_id(&input.work_id, INVALID_INPUT_MSG)?;
    let update_id = validate_bounded_id(&input.update_id, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?;
    parse_iso_utc_ms(&input.created_at, INVALID_INPUT_MSG)?;
    if input.payload.is_empty() || input.payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let actor = match input.actor_user_id.as_deref() {
        Some(a) => Some(validate_bounded_id(a, 1, STUDIO_CRDT_UPDATE_ID_MAX_CHARS, INVALID_INPUT_MSG)?),
        None => None,
    };
    let expected_hash = sha256(&input.payload);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, CRDT_UNAVAILABLE_MSG).await?;
            if let Some(existing) = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id]).await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))? {
                let receipt = decode_receipt(&existing)?;
                assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
                return Ok(AppendCrdtUpdateResult { inserted: false, receipt });
            }
            let current = load_document_tx(tx, &work, None).await?;
            validate(&current)?;
            if let Some(receipt) = persist_receipt_and_update_tx(tx, &work, &update_id, actor.as_deref(), &input.payload, &input.created_at).await? {
                return Ok(AppendCrdtUpdateResult { inserted: true, receipt });
            }
            let conflicting = tx.query_opt(SELECT_RECEIPT_SQL, &[&work, &update_id])
                .await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?.ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?;
            let receipt = decode_receipt(&conflicting)?;
            assert_receipt_matches(&receipt, &expected_hash, actor.as_deref())?;
            Ok(AppendCrdtUpdateResult { inserted: false, receipt })
        })
    })
}
/// CRDT advisory lock 아래 스냅샷을 단조 전진시키고 `through_sequence` 이하 업데이트를 삭제한다.
pub fn compact(pool: &PgRwPool, input: CompactCrdtInput) -> Result<bool, PgRwError> {
    let work = validate_work_id(&input.work_id, INVALID_INPUT_MSG)?;
    parse_iso_utc_ms(&input.updated_at, INVALID_INPUT_MSG)?;
    if input.through_sequence < 0 || input.snapshot.is_empty() || input.snapshot.len() > STUDIO_CRDT_SNAPSHOT_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, CRDT_UNAVAILABLE_MSG).await?;
            let snap_bytes = input.snapshot.as_slice();
            if tx.query_opt(UPSERT_SNAPSHOT_COMPACT_SQL, &[&work, &snap_bytes, &input.through_sequence, &input.updated_at]).await.map_err(map_write_err)?.is_none() {
                return Ok(false);
            }
            tx.execute(DELETE_UPDATES_THROUGH_SQL, &[&work, &input.through_sequence]).await.map_err(map_write_err)?;
            Ok(true)
        })
    })
}
/// 노드별 대기 CRDT 작업량을 기록하고 선택적으로 30초 경과 행을 정리한다 (`0012`).
pub fn report_node_load(pool: &PgRwPool, node_id: &str, pending_operations: i32, now_ms: u64, cleanup_stale: bool) -> Result<(), PgRwError> {
    let node = validate_bounded_id(node_id, 1, 160, INVALID_INPUT_MSG)?;
    if pending_operations < 0 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let now_iso = format_iso8601_utc(now_ms);
    let cutoff_iso = format_iso8601_utc(now_ms.saturating_sub(STUDIO_CRDT_NODE_LOAD_STALE_CLEANUP_MS));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(UPSERT_NODE_LOAD_SQL, &[&node, &pending_operations, &now_iso]).await.map_err(map_write_err)?;
            if cleanup_stale {
                tx.execute(DELETE_STALE_NODE_LOAD_SQL, &[&cutoff_iso]).await.map_err(map_write_err)?;
            }
            Ok(())
        })
    })
}
/// `stale_after_ms` 이내 보고된 전체 노드 대기 작업량 합계를 잠금 없이 조회한다 (`0012`).
pub fn read_cluster_load(pool: &PgRwPool, now_ms: u64, stale_after_ms: u64) -> Result<i64, PgRwError> {
    let cutoff_iso = format_iso8601_utc(now_ms.saturating_sub(stale_after_ms));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            client.query_opt(SELECT_CLUSTER_LOAD_SQL, &[&cutoff_iso])
                .await.map_err(|e| map_pg_unavailable(e, CRDT_UNAVAILABLE_MSG))?
                .ok_or_else(|| unavailable(CRDT_UNAVAILABLE_MSG))?
                .try_get(0).map_err(|_| unavailable(CRDT_UNAVAILABLE_MSG))
        })
    })
}
pub fn enqueue_checkpoint_job(pool: &PgRwPool, input: EnqueueCheckpointJobInput) -> Result<bool, PgRwError> {
    validate_checkpoint_job_fields(&input.work_id, &input.surface_id, &input.job_id, &input.proof_id, &input.request_hash, input.source_sequence, &input.through)?;
    parse_iso_utc_ms(&input.now_iso, INVALID_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &input.work_id, CRDT_UNAVAILABLE_MSG).await?;
            let existing = select_checkpoint_job_tx(tx, &input.work_id, &input.surface_id).await?;
            if existing.as_ref().is_some_and(|c| c.record.status != CheckpointJobStatus::Completed || c.record.request_hash == input.request_hash) {
                return Ok(false);
            }
            let params: &[&(dyn ToSql + Sync)] = &[
                &input.work_id, &input.surface_id, &input.job_id, &input.proof_id, &input.request_hash,
                &input.source_sequence, &input.through.logical_clock, &input.through.actor_id, &input.through.event_id, &input.now_iso,
            ];
            if existing.is_none() {
                tx.execute(INSERT_CHECKPOINT_JOB_SQL, params).await.map_err(map_write_err)?;
                Ok(true)
            } else {
                Ok(tx.query_opt(REQUEUE_CHECKPOINT_JOB_SQL, params).await.map_err(map_write_err)?.is_some())
            }
        })
    })
}
pub fn claim_checkpoint_job(pool: &PgRwPool, input: ClaimCheckpointJobInput) -> Result<Option<CrdtCheckpointJobRecord>, PgRwError> {
    validate_work_id(&input.work_id, INVALID_INPUT_MSG)?;
    if !is_safe_scope_id(&input.surface_id) || !is_safe_scope_id(&input.coordinator_id) || input.lease_token.is_empty() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let now_ms = parse_iso_utc_ms(&input.now_iso, INVALID_INPUT_MSG)?;
    parse_iso_utc_ms(&input.lease_expires_at, INVALID_INPUT_MSG)?;
    let token_hash = sha256(input.lease_token.as_bytes());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &input.work_id, CRDT_UNAVAILABLE_MSG).await?;
            let Some(existing) = select_checkpoint_job_tx(tx, &input.work_id, &input.surface_id).await? else {
                return Ok(None);
            };
            let ready = match existing.record.status {
                CheckpointJobStatus::Pending => existing.not_before_ms <= now_ms,
                CheckpointJobStatus::Leased => existing.lease_expires_at_ms.is_some_and(|ms| ms <= now_ms),
                CheckpointJobStatus::Completed => false,
            };
            if !ready {
                return Ok(None);
            }
            let expected_status = existing.record.status.as_str();
            let hash_slice = token_hash.as_slice();
            let row = tx.query_opt(
                CLAIM_CHECKPOINT_JOB_SQL,
                &[&input.work_id, &input.surface_id, &existing.record.job_id, &expected_status, &input.coordinator_id, &hash_slice, &input.lease_expires_at, &input.now_iso],
            ).await.map_err(map_write_err)?;
            match row.as_ref() {
                Some(r) => decode_checkpoint_job(r).map(|j| Some(j.record)),
                None => Ok(None),
            }
        })
    })
}
/// 만료되지 않은 유효 임대 소유자만 지연 반환한다. 만료 임대 복구는 `claim_checkpoint_job`이 맡으므로 `require_unexpired: true`를 강제한다.
pub fn defer_checkpoint_job(pool: &PgRwPool, proof: CheckpointLeaseProof, not_before: &str) -> Result<bool, PgRwError> {
    let now_ms = validate_lease_proof(&proof)?;
    parse_iso_utc_ms(not_before, INVALID_INPUT_MSG)?;
    let not_before_owned = not_before.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &proof.work_id, CRDT_UNAVAILABLE_MSG).await?;
            let Some(existing) = select_checkpoint_job_tx(tx, &proof.work_id, &proof.surface_id).await? else { return Ok(false); };
            if existing.record.status != CheckpointJobStatus::Leased {
                return Ok(false);
            }
            assert_checkpoint_lease(&existing, &proof, now_ms, true)?;
            Ok(tx.query_opt(DEFER_CHECKPOINT_JOB_SQL, &[&proof.work_id, &proof.surface_id, &proof.job_id, &not_before_owned, &proof.now_iso]).await.map_err(map_write_err)?.is_some())
        })
    })
}
/// 만료되지 않은 유효 임대 소유자만 후속 작업으로 교체한다. 만료 임대 복구는 `claim_checkpoint_job` 경로가 담당하므로 `require_unexpired: true`를 강제한다.
pub fn supersede_checkpoint_job(pool: &PgRwPool, input: SupersedeCheckpointJobInput) -> Result<bool, PgRwError> {
    validate_checkpoint_job_fields(&input.proof.work_id, &input.proof.surface_id, &input.replacement_job_id, &input.replacement_proof_id, &input.replacement_request_hash, input.replacement_source_sequence, &input.replacement_through)?;
    let now_ms = validate_lease_proof(&input.proof)?;
    parse_iso_utc_ms(&input.not_before, INVALID_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &input.proof.work_id, CRDT_UNAVAILABLE_MSG).await?;
            let Some(existing) = select_checkpoint_job_tx(tx, &input.proof.work_id, &input.proof.surface_id).await? else { return Ok(false); };
            if existing.record.status != CheckpointJobStatus::Leased {
                return Ok(false);
            }
            assert_checkpoint_lease(&existing, &input.proof, now_ms, true)?;
            Ok(tx.query_opt(
                SUPERSEDE_CHECKPOINT_JOB_SQL,
                &[
                    &input.proof.work_id, &input.proof.surface_id, &input.proof.job_id,
                    &input.replacement_job_id, &input.replacement_proof_id, &input.replacement_request_hash,
                    &input.replacement_source_sequence, &input.replacement_through.logical_clock,
                    &input.replacement_through.actor_id, &input.replacement_through.event_id,
                    &input.not_before, &input.proof.now_iso,
                ],
            ).await.map_err(map_write_err)?.is_some())
        })
    })
}
/// 임대 유효성 확인 후 신뢰된 체크포인트 CRDT 업데이트를 적재하고 작업을 `completed`로 마감한다.
pub fn finalize_checkpoint_job<F>(pool: &PgRwPool, proof: CheckpointLeaseProof, result_hash: &str, build: F) -> Result<FinalizeCheckpointJobResult, PgRwError>
where
    F: FnOnce(&CrdtCheckpointJobRecord, &CrdtHydrationState) -> Result<Vec<u8>, PgRwError> + 'static,
{
    let now_ms = validate_lease_proof(&proof)?;
    if !is_lowercase_hex_64(result_hash) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let expected_hash = result_hash.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &proof.work_id, CRDT_UNAVAILABLE_MSG).await?;
            let Some(existing) = select_checkpoint_job_tx(tx, &proof.work_id, &proof.surface_id).await? else {
                return Err(stale_lease_err("raster_checkpoint_lease_stale"));
            };
            if existing.record.status == CheckpointJobStatus::Completed {
                assert_checkpoint_lease(&existing, &proof, now_ms, false)?;
                let seq = existing.record.result_sequence.ok_or_else(|| unavailable(CHECKPOINT_STORAGE_INVALID_MSG))?;
                if existing.record.result_hash.as_deref() != Some(expected_hash.as_str())
                    || existing.record.result_checkpoint_id.as_deref() != Some(existing.record.job_id.as_str())
                {
                    return Err(stale_lease_err("raster_checkpoint_result_conflict"));
                }
                return Ok(FinalizeCheckpointJobResult { inserted: false, checkpoint_id: existing.record.job_id, sequence: seq });
            }
            if existing.record.status != CheckpointJobStatus::Leased {
                return Err(stale_lease_err("raster_checkpoint_lease_stale"));
            }
            assert_checkpoint_lease(&existing, &proof, now_ms, true)?;
            let hydration = load_document_tx(tx, &proof.work_id, None).await?;
            let payload = build(&existing.record, &hydration)?;
            if payload.is_empty() || payload.len() > STUDIO_CRDT_UPDATE_MAX_BYTES {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
            }
            let receipt = persist_receipt_and_update_tx(tx, &proof.work_id, &existing.record.job_id, None, &payload, &proof.now_iso)
                .await?.ok_or_else(|| unavailable(CHECKPOINT_STORAGE_INVALID_MSG))?;
            tx.query_opt(COMPLETE_CHECKPOINT_JOB_SQL, &[&proof.work_id, &proof.surface_id, &existing.record.job_id, &expected_hash, &receipt.sequence, &proof.now_iso])
                .await.map_err(map_write_err)?
                .ok_or_else(|| stale_lease_err("raster_checkpoint_lease_stale"))?;
            Ok(FinalizeCheckpointJobResult { inserted: true, checkpoint_id: existing.record.job_id, sequence: receipt.sequence })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::test_support::*;
    use super::*;

    const ALL_SQL: [&str; 18] = [
        SELECT_SNAPSHOT_SQL, SELECT_UPDATES_AFTER_SQL, SELECT_RECEIPT_SQL,
        INSERT_RECEIPT_DO_NOTHING_SQL, INSERT_UPDATE_DO_NOTHING_SQL, COMPLETE_RECEIPT_SQL,
        UPSERT_SNAPSHOT_COMPACT_SQL, DELETE_UPDATES_THROUGH_SQL, UPSERT_NODE_LOAD_SQL,
        DELETE_STALE_NODE_LOAD_SQL, SELECT_CLUSTER_LOAD_SQL, SELECT_CHECKPOINT_JOB_SQL,
        INSERT_CHECKPOINT_JOB_SQL, REQUEUE_CHECKPOINT_JOB_SQL, CLAIM_CHECKPOINT_JOB_SQL,
        DEFER_CHECKPOINT_JOB_SQL, SUPERSEDE_CHECKPOINT_JOB_SQL, COMPLETE_CHECKPOINT_JOB_SQL,
    ];

    #[test]
    fn sql_contracts_zero_ddl_ro_lock_free_and_sequential_placeholders() {
        assert_zero_ddl(&ALL_SQL);
        assert_ro_lock_free(&[SELECT_SNAPSHOT_SQL, SELECT_UPDATES_AFTER_SQL, SELECT_RECEIPT_SQL, SELECT_CLUSTER_LOAD_SQL, SELECT_CHECKPOINT_JOB_SQL]);
        for sql in ALL_SQL {
            assert_sequential_placeholders(sql);
        }
        assert!(SELECT_SNAPSHOT_SQL.contains(r#"to_char(("updatedAt" AT TIME ZONE 'UTC')"#));
        assert!(SELECT_UPDATES_AFTER_SQL.contains(r#"to_char(("createdAt" AT TIME ZONE 'UTC')"#));
        assert!(SELECT_CHECKPOINT_JOB_SQL.contains("leaseExpiresAt") && CLAIM_CHECKPOINT_JOB_SQL.contains("leaseExpiresAt"));
        assert!(!INSERT_UPDATE_DO_NOTHING_SQL.contains(r#"("workId", "sequence""#));
        assert!(COMPLETE_CHECKPOINT_JOB_SQL.contains(r#""resultCheckpointId" = "jobId""#));
    }

    #[test]
    fn checkpoint_validation_and_error_redaction() {
        let frontier = CheckpointFrontier {
            logical_clock: "12".into(),
            actor_id: "actor-1".into(),
            event_id: "550e8400-e29b-41d4-a716-446655440000".into(),
        };
        let hash = "a".repeat(64);
        assert!(validate_checkpoint_job_fields("work-1", "surface:main", "550e8400-e29b-41d4-a716-446655440001", "550e8400-e29b-41d4-a716-446655440002", &hash, 1, &frontier).is_ok());
        assert!(validate_checkpoint_job_fields("work-1", "surface:main", "not-a-uuid", "550e8400-e29b-41d4-a716-446655440002", &hash, 1, &frontier).is_err());
        let msg = unavailable(CRDT_UNAVAILABLE_MSG).to_string();
        assert!(!msg.contains("postgres://") && !msg.contains("SQLSTATE"));
        let h1 = sha256(b"payload-a");
        let h2 = sha256(b"payload-b");
        let receipt = CrdtUpdateReceiptRecord {
            work_id: "work-1".into(), update_id: "upd-1".into(), sequence: 1,
            actor_user_id: Some("u-1".into()), payload_hash: h1, created_at: "2026-12-27T00:00:00.000Z".into(),
        };
        assert!(assert_receipt_matches(&receipt, &h1, Some("u-1")).is_ok());
        assert!(matches!(assert_receipt_matches(&receipt, &h2, Some("u-1")), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "crdt_update_id_conflict"));
        assert!(matches!(assert_receipt_matches(&receipt, &h1, Some("u-2")), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "crdt_update_id_conflict"));
        assert!(matches!(assert_receipt_matches(&receipt, &h1, None), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "crdt_update_id_conflict"));
    }
}
