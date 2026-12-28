#![forbid(unsafe_code)]
//! `0064` 동의 기반 음향 대화(`conversations/propose|read|change|renew`) PG17 저장소.
//!
//! - `studio-world-conversation.repository.ts`의 잠금, 영수증 해시 체인, 차단쌍, 만료·무효화 계약을 일치시킨다.
//! - 실시간 소켓 검증(`RealtimeHub::verify_acoustic_binding`)과 무효화 힌트는 트랜잭션 바깥에서만 실행한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::world_acoustic::{
    world_artifact_id_for, ACOUSTIC_CONVERSATION_DEVICE, INSERT_WORLD_OP_SQL,
    INSERT_WORLD_RECEIPT_SQL, INSERT_WORLD_REVISION_SQL, INSERT_WORLD_REV_PARENT_SQL,
    LOCK_WORLD_ARTIFACT_SQL, SELECT_NEXT_OP_SEQ_SQL, SELECT_WORLD_RECEIPT_SQL,
    STUDIO_ACOUSTIC_INVITATION_MS, STUDIO_ACOUSTIC_RESOURCE_PREFIX, WORLD_CONVERSATION_COMMAND,
};
use super::world_acoustic_proofs::{
    next_acoustic_clock_tx, same_json, AcousticCoreBindingDto, AcousticParticipant,
    AcousticWorldPin,
};
use super::world_acoustic_sessions::load_acoustic_participant_tx;
use super::{conflict, decode_err, map_graph_pg_error, FORBIDDEN_MSG};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::PgRwError;

pub(super) const SELECT_CONV_PROOF_SQL: &str = r#"SELECT o.operation->'state', o.operation->'payload', o."payloadHash"::text, o."actorUserId"::text, o."deviceId"::text, o.sequence::bigint, o."resultRevisionId"::text, o."baseRevisionId"::text, o.scope, a."projectId"::text, rc.response, rc."requestHash"::text, rc."actorUserId"::text, rc."resultRevisionId"::text, r."rootGraphHash"::text, r.kind::text, r."createdBy"::text, r."deviceId"::text, r."operationFirst"::bigint, r."operationLast"::bigint, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), ARRAY(SELECT "parentRevisionId"::text FROM studio_revision_parent WHERE "revisionId" = r.id ORDER BY ordinal) FROM studio_operation o JOIN studio_artifact a ON a.id = o."artifactId" JOIN studio_revision r ON r.id = o."resultRevisionId" AND r."artifactId" = a.id LEFT JOIN studio_mutation_receipt rc ON rc."artifactId" = a.id AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'receiptKey' WHERE a.id = $1::text AND o."commandType" = $2::text AND o.operation->'state'->>'conversationId' = $3::text ORDER BY o.sequence DESC LIMIT 1"#;
pub(super) const SELECT_BLOCKED_CONV_IDS_SQL: &str = r#"SELECT DISTINCT operation->'state'->>'conversationId' FROM studio_operation WHERE "artifactId" = $1::text AND "commandType" = $2::text AND operation->'state'->>'reason' = 'blocked' AND operation->'state'->'blockedPair'->>0 = ANY($3::text[])"#;
pub(super) const SELECT_CONV_LOCK_SQL: &str = r#"SELECT (lease."expiresAt" > statement_timestamp()), to_char((lease."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (EXTRACT(EPOCH FROM lease."expiresAt") * 1000)::bigint, lease.revision::text, lease."acquisitionId"::text FROM creator_work_live_lock lease WHERE lease."workId" = $1::text AND lease."resourceId" = $2::text AND lease."leaseId" = $3::text AND lease."ownerConnectionId" = $4::text LIMIT 1"#;
pub(super) const SELECT_RECEIPT_PROOF_SQL: &str = r#"SELECT 1 FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text AND "resultRevisionId" = $4::text LIMIT 1"#;
pub(super) const SELECT_NOW_MS_ISO_SQL: &str = r#"SELECT to_char((statement_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(((statement_timestamp() + ($1::bigint::double precision * interval '1 millisecond')) AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub(super) const COUNT_ACTIVE_CONVS_SQL: &str = r#"SELECT count(*)::bigint FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" LIKE $2::text AND "expiresAt" > statement_timestamp()"#;
pub(super) const SELECT_ACTIVE_CONV_IDS_SQL: &str = r#"SELECT rc.response->>'conversationId' FROM creator_work_live_lock lease JOIN studio_mutation_receipt rc ON rc."artifactId" = $2::text AND rc."idempotencyKeyHash" = lease."acquisitionId" AND rc.response->>'workId' = lease."workId" AND rc.response->>'conversationId' = lease."leaseId" WHERE lease."workId" = $1::text AND lease."resourceId" LIKE $3::text AND lease."expiresAt" > statement_timestamp() AND rc.response->>'status' = 'active'"#;
pub(super) const DELETE_CONV_LOCK_SQL: &str =
    r#"DELETE FROM creator_work_live_lock WHERE "workId" = $1::text AND "resourceId" = $2::text"#;
pub(super) const INSERT_CONV_LOCK_SQL: &str = r#"INSERT INTO creator_work_live_lock ("workId", "resourceId", "leaseId", "acquisitionId", "ownerConnectionId", "ownerName", revision, "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'Acoustic conversation', $6::bigint, $7::text::timestamptz)"#;
pub(super) const UPDATE_CONV_LOCK_SQL: &str = r#"UPDATE creator_work_live_lock SET revision = $3::bigint, "expiresAt" = $4::text::timestamptz, "updatedAt" = statement_timestamp() WHERE "workId" = $1::text AND "resourceId" = $2::text"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationPrivateMember {
    pub actor: String,
    pub session_version: i64,
    pub authority_fence: String,
    pub session_epoch: String,
    pub binding: AcousticCoreBindingDto,
    pub accepted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationState {
    pub kind: String,
    pub contract: String,
    pub work_id: String,
    pub conversation_id: String,
    pub revision_id: String,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_id: String,
    pub door_epoch: String,
    pub status: String,
    pub reason: Option<String>,
    pub expires_at: String,
    pub invitation_expires_at: String,
    pub blocked_pair: Option<(String, String)>,
    pub members: Vec<ConversationPrivateMember>,
    pub sequence: i64,
    pub parent_revision_id: String,
    pub changed_by: String,
    pub changed_at: String,
    pub input: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationSnapshotMember {
    pub session_epoch: String,
    pub binding: AcousticCoreBindingDto,
    pub accepted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationSnapshot {
    pub kind: String,
    pub conversation_id: String,
    pub revision_id: String,
    pub world: AcousticWorldPin,
    pub zone_id: String,
    pub door_id: String,
    pub door_epoch: String,
    pub status: String,
    pub members: Vec<ConversationSnapshotMember>,
    pub expires_at: String,
    pub reason: Option<String>,
    pub lease_revision: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ConversationContext {
    pub snapshot: ConversationSnapshot,
    pub participants: Vec<AcousticParticipant>,
    pub replayed: bool,
    pub mutated: bool,
}

#[derive(Debug, Clone)]
pub(super) struct ConvObservation {
    pub live: bool,
    pub expires_at: String,
    pub expires_at_ms: i64,
    pub revision: String,
    pub acquisition_id: String,
}

#[derive(Debug, Clone)]
pub struct ProposeConversationInput {
    pub conversation_id: String,
    pub self_session_epoch: String,
    pub member_session_epochs: Vec<String>,
    pub expected_members: Option<Vec<(String, String)>>,
}

#[derive(Debug, Clone)]
pub struct ChangeConversationInput {
    pub conversation_id: String,
    pub self_session_epoch: String,
    pub expected_revision_id: String,
    pub action: String,
    pub target_session_epoch: Option<String>,
    pub raw_input: Value,
}

#[derive(Debug, Clone)]
pub struct RenewConversationInput {
    pub conversation_id: String,
    pub self_session_epoch: String,
    pub expected_revision_id: String,
    pub expected_lease_revision: String,
}

pub(super) fn conv_prefix() -> String {
    format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}conversation:")
}

fn conv_receipt_key(key: &str) -> String {
    canonical_sha256_pg(&json!({ "phase": "acoustic-conversation", "key": key }))
}

pub(super) fn to_snapshot(state: &ConversationState, obs: Option<&ConvObservation>) -> ConversationSnapshot {
    ConversationSnapshot {
        kind: state.kind.clone(),
        conversation_id: state.conversation_id.clone(),
        revision_id: state.revision_id.clone(),
        world: state.world.clone(),
        zone_id: state.zone_id.clone(),
        door_id: state.door_id.clone(),
        door_epoch: state.door_epoch.clone(),
        status: state.status.clone(),
        members: state
            .members
            .iter()
            .map(|m| ConversationSnapshotMember {
                session_epoch: m.session_epoch.clone(),
                binding: m.binding.clone(),
                accepted: m.accepted,
            })
            .collect(),
        expires_at: obs.map_or_else(|| state.expires_at.clone(), |o| o.expires_at.clone()),
        reason: state.reason.clone(),
        lease_revision: obs.map(|o| o.revision.clone()),
    }
}

pub(super) fn assert_self_member(
    state: &ConversationState,
    actor: &str,
    session_version: i64,
    self_epoch: &str,
) -> Result<(), PgRwError> {
    let ok = state.members.iter().any(|m| {
        m.session_epoch == self_epoch && m.actor == actor && m.session_version == session_version
    });
    if !ok {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(())
}

pub(super) async fn load_conv_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    conversation_id: &str,
) -> Result<Option<ConversationState>, PgRwError> {
    let aid = world_artifact_id_for(work_id);
    let Some(row) = tx
        .query_opt(SELECT_CONV_PROOF_SQL, &[&aid, &WORLD_CONVERSATION_COMMAND, &conversation_id])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let proof_err = || conflict("studio_acoustic_proof", "대화 기록 무결성 증명이 일치하지 않아요.");
    let state_val: Value = row.try_get(0).map_err(decode_err)?;
    let payload: Value = row.try_get(1).map_err(decode_err)?;
    let payload_hash: String = row.try_get(2).map_err(decode_err)?;
    let actor: String = row.try_get(3).map_err(decode_err)?;
    let device: String = row.try_get(4).map_err(decode_err)?;
    let sequence: i64 = row.try_get(5).map_err(decode_err)?;
    let rev_id: String = row.try_get(6).map_err(decode_err)?;
    let parent: String = row.try_get(7).map_err(decode_err)?;
    let scope: Value = row.try_get(8).map_err(decode_err)?;
    let project_id: String = row.try_get(9).map_err(decode_err)?;
    let rc_response: Value = row.try_get::<_, Option<Value>>(10).map_err(decode_err)?.ok_or_else(proof_err)?;
    let rc_req_hash: String = row.try_get::<_, Option<String>>(11).map_err(decode_err)?.ok_or_else(proof_err)?;
    let rc_actor: String = row.try_get::<_, Option<String>>(12).map_err(decode_err)?.ok_or_else(proof_err)?;
    let rc_rev: String = row.try_get::<_, Option<String>>(13).map_err(decode_err)?.ok_or_else(proof_err)?;
    let root_hash: String = row.try_get(14).map_err(decode_err)?;
    let kind: String = row.try_get(15).map_err(decode_err)?;
    let rev_actor: String = row.try_get(16).map_err(decode_err)?;
    let rev_device: String = row.try_get(17).map_err(decode_err)?;
    let first: i64 = row.try_get(18).map_err(decode_err)?;
    let last: i64 = row.try_get(19).map_err(decode_err)?;
    let created_at: String = row.try_get(20).map_err(decode_err)?;
    let parents: Vec<String> = row.try_get(21).map_err(decode_err)?;

    let state: ConversationState = serde_json::from_value(state_val.clone()).map_err(|_| proof_err())?;
    let ts_ok = parse_iso8601_ms(&created_at).is_some()
        && parse_iso8601_ms(&created_at) == parse_iso8601_ms(&state.changed_at);
    if state.contract != "studio-acoustic-conversation-v1"
        || state.work_id != work_id
        || state.conversation_id != conversation_id
        || state.revision_id != rev_id
        || state.parent_revision_id != parent
        || parents.len() != 1
        || parents[0] != parent
        || state.changed_by != actor
        || rc_actor != actor
        || rev_actor != actor
        || rc_rev != rev_id
        || kind != "checkpoint"
        || device != ACOUSTIC_CONVERSATION_DEVICE
        || rev_device != ACOUSTIC_CONVERSATION_DEVICE
        || state.sequence != sequence
        || first != sequence
        || last != sequence
        || !ts_ok
        || root_hash != canonical_sha256_pg(&state_val)
        || !same_json(&rc_response, &state_val)
        || !same_json(&payload, &state.input)
        || payload_hash != canonical_sha256_pg(&state.input)
        || rc_req_hash != canonical_sha256_pg(&json!({ "workId": work_id, "input": state.input }))
        || !same_json(&scope, &json!({ "projectId": project_id }))
    {
        return Err(proof_err());
    }
    Ok(Some(state))
}

pub(super) async fn append_conv_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    actor: &str,
    mut state: ConversationState,
    input: Value,
    key: &str,
) -> Result<ConversationState, PgRwError> {
    let aid = world_artifact_id_for(work_id);
    let receipt_key = conv_receipt_key(key);
    let project_id: String = tx
        .query_opt(LOCK_WORLD_ARTIFACT_SQL, &[&aid])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("아티팩트를 찾을 수 없어요.".to_string()))?
        .try_get(0)
        .map_err(decode_err)?;
    let seq: i64 = tx
        .query_opt(SELECT_NEXT_OP_SEQ_SQL, &[&aid])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("studio_acoustic_proof", "대화 순번을 계산하지 못했어요."))?
        .try_get(0)
        .map_err(decode_err)?;
    let now_iso: String = tx
        .query_opt(SELECT_NOW_MS_ISO_SQL, &[&STUDIO_ACOUSTIC_INVITATION_MS])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| conflict("studio_acoustic_proof", "서버 시각을 읽지 못했어요."))?
        .try_get(0)
        .map_err(decode_err)?;
    state.revision_id = format!("acoustic-conversation-{}", random_uuid_v4());
    state.sequence = seq;
    state.changed_by = actor.to_string();
    state.changed_at = now_iso.clone();
    state.input = input.clone();
    let state_val = serde_json::to_value(&state)
        .map_err(|_| conflict("studio_acoustic_proof", "대화 상태 직렬화에 실패했어요."))?;
    let root_hash = canonical_sha256_pg(&state_val);
    let payload_hash = canonical_sha256_pg(&input);
    let req_hash = canonical_sha256_pg(&json!({ "workId": work_id, "input": input }));
    let scope = json!({ "projectId": project_id });
    let op_doc = json!({ "payload": input, "state": state_val, "receiptKey": receipt_key });
    let some_seq = Some(seq);
    let cmd_id = random_uuid_v4();
    tx.execute(INSERT_WORLD_REVISION_SQL, &[&state.revision_id, &aid, &root_hash, &some_seq, &some_seq, &actor, &ACOUSTIC_CONVERSATION_DEVICE, &now_iso]).await.map_err(map_graph_pg_error)?;
    tx.execute(INSERT_WORLD_REV_PARENT_SQL, &[&state.revision_id, &state.parent_revision_id]).await.map_err(map_graph_pg_error)?;
    tx.execute(INSERT_WORLD_OP_SQL, &[&aid, &seq, &cmd_id, &state.parent_revision_id, &state.revision_id, &actor, &ACOUSTIC_CONVERSATION_DEVICE, &WORLD_CONVERSATION_COMMAND, &scope, &payload_hash, &op_doc, &now_iso]).await.map_err(map_graph_pg_error)?;
    tx.execute(INSERT_WORLD_RECEIPT_SQL, &[&aid, &actor, &receipt_key, &req_hash, &state.revision_id, &state_val]).await.map_err(map_graph_pg_error)?;
    let resource_id = format!("{}{}", conv_prefix(), state.conversation_id);
    tx.execute(DELETE_CONV_LOCK_SQL, &[&work_id, &resource_id]).await.map_err(map_graph_pg_error)?;
    let clk = next_acoustic_clock_tx(tx, work_id).await?;
    if state.status != "revoked" {
        let owner_conn = state.members[0].binding.connection_id.as_str();
        tx.execute(INSERT_CONV_LOCK_SQL, &[&work_id, &resource_id, &state.conversation_id, &receipt_key, &owner_conn, &clk, &state.expires_at]).await.map_err(map_graph_pg_error)?;
    }
    Ok(state)
}

pub(super) async fn check_retry_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    input: &Value,
    key: &str,
) -> Result<bool, PgRwError> {
    let aid = world_artifact_id_for(work_id);
    let receipt_key = conv_receipt_key(key);
    let Some(row) = tx
        .query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &receipt_key])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(false);
    };
    let stored_hash: String = row.try_get(0).map_err(decode_err)?;
    if stored_hash != canonical_sha256_pg(&json!({ "workId": work_id, "input": input })) {
        return Err(conflict(
            "studio_idempotency_conflict",
            "같은 요청 ID가 다른 내용으로 이미 처리됐어요.",
        ));
    }
    Ok(true)
}

pub(super) async fn observe_tx(
    tx: &Transaction<'_>,
    state: &ConversationState,
) -> Result<Option<ConvObservation>, PgRwError> {
    let resource_id = format!("{}{}", conv_prefix(), state.conversation_id);
    let owner_conn = state.members[0].binding.connection_id.as_str();
    let Some(row) = tx
        .query_opt(
            SELECT_CONV_LOCK_SQL,
            &[&state.work_id, &resource_id, &state.conversation_id, &owner_conn],
        )
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    Ok(Some(ConvObservation {
        live: row.try_get(0).map_err(decode_err)?,
        expires_at: row.try_get(1).map_err(decode_err)?,
        expires_at_ms: row.try_get(2).map_err(decode_err)?,
        revision: row.try_get(3).map_err(decode_err)?,
        acquisition_id: row.try_get(4).map_err(decode_err)?,
    }))
}

pub(super) async fn is_blocked_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    member_epochs: &[String],
    member_actors: &[String],
) -> Result<bool, PgRwError> {
    let aid = world_artifact_id_for(work_id);
    let rows = tx
        .query(
            SELECT_BLOCKED_CONV_IDS_SQL,
            &[&aid, &WORLD_CONVERSATION_COMMAND, &member_epochs],
        )
        .await
        .map_err(map_graph_pg_error)?;
    for row in rows {
        let conv_id: String = row.try_get(0).map_err(decode_err)?;
        let Some(state) = load_conv_tx(tx, work_id, &conv_id).await? else {
            return Err(conflict("studio_acoustic_proof", "차단 기록을 검증할 수 없어요."));
        };
        let (Some(reason), Some((blocker, target_ep))) = (state.reason.as_deref(), state.blocked_pair.as_ref()) else {
            return Err(conflict("studio_acoustic_proof", "차단 쌍 형식이 올바르지 않아요."));
        };
        if reason != "blocked" {
            return Err(conflict("studio_acoustic_proof", "차단 사유가 일치하지 않아요."));
        }
        let target = state
            .members
            .iter()
            .find(|m| m.session_epoch == *target_ep)
            .ok_or_else(|| conflict("studio_acoustic_proof", "차단 대상 멤버를 확인할 수 없어요."))?;
        if member_epochs.contains(blocker) && member_actors.iter().any(|a| a == &target.actor) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) async fn terminal_tx(
    tx: &Transaction<'_>,
    actor: &str,
    state: &ConversationState,
    reason: &str,
) -> Result<ConversationState, PgRwError> {
    if state.status == "revoked" {
        return Ok(state.clone());
    }
    let mut next = state.clone();
    next.parent_revision_id = state.revision_id.clone();
    next.status = "revoked".to_string();
    next.reason = Some(reason.to_string());
    let input = json!({
        "action": "invalidate",
        "conversationId": state.conversation_id,
        "previousRevisionId": state.revision_id,
        "reason": reason,
        "world": state.world,
        "zoneId": state.zone_id,
    });
    let key = format!("invalidate:{}:{}:{reason}", state.conversation_id, state.revision_id);
    append_conv_tx(tx, &state.work_id, actor, next, input, &key).await
}

fn is_authority_loss_err(err: &PgRwError) -> bool {
    match err {
        PgRwError::Forbidden(_) | PgRwError::NotFound(_) => true,
        PgRwError::Conflict { code: Some(c), .. } => matches!(
            c.as_str(),
            "studio_acoustic_stale"
                | "studio_acoustic_closed"
                | "studio_acoustic_session"
                | "studio_acoustic_binding"
                | "studio_acoustic_limit"
        ),
        _ => false,
    }
}

pub(super) async fn validate_conv_tx(
    tx: &Transaction<'_>,
    actor: &str,
    state: &ConversationState,
) -> Result<(ConversationState, Vec<AcousticParticipant>, Option<ConvObservation>), PgRwError> {
    if state.status == "revoked" {
        return Ok((state.clone(), Vec::new(), None));
    }
    let Some(mut obs) = observe_tx(tx, state).await?.filter(|o| o.live) else {
        return Ok((terminal_tx(tx, actor, state, "expired").await?, Vec::new(), None));
    };
    let aid = world_artifact_id_for(&state.work_id);
    let proof = tx
        .query_opt(
            SELECT_RECEIPT_PROOF_SQL,
            &[&aid, &state.changed_by, &obs.acquisition_id, &state.revision_id],
        )
        .await
        .map_err(map_graph_pg_error)?;
    if proof.is_none() {
        return Err(conflict("studio_acoustic_proof", "대화 리스 영수증을 확인할 수 없어요."));
    }
    let mut participants = Vec::with_capacity(state.members.len());
    let mut epochs = Vec::with_capacity(state.members.len());
    let mut actors = Vec::with_capacity(state.members.len());
    for member in &state.members {
        match load_acoustic_participant_tx(tx, &state.work_id, &member.session_epoch).await {
            Ok(cur) => {
                if cur.actor != member.actor
                    || cur.session_version != member.session_version
                    || cur.authority_fence != member.authority_fence
                    || cur.binding != member.binding
                    || cur.world != state.world
                    || cur.zone_id != state.zone_id
                    || cur.door_epoch != state.door_epoch
                {
                    return Ok((terminal_tx(tx, actor, state, "authority_lost").await?, Vec::new(), None));
                }
                epochs.push(member.session_epoch.clone());
                actors.push(member.actor.clone());
                participants.push(cur);
            }
            Err(err) if is_authority_loss_err(&err) => {
                return Ok((terminal_tx(tx, actor, state, "authority_lost").await?, Vec::new(), None));
            }
            Err(err) => return Err(err),
        }
    }
    if is_blocked_tx(tx, &state.work_id, &epochs, &actors).await? {
        return Ok((terminal_tx(tx, actor, state, "blocked").await?, Vec::new(), None));
    }
    if state.status == "pending"
        && parse_iso8601_ms(&obs.expires_at) != parse_iso8601_ms(&state.invitation_expires_at)
    {
        return Err(conflict("studio_acoustic_proof", "대화 초대 만료 시각이 일치하지 않아요."));
    }
    if state.status == "active" {
        let min_ms = participants
            .iter()
            .map(|p| p.expires_at_ms)
            .fold(obs.expires_at_ms, i64::min);
        obs.expires_at_ms = min_ms;
        obs.expires_at = format_iso8601_utc(u64::try_from(min_ms.max(0)).unwrap_or(0));
    }
    Ok((state.clone(), participants, Some(obs)))
}
