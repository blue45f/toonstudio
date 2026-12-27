#![forbid(unsafe_code)]
//! 개인 클라우드(`/api/personal-cloud/*`) 라우터 및 봉인 영속 원장(`PersonalCloudLedger`).
//!
//! 네트워크 I/O(토큰 교환·갱신·프로필 조회·철회) 중에는 절대 `PersonalCloudLedger` 또는 저널 락을 보유하지 않는다.

mod crypto_and_provider;

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::domain_store::{run_ledger, Ledger};
use super::CoreState;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::personal_cloud as pg_pc;
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use crypto_and_provider::{
    build_authorize_url, build_callback_redirect_url, canonical_provider_id, create_nonce,
    create_pkce_pair, decrypt_secret, encode_oauth_state, encrypt_secret, exchange_code,
    fetch_account_profile, is_provider, mask_account_label, refresh_token, resolve_runtime_config,
    revoke_token, safe_return_to, token_context, verify_oauth_state, CloudServiceError,
    OAuthCookiePayload, OAuthStatePayload, RuntimeConfig, OAUTH_COOKIE_NAME,
    OAUTH_STATE_MAX_AGE_MS, PERSONAL_CLOUD_PROVIDERS,
};

const ROOT_PATH: &str = "/api/personal-cloud";
const REFRESH_BUFFER_MS: u64 = 90_000;
const OAUTH_COOKIE_PATH: &str = "/api/personal-cloud/oauth";
const CACHE_CONTROL_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const UPSTREAM_ERROR_MESSAGE: &str = "개인 저장소 요청을 완료하지 못했어요.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonalCloudConnection {
    pub user_id: String,
    pub provider: String,
    pub provider_account_id: String,
    pub account_label: String,
    pub encrypted_access_token: String,
    pub encrypted_refresh_token: String,
    pub token_type: String,
    pub scope: String,
    pub access_token_expires_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub last_used_at_ms: Option<u64>,
}

#[derive(Default, Serialize, Deserialize)]
pub struct PersonalCloudLedger {
    #[serde(default)]
    connections: BTreeMap<String, BTreeMap<String, PersonalCloudConnection>>,
}

impl Ledger for PersonalCloudLedger {
    const NAME: &'static str = "personal_cloud";

    fn valid(&self) -> bool {
        self.connections.iter().all(|(uid, providers)| {
            !uid.is_empty()
                && uid.len() <= 200
                && providers.iter().all(|(prov, c)| {
                    c.user_id == *uid
                        && c.provider == *prov
                        && is_provider(prov)
                        && !c.provider_account_id.is_empty()
                        && c.encrypted_access_token.starts_with("v1.")
                        && c.encrypted_refresh_token.starts_with("v1.")
                })
        })
    }
}

impl PersonalCloudLedger {
    fn list_user(&self, user_id: &str) -> Vec<PersonalCloudConnection> {
        self.connections.get(user_id).map(|m| m.values().cloned().collect()).unwrap_or_default()
    }

    fn find(&self, user_id: &str, provider: &str) -> Option<PersonalCloudConnection> {
        self.connections.get(user_id)?.get(provider).cloned()
    }

    fn upsert(&mut self, mut record: PersonalCloudConnection) {
        let user_map = self.connections.entry(record.user_id.clone()).or_default();
        if let Some(prev) = user_map.get(&record.provider) {
            record.created_at_ms = prev.created_at_ms;
        }
        user_map.insert(record.provider.clone(), record);
    }

    #[allow(clippy::too_many_arguments)]
    fn update_tokens(
        &mut self, user_id: &str, provider: &str, encrypted_access: String, encrypted_refresh: String,
        token_type: String, scope: String, expires_at_ms: u64, now_ms: u64,
    ) {
        if let Some(c) = self.connections.get_mut(user_id).and_then(|m| m.get_mut(provider)) {
            c.encrypted_access_token = encrypted_access; c.encrypted_refresh_token = encrypted_refresh;
            c.token_type = token_type; c.scope = scope; c.access_token_expires_at_ms = expires_at_ms;
            c.updated_at_ms = now_ms; c.last_used_at_ms = Some(now_ms);
        }
    }

    fn touch(&mut self, user_id: &str, provider: &str, now_ms: u64) {
        if let Some(c) = self.connections.get_mut(user_id).and_then(|m| m.get_mut(provider)) {
            c.last_used_at_ms = Some(now_ms);
        }
    }

    fn remove(&mut self, user_id: &str, provider: &str) -> bool {
        let removed = self.connections.get_mut(user_id).is_some_and(|m| m.remove(provider).is_some());
        if self.connections.get(user_id).is_some_and(BTreeMap::is_empty) {
            self.connections.remove(user_id);
        }
        removed
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    normalized_lower_path == ROOT_PATH
        || normalized_lower_path.strip_prefix(ROOT_PATH).is_some_and(|r| r.starts_with('/'))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<PersonalCloudLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) { return Ok(None); }
    let trimmed = req.path.trim_end_matches('/');
    let suffix = trimmed
        .get(..ROOT_PATH.len())
        .filter(|prefix| prefix.eq_ignore_ascii_case(ROOT_PATH))
        .map_or("", |_| &trimmed[ROOT_PATH.len()..]);
    let segs: Vec<&str> = suffix.split('/').filter(|p| !p.is_empty()).collect();
    let get_env = |key: &str| std::env::var(key).ok();
    let now_ms = unix_timestamp_ms();
    if state.config.is_pg17_domain_enabled("personal-cloud") {
        let matched = matches!(
            (&req.method, segs.as_slice()),
            (HttpMethod::Get | HttpMethod::Head, ["status"])
                | (HttpMethod::Post, ["oauth", _, "start"])
                | (HttpMethod::Get, ["oauth", _, "callback"])
                | (HttpMethod::Post, [_, "access-token"])
                | (HttpMethod::Delete, [_])
        );
        if !matched { return Ok(None); }
        let Some(pool) = state.pg_rw.as_deref() else {
            return Ok(Some(api_error_response(database_unavailable_503("personal-cloud"))));
        };
        return Ok(Some(dispatch_pg17(state, pool, req, ctx, &segs, &get_env, now_ms)));
    }
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, ["status"]) => handle_status(state, ledger, ctx, &get_env).map(Some),
        (HttpMethod::Post, ["oauth", provider, "start"]) => handle_start(state, req, ctx, provider, &get_env, now_ms).map(Some),
        (HttpMethod::Get, ["oauth", provider, "callback"]) => Ok(Some(handle_callback(state, ledger, req, ctx, provider, &get_env, now_ms))),
        (HttpMethod::Post, [provider, "access-token"]) => handle_access_token(state, ledger, ctx, provider, &get_env, now_ms).map(Some),
        (HttpMethod::Delete, [provider]) => handle_disconnect(state, ledger, ctx, provider, &get_env).map(Some),
        _ => Ok(None),
    }
}

fn dispatch_pg17<E: Fn(&str) -> Option<String>>(
    state: &CoreState, pool: &PgRwPool, req: &HttpRequest,
    ctx: &RequestContext, segs: &[&str], get_env: &E, now_ms: u64,
) -> HttpResponse {
    match (&req.method, segs) {
        (HttpMethod::Get | HttpMethod::Head, ["status"]) => {
            let user_id = match require_user_id(ctx) { Ok(id) => id, Err(err) => return api_error_response(err) };
            let rows = match pg_pc::list_connections(pool, user_id) { Ok(r) => r, Err(e) => return map_pg_rw_error(e) };
            let by_prov = rows.into_iter().map(|c| (c.provider, StatusMeta {
                account_label: c.account_label, scope: c.scope,
                access_token_expires_at: c.access_token_expires_at, updated_at: c.updated_at, last_used_at: c.last_used_at,
            })).collect();
            build_status_response(&by_prov, get_env)
        }
        (HttpMethod::Post, ["oauth", provider, "start"]) => {
            handle_start(state, req, ctx, provider, get_env, now_ms).unwrap_or_else(api_error_response)
        }
        (HttpMethod::Get, ["oauth", provider, "callback"]) => {
            run_callback(state, Store::Pg(pool), req, ctx, provider, get_env, now_ms)
        }
        (HttpMethod::Post, [provider, "access-token"]) => {
            run_access_token(state, Store::Pg(pool), ctx, provider, get_env, now_ms).unwrap_or_else(AccessErr::into_pg_response)
        }
        (HttpMethod::Delete, [provider]) => {
            run_disconnect(state, Store::Pg(pool), ctx, provider, get_env).unwrap_or_else(AccessErr::into_pg_response)
        }
        _ => api_error_response(ApiError::not_found("Not Found")),
    }
}

#[derive(Clone, Copy)]
enum Store<'a> { Ledger(&'a Mutex<PersonalCloudLedger>), Pg(&'a PgRwPool) }
enum AccessErr { Api(ApiError), Pg(PgRwError), Upstream502 }
impl From<ApiError> for AccessErr { fn from(err: ApiError) -> Self { Self::Api(err) } }
impl AccessErr {
    fn into_pg_response(self) -> HttpResponse {
        match self { Self::Api(e) => api_error_response(e), Self::Pg(e) => map_pg_rw_error(e), Self::Upstream502 => upstream_failure_response() }
    }
    fn into_api_error(self) -> ApiError {
        match self {
            Self::Api(e) => e,
            Self::Pg(e) => { log_pg_rw_error("unexpected_pg", &e.to_string()); database_unavailable_503("personal-cloud") }
            Self::Upstream502 => ApiError::new(502, json!({ "error": UPSTREAM_ERROR_MESSAGE })),
        }
    }
}

fn private_no_store_response(mut res: HttpResponse) -> HttpResponse {
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE_NO_STORE);
    res
}
fn api_error_response(err: ApiError) -> HttpResponse {
    let mut res = HttpResponse::json(err.status, &err.body);
    for (k, v) in err.headers { res.set_header(&k, &v); }
    private_no_store_response(res)
}
fn upstream_failure_response() -> HttpResponse {
    private_no_store_response(HttpResponse::json(502, &json!({ "error": UPSTREAM_ERROR_MESSAGE })))
}
fn log_pg_rw_error(kind: &str, msg: &str) {
    eprintln!("{}", json!({ "level": "error", "event": "pg17_personal_cloud_error", "kind": kind, "message": redact_pg_error_text(msg, "") }));
}
fn map_pg_rw_error(err: PgRwError) -> HttpResponse {
    match err {
        PgRwError::Unauthorized(m) => api_error_response(ApiError::unauthorized(None, &m)),
        PgRwError::Forbidden(m) => api_error_response(ApiError::forbidden(&m)),
        PgRwError::NotFound(m) => api_error_response(ApiError::not_found(&m)),
        PgRwError::BadRequest(m) => api_error_response(ApiError::bad_request(&m)),
        PgRwError::Conflict { code, message, details } => {
            api_error_response(ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details))
        }
        PgRwError::RateLimited(m) => private_no_store_response(HttpResponse::json(
            429, &json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": m }),
        )),
        PgRwError::Unavailable(m) | PgRwError::InvalidConfig(m) => {
            log_pg_rw_error("unavailable", &m);
            api_error_response(database_unavailable_503("personal-cloud"))
        }
    }
}
fn map_callback_pg_error(err: PgRwError) -> CloudServiceError {
    match err {
        PgRwError::Unavailable(m) | PgRwError::InvalidConfig(m) => {
            log_pg_rw_error("callback_unavailable", &m);
            CloudServiceError::with_code(503, "database-unavailable", "database unavailable")
        }
        PgRwError::Unauthorized(m) => CloudServiceError::with_code(401, "session-required", m),
        PgRwError::BadRequest(m) => CloudServiceError::with_code(400, "invalid-connection", m),
        other => { log_pg_rw_error("callback_error", &other.to_string()); CloudServiceError::upstream("commit failed") }
    }
}
fn valid_token_envelope(raw: &str) -> bool {
    (pg_pc::MIN_TOKEN_ENVELOPE_LEN..=pg_pc::MAX_TOKEN_ENVELOPE_LEN).contains(&raw.len()) && !raw.contains('\0') && !raw.trim().is_empty()
}

fn require_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|s| s.user_id.as_str()).filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}
fn map_service_error(err: CloudServiceError) -> ApiError {
    if err.status == 502 { ApiError::new(502, json!({ "error": UPSTREAM_ERROR_MESSAGE })) }
    else { ApiError::new(err.status, json!({ "error": err.message, "code": err.code })) }
}

fn split_scope(raw: &str) -> Vec<String> {
    raw.split([' ', ',']).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect()
}

fn write_oauth_cookie(res: &mut HttpResponse, value: &str, max_age_secs: u64, secure: bool) {
    let sec = if secure { "; Secure" } else { "" };
    res.add_header("Set-Cookie", &format!("{OAUTH_COOKIE_NAME}={value}; Path={OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{sec}"));
}

struct StatusMeta {
    account_label: String, scope: String, access_token_expires_at: String, updated_at: String, last_used_at: Option<String>,
}

fn build_status_response<E: Fn(&str) -> Option<String>>(by_prov: &BTreeMap<String, StatusMeta>, get_env: &E) -> HttpResponse {
    let items: Vec<Value> = PERSONAL_CLOUD_PROVIDERS.iter().map(|provider| {
        let cfg = resolve_runtime_config(provider, get_env).provider;
        let conn = by_prov.get(*provider);
        json!({
            "provider": provider, "label": cfg.label, "configured": cfg.configured, "connected": conn.is_some(),
            "reason": if cfg.configured { Value::Null } else { json!(cfg.reason) },
            "accountLabel": conn.map(|c| mask_account_label(&c.account_label)),
            "scope": conn.map(|c| split_scope(&c.scope)).unwrap_or_default(),
            "accessTokenExpiresAt": conn.map(|c| c.access_token_expires_at.as_str()),
            "updatedAt": conn.map(|c| c.updated_at.as_str()),
            "lastUsedAt": conn.and_then(|c| c.last_used_at.as_deref()),
        })
    }).collect();
    private_no_store_response(HttpResponse::json(200, &Value::Array(items)))
}

fn handle_status<E: Fn(&str) -> Option<String>>(
    state: &CoreState, ledger: &Mutex<PersonalCloudLedger>, ctx: &RequestContext, get_env: &E,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_id(ctx)?;
    let list_val = run_ledger(state, ledger, true, |d| {
        serde_json::to_value(d.list_user(user_id)).map_err(|_| map_service_error(CloudServiceError::upstream("serialize")))
    })?;
    let list: Vec<PersonalCloudConnection> = serde_json::from_value(list_val).unwrap_or_default();
    let by_prov = list.into_iter().map(|c| (c.provider, StatusMeta {
        account_label: c.account_label, scope: c.scope,
        access_token_expires_at: format_iso8601_utc(c.access_token_expires_at_ms),
        updated_at: format_iso8601_utc(c.updated_at_ms), last_used_at: c.last_used_at_ms.map(format_iso8601_utc),
    })).collect();
    Ok(build_status_response(&by_prov, get_env))
}

fn handle_start<E: Fn(&str) -> Option<String>>(
    state: &CoreState, req: &HttpRequest, ctx: &RequestContext, raw_provider: &str, get_env: &E, now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let return_to = if req.body.is_empty() {
        safe_return_to(None)
    } else {
        let body: Value = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
        safe_return_to(body.get("returnTo").and_then(Value::as_str))
    };
    let runtime = resolve_runtime_config(provider, get_env);
    if !runtime.provider.configured {
        return Err(map_service_error(CloudServiceError::with_code(
            503,
            "provider-not-configured",
            format!("{} 개인 저장소 연결이 아직 설정되지 않았어요.", runtime.provider.label),
        )));
    }
    let nonce = create_nonce().map_err(map_service_error)?;
    let (verifier, challenge) = create_pkce_pair().map_err(map_service_error)?;
    let oauth_state = encode_oauth_state(
        &OAuthStatePayload { version: 1, provider: provider.into(), user_id: user_id.into(), nonce: nonce.clone(), return_to: return_to.clone(), issued_at: now_ms },
        &runtime.state_secret,
    ).map_err(map_service_error)?;
    let cookie_json = serde_json::to_string(&OAuthCookiePayload {
        version: 1, provider: provider.into(), user_id: user_id.into(), nonce, verifier, return_to, issued_at: now_ms,
    }).map_err(|_| map_service_error(CloudServiceError::upstream("cookie")))?;
    let cookie_val = encrypt_secret(&cookie_json, &token_context(user_id, provider, "oauth-cookie"), &runtime.token_encryption_secret).map_err(map_service_error)?;
    let authorize_url = build_authorize_url(&runtime.provider, &oauth_state, &challenge).map_err(map_service_error)?;
    let mut res = HttpResponse::json(200, &json!({ "authorizeUrl": authorize_url, "expiresInMs": OAUTH_STATE_MAX_AGE_MS }));
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    write_oauth_cookie(&mut res, &cookie_val, OAUTH_STATE_MAX_AGE_MS / 1_000, state.config.is_production());
    Ok(res)
}

struct CallbackParams<'a> { code: &'a str, raw_state: &'a str, cookie_val: String, session_user_id: Option<&'a str> }

fn finish_callback_redirect(location: &str, secure: bool) -> HttpResponse {
    let mut res = HttpResponse::redirect(location);
    write_oauth_cookie(&mut res, "", 0, secure);
    private_no_store_response(res)
}

fn handle_callback<E: Fn(&str) -> Option<String>>(
    state: &CoreState, ledger: &Mutex<PersonalCloudLedger>, req: &HttpRequest,
    ctx: &RequestContext, raw_provider: &str, get_env: &E, now_ms: u64,
) -> HttpResponse {
    run_callback(state, Store::Ledger(ledger), req, ctx, raw_provider, get_env, now_ms)
}

fn run_callback<E: Fn(&str) -> Option<String>>(
    state: &CoreState, store: Store<'_>, req: &HttpRequest,
    ctx: &RequestContext, raw_provider: &str, get_env: &E, now_ms: u64,
) -> HttpResponse {
    let secure = state.config.is_production();
    let web_base = resolve_runtime_config("google-drive", get_env).web_app_base_url;
    let Some(provider) = canonical_provider_id(raw_provider) else {
        return finish_callback_redirect(&build_callback_redirect_url(&web_base, None, None, "error", Some("unsupported-provider")), secure);
    };
    if ["code", "state", "error"].iter().any(|k| req.query.get(*k).is_some_and(|v| v.len() > 1)) {
        return finish_callback_redirect(&build_callback_redirect_url(&web_base, None, Some(provider), "error", Some("invalid-query")), secure);
    }
    let (code, raw_state, perr) = (
        req.query_first("code").filter(|s| !s.is_empty()),
        req.query_first("state").filter(|s| !s.is_empty()),
        req.query_first("error").filter(|s| !s.is_empty()),
    );
    if perr.is_some() || code.is_none() || raw_state.is_none() {
        return finish_callback_redirect(&build_callback_redirect_url(&web_base, None, Some(provider), "error", Some(perr.unwrap_or("missing-code"))), secure);
    }
    let runtime = resolve_runtime_config(provider, get_env);
    let params = CallbackParams {
        code: code.unwrap_or(""), raw_state: raw_state.unwrap_or(""),
        cookie_val: req.cookie_value(OAUTH_COOKIE_NAME).unwrap_or_default(),
        session_user_id: ctx.auth_user.as_ref().map(|u| u.user_id.as_str()),
    };
    let result = prepare_callback_connection(state, &runtime, &params, now_ms).and_then(|(rec, return_to)| {
        match store {
            Store::Ledger(ledger) => {
                run_ledger(state, ledger, false, |d| { d.upsert(rec); Ok(Value::Null) })
                    .map_err(|_| CloudServiceError::upstream("commit failed"))?;
            }
            Store::Pg(pool) => {
                if !valid_token_envelope(&rec.encrypted_access_token) || !valid_token_envelope(&rec.encrypted_refresh_token) {
                    return Err(CloudServiceError::with_code(400, "invalid-token-envelope", "개인 저장소 토큰 형식을 확인해 주세요."));
                }
                let row = pg_pc::PersonalCloudConnectionRow {
                    user_id: rec.user_id, provider: rec.provider, provider_account_id: rec.provider_account_id,
                    account_label: rec.account_label, encrypted_access_token: rec.encrypted_access_token,
                    encrypted_refresh_token: rec.encrypted_refresh_token, token_type: rec.token_type, scope: rec.scope,
                    access_token_expires_at: format_iso8601_utc(rec.access_token_expires_at_ms),
                    created_at: format_iso8601_utc(rec.created_at_ms), updated_at: format_iso8601_utc(rec.updated_at_ms), last_used_at: None,
                };
                pg_pc::upsert_connection(pool, &row).map_err(map_callback_pg_error)?;
            }
        }
        Ok(return_to)
    });
    let loc = match result {
        Ok(rt) => build_callback_redirect_url(&runtime.web_app_base_url, Some(&rt), Some(provider), "connected", None),
        Err(err) => build_callback_redirect_url(&runtime.web_app_base_url, None, Some(provider), "error", Some(&err.code)),
    };
    finish_callback_redirect(&loc, secure)
}

fn prepare_callback_connection(
    state: &CoreState, runtime: &RuntimeConfig, params: &CallbackParams<'_>, now_ms: u64,
) -> Result<(PersonalCloudConnection, String), CloudServiceError> {
    if !runtime.provider.configured {
        return Err(CloudServiceError::with_code(503, "provider-not-configured", "개인 저장소 연결이 설정되지 않았어요."));
    }
    let verified = verify_oauth_state(params.raw_state, &runtime.state_secret, now_ms)
        .filter(|s| s.provider == runtime.provider.id)
        .ok_or_else(|| CloudServiceError::with_code(400, "invalid-state", "저장소 연결 요청이 만료되었거나 올바르지 않아요."))?;
    let active_user = params.session_user_id
        .ok_or_else(|| CloudServiceError::with_code(401, "session-required", "저장소 연결을 완료하려면 다시 로그인해 주세요."))?;
    if active_user != verified.user_id {
        return Err(CloudServiceError::with_code(403, "session-user-mismatch", "현재 로그인 계정과 저장소 연결 요청이 일치하지 않아요."));
    }
    let cookie_err = || CloudServiceError::with_code(400, "invalid-oauth-cookie", "저장소 연결 확인 정보를 복구하지 못했어요.");
    let cookie_plain = decrypt_secret(&params.cookie_val, &token_context(&verified.user_id, runtime.provider.id, "oauth-cookie"), &runtime.token_encryption_secret).map_err(|_| cookie_err())?;
    let cookie: OAuthCookiePayload = serde_json::from_str(&cookie_plain).map_err(|_| cookie_err())?;
    if cookie.version != 1 || cookie.provider != verified.provider || cookie.user_id != verified.user_id
        || cookie.nonce != verified.nonce || cookie.return_to != verified.return_to
        || cookie.issued_at != verified.issued_at || !(43..=128).contains(&cookie.verifier.len())
    {
        return Err(CloudServiceError::with_code(400, "oauth-binding-mismatch", "저장소 연결 요청 정보가 일치하지 않아요."));
    }
    // Lock-free outbound HTTP exchange & account profile fetch.
    let tokens = exchange_code(state.outbound.as_ref(), &runtime.provider, params.code, &cookie.verifier, now_ms)?;
    let profile = fetch_account_profile(state.outbound.as_ref(), &runtime.provider, &tokens.access_token)?;
    let refresh_raw = tokens.refresh_token.as_deref()
        .ok_or_else(|| CloudServiceError::with_code(409, "offline-access-required", "장기 저장 권한을 받지 못했어요. 계정을 다시 연결해 주세요."))?;
    let enc_access = encrypt_secret(&tokens.access_token, &token_context(&verified.user_id, runtime.provider.id, "access"), &runtime.token_encryption_secret)?;
    let enc_refresh = encrypt_secret(refresh_raw, &token_context(&verified.user_id, runtime.provider.id, "refresh"), &runtime.token_encryption_secret)?;
    let scope = if tokens.scope.is_empty() { runtime.provider.scopes.join(" ") } else { tokens.scope };
    let return_to = safe_return_to(Some(&verified.return_to));
    let record = PersonalCloudConnection {
        user_id: verified.user_id, provider: runtime.provider.id.into(),
        provider_account_id: profile.provider_account_id, account_label: profile.account_label,
        encrypted_access_token: enc_access, encrypted_refresh_token: enc_refresh,
        token_type: tokens.token_type, scope, access_token_expires_at_ms: tokens.expires_at_ms,
        created_at_ms: now_ms, updated_at_ms: now_ms, last_used_at_ms: None,
    };
    Ok((record, return_to))
}

struct TokenRecord {
    account_label: String, encrypted_access_token: String, encrypted_refresh_token: String,
    token_type: String, scope: String, access_token_expires_at_ms: u64,
}

fn handle_access_token<E: Fn(&str) -> Option<String>>(
    state: &CoreState, ledger: &Mutex<PersonalCloudLedger>, ctx: &RequestContext,
    raw_provider: &str, get_env: &E, now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    run_access_token(state, Store::Ledger(ledger), ctx, raw_provider, get_env, now_ms).map_err(AccessErr::into_api_error)
}

fn run_access_token<E: Fn(&str) -> Option<String>>(
    state: &CoreState, store: Store<'_>, ctx: &RequestContext,
    raw_provider: &str, get_env: &E, now_ms: u64,
) -> Result<HttpResponse, AccessErr> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let runtime = resolve_runtime_config(provider, get_env);
    if !runtime.provider.configured {
        return Err(map_service_error(CloudServiceError::with_code(503, "provider-not-configured", "개인 저장소 연결이 설정되지 않았어요.")).into());
    }
    let not_found = || map_service_error(CloudServiceError::with_code(404, "connection-not-found", "연결된 개인 저장소 계정이 없어요."));
    let record = match store {
        Store::Ledger(ledger) => {
            let v = run_ledger(state, ledger, true, |d| Ok(serde_json::to_value(d.find(user_id, provider)).unwrap_or(Value::Null)))?;
            let c: PersonalCloudConnection = serde_json::from_value(v).map_err(|_| not_found())?;
            TokenRecord { account_label: c.account_label, encrypted_access_token: c.encrypted_access_token, encrypted_refresh_token: c.encrypted_refresh_token, token_type: c.token_type, scope: c.scope, access_token_expires_at_ms: c.access_token_expires_at_ms }
        }
        Store::Pg(pool) => {
            let r = pg_pc::find_connection(pool, user_id, provider).map_err(AccessErr::Pg)?.ok_or_else(not_found)?;
            let exp = parse_iso8601_offset_ms(&r.access_token_expires_at).ok_or(AccessErr::Upstream502)?.max(0) as u64;
            TokenRecord { account_label: r.account_label, encrypted_access_token: r.encrypted_access_token, encrypted_refresh_token: r.encrypted_refresh_token, token_type: r.token_type, scope: r.scope, access_token_expires_at_ms: exp }
        }
    };
    let mut access_token = decrypt_secret(&record.encrypted_access_token, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret).map_err(map_service_error)?;
    let (mut expires_at_ms, mut scope, mut token_type) = (record.access_token_expires_at_ms, record.scope.clone(), record.token_type.clone());
    let now_iso = format_iso8601_utc(now_ms);
    if expires_at_ms <= now_ms.saturating_add(REFRESH_BUFFER_MS) {
        let rt = decrypt_secret(&record.encrypted_refresh_token, &token_context(user_id, provider, "refresh"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        // Lock-free refresh HTTP call (PG client/ledger lock already released above).
        let refreshed = refresh_token(state.outbound.as_ref(), &runtime.provider, &rt, now_ms).map_err(map_service_error)?;
        let next_rt = refreshed.refresh_token.as_deref().ok_or_else(|| {
            map_service_error(CloudServiceError::with_code(409, "offline-access-required", "장기 저장 권한을 받지 못했어요. 계정을 다시 연결해 주세요."))
        })?;
        let enc_a = encrypt_secret(&refreshed.access_token, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        let enc_r = encrypt_secret(next_rt, &token_context(user_id, provider, "refresh"), &runtime.token_encryption_secret).map_err(map_service_error)?;
        let next_scope = if refreshed.scope.is_empty() { record.scope.clone() } else { refreshed.scope };
        match store {
            Store::Ledger(ledger) => {
                run_ledger(state, ledger, false, |d| { d.update_tokens(user_id, provider, enc_a, enc_r, refreshed.token_type.clone(), next_scope.clone(), refreshed.expires_at_ms, now_ms); Ok(Value::Null) })?;
            }
            Store::Pg(pool) => {
                if !valid_token_envelope(&enc_a) || !valid_token_envelope(&enc_r) { return Err(AccessErr::Upstream502); }
                let exp_iso = format_iso8601_utc(refreshed.expires_at_ms);
                pg_pc::update_tokens(pool, user_id, provider, &enc_a, &enc_r, &refreshed.token_type, &next_scope, &exp_iso, &now_iso, &now_iso)
                    .map_err(AccessErr::Pg)?.ok_or(AccessErr::Upstream502)?;
            }
        }
        (access_token, expires_at_ms, scope, token_type) = (refreshed.access_token, refreshed.expires_at_ms, next_scope, refreshed.token_type);
    } else {
        match store {
            Store::Ledger(ledger) => { run_ledger(state, ledger, false, |d| { d.touch(user_id, provider, now_ms); Ok(Value::Null) })?; }
            Store::Pg(pool) => { pg_pc::touch_connection(pool, user_id, provider, &now_iso, &now_iso).map_err(AccessErr::Pg)?; }
        }
    }
    let mut res = private_no_store_response(HttpResponse::json(200, &json!({
        "accessToken": access_token, "tokenType": token_type, "expiresAt": format_iso8601_utc(expires_at_ms),
        "scope": split_scope(&scope), "accountLabel": mask_account_label(&record.account_label),
    })));
    res.set_header("Pragma", "no-cache");
    Ok(res)
}

fn handle_disconnect<E: Fn(&str) -> Option<String>>(
    state: &CoreState, ledger: &Mutex<PersonalCloudLedger>, ctx: &RequestContext, raw_provider: &str, get_env: &E,
) -> Result<HttpResponse, ApiError> {
    run_disconnect(state, Store::Ledger(ledger), ctx, raw_provider, get_env).map_err(AccessErr::into_api_error)
}

fn run_disconnect<E: Fn(&str) -> Option<String>>(
    state: &CoreState, store: Store<'_>, ctx: &RequestContext, raw_provider: &str, get_env: &E,
) -> Result<HttpResponse, AccessErr> {
    let provider = canonical_provider_id(raw_provider).ok_or_else(|| ApiError::bad_request("지원하지 않는 개인 저장소예요."))?;
    let user_id = require_user_id(ctx)?;
    let runtime = resolve_runtime_config(provider, get_env);
    let enc_access = match store {
        Store::Ledger(ledger) => {
            let v = run_ledger(state, ledger, true, |d| Ok(serde_json::to_value(d.find(user_id, provider)).unwrap_or(Value::Null)))?;
            serde_json::from_value::<PersonalCloudConnection>(v).ok().map(|r| r.encrypted_access_token)
        }
        Store::Pg(pool) => pg_pc::find_connection(pool, user_id, provider).map_err(AccessErr::Pg)?.map(|r| r.encrypted_access_token),
    };
    if let (true, Some(enc)) = (runtime.provider.configured, enc_access) {
        if let Ok(tok) = decrypt_secret(&enc, &token_context(user_id, provider, "access"), &runtime.token_encryption_secret) {
            // Best-effort outbound revoke outside DB/ledger locks.
            revoke_token(state.outbound.as_ref(), provider, &tok);
        }
    }
    let removed = match store {
        Store::Ledger(ledger) => run_ledger(state, ledger, false, |d| Ok(json!(d.remove(user_id, provider))))?,
        Store::Pg(pool) => json!(pg_pc::remove_connection(pool, user_id, provider).map_err(AccessErr::Pg)?),
    };
    Ok(private_no_store_response(HttpResponse::json(200, &json!({ "disconnected": removed }))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    const ENC_SECRET: &str = "personal-cloud-test-token-encryption-key-32b";
    const STATE_SECRET: &str = "personal-cloud-test-oauth-state-secret-32b!!";

    struct StubOutbound;
    impl OutboundHttpClient for StubOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            let body = if req.url.contains("oauth2.googleapis.com/token") {
                Bytes::from_static(br#"{"access_token":"tok-fresh","refresh_token":"ref-fresh","token_type":"Bearer","expires_in":3600,"scope":"openid email"}"#)
            } else if req.url.contains("userinfo") {
                Bytes::from_static(br#"{"sub":"google-sub-1","email":"artist@example.test"}"#)
            } else {
                Bytes::new()
            };
            Ok(OutboundResponse { status: 200, headers: vec![], body })
        }
    }

    fn test_env(key: &str) -> Option<String> {
        match key {
            "GOOGLE_DRIVE_OAUTH_CLIENT_ID" => Some("cid-123".into()),
            "GOOGLE_DRIVE_OAUTH_CLIENT_SECRET" => Some("csec-456".into()),
            "PERSONAL_CLOUD_OAUTH_STATE_SECRET" => Some(STATE_SECRET.into()),
            "PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY" => Some(ENC_SECRET.into()),
            "WEB_APP_BASE_URL" => Some("https://www.toonstudio.cloud".into()),
            _ => None,
        }
    }

    #[test]
    fn secret_envelope_and_s2_state_roundtrip_and_tamper_rejection() {
        let ctx = token_context("user-1", "google-drive", "access");
        let env = encrypt_secret("ya29.secret-token", &ctx, ENC_SECRET).expect("enc");
        assert!(env.starts_with("v1.") && env.split('.').count() == 4);
        assert_eq!(decrypt_secret(&env, &ctx, ENC_SECRET).unwrap(), "ya29.secret-token");
        assert!(decrypt_secret(&env, &token_context("user-2", "google-drive", "access"), ENC_SECRET).is_err());
        let mut tampered = env.clone();
        tampered.pop();
        tampered.push(if env.ends_with('A') { 'B' } else { 'A' });
        assert!(decrypt_secret(&tampered, &ctx, ENC_SECRET).is_err());

        let now_ms = 1_785_459_600_000;
        let payload = OAuthStatePayload {
            version: 1, provider: "google-drive".into(), user_id: "user-1".into(),
            nonce: "abcdefghijklmnop12345678".into(), return_to: "/studio?view=storage".into(), issued_at: now_ms,
        };
        let encoded = encode_oauth_state(&payload, STATE_SECRET).expect("state");
        assert!(encoded.starts_with("s2."));
        assert_eq!(verify_oauth_state(&encoded, STATE_SECRET, now_ms + 5_000).unwrap().user_id, "user-1");
        assert!(verify_oauth_state(&encoded, STATE_SECRET, now_ms + 700_000).is_none());
        assert!(verify_oauth_state(&encoded.replace("s2.", "s1."), STATE_SECRET, now_ms).is_none());
    }

    #[test]
    fn start_callback_refresh_and_masking_work_end_to_end() {
        assert_eq!(mask_account_label("artist@example.test"), "ar****@example.test");
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory").with_outbound(Arc::new(StubOutbound));
        let ledger = Mutex::new(PersonalCloudLedger::default());
        let now_ms = 1_785_459_600_000;
        let ctx = RequestContext {
            request_id: "req-1".into(),
            auth_user: Some(VerifiedSession { user_id: "user-1".into(), session_version: 1, expires_at_ms: now_ms + 3_600_000 }),
            auth_source: None,
        };
        let (p, nlp, rq, q) = parse_request_target("/api/personal-cloud/oauth/google-drive/start");
        let start_req = HttpRequest {
            method: HttpMethod::Post, raw_target: "/api/personal-cloud/oauth/google-drive/start".into(),
            path: p, normalized_lower_path: nlp, raw_query: rq, query: q, headers: vec![],
            body: Bytes::from_static(br#"{"returnTo":"/studio?view=storage"}"#),
        };
        let start_res = handle_start(&state, &start_req, &ctx, "google-drive", &test_env, now_ms).expect("start");
        let set_cookie = start_res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("set-cookie")).unwrap().1.as_ref();
        assert!(set_cookie.contains("Path=/api/personal-cloud/oauth"));
        let cookie_val = set_cookie.split(';').next().unwrap().split_once('=').unwrap().1;
        let ResponseBody::Bytes(ref b) = start_res.body else { panic!("bytes"); };
        let start_json: Value = serde_json::from_slice(b).unwrap();
        let auth_url = url::Url::parse(start_json["authorizeUrl"].as_str().unwrap()).unwrap();
        let state_param = auth_url.query_pairs().find(|(k, _)| k == "state").unwrap().1.into_owned();

        let cb_target = format!("/api/personal-cloud/oauth/google-drive/callback?code=c1&state={state_param}");
        let (p2, nlp2, rq2, q2) = parse_request_target(&cb_target);
        let cb_req = HttpRequest {
            method: HttpMethod::Get, raw_target: cb_target, path: p2, normalized_lower_path: nlp2,
            raw_query: rq2, query: q2, headers: vec![("cookie".into(), format!("{OAUTH_COOKIE_NAME}={cookie_val}"))], body: Bytes::new(),
        };
        let cb_res = handle_callback(&state, &ledger, &cb_req, &ctx, "google-drive", &test_env, now_ms + 1_000);
        assert_eq!(cb_res.status, 302);
        assert!(cb_res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("location")).unwrap().1.contains("cloud=connected"));

        let tok_res = handle_access_token(&state, &ledger, &ctx, "google-drive", &test_env, now_ms + 3_550_000).expect("refresh");
        let ResponseBody::Bytes(ref tb) = tok_res.body else { panic!("bytes"); };
        let tok_json: Value = serde_json::from_slice(tb).unwrap();
        assert_eq!(tok_json["accessToken"], "tok-fresh");
        assert_eq!(tok_json["accountLabel"], "ar****@example.test");
    }

    fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }

    fn body_json(res: HttpResponse) -> Value {
        let ResponseBody::Bytes(b) = res.body else { panic!("expected bytes body"); };
        serde_json::from_slice(&b).unwrap()
    }

    fn make_req(method: HttpMethod, target: &str, body: &'static [u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path,
            raw_query, query, headers: vec![], body: Bytes::from_static(body),
        }
    }

    #[test]
    fn pg17_missing_pool_and_closed_port_fail_closed_with_redaction() {
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.rust_pg17_domains.insert("personal-cloud".into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let ledger = Mutex::new(PersonalCloudLedger::default());
        let now_ms = 1_785_459_600_000;
        let auth_ctx = RequestContext {
            request_id: "req-pc-auth".into(),
            auth_user: Some(VerifiedSession { user_id: "user-1".into(), session_version: 1, expires_at_ms: now_ms + 3_600_000 }),
            auth_source: None,
        };
        let anon_ctx = RequestContext { request_id: "req-pc-anon".into(), auth_user: None, auth_source: None };
        let status_req = make_req(HttpMethod::Get, "/api/personal-cloud/status", b"");
        let start_req = make_req(HttpMethod::Post, "/api/personal-cloud/oauth/google-drive/start", b"{}");
        let tok_req = make_req(HttpMethod::Post, "/api/personal-cloud/google-drive/access-token", b"");
        let del_req = make_req(HttpMethod::Delete, "/api/personal-cloud/google-drive", b"");
        for req in [&status_req, &start_req, &tok_req, &del_req] {
            let res = handle(&state, &ledger, req, &auth_ctx).unwrap().unwrap();
            assert_eq!((res.status, header_val(&res, "cache-control")), (503, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
            let body = body_json(res);
            assert_eq!((body["code"].as_str(), body["capability"].as_str()), (Some("DATABASE_UNAVAILABLE"), Some("personal-cloud")));
        }

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
            dsn: format!("{}://pc:s3cr3tPcPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: crate::pg_tls::PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        for (req, segs) in [(&status_req, &["status"][..]), (&tok_req, &["google-drive", "access-token"][..]), (&del_req, &["google-drive"][..])] {
            let res = dispatch_pg17(&state, &pool, req, &auth_ctx, segs, &test_env, now_ms);
            assert_eq!((res.status, header_val(&res, "cache-control")), (503, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
            let body = body_json(res);
            assert_eq!((body["code"].as_str(), body["capability"].as_str()), (Some("DATABASE_UNAVAILABLE"), Some("personal-cloud")));
            let text = body.to_string();
            assert!(!text.contains("s3cr3tPcPw") && !text.contains("postgres://"));
        }

        let bad_json = make_req(HttpMethod::Post, "/api/personal-cloud/oauth/google-drive/start", b"{bad");
        for (req, ctx, segs, status) in [
            (&status_req, &anon_ctx, &["status"][..], 401),
            (&start_req, &auth_ctx, &["oauth", "icloud", "start"][..], 400),
            (&bad_json, &auth_ctx, &["oauth", "google-drive", "start"][..], 400),
            (&tok_req, &auth_ctx, &["icloud", "access-token"][..], 400),
            (&del_req, &auth_ctx, &["icloud"][..], 400),
        ] {
            let res = dispatch_pg17(&state, &pool, req, ctx, segs, &test_env, now_ms);
            assert_eq!((res.status, header_val(&res, "cache-control")), (status, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
        }

        let err_res = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "u:topSecret@db:5432/app SELECT * FROM personal_cloud_connection").into()));
        assert_eq!((err_res.status, header_val(&err_res, "cache-control")), (503, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
        let err_text = body_json(err_res).to_string();
        assert!(!err_text.contains("topSecret") && !err_text.contains("SELECT") && !err_text.contains("postgres://"));

        let up = upstream_failure_response();
        assert_eq!((up.status, header_val(&up, "cache-control")), (502, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
        assert_eq!(body_json(up)["error"], UPSTREAM_ERROR_MESSAGE);
        assert!(!valid_token_envelope(&"a".repeat(31)) && valid_token_envelope(&"a".repeat(32)));
        assert!(valid_token_envelope(&"a".repeat(32_768)) && !valid_token_envelope(&"a".repeat(32_769)));
        assert!(!valid_token_envelope(&" ".repeat(32)) && !valid_token_envelope(&format!("{}\0x", "a".repeat(32))));

        // 대문자 /API/ 프리픽스도 매칭·절단하되 공급자 ID 대소문자는 그대로 보존한다.
        let upper_prefix = make_req(HttpMethod::Get, "/API/personal-cloud/status", b"");
        let upper_res = handle(&state, &ledger, &upper_prefix, &auth_ctx).unwrap().unwrap();
        assert_eq!(upper_res.status, 503);
        let upper_prov = make_req(HttpMethod::Post, "/API/personal-cloud/Google-Drive/access-token", b"");
        let upper_prov_res = dispatch_pg17(&state, &pool, &upper_prov, &auth_ctx, &["Google-Drive", "access-token"], &test_env, now_ms);
        assert_eq!((upper_prov_res.status, header_val(&upper_prov_res, "cache-control")), (400, Some(CACHE_CONTROL_PRIVATE_NO_STORE)));
    }
}
