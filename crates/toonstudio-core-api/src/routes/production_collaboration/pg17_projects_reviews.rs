#![forbid(unsafe_code)]
//! PG17 직접 연동: 제작 프로젝트·인박스·외부 검수·42개 도메인 커맨드(8개 라우트).
//!
//! - `execute_project_command`의 `dispatch_fn` 내부에서는 재귀적으로 `PgRwPool`을 호출하지 않는다.
//! - `pg_rw::studio_project_graph` 미연결 상태이므로 `submit-task-output`은 인메모리 원장 폴백 없이
//!   순수 `handle_workflow_review_command_pure(..., 1)`로만 처리한다.

use serde_json::Value;

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::commands_adapter::{
    self as pg_commands, ExecuteProjectCommandInput,
};
use crate::pg_rw::production_collaboration::projects::{
    self as pg_projects,
    external_reviews::{self as pg_ext, PublicReviewSubmitInput},
    CreateProjectInput,
};
use crate::pg_rw::production_collaboration::map_api_error_to_pg_rw;
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::commands_ops_governance::handle_ops_governance_command;
use super::commands_planning_collab::handle_planning_collab_command;
use super::commands_workflow_review::{
    apply_resubmit_for_review, assert_task_and_workflow_safety, handle_workflow_review_command_pure,
};
use super::gzip_response::conditional_gzip_json;
use super::ledger::{now_ms, stable_production_fingerprint};
use super::pg17::{
    map_pg_rw_err, parse_json_object_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool, require_uuid_pg,
};
use super::project_aggregate::{
    commit_production_aggregate, create_production_project_aggregate, is_valid_cover_url, str_f,
    COLLABORATION_MODELS,
};

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, segs) {
        (HttpMethod::Post, [pr_kw]) if pr_kw.eq_ignore_ascii_case("projects") => {
            create_project(state, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pr_kw]) if pr_kw.eq_ignore_ascii_case("projects") => {
            list_projects(state, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [in_kw]) if in_kw.eq_ignore_ascii_case("inbox") => {
            get_personal_inbox(state, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pr_kw, pid])
            if pr_kw.eq_ignore_ascii_case("projects") =>
        {
            get_project(state, req, ctx, pid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [wk_kw, wid, pr_kw])
            if wk_kw.eq_ignore_ascii_case("works") && pr_kw.eq_ignore_ascii_case("project") =>
        {
            get_project_by_work(state, req, ctx, wid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pub_kw, pid, rid])
            if pub_kw.eq_ignore_ascii_case("public-reviews") =>
        {
            get_external_review(state, req, pid, rid).map(Some)
        }
        (HttpMethod::Post, [pub_kw, pid, rid, resp_kw])
            if pub_kw.eq_ignore_ascii_case("public-reviews")
                && resp_kw.eq_ignore_ascii_case("responses") =>
        {
            submit_external_review(state, req, pid, rid).map(Some)
        }
        (HttpMethod::Post, [pr_kw, pid, cmd_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && cmd_kw.eq_ignore_ascii_case("commands") =>
        {
            execute_command(state, req, ctx, pid).map(Some)
        }
        _ => Ok(None),
    }
}

fn auth_headers(req: &HttpRequest) -> Vec<&str> {
    req.headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("authorization"))
        .map(|(_, v)| v.as_str())
        .collect()
}

fn create_project(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let project_id = require_id_pg(
        body.get("projectId").and_then(Value::as_str).unwrap_or(""),
        "projectId",
    )?;
    let work_id = require_id_pg(
        body.get("workId").and_then(Value::as_str).unwrap_or(""),
        "workId",
    )?;
    let org_id = match body.get("organizationId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(require_id_pg(s, "organizationId")?),
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "organizationId 형식이 올바르지 않아요.",
            )))
        }
    };
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    if title.is_empty() || title.chars().count() > 240 {
        return Err(private_no_store_err(ApiError::bad_request(
            "title은 1~240자로 입력해야 해요.",
        )));
    }
    let collab_model = body
        .get("collaborationModel")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if !COLLABORATION_MODELS.contains(&collab_model.as_str()) {
        return Err(private_no_store_err(ApiError::bad_request(
            "collaborationModel이 올바르지 않아요.",
        )));
    }
    let owner_party_id = require_id_pg(
        body.get("ownerPartyId").and_then(Value::as_str).unwrap_or(""),
        "ownerPartyId",
    )?;
    let owner_display_name = body
        .get("ownerDisplayName")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    if owner_display_name.is_empty() || owner_display_name.chars().count() > 120 {
        return Err(private_no_store_err(ApiError::bad_request(
            "ownerDisplayName은 1~120자로 입력해야 해요.",
        )));
    }
    let mutation_id = require_uuid_pg(body.get("clientMutationId"), "clientMutationId")?;
    let explicit_cover: Option<Option<String>> = match body.get("coverImageUrl") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) if is_valid_cover_url(s) => Some(Some(s.trim().to_string())),
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "표지 이미지는 https URL 또는 data:image URL이어야 해요.",
            )))
        }
    };
    let cover_image_url = match explicit_cover {
        Some(v) => v,
        None => pg_projects::find_work_cover_image_url(pool, &actor_id, &work_id)
            .map_err(map_pg_rw_err)?
            .map(|s| s.trim().to_string())
            .filter(|s| is_valid_cover_url(s)),
    };

    let req_digest = stable_production_fingerprint(&Value::Object(body));
    let at = format_iso8601_utc(now_ms());
    let initial = create_production_project_aggregate(
        &project_id,
        &work_id,
        org_id.as_deref(),
        &title,
        cover_image_url.as_deref(),
        &collab_model,
        &owner_party_id,
        &actor_id,
        &owner_display_name,
        &at,
    );
    let after_dig = stable_production_fingerprint(&initial);
    let committed = commit_production_aggregate(
        &initial,
        0,
        Some(&owner_party_id),
        "project-created",
        "project",
        &project_id,
        None,
        Some(&after_dig),
        &at,
        &random_uuid_v4(),
        initial.clone(),
    )
    .map_err(private_no_store_err)?;

    let res = pg_projects::create_project(
        pool,
        CreateProjectInput {
            actor_user_id: actor_id,
            aggregate: committed,
            mutation_id,
            request_digest: req_digest,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &res.to_json()))
}

fn list_projects(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let payload = pg_projects::list_projects(pool, &actor_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn get_personal_inbox(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let payload = pg_projects::get_personal_inbox(pool, &actor_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn get_project(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let rec = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    Ok(conditional_gzip_json(req, 200, &rec.to_json()))
}

fn get_project_by_work(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let work_id = require_id_pg(raw_wid, "workId")?;
    let rec = pg_projects::get_project_by_work(pool, &actor_id, &work_id).map_err(map_pg_rw_err)?;
    Ok(conditional_gzip_json(req, 200, &rec.to_json()))
}

fn get_external_review(
    state: &CoreState,
    req: &HttpRequest,
    raw_pid: &str,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let review_id = require_id_pg(raw_rid, "reviewId")?;
    let auths = auth_headers(req);
    let token = pg_ext::extract_external_review_token(&auths, req.query_first("token"))
        .map_err(map_pg_rw_err)?;
    let payload = pg_ext::get_external_review(pool, &project_id, &review_id, &token, now_ms())
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn submit_external_review(
    state: &CoreState,
    req: &HttpRequest,
    raw_pid: &str,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let review_id = require_id_pg(raw_rid, "reviewId")?;
    let auths = auth_headers(req);
    // Authorization 헤더가 존재하면 본문 파싱 전에 검증하며 body.token 폴백을 허용하지 않는다.
    let hdr_token = if !auths.is_empty() {
        Some(pg_ext::extract_external_review_token(&auths, None).map_err(map_pg_rw_err)?)
    } else {
        None
    };
    let body = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let token = match hdr_token {
        Some(t) => t,
        None => {
            let body_tok = body.get("token").and_then(Value::as_str);
            pg_ext::extract_external_review_token(&[], body_tok).map_err(map_pg_rw_err)?
        }
    };
    let response_id = require_uuid_pg(body.get("responseId"), "responseId")?;
    let reviewer_name = body
        .get("reviewerName")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let decision = body
        .get("decision")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let note = body
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let payload = pg_ext::submit_external_review(
        pool,
        PublicReviewSubmitInput {
            project_id,
            review_id,
            response_id,
            token,
            reviewer_name,
            decision,
            note,
        },
        now_ms(),
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn dispatch_single_pure(
    agg: &Value,
    cmd: &Value,
    actor_id: &str,
    at: &str,
) -> Result<(Value, Option<Value>), ApiError> {
    if let Some(r) = handle_planning_collab_command(agg, cmd, actor_id)? {
        return Ok((r.aggregate, r.derived));
    }
    if let Some(r) = handle_workflow_review_command_pure(agg, cmd, actor_id, at, 1)? {
        return Ok((r.aggregate, r.derived));
    }
    if let Some(r) = handle_ops_governance_command(agg, cmd, actor_id, at)? {
        return Ok((r.aggregate, r.derived));
    }
    Err(ApiError::bad_request(pg_commands::UNSUPPORTED_COMMAND_MSG))
}

fn execute_command(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    // 본문 파싱 전에 프로젝트 접근 권한을 선확인한다.
    let rec = pg_projects::get_project(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    if !rec.access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "이 제작 프로젝트를 변경할 권한이 없어요.",
        )));
    }
    let body = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let expected_revision = body
        .get("expectedRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (0..=2_147_483_647).contains(&r))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("expectedRevision이 올바르지 않아요."))
        })?;
    let mutation_id = require_uuid_pg(body.get("mutationId"), "mutationId")?;
    let command = body
        .get("command")
        .filter(|v| v.is_object())
        .cloned()
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("command 객체가 필요해요."))
        })?;
    let req_digest = stable_production_fingerprint(&Value::Object(body));
    let actor_for_tx = actor_id.clone();

    let res = pg_commands::execute_project_command(
        pool,
        ExecuteProjectCommandInput {
            actor_user_id: actor_id,
            project_id,
            expected_revision,
            mutation_id,
            command,
            request_digest: Some(req_digest),
        },
        move |current, cmd, access, at| {
            // 트랜잭션 클로저 내부에서 재귀 DB 호출 금지.
            if str_f(cmd, "type") == "resubmit-for-review" {
                let work_access = access.to_work_access().ok_or_else(|| {
                    PgRwError::Forbidden("이 제작 프로젝트를 변경할 권한이 없어요.".to_string())
                })?;
                let actor_step = actor_for_tx.clone();
                let res = apply_resubmit_for_review(
                    current,
                    cmd,
                    &actor_for_tx,
                    at,
                    work_access,
                    move |before, step| {
                        let (next_agg, _) = dispatch_single_pure(before, step, &actor_step, at)?;
                        assert_task_and_workflow_safety(before, &next_agg, at)?;
                        Ok(next_agg)
                    },
                )
                .map_err(map_api_error_to_pg_rw)?;
                Ok((res.aggregate, res.derived))
            } else {
                let (next_agg, derived) =
                    dispatch_single_pure(current, cmd, &actor_for_tx, at)
                        .map_err(map_api_error_to_pg_rw)?;
                assert_task_and_workflow_safety(current, &next_agg, at)
                    .map_err(map_api_error_to_pg_rw)?;
                Ok((next_agg, derived))
            }
        },
    )
    .map_err(map_pg_rw_err)?;

    Ok(private_no_store_json(201, &res.to_json()))
}
