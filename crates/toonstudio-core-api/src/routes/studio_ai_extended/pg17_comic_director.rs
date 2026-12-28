#![forbid(unsafe_code)]
//! AI 코믹 디렉터 6테이블 PG17 어댑터 (`0052`).
//!
//! 주의/차이점:
//! - `list_jobs`는 비잠금 읽기 전용(`CASE WHEN` 투영)으로 유지하며 `mark_expired_jobs_unknown`을 GET에서 호출하지 않는다.
//! - `pg_rw::studio_ai::comic_director`는 모든 쿼리를 `"userId" = $1::text`로 강제하므로 교차 사용자 스태프 열람 API가 없다.
//! - `delete_session`은 `"userId"` 소유자·활성 계정 검증 후 삭제한다(`0052` FK `ON DELETE CASCADE`; NestJS 컨트롤러에는 DELETE 라우트가 없고 Rust 비-PG17 `comic_director.rs`와 계약 일치).

use serde_json::{json, Value};

use super::super::CoreState;
use super::comic_director::{
    parse_opt_enum, parse_opt_id, parse_opt_text, parse_opt_u64, parse_payload_obj, path_segments,
    require_user_and_sid, ARTIFACT_KINDS, BIBLE_STATUSES, JOB_KINDS, JOB_STATUSES, STAGES,
    STATUSES,
};
use super::pg17_common::{
    map_pg_rw_err, private_no_store_json, require_pg_pool, with_no_store_err, STUDIO_AI_DOMAIN,
};
use super::{is_safe_identifier, parse_json_object, parse_optional_json_object};
use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_ai::comic_director::{
    append_visual_bible_revision, create_approval, create_artifact, create_job, create_session,
    current_approval, delete_session, get_session, list_artifacts, list_job_events, list_jobs,
    list_sessions, list_visual_bible_revisions, update_job, update_session, ComicDirectorJobEvent,
    CreateApprovalInput, CreateArtifactInput, CreateJobInput, CreateSessionInput,
    PublishVisualBibleInput, UpdateJobInput, UpdateSessionInput,
};
use crate::security_middleware::{ApiError, RequestContext};

fn event_to_json(ev: &ComicDirectorJobEvent) -> Value {
    json!({
        "id": ev.id,
        "jobId": ev.job_id,
        "sessionId": ev.session_id,
        "sequence": ev.sequence,
        "type": ev.event_type,
        "payload": ev.payload,
        "createdAt": ev.created_at,
    })
}

fn not_found_session() -> ApiError {
    with_no_store_err(ApiError::not_found("AI 코믹 디렉터 세션을 찾을 수 없어요."))
}

fn not_found_job() -> ApiError {
    with_no_store_err(ApiError::not_found("AI 코믹 디렉터 작업을 찾을 수 없어요."))
}

fn handle_sessions(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, None).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let limit = match req.query_first("limit") {
            None => 20_i64,
            Some(r) => r
                .trim()
                .parse::<i64>()
                .ok()
                .filter(|&n| (1..=100).contains(&n))
                .ok_or_else(|| {
                    with_no_store_err(ApiError::bad_request("limit은 1~100 정수여야 해요."))
                })?,
        };
        let list = list_sessions(pool, &uid, limit).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        return Ok(private_no_store_json(200, &json!(list)));
    }
    let body = parse_optional_json_object(&req.body, "세션 생성 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;
    let cid = parse_opt_id(body.get("id"), "id").map_err(with_no_store_err)?;
    let wid = parse_opt_id(body.get("workId"), "workId").map_err(with_no_store_err)?;
    let rid = parse_opt_id(body.get("remixSourceWorkId"), "remixSourceWorkId")
        .map_err(with_no_store_err)?;
    if wid.is_some() && rid.is_some() {
        return Err(with_no_store_err(ApiError::bad_request(
            "세션은 workId와 remixSourceWorkId를 동시에 가질 수 없어요.",
        )));
    }
    let title = parse_opt_text(body.get("title"), "title", 240).map_err(with_no_store_err)?;
    let stage = parse_opt_enum(body.get("stage"), STAGES, "stage").map_err(with_no_store_err)?;
    let status = parse_opt_enum(body.get("status"), STATUSES, "status").map_err(with_no_store_err)?;
    let base_rev = match body.get("baseDocumentRevision") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s.trim().is_empty() => None,
        v => parse_opt_text(v, "baseDocumentRevision", 200).map_err(with_no_store_err)?,
    };
    let payload_val = parse_payload_obj(body.get("payload"), "payload").map_err(with_no_store_err)?;
    let created = create_session(
        pool,
        &uid,
        CreateSessionInput {
            id: Some(cid.unwrap_or_else(|| format!("cds_{}", random_uuid_v4()))),
            work_id: wid,
            remix_source_work_id: rid,
            title,
            stage,
            status,
            base_document_revision: base_rev,
            payload: payload_val,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
    Ok(private_no_store_json(201, &json!(created)))
}

fn handle_session_item(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    sid: &str,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid)).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    match req.method {
        HttpMethod::Get | HttpMethod::Head => {
            let sess = get_session(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
                .ok_or_else(not_found_session)?;
            let bibles = list_visual_bible_revisions(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            let jobs = list_jobs(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            let artifacts =
                list_artifacts(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            let approval =
                current_approval(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            Ok(private_no_store_json(
                200,
                &json!({
                    "session": sess,
                    "visualBibleRevisions": bibles,
                    "jobs": jobs,
                    "artifacts": artifacts,
                    "approval": approval,
                }),
            ))
        }
        HttpMethod::Patch => {
            let body = parse_json_object(&req.body, "세션 수정 요청 본문이 올바르지 않아요.")
                .map_err(with_no_store_err)?;
            let exp_rev = parse_opt_u64(
                body.get("expectedRevision"),
                "expectedRevision",
                1,
                i32::MAX as u64,
            )
            .map_err(with_no_store_err)?;
            let next_title =
                parse_opt_text(body.get("title"), "title", 240).map_err(with_no_store_err)?;
            let next_stage =
                parse_opt_enum(body.get("stage"), STAGES, "stage").map_err(with_no_store_err)?;
            let next_status =
                parse_opt_enum(body.get("status"), STATUSES, "status").map_err(with_no_store_err)?;
            let next_payload = body
                .get("payload")
                .map(|v| parse_payload_obj(Some(v), "payload"))
                .transpose()
                .map_err(with_no_store_err)?;
            let has_base = body.contains_key("baseDocumentRevision");
            let next_base = if has_base {
                let parsed = match body.get("baseDocumentRevision") {
                    None | Some(Value::Null) => None,
                    Some(Value::String(s)) if s.trim().is_empty() => None,
                    v => parse_opt_text(v, "baseDocumentRevision", 200).map_err(with_no_store_err)?,
                };
                Some(parsed)
            } else {
                None
            };

            let current = get_session(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
                .ok_or_else(not_found_session)?;
            let expected_i32 = exp_rev.map_or(current.revision, |v| v as i32);
            if expected_i32 != current.revision {
                return Err(with_no_store_err(ApiError::conflict(
                    "SESSION_REVISION_CONFLICT",
                    "세션이 다른 화면에서 변경됐어요.",
                    Some(json!({
                        "currentRevision": current.revision,
                        "currentSession": current,
                    })),
                )));
            }
            let updated = update_session(
                pool,
                &uid,
                sid,
                UpdateSessionInput {
                    expected_revision: expected_i32,
                    title: next_title,
                    stage: next_stage,
                    status: next_status,
                    base_document_revision: next_base,
                    payload: next_payload,
                },
            )
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            match updated {
                Some(sess) => Ok(private_no_store_json(200, &json!(sess))),
                None => Err(with_no_store_err(ApiError::conflict(
                    "SESSION_REVISION_CONFLICT",
                    "세션이 다른 화면에서 변경됐어요.",
                    None,
                ))),
            }
        }
        HttpMethod::Delete => {
            let deleted = delete_session(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            if !deleted {
                return Err(not_found_session());
            }
            Ok(private_no_store_json(
                200,
                &json!({ "deleted": true, "sessionId": sid }),
            ))
        }
        _ => Err(with_no_store_err(ApiError::not_found("Cannot handle route"))),
    }
}

fn handle_visual_bible(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    sid: &str,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid)).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let _ = get_session(pool, &uid, sid)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_session)?;
        let revs = list_visual_bible_revisions(pool, &uid, sid)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        return Ok(private_no_store_json(200, &json!(revs)));
    }
    let body = parse_json_object(&req.body, "작품 기준 저장 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;
    let exp_rev = parse_opt_u64(
        body.get("expectedSessionRevision"),
        "expectedSessionRevision",
        1,
        i32::MAX as u64,
    )
    .map_err(with_no_store_err)?;
    let status = parse_opt_enum(body.get("status"), BIBLE_STATUSES, "status")
        .map_err(with_no_store_err)?;
    let payload_val = if body.contains_key("payload") {
        parse_payload_obj(body.get("payload"), "payload").map_err(with_no_store_err)?
    } else {
        parse_payload_obj(Some(&Value::Object(body)), "payload").map_err(with_no_store_err)?
    };
    let digest = sha256_hex(payload_val.to_string().as_bytes());
    let http_status = if req.method == HttpMethod::Post { 201 } else { 200 };

    let current = get_session(pool, &uid, sid)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(not_found_session)?;
    let expected_i32 = exp_rev.map_or(current.revision, |v| v as i32);
    if expected_i32 != current.revision {
        return Err(with_no_store_err(ApiError::conflict(
            "SESSION_REVISION_CONFLICT",
            "세션이 변경되어 작품 기준을 게시하지 못했어요.",
            Some(json!({
                "currentRevision": current.revision,
                "currentSession": current,
            })),
        )));
    }
    let published = append_visual_bible_revision(
        pool,
        &uid,
        sid,
        PublishVisualBibleInput {
            expected_session_revision: expected_i32,
            status,
            source_digest: digest,
            payload: payload_val,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
    .ok_or_else(|| {
        with_no_store_err(ApiError::conflict(
            "SESSION_REVISION_CONFLICT",
            "세션이 변경되어 작품 기준을 게시하지 못했어요.",
            None,
        ))
    })?;
    let r = published.revision;
    Ok(private_no_store_json(
        http_status,
        &json!({
            "id": r.id,
            "sessionId": r.session_id,
            "revision": r.revision,
            "status": r.status,
            "sourceDigest": r.source_digest,
            "payload": r.payload,
            "createdAt": r.created_at,
            "session": published.session,
        }),
    ))
}

fn handle_jobs(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    sid: &str,
    jid_opt: Option<&str>,
    events_only: bool,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid)).map_err(with_no_store_err)?;
    if jid_opt.is_some_and(|j| !is_safe_identifier(j, 160)) {
        return Err(with_no_store_err(ApiError::bad_request(
            "jobId 형식이 올바르지 않아요.",
        )));
    }
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if events_only {
        let after = req
            .query_first("after")
            .map(|r| {
                r.trim().parse::<i32>().map_err(|_| {
                    with_no_store_err(ApiError::bad_request("after는 0 이상의 정수여야 해요."))
                })
            })
            .transpose()?
            .unwrap_or(0);
        if after < 0 {
            return Err(with_no_store_err(ApiError::bad_request(
                "after는 0 이상의 정수여야 해요.",
            )));
        }
        let _ = get_session(pool, &uid, sid)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_session)?;
        if let Some(jid) = jid_opt {
            let jobs = list_jobs(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            if !jobs.iter().any(|j| j.id == jid) {
                return Err(not_found_job());
            }
        }
        let evs = list_job_events(pool, &uid, sid, jid_opt, after)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        let out: Vec<Value> = evs.iter().map(event_to_json).collect();
        return Ok(private_no_store_json(200, &json!(out)));
    }

    match (&req.method, jid_opt) {
        (HttpMethod::Get | HttpMethod::Head, None) => {
            let _ = get_session(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
                .ok_or_else(not_found_session)?;
            let jobs = list_jobs(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            Ok(private_no_store_json(200, &json!(jobs)))
        }
        (HttpMethod::Get | HttpMethod::Head, Some(jid)) => {
            let _ = get_session(pool, &uid, sid)
                .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
                .ok_or_else(not_found_session)?;
            let jobs = list_jobs(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            let found = jobs.into_iter().find(|j| j.id == jid).ok_or_else(not_found_job)?;
            Ok(private_no_store_json(200, &json!(found)))
        }
        (HttpMethod::Post, None) => {
            let body = parse_json_object(&req.body, "작업 생성 요청 본문이 올바르지 않아요.")
                .map_err(with_no_store_err)?;
            let op_id = parse_opt_id(body.get("operationId"), "operationId")
                .map_err(with_no_store_err)?
                .unwrap_or_else(|| format!("op_{}", random_uuid_v4()));
            let kind = parse_opt_enum(body.get("kind"), JOB_KINDS, "kind")
                .map_err(with_no_store_err)?
                .ok_or_else(|| {
                    with_no_store_err(ApiError::bad_request("지원하지 않는 작업 kind예요."))
                })?;
            let progress_total = parse_opt_u64(body.get("progressTotal"), "progressTotal", 0, 100_000)
                .map_err(with_no_store_err)?
                .unwrap_or(0) as i32;
            let lease_ms = parse_opt_u64(body.get("leaseMs"), "leaseMs", 5_000, 300_000)
                .map_err(with_no_store_err)?
                .map(|v| v as i32);
            let payload_val =
                parse_payload_obj(body.get("payload"), "payload").map_err(with_no_store_err)?;
            let job = create_job(
                pool,
                &uid,
                sid,
                CreateJobInput {
                    operation_id: op_id,
                    kind,
                    progress_total,
                    payload: payload_val,
                    lease_ms,
                },
            )
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_session)?;
            Ok(private_no_store_json(201, &json!(job)))
        }
        (HttpMethod::Patch, Some(jid)) => {
            let body = parse_json_object(&req.body, "작업 수정 요청 본문이 올바르지 않아요.")
                .map_err(with_no_store_err)?;
            let next_status = parse_opt_enum(body.get("status"), JOB_STATUSES, "status")
                .map_err(with_no_store_err)?;
            let next_done = parse_opt_u64(body.get("progressDone"), "progressDone", 0, 100_000)
                .map_err(with_no_store_err)?
                .map(|v| v as i32);
            let next_total = parse_opt_u64(body.get("progressTotal"), "progressTotal", 0, 100_000)
                .map_err(with_no_store_err)?
                .map(|v| v as i32);
            let next_lease: Option<Option<i32>> = match body.get("leaseMs") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(v) => {
                    let ms = parse_opt_u64(Some(v), "leaseMs", 5_000, 300_000)
                        .map_err(with_no_store_err)?
                        .ok_or_else(|| {
                            with_no_store_err(ApiError::bad_request(
                                "leaseMs은 5000~300000 정수여야 해요.",
                            ))
                        })?;
                    Some(Some(ms as i32))
                }
            };
            let next_result: Option<Option<Value>> = match body.get("result") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(rv) => Some(Some(
                    parse_payload_obj(Some(rv), "result").map_err(with_no_store_err)?,
                )),
            };
            let next_error: Option<Option<String>> = body.get("error").map(|ev| {
                ev.as_str()
                    .map(|s| s.chars().take(4_000).collect::<String>())
            });
            let event_type = parse_opt_text(body.get("eventType"), "eventType", 80)
                .map_err(with_no_store_err)?;
            let event_payload = body
                .get("eventPayload")
                .map(|v| parse_payload_obj(Some(v), "eventPayload"))
                .transpose()
                .map_err(with_no_store_err)?;

            let jobs = list_jobs(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
            let existing = jobs.into_iter().find(|j| j.id == jid).ok_or_else(not_found_job)?;
            let eff_done = next_done.unwrap_or(existing.progress_done);
            let eff_total = next_total.unwrap_or(existing.progress_total);
            if eff_done > eff_total {
                return Err(with_no_store_err(ApiError::conflict(
                    "JOB_PROGRESS_INVALID",
                    "완료 작업 수는 전체 작업 수보다 클 수 없어요.",
                    None,
                )));
            }
            let updated = update_job(
                pool,
                &uid,
                sid,
                jid,
                UpdateJobInput {
                    status: next_status,
                    progress_done: next_done,
                    progress_total: next_total,
                    result: next_result,
                    error: next_error,
                    lease_ms: next_lease,
                    event_type,
                    event_payload,
                },
            )
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_job)?;
            Ok(private_no_store_json(200, &json!(updated)))
        }
        _ => Err(with_no_store_err(ApiError::not_found("Cannot handle route"))),
    }
}

fn handle_artifacts(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    sid: &str,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid)).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let _ = get_session(pool, &uid, sid)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_session)?;
        let list =
            list_artifacts(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        return Ok(private_no_store_json(200, &json!(list)));
    }
    let body = parse_json_object(&req.body, "산출물 생성 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;
    let kind = parse_opt_enum(body.get("kind"), ARTIFACT_KINDS, "kind")
        .map_err(with_no_store_err)?
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request("지원하지 않는 산출물 kind예요."))
        })?;
    let pid = parse_opt_id(body.get("panelId"), "panelId").map_err(with_no_store_err)?;
    let parent =
        parse_opt_id(body.get("parentArtifactId"), "parentArtifactId").map_err(with_no_store_err)?;
    let asset = parse_opt_id(body.get("assetId"), "assetId").map_err(with_no_store_err)?;
    let payload_val =
        parse_payload_obj(body.get("payload"), "payload").map_err(with_no_store_err)?;
    let created = create_artifact(
        pool,
        &uid,
        sid,
        CreateArtifactInput {
            panel_id: pid,
            parent_artifact_id: parent,
            kind,
            asset_id: asset,
            payload: payload_val,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
    .ok_or_else(not_found_session)?;
    Ok(private_no_store_json(201, &json!(created)))
}

fn handle_approval(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    sid: &str,
    post_status: u16,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid)).map_err(with_no_store_err)?;
    let pool = require_pg_pool(state, STUDIO_AI_DOMAIN)?;
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let _ = get_session(pool, &uid, sid)
            .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
            .ok_or_else(not_found_session)?;
        let current =
            current_approval(pool, &uid, sid).map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?;
        return Ok(private_no_store_json(200, &json!(current)));
    }
    let body = parse_optional_json_object(&req.body, "승인 요청 본문이 올바르지 않아요.")
        .map_err(with_no_store_err)?;
    let exp_rev = parse_opt_u64(
        body.get("expectedRevision"),
        "expectedRevision",
        1,
        i32::MAX as u64,
    )
    .map_err(with_no_store_err)?;
    let explicit_digest = parse_opt_text(body.get("candidateDigest"), "candidateDigest", 128)
        .map_err(with_no_store_err)?;
    let payload_val =
        parse_payload_obj(body.get("payload"), "payload").map_err(with_no_store_err)?;

    let sess = get_session(pool, &uid, sid)
        .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
        .ok_or_else(not_found_session)?;
    let expected_i32 = exp_rev.map_or(sess.revision, |v| v as i32);
    if expected_i32 != sess.revision {
        return Err(with_no_store_err(ApiError::conflict(
            "APPROVAL_REVISION_CONFLICT",
            "검수 기준이 바뀌었어요.",
            Some(json!({ "currentRevision": sess.revision })),
        )));
    }
    let digest = explicit_digest.unwrap_or_else(|| sha256_hex(sess.payload.to_string().as_bytes()));
    let approved = create_approval(
        pool,
        &uid,
        sid,
        CreateApprovalInput {
            expected_revision: expected_i32,
            candidate_digest: digest,
            payload: payload_val,
        },
    )
    .map_err(|e| map_pg_rw_err(STUDIO_AI_DOMAIN, e))?
    .ok_or_else(|| {
        with_no_store_err(ApiError::conflict(
            "APPROVAL_REVISION_CONFLICT",
            "검수 기준이 바뀌었어요.",
            None,
        ))
    })?;
    Ok(private_no_store_json(post_status, &json!(approved)))
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let (lower, orig) = (path_segments(&req.normalized_lower_path), path_segments(&req.path));
    if lower.len() != orig.len() {
        return Ok(None);
    }
    match (&req.method, lower.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions"]) => {
            handle_sessions(state, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Patch | HttpMethod::Delete, ["api", "studio-ai", "comic-director", "sessions", _]) => {
            handle_session_item(state, req, ctx, orig[4]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Put | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "visual-bible"]) => {
            handle_visual_bible(state, req, ctx, orig[4]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "jobs"]) => {
            handle_jobs(state, req, ctx, orig[4], None, false).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Patch, ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _]) => {
            handle_jobs(state, req, ctx, orig[4], Some(orig[6]), false).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _, "events"]) => {
            handle_jobs(state, req, ctx, orig[4], Some(orig[6]), true).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "comic-director", "sessions", _, "job-events"]) => {
            handle_jobs(state, req, ctx, orig[4], None, true).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "artifacts"]) => {
            handle_artifacts(state, req, ctx, orig[4]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "approval"]) => {
            handle_approval(state, req, ctx, orig[4], 201).map(Some)
        }
        (HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "approve"]) => {
            handle_approval(state, req, ctx, orig[4], 200).map(Some)
        }
        _ => Ok(None),
    }
}
