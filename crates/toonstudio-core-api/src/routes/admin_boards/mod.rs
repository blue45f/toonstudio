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

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(path) = req.normalized_lower_path.strip_prefix("/api/admin/") else {
        return Ok(None);
    };
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let post = req.method == HttpMethod::Post;
    let data = match path {
        "business-plan" | "business-plan/export" | "business-plan/access" if read => {
            let actor = staff(ctx, state, false, false)?;
            // 조회와 내보내기도 접근 감사 기록이 남아야 성공한다.
            run(state, &state.boards.plan, false, |plan| {
                plan.read(&actor, path)
            })?
        }
        "business-plan/claim" | "business-plan/access" | "business-plan/save" if post => {
            let actor = staff(ctx, state, false, false)?;
            let body = parse_json(req)?;
            run(state, &state.boards.plan, false, |plan| match path {
                "business-plan/claim" => plan.claim(&actor, body),
                "business-plan/access" => plan.change(state, &actor, body),
                _ => plan.save(&actor, body),
            })?
        }
        "quality/nestjs" if read || post => {
            let actor = staff(ctx, state, post, true)?;
            let input = post.then(|| parse_json(req)).transpose()?;
            run(state, &state.boards.quality, read, |b| {
                if let Some(body) = input {
                    b.save(&actor.id, body)?;
                }
                b.view(actor.role == "admin")
            })?
        }
        _ if read && path.starts_with("quality/nestjs/history/") => {
            staff(ctx, state, false, true)?;
            let raw = &path["quality/nestjs/history/".len()..];
            let rev = raw
                .parse::<i32>()
                .ok()
                .filter(|n| *n > 0 && n.to_string() == raw)
                .ok_or_else(|| ApiError::bad_request("유효한 변경 이력 번호가 필요해요."))?;
            run(state, &state.boards.quality, true, |b| {
                b.detail(rev as usize)
            })?
        }
        "final-submission" | "final-submission/export" if read => {
            let actor = staff(ctx, state, false, false)?;
            run(state, &state.boards.submissions, true, |b| {
                Ok(b.view(&actor.id))
            })?
        }
        "final-submission/save" if post => {
            let actor = staff(ctx, state, false, false)?;
            let input = parse_json(req)?;
            run(state, &state.boards.submissions, false, |b| {
                b.save(&actor.id, input)
            })?
        }
        _ => return Ok(None),
    };
    let mut res = HttpResponse::json(200, &data);
    res.set_header("Cache-Control", "private, no-store");
    res.set_header("Pragma", "no-cache");
    Ok(Some(res))
}
