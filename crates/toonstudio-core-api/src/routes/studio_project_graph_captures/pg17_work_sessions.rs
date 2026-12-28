#![forbid(unsafe_code)]
//! 작업 세션(`/api/creator/works/:workId/work-sessions*`, 7개 라우트) PostgreSQL 17 직접 R/W 핸들러.
//!
//! - `pg_rw::studio_project_graph::work_sessions`는 순수 SQL/트랜잭션만 수행하며,
//!   이벤트 체인 리듀싱(`work_session_reducer`), 좌표 매핑(`source_map`),
//!   소재 출처·AI 증빙 투영(`work_session_evidence`)은 기존 순수 함수를 그대로 재사용한다.

use std::collections::HashSet;

use serde_json::{json, Value};

use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, require_pg17_actor, with_no_store_err,
};
use super::source_map::derive_review_page_mapping;
use super::work_session_evidence::project_session_evidence;
use super::work_session_reducer::{
    create_session_state, is_work_session_id, reduce_work_session, session_err, SessionActor,
};
use super::{
    canonical_sha256, check_exact_keys, now_iso, parse_capture_subject, require_bounded_str,
    CaptureSubject,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::studio_project_graph::work_sessions::{
    self as pg_ws, LoadedWorkSessionRaw, SessionMutationTarget, WorkSessionActorPerm,
    WORK_SESSION_DEVICE, WORK_SESSION_EVENT_CONTRACT, WORK_SESSION_RECEIPT_CONTRACT,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{ApiError, RequestContext};

fn ws_err_no_store(code: &str) -> ApiError {
    with_no_store_err(session_err(code))
}

fn require_ws_id<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    if !is_work_session_id(raw) {
        return Err(with_no_store_err(ApiError::bad_request(&format!(
            "{label} 형식이 올바르지 않아요."
        ))));
    }
    Ok(raw)
}

fn parse_offset_query(req: &HttpRequest) -> Result<usize, ApiError> {
    for k in req.query.keys() {
        if k != "offset" {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 쿼리 파라미터예요.",
            )));
        }
    }
    match req.query_first("offset") {
        None => Ok(0),
        Some(raw) => raw
            .parse::<usize>()
            .ok()
            .filter(|&v| v <= 99_999)
            .ok_or_else(|| {
                with_no_store_err(ApiError::bad_request("offset은 0~99999 사이 정수여야 해요."))
            }),
    }
}

fn subject_to_pin(s: &CaptureSubject) -> CaptureSubjectPin {
    CaptureSubjectPin {
        schema_version: s.schema_version,
        work_id: s.work_id.clone(),
        project_id: s.project_id.clone(),
        artifact_id: s.artifact_id.clone(),
        review_id: s.review_id.clone(),
        revision_id: s.revision_id.clone(),
        root_graph_hash: s.root_graph_hash.clone(),
    }
}

fn api_err_to_pg(err: ApiError) -> PgRwError {
    let code = err
        .body
        .get("code")
        .and_then(Value::as_str)
        .map(str::to_string);
    let msg = err
        .body
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("현재 작업 세션의 권한, 입력본과 버전을 다시 확인하세요.")
        .to_string();
    match err.status {
        401 => PgRwError::Unauthorized(msg),
        403 => PgRwError::Forbidden(msg),
        404 => PgRwError::NotFound(msg),
        400 => PgRwError::BadRequest(msg),
        503 => PgRwError::Unavailable(msg),
        _ => PgRwError::Conflict {
            code,
            message: msg,
            details: None,
        },
    }
}

fn map_ws_pg_err(err: PgRwError) -> ApiError {
    if let PgRwError::Conflict {
        code: Some(ref c), ..
    } = err
    {
        if let Some(short) = c.strip_prefix("studio_work_session_") {
            return ws_err_no_store(short);
        }
    }
    if let PgRwError::Forbidden(ref m) = err {
        if m == "studio_work_session_forbidden" {
            return ws_err_no_store("forbidden");
        }
    }
    if let PgRwError::NotFound(ref m) = err {
        if m == "studio_work_session_not-found" {
            return ws_err_no_store("not-found");
        }
    }
    if let PgRwError::Unavailable(ref m) = err {
        if m == "studio_work_session_unavailable" {
            return ws_err_no_store("unavailable");
        }
    }
    map_pg_err(err)
}

fn session_view(session: &Value, perm: &WorkSessionActorPerm) -> Result<Value, ApiError> {
    let created_by = session["createdBy"].as_str().unwrap_or("");
    let invited = session["invitedUserIds"]
        .as_array()
        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(perm.user_id.as_str())));
    if created_by != perm.user_id && !invited {
        return Err(ws_err_no_store("forbidden"));
    }
    Ok(json!({
        "session": session,
        "capabilities": {
            "edit": perm.can_edit && created_by == perm.user_id,
            "comment": perm.can_comment,
        }
    }))
}

fn replay_events(
    work_id: &str,
    expected_session_id: Option<&str>,
    raw: &LoadedWorkSessionRaw,
) -> Result<(Value, Vec<Value>), ApiError> {
    let mut state: Option<Value> = None;
    let mut prev_rev: Option<&str> = None;
    let mut receipts = Vec::with_capacity(raw.events.len());
    let proj_scope = canonical_sha256(&json!({ "projectId": raw.project_id }));

    for (idx, ev) in raw.events.iter().enumerate() {
        let seq = (idx as i64) + 1;
        let event_obj = ev.operation.as_object().ok_or_else(|| ws_err_no_store("unavailable"))?;
        let ev_contract = event_obj.get("contract").and_then(Value::as_str);
        let ev_type = event_obj.get("type").and_then(Value::as_str).unwrap_or("");
        let ev_work = event_obj.get("workId").and_then(Value::as_str);
        let ev_sid = event_obj.get("sessionId").and_then(Value::as_str).unwrap_or("");
        let ev_at = event_obj.get("at").and_then(Value::as_str).unwrap_or("");
        let ev_key = event_obj.get("idempotencyKeyHash").and_then(Value::as_str).unwrap_or("");
        let ev_actor_obj = event_obj.get("actor").and_then(Value::as_object).ok_or_else(|| ws_err_no_store("unavailable"))?;
        let ev_actor_uid = ev_actor_obj.get("userId").and_then(Value::as_str).unwrap_or("");
        let ev_actor = SessionActor {
            user_id: ev_actor_uid.to_string(),
            can_edit: ev_actor_obj.get("canEdit").and_then(Value::as_bool).unwrap_or(false),
            can_comment: ev_actor_obj.get("canComment").and_then(Value::as_bool).unwrap_or(false),
        };
        let ev_input = event_obj.get("input").ok_or_else(|| ws_err_no_store("unavailable"))?;
        let op_id = ev_input.get("operationId").and_then(Value::as_str).unwrap_or("");
        let receipt = ev.receipt_response.as_ref().ok_or_else(|| ws_err_no_store("unavailable"))?;
        let rc_obj = receipt.as_object().ok_or_else(|| ws_err_no_store("unavailable"))?;
        let expected_key = pg_ws::session_receipt_key_for(work_id, ev_sid, ev_actor_uid, op_id);
        let expected_req_hash = canonical_sha256(&json!({
            "workId": work_id, "sessionId": ev_sid, "input": ev_input
        }));
        let ev_at_ms = parse_iso8601_ms(ev_at);
        let created_ms = parse_iso8601_ms(&ev.created_at);
        let issued_ms = parse_iso8601_ms(&ev.issued_at);

        if ev_contract != Some(WORK_SESSION_EVENT_CONTRACT)
            || ev_work != Some(work_id)
            || expected_session_id.is_some_and(|s| s != ev_sid)
            || ev.sequence != seq
            || canonical_sha256(&ev.scope) != proj_scope
            || ev.actor_user_id.as_deref() != Some(ev_actor_uid)
            || ev.receipt_actor.as_deref() != Some(ev_actor_uid)
            || ev.created_by.as_deref() != Some(ev_actor_uid)
            || ev.device_id != WORK_SESSION_DEVICE
            || ev.revision_device != WORK_SESSION_DEVICE
            || ev.revision_kind != "checkpoint"
            || ev.command_type != format!("studio.work-session.{ev_type}")
            || ev_at_ms.is_none()
            || ev_at_ms != created_ms
            || ev_at_ms != issued_ms
            || ev.operation_first != Some(seq)
            || ev.operation_last != Some(seq)
            || ev.parent_count != 1
            || ev.parent_revision_id.as_deref() != Some(ev.base_revision_id.as_str())
            || prev_rev.is_some_and(|p| p != ev.base_revision_id.as_str())
            || ev_key != expected_key
            || ev.payload_hash != canonical_sha256(ev_input)
            || ev.receipt_request_hash.as_deref() != Some(expected_req_hash.as_str())
            || rc_obj.get("contract").and_then(Value::as_str) != Some(WORK_SESSION_RECEIPT_CONTRACT)
            || rc_obj.get("requestHash").and_then(Value::as_str) != Some(expected_req_hash.as_str())
            || rc_obj.get("actorUserId").and_then(Value::as_str) != Some(ev_actor_uid)
            || rc_obj.get("operationId").and_then(Value::as_str) != Some(op_id)
            || rc_obj.get("workId").and_then(Value::as_str) != Some(work_id)
            || rc_obj.get("sessionId").and_then(Value::as_str) != Some(ev_sid)
            || rc_obj.get("previousVersion").and_then(Value::as_i64) != Some(seq - 1)
            || rc_obj.get("resultVersion").and_then(Value::as_i64) != Some(seq)
        {
            return Err(ws_err_no_store("unavailable"));
        }

        let next_state = if idx == 0 {
            if ev_type != "create" || ev_input.get("id").and_then(Value::as_str) != Some(ev_sid) {
                return Err(ws_err_no_store("unavailable"));
            }
            create_session_state(ev_input, &ev_actor, ev_at).map_err(|_| ws_err_no_store("unavailable"))?
        } else {
            let Some(ref cur) = state else { return Err(ws_err_no_store("unavailable")) };
            let Some(cmd_map) = ev_input.as_object() else { return Err(ws_err_no_store("unavailable")) };
            if ev_type != "command" {
                return Err(ws_err_no_store("unavailable"));
            }
            reduce_work_session(cur, cmd_map, &ev_actor, ev_at)
                .map_err(|_| ws_err_no_store("unavailable"))?
        };
        let state_hash = canonical_sha256(&next_state);
        if next_state["workId"].as_str() != Some(work_id)
            || next_state["input"]["projectId"].as_str() != Some(raw.project_id.as_str())
            || state_hash != ev.root_graph_hash
            || rc_obj.get("stateHash").and_then(Value::as_str) != Some(state_hash.as_str())
        {
            return Err(ws_err_no_store("unavailable"));
        }
        state = Some(next_state);
        receipts.push(receipt.clone());
        prev_rev = Some(&ev.result_revision_id);
    }
    let final_state = state.ok_or_else(|| ws_err_no_store("unavailable"))?;
    Ok((final_state, receipts))
}

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions"]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            list_sessions(pool, req, &actor.id, wid).map(Some)
        }
        (HttpMethod::Post, ["works", _, "work-sessions"]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            create_session(pool, req, &actor.id, wid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            let sid = require_ws_id(sub_o[3], "sessionId")?;
            get_session(pool, &actor.id, wid, sid).map(Some)
        }
        (HttpMethod::Post, ["works", _, "work-sessions", _, "commands"]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            let sid = require_ws_id(sub_o[3], "sessionId")?;
            command_session(pool, req, &actor.id, wid, sid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "resources"]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            let sid = require_ws_id(sub_o[3], "sessionId")?;
            get_resources(pool, req, &actor.id, wid, sid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "operations", _]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            let sid = require_ws_id(sub_o[3], "sessionId")?;
            let oid = require_ws_id(sub_o[5], "operationId")?;
            get_receipt(pool, &actor.id, wid, sid, oid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "evidence"]) => {
            let actor = require_pg17_actor(ctx)?;
            let wid = require_ws_id(sub_o[1], "workId")?;
            let sid = require_ws_id(sub_o[3], "sessionId")?;
            get_evidence(pool, req, &actor.id, wid, sid).map(Some)
        }
        _ => Ok(None),
    }
}

fn list_sessions(pool: &PgRwPool, req: &HttpRequest, actor_id: &str, wid: &str) -> Result<HttpResponse, ApiError> {
    for k in req.query.keys() {
        if k != "cursor" {
            return Err(with_no_store_err(ApiError::bad_request("허용되지 않은 쿼리 파라미터예요.")));
        }
    }
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(c) if is_work_session_id(c) => Some(c),
        _ => return Err(with_no_store_err(ApiError::bad_request("cursor 형식이 올바르지 않아요."))),
    };
    let (perm, raws, next_cursor) =
        pg_ws::list_work_sessions_raw(pool, actor_id, wid, cursor).map_err(map_ws_pg_err)?;
    let mut items = Vec::with_capacity(raws.len());
    for raw in &raws {
        let (state, _) = replay_events(wid, None, raw)?;
        items.push(session_view(&state, &perm)?);
    }
    Ok(no_store_json(200, &json!({ "items": items, "nextCursor": next_cursor })))
}

fn create_session(pool: &PgRwPool, req: &HttpRequest, actor_id: &str, wid: &str) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["operationId", "id", "title", "purpose", "kind", "input", "invitedUserIds"])
        .map_err(with_no_store_err)?;
    let op_id = obj.get("operationId").and_then(Value::as_str).filter(|s| is_work_session_id(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("operationId 형식이 올바르지 않아요.")))?;
    let sid = obj.get("id").and_then(Value::as_str).filter(|s| is_work_session_id(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("id 형식이 올바르지 않아요.")))?;
    let title = require_bounded_str(&obj, "title", 1, 160).map_err(with_no_store_err)?;
    let purpose = require_bounded_str(&obj, "purpose", 1, 1_000).map_err(with_no_store_err)?;
    let kind = obj.get("kind").and_then(Value::as_str)
        .filter(|s| matches!(*s, "review" | "storyboard" | "reading" | "material-choice" | "scene-review" | "mentoring"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("kind 값이 올바르지 않아요.")))?;
    let subject = parse_capture_subject(obj.get("input")).map_err(with_no_store_err)?;
    let inv_arr = obj.get("invitedUserIds").and_then(Value::as_array).filter(|a| a.len() <= 24)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("invitedUserIds 형식이 올바르지 않아요.")))?;
    let mut invitees = Vec::with_capacity(inv_arr.len());
    let mut seen = HashSet::new();
    for v in inv_arr {
        let s = v.as_str().filter(|s| is_work_session_id(s))
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("invitedUserIds 항목이 올바르지 않아요.")))?;
        if !seen.insert(s) {
            return Err(with_no_store_err(ApiError::bad_request("invitedUserIds에 중복이 있어요.")));
        }
        invitees.push(s.to_string());
    }
    let clean_input = json!({
        "operationId": op_id, "id": sid, "title": title, "purpose": purpose,
        "kind": kind, "input": subject.to_json(), "invitedUserIds": invitees,
    });
    let req_hash = canonical_sha256(&json!({ "workId": wid, "sessionId": sid, "input": clean_input }));
    let at = now_iso();
    let pin = subject_to_pin(&subject);
    let clean_for_closure = clean_input.clone();
    let at_for_closure = at.clone();
    let (perm, replay_raw, payload) = pg_ws::create_work_session_tx(
        pool,
        pg_ws::CreateWorkSessionInput {
            actor_id,
            work_id: wid,
            session_id: sid,
            op_id,
            title: &title,
            pin: &pin,
            invitees: &invitees,
            input_json: &clean_input,
            req_hash: &req_hash,
            at: &at,
        },
        move |p| {
            let sa = SessionActor { user_id: p.user_id.clone(), can_edit: p.can_edit, can_comment: p.can_comment };
            create_session_state(&clean_for_closure, &sa, &at_for_closure).map_err(api_err_to_pg)
        },
    ).map_err(map_ws_pg_err)?;
    let (state, receipt) = if let Some(ref raw) = replay_raw {
        let (st, _) = replay_events(wid, Some(sid), raw)?;
        (st, payload)
    } else {
        (payload["state"].clone(), payload["receipt"].clone())
    };
    Ok(no_store_json(200, &json!({ "view": session_view(&state, &perm)?, "receipt": receipt })))
}

fn get_session(pool: &PgRwPool, actor_id: &str, wid: &str, sid: &str) -> Result<HttpResponse, ApiError> {
    let (perm, raw) = pg_ws::load_work_session_raw(pool, actor_id, wid, sid).map_err(map_ws_pg_err)?;
    let (state, _) = replay_events(wid, Some(sid), &raw)?;
    Ok(no_store_json(200, &session_view(&state, &perm)?))
}

fn extract_targets(current: &Value, cmd: &serde_json::Map<String, Value>) -> Result<SessionMutationTarget, ApiError> {
    let action = cmd.get("action").and_then(Value::as_str).unwrap_or("");
    let mut result_type = None;
    let mut result_id = None;
    let mut result_review_pin = None;
    let mut material_asset = None;
    let mut agenda_source = None;
    if action == "attach-result" {
        if let Some(res_obj) = cmd.get("result").and_then(Value::as_object) {
            let rt = res_obj.get("type").and_then(Value::as_str).unwrap_or("");
            result_type = Some(rt.to_string());
            if rt == "review" {
                let s = parse_capture_subject(res_obj.get("subject"))?;
                result_review_pin = Some(subject_to_pin(&s));
            } else {
                result_id = res_obj.get("id").and_then(Value::as_str).map(str::to_string);
            }
        }
    }
    if action == "agenda-add" {
        agenda_source = cmd.get("item").and_then(|i| i.get("source")).cloned();
    }
    if action == "material-propose" {
        if let Some(a) = cmd.get("candidate").and_then(|c| c.get("asset")).and_then(Value::as_object) {
            material_asset = Some((
                a.get("assetId").and_then(Value::as_str).unwrap_or("").to_string(),
                a.get("sha256").and_then(Value::as_str).unwrap_or("").to_string(),
                a.get("elementType").and_then(Value::as_str).unwrap_or("").to_string(),
            ));
        }
    }
    if matches!(action, "material-vote" | "material-decide") {
        if let Some(cid) = cmd.get("candidateId").and_then(Value::as_str) {
            let cand = current.get("workflow").and_then(|w| w.get("materialCandidates"))
                .and_then(Value::as_array)
                .and_then(|arr| arr.iter().find(|c| c["id"].as_str() == Some(cid)))
                .ok_or_else(|| ws_err_no_store("invalid-target"))?;
            let a = cand.get("asset").and_then(Value::as_object).ok_or_else(|| ws_err_no_store("invalid-target"))?;
            material_asset = Some((
                a.get("assetId").and_then(Value::as_str).unwrap_or("").to_string(),
                a.get("sha256").and_then(Value::as_str).unwrap_or("").to_string(),
                a.get("elementType").and_then(Value::as_str).unwrap_or("").to_string(),
            ));
        }
    }
    let assigned_user_id = match action {
        "agenda-add" => cmd.get("item").and_then(|i| i.get("assignedUserId")).and_then(Value::as_str).map(str::to_string),
        "agenda-edit" => cmd.get("assignedUserId").and_then(Value::as_str).map(str::to_string),
        "reader" => cmd.get("userId").and_then(Value::as_str).map(str::to_string),
        "agenda-focus" => cmd.get("itemId").and_then(Value::as_str).and_then(|iid| {
            current.get("workflow").and_then(|w| w.get("agenda")).and_then(Value::as_array)
                .and_then(|arr| arr.iter().find(|e| e["id"].as_str() == Some(iid)))
                .and_then(|e| e["assignedUserId"].as_str()).map(str::to_string)
        }),
        _ => None,
    };
    Ok(SessionMutationTarget { result_type, result_id, result_review_pin, material_asset, assigned_user_id, agenda_source })
}

fn command_session(pool: &PgRwPool, req: &HttpRequest, actor_id: &str, wid: &str, sid: &str) -> Result<HttpResponse, ApiError> {
    let cmd_obj = parse_json_object_no_store(req)?;
    let op_id = cmd_obj.get("operationId").and_then(Value::as_str).filter(|s| is_work_session_id(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("operationId 형식이 올바르지 않아요.")))?
        .to_string();
    let cmd_val = Value::Object(cmd_obj.clone());
    let req_hash = canonical_sha256(&json!({ "workId": wid, "sessionId": sid, "input": cmd_val }));
    let at = now_iso();
    let wid_s = wid.to_string();
    let sid_s = sid.to_string();
    let at_s = at.clone();
    let (perm, state, receipt) = pg_ws::run_work_session_command_tx(
        pool,
        pg_ws::RunWorkSessionCommandInput {
            actor_id,
            work_id: wid,
            session_id: sid,
            op_id: &op_id,
            cmd_json: &cmd_val,
            req_hash: &req_hash,
            at: &at,
        },
        move |p, raw, is_replay| {
            let (cur_state, _) = replay_events(&wid_s, Some(&sid_s), raw).map_err(api_err_to_pg)?;
            let subj = parse_capture_subject(cur_state.get("input")).map_err(|_| api_err_to_pg(ws_err_no_store("invalid-target")))?;
            let pin = subject_to_pin(&subj);
            if is_replay {
                return Ok((
                    pin,
                    cur_state,
                    SessionMutationTarget {
                        result_type: None,
                        result_id: None,
                        result_review_pin: None,
                        material_asset: None,
                        assigned_user_id: None,
                        agenda_source: None,
                    },
                ));
            }
            let sa = SessionActor { user_id: p.user_id.clone(), can_edit: p.can_edit, can_comment: p.can_comment };
            let next_state = reduce_work_session(&cur_state, &cmd_obj, &sa, &at_s).map_err(api_err_to_pg)?;
            let targets = extract_targets(&cur_state, &cmd_obj).map_err(api_err_to_pg)?;
            Ok((pin, next_state, targets))
        },
    ).map_err(map_ws_pg_err)?;
    Ok(no_store_json(200, &json!({ "view": session_view(&state, &perm)?, "receipt": receipt })))
}

fn get_resources(pool: &PgRwPool, req: &HttpRequest, actor_id: &str, wid: &str, sid: &str) -> Result<HttpResponse, ApiError> {
    let offset = parse_offset_query(req)?;
    let (perm, raw) = pg_ws::load_work_session_raw(pool, actor_id, wid, sid).map_err(map_ws_pg_err)?;
    let (session, _) = replay_events(wid, Some(sid), &raw)?;
    let _ = session_view(&session, &perm)?;
    let subj = parse_capture_subject(session.get("input")).map_err(|_| ws_err_no_store("invalid-target"))?;
    let pin = subject_to_pin(&subj);
    let (_, _, cap, assets) = pg_ws::load_session_capture_and_assets_ro(pool, actor_id, wid, sid, &pin, true).map_err(map_ws_pg_err)?;
    let mut pages = Vec::new();
    let mut next_page_offset = None;
    let source_status = if let Some(ref c) = cap {
        let slice = c.page_rasters.get(offset..c.page_rasters.len().min(offset + 25)).unwrap_or(&[]);
        for r in slice {
            let mapping = derive_review_page_mapping(&c.source_snapshot, c.source_server_revision, &pin.root_graph_hash, r.ordinal, r.width as u32, r.height as u32);
            if mapping["status"].as_str() != Some("mapped") { continue; }
            let Some(frames) = mapping["page"]["frames"].as_array().filter(|a| a.len() <= 1_000) else { continue };
            let frame_ids: Vec<Value> = frames.iter().filter_map(|f| f["id"].as_str().map(|s| json!(s))).collect();
            let preview_cursor = r.ordinal.checked_sub(1).and_then(|prev| c.page_rasters.get(prev)).map(|p| format!("{}.{}", p.ordinal, p.sha256));
            pages.push(json!({
                "source": {
                    "version": 1,
                    "sourceServerRevision": mapping["sourceServerRevision"],
                    "sourceContentDigest": mapping["sourceContentDigest"],
                    "pageOrdinal": mapping["page"]["ordinal"],
                    "pageId": mapping["page"]["id"],
                },
                "title": format!("Page {}", r.ordinal + 1),
                "frameIds": frame_ids,
                "previewCursor": preview_cursor,
            }));
        }
        if offset + 25 < c.page_rasters.len() { next_page_offset = Some(offset + 25); }
        "mapped"
    } else {
        "unavailable"
    };
    Ok(no_store_json(200, &json!({
        "workId": wid, "sessionId": sid, "inputDigest": pin.root_graph_hash,
        "expiresAt": format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000)),
        "sourceStatus": source_status, "pages": pages, "nextPageOffset": next_page_offset, "assets": assets,
    })))
}

fn get_receipt(pool: &PgRwPool, actor_id: &str, wid: &str, sid: &str, oid: &str) -> Result<HttpResponse, ApiError> {
    let (perm, raw) = pg_ws::load_work_session_raw(pool, actor_id, wid, sid).map_err(map_ws_pg_err)?;
    let (session, receipts) = replay_events(wid, Some(sid), &raw)?;
    let view = session_view(&session, &perm)?;
    let receipt = receipts.into_iter().find(|r| {
        r.get("actorUserId").and_then(Value::as_str) == Some(actor_id)
            && r.get("operationId").and_then(Value::as_str) == Some(oid)
    });
    Ok(no_store_json(200, &json!({ "view": view, "receipt": receipt })))
}

fn get_evidence(pool: &PgRwPool, req: &HttpRequest, actor_id: &str, wid: &str, sid: &str) -> Result<HttpResponse, ApiError> {
    let offset = parse_offset_query(req)?;
    let (perm, raw) = pg_ws::load_work_session_raw(pool, actor_id, wid, sid).map_err(map_ws_pg_err)?;
    let (session, _) = replay_events(wid, Some(sid), &raw)?;
    let _ = session_view(&session, &perm)?;
    let subj = parse_capture_subject(session.get("input")).map_err(|_| ws_err_no_store("invalid-target"))?;
    let pin = subject_to_pin(&subj);
    let (_, _, cap, _) = pg_ws::load_session_capture_and_assets_ro(pool, actor_id, wid, sid, &pin, false).map_err(map_ws_pg_err)?;
    let (evidence, next_offset) = if let Some(ref c) = cap {
        let slice = c.page_rasters.get(offset..c.page_rasters.len().min(offset + 25)).unwrap_or(&[]);
        let mappings: Vec<(usize, Value)> = slice.iter().map(|r| {
            let m = derive_review_page_mapping(&c.source_snapshot, c.source_server_revision, &pin.root_graph_hash, r.ordinal, r.width as u32, r.height as u32);
            (r.ordinal, m)
        }).collect();
        let proj = project_session_evidence(&c.source_snapshot, &mappings, &pin.root_graph_hash, c.source_server_revision);
        let next = (offset + 25 < c.page_rasters.len()).then_some(offset + 25);
        (proj, next)
    } else {
        (Value::Null, None)
    };
    let mut res = no_store_json(200, &json!({
        "workId": wid, "sessionId": sid, "inputDigest": pin.root_graph_hash, "offset": offset,
        "expiresAt": format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000)),
        "evidence": evidence, "nextOffset": next_offset,
    }));
    res.set_header("Referrer-Policy", "no-referrer");
    Ok(res)
}
