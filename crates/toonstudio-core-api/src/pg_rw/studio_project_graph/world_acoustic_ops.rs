#![forbid(unsafe_code)]
//! `0064` 어쿠스틱 룸 도어 변경(`POST .../acoustic/door`)·세션 종료(`POST .../acoustic/sessions/close`)
//! 및 `manage_members` 권한을 포함한 도어 조회 PG17 저장소.
//!
//! - 실시간 Socket.IO `StudioLiveAcousticBinding.verify`가 필요하지 않은 DB 단독 연산만 포함한다.
//! - 잠금 순서: `"user" FOR SHARE` -> `creator_work FOR NO KEY UPDATE` -> advisory lock -> `collaborator FOR SHARE`.

use serde_json::{json, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::world_acoustic::{
    lock_acoustic_work_tx, world_artifact_id_for, ACOUSTIC_DOOR_DEVICE,
    INCREMENT_ACOUSTIC_CLOCK_SQL, INSERT_WORLD_OP_SQL, INSERT_WORLD_RECEIPT_SQL,
    INSERT_WORLD_REVISION_SQL, INSERT_WORLD_REV_PARENT_SQL,
    LOCK_WORLD_ARTIFACT_SQL, SELECT_NEXT_OP_SEQ_SQL, SELECT_WORLD_PUBLICATION_RO_SQL,
    SELECT_WORLD_RECEIPT_SQL, STUDIO_ACOUSTIC_RESOURCE_PREFIX, WORLD_ACOUSTIC_DOOR_COMMAND,
    WORLD_PUBLISH_COMMAND,
};
use super::world_and_sessions::check_work_member_ro;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_sha256_hex,
    require_timestamptz_text, require_user_401, require_uuid_any, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const SELECT_ACOUSTIC_DOOR_FOR_WORLD_RO_SQL: &str = r#"SELECT o.operation->'state', o."resultRevisionId"::text, o.sequence::bigint FROM studio_operation o JOIN studio_mutation_receipt rc ON rc."artifactId" = o."artifactId" AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'receiptKey' AND rc.response = o.operation->'state' WHERE o."artifactId" = $1::text AND o."commandType" = $2::text AND o.operation->'state'->'input'->>'zoneId' = $3::text AND o.operation->'state'->'input'->'world'->>'revisionId' = $4::text ORDER BY o.sequence DESC LIMIT 1"#;

const CHECK_ALLOWED_WORK_MEMBERS_SQL: &str = r#"SELECT u.id::text FROM "user" u JOIN creator_work w ON w.id = $1::text AND w."deletedAt" IS NULL LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = u.id WHERE u.id = ANY($2::text[]) AND u.status = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND (w."userId" = u.id OR (m.status = 'active' AND m.role IN ('admin', 'editor', 'commenter', 'viewer')))"#;

const SELECT_ACOUSTIC_LEASE_FOR_CLOSE_SQL: &str = r#"SELECT lease."resourceId"::text, rc."actorUserId"::text FROM creator_work_live_lock lease LEFT JOIN studio_mutation_receipt rc ON rc."artifactId" = $3::text AND rc."idempotencyKeyHash" = lease."acquisitionId" AND rc.response->>'workId' = $1::text WHERE lease."workId" = $1::text AND lease."leaseId" = $2::text AND lease."resourceId" LIKE $4::text LIMIT 1"#;

const DELETE_ACOUSTIC_LEASE_EXACT_SQL: &str = r#"DELETE FROM creator_work_live_lock WHERE "workId" = $1::text AND "leaseId" = $2::text AND "resourceId" = $3::text"#;

const INVALIDATE_ZONE_LEASES_RETURNING_SQL: &str = r#"DELETE FROM creator_work_live_lock lease USING studio_mutation_receipt rc WHERE lease."workId" = $1::text AND lease."resourceId" LIKE $2::text AND rc."artifactId" = $3::text AND rc."idempotencyKeyHash" = lease."acquisitionId" AND rc.response->>'workId' = $1::text AND (rc.response->>'resourceId' = lease."resourceId" OR $5::text || (rc.response->>'conversationId') = lease."resourceId") AND COALESCE(rc.response->'input'->>'zoneId', rc.response->>'zoneId') = $4::text RETURNING rc.response"#;

pub struct ChangeAcousticDoorResult {
    pub door: Value,
    pub replayed: bool,
    pub invalidated_conversations: Vec<Value>,
}

pub struct ChangeAcousticDoorInput {
    pub work_id: String,
    pub expected_world_id: String,
    pub expected_world_revision_id: String,
    pub expected_world_content_hash: String,
    pub zone_id: String,
    pub expected_door_epoch: Option<String>,
    pub open: bool,
    pub allowed_user_ids: Vec<String>,
    pub receipt_key_hash: String,
    pub request_hash: String,
    pub revision_id: String,
    pub command_id: String,
    pub door_epoch: String,
    pub created_at: String,
}

fn zone_door_id(receipt_response: &Value, zone_id: &str) -> Result<String, PgRwError> {
    let zones = receipt_response
        .get("manifest")
        .and_then(|m| m.get("acousticZones"))
        .and_then(Value::as_array)
        .ok_or_else(|| conflict("studio_acoustic_closed", "음향 존이 설정되지 않았어요."))?;
    let door_id = zones
        .iter()
        .find(|z| z.get("id").and_then(Value::as_str) == Some(zone_id))
        .and_then(|z| z.get("doorId"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| conflict("studio_acoustic_closed", "음향 룸 문이 닫혀 있어요."))?;
    let matches = zones
        .iter()
        .filter(|z| z.get("doorId").and_then(Value::as_str) == Some(door_id))
        .count();
    if matches != 1 {
        return Err(conflict("studio_acoustic_closed", "음향 룸 문 설정이 중복됐어요."));
    }
    Ok(door_id.to_string())
}

pub type AcousticDoorState = (Value, String, i64);

/// 도어 상태와 호출자의 `manage_members` 여부를 함께 반환한다(`allowedUserIds` 노출 가드용).
pub fn get_acoustic_door_with_access_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    zone_id: &str,
    world_revision_id: &str,
) -> Result<(Option<AcousticDoorState>, bool), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let zid = require_id(zone_id, MAX_IDENTIFIER_CHARS)?;
    let wrev = require_id(world_revision_id, MAX_IDENTIFIER_CHARS)?;
    let aid = world_artifact_id_for(&wid);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let (access, _) = check_work_member_ro(&client, &actor, &wid).await?;
            let row = client
                .query_opt(
                    SELECT_ACOUSTIC_DOOR_FOR_WORLD_RO_SQL,
                    &[&aid, &WORLD_ACOUSTIC_DOOR_COMMAND, &zid, &wrev],
                )
                .await
                .map_err(map_graph_pg_error)?;
            let door = match row {
                Some(r) => Some((
                    r.try_get(0).map_err(decode_err)?,
                    r.try_get(1).map_err(decode_err)?,
                    r.try_get(2).map_err(decode_err)?,
                )),
                None => None,
            };
            Ok((door, access.manage_members))
        })
    })
}

pub fn change_acoustic_door(
    pool: &PgRwPool,
    actor_id: &str,
    input: ChangeAcousticDoorInput,
) -> Result<ChangeAcousticDoorResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let exp_world_id = require_id(&input.expected_world_id, MAX_IDENTIFIER_CHARS)?;
    let exp_world_rev = require_id(&input.expected_world_revision_id, MAX_IDENTIFIER_CHARS)?;
    let exp_world_hash = require_sha256_hex(&input.expected_world_content_hash)?;
    let zone_id = require_id(&input.zone_id, MAX_IDENTIFIER_CHARS)?;
    let exp_door_epoch = match input.expected_door_epoch.as_deref() {
        Some(ep) => Some(require_uuid_any(ep)?),
        None => None,
    };
    if input.allowed_user_ids.len() > 24 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut allowed = Vec::with_capacity(input.allowed_user_ids.len());
    for uid in &input.allowed_user_ids {
        allowed.push(require_id(uid, MAX_IDENTIFIER_CHARS)?);
    }
    allowed.sort();
    allowed.dedup();
    if allowed.len() != input.allowed_user_ids.len() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let receipt_key = require_sha256_hex(&input.receipt_key_hash)?;
    let request_hash = require_sha256_hex(&input.request_hash)?;
    let revision_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let command_id = require_id(&input.command_id, MAX_IDENTIFIER_CHARS)?;
    let door_epoch = require_uuid_any(&input.door_epoch)?;
    let created_at = require_timestamptz_text(&input.created_at)?;
    let aid = world_artifact_id_for(&wid);

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = lock_acoustic_work_tx(tx, &actor, &wid).await?;
            if !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let world_row = tx
                .query_opt(
                    SELECT_WORLD_PUBLICATION_RO_SQL,
                    &[&aid, &WORLD_PUBLISH_COMMAND],
                )
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| {
                    conflict("studio_acoustic_stale", "발행된 월드 정보를 찾을 수 없어요.")
                })?;
            let world_rev_id: String = world_row.try_get(1).map_err(decode_err)?;
            let world_content_hash: String = world_row.try_get(6).map_err(decode_err)?;
            let project_id: String = world_row.try_get(7).map_err(decode_err)?;
            let world_receipt: Value = world_row
                .try_get::<_, Option<Value>>(10)
                .map_err(decode_err)?
                .ok_or_else(|| {
                    conflict("studio_acoustic_stale", "발행 영수증을 검증할 수 없어요.")
                })?;
            let world_id = world_receipt
                .get("manifest")
                .and_then(|m| m.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("");
            if world_id != exp_world_id
                || world_rev_id != exp_world_rev
                || world_content_hash != exp_world_hash
            {
                return Err(conflict(
                    "studio_acoustic_stale",
                    "월드 발행 버전이 변경됐어요.",
                ));
            }
            let door_id = zone_door_id(&world_receipt, &zone_id)?;
            let _ = tx
                .query_opt(LOCK_WORLD_ARTIFACT_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?;
            if let Some(prev) = tx
                .query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &receipt_key])
                .await
                .map_err(map_graph_pg_error)?
            {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != request_hash {
                    return Err(conflict(
                        "studio_idempotency_conflict",
                        "같은 요청 ID가 다른 내용으로 이미 처리됐어요.",
                    ));
                }
                return Ok(ChangeAcousticDoorResult {
                    door: prev.try_get(2).map_err(decode_err)?,
                    replayed: true,
                    invalidated_conversations: Vec::new(),
                });
            }
            let prev_door = tx
                .query_opt(
                    SELECT_ACOUSTIC_DOOR_FOR_WORLD_RO_SQL,
                    &[&aid, &WORLD_ACOUSTIC_DOOR_COMMAND, &zone_id, &world_rev_id],
                )
                .await
                .map_err(map_graph_pg_error)?;
            let prev_epoch: Option<String> = match prev_door {
                Some(ref r) => r
                    .try_get::<_, Value>(0)
                    .map_err(decode_err)?
                    .get("epoch")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                None => None,
            };
            if prev_epoch != exp_door_epoch {
                return Err(conflict(
                    "studio_acoustic_stale",
                    "음향 룸 문 상태가 이미 바뀌었어요.",
                ));
            }
            if !allowed.is_empty() {
                let valid_members = tx
                    .query(CHECK_ALLOWED_WORK_MEMBERS_SQL, &[&wid, &allowed])
                    .await
                    .map_err(map_graph_pg_error)?;
                if valid_members.len() != allowed.len() {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
            }
            let seq: i64 = tx
                .query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| {
                    conflict("studio_invariant_violation", "순번을 계산하지 못했어요.")
                })?
                .try_get(0)
                .map_err(decode_err)?;
            let input_json = json!({
                "world": {
                    "worldId": exp_world_id,
                    "revisionId": exp_world_rev,
                    "contentHash": exp_world_hash,
                },
                "zoneId": zone_id,
                "expectedDoorEpoch": exp_door_epoch,
                "open": input.open,
                "allowedUserIds": allowed,
            });
            let state = json!({
                "contract": "studio-acoustic-door-v1",
                "input": input_json,
                "epoch": door_epoch,
                "doorId": door_id,
                "actor": actor,
                "revisionId": revision_id,
                "sequence": seq,
                "createdAt": created_at,
            });
            let root_hash = canonical_sha256_pg(&state);
            let payload_hash = canonical_sha256_pg(&input_json);
            let scope = json!({ "projectId": project_id });
            let op_doc = json!({
                "payload": input_json,
                "state": state,
                "receiptKey": receipt_key,
            });
            let some_seq = Some(seq);
            tx.execute(
                INSERT_WORLD_REVISION_SQL,
                &[
                    &revision_id,
                    &aid,
                    &root_hash,
                    &some_seq,
                    &some_seq,
                    &actor,
                    &ACOUSTIC_DOOR_DEVICE,
                    &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(INSERT_WORLD_REV_PARENT_SQL, &[&revision_id, &world_rev_id])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(
                INSERT_WORLD_OP_SQL,
                &[
                    &aid,
                    &seq,
                    &command_id,
                    &world_rev_id,
                    &revision_id,
                    &actor,
                    &ACOUSTIC_DOOR_DEVICE,
                    &WORLD_ACOUSTIC_DOOR_COMMAND,
                    &scope,
                    &payload_hash,
                    &op_doc,
                    &created_at,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                INSERT_WORLD_RECEIPT_SQL,
                &[&aid, &actor, &receipt_key, &request_hash, &revision_id, &state],
            )
            .await
            .map_err(map_graph_pg_error)?;
            let prefix_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}%");
            let conv_prefix = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}conversation:");
            let removed_rows = tx
                .query(
                    INVALIDATE_ZONE_LEASES_RETURNING_SQL,
                    &[&wid, &prefix_like, &aid, &zone_id, &conv_prefix],
                )
                .await
                .map_err(map_graph_pg_error)?;
            if !removed_rows.is_empty() {
                let _ = tx
                    .query_opt(INCREMENT_ACOUSTIC_CLOCK_SQL, &[&wid])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            let mut invalidated_conversations = Vec::with_capacity(removed_rows.len());
            for row in removed_rows {
                invalidated_conversations.push(row.try_get::<_, Value>(0).map_err(decode_err)?);
            }
            Ok(ChangeAcousticDoorResult {
                door: state,
                replayed: false,
                invalidated_conversations,
            })
        })
    })
}

pub fn close_acoustic_session(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    session_epoch: &str,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let epoch = require_uuid_any(session_epoch)?;
    let aid = world_artifact_id_for(&wid);
    let prefix_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}%");
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = lock_acoustic_work_tx(tx, &actor, &wid).await?;
            let Some(row) = tx
                .query_opt(
                    SELECT_ACOUSTIC_LEASE_FOR_CLOSE_SQL,
                    &[&wid, &epoch, &aid, &prefix_like],
                )
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(());
            };
            let resource_id: String = row.try_get(0).map_err(decode_err)?;
            let owner_actor: Option<String> = row.try_get(1).map_err(decode_err)?;
            if owner_actor.as_deref() != Some(actor.as_str()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            tx.execute(DELETE_ACOUSTIC_LEASE_EXACT_SQL, &[&wid, &epoch, &resource_id])
                .await
                .map_err(map_graph_pg_error)?;
            let _ = tx
                .query_opt(INCREMENT_ACOUSTIC_CLOCK_SQL, &[&wid])
                .await
                .map_err(map_graph_pg_error)?;
            Ok(())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_world_acoustic_ops_sql_hygiene() {
        for (sql, n) in [
            (SELECT_ACOUSTIC_DOOR_FOR_WORLD_RO_SQL, 4),
            (CHECK_ALLOWED_WORK_MEMBERS_SQL, 2),
            (SELECT_ACOUSTIC_LEASE_FOR_CLOSE_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_runtime_ddl(DELETE_ACOUSTIC_LEASE_EXACT_SQL);
        assert_naive_utc_join_safe(DELETE_ACOUSTIC_LEASE_EXACT_SQL);
        assert_sequential_placeholders(DELETE_ACOUSTIC_LEASE_EXACT_SQL, 3);
        assert_no_runtime_ddl(INVALIDATE_ZONE_LEASES_RETURNING_SQL);
        assert_naive_utc_join_safe(INVALIDATE_ZONE_LEASES_RETURNING_SQL);
        assert_sequential_placeholders(INVALIDATE_ZONE_LEASES_RETURNING_SQL, 5);
    }
}
