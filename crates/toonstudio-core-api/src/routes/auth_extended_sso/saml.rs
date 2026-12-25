#![forbid(unsafe_code)]
//! SAML 2.0 SP-initiated AuthnRequest(DEFLATE+서명), POST Response 검증, 재전송 차단 및 SP/IdP 메타데이터.

use std::collections::HashMap;

use crate::crypto::{format_iso8601_utc, hex_encode, parse_iso8601_ms, random_bytes};
use crate::http_types::percent_encode_component;
use crate::realtime::ws::handshake::base64_std_encode;
use crate::routes::education::rsa_rs256::{parse_rsa_private_key_pem, rs1_sign, rs256_sign};
use crate::routes::production_collaboration::gzip_response::deflate_fixed_huffman;

use super::crypto_x509::{
    decode_base64_std_relaxed, extract_cert_base64_body, normalize_cert_pem,
    normalize_sp_signing_private_key_pem, parse_x509_cert_pem, verify_sp_signing_key_pair,
};
use super::saml_xmldsig::{parse_and_verify_saml_response, parse_xml, XmlElement};

pub const SAML_REQUEST_TTL_MS: u64 = 15 * 60_000;
pub const SAML_CLOCK_SKEW_MS: i64 = 120_000;
const MAX_REPLAY_ENTRIES: usize = 10_000;
const MAX_DECODED_XML_BYTES: usize = 256 * 1024;

const SIG_ALG_RSA_SHA256: &str = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const SIG_ALG_RSA_SHA1: &str = "http://www.w3.org/2000/09/xmldsig#rsa-sha1";
const BINDING_HTTP_POST: &str = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST";
const BINDING_HTTP_REDIRECT: &str = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect";
const NAMEID_EMAIL: &str = "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SamlError {
    pub code: &'static str,
    pub message: String,
}

impl SamlError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SamlProviderConfig {
    pub id: String,
    pub issuer: String,
    pub saml_sso_url: String,
    pub saml_certificate: String,
    pub sign_authn_request: bool,
    pub signature_algorithm: String,
    pub signing_private_key: Option<String>,
    pub signing_certificate: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedSamlIdentity {
    pub name_id: String,
    pub email: String,
    pub name: Option<String>,
    pub assertion_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedIdpMetadata {
    pub entity_id: String,
    pub sso_url: String,
    pub certificate: String,
}

/// 제공자별 InResponseTo 요청 ID 및 소비된 Assertion ID 재전송 방어 캐시 (15분 TTL).
#[derive(Debug, Default)]
pub struct SamlReplayCache {
    pending_requests: HashMap<(String, String), u64>,
    seen_assertions: HashMap<(String, String), u64>,
}

impl SamlReplayCache {
    pub fn clear(&mut self) {
        self.pending_requests.clear();
        self.seen_assertions.clear();
    }

    fn prune(&mut self, now_ms: u64) {
        self.pending_requests.retain(|_, exp| *exp > now_ms);
        self.seen_assertions.retain(|_, exp| *exp > now_ms);
        if self.pending_requests.len() > MAX_REPLAY_ENTRIES {
            if let Some(oldest) = self
                .pending_requests
                .iter()
                .min_by_key(|(_, exp)| **exp)
                .map(|(k, _)| k.clone())
            {
                self.pending_requests.remove(&oldest);
            }
        }
        if self.seen_assertions.len() > MAX_REPLAY_ENTRIES {
            if let Some(oldest) = self
                .seen_assertions
                .iter()
                .min_by_key(|(_, exp)| **exp)
                .map(|(k, _)| k.clone())
            {
                self.seen_assertions.remove(&oldest);
            }
        }
    }

    pub fn save_request(&mut self, provider_id: &str, request_id: &str, now_ms: u64) {
        self.prune(now_ms);
        self.pending_requests.insert(
            (provider_id.to_string(), request_id.to_string()),
            now_ms.saturating_add(SAML_REQUEST_TTL_MS),
        );
    }

    pub fn consume_request(&mut self, provider_id: &str, request_id: &str, now_ms: u64) -> bool {
        self.prune(now_ms);
        self.pending_requests
            .remove(&(provider_id.to_string(), request_id.to_string()))
            .is_some_and(|exp| exp > now_ms)
    }

    pub fn claim_assertion_id(
        &mut self,
        provider_id: &str,
        assertion_id: &str,
        expires_at_ms: u64,
        now_ms: u64,
    ) -> bool {
        self.prune(now_ms);
        let key = (provider_id.to_string(), assertion_id.to_string());
        if self
            .seen_assertions
            .get(&key)
            .is_some_and(|exp| *exp > now_ms)
        {
            return false;
        }
        let exp = expires_at_ms.max(now_ms.saturating_add(SAML_REQUEST_TTL_MS));
        self.seen_assertions.insert(key, exp);
        true
    }
}

// ── 정규화 및 URL 유틸리티 ───────────────────────────────────────────────────

pub fn saml_sp_entity_id(base_url: &str) -> String {
    format!("{}/api/auth/sso/saml", base_url.trim_end_matches('/'))
}

pub fn saml_base_url_from_callback_url(callback_url: &str) -> Option<String> {
    let before_cb = callback_url.strip_suffix("/callback")?;
    let (prefix, provider_seg) = before_cb.rsplit_once('/')?;
    if provider_seg.is_empty() {
        return None;
    }
    let base = prefix.strip_suffix("/api/auth/sso")?;
    if base.is_empty() {
        return None;
    }
    Some(base.to_string())
}

pub fn normalize_saml_entity_id(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 320 {
        return None;
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn normalize_saml_sso_url(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 2_048 {
        return None;
    }
    let parsed = url::Url::parse(trimmed).ok()?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || parsed.port().is_some()
        || parsed.host_str().is_none_or(str::is_empty)
    {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn normalize_saml_signature_algorithm(raw: Option<&str>) -> &'static str {
    match raw {
        Some("rsa-sha1") => "rsa-sha1",
        _ => "rsa-sha256",
    }
}

// ── SP AuthnRequest(HTTP-Redirect + DEFLATE + 선택 RSA 서명) ──────────────────

pub fn build_saml_login_url(
    provider: &SamlProviderConfig,
    base_url: &str,
    relay_state: &str,
    cache: &mut SamlReplayCache,
    now_ms: u64,
) -> Result<String, SamlError> {
    if normalize_cert_pem(&provider.saml_certificate).is_none() {
        return Err(SamlError::new(
            "invalid_certificate",
            "SAML IdP 서명 인증서가 올바르지 않습니다.",
        ));
    }
    let entry_point = normalize_saml_sso_url(&provider.saml_sso_url).ok_or_else(|| {
        SamlError::new("invalid_sso_url", "SAML IdP SSO URL이 올바르지 않습니다.")
    })?;
    if normalize_saml_entity_id(&provider.issuer).is_none() {
        return Err(SamlError::new(
            "invalid_entity_id",
            "SAML IdP 엔티티 ID가 올바르지 않습니다.",
        ));
    }

    let signing = if provider.sign_authn_request {
        let priv_pem = provider
            .signing_private_key
            .as_deref()
            .and_then(normalize_sp_signing_private_key_pem)
            .ok_or_else(|| {
                SamlError::new("invalid_signing_key", "SP 서명 개인키가 올바르지 않습니다.")
            })?;
        let cert_pem = provider
            .signing_certificate
            .as_deref()
            .and_then(normalize_cert_pem)
            .ok_or_else(|| {
                SamlError::new(
                    "invalid_signing_certificate",
                    "SP 서명 인증서가 올바르지 않습니다.",
                )
            })?;
        if !verify_sp_signing_key_pair(&priv_pem, &cert_pem) {
            return Err(SamlError::new(
                "signing_key_mismatch",
                "SP 서명 개인키와 인증서가 같은 키 쌍이 아닙니다.",
            ));
        }
        let key = parse_rsa_private_key_pem(&priv_pem).map_err(|_| {
            SamlError::new("invalid_signing_key", "SP 서명 개인키가 올바르지 않습니다.")
        })?;
        let alg = normalize_saml_signature_algorithm(Some(&provider.signature_algorithm));
        Some((key, alg))
    } else {
        None
    };

    let rand = random_bytes(16)
        .map_err(|_| SamlError::new("provider_error", "요청 ID를 생성하지 못했습니다."))?;
    let request_id = format!("_{}", hex_encode(&rand));
    cache.save_request(&provider.id, &request_id, now_ms);

    let sp_entity_id = saml_sp_entity_id(base_url);
    let callback_url = format!(
        "{}/api/auth/sso/{}/callback",
        base_url.trim_end_matches('/'),
        percent_encode_component(&provider.id)
    );
    let issue_instant = format_iso8601_utc(now_ms);
    let authn_xml = format!(
        "<samlp:AuthnRequest xmlns:samlp=\"urn:oasis:names:tc:SAML:2.0:protocol\" ID=\"{}\" Version=\"2.0\" IssueInstant=\"{}\" ProtocolBinding=\"{}\" AssertionConsumerServiceURL=\"{}\" Destination=\"{}\"><saml:Issuer xmlns:saml=\"urn:oasis:names:tc:SAML:2.0:assertion\">{}</saml:Issuer><samlp:NameIDPolicy xmlns:samlp=\"urn:oasis:names:tc:SAML:2.0:protocol\" Format=\"{}\" AllowCreate=\"true\"/></samlp:AuthnRequest>",
        xml_escape(&request_id),
        xml_escape(&issue_instant),
        BINDING_HTTP_POST,
        xml_escape(&callback_url),
        xml_escape(&entry_point),
        xml_escape(&sp_entity_id),
        NAMEID_EMAIL,
    );
    let deflated = deflate_fixed_huffman(authn_xml.as_bytes());
    let saml_request_b64 = base64_std_encode(&deflated);

    let mut query = format!(
        "SAMLRequest={}&RelayState={}",
        percent_encode_component(&saml_request_b64),
        percent_encode_component(relay_state)
    );
    if let Some((key, alg)) = signing {
        let sig_alg_uri = if alg == "rsa-sha1" {
            SIG_ALG_RSA_SHA1
        } else {
            SIG_ALG_RSA_SHA256
        };
        query.push_str("&SigAlg=");
        query.push_str(&percent_encode_component(sig_alg_uri));
        let sig_bytes = if alg == "rsa-sha1" {
            rs1_sign(&key, query.as_bytes())
        } else {
            rs256_sign(&key, query.as_bytes())
        }
        .map_err(|_| SamlError::new("invalid_signing_key", "SAML AuthnRequest 서명에 실패했습니다."))?;
        query.push_str("&Signature=");
        query.push_str(&percent_encode_component(&base64_std_encode(&sig_bytes)));
    }
    let sep = if entry_point.contains('?') { '&' } else { '?' };
    Ok(format!("{entry_point}{sep}{query}"))
}

// ── SAML POST Response 검증 ──────────────────────────────────────────────────

pub fn verify_saml_response(
    provider: &SamlProviderConfig,
    base_url: &str,
    saml_response_b64: &str,
    cache: &mut SamlReplayCache,
    now_ms: u64,
    require_in_response_to: bool,
) -> Result<VerifiedSamlIdentity, SamlError> {
    let cert = parse_x509_cert_pem(&provider.saml_certificate).ok_or_else(|| {
        SamlError::new(
            "invalid_certificate",
            "SAML IdP 서명 인증서가 올바르지 않습니다.",
        )
    })?;
    let raw_bytes = decode_base64_std_relaxed(saml_response_b64).ok_or_else(|| {
        SamlError::new("invalid_response", "SAML 응답 base64 형식이 올바르지 않습니다.")
    })?;
    if raw_bytes.is_empty() || raw_bytes.len() > MAX_DECODED_XML_BYTES {
        return Err(SamlError::new(
            "invalid_response",
            "SAML 응답 크기가 허용 범위를 벗어났습니다.",
        ));
    }
    let xml = String::from_utf8(raw_bytes).map_err(|_| {
        SamlError::new("invalid_response", "SAML 응답 UTF-8 형식이 올바르지 않습니다.")
    })?;
    let dom = parse_and_verify_saml_response(&xml, &cert)
        .map_err(|reason| SamlError::new("invalid_response", format!("SAML 응답을 검증할 수 없습니다: {reason}")))?;

    // 1. Issuer 일치 검증
    if dom.assertion_issuer.as_deref() != Some(provider.issuer.as_str()) {
        return Err(SamlError::new("invalid_response", "SAML Assertion Issuer가 일치하지 않습니다."));
    }
    if let Some(ref resp_issuer) = dom.response_issuer {
        if resp_issuer != &provider.issuer {
            return Err(SamlError::new("invalid_response", "SAML Response Issuer가 일치하지 않습니다."));
        }
    }

    // 2. Destination / Recipient 일치 검증
    let callback_url = format!(
        "{}/api/auth/sso/{}/callback",
        base_url.trim_end_matches('/'),
        percent_encode_component(&provider.id)
    );
    if let Some(ref dest) = dom.response_destination {
        if dest != &callback_url {
            return Err(SamlError::new("invalid_response", "SAML Destination이 일치하지 않습니다."));
        }
    }
    if dom.subject_recipient.as_deref() != Some(callback_url.as_str()) {
        return Err(SamlError::new("invalid_response", "SAML Recipient가 일치하지 않습니다."));
    }

    // 3. Audience 검증
    let sp_entity_id = saml_sp_entity_id(base_url);
    if !dom.audiences.iter().any(|a| a == &sp_entity_id) {
        return Err(SamlError::new("invalid_response", "SAML Audience가 일치하지 않습니다."));
    }

    // 4. 유효 시간 검증 (±120초 시계 오차)
    let now_i64 = now_ms as i64;
    let mut upper_bound_ms: Option<i64> = None;
    if let Some(ref nb) = dom.conditions_not_before {
        let nb_ms = parse_iso8601_ms(nb).ok_or_else(|| {
            SamlError::new("invalid_response", "SAML NotBefore 형식이 올바르지 않습니다.")
        })?;
        if now_i64 + SAML_CLOCK_SKEW_MS < nb_ms {
            return Err(SamlError::new("invalid_response", "SAML Assertion이 아직 유효하지 않습니다."));
        }
    }
    if let Some(ref noa) = dom.conditions_not_on_or_after {
        let noa_ms = parse_iso8601_ms(noa).ok_or_else(|| {
            SamlError::new("invalid_response", "SAML NotOnOrAfter 형식이 올바르지 않습니다.")
        })?;
        if now_i64 >= noa_ms.saturating_add(SAML_CLOCK_SKEW_MS) {
            return Err(SamlError::new("invalid_response", "SAML Assertion이 만료되었습니다."));
        }
        upper_bound_ms = Some(upper_bound_ms.map_or(noa_ms, |prev| prev.min(noa_ms)));
    }
    if let Some(ref sc_noa) = dom.subject_not_on_or_after {
        let sc_ms = parse_iso8601_ms(sc_noa).ok_or_else(|| {
            SamlError::new("invalid_response", "SubjectConfirmationData NotOnOrAfter가 올바르지 않습니다.")
        })?;
        if now_i64 >= sc_ms.saturating_add(SAML_CLOCK_SKEW_MS) {
            return Err(SamlError::new("invalid_response", "SAML SubjectConfirmationData가 만료되었습니다."));
        }
        upper_bound_ms = Some(upper_bound_ms.map_or(sc_ms, |prev| prev.min(sc_ms)));
    }
    let Some(effective_noa_ms) = upper_bound_ms else {
        return Err(SamlError::new("invalid_response", "SAML 만료 시각이 누락되었습니다."));
    };
    let effective_exp_ms = (effective_noa_ms.max(0) as u64).saturating_add(SAML_CLOCK_SKEW_MS as u64);
    let replay_expiry_ms = effective_exp_ms.max(now_ms.saturating_add(SAML_REQUEST_TTL_MS));

    // 5. InResponseTo 1회성 검증 (운영 기본 항상 활성 — 서명된 SubjectConfirmationData 필수)
    if require_in_response_to {
        let irt = match (&dom.response_in_response_to, &dom.subject_in_response_to) {
            (Some(r), Some(s)) if r == s && !r.is_empty() => r.as_str(),
            (None, Some(s)) if !s.is_empty() => s.as_str(),
            _ => {
                return Err(SamlError::new(
                    "invalid_response",
                    "SAML InResponseTo가 없거나 일치하지 않습니다.",
                ))
            }
        };
        if !cache.consume_request(&provider.id, irt, now_ms) {
            return Err(SamlError::new(
                "invalid_response",
                "SAML InResponseTo 요청을 찾을 수 없거나 이미 사용되었습니다.",
            ));
        }
    }

    // 6. Assertion ID 재전송 방어
    if !cache.claim_assertion_id(&provider.id, &dom.assertion_id, replay_expiry_ms, now_ms) {
        return Err(SamlError::new(
            "invalid_response",
            "이미 사용된 SAML Assertion입니다.",
        ));
    }

    // 7. 이메일·이름·NameID 추출
    let email = extract_saml_email(&dom.attributes, dom.name_id.as_deref()).ok_or_else(|| {
        SamlError::new("missing_email", "SAML 응답에 이메일이 없습니다.")
    })?;
    let name_id = dom
        .name_id
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| email.clone());
    let name = extract_saml_name(&dom.attributes);

    Ok(VerifiedSamlIdentity {
        name_id,
        email,
        name,
        assertion_id: dom.assertion_id,
    })
}

fn first_attr_value<'a>(
    attrs: &'a std::collections::BTreeMap<String, Vec<String>>,
    names: &[&str],
) -> Option<&'a str> {
    for name in names {
        if let Some(vals) = attrs.get(*name) {
            if let Some(first) = vals.iter().find(|v| !v.trim().is_empty()) {
                return Some(first.trim());
            }
        }
    }
    None
}

fn is_basic_email(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 320 || trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, dom)) = trimmed.split_once('@') else {
        return false;
    };
    !local.is_empty() && !dom.contains('@') && dom.contains('.') && !dom.starts_with('.') && !dom.ends_with('.')
}

fn extract_saml_email(
    attrs: &std::collections::BTreeMap<String, Vec<String>>,
    name_id: Option<&str>,
) -> Option<String> {
    let candidates = [
        first_attr_value(
            attrs,
            &[
                "email",
                "mail",
                "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
            ],
        ),
        name_id,
    ];
    for candidate in candidates.into_iter().flatten() {
        if is_basic_email(candidate) {
            return Some(candidate.trim().to_ascii_lowercase());
        }
    }
    None
}

fn extract_saml_name(attrs: &std::collections::BTreeMap<String, Vec<String>>) -> Option<String> {
    let given = first_attr_value(
        attrs,
        &[
            "givenName",
            "given_name",
            "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname",
        ],
    );
    let surname = first_attr_value(
        attrs,
        &[
            "surname",
            "familyName",
            "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname",
        ],
    );
    match (given, surname) {
        (Some(g), Some(s)) => Some(format!("{g} {s}")),
        (Some(g), None) => Some(g.to_string()),
        (None, Some(s)) => Some(s.to_string()),
        (None, None) => first_attr_value(
            attrs,
            &[
                "displayName",
                "name",
                "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
            ],
        )
        .map(str::to_string),
    }
}

// ── SP 메타데이터 생성 & IdP 메타데이터 파싱 ──────────────────────────────────

pub fn build_saml_sp_metadata(
    provider_id: &str,
    base_url: &str,
    signing_certificate_pem: Option<&str>,
) -> String {
    let entity_id = saml_sp_entity_id(base_url);
    let callback_url = format!(
        "{}/api/auth/sso/{}/callback",
        base_url.trim_end_matches('/'),
        percent_encode_component(provider_id)
    );
    let key_descriptor = signing_certificate_pem
        .and_then(normalize_cert_pem)
        .and_then(|pem| extract_cert_base64_body(&pem))
        .map(|body| {
            format!(
                "<KeyDescriptor use=\"signing\"><KeyInfo xmlns=\"http://www.w3.org/2000/09/xmldsig#\"><X509Data><X509Certificate>{body}</X509Certificate></X509Data></KeyInfo></KeyDescriptor>"
            )
        })
        .unwrap_or_default();
    let signed_flag = if key_descriptor.is_empty() {
        "false"
    } else {
        "true"
    };
    format!(
        "<?xml version=\"1.0\"?><EntityDescriptor xmlns=\"urn:oasis:names:tc:SAML:2.0:metadata\" entityID=\"{}\"><SPSSODescriptor AuthnRequestsSigned=\"{}\" WantAssertionsSigned=\"true\" protocolSupportEnumeration=\"urn:oasis:names:tc:SAML:2.0:protocol\">{}<NameIDFormat>{}</NameIDFormat><AssertionConsumerService index=\"1\" isDefault=\"true\" Binding=\"{}\" Location=\"{}\"/></SPSSODescriptor></EntityDescriptor>",
        xml_escape(&entity_id),
        signed_flag,
        key_descriptor,
        NAMEID_EMAIL,
        BINDING_HTTP_POST,
        xml_escape(&callback_url),
    )
}

pub fn parse_saml_idp_metadata(xml: &str) -> Result<ParsedIdpMetadata, String> {
    let root = parse_xml(xml).map_err(|_| "IdP 메타데이터 XML을 파싱할 수 없습니다.".to_string())?;
    let descriptor = if root.local == "EntityDescriptor" {
        &root
    } else {
        return Err("EntityDescriptor가 없는 IdP 메타데이터입니다.".into());
    };
    let entity_id = descriptor
        .attr("entityID")
        .and_then(normalize_saml_entity_id)
        .ok_or_else(|| "엔티티 ID(entityID)가 없습니다.".to_string())?;
    let idp_desc = descriptor
        .children_by_local("IDPSSODescriptor")
        .next()
        .ok_or_else(|| "IDPSSODescriptor가 없는 IdP 메타데이터입니다.".to_string())?;
    let services: Vec<&XmlElement> = idp_desc.children_by_local("SingleSignOnService").collect();
    let service = services
        .iter()
        .find(|el| el.attr("Binding") == Some(BINDING_HTTP_POST))
        .or_else(|| {
            services
                .iter()
                .find(|el| el.attr("Binding") == Some(BINDING_HTTP_REDIRECT))
        });
    let sso_url = service
        .and_then(|el| el.attr("Location"))
        .and_then(normalize_saml_sso_url)
        .ok_or_else(|| "SingleSignOnService Location이 없습니다.".to_string())?;

    let key_descs: Vec<&XmlElement> = idp_desc.children_by_local("KeyDescriptor").collect();
    let signing = key_descs
        .iter()
        .find(|el| el.attr("use") == Some("signing"))
        .or_else(|| key_descs.first());
    let cert_text = signing
        .and_then(|kd| kd.children_by_local("KeyInfo").next())
        .and_then(|ki| ki.children_by_local("X509Data").next())
        .and_then(|xd| xd.children_by_local("X509Certificate").next())
        .map(|el| el.text_content())
        .ok_or_else(|| "서명 인증서(X509Certificate)가 없습니다.".to_string())?;
    let body: String = cert_text.chars().filter(|c| !c.is_whitespace()).collect();
    if body.is_empty() {
        return Err("서명 인증서(X509Certificate)가 없습니다.".into());
    }
    let wrapped = wrap_pem_lines(&body);
    let pem = format!("-----BEGIN CERTIFICATE-----\n{wrapped}\n-----END CERTIFICATE-----");
    let certificate = normalize_cert_pem(&pem)
        .ok_or_else(|| "서명 인증서가 올바른 X.509 인증서가 아닙니다.".to_string())?;
    Ok(ParsedIdpMetadata {
        entity_id,
        sso_url,
        certificate,
    })
}

fn wrap_pem_lines(body: &str) -> String {
    let mut lines = Vec::new();
    let bytes = body.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let end = (i + 64).min(bytes.len());
        lines.push(&body[i..end]);
        i = end;
    }
    lines.join("\n")
}

fn xml_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}
