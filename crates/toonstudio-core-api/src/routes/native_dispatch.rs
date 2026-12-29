#![forbid(unsafe_code)]
//! 네이티브 도메인 라우트 진입점, 업스트림 세션 검증 및 Strangler Fig 혼합 모드 한도 조정 모듈.

use super::{
    auth, auth_extended, auth_extended_oauth, auth_extended_sso, auth_scope, native_dispatch_table,
    shared_rate_limit, strangler_proxy, CoreState,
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

pub(super) fn resolve_live_auth_ctx<'a>(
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

pub(crate) fn collapsed_lower_path(path: &str) -> std::borrow::Cow<'_, str> {
    if !path.contains("//") {
        return std::borrow::Cow::Borrowed(path);
    }
    let mut out = String::with_capacity(path.len());
    for seg in path.split('/').filter(|s| !s.is_empty()) {
        out.push('/');
        out.push_str(seg);
    }
    if out.is_empty() {
        out.push('/');
    }
    std::borrow::Cow::Owned(out)
}

#[inline]
pub(super) fn matches_domain(path: &str, root: &str) -> bool {
    if !path.contains("//") {
        return path == root
            || path
                .strip_prefix(root)
                .is_some_and(|suffix| suffix.starts_with('/'));
    }
    if !path.starts_with('/') {
        return false;
    }
    let mut path_segs = path.split('/').filter(|s| !s.is_empty());
    let mut root_segs = root.split('/').filter(|s| !s.is_empty()).peekable();
    if root_segs.peek().is_none() {
        return path_segs.next().is_none();
    }
    root_segs.all(|seg| path_segs.next() == Some(seg))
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
        ) || auth_scope::is_org_sso(path))
}

pub(super) fn dispatch_auth_domain(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if is_sso_outbound_http_route(&req.method, path) {
        return auth_extended_sso::handle_with_core(req, ctx, state);
    }
    if is_oauth_outbound_http_route(&req.method, path) {
        return auth_extended_oauth::handle_outbound_with_core(req, ctx, state);
    }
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
                state.storage.as_ref(),
                &state.auth_extended,
                state.outbound.as_ref(),
            )
        })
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
    let client_ip = shared_rate_limit::resolve_rate_limit_client_ip_addr(req, peer, &state.config);

    let may_proxy_to_legacy = !standalone
        && strangler_proxy::identify_remaining_module_for_config(
            &req.normalized_lower_path,
            rust_db_auth,
            &state.config,
        )
        .is_some();
    if !may_proxy_to_legacy
        || native_dispatch_table::will_definitely_handle_natively_in_mixed_mode(
            req,
            state,
            rust_db_auth,
        )
    {
        if let Some(limited) =
            state
                .rate_limiter
                .check_authenticated_request_ip_now(req, auth_user_id, client_ip)
        {
            return Ok(limited);
        }
        if let Some(res) = native_dispatch_table::route_native_request(
            req,
            ctx,
            pg_auth_user,
            peer,
            client_ip,
            state,
            rust_db_auth,
        )? {
            return Ok(res);
        }
        return strangler_proxy::handle_with_mode(req, ctx, &state.config, rust_db_auth);
    }

    let prepared_bucket = if rust_db_auth {
        let prepared =
            state
                .rate_limiter
                .prepare_authenticated_bucket_ip(req, auth_user_id, client_ip);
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

    let finish_limit = |prepared: Option<(shared_rate_limit::RateLimitPolicy, [u8; 32])>| match prepared
    {
        Some((policy, key)) => state
            .rate_limiter
            .check_prepared(policy, key, crate::crypto::unix_timestamp_ms())
            .into_response(),
        None => state
            .rate_limiter
            .check_authenticated_request_ip_now(req, auth_user_id, client_ip),
    };

    match native_dispatch_table::route_native_request(
        req,
        ctx,
        pg_auth_user,
        peer,
        client_ip,
        state,
        rust_db_auth,
    ) {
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

#[cfg(test)]
#[path = "native_dispatch_tests.rs"]
mod tests;

#[cfg(test)]
mod domain_match_tests {
    use super::{collapsed_lower_path, matches_domain};
    use std::borrow::Cow;

    #[test]
    fn matches_domain_collapses_double_slashes_without_prefix_false_positives() {
        assert!(matches_domain("/api/me", "/api/me"));
        assert!(matches_domain("/api//me", "/api/me"));
        assert!(matches_domain("///api///me//profile", "/api/me"));
        assert!(matches_domain("/api//admin//workspaces/toonstudio/save", "/api/admin/workspaces/toonstudio"));
        assert!(matches_domain("/api/admin//membership/operations", "/api/admin/membership/operations"));
        assert!(!matches_domain("/api//me-other", "/api/me"));
        assert!(!matches_domain("/api//m", "/api/me"));
        assert!(!matches_domain("api//me", "/api/me"));
        assert!(matches_domain("//", "/"));
        assert!(!matches_domain("//foo", "/"));
        assert!(matches!(collapsed_lower_path("/api/me"), Cow::Borrowed("/api/me")));
        assert_eq!(collapsed_lower_path("///api//me//profile/").as_ref(), "/api/me/profile");
        assert_eq!(collapsed_lower_path("//").as_ref(), "/");
    }
}
