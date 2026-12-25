#![forbid(unsafe_code)]
//! 스튜디오 작업 세션 안건·소재 선택 워크플로 커맨드, 대상 검증, 리소스 투영.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use super::ledger_guard::load_attested_source_snapshot;
use super::source_map::{derive_review_page_mapping, validate_review_spatial_anchor};
use super::work_session_reducer::{
    check_session_budget, contains_str, is_work_session_id, optional_nullable_id,
    parse_material_asset, parse_source_ref, req_trimmed_allow_empty, require_id_field,
    session_err, SessionActor,
};
use super::work_sessions::verify_pin;
use super::{
    check_exact_keys, parse_capture_subject, require_bounded_str, with_ledger,
    AttestedCaptureRecord, CaptureSubject, StudioProjectGraphCapturesLedger,
};

fn empty_workflow() -> Value {
    json!({
        "version": 1,
        "agenda": [],
        "retiredAgendaIds": [],
        "activeAgendaItemId": null,
        "materialCandidates": [],
        "materialVotes": [],
        "materialDecisions": [],
    })
}

pub(super) fn reduce_workflow(
    current: &Value,
    cmd: &Map<String, Value>,
    action: &str,
    actor: &SessionActor,
    host: bool,
    at: &str,
) -> Result<Value, ApiError> {
    if !contains_str(&current["participantUserIds"], &actor.user_id) || !actor.can_comment {
        return Err(session_err("forbidden"));
    }
    let kind = current["kind"].as_str().unwrap_or("");
    let status = current["status"].as_str().unwrap_or("");
    if action.starts_with("agenda-") {
        if !host {
            return Err(session_err("forbidden"));
        }
        if !matches!(
            kind,
            "storyboard" | "reading" | "scene-review" | "mentoring" | "review"
        ) {
            return Err(session_err("invalid-transition"));
        }
    } else if kind != "material-choice" {
        return Err(session_err("invalid-transition"));
    }

    let mut wf = current.get("workflow").cloned().unwrap_or_else(empty_workflow);
    let mut reader_uid = current["readerUserId"].clone();
    let selected: Option<String> = wf["materialDecisions"]
        .as_array()
        .and_then(|a| a.last())
        .and_then(|d| d["candidateId"].as_str())
        .map(str::to_string);

    let ensure_assignee = |uid: Option<&str>| -> Result<(), ApiError> {
        if let Some(u) = uid {
            if !contains_str(&current["participantUserIds"], u) {
                return Err(session_err("invalid-target"));
            }
        }
        Ok(())
    };

    match action {
        "agenda-add" => {
            check_exact_keys(cmd, &["operationId", "expectedVersion", "action", "item"])?;
            let item_obj = cmd
                .get("item")
                .and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("item 객체가 필요해요."))?;
            check_exact_keys(
                item_obj,
                &["id", "source", "title", "purpose", "dialogue", "assignedUserId"],
            )?;
            let iid = require_id_field(item_obj, "id")?;
            let src = parse_source_ref(item_obj.get("source"))?;
            if src["sourceContentDigest"].as_str() != current["input"]["rootGraphHash"].as_str() {
                return Err(session_err("invalid-target"));
            }
            let title = require_bounded_str(item_obj, "title", 1, 160)?;
            let purpose = req_trimmed_allow_empty(item_obj, "purpose", 1_000)?;
            let dialogue = req_trimmed_allow_empty(item_obj, "dialogue", 4_000)?;
            let assigned = optional_nullable_id(item_obj, "assignedUserId")?;
            ensure_assignee(assigned.as_deref())?;
            let retired = wf["retiredAgendaIds"].as_array().expect("array");
            let agenda = wf["agenda"].as_array().expect("array");
            if agenda.len() >= 32 {
                return Err(session_err("capacity"));
            }
            if retired.iter().any(|v| v.as_str() == Some(iid.as_str()))
                || agenda.iter().any(|e| e["id"].as_str() == Some(iid.as_str()))
            {
                return Err(session_err("invalid-target"));
            }
            wf["agenda"].as_array_mut().expect("array").push(json!({
                "id": iid,
                "source": src,
                "title": title,
                "purpose": purpose,
                "dialogue": dialogue,
                "assignedUserId": assigned,
                "revision": 1,
                "createdBy": actor.user_id,
                "createdAt": at,
                "updatedBy": actor.user_id,
                "updatedAt": at,
                "outcome": null,
            }));
        }
        "agenda-edit" => {
            check_exact_keys(
                cmd,
                &[
                    "operationId",
                    "expectedVersion",
                    "action",
                    "itemId",
                    "expectedItemRevision",
                    "title",
                    "purpose",
                    "dialogue",
                    "assignedUserId",
                ],
            )?;
            let item_id = require_id_field(cmd, "itemId")?;
            let exp_rev = cmd
                .get("expectedItemRevision")
                .and_then(Value::as_u64)
                .filter(|&v| v >= 1)
                .ok_or_else(|| ApiError::bad_request("expectedItemRevision이 올바르지 않아요."))?;
            let title = require_bounded_str(cmd, "title", 1, 160)?;
            let purpose = req_trimmed_allow_empty(cmd, "purpose", 1_000)?;
            let dialogue = req_trimmed_allow_empty(cmd, "dialogue", 4_000)?;
            let assigned = optional_nullable_id(cmd, "assignedUserId")?;
            ensure_assignee(assigned.as_deref())?;
            let is_active = wf["activeAgendaItemId"].as_str() == Some(item_id.as_str());
            let entry = wf["agenda"]
                .as_array_mut()
                .expect("array")
                .iter_mut()
                .find(|e| e["id"].as_str() == Some(item_id.as_str()))
                .ok_or_else(|| session_err("invalid-target"))?;
            if entry["revision"].as_u64() != Some(exp_rev) {
                return Err(session_err("conflict"));
            }
            if !entry["outcome"].is_null() {
                return Err(session_err("invalid-transition"));
            }
            entry["revision"] = json!(exp_rev + 1);
            entry["title"] = json!(title);
            entry["purpose"] = json!(purpose);
            entry["dialogue"] = json!(dialogue);
            entry["assignedUserId"] = assigned.as_ref().map(|u| json!(u)).unwrap_or(Value::Null);
            entry["updatedBy"] = json!(actor.user_id);
            entry["updatedAt"] = json!(at);
            if kind == "reading" && is_active {
                reader_uid = assigned.map(|u| json!(u)).unwrap_or(Value::Null);
            }
        }
        "agenda-remove" => {
            check_exact_keys(
                cmd,
                &[
                    "operationId",
                    "expectedVersion",
                    "action",
                    "itemId",
                    "expectedItemRevision",
                ],
            )?;
            let item_id = require_id_field(cmd, "itemId")?;
            let exp_rev = cmd
                .get("expectedItemRevision")
                .and_then(Value::as_u64)
                .filter(|&v| v >= 1)
                .ok_or_else(|| ApiError::bad_request("expectedItemRevision이 올바르지 않아요."))?;
            let (cur_rev, has_outcome) = {
                let entry = wf["agenda"]
                    .as_array()
                    .expect("array")
                    .iter()
                    .find(|e| e["id"].as_str() == Some(item_id.as_str()))
                    .ok_or_else(|| session_err("invalid-target"))?;
                (entry["revision"].as_u64(), !entry["outcome"].is_null())
            };
            if cur_rev != Some(exp_rev) {
                return Err(session_err("conflict"));
            }
            if status == "active" || has_outcome {
                return Err(session_err("invalid-transition"));
            }
            let retired = wf["retiredAgendaIds"].as_array_mut().expect("array");
            if retired.len() >= 128 {
                return Err(session_err("capacity"));
            }
            retired.push(json!(item_id));
            wf["agenda"]
                .as_array_mut()
                .expect("array")
                .retain(|e| e["id"].as_str() != Some(item_id.as_str()));
            if wf["activeAgendaItemId"].as_str() == Some(item_id.as_str()) {
                wf["activeAgendaItemId"] = Value::Null;
                if kind == "reading" {
                    reader_uid = Value::Null;
                }
            }
        }
        "agenda-reorder" => {
            check_exact_keys(
                cmd,
                &["operationId", "expectedVersion", "action", "expectedOrder", "itemIds"],
            )?;
            let parse_ids = |k: &str| -> Result<Vec<String>, ApiError> {
                let arr = cmd
                    .get(k)
                    .and_then(Value::as_array)
                    .filter(|a| a.len() <= 32)
                    .ok_or_else(|| ApiError::bad_request(&format!("{k} 배열이 올바르지 않아요.")))?;
                arr.iter()
                    .map(|v| {
                        v.as_str()
                            .filter(|s| is_work_session_id(s))
                            .map(str::to_string)
                            .ok_or_else(|| {
                                ApiError::bad_request(&format!("{k} 항목이 올바르지 않아요."))
                            })
                    })
                    .collect()
            };
            let exp_order = parse_ids("expectedOrder")?;
            let new_ids = parse_ids("itemIds")?;
            let cur_order: Vec<String> = wf["agenda"]
                .as_array()
                .expect("array")
                .iter()
                .filter_map(|e| e["id"].as_str().map(str::to_string))
                .collect();
            if exp_order != cur_order {
                return Err(session_err("conflict"));
            }
            let unique: HashSet<&String> = new_ids.iter().collect();
            if unique.len() != cur_order.len()
                || new_ids.len() != cur_order.len()
                || !new_ids.iter().all(|id| cur_order.contains(id))
            {
                return Err(session_err("invalid-target"));
            }
            let old = wf["agenda"].as_array().cloned().unwrap_or_default();
            let reordered: Vec<Value> = new_ids
                .iter()
                .filter_map(|id| {
                    old.iter()
                        .find(|e| e["id"].as_str() == Some(id.as_str()))
                        .cloned()
                })
                .collect();
            wf["agenda"] = Value::Array(reordered);
        }
        "agenda-focus" => {
            check_exact_keys(cmd, &["operationId", "expectedVersion", "action", "itemId"])?;
            if status != "active" {
                return Err(session_err("invalid-transition"));
            }
            let item_id = optional_nullable_id(cmd, "itemId")?;
            let assigned = if let Some(ref iid) = item_id {
                let found = wf["agenda"]
                    .as_array()
                    .expect("array")
                    .iter()
                    .find(|e| e["id"].as_str() == Some(iid.as_str()))
                    .ok_or_else(|| session_err("invalid-target"))?;
                found["assignedUserId"].as_str().map(str::to_string)
            } else {
                None
            };
            ensure_assignee(assigned.as_deref())?;
            wf["activeAgendaItemId"] = item_id.map(|s| json!(s)).unwrap_or(Value::Null);
            if kind == "reading" {
                reader_uid = assigned.map(|s| json!(s)).unwrap_or(Value::Null);
            }
        }
        "agenda-conclude" => {
            check_exact_keys(
                cmd,
                &[
                    "operationId",
                    "expectedVersion",
                    "action",
                    "itemId",
                    "expectedItemRevision",
                    "body",
                ],
            )?;
            if status != "active" {
                return Err(session_err("invalid-transition"));
            }
            let item_id = require_id_field(cmd, "itemId")?;
            let exp_rev = cmd
                .get("expectedItemRevision")
                .and_then(Value::as_u64)
                .filter(|&v| v >= 1)
                .ok_or_else(|| ApiError::bad_request("expectedItemRevision이 올바르지 않아요."))?;
            let body = require_bounded_str(cmd, "body", 1, 2_000)?;
            let entry = wf["agenda"]
                .as_array_mut()
                .expect("array")
                .iter_mut()
                .find(|e| e["id"].as_str() == Some(item_id.as_str()))
                .ok_or_else(|| session_err("invalid-target"))?;
            if entry["revision"].as_u64() != Some(exp_rev) {
                return Err(session_err("conflict"));
            }
            if !entry["outcome"].is_null() {
                return Err(session_err("invalid-transition"));
            }
            entry["outcome"] = json!({ "authorUserId": actor.user_id, "at": at, "body": body });
        }
        "material-propose" => {
            check_exact_keys(cmd, &["operationId", "expectedVersion", "action", "candidate"])?;
            if selected.is_some() {
                return Err(session_err("invalid-transition"));
            }
            let c_obj = cmd
                .get("candidate")
                .and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("candidate 객체가 필요해요."))?;
            check_exact_keys(c_obj, &["id", "asset", "title", "rationale", "usageConditions"])?;
            let cid = require_id_field(c_obj, "id")?;
            let asset = parse_material_asset(c_obj.get("asset"))?;
            let title = require_bounded_str(c_obj, "title", 1, 160)?;
            let rationale = require_bounded_str(c_obj, "rationale", 1, 2_000)?;
            let usage = require_bounded_str(c_obj, "usageConditions", 1, 2_000)?;
            let cands = wf["materialCandidates"].as_array_mut().expect("array");
            if cands.len() >= 16 {
                return Err(session_err("capacity"));
            }
            if cands.iter().any(|c| {
                c["id"].as_str() == Some(cid.as_str())
                    || (c["withdrawnAt"].is_null() && c["asset"]["assetId"] == asset["assetId"])
            }) {
                return Err(session_err("invalid-target"));
            }
            cands.push(json!({
                "id": cid,
                "asset": asset,
                "title": title,
                "rationale": rationale,
                "usageConditions": usage,
                "proposedBy": actor.user_id,
                "proposedAt": at,
                "withdrawnAt": null,
            }));
        }
        "material-withdraw" => {
            check_exact_keys(cmd, &["operationId", "expectedVersion", "action", "candidateId"])?;
            if selected.is_some() {
                return Err(session_err("invalid-transition"));
            }
            let cid = require_id_field(cmd, "candidateId")?;
            let proposed_by = {
                let c = wf["materialCandidates"]
                    .as_array()
                    .expect("array")
                    .iter()
                    .find(|c| c["id"].as_str() == Some(cid.as_str()) && c["withdrawnAt"].is_null())
                    .ok_or_else(|| session_err("invalid-target"))?;
                c["proposedBy"].as_str().unwrap_or("").to_string()
            };
            if !host && proposed_by != actor.user_id {
                return Err(session_err("forbidden"));
            }
            for c in wf["materialCandidates"].as_array_mut().expect("array") {
                if c["id"].as_str() == Some(cid.as_str()) {
                    c["withdrawnAt"] = json!(at);
                }
            }
            wf["materialVotes"]
                .as_array_mut()
                .expect("array")
                .retain(|v| v["candidateId"].as_str() != Some(cid.as_str()));
        }
        "material-vote" => {
            check_exact_keys(
                cmd,
                &["operationId", "expectedVersion", "action", "candidateId", "rationale"],
            )?;
            if status != "active" || selected.is_some() {
                return Err(session_err("invalid-transition"));
            }
            let cid = optional_nullable_id(cmd, "candidateId")?;
            let rationale = req_trimmed_allow_empty(cmd, "rationale", 1_000)?;
            if let Some(ref c) = cid {
                let live = wf["materialCandidates"]
                    .as_array()
                    .expect("array")
                    .iter()
                    .any(|x| x["id"].as_str() == Some(c.as_str()) && x["withdrawnAt"].is_null());
                if !live {
                    return Err(session_err("invalid-target"));
                }
            }
            let votes = wf["materialVotes"].as_array_mut().expect("array");
            votes.retain(|v| v["userId"].as_str() != Some(actor.user_id.as_str()));
            if let Some(c) = cid {
                votes.push(json!({
                    "userId": actor.user_id,
                    "candidateId": c,
                    "rationale": rationale,
                    "at": at,
                }));
            }
        }
        "material-decide" => {
            check_exact_keys(
                cmd,
                &[
                    "operationId",
                    "expectedVersion",
                    "action",
                    "observedVersion",
                    "candidateId",
                    "rationale",
                ],
            )?;
            if !host {
                return Err(session_err("forbidden"));
            }
            if cmd.get("observedVersion").and_then(Value::as_u64) != current["version"].as_u64() {
                return Err(session_err("conflict"));
            }
            if status != "active" {
                return Err(session_err("invalid-transition"));
            }
            let cid = optional_nullable_id(cmd, "candidateId")?;
            let rationale = require_bounded_str(cmd, "rationale", 1, 2_000)?;
            if let Some(ref c) = cid {
                let live = wf["materialCandidates"]
                    .as_array()
                    .expect("array")
                    .iter()
                    .any(|x| x["id"].as_str() == Some(c.as_str()) && x["withdrawnAt"].is_null());
                if !live {
                    return Err(session_err("invalid-target"));
                }
            } else if selected.is_none() {
                return Err(session_err("invalid-transition"));
            }
            let votes_snap = wf["materialVotes"].clone();
            let decisions = wf["materialDecisions"].as_array_mut().expect("array");
            if decisions.len() >= 16 {
                return Err(session_err("capacity"));
            }
            decisions.push(json!({
                "candidateId": cid,
                "authorUserId": actor.user_id,
                "at": at,
                "rationale": rationale,
                "sessionVersion": current["version"],
                "votes": votes_snap,
            }));
        }
        _ => return Err(ApiError::bad_request("지원하지 않는 워크플로 커맨드예요.")),
    }

    let mut next = current.clone();
    next["version"] = json!(current["version"].as_u64().unwrap_or(0) + 1);
    next["updatedBy"] = json!(actor.user_id);
    next["updatedAt"] = json!(at);
    next["readerUserId"] = reader_uid;
    next["workflow"] = wf;
    check_session_budget(&next)?;
    Ok(next)
}

pub(super) fn verify_workflow_command_targets(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    work_id: &str,
    pin: &CaptureSubject,
    current: &Value,
    cmd_obj: &Map<String, Value>,
    members: &HashSet<String>,
) -> Result<(), ApiError> {
    let action = cmd_obj.get("action").and_then(Value::as_str).unwrap_or("");
    if action == "attach-result" {
        if let Some(res_obj) = cmd_obj.get("result").and_then(Value::as_object) {
            if res_obj.get("type").and_then(Value::as_str) == Some("review") {
                let subj = parse_capture_subject(res_obj.get("subject"))?;
                verify_pin(state, ledger, work_id, &subj)?;
            }
        }
    }
    if action == "agenda-add" {
        if let Some(src) = cmd_obj.get("item").and_then(|i| i.get("source")) {
            let ord = src["pageOrdinal"].as_u64().unwrap_or(usize::MAX as u64) as usize;
            let cap_and_raster = with_ledger(state, ledger, true, |data| {
                let Some(cap) = data
                    .attested_captures
                    .get(&pin.review_id)
                    .filter(|c| &c.subject == pin)
                else {
                    return Ok(None);
                };
                Ok(cap.page_rasters.get(ord).cloned().map(|r| (cap.clone(), r)))
            })?;
            let Some((cap, raster)) = cap_and_raster else {
                return Err(session_err("invalid-target"));
            };
            let snapshot =
                load_attested_source_snapshot(state, &cap).map_err(|_| session_err("unavailable"))?;
            let mapping = derive_review_page_mapping(
                &snapshot,
                cap.source_server_revision,
                &pin.root_graph_hash,
                raster.ordinal,
                raster.width,
                raster.height,
            );
            let mut anchor = Map::new();
            let kind = if src.get("frameId").is_some() {
                "panel"
            } else if src.get("elementId").is_some() {
                "object"
            } else {
                "page"
            };
            anchor.insert("kind".into(), json!(kind));
            anchor.insert("source".into(), src.clone());
            if let Some(eid) = src.get("elementId") {
                anchor.insert("objectId".into(), eid.clone());
            }
            if !validate_review_spatial_anchor(&mapping, &Value::Object(anchor)) {
                return Err(session_err("invalid-target"));
            }
        }
    }
    let assigned_uid: Option<String> = match action {
        "agenda-add" => cmd_obj
            .get("item")
            .and_then(|i| i.get("assignedUserId"))
            .and_then(Value::as_str)
            .map(str::to_string),
        "agenda-edit" => cmd_obj
            .get("assignedUserId")
            .and_then(Value::as_str)
            .map(str::to_string),
        "reader" => cmd_obj
            .get("userId")
            .and_then(Value::as_str)
            .map(str::to_string),
        "agenda-focus" => cmd_obj
            .get("itemId")
            .and_then(Value::as_str)
            .and_then(|iid| {
                current
                    .get("workflow")
                    .and_then(|w| w.get("agenda"))
                    .and_then(Value::as_array)
                    .and_then(|arr| arr.iter().find(|e| e["id"].as_str() == Some(iid)))
                    .and_then(|e| e["assignedUserId"].as_str())
                    .map(str::to_string)
            }),
        _ => None,
    };
    if let Some(ref uid) = assigned_uid {
        let user_active = state
            .storage
            .find_user_by_id(uid)
            .is_none_or(|u| u.status == "active");
        if !user_active || !members.contains(uid) {
            return Err(session_err("invalid-target"));
        }
    }
    Ok(())
}

pub(super) fn build_session_resources(
    work_id: &str,
    session_id: &str,
    pin: &CaptureSubject,
    capture: Option<(&AttestedCaptureRecord, &Value)>,
    offset: usize,
    assets: Vec<Value>,
) -> Value {
    let mut pages = Vec::new();
    let mut next_page_offset = None;
    let source_status = if let Some((cap, snapshot)) = capture {
        let slice = cap
            .page_rasters
            .get(offset..cap.page_rasters.len().min(offset + 25))
            .unwrap_or(&[]);
        for r in slice {
            let mapping = derive_review_page_mapping(
                snapshot,
                cap.source_server_revision,
                &pin.root_graph_hash,
                r.ordinal,
                r.width,
                r.height,
            );
            if mapping["status"].as_str() != Some("mapped") {
                continue;
            }
            let frames = mapping["page"]["frames"].as_array();
            if frames.is_none_or(|a| a.len() > 1_000) {
                continue;
            }
            let frame_ids: Vec<Value> = frames
                .unwrap()
                .iter()
                .filter_map(|f| f["id"].as_str().map(|s| json!(s)))
                .collect();
            let preview_cursor = r
                .ordinal
                .checked_sub(1)
                .and_then(|prev| cap.page_rasters.get(prev))
                .map(|p| format!("{}.{}", p.ordinal, p.sha256));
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
        if offset + 25 < cap.page_rasters.len() {
            next_page_offset = Some(offset + 25);
        }
        "mapped"
    } else {
        "unavailable"
    };

    json!({
        "workId": work_id,
        "sessionId": session_id,
        "inputDigest": pin.root_graph_hash,
        "expiresAt": format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000)),
        "sourceStatus": source_status,
        "pages": pages,
        "nextPageOffset": next_page_offset,
        "assets": assets,
    })
}
