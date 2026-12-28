#![forbid(unsafe_code)]
//! `creator_work_live_lock*` (`0006` + `0017`) 및 `creator_work_op_*` (`0111`) PostgreSQL 17 저장소.
//!
//! - **`0017` 필수 계약:** `creator_work_live_lock.revision` 컬럼은 기본값이 제거(`DROP DEFAULT`, `NOT NULL`)됐다.
//!   따라서 모든 잠금 생성·갱신·만료·해제는 같은 transaction-scoped advisory lock 트랜잭션 안에서
//!   `creator_work_live_lock_clock`을 원자적으로 증가시킨 뒤 그 `revision`을 기록하거나 반환한다.
//! - **op 로그 잠금 순서(`studio-live-op.repository.ts`):** 교착 방지를 위해 CRDT advisory lock을 먼저 얻고
//!   op 로그 advisory lock을 이어서 잡는다.
//! - `list_ops_after`, `load_op_snapshot`은 순수 `SELECT`(`with_query_client`, 잠금 없음)로 동작한다.
//! - 런타임 DDL 금지, DB 오류 원문 비식별화.

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use super::{
    acquire_work_lock, map_pg_unavailable, pg_sqlstate, unavailable, validate_bounded_id,
    validate_work_id, ADVISORY_LOCK_CRDT_SQL, ADVISORY_LOCK_LIVE_LOCK_SQL,
    ADVISORY_LOCK_OP_LOG_SQL, SQLSTATE_CHECK_VIOLATION, SQLSTATE_FOREIGN_KEY_VIOLATION,
    SQLSTATE_UNIQUE_VIOLATION,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const STUDIO_LIVE_LOCK_LIMIT_PER_WORK: usize = 200;
pub const STUDIO_LIVE_LOCK_EXPIRY_WORK_BATCH_LIMIT: i64 = 128;
pub const STUDIO_ACOUSTIC_RESOURCE_PREFIX: &str = "studio-acoustic:";
pub const STUDIO_OP_MAX_BYTES: usize = 48 * 1_024;
pub const STUDIO_OP_SNAPSHOT_MAX_BYTES: usize = 16 * 1_024 * 1_024;

const LOCK_UNAVAILABLE_MSG: &str = "실시간 편집 잠금 저장소를 사용할 수 없어요.";
const OP_UNAVAILABLE_MSG: &str = "실시간 작업 로그 저장소를 사용할 수 없어요.";
const INVALID_LOCK_INPUT_MSG: &str = "편집 잠금 요청 값을 확인해 주세요.";
const INVALID_OP_INPUT_MSG: &str = "작업 로그 요청 값을 확인해 주세요.";
const ACOUSTIC_RESERVED_MSG: &str = "서버가 예약한 음향 리소스에는 일반 잠금을 걸 수 없어요.";
const WORK_NOT_FOUND_MSG: &str = "작업을 찾을 수 없어요.";
const OP_REPLAY_CONFLICT_MSG: &str = "같은 작업 ID가 다른 내용 또는 사용자로 이미 기록됐어요.";

const INCREMENT_CLOCK_SQL: &str = r#"INSERT INTO "creator_work_live_lock_clock" ("workId", "revision", "updatedAt") VALUES ($1::text, 1, statement_timestamp()) ON CONFLICT ("workId") DO UPDATE SET "revision" = "creator_work_live_lock_clock"."revision" + 1, "updatedAt" = statement_timestamp() RETURNING "revision"::bigint"#;
const SELECT_CLOCK_SQL: &str = r#"SELECT "revision"::bigint FROM "creator_work_live_lock_clock" WHERE "workId" = $1::text LIMIT 1"#;
const DELETE_EXPIRED_FOR_WORK_SQL: &str = r#"DELETE FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "expiresAt" <= statement_timestamp() RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_GENERIC_LOCKS_BOUNDED_SQL: &str = r#"SELECT "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "resourceId" NOT LIKE $2::text ORDER BY "resourceId" ASC LIMIT $3::bigint"#;
const SELECT_ACTIVE_LOCKS_SQL: &str = r#"SELECT "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "expiresAt" > statement_timestamp() ORDER BY "resourceId" ASC"#;
const INSERT_LIVE_LOCK_SQL: &str = r#"INSERT INTO "creator_work_live_lock" ("workId", "resourceId", "leaseId", "acquisitionId", "ownerConnectionId", "ownerName", "revision", "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint, statement_timestamp() + (($8::bigint)::double precision * interval '1 millisecond')) RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_LIVE_LOCK_SQL: &str = r#"UPDATE "creator_work_live_lock" SET "leaseId" = $5::text, "ownerName" = $6::text, "revision" = $7::bigint, "acquisitionId" = $8::text, "expiresAt" = statement_timestamp() + (($9::bigint)::double precision * interval '1 millisecond'), "updatedAt" = statement_timestamp() WHERE "workId" = $1::text AND "resourceId" = $2::text AND "ownerConnectionId" = $3::text AND "leaseId" = $4::text RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_LIVE_LOCK_SQL: &str = r#"DELETE FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "resourceId" = $2::text AND "ownerConnectionId" = $3::text AND "leaseId" = $4::text RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_LIVE_LOCK_WITH_ACQ_SQL: &str = r#"DELETE FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "resourceId" = $2::text AND "ownerConnectionId" = $3::text AND "leaseId" = $4::text AND "acquisitionId" = $5::text RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_CONNECTION_LOCKS_SQL: &str = r#"DELETE FROM "creator_work_live_lock" WHERE "workId" = $1::text AND "ownerConnectionId" = $2::text RETURNING "workId"::text, "resourceId"::text, "leaseId"::text, "acquisitionId"::text, "ownerConnectionId"::text, "ownerName"::text, "revision"::bigint, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_EXPIRED_WORK_IDS_SQL: &str = r#"SELECT DISTINCT "workId"::text FROM "creator_work_live_lock" WHERE "expiresAt" <= statement_timestamp() ORDER BY "workId" ASC LIMIT $1::bigint"#;

const SELECT_OP_BY_ID_SQL: &str = r#"SELECT "workId"::text, "sequence"::bigint, "opId"::text, "actorId"::text, "actorUserId"::text, "op", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_op_log" WHERE "workId" = $1::text AND "opId" = $2::text LIMIT 1"#;
const INSERT_OP_DO_NOTHING_SQL: &str = r#"INSERT INTO "creator_work_op_log" ("workId", "opId", "actorId", "actorUserId", "op") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb) ON CONFLICT ("workId", "opId") DO NOTHING RETURNING "workId"::text, "sequence"::bigint, "opId"::text, "actorId"::text, "actorUserId"::text, "op", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_OPS_AFTER_SQL: &str = r#"SELECT "workId"::text, "sequence"::bigint, "opId"::text, "actorId"::text, "actorUserId"::text, "op", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_op_log" WHERE "workId" = $1::text AND "sequence" > $2::bigint ORDER BY "sequence" ASC"#;
const SELECT_OP_SNAPSHOT_SQL: &str = r#"SELECT "workId"::text, "seq"::bigint, "snapshot", to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "creator_work_op_snapshot" WHERE "workId" = $1::text LIMIT 1"#;
const UPSERT_OP_SNAPSHOT_SQL: &str = r#"INSERT INTO "creator_work_op_snapshot" ("workId", "seq", "snapshot", "updatedAt") VALUES ($1::text, $2::bigint, $3::jsonb, statement_timestamp()) ON CONFLICT ("workId") DO UPDATE SET "seq" = EXCLUDED."seq", "snapshot" = EXCLUDED."snapshot", "updatedAt" = statement_timestamp() WHERE "creator_work_op_snapshot"."seq" < EXCLUDED."seq" RETURNING "seq"::bigint"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LiveLockResourceScope<'a> {
    Page { page_id: &'a str },
    Layer { page_id: &'a str, layer_id: &'a str },
    Element { page_id: &'a str, element_id: &'a str },
}

pub fn is_generic_resource(resource_id: &str) -> bool {
    !resource_id.starts_with(STUDIO_ACOUSTIC_RESOURCE_PREFIX)
}

pub fn parse_live_lock_resource_scope(resource_id: &str) -> Option<LiveLockResourceScope<'_>> {
    if let Some(page_id) = resource_id.strip_prefix("page:") {
        return (!page_id.is_empty()).then_some(LiveLockResourceScope::Page { page_id });
    }
    if let Some(rest) = resource_id.strip_prefix("layer:") {
        let (page_id, layer_id) = rest.split_once(':')?;
        return (!page_id.is_empty() && !layer_id.is_empty())
            .then_some(LiveLockResourceScope::Layer { page_id, layer_id });
    }
    let rest = resource_id.strip_prefix("element:")?;
    let (page_id, element_id) = rest.split_once(':')?;
    (!page_id.is_empty() && !element_id.is_empty())
        .then_some(LiveLockResourceScope::Element { page_id, element_id })
}

/// `packages/contracts/src/studio-live-lock-resource.ts`의 계층 충돌 규칙을 그대로 구현한다.
pub fn live_lock_resources_conflict(left: &str, right: &str) -> bool {
    if left == right {
        return true;
    }
    let (Some(l), Some(r)) = (
        parse_live_lock_resource_scope(left),
        parse_live_lock_resource_scope(right),
    ) else {
        return false;
    };
    let (lp, l_is_page) = match l {
        LiveLockResourceScope::Page { page_id } => (page_id, true),
        LiveLockResourceScope::Layer { page_id, .. }
        | LiveLockResourceScope::Element { page_id, .. } => (page_id, false),
    };
    let (rp, r_is_page) = match r {
        LiveLockResourceScope::Page { page_id } => (page_id, true),
        LiveLockResourceScope::Layer { page_id, .. }
        | LiveLockResourceScope::Element { page_id, .. } => (page_id, false),
    };
    lp == rp && (l_is_page || r_is_page)
}

pub fn create_acquisition_id(request_id: &str, nonce: &str) -> String {
    format!("{request_id}.{nonce}")
}

pub fn request_id_from_acquisition_id(acquisition_id: &str) -> &str {
    acquisition_id
        .split_once('.')
        .map_or(acquisition_id, |(prefix, _)| prefix)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveLockRecord {
    pub work_id: String,
    pub resource_id: String,
    pub lease_id: String,
    pub acquisition_id: String,
    pub owner_connection_id: String,
    pub owner_name: String,
    pub revision: i64,
    pub expires_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveLockSnapshot {
    pub revision: i64,
    pub locks: Vec<LiveLockRecord>,
}

#[derive(Debug, Clone)]
pub struct AcquireLiveLockInput {
    pub work_id: String,
    pub resource_id: String,
    pub requested_lease_id: String,
    pub rotate_lease: bool,
    pub renew_lease_id: Option<String>,
    pub acquisition_id: String,
    pub owner_connection_id: String,
    pub owner_name: String,
    pub lease_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AcquireLiveLockResult {
    Acquired { lock: LiveLockRecord, created: bool },
    Conflict { lock: LiveLockRecord },
    Stale { lock: Option<LiveLockRecord> },
    Limit,
}

#[derive(Debug, Clone)]
pub struct ReleaseLiveLockInput {
    pub work_id: String,
    pub resource_id: String,
    pub lease_id: String,
    pub owner_connection_id: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LiveOpRecord {
    pub work_id: String,
    pub sequence: i64,
    pub op_id: String,
    pub actor_id: String,
    pub actor_user_id: Option<String>,
    pub op: Value,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct AppendLiveOpInput {
    pub work_id: String,
    pub op_id: String,
    pub actor_id: String,
    pub actor_user_id: String,
    pub op: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct AppendLiveOpResult {
    pub inserted: bool,
    pub record: LiveOpRecord,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LiveOpStoredSnapshot {
    pub work_id: String,
    pub seq: i64,
    pub state: Value,
    pub op_ids: Vec<String>,
    pub updated_at: String,
}

fn map_write_err(err: tokio_postgres::Error, fallback: &'static str) -> PgRwError {
    match pg_sqlstate(&err) {
        Some(SQLSTATE_FOREIGN_KEY_VIOLATION) => PgRwError::NotFound(WORK_NOT_FOUND_MSG.into()),
        Some(SQLSTATE_CHECK_VIOLATION) => PgRwError::BadRequest(INVALID_LOCK_INPUT_MSG.into()),
        Some(SQLSTATE_UNIQUE_VIOLATION) => PgRwError::Conflict {
            code: Some("studio_live_conflict".into()),
            message: fallback.into(),
            details: None,
        },
        _ => map_pg_unavailable(err, fallback),
    }
}

fn require_generic_resource(resource_id: &str) -> Result<String, PgRwError> {
    let clean = validate_bounded_id(resource_id, 1, 200, INVALID_LOCK_INPUT_MSG)?;
    if !is_generic_resource(&clean) {
        return Err(PgRwError::BadRequest(ACOUSTIC_RESERVED_MSG.into()));
    }
    Ok(clean)
}

fn decode_lock(row: &Row) -> Result<LiveLockRecord, PgRwError> {
    let revision: i64 = row.try_get(6).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?;
    if revision <= 0 {
        return Err(unavailable(LOCK_UNAVAILABLE_MSG));
    }
    Ok(LiveLockRecord {
        work_id: row.try_get(0).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        resource_id: row.try_get(1).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        lease_id: row.try_get(2).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        acquisition_id: row.try_get(3).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        owner_connection_id: row.try_get(4).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        owner_name: row.try_get(5).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
        revision,
        expires_at: row.try_get(7).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
    })
}

fn decode_op(row: &Row) -> Result<LiveOpRecord, PgRwError> {
    let sequence: i64 = row.try_get(1).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?;
    let op: Value = row.try_get(5).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?;
    if sequence <= 0 || !op.is_object() {
        return Err(unavailable(OP_UNAVAILABLE_MSG));
    }
    Ok(LiveOpRecord {
        work_id: row.try_get(0).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
        sequence,
        op_id: row.try_get(2).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
        actor_id: row.try_get(3).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
        actor_user_id: row.try_get(4).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
        op,
        created_at: row.try_get(6).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
    })
}

/// 같은 트랜잭션 안에서 작품 잠금 시계(`creator_work_live_lock_clock`)를 원자적으로 1 증가시킨다 (`0017`).
async fn next_live_lock_revision_tx(tx: &Transaction<'_>, work_id: &str) -> Result<i64, PgRwError> {
    let row = tx
        .query_opt(INCREMENT_CLOCK_SQL, &[&work_id])
        .await
        .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?
        .ok_or_else(|| unavailable(LOCK_UNAVAILABLE_MSG))?;
    let rev: i64 = row.try_get(0).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?;
    if rev <= 0 {
        return Err(unavailable(LOCK_UNAVAILABLE_MSG));
    }
    Ok(rev)
}

fn canonical_json(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let sorted: BTreeMap<&String, &Value> = map.iter().collect();
            let mut out = String::from("{");
            for (idx, (k, v)) in sorted.into_iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).unwrap_or_else(|_| "\"\"".into()));
                out.push(':');
                out.push_str(&canonical_json(v));
            }
            out.push('}');
            out
        }
        Value::Array(items) => {
            let mut out = String::from("[");
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&canonical_json(item));
            }
            out.push(']');
            out
        }
        other => serde_json::to_string(other).unwrap_or_else(|_| "null".into()),
    }
}

fn check_op_replay(existing: &LiveOpRecord, actor_user_id: &str, incoming_op: &Value) -> Result<(), PgRwError> {
    if existing.actor_user_id.as_deref() != Some(actor_user_id)
        || canonical_json(&existing.op) != canonical_json(incoming_op)
    {
        return Err(PgRwError::Conflict {
            code: Some("studio_op_replay_conflict".into()),
            message: OP_REPLAY_CONFLICT_MSG.into(),
            details: None,
        });
    }
    Ok(())
}

/// 편집 잠금을 획득하거나 갱신한다 (`0006` + `0017` 시계 원자 증가).
pub fn acquire_live_lock(
    pool: &PgRwPool,
    input: AcquireLiveLockInput,
) -> Result<AcquireLiveLockResult, PgRwError> {
    let work = validate_work_id(&input.work_id, INVALID_LOCK_INPUT_MSG)?;
    let resource_id = require_generic_resource(&input.resource_id)?;
    let requested_lease_id = validate_bounded_id(&input.requested_lease_id, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    let acquisition_id = validate_bounded_id(&input.acquisition_id, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    let owner_conn = validate_bounded_id(&input.owner_connection_id, 1, 128, INVALID_LOCK_INPUT_MSG)?;
    let owner_name = validate_bounded_id(&input.owner_name, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    let renew_lease = match input.renew_lease_id.as_deref() {
        Some(r) => Some(validate_bounded_id(r, 1, 80, INVALID_LOCK_INPUT_MSG)?),
        None => None,
    };
    if input.lease_ms <= 0 || input.lease_ms > 86_400_000 {
        return Err(PgRwError::BadRequest(INVALID_LOCK_INPUT_MSG.into()));
    }
    let acoustic_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}%");
    let bounded_limit = (STUDIO_LIVE_LOCK_LIMIT_PER_WORK + 1) as i64;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
            let expired = tx
                .query(DELETE_EXPIRED_FOR_WORK_SQL, &[&work])
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?;
            if !expired.is_empty() {
                next_live_lock_revision_tx(tx, &work).await?;
            }
            let rows = tx
                .query(SELECT_GENERIC_LOCKS_BOUNDED_SQL, &[&work, &acoustic_like, &bounded_limit])
                .await
                .map_err(|err| map_pg_unavailable(err, LOCK_UNAVAILABLE_MSG))?;
            let mut active = Vec::with_capacity(rows.len());
            for row in &rows {
                active.push(decode_lock(row)?);
            }
            let existing = active.iter().find(|r| r.resource_id == resource_id).cloned();
            let conflicting = active
                .iter()
                .find(|r| r.owner_connection_id != owner_conn && live_lock_resources_conflict(&r.resource_id, &resource_id))
                .cloned();
            if let Some(ref expected_lease) = renew_lease {
                let matches = existing.as_ref().is_some_and(|e| {
                    e.owner_connection_id == owner_conn && e.lease_id == *expected_lease
                });
                if !matches {
                    return Ok(AcquireLiveLockResult::Stale {
                        lock: existing.or(conflicting),
                    });
                }
            }
            if let Some(conflict) = conflicting {
                return Ok(AcquireLiveLockResult::Conflict { lock: conflict });
            }
            if input.rotate_lease && renew_lease.is_none() {
                if let Some(cur) = existing {
                    return Ok(AcquireLiveLockResult::Stale { lock: Some(cur) });
                }
            }
            if existing.is_none() && active.len() >= STUDIO_LIVE_LOCK_LIMIT_PER_WORK {
                return Ok(AcquireLiveLockResult::Limit);
            }
            let lease_id = match existing.as_ref() {
                Some(cur) if !input.rotate_lease => cur.lease_id.clone(),
                _ => requested_lease_id,
            };
            let revision = next_live_lock_revision_tx(tx, &work).await?;
            let stored_row = if let Some(ref cur) = existing {
                tx.query_opt(
                    UPDATE_LIVE_LOCK_SQL,
                    &[&work, &resource_id, &owner_conn, &cur.lease_id, &lease_id, &owner_name, &revision, &acquisition_id, &input.lease_ms],
                )
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?
            } else {
                tx.query_opt(
                    INSERT_LIVE_LOCK_SQL,
                    &[&work, &resource_id, &lease_id, &acquisition_id, &owner_conn, &owner_name, &revision, &input.lease_ms],
                )
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?
            };
            let Some(row) = stored_row else {
                if existing.is_some() {
                    return Ok(AcquireLiveLockResult::Stale { lock: None });
                }
                return Err(unavailable(LOCK_UNAVAILABLE_MSG));
            };
            Ok(AcquireLiveLockResult::Acquired {
                lock: decode_lock(&row)?,
                created: existing.is_none(),
            })
        })
    })
}

pub fn release_live_lock(
    pool: &PgRwPool,
    input: ReleaseLiveLockInput,
) -> Result<Option<LiveLockRecord>, PgRwError> {
    let work = validate_work_id(&input.work_id, INVALID_LOCK_INPUT_MSG)?;
    let resource_id = require_generic_resource(&input.resource_id)?;
    let lease_id = validate_bounded_id(&input.lease_id, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    let owner_conn = validate_bounded_id(&input.owner_connection_id, 1, 128, INVALID_LOCK_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
            let Some(row) = tx
                .query_opt(DELETE_LIVE_LOCK_SQL, &[&work, &resource_id, &owner_conn, &lease_id])
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?
            else {
                return Ok(None);
            };
            let mut record = decode_lock(&row)?;
            record.revision = next_live_lock_revision_tx(tx, &work).await?;
            Ok(Some(record))
        })
    })
}

pub fn rollback_acquire_live_lock(
    pool: &PgRwPool,
    input: ReleaseLiveLockInput,
    acquisition_id: &str,
) -> Result<Option<LiveLockRecord>, PgRwError> {
    let work = validate_work_id(&input.work_id, INVALID_LOCK_INPUT_MSG)?;
    let resource_id = require_generic_resource(&input.resource_id)?;
    let lease_id = validate_bounded_id(&input.lease_id, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    let owner_conn = validate_bounded_id(&input.owner_connection_id, 1, 128, INVALID_LOCK_INPUT_MSG)?;
    let acq = validate_bounded_id(acquisition_id, 1, 80, INVALID_LOCK_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
            let Some(row) = tx
                .query_opt(DELETE_LIVE_LOCK_WITH_ACQ_SQL, &[&work, &resource_id, &owner_conn, &lease_id, &acq])
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?
            else {
                return Ok(None);
            };
            let mut record = decode_lock(&row)?;
            record.revision = next_live_lock_revision_tx(tx, &work).await?;
            Ok(Some(record))
        })
    })
}

pub fn release_connection_live_locks(
    pool: &PgRwPool,
    work_id: &str,
    owner_connection_id: &str,
) -> Result<Vec<LiveLockRecord>, PgRwError> {
    let work = validate_work_id(work_id, INVALID_LOCK_INPUT_MSG)?;
    let owner_conn = validate_bounded_id(owner_connection_id, 1, 128, INVALID_LOCK_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
            let rows = tx
                .query(DELETE_CONNECTION_LOCKS_SQL, &[&work, &owner_conn])
                .await
                .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?;
            if rows.is_empty() {
                return Ok(Vec::new());
            }
            let revision = next_live_lock_revision_tx(tx, &work).await?;
            let mut out = Vec::new();
            for row in &rows {
                let mut rec = decode_lock(row)?;
                if is_generic_resource(&rec.resource_id) {
                    rec.revision = revision;
                    out.push(rec);
                }
            }
            Ok(out)
        })
    })
}

/// 작품 advisory lock 아래 시계 → 활성 잠금 순으로 선형화된 스냅샷을 읽는다.
pub fn snapshot_live_locks(pool: &PgRwPool, work_id: &str) -> Result<LiveLockSnapshot, PgRwError> {
    let work = validate_work_id(work_id, INVALID_LOCK_INPUT_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
            let clock_row = tx
                .query_opt(SELECT_CLOCK_SQL, &[&work])
                .await
                .map_err(|err| map_pg_unavailable(err, LOCK_UNAVAILABLE_MSG))?;
            let revision = match clock_row {
                Some(r) => r.try_get::<_, i64>(0).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?,
                None => 0,
            };
            let rows = tx
                .query(SELECT_ACTIVE_LOCKS_SQL, &[&work])
                .await
                .map_err(|err| map_pg_unavailable(err, LOCK_UNAVAILABLE_MSG))?;
            let mut locks = Vec::new();
            for row in &rows {
                let rec = decode_lock(row)?;
                if is_generic_resource(&rec.resource_id) {
                    locks.push(rec);
                }
            }
            Ok(LiveLockSnapshot { revision, locks })
        })
    })
}

pub fn purge_expired_live_locks(pool: &PgRwPool) -> Result<Vec<LiveLockRecord>, PgRwError> {
    let work_ids: Vec<String> = pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_EXPIRED_WORK_IDS_SQL, &[&STUDIO_LIVE_LOCK_EXPIRY_WORK_BATCH_LIMIT])
                .await
                .map_err(|err| map_pg_unavailable(err, LOCK_UNAVAILABLE_MSG))?;
            let mut ids = Vec::with_capacity(rows.len());
            for row in &rows {
                ids.push(row.try_get(0).map_err(|_| unavailable(LOCK_UNAVAILABLE_MSG))?);
            }
            Ok(ids)
        })
    })?;
    let mut purged = Vec::new();
    for work in work_ids {
        let mut work_rows = pool.with_rw_tx(move |tx| {
            Box::pin(async move {
                acquire_work_lock(tx, ADVISORY_LOCK_LIVE_LOCK_SQL, &work, LOCK_UNAVAILABLE_MSG).await?;
                let rows = tx
                    .query(DELETE_EXPIRED_FOR_WORK_SQL, &[&work])
                    .await
                    .map_err(|err| map_write_err(err, LOCK_UNAVAILABLE_MSG))?;
                if rows.is_empty() {
                    return Ok(Vec::new());
                }
                let revision = next_live_lock_revision_tx(tx, &work).await?;
                let mut out = Vec::new();
                for row in &rows {
                    let mut rec = decode_lock(row)?;
                    if is_generic_resource(&rec.resource_id) {
                        rec.revision = revision;
                        out.push(rec);
                    }
                }
                Ok(out)
            })
        })?;
        purged.append(&mut work_rows);
    }
    Ok(purged)
}

/// CRDT 잠금 → op 로그 잠금 순서로 직렬화하고 `(workId, opId)` 멱등성을 보장하며 op를 적재한다 (`0111`).
pub fn append_op(pool: &PgRwPool, input: AppendLiveOpInput) -> Result<AppendLiveOpResult, PgRwError> {
    let work = validate_work_id(&input.work_id, INVALID_OP_INPUT_MSG)?;
    let op_id = validate_bounded_id(&input.op_id, 3, 200, INVALID_OP_INPUT_MSG)?;
    let actor_id = validate_bounded_id(&input.actor_id, 1, 160, INVALID_OP_INPUT_MSG)?;
    let actor_user_id = validate_bounded_id(&input.actor_user_id, 1, 160, INVALID_OP_INPUT_MSG)?;
    if !input.op.is_object() {
        return Err(PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()));
    }
    let encoded_len = serde_json::to_vec(&input.op)
        .map_err(|_| PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()))?
        .len();
    if encoded_len > STUDIO_OP_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, OP_UNAVAILABLE_MSG).await?;
            acquire_work_lock(tx, ADVISORY_LOCK_OP_LOG_SQL, &work, OP_UNAVAILABLE_MSG).await?;
            if let Some(existing_row) = tx
                .query_opt(SELECT_OP_BY_ID_SQL, &[&work, &op_id])
                .await
                .map_err(|err| map_pg_unavailable(err, OP_UNAVAILABLE_MSG))?
            {
                let record = decode_op(&existing_row)?;
                check_op_replay(&record, &actor_user_id, &input.op)?;
                return Ok(AppendLiveOpResult { inserted: false, record });
            }
            if let Some(inserted_row) = tx
                .query_opt(INSERT_OP_DO_NOTHING_SQL, &[&work, &op_id, &actor_id, &actor_user_id, &input.op])
                .await
                .map_err(|err| map_write_err(err, OP_UNAVAILABLE_MSG))?
            {
                return Ok(AppendLiveOpResult {
                    inserted: true,
                    record: decode_op(&inserted_row)?,
                });
            }
            let conflicting_row = tx
                .query_opt(SELECT_OP_BY_ID_SQL, &[&work, &op_id])
                .await
                .map_err(|err| map_pg_unavailable(err, OP_UNAVAILABLE_MSG))?
                .ok_or_else(|| unavailable(OP_UNAVAILABLE_MSG))?;
            let record = decode_op(&conflicting_row)?;
            check_op_replay(&record, &actor_user_id, &input.op)?;
            Ok(AppendLiveOpResult { inserted: false, record })
        })
    })
}

/// 순수 `SELECT`로 `after_seq` 이후 op 목록을 잠금 없이 조회한다 (`0111`).
pub fn list_ops_after(pool: &PgRwPool, work_id: &str, after_seq: i64) -> Result<Vec<LiveOpRecord>, PgRwError> {
    let work = validate_work_id(work_id, INVALID_OP_INPUT_MSG)?;
    if after_seq < 0 {
        return Err(PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()));
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_OPS_AFTER_SQL, &[&work, &after_seq])
                .await
                .map_err(|err| map_pg_unavailable(err, OP_UNAVAILABLE_MSG))?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(decode_op(row)?);
            }
            Ok(out)
        })
    })
}

/// 순수 `SELECT`로 op 스냅샷을 잠금 없이 조회한다 (`0111`).
pub fn load_op_snapshot(pool: &PgRwPool, work_id: &str) -> Result<Option<LiveOpStoredSnapshot>, PgRwError> {
    let work = validate_work_id(work_id, INVALID_OP_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(SELECT_OP_SNAPSHOT_SQL, &[&work])
                .await
                .map_err(|err| map_pg_unavailable(err, OP_UNAVAILABLE_MSG))?
            else {
                return Ok(None);
            };
            let seq: i64 = row.try_get(1).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?;
            let snap: Value = row.try_get(2).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?;
            let updated_at: String = row.try_get(3).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?;
            let obj = snap.as_object().ok_or_else(|| unavailable(OP_UNAVAILABLE_MSG))?;
            let state = obj.get("state").cloned().unwrap_or(Value::Null);
            let op_ids = obj
                .get("opIds")
                .and_then(Value::as_array)
                .ok_or_else(|| unavailable(OP_UNAVAILABLE_MSG))?
                .iter()
                .map(|v| v.as_str().map(str::to_string).ok_or_else(|| unavailable(OP_UNAVAILABLE_MSG)))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Some(LiveOpStoredSnapshot {
                work_id: row.try_get(0).map_err(|_| unavailable(OP_UNAVAILABLE_MSG))?,
                seq,
                state,
                op_ids,
                updated_at,
            }))
        })
    })
}

/// CRDT 잠금 → op 로그 잠금 순서로 단조 증가하는 op 스냅샷을 저장한다 (`0111`).
pub fn save_op_snapshot(
    pool: &PgRwPool,
    work_id: &str,
    seq: i64,
    state: Value,
    op_ids: Vec<String>,
) -> Result<bool, PgRwError> {
    let work = validate_work_id(work_id, INVALID_OP_INPUT_MSG)?;
    if seq < 0 {
        return Err(PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()));
    }
    let snapshot = json!({ "seq": seq, "state": state, "opIds": op_ids });
    let encoded_len = serde_json::to_vec(&snapshot)
        .map_err(|_| PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()))?
        .len();
    if encoded_len > STUDIO_OP_SNAPSHOT_MAX_BYTES {
        return Err(PgRwError::BadRequest(INVALID_OP_INPUT_MSG.into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            acquire_work_lock(tx, ADVISORY_LOCK_CRDT_SQL, &work, OP_UNAVAILABLE_MSG).await?;
            acquire_work_lock(tx, ADVISORY_LOCK_OP_LOG_SQL, &work, OP_UNAVAILABLE_MSG).await?;
            Ok(tx
                .query_opt(UPSERT_OP_SNAPSHOT_SQL, &[&work, &seq, &snapshot])
                .await
                .map_err(|err| map_write_err(err, OP_UNAVAILABLE_MSG))?
                .is_some())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::test_support::*;
    use super::*;

    const ALL_SQL: [&str; 16] = [
        INCREMENT_CLOCK_SQL,
        SELECT_CLOCK_SQL,
        DELETE_EXPIRED_FOR_WORK_SQL,
        SELECT_GENERIC_LOCKS_BOUNDED_SQL,
        SELECT_ACTIVE_LOCKS_SQL,
        INSERT_LIVE_LOCK_SQL,
        UPDATE_LIVE_LOCK_SQL,
        DELETE_LIVE_LOCK_SQL,
        DELETE_LIVE_LOCK_WITH_ACQ_SQL,
        DELETE_CONNECTION_LOCKS_SQL,
        SELECT_EXPIRED_WORK_IDS_SQL,
        SELECT_OP_BY_ID_SQL,
        INSERT_OP_DO_NOTHING_SQL,
        SELECT_OPS_AFTER_SQL,
        SELECT_OP_SNAPSHOT_SQL,
        UPSERT_OP_SNAPSHOT_SQL,
    ];

    #[test]
    fn sql_contracts_zero_ddl_ro_lock_free_and_0017_clock_revision() {
        assert_zero_ddl(&ALL_SQL);
        assert_ro_lock_free(&[
            SELECT_CLOCK_SQL,
            SELECT_GENERIC_LOCKS_BOUNDED_SQL,
            SELECT_ACTIVE_LOCKS_SQL,
            SELECT_EXPIRED_WORK_IDS_SQL,
            SELECT_OP_BY_ID_SQL,
            SELECT_OPS_AFTER_SQL,
            SELECT_OP_SNAPSHOT_SQL,
        ]);
        for sql in ALL_SQL {
            assert_sequential_placeholders(sql);
        }
        // 0017: revision has no DEFAULT so INSERT and UPDATE MUST write explicit revision from clock.
        assert!(INCREMENT_CLOCK_SQL.contains(r#"ON CONFLICT ("workId") DO UPDATE SET "revision" = "creator_work_live_lock_clock"."revision" + 1"#));
        assert!(INSERT_LIVE_LOCK_SQL.contains(r#""revision", "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint"#));
        assert!(UPDATE_LIVE_LOCK_SQL.contains(r#""revision" = $7::bigint"#));
        assert!(!INSERT_OP_DO_NOTHING_SQL.contains(r#"("workId", "sequence""#));
        assert!(UPSERT_OP_SNAPSHOT_SQL.contains(r#"WHERE "creator_work_op_snapshot"."seq" < EXCLUDED."seq""#));
    }

    #[test]
    fn resource_conflicts_canonical_json_and_redaction() {
        assert!(live_lock_resources_conflict("page:p1", "layer:p1:l1"));
        assert!(live_lock_resources_conflict("element:p1:e1", "page:p1"));
        assert!(!live_lock_resources_conflict("layer:p1:l1", "element:p1:e1"));
        assert!(!live_lock_resources_conflict("page:p1", "page:p2"));
        assert!(!is_generic_resource("studio-acoustic:world-1"));
        assert_eq!(request_id_from_acquisition_id("req-1.nonce-9"), "req-1");
        let sample_nonce = crate::crypto::random_uuid_v4();
        assert_eq!(create_acquisition_id("req-1", &sample_nonce), format!("req-1.{sample_nonce}"));
        assert_eq!(
            canonical_json(&json!({"b": 1, "a": {"d": 2, "c": 3}})),
            canonical_json(&json!({"a": {"c": 3, "d": 2}, "b": 1}))
        );
        let msg = unavailable(LOCK_UNAVAILABLE_MSG).to_string();
        assert!(!msg.contains("postgres://") && !msg.contains("SQLSTATE"));
    }
}
