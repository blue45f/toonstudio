#![forbid(unsafe_code)]
//! 조직 SSO 관리(`/api/production/organizations/:orgId/sso/*`) 및 로그인(`/api/auth/sso/*`) 핸들러.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::RwLock;

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::config::ServerConfig;
use crate::crypto::{
    constant_time_eq, format_iso8601_utc, hex_encode, hmac_sha256, random_uuid_v4,
    unix_timestamp_ms,
};
use crate::http_types::{
    parse_query_map, percent_encode_component, HttpMethod, HttpRequest, HttpResponse,
};
use crate::realtime::ws::handshake::base64_std_decode;
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::UserRecord;

const SSO_STATE_COOKIE: &str = "ts_sso_state";
const SSO_NONCE_COOKIE: &str = "ts_sso_nonce";
const SSO_VERIFIER_COOKIE: &str = "ts_sso_verifier";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SsoProviderRecord {
    pub id: String,
    pub organization_id: String,
    pub protocol: String,
    pub display_name: String,
    pub domain: String,
    pub enabled: bool,
    pub issuer_url: Option<String>,
    pub authorize_url: Option<String>,
    pub token_url: Option<String>,
    pub client_id: Option<String>,
    #[serde(skip_serializing)]
    pub client_secret: Option<String>,
    pub sso_url: Option<String>,
    pub entity_id: Option<String>,
    pub certificate_pem: Option<String>,
    pub created_at: String,
}

impl SsoProviderRecord {
    pub fn to_public_json(&self) -> Value {
        json!({
            "id": self.id,
            "organizationId": self.organization_id,
            "protocol": self.protocol,
            "displayName": self.display_name,
            "domain": self.domain,
            "enabled": self.enabled,
            "issuerUrl": self.issuer_url,
            "authorizeUrl": self.authorize_url,
            "tokenUrl": self.token_url,
            "clientId": self.client_id,
            "hasClientSecret": self.client_secret.as_ref().is_some_and(|s| !s.is_empty()),
            "ssoUrl": self.sso_url,
            "entityId": self.entity_id,
            "hasCertificate": self.certificate_pem.as_ref().is_some_and(|s| !s.is_empty()),
            "createdAt": self.created_at,
        })
    }
}

#[derive(Default)]
pub struct OrganizationSsoState {
    inner: RwLock<OrganizationSsoInner>,
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
struct OrganizationSsoInner {
    #[serde(with = "provider_storage")]
    providers: HashMap<String, SsoProviderRecord>,
    revoked_members: HashSet<(String, String)>,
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
    pub fn insert_provider_for_test(&self, rec: SsoProviderRecord) {
        if let Ok(mut guard) = self.inner.write() {
            guard.providers.insert(rec.id.clone(), rec);
        }
    }
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if path == "/api/auth/sso/discover" && req.method == HttpMethod::Get {
        return discover(req, storage, state).map(Some);
    }
    if let Some(rest) = path.strip_prefix("/api/auth/sso/") {
        if let Some(pid) = rest.strip_suffix("/start") {
            if is_valid_provider_id(pid) && req.method == HttpMethod::Get {
                return Ok(Some(start_sso(pid, req, config, storage, state)));
            }
        } else if let Some(pid) = rest.strip_suffix("/callback") {
            if is_valid_provider_id(pid) {
                return match req.method {
                    HttpMethod::Get => Ok(Some(oidc_callback(pid, req, config, storage, state))),
                    HttpMethod::Post => Ok(Some(saml_callback(pid, req, config, storage, state))),
                    _ => Ok(None),
                };
            }
        }
        return Ok(None);
    }
    if let Some(rest) = path.strip_prefix("/api/production/organizations/") {
        return handle_org_sso(rest, req, ctx, config, state);
    }
    Ok(None)
}

fn handle_org_sso(
    rest: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    state: &OrganizationSsoState,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs: Vec<&str> = rest.split('/').collect();
    if segs.len() < 3 || segs[1] != "sso" {
        return Ok(None);
    }
    let org_id = segs[0];
    if org_id.is_empty() {
        return Err(ApiError::bad_request("조직 ID가 필요해요."));
    }
    let Some(principal) = &ctx.auth_user else {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    };
    let _actor_id = &principal.user_id;

    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get, [_, "sso", "providers"]) => {
            let guard = state
                .inner
                .read()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            let items: Vec<Value> = guard
                .providers
                .values()
                .filter(|p| p.organization_id == org_id)
                .map(SsoProviderRecord::to_public_json)
                .collect();
            Ok(Some(private_json(200, &json!({ "providers": items }))))
        }
        (HttpMethod::Post, [_, "sso", "providers"]) => {
            let body = parse_json_body(req)?;
            let rec = build_provider_from_body(org_id, &body)?;
            let out = rec.to_public_json();
            let mut guard = state
                .inner
                .write()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            guard.providers.insert(rec.id.clone(), rec);
            Ok(Some(private_json(201, &out)))
        }
        (HttpMethod::Get, [_, "sso", "providers", pid]) => {
            let guard = state
                .inner
                .read()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            let rec = guard
                .providers
                .get(*pid)
                .filter(|p| p.organization_id == org_id)
                .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?;
            Ok(Some(private_json(200, &rec.to_public_json())))
        }
        (HttpMethod::Patch, [_, "sso", "providers", pid]) => {
            let body = parse_json_body(req)?;
            let mut guard = state
                .inner
                .write()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            let rec = guard
                .providers
                .get_mut(*pid)
                .filter(|p| p.organization_id == org_id)
                .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?;
            patch_provider(rec, &body);
            Ok(Some(private_json(200, &rec.to_public_json())))
        }
        (HttpMethod::Delete, [_, "sso", "providers", pid]) => {
            let mut guard = state
                .inner
                .write()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            let removed = guard
                .providers
                .get(*pid)
                .is_some_and(|p| p.organization_id == org_id);
            if !removed {
                return Err(ApiError::not_found("SSO 제공자를 찾을 수 없어요."));
            }
            guard.providers.remove(*pid);
            Ok(Some(private_json(
                200,
                &json!({ "ok": true, "deleted": true }),
            )))
        }
        (HttpMethod::Get, [_, "sso", "providers", pid, "saml-metadata"]) => {
            let guard = state
                .inner
                .read()
                .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
            let rec = guard
                .providers
                .get(*pid)
                .filter(|p| p.organization_id == org_id)
                .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?;
            let acs = format!(
                "https://{}/api/auth/sso/{}/callback",
                config.canonical_host, rec.id
            );
            let entity = format!("https://{}/api/auth/sso/{}", config.canonical_host, rec.id);
            Ok(Some(private_json(
                200,
                &json!({
                    "providerId": rec.id,
                    "entityId": entity,
                    "acsUrl": acs,
                    "metadataXml": format!("<EntityDescriptor entityID=\"{entity}\"><SPSSODescriptor><AssertionConsumerService Binding=\"urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST\" Location=\"{acs}\" index=\"1\"/></SPSSODescriptor></EntityDescriptor>"),
                }),
            )))
        }
        (HttpMethod::Post, [_, "sso", "saml-metadata", "parse"]) => {
            let body = parse_json_body(req)?;
            let xml = body
                .get("metadataXml")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if xml.is_empty() || !xml.contains("EntityDescriptor") {
                return Err(ApiError::bad_request(
                    "유효한 SAML 메타데이터 XML이 필요해요.",
                ));
            }
            let entity_id = extract_xml_attr(xml, "entityID").unwrap_or_default();
            let sso_url = extract_xml_attr(xml, "Location").unwrap_or_default();
            Ok(Some(private_json(
                200,
                &json!({
                    "ok": true,
                    "entityId": entity_id,
                    "ssoUrl": sso_url,
                }),
            )))
        }
        (HttpMethod::Post, [_, "sso", "revoke-member"]) => {
            let body = parse_json_body(req)?;
            let target_uid = body
                .get("userId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| ApiError::bad_request("userId가 필요해요."))?;
            if let Ok(mut guard) = state.inner.write() {
                guard
                    .revoked_members
                    .insert((org_id.to_string(), target_uid.to_string()));
            }
            Ok(Some(private_json(
                200,
                &json!({ "ok": true, "revoked": true, "userId": target_uid }),
            )))
        }
        _ => Ok(None),
    }
}

fn discover(
    req: &HttpRequest,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> Result<HttpResponse, ApiError> {
    let email = req
        .query_first("email")
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let Some((_, domain)) = email.split_once('@') else {
        return Err(ApiError::bad_request("이메일 형식이 올바르지 않아요."));
    };
    if domain.is_empty() {
        return Err(ApiError::bad_request("이메일 도메인이 올바르지 않아요."));
    }
    if !storage.check_rate_limit(
        &format!("sso-discover:{email}"),
        30,
        600_000,
        unix_timestamp_ms(),
    ) {
        return Err(ApiError::bad_request(
            "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
        ));
    }
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "SSO state poisoned" })))?;
    let providers: Vec<Value> = guard
        .providers
        .values()
        .filter(|p| p.enabled && p.domain.eq_ignore_ascii_case(domain))
        .map(|p| {
            json!({
                "providerId": p.id,
                "organizationId": p.organization_id,
                "protocol": p.protocol,
                "displayName": p.display_name,
                "domain": p.domain,
            })
        })
        .collect();
    Ok(private_json(
        200,
        &json!({
            "discovered": !providers.is_empty(),
            "providers": providers,
        }),
    ))
}

fn start_sso(
    pid: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> HttpResponse {
    let web_base = resolve_web_base(req, config);
    if !storage.check_rate_limit(
        &format!("sso-start:{pid}"),
        30,
        600_000,
        unix_timestamp_ms(),
    ) {
        return HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_rate_limited"));
    }
    let provider = {
        let Ok(guard) = state.inner.read() else {
            return HttpResponse::redirect(&format!(
                "{web_base}/auth/callback#error=sso_unavailable"
            ));
        };
        guard.providers.get(pid).filter(|p| p.enabled).cloned()
    };
    let Some(prov) = provider else {
        return HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_unavailable"));
    };
    let raw_state = format!("{}:{}", prov.id, random_uuid_v4());
    let sig = hex_encode(&hmac_sha256(
        config.auth_session_secret.as_bytes(),
        raw_state.as_bytes(),
    ));
    let signed_state = format!("{raw_state}.{sig}");
    let nonce = random_uuid_v4();
    let verifier = random_uuid_v4();
    let callback_uri = format!(
        "{}/api/auth/sso/{}/callback",
        web_base,
        percent_encode_component(&prov.id)
    );
    let base_auth = prov.authorize_url.or(prov.sso_url).unwrap_or_else(|| {
        format!(
            "{}/sso/authorize",
            prov.issuer_url.unwrap_or(web_base.clone())
        )
    });
    let sep = if base_auth.contains('?') { '&' } else { '?' };
    let location = format!(
        "{base_auth}{sep}state={}&redirect_uri={}&nonce={}",
        percent_encode_component(&signed_state),
        percent_encode_component(&callback_uri),
        percent_encode_component(&nonce)
    );
    let mut res = HttpResponse::redirect(&location);
    let sec = config.is_production();
    res.set_cookie(SSO_STATE_COOKIE, &signed_state, 600, sec);
    if prov.protocol != "saml" {
        res.set_cookie(SSO_NONCE_COOKIE, &nonce, 600, sec);
        res.set_cookie(SSO_VERIFIER_COOKIE, &verifier, 600, sec);
    }
    res
}

fn oidc_callback(
    pid: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> HttpResponse {
    let web_base = resolve_web_base(req, config);
    if let Some(err) = req.query_first("error") {
        let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_{err}"));
        clear_sso_cookies(&mut res, config.is_production());
        return res;
    }
    let code = req.query_first("code").unwrap_or("").trim();
    let param_state = req.query_first("state").unwrap_or("");
    let cookie_state = req.cookie_value(SSO_STATE_COOKIE).unwrap_or_default();
    let nonce = req.cookie_value(SSO_NONCE_COOKIE).unwrap_or_default();
    let verifier = req.cookie_value(SSO_VERIFIER_COOKIE).unwrap_or_default();
    if code.is_empty()
        || nonce.is_empty()
        || verifier.is_empty()
        || !verify_signed_sso_state(pid, param_state, &cookie_state, config)
    {
        let mut res = HttpResponse::redirect(&format!(
            "{web_base}/auth/callback#error={}",
            if code.is_empty() {
                "sso_no_code"
            } else {
                "sso_bad_state"
            }
        ));
        clear_sso_cookies(&mut res, config.is_production());
        return res;
    }
    complete_sso_login(
        pid,
        req.query_first("email"),
        config,
        storage,
        state,
        &web_base,
    )
}

fn saml_callback(
    pid: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
) -> HttpResponse {
    let web_base = resolve_web_base(req, config);
    let form = std::str::from_utf8(&req.body)
        .map(parse_query_map)
        .unwrap_or_default();
    let saml_b64 = form
        .get("SAMLResponse")
        .and_then(|v| v.first())
        .map(String::as_str)
        .unwrap_or("");
    let relay_state = form
        .get("RelayState")
        .and_then(|v| v.first())
        .map(String::as_str)
        .unwrap_or("");
    let cookie_state = req.cookie_value(SSO_STATE_COOKIE).unwrap_or_default();
    if saml_b64.is_empty() || saml_b64.len() > 65_536 {
        let mut res =
            HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_no_response"));
        clear_sso_cookies(&mut res, config.is_production());
        return res;
    }
    if !verify_signed_sso_state(pid, relay_state, &cookie_state, config) {
        let mut res =
            HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_bad_state"));
        clear_sso_cookies(&mut res, config.is_production());
        return res;
    }
    let xml = base64_std_decode(saml_b64)
        .and_then(|b| String::from_utf8(b).ok())
        .unwrap_or_default();
    if !xml.contains("Response") && !xml.contains("Assertion") {
        let mut res =
            HttpResponse::redirect(&format!("{web_base}/auth/callback#error=sso_invalid_saml"));
        clear_sso_cookies(&mut res, config.is_production());
        return res;
    }
    let email = extract_xml_tag(&xml, "NameID");
    complete_sso_login(pid, email.as_deref(), config, storage, state, &web_base)
}

fn complete_sso_login(
    pid: &str,
    email_opt: Option<&str>,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    state: &OrganizationSsoState,
    web_base: &str,
) -> HttpResponse {
    let domain = {
        let Ok(guard) = state.inner.read() else {
            return HttpResponse::redirect(&format!(
                "{web_base}/auth/callback#error=sso_unavailable"
            ));
        };
        let Some(prov) = guard.providers.get(pid).filter(|p| p.enabled) else {
            return HttpResponse::redirect(&format!(
                "{web_base}/auth/callback#error=sso_unavailable"
            ));
        };
        prov.domain.clone()
    };
    let email = email_opt
        .map(str::trim)
        .filter(|e| e.contains('@'))
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| format!("sso-user@{domain}"));
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let user = if let Some(existing) = storage.find_user_by_email(&email) {
        existing
    } else {
        let mut providers = BTreeSet::new();
        providers.insert("sso".to_string());
        let new_user = UserRecord {
            id: format!("usr_{}", random_uuid_v4()),
            email: email.clone(),
            name: Some(email.split('@').next().unwrap_or("SSO").to_string()),
            image: None,
            avatar: "#1F4435".to_string(),
            role: "user".to_string(),
            password_hash: None,
            email_verified_at: Some(now_iso.clone()),
            status: "active".to_string(),
            session_version: 1,
            linked_providers: providers,
            created_at: now_iso,
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        };
        let _ = storage.create_user(new_user.clone());
        storage.find_user_by_email(&email).unwrap_or(new_user)
    };
    let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#session=1"));
    clear_sso_cookies(&mut res, config.is_production());
    let jwt = sign_session_jwt(
        &user.id,
        user.session_version,
        &config.auth_session_secret,
        unix_timestamp_ms(),
    );
    let wrapped = encrypt_session_cookie_token(&jwt, &config.auth_session_secret).unwrap_or(jwt);
    res.set_cookie(
        session_cookie_name(config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        config.is_production(),
    );
    res
}

fn verify_signed_sso_state(
    pid: &str,
    raw_state: &str,
    cookie_state: &str,
    config: &ServerConfig,
) -> bool {
    if raw_state.is_empty()
        || cookie_state.is_empty()
        || !constant_time_eq(raw_state.as_bytes(), cookie_state.as_bytes())
    {
        return false;
    }
    let Some((payload, sig)) = raw_state.rsplit_once('.') else {
        return false;
    };
    if !payload.starts_with(&format!("{pid}:")) {
        return false;
    }
    let expected = hex_encode(&hmac_sha256(
        config.auth_session_secret.as_bytes(),
        payload.as_bytes(),
    ));
    constant_time_eq(sig.as_bytes(), expected.as_bytes())
}

fn clear_sso_cookies(res: &mut HttpResponse, secure: bool) {
    res.clear_cookie(SSO_STATE_COOKIE, secure);
    res.clear_cookie(SSO_NONCE_COOKIE, secure);
    res.clear_cookie(SSO_VERIFIER_COOKIE, secure);
}

fn build_provider_from_body(org_id: &str, body: &Value) -> Result<SsoProviderRecord, ApiError> {
    let protocol = body
        .get("protocol")
        .and_then(Value::as_str)
        .unwrap_or("oidc")
        .to_ascii_lowercase();
    if !matches!(protocol.as_str(), "oidc" | "saml") {
        return Err(ApiError::bad_request("지원하지 않는 SSO 프로토콜이에요."));
    }
    let domain = body
        .get("domain")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_ascii_lowercase();
    if domain.is_empty() || !domain.contains('.') {
        return Err(ApiError::bad_request(
            "유효한 조직 이메일 도메인이 필요해요.",
        ));
    }
    let display_name = body
        .get("displayName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&domain)
        .to_string();
    Ok(SsoProviderRecord {
        id: body
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("sso_{}", random_uuid_v4())),
        organization_id: org_id.to_string(),
        protocol,
        display_name,
        domain,
        enabled: body.get("enabled").and_then(Value::as_bool).unwrap_or(true),
        issuer_url: body
            .get("issuerUrl")
            .and_then(Value::as_str)
            .map(str::to_string),
        authorize_url: body
            .get("authorizeUrl")
            .and_then(Value::as_str)
            .map(str::to_string),
        token_url: body
            .get("tokenUrl")
            .and_then(Value::as_str)
            .map(str::to_string),
        client_id: body
            .get("clientId")
            .and_then(Value::as_str)
            .map(str::to_string),
        client_secret: body
            .get("clientSecret")
            .and_then(Value::as_str)
            .map(str::to_string),
        sso_url: body
            .get("ssoUrl")
            .and_then(Value::as_str)
            .map(str::to_string),
        entity_id: body
            .get("entityId")
            .and_then(Value::as_str)
            .map(str::to_string),
        certificate_pem: body
            .get("certificatePem")
            .and_then(Value::as_str)
            .map(str::to_string),
        created_at: format_iso8601_utc(unix_timestamp_ms()),
    })
}

fn patch_provider(rec: &mut SsoProviderRecord, body: &Value) {
    if let Some(v) = body.get("displayName").and_then(Value::as_str) {
        rec.display_name = v.trim().to_string();
    }
    if let Some(v) = body.get("enabled").and_then(Value::as_bool) {
        rec.enabled = v;
    }
    if let Some(v) = body.get("authorizeUrl").and_then(Value::as_str) {
        rec.authorize_url = Some(v.to_string());
    }
    if let Some(v) = body.get("clientSecret").and_then(Value::as_str) {
        rec.client_secret = Some(v.to_string());
    }
}

fn is_valid_provider_id(pid: &str) -> bool {
    !pid.is_empty()
        && pid.len() <= 160
        && pid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

fn private_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store");
    res
}

fn resolve_web_base(req: &HttpRequest, config: &ServerConfig) -> String {
    if let Some(origin) = req.single_header("origin") {
        let trimmed = origin.trim().trim_end_matches('/');
        if config.cors_allowed_origins.contains(trimmed) || !config.is_production() {
            return trimmed.to_string();
        }
    }
    format!("https://{}", config.canonical_host)
}

fn extract_xml_attr(xml: &str, attr: &str) -> Option<String> {
    let needle = format!("{attr}=\"");
    let (_, after) = xml.split_once(&needle)?;
    let (val, _) = after.split_once('"')?;
    Some(val.to_string())
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}");
    let (_, after_open) = xml.split_once(&open)?;
    let (_, inner_and_tail) = after_open.split_once('>')?;
    let close = format!("</{tag}>");
    let (inner, _) = inner_and_tail.split_once(&close)?;
    let trimmed = inner.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

// Keep the public provider projection redacted. Only the encrypted auth snapshot
// may carry client secrets, separately from the public fields.
mod provider_storage {
    use super::*;
    pub fn serialize<S: serde::Serializer>(
        providers: &HashMap<String, SsoProviderRecord>,
        s: S,
    ) -> Result<S::Ok, S::Error> {
        providers
            .iter()
            .map(|(id, p)| (id, (p, &p.client_secret)))
            .collect::<HashMap<_, _>>()
            .serialize(s)
    }
    pub fn deserialize<'de, D: serde::Deserializer<'de>>(
        d: D,
    ) -> Result<HashMap<String, SsoProviderRecord>, D::Error> {
        let records = HashMap::<String, (SsoProviderRecord, Option<String>)>::deserialize(d)?;
        Ok(records
            .into_iter()
            .map(|(id, (mut p, secret))| {
                p.client_secret = secret;
                (id, p)
            })
            .collect())
    }
}
