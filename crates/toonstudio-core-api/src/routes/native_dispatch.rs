//! 네이티브 도메인 라우트 디스패치 및 Strangler Fig 혼합 모드 분기 모듈.

use super::{
    admin_boards, admin_console, admin_production_changes, admin_workspace, auth, auth_extended,
    auth_extended_oauth, auth_extended_sso, business_inquiry, catalog, catalog_cover,
    catalog_kmas_book, collab_hiring, community, community_participation, corporate_b2b,
    creator_analytics, creator_ecosystem, creator_intelligence, creator_marketplace,
    creator_resources, creator_studio, creator_studio_ext, creator_support, customer_support,
    education, feedback, fortune, health, incidents, integration_platform, ip_governance, learning,
    legal, me, membership_operations, membership_wallet, messaging, oauth_unlink_webhooks,
    operation_policy, personal_cloud, production_collaboration, promotion, research, settlement,
    shared_rate_limit, space_access, space_booking, space_decoration, strangler_proxy, studio_ai,
    studio_ai_extended, studio_ecosystem, studio_music, studio_project_graph,
    studio_project_graph_captures, studio_project_persistence, studio_projects,
    studio_realtime_ticket, studio_scenario_node, studio_strokes_tsh1, studio_team_trash,
    studio_uploads, supporter_payment, team_billing, traffic_og, CoreState,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_read_queries::PgAuthUser;
use crate::security_middleware::{verify_upstream_session, ApiError, RequestContext};

fn needs_live_upstream_session(req: &HttpRequest) -> bool {
    req.method == HttpMethod::Post
        && (req.path.starts_with("/api/studio-ai/chat")
            || req.path.starts_with("/api/research/")
            || req.path == "/api/studio-music/generate")
}

fn resolve_live_auth_ctx<'a>(
    req: &HttpRequest,
    ctx: &'a RequestContext,
    state: &CoreState,
    owned: &'a mut Option<RequestContext>,
) -> &'a RequestContext {
    if state.rust_db_authoritative() || state.pg_read.is_some() || !needs_live_upstream_session(req)
    {
        return ctx;
    }
    let Some(candidate) = ctx.auth_user.as_ref() else {
        return ctx;
    };
    if verify_upstream_session(
        req,
        candidate,
        &state.config,
        state.trusted_upstream_outbound.as_ref(),
        &ctx.request_id,
    ) {
        return ctx;
    }
    let mut cleared = ctx.clone();
    cleared.auth_user = None;
    *owned = Some(cleared);
    owned.as_ref().unwrap_or(ctx)
}

#[inline]
fn starts_with_ignore_ascii_case(s: &str, prefix: &str) -> bool {
    s.len() >= prefix.len() && s.as_bytes()[..prefix.len()].eq_ignore_ascii_case(prefix.as_bytes())
}

pub(crate) fn has_sensitive_auth_headers(req: &HttpRequest) -> bool {
    req.headers.iter().any(|(k, _)| {
        k.eq_ignore_ascii_case("authorization")
            || k.eq_ignore_ascii_case("proxy-authorization")
            || k.eq_ignore_ascii_case("cookie")
            || k.eq_ignore_ascii_case("proxy-cookie")
            || k.eq_ignore_ascii_case("x-user-id")
            || k.eq_ignore_ascii_case("x-api-key")
            || k.eq_ignore_ascii_case("x-id-token")
            || k.eq_ignore_ascii_case("cf-access-jwt-assertion")
            || starts_with_ignore_ascii_case(k, "x-user-")
            || starts_with_ignore_ascii_case(k, "x-admin-")
            || starts_with_ignore_ascii_case(k, "x-csrf-")
            || starts_with_ignore_ascii_case(k, "x-session-")
            || starts_with_ignore_ascii_case(k, "x-auth-")
    })
}

pub(super) fn matches_domain(path: &str, root: &str) -> bool {
    path == root
        || path
            .strip_prefix(root)
            .is_some_and(|suffix| suffix.starts_with('/'))
}

fn is_sso_outbound_http_route(method: &HttpMethod, path: &str) -> bool {
    let Some(rest) = path.strip_prefix("/api/auth/sso/") else {
        return false;
    };
    match method {
        HttpMethod::Get => rest
            .strip_suffix("/start")
            .or_else(|| rest.strip_suffix("/callback"))
            .is_some_and(|pid| !pid.is_empty() && !pid.contains('/')),
        HttpMethod::Post => rest
            .strip_suffix("/callback")
            .is_some_and(|pid| !pid.is_empty() && !pid.contains('/')),
        _ => false,
    }
}

fn is_oauth_outbound_http_route(method: &HttpMethod, path: &str) -> bool {
    match (method, path) {
        (
            HttpMethod::Post,
            "/api/auth/oauth/google/id-token"
            | "/api/auth/oauth/google/link"
            | "/api/auth/oauth/apple/callback",
        ) => true,
        (HttpMethod::Get, p) => p
            .strip_prefix("/api/auth/oauth/")
            .and_then(|rest| rest.strip_suffix("/callback"))
            .is_some_and(|prov| !prov.is_empty() && !prov.contains('/')),
        _ => false,
    }
}

fn is_auth_read_only_route(method: &HttpMethod, path: &str) -> bool {
    method.is_read_only()
        && (matches!(
            path,
            "/api/auth/session"
                | "/api/auth/providers"
                | "/api/auth/accounts"
                | "/api/auth/sso/discover"
        ) || strangler_proxy::is_org_sso(path))
}

fn will_definitely_handle_natively_in_mixed_mode(
    req: &HttpRequest,
    state: &CoreState,
    rust_db_auth: bool,
) -> bool {
    let path = req.normalized_lower_path.as_str();
    if state.pg_read.is_some()
        && req.method == HttpMethod::Get
        && matches!(path, "/api/auth/session" | "/api/auth/accounts")
    {
        return true;
    }
    if req.method == HttpMethod::Get && req.path == "/api/kmas/references" {
        return true;
    }
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && req.normalized_lower_path.trim_end_matches('/') == "/api/kmas/book-webtoons"
    {
        return true;
    }
    if catalog_cover::will_handle_natively(req, &state.config) {
        return true;
    }
    if (state.pg_read.is_some() || rust_db_auth)
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && req
            .path
            .strip_prefix("/api/titles/")
            .and_then(|s| s.strip_suffix("/reviews"))
            .is_some_and(|id| !id.is_empty() && !id.contains('/'))
    {
        return true;
    }
    if studio_ai::matches_route(req, rust_db_auth) {
        return true;
    }
    if crate::realtime::is_native_realtime_path(path, &state.config) {
        return true;
    }
    if !rust_db_auth
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && matches!(
            path.trim_end_matches('/'),
            "/api/membership/decorations/catalog"
                | "/api/membership/growth-milestones"
                | "/api/membership/catalog"
                | "/api/studio-ecosystem/rbac/roles"
        )
    {
        return true;
    }
    if !rust_db_auth && studio_ai_extended::matches_public_stateless_route(req) {
        return true;
    }
    if rust_db_auth {
        return matches_domain(path, "/api/studio/space/access")
            || matches_domain(path, "/api/studio/space/decoration")
            || matches_domain(path, "/api/studio/space/furniture")
            || matches_domain(path, "/api/team-subscriptions")
            || matches_domain(path, "/api/marketplace/settlements")
            || matches_domain(path, "/api/admin/marketplace/settlements")
            || matches_domain(path, "/api/admin/incident-status")
            || matches_domain(path, "/api/admin/incidents")
            || matches_domain(path, "/api/admin/incident-monitor")
            || matches_domain(path, "/api/supporter-payments")
            || matches_domain(path, "/api/admin/supporter-payments")
            || path == studio_team_trash::PURGE
            || path == studio_uploads::ADMIN_PURGE_EXPIRED_PATH
            || space_booking::matches(path)
            || collab_hiring::matches_path(path)
            || corporate_b2b::matches_path(path)
            || customer_support::matches_path(path)
            || messaging::matches_path(path)
            || oauth_unlink_webhooks::matches_path(path)
            || admin_production_changes::matches_path(path)
            || admin_workspace::matches_path(path)
            || studio_realtime_ticket::matches_path(path)
            || personal_cloud::matches_path(path)
            || fortune::matches_path(path)
            || membership_operations::matches_path(path)
            || education::matches_path(path)
            || membership_wallet::matches_path(path)
            || integration_platform::matches_path(path)
            || creator_intelligence::matches_path(path)
            || studio_ecosystem::matches_path(path)
            || community::matches_path(path)
            || creator_marketplace::matches_path(path)
            || admin_console::matches_path(path)
            || production_collaboration::matches_path(path)
            || req.normalized_lower_path.trim_end_matches('/') == "/api/kmas/merge-on-access"
            || studio_ai_extended::matches_standalone_path(path)
            || studio_scenario_node::matches_path(path)
            || studio_project_graph::matches_path(path)
            || studio_project_graph_captures::matches_path(path)
            || studio_project_persistence::matches_path(path)
            || creator_studio_ext::matches_path(path)
            || strangler_proxy::is_org_sso(path);
    }
    false
}

pub(super) fn route_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    pg_auth_user: Option<&PgAuthUser>,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let rust_db_auth = state.rust_db_authoritative();
    let standalone = state.config.legacy_api_upstream_url.is_none();
    let auth_user_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let client_ip = shared_rate_limit::resolve_rate_limit_client_ip(req, peer, &state.config);

    let may_proxy_to_legacy = !standalone
        && strangler_proxy::identify_remaining_module_with_mode(
            &req.normalized_lower_path,
            rust_db_auth,
        )
        .is_some();
    if !may_proxy_to_legacy
        || will_definitely_handle_natively_in_mixed_mode(req, state, rust_db_auth)
    {
        if let Some(limited) = state.rate_limiter.check_authenticated_request_now(
            req,
            auth_user_id,
            client_ip.as_deref(),
        ) {
            return Ok(limited);
        }
        if let Some(res) = route_native_request(req, ctx, pg_auth_user, peer, state, rust_db_auth)?
        {
            return Ok(res);
        }
        return strangler_proxy::handle_with_mode(req, ctx, &state.config, rust_db_auth);
    }

    let prepared_bucket = if rust_db_auth {
        let prepared = state.rate_limiter.prepare_authenticated_bucket(
            req,
            auth_user_id,
            client_ip.as_deref(),
        );
        if let Some((policy, key)) = prepared {
            if let Some(limited) =
                state
                    .rate_limiter
                    .peek_prepared(policy, key, crate::crypto::unix_timestamp_ms())
            {
                return Ok(limited);
            }
        }
        prepared
    } else {
        None
    };

    let finish_limit = |prepared: Option<(
        shared_rate_limit::RateLimitPolicy,
        [u8; 32],
    )>| {
        match prepared {
            Some((policy, key)) => state
                .rate_limiter
                .check_prepared(policy, key, crate::crypto::unix_timestamp_ms())
                .into_response(),
            None => state.rate_limiter.check_authenticated_request_now(
                req,
                auth_user_id,
                client_ip.as_deref(),
            ),
        }
    };

    match route_native_request(req, ctx, pg_auth_user, peer, state, rust_db_auth) {
        Ok(Some(res)) => {
            if let Some(limited) = finish_limit(prepared_bucket) {
                return Ok(limited);
            }
            Ok(res)
        }
        Err(err) => {
            if let Some(limited) = finish_limit(prepared_bucket) {
                return Ok(limited);
            }
            Err(err)
        }
        Ok(None) => strangler_proxy::handle_with_mode(req, ctx, &state.config, rust_db_auth),
    }
}

fn route_native_request(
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

    if let Some(res) = health::handle(
        req,
        &state.config,
        db,
        pg_read,
        &state.rust_db_backend,
        rust_db_auth,
        state.trusted_upstream_outbound.as_ref(),
    )? {
        return Ok(Some(res));
    }
    if let Some(pg) = pg_read {
        if let Some(res) = auth::handle_pg_read(req, ctx, &state.config, pg, pg_auth_user)? {
            return Ok(Some(res));
        }
    }
    if standalone {
        if let Some(res) = integration_platform::handle_public_developer_manifest(req) {
            return Ok(Some(res));
        }
    }
    if !rust_db_auth && !has_sensitive_auth_headers(req) {
        if let Some(res) = membership_wallet::handle_public_stateless_catalog(req, ctx) {
            return Ok(Some(res));
        }
        if let Some(res) = studio_ecosystem::handle_public_stateless_catalog(req) {
            return Ok(Some(res));
        }
        if let Some(res) = studio_ai_extended::handle_public_stateless(req) {
            return Ok(Some(res));
        }
    }
    let path = req.normalized_lower_path.as_str();
    let in_domain = |root: &str| matches_domain(path, root);
    if rust_db_auth && (in_domain("/api/auth") || strangler_proxy::is_org_sso(path)) {
        let response = if is_sso_outbound_http_route(&req.method, path) {
            auth_extended_sso::handle_with_core(req, ctx, state)?
        } else if is_oauth_outbound_http_route(&req.method, path) {
            auth_extended_oauth::handle_outbound_with_core(req, ctx, state)?
        } else {
            let read_only = is_auth_read_only_route(&req.method, path);
            state
                .journal
                .run(state, state.auth_extended.as_ref(), read_only, || {
                    if let Some(res) = auth::handle_with_core(req, ctx, state)? {
                        return Ok(Some(res));
                    }
                    if let Some(res) = auth_extended_sso::handle_with_core(req, ctx, state)? {
                        return Ok(Some(res));
                    }
                    auth_extended::handle(
                        req,
                        ctx,
                        &state.config,
                        db,
                        &state.auth_extended,
                        outbound,
                    )
                })?
        };
        if let Some(res) = response {
            return Ok(Some(res));
        }
    }
    if let Some(res) = catalog::handle(
        req,
        &catalog::CatalogDeps {
            ctx,
            config: &state.config,
            storage: db,
            catalog: &state.catalog,
            episodes: &state.episodes,
            kmas: &state.kmas,
            pg_read,
            outbound,
            rust_db_authoritative: rust_db_auth,
            state,
        },
    )? {
        return Ok(Some(res));
    }
    if let Some(res) = catalog_kmas_book::handle_book_webtoons(req, ctx, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = learning::handle(req, &state.learning, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = creator_resources::handle(req, outbound, &state.creator_resources)? {
        return Ok(Some(res));
    }
    if let Some(res) = traffic_og::handle(req, &state.config, db, &state.catalog, rust_db_auth)? {
        return Ok(Some(res));
    }
    if let Some(res) = legal::handle(req)? {
        return Ok(Some(res));
    }

    let mut owned_ctx = None;
    let verified_ctx = resolve_live_auth_ctx(req, ctx, state, &mut owned_ctx);

    if let Some(res) = research::handle(req, verified_ctx, &state.research, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = studio_music::handle(req, verified_ctx, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = studio_ai::handle(
        req,
        verified_ctx,
        &state.config,
        db,
        &state.ai,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }

    if rust_db_auth {
        if in_domain("/api/studio/space/access") {
            return space_access::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/studio/space/decoration") || in_domain("/api/studio/space/furniture") {
            return space_decoration::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/team-subscriptions") {
            return team_billing::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/marketplace/settlements")
            || in_domain("/api/admin/marketplace/settlements")
        {
            return settlement::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/admin/incident-status")
            || in_domain("/api/admin/incidents")
            || in_domain("/api/admin/incident-monitor")
        {
            return incidents::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/supporter-payments") || in_domain("/api/admin/supporter-payments") {
            return supporter_payment::handle(req, ctx, state, peer).map(Some);
        }
        if let Some(res) = promotion::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = creator_support::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = creator_ecosystem::handle(req, ctx, state, peer)? {
            return Ok(Some(res));
        }
        if let Some(res) = ip_governance::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = admin_boards::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = collab_hiring::handle(state, &state.hiring_workspace, req, ctx)? {
            return Ok(Some(res));
        }
        if corporate_b2b::matches_path(path) {
            if let Some(res) = corporate_b2b::handle(state, &state.corporate_b2b, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if customer_support::matches_path(path) {
            if let Some(res) =
                customer_support::handle(state, &state.customer_support, req, ctx, peer)?
            {
                return Ok(Some(res));
            }
        }
        if messaging::matches_path(path) {
            if let Some(res) = messaging::handle(state, &state.messaging, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if oauth_unlink_webhooks::matches_path(path) {
            if let Some(res) =
                state
                    .journal
                    .run(state, state.auth_extended.as_ref(), false, || {
                        oauth_unlink_webhooks::handle(req, state)
                    })?
            {
                return Ok(Some(res));
            }
        }
        if path == studio_uploads::ADMIN_PURGE_EXPIRED_PATH {
            if let Some(res) = studio_uploads::handle_admin_purge(req, ctx, state)? {
                return Ok(Some(res));
            }
        }
        if let Some(res) =
            admin_production_changes::handle(state, &state.production_changes, req, ctx)?
        {
            return Ok(Some(res));
        }
        if let Some(res) = admin_workspace::handle(state, &state.admin_workspace, req, ctx)? {
            return Ok(Some(res));
        }
        if studio_realtime_ticket::matches_path(path) {
            if let Some(res) = studio_realtime_ticket::handle(state, req, ctx, |s, cred, perm| {
                space_access::verify_guest_permission(state, s, cred, perm)
            })? {
                return Ok(Some(res));
            }
        }
        if personal_cloud::matches_path(path) {
            if let Some(res) = personal_cloud::handle(state, &state.personal_cloud, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if fortune::matches_path(path) {
            if let Some(res) = fortune::handle(state, &state.fortune_snapshot, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if membership_operations::matches_path(path) {
            if let Some(res) =
                membership_operations::handle(state, &state.membership_operations, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        if membership_wallet::matches_path(path) {
            if let Some(res) = membership_wallet::handle(state, &state.membership_wallet, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        if education::matches_path(path) {
            if let Some(res) = education::handle(state, &state.education, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if integration_platform::matches_path(path) {
            if let Some(res) =
                integration_platform::handle(state, &state.integration_platform, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        if creator_intelligence::matches_path(path) {
            if let Some(res) =
                creator_intelligence::handle(state, &state.creator_intelligence, req, ctx, peer)?
            {
                return Ok(Some(res));
            }
        }
        if studio_ecosystem::matches_path(path) {
            if let Some(res) = studio_ecosystem::handle(
                state,
                &state.studio_ecosystem,
                &state.studio_ecosystem_runtime,
                req,
                ctx,
            )? {
                return Ok(Some(res));
            }
        }
        if creator_marketplace::matches_path(path) {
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
        if let Some(res) = studio_projects::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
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
        if let Some(res) = studio_uploads::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = me::handle(req, ctx, &state.config, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = feedback::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = community_participation::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if community::matches_path(path) {
            if let Some(res) = community::handle(
                state,
                &state.community,
                &state.community_attachments,
                req,
                ctx,
                peer,
            )? {
                return Ok(Some(res));
            }
        }
        if let Some(res) = creator_analytics::handle(req, ctx, db, &state.catalog)? {
            return Ok(Some(res));
        }
        if in_domain("/api/commerce") || in_domain("/api/admin/commerce") {
            if let Some(res) = state.journal.run(
                state,
                state.commerce.as_ref(),
                req.method.is_read_only(),
                || super::commerce::handle_with_core(state, req, ctx),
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
        if in_domain("/api/creator")
            || path == studio_team_trash::PURGE
            || space_booking::matches(path)
        {
            if let Some(res) = state.journal.run(
                state,
                state.creator_studio.as_ref(),
                req.method.is_read_only(),
                || {
                    if space_booking::matches(path) {
                        return space_booking::handle(req, ctx, state).map(Some);
                    }
                    if let Some(res) = studio_team_trash::handle(req, ctx, state)? {
                        return Ok(Some(res));
                    }
                    creator_studio::handle(req, ctx, db, &state.creator_studio)
                },
            )? {
                return Ok(Some(res));
            }
        }
        if let Some(res) = operation_policy::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if production_collaboration::matches_path(path) {
            if let Some(res) = production_collaboration::handle(
                state,
                &state.production_collaboration,
                &state.production_presence,
                req,
                ctx,
            )? {
                return Ok(Some(res));
            }
        }
        if let Some(res) = business_inquiry::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if admin_console::matches_path(path) {
            if let Some(res) = admin_console::handle(state, &state.admin_console, req, ctx)? {
                return Ok(Some(res));
            }
        }
        if let Some(res) = catalog_kmas_book::handle_merge_on_access(req, ctx, state)? {
            return Ok(Some(res));
        }
        if studio_scenario_node::matches_path(path) {
            if let Some(res) =
                studio_scenario_node::handle(state, &state.studio_scenario_node, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
        if studio_ai_extended::matches_standalone_path(path) {
            if let Some(res) = studio_ai_extended::handle(state, &state.studio_ai_ledger, req, ctx)?
            {
                return Ok(Some(res));
            }
        }
    }

    if crate::realtime::is_native_realtime_path(&req.normalized_lower_path, &state.config) {
        return Ok(Some(crate::realtime::handle_polling_request(
            &state.realtime_hub,
            req,
        )));
    }

    Ok(None)
}
