#![forbid(unsafe_code)]
//! 교차 저장소 SSO 중간 실패 원자적 보상 롤백(OIDC 2/3단계 · SAML POST 재전송 캐시 보존 · 정원 경합) 테스트.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::{Arc, Barrier, Mutex};
use std::thread;

use bytes::Bytes;
use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{sha256, unix_timestamp_ms};
use crate::http_types::{parse_query_map, percent_encode_component, HttpMethod, HttpRequest};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::realtime::ws::handshake::base64_std_encode;
use crate::routes::domain_store::run_ledger;
use crate::routes::education::rsa_rs256::rs256_sign;
use crate::routes::production_collaboration::ledger::{
    OrganizationInviteRecord, OrganizationMemberRecord, OrganizationRecord,
};
use crate::routes::CoreState;
use crate::rust_db_adapter::RustDbStorage;
use crate::storage_types::UserRecord;

use super::crypto_x509::{
    issue_sso_state, sso_nonce_cookie_name, sso_state_cookie_name, sso_verifier_cookie_name,
};
use super::saml_xmldsig::{exclusive_c14n, parse_xml, NS_DSIG, NS_SAML};
use super::tests::{
    call_ok, cookies_hdr, ctx_for, hdr, mk_req, sign_jwt, sp_key_pair, EnvGuard,
    SyntheticKeyCert, ADMIN, ENV_LOCK, MEMBER, OIDC_CLIENT_ID, OIDC_ISSUER,
    OIDC_JWKS, ORG, OUTSIDER, OWNER, SAML_BASE,
};
use super::tests_security::{oidc_provider_record, saml_provider_record};
use super::{handle_with_core, LIMIT_MEMBERS_PER_ORG};

fn setup_wal_state(
    outbound: Option<Arc<dyn OutboundHttpClient>>,
) -> (Arc<CoreState>, Arc<RustDbStorage>) {
    let config = ServerConfig::from_env_map(|_| None).expect("dev config");
    let storage = Arc::new(RustDbStorage::open_in_memory().expect("in-memory WAL"));
    let mut state = CoreState::with_storage(config, storage.clone(), "toonstudio-rust-db");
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
        state
            .storage
            .create_user(UserRecord {
                id: uid.into(),
                email: email.into(),
                name: Some(name.into()),
                image: None,
                avatar: "#1F4435".into(),
                role: "user".into(),
                password_hash: None,
                email_verified_at: Some(now.clone()),
                status: "active".into(),
                session_version: 2,
                linked_providers: BTreeSet::new(),
                created_at: now.clone(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .unwrap();
    }
    run_ledger(&state, &state.production_collaboration, false, |orgs| {
        orgs.organizations.insert(
            ORG.into(),
            OrganizationRecord {
                id: ORG.into(),
                name: "예시 스튜디오".into(),
                kind: "studio".into(),
                description: String::new(),
                owner_user_id: OWNER.into(),
                revision: 5,
                created_at: now.clone(),
                updated_at: now.clone(),
            },
        );
        for (uid, role) in [(OWNER, "owner"), (ADMIN, "admin"), (MEMBER, "member")] {
            orgs.org_members.insert(
                format!("{ORG}:{uid}"),
                OrganizationMemberRecord {
                    organization_id: ORG.into(),
                    user_id: uid.into(),
                    role: role.into(),
                    joined_at: now.clone(),
                },
            );
        }
        Ok(Value::Null)
    })
    .unwrap();
    (Arc::new(state), storage)
}

fn sso_env_guard() -> EnvGuard {
    let enc_b64 = base64_std_encode(&[7_u8; 32]);
    EnvGuard::set(&[
        ("ORGANIZATION_SSO_ENCRYPTION_KEY", Some(&enc_b64)),
        ("OAUTH_REDIRECT_BASE_URL", Some(SAML_BASE)),
        ("WEB_APP_BASE_URL", Some("https://web.toonstudio.test")),
    ])
}

fn start_oidc_flow(state: &CoreState, pid: &str) -> (String, String, String) {
    let start_res = call_ok(
        &mk_req(HttpMethod::Get, &format!("/api/auth/sso/{pid}/start"), &[], &[]),
        &ctx_for(None),
        state,
    );
    assert_eq!(start_res.status, 302);
    let loc = hdr(&start_res, "location").unwrap();
    let q = parse_query_map(loc.split_once('?').unwrap().1);
    (q["state"][0].clone(), q["nonce"][0].clone(), cookies_hdr(&start_res))
}

fn make_oidc_req(pid: &str, flow_state: &str, cookie: &str) -> HttpRequest {
    mk_req(
        HttpMethod::Get,
        &format!(
            "/api/auth/sso/{pid}/callback?code=c1&state={}",
            percent_encode_component(flow_state)
        ),
        &[("cookie", cookie)],
        &[],
    )
}

fn build_signed_saml_for_email(
    kp: &SyntheticKeyCert,
    email: &str,
    request_id: &str,
    assertion_id: &str,
) -> String {
    let subject_conf = format!(
        r#"<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="{request_id}" NotOnOrAfter="2036-11-28T00:00:00Z" Recipient="https://toonstudio.test/api/auth/sso/provider-1/callback"/></saml:SubjectConfirmation>"#
    );
    let cond = r#"<saml:Conditions NotBefore="2026-12-01T00:00:00Z" NotOnOrAfter="2036-11-28T00:00:00Z"><saml:AudienceRestriction><saml:Audience>https://toonstudio.test/api/auth/sso/saml</saml:Audience></saml:AudienceRestriction></saml:Conditions>"#;
    let unsigned_assertion = format!(
        r#"<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="{assertion_id}" Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z"><saml:Issuer>https://idp.example.test/saml</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">{email}</saml:NameID>{subject_conf}</saml:Subject>{cond}<saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>{email}</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>"#
    );
    let unsigned_doc = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_resp-{assertion_id}" InResponseTo="{request_id}" Version="2.0" IssueInstant="2026-12-02T07:00:00.000Z" Destination="https://toonstudio.test/api/auth/sso/provider-1/callback"><saml:Issuer>https://idp.example.test/saml</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>{unsigned_assertion}</samlp:Response>"#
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

fn make_saml_post_req(state: &CoreState, pid: &str, saml_xml: &str, now_ms: u64) -> HttpRequest {
    let relay = issue_sso_state(pid, &state.config, now_ms).unwrap();
    let cookie = format!("{}={relay}", sso_state_cookie_name(false));
    let form = format!(
        "SAMLResponse={}&RelayState={}",
        percent_encode_component(&base64_std_encode(saml_xml.as_bytes())),
        percent_encode_component(&relay)
    );
    mk_req(
        HttpMethod::Post,
        &format!("/api/auth/sso/{pid}/callback"),
        &[
            ("content-type", "application/x-www-form-urlencoded"),
            ("cookie", &cookie),
        ],
        form.as_bytes(),
    )
}

struct SwappableOidcOutbound {
    token: Mutex<String>,
    jwk: Value,
}

impl OutboundHttpClient for SwappableOidcOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let ok = |v: Value| OutboundResponse {
            status: 200,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(v.to_string()),
        };
        if req.url.ends_with("/.well-known/openid-configuration") {
            return Ok(ok(json!({
                "issuer": OIDC_ISSUER,
                "authorization_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
                "token_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/token",
                "jwks_uri": OIDC_JWKS,
            })));
        }
        if req.url == OIDC_JWKS {
            return Ok(ok(json!({ "keys": [self.jwk] })));
        }
        if req.url.ends_with("/oauth2/v2.0/token") {
            let tok = self.token.lock().unwrap().clone();
            return Ok(ok(json!({ "id_token": tok, "token_type": "Bearer" })));
        }
        Ok(OutboundResponse { status: 404, headers: vec![], body: Bytes::new() })
    }
}

#[test]
fn oidc_step2_org_ledger_failure_rolls_back_provisional_user_and_allows_retry() {
    let _guard = ENV_LOCK.lock().unwrap();
    let _env = sso_env_guard();
    let kp = sp_key_pair();
    let now_s = (unix_timestamp_ms() / 1_000) as i64;
    let outbound = Arc::new(SwappableOidcOutbound { token: Mutex::new(String::new()), jwk: kp.jwk.clone() });
    let (state, storage) = setup_wal_state(Some(outbound.clone()));
    let mut prov = oidc_provider_record();
    prov.auto_provision = true;
    state
        .journal
        .run(&state, state.auth_extended.as_ref(), false, || {
            state
                .auth_extended
                .sso
                .inner
                .write()
                .unwrap()
                .providers
                .insert(prov.id.clone(), prov.clone());
            Ok(())
        })
        .unwrap();

    let (flow1, nonce1, cookie1) = start_oidc_flow(&state, "oidc-1");
    *outbound.token.lock().unwrap() = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-s2",
        "email": "step2@example.com", "email_verified": true, "name": "단계2",
        "iat": now_s - 5, "exp": now_s + 300, "nonce": nonce1,
    }));
    // write #1 = create_user (성공), write #2 = org ledger (실패), write #3 = rollback_provisional_user (성공)
    storage.set_fail_after_n_writes(1, 1);
    let fail_res = handle_with_core(&make_oidc_req("oidc-1", &flow1, &cookie1), &ctx_for(None), &state)
        .unwrap()
        .unwrap();
    assert_eq!(fail_res.status, 302);
    assert!(hdr(&fail_res, "location").unwrap().ends_with("#error=sso_failed"));
    assert!(state.storage.find_user_by_email("step2@example.com").is_none());
    assert_eq!(state.production_collaboration.lock().unwrap().org_members.len(), 3);

    // 재시도 시 고아 계정에 막히지 않고 정상 로그인(#session=1) 되어야 한다.
    let (flow2, nonce2, cookie2) = start_oidc_flow(&state, "oidc-1");
    *outbound.token.lock().unwrap() = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-s2",
        "email": "step2@example.com", "email_verified": true, "name": "단계2",
        "iat": now_s - 5, "exp": now_s + 300, "nonce": nonce2,
    }));
    let ok_res = handle_with_core(&make_oidc_req("oidc-1", &flow2, &cookie2), &ctx_for(None), &state)
        .unwrap()
        .unwrap();
    assert!(hdr(&ok_res, "location").unwrap().ends_with("#session=1"));
    assert!(state.storage.find_user_by_email("step2@example.com").is_some());
    assert_eq!(state.production_collaboration.lock().unwrap().org_members.len(), 4);
}

#[test]
fn oidc_step3_auth_journal_failure_rolls_back_user_and_org_and_allows_retry() {
    let _guard = ENV_LOCK.lock().unwrap();
    let _env = sso_env_guard();
    let kp = sp_key_pair();
    let now_ms = unix_timestamp_ms();
    let now_s = (now_ms / 1_000) as i64;
    let outbound = Arc::new(SwappableOidcOutbound { token: Mutex::new(String::new()), jwk: kp.jwk.clone() });
    let (state, storage) = setup_wal_state(Some(outbound.clone()));
    let mut prov = oidc_provider_record();
    prov.auto_provision = false;
    state
        .journal
        .run(&state, state.auth_extended.as_ref(), false, || {
            state
                .auth_extended
                .sso
                .inner
                .write()
                .unwrap()
                .providers
                .insert(prov.id.clone(), prov.clone());
            Ok(())
        })
        .unwrap();
    run_ledger(&state, &state.production_collaboration, false, |orgs| {
        orgs.org_invites.insert("inv-s3".into(), OrganizationInviteRecord {
            id: "inv-s3".into(), organization_id: ORG.into(), email: "step3@example.com".into(),
            role: "member".into(), token_hash: "hash-s3".into(), invited_by: OWNER.into(),
            inviter_name: "대표".into(),
            expires_at_ms: now_ms + 3_600_000, expires_at: "2030-01-01T00:00:00.000Z".into(),
            accepted_at: None, accepted_by: None, revoked_at: None, created_at: "2026-12-01T00:00:00.000Z".into(),
        });
        Ok(Value::Null)
    })
    .unwrap();

    let (flow1, nonce1, cookie1) = start_oidc_flow(&state, "oidc-1");
    *outbound.token.lock().unwrap() = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-s3",
        "email": "step3@example.com", "email_verified": true, "name": "단계3",
        "iat": now_s - 5, "exp": now_s + 300, "nonce": nonce1,
    }));
    // write #1 = create_user (성공), write #2 = org ledger (성공), write #3 = auth_extended (실패)
    // 보상 복구: write #4 = org snapshot restore (성공), write #5 = rollback_provisional_user (성공)
    storage.set_fail_after_n_writes(2, 1);
    let fail_res = handle_with_core(&make_oidc_req("oidc-1", &flow1, &cookie1), &ctx_for(None), &state)
        .unwrap()
        .unwrap();
    assert!(hdr(&fail_res, "location").unwrap().ends_with("#error=sso_failed"));
    assert!(state.storage.find_user_by_email("step3@example.com").is_none());
    {
        let orgs = state.production_collaboration.lock().unwrap();
        assert_eq!(orgs.org_members.len(), 3);
        assert_eq!(orgs.organizations[ORG].revision, 5);
        assert!(orgs.org_invites["inv-s3"].accepted_at.is_none());
    }
    assert!(state.auth_extended.sso.inner.read().unwrap().sso_accounts.is_empty());

    let (flow2, nonce2, cookie2) = start_oidc_flow(&state, "oidc-1");
    *outbound.token.lock().unwrap() = sign_jwt(&kp.key, "sso-key-1", &json!({
        "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": "sub-s3",
        "email": "step3@example.com", "email_verified": true, "name": "단계3",
        "iat": now_s - 5, "exp": now_s + 300, "nonce": nonce2,
    }));
    let ok_res = handle_with_core(&make_oidc_req("oidc-1", &flow2, &cookie2), &ctx_for(None), &state)
        .unwrap()
        .unwrap();
    assert!(hdr(&ok_res, "location").unwrap().ends_with("#session=1"));
    assert!(state.storage.find_user_by_email("step3@example.com").is_some());
    assert!(state.production_collaboration.lock().unwrap().org_invites["inv-s3"].accepted_at.is_some());
}

#[test]
fn saml_post_callback_failure_rolls_back_keeps_replay_cache_and_allows_fresh_assertion() {
    let _guard = ENV_LOCK.lock().unwrap();
    let _env = sso_env_guard();
    let kp = sp_key_pair();
    let now_ms = unix_timestamp_ms();
    let (state, storage) = setup_wal_state(None);
    let mut prov = saml_provider_record(kp.cert_pem.clone());
    prov.auto_provision = true;
    state
        .journal
        .run(&state, state.auth_extended.as_ref(), false, || {
            state
                .auth_extended
                .sso
                .inner
                .write()
                .unwrap()
                .providers
                .insert(prov.id.clone(), prov.clone());
            Ok(())
        })
        .unwrap();

    state.auth_extended.sso.seed_saml_request_id_for_test("provider-1", "_req-1");
    let xml_first = build_signed_saml_for_email(kp, "saml-new@example.com", "_req-1", "_asrt-1");
    storage.set_fail_after_n_writes(2, 1);
    let fail_res = handle_with_core(
        &make_saml_post_req(&state, "provider-1", &xml_first, now_ms),
        &ctx_for(None),
        &state,
    )
    .unwrap()
    .unwrap();
    assert!(hdr(&fail_res, "location").unwrap().ends_with("#error=sso_failed"));
    assert!(state.storage.find_user_by_email("saml-new@example.com").is_none());
    assert_eq!(state.production_collaboration.lock().unwrap().org_members.len(), 3);

    // 같은 Assertion 재전송은 replay cache에 의해 차단되어야 한다.
    let replay_res = handle_with_core(
        &make_saml_post_req(&state, "provider-1", &xml_first, now_ms),
        &ctx_for(None),
        &state,
    )
    .unwrap()
    .unwrap();
    assert!(hdr(&replay_res, "location").unwrap().ends_with("#error=sso_invalid_response"));

    // 새 요청 ID + 새 Assertion ID로 재시도하면 정상 로그인(#session=1) 되어야 한다.
    state.auth_extended.sso.seed_saml_request_id_for_test("provider-1", "_req-2");
    let xml_fresh = build_signed_saml_for_email(kp, "saml-new@example.com", "_req-2", "_asrt-2");
    let ok_res = handle_with_core(
        &make_saml_post_req(&state, "provider-1", &xml_fresh, now_ms),
        &ctx_for(None),
        &state,
    )
    .unwrap()
    .unwrap();
    assert!(hdr(&ok_res, "location").unwrap().ends_with("#session=1"));
    assert!(state.storage.find_user_by_email("saml-new@example.com").is_some());
    assert_eq!(state.production_collaboration.lock().unwrap().org_members.len(), 4);
}

struct PerCodeOidcOutbound {
    jwk: Value,
    tokens: Mutex<BTreeMap<String, String>>,
    barrier: Arc<Barrier>,
}

impl OutboundHttpClient for PerCodeOidcOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let ok = |v: Value| OutboundResponse {
            status: 200,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(v.to_string()),
        };
        if req.url.ends_with("/.well-known/openid-configuration") {
            return Ok(ok(json!({
                "issuer": OIDC_ISSUER,
                "authorization_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
                "token_endpoint": "https://login.example.test/tenant-1/oauth2/v2.0/token",
                "jwks_uri": OIDC_JWKS,
            })));
        }
        if req.url == OIDC_JWKS {
            return Ok(ok(json!({ "keys": [self.jwk] })));
        }
        if req.url.ends_with("/oauth2/v2.0/token") {
            let form = req.body.as_ref().and_then(|b| std::str::from_utf8(b).ok()).map(parse_query_map).unwrap_or_default();
            let code = form.get("code").and_then(|v| v.first()).map(String::as_str).unwrap_or("");
            let tok = self.tokens.lock().unwrap().get(code).cloned().unwrap_or_default();
            self.barrier.wait();
            return Ok(ok(json!({ "id_token": tok, "token_type": "Bearer" })));
        }
        Ok(OutboundResponse { status: 404, headers: vec![], body: Bytes::new() })
    }
}

#[test]
fn concurrent_org_member_cap_allows_one_and_returns_membership_required_without_orphans() {
    let _guard = ENV_LOCK.lock().unwrap();
    let _env = sso_env_guard();
    let kp = sp_key_pair();
    let now_s = (unix_timestamp_ms() / 1_000) as i64;
    let racers = 6_usize;
    let outbound = Arc::new(PerCodeOidcOutbound {
        jwk: kp.jwk.clone(),
        tokens: Mutex::new(BTreeMap::new()),
        barrier: Arc::new(Barrier::new(racers)),
    });
    let (state, _storage) = setup_wal_state(Some(outbound.clone()));
    let mut prov = oidc_provider_record();
    prov.auto_provision = true;
    state
        .journal
        .run(&state, state.auth_extended.as_ref(), false, || {
            state
                .auth_extended
                .sso
                .inner
                .write()
                .unwrap()
                .providers
                .insert(prov.id.clone(), prov.clone());
            Ok(())
        })
        .unwrap();
    // 기본 3명 + 46명 = 49명 (남은 정원 1석)
    run_ledger(&state, &state.production_collaboration, false, |orgs| {
        for i in 0..(LIMIT_MEMBERS_PER_ORG - 4) {
            let uid = format!("filler-{i}");
            orgs.org_members.insert(format!("{ORG}:{uid}"), OrganizationMemberRecord {
                organization_id: ORG.into(), user_id: uid, role: "member".into(),
                joined_at: "2026-12-01T00:00:00.000Z".into(),
            });
        }
        Ok(Value::Null)
    })
    .unwrap();

    let mut reqs = Vec::with_capacity(racers);
    for i in 0..racers {
        let code = format!("race-code-{i}");
        let email = format!("racer-{i}@example.com");
        let (flow, nonce, _cookie) = start_oidc_flow(&state, "oidc-1");
        let jwt = sign_jwt(&kp.key, "sso-key-1", &json!({
            "iss": OIDC_ISSUER, "aud": OIDC_CLIENT_ID, "sub": format!("sub-race-{i}"),
            "email": email, "email_verified": true, "name": format!("경합{i}"),
            "iat": now_s - 5, "exp": now_s + 300, "nonce": nonce,
        }));
        outbound.tokens.lock().unwrap().insert(code.clone(), jwt);
        let cookie = format!(
            "{}={flow}; {}={nonce}; {}=verifier-{i}",
            sso_state_cookie_name(false),
            sso_nonce_cookie_name(false),
            sso_verifier_cookie_name(false)
        );
        let req = mk_req(
            HttpMethod::Get,
            &format!("/api/auth/sso/oidc-1/callback?code={code}&state={}", percent_encode_component(&flow)),
            &[("cookie", &cookie)],
            &[],
        );
        reqs.push((email, req));
    }

    let handles: Vec<_> = reqs
        .into_iter()
        .map(|(email, req)| {
            let st = Arc::clone(&state);
            thread::spawn(move || {
                let res = handle_with_core(&req, &ctx_for(None), &st).unwrap().unwrap();
                (email, hdr(&res, "location").unwrap_or("").to_string())
            })
        })
        .collect();

    let mut ok_count = 0_usize;
    let mut cap_err_count = 0_usize;
    let mut surviving_users = 0_usize;
    for h in handles {
        let (email, loc) = h.join().unwrap();
        let exists = state.storage.find_user_by_email(&email).is_some();
        if exists {
            surviving_users += 1;
        }
        if loc.ends_with("#session=1") {
            ok_count += 1;
            assert!(exists, "winner user must persist");
        } else {
            assert!(loc.ends_with("#error=sso_membership_required"), "unexpected location: {loc}");
            assert!(!exists, "losing racer user must not be orphaned");
            cap_err_count += 1;
        }
    }
    assert_eq!(ok_count, 1);
    assert_eq!(cap_err_count, racers - 1);
    assert_eq!(surviving_users, 1);
    assert_eq!(state.production_collaboration.lock().unwrap().org_members.len(), LIMIT_MEMBERS_PER_ORG);
}

#[test]
fn org_mutation_undo_preserves_concurrent_invite_member_and_org_revision_updates() {
    let (state, _storage) = setup_wal_state(None);
    let inserted_key = format!("{ORG}:u-temp");
    let mut ledger = state.production_collaboration.lock().unwrap();
    ledger.org_members.insert(
        inserted_key.clone(),
        OrganizationMemberRecord {
            organization_id: ORG.into(),
            user_id: "u-temp".into(),
            role: "member".into(),
            joined_at: "2026-12-01T01:00:00.000Z".into(),
        },
    );
    ledger.org_invites.insert(
        "inv-match".into(),
        OrganizationInviteRecord {
            id: "inv-match".into(),
            organization_id: ORG.into(),
            email: "match@example.com".into(),
            role: "member".into(),
            token_hash: "h-match".into(),
            invited_by: OWNER.into(),
            inviter_name: "대표".into(),
            expires_at_ms: u64::MAX,
            expires_at: "2030-01-01T00:00:00.000Z".into(),
            accepted_at: Some("2026-12-01T01:00:00.000Z".into()),
            accepted_by: Some("u-temp".into()),
            revoked_at: None,
            created_at: "2026-12-01T00:00:00.000Z".into(),
        },
    );
    // Concurrently accepted by another user/timestamp — must NOT be cleared.
    ledger.org_invites.insert(
        "inv-concurrent".into(),
        OrganizationInviteRecord {
            id: "inv-concurrent".into(),
            organization_id: ORG.into(),
            email: "other@example.com".into(),
            role: "member".into(),
            token_hash: "h-other".into(),
            invited_by: OWNER.into(),
            inviter_name: "대표".into(),
            expires_at_ms: u64::MAX,
            expires_at: "2030-01-01T00:00:00.000Z".into(),
            accepted_at: Some("2026-12-01T02:00:00.000Z".into()),
            accepted_by: Some("u-other".into()),
            revoked_at: None,
            created_at: "2026-12-01T00:00:00.000Z".into(),
        },
    );
    // Org revision advanced concurrently from 6 -> 9 — must NOT rewind to 5.
    let org = ledger.organizations.get_mut(ORG).unwrap();
    org.revision = 9;
    org.updated_at = "2026-12-01T09:00:00.000Z".into();

    let undo = super::login_complete::OrgMutationUndo {
        organization_id: ORG.into(),
        inserted_member_key: inserted_key.clone(),
        accepted_invite_ids: vec!["inv-match".into(), "inv-concurrent".into()],
        accepted_user_id: "u-temp".into(),
        accepted_at: "2026-12-01T01:00:00.000Z".into(),
        prev_org_rev: Some((5, "2026-12-01T00:00:00.000Z".into())),
        applied_org_rev: Some(6),
    };
    undo.apply(&mut ledger);

    assert!(!ledger.org_members.contains_key(&inserted_key));
    assert!(ledger.org_invites["inv-match"].accepted_at.is_none());
    assert!(ledger.org_invites["inv-match"].accepted_by.is_none());
    assert_eq!(
        ledger.org_invites["inv-concurrent"].accepted_by.as_deref(),
        Some("u-other")
    );
    assert_eq!(
        ledger.org_invites["inv-concurrent"].accepted_at.as_deref(),
        Some("2026-12-01T02:00:00.000Z")
    );
    assert_eq!(ledger.organizations[ORG].revision, 9);
    assert_eq!(ledger.organizations[ORG].updated_at, "2026-12-01T09:00:00.000Z");
}
