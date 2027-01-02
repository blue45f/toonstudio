#![forbid(unsafe_code)]
//! O(1) 첫 세그먼트 네이티브 라우트 디스패치 테이블 및 혼합 모드 판정기.

mod admin_segment;
mod creator_segment;
mod studio_segments;

use super::native_dispatch::{
    collapsed_lower_path, dispatch_auth_domain, has_sensitive_auth_headers, matches_domain,
    resolve_live_auth_ctx,
};
use super::native_dispatch_subdomains::{dispatch_production, dispatch_studio_ai, handle_catalog};
use super::{
    auth, auth_scope, business_inquiry, catalog_kmas_book, collab_hiring, commerce, community,
    community_participation, corporate_b2b, creator_ecosystem, creator_intelligence,
    creator_marketplace, creator_resources, creator_support, customer_support, education, feedback,
    fortune, health, integration_platform, ip_governance, learning, legal, me,
    membership_operations, membership_wallet, messaging, oauth_unlink_webhooks, operation_policy,
    personal_cloud, promotion, research, settlement, space_access, studio_music, studio_projects,
    studio_realtime_ticket, supporter_payment, team_billing, traffic_og, CoreState,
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
                return Ok(Some(crate::realtime::handle_upgrade_required_response(req)));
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
        Some("studio-ecosystem") => studio_segments::dispatch_studio_ecosystem_segment(
            req,
            ctx,
            state,
            rust_db_auth,
            path,
        ),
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
        Some("learning") => {
            learning::handle(req, &state.learning, outbound, peer, &state.config)
        }
        Some("creator-resources") => {
            creator_resources::handle(req, outbound, &state.creator_resources, peer, &state.config)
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
            studio_segments::dispatch_studio_segment(req, ctx, state, rust_db_auth, path)
        }
        Some("studio-project-graph")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-project-graph") =>
        {
            studio_segments::dispatch_studio_project_graph_segment(req, ctx, peer, state, path)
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
        Some("creator") => {
            creator_segment::dispatch_creator_segment(req, ctx, peer, state, rust_db_auth, path)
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
                && auth_scope::is_org_sso(path) =>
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
        Some("admin") => admin_segment::dispatch_admin_segment(
            req,
            ctx,
            peer,
            client_ip,
            state,
            rust_db_auth,
            path,
        ),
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
