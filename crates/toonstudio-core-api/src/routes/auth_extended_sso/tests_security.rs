#![forbid(unsafe_code)]
//! 적대적 보안 감사(#2, #3, #5, #6, #9, #10, #11, #13) 회귀 테스트.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::Duration;

use bytes::Bytes;
use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{parse_iso8601_ms, sha256, unix_timestamp_ms};
use crate::http_types::{parse_query_map, percent_encode_component, HttpMethod, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::realtime::ws::handshake::base64_std_encode;
use crate::routes::domain_store::run_ledger;
use crate::routes::education::rsa_rs256::rs256_sign;
use crate::routes::production_collaboration::ledger::{
    OrganizationMemberRecord, OrganizationRecord,
};
use crate::routes::CoreState;
use crate::rust_db_adapter::RustDbStorage;
use crate::storage_types::UserRecord;

use super::crypto_x509::{
    encrypt_client_secret, sso_nonce_cookie_name, sso_state_cookie_name, sso_verifier_cookie_name,
};
use super::oidc::{verify_oidc_id_token, OidcJwksCache, VerifyOidcIdTokenInput};
use super::saml::{verify_saml_response, SamlProviderConfig, SamlReplayCache};
use super::saml_xmldsig::{exclusive_c14n, parse_xml, NS_DSIG, NS_SAML};
use super::tests::{
    call_err, call_ok, cookies_hdr, ctx_for, hdr, load_nestjs_saml_fixture,
    mk_req, other_key_pair, resp_json, sign_jwt, sp_key_pair, EnvGuard, MockOidcOutbound,
    SyntheticKeyCert, ADMIN, ENV_LOCK, MEMBER, OIDC_CLIENT_ID, OIDC_ISSUER, OIDC_JWKS, ORG,
    OUTSIDER, OWNER, SAML_BASE,
};
use super::OrganizationSsoProviderRecord;

fn set_cookie_headers(res: &HttpResponse) -> Vec<&str> {
    res.headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("set-cookie"))
        .map(|(_, v)| v.as_ref())
        .collect()
}

pub(super) fn saml_provider_record(cert_pem: String) -> OrganizationSsoProviderRecord {
    OrganizationSsoProviderRecord {
        id: "provider-1".into(),
        organization_id: ORG.into(),
        kind: "saml".into(),
        display_name: "ACME SAML".into(),
        issuer: "https://idp.example.test/saml".into(),
        client_id: None,
        client_secret_ciphertext: None,
        saml_sso_url: Some("https://idp.example.test/sso/saml".into()),
        saml_certificate: Some(cert_pem),
        saml_sign_authn_request: false,
        saml_signature_algorithm: "rsa-sha256".into(),
        saml_signing_private_key_ciphertext: None,
        saml_signing_certificate: None,
        allowed_domains: vec!["example.com".into()],
        auto_provision: false,
        require_sso: false,
        enabled: true,
        created_at: "2026-12-01T00:00:00.000Z".into(),
        updated_at: "2026-12-01T00:00:00.000Z".into(),
    }
}

pub(super) fn oidc_provider_record() -> OrganizationSsoProviderRecord {
    OrganizationSsoProviderRecord {
        id: "oidc-1".into(),
        organization_id: ORG.into(),
        kind: "oidc".into(),
        display_name: "ACME OIDC".into(),
        issuer: OIDC_ISSUER.into(),
        client_id: Some(OIDC_CLIENT_ID.into()),
        client_secret_ciphertext: Some(encrypt_client_secret("oidc-secret-1", &[7_u8; 32]).unwrap()),
        saml_sso_url: None,
        saml_certificate: None,
        saml_sign_authn_request: false,
        saml_signature_algorithm: "rsa-sha256".into(),
        saml_signing_private_key_ciphertext: None,
        saml_signing_certificate: None,
        allowed_domains: vec!["example.com".into()],
        auto_provision: false,
        require_sso: false,
        enabled: true,
        created_at: "2026-12-01T00:00:00.000Z".into(),
        updated_at: "2026-12-01T00:00:00.000Z".into(),
    }
}

/// RSA-SHA256 Enveloped XML-DSig로 서명된 테스트용 SAML Response를 생성한다.
fn build_signed_saml_response(
    kp: &SyntheticKeyCert,
    response_attrs: &str,
    assertion_id: &str,
    subject_confirmations_xml: &str,
    conditions_xml: &str,
) -> String {
    let unsigned_assertion = format!(
        r#"<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="{assertion_id}" Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z"><saml:Issuer>https://idp.example.test/saml</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">hee@example.com</saml:NameID>{subject_confirmations_xml}</saml:Subject>{conditions_xml}<saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>hee@example.com</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>"#
    );
    let unsigned_doc = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" {response_attrs} Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z" Destination="https://toonstudio.test/api/auth/sso/provider-1/callback"><saml:Issuer>https://idp.example.test/saml</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>{unsigned_assertion}</samlp:Response>"#
    );
    let root = parse_xml(&unsigned_doc).expect("parse unsigned saml");
    let mut root_ns = BTreeMap::new();
    for (p, u) in &root.ns_decls {
        root_ns.insert(p.clone(), u.clone());
    }
    let assertion_el = root.children_by_ns_local(NS_SAML, "Assertion").next().unwrap();
    let c14n_assertion = exclusive_c14n(assertion_el, &root_ns, None, &HashSet::new());
    let digest_b64 = base64_std_encode(&sha256(c14n_assertion.as_bytes()));
    let signed_info_xml = format!(
        r##"<SignedInfo><CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/><SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><Reference URI="#{assertion_id}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/><Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/></Transforms><DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><DigestValue>{digest_b64}</DigestValue></Reference></SignedInfo>"##
    );
    let stub_sig = format!(r#"<Signature xmlns="{NS_DSIG}">{signed_info_xml}<SignatureValue>AA==</SignatureValue></Signature>"#);
    let marker = format!(r#"ID="{assertion_id}" Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z">"#);
    let stub_doc = unsigned_doc.replacen(&marker, &format!("{marker}{stub_sig}"), 1);
    let stub_root = parse_xml(&stub_doc).expect("parse stub signed doc");
    let stub_assertion = stub_root.children_by_ns_local(NS_SAML, "Assertion").next().unwrap();
    let stub_sig_el = stub_assertion.children_by_ns_local(NS_DSIG, "Signature").next().unwrap();
    let stub_si = stub_sig_el.children_by_ns_local(NS_DSIG, "SignedInfo").next().unwrap();
    let mut sig_ns = root_ns;
    for (p, u) in &stub_assertion.ns_decls {
        sig_ns.insert(p.clone(), u.clone());
    }
    for (p, u) in &stub_sig_el.ns_decls {
        sig_ns.insert(p.clone(), u.clone());
    }
    let c14n_si = exclusive_c14n(stub_si, &sig_ns, None, &HashSet::new());
    let sig_bytes = rs256_sign(&kp.key, c14n_si.as_bytes()).expect("sign SignedInfo");
    let final_sig = format!(
        r#"<Signature xmlns="{NS_DSIG}">{signed_info_xml}<SignatureValue>{}</SignatureValue></Signature>"#,
        base64_std_encode(&sig_bytes)
    );
    unsigned_doc.replacen(&marker, &format!("{marker}{final_sig}"), 1)
}

fn make_wal_core_state(outbound: Option<Arc<dyn OutboundHttpClient>>) -> Arc<CoreState> {
    let config = ServerConfig::from_env_map(|_| None).expect("dev config");
    let storage = Arc::new(RustDbStorage::open_in_memory().expect("in-memory WAL"));
    let mut state = CoreState::with_storage(config, storage, "toonstudio-rust-db");
    if let Some(ob) = outbound {
        state = state.with_outbound(ob);
    }
    let now = "2026-12-01T00:00:00.000Z".to_string();
    for (uid, email, name) in [
        (OWNER, "owner@example.com", "대표"),
        (ADMIN, "admin@example.com", "운영자"),
        (MEMBER, "hee@example.com", "희준 김"),
        (OUTSIDER, "outsider@example.com", "외부인"),
    ] {
        state.storage.create_user(UserRecord {
            id: uid.into(), email: email.into(), name: Some(name.into()), image: None,
            avatar: "#1F4435".into(), role: "user".into(), password_hash: None,
            email_verified_at: Some(now.clone()), status: "active".into(), session_version: 2,
            linked_providers: BTreeSet::new(), created_at: now.clone(), bio: None,
            creator_role_profile: None, region_settings: None, deleted_at: None,
        }).unwrap();
    }
    run_ledger(&state, &state.production_collaboration, false, |orgs| {
        orgs.organizations.insert(ORG.into(), OrganizationRecord {
            id: ORG.into(), name: "예시 스튜디오".into(), kind: "studio".into(), description: String::new(),
            owner_user_id: OWNER.into(), revision: 5, created_at: now.clone(), updated_at: now.clone(),
        });
        for (uid, role) in [(OWNER, "owner"), (ADMIN, "admin"), (MEMBER, "member")] {
            orgs.org_members.insert(format!("{ORG}:{uid}"), OrganizationMemberRecord {
                organization_id: ORG.into(), user_id: uid.into(), role: role.into(), joined_at: now.clone(),
            });
        }
        Ok(Value::Null)
    }).unwrap();
    Arc::new(state)
}

// ── Finding #2 (HIGH): 미서명 Response/@InResponseTo 우회 차단 ────────────────

#[test]
fn finding2_rejects_unsigned_response_in_response_to_bypass() {
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    let valid_xml = load_nestjs_saml_fixture("saml-response-valid.xml");
    let irt_xml = load_nestjs_saml_fixture("saml-response-in-response-to.xml");
    let prov = SamlProviderConfig {
        id: "provider-1".into(),
        issuer: "https://idp.example.test/saml".into(),
        saml_sso_url: "https://idp.example.test/sso/saml".into(),
        saml_certificate: idp_cert,
        sign_authn_request: false,
        signature_algorithm: "rsa-sha256".into(),
        signing_private_key: None,
        signing_certificate: None,
    };
    let now = 1_796_200_000_000_u64;

    // 서명된 Assertion에 InResponseTo가 없는 valid fixture의 <samlp:Response>에 미서명 InResponseTo 주입
    let spoofed = valid_xml.replacen(
        r#"Destination="https://toonstudio.test/api/auth/sso/provider-1/callback""#,
        r#"Destination="https://toonstudio.test/api/auth/sso/provider-1/callback" InResponseTo="_request-1""#,
        1,
    );
    let mut cache = SamlReplayCache::default();
    cache.save_request("provider-1", "_request-1", now);

    let err = verify_saml_response(
        &prov,
        SAML_BASE,
        &base64_std_encode(spoofed.as_bytes()),
        &mut cache,
        now,
        true,
    )
    .expect_err("unsigned Response/@InResponseTo must be rejected");
    assert_eq!(err.code, "invalid_response");

    // 위조 실패가 캐시 요청을 소모하지 않았으므로 서명된 SubjectConfirmationData/@InResponseTo 응답은 여전히 성공
    let ok = verify_saml_response(
        &prov,
        SAML_BASE,
        &base64_std_encode(irt_xml.as_bytes()),
        &mut cache,
        now,
        true,
    )
    .expect("genuine signed InResponseTo must still succeed");
    assert_eq!(ok.email, "hee@example.com");

    // Response/@InResponseTo와 서명된 SubjectConfirmationData/@InResponseTo가 불일치하면 거부
    let mismatched = irt_xml.replacen(r#"InResponseTo="_request-1""#, r#"InResponseTo="_other""#, 1);
    let mut cache2 = SamlReplayCache::default();
    cache2.save_request("provider-1", "_request-1", now);
    cache2.save_request("provider-1", "_other", now);
    assert_eq!(
        verify_saml_response(&prov, SAML_BASE, &base64_std_encode(mismatched.as_bytes()), &mut cache2, now, true)
            .unwrap_err()
            .code,
        "invalid_response"
    );
}

// ── Finding #3 (HIGH): SAML state 쿠키 SameSite=None vs OIDC SameSite=Lax ────

#[test]
fn finding3_saml_state_cookie_samesite_none_and_oidc_samesite_lax() {
    let _guard = ENV_LOCK.lock().unwrap();
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    let _env = EnvGuard::set(&[
        ("ORGANIZATION_SSO_ENCRYPTION_KEY", Some(&enc_b64)),
        ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE)),
        ("WEB_APP_BASE_URL", Some("https://web.toonstudio.test")),
    ]);

    let kp = sp_key_pair();
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");

    for is_prod in [false, true] {
        let config = if is_prod {
            ServerConfig::from_env_map(|k| match k {
                "NODE_ENV" => Some("production".into()),
                "AUTH_SESSION_SECRET" => Some("prod-session-secret-0123456789abcdef0123456789".into()),
                "PUBLIC_CANONICAL_HOST" => Some("toonstudio.test".into()),
                _ => None,
            })
            .expect("prod config")
        } else {
            ServerConfig::from_env_map(|_| None).expect("dev config")
        };
        let state = CoreState::with_storage(
            config,
            Arc::new(crate::storage::InMemoryStorage::new()),
            "in-memory",
        )
        .with_outbound(Arc::new(MockOidcOutbound {
            id_token: String::new(),
            issuer_override: None,
            jwk: kp.jwk.clone(),
        }));
        state.auth_extended.sso.insert_provider_for_test(saml_provider_record(idp_cert.clone()));
        state.auth_extended.sso.insert_provider_for_test(oidc_provider_record());

        // SAML start -> SameSite=None
        let saml_start = call_ok(&mk_req(HttpMethod::Get, "/api/auth/sso/provider-1/start", &[], &[]), &ctx_for(None), &state);
        let saml_cookies = set_cookie_headers(&saml_start);
        assert_eq!(saml_cookies.len(), 1);
        assert!(saml_cookies[0].starts_with(&format!("{}=", sso_state_cookie_name(is_prod))));
        assert!(saml_cookies[0].contains("SameSite=None"), "got: {}", saml_cookies[0]);
        assert!(saml_cookies[0].contains("HttpOnly") && saml_cookies[0].contains("Secure"));
        if is_prod {
            assert!(saml_cookies[0].contains("Path=/;"));
        }

        // OIDC start -> SameSite=Lax on all 3 cookies
        let oidc_start = call_ok(&mk_req(HttpMethod::Get, "/api/auth/sso/oidc-1/start", &[], &[]), &ctx_for(None), &state);
        let oidc_cookies = set_cookie_headers(&oidc_start);
        assert_eq!(oidc_cookies.len(), 3);
        for (idx, expected_name) in [
            sso_state_cookie_name(is_prod),
            sso_nonce_cookie_name(is_prod),
            sso_verifier_cookie_name(is_prod),
        ]
        .into_iter()
        .enumerate()
        {
            assert!(oidc_cookies[idx].starts_with(&format!("{expected_name}=")));
            assert!(oidc_cookies[idx].contains("SameSite=Lax"), "got: {}", oidc_cookies[idx]);
            assert!(!oidc_cookies[idx].contains("SameSite=None"));
        }

        // SAML callback clear -> state cookie cleared with SameSite=None
        let saml_cb = call_ok(
            &mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[], b""),
            &ctx_for(None),
            &state,
        );
        let saml_cleared = set_cookie_headers(&saml_cb);
        assert!(saml_cleared.iter().any(|c| {
            c.starts_with(&format!("{}=;", sso_state_cookie_name(is_prod)))
                && c.contains("SameSite=None")
                && c.contains("Max-Age=0")
        }));
    }
}

// ── Finding #5 (HIGH): OIDC 외부 HTTP 락-프리 실행 + 완료 시 WAL 커밋 ────────

struct LockProbingOidcOutbound {
    state_cell: Arc<OnceLock<Arc<CoreState>>>,
    id_token: Mutex<String>,
    jwk: Value,
    probes_passed: AtomicUsize,
}

impl LockProbingOidcOutbound {
    fn assert_locks_free(&self) {
        let core = self.state_cell.get().expect("core state initialized").clone();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let auth_ok = core
                .journal
                .run(&core, core.auth_extended.as_ref(), true, || Ok(()))
                .is_ok();
            let _ = core.auth_extended.sso.jwks_cache.get(OIDC_JWKS, unix_timestamp_ms());
            let _ = tx.send(auth_ok);
        });
        let ok = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("Journal::auth or OidcJwksCache was held across outbound HTTP (deadlock!)");
        assert!(ok, "read-only Journal::auth probe failed");
        self.probes_passed.fetch_add(1, Ordering::SeqCst);
    }
}

impl OutboundHttpClient for LockProbingOidcOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.assert_locks_free();
        let json_ok = |v: Value| OutboundResponse {
            status: 200,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(v.to_string()),
        };
        if req.url.ends_with("/.well-known/openid-configuration") {
            return Ok(json_ok(json!({
                "issuer": OIDC_ISSUER,
                "authorization_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
                "token_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/token",
                "jwks_uri": OIDC_JWKS,
            })));
        }
        if req.url == OIDC_JWKS {
            return Ok(json_ok(json!({ "keys": [self.jwk] })));
        }
        if req.url.ends_with("/oauth2/v2.0/token") {
            let tok = self.id_token.lock().unwrap().clone();
            return Ok(json_ok(json!({ "id_token": tok, "token_type": "Bearer" })));
        }
        Ok(OutboundResponse { status: 404, headers: vec![], body: Bytes::from_static(b"not found") })
    }
}

#[test]
fn finding5_oidc_outbound_http_is_lock_free_and_persists_wal() {
    let _guard = ENV_LOCK.lock().unwrap();
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    let _env = EnvGuard::set(&[
        ("ORGANIZATION_SSO_ENCRYPTION_KEY", Some(&enc_b64)),
        ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE)),
        ("WEB_APP_BASE_URL", Some("https://web.toonstudio.test")),
    ]);

    let kp = sp_key_pair();
    let state_cell = Arc::new(OnceLock::new());
    let outbound = Arc::new(LockProbingOidcOutbound {
        state_cell: state_cell.clone(),
        id_token: Mutex::new(String::new()),
        jwk: kp.jwk.clone(),
        probes_passed: AtomicUsize::new(0),
    });
    let core = make_wal_core_state(Some(outbound.clone()));
    let _ = state_cell.set(core.clone());

    core.journal
        .run(&core, core.auth_extended.as_ref(), false, || {
            core.auth_extended.sso.insert_provider_for_test(oidc_provider_record());
            Ok(())
        })
        .unwrap();
    let rev_before = core
        .storage
        .domain_store()
        .unwrap()
        .load("auth_extended")
        .unwrap()
        .map(|s| s.revision)
        .unwrap_or(0);

    let start_res = call_ok(&mk_req(HttpMethod::Get, "/api/auth/sso/oidc-1/start", &[], &[]), &ctx_for(None), &core);
    assert_eq!(start_res.status, 302);
    let q = parse_query_map(hdr(&start_res, "location").unwrap().split_once('?').unwrap().1);
    let (flow_state, flow_nonce) = (q["state"][0].clone(), q["nonce"][0].clone());
    let cookie_hdr = cookies_hdr(&start_res);

    let now_s = (unix_timestamp_ms() / 1_000) as i64;
    *outbound.id_token.lock().unwrap() = sign_jwt(
        &kp.key,
        "sso-key-1",
        &json!({
            "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-lockfree",
            "email": "hee@example.com", "email_verified": true,
            "iat": now_s - 5, "exp": now_s + 300, "nonce": flow_nonce,
        }),
    );

    let cb_target = format!("/api/auth/sso/oidc-1/callback?code=c1&state={}", percent_encode_component(&flow_state));
    let cb_res = call_ok(&mk_req(HttpMethod::Get, &cb_target, &[("Cookie", &cookie_hdr)], &[]), &ctx_for(None), &core);
    assert_eq!(hdr(&cb_res, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
    assert!(cookies_hdr(&cb_res).contains("toonstudio-auth-session="));
    // start discovery (1) + callback discovery (1) + token exchange (1) + JWKS fetch (1) = 4
    assert!(outbound.probes_passed.load(Ordering::SeqCst) >= 4);

    let rev_after = core
        .storage
        .domain_store()
        .unwrap()
        .load("auth_extended")
        .unwrap()
        .expect("auth_extended WAL snapshot")
        .revision;
    assert!(rev_after > rev_before, "expected WAL revision advance ({rev_before} -> {rev_after})");
}

// ── Finding #6 (MEDIUM): SAML 시계 오차(+120초) 구간 재전송 차단 ──────────────

#[test]
fn finding6_saml_replay_blocked_during_clock_skew_window_and_subject_expiry() {
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    let valid_xml = load_nestjs_saml_fixture("saml-response-valid.xml");
    let prov = SamlProviderConfig {
        id: "provider-1".into(),
        issuer: "https://idp.example.test/saml".into(),
        saml_sso_url: "https://idp.example.test/sso/saml".into(),
        saml_certificate: idp_cert,
        sign_authn_request: false,
        signature_algorithm: "rsa-sha256".into(),
        signing_private_key: None,
        signing_certificate: None,
    };

    // (1) 실 픽스처 NotOnOrAfter="2036-11-28T00:00:00Z": 만료 30분 전 사용 후 만료+60초(시계오차 내) 재전송 차단
    let noa_ms = parse_iso8601_ms("2036-11-28T00:00:00Z").unwrap() as u64;
    let t0 = noa_ms - 30 * 60_000;
    let t1_skew = noa_ms + 60_000;
    let b64 = base64_std_encode(valid_xml.as_bytes());
    let mut cache = SamlReplayCache::default();
    assert!(verify_saml_response(&prov, SAML_BASE, &b64, &mut cache, t0, false).is_ok());
    assert!(
        verify_saml_response(&prov, SAML_BASE, &b64, &mut cache, t1_skew, false).is_err(),
        "replay inside +120s clock-skew window must be blocked"
    );
    // 동일 시각(t1_skew)이 만료 자체가 아닌 재전송 캐시로 차단됐는지 새 캐시로 교차확인
    assert!(verify_saml_response(&prov, SAML_BASE, &b64, &mut SamlReplayCache::default(), t1_skew, false).is_ok());

    // (2) SubjectConfirmationData/@NotOnOrAfter만 있고 Conditions/@NotOnOrAfter가 없는 서명 Assertion
    let kp = sp_key_pair();
    let custom_prov = SamlProviderConfig {
        saml_certificate: kp.cert_pem.clone(),
        ..prov
    };
    let sc_only_xml = build_signed_saml_response(
        kp,
        r#"ID="_resp-sc""#,
        "_assert-sc-only",
        r#"<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="2036-11-28T00:00:00Z" Recipient="https://toonstudio.test/api/auth/sso/provider-1/callback"/></saml:SubjectConfirmation>"#,
        r#"<saml:Conditions NotBefore="2026-12-01T00:00:00Z"><saml:AudienceRestriction><saml:Audience>https://toonstudio.test/api/auth/sso/saml</saml:Audience></saml:AudienceRestriction></saml:Conditions>"#,
    );
    let sc_b64 = base64_std_encode(sc_only_xml.as_bytes());
    let mut sc_cache = SamlReplayCache::default();
    assert!(verify_saml_response(&custom_prov, SAML_BASE, &sc_b64, &mut sc_cache, t0, false).is_ok());
    assert!(verify_saml_response(&custom_prov, SAML_BASE, &sc_b64, &mut sc_cache, t1_skew, false).is_err());
}

// ── Finding #9 (MEDIUM): resolve_web_base 임의 Origin 에코 차단 ──────────────

#[test]
fn finding9_resolve_web_base_blocks_untrusted_origin_on_sso_callback() {
    let _guard = ENV_LOCK.lock().unwrap();
    let _env = EnvGuard::set(&[("WEB_APP_BASE_URL", None), ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE))]);

    let mut cfg = ServerConfig::from_env_map(|_| None).expect("dev config");
    cfg.canonical_host = "toonstudio.test".into();
    let state = CoreState::with_storage(cfg, Arc::new(crate::storage::InMemoryStorage::new()), "in-memory");

    for evil_origin in ["https://idp.evil.test", "http://localhost:5173@evil.test", "http://127.0.0.1:80.evil.test"] {
        let res = call_ok(
            &mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Origin", evil_origin)], b""),
            &ctx_for(None),
            &state,
        );
        let loc = hdr(&res, "location").expect("redirect location");
        assert!(loc.starts_with("https://toonstudio.test/auth/callback#"), "unexpected redirect for {evil_origin}: {loc}");
        assert!(!loc.contains("evil.test"));
    }

    let local_res = call_ok(
        &mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Origin", "http://localhost:5173")], b""),
        &ctx_for(None),
        &state,
    );
    assert!(hdr(&local_res, "location").unwrap().starts_with("http://localhost:5173/auth/callback#"));

    std::env::set_var("WEB_APP_BASE_URL", "https://app.toonstudio.cloud");
    let env_res = call_ok(
        &mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Origin", "https://idp.evil.test")], b""),
        &ctx_for(None),
        &state,
    );
    assert!(hdr(&env_res, "location").unwrap().starts_with("https://app.toonstudio.cloud/auth/callback#"));
}

// ── Finding #10 (MEDIUM): production_collaboration Journal::run 읽기 경로 ─────

#[test]
fn finding10_org_membership_reads_through_production_collaboration_journal() {
    let _guard = ENV_LOCK.lock().unwrap();
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    let _env = EnvGuard::set(&[
        ("ORGANIZATION_SSO_ENCRYPTION_KEY", Some(&enc_b64)),
        ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE)),
        ("WEB_APP_BASE_URL", Some("https://web.toonstudio.test")),
    ]);

    let core = make_wal_core_state(None);
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    core.auth_extended.sso.insert_provider_for_test(saml_provider_record(idp_cert));

    // 관리 API 권한 판정(require_org_manager)이 Journal::run(..., true, ...) 경유로 정상 동작
    let list_ok = call_ok(
        &mk_req(HttpMethod::Get, &format!("/api/production/organizations/{ORG}/sso/providers"), &[], &[]),
        &ctx_for(Some(ADMIN)),
        &core,
    );
    assert_eq!(resp_json(&list_ok)["providers"].as_array().unwrap().len(), 1);
    assert_eq!(
        call_err(&mk_req(HttpMethod::Get, &format!("/api/production/organizations/{ORG}/sso/providers"), &[], &[]), &ctx_for(Some(OUTSIDER)), &core).status,
        404
    );
    assert_eq!(
        call_err(&mk_req(HttpMethod::Get, &format!("/api/production/organizations/{ORG}/sso/providers"), &[], &[]), &ctx_for(Some(MEMBER)), &core).status,
        403
    );

    // SAML 로그인(complete_login_with_identity)도 Journal::run(..., true, ...) 경유로 정상 동작
    let start = call_ok(&mk_req(HttpMethod::Get, "/api/auth/sso/provider-1/start", &[], &[]), &ctx_for(None), &core);
    let relay = parse_query_map(hdr(&start, "location").unwrap().split_once('?').unwrap().1)["RelayState"][0].clone();
    let cookie = cookies_hdr(&start);
    core.auth_extended.sso.seed_saml_request_id_for_test("provider-1", "_request-1");
    let irt_b64 = base64_std_encode(load_nestjs_saml_fixture("saml-response-in-response-to.xml").as_bytes());
    let body = format!("SAMLResponse={}&RelayState={}", percent_encode_component(&irt_b64), percent_encode_component(&relay));
    let cb = call_ok(
        &mk_req(HttpMethod::Post, "/api/auth/sso/provider-1/callback", &[("Content-Type", "application/x-www-form-urlencoded"), ("Cookie", &cookie)], body.as_bytes()),
        &ctx_for(None),
        &core,
    );
    assert_eq!(hdr(&cb, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
}

// ── Finding #11 (MEDIUM): OIDC email_verified 문자열, nbf, 60초 kid 회전 ──────

struct RotatingJwksOutbound {
    active_jwk: Mutex<Value>,
    fetch_count: AtomicUsize,
    cache_probe: Arc<OidcJwksCache>,
}

impl OutboundHttpClient for RotatingJwksOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        // JWKS 요청 중 캐시 뮤텍스가 잡혀 있으면 즉시 교착됨을 검증
        let _ = self.cache_probe.get(OIDC_JWKS, 0);
        if req.url == OIDC_JWKS {
            self.fetch_count.fetch_add(1, Ordering::SeqCst);
            let jwk = self.active_jwk.lock().unwrap().clone();
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from(json!({ "keys": [jwk] }).to_string()),
            });
        }
        Ok(OutboundResponse { status: 404, headers: vec![], body: Bytes::from_static(b"not found") })
    }
}

#[test]
fn finding11_oidc_hardening_email_verified_string_nbf_and_jwks_kid_rotation() {
    let (kp1, kp2) = (sp_key_pair(), other_key_pair());
    let t0 = 1_796_200_000_000_u64;
    let now_s = (t0 / 1_000) as i64;
    let cache = Arc::new(OidcJwksCache::default());
    let ob = RotatingJwksOutbound {
        active_jwk: Mutex::new(kp1.jwk.clone()),
        fetch_count: AtomicUsize::new(0),
        cache_probe: cache.clone(),
    };

    // (1) "email_verified": "false" / "FALSE" 거부
    for false_val in [json!("false"), json!("FALSE"), json!(" false ")] {
        let tok = sign_jwt(&kp1.key, "sso-key-1", &json!({
            "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "u1", "email": "hee@example.com",
            "email_verified": false_val, "iat": now_s - 5, "exp": now_s + 300, "nonce": "n1",
        }));
        let err = verify_oidc_id_token(
            &VerifyOidcIdTokenInput { id_token: &tok, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n1"), jwks_uri: OIDC_JWKS, now_ms: t0 },
            &cache,
            &ob,
        )
        .unwrap_err();
        assert_eq!(err.code, "email_required");
    }

    // (2) 미래 nbf (> now + 60s) 거부, 허용 오차 내 nbf (now + 30s) 허용
    let future_nbf = sign_jwt(&kp1.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "u1", "email": "hee@example.com",
        "email_verified": true, "iat": now_s - 5, "nbf": now_s + 120, "exp": now_s + 600, "nonce": "n1",
    }));
    assert_eq!(
        verify_oidc_id_token(
            &VerifyOidcIdTokenInput { id_token: &future_nbf, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n1"), jwks_uri: OIDC_JWKS, now_ms: t0 },
            &cache,
            &ob,
        )
        .unwrap_err()
        .code,
        "invalid_id_token"
    );
    let ok_nbf = sign_jwt(&kp1.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "u1", "email": "hee@example.com",
        "email_verified": true, "iat": now_s - 5, "nbf": now_s + 30, "exp": now_s + 600, "nonce": "n1",
    }));
    assert!(verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &ok_nbf, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n1"), jwks_uri: OIDC_JWKS, now_ms: t0 },
        &cache,
        &ob,
    ).is_ok());
    assert_eq!(ob.fetch_count.load(Ordering::SeqCst), 1);

    // (3) 키 회전: 60초 쿨다운 내 kid 미스는 재조회 금지, 60초 경과 후 재조회 성공
    *ob.active_jwk.lock().unwrap() = kp2.jwk.clone();
    let tok_k2 = sign_jwt(&kp2.key, "sso-key-2", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "u2", "email": "hee@example.com",
        "email_verified": true, "iat": now_s, "exp": now_s + 600, "nonce": "n2",
    }));
    let err_cooldown = verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &tok_k2, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n2"), jwks_uri: OIDC_JWKS, now_ms: t0 + 10_000 },
        &cache,
        &ob,
    )
    .unwrap_err();
    assert_eq!(err_cooldown.code, "unknown_signing_key");
    assert_eq!(ob.fetch_count.load(Ordering::SeqCst), 1);

    let ok_rotated = verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &tok_k2, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n2"), jwks_uri: OIDC_JWKS, now_ms: t0 + 60_000 },
        &cache,
        &ob,
    )
    .expect("kid rotation after 60s cooldown must refresh JWKS and verify");
    assert_eq!(ok_rotated.sub, "u2");
    assert_eq!(ob.fetch_count.load(Ordering::SeqCst), 2);

    assert!(verify_oidc_id_token(
        &VerifyOidcIdTokenInput { id_token: &tok_k2, issuer: OIDC_ISSUER, audience: OIDC_CLIENT_ID, nonce: Some("n2"), jwks_uri: OIDC_JWKS, now_ms: t0 + 65_000 },
        &cache,
        &ob,
    ).is_ok());
    assert_eq!(ob.fetch_count.load(Ordering::SeqCst), 2);
}

// ── Finding #13 (LOW): PI 거부 · 공백/xml:id 중복 ID 거부 · bearer 확인 ───────

#[test]
fn finding13_saml_xml_parser_pi_trimmed_xml_id_and_bearer_confirmation() {
    let kp = sp_key_pair();
    let idp_cert = load_nestjs_saml_fixture("idp-cert.x509");
    let valid_xml = load_nestjs_saml_fixture("saml-response-valid.xml");
    let now = 1_796_200_000_000_u64;
    let fixture_prov = SamlProviderConfig {
        id: "provider-1".into(),
        issuer: "https://idp.example.test/saml".into(),
        saml_sso_url: "https://idp.example.test/sso/saml".into(),
        saml_certificate: idp_cert,
        sign_authn_request: false,
        signature_algorithm: "rsa-sha256".into(),
        signing_private_key: None,
        signing_certificate: None,
    };

    // (1) Processing Instruction(<?...?>) 거부 (XML 선언 제외)
    for pi_xml in [
        valid_xml.replacen("<samlp:Response", "<?evil target?><samlp:Response", 1),
        valid_xml.replacen("<samlp:Status>", "<?evil target?><samlp:Status>", 1),
        valid_xml.replacen("<saml:Subject>", "<?evil target?><saml:Subject>", 1),
    ] {
        let parse_err = parse_xml(&pi_xml).unwrap_err();
        assert!(parse_err.contains("invalid_xml"), "expected invalid_xml, got: {parse_err}");
        assert!(verify_saml_response(&fixture_prov, SAML_BASE, &base64_std_encode(pi_xml.as_bytes()), &mut SamlReplayCache::default(), now, false).is_err());
    }

    // (2) 공백 포함 중복 ID(" _assertion-1 ") 및 xml:id 중복 거부
    for dup_xml in [
        valid_xml.replacen(r#"ID="_response-1""#, r#"ID=" _assertion-1 ""#, 1),
        valid_xml.replacen(r#"ID="_response-1""#, r#"xml:id="_assertion-1""#, 1),
        valid_xml.replacen(r#"ID="_response-1""#, r#"xml:id=" _assertion-1 ""#, 1),
    ] {
        assert!(
            verify_saml_response(&fixture_prov, SAML_BASE, &base64_std_encode(dup_xml.as_bytes()), &mut SamlReplayCache::default(), now, false).is_err(),
            "duplicate trimmed/xml:id must be rejected"
        );
    }

    // (3) 비-bearer SubjectConfirmation 거부 vs [holder-of-key, bearer] 중 bearer 선택 통과
    let custom_prov = SamlProviderConfig {
        saml_certificate: kp.cert_pem.clone(),
        ..fixture_prov
    };
    let cond_xml = r#"<saml:Conditions NotBefore="2026-12-01T00:00:00Z" NotOnOrAfter="2036-11-28T00:00:00Z"><saml:AudienceRestriction><saml:Audience>https://toonstudio.test/api/auth/sso/saml</saml:Audience></saml:AudienceRestriction></saml:Conditions>"#;
    let hok_only = build_signed_saml_response(
        kp,
        r#"ID="_resp-hok""#,
        "_assert-hok",
        r#"<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:holder-of-key"><saml:SubjectConfirmationData NotOnOrAfter="2036-11-28T00:00:00Z" Recipient="https://toonstudio.test/api/auth/sso/provider-1/callback"/></saml:SubjectConfirmation>"#,
        cond_xml,
    );
    assert!(
        verify_saml_response(&custom_prov, SAML_BASE, &base64_std_encode(hok_only.as_bytes()), &mut SamlReplayCache::default(), now, false).is_err(),
        "non-bearer SubjectConfirmation must be rejected"
    );

    let hok_then_bearer = build_signed_saml_response(
        kp,
        r#"ID="_resp-both""#,
        "_assert-both",
        r#"<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:holder-of-key"><saml:SubjectConfirmationData NotOnOrAfter="2036-11-28T00:00:00Z" Recipient="https://wrong.test/callback"/></saml:SubjectConfirmation><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="2036-11-28T00:00:00Z" Recipient="https://toonstudio.test/api/auth/sso/provider-1/callback"/></saml:SubjectConfirmation>"#,
        cond_xml,
    );
    let ok = verify_saml_response(
        &custom_prov,
        SAML_BASE,
        &base64_std_encode(hok_then_bearer.as_bytes()),
        &mut SamlReplayCache::default(),
        now,
        false,
    )
    .expect("bearer SubjectConfirmation must be selected even after holder-of-key");
    assert_eq!(ok.email, "hee@example.com");
}
