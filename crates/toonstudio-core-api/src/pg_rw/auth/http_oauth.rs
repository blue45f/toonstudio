#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 OAuth 2.0 / OIDC HTTP 라우트 어댑터.
//!
//! - 순수 프로토콜 헬퍼(`providers`, `jwks`, `state_cookies`)는 기존 모듈에서 재사용한다.
//! - 사용자 조회·생성·연결·세션 버전 관리는 모두 `pg_rw::auth::oauth`로 수행한다.

use std::net::IpAddr;

use serde_json::{json, Value};

use crate::aes_gcm::verify_session_token;
use crate::config::ServerConfig;
use crate::crypto::{constant_time_eq, unix_timestamp_ms};
use crate::http_types::{parse_query_map, percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::auth::oauth::{link_oauth_user, upsert_oauth_user, LinkOAuthOutcome, OAuthProfileInput, UpsertOAuthOutcome};
use crate::pg_rw::auth::rate_limit::{AuthRateLimitAction, AuthRateLimitSubjectKind};
use crate::pg_rw::PgRwPool;
use crate::routes::auth_extended_oauth::jwks::{verify_apple_id_token, verify_google_id_token, JwtVerifyError};
use crate::routes::auth_extended_oauth::providers::{
    build_authorize_url, exchange_authorization_code, fetch_oauth_profile,
    is_authorization_code_flow_configured, parse_apple_user_name, provider_mode,
    resolve_state_secret, NormalizedOAuthProfile, OAuthEnv, OAuthProvider, OAuthProviderMode,
};
use crate::routes::auth_extended_oauth::state_cookies::{
    clear_oauth_cookie, create_pkce_code_challenge, decrypt_apple_link_session,
    encrypt_apple_link_session, is_allowed_auth_request_origin, is_valid_pkce_verifier,
    issue_oauth_state, issue_pkce_verifier, oauth_link_session_cookie_name,
    oauth_pkce_cookie_name, oauth_state_cookie_name, read_oauth_state_context,
    resolve_cookie_session_jwt, resolve_oauth_web_base, set_oauth_cookie, OAuthStatePurpose,
    OAUTH_CODE_MAX_LENGTH, OAUTH_COOKIE_MAX_AGE_SECS,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::credentials::user_auth_block_message;
use super::http::{
    apply_session_cookie_raw, grant_welcome_milestone_best_effort, map_pg_rw_err, no_store_error,
    no_store_json, parse_json_object, pg_rw_pool, source_ip_string,
};

const LOCK_USER_STATUS_VERSION_SQL: &str = r#"SELECT COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4
FROM public."user" WHERE "id" = $1::text LIMIT 1"#;

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    client_ip: Option<IpAddr>,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if !path.starts_with("/api/auth/oauth/") {
        return Ok(None);
    }
    let env = OAuthEnv::from_process_env();
    let now_ms = unix_timestamp_ms();
    let ip = source_ip_string(client_ip);

    match (&req.method, path) {
        (HttpMethod::Post, "/api/auth/oauth/google/id-token") => {
            google_id_token(req, ctx, state, &ip, false, &env, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/google/link") => {
            google_id_token(req, ctx, state, &ip, true, &env, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/oauth/apple/callback") => {
            apple_callback(req, state, &env, now_ms).map(Some)
        }
        // PG17 OAuth/SSO 콜백은 HttpOnly 세션 쿠키를 직접 발급하고(`#session=1`) 프로세스 로컬
        // 핸드오프 토큰을 생성하지 않는다(NestJS `oauth.ts`의 `handoffStore`도 인메모리 전용이며
        // `issueHandoff` 호출부가 없음). 교환 요청은 기존 오류 계약을 유지한 채 항상 401 fail-closed.
        (HttpMethod::Post, "/api/auth/oauth/exchange") => Err(no_store_error(
            401,
            json!({ "error": "만료되었거나 잘못된 로그인 토큰이에요." }),
        )),
        _ => dispatch_dynamic(req, ctx, state, &ip, path, &env, now_ms),
    }
}

fn dispatch_dynamic(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    ip: &str,
    path: &str,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(rest) = path.strip_prefix("/api/auth/oauth/") else {
        return Ok(None);
    };
    let segs: Vec<&str> = rest.split('/').collect();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get, [provider, "start"]) => {
            oauth_start(provider, req, state, ip, None, env, now_ms).map(Some)
        }
        (HttpMethod::Get, [provider, "link", "start"]) => {
            let Some(principal) = &ctx.auth_user else {
                return Err(no_store_error(401, json!({ "error": "계정을 연결하려면 다시 로그인해 주세요." })));
            };
            oauth_start(provider, req, state, ip, Some(&principal.user_id), env, now_ms).map(Some)
        }
        (HttpMethod::Get, [provider, "callback"]) => Ok(Some(oauth_callback_core(
            provider,
            req.query_first("code"),
            req.query_first("state"),
            req.query_first("error"),
            None,
            req,
            state,
            env,
            now_ms,
        ))),
        (HttpMethod::Post, [provider, "demo"]) => oauth_demo(provider, state, ip, env, now_ms).map(Some),
        _ => Ok(None),
    }
}

fn is_active_user_at_version(pool: &PgRwPool, user_id: &str, session_version: u64) -> bool {
    let uid = user_id.to_string();
    let res = pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(LOCK_USER_STATUS_VERSION_SQL, &[&uid]).await.ok().flatten();
            let Some(r) = row else { return Ok(false); };
            let status: String = r.try_get(0).unwrap_or_default();
            let sv_raw: i32 = r.try_get(1).unwrap_or(1);
            let sv = super::credentials::normalize_session_version(sv_raw);
            Ok(user_auth_block_message(&status).is_none() && sv == session_version.max(1))
        })
    });
    matches!(res, Ok(true))
}

fn oauth_start(
    provider: &str,
    req: &HttpRequest,
    state: &CoreState,
    ip: &str,
    link_user_id: Option<&str>,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let config = &state.config;
    let Some(p) = OAuthProvider::parse(provider) else {
        return Err(no_store_error(400, json!({ "error": "지원하지 않는 제공자예요." })));
    };
    let web_base = resolve_oauth_web_base(req, config, env);
    let is_prod = config.is_production();

    if link_user_id.is_none() && provider_mode(p, env, config) == OAuthProviderMode::Demo {
        return Ok(HttpResponse::redirect(&format!("{web_base}/auth/callback#demo={}", p.as_str())));
    }
    if let Some(uid) = link_user_id {
        if let Some(err) = state
            .auth_rate_limiter
            .check_dual_at(
                AuthRateLimitAction::AccountLink,
                ip,
                Some((AuthRateLimitSubjectKind::Account, uid)),
                now_ms,
            )
            .into_pg_rw_error()
        {
            return Err(map_pg_rw_err(err));
        }
        let jwt = resolve_cookie_session_jwt(req, config);
        let verified = jwt
            .as_deref()
            .and_then(|t| verify_session_token(t, &config.auth_session_secret, now_ms))
            .filter(|pr| pr.user_id == uid && is_active_user_at_version(pool, &pr.user_id, pr.session_version));
        if verified.is_none() {
            return Err(no_store_error(401, json!({ "error": "계정을 연결하려면 다시 로그인해 주세요." })));
        }
    }
    if !is_authorization_code_flow_configured(p, env) {
        let msg = if link_user_id.is_some() {
            "이 제공자의 계정 연결이 아직 설정되지 않았어요."
        } else {
            "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요."
        };
        return Err(no_store_error(503, json!({ "error": msg })));
    }
    let state_secret = resolve_state_secret(env, config)
        .map_err(|_| no_store_error(503, json!({ "error": "OAuth 상태 서명 설정이 올바르지 않아요." })))?;
    let purpose = match link_user_id {
        Some(uid) => OAuthStatePurpose::Link { user_id: uid.to_string() },
        None => OAuthStatePurpose::Login,
    };
    let signed_state = issue_oauth_state(p, purpose, &state_secret, now_ms)?;
    let pkce_verifier = (p == OAuthProvider::Github).then(issue_pkce_verifier).transpose()?;
    let pkce_challenge = pkce_verifier.as_deref().map(create_pkce_code_challenge);
    let authorize_url = build_authorize_url(p, env, &signed_state, pkce_challenge.as_deref())
        .ok_or_else(|| no_store_error(503, json!({ "error": "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요." })))?;

    let apple_link_encrypted = if p == OAuthProvider::Apple && link_user_id.is_some() {
        let jwt = resolve_cookie_session_jwt(req, config)
            .ok_or_else(|| no_store_error(401, json!({ "error": "Apple 계정을 연결하려면 다시 로그인해 주세요." })))?;
        Some(
            encrypt_apple_link_session(&jwt, &config.auth_session_secret)
                .ok_or_else(|| no_store_error(503, json!({ "error": "Apple 연결 세션을 준비하지 못했어요." })))?,
        )
    } else {
        None
    };

    let mut res = HttpResponse::redirect(&authorize_url);
    if let Some(enc) = apple_link_encrypted {
        set_oauth_cookie(&mut res, &oauth_link_session_cookie_name(p, is_prod), &enc, p, OAUTH_COOKIE_MAX_AGE_SECS, is_prod);
    }
    set_oauth_cookie(&mut res, &oauth_state_cookie_name(p, is_prod), &signed_state, p, OAUTH_COOKIE_MAX_AGE_SECS, is_prod);
    if let Some(verifier) = pkce_verifier {
        set_oauth_cookie(&mut res, &oauth_pkce_cookie_name(p, is_prod), &verifier, p, OAUTH_COOKIE_MAX_AGE_SECS, is_prod);
    }
    Ok(res)
}

fn apple_callback(req: &HttpRequest, state: &CoreState, env: &OAuthEnv, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let is_form = req
        .single_header("content-type")
        .is_some_and(|ct| ct.to_ascii_lowercase().contains("application/x-www-form-urlencoded"));
    let (code, req_state, err_param, apple_user) = if is_form {
        let form = std::str::from_utf8(&req.body).map(parse_query_map).unwrap_or_default();
        (
            form.get("code").and_then(|v| v.first()).cloned(),
            form.get("state").and_then(|v| v.first()).cloned(),
            form.get("error").and_then(|v| v.first()).cloned(),
            form.get("user").and_then(|v| v.first()).map(|s| Value::String(s.clone())),
        )
    } else {
        let body = parse_json_object(req)?;
        (
            body.get("code").and_then(Value::as_str).map(str::to_string),
            body.get("state").and_then(Value::as_str).map(str::to_string),
            body.get("error").and_then(Value::as_str).map(str::to_string),
            body.get("user").cloned(),
        )
    };
    Ok(oauth_callback_core(
        "apple", code.as_deref(), req_state.as_deref(), err_param.as_deref(),
        apple_user.as_ref(), req, state, env, now_ms,
    ))
}

#[allow(clippy::too_many_arguments)]
fn oauth_callback_core(
    provider: &str,
    code: Option<&str>,
    param_state: Option<&str>,
    error_param: Option<&str>,
    apple_user: Option<&Value>,
    req: &HttpRequest,
    state: &CoreState,
    env: &OAuthEnv,
    now_ms: u64,
) -> HttpResponse {
    let config = &state.config;
    let web = resolve_oauth_web_base(req, config, env);
    let is_prod = config.is_production();
    let Some(p) = OAuthProvider::parse(provider) else {
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=unsupported"));
    };
    let Some(pool) = state.pg_rw.as_deref() else {
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=oauth_unavailable"));
    };
    let (state_cookie, pkce_cookie, link_cookie) = (
        oauth_state_cookie_name(p, is_prod),
        oauth_pkce_cookie_name(p, is_prod),
        oauth_link_session_cookie_name(p, is_prod),
    );
    let clear_flow_cookies = |res: &mut HttpResponse| {
        clear_oauth_cookie(res, &state_cookie, p, is_prod);
        if p == OAuthProvider::Apple { clear_oauth_cookie(res, &link_cookie, p, is_prod); }
        if p == OAuthProvider::Github { clear_oauth_cookie(res, &pkce_cookie, p, is_prod); }
    };
    let fail = |err_code: &str| {
        let mut res = HttpResponse::redirect(&format!("{web}/auth/callback#error={err_code}"));
        clear_flow_cookies(&mut res);
        res
    };

    if !is_authorization_code_flow_configured(p, env) { return fail("oauth_unavailable"); }
    let Ok(state_secret) = resolve_state_secret(env, config) else { return fail("oauth_unavailable"); };
    let raw_state = param_state.unwrap_or("");
    let state_ctx = read_oauth_state_context(p, raw_state, &state_secret, now_ms);
    let browser_bound = req.cookie_value(&state_cookie).as_deref()
        .is_some_and(|cv| constant_time_eq(raw_state.as_bytes(), cv.as_bytes()));
    if state_ctx.is_none() || !browser_bound {
        let repeated_login = matches!(state_ctx, Some(OAuthStatePurpose::Login))
            && error_param.is_none()
            && code.is_some_and(|c| !c.is_empty() && c.len() <= OAUTH_CODE_MAX_LENGTH);
        if repeated_login {
            let valid_existing = resolve_cookie_session_jwt(req, config)
                .and_then(|jwt| verify_session_token(&jwt, &config.auth_session_secret, now_ms))
                .is_some_and(|pr| is_active_user_at_version(pool, &pr.user_id, pr.session_version));
            if valid_existing {
                return HttpResponse::redirect(&format!("{web}/auth/callback#session=1"));
            }
        }
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=bad_state"));
    }

    let link_to_user_id = match state_ctx.expect("verified state_ctx") {
        OAuthStatePurpose::Login => None,
        OAuthStatePurpose::Link { user_id } => {
            let jwt = resolve_cookie_session_jwt(req, config).or_else(|| {
                (p == OAuthProvider::Apple)
                    .then(|| req.cookie_value(&link_cookie)).flatten()
                    .and_then(|c| decrypt_apple_link_session(&c, &config.auth_session_secret))
            });
            let ok = jwt.as_deref()
                .and_then(|t| verify_session_token(t, &config.auth_session_secret, now_ms))
                .filter(|pr| pr.user_id == user_id && is_active_user_at_version(pool, &pr.user_id, pr.session_version));
            if ok.is_none() { return fail("bad_state"); }
            Some(user_id)
        }
    };

    let browser_pkce = (p == OAuthProvider::Github).then(|| req.cookie_value(&pkce_cookie)).flatten();
    if p == OAuthProvider::Github && !is_valid_pkce_verifier(browser_pkce.as_deref()) { return fail("bad_state"); }
    if let Some(err_raw) = error_param {
        let safe_err = if (1..=80).contains(&err_raw.len())
            && err_raw.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            percent_encode_component(err_raw)
        } else {
            "provider_error".to_string()
        };
        return fail(&safe_err);
    }
    let Some(auth_code) = code.filter(|c| !c.is_empty() && c.len() <= OAUTH_CODE_MAX_LENGTH) else {
        return fail("no_code");
    };
    let outbound = state.outbound.as_ref();
    let Ok(tokens) = exchange_authorization_code(p, env, auth_code, raw_state, browser_pkce.as_deref(), outbound, now_ms) else {
        return fail("oauth_failed");
    };
    let profile = if p == OAuthProvider::Apple {
        let Some(id_tok) = tokens.get("id_token").and_then(Value::as_str) else { return fail("oauth_failed"); };
        let Some(client_id) = env.client_id(p) else { return fail("oauth_unavailable"); };
        let Ok(claims) = verify_apple_id_token(id_tok, raw_state, client_id, &state.auth_extended.oauth_jwks, outbound, now_ms) else {
            return fail("oauth_failed");
        };
        NormalizedOAuthProfile {
            provider_account_id: claims.sub, email: claims.email, email_verified: claims.email_verified,
            name: parse_apple_user_name(apple_user), image: None,
        }
    } else {
        let Some(access_token) = tokens.get("access_token").and_then(Value::as_str) else { return fail("oauth_failed"); };
        match fetch_oauth_profile(p, access_token, outbound) {
            Ok(prof) => prof,
            Err(_) => return fail("oauth_failed"),
        }
    };
    let input = OAuthProfileInput {
        provider: p.as_str().to_string(),
        provider_account_id: profile.provider_account_id,
        email: profile.email,
        email_verified: profile.email_verified,
        name: profile.name,
        image: profile.image,
    };

    if let Some(uid) = link_to_user_id.as_deref() {
        return match link_oauth_user(pool, uid, &input) {
            Ok(LinkOAuthOutcome::Linked { .. }) => {
                let mut res = HttpResponse::redirect(&format!("{web}/auth/callback#linked={}", p.as_str()));
                clear_flow_cookies(&mut res);
                res
            }
            Ok(LinkOAuthOutcome::IdentityAlreadyLinked) => fail("identity_already_linked"),
            Ok(LinkOAuthOutcome::ProviderAlreadyLinked) => fail("provider_already_linked"),
            Ok(LinkOAuthOutcome::UserUnavailable) | Err(crate::pg_rw::PgRwError::Forbidden(_)) => fail("account_blocked"),
            Err(_) => fail("oauth_failed"),
        };
    }
    match upsert_oauth_user(pool, &input) {
        Ok(UpsertOAuthOutcome::Authenticated { user_id, session_version, created_new, .. }) => {
            if created_new {
                grant_welcome_milestone_best_effort(pool, &user_id);
            }
            let mut res = HttpResponse::redirect(&format!("{web}/auth/callback#session=1"));
            clear_flow_cookies(&mut res);
            if apply_session_cookie_raw(&mut res, &user_id, session_version, config).is_err() {
                let mut err = HttpResponse::json(503, &json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
                err.set_static_header("Cache-Control", "private, no-store, max-age=0");
                clear_flow_cookies(&mut err);
                return err;
            }
            res
        }
        Ok(UpsertOAuthOutcome::AccountLinkRequired) => fail("account_link_required"),
        Err(crate::pg_rw::PgRwError::Forbidden(_)) => fail("account_blocked"),
        Err(_) => fail("oauth_failed"),
    }
}

fn google_id_token(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    ip: &str,
    link_only: bool,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let config = &state.config;
    if link_only && ctx.auth_user.is_none() {
        return Err(no_store_error(401, json!({ "error": "Google 계정을 연결하려면 다시 로그인해 주세요." })));
    }
    if !is_allowed_auth_request_origin(req, config) {
        let msg = if link_only { "허용되지 않은 사이트에서 보낸 계정 연결 요청이에요." } else { "허용되지 않은 사이트에서 보낸 로그인 요청이에요." };
        return Err(no_store_error(403, json!({ "error": msg })));
    }
    let (action, secondary) = if link_only {
        (AuthRateLimitAction::AccountLink, ctx.auth_user.as_ref().map(|u| (AuthRateLimitSubjectKind::Account, u.user_id.as_str())))
    } else {
        (AuthRateLimitAction::OauthGoogleIdtoken, None)
    };
    if let Some(err) = state
        .auth_rate_limiter
        .check_dual_at(action, ip, secondary, now_ms)
        .into_pg_rw_error()
    {
        return Err(map_pg_rw_err(err));
    }

    let body = parse_json_object(req)?;
    let id_token = body.get("idToken").or_else(|| body.get("credential")).and_then(Value::as_str).unwrap_or("").trim();
    let Some(client_id) = env.google_client_id.as_deref() else {
        let msg = if link_only { "Google 계정 연결이 아직 설정되지 않았어요." } else { "Google 로그인이 아직 설정되지 않았어요." };
        return Err(no_store_error(503, json!({ "error": msg })));
    };
    let claims = verify_google_id_token(id_token, client_id, &state.auth_extended.oauth_jwks, state.outbound.as_ref(), now_ms)
        .map_err(|err| match err {
            JwtVerifyError::Credential => no_store_error(401, json!({
                "error": if link_only { "Google 인증 정보가 만료되었거나 올바르지 않아요." } else { "Google 로그인 정보가 만료되었거나 올바르지 않아요. 다시 시도해 주세요." }
            })),
            JwtVerifyError::JwksUnavailable => no_store_error(503, json!({
                "error": "Google 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요."
            })),
        })?;
    let input = OAuthProfileInput {
        provider: "google".to_string(),
        provider_account_id: claims.sub,
        email: claims.email,
        email_verified: claims.email_verified,
        name: claims.name,
        image: claims.picture,
    };

    if link_only {
        let uid = ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).unwrap_or("");
        return match link_oauth_user(pool, uid, &input).map_err(map_pg_rw_err)? {
            LinkOAuthOutcome::Linked { .. } => Ok(no_store_json(200, &json!({ "ok": true, "provider": "google" }))),
            LinkOAuthOutcome::IdentityAlreadyLinked => Err(no_store_error(409, json!({
                "code": "IDENTITY_ALREADY_LINKED", "error": "이 Google 계정은 다른 회원에게 연결되어 있어요."
            }))),
            LinkOAuthOutcome::ProviderAlreadyLinked => Err(no_store_error(409, json!({
                "code": "PROVIDER_ALREADY_LINKED", "error": "이미 다른 Google 계정이 연결되어 있어요."
            }))),
            LinkOAuthOutcome::UserUnavailable => Err(no_store_error(401, json!({
                "error": "Google 계정을 연결하려면 다시 로그인해 주세요."
            }))),
        };
    }
    match upsert_oauth_user(pool, &input).map_err(map_pg_rw_err)? {
        UpsertOAuthOutcome::Authenticated { user_id, email, name, image, role, session_version, created_new } => {
            if created_new {
                grant_welcome_milestone_best_effort(pool, &user_id);
            }
            let mut res = no_store_json(200, &json!({
                "ok": true,
                "user": { "id": user_id, "name": name, "email": email, "image": image, "role": role },
            }));
            apply_session_cookie_raw(&mut res, &user_id, session_version, config)?;
            Ok(res)
        }
        UpsertOAuthOutcome::AccountLinkRequired => Err(no_store_error(409, json!({
            "code": "ACCOUNT_LINK_REQUIRED",
            "error": "이미 같은 이메일로 가입된 계정이 있어요. 기존 계정으로 로그인한 뒤 Google 계정을 연결해 주세요.",
        }))),
    }
}

fn oauth_demo(
    provider: &str,
    state: &CoreState,
    ip: &str,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let config = &state.config;
    let Some(p) = OAuthProvider::parse(provider) else {
        return Err(no_store_error(400, json!({ "error": "지원하지 않는 제공자예요." })));
    };
    match provider_mode(p, env, config) {
        OAuthProviderMode::Disabled => return Err(no_store_error(503, json!({ "error": "이 로그인 제공자의 설정이 완료되지 않았어요." }))),
        OAuthProviderMode::OAuth => return Err(no_store_error(409, json!({
            "code": "OAUTH_DEMO_CONFLICT", "error": "이 제공자는 실제 OAuth가 설정되어 데모를 쓸 수 없어요."
        }))),
        OAuthProviderMode::Demo => {}
    }
    if let Some(err) = state
        .auth_rate_limiter
        .check_dual_at(AuthRateLimitAction::OauthDemo, ip, None, now_ms)
        .into_pg_rw_error()
    {
        return Err(map_pg_rw_err(err));
    }
    let (demo_name, demo_email) = p.demo_identity();
    let input = OAuthProfileInput {
        provider: p.as_str().to_string(),
        provider_account_id: format!("demo-{}", p.as_str()),
        email: Some(demo_email.to_string()),
        email_verified: true,
        name: Some(demo_name.to_string()),
        image: None,
    };
    match upsert_oauth_user(pool, &input).map_err(map_pg_rw_err)? {
        UpsertOAuthOutcome::Authenticated { user_id, email, name, image, role, session_version, created_new } => {
            if created_new {
                grant_welcome_milestone_best_effort(pool, &user_id);
            }
            let mut res = no_store_json(200, &json!({
                "ok": true, "demo": true,
                "user": { "id": user_id, "name": name, "email": email, "image": image, "role": role },
            }));
            apply_session_cookie_raw(&mut res, &user_id, session_version, config)?;
            Ok(res)
        }
        UpsertOAuthOutcome::AccountLinkRequired => Err(no_store_error(409, json!({
            "code": "ACCOUNT_LINK_REQUIRED",
            "error": "이미 같은 이메일로 가입된 계정이 있어요. 기존 계정으로 로그인한 뒤 연결해 주세요.",
        }))),
    }
}

#[allow(dead_code)]
fn _keep_config_use(_: &ServerConfig) {}
