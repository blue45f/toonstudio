#![forbid(unsafe_code)]
//! 팀 검수 댓글 10개 라우트 PG17 직접 읽기/쓰기 핸들러.
//! - `mark_team_comment_read`는 `pg_rw::creator`에서 `workId`/내부 공개범위 검증이 누락되어 있으므로
//!   반드시 `list_team_comment_threads`로 현재 사용자가 볼 수 있는 스레드를 확인한 뒤 호출한다.

use serde_json::{json, Value};

use super::pg17_shared::{
    clean_json_resp, load_work_access_pg17, map_pg_rw_err, parse_json_no_store, parse_query_i64,
    require_actor_403, with_no_store_err,
};
use super::team_comments_helpers::{
    capabilities_json, parse_expected_seq, resolve_mutation_id, validate_anchor, validate_mentions,
    validate_target,
};
use crate::crypto::sha256_hex;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator::team_and_comments as pg_tc;
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn list_threads(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let status_raw = req.query_first("status").unwrap_or("all");
    let status_filter = match status_raw {
        "all" => None,
        "open" => Some("open"),
        "resolved" => Some("resolved"),
        _ => {
            return Err(with_no_store_err(ApiError::bad_request(
                "status 쿼리를 확인해 주세요.",
            )))
        }
    };
    let limit = parse_query_i64(req, "limit");
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.view {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        )));
    }
    let data = pg_tc::list_team_comment_threads(pool, actor, work_id, status_filter, limit)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "workId": work_id,
            "capabilities": capabilities_json(work.access),
            "items": data.get("items").cloned().unwrap_or_else(|| json!([])),
            "nextCursor": Value::Null,
        }),
    ))
}

pub(super) fn get_thread(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.view {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        )));
    }
    let data = pg_tc::list_team_comment_threads(pool, actor, work_id, None, Some(200))
        .map_err(map_pg_rw_err)?;
    let thread = data
        .get("items")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|t| t.get("id").and_then(Value::as_str) == Some(thread_id))
        })
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요.")))?;
    Ok(clean_json_resp(200, thread))
}

pub(super) fn create_thread(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.comment {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품에 팀 검수 댓글을 작성할 권한이 없어요.",
        )));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("댓글 생성 요청 형식이 올바르지 않아요.")))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "anchor" | "body" | "mentions" | "visibility" | "target"
        )
    }) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let visibility = obj
        .get("visibility")
        .and_then(Value::as_str)
        .unwrap_or("internal");
    if !matches!(visibility, "internal" | "external") {
        return Err(with_no_store_err(ApiError::bad_request(
            "댓글 공개 범위가 올바르지 않아요.",
        )));
    }
    if visibility == "internal" && !work.access.edit {
        return Err(with_no_store_err(ApiError::forbidden(
            "내부 댓글은 편집 권한자만 만들거나 공개 범위를 바꿀 수 있어요.",
        )));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        false,
    )
    .map_err(with_no_store_err)?;
    let anchor = validate_anchor(obj.get("anchor")).map_err(with_no_store_err)?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 4_000)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("댓글 내용을 입력해 주세요.")))?;
    let mentions_vec = validate_mentions(obj.get("mentions")).map_err(with_no_store_err)?;
    let mentions = serde_json::to_value(&mentions_vec)
        .map_err(|_| with_no_store_err(ApiError::bad_request("멘션 형식을 확인해 주세요.")))?;
    let target = validate_target(obj.get("target")).map_err(with_no_store_err)?;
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
    let created = pg_tc::create_team_comment_thread(
        pool,
        actor,
        pg_tc::CreateThreadInput {
            work_id: work_id.to_string(),
            mutation_id,
            request_hash: req_hash,
            anchor,
            visibility: visibility.to_string(),
            target,
            body: body_text.to_string(),
            mentions,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, created))
}

pub(super) fn add_reply(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.comment {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품에 팀 검수 댓글을 작성할 권한이 없어요.",
        )));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("답글 요청 형식이 올바르지 않아요.")))?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "mutationId" | "body" | "mentions"))
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        false,
    )
    .map_err(with_no_store_err)?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 4_000)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("답글 내용을 입력해 주세요.")))?;
    let mentions_vec = validate_mentions(obj.get("mentions")).map_err(with_no_store_err)?;
    let mentions = serde_json::to_value(&mentions_vec)
        .map_err(|_| with_no_store_err(ApiError::bad_request("멘션 형식을 확인해 주세요.")))?;
    let req_hash = sha256_hex(
        json!(["reply_add", thread_id, body_text, &mentions])
            .to_string()
            .as_bytes(),
    );
    let reply = pg_tc::reply_team_comment(
        pool,
        actor,
        pg_tc::ReplyThreadInput {
            work_id: work_id.to_string(),
            thread_id: thread_id.to_string(),
            mutation_id,
            request_hash: req_hash,
            body: body_text.to_string(),
            mentions,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, reply))
}

pub(super) fn transition_thread(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    resolved: bool,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.edit {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 해결하거나 다시 열 권한이 없어요.",
        )));
    }
    let out = pg_tc::set_team_comment_resolution(pool, actor, work_id, thread_id, resolved)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

pub(super) fn reanchor_thread(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.edit {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 댓글의 위치를 변경할 권한이 없어요.",
        )));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("리앵커 요청 형식이 올바르지 않아요.")))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "anchor" | "expectedActivitySequence"
        )
    }) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        true,
    )
    .map_err(with_no_store_err)?;
    let anchor = validate_anchor(obj.get("anchor")).map_err(with_no_store_err)?;
    let expected_seq = parse_expected_seq(obj.get("expectedActivitySequence"))
        .map_err(with_no_store_err)? as i64;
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
    let out = pg_tc::reanchor_team_comment(
        pool,
        actor,
        pg_tc::ReanchorThreadInput {
            work_id: work_id.to_string(),
            thread_id: thread_id.to_string(),
            mutation_id,
            request_hash: req_hash,
            expected_activity_sequence: expected_seq,
            anchor,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

pub(super) fn set_visibility(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.edit {
        return Err(with_no_store_err(ApiError::forbidden(
            "내부 댓글은 편집 권한자만 만들거나 공개 범위를 바꿀 수 있어요.",
        )));
    }
    let parsed = parse_json_no_store(req)?;
    let obj = parsed.as_object().ok_or_else(|| {
        with_no_store_err(ApiError::bad_request(
            "공개 범위 변경 요청 형식이 올바르지 않아요.",
        ))
    })?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "visibility" | "expectedActivitySequence"
        )
    }) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let mutation_id = resolve_mutation_id(
        obj.get("mutationId").and_then(Value::as_str),
        req.single_header("idempotency-key"),
        true,
    )
    .map_err(with_no_store_err)?;
    let visibility = obj
        .get("visibility")
        .and_then(Value::as_str)
        .filter(|v| matches!(*v, "internal" | "external"))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "공개 범위는 internal 또는 external이어야 해요.",
            ))
        })?;
    let expected_seq = parse_expected_seq(obj.get("expectedActivitySequence"))
        .map_err(with_no_store_err)?;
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
    let out = pg_tc::set_team_comment_visibility(
        pool,
        actor,
        work_id,
        thread_id,
        &mutation_id,
        &req_hash,
        visibility,
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

pub(super) fn mark_read(
    pool: &PgRwPool,
    work_id: &str,
    thread_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.view {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        )));
    }
    let data = pg_tc::list_team_comment_threads(pool, actor, work_id, None, Some(200))
        .map_err(map_pg_rw_err)?;
    let target = data
        .get("items")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|t| t.get("id").and_then(Value::as_str) == Some(thread_id))
        })
        .ok_or_else(|| with_no_store_err(ApiError::not_found("팀 검수 댓글을 찾을 수 없어요.")))?;
    let seq = target
        .get("lastActivitySequence")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .max(0);
    let out = pg_tc::mark_team_comment_read(pool, actor, work_id, thread_id, seq)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

pub(super) fn mark_all_read(
    pool: &PgRwPool,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.view {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 팀 검수 댓글을 볼 권한이 없어요.",
        )));
    }
    let data = pg_tc::list_team_comment_threads(pool, actor, work_id, None, Some(200))
        .map_err(map_pg_rw_err)?;
    let empty = Vec::new();
    let threads = data
        .get("items")
        .and_then(Value::as_array)
        .unwrap_or(&empty);
    let mut read_count = 0usize;
    let mut last_read_at = Value::Null;
    for t in threads {
        let Some(tid) = t.get("id").and_then(Value::as_str) else {
            continue;
        };
        let seq = t
            .get("lastActivitySequence")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0);
        let res = pg_tc::mark_team_comment_read(pool, actor, work_id, tid, seq)
            .map_err(map_pg_rw_err)?;
        last_read_at = res.get("readAt").cloned().unwrap_or(Value::Null);
        read_count += 1;
    }
    Ok(clean_json_resp(
        200,
        json!({
            "workId": work_id,
            "readCount": read_count,
            "readAt": last_read_at,
        }),
    ))
}
