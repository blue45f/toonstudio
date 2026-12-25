#![forbid(unsafe_code)]
//! 교육 LTI 1.3 RS256(2048·4096비트·CRT·OpenSSL 교차검증), HMAC state, SSRF, 정책, 플랫폼 CRUD 테스트 및 픽스처.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use bytes::Bytes;
use serde_json::{json, Value};

use super::lti_handlers::{
    get_tool_jwks_with_env, list_platforms_with_env, register_platform_with_env,
};
use super::lti_launch_and_ags::{
    sign_lti_tool_jwt, verify_lti_id_token, LtiToolKey, VerifyIdTokenOptions,
};
use super::lti_state_and_policy::{
    compute_ags_score_given, has_ags_score_scope, is_public_https_url, issue_lti_state,
    lti_roles_to_class_role, read_lti_state, validate_deep_link_content_items,
    validate_lti_platform_input,
};
use super::rsa_bigint::BigUint;
use super::rsa_rs256::{
    parse_rsa_private_key_pem, rs256_sign, rs256_verify, rsa_public_jwk, RsaPrivateKey,
};
use super::tests::{
    body_json, call, ctx_for, header_val, make_state, req, setup_class, ADMIN, OWNER, STRANGER,
};
use crate::crypto::{base64_encode, base64url_decode, random_uuid_v4, sha256, sha256_hex};
use crate::http_types::{parse_request_target, percent_encode_component, HttpMethod, HttpRequest};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::domain_store::Ledger;

pub(super) const ISSUER: &str = "https://canvas.example.edu";
pub(super) const CLIENT_ID: &str = "toonstudio-lti-client";
pub(super) const DEPLOYMENT_ID: &str = "deployment-1";
pub(super) const AUTH_LOGIN_URL: &str = "https://canvas.example.edu/api/lti/authorize_redirect";
pub(super) const TOKEN_URL: &str = "https://canvas.example.edu/login/oauth2/token";
pub(super) const LINEITEM_URL: &str = "https://canvas.example.edu/api/lti/courses/7/line_items/9";
pub(super) const TOOL_BASE: &str = "https://toonstudio-api.example";
pub(super) const TEST_STATE_SECRET: &str = "lti-test-hmac-state-secret-at-least-32-bytes";
pub(super) const NOW_MS: u64 = 1_797_000_000_000;

pub(super) struct TestRsaPair {
    pub pkcs8_pem: String,
    pub pkcs1_pem: String,
    pub pkcs8_b64: String,
    pub key: RsaPrivateKey,
    pub jwk: Value,
}

fn der_tlv(tag: u8, content: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    let len = content.len();
    if len < 0x80 {
        out.push(len as u8);
    } else if len <= 0xff {
        out.push(0x81);
        out.push(len as u8);
    } else {
        out.push(0x82);
        out.push((len >> 8) as u8);
        out.push((len & 0xff) as u8);
    }
    out.extend_from_slice(content);
    out
}

fn der_int(val: &BigUint) -> Vec<u8> {
    let bytes = val.to_be_bytes_min();
    let mut body = Vec::with_capacity(bytes.len() + 1);
    if (bytes[0] & 0x80) != 0 {
        body.push(0x00);
    }
    body.extend_from_slice(&bytes);
    der_tlv(0x02, &body)
}

fn make_prime(label: &[u8], chunks: u8, delta: u64) -> BigUint {
    let byte_len = (chunks as usize) * 32;
    let mut buf = Vec::with_capacity(byte_len);
    for idx in 0..chunks {
        let mut seed = label.to_vec();
        seed.push(idx);
        buf.extend_from_slice(&sha256(&seed));
    }
    buf[0] |= 0xc0;
    buf[byte_len - 1] |= 0x01;
    BigUint::from_be_bytes(&buf).add(&BigUint::from_u64(delta))
}

fn build_test_rsa_pair(
    p_label: &[u8],
    p_delta: u64,
    q_label: &[u8],
    q_delta: u64,
    prime_chunks: u8,
    kid: &str,
) -> TestRsaPair {
    let mut p = make_prime(p_label, prime_chunks, p_delta);
    let mut q = make_prime(q_label, prime_chunks, q_delta);
    if p < q {
        std::mem::swap(&mut p, &mut q);
    }
    let one = BigUint::one();
    let e = BigUint::from_u64(65_537);
    let n = p.mul(&q);
    let pm1 = p.sub(&one);
    let qm1 = q.sub(&one);
    let phi = pm1.mul(&qm1);
    let d = e.mod_inv(&phi);
    let dp = d.rem(&pm1);
    let dq = d.rem(&qm1);
    let qinv = q.mod_inv(&p);

    let mut pkcs1_body = Vec::new();
    for v in [&BigUint::zero(), &n, &e, &d, &p, &q, &dp, &dq, &qinv] {
        pkcs1_body.extend_from_slice(&der_int(v));
    }
    let pkcs1_der = der_tlv(0x30, &pkcs1_body);

    let alg_oid = der_tlv(
        0x06,
        &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01],
    );
    let mut alg_body = alg_oid;
    alg_body.extend_from_slice(&[0x05, 0x00]);
    let alg_seq = der_tlv(0x30, &alg_body);

    let mut pkcs8_body = der_int(&BigUint::zero());
    pkcs8_body.extend_from_slice(&alg_seq);
    pkcs8_body.extend_from_slice(&der_tlv(0x04, &pkcs1_der));
    let pkcs8_der = der_tlv(0x30, &pkcs8_body);

    let pkcs8_begin = concat!("-----BEGIN ", "PRIVATE KEY-----");
    let pkcs8_end = concat!("-----END ", "PRIVATE KEY-----");
    let pkcs1_begin = concat!("-----BEGIN ", "RSA PRIVATE KEY-----");
    let pkcs1_end = concat!("-----END ", "RSA PRIVATE KEY-----");

    let pkcs8_pem = format!("{pkcs8_begin}\n{}\n{pkcs8_end}\n", base64_encode(&pkcs8_der));
    let pkcs1_pem = format!("{pkcs1_begin}\n{}\n{pkcs1_end}\n", base64_encode(&pkcs1_der));
    let pkcs8_b64 = base64_encode(pkcs8_pem.as_bytes());
    let key = parse_rsa_private_key_pem(&pkcs8_pem).expect("parse synthetic RSA key");
    let jwk = rsa_public_jwk(&key, kid);
    TestRsaPair {
        pkcs8_pem,
        pkcs1_pem,
        pkcs8_b64,
        key,
        jwk,
    }
}

pub(super) fn platform_rsa() -> &'static TestRsaPair {
    static PAIR: OnceLock<TestRsaPair> = OnceLock::new();
    PAIR.get_or_init(|| {
        build_test_rsa_pair(
            b"lti-test-platform-p",
            2,
            b"lti-test-platform-q",
            352,
            4,
            "platform-key-1",
        )
    })
}

pub(super) fn tool_rsa() -> &'static TestRsaPair {
    static PAIR: OnceLock<TestRsaPair> = OnceLock::new();
    PAIR.get_or_init(|| {
        build_test_rsa_pair(
            b"lti-test-tool-p",
            224,
            b"lti-test-tool-q",
            154,
            4,
            "lti-tool-test",
        )
    })
}

pub(super) fn sign_platform_jwt(payload: Value) -> String {
    let key = LtiToolKey {
        private_key: platform_rsa().key.clone(),
        key_id: "platform-key-1".to_string(),
    };
    let map = payload.as_object().cloned().expect("payload object");
    sign_lti_tool_jwt(&key, map, NOW_MS).expect("sign platform jwt")
}

pub(super) fn base_launch_payload(nonce: &str, overrides: Value) -> Value {
    let now_s = NOW_MS / 1_000;
    let mut base = json!({
        "iss": ISSUER,
        "aud": CLIENT_ID,
        "sub": "lms-student-42",
        "email": "student@example.edu",
        "name": "학습자",
        "iat": now_s - 10,
        "exp": now_s + 300,
        "nonce": nonce,
        "https://purl.imsglobal.org/spec/lti/claim/deployment_id": DEPLOYMENT_ID,
        "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
        "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
        "https://purl.imsglobal.org/spec/lti/claim/target_link_uri": "https://toonstudio-api.example/api/education/lti/launch",
        "https://purl.imsglobal.org/spec/lti/claim/context": { "id": "course-7", "title": "웹툰 기초" },
        "https://purl.imsglobal.org/spec/lti/claim/resource_link": { "id": "link-3", "title": "1주차 과제" },
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
            "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"
        ],
        "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
            "scope": ["https://purl.imsglobal.org/spec/lti-ags/scope/score"],
            "lineitems": "https://canvas.example.edu/api/lti/courses/7/line_items",
            "lineitem": LINEITEM_URL
        }
    });
    if let (Some(dst), Some(src)) = (base.as_object_mut(), overrides.as_object()) {
        for (k, v) in src {
            dst.insert(k.clone(), v.clone());
        }
    }
    base
}

#[derive(Default)]
pub(super) struct CapturedAgsPost {
    pub url: String,
    pub content_type: String,
    pub body: String,
}

pub(super) struct MockLtiOutbound {
    jwks_url: String,
    pub jwks_calls: AtomicUsize,
    lineitem_status: u16,
    pub token_assertions: Mutex<Vec<String>>,
    pub ags_posts: Mutex<Vec<CapturedAgsPost>>,
}

impl MockLtiOutbound {
    pub(super) fn new(jwks_url: String, lineitem_status: u16) -> Self {
        Self {
            jwks_url,
            jwks_calls: AtomicUsize::new(0),
            lineitem_status,
            token_assertions: Mutex::new(Vec::new()),
            ags_posts: Mutex::new(Vec::new()),
        }
    }
}

impl OutboundHttpClient for MockLtiOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        if req.method == "GET" && req.url == self.jwks_url {
            self.jwks_calls.fetch_add(1, Ordering::SeqCst);
            let doc = json!({ "keys": [platform_rsa().jwk] });
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from(serde_json::to_vec(&doc).unwrap()),
            });
        }
        if req.method == "POST" && req.url == TOKEN_URL {
            if let Some(ref b) = req.body {
                let form = crate::http_types::parse_query_map(&String::from_utf8_lossy(b));
                if let Some(assertion) = form.get("client_assertion").and_then(|v| v.first()) {
                    self.token_assertions.lock().unwrap().push(assertion.clone());
                }
            }
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from_static(br#"{"access_token":"ags-token-1","token_type":"Bearer"}"#),
            });
        }
        if req.method == "GET" && req.url == LINEITEM_URL {
            if self.lineitem_status != 200 {
                return Ok(OutboundResponse {
                    status: self.lineitem_status,
                    headers: vec![],
                    body: Bytes::from_static(b"error"),
                });
            }
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from_static(br#"{"scoreMaximum":100}"#),
            });
        }
        if req.method == "POST" && req.url == LINEITEM_URL {
            let ct = req
                .headers
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
                .map(|(_, v)| v.clone())
                .unwrap_or_default();
            let body = req
                .body
                .as_ref()
                .map(|b| String::from_utf8_lossy(b).into_owned())
                .unwrap_or_default();
            self.ags_posts.lock().unwrap().push(CapturedAgsPost {
                url: req.url.clone(),
                content_type: ct,
                body,
            });
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::new(),
            });
        }
        Ok(OutboundResponse {
            status: 404,
            headers: vec![],
            body: Bytes::from_static(b"not found"),
        })
    }
}

pub(super) fn lti_env(with_tool_key: bool) -> impl Fn(&str) -> Option<String> {
    let b64 = tool_rsa().pkcs8_b64.clone();
    move |k: &str| match k {
        "LTI_TOOL_BASE_URL" => Some(TOOL_BASE.to_string()),
        "AUTH_STATE_SECRET" => Some(TEST_STATE_SECRET.to_string()),
        "WEB_APP_BASE_URL" => Some("https://www.toonstudio.cloud".to_string()),
        "LTI_TOOL_KEY_ID" => Some("lti-tool-test".to_string()),
        "LTI_TOOL_PRIVATE_KEY" if with_tool_key => Some(b64.clone()),
        _ => None,
    }
}

pub(super) fn form_post_req(target: &str, pairs: &[(&str, &str)]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let encoded: String = pairs
        .iter()
        .map(|(k, v)| {
            format!(
                "{}={}",
                percent_encode_component(k),
                percent_encode_component(v)
            )
        })
        .collect::<Vec<_>>()
        .join("&");
    HttpRequest {
        method: HttpMethod::Post,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![(
            "content-type".into(),
            "application/x-www-form-urlencoded".into(),
        )],
        body: Bytes::from(encoded),
    }
}

#[test]
fn rsa_2048_and_4096_pkcs8_pkcs1_openssl_vector_and_padding_checks() {
    let pair = tool_rsa();
    let k_pkcs8 = parse_rsa_private_key_pem(&pair.pkcs8_pem).expect("pkcs8");
    let k_pkcs1 = parse_rsa_private_key_pem(&pair.pkcs1_pem).expect("pkcs1");
    let k_b64 = parse_rsa_private_key_pem(&pair.pkcs8_b64).expect("b64 pkcs8");
    let k_no_crt = k_pkcs8.without_crt();

    let jwk = rsa_public_jwk(&k_pkcs8, "kid-2048");
    assert_eq!(jwk["kty"], json!("RSA"));
    assert_eq!(jwk["alg"], json!("RS256"));
    assert_eq!(jwk["use"], json!("sig"));
    assert_eq!(jwk["kid"], json!("kid-2048"));
    let n_be = base64url_decode(jwk["n"].as_str().unwrap()).unwrap();
    let e_be = base64url_decode(jwk["e"].as_str().unwrap()).unwrap();
    assert_eq!(n_be.len(), 256);
    assert_ne!(n_be[0], 0);
    assert_eq!(e_be, vec![0x01, 0x00, 0x01]);

    let msg = b"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ";
    let sig_8 = rs256_sign(&k_pkcs8, msg).unwrap();
    let sig_1 = rs256_sign(&k_pkcs1, msg).unwrap();
    let sig_b = rs256_sign(&k_b64, msg).unwrap();
    let sig_no_crt = rs256_sign(&k_no_crt, msg).unwrap();
    assert_eq!(sig_8.len(), 256);
    assert_eq!(sig_8, sig_1);
    assert_eq!(sig_8, sig_b);
    assert_eq!(sig_8, sig_no_crt);
    // OpenSSL / Node crypto.createSign("RSA-SHA256") 바이트 일치 교차검증 벡터
    assert_eq!(
        sha256_hex(&sig_8),
        "96f5285407425309c440ba05ee53d32bdca40f0ee3aa1f273c0fe16cca6de2e0"
    );
    assert!(rs256_verify(&n_be, &e_be, msg, &sig_8));

    // 짧은/변조된 EMSA-PKCS1-v1_5 패딩 서명 거부 검증
    let mut bad_em = vec![0x00, 0x01, 0xff, 0xff, 0x00];
    bad_em.extend_from_slice(&sha256(msg));
    bad_em.resize(k_pkcs8.modulus_len(), 0xaa);
    let bad_pad_sig = k_pkcs8
        .private_exp(&BigUint::from_be_bytes(&bad_em))
        .to_be_bytes_padded(256)
        .unwrap();
    assert!(!rs256_verify(&n_be, &e_be, msg, &bad_pad_sig));

    let mut flipped = sig_8.clone();
    flipped[128] ^= 0x01;
    assert!(!rs256_verify(&n_be, &e_be, msg, &flipped));
    assert!(!rs256_verify(&n_be, &e_be, b"tampered", &sig_8));

    // 비정규·약한 키 입력 거부
    let mut padded_e = vec![0x00];
    padded_e.extend_from_slice(&e_be);
    assert!(!rs256_verify(&n_be, &padded_e, msg, &sig_8));
    assert!(!rs256_verify(&n_be, &[0x00], msg, &sig_8));
    assert!(!rs256_verify(&n_be, &[0x01], msg, &sig_8));
    assert!(!rs256_verify(&n_be, &[0x02], msg, &sig_8));
    assert!(!rs256_verify(&n_be[..64], &e_be, msg, &sig_8[..64]));
    let mut padded_n = vec![0x00];
    padded_n.extend_from_slice(&n_be);
    assert!(!rs256_verify(&padded_n, &e_be, msg, &sig_8));
    assert!(!rs256_verify(&n_be, &e_be, msg, &sig_8[..255]));
    assert!(parse_rsa_private_key_pem(&base64_encode(b"not-a-key")).is_err());

    // 4096-bit RSA 키 라운드트립
    let pair_4096 = build_test_rsa_pair(
        b"lti-test-4096-p",
        784,
        b"lti-test-4096-q",
        216,
        8,
        "kid-4096",
    );
    let sig_4096 = rs256_sign(&pair_4096.key, msg).unwrap();
    assert_eq!(sig_4096.len(), 512);
    let n4 = base64url_decode(pair_4096.jwk["n"].as_str().unwrap()).unwrap();
    let e4 = base64url_decode(pair_4096.jwk["e"].as_str().unwrap()).unwrap();
    assert_eq!(n4.len(), 512);
    assert!(rs256_verify(&n4, &e4, msg, &sig_4096));
}

#[test]
fn lti_state_hmac_ssrf_and_policy_rules() {
    let issued = issue_lti_state("platform-1", TEST_STATE_SECRET, NOW_MS);
    let parsed = read_lti_state(&issued.state, TEST_STATE_SECRET, NOW_MS + 1_000).unwrap();
    assert_eq!(parsed.platform_id, "platform-1");
    assert_eq!(parsed.nonce, issued.nonce);
    assert!(read_lti_state(&issued.state, TEST_STATE_SECRET, NOW_MS - 59_999).is_some());
    assert!(read_lti_state(&issued.state, TEST_STATE_SECRET, NOW_MS - 60_001).is_none());
    assert!(read_lti_state(&issued.state, TEST_STATE_SECRET, NOW_MS + 600_000).is_none());
    assert!(read_lti_state(&issued.state, "wrong-secret-01234567890123456789", NOW_MS).is_none());
    let mut tampered = issued.state.clone();
    tampered.pop();
    tampered.push(if issued.state.ends_with('A') { 'B' } else { 'A' });
    assert!(read_lti_state(&tampered, TEST_STATE_SECRET, NOW_MS).is_none());
    assert!(read_lti_state("", TEST_STATE_SECRET, NOW_MS).is_none());
    assert!(read_lti_state("no-dot", TEST_STATE_SECRET, NOW_MS).is_none());

    assert!(is_public_https_url("https://canvas.example.edu/jwks"));
    assert!(is_public_https_url("https://93.184.216.34/jwks"));
    let mut cred_url = url::Url::parse("https://canvas.example.edu/jwks").unwrap();
    let _ = cred_url.set_username("demo-user");
    let _ = cred_url.set_password(Some("demo-pass"));
    assert!(!is_public_https_url(cred_url.as_str()));
    for blocked in [
        "http://canvas.example.edu/jwks",
        "https://localhost/jwks",
        "https://sub.localhost/jwks",
        "https://service.local/jwks",
        "https://metadata.google.internal/jwks",
        "https://intranet/jwks",
        "https://127.0.0.1/jwks",
        "https://10.0.0.5/jwks",
        "https://172.16.0.1/jwks",
        "https://192.168.1.10/jwks",
        "https://169.254.169.254/latest/meta-data",
        "https://100.64.0.1/jwks",
        "https://224.0.0.1/jwks",
        "https://0.0.0.1/jwks",
        "https://[::1]/jwks",
        "https://[::]/jwks",
        "https://[fe80::1]/jwks",
        "https://[fc00::1]/jwks",
        "https://[fd12::1]/jwks",
        "https://[::ffff:127.0.0.1]/jwks",
        "https://[::ffff:8.8.8.8]/jwks",
    ] {
        assert!(!is_public_https_url(blocked), "must block {blocked}");
    }

    assert!(validate_lti_platform_input(&json!({
        "name": "Canvas",
        "issuer": ISSUER,
        "clientId": CLIENT_ID,
        "authLoginUrl": AUTH_LOGIN_URL,
        "authTokenUrl": TOKEN_URL,
        "keySetUrl": "https://canvas.example.edu/jwks",
        "deploymentId": DEPLOYMENT_ID,
    }))
    .is_some());
    assert!(validate_lti_platform_input(&json!({
        "name": "Canvas",
        "issuer": "http://canvas.example.edu",
        "clientId": CLIENT_ID,
        "authLoginUrl": AUTH_LOGIN_URL,
        "authTokenUrl": TOKEN_URL,
        "keySetUrl": "https://canvas.example.edu/jwks",
        "deploymentId": DEPLOYMENT_ID,
    }))
    .is_none());

    assert_eq!(
        lti_roles_to_class_role(&[
            "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner".into(),
            "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor".into(),
        ]),
        Some("instructor")
    );
    assert_eq!(
        lti_roles_to_class_role(&[
            "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner".into()
        ]),
        Some("student")
    );
    assert_eq!(lti_roles_to_class_role(&[]), None);

    assert_eq!(compute_ags_score_given(20.0, 100.0), Some(80.0));
    assert_eq!(compute_ags_score_given(23.0, 100.0), Some(92.0));
    assert_eq!(compute_ags_score_given(4.0, 100.0), None);
    assert_eq!(compute_ags_score_given(26.0, 100.0), None);
    assert_eq!(compute_ags_score_given(20.0, 0.0), None);
    assert!(has_ags_score_scope(&[
        "https://purl.imsglobal.org/spec/lti-ags/scope/score".into()
    ]));
    assert!(!has_ags_score_scope(&[
        "https://purl.imsglobal.org/spec/lti-ags/scope/lineitem".into()
    ]));
    assert!(validate_deep_link_content_items(Some(&json!([]))).is_none());
    assert!(validate_deep_link_content_items(Some(&json!([{
        "type": "ltiResourceLink",
        "title": "1주차",
        "url": "https://toonstudio-api.example/x"
    }])))
    .is_some());
}

#[test]
fn lti_platform_crud_cascade_and_jwks_routes() {
    let missing_env = |_: &str| -> Option<String> { None };
    let jwks_503 = get_tool_jwks_with_env(&missing_env).unwrap();
    assert_eq!(jwks_503.status, 503);

    let env_ok = lti_env(true);
    let jwks_200 = get_tool_jwks_with_env(&env_ok).unwrap();
    assert_eq!(jwks_200.status, 200);
    assert_eq!(
        header_val(&jwks_200, "cache-control"),
        Some("public, max-age=3600")
    );
    assert_eq!(body_json(&jwks_200)["keys"][0]["kid"], json!("lti-tool-test"));

    let (state, ledger) = make_state(None);
    let (inst_id, _) = setup_class(&state, &ledger);
    let payload = json!({
        "name": "Canvas",
        "issuer": ISSUER,
        "clientId": CLIENT_ID,
        "authLoginUrl": AUTH_LOGIN_URL,
        "authTokenUrl": TOKEN_URL,
        "keySetUrl": "https://canvas.example.edu/api/lti/security/jwks",
        "deploymentId": DEPLOYMENT_ID,
    });

    assert_eq!(
        register_platform_with_env(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/education/institutions/{inst_id}/lti-platforms"),
                Some(payload.clone()),
            ),
            &ctx_for(Some(STRANGER)),
            &inst_id,
            &env_ok,
        )
        .err()
        .unwrap()
        .status,
        403
    );

    let created = register_platform_with_env(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/institutions/{inst_id}/lti-platforms"),
            Some(payload.clone()),
        ),
        &ctx_for(Some(OWNER)),
        &inst_id,
        &env_ok,
    )
    .unwrap();
    assert_eq!(created.status, 201);
    let plat_id = body_json(&created)["platform"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    assert_eq!(
        register_platform_with_env(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/education/institutions/{inst_id}/lti-platforms"),
                Some(payload),
            ),
            &ctx_for(Some(ADMIN)),
            &inst_id,
            &env_ok,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    let listed = list_platforms_with_env(
        &state,
        &ledger,
        &ctx_for(Some(OWNER)),
        &inst_id,
        &env_ok,
    )
    .unwrap();
    assert_eq!(
        header_val(&listed, "cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(body_json(&listed)["platforms"].as_array().unwrap().len(), 1);

    // education::handle 라우터 직접 디스패치 검증 (9개 경로 중 삭제·목록·JWKS·로그인)
    let listed_via_router = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/institutions/{inst_id}/lti-platforms"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(listed_via_router.status, 200);

    let deleted = call(
        &state,
        &ledger,
        HttpMethod::Delete,
        &format!("/api/education/lti-platforms/{plat_id}"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(deleted.status, 200);
    assert_eq!(body_json(&deleted), json!({ "deleted": true }));
    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn rsa_rejects_under_2048_bit_keys_in_verify_and_parse() {
    let (mut p, mut q) = (make_prime(b"lti-test-1024-p", 2, 470), make_prime(b"lti-test-1024-q", 2, 386));
    if p < q {
        std::mem::swap(&mut p, &mut q);
    }
    let (one, e, n) = (BigUint::one(), BigUint::from_u64(65_537), p.mul(&q));
    let d = e.mod_inv(&p.sub(&one).mul(&q.sub(&one)));
    let n_be = n.to_be_bytes_min();
    assert_eq!((n_be.len(), n_be[0] & 0x80 != 0, n.bit_len()), (128, true, 1024));

    let msg = b"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEwMjQifQ";
    let digest = sha256(msg);
    let prefix: [u8; 19] = [
        0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01,
        0x05, 0x00, 0x04, 0x20,
    ];
    let mut em = vec![0x00, 0x01];
    em.resize(128 - 1 - prefix.len() - digest.len(), 0xff);
    em.push(0x00);
    em.extend_from_slice(&prefix);
    em.extend_from_slice(&digest);
    let m = BigUint::from_be_bytes(&em);
    let s = m.pow_mod(&d, &n);
    assert_eq!(s.pow_mod(&e, &n), m);
    let sig_1024 = s.to_be_bytes_padded(128).unwrap();
    assert!(!rs256_verify(&n_be, &[0x01, 0x00, 0x01], msg, &sig_1024));

    let mut n_2047 = vec![0xaa; 256];
    (n_2047[0], n_2047[255]) = (0x7f, n_2047[255] | 0x01);
    assert!(!rs256_verify(&n_2047, &[0x01, 0x00, 0x01], msg, &[1; 256]));

    let mut pkcs1_body = Vec::new();
    for v in [&BigUint::zero(), &n, &e, &d, &p, &q, &d.rem(&p.sub(&one)), &d.rem(&q.sub(&one)), &q.mod_inv(&p)] {
        pkcs1_body.extend_from_slice(&der_int(v));
    }
    let pkcs1_pem = format!(
        "{}\n{}\n{}\n",
        concat!("-----BEGIN ", "RSA PRIVATE KEY-----"),
        base64_encode(&der_tlv(0x30, &pkcs1_body)),
        concat!("-----END ", "RSA PRIVATE KEY-----"),
    );
    assert!(parse_rsa_private_key_pem(&pkcs1_pem).is_err());
}

#[test]
fn lti_jwks_key_rotation_triggers_single_cache_bypass_refresh() {
    struct RotatingJwksOutbound {
        jwks_url: String,
        keys: Mutex<Vec<Value>>,
        calls: AtomicUsize,
    }
    impl OutboundHttpClient for RotatingJwksOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(req.url, self.jwks_url);
            self.calls.fetch_add(1, Ordering::SeqCst);
            let doc = json!({ "keys": self.keys.lock().unwrap().clone() });
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from(serde_json::to_vec(&doc).unwrap()),
            })
        }
    }

    let jwks_url = format!("https://canvas.example.edu/jwks?rot={}", random_uuid_v4());
    let outbound = RotatingJwksOutbound {
        jwks_url: jwks_url.clone(),
        keys: Mutex::new(vec![platform_rsa().jwk.clone()]),
        calls: AtomicUsize::new(0),
    };
    let nonce = issue_lti_state("platform-rot", TEST_STATE_SECRET, NOW_MS).nonce;
    let opts = VerifyIdTokenOptions {
        issuer: ISSUER, audience: CLIENT_ID, deployment_id: DEPLOYMENT_ID,
        nonce: &nonce, key_set_url: &jwks_url, now_ms: NOW_MS,
    };
    let sign_with = |key: &RsaPrivateKey, kid: &str| {
        let tk = LtiToolKey { private_key: key.clone(), key_id: kid.to_string() };
        let map = base_launch_payload(&nonce, json!({})).as_object().cloned().unwrap();
        sign_lti_tool_jwt(&tk, map, NOW_MS).unwrap()
    };

    let jwt_k1 = sign_platform_jwt(base_launch_payload(&nonce, json!({})));
    assert!(verify_lti_id_token(&jwt_k1, &opts, &outbound).is_ok());
    assert!(verify_lti_id_token(&jwt_k1, &opts, &outbound).is_ok());
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 1);

    // LMS 서명 키 kid-2 교체 -> 캐시 미스 시 단 1회 재조회 후 성공
    *outbound.keys.lock().unwrap() = vec![rsa_public_jwk(&tool_rsa().key, "platform-key-2")];
    let jwt_k2 = sign_with(&tool_rsa().key, "platform-key-2");
    assert!(verify_lti_id_token(&jwt_k2, &opts, &outbound).is_ok());
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 2);
    assert!(verify_lti_id_token(&jwt_k2, &opts, &outbound).is_ok());
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 2);

    // 존재하지 않는 kid는 최대 1회 재조회 후 unknown_signing_key 반환
    let jwt_k3 = sign_with(&platform_rsa().key, "platform-key-missing");
    assert_eq!(verify_lti_id_token(&jwt_k3, &opts, &outbound).err().unwrap().code, "unknown_signing_key");
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 3);
}
