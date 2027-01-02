#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 인증 자격증명·계정 통합·연결 해제 웹훅 HTTP 어댑터.

use std::net::IpAddr;

use serde_json::{json, Value};

use crate::aes_gcm::aes128_cbc_decrypt_pkcs7;
use crate::crypto::{
    base64url_decode, constant_time_eq, hmac_sha256, md5, missing_password_policy_error,
    unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::auth::account_merge::{
    confirm_account_merge, issue_merge_code, preview_account_merge,
};
use crate::pg_rw::auth::credentials::{
    authenticate_password_login, confirm_password_reset, create_pending_signup_user,
    fetch_auth_providers_config, find_user_for_password_reset, find_user_for_verification_resend,
    revoke_user_sessions, unlink_oauth_account, verify_email_and_set_password, PasswordLoginOutcome,
    SignupUserOutcome, EMAIL_VERIFICATION_REQUIRED_MSG, INVALID_CREDENTIALS_MSG, SSO_REQUIRED_MSG,
};
use crate::pg_rw::auth::rate_limit::{AuthRateLimitAction, AuthRateLimitSubjectKind};
use crate::pg_rw::auth::tokens::{deliver_auth_challenge, AuthEmailConfig, AuthTokenPurpose};
use crate::pg_rw::auth::unlink_webhooks::unlink_provider_subject;
use crate::pg_rw::auth::normalize_email;
use crate::routes::auth_extended_oauth::providers::{
    is_authorization_code_flow_configured, provider_mode, OAuthEnv, OAuthProvider,
    OAuthProviderMode,
};
use crate::routes::auth_extended_oauth::state_cookies::is_allowed_auth_request_origin;
use crate::routes::oauth_unlink_webhooks::{
    env_exact, is_ascii_digits, kakao_scalar, naver_scalar, parse_webhook_body, webhook_error,
    KAKAO_PATH, KAKAO_REFERRER_TYPES, MAX_SAFE_INTEGER, NAVER_BLOCK_BYTES,
    NAVER_CLOCK_SKEW_SECONDS, NAVER_PATH,
};
use crate::routes::CoreState;
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};

use super::http::{
    apply_session_cookie_raw, grant_welcome_milestone_best_effort, map_pg_rw_err, no_store_error,
    no_store_json, parse_json_object, pg_rw_pool, source_ip_string,
};

const GENERIC_VERIFY_MSG: &str = "입력하신 이메일로 인증 안내를 보냈어요.";
const GENERIC_RESET_MSG: &str = "비밀번호 재설정 안내를 이메일로 보냈어요.";
const EMAIL_SERVICE_UNAVAILABLE_MSG: &str =
    "이메일 인증 서비스 설정이 완료되지 않았어요. 잠시 후 다시 시도해 주세요.";

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    client_ip: Option<IpAddr>,
    state: &CoreState,
    path: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let ip = source_ip_string(client_ip);
    let now_ms = unix_timestamp_ms();
    match (&req.method, path) {
        (HttpMethod::Get, "/api/auth/providers") => get_providers(state).map(Some),
        (HttpMethod::Get, "/api/auth/session") => get_session(ctx, state).map(Some),
        (HttpMethod::Get, "/api/auth/accounts") => get_accounts(ctx, state).map(Some),
        (HttpMethod::Post, "/api/auth/signup") => signup(req, state, &ip, now_ms).map(Some),
        (HttpMethod::Post, "/api/auth/email/verify") => {
            verify_email(req, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/email/verification/resend") => {
            resend_verification(req, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/password/reset/request") => {
            request_password_reset(req, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/password/reset/confirm") => {
            confirm_reset(req, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/login") => login(req, state, &ip, now_ms).map(Some),
        (HttpMethod::Post, "/api/auth/logout") => logout(ctx, state).map(Some),
        (HttpMethod::Delete, p) => match p.strip_prefix("/api/auth/accounts/") {
            Some(provider) => unlink_account(provider, ctx, state, &ip, now_ms).map(Some),
            None => Ok(None),
        },
        (HttpMethod::Post, "/api/auth/account-merge/code") => {
            merge_code(req, ctx, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/account-merge/preview") => {
            merge_preview(req, ctx, state, &ip, now_ms).map(Some)
        }
        (HttpMethod::Post, "/api/auth/account-merge/confirm") => {
            merge_confirm(req, ctx, state, &ip, now_ms).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn handle_webhook(
    req: &HttpRequest,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Post {
        return Ok(None);
    }
    match req.normalized_lower_path.trim_end_matches('/') {
        KAKAO_PATH => kakao_unlink(req, state).map(Some),
        NAVER_PATH => naver_unlink(req, state).map(Some),
        _ => Ok(None),
    }
}

fn check_limit(
    state: &CoreState,
    action: AuthRateLimitAction,
    ip: &str,
    secondary: Option<(AuthRateLimitSubjectKind, &str)>,
    now_ms: u64,
) -> Result<(), ApiError> {
    state
        .auth_rate_limiter
        .check_dual_at(action, ip, secondary, now_ms)
        .into_pg_rw_error()
        .map_or(Ok(()), |e| Err(map_pg_rw_err(e)))
}

fn require_email_config() -> Result<AuthEmailConfig, ApiError> {
    let cfg = AuthEmailConfig::from_env()
        .map_err(|_| no_store_error(503, json!({ "error": EMAIL_SERVICE_UNAVAILABLE_MSG })))?;
    cfg.ensure_resend_ready()
        .map_err(|_| no_store_error(503, json!({ "error": EMAIL_SERVICE_UNAVAILABLE_MSG })))?;
    Ok(cfg)
}

fn get_providers(state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let cfg = &state.config;
    let app_cfg = fetch_auth_providers_config(pool).map_err(map_pg_rw_err)?;
    let env = OAuthEnv::from_process_env();
    let mode = |p: OAuthProvider| provider_mode(p, &env, cfg);
    let redir = |p: OAuthProvider| is_authorization_code_flow_configured(p, &env);
    let (gm, am, hm, km, nm) = (
        mode(OAuthProvider::Google),
        mode(OAuthProvider::Apple),
        mode(OAuthProvider::Github),
        mode(OAuthProvider::Kakao),
        mode(OAuthProvider::Naver),
    );
    let mut google = json!({ "label": "Google", "mode": gm.as_str(), "redirectAvailable": redir(OAuthProvider::Google) });
    if gm == OAuthProviderMode::OAuth {
        if let Some(cid) = env.google_client_id.as_deref() {
            google["clientId"] = json!(cid);
        }
    } else {
        google["reason"] = json!("missing-client-id");
    }
    let mut apple = json!({ "label": "Apple", "mode": am.as_str(), "redirectAvailable": redir(OAuthProvider::Apple) });
    if am == OAuthProviderMode::Disabled { apple["reason"] = json!("missing-credentials"); }
    let mut github = json!({ "label": "GitHub", "mode": hm.as_str(), "redirectAvailable": redir(OAuthProvider::Github) });
    if hm == OAuthProviderMode::Disabled { github["reason"] = json!("missing-credentials"); }
    let mut payload = serde_json::Map::new();
    payload.insert("google".into(), google);
    payload.insert("apple".into(), apple);
    payload.insert("github".into(), github);
    if app_cfg.get("authKakao").and_then(Value::as_bool) == Some(true) || km == OAuthProviderMode::OAuth {
        payload.insert("kakao".into(), json!({ "label": "카카오", "mode": km.as_str(), "redirectAvailable": redir(OAuthProvider::Kakao) }));
    }
    if app_cfg.get("authNaver").and_then(Value::as_bool) == Some(true) || nm == OAuthProviderMode::OAuth {
        payload.insert("naver".into(), json!({ "label": "네이버", "mode": nm.as_str(), "redirectAvailable": redir(OAuthProvider::Naver) }));
    }
    payload.insert("providers".into(), json!([
        { "id": "google", "enabled": gm != OAuthProviderMode::Disabled, "mode": gm.as_str() },
        { "id": "apple", "enabled": am != OAuthProviderMode::Disabled, "mode": am.as_str() },
        { "id": "github", "enabled": hm != OAuthProviderMode::Disabled, "mode": hm.as_str() },
        { "id": "kakao", "enabled": km != OAuthProviderMode::Disabled, "mode": km.as_str() },
        { "id": "naver", "enabled": nm != OAuthProviderMode::Disabled, "mode": nm.as_str() },
    ]));
    payload.insert("email".into(), AuthEmailConfig::availability_from_env_fn(|k| std::env::var(k).ok()).to_json());
    Ok(no_store_json(200, &Value::Object(payload)))
}

fn get_session(ctx: &RequestContext, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let Some(principal) = &ctx.auth_user else {
        let mut res = no_store_json(200, &json!({ "authenticated": false, "user": Value::Null }));
        res.clear_cookie(session_cookie_name(&state.config), state.config.is_production());
        return Ok(res);
    };
    let uid = principal.user_id.clone();
    let expected_sv = principal.session_version.max(1);
    let user_opt = pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(
                    r#"SELECT "id"::text, "name"::text, "email"::text, "image"::text, "role"::text,
                              COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4
                       FROM public."user" WHERE "id" = $1::text LIMIT 1"#,
                    &[&uid],
                )
                .await
                .map_err(|e| super::map_pg_unavailable("auth.session", e))?;
            let Some(r) = row else { return Ok(None); };
            let status: String = r.try_get(5).unwrap_or_default();
            let sv = super::credentials::normalize_session_version(r.try_get::<_, i32>(6).unwrap_or(1));
            if super::credentials::user_auth_block_message(&status).is_some() || sv != expected_sv {
                return Ok(None);
            }
            Ok(Some(json!({
                "id": r.try_get::<_, String>(0).unwrap_or_default(),
                "name": r.try_get::<_, Option<String>>(1).ok().flatten(),
                "email": r.try_get::<_, Option<String>>(2).ok().flatten(),
                "image": r.try_get::<_, Option<String>>(3).ok().flatten(),
                "role": crate::pg_read_queries::normalize_user_role(r.try_get::<_, Option<String>>(4).ok().flatten().as_deref()),
            })))
        })
    }).map_err(map_pg_rw_err)?;
    match user_opt {
        Some(user) => Ok(no_store_json(200, &json!({ "authenticated": true, "user": user }))),
        None => {
            let mut res = no_store_json(200, &json!({ "authenticated": false, "user": Value::Null }));
            res.clear_cookie(session_cookie_name(&state.config), state.config.is_production());
            Ok(res)
        }
    }
}

fn get_accounts(ctx: &RequestContext, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let Some(principal) = &ctx.auth_user else {
        return Err(no_store_error(401, json!({ "error": "로그인이 필요해요." })));
    };
    let uid = principal.user_id.clone();
    let expected_sv = principal.session_version.max(1);
    let data = pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(
                    r#"SELECT ("passwordHash" IS NOT NULL AND "passwordHash" <> ''), ("emailVerified" IS NOT NULL),
                              COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4
                       FROM public."user" WHERE "id" = $1::text LIMIT 1"#,
                    &[&uid],
                )
                .await
                .map_err(|e| super::map_pg_unavailable("auth.accounts", e))?;
            let Some(r) = row else { return Ok(None); };
            let status: String = r.try_get(2).unwrap_or_default();
            let sv = super::credentials::normalize_session_version(r.try_get::<_, i32>(3).unwrap_or(1));
            if super::credentials::user_auth_block_message(&status).is_some() || sv != expected_sv {
                return Ok(None);
            }
            let has_pw: bool = r.try_get(0).unwrap_or(false);
            let email_verified: bool = r.try_get(1).unwrap_or(false);
            let rows = client
                .query(r#"SELECT DISTINCT "provider"::text FROM public."account" WHERE "userId" = $1::text ORDER BY "provider"::text"#, &[&uid])
                .await
                .map_err(|e| super::map_pg_unavailable("auth.accounts.providers", e))?;
            let mut providers = Vec::with_capacity(rows.len());
            for p_row in rows {
                if let Ok(p) = p_row.try_get::<_, String>(0) {
                    providers.push(p);
                }
            }
            let count = providers.len() + usize::from(has_pw);
            Ok(Some(json!({ "password": has_pw, "emailVerified": email_verified, "providers": providers, "loginMethodCount": count })))
        })
    }).map_err(map_pg_rw_err)?;
    match data {
        Some(body) => Ok(no_store_json(200, &body)),
        None => Err(no_store_error(401, json!({ "error": "다시 로그인해 주세요." }))),
    }
}

fn signup(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let email = normalize_email(body.get("email").and_then(Value::as_str).unwrap_or(""));
    check_limit(state, AuthRateLimitAction::Signup, ip, (!email.is_empty()).then_some((AuthRateLimitSubjectKind::Account, email.as_str())), now_ms)?;
    let email_cfg = require_email_config()?;
    let Some(password) = body.get("password").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
        return Err(no_store_error(400, json!({ "error": missing_password_policy_error() })));
    };
    let outcome = create_pending_signup_user(
        pool,
        &email,
        password,
        body.get("name").and_then(Value::as_str),
        body.get("avatar").and_then(Value::as_str),
        body.get("image").and_then(Value::as_str),
    ).map_err(map_pg_rw_err)?;
    match outcome {
        SignupUserOutcome::Created { user_id, email }
        | SignupUserOutcome::ExistingPendingVerification { user_id, email } => {
            deliver_auth_challenge(pool, &email_cfg, state.outbound.as_ref(), AuthTokenPurpose::VerifyEmail, &user_id, &email)
                .map_err(map_pg_rw_err)?;
        }
        SignupUserOutcome::Conflict => {}
    }
    Ok(no_store_json(201, &json!({
        "ok": true, "verificationRequired": true, "message": "가입 확인 메일을 확인해 주세요.", "user": Value::Null,
    })))
}

fn verify_email(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let raw_token = body.get("token").and_then(Value::as_str).unwrap_or("").trim();
    check_limit(state, AuthRateLimitAction::EmailVerify, ip, (!raw_token.is_empty()).then_some((AuthRateLimitSubjectKind::Token, raw_token)), now_ms)?;
    let Some(password) = body.get("password").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
        return Err(no_store_error(400, json!({ "error": missing_password_policy_error() })));
    };
    let Some(verified) = verify_email_and_set_password(pool, raw_token, password).map_err(map_pg_rw_err)? else {
        return Err(no_store_error(400, json!({ "error": "만료되었거나 이미 사용된 인증 링크예요." })));
    };
    grant_welcome_milestone_best_effort(pool, &verified.user_id);
    Ok(no_store_json(200, &crate::http_types::json_ok()))
}

fn resend_verification(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let email = normalize_email(body.get("email").and_then(Value::as_str).unwrap_or(""));
    check_limit(state, AuthRateLimitAction::EmailVerificationResend, ip, (!email.is_empty()).then_some((AuthRateLimitSubjectKind::Account, email.as_str())), now_ms)?;
    let email_cfg = require_email_config()?;
    if let Some(target) = find_user_for_verification_resend(pool, &email).map_err(map_pg_rw_err)? {
        deliver_auth_challenge(pool, &email_cfg, state.outbound.as_ref(), AuthTokenPurpose::VerifyEmail, &target.user_id, &target.email)
            .map_err(map_pg_rw_err)?;
    }
    Ok(no_store_json(200, &json!({ "ok": true, "message": GENERIC_VERIFY_MSG })))
}

fn request_password_reset(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let email = normalize_email(body.get("email").and_then(Value::as_str).unwrap_or(""));
    check_limit(state, AuthRateLimitAction::PasswordResetRequest, ip, (!email.is_empty()).then_some((AuthRateLimitSubjectKind::Account, email.as_str())), now_ms)?;
    let email_cfg = require_email_config()?;
    if let Some(target) = find_user_for_password_reset(pool, &email).map_err(map_pg_rw_err)? {
        deliver_auth_challenge(pool, &email_cfg, state.outbound.as_ref(), AuthTokenPurpose::ResetPassword, &target.user_id, &target.email)
            .map_err(map_pg_rw_err)?;
    }
    Ok(no_store_json(200, &json!({ "ok": true, "message": GENERIC_RESET_MSG })))
}

fn confirm_reset(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let raw_token = body.get("token").and_then(Value::as_str).unwrap_or("").trim();
    check_limit(state, AuthRateLimitAction::PasswordResetConfirm, ip, (!raw_token.is_empty()).then_some((AuthRateLimitSubjectKind::Token, raw_token)), now_ms)?;
    let Some(password) = body.get("password").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
        return Err(no_store_error(400, json!({ "error": missing_password_policy_error() })));
    };
    if confirm_password_reset(pool, raw_token, password).map_err(map_pg_rw_err)?.is_none() {
        return Err(no_store_error(400, json!({ "error": "만료되었거나 이미 사용된 비밀번호 재설정 링크예요." })));
    }
    let mut res = no_store_json(200, &crate::http_types::json_ok());
    res.clear_cookie(session_cookie_name(&state.config), state.config.is_production());
    Ok(res)
}

fn login(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let body = parse_json_object(req)?;
    let email = normalize_email(body.get("email").and_then(Value::as_str).unwrap_or(""));
    check_limit(state, AuthRateLimitAction::Login, ip, (!email.is_empty()).then_some((AuthRateLimitSubjectKind::Account, email.as_str())), now_ms)?;
    let Some(password) = body.get("password").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
        return Err(no_store_error(400, json!({ "error": INVALID_CREDENTIALS_MSG })));
    };
    match authenticate_password_login(pool, &email, password).map_err(map_pg_rw_err)? {
        PasswordLoginOutcome::Authenticated { user, .. } => {
            let mut res = no_store_json(200, &json!({ "ok": true, "user": user.to_response_json() }));
            apply_session_cookie_raw(&mut res, &user.id, user.session_version, &state.config)?;
            Ok(res)
        }
        PasswordLoginOutcome::InvalidInput => Err(no_store_error(400, json!({ "error": INVALID_CREDENTIALS_MSG }))),
        PasswordLoginOutcome::InvalidCredentials => Err(no_store_error(401, json!({ "error": INVALID_CREDENTIALS_MSG }))),
        PasswordLoginOutcome::Blocked { message } => Err(no_store_error(403, json!({ "error": message }))),
        PasswordLoginOutcome::EmailVerificationRequired => Err(no_store_error(403, json!({ "code": "EMAIL_VERIFICATION_REQUIRED", "error": EMAIL_VERIFICATION_REQUIRED_MSG }))),
        PasswordLoginOutcome::SsoRequired => Err(no_store_error(403, json!({ "code": "SSO_REQUIRED", "error": SSO_REQUIRED_MSG }))),
    }
}

fn logout(ctx: &RequestContext, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    if let Some(principal) = &ctx.auth_user {
        revoke_user_sessions(pool, &principal.user_id).map_err(map_pg_rw_err)?;
    }
    let mut res = no_store_json(200, &crate::http_types::json_ok());
    res.clear_cookie(session_cookie_name(&state.config), state.config.is_production());
    Ok(res)
}

fn unlink_account(provider: &str, ctx: &RequestContext, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let Some(principal) = &ctx.auth_user else {
        return Err(no_store_error(401, json!({ "error": "로그인이 필요해요." })));
    };
    check_limit(state, AuthRateLimitAction::AccountUnlink, ip, Some((AuthRateLimitSubjectKind::Account, &principal.user_id)), now_ms)?;
    let res_data = unlink_oauth_account(pool, &principal.user_id, provider).map_err(map_pg_rw_err)?;
    let mut res = no_store_json(200, &json!({ "ok": true, "provider": provider, "reauthenticationRequired": res_data.changed }));
    if res_data.changed {
        res.clear_cookie(session_cookie_name(&state.config), state.config.is_production());
    }
    Ok(res)
}

fn require_merge_actor<'a>(req: &HttpRequest, ctx: &'a RequestContext, state: &CoreState, ip: &str, now_ms: u64) -> Result<&'a str, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(no_store_error(401, json!({ "error": "로그인이 필요해요." })));
    };
    if !is_allowed_auth_request_origin(req, &state.config) {
        return Err(no_store_error(403, json!({ "error": "허용되지 않은 사이트에서 보낸 계정 통합 요청이에요." })));
    }
    check_limit(state, AuthRateLimitAction::AccountMerge, ip, Some((AuthRateLimitSubjectKind::Account, &principal.user_id)), now_ms)?;
    Ok(&principal.user_id)
}

fn merge_code(req: &HttpRequest, ctx: &RequestContext, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let uid = require_merge_actor(req, ctx, state, ip, now_ms)?;
    let issued = issue_merge_code(pool, uid).map_err(map_pg_rw_err)?;
    Ok(no_store_json(200, &json!({ "ok": true, "code": issued.code, "token": issued.code, "expiresAt": issued.expires_at })))
}

fn merge_preview(req: &HttpRequest, ctx: &RequestContext, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let uid = require_merge_actor(req, ctx, state, ip, now_ms)?;
    let body = parse_json_object(req)?;
    let raw_code = body.get("token").or_else(|| body.get("code")).and_then(Value::as_str).unwrap_or("").trim();
    let preview = preview_account_merge(pool, uid, raw_code).map_err(map_pg_rw_err)?;
    let mut payload = preview.summary;
    if let Some(obj) = payload.as_object_mut() { obj.insert("ok".into(), Value::Bool(true)); }
    Ok(no_store_json(200, &payload))
}

fn merge_confirm(req: &HttpRequest, ctx: &RequestContext, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let uid = require_merge_actor(req, ctx, state, ip, now_ms)?;
    let body = parse_json_object(req)?;
    let raw_code = body.get("token").or_else(|| body.get("code")).and_then(Value::as_str).unwrap_or("").trim();
    let pref = body.get("profilePreference").and_then(Value::as_str).unwrap_or("target");
    let merged = confirm_account_merge(pool, uid, raw_code, pref).map_err(map_pg_rw_err)?;
    let mut payload = merged.summary;
    if let Some(obj) = payload.as_object_mut() { obj.insert("ok".into(), Value::Bool(true)); }
    let mut res = no_store_json(200, &payload);
    apply_session_cookie_raw(&mut res, &merged.target_user_id, merged.target_session_version, &state.config)?;
    Ok(res)
}

fn kakao_unlink(req: &HttpRequest, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let admin_key = env_exact(&["KAKAO_ADMIN_KEY"]).ok_or_else(|| webhook_error(503, "Kakao unlink webhook is not configured."))?;
    let expected_app_id = env_exact(&["KAKAO_APP_ID"]).ok_or_else(|| webhook_error(503, "Kakao unlink webhook is not configured."))?;
    let expected_auth = format!("KakaoAK {admin_key}");
    let provided_auth = req.single_header("authorization").map(str::trim).unwrap_or("");
    if !constant_time_eq(provided_auth.as_bytes(), expected_auth.as_bytes()) {
        return Err(webhook_error(401, "Invalid Kakao webhook authority."));
    }
    let body = parse_webhook_body(req).ok_or_else(|| webhook_error(400, "Invalid Kakao unlink webhook payload."))?;
    let app_id = kakao_scalar(&body, "app_id").unwrap_or_default();
    if !is_ascii_digits(&app_id, 1, 20) || !constant_time_eq(app_id.as_bytes(), expected_app_id.as_bytes()) {
        return Err(webhook_error(401, "Invalid Kakao webhook authority."));
    }
    let user_id = kakao_scalar(&body, "user_id").unwrap_or_default();
    let referrer_type = kakao_scalar(&body, "referrer_type").unwrap_or_default();
    if !is_ascii_digits(&user_id, 1, 32) || !KAKAO_REFERRER_TYPES.contains(&referrer_type.as_str()) {
        return Err(webhook_error(400, "Invalid Kakao unlink webhook payload."));
    }
    let _ = unlink_provider_subject(pool, "kakao", &user_id, &format!("kakao:{referrer_type}"));
    Ok(no_store_json(200, &crate::http_types::json_ok()))
}

fn naver_unlink(req: &HttpRequest, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let expected_client_id = env_exact(&["NAVER_OAUTH_CLIENT_ID", "NAVER_CLIENT_ID"]).ok_or_else(|| webhook_error(503, "Naver unlink webhook is not configured."))?;
    let client_secret = env_exact(&["NAVER_OAUTH_CLIENT_SECRET", "NAVER_CLIENT_SECRET"]).ok_or_else(|| webhook_error(503, "Naver unlink webhook is not configured."))?;
    let body = parse_webhook_body(req).ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let (Some(client_id), Some(encrypt_unique_id), Some(timestamp_text), Some(signature)) = (
        naver_scalar(&body, "clientId", 512),
        naver_scalar(&body, "encryptUniqueId", 4_096),
        naver_scalar(&body, "timestamp", 20),
        naver_scalar(&body, "signature", 512),
    ) else { return Err(webhook_error(400, "Invalid Naver unlink webhook payload.")); };
    if !constant_time_eq(client_id.as_bytes(), expected_client_id.as_bytes()) {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }
    if !is_ascii_digits(&timestamp_text, 1, 20) {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }
    let now_seconds = unix_timestamp_ms() / 1_000;
    let Ok(timestamp) = timestamp_text.parse::<u64>() else {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    };
    if timestamp > MAX_SAFE_INTEGER || now_seconds.abs_diff(timestamp) > NAVER_CLOCK_SKEW_SECONDS {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }
    let key = md5(client_secret.as_bytes());
    let base = format!("clientId={client_id}&encryptUniqueId={encrypt_unique_id}&timestamp={timestamp_text}");
    let expected_sig = crate::crypto::base64url_encode(&hmac_sha256(&key, base.as_bytes()));
    if !constant_time_eq(signature.as_bytes(), expected_sig.as_bytes()) {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }
    let encrypted = base64url_decode(&encrypt_unique_id).ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    if encrypted.len() < NAVER_BLOCK_BYTES * 2 || !(encrypted.len() - NAVER_BLOCK_BYTES).is_multiple_of(NAVER_BLOCK_BYTES) {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }
    let iv: [u8; 16] = encrypted[..NAVER_BLOCK_BYTES].try_into().map_err(|_| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let plain = aes128_cbc_decrypt_pkcs7(&key, &iv, &encrypted[NAVER_BLOCK_BYTES..])
        .ok_or_else(|| webhook_error(403, "Invalid Naver unlink webhook authority."))?;
    let user_id = String::from_utf8(plain).map_err(|_| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    if user_id.is_empty() || user_id != user_id.trim() || user_id.encode_utf16().count() > 512 || user_id.chars().any(|c| (c as u32) <= 0x1f || (c as u32) == 0x7f) {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }
    unlink_provider_subject(pool, "naver", &user_id, "naver:unlink").map_err(|_| webhook_error(500, "Naver unlink cleanup failed."))?;
    let mut res = HttpResponse::empty(204);
    res.set_header("Cache-Control", "no-store");
    Ok(res)
}
