#![forbid(unsafe_code)]
//! 조직 SSO 관리 API 8개 라우트 (`/api/production/organizations/:organizationId/sso/*`).

use serde::Deserialize;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

use super::crypto_x509::{
    cert_fingerprint_sha256, decrypt_sp_signing_private_key, encrypt_client_secret,
    encrypt_sp_signing_private_key, is_valid_identity, normalize_cert_pem,
    normalize_sp_signing_private_key_pem, require_encryption_key, verify_sp_signing_key_pair,
};
use super::oidc::{normalize_sso_allowed_domains, normalize_sso_issuer, sso_issuer_host};
use super::saml::{
    build_saml_sp_metadata, normalize_saml_entity_id, normalize_saml_signature_algorithm,
    normalize_saml_sso_url, parse_saml_idp_metadata, saml_base_url_from_callback_url,
};
use super::{
    private_json, resolve_sso_callback_url, sso_account_provider, OrganizationSsoInner,
    OrganizationSsoProviderRecord, SsoRuntime,
};

const MAX_PROVIDERS_PER_ORG: usize = 3;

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
struct ParseSamlMetadataBody {
    metadata_xml: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RevokeMemberBody {
    user_id: String,
}

fn default_kind_oidc() -> String {
    "oidc".to_string()
}

pub(super) fn handle_org_sso(
    rest: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs: Vec<&str> = rest.split('/').collect();
    if segs.len() < 3 || !segs[1].eq_ignore_ascii_case("sso") {
        return Ok(None);
    }
    let org_id = require_valid_id(segs[0], "조직 ID")?;
    let sub2 = segs[2].to_ascii_lowercase();
    match (&req.method, segs.len(), sub2.as_str()) {
        (HttpMethod::Get, 3, "providers") => list_providers(org_id, ctx, rt).map(Some),
        (HttpMethod::Post, 3, "providers") => create_provider(org_id, req, ctx, rt).map(Some),
        (HttpMethod::Get, 4, "providers") => {
            get_provider(org_id, require_valid_id(segs[3], "제공자 ID")?, ctx, rt).map(Some)
        }
        (HttpMethod::Patch, 4, "providers") => {
            update_provider(org_id, require_valid_id(segs[3], "제공자 ID")?, req, ctx, rt).map(Some)
        }
        (HttpMethod::Delete, 4, "providers") => {
            delete_provider(org_id, require_valid_id(segs[3], "제공자 ID")?, ctx, rt).map(Some)
        }
        (HttpMethod::Get, 5, "providers") if segs[4].eq_ignore_ascii_case("saml-metadata") => {
            get_saml_sp_metadata(org_id, require_valid_id(segs[3], "제공자 ID")?, ctx, rt).map(Some)
        }
        (HttpMethod::Post, 4, "saml-metadata") if segs[3].eq_ignore_ascii_case("parse") => {
            parse_saml_metadata(org_id, req, ctx, rt).map(Some)
        }
        (HttpMethod::Post, 3, "revoke-member") => revoke_member(org_id, req, ctx, rt).map(Some),
        _ => Ok(None),
    }
}

fn require_valid_id<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    let trimmed = raw.trim();
    if !is_valid_identity(trimmed) {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    Ok(trimmed)
}

/// 권한 검사: 활성 사용자 확인 -> `production_collaboration` 짧은 읽기 락(즉시 해제) -> owner/admin 확인.
fn require_org_manager(
    org_id: &str,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<(String, i64), ApiError> {
    let Some(principal) = ctx.auth_user.as_ref() else {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    };
    let Some(user) = rt.storage.find_user_by_id(&principal.user_id) else {
        return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
    };
    if user.status != "active" || rt.auth_ext.is_some_and(|ext| ext.is_user_merged(&principal.user_id)) {
        return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
    }
    let Some(ledger_mutex) = rt.org_ledger else {
        return Err(ApiError::not_found("접근 가능한 조직이 없어요."));
    };
    let read_membership = || -> Result<(Option<String>, i64), ApiError> {
        let guard = ledger_mutex
            .lock()
            .map_err(|_| ApiError::new(500, json!({ "error": "Organization state poisoned" })))?;
        let role = guard.org_members.get(&format!("{org_id}:{}", principal.user_id)).map(|m| m.role.clone());
        let rev = guard.organizations.get(org_id).map(|o| o.revision).unwrap_or(0);
        Ok((role, rev))
    };
    let (role_opt, revision) = if let Some(core) = rt.core {
        core.journal.run(core, ledger_mutex, true, read_membership)?
    } else {
        read_membership()?
    };
    let Some(role) = role_opt else {
        return Err(ApiError::not_found("접근 가능한 조직이 없어요."));
    };
    if !matches!(role.as_str(), "owner" | "admin") {
        return Err(ApiError::forbidden("조직 SSO 설정 권한이 필요해요."));
    }
    Ok((principal.user_id.clone(), revision))
}

fn list_providers(org_id: &str, ctx: &RequestContext, rt: &SsoRuntime<'_>) -> Result<HttpResponse, ApiError> {
    let _ = require_org_manager(org_id, ctx, rt)?;
    let guard = rt.sso.inner.read().map_err(|_| poisoned_err())?;
    let mut rows: Vec<&OrganizationSsoProviderRecord> =
        guard.providers.values().filter(|p| p.organization_id == org_id).collect();
    rows.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
    let providers: Vec<Value> = rows
        .into_iter()
        .map(|row| to_provider_summary(row, linked_member_count(&guard, &row.id)))
        .collect();
    Ok(private_json(200, &json!({ "providers": providers })))
}

fn get_provider(
    org_id: &str,
    provider_id: &str,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let _ = require_org_manager(org_id, ctx, rt)?;
    let (summary, user_ids) = {
        let guard = rt.sso.inner.read().map_err(|_| poisoned_err())?;
        let row = guard
            .providers
            .get(provider_id)
            .filter(|p| p.organization_id == org_id)
            .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?;
        let account_key = sso_account_provider(provider_id);
        let uids: Vec<String> = guard
            .sso_accounts
            .iter()
            .filter(|((prov, _), _)| prov == &account_key)
            .map(|(_, uid)| uid.clone())
            .collect();
        (to_provider_summary(row, uids.len()), uids)
    };
    let mut members: Vec<(String, String, Option<String>)> = user_ids
        .into_iter()
        .filter_map(|uid| {
            let u = rt.storage.find_user_by_id(&uid)?;
            let display = u.name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("구성원").to_string();
            Some((uid, display, (!u.email.is_empty()).then_some(u.email)))
        })
        .collect();
    members.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));
    let member_json: Vec<Value> = members
        .into_iter()
        .map(|(user_id, display_name, email)| json!({ "userId": user_id, "displayName": display_name, "email": email }))
        .collect();
    Ok(private_json(200, &json!({ "provider": summary, "members": member_json })))
}

fn create_provider(
    org_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_rev) = require_org_manager(org_id, ctx, rt)?;
    let input: CreateProviderBody = parse_strict_body(req)?;
    validate_kind(&input.kind)?;
    let display_name = validate_display_name(&input.display_name)?;
    validate_raw_domains_bounds(&input.allowed_domains)?;
    let allowed_domains =
        normalize_sso_allowed_domains(&input.allowed_domains).ok_or_else(|| conflict("허용 도메인이 올바르지 않아요."))?;

    let (mut client_id, mut secret_ct, mut saml_sso_url, mut saml_cert) = (None, None, None, None);
    let (mut sign_authn, mut sig_alg, mut sign_pk_ct, mut sign_cert) =
        (false, "rsa-sha256".to_string(), None, None);

    let issuer = if input.kind == "oidc" {
        let (Some(cid), Some(csec)) = (
            opt_trimmed_bounded(input.client_id.as_deref(), 1, 320)?,
            opt_raw_bounded(input.client_secret.as_deref(), 1, 500)?,
        ) else {
            return Err(conflict("client_id와 client_secret이 필요해요."));
        };
        let norm_issuer = normalize_sso_issuer(&input.issuer)
            .ok_or_else(|| conflict("회사 계정 제공자 주소가 올바르지 않아요."))?;
        let key = require_encryption_key()?;
        client_id = Some(cid);
        secret_ct = Some(
            encrypt_client_secret(&csec, &key)
                .map_err(|_| ApiError::new(503, json!({ "error": "시크릿 암호화에 실패했어요." })))?,
        );
        norm_issuer
    } else {
        let (Some(raw_sso), Some(raw_cert)) = (
            opt_trimmed_bounded(input.saml_sso_url.as_deref(), 1, 2_048)?,
            opt_trimmed_bounded(input.saml_certificate.as_deref(), 1, 8_192)?,
        ) else {
            return Err(conflict("SAML IdP SSO URL과 서명 인증서가 필요해요."));
        };
        let (Some(ent), Some(sso_u), Some(cert_p)) = (
            normalize_saml_entity_id(&input.issuer),
            normalize_saml_sso_url(&raw_sso),
            normalize_cert_pem(&raw_cert),
        ) else {
            return Err(conflict("SAML IdP 엔티티 ID·SSO URL·서명 인증서가 올바르지 않아요."));
        };
        let signing = resolve_saml_signing(
            SamlSigningInput {
                sign_authn_request: input.saml_sign_authn_request,
                signature_algorithm: input.saml_signature_algorithm.as_deref(),
                signing_private_key: input.saml_signing_private_key.as_deref(),
                signing_certificate: input.saml_signing_certificate.as_deref(),
            },
            None,
        )?;
        saml_sso_url = Some(sso_u);
        saml_cert = Some(cert_p);
        sign_authn = signing.sign_authn_request;
        sig_alg = signing.signature_algorithm;
        sign_pk_ct = signing.signing_private_key_ciphertext;
        sign_cert = signing.signing_certificate;
        ent
    };

    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let id = random_uuid_v4();
    let rec = OrganizationSsoProviderRecord {
        id: id.clone(),
        organization_id: org_id.to_string(),
        kind: input.kind,
        display_name,
        issuer: issuer.clone(),
        client_id,
        client_secret_ciphertext: secret_ct,
        saml_sso_url,
        saml_certificate: saml_cert,
        saml_sign_authn_request: sign_authn,
        saml_signature_algorithm: sig_alg,
        saml_signing_private_key_ciphertext: sign_pk_ct,
        saml_signing_certificate: sign_cert,
        allowed_domains,
        auto_provision: input.auto_provision,
        require_sso: input.require_sso,
        enabled: input.enabled,
        created_at: now_iso.clone(),
        updated_at: now_iso.clone(),
    };

    let mut guard = rt.sso.inner.write().map_err(|_| poisoned_err())?;
    if guard.providers.values().filter(|p| p.organization_id == org_id).count() >= MAX_PROVIDERS_PER_ORG {
        return Err(conflict(&format!("조직당 SSO 제공자는 최대 {MAX_PROVIDERS_PER_ORG}개까지 등록할 수 있어요.")));
    }
    if guard.providers.values().any(|p| p.organization_id == org_id && p.issuer == issuer) {
        return Err(conflict("같은 회사 계정 제공자가 이미 등록되어 있어요."));
    }
    let summary = to_provider_summary(&rec, 0);
    guard.providers.insert(id.clone(), rec);
    guard.append_audit(org_id, &actor_id, "organization.sso.provider-created", &id, org_rev, &now_iso);
    Ok(private_json(201, &summary))
}

fn update_provider(
    org_id: &str,
    provider_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_rev) = require_org_manager(org_id, ctx, rt)?;
    let input: UpdateProviderBody = parse_strict_body(req)?;
    validate_kind(&input.kind)?;
    let display_name = validate_display_name(&input.display_name)?;
    validate_raw_domains_bounds(&input.allowed_domains)?;
    let allowed_domains =
        normalize_sso_allowed_domains(&input.allowed_domains).ok_or_else(|| conflict("허용 도메인이 올바르지 않아요."))?;

    let mut guard = rt.sso.inner.write().map_err(|_| poisoned_err())?;
    let existing = guard
        .providers
        .get(provider_id)
        .filter(|p| p.organization_id == org_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?;
    let existing_kind = if existing.kind == "saml" { "saml" } else { "oidc" };
    if existing_kind != input.kind {
        return Err(conflict("제공자 종류는 바꿀 수 없어요. 삭제한 뒤 다시 등록해 주세요."));
    }

    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let mut updated = existing.clone();
    updated.display_name = display_name;
    updated.allowed_domains = allowed_domains;
    updated.auto_provision = input.auto_provision;
    updated.require_sso = input.require_sso;
    updated.enabled = input.enabled;
    updated.updated_at = now_iso.clone();

    if input.kind == "oidc" {
        if let Some(cid) = opt_trimmed_bounded(input.client_id.as_deref(), 1, 320)? {
            updated.client_id = Some(cid);
        }
        if let Some(csec) = opt_raw_bounded(input.client_secret.as_deref(), 1, 500)? {
            let key = require_encryption_key()?;
            updated.client_secret_ciphertext = Some(
                encrypt_client_secret(&csec, &key)
                    .map_err(|_| ApiError::new(503, json!({ "error": "시크릿 암호화에 실패했어요." })))?,
            );
        }
    } else {
        let next_sso = match opt_trimmed_bounded(input.saml_sso_url.as_deref(), 1, 2_048)? {
            Some(raw) => normalize_saml_sso_url(&raw),
            None => existing.saml_sso_url.clone(),
        };
        let next_cert = match opt_trimmed_bounded(input.saml_certificate.as_deref(), 1, 8_192)? {
            Some(raw) => normalize_cert_pem(&raw),
            None => existing.saml_certificate.clone(),
        };
        let (Some(sso_u), Some(cert_p)) = (next_sso, next_cert) else {
            return Err(conflict("SAML IdP SSO URL·서명 인증서가 올바르지 않아요."));
        };
        let signing = resolve_saml_signing(
            SamlSigningInput {
                sign_authn_request: input.saml_sign_authn_request,
                signature_algorithm: input.saml_signature_algorithm.as_deref(),
                signing_private_key: input.saml_signing_private_key.as_deref(),
                signing_certificate: input.saml_signing_certificate.as_deref(),
            },
            Some(&SamlSigningState {
                sign_authn_request: existing.saml_sign_authn_request,
                signature_algorithm: existing.saml_signature_algorithm.clone(),
                signing_private_key_ciphertext: existing.saml_signing_private_key_ciphertext.clone(),
                signing_certificate: existing.saml_signing_certificate.clone(),
            }),
        )?;
        updated.saml_sso_url = Some(sso_u);
        updated.saml_certificate = Some(cert_p);
        updated.saml_sign_authn_request = signing.sign_authn_request;
        updated.saml_signature_algorithm = signing.signature_algorithm;
        updated.saml_signing_private_key_ciphertext = signing.signing_private_key_ciphertext;
        updated.saml_signing_certificate = signing.signing_certificate;
    }

    let linked = linked_member_count(&guard, provider_id);
    let summary = to_provider_summary(&updated, linked);
    guard.providers.insert(provider_id.to_string(), updated);
    guard.append_audit(org_id, &actor_id, "organization.sso.provider-updated", provider_id, org_rev, &now_iso);
    Ok(private_json(200, &summary))
}

fn delete_provider(
    org_id: &str,
    provider_id: &str,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_rev) = require_org_manager(org_id, ctx, rt)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let mut guard = rt.sso.inner.write().map_err(|_| poisoned_err())?;
    if !guard.providers.get(provider_id).is_some_and(|p| p.organization_id == org_id) {
        return Err(ApiError::not_found("SSO 제공자를 찾을 수 없어요."));
    }
    let account_key = sso_account_provider(provider_id);
    guard.sso_accounts.retain(|(prov, _), _| prov != &account_key);
    guard.providers.remove(provider_id);
    guard.append_audit(org_id, &actor_id, "organization.sso.provider-deleted", provider_id, org_rev, &now_iso);
    Ok(private_json(200, &json!({ "deleted": true })))
}

fn get_saml_sp_metadata(
    org_id: &str,
    provider_id: &str,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let _ = require_org_manager(org_id, ctx, rt)?;
    let row = {
        let guard = rt.sso.inner.read().map_err(|_| poisoned_err())?;
        guard
            .providers
            .get(provider_id)
            .filter(|p| p.organization_id == org_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("SSO 제공자를 찾을 수 없어요."))?
    };
    if row.kind != "saml" || row.saml_sso_url.is_none() || row.saml_certificate.is_none() {
        return Err(ApiError::not_found("SAML 제공자를 찾을 수 없어요."));
    }
    let callback_url = resolve_sso_callback_url(provider_id, rt.config);
    let base_url = saml_base_url_from_callback_url(&callback_url)
        .ok_or_else(|| ApiError::not_found("SAML 제공자를 찾을 수 없어요."))?;
    let signing_cert = if row.saml_sign_authn_request {
        let (Some(ref ct), Some(ref cert)) =
            (&row.saml_signing_private_key_ciphertext, &row.saml_signing_certificate)
        else {
            return Err(ApiError::not_found("SAML 제공자를 찾을 수 없어요."));
        };
        let key = require_encryption_key()?;
        let priv_pem = decrypt_sp_signing_private_key(ct, &key)
            .map_err(|_| ApiError::new(503, json!({ "error": "SP 서명 개인키를 복호화하지 못했어요." })))?;
        if !verify_sp_signing_key_pair(&priv_pem, cert) {
            return Err(ApiError::not_found("SAML 제공자를 찾을 수 없어요."));
        }
        Some(cert.as_str())
    } else {
        None
    };
    Ok(private_json(200, &json!({ "metadataXml": build_saml_sp_metadata(provider_id, &base_url, signing_cert) })))
}

fn parse_saml_metadata(
    org_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let _ = require_org_manager(org_id, ctx, rt)?;
    let input: ParseSamlMetadataBody = parse_strict_body(req)?;
    if input.metadata_xml.is_empty() || input.metadata_xml.len() > 65_536 {
        return Err(ApiError::bad_request("유효한 SAML 메타데이터 XML이 필요해요."));
    }
    match parse_saml_idp_metadata(&input.metadata_xml) {
        Ok(p) => Ok(private_json(
            200,
            &json!({ "ok": true, "entityId": p.entity_id, "ssoUrl": p.sso_url, "certificate": p.certificate }),
        )),
        Err(reason) => Err(ApiError::new(
            400,
            json!({ "statusCode": 400, "error": "Bad Request", "message": reason, "reason": reason }),
        )),
    }
}

fn revoke_member(
    org_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    rt: &SsoRuntime<'_>,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_rev) = require_org_manager(org_id, ctx, rt)?;
    let input: RevokeMemberBody = parse_strict_body(req)?;
    let target_uid = require_valid_id(&input.user_id, "userId")?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let mut guard = rt.sso.inner.write().map_err(|_| poisoned_err())?;
    let org_provider_keys: Vec<String> = guard
        .providers
        .values()
        .filter(|p| p.organization_id == org_id)
        .map(|p| sso_account_provider(&p.id))
        .collect();
    let before = guard.sso_accounts.len();
    guard
        .sso_accounts
        .retain(|(prov, _), uid| !(uid == target_uid && org_provider_keys.contains(prov)));
    let revoked_count = before.saturating_sub(guard.sso_accounts.len());
    guard.append_audit(org_id, &actor_id, "organization.sso.member-links-revoked", target_uid, org_rev, &now_iso);
    Ok(private_json(200, &json!({ "revokedCount": revoked_count })))
}

// ── 요약 직렬화 & 입력 검증 헬퍼 ─────────────────────────────────────────────

pub(super) fn to_provider_summary(row: &OrganizationSsoProviderRecord, linked_count: usize) -> Value {
    let kind = if row.kind == "saml" { "saml" } else { "oidc" };
    let sig_alg = row.saml_sign_authn_request.then(|| {
        normalize_saml_signature_algorithm(Some(&row.saml_signature_algorithm))
    });
    json!({
        "id": row.id,
        "organizationId": row.organization_id,
        "kind": kind,
        "displayName": row.display_name,
        "issuer": row.issuer,
        "issuerHost": sso_issuer_host(&row.issuer),
        "clientIdMasked": row.client_id.as_deref().map(|c| format!("{}…", c.chars().take(4).collect::<String>())),
        "samlSsoUrl": row.saml_sso_url,
        "samlCertificateFingerprint": row.saml_certificate.as_deref().and_then(cert_fingerprint_sha256),
        "samlSignAuthnRequest": row.saml_sign_authn_request,
        "samlSignatureAlgorithm": sig_alg,
        "samlSigningCertificateFingerprint": row.saml_signing_certificate.as_deref().and_then(cert_fingerprint_sha256),
        "allowedDomains": row.allowed_domains,
        "autoProvision": row.auto_provision,
        "requireSso": row.require_sso,
        "enabled": row.enabled,
        "linkedMemberCount": linked_count,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    })
}

fn linked_member_count(inner: &OrganizationSsoInner, provider_id: &str) -> usize {
    let key = sso_account_provider(provider_id);
    inner.sso_accounts.keys().filter(|(prov, _)| prov == &key).count()
}

struct SamlSigningInput<'a> {
    sign_authn_request: Option<bool>,
    signature_algorithm: Option<&'a str>,
    signing_private_key: Option<&'a str>,
    signing_certificate: Option<&'a str>,
}

struct SamlSigningState {
    sign_authn_request: bool,
    signature_algorithm: String,
    signing_private_key_ciphertext: Option<String>,
    signing_certificate: Option<String>,
}

fn resolve_saml_signing(
    input: SamlSigningInput<'_>,
    existing: Option<&SamlSigningState>,
) -> Result<SamlSigningState, ApiError> {
    if let Some(alg) = input.signature_algorithm {
        if alg != "rsa-sha256" && alg != "rsa-sha1" {
            return Err(ApiError::bad_request("지원하지 않는 SAML 서명 알고리즘이에요."));
        }
    }
    if input.signing_private_key.is_some() != input.signing_certificate.is_some() {
        return Err(conflict("SP 서명 개인키와 인증서는 함께 입력해 주세요."));
    }
    let sign_authn_request = input
        .sign_authn_request
        .or_else(|| existing.map(|e| e.sign_authn_request))
        .unwrap_or(false);
    let signature_algorithm = normalize_saml_signature_algorithm(
        input.signature_algorithm.or_else(|| existing.map(|e| e.signature_algorithm.as_str())),
    )
    .to_string();
    let mut signing_private_key_ciphertext = existing.and_then(|e| e.signing_private_key_ciphertext.clone());
    let mut signing_certificate = existing.and_then(|e| e.signing_certificate.clone());

    if let (Some(raw_key), Some(raw_cert)) = (input.signing_private_key, input.signing_certificate) {
        if raw_key.is_empty() || raw_key.len() > 8_192 || raw_cert.trim().is_empty() || raw_cert.trim().len() > 8_192 {
            return Err(ApiError::bad_request("SP 서명 키 또는 인증서 길이가 올바르지 않아요."));
        }
        let (Some(pk), Some(cert)) = (
            normalize_sp_signing_private_key_pem(raw_key),
            normalize_cert_pem(raw_cert),
        ) else {
            return Err(conflict("SP 서명 개인키와 인증서가 올바르지 않거나 같은 키 쌍이 아니에요."));
        };
        if !verify_sp_signing_key_pair(&pk, &cert) {
            return Err(conflict("SP 서명 개인키와 인증서가 올바르지 않거나 같은 키 쌍이 아니에요."));
        }
        let enc_key = require_encryption_key()?;
        signing_private_key_ciphertext = Some(
            encrypt_sp_signing_private_key(&pk, &enc_key)
                .map_err(|_| ApiError::new(503, json!({ "error": "SP 서명 개인키 암호화에 실패했어요." })))?,
        );
        signing_certificate = Some(cert);
    }
    if sign_authn_request && (signing_private_key_ciphertext.is_none() || signing_certificate.is_none()) {
        return Err(conflict("서명을 켜려면 SP 서명 개인키와 인증서가 필요해요."));
    }
    Ok(SamlSigningState { sign_authn_request, signature_algorithm, signing_private_key_ciphertext, signing_certificate })
}

fn parse_strict_body<T: serde::de::DeserializeOwned>(req: &HttpRequest) -> Result<T, ApiError> {
    serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("요청 본문 형식이 올바르지 않아요."))
}
fn validate_kind(kind: &str) -> Result<(), ApiError> {
    if kind != "oidc" && kind != "saml" {
        return Err(ApiError::bad_request("지원하지 않는 SSO 제공자 종류예요."));
    }
    Ok(())
}
fn validate_display_name(raw: &str) -> Result<String, ApiError> {
    let t = raw.trim();
    if !(1..=80).contains(&t.chars().count()) {
        return Err(ApiError::bad_request("표시 이름은 1~80자여야 해요."));
    }
    Ok(t.to_string())
}
fn validate_raw_domains_bounds(domains: &[String]) -> Result<(), ApiError> {
    if domains.is_empty() || domains.len() > 10 || domains.iter().any(|d| d.trim().is_empty() || d.trim().len() > 253) {
        return Err(ApiError::bad_request("허용 도메인 형식이 올바르지 않아요."));
    }
    Ok(())
}
fn opt_trimmed_bounded(raw: Option<&str>, min: usize, max: usize) -> Result<Option<String>, ApiError> {
    let Some(s) = raw else { return Ok(None); };
    let t = s.trim();
    if !(min..=max).contains(&t.len()) {
        return Err(ApiError::bad_request("입력값 길이가 올바르지 않아요."));
    }
    Ok(Some(t.to_string()))
}
fn opt_raw_bounded(raw: Option<&str>, min: usize, max: usize) -> Result<Option<String>, ApiError> {
    let Some(s) = raw else { return Ok(None); };
    if !(min..=max).contains(&s.len()) {
        return Err(ApiError::bad_request("입력값 길이가 올바르지 않아요."));
    }
    Ok(Some(s.to_string()))
}
fn conflict(message: &str) -> ApiError {
    ApiError::new(409, json!({ "statusCode": 409, "error": "Conflict", "message": message }))
}
fn poisoned_err() -> ApiError {
    ApiError::new(500, json!({ "error": "SSO state poisoned" }))
}
