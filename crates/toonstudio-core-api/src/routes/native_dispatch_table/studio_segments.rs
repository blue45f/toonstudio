#![forbid(unsafe_code)]
//! `/api/studio-ecosystem/*`, `/api/studio/*`, `/api/studio-project-graph/*` 첫 세그먼트 디스패치 분기.

use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::native_dispatch::has_sensitive_auth_headers;
use crate::routes::native_dispatch_subdomains::dispatch_studio;
use crate::routes::{
    space_access, space_booking, space_decoration, studio_ecosystem, studio_project_graph,
    studio_project_graph_captures, studio_project_persistence, studio_projects, CoreState,
};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch_studio_ecosystem_segment(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if !rust_db_auth
        && !state.config.is_pg17_domain_enabled("studio-ecosystem")
        && !has_sensitive_auth_headers(req)
    {
        if let Some(res) = studio_ecosystem::handle_public_stateless_catalog(req) {
            return Ok(Some(res));
        }
    }
    if (rust_db_auth || state.config.is_pg17_domain_enabled("studio-ecosystem"))
        && studio_ecosystem::matches_path(path)
    {
        return studio_ecosystem::handle(
            state,
            &state.studio_ecosystem,
            &state.studio_ecosystem_runtime,
            req,
            ctx,
        );
    }
    Ok(None)
}

pub(super) fn dispatch_studio_segment(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if !rust_db_auth
        && state
            .config
            .is_pg17_domain_enabled("studio-project-persistence")
        && studio_project_persistence::matches_path(path)
    {
        return studio_project_persistence::handle(
            state,
            &state.studio_project_persistence,
            req,
            ctx,
        );
    }
    if !rust_db_auth
        && state
            .config
            .is_pg17_domain_enabled("studio-virtual-space-access")
        && space_access::matches(path)
    {
        return space_access::handle_with_state(req, ctx, state);
    }
    if !rust_db_auth
        && state
            .config
            .is_pg17_domain_enabled("studio-virtual-space-booking")
        && space_booking::matches(path)
    {
        return space_booking::handle_with_state(req, ctx, state);
    }
    if !rust_db_auth
        && state
            .config
            .is_pg17_domain_enabled("studio-virtual-space-decoration")
        && space_decoration::matches(path)
    {
        return space_decoration::handle_with_state(req, ctx, state);
    }
    dispatch_studio(req, ctx, state, rust_db_auth, path)
}

pub(super) fn dispatch_studio_project_graph_segment(
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if studio_project_graph_captures::matches_path(path) {
        if let Some(res) = studio_project_graph_captures::handle(
            state,
            &state.studio_project_graph_captures,
            req,
            ctx,
            peer,
        )? {
            return Ok(Some(res));
        }
    }
    if studio_project_graph::matches_path(path) {
        if let Some(res) =
            studio_project_graph::handle(state, &state.studio_project_graph, req, ctx, peer)?
        {
            return Ok(Some(res));
        }
    }
    if state.config.is_pg17_domain_enabled("studio-project-graph") {
        if let Some(res) = studio_project_graph::handle_pg17_core(state, req, ctx)? {
            return Ok(Some(res));
        }
        let mut err = ApiError::new(
            503,
            serde_json::json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "STUDIO_PROJECT_GRAPH_PG17_UNAVAILABLE",
                "message": "이 프로젝트 그래프 경로는 PG17 저장소로 아직 전환되지 않았어요.",
            }),
        );
        err.headers
            .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
        return Err(err);
    }
    studio_projects::handle(req, ctx, state.storage.as_ref())
}
