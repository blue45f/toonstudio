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
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Get, "/api/auth/providers") => Ok(Some(get_providers(config, storage))),
        (HttpMethod::Get, "/api/auth/session") => Ok(Some(get_session(ctx, config, storage, ext))),
        (HttpMethod::Post, "/api/auth/signup") => signup(req, config, storage).map(Some),
        (HttpMethod::Post, "/api/auth/email/verify") => verify_email(req, storage).map(Some),
        (HttpMethod::Post, "/api/auth/login") => login(req, config, storage, ext).map(Some),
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
fn get_providers(config: &ServerConfig, storage: &dyn CoreStorage) -> HttpResponse {
    let app_cfg = storage.get_app_config();
    let email_avail = if config.allow_local_auto_verify_signup {
        json!({ "available": true, "reason": "local-auto-verify" })
    } else {
        json!({ "available": false, "reason": "disabled" })
    };
    let mut res = HttpResponse::json(
        200,
        &json!({
            "providers": [
                { "id": "google", "enabled": false, "mode": "disabled" },
                { "id": "github", "enabled": false, "mode": "disabled" },
                { "id": "kakao", "enabled": app_cfg.auth_kakao, "mode": if app_cfg.auth_kakao { "demo" } else { "disabled" } },
                { "id": "naver", "enabled": app_cfg.auth_naver, "mode": if app_cfg.auth_naver { "demo" } else { "disabled" } },
            ],
            "email": email_avail,
        }),
    );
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

    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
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
                && e.unlink_extra_provider(&principal.user_id, provider)
            {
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
    let mut res = HttpResponse::json(
        200,
        &json!({ "ok": true, "provider": provider, "reauthenticationRequired": changed }),
    );
    if changed {
        res.clear_cookie(session_cookie_name(config), config.is_production());
    }
    Ok(res)
}
