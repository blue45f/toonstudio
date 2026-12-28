#![forbid(unsafe_code)]
//! `0064` 어쿠스틱 세션 열기·복구·조회·갱신·회수 및 참가자 검증 PG17 저장소.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::world_acoustic::{
    world_artifact_id_for, INSERT_WORLD_RECEIPT_SQL, SELECT_WORLD_RECEIPT_SQL,
    STUDIO_ACOUSTIC_MAX_SESSIONS, STUDIO_ACOUSTIC_RESOURCE_PREFIX, STUDIO_ACOUSTIC_SESSION_MS,
};
pub use super::world_acoustic_proofs::{
    AcousticCoreBindingDto, AcousticParticipant, AcousticSessionLeaseDto, AcousticSessionOpenInput,
    AcousticWorldPin,
};
use super::world_acoustic_proofs::{
    assert_acoustic_access_tx, compute_authority_fence, load_session_row_tx, load_verified_door_tx,
    load_verified_world_tx, lock_acoustic_work_tx, next_acoustic_clock_tx, parse_session_descriptor,
    same_json, session_open_input_json, session_resource_id, to_lease_dto, verify_row_descriptor,
    COUNT_OTHER_SESSIONS_SQL, DELETE_SESSION_BY_RESOURCE_SQL, DELETE_SESSION_EXACT_SQL,
    INSERT_SESSION_LEASE_SQL, RENEW_SESSION_LEASE_SQL, SELECT_EXISTING_SESSION_LEASE_SQL,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_sha256_hex, require_user_401,
    require_uuid_any, INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

pub(super) async fn load_acoustic_participant_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    epoch: &str,
) -> Result<AcousticParticipant, PgRwError> {
    let row = load_session_row_tx(tx, work_id, epoch)
        .await?
        .filter(|r| r.live)
        .ok_or_else(|| conflict("studio_acoustic_stale", "활성 음향 세션을 찾을 수 없어요."))?;
    let receipt_actor = row
        .receipt_actor
        .clone()
        .ok_or_else(|| conflict("studio_acoustic_proof", "세션 영수증 소유자를 확인할 수 없어요."))?;
    let desc = verify_row_descriptor(&row, &receipt_actor, work_id)?;
    let exp_u64 = u64::try_from(row.expires_at_ms.max(0)).unwrap_or(0);
    let access =
        assert_acoustic_access_tx(tx, &desc.actor, desc.session_version, exp_u64, work_id).await?;
    let world = load_verified_world_tx(tx, work_id, Some(&desc.world)).await?;
    let door = load_verified_door_tx(tx, &world, &desc.zone_id)
        .await?
        .filter(|d| {
            d.open
                && d.epoch == desc.door_epoch
                && d.allowed_user_ids.iter().any(|u| u == &desc.actor)
        })
        .ok_or_else(|| conflict("studio_acoustic_closed", "음향 룸 문이 닫혀 있어요."))?;
    let authority_fence = compute_authority_fence(&desc.actor, &access);
    Ok(AcousticParticipant {
        actor: desc.actor,
        session_version: desc.session_version,
        authority_fence,
        session_epoch: epoch.to_string(),
        binding: desc.binding,
        world: desc.world,
        zone_id: desc.zone_id,
        door_id: door.door_id,
        door_epoch: desc.door_epoch,
        expires_at: row.expires_at,
        expires_at_ms: row.expires_at_ms,
    })
}

pub fn open_acoustic_session(
    pool: &PgRwPool,
    actor_id: &str,
    input: AcousticSessionOpenInput,
) -> Result<AcousticSessionLeaseDto, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let zone_id = require_id(&input.zone_id, MAX_IDENTIFIER_CHARS)?;
    let door_epoch = require_uuid_any(&input.door_epoch)?;
    let conn_id = require_id(&input.connection_id, 128)?;
    let client_id = require_id(&input.client_instance_id, 80)?;
    let exp_ep = input.expected_session_epoch.as_deref().map(require_uuid_any).transpose()?;
    let session_epoch = require_uuid_any(&input.session_epoch)?;
    let key_hash = require_sha256_hex(&input.receipt_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    if input.session_version <= 0 || parse_iso8601_ms(&input.joined_at).is_none() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let exp_iso = format_iso8601_utc(input.expires_at_ms);
    let binding = AcousticCoreBindingDto {
        connection_id: conn_id.clone(),
        client_instance_id: client_id.clone(),
        joined_at: input.joined_at,
    };
    let input_json = session_open_input_json(
        &input.world,
        &zone_id,
        &input.door_epoch,
        &conn_id,
        &client_id,
        input.expected_session_epoch.as_deref(),
    );
    let aid = world_artifact_id_for(&wid);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, input.session_version, input.expires_at_ms, &wid).await?;
            let world = load_verified_world_tx(tx, &wid, Some(&input.world)).await?;
            let door = load_verified_door_tx(tx, &world, &zone_id)
                .await?
                .filter(|d| d.open && d.epoch == door_epoch && d.allowed_user_ids.iter().any(|u| u == &actor))
                .ok_or_else(|| conflict("studio_acoustic_closed", "음향 룸 문이 닫혀 있어요."))?;
            if let Some(prev) = tx.query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요."));
                }
                let stored = parse_session_descriptor(&prev.try_get::<_, Value>(2).map_err(decode_err)?)?;
                let row = load_session_row_tx(tx, &wid, &stored.session_epoch).await?.filter(|r| r.live)
                    .ok_or_else(|| conflict("studio_acoustic_stale", "기존 세션이 만료됐어요."))?;
                if stored.binding != binding || stored.session_version != input.session_version {
                    return Err(conflict("studio_acoustic_stale", "세션 바인딩이 변경됐어요."));
                }
                let verified = verify_row_descriptor(&row, &actor, &wid)?;
                return Ok(to_lease_dto(&row, &verified));
            }
            let resource_id = session_resource_id(&actor, &client_id);
            let existing: Option<String> = tx.query_opt(SELECT_EXISTING_SESSION_LEASE_SQL, &[&wid, &resource_id]).await.map_err(map_graph_pg_error)?
                .map(|r| r.try_get(0).map_err(decode_err)).transpose()?;
            if existing != exp_ep {
                return Err(conflict("studio_acoustic_stale", "음향 세션 상태가 이미 바뀌었어요."));
            }
            let session_like = format!("{STUDIO_ACOUSTIC_RESOURCE_PREFIX}session:%");
            let count: i64 = tx.query_opt(COUNT_OTHER_SESSIONS_SQL, &[&wid, &session_like, &resource_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_acoustic_proof", "세션 수를 확인하지 못했어요."))?.try_get(0).map_err(decode_err)?;
            if count >= STUDIO_ACOUSTIC_MAX_SESSIONS {
                return Err(conflict("studio_acoustic_limit", "동시 음향 세션 한도를 초과했어요."));
            }
            let stored = json!({
                "contract": "studio-acoustic-session-v1",
                "input": input_json,
                "actor": actor,
                "sessionVersion": input.session_version,
                "binding": binding,
                "sessionEpoch": session_epoch,
                "resourceId": resource_id,
                "doorId": door.door_id,
                "workId": wid,
                "requestHash": req_hash,
            });
            tx.execute(INSERT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &world.revision_id, &stored]).await.map_err(map_graph_pg_error)?;
            tx.execute(DELETE_SESSION_BY_RESOURCE_SQL, &[&wid, &resource_id]).await.map_err(map_graph_pg_error)?;
            let rev = next_acoustic_clock_tx(tx, &wid).await?;
            tx.execute(INSERT_SESSION_LEASE_SQL, &[&wid, &resource_id, &session_epoch, &key_hash, &conn_id, &rev, &STUDIO_ACOUSTIC_SESSION_MS, &exp_iso]).await.map_err(map_graph_pg_error)?;
            let row = load_session_row_tx(tx, &wid, &session_epoch).await?
                .ok_or_else(|| conflict("studio_acoustic_proof", "저장된 음향 세션을 읽지 못했어요."))?;
            let desc = verify_row_descriptor(&row, &actor, &wid)?;
            Ok(to_lease_dto(&row, &desc))
        })
    })
}

pub struct ReadOpenIntentInput {
    pub actor_id: String,
    pub session_version: i64,
    pub expires_at_ms: u64,
    pub work_id: String,
    pub world_pin: AcousticWorldPin,
    pub zone_id: String,
    pub door_epoch: String,
    pub input_json: Value,
    pub receipt_key_hash: String,
    pub request_hash: String,
}

pub fn read_open_intent_session(
    pool: &PgRwPool,
    input: ReadOpenIntentInput,
) -> Result<Option<AcousticSessionLeaseDto>, PgRwError> {
    let actor = require_user_401(&input.actor_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let zid = require_id(&input.zone_id, MAX_IDENTIFIER_CHARS)?;
    let dep = require_uuid_any(&input.door_epoch)?;
    let key_hash = require_sha256_hex(&input.receipt_key_hash)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    let session_version = input.session_version;
    let expires_at_ms = input.expires_at_ms;
    let world_pin = input.world_pin;
    let input_json = input.input_json;
    let aid = world_artifact_id_for(&wid);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            let world = load_verified_world_tx(tx, &wid, Some(&world_pin)).await?;
            let _door = load_verified_door_tx(tx, &world, &zid).await?
                .filter(|d| d.open && d.epoch == dep && d.allowed_user_ids.iter().any(|u| u == &actor))
                .ok_or_else(|| conflict("studio_acoustic_closed", "음향 룸 문이 닫혀 있어요."))?;
            let Some(prev) = tx.query_opt(SELECT_WORLD_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            if prev.try_get::<_, String>(0).map_err(decode_err)? != req_hash {
                return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요."));
            }
            let stored_val: Value = prev.try_get(2).map_err(decode_err)?;
            let stored = parse_session_descriptor(&stored_val)?;
            let row = load_session_row_tx(tx, &wid, &stored.session_epoch).await?.filter(|r| r.live)
                .ok_or_else(|| conflict("studio_acoustic_stale", "기존 세션이 만료됐어요."))?;
            if stored.session_version != session_version {
                return Err(conflict("studio_acoustic_stale", "세션 버전이 변경됐어요."));
            }
            let verified = verify_row_descriptor(&row, &actor, &wid)?;
            if row.response.as_ref().is_none_or(|r| !same_json(r, &stored_val)) || !same_json(&stored.input, &input_json) {
                return Err(conflict("studio_acoustic_proof", "세션 복구 영수증이 일치하지 않아요."));
            }
            Ok(Some(to_lease_dto(&row, &verified)))
        })
    })
}

pub fn read_or_renew_acoustic_session(
    pool: &PgRwPool,
    actor_id: &str,
    session_version: i64,
    expires_at_ms: u64,
    work_id: &str,
    session_epoch: &str,
    renew_expected_rev: Option<&str>,
) -> Result<AcousticSessionLeaseDto, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let epoch = require_uuid_any(session_epoch)?;
    let renew_rev = renew_expected_rev.map(|s| s.to_string());
    let exp_iso = format_iso8601_utc(expires_at_ms);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let _ = assert_acoustic_access_tx(tx, &actor, session_version, expires_at_ms, &wid).await?;
            let row = load_session_row_tx(tx, &wid, &epoch).await?.filter(|r| r.live)
                .ok_or_else(|| conflict("studio_acoustic_stale", "활성 음향 세션을 찾을 수 없어요."))?;
            let desc = verify_row_descriptor(&row, &actor, &wid)?;
            if desc.session_version != session_version {
                return Err(conflict("studio_acoustic_session", "세션 버전이 변경됐어요."));
            }
            let world = load_verified_world_tx(tx, &wid, Some(&desc.world)).await?;
            let _door = load_verified_door_tx(tx, &world, &desc.zone_id).await?
                .filter(|d| d.open && d.epoch == desc.door_epoch && d.allowed_user_ids.iter().any(|u| u == &actor))
                .ok_or_else(|| conflict("studio_acoustic_closed", "음향 룸 문이 닫혀 있어요."))?;
            if let Some(expected) = renew_rev {
                if row.revision != expected {
                    return Err(conflict("studio_acoustic_stale", "음향 세션 잠금 버전이 바뀌었어요."));
                }
                let next_rev = next_acoustic_clock_tx(tx, &wid).await?;
                tx.execute(RENEW_SESSION_LEASE_SQL, &[&wid, &epoch, &next_rev, &STUDIO_ACOUSTIC_SESSION_MS, &exp_iso])
                    .await
                    .map_err(map_graph_pg_error)?;
                let refreshed = load_session_row_tx(tx, &wid, &epoch).await?
                    .ok_or_else(|| conflict("studio_acoustic_stale", "갱신된 음향 세션을 읽지 못했어요."))?;
                return Ok(to_lease_dto(&refreshed, &desc));
            }
            Ok(to_lease_dto(&row, &desc))
        })
    })
}

pub fn revoke_acoustic_session(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    session_epoch: &str,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let epoch = require_uuid_any(session_epoch)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            lock_acoustic_work_tx(tx, &wid).await?;
            let Some(row) = load_session_row_tx(tx, &wid, &epoch).await? else {
                return Ok(());
            };
            let _ = verify_row_descriptor(&row, &actor, &wid)?;
            tx.execute(DELETE_SESSION_EXACT_SQL, &[&wid, &epoch, &row.resource_id])
                .await
                .map_err(map_graph_pg_error)?;
            let _ = next_acoustic_clock_tx(tx, &wid).await?;
            Ok(())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::world_acoustic_proofs::{
        SELECT_ACOUSTIC_ACCESS_SQL, SELECT_ACOUSTIC_DOOR_PROOF_SQL, SELECT_SESSION_ROW_SQL,
    };
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_session_sql_hygiene_and_resource_id_hash() {
        for (sql, n) in [
            (SELECT_ACOUSTIC_ACCESS_SQL, 2),
            (SELECT_ACOUSTIC_DOOR_PROOF_SQL, 4),
            (SELECT_SESSION_ROW_SQL, 4),
            (SELECT_EXISTING_SESSION_LEASE_SQL, 2),
            (COUNT_OTHER_SESSIONS_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (DELETE_SESSION_BY_RESOURCE_SQL, 2),
            (INSERT_SESSION_LEASE_SQL, 8),
            (RENEW_SESSION_LEASE_SQL, 5),
            (DELETE_SESSION_EXACT_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let r1 = session_resource_id("u1", "c1");
        let r2 = session_resource_id("u1", "c1");
        let r3 = session_resource_id("u1", "c2");
        assert_eq!(r1, r2);
        assert_ne!(r1, r3);
        assert!(r1.starts_with("studio-acoustic:session:"));
    }
}
