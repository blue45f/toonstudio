#![forbid(unsafe_code)]
//! Strangler Fig 혼합 모드에서 네이티브 경로가 확실히 처리되는지 판정하는 프리디케이트 모듈.

use super::native_dispatch::{collapsed_lower_path, has_sensitive_auth_headers, matches_domain};
use super::native_dispatch_table::{first_api_segment, second_api_segment};
use super::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, business_inquiry,
    catalog_cover, collab_hiring, community, community_participation, corporate_b2b,
    creator_analytics, creator_intelligence, creator_marketplace, creator_studio_ext,
    creator_support, customer_support, education, feedback, fortune, incidents,
    integration_platform, ip_governance, membership_operations, membership_wallet, messaging,
    oauth_unlink_webhooks, operation_policy, personal_cloud, production_collaboration, promotion,
    space_access, space_booking, space_decoration, strangler_proxy, studio_ai, studio_ai_extended,
    studio_bg3d_bundle, studio_ecosystem, studio_project_graph, studio_project_graph_captures,
    studio_project_persistence, studio_projects, studio_raster_asset, studio_realtime_ticket,
    studio_remote_reference_image, studio_scenario_node, studio_team_trash, studio_uploads,
    studio_work_asset, studio_writer_room_capture, traffic_og, CoreState,
};
use crate::http_types::{HttpMethod, HttpRequest};

// `rust_db_auth == true` 분기(`Some("admin") if rust_db_auth`)에서만 호출되므로 혼합 모드 플래그 누수가 없다.
fn will_handle_admin_natively(path: &str) -> bool {
    let collapsed = collapsed_lower_path(path);
    let path = collapsed.as_ref();
    match second_api_segment(path) {
        Some("marketplace") => matches_domain(path, "/api/admin/marketplace/settlements"),
        Some("incident-status") => matches_domain(path, "/api/admin/incident-status"),
        Some("incidents") => matches_domain(path, "/api/admin/incidents"),
        Some("incident-monitor") => matches_domain(path, "/api/admin/incident-monitor"),
        Some("supporter-payments") => matches_domain(path, "/api/admin/supporter-payments"),
        Some("creator-ecosystem") => matches_domain(path, "/api/admin/creator-ecosystem"),
        Some("commerce") => matches_domain(path, "/api/admin/commerce"),
        Some("business-inquiries") => business_inquiry::matches_path(path),
        Some("production") => operation_policy::matches_path(path),
        Some("trash") => path == studio_team_trash::PURGE,
        Some("chunked-uploads") => studio_uploads::is_admin_purge_path(path),
        Some("corporate-quotations" | "corporate-billing") => corporate_b2b::matches_path(path),
        Some("support") => customer_support::matches_path(path),
        Some("creator-support") => creator_support::matches_path(path),
        Some("community-participation") => community_participation::matches_path(path),
        Some("quality") => admin_boards::matches_quality_path(path),
        Some("final-submission") => admin_boards::matches_final_submission_path(path),
        Some("production-changes") => admin_production_changes::matches_path(path),
        Some("workspaces") => admin_workspace::matches_path(path),
        Some("membership") => {
            membership_operations::matches_path(path) || membership_wallet::matches_path(path)
        }
        Some("education") => education::matches_path(path),
        _ => admin_console::matches_path(path),
    }
}

pub(super) fn matches_org_corporate_b2b_for_config(
    path: &str,
    config: &crate::config::ServerConfig,
) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    if segs.next() != Some("api") || segs.next() != Some("organizations") {
        return false;
    }
    let Some(org_id) = segs.next() else {
        return false;
    };
    if org_id.is_empty() {
        return false;
    }
    match segs.next() {
        Some("quotations") => config.is_pg17_domain_enabled("corporate-quotation"),
        Some("corporate-billing" | "tax-invoices" | "corporate-payments") => {
            config.is_pg17_domain_enabled("corporate-billing")
        }
        _ => false,
    }
}

pub(super) fn will_definitely_handle_natively_in_mixed_mode(
    req: &HttpRequest,
    state: &CoreState,
    rust_db_auth: bool,
) -> bool {
    let collapsed = collapsed_lower_path(req.normalized_lower_path.as_str());
    let path = collapsed.as_ref();
    match first_api_segment(path) {
        None => crate::realtime::is_native_realtime_path(path, &state.config),
        Some("auth") => {
            if path.starts_with("/api/auth/sso/") {
                state.config.is_pg17_domain_enabled("organization-sso")
            } else {
                state.config.is_pg17_domain_enabled("auth")
                    || (state.pg_read.is_some()
                        && req.method == HttpMethod::Get
                        && matches!(path, "/api/auth/session" | "/api/auth/accounts"))
            }
        }
        Some("kmas") => {
            (req.method == HttpMethod::Get && req.path == "/api/kmas/references")
                || (matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                    && path.trim_end_matches('/') == "/api/kmas/book-webtoons")
                || ((rust_db_auth
                    || state.config.runtime_mode
                        == crate::config::CoreRuntimeMode::RustPg17Runtime)
                    && path.trim_end_matches('/') == "/api/kmas/merge-on-access")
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
            studio_ai::matches_route(
                req,
                rust_db_auth || state.config.is_pg17_domain_enabled("studio-ai"),
            ) || (!rust_db_auth && studio_ai_extended::matches_public_stateless_route(req))
                || ((rust_db_auth || state.config.is_pg17_domain_enabled("studio-ai"))
                    && studio_ai_extended::matches_standalone_path(path))
                || ((rust_db_auth || state.config.is_pg17_domain_enabled("studio-scenario-node"))
                    && studio_scenario_node::matches_path(path))
        }
        Some("studio") => {
            studio_ai::matches_route(
                req,
                rust_db_auth || state.config.is_pg17_domain_enabled("studio-ai"),
            ) || crate::realtime::is_native_realtime_path(path, &state.config)
                || (!rust_db_auth && studio_ai_extended::matches_public_stateless_route(req))
                || (state.config.is_pg17_domain_enabled("studio-ai")
                    && second_api_segment(path) == Some("ai")
                    && studio_ai_extended::matches_standalone_path(path))
                || (state.config.is_pg17_domain_enabled("studio-project-persistence")
                    && studio_project_persistence::matches_path(path))
                || (state.config.is_pg17_domain_enabled("studio-virtual-space-access")
                    && space_access::matches(path))
                || (state.config.is_pg17_domain_enabled("studio-virtual-space-booking")
                    && space_booking::matches(path))
                || (state.config.is_pg17_domain_enabled("studio-virtual-space-decoration")
                    && space_decoration::matches(path))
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
            if (state.config.is_pg17_domain_enabled("membership-operations")
                && membership_operations::matches_path(path))
                || (state.config.is_pg17_domain_enabled("membership-wallet")
                    && membership_wallet::matches_path(path))
            {
                true
            } else if !rust_db_auth {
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
            if state.config.is_pg17_domain_enabled("studio-ecosystem") {
                studio_ecosystem::matches_path(path)
            } else if !rust_db_auth {
                matches!(req.method, HttpMethod::Get | HttpMethod::Head)
                    && !has_sensitive_auth_headers(req)
                    && path.trim_end_matches('/') == "/api/studio-ecosystem/rbac/roles"
            } else {
                studio_ecosystem::matches_path(path)
            }
        }
        Some("analytics") if state.config.is_pg17_domain_enabled("traffic-analytics") => {
            traffic_og::matches_traffic_path(path)
        }
        Some("og") if state.uses_pg17_direct("og") => path.trim_end_matches('/') == "/api/og",
        Some("studio-project-library")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-project-library") =>
        {
            studio_projects::matches_library_path(req)
        }
        Some("admin") if rust_db_auth => will_handle_admin_natively(path),
        Some("admin")
            if second_api_segment(path) == Some("production")
                && state.config.is_pg17_domain_enabled("operation-policy") =>
        {
            operation_policy::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("business-inquiries")
                && state.config.is_pg17_domain_enabled("business-inquiry") =>
        {
            business_inquiry::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("creator-support")
                && state.config.is_pg17_domain_enabled("creator-support") =>
        {
            creator_support::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("support")
                && state.config.is_pg17_domain_enabled("customer-support") =>
        {
            customer_support::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("community-participation")
                && state.config.is_pg17_domain_enabled("community-participation") =>
        {
            community_participation::matches_path(path)
        }
        Some("admin")
            if matches!(
                second_api_segment(path),
                Some("incident-status" | "incidents" | "incident-monitor")
            ) && state.config.is_pg17_domain_enabled("incident-alerts") =>
        {
            incidents::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("quality")
                && state.config.is_pg17_domain_enabled("admin-nestjs-quality") =>
        {
            admin_boards::matches_quality_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("final-submission")
                && state.config.is_pg17_domain_enabled("submission-review") =>
        {
            admin_boards::matches_final_submission_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("production-changes")
                && state.config.is_pg17_domain_enabled("admin-production-changes") =>
        {
            admin_production_changes::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("trash")
                && path == studio_team_trash::PURGE
                && state.config.is_pg17_domain_enabled("studio-team-trash") =>
        {
            true
        }
        Some("admin")
            if second_api_segment(path) == Some("business-plan")
                && state.config.is_pg17_domain_enabled("business-plan") =>
        {
            admin_boards::matches_business_plan_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("workspaces")
                && state.config.is_pg17_domain_enabled("admin-workspace") =>
        {
            admin_workspace::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("corporate-quotations")
                && state.config.is_pg17_domain_enabled("corporate-quotation") =>
        {
            corporate_b2b::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("corporate-billing")
                && state.config.is_pg17_domain_enabled("corporate-billing") =>
        {
            corporate_b2b::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("membership")
                && state.config.is_pg17_domain_enabled("membership-operations")
                && membership_operations::matches_path(path) =>
        {
            true
        }
        Some("admin")
            if second_api_segment(path) == Some("marketplace")
                && state.config.is_pg17_domain_enabled("marketplace-settlement") =>
        {
            matches_domain(path, "/api/admin/marketplace/settlements")
        }
        Some("admin")
            if second_api_segment(path) == Some("supporter-payments")
                && state.config.is_pg17_domain_enabled("supporter-payment") =>
        {
            matches_domain(path, "/api/admin/supporter-payments")
        }
        Some("admin")
            if second_api_segment(path) == Some("creator-ecosystem")
                && state.config.is_pg17_domain_enabled("creator-ecosystem") =>
        {
            matches_domain(path, "/api/admin/creator-ecosystem")
        }
        Some("admin")
            if second_api_segment(path) == Some("chunked-uploads")
                && state.config.is_pg17_domain_enabled("studio-chunked-upload") =>
        {
            studio_uploads::is_admin_purge_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("education")
                && state.config.is_pg17_domain_enabled("education") =>
        {
            education::matches_path(path)
        }
        Some("admin")
            if second_api_segment(path) == Some("commerce")
                && state.config.is_pg17_domain_enabled("commerce") =>
        {
            matches_domain(path, "/api/admin/commerce")
        }
        Some("admin")
            if second_api_segment(path) == Some("membership")
                && state.config.is_pg17_domain_enabled("membership-wallet") =>
        {
            membership_wallet::matches_path(path)
        }
        Some("admin") if state.config.is_pg17_domain_enabled("admin") => {
            admin_console::matches_path(path)
        }
        Some("creator-support")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-support") =>
        {
            creator_support::matches_path(path)
        }
        Some("creator-ecosystem") if state.config.is_pg17_domain_enabled("creator-ecosystem") => {
            matches_domain(path, "/api/creator-ecosystem")
        }
        Some("business") if state.config.is_pg17_domain_enabled("business-inquiry") => {
            business_inquiry::matches_path(path)
        }
        Some("team-subscriptions")
            if rust_db_auth || state.config.is_pg17_domain_enabled("team-subscription-billing") =>
        {
            matches_domain(path, "/api/team-subscriptions")
        }
        Some("marketplace")
            if rust_db_auth || state.config.is_pg17_domain_enabled("marketplace-settlement") =>
        {
            matches_domain(path, "/api/marketplace/settlements")
        }
        Some("supporter-payments")
            if rust_db_auth || state.config.is_pg17_domain_enabled("supporter-payment") =>
        {
            matches_domain(path, "/api/supporter-payments")
        }
        Some("collaborations") => {
            if rust_db_auth {
                collab_hiring::matches_path(path)
            } else {
                collab_hiring::split_collab_segments(&req.path)
                    .map(|(dom, _)| collab_hiring::pg17_domain_for_collab_segment(&dom))
                    .is_some_and(|dom| state.config.is_pg17_domain_enabled(dom))
            }
        }
        Some("organizations") => {
            if rust_db_auth {
                corporate_b2b::matches_path(path)
            } else {
                matches_org_corporate_b2b_for_config(path, &state.config)
            }
        }
        Some("customer-support" | "support")
            if rust_db_auth || state.config.is_pg17_domain_enabled("customer-support") =>
        {
            customer_support::matches_path(path)
        }
        Some("messages") if rust_db_auth || state.config.is_pg17_domain_enabled("messaging") => {
            messaging::matches_path(path)
        }
        Some("webhooks") if rust_db_auth || state.config.is_pg17_domain_enabled("auth") => {
            oauth_unlink_webhooks::matches_path(path)
        }
        Some("studio-realtime")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-realtime-ticket") =>
        {
            studio_realtime_ticket::matches_path(path)
        }
        Some("me") if state.config.is_pg17_domain_enabled("me") => {
            matches_domain(path, "/api/me")
        }
        Some("personal-cloud")
            if rust_db_auth || state.config.is_pg17_domain_enabled("personal-cloud") =>
        {
            personal_cloud::matches_path(path)
        }
        Some("fortune")
            if rust_db_auth || state.config.is_pg17_domain_enabled("fortune") =>
        {
            fortune::matches_path(path)
        }
        Some("education") => {
            if rust_db_auth {
                education::matches_path(path)
            } else if education::is_education_lti_path(path) {
                state.config.is_pg17_domain_enabled("education-lti")
            } else {
                state.config.is_pg17_domain_enabled("education") && education::matches_path(path)
            }
        }
        Some("integrations")
            if rust_db_auth || state.config.is_pg17_domain_enabled("integration-platform") =>
        {
            integration_platform::matches_path(path)
        }
        Some("creator-intelligence")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-intelligence") =>
        {
            creator_intelligence::matches_path(path)
        }
        Some("community")
            if rust_db_auth || state.config.is_pg17_domain_enabled("community") =>
        {
            community_participation::matches_path(path) || community::matches_path(path)
        }
        Some("reviews") if rust_db_auth || state.config.is_pg17_domain_enabled("community") => {
            community::matches_path(path)
        }
        Some("community")
            if state.config.is_pg17_domain_enabled("community-participation")
                && community_participation::matches_path(path) =>
        {
            true
        }
        Some("ip-governance") if state.config.is_pg17_domain_enabled("ip-governance") => {
            ip_governance::matches_path(path)
        }
        Some("creator-marketplace")
            if rust_db_auth || state.config.is_pg17_domain_enabled("creator-marketplace") =>
        {
            creator_marketplace::matches_path(path)
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("creator-marketplace")
                && second_api_segment(path) == Some("marketplace")
                && creator_marketplace::matches_path(path) =>
        {
            true
        }
        Some("creator") if rust_db_auth => {
            creator_marketplace::matches_path(path)
                || studio_remote_reference_image::matches_path(path)
                || studio_writer_room_capture::matches_path(path)
                || studio_bg3d_bundle::matches_path(path)
                || studio_work_asset::matches_path(path)
                || studio_project_graph_captures::matches_path(path)
                || studio_raster_asset::matches_path(path)
                || creator_studio_ext::matches_path(path)
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-chunked-upload")
                && second_api_segment(path) == Some("uploads") =>
        {
            true
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-team-trash")
                && studio_team_trash::matches_path(path) =>
        {
            true
        }
        Some("creator") if creator_analytics::should_intercept_pg17(state) => {
            creator_analytics::matches_path(path)
        }
        Some("creator")
            if state.config.is_pg17_domain_enabled("studio-project-graph")
                && studio_project_graph_captures::matches_path(path) =>
        {
            true
        }
        Some("creator") if state.config.is_pg17_domain_enabled("creator") => {
            studio_raster_asset::matches_path(path)
                || creator_studio_ext::matches_path(path)
                || matches_domain(path, "/api/creator")
        }
        Some("commerce") if state.config.is_pg17_domain_enabled("commerce") => {
            matches_domain(path, "/api/commerce")
        }
        Some("production")
            if state.config.is_pg17_domain_enabled("organization-sso")
                && strangler_proxy::is_org_sso(path) =>
        {
            true
        }
        Some("production") if rust_db_auth => {
            production_collaboration::matches_path(path) || strangler_proxy::is_org_sso(path)
        }
        Some("production") if state.config.is_pg17_domain_enabled("operation-policy") => {
            operation_policy::matches_path(path)
        }
        Some("production") if state.config.is_pg17_domain_enabled("production-collaboration") => {
            production_collaboration::matches_path(path)
        }
        Some("feedback") if state.config.is_pg17_domain_enabled("feedback") => {
            feedback::matches_path(path)
        }
        Some("promotions") if state.config.is_pg17_domain_enabled("promotion") => {
            promotion::matches_path(path)
        }
        Some("studio-project-graph")
            if rust_db_auth || state.config.is_pg17_domain_enabled("studio-project-graph") =>
        {
            studio_project_graph::matches_path(path)
                || studio_project_graph_captures::matches_path(path)
        }
        _ => false,
    }
}
