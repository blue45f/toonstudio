#![forbid(unsafe_code)]
//! O(1) 첫 세그먼트 네이티브 라우트 디스패치 테이블 및 혼합 모드 판정기.

use super::native_dispatch::{
    collapsed_lower_path, dispatch_auth_domain, has_sensitive_auth_headers, matches_domain,
    resolve_live_auth_ctx,
};
use super::native_dispatch_subdomains::{
    dispatch_admin, dispatch_creator, dispatch_production, dispatch_studio, dispatch_studio_ai,
    handle_catalog,
};
use super::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, auth, business_inquiry,
    catalog_kmas_book, collab_hiring, commerce, community, community_participation, corporate_b2b,
    creator_analytics, creator_ecosystem, creator_intelligence, creator_marketplace,
    creator_resources, creator_support, customer_support, education, feedback, fortune, health,
    incidents, integration_platform, ip_governance, learning, legal, me, membership_operations,
    membership_wallet, messaging, oauth_unlink_webhooks, operation_policy, personal_cloud,
    promotion, research, settlement, space_access, space_booking, space_decoration,
    strangler_proxy, studio_bg3d_bundle, studio_ecosystem, studio_music, studio_project_graph,
    studio_project_graph_captures, studio_project_persistence, studio_projects, studio_raster_asset,
    studio_realtime_ticket, studio_team_trash, studio_uploads, studio_work_asset,
    supporter_payment, team_billing, traffic_og, CoreState,
};
pub(super) use super::native_dispatch_mixed::{
    matches_org_corporate_b2b_for_config, will_definitely_handle_natively_in_mixed_mode,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_read_queries::PgAuthUser;
use crate::security_middleware::{ApiError, RequestContext};

#[inline]
pub(super) fn first_api_segment(path: &str) -> Option<&str> {
    if let Some(rest) = path.strip_prefix("/api/") {
        if let Some(seg) = rest.split('/').next() {
            if !seg.is_empty() {
                return Some(seg);
            }
        }
    }
    if path.contains("//") {
        let mut segs = path.split('/').filter(|s| !s.is_empty());
        if segs.next() == Some("api") {
            return segs.next();
        }
    }
    None
}

#[inline]
pub(super) fn second_api_segment(path: &str) -> Option<&str> {
    if let Some(rest) = path.strip_prefix("/api/") {
        let mut segs = rest.split('/');
        if segs.next().is_some_and(|s| !s.is_empty()) {
            if let Some(second) = segs.next() {
                if !second.is_empty() {
                    return Some(second);
                }
            }
        }
    }
    if path.contains("//") {
        let mut segs = path.split('/').filter(|s| !s.is_empty());
        if segs.next() == Some("api") {
            let _ = segs.next()?;
            return segs.next();
        }
    }
    None
}

pub(super) fn route_native_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    pg_auth_user: Option<&PgAuthUser>,
    peer: Option<std::net::IpAddr>,
    client_ip: Option<std::net::IpAddr>,
    state: &CoreState,
    rust_db_auth: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    let db = state.storage.as_ref();
    let outbound = state.outbound.as_ref();
    let pg_read = state.pg_read.as_deref();
    let standalone = state.config.legacy_api_upstream_url.is_none();
    let collapsed = collapsed_lower_path(req.normalized_lower_path.as_str());
    let path = collapsed.as_ref();

    match first_api_segment(path) {
        None => {
            if crate::realtime::is_native_realtime_path(path, &state.config) {
                return Ok(Some(crate::realtime::handle_polling_request_with_auth(
                    &state.realtime_hub,
                    req,
                    ctx.auth_user.clone(),
                )));
            }
            Ok(None)
        }
        Some("health") => {
            let needs_load = req.path == "/api/health/migration-ledger"
                || (req.path == "/api/health/capabilities"
                    && state.config.legacy_api_upstream_url.is_none());
            let load = needs_load
                .then(|| state.realtime_hub.crdt_node_load_snapshot(crate::crypto::unix_timestamp_ms()));
            health::handle_with_crdt_load(req, &state.config, db, pg_read, state.pg_rw.as_deref(), &state.rust_db_backend, rust_db_auth, state.trusted_upstream_outbound.as_ref(), load.as_ref())
        }
        Some("auth") => {
            if path.starts_with("/api/auth/sso/") {
                if state.config.is_pg17_domain_enabled("organization-sso") {
                    return crate::pg_rw::auth::http::handle_org_sso(req, ctx, client_ip, state);
                }
            } else if state.config.is_pg17_domain_enabled("auth") && matches_domain(path, "/api/auth") {
                return crate::pg_rw::auth::http::handle_auth(req, ctx, client_ip, state);
            }
            if let Some(pg) = pg_read {
                if let Some(res) = auth::handle_pg_read(req, ctx, &state.config, pg, pg_auth_user)? {
                    return Ok(Some(res));
                }
            }
            if rust_db_auth && matches_domain(path, "/api/auth") {
                return dispatch_auth_domain(req, ctx, state, path);
            }
            Ok(None)
        }
        Some("integrations") => {
            if standalone || state.config.is_pg17_domain_enabled("integration-platform") {
                if let Some(res) = integration_platform::handle_public_developer_manifest(req) {
                    return Ok(Some(res));
                }
            }
            if (rust_db_auth || state.config.is_pg17_domain_enabled("integration-platform"))
                && integration_platform::matches_path(path)
            {
                return integration_platform::handle(state, &state.integration_platform, req, ctx);
            }
            Ok(None)
        }
        Some("membership") => {
            if state.config.is_pg17_domain_enabled("membership-operations")
                && membership_operations::matches_path(path)
            {
                return membership_operations::handle(state, &state.membership_operations, req, ctx);
            }
            if state.config.is_pg17_domain_enabled("membership-wallet")
                && membership_wallet::matches_path(path)
            {
                return membership_wallet::handle(state, &state.membership_wallet, req, ctx);
            }
            if !rust_db_auth && !has_sensitive_auth_headers(req) {
                if let Some(res) = membership_wallet::handle_public_stateless_catalog(req, ctx) {
                    return Ok(Some(res));
                }
            }
            if rust_db_auth {
                if membership_operations::matches_path(path) {
                    if let Some(res) =
                        membership_operations::handle(state, &state.membership_operations, req, ctx)?
                    {
                        return Ok(Some(res));
                    }
                }
                if membership_wallet::matches_path(path) {
                    return membership_wallet::handle(state, &state.membership_wallet, req, ctx);
                }
            }
            Ok(None)
        }
        Some("studio-ecosystem") => {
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
        Some(
            "titles" | "config" | "search" | "home" | "explore" | "tags" | "authors" | "random"
            | "calendar" | "insights" | "ranking" | "recommend" | "go" | "cover",
        ) => handle_catalog(req, ctx, state, rust_db_auth),
        Some("kmas") => {
            if let Some(res) = handle_catalog(req, ctx, state, rust_db_auth)? {
                return Ok(Some(res));
            }
            if let Some(res) = catalog_kmas_book::handle_book_webtoons(req, ctx, outbound)? {
                return Ok(Some(res));
            }
            if rust_db_auth
                || state.config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
            {
                return catalog_kmas_book::handle_merge_on_access(req, ctx, state);
            }
            Ok(None)
        }
        Some("learning") => learning::handle(req, &state.learning, outbound),
        Some("creator-resources") => {
            creator_resources::handle(req, outbound, &state.creator_resources)
        }
        Some("analytics" | "og") => traffic_og::handle_with_state(req, state, rust_db_auth),
        Some("legal") => legal::handle(req),
        Some("research") => {
            let mut owned_ctx = None;
            let verified_ctx = resolve_live_auth_ctx(req, ctx, state, &mut owned_ctx);
            research::handle(req, verified_ctx, &state.research, outbound)
        }
        Some("studio-music") => {
            let mut owned_ctx = None;
            let verified_ctx = resolve_live_auth_ctx(req, ctx, state, &mut owned_ctx);
            studio_music::handle(req, verified_ctx, outbound)
        }
        Some("studio-ai") => dispatch_studio_ai(req, ctx, state, rust_db_auth, path),
        Some("studio") => {
            if !rust_db_auth
                && state.config.is_pg17_domain_enabled("studio-project-persistence")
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
                && state.config.is_pg17_domain_enabled("studio-virtual-space-access")
                && space_access::matches(path)
            {
                return space_access::handle_with_state(req, ctx, state);
            }
            if !rust_db_auth
                && state.config.is_pg17_domain_enabled("studio-virtual-space-booking")
                && space_booking::matches(path)
            {
                return space_booking::handle_with_state(req, ctx, state);
            }
            if !rust_db_auth
                && state.config.is_pg17_domain_enabled("studio-virtual-space-decoration")
                && space_decoration::matches(path)
            {
                return space_decoration::handle_with_state(req, ctx, state);
            }
            dispatch_studio(req, ctx, state, rust_db_auth, path)
        }
        Some("studio-project-graph")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-project-graph") =>
        {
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
            studio_projects::handle(req, ctx, db)
        }
        Some("studio-project-library")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-project-library") =>
        {
            studio_projects::handle_library_with_state(req, ctx, state)
        }
        Some("studio-realtime")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-realtime-ticket") =>
        {
            if studio_realtime_ticket::matches_path(path) {
                return studio_realtime_ticket::handle(state, req, ctx, |s, cred, perm| {
                    space_access::verify_guest_permission(state, s, cred, perm)
                });
            }
            Ok(None)
        }
        Some("creator") if rust_db_auth => dispatch_creator(req, ctx, peer, state, path),
        Some("creator")
            if state.config.is_pg17_domain_enabled("creator-marketplace")
                && second_api_segment(path) == Some("marketplace")
                && creator_marketplace::matches_path(path) =>
        {
            creator_marketplace::handle(
                state,
                &state.creator_marketplace,
                &state.creator_marketplace_attachments,
                req,
                ctx,
            )
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-chunked-upload")
                && second_api_segment(path) == Some("uploads") =>
        {
            studio_uploads::handle_with_state(req, ctx, state)
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-team-trash")
                && studio_team_trash::matches_path(path) =>
        {
            studio_team_trash::handle_with_state(req, ctx, state)
        }
        Some("creator")
            if creator_analytics::should_intercept_pg17(state)
                && creator_analytics::matches_path(path) =>
        {
            creator_analytics::handle_with_state(req, ctx, state)
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-project-graph")
                && studio_project_graph_captures::matches_path(path) =>
        {
            studio_project_graph_captures::handle(
                state,
                &state.studio_project_graph_captures,
                req,
                ctx,
                peer,
            )
        }
        Some("creator") if state.config.is_pg17_domain_enabled("creator") => {
            if super::studio_remote_reference_image::matches_path(path) {
                if let Some(res) = super::studio_remote_reference_image::handle(
                    req, ctx, &state.remote_reference_runtime,
                )? { return Ok(Some(res)); }
            }
            if super::studio_writer_room_capture::matches_path(path) {
                if let Some(res) = super::studio_writer_room_capture::handle(state, req, ctx)? {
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
            if super::creator_studio_ext::matches_path(path) {
                if let Some(res) = super::creator_studio_ext::handle(
                    state,
                    &state.creator_studio_ext,
                    req,
                    ctx,
                )? {
                    return Ok(Some(res));
                }
            }
            super::creator_studio::handle_with_state(req, ctx, state)
        }
        Some("creator-marketplace")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-marketplace") =>
        {
            if creator_marketplace::matches_path(path) {
                return creator_marketplace::handle(
                    state,
                    &state.creator_marketplace,
                    &state.creator_marketplace_attachments,
                    req,
                    ctx,
                );
            }
            Ok(None)
        }
        Some("creator-support")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-support") =>
        {
            creator_support::handle_with_state(req, ctx, state)
        }
        Some("creator-ecosystem")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-ecosystem") =>
        {
            creator_ecosystem::handle(req, ctx, state, peer)
        }
        Some("creator-intelligence")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-intelligence") =>
        {
            if creator_intelligence::matches_path(path) {
                return creator_intelligence::handle(
                    state,
                    &state.creator_intelligence,
                    req,
                    ctx,
                    peer,
                );
            }
            Ok(None)
        }
        Some("production")
            if state.config.is_pg17_domain_enabled("organization-sso")
                && strangler_proxy::is_org_sso(path) =>
        {
            crate::pg_rw::auth::http::handle_org_sso(req, ctx, client_ip, state)
        }
        Some("production") if rust_db_auth => dispatch_production(req, ctx, state, path),
        Some("production")
            if state.config.is_pg17_domain_enabled("operation-policy")
                && operation_policy::matches_path(path) =>
        {
            operation_policy::handle_with_state(req, ctx, state)
        }
        Some("production")
            if state.config.is_pg17_domain_enabled("production-collaboration")
                && super::production_collaboration::matches_path(path) =>
        {
            dispatch_production(req, ctx, state, path)
        }
        Some("community")
            if rust_db_auth || state.config.is_pg17_domain_enabled("community") =>
        {
            if rust_db_auth || state.config.is_pg17_domain_enabled("community-participation") {
                if let Some(res) =
                    community_participation::handle_with_state_and_peer(req, ctx, state, peer)?
                {
                    return Ok(Some(res));
                }
            }
            if community::matches_path(path) {
                return community::handle(
                    state,
                    &state.community,
                    &state.community_attachments,
                    req,
                    ctx,
                    peer,
                );
            }
            Ok(None)
        }
        Some("community")
            if state.config.is_pg17_domain_enabled("community-participation")
                && community_participation::matches_path(path) =>
        {
            community_participation::handle_with_state_and_peer(req, ctx, state, peer)
        }
        Some("reviews") if rust_db_auth || state.config.is_pg17_domain_enabled("community") => {
            if community::matches_path(path) {
                return community::handle(
                    state,
                    &state.community,
                    &state.community_attachments,
                    req,
                    ctx,
                    peer,
                );
            }
            Ok(None)
        }
        Some("admin") if rust_db_auth => dispatch_admin(req, ctx, peer, client_ip, state, path),
        Some("admin")
            if second_api_segment(path) == Some("production")
                && state.config.is_pg17_domain_enabled("operation-policy")
                && operation_policy::matches_path(path) =>
        {
            operation_policy::handle_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("business-inquiries")
                && state.config.is_pg17_domain_enabled("business-inquiry") =>
        {
            let client_ip_str = client_ip.map(|ip| ip.to_string());
            business_inquiry::handle_with_state(
                req,
                ctx,
                state,
                client_ip_str.as_deref().unwrap_or("unknown"),
            )
        }
        Some("admin")
            if second_api_segment(path) == Some("creator-support")
                && state.config.is_pg17_domain_enabled("creator-support")
                && creator_support::matches_path(path) =>
        {
            creator_support::handle_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("support")
                && state.config.is_pg17_domain_enabled("customer-support")
                && customer_support::matches_path(path) =>
        {
            customer_support::handle(state, &state.customer_support, req, ctx, peer)
        }
        Some("admin")
            if second_api_segment(path) == Some("community-participation")
                && state.config.is_pg17_domain_enabled("community-participation")
                && community_participation::matches_path(path) =>
        {
            community_participation::handle_with_state_and_peer(req, ctx, state, peer)
        }
        Some("admin")
            if matches!(
                second_api_segment(path),
                Some("incident-status" | "incidents" | "incident-monitor")
            ) && state.config.is_pg17_domain_enabled("incident-alerts")
                && incidents::matches_path(path) =>
        {
            incidents::handle_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("quality")
                && state.config.is_pg17_domain_enabled("admin-nestjs-quality")
                && admin_boards::matches_quality_path(path) =>
        {
            admin_boards::handle_quality_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("final-submission")
                && state.config.is_pg17_domain_enabled("submission-review")
                && admin_boards::matches_final_submission_path(path) =>
        {
            admin_boards::handle_final_submission_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("production-changes")
                && state.config.is_pg17_domain_enabled("admin-production-changes")
                && admin_production_changes::matches_path(path) =>
        {
            admin_production_changes::handle(state, &state.production_changes, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("trash")
                && path == studio_team_trash::PURGE
                && state.config.is_pg17_domain_enabled("studio-team-trash") =>
        {
            studio_team_trash::handle_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("business-plan")
                && state.config.is_pg17_domain_enabled("business-plan")
                && admin_boards::matches_business_plan_path(path) =>
        {
            admin_boards::handle_business_plan_with_state(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("workspaces")
                && state.config.is_pg17_domain_enabled("admin-workspace")
                && admin_workspace::matches_path(path) =>
        {
            admin_workspace::handle(state, &state.admin_workspace, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("corporate-quotations")
                && state.config.is_pg17_domain_enabled("corporate-quotation")
                && corporate_b2b::matches_path(path) =>
        {
            corporate_b2b::handle(state, &state.corporate_b2b, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("corporate-billing")
                && state.config.is_pg17_domain_enabled("corporate-billing")
                && corporate_b2b::matches_path(path) =>
        {
            corporate_b2b::handle(state, &state.corporate_b2b, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("membership")
                && state.config.is_pg17_domain_enabled("membership-operations")
                && membership_operations::matches_path(path) =>
        {
            membership_operations::handle(state, &state.membership_operations, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("marketplace")
                && state.config.is_pg17_domain_enabled("marketplace-settlement")
                && matches_domain(path, "/api/admin/marketplace/settlements") =>
        {
            settlement::handle(req, ctx, state).map(Some)
        }
        Some("admin")
            if second_api_segment(path) == Some("supporter-payments")
                && state.config.is_pg17_domain_enabled("supporter-payment")
                && matches_domain(path, "/api/admin/supporter-payments") =>
        {
            supporter_payment::handle(req, ctx, state, peer).map(Some)
        }
        Some("admin")
            if second_api_segment(path) == Some("creator-ecosystem")
                && state.config.is_pg17_domain_enabled("creator-ecosystem")
                && matches_domain(path, "/api/admin/creator-ecosystem") =>
        {
            creator_ecosystem::handle(req, ctx, state, peer)
        }
        Some("admin")
            if second_api_segment(path) == Some("chunked-uploads")
                && state.config.is_pg17_domain_enabled("studio-chunked-upload")
                && studio_uploads::is_admin_purge_path(&req.path) =>
        {
            studio_uploads::handle_admin_purge(req, ctx, state)
        }
        Some("admin")
            if second_api_segment(path) == Some("education")
                && state.config.is_pg17_domain_enabled("education")
                && education::matches_path(path) =>
        {
            education::handle(state, &state.education, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("commerce")
                && state.config.is_pg17_domain_enabled("commerce")
                && matches_domain(path, "/api/admin/commerce") =>
        {
            commerce::handle_with_core(state, req, ctx)
        }
        Some("admin")
            if second_api_segment(path) == Some("membership")
                && state.config.is_pg17_domain_enabled("membership-wallet")
                && membership_wallet::matches_path(path) =>
        {
            membership_wallet::handle(state, &state.membership_wallet, req, ctx)
        }
        Some("admin")
            if state.config.is_pg17_domain_enabled("admin") && admin_console::matches_path(path) =>
        {
            admin_console::handle(state, &state.admin_console, req, ctx)
        }
        Some("team-subscriptions")
            if rust_db_auth || state.config.is_pg17_domain_enabled("team-subscription-billing") =>
        {
            if matches_domain(path, "/api/team-subscriptions") {
                return team_billing::handle(req, ctx, state).map(Some);
            }
            Ok(None)
        }
        Some("marketplace")
            if rust_db_auth || state.config.is_pg17_domain_enabled("marketplace-settlement") =>
        {
            if matches_domain(path, "/api/marketplace/settlements") {
                return settlement::handle(req, ctx, state).map(Some);
            }
            Ok(None)
        }
        Some("supporter-payments")
            if rust_db_auth || state.config.is_pg17_domain_enabled("supporter-payment") =>
        {
            if matches_domain(path, "/api/supporter-payments") {
                return supporter_payment::handle(req, ctx, state, peer).map(Some);
            }
            Ok(None)
        }
        Some("promotions") if rust_db_auth || state.config.is_pg17_domain_enabled("promotion") => {
            promotion::handle_with_state(req, ctx, state)
        }
        Some("ip-governance")
            if rust_db_auth || state.config.is_pg17_domain_enabled("ip-governance") =>
        {
            ip_governance::handle_with_state(req, ctx, state)
        }
        Some("collaborations") => {
            if rust_db_auth
                || collab_hiring::split_collab_segments(&req.path)
                    .map(|(dom, _)| collab_hiring::pg17_domain_for_collab_segment(&dom))
                    .is_some_and(|dom| state.config.is_pg17_domain_enabled(dom))
            {
                return collab_hiring::handle(state, &state.hiring_workspace, req, ctx);
            }
            Ok(None)
        }
        Some("organizations")
            if rust_db_auth || matches_org_corporate_b2b_for_config(path, &state.config) =>
        {
            if corporate_b2b::matches_path(path) {
                return corporate_b2b::handle(state, &state.corporate_b2b, req, ctx);
            }
            Ok(None)
        }
        Some("customer-support" | "support")
            if rust_db_auth || state.config.is_pg17_domain_enabled("customer-support") =>
        {
            if customer_support::matches_path(path) {
                return customer_support::handle(state, &state.customer_support, req, ctx, peer);
            }
            Ok(None)
        }
        Some("messages") if rust_db_auth || state.config.is_pg17_domain_enabled("messaging") => {
            if messaging::matches_path(path) {
                return messaging::handle(state, &state.messaging, req, ctx);
            }
            Ok(None)
        }
        Some("webhooks") if rust_db_auth || state.config.is_pg17_domain_enabled("auth") => {
            if oauth_unlink_webhooks::matches_path(path) {
                if state.config.is_pg17_domain_enabled("auth") {
                    return crate::pg_rw::auth::http::handle_webhooks(req, state);
                }
                return state
                    .journal
                    .run(state, state.auth_extended.as_ref(), false, || {
                        oauth_unlink_webhooks::handle(req, state)
                    });
            }
            Ok(None)
        }
        Some("personal-cloud")
            if rust_db_auth || state.config.is_pg17_domain_enabled("personal-cloud") =>
        {
            if personal_cloud::matches_path(path) {
                return personal_cloud::handle(state, &state.personal_cloud, req, ctx);
            }
            Ok(None)
        }
        Some("fortune")
            if rust_db_auth || state.config.is_pg17_domain_enabled("fortune") =>
        {
            if fortune::matches_path(path) {
                return fortune::handle(state, &state.fortune_snapshot, req, ctx);
            }
            Ok(None)
        }
        Some("education")
            if rust_db_auth
                || (if education::is_education_lti_path(path) {
                    state.config.is_pg17_domain_enabled("education-lti")
                } else {
                    state.config.is_pg17_domain_enabled("education")
                }) =>
        {
            if education::matches_path(path) {
                return education::handle(state, &state.education, req, ctx);
            }
            Ok(None)
        }
        Some("me") if rust_db_auth || state.config.is_pg17_domain_enabled("me") => {
            me::handle_with_state(req, ctx, state)
        }
        Some("feedback") if rust_db_auth || state.config.is_pg17_domain_enabled("feedback") => {
            feedback::handle_with_state(req, ctx, state)
        }
        Some("commerce") if rust_db_auth || state.config.is_pg17_domain_enabled("commerce") => {
            if matches_domain(path, "/api/commerce") {
                if state.config.is_pg17_domain_enabled("commerce") {
                    return commerce::handle_with_core(state, req, ctx);
                }
                return state.journal.run(
                    state,
                    state.commerce.as_ref(),
                    req.method.is_read_only(),
                    || commerce::handle_with_core(state, req, ctx),
                );
            }
            Ok(None)
        }
        Some("business") if rust_db_auth || state.config.is_pg17_domain_enabled("business-inquiry") => {
            let client_ip_str = client_ip.map(|ip| ip.to_string());
            business_inquiry::handle_with_state(
                req,
                ctx,
                state,
                client_ip_str.as_deref().unwrap_or("unknown"),
            )
        }
        _ => Ok(None),
    }
}
