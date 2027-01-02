#![forbid(unsafe_code)]
//! `/api/creator/*` 첫 세그먼트 네이티브 디스패치 분기 (우선순위 순서 및 PG17 권한 경계 보존).

use super::second_api_segment;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::native_dispatch_subdomains::dispatch_creator;
use crate::routes::{
    creator_analytics, creator_marketplace, creator_studio, creator_studio_ext, studio_bg3d_bundle,
    studio_project_graph_captures, studio_raster_asset, studio_remote_reference_image,
    studio_team_trash, studio_uploads, studio_work_asset, studio_writer_room_capture, CoreState,
};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch_creator_segment(
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if rust_db_auth {
        return dispatch_creator(req, ctx, peer, state, path);
    }
    if state.config.is_pg17_domain_enabled("creator-marketplace")
        && second_api_segment(path) == Some("marketplace")
        && creator_marketplace::matches_path(path)
    {
        return creator_marketplace::handle(
            state,
            &state.creator_marketplace,
            &state.creator_marketplace_attachments,
            req,
            ctx,
        );
    }
    if state.config.is_pg17_domain_enabled("studio-chunked-upload")
        && second_api_segment(path) == Some("uploads")
    {
        return studio_uploads::handle_with_state(req, ctx, state);
    }
    if state.config.is_pg17_domain_enabled("studio-team-trash")
        && studio_team_trash::matches_path(path)
    {
        return studio_team_trash::handle_with_state(req, ctx, state);
    }
    if creator_analytics::should_intercept_pg17(state) && creator_analytics::matches_path(path) {
        return creator_analytics::handle_with_state(req, ctx, state);
    }
    if state.config.is_pg17_domain_enabled("studio-project-graph")
        && studio_project_graph_captures::matches_path(path)
    {
        return studio_project_graph_captures::handle(
            state,
            &state.studio_project_graph_captures,
            req,
            ctx,
            peer,
        );
    }
    if state.config.is_pg17_domain_enabled("creator") {
        if studio_remote_reference_image::matches_path(path) {
            if let Some(res) = studio_remote_reference_image::handle(
                req,
                ctx,
                &state.remote_reference_runtime,
            )? {
                return Ok(Some(res));
            }
        }
        if studio_writer_room_capture::matches_path(path) {
            if let Some(res) = studio_writer_room_capture::handle(state, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if studio_bg3d_bundle::matches_path(path) {
            if let Some(res) = studio_bg3d_bundle::handle(state, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if studio_work_asset::matches_path(path) {
            if let Some(res) = studio_work_asset::handle(state, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if studio_raster_asset::matches_path(path) {
            if let Some(res) = studio_raster_asset::handle(state, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if creator_studio_ext::matches_path(path) {
            if let Some(res) =
                creator_studio_ext::handle(state, &state.creator_studio_ext, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        return creator_studio::handle_with_state(req, ctx, state);
    }
    Ok(None)
}
