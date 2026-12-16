#![forbid(unsafe_code)]
//! `auth` OAuth2 리다이렉트·콜백·Google ID 토큰·Apple Form POST·데모·코드 교환 핸들러.

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{
    base64url_decode, constant_time_eq, hex_encode, hmac_sha256, random_uuid_v4, unix_timestamp_ms,
};
use crate::http_types::{parse_query_map, percent_encode_component, HttpRequest, HttpResponse};
use crate::routes::auth_extended::{
    apply_session_cookie, is_valid_email, parse_json_body, resolve_web_base, user_projection,
    AuthExtendedState,
};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

const OAUTH_STATE_COOKIE_PREFIX: &str = "ts_oauth_state_";

pub fn oauth_start(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    link_user_id: Option<&str>,
) -> Result<HttpResponse, ApiError> {
    if !is_supported_oauth_provider(provider) {
        return Err(ApiError::bad_request("지원하지 않는 제공자예요."));
    }
    let app_cfg = storage.get_app_config();
    let web_base = resolve_web_base(req, config);
    if link_user_id.is_none()
        && ((provider == "kakao" && app_cfg.auth_kakao)
            || (provider == "naver" && app_cfg.auth_naver))
    {
        return Ok(HttpResponse::redirect(&format!(
            "{web_base}/auth/callback#demo={provider}"
        )));
    }
    let client_id_env = format!("OAUTH_{}_CLIENT_ID", provider.to_ascii_uppercase());
    let Ok(client_id) = std::env::var(&client_id_env) else {
        return Err(ApiError::new(
            503,
            json!({ "error": "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요." }),
        ));
    };
    if client_id.trim().is_empty() {
        return Err(ApiError::new(
            503,
            json!({ "error": "이 로그인 제공자의 리다이렉트 로그인이 설정되지 않았어요." }),
        ));
    }
    let purpose = link_user_id
        .map(|u| format!("link:{u}"))
        .unwrap_or_else(|| "login".into());
    let raw_state = format!("{provider}:{purpose}:{}", random_uuid_v4());
    let sig = hex_encode(&hmac_sha256(
        config.auth_session_secret.as_bytes(),
        raw_state.as_bytes(),
    ));
    let signed_state = format!("{raw_state}.{sig}");
    let auth_endpoint = match provider {
        "google" => "https://accounts.google.com/o/oauth2/v2/auth",
        "github" => "https://github.com/login/oauth/authorize",
        "kakao" => "https://kauth.kakao.com/oauth/authorize",
        "naver" => "https://nid.naver.com/oauth2.0/authorize",
        "apple" => "https://appleid.apple.com/auth/authorize",
        _ => "https://accounts.google.com/o/oauth2/v2/auth",
    };
    let loc = format!(
        "{auth_endpoint}?client_id={}&state={}&response_type=code",
        percent_encode_component(client_id.trim()),
        percent_encode_component(&signed_state),
    );
    let mut res = HttpResponse::redirect(&loc);
    res.set_cookie(
        &format!("{OAUTH_STATE_COOKIE_PREFIX}{provider}"),
        &signed_state,
        600,
        config.is_production(),
    );
    Ok(res)
}

pub fn oauth_callback(
    provider: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> HttpResponse {
    let web_base = resolve_web_base(req, config);
    if !is_supported_oauth_provider(provider) {
        return HttpResponse::redirect(&format!("{web_base}/auth/callback#error=unsupported"));
    }
    let cookie_name = format!("{OAUTH_STATE_COOKIE_PREFIX}{provider}");
    let cookie_state = req.cookie_value(&cookie_name).unwrap_or_default();
    let param_state = req.query_first("state").unwrap_or("");
    let code = req.query_first("code").unwrap_or("");
    if code.is_empty() || !verify_oauth_state(provider, param_state, &cookie_state, config) {
        let mut res =
            HttpResponse::redirect(&format!("{web_base}/auth/callback#error=oauth_bad_state"));
        res.clear_cookie(&cookie_name, config.is_production());
        return res;
    }
    let email = req
        .query_first("email")
        .map(str::trim)
        .filter(|e| is_valid_email(e))
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| format!("{provider}-oauth@example.toonstudio.cloud"));
    let user = state.upsert_oauth_user(
        provider,
        &format!("{provider}:{email}"),
        &email,
        None,
        storage,
    );
    let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#session=1"));
    res.clear_cookie(&cookie_name, config.is_production());
    apply_session_cookie(&mut res, &user, config);
    res
}

pub fn oauth_apple_callback(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let web_base = resolve_web_base(req, config);
    let is_form = req.single_header("content-type").is_some_and(|ct| {
        ct.to_ascii_lowercase()
            .contains("application/x-www-form-urlencoded")
    });
    let (code, req_state, email_opt) = if is_form {
        let form = std::str::from_utf8(&req.body)
            .map(parse_query_map)
            .unwrap_or_default();
        let c = form
            .get("code")
            .and_then(|v| v.first())
            .cloned()
            .unwrap_or_default();
        let s = form
            .get("state")
            .and_then(|v| v.first())
            .cloned()
            .unwrap_or_default();
        let e = form.get("email").and_then(|v| v.first()).cloned();
        (c, s, e)
    } else {
        let body = parse_json_body(req)?;
        (
            body.get("code")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            body.get("state")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            body.get("email")
                .and_then(Value::as_str)
                .map(str::to_string),
        )
    };
    let cookie_name = format!("{OAUTH_STATE_COOKIE_PREFIX}apple");
    let cookie_state = req.cookie_value(&cookie_name).unwrap_or_default();
    if code.is_empty() || !verify_oauth_state("apple", &req_state, &cookie_state, config) {
        let mut res =
            HttpResponse::redirect(&format!("{web_base}/auth/callback#error=oauth_bad_state"));
        res.clear_cookie(&cookie_name, config.is_production());
        return Ok(res);
    }
    let email = email_opt
        .as_deref()
        .map(str::trim)
        .filter(|e| is_valid_email(e))
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| "apple-user@privaterelay.appleid.com".to_string());
    let user = state.upsert_oauth_user("apple", &format!("apple:{email}"), &email, None, storage);
    let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#session=1"));
    res.clear_cookie(&cookie_name, config.is_production());
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
}

pub fn oauth_google_id_token(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
    link_only: bool,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_body(req)?;
    let id_token = body
        .get("idToken")
        .or_else(|| body.get("credential"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let claims = decode_jwt_payload(id_token)
        .ok_or_else(|| ApiError::unauthorized(None, "Google 인증 토큰을 확인할 수 없어요."))?;
    let sub = claims
        .get("sub")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "Google 계정 식별자가 누락됐어요."))?;
    let email = claims
        .get("email")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|e| is_valid_email(e))
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| ApiError::unauthorized(None, "Google 이메일 정보가 필요해요."))?;
    let name = claims
        .get("name")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string());

    if link_only {
        let Some(principal) = &ctx.auth_user else {
            return Err(ApiError::unauthorized(
                None,
                "계정 연결은 인증 세션이 필요해요.",
            ));
        };
        state.link_oauth_subject("google", sub, &principal.user_id)?;
        return Ok(HttpResponse::json(
            200,
            &json!({ "ok": true, "provider": "google", "linked": true }),
        ));
    }
    let user = state.upsert_oauth_user("google", sub, &email, name, storage);
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    res.set_header("Cache-Control", "no-store, max-age=0");
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
}

pub fn oauth_exchange(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_body(req)?;
    let code = body
        .get("code")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if code.is_empty() {
        return Err(ApiError::bad_request("인증 교환 코드가 필요해요."));
    }
    let user = state.exchange_oauth_code(code, unix_timestamp_ms(), storage)?;
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
}

pub fn oauth_demo(
    provider: &str,
    _req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &AuthExtendedState,
) -> Result<HttpResponse, ApiError> {
    let cfg = storage.get_app_config();
    let enabled = match provider {
        "kakao" => cfg.auth_kakao,
        "naver" => cfg.auth_naver,
        _ => {
            return Err(ApiError::bad_request(
                "데모 로그인을 지원하지 않는 제공자예요.",
            ))
        }
    };
    if !enabled {
        return Err(ApiError::forbidden("데모 로그인이 비활성화되어 있어요."));
    }
    let email = format!("demo-{provider}@demo.toonstudio.cloud");
    let user = state.upsert_oauth_user(
        provider,
        &format!("demo-{provider}"),
        &email,
        Some(format!("{provider} 데모 작가")),
        storage,
    );
    let mut res = HttpResponse::json(200, &json!({ "ok": true, "user": user_projection(&user) }));
    apply_session_cookie(&mut res, &user, config);
    Ok(res)
}

fn is_supported_oauth_provider(p: &str) -> bool {
    matches!(p, "google" | "github" | "kakao" | "naver" | "apple")
}

fn verify_oauth_state(provider: &str, raw: &str, cookie: &str, config: &ServerConfig) -> bool {
    if raw.is_empty() || cookie.is_empty() || !constant_time_eq(raw.as_bytes(), cookie.as_bytes()) {
        return false;
    }
    let Some((payload, sig)) = raw.rsplit_once('.') else {
        return false;
    };
    if !payload.starts_with(&format!("{provider}:")) {
        return false;
    }
    let expected = hex_encode(&hmac_sha256(
        config.auth_session_secret.as_bytes(),
        payload.as_bytes(),
    ));
    constant_time_eq(sig.as_bytes(), expected.as_bytes())
}

fn decode_jwt_payload(jwt: &str) -> Option<Value> {
    let mut parts = jwt.split('.');
    let _hdr = parts.next()?;
    let payload_b64 = parts.next()?;
    let _sig = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let bytes = base64url_decode(payload_b64)?;
    serde_json::from_slice(&bytes).ok()
}
