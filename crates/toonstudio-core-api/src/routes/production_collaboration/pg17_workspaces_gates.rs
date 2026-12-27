#![forbid(unsafe_code)]
//! PG17 직접 연동: 팀 워크스페이스(8개) · 단계 합의 게이트(2개) · 휘발성 프레즌스(2개) = 12개 라우트.

use serde::Deserialize;

use crate::crypto::parse_iso8601_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::stage_gates::{
    self as pg_sg, StageGateCommandInput,
};
use crate::pg_rw::production_collaboration::workspaces::{
    self as pg_ws,
    commands::{
        execute_workspace_command, WorkspaceAuditQuery, WorkspaceCommand, AUDIT_DEFAULT_LIMIT,
        AUDIT_MAX_LIMIT, TEAM_WORKSPACE_AUDIT_ACTIONS,
    },
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger::{is_valid_identity, now_ms, PresenceRuntime};
use super::organizations::validate_invite_token;
use super::pg17::{
    map_pg_rw_err, parse_strict_json_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool,
};
use super::stage_gates_and_presence::{
    apply_presence_sync_runtime, parse_presence_sync, presence_503, snapshot_locked,
    validate_stage_cmd, StageGateCommandDto, STAGE_IDS,
};

const BAD_REQ_WS: &str = "요청 형식이 올바르지 않아요.";

pub(super) fn handle(
    state: &CoreState,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.is_empty() {
        return Ok(None);
    }

    // 팀 워크스페이스 (8개 라우트)
    if segs[0].eq_ignore_ascii_case("workspaces") {
        return match (&req.method, segs.len()) {
            (HttpMethod::Get | HttpMethod::Head, 1) => list_workspaces(state, ctx).map(Some),
            (HttpMethod::Post, 1) => create_workspace(state, req, ctx).map(Some),
            (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("preview-invite") => {
                preview_invite(state, req, ctx).map(Some)
            }
            (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("accept-invite") => {
                accept_invite(state, req, ctx).map(Some)
            }
            (HttpMethod::Get | HttpMethod::Head, 2) => {
                workspace_detail(state, ctx, segs[1]).map(Some)
            }
            (HttpMethod::Get | HttpMethod::Head, 3) if segs[2].eq_ignore_ascii_case("usage") => {
                workspace_usage(state, ctx, segs[1]).map(Some)
            }
            (HttpMethod::Get | HttpMethod::Head, 3) if segs[2].eq_ignore_ascii_case("audit") => {
                workspace_audit(state, req, ctx, segs[1]).map(Some)
            }
            (HttpMethod::Post, 3) if segs[2].eq_ignore_ascii_case("commands") => {
                workspace_command(state, req, ctx, segs[1]).map(Some)
            }
            _ => Ok(None),
        };
    }

    // 단계 합의 게이트(2개) & 휘발성 프레즌스(2개)
    if !segs[0].eq_ignore_ascii_case("projects") {
        return Ok(None);
    }
    match (&req.method, segs.len()) {
        (HttpMethod::Get | HttpMethod::Head, 5)
            if segs[2].eq_ignore_ascii_case("episodes")
                && segs[4].eq_ignore_ascii_case("stage-gates") =>
        {
            list_stage_gates(state, ctx, segs[1], segs[3]).map(Some)
        }
        (HttpMethod::Post, 7)
            if segs[2].eq_ignore_ascii_case("episodes")
                && segs[4].eq_ignore_ascii_case("stage-gates")
                && segs[6].eq_ignore_ascii_case("commands") =>
        {
            run_stage_gate_command(state, req, ctx, segs[1], segs[3], segs[5]).map(Some)
        }
        (HttpMethod::Post, 4)
            if segs[2].eq_ignore_ascii_case("presence")
                && segs[3].eq_ignore_ascii_case("sync") =>
        {
            sync_presence(state, presence, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, 3) if segs[2].eq_ignore_ascii_case("presence") => {
            get_presence(state, presence, req, ctx, segs[1]).map(Some)
        }
        _ => Ok(None),
    }
}

// ── 팀 워크스페이스 DTO & 핸들러 ────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateWsBody {
    mutation_id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PreviewWsInviteBody {
    token: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct AcceptWsInviteBody {
    mutation_id: String,
    token: String,
}

fn list_workspaces(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let payload = pg_ws::list_workspaces(pool, &actor_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn create_workspace(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: CreateWsBody = parse_strict_json_pg(req, BAD_REQ_WS)?;
    let payload = pg_ws::create_workspace(pool, &actor_id, &body.name, &body.mutation_id, now_ms())
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn preview_invite(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: PreviewWsInviteBody = parse_strict_json_pg(req, BAD_REQ_WS)?;
    let token = validate_invite_token(&body.token, BAD_REQ_WS).map_err(private_no_store_err)?;
    let payload =
        pg_ws::preview_workspace_invite(pool, &actor_id, &token).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn accept_invite(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: AcceptWsInviteBody = parse_strict_json_pg(req, BAD_REQ_WS)?;
    let token = validate_invite_token(&body.token, BAD_REQ_WS).map_err(private_no_store_err)?;
    let payload =
        pg_ws::accept_workspace_invite(pool, &actor_id, &token, &body.mutation_id, now_ms())
            .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn workspace_detail(
    state: &CoreState,
    ctx: &RequestContext,
    raw_ws_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let ws_id = require_id_pg(raw_ws_id, "workspaceId")?;
    let payload = pg_ws::detail_workspace(pool, &actor_id, &ws_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn workspace_usage(
    state: &CoreState,
    ctx: &RequestContext,
    raw_ws_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let ws_id = require_id_pg(raw_ws_id, "workspaceId")?;
    let payload =
        pg_ws::usage_workspace(pool, &actor_id, &ws_id, now_ms()).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn workspace_audit(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_ws_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let ws_id = require_id_pg(raw_ws_id, "workspaceId")?;
    let allowed = ["from", "to", "actorUserId", "action", "cursor", "limit"];
    if req.query.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WS)));
    }
    let from_opt = req.query_first("from").map(str::to_string);
    let to_opt = req.query_first("to").map(str::to_string);
    let from_ms = from_opt
        .as_deref()
        .map(|r| parse_iso8601_ms(r).ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS))))
        .transpose()?;
    let to_ms = to_opt
        .as_deref()
        .map(|r| parse_iso8601_ms(r).ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS))))
        .transpose()?;
    if let (Some(f), Some(t)) = (from_ms, to_ms) {
        if f >= t {
            return Err(private_no_store_err(ApiError::bad_request(
                "조회 기간의 시작은 종료보다 앞서야 해요.",
            )));
        }
    }
    let filter_actor = req
        .query_first("actorUserId")
        .map(|r| {
            let t = r.trim();
            is_valid_identity(t)
                .then(|| t.to_string())
                .ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS)))
        })
        .transpose()?;
    let filter_action = req
        .query_first("action")
        .map(|r| {
            TEAM_WORKSPACE_AUDIT_ACTIONS
                .contains(&r)
                .then(|| r.to_string())
                .ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS)))
        })
        .transpose()?;
    let cursor = req
        .query_first("cursor")
        .map(|r| {
            r.parse::<i64>()
                .ok()
                .filter(|&v| v > 0)
                .ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS)))
        })
        .transpose()?;
    let limit = match req.query_first("limit") {
        Some(r) => r
            .parse::<usize>()
            .ok()
            .filter(|&v| (1..=AUDIT_MAX_LIMIT).contains(&v))
            .ok_or_else(|| private_no_store_err(ApiError::bad_request(BAD_REQ_WS)))?,
        None => AUDIT_DEFAULT_LIMIT,
    };
    let payload = pg_ws::audit_workspace(
        pool,
        &actor_id,
        &ws_id,
        WorkspaceAuditQuery {
            from: from_opt,
            to: to_opt,
            actor_user_id: filter_actor,
            action: filter_action,
            cursor,
            limit: Some(limit),
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn workspace_command(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_ws_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let ws_id = require_id_pg(raw_ws_id, "workspaceId")?;
    // 본문 파싱 전에 멤버십을 선확인해 비인가 요청이 본문 오류로 새지 않도록 한다.
    let _ = pg_ws::detail_workspace(pool, &actor_id, &ws_id).map_err(map_pg_rw_err)?;
    let cmd: WorkspaceCommand = parse_strict_json_pg(req, BAD_REQ_WS)?;
    let payload =
        execute_workspace_command(pool, &actor_id, &ws_id, cmd, now_ms()).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

// ── 단계 합의 게이트 & 휘발성 프레즌스 핸들러 ──────────────────────────────

fn list_stage_gates(
    state: &CoreState,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    let payload =
        pg_sg::list_stage_gates(pool, &actor_id, &project_id, &episode_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn run_stage_gate_command(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    if !STAGE_IDS.contains(&raw_sid) {
        return Err(private_no_store_err(ApiError::bad_request(
            "유효하지 않은 단계 ID예요.",
        )));
    }
    // 본문 파싱 전에 프로젝트 접근 권한을 선확인한다.
    let access = pg_sg::check_presence_project_access(pool, &actor_id, &project_id)
        .map_err(map_pg_rw_err)?;
    if !access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 접근 권한이 없어요.",
        )));
    }
    let (_, _, dto) = validate_stage_cmd(req).map_err(private_no_store_err)?;
    let to_i32 = |v: i64| -> Result<i32, ApiError> {
        i32::try_from(v)
            .map_err(|_| private_no_store_err(ApiError::bad_request(BAD_REQ_WS)))
    };
    let input = match dto {
        StageGateCommandDto::AssignLead {
            mutation_id,
            expected_revision,
            lead_reviewer_id,
        } => StageGateCommandInput::AssignLead {
            mutation_id,
            expected_revision: to_i32(expected_revision)?,
            lead_reviewer_id,
        },
        StageGateCommandDto::SubmitRound {
            mutation_id,
            expected_revision,
            revision_ref,
        } => StageGateCommandInput::SubmitRound {
            mutation_id,
            expected_revision: to_i32(expected_revision)?,
            revision_ref,
        },
        StageGateCommandDto::RecordDecision {
            mutation_id,
            expected_revision,
            round,
            value,
            reason,
            conditions,
            pin_thread_ids,
        } => StageGateCommandInput::RecordDecision {
            mutation_id,
            expected_revision: to_i32(expected_revision)?,
            round: to_i32(round)?,
            value,
            reason,
            conditions,
            pin_thread_ids,
        },
    };
    let payload = pg_sg::run_stage_gate_command(
        pool,
        &actor_id,
        &project_id,
        &episode_id,
        raw_sid,
        input,
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn sync_presence(
    state: &CoreState,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let access = pg_sg::check_presence_project_access(pool, &actor_id, &project_id)
        .map_err(map_pg_rw_err)?;
    if !access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 접근 권한이 없어요.",
        )));
    }
    let parsed = parse_presence_sync(req).map_err(private_no_store_err)?;
    let snap = apply_presence_sync_runtime(presence, &project_id, &actor_id, parsed)
        .map_err(private_no_store_err)?;
    Ok(private_no_store_json(201, &snap))
}

fn get_presence(
    state: &CoreState,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(req.query_first("episodeId").unwrap_or(""), "episodeId")?;
    let page_id = require_id_pg(req.query_first("pageId").unwrap_or(""), "pageId")?;
    let access = pg_sg::check_presence_project_access(pool, &actor_id, &project_id)
        .map_err(map_pg_rw_err)?;
    if !access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 접근 권한이 없어요.",
        )));
    }
    let mut rooms = presence
        .rooms
        .lock()
        .map_err(|_| private_no_store_err(presence_503()))?;
    let snap = snapshot_locked(&mut rooms, &project_id, &episode_id, &page_id, now_ms());
    Ok(private_no_store_json(200, &snap))
}
