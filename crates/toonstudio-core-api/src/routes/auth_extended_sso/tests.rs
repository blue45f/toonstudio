#![forbid(unsafe_code)]
//! 조직 SSO 관리 API 8종, OIDC PKCE/JWKS/RS256, SAML Exc-C14N/XML-DSig 실픽스처 교차검증 및 보안 테스트.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use bytes::Bytes;
use serde_json::{json, Value};

use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, base64url_encode, sha256, unix_timestamp_ms};
use crate::http_types::{
    parse_query_map, parse_request_target, percent_encode_component, HttpMethod, HttpRequest,
    HttpResponse, ResponseBody,
};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::realtime::ws::handshake::base64_std_encode;
use crate::routes::education::rsa_bigint::BigUint;
use crate::routes::education::rsa_rs256::{
    parse_rsa_private_key_pem, rs1_verify, rs256_sign, rs256_verify, rsa_public_jwk, RsaPrivateKey,
};
use crate::routes::production_collaboration::ledger::{
    OrganizationInviteRecord, OrganizationMemberRecord, OrganizationRecord,
};
use crate::routes::CoreState;
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;
use crate::storage_types::UserRecord;

use super::crypto_x509::{
    cert_fingerprint_sha256, decode_base64_std_relaxed, decrypt_client_secret,
    decrypt_sp_signing_private_key, encrypt_client_secret, encrypt_sp_signing_private_key,
    parse_x509_cert_pem, resolve_encryption_key_from, sso_nonce_cookie_name, sso_state_cookie_name,
    sso_verifier_cookie_name, verify_sp_signing_key_pair,
};
use super::oidc::{
    discover_oidc_configuration, is_public_https_url, normalize_sso_allowed_domains,
    normalize_sso_issuer, verify_oidc_id_token, OidcJwksCache, VerifyOidcIdTokenInput,
};
use super::saml::{
    build_saml_login_url, build_saml_sp_metadata, parse_saml_idp_metadata, verify_saml_response,
    SamlProviderConfig, SamlReplayCache,
};
use super::{handle_with_core, OrganizationSsoProviderRecord};

pub(super) static ENV_LOCK: Mutex<()> = Mutex::new(());

pub(super) const ORG: &str = "org-1";
pub(super) const OWNER: &str = "user-owner";
pub(super) const ADMIN: &str = "user-admin";
pub(super) const MEMBER: &str = "user-member";
pub(super) const OUTSIDER: &str = "user-outsider";
pub(super) const OIDC_ISSUER: &str = "https://login.example.test/tenant-1";
pub(super) const OIDC_JWKS: &str = "https://login.example.test/tenant-1/discovery/v2.0/keys";
pub(super) const OIDC_CLIENT_ID: &str = "client-123";
pub(super) const SAML_BASE: &str = "https://toonstudio.test";
const EXPECTED_IDP_FP: &str =
    "D1:EE:5E:7E:E7:B3:A7:EE:80:29:F8:0D:A0:47:CD:1F:5C:9D:85:48:6A:E9:F5:E6:A4:9C:39:F4:49:47:F4:08";

pub(super) fn load_nestjs_saml_fixture(name: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/api/src/modules/organization-sso/organization-sso-saml.fixtures")
        .join(name);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("failed to read {path:?}: {e}"))
}

// ── 합성 2048비트 RSA 키 + 자체 서명 X.509 인증서 ────────────────────────────

pub(super) struct SyntheticKeyCert {
    pub(super) pkcs8_pem: String,
    pub(super) cert_pem: String,
    pub(super) key: RsaPrivateKey,
    pub(super) jwk: Value,
}

fn der_tlv(tag: u8, content: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    let len = content.len();
    if len < 0x80 {
        out.push(len as u8);
    } else if len <= 0xff {
        out.extend_from_slice(&[0x81, len as u8]);
    } else {
        out.extend_from_slice(&[0x82, (len >> 8) as u8, (len & 0xff) as u8]);
    }
    out.extend_from_slice(content);
    out
}

fn der_uint(bytes: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(bytes.len() + 1);
    if bytes.is_empty() || (bytes[0] & 0x80) != 0 {
        body.push(0x00);
    }
    body.extend_from_slice(bytes);
    der_tlv(0x02, &body)
}

fn make_prime(label: &[u8], delta: u64) -> BigUint {
    let mut buf = Vec::with_capacity(128);
    for idx in 0..4_u8 {
        let mut seed = label.to_vec();
        seed.push(idx);
        buf.extend_from_slice(&sha256(&seed));
    }
    buf[0] |= 0xc0;
    buf[127] |= 0x01;
    BigUint::from_be_bytes(&buf).add(&BigUint::from_u64(delta))
}

fn synth_rsa_and_cert(p_lbl: &[u8], pd: u64, q_lbl: &[u8], qd: u64, kid: &str) -> SyntheticKeyCert {
    let (mut p, mut q) = (make_prime(p_lbl, pd), make_prime(q_lbl, qd));
    if p < q {
        std::mem::swap(&mut p, &mut q);
    }
    let (one, e) = (BigUint::one(), BigUint::from_u64(65_537));
    let (n, pm1, qm1) = (p.mul(&q), p.sub(&one), q.sub(&one));
    let d = e.mod_inv(&pm1.mul(&qm1));
    let (dp, dq, qinv) = (d.rem(&pm1), d.rem(&qm1), q.mod_inv(&p));

    let pkcs1_body: Vec<u8> = [&BigUint::zero(), &n, &e, &d, &p, &q, &dp, &dq, &qinv]
        .iter()
        .flat_map(|v| der_uint(&v.to_be_bytes_min()))
        .collect();
    let pkcs1_der = der_tlv(0x30, &pkcs1_body);
    let mut alg_rsa = der_tlv(0x06, &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]);
    alg_rsa.extend_from_slice(&[0x05, 0x00]);
    let alg_rsa_seq = der_tlv(0x30, &alg_rsa);

    let pkcs8_der = der_tlv(0x30, &[der_uint(&[0]), alg_rsa_seq.clone(), der_tlv(0x04, &pkcs1_der)].concat());
    let pkcs8_pem = format!(
        "{}\n{}\n{}",
        concat!("-----BEGIN ", "PRIVATE KEY-----"),
        base64_encode(&pkcs8_der),
        concat!("-----END ", "PRIVATE KEY-----")
    );
    let key = parse_rsa_private_key_pem(&pkcs8_pem).expect("synthetic rsa key");
    let jwk = rsa_public_jwk(&key, kid);

    let (n_be, e_be) = key.public_n_e();
    let rsa_pub_der = der_tlv(0x30, &[der_uint(&n_be), der_uint(&e_be)].concat());
    let spki = der_tlv(0x30, &[alg_rsa_seq, der_tlv(0x03, &[vec![0x00], rsa_pub_der].concat())].concat());
    let mut sig_alg_b = der_tlv(0x06, &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]);
    sig_alg_b.extend_from_slice(&[0x05, 0x00]);
    let sig_alg = der_tlv(0x30, &sig_alg_b);
    let cn = der_tlv(0x30, &[der_tlv(0x06, &[0x55, 0x04, 0x03]), der_tlv(0x0c, b"sp.example.test")].concat());
    let name = der_tlv(0x30, &der_tlv(0x31, &cn));
    let validity = der_tlv(0x30, &[der_tlv(0x17, b"260101000000Z"), der_tlv(0x17, b"360101000000Z")].concat());
    let tbs = der_tlv(
        0x30,
        &[der_tlv(0xa0, &der_uint(&[2])), der_uint(&[1]), sig_alg.clone(), name.clone(), validity, name, spki].concat(),
    );
    let sig = rs256_sign(&key, &tbs).expect("sign cert");
    let cert_der = der_tlv(0x30, &[tbs, sig_alg, der_tlv(0x03, &[vec![0x00], sig].concat())].concat());
    let cert_pem = format!("-----BEGIN CERTIFICATE-----\n{}\n-----END CERTIFICATE-----", base64_encode(&cert_der));
    SyntheticKeyCert { pkcs8_pem, cert_pem, key, jwk }
}

pub(super) fn sp_key_pair() -> &'static SyntheticKeyCert {
    static PAIR: OnceLock<SyntheticKeyCert> = OnceLock::new();
    PAIR.get_or_init(|| synth_rsa_and_cert(b"lti-test-platform-p", 2, b"lti-test-platform-q", 352, "sso-key-1"))
}
pub(super) fn other_key_pair() -> &'static SyntheticKeyCert {
    static PAIR: OnceLock<SyntheticKeyCert> = OnceLock::new();
    PAIR.get_or_init(|| synth_rsa_and_cert(b"lti-test-tool-p", 224, b"lti-test-tool-q", 154, "sso-key-2"))
}

pub(super) fn sign_jwt(key: &RsaPrivateKey, kid: &str, payload: &Value) -> String {
    let hdr = base64url_encode(json!({ "alg": "RS256", "kid": kid, "typ": "JWT" }).to_string().as_bytes());
    let pay = base64url_encode(payload.to_string().as_bytes());
    let sig = rs256_sign(key, format!("{hdr}.{pay}").as_bytes()).expect("rs256 sign");
    format!("{hdr}.{pay}.{}", base64url_encode(&sig))
}

pub(super) struct MockOidcOutbound {
    pub(super) id_token: String,
    pub(super) issuer_override: Option<String>,
    pub(super) jwk: Value,
}

impl OutboundHttpClient for MockOidcOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let json_ok = |v: Value| OutboundResponse {
            status: 200,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(v.to_string()),
        };
        if req.url.ends_with("/.well-known/openid-configuration") {
            let iss = self.issuer_override.as_deref().unwrap_or(OIDC_ISSUER);
            return Ok(json_ok(json!({
                "issuer": iss,
                "authorization_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
                "token_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/token",
                "jwks_uri": OIDC_JWKS,
            })));
        }
        if req.url == OIDC_JWKS {
            return Ok(json_ok(json!({ "keys": [self.jwk] })));
        }
        if req.url.ends_with("/oauth2/v2.0/token") {
            let form = req.body.as_ref().and_then(|b| std::str::from_utf8(b).ok()).map(parse_query_map).unwrap_or_default();
            if form.get("code_verifier").and_then(|v| v.first()).is_none() {
                return Ok(OutboundResponse { status: 400, headers: vec![], body: Bytes::from_static(br#"{"error":"invalid_request"}"#) });
            }
            return Ok(json_ok(json!({ "id_token": self.id_token, "token_type": "Bearer" })));
        }
        Ok(OutboundResponse { status: 404, headers: vec![], body: Bytes::from_static(b"not found") })
    }
}

pub(super) fn make_core_state(outbound: Option<Arc<dyn OutboundHttpClient>>) -> CoreState {
    let config = ServerConfig::from_env_map(|_| None).expect("dev config");
    let mut state = CoreState::with_storage(config, Arc::new(InMemoryStorage::new()), "in-memory");
    if let Some(ob) = outbound {
        state = state.with_outbound(ob);
    }
    let now = "2026-12-01T00:00:00.000Z".to_string();
    for (uid, email, name, status) in [
        (OWNER, "owner@example.com", "대표", "active"),
        (ADMIN, "admin@example.com", "운영자", "active"),
        (MEMBER, "hee@example.com", "희준 김", "active"),
        (OUTSIDER, "outsider@example.com", "외부인", "active"),
        ("user-blocked", "blocked@example.com", "정지됨", "suspended"),
    ] {
        state.storage.create_user(UserRecord {
            id: uid.into(), email: email.into(), name: Some(name.into()), image: None,
            avatar: "#1F4435".into(), role: "user".into(), password_hash: None,
            email_verified_at: Some(now.clone()), status: status.into(), session_version: 2,
            linked_providers: BTreeSet::new(), created_at: now.clone(), bio: None,
            creator_role_profile: None, region_settings: None, deleted_at: None,
        }).unwrap();
    }
    let mut orgs = state.production_collaboration.lock().unwrap();
    orgs.organizations.insert(ORG.into(), OrganizationRecord {
        id: ORG.into(), name: "예시 스튜디오".into(), kind: "studio".into(), description: String::new(),
        owner_user_id: OWNER.into(), revision: 5, created_at: now.clone(), updated_at: now.clone(),
    });
    for (uid, role) in [(OWNER, "owner"), (ADMIN, "admin"), (MEMBER, "member")] {
        orgs.org_members.insert(format!("{ORG}:{uid}"), OrganizationMemberRecord {
            organization_id: ORG.into(), user_id: uid.into(), role: role.into(), joined_at: now.clone(),
        });
    }
    drop(orgs);
    state
}

pub(super) fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-sso-test".into(),
        auth_user: uid.map(|id| VerifiedSession { user_id: id.into(), session_version: 2, expires_at_ms: unix_timestamp_ms() + 60_000 }),
        auth_source: uid.map(|_| AuthSource::Cookie),
    }
}

pub(super) fn mk_req(method: HttpMethod, target: &str, headers: &[(&str, &str)], body: &[u8]) -> HttpRequest {
    let (path, lower, raw_q, query) = parse_request_target(target);
    HttpRequest {
        method, raw_target: target.into(), path, normalized_lower_path: lower, raw_query: raw_q, query,
        headers: headers.iter().map(|(k, v)| (k.to_ascii_lowercase(), (*v).to_string())).collect(),
        body: Bytes::copy_from_slice(body),
    }
}

pub(super) fn resp_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).expect("json response"),
        _ => panic!("expected bytes"),
    }
}
pub(super) fn call_ok(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> HttpResponse {
    match handle_with_core(req, ctx, state) {
        Ok(Some(res)) => res,
        Ok(None) => panic!("expected handled response"),
        Err(err) => panic!("unexpected error: {} {}", err.status, err.body),
    }
}
pub(super) fn call_err(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> crate::security_middleware::ApiError {
    match handle_with_core(req, ctx, state) {
        Err(err) => err,
        Ok(Some(res)) => panic!("expected error, got status {}", res.status),
        Ok(None) => panic!("expected error, got None"),
    }
}
pub(super) fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
}
pub(super) fn cookies_hdr(res: &HttpResponse) -> String {
    res.headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("set-cookie"))
        .filter_map(|(_, v)| v.split(';').next()).collect::<Vec<_>>().join("; ")
}
pub(super) struct EnvGuard(Vec<(&'static str, Option<String>)>);
impl EnvGuard {
    pub(super) fn set(pairs: &[(&'static str, Option<&str>)]) -> Self {
        let prev = pairs.iter().map(|(k, v)| {
            let old = std::env::var(k).ok();
            match v { Some(val) => std::env::set_var(k, val), None => std::env::remove_var(k) }
            (*k, old)
        }).collect();
        Self(prev)
    }
}
impl Drop for EnvGuard {
    fn drop(&mut self) {
        for (k, old) in self.0.drain(..) {
            match old { Some(val) => std::env::set_var(k, val), None => std::env::remove_var(k) }
        }
    }
}

// ── 1. MANDATORY NestJS 실 SAML 픽스처 5종 교차검증 ──────────────────────────

#[test]
fn nestjs_saml_fixtures_cross_validation_xmldsig_and_anti_xsw() {
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    let valid_xml = load_nestjs_saml_fixture("saml-response-valid.xml");
    let expired_xml = load_nestjs_saml_fixture("saml-response-expired.xml");
    let irt_xml = load_nestjs_saml_fixture("saml-response-in-response-to.xml");
    let no_email_xml = load_nestjs_saml_fixture("saml-response-no-email.xml");

    let parsed_cert = parse_x509_cert_pem(&idp_cert).expect("valid idp-cert.x509");
    assert_eq!(parsed_cert.fingerprint_sha256, EXPECTED_IDP_FP);
    assert_eq!(cert_fingerprint_sha256(&idp_cert).as_deref(), Some(EXPECTED_IDP_FP));
    assert!(parse_x509_cert_pem("-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----").is_none());

    let prov = SamlProviderConfig {
        id: "provider-1".into(), issuer: "https://idp.example.test/saml".into(),
        saml_sso_url: "https://idp.example.test/sso/saml".into(), saml_certificate: idp_cert,
        sign_authn_request: false, signature_algorithm: "rsa-sha256".into(),
        signing_private_key: None, signing_certificate: None,
    };
    let now = 1_796_200_000_000_u64;

    // (1) valid fixture verifies signature & extracts identity cleanly
    let mut cache = SamlReplayCache::default();
    let ok = verify_saml_response(&prov, SAML_BASE, &base64_std_encode(valid_xml.as_bytes()), &mut cache, now, false)
        .expect("valid signed fixture must verify");
    assert_eq!((ok.email.as_str(), ok.name_id.as_str(), ok.name.as_deref()), ("hee@example.com", "hee@example.com", Some("희준 김")));
    // (2) Assertion ID replay fails
    assert!(verify_saml_response(&prov, SAML_BASE, &base64_std_encode(valid_xml.as_bytes()), &mut cache, now, false).is_err());

    // (3) Single-byte tamper on NameID & Attribute fails; XSW sibling & nested & DTD fail
    let mut fresh = SamlReplayCache::default();
    let fake_a = r#"<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_evil-1" Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z"><saml:Issuer>https://idp.example.test/saml</saml:Issuer><saml:Subject><saml:NameID>admin@example.com</saml:NameID></saml:Subject></saml:Assertion>"#;
    for bad_xml in [
        valid_xml.replace("hee@example.com", "evil@example.com"),
        valid_xml.replace("희준", "위조"),
        valid_xml.replace("</samlp:Response>", &format!("{fake_a}</samlp:Response>")),
        valid_xml.replace("<samlp:Status>", &format!("<samlp:Extensions>{fake_a}</samlp:Extensions><samlp:Status>")),
        valid_xml.replace("<samlp:Response", "<!DOCTYPE samlp:Response [<!ENTITY x \"y\">]><samlp:Response"),
    ] {
        assert!(verify_saml_response(&prov, SAML_BASE, &base64_std_encode(bad_xml.as_bytes()), &mut fresh, now, false).is_err());
    }

    // (4) expired fixture fails
    assert!(verify_saml_response(&prov, SAML_BASE, &base64_std_encode(expired_xml.as_bytes()), &mut fresh, now, false).is_err());

    // (5) in-response-to fixture requires matching pending InResponseTo and rejects replay
    let irt_b64 = base64_std_encode(irt_xml.as_bytes());
    let mut irt_cache = SamlReplayCache::default();
    assert!(verify_saml_response(&prov, SAML_BASE, &irt_b64, &mut irt_cache, now, true).is_err());
    irt_cache.save_request("provider-1", "_request-1", now);
    assert_eq!(verify_saml_response(&prov, SAML_BASE, &irt_b64, &mut irt_cache, now, true).unwrap().email, "hee@example.com");
    assert!(verify_saml_response(&prov, SAML_BASE, &irt_b64, &mut irt_cache, now, true).is_err());

    // (6) no-email fixture fails with missing_email
    let err = verify_saml_response(&prov, SAML_BASE, &base64_std_encode(no_email_xml.as_bytes()), &mut fresh, now, false).unwrap_err();
    assert_eq!(err.code, "missing_email");
}

// ── 2. 봉투 암호화 · SP AuthnRequest 서명(RS256/RS1) · 메타데이터 파싱 ────────

#[test]
fn envelope_crypto_sp_signing_and_metadata_roundtrip() {
    let (key, other_key) = ([7_u8; 32], [8_u8; 32]);
    let (ct1, ct2) = (encrypt_client_secret("sec-1", &key).unwrap(), encrypt_client_secret("sec-1", &key).unwrap());
    assert!(ct1.starts_with("v1.") && ct1 != ct2);
    assert_eq!(decrypt_client_secret(&ct1, &key).unwrap(), "sec-1");
    assert!(decrypt_client_secret(&ct1, &other_key).is_err());
    assert!(decrypt_sp_signing_private_key(&ct1, &key).is_err());

    let (sp, other) = (sp_key_pair(), other_key_pair());
    assert!(verify_sp_signing_key_pair(&sp.pkcs8_pem, &sp.cert_pem));
    assert!(!verify_sp_signing_key_pair(&other.pkcs8_pem, &sp.cert_pem));
    let pk_ct = encrypt_sp_signing_private_key(&sp.pkcs8_pem, &key).unwrap();
    assert_eq!(decrypt_sp_signing_private_key(&pk_ct, &key).unwrap(), sp.pkcs8_pem);
    assert!(decrypt_client_secret(&pk_ct, &key).is_err());
    assert!(resolve_encryption_key_from(Some(&base64_std_encode(&key))).is_some());
    assert!(resolve_encryption_key_from(Some("too-short")).is_none());

    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    let (mut cache, now) = (SamlReplayCache::default(), 1_796_200_000_000_u64);
    for (alg, uri, is_sha1) in [
        ("rsa-sha256", "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256", false),
        ("rsa-sha1", "http://www.w3.org/2000/09/xmldsig#rsa-sha1", true),
    ] {
        let cfg = SamlProviderConfig {
            id: "provider-1".into(), issuer: "https://idp.example.test/saml".into(),
            saml_sso_url: "https://idp.example.test/sso/saml".into(), saml_certificate: idp_cert.clone(),
            sign_authn_request: true, signature_algorithm: alg.into(),
            signing_private_key: Some(sp.pkcs8_pem.clone()), signing_certificate: Some(sp.cert_pem.clone()),
        };
        let url = build_saml_login_url(&cfg, SAML_BASE, "state-123", &mut cache, now).unwrap();
        let query = url.split_once('?').unwrap().1;
        let (signed_part, _) = query.split_once("&Signature=").unwrap();
        let params = parse_query_map(query);
        assert_eq!(params["SigAlg"][0], uri);
        let sig = decode_base64_std_relaxed(&params["Signature"][0]).unwrap();
        let (n, e) = sp.key.public_n_e();
        assert!(if is_sha1 { rs1_verify(&n, &e, signed_part.as_bytes(), &sig) } else { rs256_verify(&n, &e, signed_part.as_bytes(), &sig) });
    }

    assert!(build_saml_sp_metadata("provider-1", SAML_BASE, Some(&sp.cert_pem)).contains("use=\"signing\""));
    assert!(!build_saml_sp_metadata("provider-1", SAML_BASE, None).contains("KeyDescriptor"));

    let cert_body = idp_cert.replace("-----BEGIN CERTIFICATE-----", "").replace("-----END CERTIFICATE-----", "").replace(['\r', '\n', ' '], "");
    let idp_meta = format!(
        r#"<?xml version="1.0"?><md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.test/saml"><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>{cert_body}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="https://idp.example.test/sso/saml"/></md:IDPSSODescriptor></md:EntityDescriptor>"#
    );
    let parsed = parse_saml_idp_metadata(&idp_meta).expect("parse IdP metadata");
    assert_eq!((parsed.entity_id.as_str(), parsed.sso_url.as_str(), parsed.certificate.as_str()), ("https://idp.example.test/saml", "https://idp.example.test/sso/saml", idp_cert.trim()));
    assert!(parse_saml_idp_metadata("<!DOCTYPE x><EntityDescriptor/>").is_err());
}

// ── 3. 관리 API 8개 라우트 권한·한도·계약·감사 로그 검증 ──────────────────────

#[test]
fn management_routes_enforce_rbac_limits_validation_and_redaction() {
    let _guard = ENV_LOCK.lock().unwrap();
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    let _env = EnvGuard::set(&[("ORGANIZATION_SSO_ENCRYPTION_KEY", None), ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE))]);

    let state = make_core_state(None);
    let (sp, idp_cert) = (sp_key_pair(), load_nestjs_saml_fixture("idp-cert.x509"));
    let base = format!("/api/production/organizations/{ORG}/sso/providers");
    let create_oidc = json!({
        "kind": "oidc", "displayName": "예시 회사 SSO", "issuer": OIDC_ISSUER,
        "clientId": OIDC_CLIENT_ID, "clientSecret": "super-secret-value",
        "allowedDomains": ["example.com"], "autoProvision": false, "requireSso": false, "enabled": true,
    });
    let body = create_oidc.to_string().into_bytes();

    // 암호화 키 미설정 -> 503
    assert_eq!(call_err(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(Some(ADMIN)), &state).status, 503);
    std::env::set_var("ORGANIZATION_SSO_ENCRYPTION_KEY", &enc_b64);

    assert_eq!(call_err(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(None), &state).status, 403);
    let out_err = call_err(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(Some(OUTSIDER)), &state);
    assert_eq!((out_err.status, out_err.body["message"].as_str()), (404, Some("접근 가능한 조직이 없어요.")));
    let mem_err = call_err(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(Some(MEMBER)), &state);
    assert_eq!((mem_err.status, mem_err.body["message"].as_str()), (403, Some("조직 SSO 설정 권한이 필요해요.")));

    let created_res = call_ok(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(Some(ADMIN)), &state);
    assert_eq!((created_res.status, hdr(&created_res, "cache-control")), (201, Some("private, no-store")));
    let created = resp_json(&created_res);
    let oidc_id = created["id"].as_str().unwrap().to_string();
    assert_eq!(created["clientIdMasked"], json!("clie…"));
    assert!(created.get("clientSecret").is_none());

    // 중복 issuer -> 409
    assert_eq!(call_err(&mk_req(HttpMethod::Post, &base, &[], &body), &ctx_for(Some(OWNER)), &state).status, 409);

    // SAML(SP 서명 켜짐) 생성 -> 201
    let saml_body = json!({
        "kind": "saml", "displayName": "예시 SAML IdP", "issuer": "https://idp.example.test/saml",
        "samlSsoUrl": "https://idp.example.test/sso/saml", "samlCertificate": idp_cert,
        "samlSignAuthnRequest": true, "samlSignatureAlgorithm": "rsa-sha256",
        "samlSigningPrivateKey": sp.pkcs8_pem, "samlSigningCertificate": sp.cert_pem,
        "allowedDomains": ["example.com"], "autoProvision": false, "requireSso": false, "enabled": true,
    });
    let saml_res = call_ok(&mk_req(HttpMethod::Post, &base, &[], saml_body.to_string().as_bytes()), &ctx_for(Some(OWNER)), &state);
    assert_eq!(saml_res.status, 201);
    let saml_j = resp_json(&saml_res);
    let saml_id = saml_j["id"].as_str().unwrap().to_string();
    assert_eq!((saml_j["samlCertificateFingerprint"].as_str(), saml_j["samlSignAuthnRequest"].as_bool()), (Some(EXPECTED_IDP_FP), Some(true)));

    // 3개 허용, 4번째 409
    let mut o3 = create_oidc.clone();
    o3["issuer"] = json!("https://login3.example.test");
    assert_eq!(call_ok(&mk_req(HttpMethod::Post, &base, &[], o3.to_string().as_bytes()), &ctx_for(Some(OWNER)), &state).status, 201);
    let mut o4 = create_oidc.clone();
    o4["issuer"] = json!("https://login4.example.test");
    assert_eq!(call_err(&mk_req(HttpMethod::Post, &base, &[], o4.to_string().as_bytes()), &ctx_for(Some(OWNER)), &state).status, 409);

    // PATCH kind 불변(409) & 시크릿 보존(200), GET list/detail, SAML metadata, parse, revoke, DELETE
    let oidc_url = format!("{base}/{oidc_id}");
    let bad_patch = json!({ "kind": "saml", "displayName": "x", "allowedDomains": ["example.com"], "autoProvision": false, "requireSso": false, "enabled": true });
    assert_eq!(call_err(&mk_req(HttpMethod::Patch, &oidc_url, &[], bad_patch.to_string().as_bytes()), &ctx_for(Some(OWNER)), &state).status, 409);
    let ok_patch = json!({ "kind": "oidc", "displayName": "바뀐 OIDC", "allowedDomains": ["example.com"], "autoProvision": true, "requireSso": false, "enabled": true });
    assert_eq!(resp_json(&call_ok(&mk_req(HttpMethod::Patch, &oidc_url, &[], ok_patch.to_string().as_bytes()), &ctx_for(Some(OWNER)), &state))["displayName"], json!("바뀐 OIDC"));

    assert_eq!(resp_json(&call_ok(&mk_req(HttpMethod::Get, &base, &[], &[]), &ctx_for(Some(OWNER)), &state))["providers"].as_array().unwrap().len(), 3);
    assert_eq!(resp_json(&call_ok(&mk_req(HttpMethod::Get, &oidc_url, &[], &[]), &ctx_for(Some(OWNER)), &state))["members"], json!([]));
    assert_eq!(call_err(&mk_req(HttpMethod::Get, &format!("{oidc_url}/saml-metadata"), &[], &[]), &ctx_for(Some(OWNER)), &state).status, 404);
    assert!(resp_json(&call_ok(&mk_req(HttpMethod::Get, &format!("{base}/{saml_id}/saml-metadata"), &[], &[]), &ctx_for(Some(OWNER)), &state))["metadataXml"].as_str().unwrap().contains("use=\"signing\""));

    let bad_parse = call_err(&mk_req(HttpMethod::Post, &format!("/api/production/organizations/{ORG}/sso/saml-metadata/parse"), &[], br#"{"metadataXml":"bad"}"#), &ctx_for(Some(OWNER)), &state);
    assert_eq!(bad_parse.status, 400);
    assert!(bad_parse.body["reason"].is_string());

    let rev = call_ok(&mk_req(HttpMethod::Post, &format!("/api/production/organizations/{ORG}/sso/revoke-member"), &[], json!({ "userId": MEMBER }).to_string().as_bytes()), &ctx_for(Some(ADMIN)), &state);
    assert_eq!(resp_json(&rev)["revokedCount"], json!(0));
    let del = call_ok(&mk_req(HttpMethod::Delete, &oidc_url, &[], &[]), &ctx_for(Some(OWNER)), &state);
    assert_eq!(resp_json(&del)["deleted"], json!(true));
    assert!(!state.auth_extended.sso.audit_entries().is_empty());
}

// ── 4. OIDC/SAML 엔드투엔드 로그인 · 교차 테넌트 탈취 방어 · 초대 수락 ───────

#[test]
fn oidc_and_saml_end_to_end_login_and_cross_tenant_takeover_defense() {
    let _guard = ENV_LOCK.lock().unwrap();
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    let _env = EnvGuard::set(&[
        ("ORGANIZATION_SSO_ENCRYPTION_KEY", Some(&enc_b64)),
        ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE)),
        ("WEB_APP_BASE_URL", Some("https://web.toonstudio.test")),
    ]);

    assert!(!is_public_https_url("http://login.example.test"));
    assert!(!is_public_https_url("https://127.0.0.1/oidc"));
    assert!(!is_public_https_url("https://169.254.169.254/latest"));
    assert_eq!(normalize_sso_issuer("https://login.example.test/tenant/").as_deref(), Some("https://login.example.test/tenant"));
    assert!(normalize_sso_allowed_domains(&["example.com".into()]).is_some());
    assert!(normalize_sso_allowed_domains(&["not a domain".into()]).is_none());

    let (kp, now_ms) = (sp_key_pair(), unix_timestamp_ms());
    let now_s = (now_ms / 1_000) as i64;
    let oidc_rec = OrganizationSsoProviderRecord {
        id: "oidc-1".into(), organization_id: ORG.into(), kind: "oidc".into(),
        display_name: "ACME OIDC".into(), issuer: OIDC_ISSUER.into(),
        client_id: Some(OIDC_CLIENT_ID.into()),
        client_secret_ciphertext: Some(encrypt_client_secret("oidc-secret-1", &[7_u8; 32]).unwrap()),
        saml_sso_url: None, saml_certificate: None, saml_sign_authn_request: false,
        saml_signature_algorithm: "rsa-sha256".into(), saml_signing_private_key_ciphertext: None,
        saml_signing_certificate: None, allowed_domains: vec!["example.com".into()],
        auto_provision: true, require_sso: false, enabled: true,
        created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
    };

    let state = make_core_state(Some(Arc::new(MockOidcOutbound { id_token: String::new(), issuer_override: None, jwk: kp.jwk.clone() })));
    state.auth_extended.sso.insert_provider_for_test(oidc_rec.clone());
    let disc = resp_json(&handle_with_core(&mk_req(HttpMethod::Get, "/api/auth/sso/discover?email=hee@example.com", &[], &[]), &ctx_for(None), &state).unwrap().unwrap());
    assert_eq!((disc["providers"][0]["providerId"].as_str(), disc["providers"][0]["issuerHost"].as_str()), (Some("oidc-1"), Some("login.example.test")));

    let start_res = handle_with_core(&mk_req(HttpMethod::Get, "/api/auth/sso/oidc-1/start", &[], &[]), &ctx_for(None), &state).unwrap().unwrap();
    assert_eq!(start_res.status, 302);
    let loc = hdr(&start_res, "location").unwrap();
    assert!(loc.contains("code_challenge_method=S256"));
    let cookie_hdr = cookies_hdr(&start_res);
    assert!(cookie_hdr.contains(sso_state_cookie_name(false)) && cookie_hdr.contains(sso_nonce_cookie_name(false)) && cookie_hdr.contains(sso_verifier_cookie_name(false)));
    let start_q = parse_query_map(loc.split_once('?').unwrap().1);
    let (flow_state, flow_nonce) = (start_q["state"][0].clone(), start_q["nonce"][0].clone());
    let cb_target = format!("/api/auth/sso/oidc-1/callback?code=c1&state={}&email=spoofed@example.com", percent_encode_component(&flow_state));

    // (1) 정상 OIDC 로그인 (?email= 위조 무시 + preferred_username 지원)
    let jwt_ok = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-m", "preferred_username": "hee@example.com",
        "email_verified": true, "name": "희준 김", "iat": now_s - 5, "exp": now_s + 300, "nonce": flow_nonce,
    }));
    let st_ok = make_core_state(Some(Arc::new(MockOidcOutbound { id_token: jwt_ok, issuer_override: None, jwk: kp.jwk.clone() })));
    st_ok.auth_extended.sso.insert_provider_for_test(oidc_rec.clone());
    let cb_ok = handle_with_core(&mk_req(HttpMethod::Get, &cb_target, &[("Cookie", &cookie_hdr)], &[]), &ctx_for(None), &st_ok).unwrap().unwrap();
    assert_eq!(hdr(&cb_ok, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
    assert!(cookies_hdr(&cb_ok).contains("toonstudio-auth-session="));

    // (2) 교차 테넌트 계정 탈취 차단 (auto_provision=true라도 비구성원 기존 계정은 account_link_required) + 정지 계정 + 허용 도메인 밖 차단
    for (sub, email, expected_err) in [
        ("sub-out", "outsider@example.com", "sso_account_link_required"),
        ("sub-blk", "blocked@example.com", "sso_account_blocked"),
        ("sub-dom", "hee@other.com", "sso_domain_not_allowed"),
    ] {
        let jwt = sign_jwt(&kp.key, "sso-key-1", &json!({
            "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": sub, "email": email,
            "email_verified": true, "iat": now_s - 5, "exp": now_s + 300, "nonce": flow_nonce,
        }));
        let st = make_core_state(Some(Arc::new(MockOidcOutbound { id_token: jwt, issuer_override: None, jwk: kp.jwk.clone() })));
        st.auth_extended.sso.insert_provider_for_test(oidc_rec.clone());
        let cb = call_ok(&mk_req(HttpMethod::Get, &cb_target, &[("Cookie", &cookie_hdr)], &[]), &ctx_for(None), &st);
        assert_eq!(hdr(&cb, "location"), Some(format!("https://web.toonstudio.test/auth/callback#error={expected_err}").as_str()));
        assert!(!cookies_hdr(&cb).contains("toonstudio-auth-session="));
    }

    // (3) 초대 수락 + 역할 부여
    let jwt_inv = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-inv", "email": "invited@example.com",
        "email_verified": true, "name": "신규 매니저", "iat": now_s - 5, "exp": now_s + 300, "nonce": flow_nonce,
    }));
    let st_inv = make_core_state(Some(Arc::new(MockOidcOutbound { id_token: jwt_inv, issuer_override: None, jwk: kp.jwk.clone() })));
    let mut no_auto = oidc_rec;
    no_auto.auto_provision = false;
    st_inv.auth_extended.sso.insert_provider_for_test(no_auto);
    st_inv.production_collaboration.lock().unwrap().org_invites.insert("inv-1".into(), OrganizationInviteRecord {
        id: "inv-1".into(), organization_id: ORG.into(), email: "invited@example.com".into(), role: "manager".into(),
        token_hash: "h".into(), invited_by: OWNER.into(), inviter_name: "대표".into(),
        expires_at: "2099-01-01T00:00:00.000Z".into(), expires_at_ms: now_ms + 86_400_000,
        accepted_at: None, accepted_by: None, revoked_at: None, created_at: "2026-12-01T00:00:00.000Z".into(),
    });
    let cb_inv = handle_with_core(&mk_req(HttpMethod::Get, &cb_target, &[("Cookie", &cookie_hdr)], &[]), &ctx_for(None), &st_inv).unwrap().unwrap();
    assert_eq!(hdr(&cb_inv, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
    let inv_uid = st_inv.storage.find_user_by_email("invited@example.com").unwrap().id;
    let orgs = st_inv.production_collaboration.lock().unwrap();
    assert_eq!(orgs.org_members.get(&format!("{ORG}:{inv_uid}")).map(|m| m.role.as_str()), Some("manager"));
    assert!(orgs.org_invites["inv-1"].accepted_at.is_some());

    // (4) OIDC issuer 불일치 + 만료 ID 토큰 거부
    assert_eq!(discover_oidc_configuration(OIDC_ISSUER, &MockOidcOutbound { id_token: String::new(), issuer_override: Some("https://evil.test".into()), jwk: kp.jwk.clone() }).unwrap_err().code, "issuer_mismatch");
    let exp_tok = sign_jwt(&kp.key, "sso-key-1", &json!({ "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "u", "email": "hee@example.com", "iat": now_s - 600, "exp": now_s - 10, "nonce": "n1" }));
    assert_eq!(verify_oidc_id_token(&VerifyOidcIdTokenInput { id_token: &exp_tok, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n1"), jwks_uri: OIDC_JWKS, now_ms }, &OidcJwksCache::default(), &MockOidcOutbound { id_token: String::new(), issuer_override: None, jwk: kp.jwk.clone() }).unwrap_err().code, "expired_id_token");

    // (5) SAML HTTP-POST 엔드투엔드 (실 서명 fixture 성공 + 미서명 <NameID> 거부)
    let saml_st = make_core_state(None);
    saml_st.auth_extended.sso.insert_provider_for_test(OrganizationSsoProviderRecord {
        id: "provider-1".into(), organization_id: ORG.into(), kind: "saml".into(),
        display_name: "ACME SAML".into(), issuer: "https://idp.example.test/saml".into(),
        client_id: None, client_secret_ciphertext: None,
        saml_sso_url: Some("https://idp.example.test/sso/saml".into()),
        saml_certificate: Some(load_nestjs_saml_fixture("idp-cert.x509")),
        saml_sign_authn_request: false, saml_signature_algorithm: "rsa-sha256".into(),
        saml_signing_private_key_ciphertext: None, saml_signing_certificate: None,
        allowed_domains: vec!["example.com".into()], auto_provision: false, require_sso: false, enabled: true,
        created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
    });
    let s_start = handle_with_core(&mk_req(HttpMethod::Get, "/api/auth/sso/provider-1/start", &[], &[]), &ctx_for(None), &saml_st).unwrap().unwrap();
    let s_relay = parse_query_map(hdr(&s_start, "location").unwrap().split_once('?').unwrap().1)["RelayState"][0].clone();
    let s_cookies = cookies_hdr(&s_start);
    assert!(s_cookies.contains(sso_state_cookie_name(false)) && !s_cookies.contains(sso_nonce_cookie_name(false)));

    saml_st.auth_extended.sso.seed_saml_request_id_for_test("provider-1", "_request-1");
    let irt_b64 = base64_std_encode(load_nestjs_saml_fixture("saml-response-in-response-to.xml").as_bytes());
    let form_ok = format!("SAMLResponse={}&RelayState={}", percent_encode_component(&irt_b64), percent_encode_component(&s_relay));
    let s_cb = handle_with_core(&mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Content-Type", "application/x-www-form-urlencoded"), ("Cookie", &s_cookies)], form_ok.as_bytes()), &ctx_for(None), &saml_st).unwrap().unwrap();
    assert_eq!(hdr(&s_cb, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
    assert!(cookies_hdr(&s_cb).contains("toonstudio-auth-session="));

    let unsigned = base64_std_encode(b"<samlp:Response xmlns:samlp=\"urn:oasis:names:tc:SAML:2.0:protocol\"><saml:Assertion xmlns:saml=\"urn:oasis:names:tc:SAML:2.0:assertion\"><saml:Subject><saml:NameID>hee@example.com</saml:NameID></saml:Subject></saml:Assertion></samlp:Response>");
    let form_bad = format!("SAMLResponse={}&RelayState={}", percent_encode_component(&unsigned), percent_encode_component(&s_relay));
    let s_bad = handle_with_core(&mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Content-Type", "application/x-www-form-urlencoded"), ("Cookie", &s_cookies)], form_bad.as_bytes()), &ctx_for(None), &saml_st).unwrap().unwrap();
    assert_eq!(hdr(&s_bad, "location"), Some("https://web.toonstudio.test/auth/callback#error=sso_invalid_response"));
}
