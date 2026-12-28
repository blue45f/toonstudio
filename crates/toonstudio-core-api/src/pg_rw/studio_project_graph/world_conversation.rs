#![forbid(unsafe_code)]
//! `0064` 동의 기반 음향 대화(`conversations/propose|read|change|renew`) PG17 연산.

use std::collections::BTreeSet;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::world_acoustic::{
    world_artifact_id_for, STUDIO_ACOUSTIC_INVITATION_MS, STUDIO_ACOUSTIC_MAX_CONVERSATIONS,
};
use super::world_acoustic_proofs::{
    assert_acoustic_access_tx, lock_acoustic_work_tx, next_acoustic_clock_tx, AcousticParticipant,
};
use super::world_acoustic_sessions::load_acoustic_participant_tx;
pub use super::world_conversation_store::{
    ChangeConversationInput, ConversationContext, ConversationPrivateMember,
    ConversationSnapshot, ConversationSnapshotMember, ConversationState, ProposeConversationInput,
    RenewConversationInput,
};
use super::world_conversation_store::{
    append_conv_tx, assert_self_member, check_retry_tx, conv_prefix, is_blocked_tx, load_conv_tx,
    observe_tx, terminal_tx, to_snapshot, validate_conv_tx, COUNT_ACTIVE_CONVS_SQL,
    SELECT_ACTIVE_CONV_IDS_SQL, SELECT_NOW_MS_ISO_SQL, UPDATE_CONV_LOCK_SQL,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401, require_uuid_any,
    FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS,
};
use crate::crypto::format_iso8601_utc;
use crate::pg_rw::{PgRwError, PgRwPool};

async fn load_participants_for_propose_tx(
    tx: &Transaction<'_>,
    actor: &str,
    session_version: i64,
    work_id: &str,
    input: &ProposeConversationInput,
) -> Result<Vec<AcousticParticipant>, PgRwError> {
    let mut participants = Vec::with_capacity(input.member_session_epochs.len());
    for epoch in &input.member_session_epochs {
        participants.push(load_acoustic_participant_tx(tx, work_id, epoch).await?);
    }
    if !participants.iter().any(|m| {
        m.session_epoch == input.self_session_epoch
            && m.actor == actor
            && m.session_version == session_version
    }) {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let unique_actors: BTreeSet<&str> = participants.iter().map(|m| m.actor.as_str()).collect();
    if unique_actors.len() != participants.len() {
        return Err(conflict("studio_acoustic_binding", "중복 참가자는 허용되지 않아요."));
    }
    if let Some(expected) = &input.expected_members {
        if participants.iter().any(|m| {
            !expected
                .iter()
                .any(|(ep, cid)| ep == &m.session_epoch && cid == &m.binding.client_instance_id)
        }) {
            return Err(conflict("studio_acoustic_binding", "선택한 참가자 바인딩이 일치하지 않아요."));
        }
    }
    let first = &participants[0];
    if participants
        .iter()
        .any(|m| m.world != first.world || m.zone_id != first.zone_id || m.door_epoch != first.door_epoch)
    {
        return Err(conflict("studio_acoustic_closed", "같은 음향 룸 세션이 아니에요."));
    }
    let epochs: Vec<String> = participants.iter().map(|m| m.session_epoch.clone()).collect();
    let actors: Vec<String> = participants.iter().map(|m| m.actor.clone()).collect();
    if is_blocked_tx(tx, work_id, &epochs, &actors).await? {
        return Err(conflict("studio_acoustic_closed", "차단된 참가자 조합이에요."));
    }
    Ok(participants)
}

fn canonical_propose_input(input: &ProposeConversationInput) -> Value {
    let mut epochs = input.member_session_epochs.clone();
    epochs.sort();
    let mut map = serde_json::Map::new();
    map.insert("action".into(), json!("propose"));
    map.insert("conversationId".into(), json!(input.conversation_id));
    map.insert("selfSessionEpoch".into(), json!(input.self_session_epoch));
    map.insert("memberSessionEpochs".into(), json!(epochs));
    if let Some(expected) = &input.expected_members {
        let mut sorted = expected.clone();
        sorted.sort_by(|a, b| a.0.cmp(&b.0));
        let arr: Vec<Value> = sorted
            .into_iter()
            .map(|(ep, cid)| json!({ "sessionEpoch": ep, "clientInstanceId": cid }))
            .collect();
        map.insert("expectedMembers".into(), Value::Array(arr));
    }
    Value::Object(map)
}

pub fn prepare_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    input: ProposeConversationInput,
) -> Result<Vec<AcousticParticipant>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            load_participants_for_propose_tx(tx, &actor, session_version, &wid, &input).await
        })
    })
}

pub fn propose_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    input: ProposeConversationInput,
    idempotency_key: &str,
) -> Result<ConversationContext, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let key = idempotency_key.to_string();
    let canon_input = canonical_propose_input(&input);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            if check_retry_tx(tx, &actor, &wid, &canon_input, &key).await? {
                let state = load_conv_tx(tx, &wid, &input.conversation_id).await?
                    .ok_or_else(|| conflict("studio_acoustic_proof", "기존 대화 영수증을 확인할 수 없어요."))?;
                assert_self_member(&state, &actor, session_version, &input.self_session_epoch)?;
                let (cur, parts, obs) = validate_conv_tx(tx, &actor, &state).await?;
                return Ok(ConversationContext {
                    snapshot: to_snapshot(&cur, obs.as_ref()),
                    participants: parts,
                    replayed: true,
                    mutated: cur.revision_id != state.revision_id,
                });
            }
            if load_conv_tx(tx, &wid, &input.conversation_id).await?.is_some() {
                return Err(conflict("studio_acoustic_stale", "이미 존재하는 대화 ID예요."));
            }
            let participants = load_participants_for_propose_tx(tx, &actor, session_version, &wid, &input).await?;
            let conv_like = format!("{}%", conv_prefix());
            let count: i64 = tx.query_opt(COUNT_ACTIVE_CONVS_SQL, &[&wid, &conv_like]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_acoustic_proof", "활성 대화 수를 확인하지 못했어요."))?.try_get(0).map_err(decode_err)?;
            if count >= STUDIO_ACOUSTIC_MAX_CONVERSATIONS {
                return Err(conflict("studio_acoustic_limit", "동시 음향 대화 한도를 초과했어요."));
            }
            let inv_exp: String = tx.query_opt(SELECT_NOW_MS_ISO_SQL, &[&STUDIO_ACOUSTIC_INVITATION_MS]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_acoustic_proof", "초대 만료 시각을 계산하지 못했어요."))?.try_get(1).map_err(decode_err)?;
            let first = &participants[0];
            let draft = ConversationState {
                kind: "acoustic-conversation-consent".into(),
                contract: "studio-acoustic-conversation-v1".into(),
                work_id: wid.clone(),
                conversation_id: input.conversation_id.clone(),
                revision_id: String::new(),
                world: first.world.clone(),
                zone_id: first.zone_id.clone(),
                door_id: first.door_id.clone(),
                door_epoch: first.door_epoch.clone(),
                status: "pending".into(),
                reason: None,
                expires_at: inv_exp.clone(),
                invitation_expires_at: inv_exp,
                blocked_pair: None,
                members: participants.iter().map(|m| ConversationPrivateMember {
                    actor: m.actor.clone(),
                    session_version: m.session_version,
                    authority_fence: m.authority_fence.clone(),
                    session_epoch: m.session_epoch.clone(),
                    binding: m.binding.clone(),
                    accepted: m.session_epoch == input.self_session_epoch,
                }).collect(),
                sequence: 0,
                parent_revision_id: first.world.revision_id.clone(),
                changed_by: String::new(),
                changed_at: String::new(),
                input: Value::Null,
            };
            let state = append_conv_tx(tx, &wid, &actor, draft, canon_input, &key).await?;
            let obs = observe_tx(tx, &state).await?;
            Ok(ConversationContext {
                snapshot: to_snapshot(&state, obs.as_ref()),
                participants,
                replayed: false,
                mutated: true,
            })
        })
    })
}

pub fn current_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    conversation_id: &str,
    self_session_epoch: &str,
) -> Result<ConversationContext, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let cid = require_uuid_any(conversation_id)?;
    let self_ep = require_uuid_any(self_session_epoch)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            let state = load_conv_tx(tx, &wid, &cid).await?
                .ok_or_else(|| PgRwError::NotFound("studio_binding_not_found".to_string()))?;
            assert_self_member(&state, &actor, session_version, &self_ep)?;
            let (cur, parts, obs) = validate_conv_tx(tx, &actor, &state).await?;
            Ok(ConversationContext {
                snapshot: to_snapshot(&cur, obs.as_ref()),
                participants: parts,
                replayed: false,
                mutated: cur.revision_id != state.revision_id,
            })
        })
    })
}

pub fn change_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    input: ChangeConversationInput,
    idempotency_key: &str,
) -> Result<ConversationContext, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let key = idempotency_key.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let stored = load_conv_tx(tx, &wid, &input.conversation_id).await?
                .ok_or_else(|| PgRwError::NotFound("studio_binding_not_found".to_string()))?;
            assert_self_member(&stored, &actor, session_version, &input.self_session_epoch)?;
            let replay = check_retry_tx(tx, &actor, &wid, &input.raw_input, &key).await?;
            let (state, parts, obs) = validate_conv_tx(tx, &actor, &stored).await?;
            if replay {
                return Ok(ConversationContext {
                    snapshot: to_snapshot(&state, obs.as_ref()),
                    participants: parts,
                    replayed: true,
                    mutated: state.revision_id != stored.revision_id,
                });
            }
            if state.status == "revoked" {
                return Ok(ConversationContext {
                    snapshot: to_snapshot(&state, None),
                    participants: Vec::new(),
                    replayed: false,
                    mutated: state.revision_id != stored.revision_id,
                });
            }
            if state.revision_id != input.expected_revision_id {
                return Err(conflict("studio_acoustic_stale", "대화 상태가 이미 바뀌었어요."));
            }
            let closing = matches!(input.action.as_str(), "decline" | "cancel" | "leave" | "block");
            if !closing {
                let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            }
            let mut next = state.clone();
            next.parent_revision_id = state.revision_id.clone();
            if input.action == "accept" {
                if state.status != "pending" || state.members.iter().any(|m| m.session_epoch == input.self_session_epoch && m.accepted) {
                    return Err(conflict("studio_acoustic_stale", "이미 수락했거나 대기 중이 아닌 대화예요."));
                }
                for m in &mut next.members {
                    if m.session_epoch == input.self_session_epoch {
                        m.accepted = true;
                    }
                }
                if next.members.iter().all(|m| m.accepted) {
                    next.status = "active".to_string();
                }
            } else {
                if input.action == "block" {
                    let target = input.target_session_epoch.clone()
                        .filter(|te| next.members.iter().any(|m| &m.session_epoch == te))
                        .ok_or_else(|| conflict("studio_acoustic_binding", "차단 대상 멤버가 없어요."))?;
                    next.blocked_pair = Some((input.self_session_epoch.clone(), target));
                    next.reason = Some("blocked".to_string());
                } else {
                    next.reason = Some(match input.action.as_str() {
                        "decline" => "declined",
                        "cancel" => "cancelled",
                        _ => "left",
                    }.to_string());
                }
                next.status = "revoked".to_string();
            }
            if next.status == "active" {
                let aid = world_artifact_id_for(&wid);
                let conv_like = format!("{}%", conv_prefix());
                let active_rows = tx.query(SELECT_ACTIVE_CONV_IDS_SQL, &[&wid, &aid, &conv_like]).await.map_err(map_graph_pg_error)?;
                for row in active_rows {
                    let other_id: String = row.try_get(0).map_err(decode_err)?;
                    if other_id == state.conversation_id { continue; }
                    let other = load_conv_tx(tx, &wid, &other_id).await?
                        .ok_or_else(|| conflict("studio_acoustic_proof", "다른 활성 대화를 검증할 수 없어요."))?;
                    let overlaps = other.members.iter().any(|om| next.members.iter().any(|nm| nm.session_epoch == om.session_epoch));
                    if overlaps && validate_conv_tx(tx, &actor, &other).await?.0.status == "active" {
                        return Err(conflict("studio_acoustic_limit", "이미 다른 활성 음향 대화에 참여 중이에요."));
                    }
                }
                let min_ms = parts.iter().map(|p| p.expires_at_ms).min().unwrap_or(0);
                next.expires_at = format_iso8601_utc(u64::try_from(min_ms.max(0)).unwrap_or(0));
            }
            let saved = append_conv_tx(tx, &wid, &actor, next, input.raw_input, &key).await?;
            let (out_parts, out_obs) = if saved.status == "revoked" {
                (Vec::new(), None)
            } else {
                (parts, observe_tx(tx, &saved).await?)
            };
            Ok(ConversationContext {
                snapshot: to_snapshot(&saved, out_obs.as_ref()),
                participants: out_parts,
                replayed: false,
                mutated: true,
            })
        })
    })
}

pub fn renew_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    input: RenewConversationInput,
) -> Result<ConversationContext, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            let stored = load_conv_tx(tx, &wid, &input.conversation_id).await?
                .ok_or_else(|| PgRwError::NotFound("studio_binding_not_found".to_string()))?;
            assert_self_member(&stored, &actor, session_version, &input.self_session_epoch)?;
            let (cur, parts, obs) = validate_conv_tx(tx, &actor, &stored).await?;
            if cur.status == "revoked" {
                return Ok(ConversationContext {
                    snapshot: to_snapshot(&cur, None),
                    participants: Vec::new(),
                    replayed: false,
                    mutated: stored.revision_id != cur.revision_id,
                });
            }
            if cur.status != "active"
                || cur.revision_id != input.expected_revision_id
                || obs.as_ref().map(|o| o.revision.as_str()) != Some(input.expected_lease_revision.as_str())
            {
                return Err(conflict("studio_acoustic_stale", "대화 리스 버전이 바뀌었어요."));
            }
            let min_ms = parts.iter().map(|p| p.expires_at_ms).min().unwrap_or(0);
            let exp_iso = format_iso8601_utc(u64::try_from(min_ms.max(0)).unwrap_or(0));
            let resource_id = format!("{}{}", conv_prefix(), stored.conversation_id);
            let clk = next_acoustic_clock_tx(tx, &wid).await?;
            tx.execute(UPDATE_CONV_LOCK_SQL, &[&wid, &resource_id, &clk, &exp_iso]).await.map_err(map_graph_pg_error)?;
            let refreshed = observe_tx(tx, &cur).await?;
            Ok(ConversationContext {
                snapshot: to_snapshot(&cur, refreshed.as_ref()),
                participants: parts,
                replayed: false,
                mutated: false,
            })
        })
    })
}

pub fn invalidate_conversation(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    work_id: &str,
    conversation_id: &str,
    self_session_epoch: &str,
    reason: &str,
) -> Result<ConversationContext, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let cid = require_uuid_any(conversation_id)?;
    let self_ep = require_uuid_any(self_session_epoch)?;
    let reason_owned = reason.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let state = load_conv_tx(tx, &wid, &cid).await?
                .ok_or_else(|| PgRwError::NotFound("studio_binding_not_found".to_string()))?;
            assert_self_member(&state, &actor, session_version, &self_ep)?;
            let next = terminal_tx(tx, &actor, &state, &reason_owned).await?;
            Ok(ConversationContext {
                snapshot: to_snapshot(&next, None),
                participants: Vec::new(),
                replayed: false,
                mutated: next.revision_id != state.revision_id,
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::world_conversation_store::{
        DELETE_CONV_LOCK_SQL, INSERT_CONV_LOCK_SQL, SELECT_BLOCKED_CONV_IDS_SQL,
        SELECT_CONV_LOCK_SQL, SELECT_CONV_PROOF_SQL, SELECT_RECEIPT_PROOF_SQL,
    };
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_conversation_sql_hygiene() {
        for (sql, n) in [
            (SELECT_CONV_PROOF_SQL, 3),
            (SELECT_BLOCKED_CONV_IDS_SQL, 3),
            (SELECT_CONV_LOCK_SQL, 4),
            (SELECT_RECEIPT_PROOF_SQL, 4),
            (SELECT_NOW_MS_ISO_SQL, 1),
            (COUNT_ACTIVE_CONVS_SQL, 2),
            (SELECT_ACTIVE_CONV_IDS_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (DELETE_CONV_LOCK_SQL, 2),
            (INSERT_CONV_LOCK_SQL, 7),
            (UPDATE_CONV_LOCK_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }
}
