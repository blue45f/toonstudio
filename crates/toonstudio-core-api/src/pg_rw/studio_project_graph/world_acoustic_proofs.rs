#![forbid(unsafe_code)]
//! `0064` 어쿠스틱 세션 조회·복구·갱신·회수 및 참가자 검증 PG17 저장소.
//!
//! - `studio-world-acoustic.repository.ts`의 잠금 순서, 영수증 검증, `authorityFence` 계약을 일치시킨다.
//! - 실시간 소켓 검증(`RealtimeHub::verify_acoustic_binding`)은 이 모듈 밖(트랜잭션 바깥)에서만 수행한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::world_acoustic::{
    world_artifact_id_for, ACOUSTIC_DOOR_DEVICE, ADVISORY_LOCK_WORLD_ACOUSTIC_SQL,
    INCREMENT_ACOUSTIC_CLOCK_SQL, LOCK_WORK_FOR_ACOUSTIC_SQL,
    SELECT_WORLD_PUBLICATION_RO_SQL, STUDIO_ACOUSTIC_RESOURCE_PREFIX, WORLD_ACOUSTIC_DOOR_COMMAND,
    WORLD_PUBLISH_COMMAND,
};
use super::{
    conflict, decode_err, map_graph_pg_error, resolve_collaboration_access, FORBIDDEN_MSG,
    NOT_FOUND_MSG,
};
use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::PgRwError;
use crate::storage_graph::canonicalize_json;

pub(super) const SELECT_ACOUSTIC_ACCESS_SQL: &str = r#"SELECT work.id::text, work."userId"::text, member.role::text, member.status::text, member."invitationId"::text, member."updatedAt"::text, actor."sessionVersion"::integer, actor.status::text, (EXTRACT(EPOCH FROM statement_timestamp()) * 1000)::bigint FROM creator_work work JOIN "user" actor ON actor.id = $2::text AND actor."deletedAt" IS NULL AND actor."mergedIntoUserId" IS NULL LEFT JOIN creator_work_collaborator member ON member."workId" = work.id AND member."userId" = $2::text WHERE work.id = $1::text AND work."deletedAt" IS NULL LIMIT 1"#;

pub(super) const SELECT_ACOUSTIC_DOOR_PROOF_SQL: &str = r#"SELECT o.operation->'state', o.operation->'payload', o."payloadHash"::text, o."actorUserId"::text, o."deviceId"::text, o.sequence::bigint, o."resultRevisionId"::text, o."baseRevisionId"::text, r."rootGraphHash"::text, r.kind::text, r."createdBy"::text, r."deviceId"::text, r."artifactId"::text, r."operationFirst"::bigint, r."operationLast"::bigint, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), o.scope, ARRAY(SELECT "parentRevisionId"::text FROM studio_revision_parent WHERE "revisionId" = r.id ORDER BY ordinal), rc."requestHash"::text, rc."actorUserId"::text, rc."resultRevisionId"::text FROM studio_operation o JOIN studio_revision r ON r.id = o."resultRevisionId" LEFT JOIN studio_mutation_receipt rc ON rc."artifactId" = o."artifactId" AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'receiptKey' AND rc.response = o.operation->'state' WHERE o."artifactId" = $1::text AND o."commandType" = $2::text AND o.operation->'state'->'input'->>'zoneId' = $3::text AND o.operation->'state'->'input'->'world'->>'revisionId' = $4::text ORDER BY o.sequence DESC LIMIT 1"#;

pub(super) const SELECT_SESSION_ROW_SQL: &str = r#"SELECT lease."resourceId"::text, lease."leaseId"::text, lease."acquisitionId"::text, lease."ownerConnectionId"::text, lease.revision::text, to_char((lease."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (EXTRACT(EPOCH FROM lease."expiresAt") * 1000)::bigint, (lease."expiresAt" > statement_timestamp()), rc.response, rc."requestHash"::text, rc."actorUserId"::text, rc."resultRevisionId"::text FROM creator_work_live_lock lease LEFT JOIN studio_mutation_receipt rc ON rc."idempotencyKeyHash" = lease."acquisitionId" AND rc.response->>'resourceId' = lease."resourceId" AND rc.response->>'workId' = lease."workId" AND rc."artifactId" = $4::text WHERE lease."workId" = $1::text AND lease."leaseId" = $2::text AND lease."resourceId" LIKE $3::text LIMIT 1"#;

pub(super) const SELECT_EXISTING_SESSION_LEASE_SQL: &str = r#"SELECT "leaseId"::text FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" = $2::text AND "expiresAt" > statement_timestamp() LIMIT 1"#;
pub(super) const COUNT_OTHER_SESSIONS_SQL: &str = r#"SELECT count(*)::bigint FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" LIKE $2::text AND "expiresAt" > statement_timestamp() AND "resourceId" <> $3::text"#;
pub(super) const DELETE_SESSION_BY_RESOURCE_SQL: &str =
    r#"DELETE FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" = $2::text"#;
pub(super) const INSERT_SESSION_LEASE_SQL: &str = r#"INSERT INTO creator_work_live_lock ("workId", "resourceId", "leaseId", "acquisitionId", "ownerConnectionId", "ownerName", revision, "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'Acoustic session', $6::bigint, LEAST(statement_timestamp() + ($7::bigint::double precision * interval '1 millisecond'), $8::text::timestamptz))"#;
pub(super) const RENEW_SESSION_LEASE_SQL: &str = r#"UPDATE creator_work_live_lock SET revision = $3::bigint, "expiresAt" = LEAST(statement_timestamp() + ($4::bigint::double precision * interval '1 millisecond'), $5::text::timestamptz), "updatedAt" = statement_timestamp() WHERE "workId" = $1::text AND "leaseId" = $2::text"#;
pub(super) const DELETE_SESSION_EXACT_SQL: &str = r#"DELETE FROM creator_work_live_lock WHERE "workId" = $1::text AND "leaseId" = $2::text AND "resourceId" = $3::text"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticWorldPin {
    pub world_id: String,
    pub revision_id: String,
    pub content_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticCoreBindingDto {
    pub connection_id: String,
    pub client_instance_id: String,
    pub joined_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticSessionLeaseDto {
    pub kind: String,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_id: String,
    pub door_epoch: String,
    pub session_epoch: String,
    pub lease_revision: String,
    pub expires_at: String,
    pub binding: AcousticCoreBindingDto,
}

#[derive(Debug, Clone)]
pub struct AcousticSessionOpenInput {
    pub work_id: String,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_epoch: String,
    pub connection_id: String,
    pub client_instance_id: String,
    pub expected_session_epoch: Option<String>,
    pub joined_at: String,
    pub session_epoch: String,
    pub receipt_key_hash: String,
    pub request_hash: String,
    pub session_version: i64,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone)]
pub(super) struct AcousticAccessRow {
    pub owner_user_id: String,
    pub membership_role: Option<String>,
    pub membership_status: Option<String>,
    pub membership_invitation_id: Option<String>,
    pub membership_updated_at: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct VerifiedWorld {
    pub work_id: String,
    pub artifact_id: String,
    pub project_id: String,
    pub revision_id: String,
    pub content_hash: String,
    pub world_id: String,
    pub manifest: Value,
}

#[derive(Debug, Clone)]
pub(super) struct VerifiedDoor {
    pub door_id: String,
    pub epoch: String,
    pub open: bool,
    pub allowed_user_ids: Vec<String>,
}

#[derive(Debug, Clone)]
pub(super) struct SessionDbRow {
    pub resource_id: String,
    pub lease_id: String,
    pub owner_connection_id: String,
    pub revision: String,
    pub expires_at: String,
    pub expires_at_ms: i64,
    pub live: bool,
    pub response: Option<Value>,
    pub request_hash: Option<String>,
    pub receipt_actor: Option<String>,
    pub result_revision_id: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct SessionDescriptor {
    pub actor: String,
    pub session_version: i64,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_id: String,
    pub door_epoch: String,
    pub session_epoch: String,
    pub binding: AcousticCoreBindingDto,
    pub input: Value,
    pub request_hash: String,
}

#[derive(Debug, Clone)]
pub struct AcousticParticipant {
    pub actor: String,
    pub session_version: i64,
    pub authority_fence: String,
    pub session_epoch: String,
    pub binding: AcousticCoreBindingDto,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_id: String,
    pub door_epoch: String,
    pub expires_at: String,
    pub expires_at_ms: i64,
}

pub(super) fn same_json(a: &Value, b: &Value) -> bool {
    canonicalize_json(a) == canonicalize_json(b)
}

pub(super) fn session_resource_id(actor: &str, client_instance_id: &str) -> String {
    let digest = canonical_sha256_pg(&json!({
        "actor": actor,
        "clientInstanceId": client_instance_id,
    }));
    format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}session:{digest}")
}

pub(super) fn session_open_input_json(
    world: &AcousticWorldPin,
    zone_id: &str,
    door_epoch: &str,
    connection_id: &str,
    client_instance_id: &str,
    expected_session_epoch: Option<&str>,
) -> Value {
    json!({
        "world": world,
        "zoneId": zone_id,
        "doorEpoch": door_epoch,
        "connectionId": connection_id,
        "clientInstanceId": client_instance_id,
        "expectedSessionEpoch": expected_session_epoch,
    })
}

pub(super) fn compute_authority_fence(actor: &str, access: &AcousticAccessRow) -> String {
    let payload = if access.owner_user_id == actor {
        json!({ "owner": actor })
    } else {
        json!({
            "owner": access.owner_user_id,
            "role": access.membership_role,
            "status": access.membership_status,
            "invitationId": access.membership_invitation_id,
            "updatedAt": access.membership_updated_at,
        })
    };
    canonical_sha256_pg(&payload)
}

pub(super) async fn lock_acoustic_work_tx(
    tx: &Transaction<'_>,
    work_id: &str,
) -> Result<(), PgRwError> {
    let _ = tx
        .query_opt(LOCK_WORK_FOR_ACOUSTIC_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    tx.query_opt(ADVISORY_LOCK_WORLD_ACOUSTIC_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    Ok(())
}

pub(super) async fn assert_acoustic_access_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
) -> Result<AcousticAccessRow, PgRwError> {
    let row = tx
        .query_opt(SELECT_ACOUSTIC_ACCESS_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner_user_id: String = row.try_get(1).map_err(decode_err)?;
    let membership_role: Option<String> = row.try_get(2).map_err(decode_err)?;
    let membership_status: Option<String> = row.try_get(3).map_err(decode_err)?;
    let membership_invitation_id: Option<String> = row.try_get(4).map_err(decode_err)?;
    let membership_updated_at: Option<String> = row.try_get(5).map_err(decode_err)?;
    let db_sv: i32 = row.try_get(6).map_err(decode_err)?;
    let actor_status: String = row.try_get(7).map_err(decode_err)?;
    let now_ms: i64 = row.try_get(8).map_err(decode_err)?;
    let exp_i64 = i64::try_from(expires_at_ms).unwrap_or(i64::MAX);
    if actor_status != "active" || i64::from(db_sv) != session_version || exp_i64 <= now_ms {
        return Err(conflict(
            "studio_acoustic_session",
            "세션이 만료되었거나 갱신됐어요.",
        ));
    }
    let access = resolve_collaboration_access(
        actor_id,
        &owner_user_id,
        membership_role.as_deref(),
        membership_status.as_deref(),
    );
    if !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(AcousticAccessRow {
        owner_user_id,
        membership_role,
        membership_status,
        membership_invitation_id,
        membership_updated_at,
    })
}

pub(super) async fn next_acoustic_clock_tx(
    tx: &Transaction<'_>,
    work_id: &str,
) -> Result<i64, PgRwError> {
    tx.query_opt(INCREMENT_ACOUSTIC_CLOCK_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("studio_acoustic_proof", "잠금 시계를 갱신하지 못했어요."))?
        .try_get(0)
        .map_err(decode_err)
}

pub(super) async fn load_verified_world_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    expected: Option<&AcousticWorldPin>,
) -> Result<VerifiedWorld, PgRwError> {
    let artifact_id = world_artifact_id_for(work_id);
    let Some(row) = tx
        .query_opt(
            SELECT_WORLD_PUBLICATION_RO_SQL,
            &[&artifact_id, &WORLD_PUBLISH_COMMAND],
        )
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Err(conflict(
            "studio_acoustic_stale",
            "발행된 월드 정보를 찾을 수 없어요.",
        ));
    };
    let revision_id: String = row.try_get(1).map_err(decode_err)?;
    let content_hash: String = row.try_get(6).map_err(decode_err)?;
    let project_id: String = row.try_get(7).map_err(decode_err)?;
    let receipt: Value = row
        .try_get::<_, Option<Value>>(10)
        .map_err(decode_err)?
        .ok_or_else(|| conflict("studio_acoustic_stale", "월드 발행 영수증을 확인할 수 없어요."))?;
    let manifest = receipt
        .get("manifest")
        .cloned()
        .ok_or_else(|| conflict("studio_acoustic_stale", "월드 매니페스트가 없어요."))?;
    let world_id = manifest
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if world_id.is_empty() {
        return Err(conflict("studio_acoustic_stale", "월드 ID가 올바르지 않아요."));
    }
    if let Some(pin) = expected {
        if pin.world_id != world_id
            || pin.revision_id != revision_id
            || pin.content_hash != content_hash
        {
            return Err(conflict(
                "studio_acoustic_stale",
                "월드 발행 버전이 변경됐어요.",
            ));
        }
    }
    Ok(VerifiedWorld {
        work_id: work_id.to_string(),
        artifact_id,
        project_id,
        revision_id,
        content_hash,
        world_id,
        manifest,
    })
}

pub(super) fn zone_door_id(manifest: &Value, zone_id: &str) -> Result<String, PgRwError> {
    let zones = manifest
        .get("acousticZones")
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
        return Err(conflict(
            "studio_acoustic_closed",
            "음향 룸 문 설정이 중복됐어요.",
        ));
    }
    Ok(door_id.to_string())
}

pub(super) async fn load_verified_door_tx(
    tx: &Transaction<'_>,
    world: &VerifiedWorld,
    zone_id: &str,
) -> Result<Option<VerifiedDoor>, PgRwError> {
    let expected_door_id = zone_door_id(&world.manifest, zone_id)?;
    let Some(row) = tx
        .query_opt(
            SELECT_ACOUSTIC_DOOR_PROOF_SQL,
            &[
                &world.artifact_id,
                &WORLD_ACOUSTIC_DOOR_COMMAND,
                &zone_id,
                &world.revision_id,
            ],
        )
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let proof_err = || conflict("studio_acoustic_proof", "음향 도어 무결성 증명이 일치하지 않아요.");
    let state: Value = row.try_get(0).map_err(decode_err)?;
    let payload: Value = row.try_get(1).map_err(decode_err)?;
    let payload_hash: String = row.try_get(2).map_err(decode_err)?;
    let actor: String = row.try_get(3).map_err(decode_err)?;
    let device: String = row.try_get(4).map_err(decode_err)?;
    let sequence: i64 = row.try_get(5).map_err(decode_err)?;
    let revision_id: String = row.try_get(6).map_err(decode_err)?;
    let parent: String = row.try_get(7).map_err(decode_err)?;
    let root_hash: String = row.try_get(8).map_err(decode_err)?;
    let kind: String = row.try_get(9).map_err(decode_err)?;
    let rev_actor: String = row.try_get(10).map_err(decode_err)?;
    let rev_device: String = row.try_get(11).map_err(decode_err)?;
    let rev_artifact: String = row.try_get(12).map_err(decode_err)?;
    let first: i64 = row.try_get(13).map_err(decode_err)?;
    let last: i64 = row.try_get(14).map_err(decode_err)?;
    let created_at: String = row.try_get(15).map_err(decode_err)?;
    let scope: Value = row.try_get(16).map_err(decode_err)?;
    let parents: Vec<String> = row.try_get(17).map_err(decode_err)?;
    let rc_req_hash: String = row
        .try_get::<_, Option<String>>(18)
        .map_err(decode_err)?
        .ok_or_else(proof_err)?;
    let rc_actor: String = row
        .try_get::<_, Option<String>>(19)
        .map_err(decode_err)?
        .ok_or_else(proof_err)?;
    let rc_rev: String = row
        .try_get::<_, Option<String>>(20)
        .map_err(decode_err)?
        .ok_or_else(proof_err)?;

    let input = state.get("input").ok_or_else(proof_err)?;
    let pin = json!({
        "worldId": world.world_id,
        "revisionId": world.revision_id,
        "contentHash": world.content_hash,
    });
    let st_contract = state.get("contract").and_then(Value::as_str);
    let st_door_id = state.get("doorId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let st_epoch = state.get("epoch").and_then(Value::as_str).ok_or_else(proof_err)?;
    let st_actor = state.get("actor").and_then(Value::as_str).ok_or_else(proof_err)?;
    let st_rev = state.get("revisionId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let st_seq = state.get("sequence").and_then(Value::as_i64).ok_or_else(proof_err)?;
    let st_created = state.get("createdAt").and_then(Value::as_str).ok_or_else(proof_err)?;
    let timestamps_match = parse_iso8601_ms(&created_at).is_some()
        && parse_iso8601_ms(&created_at) == parse_iso8601_ms(st_created);

    if st_contract != Some("studio-acoustic-door-v1")
        || !input.get("world").is_some_and(|w| same_json(w, &pin))
        || st_door_id != expected_door_id
        || actor != st_actor
        || rc_actor != st_actor
        || revision_id != st_rev
        || rc_rev != st_rev
        || kind != "checkpoint"
        || device != ACOUSTIC_DOOR_DEVICE
        || parent != world.revision_id
        || parents.len() != 1
        || parents[0] != world.revision_id
        || rev_actor != st_actor
        || rev_device != ACOUSTIC_DOOR_DEVICE
        || rev_artifact != world.artifact_id
        || first != sequence
        || last != sequence
        || !same_json(&scope, &json!({ "projectId": world.project_id }))
        || !timestamps_match
        || sequence != st_seq
        || root_hash != canonical_sha256_pg(&state)
        || !same_json(&payload, input)
        || payload_hash != canonical_sha256_pg(input)
        || rc_req_hash != canonical_sha256_pg(&json!({ "workId": world.work_id, "input": input }))
    {
        return Err(proof_err());
    }
    let open = input.get("open").and_then(Value::as_bool).ok_or_else(proof_err)?;
    let allowed_arr = input
        .get("allowedUserIds")
        .and_then(Value::as_array)
        .ok_or_else(proof_err)?;
    let mut allowed_user_ids = Vec::with_capacity(allowed_arr.len());
    for item in allowed_arr {
        allowed_user_ids.push(item.as_str().ok_or_else(proof_err)?.to_string());
    }
    Ok(Some(VerifiedDoor {
        door_id: st_door_id.to_string(),
        epoch: st_epoch.to_string(),
        open,
        allowed_user_ids,
    }))
}

pub(super) async fn load_session_row_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    epoch: &str,
) -> Result<Option<SessionDbRow>, PgRwError> {
    let prefix_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}%");
    let artifact_id = world_artifact_id_for(work_id);
    let Some(row) = tx
        .query_opt(
            SELECT_SESSION_ROW_SQL,
            &[&work_id, &epoch, &prefix_like, &artifact_id],
        )
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    Ok(Some(SessionDbRow {
        resource_id: row.try_get(0).map_err(decode_err)?,
        lease_id: row.try_get(1).map_err(decode_err)?,
        owner_connection_id: row.try_get(3).map_err(decode_err)?,
        revision: row.try_get(4).map_err(decode_err)?,
        expires_at: row.try_get(5).map_err(decode_err)?,
        expires_at_ms: row.try_get(6).map_err(decode_err)?,
        live: row.try_get(7).map_err(decode_err)?,
        response: row.try_get(8).map_err(decode_err)?,
        request_hash: row.try_get(9).map_err(decode_err)?,
        receipt_actor: row.try_get(10).map_err(decode_err)?,
        result_revision_id: row.try_get(11).map_err(decode_err)?,
    }))
}

pub(super) fn parse_session_descriptor(raw: &Value) -> Result<SessionDescriptor, PgRwError> {
    let proof_err = || conflict("studio_acoustic_proof", "음향 세션 영수증을 검증하지 못했어요.");
    let obj = raw.as_object().ok_or_else(proof_err)?;
    if obj.get("contract").and_then(Value::as_str) != Some("studio-acoustic-session-v1") {
        return Err(proof_err());
    }
    let input = obj.get("input").cloned().ok_or_else(proof_err)?;
    let world: AcousticWorldPin =
        serde_json::from_value(input.get("world").cloned().ok_or_else(proof_err)?)
            .map_err(|_| proof_err())?;
    let binding: AcousticCoreBindingDto =
        serde_json::from_value(obj.get("binding").cloned().ok_or_else(proof_err)?)
            .map_err(|_| proof_err())?;
    let actor = obj.get("actor").and_then(Value::as_str).ok_or_else(proof_err)?;
    let sv = obj.get("sessionVersion").and_then(Value::as_i64).filter(|&v| v > 0).ok_or_else(proof_err)?;
    let session_epoch = obj.get("sessionEpoch").and_then(Value::as_str).ok_or_else(proof_err)?;
    let door_id = obj.get("doorId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let request_hash = obj.get("requestHash").and_then(Value::as_str).ok_or_else(proof_err)?;
    let zone_id = input.get("zoneId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let door_epoch = input.get("doorEpoch").and_then(Value::as_str).ok_or_else(proof_err)?;
    Ok(SessionDescriptor {
        actor: actor.to_string(),
        session_version: sv,
        world,
        zone_id: zone_id.to_string(),
        door_id: door_id.to_string(),
        door_epoch: door_epoch.to_string(),
        session_epoch: session_epoch.to_string(),
        binding,
        input,
        request_hash: request_hash.to_string(),
    })
}

pub(super) fn verify_row_descriptor(
    row: &SessionDbRow,
    expected_actor: &str,
    work_id: &str,
) -> Result<SessionDescriptor, PgRwError> {
    let proof_err = || conflict("studio_acoustic_proof", "음향 세션 영수증이 일치하지 않아요.");
    let response = row.response.as_ref().ok_or_else(proof_err)?;
    let desc = parse_session_descriptor(response)?;
    let receipt_actor = row.receipt_actor.as_deref().ok_or_else(proof_err)?;
    if desc.actor != expected_actor || receipt_actor != expected_actor {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let inp_conn = desc.input.get("connectionId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let inp_client = desc.input.get("clientInstanceId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let res_id = response.get("resourceId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let res_work = response.get("workId").and_then(Value::as_str).ok_or_else(proof_err)?;
    let expected_req_hash = canonical_sha256_pg(&json!({ "workId": work_id, "input": desc.input }));
    let expected_res_id = session_resource_id(expected_actor, inp_client);
    if res_work != work_id
        || res_id != row.resource_id
        || desc.session_epoch != row.lease_id
        || desc.binding.connection_id != row.owner_connection_id
        || row.request_hash.as_deref() != Some(desc.request_hash.as_str())
        || desc.request_hash != expected_req_hash
        || row.result_revision_id.as_deref() != Some(desc.world.revision_id.as_str())
        || desc.binding.connection_id != inp_conn
        || desc.binding.client_instance_id != inp_client
        || res_id != expected_res_id
    {
        return Err(proof_err());
    }
    Ok(desc)
}

pub(super) fn to_lease_dto(row: &SessionDbRow, desc: &SessionDescriptor) -> AcousticSessionLeaseDto {
    AcousticSessionLeaseDto {
        kind: "acoustic-session-lease-only".to_string(),
        world: desc.world.clone(),
        zone_id: desc.zone_id.clone(),
        door_id: desc.door_id.clone(),
        door_epoch: desc.door_epoch.clone(),
        session_epoch: desc.session_epoch.clone(),
        lease_revision: row.revision.clone(),
        expires_at: row.expires_at.clone(),
        binding: desc.binding.clone(),
    }
}
