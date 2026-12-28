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
mod pg17_board_rooms;
mod pg17_hiring;
mod pg17_recruitment;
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

use serde_json::json;

use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub use model::HiringWorkspace;

pub(super) const PUBLIC_NO_STORE: &str = "no-store, max-age=0";
pub(super) const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

pub(super) fn split_collab_segments(path: &str) -> Option<(String, Vec<&str>)> {
    let mut iter = path.split('/').filter(|s| !s.is_empty());
    let api = iter.next()?;
    let collabs = iter.next()?;
    if !api.eq_ignore_ascii_case("api") || !collabs.eq_ignore_ascii_case("collaborations") {
        return None;
    }
    let domain = iter.next()?.to_ascii_lowercase();
    let tail: Vec<&str> = iter.collect();
    Some((domain, tail))
}

pub(super) fn pg17_domain_for_collab_segment(domain: &str) -> &'static str {
    if domain.eq_ignore_ascii_case("rooms") {
        "meeting"
    } else if domain.eq_ignore_ascii_case("career-confirmations")
        || domain.eq_ignore_ascii_case("career")
        || domain.eq_ignore_ascii_case("teams")
    {
        "recruitment"
    } else {
        "collaboration"
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    let mut iter = normalized_lower_path.split('/').filter(|s| !s.is_empty());
    iter.next().is_some_and(|s| s.eq_ignore_ascii_case("api"))
        && iter
            .next()
            .is_some_and(|s| s.eq_ignore_ascii_case("collaborations"))
}

fn apply_cache_control(mut res: HttpResponse, is_private: bool) -> HttpResponse {
    res.set_static_header(
        "Cache-Control",
        if is_private {
            PRIVATE_NO_STORE
        } else {
            PUBLIC_NO_STORE
        },
    );
    res
}

pub(super) fn with_private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

pub(super) fn require_pg17_pool<'a>(
    state: &'a CoreState,
    capability: &str,
) -> Result<&'a PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_private_no_store_err(database_unavailable_503(capability)))
}

pub(super) fn optional_pg17_actor(ctx: &RequestContext) -> Option<&str> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
}

pub(super) fn require_pg17_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    optional_pg17_actor(ctx)
        .ok_or_else(|| with_private_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요.")))
}

pub(super) fn map_pg_rw_err(err: PgRwError, capability: &str) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(code.as_deref().unwrap_or("hiring_conflict"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(capability)
        }
    };
    with_private_no_store_err(mapped)
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some((domain, tail)) = split_collab_segments(&req.path) else {
        return Ok(None);
    };
    let pg17_domain = pg17_domain_for_collab_segment(&domain);
    dispatch_domain(
        state,
        ledger,
        req,
        ctx,
        &domain,
        &tail,
        state.config.is_pg17_domain_enabled(pg17_domain),
    )
}

fn dispatch_domain(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    domain: &str,
    tail: &[&str],
    pg17_enabled: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    if pg17_enabled {
        let dispatched = match domain {
            "rooms" => pg17_board_rooms::handle_rooms(state, req, ctx, tail),
            "posts" | "reports" => {
                pg17_board_rooms::handle_posts(state, req, ctx, domain, tail)
            }
            "teams" => pg17_recruitment::handle_teams(state, req, ctx, tail),
            "career" => pg17_recruitment::handle_career(state, req, ctx, tail),
            "career-confirmations" => {
                pg17_recruitment::handle_confirmations(state, req, ctx, tail)
            }
            "hiring" => pg17_hiring::handle_hiring(state, req, ctx, tail),
            _ => Ok(None),
        };
        return dispatched
            .map(|opt| opt.map(|(res, priv_cc)| apply_cache_control(res, priv_cc)))
            .map_err(with_private_no_store_err);
    }
    match domain {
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
        "posts" | "reports" => Ok(posts::handle_posts(state, ledger, req, ctx, domain, tail)?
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

#[cfg(test)]
mod pg17_dispatch_tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use tests::{body_json, build_state, header_val, mk_ctx, mk_req, sample_post_body};

    fn assert_private_no_store_err(err: &ApiError) {
        assert!(err
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE));
    }

    #[test]
    fn collapses_double_slashes_and_maps_domains_preserving_case_sensitive_ids() {
        assert!(matches_path("/api//collaborations///ROOMS//AbC-123"));
        assert!(matches_path("/API/COLLABORATIONS/career-confirmations/public-summaries"));
        assert!(!matches_path("/api//collaboration/rooms"));

        let (d, tail) = split_collab_segments("/api//collaborations///ROOMS//RoomId_AbC//MESSAGES")
            .expect("rooms path");
        assert_eq!(d, "rooms");
        assert_eq!(tail, vec!["RoomId_AbC", "MESSAGES"]);
        assert_eq!(pg17_domain_for_collab_segment(&d), "meeting");

        for seg in ["career-confirmations", "career", "teams", "TEAMS"] {
            assert_eq!(pg17_domain_for_collab_segment(seg), "recruitment");
        }
        for seg in ["posts", "reports", "hiring", "other"] {
            assert_eq!(pg17_domain_for_collab_segment(seg), "collaboration");
        }
    }

    #[test]
    fn flag_disabled_uses_ledger_and_flag_enabled_without_pool_fails_closed_503() {
        let (state, ledger) = build_state(&[("owner", "user")]);
        let create_req = mk_req(
            HttpMethod::Post,
            "/api//collaborations///posts",
            serde_json::to_vec(&sample_post_body()).unwrap(),
        );
        let created = dispatch_domain(
            &state,
            &ledger,
            &create_req,
            &mk_ctx(Some("owner")),
            "posts",
            &[],
            false,
        )
        .unwrap()
        .unwrap();
        assert_eq!(created.status, 201);
        assert_eq!(header_val(&created, "Cache-Control"), Some(PRIVATE_NO_STORE));
        assert!(body_json(&created)["id"].is_string());

        for (domain, tail, method, path, cap) in [
            ("rooms", vec![], HttpMethod::Get, "/api//collaborations//rooms", "meeting"),
            (
                "teams",
                vec![],
                HttpMethod::Get,
                "/api//collaborations//teams",
                "recruitment",
            ),
            (
                "career",
                vec!["gallery"],
                HttpMethod::Get,
                "/api//collaborations//career//gallery",
                "recruitment",
            ),
            (
                "career-confirmations",
                vec!["public-summaries"],
                HttpMethod::Post,
                "/api//collaborations//career-confirmations//public-summaries",
                "recruitment",
            ),
            ("posts", vec![], HttpMethod::Get, "/api//collaborations//posts", "collaboration"),
            (
                "hiring",
                vec!["positions"],
                HttpMethod::Get,
                "/api//collaborations//hiring//positions",
                "collaboration",
            ),
        ] {
            let req = mk_req(method, path, vec![]);
            let Err(err) = dispatch_domain(&state, &ledger, &req, &mk_ctx(None), domain, &tail, true) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503, "expected 503 for {path}");
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
            assert_eq!(err.body["capability"], cap);
            assert_private_no_store_err(&err);
        }
    }

    #[test]
    fn map_pg_rw_err_redacts_internal_details_and_sets_private_no_store() {
        let err = map_pg_rw_err(
            PgRwError::Unavailable(
                "postgres://secret:pass@db/main SQLSTATE 42P01 claim_token=abc".into(),
            ),
            "collaboration",
        );
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        let serialized = serde_json::to_string(&err.body).unwrap();
        assert!(!serialized.contains("secret"));
        assert!(!serialized.contains("42P01"));
        assert!(!serialized.contains("claim_token"));
        assert_private_no_store_err(&err);
    }
}
