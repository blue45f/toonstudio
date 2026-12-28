#![forbid(unsafe_code)]
//! 동의 기반 음향 대화 4종(`conversations/propose|read|change|renew`) PG17 라우트 핸들러.
//!
//! - 실시간 바인딩 검증(`RealtimeHub::lookup_acoustic_binding`)과 단일 대상 무효화 힌트는
//!   DB 트랜잭션 바깥에서만 실행하며, 다중 인스턴스 모드에서 `pg_pubsub`가 미연결·비활성 상태면
//!   `503 studio_acoustic_binding_unavailable`로 fail-closed 한다.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use super::acoustic_rooms::req_id_str;
use super::pg17::{
    no_store_json, parse_json_object_no_store, require_idempotency_key_no_store,
    require_pg17_cookie_actor, with_no_store_err, Pg17Actor,
};
use super::pg17_world_acoustic::{
    acoustic_err, acoustic_unavailable, ensure_multi_instance_ready, map_acoustic_pg_err,
    parse_positive_revision_str, require_actor_session_version,
};
use super::{is_uuid, require_entity_id};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::world_acoustic_sessions::AcousticParticipant;
use crate::pg_rw::studio_project_graph::world_conversation::{
    self as pg_conv, ChangeConversationInput, ConversationContext, ProposeConversationInput,
    RenewConversationInput,
};
use crate::pg_rw::PgRwPool;
use crate::realtime::sio::acoustic_binding::AcousticBindingLookup;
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
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "propose"]) => {
            propose_conversation(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "read"]) => {
            read_conversation(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "change"]) => {
            change_conversation(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "renew"]) => {
            renew_conversation(state, pool, req, ctx, sub_o[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn require_exact_keys(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), ApiError> {
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 입력 필드가 포함됐어요.",
        )));
    }
    Ok(())
}

fn require_uuid_field(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .map(str::to_string)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{key} UUID 오류"))))
}

pub(super) fn parse_propose(body: &Map<String, Value>) -> Result<ProposeConversationInput, ApiError> {
    require_exact_keys(
        body,
        &[
            "conversationId",
            "selfSessionEpoch",
            "memberSessionEpochs",
            "expectedMembers",
        ],
    )?;
    let conversation_id = require_uuid_field(body, "conversationId")?;
    let self_session_epoch = require_uuid_field(body, "selfSessionEpoch")?;
    let raw_eps = body
        .get("memberSessionEpochs")
        .and_then(Value::as_array)
        .filter(|a| (2..=4).contains(&a.len()))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "memberSessionEpochs는 2~4개 UUID여야 해요.",
            ))
        })?;
    let mut seen = BTreeSet::new();
    let mut member_session_epochs = Vec::with_capacity(raw_eps.len());
    for item in raw_eps {
        let ep = item
            .as_str()
            .filter(|s| is_uuid(s))
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("memberSessionEpochs UUID 오류")))?;
        if !seen.insert(ep.to_string()) {
            return Err(with_no_store_err(ApiError::bad_request("중복 세션 에포크")));
        }
        member_session_epochs.push(ep.to_string());
    }
    if !seen.contains(&self_session_epoch) {
        return Err(with_no_store_err(ApiError::bad_request("selfSessionEpoch 누락")));
    }
    let expected_members = match body.get("expectedMembers") {
        None => None,
        Some(Value::Array(arr)) if arr.len() == member_session_epochs.len() => {
            let mut seen_ep = BTreeSet::new();
            let mut seen_cid = BTreeSet::new();
            let mut out = Vec::with_capacity(arr.len());
            for item in arr {
                let obj = item
                    .as_object()
                    .ok_or_else(|| with_no_store_err(ApiError::bad_request("expectedMembers 오류")))?;
                require_exact_keys(obj, &["sessionEpoch", "clientInstanceId"])?;
                let ep = require_uuid_field(obj, "sessionEpoch")?;
                let cid = req_id_str(obj.get("clientInstanceId"), 80, "clientInstanceId")
                    .map_err(with_no_store_err)?;
                if !seen.contains(&ep) || !seen_ep.insert(ep.clone()) || !seen_cid.insert(cid.clone())
                {
                    return Err(with_no_store_err(ApiError::bad_request("expectedMembers 오류")));
                }
                out.push((ep, cid));
            }
            Some(out)
        }
        _ => return Err(with_no_store_err(ApiError::bad_request("expectedMembers 오류"))),
    };
    Ok(ProposeConversationInput {
        conversation_id,
        self_session_epoch,
        member_session_epochs,
        expected_members,
    })
}

pub(super) fn parse_read(body: &Map<String, Value>) -> Result<(String, String), ApiError> {
    require_exact_keys(body, &["conversationId", "selfSessionEpoch"])?;
    Ok((
        require_uuid_field(body, "conversationId")?,
        require_uuid_field(body, "selfSessionEpoch")?,
    ))
}

pub(super) fn parse_change(body: &Map<String, Value>) -> Result<ChangeConversationInput, ApiError> {
    require_exact_keys(
        body,
        &[
            "conversationId",
            "selfSessionEpoch",
            "expectedRevisionId",
            "action",
            "targetSessionEpoch",
        ],
    )?;
    let conversation_id = require_uuid_field(body, "conversationId")?;
    let self_session_epoch = require_uuid_field(body, "selfSessionEpoch")?;
    let expected_revision_id = req_id_str(body.get("expectedRevisionId"), 160, "expectedRevisionId")
        .map_err(with_no_store_err)?;
    let action = body
        .get("action")
        .and_then(Value::as_str)
        .filter(|a| matches!(*a, "accept" | "decline" | "cancel" | "leave" | "block"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("action 오류")))?
        .to_string();
    let target_session_epoch = match body.get("targetSessionEpoch") {
        None => None,
        Some(Value::String(s)) if is_uuid(s) => Some(s.clone()),
        _ => return Err(with_no_store_err(ApiError::bad_request("targetSessionEpoch 오류"))),
    };
    if (action == "block") != target_session_epoch.is_some()
        || target_session_epoch.as_deref() == Some(self_session_epoch.as_str())
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "targetSessionEpoch 조건 오류",
        )));
    }
    Ok(ChangeConversationInput {
        conversation_id,
        self_session_epoch,
        expected_revision_id,
        action,
        target_session_epoch,
        raw_input: Value::Object(body.clone()),
    })
}

pub(super) fn parse_renew(body: &Map<String, Value>) -> Result<RenewConversationInput, ApiError> {
    require_exact_keys(
        body,
        &[
            "conversationId",
            "selfSessionEpoch",
            "expectedRevisionId",
            "expectedLeaseRevision",
        ],
    )?;
    Ok(RenewConversationInput {
        conversation_id: require_uuid_field(body, "conversationId")?,
        self_session_epoch: require_uuid_field(body, "selfSessionEpoch")?,
        expected_revision_id: req_id_str(body.get("expectedRevisionId"), 160, "expectedRevisionId")
            .map_err(with_no_store_err)?,
        expected_lease_revision: parse_positive_revision_str(
            body.get("expectedLeaseRevision"),
            "expectedLeaseRevision",
        )?,
    })
}

pub(super) fn ensure_single_instance(state: &CoreState) -> Result<(), ApiError> {
    ensure_multi_instance_ready(state)
}

fn verify_participants(
    state: &CoreState,
    work_id: &str,
    participants: &[AcousticParticipant],
) -> Result<bool, ApiError> {
    ensure_single_instance(state)?;
    for member in participants {
        let live = match state.realtime_hub.lookup_acoustic_binding(
            work_id,
            &member.actor,
            member.session_version,
            &member.binding.connection_id,
            &member.binding.client_instance_id,
        ) {
            AcousticBindingLookup::Found(binding) => binding,
            AcousticBindingLookup::NotFound => return Ok(false),
            AcousticBindingLookup::ClusterUnavailable => return Err(acoustic_unavailable()),
        };
        if live.connection_id != member.binding.connection_id
            || live.client_instance_id != member.binding.client_instance_id
            || live.joined_at != member.binding.joined_at
        {
            return Ok(false);
        }
    }
    Ok(true)
}

fn notify_members(state: &CoreState, work_id: &str, context: &ConversationContext) {
    if state.config.studio_live_multi_instance && !state.realtime_hub.is_pg_pubsub_ready() {
        return;
    }
    for member in &context.snapshot.members {
        let payload = json!({
            "version": 1,
            "workId": work_id,
            "conversationId": context.snapshot.conversation_id,
            "selfSessionEpoch": member.session_epoch,
        });
        let _ = state
            .realtime_hub
            .notify_acoustic_conversation_invalidation(&member.binding.connection_id, &payload);
    }
}

struct ConvCall<'a> {
    actor: &'a Pg17Actor,
    sv: i64,
    work_id: &'a str,
    conversation_id: &'a str,
    self_session_epoch: &'a str,
}

fn finish_conversation(
    state: &CoreState,
    pool: &PgRwPool,
    call: &ConvCall<'_>,
    context: ConversationContext,
    emit_hint: bool,
) -> Result<HttpResponse, ApiError> {
    let current = if context.snapshot.status == "revoked" {
        context.clone()
    } else if !verify_participants(state, call.work_id, &context.participants)? {
        pg_conv::invalidate_conversation(
            pool,
            &call.actor.id,
            call.sv,
            call.work_id,
            call.conversation_id,
            call.self_session_epoch,
            "binding_lost",
        )
        .map_err(map_acoustic_pg_err)?
    } else {
        pg_conv::current_conversation(
            pool,
            &call.actor.id,
            call.sv,
            call.actor.expires_at_ms,
            call.work_id,
            call.conversation_id,
            call.self_session_epoch,
        )
        .map_err(map_acoustic_pg_err)?
    };
    if emit_hint
        || context.mutated
        || current.mutated
        || current.snapshot.revision_id != context.snapshot.revision_id
    {
        notify_members(state, call.work_id, &current);
    }
    Ok(no_store_json(
        200,
        &json!({ "conversation": current.snapshot, "replayed": context.replayed }),
    ))
}

fn propose_conversation(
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
    let input = parse_propose(&body)?;
    ensure_single_instance(state)?;
    let participants = pg_conv::prepare_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        input.clone(),
    )
    .map_err(map_acoustic_pg_err)?;
    if !verify_participants(state, wid, &participants)? {
        return Err(acoustic_err(503, "studio_acoustic_binding"));
    }
    let cid = input.conversation_id.clone();
    let self_ep = input.self_session_epoch.clone();
    let created = pg_conv::propose_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        input,
        &idem_key,
    )
    .map_err(map_acoustic_pg_err)?;
    let call = ConvCall {
        actor: &actor,
        sv,
        work_id: wid,
        conversation_id: &cid,
        self_session_epoch: &self_ep,
    };
    finish_conversation(state, pool, &call, created, true)
}

fn read_conversation(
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
    let (cid, self_ep) = parse_read(&body)?;
    ensure_single_instance(state)?;
    let cur = pg_conv::current_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        &cid,
        &self_ep,
    )
    .map_err(map_acoustic_pg_err)?;
    let call = ConvCall {
        actor: &actor,
        sv,
        work_id: wid,
        conversation_id: &cid,
        self_session_epoch: &self_ep,
    };
    finish_conversation(state, pool, &call, cur, false)
}

fn change_conversation(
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
    let input = parse_change(&body)?;
    ensure_single_instance(state)?;
    let cid = input.conversation_id.clone();
    let self_ep = input.self_session_epoch.clone();
    let call = ConvCall {
        actor: &actor,
        sv,
        work_id: wid,
        conversation_id: &cid,
        self_session_epoch: &self_ep,
    };
    if input.action == "accept" {
        let before = pg_conv::current_conversation(
            pool,
            &actor.id,
            sv,
            actor.expires_at_ms,
            wid,
            &cid,
            &self_ep,
        )
        .map_err(map_acoustic_pg_err)?;
        if before.snapshot.status == "revoked" {
            return finish_conversation(state, pool, &call, before, false);
        }
        if !verify_participants(state, wid, &before.participants)? {
            let revoked = pg_conv::invalidate_conversation(
                pool,
                &actor.id,
                sv,
                wid,
                &cid,
                &self_ep,
                "binding_lost",
            )
            .map_err(map_acoustic_pg_err)?;
            return finish_conversation(state, pool, &call, revoked, true);
        }
    }
    let changed = pg_conv::change_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        input,
        &idem_key,
    )
    .map_err(map_acoustic_pg_err)?;
    finish_conversation(state, pool, &call, changed, true)
}

fn renew_conversation(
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
    let input = parse_renew(&body)?;
    ensure_single_instance(state)?;
    let cid = input.conversation_id.clone();
    let self_ep = input.self_session_epoch.clone();
    let call = ConvCall {
        actor: &actor,
        sv,
        work_id: wid,
        conversation_id: &cid,
        self_session_epoch: &self_ep,
    };
    let before = pg_conv::current_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        &cid,
        &self_ep,
    )
    .map_err(map_acoustic_pg_err)?;
    if before.snapshot.status == "revoked" {
        return finish_conversation(state, pool, &call, before, false);
    }
    if !verify_participants(state, wid, &before.participants)? {
        let revoked = pg_conv::invalidate_conversation(
            pool,
            &actor.id,
            sv,
            wid,
            &cid,
            &self_ep,
            "binding_lost",
        )
        .map_err(map_acoustic_pg_err)?;
        return finish_conversation(state, pool, &call, revoked, true);
    }
    let renewed = pg_conv::renew_conversation(
        pool,
        &actor.id,
        sv,
        actor.expires_at_ms,
        wid,
        input,
    )
    .map_err(map_acoustic_pg_err)?;
    finish_conversation(state, pool, &call, renewed, false)
}
