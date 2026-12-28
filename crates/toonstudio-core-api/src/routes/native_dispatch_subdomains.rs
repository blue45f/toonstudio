#![forbid(unsafe_code)]
//! 복합 서브도메인(`/api/admin/*`, `/api/studio/*`, `/api/studio-ai/*`, `/api/creator/*`, `/api/production/*`, catalog) 2단계 디스패처.

use super::native_dispatch::{
    collapsed_lower_path, dispatch_auth_domain, has_sensitive_auth_headers, matches_domain,
    resolve_live_auth_ctx,
};
use super::native_dispatch_table::second_api_segment;
use super::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, business_inquiry,
    catalog, commerce, community_participation, corporate_b2b, creator_analytics,
    creator_ecosystem, creator_marketplace, creator_studio, creator_studio_ext, creator_support,
    customer_support, education, incidents, membership_operations, membership_wallet,
    operation_policy, production_collaboration, settlement, space_access, space_booking,
    space_decoration, strangler_proxy, studio_ai, studio_ai_extended, studio_bg3d_bundle,
    studio_project_graph_captures, studio_project_persistence, studio_raster_asset,
    studio_remote_reference_image, studio_scenario_node, studio_strokes_tsh1, studio_team_trash,
    studio_uploads, studio_work_asset, studio_writer_room_capture, supporter_payment, CoreState,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle_catalog(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    rust_db_auth: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    catalog::handle(
        req,
        &catalog::CatalogDeps {
            ctx,
            config: &state.config,
            storage: state.storage.as_ref(),
            catalog: &state.catalog,
            episodes: &state.episodes,
            kmas: &state.kmas,
            pg_read: state.pg_read.as_deref(),
            outbound: state.outbound.as_ref(),
            rust_db_authoritative: rust_db_auth,
            state,
        },
    )
}

pub(super) fn dispatch_studio_ai(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if !rust_db_auth && !has_sensitive_auth_headers(req) {
        if let Some(res) = studio_ai_extended::handle_public_stateless(req) {
            return Ok(Some(res));
        }
    }
    let mut owned_ctx = None;
    let verified_ctx = resolve_live_auth_ctx(req, ctx, state, &mut owned_ctx);
    if let Some(res) = studio_ai::handle_with_state(
        req,
        verified_ctx,
        state,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }
    if (rust_db_auth || state.config.is_pg17_domain_enabled("studio-scenario-node"))
        && studio_scenario_node::matches_path(path)
    {
        if let Some(res) =
            studio_scenario_node::handle(state, &state.studio_scenario_node, req, ctx)?
        {
            return Ok(Some(res));
        }
    }
    if (rust_db_auth || state.config.is_pg17_domain_enabled("studio-ai"))
        && studio_ai_extended::matches_standalone_path(path)
    {
        return studio_ai_extended::handle(state, &state.studio_ai_ledger, req, ctx);
    }
    Ok(None)
}

pub(super) fn dispatch_studio(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if !rust_db_auth && !has_sensitive_auth_headers(req) {
        if let Some(res) = studio_ai_extended::handle_public_stateless(req) {
            return Ok(Some(res));
        }
    }
    if let Some(res) = studio_ai::handle_with_state(
        req,
        ctx,
        state,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }
    if !rust_db_auth
        && super::studio_stroke_access::is_pg17_stroke_access_active(&state.config)
        && second_api_segment(path) == Some("strokes")
    {
        if let Some(res) = super::studio_strokes_tsh1::handle_with_state(req, ctx, state)? {
            return Ok(Some(res));
        }
    }
    if !rust_db_auth
        && state.config.is_pg17_domain_enabled("studio-ai")
        && second_api_segment(path) == Some("ai")
        && studio_ai_extended::matches_standalone_path(path)
    {
        if let Some(res) = studio_ai_extended::handle(state, &state.studio_ai_ledger, req, ctx)? {
            return Ok(Some(res));
        }
    }
    if rust_db_auth {
        match second_api_segment(path) {
            Some("space") => {
                if space_access::matches(path) {
                    return space_access::handle_with_state(req, ctx, state);
                }
                if space_decoration::matches(path) {
                    return space_decoration::handle_with_state(req, ctx, state);
                }
                if space_booking::matches(path) {
                    return space_booking::handle_with_state(req, ctx, state);
                }
            }
            Some("projects" | "shared-projects") => {
                if studio_project_persistence::matches_path(path) {
                    if let Some(res) = studio_project_persistence::handle(
                        state,
                        &state.studio_project_persistence,
                        req,
                        ctx,
                    )? {
                        return Ok(Some(res));
                    }
                }
            }
            Some("strokes") => {
                if let Some(res) = studio_strokes_tsh1::handle_with_state(req, ctx, state)? {
                    return Ok(Some(res));
                }
            }
            Some("ai") if studio_ai_extended::matches_standalone_path(path) => {
                if let Some(res) =
                    studio_ai_extended::handle(state, &state.studio_ai_ledger, req, ctx)?
                {
                    return Ok(Some(res));
                }
            }
            _ => {}
        }
    }
    if crate::realtime::is_native_realtime_path(path, &state.config) {
        return Ok(Some(crate::realtime::handle_polling_request_with_auth(
            &state.realtime_hub,
            req,
            ctx.auth_user.clone(),
        )));
    }
    Ok(None)
}

pub(super) fn dispatch_creator(
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let db = state.storage.as_ref();
    match second_api_segment(path) {
        Some("marketplace") if creator_marketplace::matches_path(path) => {
            if let Some(res) = creator_marketplace::handle(
                state,
                &state.creator_marketplace,
                &state.creator_marketplace_attachments,
                req,
                ctx,
            )? {
                return Ok(Some(res));
            }
        }
        Some("uploads") => {
            if let Some(res) = studio_uploads::handle_with_state(req, ctx, state)? {
                return Ok(Some(res));
            }
        }
        Some("analytics") => {
            if let Some(res) = creator_analytics::handle_with_state(req, ctx, state)? {
                return Ok(Some(res));
            }
        }
        Some("pinned-review-shares") if studio_project_graph_captures::matches_path(path) => {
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
        Some("reference-images") if studio_remote_reference_image::matches_path(path) => {
            if let Some(res) =
                studio_remote_reference_image::handle(req, ctx, &state.remote_reference_runtime)?
            {
                return Ok(Some(res));
            }
        }
        Some("works") => {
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
        }
        Some(
            "studio" | "role-profiles" | "role-directory" | "studio-live" | "role-workspaces"
            | "review",
        ) if creator_studio_ext::matches_path(path) => {
            if let Some(res) =
                creator_studio_ext::handle(state, &state.creator_studio_ext, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        _ => {}
    }

    if matches_domain(path, "/api/creator") {
        if state.config.is_pg17_domain_enabled("studio-team-trash")
            && studio_team_trash::matches_path(path)
        {
            return studio_team_trash::handle_with_state(req, ctx, state);
        }
        if state.config.is_pg17_domain_enabled("creator") {
            return creator_studio::handle_with_state(req, ctx, state);
        }
        return state.journal.run(
            state,
            state.creator_studio.as_ref(),
            req.method.is_read_only(),
            || {
                // `/api/creator/trash`, `/api/creator/works/:id/(trash|restore|permanent)` 우선
                if let Some(res) = studio_team_trash::handle(req, ctx, state)? {
                    return Ok(Some(res));
                }
                creator_studio::handle(req, ctx, db, &state.creator_studio)
            },
        );
    }
    Ok(None)
}

pub(super) fn dispatch_production(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let collapsed = collapsed_lower_path(path);
    let path = collapsed.as_ref();
    // `/api/production/organizations/:id/sso` 및 `/api/production/operation-policy`는
    // 일반 `production_collaboration`보다 반드시 먼저 판정한다.
    if strangler_proxy::is_org_sso(path) {
        if state.config.is_pg17_domain_enabled("organization-sso") {
            return crate::pg_rw::auth::http::handle_org_sso(req, ctx, None, state);
        }
        if let Some(res) = dispatch_auth_domain(req, ctx, state, path)? {
            return Ok(Some(res));
        }
    }
    if let Some(res) = operation_policy::handle_with_state(req, ctx, state)? {
        return Ok(Some(res));
    }
    if production_collaboration::matches_path(path) {
        return production_collaboration::handle(
            state,
            &state.production_collaboration,
            &state.production_presence,
            req,
            ctx,
        );
    }
    Ok(None)
}

pub(super) fn dispatch_admin(
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    client_ip: Option<std::net::IpAddr>,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let _db = state.storage.as_ref();
    let collapsed = collapsed_lower_path(path);
    let path = collapsed.as_ref();
    let res = match second_api_segment(path) {
        Some("marketplace") if matches_domain(path, "/api/admin/marketplace/settlements") => {
            return settlement::handle(req, ctx, state).map(Some);
        }
        Some("incident-status" | "incidents" | "incident-monitor")
            if matches_domain(path, "/api/admin/incident-status")
                || matches_domain(path, "/api/admin/incidents")
                || matches_domain(path, "/api/admin/incident-monitor") =>
        {
            return incidents::handle_with_state(req, ctx, state);
        }
        Some("supporter-payments") if matches_domain(path, "/api/admin/supporter-payments") => {
            return supporter_payment::handle(req, ctx, state, peer).map(Some);
        }
        Some("creator-support") => creator_support::handle_with_state(req, ctx, state)?,
        Some("creator-ecosystem") => creator_ecosystem::handle(req, ctx, state, peer)?,
        Some("business-plan" | "quality" | "final-submission") => {
            admin_boards::handle(req, ctx, state)?
        }
        Some("corporate-quotations" | "corporate-billing") if corporate_b2b::matches_path(path) => {
            corporate_b2b::handle(state, &state.corporate_b2b, req, ctx)?
        }
        Some("support") if customer_support::matches_path(path) => {
            customer_support::handle(state, &state.customer_support, req, ctx, peer)?
        }
        Some("chunked-uploads") if studio_uploads::is_admin_purge_path(&req.path) => {
            studio_uploads::handle_admin_purge(req, ctx, state)?
        }
        Some("production-changes") => {
            admin_production_changes::handle(state, &state.production_changes, req, ctx)?
        }
        Some("workspaces") => admin_workspace::handle(state, &state.admin_workspace, req, ctx)?,
        Some("membership") => {
            if membership_operations::matches_path(path) {
                if let Some(r) =
                    membership_operations::handle(state, &state.membership_operations, req, ctx)?
                {
                    return Ok(Some(r));
                }
            }
            if membership_wallet::matches_path(path) {
                membership_wallet::handle(state, &state.membership_wallet, req, ctx)?
            } else {
                None
            }
        }
        Some("education") if education::matches_path(path) => {
            education::handle(state, &state.education, req, ctx)?
        }
        Some("community-participation") => {
            community_participation::handle_with_state_and_peer(req, ctx, state, peer)?
        }
        Some("commerce") if matches_domain(path, "/api/admin/commerce") => {
            if state.config.is_pg17_domain_enabled("commerce") {
                commerce::handle_with_core(state, req, ctx)?
            } else {
                state.journal.run(
                    state,
                    state.commerce.as_ref(),
                    req.method.is_read_only(),
                    || commerce::handle_with_core(state, req, ctx),
                )?
            }
        }
        Some("trash") if path == studio_team_trash::PURGE => {
            studio_team_trash::handle_with_state(req, ctx, state)?
        }
        Some("production") => operation_policy::handle_with_state(req, ctx, state)?,
        Some("business-inquiries") => {
            let client_ip_str = client_ip.map(|ip| ip.to_string());
            business_inquiry::handle_with_state(
                req,
                ctx,
                state,
                client_ip_str.as_deref().unwrap_or("unknown"),
            )?
        }
        _ => None,
    };
    if res.is_some() {
        return Ok(res);
    }
    if admin_console::matches_path(path) {
        return admin_console::handle(state, &state.admin_console, req, ctx);
    }
    Ok(None)
}
