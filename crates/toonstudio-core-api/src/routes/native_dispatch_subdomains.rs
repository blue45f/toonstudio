#![forbid(unsafe_code)]
//! 복합 서브도메인(`/api/admin/*`, `/api/studio/*`, `/api/studio-ai/*`, `/api/creator/*`, `/api/production/*`, catalog) 2단계 디스패처.

use super::native_dispatch::{
    dispatch_auth_domain, has_sensitive_auth_headers, matches_domain, resolve_live_auth_ctx,
};
use super::native_dispatch_table::second_api_segment;
use super::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, business_inquiry,
    catalog, commerce, community_participation, corporate_b2b, creator_analytics,
    creator_ecosystem, creator_marketplace, creator_studio, creator_studio_ext, creator_support,
    customer_support, education, incidents, membership_operations, membership_wallet,
    operation_policy, production_collaboration, settlement, space_access, space_booking,
    space_decoration, strangler_proxy, studio_ai, studio_ai_extended,
    studio_project_graph_captures, studio_project_persistence, studio_scenario_node,
    studio_strokes_tsh1, studio_team_trash, studio_uploads, supporter_payment, CoreState,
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
    if let Some(res) = studio_ai::handle(
        req,
        verified_ctx,
        &state.config,
        state.storage.as_ref(),
        &state.ai,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }
    if rust_db_auth {
        if studio_scenario_node::matches_path(path) {
            if let Some(res) =
                studio_scenario_node::handle(state, &state.studio_scenario_node, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        if studio_ai_extended::matches_standalone_path(path) {
            return studio_ai_extended::handle(state, &state.studio_ai_ledger, req, ctx);
        }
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
    if let Some(res) = studio_ai::handle(
        req,
        ctx,
        &state.config,
        state.storage.as_ref(),
        &state.ai,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }
    if rust_db_auth {
        match second_api_segment(path) {
            Some("space") => {
                if matches_domain(path, "/api/studio/space/access") {
                    return space_access::handle(req, ctx, state).map(Some);
                }
                if matches_domain(path, "/api/studio/space/decoration")
                    || matches_domain(path, "/api/studio/space/furniture")
                {
                    return space_decoration::handle(req, ctx, state).map(Some);
                }
                if space_booking::matches(path) {
                    return state.journal.run(
                        state,
                        state.creator_studio.as_ref(),
                        req.method.is_read_only(),
                        || space_booking::handle(req, ctx, state).map(Some),
                    );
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
                if let Some(res) = studio_strokes_tsh1::handle(
                    req,
                    ctx,
                    &state.stroke_tsh1,
                    state.realtime_plane.as_ref(),
                    Some(&state.realtime_hub),
                    &state.creator_studio,
                )? {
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
        return Ok(Some(crate::realtime::handle_polling_request(
            &state.realtime_hub,
            req,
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
            if let Some(res) = studio_uploads::handle(req, ctx, db)? {
                return Ok(Some(res));
            }
        }
        Some("analytics") => {
            if let Some(res) = creator_analytics::handle(req, ctx, db, &state.catalog)? {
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
        Some("works") => {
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
    // `/api/production/organizations/:id/sso` 및 `/api/production/operation-policy`는
    // 일반 `production_collaboration`보다 반드시 먼저 판정한다.
    if strangler_proxy::is_org_sso(path) {
        if let Some(res) = dispatch_auth_domain(req, ctx, state, path)? {
            return Ok(Some(res));
        }
    }
    if let Some(res) = operation_policy::handle(req, ctx, state.storage.as_ref())? {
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
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let db = state.storage.as_ref();
    let res = match second_api_segment(path) {
        Some("marketplace") if matches_domain(path, "/api/admin/marketplace/settlements") => {
            return settlement::handle(req, ctx, state).map(Some);
        }
        Some("incident-status" | "incidents" | "incident-monitor")
            if matches_domain(path, "/api/admin/incident-status")
                || matches_domain(path, "/api/admin/incidents")
                || matches_domain(path, "/api/admin/incident-monitor") =>
        {
            return incidents::handle(req, ctx, state).map(Some);
        }
        Some("supporter-payments") if matches_domain(path, "/api/admin/supporter-payments") => {
            return supporter_payment::handle(req, ctx, state, peer).map(Some);
        }
        Some("creator-support") => creator_support::handle(req, ctx, state)?,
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
        Some("chunked-uploads") if path == studio_uploads::ADMIN_PURGE_EXPIRED_PATH => {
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
        Some("community-participation") => community_participation::handle(req, ctx, db)?,
        Some("commerce") if matches_domain(path, "/api/admin/commerce") => state.journal.run(
            state,
            state.commerce.as_ref(),
            req.method.is_read_only(),
            || commerce::handle_with_core(state, req, ctx),
        )?,
        Some("trash") if path == studio_team_trash::PURGE => state.journal.run(
            state,
            state.creator_studio.as_ref(),
            req.method.is_read_only(),
            || studio_team_trash::handle(req, ctx, state),
        )?,
        Some("production") => operation_policy::handle(req, ctx, db)?,
        Some("business-inquiries") => business_inquiry::handle(req, ctx, db)?,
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
