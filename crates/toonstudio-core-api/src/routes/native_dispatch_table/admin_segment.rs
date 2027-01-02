#![forbid(unsafe_code)]
//! `/api/admin/*` 첫 세그먼트 네이티브 디스패치 분기 (우선순위 순서 및 PG17 권한 경계 보존).

use super::second_api_segment;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::native_dispatch::matches_domain;
use crate::routes::native_dispatch_subdomains::dispatch_admin;
use crate::routes::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, business_inquiry,
    commerce, community_participation, corporate_b2b, creator_ecosystem, creator_support,
    customer_support, education, incidents, membership_operations, membership_wallet,
    operation_policy, settlement, studio_team_trash, studio_uploads, supporter_payment, CoreState,
};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch_admin_segment(
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    client_ip: Option<std::net::IpAddr>,
    state: &CoreState,
    rust_db_auth: bool,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if rust_db_auth {
        return dispatch_admin(req, ctx, peer, client_ip, state, path);
    }
    let second = second_api_segment(path);
    if second == Some("production")
        && state.config.is_pg17_domain_enabled("operation-policy")
        && operation_policy::matches_path(path)
    {
        return operation_policy::handle_with_state(req, ctx, state);
    }
    if second == Some("business-inquiries")
        && state.config.is_pg17_domain_enabled("business-inquiry")
    {
        let client_ip_str = client_ip.map(|ip| ip.to_string());
        return business_inquiry::handle_with_state(
            req,
            ctx,
            state,
            client_ip_str.as_deref().unwrap_or("unknown"),
        );
    }
    if second == Some("creator-support")
        && state.config.is_pg17_domain_enabled("creator-support")
        && creator_support::matches_path(path)
    {
        return creator_support::handle_with_state(req, ctx, state);
    }
    if second == Some("support")
        && state.config.is_pg17_domain_enabled("customer-support")
        && customer_support::matches_path(path)
    {
        return customer_support::handle(state, &state.customer_support, req, ctx, peer);
    }
    if second == Some("community-participation")
        && state
            .config
            .is_pg17_domain_enabled("community-participation")
        && community_participation::matches_path(path)
    {
        return community_participation::handle_with_state_and_peer(req, ctx, state, peer);
    }
    if matches!(
        second,
        Some("incident-status" | "incidents" | "incident-monitor")
    ) && state.config.is_pg17_domain_enabled("incident-alerts")
        && incidents::matches_path(path)
    {
        return incidents::handle_with_state(req, ctx, state);
    }
    if second == Some("quality")
        && state.config.is_pg17_domain_enabled("admin-nestjs-quality")
        && admin_boards::matches_quality_path(path)
    {
        return admin_boards::handle_quality_with_state(req, ctx, state);
    }
    if second == Some("final-submission")
        && state.config.is_pg17_domain_enabled("submission-review")
        && admin_boards::matches_final_submission_path(path)
    {
        return admin_boards::handle_final_submission_with_state(req, ctx, state);
    }
    if second == Some("production-changes")
        && state
            .config
            .is_pg17_domain_enabled("admin-production-changes")
        && admin_production_changes::matches_path(path)
    {
        return admin_production_changes::handle(state, &state.production_changes, req, ctx);
    }
    if second == Some("trash")
        && path == studio_team_trash::PURGE
        && state.config.is_pg17_domain_enabled("studio-team-trash")
    {
        return studio_team_trash::handle_with_state(req, ctx, state);
    }
    if second == Some("business-plan")
        && state.config.is_pg17_domain_enabled("business-plan")
        && admin_boards::matches_business_plan_path(path)
    {
        return admin_boards::handle_business_plan_with_state(req, ctx, state);
    }
    if second == Some("workspaces")
        && state.config.is_pg17_domain_enabled("admin-workspace")
        && admin_workspace::matches_path(path)
    {
        return admin_workspace::handle(state, &state.admin_workspace, req, ctx);
    }
    if second == Some("corporate-quotations")
        && state.config.is_pg17_domain_enabled("corporate-quotation")
        && corporate_b2b::matches_path(path)
    {
        return corporate_b2b::handle(state, &state.corporate_b2b, req, ctx);
    }
    if second == Some("corporate-billing")
        && state.config.is_pg17_domain_enabled("corporate-billing")
        && corporate_b2b::matches_path(path)
    {
        return corporate_b2b::handle(state, &state.corporate_b2b, req, ctx);
    }
    if second == Some("membership")
        && state.config.is_pg17_domain_enabled("membership-operations")
        && membership_operations::matches_path(path)
    {
        return membership_operations::handle(state, &state.membership_operations, req, ctx);
    }
    if second == Some("marketplace")
        && state
            .config
            .is_pg17_domain_enabled("marketplace-settlement")
        && matches_domain(path, "/api/admin/marketplace/settlements")
    {
        return settlement::handle(req, ctx, state).map(Some);
    }
    if second == Some("supporter-payments")
        && state.config.is_pg17_domain_enabled("supporter-payment")
        && matches_domain(path, "/api/admin/supporter-payments")
    {
        return supporter_payment::handle(req, ctx, state, peer).map(Some);
    }
    if second == Some("creator-ecosystem")
        && state.config.is_pg17_domain_enabled("creator-ecosystem")
        && matches_domain(path, "/api/admin/creator-ecosystem")
    {
        return creator_ecosystem::handle(req, ctx, state, peer);
    }
    if second == Some("chunked-uploads")
        && state.config.is_pg17_domain_enabled("studio-chunked-upload")
        && studio_uploads::is_admin_purge_path(&req.path)
    {
        return studio_uploads::handle_admin_purge(req, ctx, state);
    }
    if second == Some("education")
        && state.config.is_pg17_domain_enabled("education")
        && education::matches_path(path)
    {
        return education::handle(state, &state.education, req, ctx);
    }
    if second == Some("commerce")
        && state.config.is_pg17_domain_enabled("commerce")
        && matches_domain(path, "/api/admin/commerce")
    {
        return commerce::handle_with_core(state, req, ctx);
    }
    if second == Some("membership")
        && state.config.is_pg17_domain_enabled("membership-wallet")
        && membership_wallet::matches_path(path)
    {
        return membership_wallet::handle(state, &state.membership_wallet, req, ctx);
    }
    if state.config.is_pg17_domain_enabled("admin") && admin_console::matches_path(path) {
        return admin_console::handle(state, &state.admin_console, req, ctx);
    }
    Ok(None)
}
