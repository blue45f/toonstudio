#![forbid(unsafe_code)]
//! 어쿠스틱 룸 도어/세션(7) PG17 직접 R/W 및 단일 인스턴스 `RealtimeHub` 바인딩 검증.
//!
//! - 공간 투표·월드 발행은 `pg17_space_poll_world`, 동의 기반 대화 4종은 `pg17_world_conversation`으로 위임한다.
//! - 다중 인스턴스 모드(`STUDIO_LIVE_CLUSTER_ADAPTER=postgres`)에서는 `pg_pubsub` 어댑터가 연결·준비된 경우에만
//!   요청을 허용하며, 미연결·재연결·지연 상태에서는 fail-closed `503`을 반환한다.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::acoustic_rooms::{parse_open, req_id_str};
use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, pg17_op_unavailable,
    require_idempotency_key_no_store, require_pg17_cookie_actor, with_no_store_err, Pg17Actor,
};
use super::pg17_space_poll_world;
use super::pg17_world_conversation;
use super::{canonical_sha256, err_code, is_read_method, is_uuid, new_id, now_iso, require_entity_id};
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::world_acoustic_sessions::{
    self as pg_sessions, AcousticSessionLeaseDto, AcousticSessionOpenInput, AcousticWorldPin,
    ReadOpenIntentInput,
};
use crate::pg_rw::studio_project_graph::world_and_sessions::{
    self as pg_world, ChangeAcousticDoorInput,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::sio::acoustic_binding::{AcousticBindingLookup, AcousticCoreBinding};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["works", _, "space-poll"]) if is_read_method(m) => {
            pg17_space_poll_world::get_space_poll(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "space-poll"]) => {
            pg17_space_poll_world::mutate_space_poll(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["works", _, "world"]) if is_read_method(m) => {
            pg17_space_poll_world::get_world(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "world", "publish"]) => {
            pg17_space_poll_world::publish_world(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["works", _, "acoustic", "zones", _, "door"]) if is_read_method(m) => {
            get_acoustic_door(pool, ctx, sub_o[1], sub_o[4]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "door"]) => {
            change_acoustic_door(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "open"]) => {
            open_acoustic_session(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "read-open-intent"]) => {
            read_open_intent(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "read"]) => {
            read_acoustic_session(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "renew"]) => {
            renew_acoustic_session(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "close"]) => {
            close_acoustic_session(pool, req, ctx, sub_o[1]).map(Some)
        }
        _ => pg17_world_conversation::dispatch(state, pool, req, ctx, sub_l, sub_o),
    }
}

pub(super) fn acoustic_err(status: u16, code: &str) -> ApiError {
    with_no_store_err(err_code(status, code, code))
}

pub(super) fn acoustic_unavailable() -> ApiError {
    pg17_op_unavailable(
        "studio_acoustic_binding_unavailable",
        "다중 인스턴스 실시간 음향 연결 검증 RPC가 아직 연결되지 않아 이 요청을 안전하게 처리할 수 없어요.",
    )
}

pub(super) fn map_acoustic_pg_err(err: PgRwError) -> ApiError {
    if let PgRwError::Conflict { code: Some(ref c), .. } = err {
        match c.as_str() {
            "studio_acoustic_proof" => return acoustic_err(422, "studio_acoustic_proof"),
            "studio_acoustic_closed" => return acoustic_err(403, "studio_acoustic_closed"),
            "studio_acoustic_session" => return acoustic_err(403, "studio_acoustic_session"),
            "studio_acoustic_binding" => return acoustic_err(503, "studio_acoustic_binding"),
            _ => {}
        }
    }
    map_pg_err(err)
}

pub(super) fn require_actor_session_version(actor: &Pg17Actor) -> Result<i64, ApiError> {
    i64::try_from(actor.session_version)
        .ok()
        .filter(|&v| v > 0)
        .ok_or_else(|| acoustic_err(403, "studio_acoustic_session"))
}

pub(super) fn parse_positive_revision_str(
    raw: Option<&Value>,
    label: &str,
) -> Result<String, ApiError> {
    let s = raw
        .and_then(Value::as_str)
        .filter(|v| {
            let b = v.as_bytes();
            !b.is_empty()
                && b.len() <= 19
                && (b'1'..=b'9').contains(&b[0])
                && b.iter().all(u8::is_ascii_digit)
                && v.parse::<i64>().is_ok_and(|n| n >= 1)
        })
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{label} 오류"))))?;
    Ok(s.to_string())
}

pub(super) fn ensure_multi_instance_ready(state: &CoreState) -> Result<(), ApiError> {
    if state.config.studio_live_multi_instance && !state.realtime_hub.is_pg_pubsub_ready() {
        return Err(acoustic_unavailable());
    }
    Ok(())
}

pub(super) fn verify_live_binding(
    state: &CoreState,
    work_id: &str,
    user_id: &str,
    session_version: i64,
    connection_id: &str,
    client_instance_id: &str,
) -> Result<AcousticCoreBinding, ApiError> {
    ensure_multi_instance_ready(state)?;
    match state.realtime_hub.lookup_acoustic_binding(
        work_id,
        user_id,
        session_version,
        connection_id,
        client_instance_id,
    ) {
        AcousticBindingLookup::Found(binding) => Ok(binding),
        AcousticBindingLookup::NotFound => Err(acoustic_err(503, "studio_acoustic_binding")),
        AcousticBindingLookup::ClusterUnavailable => Err(acoustic_unavailable()),
    }
}

fn finish_session_lease(
    state: &CoreState,
    pool: &PgRwPool,
    actor: &Pg17Actor,
    sv: i64,
    wid: &str,
    lease: AcousticSessionLeaseDto,
) -> Result<AcousticSessionLeaseDto, ApiError> {
    let cur = match verify_live_binding(
        state,
        wid,
        &actor.id,
        sv,
        &lease.binding.connection_id,
        &lease.binding.client_instance_id,
    ) {
        Ok(b) => b,
        Err(err) => {
            if !state.config.studio_live_multi_instance {
                let _ =
                    pg_sessions::revoke_acoustic_session(pool, &actor.id, wid, &lease.session_epoch);
            }
            return Err(err);
        }
    };
    let matches = cur.connection_id == lease.binding.connection_id
        && cur.client_instance_id == lease.binding.client_instance_id
        && cur.joined_at == lease.binding.joined_at;
    if !matches {
        let _ = pg_sessions::revoke_acoustic_session(pool, &actor.id, wid, &lease.session_epoch);
        return Err(acoustic_err(503, "studio_acoustic_binding"));
    }
    pg_sessions::read_or_renew_acoustic_session(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        &lease.session_epoch,
        None,
    )
    .map_err(map_acoustic_pg_err)
}

fn get_acoustic_door(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_wid: &str,
    raw_zid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let zid = require_entity_id(raw_zid, "zoneId").map_err(with_no_store_err)?;
    let world = pg_world::get_current_world_publication(pool, &actor.id, wid)
        .map_err(map_pg_err)?
        .ok_or_else(|| acoustic_err(409, "studio_acoustic_stale"))?;
    let receipt = world
        .receipt_response
        .as_ref()
        .ok_or_else(|| acoustic_err(409, "studio_acoustic_stale"))?;
    let world_id = receipt
        .get("manifest")
        .and_then(|m| m.get("id"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let (door_row, can_manage) =
        pg_world::get_acoustic_door_with_access_ro(pool, &actor.id, wid, zid, &world.revision_id)
            .map_err(map_pg_err)?;
    let (door_id, epoch, open, permitted, allowed_ids) = match door_row {
        Some((state, _rev_id, _seq)) => {
            let input = state.get("input");
            let is_open = input.and_then(|i| i.get("open")).and_then(Value::as_bool) == Some(true);
            let allowed_arr = input
                .and_then(|i| i.get("allowedUserIds"))
                .and_then(Value::as_array);
            let allowed =
                allowed_arr.is_some_and(|arr| arr.iter().any(|u| u.as_str() == Some(actor.id.as_str())));
            let ids: Vec<String> = allowed_arr
                .map(|arr| {
                    arr.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            (
                state.get("doorId").and_then(Value::as_str).map(str::to_string),
                state.get("epoch").and_then(Value::as_str).map(str::to_string),
                is_open,
                is_open && allowed,
                ids,
            )
        }
        None => (None, None, false, false, Vec::new()),
    };
    let mut payload = serde_json::Map::new();
    payload.insert(
        "world".into(),
        json!({
            "worldId": world_id,
            "revisionId": world.revision_id,
            "contentHash": world.root_graph_hash,
        }),
    );
    payload.insert("zoneId".into(), json!(zid));
    payload.insert("doorId".into(), json!(door_id));
    payload.insert("epoch".into(), json!(epoch));
    payload.insert("open".into(), json!(open));
    payload.insert("permitted".into(), json!(permitted));
    if can_manage {
        payload.insert("allowedUserIds".into(), json!(allowed_ids));
    }
    Ok(no_store_json(200, &Value::Object(payload)))
}

fn change_acoustic_door(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let idem_key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let w_obj = body
        .get("world")
        .and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("world 핀 객체가 필요해요.")))?;
    let world_id = req_id_str(w_obj.get("worldId"), 160, "world.worldId").map_err(with_no_store_err)?;
    let world_rev =
        req_id_str(w_obj.get("revisionId"), 160, "world.revisionId").map_err(with_no_store_err)?;
    let world_hash = w_obj
        .get("contentHash")
        .and_then(Value::as_str)
        .filter(|s| super::is_sha256_hex(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("world.contentHash 오류")))?
        .to_string();
    let zone_id = req_id_str(body.get("zoneId"), 160, "zoneId").map_err(with_no_store_err)?;
    let expected_door_epoch = match body.get("expectedDoorEpoch") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_uuid(s) => Some(s.clone()),
        _ => return Err(with_no_store_err(ApiError::bad_request("expectedDoorEpoch 오류"))),
    };
    let open = body
        .get("open")
        .and_then(Value::as_bool)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("open 오류")))?;
    let raw_allowed = body
        .get("allowedUserIds")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 24)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("allowedUserIds 오류")))?;
    let mut seen = BTreeSet::new();
    let mut allowed = Vec::with_capacity(raw_allowed.len());
    for item in raw_allowed {
        let uid = req_id_str(Some(item), 160, "allowedUserId").map_err(with_no_store_err)?;
        if !seen.insert(uid.clone()) {
            return Err(with_no_store_err(ApiError::bad_request("allowedUserIds 중복")));
        }
        allowed.push(uid);
    }
    allowed.sort();
    let input_canon = json!({
        "world": {
            "worldId": world_id,
            "revisionId": world_rev,
            "contentHash": world_hash,
        },
        "zoneId": zone_id,
        "expectedDoorEpoch": expected_door_epoch,
        "open": open,
        "allowedUserIds": allowed,
    });
    let request_hash = canonical_sha256(&json!({ "workId": wid, "input": input_canon }));
    let receipt_key_hash = canonical_sha256(&json!({ "phase": "acoustic-door", "key": idem_key }));
    let res = pg_world::change_acoustic_door(
        pool,
        &actor.id,
        ChangeAcousticDoorInput {
            work_id: wid.to_string(),
            expected_world_id: world_id,
            expected_world_revision_id: world_rev,
            expected_world_content_hash: world_hash,
            zone_id,
            expected_door_epoch,
            open,
            allowed_user_ids: allowed,
            receipt_key_hash,
            request_hash,
            revision_id: new_id("acoustic-door"),
            command_id: random_uuid_v4(),
            door_epoch: random_uuid_v4(),
            created_at: now_iso(),
        },
    )
    .map_err(map_acoustic_pg_err)?;
    if !state.config.studio_live_multi_instance || state.realtime_hub.is_pg_pubsub_ready() {
        for raw in &res.invalidated_conversations {
            if raw.get("contract").and_then(Value::as_str) != Some("studio-acoustic-conversation-v1") {
                continue;
            }
            let Some(cid) = raw.get("conversationId").and_then(Value::as_str).filter(|s| is_uuid(s)) else { continue };
            let Some(members) = raw.get("members").and_then(Value::as_array) else { continue };
            for m in members {
                let Some(conn_id) = m.get("binding").and_then(|b| b.get("connectionId")).and_then(Value::as_str) else { continue };
                let Some(ep) = m.get("sessionEpoch").and_then(Value::as_str).filter(|s| is_uuid(s)) else { continue };
                let _ = state.realtime_hub.notify_acoustic_conversation_invalidation(
                    conn_id,
                    &json!({ "version": 1, "workId": wid, "conversationId": cid, "selfSessionEpoch": ep }),
                );
            }
        }
    }
    Ok(no_store_json(
        200,
        &json!({ "door": res.door, "replayed": res.replayed }),
    ))
}

fn close_acoustic_session(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let session_epoch = body
        .get("sessionEpoch")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("sessionEpoch 오류")))?;
    pg_world::close_acoustic_session(pool, &actor.id, wid, session_epoch).map_err(map_acoustic_pg_err)?;
    Ok(no_store_json(200, &json!({ "closed": true })))
}

fn open_acoustic_session(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let sv = require_actor_session_version(&actor)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let idem_key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let inp = parse_open(wid, &body).map_err(with_no_store_err)?;
    let binding = verify_live_binding(state, wid, &actor.id, sv, &inp.conn_id, &inp.client_id)?;
    let receipt_key_hash =
        canonical_sha256(&json!({ "phase": "acoustic-session", "key": idem_key }));
    let world_pin = AcousticWorldPin {
        world_id: inp.world.world_id,
        revision_id: inp.world.revision_id,
        content_hash: inp.world.content_hash,
    };
    let opened = pg_sessions::open_acoustic_session(
        pool,
        &actor.id,
        AcousticSessionOpenInput {
            work_id: wid.to_string(),
            world: world_pin,
            zone_id: inp.zone_id,
            door_epoch: inp.door_epoch,
            connection_id: inp.conn_id,
            client_instance_id: inp.client_id,
            expected_session_epoch: inp.exp_epoch,
            joined_at: binding.joined_at,
            session_epoch: random_uuid_v4(),
            receipt_key_hash,
            request_hash: inp.req_hash,
            session_version: sv,
            expires_at_ms: actor.expires_at_ms,
        },
    )
    .map_err(map_acoustic_pg_err)?;
    let verified = finish_session_lease(state, pool, &actor, sv, wid, opened)?;
    Ok(no_store_json(200, &verified))
}

fn read_open_intent(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let sv = require_actor_session_version(&actor)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let idem_key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let inp = parse_open(wid, &body).map_err(with_no_store_err)?;
    ensure_multi_instance_ready(state)?;
    let receipt_key_hash =
        canonical_sha256(&json!({ "phase": "acoustic-session", "key": idem_key }));
    let world_pin = AcousticWorldPin {
        world_id: inp.world.world_id,
        revision_id: inp.world.revision_id,
        content_hash: inp.world.content_hash,
    };
    let found = pg_sessions::read_open_intent_session(
        pool,
        ReadOpenIntentInput {
            actor_id: actor.id.clone(),
            session_version: sv,
            expires_at_ms: actor.expires_at_ms,
            work_id: wid.to_string(),
            world_pin,
            zone_id: inp.zone_id,
            door_epoch: inp.door_epoch,
            input_json: Value::Object(body),
            receipt_key_hash,
            request_hash: inp.req_hash,
        },
    )
    .map_err(map_acoustic_pg_err)?;
    #[derive(serde::Serialize)]
    struct LeaseEnvelope<'a> {
        lease: Option<&'a AcousticSessionLeaseDto>,
    }
    let lease = found
        .map(|l| finish_session_lease(state, pool, &actor, sv, wid, l))
        .transpose()?;
    Ok(no_store_json(200, &LeaseEnvelope { lease: lease.as_ref() }))
}

fn read_acoustic_session(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let sv = require_actor_session_version(&actor)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let epoch = body
        .get("sessionEpoch")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("sessionEpoch 오류")))?;
    ensure_multi_instance_ready(state)?;
    let cur = pg_sessions::read_or_renew_acoustic_session(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        epoch,
        None,
    )
    .map_err(map_acoustic_pg_err)?;
    let verified = finish_session_lease(state, pool, &actor, sv, wid, cur)?;
    Ok(no_store_json(200, &verified))
}

fn renew_acoustic_session(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_cookie_actor(ctx)?;
    let sv = require_actor_session_version(&actor)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let epoch = body
        .get("sessionEpoch")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("sessionEpoch 오류")))?;
    let expected_rev =
        parse_positive_revision_str(body.get("expectedLeaseRevision"), "expectedLeaseRevision")?;
    ensure_multi_instance_ready(state)?;
    let prev = pg_sessions::read_or_renew_acoustic_session(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        epoch,
        None,
    )
    .map_err(map_acoustic_pg_err)?;
    let cur = match verify_live_binding(
        state,
        wid,
        &actor.id,
        sv,
        &prev.binding.connection_id,
        &prev.binding.client_instance_id,
    ) {
        Ok(b) => b,
        Err(err) => {
            if !state.config.studio_live_multi_instance {
                let _ =
                    pg_sessions::revoke_acoustic_session(pool, &actor.id, wid, &prev.session_epoch);
            }
            return Err(err);
        }
    };
    if cur.connection_id != prev.binding.connection_id
        || cur.client_instance_id != prev.binding.client_instance_id
        || cur.joined_at != prev.binding.joined_at
    {
        let _ = pg_sessions::revoke_acoustic_session(pool, &actor.id, wid, &prev.session_epoch);
        return Err(acoustic_err(503, "studio_acoustic_binding"));
    }
    let renewed = pg_sessions::read_or_renew_acoustic_session(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        epoch,
        Some(&expected_rev),
    )
    .map_err(map_acoustic_pg_err)?;
    let verified = finish_session_lease(state, pool, &actor, sv, wid, renewed)?;
    Ok(no_store_json(200, &verified))
}
