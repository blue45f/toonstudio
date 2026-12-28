#![forbid(unsafe_code)]
//! `0064` 재사용 가상 월드 발행·음향 도어/세션/대화 저장소.
//! `world_and_sessions` 모듈이 공개 API로 재수출한다.
//!
//! - `"user" FOR SHARE` 후 `creator_work FOR NO KEY UPDATE`, 이어 `pg_advisory_xact_lock(hashtextextended(
//!   'toonspectrum:creator-work-live-lock:v1:' || $1::text, 0))`로 기존 live-lock 라이터와
//!   교착 없이 직렬화한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::world_and_sessions::{
    check_work_member_ro, lock_work_member_tx, LOCK_COLLAB_FOR_SHARE_SQL, LOCK_USER_FOR_SHARE_SQL,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_bounded_text, require_id,
    require_sha256_hex, require_timestamptz_text, require_user_401, require_uuid_any,
    resolve_collaboration_access, CollaborationAccess, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG, STUDIO_WORLD_ARTIFACT_PREFIX,
};
use crate::crypto::sha256_hex;
use crate::pg_rw::{PgRwError, PgRwPool};

pub const STUDIO_WORLD_ACOUSTIC_ADVISORY_NAMESPACE: &str = "toonspectrum:creator-work-live-lock:v1:";
pub const WORLD_PUBLISH_COMMAND: &str = "studio.world.publish";
pub const WORLD_ACOUSTIC_DOOR_COMMAND: &str = "studio.world.acoustic-door";
pub const WORLD_CONVERSATION_COMMAND: &str = "studio.world.acoustic-conversation";
pub const WORLD_DEVICE: &str = "studio-world-authority-v1";
pub const ACOUSTIC_DOOR_DEVICE: &str = "studio-acoustic-authority-v1";
pub const ACOUSTIC_CONVERSATION_DEVICE: &str = "studio-acoustic-conversation-v1";
pub const STUDIO_ACOUSTIC_RESOURCE_PREFIX: &str = "studio-acoustic:";
pub const STUDIO_ACOUSTIC_MAX_SESSIONS: i64 = 24;
pub const STUDIO_ACOUSTIC_MAX_CONVERSATIONS: i64 = 24;
pub const STUDIO_ACOUSTIC_SESSION_MS: i64 = 15_000;
pub const STUDIO_ACOUSTIC_INVITATION_MS: i64 = 30_000;

/// 기존 live-lock 라이터와 동일한 transaction-scoped `world-acoustic` advisory lock.
pub const ADVISORY_LOCK_WORLD_ACOUSTIC_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-live-lock:v1:' || $1::text, 0))"#;
pub const LOCK_WORK_FOR_ACOUSTIC_SQL: &str =
    r#"SELECT id::text, "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR NO KEY UPDATE"#;

pub(super) const SELECT_WORLD_PUBLICATION_RO_SQL: &str =
    r#"SELECT o.sequence::bigint, o."resultRevisionId"::text, o."baseRevisionId"::text, o."actorUserId"::text, o.operation, o."payloadHash"::text, r."rootGraphHash"::text, a."projectId"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), rc."requestHash"::text, rc.response FROM studio_operation o JOIN studio_artifact a ON a.id = o."artifactId" JOIN studio_revision r ON r.id = o."resultRevisionId" AND r."artifactId" = a.id LEFT JOIN studio_mutation_receipt rc ON rc."artifactId" = a.id AND rc."resultRevisionId" = r.id AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'idempotencyKeyHash' WHERE a.id = $1::text AND o."commandType" = $2::text ORDER BY o.sequence DESC LIMIT 1"#;
pub(super) const SELECT_WORLD_RECEIPT_SQL: &str =
    r#"SELECT "requestHash"::text, "resultRevisionId"::text, response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;
pub(super) const LOCK_WORLD_ARTIFACT_SQL: &str =
    r#"SELECT "projectId"::text, "headRevisionId"::text FROM studio_artifact WHERE id = $1::text FOR UPDATE"#;
const SELECT_PROJECT_BY_WORK_SQL: &str =
    r#"SELECT id::text FROM studio_project_graph WHERE "workId" = $1::text FOR UPDATE"#;
const INSERT_PROJECT_GRAPH_SQL: &str =
    r#"INSERT INTO studio_project_graph (id, "workId", "schemaVersion", "authorityVersion", "ownerUserId") VALUES ($1::text, $2::text, 3, 'project-graph-v3', $3::text)"#;
const INSERT_WORLD_ARTIFACT_SQL: &str =
    r#"INSERT INTO studio_artifact (id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId") VALUES ($1::text, $2::text, 'asset', 'Published virtual studio world', $3::jsonb, $4::text, $5::text)"#;
pub(super) const INSERT_WORLD_REVISION_SQL: &str =
    r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt") VALUES ($1::text, $2::text, 'checkpoint', $3::text, $4::bigint, $5::bigint, $6::text, $7::text, $8::text::timestamptz)"#;
pub(super) const INSERT_WORLD_REV_PARENT_SQL: &str =
    r#"INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal) VALUES ($1::text, $2::text, 0)"#;
pub(super) const SELECT_NEXT_OP_SEQ_SQL: &str =
    r#"SELECT (COALESCE(MAX(sequence), 0) + 1)::bigint FROM studio_operation WHERE "artifactId" = $1::text"#;
pub(super) const INSERT_WORLD_OP_SQL: &str =
    r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "commandType", scope, "payloadHash", operation, "issuedAt") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::jsonb, $12::text::timestamptz)"#;
pub(super) const INSERT_WORLD_RECEIPT_SQL: &str =
    r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;
const UPDATE_WORLD_ARTIFACT_HEAD_SQL: &str =
    r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "updatedAt" = GREATEST("updatedAt", now()) WHERE id = $1::text"#;
pub(super) const INCREMENT_ACOUSTIC_CLOCK_SQL: &str =
    r#"INSERT INTO creator_work_live_lock_clock ("workId", revision) VALUES ($1::text, 1) ON CONFLICT ("workId") DO UPDATE SET revision = creator_work_live_lock_clock.revision + 1, "updatedAt" = statement_timestamp() RETURNING revision::bigint"#;
const SELECT_EXISTING_ACOUSTIC_LEASE_SQL: &str =
    r#"SELECT "leaseId"::text FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" = $2::text AND "expiresAt" > statement_timestamp() LIMIT 1"#;
const COUNT_OTHER_ACTIVE_ACOUSTIC_LEASES_SQL: &str =
    r#"SELECT count(*)::bigint FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" LIKE $2::text AND "expiresAt" > statement_timestamp() AND "resourceId" <> $3::text"#;
const INSERT_ACOUSTIC_LEASE_SQL: &str =
    r#"INSERT INTO creator_work_live_lock ("workId", "resourceId", "leaseId", "acquisitionId", "ownerConnectionId", "ownerName", revision, "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint, statement_timestamp() + ($8::bigint::double precision * interval '1 millisecond'))"#;
const DELETE_ACOUSTIC_LEASE_SQL: &str =
    r#"DELETE FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" = $2::text"#;
const SELECT_ACOUSTIC_DOOR_RO_SQL: &str =
    r#"SELECT o.operation->'state', o."resultRevisionId"::text, o.sequence::bigint FROM studio_operation o JOIN studio_mutation_receipt rc ON rc."artifactId" = o."artifactId" AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'receiptKey' AND rc.response = o.operation->'state' WHERE o."artifactId" = $1::text AND o."commandType" = $2::text AND o.operation->'state'->'input'->>'zoneId' = $3::text ORDER BY o.sequence DESC LIMIT 1"#;
pub(super) const INVALIDATE_ZONE_LEASES_SQL: &str =
    r#"DELETE FROM creator_work_live_lock lease USING studio_mutation_receipt rc WHERE lease."workId" = $1::text AND lease."resourceId" LIKE $2::text AND rc."artifactId" = $3::text AND rc."idempotencyKeyHash" = lease."acquisitionId" AND rc.response->>'workId' = $1::text AND COALESCE(rc.response->'input'->>'zoneId', rc.response->>'zoneId') = $4::text"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldPublicationSummary {
    pub sequence: i64,
    pub revision_id: String,
    pub base_revision_id: String,
    pub published_by: Option<String>,
    pub root_graph_hash: String,
    pub project_id: String,
    pub published_at: String,
    pub receipt_response: Option<Value>,
}

pub struct PublishWorldInput {
    pub work_id: String,
    pub project_id_if_new: String,
    pub origin_revision_id_if_new: String,
    pub workspace_id_if_new: String,
    pub revision_id: String,
    pub command_id: String,
    pub expected_published_revision_id: Option<String>,
    pub content_hash: String,
    pub payload_hash: String,
    pub request_hash: String,
    pub idempotency_key_hash: String,
    pub operation: Value,
    pub receipt_response: Value,
    pub published_at: String,
}

pub struct OpenAcousticSessionInput {
    pub work_id: String,
    pub expected_world_id: String,
    pub expected_world_revision_id: String,
    pub expected_world_content_hash: String,
    pub zone_id: String,
    pub expected_door_epoch: String,
    pub expected_session_epoch: Option<String>,
    pub session_epoch: String,
    pub resource_id: String,
    pub receipt_key_hash: String,
    pub request_hash: String,
    pub result_revision_id: String,
    pub connection_id: String,
    pub descriptor: Value,
    pub ttl_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAcousticSessionResult {
    pub descriptor: Value,
    pub lease_revision: i64,
    pub replayed: bool,
}

pub fn world_artifact_id_for(work_id: &str) -> String {
    format!("{STUDIO_WORLD_ARTIFACT_PREFIX}{}", sha256_hex(work_id.as_bytes()))
}

/// `"user" FOR SHARE` -> `creator_work FOR NO KEY UPDATE` -> `world-acoustic` advisory lock -> `collaborator FOR SHARE`.
pub async fn lock_acoustic_work_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<CollaborationAccess, PgRwError> {
    let user = tx
        .query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    if user.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let work = tx
        .query_opt(LOCK_WORK_FOR_ACOUSTIC_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner: String = work.try_get(1).map_err(decode_err)?;
    tx.query_opt(ADVISORY_LOCK_WORLD_ACOUSTIC_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let mem = tx
        .query_opt(LOCK_COLLAB_FOR_SHARE_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?;
    let (role, status) = match mem {
        Some(r) => (
            Some(r.try_get::<_, String>(0).map_err(decode_err)?),
            Some(r.try_get::<_, String>(1).map_err(decode_err)?),
        ),
        None => (None, None),
    };
    let access = resolve_collaboration_access(actor_id, &owner, role.as_deref(), status.as_deref());
    if !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(access)
}

pub fn get_current_world_publication(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<Option<WorldPublicationSummary>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = world_artifact_id_for(&wid);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_work_member_ro(&client, &actor, &wid).await?;
            let Some(row) = client.query_opt(SELECT_WORLD_PUBLICATION_RO_SQL, &[&aid, &WORLD_PUBLISH_COMMAND]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            let receipt_response: Option<Value> = row.try_get(10).map_err(decode_err)?;
            if receipt_response.is_none() {
                return Err(conflict("world_publication_invalid", "발행 영수증을 검증할 수 없어요."));
            }
            Ok(Some(WorldPublicationSummary {
                sequence: row.try_get(0).map_err(decode_err)?,
                revision_id: row.try_get(1).map_err(decode_err)?,
                base_revision_id: row.try_get(2).map_err(decode_err)?,
                published_by: row.try_get(3).map_err(decode_err)?,
                root_graph_hash: row.try_get(6).map_err(decode_err)?,
                project_id: row.try_get(7).map_err(decode_err)?,
                published_at: row.try_get(8).map_err(decode_err)?,
                receipt_response,
            }))
        })
    })
}

pub fn publish_world(
    pool: &PgRwPool,
    actor_id: &str,
    input: PublishWorldInput,
) -> Result<(Value, bool), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let aid = world_artifact_id_for(&wid);
    let rev_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let cmd_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let content_hash = require_sha256_hex(&input.content_hash)?;
    let payload_hash = require_sha256_hex(&input.payload_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let key_hash = require_sha256_hex(&input.idempotency_key_hash)?;
    let published_at = require_timestamptz_text(&input.published_at)?;
    if !input.operation.is_object() || !input.receipt_response.is_object() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (access, _, owner_id) = lock_work_member_tx(tx, &actor, &wid).await?;
            if !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let existing_art = tx.query_opt(LOCK_WORLD_ARTIFACT_SQL, &[&aid]).await.map_err(map_graph_pg_error)?;
            if let Some(prev) = tx.query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 발행 내용으로 이미 처리됐어요."));
                }
                return Ok((prev.try_get(2).map_err(decode_err)?, true));
            }
            let prev_pub = tx.query_opt(SELECT_WORLD_PUBLICATION_RO_SQL, &[&aid, &WORLD_PUBLISH_COMMAND]).await.map_err(map_graph_pg_error)?;
            let prev_rev_id: Option<String> = match prev_pub {
                Some(r) => Some(r.try_get(1).map_err(decode_err)?),
                None => None,
            };
            if prev_rev_id != input.expected_published_revision_id {
                return Err(conflict("studio_world_publication_conflict", "다른 발행 버전이 먼저 반영됐어요."));
            }
            if existing_art.is_some() && prev_rev_id.is_none() {
                return Err(conflict("world_publication_invalid", "일반 아티팩트는 월드 정본으로 채택할 수 없어요."));
            }
            let (project_id, base_rev_id) = match (existing_art, prev_rev_id) {
                (Some(art), Some(base)) => (art.try_get::<_, String>(0).map_err(decode_err)?, base),
                _ => {
                    let proj = tx.query_opt(SELECT_PROJECT_BY_WORK_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
                    let pid = match proj {
                        Some(p) => p.try_get::<_, String>(0).map_err(decode_err)?,
                        None => {
                            let new_pid = require_id(&input.project_id_if_new, MAX_IDENTIFIER_CHARS)?;
                            tx.execute(INSERT_PROJECT_GRAPH_SQL, &[&new_pid, &wid, &owner_id]).await.map_err(map_graph_pg_error)?;
                            new_pid
                        }
                    };
                    let origin = require_id(&input.origin_revision_id_if_new, MAX_IDENTIFIER_CHARS)?;
                    let ws = require_id(&input.workspace_id_if_new, MAX_IDENTIFIER_CHARS)?;
                    let scope = json!({ "projectId": pid });
                    let origin_hash = sha256_hex(format!("studio-world-origin-v1:{wid}").as_bytes());
                    let none_seq: Option<i64> = None;
                    tx.execute(INSERT_WORLD_ARTIFACT_SQL, &[&aid, &pid, &scope, &origin, &ws]).await.map_err(map_graph_pg_error)?;
                    tx.execute(INSERT_WORLD_REVISION_SQL, &[&origin, &aid, &origin_hash, &none_seq, &none_seq, &actor, &WORLD_DEVICE, &published_at]).await.map_err(map_graph_pg_error)?;
                    (pid, origin)
                }
            };
            let seq: i64 = tx.query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "순번을 계산하지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
            let some_seq = Some(seq);
            let scope = json!({ "projectId": project_id });
            tx.execute(INSERT_WORLD_REVISION_SQL, &[&rev_id, &aid, &content_hash, &some_seq, &some_seq, &actor, &WORLD_DEVICE, &published_at]).await.map_err(map_graph_pg_error)?;
            tx.execute(INSERT_WORLD_REV_PARENT_SQL, &[&rev_id, &base_rev_id]).await.map_err(map_graph_pg_error)?;
            tx.execute(INSERT_WORLD_OP_SQL, &[&aid, &seq, &cmd_id, &base_rev_id, &rev_id, &actor, &WORLD_DEVICE, &WORLD_PUBLISH_COMMAND, &scope, &payload_hash, &input.operation, &published_at]).await.map_err(map_graph_pg_error)?;
            tx.execute(INSERT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &rev_id, &input.receipt_response]).await.map_err(map_graph_pg_error)?;
            tx.execute(UPDATE_WORLD_ARTIFACT_HEAD_SQL, &[&aid, &rev_id]).await.map_err(map_graph_pg_error)?;
            Ok((input.receipt_response, false))
        })
    })
}

pub fn get_acoustic_door_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    zone_id: &str,
) -> Result<Option<(Value, String, i64)>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let zid = require_id(zone_id, MAX_IDENTIFIER_CHARS)?;
    let aid = world_artifact_id_for(&wid);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_work_member_ro(&client, &actor, &wid).await?;
            let Some(row) = client.query_opt(SELECT_ACOUSTIC_DOOR_RO_SQL, &[&aid, &WORLD_ACOUSTIC_DOOR_COMMAND, &zid]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            Ok(Some((
                row.try_get(0).map_err(decode_err)?,
                row.try_get(1).map_err(decode_err)?,
                row.try_get(2).map_err(decode_err)?,
            )))
        })
    })
}

pub fn open_acoustic_session(
    pool: &PgRwPool,
    actor_id: &str,
    input: OpenAcousticSessionInput,
) -> Result<OpenAcousticSessionResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let expected_world_id = require_id(&input.expected_world_id, MAX_IDENTIFIER_CHARS)?;
    let expected_world_rev = require_id(&input.expected_world_revision_id, MAX_IDENTIFIER_CHARS)?;
    let expected_world_hash = require_sha256_hex(&input.expected_world_content_hash)?;
    let zone_id = require_id(&input.zone_id, MAX_IDENTIFIER_CHARS)?;
    let expected_door_epoch = require_id(&input.expected_door_epoch, MAX_IDENTIFIER_CHARS)?;
    let exp_session_epoch = match input.expected_session_epoch.as_deref() {
        Some(ep) => Some(require_uuid_any(ep)?),
        None => None,
    };
    let aid = world_artifact_id_for(&wid);
    let epoch = require_uuid_any(&input.session_epoch)?;
    let resource_id = require_bounded_text(&input.resource_id, 1, 240)?;
    if !resource_id.starts_with(STUDIO_ACOUSTIC_RESOURCE_PREFIX) || !input.descriptor.is_object() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let key_hash = require_sha256_hex(&input.receipt_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let res_rev = require_id(&input.result_revision_id, MAX_IDENTIFIER_CHARS)?;
    let conn_id = require_id(&input.connection_id, 128)?;
    let ttl = input.ttl_ms.clamp(1_000, STUDIO_ACOUSTIC_SESSION_MS);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = lock_acoustic_work_tx(tx, &actor, &wid).await?;
            let world_row = tx
                .query_opt(SELECT_WORLD_PUBLICATION_RO_SQL, &[&aid, &WORLD_PUBLISH_COMMAND])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_acoustic_stale", "발행된 월드 정보를 찾을 수 없어요."))?;
            let world_rev_id: String = world_row.try_get(1).map_err(decode_err)?;
            let world_content_hash: String = world_row.try_get(6).map_err(decode_err)?;
            let world_receipt: Value = world_row
                .try_get::<_, Option<Value>>(10)
                .map_err(decode_err)?
                .ok_or_else(|| conflict("studio_acoustic_stale", "발행 영수증을 검증할 수 없어요."))?;
            let world_id = world_receipt
                .get("manifest")
                .and_then(|m| m.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("");
            if world_id != expected_world_id
                || world_rev_id != expected_world_rev
                || world_rev_id != res_rev
                || world_content_hash != expected_world_hash
            {
                return Err(conflict("studio_acoustic_stale", "월드 발행 버전이 변경됐어요."));
            }
            let door_row = tx
                .query_opt(SELECT_ACOUSTIC_DOOR_RO_SQL, &[&aid, &WORLD_ACOUSTIC_DOOR_COMMAND, &zone_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::Forbidden("음향 룸 문이 닫혀 있거나 입장 권한이 없어요.".to_string()))?;
            let door_state: Value = door_row.try_get(0).map_err(decode_err)?;
            let door_open = door_state
                .get("input")
                .and_then(|i| i.get("open"))
                .and_then(Value::as_bool)
                == Some(true);
            let door_epoch = door_state.get("epoch").and_then(Value::as_str).unwrap_or("");
            let door_id = door_state.get("doorId").and_then(Value::as_str).unwrap_or("").to_string();
            let allowed = door_state
                .get("input")
                .and_then(|i| i.get("allowedUserIds"))
                .and_then(Value::as_array)
                .is_some_and(|arr| arr.iter().any(|u| u.as_str() == Some(actor.as_str())));
            if !door_open || door_epoch != expected_door_epoch || !allowed {
                return Err(PgRwError::Forbidden("음향 룸 문이 닫혀 있거나 입장 권한이 없어요.".to_string()));
            }
            if let Some(prev) = tx.query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 세션 요청 ID가 다른 내용으로 이미 처리됐어요."));
                }
                let descriptor: Value = prev.try_get(2).map_err(decode_err)?;
                let lease_revision = descriptor
                    .get("leaseRevision")
                    .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok())))
                    .filter(|&r| r > 0)
                    .ok_or_else(|| conflict("studio_invariant_violation", "세션 영수증의 잠금 버전을 확인할 수 없어요."))?;
                return Ok(OpenAcousticSessionResult {
                    descriptor,
                    lease_revision,
                    replayed: true,
                });
            }
            let existing_epoch: Option<String> = tx
                .query_opt(SELECT_EXISTING_ACOUSTIC_LEASE_SQL, &[&wid, &resource_id])
                .await
                .map_err(map_graph_pg_error)?
                .map(|r| r.try_get(0).map_err(decode_err))
                .transpose()?;
            if existing_epoch != exp_session_epoch {
                return Err(conflict(
                    "studio_acoustic_stale",
                    "음향 세션 상태가 이미 바뀌었어요.",
                ));
            }
            let session_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}session:%");
            let count: i64 = tx.query_opt(COUNT_OTHER_ACTIVE_ACOUSTIC_LEASES_SQL, &[&wid, &session_like, &resource_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "세션 수를 확인하지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
            if count >= STUDIO_ACOUSTIC_MAX_SESSIONS {
                return Err(conflict("studio_acoustic_limit", "동시 음향 세션 한도를 초과했어요."));
            }
            tx.execute(DELETE_ACOUSTIC_LEASE_SQL, &[&wid, &resource_id]).await.map_err(map_graph_pg_error)?;
            let rev: i64 = tx.query_opt(INCREMENT_ACOUSTIC_CLOCK_SQL, &[&wid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "잠금 시계를 증가시키지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
            let mut stored_descriptor = input.descriptor.clone();
            if let Some(obj) = stored_descriptor.as_object_mut() {
                obj.insert("doorId".into(), json!(door_id));
                obj.insert("leaseRevision".into(), json!(rev.to_string()));
                obj.insert("workId".into(), json!(wid));
            }
            tx.execute(INSERT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &res_rev, &stored_descriptor]).await.map_err(map_graph_pg_error)?;
            tx.execute(INSERT_ACOUSTIC_LEASE_SQL, &[&wid, &resource_id, &epoch, &key_hash, &conn_id, &"Acoustic session", &rev, &ttl]).await.map_err(map_graph_pg_error)?;
            Ok(OpenAcousticSessionResult {
                descriptor: stored_descriptor,
                lease_revision: rev,
                replayed: false,
            })
        })
    })
}

pub fn invalidate_acoustic_zone_leases(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    zone_id: &str,
) -> Result<u64, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let zid = require_id(zone_id, MAX_IDENTIFIER_CHARS)?;
    let aid = world_artifact_id_for(&wid);
    let prefix_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}%");
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_acoustic_work_tx(tx, &actor, &wid).await?;
            if !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let removed = tx.execute(INVALIDATE_ZONE_LEASES_SQL, &[&wid, &prefix_like, &aid, &zid]).await.map_err(map_graph_pg_error)?;
            if removed > 0 {
                let _ = tx.query_opt(INCREMENT_ACOUSTIC_CLOCK_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
            }
            Ok(removed)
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
    fn enforces_world_acoustic_advisory_lock_and_sql_hygiene() {
        assert!(ADVISORY_LOCK_WORLD_ACOUSTIC_SQL.contains(STUDIO_WORLD_ACOUSTIC_ADVISORY_NAMESPACE));
        assert!(LOCK_WORK_FOR_ACOUSTIC_SQL.contains("FOR NO KEY UPDATE"));
        assert!(LOCK_WORK_FOR_ACOUSTIC_SQL.contains(r#""deletedAt" IS NULL"#));
        assert!(world_artifact_id_for("work-1").starts_with(STUDIO_WORLD_ARTIFACT_PREFIX));
        for (sql, n) in [
            (SELECT_WORLD_PUBLICATION_RO_SQL, 2),
            (SELECT_ACOUSTIC_DOOR_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_secret_projection(SELECT_WORLD_PUBLICATION_RO_SQL, &["idempotencyKeyHash"]);
        for (sql, n) in [
            (ADVISORY_LOCK_WORLD_ACOUSTIC_SQL, 1),
            (LOCK_WORK_FOR_ACOUSTIC_SQL, 1),
            (INSERT_PROJECT_GRAPH_SQL, 3),
            (INSERT_WORLD_ARTIFACT_SQL, 5),
            (INSERT_WORLD_REVISION_SQL, 8),
            (INSERT_WORLD_REV_PARENT_SQL, 2),
            (INSERT_WORLD_OP_SQL, 12),
            (INSERT_WORLD_RECEIPT_SQL, 6),
            (UPDATE_WORLD_ARTIFACT_HEAD_SQL, 2),
            (INCREMENT_ACOUSTIC_CLOCK_SQL, 1),
            (SELECT_EXISTING_ACOUSTIC_LEASE_SQL, 2),
            (COUNT_OTHER_ACTIVE_ACOUSTIC_LEASES_SQL, 3),
            (INSERT_ACOUSTIC_LEASE_SQL, 8),
            (DELETE_ACOUSTIC_LEASE_SQL, 2),
            (INVALIDATE_ZONE_LEASES_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }
}
