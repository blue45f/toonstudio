//! `auth` 모듈 핸들러 (`/api/auth/{providers,session,signup,login,logout,accounts,email/verify}`).

use serde_json::{json, Value};
use std::collections::BTreeSet;

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::config::ServerConfig;
use crate::crypto::{
    format_iso8601_utc, hash_password, is_password_verification_bounded,
    missing_password_policy_error, password_policy_error, random_uuid_v4, sha256_hex,
    unix_timestamp_ms, verify_password,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_read::PgReadPool;
use crate::pg_read_queries::{fetch_linked_accounts, PgAuthUser};
use crate::security_middleware::{
    database_unavailable_503, session_cookie_name, ApiError, RequestContext,
};
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

pub fn handle_pg_read(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    pg: &PgReadPool,
    pg_auth_user: Option<&PgAuthUser>,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Get, "/api/auth/session") => Ok(Some(get_session_pg(config, pg_auth_user))),
        (HttpMethod::Get, "/api/auth/accounts") => get_accounts_pg(ctx, pg).map(Some),
        _ => Ok(None),
    }
}

fn get_session_pg(config: &ServerConfig, pg_auth_user: Option<&PgAuthUser>) -> HttpResponse {
    let mut res = match pg_auth_user {
        Some(user) => HttpResponse::json(
            200,
            &json!({ "authenticated": true, "user": user.to_json_profile() }),
        ),
        None => {
            let mut r =
                HttpResponse::json(200, &json!({ "authenticated": false, "user": Value::Null }));
            r.clear_cookie(session_cookie_name(config), config.is_production());
            r
        }
    };
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    res
}

fn get_accounts_pg(ctx: &RequestContext, pg: &PgReadPool) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let acct_opt = fetch_linked_accounts(pg, &principal.user_id)
        .map_err(|_| database_unavailable_503("auth.accounts"))?;
    let Some(acct) = acct_opt else {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    };
    if !acct.active {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    }
    let method_count = acct.providers.len() + usize::from(acct.password);
    let mut res = HttpResponse::json(
        200,
        &json!({
            "password": acct.password,
            "emailVerified": acct.email_verified,
            "providers": acct.providers,
            "loginMethodCount": method_count,
        }),
    );
    res.set_header("Cache-Control", "no-store, max-age=0");
    Ok(res)
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_ext(req, ctx, config, storage, None)
}

pub fn handle_with_ext(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_inner(req, ctx, config, storage, ext, None)
}

pub fn handle_with_core(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &crate::routes::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_inner(
        req,
        ctx,
        &state.config,
        state.storage.as_ref(),
        Some(&state.auth_extended),
        Some(state),
    )
}

fn handle_inner(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
    core: Option<&crate::routes::CoreState>,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Get, "/api/auth/providers") => Ok(Some(get_providers(config, storage))),
        (HttpMethod::Get, "/api/auth/session") => Ok(Some(get_session(ctx, config, storage, ext))),
        (HttpMethod::Post, "/api/auth/signup") => signup(req, config, storage).map(Some),
        (HttpMethod::Post, "/api/auth/email/verify") => verify_email(req, storage).map(Some),
        (HttpMethod::Post, "/api/auth/login") => login(req, config, storage, ext, core).map(Some),
        (HttpMethod::Post, "/api/auth/logout") => logout(ctx, config, storage).map(Some),
        (HttpMethod::Get, "/api/auth/accounts") => get_accounts(ctx, storage, ext).map(Some),
        (HttpMethod::Delete, path) if path.starts_with("/api/auth/accounts/") => {
            let provider = path.trim_start_matches("/api/auth/accounts/");
            unlink_account(provider, ctx, config, storage, ext).map(Some)
        }
        _ => Ok(None),
    }
}
fn is_valid_signup_email(email: &str) -> bool {
    if email.is_empty() || email.len() > 254 || email.chars().any(char::is_whitespace) {
        return false;
    }
    let Some(at) = email.find('@') else {
        return false;
    };
    if at < 1 || email.rfind('@') != Some(at) {
        return false;
    }
    let domain = &email[at + 1..];
    let Some(dot) = domain.rfind('.') else {
        return false;
    };
    dot > 0 && dot < domain.len() - 1
}

fn normalize_role(role: &str) -> &'static str {
    match role {
        "admin" => "admin",
        "operator" => "operator",
        "creator" => "creator",
        _ => "user",
    }
}

fn user_projection(user: &UserRecord) -> Value {
    json!({
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "image": user.image,
        "role": normalize_role(&user.role),
    })
}

fn apply_session_cookie(res: &mut HttpResponse, user: &UserRecord, config: &ServerConfig) {
    let now = unix_timestamp_ms();
    let jwt = sign_session_jwt(
        &user.id,
        user.session_version,
        &config.auth_session_secret,
        now,
    );
    let wrapped = encrypt_session_cookie_token(&jwt, &config.auth_session_secret).unwrap_or(jwt);
    res.set_cookie(
        session_cookie_name(config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        config.is_production(),
    );
}
fn non_empty_env(key: &str) -> Option<String> {
    std::env::var(key).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn get_providers(config: &ServerConfig, storage: &dyn CoreStorage) -> HttpResponse {
    let env = crate::routes::auth_extended_oauth::providers::OAuthEnv::from_process_env();
    get_providers_with_env(config, storage, &env)
}

pub(crate) fn get_providers_with_env(
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    env: &crate::routes::auth_extended_oauth::providers::OAuthEnv,
) -> HttpResponse {
    use crate::routes::auth_extended_oauth::providers::{
        is_authorization_code_flow_configured, provider_mode, OAuthProvider, OAuthProviderMode,
    };
    let app_cfg = storage.get_app_config();
    let (google_mode, apple_mode, github_mode, kakao_mode, naver_mode) = (
        provider_mode(OAuthProvider::Google, env, config),
        provider_mode(OAuthProvider::Apple, env, config),
        provider_mode(OAuthProvider::Github, env, config),
        provider_mode(OAuthProvider::Kakao, env, config),
        provider_mode(OAuthProvider::Naver, env, config),
    );
    let (google_redirect, apple_ok, github_ok, kakao_oauth, naver_oauth) = (
        is_authorization_code_flow_configured(OAuthProvider::Google, env),
        is_authorization_code_flow_configured(OAuthProvider::Apple, env),
        is_authorization_code_flow_configured(OAuthProvider::Github, env),
        is_authorization_code_flow_configured(OAuthProvider::Kakao, env),
        is_authorization_code_flow_configured(OAuthProvider::Naver, env),
    );
    let resend_ok = non_empty_env("AUTH_EMAIL_PROVIDER").as_deref() != Some("disabled")
        && non_empty_env("RESEND_API_KEY").is_some()
        && non_empty_env("AUTH_EMAIL_FROM").is_some();
    let email_avail = if resend_ok {
        json!({ "available": true, "reason": "resend" })
    } else if config.allow_local_auto_verify_signup {
        json!({ "available": true, "reason": "local-auto-verify" })
    } else {
        json!({ "available": false, "reason": "disabled" })
    };

    let mut google_obj = json!({ "label": "Google", "mode": google_mode.as_str(), "redirectAvailable": google_redirect });
    if google_mode == OAuthProviderMode::OAuth {
        if let Some(cid) = env.google_client_id.as_deref() {
            google_obj["clientId"] = json!(cid);
        }
    } else {
        google_obj["reason"] = json!("missing-client-id");
    }
    let mut apple_obj = json!({ "label": "Apple", "mode": apple_mode.as_str(), "redirectAvailable": apple_ok });
    if apple_mode == OAuthProviderMode::Disabled {
        apple_obj["reason"] = json!("missing-credentials");
    }
    let mut github_obj = json!({ "label": "GitHub", "mode": github_mode.as_str(), "redirectAvailable": github_ok });
    if github_mode == OAuthProviderMode::Disabled {
        github_obj["reason"] = json!("missing-credentials");
    }

    let mut payload = serde_json::Map::new();
    payload.insert("google".into(), google_obj);
    payload.insert("apple".into(), apple_obj);
    payload.insert("github".into(), github_obj);
    if app_cfg.auth_kakao || kakao_mode == OAuthProviderMode::OAuth {
        payload.insert("kakao".into(), json!({ "label": "카카오", "mode": kakao_mode.as_str(), "redirectAvailable": kakao_oauth }));
    }
    if app_cfg.auth_naver || naver_mode == OAuthProviderMode::OAuth {
        payload.insert("naver".into(), json!({ "label": "네이버", "mode": naver_mode.as_str(), "redirectAvailable": naver_oauth }));
    }
    payload.insert("providers".into(), json!([
        { "id": "google", "enabled": google_mode != OAuthProviderMode::Disabled, "mode": google_mode.as_str() },
        { "id": "apple", "enabled": apple_mode != OAuthProviderMode::Disabled, "mode": apple_mode.as_str() },
        { "id": "github", "enabled": github_mode != OAuthProviderMode::Disabled, "mode": github_mode.as_str() },
        { "id": "kakao", "enabled": kakao_mode != OAuthProviderMode::Disabled, "mode": kakao_mode.as_str() },
        { "id": "naver", "enabled": naver_mode != OAuthProviderMode::Disabled, "mode": naver_mode.as_str() },
    ]));
    payload.insert("email".into(), email_avail);
    let mut res = HttpResponse::json(200, &Value::Object(payload));
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn get_session(
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
) -> HttpResponse {
    let mut res = match &ctx.auth_user {
        Some(principal) if !ext.is_some_and(|e| e.is_user_merged(&principal.user_id)) => {
            match storage.find_user_by_id(&principal.user_id) {
                Some(user) if user.status == "active" => HttpResponse::json(
                    200,
                    &json!({ "authenticated": true, "user": user_projection(&user) }),
                ),
                _ => {
                    let mut r = HttpResponse::json(
                        200,
                        &json!({ "authenticated": false, "user": Value::Null }),
                    );
                    r.clear_cookie(session_cookie_name(config), config.is_production());
                    r
                }
            }
        }
        _ => {
            let mut r =
                HttpResponse::json(200, &json!({ "authenticated": false, "user": Value::Null }));
            r.clear_cookie(session_cookie_name(config), config.is_production());
            r
        }
    };
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    res
}
fn signup(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    let email = body
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !is_valid_signup_email(&email) {
        return Err(ApiError::new(
            400,
            json!({ "error": "이메일 형식이 올바르지 않아요." }),
        ));
    }
    let Some(password) = body.get("password").and_then(Value::as_str) else {
        return Err(ApiError::new(
            400,
            json!({ "error": missing_password_policy_error() }),
        ));
    };
    if let Some(err_msg) = password_policy_error(password) {
        return Err(ApiError::new(400, json!({ "error": err_msg })));
    }

    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);
    let requested_name = body
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let name: String = if requested_name.is_empty() {
        email
            .split('@')
            .next()
            .unwrap_or("user")
            .chars()
            .take(80)
            .collect()
    } else {
        requested_name.chars().take(80).collect()
    };
    let avatar = body
        .get("avatar")
        .and_then(Value::as_str)
        .unwrap_or("#7c5cfc")
        .to_string();
    let image = body
        .get("image")
        .and_then(Value::as_str)
        .map(str::to_string);
    let password_hash = hash_password(password)
        .map_err(|_| ApiError::new(503, json!({ "error": "보안 난수를 초기화하지 못했어요." })))?;

    let auto_verify = config.allow_local_auto_verify_signup;
    let user = UserRecord {
        id: format!("usr_{}", random_uuid_v4()),
        email: email.clone(),
        name: Some(name),
        image,
        avatar,
        role: "user".to_string(),
        password_hash: Some(password_hash),
        email_verified_at: if auto_verify {
            Some(now_iso.clone())
        } else {
            None
        },
        status: "active".to_string(),
        session_version: 1,
        linked_providers: BTreeSet::new(),
        created_at: now_iso,
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    };

    let created = storage
        .create_user(user.clone())
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    if !auto_verify && created {
        let token = random_uuid_v4();
        storage
            .issue_one_time_token(
                "verify-email",
                &user.id,
                &sha256_hex(token.as_bytes()),
                now_ms + 30 * 60 * 1_000,
            )
            .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    }
    Ok(HttpResponse::json(
        201,
        &json!({
            "ok": true,
            "verificationRequired": !auto_verify,
            "message": if auto_verify { "회원가입이 완료됐어요." } else { "가입 확인 메일을 확인해 주세요." },
            "user": if auto_verify && created { user_projection(&user) } else { Value::Null },
        }),
    ))
}
fn verify_email(req: &HttpRequest, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    let raw_token = body
        .get("token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if raw_token.is_empty() {
        return Err(ApiError::new(
            400,
            json!({ "error": "만료되었거나 이미 사용된 인증 링크예요." }),
        ));
    }
    let token_hash = sha256_hex(raw_token.as_bytes());
    let Some(user_id) = storage
        .consume_one_time_token("verify-email", &token_hash, unix_timestamp_ms())
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?
    else {
        return Err(ApiError::new(
            400,
            json!({ "error": "만료되었거나 이미 사용된 인증 링크예요." }),
        ));
    };
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let verified = storage
        .verify_user_email(&user_id, &now_iso)
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    if !verified {
        return Err(ApiError::new(
            400,
            json!({ "error": "만료되었거나 이미 사용된 인증 링크예요." }),
        ));
    }
    Ok(HttpResponse::json(200, &json!({ "ok": true })))
}

fn login(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
    core: Option<&crate::routes::CoreState>,
) -> Result<HttpResponse, ApiError> {
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    let email = body
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if email.is_empty() {
        return Err(ApiError::new(
            400,
            json!({ "error": "이메일 또는 비밀번호를 확인해 주세요." }),
        ));
    }
    let Some(password) = body
        .get("password")
        .and_then(Value::as_str)
        .filter(|candidate| is_password_verification_bounded(candidate))
    else {
        return Err(ApiError::new(
            400,
            json!({ "error": "이메일 또는 비밀번호를 확인해 주세요." }),
        ));
    };

    let user_opt = storage.find_user_by_email(&email);
    let override_hash = user_opt
        .as_ref()
        .and_then(|u| ext.and_then(|e| e.effective_password_hash(u)));
    let stored_hash = override_hash
        .as_deref()
        .or_else(|| user_opt.as_ref().and_then(|u| u.password_hash.as_deref()));
    let valid = verify_password(password, stored_hash);
    let Some(user) = user_opt else {
        return Err(ApiError::unauthorized(
            None,
            "이메일 또는 비밀번호를 확인해 주세요.",
        ));
    };
    if !valid {
        return Err(ApiError::unauthorized(
            None,
            "이메일 또는 비밀번호를 확인해 주세요.",
        ));
    }
    if user.status != "active" || ext.is_some_and(|e| e.is_user_merged(&user.id)) {
        return Err(ApiError::forbidden("사용할 수 없는 계정이에요."));
    }
    if user.email_verified_at.is_none() {
        return Err(ApiError::new(
            403,
            json!({ "code": "EMAIL_VERIFICATION_REQUIRED", "error": "이메일 인증을 완료한 뒤 로그인해 주세요." }),
        ));
    }
    if is_password_login_blocked_by_sso(&user.id, ext, core)? {
        return Err(ApiError::new(
            403,
            json!({
                "code": "SSO_REQUIRED",
                "error": "회사 계정(SSO)으로 로그인해 주세요. 비밀번호 로그인은 조직 설정으로 막혀 있어요.",
            }),
        ));
    }

    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
}

/// 조직 SSO 필수(`requireSso`) 비밀번호 로그인 차단. 대표는 잠금 방지를 위해 면제한다.
/// 락 순서: `Journal::auth` -> `Journal::production_collaboration` 읽기 락을 즉시 해제한 뒤 `auth_extended.sso`를 읽는다.
fn is_password_login_blocked_by_sso(
    user_id: &str,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
    core: Option<&crate::routes::CoreState>,
) -> Result<bool, ApiError> {
    let (Some(ext_state), Some(state)) = (ext, core) else {
        return Ok(false);
    };
    let non_owner_org_ids: Vec<String> = state.journal.run(
        state,
        &state.production_collaboration,
        true,
        || {
            let guard = state
                .production_collaboration
                .lock()
                .map_err(|_| database_unavailable_503("production_collaboration"))?;
            Ok(guard
                .org_members
                .values()
                .filter(|m| m.user_id == user_id && m.role != "owner")
                .map(|m| m.organization_id.clone())
                .collect())
        },
    )?;
    Ok(ext_state.sso.any_org_requires_sso(&non_owner_org_ids))
}
fn logout(
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    if let Some(principal) = &ctx.auth_user {
        let _ = storage.revoke_user_sessions(&principal.user_id);
    }
    let mut res = HttpResponse::json(200, &json!({ "ok": true }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    res.clear_cookie(session_cookie_name(config), config.is_production());
    Ok(res)
}

fn get_accounts(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let Some(user) = storage.find_user_by_id(&principal.user_id) else {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    };
    if user.status != "active" || ext.is_some_and(|e| e.is_user_merged(&user.id)) {
        return Err(ApiError::unauthorized(None, "다시 로그인해 주세요."));
    }
    let providers = ext
        .map(|e| e.linked_providers_for(&user))
        .unwrap_or_else(|| user.linked_providers.clone());
    let has_pw = ext
        .and_then(|e| e.effective_password_hash(&user))
        .or_else(|| user.password_hash.clone())
        .is_some();
    let method_count = providers.len() + usize::from(has_pw);
    Ok(HttpResponse::json(
        200,
        &json!({
            "password": has_pw,
            "emailVerified": user.email_verified_at.is_some(),
            "providers": providers.into_iter().collect::<Vec<_>>(),
            "loginMethodCount": method_count,
        }),
    ))
}

fn unlink_account(
    provider: &str,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    ext: Option<&crate::routes::auth_extended::AuthExtendedState>,
) -> Result<HttpResponse, ApiError> {
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    if !matches!(provider, "google" | "github" | "kakao" | "naver" | "apple") {
        return Err(ApiError::new(
            400,
            json!({ "error": "지원하지 않는 제공자예요." }),
        ));
    }
    if let Some(e) = ext {
        if let Some(user) = storage.find_user_by_id(&principal.user_id) {
            let providers = e.linked_providers_for(&user);
            let has_pw = e.effective_password_hash(&user).is_some();
            if providers.contains(provider) && (providers.len() + usize::from(has_pw)) <= 1 {
                return Err(ApiError::conflict(
                    "LAST_LOGIN_METHOD",
                    "마지막 로그인 수단은 해제할 수 없어요.",
                    None,
                ));
            }
            if !user.linked_providers.contains(provider)
                && e.unlink_oauth_provider(&principal.user_id, provider)
            {
                let _ = storage.revoke_user_sessions(&principal.user_id);
                let mut res = HttpResponse::json(
                    200,
                    &json!({ "ok": true, "provider": provider, "reauthenticationRequired": true }),
                );
                res.clear_cookie(session_cookie_name(config), config.is_production());
                return Ok(res);
            }
            let storage_methods =
                user.linked_providers.len() + usize::from(user.password_hash.is_some());
            if user.linked_providers.contains(provider) && storage_methods <= 1 {
                let removed = storage
                    .force_unlink_provider(&principal.user_id, provider)
                    .map_err(|err| ApiError::new(500, json!({ "error": err.to_string() })))?;
                let removed_ext = e.unlink_oauth_provider(&principal.user_id, provider);
                if removed || removed_ext {
                    let _ = storage.revoke_user_sessions(&principal.user_id);
                    let mut res = HttpResponse::json(
                        200,
                        &json!({ "ok": true, "provider": provider, "reauthenticationRequired": true }),
                    );
                    res.clear_cookie(session_cookie_name(config), config.is_production());
                    return Ok(res);
                }
            }
        }
    }
    let (changed, _) = storage
        .unlink_provider(&principal.user_id, provider)
        .map_err(|e| match e {
            crate::storage_types::StorageError::Conflict {
                code,
                message,
                details,
            } => ApiError::conflict(&code, &message, details),
            crate::storage_types::StorageError::Forbidden(msg) => {
                ApiError::unauthorized(None, &msg)
            }
            other => ApiError::new(500, json!({ "error": other.to_string() })),
        })?;
    if changed {
        if let Some(e) = ext {
            e.unlink_oauth_provider(&principal.user_id, provider);
        }
    }
    let mut res = HttpResponse::json(
        200,
        &json!({ "ok": true, "provider": provider, "reauthenticationRequired": changed }),
    );
    if changed {
        res.clear_cookie(session_cookie_name(config), config.is_production());
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytes::Bytes;
    use std::sync::Arc;
    use crate::http_types::parse_request_target;
    use crate::routes::auth_extended_sso::OrganizationSsoProviderRecord;
    use crate::routes::production_collaboration::ledger::{OrganizationMemberRecord, OrganizationRecord};
    use crate::routes::CoreState;
    use crate::storage::InMemoryStorage;

    fn post_login_req(email: &str, password: &str) -> HttpRequest {
        let (path, lower, raw_q, query) = parse_request_target("/api/auth/login");
        HttpRequest {
            method: HttpMethod::Post, raw_target: "/api/auth/login".into(), path, normalized_lower_path: lower,
            raw_query: raw_q, query, headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(json!({ "email": email, "password": password }).to_string().into_bytes()),
        }
    }

    fn seed_user(state: &CoreState, id: &str, email: &str, pw: &str) {
        let now = "2026-12-01T00:00:00.000Z".to_string();
        state.storage.create_user(UserRecord {
            id: id.into(), email: email.into(), name: Some("테스트".into()), image: None,
            avatar: "#1F4435".into(), role: "user".into(), password_hash: Some(hash_password(pw).unwrap()),
            email_verified_at: Some(now.clone()), status: "active".into(), session_version: 1,
            linked_providers: BTreeSet::new(), created_at: now, bio: None,
            creator_role_profile: None, region_settings: None, deleted_at: None,
        }).unwrap();
    }

    fn sso_rec(require_sso: bool, enabled: bool) -> OrganizationSsoProviderRecord {
        OrganizationSsoProviderRecord {
            id: "prov-1".into(), organization_id: "org-1".into(), kind: "oidc".into(),
            display_name: "ACME SSO".into(), issuer: "https://idp.acme.test".into(),
            client_id: Some("cid-1".into()), client_secret_ciphertext: Some("v1.a.b.c".into()),
            saml_sso_url: None, saml_certificate: None, saml_sign_authn_request: false,
            saml_signature_algorithm: "rsa-sha256".into(), saml_signing_private_key_ciphertext: None,
            saml_signing_certificate: None, allowed_domains: vec!["acme.test".into()],
            auto_provision: false, require_sso, enabled,
            created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
        }
    }

    #[test]
    fn require_sso_blocks_non_owner_and_exempts_owner() {
        let config = ServerConfig::from_env_map(|_| None).expect("dev config");
        let state = CoreState::with_storage(config, Arc::new(InMemoryStorage::new()), "in-memory");
        let generated_pw = crate::crypto::random_uuid_v4();
        let pw = generated_pw.as_str();
        for (id, em) in [("u-owner", "owner@acme.test"), ("u-member", "member@acme.test"), ("u-admin", "admin@acme.test"), ("u-out", "out@acme.test")] {
            seed_user(&state, id, em, pw);
        }
        {
            let mut orgs = state.production_collaboration.lock().unwrap();
            orgs.organizations.insert("org-1".into(), OrganizationRecord {
                id: "org-1".into(), name: "ACME".into(), kind: "studio".into(), description: String::new(),
                owner_user_id: "u-owner".into(), revision: 1,
                created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
            });
            for (uid, role) in [("u-owner", "owner"), ("u-member", "member"), ("u-admin", "admin")] {
                orgs.org_members.insert(format!("org-1:{uid}"), OrganizationMemberRecord {
                    organization_id: "org-1".into(), user_id: uid.into(), role: role.into(),
                    joined_at: "2026-12-01T00:00:00.000Z".into(),
                });
            }
        }
        state.auth_extended.sso.insert_provider_for_test(sso_rec(true, true));
        let ctx = RequestContext { request_id: "req-t".into(), auth_user: None, auth_source: None };

        for email in ["member@acme.test", "admin@acme.test"] {
            let err = handle_with_core(&post_login_req(email, pw), &ctx, &state)
                .err()
                .expect("non-owner must be blocked");
            assert_eq!(err.status, 403);
            assert_eq!(err.body["code"], json!("SSO_REQUIRED"));
            assert_eq!(err.body["error"], json!("회사 계정(SSO)으로 로그인해 주세요. 비밀번호 로그인은 조직 설정으로 막혀 있어요."));
        }
        assert_eq!(handle_with_core(&post_login_req("owner@acme.test", pw), &ctx, &state).ok().flatten().unwrap().status, 200);
        assert_eq!(handle_with_core(&post_login_req("out@acme.test", pw), &ctx, &state).ok().flatten().unwrap().status, 200);

        state.auth_extended.sso.insert_provider_for_test(sso_rec(false, true));
        assert_eq!(handle_with_core(&post_login_req("member@acme.test", pw), &ctx, &state).ok().flatten().unwrap().status, 200);
    }

    #[test]
    fn require_sso_reads_production_collaboration_through_journal_without_deadlock() {
        let config = ServerConfig::from_env_map(|_| None).expect("dev config");
        let db = Arc::new(crate::rust_db_adapter::RustDbStorage::open_in_memory().unwrap());
        let state = CoreState::with_storage(config, db, "rust-db-test");
        let generated_pw = crate::crypto::random_uuid_v4();
        let pw = generated_pw.as_str();
        seed_user(&state, "u-member", "member@acme.test", pw);
        {
            let mut orgs = state.production_collaboration.lock().unwrap();
            orgs.org_members.insert("org-1:u-member".into(), OrganizationMemberRecord {
                organization_id: "org-1".into(), user_id: "u-member".into(), role: "member".into(),
                joined_at: "2026-12-01T00:00:00.000Z".into(),
            });
        }
        state.auth_extended.sso.insert_provider_for_test(sso_rec(true, true));
        let mut req = post_login_req("member@acme.test", pw);
        req.headers.push(("origin".into(), "http://localhost:5173".into()));
        req.headers.push(("x-toonstudio-csrf".into(), "1".into()));
        let res = crate::routes::dispatch_request(&req, &state);
        assert_eq!(res.status, 403);
    }
}
