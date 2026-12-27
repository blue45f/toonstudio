#![forbid(unsafe_code)]
//! `0088` 고정 승인 검수 납품(`studio_review_delivery`, `studio_review_delivery_event`)
//! PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - 모든 상태 전이·준비·다운로드 확정은 `pg_advisory_xact_lock(hashtext(actor), hashtext(operationId))`
//!   로 동일 행위자·연산 ID 재시도를 직렬화한다(`review-delivery.repository.ts` 패리티).
//! - 불변 입력/아카이브 증거 위반 트리거(`P0001`)와 체크 제약(`23514`)은 `map_graph_pg_error`가
//!   `PgRwError::Conflict`로 변환한다.
//! - `operationId`·`requestHash`·`recipientBindingHash`는 공개 SELECT/RETURNING에서 제외한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use super::{
    conflict, decode_err, json_byte_len, map_graph_pg_error, require_id, require_sha256_hex,
    require_user_401, require_uuid_v1_to_5, resolve_collaboration_access, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const MAX_DELIVERY_SOURCE_JSON_BYTES: usize = 128_000;
pub const MAX_DELIVERY_PROFILE_JSON_BYTES: usize = 8_000;
pub const MAX_DELIVERY_RIGHTS_JSON_BYTES: usize = 12_000;
pub const MAX_DELIVERY_MANIFEST_JSON_BYTES: usize = 160_000;
pub const MAX_DELIVERY_EVENT_RESPONSE_BYTES: usize = 196_000;
pub const MAX_ARCHIVE_BYTE_LENGTH: i32 = 167_772_160;

/// 동일 `(actor, operationId)` 병렬 재시도를 트랜잭션 범위로 직렬화한다.
pub const ADVISORY_LOCK_DELIVERY_OP_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))"#;

// 공개 뷰 컬럼 목록 (`operationId`, `requestHash`, `recipientBindingHash` 제외).
const SELECT_WORK_MEMBER_RO_SQL: &str =
    r#"SELECT w."userId"::text, m.role::text, m.status::text, u.status::text, u.name::text, u."sessionVersion"::integer FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const LIST_DELIVERIES_RO_SQL: &str =
    r#"SELECT d.id::text, d."workId"::text, d."reviewId"::text, d."createdBy"::text, d."recipientUserId"::text, d.source, d."sourceHash"::text, d.profile, d."profileHash"::text, d.rights, d.manifest, d."manifestHash"::text, d.state::text, d.version::integer, d."archiveSha256"::text, d."archiveByteLength"::integer, to_char((d."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."deliveredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."acceptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE(NULLIF(btrim(ru.name::text), ''), d."recipientUserId"::text) FROM studio_review_delivery d LEFT JOIN "user" ru ON ru.id = d."recipientUserId" WHERE d."workId" = $1::text AND ($2::boolean OR d."recipientUserId" = $3::text) AND ($4::boolean OR NOT (d.profile ? 'includeEditableSource')) ORDER BY d."createdAt" DESC, d.id ASC LIMIT 100"#;
const GET_DELIVERY_RO_SQL: &str =
    r#"SELECT d.id::text, d."workId"::text, d."reviewId"::text, d."createdBy"::text, d."recipientUserId"::text, d.source, d."sourceHash"::text, d.profile, d."profileHash"::text, d.rights, d.manifest, d."manifestHash"::text, d.state::text, d.version::integer, d."archiveSha256"::text, d."archiveByteLength"::integer, to_char((d."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."deliveredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."acceptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE(NULLIF(btrim(ru.name::text), ''), d."recipientUserId"::text) FROM studio_review_delivery d LEFT JOIN "user" ru ON ru.id = d."recipientUserId" WHERE d.id = $1::text AND d."workId" = $2::text LIMIT 1"#;
const GET_DELIVERY_FOR_ACCESS_INTERNAL_RO_SQL: &str =
    r#"SELECT d.id::text, d."workId"::text, d."reviewId"::text, d."createdBy"::text, d."recipientUserId"::text, d.source, d."sourceHash"::text, d.profile, d."profileHash"::text, d.rights, d.manifest, d."manifestHash"::text, d.state::text, d.version::integer, d."archiveSha256"::text, d."archiveByteLength"::integer, to_char((d."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."deliveredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."acceptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), d."recipientBindingHash"::text FROM studio_review_delivery d WHERE d.id = $1::text AND d."workId" = $2::text LIMIT 1"#;
const LIST_DELIVERY_EVENTS_RO_SQL: &str =
    r#"SELECT e."deliveryId"::text, e.sequence::bigint, e."actorUserId"::text, e.action::text, e.response, to_char((e."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_delivery_event e JOIN studio_review_delivery d ON d.id = e."deliveryId" WHERE e."deliveryId" = $1::text AND d."workId" = $2::text ORDER BY e.sequence ASC LIMIT 200"#;

// 쓰기 트랜잭션 내부 SQL.
const CHECK_EXISTING_DELIVERY_BY_OP_SQL: &str =
    r#"SELECT id::text, "workId"::text, "requestHash"::text FROM studio_review_delivery WHERE "createdBy" = $1::text AND "operationId" = $2::text FOR SHARE"#;
const CHECK_EXISTING_DELIVERY_BY_OP_RO_SQL: &str =
    r#"SELECT id::text, "workId"::text, "requestHash"::text FROM studio_review_delivery WHERE "createdBy" = $1::text AND "operationId" = $2::text LIMIT 1"#;
const CHECK_EXISTING_EVENT_BY_OP_SQL: &str =
    r#"SELECT "deliveryId"::text, "requestHash"::text, response FROM studio_review_delivery_event WHERE "actorUserId" = $1::text AND "operationId" = $2::text LIMIT 1"#;
const LOCK_DELIVERY_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text, "workId"::text, "recipientUserId"::text, "recipientBindingHash"::text, "manifestHash"::text, state::text, version::integer, "archiveSha256"::text, "archiveByteLength"::integer FROM studio_review_delivery WHERE id = $1::text AND "workId" = $2::text FOR UPDATE"#;
const LOCK_USERS_ORDERED_FOR_SHARE_SQL: &str =
    r#"SELECT id::text, status::text, "sessionVersion"::integer FROM "user" WHERE id = ANY($1::text[]) AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL ORDER BY id ASC FOR SHARE"#;
const LOCK_WORK_FOR_SHARE_SQL: &str =
    r#"SELECT id::text, "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR SHARE"#;
const LOCK_COLLABS_FOR_SHARE_SQL: &str =
    r#"SELECT "userId"::text, role::text, status::text, "invitationId"::text FROM creator_work_collaborator WHERE "workId" = $1::text ORDER BY "userId" ASC FOR SHARE"#;
const INSERT_DELIVERY_SQL: &str =
    r#"INSERT INTO studio_review_delivery (id, "workId", "reviewId", "createdBy", "recipientUserId", "operationId", "requestHash", source, "sourceHash", profile, "profileHash", rights, manifest, "manifestHash", "recipientBindingHash", state, version, "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, $9::text, $10::jsonb, $11::text, $12::jsonb, $13::jsonb, $14::text, $15::text, 'prepared', 0, clock_timestamp(), clock_timestamp()) RETURNING id::text, "workId"::text, "reviewId"::text, "createdBy"::text, "recipientUserId"::text, source, "sourceHash"::text, profile, "profileHash"::text, rights, manifest, "manifestHash"::text, state::text, version::integer, "archiveSha256"::text, "archiveByteLength"::integer, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("deliveredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("acceptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_DELIVERY_ISSUE_SQL: &str =
    r#"UPDATE studio_review_delivery SET state = 'issued', version = version + 1, "issuedAt" = GREATEST(clock_timestamp(), "createdAt"), "updatedAt" = GREATEST(clock_timestamp(), "updatedAt") WHERE id = $1::text AND "workId" = $2::text RETURNING state::text, version::integer"#;
const UPDATE_DELIVERY_CANCEL_SQL: &str =
    r#"UPDATE studio_review_delivery SET state = 'cancelled', version = version + 1, "cancelledAt" = GREATEST(clock_timestamp(), "createdAt"), "updatedAt" = GREATEST(clock_timestamp(), "updatedAt") WHERE id = $1::text AND "workId" = $2::text RETURNING state::text, version::integer"#;
const UPDATE_DELIVERY_ACCEPT_SQL: &str =
    r#"UPDATE studio_review_delivery SET state = 'accepted', version = version + 1, "acceptedAt" = GREATEST(clock_timestamp(), "deliveredAt"), "updatedAt" = GREATEST(clock_timestamp(), "updatedAt") WHERE id = $1::text AND "workId" = $2::text RETURNING state::text, version::integer"#;
const SET_DELIVERY_ARCHIVE_SQL: &str =
    r#"UPDATE studio_review_delivery SET "archiveSha256" = $3::text, "archiveByteLength" = $4::integer, "updatedAt" = GREATEST(clock_timestamp(), "updatedAt") WHERE id = $1::text AND "workId" = $2::text AND "archiveSha256" IS NULL"#;
const MARK_DELIVERY_DELIVERED_SQL: &str =
    r#"UPDATE studio_review_delivery SET state = 'delivered', version = version + 1, "deliveredAt" = GREATEST(clock_timestamp(), "issuedAt"), "updatedAt" = GREATEST(clock_timestamp(), "updatedAt") WHERE id = $1::text AND "workId" = $2::text RETURNING state::text, version::integer"#;
const INSERT_DELIVERY_EVENT_SQL: &str =
    r#"INSERT INTO studio_review_delivery_event ("deliveryId", "actorUserId", "operationId", "requestHash", action, response, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, clock_timestamp())"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewDeliveryPublicRecord {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub created_by: String,
    pub recipient_user_id: String,
    #[serde(default)]
    pub recipient_display_name: Option<String>,
    pub source: Value,
    pub source_digest: String,
    pub profile: Value,
    pub profile_digest: String,
    pub rights: Value,
    pub manifest: Value,
    pub manifest_digest: String,
    pub state: String,
    pub version: i32,
    pub archive_sha256: Option<String>,
    pub archive_byte_length: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
    pub issued_at: Option<String>,
    pub delivered_at: Option<String>,
    pub accepted_at: Option<String>,
    pub cancelled_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewDeliveryEventRecord {
    pub delivery_id: String,
    pub sequence: i64,
    pub actor_user_id: String,
    pub action: String,
    pub response: Value,
    pub created_at: String,
}

pub struct PrepareDeliveryInput {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub recipient_user_id: String,
    pub operation_id: String,
    pub request_hash: String,
    pub source: Value,
    pub source_hash: String,
    pub profile: Value,
    pub profile_hash: String,
    pub rights: Value,
    pub manifest: Value,
    pub manifest_hash: String,
    pub recipient_binding_hash: String,
}

pub struct DeliveryTransitionInput {
    pub work_id: String,
    pub delivery_id: String,
    pub operation_id: String,
    pub request_hash: String,
    pub expected_version: i32,
    pub manifest_digest: String,
}

pub struct DeliveryDownloadEvidence {
    pub archive_sha256: String,
    pub archive_byte_length: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryActionResult {
    pub state: String,
    pub version: i32,
    pub replayed: bool,
}

/// 다운로드 권한 검증 결과 (`recipientBindingHash`는 내부 비교 후 폐기한다).
pub struct DeliveryDownloadAccess {
    pub record: ReviewDeliveryPublicRecord,
    pub is_manager: bool,
    pub current_recipient: bool,
    pub recipient_can_receive_source: bool,
}

fn delivery_from_row(row: &Row) -> Result<ReviewDeliveryPublicRecord, PgRwError> {
    Ok(ReviewDeliveryPublicRecord {
        id: row.try_get(0).map_err(decode_err)?,
        work_id: row.try_get(1).map_err(decode_err)?,
        review_id: row.try_get(2).map_err(decode_err)?,
        created_by: row.try_get(3).map_err(decode_err)?,
        recipient_user_id: row.try_get(4).map_err(decode_err)?,
        recipient_display_name: None,
        source: row.try_get(5).map_err(decode_err)?,
        source_digest: row.try_get(6).map_err(decode_err)?,
        profile: row.try_get(7).map_err(decode_err)?,
        profile_digest: row.try_get(8).map_err(decode_err)?,
        rights: row.try_get(9).map_err(decode_err)?,
        manifest: row.try_get(10).map_err(decode_err)?,
        manifest_digest: row.try_get(11).map_err(decode_err)?,
        state: row.try_get(12).map_err(decode_err)?,
        version: row.try_get(13).map_err(decode_err)?,
        archive_sha256: row.try_get(14).map_err(decode_err)?,
        archive_byte_length: row.try_get(15).map_err(decode_err)?,
        created_at: row.try_get(16).map_err(decode_err)?,
        updated_at: row.try_get(17).map_err(decode_err)?,
        issued_at: row.try_get(18).map_err(decode_err)?,
        delivered_at: row.try_get(19).map_err(decode_err)?,
        accepted_at: row.try_get(20).map_err(decode_err)?,
        cancelled_at: row.try_get(21).map_err(decode_err)?,
    })
}

pub fn is_delivery_transition_allowed(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("prepared", "issued" | "cancelled")
            | ("issued", "delivered" | "cancelled")
            | ("delivered", "accepted" | "cancelled")
    )
}

fn validate_delivery_payload(value: &Value, max_bytes: usize) -> Result<(), PgRwError> {
    if !value.is_object() || json_byte_len(value) > max_bytes {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(())
}

async fn lock_operation_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    operation_id: &str,
) -> Result<(), PgRwError> {
    tx.query_opt(ADVISORY_LOCK_DELIVERY_OP_SQL, &[&actor_id, &operation_id])
        .await
        .map_err(map_graph_pg_error)?;
    Ok(())
}

fn check_replay_fields(stored_id: &str, stored_hash: &str, delivery_id: &str, request_hash: &str, resp: &Value) -> Result<DeliveryActionResult, PgRwError> {
    if stored_id != delivery_id || stored_hash != request_hash {
        return Err(conflict("studio_review_delivery_operation_conflict", "같은 요청 ID가 다른 납품 작업에 이미 쓰였어요."));
    }
    let state = resp.get("state").and_then(Value::as_str).unwrap_or_default().to_string();
    let version = resp.get("version").and_then(Value::as_i64).and_then(|v| i32::try_from(v).ok()).unwrap_or(0);
    Ok(DeliveryActionResult { state, version, replayed: true })
}

fn decode_replay_row(row: &Row, delivery_id: &str, request_hash: &str) -> Result<DeliveryActionResult, PgRwError> {
    let stored_id: String = row.try_get(0).map_err(decode_err)?;
    let stored_hash: String = row.try_get(1).map_err(decode_err)?;
    let resp: Value = row.try_get(2).map_err(decode_err)?;
    check_replay_fields(&stored_id, &stored_hash, delivery_id, request_hash, &resp)
}

async fn replay_event_tx(tx: &Transaction<'_>, actor_id: &str, delivery_id: &str, operation_id: &str, request_hash: &str) -> Result<Option<DeliveryActionResult>, PgRwError> {
    let Some(row) = tx.query_opt(CHECK_EXISTING_EVENT_BY_OP_SQL, &[&actor_id, &operation_id]).await.map_err(map_graph_pg_error)? else {
        return Ok(None);
    };
    decode_replay_row(&row, delivery_id, request_hash).map(Some)
}

pub fn find_delivery_event_replay_ro(pool: &PgRwPool, actor_id: &str, delivery_id: &str, operation_id: &str, request_hash: &str) -> Result<Option<DeliveryActionResult>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let did = require_uuid_v1_to_5(delivery_id)?;
    let op_id = require_id(operation_id, MAX_IDENTIFIER_CHARS)?;
    let req_hash = require_sha256_hex(request_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(CHECK_EXISTING_EVENT_BY_OP_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            decode_replay_row(&row, &did, &req_hash).map(Some)
        })
    })
}

async fn check_manager_ro(client: &PgRwClient<'_>, actor_id: &str, work_id: &str) -> Result<bool, PgRwError> {
    let row = client
        .query_opt(SELECT_WORK_MEMBER_RO_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let role: Option<String> = row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = row.try_get(2).map_err(decode_err)?;
    let user_status: String = row.try_get(3).map_err(decode_err)?;
    if user_status != "active" {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(resolve_collaboration_access(actor_id, &owner, role.as_deref(), status.as_deref()).manage_members)
}

fn delivery_with_recipient_from_row(row: &Row) -> Result<ReviewDeliveryPublicRecord, PgRwError> {
    let mut rec = delivery_from_row(row)?;
    rec.recipient_display_name = Some(row.try_get(22).map_err(decode_err)?);
    Ok(rec)
}
fn check_existing_delivery_op(prev_wid: &str, prev_hash: &str, work_id: &str, req_hash: &str) -> Result<(), PgRwError> {
    if prev_wid != work_id || prev_hash != req_hash {
        return Err(conflict("studio_review_delivery_operation_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요."));
    }
    Ok(())
}
pub fn find_delivery_by_op_ro(pool: &PgRwPool, actor_id: &str, work_id: &str, operation_id: &str, request_hash: &str) -> Result<Option<ReviewDeliveryPublicRecord>, PgRwError> {
    let (actor, wid, op_id, req_hash) = (require_user_401(actor_id)?, require_id(work_id, MAX_IDENTIFIER_CHARS)?, require_id(operation_id, MAX_IDENTIFIER_CHARS)?, require_sha256_hex(request_hash)?);
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(prev) = client.query_opt(CHECK_EXISTING_DELIVERY_BY_OP_RO_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? else { return Ok(None); };
        let (prev_id, prev_wid, prev_hash): (String, String, String) = (prev.try_get(0).map_err(decode_err)?, prev.try_get(1).map_err(decode_err)?, prev.try_get(2).map_err(decode_err)?);
        check_existing_delivery_op(&prev_wid, &prev_hash, &wid, &req_hash)?;
        let row = client.query_opt(GET_DELIVERY_RO_SQL, &[&prev_id, &prev_wid]).await.map_err(map_graph_pg_error)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
        delivery_with_recipient_from_row(&row).map(Some)
    }))
}

pub fn list_deliveries(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    include_editable_source: bool,
) -> Result<Vec<ReviewDeliveryPublicRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let manager = check_manager_ro(&client, &actor, &wid).await?;
            let rows = client
                .query(LIST_DELIVERIES_RO_SQL, &[&wid, &manager, &actor, &include_editable_source])
                .await
                .map_err(map_graph_pg_error)?;
            if !manager && rows.is_empty() {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            rows.iter().map(delivery_with_recipient_from_row).collect()
        })
    })
}

pub fn get_delivery(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<ReviewDeliveryPublicRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let did = require_uuid_v1_to_5(delivery_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let manager = check_manager_ro(&client, &actor, &wid).await?;
            let row = client
                .query_opt(GET_DELIVERY_RO_SQL, &[&did, &wid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let record = delivery_with_recipient_from_row(&row)?;
            if !manager && record.recipient_user_id != actor {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            Ok(record)
        })
    })
}

pub fn get_delivery_for_download_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<DeliveryDownloadAccess, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let did = require_uuid_v1_to_5(delivery_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let is_manager = check_manager_ro(&client, &actor, &wid).await?;
            let row = client
                .query_opt(GET_DELIVERY_FOR_ACCESS_INTERNAL_RO_SQL, &[&did, &wid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let record = delivery_from_row(&row)?;
            let stored_hash: String = row.try_get(22).map_err(decode_err)?;
            let is_recipient = actor == record.recipient_user_id;
            let binding = if is_recipient || record.profile.get("includeEditableSource").is_some() {
                super::capture_preview_objects::compute_recipient_binding_on_client(
                    &client,
                    &wid,
                    &record.recipient_user_id,
                )
                .await?
            } else {
                None
            };
            let current_recipient = is_recipient
                && binding
                    .as_ref()
                    .is_some_and(|b| b.digest == stored_hash);
            let recipient_can_receive_source = binding
                .as_ref()
                .is_some_and(|b| b.can_receive_source && b.digest == stored_hash);
            if !is_manager && !current_recipient {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            Ok(DeliveryDownloadAccess {
                record,
                is_manager,
                current_recipient,
                recipient_can_receive_source,
            })
        })
    })
}

pub fn list_delivery_events(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<Vec<ReviewDeliveryEventRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let did = require_uuid_v1_to_5(delivery_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let manager = check_manager_ro(&client, &actor, &wid).await?;
            let row = client
                .query_opt(GET_DELIVERY_RO_SQL, &[&did, &wid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let rec = delivery_from_row(&row)?;
            if !manager && rec.recipient_user_id != actor {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let events = client
                .query(LIST_DELIVERY_EVENTS_RO_SQL, &[&did, &wid])
                .await
                .map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(events.len());
            for ev in &events {
                out.push(ReviewDeliveryEventRecord {
                    delivery_id: ev.try_get(0).map_err(decode_err)?,
                    sequence: ev.try_get(1).map_err(decode_err)?,
                    actor_user_id: ev.try_get(2).map_err(decode_err)?,
                    action: ev.try_get(3).map_err(decode_err)?,
                    response: ev.try_get(4).map_err(decode_err)?,
                    created_at: ev.try_get(5).map_err(decode_err)?,
                });
            }
            Ok(out)
        })
    })
}

pub fn prepare_delivery(
    pool: &PgRwPool,
    actor_id: &str,
    input: PrepareDeliveryInput,
) -> Result<(ReviewDeliveryPublicRecord, bool), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let id = require_uuid_v1_to_5(&input.id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let recipient = require_id(&input.recipient_user_id, MAX_IDENTIFIER_CHARS)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    if recipient == actor {
        return Err(conflict("studio_review_delivery_scope_invalid", "본인에게는 납품할 수 없어요."));
    }
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let src_hash = require_sha256_hex(&input.source_hash)?;
    let prof_hash = require_sha256_hex(&input.profile_hash)?;
    let man_hash = require_sha256_hex(&input.manifest_hash)?;
    let bind_hash = require_sha256_hex(&input.recipient_binding_hash)?;
    validate_delivery_payload(&input.source, MAX_DELIVERY_SOURCE_JSON_BYTES)?;
    validate_delivery_payload(&input.profile, MAX_DELIVERY_PROFILE_JSON_BYTES)?;
    validate_delivery_payload(&input.rights, MAX_DELIVERY_RIGHTS_JSON_BYTES)?;
    validate_delivery_payload(&input.manifest, MAX_DELIVERY_MANIFEST_JSON_BYTES)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_operation_tx(tx, &actor, &op_id).await?;
            let mut lock_ids = vec![actor.clone(), recipient.clone()];
            lock_ids.sort();
            lock_ids.dedup();
            let users = tx.query(LOCK_USERS_ORDERED_FOR_SHARE_SQL, &[&lock_ids]).await.map_err(map_graph_pg_error)?;
            let actor_active = users.iter().any(|u| {
                u.try_get::<_, String>(0).ok().as_deref() == Some(actor.as_str())
                    && u.try_get::<_, String>(1).ok().as_deref() == Some("active")
            });
            if !actor_active {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let work = tx.query_opt(LOCK_WORK_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = work.try_get(1).map_err(decode_err)?;
            let collabs = tx.query(LOCK_COLLABS_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            let (mut role, mut status) = (None::<String>, None::<String>);
            for c in &collabs {
                if c.try_get::<_, String>(0).map_err(decode_err)? == actor {
                    role = Some(c.try_get(1).map_err(decode_err)?);
                    status = Some(c.try_get(2).map_err(decode_err)?);
                }
            }
            if !resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref()).manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(CHECK_EXISTING_DELIVERY_BY_OP_SQL, &[&actor, &op_id]).await.map_err(map_graph_pg_error)? {
                let prev_id: String = prev.try_get(0).map_err(decode_err)?;
                let prev_wid: String = prev.try_get(1).map_err(decode_err)?;
                let prev_hash: String = prev.try_get(2).map_err(decode_err)?;
                check_existing_delivery_op(&prev_wid, &prev_hash, &wid, &req_hash)?;
                let row = tx.query_opt(GET_DELIVERY_RO_SQL, &[&prev_id, &prev_wid]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
                return Ok((delivery_with_recipient_from_row(&row)?, true));
            }
            let recipient_active = users.iter().any(|u| {
                u.try_get::<_, String>(0).ok().as_deref() == Some(recipient.as_str())
                    && u.try_get::<_, String>(1).ok().as_deref() == Some("active")
            });
            if !recipient_active {
                return Err(conflict("studio_review_delivery_recipient_unavailable", "수신자를 확인할 수 없어요."));
            }
            let inserted = tx.query_opt(
                INSERT_DELIVERY_SQL,
                &[
                    &id, &wid, &rid, &actor, &recipient, &op_id, &req_hash, &input.source,
                    &src_hash, &input.profile, &prof_hash, &input.rights, &input.manifest,
                    &man_hash, &bind_hash,
                ],
            ).await.map_err(map_graph_pg_error)?
            .ok_or_else(|| conflict("studio_conflict", "납품 레코드를 만들지 못했어요."))?;
            let resp = json!({ "state": "prepared", "version": 0, "manifestDigest": man_hash });
            tx.execute(INSERT_DELIVERY_EVENT_SQL, &[&id, &actor, &op_id, &req_hash, &"prepare", &resp])
                .await
                .map_err(map_graph_pg_error)?;
            Ok((delivery_from_row(&inserted)?, false))
        })
    })
}

fn transition_delivery_impl(
    pool: &PgRwPool,
    actor_id: &str,
    input: DeliveryTransitionInput,
    action: &'static str,
    target_state: &'static str,
    require_manager: bool,
) -> Result<DeliveryActionResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let did = require_uuid_v1_to_5(&input.delivery_id)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let manifest_digest = require_sha256_hex(&input.manifest_digest)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_operation_tx(tx, &actor, &op_id).await?;
            // 정규 잠금 순서: "user" -> creator_work -> creator_work_collaborator -> studio_review_delivery.
            let actor_ids = [actor.clone()];
            let users = tx.query(LOCK_USERS_ORDERED_FOR_SHARE_SQL, &[&actor_ids.as_slice()]).await.map_err(map_graph_pg_error)?;
            let actor_active = users.iter().any(|u| {
                u.try_get::<_, String>(0).ok().as_deref() == Some(actor.as_str())
                    && u.try_get::<_, String>(1).ok().as_deref() == Some("active")
            });
            if !actor_active {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let work = tx.query_opt(LOCK_WORK_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = work.try_get(1).map_err(decode_err)?;
            let collabs = tx.query(LOCK_COLLABS_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            let (mut role, mut mem_status) = (None::<String>, None::<String>);
            for c in &collabs {
                if c.try_get::<_, String>(0).map_err(decode_err)? == actor {
                    role = Some(c.try_get(1).map_err(decode_err)?);
                    mem_status = Some(c.try_get(2).map_err(decode_err)?);
                }
            }
            let manager = resolve_collaboration_access(&actor, &owner, role.as_deref(), mem_status.as_deref()).manage_members;
            let row = tx.query_opt(LOCK_DELIVERY_FOR_UPDATE_SQL, &[&did, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let recipient: String = row.try_get(2).map_err(decode_err)?;
            let stored_manifest: String = row.try_get(4).map_err(decode_err)?;
            let state: String = row.try_get(5).map_err(decode_err)?;
            let version: i32 = row.try_get(6).map_err(decode_err)?;
            if (require_manager && !manager) || (!require_manager && actor != recipient) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replay) = replay_event_tx(tx, &actor, &did, &op_id, &req_hash).await? {
                return Ok(replay);
            }
            if version != input.expected_version
                || stored_manifest != manifest_digest
                || !is_delivery_transition_allowed(&state, target_state)
            {
                return Err(conflict("studio_review_delivery_conflict", "납품 상태나 버전이 맞지 않아요."));
            }
            let sql = match target_state {
                "issued" => UPDATE_DELIVERY_ISSUE_SQL,
                "cancelled" => UPDATE_DELIVERY_CANCEL_SQL,
                "accepted" => UPDATE_DELIVERY_ACCEPT_SQL,
                _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
            };
            let updated = tx.query_opt(sql, &[&did, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_review_delivery_conflict", "납품 상태를 바꾸지 못했어요."))?;
            let next_state: String = updated.try_get(0).map_err(decode_err)?;
            let next_ver: i32 = updated.try_get(1).map_err(decode_err)?;
            let resp = json!({ "state": next_state, "version": next_ver });
            if json_byte_len(&resp) > MAX_DELIVERY_EVENT_RESPONSE_BYTES {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            tx.execute(INSERT_DELIVERY_EVENT_SQL, &[&did, &actor, &op_id, &req_hash, &action, &resp])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(DeliveryActionResult { state: next_state, version: next_ver, replayed: false })
        })
    })
}

pub fn issue_delivery(pool: &PgRwPool, actor_id: &str, input: DeliveryTransitionInput) -> Result<DeliveryActionResult, PgRwError> {
    transition_delivery_impl(pool, actor_id, input, "issue", "issued", true)
}

pub fn cancel_delivery(pool: &PgRwPool, actor_id: &str, input: DeliveryTransitionInput) -> Result<DeliveryActionResult, PgRwError> {
    transition_delivery_impl(pool, actor_id, input, "cancel", "cancelled", true)
}

pub fn accept_delivery(pool: &PgRwPool, actor_id: &str, input: DeliveryTransitionInput) -> Result<DeliveryActionResult, PgRwError> {
    transition_delivery_impl(pool, actor_id, input, "accept", "accepted", false)
}

pub fn record_delivery_download(
    pool: &PgRwPool,
    actor_id: &str,
    input: DeliveryTransitionInput,
    evidence: DeliveryDownloadEvidence,
) -> Result<DeliveryActionResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let did = require_uuid_v1_to_5(&input.delivery_id)?;
    let op_id = require_id(&input.operation_id, MAX_IDENTIFIER_CHARS)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let manifest_digest = require_sha256_hex(&input.manifest_digest)?;
    let archive_sha = require_sha256_hex(&evidence.archive_sha256)?;
    if evidence.archive_byte_length <= 0 || evidence.archive_byte_length > MAX_ARCHIVE_BYTE_LENGTH {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_operation_tx(tx, &actor, &op_id).await?;
            // 정규 잠금 순서: "user" -> creator_work -> creator_work_collaborator -> studio_review_delivery.
            let actor_ids = [actor.clone()];
            let users = tx.query(LOCK_USERS_ORDERED_FOR_SHARE_SQL, &[&actor_ids.as_slice()]).await.map_err(map_graph_pg_error)?;
            let actor_active = users.iter().any(|u| {
                u.try_get::<_, String>(0).ok().as_deref() == Some(actor.as_str())
                    && u.try_get::<_, String>(1).ok().as_deref() == Some("active")
            });
            if !actor_active {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let work = tx.query_opt(LOCK_WORK_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = work.try_get(1).map_err(decode_err)?;
            let collabs = tx.query(LOCK_COLLABS_FOR_SHARE_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            let (mut role, mut mem_status) = (None::<String>, None::<String>);
            for c in &collabs {
                if c.try_get::<_, String>(0).map_err(decode_err)? == actor {
                    role = Some(c.try_get(1).map_err(decode_err)?);
                    mem_status = Some(c.try_get(2).map_err(decode_err)?);
                }
            }
            let manager = resolve_collaboration_access(&actor, &owner, role.as_deref(), mem_status.as_deref()).manage_members;
            let row = tx.query_opt(LOCK_DELIVERY_FOR_UPDATE_SQL, &[&did, &wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let recipient: String = row.try_get(2).map_err(decode_err)?;
            let stored_manifest: String = row.try_get(4).map_err(decode_err)?;
            let mut state: String = row.try_get(5).map_err(decode_err)?;
            let mut version: i32 = row.try_get(6).map_err(decode_err)?;
            let prev_sha: Option<String> = row.try_get(7).map_err(decode_err)?;
            let prev_len: Option<i32> = row.try_get(8).map_err(decode_err)?;
            let is_recipient = actor == recipient;
            if !manager && !is_recipient {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replay) = replay_event_tx(tx, &actor, &did, &op_id, &req_hash).await? {
                return Ok(replay);
            }
            if version != input.expected_version
                || stored_manifest != manifest_digest
                || state == "cancelled"
                || (!manager && !(is_recipient && matches!(state.as_str(), "issued" | "delivered" | "accepted")))
            {
                return Err(conflict("studio_review_delivery_conflict", "납품 다운로드 조건이 맞지 않아요."));
            }
            match (prev_sha, prev_len) {
                (None, None) => {
                    tx.execute(SET_DELIVERY_ARCHIVE_SQL, &[&did, &wid, &archive_sha, &evidence.archive_byte_length])
                        .await
                        .map_err(map_graph_pg_error)?;
                }
                (Some(ref s), Some(l)) if s == &archive_sha && l == evidence.archive_byte_length => {}
                _ => {
                    return Err(conflict("studio_review_delivery_archive_changed", "납품 아카이브 증명이 이미 고정돼 있어요."));
                }
            }
            if is_recipient && state == "issued" {
                let updated = tx.query_opt(MARK_DELIVERY_DELIVERED_SQL, &[&did, &wid]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| conflict("studio_review_delivery_conflict", "전달 상태를 기록하지 못했어요."))?;
                state = updated.try_get(0).map_err(decode_err)?;
                version = updated.try_get(1).map_err(decode_err)?;
            }
            let resp = json!({
                "state": state,
                "version": version,
                "archiveSha256": archive_sha,
                "archiveByteLength": evidence.archive_byte_length,
            });
            tx.execute(INSERT_DELIVERY_EVENT_SQL, &[&did, &actor, &op_id, &req_hash, &"download", &resp])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(DeliveryActionResult { state, version, replayed: false })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_no_secret_projection, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_delivery_advisory_lock_transitions_and_secret_omission() {
        assert_eq!(
            ADVISORY_LOCK_DELIVERY_OP_SQL,
            r#"SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))"#
        );
        assert!(is_delivery_transition_allowed("prepared", "issued"));
        assert!(is_delivery_transition_allowed("issued", "delivered"));
        assert!(is_delivery_transition_allowed("delivered", "accepted"));
        assert!(is_delivery_transition_allowed("delivered", "cancelled"));
        assert!(!is_delivery_transition_allowed("accepted", "cancelled"));
        assert!(!is_delivery_transition_allowed("prepared", "accepted"));

        for (sql, n) in [
            (SELECT_WORK_MEMBER_RO_SQL, 2),
            (LIST_DELIVERIES_RO_SQL, 4),
            (GET_DELIVERY_RO_SQL, 2),
            (GET_DELIVERY_FOR_ACCESS_INTERNAL_RO_SQL, 2),
            (CHECK_EXISTING_DELIVERY_BY_OP_RO_SQL, 2),
            (CHECK_EXISTING_EVENT_BY_OP_SQL, 2),
            (LIST_DELIVERY_EVENTS_RO_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_secret_projection(LIST_DELIVERIES_RO_SQL, &["operationId", "requestHash", "recipientBindingHash"]);
        assert_no_secret_projection(GET_DELIVERY_RO_SQL, &["operationId", "requestHash", "recipientBindingHash"]);
        assert_no_secret_projection(LIST_DELIVERY_EVENTS_RO_SQL, &["operationId", "requestHash"]);
        assert_no_secret_projection(INSERT_DELIVERY_SQL, &["operationId", "requestHash", "recipientBindingHash"]);
        for (sql, n) in [
            (ADVISORY_LOCK_DELIVERY_OP_SQL, 2),
            (LOCK_USERS_ORDERED_FOR_SHARE_SQL, 1),
            (LOCK_WORK_FOR_SHARE_SQL, 1),
            (LOCK_COLLABS_FOR_SHARE_SQL, 1),
            (LOCK_DELIVERY_FOR_UPDATE_SQL, 2),
            (INSERT_DELIVERY_SQL, 15),
            (UPDATE_DELIVERY_ISSUE_SQL, 2),
            (UPDATE_DELIVERY_CANCEL_SQL, 2),
            (UPDATE_DELIVERY_ACCEPT_SQL, 2),
            (SET_DELIVERY_ARCHIVE_SQL, 4),
            (MARK_DELIVERY_DELIVERED_SQL, 2),
            (INSERT_DELIVERY_EVENT_SQL, 6),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }

    #[test]
    fn check_replay_fields_accepts_matching_event_and_rejects_conflicts() {
        let did = "12345678-1234-4234-8234-1234567890ab";
        let other_did = "87654321-1234-4234-8234-1234567890ab";
        let hash = "a".repeat(64);
        let other_hash = "b".repeat(64);
        let resp = json!({ "state": "delivered", "version": 2 });

        let ok = check_replay_fields(did, &hash, did, &hash, &resp).unwrap();
        assert_eq!(ok.state, "delivered");
        assert_eq!(ok.version, 2);
        assert!(ok.replayed);

        let hash_err = check_replay_fields(did, &other_hash, did, &hash, &resp).unwrap_err();
        assert!(matches!(
            hash_err,
            PgRwError::Conflict { code: Some(ref c), .. } if c == "studio_review_delivery_operation_conflict"
        ));

        let id_err = check_replay_fields(other_did, &hash, did, &hash, &resp).unwrap_err();
        assert!(matches!(
            id_err,
            PgRwError::Conflict { code: Some(ref c), .. } if c == "studio_review_delivery_operation_conflict"
        ));
        assert!(check_existing_delivery_op("w1", &hash, "w1", &hash).is_ok());
        assert!(matches!(check_existing_delivery_op("w1", &other_hash, "w1", &hash), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_review_delivery_operation_conflict"));
        assert!(matches!(check_existing_delivery_op("w2", &hash, "w1", &hash), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_review_delivery_operation_conflict"));
    }
}
