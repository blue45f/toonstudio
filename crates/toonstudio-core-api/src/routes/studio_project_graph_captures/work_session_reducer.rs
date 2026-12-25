#![forbid(unsafe_code)]
//! 스튜디오 작업 세션 핵심 상태 머신(세션 생성·기본 커맨드 리듀서·계약 파서).

use serde_json::{json, Map, Value};

use crate::security_middleware::ApiError;

use super::work_session_workflows::reduce_workflow;
use super::{
    check_exact_keys, err_code, is_sha256_hex, is_studio_entity_id, parse_capture_subject,
    require_bounded_str,
};

pub(super) const MAX_SESSION_JSON_BYTES: usize = 256_000;
pub(super) const MAX_SESSION_VERSION: u64 = 128;

#[derive(Debug, Clone)]
pub(super) struct SessionActor {
    pub user_id: String,
    pub can_edit: bool,
    pub can_comment: bool,
}

pub(super) fn session_err(code: &str) -> ApiError {
    let status = match code {
        "forbidden" => 403,
        "not-found" => 404,
        "unavailable" => 503,
        "conflict" | "idempotency" | "closed" | "capacity" => 409,
        _ => 400,
    };
    err_code(
        status,
        &format!("studio_work_session_{code}"),
        "현재 작업 세션의 권한, 입력본과 버전을 다시 확인하세요.",
    )
}

pub(super) fn is_work_session_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}

pub(super) fn is_valid_asset_id(raw: &str) -> bool {
    !raw.trim().is_empty()
        && raw.chars().count() <= 160
        && raw.chars().all(|ch| {
            let cp = ch as u32;
            cp > 31 && !(127..=159).contains(&cp)
        })
}

pub(super) fn parse_source_ref(val: Option<&Value>) -> Result<Value, ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("source 참조 형식이 올바르지 않아요."))?;
    for k in obj.keys() {
        if !matches!(
            k.as_str(),
            "version"
                | "sourceServerRevision"
                | "sourceContentDigest"
                | "pageOrdinal"
                | "pageId"
                | "frameId"
                | "elementId"
        ) {
            return Err(ApiError::bad_request("허용되지 않은 source 참조 필드예요."));
        }
    }
    if obj.get("version").and_then(Value::as_u64) != Some(1) {
        return Err(ApiError::bad_request("source.version은 1이어야 해요."));
    }
    let rev = obj
        .get("sourceServerRevision")
        .and_then(Value::as_u64)
        .filter(|&v| (1..=2_147_483_647).contains(&v))
        .ok_or_else(|| ApiError::bad_request("sourceServerRevision이 올바르지 않아요."))?;
    let digest = obj
        .get("sourceContentDigest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("sourceContentDigest가 올바르지 않아요."))?;
    let ord = obj
        .get("pageOrdinal")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| ApiError::bad_request("pageOrdinal이 올바르지 않아요."))?;
    let page_id = obj
        .get("pageId")
        .and_then(Value::as_str)
        .filter(|s| is_studio_entity_id(s))
        .ok_or_else(|| ApiError::bad_request("pageId가 올바르지 않아요."))?;
    let frame_id = match obj.get("frameId") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| is_studio_entity_id(s))
                .ok_or_else(|| ApiError::bad_request("frameId 형식이 올바르지 않아요."))?,
        ),
    };
    let element_id = match obj.get("elementId") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| is_studio_entity_id(s))
                .ok_or_else(|| ApiError::bad_request("elementId 형식이 올바르지 않아요."))?,
        ),
    };
    if frame_id.is_some() && element_id.is_some() {
        return Err(ApiError::bad_request(
            "frameId와 elementId는 동시에 지정할 수 없어요.",
        ));
    }
    let mut out = Map::new();
    out.insert("version".into(), json!(1));
    out.insert("sourceServerRevision".into(), json!(rev));
    out.insert("sourceContentDigest".into(), json!(digest));
    out.insert("pageOrdinal".into(), json!(ord));
    out.insert("pageId".into(), json!(page_id));
    if let Some(f) = frame_id {
        out.insert("frameId".into(), json!(f));
    }
    if let Some(e) = element_id {
        out.insert("elementId".into(), json!(e));
    }
    Ok(Value::Object(out))
}

pub(super) fn parse_material_asset(val: Option<&Value>) -> Result<Value, ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("asset 객체가 필요해요."))?;
    check_exact_keys(obj, &["assetId", "sha256", "elementType"])?;
    let aid = obj
        .get("assetId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_asset_id(s))
        .ok_or_else(|| ApiError::bad_request("assetId 형식이 올바르지 않아요."))?;
    let sha = obj
        .get("sha256")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("sha256 형식이 올바르지 않아요."))?;
    let et = obj
        .get("elementType")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "image" | "vrm" | "background3d"))
        .ok_or_else(|| ApiError::bad_request("elementType이 올바르지 않아요."))?;
    Ok(json!({ "assetId": aid, "sha256": sha, "elementType": et }))
}

pub(super) fn check_session_budget(session: &Value) -> Result<(), ApiError> {
    let serialized = serde_json::to_string(session).map_err(|_| session_err("unavailable"))?;
    if serialized.len() > MAX_SESSION_JSON_BYTES {
        return Err(session_err("capacity"));
    }
    Ok(())
}

pub(super) fn create_session_state(
    input: &Value,
    actor: &SessionActor,
    at: &str,
) -> Result<Value, ApiError> {
    if !actor.can_edit {
        return Err(session_err("forbidden"));
    }
    let invited: Vec<Value> = input["invitedUserIds"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|v| v.as_str() != Some(actor.user_id.as_str()))
        .collect();
    let state = json!({
        "contract": "studio-work-session-v1",
        "id": input["id"],
        "workId": input["input"]["workId"],
        "title": input["title"],
        "purpose": input["purpose"],
        "kind": input["kind"],
        "input": input["input"],
        "createdBy": actor.user_id,
        "createdAt": at,
        "updatedBy": actor.user_id,
        "updatedAt": at,
        "version": 1,
        "status": "draft",
        "invitedUserIds": invited,
        "participantUserIds": [actor.user_id],
        "readerUserId": null,
        "presenter": null,
        "notes": [],
        "results": [],
        "closeSummary": null,
    });
    check_session_budget(&state)?;
    Ok(state)
}

pub(super) fn contains_str(arr: &Value, needle: &str) -> bool {
    arr.as_array()
        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(needle)))
}

pub(super) fn require_id_field(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    let s = obj.get(key).and_then(Value::as_str).unwrap_or("");
    if !is_work_session_id(s) {
        return Err(ApiError::bad_request(&format!("{key} 형식이 올바르지 않아요.")));
    }
    Ok(s.to_string())
}

pub(super) fn optional_nullable_id(
    obj: &Map<String, Value>,
    key: &str,
) -> Result<Option<String>, ApiError> {
    match obj.get(key) {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if is_work_session_id(s) => Ok(Some(s.clone())),
        _ => Err(ApiError::bad_request(&format!("{key}는 ID 또는 null이어야 해요."))),
    }
}

pub(super) fn req_trimmed_allow_empty(
    obj: &Map<String, Value>,
    key: &str,
    max: usize,
) -> Result<String, ApiError> {
    let s = obj
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= max)
        .ok_or_else(|| ApiError::bad_request(&format!("{key} 길이가 올바르지 않아요.")))?;
    Ok(s.to_string())
}

pub(super) fn reduce_work_session(
    current: &Value,
    cmd_obj: &Map<String, Value>,
    actor: &SessionActor,
    at: &str,
) -> Result<Value, ApiError> {
    let action = cmd_obj
        .get("action")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("action이 필요해요."))?;
    let op_id = require_id_field(cmd_obj, "operationId")?;
    let expected_ver = cmd_obj
        .get("expectedVersion")
        .and_then(Value::as_u64)
        .filter(|&v| (1..=1_000_000).contains(&v))
        .ok_or_else(|| ApiError::bad_request("expectedVersion이 올바르지 않아요."))?;

    let cur_ver = current["version"].as_u64().unwrap_or(0);
    if expected_ver != cur_ver {
        return Err(session_err("conflict"));
    }
    let created_by = current["createdBy"].as_str().unwrap_or("");
    let host = actor.user_id == created_by && actor.can_edit;
    let invited =
        actor.user_id == created_by || contains_str(&current["invitedUserIds"], &actor.user_id);
    let joined = contains_str(&current["participantUserIds"], &actor.user_id);
    if !invited {
        return Err(session_err("forbidden"));
    }
    let status = current["status"].as_str().unwrap_or("");
    if matches!(status, "closed" | "cancelled") {
        return Err(session_err("closed"));
    }
    if cur_ver >= MAX_SESSION_VERSION && !matches!(action, "close" | "cancel") {
        return Err(session_err("capacity"));
    }

    if action.starts_with("agenda-") || action.starts_with("material-") {
        return reduce_workflow(current, cmd_obj, action, actor, host, at);
    }

    let mut next = current.clone();
    next["version"] = json!(cur_ver + 1);
    next["updatedBy"] = json!(actor.user_id);
    next["updatedAt"] = json!(at);

    match action {
        "join" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action"])?;
            let list = next["participantUserIds"].as_array_mut().expect("array");
            if !joined {
                if list.len() >= 24 {
                    return Err(session_err("capacity"));
                }
                list.push(json!(actor.user_id));
            }
        }
        "leave" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action"])?;
            if host && status == "active" {
                return Err(session_err("invalid-transition"));
            }
            next["participantUserIds"]
                .as_array_mut()
                .expect("array")
                .retain(|v| v.as_str() != Some(actor.user_id.as_str()));
            if next["readerUserId"].as_str() == Some(actor.user_id.as_str()) {
                next["readerUserId"] = Value::Null;
            }
        }
        "note" => {
            check_exact_keys(
                cmd_obj,
                &["operationId", "expectedVersion", "action", "category", "body"],
            )?;
            let cat = cmd_obj
                .get("category")
                .and_then(Value::as_str)
                .filter(|c| {
                    matches!(
                        *c,
                        "note" | "decision" | "unresolved" | "material-choice" | "ai-evidence"
                    )
                })
                .ok_or_else(|| ApiError::bad_request("category 값이 올바르지 않아요."))?;
            let body = require_bounded_str(cmd_obj, "body", 1, 2_000)?;
            let notes = next["notes"].as_array_mut().expect("array");
            if notes.len() >= 100 {
                return Err(session_err("capacity"));
            }
            if !joined || !actor.can_comment || (cat == "decision" && !host) {
                return Err(session_err("forbidden"));
            }
            if notes.iter().any(|n| n["id"].as_str() == Some(op_id.as_str())) {
                return Err(session_err("conflict"));
            }
            notes.push(json!({
                "id": op_id,
                "authorUserId": actor.user_id,
                "at": at,
                "category": cat,
                "body": body,
            }));
        }
        "attach-result" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action", "result"])?;
            let res_obj = cmd_obj
                .get("result")
                .and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("result 객체가 필요해요."))?;
            let clean_res = match res_obj.get("type").and_then(Value::as_str) {
                Some("review") => {
                    check_exact_keys(res_obj, &["type", "subject"])?;
                    let subj = parse_capture_subject(res_obj.get("subject"))?;
                    if subj.work_id != current["workId"].as_str().unwrap_or("") {
                        return Err(session_err("invalid-target"));
                    }
                    json!({ "type": "review", "subject": subj.to_json() })
                }
                Some("task") => {
                    check_exact_keys(res_obj, &["type", "id"])?;
                    json!({ "type": "task", "id": require_id_field(res_obj, "id")? })
                }
                Some("handoff") => {
                    check_exact_keys(res_obj, &["type", "id"])?;
                    json!({ "type": "handoff", "id": require_id_field(res_obj, "id")? })
                }
                _ => return Err(ApiError::bad_request("result.type이 올바르지 않아요.")),
            };
            let results = next["results"].as_array_mut().expect("array");
            if results.len() >= 64 {
                return Err(session_err("capacity"));
            }
            if !joined || !actor.can_comment {
                return Err(session_err("forbidden"));
            }
            let target_str = serde_json::to_string(&clean_res).unwrap_or_default();
            results.retain(|r| serde_json::to_string(r).unwrap_or_default() != target_str);
            results.push(clean_res);
        }
        "present" => {
            check_exact_keys(
                cmd_obj,
                &["operationId", "expectedVersion", "action", "presenter"],
            )?;
            if !host || !joined {
                return Err(session_err("forbidden"));
            }
            if status != "active" {
                return Err(session_err("invalid-transition"));
            }
            let p = cmd_obj
                .get("presenter")
                .and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("presenter 객체가 필요해요."))?;
            check_exact_keys(p, &["pageOrdinal", "zoom", "x", "y"])?;
            let ord = p
                .get("pageOrdinal")
                .and_then(Value::as_u64)
                .filter(|&v| v <= 499)
                .ok_or_else(|| ApiError::bad_request("pageOrdinal 범위가 올바르지 않아요."))?;
            let zoom = p
                .get("zoom")
                .and_then(Value::as_f64)
                .filter(|z| z.is_finite() && (0.25..=4.0).contains(z))
                .ok_or_else(|| ApiError::bad_request("zoom 범위가 올바르지 않아요."))?;
            let x = p
                .get("x")
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
                .ok_or_else(|| ApiError::bad_request("x 범위가 올바르지 않아요."))?;
            let y = p
                .get("y")
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
                .ok_or_else(|| ApiError::bad_request("y 범위가 올바르지 않아요."))?;
            next["presenter"] = json!({ "pageOrdinal": ord, "zoom": zoom, "x": x, "y": y });
        }
        "reader" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action", "userId"])?;
            if !host {
                return Err(session_err("forbidden"));
            }
            if current["kind"].as_str() != Some("reading") || status != "active" {
                return Err(session_err("invalid-transition"));
            }
            let uid = optional_nullable_id(cmd_obj, "userId")?;
            if let Some(ref u) = uid {
                if !contains_str(&current["participantUserIds"], u) {
                    return Err(session_err("invalid-target"));
                }
            }
            next["readerUserId"] = uid.map(|u| json!(u)).unwrap_or(Value::Null);
        }
        "ready" | "start" | "pause" | "resume" | "cancel" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action"])?;
            if !host || !joined {
                return Err(session_err("forbidden"));
            }
            let valid = match action {
                "ready" => status == "draft",
                "start" => status == "ready",
                "pause" => status == "active",
                "resume" => status == "paused",
                "cancel" => true,
                _ => false,
            };
            if !valid {
                return Err(session_err("invalid-transition"));
            }
            next["status"] = json!(match action {
                "ready" => "ready",
                "start" | "resume" => "active",
                "pause" => "paused",
                "cancel" => "cancelled",
                _ => unreachable!(),
            });
        }
        "close" => {
            check_exact_keys(cmd_obj, &["operationId", "expectedVersion", "action", "summary"])?;
            if !host || !joined {
                return Err(session_err("forbidden"));
            }
            if !matches!(status, "active" | "paused") {
                return Err(session_err("invalid-transition"));
            }
            let summary = require_bounded_str(cmd_obj, "summary", 1, 4_000)?;
            next["status"] = json!("closed");
            next["closeSummary"] = json!(summary);
        }
        _ => return Err(ApiError::bad_request("지원하지 않는 세션 커맨드예요.")),
    }

    check_session_budget(&next)?;
    Ok(next)
}
