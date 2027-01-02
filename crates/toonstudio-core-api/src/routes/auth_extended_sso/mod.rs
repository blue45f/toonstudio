#![forbid(unsafe_code)]
//! 조직 SSO 관리(`/api/production/organizations/:orgId/sso/*`) 및 로그인(`/api/auth/sso/*`) 모듈.

pub mod crypto_x509;
mod login_complete;
mod management;
pub mod oidc;
pub mod saml;
pub mod saml_xmldsig;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_rollback;
#[cfg(test)]
mod tests_security;

use std::collections::HashMap;
use std::sync::{Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{
    parse_query_map, percent_encode_component, HttpMethod, HttpRequest, HttpResponse,
};
use crate::outbound_http::{OutboundHttpClient, SystemOutboundHttpClient};
use crate::routes::auth_extended::AuthExtendedState;
use crate::routes::production_collaboration::ledger::ProductionCollaborationLedger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crypto_x509::{
    decrypt_client_secret, decrypt_sp_signing_private_key, is_valid_identity,
    issue_pkce_verifier, issue_sso_nonce, issue_sso_state, pkce_code_challenge,
    read_sso_cookie, resolve_encryption_key, set_sso_flow_cookie, sso_nonce_cookie_name,
    sso_state_cookie_name, sso_verifier_cookie_name, verify_browser_bound_sso_state,
};
use login_complete::{fail_clear_cookies, finish_login_redirect, VerifiedIdentity};
use oidc::{
    build_oidc_authorize_url, discover_oidc_configuration, exchange_oidc_code, sso_domain_of_email,
    sso_issuer_host, verify_oidc_id_token, OidcCodeExchangeInput, OidcJwksCache,
    VerifyOidcIdTokenInput,
};
use saml::{
    build_saml_login_url, saml_base_url_from_callback_url, verify_saml_response,
    SamlProviderConfig, SamlReplayCache,
};

const SSO_RATE_LIMIT_MAX: usize = 30;
const SSO_RATE_LIMIT_WINDOW_MS: u64 = 10 * 60_000;
const LIMIT_MEMBERS_PER_ORG: usize = 50;
const MAX_AUDIT_ENTRIES: usize = 5_000;

fn default_saml_sig_alg() -> String { "rsa-sha256".to_string() }
fn default_true() -> bool { true }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationSsoProviderRecord {
    pub id: String,
    pub organization_id: String,
    pub kind: String,
    pub display_name: String,
    pub issuer: String,
    pub client_id: Option<String>,
    pub client_secret_ciphertext: Option<String>,
    pub saml_sso_url: Option<String>,
    pub saml_certificate: Option<String>,
    #[serde(default)]
    pub saml_sign_authn_request: bool,
    #[serde(default = "default_saml_sig_alg")]
    pub saml_signature_algorithm: String,
    pub saml_signing_private_key_ciphertext: Option<String>,
    pub saml_signing_certificate: Option<String>,
    pub allowed_domains: Vec<String>,
    #[serde(default)]
    pub auto_provision: bool,
    #[serde(default)]
    pub require_sso: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SsoAuditEntry {
    pub organization_id: String,
    pub actor_user_id: String,
    pub action: String,
    pub target_id: String,
    pub revision: i64,
    pub created_at: String,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct OrganizationSsoInner {
    #[serde(default)]
    pub(super) providers: HashMap<String, OrganizationSsoProviderRecord>,
    #[serde(default, with = "super::domain_store::pairs")]
    pub(super) sso_accounts: HashMap<(String, String), String>,
    #[serde(default)]
    pub(super) audits: Vec<SsoAuditEntry>,
}

impl OrganizationSsoInner {
    pub(super) fn append_audit(&mut self, organization_id: &str, actor_user_id: &str, action: &str, target_id: &str, revision: i64, created_at: &str) {
        if self.audits.len() >= MAX_AUDIT_ENTRIES {
            let drain = self.audits.len() - MAX_AUDIT_ENTRIES + 1;
            self.audits.drain(0..drain);
        }
        self.audits.push(SsoAuditEntry {
            organization_id: organization_id.into(), actor_user_id: actor_user_id.into(),
            action: action.into(), target_id: target_id.into(), revision, created_at: created_at.into(),
        });
    }
}

#[derive(Default)]
pub struct OrganizationSsoState {
    pub(super) inner: RwLock<OrganizationSsoInner>,
    pub(crate) saml_cache: Mutex<SamlReplayCache>,
    pub(crate) jwks_cache: OidcJwksCache,
}

impl OrganizationSsoState {
    pub(super) fn snapshot(&self) -> Result<Value, super::domain_store::StoreError> {
        serde_json::to_value(&self.inner).map_err(|_| super::domain_store::StoreError)
    }

    pub(super) fn restore(&self, value: Value) -> Result<(), super::domain_store::StoreError> {
        use super::domain_store::StoreError;
        *self.inner.write().map_err(|_| StoreError)? =
            serde_json::from_value(value).map_err(|_| StoreError)?;
        Ok(())
    }

    pub(super) fn restore_inner(
        &self,
        inner: OrganizationSsoInner,
    ) -> Result<(), super::domain_store::StoreError> {
        *self.inner.write().map_err(|_| super::domain_store::StoreError)? = inner;
        Ok(())
    }

    /// 주어진 조직 ID 집합 중 하나라도 활성 `requireSso` 제공자를 갖고 있으면 `true`.
    pub fn any_org_requires_sso(&self, org_ids: &[String]) -> bool {
        if org_ids.is_empty() {
            return false;
        }
        self.inner.read().is_ok_and(|g| {
            g.providers
                .values()
                .any(|p| p.enabled && p.require_sso && org_ids.iter().any(|id| id == &p.organization_id))
        })
    }

    pub fn insert_provider_for_test(&self, rec: OrganizationSsoProviderRecord) {
        if let Ok(mut g) = self.inner.write() {
            g.providers.insert(rec.id.clone(), rec);
        }
    }

    pub fn seed_saml_request_id_for_test(&self, provider_id: &str, request_id: &str) {
        if let Ok(mut cache) = self.saml_cache.lock() {
            cache.save_request(provider_id, request_id, unix_timestamp_ms());
        }
    }

    pub fn clear_runtime_caches_for_test(&self) {
        if let Ok(mut cache) = self.saml_cache.lock() {
            cache.clear();
        }
        self.jwks_cache.clear();
    }

    pub fn audit_entries(&self) -> Vec<SsoAuditEntry> {
        self.inner.read().map(|g| g.audits.clone()).unwrap_or_default()
    }
}

pub(super) struct SsoRuntime<'a> {
    pub config: &'a ServerConfig,
    pub storage: &'a dyn CoreStorage,
    pub sso: &'a OrganizationSsoState,
    pub auth_ext: Option<&'a AuthExtendedState>,
    pub org_ledger: Option<&'a Mutex<ProductionCollaborationLedger>>,
    pub core: Option<&'a CoreState>,
    pub outbound: &'a dyn OutboundHttpClient,
}

pub fn handle_with_core(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    dispatch(req, ctx, &SsoRuntime {
        config: &state.config, storage: state.storage.as_ref(), sso: &state.auth_extended.sso,
        auth_ext: Some(state.auth_extended.as_ref()), org_ledger: Some(&state.production_collaboration),
        core: Some(state), outbound: state.outbound.as_ref(),
    })
}

/// `auth_extended::handle` 하위 호환 엔트리포인트 (조직 원장 미연결 시 fail-closed).
pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> Result<Option<HttpResponse>, ApiError> {
    let fallback_outbound = SystemOutboundHttpClient::new();
    dispatch(req, ctx, &SsoRuntime {
        config, storage, sso: state, auth_ext: None, org_ledger: None, core: None, outbound: &fallback_outbound,
    })
}

fn dispatch(
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.as_str();
    if lower == "/api/auth/sso/discover" && req.method == HttpMethod::Get {
        return discover(req, rt).map(Some);
    }
    if lower.starts_with("/api/auth/sso/") {
        let rest = strip_prefix_ci(&req.path, "/api/auth/sso/").unwrap_or("");
        if let Some(pid) = strip_suffix_ci(rest, "/start") {
            if !pid.contains('/') && req.method == HttpMethod::Get {
                return Ok(Some(start_sso(pid, req, rt)));
            }
        } else if let Some(pid) = strip_suffix_ci(rest, "/callback") {
            if !pid.contains('/') {
                return match req.method {
                    HttpMethod::Get => Ok(Some(oidc_callback(pid, req, rt))),
                    HttpMethod::Post => Ok(Some(saml_callback(pid, req, rt))),
                    _ => Ok(None),
                };
            }
        }
        return Ok(None);
    }
    if lower.starts_with("/api/production/organizations/") {
        if let Some(rest) = strip_prefix_ci(&req.path, "/api/production/organizations/") {
            return management::handle_org_sso(rest, req, ctx, rt);
        }
    }
    Ok(None)
}

// ── 공개 로그인 4개 엔드포인트 (`/api/auth/sso/*`) ────────────────────────────

fn discover(req: &HttpRequest, rt: &SsoRuntime<'_>) -> Result<HttpResponse, ApiError> {
    let email = req.query_first("email").unwrap_or("").trim().to_ascii_lowercase();
    let Some(domain) = sso_domain_of_email(&email).filter(|_| email.len() <= 320) else {
        return Err(ApiError::bad_request("이메일 형식이 올바르지 않아요."));
    };
    if !rt.storage.check_rate_limit(&format!("sso-discover:{email}"), SSO_RATE_LIMIT_MAX, SSO_RATE_LIMIT_WINDOW_MS, unix_timestamp_ms()) {
        return Err(ApiError::bad_request("요청이 너무 많아요. 잠시 후 다시 시도해 주세요."));
    }
    let guard = rt.sso.inner.read().map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
    let mut rows: Vec<&OrganizationSsoProviderRecord> =
        guard.providers.values().filter(|p| p.enabled && p.allowed_domains.iter().any(|d| d == &domain)).collect();
    rows.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
    let providers: Vec<Value> = rows
        .into_iter()
        .map(|p| json!({ "providerId": p.id, "organizationId": p.organization_id, "displayName": p.display_name, "issuerHost": sso_issuer_host(&p.issuer) }))
        .collect();
    Ok(private_json(200, &json!({ "providers": providers })))
}

fn read_provider_snapshot(
    pid: &str,
    rt: &SsoRuntime<'_>,
    pred: impl Fn(&OrganizationSsoProviderRecord) -> bool,
) -> Option<OrganizationSsoProviderRecord> {
    let fetch = || {
        rt.sso
            .inner
            .read()
            .ok()
            .and_then(|g| g.providers.get(pid).filter(|p| pred(p)).cloned())
    };
    if let Some(core) = rt.core {
        core.journal
            .run(core, core.auth_extended.as_ref(), true, || Ok(fetch()))
            .ok()
            .flatten()
    } else {
        fetch()
    }
}

fn start_sso(pid: &str, req: &HttpRequest, rt: &SsoRuntime<'_>) -> HttpResponse {
    let web_base = resolve_web_base(req, rt.config);
    let fail = |c: &str| HttpResponse::redirect(&format!("{web_base}/auth/callback#error={}", percent_encode_component(c)));
    if !is_valid_identity(pid) { return fail("sso_unavailable"); }
    let now_ms = unix_timestamp_ms();
    if !rt.storage.check_rate_limit(&format!("sso-start:{pid}"), SSO_RATE_LIMIT_MAX, SSO_RATE_LIMIT_WINDOW_MS, now_ms) {
        return fail("sso_rate_limited");
    }
    let Some(prov) = read_provider_snapshot(pid, rt, |p| p.enabled) else {
        return fail("sso_unavailable");
    };
    let Ok(signed_state) = issue_sso_state(&prov.id, rt.config, now_ms) else { return fail("sso_unavailable"); };
    let (callback_uri, is_prod) = (resolve_sso_callback_url(&prov.id, rt.config), rt.config.is_production());

    if prov.kind == "saml" {
        let (Some(ref sso_url), Some(ref cert)) = (&prov.saml_sso_url, &prov.saml_certificate) else { return fail("sso_unavailable"); };
        let Some(base_url) = saml_base_url_from_callback_url(&callback_uri) else { return fail("sso_unavailable"); };
        let signing_private_key = if prov.saml_sign_authn_request {
            let (Some(ref ct), Some(key)) = (&prov.saml_signing_private_key_ciphertext, resolve_encryption_key()) else { return fail("sso_unavailable"); };
            let Ok(pem) = decrypt_sp_signing_private_key(ct, &key) else { return fail("sso_unavailable"); };
            Some(pem)
        } else { None };
        let saml_cfg = SamlProviderConfig {
            id: prov.id.clone(), issuer: prov.issuer.clone(), saml_sso_url: sso_url.clone(),
            saml_certificate: cert.clone(), sign_authn_request: prov.saml_sign_authn_request,
            signature_algorithm: prov.saml_signature_algorithm.clone(), signing_private_key,
            signing_certificate: prov.saml_signing_certificate.clone(),
        };
        let Ok(mut cache) = rt.sso.saml_cache.lock() else { return fail("sso_unavailable"); };
        let Ok(authorize_url) = build_saml_login_url(&saml_cfg, &base_url, &signed_state, &mut cache, now_ms) else { return fail("sso_unavailable"); };
        drop(cache);
        let mut res = HttpResponse::redirect(&authorize_url);
        set_sso_flow_cookie(&mut res, sso_state_cookie_name(is_prod), &signed_state, is_prod, "None");
        return res;
    }

    let (Some(ref client_id), Some(_)) = (&prov.client_id, &prov.client_secret_ciphertext) else { return fail("sso_unavailable"); };
    let Ok(discovery) = discover_oidc_configuration(&prov.issuer, rt.outbound) else { return fail("sso_unavailable"); };
    let (Ok(nonce), Ok(verifier)) = (issue_sso_nonce(), issue_pkce_verifier()) else { return fail("sso_unavailable"); };
    let authorize_url = build_oidc_authorize_url(&discovery, client_id, &callback_uri, &signed_state, &nonce, &pkce_code_challenge(&verifier));
    let mut res = HttpResponse::redirect(&authorize_url);
    set_sso_flow_cookie(&mut res, sso_state_cookie_name(is_prod), &signed_state, is_prod, "Lax");
    set_sso_flow_cookie(&mut res, sso_nonce_cookie_name(is_prod), &nonce, is_prod, "Lax");
    set_sso_flow_cookie(&mut res, sso_verifier_cookie_name(is_prod), &verifier, is_prod, "Lax");
    res
}

fn oidc_callback(pid: &str, req: &HttpRequest, rt: &SsoRuntime<'_>) -> HttpResponse {
    let (web_base, is_prod) = (resolve_web_base(req, rt.config), rt.config.is_production());
    let fail = |c: &str| fail_clear_cookies(&web_base, c, is_prod, false);
    if !is_valid_identity(pid) {
        return fail("sso_unavailable");
    }
    let now_ms = unix_timestamp_ms();
    if !rt.storage.check_rate_limit(&format!("sso-callback:{pid}"), SSO_RATE_LIMIT_MAX, SSO_RATE_LIMIT_WINDOW_MS, now_ms) {
        return fail("sso_rate_limited");
    }
    if let Some(raw_err) = req.query_first("error") {
        let safe = if (1..=80).contains(&raw_err.len())
            && raw_err.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            raw_err
        } else {
            "provider_error"
        };
        return fail(&format!("sso_{safe}"));
    }
    let code = req.query_first("code").unwrap_or("");
    if code.is_empty() || code.len() > 8_192 { return fail("sso_no_code"); }
    let expected_state = read_sso_cookie(req, sso_state_cookie_name(is_prod)).unwrap_or_default();
    let nonce = read_sso_cookie(req, sso_nonce_cookie_name(is_prod)).unwrap_or_default();
    let verifier = read_sso_cookie(req, sso_verifier_cookie_name(is_prod)).unwrap_or_default();
    let param_state = req.query_first("state").unwrap_or("");
    if expected_state.is_empty() || nonce.is_empty() || verifier.is_empty()
        || !verify_browser_bound_sso_state(param_state, &expected_state, pid, rt.config, now_ms)
    { return fail("sso_bad_state"); }
    let Some(prov) = read_provider_snapshot(pid, rt, |p| p.enabled && p.kind != "saml") else {
        return fail("sso_provider_unavailable");
    };
    let (Some(ref client_id), Some(ref secret_ct)) = (&prov.client_id, &prov.client_secret_ciphertext) else {
        return fail("sso_sso_not_configured");
    };
    let discovery = match discover_oidc_configuration(&prov.issuer, rt.outbound) {
        Ok(d) => d,
        Err(e) => return fail(&format!("sso_{}", e.code)),
    };
    let Some(enc_key) = resolve_encryption_key() else { return fail("sso_sso_not_configured"); };
    let Ok(client_secret) = decrypt_client_secret(secret_ct, &enc_key) else { return fail("sso_sso_not_configured"); };
    let callback_uri = resolve_sso_callback_url(&prov.id, rt.config);
    let id_token = match exchange_oidc_code(
        &OidcCodeExchangeInput { token_endpoint: &discovery.token_endpoint, client_id, client_secret: &client_secret, code, redirect_uri: &callback_uri, code_verifier: &verifier },
        rt.outbound,
    ) {
        Ok(t) => t,
        Err(e) => return fail(&format!("sso_{}", e.code)),
    };
    let identity = match verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &id_token, issuer: &prov.issuer, audience: client_id, nonce: Some(&nonce), jwks_uri: &discovery.jwks_uri, now_ms },
        &rt.sso.jwks_cache,
        rt.outbound,
    ) {
        Ok(id) => id,
        Err(e) => return fail(&format!("sso_{}", e.code)),
    };
    finish_login_redirect(
        &prov,
        VerifiedIdentity { sub: identity.sub, email: identity.email, name: identity.name, picture: identity.picture, email_verified_assertion: identity.email_verified_assertion },
        rt,
        &web_base,
        now_ms,
        false,
        true,
    )
}

fn saml_callback(pid: &str, req: &HttpRequest, rt: &SsoRuntime<'_>) -> HttpResponse {
    let (web_base, is_prod) = (resolve_web_base(req, rt.config), rt.config.is_production());
    let fail = |c: &str| fail_clear_cookies(&web_base, c, is_prod, true);
    if !is_valid_identity(pid) { return fail("sso_unavailable"); }
    let now_ms = unix_timestamp_ms();
    if !rt.storage.check_rate_limit(&format!("sso-callback:{pid}"), SSO_RATE_LIMIT_MAX, SSO_RATE_LIMIT_WINDOW_MS, now_ms) {
        return fail("sso_rate_limited");
    }
    let form = std::str::from_utf8(&req.body).map(parse_query_map).unwrap_or_default();
    let saml_b64 = form.get("SAMLResponse").and_then(|v| v.first()).map(String::as_str).unwrap_or("");
    let relay_state = form.get("RelayState").and_then(|v| v.first()).map(String::as_str).unwrap_or("");
    if saml_b64.is_empty() || saml_b64.len() > 65_536 { return fail("sso_no_response"); }
    let expected_state = read_sso_cookie(req, sso_state_cookie_name(is_prod)).unwrap_or_default();
    if !verify_browser_bound_sso_state(relay_state, &expected_state, pid, rt.config, now_ms) {
        return fail("sso_bad_state");
    }
    let Some(prov) = read_provider_snapshot(pid, rt, |p| p.enabled && p.kind == "saml") else {
        return fail("sso_provider_unavailable");
    };
    let (Some(ref sso_url), Some(ref cert)) = (&prov.saml_sso_url, &prov.saml_certificate) else {
        return fail("sso_provider_unavailable");
    };
    let callback_uri = resolve_sso_callback_url(&prov.id, rt.config);
    let Some(base_url) = saml_base_url_from_callback_url(&callback_uri) else { return fail("sso_provider_unavailable"); };
    let saml_cfg = SamlProviderConfig {
        id: prov.id.clone(), issuer: prov.issuer.clone(), saml_sso_url: sso_url.clone(),
        saml_certificate: cert.clone(), sign_authn_request: false,
        signature_algorithm: prov.saml_signature_algorithm.clone(), signing_private_key: None, signing_certificate: None,
    };
    let verified = {
        let Ok(mut cache) = rt.sso.saml_cache.lock() else { return fail("sso_provider_error"); };
        match verify_saml_response(&saml_cfg, &base_url, saml_b64, &mut cache, now_ms, true) {
            Ok(id) => id,
            Err(e) => return fail(&format!("sso_{}", e.code)),
        }
    };
    finish_login_redirect(
        &prov,
        VerifiedIdentity { sub: verified.name_id, email: verified.email, name: verified.name, picture: None, email_verified_assertion: true },
        rt,
        &web_base,
        now_ms,
        true,
        true,
    )
}

// ── 공용 헬퍼 ────────────────────────────────────────────────────────────────

pub(super) fn sso_account_provider(provider_id: &str) -> String {
    format!("sso:{provider_id}")
}

pub(super) fn private_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store");
    res
}

pub(crate) fn resolve_sso_callback_url(provider_id: &str, config: &ServerConfig) -> String {
    let base = std::env::var("OAUTH_REDIRECT_BASE_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("https://{}", config.canonical_host));
    format!("{base}/api/auth/sso/{}/callback", percent_encode_component(provider_id))
}

fn is_local_dev_origin(origin: &str) -> bool {
    if origin == "http://localhost" || origin == "http://127.0.0.1" {
        return true;
    }
    let port = origin
        .strip_prefix("http://localhost:")
        .or_else(|| origin.strip_prefix("http://127.0.0.1:"));
    port.is_some_and(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()))
}

pub(crate) fn resolve_web_base(req: &HttpRequest, config: &ServerConfig) -> String {
    if let Ok(raw) = std::env::var("WEB_APP_BASE_URL") {
        let trimmed = raw.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    if let Some(origin) = req.single_header("origin") {
        let trimmed = origin.trim().trim_end_matches('/');
        if config.cors_allowed_origins.contains(trimmed)
            || (!config.is_production() && is_local_dev_origin(trimmed))
        {
            return trimmed.to_string();
        }
    }
    format!("https://{}", config.canonical_host)
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    (s.len() >= prefix.len() && s[..prefix.len()].eq_ignore_ascii_case(prefix)).then(|| &s[prefix.len()..])
}

fn strip_suffix_ci<'a>(s: &'a str, suffix: &str) -> Option<&'a str> {
    (s.len() >= suffix.len() && s[s.len() - suffix.len()..].eq_ignore_ascii_case(suffix)).then(|| &s[..s.len() - suffix.len()])
}
