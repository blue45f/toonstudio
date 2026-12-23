#![forbid(unsafe_code)]
//! 창작자 협업·채용(공고·지원·이력서·슬롯·가용성·제안·캠페인·자동화·회의실·팀·경력·상대방 확인) 78개 엔드포인트 통합 라우터.

pub mod automation;
pub mod availability;
pub mod campaigns;
pub mod career;
pub mod collab_validation;
pub mod confirmation_rules;
pub mod confirmations;
pub mod hiring_validation;
pub mod lifecycle;
pub mod model;
pub mod offers;
pub mod post_interactions;
pub mod posts;
pub mod records;
pub mod resumes;
pub mod rooms;
pub mod slots;
pub mod teams;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_board;
#[cfg(test)]
mod tests_hiring;

use std::sync::Mutex;

use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub use model::HiringWorkspace;

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    matches_prefix(normalized_lower_path, "/api/collaborations")
}

fn apply_cache_control(mut res: HttpResponse, is_private: bool) -> HttpResponse {
    res.set_header(
        "Cache-Control",
        if is_private {
            "private, no-store, max-age=0"
        } else {
            "no-store, max-age=0"
        },
    );
    res
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let parts: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() < 3
        || !parts[0].eq_ignore_ascii_case("api")
        || !parts[1].eq_ignore_ascii_case("collaborations")
    {
        return Ok(None);
    }
    let domain = parts[2].to_ascii_lowercase();
    let tail = &parts[3..];
    match domain.as_str() {
        "rooms" => Ok(rooms::handle_rooms(state, ledger, req, ctx, tail)?
            .map(|res| apply_cache_control(res, true))),
        "teams" => Ok(teams::handle_teams(state, ledger, req, ctx, tail)?
            .map(|res| apply_cache_control(res, true))),
        "career" => Ok(career::handle_career(state, ledger, req, ctx, tail)?
            .map(|(res, priv_cc)| apply_cache_control(res, priv_cc))),
        "career-confirmations" => {
            Ok(
                confirmations::handle_confirmations(state, ledger, req, ctx, tail)?
                    .map(|(res, priv_cc)| apply_cache_control(res, priv_cc)),
            )
        }
        "posts" | "reports" => Ok(posts::handle_posts(state, ledger, req, ctx, &domain, tail)?
            .map(|res| apply_cache_control(res, true))),
        "hiring" => dispatch_hiring(state, ledger, req, ctx, tail),
        _ => Ok(None),
    }
}

fn dispatch_hiring(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    tail: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some((res, priv_cc)) = resumes::handle_resumes(state, ledger, req, ctx, tail)? {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    if let Some((res, priv_cc)) = slots::handle_slots(state, ledger, req, ctx, tail)? {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    if let Some((res, priv_cc)) = availability::handle_availability(state, ledger, req, ctx, tail)?
    {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    if let Some((res, priv_cc)) = offers::handle_offers(state, ledger, req, ctx, tail)? {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    if let Some((res, priv_cc)) = campaigns::handle_campaigns(state, ledger, req, ctx, tail)? {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    if let Some((res, priv_cc)) = automation::handle_automation(state, ledger, req, ctx, tail)? {
        return Ok(Some(apply_cache_control(res, priv_cc)));
    }
    Ok(None)
}
