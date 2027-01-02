#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 조직 SSO(OIDC·SAML 2.0) 공개 로그인 4개 + 관리 8개 HTTP 어댑터.

use std::net::IpAddr;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{
    parse_query_map, percent_encode_component, HttpMethod, HttpRequest, HttpResponse,
};
use crate::pg_rw::auth::sso::{
    create_provider, delete_provider, discover_providers_by_domain, find_or_provision_sso_user,
    get_enabled_provider_for_auth, get_provider_by_id, get_provider_for_metadata,
    list_providers_for_org, revoke_sso_member, update_provider, CreateSsoProviderInput,
    SamlSignatureAlgorithm, SsoProviderKind, SsoVerifiedIdentity, UpdateSsoProviderInput,
};
use crate::pg_rw::PgRwError;
use crate::routes::auth_extended_sso::crypto_x509::{
    clear_sso_flow_cookies, decrypt_client_secret, decrypt_sp_signing_private_key,
    encrypt_client_secret, encrypt_sp_signing_private_key, is_valid_identity, issue_pkce_verifier,
    issue_sso_nonce, issue_sso_state, normalize_cert_pem, normalize_sp_signing_private_key_pem,
    pkce_code_challenge, read_sso_cookie, require_encryption_key, resolve_encryption_key,
    set_sso_flow_cookie, sso_nonce_cookie_name, sso_state_cookie_name, sso_verifier_cookie_name,
    verify_browser_bound_sso_state, verify_sp_signing_key_pair,
};
use crate::routes::auth_extended_sso::oidc::{
    build_oidc_authorize_url, discover_oidc_configuration, exchange_oidc_code,
    verify_oidc_id_token, OidcCodeExchangeInput, VerifyOidcIdTokenInput,
};
use crate::routes::auth_extended_sso::saml::{
    build_saml_login_url, build_saml_sp_metadata, parse_saml_idp_metadata,
    saml_base_url_from_callback_url, verify_saml_response, SamlProviderConfig,
};
use crate::routes::auth_extended_sso::{resolve_sso_callback_url, resolve_web_base};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::http::{
    apply_session_cookie_raw, map_pg_rw_err, no_store_error, no_store_json, pg_rw_pool,
    source_ip_string,
};
use super::rate_limit::{
    AuthRateLimitAction, AuthRateLimitDecision, AuthRateLimitSubjectKind, AuthRateLimiter,
};
use super::{AUTH_RATE_LIMITED_MSG, AUTH_RATE_LIMIT_SATURATED_MSG};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateProviderBody {
    #[serde(default = "default_kind_oidc")]
    kind: String,
    display_name: String,
    issuer: String,
    client_id: Option<String>,
    client_secret: Option<String>,
    saml_sso_url: Option<String>,
    saml_certificate: Option<String>,
    saml_sign_authn_request: Option<bool>,
    saml_signature_algorithm: Option<String>,
    saml_signing_private_key: Option<String>,
    saml_signing_certificate: Option<String>,
    allowed_domains: Vec<String>,
    auto_provision: bool,
    require_sso: bool,
    enabled: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct UpdateProviderBody {
    #[serde(default = "default_kind_oidc")]
    kind: String,
    display_name: String,
    client_id: Option<String>,
    client_secret: Option<String>,
    saml_sso_url: Option<String>,
    saml_certificate: Option<String>,
    saml_sign_authn_request: Option<bool>,
    saml_signature_algorithm: Option<String>,
    saml_signing_private_key: Option<String>,
    saml_signing_certificate: Option<String>,
    allowed_domains: Vec<String>,
    auto_provision: bool,
    require_sso: bool,
    enabled: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ParseMetadataBody {
    metadata_xml: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RevokeMemberBody {
    user_id: String,
}

fn default_kind_oidc() -> String { "oidc".to_string() }

#[derive(Serialize)]
struct ProvidersEnvelope<'a, T: Serialize> {
    providers: &'a [T],
}

fn private_no_store_json(status: u16, value: &impl Serialize) -> HttpResponse {
    let mut res = no_store_json(status, value);
    res.set_header("Cache-Control", "private, no-store");
    res
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    (s.len() >= prefix.len() && s[..prefix.len()].eq_ignore_ascii_case(prefix)).then(|| &s[prefix.len()..])
}

fn strip_suffix_ci<'a>(s: &'a str, suffix: &str) -> Option<&'a str> {
    (s.len() >= suffix.len() && s[s.len() - suffix.len()..].eq_ignore_ascii_case(suffix))
        .then(|| &s[..s.len() - suffix.len()])
}

fn parse_strict_body<T: serde::de::DeserializeOwned>(req: &HttpRequest) -> Result<T, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| no_store_error(400, json!({ "error": "요청 본문 형식이 올바르지 않아요." })))
}

fn fail_redirect(web_base: &str, code: &str, is_prod: bool, saml_same_site_none: bool) -> HttpResponse {
    let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#error={}", percent_encode_component(code)));
    clear_sso_flow_cookies(&mut res, is_prod, saml_same_site_none);
    res
}

fn check_sso_rl(
    limiter: &AuthRateLimiter,
    namespace: &str,
    ip: &str,
    subject: &str,
    now_ms: u64,
) -> AuthRateLimitDecision {
    let trimmed_ip = ip.trim();
    let norm_ip = if trimmed_ip.is_empty() { "unknown" } else { trimmed_ip };
    let ip_key = format!("{namespace}{norm_ip}");
    let trimmed_subject = subject.trim();
    if trimmed_subject.is_empty() {
        return limiter.check_subjects_at(
            AuthRateLimitAction::OauthGoogleIdtoken,
            &[(AuthRateLimitSubjectKind::Ip, &ip_key)],
            now_ms,
        );
    }
    let subject_key = format!("{namespace}{trimmed_subject}");
    limiter.check_subjects_at(
        AuthRateLimitAction::OauthGoogleIdtoken,
        &[
            (AuthRateLimitSubjectKind::Ip, &ip_key),
            (AuthRateLimitSubjectKind::Account, &subject_key),
        ],
        now_ms,
    )
}

fn sso_discover_rl_err(decision: AuthRateLimitDecision) -> Option<ApiError> {
    match decision {
        AuthRateLimitDecision::Accepted { .. } => None,
        AuthRateLimitDecision::RateLimited { .. } => {
            Some(no_store_error(429, json!({ "error": AUTH_RATE_LIMITED_MSG })))
        }
        AuthRateLimitDecision::Saturated => {
            Some(no_store_error(503, json!({ "error": AUTH_RATE_LIMIT_SATURATED_MSG })))
        }
    }
}

fn sso_saturated_response() -> HttpResponse {
    no_store_json(503, &json!({ "error": AUTH_RATE_LIMIT_SATURATED_MSG }))
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    client_ip: Option<IpAddr>,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.as_str();
    let ip = source_ip_string(client_ip);
    let now_ms = unix_timestamp_ms();
    if lower == "/api/auth/sso/discover" && req.method == HttpMethod::Get {
        return discover(req, state, &ip, now_ms).map(Some);
    }
    if lower.starts_with("/api/auth/sso/") {
        let rest = strip_prefix_ci(&req.path, "/api/auth/sso/").unwrap_or("");
        if let Some(pid) = strip_suffix_ci(rest, "/start") {
            if !pid.contains('/') && req.method == HttpMethod::Get {
                return Ok(Some(start_sso(pid, req, state, &ip, now_ms)));
            }
        } else if let Some(pid) = strip_suffix_ci(rest, "/callback") {
            if !pid.contains('/') {
                return match req.method {
                    HttpMethod::Get => Ok(Some(oidc_callback(pid, req, state, &ip, now_ms))),
                    HttpMethod::Post => Ok(Some(saml_callback(pid, req, state, &ip, now_ms))),
                    _ => Ok(None),
                };
            }
        }
        return Ok(None);
    }
    if lower.starts_with("/api/production/organizations/") {
        if let Some(rest) = strip_prefix_ci(&req.path, "/api/production/organizations/") {
            return handle_management(rest, req, ctx, state);
        }
    }
    Ok(None)
}

fn discover(req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let pool = pg_rw_pool(state)?;
    let email = req.query_first("email").unwrap_or("").trim().to_ascii_lowercase();
    if let Some(err) = sso_discover_rl_err(check_sso_rl(
        &state.auth_rate_limiter,
        "sso-discover:",
        ip,
        &email,
        now_ms,
    )) {
        return Err(err);
    }
    let providers = discover_providers_by_domain(pool, &email).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &ProvidersEnvelope { providers: &providers }))
}

fn start_sso(pid: &str, req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> HttpResponse {
    let web_base = resolve_web_base(req, &state.config);
    let fail = |c: &str| HttpResponse::redirect(&format!("{web_base}/auth/callback#error={}", percent_encode_component(c)));
    let Some(pool) = state.pg_rw.as_deref() else { return fail("sso_unavailable"); };
    if !is_valid_identity(pid) { return fail("sso_unavailable"); }
    match check_sso_rl(&state.auth_rate_limiter, "sso-start:", ip, pid, now_ms) {
        AuthRateLimitDecision::Accepted { .. } => {}
        AuthRateLimitDecision::RateLimited { .. } => return fail("sso_rate_limited"),
        AuthRateLimitDecision::Saturated => return sso_saturated_response(),
    }
    let Ok(Some(prov)) = get_enabled_provider_for_auth(pool, pid) else { return fail("sso_unavailable"); };
    let Ok(signed_state) = issue_sso_state(&prov.id, &state.config, now_ms) else { return fail("sso_unavailable"); };
    let (callback_uri, is_prod) = (resolve_sso_callback_url(&prov.id, &state.config), state.config.is_production());

    if prov.kind == SsoProviderKind::Saml {
        let (Some(sso_url), Some(cert)) = (prov.saml_sso_url, prov.saml_certificate) else { return fail("sso_unavailable"); };
        let Some(base_url) = saml_base_url_from_callback_url(&callback_uri) else { return fail("sso_unavailable"); };
        let signing_private_key = if prov.saml_sign_authn_request {
            let (Some(ct), Some(key)) = (prov.saml_signing_private_key_ciphertext.as_deref(), resolve_encryption_key()) else {
                return fail("sso_unavailable");
            };
            let Ok(pem) = decrypt_sp_signing_private_key(ct, &key) else { return fail("sso_unavailable"); };
            Some(pem)
        } else { None };
        let saml_cfg = SamlProviderConfig {
            id: prov.id, issuer: prov.issuer, saml_sso_url: sso_url, saml_certificate: cert,
            sign_authn_request: prov.saml_sign_authn_request,
            signature_algorithm: prov.saml_signature_algorithm.as_str().to_string(),
            signing_private_key, signing_certificate: prov.saml_signing_certificate,
        };
        let Ok(mut cache) = state.auth_extended.sso.saml_cache.lock() else { return fail("sso_unavailable"); };
        let Ok(authorize_url) = build_saml_login_url(&saml_cfg, &base_url, &signed_state, &mut cache, now_ms) else {
            return fail("sso_unavailable");
        };
        drop(cache);
        let mut res = HttpResponse::redirect(&authorize_url);
        set_sso_flow_cookie(&mut res, sso_state_cookie_name(is_prod), &signed_state, is_prod, "None");
        return res;
    }

    let (Some(client_id), Some(_)) = (prov.client_id.as_deref(), prov.client_secret_ciphertext.as_deref()) else {
        return fail("sso_unavailable");
    };
    let Ok(discovery) = discover_oidc_configuration(&prov.issuer, state.outbound.as_ref()) else { return fail("sso_unavailable"); };
    let (Ok(nonce), Ok(verifier)) = (issue_sso_nonce(), issue_pkce_verifier()) else { return fail("sso_unavailable"); };
    let authorize_url = build_oidc_authorize_url(&discovery, client_id, &callback_uri, &signed_state, &nonce, &pkce_code_challenge(&verifier));
    let mut res = HttpResponse::redirect(&authorize_url);
    set_sso_flow_cookie(&mut res, sso_state_cookie_name(is_prod), &signed_state, is_prod, "Lax");
    set_sso_flow_cookie(&mut res, sso_nonce_cookie_name(is_prod), &nonce, is_prod, "Lax");
    set_sso_flow_cookie(&mut res, sso_verifier_cookie_name(is_prod), &verifier, is_prod, "Lax");
    res
}

fn oidc_callback(pid: &str, req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> HttpResponse {
    let (web_base, is_prod) = (resolve_web_base(req, &state.config), state.config.is_production());
    let fail = |c: &str| fail_redirect(&web_base, c, is_prod, false);
    let Some(pool) = state.pg_rw.as_deref() else { return fail("sso_unavailable"); };
    if !is_valid_identity(pid) { return fail("sso_unavailable"); }
    match check_sso_rl(&state.auth_rate_limiter, "sso-oidc-cb:", ip, pid, now_ms) {
        AuthRateLimitDecision::Accepted { .. } => {}
        AuthRateLimitDecision::RateLimited { .. } => return fail("sso_rate_limited"),
        AuthRateLimitDecision::Saturated => return sso_saturated_response(),
    }
    if let Some(raw_err) = req.query_first("error") {
        let safe = if (1..=80).contains(&raw_err.len())
            && raw_err.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        { raw_err } else { "provider_error" };
        return fail(&format!("sso_{safe}"));
    }
    let code = req.query_first("code").unwrap_or("");
    if code.is_empty() || code.len() > 8_192 { return fail("sso_no_code"); }
    let expected_state = read_sso_cookie(req, sso_state_cookie_name(is_prod)).unwrap_or_default();
    let nonce = read_sso_cookie(req, sso_nonce_cookie_name(is_prod)).unwrap_or_default();
    let verifier = read_sso_cookie(req, sso_verifier_cookie_name(is_prod)).unwrap_or_default();
    let param_state = req.query_first("state").unwrap_or("");
    if expected_state.is_empty() || nonce.is_empty() || verifier.is_empty()
        || !verify_browser_bound_sso_state(param_state, &expected_state, pid, &state.config, now_ms)
    { return fail("sso_bad_state"); }
    let Ok(Some(prov)) = get_enabled_provider_for_auth(pool, pid) else { return fail("sso_provider_unavailable"); };
    if prov.kind == SsoProviderKind::Saml { return fail("sso_provider_unavailable"); }
    let (Some(client_id), Some(secret_ct)) = (prov.client_id.as_deref(), prov.client_secret_ciphertext.as_deref()) else {
        return fail("sso_sso_not_configured");
    };
    let discovery = match discover_oidc_configuration(&prov.issuer, state.outbound.as_ref()) {
        Ok(d) => d, Err(e) => return fail(&format!("sso_{}", e.code)),
    };
    let Some(enc_key) = resolve_encryption_key() else { return fail("sso_sso_not_configured"); };
    let Ok(client_secret) = decrypt_client_secret(secret_ct, &enc_key) else { return fail("sso_sso_not_configured"); };
    let callback_uri = resolve_sso_callback_url(&prov.id, &state.config);
    let id_token = match exchange_oidc_code(
        &OidcCodeExchangeInput { token_endpoint: &discovery.token_endpoint, client_id, client_secret: &client_secret, code, redirect_uri: &callback_uri, code_verifier: &verifier },
        state.outbound.as_ref(),
    ) { Ok(t) => t, Err(e) => return fail(&format!("sso_{}", e.code)) };
    let id = match verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &id_token, issuer: &prov.issuer, audience: client_id, nonce: Some(&nonce), jwks_uri: &discovery.jwks_uri, now_ms },
        &state.auth_extended.sso.jwks_cache, state.outbound.as_ref(),
    ) { Ok(v) => v, Err(e) => return fail(&format!("sso_{}", e.code)) };
    finish_sso_login(pool, &prov.id, &state.config, &web_base, is_prod, false, SsoVerifiedIdentity {
        subject: id.sub, email: id.email, name: id.name, picture: id.picture,
    })
}

fn saml_callback(pid: &str, req: &HttpRequest, state: &CoreState, ip: &str, now_ms: u64) -> HttpResponse {
    let (web_base, is_prod) = (resolve_web_base(req, &state.config), state.config.is_production());
    let fail = |c: &str| fail_redirect(&web_base, c, is_prod, true);
    let Some(pool) = state.pg_rw.as_deref() else { return fail("sso_unavailable"); };
    if !is_valid_identity(pid) { return fail("sso_unavailable"); }
    match check_sso_rl(&state.auth_rate_limiter, "sso-saml-cb:", ip, pid, now_ms) {
        AuthRateLimitDecision::Accepted { .. } => {}
        AuthRateLimitDecision::RateLimited { .. } => return fail("sso_rate_limited"),
        AuthRateLimitDecision::Saturated => return sso_saturated_response(),
    }
    let form = std::str::from_utf8(&req.body).map(parse_query_map).unwrap_or_default();
    let saml_b64 = form.get("SAMLResponse").and_then(|v| v.first()).map(String::as_str).unwrap_or("");
    let relay_state = form.get("RelayState").and_then(|v| v.first()).map(String::as_str).unwrap_or("");
    if saml_b64.is_empty() || saml_b64.len() > 65_536 { return fail("sso_no_response"); }
    let expected_state = read_sso_cookie(req, sso_state_cookie_name(is_prod)).unwrap_or_default();
    if !verify_browser_bound_sso_state(relay_state, &expected_state, pid, &state.config, now_ms) {
        return fail("sso_bad_state");
    }
    let Ok(Some(prov)) = get_enabled_provider_for_auth(pool, pid) else { return fail("sso_provider_unavailable"); };
    if prov.kind != SsoProviderKind::Saml { return fail("sso_provider_unavailable"); }
    let (Some(sso_url), Some(cert)) = (prov.saml_sso_url, prov.saml_certificate) else { return fail("sso_provider_unavailable"); };
    let callback_uri = resolve_sso_callback_url(&prov.id, &state.config);
    let Some(base_url) = saml_base_url_from_callback_url(&callback_uri) else { return fail("sso_provider_unavailable"); };
    let saml_cfg = SamlProviderConfig {
        id: prov.id.clone(), issuer: prov.issuer, saml_sso_url: sso_url, saml_certificate: cert,
        sign_authn_request: false, signature_algorithm: prov.saml_signature_algorithm.as_str().to_string(),
        signing_private_key: None, signing_certificate: None,
    };
    let verified = {
        let Ok(mut cache) = state.auth_extended.sso.saml_cache.lock() else { return fail("sso_provider_error"); };
        match verify_saml_response(&saml_cfg, &base_url, saml_b64, &mut cache, now_ms, true) {
            Ok(id) => id, Err(e) => return fail(&format!("sso_{}", e.code)),
        }
    };
    finish_sso_login(pool, &prov.id, &state.config, &web_base, is_prod, true, SsoVerifiedIdentity {
        subject: verified.name_id, email: verified.email, name: verified.name, picture: None,
    })
}

fn finish_sso_login(
    pool: &crate::pg_rw::PgRwPool,
    provider_id: &str,
    config: &crate::config::ServerConfig,
    web_base: &str,
    is_prod: bool,
    saml_same_site_none: bool,
    identity: SsoVerifiedIdentity,
) -> HttpResponse {
    match find_or_provision_sso_user(pool, provider_id, &identity) {
        Ok(outcome) => {
            let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#session=1"));
            clear_sso_flow_cookies(&mut res, is_prod, saml_same_site_none);
            if apply_session_cookie_raw(&mut res, &outcome.user_id, outcome.session_version, config).is_err() {
                let mut err = HttpResponse::json(503, &serde_json::json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
                err.set_static_header("Cache-Control", "private, no-store, max-age=0");
                clear_sso_flow_cookies(&mut err, is_prod, saml_same_site_none);
                return err;
            }
            res
        }
        Err(PgRwError::Forbidden(_)) => fail_redirect(web_base, "sso_account_blocked", is_prod, saml_same_site_none),
        Err(PgRwError::Conflict { code, .. }) => {
            let slug = code.as_deref().unwrap_or("failed").to_ascii_lowercase();
            fail_redirect(web_base, &format!("sso_{slug}"), is_prod, saml_same_site_none)
        }
        Err(_) => fail_redirect(web_base, "sso_failed", is_prod, saml_same_site_none),
    }
}

fn handle_management(
    rest: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs: Vec<&str> = rest.split('/').collect();
    if segs.len() < 3 || !segs[1].eq_ignore_ascii_case("sso") { return Ok(None); }
    let pool = pg_rw_pool(state)?;
    let Some(principal) = &ctx.auth_user else {
        return Err(no_store_error(403, json!({ "error": "로그인이 필요해요." })));
    };
    let actor_id = principal.user_id.as_str();
    let org_id = segs[0].trim();
    if !is_valid_identity(org_id) {
        return Err(no_store_error(400, json!({ "error": "조직 ID 형식이 올바르지 않아요." })));
    }
    let sub2 = segs[2].to_ascii_lowercase();
    match (&req.method, segs.len(), sub2.as_str()) {
        (HttpMethod::Get, 3, "providers") => {
            let providers = list_providers_for_org(pool, actor_id, org_id).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(200, &ProvidersEnvelope { providers: &providers })))
        }
        (HttpMethod::Get, 4, "providers") => {
            let detail = get_provider_by_id(pool, actor_id, org_id, segs[3].trim()).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(200, &detail)))
        }
        (HttpMethod::Post, 3, "providers") => {
            let input: CreateProviderBody = parse_strict_body(req)?;
            let kind = SsoProviderKind::parse(&input.kind).map_err(map_pg_rw_err)?;
            let sig_alg = input.saml_signature_algorithm.as_deref().map(SamlSignatureAlgorithm::parse).transpose().map_err(map_pg_rw_err)?;
            let secret_ct = encrypt_optional_secret(input.client_secret.as_deref())?;
            let (pk_ct, sign_cert) = encrypt_optional_saml_signing(input.saml_signing_private_key.as_deref(), input.saml_signing_certificate.as_deref())?;
            let created = create_provider(pool, actor_id, org_id, &CreateSsoProviderInput {
                kind, display_name: input.display_name, issuer: input.issuer,
                client_id: input.client_id, client_secret_ciphertext: secret_ct,
                saml_sso_url: input.saml_sso_url, saml_certificate: input.saml_certificate,
                saml_sign_authn_request: input.saml_sign_authn_request.unwrap_or(false),
                saml_signature_algorithm: sig_alg, saml_signing_private_key_ciphertext: pk_ct,
                saml_signing_certificate: sign_cert, allowed_domains: input.allowed_domains,
                auto_provision: input.auto_provision, require_sso: input.require_sso, enabled: input.enabled,
            }).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(201, &created)))
        }
        (HttpMethod::Patch, 4, "providers") => {
            let input: UpdateProviderBody = parse_strict_body(req)?;
            let kind = SsoProviderKind::parse(&input.kind).map_err(map_pg_rw_err)?;
            let sig_alg = input.saml_signature_algorithm.as_deref().map(SamlSignatureAlgorithm::parse).transpose().map_err(map_pg_rw_err)?;
            let secret_ct = encrypt_optional_secret(input.client_secret.as_deref())?;
            let (pk_ct, sign_cert) = encrypt_optional_saml_signing(input.saml_signing_private_key.as_deref(), input.saml_signing_certificate.as_deref())?;
            let updated = update_provider(pool, actor_id, org_id, segs[3].trim(), &UpdateSsoProviderInput {
                kind, display_name: input.display_name, client_id: input.client_id,
                client_secret_ciphertext: secret_ct, saml_sso_url: input.saml_sso_url,
                saml_certificate: input.saml_certificate, saml_sign_authn_request: input.saml_sign_authn_request,
                saml_signature_algorithm: sig_alg, saml_signing_private_key_ciphertext: pk_ct,
                saml_signing_certificate: sign_cert, allowed_domains: input.allowed_domains,
                auto_provision: input.auto_provision, require_sso: input.require_sso, enabled: input.enabled,
            }).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(200, &updated)))
        }
        (HttpMethod::Delete, 4, "providers") => {
            let deleted = delete_provider(pool, actor_id, org_id, segs[3].trim()).map_err(map_pg_rw_err)?;
            if !deleted { return Err(no_store_error(404, json!({ "error": "SSO 제공자를 찾을 수 없어요." }))); }
            Ok(Some(private_no_store_json(200, &crate::http_types::json_deleted(true))))
        }
        (HttpMethod::Get, 5, "providers") if segs[4].eq_ignore_ascii_case("saml-metadata") => {
            let pid = segs[3].trim();
            let Some(prov) = get_provider_for_metadata(pool, actor_id, org_id, pid).map_err(map_pg_rw_err)? else {
                return Err(no_store_error(404, json!({ "error": "SAML 제공자를 찾을 수 없어요." })));
            };
            if prov.kind != SsoProviderKind::Saml
                || prov.saml_sso_url.is_none()
                || prov.saml_certificate.is_none()
            {
                return Err(no_store_error(404, json!({ "error": "SAML 제공자를 찾을 수 없어요." })));
            }
            let callback_url = resolve_sso_callback_url(pid, &state.config);
            let base_url = saml_base_url_from_callback_url(&callback_url)
                .ok_or_else(|| no_store_error(404, json!({ "error": "SAML 제공자를 찾을 수 없어요." })))?;
            let signing_cert = if prov.saml_sign_authn_request {
                let (Some(ct), Some(cert)) = (prov.saml_signing_private_key_ciphertext.as_deref(), prov.saml_signing_certificate.as_deref()) else {
                    return Err(no_store_error(404, json!({ "error": "SAML 제공자를 찾을 수 없어요." })));
                };
                let key = require_encryption_key()?;
                let priv_pem = decrypt_sp_signing_private_key(ct, &key)
                    .map_err(|_| no_store_error(503, json!({ "error": "SP 서명 개인키를 복호화하지 못했어요." })))?;
                if !verify_sp_signing_key_pair(&priv_pem, cert) {
                    return Err(no_store_error(404, json!({ "error": "SAML 제공자를 찾을 수 없어요." })));
                }
                Some(cert)
            } else { None };
            Ok(Some(private_no_store_json(200, &json!({ "metadataXml": build_saml_sp_metadata(pid, &base_url, signing_cert) }))))
        }
        (HttpMethod::Post, 4, "saml-metadata") if segs[3].eq_ignore_ascii_case("parse") => {
            let _ = list_providers_for_org(pool, actor_id, org_id).map_err(map_pg_rw_err)?;
            let input: ParseMetadataBody = parse_strict_body(req)?;
            if input.metadata_xml.is_empty() || input.metadata_xml.len() > 65_536 {
                return Err(no_store_error(400, json!({ "error": "유효한 SAML 메타데이터 XML이 필요해요." })));
            }
            match parse_saml_idp_metadata(&input.metadata_xml) {
                Ok(p) => Ok(Some(private_no_store_json(200, &json!({ "ok": true, "entityId": p.entity_id, "ssoUrl": p.sso_url, "certificate": p.certificate })))),
                Err(reason) => Err(no_store_error(400, json!({ "statusCode": 400, "error": "Bad Request", "message": reason, "reason": reason }))),
            }
        }
        (HttpMethod::Post, 3, "revoke-member") => {
            let input: RevokeMemberBody = parse_strict_body(req)?;
            let out = revoke_sso_member(pool, actor_id, org_id, input.user_id.trim()).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(200, &json!({ "revokedCount": out.revoked_links }))))
        }
        _ => Ok(None),
    }
}

fn encrypt_optional_secret(raw: Option<&str>) -> Result<Option<String>, ApiError> {
    let Some(secret) = raw else { return Ok(None); };
    if secret.is_empty() || secret.len() > 500 {
        return Err(no_store_error(400, json!({ "error": "입력값 길이가 올바르지 않아요." })));
    }
    let key = require_encryption_key()?;
    encrypt_client_secret(secret, &key)
        .map(Some)
        .map_err(|_| no_store_error(503, json!({ "error": "시크릿 암호화에 실패했어요." })))
}

fn encrypt_optional_saml_signing(
    raw_key: Option<&str>,
    raw_cert: Option<&str>,
) -> Result<(Option<String>, Option<String>), ApiError> {
    if raw_key.is_some() != raw_cert.is_some() {
        return Err(no_store_error(409, json!({ "error": "SP 서명 개인키와 인증서는 함께 입력해 주세요." })));
    }
    let (Some(k), Some(c)) = (raw_key, raw_cert) else { return Ok((None, None)); };
    if k.is_empty() || k.len() > 8_192 || c.trim().is_empty() || c.trim().len() > 8_192 {
        return Err(no_store_error(400, json!({ "error": "SP 서명 키 또는 인증서 길이가 올바르지 않아요." })));
    }
    let (Some(pk), Some(cert)) = (normalize_sp_signing_private_key_pem(k), normalize_cert_pem(c)) else {
        return Err(no_store_error(409, json!({ "error": "SP 서명 개인키와 인증서가 올바르지 않거나 같은 키 쌍이 아니에요." })));
    };
    if !verify_sp_signing_key_pair(&pk, &cert) {
        return Err(no_store_error(409, json!({ "error": "SP 서명 개인키와 인증서가 올바르지 않거나 같은 키 쌍이 아니에요." })));
    }
    let enc_key = require_encryption_key()?;
    let ct = encrypt_sp_signing_private_key(&pk, &enc_key)
        .map_err(|_| no_store_error(503, json!({ "error": "SP 서명 개인키 암호화에 실패했어요." })))?;
    Ok((Some(ct), Some(cert)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sso_rate_limit_isolates_route_namespaces_and_distinguishes_saturated_503() {
        let limiter = AuthRateLimiter::new();
        for _ in 0..AuthRateLimitAction::OauthGoogleIdtoken.limit() {
            assert!(check_sso_rl(&limiter, "sso-discover:", "203.0.113.10", "p1", 1_000).is_accepted());
        }
        assert!(matches!(
            check_sso_rl(&limiter, "sso-discover:", "203.0.113.10", "p1", 1_000),
            AuthRateLimitDecision::RateLimited { .. }
        ));
        for ns in ["sso-start:", "sso-oidc-cb:", "sso-saml-cb:"] {
            assert!(check_sso_rl(&limiter, ns, "203.0.113.10", "p1", 1_000).is_accepted(), "{ns}");
        }

        let sat_limiter = AuthRateLimiter::with_options(2, 60_000).unwrap();
        assert!(check_sso_rl(&sat_limiter, "sso-discover:", "203.0.113.10", "", 1_000).is_accepted());
        assert_eq!(sat_limiter.identity_count(), 1);
        assert!(check_sso_rl(&sat_limiter, "sso-start:", "203.0.113.10", "", 1_000).is_accepted());
        assert_eq!(sat_limiter.identity_count(), 2);
        assert_eq!(
            check_sso_rl(&sat_limiter, "sso-oidc-cb:", "203.0.113.10", "", 1_000),
            AuthRateLimitDecision::Saturated
        );

        assert!(sso_discover_rl_err(AuthRateLimitDecision::Accepted { remaining_ttl_ms: 1 }).is_none());
        let rl_err = sso_discover_rl_err(AuthRateLimitDecision::RateLimited { remaining_ttl_ms: 1 }).unwrap();
        assert_eq!(rl_err.status, 429);
        assert!(rl_err.headers.iter().any(|(k, v)| k == "Cache-Control" && v.contains("no-store")));

        let sat_err = sso_discover_rl_err(AuthRateLimitDecision::Saturated).unwrap();
        assert_eq!(sat_err.status, 503);
        assert!(sat_err.headers.iter().any(|(k, v)| k == "Cache-Control" && v.contains("no-store")));

        let sat_res = sso_saturated_response();
        assert_eq!(sat_res.status, 503);
        assert!(sat_res.headers.iter().any(|(k, v)| k == "Cache-Control" && v.contains("no-store")));
    }
}
