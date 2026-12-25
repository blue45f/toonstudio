#![forbid(unsafe_code)]
//! 스튜디오 작업 세션(`/api/creator/works/:workId/work-sessions*`, 7 라우트) 핸들러.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::ledger_guard::{
    evict_work_session_slot, load_attested_source_snapshot, prune_work_session_op_index,
    MAX_SESSION_OP_INDEX, MAX_STORED_SESSIONS,
};
use super::work_session_evidence::get_session_evidence;
use super::work_session_reducer::{
    create_session_state, is_work_session_id, reduce_work_session, session_err, SessionActor,
};
use super::work_session_workflows::{build_session_resources, verify_workflow_command_targets};
use super::{
    canonical_sha256, check_exact_keys, no_store_json, now_iso, parse_capture_subject,
    parse_json_object, require_bounded_str, resolve_actor, resolve_work_access, with_ledger,
    ActorInfo, CaptureSubject, StudioProjectGraphCapturesLedger,
};

const MAX_SESSIONS_PER_WORK: usize = 1_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct WorkSessionReceiptRecord {
    pub contract: String,
    pub actor_user_id: String,
    pub operation_id: String,
    pub work_id: String,
    pub session_id: String,
    pub previous_version: u64,
    pub result_version: u64,
    pub request_hash: String,
    pub state_hash: String,
}

impl WorkSessionReceiptRecord {
    fn to_json(&self) -> Value {
        json!({
            "contract": self.contract,
            "actorUserId": self.actor_user_id,
            "operationId": self.operation_id,
            "workId": self.work_id,
            "sessionId": self.session_id,
            "previousVersion": self.previous_version,
            "resultVersion": self.result_version,
            "requestHash": self.request_hash,
            "stateHash": self.state_hash,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct WorkSessionRecord {
    pub id: String,
    pub work_id: String,
    pub session: Value,
    pub receipts: Vec<WorkSessionReceiptRecord>,
    #[serde(default)]
    pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct WorkSessionOpRef {
    pub request_hash: String,
    pub receipt_index: usize,
    #[serde(default)]
    pub seq: u64,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.work_sessions.len() <= MAX_STORED_SESSIONS
        && data.work_session_op_index.len() <= MAX_SESSION_OP_INDEX
        && data.work_sessions.iter().all(|(k, s)| {
            let ver = s.session.get("version").and_then(Value::as_u64).unwrap_or(0);
            k == &session_storage_key(&s.work_id, &s.id)
                && !s.id.is_empty()
                && !s.work_id.is_empty()
                && (1..=129).contains(&ver)
        })
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions"]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            list_sessions(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "work-sessions"]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            create_session(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            let sid = require_session_id(sub_o[3], "sessionId")?;
            get_session(state, ledger, ctx, work_id, sid).map(Some)
        }
        (HttpMethod::Post, ["works", _, "work-sessions", _, "commands"]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            let sid = require_session_id(sub_o[3], "sessionId")?;
            command_session(state, ledger, req, ctx, work_id, sid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "resources"]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            let sid = require_session_id(sub_o[3], "sessionId")?;
            get_session_resources(state, ledger, req, ctx, work_id, sid).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["works", _, "work-sessions", _, "operations", _],
        ) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            let sid = require_session_id(sub_o[3], "sessionId")?;
            let oid = require_session_id(sub_o[5], "operationId")?;
            get_session_receipt(state, ledger, ctx, work_id, sid, oid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "evidence"]) => {
            let work_id = require_session_id(sub_o[1], "workId")?;
            let sid = require_session_id(sub_o[3], "sessionId")?;
            get_session_evidence(state, ledger, req, ctx, work_id, sid).map(Some)
        }
        _ => Ok(None),
    }
}

fn require_session_id<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    if !is_work_session_id(raw) {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    Ok(raw)
}

pub(super) fn parse_offset_query(req: &HttpRequest) -> Result<usize, ApiError> {
    for k in req.query.keys() {
        if k != "offset" {
            return Err(ApiError::bad_request("허용되지 않은 쿼리 파라미터예요."));
        }
    }
    match req.query_first("offset") {
        None => Ok(0),
        Some(raw) => raw
            .parse::<usize>()
            .ok()
            .filter(|&v| v <= 99_999)
            .ok_or_else(|| ApiError::bad_request("offset은 0~99999 사이 정수여야 해요.")),
    }
}

fn session_storage_key(work_id: &str, session_id: &str) -> String {
    format!("{work_id}\0{session_id}")
}

fn op_storage_key(work_id: &str, session_id: &str, actor_id: &str, op_id: &str) -> String {
    format!("{work_id}\0{session_id}\0{actor_id}\0{op_id}")
}

fn resolve_session_actor(
    state: &CoreState,
    actor: &ActorInfo,
    work_id: &str,
) -> Result<(SessionActor, String, HashSet<String>), ApiError> {
    let access = resolve_work_access(state, actor, work_id)?
        .filter(|a| a.view)
        .ok_or_else(|| session_err("forbidden"))?;
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    let mut members = HashSet::new();
    let owner_id = if let Some(work) = guard.works.get(work_id) {
        members.insert(work.author_id.clone());
        if let Some(list) = guard.team_members.get(work_id) {
            for m in list {
                if matches!(m.status.as_str(), "accepted" | "active") {
                    members.insert(m.user_id.clone());
                }
            }
        }
        work.author_id.clone()
    } else {
        members.insert(actor.id.clone());
        actor.id.clone()
    };
    Ok((
        SessionActor {
            user_id: actor.id.clone(),
            can_edit: access.edit,
            can_comment: access.comment,
        },
        owner_id,
        members,
    ))
}

pub(super) fn verify_pin(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    work_id: &str,
    pin: &CaptureSubject,
) -> Result<(), ApiError> {
    if pin.work_id != work_id {
        return Err(session_err("invalid-target"));
    }
    let attested = with_ledger(state, ledger, true, |data| {
        Ok(data
            .attested_captures
            .get(&pin.review_id)
            .is_some_and(|c| &c.subject == pin))
    })?;
    if attested {
        return Ok(());
    }
    // Also allow reviews backed directly by CoreStorage if revision is a review-snapshot
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    let owner_id = guard
        .works
        .get(work_id)
        .map(|w| w.author_id.clone())
        .unwrap_or_default();
    drop(guard);
    if !owner_id.is_empty() {
        if let Ok(revs) = state.storage.list_revisions(&owner_id, &pin.artifact_id) {
            let rev_ok = revs.iter().any(|r| {
                r.id == pin.revision_id
                    && r.root_graph_hash == pin.root_graph_hash
                    && r.kind == "review-snapshot"
            });
            let review_ok = state.storage.get_review(&owner_id, &pin.review_id).is_ok_and(|rv| {
                rv["artifactId"].as_str() == Some(pin.artifact_id.as_str())
                    && rv["revisionId"].as_str() == Some(pin.revision_id.as_str())
            });
            if rev_ok && review_ok {
                return Ok(());
            }
        }
    }
    Err(session_err("invalid-target"))
}

fn view_of(session: &Value, actor: &SessionActor) -> Result<Value, ApiError> {
    let created_by = session["createdBy"].as_str().unwrap_or("");
    let invited = session["invitedUserIds"]
        .as_array()
        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(actor.user_id.as_str())));
    if created_by != actor.user_id && !invited {
        return Err(session_err("forbidden"));
    }
    Ok(json!({
        "session": session,
        "capabilities": {
            "edit": actor.can_edit && created_by == actor.user_id,
            "comment": actor.can_comment,
        }
    }))
}

pub(super) fn load_session_for_actor(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    actor: &ActorInfo,
    work_id: &str,
    session_id: &str,
) -> Result<(Value, SessionActor), ApiError> {
    let (sess_actor, _, _) = resolve_session_actor(state, actor, work_id)?;
    let key = session_storage_key(work_id, session_id);
    let rec = with_ledger(state, ledger, true, |data| {
        data.work_sessions
            .get(&key)
            .cloned()
            .ok_or_else(|| session_err("not-found"))
    })?;
    let pin = parse_capture_subject(rec.session.get("input")).map_err(|_| session_err("invalid-target"))?;
    verify_pin(state, ledger, work_id, &pin)?;
    let _ = view_of(&rec.session, &sess_actor)?;
    Ok((rec.session, sess_actor))
}

fn list_sessions(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    for k in req.query.keys() {
        if k != "cursor" {
            return Err(ApiError::bad_request("허용되지 않은 쿼리 파라미터예요."));
        }
    }
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(c) if is_work_session_id(c) => Some(c.to_string()),
        _ => return Err(ApiError::bad_request("cursor 형식이 올바르지 않아요.")),
    };
    let (sess_actor, _, _) = resolve_session_actor(state, &actor, work_id)?;

    let matched: Vec<WorkSessionRecord> = with_ledger(state, ledger, true, |data| {
        let mut rows: Vec<WorkSessionRecord> = data
            .work_sessions
            .values()
            .filter(|s| {
                if s.work_id != work_id {
                    return false;
                }
                let created_by = s.session["createdBy"].as_str().unwrap_or("");
                let invited = s.session["invitedUserIds"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(actor.id.as_str())));
                (created_by == actor.id || invited)
                    && cursor.as_deref().is_none_or(|c| s.id.as_str() > c)
            })
            .cloned()
            .collect();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        rows.truncate(26);
        Ok(rows)
    })?;

    let mut items = Vec::new();
    for rec in matched.iter().take(25) {
        let pin = parse_capture_subject(rec.session.get("input")).map_err(|_| session_err("invalid-target"))?;
        verify_pin(state, ledger, work_id, &pin)?;
        items.push(view_of(&rec.session, &sess_actor)?);
    }
    let next_cursor = if matched.len() > 25 {
        Some(matched[24].id.clone())
    } else {
        None
    };
    Ok(no_store_json(
        200,
        &json!({ "items": items, "nextCursor": next_cursor }),
    ))
}

fn create_session(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(
        &obj,
        &["operationId", "id", "title", "purpose", "kind", "input", "invitedUserIds"],
    )?;
    let op_id = obj
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|s| is_work_session_id(s))
        .ok_or_else(|| ApiError::bad_request("operationId 형식이 올바르지 않아요."))?;
    let session_id = obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_work_session_id(s))
        .ok_or_else(|| ApiError::bad_request("id 형식이 올바르지 않아요."))?;
    let title = require_bounded_str(&obj, "title", 1, 160)?;
    let purpose = require_bounded_str(&obj, "purpose", 1, 1_000)?;
    let kind = obj
        .get("kind")
        .and_then(Value::as_str)
        .filter(|s| {
            matches!(
                *s,
                "review" | "storyboard" | "reading" | "material-choice" | "scene-review" | "mentoring"
            )
        })
        .ok_or_else(|| ApiError::bad_request("kind 값이 올바르지 않아요."))?;
    let pin = parse_capture_subject(obj.get("input"))?;
    let inv_arr = obj
        .get("invitedUserIds")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 24)
        .ok_or_else(|| ApiError::bad_request("invitedUserIds 형식이 올바르지 않아요."))?;
    let mut invitees = Vec::with_capacity(inv_arr.len());
    let mut seen_inv = HashSet::new();
    for v in inv_arr {
        let s = v
            .as_str()
            .filter(|s| is_work_session_id(s))
            .ok_or_else(|| ApiError::bad_request("invitedUserIds 항목이 올바르지 않아요."))?;
        if !seen_inv.insert(s) {
            return Err(ApiError::bad_request("invitedUserIds에 중복이 있어요."));
        }
        invitees.push(s.to_string());
    }

    let (sess_actor, _, members) = resolve_session_actor(state, &actor, work_id)?;
    if !sess_actor.can_edit {
        return Err(session_err("forbidden"));
    }
    verify_pin(state, ledger, work_id, &pin)?;

    let clean_input = json!({
        "operationId": op_id,
        "id": session_id,
        "title": title,
        "purpose": purpose,
        "kind": kind,
        "input": pin.to_json(),
        "invitedUserIds": invitees,
    });
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "sessionId": session_id,
        "input": clean_input,
    }));
    let skey = session_storage_key(work_id, session_id);
    let okey = op_storage_key(work_id, session_id, &actor.id, op_id);

    // Check replay before invitee/capacity checks
    if let Some((sess, rcpt)) = with_ledger(state, ledger, true, |data| {
        if let Some(op_ref) = data.work_session_op_index.get(&okey) {
            if op_ref.request_hash != req_hash {
                return Err(session_err("idempotency"));
            }
            let rec = data
                .work_sessions
                .get(&skey)
                .ok_or_else(|| session_err("unavailable"))?;
            let rcpt = rec
                .receipts
                .get(op_ref.receipt_index)
                .ok_or_else(|| session_err("unavailable"))?;
            return Ok(Some((rec.session.clone(), rcpt.clone())));
        }
        Ok(None)
    })? {
        return Ok(no_store_json(
            200,
            &json!({ "view": view_of(&sess, &sess_actor)?, "receipt": rcpt.to_json() }),
        ));
    }

    for inv in &invitees {
        let user_active = state
            .storage
            .find_user_by_id(inv)
            .is_none_or(|u| u.status == "active");
        if !user_active || !members.contains(inv) {
            return Err(session_err("invalid-target"));
        }
    }

    let at = now_iso();
    let initial = create_session_state(&clean_input, &sess_actor, &at)?;
    let state_hash = canonical_sha256(&initial);
    let receipt = WorkSessionReceiptRecord {
        contract: "studio-work-session-receipt-v1".into(),
        actor_user_id: actor.id.clone(),
        operation_id: op_id.to_string(),
        work_id: work_id.to_string(),
        session_id: session_id.to_string(),
        previous_version: 0,
        result_version: 1,
        request_hash: req_hash.clone(),
        state_hash,
    };

    let (final_session, final_receipt) = with_ledger(state, ledger, false, |data| {
        if let Some(op_ref) = data.work_session_op_index.get(&okey) {
            if op_ref.request_hash != req_hash {
                return Err(session_err("idempotency"));
            }
            let rec = data
                .work_sessions
                .get(&skey)
                .ok_or_else(|| session_err("unavailable"))?;
            let rcpt = rec
                .receipts
                .get(op_ref.receipt_index)
                .ok_or_else(|| session_err("unavailable"))?;
            return Ok((rec.session.clone(), rcpt.clone()));
        }
        if data.work_sessions.contains_key(&skey) {
            return Err(session_err("idempotency"));
        }
        let work_total = data.work_sessions.values().filter(|s| s.work_id == work_id).count();
        if work_total >= MAX_SESSIONS_PER_WORK {
            return Err(session_err("capacity"));
        }
        evict_work_session_slot(data)?;
        prune_work_session_op_index(data);
        let seq = data.alloc_seq();
        let op_seq = data.alloc_seq();
        data.work_sessions.insert(
            skey,
            WorkSessionRecord {
                id: session_id.to_string(),
                work_id: work_id.to_string(),
                session: initial.clone(),
                receipts: vec![receipt.clone()],
                seq,
            },
        );
        data.work_session_op_index.insert(
            okey,
            WorkSessionOpRef {
                request_hash: req_hash,
                receipt_index: 0,
                seq: op_seq,
            },
        );
        data.revision = data.revision.saturating_add(1);
        Ok((initial, receipt))
    })?;

    Ok(no_store_json(
        200,
        &json!({ "view": view_of(&final_session, &sess_actor)?, "receipt": final_receipt.to_json() }),
    ))
}

fn get_session(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    session_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (session, sess_actor) = load_session_for_actor(state, ledger, &actor, work_id, session_id)?;
    Ok(no_store_json(200, &view_of(&session, &sess_actor)?))
}

fn command_session(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    session_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let cmd_obj = parse_json_object(req)?;
    let op_id = cmd_obj
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|s| is_work_session_id(s))
        .ok_or_else(|| ApiError::bad_request("operationId 형식이 올바르지 않아요."))?
        .to_string();
    let (sess_actor, _, members) = resolve_session_actor(state, &actor, work_id)?;

    let skey = session_storage_key(work_id, session_id);
    let okey = op_storage_key(work_id, session_id, &actor.id, &op_id);
    let req_hash = canonical_sha256(&json!({
        "workId": work_id,
        "sessionId": session_id,
        "input": Value::Object(cmd_obj.clone()),
    }));

    // Load current session & check replay
    let (current, replay_rcpt) = with_ledger(state, ledger, true, |data| {
        let rec = data
            .work_sessions
            .get(&skey)
            .ok_or_else(|| session_err("not-found"))?;
        if let Some(op_ref) = data.work_session_op_index.get(&okey) {
            if op_ref.request_hash != req_hash {
                return Err(session_err("idempotency"));
            }
            let rcpt = rec
                .receipts
                .get(op_ref.receipt_index)
                .cloned()
                .ok_or_else(|| session_err("unavailable"))?;
            return Ok((rec.session.clone(), Some(rcpt)));
        }
        Ok((rec.session.clone(), None))
    })?;

    let pin = parse_capture_subject(current.get("input")).map_err(|_| session_err("invalid-target"))?;
    verify_pin(state, ledger, work_id, &pin)?;
    if let Some(rcpt) = replay_rcpt {
        return Ok(no_store_json(
            200,
            &json!({ "view": view_of(&current, &sess_actor)?, "receipt": rcpt.to_json() }),
        ));
    }

    let at = now_iso();
    let next = reduce_work_session(&current, &cmd_obj, &sess_actor, &at)?;
    verify_workflow_command_targets(state, ledger, work_id, &pin, &current, &cmd_obj, &members)?;

    let prev_ver = current["version"].as_u64().unwrap_or(1);
    let next_ver = next["version"].as_u64().unwrap_or(prev_ver + 1);
    let receipt = WorkSessionReceiptRecord {
        contract: "studio-work-session-receipt-v1".into(),
        actor_user_id: actor.id.clone(),
        operation_id: op_id,
        work_id: work_id.to_string(),
        session_id: session_id.to_string(),
        previous_version: prev_ver,
        result_version: next_ver,
        request_hash: req_hash.clone(),
        state_hash: canonical_sha256(&next),
    };

    let (final_session, final_receipt) = with_ledger(state, ledger, false, |data| {
        if let Some(op_ref) = data.work_session_op_index.get(&okey) {
            if op_ref.request_hash != req_hash {
                return Err(session_err("idempotency"));
            }
            let rec = data
                .work_sessions
                .get(&skey)
                .ok_or_else(|| session_err("not-found"))?;
            let rcpt = rec
                .receipts
                .get(op_ref.receipt_index)
                .cloned()
                .ok_or_else(|| session_err("unavailable"))?;
            return Ok((rec.session.clone(), rcpt));
        }
        let rec = data
            .work_sessions
            .get_mut(&skey)
            .ok_or_else(|| session_err("not-found"))?;
        if rec.session["version"].as_u64() != Some(prev_ver) {
            return Err(session_err("conflict"));
        }
        rec.session = next.clone();
        let idx = rec.receipts.len();
        rec.receipts.push(receipt.clone());
        prune_work_session_op_index(data);
        let op_seq = data.alloc_seq();
        data.work_session_op_index.insert(
            okey,
            WorkSessionOpRef {
                request_hash: req_hash,
                receipt_index: idx,
                seq: op_seq,
            },
        );
        data.revision = data.revision.saturating_add(1);
        Ok((next, receipt))
    })?;

    Ok(no_store_json(
        200,
        &json!({ "view": view_of(&final_session, &sess_actor)?, "receipt": final_receipt.to_json() }),
    ))
}

fn get_session_resources(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    session_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let offset = parse_offset_query(req)?;
    let (session, _) = load_session_for_actor(state, ledger, &actor, work_id, session_id)?;
    let pin = parse_capture_subject(session.get("input")).map_err(|_| session_err("invalid-target"))?;

    let cap = with_ledger(state, ledger, true, |data| {
        Ok(data
            .attested_captures
            .get(&pin.review_id)
            .filter(|c| c.subject == pin)
            .cloned())
    })?;
    let snapshot = cap
        .as_ref()
        .and_then(|c| load_attested_source_snapshot(state, c).ok());
    let body = build_session_resources(
        work_id,
        session_id,
        &pin,
        cap.as_ref().zip(snapshot.as_ref()),
        offset,
        Vec::new(),
    );
    Ok(no_store_json(200, &body))
}

fn get_session_receipt(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    session_id: &str,
    operation_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (session, sess_actor) = load_session_for_actor(state, ledger, &actor, work_id, session_id)?;
    let skey = session_storage_key(work_id, session_id);
    let receipt = with_ledger(state, ledger, true, |data| {
        let rec = data
            .work_sessions
            .get(&skey)
            .ok_or_else(|| session_err("not-found"))?;
        Ok(rec
            .receipts
            .iter()
            .find(|r| r.actor_user_id == actor.id && r.operation_id == operation_id)
            .map(WorkSessionReceiptRecord::to_json))
    })?;
    Ok(no_store_json(
        200,
        &json!({ "view": view_of(&session, &sess_actor)?, "receipt": receipt }),
    ))
}
