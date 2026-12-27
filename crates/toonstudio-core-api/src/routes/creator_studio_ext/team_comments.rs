#![forbid(unsafe_code)]
//! `StudioTeamCommentController` 10개 엔드포인트 핸들러.

use serde_json::{json, Value};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{
    CreatorStudioExtLedger, StoredTeamCommentMessage, StoredTeamCommentMutation,
    StoredTeamCommentThread,
};
use super::team_comments_helpers::{
    actor_snapshot, capabilities_json, check_replay, decode_cursor, encode_cursor, mutation_key,
    parse_expected_seq, project_message, project_thread, record_read, resolve_mutation_id,
    validate_anchor, validate_mentions, validate_target,
};
pub(super) use super::team_comments_helpers::{mark_all_read, mark_read};
use super::{load_work_access, parse_json_body, private_no_store_json, require_auth_forbidden};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const MAX_THREADS_PER_WORK: usize = 200;
const MAX_MESSAGES_PER_THREAD: usize = 51;
const MAX_MESSAGES_PER_WORK: usize = 1_000;

pub(super) fn list_threads(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let status_filter = req.query_first("status").unwrap_or("all");
    if !matches!(status_filter, "all" | "open" | "resolved") {
        return Err(ApiError::bad_request("status 쿼리를 확인해 주세요."));
    }
    let limit: usize = req
        .query_first("limit")
        .map(|s| {
            s.parse::<usize>()
                .map_err(|_| ApiError::bad_request("limit이 올바르지 않아요."))
        })
        .transpose()?
        .unwrap_or(20);
    let message_limit: usize = req
        .query_first("messageLimit")
        .map(|s| {
            s.parse::<usize>()
                .map_err(|_| ApiError::bad_request("messageLimit이 올바르지 않아요."))
        })
        .transpose()?
        .unwrap_or(20);
    if !(1..=50).contains(&limit)
        || !(1..=51).contains(&message_limit)
        || limit * message_limit > 500
    {
        return Err(ApiError::bad_request(
            "한 번에 조회할 댓글 메시지는 최대 500개예요.",
        ));
    }
    let cursor = req.query_first("cursor").map(decode_cursor).transpose()?;

    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let can_internal = work.access.edit;
    let val = run_ledger(state, ledger, true, |data| {
        let mut threads: Vec<&StoredTeamCommentThread> = data
            .comment_threads
            .get(work_id)
            .map(|m| m.values().collect())
            .unwrap_or_default();
        threads.retain(|t| {
            (status_filter == "all" || t.status == status_filter)
                && (can_internal || t.visibility == "external")
        });
        threads.sort_by(|a, b| {
            b.created_at_ms
                .cmp(&a.created_at_ms)
                .then_with(|| b.id.cmp(&a.id))
        });
        if let Some((c_ms, ref c_id)) = cursor {
            threads.retain(|t| {
                t.created_at_ms < c_ms || (t.created_at_ms == c_ms && t.id.as_str() < c_id.as_str())
            });
        }
        let has_next = threads.len() > limit;
        let selected = if has_next {
            &threads[..limit]
        } else {
            &threads[..]
        };
        let items: Vec<Value> = selected
            .iter()
            .map(|t| {
                let last_read = data
                    .comment_reads
                    .get(work_id)
                    .and_then(|m| m.get(&t.id))
                    .and_then(|u| u.get(actor))
                    .map(|r| r.last_read_activity_sequence)
                    .unwrap_or(0);
                project_thread(t, last_read, message_limit)
            })
            .collect();
        let next_cursor = if has_next {
            selected.last().map(|t| encode_cursor(&t.created_at, &t.id))
        } else {
            None
        };
        Ok(json!({
            "workId": work_id,
            "capabilities": capabilities_json(work.access),
            "items": items,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn get_thread(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let message_limit: usize = req
        .query_first("messageLimit")
        .map(|s| {
            s.parse::<usize>()
                .map_err(|_| ApiError::bad_request("messageLimit이 올바르지 않아요."))
        })
        .transpose()?
        .unwrap_or(51);
    if !(1..=51).contains(&message_limit) {
        return Err(ApiError::bad_request("messageLimit 범위를 확인해 주세요."));
    }
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let val = run_ledger(state, ledger, true, |data| {
        let thread = data
            .comment_threads
            .get(work_id)
            .and_then(|m| m.get(thread_id))
            .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
        if thread.visibility == "internal" && !work.access.edit {
            return Err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."));
        }
        let last_read = data
            .comment_reads
            .get(work_id)
            .and_then(|m| m.get(thread_id))
            .and_then(|u| u.get(actor))
            .map(|r| r.last_read_activity_sequence)
            .unwrap_or(0);
        Ok(project_thread(thread, last_read, message_limit))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn create_thread(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("댓글 생성 요청 형식이 올바르지 않아요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "anchor" | "body" | "mentions" | "visibility" | "target"
        )
    }) {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        false,
    )?;
    let anchor = validate_anchor(obj.get("anchor"))?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 4_000)
        .ok_or_else(|| ApiError::bad_request("댓글 내용을 입력해 주세요."))?;
    let mentions = validate_mentions(obj.get("mentions"))?;
    let visibility = obj
        .get("visibility")
        .and_then(Value::as_str)
        .unwrap_or("internal");
    if !matches!(visibility, "internal" | "external") {
        return Err(ApiError::bad_request("댓글 공개 범위가 올바르지 않아요."));
    }
    let target = validate_target(obj.get("target"))?;

    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.comment {
        return Err(ApiError::forbidden(
            "이 작품에 팀 검수 댓글을 작성할 권한이 없어요.",
        ));
    }
    if visibility == "internal" && !work.access.edit {
        return Err(ApiError::forbidden(
            "내부 댓글은 편집 권한자만 만들거나 공개 범위를 바꿀 수 있어요.",
        ));
    }
    let req_hash = sha256_hex(
        json!([
            "thread_create",
            &anchor,
            body_text,
            &mentions,
            visibility,
            &target
        ])
        .to_string()
        .as_bytes(),
    );
    let author = actor_snapshot(state, actor);
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);

    let val = run_ledger(state, ledger, false, |data| {
        if let Some(replay) = check_replay(
            data,
            work_id,
            actor,
            &mutation_id,
            "thread_create",
            &req_hash,
        )? {
            return Ok(replay);
        }
        let work_threads = data.comment_threads.get(work_id);
        if work_threads.map(|m| m.len()).unwrap_or(0) >= MAX_THREADS_PER_WORK {
            return Err(ApiError::new(
                413,
                json!({ "statusCode": 413, "error": "Payload Too Large", "message": "한 작품에 저장할 수 있는 팀 검수 댓글 수를 초과했어요." }),
            ));
        }
        let msg_cnt: usize = work_threads
            .map(|m| m.values().map(|t| t.messages.len()).sum())
            .unwrap_or(0);
        if msg_cnt >= MAX_MESSAGES_PER_WORK {
            return Err(ApiError::new(
                413,
                json!({ "statusCode": 413, "error": "Payload Too Large", "message": "이 작품에 저장할 수 있는 팀 검수 메시지 수를 초과했어요." }),
            ));
        }
        let seq = data.next_comment_seq();
        let thread_id = random_uuid_v4();
        let thread = StoredTeamCommentThread {
            id: thread_id.clone(),
            work_id: work_id.to_string(),
            anchor,
            status: "open".to_string(),
            visibility: visibility.to_string(),
            target,
            created_by: author.clone(),
            created_by_user_id: actor.to_string(),
            resolved_by: None,
            resolved_at: None,
            created_at_ms: now_ms,
            created_at: now_iso.clone(),
            updated_at: now_iso.clone(),
            latest_activity_sequence: seq,
            messages: vec![StoredTeamCommentMessage {
                id: random_uuid_v4(),
                author,
                body: body_text.to_string(),
                mentions,
                created_at: now_iso.clone(),
                activity_sequence: seq,
            }],
        };
        let resp = project_thread(&thread, seq, MAX_MESSAGES_PER_THREAD);
        data.comment_threads
            .entry(work_id.to_string())
            .or_default()
            .insert(thread_id.clone(), thread);
        record_read(data, work_id, &thread_id, actor, seq, &now_iso);
        data.comment_mutations.insert(
            mutation_key(work_id, actor, &mutation_id),
            StoredTeamCommentMutation {
                operation: "thread_create".to_string(),
                request_hash: req_hash,
                response: resp.clone(),
                created_at: now_iso,
            },
        );
        Ok(resp)
    })?;
    Ok(private_no_store_json(201, &val))
}

pub(super) fn add_reply(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("답글 요청 형식이 올바르지 않아요."))?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "mutationId" | "body" | "mentions"))
    {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        false,
    )?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 4_000)
        .ok_or_else(|| ApiError::bad_request("답글 내용을 입력해 주세요."))?;
    let mentions = validate_mentions(obj.get("mentions"))?;

    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.comment {
        return Err(ApiError::forbidden(
            "이 작품에 팀 검수 댓글을 작성할 권한이 없어요.",
        ));
    }
    let req_hash = sha256_hex(
        json!(["reply_add", thread_id, body_text, &mentions])
            .to_string()
            .as_bytes(),
    );
    let author = actor_snapshot(state, actor);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());

    let val = run_ledger(state, ledger, false, |data| {
        if let Some(replay) =
            check_replay(data, work_id, actor, &mutation_id, "reply_add", &req_hash)?
        {
            return Ok(replay);
        }
        let work_msg_cnt: usize = data
            .comment_threads
            .get(work_id)
            .map(|m| m.values().map(|t| t.messages.len()).sum())
            .unwrap_or(0);
        let thread = data
            .comment_threads
            .get(work_id)
            .and_then(|m| m.get(thread_id))
            .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
        if thread.visibility == "internal" && !work.access.edit {
            return Err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."));
        }
        if thread.status == "resolved" {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "해결된 팀 검수 댓글에는 답글을 추가할 수 없어요. 댓글을 다시 연 뒤 작성해 주세요.",
                }),
            ));
        }
        if work_msg_cnt >= MAX_MESSAGES_PER_WORK {
            return Err(ApiError::new(
                413,
                json!({ "statusCode": 413, "error": "Payload Too Large", "message": "이 작품에 저장할 수 있는 팀 검수 메시지 수를 초과했어요." }),
            ));
        }
        if thread.messages.len() >= MAX_MESSAGES_PER_THREAD {
            return Err(ApiError::new(
                413,
                json!({ "statusCode": 413, "error": "Payload Too Large", "message": "한 팀 검수 댓글에 추가할 수 있는 답글 수를 초과했어요. 새 댓글로 검수를 이어가 주세요." }),
            ));
        }
        let seq = data.next_comment_seq();
        let msg = StoredTeamCommentMessage {
            id: random_uuid_v4(),
            author,
            body: body_text.to_string(),
            mentions,
            created_at: now_iso.clone(),
            activity_sequence: seq,
        };
        let msg_json = project_message(&msg);
        if let Some(t) = data
            .comment_threads
            .get_mut(work_id)
            .and_then(|m| m.get_mut(thread_id))
        {
            t.messages.push(msg);
            t.latest_activity_sequence = seq;
            t.updated_at = now_iso.clone();
        }
        record_read(data, work_id, thread_id, actor, seq, &now_iso);
        let resp = json!({
            "threadId": thread_id,
            "message": msg_json,
            "latestActivitySequence": seq.to_string(),
        });
        data.comment_mutations.insert(
            mutation_key(work_id, actor, &mutation_id),
            StoredTeamCommentMutation {
                operation: "reply_add".to_string(),
                request_hash: req_hash,
                response: resp.clone(),
                created_at: now_iso,
            },
        );
        Ok(resp)
    })?;
    Ok(private_no_store_json(201, &val))
}

pub(super) fn transition_thread(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    target_status: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.edit {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 해결하거나 다시 열 권한이 없어요.",
        ));
    }
    let actor_snap = actor_snapshot(state, actor);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let already_target = data
            .comment_threads
            .get(work_id)
            .and_then(|m| m.get(thread_id))
            .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?
            .status
            == target_status;
        if already_target {
            let (seq, resp) = {
                let t = data
                    .comment_threads
                    .get(work_id)
                    .and_then(|m| m.get(thread_id))
                    .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
                (
                    t.latest_activity_sequence,
                    json!({
                        "threadId": t.id,
                        "status": t.status,
                        "resolvedBy": t.resolved_by,
                        "resolvedAt": t.resolved_at,
                        "updatedAt": t.updated_at,
                        "latestActivitySequence": t.latest_activity_sequence.to_string(),
                    }),
                )
            };
            record_read(data, work_id, thread_id, actor, seq, &now_iso);
            return Ok(resp);
        }
        let seq = data.next_comment_seq();
        let (resolved_by, resolved_at) = if target_status == "resolved" {
            (Some(actor_snap), Some(now_iso.clone()))
        } else {
            (None, None)
        };
        let t = data
            .comment_threads
            .get_mut(work_id)
            .and_then(|m| m.get_mut(thread_id))
            .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
        t.status = target_status.to_string();
        t.resolved_by = resolved_by.clone();
        t.resolved_at = resolved_at.clone();
        t.updated_at = now_iso.clone();
        t.latest_activity_sequence = seq;
        record_read(data, work_id, thread_id, actor, seq, &now_iso);
        Ok(json!({
            "threadId": thread_id,
            "status": target_status,
            "resolvedBy": resolved_by,
            "resolvedAt": resolved_at,
            "updatedAt": now_iso,
            "latestActivitySequence": seq.to_string(),
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn reanchor_thread(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("리앵커 요청 형식이 올바르지 않아요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "anchor" | "expectedActivitySequence"
        )
    }) {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        true,
    )?;
    let anchor = validate_anchor(obj.get("anchor"))?;
    let expected_seq = parse_expected_seq(obj.get("expectedActivitySequence"))?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let req_hash = sha256_hex(
        json!([
            "thread_reanchor",
            thread_id,
            &anchor,
            expected_seq.to_string()
        ])
        .to_string()
        .as_bytes(),
    );
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let (vis, creator_id, cur_seq, same_anchor, cur_updated) = {
            let t = data
                .comment_threads
                .get(work_id)
                .and_then(|m| m.get(thread_id))
                .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
            (
                t.visibility.clone(),
                t.created_by_user_id.clone(),
                t.latest_activity_sequence,
                t.anchor == anchor,
                t.updated_at.clone(),
            )
        };
        if vis == "internal" && !work.access.edit {
            return Err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."));
        }
        if creator_id != actor && !work.access.edit {
            return Err(ApiError::forbidden(
                "이 댓글의 위치를 변경할 권한이 없어요.",
            ));
        }
        if let Some(replay) = check_replay(
            data,
            work_id,
            actor,
            &mutation_id,
            "thread_reanchor",
            &req_hash,
        )? {
            return Ok(replay);
        }
        if cur_seq != expected_seq {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "댓글이 다른 작업으로 변경됐어요. 최신 댓글을 불러온 뒤 위치를 다시 옮겨 주세요.",
                }),
            ));
        }
        let (seq, updated_at) = if same_anchor {
            (cur_seq, cur_updated)
        } else {
            let next_seq = data.next_comment_seq();
            let t = data
                .comment_threads
                .get_mut(work_id)
                .and_then(|m| m.get_mut(thread_id))
                .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
            t.anchor = anchor.clone();
            t.updated_at = now_iso.clone();
            t.latest_activity_sequence = next_seq;
            (next_seq, now_iso.clone())
        };
        record_read(data, work_id, thread_id, actor, seq, &now_iso);
        let resp = json!({
            "threadId": thread_id,
            "anchor": anchor,
            "updatedAt": updated_at,
            "latestActivitySequence": seq.to_string(),
        });
        data.comment_mutations.insert(
            mutation_key(work_id, actor, &mutation_id),
            StoredTeamCommentMutation {
                operation: "thread_reanchor".to_string(),
                request_hash: req_hash,
                response: resp.clone(),
                created_at: now_iso,
            },
        );
        Ok(resp)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn set_visibility(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("공개 범위 변경 요청 형식이 올바르지 않아요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "visibility" | "expectedActivitySequence"
        )
    }) {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        true,
    )?;
    let visibility = obj
        .get("visibility")
        .and_then(Value::as_str)
        .filter(|v| matches!(*v, "internal" | "external"))
        .ok_or_else(|| ApiError::bad_request("공개 범위는 internal 또는 external이어야 해요."))?;
    let expected_seq = parse_expected_seq(obj.get("expectedActivitySequence"))?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        ));
    }
    let req_hash = sha256_hex(
        json!([
            "thread_visibility",
            thread_id,
            visibility,
            expected_seq.to_string()
        ])
        .to_string()
        .as_bytes(),
    );
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let (cur_vis, cur_seq, cur_updated) = {
            let t = data
                .comment_threads
                .get(work_id)
                .and_then(|m| m.get(thread_id))
                .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
            (
                t.visibility.clone(),
                t.latest_activity_sequence,
                t.updated_at.clone(),
            )
        };
        if cur_vis == "internal" && !work.access.edit {
            return Err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."));
        }
        if !work.access.edit {
            return Err(ApiError::forbidden(
                "내부 댓글은 편집 권한자만 만들거나 공개 범위를 바꿀 수 있어요.",
            ));
        }
        if let Some(replay) = check_replay(
            data,
            work_id,
            actor,
            &mutation_id,
            "thread_visibility",
            &req_hash,
        )? {
            return Ok(replay);
        }
        if cur_seq != expected_seq {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "댓글이 다른 작업으로 변경됐어요. 최신 댓글을 불러온 뒤 위치를 다시 옮겨 주세요.",
                }),
            ));
        }
        let (seq, updated_at) = if cur_vis == visibility {
            (cur_seq, cur_updated)
        } else {
            let next_seq = data.next_comment_seq();
            let t = data
                .comment_threads
                .get_mut(work_id)
                .and_then(|m| m.get_mut(thread_id))
                .ok_or_else(|| ApiError::not_found("팀 검수 댓글을 찾을 수 없어요."))?;
            t.visibility = visibility.to_string();
            t.updated_at = now_iso.clone();
            t.latest_activity_sequence = next_seq;
            record_read(data, work_id, thread_id, actor, next_seq, &now_iso);
            (next_seq, now_iso.clone())
        };
        let resp = json!({
            "threadId": thread_id,
            "visibility": visibility,
            "updatedAt": updated_at,
            "latestActivitySequence": seq.to_string(),
        });
        data.comment_mutations.insert(
            mutation_key(work_id, actor, &mutation_id),
            StoredTeamCommentMutation {
                operation: "thread_visibility".to_string(),
                request_hash: req_hash,
                response: resp.clone(),
                created_at: now_iso,
            },
        );
        Ok(resp)
    })?;
    Ok(private_no_store_json(200, &val))
}
