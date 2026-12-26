#![forbid(unsafe_code)]
//! O(1) 첫 세그먼트 네이티브 라우트 디스패치 테이블 및 혼합 모드 판정기.

use super::native_dispatch::{
    dispatch_auth_domain, has_sensitive_auth_headers, matches_domain, resolve_live_auth_ctx,
};
use super::native_dispatch_subdomains::{
    dispatch_admin, dispatch_creator, dispatch_production, dispatch_studio, dispatch_studio_ai,
    handle_catalog,
};
use super::{
    admin_console, admin_production_changes, admin_workspace, auth, business_inquiry,
    catalog_cover, catalog_kmas_book, collab_hiring, commerce, community, community_participation,
    corporate_b2b, creator_ecosystem, creator_intelligence, creator_marketplace, creator_resources,
    creator_studio_ext, creator_support, customer_support, education, feedback, fortune, health,
    integration_platform, ip_governance, learning, legal, me, membership_operations,
    membership_wallet, messaging, oauth_unlink_webhooks, personal_cloud, production_collaboration,
    promotion, research, settlement, space_access, space_booking, strangler_proxy, studio_ai,
    studio_ai_extended, studio_ecosystem, studio_music, studio_project_graph,
    studio_project_graph_captures, studio_project_persistence, studio_projects,
    studio_realtime_ticket, studio_scenario_node, studio_team_trash, studio_uploads,
    supporter_payment, team_billing, traffic_og, CoreState,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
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

fn will_handle_admin_natively(path: &str) -> bool {
    match second_api_segment(path) {
        Some("marketplace") => matches_domain(path, "/api/admin/marketplace/settlements"),
        Some("incident-status") => matches_domain(path, "/api/admin/incident-status"),
        Some("incidents") => matches_domain(path, "/api/admin/incidents"),
        Some("incident-monitor") => matches_domain(path, "/api/admin/incident-monitor"),
        Some("supporter-payments") => matches_domain(path, "/api/admin/supporter-payments"),
        Some("trash") => path == studio_team_trash::PURGE,
        Some("chunked-uploads") => path == studio_uploads::ADMIN_PURGE_EXPIRED_PATH,
        Some("corporate-quotations" | "corporate-billing") => corporate_b2b::matches_path(path),
        Some("support") => customer_support::matches_path(path),
        Some("production-changes") => admin_production_changes::matches_path(path),
        Some("workspaces") => admin_workspace::matches_path(path),
        Some("membership") => {
            membership_operations::matches_path(path) || membership_wallet::matches_path(path)
        }
        Some("education") => education::matches_path(path),
        _ => admin_console::matches_path(path),
    }
}

pub(super) fn will_definitely_handle_natively_in_mixed_mode(
    req: &HttpRequest,
    state: &CoreState,
    rust_db_auth: bool,
) -> bool {
    let path = req.normalized_lower_path.as_str();
    match first_api_segment(path) {
        None => crate::realtime::is_native_realtime_path(path, &state.config),
        Some("auth") => {
            state.pg_read.is_some()
                && req.method == HttpMethod::Get
                && matches!(path, "/api/auth/session" | "/api/auth/accounts")
        }
        Some("kmas") => {
            (req.method == HttpMethod::Get && req.path == "/api/kmas/references")
                || (matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                    && path.trim_end_matches('/') == "/api/kmas/book-webtoons")
                || (rust_db_auth && path.trim_end_matches('/') == "/api/kmas/merge-on-access")
        }
        Some("cover") => catalog_cover::will_handle_natively(req, &state.config),
        Some("titles") => {
            (state.pg_read.is_some() || rust_db_auth)
                && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                && req
                    .path
                    .strip_prefix("/api/titles/")
                    .and_then(|s| s.strip_suffix("/reviews"))
                    .is_some_and(|id| !id.is_empty() && !id.contains('/'))
        }
        Some("studio-ai") => {
            studio_ai::matches_route(req, rust_db_auth)
                || (!rust_db_auth && studio_ai_extended::matches_public_stateless_route(req))
                || (rust_db_auth
                    && (studio_ai_extended::matches_standalone_path(path)
                        || studio_scenario_node::matches_path(path)))
        }
        Some("studio") => {
            studio_ai::matches_route(req, rust_db_auth)
                || crate::realtime::is_native_realtime_path(path, &state.config)
                || (!rust_db_auth && studio_ai_extended::matches_public_stateless_route(req))
                || (rust_db_auth
                    && match second_api_segment(path) {
                        Some("space") => {
                            matches_domain(path, "/api/studio/space/access")
                                || matches_domain(path, "/api/studio/space/decoration")
                                || matches_domain(path, "/api/studio/space/furniture")
                                || space_booking::matches(path)
                        }
                        Some("projects" | "shared-projects") => {
                            studio_project_persistence::matches_path(path)
                        }
                        Some("ai") => studio_ai_extended::matches_standalone_path(path),
                        _ => false,
                    })
        }
        Some("membership") => {
            if !rust_db_auth {
                matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                    && !has_sensitive_auth_headers(req)
                    && matches!(
                        path.trim_end_matches('/'),
                        "/api/membership/decorations/catalog"
                            | "/api/membership/growth-milestones"
                            | "/api/membership/catalog"
                    )
            } else {
                membership_operations::matches_path(path) || membership_wallet::matches_path(path)
            }
        }
        Some("studio-ecosystem") => {
            if !rust_db_auth {
                matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                    && !has_sensitive_auth_headers(req)
                    && path.trim_end_matches('/') == "/api/studio-ecosystem/rbac/roles"
            } else {
                studio_ecosystem::matches_path(path)
            }
        }
        Some("admin") if rust_db_auth => will_handle_admin_natively(path),
        Some("team-subscriptions") if rust_db_auth => {
            matches_domain(path, "/api/team-subscriptions")
        }
        Some("marketplace") if rust_db_auth => {
            matches_domain(path, "/api/marketplace/settlements")
        }
        Some("supporter-payments") if rust_db_auth => {
            matches_domain(path, "/api/supporter-payments")
        }
        Some("collaborations") if rust_db_auth => collab_hiring::matches_path(path),
        Some("organizations") if rust_db_auth => corporate_b2b::matches_path(path),
        Some("customer-support" | "support") if rust_db_auth => {
            customer_support::matches_path(path)
        }
        Some("messages") if rust_db_auth => messaging::matches_path(path),
        Some("webhooks") if rust_db_auth => oauth_unlink_webhooks::matches_path(path),
        Some("studio-realtime") if rust_db_auth => studio_realtime_ticket::matches_path(path),
        Some("personal-cloud") if rust_db_auth => personal_cloud::matches_path(path),
        Some("fortune") if rust_db_auth => fortune::matches_path(path),
        Some("education") if rust_db_auth => education::matches_path(path),
        Some("integrations") if rust_db_auth => integration_platform::matches_path(path),
        Some("creator-intelligence") if rust_db_auth => creator_intelligence::matches_path(path),
        Some("community" | "reviews") if rust_db_auth => community::matches_path(path),
        Some("creator-marketplace") if rust_db_auth => creator_marketplace::matches_path(path),
        Some("creator") if rust_db_auth => {
            creator_marketplace::matches_path(path)
                || studio_project_graph_captures::matches_path(path)
                || creator_studio_ext::matches_path(path)
        }
        Some("production") if rust_db_auth => {
            production_collaboration::matches_path(path) || strangler_proxy::is_org_sso(path)
        }
        Some("studio-project-graph") if rust_db_auth => {
            studio_project_graph::matches_path(path)
                || studio_project_graph_captures::matches_path(path)
        }
        _ => false,
    }
}

pub(super) fn route_native_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    pg_auth_user: Option<&PgAuthUser>,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
    rust_db_auth: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    let db = state.storage.as_ref();
    let outbound = state.outbound.as_ref();
    let pg_read = state.pg_read.as_deref();
    let standalone = state.config.legacy_api_upstream_url.is_none();
    let path = req.normalized_lower_path.as_str();

    match first_api_segment(path) {
        None => {
            if crate::realtime::is_native_realtime_path(path, &state.config) {
                return Ok(Some(crate::realtime::handle_polling_request(
                    &state.realtime_hub,
                    req,
                )));
            }
            Ok(None)
        }
        Some("health") => health::handle(
            req,
            &state.config,
            db,
            pg_read,
            &state.rust_db_backend,
            rust_db_auth,
            state.trusted_upstream_outbound.as_ref(),
        ),
        Some("auth") => {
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
            if standalone {
                if let Some(res) = integration_platform::handle_public_developer_manifest(req) {
                    return Ok(Some(res));
                }
            }
            if rust_db_auth && integration_platform::matches_path(path) {
                return integration_platform::handle(state, &state.integration_platform, req, ctx);
            }
            Ok(None)
        }
        Some("membership") => {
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
            if !rust_db_auth && !has_sensitive_auth_headers(req) {
                if let Some(res) = studio_ecosystem::handle_public_stateless_catalog(req) {
                    return Ok(Some(res));
                }
            }
            if rust_db_auth && studio_ecosystem::matches_path(path) {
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
            if rust_db_auth {
                return catalog_kmas_book::handle_merge_on_access(req, ctx, state);
            }
            Ok(None)
        }
        Some("learning") => learning::handle(req, &state.learning, outbound),
        Some("creator-resources") => {
            creator_resources::handle(req, outbound, &state.creator_resources)
        }
        Some("analytics" | "og") => {
            traffic_og::handle(req, &state.config, db, &state.catalog, rust_db_auth)
        }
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
        Some("studio") => dispatch_studio(req, ctx, state, rust_db_auth, path),
        Some("studio-project-graph") if rust_db_auth => {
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
            studio_projects::handle(req, ctx, db)
        }
        Some("studio-project-library") if rust_db_auth => studio_projects::handle(req, ctx, db),
        Some("studio-realtime") if rust_db_auth => {
            if studio_realtime_ticket::matches_path(path) {
                return studio_realtime_ticket::handle(state, req, ctx, |s, cred, perm| {
                    space_access::verify_guest_permission(state, s, cred, perm)
                });
            }
            Ok(None)
        }
        Some("creator") if rust_db_auth => dispatch_creator(req, ctx, peer, state, path),
        Some("creator-marketplace") if rust_db_auth => {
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
        Some("creator-support") if rust_db_auth => creator_support::handle(req, ctx, state),
        Some("creator-ecosystem") if rust_db_auth => {
            creator_ecosystem::handle(req, ctx, state, peer)
        }
        Some("creator-intelligence") if rust_db_auth => {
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
        Some("production") if rust_db_auth => dispatch_production(req, ctx, state, path),
        Some("community") if rust_db_auth => {
            if let Some(res) = community_participation::handle(req, ctx, db)? {
                return Ok(Some(res));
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
        Some("reviews") if rust_db_auth => {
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
        Some("admin") if rust_db_auth => dispatch_admin(req, ctx, peer, state, path),
        Some("team-subscriptions") if rust_db_auth => {
            if matches_domain(path, "/api/team-subscriptions") {
                return team_billing::handle(req, ctx, state).map(Some);
            }
            Ok(None)
        }
        Some("marketplace") if rust_db_auth => {
            if matches_domain(path, "/api/marketplace/settlements") {
                return settlement::handle(req, ctx, state).map(Some);
            }
            Ok(None)
        }
        Some("supporter-payments") if rust_db_auth => {
            if matches_domain(path, "/api/supporter-payments") {
                return supporter_payment::handle(req, ctx, state, peer).map(Some);
            }
            Ok(None)
        }
        Some("promotions") if rust_db_auth => promotion::handle(req, ctx, state),
        Some("ip-governance") if rust_db_auth => ip_governance::handle(req, ctx, state),
        Some("collaborations") if rust_db_auth => {
            collab_hiring::handle(state, &state.hiring_workspace, req, ctx)
        }
        Some("organizations") if rust_db_auth => {
            if corporate_b2b::matches_path(path) {
                return corporate_b2b::handle(state, &state.corporate_b2b, req, ctx);
            }
            Ok(None)
        }
        Some("customer-support" | "support") if rust_db_auth => {
            if customer_support::matches_path(path) {
                return customer_support::handle(state, &state.customer_support, req, ctx, peer);
            }
            Ok(None)
        }
        Some("messages") if rust_db_auth => {
            if messaging::matches_path(path) {
                return messaging::handle(state, &state.messaging, req, ctx);
            }
            Ok(None)
        }
        Some("webhooks") if rust_db_auth => {
            if oauth_unlink_webhooks::matches_path(path) {
                return state
                    .journal
                    .run(state, state.auth_extended.as_ref(), false, || {
                        oauth_unlink_webhooks::handle(req, state)
                    });
            }
            Ok(None)
        }
        Some("personal-cloud") if rust_db_auth => {
            if personal_cloud::matches_path(path) {
                return personal_cloud::handle(state, &state.personal_cloud, req, ctx);
            }
            Ok(None)
        }
        Some("fortune") if rust_db_auth => {
            if fortune::matches_path(path) {
                return fortune::handle(state, &state.fortune_snapshot, req, ctx);
            }
            Ok(None)
        }
        Some("education") if rust_db_auth => {
            if education::matches_path(path) {
                return education::handle(state, &state.education, req, ctx);
            }
            Ok(None)
        }
        Some("me") if rust_db_auth => me::handle(req, ctx, &state.config, db),
        Some("feedback") if rust_db_auth => feedback::handle(req, ctx, db),
        Some("commerce") if rust_db_auth => {
            if matches_domain(path, "/api/commerce") {
                return state.journal.run(
                    state,
                    state.commerce.as_ref(),
                    req.method.is_read_only(),
                    || commerce::handle_with_core(state, req, ctx),
                );
            }
            Ok(None)
        }
        Some("business") if rust_db_auth => business_inquiry::handle(req, ctx, db),
        _ => Ok(None),
    }
}
