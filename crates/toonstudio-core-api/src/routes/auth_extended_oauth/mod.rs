#![forbid(unsafe_code)]
//! OAuth 2.0 / OIDC 8개 라우트 보안 강화 핸들러
//! (start · link/start · callback · apple/callback · google/id-token · google/link · exchange · demo).

pub(crate) mod jwks;
pub(crate) mod providers;
pub(crate) mod state_cookies;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_flows;

use std::collections::BTreeSet;

use serde_json::{json, Value};

use crate::aes_gcm::verify_session_token;
use crate::config::ServerConfig;
use crate::crypto::{constant_time_eq, format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{
    parse_query_map, percent_encode_component, HttpMethod, HttpRequest, HttpResponse,
};
use crate::outbound_http::OutboundHttpClient;
use crate::routes::auth_extended::{
    apply_session_cookie, parse_json_body, user_projection, AuthExtendedState,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

use jwks::{verify_apple_id_token, verify_google_id_token, JwtVerifyError};
use providers::{
    build_authorize_url, exchange_authorization_code, fetch_oauth_profile,
    is_authorization_code_flow_configured, parse_apple_user_name, provider_mode,
    resolve_state_secret, NormalizedOAuthProfile, OAuthEnv, OAuthProvider, OAuthProviderMode,
};
use state_cookies::{
    avatar_for, clear_oauth_cookie, create_pkce_code_challenge, decrypt_apple_link_session,
    encrypt_apple_link_session, is_allowed_auth_request_origin, is_valid_pkce_verifier,
    issue_oauth_state, issue_pkce_verifier, link_oauth_identity_strict,
    oauth_link_session_cookie_name, oauth_pkce_cookie_name, oauth_state_cookie_name,
    read_oauth_state_context, resolve_cookie_session_jwt, resolve_oauth_web_base, set_oauth_cookie,
    upsert_oauth_user_strict, user_auth_block, verify_active_principal, OAuthAccountError,
    OAuthStatePurpose, OAUTH_CODE_MAX_LENGTH, OAUTH_COOKIE_MAX_AGE_SECS,
};

fn run_auth_journal<R>(
    core: Option<&CoreState>,
    read_only: bool,
    op: impl FnOnce() -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    match core {
        Some(c) => c.journal.run(c, c.auth_extended.as_ref(), read_only, op),
        None => op(),
    }
}

/// 외부 HTTP 호출이 필요한 OAuth 4개 라우트를 `Journal::auth` 바깥에서 실행하고,
/// 내부 상태 읽기·변이 구간만 짧은 `Journal::auth` 임계 구역으로 보호한다.
pub fn handle_outbound_with_core(
    req: &HttpRequest,
    ctx: &RequestContext,
    core: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let env = OAuthEnv::from_process_env();
    let now_ms = unix_timestamp_ms();
    let (config, storage, state, outbound) = (
        &core.config,
        core.storage.as_ref(),
        core.auth_extended.as_ref(),
        core.outbound.as_ref(),
    );
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Post, "/api/auth/oauth/google/id-token") => oauth_google_id_token_with_env(
            req, ctx, config, storage, state, outbound, false, &env, now_ms, Some(core),
        )
        .map(Some),
        (HttpMethod::Post, "/api/auth/oauth/google/link") => oauth_google_id_token_with_env(
            req, ctx, config, storage, state, outbound, true, &env, now_ms, Some(core),
        )
        .map(Some),
        (HttpMethod::Post, "/api/auth/oauth/apple/callback") => oauth_apple_callback_with_env(
            req, config, storage, state, outbound, &env, now_ms, Some(core),
        )
        .map(Some),
        (HttpMethod::Get, path) => {
            let Some(provider) = path
                .strip_prefix("/api/auth/oauth/")
                .and_then(|rest| rest.strip_suffix("/callback"))
                .filter(|p| !p.is_empty() && !p.contains('/'))
            else {
                return Ok(None);
            };
            Ok(Some(oauth_callback_core(
                provider,
                req.query_first("code"),
                req.query_first("state"),
                req.query_first("error"),
                None,
                req,
                config,
                storage,
                state,
                outbound,
                &env,
                now_ms,
                Some(core),
            )))
        }
        _ => Ok(None),
    }
}

pub fn oauth_start(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    link_user_id: Option<&str>,
) -> Result<HttpResponse, ApiError> {
    let env = OAuthEnv::from_process_env();
    oauth_start_with_env(provider, req, config, storage, state, link_user_id, &env, unix_timestamp_ms())
}

#[allow(clippy::too_many_arguments)]
pub(super) fn oauth_start_with_env(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    link_user_id: Option<&str>,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let Some(p) = OAuthProvider::parse(provider) else {
        return Err(ApiError::bad_request("지원하지 않는 제공자예요."));
    };
    let web_base = resolve_oauth_web_base(req, config, env);
    let is_prod = config.is_production();

    if link_user_id.is_none() && provider_mode(p, env, config) == OAuthProviderMode::Demo {
        return Ok(HttpResponse::redirect(&format!("{web_base}/auth/callback#demo={}", p.as_str())));
    }
    if let Some(uid) = link_user_id {
        if !storage.check_rate_limit(&format!("account-link:{uid}"), 20, 600_000, now_ms) {
            return Err(ApiError::new(429, json!({ "error": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." })));
        }
        if storage.find_user_by_id(uid).filter(|u| user_auth_block(u, state).is_none()).is_none() {
            return Err(ApiError::unauthorized(None, "계정을 연결하려면 다시 로그인해 주세요."));
        }
    }
    if !is_authorization_code_flow_configured(p, env) {
        let msg = if link_user_id.is_some() {
            "이 제공자의 계정 연결이 아직 설정되지 않았어요."
        } else {
            "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요."
        };
        return Err(ApiError::new(503, json!({ "error": msg })));
    }

    let state_secret = resolve_state_secret(env, config)
        .map_err(|_| ApiError::new(503, json!({ "error": "OAuth 상태 서명 설정이 올바르지 않아요." })))?;
    let purpose = match link_user_id {
        Some(uid) => OAuthStatePurpose::Link { user_id: uid.to_string() },
        None => OAuthStatePurpose::Login,
    };
    let signed_state = issue_oauth_state(p, purpose, &state_secret, now_ms)?;
    let pkce_verifier = (p == OAuthProvider::Github).then(issue_pkce_verifier).transpose()?;
    let pkce_challenge = pkce_verifier.as_deref().map(create_pkce_code_challenge);
    let authorize_url = build_authorize_url(p, env, &signed_state, pkce_challenge.as_deref())
        .ok_or_else(|| ApiError::new(503, json!({ "error": "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요." })))?;

    let apple_link_encrypted = if p == OAuthProvider::Apple {
        if let Some(uid) = link_user_id {
            let jwt = resolve_cookie_session_jwt(req, config)
                .ok_or_else(|| ApiError::unauthorized(None, "Apple 계정을 연결하려면 다시 로그인해 주세요."))?;
            if verify_session_token(&jwt, &config.auth_session_secret, now_ms)
                .is_none_or(|pr| pr.user_id != uid)
            {
                return Err(ApiError::unauthorized(None, "Apple 계정을 연결하려면 다시 로그인해 주세요."));
            }
            Some(
                encrypt_apple_link_session(&jwt, &config.auth_session_secret)
                    .ok_or_else(|| ApiError::new(503, json!({ "error": "Apple 연결 세션을 준비하지 못했어요." })))?,
            )
        } else {
            None
        }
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

pub fn oauth_callback(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
) -> HttpResponse {
    let env = OAuthEnv::from_process_env();
    oauth_callback_core(
        provider, req.query_first("code"), req.query_first("state"), req.query_first("error"),
        None, req, config, storage, state, outbound, &env, unix_timestamp_ms(), None,
    )
}

pub fn oauth_apple_callback(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
) -> Result<HttpResponse, ApiError> {
    let env = OAuthEnv::from_process_env();
    oauth_apple_callback_with_env(req, config, storage, state, outbound, &env, unix_timestamp_ms(), None)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn oauth_apple_callback_with_env(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
    env: &OAuthEnv,
    now_ms: u64,
    core: Option<&CoreState>,
) -> Result<HttpResponse, ApiError> {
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
        let body = parse_json_body(req)?;
        (
            body.get("code").and_then(Value::as_str).map(str::to_string),
            body.get("state").and_then(Value::as_str).map(str::to_string),
            body.get("error").and_then(Value::as_str).map(str::to_string),
            body.get("user").cloned(),
        )
    };
    Ok(oauth_callback_core(
        "apple", code.as_deref(), req_state.as_deref(), err_param.as_deref(),
        apple_user.as_ref(), req, config, storage, state, outbound, env, now_ms, core,
    ))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn oauth_callback_core(
    provider: &str,
    code: Option<&str>,
    param_state: Option<&str>,
    error_param: Option<&str>,
    apple_user: Option<&Value>,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
    env: &OAuthEnv,
    now_ms: u64,
    core: Option<&CoreState>,
) -> HttpResponse {
    let web = resolve_oauth_web_base(req, config, env);
    let is_prod = config.is_production();
    let Some(p) = OAuthProvider::parse(provider) else {
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=unsupported"));
    };
    let state_cookie_name = oauth_state_cookie_name(p, is_prod);
    let pkce_cookie_name = oauth_pkce_cookie_name(p, is_prod);
    let link_cookie_name = oauth_link_session_cookie_name(p, is_prod);
    let browser_state = req.cookie_value(&state_cookie_name);
    let browser_pkce = (p == OAuthProvider::Github).then(|| req.cookie_value(&pkce_cookie_name)).flatten();

    if !is_authorization_code_flow_configured(p, env) {
        let mut res = HttpResponse::redirect(&format!("{web}/auth/callback#error=oauth_unavailable"));
        clear_oauth_cookie(&mut res, &state_cookie_name, p, is_prod);
        if p == OAuthProvider::Github {
            clear_oauth_cookie(&mut res, &pkce_cookie_name, p, is_prod);
        }
        return res;
    }
    let Ok(state_secret) = resolve_state_secret(env, config) else {
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=oauth_unavailable"));
    };

    let raw_state = param_state.unwrap_or("");
    let state_ctx = read_oauth_state_context(p, raw_state, &state_secret, now_ms);
    let browser_bound = browser_state
        .as_deref()
        .is_some_and(|cookie_val| constant_time_eq(raw_state.as_bytes(), cookie_val.as_bytes()));

    if state_ctx.is_none() || !browser_bound {
        let repeated_login = matches!(state_ctx, Some(OAuthStatePurpose::Login))
            && error_param.is_none()
            && code.is_some_and(|c| !c.is_empty() && c.len() <= OAUTH_CODE_MAX_LENGTH);
        if repeated_login {
            let valid_existing = resolve_cookie_session_jwt(req, config)
                .and_then(|jwt| verify_session_token(&jwt, &config.auth_session_secret, now_ms))
                .and_then(|pr| {
                    run_auth_journal(core, true, || Ok(verify_active_principal(&pr, storage, state)))
                        .ok()
                        .flatten()
                })
                .is_some();
            if valid_existing {
                return HttpResponse::redirect(&format!("{web}/auth/callback#session=1"));
            }
        }
        return HttpResponse::redirect(&format!("{web}/auth/callback#error=bad_state"));
    }

    let clear_flow_cookies = |res: &mut HttpResponse| {
        clear_oauth_cookie(res, &state_cookie_name, p, is_prod);
        if p == OAuthProvider::Apple {
            clear_oauth_cookie(res, &link_cookie_name, p, is_prod);
        }
        if p == OAuthProvider::Github {
            clear_oauth_cookie(res, &pkce_cookie_name, p, is_prod);
        }
    };
    let fail_redirect = |err_code: &str| {
        let mut res = HttpResponse::redirect(&format!("{web}/auth/callback#error={err_code}"));
        clear_flow_cookies(&mut res);
        res
    };

    let link_to_user_id = match state_ctx.expect("verified state_ctx") {
        OAuthStatePurpose::Login => None,
        OAuthStatePurpose::Link { user_id } => {
            let jwt = resolve_cookie_session_jwt(req, config).or_else(|| {
                (p == OAuthProvider::Apple)
                    .then(|| req.cookie_value(&link_cookie_name))
                    .flatten()
                    .and_then(|c| decrypt_apple_link_session(&c, &config.auth_session_secret))
            });
            let Some(pr) = jwt
                .as_deref()
                .and_then(|t| verify_session_token(t, &config.auth_session_secret, now_ms))
                .filter(|pr| pr.user_id == user_id)
            else {
                return fail_redirect("bad_state");
            };
            let Some(active_user) =
                run_auth_journal(core, true, || Ok(verify_active_principal(&pr, storage, state)))
                    .ok()
                    .flatten()
            else {
                return fail_redirect("bad_state");
            };
            Some(active_user.id)
        }
    };

    if p == OAuthProvider::Github && !is_valid_pkce_verifier(browser_pkce.as_deref()) {
        return fail_redirect("bad_state");
    }
    if let Some(err_raw) = error_param {
        let safe_err = if (1..=80).contains(&err_raw.len())
            && err_raw.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            percent_encode_component(err_raw)
        } else {
            "provider_error".to_string()
        };
        return fail_redirect(&safe_err);
    }
    let Some(auth_code) = code.filter(|c| !c.is_empty() && c.len() <= OAUTH_CODE_MAX_LENGTH) else {
        return fail_redirect("no_code");
    };

    let Ok(tokens) = exchange_authorization_code(p, env, auth_code, raw_state, browser_pkce.as_deref(), outbound, now_ms) else {
        return fail_redirect("oauth_failed");
    };

    let profile = if p == OAuthProvider::Apple {
        let Some(id_tok) = tokens.get("id_token").and_then(Value::as_str) else {
            return fail_redirect("oauth_failed");
        };
        let Some(client_id) = env.client_id(p) else {
            return fail_redirect("oauth_unavailable");
        };
        let Ok(claims) = verify_apple_id_token(id_tok, raw_state, client_id, &state.oauth_jwks, outbound, now_ms) else {
            return fail_redirect("oauth_failed");
        };
        NormalizedOAuthProfile {
            provider_account_id: claims.sub,
            email: claims.email,
            email_verified: claims.email_verified,
            name: parse_apple_user_name(apple_user),
            image: None,
        }
    } else {
        let Some(access_token) = tokens.get("access_token").and_then(Value::as_str) else {
            return fail_redirect("oauth_failed");
        };
        match fetch_oauth_profile(p, access_token, outbound) {
            Ok(prof) => prof,
            Err(_) => return fail_redirect("oauth_failed"),
        }
    };

    let result = match core {
        Some(c) => {
            let mut account_err = None;
            let jres = c.journal.run(c, c.auth_extended.as_ref(), false, || {
                let r = match link_to_user_id.as_deref() {
                    Some(uid) => link_oauth_identity_strict(p, &profile, uid, storage, state),
                    None => upsert_oauth_user_strict(p, &profile, storage, state),
                };
                match r {
                    Ok(user) => Ok(user),
                    Err(e) => {
                        account_err = Some(e);
                        Err(ApiError::new(500, json!({ "error": "oauth_account_error" })))
                    }
                }
            });
            match jres {
                Ok(user) => Ok(user),
                Err(_) => Err(account_err.unwrap_or(OAuthAccountError::Internal)),
            }
        }
        None => match link_to_user_id.as_deref() {
            Some(uid) => link_oauth_identity_strict(p, &profile, uid, storage, state),
            None => upsert_oauth_user_strict(p, &profile, storage, state),
        },
    };
    match result {
        Ok(user) => {
            let dest = if link_to_user_id.is_some() {
                format!("{web}/auth/callback#linked={}", p.as_str())
            } else {
                format!("{web}/auth/callback#session=1")
            };
            let mut res = HttpResponse::redirect(&dest);
            clear_flow_cookies(&mut res);
            if apply_session_cookie(&mut res, &user, config).is_err() {
                let mut err = HttpResponse::json(503, &json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
                err.set_static_header("Cache-Control", "private, no-store, max-age=0");
                clear_flow_cookies(&mut err);
                return err;
            }
            res
        }
        Err(OAuthAccountError::AccountLinkRequired) => fail_redirect("account_link_required"),
        Err(OAuthAccountError::AccountBlocked(_)) => fail_redirect("account_blocked"),
        Err(OAuthAccountError::IdentityAlreadyLinked) => fail_redirect("identity_already_linked"),
        Err(OAuthAccountError::ProviderAlreadyLinked) => fail_redirect("provider_already_linked"),
        Err(OAuthAccountError::Internal) => fail_redirect("oauth_failed"),
    }
}

pub fn oauth_google_id_token(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
    link_only: bool,
) -> Result<HttpResponse, ApiError> {
    let env = OAuthEnv::from_process_env();
    oauth_google_id_token_with_env(req, ctx, config, storage, state, outbound, link_only, &env, unix_timestamp_ms(), None)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn oauth_google_id_token_with_env(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    outbound: &dyn OutboundHttpClient,
    link_only: bool,
    env: &OAuthEnv,
    now_ms: u64,
    core: Option<&CoreState>,
) -> Result<HttpResponse, ApiError> {
    if link_only && ctx.auth_user.is_none() {
        return Err(ApiError::unauthorized(None, "Google 계정을 연결하려면 다시 로그인해 주세요."));
    }
    if !is_allowed_auth_request_origin(req, config) {
        let msg = if link_only {
            "허용되지 않은 사이트에서 보낸 계정 연결 요청이에요."
        } else {
            "허용되지 않은 사이트에서 보낸 로그인 요청이에요."
        };
        return Err(ApiError::forbidden(msg));
    }
    let rl_key = if link_only {
        format!("account-link:{}", ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).unwrap_or(""))
    } else {
        "oauth-google-idtoken".to_string()
    };
    if !storage.check_rate_limit(&rl_key, 30, 600_000, now_ms) {
        return Err(ApiError::new(429, json!({ "error": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." })));
    }
    let link_user_id = if link_only {
        let principal = ctx.auth_user.as_ref().ok_or_else(|| ApiError::unauthorized(None, "Google 계정을 연결하려면 다시 로그인해 주세요."))?;
        let active = run_auth_journal(core, true, || Ok(verify_active_principal(principal, storage, state)))?
            .ok_or_else(|| ApiError::unauthorized(None, "Google 계정을 연결하려면 다시 로그인해 주세요."))?;
        Some(active.id)
    } else {
        None
    };

    let body = parse_json_body(req)?;
    let id_token = body.get("idToken").or_else(|| body.get("credential")).and_then(Value::as_str).unwrap_or("").trim();
    let Some(client_id) = env.google_client_id.as_deref() else {
        let msg = if link_only { "Google 계정 연결이 아직 설정되지 않았어요." } else { "Google 로그인이 아직 설정되지 않았어요." };
        return Err(ApiError::new(503, json!({ "error": msg })));
    };

    let claims = verify_google_id_token(id_token, client_id, &state.oauth_jwks, outbound, now_ms).map_err(|err| match err {
        JwtVerifyError::Credential => {
            let msg = if link_only {
                "Google 인증 정보가 만료되었거나 올바르지 않아요."
            } else {
                "Google 로그인 정보가 만료되었거나 올바르지 않아요. 다시 시도해 주세요."
            };
            ApiError::unauthorized(None, msg)
        }
        JwtVerifyError::JwksUnavailable => ApiError::new(
            503,
            json!({ "error": "Google 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." }),
        ),
    })?;
    let profile = NormalizedOAuthProfile {
        provider_account_id: claims.sub,
        email: claims.email,
        email_verified: claims.email_verified,
        name: claims.name,
        image: claims.picture,
    };

    if let Some(uid) = link_user_id.as_deref() {
        run_auth_journal(core, false, || {
            link_oauth_identity_strict(OAuthProvider::Google, &profile, uid, storage, state).map_err(|err| match err {
                OAuthAccountError::AccountBlocked(msg) => ApiError::forbidden(msg),
                OAuthAccountError::IdentityAlreadyLinked => ApiError::conflict("IDENTITY_ALREADY_LINKED", "이 Google 계정은 다른 회원에게 연결되어 있어요.", None),
                OAuthAccountError::ProviderAlreadyLinked => ApiError::conflict("PROVIDER_ALREADY_LINKED", "이미 다른 Google 계정이 연결되어 있어요.", None),
                OAuthAccountError::AccountLinkRequired | OAuthAccountError::Internal => {
                    ApiError::new(503, json!({ "error": "Google 계정을 연결하지 못했어요. 잠시 후 다시 시도해 주세요." }))
                }
            })
        })?;
        let mut res = HttpResponse::json(200, &json!({ "ok": true, "provider": "google" }));
        res.set_header("Cache-Control", "no-store, max-age=0");
        return Ok(res);
    }

    let user = run_auth_journal(core, false, || {
        upsert_oauth_user_strict(OAuthProvider::Google, &profile, storage, state).map_err(|err| match err {
            OAuthAccountError::AccountBlocked(msg) => ApiError::forbidden(msg),
            OAuthAccountError::AccountLinkRequired => ApiError::conflict(
                "ACCOUNT_LINK_REQUIRED",
                "이미 같은 이메일로 가입된 계정이 있어요. 기존 계정으로 로그인한 뒤 Google 계정을 연결해 주세요.",
                None,
            ),
            OAuthAccountError::IdentityAlreadyLinked | OAuthAccountError::ProviderAlreadyLinked | OAuthAccountError::Internal => {
                ApiError::new(503, json!({ "error": "Google 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." }))
            }
        })
    })?;
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config)?;
    Ok(res)
}

pub fn oauth_exchange(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let body = serde_json::from_slice::<Value>(&req.body).unwrap_or(Value::Null);
    let token = body
        .get("token")
        .or_else(|| body.get("code"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if token.is_empty() {
        return Err(ApiError::unauthorized(None, "만료되었거나 잘못된 로그인 토큰이에요."));
    }
    let user = state.exchange_oauth_code(token, unix_timestamp_ms(), storage)?;
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config)?;
    Ok(res)
}

pub fn oauth_demo(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let env = OAuthEnv::from_process_env();
    oauth_demo_with_env(provider, req, config, storage, state, &env, unix_timestamp_ms())
}

pub(super) fn oauth_demo_with_env(
    provider: &str,
    _req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    env: &OAuthEnv,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let Some(p) = OAuthProvider::parse(provider) else {
        return Err(ApiError::bad_request("지원하지 않는 제공자예요."));
    };
    match provider_mode(p, env, config) {
        OAuthProviderMode::Disabled => {
            return Err(ApiError::new(503, json!({ "error": "이 로그인 제공자의 설정이 완료되지 않았어요." })));
        }
        OAuthProviderMode::OAuth => {
            return Err(ApiError::conflict("OAUTH_DEMO_CONFLICT", "이 제공자는 실제 OAuth가 설정되어 데모를 쓸 수 없어요.", None));
        }
        OAuthProviderMode::Demo => {}
    }
    if !storage.check_rate_limit(&format!("oauth-demo:{}", p.as_str()), 30, 600_000, now_ms) {
        return Err(ApiError::new(429, json!({ "error": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." })));
    }
    let (demo_name, demo_email) = p.demo_identity();
    let profile = NormalizedOAuthProfile {
        provider_account_id: format!("demo-{}", p.as_str()),
        email: Some(demo_email.to_string()),
        email_verified: true,
        name: Some(demo_name.to_string()),
        image: None,
    };
    let user = upsert_oauth_user_strict(p, &profile, storage, state).unwrap_or_else(|_| UserRecord {
        id: format!("demo-{}", p.as_str()),
        email: demo_email.to_string(),
        name: Some(demo_name.to_string()),
        image: None,
        avatar: avatar_for(demo_email).to_string(),
        role: "user".to_string(),
        password_hash: None,
        email_verified_at: Some(format_iso8601_utc(now_ms)),
        status: "active".to_string(),
        session_version: 1,
        linked_providers: BTreeSet::from([p.as_str().to_string()]),
        created_at: format_iso8601_utc(now_ms),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    });
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user), "demo": true }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config)?;
    Ok(res)
}
