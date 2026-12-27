#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 조직 SSO(OIDC·SAML 2.0) 저장소 (런타임 DDL 금지).
//! - NestJS `organization-sso.repository.ts`, `organization-sso-records.ts`,
//!   `packages/contracts/src/organization-sso.ts` 및 마이그레이션 0144·0147·0152 계약 패리티.
//! - 공개 투영(`SsoProviderSummary`, `SsoProviderDetail`, `SsoDiscoverResult`)은
//!   `client_secret_ciphertext`, `saml_signing_private_key_ciphertext`를 SELECT·필드·직렬화에서 제외한다.

use std::fmt;

use serde::{Deserialize, Serialize};
use tokio_postgres::types::FromSql;
use tokio_postgres::Row;
use url::{Host, Url};

use crate::crypto::{random_uuid_v4, sha256};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::credentials::{
    empty_creator_role_profile_v2, normalize_session_version, BUMP_SESSION_VERSION_SQL,
    DELETE_USER_SESSIONS_SQL,
};
use super::{is_unique_violation, map_pg_unavailable, normalize_email};

pub use super::credentials::has_require_sso_for_password_login;

pub const SSO_ADVISORY_LOCK_CLASS: i32 = 173_205;
pub const SSO_ADVISORY_LOCK_KEY: i32 = 1_103;
pub const MAX_PROVIDERS_PER_ORG: i32 = 3;
pub const MAX_DOMAINS_PER_PROVIDER: usize = 10;
pub const MAX_MEMBERS_PER_ORG: i32 = 50;
pub const MAX_DISPLAY_NAME_CHARS: usize = 80;
pub const MAX_CLIENT_ID_CHARS: usize = 320;
pub const MAX_ENTITY_ID_CHARS: usize = 320;
pub const MAX_CIPHERTEXT_CHARS: usize = 8_000;
pub const MAX_SAML_SSO_URL_CHARS: usize = 2_048;
pub const MAX_PEM_CHARS: usize = 8_192;
const AVATAR_COLORS: [&str; 6] = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];

pub const SSO_ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(173205, 1103)";
const SELECT_ACTIVE_USER_SQL: &str = r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active'"#;
const SELECT_ACTIVE_USER_FOR_SHARE_SQL: &str = r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_MEMBER_ROLE_SQL: &str = r#"SELECT role::text FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text"#;
const SELECT_ORG_REVISION_SQL: &str = r#"SELECT revision::int4 FROM public.production_organization WHERE id = $1::text"#;
const INSERT_AUDIT_SQL: &str = r#"INSERT INTO public.production_organization_audit (organization_id, actor_user_id, action, target_id, revision) VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4)"#;
pub const LIST_PROVIDERS_SQL: &str = r#"SELECT p.id::text, p.organization_id::text, p.kind::text, p.display_name::text, p.issuer::text, p.client_id::text, p.saml_sso_url::text, p.saml_certificate::text, p.saml_sign_authn_request, p.saml_signature_algorithm::text, p.saml_signing_certificate::text, p.allowed_domains, p.auto_provision, p.require_sso, p.enabled, to_char((p.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((p.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (SELECT count(*)::int4 FROM public."account" a WHERE a."provider" = ('sso:' || p.id)) FROM public.organization_sso_provider p WHERE p.organization_id = $1::text ORDER BY p.created_at, p.id"#;
pub const GET_PROVIDER_SUMMARY_SQL: &str = r#"SELECT p.id::text, p.organization_id::text, p.kind::text, p.display_name::text, p.issuer::text, p.client_id::text, p.saml_sso_url::text, p.saml_certificate::text, p.saml_sign_authn_request, p.saml_signature_algorithm::text, p.saml_signing_certificate::text, p.allowed_domains, p.auto_provision, p.require_sso, p.enabled, to_char((p.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((p.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (SELECT count(*)::int4 FROM public."account" a WHERE a."provider" = ('sso:' || p.id)) FROM public.organization_sso_provider p WHERE p.id = $1::text AND p.organization_id = $2::text"#;
const LIST_PROVIDER_MEMBERS_SQL: &str = r#"SELECT a."userId"::text, COALESCE(u."name"::text, '구성원'), u."email"::text FROM public."account" a JOIN public."user" u ON u."id" = a."userId" WHERE a."provider" = $1::text ORDER BY u."email", a."userId""#;
pub const DISCOVER_PROVIDERS_SQL: &str = r#"SELECT id::text, organization_id::text, display_name::text, issuer::text FROM public.organization_sso_provider WHERE enabled = TRUE AND $1::text = ANY(allowed_domains) ORDER BY created_at, id"#;
const SELECT_ENABLED_PROVIDER_FOR_AUTH_SQL: &str = r#"SELECT id::text, organization_id::text, kind::text, display_name::text, issuer::text, client_id::text, client_secret_ciphertext::text, saml_sso_url::text, saml_certificate::text, saml_sign_authn_request, saml_signature_algorithm::text, saml_signing_private_key_ciphertext::text, saml_signing_certificate::text, allowed_domains, auto_provision, require_sso, enabled FROM public.organization_sso_provider WHERE id = $1::text AND enabled = TRUE"#;
const SELECT_PROVIDER_FOR_METADATA_SQL: &str = r#"SELECT id::text, organization_id::text, kind::text, display_name::text, issuer::text, client_id::text, client_secret_ciphertext::text, saml_sso_url::text, saml_certificate::text, saml_sign_authn_request, saml_signature_algorithm::text, saml_signing_private_key_ciphertext::text, saml_signing_certificate::text, allowed_domains, auto_provision, require_sso, enabled FROM public.organization_sso_provider WHERE id = $1::text AND organization_id = $2::text"#;
const SELECT_PROVIDER_FOR_UPDATE_SQL: &str = r#"SELECT id::text, organization_id::text, kind::text, display_name::text, issuer::text, client_id::text, client_secret_ciphertext::text, saml_sso_url::text, saml_certificate::text, saml_sign_authn_request, saml_signature_algorithm::text, saml_signing_private_key_ciphertext::text, saml_signing_certificate::text, allowed_domains, auto_provision, require_sso, enabled FROM public.organization_sso_provider WHERE id = $1::text AND organization_id = $2::text FOR UPDATE"#;
const COUNT_ORG_PROVIDERS_SQL: &str = r#"SELECT count(*)::int4 FROM public.organization_sso_provider WHERE organization_id = $1::text"#;
const INSERT_PROVIDER_SQL: &str = r#"INSERT INTO public.organization_sso_provider (id, organization_id, display_name, issuer, client_id, client_secret_ciphertext, allowed_domains, auto_provision, require_sso, enabled, created_by, kind, saml_sso_url, saml_certificate, saml_sign_authn_request, saml_signature_algorithm, saml_signing_private_key_ciphertext, saml_signing_certificate) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text[], $8::boolean, $9::boolean, $10::boolean, $11::text, $12::text, $13::text, $14::text, $15::boolean, $16::text, $17::text, $18::text)"#;
const UPDATE_OIDC_PROVIDER_SQL: &str = r#"UPDATE public.organization_sso_provider SET display_name = $3::text, client_id = $4::text, client_secret_ciphertext = $5::text, allowed_domains = $6::text[], auto_provision = $7::boolean, require_sso = $8::boolean, enabled = $9::boolean, updated_at = now() WHERE id = $1::text AND organization_id = $2::text"#;
const UPDATE_SAML_PROVIDER_SQL: &str = r#"UPDATE public.organization_sso_provider SET display_name = $3::text, saml_sso_url = $4::text, saml_certificate = $5::text, allowed_domains = $6::text[], auto_provision = $7::boolean, require_sso = $8::boolean, enabled = $9::boolean, saml_sign_authn_request = $10::boolean, saml_signature_algorithm = $11::text, saml_signing_private_key_ciphertext = $12::text, saml_signing_certificate = $13::text, updated_at = now() WHERE id = $1::text AND organization_id = $2::text"#;
const DELETE_PROVIDER_ACCOUNTS_SQL: &str = r#"DELETE FROM public."account" WHERE "provider" = $1::text"#;
const DELETE_PROVIDER_SQL: &str = r#"DELETE FROM public.organization_sso_provider WHERE id = $1::text AND organization_id = $2::text"#;
const DELETE_ORG_MEMBER_SSO_ACCOUNTS_SQL: &str = r#"DELETE FROM public."account" a USING public.organization_sso_provider p WHERE p.organization_id = $1::text AND a."provider" = ('sso:' || p.id) AND a."userId" = $2::text"#;
pub const SELECT_ENABLED_PROVIDER_FOR_PROVISION_SQL: &str = r#"SELECT id::text, organization_id::text, allowed_domains, auto_provision FROM public.organization_sso_provider WHERE id = $1::text AND enabled = TRUE"#;
const FIND_SSO_ACCOUNT_USER_SQL: &str = r#"SELECT "userId"::text FROM public."account" WHERE "provider" = $1::text AND "providerAccountId" = $2::text LIMIT 1"#;
const FIND_USER_BY_EMAIL_SQL: &str = r#"SELECT id::text, COALESCE(NULLIF(BTRIM(status::text), ''), 'active'), ("emailVerified" IS NOT NULL) FROM public."user" WHERE lower(btrim(email::text)) = $1::text LIMIT 1"#;
const FIND_PENDING_INVITE_FOR_UPDATE_SQL: &str = r#"SELECT id::text, role::text FROM public.production_organization_invite WHERE organization_id = $1::text AND email = $2::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now() LIMIT 1 FOR UPDATE"#;
pub const INSERT_SSO_USER_SQL: &str = r#"INSERT INTO public."user" ("id", "name", "email", "emailVerified", "image", "avatar", "role", "status", "sessionVersion", "creatorRoleProfile", "createdAt") VALUES ($1::text, $2::text, $3::text, (now() AT TIME ZONE 'UTC'), $4::text, $5::text, 'user', 'active', 1, $6::jsonb, (now() AT TIME ZONE 'UTC'))"#;
pub const INSERT_SSO_ACCOUNT_SQL: &str = r#"INSERT INTO public."account" ("userId", "type", "provider", "providerAccountId") VALUES ($1::text, 'oauth', $2::text, $3::text) ON CONFLICT DO NOTHING"#;
const COUNT_ORG_MEMBERS_SQL: &str = r#"SELECT count(*)::int4 FROM public.production_organization_member WHERE organization_id = $1::text"#;
const INSERT_ORG_MEMBER_SQL: &str = r#"INSERT INTO public.production_organization_member (organization_id, user_id, role) VALUES ($1::text, $2::text, $3::text)"#;
const ACCEPT_ORG_INVITE_SQL: &str = r#"UPDATE public.production_organization_invite SET accepted_at = now() WHERE organization_id = $1::text AND email = $2::text AND revoked_at IS NULL AND accepted_at IS NULL"#;
const BUMP_ORG_REVISION_SQL: &str = r#"UPDATE public.production_organization SET revision = revision + 1, updated_at = now() WHERE id = $1::text"#;
const SELECT_ACTIVE_SESSION_VERSION_SQL: &str = r#"SELECT COALESCE("sessionVersion", 1)::int4 FROM public."user" WHERE id = $1::text AND status = 'active'"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SsoProviderKind { Oidc, Saml }
impl SsoProviderKind {
    pub const fn as_str(self) -> &'static str { match self { Self::Oidc => "oidc", Self::Saml => "saml" } }
    pub fn parse(raw: &str) -> Result<Self, PgRwError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "oidc" => Ok(Self::Oidc), "saml" => Ok(Self::Saml),
            _ => Err(PgRwError::BadRequest("지원하지 않는 SSO 제공자 종류예요.".to_string())),
        }
    }
    pub fn from_db(raw: &str) -> Self { if raw == "saml" { Self::Saml } else { Self::Oidc } }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SamlSignatureAlgorithm { #[serde(rename = "rsa-sha256")] RsaSha256, #[serde(rename = "rsa-sha1")] RsaSha1 }
impl SamlSignatureAlgorithm {
    pub const fn as_str(self) -> &'static str { match self { Self::RsaSha256 => "rsa-sha256", Self::RsaSha1 => "rsa-sha1" } }
    pub fn parse(raw: &str) -> Result<Self, PgRwError> {
        match raw.trim() {
            "rsa-sha256" => Ok(Self::RsaSha256), "rsa-sha1" => Ok(Self::RsaSha1),
            _ => Err(PgRwError::BadRequest("지원하지 않는 SAML 서명 알고리즘이에요.".to_string())),
        }
    }
    pub fn normalize_db(raw: &str) -> Self { if raw == "rsa-sha1" { Self::RsaSha1 } else { Self::RsaSha256 } }
}

/// 관리 화면용 공개 요약 (비밀 암호문·개인키 필드 없음).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SsoProviderSummary {
    pub id: String, pub organization_id: String, pub kind: SsoProviderKind, pub display_name: String,
    pub issuer: String, pub issuer_host: String, pub client_id_masked: Option<String>,
    pub saml_sso_url: Option<String>, pub saml_certificate_fingerprint: Option<String>,
    pub saml_sign_authn_request: bool, pub saml_signature_algorithm: Option<SamlSignatureAlgorithm>,
    pub saml_signing_certificate_fingerprint: Option<String>, pub allowed_domains: Vec<String>,
    pub auto_provision: bool, pub require_sso: bool, pub enabled: bool,
    pub linked_member_count: i32, pub created_at: String, pub updated_at: String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SsoMemberLink { pub user_id: String, pub display_name: String, pub email: Option<String> }
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SsoProviderDetail { pub provider: SsoProviderSummary, pub members: Vec<SsoMemberLink> }
/// 도메인 탐색용 공개 응답 (비밀 암호문·개인키 필드 없음).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SsoDiscoverResult { pub provider_id: String, pub organization_id: String, pub display_name: String, pub issuer_host: String }

/// 내부 인증 흐름 전용 구조체 (`Serialize` 미구현, `Debug` 암호문 마스킹).
#[derive(Clone, PartialEq, Eq)]
pub struct SsoProviderAuthConfig {
    pub id: String, pub organization_id: String, pub kind: SsoProviderKind, pub display_name: String,
    pub issuer: String, pub client_id: Option<String>, pub client_secret_ciphertext: Option<String>,
    pub saml_sso_url: Option<String>, pub saml_certificate: Option<String>, pub saml_sign_authn_request: bool,
    pub saml_signature_algorithm: SamlSignatureAlgorithm, pub saml_signing_private_key_ciphertext: Option<String>,
    pub saml_signing_certificate: Option<String>, pub allowed_domains: Vec<String>,
    pub auto_provision: bool, pub require_sso: bool, pub enabled: bool,
}
impl fmt::Debug for SsoProviderAuthConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SsoProviderAuthConfig")
            .field("id", &self.id).field("organization_id", &self.organization_id).field("kind", &self.kind)
            .field("display_name", &self.display_name).field("issuer", &self.issuer)
            .field("client_id_masked", &self.client_id.as_deref().map(mask_sso_client_id))
            .field("client_secret_ciphertext", &self.client_secret_ciphertext.as_ref().map(|_| "[REDACTED]"))
            .field("saml_sso_url", &self.saml_sso_url).field("saml_sign_authn_request", &self.saml_sign_authn_request)
            .field("saml_signature_algorithm", &self.saml_signature_algorithm)
            .field("saml_signing_private_key_ciphertext", &self.saml_signing_private_key_ciphertext.as_ref().map(|_| "[REDACTED]"))
            .field("allowed_domains", &self.allowed_domains).field("auto_provision", &self.auto_provision)
            .field("require_sso", &self.require_sso).field("enabled", &self.enabled)
            .finish()
    }
}

#[derive(Clone)]
pub struct CreateSsoProviderInput {
    pub kind: SsoProviderKind, pub display_name: String, pub issuer: String,
    pub client_id: Option<String>, pub client_secret_ciphertext: Option<String>,
    pub saml_sso_url: Option<String>, pub saml_certificate: Option<String>,
    pub saml_sign_authn_request: bool, pub saml_signature_algorithm: Option<SamlSignatureAlgorithm>,
    pub saml_signing_private_key_ciphertext: Option<String>, pub saml_signing_certificate: Option<String>,
    pub allowed_domains: Vec<String>, pub auto_provision: bool, pub require_sso: bool, pub enabled: bool,
}
#[derive(Clone)]
pub struct UpdateSsoProviderInput {
    pub kind: SsoProviderKind, pub display_name: String,
    pub client_id: Option<String>, pub client_secret_ciphertext: Option<String>,
    pub saml_sso_url: Option<String>, pub saml_certificate: Option<String>,
    pub saml_sign_authn_request: Option<bool>, pub saml_signature_algorithm: Option<SamlSignatureAlgorithm>,
    pub saml_signing_private_key_ciphertext: Option<String>, pub saml_signing_certificate: Option<String>,
    pub allowed_domains: Vec<String>, pub auto_provision: bool, pub require_sso: bool, pub enabled: bool,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SsoVerifiedIdentity { pub subject: String, pub email: String, pub name: Option<String>, pub picture: Option<String> }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SsoProvisionOutcome {
    pub user_id: String, pub email: String, pub name: String, pub session_version: u64,
    pub is_new_account: bool, pub organization_id: String, pub role: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RevokeSsoMemberOutcome { pub revoked_links: u64, pub session_version: Option<u64>, pub sessions_deleted: u64 }
struct SamlSigningState {
    sign_authn_request: bool, signature_algorithm: SamlSignatureAlgorithm,
    private_key_ciphertext: Option<String>, certificate: Option<String>,
}

pub fn sso_account_provider(provider_id: &str) -> String { format!("sso:{provider_id}") }
pub fn mask_sso_client_id(client_id: &str) -> String {
    if client_id.chars().count() <= 4 {
        "••••".to_string()
    } else {
        format!("{}…", client_id.chars().take(4).collect::<String>())
    }
}
pub fn sso_issuer_host(issuer: &str) -> String {
    Url::parse(issuer).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_else(|| issuer.to_string())
}
pub fn normalize_sso_domain(value: &str) -> Option<String> {
    let norm = value.trim().to_ascii_lowercase();
    let labels: Vec<&str> = norm.split('.').collect();
    if norm.is_empty() || norm.len() > 253 || labels.len() < 2 { return None; }
    for (idx, label) in labels.iter().enumerate() {
        let b = label.as_bytes();
        if b.is_empty() || b.len() > 63 { return None; }
        if idx + 1 == labels.len() {
            if b.len() < 2 || !b.iter().all(u8::is_ascii_lowercase) { return None; }
        } else if !b[0].is_ascii_alphanumeric() || !b[b.len() - 1].is_ascii_alphanumeric()
            || !b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
        { return None; }
    }
    Some(norm)
}
pub fn normalize_sso_allowed_domains(values: &[String]) -> Option<Vec<String>> {
    if values.is_empty() || values.len() > MAX_DOMAINS_PER_PROVIDER { return None; }
    let mut out = Vec::with_capacity(values.len());
    for raw in values {
        let d = normalize_sso_domain(raw)?;
        if out.contains(&d) { return None; }
        out.push(d);
    }
    Some(out)
}
pub fn sso_domain_of_email(email: &str) -> Option<String> {
    let t = email.trim();
    let at = t.rfind('@')?;
    (at >= 1 && at == t.find('@')?).then(|| normalize_sso_domain(&t[at + 1..])).flatten()
}
pub fn domain_allowed_for_provider(email: &str, allowed_domains: &[String]) -> bool {
    sso_domain_of_email(email).is_some_and(|d| allowed_domains.iter().any(|a| a.eq_ignore_ascii_case(&d)))
}
fn resolve_discover_domain(email_or_domain: &str) -> Option<String> {
    if email_or_domain.contains('@') { sso_domain_of_email(email_or_domain) } else { normalize_sso_domain(email_or_domain) }
}
fn is_public_https_host(url: &Url) -> bool {
    match url.host() {
        Some(Host::Ipv4(ip)) => { let o = ip.octets(); !(o[0] == 0 || ip.is_private() || ip.is_loopback() || ip.is_link_local() || (o[0] == 100 && (64..=127).contains(&o[1])) || o[0] >= 224) }
        Some(Host::Ipv6(ip)) => { let s = ip.segments(); !(ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() || (s[0] & 0xffc0) == 0xfe80 || (s[0] & 0xfe00) == 0xfc00 || ip.to_ipv4_mapped().is_some()) }
        Some(Host::Domain(raw)) => { let h = raw.trim_end_matches('.').to_ascii_lowercase(); h.contains('.') && h != "localhost" && !h.ends_with(".localhost") && !h.ends_with(".local") && !h.ends_with(".internal") }
        None => false,
    }
}
pub fn normalize_sso_issuer(value: &str) -> Option<String> {
    let t = value.trim();
    if t.is_empty() || t.len() > MAX_ENTITY_ID_CHARS { return None; }
    let url = Url::parse(t).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() || url.port().is_some() || !is_public_https_host(&url) { return None; }
    Some(format!("https://{}{}", url.host_str()?, url.path().trim_end_matches('/')))
}
pub fn normalize_saml_entity_id(value: &str) -> Option<String> {
    let t = value.trim();
    (!t.is_empty() && t.chars().count() <= MAX_ENTITY_ID_CHARS && t.chars().all(|c| (c as u32) > 0x20 && (c as u32) != 0x7f)).then(|| t.to_string())
}
pub fn normalize_saml_sso_url(value: &str) -> Option<String> {
    let t = value.trim();
    if t.is_empty() || t.len() > MAX_SAML_SSO_URL_CHARS { return None; }
    let url = Url::parse(t).ok()?;
    (url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.port().is_none()
        && is_public_https_host(&url))
        .then(|| t.to_string())
}
fn validate_display_name(raw: &str) -> Result<String, PgRwError> {
    let t = raw.trim();
    let n = t.chars().count();
    if n == 0 || n > MAX_DISPLAY_NAME_CHARS { Err(conflict("표시 이름이 올바르지 않아요.")) } else { Ok(t.to_string()) }
}
fn validate_ciphertext(raw: &str) -> Option<String> {
    let t = raw.trim();
    (!t.is_empty() && t.chars().count() <= MAX_CIPHERTEXT_CHARS).then(|| t.to_string())
}
fn decode_std_base64(input: &str) -> Option<Vec<u8>> {
    if input.is_empty() || !input.len().is_multiple_of(4) { return None; }
    let val = |b: u8| match b { b'A'..=b'Z' => Some(b - b'A'), b'a'..=b'z' => Some(b - b'a' + 26), b'0'..=b'9' => Some(b - b'0' + 52), b'+' => Some(62), b'/' => Some(63), _ => None };
    let mut out = Vec::with_capacity((input.len() / 4) * 3);
    for c in input.as_bytes().as_chunks::<4>().0 {
        let (v0, v1) = (val(c[0])?, val(c[1])?);
        out.push((v0 << 2) | (v1 >> 4));
        if c[2] != b'=' {
            let v2 = val(c[2])?;
            out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            if c[3] != b'=' { out.push(((v2 & 0x03) << 6) | val(c[3])?); }
        } else if c[3] != b'=' { return None; }
    }
    Some(out)
}
fn decode_cert_pem_der(value: &str) -> Option<(String, Vec<u8>)> {
    let t = value.trim();
    if t.is_empty() || t.len() > MAX_PEM_CHARS { return None; }
    let inner = t.strip_prefix("-----BEGIN CERTIFICATE-----")?.strip_suffix("-----END CERTIFICATE-----")?;
    if !inner.starts_with(char::is_whitespace) || !inner.ends_with(char::is_whitespace) { return None; }
    let body: String = inner.trim().chars().filter(|c| !matches!(c, '\r' | '\n')).collect();
    Some((t.to_string(), decode_std_base64(&body)?))
}
pub fn normalize_saml_certificate_pem(value: &str) -> Option<String> { decode_cert_pem_der(value).map(|(p, _)| p) }
pub fn saml_certificate_fingerprint(pem: &str) -> Option<String> {
    let (_, der) = decode_cert_pem_der(pem)?;
    Some(sha256(&der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":"))
}
fn avatar_for(seed: &str) -> &'static str {
    let (mut h, mut buf) = (0u32, [0u16; 2]);
    for ch in seed.chars() { h = h.wrapping_mul(31).wrapping_add(u32::from(ch.encode_utf16(&mut buf)[0])); }
    AVATAR_COLORS[(h as usize) % AVATAR_COLORS.len()]
}
fn conflict(msg: &str) -> PgRwError { PgRwError::Conflict { code: None, message: msg.to_string(), details: None } }
fn conflict_code(code: &str, msg: &str) -> PgRwError { PgRwError::Conflict { code: Some(code.to_string()), message: msg.to_string(), details: None } }
fn row_err(ctx: &'static str, err: tokio_postgres::Error) -> PgRwError { map_pg_unavailable(ctx, err) }
fn col<'a, T: FromSql<'a>>(r: &'a Row, i: usize, ctx: &'static str) -> Result<T, PgRwError> { r.try_get(i).map_err(|e| row_err(ctx, e)) }

fn resolve_saml_signing(
    sign_opt: Option<bool>, alg_opt: Option<SamlSignatureAlgorithm>, key_ct_opt: Option<&str>, cert_opt: Option<&str>, existing: Option<&SamlSigningState>,
) -> Result<SamlSigningState, PgRwError> {
    if key_ct_opt.is_some() != cert_opt.is_some() { return Err(conflict("SP 서명 개인키와 인증서는 함께 입력해 주세요.")); }
    let sign_authn_request = sign_opt.or_else(|| existing.map(|e| e.sign_authn_request)).unwrap_or(false);
    let signature_algorithm = alg_opt.or_else(|| existing.map(|e| e.signature_algorithm)).unwrap_or(SamlSignatureAlgorithm::RsaSha256);
    let mut private_key_ciphertext = existing.and_then(|e| e.private_key_ciphertext.clone());
    let mut certificate = existing.and_then(|e| e.certificate.clone());
    if let (Some(k), Some(c)) = (key_ct_opt, cert_opt) {
        private_key_ciphertext = Some(validate_ciphertext(k).ok_or_else(|| conflict("SP 서명 개인키 암호문이 올바르지 않아요."))?);
        certificate = Some(normalize_saml_certificate_pem(c).ok_or_else(|| conflict("SP 서명 인증서가 올바르지 않아요."))?);
    }
    if sign_authn_request && (private_key_ciphertext.is_none() || certificate.is_none()) { return Err(conflict("서명을 켜려면 SP 서명 개인키와 인증서가 필요해요.")); }
    Ok(SamlSigningState { sign_authn_request, signature_algorithm, private_key_ciphertext, certificate })
}
fn decode_summary_row(r: &Row) -> Result<SsoProviderSummary, PgRwError> {
    let c = "auth.sso.decode_summary";
    let (kind_raw, issuer, client_id): (String, String, Option<String>) = (col(r, 2, c)?, col(r, 4, c)?, col(r, 5, c)?);
    let (saml_cert, sign_req, sig_alg_raw): (Option<String>, bool, String) = (col(r, 7, c)?, col(r, 8, c)?, col(r, 9, c)?);
    let signing_cert: Option<String> = col(r, 10, c)?;
    Ok(SsoProviderSummary {
        id: col(r, 0, c)?, organization_id: col(r, 1, c)?, kind: SsoProviderKind::from_db(&kind_raw), display_name: col(r, 3, c)?,
        issuer_host: sso_issuer_host(&issuer), issuer, client_id_masked: client_id.as_deref().map(mask_sso_client_id),
        saml_sso_url: col(r, 6, c)?, saml_certificate_fingerprint: saml_cert.as_deref().and_then(saml_certificate_fingerprint),
        saml_sign_authn_request: sign_req, saml_signature_algorithm: sign_req.then(|| SamlSignatureAlgorithm::normalize_db(&sig_alg_raw)),
        saml_signing_certificate_fingerprint: signing_cert.as_deref().and_then(saml_certificate_fingerprint),
        allowed_domains: col(r, 11, c)?, auto_provision: col(r, 12, c)?, require_sso: col(r, 13, c)?,
        enabled: col(r, 14, c)?, created_at: col(r, 15, c)?, updated_at: col(r, 16, c)?, linked_member_count: col(r, 17, c)?,
    })
}
fn decode_auth_config_row(r: &Row) -> Result<SsoProviderAuthConfig, PgRwError> {
    let c = "auth.sso.decode_auth";
    let (kind_raw, sig_alg_raw): (String, String) = (col(r, 2, c)?, col(r, 10, c)?);
    Ok(SsoProviderAuthConfig {
        id: col(r, 0, c)?, organization_id: col(r, 1, c)?, kind: SsoProviderKind::from_db(&kind_raw), display_name: col(r, 3, c)?,
        issuer: col(r, 4, c)?, client_id: col(r, 5, c)?, client_secret_ciphertext: col(r, 6, c)?, saml_sso_url: col(r, 7, c)?,
        saml_certificate: col(r, 8, c)?, saml_sign_authn_request: col(r, 9, c)?, saml_signature_algorithm: SamlSignatureAlgorithm::normalize_db(&sig_alg_raw),
        saml_signing_private_key_ciphertext: col(r, 11, c)?, saml_signing_certificate: col(r, 12, c)?,
        allowed_domains: col(r, 13, c)?, auto_provision: col(r, 14, c)?, require_sso: col(r, 15, c)?, enabled: col(r, 16, c)?,
    })
}
async fn sso_tx_lock(tx: &deadpool_postgres::Transaction<'_>) -> Result<(), PgRwError> {
    tx.query_opt(SSO_ADVISORY_LOCK_SQL, &[]).await.map_err(|e| row_err("auth.sso.lock", e))?; Ok(())
}
async fn load_summary_tx(tx: &deadpool_postgres::Transaction<'_>, pid: &str, org: &str) -> Result<SsoProviderSummary, PgRwError> {
    let r = tx.query_opt(GET_PROVIDER_SUMMARY_SQL, &[&pid, &org]).await.map_err(|e| row_err("auth.sso.reload", e))?.ok_or_else(|| PgRwError::NotFound("SSO 제공자를 찾을 수 없어요.".to_string()))?;
    decode_summary_row(&r)
}
async fn require_manager(c: &PgRwClient<'_>, actor: &str, org: &str, for_share: bool) -> Result<(), PgRwError> {
    let sql = if for_share { SELECT_ACTIVE_USER_FOR_SHARE_SQL } else { SELECT_ACTIVE_USER_SQL };
    if c.query_opt(sql, &[&actor]).await.map_err(|e| row_err("auth.sso.active_user", e))?.is_none() { return Err(PgRwError::Forbidden("유효한 로그인이 필요해요.".to_string())); }
    let r = c.query_opt(SELECT_MEMBER_ROLE_SQL, &[&org, &actor]).await.map_err(|e| row_err("auth.sso.member_role", e))?.ok_or_else(|| PgRwError::NotFound("접근 가능한 조직이 없어요.".to_string()))?;
    let role: String = col(&r, 0, "auth.sso.member_role_dec")?;
    if !matches!(role.as_str(), "owner" | "admin") { return Err(PgRwError::Forbidden("조직 SSO 설정 권한이 필요해요.".to_string())); }
    Ok(())
}
async fn write_audit_tx(tx: &deadpool_postgres::Transaction<'_>, org: &str, actor: &str, action: &str, target: &str) -> Result<(), PgRwError> {
    let rev: i32 = match tx.query_opt(SELECT_ORG_REVISION_SQL, &[&org]).await.map_err(|e| row_err("auth.sso.audit_rev", e))? { Some(r) => col(&r, 0, "auth.sso.audit_rev_dec")?, None => 0 };
    tx.execute(INSERT_AUDIT_SQL, &[&org, &actor, &action, &target, &rev]).await.map_err(|e| row_err("auth.sso.audit_insert", e))?; Ok(())
}
pub fn list_providers_for_org(pool: &PgRwPool, actor_user_id: &str, organization_id: &str) -> Result<Vec<SsoProviderSummary>, PgRwError> {
    let (actor, org) = (actor_user_id.to_string(), organization_id.to_string());
    pool.with_query_client(move |c| Box::pin(async move {
        require_manager(&c, &actor, &org, false).await?;
        c.query(LIST_PROVIDERS_SQL, &[&org]).await.map_err(|e| row_err("auth.sso.list", e))?.iter().map(decode_summary_row).collect()
    }))
}
pub fn get_provider_by_id(pool: &PgRwPool, actor_user_id: &str, organization_id: &str, provider_id: &str) -> Result<SsoProviderDetail, PgRwError> {
    let (actor, org, pid) = (actor_user_id.to_string(), organization_id.to_string(), provider_id.to_string());
    pool.with_query_client(move |c| Box::pin(async move {
        require_manager(&c, &actor, &org, false).await?;
        let r = c.query_opt(GET_PROVIDER_SUMMARY_SQL, &[&pid, &org]).await.map_err(|e| row_err("auth.sso.get", e))?.ok_or_else(|| PgRwError::NotFound("SSO 제공자를 찾을 수 없어요.".to_string()))?;
        let (provider, acct) = (decode_summary_row(&r)?, sso_account_provider(&pid));
        let mrows = c.query(LIST_PROVIDER_MEMBERS_SQL, &[&acct]).await.map_err(|e| row_err("auth.sso.members", e))?;
        let members = mrows.iter().map(|mr| Ok(SsoMemberLink { user_id: col(mr, 0, "auth.sso.members_dec")?, display_name: col(mr, 1, "auth.sso.members_dec")?, email: col(mr, 2, "auth.sso.members_dec")? })).collect::<Result<Vec<_>, PgRwError>>()?;
        Ok(SsoProviderDetail { provider, members })
    }))
}
/// 내부 OIDC/SAML 로그인 전용. 목록·탐색 응답에 절대 노출하지 않는다.
pub fn get_enabled_provider_for_auth(pool: &PgRwPool, provider_id: &str) -> Result<Option<SsoProviderAuthConfig>, PgRwError> {
    let pid = provider_id.to_string();
    pool.with_query_client(move |c| Box::pin(async move {
        c.query_opt(SELECT_ENABLED_PROVIDER_FOR_AUTH_SQL, &[&pid]).await.map_err(|e| row_err("auth.sso.auth_cfg", e))?.as_ref().map(decode_auth_config_row).transpose()
    }))
}
/// 조직 관리자 SP 메타데이터 생성 전용(비활성 제공자 포함, `FOR SHARE` 미사용).
/// 목록·탐색 응답에 절대 노출하지 않는다.
pub fn get_provider_for_metadata(
    pool: &PgRwPool,
    actor_user_id: &str,
    organization_id: &str,
    provider_id: &str,
) -> Result<Option<SsoProviderAuthConfig>, PgRwError> {
    let (actor, org, pid) = (
        actor_user_id.to_string(),
        organization_id.to_string(),
        provider_id.to_string(),
    );
    pool.with_query_client(move |c| {
        Box::pin(async move {
            require_manager(&c, &actor, &org, false).await?;
            c.query_opt(SELECT_PROVIDER_FOR_METADATA_SQL, &[&pid, &org])
                .await
                .map_err(|e| row_err("auth.sso.metadata_cfg", e))?
                .as_ref()
                .map(decode_auth_config_row)
                .transpose()
        })
    })
}
pub fn discover_providers_by_domain(pool: &PgRwPool, email_or_domain: &str) -> Result<Vec<SsoDiscoverResult>, PgRwError> {
    let Some(domain) = resolve_discover_domain(email_or_domain) else { return Ok(Vec::new()); };
    pool.with_query_client(move |c| Box::pin(async move {
        c.query(DISCOVER_PROVIDERS_SQL, &[&domain]).await.map_err(|e| row_err("auth.sso.discover", e))?.iter().map(|r| {
            let issuer: String = col(r, 3, "auth.sso.discover_dec")?;
            Ok(SsoDiscoverResult { provider_id: col(r, 0, "auth.sso.discover_dec")?, organization_id: col(r, 1, "auth.sso.discover_dec")?, display_name: col(r, 2, "auth.sso.discover_dec")?, issuer_host: sso_issuer_host(&issuer) })
        }).collect()
    }))
}
pub fn create_provider(pool: &PgRwPool, actor_user_id: &str, organization_id: &str, input: &CreateSsoProviderInput) -> Result<SsoProviderSummary, PgRwError> {
    let display_name = validate_display_name(&input.display_name)?;
    let allowed_domains = normalize_sso_allowed_domains(&input.allowed_domains).ok_or_else(|| conflict("허용 도메인이 올바르지 않아요."))?;
    let (issuer, client_id, client_secret_ct, saml_sso_url, saml_cert, sig) = match input.kind {
        SsoProviderKind::Oidc => {
            let cid = input.client_id.as_deref().map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= MAX_CLIENT_ID_CHARS).ok_or_else(|| conflict("client_id와 client_secret이 필요해요."))?;
            let sec = input.client_secret_ciphertext.as_deref().and_then(validate_ciphertext).ok_or_else(|| conflict("client_id와 client_secret이 필요해요."))?;
            let iss = normalize_sso_issuer(&input.issuer).ok_or_else(|| conflict("회사 계정 제공자 주소가 올바르지 않아요."))?;
            (iss, Some(cid.to_string()), Some(sec), None, None, SamlSigningState { sign_authn_request: false, signature_algorithm: SamlSignatureAlgorithm::RsaSha256, private_key_ciphertext: None, certificate: None })
        }
        SsoProviderKind::Saml => {
            let iss = normalize_saml_entity_id(&input.issuer).ok_or_else(|| conflict("SAML IdP 엔티티 ID·SSO URL·서명 인증서가 올바르지 않아요."))?;
            let sso = input.saml_sso_url.as_deref().and_then(normalize_saml_sso_url).ok_or_else(|| conflict("SAML IdP SSO URL과 서명 인증서가 필요해요."))?;
            let cert = input.saml_certificate.as_deref().and_then(normalize_saml_certificate_pem).ok_or_else(|| conflict("SAML IdP SSO URL과 서명 인증서가 필요해요."))?;
            let s = resolve_saml_signing(Some(input.saml_sign_authn_request), input.saml_signature_algorithm, input.saml_signing_private_key_ciphertext.as_deref(), input.saml_signing_certificate.as_deref(), None)?;
            (iss, None, None, Some(sso), Some(cert), s)
        }
    };
    let (actor, org, id, kind, auto_p, req_sso, enabled) = (actor_user_id.to_string(), organization_id.to_string(), random_uuid_v4(), input.kind, input.auto_provision, input.require_sso, input.enabled);
    pool.with_rw_tx(move |tx| Box::pin(async move {
        sso_tx_lock(tx).await?;
        require_manager(&PgRwClient::Tx(tx), &actor, &org, true).await?;
        let count: i32 = col(&tx.query_one(COUNT_ORG_PROVIDERS_SQL, &[&org]).await.map_err(|e| row_err("auth.sso.count", e))?, 0, "auth.sso.count_dec")?;
        if count >= MAX_PROVIDERS_PER_ORG { return Err(conflict(&format!("조직당 SSO 제공자는 최대 {MAX_PROVIDERS_PER_ORG}개까지 등록할 수 있어요."))); }
        let (kind_s, sig_s) = (kind.as_str(), sig.signature_algorithm.as_str());
        match tx.execute(INSERT_PROVIDER_SQL, &[&id, &org, &display_name, &issuer, &client_id, &client_secret_ct, &allowed_domains, &auto_p, &req_sso, &enabled, &actor, &kind_s, &saml_sso_url, &saml_cert, &sig.sign_authn_request, &sig_s, &sig.private_key_ciphertext, &sig.certificate]).await {
            Ok(_) => {}
            Err(err) if is_unique_violation(&err) => return Err(conflict("같은 회사 계정 제공자가 이미 등록되어 있어요.")),
            Err(err) => return Err(row_err("auth.sso.create", err)),
        }
        write_audit_tx(tx, &org, &actor, "organization.sso.provider-created", &id).await?;
        load_summary_tx(tx, &id, &org).await
    }))
}
pub fn update_provider(pool: &PgRwPool, actor_user_id: &str, organization_id: &str, provider_id: &str, input: &UpdateSsoProviderInput) -> Result<SsoProviderSummary, PgRwError> {
    let display_name = validate_display_name(&input.display_name)?;
    let allowed_domains = normalize_sso_allowed_domains(&input.allowed_domains).ok_or_else(|| conflict("허용 도메인이 올바르지 않아요."))?;
    let (actor, org, pid, inp) = (actor_user_id.to_string(), organization_id.to_string(), provider_id.to_string(), input.clone());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        sso_tx_lock(tx).await?;
        require_manager(&PgRwClient::Tx(tx), &actor, &org, true).await?;
        let r = tx.query_opt(SELECT_PROVIDER_FOR_UPDATE_SQL, &[&pid, &org]).await.map_err(|e| row_err("auth.sso.fetch_update", e))?.ok_or_else(|| PgRwError::NotFound("SSO 제공자를 찾을 수 없어요.".to_string()))?;
        let ex = decode_auth_config_row(&r)?;
        if ex.kind != inp.kind { return Err(conflict("제공자 종류는 바꿀 수 없어요. 삭제한 뒤 다시 등록해 주세요.")); }
        match inp.kind {
            SsoProviderKind::Oidc => {
                let cid = match inp.client_id.as_deref() {
                    Some(v) => Some(v.trim().to_string()).filter(|s| !s.is_empty() && s.chars().count() <= MAX_CLIENT_ID_CHARS).ok_or_else(|| conflict("client_id가 올바르지 않아요."))?,
                    None => ex.client_id.ok_or_else(|| conflict("client_id와 client_secret이 필요해요."))?,
                };
                let sec = match inp.client_secret_ciphertext.as_deref() {
                    Some(v) => validate_ciphertext(v).ok_or_else(|| conflict("client_secret 암호문이 올바르지 않아요."))?,
                    None => ex.client_secret_ciphertext.ok_or_else(|| conflict("client_id와 client_secret이 필요해요."))?,
                };
                tx.execute(UPDATE_OIDC_PROVIDER_SQL, &[&pid, &org, &display_name, &cid, &sec, &allowed_domains, &inp.auto_provision, &inp.require_sso, &inp.enabled]).await.map_err(|e| row_err("auth.sso.update_oidc", e))?;
            }
            SsoProviderKind::Saml => {
                let sso = inp.saml_sso_url.as_deref().and_then(normalize_saml_sso_url).or(ex.saml_sso_url).ok_or_else(|| conflict("SAML IdP SSO URL·서명 인증서가 올바르지 않아요."))?;
                let cert = inp.saml_certificate.as_deref().and_then(normalize_saml_certificate_pem).or(ex.saml_certificate).ok_or_else(|| conflict("SAML IdP SSO URL·서명 인증서가 올바르지 않아요."))?;
                let cur = SamlSigningState { sign_authn_request: ex.saml_sign_authn_request, signature_algorithm: ex.saml_signature_algorithm, private_key_ciphertext: ex.saml_signing_private_key_ciphertext, certificate: ex.saml_signing_certificate };
                let sig = resolve_saml_signing(inp.saml_sign_authn_request, inp.saml_signature_algorithm, inp.saml_signing_private_key_ciphertext.as_deref(), inp.saml_signing_certificate.as_deref(), Some(&cur))?;
                let sig_s = sig.signature_algorithm.as_str();
                tx.execute(UPDATE_SAML_PROVIDER_SQL, &[&pid, &org, &display_name, &sso, &cert, &allowed_domains, &inp.auto_provision, &inp.require_sso, &inp.enabled, &sig.sign_authn_request, &sig_s, &sig.private_key_ciphertext, &sig.certificate]).await.map_err(|e| row_err("auth.sso.update_saml", e))?;
            }
        }
        write_audit_tx(tx, &org, &actor, "organization.sso.provider-updated", &pid).await?;
        load_summary_tx(tx, &pid, &org).await
    }))
}
pub fn delete_provider(pool: &PgRwPool, actor_user_id: &str, organization_id: &str, provider_id: &str) -> Result<bool, PgRwError> {
    let (actor, org, pid) = (actor_user_id.to_string(), organization_id.to_string(), provider_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        sso_tx_lock(tx).await?;
        require_manager(&PgRwClient::Tx(tx), &actor, &org, true).await?;
        let _ = load_summary_tx(tx, &pid, &org).await?;
        let acct = sso_account_provider(&pid);
        tx.execute(DELETE_PROVIDER_ACCOUNTS_SQL, &[&acct]).await.map_err(|e| row_err("auth.sso.delete_accounts", e))?;
        tx.execute(DELETE_PROVIDER_SQL, &[&pid, &org]).await.map_err(|e| row_err("auth.sso.delete", e))?;
        write_audit_tx(tx, &org, &actor, "organization.sso.provider-deleted", &pid).await?;
        Ok(true)
    }))
}
pub fn find_or_provision_sso_user(pool: &PgRwPool, provider_id: &str, identity: &SsoVerifiedIdentity) -> Result<SsoProvisionOutcome, PgRwError> {
    let (subject, email) = (identity.subject.trim().to_string(), normalize_email(&identity.email));
    if subject.is_empty() || sso_domain_of_email(&email).is_none() { return Err(PgRwError::Forbidden("이 조직에서 허용하지 않은 회사 계정이에요.".to_string())); }
    let display_name = identity.name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or_else(|| email.split('@').next().unwrap_or("구성원")).to_string();
    let (pid, picture) = (provider_id.to_string(), identity.picture.clone());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        sso_tx_lock(tx).await?;
        let prow = tx.query_opt(SELECT_ENABLED_PROVIDER_FOR_PROVISION_SQL, &[&pid]).await.map_err(|e| row_err("auth.sso.prov_p", e))?.ok_or_else(|| PgRwError::NotFound("사용할 수 없는 회사 계정 로그인이에요.".to_string()))?;
        let (org_id, allowed_domains, auto_p): (String, Vec<String>, bool) = (col(&prow, 1, "auth.sso.prov_d")?, col(&prow, 2, "auth.sso.prov_d")?, col(&prow, 3, "auth.sso.prov_d")?);
        if !domain_allowed_for_provider(&email, &allowed_domains) { return Err(PgRwError::Forbidden("이 조직에서 허용하지 않은 회사 계정이에요.".to_string())); }
        let acct = sso_account_provider(&pid);
        let mut user_id = tx.query_opt(FIND_SSO_ACCOUNT_USER_SQL, &[&acct, &subject]).await.map_err(|e| row_err("auth.sso.find_acct", e))?.map(|r| col::<String>(&r, 0, "auth.sso.find_acct_d")).transpose()?;
        let mut existing_uid: Option<String> = None;
        if user_id.is_none() {
            if let Some(u) = tx.query_opt(FIND_USER_BY_EMAIL_SQL, &[&email]).await.map_err(|e| row_err("auth.sso.find_email", e))? {
                let (uid, st, email_verified): (String, String, bool) = (
                    col(&u, 0, "auth.sso.find_email_d")?,
                    col(&u, 1, "auth.sso.find_email_d")?,
                    col(&u, 2, "auth.sso.find_email_d")?,
                );
                if !st.eq_ignore_ascii_case("active") { return Err(PgRwError::Forbidden("사용할 수 없는 계정이에요.".to_string())); }
                if !email_verified {
                    return Err(conflict_code(
                        "account_link_required",
                        "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 이메일 인증과 계정 연결을 완료해 주세요.",
                    ));
                }
                existing_uid = Some(uid);
            }
        }
        let mut role = match user_id.as_deref().or(existing_uid.as_deref()) {
            Some(uid) => tx.query_opt(SELECT_MEMBER_ROLE_SQL, &[&org_id, &uid]).await.map_err(|e| row_err("auth.sso.chk_m", e))?.map(|r| col::<String>(&r, 0, "auth.sso.chk_m_d")).transpose()?,
            None => None,
        };
        if let Some(eid) = existing_uid {
            if role.is_none() { return Err(conflict_code("account_link_required", "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 조직 초대를 수락해 주세요.")); }
            user_id = Some(eid);
        }
        if role.is_none() {
            if let Some(inv) = tx.query_opt(FIND_PENDING_INVITE_FOR_UPDATE_SQL, &[&org_id, &email]).await.map_err(|e| row_err("auth.sso.invite", e))? { role = Some(col(&inv, 1, "auth.sso.invite_d")?); }
        }
        if role.is_none() && auto_p { role = Some("member".to_string()); }
        let resolved_role = role.ok_or_else(|| PgRwError::Forbidden("이 조직의 구성원이 아니에요. 조직 관리자에게 초대를 요청해 주세요.".to_string()))?;
        let (final_uid, is_new) = match user_id {
            Some(uid) => (uid, false),
            None => {
                let (uid, avatar, prof) = (random_uuid_v4(), avatar_for(&email), empty_creator_role_profile_v2());
                tx.execute(INSERT_SSO_USER_SQL, &[&uid, &display_name, &email, &picture, &avatar, &prof]).await.map_err(|e| row_err("auth.sso.ins_u", e))?; (uid, true)
            }
        };
        tx.execute(INSERT_SSO_ACCOUNT_SQL, &[&final_uid, &acct, &subject]).await.map_err(|e| row_err("auth.sso.ins_a", e))?;
        let m_role = tx.query_opt(SELECT_MEMBER_ROLE_SQL, &[&org_id, &final_uid]).await.map_err(|e| row_err("auth.sso.rel_m", e))?.map(|r| col::<String>(&r, 0, "auth.sso.rel_m_d")).transpose()?;
        let final_role = match m_role {
            Some(r) => r,
            None => {
                let cnt: i32 = col(&tx.query_one(COUNT_ORG_MEMBERS_SQL, &[&org_id]).await.map_err(|e| row_err("auth.sso.cnt_m", e))?, 0, "auth.sso.cnt_m_d")?;
                if cnt >= MAX_MEMBERS_PER_ORG { return Err(PgRwError::Forbidden("조직 구성원 한도에 도달했어요. 조직 관리자에게 문의해 주세요.".to_string())); }
                tx.execute(INSERT_ORG_MEMBER_SQL, &[&org_id, &final_uid, &resolved_role]).await.map_err(|e| row_err("auth.sso.ins_m", e))?;
                tx.execute(ACCEPT_ORG_INVITE_SQL, &[&org_id, &email]).await.map_err(|e| row_err("auth.sso.acc_i", e))?;
                tx.execute(BUMP_ORG_REVISION_SQL, &[&org_id]).await.map_err(|e| row_err("auth.sso.bmp_o", e))?;
                resolved_role
            }
        };
        let sr = tx.query_opt(SELECT_ACTIVE_SESSION_VERSION_SQL, &[&final_uid]).await.map_err(|e| row_err("auth.sso.sv", e))?.ok_or_else(|| PgRwError::Forbidden("사용할 수 없는 계정이에요.".to_string()))?;
        let session_version = normalize_session_version(col::<i32>(&sr, 0, "auth.sso.sv_d")?);
        write_audit_tx(tx, &org_id, &final_uid, "organization.sso.login", &pid).await?;
        Ok(SsoProvisionOutcome { user_id: final_uid, email, name: display_name, session_version, is_new_account: is_new, organization_id: org_id, role: final_role })
    }))
}
/// 조직 SSO 연결 해제 + `"sessionVersion"` 증가 + `"session"` 삭제 + 감사 로그(단일 트랜잭션).
pub fn revoke_sso_member(pool: &PgRwPool, actor_user_id: &str, organization_id: &str, target_user_id: &str) -> Result<RevokeSsoMemberOutcome, PgRwError> {
    let (actor, org, target) = (actor_user_id.to_string(), organization_id.to_string(), target_user_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        sso_tx_lock(tx).await?;
        require_manager(&PgRwClient::Tx(tx), &actor, &org, true).await?;
        let revoked_links = tx.execute(DELETE_ORG_MEMBER_SSO_ACCOUNTS_SQL, &[&org, &target]).await.map_err(|e| row_err("auth.sso.revoke_links", e))?;
        let session_version = match tx.query_opt(BUMP_SESSION_VERSION_SQL, &[&target]).await.map_err(|e| row_err("auth.sso.revoke_bump", e))? { Some(r) => Some(normalize_session_version(col::<i32>(&r, 0, "auth.sso.revoke_bump_d")?)), None => None };
        let sessions_deleted = tx.execute(DELETE_USER_SESSIONS_SQL, &[&target]).await.map_err(|e| row_err("auth.sso.revoke_sessions", e))?;
        write_audit_tx(tx, &org, &actor, "organization.sso.member-links-revoked", &target).await?;
        Ok(RevokeSsoMemberOutcome { revoked_links, session_version, sessions_deleted })
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    const ALL_SQL: &[&str] = &[
        SSO_ADVISORY_LOCK_SQL, SELECT_ACTIVE_USER_SQL, SELECT_ACTIVE_USER_FOR_SHARE_SQL, SELECT_MEMBER_ROLE_SQL,
        SELECT_ORG_REVISION_SQL, INSERT_AUDIT_SQL, LIST_PROVIDERS_SQL, GET_PROVIDER_SUMMARY_SQL, LIST_PROVIDER_MEMBERS_SQL,
        DISCOVER_PROVIDERS_SQL, SELECT_ENABLED_PROVIDER_FOR_AUTH_SQL, SELECT_PROVIDER_FOR_METADATA_SQL, SELECT_PROVIDER_FOR_UPDATE_SQL, COUNT_ORG_PROVIDERS_SQL,
        INSERT_PROVIDER_SQL, UPDATE_OIDC_PROVIDER_SQL, UPDATE_SAML_PROVIDER_SQL, DELETE_PROVIDER_ACCOUNTS_SQL,
        DELETE_PROVIDER_SQL, DELETE_ORG_MEMBER_SSO_ACCOUNTS_SQL, SELECT_ENABLED_PROVIDER_FOR_PROVISION_SQL,
        FIND_SSO_ACCOUNT_USER_SQL, FIND_USER_BY_EMAIL_SQL, FIND_PENDING_INVITE_FOR_UPDATE_SQL, INSERT_SSO_USER_SQL,
        INSERT_SSO_ACCOUNT_SQL, COUNT_ORG_MEMBERS_SQL, INSERT_ORG_MEMBER_SQL, ACCEPT_ORG_INVITE_SQL, BUMP_ORG_REVISION_SQL,
        SELECT_ACTIVE_SESSION_VERSION_SQL,
    ];
    #[test]
    fn zero_runtime_ddl_and_tx_contracts() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            assert!(["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "].iter().all(|b| !u.contains(b)), "{sql}");
        }
        assert_eq!(SSO_ADVISORY_LOCK_SQL, "SELECT pg_advisory_xact_lock(173205, 1103)");
        assert!(INSERT_SSO_USER_SQL.contains("(now() AT TIME ZONE 'UTC')") && INSERT_SSO_USER_SQL.contains(r#""creatorRoleProfile""#));
        assert!(INSERT_SSO_ACCOUNT_SQL.contains("ON CONFLICT DO NOTHING") && DELETE_ORG_MEMBER_SSO_ACCOUNTS_SQL.contains(r#"'sso:' || p.id"#));
        assert!(!SELECT_ACTIVE_USER_SQL.contains("FOR SHARE") && SELECT_ACTIVE_USER_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(!SELECT_PROVIDER_FOR_METADATA_SQL.contains("enabled = TRUE") && !SELECT_PROVIDER_FOR_METADATA_SQL.contains("FOR SHARE") && !SELECT_PROVIDER_FOR_METADATA_SQL.contains("FOR UPDATE"));
        assert!(SELECT_PROVIDER_FOR_METADATA_SQL.contains("organization_id = $2::text"));
        assert!(FIND_USER_BY_EMAIL_SQL.contains(r#"("emailVerified" IS NOT NULL)"#));
    }
    #[test]
    fn public_projections_omit_and_auth_config_redacts_secrets() {
        for sql in [LIST_PROVIDERS_SQL, GET_PROVIDER_SUMMARY_SQL, DISCOVER_PROVIDERS_SQL, SELECT_ENABLED_PROVIDER_FOR_PROVISION_SQL] {
            assert!(!sql.contains("client_secret_ciphertext") && !sql.contains("saml_signing_private_key_ciphertext"), "{sql}");
        }
        let s = serde_json::to_string(&SsoProviderSummary {
            id: "p1".into(), organization_id: "o1".into(), kind: SsoProviderKind::Oidc, display_name: "Corp".into(),
            issuer: "https://accounts.google.com".into(), issuer_host: "accounts.google.com".into(),
            client_id_masked: Some(mask_sso_client_id("12345678")), saml_sso_url: None, saml_certificate_fingerprint: None,
            saml_sign_authn_request: false, saml_signature_algorithm: None, saml_signing_certificate_fingerprint: None,
            allowed_domains: vec!["corp.example".into()], auto_provision: false, require_sso: true, enabled: true,
            linked_member_count: 2, created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
        }).unwrap();
        let d = serde_json::to_string(&SsoDiscoverResult { provider_id: "p1".into(), organization_id: "o1".into(), display_name: "Corp".into(), issuer_host: "idp.corp.example".into() }).unwrap();
        assert!(!s.contains("Secret") && !s.contains("PrivateKey") && !s.contains("ciphertext") && !d.contains("secret") && !d.contains("ciphertext"));
        let dbg = format!("{:?}", SsoProviderAuthConfig {
            id: "p1".into(), organization_id: "o1".into(), kind: SsoProviderKind::Saml, display_name: "Corp".into(), issuer: "urn:corp:idp".into(),
            client_id: Some("super-client-id".into()), client_secret_ciphertext: Some("v1.iv.tag.secretbody".into()), saml_sso_url: Some("https://idp.corp.example/sso".into()),
            saml_certificate: None, saml_sign_authn_request: true, saml_signature_algorithm: SamlSignatureAlgorithm::RsaSha256,
            saml_signing_private_key_ciphertext: Some("v1.iv.tag.keybody".into()), saml_signing_certificate: None,
            allowed_domains: vec!["corp.example".into()], auto_provision: false, require_sso: false, enabled: true,
        });
        assert!(dbg.contains("[REDACTED]") && !dbg.contains("secretbody") && !dbg.contains("keybody") && !dbg.contains("super-client-id"));
    }
    #[test]
    fn domain_extraction_matching_and_issuer_rules() {
        assert_eq!((sso_domain_of_email("  Alice@ToonStudio.Cloud "), sso_domain_of_email("a@b@c.com"), sso_domain_of_email("@x.com")), (Some("toonstudio.cloud".into()), None, None));
        assert_eq!((resolve_discover_domain("example.co.kr"), resolve_discover_domain("bad@@example.com")), (Some("example.co.kr".into()), None));
        let domains = normalize_sso_allowed_domains(&["Corp.Example".into(), "sub.corp.example".into()]).unwrap();
        assert!(domain_allowed_for_provider("user@CORP.example", &domains) && !domain_allowed_for_provider("user@evil.example", &domains));
        assert_eq!((normalize_sso_allowed_domains(&["a.co".into(), "A.CO".into()]), normalize_sso_allowed_domains(&[])), (None, None));
        assert_eq!(normalize_sso_issuer("https://login.microsoftonline.com/t1/v2.0///"), Some("https://login.microsoftonline.com/t1/v2.0".into()));
        assert_eq!((normalize_sso_issuer("https://127.0.0.1/o"), normalize_sso_issuer("https://localhost/o"), normalize_sso_issuer("http://idp.corp.example")), (None, None, None));
        assert_eq!((sso_issuer_host("urn:example:idp"), sso_issuer_host("https://idp.corp.example/sso")), ("urn:example:idp".into(), "idp.corp.example".into()));
        assert_eq!((mask_sso_client_id("abcdefgh"), mask_sso_client_id("abcd"), mask_sso_client_id("ab"), mask_sso_client_id(""), sso_account_provider("p-42")), ("abcd…".into(), "••••".into(), "••••".into(), "••••".into(), "sso:p-42".into()));
    }
    #[test]
    fn provider_kind_signature_algorithm_and_pem_validation() {
        assert_eq!((SsoProviderKind::parse("oidc").unwrap(), SsoProviderKind::parse(" SAML ").unwrap()), (SsoProviderKind::Oidc, SsoProviderKind::Saml));
        assert!(SsoProviderKind::parse("ldap").is_err());
        assert_eq!((SsoProviderKind::from_db("saml"), SsoProviderKind::from_db("other")), (SsoProviderKind::Saml, SsoProviderKind::Oidc));
        assert_eq!((SamlSignatureAlgorithm::parse("rsa-sha256").unwrap(), SamlSignatureAlgorithm::parse("rsa-sha1").unwrap()), (SamlSignatureAlgorithm::RsaSha256, SamlSignatureAlgorithm::RsaSha1));
        assert!(SamlSignatureAlgorithm::parse("md5").is_err());
        assert_eq!((normalize_saml_entity_id("urn:okta:app:1"), normalize_saml_entity_id("has space")), (Some("urn:okta:app:1".into()), None));
        assert_eq!((normalize_saml_sso_url("https://idp.example.com/sso?x=1"), normalize_saml_sso_url("http://idp.example.com/sso")), (Some("https://idp.example.com/sso?x=1".into()), None));
        assert_eq!((normalize_saml_sso_url("https://127.0.0.1/sso"), normalize_saml_sso_url("https://localhost/sso"), normalize_saml_sso_url("https://169.254.169.254/sso"), normalize_saml_sso_url("https://idp.internal/sso")), (None, None, None, None));
        let pem = "-----BEGIN CERTIFICATE-----\nAQID\n-----END CERTIFICATE-----";
        assert_eq!((saml_certificate_fingerprint(pem).unwrap().len(), normalize_saml_certificate_pem("-----BEGIN CERTIFICATE-----AQID-----END CERTIFICATE-----"), normalize_saml_certificate_pem("bad")), (95, None, None));
        assert!(resolve_saml_signing(Some(true), None, Some("v1.a.b.c"), None, None).is_err() && resolve_saml_signing(Some(true), None, None, None, None).is_err() && resolve_saml_signing(Some(false), None, None, None, None).is_ok());
    }
}
