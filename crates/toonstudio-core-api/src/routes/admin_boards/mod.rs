//! Journal-backed operations boards. Keep each ledger in a separate revision
//! stream; neither the request body nor forwarded identity headers grant access.
mod business_plan;
mod coordination;
mod plan_schema;
pub(super) use business_plan::Plan;
mod quality;
mod quality_schema;
mod submission;
mod validation;

use super::domain_users::Actor;
use super::{
    creator_studio_store::parse_json,
    domain_store::{run_ledger as run, Ledger as Board},
    CoreState,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use std::sync::Mutex;

pub(super) use quality::Quality;
pub(super) use submission::Submissions;

#[derive(Default)]
pub(super) struct Boards {
    pub plan: Mutex<Plan>,
    pub quality: Mutex<Quality>,
    pub submissions: Mutex<Submissions>,
}

fn staff(
    ctx: &RequestContext,
    state: &CoreState,
    admin_only: bool,
    unauthorized: bool,
) -> Result<Actor, ApiError> {
    let actor = ctx.auth_user.as_ref().ok_or_else(|| {
        if unauthorized {
            ApiError::unauthorized(None, "로그인이 필요해요.")
        } else {
            ApiError::forbidden("관리자 로그인이 필요해요.")
        }
    })?;
    let forbidden = || ApiError::forbidden("활성 관리자·운영자 권한이 필요해요.");
    let id = &actor.user_id;
    if id.is_empty()
        || id.trim() != id
        || id.encode_utf16().count() > 255
        || id.bytes().any(|b| b.is_ascii_control())
    {
        return Err(forbidden());
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503("admin"));
    }
    state
        .domain_actor(ctx)?
        .filter(|u| u.role == "admin" || (!admin_only && u.role == "operator"))
        .ok_or_else(forbidden)
}

const QUALITY_BOARD_PATH: &str = "/api/admin/quality/nestjs";
const QUALITY_HISTORY_PREFIX: &str = "/api/admin/quality/nestjs/history/";
const FINAL_SUBMISSION_PATH: &str = "/api/admin/final-submission";
const FINAL_SUBMISSION_EXPORT_PATH: &str = "/api/admin/final-submission/export";
const FINAL_SUBMISSION_SAVE_PATH: &str = "/api/admin/final-submission/save";

fn quality_history_revision(path: &str) -> Option<&str> {
    path.strip_prefix(QUALITY_HISTORY_PREFIX)
        .filter(|raw| !raw.is_empty() && !raw.contains('/'))
}

pub(super) fn private_no_store_json(status: u16, data: &serde_json::Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, data);
    res.set_header("Cache-Control", "private, no-store");
    res.set_header("Pragma", "no-cache");
    res
}

pub(super) fn matches_quality_path(path: &str) -> bool {
    path == QUALITY_BOARD_PATH || quality_history_revision(path).is_some()
}

pub(super) fn matches_final_submission_path(path: &str) -> bool {
    matches!(
        path,
        FINAL_SUBMISSION_PATH | FINAL_SUBMISSION_EXPORT_PATH | FINAL_SUBMISSION_SAVE_PATH
    )
}

pub(super) fn matches_business_plan_path(path: &str) -> bool {
    matches!(
        path,
        "/api/admin/business-plan"
            | "/api/admin/business-plan/export"
            | "/api/admin/business-plan/access"
            | "/api/admin/business-plan/claim"
            | "/api/admin/business-plan/save"
    )
}

pub(super) fn handle_business_plan_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(path) = req.normalized_lower_path.strip_prefix("/api/admin/") else {
        return Ok(None);
    };
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let post = req.method == HttpMethod::Post;
    let is_read_route =
        read && matches!(path, "business-plan" | "business-plan/export" | "business-plan/access");
    let is_post_route = post
        && matches!(
            path,
            "business-plan/claim" | "business-plan/access" | "business-plan/save"
        );
    if !is_read_route && !is_post_route {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("business-plan") {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(business_plan::pg17_unavailable_err());
        };
        let data = if is_read_route {
            business_plan::handle_pg17_read(path, ctx, pool)?
        } else {
            business_plan::handle_pg17_post(path, req, ctx, pool)?
        };
        return Ok(Some(private_no_store_json(200, &data)));
    }
    let actor = staff(ctx, state, false, false)?;
    let data = if is_read_route {
        // 조회와 내보내기도 접근 감사 기록이 남아야 성공한다.
        run(state, &state.boards.plan, false, |plan| {
            plan.read(&actor, path)
        })?
    } else {
        let body = parse_json(req)?;
        run(state, &state.boards.plan, false, |plan| match path {
            "business-plan/claim" => plan.claim(&actor, body),
            "business-plan/access" => plan.change(state, &actor, body),
            _ => plan.save(&actor, body),
        })?
    };
    Ok(Some(private_no_store_json(200, &data)))
}

pub(super) fn handle_quality_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let post = req.method == HttpMethod::Post;
    if path == QUALITY_BOARD_PATH && (read || post) {
        if state.config.is_pg17_domain_enabled("admin-nestjs-quality") {
            return quality::handle_pg17_board(req, ctx, state).map(Some);
        }
        let actor = staff(ctx, state, post, true)?;
        let input = post.then(|| parse_json(req)).transpose()?;
        let data = run(state, &state.boards.quality, read, |b| {
            if let Some(body) = input {
                b.save(&actor.id, body)?;
            }
            b.view(actor.role == "admin")
        })?;
        return Ok(Some(private_no_store_json(200, &data)));
    }
    if read {
        if let Some(raw) = quality_history_revision(path) {
            if state.config.is_pg17_domain_enabled("admin-nestjs-quality") {
                return quality::handle_pg17_history(raw, ctx, state).map(Some);
            }
            staff(ctx, state, false, true)?;
            let rev = raw
                .parse::<i32>()
                .ok()
                .filter(|n| *n > 0 && n.to_string() == raw)
                .ok_or_else(|| ApiError::bad_request("유효한 변경 이력 번호가 필요해요."))?;
            let data = run(state, &state.boards.quality, true, |b| {
                b.detail(rev as usize)
            })?;
            return Ok(Some(private_no_store_json(200, &data)));
        }
    }
    Ok(None)
}

pub(super) fn handle_final_submission_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let post = req.method == HttpMethod::Post;
    if matches!(path, FINAL_SUBMISSION_PATH | FINAL_SUBMISSION_EXPORT_PATH) && read {
        if state.config.is_pg17_domain_enabled("submission-review") {
            let export = path == FINAL_SUBMISSION_EXPORT_PATH;
            return submission::handle_pg17_read(export, ctx, state).map(Some);
        }
        let actor = staff(ctx, state, false, false)?;
        let data = run(state, &state.boards.submissions, true, |b| {
            Ok(b.view(&actor.id))
        })?;
        return Ok(Some(private_no_store_json(200, &data)));
    }
    if path == FINAL_SUBMISSION_SAVE_PATH && post {
        if state.config.is_pg17_domain_enabled("submission-review") {
            return submission::handle_pg17_save(req, ctx, state).map(Some);
        }
        let actor = staff(ctx, state, false, false)?;
        let input = parse_json(req)?;
        let data = run(state, &state.boards.submissions, false, |b| {
            b.save(&actor.id, input)
        })?;
        return Ok(Some(private_no_store_json(200, &data)));
    }
    Ok(None)
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = handle_quality_with_state(req, ctx, state)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_final_submission_with_state(req, ctx, state)? {
        return Ok(Some(res));
    }
    handle_business_plan_with_state(req, ctx, state)
}
