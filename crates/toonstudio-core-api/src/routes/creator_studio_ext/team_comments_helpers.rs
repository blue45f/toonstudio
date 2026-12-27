#![forbid(unsafe_code)]
//! 팀 검수 댓글 검증·커서·투영·멱등성·읽음 기록 도우미.

use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{
    CommentUserSnapshot, CreatorStudioExtLedger, StoredTeamCommentMessage, StoredTeamCommentRead,
    StoredTeamCommentThread,
};
use super::{
    has_control_chars, is_opaque_id, load_work_access, private_no_store_json,
    require_auth_forbidden, WorkAccess,
};
use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_uuid_v4,
    unix_timestamp_ms,
};
use crate::http_types::HttpResponse;
use crate::security_middleware::{ApiError, RequestContext};

const COMMENT_CURSOR_VERSION: i64 = 2;

pub(super) fn actor_snapshot(state: &CoreState, actor_id: &str) -> CommentUserSnapshot {
    if let Some(u) = state.storage.find_user_by_id(actor_id) {
        if u.status == "deleted" {
            return CommentUserSnapshot {
                user_id: None,
                name: "탈퇴한 사용자".to_string(),
            };
        }
        let name = u
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(actor_id);
        return CommentUserSnapshot {
            user_id: Some(actor_id.to_string()),
            name: name.chars().take(160).collect(),
        };
    }
    CommentUserSnapshot {
        user_id: Some(actor_id.to_string()),
        name: actor_id.chars().take(160).collect(),
    }
}

pub(super) fn resolve_mutation_id(
    body_id: Option<&str>,
    header_id: Option<&str>,
    required: bool,
) -> Result<String, ApiError> {
    let valid_id = |s: &str| {
        let t = s.trim();
        !t.is_empty() && t.chars().count() <= 160 && !has_control_chars(t)
    };
    let parsed_body = match body_id {
        Some(raw) if valid_id(raw) => Some(raw.trim().to_string()),
        Some(_) => return Err(ApiError::bad_request("댓글 요청 식별자가 올바르지 않아요.")),
        None => None,
    };
    let parsed_header = match header_id {
        Some(raw) if valid_id(raw) => Some(raw.trim().to_string()),
        Some(_) => return Err(ApiError::bad_request("댓글 요청 식별자가 올바르지 않아요.")),
        None => None,
    };
    if let (Some(b), Some(h)) = (&parsed_body, &parsed_header) {
        if b != h {
            return Err(ApiError::bad_request(
                "댓글 요청 식별자 헤더와 본문이 일치하지 않아요.",
            ));
        }
    }
    match parsed_header.or(parsed_body) {
        Some(id) => Ok(id),
        None if required => Err(ApiError::bad_request(
            "댓글 위치 변경 요청 식별자가 필요해요.",
        )),
        None => Ok(random_uuid_v4()),
    }
}

pub(super) fn validate_anchor(val: Option<&Value>) -> Result<Value, ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("댓글 앵커 형식이 올바르지 않아요."))?;
    let kind = obj.get("type").and_then(Value::as_str).unwrap_or("");
    let page_id = obj
        .get("pageId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 120 && !has_control_chars(s))
        .ok_or_else(|| ApiError::bad_request("앵커 pageId를 확인해 주세요."))?;
    match kind {
        "page" => {
            if obj.keys().any(|k| !matches!(k.as_str(), "type" | "pageId")) {
                return Err(ApiError::bad_request("허용되지 않은 앵커 필드가 있어요."));
            }
            Ok(json!({ "type": "page", "pageId": page_id }))
        }
        "frame" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "type" | "pageId" | "frameId"))
            {
                return Err(ApiError::bad_request("허용되지 않은 앵커 필드가 있어요."));
            }
            let fid = obj
                .get("frameId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 120 && !has_control_chars(s))
                .ok_or_else(|| ApiError::bad_request("앵커 frameId를 확인해 주세요."))?;
            Ok(json!({ "type": "frame", "pageId": page_id, "frameId": fid }))
        }
        "element" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "type" | "pageId" | "frameId" | "elementId"))
            {
                return Err(ApiError::bad_request("허용되지 않은 앵커 필드가 있어요."));
            }
            let eid = obj
                .get("elementId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 120 && !has_control_chars(s))
                .ok_or_else(|| ApiError::bad_request("앵커 elementId를 확인해 주세요."))?;
            let mut out = json!({ "type": "element", "pageId": page_id, "elementId": eid });
            if let Some(f) = obj.get("frameId").and_then(Value::as_str) {
                let ft = f.trim();
                if ft.is_empty() || ft.chars().count() > 120 || has_control_chars(ft) {
                    return Err(ApiError::bad_request("앵커 frameId를 확인해 주세요."));
                }
                if let Some(map) = out.as_object_mut() {
                    map.insert("frameId".into(), json!(ft));
                }
            }
            Ok(out)
        }
        "point" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "type" | "pageId" | "x" | "y"))
            {
                return Err(ApiError::bad_request("허용되지 않은 앵커 필드가 있어요."));
            }
            let x = obj
                .get("x")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.0..=1.0).contains(n))
                .ok_or_else(|| ApiError::bad_request("포인트 x 좌표를 확인해 주세요."))?;
            let y = obj
                .get("y")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.0..=1.0).contains(n))
                .ok_or_else(|| ApiError::bad_request("포인트 y 좌표를 확인해 주세요."))?;
            Ok(json!({ "type": "point", "pageId": page_id, "x": x, "y": y }))
        }
        "region" => {
            if obj.keys().any(|k| {
                !matches!(
                    k.as_str(),
                    "type" | "pageId" | "x" | "y" | "width" | "height"
                )
            }) {
                return Err(ApiError::bad_request("허용되지 않은 앵커 필드가 있어요."));
            }
            let x = obj
                .get("x")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.0..=1.0).contains(n));
            let y = obj
                .get("y")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.0..=1.0).contains(n));
            let w = obj
                .get("width")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.01..=1.0).contains(n));
            let h = obj
                .get("height")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite() && (0.01..=1.0).contains(n));
            let (Some(x), Some(y), Some(w), Some(h)) = (x, y, w, h) else {
                return Err(ApiError::bad_request("영역 좌표를 확인해 주세요."));
            };
            if x + w > 1.0 || y + h > 1.0 {
                return Err(ApiError::bad_request(
                    "영역 댓글은 페이지 안에 있어야 해요.",
                ));
            }
            Ok(
                json!({ "type": "region", "pageId": page_id, "x": x, "y": y, "width": w, "height": h }),
            )
        }
        _ => Err(ApiError::bad_request("지원하지 않는 앵커 종류예요.")),
    }
}

pub(super) fn validate_mentions(val: Option<&Value>) -> Result<Vec<CommentUserSnapshot>, ApiError> {
    let Some(v) = val else {
        return Ok(Vec::new());
    };
    let arr = v
        .as_array()
        .filter(|a| a.len() <= 20)
        .ok_or_else(|| ApiError::bad_request("멘션 목록을 확인해 주세요."))?;
    let mut keys = HashSet::with_capacity(arr.len());
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let m = item
            .as_object()
            .ok_or_else(|| ApiError::bad_request("멘션 형식을 확인해 주세요."))?;
        if m.keys().any(|k| !matches!(k.as_str(), "userId" | "name")) {
            return Err(ApiError::bad_request("멘션 필드가 올바르지 않아요."));
        }
        let user_id = match m.get("userId") {
            Some(Value::Null) => None,
            Some(Value::String(s)) if is_opaque_id(s, 160) => Some(s.clone()),
            _ => return Err(ApiError::bad_request("멘션 userId를 확인해 주세요.")),
        };
        let name = m
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 160)
            .ok_or_else(|| ApiError::bad_request("멘션 이름을 확인해 주세요."))?;
        let key = match &user_id {
            Some(uid) => format!("id:{uid}"),
            None => format!("name:{}", name.to_lowercase()),
        };
        if !keys.insert(key) {
            return Err(ApiError::bad_request(
                "같은 협업자를 중복해서 멘션할 수 없어요.",
            ));
        }
        out.push(CommentUserSnapshot {
            user_id,
            name: name.to_string(),
        });
    }
    Ok(out)
}

pub(super) fn validate_target(val: Option<&Value>) -> Result<Option<Value>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(map)) => {
            if map
                .keys()
                .any(|k| !matches!(k.as_str(), "versionId" | "episodeId" | "cutId"))
            {
                return Err(ApiError::bad_request("댓글 대상 필드가 올바르지 않아요."));
            }
            let mut clean = Map::new();
            for k in ["versionId", "episodeId", "cutId"] {
                if let Some(v) = map.get(k) {
                    let s = v
                        .as_str()
                        .map(str::trim)
                        .filter(|s| {
                            !s.is_empty() && s.chars().count() <= 120 && !has_control_chars(s)
                        })
                        .ok_or_else(|| {
                            ApiError::bad_request("댓글 대상 식별자를 확인해 주세요.")
                        })?;
                    clean.insert(k.to_string(), json!(s));
                }
            }
            if clean.is_empty() {
                return Err(ApiError::bad_request(
                    "댓글 대상은 버전·회차·컷 중 하나는 있어야 해요.",
                ));
            }
            Ok(Some(Value::Object(clean)))
        }
        _ => Err(ApiError::bad_request("댓글 대상 형식이 올바르지 않아요.")),
    }
}

pub(super) fn decode_cursor(raw: &str) -> Result<(u64, String), ApiError> {
    let invalid = || ApiError::bad_request("댓글 페이지 커서가 올바르지 않아요.");
    if raw.is_empty() || raw.len() > 512 {
        return Err(invalid());
    }
    let bytes = base64url_decode(raw).ok_or_else(invalid)?;
    let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    let obj = parsed.as_object().ok_or_else(invalid)?;
    if obj.len() != 3 || obj.get("v").and_then(Value::as_i64) != Some(COMMENT_CURSOR_VERSION) {
        return Err(invalid());
    }
    let c_str = obj.get("c").and_then(Value::as_str).ok_or_else(invalid)?;
    let ms = parse_iso8601_ms(c_str)
        .filter(|&m| m >= 0)
        .ok_or_else(invalid)? as u64;
    let tid = obj
        .get("i")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 160)
        .ok_or_else(invalid)?;
    Ok((ms, tid.to_string()))
}

pub(super) fn encode_cursor(created_at_iso: &str, thread_id: &str) -> String {
    let payload = json!({ "v": COMMENT_CURSOR_VERSION, "c": created_at_iso, "i": thread_id });
    base64url_encode(payload.to_string().as_bytes())
}

pub(super) fn project_message(m: &StoredTeamCommentMessage) -> Value {
    json!({
        "id": m.id,
        "author": m.author,
        "body": m.body,
        "mentions": m.mentions,
        "createdAt": m.created_at,
    })
}

pub(super) fn project_thread(
    thread: &StoredTeamCommentThread,
    last_read_seq: u64,
    message_limit: usize,
) -> Value {
    let total = thread.messages.len();
    let start = total.saturating_sub(message_limit);
    let slice: Vec<Value> = thread.messages[start..]
        .iter()
        .map(project_message)
        .collect();
    json!({
        "id": thread.id,
        "workId": thread.work_id,
        "anchor": thread.anchor,
        "status": thread.status,
        "visibility": thread.visibility,
        "target": thread.target,
        "createdBy": thread.created_by,
        "resolvedBy": thread.resolved_by,
        "resolvedAt": thread.resolved_at,
        "createdAt": thread.created_at,
        "updatedAt": thread.updated_at,
        "latestActivitySequence": thread.latest_activity_sequence.to_string(),
        "unread": last_read_seq < thread.latest_activity_sequence,
        "messageCount": total,
        "messages": slice,
        "messagesTruncated": total > slice.len(),
    })
}

pub(super) fn capabilities_json(access: WorkAccess) -> Value {
    json!({
        "view": true,
        "comment": access.comment,
        "resolve": access.edit,
        "reanchor": access.edit,
        "internal": access.edit,
    })
}

pub(super) fn mutation_key(work_id: &str, actor_id: &str, mutation_id: &str) -> String {
    format!("{work_id}\x1f{actor_id}\x1f{mutation_id}")
}

pub(super) fn check_replay(
    data: &CreatorStudioExtLedger,
    work_id: &str,
    actor_id: &str,
    mutation_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<Value>, ApiError> {
    let key = mutation_key(work_id, actor_id, mutation_id);
    let Some(receipt) = data.comment_mutations.get(&key) else {
        return Ok(None);
    };
    if receipt.operation != operation || receipt.request_hash != request_hash {
        return Err(ApiError::new(
            409,
            json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": "같은 댓글 요청 식별자가 다른 내용에 이미 사용됐어요. 새 요청으로 다시 시도해 주세요.",
            }),
        ));
    }
    Ok(Some(receipt.response.clone()))
}

pub(super) fn record_read(
    data: &mut CreatorStudioExtLedger,
    work_id: &str,
    thread_id: &str,
    actor_id: &str,
    seq: u64,
    read_at: &str,
) {
    let entry = data
        .comment_reads
        .entry(work_id.to_string())
        .or_default()
        .entry(thread_id.to_string())
        .or_default()
        .entry(actor_id.to_string())
        .or_insert_with(|| StoredTeamCommentRead {
            last_read_activity_sequence: 0,
            read_at: read_at.to_string(),
        });
    if seq > entry.last_read_activity_sequence {
        entry.last_read_activity_sequence = seq;
    }
    if read_at > entry.read_at.as_str() {
        entry.read_at = read_at.to_string();
    }
}

pub(super) fn parse_expected_seq(val: Option<&Value>) -> Result<u64, ApiError> {
    let raw = val
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("expectedActivitySequence가 필요해요."))?;
    raw.parse::<u64>()
        .ok()
        .filter(|&v| v > 0 && v <= i64::MAX as u64)
        .ok_or_else(|| ApiError::bad_request("댓글의 예상 activity sequence는 1 이상이어야 해요."))
}

pub(super) fn mark_read(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let (vis, seq) = {
            let t = data
                .comment_threads
                .get(work_id)
                .and_then(|m| m.get(thread_id))
                .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
            (t.visibility.clone(), t.latest_activity_sequence)
        };
        if vis == "internal" && !work.access.edit {
            return Err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."));
        }
        record_read(data, work_id, thread_id, actor, seq, &now_iso);
        Ok(json!({
            "threadId": thread_id,
            "lastReadActivitySequence": seq.to_string(),
            "readAt": now_iso,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn mark_all_read(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let can_internal = work.access.edit;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let targets: Vec<(String, u64)> = data
            .comment_threads
            .get(work_id)
            .map(|m| {
                m.values()
                    .filter(|t| can_internal || t.visibility == "external")
                    .map(|t| (t.id.clone(), t.latest_activity_sequence))
                    .collect()
            })
            .unwrap_or_default();
        let count = targets.len();
        for (tid, seq) in targets {
            record_read(data, work_id, &tid, actor, seq, &now_iso);
        }
        Ok(json!({
            "workId": work_id,
            "readCount": count,
            "readAt": now_iso,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}
